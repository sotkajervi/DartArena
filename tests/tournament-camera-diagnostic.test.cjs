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
function browser(pathname,search,liveId=null){
 const listeners=[],timers=[],host={append(p){p.parentElement=this;this.panel=p}};
 const node=()=>({style:{},setAttribute(){},addEventListener(){},append(){},textContent:''});
 const document={querySelector:s=>s==='.match-info'?host:null,getElementById:()=>null,createElement:node,addEventListener:(type)=>listeners.push(type)};
 const window={location:{pathname,search},document,DartArenaMatchEngineState:liveId?{matchId:()=>liveId}:undefined,
 sessionStorage:{getItem:()=>null,setItem(){}},addEventListener:type=>listeners.push(type),
 setInterval:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearInterval(){}};
 vm.runInNewContext(fs.readFileSync('tournament-camera-diagnostic.js','utf8'),{window,URLSearchParams});
 return {window,listeners,timers,host};
}
test('ordinary online X01 direct and same-page match offer opt-in logging',()=>{
 for(const [path,search,id] of [['/DartArena/match.html','?id=live',null],['/DartArena/room.html','?id=challenge','live'],['/DartArena/tournament-match-room.html','?id=tournament',null]]){
  const h=browser(path,search,id);
  a.equal(typeof h.window.DartArenaTournamentCameraDiagnostic?.start,'function');
  a.equal(h.host.panel.id,'daTournamentCameraDiagnostic');
  a.equal(h.timers.length,1,'Only mount timer before opt-in');
 }
});
test('ordinary waiting room before handoff and unrelated pages remain inactive',()=>{
 for(const [path,search] of [['/DartArena/room.html','?id=challenge'],['/DartArena/index.html',''],['/DartArena/match.html','']]){
  const h=browser(path,search);a.equal(h.window.DartArenaTournamentCameraDiagnostic,undefined);
  a.equal(h.timers.length,0);a.equal(h.listeners.length,0);
 }
});
test('all supported navigation paths load diagnostics and expose read-only source getters',()=>{
 for(const path of ['match.html','tournament-match-room.html','challenge-same-page-handoff-dev.js'])a.match(fs.readFileSync(path,'utf8'),/tournament-camera-diagnostic\.js\?v=20261216-zoomrecover1/);
 a.match(fs.readFileSync('match.js','utf8'),/cameraDiagnosticSource:\(\)=>\(\{zoom:zoomCamSession,picture:pictureSession/);
 a.match(fs.readFileSync('tournament-room-preferred-media.js','utf8'),/DartArenaTournamentCameraDiagnosticSource=\(\)=>\(\{zoom:zoomSession,picture:pictureSession/);
 const src=fs.readFileSync('tournament-camera-diagnostic.js','utf8');
 a.doesNotMatch(src,/getUserMedia\s*\(|replaceTrack\s*\(|\.stop\s*\(|fetch\s*\(/);
});
