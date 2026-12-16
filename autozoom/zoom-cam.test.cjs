'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const Z=require('./zoom-cam.js');
const T=require('./tracker.js');
const sample={deviceId:'webcam-1',cx:.5,cy:.5,radius:.195,rotation:0,aspect:16/9};
function storage(){
  const state=new Map();
  return {getItem:k=>state.get(k)||null,setItem:(k,v)=>state.set(k,String(v)),removeItem:k=>state.delete(k)};
}
test('Cam-test calibration stores only device geometry across navigation',()=>{
  const store=storage();
  assert.ok(Z.saveConfig(store,sample));
  const saved=Z.loadConfig(store);
  assert.deepEqual({...saved},{...sample,zoom:1,panX:0,panY:0,hitOffsetX:0,hitOffsetY:0,speed:'fast',sensitivity:'normal',version:1});
  assert.equal(Object.keys(saved).includes('track'),false);
  assert.equal(Z.loadConfig(storage()),null);
  assert.equal(Z.saveConfig(store,{...sample,cx:4}),false);
  assert.ok(Z.saveConfig(store,{...sample,speed:'fast',sensitivity:'low'}));
  assert.equal(Z.loadConfig(store).speed,'fast');
  assert.equal(Z.loadConfig(store).sensitivity,'low');
});
test('device and aspect ratio are checked before using calibration',()=>{
  const track={getSettings:()=>({deviceId:'webcam-1'})};
  assert.equal(Z.compatible(Z.loadConfig((()=>{const v=storage();Z.saveConfig(v,sample);return v})()),track,1280,720),true);
  assert.equal(Z.compatible(sample,{getSettings:()=>({deviceId:'different'})},1280,720),false);
  assert.equal(Z.compatible(sample,track,640,480),false);
});
test('selected Zoom-cam is a separate video mode, not a fake physical device ID',()=>{
  const s=storage();
  assert.equal(Z.selected(s),false);
  Z.setSelected(s,true);assert.equal(Z.selected(s),true);
  assert.equal(Z.ZOOM_VALUE,'__dartarena_zoomcam__');
  Z.setSelected(s,false);assert.equal(Z.selected(s),false);
});
test('calibrate from Bull and D20 with no extra camera tracks',()=>{
  const video={videoWidth:1280,videoHeight:720};
  const c=Z.calibration(video,{x:640,y:360},{x:640,y:130},'webcam-1');
  assert.ok(c&&c.radius>.15&&c.radius<.25);
  assert.equal(c.cx,.5);assert.equal(c.cy,.5);assert.ok(Math.abs(c.rotation)<.0001);
  assert.equal(Z.calibration(video,{x:640,y:360},{x:641,y:359},'webcam-1'),null);
});
test('calibration positions are mapped to the underlying image, including letterbox',()=>{
  const video={videoWidth:1280,videoHeight:720,
    getBoundingClientRect:()=>({left:100,top:100,width:600,height:450})};
  const p=Z.pointer(video,{clientX:400,clientY:325});
  assert.ok(p);assert.ok(Math.abs(p.x-640)<1);assert.ok(Math.abs(p.y-360)<1);
});
test('composer makes one output video track and preserves the original audio track',()=>{
  const source={kind:'video',readyState:'live',enabled:true,
    getSettings:()=>({deviceId:'webcam-1',width:1280,height:720}),stopped:false,
    stop(){this.stopped=true}};
  const microphone={kind:'audio',readyState:'live'};
  class FakeStream{
    constructor(tracks){this.tracks=tracks}
    getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}
    getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}
  }
  const outgoing={kind:'video',readyState:'live',stopped:false,stop(){this.stopped=true}};
  let draws=0;
  function ctx(){return{fillRect(){},drawImage(){draws++},strokeRect(){},
    getImageData(){return{data:new Uint8ClampedArray(480*270*4)}}}}
  const renderCanvas={width:0,height:0,getContext:ctx,captureStream:()=>new FakeStream([outgoing])};
  const video={videoWidth:1280,videoHeight:720,play:async()=>{},pause(){},srcObject:null};
  const frames=[];
  const oldMedia=global.MediaStream,oldRAF=global.requestAnimationFrame,oldCancel=global.cancelAnimationFrame;
  const oldDoc=global.document;
  try{
    global.MediaStream=FakeStream;
    global.requestAnimationFrame=fn=>{frames.push(fn);return frames.length};
    global.cancelAnimationFrame=()=>{};
    global.document={createElement:()=>({width:0,height:0,getContext:ctx})};
    const raw=new FakeStream([source,microphone]);
    const composite=Z.create(raw,sample,{video,canvas:renderCanvas,tracker:T});
    assert.equal(composite.track,outgoing);
    assert.equal(composite.stream.getVideoTracks().length,1);
    assert.equal(composite.stream.getAudioTracks()[0],microphone);
    assert.equal(composite.sourceTrack,source);
    assert.ok(frames.length>0);
    frames.shift()(250);
    assert.ok(draws>=2,'Full board and magnified inset drawn onto the same canvas');
    composite.stop();
    assert.equal(outgoing.stopped,true);
    assert.equal(source.stopped,false,'Caller still owns the physical camera track');
  }finally{
    global.MediaStream=oldMedia;global.requestAnimationFrame=oldRAF;
    global.cancelAnimationFrame=oldCancel;global.document=oldDoc;
  }
});
test('Zoom-cam has fallback when captureStream is unsupported',()=>{
  const source={kind:'video',readyState:'live',getSettings:()=>({deviceId:'webcam-1',width:1280,height:720})};
  assert.throws(()=>Z.create({getVideoTracks:()=>[source]},sample,{canvas:{}}),/captureStream/);
});
test('main lobby Cam-test includes calibration code and the physical camera selector',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(html,/autozoom\/camera-calibration\.js\?v=20261216-zoomrecover1/);
  assert.match(html,/autozoom\/zoom-cam\.js\?v=20261216-zoomrecover1/);
  assert.match(html,/id="cameraTestCameraSelect"/);
});
test('waiting room includes calibrated Zoom-cam selection and real sender.replaceTrack',()=>{
  const html=fs.readFileSync(path.join(root,'room.html'),'utf8');
  const js=fs.readFileSync(path.join(root,'room-device-selector.js'),'utf8');
  assert.match(html,/autozoom\/zoom-cam\.js\?v=20261216-zoomrecover1/);
  assert.match(js,/ZOOM_VALUE/);
  assert.match(js,/option\.textContent='Zoom-cam \(kalibrert\)'/);
  assert.match(js,/sender\.replaceTrack\(next\.track\)/);
  assert.doesNotMatch(js,/db\.rpc\('is_owner'\)/);
  assert.doesNotMatch(js,/db\.rpc\('is_admin'\)/);
});
test('X01 match reloads physical input and composes actual outbound video',()=>{
  const html=fs.readFileSync(path.join(root,'match.html'),'utf8');
  const js=fs.readFileSync(path.join(root,'match.js'),'utf8');
  assert.match(html,/autozoom\/zoom-cam\.js\?v=20261216-zoomrecover1/);
  assert.match(js,/Z\.create\(raw,config\)/);
  assert.match(js,/stream=zoomCamSession\.stream/);
  assert.match(js,/deviceId:\{exact:config\.deviceId\}/);
  assert.doesNotMatch(js,/db\.rpc\('is_owner'\)/);
  assert.doesNotMatch(js,/db\.rpc\('is_admin'\)/);
  assert.doesNotMatch(html,/autozoom\/match-share\.js/);
  assert.doesNotMatch(html,/autozoom\/match-beta\.js/);
});
test('every player can see and activate Zoom-cam without administrative RPC checks',()=>{
  const room=fs.readFileSync(path.join(root,'room-device-selector.js'),'utf8');
  const match=fs.readFileSync(path.join(root,'match.js'),'utf8');
  assert.match(room,/select===cameraSelect&&Z/);
  assert.match(room,/if\(!Z\|\|zoomSession\)return/);
  assert.match(room,/Z\.selected\(localStorage\)/);
  assert.doesNotMatch(room,/zoomAllowed|is_owner|is_admin/);
  assert.match(match,/const useZoom=!!\(Z&&config&&Z\.selected\(localStorage\)\)/);
  assert.doesNotMatch(match,/permitted|is_owner|is_admin/);
});

test('Zoom-cam remains opt-in with calibration required; regular camera stays available',()=>{
  const room=fs.readFileSync(path.join(root,'room-device-selector.js'),'utf8');
  const match=fs.readFileSync(path.join(root,'match.js'),'utf8');
  assert.match(room,/if\(config&&devices\.some\(d=>d\.deviceId===config\.deviceId\)\)/);
  assert.match(room,/Z\.compatible\(config,sourceTrack/);
  assert.match(room,/Z\.setSelected\(localStorage,false\)/);
  assert.match(room,/return await|replaceDevice\('video', savedCamera, false\)/);
  assert.match(match,/const useZoom=!!\(Z&&config&&Z\.selected\(localStorage\)\)/);
  assert.match(match,/stream=raw/);
  assert.match(match,/Zoom-cam kunne ikke starte, bruker vanlig kamera/);
});

test('ordinary stream is used if Zoom-cam fails; camera and mic controls still work',()=>{
  const match=fs.readFileSync(path.join(root,'match.js'),'utf8');
  const controls=fs.readFileSync(path.join(root,'match-controls.js'),'utf8');
  assert.match(match,/stream=raw/);
  assert.match(match,/Zoom-cam kunne ikke starte, bruker vanlig kamera/);
  assert.match(controls,/DartArenaX01ZoomSession\.sourceTrack\.enabled=false/);
  assert.match(controls,/DartArenaX01ZoomSession\.sourceTrack\.enabled=true/);
});


test('Zoom-cam resets immediately to T20 after a saved visit and keeps the media track',()=>{
  const source={kind:'video',readyState:'live',getSettings:()=>({deviceId:'webcam-1',width:1280,height:720})};
  const outgoing={kind:'video',readyState:'live',stop(){}};
  class FakeStream{
    constructor(tracks){this.tracks=tracks}
    getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}
    getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}
  }
  const crops=[],frames=[];
  const context=()=>({
    fillRect(){},drawImage(){},strokeRect(){},
    getImageData(){return{data:new Uint8ClampedArray(480*270*4)}}
  });
  const renderCanvas={width:0,height:0,getContext:context,captureStream:()=>new FakeStream([outgoing])};
  const video={videoWidth:1280,videoHeight:720,play:async()=>{},pause(){},srcObject:null};
  const fakeTracker={
    ...T,
    speedPreset:()=>({...T.speedPreset('fast'),intervalMs:1,quietFrames:0,ease:1}),
    findChange:()=>({x:390,y:100}),
    motionRatio:()=>0,
    createChangeGate:()=>({observe:hit=>hit,reset(){}}),
    zoomCrop:(w,h,x,y)=>{
      crops.push({x,y});
      return{x:100,y:50,width:60,height:45};
    }
  };
  const old={media:global.MediaStream,raf:global.requestAnimationFrame,
    cancel:global.cancelAnimationFrame,doc:global.document};
  try{
    global.MediaStream=FakeStream;
    global.requestAnimationFrame=fn=>{frames.push(fn);return frames.length};
    global.cancelAnimationFrame=()=>{};
    global.document={createElement:()=>({width:0,height:0,getContext:context})};
    const session=Z.create(new FakeStream([source]),sample,
      {video,canvas:renderCanvas,tracker:fakeTracker});
    frames.shift()(performance.now()+4000);
    assert.ok(crops.at(-1).x>800,'The detected hit moved the inset from T20');
    assert.equal(session.resetToT20(),true);
    frames.shift()(performance.now()+20);
    assert.ok(Math.abs(crops.at(-1).x-640)<.001,'Inset immediately returns to T20 x');
    assert.ok(crops.at(-1).y<360,'T20 target is above the bull');
    assert.equal(session.track,outgoing,'Reset does not replace or interrupt outbound video');
    session.stop();
    assert.equal(session.resetToT20(),false,'Stopped camera cannot restart a reset');
  }finally{
    global.MediaStream=old.media;global.requestAnimationFrame=old.raf;
    global.cancelAnimationFrame=old.cancel;global.document=old.doc;
  }
});
test('own saved visits pause tracking; opponent turn confirmation triggers reset',()=>{
  const regular=fs.readFileSync(path.join(root,'set-engine.js'),'utf8');
  const checkout=fs.readFileSync(path.join(root,'checkout-engine.js'),'utf8');
  const fallback=fs.readFileSync(path.join(root,'match.js'),'utf8');
  const submit=regular.indexOf("db.rpc('submit_x01_checked'");
  const fail=regular.indexOf('if(error||!data)',submit);
  const validate=regular.indexOf('if(!next?.id||next.id!==matchId)',fail);
  const apply=regular.indexOf('state.applyScoreState(next)',validate);
  assert.ok(submit>=0&&fail>submit&&validate>fail&&apply>validate,'Only a successful validated score response updates match state');
  assert.match(regular,/DartArenaCheckout\.askDarts/);
  assert.doesNotMatch(checkout,/\.rpc\(|pauseTracking|resetToT20/);
  assert.match(fallback,/function syncZoomCamTurn\(previous,next\)/);
  assert.match(fallback,/if\(!mine\)\{zoomCamSession\.pauseTracking\?\.\(\);return\}/);
  assert.match(fallback,/if\(newTurn\|\|newLeg\)zoomCamSession\.resetToT20\?\.\(\)/);
  assert.match(fallback,/m=next;\s*syncZoomCamTurn\(previous,m\)/);
});

test('digital framing crops and pans without changing camera calibration coordinates',()=>{
  assert.deepEqual(Z.framingOf(null),{zoom:1,panX:0,panY:0});
  assert.deepEqual(Z.framingCrop(1280,720,{}),
    {x:0,y:0,width:1280,height:720});
  assert.deepEqual(Z.framingCrop(1280,720,{zoom:2,panX:1,panY:-1}),
    {x:640,y:0,width:640,height:360});
  assert.deepEqual(Z.framingOf({zoom:99,panX:-4,panY:4}),
    {zoom:3,panX:-1,panY:1});
  assert.equal(Z.framingCrop(0,720,{zoom:2}),null);
});
test('Bull/D20 clicks on zoomed and panned preview map to raw video pixels',()=>{
  const video={videoWidth:1280,videoHeight:720};
  const preview={getBoundingClientRect:()=>({left:100,top:50,width:640,height:360})};
  const p=Z.framedPointer(video,preview,{clientX:420,clientY:230},
    {zoom:2,panX:.5,panY:0});
  assert.ok(p);
  assert.equal(p.x,800);assert.equal(p.y,360);
  const top=Z.framedPointer(video,preview,{clientX:420,clientY:50},
    {zoom:2,panX:.5,panY:0});
  assert.equal(top.y,180);
  assert.equal(Z.framedPointer(video,preview,{clientX:50,clientY:50},{zoom:2}),null);
});
test('saved framing survives navigation and is bounded safely',()=>{
  const store=storage();
  assert.ok(Z.saveConfig(store,{...sample,zoom:2.5,panX:.4,panY:-.35}));
  const cfg=Z.loadConfig(store);
  assert.equal(cfg.zoom,2.5);assert.equal(cfg.panX,.4);assert.equal(cfg.panY,-.35);
  assert.equal(cfg.cx,sample.cx);
});
test('inset location matches the optional top-right placement guide',()=>{
  const r=Z.insetRect(1280,720);
  assert.equal(r.width,422);assert.equal(r.height,317);
  assert.equal(r.x,838);assert.equal(r.y,20);
  const css=fs.readFileSync(path.join(root,'autozoom','camera-calibration.css'),'utf8');
  assert.match(css,/right:1\.6%;top:2\.8%;width:33%;aspect-ratio:4\/3/);
});
test('Cam-test offers zoom, draggable positioning, reset and optional inset guide',()=>{
  const ui=fs.readFileSync(path.join(root,'autozoom','camera-calibration.js'),'utf8');
  assert.match(ui,/id="camFramingZoom"/);
  assert.match(ui,/id="camFramingReset"/);
  assert.match(ui,/id="camFramingGuide"/);
  assert.match(ui,/Z\.calibration\(video,t\.bull,pt,t\.device\)/);
  assert.match(ui,/pointermove/);
  assert.match(ui,/\.\.\.settings,\.\.\.framing/);
  const match=fs.readFileSync(path.join(root,'match.html'),'utf8');
  assert.match(match,/autozoom\/zoom-cam\.js\?v=20261216-zoomrecover1/);
});

test('Cam-test picture controls load after calibration and stay separate from detection',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const i=html.indexOf('autozoom/camera-calibration.js?v=20261216-zoomrecover1');
  const pic=html.indexOf('camera-picture.js?v=20261023-picture2');
  assert.ok(i>0&&pic>i);
  assert.match(html,/autozoom\/camera-calibration\.css\?v=20261027-turncal1/);
  const calibration=fs.readFileSync(path.join(root,'autozoom','camera-calibration.js'),'utf8');
  assert.match(calibration,/picture:false/);
  const zoom=fs.readFileSync(path.join(root,'autozoom','zoom-cam.js'),'utf8');
  assert.match(zoom,/P\.cssFilter/);
  assert.match(zoom,/sampleCtx\.drawImage\(video/);
});

test('experimental auto calibration is not loaded in the user-facing Cam-test',()=>{
  const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const calibrationUi=fs.readFileSync(path.join(root,'autozoom','camera-calibration.js'),'utf8');
  assert.doesNotMatch(home,/src="autozoom\/auto-calibration\.js/);
  assert.match(calibrationUi,/id="camZoomUseInMatch"/);
  assert.match(calibrationUi,/Z\.setSelected\(localStorage,true\)/);
  assert.match(calibrationUi,/Z\.setSelected\(localStorage,false\)/);
});
test('online match reports whether Zoom-cam was actually used',()=>{
  const match=fs.readFileSync(path.join(root,'match.js'),'utf8');
  assert.match(match,/zoomCamNotice\('Zoom-cam valgt og startet i kamp\.'/);
  assert.match(match,/zoomCamNotice\('Zoom-cam kunne ikke startes\./);
  assert.match(match,/zoomCamNotice\('Zoom-cam er kalibrert, men ikke valgt\./);
});
test('Zoom-cam retries after delayed startup frame and a temporary draw failure',()=>{
  const source={kind:'video',readyState:'live',getSettings:()=>({deviceId:'webcam-1',width:1280,height:720})};
  const outgoing={kind:'video',readyState:'live',stop(){this.readyState='ended'}};
  class FakeStream{
    constructor(tracks){this.tracks=tracks}
    getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}
    getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}
  }
  let failDraw=true,drawCount=0;
  const context=()=>({
    fillRect(){},strokeRect(){},
    drawImage(){if(failDraw){failDraw=false;throw Error('video frame not ready')}drawCount++},
    getImageData(){return{data:new Uint8ClampedArray(480*270*4)}}
  });
  const canvas={width:0,height:0,getContext:context,captureStream:()=>new FakeStream([outgoing])};
  const video={videoWidth:1280,videoHeight:720,readyState:1,play:async()=>{},pause(){},srcObject:null};
  const frames=[];
  const old={media:global.MediaStream,raf:global.requestAnimationFrame,
    cancel:global.cancelAnimationFrame,doc:global.document};
  try{
    global.MediaStream=FakeStream;
    global.requestAnimationFrame=fn=>{frames.push(fn);return frames.length};
    global.cancelAnimationFrame=()=>{};
    global.document={createElement:()=>({width:0,height:0,getContext:context})};
    const session=Z.create(new FakeStream([source]),sample,{video,canvas,tracker:T});
    assert.equal(frames.length,1);
    frames.shift()(100);
    assert.equal(drawCount,0,'No frame drawn before playback is ready');
    assert.equal(frames.length,1,'Next animation frame still scheduled');
    video.readyState=2;
    const oldWarn=console.warn;
    console.warn=()=>{};
    try{frames.shift()(200)}finally{console.warn=oldWarn}
    assert.equal(frames.length,1,'A drawing error does not kill the compositor');
    frames.shift()(300);
    assert.ok(drawCount>=2,'Composite continues after the error');
    assert.equal(session.track,outgoing,'Outbound video remains the same track');
    session.stop();
  }finally{
    global.MediaStream=old.media;global.requestAnimationFrame=old.raf;
    global.cancelAnimationFrame=old.cancel;global.document=old.doc;
  }
});

test('camera-specific zoom correction is stored, bounded and keeps raw calibration intact',()=>{
  const store=storage();
  assert.ok(Z.saveConfig(store,{...sample,hitOffsetX:2,hitOffsetY:-.35}));
  const cfg=Z.loadConfig(store);
  assert.equal(cfg.hitOffsetX,1);
  assert.equal(cfg.hitOffsetY,-.35);
  assert.equal(cfg.cx,sample.cx);
  assert.equal(cfg.cy,sample.cy);
  assert.equal(cfg.radius,sample.radius);
  const rawHit={x:620,y:380};
  const boardRadius=250;
  assert.deepEqual(Z.offsetHit(rawHit,boardRadius,cfg),{x:870,y:292.5});
  assert.deepEqual(rawHit,{x:620,y:380},'Unmodified source point');
  assert.deepEqual(Z.offsetHit(rawHit,boardRadius,{}),rawHit,'Default correction is neutral');
});
test('Stian can correct upward-biased zoom without changing other users defaults',()=>{
  const calibration=fs.readFileSync(path.join(root,'autozoom','camera-calibration.js'),'utf8');
  const core=fs.readFileSync(path.join(root,'autozoom','zoom-cam.js'),'utf8');
  assert.doesNotMatch(calibration,/id="camHitOffsetX"/);
  assert.doesNotMatch(calibration,/id="camHitOffsetY"/);
  assert.match(calibration,/Z\.saveConfig\(localStorage,\{\.\.\.t\.config,\.\.\.offset\}\)/);
  assert.match(core,/target=offsetHit\(rawHit,board\.radius,config\)/);
  assert.match(core,/onStableHit\(\{x:rawHit\.x,y:rawHit\.y/);
});

test('Cam-test keeps framing but removes standalone ZoomCam preview',()=>{
  const ui=fs.readFileSync(path.join(root,'autozoom','camera-calibration.js'),'utf8');
  assert.match(ui,/function framingChanged\(\)/);
  assert.match(ui,/saveFraming\(\)/);
  assert.doesNotMatch(ui,/camZoomPreview|previewVideo|drawHitOffsetPreview|saveHitOffset/);
});
test('live slider corrections move the latest hit without stopping video or offsetting T20 reset',()=>{
  const source={kind:'video',readyState:'live',getSettings:()=>({deviceId:'webcam-1',width:1280,height:720})};
  const out={kind:'video',readyState:'live',stop(){this.readyState='ended'}};
  class Stream {
    constructor(tracks){this.tracks=tracks}
    getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}
    getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}
  }
  const ctx=()=>({fillRect(){},drawImage(){},strokeRect(){},getImageData(){
    return {data:new Uint8ClampedArray(480*270*4)};
  }});
  const canvas={width:0,height:0,getContext:ctx,captureStream:()=>new Stream([out])};
  const video={videoWidth:1280,videoHeight:720,readyState:2,play:async()=>{},pause(){},srcObject:null};
  const crops=[],frames=[];
  const tracker={
    ...T,
    speedPreset:()=>({...T.speedPreset('fast'),intervalMs:1,quietFrames:0,ease:1}),
    findChange:()=>({x:390,y:100}),
    motionRatio:()=>0,
    createChangeGate:()=>({observe:hit=>hit,reset(){}}),
    zoomCrop:(w,h,x,y)=>{
      crops.push({x,y});
      return{x:100,y:50,width:60,height:45};
    }
  };
  const old={media:global.MediaStream,raf:global.requestAnimationFrame,
    cancel:global.cancelAnimationFrame,doc:global.document};
  try{
    global.MediaStream=Stream;
    global.requestAnimationFrame=fn=>{frames.push(fn);return frames.length};
    global.cancelAnimationFrame=()=>{};
    global.document={createElement:()=>({width:0,height:0,getContext:ctx})};
    const session=Z.create(new Stream([source]),{...sample},
      {video,canvas,tracker});
    frames.shift()(4000);
    const before=crops.at(-1);
    assert.ok(before);
    const liveTrack=session.track;
    assert.equal(session.setHitOffset({hitOffsetY:.4,hitOffsetX:.1}),true);
    frames.shift()(4010);
    const shifted=crops.at(-1);
    assert.ok(Math.abs((shifted.y-before.y)-1280*sample.radius*.4)<.001);
    assert.ok(Math.abs((shifted.x-before.x)-1280*sample.radius*.1)<.001);
    assert.equal(session.track,liveTrack,'The same video track remains live');
    assert.equal(out.readyState,'live');
    assert.equal(session.setFraming({zoom:2,panX:.3,panY:-.2}),true);
    frames.shift()(4020);
    assert.equal(session.track,liveTrack,'Framing does not replace the camera track');
    assert.equal(session.resetToT20(),true);
    frames.shift()(performance.now()+20);
    const resetPoint=crops.at(-1);
    assert.ok(resetPoint.y<360,'T20 remains above bull');
    assert.ok(Math.abs(resetPoint.x-640)<.001,'T20 reset has no arbitrary sideways offset');
    assert.equal(session.setHitOffset({hitOffsetY:.9}),true);
    const resetTargetBefore=crops.at(-1);
    frames.shift()(performance.now()+40);
    const resetTargetAfter=crops.at(-1);
    assert.deepEqual(resetTargetAfter,resetTargetBefore,'Offset slider does not corrupt T20 reset');
    session.stop();
    assert.equal(session.setHitOffset({hitOffsetY:.1}),false);
    assert.equal(session.setFraming({zoom:1}),false);
  }finally{
    global.MediaStream=old.media;global.requestAnimationFrame=old.raf;
    global.cancelAnimationFrame=old.cancel;global.document=old.doc;
  }
});

test('Cam-test uses guided modal instead of manual offset controls',()=>{
  const ui=fs.readFileSync(path.join(root,'autozoom','camera-calibration.js'),'utf8');
  assert.doesNotMatch(ui,/data-cam-hit-nudge|camHitOffsetPreview|camHitOffsetReset/);
  assert.match(ui,/wBody\.showModal\(\)/);
  assert.match(ui,/t\.crop=window\.DartArenaAutoZoom\.zoomCrop/);
});
test('Pausing detector between turns preserves outgoing video and resuming returns to T20',()=>{
  const source={kind:'video',readyState:'live',getSettings:()=>({deviceId:'webcam-1',width:1280,height:720})};
  const outgoing={kind:'video',readyState:'live',stop(){this.readyState='ended'}};
  class Stream{
    constructor(tracks){this.tracks=tracks}
    getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}
    getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}
  }
  const frames=[],crops=[];let drawn=0,detects=0;
  const ctx=()=>({fillRect(){},drawImage(){drawn++},strokeRect(){},
    getImageData(){return{data:new Uint8ClampedArray(480*270*4)}}});
  const canvas={width:0,height:0,getContext:ctx,captureStream:()=>new Stream([outgoing])};
  const video={videoWidth:1280,videoHeight:720,readyState:2,play:async()=>{},pause(){},srcObject:null};
  const tracker={
    ...T,
    speedPreset:()=>({...T.speedPreset('fast'),intervalMs:1,quietFrames:0,ease:1}),
    motionRatio:()=>0,
    findChange:()=>{detects++;return{x:390,y:100}},
    createChangeGate:()=>({observe:hit=>hit,reset(){}}),
    zoomCrop:(w,h,x,y)=>{crops.push({x,y});return{x:1,y:1,width:60,height:45}}
  };
  const old={media:global.MediaStream,raf:global.requestAnimationFrame,
    cancel:global.cancelAnimationFrame,doc:global.document};
  try{
    global.MediaStream=Stream;
    global.requestAnimationFrame=fn=>{frames.push(fn);return frames.length};
    global.cancelAnimationFrame=()=>{};
    global.document={createElement:()=>({width:0,height:0,getContext:ctx}),visibilityState:'visible'};
    const session=Z.create(new Stream([source]),{...sample},{video,canvas,tracker});
    frames.shift()(performance.now()+5000);
    assert.ok(detects>0,'Initially detects changes');
    assert.equal(session.pauseTracking(),true);
    const previousDetections=detects,previousDraws=drawn;
    frames.shift()(performance.now()+5100);
    assert.equal(detects,previousDetections,'Detection pauses during opponent turn');
    assert.ok(drawn>previousDraws,'Camera video continues to render when tracking pauses');
    assert.equal(session.track,outgoing,'Never replaced outgoing WebRTC video track');
    assert.equal(session.resetToT20(),true);
    frames.shift()(performance.now()+10);
    assert.ok(Math.abs(crops.at(-1).x-640)<.001,'Next turn targets T20');
    assert.equal(session.pauseTracking(),true);
    assert.equal(session.showCalibrationSample(),true,'Cam-test can show sample without throw');
    assert.equal(session.setHitOffset({hitOffsetX:.1,hitOffsetY:.2}),true);
    frames.shift()(performance.now()+100);
    assert.ok(crops.at(-1).x>640,'Preview moves with a right offset');
    session.stop();
    assert.equal(session.pauseTracking(),false);
    assert.equal(session.showCalibrationSample(),false);
  }finally{
    global.MediaStream=old.media;global.requestAnimationFrame=old.raf;
    global.cancelAnimationFrame=old.cancel;global.document=old.doc;
  }
});

test('legacy and new speed settings always resolve to fast without losing calibration',()=>{
 for(const speed of ['normal','smooth','fast',undefined]){
  const store=storage();store.setItem('dartarena-zoomcam-calibration-v1',JSON.stringify({...sample,version:1,speed,zoom:2,sensitivity:'low'}));
  const config=Z.loadConfig(store);assert.equal(config.speed,'fast');assert.equal(config.zoom,2);assert.equal(config.sensitivity,'low');assert.equal(config.cx,sample.cx);
  assert.ok(Z.saveConfig(store,{...config,speed}));assert.equal(JSON.parse(store.getItem('dartarena-zoomcam-calibration-v1')).speed,'fast');
 }
 assert.match(fs.readFileSync(path.join(root,'autozoom/zoom-cam.js'),'utf8'),/tracker\.speedPreset\('fast'\)/);
 assert.doesNotMatch(fs.readFileSync(path.join(root,'autozoom/camera-calibration.js'),'utf8'),/camZoomSpeed|speedSelect/);
});

test('hidden Zoom-cam schedules limited canvas draws; visible mode and stop cancel the old schedule',()=>{
 const old={media:global.MediaStream,raf:global.requestAnimationFrame,cancel:global.cancelAnimationFrame,doc:global.document,timeout:global.setTimeout,clear:global.clearTimeout};
 const rafs=new Map(),timers=new Map(),listeners=new Map();let seq=0,draws=0,requests=0;
 const src={kind:'video',readyState:'live',getSettings:()=>({deviceId:'webcam-1',width:1280,height:720})};
 const out={kind:'video',readyState:'live',requestFrame(){requests++},stop(){this.stopped=true}};
 class Stream{constructor(tracks){this.tracks=tracks}getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}}
 const ctx=()=>({fillRect(){},drawImage(){draws++},strokeRect(){},getImageData(){return{data:new Uint8ClampedArray(480*270*4)}}});
 let session;
 try{
  global.MediaStream=Stream;
  global.requestAnimationFrame=fn=>{rafs.set(++seq,fn);return seq};
  global.cancelAnimationFrame=id=>rafs.delete(id);
  global.setTimeout=(fn,ms)=>{timers.set(++seq,{fn,ms});return seq};
  global.clearTimeout=id=>timers.delete(id);
  global.document={visibilityState:'visible',createElement:()=>({getContext:ctx}),addEventListener:(n,fn)=>listeners.set(n,fn),removeEventListener:(n,fn)=>{if(listeners.get(n)===fn)listeners.delete(n)}};
  const canvas={getContext:ctx,captureStream:()=>new Stream([out])};
  const video={videoWidth:1280,videoHeight:720,readyState:2,play:async()=>{},pause(){},srcObject:null};
  session=Z.create(new Stream([src]),{...sample},{canvas,video,tracker:T});
  assert.equal(rafs.size,1);
  document.visibilityState='hidden';listeners.get('visibilitychange')();
  assert.equal(rafs.size,0);assert.equal(timers.size,1);
  const [id,pending]=[...timers][0];assert.equal(pending.ms,250);timers.delete(id);pending.fn();
  assert.ok(draws>=2);assert.equal(requests,1);assert.equal(timers.size,1);
  document.visibilityState='visible';listeners.get('visibilitychange')();
  assert.equal(timers.size,0);assert.equal(rafs.size,1);
  assert.equal(session.track,out);
  session.stop();assert.equal(rafs.size,0);assert.equal(timers.size,0);assert.equal(listeners.size,0);assert.equal(out.stopped,true);
 }finally{
  session?.stop();
  global.MediaStream=old.media;global.requestAnimationFrame=old.raf;global.cancelAnimationFrame=old.cancel;global.document=old.doc;global.setTimeout=old.timeout;global.clearTimeout=old.clear;
 }
});


test('ZoomCam composes at output cadence instead of display refresh and reuses analysis canvas',()=>{
 const old={media:global.MediaStream,raf:global.requestAnimationFrame,cancel:global.cancelAnimationFrame,doc:global.document};
 let draws=0,resizes=0,cb,session;
 class Stream{constructor(tracks){this.tracks=tracks}getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}}
 const source={kind:'video',readyState:'live',enabled:true,getSettings:()=>({deviceId:'webcam-1',width:1280,height:720})};
 const out={kind:'video',readyState:'live',stop(){this.readyState='ended'}};
 const render={fillRect(){},strokeRect(){},drawImage(){draws++}};
 const sampleCtx={drawImage(){},getImageData(){return{data:new Uint8ClampedArray(480*270*4)}}};
 let w=0,h=0;const sampleCanvas={get width(){return w},set width(v){w=v;resizes++},get height(){return h},set height(v){h=v;resizes++},getContext:()=>sampleCtx};
 try{
  global.MediaStream=Stream;global.requestAnimationFrame=fn=>{cb=fn;return 1};global.cancelAnimationFrame=()=>{};
  global.document={visibilityState:'visible',createElement:()=>sampleCanvas};
  session=Z.create(new Stream([source]),{...sample},{video:{videoWidth:1280,videoHeight:720,readyState:2,play:async()=>{},pause(){}},canvas:{getContext:()=>render,captureStream:()=>new Stream([out])},tracker:T});
  for(let i=0;i<60;i++)cb(1000+i*1000/60);
  assert.ok(draws>=46&&draws<=52,'25 output compositions per second (two draws each), got '+draws);
  assert.equal(resizes,2,'sample canvas only resized at first analysis');
 }finally{session?.stop();global.MediaStream=old.media;global.requestAnimationFrame=old.raf;global.cancelAnimationFrame=old.cancel;global.document=old.doc}
});

test('physical source ending reacquires the same camera without replacing the output or microphone',async()=>{
 const old={media:global.MediaStream,raf:global.requestAnimationFrame,cancel:global.cancelAnimationFrame,doc:global.document,timeout:global.setTimeout,clear:global.clearTimeout,nav:Object.getOwnPropertyDescriptor(global,'navigator')};
 let cb,session,requests=[],timers=new Map(),seq=0,sourceDraws=0,resolvePending;
 const track=()=>{const listeners=new Map();return {kind:'video',readyState:'live',enabled:true,getSettings:()=>({deviceId:'webcam-1',width:1280,height:720,frameRate:30}),addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:(k,fn)=>{if(listeners.get(k)===fn)listeners.delete(k)},stop(){this.readyState='ended'},end(){this.readyState='ended';listeners.get('ended')?.()}}};
 const source=track(),replacement=track(),late=track(),out=track(),mic={kind:'audio',readyState:'live'};
 class Stream{constructor(tracks){this.tracks=tracks}getTracks(){return this.tracks}getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}}
 const ctx=()=>({fillRect(){},fillText(){},strokeRect(){},drawImage(){sourceDraws++},getImageData(){return{data:new Uint8ClampedArray(480*270*4)}}});
 const video={videoWidth:1280,videoHeight:720,readyState:2,play:async()=>{},pause(){},srcObject:null};
 try{
  global.MediaStream=Stream;global.requestAnimationFrame=fn=>{cb=fn;return 1};global.cancelAnimationFrame=()=>{};
  global.document={visibilityState:'visible',createElement:()=>({getContext:ctx})};
  global.setTimeout=(fn,ms)=>{timers.set(++seq,{fn,ms});return seq};global.clearTimeout=id=>timers.delete(id);
  Object.defineProperty(global,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia:async constraints=>{requests.push(constraints);return requests.length===1?new Stream([replacement]):new Promise(resolve=>{resolvePending=resolve})}}}});
  session=Z.create(new Stream([source,mic]),{...sample},{video,canvas:{getContext:ctx,captureStream:()=>new Stream([out])},tracker:T});
  cb(1000);const before=sourceDraws;source.end();cb(1100);assert.equal(sourceDraws,before,'ended source is no longer drawn');
  assert.equal(timers.size,1,'only one recovery attempt queued');
  const [id,t]=[...timers][0];timers.delete(id);t.fn();for(let i=0;i<10;i++)await Promise.resolve();
  assert.equal(requests.length,1);assert.equal(requests[0].audio,false);assert.equal(requests[0].video.deviceId.exact,'webcam-1');
  assert.equal(session.sourceTrack,replacement);assert.equal(session.track,out);assert.equal(session.stream.getAudioTracks()[0],mic);
  assert.equal(video.srcObject.getVideoTracks()[0],replacement);
  cb(1200);assert.ok(sourceDraws>before);
  replacement.end();const [secondId,secondTimer]=[...timers][0];timers.delete(secondId);secondTimer.fn();
  assert.equal(requests.length,2);session.stop();resolvePending(new Stream([late]));for(let i=0;i<10;i++)await Promise.resolve();
  assert.equal(late.readyState,'ended','Late camera acquisition is closed after user stops');
  assert.equal(replacement.readyState,'ended');assert.equal(mic.readyState,'live');assert.equal(timers.size,0);
 }finally{session?.stop();global.MediaStream=old.media;global.requestAnimationFrame=old.raf;global.cancelAnimationFrame=old.cancel;global.document=old.doc;global.setTimeout=old.timeout;global.clearTimeout=old.clear;if(old.nav)Object.defineProperty(global,'navigator',old.nav);else delete global.navigator}
});
test('reference scan is gated by a recent movement event and cooldown',()=>{
 const gate=T.createChangeGate({stableFrames:1,motionWindowMs:1000,cooldownMs:500});
 assert.equal(gate.canObserve(100),false);gate.observe(null,{movement:true,now:100});assert.equal(gate.canObserve(101),true);
 gate.observe({x:10,y:10,changedSamples:10,localSamples:10},{now:102,radius:90});
 assert.equal(gate.canObserve(103),false);gate.observe(null,{movement:true,now:200});
 assert.equal(gate.canObserve(300),false);assert.equal(gate.canObserve(700),true);assert.equal(gate.canObserve(1201),false);
});
