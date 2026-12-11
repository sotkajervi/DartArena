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
tools.innerHTML='<div class="cam-zoom-row"><button type="button" id="camZoomCalibrate" class="outline">Kalibrer Zoom-cam</button><button type="button" id="camZoomTest" class="outline">Test ZoomCam</button><button type="button" id="camZoomClear" class="outline">Fjern kalibrering</button></div><div class="cam-zoom-settings"><label>Følsomhet<select id="camZoomSensitivity"><option value="normal" selected>Normal (stabil)</option><option value="low">Lav</option><option value="high">Høy (test)</option></select></label></div><p class="muted compact" id="camZoomHelp">Marker Bull og deretter D20. Zoom-cam kan velges i venterom etter kalibrering.</p>';
preview.insertAdjacentElement('afterend',tools);
const activationLabel=document.createElement('label');
activationLabel.className='cam-zoom-guide-toggle';
activationLabel.innerHTML='<input type="checkbox" id="camZoomUseInMatch"> Bruk Zoom-cam automatisk i venterom og kamp';
tools.appendChild(activationLabel);
const activation=activationLabel.querySelector('input');
const button=tools.querySelector('#camZoomCalibrate'),clear=tools.querySelector('#camZoomClear'),help=tools.querySelector('#camZoomHelp');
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
  if(framing.zoom<=1||!video.videoWidth)return;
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
  
  event.preventDefault();
});
function endFramingDrag(event){
  if(!dragging||dragging.id!==event.pointerId)return;
  dragging=null;framedCanvas.style.cursor='grab';saveFraming();
}
framedCanvas.addEventListener('pointerup',endFramingDrag);
framedCanvas.addEventListener('pointercancel',endFramingDrag);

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
clear.addEventListener('click',()=>{
  
  localStorage.removeItem(Z.CONFIG_KEY);
  Z.setSelected(localStorage,false);
  loadFraming();updateHelp();
});
function saveOptions(){
  const data=Z.loadConfig(localStorage);
  if(data&&data.deviceId===deviceId()){
    Z.saveConfig(localStorage,{...data,speed:'fast',sensitivity:sensitivitySelect.value});
  }
  
}
sensitivitySelect.addEventListener('change',saveOptions);
camera.addEventListener('change',()=>{setTimeout(()=>{loadFraming();updateHelp()},300)});
document.getElementById('closeCameraTest')?.addEventListener('click',()=>{stopFramingLoop()});
document.getElementById('cameraTestBackdrop')?.addEventListener('click',stopFramingLoop);

window.addEventListener('pagehide',()=>{stopFramingLoop()});
document.getElementById('cameraTestBtn')?.addEventListener('click',()=>{loadFraming();startFramingLoop();setTimeout(updateHelp,400)});

/* Optional guided trial: use the actual match ZoomCam detector, with draft
   offsets. Only Save commits offsets; cancelling leaves configuration intact. */
const wizard=document.createElement('section');

wizard.innerHTML='<dialog id="camWizardBody" aria-labelledby="camWizardTitle" style="width:min(780px,94vw);max-height:90dvh;overflow:auto;box-sizing:border-box;background:#101b24;color:#eefaff;border:1px solid #28747b;border-radius:16px;padding:20px;box-shadow:0 0 0 100vmax rgba(0,0,0,.65)"><button type="button" class="outline" id="camWizardCancel" aria-label="Avbryt kalibrering" style="float:right;min-width:36px;padding:6px 12px">×</button><h2 id="camWizardTitle" style="margin:0 0 10px;color:#00eaf4">ZoomCam-kalibrering</h2><p style="font-weight:700;color:#ffcf80">Viktig: La pil 1 stå i skiva helt til pil 2 er godkjent og testen er lagret.</p><p style="font-size:1.1rem;font-weight:700;min-height:3em" id="camWizardStatus" role="status" aria-live="polite"></p><canvas id="camWizardImage" width="640" height="360" style="display:block;width:100%;height:auto;cursor:crosshair;touch-action:manipulation;border:1px solid #28747b;border-radius:10px" aria-label="Klikk på pilens faktiske innslagspunkt i skiva"></canvas><p id="camWizardStats" class="muted compact"></p><div class="cam-zoom-row"><button type="button" class="outline" id="camWizardArm">Bekreft tom skive</button><button type="button" class="primary" id="camWizardAccept" disabled>Godkjenn pil 1</button><button type="button" class="outline" id="camWizardRetry">Prøv på nytt</button><button type="button" class="primary" id="camWizardSave" disabled>Lagre og fullfør</button></div></dialog>';
tools.insertBefore(wizard,framingPanel);
const wq=id=>wizard.querySelector('#'+id);
const wBody=wq('camWizardBody'),wStatus=wq('camWizardStatus'),wStats=wq('camWizardStats'),wCanvas=wq('camWizardImage'),wCtx=wCanvas.getContext('2d');
const wArm=wq('camWizardArm'),wAccept=wq('camWizardAccept'),wSave=wq('camWizardSave'),wRetry=wq('camWizardRetry');
let trial=null;
const average=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
function wizardStop(){
  if(trial){trial.session?.stop();clearTimeout(trial.timer);cancelAnimationFrame(trial.raf);trial=null;}
  if(wBody.open)wBody.close();button.disabled=false;
}
function wizardRender(){
  const t=trial;if(!t)return;
  if(modal.classList.contains('hidden')||track()!==t.physical||video.videoWidth!==t.width||video.videoHeight!==t.height||(t.config&&!Z.compatible(t.config,t.physical,video.videoWidth,video.videoHeight))){wizardStop();return;}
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
  if(t.raw||t.bull){
    const mark=(p,color)=>{const x=(p.x-crop.x)*w/crop.width,y=(p.y-crop.y)*h/crop.height;wCtx.strokeStyle=color;wCtx.lineWidth=2;wCtx.beginPath();wCtx.arc(x,y,7,0,Math.PI*2);wCtx.stroke();wCtx.beginPath();wCtx.moveTo(x-10,y);wCtx.lineTo(x+10,y);wCtx.moveTo(x,y-10);wCtx.lineTo(x,y+10);wCtx.stroke()};
    if(t.raw){mark(t.corrected||Z.offsetHit(t.raw,t.config.radius*t.raw.width,t.draft),'#00eaf4');if(!zoom)mark(t.raw,'#ffb547');}
    else if(t.phase==='d20')mark(t.bull,'#00eaf4');
  }
  t.raf=requestAnimationFrame(wizardRender);
}
function wizardPrompt(){
  const t=trial;if(!t)return;
  const n=t.samples.length+1;
  wStats.textContent=t.phase==='bull'?'Steg 1 av 4 • Bull':t.phase==='d20'?'Steg 2 av 4 • D20':'Steg '+(n+2)+' av 4 • Testpil '+n;
  const ready=t.phase==='empty'||t.phase==='retry';
  const review=t.phase==='review';
  const retry=t.phase==='throw'||review||t.phase==='d20';
  // Explicit display also overrides global button styling that can defeat hidden.
  const visible=(button,show)=>{button.hidden=!show;button.style.display=show?'':'none'};
  visible(wArm,ready);wArm.disabled=!ready;
  wArm.textContent=n===1?'Bekreft tom skive':'Bekreft at kun pil 1 står igjen';
  visible(wRetry,retry);wRetry.textContent=t.phase==='d20'?'Marker Bull på nytt':'Prøv pil '+n+' på nytt';
  visible(wAccept,n===1&&review&&!!t.corrected);wAccept.disabled=!review||!t.corrected;
  visible(wSave,n===2&&review&&!!t.corrected);wSave.disabled=!review||!t.corrected;
  if(t.phase==='bull')wStatus.textContent='Klikk midt i Bull på kamerabildet.';
  if(t.phase==='d20')wStatus.textContent='Klikk midt i D20 på den øverste dobbelringen.';
  if(ready)wStatus.textContent=n===1?'Tøm skiva og trykk Bekreft tom skive.':'Ta ut KUN pil 2. La pil 1 stå. Bekreft når du er klar.';
  if(t.phase==='arming')wStatus.textContent=n===1?'Gjør klar kameraet. Ikke kast ennå.':'La pil 1 stå! Gjør klar kameraet for pil 2. Ikke kast ennå.';
  if(t.phase==='throw')wStatus.textContent=n===1?'Kast første pil nå. La den stå i skiva.':'Kast pil 2 nå. La pil 1 stå i skiva.';
  if(review)wStatus.textContent=n===1?'Trykk på spissen til pil 1 i det store bildet. Godkjenn og la pilen stå.':'Trykk på spissen til pil 2 i zoomutsnittet. Lagre, eller prøv kun pil 2 på nytt.';
}
button.addEventListener('click',()=>{
  const physical=track(),width=video.videoWidth,height=video.videoHeight;
  if(!physical||!width||!height||!deviceId()||video.readyState<2){help.textContent='Start kameraet først.';return;}
  wizardStop();
  trial={config:null,physical,width,height,device:deviceId(),bull:null,draft:Z.hitOffsetOf({}),samples:[],phase:'bull',raw:null,corrected:null,session:null,timer:null,raf:0};
  wCanvas.height=Math.round(wCanvas.width*video.videoHeight/video.videoWidth);
  wBody.showModal();button.disabled=true;wizardPrompt();wizardRender();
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
  }catch(error){t.session?.stop();t.session=null;t.phase='retry';wizardPrompt();wStatus.textContent='Kunne ikke starte ZoomCam. Bekreft skiva for å prøve igjen: '+error.message;}
}
wArm.addEventListener('click',()=>{if(trial&&['empty','retry'].includes(trial.phase))armWizard()});
wCanvas.addEventListener('click',event=>{
  const t=trial;if(!t)return;
  const rect=wCanvas.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  if(t.phase==='bull'||t.phase==='d20'){
    const pt={x:(event.clientX-rect.left)/rect.width*t.width,y:(event.clientY-rect.top)/rect.height*t.height};
    if(!Number.isFinite(pt.x)||!Number.isFinite(pt.y)||pt.x<0||pt.y<0||pt.x>t.width||pt.y>t.height)return;
    if(t.phase==='bull'){t.bull=pt;t.phase='d20';wizardPrompt();return;}
    const settings=Z.calibration(video,t.bull,pt,t.device);
    if(!settings){wStatus.textContent='Ugyldig D20. Marker midt i den øverste dobbelringen på nytt.';return;}
    t.config={...settings,...framing,speed:'fast',sensitivity:sensitivitySelect.value};
    t.phase='empty';wizardPrompt();return;
  }
  if(t.phase!=='review'||!t.raw)return;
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
  if(t.phase==='d20'){t.bull=null;t.phase='bull';wizardPrompt();return;}
  // Keep the approved first sample and draft correction when retrying dart 2.
  // Wait for explicit confirmation after removal before capturing a new baseline.
  clearTimeout(t.timer);t.session?.stop();t.session=null;
  t.raw=null;t.corrected=null;t.crop=null;t.phase='retry';wizardPrompt();
});
wSave.addEventListener('click',()=>{
  const t=trial;if(!t||t.samples.length!==1)return;
  const sample=sampleOffset(t);if(!sample)return;
  if(!t.config||track()!==t.physical||deviceId()!==t.device||video.videoWidth!==t.width||video.videoHeight!==t.height){wStatus.textContent='Kamera eller kalibrering er endret. Start testen på nytt.';return;}
  const samples=[...t.samples,sample];
  const offset={hitOffsetX:average(samples.map(s=>s.dx)),hitOffsetY:average(samples.map(s=>s.dy))};
  if(!Z.saveConfig(localStorage,{...t.config,...offset})){wStatus.textContent='Kunne ikke lagre justering.';return;}
  wizardStop();updateHelp();help.textContent='ZoomCam-kalibreringen er lagret. Valg for bruk i kamp er uendret.';
});
wq('camWizardCancel').addEventListener('click',wizardStop);
wBody.addEventListener('cancel',event=>{event.preventDefault();wizardStop()});
for(const el of [clear,camera,sensitivitySelect,document.getElementById('closeCameraTest'),document.getElementById('cameraTestBackdrop'),document.getElementById('restartCameraTest')]){
  el?.addEventListener(el===camera||el===sensitivitySelect?'change':'click',wizardStop);
}
window.addEventListener('pagehide',wizardStop);

/* Local practice uses the same outgoing composite and tracking as a match. */
const testButton=tools.querySelector('#camZoomTest');
const practice=document.createElement('dialog');
practice.setAttribute('aria-labelledby','camZoomPracticeTitle');
practice.style.cssText='width:min(900px,94vw);max-height:90dvh;overflow:auto;box-sizing:border-box;background:#101b24;color:#eefaff;border:1px solid #28747b;border-radius:16px;padding:20px;box-shadow:0 0 0 100vmax rgba(0,0,0,.65)';
practice.innerHTML='<h2 id="camZoomPracticeTitle" style="margin:0 0 10px;color:#00eaf4">Test ZoomCam</h2><p>Dette er samme kamerabilde som sendes i kamp. Testen er lokal og ingen andre ser bildet.</p><video id="camZoomPracticeVideo" autoplay muted playsinline style="display:block;width:100%;aspect-ratio:16/9;background:#030708;border-radius:10px;object-fit:contain"></video><p id="camZoomPracticeStatus" role="status" aria-live="polite"></p><div class="cam-zoom-row"><button type="button" class="primary" id="camZoomPracticeNext">Avslutt runde</button><button type="button" class="outline" id="camZoomPracticeClose">Lukk</button></div>';
tools.appendChild(practice);
const practiceVideo=practice.querySelector('video'),practiceStatus=practice.querySelector('#camZoomPracticeStatus'),practiceNext=practice.querySelector('#camZoomPracticeNext');
let practiceState=null;
function stopPractice(){
  const p=practiceState;practiceState=null;
  if(p){clearTimeout(p.timer);p.physical.removeEventListener('ended',stopPractice);p.session?.stop();}
  practiceVideo.pause();practiceVideo.srcObject=null;
  if(practice.open)practice.close();
  testButton.disabled=false;
}
function startPracticeRound(p){
  if(practiceState!==p)return;
  clearTimeout(p.timer);
  p.phase='arming';practiceNext.disabled=true;practiceNext.textContent='Avslutt runde';
  practiceStatus.textContent='Gjør klar kameraet. Vent før du kaster.';
  p.session.resetToT20();
  p.timer=setTimeout(()=>{if(practiceState!==p)return;p.phase='throw';practiceNext.disabled=false;practiceStatus.textContent='Kast opptil tre piler. Trykk Avslutt runde før du henter pilene.';},2200);
}
testButton.addEventListener('click',()=>{
  const config=Z.loadConfig(localStorage),physical=track();
  if(!config||!physical||video.readyState<2||!Z.compatible(config,physical,video.videoWidth,video.videoHeight)){
    help.textContent='Start kameraet og fullfør ZoomCam-kalibreringen før du tester.';return;
  }
  stopPractice();wizardStop();
  const p={physical,session:null,timer:null,phase:'clear'};
  practiceState=p;
  try{
    p.session=Z.create(new MediaStream([physical]),config);
    p.session.pauseTracking();
    physical.addEventListener('ended',stopPractice,{once:true});
    practiceVideo.srcObject=p.session.stream;
    practiceNext.disabled=false;practiceNext.textContent='Bekreft tom skive';
    practiceStatus.textContent='Tøm skiva og bekreft før du kaster.';
    practice.showModal();testButton.disabled=true;
    practiceVideo.play().catch(error=>{if(practiceState===p){stopPractice();help.textContent='Kunne ikke vise ZoomCam: '+error.message;}});
  }catch(error){stopPractice();help.textContent='Kunne ikke starte ZoomCam: '+error.message;}
});
practiceNext.addEventListener('click',()=>{
  const p=practiceState;if(!p)return;
  if(p.phase==='clear'){startPracticeRound(p);return;}
  if(p.phase!=='throw')return;
  p.session.pauseTracking();p.phase='clear';
  practiceNext.textContent='Neste runde – skiva er tom';
  practiceStatus.textContent='Ta ut pilene. Bekreft når skiva er tom for å nullstille til T20 og starte neste runde.';
});
practice.querySelector('#camZoomPracticeClose').addEventListener('click',stopPractice);
practice.addEventListener('cancel',event=>{event.preventDefault();stopPractice()});
practice.addEventListener('close',()=>{if(practiceState&&!practice.open)stopPractice()});
for(const el of [button,clear,camera,sensitivitySelect,document.getElementById('closeCameraTest'),document.getElementById('cameraTestBackdrop'),document.getElementById('restartCameraTest')]){
  el?.addEventListener(el===camera||el===sensitivitySelect?'change':'click',stopPractice);
}
window.addEventListener('pagehide',stopPractice);

loadFraming();updateHelp();
})();
