/* Zoom-cam: an actual composed MediaStreamTrack for normal DartArena WebRTC.
   Calibration survives page navigation; a live video track never does. */
(function(root){
'use strict';
const CONFIG_KEY='dartarena-zoomcam-calibration-v1';
const MODE_KEY='dartarena-zoomcam-mode';
const ZOOM_VALUE='__dartarena_zoomcam__';
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
function framingOf(data={}){
  data=data||{};
  const zoom=Number(data.zoom),panX=Number(data.panX),panY=Number(data.panY);
  return{
    zoom:Number.isFinite(zoom)?clamp(zoom,1,3):1,
    panX:Number.isFinite(panX)?clamp(panX,-1,1):0,
    panY:Number.isFinite(panY)?clamp(panY,-1,1):0
  };
}
// Framing is a crop of the physical image. Board calibration and hit detection
// continue using raw camera coordinates, so changing framing cannot alter scoring.
function framingCrop(width,height,settings={}){
  if(!(width>0&&height>0))return null;
  const {zoom,panX,panY}=framingOf(settings);
  const cropW=width/zoom,cropH=height/zoom;
  return{
    x:(width-cropW)*(panX+1)/2,y:(height-cropH)*(panY+1)/2,
    width:cropW,height:cropH
  };
}
// Exact mapping of clicks on the fitted/framed Cam-test canvas back to
// unmodified video coordinates (used for Bull / D20 calibration).
function framedPointer(video,preview,event,settings={}){
  const w=video?.videoWidth,h=video?.videoHeight;
  const box=preview?.getBoundingClientRect?.(),crop=framingCrop(w,h,settings);
  if(!box?.width||!box?.height||!crop)return null;
  const fit=Math.min(box.width/crop.width,box.height/crop.height);
  const dx=(box.width-crop.width*fit)/2,dy=(box.height-crop.height*fit)/2;
  const x=(event.clientX-box.left-dx)/fit,y=(event.clientY-box.top-dy)/fit;
  if(x<0||y<0||x>crop.width||y>crop.height)return null;
  return {x:crop.x+x,y:crop.y+y};
}
function hitOffsetOf(settings={}){
  return {
    hitOffsetX:clamp(Number(settings?.hitOffsetX)||0,-1,1),
    hitOffsetY:clamp(Number(settings?.hitOffsetY)||0,-1,1)
  };
}
function offsetHit(point,boardRadius,settings={}){
  if(!point)return null;
  const {hitOffsetX,hitOffsetY}=hitOffsetOf(settings);
  return {x:point.x+boardRadius*hitOffsetX,y:point.y+boardRadius*hitOffsetY};
}
function insetRect(width,height){
  const w=Math.round(width*.33),h=Math.round(w*3/4),pad=Math.round(width*.016);
  return {x:width-w-pad,y:pad,width:w,height:h};
}
function saveConfig(storage,data){
  if(!data||typeof data.deviceId!=='string'||!data.deviceId)return false;
  if(![data.cx,data.cy,data.radius,data.rotation,data.aspect].every(Number.isFinite))return false;
  if(data.cx<0||data.cx>1||data.cy<0||data.cy>1||data.radius<.03||data.radius>.65||data.aspect<.5||data.aspect>3)return false;
  storage.setItem(CONFIG_KEY,JSON.stringify({...data,...framingOf(data),...hitOffsetOf(data),
    speed:'fast',
    sensitivity:['low','normal','high'].includes(data.sensitivity)?data.sensitivity:'normal',
    version:1}));
  return true;
}
function loadConfig(storage){
  try{
    const data=JSON.parse(storage.getItem(CONFIG_KEY)||'null');
    if(!data||data.version!==1||typeof data.deviceId!=='string'||!data.deviceId)return null;
    if(![data.cx,data.cy,data.radius,data.rotation,data.aspect].every(Number.isFinite)
      ||data.cx<0||data.cx>1||data.cy<0||data.cy>1||data.radius<.03||data.radius>.65||data.aspect<.5||data.aspect>3)return null;
    return {...data,...framingOf(data),...hitOffsetOf(data),speed:'fast'};
  }catch{return null}
}
function selected(storage){return storage.getItem(MODE_KEY)==='zoom'}
function setSelected(storage,on){if(on)storage.setItem(MODE_KEY,'zoom');else storage.removeItem(MODE_KEY)}
function compatible(data,track,width,height){
  if(!data||!track)return false;
  const id=track.getSettings?.()?.deviceId||'';
  const aspect=width/height;
  return !!id&&id===data.deviceId&&Math.abs(aspect-data.aspect)/data.aspect<.085;
}
function pointer(video,event){
  const rect=video.getBoundingClientRect(),w=video.videoWidth,h=video.videoHeight;
  if(!w||!h||!rect.width||!rect.height)return null;
  const fit=typeof getComputedStyle==='function'?getComputedStyle(video).objectFit:'contain';
  const scale=fit==='cover'?Math.max(rect.width/w,rect.height/h):Math.min(rect.width/w,rect.height/h);
  const left=(rect.width-w*scale)/2,top=(rect.height-h*scale)/2;
  const x=(event.clientX-rect.left-left)/scale,y=(event.clientY-rect.top-top)/scale;
  return x>=0&&x<=w&&y>=0&&y<=h?{x,y}:null;
}
function calibration(video,bull,d20,deviceId){
  const w=video.videoWidth,h=video.videoHeight;
  if(!w||!h||!bull||!d20||!deviceId)return null;
  const dist=Math.hypot(d20.x-bull.x,d20.y-bull.y);
  if(dist<Math.min(w,h)*.075)return null;
  return {deviceId,cx:bull.x/w,cy:bull.y/h,radius:dist/(.976*w),
    rotation:Math.atan2(d20.x-bull.x,bull.y-d20.y),aspect:w/h};
}
function create(raw,config,{fps=25,video=null,
  canvas=null,tracker=root.DartArenaAutoZoom,picture=null,onStableHit=null,recoverSource=true}={}){
  let sourceTrack=raw?.getVideoTracks?.()[0];
  const originalSource=sourceTrack;
  if(!sourceTrack||sourceTrack.readyState!=='live'||!tracker)throw Error('Zoom-cam krever et aktivt kamera.');
  if(!canvas&&typeof document!=='undefined')canvas=document.createElement('canvas');
  if(!canvas?.captureStream)throw Error('Zoom-cam krever canvas captureStream.');
  if(!video&&typeof document!=='undefined')video=document.createElement('video');
  if(!video)throw Error('Zoom-cam mangler videospiller.');
  let dims=sourceTrack.getSettings?.()||{};
  if(dims.width&&dims.height&&!compatible(config,sourceTrack,dims.width,dims.height))throw Error('Kalibreringen passer ikke dette kameraet eller videoformatet.');
  video.autoplay=true;video.muted=true;video.playsInline=true;video.srcObject=new MediaStream([sourceTrack]);
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('Kan ikke tegne Zoom-cam.');
  // Presentation filter only. Change detection always reads the untouched source video.
  const P=root.DartArenaCameraPicture;
  const deviceId=sourceTrack.getSettings?.()?.deviceId||config?.deviceId||'';
  const visualFilter=picture!==false&&P?P.cssFilter(picture||P.load(root.localStorage,deviceId)):'none';
  const setDrawFilter=value=>{if('filter' in ctx)ctx.filter=value};
  let out=null,loop=0,stopped=false,prev=null,ref=null,still=0,target=null,current=null,lastRawHit=null;
  const renderInterval=1000/Math.max(1,Math.min(60,Number(fps)||25));
  let nextDrawAt=null,forceDraw=true,recoveryTimer=null,recovering=false,recoveryAttempts=0,sourceFault=false;
  const MAX_RECOVERY=5;
  let trackingPaused=false,lastFrameAt=0,watchdog=null,backgroundTimer=null;
  const hidden=()=>typeof document!=='undefined'&&document.visibilityState==='hidden';
  function cancelDraw(){
    if(loop)cancelAnimationFrame(loop);loop=0;
    if(backgroundTimer!==null)clearTimeout(backgroundTimer);backgroundTimer=null;
  }
  function scheduleDraw(){
    if(stopped)return;
    if(hidden())backgroundTimer=setTimeout(()=>{backgroundTimer=null;tick(performance.now())},250);
    else loop=requestAnimationFrame(now=>{loop=0;tick(now)});
  }
  function visibilityChanged(){
    if(stopped)return;
    nextDrawAt=null;forceDraw=true;
    cancelDraw();
    scheduleDraw();
  }
  const speed=tracker.speedPreset('fast');
  const gate=tracker.createChangeGate({stableFrames:speed.stableFrames,motionWindowMs:4000,cooldownMs:speed.cooldownMs});
  const sampled=document.createElement('canvas'),sampleCtx=sampled.getContext('2d',{willReadFrequently:true});
  let lastAnalysis=0,resetResumeAt=0,lastRenderErrorAt=-Infinity;
  function reportSource(event,detail={}){
    try{root.dispatchEvent?.(new CustomEvent('dartarena:zoomcam-source',{detail:{event,...detail}}))}catch{}
  }
  function sourceMessage(message){
    try{
      setDrawFilter('none');ctx.fillStyle='#071012';ctx.fillRect(0,0,canvas.width,canvas.height);
      if(typeof ctx.fillText==='function'){ctx.fillStyle='#fff';ctx.font='24px sans-serif';ctx.textAlign='center';ctx.fillText(message,canvas.width/2,canvas.height/2)}
      out?.requestFrame?.();
    }catch{}
  }
  function showSourceFault(){
    if(sourceFault)return;
    sourceFault=true;prev=null;ref=null;still=0;gate.reset();
    sourceMessage(recoverSource?'Camera reconnecting… / Kobler til kamera…':'Camera unavailable / Kamera utilgjengelig');reportSource('source_ended');
  }
  function queueRecovery(delay=0){
    if(stopped||out?.readyState==='ended'||sourceTrack.readyState!=='ended')return;
    showSourceFault();
    if(!recoverSource||sourceTrack.enabled===false||!deviceId||!root.navigator?.mediaDevices?.getUserMedia||recovering||recoveryTimer!==null||recoveryAttempts>=MAX_RECOVERY)return;
    recoveryTimer=setTimeout(()=>{recoveryTimer=null;void restoreSource()},delay);
  }
  async function restoreSource(){
    if(stopped||out?.readyState==='ended'||sourceTrack.readyState!=='ended'||sourceTrack.enabled===false||recovering)return;
    recovering=true;recoveryAttempts++;reportSource('recovery_attempt',{attempt:recoveryAttempts});
    let replacement=null,acquired=null;
    try{
      acquired=await root.navigator.mediaDevices.getUserMedia({audio:false,video:{deviceId:{exact:deviceId},width:{ideal:dims.width||1280},height:{ideal:dims.height||720},frameRate:{ideal:dims.frameRate||30,max:30}}});
      replacement=acquired.getVideoTracks()[0];
      for(const track of acquired.getTracks?.()||[])if(track!==replacement)track.stop();
      if(stopped||out?.readyState==='ended'||sourceTrack.enabled===false){replacement?.stop();return}
      const settings=replacement?.getSettings?.()||{};
      if(!replacement||replacement.readyState!=='live'||!compatible(config,replacement,settings.width||dims.width||1280,settings.height||dims.height||720))throw Error('Recovered camera does not match calibration');
      const previous=sourceTrack;
      // Keep the same outgoing canvas track and microphone. Only the input changes.
      video.srcObject=new MediaStream([replacement]);
      previous.removeEventListener?.('ended',sourceEnded);
      sourceTrack=replacement;dims=settings;sourceTrack.addEventListener?.('ended',sourceEnded);
      prev=null;ref=null;still=0;gate.reset();target=null;current=null;lastRawHit=null;lastAnalysis=0;
      resetResumeAt=performance.now()+1800;nextDrawAt=null;forceDraw=true;sourceFault=false;recoveryAttempts=0;
      video.play().catch(()=>{});reportSource('source_recovered');
    }catch(error){
      if(replacement&&replacement!==sourceTrack)replacement.stop();
      if(!stopped){reportSource('recovery_failed',{attempt:recoveryAttempts,name:error?.name||'Error'});if(recoveryAttempts>=MAX_RECOVERY){sourceMessage('Restart camera / Start kamera på nytt');reportSource('recovery_exhausted')}}
    }finally{
      recovering=false;if(!stopped&&sourceTrack.readyState==='ended')queueRecovery(Math.min(10000,1500*recoveryAttempts));
    }
  }
  function sourceEnded(){queueRecovery()}
  function cancelRecovery(){if(recoveryTimer!==null)clearTimeout(recoveryTimer);recoveryTimer=null;sourceTrack.removeEventListener?.('ended',sourceEnded)}
  function setFraming(next){
    if(stopped)return false;
    Object.assign(config,framingOf(next));forceDraw=true;
    return true;
  }
  function setHitOffset(next){
    if(stopped)return false;
    const values=hitOffsetOf(next);
    config.hitOffsetX=values.hitOffsetX;
    config.hitOffsetY=values.hitOffsetY;forceDraw=true;
    // Reposition the existing detected hit in the live preview without restarting
    // video/canvas or re-running motion detection. Keep T20 reset uncorrected.
    if(lastRawHit){
      const width=video.videoWidth||dims.width||1280;
      target=offsetHit(lastRawHit,config.radius*width,values);
      current={...target};
    }
    return true;
  }
  function pauseTracking(){
    if(stopped)return false;
    trackingPaused=true;
    prev=null;ref=null;still=0;gate.reset();
    return true;
  }
  // Used on a confirmed transition to this player's turn. The output
  // canvas continues drawing even when tracking is disabled between turns.
  function resetToT20(){
    if(stopped)return false;
    trackingPaused=false;
    lastRawHit=null;
    // Go straight back to the 20-bed after a recorded visit. Do not treat
    // dart removal as a new hit while the player clears the board.
    const sw=video.videoWidth||dims.width||1280;
    const sh=video.videoHeight||dims.height||720;
    const p=tracker.targetPoint(config.cx*sw,config.cy*sh,config.radius*sw,'T20',config.rotation);
    if(!p)return false;
    target={...p};current={...p};forceDraw=true;
    prev=null;ref=null;still=0;gate.reset();
    resetResumeAt=(typeof performance!=='undefined'?performance.now():0)+1800;
    return true;
  }
  // Cam-test only: show how a correction shifts a reference T20 crop,
  // before the user has thrown a dart. Never invoked automatically in games.
  function showCalibrationSample(){
    if(stopped)return false;
    const sw=video.videoWidth||dims.width||1280;
    const sh=video.videoHeight||dims.height||720;
    if(!lastRawHit)lastRawHit=tracker.targetPoint(config.cx*sw,config.cy*sh,config.radius*sw,'T20',config.rotation);
    return setHitOffset(config);
  }
  function tick(now){
    if(stopped)return;
    lastFrameAt=typeof performance!=='undefined'?performance.now():now;
    try{
    if(out?.readyState==='ended'){stop();return}
    if(sourceTrack.readyState==='ended'){queueRecovery();return}
    // Limit full-resolution composition to the output cadence, not display Hz.
    // Preserve immediate redraws for explicit framing/reset controls.
    if(!hidden()&&!forceDraw&&nextDrawAt!==null&&now>=nextDrawAt-renderInterval&&now<nextDrawAt)return;
    forceDraw=false;
    nextDrawAt=nextDrawAt===null||now<nextDrawAt-renderInterval||now-nextDrawAt>=renderInterval?now+renderInterval:nextDrawAt+renderInterval;
    // Some browsers report dimensions before the first drawable video frame.
    // A transient drawImage/getImageData failure must never kill the live track.
    if(video.videoWidth&&video.videoHeight&&(typeof video.readyState!=='number'||video.readyState>=2)){
      const w=canvas.width||1280,h=canvas.height||720;
      const sw=video.videoWidth,sh=video.videoHeight;
      const framed=framingCrop(sw,sh,config);
      ctx.fillStyle='#030708';ctx.fillRect(0,0,w,h);
      setDrawFilter(visualFilter);
      // User-framed main image. The overlay and hit tracking still use raw pixels.
      const fit=Math.min(w/framed.width,h/framed.height);
      const dx=(w-framed.width*fit)/2,dy=(h-framed.height*fit)/2;
      ctx.drawImage(video,framed.x,framed.y,framed.width,framed.height,
        dx,dy,framed.width*fit,framed.height*fit);
      setDrawFilter('none');
      const board={x:config.cx*sw,y:config.cy*sh,radius:config.radius*sw};
      if(!target){const p=tracker.targetPoint(board.x,board.y,board.radius,'T20',config.rotation);target=p;current={...p}}
      if(!trackingPaused&&now-lastAnalysis>=speed.intervalMs){
        lastAnalysis=now;
        const sampleHeight=Math.max(1,Math.round(480*sh/sw));
        if(sampled.width!==480||sampled.height!==sampleHeight){sampled.width=480;sampled.height=sampleHeight;prev=null;ref=null;still=0;gate.reset()}
        sampleCtx.drawImage(video,0,0,sampled.width,sampled.height);
        const frame=sampleCtx.getImageData(0,0,sampled.width,sampled.height).data;
        const small={x:config.cx*sampled.width,y:config.cy*sampled.height,radius:config.radius*sampled.width};
        const opts={...tracker.sensitivityPreset(config.sensitivity),searchRadius:1.65};
        const motion=prev?tracker.motionRatio(prev,frame,sampled.width,sampled.height,small,{searchRadius:1.65}):0;
        const moved=prev&&motion<=.008?tracker.findChange(prev,frame,sampled.width,sampled.height,small,{...opts,maxRatio:.045}):null;
        prev=frame;
        if(now<resetResumeAt){
          // Refresh the baseline as darts are collected; no zoom jumps.
          ref=frame;still=0;gate.reset();
        }else{
          if(motion>.008)still=0;else still++;
          if(!ref)ref=frame;
        }
        const movement=motion>.008||!!moved;
        const shouldScan=still>=speed.quietFrames&&!movement&&(typeof gate.canObserve!=='function'||gate.canObserve(now));
        const hit=now<resetResumeAt?null:gate.observe(shouldScan?tracker.findChange(ref,frame,sampled.width,sampled.height,small,opts):null,
          {movement,now,radius:small.radius});
        if(hit){
          // A camera-specific presentation correction compensates for shaft/flight
          // centroids landing above the actual tip. It never changes hit detection,
          // calibration, scoring or the raw coordinates provided to observers.
          const rawHit={x:hit.x*sw/sampled.width,y:hit.y*sh/sampled.height};
          lastRawHit=rawHit;
          target=offsetHit(rawHit,board.radius,config);
          ref=frame;still=0;
          // Optional observer for experimental capture; normal Zoom-cam is unchanged.
          if(typeof onStableHit==='function'){
            try{onStableHit({x:rawHit.x,y:rawHit.y,width:sw,height:sh},video)}
            catch(error){console.warn('Zoom-cam capture observer error',error)}
          }
        }
      }
      current.x+=(target.x-current.x)*speed.ease;current.y+=(target.y-current.y)*speed.ease;
      const inset=insetRect(w,h);
      const {x:ix,y:iy,width:insetW,height:insetH}=inset;
      const crop=tracker.zoomCrop(sw,sh,current.x,current.y,board.radius,4/3);
      ctx.fillStyle='#071b20';ctx.fillRect(ix-3,iy-3,insetW+6,insetH+6);
      setDrawFilter(visualFilter);
      try{
        ctx.drawImage(video,crop.x,crop.y,crop.width,crop.height,ix,iy,insetW,insetH);
      }catch(error){
        // Do not leave an old, frozen inset from an earlier frame on screen.
        ctx.fillStyle='#071b20';ctx.fillRect(ix,iy,insetW,insetH);
        throw error;
      }
      setDrawFilter('none');
      ctx.strokeStyle='#00eaf4';ctx.lineWidth=Math.max(2,w/450);ctx.strokeRect(ix-2,iy-2,insetW+4,insetH+4);
      if(hidden())out?.requestFrame?.();
    }
    }catch(error){
      setDrawFilter('none');
      if(now-lastRenderErrorAt>5000){
        console.warn('Zoom-cam frame unavailable, retrying',error);
        lastRenderErrorAt=now;
      }
    }finally{
      if(!stopped)scheduleDraw();
    }
  }
  let capture;
  try{
    canvas.width=1280;canvas.height=720;
    capture=canvas.captureStream(fps);
    out=capture.getVideoTracks()[0];
    if(!out)throw Error('Ingen Zoom-cam videotrack');
    video.play().catch(()=>{});
    sourceTrack.addEventListener?.('ended',sourceEnded);
    document.addEventListener?.('visibilitychange',visibilityChanged);
    scheduleDraw();
    // A visible tab should never be left with a stalled animation callback.
    // Re-arm only this canvas compositor: do not replace WebRTC tracks.
    watchdog=setInterval(()=>{
      if(stopped)return;
      if(out?.readyState==='ended'){stop();return}
      if(sourceTrack.readyState==='ended')queueRecovery();
      if(typeof document==='undefined'||document.visibilityState==='hidden')return;
      const now=typeof performance!=='undefined'?performance.now():0;
      if(lastFrameAt&&now-lastFrameAt<3500)return;
      cancelDraw();
      lastFrameAt=now;
      scheduleDraw();
    },1500);
  }catch(error){cancelDraw();cancelRecovery();document.removeEventListener?.('visibilitychange',visibilityChanged);if(watchdog)clearInterval(watchdog);out?.stop();video.srcObject=null;throw error}
  function stop(){
    if(stopped)return;stopped=true;
    if(watchdog)clearInterval(watchdog);
    cancelDraw();cancelRecovery();
    document.removeEventListener?.('visibilitychange',visibilityChanged);
    out?.stop();video.pause();video.srcObject=null;
    // The caller owns its original track; the compositor owns replacement tracks.
    if(sourceTrack!==originalSource)sourceTrack.stop();
  }
  return{
    track:out,get sourceTrack(){return sourceTrack},stream:new MediaStream([out,...raw.getAudioTracks()]),
    resetToT20,pauseTracking,setHitOffset,setFraming,showCalibrationSample,stop
  };
}
root.DartArenaZoomCam={CONFIG_KEY,MODE_KEY,ZOOM_VALUE,saveConfig,loadConfig,hitOffsetOf,offsetHit,
  selected,setSelected,compatible,pointer,framingOf,framingCrop,framedPointer,insetRect,calibration,create};
if(typeof module==='object'&&module.exports)module.exports=root.DartArenaZoomCam;
})(typeof window!=='undefined'?window:globalThis);
