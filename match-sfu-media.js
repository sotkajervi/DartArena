// Cloudflare SFU transport for player-to-player media in a live X01 match.
// Scoring/state continue to use match.js + Supabase Realtime; this file replaces
// the fragile direct browser-to-browser WebRTC media path with Cloudflare SFU.
(()=>{
  if(window.__dartArenaMatchSfuMedia||window.DARTARENA_POSTMATCH_MEDIA_STOPPED)return;
  window.__dartArenaMatchSfuMedia=true;

  let sfu=null;
  let mediaChannel=null;
  let publication=null;
  let remotePublication=null;
  let subscribedPublicationId=null;
  let handoffRemoteStream=null;
  let subscribedAt=0;
  let lastRemoteTrackAt=0;
  let publishedSignature='';
  let publishing=false;
  let subscribing=false;
  let heartbeat=null;
  let watcher=null;
  let stopped=false;
  let lastError='';
  const log=[];

  const safeProfile=()=>{try{return profile||null}catch{return null}};
  const safeMatch=()=>{try{return m||null}catch{return null}};
  const safeOther=()=>{try{return other||null}catch{return null}};
  const engine=()=>window.DartArenaMatchEngineState;
  const safeStream=()=>engine()?.stream?.()||null;
  const safeDb=()=>engine()?.client?.()||null;
  const safeMatchId=()=>engine()?.matchId?.()||new URLSearchParams(location.search).get('id');
  const el=id=>document.getElementById(id);

  function note(message,data){
    const suffix=data===undefined?'':` ${typeof data==='string'?data:JSON.stringify(data)}`;
    log.unshift(`${new Date().toLocaleTimeString('nb-NO',{hour12:false})} ${message}${suffix}`);
    if(log.length>50)log.length=50;
    console.debug('[MATCH SFU]',message,data??'');
    renderDebug();
  }

  function trackSignature(){
    const s=safeStream();
    if(!s)return'';
    return s.getTracks().map(t=>`${t.kind}:${t.id}:${t.readyState}:${t.enabled}`).sort().join('|');
  }

  function hasPublishableTracks(){
    const s=safeStream();
    return !!s&&s.getTracks().some(t=>t.readyState==='live');
  }

  function remoteMedia(){return el('remoteVideo')?.srcObject}
  function remoteHasLiveVideo(){
    const s=remoteMedia();
    return s instanceof MediaStream&&s.getVideoTracks().some(t=>t.readyState==='live');
  }
  function remoteHasLiveAudio(){
    const s=remoteMedia();
    return s instanceof MediaStream&&s.getAudioTracks().some(t=>t.readyState==='live');
  }

  function setStatus(text){
    const status=el('headerStatus');
    if(status&&text)status.title=text;
  }

  function ensureClient(){
    if(sfu)return sfu;
    if(!window.DartArenaSecureSFU||!window.DARTARENA_SFU?.secureWorkerUrl)return null;
    sfu=new window.DartArenaSecureSFU(window.DARTARENA_SFU.secureWorkerUrl,{kind:'match',id:safeMatchId()},safeDb());
    return sfu;
  }

  async function announce(){
    const p=safeProfile();
    if(!mediaChannel||!p?.id)return;
    await mediaChannel.send({
      type:'broadcast',
      event:'media-state',
      payload:{from:p.id,publication}
    }).catch(()=>{});
  }

  async function publish(force=false){
    if(stopped||publishing||!hasPublishableTracks())return;
    let ready=false;
    try{ready=!!localReady}catch{}
    if(!ready)return;

    const signature=trackSignature();
    if(!force&&publication&&signature===publishedSignature){
      await announce();
      return;
    }

    const client=ensureClient();
    if(!client)return;
    publishing=true;
    lastError='';
    try{
      publication=await client.publish(safeStream());
      publishedSignature=signature;
      note('PUBLISH ok',{sessionId:publication?.sessionId,tracks:publication?.tracks});
      await announce();
    }catch(error){
      publication=null;
      publishedSignature='';
      lastError=error?.message||String(error);
      note('PUBLISH error',lastError);
    }finally{
      publishing=false;
    }
  }

  async function subscribe(pub,force=false){
    const o=safeOther();
    if(stopped||subscribing||!pub?.sessionId||!Array.isArray(pub.tracks)||!o)return;

    const samePublication=subscribedPublicationId===pub.sessionId;
    const age=Date.now()-subscribedAt;
    // Do not tear down a fresh SFU subscriber just because audio arrived before the
    // first video frames. This was causing an audio-only reconnect loop.
    if(!force&&samePublication){
      if(remoteHasLiveVideo())return;
      if(age<8000)return;
    }

    const client=ensureClient();
    if(!client)return;

    subscribing=true;
    subscribedPublicationId=pub.sessionId;
    subscribedAt=Date.now();
    lastRemoteTrackAt=0;
    lastError='';
    const video=el('remoteVideo');
    const placeholder=el('remotePlaceholder');
    // In the opt-in same-page transition, retain the waiting-room image until
    // a new video track is received. Do not overwrite it with an empty stream.
    const seamless=(new URLSearchParams(location.search).get('samePageDev')==='1'||new URLSearchParams(location.search).get('challengeSeamlessDev')==='1');
    const incomingStream=seamless?new MediaStream():null;
    if(seamless)handoffRemoteStream=null;
    const activateIncoming=()=>{
      if(!seamless||!video||video.srcObject===incomingStream)return;
      if(!incomingStream.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted))return;
      // Keep the old video/audio until the replacement includes its audio track.
      const expectsAudio=pub.tracks?.some(t=>/audio|microphone/i.test(String(t)));
      if(expectsAudio&&!incomingStream.getAudioTracks().some(t=>t.readyState==='live'))return;
      video.srcObject=incomingStream;
      handoffRemoteStream=incomingStream;
      video.play().catch(()=>{});
    };
    if(video){
      if(!seamless){try{video.pause()}catch{};video.srcObject=new MediaStream();}
      if(!seamless)video.muted=true;
      video.playsInline=true;
      video.onplaying=()=>placeholder?.classList.add('hidden');
    }
    if(placeholder){
      // The room SFU stays visible until the replacement is ready.
      // Do not cover a working picture with connection status.
      const existingPicture=seamless&&video?.srcObject instanceof MediaStream&&
        video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0&&
        video.srcObject.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted);
      if(existingPicture){
        placeholder.classList.add('hidden');
      }else{
        placeholder.textContent='Kobler til motstander via Cloudflare…';
        placeholder.classList.remove('hidden');
      }
    }

    try{
      await client.subscribe(pub,async event=>{
        if(!video)return;
        let rs=seamless?incomingStream:video.srcObject;
        if(!seamless&&!(rs instanceof MediaStream)){
          rs=new MediaStream();
          video.srcObject=rs;
        }
        const tracks=event.streams?.[0]?.getTracks?.()||[event.track];
        for(const track of tracks){
          if(track&&!rs.getTracks().some(t=>t.id===track.id)){
            rs.addTrack(track);
            activateIncoming();
            lastRemoteTrackAt=Date.now();
            note(`REMOTE ${track.kind} track`,{id:track.id,state:track.readyState,muted:track.muted});
          }
          if(track?.kind==='video'){
            track.onunmute=async()=>{
              lastRemoteTrackAt=Date.now();
              activateIncoming();
              try{await video.play()}catch{}
              if(track.readyState==='live')placeholder?.classList.add('hidden');
            };
          }
        }
        if(!seamless)video.muted=true;
        video.playsInline=true;
        if(!seamless||video.srcObject===incomingStream)await video.play().catch(()=>{});
        if(video.readyState>=2&&video.videoWidth>0&&rs.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted)){
          placeholder?.classList.add('hidden');
        }
        // Opponent audio is auto-unlocked by remote-audio-autounlock.js.
        // Keep the fallback button hidden unless the browser repeatedly blocks audio.
        renderDebug();
      });
      note('SUBSCRIBE ok',{sessionId:pub.sessionId,tracks:pub.tracks});
    }catch(error){
      subscribedPublicationId=null;
      subscribedAt=0;
      lastError=error?.message||String(error);
      note('SUBSCRIBE error',lastError);
      if(placeholder){
        placeholder.textContent='Kunne ikke koble til video. Prøver igjen…';
        placeholder.classList.remove('hidden');
      }
    }finally{
      subscribing=false;
    }
  }

  function setupChannel(){
    const clientDb=safeDb();
    const id=safeMatchId();
    const p=safeProfile();
    const o=safeOther();
    if(mediaChannel||!clientDb||!id||!p?.id||!o)return false;

    mediaChannel=clientDb.channel(`match-player-sfu-${id}`)
      .on('broadcast',{event:'media-state'},async({payload})=>{
        if(!payload||payload.from!==o)return;
        const previousId=remotePublication?.sessionId||null;
        const nextId=payload.publication?.sessionId||null;
        const changed=nextId&&nextId!==previousId;
        remotePublication=payload.publication||null;
        // Heartbeat announcements still drive recovery, but only log actual changes.
        if(nextId!==previousId)note('REMOTE publication',nextId||'none');
        if(changed){
          subscribedPublicationId=null;
          subscribedAt=0;
        }
        if(remotePublication)await subscribe(remotePublication,changed);
      })
      .subscribe(async status=>{
        note('CHANNEL',status);
        if(status!=='SUBSCRIBED')return;
        await publish();
        await announce();
        clearInterval(heartbeat);
        heartbeat=setInterval(async()=>{
          if(stopped)return;
          await publish();
          await announce();
          if(remotePublication&&!subscribedPublicationId)await subscribe(remotePublication);
        },1800);
      });
    return true;
  }

  function disableDirectP2P(){
    // In same-page challenges, match.js runs as an ES module but room.js owns
    // the classic-script peer globals. Mutating them or calling destroyPeer()
    // here tears down the STILL-VISIBLE waiting-room video before match SFU
    // is ready. Let the handoff release the old room after both players are ready.
    if(new URLSearchParams(location.search).get('challengeSeamlessDev')==='1'&&
       /\/room(?:\.html)?$/.test(location.pathname))return;
    // Keep the existing match Realtime channel for scoring/readiness, but prevent it
    // from creating a direct RTCPeerConnection or entering the old reset loop.
    try{ensureOffer=async()=>{}}catch{}
    try{handleSignal=async()=>{}}catch{}
    try{armAnswerWatch=()=>{}}catch{}
    try{requestReset=async()=>{}}catch{}
    try{startOffererRecovery=async()=>{}}catch{}
    try{hardFailure=()=>{}}catch{}
    try{
      startHeartbeat=function(){
        try{clearInterval(readyTimer)}catch{}
        try{readyTimer=setInterval(()=>{if(!leaving&&localReady)send('ready',{generation}).catch(()=>{})},5000)}catch{}
      };
    }catch{}
    try{if(pc)destroyPeer(false)}catch{}
  }

  function debugText(){
    const local=safeStream();
    const remote=remoteMedia();
    return [
      'MEDIA: CLOUDFLARE SFU',
      `LOCAL READY: ${(()=>{try{return !!localReady}catch{return false}})()}`,
      `CHANNEL: ${mediaChannel?.state||'none'}`,
      `PUBLISHER: ${publication?.sessionId||'none'}`,
      `SUBSCRIBER: ${sfu?.subscriberSessionId||'none'}`,
      `REMOTE PUB: ${remotePublication?.sessionId||'none'}`,
      `SUB AGE: ${subscribedAt?Math.round((Date.now()-subscribedAt)/1000)+'s':'none'}`,
      `LOCAL TRACKS: ${local instanceof MediaStream?local.getTracks().map(t=>`${t.kind}:${t.readyState}:${t.enabled?'on':'off'}`).join(', '):'none'}`,
      `REMOTE TRACKS: ${remote instanceof MediaStream?remote.getTracks().map(t=>`${t.kind}:${t.readyState}:${t.muted?'muted':'live'}`).join(', '):'none'}`,
      `REMOTE AUDIO: ${remoteHasLiveAudio()?'yes':'no'}`,
      `REMOTE VIDEO: ${remoteHasLiveVideo()?'yes':'no'}`,
      `LAST TRACK: ${lastRemoteTrackAt?Math.round((Date.now()-lastRemoteTrackAt)/1000)+'s ago':'none'}`,
      `LAST ERROR: ${lastError||'none'}`,
      '',
      ...log
    ].join('\n');
  }

  function renderDebug(){
    const debug=el('webrtcDebug');
    if(!debug)return;
    debug.textContent=debugText();
    if(new URLSearchParams(location.search).get('mediaDebug')==='1'){
      debug.hidden=false;
      debug.style.display='block';
    }
  }

  disableDirectP2P();

  // Bootstrap only until the media channel exists. The channel callback and
  // one-second watcher handle publication and later camera changes; keeping this
  // 150 ms timer running forever duplicated that work.
  const boot=setInterval(()=>{
    if(stopped){clearInterval(boot);return;}
    disableDirectP2P();
    if(!setupChannel())return;
    clearInterval(boot);
  },150);

  let watchdogRunning=false;
  watcher=setInterval(async()=>{
    if(stopped||watchdogRunning)return;
    watchdogRunning=true;
    try{
    disableDirectP2P();
    setupChannel();
    const signature=trackSignature();
    if(hasPublishableTracks()&&signature!==publishedSignature)await publish(true);

    if(remotePublication){
      if(!subscribedPublicationId){
        await subscribe(remotePublication);
      }else if(!remoteHasLiveVideo()&&Date.now()-subscribedAt>=8000){
        note('VIDEO timeout – resubscribe',{audio:remoteHasLiveAudio(),age:Date.now()-subscribedAt});
        await subscribe(remotePublication,true);
      }
    }
    renderDebug();
    }catch(error){console.warn('[SFU] watchdog failed',error)}
    finally{watchdogRunning=false}
  },1000);

  window.DartArenaMatchMedia={mode:'sfu',publicationInfo:()=>!stopped&&publication?{sessionId:publication.sessionId,tracks:[...publication.tracks]}:null,readyForHandoff:()=>!stopped&&!!publication?.sessionId&&!!subscribedPublicationId&&!!remotePublication?.sessionId&&subscribedPublicationId===remotePublication.sessionId&&!!sfu?.subscriber&&sfu.subscriber.connectionState==='connected'&&!!handoffRemoteStream&&document.getElementById('remoteVideo')?.srcObject===handoffRemoteStream&&handoffRemoteStream.getVideoTracks().some(track=>track.readyState==='live'&&!track.muted)&&(!remotePublication?.tracks?.some(t=>/audio|microphone/i.test(String(t)))||handoffRemoteStream.getAudioTracks().some(track=>track.readyState==='live')),stop:stopMedia,republish:()=>publish(true),reconnect:async()=>{
    try{sfu?.close()}catch{}
    sfu=null;
    publication=null;
    remotePublication=null;
    subscribedPublicationId=null;
    subscribedAt=0;
    publishedSignature='';
    await publish(true);
    await announce();
  },debugText};

  function stopMedia(){
    if(stopped)return;
    stopped=true;
    clearInterval(boot);
    clearInterval(watcher);
    clearInterval(heartbeat);
    try{sfu?.close()}catch{}
    sfu=null;
    publication=null;
    remotePublication=null;
    subscribedPublicationId=null;
    const clientDb=safeDb();
    if(mediaChannel&&clientDb){try{clientDb.removeChannel(mediaChannel)}catch{}}
    mediaChannel=null;
  }
  window.addEventListener('pagehide',stopMedia,{once:true});
})();