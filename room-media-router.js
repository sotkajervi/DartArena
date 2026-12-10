(async()=>{
  if(window.__dartArenaRoomMediaRouter)return;
  window.__dartArenaRoomMediaRouter=true;

  let fallbackLoaded=false;
  let timer=null;
  let readySince=0;
  let outageSince=0;
  let connectedOnce=false;
  let currentMode='peer';
  let handoffStarted=false;
  let pendingFallback=null;

  // Freeze recovery without stopping the old transport or touching its tracks.
  // The match handoff alone owns the video elements until the readiness barrier.
  function beginHandoff(){
    if(handoffStarted)return;
    handoffStarted=true;
    clearInterval(timer);
    timer=null;
    pendingFallback?.remove();
    pendingFallback=null;
    window.DartArenaMediaTrace?.mark('CHALLENGE_ROOM_ROUTER_FROZEN');
  }
  window.DartArenaRoomMediaRouter=Object.freeze({beginHandoff,isHandoffStarted:()=>handoffStarted});

  const safePeer=()=>{try{return typeof pc!=='undefined'?pc:null}catch{return null}};
  const bothReady=()=>{try{return !!localReady&&!!remoteReady}catch{return false}};
  const hasRemoteVideo=()=>{
    const video=document.getElementById('remoteVideo');
    const media=video?.srcObject;
    return media instanceof MediaStream&&media.getVideoTracks().some(track=>track.readyState==='live'&&!track.muted);
  };

  function setMode(mode){
    if(currentMode===mode)return;
    currentMode=mode;
    window.DARTARENA_ACTIVE_MEDIA_MODE=mode;
    console.debug('[ROOM MEDIA ROUTER]',mode);
    try{window.dispatchEvent(new CustomEvent('dartarena:media-mode',{detail:{mode}}))}catch{}
  }

  function loadFallback(mode='sfu-fallback',secure=false){
    if(fallbackLoaded||handoffStarted)return;
    fallbackLoaded=true;
    clearInterval(timer);
    timer=null;
    setMode(mode);
    try{setStatus('Direkte video kunne ikke kobles til – bytter til Cloudflare…')}catch{}
    const script=document.createElement('script');
    script.src=secure?'room-sfu-media-secure.js?v=20261210-handoff1':'room-sfu-media.js?v=20261210-handoff1';
    script.async=false;
    pendingFallback=script;
    script.onload=()=>{pendingFallback=null};
    script.onerror=()=>{
      pendingFallback=null;
      if(handoffStarted)return;
      console.error('[ROOM MEDIA ROUTER] Could not load SFU fallback');
      try{setStatus('Kunne ikke starte video-fallback. Last siden på nytt.')}catch{}
    };
    document.head.appendChild(script);
  }

  const selected=await window.DartArenaMediaMode?.getMode?.()||'legacy';
  if(handoffStarted)return;
  if(selected==='sfu'){
    loadFallback('sfu',true);
    return;
  }
  setMode('peer');
  window.DARTARENA_ACTIVE_MEDIA_MODE='peer';

  timer=setInterval(()=>{
    if(handoffStarted)return;
    const peer=safePeer();
    if(peer)window.DARTARENA_ACTIVE_MEDIA_PC=peer;
    const state=peer?.connectionState||'none';
    const now=Date.now();

    if(state==='connected'&&hasRemoteVideo()){
      connectedOnce=true;
      readySince=0;
      outageSince=0;
      setMode('peer');
      return;
    }

    if(!bothReady()){
      readySince=0;
      outageSince=0;
      return;
    }

    if(!connectedOnce){
      if(!readySince)readySince=now;
      if(now-readySince>=8000)loadFallback();
      return;
    }

    if(!outageSince)outageSince=now;
    if(now-outageSince>=12000)loadFallback();
  },400);

  window.addEventListener('pagehide',()=>{
    clearInterval(timer);
    timer=null;
  },{once:true});
})();
