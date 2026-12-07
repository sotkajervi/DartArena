// Owner-only local Pentathlon experiment. No network scoring, no changes to the engine.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.DartArenaSeerPentathlon=api;
})(typeof window==='object'?window:null,function(){
 'use strict';
 function dart(hit){
   if(hit==='MISS')return {n:0,m:0};
   const m=/^([SDT])([1-9]|1[0-9]|20|25)$/.exec(hit||'');
   if(!m||m[1]==='T'&&m[2]==='25')throw Error('Velg et gyldig treff for hver kastet pil.');
   return {n:Number(m[2]),m:{S:1,D:2,T:3}[m[1]]};
 }
 function plan(E,state,hits){
   if(state?.status!=='playing'||state.current.pending.length||!Array.isArray(hits)||hits.length<1||hits.length>3)throw Error('Ingen gyldig, tom tur.');
   const c=state.current,p=c.turn,ds=hits.map(dart);
   if(!ds.every(E.isDart))throw Error('Ugyldig treff.');
   if(c.kind==='x01'){
     let rest=c.remaining[p],score=0,bust=false,checkout=false;
     for(let i=0;i<ds.length;i++){
       const d=ds[i],value=d.n*d.m;score+=value;rest-=value;
       bust=rest<0||rest===1||(rest===0&&d.m!==2);
       checkout=rest===0&&!bust;
       if((bust||checkout)&&i!==ds.length-1)throw Error('Turen sluttet tidligere. Velg riktig antall kastede piler.');
     }
     if(ds.length!==3&&!bust&&!checkout)throw Error('Velg tre piler med mindre turen er avsluttet.');
     const next=E.submitX01(state,{score,bust,doubleConfirmed:checkout,darts:ds.length});
     return {next,label:'SEER: '+(bust?'BUST':checkout?'Utsjekk '+score:String(score)),score:bust?0:score};
   }
   if(!['shanghai','clock','half'].includes(c.kind))throw Error('Øvelsen støttes ikke.');
   if(c.kind!=='clock'&&ds.length!==3)throw Error('Denne øvelsen krever tre piler.');
   let next=state;
   for(let i=0;i<ds.length;i++){
     if(next.status!=='playing'||next.current.turn!==p||next.current.done[p]||
        (i>0&&next.current.pending.length===0))throw Error('Turen er allerede avsluttet. Velg riktig antall piler.');
     next=E.submitDart(next,ds[i]);
   }
   if(next.status==='playing'&&next.current.pending.length)throw Error('Registrer resten av de tre pilene.');
   return {next,label:'SEER: '+ds.map(E.labelDart).join(' · '),score:ds.reduce((a,d)=>a+d.n*d.m,0)};
 }
 // Apply the same visit resolution as X01, but let the Pentathlon engine
 // decide the actual number of darts and all game-specific points.
 function resolve(Core,E,state,hits,tracked,missOnly=false){
   return Core.resolveVisit(hits,tracked,missOnly,values=>{
     const last=values.findLastIndex(h=>h!=null);
     if(last<0||values.slice(0,last+1).some(h=>h==null))return null;
     try{return {...plan(E,state,values.slice(0,last+1)),darts:last+1}}catch{return null}
   });
 }
 function mount({element,db,account,engine,context,commit}){
   const Core=window.DartArenaSeerCore,Recovery=window.DartArenaSeerLive501;
   const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
   const $=id=>element.querySelector('#'+id);
   element.classList.add('seer-panel');
   element.innerHTML='<div class="heading"><div><small>OWNER · BETA V2.8</small><h2>SEER · Pentathlon</h2></div></div>'+
   '<div class="seer-compact-actions"><button type="button" class="primary" id="psConnect"></button><button type="button" class="outline" id="psDisconnect" disabled></button><button type="button" class="outline" id="psSave" disabled></button></div>'+
   '<p id="psStatus" role="status"></p><div id="psVisit" hidden><p id="psTurn"></p><div class="seer-live-tiles" id="psDarts"></div><label class="field"><span id="psCountLabel"></span><select id="psCount"><option value="3">3</option><option value="2">2</option><option value="1">1</option></select></label>'+
   '<p id="psPreview" aria-live="polite"></p><div class="seer-compact-actions"><button type="button" class="primary" id="psConfirm" disabled></button><button type="button" class="outline" id="psRemoved"></button><button type="button" class="outline" id="psManual" hidden disabled></button></div></div>';
   const labels={psConnect:tr('Koble til SEER','Connect SEER'),psDisconnect:tr('Manuell scoring','Manual scoring'),psSave:tr('Lagre SEER-logg','Save SEER log'),psCountLabel:tr('Antall kastede piler','Darts thrown'),psConfirm:tr('Bekreft SEER-runde','Confirm SEER visit'),psRemoved:tr('Avslutt runden','End visit'),psManual:tr('Skiven er tom – fortsett','Board is empty – continue')};
   for(const [id,label] of Object.entries(labels))$(id).textContent=label;
   // Reuse exactly the same hit picker as local X01; discard unused panel UI.
   const temp=document.createElement('div');Core.buildCompactPanel(temp,tr);
   const dialog=temp.querySelector('#saPicker');element.append(dialog);
   for(let i=0;i<3;i++){
     const b=document.createElement('button');b.type='button';b.id='psDart'+i;b.className='seer-live-tile';
     const label=document.createElement('span');label.textContent=tr('Pil ','Dart ')+(i+1);
     const value=document.createElement('strong');value.id='psHit'+i;b.append(label,value);$('psDarts').append(b);
     b.onclick=()=>openPicker(i);
   }
   let owner=true,socket=null,connecting=false,connected=false,timer=null,visit=null,phase='guard',bound=null,overrides=[null,null,null],records=[],aliases=Core.aliaser(),boardIndex=0,board=null,authEpoch=0,committing=false,notice='',picker=null,pending=null,occupied=false,sawMiss=false,sawOther=false,lastCompleteEmpty=false,lastPing=0,autoAttempted=false,recoveryHint='';
   const recovery=Recovery.createSingleDartRecovery();
   const proposal=()=>visit?[1,2,3].map(n=>Core.select(visit.darts.get(n),SeerVisit)):[null,null,null];
   const tracked=()=>[1,2,3].map(n=>!!visit?.darts.has(n));
   const hits=()=>proposal().map((h,i)=>overrides[i]??h);
   const active=()=>{const c=context();return owner&&connected&&['capture','resolve'].includes(phase)&&!!c&&c.state===bound&&!committing};
   function record(event,extra={}){
     const c=context();records.push({seq:records.length+1,at:new Date().toISOString(),event,source:'live',board,stage:c?.stage??null,player:c?.player??null,...extra});$('psSave').disabled=!records.length;
   }
   function clearPending(){if(pending!==null){clearTimeout(pending);pending=null}}
   function closePicker(){picker=null;if(dialog.open)dialog.close()}
   function openPicker(i){
     if(!active()||i>=Number($('psCount').value))return;
     clearPending();picker={i,bound};$('saPickerTitle').textContent=tr('Korriger pil ','Correct dart ')+(i+1);
     for(const b of dialog.querySelectorAll('[data-hit]'))b.setAttribute('aria-pressed',String(b.dataset.hit===hits()[i]));
     if(!dialog.open)dialog.showModal();
   }
   $('saPickerClose').onclick=()=>{closePicker();sync()};
   dialog.addEventListener('cancel',e=>{e.preventDefault();closePicker();sync()});
   dialog.addEventListener('close',()=>{if(!dialog.open&&picker){picker=null;sync()}});
   dialog.addEventListener('click',e=>{
     const b=e.target.closest('[data-hit]');if(!b||!picker)return;
     if(!active()||picker.bound!==bound){closePicker();sync();return}
     if(Core.points(b.dataset.hit)!==null)overrides[picker.i]=b.dataset.hit;
     closePicker();sync();
   });
   function guard(reason='',verified=false){
     closePicker();clearPending();removalWatch.cancel();recovery.reset();recoveryHint='';phase='guard';bound=null;overrides=[null,null,null];$('psCount').value='3';occupied=false;sawMiss=false;sawOther=false;notice=reason;
     if(visit){visit.remove();visit.emptyStreak=0;visit.lastEmpty=false;visit.startupEmptyAt=null;if(verified){visit.awaitEmpty=false;visit.rearmAfter=0;visit.manualAfter=0}}
     lastCompleteEmpty=false;
   }
   function finishRemoval(){
     if(!active()||phase!=='capture'||!Core.hasEmptyEvidence(visit)||!lastCompleteEmpty)return;
     phase='resolve';visit.confirm();record('visit_end_detected',{proposal:proposal(),tracked:tracked(),reason:'empty_board'});sync();
   }
   const removalWatch=Core.createRemovalWatch({eligible:()=>active()&&phase==='capture'&&occupied&&lastCompleteEmpty&&Core.hasEmptyEvidence(visit),identity:()=>bound,finish:finishRemoval});
   function apply(c,result,reason){
     if(!active()||picker||context()?.state!==c.state||!result)return;
     clearPending();const auto=proposal(),used=result.hits,verified=lastCompleteEmpty&&(Core.hasEmptyEvidence(visit)||(reason==='manual_end'&&visit.lastEmpty));
     committing=true;
     try{
       if(!commit(c.state,used))throw Error('Turn changed');
       for(let i=0;i<used.length;i++)if(overrides[i]!==null&&used[i]!==auto[i])record('correction',{stage:c.stage,player:c.player,correction:{dart:i+1,hit:used[i],throwId:visit.lastId}});
       record('visit_confirmed',{stage:c.stage,player:c.player,confirmation:{hits:used,total:used.reduce((n,h)=>n+Core.points(h),0),credited:result.p.score,proposal:auto,assumedMisses:result.assumed||[],endReason:reason}});
       if(verified)record('darts_removed',{reason});
       guard('',verified);
     }catch(e){guard(tr('SEER stoppet. Kontroller runden.','SEER stopped. Check the visit.'));stop('commit_error')}
     finally{committing=false;sync()}
   }
   function resultFor(c){
     if(!c||!active())return null;
     const h=hits(),count=Number($('psCount').value);
     if(count!==3){
       if(h.slice(count).some(Boolean)||tracked().slice(count).some(Boolean))return null;
       const used=h.slice(0,count);if(!used.every(Boolean))return null;
       try{return {p:plan(engine,c.state,used),hits:used,assumed:[]}}catch{return null}
     }
     return resolve(Core,engine,c.state,h,tracked(),sawMiss&&!sawOther);
   }
   function sync(){
     if(!owner)return;
     const c=context(),now=Date.now();
     if(!autoAttempted&&c&&account?.defaultEnabled&&account.board){autoAttempted=true;void connect()}
     if(!committing&&['capture','resolve'].includes(phase)&&(!c||c.state!==bound))guard(tr('Turen er endret. Tøm skiven.','Turn changed. Clear the board.'));
     if(connected&&now-lastPing>Core.timing.heartbeatTimeoutMs){stop('heartbeat_timeout');return}
     if(connected&&phase==='guard'&&c&&(!visit.awaitEmpty||visit.ready(now)||Core.tryStartupRearm(visit,true,now))){phase='capture';bound=c.state;notice=''}
     const capture=active(),auto=proposal(),h=hits(),count=Number($('psCount').value);
     $('psVisit').hidden=!socket;
     $('psTurn').textContent=c?c.name+' · '+c.target:tr('Ingen aktiv menneskelig tur','No active human turn');
     $('psStatus').textContent=(notice||(connecting?tr('Kobler til …','Connecting …'):!connected?tr('Frakoblet','Disconnected'):phase==='guard'?tr('Venter på tom skive / aktiv tur …','Waiting for empty board / active turn …'):phase==='resolve'?tr('Kontroller uavklarte piler.','Check unresolved darts.'):tr('Klar for kast – ta ut pilene etter runden.','Ready for throws – remove darts after the visit.')))+(connected?' · '+(recoveryHint||tr('Uttakstest aktiv (kun logg)','Removal test active (log only)')):'');
     $('psConnect').disabled=!!socket||connecting||!account?.board;$('psDisconnect').disabled=!socket&&!connecting;
     for(let i=0;i<3;i++){const b=$('psDart'+i);$('psHit'+i).textContent=h[i]==='MISS'?tr('BOM','MISS'):h[i]==='D25'?'BULL':h[i]==='S25'?'25':h[i]||(tracked()[i]?'?':'–');b.disabled=!capture||i>=count;b.dataset.uncertain=String(tracked()[i]&&!h[i]);b.dataset.corrected=String(overrides[i]!==null)}
     $('psCount').disabled=!capture;$('psRemoved').disabled=!capture;
     $('psManual').hidden=phase!=='guard'||!connected||!visit?.canManualRearm(now);$('psManual').disabled=$('psManual').hidden||!c;
     const result=resultFor(c);
     const exact=h.slice(0,count).every(Boolean)&&!h.slice(count).some(Boolean);
     $('psPreview').textContent=capture?(exact&&result?result.p.label:tr('Korriger uavklarte piler ved behov.','Correct unresolved darts if needed.')):'';
     // Explicit confirmation is a fallback, not needed for normal automatic removal.
     $('psConfirm').disabled=!capture||!exact||!result||!!picker;
     removalWatch.sync();
     if(phase==='resolve'&&result&&!picker&&capture&&lastCompleteEmpty&&Core.hasEmptyEvidence(visit)){
       if(pending===null)pending=setTimeout(()=>{pending=null;const live=context();if(live?.state===c.state&&phase==='resolve'&&lastCompleteEmpty&&Core.hasEmptyEvidence(visit)&&!picker)apply(live,resultFor(live),'empty_board')},Core.timing.commitQuietMs);
     }else clearPending();
   }
   function stop(reason='manual_disconnect'){
     if(socket||connecting)record(reason);
     authEpoch++;const previous=socket;socket=null;connecting=false;connected=false;Core.closeSocket(previous);
     if(timer!==null){clearInterval(timer);timer=null}
     guard('');visit=null;sync();
   }
   async function connect(){
     if(!owner||socket||connecting||!account?.board)return;
     autoAttempted=true;const ticket=++authEpoch;connecting=true;notice='';sync();
     try{
       const fresh=await window.DartArenaSeerAccount.load();if(ticket!==authEpoch||!owner)return;
       if(!fresh?.board||fresh.userId!==account.userId)throw Error('Owner');
       await Core.loadDependencies();if(ticket!==authEpoch||!owner)return;
       visit=Core.createTracker(SeerTrackingV2,{stablePlurality:true});guard();board='board-'+(++boardIndex);record('connect_attempt');
       const s=Core.createSocket();socket=s;connecting=false;
       s.on('connect',()=>{if(socket!==s||!owner)return;connected=true;lastPing=Date.now();guard();record('connected');Core.join(s,fresh.board);sync()});
       s.on('disconnect',()=>{if(socket===s)stop('disconnected')});
       s.on('connect_error',()=>{if(socket===s)stop('connect_error')});
       s.on('ping',()=>{if(socket===s){lastPing=Date.now();record('ping');sync()}});
       for(const name of ['calibration-failed','board-calibration-error'])s.on(name,()=>{if(socket===s)stop(name)});
       s.on('score',input=>{
         if(socket!==s||!owner||!connected)return;lastPing=Date.now();
         const score=Core.cleanScore(input,aliases.alias);if(!score?.throwId||visit.seen.has(score.throwId))return;
         sync();if(socket!==s)return;
         if(score.calibrationError){record('score',{score,proposal:proposal(),phase});stop('calibration_error');return}
         const changed=visit.calibrationId!=null&&score.calibrationId!=null&&visit.calibrationId!==score.calibrationId;
         if(changed&&['capture','resolve'].includes(phase)&&occupied){
           record('calibration_review_required',{score,proposal:proposal()});stop('calibration_changed');return;
         }
         if(score.calibrationId!=null)visit.calibrationId=score.calibrationId;
         const empty=Core.completeEmptySnapshot(score);
         if(phase==='resolve'&&!empty){clearPending();phase='capture';visit.closed=false}
         // A verified empty board can arm a new human turn, but never capture
         // throws while a review/modal/manual entry or an AI turn is active.
         if(phase==='guard'&&!context()){visit.confirm();visit.receive(score);visit.remove();visit.closed=false;if(!empty){visit.emptyStreak=0;visit.lastEmpty=false;visit.startupEmptyAt=null}}
         else visit.receive(score);
         lastCompleteEmpty=empty;
         if(phase==='capture'){
           const e=Core.missEvidence(score);if(e.other)sawOther=true;if(e.cameras>=2)sawMiss=true;
           if(Core.hasBoardDart(visit)||e.cameras>=2)occupied=true;
           if(!picker&&!overrides.some(h=>h!==null)){
             const candidate=recovery.observe(score,proposal());
             if(candidate){const {event,...details}=candidate;record(event,details);if(event==='recovery_candidate')recoveryHint=tr('TEST: mulig gjenregistrering ','TEST: possible recovery ')+details.hit}
           }else recovery.reset();
         }
         record('score',{score,proposal:proposal(),phase});sync();
       });
       timer=setInterval(sync,Core.timing.pollMs);s.connect();sync();
     }catch{if(ticket===authEpoch){stop('connect_error');notice=tr('Kunne ikke koble til SEER.','Could not connect to SEER.');sync()}}
   }
   $('psConnect').onclick=connect;$('psDisconnect').onclick=()=>{autoAttempted=true;stop()};
   $('psManual').onclick=()=>{
     if(!connected||phase!=='guard'||!context()||!visit.canManualRearm())return;
     if(window.confirm(tr('Er skiven helt tom?','Is the board completely empty?'))&&visit.manualRearm()){record('manual_rearm');sync()}
   };
   $('psRemoved').onclick=()=>{
     if(!active()||picker||!window.confirm(tr('Er alle piler tatt ut? Manglende, ikke observerte piler regnes som bom.','Are all darts removed? Missing, unobserved darts count as misses.')))return;
     apply(context(),resultFor(context()),'manual_end');
   };
   $('psConfirm').onclick=()=>{if(!$('psConfirm').disabled)apply(context(),resultFor(context()),'manual_confirm')};
   $('psCount').onchange=()=>{clearPending();sync()};
   $('psSave').onclick=()=>{
     if(!owner||!records.length)return;
     const blob=new Blob([JSON.stringify({format:'dartarena-seer-pentathlon-v1',algorithm:'tracking-v2.8-pentathlon-shadow',events:records},null,2)],{type:'application/json'});
     const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dartarena-seer-pentathlon-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   };
   element.addEventListener('keydown',e=>e.stopPropagation());
   db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'||event==='SIGNED_IN'&&session?.user?.id!==account.userId){owner=false;stop('access_revoked');records=[];aliases.clear();element.hidden=true}});
   window.addEventListener('pagehide',()=>{autoAttempted=true;stop('page_left')});
   element.hidden=false;sync();return {sync};
 }
 return Object.freeze({dart,plan,resolve,mount});
});
