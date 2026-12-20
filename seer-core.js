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
 function recoverUnresolvedDuringRemoval(tracker,score,overrides){
   if(!tracker||!Array.isArray(overrides)||overrides.some(h=>h!==null))return null;
   return tracker.recoverDuringRemoval?.(score)??null;
 }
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
 // Keep only documented numeric timing data. Never copy raw capture IDs or image URLs.
 function readCaptureTiming(time){
   if(time?.unit!=='ns')return null;
   const result={};
   for(const key of ['rpi_capture_finished_time','rpi_to_api_duration','api_duration','total_duration']){
     const v=time[key];if(Number.isFinite(v)&&v>=0)result[key]=v;
   }
   return Object.keys(result).length?{unit:'ns',...result}:null;
 }
 // Reject stale or older frames rather than reordering an already committed turn.
 // Legacy payloads without timing remain supported; no buffering or added latency.
 function createCaptureGuard(){
   let latest=0;
   return {accept(time){
     if(time?.unit!=='ns')return null;
     if(Number.isFinite(time.rpi_to_api_duration)&&time.rpi_to_api_duration>5e9)return 'stale_upload';
     const stamp=time.rpi_capture_finished_time;
     if(Number.isFinite(stamp)&&stamp>0){
       if(stamp<latest)return 'out_of_order';
       latest=Math.max(latest,stamp);
     }
     return null;
   }};
 }
 // Short, visit-scoped reorder window. Only timed active-visit events
 // enter the queue; empty/calibration barriers and untimed legacy data
 // drain it synchronously. Never process a queued capture in a new visit.
 function createCaptureOrder({scope,onReorder=()=>{},onDrop=()=>{},schedule=setTimeout,cancel=clearTimeout,windowMs=200}={}){
   let batch=[],key=null,timer=null,sequence=0;
   function clear(){if(timer!==null){cancel(timer);timer=null}batch=[];key=null}
   function flush(){
     if(timer!==null){cancel(timer);timer=null}
     const entries=batch,expected=key;batch=[];key=null;
     const ordered=entries.slice().sort((a,b)=>a.stamp-b.stamp||a.sequence-b.sequence);
     if(ordered.some((e,i)=>e!==entries[i])&&scope()===expected)onReorder(ordered.length);
     for(const e of ordered){
       if(!expected||scope()!==expected){onDrop(e.time);continue}
       e.run();
     }
   }
   function push(time,run,barrier=false){
     const current=scope();
     if(batch.length&&key!==current){for(const e of batch)onDrop(e.time);clear()}
     const stamp=time?.unit==='ns'?time.rpi_capture_finished_time:null;
     if(!current||barrier||!Number.isFinite(stamp)||stamp<=0||
        (Number.isFinite(time?.rpi_to_api_duration)&&time.rpi_to_api_duration>5e9)){
       if(batch.length)flush();
       if(current&&scope()!==current){onDrop(time);return}
       run();return;
     }
     // Limit memory and latency even if the upstream emits a burst.
     if(batch.length>=32){flush();if(scope()!==current){onDrop(time);return}}
     if(!batch.length){key=current;timer=schedule(flush,windowMs)}
     batch.push({time,stamp,run,sequence:sequence++});
   }
   return {push,clear,flush,hasPending:()=>batch.length>0};
 }
 function handTiming(input){
   if(typeof input==='string'){try{input=JSON.parse(input)}catch{return null}}
   return readCaptureTiming(input?.time);
 }
 // Diagnostic shadow only; the four-camera scoring guard remains unchanged.
 function emptyCameraCount(score){
   if(score?.calibrationError||!Array.isArray(score?.observations))return 0;
   const cams=new Map();
   for(const o of score.observations){
     if(!Number.isInteger(o.Cam)||o.Cam<0||o.Cam>3)continue;
     cams.set(o.Cam,(cams.get(o.Cam)??true)&&o.dx===0&&o.dy===0&&o.score===0);
   }
   return [...cams.values()].filter(Boolean).length;
 }
   function cleanScore(input,alias){
     if(typeof input==='string'){try{input=JSON.parse(input)}catch{return null}}
     if(!Array.isArray(input))return null;
     const [id,meta,...obs]=input;
     return {throwId:typeof id?.id==='string'&&id.id.trim()?alias(id.id):null,calibrationId:typeof meta?.calibration_id==='string'?alias(meta.calibration_id):null,calibrationError:meta?.has_calibration_error===true,additionalCapture:meta?.is_additional_capture===1||meta?.is_additional_capture===true,
       time:readCaptureTiming(meta?.time),
       observations:obs.map(o=>({...Object.fromEntries(['Cam','darts','dx','dy','bbx','bby','c','score','multiplier','base_score'].filter(k=>Number.isFinite(o?.[k])).map(k=>[k,o[k]])),...(['red','green','black','white'].includes(o?.color)?{color:o.color}:{})}))};
   }


 // Owner-only passive telemetry. Browser-local, hourly aggregates; never send data,
 // keep raw capture IDs, board IDs, images, or change the scoring decisions.

 // Latest-session diagnostics: bounded, numeric-only, browser-local, per account.
 const lobbyMetricsKey=user=>'dartarena-seer-lobby-metrics-v1:'+user;
 function readLobbyMetrics(user,storage,now=Date.now()){
   try{const r=JSON.parse(storage.getItem(lobbyMetricsKey(user)));if(!r||!Number.isFinite(r.at)||r.at>now+60000||!Array.isArray(r.samples))return null;
     if(now-r.at>7*86400000){storage.removeItem?.(lobbyMetricsKey(user));return null}
     const safe=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=3600000?n:null;
     return {at:r.at,mode:typeof r.mode==='string'?r.mode.slice(0,64):'SEER',slow:Number.isSafeInteger(r.slow)&&r.slow>=0?r.slow:0,disconnects:Number.isSafeInteger(r.disconnects)&&r.disconnects>=0?r.disconnects:0,
       samples:r.samples.slice(-50).map(s=>({upload:safe(s?.upload),analysis:safe(s?.analysis),total:safe(s?.total),browser:safe(s?.browser)})).filter(s=>s.upload!==null||s.analysis!==null||s.total!==null||s.browser!==null)};
   }catch{return null}
 }
 function createLobbyMetrics(user,mode,options={}){
   const noop={sample(){},status(){},disconnect(){},flush(){},close(){}};
   try{const storage=options.storage??window.localStorage,now=options.now||Date.now,schedule=options.schedule||setTimeout,cancel=options.cancel||clearTimeout;
     if(!user||!storage)return noop;
     let row={at:now(),mode:String(mode||'SEER').slice(0,64),slow:0,disconnects:0,samples:[]},timer=null,closed=false;
     function flush(){if(timer!==null){cancel(timer);timer=null}if(!row.samples.length)return;try{const old=readLobbyMetrics(user,storage,now());if(!old||old.at<=row.at)storage.setItem(lobbyMetricsKey(user),JSON.stringify(row))}catch{}}
     function dirty(){row.at=now();if(!options.manualFlush&&timer===null)timer=schedule(flush,5000)}
     const ms=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=3600e9?n/1e6:null;
     return {sample(t,browser=null){if(closed||t?.unit!=='ns')return;try{const s={upload:ms(t.rpi_to_api_duration),analysis:ms(t.api_duration),total:ms(t.total_duration),browser:typeof browser==='number'&&Number.isFinite(browser)&&browser>=0?browser:null};if(s.upload===null&&s.analysis===null&&s.total===null)return;row.samples.push(s);if(row.samples.length>50)row.samples.shift();dirty()}catch{}},
       status(status){if(!closed&&['slow_event','very_slow_event'].includes(status)){row.slow++;dirty()}},
       disconnect(){if(!closed){row.disconnects++;dirty()}},flush,close(){flush();closed=true}};
   }catch{return noop}
 }
 const performanceFields=['captures','occupied','empty','duplicates','outOfOrder','calibrationErrors','calibrationEvents','visits','darts','corrected','unresolved','assumed','postEdits','handEvents','disconnects','uploadN','uploadSum','analysisN','analysisSum','pipelineN','pipelineSum','totalN','totalSum'];
 const performanceKey=user=>'dartarena-seer-performance-v1:'+user+':';
 const hour=3600000,retention=30*24*hour;
 function readPerformance(user,storage,now=Date.now()){
   const rows=[],prefix=performanceKey(user);
   try{for(let i=storage.length-1;i>=0;i--){
     const key=storage.key(i);if(!key?.startsWith(prefix))continue;
     let row;try{row=JSON.parse(storage.getItem(key))}catch{continue}
     if(!row||!Number.isFinite(row.at)||row.at+hour<=now-retention){storage.removeItem(key);continue}
     if(row.at>now+hour||typeof row.session!=='string'||!row.counts)continue;
     rows.push({at:row.at,lastAt:Number.isFinite(row.lastAt)?row.lastAt:row.at,session:row.session,mode:String(row.mode||'SEER').slice(0,64),
       counts:Object.fromEntries(performanceFields.map(k=>[k,Number.isFinite(row.counts[k])&&row.counts[k]>=0?row.counts[k]:0])),
       corrections:Object.fromEntries(Object.entries(row.corrections||{}).filter(([k,v])=>points(k)!==null&&Number.isFinite(v)&&v>=0))});
   }}catch{}
   return rows.sort((a,b)=>a.at-b.at);
 }
 function summarizePerformance(rows){
   const counts=Object.fromEntries(performanceFields.map(k=>[k,0])),corrections={};
   for(const row of rows){for(const k of performanceFields)counts[k]+=row.counts[k]||0;
     for(const [k,v] of Object.entries(row.corrections||{}))corrections[k]=(corrections[k]||0)+v;}
   return {counts,corrections,uploadMs:counts.uploadN?counts.uploadSum/counts.uploadN:null,
     analysisMs:counts.analysisN?counts.analysisSum/counts.analysisN:null,pipelineMs:counts.pipelineN?counts.pipelineSum/counts.pipelineN:null,totalMs:counts.totalN?counts.totalSum/counts.totalN:null};
 }
 function createPerformance(user,mode,options={}){
   const noop={capture(){},event(){},flush(){},close(){}};
   try{
     const storage=options.storage??window.localStorage,now=options.now||Date.now,
       schedule=options.schedule||setTimeout,cancel=options.cancel||clearTimeout;
     if(!user||!storage)return noop;
     const session=options.session||now().toString(36)+'-'+Math.random().toString(36).slice(2);
     const prefix=performanceKey(user);let row=null,timer=null,closed=false,lastCapture=-Infinity;
     const seen=new Set(),lobbyMetrics=createLobbyMetrics(user,mode,{...options,manualFlush:true});
     // Bound disk usage and lifetime. Do this only at connection setup, not per frame.
     const old=readPerformance(user,storage,now());
     if(old.length>1000){
       const cutoff=old.slice(0,old.length-1000);
       for(const r of cutoff)try{storage.removeItem(prefix+r.session+':'+r.at)}catch{}
     }
     function flush(){if(timer!==null){cancel(timer);timer=null}lobbyMetrics.flush();if(!row)return;
       try{storage.setItem(prefix+session+':'+row.at,JSON.stringify(row))}catch{}}
     function bucket(){
       const at=Math.floor(now()/hour)*hour;
       if(row?.at!==at){flush();row={at,session,mode:String(mode||'SEER').slice(0,64),counts:Object.fromEntries(performanceFields.map(k=>[k,0])),corrections:{}}}
       row.lastAt=now();
       if(timer===null)timer=schedule(flush,5000);
       return row;
     }
     function capture(input,score){
       if(closed||!score?.throwId)return;
       try{
         const b=bucket(),c=b.counts;
         if(seen.has(score.throwId)){c.duplicates++;return}
         seen.add(score.throwId);if(seen.size>2048)seen.delete(seen.values().next().value);
         c.captures++;
         const occupied=score.observations.some(o=>o.dx||o.dy);
         if(occupied)c.occupied++;else if(completeEmptySnapshot(score))c.empty++;
         if(score.calibrationError)c.calibrationErrors++;
         const payload=typeof input==='string'?JSON.parse(input):input,t=payload?.[1]?.time;
         if(t?.unit!=='ns')return;
         const stamp=t.rpi_capture_finished_time;
         if(Number.isFinite(stamp)&&stamp>0){if(stamp<lastCapture)c.outOfOrder++;lastCapture=Math.max(lastCapture,stamp)}
         // Measure all nonempty captures, not individual darts or camera latency.
         if(!occupied||score.calibrationError)return;
         lobbyMetrics.sample(t);
         const validTiming=n=>Number.isFinite(n)&&n>=0&&n<=3600e9;
         if(validTiming(t.rpi_to_api_duration)&&validTiming(t.api_duration)){c.pipelineN++;c.pipelineSum+=(t.rpi_to_api_duration+t.api_duration)/1e6}
         for(const [field,prefix] of [['rpi_to_api_duration','upload'],['api_duration','analysis'],['total_duration','total']]){
           const n=t[field];if(Number.isFinite(n)&&n>=0&&n<=3600e9){c[prefix+'N']++;c[prefix+'Sum']+=n/1e6}
         }
       }catch{}
     }
     function event(name,extra={}){
       if(closed)return;
       try{
         if(name==='board_status'){lobbyMetrics.status(extra.status);return}
         if(['disconnected','heartbeat_timeout','connect_error','join_refused'].includes(name))lobbyMetrics.disconnect();
         if(!['visit_confirmed','correction','visit_corrected','hand_detected','calibration-successfully','calibration-failed','board-calibration-error','calibration_error','calibration_changed','calibration_id_changed','disconnected','heartbeat_timeout','connect_error','join_refused'].includes(name))return;
         const b=bucket(),c=b.counts;
         if(name==='visit_confirmed'){
           const v=extra.confirmation,h=v?.hits;if(!Array.isArray(h))return;
           c.visits++;c.darts+=h.length;
           const assumed=new Set(v.assumedMisses||[]);c.assumed+=assumed.size;
           c.unresolved+=h.filter((_,i)=>v.proposal?.[i]==null&&!assumed.has(i+1)).length;
         }else if(name==='correction'){
           c.corrected++;const h=extra.correction?.hit;
           if(points(h)!==null)b.corrections[h]=(b.corrections[h]||0)+1;
         }else if(name==='visit_corrected')c.postEdits++;
         else if(name==='hand_detected')c.handEvents++;
         else if(['calibration-successfully','calibration_changed','calibration_id_changed'].includes(name))c.calibrationEvents++;
         else if(['calibration-failed','board-calibration-error','calibration_error'].includes(name))c.calibrationErrors++;
         else c.disconnects++;
       }catch{}
     }
     return {capture,event,flush,close(){flush();lobbyMetrics.close();closed=true}};
   }catch{return noop}
 }

 function aliaser(){const ids=new Map();const alias=v=>{if(!ids.has(v))ids.set(v,'id-'+(ids.size+1));return ids.get(v)};return {alias,clear:()=>ids.clear()}}
 function hasBoardDart(tracker){return !!tracker&&[...tracker.darts.values()].some(d=>[...d.anchors.values()].some(o=>points(o.hit)!==null))}
 // A setup snapshot must explicitly show all four valid cameras empty.
 function completeEmptySnapshot(score){
   const obs=score?.observations;
   return score?.calibrationError!==true&&Array.isArray(obs)&&new Set(obs.map(o=>o.Cam)).size===4&&obs.every(o=>Number.isInteger(o.Cam)&&o.Cam>=0&&o.Cam<=3&&o.dx===0&&o.dy===0&&o.score===0);
 }
 // The documented additional capture is an explicit empty-board confirmation.
 // Preserve the stricter four-camera check; never trust the flag alone.
 function confirmAdditionalEmpty(tracker,score){
   if(!tracker?.lastEmpty||!score?.additionalCapture||!completeEmptySnapshot(score))return false;
   tracker.emptyStreak=timing.emptyFrames;return true;
 }
 function invalidateEmpty(tracker){
   if(tracker){tracker.emptyStreak=0;tracker.lastEmpty=false;tracker.startupEmptyAt=null;}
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
       for(const [needed,url] of [[()=>typeof SeerVisit!=='undefined','./seer-visit.js?v=20261204-three-darts1'],[()=>typeof SeerTrackingV2!=='undefined','./seer-tracking-v2.js?v=20261209-close-pair1'],[()=>typeof window.io==='function','https://cdn.jsdelivr.net/npm/socket.io-client@4.8.1/dist/socket.io.min.js']]){
         if(needed())continue;
         await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=url;s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('SEER load'))};document.body.append(s)})
       }
     })().catch(e=>{loading=null;throw e});
     return loading;
   }

 let dialogLoading=null;
 async function confirmDialog(message,options={}){
   try{
     if(!window.DartArenaDialog?.confirm){
       if(!dialogLoading)dialogLoading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='./dartarena-dialog.js?v=20261025-localnew1';script.onload=resolve;script.onerror=()=>{script.remove();reject(Error('Dialog unavailable'))};document.head.append(script)}).catch(e=>{dialogLoading=null;throw e});
       await dialogLoading;
     }
     return await window.DartArenaDialog.confirm(message,{kicker:'SEER',...options});
   }catch{return false}
 }
 function createSocket(){return window.io('https://autoscoring-socket.dartsorakel.com',{autoConnect:false,forceNew:true})}
 function closeSocket(socket){if(socket){socket.removeAllListeners();socket.disconnect()}}
 function join(socket,board){socket.emit('join',{board_id:board,client_role:'app'})}
 // Socket heartbeat alone does not prove the board is delivering observations.
 function hasScoreData(score){
   return !!score?.throwId&&!score.calibrationError&&score.observations?.some(o=>Number.isInteger(o.Cam)&&o.Cam>=0&&o.Cam<=3&&Number.isFinite(o.dx)&&Number.isFinite(o.dy)&&Number.isFinite(o.score));
 }
 // board_status is a relay object; tolerate a JSON string for older clients.
 // Only retain whitelisted operational fields (no board IDs or raw diagnostics).
 function readBoardStatus(input){
   if(typeof input==='string'){try{input=JSON.parse(input)}catch{return null}}
   if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.status!=='string')return null;
   const known=['error','very_slow_event','slow_event','no_ping','idle','in_game'];
   const status=known.includes(input.status)?input.status:'unknown';
   const problems=Array.isArray(input.problems)?input.problems.filter(p=>typeof p==='string'):null;
   const calibrationFailed=problems?.some(p=>p==='calibration_failed'||p==='board_calibration_error')||typeof input.calibration_failure_message==='string'&&!!input.calibration_failure_message.trim();
   const connected=typeof input.board_connected==='boolean'?input.board_connected:null;
   const lastCalibrationAt=Number.isFinite(input.last_calibration_at)&&input.last_calibration_at>0?input.last_calibration_at:null;
   const fault=calibrationFailed?'calibration_error':connected===false||status==='no_ping'?'board_offline':status==='error'?'board_error':'';
   const ready=!fault&&['idle','in_game'].includes(status)&&connected!==false&&lastCalibrationAt!==null&&problems?.length===0;
   const slow=['slow_event','very_slow_event'].includes(status);
   return {status,connected,lastCalibrationAt,ready,slow,fault,problemCount:problems?.length??null};
 }
 // Only active non-Owner connections watch the global access mode.
 // Realtime is a wake-up signal, never an authorization decision.
 let accessWatchSequence=0;
 function watchPlayerAccess(db,account,onRevoked,{intervalMs=300000,timeoutMs=5000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
   if(account?.isOwner!==false)return ()=>{};
   let cancelled=false,timer=null,deadline=null,channel=null,inFlight=false,queued=false;
   function cancel(){
     if(cancelled)return;cancelled=true;clearTimer(timer);clearTimer(deadline);timer=deadline=null;
     const old=channel;channel=null;
     if(old)try{Promise.resolve(db.removeChannel(old)).catch(()=>{})}catch{}
   }
   function revoke(){if(cancelled)return;cancel();onRevoked()}
   function schedule(){if(!cancelled){clearTimer(timer);timer=setTimer(check,intervalMs)}}
   async function check(){
     if(cancelled)return;
     if(inFlight){queued=true;return}
     clearTimer(timer);timer=null;inFlight=true;
     deadline=setTimer(revoke,timeoutMs);
     try{
       const result=await db.rpc('seer_player_access');if(cancelled)return;
       if(result?.error||result?.data!==true){revoke();return}
     }catch{revoke();return}
     finally{clearTimer(deadline);deadline=null;inFlight=false}
     if(cancelled)return;
     if(queued){queued=false;void check()}else schedule();
   }
   schedule();
   // Confirm once after subscribing/rejoining to cover changes during the handshake.
   // Missing Realtime support or a channel error leaves the reserve check in place.
   try{
     if(typeof db.channel==='function'&&typeof db.removeChannel==='function'){
       channel=db.channel('seer-access-mode:'+ (++accessWatchSequence));
       channel.on('postgres_changes',{event:'UPDATE',schema:'seer_access_private',table:'access_control'},()=>void check());
       channel.subscribe(status=>{if(status==='SUBSCRIBED')void check()});
     }
   }catch{
     const old=channel;channel=null;
     if(old)try{Promise.resolve(db.removeChannel(old)).catch(()=>{})}catch{}
   }
   return cancel;
 }
 function connectionFault(reason,tr){
   if(reason==='access_revoked')return tr('SEER-tilgang avsluttet. Kontroller siste runde. Manuell scoring aktiv.','SEER access ended. Check the last visit. Manual scoring active.');
   if(reason==='calibration_changed')return tr('Kalibrering endret. Kontroller runden manuelt før ny tilkobling.','Calibration changed. Check the visit manually before reconnecting.');
   if(['calibration-failed','board-calibration-error','calibration_error'].includes(reason))return tr('Kalibreringsfeil. Kalibrer SEER på nytt før du kobler til.','Calibration error. Recalibrate SEER before reconnecting.');
   if(reason==='board_offline')return tr('SEER-enheten er frakoblet. Kontroller strøm og nettverk. Manuell scoring aktiv.','SEER board offline. Check power and network. Manual scoring active.');
   if(reason==='board_error')return tr('SEER melder en enhetsfeil. Kontroller enheten. Manuell scoring aktiv.','SEER reports a device error. Check the board. Manual scoring active.');
   if(reason==='join_refused')return tr('SEER avviste tilkoblingen. Kontroller tilgang og Board ID.','SEER refused the connection. Check access and Board ID.');
   if(reason==='heartbeat_timeout')return tr('SEER svarer ikke. Manuell scoring aktiv.','SEER not responding. Manual scoring active.');
   if(reason==='disconnected'||reason==='connect_error')return tr('SEER frakoblet. Manuell scoring aktiv.','SEER disconnected. Manual scoring active.');
   return '';
 }
 function renderConnectionStatus(el,tr,{connected,connecting,hasData,ready,fault,health=null}){
   const state=fault?'error':connecting?'connecting':!connected?'manual':health?.slow?'slow':!(hasData||health?.ready)?'waiting_data':ready?'ready':'waiting_board';
   const labels={error:tr('Feil · Manuell','Error · Manual'),connecting:tr('Kobler til …','Connecting …'),manual:tr('Manuell','Manual'),slow:tr('Tilkoblet · Treg','Connected · Slow'),waiting_data:tr('Venter på kastdata','Waiting for board data'),ready:tr('Tilkoblet · Klar','Connected · Ready'),waiting_board:tr('Tilkoblet · Venter','Connected · Waiting')};
   el.dataset.seerState=state;el.textContent=(connected||fault?'● ':'')+labels[state];el.style.color=({error:'#ff8c9a',connecting:'#ffc67d',waiting_data:'#ffc67d',waiting_board:'#ffc67d',slow:'#ffc67d',ready:'#70e3aa',manual:''})[state];
 }
 function buildCompactPanel(panel,tr){
   panel.classList.add('seer-panel');
   const $=id=>panel.querySelector('#'+id);
   panel.innerHTML='<details id="saDetails" class="seer-compact"><summary class="seer-compact-summary"><strong>SEER</strong><span id="saConnection" role="status"></span><span id="saCompactHits" class="seer-compact-hits"></span><strong id="saTotal"></strong><span class="seer-compact-arrow" aria-hidden="true"></span></summary><div class="seer-compact-content"><div id="saDarts" class="seer-compact-darts"></div><div class="seer-compact-actions"><button class="outline" type="button" id="saEnd" hidden></button><button class="outline" type="button" id="saManual"></button><button class="outline" type="button" id="saEdit" hidden></button><button class="primary" type="button" id="saSaveEdit" hidden></button><button class="outline" type="button" id="saCancelEdit" hidden></button><button class="outline" type="button" id="saLog"></button><button class="outline" type="button" id="saResume" hidden></button></div></div></details><div id="saLiveDarts" class="seer-live-darts" hidden><div id="saLiveTiles" class="seer-live-tiles"></div><strong id="saLiveTotal" class="seer-live-total"></strong></div><dialog id="saPicker" class="seer-hit-picker" aria-labelledby="saPickerTitle"><div class="seer-picker-head"><div><span class="seer-picker-kicker">SEER · DARTARENA</span><h2 id="saPickerTitle"></h2></div><button id="saPickerClose" type="button" class="outline" aria-label="Close">×</button></div><div id="saPickerChoices"></div></dialog><div id="saFooter" class="seer-compact-footer"><span id="saStatus" aria-live="polite"></span><div class="seer-compact-actions"><button class="outline" type="button" id="saZero" hidden></button><button class="outline" type="button" id="saRearm" aria-describedby="saStatus" hidden></button></div></div>';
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
 function mountVisitPanel({element,db,account,context,commit,layout,resolveResult,logFormat,logPrefix,showTotal=()=>true,renderPreview,postCommitGuardMs=0}){
   const Core=window.DartArenaSeerCore;
   let performance=null,captureGuard=Core.createCaptureGuard(),captureOrder=null,calibrationBoundary=false,calibrationReview=false;
   const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
   const $=Core.buildCompactPanel(element,tr);
   element.setAttribute('data-no-i18n','');
   const dialog=$('saPicker');
   // Same compact SEER component; the caller owns game rules and turn binding.
   $('saDarts').hidden=true;
   for(let i=0;i<3;i++)$('saTile'+i).onclick=()=>openPicker(i);
   let owner=true,socket=null,connecting=false,connected=false,timer=null,visit=null,phase='guard',bound=null,overrides=[null,null,null],records=[],aliases=Core.aliaser(),boardIndex=0,board=null,authEpoch=0,committing=false,notice='',picker=null,pending=null,occupied=false,sawMiss=false,sawOther=false,lastCompleteEmpty=false,lastPing=0,autoAttempted=false,recoveryHint='',verifiedRecovery=null,firstStartPending=false,startupAllowed=false,confirmationPending=false,holdUntil=0,commitDirty=false,hasData=false,fault='',health=null,collecting=false;
   let cancelAccessWatch=()=>{};
   // Reconnect only a clean visit boundary. Never arm recovered scoring
   // until the player explicitly verifies an empty physical board.
   let retryTimer=null,retryLimit=null,retryUntil=0,retryAttempt=0,resumeRequired=false,recoverySeen=null;
   function clearRetryTimer(){if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null}}
   function clearRetryWindow(){clearRetryTimer();if(retryLimit!==null)clearTimeout(retryLimit);retryLimit=null;retryUntil=0;retryAttempt=0}
   function cancelRecovery(){clearRetryWindow();resumeRequired=false;recoverySeen=null}
   function recoverTransport(reason){
     if(!owner)return;
     const atRisk=committing||confirmationPending||!!picker||phase==='resolve'||occupied||collecting||tracked().some(Boolean)||overrides.some(h=>h!==null)||sawMiss||!!captureOrder?.hasPending();
     if(atRisk){
       record('reconnect_requires_manual_review',{reason,proposal:proposal(),tracked:tracked()});
       stop(reason);
       notice=tr('SEER frakoblet under runden. Kontroller kastloggen og registrer manuelt ved behov.','SEER disconnected during the visit. Check the visit log and score manually if needed.');
       sync();return;
     }
     if(!retryUntil){
       retryUntil=Date.now()+120000;retryAttempt=0;
       retryLimit=setTimeout(()=>{
         stop('recovery_timeout');
         notice=tr('SEER kunne ikke gjenoppkobles. Manuell scoring aktiv.','SEER could not reconnect. Manual scoring active.');sync();
       },120000);
     }
     resumeRequired=true;
     if(visit)recoverySeen=new Set([...(recoverySeen||[]),...visit.seen]);
     const delay=Math.min(1000*2**Math.min(retryAttempt++,3),8000);
     if(Date.now()+delay>=retryUntil){stop('recovery_timeout');notice=tr('SEER kunne ikke gjenoppkobles. Manuell scoring aktiv.','SEER could not reconnect. Manual scoring active.');sync();return}
     clearRetryTimer();
     record('reconnect_scheduled',{reason,delay});
     stop(reason,true);
     retryTimer=setTimeout(()=>{retryTimer=null;if(owner&&resumeRequired&&Date.now()<retryUntil)void connect()},delay);
   }
   const recovery=Core.createSingleDartRecovery(),diagnostic=Core.createRemovalDiagnostic(),hitDiagnostic=Core.createHitEvidenceDiagnostic();
   const proposal=()=>visit?[1,2,3].map(n=>Core.select(visit.darts.get(n),SeerVisit)):[null,null,null];
   const tracked=()=>[1,2,3].map(n=>!!visit?.darts.has(n));
   const hits=()=>Core.mergeVerifiedRecovery(proposal().map((h,i)=>overrides[i]??h),verifiedRecovery);
   const active=()=>{const c=context();return owner&&connected&&['capture','resolve'].includes(phase)&&!!c&&c.state===bound&&!committing};
   function record(event,extra={}){
     performance?.event(event,extra);
     const c=context();records.push({seq:records.length+1,at:new Date().toISOString(),event,source:'live',board,stage:c?.stage??null,player:c?.player??null,...extra});$('saLog').disabled=!records.length;
   }
   function clearPending(){if(pending!==null){clearTimeout(pending);pending=null}}
   function closePicker(){picker=null;if(dialog.open)dialog.close()}
   function openPicker(i){
     if(!active()||confirmationPending)return;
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
     captureOrder?.clear();
     holdUntil=0;collecting=false;calibrationBoundary=false;calibrationReview=false;
     closePicker();clearPending();removalWatch.cancel();recovery.reset();diagnostic.reset();hitDiagnostic.reset();recoveryHint='';verifiedRecovery=null;phase='guard';bound=null;overrides=[null,null,null];occupied=false;startupAllowed=false;sawMiss=false;sawOther=false;notice=reason;
     if(visit){visit.remove();visit.emptyStreak=0;visit.lastEmpty=false;visit.startupEmptyAt=null;if(verified){visit.awaitEmpty=false;visit.rearmAfter=0;visit.manualAfter=0}}
     lastCompleteEmpty=false;
   }
   const removalEvidence=()=>Core.hasRemovalEvidence(visit,lastCompleteEmpty,calibrationBoundary?[]:proposal(),tracked(),calibrationBoundary?[]:overrides);
   function finishRemoval(){
     if(!active()||phase!=='capture'||!removalEvidence())return;
     phase='resolve';visit.confirm();record('visit_end_detected',{proposal:proposal(),tracked:tracked(),reason:'empty_board'});sync();
   }
   const removalWatch=Core.createRemovalWatch({eligible:()=>!confirmationPending&&active()&&phase==='capture'&&occupied&&removalEvidence(),identity:()=>bound,finish:finishRemoval});
   function apply(c,result,reason){
     if(!active()||picker||context()?.state!==c.state||!result)return;
     clearPending();
     const auto=proposal(),used=result.hits,verified=lastCompleteEmpty&&(removalEvidence()||(reason==='manual_end'&&visit.lastEmpty));
     const epoch=authEpoch,tracker=visit,corrections=overrides.slice(),throwId=visit.lastId;
     committing=true;commitDirty=false;
     function finish(accepted){
       try{
         // An asynchronous acknowledgement belongs to the original connection only.
         if(authEpoch!==epoch||visit!==tracker)return;
         if(!accepted)throw Error('Turn changed or score unconfirmed');
         for(let i=0;i<used.length;i++)if(corrections[i]!==null&&used[i]!==auto[i])record('correction',{stage:c.stage,player:c.player,correction:{dart:i+1,hit:used[i],throwId}});
         if(result.ignoredTrailing?.length)record('unused_darts_ignored',{stage:c.stage,player:c.player,slots:result.ignoredTrailing,used:used.length});
         record('visit_confirmed',{stage:c.stage,player:c.player,confirmation:{hits:used,total:used.reduce((n,h)=>n+Core.points(h),0),credited:result.p.score,proposal:auto,assumedMisses:result.assumed||[],endReason:reason}});
         const clear=verified&&!commitDirty;
         if(clear)record('darts_removed',{reason});
         guard('',clear);
         if(clear&&postCommitGuardMs>0){
           holdUntil=Date.now()+postCommitGuardMs;
           record('post_commit_guard',{durationMs:postCommitGuardMs});
         }
       }catch(e){
         guard(tr('SEER stoppet. Kontroller runden.','SEER stopped. Check the visit.'));
         stop('commit_error');
         notice=tr('SEER stoppet. Kontroller runden før du fortsetter.','SEER stopped. Check the visit before continuing.');
       }finally{committing=false;sync()}
     }
     try{
       const accepted=commit(c.state,used);
       // Local hosts remain synchronous; online hosts wait for the same
       // guarded scoring controller's explicit acknowledgement.
       if(accepted&&typeof accepted.then==='function'){
         sync();
         Promise.resolve(accepted).then(finish,()=>finish(false));
       }else finish(accepted);
     }catch(e){finish(false)}
   }
   function resultFor(c){
     if(!c||!active())return null;
     return resolveResult(c,hits(),tracked(),sawMiss&&!sawOther);
   }
   function cleanCapture(){return phase==='capture'&&visit?.awaitEmpty===false&&!occupied&&!collecting&&!picker&&!confirmationPending&&!calibrationBoundary&&!calibrationReview&&!sawMiss&&!sawOther&&pending===null&&!tracked().some(Boolean)&&!overrides.some(h=>h!==null)&&!captureOrder?.hasPending()}
   function sync(){
     if(!owner)return;
     const c=context(),now=Date.now();
     if(!committing&&!autoAttempted&&c&&account?.defaultEnabled&&account.board){autoAttempted=true;void connect()}
     if(!committing&&['capture','resolve'].includes(phase)&&(!c||c.state!==bound)){
       const preserve=cleanCapture();
       record('turn_changed',{emptyBoundaryPreserved:preserve});
       guard(preserve?'':tr('Turen er endret. Tøm skiven.','Turn changed. Clear the board.'),preserve);
     }
     if(connected&&now-lastPing>Core.timing.heartbeatTimeoutMs){recoverTransport('heartbeat_timeout');return}
     if(!committing&&!resumeRequired&&connected&&phase==='guard'&&c&&now>=holdUntil&&(!visit.awaitEmpty||visit.ready(now)||Core.tryStartupRearm(visit,startupAllowed,now))){phase='capture';holdUntil=0;bound=c.state;notice='';firstStartPending=false;startupAllowed=false}
     const capture=active(),h=hits(),result=resultFor(c);
     layout?.(committing||!resumeRequired&&(connected||connecting),!resumeRequired&&!!socket);
     // Optional display-only hook; never changes tracking, removal or scoring.
     renderPreview?.(capture?{context:c,hits:h.slice(),tracked:tracked()}:null);
     Core.renderConnectionStatus($('saConnection'),tr,{connected,connecting,hasData,ready:capture&&!calibrationReview,fault,health});
     const label=(v,i)=>v==='MISS'?tr('BOM','MISS'):v==='D25'?'BULL':v==='S25'?'25':v||(tracked()[i]?'?':'–');
     $('saLiveDarts').hidden=!capture;
     $('saCompactHits').textContent=h.map(label).join(' · ');
     const total=h.reduce((n,v)=>n+(Core.points(v)||0),0);
     $('saTotal').hidden=!showTotal(c);$('saLiveTotal').hidden=!showTotal(c);
     $('saTotal').textContent=h.some(Boolean)?total+' P':'–';
     $('saLiveTotal').textContent=h.some(Boolean)?total+' P':'';
     for(let i=0;i<3;i++){
       const b=$('saTile'+i);$('saTileHit'+i).textContent=label(h[i],i);
       b.disabled=!capture;b.dataset.uncertain=String(tracked()[i]&&!h[i]);b.dataset.corrected=String(overrides[i]!==null);
       b.setAttribute('aria-label',tr('Korriger pil ','Correct dart ')+(i+1)+': '+label(h[i],i));
     }
     const canRearm=!!(!committing&&connected&&phase==='guard'&&c&&visit?.canManualRearm(now)),initialStart=canRearm&&firstStartPending;
     $('saFooter').classList.toggle('seer-initial-start',initialStart);
     $('saRearm').hidden=!canRearm;$('saRearm').disabled=!canRearm||confirmationPending;
     $('saRearm').textContent=initialStart?'Start!':tr('Skiven er tom – fortsett','Board empty – continue');
     $('saStatus').textContent=initialStart?tr('Sørg for at skiven er tom før du starter.','Make sure the board is empty before starting.'):
       notice||(committing?tr('Lagrer score …','Saving score …'):connecting?tr('Kobler til …','Connecting …'):!connected?tr('Manuell scoring aktiv.','Manual scoring active.'):!(hasData||health?.ready)?tr('Venter på kastdata fra SEER. Første kast kan registreres etter Start.','Waiting for SEER board data. First throw can be captured after Start.'):!c?tr('Venter på spillerens tur.','Waiting for human turn.'):phase==='guard'?tr('Venter på stabil tom skive.','Waiting for stable empty board.'):phase==='resolve'?tr('Kontroller uavklarte piler.','Check unresolved darts.'):collecting?tr('Piluttak – venter på tom skive.','Collecting darts – waiting for empty board.'):occupied?tr('Ta ut pilene for å registrere runden.','Remove darts to register the visit.'):tr('Klar for kast.','Ready for throws.'));
     if(initialStart&&!(hasData||health?.ready))$('saStatus').textContent=tr('Bekreft tom skive med Start. Venter fortsatt på kastdata.','Confirm empty board with Start. Still waiting for board data.');
     if(resumeRequired)$('saStatus').textContent=connected?tr('SEER tilbake – kontroller siste runde, tøm skiven og trykk Start!','SEER restored – check the last visit, clear the board and press Start!'):(fault?fault+' · ':'')+tr('Prøver å gjenoppkoble SEER. Manuell scoring aktiv.','Retrying SEER connection. Manual scoring active.');
     if(connected&&recoveryHint)$('saStatus').textContent+=' · '+recoveryHint;
     $('saResume').hidden=!!socket||connecting||committing||!account?.board;
     $('saManual').hidden=!socket&&!connecting&&!resumeRequired;
     $('saEnd').hidden=!capture;
     $('saEnd').disabled=confirmationPending||!capture||!!picker||phase==='resolve'&&!result||(calibrationReview&&(phase!=='resolve'||!removalEvidence()));
     $('saEnd').textContent=phase==='resolve'?tr('Bekreft runden','Confirm visit'):tr('Avslutt runden','End visit');
     $('saZero').hidden=!(capture&&!occupied&&!h.some(Boolean));$('saZero').disabled=confirmationPending;
     $('saLog').disabled=!records.length;
     removalWatch.sync();
     if(!calibrationReview&&!confirmationPending&&phase==='resolve'&&result&&!picker&&capture&&removalEvidence()){
       if(pending===null)pending=setTimeout(()=>{pending=null;const live=context();if(!calibrationReview&&live?.state===c.state&&phase==='resolve'&&lastCompleteEmpty&&removalEvidence()&&!picker&&!confirmationPending)apply(live,resultFor(live),'empty_board')},Core.timing.commitQuietMs);
     }else clearPending();
   }
   function stop(reason='manual_disconnect',keepRecovery=false){
     if(!keepRecovery)cancelRecovery();
     cancelAccessWatch();cancelAccessWatch=()=>{};
     captureOrder?.clear();captureOrder=null;
     if(socket||connecting)record(reason);
     performance?.close();performance=null;
     authEpoch++;const previous=socket;socket=null;connecting=false;connected=false;Core.closeSocket(previous);
     if(timer!==null){clearInterval(timer);timer=null}
     fault=Core.connectionFault(reason,tr);hasData=false;health=null;
     guard(fault);visit=null;firstStartPending=false;
     if(fault){$('saDetails').open=true;}
     layout?.(committing,false);sync();
   }
   async function connect(){
     if(!owner||socket||connecting||committing||!account?.board)return;
     clearRetryTimer();autoAttempted=true;const ticket=++authEpoch;connecting=true;notice='';fault='';hasData=false;health=null;sync();
     try{
       const A=window.DartArenaSeerAccount;const fresh=await (A.loadPlayer||A.load)();if(ticket!==authEpoch||!owner)return;
       if(!fresh?.board||fresh.userId!==account.userId)throw Error('Owner');
       await Core.loadDependencies();if(ticket!==authEpoch||!owner)return;
       performance=Core.createPerformance(fresh.userId,logPrefix||'shared');
       if(!resumeRequired)captureGuard=Core.createCaptureGuard();visit=Core.createTracker(SeerTrackingV2,{stablePlurality:true});if(resumeRequired&&recoverySeen)for(const id of recoverySeen)visit.seen.add(id);guard();board='board-'+(++boardIndex);record('connect_attempt');
       const s=Core.createSocket();socket=s;connecting=false;
       cancelAccessWatch=Core.watchPlayerAccess(db,fresh,()=>{if(socket===s)stop('access_revoked')});
       s.on('connect',()=>{if(socket!==s||!owner)return;connected=true;hasData=false;health=null;lastPing=Date.now();guard();firstStartPending=true;startupAllowed=!!context();record('connected');Core.join(s,fresh.board);sync()});
       s.on('disconnect',()=>{if(socket===s)recoverTransport('disconnected')});
       s.on('connect_error',()=>{if(socket===s)recoverTransport('connect_error')});
       s.on('ping',()=>{if(socket===s){lastPing=Date.now();record('ping');sync()}});
       s.on('board_status',input=>{
         if(socket!==s||!connected)return;
         const status=Core.readBoardStatus(input);if(!status)return;
         health=status;record('board_status',status);
         if(status.fault){if(status.fault==='board_offline')recoverTransport(status.fault);else stop(status.fault);return}
         if(resumeRequired&&status.ready)clearRetryWindow();
         sync();
       });
       s.on('join_refused',()=>{if(socket===s)stop('join_refused')});
       s.on('calibration-successfully',()=>{if(socket===s){record('calibration-successfully');sync()}});
       for(const name of ['calibration-failed','board-calibration-error'])s.on(name,()=>{if(socket===s)stop(name)});
       const order=Core.createCaptureOrder({scope:()=>socket===s&&active()&&phase==='capture'&&!picker&&!confirmationPending&&!calibrationBoundary&&!overrides.some(h=>h!==null)?bound:null,onReorder:count=>record('capture_reordered',{count}),onDrop:time=>{if(socket===s)record('capture_ignored',{reason:'visit_boundary',time})}});captureOrder=order;
       s.on('hand_detected',input=>{
         if(socket!==s||!owner||!connected)return;
         const time=Core.handTiming(input);order.push(time,()=>{
         if(socket!==s||!owner||!connected)return;
         const rejected=captureGuard.accept(time);if(rejected){record('capture_ignored',{reason:rejected,type:'hand_detected',time});return}
         if(committing){commitDirty=true;return}
         if(!active()||!(occupied||tracked().some(Boolean)||overrides.some(Boolean)))return;
         const wasCollecting=collecting,hadEmpty=lastCompleteEmpty||visit.lastEmpty||phase==='resolve';
         collecting=true;visit.confirm();
         // Every hand signal invalidates earlier empty evidence, even if we
         // were already collecting. Keep the dart tracks and manual edits.
         Core.invalidateEmpty(visit);lastCompleteEmpty=false;
         clearPending();removalWatch.cancel();
         if(phase==='resolve')phase='capture';
         if(!wasCollecting||hadEmpty)record('hand_detected',{phase,proposal:proposal(),emptyReset:hadEmpty,time});
         sync();
         });
       });
       s.on('score',input=>{
         if(socket!==s||!owner||!connected)return;lastPing=Date.now();
         const score=Core.cleanScore(input,aliases.alias);performance?.capture(input,score);if(!score?.throwId||visit.seen.has(score.throwId))return;
         const barrier=Core.completeEmptySnapshot(score)||score.calibrationError||!score.calibrationId||visit.calibrationId!==score.calibrationId;
         order.push(score.time,()=>{
         if(socket!==s||!owner||!connected||visit.seen.has(score.throwId))return;
         const rejected=captureGuard.accept(score.time);if(rejected){record('capture_ignored',{reason:rejected,type:'score',score});return}
         if(Core.emptyCameraCount(score)===3&&!Core.completeEmptySnapshot(score))record('three_camera_empty_shadow',{throwId:score.throwId,additionalCapture:score.additionalCapture,phase});
         sync();if(socket!==s)return;
         if(score.calibrationError){record('score',{score,proposal:proposal(),phase});stop('calibration_error');return}
         if(!hasData&&Core.hasScoreData(score)){hasData=true;record('board_data_received',{calibrationId:score.calibrationId});}
         const empty=Core.completeEmptySnapshot(score);
         if(resumeRequired){visit.seen.add(score.throwId);if(Core.hasScoreData(score))clearRetryWindow();record('recovery_score_ignored',{score});sync();return}
         if(committing){
           // Frames received while a write is in flight must not create
           // another visit or replay after the acknowledgement.
           visit.seen.add(score.throwId);if(!empty)commitDirty=true;
           record('score',{score,proposal:proposal(),phase:'commit_pending'});return;
         }
         const changed=visit.calibrationId!=null&&score.calibrationId!=null&&visit.calibrationId!==score.calibrationId;
         const activeVisit=['capture','resolve'].includes(phase)&&(occupied||tracked().some(Boolean)||overrides.some(Boolean));
         if(changed){
           record('calibration_id_changed',{previous:visit.calibrationId,next:score.calibrationId,phase,occupied});
           recovery.reset();diagnostic.reset();hitDiagnostic.reset();verifiedRecovery=null;recoveryHint='';
           if(activeVisit){
             calibrationBoundary=true;collecting=true;visit.confirm();Core.invalidateEmpty(visit);lastCompleteEmpty=false;
             clearPending();removalWatch.cancel();phase='capture';
           }
         }
         if(score.calibrationId!=null)visit.calibrationId=score.calibrationId;
         if(calibrationBoundary&&activeVisit&&!empty){
           if(!calibrationReview){record('calibration_review_required',{score,proposal:proposal()});$('saDetails').open=true;}
           calibrationReview=true;notice=tr('SEER rekalibrert. Kontroller treffene og bekreft runden etter at pilene er tatt ut.','SEER recalibrated. Check the hits and confirm the visit after removing the darts.');
         }
         // Hand occlusion and removal can resemble a new dart. Freeze tracks
         // until genuine empty evidence arrives; do not feed partial frames to
         // scoring, recovery or the next turn.
         if(collecting&&!empty){
           if(!calibrationBoundary&&!picker){const rescued=Core.recoverUnresolvedDuringRemoval(visit,score,overrides);if(rescued){record('recovery_applied',rescued);recoveryHint=tr('Gjenregistrert pil ','Recovered dart ')+rescued.dart+' = '+rescued.hit}}
           visit.seen.add(score.throwId);Core.invalidateEmpty(visit);lastCompleteEmpty=false;
           clearPending();removalWatch.cancel();
           if(phase==='resolve'){phase='capture';visit.confirm()}
           record('collecting_score_ignored',{score,phase});sync();return;
         }
         // During the optional post-commit hold, a residual nonempty frame
         // invalidates the verified handoff. Reuse the tracker's existing
         // empty-board guard, which requires fresh empty evidence and quiet.
         if(phase==='guard'&&holdUntil>0&&!empty){
           holdUntil=0;visit.remove();visit.emptyStreak=0;visit.lastEmpty=false;visit.startupEmptyAt=null;
           record('post_commit_guard_observation',{reason:'nonempty_after_verified_removal',throwId:score.throwId});
         }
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
         if(Core.confirmAdditionalEmpty(visit,score))record('additional_empty_confirmed',{throwId:score.throwId});
         if(phase==='capture'&&!collecting){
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
         },barrier);
       });
       timer=setInterval(sync,Core.timing.pollMs);s.connect();sync();
     }catch{if(ticket===authEpoch){stop('connect_error');notice=tr('Kunne ikke koble til SEER.','Could not connect to SEER.');sync()}}
   }
   $('saResume').onclick=connect;$('saManual').onclick=()=>{autoAttempted=true;stop()};
   // The existing DartArena dialog is asynchronous. Recheck the session and
   // visit after the answer: a stale confirmation must never score another turn.
   async function confirmAction(message,title,valid,action){
     if(confirmationPending)return;
     confirmationPending=true;clearPending();sync();
     try{
       const ok=await Core.confirmDialog(message,{title,confirmText:tr('Bekreft','Confirm'),cancelText:tr('Avbryt','Cancel')});
       if(ok&&valid())action();
     }finally{confirmationPending=false;sync()}
   }
   $('saRearm').onclick=()=>{
     if(!connected||phase!=='guard'||!context()||!visit?.canManualRearm()||confirmationPending)return;
     const initial=firstStartPending,expected=context().state,tracker=visit,epoch=authEpoch;
     const valid=()=>connected&&authEpoch===epoch&&visit===tracker&&phase==='guard'&&context()?.state===expected&&visit.canManualRearm();
     const action=()=>{if(visit.manualRearm()){const recovered=resumeRequired;cancelRecovery();visit.closed=false;startupAllowed=false;record('manual_rearm',{reason:recovered?'recovery_start':initial?'start_button':'board_clear_button'});sync()}};
     if(initial){action();return}
     void confirmAction(tr('Er skiven helt tom?','Is the board completely empty?'),tr('Bekreft tom skive','Confirm empty board'),valid,action);
   };
   $('saEnd').onclick=()=>{
     if(!active()||picker||confirmationPending||(calibrationReview&&(phase!=='resolve'||!removalEvidence())))return;
     const expected=bound,tracker=visit,epoch=authEpoch,signature=JSON.stringify([hits(),tracked()]);
     void confirmAction(tr('Er alle piler tatt ut? Manglende, ikke observerte piler regnes som bom.','Are all darts removed? Missing, unobserved darts count as misses.'),tr('Avslutte runden?','End visit?'),
       ()=>active()&&!picker&&bound===expected&&visit===tracker&&authEpoch===epoch&&(!calibrationReview||(phase==='resolve'&&removalEvidence()))&&signature===JSON.stringify([hits(),tracked()]),
       ()=>apply(context(),resultFor(context()),'manual_end'));
   };
   $('saZero').onclick=()=>{
     if(!active()||occupied||hits().some(Boolean)||confirmationPending)return;
     const expected=bound,tracker=visit,epoch=authEpoch;
     void confirmAction(tr('Registrere tre bom?','Record three misses?'),tr('Bekreft bom','Confirm misses'),
       ()=>active()&&!occupied&&!hits().some(Boolean)&&bound===expected&&visit===tracker&&authEpoch===epoch,
       ()=>{overrides=['MISS','MISS','MISS'];apply(context(),resultFor(context()),'manual_end')});
   };
   $('saLog').onclick=()=>{
     if(!owner||!records.length)return;
     const blob=new Blob([JSON.stringify({format:logFormat,algorithm:'tracking-v2.9.2-visit-finalization',recoveryDiagnostic:'v2.10-removal-shadow',hitDiagnostic:'v2.11-evidence-shadow',events:records},null,2)],{type:'application/json'});
     const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=logPrefix+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   };
   element.addEventListener('keydown',e=>e.stopPropagation());
   db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'||event==='SIGNED_IN'&&session?.user?.id!==account.userId){owner=false;stop('access_revoked');records=[];aliases.clear();element.hidden=true}});
   window.addEventListener('pagehide',()=>{autoAttempted=true;stop('page_left')});
   element.hidden=false;sync();return {sync,stop,canEditPrevious:()=>connected&&!committing&&!resumeRequired&&cleanCapture(),reset(){stop('match_reset');autoAttempted=false;sync()}};
 }

 // Bounded local-only trace; retain first and last decisions.
 function createDebugTrace(){
   const first=[],last=[];let count=0,truncated=0;
   return {log(...args){try{
     let line=args.map(value=>typeof value==='string'?value:JSON.stringify(value)??String(value)).join(' ');
     if(line.length>240){line=line.slice(0,239)+'…';truncated++}
     count++;if(first.length<8)first.push(line);else{if(last.length>=24)last.shift();last.push(line)}
   }catch{truncated++}},finish(){return {lines:[...first,...last],omitted:Math.max(0,count-first.length-last.length),truncated}}};
 }
 const scoreV2Version='20261220-v2diag1';
 // Optional, bounded diagnostics. Inspect the original packet independently of
 // the scoring model. Unknown fields contribute names/types only, never values.
 const diagnosticFields={
   scoreV2:'schema_version scoring_version revision status reason synced darts_detected total_score finished_on_double trigger time darts dart_estimation',
   board_status:'status game_active board_connected last_ping_at last_throw_at last_calibration_at app_count rpi_code_version firmware_version',
   trigger:'throw_id calibration_id rpi_code_version time dart_estimation',
   time:'unit rpi_capture_finished_time rpi_capture_start_time rpi_change_time api_start_time api_end_time relay_emitted_time',
   dart_estimation:'status version grouping max_gap_mm axis_ratio detections used_detections total_score darts',
   dart:'number segment score base_score multiplier throw_id captured_at x_mm y_mm wire_distance_mm zone label ambiguous method axis_count cameras position',
   position:'x_mm y_mm wire_distance_mm ambiguous'
 };
 for(const field in diagnosticFields)diagnosticFields[field]=new Set(diagnosticFields[field].split(' '));
 function scoreV2Diagnostics(name,input,board,receivedAt){
   try{
     const raw=typeof input==='string'?JSON.parse(input):input;
     if(!raw||typeof raw!=='object'||Array.isArray(raw)||!['scoreV2','board_status'].includes(name))return {};
     if(raw.board_id!=null&&raw.board_id!==board)return {};
     const extraFields={},meta={receivedAt};
     let count=0;
     function select(obj,kind,path,depth){
       const out={};
       if(!obj||typeof obj!=='object'||Array.isArray(obj)||depth>5)return out;
       let keys=0;
       for(const k in obj){
         if(!Object.hasOwn(obj,k))continue;
         if(++keys>64||++count>220){meta.truncated=true;break}
         if(!/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(k)||/secret|token|passw|cookie|auth|signature|api_?key|credential|email|session|bearer|constructor|prototype/i.test(k))continue;
         if(k==='board_id'||k==='turn_id')continue;
         const v=obj[k],key=path+k;
         const duration=kind==='time'&&k.endsWith('_duration');
         if(!diagnosticFields[kind].has(k)&&!duration){
           extraFields[key]=v===null?'null':Array.isArray(v)?'array':typeof v;
           continue;
         }
         if(k==='darts'&&Array.isArray(v)){
           out[k]=v.slice(0,3).map(d=>select(d,'dart',key+'[].',depth+1));
           if(v.length>3)meta.truncated=true;
         }else if(k==='cameras'&&Array.isArray(v)){
           out[k]=v.slice(0,4).filter(n=>Number.isInteger(n)&&n>=0&&n<=3);
         }else if(['trigger','time','dart_estimation','position'].includes(k)&&v&&typeof v==='object'){
           out[k]=select(v,k,key+'.',depth+1);
         }else if(k==='throw_id'||k==='calibration_id'){
           if(typeof v==='string'&&v.startsWith(board+'_')&&v.length<=192)out[k]=v;
         }else if(v===null||typeof v==='boolean'||Number.isFinite(v)){
           out[k]=v;
         }else if(typeof v==='string'&&/^[a-zA-Z0-9_. +:-]{1,64}$/.test(v)){
           out[k]=v; // Preserve nanosecond timestamps verbatim.
         }
       }
       return out;
     }
     meta.fields=select(raw,name,'',0);
     if(Object.keys(extraFields).length)meta.extraFields=extraFields;
     return {diagnostics:meta};
   }catch{return {}}
 }

 function scoreV2Export(mode,events,partial=false){
   return {format:'dartarena-seer-scorev2-pilot-v1',engine:'ScoreV2',mode,
     dartArenaVersion:events[0]?.dartArenaVersion||scoreV2Version,...(partial?{partial:true}:{}),events};
 }
 // Local-only diagnostic history. Store each event once, never rewrite the full visit log.
 function createLogArchive(storage,userId,now=Date.now){
   if(!storage||typeof userId!=='string'||!userId)throw Error('Owner storage required');
   const prefix='da-seer-log-v1:'+encodeURIComponent(userId)+':',ttl=7*86400000,budget=1000000;
   const sessionPattern=/^(\d{13})-([a-z0-9-]{1,64})-([a-z0-9]{8,64})$/;
   function entries(){
     const keys=[];for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith(prefix))keys.push(k)}
     return keys.flatMap(key=>{
       const tail=key.slice(prefix.length),at=tail.lastIndexOf(':'),id=tail.slice(0,at),seq=Number(tail.slice(at+1)),m=sessionPattern.exec(id);
       if(!m||!Number.isSafeInteger(seq)||seq<1)return [];
       const value=storage.getItem(key);return value===null?[]:[{key,id,seq,started:Number(m[1]),mode:m[2],value}];
     }).sort((a,b)=>a.started-b.started||a.id.localeCompare(b.id)||a.seq-b.seq);
   }
   function prune(limit=budget){
     const all=entries(),cut=now()-ttl;let size=0;const live=[];
     for(const e of all){if(e.started<cut)storage.removeItem(e.key);else{live.push(e);size+=e.key.length+e.value.length}}
     for(const e of live){if(size<=limit)break;storage.removeItem(e.key);size-=e.key.length+e.value.length}
   }
   function newSession(mode,nonce){
     const id=String(now())+'-'+mode+'-'+nonce;
     if(!sessionPattern.test(id))throw Error('Invalid log session');prune();return id;
   }
   function append(id,seq,event){
     if(!sessionPattern.test(id)||!Number.isSafeInteger(seq)||seq<1)return false;
     try{
       const key=prefix+id+':'+seq,value=JSON.stringify(event);if(typeof value!=='string'||value.length>64000)return false;
       try{storage.setItem(key,value)}catch{prune(Math.floor(budget/2));storage.setItem(key,value)}
       if(seq===1||seq%16===0)prune();return true;
     }catch{return false}
   }
   function list(){
     prune();const sessions=new Map();
     for(const e of entries()){let s=sessions.get(e.id);if(!s){s={id:e.id,mode:e.mode,started:e.started,count:0,last:0,partial:false};sessions.set(e.id,s)}
       if(e.seq!==s.last+1)s.partial=true;s.last=e.seq;s.count++}
     return [...sessions.values()].reverse();
   }
   function read(id){
     prune();const all=entries().filter(e=>e.id===id);if(!all.length)return null;
     let previous=0,partial=false;const events=[];
     for(const e of all){if(e.seq!==previous+1)partial=true;previous=e.seq;try{events.push(JSON.parse(e.value))}catch{partial=true}}
     if(all[0].mode.startsWith('scorev2-'))return scoreV2Export(all[0].mode,events,partial);
     return {format:'dartarena-seer-helper-'+all[0].mode+'-native-v1',vendorVersion:'0.1.3',vendorCommit:'4256da00aa0bafa38241a83f5cb6935450c7e533',...(partial?{partial:true}:{}),events};
   }
   function remove(id){for(const e of entries())if(e.id===id)storage.removeItem(e.key)}
   return Object.freeze({newSession,append,list,read,remove,prune});
 }


 // New sessions use IndexedDB; the previous localStorage archive stays readable.
 // No score packet waits for disk I/O, and no fixed 1 MB rolling eviction.
 function createPersistentLogArchive(storage,userId,indexedDB,{now=Date.now,onFailure=()=>{}}={}){
   const legacy=createLogArchive(storage,userId,now);
   if(!indexedDB)return legacy;
   const pattern=/^(\d{13})-([a-z0-9-]{1,64})-([a-z0-9]{8,64})$/,ttl=7*86400000;
   const failureKey=id=>'da-seer-log-incomplete:'+encodeURIComponent(userId)+':'+id;
   const incomplete=id=>{try{return storage.getItem(failureKey(id))==='1'}catch{return true}};
   let failed=false,db=null;
   const pending=new Set();
   function fail(id){
     failed=true;
     if(id)try{storage.setItem(failureKey(id),'1')}catch{}
     try{onFailure()}catch{}
   }
   function open(){
     return new Promise((resolve,reject)=>{
       const req=indexedDB.open('dartarena-seer-archive',1);
       req.onupgradeneeded=()=>{
         const d=req.result;
         if(!d.objectStoreNames.contains('sessions'))d.createObjectStore('sessions',{keyPath:['owner','id']}).createIndex('owner','owner');
         if(!d.objectStoreNames.contains('events'))d.createObjectStore('events',{keyPath:['owner','id','seq']}).createIndex('session',['owner','id']);
       };
       req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('SEER history blocked'));
       req.onsuccess=()=>{db=req.result;db.onversionchange=()=>{db.close();fail()};resolve(db)};
     });
   }
   const result=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
   const done=tx=>new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error('SEER archive aborted'));tx.onerror=()=>{}});
   async function storedSessions(){
     const tx=db.transaction('sessions','readonly');
     return result(tx.objectStore('sessions').index('owner').getAll(userId));
   }
   async function erase(id){
     const tx=db.transaction(['sessions','events'],'readwrite'),finished=done(tx);
     tx.objectStore('sessions').delete([userId,id]);
     const req=tx.objectStore('events').index('session').openCursor([userId,id]);
     req.onsuccess=()=>{const c=req.result;if(c){c.delete();c.continue()}};
     await finished;
     try{storage.removeItem(failureKey(id))}catch{}
   }
   async function prune(){
     const cut=now()-ttl;
     for(const s of await storedSessions())if(s.started<cut)await erase(s.id);
   }
   const ready=open().then(prune);
   ready.catch(()=>fail());
   function newSession(mode,nonce){
     const id=String(now())+'-'+mode+'-'+nonce;
     if(!pattern.test(id))throw Error('Invalid log session');
     return id;
   }
   function append(id,seq,event){
     const m=pattern.exec(id);
     if(!m||!Number.isSafeInteger(seq)||seq<1)return false;
     if(failed){fail(id);return false}
     // Snapshot at enqueue time. In particular, don't mutate capture data or
     // defer serialization until after a manual correction.
     let value;try{value=JSON.stringify(event);if(typeof value!=='string')throw Error('Invalid event')}catch{fail(id);return false}
     const write=ready.then(()=>{
       if(failed)throw Error('SEER archive unavailable');
       const tx=db.transaction(['sessions','events'],'readwrite'),finished=done(tx),sessions=tx.objectStore('sessions');
       const req=sessions.get([userId,id]);
       req.onsuccess=()=>{
         const s=req.result||{owner:userId,id,mode:m[2],started:Number(m[1]),count:0,last:0,partial:false};
         if(seq!==s.last+1)s.partial=true;
         if(seq>s.last){s.last=seq;s.count++}
         if(event.event==='match_context'&&typeof event.opponent==='string'&&typeof event.game==='string'){s.opponent=event.opponent.slice(0,100);s.game=event.game.slice(0,40)}
         sessions.put(s);
         tx.objectStore('events').put({owner:userId,id,seq,value});
       };
       return finished;
     }).catch(()=>fail(id));
     pending.add(write);write.finally(()=>pending.delete(write));
     return true; // queued; failure is surfaced asynchronously
   }
   async function settle(){await ready;await Promise.all([...pending])}
   async function list(){
     await settle();await prune();
     const old=legacy.list(),current=(await storedSessions()).map(s=>({id:s.id,mode:s.mode,started:s.started,count:s.count,last:s.last,partial:s.partial||incomplete(s.id),...(s.opponent&&s.game?{opponent:s.opponent,game:s.game}:{})}));
     return [...old,...current].sort((a,b)=>b.started-a.started||b.id.localeCompare(a.id));
   }
   async function read(id){
     if(!pattern.test(id))return null;
     await settle();await prune();
     const tx=db.transaction(['sessions','events'],'readonly');
     const [s,rows]=await Promise.all([result(tx.objectStore('sessions').get([userId,id])),result(tx.objectStore('events').index('session').getAll([userId,id]))]);
     if(!s)return legacy.read(id);
     const events=[];let last=0,partial=s.partial||incomplete(id);
     for(const e of rows.sort((a,b)=>a.seq-b.seq)){
       if(e.seq!==last+1)partial=true;last=e.seq;
       try{events.push(JSON.parse(e.value))}catch{partial=true}
     }
     if(last!==s.last||events.length!==s.count)partial=true;
     if(s.mode.startsWith('scorev2-'))return scoreV2Export(s.mode,events,partial);
     return {format:'dartarena-seer-helper-'+s.mode+'-native-v1',vendorVersion:'0.1.3',vendorCommit:'4256da00aa0bafa38241a83f5cb6935450c7e533',...(partial?{partial:true}:{}),events};
   }
   async function remove(id){
     if(!pattern.test(id))return;
     await settle();await erase(id);legacy.remove(id);
   }
   return Object.freeze({newSession,append,list,read,remove,async prune(){await settle();await prune();legacy.prune()}});
 }

 // The game hosts retain their existing validation and checked commits. Only
 // explicit known prefixes may opt in to the vendor engine.
 // The optional report is constructed from the vendor's actual dart-level
 // provenance and explicit user corrections, never from the last reset packet.
 function buildScoreFeedback(boardId,reportId,evidence,hits,explicit){
   if(typeof boardId!=='string'||!Number.isSafeInteger(reportId)||reportId<=0||!Array.isArray(evidence)||!Array.isArray(hits)||!Array.isArray(explicit))return null;
   const payload={scores:{},manualScores:{}};
   let changed=0;
   for(let i=0;i<3;i++){
     const e=evidence[i],slot=String(i+1),known=e?.hit?points(e.hit):null;
     const corrected=i<hits.length?points(hits[i]):null;
     const captureId=e?.captureId;
     if(known===null){
       // No capture-backed score to report (including inferred bounce-outs).
       if(explicit[i]&&corrected!==null)return null;
       payload.scores[slot]=null;payload.manualScores[slot]=null;
       continue;
     }
     if(corrected===null||typeof captureId!=='string'||!captureId.startsWith(boardId+'_'))return null;
     payload.scores[slot]=known;payload.manualScores[slot]=corrected;payload['dart'+slot]=captureId;
     if(known!==corrected){
       if(!explicit[i])return null;
       changed++;
     }
   }
   return changed?{board_id:boardId,report_id:reportId,payload}:null;
 }
 // Reduce superseded local feedback candidates without changing report IDs.
 function feedbackCandidates(events){
   const candidates=new Map();
   for(const e of Array.isArray(events)?events:[]){
     if(e?.event==='feedback_candidate'&&Number.isSafeInteger(e.report?.report_id)&&e.report?.payload)candidates.set(e.report.report_id,e);
     else if(e?.event==='feedback_candidate_revoked')candidates.delete(e.report_id);
   }
   return [...candidates.values()];
 }
 function nativeHelperMode(prefix,tournament=false){
   const special=Object.freeze({'dartarena-seer-online-cricket':'online-cricket','dartarena-seer-online-half-it-standard':'online-half-it-standard','dartarena-seer-online-half-it-dartcounter':'online-half-it-dartcounter','dartarena-seer-online-pentathlon':'online-pentathlon'});
   if(typeof prefix!=='string')return null;
   if(tournament){
     const x=/^dartarena-seer-tournament-x01_(170|301|501|1001|2001)$/.exec(prefix);
     if(x)return 'tournament'+(x[1]==='501'?'':'-'+x[1]);
     const chicago=/^dartarena-seer-tournament-chicago_([13])$/.exec(prefix);
     if(chicago)return 'tournament-chicago-'+chicago[1];
     if(prefix==='dartarena-seer-online-cricket')return 'tournament-chicago-cricket';
     if(prefix==='dartarena-seer-tournament-rival')return 'tournament-rival';
     if(Object.hasOwn(special,prefix))return 'tournament-'+special[prefix].slice(7);
     if(prefix==='dartarena-seer-online-61')return 'tournament-61';
     if(prefix==='dartarena-seer-online-jdc')return 'tournament-jdc';
     return null;
   }
   if(Object.hasOwn(special,prefix))return special[prefix];
   const x=/^dartarena-seer-online-x01_(170|301|501|1001|2001)$/.exec(prefix);
   if(x)return 'online'+(x[1]==='501'?'':'-'+x[1]);
   const chicago=/^dartarena-seer-online-chicago_([13])$/.exec(prefix);
   if(chicago)return 'online-chicago-'+chicago[1];
   if(prefix==='dartarena-seer-online-61')return 'online-61';
   if(prefix==='dartarena-seer-online-jdc')return 'online-jdc';
   const local=Object.freeze({'dartarena-seer-local-special':'local-special','dartarena-seer-pentathlon':'local-pentathlon','dartarena-seer-solo-61':'solo-61','dartarena-seer-solo-half-standard':'solo-half-standard','dartarena-seer-solo-half-dartcounter':'solo-half-dartcounter','dartarena-seer-solo-jdc':'solo-jdc'});
   if(Object.hasOwn(local,prefix))return local[prefix];
   if(prefix==='dartarena-seer-local-x01')return 'local-x01';
   if(prefix==='dartarena-seer-local-rival')return 'local-rival';
   return null;
 }

 function logFilename(data,fallback){
   const ctx=(data?.events||[]).find(e=>e.event==='match_context'&&e.opponent&&e.game);
   if(!ctx)return fallback;
   const clean=v=>String(v||'').normalize('NFKC').replace(/[^\p{L}\p{N}-]+/gu,'-').replace(/^-+|-+$/g,'').slice(0,60);
   const name=clean(ctx.opponent),game=clean(ctx.game),stamp=clean(ctx.at),mode=clean(ctx.mode);
   if(!name||!game||!stamp)return fallback;
   return ['seer-helper',mode,game,name,stamp,clean(ctx.matchId).slice(0,8)].filter(Boolean).join('-')+'.json';
 }
 // ScoreV2 pilot: the relay owns physical turns; the game still owns its
 // authoritative visit token and commit. Never feed V2 into the raw tracker.
 function readScoreV2(input,boardId){
   if(!input||typeof input!=='object'||Array.isArray(input)||input.schema_version!==1||input.board_id!==boardId||
      typeof input.turn_id!=='string'||!input.turn_id||input.turn_id.length>256||
      !Number.isSafeInteger(input.revision)||input.revision<0||typeof input.synced!=='boolean'||
      !['throwing','complete','collecting','ended'].includes(input.status)||
      !['dart','correction','hand_detected','reset','missed_reset','snapshot'].includes(input.reason)||
      !Array.isArray(input.darts)||input.darts.length>3||input.darts_detected!==input.darts.length)return null;
   if(input.status==='complete'&&input.darts.length!==3||input.status==='throwing'&&input.darts.length>=3)return null;
   if(input.reason==='reset'||input.reason==='missed_reset'){if(input.status!=='ended')return null}
   const darts=[];
   for(const [i,d] of input.darts.entries()){
     if(!d||d.number!==i+1)return null;
     if(typeof d.segment!=='string')return null;
     const hit=d.segment==='BULL'?'D25':d.segment==='25'?'S25':d.segment;
     const score=points(hit);
     if(score===null||score!==d.score)return null;
     const base=hit==='D25'?50:hit==='S25'?25:hit==='MISS'?0:Number(hit.slice(1));
     const mult=hit==='D25'||hit==='S25'?1:hit==='MISS'?0:({S:1,D:2,T:3}[hit[0]]);
     if(d.base_score!==base||d.multiplier!==mult)return null;
     darts.push({hit,throwId:typeof d.throw_id==='string'&&d.throw_id.startsWith(boardId+'_')?d.throw_id:null});
   }
   if(input.total_score!==darts.reduce((n,d)=>n+points(d.hit),0))return null;
   return {id:input.turn_id,revision:input.revision,status:input.status,reason:input.reason,synced:input.synced,darts};
 }
 // The V2 state machine is intentionally independent of Socket.IO, DOM and scoring.
 // Once a physical turn is retired it can never be assigned to another game visit.
 function createScoreV2Gate(){
   const retired=new Set();let current=null;
   return {
     accept(frame){
       if(retired.has(frame.id))return 'retired';
       if(current?.id===frame.id){
         if(frame.revision<=current.revision)return 'stale';
         if(current.status==='ended')return 'retired';
       }else if(current&&current.status!=='ended'&&current.darts.length)return 'missing_end';
       else if(current)retired.add(current.id);
       current=frame;
       return 'accepted';
     },
     retire(){if(current&&(current.darts.length||current.status==='ended'))retired.add(current.id);current=null},
     ignore(id){if(current?.id!==id)retired.add(id)},
     get current(){return current}
   };
 }
 function mountScoreV2Panel({element,db,account,context,commit,layout,resolveResult,renderPreview,showTotal=()=>true,onScoringMode,logPrefix,archiveGame=nativeHelperMode(logPrefix)}){
   const tr=(no,en)=>window.DartArenaI18n?.getLanguage?.()==='en'?en:no;
   const $=buildCompactPanel(element,tr),details=$('saDetails'),dialog=$('saPicker');
   details.open=true;details.querySelector('summary strong').textContent='SEER · ScoreV2';
   $('saDarts').hidden=true;$('saResume').textContent=tr('Koble til ScoreV2','Connect ScoreV2');
   $('saRearm').textContent='Start!';$('saRearm').title=tr('Start når skiven er helt tom.','Start when the board is completely empty.');
   $('saSaveEdit').textContent=tr('Bekreft og registrer score','Confirm and submit score');
   const gate=createScoreV2Gate(),log=[];
   let socket=null,epoch=0,connecting=false,online=false,health=null,armed=false,bound=null,frame=null,overrides=[null,null,null],review=false,busy=false,closed=false,autoAttempted=false,picker=null,confirming=false,fault='',boardEmpty=false,initialSnapshot=true,lastSubmitted=null,reconnecting=false,pendingSocketEvents=[];
   // ScoreV2 does not need the local capture tracker or PayloadHelper.
   let socketLoading=null;
   async function loadSocket(){
     if(typeof window.io==='function')return;
     if(!socketLoading)socketLoading=new Promise((resolve,reject)=>{
       const script=document.createElement('script');
       script.src='https://cdn.jsdelivr.net/npm/socket.io-client@4.8.1/dist/socket.io.min.js';
       script.onload=()=>resolve();script.onerror=()=>{script.remove();reject(Error('SEER socket load'))};document.body.append(script);
     }).catch(e=>{socketLoading=null;throw e});
     await socketLoading;
   }
   const archiveMode='scorev2-'+archiveGame;
   let cancelAccessWatch=()=>{};
   let archive=null,session=null,seq=0,downAt=null,boardFaultAt=null,boardFault='';
   const notice=document.createElement('p');notice.hidden=true;notice.setAttribute('role','status');
   details.querySelector('.seer-compact-content').append(notice);
   function storageFailure(){
     notice.hidden=false;
     notice.textContent=tr('Automatisk logg kan være ufullstendig. Bruk Lagre logg før du forlater kampen.','Automatic log may be incomplete. Use Save log before leaving the match.');
   }
   function record(event,extra={}){
     if(account.isOwner!==true)return;
     // Disk writes are optional. The rolling download buffer has its own lifetime.
     const entry={at:new Date().toISOString(),event,...extra};
     if(!seq)entry.dartArenaVersion=scoreV2Version;
     log.push(entry);if(log.length>2000)log.shift();
     if(!session)return;
     try{if(!archive.append(session,++seq,entry))storageFailure()}catch{storageFailure()}
   }
   function startHistory(){
     if(session||account.isOwner!==true||!archiveGame)return;
     try{
       archive??=createPersistentLogArchive(window.localStorage,account.userId,window.indexedDB,{onFailure:storageFailure});
       const bytes=window.crypto.getRandomValues(new Uint8Array(16));
       session=archive.newSession(archiveMode,Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''));
       seq=0;
     }catch{storageFailure()}
   }
   function visitState(){
     return {armed,busy,review,turnId:frame?.id??null,revision:frame?.revision??null,dartsSeen:frame?.darts.length??0};
   }
   function boardTransition(next){
     if(next.fault===boardFault)return;
     const now=Date.now();
     if(next.fault){
       boardFaultAt??=now;
       record('board_fault',{fault:next.fault,previousFault:boardFault,...visitState()});
     }else{
       record('board_signal_restored',{previousFault:boardFault,elapsedMs:Math.max(0,now-boardFaultAt),requiresStart:true});
       boardFaultAt=null;
     }
     boardFault=next.fault;
   }
   const hits=()=>[0,1,2].map(i=>overrides[i]??frame?.darts[i]?.hit??null);
   const valid=()=>!!bound&&context()?.state===bound;
   function closePicker(){picker=null;if(dialog.open)dialog.close()}
   // A score edit temporarily hides context() and a successful replay replaces
   // the game object. Only an explicitly suspended, empty human turn can resume.
   let suspended=null;
   function beginCorrection(expected){
     if(busy||picker||frame||review||confirming||suspended)return false;
     if(!armed||!bound)return true;
     if(!available()||!boardEmpty||!valid()||bound!==expected)return false;
     suspended={state:expected,epoch};
     bound=null;armed=false;record('correction_paused');
     return true;
   }
   function finishCorrection(next){
     const held=suspended;suspended=null;
     if(!held)return;
     const old=held.state;
     const same=next?.status==='playing'&&old.id&&old.id===next.id&&old.currentSet===next.currentSet&&
       old.leg===next.leg&&old.turn===next.turn&&old.visits.length===next.visits.length;
     if(same&&held.epoch===epoch&&available()&&boardEmpty&&!busy&&!frame&&context()?.state===next){
       bound=next;armed=true;record('correction_resumed',{saved:old!==next});
     }else record('correction_requires_start');
     sync();
   }
   // Never infer a match from the board ID. Only an interrupted active
   // visit in this panel can accept a snapshot on a new connection.
   let recovery=null;
   function rememberTurn(){
     const c=context();
     if(!armed||!bound||bound!==c?.state||busy||review||picker||confirming||suspended||!canStart())return null;
     return {state:bound,player:c.player,stage:c.stage,turn:gate.current,edits:overrides.slice(),snapshot:null};
   }
   function sameTurn(c){
     return recovery&&c?.state===recovery.state&&c.player===recovery.player&&c.stage===recovery.stage;
   }
   function clearVisit(preserveEmpty=false){recovery=null;suspended=null;if(!preserveEmpty)gate.retire();bound=null;frame=null;overrides=[null,null,null];review=false;closePicker()}
   // board_status is an operational signal, not another scoring engine.
   // An actual board fault blocks scoring; a transient diagnostic warning does not.
   function available(){return online&&!health?.fault}
   function canStart(){return available()&&!!health}
   function recoverSnapshot(next,verdict){
     if(!sameTurn(context())||!next.synced||!next.darts.length||
        !['throwing','complete'].includes(next.status)||busy||review||picker||confirming||suspended)return false;
     const old=recovery.turn;
     if(old&&old.id!==next.id)return false;
     // A repeated revision is useful on a new connection only if identical.
     if(verdict!=='accepted'&&!(verdict==='stale'&&old&&old.revision===next.revision&&
        old.status===next.status&&JSON.stringify(old.darts)===JSON.stringify(next.darts)))return false;
     if(old?.darts.some((d,i)=>d.throwId&&next.darts[i]?.throwId!==d.throwId))return false;
     recovery.snapshot=next;
     return true;
   }
   function resolved(){
     if(!valid())return null;
     const h=hits();
     // Follow the guide: apply game rules in throwing order and stop at bust/checkout,
     // even when SEER reports a subsequent physical dart. No implicit missing darts.
     for(let n=1;n<=3;n++){
       if(h.slice(0,n).some(x=>points(x)===null))break;
       const prefix=[...h.slice(0,n),...Array(3-n).fill(null)];
       const result=resolveResult(context(),prefix,prefix.map(Boolean),false);
       if(result&&!result.assumed?.length&&result.hits.length===n&&result.hits.every((x,i)=>x===h[i]))return result;
     }
     return null;
   }
   // Local setup can outlive the first match. Wait for a playable turn
   // after reset and leave an explicit manual choice alone until the next match.
   const needsTurn=/^(local|solo)-/.test(archiveGame)||archiveGame==='tournament-rival';
   let autoQueued=false;
   function queueDefault(c){
     if(!account.defaultEnabled||autoAttempted||autoQueued||socket||connecting||busy||needsTurn&&!c?.state)return;
     autoQueued=true;
     const ticket=epoch;
     queueMicrotask(()=>{
       autoQueued=false;
       if(closed||autoAttempted||ticket!==epoch||needsTurn&&!context()?.state)return;
       void connect();
     });
   }
   function sync(){
     if(closed)return;
     if(bound&&!busy&&!valid()){
       // Special games and remote matches replace the turn token on edits.
       // Never carry a physical dart or a pending confirmation across tokens.
       const empty=armed&&available()&&boardEmpty&&!frame&&!review&&!picker&&!confirming&&!['local-x01','local-rival'].includes(archiveGame);
       record('game_context_changed',{empty});
       if(empty)bound=null;
       else {armed=false;boardEmpty=false;clearVisit()}
     }
     const c=context();
     queueDefault(c);
     if(recovery&&!sameTurn(c))recovery=null;
     if(recovery?.snapshot&&canStart()){
       frame=recovery.snapshot;bound=recovery.state;overrides=recovery.edits;
       recovery=null;armed=true;boardEmpty=false;
       record('snapshot_resumed',{turnId:frame.id,revision:frame.revision,darts:frame.darts});
     }
     if(armed&&available()&&boardEmpty&&!bound&&!busy&&c?.state&&c.state!==lastSubmitted)bound=c.state;
     const active=available()&&valid()&&armed;
     layout(busy||connecting||online,!!socket);
     $('saResume').hidden=!!socket||connecting;$('saResume').disabled=busy;
     $('saManual').hidden=!socket&&!connecting;$('saManual').disabled=busy;
     $('saRearm').hidden=!canStart()||armed||!!suspended||busy||!c?.state;$('saRearm').disabled=confirming;
     $('saFooter').classList.toggle('seer-initial-start',!$('saRearm').hidden);
     $('saSaveEdit').hidden=!active||!review;$('saSaveEdit').disabled=busy||!!picker||!resolved();
     $('saZero').hidden=!(active&&boardEmpty&&!frame&&!review&&!overrides.some(Boolean));$('saZero').disabled=busy||confirming;
     $('saLog').disabled=!log.length;
     const h=hits(),names=h.map(v=>v==='D25'?'BULL':v==='S25'?'25':v==='MISS'?tr('BOM','MISS'):v||'–');
     const total=h.reduce((n,v)=>n+(points(v)||0),0);
     $('saLiveDarts').hidden=!active;$('saCompactHits').textContent=active?names.join(' · '):'';
     $('saTotal').hidden=!showTotal(c);$('saLiveTotal').hidden=!showTotal(c);$('saTotal').textContent=active&&h.some(Boolean)?total+' P':'–';$('saLiveTotal').textContent=h.some(Boolean)?total+' P':'';
     for(let i=0;i<3;i++){$('saTileHit'+i).textContent=names[i];$('saTile'+i).disabled=!active||busy||!frame||frame.status==='collecting';$('saTile'+i).dataset.corrected=String(overrides[i]!==null)}
     renderPreview?.(active?{context:c,hits:h,tracked:h.map(Boolean)}:null);
     renderConnectionStatus($('saConnection'),tr,{connected:online,connecting,hasData:!!health,ready:active&&!review&&frame?.status!=='collecting',fault,health});
     $('saStatus').textContent=busy?tr('Registrerer…','Saving…'):connecting?tr('Kobler til…','Connecting…'):!online?fault||tr('Manuell scoring aktiv.','Manual scoring active.'):
       !canStart()?fault||tr('Venter på frisk SEER-status','Waiting for healthy SEER status'):!armed?tr('Sørg for at skiven er tom før du starter.','Make sure the board is empty before starting.'):!c?tr('Venter på din tur','Waiting for your turn'):
       review?tr('Kontroller og bekreft runden. Manglende piler må fylles inn.','Review and confirm the visit. Fill in missing darts.'):
       frame?.status==='collecting'?tr('Piluttak – venter på avsluttet runde','Collecting – waiting for ended turn'):tr('Klar for kast','Ready for throws');
   }
   async function submit(reason){
     if(busy||!available()||!armed||!review||picker||!valid())return;
     const result=resolved();if(!result)return;
     const token=bound,n=epoch,physical=frame?.id;busy=true;sync();
     let ok=false;try{ok=await commit(token,result.hits)===true}catch{}
     busy=false;record('visit_confirmed',{accepted:ok,reason,turnId:physical,hits:result.hits});
     if(n!==epoch){sync();return}
     if(!ok){stop('commit_rejected');return}
     lastSubmitted=token;clearVisit();boardEmpty=true;sync();
   }
   function capture(name,input){
     return account.isOwner===true?scoreV2Diagnostics(name,input,account.board,Date.now()):{};
   }
   function handle(input,diagnostics){
     const next=readScoreV2(input,account.board);if(!next){record('invalid_scoreV2',diagnostics);stop('payload_error');return}
     const data={...diagnostics,turnId:next.id,revision:next.revision,status:next.status,reason:next.reason,synced:next.synced,darts:next.darts};
     if(next.reason==='snapshot'){
       // A snapshot is a baseline, not a second visit. Crucially, an empty
       // throwing snapshot may already carry the ID of the next actual dart.
       if(!recovery&&!initialSnapshot&&frame){record('late_snapshot_ignored',data);return}
       initialSnapshot=false;
       const verdict=gate.accept(next);
       if(recovery?.snapshot&&verdict==='stale')return;
       if(recoverSnapshot(next,verdict)){
         record('snapshot_matched',{...data,verdict});sync();return;
       }
       recovery=null;
       record('snapshot_ignored',{...data,verdict});
       if(verdict==='stale'||verdict==='retired'){sync();return}
       if(verdict==='missing_end'){gate.retire();gate.accept(next)}
       if(suspended&&next.darts.length){suspended=null;record('correction_requires_start')}
       const empty=next.status==='ended'||!next.darts.length;
       if(armed&&!empty){armed=false;bound=null;boardEmpty=false}
       else if(!frame)boardEmpty=empty;
       if(next.status==='ended')gate.retire();
       sync();return;
     }
     if(!available()){record('scoreV2_paused',data);return}
     const verdict=gate.accept(next);
     record('scoreV2',{...data,verdict});
     if(verdict==='stale'||verdict==='retired')return;
     recovery=null;
     if(suspended){suspended=null;record('correction_requires_start')}
     if(verdict==='missing_end'){
       // The relay normally emits ended/missed_reset. If that final revision was
       // not delivered, don't invent it or attach a new physical turn to this player.
       record('missing_end',data);stop('missing_end');return;
     }
     if(busy){record('frame_during_commit');stop('overlapping_turn');return}
     if(!armed||!valid()){
       // Track physical state without assigning out-of-turn throws to a game visit.
       bound=null;frame=null;overrides=[null,null,null];review=false;closePicker();
       boardEmpty=next.status==='ended'||!next.darts.length;
       if(next.status==='ended')gate.retire();
       if(!boardEmpty)armed=false;
       sync();return;
     }
     if(frame&&frame.id!==next.id){stop('overlapping_turn');return}
     // ScoreV2 sends the complete latest turn. A higher first revision, correction
     // or final event is legitimate; trust the relay's final synced flag instead.
     boardEmpty=next.status==='ended';frame=next;
     if(frame.status==='ended'){
       if(!frame.darts.length){clearVisit();boardEmpty=true;sync();return}
       closePicker();review=true;sync();
       if(frame.synced&&['reset','missed_reset'].includes(frame.reason)&&resolved())return submit(frame.reason==='reset'?'auto_reset':'auto_missed_reset');
     }else sync();
   }
   function stop(reason='manual_disconnect'){
     autoAttempted=true;cancelAccessWatch();cancelAccessWatch=()=>{};
     downAt=null;boardFaultAt=null;boardFault='';
     ++epoch;const old=socket;socket=null;connecting=false;online=false;health=null;armed=false;boardEmpty=false;initialSnapshot=true;reconnecting=false;pendingSocketEvents=[];
     const held=reason==='disconnect'?recovery:null;
     clearVisit(!!held);recovery=held;fault=reason==='manual_disconnect'||reason==='match_reset'||reason==='page_left'?'':connectionFault(reason,tr)||tr('ScoreV2 stoppet. Kontroller siste runde manuelt.','ScoreV2 stopped. Check the last visit manually.');
     if(old)closeSocket(old);record(reason);sync();
   }
   async function connect(){
     if(closed||socket||connecting||busy)return;
     autoAttempted=true;const n=++epoch;connecting=true;fault='';sync();
     try{
       const A=window.DartArenaSeerAccount,a=await (A.loadPlayer||A.load)();
       if(n!==epoch||closed)return;
       if(!a||typeof a.isOwner!=='boolean'||a.isOwner!==account.isOwner||a.userId!==account.userId||!a.board||a.board!==account.board)throw Error('SEER access required');
       startHistory();record('connect_attempt',{engine:'ScoreV2'});
       await loadSocket();if(n!==epoch||closed)return;
       const s=createSocket();socket=s;initialSnapshot=true;
       cancelAccessWatch=watchPlayerAccess(db,a,()=>{if(socket===s)stop('access_revoked')});
       // Socket.IO may deliver recovered packets before its connect callback.
       // Buffer those packets and consume them only when the relay confirms recovery.
       const buffer=(name,input)=>{
         if(pendingSocketEvents.length>=200){stop('recovery_overflow');return}
         pendingSocketEvents.push({name,input,diagnostics:capture(name,input)});
       };
       const status=(input,diagnostics)=>{
         const next=readBoardStatus(input);
         if(!next){record('board_status_invalid',diagnostics);return}
         health=next;record('board_status',{...next,...diagnostics});boardTransition(next);
         if(health.fault){
           if(busy){stop(health.fault);return}
           // The board can reconnect while our room listener stays joined.
           // Do not invent the interrupted visit; let the player check and rearm.
           armed=false;boardEmpty=false;clearVisit();fault=connectionFault(health.fault,tr);
         }else fault='';
         sync();
       };
       let delivery=Promise.resolve();
       function deliver(name,input,diagnostics=capture(name,input)){
         const ticket=epoch;
         // Serialize replay/live events while the game's score commit settles.
         delivery=delivery.then(()=>{
           if(socket!==s||!online||ticket!==epoch)return;
           return name==='board_status'?status(input,diagnostics):handle(input,diagnostics);
         }).catch(()=>{if(socket===s&&ticket===epoch)stop('handler_error')});
         return delivery;
       }
       s.on('connect',()=>{
         if(socket!==s)return;
         const hadDrop=reconnecting,recovered=hadDrop&&s.recovered===true;
         online=true;connecting=false;reconnecting=false;
         if(hadDrop&&!recovered){
           const held=recovery;
           clearVisit(!!held);recovery=held;armed=false;boardEmpty=false;health=null;initialSnapshot=true;
           record(held?'recovery_waiting_snapshot':'recovery_requires_start');
         }
         record('connected',{engine:'ScoreV2',recovered,reconnect:hadDrop,buffered:pendingSocketEvents.length,
           ...(downAt!==null?{elapsedMs:Math.max(0,Date.now()-downAt)}:{})});
         downAt=null;
         const packets=pendingSocketEvents;pendingSocketEvents=[];
         for(const {name,input,diagnostics} of packets){
           if(socket!==s)break;
           if(name==='board_status'||!hadDrop||recovered||input?.reason==='snapshot')deliver(name,input,diagnostics);
           else record('unrecovered_replay_ignored',{...diagnostics,turnId:input?.turn_id,revision:input?.revision});
         }
         join(s,a.board);
         sync();
       });
       s.on('board_status',input=>{if(socket!==s)return;if(!online)buffer('board_status',input);else return deliver('board_status',input)});
       s.on('scoreV2',input=>{if(socket!==s)return;if(!online)buffer('scoreV2',input);else return deliver('scoreV2',input)});
       s.on('disconnect',reason=>{
         if(socket!==s)return;
         const known=['ping timeout','transport close','transport error','io server disconnect','io client disconnect','parse error'];
         downAt=Date.now();
         record('transport_lost',{reason:known.includes(reason)?reason:'unknown',willRetry:s.active===true&&!busy,...visitState()});
         recovery=rememberTurn();
         if(s.active!==true||busy){stop('disconnect');return}
         ++epoch;online=false;connecting=true;reconnecting=true;pendingSocketEvents=[];
         record('transport_reconnecting');sync();
       });
       s.on('connect_error',()=>{
         if(socket!==s)return;
         if(s.active===true){record('transport_retry',{elapsedMs:downAt===null?null:Math.max(0,Date.now()-downAt)});return}
         stop('connect_error');
       });
       s.on('join_refused',()=>{if(socket===s)stop('join_refused')});
       s.connect();
     }catch{if(n===epoch&&!closed)stop('connect_error')}
   }
   $('saResume').onclick=()=>{onScoringMode?.('seer');void connect()};
   $('saManual').onclick=()=>{if(!busy){onScoringMode?.('manual');stop()}};
   // As in PayloadHelper, Start is the player's confirmation of an empty board.
   $('saRearm').onclick=()=>{
     if(!canStart()||armed||busy||confirming||suspended||closed||frame||picker)return;
     const c=context();
     if(!c?.state||c.state===lastSubmitted)return;
     const baseline=gate.current,keep=!!baseline&&baseline.status!=='ended'&&!baseline.darts.length;
     clearVisit(keep);bound=c.state;armed=true;boardEmpty=true;
     record('armed',{baseline:keep?baseline.id:null,revision:keep?baseline.revision:null});
     sync();
   };
   $('saZero').onclick=async()=>{
     if(!available()||!valid()||!boardEmpty||frame||busy||confirming)return;const n=epoch,c=bound;confirming=true;sync();
     try{if(await confirmDialog(tr('Registrere tre bom?','Record three misses?'))&&n===epoch&&valid()&&c===bound&&boardEmpty&&!frame&&!busy){overrides=['MISS','MISS','MISS'];review=true;await submit('manual_zero')}}finally{confirming=false;sync()}
   };
   $('saSaveEdit').onclick=()=>void submit('manual_review');
   for(let i=0;i<3;i++)$('saTile'+i).onclick=()=>{if(!valid()||busy||!frame||frame.status==='collecting')return;picker={i,bound,id:frame.id};$('saPickerTitle').textContent=tr('Korriger pil ','Correct dart ')+(i+1);if(!dialog.open)dialog.showModal()};
   $('saPickerClose').onclick=()=>{closePicker();sync()};
   dialog.addEventListener('cancel',e=>{e.preventDefault();closePicker();sync()});
   dialog.addEventListener('close',()=>{picker=null;sync()});
   dialog.addEventListener('click',e=>{const b=e.target.closest('[data-hit]');if(!b||!picker||!valid()||picker.bound!==bound||picker.id!==frame?.id||points(b.dataset.hit)===null)return;overrides[picker.i]=b.dataset.hit;record('correction',{slot:picker.i+1,hit:b.dataset.hit});closePicker();sync()});
   function downloadLog(){if(account.isOwner!==true||!log.length)return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(scoreV2Export(archiveMode,log,seq>log.length),null,2)],{type:'application/json'}));a.href=url;a.download=(logPrefix||'seer')+'-scorev2-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
   $('saLog').onclick=downloadLog;
   const timer=setInterval(sync,500);
   element.hidden=false;
   element.addEventListener('keydown',e=>e.stopPropagation());
   $('saLog').hidden=account.isOwner!==true;
   function dispose(){if(closed)return;closed=true;clearInterval(timer);stop('page_left');layout(false,false);renderPreview?.(null);authListener?.data?.subscription?.unsubscribe?.()}
   const authListener=db.auth.onAuthStateChange((e,session)=>{if(e==='SIGNED_OUT'||e==='USER_UPDATED'||e==='SIGNED_IN'&&session?.user?.id!==account.userId){dispose();element.hidden=true}});
   window.addEventListener('pagehide',dispose,{once:true});
   sync();
   return {sync,connect,stop,dispose,reset(){stop('match_reset');session=null;seq=0;log.length=0;notice.hidden=true;lastSubmitted=null;autoAttempted=false;queueMicrotask(sync)},hasLog:()=>log.length>0,downloadLog,
     beginCorrection,finishCorrection,
     canEditPrevious:()=>!suspended&&!busy&&!connecting&&!picker&&!frame&&(!socket||boardEmpty)};
 }
 return Object.freeze({readScoreV2,scoreV2Diagnostics,createScoreV2Gate,mountScoreV2Panel,watchPlayerAccess,logFilename,buildScoreFeedback,feedbackCandidates,createDebugTrace,nativeHelperMode,createLogArchive,createPersistentLogArchive,recoverUnresolvedDuringRemoval,createCaptureGuard,createCaptureOrder,handTiming,emptyCameraCount,createPerformance,readPerformance,summarizePerformance,createLobbyMetrics,readLobbyMetrics,mountVisitPanel,timing,points,missEvidence,createTracker,select,earlyResolvedVisit,resolveVisit,cleanScore,aliaser,hasBoardDart,completeEmptySnapshot,hasEmptyEvidence,hasRemovalEvidence,createSingleDartRecovery,createRemovalDiagnostic,createHitEvidenceDiagnostic,mergeVerifiedRecovery,tryStartupRearm,createStartupWatch,createRemovalWatch,loadDependencies,confirmDialog,createSocket,closeSocket,join,hasScoreData,confirmAdditionalEmpty,invalidateEmpty,readBoardStatus,connectionFault,renderConnectionStatus,buildCompactPanel});
});


// Owner-only native Payload Helper pilot. Legacy CommonJS API remains unchanged.
if(typeof window==='object'&&window.document){
/* DartArena native Payload Helper pilot. Vendor algorithm is maintained upstream. */
(function(root){
'use strict';
const core=root.DartArenaSeerCore;
if(!core||typeof core.mountVisitPanel!=='function')return;
const vendorUrl=new URL('./seer-payload-helper-0.1.3.js?v=debug1',document.currentScript?.src||location.href).href;
let loadingVendor=null;
function loadVendor(){
 if(root.DartArenaSeerPayloadHelper?.AutoscoringBoard&&root.DartArenaSeerPayloadHelper?.parsePayload)return Promise.resolve(root.DartArenaSeerPayloadHelper);
 if(!loadingVendor)loadingVendor=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src=vendorUrl;
   script.onload=()=>{const v=root.DartArenaSeerPayloadHelper;if(v?.AutoscoringBoard&&v?.parsePayload)resolve(v);else{script.remove();reject(Error('Invalid Payload Helper export'))}};
   script.onerror=()=>{script.remove();reject(Error('Payload Helper load failed'))};document.head.append(script);
 }).catch(e=>{loadingVendor=null;throw e});
 return loadingVendor;
}
const prefKey=account=>'dartarena-seer-native-helper-v1:'+account.userId;
function selected(account){if(account.isOwner===false||account.isOwner===true&&['helper','scorev2'].includes(account.scoreEngine))return true;try{return localStorage.getItem(prefKey(account))==='helper'}catch{return false}}
function choose(account,value){if(account.isOwner===false)return false;try{localStorage.setItem(prefKey(account),value);return true}catch{return false}}
const tournamentPage=()=>/tournament-match-room\.html$/i.test(location.pathname)||['tournamentMatch','tournamentAiMatch'].some(k=>new URLSearchParams(location.search).has(k));
const modeFor=args=>core.nativeHelperMode(args?.logPrefix,tournamentPage());
const label=d=>!d?.detected?'':d.score===50&&(d.baseScore===25||d.baseScore===50)?'D25':d.score===25&&d.baseScore===25?'S25':d.score===0||d.score===-1?'MISS':Number.isInteger(d.baseScore)&&d.baseScore>=1&&d.baseScore<=20&&[1,2,3].includes(d.multiplier)&&d.baseScore*d.multiplier===d.score?['','S','D','T'][d.multiplier]+d.baseScore:'';
function makePanel(Core,args){
 const {element,account,context,layout,commit,resolveResult,renderPreview,showTotal=()=>true,db}=args;
 const mode=modeFor(args),localMode=/^(local|solo)-/.test(mode)||mode==='tournament-rival';
 const dartArenaVersion='20261217-emptyrevision1';
 const en=root.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
 const $=Core.buildCompactPanel(element,tr);
 element.setAttribute('data-no-i18n','');
 const details=$('saDetails'),status=$('saStatus'),dialog=$('saPicker');
 details.open=true;details.querySelector('summary strong').textContent=account.isOwner===false?'SEER':'SEER · Helper';
 $('saDarts').hidden=true;
 let debugEnabled=false;
 const log=[];let vendor=null,stopped=false,socket=null,connecting=false,online=false,board=null,turn=null,phase='idle',collecting=false,pending=null,cal=null,seen=new Set(),lastPing=0,ticket=0,busy=false,picker=null,overrides=['','',''],fault='',boardReady=false,lastSubmitted=null,autoTimer=null,autoReview=false;
 // The game owns visit identity; the vendor owns physical board history.
 let retiredCal=new Set(),calBoundary=false,recoverReady=false,candidate=null,candidateTimer=null,lastCapture=null,recoverAfter=null;
 let boardRecovery=false,recoveryTimer=null,recoveryArm=false,identityLogged=false;
 let cancelAccessWatch=()=>{};
 let transportReady=false,restartingTransport=false,recoveryFloor=null,recoveryAutoState=null,recoveryHealthyAt=null;
 let handCutoff=null,handUncertain=false,resetHold=null,resetTimer=null,calPrior=null,checkoutLock=null,bustLock=null,terminalEdited=false;
 let feedbackEvidence=null,feedbackExplicit=[false,false,false];
 const feedbackVisits=new Map(); // Actual provenance remains private to this mounted Owner session.
 const sameHits=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((h,i)=>h===b[i]);
 const reportState=id=>{try{return root.localStorage.getItem('dartarena-seer-feedback:'+account.userId+':'+id)}catch{return null}};
 function previousFeedback(ref,before,after){
   const v=feedbackVisits.get(ref);if(stopped||!archiveEnabled||!archive||!v||!sameHits(v.hits,before)||sameHits(before,after)||!Array.isArray(after)||after.length!==before.length||['accepted','ignored'].includes(reportState(ref)))return null;
   const explicit=v.explicit.map((was,i)=>was||before[i]!==after[i]);
   return Core.buildScoreFeedback(account.board,ref,v.evidence,after,explicit);
 }
 function recordPreviousCorrection(details){
   record('visit_corrected',{index:details.index,hits:details.hits,score:details.score});
   const ref=details.feedbackRef,v=feedbackVisits.get(ref);if(!v||!sameHits(v.hits,details.before)||!Array.isArray(details.hits)||sameHits(v.hits,details.hits))return false;
   const report=details.requestFeedback?previousFeedback(ref,details.before,details.hits):null;
   v.explicit=v.explicit.map((was,i)=>was||details.before[i]!==details.hits[i]);v.hits=details.hits.slice();
   if(!archiveEnabled||stopped)return false;
   // A later saved correction supersedes any unsent candidate for this visit.
   if(report)return record('feedback_candidate',{report})===true;
   record('feedback_candidate_revoked',{report_id:ref});return false;
 }
 const nsStamp=v=>{try{if(v==null)return null;const n=BigInt(v);return n>0n?n:null}catch{return null}};
 const captureStamp=p=>nsStamp(p[1]?.time?.rpi_capture_finished_time);
 function handCapture(input){
   try{const data=typeof input==='string'?vendor.parsePayload(input):input;const time=data?.time;
     return time?.unit==='ns'?nsStamp(time.rpi_capture_finished_time):null
   }catch{return null}
 }
 function clearResetHold(){if(resetTimer!==null){clearTimeout(resetTimer);resetTimer=null}resetHold=null}
 function beforeHand(p,stamp){
   const change=nsStamp(p[1]?.time?.rpi_change_time);
   return handCutoff!==null&&stamp!==null&&stamp<handCutoff&&(change===null||change<handCutoff);
 }
 // Evidence of another physical dart makes automatic MISS unsafe if we cannot
 // prove its timing. This is a review guard, not an alternative scoring algorithm.
 function possibleUnseenDart(p){
   const n=board.getTurn().dartsDetected,counts=new Map();
   if(n>=3)return false;
   for(const d of p.slice(2)){
     if(Number.isInteger(d.Cam)&&d.Cam>=0&&d.Cam<=3&&Number.isFinite(d.dx)&&Number.isFinite(d.dy)&&(d.dx||d.dy))
       counts.set(d.Cam,(counts.get(d.Cam)||0)+1);
   }
   return [...counts.values()].filter(count=>count>n).length>=2;
 }
 const newer=(a,b)=>a!==null&&(b===null||a>b);
 function cancelCandidate(discard=false){
   if(candidateTimer!==null){clearTimeout(candidateTimer);candidateTimer=null}
   if(candidate&&discard){board?.clear({keepLastReset:true});recoverReady=false;boardReady=false}
   candidate=null;
 }
 function clearBoardRecovery(){if(recoveryTimer!==null){clearTimeout(recoveryTimer);recoveryTimer=null}boardRecovery=false}
 function visitAtRisk(){return busy||phase==='review'||phase==='capture'&&(collecting||board?.getTurn()?.dartsDetected>0||overrides.some(Boolean))}
 function beginRecovery(reason){
   // Never replay a committing or partially observed visit. Keep monitoring
   // non-committing faults, but uncertain darts must be reconciled manually.
   if(!boardRecovery&&busy){stop(reason);return false}
   fault=Core.connectionFault(reason,tr)||reason;
   if(!boardRecovery){
     const uncertain=visitAtRisk(),c=context();
     // An explicit Start also verifies the pre-fault empty-board boundary.
     // Automatic recovery still requires a fresh, verified reset after healthy status.
     recoveryAutoState=!uncertain&&online&&valid()&&boardReady?c.state:null;
     recoveryHealthyAt=null;
     if(uncertain)record('recovery_visit_uncertain',{reason,proposal:shown().slice(),rest:c?.rest??null});
     if(newer(lastCapture,recoveryFloor))recoveryFloor=lastCapture;
     boardRecovery=true;recoveryArm=true;online=false;connecting=false;clearTurn();layout(false,false);renderPreview?.(null);details.open=true;
     record('board_recovery_wait',{reason,uncertain,autoEligible:recoveryAutoState!==null});
     // Two minutes is a diagnostic threshold, not a socket shutdown.
     recoveryTimer=setTimeout(()=>{recoveryTimer=null;if(boardRecovery){record('board_recovery_timeout');sync()}},120000);
   }else record('board_recovery_status',{reason});
   sync();return true
 }
 function boardFault(reason){beginRecovery(reason)}
 function transportLost(reason,restart=false){
   const s=socket;if(!s)return;
   if(transportReady)lobbyMetrics?.disconnect();
   transportReady=false;
   if(!beginRecovery(reason)||s!==socket)return;
   record('reconnecting',{reason});
   if(restart){
     restartingTransport=true;
     try{s.disconnect()}catch{stop('connect_error');return}finally{restartingTransport=false}
   }
   if(s===socket&&(restart||!s.active)){try{s.connect()}catch{stop('connect_error')}}
 }
 function boardRecovered(){
   if(!boardRecovery||!transportReady||busy)return;
   clearBoardRecovery();online=true;connecting=false;lastPing=Date.now();fault='';
   board=new vendor.AutoscoringBoard();cal=null;retiredCal=new Set();lastCapture=null;clearTurn();recoveryArm=true;
   recoveryHealthyAt=BigInt(Date.now())*1000000n;
   record('board_recovered_requires_start',{autoEligible:recoveryAutoState!==null});sync()
 }
 function recordIdentity(){if(identityLogged||typeof args.logIdentity!=='function')return;try{const info=args.logIdentity();if(!info?.opponent||!info?.game||/^(motstander|opponent|spiller(?: [12])?|player(?: [12])?|venter|waiting)$/i.test(String(info.opponent).trim()))return;identityLogged=true;record('match_context',{opponent:String(info.opponent).slice(0,100),game:String(info.game).slice(0,40),matchId:String(info.matchId||'').slice(0,64),mode:mode.startsWith('tournament')?'tournament':'online'})}catch{}}
 const archiveNotice=document.createElement('p');archiveNotice.setAttribute('role','status');archiveNotice.hidden=true;details.querySelector('.seer-compact-content').append(archiveNotice);
 let archive=null,archiveId=null,archiveEnabled=account.isOwner!==false,autoAttempted=false;
 function archiveFailure(){archiveNotice.hidden=false;archiveNotice.textContent=tr('Automatisk logglagring er ikke tilgjengelig. Bruk Lagre logg før du forlater kampen.','Automatic log saving unavailable. Use Save log before leaving the match.')}
 try{if(archiveEnabled){archive=root.indexedDB?Core.createPersistentLogArchive(root.localStorage,account.userId,root.indexedDB,{onFailure:archiveFailure}):Core.createLogArchive(root.localStorage,account.userId);archiveId=archive.newSession(mode,Array.from(root.crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''))}}catch{archiveFailure()}
 // Browser-local timings use a monotonic clock, independent of the SEER/API clock.
 const clock=()=>root.performance?.now?.()??Date.now();
 const roundMs=n=>Math.round(Math.max(0,n)*100)/100;
 let perf=null,lobbyMetrics=null;
 function measured(key,fn){const sample=perf;if(!sample)return fn();const start=clock();try{return fn()}finally{sample[key]=(sample[key]||0)+clock()-start}}
 const record=(event,extra={})=>measured('logMs',()=>{const entry={at:new Date().toISOString(),event,...extra};if(account.isOwner===false&&log.length>=500)log.shift();log.push(entry);const stored=!!(archiveEnabled&&archive&&measured('archiveMs',()=>archive.append(archiveId,log.length,entry)));if(archiveEnabled&&!stored)archiveFailure();return stored});
 function finishPerf(sample){
   const handlerMs=roundMs(clock()-sample.start);
   const metrics={throwId:sample.throwId,decision:sample.decision,receivedAt:sample.receivedAt,
     parseMs:roundMs(sample.parseMs||0),helperMs:roundMs(sample.helperMs||0),
     logMs:roundMs(sample.logMs||0),archiveMs:roundMs(sample.archiveMs||0),
     syncMs:roundMs(sample.syncMs||0),previewMs:roundMs(sample.previewMs||0),handlerMs,
     debug:sample.debug,...(sample.apiEndNs?{apiEndNs:sample.apiEndNs}:{}),
     ...(sample.domAt!=null?{receiveToDomMs:roundMs(sample.domAt-sample.start)}:{})};
   // Write the timing record outside the measured interval. No new waits in scoring.
   record('score_perf',metrics);
   if(sample.occupied&&!sample.invalidTiming&&sample.decision!=='duplicate')lobbyMetrics?.sample(sample.timing,handlerMs);
 }
 const normal=document.createElement('button');normal.type='button';normal.className='outline';normal.textContent=tr('Vanlig SEER','Standard SEER');$('saManual').before(normal);
 normal.onclick=()=>{if(stopped||socket||connecting||busy)return;if(choose(account,'legacy'))root.location.reload()};
 const start=$('saResume'),disconnect=$('saManual'),arm=$('saRearm'),finish=$('saEnd'),send=$('saSaveEdit'),download=$('saLog');
 const zero=$('saZero');let zeroPending=false;
 const canZero=()=>localMode&&online&&valid()&&phase==='capture'&&boardReady&&!collecting&&!busy&&!picker&&!board?.getTurn()?.dartsDetected&&!overrides.some(Boolean);
 zero.onclick=async()=>{if(!canZero()||zeroPending)return;const n=ticket,expected=turn;zeroPending=true;sync();try{const ok=await Core.confirmDialog(tr('Registrere tre bom?','Record three misses?'),{title:tr('Bekreft bom','Confirm misses'),confirmText:tr('Registrer','Submit'),cancelText:tr('Avbryt','Cancel')});if(!ok||ticket!==n||turn!==expected||!canZero())return;overrides=['MISS','MISS','MISS'];review(board.getTurn(),true);record('manual_misses');await submit('manual')}finally{zeroPending=false;sync()}};
 const history=document.createElement('a');history.className='outline';history.href='./owner-seer-log.html';history.target='_blank';history.rel='noopener';history.textContent=tr('SEER-historikk','SEER history');download.after(history);
 const debug=document.createElement('button');debug.id='saHelperDebug';debug.type='button';debug.className='outline';history.after(debug);
 function showDebug(){debug.textContent=debugEnabled?tr('Debug: på','Debug: on'):tr('Debug: av','Debug: off');debug.setAttribute('aria-pressed',String(debugEnabled));debug.title=tr('Detaljerte algoritmebeslutninger lagres kun i SEER-loggen på denne enheten.','Detailed algorithm decisions are stored only in the SEER log on this device.');debug.disabled=!!vendor&&typeof vendor.setLogger!=='function'}
 debug.onclick=()=>{if(account.isOwner===false||stopped||debug.disabled)return;debugEnabled=!debugEnabled;showDebug();record('debug_mode',{enabled:debugEnabled});sync()};showDebug();history.hidden=debug.hidden=account.isOwner===false;
 start.textContent=account.isOwner===false?tr('Koble til SEER','Connect SEER'):tr('Koble til Payload Helper','Connect Payload Helper');start.onclick=()=>{args.onScoringMode?.('seer');void connect()};
 disconnect.onclick=()=>{args.onScoringMode?.('manual');stop('manual_disconnect')};
 let confirmationPending=false;
 async function confirmAction(message,title,validAction,action){
   if(confirmationPending)return;confirmationPending=true;
   try{if(await Core.confirmDialog(message,{title,confirmText:tr('Bekreft','Confirm'),cancelText:tr('Avbryt','Cancel')})&&validAction())action()}finally{confirmationPending=false;sync()}
 }
 // START itself is the player's empty-board confirmation. Keep all state
 // guards, but do not require a second confirmation for the same action.
 arm.textContent=tr('Start!','Start!');arm.title=tr('Start når skiven er helt tom.','Start when the board is completely empty.');
 arm.onclick=()=>{const c=context(),n=ticket,canArm=()=>online&&!busy&&!confirmationPending&&phase==='waiting'&&!!c&&context()?.state===c.state&&c.state!==lastSubmitted&&!collecting&&ticket===n&&(!boardReady||recoveryArm);
   if(!canArm())return;
   recoveryArm=false;recoveryAutoState=null;recoveryHealthyAt=null;cancelCandidate(true);recoverReady=false;calBoundary=false;board.clear({keepLastReset:true});boardReady=true;armTurn(c,'manual');sync()
 };
 finish.textContent=tr('Avslutt runden manuelt','End visit manually');finish.onclick=()=>{const n=ticket,expected=turn,signature=JSON.stringify(shown()),canFinish=()=>phase==='capture'&&valid()&&!busy&&!collecting&&!picker&&ticket===n&&turn===expected&&signature===JSON.stringify(shown());
   if(!canFinish())return;void confirmAction(tr('Er alle pilene tatt ut?','Are all darts removed?'),tr('Avslutte runden?','End visit?'),canFinish,()=>review(board.getTurn(),true))};
 send.textContent=tr('Bekreft og registrer score','Confirm and submit score');send.onclick=()=>void submit('manual');
 // Place confirmation in the existing clickable HUD, not the collapsed settings.
 $('saFooter').querySelector('.seer-compact-actions').append(finish,send);
 const selects=[0,1,2].map(i=>$('saDart'+i));
 const shown=()=> (phase==='review'?(pending||['','','']):current()).map((h,i)=>overrides[i]||h||'');
 function closePicker(){picker=null;if(dialog.open)dialog.close()}
 for(let i=0;i<3;i++)$('saTile'+i).onclick=()=>{if(!valid()||busy||!['capture','review'].includes(phase)||collecting&&phase==='capture')return;cancelAuto();picker={i,turn};$('saPickerTitle').textContent=tr('Korriger pil ','Correct dart ')+(i+1);for(const b of dialog.querySelectorAll('[data-hit]'))b.setAttribute('aria-pressed',String(b.dataset.hit===shown()[i]));dialog.showModal()};
 $('saPickerClose').onclick=closePicker;dialog.addEventListener('cancel',e=>{e.preventDefault();closePicker()});dialog.addEventListener('close',()=>{picker=null;sync()});dialog.addEventListener('click',e=>{const b=e.target.closest('[data-hit]');if(!b||!picker)return;if(valid()&&picker.turn===turn&&!busy&&['capture','review'].includes(phase)){if((checkoutLock===turn||bustLock===turn)&&b.dataset.hit!==shown()[picker.i]){terminalEdited=true;handUncertain=true;autoReview=false;record('terminal_lock_edited',{dart:picker.i+1,hit:b.dataset.hit})}overrides[picker.i]=b.dataset.hit;feedbackExplicit[picker.i]=true;record('correction_selected',{dart:picker.i+1,hit:b.dataset.hit});}closePicker();sync()});
 function downloadLog(){if(stopped||!log.length)return;recordIdentity();const a=document.createElement('a');const data={format:'dartarena-seer-helper-'+mode+'-native-v1',dartArenaVersion,vendorVersion:'0.1.3',vendorCommit:'4256da00aa0bafa38241a83f5cb6935450c7e533',events:log};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=url;a.download=Core.logFilename(data,'seer-helper-'+mode+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 download.onclick=downloadLog;
 element.addEventListener('keydown',e=>e.stopPropagation());element.hidden=false;
 function valid(){return !!turn&&context()?.state===turn}
 function current(){return board?.getTurn()?.darts.map(label)||['','','']}
 function cancelAuto(){if(autoTimer!==null){clearTimeout(autoTimer);autoTimer=null}}
 function armTurn(c,reason){if(!boardReady||collecting||!c||c.state===lastSubmitted||busy||phase!=='waiting')return;handCutoff=null;handUncertain=false;checkoutLock=null;bustLock=null;terminalEdited=false;turn=c.state;phase='capture';pending=null;overrides=['','',''];feedbackEvidence=null;feedbackExplicit=[false,false,false];autoReview=false;if(mode==='local-rival')try{root.DartArenaRivalMap?.observe(turn,null)}catch{}record('armed',{rest:c.rest,stage:c.stage,reason})}
 function clearTurn({preserveReset=false,preserveBoard=false}={}){feedbackEvidence=null;feedbackExplicit=[false,false,false];calPrior=null;clearResetHold();handCutoff=null;handUncertain=false;checkoutLock=null;bustLock=null;terminalEdited=false;cancelAuto();cancelCandidate(!preserveReset);closePicker();overrides=['','',''];turn=null;pending=null;autoReview=false;calBoundary=false;phase=online?'waiting':'idle';if(!preserveReset){boardReady=false;collecting=false;if(!preserveBoard){recoverReady=false;recoverAfter=null;if(board)board.clear({keepLastReset:true})}}selects.forEach(s=>s.value='')}
 // A scoring revision (e.g. a remote correction) is not a physical board event.
 // Preserve only an already verified, completely empty capture boundary.
 // Never carry over a partial visit, a pending review, or a recovery state.
 function resetChangedTurn(){
   const wasCollecting=collecting;
   const preserve=phase==='capture'&&boardReady&&!collecting&&!busy&&!picker&&!confirmationPending&&!zeroPending&&!calBoundary&&!calPrior&&!handUncertain&&!resetHold&&!candidate&&!pending&&!overrides.some(Boolean)&&board?.getTurn()?.dartsDetected===0;
   record('turn_changed',{emptyBoundaryPreserved:preserve});
   clearTurn({preserveReset:preserve});collecting=wasCollecting;
   if(preserve&&!recoveryArm){const c=context();if(c&&c.state!==lastSubmitted)armTurn(c,'revision_empty_board')}
 }
 function resolved(c){if(!c)return null;const all=shown().map(h=>h||null),r=resolveResult(c,all,all.map(Boolean),false);return r&&!r.assumed?.length&&r.hits.every((h,i)=>all[i]===h)&&!all.slice(r.hits.length).some(h=>h&&h!=='MISS')?r:null}
 function lockCheckoutOnRemoval(){
   if(checkoutLock||phase!=='capture'||!valid()||busy||calBoundary||handUncertain)return;
   const c=context(),r=resolved(c),physical=board.getTurn();
   if(r?.p?.kind!=='checkout'||r.hits.length>=3||physical.darts.slice(r.hits.length).some(d=>d.detected&&label(d)!=='MISS'))return;
   checkoutLock=turn;
   record('checkout_locked',{rest:c.rest,hits:r.hits.slice(),reason:'hand_detected'});
 }
 function lockBust(){
   if(bustLock||checkoutLock||terminalEdited||phase!=='capture'||!valid()||busy||calBoundary||handUncertain)return;
   const c=context(),r=resolved(c),physical=board.getTurn();
   if(!Number.isInteger(c.rest)||r?.p?.kind!=='bust'||r.hits.length>=3||physical.darts.slice(r.hits.length).some(d=>d.detected&&label(d)!=='MISS'))return;
   bustLock=turn;
   record('bust_locked',{rest:c.rest,hits:r.hits.slice(),reason:'terminal_bust'});
 }
 function scheduleAuto(){if(!online||busy||picker||phase!=='review'||!valid()||!autoReview||!boardReady||collecting||!resolved(context())){cancelAuto();return}if(autoTimer!==null)return;const expected=turn,n=ticket;autoTimer=setTimeout(()=>{autoTimer=null;if(ticket===n&&turn===expected&&valid()&&autoReview&&boardReady&&!collecting&&!picker)void submit('auto_reset')},0)}
 function stop(reason='stopped'){cancelAccessWatch();cancelAccessWatch=()=>{};clearBoardRecovery();recoveryArm=false;recoveryFloor=null;recoveryAutoState=null;recoveryHealthyAt=null;transportReady=false;autoAttempted=true;fault=Core.connectionFault(reason,tr)||(['manual_disconnect','match_reset','page_left'].includes(reason)?'':tr('SEER stoppet: ','SEER stopped: ')+reason);ticket++;const old=socket;socket=null;connecting=false;online=false;if(['disconnect','connect_error','heartbeat_timeout','join_refused'].includes(reason))lobbyMetrics?.disconnect();lobbyMetrics?.close();lobbyMetrics=null;clearTurn();if(old)Core.closeSocket(old);layout(busy,false);renderPreview?.(null);record(reason);sync()}
 function review(t,manual=false){if(!valid())return;manual=manual||terminalEdited;closePicker();pending=t.darts.map(label);
   feedbackEvidence=t.darts.map(d=>({hit:label(d),captureId:d?.payload?.[0]?.id||null}));
   // A verified reset ends the visit. Unobserved slots are presumed misses
   // (e.g. bounce-outs), but a detected dart with an unknown hit is not a miss.
   // Never infer misses on manual end or across a calibration boundary.
   if(!manual&&!calBoundary&&!handUncertain&&t.dartsDetected>0&&t.darts.every((d,i)=>!d.detected||pending[i]||overrides[i])){
     const assumed=[];
     pending=pending.map((h,i)=>{if(h||overrides[i]||t.darts[i].detected)return h;assumed.push(i+1);return 'MISS'});
     if(assumed.length)record('unobserved_darts_as_miss',{slots:assumed,reason:'verified_reset'});
   }
   phase='review';autoReview=!manual;selects.forEach((s,i)=>s.value=pending[i]||'');record('visit_review',{proposal:pending,manual});sync()
 }
 async function submit(reason){
  if(!online||busy||picker||calBoundary||phase!=='review'||!valid()||reason==='auto_reset'&&(!autoReview||!boardReady||collecting))return;
  const c=context(),id=turn,token=ticket,r=resolved(c);
  if(!r){status.textContent=tr('Kontroller alle kast. Velg BOM for manglende piler.','Check all darts. Select MISS for missing darts.');return}
  cancelAuto();busy=true;lastSubmitted=id;const proposal=pending?.slice(),submitStart=clock();
  let feedback=null,feedbackRef=null,visitEvidence=null;
  // No network call or user prompt on the scoring path. Only a successful
  // committed visit may produce an optional, locally archived report.
  try{if(account.isOwner!==false&&feedbackEvidence){const reportId=Array.from(root.crypto.getRandomValues(new Uint8Array(6))).reduce((n,b)=>n*256+b,0);if(reportId>0){feedback=Core.buildScoreFeedback(account.board,reportId,feedbackEvidence,r.hits,feedbackExplicit);if(localMode&&['local-x01','local-rival','tournament-rival'].includes(mode)&&feedbackEvidence.some(e=>e?.hit&&typeof e.captureId==='string'&&e.captureId.startsWith(account.board+'_'))){feedbackRef=reportId;visitEvidence={evidence:feedbackEvidence.map(e=>({...e})),explicit:feedbackExplicit.slice(),hits:r.hits.slice()}}}}}catch{}sync();const commitStart=clock();let ok=false;try{ok=await commit(id,r.hits,feedbackRef)===true}catch(e){record('commit_error',{message:String(e)})}finally{const commitMs=roundMs(clock()-commitStart);busy=false;record('visit_confirmed',{accepted:ok,proposal,hits:r.hits,rest:c.rest,stage:c.stage,reason,commitMs,submitMs:roundMs(clock()-submitStart)});if(ok&&token===ticket&&!stopped&&archiveEnabled){try{if(feedbackRef&&visitEvidence){feedbackVisits.set(feedbackRef,visitEvidence);if(feedbackVisits.size>64)feedbackVisits.delete(feedbackVisits.keys().next().value)}if(feedback)record('feedback_candidate',{report:feedback})}catch{}}if(token===ticket){if(ok){
      const keepReset=reason==='auto_reset'||autoReview||boardReady;
      // Keep the vendor's known dart positions after a confirmed manual visit.
      const keepBoard=!keepReset&&board.getTurn().dartsDetected>0;
      clearTurn({preserveReset:keepReset,preserveBoard:keepBoard});
      recoverReady=keepBoard;recoverAfter=keepBoard?lastCapture:null;
    }else stop('commit_rejected')}sync()}
 }
 function sync(){return measured('syncMs',syncPanel)}
 function syncPanel(){if(stopped)return;
  if(localMode&&!autoAttempted&&!busy&&!socket&&!connecting&&account.defaultEnabled&&context()){
    autoAttempted=true;const n=ticket;queueMicrotask(()=>{if(!stopped&&ticket===n&&!socket&&!connecting&&context())void connect()});
  }
  if(online&&!busy&&turn&&!valid())resetChangedTurn();
  if(candidate&&context()?.state!==candidate.state)cancelCandidate(true);
  if(online&&Date.now()-lastPing>35000){transportLost('heartbeat_timeout',true);return}
  const c=context();if(online&&!recoveryArm&&!busy&&phase==='waiting'&&boardReady&&!collecting&&c&&c.state!==lastSubmitted){armTurn(c,'verified_reset');if(phase==='capture'&&board.getTurn().dartsDetected>0)boardReady=false;}const active=online&&valid()&&['capture','review'].includes(phase);layout(busy||!boardRecovery&&!recoveryArm&&(online||connecting),!boardRecovery&&!recoveryArm&&!!socket);
  normal.hidden=account.isOwner===false||!!account.scoreEngine||!!socket||connecting;normal.disabled=busy;start.hidden=!!socket||connecting;start.disabled=busy;disconnect.hidden=!socket&&!connecting;disconnect.disabled=busy;
  arm.hidden=!online||phase!=='waiting'||!c||c.state===lastSubmitted||(boardReady&&!recoveryArm)||collecting;arm.disabled=busy;finish.hidden=!active||phase!=='capture'||collecting;finish.disabled=busy||!!picker;send.hidden=!active||phase!=='review'||(autoReview&&boardReady&&!collecting&&!!resolved(c));send.disabled=busy||!!picker||calBoundary||!resolved(c);download.disabled=!log.length;
  zero.hidden=!canZero();zero.disabled=zeroPending;
  $('saFooter').classList.toggle('seer-initial-start',!arm.hidden);
  const h=shown().map(x=>x||null),names=h.map(v=>v==='D25'?'BULL':v==='S25'?'25':v==='MISS'?tr('BOM','MISS'):v||'–');
  $('saLiveDarts').hidden=!active;$('saCompactHits').textContent=names.join(' · ');$('saTotal').hidden=!showTotal(c);$('saLiveTotal').hidden=!showTotal(c);const total=h.reduce((n,v)=>n+(Core.points(v)||0),0);$('saTotal').textContent=active&&h.some(Boolean)?total+' P':'–';$('saLiveTotal').textContent=h.some(Boolean)?total+' P':'';
  for(let i=0;i<3;i++){$('saTileHit'+i).textContent=names[i];$('saTile'+i).disabled=!active||busy||collecting&&phase==='capture';$('saTile'+i).dataset.corrected=String(!!overrides[i]);selects[i].value=h[i]||''}
  measured('previewMs',()=>renderPreview?.(active?{context:c,hits:h,tracked:h.map(Boolean)}:null));
  Core.renderConnectionStatus($('saConnection'),tr,{connected:online,connecting,hasData:online,ready:active&&!collecting,fault});
  status.textContent=busy?tr('Registrerer…','Saving…'):connecting?tr('Kobler til…','Connecting…'):!online?boardRecovery?tr('SEER gjenoppkobles – manuell scoring aktiv.','Recovering SEER – manual scoring active.'):fault||tr('Manuell scoring aktiv.','Manual scoring active.'):!c?tr('Venter på din tur','Waiting for your turn'):phase==='waiting'?(recoveryArm?tr('SEER tilbake – tøm skiven og trykk Start!','SEER restored – clear the board and press Start!'):tr('Venter på tom skive','Waiting for empty board')):phase==='review'?(calBoundary?tr('SEER rekalibrert – ta ut pilene og kontroller runden.','SEER recalibrated – remove darts and review the visit.'):autoReview&&boardReady&&!collecting&&resolved(c)?tr('Registrerer runden automatisk …','Submitting visit automatically …'):tr('Kontroller uavklarte piler','Check unresolved darts')):collecting?tr('Piluttak – venter på reset','Collecting – waiting for reset'):tr('Klar for kast','Ready for throws');
  if(perf)perf.domAt=clock();
  scheduleAuto();
 }
 async function connect(){if(stopped||socket||connecting||busy)return;autoAttempted=true;const n=++ticket;fault='';connecting=true;sync();try{
   const A=root.DartArenaSeerAccount;const a=await (A.loadPlayer||A.load)();if(n!==ticket||stopped)return;if(!a?.board||a.userId!==account.userId)throw Error('SEER access required');
   await Core.loadDependencies();if(n!==ticket||stopped)return;
   vendor=await loadVendor();if(n!==ticket||stopped)return;showDebug();
   lobbyMetrics?.close();lobbyMetrics=Core.createLobbyMetrics(account.userId,mode);
   board=new vendor.AutoscoringBoard();seen=new Set();cal=null;retiredCal=new Set();lastCapture=null;recoverAfter=null;lastSubmitted=null;recoveryFloor=null;transportReady=false;const s=Core.createSocket();socket=s;
   cancelAccessWatch=Core.watchPlayerAccess(db,a,()=>{if(socket===s)stop('access_revoked')});
   s.on('connect',()=>{if(s!==socket)return;transportReady=true;online=!boardRecovery;connecting=false;lastPing=Date.now();clearTurn();details.open=boardRecovery;Core.join(s,a.board);recordIdentity();record('connected',{dartArenaVersion});sync()});
   s.on('ping',()=>{if(s===socket&&transportReady)lastPing=Date.now()});
   s.on('board_status',input=>{
     if(s!==socket||!transportReady)return;
     const st=Core.readBoardStatus(input);if(!st)return;
     // Slow response is not a device fault. Some relays omit the problems list.
     // This establishes connectivity only; scoring remains guarded by Start or a fresh verified reset.
     const recoveryEligible=!st.fault&&st.connected===true&&(st.ready||st.slow&&st.lastCalibrationAt!==null&&(st.problemCount===0||st.problemCount===null));
     lobbyMetrics?.status(st.status);record('board_status',{status:st.status,fault:st.fault,connected:st.connected,slow:st.slow,lastCalibrationAt:st.lastCalibrationAt,ready:st.ready,problemCount:st.problemCount,recoveryEligible});
     if(st.fault)boardFault(st.fault);else if(boardRecovery&&recoveryEligible)boardRecovered()
   });
   // Socket transport and physical board share the same recovery deadline.
   s.on('disconnect',()=>{if(s===socket&&!restartingTransport)transportLost('disconnect')});
   s.on('connect_error',()=>{if(s===socket&&!boardRecovery)stop('connect_error')});
   s.on('calibration-successfully',input=>{
     if(s!==socket||!transportReady)return;
     let data;try{data=typeof input==='string'?vendor.parsePayload(input):input}catch{}
     const time=typeof data?.time==='number'&&Number.isFinite(data.time)?data.time:null;
     const lastCalibrationTime=typeof data?.last_calibration_time==='number'&&Number.isFinite(data.last_calibration_time)?data.last_calibration_time:null;
     record('calibration-successfully',{calibrationId:typeof data?.calibration_id==='string'?data.calibration_id:null,time,lastCalibrationTime});
     // The success notification is diagnostic: only a score payload can switch
     // the scoring generation. The server may replay this event on join.
   });
   s.on('join_refused',()=>{if(s===socket)stop('join_refused')});
   for(const e of ['calibration-failed','board-calibration-error'])s.on(e,()=>{if(s===socket&&transportReady)boardFault(e)});
   s.on('hand_detected',input=>{
     if(s!==socket||!online||recoveryArm)return;
     const stamp=handCapture(input),lastReset=nsStamp(board.lastResetTime);
     if(stamp!==null&&lastReset!==null&&stamp<=lastReset){record('hand_ignored_outdated',{captureTime:String(stamp)});return}
     if(!collecting)handCutoff=stamp;
     else if(handCutoff!==null&&stamp!==null&&stamp<handCutoff)handCutoff=stamp;
     cancelCandidate(true);collecting=true;boardReady=false;cancelAuto();
     if(phase==='capture'&&valid())closePicker();
     lockCheckoutOnRemoval();
     record('hand_detected',{collecting,captureTime:stamp===null?null:String(stamp),cutoff:handCutoff===null?null:String(handCutoff)});sync()
   });
   s.on('score',input=>{if(s!==socket||!online)return;const sample={start:clock(),receivedAt:new Date().toISOString(),debug:debugEnabled,decision:'error'};perf=sample;lastPing=Date.now();let trace=null;try{
     const p=measured('parseMs',()=>typeof input==='string'?vendor.parsePayload(input):structuredClone(input));if(!Array.isArray(p)||!p[0]?.id||!p[1]?.time)throw Error('Invalid payload');const raw=measured('parseMs',()=>structuredClone(p));const throwId=p[0].id;
     sample.throwId=throwId;sample.timing=p[1].time;sample.occupied=p.slice(2).some(o=>o?.dx||o?.dy);sample.invalidTiming=p[1].has_calibration_error===true;sample.apiEndNs=nsStamp(p[1].time.api_end_time)?.toString();
     if(seen.has(throwId)){sample.decision='duplicate';return}seen.add(throwId);if(seen.size>2048)seen.delete(seen.values().next().value);
     const meta=p[1],stamp=captureStamp(p),nextCal=meta.calibration_id;
     if(recoveryArm){
       if(meta.has_calibration_error===true){recoveryAutoState=null;boardFault('calibration_error');return}
       const c=context(),fresh=newer(stamp,recoveryFloor)&&recoveryHealthyAt!==null&&stamp!==null&&stamp>=recoveryHealthyAt;
       if(recoveryAutoState!==null&&c?.state!==recoveryAutoState)recoveryAutoState=null;
       if(fresh&&sample.occupied)recoveryAutoState=null;
       if(recoveryAutoState!==null&&fresh&&!sample.occupied&&!busy&&measured('helperMs',()=>board.isReset(p))&&!measured('helperMs',()=>board.isTooOld(p))&&measured('helperMs',()=>board.addPayload(p)).type==='reset'){
         recoveryArm=false;recoveryAutoState=null;recoveryHealthyAt=null;recoveryFloor=stamp;lastCapture=stamp;cal=nextCal??null;boardReady=true;
         sample.decision='recovery_verified_reset';record('score',{throwId,decision:sample.decision});sync();return
       }
       if(newer(stamp,recoveryFloor))recoveryFloor=stamp;sample.decision='recovery_waiting_start';record('score',{throwId,decision:sample.decision});return
     }
     if(recoveryFloor!==null&&!newer(stamp,recoveryFloor)){sample.decision='recovery_outdated';record('score',{throwId,decision:sample.decision});return}
     if(measured('helperMs',()=>board.isOutdated(p))||nextCal!=null&&retiredCal.has(nextCal)){
       sample.decision='outdated';record('score',{throwId,payload:raw,decision:'outdated',proposal:pending??current()});return
     }
     if(meta.has_calibration_error===true){record('calibration_fault',{throwId,previousCalibrationId:cal,nextCalibrationId:nextCal,calibrationError:true});boardFault('calibration_error');return}
     if(cal!=null&&nextCal!=null&&cal!==nextCal){
       if(!newer(stamp,lastCapture)||measured('helperMs',()=>board.isTooOld(p))&&!measured('helperMs',()=>board.isReset(p))){
         sample.decision='outdated_calibration';record('score',{throwId,payload:raw,decision:'outdated_calibration',proposal:pending??current()});return
       }
       record('calibration_changed',{throwId,previousCalibrationId:cal,nextCalibrationId:nextCal,reloaded:meta.is_calibration_reloaded});
       retiredCal.add(cal);clearResetHold();cancelCandidate(true);recoverReady=false;recoverAfter=null;
       const active=!busy&&valid()&&['capture','review'].includes(phase);
       const physical=board.getTurn(),known=shown();
       const normalReload=meta.is_calibration_reloaded===1||meta.is_calibration_reloaded===true;
       if(active&&phase==='review'){
         // A completed review is already bound to this game token. Don't
         // replace its proposal or turn an automatic review into a manual one.
         record('calibration_review_preserved',{throwId,autoReview});
       }else if(active&&(physical.dartsDetected>0||overrides.some(Boolean))&&resolved(context())){
         // The already resolved visit is immutable across calibration maps.
         // Wait for a real reset, then submit it automatically, even if this
         // notification is the first packet using the new calibration.
         cancelAuto();calPrior=null;calBoundary=true;boardReady=false;collecting=true;
         review(physical,false);
         record('calibration_complete_visit_preserved',{throwId,proposal:known});
       }else if(active&&normalReload){
         // The documented silent reload keeps scoring live. Leave physical
         // matching to the unmodified vendor engine. Preserve known hit labels
         // as a guard; if the engine contradicts them, require a real review.
         calPrior=known.map((h,i)=>calPrior?.[i]||h||'');
         record('calibration_continued',{throwId,proposal:known});
       }else if(active&&(physical.dartsDetected>0||overrides.some(Boolean))){
         // Unexpected generation changes with unresolved darts are not safe
         // to guess. Preserve existing darts and wait for verified reset.
         cancelAuto();autoReview=false;calBoundary=true;boardReady=false;collecting=true;
         review(physical,true);
       }else{
         const wasReady=boardReady;
         board.clear({keepLastReset:true});if(!active)boardReady=wasReady&&!collecting;
       }
     }
     if(nextCal!=null)cal=nextCal;
     if(newer(stamp,lastCapture))lastCapture=stamp;
     if(!busy&&turn&&!valid())resetChangedTurn();
     if(debugEnabled&&typeof vendor.setLogger==='function'){trace=Core.createDebugTrace();vendor.setLogger(trace.log)}
     let decision='inactive';
     if(measured('helperMs',()=>board.isOutdated(p)))decision='outdated';
     else if(measured('helperMs',()=>board.isReset(p))){
       if(candidate&&context()?.state!==candidate.state)cancelCandidate(true);
       const applyReset=frame=>{
         const u=measured('helperMs',()=>board.addPayload(frame));
         if(u.type==='reset'){
           cancelCandidate();recoverReady=false;recoverAfter=null;calBoundary=false;calPrior=null;
           collecting=false;boardReady=true;handCutoff=null;
           if(phase==='capture'&&valid()&&!busy){if(u.endedTurn.dartsDetected>0||overrides.some(Boolean))review(u.endedTurn);else pending=null}
         }
         return u.type;
       };
       const n=board.getTurn().dartsDetected;
       const terminalLocked=!!turn&&(checkoutLock===turn||bustLock===turn)&&!terminalEdited&&!handUncertain&&!!resolved(context());
       if(phase==='capture'&&valid()&&!busy&&!calBoundary&&!terminalLocked&&n>0&&n<3&&stamp!==null){
         // Only incomplete, non-terminal visits wait briefly: a reset may overtake the last
         // scoring frame. Keep the earliest valid reset as the visit boundary.
         if(!resetHold){
           resetHold={p,stamp,turn,ticket};collecting=true;boardReady=false;
           resetTimer=setTimeout(()=>{
             const q=resetHold;clearResetHold();
             if(!q||!online||busy||phase!=='capture'||!valid()||turn!==q.turn||ticket!==q.ticket)return;
             const result=applyReset(q.p);record('reset_finalized',{throwId:q.p[0].id,decision:result,uncertain:handUncertain});sync();
           },800);
         }else if(stamp<resetHold.stamp){resetHold.p=p;resetHold.stamp=stamp}
         decision='reset_buffered';
       }else if(resetHold){decision='reset_buffered'}
       else decision=applyReset(p);
     }
     else if(calBoundary){decision='calibration_review_waiting_reset'}
     else if(phase==='waiting'&&recoverReady&&!busy&&context()?.state&&context().state!==lastSubmitted&&newer(stamp,recoverAfter)&&!measured('helperMs',()=>board.isTooOld(p))){
       const c=context();
       // A manually confirmed visit, authoritative next turn and new dart
       // are prerequisites. Give a delayed reset a short chance to arrive.
       if(!candidate&&measured('helperMs',()=>board.isNewTurnWithoutReset(p))){
         candidate={state:c.state,first:p,stamp,extra:[]};
         measured('helperMs',()=>board.ignorePayload(p,{carryOver:true}));decision='awaiting_late_reset';
         candidateTimer=setTimeout(()=>{
           const q=candidate;cancelCandidate();
           if(!q||!online||busy||phase!=='waiting'||!recoverReady||context()?.state!==q.state){board?.clear({keepLastReset:true});recoverReady=false;boardReady=false;sync();return}
           board.startTurnWithoutReset(q.first);for(const frame of q.extra)measured('helperMs',()=>board.addPayload(frame));
           recoverReady=false;recoverAfter=null;collecting=false;boardReady=true;armTurn(context(),'vendor_missing_reset');
           boardReady=false;record('missing_reset_recovered',{throwId:q.first[0].id});sync();
         },350);
       }else if(candidate&&candidate.state===c.state&&newer(stamp,candidate.stamp)&&candidate.extra.length<8){
         candidate.extra.push(p);candidate.stamp=stamp;measured('helperMs',()=>board.ignorePayload(p,{carryOver:true}));decision='awaiting_late_reset';
       }else{measured('helperMs',()=>board.ignorePayload(p,{carryOver:false}));decision='waiting_reset'}
     }
     else if(bustLock===turn&&bustLock&&phase==='capture'&&valid()&&!busy){
       // A legally terminated bust cannot gain another scoring dart. Keep
       // the current proposal until a verified reset; correction stays manual.
       measured('helperMs',()=>board.ignorePayload(p,{carryOver:false}));decision='bust_locked_ignored';
     }
     else if(collecting){
       // Arrival order is not capture order. Only accept a proven pre-hand
       // frame for this same active visit, never a post-reset frame.
       const preReset=!resetHold||stamp!==null&&stamp<resetHold.stamp;
       if(checkoutLock&&checkoutLock===turn&&phase==='capture'&&valid()&&!busy){
         measured('helperMs',()=>board.ignorePayload(p,{carryOver:false}));decision='checkout_locked_ignored';
       }else if(phase==='capture'&&valid()&&!busy&&preReset&&beforeHand(p,stamp)&&!measured('helperMs',()=>board.isTooOld(p))){
         decision=measured('helperMs',()=>board.addPayload(p)).type;
         record('late_pre_hand_score',{throwId,captureTime:String(stamp),handCutoff:String(handCutoff),decision});
         lockCheckoutOnRemoval();
       }else{
         if(phase==='capture'&&valid()&&!busy&&!measured('helperMs',()=>board.isTooOld(p))&&possibleUnseenDart(p)){
           handUncertain=true;record('unobserved_dart_uncertain',{throwId,reason:preReset?'hand_timing_or_removal':'after_reset'});
         }
         measured('helperMs',()=>board.ignorePayload(p,{carryOver:false}));decision='hand_ignored';
       }
     }else if(phase==='capture'&&valid()&&!busy){
       boardReady=false;
       // Vendor addPayload already applies its own age and reset checks.
       decision=measured('helperMs',()=>board.addPayload(p)).type;
     }else{
       // The game host owns turn identity. Non-scoring frames must never
       // become darts for a different player or an outstanding commit.
       measured('helperMs',()=>board.ignorePayload(p,{carryOver:false}));
       if(!measured('helperMs',()=>board.isTooOld(p))){boardReady=false;cancelAuto();
         if(phase==='review'&&!busy){autoReview=false;record('auto_review_cancelled',{throwId})}
       }
     }
     // A normal reload is not an error. But a changed previously resolved
     // dart is genuinely ambiguous, and must never be silently overwritten.
     if(calPrior&&phase==='capture'&&valid()&&!busy&&decision==='update'){
       const observed=current();
       if(calPrior.some((h,i)=>h&&!overrides[i]&&h!==observed[i])){
         const before=calPrior;calPrior=null;
         overrides=overrides.map((h,i)=>h||before[i]||'');
         cancelAuto();calBoundary=true;boardReady=false;collecting=true;
         review(board.getTurn(),true);
         record('calibration_hit_conflict',{throwId,before,observed});
       }
     }
     if(mode==='local-rival'&&decision==='update')try{root.DartArenaRivalMap?.observe(turn,raw[1]?.has_calibration_error?null:raw[1]?.dart_estimation)}catch{}
     if(decision==='update')lockBust();
     sample.decision=decision;const proposal=pending??current();
     if(trace)vendor.setLogger(null);
     record('score',{throwId,payload:raw,decision,proposal,...(trace?{debug:trace.finish()}:{})});sync();
   }catch(e){if(trace)vendor.setLogger(null);record('payload_error',{message:String(e),...(trace?{debug:trace.finish()}:{})});stop('payload_error')}finally{if(trace)vendor.setLogger(null);perf=null;if(sample.throwId)finishPerf(sample)}});
   s.connect();
 }catch(e){if(n===ticket){record('connect_error',{message:String(e)});stop('connect_error')}}}
 const tick=setInterval(()=>{if(stopped){clearInterval(tick);return}sync()},500);
 db.auth.onAuthStateChange((e,session)=>{if(e==='SIGNED_OUT'||e==='USER_UPDATED'||e==='SIGNED_IN'&&session?.user?.id!==account.userId){archiveEnabled=false;stop('access_revoked');stopped=true;element.hidden=true;clearInterval(tick)}});
 root.addEventListener('pagehide',()=>{stop('page_left');stopped=true;clearInterval(tick)},{once:true});
 sync();if(!localMode&&account.defaultEnabled)queueMicrotask(()=>{if(!stopped&&!autoAttempted&&!busy&&!socket&&!connecting)void connect()});return {sync,stop,connect,hasLog:()=>!stopped&&log.length>0,downloadLog,reset(){stop('match_reset');if(localMode){autoAttempted=false;sync()}},canEditPrevious:()=>!busy&&!connecting&&!collecting&&!picker&&!zeroPending&&(!socket||phase==='waiting'&&boardReady||phase==='capture'&&boardReady&&!current().some(Boolean)&&!overrides.some(Boolean)),previewPreviousFeedback:previousFeedback,recordPreviousCorrection};
}
// Only known SEER game hosts opt in. Do not run two scoring clients.
// Switching engines requires a disconnected panel and reload; no stale callbacks survive.
root.DartArenaSeerCore=Object.freeze({...core,mountVisitPanel(args){
 if(!modeFor(args)||!args.account?.board||!args.account.userId)return core.mountVisitPanel(args);
 if(typeof args.account.isOwner==='boolean'&&args.account.scoreEngine==='scorev2')return core.mountScoreV2Panel({...args,archiveGame:modeFor(args)});
 if(selected(args.account))return makePanel(core,args);
 const panel=core.mountVisitPanel(args),element=args.element,manual=element.querySelector('#saManual'),resume=element.querySelector('#saResume');
 if(!manual||!resume)return panel;
 const button=document.createElement('button');button.type='button';button.className='outline';button.id='saNativeHelper';button.textContent='Payload Helper (beta)';manual.before(button);
 const visible=()=>{button.hidden=!manual.hidden||resume.hidden};
 button.onclick=()=>{if(!manual.hidden||resume.hidden)return;if(choose(args.account,'helper'))root.location.reload()};
 const observer=new MutationObserver(visible);observer.observe(manual,{attributes:true,attributeFilter:['hidden']});observer.observe(resume,{attributes:true,attributeFilter:['hidden']});
 root.addEventListener('pagehide',()=>observer.disconnect(),{once:true});visible();return panel;
}});
})(window);

}
