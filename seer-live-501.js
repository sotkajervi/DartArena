// Automatic local X01 bridge. Reuses the shared tracker and existing X01 engine.
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./seer-core.js'):root.DartArenaSeerCore);if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerLive501=api;
})(typeof window==='object'?window:null,function(Core){
 'use strict';
 const {points,missEvidence,select}=Core;
 const supportsFormat=format=>[170,301,501,1001].includes(Number(format));
 const supportsMatch=s=>!!s&&supportsFormat(s.format)&&(!s.doubleIn||Number(s.format)===301);
 const needsDoubleIn=s=>s?.doubleIn===true&&s.entered?.[s.turn]!==true;
 function countedHits(hits,needsOpening=false){
   let opened=!needsOpening,doubleIn=false;
   const effective=hits.map(h=>{
     if(opened||h==null)return h;
     if(h.startsWith('D')){opened=true;doubleIn=true;return h}
     return 'MISS';
   });
   return {effective,doubleIn};
 }
 function needsOpeningBefore(s,index){
   const v=s?.visits?.[index];
   return !!v&&s.doubleIn===true&&!s.visits.slice(0,index).some(x=>x.player===v.player&&x.leg===v.leg&&(x.set||1)===(v.set||1)&&x.doubleInConfirmed===true);
 }
 function scoreProposal(rest,hits){
   if(!Number.isInteger(rest)||rest<2||!Array.isArray(hits)||hits.length!==3)return null;
   let score=0;
   for(let i=0;i<3;i++){
     const h=hits[i],value=points(h);if(value===null)return null;
     score+=value;rest-=value;
     if(rest<0||rest===1||rest===0){
       if(hits.slice(i+1).some(h=>h!==null&&h!=='MISS'))return null;
       const checkout=rest===0&&h[0]==='D';
       return {score,kind:checkout?'checkout':'bust',darts:i+1,options:checkout?{doubleConfirmed:true,darts:i+1}:{bust:true}};
     }
   }
   return {score,kind:'score',darts:3,options:{}};
 }
 function proposal(rest,hits,opening=false){
   if(!Array.isArray(hits)||hits.length!==3||hits.some(h=>h!=null&&points(h)===null))return null;
   const {effective,doubleIn}=countedHits(hits,opening),p=scoreProposal(rest,effective);
   // Never treat a positive physical dart after a terminal hit as an empty slot.
   if(!p||hits.slice(p.darts).some(h=>h!==null&&h!=='MISS'))return null;
   return doubleIn?{...p,options:{...p.options,doubleInConfirmed:true}}:p;
 }
 // Only explicit edits may end a visit before the last recorded dart.
 function editedProposal(s,index,hits){
   const v=s.visits[index],opening=needsOpeningBefore(s,index);
   for(let n=1;n<=hits.length;n++){
     const p=proposal(v.remaining+v.score,[...hits.slice(0,n),...Array(3-n).fill(null)],opening);
     if(p)return p;
   }
   return null;
 }
 async function confirmCheckout(s,index,darts,extra=0){
   const count=s.visits.length-index-1;
   const en=window.DartArenaI18n?.getLanguage?.()==='en';
   const name=s.players[s.visits[index].player];
   const message=en?
     name+' wins the leg on dart '+darts+'. Later darts removed: '+extra+'. Later visits removed: '+count+'.':
     name+' vinner leget på pil '+darts+'. Senere piler som fjernes i runden: '+extra+'. Senere kasterunder som fjernes: '+count+'.';
   return await window.DartArenaDialog.confirm(message,{title:en?'Confirm checkout':'Bekreft utgang',confirmText:en?'Confirm':'Bekreft'});
 }
 // Pure, provisional display; never commit from this calculation.
 function previewVisit(rest,hits,tracked,opening=false){
   const terminal=Core.earlyResolvedVisit(hits,tracked,h=>proposal(rest,h,opening));
   if(terminal)return {total:terminal.p.score,rest:terminal.p.kind==='bust'?rest:0,kind:terminal.p.kind};
   hits=countedHits(hits,opening).effective;
   const total=hits.reduce((n,h)=>n+(points(h)??0),0);
   const last=hits.findLastIndex(h=>points(h)!==null);
   if(tracked.some((v,i)=>v&&points(hits[i])===null)||hits.some((h,i)=>i<last&&points(h)===null))return {total,rest:null,kind:'unknown'};
   let remaining=rest;
   for(let i=0;i<hits.length;i++){
     const h=hits[i],v=points(h);if(v===null)break;
     remaining-=v;
     if(remaining<=1){
       if(hits.slice(i+1).some(Boolean))return {total,rest:null,kind:'unknown'};
       return remaining===0&&h[0]==='D'?{total,rest:0,kind:'checkout'}:{total,rest,kind:'bust'};
     }
   }
   return {total,rest:remaining,kind:'score'};
 }
 function removedVisit(rest,hits,tracked,missOnly=false,opening=false){return Core.resolveVisit(hits,tracked,missOnly,h=>proposal(rest,h,opening))}
 // Experimental, read-only removal diagnostics. Never writes into the tracker or scoring.
 function mount({setup,panel,format,context,current,manual,engine,submit,correct,modeKey='dartarena-seer-local-501-mode-v1',autoStartDefault=false,showManualPanel=()=>false}){
   const $=id=>document.getElementById(id),toggle=$('seer501Toggle'),hint=$('seer501SetupHint');
   const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
   let account=null,socket=null,epoch=0,enabled=false,online=false,tracker=null,phase='off',bound=null,overrides=[null,null,null],timer=null,pending=null,committing=false,records=[],aliases=Core.aliaser(),boardRun=0,last=null,editing=false,notice='',lastPing=0,hasData=false,fault='',health=null,collecting=false,boardOccupied=false,removedBy=null,sawMiss=false,sawOther=false;
   // Match-scoped preference is separate from score/undo snapshots and never contains Board ID.
   const restoredMatch=current()?.id||null;
   let selectedMode=null,modeMatch=null,startupMatch=null,startupAllowed=false,preparing=false,preflightEmptyAt=null,firstStartPending=false,setupChoice=false,picker=null,editDraft=null,editState=null;
   // A normal recalibration is not a fault. Never associate physical tracks across calibration epochs.
   let calibrationBoundary=false,calibrationReview=false,reviewApproved=false,lastCompleteEmpty=false,captureGuard=Core.createCaptureGuard(),captureOrder=null;
   // Owner-only SEER is already enforced by the account adapter; only exact-triplet recovery can affect scoring.
   const recoveryTest=true;
   const recovery=Core.createSingleDartRecovery(),diagnostic=Core.createRemovalDiagnostic(),hitDiagnostic=Core.createHitEvidenceDiagnostic();let recoveryHint='',verifiedRecovery=null;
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
   Core.buildCompactPanel(panel,tr);
   const pickerDialog=$('saPicker'),matchLog=$('saMatchLog');
   if(matchLog){matchLog.textContent=tr('Kastelogg','Throw log');matchLog.onclick=exportLog;}
   function closePicker(){picker=null;if(pickerDialog.open)pickerDialog.close()}
   const liveEditable=()=>enabled&&online&&!editing&&!committing&&['capture','resolve'].includes(phase)&&!!bound&&context()===bound;
   function openPicker(i,previous=false){
     if(previous?(!validEdit()||i>=editDraft.length):!liveEditable())return;
     picker={index:i,state:previous?editState:bound,previous};clearPending();
     $('saPickerTitle').textContent=tr('Korriger pil ','Correct dart ')+(i+1);
     const hit=previous?editDraft[i]:hits()[i];
     for(const b of pickerDialog.querySelectorAll('[data-hit]'))b.setAttribute('aria-pressed',String(b.dataset.hit===hit));
     if(!pickerDialog.open)pickerDialog.showModal();
     sync();
   }
   function editableLast(s){
      const old=last&&s?.id===last.match?s.visits[last.index]:null;
      return !!(old?.seerHits&&s.status==='playing'&&engine.editableIndices(s,old.player).includes(last.index));
    }
    function validEdit(){return editing&&!!editDraft&&current()===editState&&editableLast(editState)}
    function cancelEdit(){if(picker?.previous)closePicker();editing=false;editDraft=null;editState=null}
    for(let i=0;i<3;i++){
      $('saTile'+i).onclick=()=>openPicker(i);
      $('saDart'+i).parentElement.hidden=true;
      const b=document.createElement('button');b.type='button';b.id='saEditTile'+i;b.className='seer-live-tile';
      const label=document.createElement('span');label.textContent=tr('Pil ','Dart ')+(i+1);
      const value=document.createElement('strong');value.id='saEditTileHit'+i;
      b.append(label,value);$('saDarts').append(b);b.onclick=()=>openPicker(i,true);
    }
   $('saPickerClose').onclick=()=>{closePicker();sync()};
   pickerDialog.addEventListener('cancel',e=>{e.preventDefault();closePicker();sync()});
   pickerDialog.addEventListener('close',()=>{if(!pickerDialog.open&&picker){picker=null;sync()}});
   pickerDialog.addEventListener('click',e=>{
     const b=e.target.closest('[data-hit]');if(!b||!picker)return;
     if(picker.previous?(!validEdit()||picker.state!==editState):(!liveEditable()||picker.state!==bound)){closePicker();sync();return}
     const i=picker.index,h=b.dataset.hit;if(points(h)===null)return;
     if(picker.previous)editDraft[i]=h;else{overrides[i]=h;log('correction_selected',{dart:i+1,hit:h,phase});reviewApproved=false;clearPending()}closePicker();sync();
   });
   function renderLive(c){
     const active=liveEditable()&&!!c;
     $('saLiveDarts').hidden=!active;
     for(let i=0;i<2;i++){
       const el=$('saRest'+i);if(el){el.hidden=!active||c.turn!==i;if(el.hidden)el.textContent=''}
     }
     if(!active)return;
     const h=hits(),t=tracked(),view=previewVisit(c.scores[c.turn],h,t,needsDoubleIn(c));
     for(let i=0;i<3;i++){
       const b=$('saTile'+i),label=h[i]==='MISS'?tr('BOM','MISS'):h[i]==='D25'?'BULL':h[i]==='S25'?'25':h[i]|| (t[i]?'?':'–');
       $('saTileHit'+i).textContent=label;b.dataset.uncertain=String(t[i]&&!h[i]);b.dataset.corrected=String(overrides[i]!==null);b.setAttribute('aria-label',tr('Korriger pil ','Correct dart ')+(i+1)+': '+label);
     }
     $('saLiveTotal').textContent=view.total+' '+tr('POENG','POINTS')+(view.kind==='unknown'?' ?':'');
     const el=$('saRest'+c.turn);if(el){el.dataset.kind=view.kind;el.textContent='Rest: '+(view.rest===null?'–':view.rest)+(view.kind==='bust'?' · BUST':view.kind==='checkout'?' · '+tr('UT','OUT'):'');}
   }
   const alias=aliases.alias;
   const raw=()=>tracker?[1,2,3].map(n=>tracker.darts.has(n)?select(tracker.darts.get(n),SeerVisit):null):[null,null,null];
   const hits=()=>Core.mergeVerifiedRecovery(raw().map((h,i)=>overrides[i]===null?h:overrides[i]||null),verifiedRecovery);
   let performance=null;
   function log(event,extra={}){performance?.event(event,extra);records.push({seq:records.length+1,at:new Date().toISOString(),event,source:'live',board:'board-'+boardRun,...extra})}
   function clearPending(){if(pending){clearTimeout(pending.timer);pending=null}}
   function clearEmpty(){removalWatch.cancel()}
   function tracked(){return [1,2,3].map(n=>!!tracker?.darts.has(n))}
   function hasBoardDart(){return Core.hasBoardDart(tracker)}
   const removalEvidence=()=>Core.hasRemovalEvidence(tracker,lastCompleteEmpty,calibrationBoundary?[]:raw(),tracked(),calibrationBoundary?[]:overrides);
   const missOnly=()=>sawMiss&&!sawOther;
   function canZero(){return !calibrationReview&&enabled&&online&&phase==='capture'&&!!context()&&context()===bound&&!editing&&!sawOther&&!hits().some(h=>points(h)>0)}
   function finishRemoval(source){
     const c=context();if(!enabled||!online||editing||phase!=='capture'||!c||c!==bound)return;
     clearEmpty();clearPending();removedBy=source;phase='resolve';tracker.confirm();
     log('visit_end_detected',{reason:source,proposal:raw(),tracked:tracked(),missOnlyEvidence:missOnly()});
     // Unresolved darts remain directly editable in the visible tiles.
     sync();
   }
   const removalWatch=Core.createRemovalWatch({
     eligible:()=>enabled&&online&&phase==='capture'&&!editing&&boardOccupied&&removalEvidence()&&context()===bound,
     identity:()=>bound,finish:()=>finishRemoval('empty_board')
   });
   function watchRemoval(){removalWatch.sync()}
   function guard(reason,reset=true){captureOrder?.clear();collecting=false;recovery.reset();diagnostic.reset();hitDiagnostic.reset();recoveryHint='';verifiedRecovery=null;cancelEdit();lastCompleteEmpty=false;calibrationBoundary=false;calibrationReview=false;reviewApproved=false;closePicker();startupWatch.cancel();startupAllowed=false;clearPending();clearEmpty();boardOccupied=false;sawMiss=false;sawOther=false;removedBy=null;bound=null;overrides=[null,null,null];phase='guard';notice=reason||'';if(reset&&tracker)tracker.remove()}
   function waitRemoval(reason){closePicker();clearPending();clearEmpty();bound=null;phase='removal';notice=reason||'';tracker?.confirm()}
   function release(){
     if(!tracker||phase!=='removal'||!Core.hasEmptyEvidence(tracker))return;
     log('darts_removed');guard('',true);
   }
   function refreshSetup(){
     setup.hidden=!account||!supportsFormat(format.value);
     toggle.disabled=!account?.board||!supportsFormat(format.value);
     toggle.checked=!toggle.disabled&&setupChoice;
     hint.textContent=account?.board?tr('Lagret Board ID brukes automatisk.','Saved board ID is used automatically.'):tr('Lagre Board ID i Min profil først.','Save Board ID in My profile first.');
   }
   function preflightReady(){
     return preparing&&online&&tracker&&preflightEmptyAt!==null&&Date.now()>=Math.max(preflightEmptyAt+Core.timing.startupQuietMs,tracker.rearmAfter);
   }
   function setupHint(){
     if(!account?.board||!supportsFormat(format.value))return;
     hint.textContent=preparing?(!online?tr('Kobler til SEER …','Connecting to SEER …'):preflightReady()?tr('SEER klar – skiven er tom.','SEER ready – board empty.'):(hasData||health?.ready)?tr('SEER tilkoblet – venter på tom skive.','SEER connected – waiting for empty board.'):tr('SEER tilkoblet – venter på kastdata.','SEER connected – waiting for board data.')):notice||tr('Lagret Board ID brukes automatisk.','Saved board ID is used automatically.');
   }
   function prepareSelected(){
     if(current())return;
     if(toggle.checked&&!toggle.disabled){if(!enabled)connect(true)}
     else if(preparing)stop('setup_disabled');
     setupHint();
   }
   format.addEventListener('change',()=>{refreshSetup();prepareSelected()});
   toggle.addEventListener('change',()=>{if(!current()&&!toggle.disabled)setupChoice=toggle.checked;prepareSelected()});
   function resetSetup(){if(current())return;setupChoice=account?.defaultEnabled===true;refreshSetup();prepareSelected()}
   let cancelAccessWatch=()=>{};
   function stop(reason='manual_disconnect'){
     cancelAccessWatch();cancelAccessWatch=()=>{};
     captureOrder?.clear();captureOrder=null;epoch++;collecting=false;recovery.reset();diagnostic.reset();hitDiagnostic.reset();recoveryHint='';verifiedRecovery=null;cancelEdit();lastCompleteEmpty=false;calibrationBoundary=false;calibrationReview=false;reviewApproved=false;closePicker();startupWatch.cancel();startupAllowed=false;preparing=false;preflightEmptyAt=null;firstStartPending=false;clearPending();clearEmpty();boardOccupied=false;sawMiss=false;sawOther=false;removedBy=null;if(timer!==null){clearInterval(timer);timer=null}
     if(socket){log(reason);const s=socket;socket=null;Core.closeSocket(s)}
     performance?.close();performance=null;
     enabled=false;online=false;phase='off';bound=null;tracker=null;editing=false;overrides=[null,null,null];hasData=false;health=null;fault=Core.connectionFault(reason,tr);notice=fault;if(fault)$('saDetails').open=true;manual(true);sync();
   }
   const cleanScore=input=>Core.cleanScore(input,alias);
   function schedule(){
     const c=context(),h=hits(),result=c&&phase==='resolve'&&c===bound&&!editing&&!picker?removedVisit(c.scores[c.turn],h,tracked(),missOnly(),needsDoubleIn(c)):null;
     if(!online||!enabled||!result||committing||(calibrationReview&&!reviewApproved)){clearPending();return}
     const {p,hits:used,assumed,ignoredTrailing=[]}=result,key=h.join('|')+'|'+p.kind+'|'+p.score;
     if(pending?.key===key&&pending.state===c)return;
     clearPending();pending={key,state:c,timer:setTimeout(()=>{
       pending=null;if(!enabled||!online||editing||picker||(calibrationReview&&!reviewApproved)||phase!=='resolve'||context()!==c||bound!==c||hits().join('|')!==h.join('|')||(removedBy==='empty_board'&&!removalEvidence()))return;
       const before=raw(),source=removedBy,onlyMiss=missOnly(),singleVerified=source==='empty_board'&&removalEvidence()&&!Core.hasEmptyEvidence(tracker);
       committing=true;waitRemoval('');
       try{
         if(!submit(c,p,used))throw Error('Turn changed');
         last={index:current().visits.length-1,hits:used,rest:c.scores[c.turn],match:c.id,player:c.turn};
         for(let i=0;i<used.length;i++)if(overrides[i]!==null&&before[i]!==used[i]&&!assumed.includes(i+1))log('correction',{correction:{dart:i+1,hit:used[i],throwId:tracker.lastId}});
         if(ignoredTrailing.length)log('unused_darts_ignored',{slots:ignoredTrailing,kind:p.kind,used:used.length});
         log('visit_confirmed',{confirmation:{hits:used,total:p.score,credited:p.kind==='bust'?0:p.score,kind:p.kind,proposal:before,assumedMisses:assumed,missOnlyEvidence:onlyMiss,endReason:source},player:c.turn});
         if(current()?.status==='finished'){
            log('darts_removed',{reason:source});stop('match_finished');
           }else if(source==='manual_end'||source==='manual_zero'){
             // A confirmed manual end plus the latest complete empty snapshot is
             // sufficient even if the device sends only one empty frame.
             // Never bypass the guard on an occupied/partial latest snapshot,
             // or for the separate manual-zero action.
             const verifiedManualEmpty=source==='manual_end'&&lastCompleteEmpty&&tracker.lastEmpty;
             log('darts_removed',{reason:source});guard('',true);
             if(verifiedManualEmpty){
               tracker.awaitEmpty=false;tracker.emptyStreak=0;tracker.lastEmpty=false;
               tracker.rearmAfter=0;tracker.manualAfter=0;
               log('manual_end_auto_rearm',{reason:'confirmed_complete_empty'});
             }
           }else if(singleVerified){
             log('darts_removed',{reason:'verified_single_empty'});guard('',true);
             tracker.awaitEmpty=false;tracker.emptyStreak=0;tracker.lastEmpty=false;
             tracker.rearmAfter=0;tracker.manualAfter=0;
             log('single_empty_auto_rearm');
           }else release();
       }catch{stop('commit_error');notice=tr('Automatisk registrering stoppet. Bruk manuell scoring.','Automatic scoring stopped. Use manual scoring.')}
       finally{committing=false;sync()}
     },Core.timing.commitQuietMs)};
   }
   function startupReady(reason){
     startupAllowed=false;startupWatch.cancel();log('startup_auto_rearm',{reason});
   }
   const startupWatch=Core.createStartupWatch({
     tracker:()=>tracker,
     eligible:()=>enabled&&online&&startupAllowed&&phase==='guard'&&!!context(),
     finish:()=>{startupReady('verified_empty_deadline');sync()},
     report:state=>log('startup_deadline_blocked',state)
   });
   function sync(){
     const s=current(),c=context();
     if(matchLog)matchLog.hidden=!account||!supportsMatch(s)||!records.length;
      if(s?.status==='finished'&&enabled&&!committing){stop('match_finished');return}
     if(preparing&&!s){closePicker();renderLive(null);panel.hidden=true;setupHint();if(online&&lastPing&&Date.now()-lastPing>Core.timing.heartbeatTimeoutMs){stop('heartbeat_timeout');notice=tr('SEER svarer ikke.','SEER not responding.');setupHint()}return}
     if(preparing&&s&&(!toggle.checked||!supportsMatch(s))){stop('setup_cancelled');return}
     if(s&&modeMatch!==s.id){
       selectedMode=account?readMode(s):null;modeMatch=s.id;
       if(last?.match!==s.id)last=null;
     }
     const remembered=selectedMode==='seer'||selectedMode==='manual';
     panel.hidden=!account||!supportsMatch(s)||(!showManualPanel()&&!enabled&&!toggle.checked&&!records.length&&!remembered&&!(restoredMatch===s.id&&selectedMode===null&&account.board));
     if(panel.hidden){cancelEdit();closePicker();renderLive(null);if(enabled&&!s)stop();return}
     if(enabled){
       if(!committing&&['capture','resolve'].includes(phase)&&c!==bound){waitRemoval(tr('Turen er endret. Venter på tom skive.','Turn changed. Waiting for empty board.'));release()}
       if(phase==='guard'&&online&&c&&tracker){
         if(preparing&&preflightReady()){
           preparing=false;preflightEmptyAt=null;tracker.closed=false;tracker.awaitEmpty=false;startupMatch=s.id;rememberMode('seer');log('setup_ready_adopted');
         }
         if(!preparing&&Core.tryStartupRearm(tracker,startupAllowed))startupReady('verified_empty_poll');
         if(!preparing&&(!tracker.awaitEmpty||tracker.ready())){startupWatch.cancel();startupAllowed=false;phase='capture';firstStartPending=false;bound=c;boardOccupied=false;sawMiss=false;sawOther=false;notice=''}
       }
       if(!committing&&phase==='removal')release();
     }
     manual(!enabled);
     Core.renderConnectionStatus($('saConnection'),tr,{connected:online,connecting:enabled&&!online,hasData,ready:liveEditable()&&!calibrationReview,fault,health});
     $('saStatus').textContent=notice||(!enabled?tr('Manuell scoring aktiv.','Manual scoring active.'):!online?tr('Venter på SEER.','Waiting for SEER.'):!(hasData||health?.ready)?tr('Venter på kastdata fra SEER. Første kast kan registreres etter Start.','Waiting for SEER board data. First throw can be captured after Start.'):!c?tr('Venter på spillerens tur.','Waiting for human turn.'):phase==='guard'?tr('Venter på stabil tom skive.','Waiting for stable empty board.'):phase==='removal'?tr('Venter på tom skive.','Waiting for empty board.'):phase==='resolve'?tr('Pilene er tatt ut – retter eller registrerer runden.','Darts removed – resolving or recording visit.'):collecting?tr('Piluttak – venter på tom skive.','Collecting darts – waiting for empty board.'):boardOccupied?tr('Ta ut pilene for å registrere runden.','Remove darts to register the visit.'):tr('Klar for kast.','Ready for throws.'));
     if(editing&&!validEdit())cancelEdit();
     if(picker&&(picker.previous?(!validEdit()||picker.state!==editState):(!liveEditable()||picker.state!==bound)))closePicker();
     renderLive(c);
     $('saDarts').hidden=!editing;
     const liveDisplay=phase==='resolve'||phase==='capture'&&(boardOccupied||hits().some(Boolean));
     const display=editing?editDraft:liveDisplay?hits():last?.hits||[null,null,null];
     for(let i=0;i<3;i++){const el=$('saDart'+i);const v=display[i]||'';if(el.value!==v)el.value=v;el.disabled=editing?i>=editDraft.length:!(online&&['capture','resolve'].includes(phase)&&c===bound);
       const b=$('saEditTile'+i);b.hidden=!editing||i>=editDraft.length;b.disabled=!editing||i>=editDraft.length;
       const label=v==='MISS'?tr('BOM','MISS'):v==='D25'?'BULL':v==='S25'?'25':v||'–';
       $('saEditTileHit'+i).textContent=label;b.dataset.corrected=String(editing&&v!==last.hits[i]);
       b.setAttribute('aria-label',tr('Korriger pil ','Correct dart ')+(i+1)+': '+label)
     }
     const p=!editing&&c&&['capture','resolve'].includes(phase)?proposal(c.scores[c.turn],hits(),needsDoubleIn(c)):null;
     const compact=display.map(h=>h==='MISS'?tr('BOM','MISS'):h==='D25'?'BULL':h||'–').join(' · ');
     if($('saCompactHits').textContent!==compact)$('saCompactHits').textContent=compact;
     $('saTotal').textContent=p?(p.kind==='bust'?'BUST':p.score+' P'):display.some(Boolean)?(editing?countedHits(display,needsOpeningBefore(s,last.index)).effective:liveDisplay&&c?countedHits(display,needsDoubleIn(c)).effective:countedHits(display,needsOpeningBefore(s,last?.index)).effective).reduce((n,h)=>n+(points(h)||0),0)+' P':'–';
     const canRearm=!!(enabled&&online&&phase==='guard'&&c&&tracker?.canManualRearm());
     const initialStart=canRearm&&firstStartPending;
     $('saFooter').classList.toggle('seer-initial-start',initialStart);
     $('saRearm').hidden=!canRearm;
     $('saRearm').textContent=initialStart?'Start!':tr('Skiven er tom – fortsett','Board empty – continue');
     if(initialStart)$('saStatus').textContent=(hasData||health?.ready)?tr('Sørg for at skiven er tom før du starter.','Make sure the board is empty before starting.'):tr('Bekreft tom skive med Start. Venter fortsatt på kastdata.','Confirm empty board with Start. Still waiting for board data.');
      if(recoveryTest&&recoveryHint)$('saStatus').textContent+=' · '+recoveryHint;
     const old=last&&s?.id===last.match?s.visits[last.index]:null;
     const editable=editableLast(s);
     $('saEdit').hidden=!editable||editing||!!picker||phase==='resolve'||phase==='capture'&&(hits().some(Boolean)||boardOccupied);
     $('saSaveEdit').hidden=!editing;$('saCancelEdit').hidden=!editing;
     $('saZero').hidden=!canZero();
     const reviewReady=calibrationReview&&phase==='resolve';
     $('saEnd').hidden=!(enabled&&online&&(phase==='capture'||reviewReady)&&!!c&&c===bound&&!editing);
     $('saEnd').textContent=reviewReady?tr('Bekreft runden','Confirm visit'):tr('Avslutt runden','End visit');
     $('saEnd').disabled=reviewReady&&(!c||!removedVisit(c.scores[c.turn],hits(),tracked(),missOnly(),needsDoubleIn(c)));
     $('saManual').hidden=!enabled;$('saResume').hidden=enabled||!account?.board||s?.status!=='playing';
     $('saLog').disabled=!records.length;
     if(enabled&&online&&lastPing&&Date.now()-lastPing>Core.timing.heartbeatTimeoutMs){stop('heartbeat_timeout');notice=tr('SEER svarer ikke. Manuell scoring aktiv.','SEER not responding. Manual scoring active.');return sync()}
     if(!editing){watchRemoval();schedule()}
   }
   async function connect(preflight=false){
     const match=current();
     if(enabled||!account?.board||(preflight?!!match||!toggle.checked||!supportsFormat(format.value):!supportsMatch(match)||match.status==='finished'))return;
     preparing=preflight;preflightEmptyAt=null;
     const freshMatch=!!match&&match.id!==restoredMatch&&match.id!==startupMatch&&match.visits.length===0;
     firstStartPending=preflight||freshMatch;
     if(match){startupMatch=match.id;rememberMode('seer')}
     const ticket=++epoch;enabled=true;online=false;hasData=false;fault='';health=null;notice='';phase='guard';sync();
     try{
       const fresh=await (window.DartArenaSeerAccount.loadPlayer||window.DartArenaSeerAccount.load)();if(ticket!==epoch)return;
       if(!fresh?.board||fresh.userId!==account?.userId)throw Error('Owner/board');
       await Core.loadDependencies();if(ticket!==epoch)return;
       performance=Core.createPerformance?.(fresh.userId,location.pathname.split('/').pop()==='ai-rival-501.html'?'AI Rival X01':'Local X01');
       captureGuard=Core.createCaptureGuard();tracker=Core.createTracker(SeerTrackingV2,{stablePlurality:true});boardRun++;log('connect_attempt',{setup:preflight});
       const s=Core.createSocket();socket=s;
       cancelAccessWatch=Core.watchPlayerAccess(fresh.db,fresh,()=>{if(socket===s)stop('access_revoked')});
       s.on('connect',()=>{if(s!==socket)return;online=true;hasData=false;health=null;lastPing=Date.now();guard('',true);if(preparing)tracker.closed=true;startupAllowed=!preparing&&freshMatch&&current()?.id===match?.id&&!!context();log('connected',{startupGuard:startupAllowed,setup:preparing});Core.join(s,fresh.board);sync()});
       s.on('disconnect',()=>{if(s===socket){stop('disconnected');notice=tr('Forbindelsen brøt. Manuell scoring aktiv.','Disconnected. Manual scoring active.');sync()}});
       s.on('connect_error',()=>{if(s===socket){stop('connect_error');notice=tr('SEER utilgjengelig. Manuell scoring aktiv.','SEER unavailable. Manual scoring active.');sync()}});
       s.on('ping',()=>{if(s===socket){lastPing=Date.now();log('ping');if(preparing||phase==='guard'&&startupAllowed)sync()}});
       s.on('board_status',input=>{
         if(s!==socket||!online)return;
         const status=Core.readBoardStatus(input);if(!status)return;
         health=status;log('board_status',status);
         if(status.fault){stop(status.fault);return}
         sync();
       });
       s.on('join_refused',()=>{if(s===socket)stop('join_refused')});
       s.on('calibration-successfully',()=>{if(s===socket){log('calibration-successfully');sync()}});
       for(const name of ['calibration-failed','board-calibration-error'])s.on(name,()=>{if(s===socket){log(name);stop('calibration_error');notice=tr('Kalibreringsfeil. Manuell scoring aktiv.','Calibration error. Manual scoring active.');sync()}});
       const order=Core.createCaptureOrder({scope:()=>s===socket&&liveEditable()&&phase==='capture'&&!picker&&!calibrationBoundary&&!overrides.some(h=>h!==null)?bound:null,onReorder:count=>log('capture_reordered',{count}),onDrop:time=>{if(s===socket)log('capture_ignored',{reason:'visit_boundary',time})}});captureOrder=order;
       s.on('hand_detected',input=>{
         if(s!==socket||!online||!enabled)return;
         const time=Core.handTiming(input);order.push(time,()=>{
         if(s!==socket||!online||!enabled)return;
         const rejected=captureGuard.accept(time);if(rejected){log('capture_ignored',{reason:rejected,type:'hand_detected',time});return}
         if(!liveEditable()||!(boardOccupied||tracked().some(Boolean)||overrides.some(Boolean)))return;
         const wasCollecting=collecting,hadEmpty=lastCompleteEmpty||tracker.lastEmpty||phase==='resolve';
         collecting=true;tracker.confirm();Core.invalidateEmpty(tracker);lastCompleteEmpty=false;
         clearPending();clearEmpty();
         if(phase==='resolve'&&removedBy==='empty_board'){phase='capture';removedBy=null;reviewApproved=false}
         if(!wasCollecting||hadEmpty)log('hand_detected',{phase,proposal:raw(),emptyReset:hadEmpty,time});
         sync();
         });
       });
       s.on('score',input=>{
         if(s!==socket||!online||!enabled)return;lastPing=Date.now();const score=cleanScore(input);performance?.capture(input,score);if(!score?.throwId||tracker.seen.has(score.throwId))return;
         const barrier=Core.completeEmptySnapshot(score)||score.calibrationError||!score.calibrationId||tracker.calibrationId!==score.calibrationId;
         order.push(score.time,()=>{
         if(s!==socket||!online||!enabled||tracker.seen.has(score.throwId))return;
         const rejected=captureGuard.accept(score.time);if(rejected){log('capture_ignored',{reason:rejected,type:'score',score});return}
         if(Core.emptyCameraCount(score)===3&&!Core.completeEmptySnapshot(score))log('three_camera_empty_shadow',{throwId:score.throwId,additionalCapture:score.additionalCapture,phase});
         if(score.calibrationError){log('score',{score,proposal:raw()});stop('calibration_error');notice=tr('Kalibreringsfeil. Manuell scoring aktiv.','Calibration error. Manual scoring active.');return sync()}
         if(tracker.seen.has(score.throwId))return;
         if(!hasData&&Core.hasScoreData(score)){hasData=true;log('board_data_received',{calibrationId:score.calibrationId});}
         if(editing&&score.observations.some(o=>o.dx||o.dy))cancelEdit();
         const previousCalibration=tracker.calibrationId;
         const calibrationChanged=previousCalibration!=null&&score.calibrationId!=null&&previousCalibration!==score.calibrationId;
         // While preparing, never send an observation to the scoring path.
         // If the match has started, sync can adopt verified setup evidence
         // only after this frame has been evaluated, so a nonempty frame
         // cannot slip through as the first dart during the handoff.
         if(preparing){
           if(!tracker.seen.has(score.throwId)){
             if(calibrationChanged)log('calibration_changed',{previous:previousCalibration,next:score.calibrationId,phase:'setup',review:false});
             if(score.calibrationId!=null)tracker.calibrationId=score.calibrationId;
             tracker.closed=true;tracker.receive(score);Core.confirmAdditionalEmpty(tracker,score);tracker.awaitEmpty=true;
             if(Core.completeEmptySnapshot(score))preflightEmptyAt??=Date.now();
             else preflightEmptyAt=null;
             log('setup_score',{score,completeEmpty:preflightEmptyAt!==null});
           }
           sync();return;
         }
         sync();if(s!==socket)return;
         const freshFrame=!tracker.seen.has(score.throwId);
         const activeVisit=['capture','resolve'].includes(phase)&&!!bound&&(phase==='resolve'||boardOccupied||tracker.darts.size>0||sawOther||sawMiss||(!editing&&overrides.some(Boolean)));
         if(calibrationChanged){
           recovery.reset();diagnostic.reset();hitDiagnostic.reset();recoveryHint='';verifiedRecovery=null;
           if(activeVisit){calibrationBoundary=true;clearPending();tracker.confirm()}
           log('calibration_changed',{previous:previousCalibration,next:score.calibrationId,phase,review:activeVisit&&!Core.completeEmptySnapshot(score)});
         }
         if(score.calibrationId!=null)tracker.calibrationId=score.calibrationId;
         // Empty snapshots carry no dart coordinates and may safely end the old visit.
         // A later occupied/partial snapshot after an epoch change must not mix tracks.
         if(calibrationBoundary&&activeVisit&&!Core.completeEmptySnapshot(score)){
           if(!calibrationReview){log('calibration_review_required',{proposal:raw()});$('saDetails').open=true;}
           calibrationReview=true;reviewApproved=false;clearPending();tracker.confirm();boardOccupied=true;
           notice=tr('SEER rekalibrert. Kontroller treffene og bekreft runden etter at pilene er tatt ut.','SEER recalibrated. Check the hits and confirm the visit after removing the darts.');
         }
         if(collecting&&freshFrame&&!Core.completeEmptySnapshot(score)){
           if(!calibrationBoundary&&!editing&&!picker){const rescued=Core.recoverUnresolvedDuringRemoval(tracker,score,overrides);if(rescued){log('recovery_applied',rescued);recoveryHint=tr('Gjenregistrert pil ','Recovered dart ')+rescued.dart+' = '+rescued.hit}}
           tracker.seen.add(score.throwId);Core.invalidateEmpty(tracker);lastCompleteEmpty=false;
           clearPending();clearEmpty();
           if(phase==='resolve'&&removedBy==='empty_board'){phase='capture';removedBy=null;tracker.confirm();reviewApproved=false;}
           log('collecting_score_ignored',{score,phase});sync();return;
         }
         // Before committing an automatically ended round, reopen the tracker
         // so a fresh nonempty frame can cancel a false removal boundary.
         if(phase==='resolve'&&removedBy==='empty_board'&&freshFrame&&!Core.completeEmptySnapshot(score)){
           clearPending();clearEmpty();phase='capture';removedBy=null;tracker.closed=calibrationBoundary;reviewApproved=false;
           log('removal_cancelled',{reason:'nonempty_before_commit'});
         }
         lastCompleteEmpty=Core.completeEmptySnapshot(score);
          if(phase==='guard'&&!context()&&!tracker.awaitEmpty){tracker.confirm();tracker.receive(score);tracker.remove()}
         else if(['capture','resolve','removal','guard'].includes(phase))tracker.receive(score);
         if(freshFrame&&Core.confirmAdditionalEmpty(tracker,score))log('additional_empty_confirmed',{throwId:score.throwId});
         if(phase==='capture'&&freshFrame&&!tracker.awaitEmpty&&!collecting){
           const evidence=missEvidence(score);
           if(evidence.other)sawOther=true;
           if(evidence.cameras>=2)sawMiss=true;
           if(hasBoardDart()||evidence.cameras>=2)boardOccupied=true;
         }
         if(verifiedRecovery){const v=raw()[verifiedRecovery.dart-1];if(v&&v!==verifiedRecovery.hit){log('recovery_conflict',{dart:verifiedRecovery.dart,hit:verifiedRecovery.hit,direct:v});verifiedRecovery=null;recoveryHint=''}}
         log('score',{score,proposal:raw(),phase});
         if(recoveryTest&&!collecting&&phase==='capture'&&bound===context()&&!editing&&!picker&&!calibrationBoundary&&!tracker.awaitEmpty&&!overrides.some(h=>h!==null)){
           for(const {event,...details} of hitDiagnostic.observe(score,raw(),tracked()))log(event,details);
            const shadow=diagnostic.observe(score,raw());if(shadow){const {event,...details}=shadow;log(event,details)}
           const observed=recovery.observe(score,raw());
           if(observed){
             const {event,...details}=observed;log(event,details);
             if(event==='recovery_candidate'&&details.safeToApply){
               verifiedRecovery=details;log('recovery_applied',details);recoveryHint=tr('Gjenregistrert pil ','Recovered dart ')+details.dart+' = '+details.hit;
             }
           }
         }else{recovery.reset();diagnostic.reset();hitDiagnostic.reset();}
         if(phase==='guard'&&startupAllowed&&freshFrame){
           log('startup_evidence',{seen:tracker.seen.size,completeEmpty:tracker.startupEmptyAt!==null,emptyStreak:tracker.emptyStreak,awaitEmpty:tracker.awaitEmpty,hasHumanTurn:!!context(),quietMs:Core.timing.startupQuietMs});
           startupWatch.sync();
         }
         release();sync();
         },barrier);
       });
       timer=setInterval(sync,Core.timing.pollMs);s.connect();
     }catch{if(ticket===epoch){stop('connect_error');notice=tr('SEER kunne ikke startes. Manuell scoring aktiv.','SEER could not start. Manual scoring active.');sync()}}
   }
   for(let i=0;i<3;i++)$('saDart'+i).onchange=()=>{if(editing)return;if(['capture','resolve'].includes(phase)){overrides[i]=$('saDart'+i).value;reviewApproved=false;clearPending();sync()}};
   let confirmationPending=false;
   async function confirmAction(message,title,validAction,action){
     if(confirmationPending)return;confirmationPending=true;
     try{if(await Core.confirmDialog(message,{title,confirmText:tr('Bekreft','Confirm'),cancelText:tr('Avbryt','Cancel')})&&validAction())action()}finally{confirmationPending=false;sync()}
   }
   $('saRearm').onclick=()=>{
     const expected=context(),t=tracker,e=epoch,initial=firstStartPending;
     const valid=()=>enabled&&!!expected&&context()===expected&&phase==='guard'&&tracker===t&&epoch===e&&tracker?.canManualRearm();
     const action=()=>{if(tracker.manualRearm()){preparing=false;preflightEmptyAt=null;tracker.closed=false;startupWatch.cancel();startupAllowed=false;log('manual_rearm',{reason:initial?'start_button':'board_clear_button'});sync()}};
     if(!valid())return;if(initial){action();return}
     void confirmAction(tr('Er skiven helt tom?','Is the board completely empty?'),tr('Bekreft tom skive','Confirm empty board'),valid,action);
   };
   $('saEnd').onclick=()=>{
     const expected=bound,t=tracker,e=epoch,signature=JSON.stringify([hits(),tracked()]),valid=()=>enabled&&online&&!!expected&&context()===expected&&bound===expected&&tracker===t&&epoch===e&&!editing&&!picker&&signature===JSON.stringify([hits(),tracked()]);
     if(enabled&&online&&calibrationReview&&phase==='resolve'&&context()&&context()===bound&&!editing&&!picker){
       const result=removedVisit(bound.scores[bound.turn],hits(),tracked(),missOnly(),needsDoubleIn(bound));if(!result)return;
       const label=result.hits.map(h=>h==='MISS'?tr('BOM','MISS'):h).join(' · ');
       void confirmAction(tr('Kontroller alle kast: ','Verify every dart: ')+label+' = '+result.p.score+tr(' poeng. Er dette korrekt og er skiven tom?',' points. Is this correct and is the board empty?'),tr('Bekreft kast','Confirm darts'),()=>valid()&&calibrationReview&&phase==='resolve',()=>{reviewApproved=true;log('calibration_review_confirmed',{hits:result.hits,total:result.p.score});sync()});return;
     }
     if(!enabled||!online||phase!=='capture'||!context()||context()!==bound||editing)return;
     void confirmAction(tr('Er runden ferdig og alle pilene tatt ut? Manglende piler registreres som bom.','Is the visit finished and all darts removed? Missing darts count as misses.'),tr('Avslutte runden?','End visit?'),()=>valid()&&phase==='capture',()=>finishRemoval('manual_end'));
   };
   $('saZero').onclick=()=>{
     if(!canZero())return;
     // Explicit declaration of three misses after the player has finished.
     overrides=['MISS','MISS','MISS'];
     log('manual_zero');
     finishRemoval('manual_zero');
   };
   $('saManual').onclick=()=>{rememberMode('manual');stop()};
   $('saResume').onclick=()=>connect();
   $('saEdit').onclick=()=>{if(!editableLast(current())||picker||phase==='resolve'||phase==='capture'&&(hits().some(Boolean)||boardOccupied))return;$('saDetails').open=true;editing=true;editState=current();editDraft=last.hits.slice();clearPending();clearEmpty();sync()};
   $('saCancelEdit').onclick=()=>{cancelEdit();sync()};
   $('saSaveEdit').onclick=async()=>{if(!validEdit()||picker)return;const s=editState,target=last,h=editDraft.slice(),p=editedProposal(s,target.index,h);if(!p)return;
     const rollback=p.kind==='checkout'&&target.index<s.visits.length-1;
     if(rollback||p.kind==='checkout'&&h.length>p.darts){
       if(!await confirmCheckout(s,target.index,p.darts,h.length-p.darts))return;
       if(!validEdit()||picker||last!==target||editDraft.join()!==h.join())return;
     }
     h.length=p.darts;
     try{if(correct(s,target.index,p,h,rollback)){log('visit_corrected',{index:target.index,confirmation:{hits:h,total:p.score}});target.hits=h;cancelEdit();sync()}}catch(e){notice=e.message;sync()}};
   function exportLog(){if(!account||!records.length)return;const blob=new Blob([JSON.stringify({format:'dartarena-seer-v1',algorithm:'tracking-v2.9.2-visit-finalization',recoveryDiagnostic:'v2.10-removal-shadow',hitDiagnostic:'v2.11-evidence-shadow',gameFormat:current()?.format,events:records},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dartarena-seer-'+(current()?.format||501)+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
   $('saLog').onclick=exportLog;
   // Collapsing only changes presentation, never socket state or scoring.
   panel.addEventListener('keydown',e=>e.stopPropagation());
   window.addEventListener('pagehide',()=>stop('page_left'));
   (window.DartArenaSeerAccount.loadPlayer||window.DartArenaSeerAccount.load)().then(a=>{
     account=a;setupChoice=a?.defaultEnabled===true;refreshSetup();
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
     else if(a?.board&&autoStartDefault&&supportsMatch(s)&&s.status!=='finished'&&selectedMode===null&&a.defaultEnabled===true&&(s.id!==restoredMatch||s.visits.length===0))connect();
     else if(!s)prepareSelected();
   }).catch(()=>{});
   return {sync,prepareSelected,resetSetup,active:()=>enabled,startSelected:()=>{if(toggle.checked){rememberMode('seer');if(!enabled)connect();else sync()}else{if(preparing)stop('setup_cancelled');rememberMode('unused');sync()}},stop};
 }

 // Local X01 hosts keep their existing game engine, bot scheduler and replay
 // callbacks. The selected camera implementation is decided before either
 // panel mounts, so there is never a second live socket.
 const localEnginePinKey=(account,modeKey)=>'dartarena-seer-engine-match-v1:'+account.userId+':'+(modeKey||'dartarena-seer-local-501-mode-v1');
 function pinnedEngine(account,modeKey,match){
   if(!match?.id||match.status!=='playing'||!account?.userId||!account.scoreEngine)return account?.scoreEngine;
   try{const saved=JSON.parse(localStorage.getItem(localEnginePinKey(account,modeKey))||'null');if(saved?.match===match.id&&['helper','scorev2'].includes(saved.engine))return saved.engine}catch{}
   // A restored match without a V2 pin predates the pilot; don't change its engine.
   return 'helper';
 }
 function pinEngine(account,modeKey,match){
   if(!account?.userId||!account.scoreEngine||!match?.id||match.status!=='playing')return;
   try{localStorage.setItem(localEnginePinKey(account,modeKey),JSON.stringify({match:match.id,engine:account.scoreEngine}))}catch{}
 }
 function mountPreferred(options){
   const {setup,panel,format,current}=options;
   const restored=current();
   const toggle=setup.querySelector('#seer501Toggle'),hint=setup.querySelector('#seer501SetupHint');
   const tournament=String(options.modeKey||'').includes('tournament-mode:')||new URLSearchParams(location.search).has('tournamentAiMatch');
   if(tournament&&options.tournamentValidated!==true)return mount(options);
   let controller=null,queuedStart=false,closed=false,nativeChosen=false,mountedAccount=null;
   const tr=(no,en)=>window.DartArenaI18n?.getLanguage?.()==='en'?en:no;
   function switchButton(a,helper){
     const b=document.createElement('button');b.type='button';b.className='outline';b.id='seerEngineChoice';
     b.textContent=helper?tr('Vanlig SEER','Standard SEER'):'Payload Helper (beta)';
     b.onclick=()=>{try{localStorage.setItem('dartarena-seer-native-helper-v1:'+a.userId,helper?'legacy':'helper');window.location.reload()}catch{}};
     setup.append(b);return b;
   }
   window.addEventListener('pagehide',()=>{closed=true},{once:true});
   Promise.resolve().then(()=>(window.DartArenaSeerAccount.loadPlayer||window.DartArenaSeerAccount.load)()).then(a=>{
     if(closed)return;
     if(a?.userId&&a.scoreEngine)a={...a,scoreEngine:pinnedEngine(a,options.modeKey,restored)};
     mountedAccount=a;
     let helper=!!a?.board&&(a.isOwner===false||a.isOwner===true&&['helper','scorev2'].includes(a.scoreEngine));try{helper=helper||!!a?.board&&localStorage.getItem('dartarena-seer-native-helper-v1:'+a.userId)==='helper'}catch{}
     nativeChosen=helper;
     if(helper)controller=mountNativeX01(options,a);
     else {
       controller=mount(options);
       if(a?.board){
         const button=switchButton(a,false);
         const b=button.cloneNode(true);b.id='saNativeHelper';b.onclick=()=>button.click();
         const manual=panel.querySelector('#saManual'),resume=panel.querySelector('#saResume');
         if(manual&&resume){manual.before(b);const sync=()=>{b.hidden=!manual.hidden||resume.hidden};const observer=new MutationObserver(sync);observer.observe(manual,{attributes:true,attributeFilter:['hidden']});observer.observe(resume,{attributes:true,attributeFilter:['hidden']});sync();window.addEventListener('pagehide',()=>observer.disconnect(),{once:true})}
       }
     }
     if(helper&&a.isOwner!==false&&!a.scoreEngine)switchButton(a,true);
     if(queuedStart)controller.startSelected();
     controller.sync();
   }).catch(()=>{if(!closed&&!controller&&!nativeChosen)controller=mount(options);else if(nativeChosen){panel.hidden=true;options.manual(true);console.warn('Native local SEER unavailable; manual scoring remains active')}});
   return {beginCorrection:s=>controller?.beginCorrection?.(s),finishCorrection:s=>controller?.finishCorrection?.(s),
     sync:()=>controller?.sync(),active:()=>!!controller?.active(),stop:()=>controller?.stop(),resetSetup(){
     controller?.resetSetup();
     // Local H2H returns to setup in the same document. The previous match's
     // pinned engine must not leak into its successor. Reload only on a changed
     // explicit SEER preference after the prior match has been cleared.
     if(!tournament&&!current()&&mountedAccount?.userId){
       const preferred=window.DartArenaSeerAccount.preferredEngine?.(mountedAccount);
       if(preferred&&preferred!==mountedAccount.scoreEngine){controller?.stop();window.location.reload()}
     }
   },prepareSelected:()=>controller?.prepareSelected(),startSelected(){if(controller)controller.startSelected();else queuedStart=true}};
 }
 function mountNativeX01({pauseBot,resumeBot,setup,panel,format,context,current,manual,engine,submit,correct,modeKey='dartarena-seer-local-501-mode-v1',autoStartDefault=false,showManualPanel=()=>false,tournamentValidated=false},account){
   const $=id=>document.getElementById(id),toggle=$('seer501Toggle'),hint=$('seer501SetupHint');
   const tr=(no,en)=>window.DartArenaI18n?.getLanguage?.()==='en'?en:no;
   let enabled=false,host=null,matchId=null,revoked=false,selectedMode=null,setupChoice=account.defaultEnabled===true,initializing=false,edit=null,editingBox=null;
   const matchLog=$('saMatchLog');
   if(matchLog){matchLog.textContent=tr('Kastelogg','Throw log');matchLog.onclick=()=>{if(!revoked)host?.downloadLog?.()}}
   function updateMatchLog(){if(matchLog)matchLog.hidden=revoked||!supportsMatch(current())||!host?.hasLog?.()}
   const rival=location.pathname.endsWith('/ai-rival-501.html');
   const prefix=tournamentValidated?'dartarena-seer-tournament-rival':rival?'dartarena-seer-local-rival':'dartarena-seer-local-x01';
   function remember(mode){const s=current();if(!s||!supportsMatch(s))return;selectedMode=mode;try{localStorage.setItem(modeKey,JSON.stringify({match:s.id,user:account.userId,mode}))}catch{}}
   function read(s){try{const m=JSON.parse(localStorage.getItem(modeKey)||'null');return m?.match===s.id&&m.user===account.userId&&['seer','manual','unused'].includes(m.mode)?m.mode:null}catch{return null}}
   function refreshSetup(){
     setup.hidden=revoked||!supportsFormat(format.value);toggle.disabled=revoked||!supportsFormat(format.value);toggle.checked=!toggle.disabled&&setupChoice;
     hint.textContent=account.scoreEngine==='scorev2'?tr('ScoreV2 (test): tilkobling ved kampstart.','ScoreV2 (pilot): connects when the match starts.'):tr('Payload Helper: tilkobling ved kampstart.','Payload Helper: connects when the match starts.');
   }
   function preview(frame){
     for(let i=0;i<2;i++){const el=$('saRest'+i);if(!el)continue;el.hidden=!frame||frame.context.player!==i;if(el.hidden){el.textContent='';delete el.dataset.kind;continue}
       const c=frame.context,p=previewVisit(c.rest,frame.hits,frame.tracked,c.opening);el.dataset.kind=p.kind;el.textContent='Rest: '+(p.rest===null?'–':p.rest)+(p.kind==='bust'?' · BUST':p.kind==='checkout'?' · '+tr('UT','OUT'):'')}
   }
   function wrappedContext(){const s=context();return !revoked&&s&&supportsMatch(s)?{state:s,rest:s.scores[s.turn],player:s.turn,opening:needsDoubleIn(s),stage:prefix.slice(15)+'-'+s.format}:null}
   function lastEditable(player){const s=current();if(!s||s.status!=='playing')return null;for(let i=s.visits.length-1;i>=0;i--){const v=s.visits[i];if((player==null||v.player===player)&&(!rival||v.player===0)&&Array.isArray(v.seerHits)&&v.seerHits.length&&engine.editableIndices(s,v.player).includes(i))return {s,index:i,v}}return null}
   let previousPicker=null,previousIndex=null,draft=null;
   function validPrevious(){const target=lastEditable(edit?.v.player);return !revoked&&!!edit&&target?.s===edit.s&&target.index===edit.index&&target.v===edit.v&&current()===edit.s&&!!host?.canEditPrevious?.()}
   function closePreviousPicker(){previousIndex=null;if(previousPicker?.open)previousPicker.close()}
   function cancelEdit(){const wasEditing=!!edit;edit=null;draft=null;closePreviousPicker();if(editingBox)editingBox.hidden=true;if(wasEditing)resumeBot?.()}
   function addPreviousControls(){
     const content=panel.querySelector('.seer-compact-content'),source=panel.querySelector('#saPicker');if(!content||!source)return;
     const b=document.createElement('button');b.type='button';b.className='outline';b.id='saPreviousEdit';b.textContent=tr('Korriger forrige SEER-runde','Correct previous SEER visit');
     const box=document.createElement('div');box.hidden=true;editingBox=box;
     const tiles=document.createElement('div');tiles.className='seer-live-darts';
     const row=document.createElement('div');row.className='seer-live-tiles';tiles.append(row);
     const buttons=[],values=[];
     previousPicker=source.cloneNode(true);previousPicker.id='saPreviousPicker';previousPicker.removeAttribute('open');
     for(const node of previousPicker.querySelectorAll('[id]'))node.id=node.id.replace(/^saPicker/,'saPreviousPicker');
     previousPicker.setAttribute('aria-labelledby','saPreviousPickerTitle');panel.append(previousPicker);
     const title=previousPicker.querySelector('#saPreviousPickerTitle'),choices=previousPicker.querySelector('#saPreviousPickerChoices');
     const display=h=>h==='MISS'?tr('BOM','MISS'):h==='D25'?'BULL':h==='S25'?'25':h||'–';
     function renderDraft(){for(let i=0;i<3;i++){buttons[i].hidden=i>=draft.length;values[i].textContent=display(draft[i]);buttons[i].dataset.corrected=String(draft[i]!==edit.v.seerHits[i])}
       const eligible=editedProposal(edit.s,edit.index,draft)?.darts===draft.length&&!!host?.previewPreviousFeedback?.(edit.v.seerFeedbackRef,edit.v.seerHits,draft);
       reportCheck.disabled=!eligible;if(!eligible)reportCheck.checked=false;
       reportHint.textContent=eligible?tr('Legges i SEER-historikken for godkjenning.','Added to SEER history for approval.'):tr('Krever endret poengverdi og original Capture-ID.','Requires changed points and original Capture-ID.');
     }
     for(let i=0;i<3;i++){
       const tile=document.createElement('button');tile.type='button';tile.id='saPreviousDart'+i;tile.className='seer-live-tile';
       const label=document.createElement('span'),value=document.createElement('strong');label.textContent=tr('Pil ','Dart ')+(i+1);tile.append(label,value);row.append(tile);buttons.push(tile);values.push(value);
       tile.onclick=()=>{if(!validPrevious()||i>=draft.length){cancelEdit();return}previousIndex=i;title.textContent=tr('Korriger pil ','Correct dart ')+(i+1);for(const hit of choices.querySelectorAll('[data-hit]'))hit.setAttribute('aria-pressed',String(hit.dataset.hit===draft[i]));if(!previousPicker.open)previousPicker.showModal()};
     }
     previousPicker.querySelector('#saPreviousPickerClose').onclick=closePreviousPicker;
     previousPicker.addEventListener('cancel',e=>{e.preventDefault();closePreviousPicker()});
     previousPicker.addEventListener('close',()=>{if(!previousPicker.open)previousIndex=null});
     choices.addEventListener('click',e=>{const hit=e.target.closest('[data-hit]');if(!hit||previousIndex===null)return;if(!validPrevious()){cancelEdit();return}if(points(hit.dataset.hit)===null)return;draft[previousIndex]=hit.dataset.hit;closePreviousPicker();renderDraft()});
     const reportLabel=document.createElement('label'),reportCheck=document.createElement('input'),reportHint=document.createElement('small'),reportStatus=document.createElement('p');
     reportCheck.type='checkbox';reportCheck.id='saPreviousReport';reportCheck.disabled=true;reportLabel.hidden=reportHint.hidden=reportStatus.hidden=account.isOwner===false;
     reportLabel.append(reportCheck,document.createTextNode(' '+tr('Rapporter feilregistrering til SEER','Report wrong score to SEER')));reportHint.className='muted';reportStatus.setAttribute('role','status');reportStatus.className='muted';
     const save=document.createElement('button'),cancel=document.createElement('button'),msg=document.createElement('p'),actions=document.createElement('div');actions.className='seer-compact-actions';save.type=cancel.type='button';save.id='saPreviousSave';cancel.id='saPreviousCancel';save.className='primary';cancel.className='outline';save.textContent=tr('Lagre korrigering','Save correction');cancel.textContent=tr('Avbryt','Cancel');msg.setAttribute('role','status');actions.append(save,cancel);box.append(tiles,reportLabel,reportHint,actions,msg);content.append(b,box,reportStatus);
     const player=document.createElement('select');player.setAttribute('aria-label',tr('Spiller','Player'));box.prepend(player);
     function choose(target){
       edit=target;draft=target.v.seerHits.slice();msg.textContent='';reportStatus.textContent='';
       reportCheck.checked=false;renderDraft();box.hidden=false;
     }
     b.onclick=()=>{
       const target=lastEditable();if(!target||!host?.canEditPrevious?.())return;
       pauseBot?.();player.replaceChildren();
       target.s.players.forEach((name,i)=>{
         if(lastEditable(i))player.add(new Option(name,String(i)));
       });
       player.hidden=player.options.length<2;player.value=String(target.v.player);choose(target);
     };
     player.onchange=()=>{
       const target=lastEditable(Number(player.value));
       if(!target||!validPrevious())return cancelEdit();
       choose(target);
     };
     cancel.onclick=cancelEdit;
     save.onclick=async()=>{
       if(!validPrevious()||previousPicker.open){cancelEdit();return}
       const target=edit,h=draft.slice();
       const p=editedProposal(target.s,target.index,h);
       if(!p){msg.textContent=tr('Kontroller pilene og avslutt med dobbel.','Check the darts and finish on a double.');return}
       const rollback=p.kind==='checkout'&&target.index<target.s.visits.length-1;
       if(rollback||p.kind==='checkout'&&h.length>p.darts){
         if(!await confirmCheckout(target.s,target.index,p.darts,h.length-p.darts))return;
         if(edit!==target||!validPrevious()||previousPicker.open||draft.join()!==h.join())return;
       }
       const before=target.v.seerHits.slice(),feedbackRef=target.v.seerFeedbackRef;
       const requestFeedback=h.length===p.darts&&reportCheck.checked&&!reportCheck.disabled;
       h.length=p.darts;
       if(host.beginCorrection?.(target.s)===false)return;
       try{if(correct(target.s,target.index,p,h,rollback)){const queued=host.recordPreviousCorrection?.({index:target.index,hits:h,score:p.score,before,feedbackRef,requestFeedback});if(requestFeedback)reportStatus.textContent=queued?tr('Rapport klar til godkjenning i SEER-historikk.','Report ready for approval in SEER history.'):tr('Korrigert, men rapporten kunne ikke lagres.','Corrected, but report could not be saved.');cancelEdit();sync()}}catch(e){msg.textContent=e.message}finally{host.finishCorrection?.(current())}};
   }
   function updatePrevious(){
     if(edit&&!validPrevious())cancelEdit();
     const b=panel.querySelector('#saPreviousEdit');if(b)b.disabled=!lastEditable()||!host?.canEditPrevious?.();
   }
   function ensureHost(){
     if(host||revoked||initializing)return;
     initializing=true;
     try{
       host=Core.mountVisitPanel({element:panel,db:account.db,account:{...account,defaultEnabled:false},context:wrappedContext,onScoringMode(mode){if(current()?.status!=='finished')remember(mode)},layout(connected,pending){
         enabled=!!(connected||pending);manual(!enabled);updatePrevious();updateMatchLog();
       },resolveResult:(c,hits,tracked,missOnly)=>removedVisit(c.rest,hits,tracked,missOnly,c.opening),commit(expected,hits,feedbackRef){
         if(context()!==expected)return false;const p=proposal(expected.scores[expected.turn],[...hits,...Array(3-hits.length).fill(null)],needsDoubleIn(expected));return !!p&&submit(expected,p,hits,feedbackRef)
       },renderPreview:preview,logPrefix:prefix,logFormat:prefix+'-v1'});
       addPreviousControls();
     }finally{initializing=false}
   }
   function sync(){
     const s=current();updateMatchLog();
     if(revoked){panel.hidden=true;manual(true);return}
     if(!s||!supportsMatch(s)){if(enabled)host?.stop();panel.hidden=true;manual(true);return}
     if(s.id!==matchId){matchId=s.id;pinEngine(account,modeKey,s);selectedMode=read(s);cancelEdit();ensureHost();if(s.status!=='finished'&&(selectedMode==='seer'||selectedMode===null&&autoStartDefault&&account.defaultEnabled&&s.visits.length===0))host?.connect?.()}
     if(s.status==='finished'&&enabled)host?.stop('match_finished');
     panel.hidden=!(s.status!=='finished'&&(enabled||selectedMode==='seer'||selectedMode==='manual'||toggle.checked||showManualPanel())||s.status==='finished'&&host);
     updatePrevious();
     host?.sync();if(!enabled)manual(true);
   }
   function startSelected(){const s=current();if(!supportsMatch(s)||revoked)return;ensureHost();remember(toggle.checked?'seer':'unused');if(toggle.checked)host?.connect?.();sync()}
   function stop(){host?.stop();cancelEdit();enabled=false;manual(true)}
   function resetSetup(){stop();setupChoice=account.defaultEnabled===true;refreshSetup();sync()}
   format.addEventListener('change',refreshSetup);toggle.addEventListener('change',()=>{setupChoice=toggle.checked;refreshSetup()});
   account.db.auth.onAuthStateChange((e,session)=>{if(e==='SIGNED_OUT'||e==='USER_UPDATED'||e==='SIGNED_IN'&&session?.user?.id!==account.userId){revoked=true;stop();refreshSetup();panel.hidden=true;updateMatchLog()}});
   refreshSetup();sync();return {sync,active:()=>enabled,stop,resetSetup,startSelected,prepareSelected:refreshSetup,
     beginCorrection:s=>host?.beginCorrection?.(s),finishCorrection:s=>host?.finishCorrection?.(s)};
 }
 return Object.freeze({editedProposal,confirmCheckout,supportsFormat,supportsMatch,needsDoubleIn,countedHits,needsOpeningBefore,proposal,previewVisit,removedVisit,missEvidence,select,createSingleDartRecovery:Core.createSingleDartRecovery,createRemovalDiagnostic:Core.createRemovalDiagnostic,mergeVerifiedRecovery:Core.mergeVerifiedRecovery,mount:mountPreferred});
});
