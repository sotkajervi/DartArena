const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {trackState,sourceInfo,frameState}=require('../tournament-camera-diagnostic.js');
test('physical camera and canvas output stay distinct even when input has ended',()=>{
 const raw={readyState:'ended',enabled:true,muted:false,getSettings:()=>({width:1280,height:720,frameRate:30,deviceId:'private',groupId:'private'})};
 const canvas={readyState:'live',enabled:true,muted:false};
 const preview={getVideoTracks:()=>[canvas]};
 const info=sourceInfo({zoom:{sourceTrack:raw},stream:preview},preview);
 a.equal(info.mode,'zoom');a.equal(info.physical,raw);a.equal(info.output,canvas);
 a.deepEqual(trackState(raw),{state:'ended',enabled:true,muted:false,width:1280,height:720,fps:30});
 a.equal(trackState(canvas).state,'live');
 a.equal(sourceInfo({picture:{sourceTrack:raw}},preview).physical,raw);
 a.equal(sourceInfo({digital:true},preview).physical,null);
 a.equal(sourceInfo(null,preview).physical,null);
 a.equal(sourceInfo({stream:preview},preview).physical,canvas);
 a.equal(frameState({readyState:2,currentTime:3.5,paused:false,videoWidth:1280,videoHeight:720,getVideoPlaybackQuality:()=>({totalVideoFrames:87,droppedVideoFrames:2})}).frames,87);
});
test('non-tournament match has no diagnostic UI, listeners, or timers',()=>{
 const window={location:{pathname:'/DartArena/match.html',search:'?id=normal'},document:{}};
 vm.runInNewContext(fs.readFileSync('tournament-camera-diagnostic.js','utf8'),{window,URLSearchParams});
 a.equal(window.DartArenaTournamentCameraDiagnostic,undefined);
});
test('both tournament navigation paths load diagnostics and expose read-only source getters',()=>{
 for(const path of ['match.html','tournament-match-room.html'])a.match(fs.readFileSync(path,'utf8'),/tournament-camera-diagnostic\.js\?v=/);
 a.match(fs.readFileSync('match.js','utf8'),/cameraDiagnosticSource:\(\)=>\(\{zoom:zoomCamSession,picture:pictureSession/);
 a.match(fs.readFileSync('tournament-room-preferred-media.js','utf8'),/DartArenaTournamentCameraDiagnosticSource=\(\)=>\(\{zoom:zoomSession,picture:pictureSession/);
 const src=fs.readFileSync('tournament-camera-diagnostic.js','utf8');
 a.doesNotMatch(src,/getUserMedia\s*\(|replaceTrack\s*\(|\.stop\s*\(|fetch\s*\(/);
});
