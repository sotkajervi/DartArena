/* Opt-in, local-only online X01 and tournament camera diagnostics. No media mutation. */
(function(root){
 'use strict';
 const KEY='dartarena-tournament-camera-diagnostic-v1',LIMIT=1800;
 const params=new URLSearchParams(root?.location?.search||'');
 const tournamentPage=/\/tournament-match-room(?:\.html)?$/.test(root?.location?.pathname||'');
 const matchPage=/\/match(?:\.html)?$/.test(root?.location?.pathname||'');
 const challengePage=/\/room(?:\.html)?$/.test(root?.location?.pathname||'');
 const liveMatchId=root?.DartArenaMatchEngineState?.matchId?.();
 // A classic online match may be opened directly or mounted inside room.html.
 // Never treat the original challenge ID as the live match ID.
 const scope=tournamentPage?params.get('id'):
   params.get('tournamentMatch')||(matchPage?params.get('id'):challengePage?liveMatchId:null);
 const trackState=t=>{
   if(!t)return null;
   let settings={};try{settings=t.getSettings?.()||{}}catch{}
   return {state:t.readyState,enabled:t.enabled,muted:t.muted,width:settings.width??null,height:settings.height??null,fps:settings.frameRate??null};
 };
 function sourceInfo(source,preview){
   const output=preview?.getVideoTracks?.()[0]||source?.stream?.getVideoTracks?.()[0]||null;
   const processor=source?.zoom||source?.picture;
   // Never mistake a live canvas track for its physical input.
   const physical=source?.digital||!source?null:processor?.sourceTrack||(!processor?output:null);
   return {mode:!source?'unknown':source?.digital?'digital':source?.zoom?'zoom':source?.picture?'picture':'camera',physical,output};
 }
 function frameState(v){
   if(!v)return null;
   let q;try{q=v.getVideoPlaybackQuality?.()}catch{}
   return {ready:v.readyState,paused:v.paused,width:v.videoWidth,height:v.videoHeight,time:Math.round((v.currentTime||0)*1000),frames:q?.totalVideoFrames??null,dropped:q?.droppedVideoFrames??null};
 }
 if(typeof module==='object'&&module.exports)module.exports={trackState,sourceInfo,frameState};
 if(!scope||!root?.document)return;
 const doc=root.document;
 if(root.DartArenaTournamentCameraDiagnostic)return;
 let state={active:false,rows:[]};
 try{const saved=JSON.parse(root.sessionStorage.getItem(KEY)||'null');if(saved&&Array.isArray(saved.rows))state={active:saved.active===true,rows:saved.rows.slice(-LIMIT)}}catch{}
 let storageFailed=false;
 let timer=null,lastSignature='',lastSample=0,statsAt=0,statsBusy=false,epoch=0;
 let observed=new Map(),panel=null,status=null,startButton=null,saveButton=null;
 const $=id=>doc.getElementById(id);
 const engine=()=>root.DartArenaMatchEngineState;
 function persist(){try{root.sessionStorage.setItem(KEY,JSON.stringify(state));storageFailed=false}catch{storageFailed=true}}
 function append(event,data={}){
   if(!state.active)return;
   state.rows.push({at:new Date().toISOString(),event,scope,match:engine()?.matchId?.()||(matchPage?params.get('id'):null),...data});
   if(state.rows.length>LIMIT)state.rows.splice(0,state.rows.length-LIMIT);
   persist();update();
 }
 function getSource(){
   const match=engine()?.cameraDiagnosticSource?.();
   const room=root.DartArenaTournamentCameraDiagnosticSource?.();
   if(match?.stream)return match;
   return room||match||null;
 }
 function bindTracks(tracks){
   for(const [track,entry] of observed){
     if(tracks.get(track)===entry.role)continue;
     for(const [type,fn] of entry.listeners)track.removeEventListener?.(type,fn);
     observed.delete(track);append('track_detached',{role:entry.role,state:trackState(track)});
   }
   for(const [track,role] of tracks){
     if(!track||observed.has(track))continue;
     const listeners=['ended','mute','unmute'].map(type=>{
       const fn=()=>append('track_'+type,{role,state:trackState(track)});
       track.addEventListener?.(type,fn);return [type,fn];
     });
     observed.set(track,{role,listeners});append('track_attached',{role,state:trackState(track)});
   }
 }
 function peerStats(){
   if(statsBusy||Date.now()-statsAt<10000)return;
   statsAt=Date.now();
   const peer=root.__DartArenaLastSFU?.publisher||root.DARTARENA_ACTIVE_MEDIA_PC||engine()?.peer?.()||root.DartArenaTournamentRoomState?.publisher?.()?.publisher;
   if(!peer?.getStats)return;
   const generation=epoch;statsBusy=true;
   Promise.resolve().then(()=>peer.getStats()).then(report=>{
     if(!state.active||generation!==epoch)return;
     const video=[];
     report.forEach(s=>{if(s.type==='outbound-rtp'&&(s.kind||s.mediaType)==='video'&&!s.isRemote)video.push({bytes:s.bytesSent??null,frames:s.framesEncoded??null,fps:s.framesPerSecond??null,qualityLimit:s.qualityLimitationReason??null})});
     append('outbound_stats',{connection:peer.connectionState,ice:peer.iceConnectionState,video});
   }).catch(()=>{}).finally(()=>{statsBusy=false});
 }
 function sample(){
   if(!state.active)return;
   try{
     const source=getSource(),v=$('localVideo');
     const info=sourceInfo(source,v?.srcObject);
     const tracks=new Map();
     if(info.physical)tracks.set(info.physical,'physical');
     if(info.output)tracks.set(info.output,info.output===info.physical?'physical':'output');
     bindTracks(tracks);
     const snapshot={mode:info.mode,physical:trackState(info.physical),output:trackState(info.output),preview:frameState(v),visibility:doc.visibilityState,online:root.navigator?.onLine,transport:root.DARTARENA_ACTIVE_MEDIA_MODE||null,matchStatus:engine()?.match?.()?.status||null};
     // Stopping a media track need not fire an ended event; polling catches state changes.
     const signature=JSON.stringify({...snapshot,preview:snapshot.preview?{ready:snapshot.preview.ready,paused:snapshot.preview.paused,width:snapshot.preview.width,height:snapshot.preview.height}:null});
     const now=Date.now();
     if(signature!==lastSignature||now-lastSample>=10000){
       lastSignature=signature;lastSample=now;append('sample',snapshot);
     }
     peerStats();
   }catch{ /* diagnostics must never interfere with a match */ }
 }
 function update(){
   if(!panel)return;
   const en=root.DartArenaI18n?.getLanguage?.()==='en';
   startButton.textContent=state.active?(en?'Stop camera log':'Stopp kameralogg'):(en?'Start camera log':'Start kameralogg');
   saveButton.textContent=en?'Download log':'Last ned logg';
   saveButton.disabled=!state.rows.length;
   status.textContent=(state.active?(en?'Recording':'Logger'):(en?'Stopped':'Stoppet'))+' · '+state.rows.length+(storageFailed?(en?' · Download before leaving':' · Last ned før du går videre'):'');
 }
 function mount(){
   const matchHost=engine()?.matchId?.()?doc.querySelector('.match-info'):null;
   const host=matchHost||doc.querySelector('.room-media-actions')||doc.querySelector('.match-info');
   if(!host)return;
   if(!panel){
     panel=doc.createElement('div');panel.id='daTournamentCameraDiagnostic';panel.setAttribute('data-no-i18n','');
     panel.style.cssText='display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:6px 0';
     startButton=doc.createElement('button');startButton.type='button';startButton.className='outline';startButton.addEventListener('click',()=>state.active?stop():start());
     saveButton=doc.createElement('button');saveButton.type='button';saveButton.className='outline';saveButton.addEventListener('click',download);
     status=doc.createElement('small');status.className='muted';panel.append(startButton,saveButton,status);
   }
   if(panel.parentElement!==host){host.append(panel);update()}
 }
 function start(){
   if(state.active&&timer!==null)return;
   state.active=true;epoch++;lastSignature='';lastSample=0;statsAt=0;
   append('logging_started');sample();timer=root.setInterval(()=>{mount();sample()},2000);update();
 }
 function stop(){
   if(!state.active)return;
   sample();append('logging_stopped');state.active=false;epoch++;
   if(timer!==null)root.clearInterval(timer);timer=null;bindTracks(new Map());persist();update();
 }
 function download(){
   if(state.active)sample();
   const blob=new Blob([JSON.stringify({schema:1,dartArenaVersion:'20261216-zoomrecover1',exportedAt:new Date().toISOString(),rows:state.rows},null,2)],{type:'application/json'});
   const url=URL.createObjectURL(blob),a=doc.createElement('a');a.href=url;a.download='dartarena-camera-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';doc.body.append(a);a.click();a.remove();root.setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 root.DartArenaTournamentCameraDiagnostic={start,stop,download};
 // Local tab only, no upload, no camera requests or restart.
 const note=type=>()=>{if(state.active){append(type);sample()}};
 doc.addEventListener('visibilitychange',note('visibilitychange'));
 for(const type of ['pause','playing','emptied','stalled','error','waiting']){
   doc.addEventListener(type,event=>{if(state.active&&event.target?.id==='localVideo')append('preview_'+type,{preview:frameState(event.target)})},true);
 }
 doc.addEventListener('click',event=>{if(state.active&&event.target?.closest?.('#cameraBtn,#retryCameraBtn'))append('camera_control_clicked')},true);
 root.navigator?.mediaDevices?.addEventListener?.('devicechange',note('devicechange'));
 root.addEventListener('online',note('online'));root.addEventListener('offline',note('offline'));
 root.addEventListener('dartarena:media-mode',note('media_mode_changed'));
  root.addEventListener('dartarena:zoomcam-source',event=>{if(state.active){const d=event.detail||{};append('zoomcam_source',{sourceEvent:String(d.event||''),attempt:Number.isFinite(d.attempt)?d.attempt:null,errorName:d.name||null});sample()}});
 root.addEventListener('pagehide',()=>{if(state.active){append('pagehide');persist()}if(timer!==null)root.clearInterval(timer);timer=null;epoch++;});
 // The match scene replaces the waiting-room controls in the same document.
 let mountTimer=root.setInterval(mount,1500);
 root.addEventListener('pagehide',()=>root.clearInterval(mountTimer));
 root.addEventListener('pageshow',event=>{if(event.persisted){mountTimer=root.setInterval(mount,1500);mount();if(state.active)start()}});
 mount();if(state.active)start();
})(typeof window!=='undefined'?window:null);
