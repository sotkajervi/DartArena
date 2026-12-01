/* One local microphone control for every online match.
 * Change audio track.enabled only; do not stop, clone, republish or reconnect
 * any media and do not touch remote playback. No network calls. */
(()=>{
 'use strict';
 if(window.DartArenaMicrophone)return;
 let desired=null,button=null,lastLabel=null;
 const byId=id=>document.getElementById(id);
 function audioTracks(){
   let s=null;
   try{s=window.DartArenaMatchEngineState?.stream?.()||window.DartArenaOneToOneMedia?.getStream?.()||byId('localVideo')?.srcObject||null}catch{}
   if(!s)try{s=typeof stream!=='undefined'?stream:null}catch{}
   return (s?.getAudioTracks?.()||[]).filter(t=>t.readyState==='live');
 }
 function update(){
   const current=byId('micBtn');
   if(!current)return;
   if(current!==button){
     button=current;lastLabel=null;
     button.onclick=toggle;
   }
   const tracks=audioTracks();
   if(desired!==null)for(const t of tracks)if(t.enabled!==desired)t.enabled=desired;
   const on=tracks.some(t=>t.enabled);
   button.disabled=!tracks.length;
   button.classList.toggle('danger',tracks.length>0&&!on);
   button.setAttribute('aria-pressed',String(on));
   const label=on?'Mikrofon av':'Mikrofon på';
   if(label!==lastLabel){button.textContent=label;lastLabel=label}
 }
 function toggle(){
   const tracks=audioTracks();
   if(!tracks.length){update();return}
   desired=!tracks.some(t=>t.enabled);
   for(const t of tracks)t.enabled=desired;
   update();
 }
 const timer=setInterval(update,500);
 window.DartArenaMicrophone=Object.freeze({sync:update});
 const video=byId('localVideo');
 video?.addEventListener('loadedmetadata',update);
 video?.addEventListener('emptied',update);
 window.addEventListener('pagehide',()=>{
   clearInterval(timer);video?.removeEventListener('loadedmetadata',update);video?.removeEventListener('emptied',update);
 },{once:true});
 update();
})();
