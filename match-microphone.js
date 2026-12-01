/* Shared microphone control for live match rooms. No media transport changes. */
(()=>{
  'use strict';
  if(window.DartArenaMatchMicrophone)return;
  const mic=document.getElementById('micBtn');
  if(!mic)return;
  const camera=document.getElementById('cameraBtn');
  const video=document.getElementById('localVideo');
  const sidebar=camera?.closest('.match-info')||document.querySelector('.jdc-online-info');
  if(!sidebar)return;
  if(camera)camera.after(mic);
  else if(mic.parentElement!==sidebar)sidebar.prepend(mic);
  mic.hidden=false;
  mic.type='button';
  mic.classList.remove('hidden','danger');
  mic.classList.add('wide','da-match-mic');
  const style=document.createElement('style');
  style.textContent='.da-match-mic{width:100%;margin-top:6px!important}.da-match-mic[aria-pressed="true"]:not(:disabled){color:#34d399!important;border-color:#34d399!important}.da-match-mic[aria-pressed="false"]:not(:disabled){color:#f87171!important;border-color:#f87171!important}';
  document.head.appendChild(style);

  let wanted=null;
  let currentKey=null;
  function key(){
    const id=window.DartArenaMatchEngineState?.matchId?.()||new URLSearchParams(location.search).get('id');
    return id?'dartarena-match-mic:'+id:null;
  }
  function tracks(){
    let source=video?.srcObject;
    if(!source?.getAudioTracks?.().some(t=>t.readyState==='live')){
      source=window.DartArenaMatchEngineState?.stream?.()||null;
      if(!source)try{source=typeof stream!=='undefined'?stream:null}catch{}
    }
    return source?.getAudioTracks?.().filter(t=>t.readyState==='live')||[];
  }
  function sync(){
    const nextKey=key();
    if(nextKey!==currentKey){
      currentKey=nextKey;
      wanted=null;
      try{const saved=nextKey&&sessionStorage.getItem(nextKey);if(saved==='off'||saved==='on')wanted=saved==='on'}catch{}
    }
    const active=tracks();
    if(active.length){
      if(wanted===null)wanted=active.some(t=>t.enabled);
      for(const track of active)if(track.enabled!==wanted)track.enabled=wanted;
    }
    const on=active.length>0&&wanted===true;
    const en=document.documentElement.lang.toLowerCase().startsWith('en');
    const label=on?(en?'Microphone on':'Mikrofon på'):(en?'Microphone off':'Mikrofon av');
    if(mic.textContent!==label)mic.textContent=label;
    const action=on?(en?'Mute microphone':'Slå av mikrofon'):(en?'Unmute microphone':'Slå på mikrofon');
    if(mic.getAttribute('aria-label')!==action)mic.setAttribute('aria-label',action);
    if(mic.getAttribute('aria-pressed')!==String(on))mic.setAttribute('aria-pressed',String(on));
    mic.disabled=!active.length;
  }
  mic.onclick=()=>{
    sync();
    if(mic.disabled)return;
    wanted=!wanted;
    try{if(currentKey)sessionStorage.setItem(currentKey,wanted?'on':'off')}catch{}
    sync();
  };
  window.DartArenaMatchMicrophone={sync};
  video?.addEventListener('loadedmetadata',sync);
  video?.addEventListener('playing',sync);
  window.addEventListener('dartarena:media-mode',sync);
  window.addEventListener('pageshow',sync);
  setInterval(sync,500);
  sync();
})();
