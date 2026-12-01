const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('cricket-sfu-media.js','utf8');
const read=p=>fs.readFileSync(p,'utf8');
function harness(id,other,session,seamless){
 const sent=[],subscriptions=[],publishCalls=[],timers=[],listeners={};
 const track=(kind,id)=>({kind,id,readyState:'live',muted:false,enabled:true});
 class MediaStream {
  constructor(tracks=[]){this.tracks=[...tracks]}
  getTracks(){return this.tracks}
  getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}
  getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}
  addTrack(t){this.tracks.push(t)}
 }
 const local=new MediaStream([track('video',id+'v'),track('audio',id+'a')]);
 const video={srcObject:null,muted:false,readyState:4,videoWidth:640,videoHeight:480,async play(){},pause(){}};
 const placeholder={classList:{add(){},remove(){}}};
 let cb,statusCallback,channelName,closed=0;
 const channel={on(type,filter,f){assert.equal(type,'broadcast');assert.equal(filter.event,'media-state');cb=f;return this},subscribe(f){statusCallback=f;return this},async send(message){sent.push(message);return 'ok'}};
 const db={channel(name){channelName=name;return channel},removeChannel(){}};
 class FakeSFU {
  constructor(url,context){assert.equal(context.kind,'match');assert.equal(context.id,'match-id');this.publisher=null;this.subscriber=null}
  async publish(stream){assert.equal(stream,local);publishCalls.push(session);this.publisher={connectionState:'connected',iceConnectionState:'connected'};return {sessionId:session,tracks:['camera','microphone-1']}}
  async subscribe(pub,onTrack){subscriptions.push(pub.sessionId);this.subscriber={connectionState:'connected',iceConnectionState:'connected'};const tracks=[track('video',pub.sessionId+'v'),track('audio',pub.sessionId+'a')];await onTrack({track:tracks[0],streams:[new MediaStream(tracks)]})}
  close(){closed++}
 }
 const document={body:{classList:{contains:name=>name==='da-cricket-seamless'&&seamless}},getElementById:key=>key==='remoteVideo'?video:key==='remotePlaceholder'?placeholder:null};
 const window={navigator:{onLine:true},DARTARENA_SFU:{workerUrl:'https://example.invalid',secureWorkerUrl:'https://example.invalid'},DartArenaSecureSFU:FakeSFU,DartArenaMatchEngineState:{profile:()=>({id}),opponentId:()=>other,matchId:()=> 'match-id',stream:()=>local,client:()=>db,ready:()=>({local:true})},addEventListener:(name,fn)=>{listeners[name]=fn},removeEventListener(){}};
 const context={window,document,MediaStream,location:{search:'',pathname:seamless?'/room.html':'/cricket.html'},URLSearchParams,console:{debug(){},warn(){}},setInterval(fn,ms){timers.push({fn,ms});return timers.length},clearInterval(){},setTimeout(){return 1},clearTimeout(){},localReady:false};
 vm.runInNewContext(source,context);
 return {sent,subscriptions,publishCalls,video,window,closed:()=>closed,async boot(){await timers.find(t=>t.ms===150).fn();assert.equal(channelName,'match-player-sfu-match-id');await statusCallback('SUBSCRIBED')},async receive(message){await cb({payload:message.payload})},async announce(){await timers.find(t=>t.ms===1800).fn()},last(){return sent.filter(m=>m.payload.publication).at(-1)},stop(){window.DartArenaMatchMedia.stop()}};
}
test('direct and seamless players use same SFU after unilateral reload; unchanged player retains publisher',async()=>{
 const a=harness('a','b','a-old',true),b=harness('b','a','b-existing',true);
 await a.boot();await b.boot();await a.receive(b.last());await b.receive(a.last());
 assert.deepEqual(a.subscriptions,['b-existing']);assert.deepEqual(b.subscriptions,['a-old']);
 assert.equal(a.window.DartArenaMatchMedia.readyForHandoff(),true);assert.equal(b.window.DartArenaMatchMedia.readyForHandoff(),true);
 a.stop();
 const fresh=harness('a','b','a-new',false);
 await fresh.boot();await b.receive(fresh.last());await b.announce();await fresh.receive(b.last());
 assert.deepEqual(b.publishCalls,['b-existing']);assert.equal(b.closed(),0);
 assert.deepEqual(b.subscriptions,['a-old','a-new']);assert.deepEqual(fresh.subscriptions,['b-existing']);
 assert.equal(fresh.video.srcObject.getVideoTracks()[0].id,'b-existingv');
 assert.equal(b.video.srcObject.getVideoTracks()[0].id,'a-newv');
 await b.receive(fresh.last());assert.deepEqual(b.subscriptions,['a-old','a-new']);
});
test('standalone Cricket uses the same authenticated SFU without legacy peer signaling',()=>{
 const html=read('cricket.html'),direct=read('cricket.js'),handoff=read('cricket-seamless-handoff.js');
 assert.match(html,/cricket-sfu-media\.js\?v=20261201-cricket-rejoin1/);
 assert.match(handoff,/cricket-sfu-media\.js\?v=20261201-cricket-rejoin1/);
 assert.doesNotMatch(html,/cricket-video-stability\.js/);
 assert.doesNotMatch(direct,/new RTCPeerConnection|event:'signal'|event:'ready'|connectIfReady\(/);
 assert.match(direct,/DartArenaMatchEngineState=Object\.freeze/);
 assert.match(source,/safeReady=\(\)=>engine\(\)\?\.ready\?\.\(\)\?\.local===true/);
});
