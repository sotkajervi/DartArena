/* Cam-test calibration for virtual Zoom-cam. Saves coordinates only, never camera streams. */
(()=>{
'use strict';
const Z=window.DartArenaZoomCam;
const modal=document.getElementById('cameraTestModal');
const preview=modal?.querySelector('.cam-test-preview');
const video=document.getElementById('cameraTestVideo');
const camera=document.getElementById('cameraTestCameraSelect');
if(!Z||!modal||!preview||!video||!camera)return;
const tools=document.createElement('div');
tools.className='cam-zoom-tools';
tools.innerHTML='<div class="cam-zoom-row"><button type="button" id="camZoomCalibrate" class="outline">Kalibrer Zoom-cam</button><button type="button" id="camZoomPreview" class="outline">Forhåndsvis Zoom-cam</button><button type="button" id="camZoomClear" class="outline">Fjern kalibrering</button></div><div class="cam-zoom-settings"><label>Følsomhet<select id="camZoomSensitivity"><option value="normal" selected>Normal (stabil)</option><option value="low">Lav</option><option value="high">Høy (test)</option></select></label></div><p class="muted compact" id="camZoomHelp">Marker Bull og deretter D20. Zoom-cam kan velges i venterom etter kalibrering.</p>';
preview.insertAdjacentElement('afterend',tools);
const activationLabel=document.createElement('label');
activationLabel.className='cam-zoom-guide-toggle';
activationLabel.innerHTML='<input type="checkbox" id="camZoomUseInMatch"> Bruk Zoom-cam automatisk i venterom og kamp';
tools.appendChild(activationLabel);
const activation=activationLabel.querySelector('input');
const button=tools.querySelector('#camZoomCalibrate'),clear=tools.querySelector('#camZoomClear'),help=tools.querySelector('#camZoomHelp');
const previewButton=tools.querySelector('#camZoomPreview');
const sensitivitySelect=tools.querySelector('#camZoomSensitivity');
const framingPanel=document.createElement('section');
framingPanel.className='cam-zoom-framing';
framingPanel.innerHTML=`
  <div class="cam-zoom-framing-header"><strong>UTSNITT OG PLASSERING</strong><span>Lagres med kalibreringen</span></div>
  <div class="cam-zoom-framing-controls">
    <label class="cam-zoom-range">Digital zoom <output id="camFramingValue">1,0×</output>
      <input id="camFramingZoom" type="range" min="1" max="3" step="0.1" value="1" aria-label="Digital zoom">
    </label>
    <button type="button" class="outline" id="camFramingReset">Nullstill utsnitt</button>
  </div>
  <label class="cam-zoom-guide-toggle"><input type="checkbox" id="camFramingGuide"> Vis hvor Zoom-cam-vinduet kommer</label>
  <p class="muted compact">Dra i kamerabildet for å flytte utsnittet etter at du har zoomet inn. Hold gjerne øvre høyre hjørne ledig – anbefalt, ikke nødvendig.</p>
`;
tools.appendChild(framingPanel);
const hitPanel=document.createElement('section');
hitPanel.className='cam-zoom-framing';
hitPanel.innerHTML=`
  <div class="cam-zoom-framing-header"><strong>FINJUSTER ZOOM-PUNKT</strong><span>Kun dette kameraet</span></div>
  <div class="cam-zoom-framing-controls">
    <label class="cam-zoom-range">Horisontalt <output id="camHitOffsetXValue">Ingen</output>
      <input id="camHitOffsetX" type="range" min="-1" max="1" step="0.025" value="0" aria-label="Treffpunkt venstre eller høyre">
    </label>
    <label class="cam-zoom-range">Vertikalt <output id="camHitOffsetYValue">Ingen</output>
      <input id="camHitOffsetY" type="range" min="-1" max="1" step="0.025" value="0" aria-label="Treffpunkt opp eller ned">
    </label>
    <button type="button" class="outline" id="camHitOffsetReset">Nullstill treffpunkt</button>
  </div>
  <div class="cam-zoom-nudge-layout">
    <div class="cam-zoom-nudge-pad" role="group" aria-label="Finjuster Zoom-cam i fire retninger">
      <button type="button" class="outline cam-nudge-up" data-cam-hit-nudge="up" aria-label="Flytt zoompunkt opp">↑</button>
      <button type="button" class="outline cam-nudge-left" data-cam-hit-nudge="left" aria-label="Flytt zoompunkt venstre">←</button>
      <button type="button" class="outline cam-nudge-center" id="camHitOffsetCenter" aria-label="Nullstill horisontal og vertikal justering" title="Nullstill justering">◎</button>
      <button type="button" class="outline cam-nudge-right" data-cam-hit-nudge="right" aria-label="Flytt zoompunkt høyre">→</button>
      <button type="button" class="outline cam-nudge-down" data-cam-hit-nudge="down" aria-label="Flytt zoompunkt ned">↓</button>
      <small>Hvert trykk: 2,5 % av skiveradiusen</small>
    </div>
    <div class="cam-zoom-hit-preview">
      <div class="cam-zoom-hit-preview-title"><strong>LIVE ZOOMUTSNITT</strong><span>T20 som prøvepunkt</span></div>
      <canvas id="camHitOffsetPreview" width="320" height="240" role="img" aria-label="Live zoomutsnitt som flyttes med piljusteringene"></canvas>
      <div class="cam-zoom-hit-preview-hint" id="camHitOffsetPreviewHint" aria-live="polite">Start kamera og kalibrer skiva for livevisning.</div>
    </div>
  </div>
  <p class="muted compact">Pilene og skyveknappene flytter zoomens visningspunkt, ikke skivekalibreringen. Se resultatet direkte i livevinduet over. Hvis Zoom-cam peker over pilspissen, velg Ned. Dette endrer ikke scoring eller heatmap.</p>
`;
tools.appendChild(hitPanel);
const hitX=hitPanel.querySelector('#camHitOffsetX');
const hitY=hitPanel.querySelector('#camHitOffsetY');
const hitXValue=hitPanel.querySelector('#camHitOffsetXValue');
const hitYValue=hitPanel.querySelector('#camHitOffsetYValue');
const hitReset=hitPanel.querySelector('#camHitOffsetReset');
const hitCenter=hitPanel.querySelector('#camHitOffsetCenter');
const hitLiveCanvas=hitPanel.querySelector('#camHitOffsetPreview');
const hitLiveCtx=hitLiveCanvas.getContext('2d',{alpha:false});
const hitLiveHint=hitPanel.querySelector('#camHitOffsetPreviewHint');
function showHitOffset(){
  const x=Number(hitX.value),y=Number(hitY.value);
  hitXValue.textContent=x?(x<0?'Venstre ':'Høyre ')+Math.round(Math.abs(x)*100)+'%':'Ingen';
  hitYValue.textContent=y?(y<0?'Opp ':'Ned ')+Math.round(Math.abs(y)*100)+'%':'Ingen';
}
function loadHitOffset(){
  const data=Z.loadConfig(localStorage);
  const value=Z.hitOffsetOf(data&&data.deviceId===deviceId()?data:{});
  hitX.value=String(value.hitOffsetX);hitY.value=String(value.hitOffsetY);
  showHitOffset();
}
function saveHitOffset(){
  showHitOffset();
  const data=Z.loadConfig(localStorage);
  if(data&&data.deviceId===deviceId()){
    const offset={hitOffsetX:Number(hitX.value),hitOffsetY:Number(hitY.value)};
    if(Z.saveConfig(localStorage,{...data,...offset})){
      zoomSession?.setHitOffset?.(offset);
      zoomSession?.showCalibrationSample?.();
    }
  }
}
hitX.addEventListener('input',saveHitOffset);
hitY.addEventListener('input',saveHitOffset);
function clearHitOffset(){hitX.value='0';hitY.value='0';saveHitOffset()}
hitReset.addEventListener('click',clearHitOffset);
hitCenter.addEventListener('click',clearHitOffset);
hitPanel.querySelectorAll('[data-cam-hit-nudge]').forEach(button=>{
  button.addEventListener('click',()=>{
    const direction=button.dataset.camHitNudge;
    const delta=0.025;
    if(direction==='left'||direction==='right'){
      const next=Number(hitX.value)+(direction==='right'?delta:-delta);
      hitX.value=String(Math.max(-1,Math.min(1,Math.round(next*1000)/1000)));
    }else{
      const next=Number(hitY.value)+(direction==='down'?delta:-delta);
      hitY.value=String(Math.max(-1,Math.min(1,Math.round(next*1000)/1000)));
    }
    saveHitOffset();
  });
});
function drawHitOffsetPreview(){
  if(!hitLiveCtx)return;
  const w=hitLiveCanvas.width,h=hitLiveCanvas.height;
  hitLiveCtx.fillStyle='#061317';hitLiveCtx.fillRect(0,0,w,h);
  const config=Z.loadConfig(localStorage),device=deviceId();
  const tracker=window.DartArenaAutoZoom;
  if(!config||config.deviceId!==device||!tracker||!video.videoWidth||!video.videoHeight||video.readyState<2){
    hitLiveHint.textContent='Start kamera og kalibrer Bull + D20 for livevisning.';
    return;
  }
  const sw=video.videoWidth,sh=video.videoHeight;
  const raw=tracker.targetPoint(config.cx*sw,config.cy*sh,config.radius*sw,'T20',config.rotation);
  if(!raw)return;
  const adjusted=Z.offsetHit(raw,config.radius*sw,{
    hitOffsetX:Number(hitX.value),hitOffsetY:Number(hitY.value)
  });
  const crop=tracker.zoomCrop(sw,sh,adjusted.x,adjusted.y,config.radius*sw,w/h);
  try{
    hitLiveCtx.drawImage(video,crop.x,crop.y,crop.width,crop.height,0,0,w,h);
    // Fixed centre reference: the picture moves behind the crosshair.
    hitLiveCtx.strokeStyle='#00eaf4';hitLiveCtx.lineWidth=2;
    hitLiveCtx.beginPath();
    hitLiveCtx.moveTo(w/2-9,h/2);hitLiveCtx.lineTo(w/2+9,h/2);
    hitLiveCtx.moveTo(w/2,h/2-9);hitLiveCtx.lineTo(w/2,h/2+9);
    hitLiveCtx.stroke();
    hitLiveHint.textContent='Live • horisontalt '+Math.round(Number(hitX.value)*100)+' %, vertikalt '+Math.round(Number(hitY.value)*100)+' %';
  }catch(error){
    hitLiveHint.textContent='Videobildet oppdateres ikke ennå. Prøver igjen.';
  }
}
const zoomInput=framingPanel.querySelector('#camFramingZoom');
const zoomValue=framingPanel.querySelector('#camFramingValue');
const frameReset=framingPanel.querySelector('#camFramingReset');
const guideToggle=framingPanel.querySelector('#camFramingGuide');
const guide=document.createElement('div');
guide.className='cam-zoom-inset-guide hidden';
guide.innerHTML='<span>ZOOM-CAM HER</span>';
preview.appendChild(guide);
const framedCanvas=document.createElement('canvas');
framedCanvas.className='cam-zoom-framed-canvas';
framedCanvas.width=1280;framedCanvas.height=720;framedCanvas.hidden=true;
preview.appendChild(framedCanvas);
const frameCtx=framedCanvas.getContext('2d',{alpha:false});
let framing=Z.framingOf(),framingLoop=0,dragging=null;
function updateFramingDisplay(){
  zoomInput.value=String(framing.zoom);
  zoomValue.textContent=framing.zoom.toFixed(1).replace('.',',')+'×';
  framedCanvas.style.cursor=framing.zoom>1?'grab':'default';
}
function loadFraming(){
  const data=Z.loadConfig(localStorage);
  framing=Z.framingOf(data&&data.deviceId===deviceId()?data:null);
  updateFramingDisplay();
  loadHitOffset();
}
function saveFraming(){
  const data=Z.loadConfig(localStorage);
  if(data&&data.deviceId===deviceId())Z.saveConfig(localStorage,{...data,...framing});
}
function drawFramed(){
  if(modal.classList.contains('hidden')){framingLoop=0;return}
  try{
    if(frameCtx&&video.videoWidth&&video.videoHeight&&video.readyState>=2){
      const crop=Z.framingCrop(video.videoWidth,video.videoHeight,framing);
      const w=framedCanvas.width,h=framedCanvas.height,fit=Math.min(w/crop.width,h/crop.height);
      const dx=(w-crop.width*fit)/2,dy=(h-crop.height*fit)/2;
      frameCtx.fillStyle='#030708';frameCtx.fillRect(0,0,w,h);
      frameCtx.drawImage(video,crop.x,crop.y,crop.width,crop.height,
        dx,dy,crop.width*fit,crop.height*fit);
      framedCanvas.hidden=false;
    }else framedCanvas.hidden=true;
    drawHitOffsetPreview();
  }catch(error){
    // A transient camera frame must not permanently stop Cam-test previews.
    framedCanvas.hidden=true;
  }finally{
    framingLoop=requestAnimationFrame(drawFramed);
  }
}
function startFramingLoop(){
  if(!framingLoop)framingLoop=requestAnimationFrame(drawFramed);
}
function stopFramingLoop(){
  if(framingLoop)cancelAnimationFrame(framingLoop);
  framingLoop=0;framedCanvas.hidden=true;dragging=null;
}
function framingChanged(){
  updateFramingDisplay();
  saveFraming();
  zoomSession?.setFraming?.(framing);
}
zoomInput.addEventListener('input',()=>{
  framing=Z.framingOf({...framing,zoom:Number(zoomInput.value)});
  framingChanged();
});
frameReset.addEventListener('click',()=>{
  framing=Z.framingOf();
  framingChanged();
});
guideToggle.addEventListener('change',()=>{
  guide.classList.toggle('hidden',!guideToggle.checked);
});
framedCanvas.addEventListener('pointerdown',event=>{
  if(framing.zoom<=1||step||!video.videoWidth)return;
  dragging={id:event.pointerId,x:event.clientX,y:event.clientY};
  framedCanvas.setPointerCapture?.(event.pointerId);
  framedCanvas.style.cursor='grabbing';
  event.preventDefault();
});
framedCanvas.addEventListener('pointermove',event=>{
  if(!dragging||dragging.id!==event.pointerId)return;
  const rect=framedCanvas.getBoundingClientRect();
  const dx=event.clientX-dragging.x,dy=event.clientY-dragging.y;
  const extent=framing.zoom-1;
  const next=Z.framingOf({...framing,
    panX:framing.panX-2*dx/(rect.width*extent),
    panY:framing.panY-2*dy/(rect.height*extent)});
  framing=next;dragging.x=event.clientX;dragging.y=event.clientY;
  zoomSession?.setFraming?.(framing);
  event.preventDefault();
});
function endFramingDrag(event){
  if(!dragging||dragging.id!==event.pointerId)return;
  dragging=null;framedCanvas.style.cursor='grab';saveFraming();
}
framedCanvas.addEventListener('pointerup',endFramingDrag);
framedCanvas.addEventListener('pointercancel',endFramingDrag);

const previewVideo=document.createElement('video');
previewVideo.className='cam-zoom-preview hidden';
previewVideo.muted=true;previewVideo.autoplay=true;previewVideo.playsInline=true;
previewVideo.setAttribute('aria-label','Forhåndsvisning av Zoom-cam');
tools.appendChild(previewVideo);
let zoomSession=null;
function stopPreview(){
  previewVideo.pause();
  previewVideo.srcObject=null;
  zoomSession?.stop();zoomSession=null;
  previewVideo.classList.add('hidden');
  previewButton.textContent='Forhåndsvis Zoom-cam';
}
const marker=document.createElement('div');marker.className='cam-zoom-calibration-layer hidden';
marker.title='Klikk Bull og deretter D20 i kamerabildet';
preview.appendChild(marker);
let step=0,bull=null;
function track(){return video.srcObject?.getVideoTracks?.()[0]||null}
function deviceId(){return track()?.getSettings?.()?.deviceId||camera.value||''}
function updateHelp(){
  const data=Z.loadConfig(localStorage);
  activation.checked=!!(data&&data.deviceId===deviceId()&&Z.selected(localStorage));
  if(data&&data.deviceId===deviceId()){
    sensitivitySelect.value=data.sensitivity||'normal';
    help.textContent=activation.checked
      ?'Zoom-cam er kalibrert og valgt for venterom og kamp.'
      :'Zoom-cam er kalibrert. Huk av «Bruk Zoom-cam automatisk» eller velg den i venterommet.';
  }else{
    help.textContent='Kalibrer dette kameraet: klikk Bull, deretter D20 på dobbelringen. Valget lagres for venterommet.';
  }
}
activation.addEventListener('change',()=>{
  if(!activation.checked){
    Z.setSelected(localStorage,false);
    updateHelp();
    return;
  }
  const config=Z.loadConfig(localStorage);
  if(!config||config.deviceId!==deviceId()){
    Z.setSelected(localStorage,false);
    activation.checked=false;
    help.textContent='Kalibrer dette kameraet med Bull og D20 før du aktiverer Zoom-cam.';
    return;
  }
  Z.setSelected(localStorage,true);
  updateHelp();
});
function cancel(){step=0;bull=null;marker.classList.add('hidden')}
previewButton.addEventListener('click',async()=>{
  if(zoomSession){stopPreview();return}
  const config=Z.loadConfig(localStorage),physical=track();
  if(!config||!physical||!Z.compatible(config,physical,video.videoWidth,video.videoHeight)){
    help.textContent='Kalibrer valgt kamera først, med samme videoformat.';return
  }
  try{
    // Preview gets the same CSS color treatment as Cam-test; avoid applying it twice.
    zoomSession=Z.create(new MediaStream([physical]),config,{picture:false});
    zoomSession.showCalibrationSample?.();
    previewVideo.srcObject=zoomSession.stream;
    previewVideo.classList.remove('hidden');
    previewButton.textContent='Stopp forhåndsvisning';
    await previewVideo.play();
    help.textContent='Dette er Zoom-cam-videoen som sendes til motstanderen. Hele skiva og zoomvinduet er i samme bilde.';
  }catch(error){
    stopPreview();
    help.textContent='Forhåndsvisning kan ikke startes: '+(error?.message||String(error));
  }
});
button.addEventListener('click',()=>{
  if(!video.videoWidth||!track()){help.textContent='Start kameraet først.';return}
  stopPreview();cancel();step=1;marker.classList.remove('hidden');help.textContent='Klikk midt i Bull på kamerabildet.';
});
marker.addEventListener('click',event=>{
  if(!step)return;
  const pt=Z.framedPointer(video,preview,event,framing);
  if(!pt){help.textContent='Klikk innenfor kamerabildet.';return}
  if(step===1){bull=pt;step=2;help.textContent='Klikk midt i D20 på den ytre dobbelringen.';return}
  const settings=Z.calibration(video,bull,pt,deviceId());
  if(!settings||!Z.saveConfig(localStorage,{...settings,...framing,speed:'fast',sensitivity:sensitivitySelect.value,
    hitOffsetX:Number(hitX.value),hitOffsetY:Number(hitY.value)})){
    help.textContent='Kalibreringen ble ikke gyldig. Sjekk D20 og prøv igjen.';return
  }
  cancel();stopPreview();updateHelp();
});
clear.addEventListener('click',()=>{
  stopPreview();
  localStorage.removeItem(Z.CONFIG_KEY);
  Z.setSelected(localStorage,false);
  cancel();loadFraming();updateHelp();
});
function saveOptions(){
  const data=Z.loadConfig(localStorage);
  if(data&&data.deviceId===deviceId()){
    Z.saveConfig(localStorage,{...data,speed:'fast',sensitivity:sensitivitySelect.value});
  }
  stopPreview();
}
sensitivitySelect.addEventListener('change',saveOptions);
camera.addEventListener('change',()=>{stopPreview();cancel();setTimeout(()=>{loadFraming();updateHelp()},300)});
document.getElementById('closeCameraTest')?.addEventListener('click',()=>{stopPreview();cancel();stopFramingLoop()});
document.getElementById('cameraTestBackdrop')?.addEventListener('click',stopFramingLoop);
document.getElementById('restartCameraTest')?.addEventListener('click',stopPreview);
window.addEventListener('pagehide',()=>{stopPreview();stopFramingLoop()});
document.getElementById('cameraTestBtn')?.addEventListener('click',()=>{loadFraming();startFramingLoop();setTimeout(updateHelp,400)});

/* Optional guided trial: use the actual match ZoomCam detector, with draft
   offsets. Only Save commits offsets; cancelling leaves configuration intact. */
const wizard=document.createElement('section');
wizard.className='cam-zoom-framing';
wizard.innerHTML='<div class="cam-zoom-framing-header"><strong>ZOOMCAM • TESTVEIVISER</strong><span>Beta</span></div><button type="button" class="primary wide" id="camWizardStart">Start steg-for-steg test</button><dialog id="camWizardBody" aria-labelledby="camWizardTitle" style="width:min(780px,94vw);max-height:90dvh;overflow:auto;box-sizing:border-box;background:#101b24;color:#eefaff;border:1px solid #28747b;border-radius:16px;padding:20px;box-shadow:0 0 0 100vmax rgba(0,0,0,.65)"><h2 id="camWizardTitle" style="margin:0 0 10px;color:#00eaf4">ZoomCam-kalibrering</h2><p style="font-weight:700;color:#ffcf80">Viktig: La pil 1 stå i skiva helt til pil 2 er godkjent og testen er lagret.</p><p style="font-size:1.1rem;font-weight:700;min-height:3em" id="camWizardStatus" role="status" aria-live="polite"></p><canvas id="camWizardImage" width="640" height="360" style="display:block;width:100%;height:auto;cursor:crosshair;touch-action:manipulation;border:1px solid #28747b;border-radius:10px" aria-label="Klikk på pilens faktiske innslagspunkt i skiva"></canvas><p id="camWizardStats" class="muted compact"></p><div class="cam-zoom-row"><button type="button" class="outline" id="camWizardArm">Klar for testpil 1</button><button type="button" class="primary" id="camWizardAccept" disabled>Godkjenn pil 1</button><button type="button" class="outline" id="camWizardRetry">Prøv på nytt</button><button type="button" class="primary" id="camWizardSave" disabled>Lagre og fullfør</button><button type="button" class="outline" id="camWizardCancel">Avbryt</button></div></dialog>';
tools.insertBefore(wizard,framingPanel);
const wq=id=>wizard.querySelector('#'+id);
const wBody=wq('camWizardBody'),wStatus=wq('camWizardStatus'),wStats=wq('camWizardStats'),wCanvas=wq('camWizardImage'),wCtx=wCanvas.getContext('2d');
const wArm=wq('camWizardArm'),wAccept=wq('camWizardAccept'),wSave=wq('camWizardSave');
let trial=null;
const average=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
function wizardStop(){
  if(trial){trial.session?.stop();clearTimeout(trial.timer);cancelAnimationFrame(trial.raf);trial=null;}
  if(wBody.open)wBody.close();wq('camWizardStart').disabled=false;
}
function wizardRender(){
  const t=trial;if(!t)return;
  if(modal.classList.contains('hidden')||track()!==t.physical||!Z.compatible(t.config,t.physical,video.videoWidth,video.videoHeight)){wizardStop();return;}
  const zoom=t.samples.length===1&&t.phase==='review'&&t.raw;
  const sw=video.videoWidth,sh=video.videoHeight;
  const crop=zoom?t.crop:{x:0,y:0,width:sw,height:sh};
  const height=Math.round(wCanvas.width*crop.height/crop.width);
  if(wCanvas.height!==height)wCanvas.height=height;
  const w=wCanvas.width,h=wCanvas.height;
  wCtx.fillStyle='#071012';wCtx.fillRect(0,0,w,h);
  if(video.readyState>=2){
    try{wCtx.drawImage(video,crop.x,crop.y,crop.width,crop.height,0,0,w,h);}catch{}
  }
  if(t.raw){
    const mark=(p,color)=>{const x=(p.x-crop.x)*w/crop.width,y=(p.y-crop.y)*h/crop.height;wCtx.strokeStyle=color;wCtx.lineWidth=2;wCtx.beginPath();wCtx.arc(x,y,7,0,Math.PI*2);wCtx.stroke();wCtx.beginPath();wCtx.moveTo(x-10,y);wCtx.lineTo(x+10,y);wCtx.moveTo(x,y-10);wCtx.lineTo(x,y+10);wCtx.stroke()};
    mark(t.corrected||Z.offsetHit(t.raw,t.config.radius*t.raw.width,t.draft),'#00eaf4');
    if(!zoom)mark(t.raw,'#ffb547');
  }
  t.raf=requestAnimationFrame(wizardRender);
}
function wizardPrompt(){
  const t=trial;if(!t)return;
  const n=t.samples.length+1;
  wStats.textContent='Testpil '+n+' av 2';
  wArm.hidden=t.phase!=='empty';wArm.disabled=t.phase!=='empty';
  wAccept.hidden=n!==1;wAccept.disabled=t.phase!=='review'||!t.corrected;
  wSave.hidden=n!==2;wSave.disabled=t.phase!=='review'||!t.corrected;
  if(t.phase==='empty')wStatus.textContent='Steg 1 av 2: Tøm skiva. Trykk Klar for testpil 1, kast én pil og la den stå.';
  if(t.phase==='arming')wStatus.textContent=n===1?'Gjør klar kameraet. Ikke kast ennå.':'La pil 1 stå! Gjør klar kameraet for pil 2. Ikke kast ennå.';
  if(t.phase==='throw')wStatus.textContent=n===1?'Kast første pil nå. La den stå i skiva.':'Kast neste pil nå. La første pil stå i skiva.';
  if(t.phase==='review')wStatus.textContent=n===1?'Trykk på pilspissen i det store bildet. Godkjenn pil 1, men la den stå i skiva.':'Finjustering: Trykk på spissen til pil 2 i zoomutsnittet. Trykk deretter Lagre og fullfør.';
}
wq('camWizardStart').addEventListener('click',()=>{
  const config=Z.loadConfig(localStorage),physical=track();
  if(!config||!physical||!Z.compatible(config,physical,video.videoWidth,video.videoHeight)){
    help.textContent='Start kamera og kalibrer Bull + D20 først. Deretter start testveiviseren.';return;
  }
  stopPreview();wizardStop();
  trial={config:{...config},physical,draft:Z.hitOffsetOf(config),samples:[],phase:'empty',raw:null,corrected:null,session:null,timer:null,raf:0};
  wCanvas.height=Math.round(wCanvas.width*video.videoHeight/video.videoWidth);
  wBody.showModal();wq('camWizardStart').disabled=true;wizardPrompt();wizardRender();
});
function armWizard(){
  const t=trial;if(!t)return;
  clearTimeout(t.timer);t.session?.stop();t.session=null;
  t.raw=null;t.corrected=null;t.phase='arming';wizardPrompt();
  try{
    t.session=Z.create(new MediaStream([t.physical]),{...t.config,...t.draft},{picture:false,onStableHit:raw=>{
      if(trial!==t||t.phase!=='throw')return;
      t.raw={...raw};t.corrected=null;
      const center=Z.offsetHit(raw,t.config.radius*raw.width,t.draft);
      t.crop=window.DartArenaAutoZoom.zoomCrop(raw.width,raw.height,center.x,center.y,t.config.radius*raw.width,4/3);
      t.phase='review';t.session?.pauseTracking();wizardPrompt();
    }});
    // The new reference includes the first dart for test 2.
    t.session.resetToT20();
    t.timer=setTimeout(()=>{if(trial===t&&t.phase==='arming'){t.phase='throw';wizardPrompt();}},2200);
  }catch(error){t.session?.stop();t.session=null;t.phase='retry';wizardPrompt();wStatus.textContent='Kunne ikke starte ZoomCam. Trykk Prøv på nytt: '+error.message;}
}
wArm.addEventListener('click',()=>{if(trial?.phase==='empty')armWizard()});
wCanvas.addEventListener('click',event=>{
  const t=trial;if(!t||t.phase!=='review'||!t.raw)return;
  const rect=wCanvas.getBoundingClientRect();
  const crop=t.samples.length===1?t.crop:{x:0,y:0,width:t.raw.width,height:t.raw.height};
  const x=crop.x+(event.clientX-rect.left)/rect.width*crop.width,y=crop.y+(event.clientY-rect.top)/rect.height*crop.height;
  if(!Number.isFinite(x)||!Number.isFinite(y)||Math.hypot(x-t.config.cx*t.raw.width,y-t.config.cy*t.raw.height)>t.config.radius*t.raw.width*1.2)return;
  t.corrected={x,y};wizardPrompt();
});
function sampleOffset(t){
  if(!t||t.phase!=='review'||!t.raw||!t.corrected)return null;
  const radius=t.config.radius*t.raw.width;
  const dx=(t.corrected.x-t.raw.x)/radius,dy=(t.corrected.y-t.raw.y)/radius;
  if(![dx,dy].every(Number.isFinite)||Math.abs(dx)>1||Math.abs(dy)>1){wStatus.textContent='For stort avvik. Trykk Prøv på nytt.';return null;}
  return {dx,dy};
}
wAccept.addEventListener('click',()=>{
  const t=trial;if(!t||t.samples.length!==0)return;
  const sample=sampleOffset(t);if(!sample)return;
  t.samples.push(sample);t.draft={hitOffsetX:sample.dx,hitOffsetY:sample.dy};
  armWizard();
});
wq('camWizardRetry').addEventListener('click',()=>{
  const t=trial;if(!t)return;
  // Restart both samples so removal cannot be interpreted as a new dart.
  clearTimeout(t.timer);t.session?.stop();t.session=null;t.samples=[];t.draft=Z.hitOffsetOf(t.config);t.raw=null;t.corrected=null;t.phase='empty';wizardPrompt();
});
wSave.addEventListener('click',()=>{
  const t=trial;if(!t||t.samples.length!==1)return;
  const sample=sampleOffset(t);if(!sample)return;
  const current=Z.loadConfig(localStorage);
  if(!current||!['deviceId','cx','cy','radius','rotation','aspect'].every(k=>current[k]===t.config[k])||track()!==t.physical){wStatus.textContent='Kamera eller kalibrering er endret. Start testen på nytt.';return;}
  const samples=[...t.samples,sample];
  const offset={hitOffsetX:average(samples.map(s=>s.dx)),hitOffsetY:average(samples.map(s=>s.dy))};
  if(!Z.saveConfig(localStorage,{...current,...offset})){wStatus.textContent='Kunne ikke lagre justering.';return;}
  wizardStop();loadHitOffset();help.textContent='ZoomCam-justeringen er lagret. Valg for bruk i kamp er uendret.';
});
wq('camWizardCancel').addEventListener('click',wizardStop);
wBody.addEventListener('cancel',event=>{event.preventDefault();wizardStop()});
for(const el of [button,clear,previewButton,camera,sensitivitySelect,hitX,hitY,hitReset,hitCenter,document.getElementById('closeCameraTest'),document.getElementById('cameraTestBackdrop'),document.getElementById('restartCameraTest')]){
  el?.addEventListener(el===camera||el===sensitivitySelect?'change':el===hitX||el===hitY?'input':'click',wizardStop);
}
window.addEventListener('pagehide',wizardStop);

loadFraming();updateHelp();
})();
