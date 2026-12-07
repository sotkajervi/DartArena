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
 function mount({element,db,account,engine,context,commit,layout}){
   const Core=window.DartArenaSeerCore;
   const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
   const $=Core.buildCompactPanel(element,tr);
   element.setAttribute('data-no-i18n','');
   const dialog=$('saPicker');
   // Same X01 component; rules and turn binding remain owned by Pentathlon.
   $('saDarts').hidden=true;
   for(let i=0;i<3;i++)$('saTile'+i).onclick=()=>openPicker(i);
   let owner=true,socket=null,connecting=false,connected=false,timer=null,visit=null,phase='guard',bound=null,overrides=[null,null,null],records=[],aliases=Core.aliaser(),boardIndex=0,board=null,authEpoch=0,committing=false,notice='',picker=null,pending=null,occupied=false,sawMiss=false,sawOther=false,lastCompleteEmpty=false,lastPing=0,autoAttempted=false,recoveryHint='',verifiedRecovery=null,firstStartPending=false,startupAllowed=false;
   const recovery=Core.createSingleDartRecovery(),diagnostic=Core.createRemovalDiagnostic(),hitDiagnostic=Core.createHitEvidenceDiagnostic();
   const proposal=()=>visit?[1,2,3].map(n=>Core.select(visit.darts.get(n),SeerVisit)):[null,null,null];
   const tracked=()=>[1,2,3].map(n=>!!visit?.darts.has(n));
   const hits=()=>Core.mergeVerifiedRecovery(proposal().map((h,i)=>overrides[i]??h),verifiedRecovery);
   const active=()=>{const c=context();return owner&&connected&&['capture','resolve'].includes(phase)&&!!c&&c.state===bound&&!committing};
   function record(event,extra={}){
     const c=context();records.push({seq:records.length+1,at:new Date().toISOString(),event,source:'live',board,stage:c?.stage??null,player:c?.player??null,...extra});$('saLog').disabled=!records.length;
   }
   function clearPending(){if(pending!==null){clearTimeout(pending);pending=null}}
   function closePicker(){picker=null;if(dialog.open)dialog.close()}
   function openPicker(i){
     if(!active())return;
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
     if(Core.points(b.dataset.hit)!==null){overrides[picker.i]=b.dataset.hit;record('correction_selected',{dart:picker.i+1,hit:b.dataset.hit,phase});clearPending()}
     closePicker();sync();
   });
   function guard(reason='',verified=false){
     closePicker();clearPending();removalWatch.cancel();recovery.reset();diagnostic.reset();hitDiagnostic.reset();recoveryHint='';verifiedRecovery=null;phase='guard';bound=null;overrides=[null,null,null];occupied=false;startupAllowed=false;sawMiss=false;sawOther=false;notice=reason;
     if(visit){visit.remove();visit.emptyStreak=0;visit.lastEmpty=false;visit.startupEmptyAt=null;if(verified){visit.awaitEmpty=false;visit.rearmAfter=0;visit.manualAfter=0}}
     lastCompleteEmpty=false;
   }
   const removalEvidence=()=>Core.hasRemovalEvidence(visit,lastCompleteEmpty,proposal(),tracked(),overrides);
   function finishRemoval(){
     if(!active()||phase!=='capture'||!removalEvidence())return;
     phase='resolve';visit.confirm();record('visit_end_detected',{proposal:proposal(),tracked:tracked(),reason:'empty_board'});sync();
   }
   const removalWatch=Core.createRemovalWatch({eligible:()=>active()&&phase==='capture'&&occupied&&removalEvidence(),identity:()=>bound,finish:finishRemoval});
   function apply(c,result,reason){
     if(!active()||picker||context()?.state!==c.state||!result)return;
     clearPending();const auto=proposal(),used=result.hits,verified=lastCompleteEmpty&&(removalEvidence()||(reason==='manual_end'&&visit.lastEmpty));
     committing=true;
     try{
       if(!commit(c.state,used))throw Error('Turn changed');
       for(let i=0;i<used.length;i++)if(overrides[i]!==null&&used[i]!==auto[i])record('correction',{stage:c.stage,player:c.player,correction:{dart:i+1,hit:used[i],throwId:visit.lastId}});
       if(result.ignoredTrailing?.length)record('unused_darts_ignored',{stage:c.stage,player:c.player,slots:result.ignoredTrailing,used:used.length});
       record('visit_confirmed',{stage:c.stage,player:c.player,confirmation:{hits:used,total:used.reduce((n,h)=>n+Core.points(h),0),credited:result.p.score,proposal:auto,assumedMisses:result.assumed||[],endReason:reason}});
       if(verified)record('darts_removed',{reason});
       guard('',verified);
     }catch(e){guard(tr('SEER stoppet. Kontroller runden.','SEER stopped. Check the visit.'));stop('commit_error')}
     finally{committing=false;sync()}
   }
   function resultFor(c){
     if(!c||!active())return null;
     return resolve(Core,engine,c.state,hits(),tracked(),sawMiss&&!sawOther);
   }
   function sync(){
     if(!owner)return;
     const c=context(),now=Date.now();
     if(!autoAttempted&&c&&account?.defaultEnabled&&account.board){autoAttempted=true;void connect()}
     if(!committing&&['capture','resolve'].includes(phase)&&(!c||c.state!==bound))guard(tr('Turen er endret. Tøm skiven.','Turn changed. Clear the board.'));
     if(connected&&now-lastPing>Core.timing.heartbeatTimeoutMs){stop('heartbeat_timeout');return}
     if(connected&&phase==='guard'&&c&&(!visit.awaitEmpty||visit.ready(now)||Core.tryStartupRearm(visit,startupAllowed,now))){phase='capture';bound=c.state;notice='';firstStartPending=false;startupAllowed=false}
     const capture=active(),h=hits(),result=resultFor(c);
     layout?.(connected||connecting);
     $('saConnection').textContent=connected?'● '+tr('Tilkoblet','Connected'):connecting?tr('Kobler til …','Connecting …'):tr('Manuell','Manual');
     $('saConnection').style.color=connected?'#00eaf4':'';
     const label=(v,i)=>v==='MISS'?tr('BOM','MISS'):v==='D25'?'BULL':v==='S25'?'25':v||(tracked()[i]?'?':'–');
     $('saLiveDarts').hidden=!capture;
     $('saCompactHits').textContent=h.map(label).join(' · ');
     const total=h.reduce((n,v)=>n+(Core.points(v)||0),0);
     $('saTotal').textContent=h.some(Boolean)?total+' P':'–';
     $('saLiveTotal').textContent=h.some(Boolean)?total+' P':'';
     for(let i=0;i<3;i++){
       const b=$('saTile'+i);$('saTileHit'+i).textContent=label(h[i],i);
       b.disabled=!capture;b.dataset.uncertain=String(tracked()[i]&&!h[i]);b.dataset.corrected=String(overrides[i]!==null);
       b.setAttribute('aria-label',tr('Korriger pil ','Correct dart ')+(i+1)+': '+label(h[i],i));
     }
     const canRearm=!!(connected&&phase==='guard'&&c&&visit?.canManualRearm(now)),initialStart=canRearm&&firstStartPending;
     $('saFooter').classList.toggle('seer-initial-start',initialStart);
     $('saRearm').hidden=!canRearm;$('saRearm').disabled=!canRearm;
     $('saRearm').textContent=initialStart?'Start!':tr('Skiven er tom – fortsett','Board empty – continue');
     $('saStatus').textContent=initialStart?tr('Sørg for at skiven er tom før du starter.','Make sure the board is empty before starting.'):
       notice||(connecting?tr('Kobler til …','Connecting …'):!connected?tr('Manuell scoring aktiv.','Manual scoring active.'):!c?tr('Venter på spillerens tur.','Waiting for human turn.'):phase==='guard'?tr('Venter på stabil tom skive.','Waiting for stable empty board.'):phase==='resolve'?tr('Kontroller uavklarte piler.','Check unresolved darts.'):occupied?tr('Ta ut pilene for å registrere runden.','Remove darts to register the visit.'):tr('Klar for kast.','Ready for throws.'));
     if(connected&&recoveryHint)$('saStatus').textContent+=' · '+recoveryHint;
     $('saResume').hidden=!!socket||connecting||!account?.board;
     $('saManual').hidden=!socket&&!connecting;
     $('saEnd').hidden=!capture;
     $('saEnd').disabled=!capture||!!picker||phase==='resolve'&&!result;
     $('saEnd').textContent=phase==='resolve'?tr('Bekreft runden','Confirm visit'):tr('Avslutt runden','End visit');
     $('saZero').hidden=!(capture&&!occupied&&!h.some(Boolean));
     $('saLog').disabled=!records.length;
     removalWatch.sync();
     if(phase==='resolve'&&result&&!picker&&capture&&removalEvidence()){
       if(pending===null)pending=setTimeout(()=>{pending=null;const live=context();if(live?.state===c.state&&phase==='resolve'&&lastCompleteEmpty&&removalEvidence()&&!picker)apply(live,resultFor(live),'empty_board')},Core.timing.commitQuietMs);
     }else clearPending();
   }
   function stop(reason='manual_disconnect'){
     if(socket||connecting)record(reason);
     authEpoch++;const previous=socket;socket=null;connecting=false;connected=false;Core.closeSocket(previous);
     if(timer!==null){clearInterval(timer);timer=null}
     guard('');visit=null;firstStartPending=false;layout?.(false);sync();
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
       s.on('connect',()=>{if(socket!==s||!owner)return;connected=true;lastPing=Date.now();guard();firstStartPending=true;startupAllowed=!!context();record('connected');Core.join(s,fresh.board);sync()});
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
         if(phase==='guard'&&!context()){
           // Never create a track during a Ghost/Rival turn or blocked context.
           // Preserve verified empty evidence across the handoff to the human turn.
           visit.confirm();visit.receive(score);visit.closed=false;
           if(!empty){visit.remove();visit.emptyStreak=0;visit.lastEmpty=false;visit.startupEmptyAt=null}
         }else visit.receive(score);
         lastCompleteEmpty=empty;
         if(phase==='capture'){
           const e=Core.missEvidence(score);if(e.other)sawOther=true;if(e.cameras>=2)sawMiss=true;
           if(Core.hasBoardDart(visit)||e.cameras>=2)occupied=true;
           if(!picker&&!overrides.some(h=>h!==null)){
             for(const {event,...details} of hitDiagnostic.observe(score,proposal(),tracked()))record(event,details);
              const shadow=diagnostic.observe(score,proposal());if(shadow){const {event,...details}=shadow;record(event,details)}
             const candidate=recovery.observe(score,proposal());
             if(candidate){const {event,...details}=candidate;record(event,details);if(event==='recovery_candidate'&&details.safeToApply){verifiedRecovery=details;record('recovery_applied',details);recoveryHint=tr('Gjenregistrert pil ','Recovered dart ')+details.dart+' = '+details.hit}}
           }else{recovery.reset();diagnostic.reset();hitDiagnostic.reset();}
         }
         if(verifiedRecovery){const v=proposal()[verifiedRecovery.dart-1];if(v&&v!==verifiedRecovery.hit){record('recovery_conflict',{dart:verifiedRecovery.dart,hit:verifiedRecovery.hit,direct:v});verifiedRecovery=null;recoveryHint=''}}
         record('score',{score,proposal:proposal(),phase});sync();
       });
       timer=setInterval(sync,Core.timing.pollMs);s.connect();sync();
     }catch{if(ticket===authEpoch){stop('connect_error');notice=tr('Kunne ikke koble til SEER.','Could not connect to SEER.');sync()}}
   }
   $('saResume').onclick=connect;$('saManual').onclick=()=>{autoAttempted=true;stop()};
   $('saRearm').onclick=()=>{
     if(!connected||phase!=='guard'||!context()||!visit.canManualRearm())return;
     const initial=firstStartPending;
     if(!initial&&!window.confirm(tr('Er skiven helt tom?','Is the board completely empty?')))return;
     if(visit.manualRearm()){visit.closed=false;startupAllowed=false;record('manual_rearm',{reason:initial?'start_button':'board_clear_button'});sync()}
   };
   $('saEnd').onclick=()=>{
     if(!active()||picker||!window.confirm(tr('Er alle piler tatt ut? Manglende, ikke observerte piler regnes som bom.','Are all darts removed? Missing, unobserved darts count as misses.')))return;
     apply(context(),resultFor(context()),'manual_end');
   };
   $('saZero').onclick=()=>{
     if(!active()||occupied||hits().some(Boolean))return;
     if(!window.confirm(tr('Registrere tre bom?','Record three misses?')))return;
     overrides=['MISS','MISS','MISS'];apply(context(),resultFor(context()),'manual_end');
   };
   $('saLog').onclick=()=>{
     if(!owner||!records.length)return;
     const blob=new Blob([JSON.stringify({format:'dartarena-seer-pentathlon-v1',algorithm:'tracking-v2.9.2-visit-finalization',recoveryDiagnostic:'v2.10-removal-shadow',hitDiagnostic:'v2.11-evidence-shadow',events:records},null,2)],{type:'application/json'});
     const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dartarena-seer-pentathlon-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   };
   element.addEventListener('keydown',e=>e.stopPropagation());
   db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'||event==='SIGNED_IN'&&session?.user?.id!==account.userId){owner=false;stop('access_revoked');records=[];aliases.clear();element.hidden=true}});
   window.addEventListener('pagehide',()=>{autoAttempted=true;stop('page_left')});
   element.hidden=false;sync();return {sync};
 }
 return Object.freeze({dart,plan,resolve,mount});
});
