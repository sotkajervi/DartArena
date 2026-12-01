'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const code=read('match-microphone.js');
function harness(kind){
 const audio=()=>({kind:'audio',enabled:true,readyState:'live',stop(){throw Error('must not stop audio')}});
 const video={kind:'video',enabled:true,readyState:'live',stop(){throw Error('must not stop video')}};
 const a=audio(),b=audio(),ended={...audio(),readyState:'ended'};
 const media=tracks=>({getAudioTracks:()=>tracks.filter(t=>t.kind==='audio'),getVideoTracks:()=>tracks.filter(t=>t.kind==='video')});
 let source=media([a,b,ended,video]),tick,events={},cleared=0;
 const remote={muted:false},attrs={},button={disabled:false,textContent:'',classList:{toggle(){}},setAttribute(k,v){attrs[k]=v}};
 const local={srcObject:kind==='preview'?source:null,addEventListener(k,f){events[k]=f},removeEventListener(k){delete events[k]}};
 const window={addEventListener(k,f){events[k]=f}};
 if(kind==='engine')window.DartArenaMatchEngineState={stream:()=>source};
 if(kind==='one-to-one')window.DartArenaOneToOneMedia={getStream:()=>source};
 const document={getElementById:id=>({micBtn:button,localVideo:local,remoteVideo:remote}[id]||null)};
 const ctx={window,document,setInterval:f=>{tick=f;return 42},clearInterval:n=>{assert.equal(n,42);cleared++},stream:kind==='legacy'?source:null};
 vm.runInNewContext(code,ctx);
 return {window,button,a,b,ended,video,remote,attrs,tick:()=>tick(),swap(tracks){source=media(tracks);if(kind==='preview')local.srcObject=source;if(kind==='legacy')ctx.stream=source},audio,events,cleared:()=>cleared};
}
for(const kind of ['engine','one-to-one','preview','legacy']){
 test(kind+' microphone disables/enables only all live local audio tracks',()=>{
  const h=harness(kind);
  assert.equal(h.button.disabled,false);assert.equal(h.button.textContent,'Mikrofon av');
  h.button.onclick();assert.equal(h.a.enabled,false);assert.equal(h.b.enabled,false);assert.equal(h.ended.enabled,true);assert.equal(h.video.enabled,true);assert.equal(h.remote.muted,false);assert.equal(h.attrs['aria-pressed'],'false');assert.equal(h.button.textContent,'Mikrofon på');
  h.tick();assert.equal(h.a.enabled,false);
  const replacement=h.audio();h.swap([replacement,h.video]);h.tick();assert.equal(replacement.enabled,false);
  h.button.onclick();assert.equal(replacement.enabled,true);assert.equal(h.button.textContent,'Mikrofon av');assert.equal(h.video.enabled,true);
  h.swap([h.video]);h.tick();assert.equal(h.button.disabled,true);
  h.events.pagehide();assert.equal(h.cleared(),1);
 });
}
test('each actual match route installs one shared microphone owner, not two',()=>{
 for(const p of ['match.html','cricket.html','61-match.html','jdc-match.html']){
  const s=read(p);assert.match(s,/id="micBtn"/);assert.equal((s.match(/match-microphone\.js\?v=20261201-mic1/g)||[]).length,1,p);
 }
 const half=read('half-it-bootstrap.js');assert.equal((half.match(/match-microphone\.js\?v=20261201-mic1/g)||[]).length,2);
 assert.doesNotMatch(read('half-it-standard.js'),/\$\('micBtn'\)\.onclick/);
 assert.doesNotMatch(read('match-controls.js'),/syncMic|micOn|micBtn/);
 const cricket=read('cricket-seamless-handoff.js');assert.ok(cricket.indexOf("await load('match-microphone.js")>cricket.indexOf('await window.DartArenaBootCricketSeamless('));assert.doesNotMatch(cricket,/load\('match-controls\.js/);
 assert.ok(cricket.indexOf("await load('profile-name-link.js")<cricket.indexOf("await load('cricket-seamless-bundle.js"));
 assert.equal((read('challenge-same-page-handoff-dev.js').match(/match-microphone\.js\?v=20261201-mic1/g)||[]).length,2);
 assert.match(read('tournament-same-page-handoff-dev.js'),/match-microphone\.js\?v=20261201-mic1/);
 assert.match(read('room.html'),/profile-name-link\.js\?v=[\w-]+"><\/script><script src="room\.js\?v=20261201-displaynames2/);
 assert.match(read('room.js'),/DartArenaProfileLink\.resolve\(db,p\|\|\[\],\{fresh:true\}\)/);
 assert.match(read('room.js'),/if\(!document\.body\.classList\.contains\('match-page'\)\)/);
});
