const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const code=fs.readFileSync('match-microphone.js','utf8');
function setup({jdc=false,saved=null}={}){
  const attrs={};const store=new Map(saved?[['dartarena-match-mic:abc',saved]]:[]);
  const mic={hidden:true,disabled:false,classList:{add(){},remove(){}},getAttribute:k=>attrs[k],setAttribute:(k,v)=>attrs[k]=v};
  const sidebar={prepend(x){x.parentElement=this}};
  const camera={closest:()=>sidebar,after(x){x.parentElement=sidebar}};
  const audio={enabled:true,readyState:'live'},visual={enabled:true,readyState:'live'};
  const video={srcObject:{getAudioTracks:()=>[audio],getVideoTracks:()=>[visual]},addEventListener(){}};
  const document={getElementById:id=>({micBtn:mic,cameraBtn:jdc?null:camera,localVideo:video})[id],querySelector:()=>jdc?sidebar:null,createElement:()=>({}),head:{appendChild(){}},documentElement:{lang:'no'}};
  const window={addEventListener(){}};
  vm.runInNewContext(code,{window,document,location:{search:'?id=abc'},URLSearchParams,sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},setInterval(){}});
  return {mic,sidebar,audio,visual,video,attrs,store,document,sync:window.DartArenaMatchMicrophone.sync};
}
test('the original button moves into the sidebar and mutes audio only',()=>{
  const x=setup();assert.equal(x.mic.parentElement,x.sidebar);
  assert.equal(x.mic.textContent,'Mikrofon på');
  x.mic.onclick();assert.equal(x.audio.enabled,false);assert.equal(x.visual.enabled,true);
  assert.equal(x.attrs['aria-pressed'],'false');assert.equal(x.store.get('dartarena-match-mic:abc'),'off');
  const replacement={enabled:true,readyState:'live'};x.video.srcObject={getAudioTracks:()=>[replacement]};
  x.sync();assert.equal(replacement.enabled,false);
  x.mic.onclick();assert.equal(replacement.enabled,true);
});
test('JDC uses the same control; saved mute is applied on reload; no track disables it',()=>{
  const x=setup({jdc:true,saved:'off'});
  assert.equal(x.mic.parentElement,x.sidebar);assert.equal(x.audio.enabled,false);
  x.document.documentElement.lang='en';x.sync();assert.equal(x.mic.textContent,'Microphone off');
  x.video.srcObject=null;x.sync();assert.equal(x.mic.disabled,true);
});
test('all live entry points load the common controller',()=>{
  for(const file of ['match.html','cricket.html','61-match.html','half-it.html','jdc-match.html','challenge-same-page-handoff-dev.js','tournament-same-page-handoff-dev.js']){
    assert.match(fs.readFileSync(file,'utf8'),/match-microphone\.js\?v=20261201-mic-sidebar1/,file);
  }
  assert.doesNotMatch(fs.readFileSync('match-controls.js','utf8'),/mic\.onclick|syncMic\(/);
  assert.doesNotMatch(fs.readFileSync('half-it-standard.js','utf8'),/\$\('micBtn'\)\.onclick/);
});
