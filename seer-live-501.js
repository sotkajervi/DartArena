// Experimental automatic 501/170 bridge. Reuses the current tracker and X01 engine.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerLive501=api;
})(typeof window==='object'?window:null,function(){
 'use strict';
 const points=hit=>hit==='MISS'?0:/^[SDT](?:[1-9]|1[0-9]|20|25)$/.test(hit||'')&&hit!=='T25'?Number(hit.slice(1))*({S:1,D:2,T:3}[hit[0]]):null;
 const supportsFormat=format=>[501,170].includes(Number(format));
 const supportsMatch=s=>!!s&&supportsFormat(s.format)&&!s.doubleIn;
 function proposal(rest,hits){
   if(!Number.isInteger(rest)||rest<2||!Array.isArray(hits)||hits.length!==3)return null;
   let score=0;
   for(let i=0;i<3;i++){
     const h=hits[i],value=points(h);if(value===null)return null;
     score+=value;rest-=value;
     if(rest<0||rest===1||rest===0){
       if(hits.slice(i+1).some(Boolean))return null;
       const checkout=rest===0&&h[0]==='D';
       return {score,kind:checkout?'checkout':'bust',darts:i+1,options:checkout?{doubleConfirmed:true,darts:i+1}:{bust:true}};
     }
   }
   return {score,kind:'score',darts:3,options:{}};
 }
 // Only complete a visit after removal (or an explicit manual end).
 // A missing observation is a presumed miss, not a conflicting camera detection.
 function removedVisit(rest,hits,tracked,missOnly=false){
   if(!Array.isArray(hits)||hits.length!==3||!Array.isArray(tracked)||tracked.length!==3)return null;
   // Off-board detections can contain duplicate candidates within each camera.
   // If all physical observations in the visit are misses, exact cross-camera
   // dart identity is irrelevant to the round total, but never infer a hit.
   if(missOnly&&hits.every(h=>h===null||h==='MISS')){
     const filled=['MISS','MISS','MISS'],p=proposal(rest,filled);
     return p?{p,hits:filled,assumed:hits.map((h,i)=>h===null?i+1:null).filter(Boolean)}:null;
   }
   if(tracked.some((v,i)=>v&&points(hits[i])===null))return null;
   const last=hits.findLastIndex(h=>points(h)!==null);
   const normalized=hits.map((h,i)=>points(h)!==null?h:i<=last?'MISS':null);
   const early=proposal(rest,normalized);
   if(early)return {p:early,hits:normalized.slice(0,early.darts),assumed:normalized.slice(0,early.darts).map((h,i)=>h==='MISS'&&hits[i]===null?i+1:null).filter(Boolean)};
   const filled=normalized.map(h=>h??'MISS'),p=proposal(rest,filled);
   return p?{p,hits:filled.slice(0,p.darts),assumed:filled.slice(0,p.darts).map((h,i)=>h==='MISS'&&hits[i]===null?i+1:null).filter(Boolean)}:null;
 }
 // Count distinct cameras, never detections or camera slot numbers.
 function missEvidence(score){
   const cams=new Set();let other=false;
   for(const o of score?.observations||[]){
     if(!Number.isInteger(o.Cam)||o.Cam<0||o.Cam>3||!Number.isFinite(o.dx)||!Number.isFinite(o.dy)||(!o.dx&&!o.dy))continue;
     if((o.score===-1&&o.base_score===-1&&o.multiplier===1)||o.score===0)cams.add(o.Cam);
     else other=true;
   }
   return {cameras:cams.size,other};
 }
 // Only two or more independent anchors currently agreeing with a singleton may auto-score.
 // The diagnostic tracker's historical singleton fallback alone is not enough.
 function select(track,Visit){
   if(!track||track.calibrationError)return null;
   const hit=Visit.selected(track);
   if(!hit)return null;
   return [...track.anchors.values()].filter(o=>o.hit===hit).length>=2?hit:null;
 }
 function mount({setup,panel,format,context,current,manual,engine,submit,correct}){
   const $=id=>document.getElementById(id),toggle=$('seer501Toggle'),hint=$('seer501SetupHint');
   const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
   let account=null,socket=null,epoch=0,enabled=false,online=false,tracker=null,phase='off',bound=null,overrides=[null,null,null],timer=null,pending=null,committing=false,records=[],aliases=new Map(),boardRun=0,last=null,editing=false,notice='',lastPing=0,loading=null,emptyTimer=null,boardOccupied=false,removedBy=null,sawMiss=false,sawOther=false;
   // Match-scoped preference is separate from score/undo snapshots and never contains Board ID.
   const modeKey='dartarena-seer-local-501-mode-v1';
   const restoredMatch=current()?.id||null;
   let selectedMode=null,modeMatch=null;
   function rememberMode(mode){
     const s=current();if(!account||!supportsMatch(s))return;
     selectedMode=mode;modeMatch=s.id;
     try{localStorage.setItem(modeKey,JSON.stringify({match:s.id,user:account.userId,mode}))}catch{}
   }
   function readMode(s){
     try{
       const m=JSON.parse(localStorage.getItem(modeKey)||'null');
       if(m?.match===s.id&&m.user===account?.userId&&['seer','manual','unused'].includes(m.mode))return m.mode;
     }catch{}
     return null;
   }
   function restoreLast(s){
     for(let i=s.visits.length-1;i>=0;i--){
       const v=s.visits[i];
       if(Array.isArray(v.seerHits)&&v.seerHits.length>=1&&v.seerHits.length<=3&&v.seerHits.every(h=>points(h)!==null)&&Number.isFinite(v.remaining)&&Number.isFinite(v.score)){
         last={index:i,hits:v.seerHits.slice(),rest:v.remaining+v.score,match:s.id,player:v.player};return;
       }
     }
   }
   panel.innerHTML='<details id="saDetails" class="seer-compact"><summary class="seer-compact-summary"><strong>SEER</strong><span id="saConnection" role="status"></span><span id="saCompactHits" class="seer-compact-hits"></span><strong id="saTotal"></strong><span class="seer-compact-arrow" aria-hidden="true"></span></summary><div class="seer-compact-content"><div id="saDarts" class="seer-compact-darts"></div><div class="seer-compact-actions"><button class="outline" type="button" id="saEnd" hidden></button><button class="outline" type="button" id="saManual"></button><button class="outline" type="button" id="saEdit" hidden></button><button class="primary" type="button" id="saSaveEdit" hidden></button><button class="outline" type="button" id="saCancelEdit" hidden></button><button class="outline" type="button" id="saLog"></button><button class="outline" type="button" id="saResume" hidden></button></div></div></details><div class="seer-compact-footer"><span id="saStatus" aria-live="polite"></span><div class="seer-compact-actions"><button class="outline" type="button" id="saZero" hidden></button><button class="outline" type="button" id="saRearm" hidden></button></div></div>';
   const choices=['MISS','S25','D25',...['S','D','T'].flatMap(r=>Array.from({length:20},(_,i)=>r+(i+1)))];
   for(let i=0;i<3;i++){const label=document.createElement('label');label.className='field';label.textContent=tr('Pil ','Dart ')+(i+1);const s=document.createElement('select');s.id='saDart'+i;s.append(new Option('–',''));for(const h of choices)s.append(new Option(h==='MISS'?tr('BOM','MISS'):h==='D25'?'BULL 50':h,h));label.append(s);$('saDarts').append(label)}
   for(const [id,label] of Object.entries({saZero:tr('0 / BOM','0 / MISS'),saEnd:tr('Avslutt runden','End visit'),saManual:tr('Manuell scoring','Manual scoring'),saRearm:tr('Skiven er tom – fortsett','Board empty – continue'),saEdit:tr('Korriger siste SEER-runde','Correct last SEER visit'),saSaveEdit:tr('Lagre retting','Save correction'),saCancelEdit:tr('Avbryt','Cancel'),saLog:tr('Lagre logg','Save log'),saResume:tr('Koble til SEER','Connect SEER')}))$(id).textContent=label;
   const alias=v=>{if(!aliases.has(v))aliases.set(v,'id-'+(aliases.size+1));return aliases.get(v)};
   const raw=()=>tracker?[1,2,3].map(n=>tracker.darts.has(n)?select(tracker.darts.get(n),SeerVisit):null):[null,null,null];
   const hits=()=>raw().map((h,i)=>overrides[i]===null?h:overrides[i]||null);
   function log(event,extra={}){records.push({seq:records.length+1,at:new Date().toISOString(),event,source:'live',board:'board-'+boardRun,...extra})}
   function clearPending(){if(pending){clearTimeout(pending.timer);pending=null}}
   function clearEmpty(){if(emptyTimer!==null){clearTimeout(emptyTimer);emptyTimer=null}}
   function tracked(){return [1,2,3].map(n=>!!tracker?.darts.has(n))}
   function hasBoardDart(){return !!tracker&&[...tracker.darts.values()].some(d=>[...d.anchors.values()].some(o=>points(o.hit)!==null))}
   const missOnly=()=>sawMiss&&!sawOther;
   function canZero(){return enabled&&online&&phase==='capture'&&!!context()&&context()===bound&&!editing&&!sawOther&&!hits().some(h=>points(h)>0)}
   function finishRemoval(source){
     const c=context();if(!enabled||!online||editing||phase!=='capture'||!c||c!==bound)return;
     clearEmpty();clearPending();removedBy=source;phase='resolve';tracker.confirm();
     log('visit_end_detected',{reason:source,proposal:raw(),tracked:tracked(),missOnlyEvidence:missOnly()});
     if(!removedVisit(c.scores[c.turn],hits(),tracked(),missOnly()))$('saDetails').open=true;
     sync();
   }
   // Local X01 only: require two empty frames, then a quiet removal interval.
   const REMOVAL_QUIET_MS=500, COMMIT_QUIET_MS=100;
   function watchRemoval(){
     if(!enabled||!online||phase!=='capture'||editing||!boardOccupied||tracker.emptyStreak<2){clearEmpty();return}
     if(emptyTimer!==null)return;
     const expected=bound;
     emptyTimer=setTimeout(()=>{emptyTimer=null;if(context()===expected&&bound===expected&&tracker?.emptyStreak>=2)finishRemoval('empty_board')},REMOVAL_QUIET_MS);
   }
   function guard(reason,reset=true){clearPending();clearEmpty();boardOccupied=false;sawMiss=false;sawOther=false;removedBy=null;bound=null;overrides=[null,null,null];phase='guard';notice=reason||'';if(reset&&tracker)tracker.remove()}
   function waitRemoval(reason){clearPending();clearEmpty();bound=null;phase='removal';notice=reason||'';tracker?.confirm()}
   function release(){
     if(!tracker||phase!=='removal'||tracker.emptyStreak<2)return;
     log('darts_removed');guard('',true);
   }
   function refreshSetup(){
     setup.hidden=!account||!supportsFormat(format.value);
     toggle.disabled=!account?.board||!supportsFormat(format.value);
     if(toggle.disabled)toggle.checked=false;
     hint.textContent=account?.board?tr('Lagret Board ID brukes automatisk.','Saved board ID is used automatically.'):tr('Lagre Board ID i Min profil først.','Save Board ID in My profile first.');
   }
   format.addEventListener('change',refreshSetup);
   function stop(reason='manual_disconnect'){
     epoch++;clearPending();clearEmpty();boardOccupied=false;sawMiss=false;sawOther=false;removedBy=null;if(timer!==null){clearInterval(timer);timer=null}
     if(socket){log(reason);const s=socket;socket=null;s.removeAllListeners();s.disconnect()}
     enabled=false;online=false;phase='off';bound=null;tracker=null;editing=false;overrides=[null,null,null];notice='';manual(true);sync();
   }
   async function scripts(){
     if(!loading)loading=(async()=>{
       for(const [needed,url] of [[()=>typeof SeerVisit!=='undefined','./seer-visit.js?v=20261204-three-darts1'],[()=>typeof SeerTrackingV2!=='undefined','./seer-tracking-v2.js?v=20261204-v22a'],[()=>typeof window.io==='function','https://cdn.jsdelivr.net/npm/socket.io-client@4.8.1/dist/socket.io.min.js']]){
         if(needed())continue;
         await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=url;s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('SEER load'))};document.body.append(s)})
       }
     })().catch(e=>{loading=null;throw e});
     return loading;
   }
   function cleanScore(input){
     if(typeof input==='string'){try{input=JSON.parse(input)}catch{return null}}
     if(!Array.isArray(input))return null;
     const [id,meta,...obs]=input;
     return {throwId:typeof id?.id==='string'&&id.id.trim()?alias(id.id):null,calibrationId:typeof meta?.calibration_id==='string'?alias(meta.calibration_id):null,calibrationError:meta?.has_calibration_error===true,
       observations:obs.map(o=>Object.fromEntries(['Cam','darts','dx','dy','bbx','bby','c','score','multiplier','base_score'].filter(k=>Number.isFinite(o?.[k])).map(k=>[k,o[k]])))};
   }
   function schedule(){
     const c=context(),h=hits(),result=c&&phase==='resolve'&&c===bound&&!editing?removedVisit(c.scores[c.turn],h,tracked(),missOnly()):null;
     if(!online||!enabled||!result||committing){clearPending();return}
     const {p,hits:used,assumed}=result,key=h.join('|')+'|'+p.kind+'|'+p.score;
     if(pending?.key===key&&pending.state===c)return;
     clearPending();pending={key,state:c,timer:setTimeout(()=>{
       pending=null;if(!enabled||!online||editing||phase!=='resolve'||context()!==c||bound!==c||hits().join('|')!==h.join('|')||(removedBy==='empty_board'&&tracker.emptyStreak<2))return;
       const before=raw(),source=removedBy,onlyMiss=missOnly();
       committing=true;waitRemoval('');
       try{
         if(!submit(c,p,used))throw Error('Turn changed');
         last={index:current().visits.length-1,hits:used,rest:c.scores[c.turn],match:c.id,player:c.turn};
         for(let i=0;i<used.length;i++)if(before[i]!==used[i]&&!assumed.includes(i+1))log('correction',{correction:{dart:i+1,hit:used[i],throwId:tracker.lastId}});
         log('visit_confirmed',{confirmation:{hits:used,total:p.score,credited:p.kind==='bust'?0:p.score,kind:p.kind,proposal:before,assumedMisses:assumed,missOnlyEvidence:onlyMiss,endReason:source},player:c.turn});
         if(source==='manual_end'||source==='manual_zero'){log('darts_removed',{reason:source});guard('',true)}else release();
       }catch{stop('commit_error');notice=tr('Automatisk registrering stoppet. Bruk manuell scoring.','Automatic scoring stopped. Use manual scoring.')}
       finally{committing=false;sync()}
     },COMMIT_QUIET_MS)};
   }
   function sync(){
     const s=current(),c=context();
     if(s&&modeMatch!==s.id){
       selectedMode=account?readMode(s):null;modeMatch=s.id;
       if(last?.match!==s.id)last=null;
     }
     const remembered=selectedMode==='seer'||selectedMode==='manual';
     panel.hidden=!account||!supportsMatch(s)||(!enabled&&!toggle.checked&&!records.length&&!remembered&&!(restoredMatch===s.id&&selectedMode===null&&account.board));
     if(panel.hidden){if(enabled&&!s)stop();return}
     if(enabled){
       if(!committing&&['capture','resolve'].includes(phase)&&c!==bound){waitRemoval(tr('Turen er endret. Venter på tom skive.','Turn changed. Waiting for empty board.'));release()}
       if(phase==='guard'&&online&&c&&tracker&&(!tracker.awaitEmpty||tracker.ready())){phase='capture';bound=c;boardOccupied=false;sawMiss=false;sawOther=false;notice=''}
       if(phase==='removal')release();
     }
     manual(!enabled);
     $('saConnection').textContent=online?'● '+tr('Tilkoblet','Connected'):enabled?tr('Kobler til …','Connecting …'):tr('Manuell','Manual');
     $('saConnection').style.color=online?'#00eaf4':'';
     $('saStatus').textContent=notice||(!enabled?tr('Manuell scoring aktiv.','Manual scoring active.'):!online?tr('Venter på SEER.','Waiting for SEER.'):!c?tr('Venter på spillerens tur.','Waiting for human turn.'):phase==='guard'?tr('Venter på stabil tom skive.','Waiting for stable empty board.'):phase==='removal'?tr('Venter på tom skive.','Waiting for empty board.'):phase==='resolve'?tr('Pilene er tatt ut – retter eller registrerer runden.','Darts removed – resolving or recording visit.'):boardOccupied?tr('Ta ut pilene for å registrere runden.','Remove darts to register the visit.'):tr('Klar for kast.','Ready for throws.'));
     const display=editing?overrides:['capture','resolve'].includes(phase)?hits():last?.hits||[null,null,null];
     for(let i=0;i<3;i++){const el=$('saDart'+i);const v=display[i]||'';if(el.value!==v)el.value=v;el.disabled=editing?i>=last.hits.length:!(online&&['capture','resolve'].includes(phase)&&c===bound)}
     const p=c&&['capture','resolve'].includes(phase)?proposal(c.scores[c.turn],hits()):null;
     const compact=display.map(h=>h==='MISS'?tr('BOM','MISS'):h==='D25'?'BULL':h||'–').join(' · ');
     if($('saCompactHits').textContent!==compact)$('saCompactHits').textContent=compact;
     $('saTotal').textContent=p?(p.kind==='bust'?'BUST':p.score+' P'):display.some(Boolean)?display.reduce((n,h)=>n+(points(h)||0),0)+' P':'–';
     $('saRearm').hidden=!(enabled&&online&&phase==='guard'&&c&&tracker?.canManualRearm());
     const old=last&&s?.id===last.match?s.visits[last.index]:null;
     const editable=old?.seerHits&&s.status==='playing'&&engine.editableIndices(s,old.player).includes(last.index);
     $('saEdit').hidden=!editable||editing||phase==='resolve'||phase==='capture'&&(hits().some(Boolean)||boardOccupied);
     $('saSaveEdit').hidden=!editing;$('saCancelEdit').hidden=!editing;
     $('saZero').hidden=!canZero();
     $('saEnd').hidden=!(enabled&&online&&phase==='capture'&&c===bound&&!editing);
     $('saManual').hidden=!enabled;$('saResume').hidden=enabled||!account?.board||s?.status!=='playing';
     $('saLog').disabled=!records.length;
     if(enabled&&online&&lastPing&&Date.now()-lastPing>35000){stop('heartbeat_timeout');notice=tr('SEER svarer ikke. Manuell scoring aktiv.','SEER not responding. Manual scoring active.');return sync()}
     if(!editing){watchRemoval();schedule()}
   }
   async function connect(){
     if(enabled||!supportsMatch(current()))return;
     if(!account?.board||current().status==='finished')return;
     rememberMode('seer');
     const ticket=++epoch;enabled=true;online=false;notice='';phase='guard';sync();
     try{
       const fresh=await window.DartArenaSeerAccount.load();if(ticket!==epoch)return;
       if(!fresh?.board||fresh.userId!==account?.userId)throw Error('Owner/board');
       await scripts();if(ticket!==epoch)return;
       tracker=new SeerTrackingV2();boardRun++;log('connect_attempt');
       const s=window.io('https://autoscoring-socket.dartsorakel.com',{autoConnect:false,forceNew:true});socket=s;
       s.on('connect',()=>{if(s!==socket)return;online=true;lastPing=Date.now();guard('',true);log('connected');s.emit('join',{board_id:fresh.board});sync()});
       s.on('disconnect',()=>{if(s===socket){stop('disconnected');notice=tr('Forbindelsen brøt. Manuell scoring aktiv.','Disconnected. Manual scoring active.');sync()}});
       s.on('connect_error',()=>{if(s===socket){stop('connect_error');notice=tr('SEER utilgjengelig. Manuell scoring aktiv.','SEER unavailable. Manual scoring active.');sync()}});
       s.on('ping',()=>{if(s===socket){lastPing=Date.now();log('ping')}});
       for(const name of ['calibration-failed','board-calibration-error'])s.on(name,()=>{if(s===socket){log(name);stop('calibration_error');notice=tr('Kalibreringsfeil. Manuell scoring aktiv.','Calibration error. Manual scoring active.');sync()}});
       s.on('score',input=>{
         if(s!==socket||!online||!enabled)return;lastPing=Date.now();const score=cleanScore(input);if(!score?.throwId)return;
         if(score.calibrationError||(tracker.calibrationId&&score.calibrationId&&tracker.calibrationId!==score.calibrationId)){log('score',{score,proposal:raw()});stop('calibration_error');notice=tr('Kalibrering endret. Manuell scoring aktiv.','Calibration changed. Manual scoring active.');return sync()}
         sync();if(s!==socket)return;
         const freshFrame=!tracker.seen.has(score.throwId);
         // Before committing an automatically ended round, reopen the tracker
         // so a fresh nonempty frame can cancel a false removal boundary.
         if(phase==='resolve'&&removedBy==='empty_board'&&freshFrame&&score.observations.some(o=>o.dx||o.dy)){
           clearPending();clearEmpty();phase='capture';removedBy=null;tracker.closed=false;
           log('removal_cancelled',{reason:'nonempty_before_commit'});
         }
         if(phase==='guard'&&!context()&&!tracker.awaitEmpty){tracker.confirm();tracker.receive(score);tracker.remove()}
         else if(['capture','resolve','removal','guard'].includes(phase))tracker.receive(score);
         if(phase==='capture'&&freshFrame&&!tracker.awaitEmpty){
           const evidence=missEvidence(score);
           if(evidence.other)sawOther=true;
           if(evidence.cameras>=2)sawMiss=true;
           if(hasBoardDart()||evidence.cameras>=2)boardOccupied=true;
         }
         log('score',{score,proposal:raw(),phase});release();sync();
       });
       timer=setInterval(sync,150);s.connect();
     }catch{if(ticket===epoch){stop('connect_error');notice=tr('SEER kunne ikke startes. Manuell scoring aktiv.','SEER could not start. Manual scoring active.');sync()}}
   }
   for(let i=0;i<3;i++)$('saDart'+i).onchange=()=>{if(editing||['capture','resolve'].includes(phase)){overrides[i]=$('saDart'+i).value;clearPending();sync()}};
   $('saRearm').onclick=()=>{if(!enabled||!context()||phase!=='guard'||!tracker?.canManualRearm())return;if(!window.confirm(tr('Er skiven helt tom?','Is the board completely empty?')))return;if(tracker.manualRearm()){log('manual_rearm');sync()}};
   $('saEnd').onclick=()=>{
     if(!enabled||!online||phase!=='capture'||!context()||context()!==bound||editing)return;
     if(!window.confirm(tr('Er runden ferdig og alle pilene tatt ut? Manglende piler registreres som bom.','Is the visit finished and all darts removed? Missing darts count as misses.')))return;
     finishRemoval('manual_end');
   };
   $('saZero').onclick=()=>{
     if(!canZero())return;
     // Explicit declaration of three misses after the player has finished.
     overrides=['MISS','MISS','MISS'];
     log('manual_zero');
     finishRemoval('manual_zero');
   };
   $('saManual').onclick=()=>{rememberMode('manual');stop()};
   $('saResume').onclick=connect;
   $('saEdit').onclick=()=>{if(!last)return;$('saDetails').open=true;editing=true;clearPending();overrides=[...last.hits,...Array(3-last.hits.length).fill(null)];sync()};
   $('saCancelEdit').onclick=()=>{editing=false;overrides=[null,null,null];sync()};
   $('saSaveEdit').onclick=()=>{if(!editing||!last)return;const s=current(),h=overrides.slice(0,last.hits.length),p=proposal(last.rest,[...h,...Array(3-h.length).fill(null)]);if(!p)return;try{if(correct(s,last.index,p,h)){log('visit_corrected',{index:last.index,confirmation:{hits:h,total:p.score}});last.hits=h;editing=false;overrides=[null,null,null];sync()}}catch(e){notice=e.message;sync()}};
   $('saLog').onclick=()=>{const blob=new Blob([JSON.stringify({format:'dartarena-seer-v1',algorithm:'tracking-v2.2-auto-501-misses',gameFormat:current()?.format,events:records},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dartarena-seer-'+(current()?.format||501)+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
   // Collapsing only changes presentation, never socket state or scoring.
   panel.addEventListener('keydown',e=>e.stopPropagation());
   window.addEventListener('pagehide',()=>stop('page_left'));
   window.DartArenaSeerAccount.load().then(a=>{
     account=a;refreshSetup();
     const s=current();
     if(a&&supportsMatch(s)){
       selectedMode=readMode(s);modeMatch=s.id;
       if(s.id===restoredMatch){
         restoreLast(s);
         // Older saved matches may have SEER visits but no stored method.
         // Show a reconnect control rather than guessing whether the user switched to manual.
         if(selectedMode===null&&last)selectedMode='manual';
       }
     }
     sync();
     a?.db.auth.onAuthStateChange((event,session)=>{
       if(event==='SIGNED_OUT'||event==='SIGNED_IN'&&session?.user?.id!==account?.userId||event==='USER_UPDATED'){
         stop('access_revoked');account=null;records=[];aliases.clear();last=null;selectedMode=null;modeMatch=null;refreshSetup();sync()
       }
     });
     if(a?.board&&s?.id===restoredMatch&&supportsMatch(s)&&s.status!=='finished'&&selectedMode==='seer')connect();
   }).catch(()=>{});
   return {sync,active:()=>enabled,startSelected:()=>{if(toggle.checked)connect();else{rememberMode('unused');sync()}},stop};
 }
 return Object.freeze({supportsFormat,supportsMatch,proposal,removedVisit,missEvidence,select,mount});
});
