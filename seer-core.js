// Shared SEER transport, hit evidence, visit resolution, timing and compact UI.
// Game adapters own rules, turn identity, score commits and persistence.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerCore=api;
})(typeof window==='object'?window:null,function(){
 'use strict';
 const timing=Object.freeze({removalQuietMs:500,commitQuietMs:100,emptyFrames:2,startupQuietMs:500,heartbeatTimeoutMs:35000,pollMs:150});
 const points=hit=>hit==='MISS'?0:/^[SDT](?:[1-9]|1[0-9]|20|25)$/.test(hit||'')&&hit!=='T25'?Number(hit.slice(1))*({S:1,D:2,T:3}[hit[0]]):null;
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
 // Lock three-camera consensus in the shared game tracker; leave diagnostic legacy mode alone.
 function createTracker(Tracker,options={}){return new Tracker({...options,lockConsensus:true})}
 // A locked hit survives later conflicting observations; otherwise require two anchors.
 // The diagnostic tracker's historical singleton fallback alone is not enough.
 function select(track,Visit){
   if(!track||track.calibrationError)return null;
   if(track.corrected!=null&&Visit.points.has(track.corrected))return track.corrected;
   if(track.lockedHit&&Visit.points.has(track.lockedHit))return track.lockedHit;
   const hit=Visit.selected(track);
   if(!hit)return null;
   return [...track.anchors.values()].filter(o=>o.hit===hit).length>=2?hit:null;
 }
 // The game supplies the terminal rule. A known terminal prefix ends the
 // visit, but never discard an identified positive hit after that prefix.
 // In particular, unresolved removal artifacts and explicit trailing MISS
 // slots are not extra darts once a legal checkout/bust/completion is reached.
 function earlyResolvedVisit(hits,tracked,plan){
   if(!Array.isArray(hits)||hits.length!==3||!Array.isArray(tracked)||tracked.length!==3)return null;
   for(let n=1;n<3;n++){
     if(hits.slice(0,n).some(h=>points(h)===null)||hits.slice(n).some(h=>h!==null&&h!=='MISS'))continue;
     const used=hits.slice(0,n),p=plan([...used,...Array(3-n).fill(null)]);
     if(p?.darts===n)return {p,hits:used,assumed:[],ignoredTrailing:tracked.flatMap((v,i)=>i>=n&&(v||hits[i]==='MISS')?[i+1]:[])};
   }
   return null;
 }
 // Only complete a visit after removal (or an explicit manual end).
 // A missing observation is a presumed miss, not a conflicting camera detection.
 function resolveVisit(hits,tracked,missOnly,plan){
   if(!Array.isArray(hits)||hits.length!==3||!Array.isArray(tracked)||tracked.length!==3)return null;
   // Off-board detections can contain duplicate candidates within each camera.
   // If all physical observations in the visit are misses, exact cross-camera
   // dart identity is irrelevant to the round total, but never infer a hit.
   if(missOnly&&hits.every(h=>h===null||h==='MISS')){
     const filled=['MISS','MISS','MISS'],p=plan(filled);
     return p?{p,hits:filled,assumed:hits.map((h,i)=>h===null?i+1:null).filter(Boolean)}:null;
   }
   // A miss-only observation cannot support a conflicting positive checkout.
   const terminal=!missOnly&&earlyResolvedVisit(hits,tracked,plan);
   if(terminal)return terminal;
   if(tracked.some((v,i)=>v&&points(hits[i])===null))return null;
   const last=hits.findLastIndex(h=>points(h)!==null);
   const normalized=hits.map((h,i)=>points(h)!==null?h:i<=last?'MISS':null);
   const early=plan(normalized);
   if(early)return {p:early,hits:normalized.slice(0,early.darts),assumed:normalized.slice(0,early.darts).map((h,i)=>h==='MISS'&&hits[i]===null?i+1:null).filter(Boolean)};
   const filled=normalized.map(h=>h??'MISS'),p=plan(filled);
   return p?{p,hits:filled.slice(0,p.darts),assumed:filled.slice(0,p.darts).map((h,i)=>h==='MISS'&&hits[i]===null?i+1:null).filter(Boolean)}:null;
 }
   function cleanScore(input,alias){
     if(typeof input==='string'){try{input=JSON.parse(input)}catch{return null}}
     if(!Array.isArray(input))return null;
     const [id,meta,...obs]=input;
     return {throwId:typeof id?.id==='string'&&id.id.trim()?alias(id.id):null,calibrationId:typeof meta?.calibration_id==='string'?alias(meta.calibration_id):null,calibrationError:meta?.has_calibration_error===true,
       observations:obs.map(o=>Object.fromEntries(['Cam','darts','dx','dy','bbx','bby','c','score','multiplier','base_score'].filter(k=>Number.isFinite(o?.[k])).map(k=>[k,o[k]])))};
   }

 function aliaser(){const ids=new Map();const alias=v=>{if(!ids.has(v))ids.set(v,'id-'+(ids.size+1));return ids.get(v)};return {alias,clear:()=>ids.clear()}}
 function hasBoardDart(tracker){return !!tracker&&[...tracker.darts.values()].some(d=>[...d.anchors.values()].some(o=>points(o.hit)!==null))}
 // A setup snapshot must explicitly show all four valid cameras empty.
 function completeEmptySnapshot(score){
   const obs=score?.observations;
   return score?.calibrationError!==true&&Array.isArray(obs)&&new Set(obs.map(o=>o.Cam)).size===4&&obs.every(o=>Number.isInteger(o.Cam)&&o.Cam>=0&&o.Cam<=3&&o.dx===0&&o.dy===0&&o.score===0);
 }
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

 // V2.11 shadow: stable residual tips, and new uncertain tracks coinciding
 // with loss of established hits. Never mutates a tracker or changes scoring.
 function createHitEvidenceDiagnostic(){
   let history=[],previous=null,calibration=null,reported=new Set();
   function reset(){history=[];previous=null;calibration=null;reported.clear()}
   const distance=(a,b)=>Math.hypot(a.dx-b.dx,a.dy-b.dy);
   function assign(g,known,used=[]){
     if(!known.length)return true;
     return g.some(o=>o.hit===known[0]&&used.every(q=>distance(o,q)>10)&&assign(g,known.slice(1),[...used,o]));
   }
   function observe(score,hits,tracked){
     if(!score?.throwId||!score.calibrationId||score.calibrationError||!Array.isArray(score.observations)||hits?.length!==3||tracked?.length!==3){reset();return []}
     if(calibration!==score.calibrationId){reset();calibration=score.calibrationId}
     if(history.some(f=>f.id===score.throwId))return [];
     const groups=new Map();
     for(const o of score.observations){
       if(!Number.isInteger(o.Cam)||o.Cam<0||o.Cam>3||!Number.isFinite(o.dx)||!Number.isFinite(o.dy)){reset();return []}
       if(!groups.has(o.Cam))groups.set(o.Cam,[]);
       if(!o.dx&&!o.dy){if(o.score!==0){reset();return []}continue}
       const hit=o.score===50&&o.base_score===50?'D25':({1:'S',2:'D',3:'T'}[o.multiplier]||'')+o.base_score;
       if(groups.get(o.Cam).length>=12){reset();return []}
       groups.get(o.Cam).push({...o,hit:points(hit)>0&&points(hit)===o.score?hit:null});
     }
     if(groups.size!==4){reset();return []}
     const known=hits.filter(h=>h!==null),key=hits.join('|'),result=[];
     const counts=[0,1,2,3].map(cam=>{
       const g=groups.get(cam);
       if(!known.length||known.some(h=>!(points(h)>0)))return 0;
       if(assign(g,known))return known.length;
       return known.some(h=>g.some(o=>o.hit===h))?1:0;
     });
     if(previous?.key===key&&known.length&&known.length<3&&previous.counts.filter(n=>n>0).length>=3){
       const lost=previous.counts.reduce((n,v,i)=>n+Math.max(0,v-counts[i]),0);
       const newSlots=tracked.flatMap((v,i)=>v&&!previous.tracked[i]&&hits[i]===null?[i+1]:[]);
       const tag='dropout|'+key+'|'+newSlots.join(',');
       if(lost>=2&&newSlots.length&&!reported.has(tag)){
         reported.add(tag);result.push({event:'hit_v211_dropout',safeToApply:false,slots:newSlots,known:hits.slice(),lostViews:lost,priorCounts:previous.counts.slice(),currentCounts:counts.slice(),evidenceFrames:[previous.id,score.throwId],throwId:score.throwId});
       }
     }
     const support=new Map(),votes=new Map();
     // Only study a different hit when both existing hits have physical,
     // separated witnesses in the same camera frame. A clustered identical
     // third hit needs separate evidence and is deliberately excluded.
     if(known.length===2&&known.every(h=>points(h)>0)){
       for(const [cam,g] of groups){
         const residual=g.filter(o=>o.hit&&!known.includes(o.hit)&&g.filter(q=>known.includes(q.hit)).every(q=>distance(o,q)>10));
         const full=residual.filter(o=>assign(g,known,[o]));
         support.set(cam,full);
         for(const o of residual){
           if(residual.filter(q=>q.hit===o.hit).length!==1)continue;
           if(!full.includes(o)&&!history.some(f=>f.key===key&&f.support.get(cam)?.some(q=>q.hit===o.hit&&distance(q,o)<=12)))continue;
           if(!votes.has(o.hit))votes.set(o.hit,new Map());
           votes.get(o.hit).set(cam,o);
         }
       }
     }
     const frame={id:score.throwId,key,tracked:tracked.slice(),counts,support,votes};
     const candidates=[...votes].filter(([,v])=>v.size>=3);
     if(candidates.length===1&&previous?.key===key){
       const [hit,v]=candidates[0],old=previous.votes.get(hit);
       const stable=[...v].filter(([cam,o])=>old?.has(cam)&&distance(o,old.get(cam))<=12);
       const evidenceFrames=new Set(),evidenceCameras=new Set();
       for(const f of [...history,frame])if(f.key===key)for(const [cam,o] of stable){
         if(f.support.get(cam)?.some(q=>q.hit===hit&&distance(q,o)<=12)){evidenceFrames.add(f.id);evidenceCameras.add(cam)}
       }
       const dart=hits.indexOf(null)+1,tag='residual|'+key+'|'+hit;
       if(stable.length>=3&&evidenceFrames.size>=2&&evidenceCameras.size>=2&&!reported.has(tag)){
         reported.add(tag);result.push({event:'hit_v211_candidate',safeToApply:false,mode:'stable_residual',dart,hit,known:hits.slice(),stableCameras:stable.map(([cam])=>cam),evidenceCameras:[...evidenceCameras],evidenceFrames:[...evidenceFrames],throwId:score.throwId});
       }
     }
     history.push(frame);if(history.length>32)history.shift();previous=frame;
     return result;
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
 function hasEmptyEvidence(tracker){return !!tracker&&tracker.emptyStreak>=timing.emptyFrames}
 // A complete four-camera empty snapshot can start the existing quiet timer
 // after three directly resolved or explicitly corrected slots. Unresolved
 // slots and partial frames must still follow the normal two-frame rule.
 function hasRemovalEvidence(tracker,complete,raw,tracked,overrides=[]){
   if(!complete||!tracker?.lastEmpty)return false;
   if(hasEmptyEvidence(tracker))return true;
   if(tracker.emptyStreak!==1||!Array.isArray(raw)||raw.length!==3||!Array.isArray(tracked)||tracked.length!==3)return false;
   if(raw.every(h=>points(h)>0)&&tracked.every(Boolean))return true;
   // Explicit player corrections are stronger than an uncertain camera slot.
   // Still require a complete empty snapshot, prior physical tracks, and all
   // three slots resolved directly or by the user. Never assume missing darts.
   return Array.isArray(overrides)&&overrides.length===3&&overrides.some(h=>points(h)!==null)&&tracked.some(Boolean)&&
     raw.every((h,i)=>points(overrides[i])!==null||(tracked[i]&&points(h)!==null));
 }
 // Only a newly created match may use the single-empty-frame startup path.
 function tryStartupRearm(tracker,allowed,at=Date.now()){return !!allowed&&!!tracker&&tracker.startupRearm(at,timing.startupQuietMs)}
 // Independent deadline for the verified initial empty snapshot.
 // No timer starts without actual, complete camera evidence.
 function createStartupWatch({tracker,eligible,finish,report}){
   let timer=null;
   function cancel(){if(timer!==null){clearTimeout(timer);timer=null}}
   function sync(){
     cancel();
     const t=tracker();
     if(!eligible()||!t||!t.awaitEmpty||t.closed||t.startupEmptyAt===null||!t.lastEmpty||t.seen.size!==1||t.emptyStreak!==1)return;
     const attempt=()=>{
       timer=null;
       if(tracker()!==t||!eligible())return;
       if(tryStartupRearm(t,true)){finish();return}
       report?.({seen:t.seen.size,emptyStreak:t.emptyStreak,awaitEmpty:t.awaitEmpty,closed:t.closed});
     };
     const delay=Math.max(t.rearmAfter,t.startupEmptyAt+timing.startupQuietMs)-Date.now();
     if(delay<=0)attempt();else timer=setTimeout(attempt,delay+5);
   }
   return Object.freeze({sync,cancel});
 }
 function createRemovalWatch({eligible,identity,finish}){
   let timer=null;
   function cancel(){if(timer!==null){clearTimeout(timer);timer=null}}
   function sync(){
     if(!eligible()){cancel();return}
     if(timer!==null)return;
     const expected=identity();
     timer=setTimeout(()=>{timer=null;if(eligible()&&identity()===expected)finish()},timing.removalQuietMs);
   }
   return Object.freeze({sync,cancel});
 }
 let loading=null;
   async function loadDependencies(){
     if(!loading)loading=(async()=>{
       for(const [needed,url] of [[()=>typeof SeerVisit!=='undefined','./seer-visit.js?v=20261204-three-darts1'],[()=>typeof SeerTrackingV2!=='undefined','./seer-tracking-v2.js?v=20261205-stableplurality1'],[()=>typeof window.io==='function','https://cdn.jsdelivr.net/npm/socket.io-client@4.8.1/dist/socket.io.min.js']]){
         if(needed())continue;
         await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=url;s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('SEER load'))};document.body.append(s)})
       }
     })().catch(e=>{loading=null;throw e});
     return loading;
   }

 function createSocket(){return window.io('https://autoscoring-socket.dartsorakel.com',{autoConnect:false,forceNew:true})}
 function closeSocket(socket){if(socket){socket.removeAllListeners();socket.disconnect()}}
 function join(socket,board){socket.emit('join',{board_id:board})}
 function buildCompactPanel(panel,tr){
   panel.classList.add('seer-panel');
   const $=id=>panel.querySelector('#'+id);
   panel.innerHTML='<details id="saDetails" class="seer-compact"><summary class="seer-compact-summary"><strong>SEER</strong><span id="saConnection" role="status"></span><span id="saCompactHits" class="seer-compact-hits"></span><strong id="saTotal"></strong><span class="seer-compact-arrow" aria-hidden="true"></span></summary><div class="seer-compact-content"><div id="saDarts" class="seer-compact-darts"></div><div class="seer-compact-actions"><button class="outline" type="button" id="saEnd" hidden></button><button class="outline" type="button" id="saManual"></button><button class="outline" type="button" id="saEdit" hidden></button><button class="primary" type="button" id="saSaveEdit" hidden></button><button class="outline" type="button" id="saCancelEdit" hidden></button><button class="outline" type="button" id="saLog"></button><button class="outline" type="button" id="saResume" hidden></button></div></div></details><div id="saLiveDarts" class="seer-live-darts" hidden><div id="saLiveTiles" class="seer-live-tiles"></div><strong id="saLiveTotal" class="seer-live-total"></strong></div><dialog id="saPicker" class="seer-hit-picker" aria-labelledby="saPickerTitle"><div class="seer-picker-head"><h2 id="saPickerTitle"></h2><button id="saPickerClose" type="button" class="outline" aria-label="Close">×</button></div><div id="saPickerChoices"></div></dialog><div id="saFooter" class="seer-compact-footer"><span id="saStatus" aria-live="polite"></span><div class="seer-compact-actions"><button class="outline" type="button" id="saZero" hidden></button><button class="outline" type="button" id="saRearm" aria-describedby="saStatus" hidden></button></div></div>';
   const choices=['MISS','S25','D25',...['S','D','T'].flatMap(r=>Array.from({length:20},(_,i)=>r+(i+1)))];
   for(let i=0;i<3;i++){const label=document.createElement('label');label.className='field';label.textContent=tr('Pil ','Dart ')+(i+1);const s=document.createElement('select');s.id='saDart'+i;s.append(new Option('–',''));for(const h of choices)s.append(new Option(h==='MISS'?tr('BOM','MISS'):h==='D25'?'BULL 50':h,h));label.append(s);$('saDarts').append(label)}
   for(let i=0;i<3;i++){
     const b=document.createElement('button');b.type='button';b.id='saTile'+i;b.className='seer-live-tile';
     const label=document.createElement('span');label.textContent=tr('Pil ','Dart ')+(i+1);const value=document.createElement('strong');value.id='saTileHit'+i;value.textContent='–';b.append(label,value);$('saLiveTiles').append(b);
   }
   for(const [ring,label] of [['S',tr('SINGLE','SINGLE')],['D',tr('DOUBLE','DOUBLE')],['T',tr('TRIPLE','TRIPLE')],['extra','']]){
     const group=document.createElement('section');group.className='seer-picker-group seer-picker-'+ring;
     if(label){const title=document.createElement('small');title.textContent=label;group.append(title)}
     const grid=document.createElement('div');grid.className='seer-picker-grid';
     const items=ring==='extra'?['MISS','S25','D25']:Array.from({length:20},(_,i)=>ring+(i+1));
     for(const hit of items){const b=document.createElement('button');b.type='button';b.dataset.hit=hit;b.textContent=hit==='MISS'?tr('BOM','MISS'):hit==='S25'?'25':hit==='D25'?'BULL':hit;grid.append(b)}
     group.append(grid);$('saPickerChoices').append(group);
   }
   $('saPickerClose').setAttribute('aria-label',tr('Lukk','Close'));
   for(const [id,label] of Object.entries({saZero:tr('0 / BOM','0 / MISS'),saEnd:tr('Avslutt runden','End visit'),saManual:tr('Manuell scoring','Manual scoring'),saRearm:tr('Skiven er tom – fortsett','Board empty – continue'),saEdit:tr('Korriger siste SEER-runde','Correct last SEER visit'),saSaveEdit:tr('Lagre retting','Save correction'),saCancelEdit:tr('Avbryt','Cancel'),saLog:tr('Lagre logg','Save log'),saResume:tr('Koble til SEER','Connect SEER')}))$(id).textContent=label;

   return $;
 }
 return Object.freeze({timing,points,missEvidence,createTracker,select,earlyResolvedVisit,resolveVisit,cleanScore,aliaser,hasBoardDart,completeEmptySnapshot,hasEmptyEvidence,hasRemovalEvidence,createSingleDartRecovery,createRemovalDiagnostic,createHitEvidenceDiagnostic,mergeVerifiedRecovery,tryStartupRearm,createStartupWatch,createRemovalWatch,loadDependencies,createSocket,closeSocket,join,buildCompactPanel});
});
