'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('tournament-match-room.js','utf8');
const defer=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j});return{promise,resolve,reject}};
function harness(){
  let now=100000,seq=0;const timers=new Map(),calls=[],sent=[],elements=new Map();
  const element=()=>({textContent:'',classList:{add(){},remove(){},toggle(){}},pause(){},play:async()=>{},addEventListener(){},videoWidth:0,videoHeight:0,readyState:0,currentTime:0});
  const document={getElementById:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)}};
  const channel={send:async message=>{sent.push(message)}};
  const db={};
  const window={DartArenaSupabaseClient:db,addEventListener(){}};
  const client={closeSubscriber(){calls.push({close:true})},subscribe(pub,cb){const d=defer();calls.push({pub,cb,...d});return d.promise}};
  const bootLine="boot().catch(e=>{console.error(e);$('roomMessage').textContent=e.message||'Kunne ikke åpne venterommet.';});";
  assert.ok(source.includes(bootLine));
  const code=source.replace(bootLine,`window.hooks={
    init(c,ch){sfu=c;channel=ch;roomConnected=true;me='me';other='other';remoteInstanceId='remote-instance';},
    setPub(p){remotePublication=p;remoteRetryAfter=0;},
    subscribeRemote,monitorRemoteVideo,resetRemoteVideo,freezeWaitingRoomSfu,
    get(){return {remoteSubscribeBusy,subscribedPublicationId,remoteRetryAfter,remoteFailureCount}}
  };`);
  vm.runInNewContext(code,{window,document,location:{search:'?id=test'},URLSearchParams,crypto:{randomUUID:()=> 'local-instance'},console:{warn(){},error(){},debug(){}},Date:{now:()=>now},setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,at:now+ms});return id},clearTimeout:id=>timers.delete(id),clearInterval(){}});
  const h=window.hooks;h.init(client,channel);
  const advance=ms=>{now+=ms;for(const [id,t] of timers){if(t.at<=now){timers.delete(id);t.fn()}}};
  const pub=id=>({sessionId:id,tracks:['camera']});
  return {h,calls,sent,advance,pub,attempts:()=>calls.filter(c=>c.pub)};
}
test('late join subscribes to the advertised publication, duplicate heartbeat does not replace it',async()=>{
  const x=harness(),p=x.pub('late');x.h.setPub(p);
  const a=x.h.subscribeRemote(p);await x.h.subscribeRemote(p);
  assert.equal(x.attempts().length,1);x.attempts()[0].resolve();await a;
  assert.equal(x.h.get().subscribedPublicationId,'late');
});
test('hung subscriber times out and a later heartbeat retries without leaving',async()=>{
  const x=harness(),p=x.pub('hung');x.h.setPub(p);
  const a=x.h.subscribeRemote(p);x.advance(18001);await a;
  assert.equal(x.h.get().remoteSubscribeBusy,false);
  assert.equal(x.h.get().subscribedPublicationId,null);
  await x.h.subscribeRemote(p);assert.equal(x.attempts().length,1);
  x.advance(2501);const b=x.h.subscribeRemote(p);assert.equal(x.attempts().length,2);
  x.attempts()[1].resolve();await b;
  x.attempts()[0].resolve();await Promise.resolve();
  assert.equal(x.h.get().subscribedPublicationId,'hung');
});
test('new publication supersedes pending attempt; old completion cannot unlock new one',async()=>{
  const x=harness(),a=x.pub('old'),b=x.pub('new');x.h.setPub(a);const first=x.h.subscribeRemote(a);
  x.h.setPub(b);const second=x.h.subscribeRemote(b);assert.equal(x.attempts().length,2);
  x.attempts()[0].reject(Error('superseded'));await first;
  assert.equal(x.h.get().remoteSubscribeBusy,true);
  assert.equal(x.h.get().subscribedPublicationId,'new');
  x.attempts()[1].resolve();await second;
  assert.equal(x.h.get().remoteSubscribeBusy,false);
});
test('repeated failures request targeted publisher renewal with cooldown',async()=>{
  const x=harness(),p=x.pub('stale');x.h.setPub(p);
  for(let i=0;i<3;i++){const a=x.h.subscribeRemote(p);x.attempts()[i].reject(Error('no media'));await a;x.advance(2501)}
  assert.equal(x.sent.length,1);assert.equal(x.sent[0].event,'video-refresh-request');
  assert.equal(x.sent[0].payload.sessionId,'stale');assert.equal(x.sent[0].payload.instanceId,'remote-instance');
});
test('handoff freezes recovery, pending timeout does not blank old playback',async()=>{
  const x=harness(),p=x.pub('live');x.h.setPub(p);const a=x.h.subscribeRemote(p);
  const count=x.calls.length;x.h.freezeWaitingRoomSfu('test');x.advance(20000);await a;
  x.h.monitorRemoteVideo();await x.h.subscribeRemote(p);
  assert.equal(x.calls.length,count);assert.equal(x.sent.length,0);
});
