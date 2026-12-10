(async()=>{
  if(window.__dartArenaMediaRouter)return;
  window.__dartArenaMediaRouter=true;

  let sfuLoaded=false;
  let timer=null;
  let readySince=0;
  let outageSince=0;
  let connectedOnce=false;
  let currentMode='';
  let missingVideoSince=0;
  let fallbackChannel=null;
  let fallbackChannelTimer=null;
  let fallbackRequested=false;

  // Depend on the match engine interface, not its shared top-level declarations.
  const engine=()=>window.DartArenaMatchEngineState;
  const safePeer=()=>engine()?.peer?.()||null;
  const bothReady=()=>{const ready=engine()?.ready?.();return !!ready?.local&&!!ready?.remote};
  const safeDb=()=>engine()?.client?.()||null;
  const safeMatchId=()=>engine()?.matchId?.()||new URLSearchParams(location.search).get('id');

  function remoteCameraExplicitlyOff(){
    const text=(document.getElementById('remotePlaceholder')?.textContent||'').toLowerCase();
    return text.includes('kamera er av');
  }

  function remoteHasAudio(){
    const s=document.getElementById('remoteVideo')?.srcObject;
    return s instanceof MediaStream&&s.getAudioTracks().some(t=>t.readyState==='live');
  }

  function remoteHasUsableVideo(){
    const video=document.getElementById('remoteVideo');
    const s=video?.srcObject;
    if(!(s instanceof MediaStream))return false;
    const live=s.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted);
    return !!live&&video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0;
  }

  function setMode(mode){
    if(currentMode===mode)return;
    currentMode=mode;
    window.DARTARENA_ACTIVE_MEDIA_MODE=mode;
    const status=document.getElementById('headerStatus');
    if(status)status.title=`Media: ${mode==='peer'?'direkte Peer':mode==='sfu-fallback'?'SFU fallback':'Cloudflare SFU'}`;
    console.debug('[MEDIA ROUTER]',mode);
    try{window.dispatchEvent(new CustomEvent('dartarena:media-mode',{detail:{mode}}))}catch{}
  }

  function setupFallbackChannel(){
    if(fallbackChannel)return true;
    const client=safeDb();
    const id=safeMatchId();
    if(!client||!id)return false;
    fallbackChannel=client.channel(`match-media-fallback-${id}`)
      .on('broadcast',{event:'fallback'},({payload})=>{
        console.debug('[MEDIA ROUTER] remote fallback request',payload?.reason||'unknown');
        loadSfu('sfu-fallback');
      })
      .subscribe();
    return true;
  }

  function loadSfu(mode='sfu-fallback',secure=false){
    if(sfuLoaded)return;
    sfuLoaded=true;
    clearInterval(timer);
    timer=null;
    window.DARTARENA_ACTIVE_MEDIA_PC=null;
    setMode(mode);
    const placeholder=document.getElementById('remotePlaceholder');
    if(placeholder){
      // During same-page handoff the waiting-room picture remains usable.
      // Keep the transport switch invisible while that picture is playing.
      if(remoteHasUsableVideo()){
        placeholder.classList.add('hidden');
      }else{
        placeholder.textContent='Bytter til Cloudflare-video…';
        placeholder.classList.remove('hidden');
      }
    }
    const script=document.createElement('script');
    script.src=secure?'match-sfu-media-secure.js?v=20261104-preserve-challenge1':'match-sfu-media.js?v=20261130-pentaspectate1';
    script.async=false;
    script.onerror=()=>console.error('[MEDIA ROUTER] Could not load SFU fallback');
    document.head.appendChild(script);
  }

  async function requestFallback(reason){
    if(sfuLoaded||fallbackRequested)return;
    fallbackRequested=true;
    setupFallbackChannel();
    try{
      if(fallbackChannel){
        await fallbackChannel.send({type:'broadcast',event:'fallback',payload:{reason,at:Date.now()}});
      }
    }catch(error){
      console.warn('[MEDIA ROUTER] fallback broadcast failed',error);
    }
    loadSfu('sfu-fallback');
  }

  // Read owner-controlled global choice; a failed read uses the working legacy path.
  const selected=await window.DartArenaMediaMode?.getMode?.()||'legacy';
  if(selected==='sfu'){
    loadSfu('sfu',true);
    return;
  }

  // Tournament players have already established Cloudflare media in their
  // waiting room. Avoid a second, usually unsuccessful direct Peer negotiation
  // before the SFU fallback. Normal challenges retain Peer-first behavior.
  if(new URLSearchParams(location.search).get('mediaRecovery')==='sfu'||
     new URLSearchParams(location.search).has('tournamentMatch')||
     (new URLSearchParams(location.search).get('samePageDev')==='1'||new URLSearchParams(location.search).get('challengeSeamlessDev')==='1')){
    loadSfu('sfu');
    return;
  }

  // All online X01 matches use the direct WebRTC path first.
  // Cloudflare SFU is the synchronized safety fallback if peer setup fails,
  // the peer cannot recover, or audio connects without usable video.
  setMode('peer');
  setupFallbackChannel();
  fallbackChannelTimer=setInterval(()=>{
    if(setupFallbackChannel()){
      clearInterval(fallbackChannelTimer);
      fallbackChannelTimer=null;
    }
  },250);

  timer=setInterval(()=>{
    const peer=safePeer();
    if(peer)window.DARTARENA_ACTIVE_MEDIA_PC=peer;
    const state=peer?.connectionState||'none';
    const now=Date.now();

    if(state==='connected'){
      connectedOnce=true;
      readySince=0;
      outageSince=0;
      setMode('peer');

      if(bothReady()&&!remoteCameraExplicitlyOff()&&!remoteHasUsableVideo()){
        if(!missingVideoSince)missingVideoSince=now;
        const limit=remoteHasAudio()?5000:8000;
        if(now-missingVideoSince>=limit)requestFallback(remoteHasAudio()?'peer-audio-no-video':'peer-no-video');
      }else{
        missingVideoSince=0;
      }
      return;
    }

    missingVideoSince=0;

    if(!bothReady()){
      readySince=0;
      outageSince=0;
      return;
    }

    if(!connectedOnce){
      if(!readySince)readySince=now;
      if(now-readySince>=12000)requestFallback('peer-connect-timeout');
      return;
    }

    if(!outageSince)outageSince=now;
    if(now-outageSince>=20000)requestFallback('peer-recovery-timeout');
  },500);

  window.addEventListener('pagehide',()=>{
    clearInterval(timer);
    clearInterval(fallbackChannelTimer);
    timer=null;
    fallbackChannelTimer=null;
    window.DARTARENA_ACTIVE_MEDIA_PC=null;
    const client=safeDb();
    if(fallbackChannel&&client){try{client.removeChannel(fallbackChannel)}catch{}}
    fallbackChannel=null;
  },{once:true});
})();
