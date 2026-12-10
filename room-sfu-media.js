// Cloudflare SFU media transport for the normal DartArena waiting room.
// Game proposals/challenge state still use room.js + Supabase Realtime; only audio/video
// is routed through the same Cloudflare SFU already used by tournament waiting rooms.
(()=>{
  if(window.__dartArenaRoomSfuMedia||window.DartArenaRoomMediaRouter?.isHandoffStarted?.())return;
  window.__dartArenaRoomSfuMedia=true;

  let sfu=null;
  let sfuChannel=null;
  let publication=null;
  let remotePublication=null;
  let subscribedPublicationId=null;
  let heartbeat=null;
  let trackWatch=null;
  let publishing=false;
  let subscribing=false;
  let publishedTrackSignature='';
  let lastError='';
  let handoffStarted=false;
  const frozen=()=>handoffStarted||window.DartArenaRoomMediaRouter?.isHandoffStarted?.();
  const debugLog=[];

  const log=(message,data)=>{
    const line=`${new Date().toLocaleTimeString('nb-NO',{hour12:false})}  ${message}${data!==undefined?'  '+(typeof data==='string'?data:JSON.stringify(data)):''}`;
    debugLog.unshift(line);
    if(debugLog.length>60)debugLog.length=60;
    console.debug('[ROOM SFU]',message,data??'');
    renderDebug();
  };

  const currentTrackSignature=()=>{
    try{return (stream?.getTracks?.()||[]).map(t=>`${t.kind}:${t.id}:${t.readyState}:${t.enabled}`).sort().join('|')}
    catch{return''}
  };

  const remoteHasLiveVideo=()=>{
    const media=$('remoteVideo')?.srcObject;
    return media instanceof MediaStream&&media.getVideoTracks().some(t=>t.readyState==='live');
  };

  function ensureSfu(){
    if(sfu)return sfu;
    if(!window.DartArenaSecureSFU||!window.DARTARENA_SFU?.secureWorkerUrl)return null;
    sfu=new window.DartArenaSecureSFU(window.DARTARENA_SFU.secureWorkerUrl,{kind:'challenge',id:challengeId},db);
    return sfu;
  }

  async function broadcastPublication(){
    if(frozen()||!sfuChannel||!profile?.id)return;
    await sfuChannel.send({type:'broadcast',event:'media-state',payload:{from:profile.id,publication}});
  }

  async function ensurePublished(force=false){
    if(frozen()||publishing||leaving||!localReady||!stream?.getTracks?.().length)return;
    const signature=currentTrackSignature();
    if(!force&&publication&&signature&&signature===publishedTrackSignature)return;
    const client=ensureSfu();
    if(!client)return;

    publishing=true;
    lastError='';
    setStatus('Publiserer kamera via Cloudflare…');
    try{
      publication=await client.publish(stream);
      if(frozen())return;
      publishedTrackSignature=signature;
      log('PUBLISH ok',{sessionId:publication?.sessionId,tracks:publication?.tracks});
      await broadcastPublication();
      if(remoteHasLiveVideo())setStatus(`Tilkoblet ${names?.[other]||'motstander'} via Cloudflare`);
      else setStatus('Kamera klart – venter på motstander via Cloudflare…');
      if(remotePublication)await subscribeRemote(remotePublication);
    }catch(error){
      publication=null;
      publishedTrackSignature='';
      if(frozen())return;
      lastError=error?.message||String(error);
      log('PUBLISH error',lastError);
      setStatus(`Kunne ikke publisere kamera: ${lastError}`);
    }finally{
      publishing=false;
    }
  }

  async function subscribeRemote(pub){
    if(frozen()||!pub?.sessionId||!Array.isArray(pub.tracks)||subscribing)return;
    if(subscribedPublicationId===pub.sessionId&&remoteHasLiveVideo())return;
    const client=ensureSfu();
    if(!client)return;

    subscribing=true;
    subscribedPublicationId=pub.sessionId;
    lastError='';
    setStatus(`Kobler til ${names?.[other]||'motstander'} via Cloudflare…`);
    const video=$('remoteVideo');
    if(video){try{video.pause()}catch{};video.srcObject=new MediaStream();video.muted=true;video.playsInline=true}

    try{
      await client.subscribe(pub,async event=>{
        if(frozen()||!video)return;
        let remote=video.srcObject;
        if(!(remote instanceof MediaStream)){remote=new MediaStream();video.srcObject=remote}
        const tracks=event.streams?.[0]?.getTracks?.()||[event.track];
        for(const track of tracks){if(track&&!remote.getTracks().some(t=>t.id===track.id))remote.addTrack(track)}
        video.muted=true;
        video.playsInline=true;
        await video.play().catch(()=>{});
        if(frozen())return;
        if(remote.getVideoTracks().some(t=>t.readyState==='live')){
          $('remotePlaceholder')?.classList.add('hidden');
          /* remote audio fallback is controlled by remote-audio-autounlock.js */
          setStatus(`Tilkoblet ${names?.[other]||'motstander'} via Cloudflare`);
        }
        renderDebug();
      });
      if(frozen())return;
      log('SUBSCRIBE ok',{sessionId:pub.sessionId,tracks:pub.tracks});
    }catch(error){
      subscribedPublicationId=null;
      lastError=error?.message||String(error);
      if(frozen())return;
      log('SUBSCRIBE error',lastError);
      setStatus('Kunne ikke koble til motstanderens video via Cloudflare. Prøver igjen…');
    }finally{
      subscribing=false;
    }
  }

  function setupSfuChannel(){
    if(frozen()||sfuChannel||typeof db==='undefined'||typeof challengeId==='undefined'||!challengeId||!profile?.id||!other)return false;
    sfuChannel=db.channel(`room-sfu-${challengeId}`)
      .on('broadcast',{event:'media-state'},async({payload})=>{
        if(frozen()||!payload||payload.from!==other)return;
        remotePublication=payload.publication||null;
        log('REMOTE publication',remotePublication?.sessionId||'none');
        if(remotePublication)await subscribeRemote(remotePublication);
      })
      .subscribe(async status=>{
        log('CHANNEL',status);
        if(frozen()||status!=='SUBSCRIBED')return;
        await ensurePublished();
        await broadcastPublication();
        if(frozen())return;
        clearInterval(heartbeat);
        heartbeat=setInterval(async()=>{
          if(frozen()||leaving)return;
          await ensurePublished();
          await broadcastPublication().catch(()=>{});
          if(remotePublication&&(!subscribedPublicationId||!remoteHasLiveVideo()))await subscribeRemote(remotePublication);
        },1800);
      });
    return true;
  }

  // Kill any direct P2P peer/timer that may have started before this script loaded.
  try{clearInterval(helloTimer);helloTimer=null}catch{}
  try{if(pc)destroyPeer()}catch{}

  // Disable direct browser-to-browser negotiation. Challenge signaling remains in room.js,
  // but audio/video is intentionally routed through Cloudflare instead.
  connectIfReady=async function(){
    if(frozen())return;
    setupSfuChannel();
    await ensurePublished();
    if(remotePublication)await subscribeRemote(remotePublication);
  };
  handleSignal=async function(){};
  restartPeer=async function(){
    if(frozen())return;
    try{sfu?.close()}catch{}
    sfu=null;
    publication=null;
    subscribedPublicationId=null;
    publishedTrackSignature='';
    $('remotePlaceholder')?.classList.remove('hidden');
    const video=$('remoteVideo');
    if(video){try{video.pause()}catch{};video.srcObject=null}
    setStatus('Kobler media til på nytt via Cloudflare…');
    await ensurePublished(true);
    if(remotePublication)await subscribeRemote(remotePublication);
  };
  startHandshake=function(){
    if(frozen())return;
    clearInterval(helloTimer);
    helloTimer=setInterval(async()=>{
      if(frozen()||!localReady||leaving)return;
      await send('ready').catch(()=>{});
      setupSfuChannel();
      await ensurePublished();
    },1500);
  };
  // Start the SFU-safe heartbeat even if room.js subscribed before this override loaded.
  startHandshake();

  function buildDebug(){
    if(document.getElementById('roomSfuDebug'))return;
    const card=document.createElement('details');
    card.id='roomSfuDebug';
    card.className='card';
    card.style.cssText='margin-top:16px;border-color:rgba(0,234,244,.28)';
    card.innerHTML='<summary style="cursor:pointer;font-weight:900">MEDIA DEBUG • CLOUDFLARE SFU</summary><div id="roomSfuDebugState" style="margin-top:10px;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap"></div><div class="top-actions" style="margin-top:10px"><button id="roomSfuCopy" class="outline small-btn" type="button">Kopier debug</button><button id="roomSfuReconnect" class="outline small-btn" type="button">Tving reconnect</button></div>';
    const anchor=document.querySelector('.room-options');
    anchor?.insertAdjacentElement('beforebegin',card);
    document.getElementById('roomSfuCopy')?.addEventListener('click',copyDebug);
    document.getElementById('roomSfuReconnect')?.addEventListener('click',()=>restartPeer());
  }

  function debugText(){
    const remote=$('remoteVideo')?.srcObject;
    const remoteTracks=remote instanceof MediaStream?remote.getTracks().map(t=>`${t.kind}:${t.readyState}:${t.muted?'muted':'live'}`).join(', '):'none';
    const localTracks=stream?.getTracks?.().map(t=>`${t.kind}:${t.readyState}`).join(', ')||'none';
    return [
      `LOCAL READY: ${!!localReady}`,
      `REMOTE READY: ${!!remoteReady}`,
      `SFU CHANNEL: ${sfuChannel?.state||'none'}`,
      `PUBLISHER SESSION: ${publication?.sessionId||'none'}`,
      `SUBSCRIBER SESSION: ${sfu?.subscriberSessionId||'none'}`,
      `REMOTE PUBLICATION: ${remotePublication?.sessionId||'none'}`,
      `LOCAL TRACKS: ${localTracks}`,
      `REMOTE TRACKS: ${remoteTracks}`,
      `PUBLISHING: ${publishing}`,
      `SUBSCRIBING: ${subscribing}`,
      `LAST ERROR: ${lastError||'none'}`,
      '',
      'LOG:',
      ...debugLog
    ].join('\n');
  }

  function renderDebug(){buildDebug();const el=document.getElementById('roomSfuDebugState');if(el)el.textContent=debugText()}

  async function copyDebug(){
    const text=`DartArena room SFU debug\nURL: ${location.href}\nTime: ${new Date().toISOString()}\n\n${debugText()}`;
    try{
      await navigator.clipboard.writeText(text);
      const button=document.getElementById('roomSfuCopy');
      if(button){const old=button.textContent;button.textContent='Kopiert';setTimeout(()=>button.textContent=old,1200)}
    }catch{prompt('Kopier debug:',text)}
  }

  const bootTimer=setInterval(()=>{
    if(frozen()||!profile?.id||!other)return;
    setupSfuChannel();
    if(localReady&&stream?.getTracks?.().length)ensurePublished();
  },150);
  setTimeout(()=>clearInterval(bootTimer),15000);

  trackWatch=setInterval(()=>{
    if(frozen()||!localReady||!stream?.getTracks?.().length||publishing)return;
    const signature=currentTrackSignature();
    if(publication&&publishedTrackSignature&&signature!==publishedTrackSignature){log('LOCAL tracks changed – republish');ensurePublished(true)}
    renderDebug();
  },700);

  function beginHandoff(){
    if(handoffStarted)return;
    handoffStarted=true;
    clearInterval(heartbeat);clearInterval(trackWatch);clearInterval(bootTimer);
    try{clearInterval(helloTimer);helloTimer=null}catch{}
    window.DartArenaMediaTrace?.mark('CHALLENGE_ROOM_SFU_FROZEN');
  }
  function stopTransport(){
    beginHandoff();
    clearInterval(heartbeat);
    clearInterval(trackWatch);
    clearInterval(bootTimer);
    try{sfu?.close()}catch{}
    if(sfuChannel){try{db.removeChannel(sfuChannel)}catch{}}
    sfuChannel=null;
  }
  window.DartArenaRoomMedia={mode:'sfu',beginHandoff,republish:()=>ensurePublished(true),reconnect:()=>restartPeer(),debugText,stop:stopTransport};

  buildDebug();
  window.addEventListener('pagehide',stopTransport,{once:true});
})();
