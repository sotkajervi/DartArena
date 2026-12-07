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
 function hasEmptyEvidence(tracker){return !!tracker&&tracker.emptyStreak>=timing.emptyFrames}
 // A complete four-camera empty snapshot can start the existing quiet timer
 // after three directly resolved physical darts. Missing/uncertain/recovered
 // darts and partial frames must still follow the normal two-frame rule.
 function hasRemovalEvidence(tracker,complete,raw,tracked){
   return !!(complete&&tracker?.lastEmpty&&(hasEmptyEvidence(tracker)||
     (tracker.emptyStreak===1&&Array.isArray(raw)&&raw.length===3&&raw.every(h=>points(h)>0)&&Array.isArray(tracked)&&tracked.length===3&&tracked.every(Boolean))));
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
 return Object.freeze({timing,points,missEvidence,createTracker,select,resolveVisit,cleanScore,aliaser,hasBoardDart,completeEmptySnapshot,hasEmptyEvidence,hasRemovalEvidence,tryStartupRearm,createStartupWatch,createRemovalWatch,loadDependencies,createSocket,closeSocket,join,buildCompactPanel});
});
