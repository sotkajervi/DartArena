// Automatic local X01 bridge. Reuses the shared tracker and existing X01 engine.
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./seer-core.js'):root.DartArenaSeerCore);if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerLive501=api;
})(typeof window==='object'?window:null,function(Core){
 'use strict';
 const {points,missEvidence,select}=Core;
 const supportsFormat=format=>[170,301,501,1001].includes(Number(format));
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
 // Pure, provisional display; never commit from this calculation.
 function previewVisit(rest,hits,tracked){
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
 function removedVisit(rest,hits,tracked,missOnly=false){return Core.resolveVisit(hits,tracked,missOnly,h=>proposal(rest,h))}
 // Experimental, read-only removal diagnostics. Never writes into the tracker or scoring.
 function createSingleDartRecovery(){
   let history=[],calibration=null,previous=null,reported=false,verifiedReported=false,strictPrevious=null;
   const reset=()=>{history=[];calibration=null;previous=null;reported=false;verifiedReported=false;strictPrevious=null};
   const distance=(a,b)=>Math.hypot(a.dx-b.dx,a.dy-b.dy);
   const base=h=>Number(h.slice(1));
   function cameras(score){
     if(!score?.calibrationId||score.calibrationError||!Array.isArray(score.observations))return null;
     const groups=new Map();
     for(const o of score.observations){
       if(!Number.isInteger(o.Cam)||o.Cam<0||o.Cam>3||!Number.isFinite(o.dx)||!Number.isFinite(o.dy))return null;
       if(!groups.has(o.Cam))groups.set(o.Cam,[]);
       if(!o.dx&&!o.dy){if(o.score!==0)return null;continue}
       const h=o.score===50&&o.base_score===50&&o.multiplier===1?'D25':
         ({1:'S',2:'D',3:'T'}[o.multiplier]||'')+o.base_score;
       groups.get(o.Cam).push({...o,hit:points(h)>0&&points(h)===o.score?h:null});
     }
     return groups.size===4?groups:null;
   }
   const clean=g=>g.length<=3&&g.every((o,i)=>o.hit&&g.slice(i+1).every(b=>distance(o,b)>10));
   function observe(score,hits){
     if(calibration!==score.calibrationId){reset();calibration=score.calibrationId}
     if(score.calibrationError){reset();return null}
     if(verifiedReported)return null;
     const missing=hits.findIndex(h=>h==null),known=hits.filter(h=>h!=null);
     if(known.length===3||known.some(h=>!(points(h)>0))){reset();return null}
     const groups=cameras(score);
     if(!groups){previous=null;strictPrevious=null;return null}
     const prior=history.slice();
     history.push({id:score.throwId,groups});if(history.length>24)history.shift();
     if(known.length!==2){previous=null;strictPrevious=null;return null}
     const candidates=[...new Set(known)];
     function support(hit){
       // Distinct earlier tips in two cameras, and a three-tip frame in two
       // cameras supporting the same base segments. Ring disagreement is allowed
       // only in this historical evidence, never in the final singleton vote.
       const expected=[...known,hit].map(base).sort((a,b)=>a-b).join(',');
       const full=prior.findIndex(f=>[...f.groups.values()].filter(g=>g.length===3&&clean(g)&&g.map(o=>base(o.hit)).sort((a,b)=>a-b).join(',')===expected&&known.every(h=>g.some(o=>o.hit===h))).length>=2);
       if(full<0)return null;
       for(let j=full;j>=0;j--){
         const f=prior[j],positions=new Map();
         for(const [cam,g] of f.groups){if(!clean(g))continue;const same=g.filter(o=>o.hit===hit);if(same.length>=2)positions.set(cam,same)}
         if(positions.size>=2)return {positions,id:f.id,fullId:prior[full].id};
       }
       return null;
     }
     const occupied=[...groups].filter(([,g])=>g.length===1);
     if([...groups.values()].some(g=>g.length>1||!clean(g))||occupied.length<3){
       previous=null;strictPrevious=null;
       return null;
     }
     const hit=occupied[0][1][0].hit;
     if(!hit||occupied.some(([,g])=>g[0].hit!==hit)){previous=null;strictPrevious=null;return null}
     // V2.9: exact three-hit multiset across distinct historical frames/cameras.
     // This also supports a third dart with a different ring or segment.
     // Never infer a missing dart from singleton consensus alone.
     const expected=[...known,hit].sort().join('|'),supportCams=new Set(),matchedCams=new Set(),frameIds=new Set();
     for(const f of prior){
       if(f.id===score.throwId)continue;
       for(const [cam,g] of f.groups){
         if(g.length!==3||!clean(g)||g.map(o=>o.hit).sort().join('|')!==expected)continue;
         supportCams.add(cam);frameIds.add(f.id);
         const current=groups.get(cam);
         if(current?.length===1&&g.some(o=>o.hit===hit&&distance(o,current[0])<=20))matchedCams.add(cam);
       }
     }
     const strictStable=strictPrevious&&strictPrevious.hit===hit&&strictPrevious.key===hits.join('|')&&strictPrevious.throwId!==score.throwId&&occupied.filter(([cam,g])=>strictPrevious.positions.has(cam)&&distance(strictPrevious.positions.get(cam),g[0])<=10).length>=3;
     strictPrevious={hit,key:hits.join('|'),throwId:score.throwId,positions:new Map(occupied.map(([cam,g])=>[cam,g[0]]))};
     if(supportCams.size>=2&&matchedCams.size>=2&&frameIds.size>=2&&(occupied.length===4||strictStable)){
       verifiedReported=true;
       return {event:'recovery_candidate',safeToApply:true,dart:missing+1,hit,cameras:occupied.length,known:hits.slice(),evidenceFrames:[...frameIds],evidenceCameras:[...matchedCams],throwId:score.throwId,mode:'verified_exact_triplet'};
     }
     // Keep V2.8's looser base-segment evidence for diagnostics only.
     if(reported||!candidates.includes(hit)){previous=null;return null}
     const evidence=support(hit);
     if(!evidence){previous=null;return null}
     const matched=occupied.filter(([cam,g])=>evidence.positions.get(cam)?.some(o=>distance(o,g[0])<=20));
     if(matched.length<2){previous=null;return null}
     const stable=previous&&previous.hit===hit&&previous.key===hits.join('|')&&previous.throwId!==score.throwId&&occupied.filter(([cam,g])=>previous.positions.has(cam)&&distance(previous.positions.get(cam),g[0])<=10).length>=3;
     previous={hit,key:hits.join('|'),throwId:score.throwId,positions:new Map(occupied.map(([cam,g])=>[cam,g[0]]))};
     if(occupied.length!==4&&!stable)return {event:'recovery_single_seen',dart:missing+1,hit,cameras:occupied.length,throwId:score.throwId};
     reported=true;
     return {event:'recovery_candidate',dart:missing+1,hit,cameras:occupied.length,evidenceThrowId:evidence.id,threeTipThrowId:evidence.fullId,throwId:score.throwId,mode:occupied.length===4?'unanimous_single_frame':'stable_three_camera'};
   }
   return {reset,observe};
 }
 function createRemovalDiagnostic(){
   let history=[],previous=null,reported=new Set(),calibration=null;
   function reset(){history=[];previous=null;reported.clear();calibration=null}
   const distance=(a,b)=>Math.hypot(a.dx-b.dx,a.dy-b.dy);
   const distinct=g=>g.every((o,i)=>g.slice(i+1).every(b=>distance(o,b)>10));
   const key=g=>g.map(o=>o.hit).sort().join('|');
   const match=(a,b,limit)=>a.length===b.length&&(a.length===1?a[0].hit===b[0].hit&&distance(a[0],b[0])<=limit:a.length===2&&([b,b.slice().reverse()].some(x=>a.every((o,i)=>o.hit===x[i].hit&&distance(o,x[i])<=limit))));
   const triples=g=>g.flatMap((a,i)=>g.slice(i+1).flatMap((b,j)=>g.slice(i+j+2).map(c=>[a,b,c]))).filter(distinct);
   function observe(score,hits){
     if(!score?.throwId||!score.calibrationId||score.calibrationError||!Array.isArray(score.observations)||!Array.isArray(hits)||hits.length!==3){reset();return null}
     if(calibration!==score.calibrationId){reset();calibration=score.calibrationId}
     if(history.some(f=>f.id===score.throwId))return null;
     const groups=new Map();
     for(const o of score.observations){
       if(!Number.isInteger(o.Cam)||o.Cam<0||o.Cam>3||!Number.isFinite(o.dx)||!Number.isFinite(o.dy)){previous=null;return null}
       if(!groups.has(o.Cam))groups.set(o.Cam,[]);
       if(!o.dx&&!o.dy){if(o.score!==0){previous=null;return null}continue}
       const h=o.base_score===50&&o.score===50?'D25':({1:'S',2:'D',3:'T'}[o.multiplier]||'')+o.base_score;
       groups.get(o.Cam).push({...o,hit:points(h)>0&&points(h)===o.score?h:null});
     }
     if(groups.size!==4){previous=null;return null}
     const prior=history.slice();history.push({id:score.throwId,groups,hits:hits.slice()});if(history.length>64)history.shift();
     const missing=hits.flatMap((h,i)=>h==null?[i+1]:[]);
     if(missing.length<1||missing.length>2){previous=null;return null}
     const n=missing.length,signature=hits.join('|'),votes=new Map();
     // All four cameras must be present; a dissenting camera is not a veto
     // for diagnostics. More than n tips in any view prevents a removal claim.
     if([...groups.values()].some(g=>g.length>n)){previous=null;return null}
     for(const [cam,g] of groups)if(g.length===n&&g.every(o=>o.hit)&&distinct(g)){
       const k=key(g);if(!votes.has(k))votes.set(k,new Map());votes.get(k).set(cam,g);
     }
     const winner=[...votes.entries()].find(([,v])=>v.size>=3);
     if(!winner){previous=null;return null}
     const [k,v]=winner,old=previous;previous={id:score.throwId,k,v,signature};
     const stable=[...v].filter(([cam,g])=>old?.v.has(cam)&&match(g,old.v.get(cam),12));
     if(!old||old.id===score.throwId||old.k!==k||old.signature!==signature||stable.length<3)return null;
     // Physical evidence only: retain noisy historical triplets, and require
     // spatial continuity for the remaining tips in two independent cameras.
     const fullCameras=new Set(),matched=new Set(),frames=new Set(),overlap=new Set();
     for(const f of prior){
       for(const [cam,g] of f.groups){
         const t=triples(g);if(!t.length)continue;
         fullCameras.add(cam);frames.add(f.id);
         const current=v.get(cam);
         if(current&&t.some(trip=>current.every(o=>trip.some(q=>distance(o,q)<=20))))matched.add(cam);
       }
       if(f.hits.filter(h=>h!=null).length===3-n-1){
         for(const [cam,g] of v){const earlier=f.groups.get(cam)||[];if(g.some(o=>earlier.some(q=>distance(o,q)<=15)))overlap.add(cam)}
       }
     }
     if(fullCameras.size<2||matched.size<2)return null;
     const reportKey=signature+'|'+k;if(reported.has(reportKey))return null;reported.add(reportKey);
     return {event:'recovery_v210_candidate',safeToApply:false,mode:'removal_shadow',missing,possibleHits:k.split('|'),ordered:n===1,cameras:v.size,stableCameras:stable.map(([cam])=>cam),historyCameras:[...fullCameras],matchedCameras:[...matched],priorOverlapCameras:[...overlap],evidenceFrames:[...frames],throwId:score.throwId,known:hits.slice()};
   }
   return {reset,observe};
 }
 function mergeVerifiedRecovery(hits,candidate){
   if(!candidate?.safeToApply||!Array.isArray(candidate.known)||candidate.known.length!==3)return hits.slice();
   const i=candidate.dart-1;
   if(i<0||i>2||candidate.known[i]!==null||hits[i]!==null||points(candidate.hit)<=0)return hits.slice();
   if(hits.some((h,j)=>j!==i&&h!==candidate.known[j]))return hits.slice();
   return hits.map((h,j)=>j===i?candidate.hit:h);
 }
 function mount({setup,panel,format,context,current,manual,engine,submit,correct}){
   const $=id=>document.getElementById(id),toggle=$('seer501Toggle'),hint=$('seer501SetupHint');
   const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
   let account=null,socket=null,epoch=0,enabled=false,online=false,tracker=null,phase='off',bound=null,overrides=[null,null,null],timer=null,pending=null,committing=false,records=[],aliases=Core.aliaser(),boardRun=0,last=null,editing=false,notice='',lastPing=0,boardOccupied=false,removedBy=null,sawMiss=false,sawOther=false;
   // Match-scoped preference is separate from score/undo snapshots and never contains Board ID.
   const modeKey='dartarena-seer-local-501-mode-v1';
   const restoredMatch=current()?.id||null;
   let selectedMode=null,modeMatch=null,startupMatch=null,startupAllowed=false,preparing=false,preflightEmptyAt=null,firstStartPending=false,setupChoice=false,picker=null,editDraft=null,editState=null;
   // A normal recalibration is not a fault. Never associate physical tracks across calibration epochs.
   let calibrationBoundary=false,calibrationReview=false,reviewApproved=false,lastCompleteEmpty=false;
   // Owner-only SEER is already enforced by the account adapter; only exact-triplet recovery can affect scoring.
   const recoveryTest=true;
   const recovery=createSingleDartRecovery(),diagnostic=createRemovalDiagnostic();let recoveryHint='',verifiedRecovery=null;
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
     if(picker.previous)editDraft[i]=h;else{overrides[i]=h;reviewApproved=false;clearPending()}closePicker();sync();
   });
   function renderLive(c){
     const active=liveEditable()&&!!c;
     $('saLiveDarts').hidden=!active;
     for(let i=0;i<2;i++){
       const el=$('saRest'+i);if(el){el.hidden=!active||c.turn!==i;if(el.hidden)el.textContent=''}
     }
     if(!active)return;
     const h=hits(),t=tracked(),view=previewVisit(c.scores[c.turn],h,t);
     for(let i=0;i<3;i++){
       const b=$('saTile'+i),label=h[i]==='MISS'?tr('BOM','MISS'):h[i]==='D25'?'BULL':h[i]==='S25'?'25':h[i]|| (t[i]?'?':'–');
       $('saTileHit'+i).textContent=label;b.dataset.uncertain=String(t[i]&&!h[i]);b.dataset.corrected=String(overrides[i]!==null);b.setAttribute('aria-label',tr('Korriger pil ','Correct dart ')+(i+1)+': '+label);
     }
     $('saLiveTotal').textContent=view.total+' '+tr('POENG','POINTS')+(view.kind==='unknown'?' ?':'');
     const el=$('saRest'+c.turn);if(el){el.dataset.kind=view.kind;el.textContent='Rest: '+(view.rest===null?'–':view.rest)+(view.kind==='bust'?' · BUST':view.kind==='checkout'?' · '+tr('UT','OUT'):'');}
   }
   const alias=aliases.alias;
   const raw=()=>tracker?[1,2,3].map(n=>tracker.darts.has(n)?select(tracker.darts.get(n),SeerVisit):null):[null,null,null];
   const hits=()=>mergeVerifiedRecovery(raw().map((h,i)=>overrides[i]===null?h:overrides[i]||null),verifiedRecovery);
   function log(event,extra={}){records.push({seq:records.length+1,at:new Date().toISOString(),event,source:'live',board:'board-'+boardRun,...extra})}
   function clearPending(){if(pending){clearTimeout(pending.timer);pending=null}}
   function clearEmpty(){removalWatch.cancel()}
   function tracked(){return [1,2,3].map(n=>!!tracker?.darts.has(n))}
   function hasBoardDart(){return Core.hasBoardDart(tracker)}
   const removalEvidence=()=>Core.hasRemovalEvidence(tracker,lastCompleteEmpty,calibrationBoundary?[]:raw(),tracked());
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
   function guard(reason,reset=true){recovery.reset();diagnostic.reset();recoveryHint='';verifiedRecovery=null;cancelEdit();lastCompleteEmpty=false;calibrationBoundary=false;calibrationReview=false;reviewApproved=false;closePicker();startupWatch.cancel();startupAllowed=false;clearPending();clearEmpty();boardOccupied=false;sawMiss=false;sawOther=false;removedBy=null;bound=null;overrides=[null,null,null];phase='guard';notice=reason||'';if(reset&&tracker)tracker.remove()}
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
     hint.textContent=preparing?(!online?tr('Kobler til SEER …','Connecting to SEER …'):preflightReady()?tr('SEER klar – skiven er tom.','SEER ready – board empty.'):tr('SEER tilkoblet – venter på tom skive.','SEER connected – waiting for empty board.')):notice||tr('Lagret Board ID brukes automatisk.','Saved board ID is used automatically.');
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
   function stop(reason='manual_disconnect'){
     epoch++;recovery.reset();diagnostic.reset();recoveryHint='';verifiedRecovery=null;cancelEdit();lastCompleteEmpty=false;calibrationBoundary=false;calibrationReview=false;reviewApproved=false;closePicker();startupWatch.cancel();startupAllowed=false;preparing=false;preflightEmptyAt=null;firstStartPending=false;clearPending();clearEmpty();boardOccupied=false;sawMiss=false;sawOther=false;removedBy=null;if(timer!==null){clearInterval(timer);timer=null}
     if(socket){log(reason);const s=socket;socket=null;Core.closeSocket(s)}
     enabled=false;online=false;phase='off';bound=null;tracker=null;editing=false;overrides=[null,null,null];notice='';manual(true);sync();
   }
   const cleanScore=input=>Core.cleanScore(input,alias);
   function schedule(){
     const c=context(),h=hits(),result=c&&phase==='resolve'&&c===bound&&!editing&&!picker?removedVisit(c.scores[c.turn],h,tracked(),missOnly()):null;
     if(!online||!enabled||!result||committing||(calibrationReview&&!reviewApproved)){clearPending();return}
     const {p,hits:used,assumed}=result,key=h.join('|')+'|'+p.kind+'|'+p.score;
     if(pending?.key===key&&pending.state===c)return;
     clearPending();pending={key,state:c,timer:setTimeout(()=>{
       pending=null;if(!enabled||!online||editing||picker||(calibrationReview&&!reviewApproved)||phase!=='resolve'||context()!==c||bound!==c||hits().join('|')!==h.join('|')||(removedBy==='empty_board'&&!removalEvidence()))return;
       const before=raw(),source=removedBy,onlyMiss=missOnly(),singleVerified=source==='empty_board'&&removalEvidence()&&!Core.hasEmptyEvidence(tracker);
       committing=true;waitRemoval('');
       try{
         if(!submit(c,p,used))throw Error('Turn changed');
         last={index:current().visits.length-1,hits:used,rest:c.scores[c.turn],match:c.id,player:c.turn};
         for(let i=0;i<used.length;i++)if(overrides[i]!==null&&before[i]!==used[i]&&!assumed.includes(i+1))log('correction',{correction:{dart:i+1,hit:used[i],throwId:tracker.lastId}});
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
     panel.hidden=!account||!supportsMatch(s)||(!enabled&&!toggle.checked&&!records.length&&!remembered&&!(restoredMatch===s.id&&selectedMode===null&&account.board));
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
     $('saConnection').textContent=online?'● '+tr('Tilkoblet','Connected'):enabled?tr('Kobler til …','Connecting …'):tr('Manuell','Manual');
     $('saConnection').style.color=online?'#00eaf4':'';
     $('saStatus').textContent=notice||(!enabled?tr('Manuell scoring aktiv.','Manual scoring active.'):!online?tr('Venter på SEER.','Waiting for SEER.'):!c?tr('Venter på spillerens tur.','Waiting for human turn.'):phase==='guard'?tr('Venter på stabil tom skive.','Waiting for stable empty board.'):phase==='removal'?tr('Venter på tom skive.','Waiting for empty board.'):phase==='resolve'?tr('Pilene er tatt ut – retter eller registrerer runden.','Darts removed – resolving or recording visit.'):boardOccupied?tr('Ta ut pilene for å registrere runden.','Remove darts to register the visit.'):tr('Klar for kast.','Ready for throws.'));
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
     const p=!editing&&c&&['capture','resolve'].includes(phase)?proposal(c.scores[c.turn],hits()):null;
     const compact=display.map(h=>h==='MISS'?tr('BOM','MISS'):h==='D25'?'BULL':h||'–').join(' · ');
     if($('saCompactHits').textContent!==compact)$('saCompactHits').textContent=compact;
     $('saTotal').textContent=p?(p.kind==='bust'?'BUST':p.score+' P'):display.some(Boolean)?display.reduce((n,h)=>n+(points(h)||0),0)+' P':'–';
     const canRearm=!!(enabled&&online&&phase==='guard'&&c&&tracker?.canManualRearm());
     const initialStart=canRearm&&firstStartPending;
     $('saFooter').classList.toggle('seer-initial-start',initialStart);
     $('saRearm').hidden=!canRearm;
     $('saRearm').textContent=initialStart?'Start!':tr('Skiven er tom – fortsett','Board empty – continue');
     if(initialStart)$('saStatus').textContent=tr('Sørg for at skiven er tom før du starter.','Make sure the board is empty before starting.');
      if(recoveryTest&&recoveryHint)$('saStatus').textContent+=' · '+recoveryHint;
     const old=last&&s?.id===last.match?s.visits[last.index]:null;
     const editable=editableLast(s);
     $('saEdit').hidden=!editable||editing||!!picker||phase==='resolve'||phase==='capture'&&(hits().some(Boolean)||boardOccupied);
     $('saSaveEdit').hidden=!editing;$('saCancelEdit').hidden=!editing;
     $('saZero').hidden=!canZero();
     const reviewReady=calibrationReview&&phase==='resolve';
     $('saEnd').hidden=!(enabled&&online&&(phase==='capture'||reviewReady)&&!!c&&c===bound&&!editing);
     $('saEnd').textContent=reviewReady?tr('Bekreft runden','Confirm visit'):tr('Avslutt runden','End visit');
     $('saEnd').disabled=reviewReady&&(!c||!removedVisit(c.scores[c.turn],hits(),tracked(),missOnly()));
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
     const ticket=++epoch;enabled=true;online=false;notice='';phase='guard';sync();
     try{
       const fresh=await window.DartArenaSeerAccount.load();if(ticket!==epoch)return;
       if(!fresh?.board||fresh.userId!==account?.userId)throw Error('Owner/board');
       await Core.loadDependencies();if(ticket!==epoch)return;
       tracker=Core.createTracker(SeerTrackingV2,{stablePlurality:true});boardRun++;log('connect_attempt',{setup:preflight});
       const s=Core.createSocket();socket=s;
       s.on('connect',()=>{if(s!==socket)return;online=true;lastPing=Date.now();guard('',true);if(preparing)tracker.closed=true;startupAllowed=!preparing&&freshMatch&&current()?.id===match?.id&&!!context();log('connected',{startupGuard:startupAllowed,setup:preparing});Core.join(s,fresh.board);sync()});
       s.on('disconnect',()=>{if(s===socket){stop('disconnected');notice=tr('Forbindelsen brøt. Manuell scoring aktiv.','Disconnected. Manual scoring active.');sync()}});
       s.on('connect_error',()=>{if(s===socket){stop('connect_error');notice=tr('SEER utilgjengelig. Manuell scoring aktiv.','SEER unavailable. Manual scoring active.');sync()}});
       s.on('ping',()=>{if(s===socket){lastPing=Date.now();log('ping');if(preparing||phase==='guard'&&startupAllowed)sync()}});
       for(const name of ['calibration-failed','board-calibration-error'])s.on(name,()=>{if(s===socket){log(name);stop('calibration_error');notice=tr('Kalibreringsfeil. Manuell scoring aktiv.','Calibration error. Manual scoring active.');sync()}});
       s.on('score',input=>{
         if(s!==socket||!online||!enabled)return;lastPing=Date.now();const score=cleanScore(input);if(!score?.throwId)return;
         if(score.calibrationError){log('score',{score,proposal:raw()});stop('calibration_error');notice=tr('Kalibreringsfeil. Manuell scoring aktiv.','Calibration error. Manual scoring active.');return sync()}
         if(tracker.seen.has(score.throwId))return;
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
             tracker.closed=true;tracker.receive(score);tracker.awaitEmpty=true;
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
           recovery.reset();diagnostic.reset();recoveryHint='';verifiedRecovery=null;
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
         // Before committing an automatically ended round, reopen the tracker
         // so a fresh nonempty frame can cancel a false removal boundary.
         if(phase==='resolve'&&removedBy==='empty_board'&&freshFrame&&!Core.completeEmptySnapshot(score)){
           clearPending();clearEmpty();phase='capture';removedBy=null;tracker.closed=calibrationBoundary;reviewApproved=false;
           log('removal_cancelled',{reason:'nonempty_before_commit'});
         }
         lastCompleteEmpty=Core.completeEmptySnapshot(score);
          if(phase==='guard'&&!context()&&!tracker.awaitEmpty){tracker.confirm();tracker.receive(score);tracker.remove()}
         else if(['capture','resolve','removal','guard'].includes(phase))tracker.receive(score);
         if(phase==='capture'&&freshFrame&&!tracker.awaitEmpty){
           const evidence=missEvidence(score);
           if(evidence.other)sawOther=true;
           if(evidence.cameras>=2)sawMiss=true;
           if(hasBoardDart()||evidence.cameras>=2)boardOccupied=true;
         }
         if(verifiedRecovery){const v=raw()[verifiedRecovery.dart-1];if(v&&v!==verifiedRecovery.hit){log('recovery_conflict',{dart:verifiedRecovery.dart,hit:verifiedRecovery.hit,direct:v});verifiedRecovery=null;recoveryHint=''}}
         log('score',{score,proposal:raw(),phase});
         if(recoveryTest&&phase==='capture'&&bound===context()&&!editing&&!picker&&!calibrationBoundary&&!tracker.awaitEmpty&&!overrides.some(h=>h!==null)){
           const shadow=diagnostic.observe(score,raw());if(shadow){const {event,...details}=shadow;log(event,details)}
           const observed=recovery.observe(score,raw());
           if(observed){
             const {event,...details}=observed;log(event,details);
             if(event==='recovery_candidate'&&details.safeToApply){
               verifiedRecovery=details;log('recovery_applied',details);recoveryHint=tr('Gjenregistrert pil ','Recovered dart ')+details.dart+' = '+details.hit;
             }
           }
         }else{recovery.reset();diagnostic.reset();}
         if(phase==='guard'&&startupAllowed&&freshFrame){
           log('startup_evidence',{seen:tracker.seen.size,completeEmpty:tracker.startupEmptyAt!==null,emptyStreak:tracker.emptyStreak,awaitEmpty:tracker.awaitEmpty,hasHumanTurn:!!context(),quietMs:Core.timing.startupQuietMs});
           startupWatch.sync();
         }
         release();sync();
       });
       timer=setInterval(sync,Core.timing.pollMs);s.connect();
     }catch{if(ticket===epoch){stop('connect_error');notice=tr('SEER kunne ikke startes. Manuell scoring aktiv.','SEER could not start. Manual scoring active.');sync()}}
   }
   for(let i=0;i<3;i++)$('saDart'+i).onchange=()=>{if(editing)return;if(['capture','resolve'].includes(phase)){overrides[i]=$('saDart'+i).value;reviewApproved=false;clearPending();sync()}};
   $('saRearm').onclick=()=>{if(!enabled||!context()||phase!=='guard'||!tracker?.canManualRearm())return;const initial=firstStartPending;if(!initial&&!window.confirm(tr('Er skiven helt tom?','Is the board completely empty?')))return;if(tracker.manualRearm()){preparing=false;preflightEmptyAt=null;tracker.closed=false;startupWatch.cancel();startupAllowed=false;log('manual_rearm',{reason:initial?'start_button':'board_clear_button'});sync()}};
   $('saEnd').onclick=()=>{
     if(enabled&&online&&calibrationReview&&phase==='resolve'&&context()&&context()===bound&&!editing&&!picker){
       const result=removedVisit(bound.scores[bound.turn],hits(),tracked(),missOnly());if(!result)return;
       const label=result.hits.map(h=>h==='MISS'?tr('BOM','MISS'):h).join(' · ');
       if(!window.confirm(tr('Kontroller alle kast: ','Verify every dart: ')+label+' = '+result.p.score+tr(' poeng. Er dette korrekt og er skiven tom?',' points. Is this correct and is the board empty?')))return;
       reviewApproved=true;log('calibration_review_confirmed',{hits:result.hits,total:result.p.score});sync();return;
     }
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
   $('saResume').onclick=()=>connect();
   $('saEdit').onclick=()=>{if(!editableLast(current())||picker||phase==='resolve'||phase==='capture'&&(hits().some(Boolean)||boardOccupied))return;$('saDetails').open=true;editing=true;editState=current();editDraft=last.hits.slice();clearPending();clearEmpty();sync()};
   $('saCancelEdit').onclick=()=>{cancelEdit();sync()};
   $('saSaveEdit').onclick=()=>{if(!validEdit()||picker)return;const s=editState,target=last,h=editDraft.slice(),p=proposal(target.rest,[...h,...Array(3-h.length).fill(null)]);if(!p)return;try{if(correct(s,target.index,p,h)){log('visit_corrected',{index:target.index,confirmation:{hits:h,total:p.score}});target.hits=h;cancelEdit();sync()}}catch(e){notice=e.message;sync()}};
   function exportLog(){if(!account||!records.length)return;const blob=new Blob([JSON.stringify({format:'dartarena-seer-v1',algorithm:'tracking-v2.9.1-single-empty',recoveryDiagnostic:'v2.10-removal-shadow',gameFormat:current()?.format,events:records},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dartarena-seer-'+(current()?.format||501)+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
   $('saLog').onclick=exportLog;
   // Collapsing only changes presentation, never socket state or scoring.
   panel.addEventListener('keydown',e=>e.stopPropagation());
   window.addEventListener('pagehide',()=>stop('page_left'));
   window.DartArenaSeerAccount.load().then(a=>{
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
     else if(!s)prepareSelected();
   }).catch(()=>{});
   return {sync,prepareSelected,resetSetup,active:()=>enabled,startSelected:()=>{if(toggle.checked){rememberMode('seer');if(!enabled)connect();else sync()}else{if(preparing)stop('setup_cancelled');rememberMode('unused');sync()}},stop};
 }
 return Object.freeze({supportsFormat,supportsMatch,proposal,previewVisit,removedVisit,missEvidence,select,createSingleDartRecovery,createRemovalDiagnostic,mergeVerifiedRecovery,mount});
});
