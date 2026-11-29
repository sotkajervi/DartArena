'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const src=fs.readFileSync('sfu-client-secure.js','utf8');

// Regression for a deliberately constrained mock transport.
// It does not claim to reproduce the deployed Cloudflare limiter.
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('replacement subscriber waits for old close and reconnects without overlapping allocation',async()=>{
  let releaseClose;
  const closeGate=new Promise(resolve=>{releaseClose=resolve});
  let closing=false,seq=0;
  const events=[];
  const sdp={type:'offer',sdp:'v=0'};
  class Peer{
    constructor(){this.signalingState='stable';this.iceGatheringState='complete'}
    async setRemoteDescription(d){this.remoteDescription=d}
    async createAnswer(){return {type:'answer',sdp:'v=0'}}
    async setLocalDescription(d){this.localDescription=d}
    close(){this.signalingState='closed'}
  }
  const ctx={window:{},RTCPeerConnection:Peer,setTimeout,clearTimeout,
    fetch:async(url,opt)=>{
      const path=new URL(url).pathname;
      events.push({path,closing});
      if(path==='/api/sfu/close'){
        closing=true;
        await closeGate;
        closing=false;
        return Response.json({ok:true});
      }
      if(path==='/api/sfu/session'){
        if(closing)return Response.json({ok:false,error:'mock concurrency limit'},{status:429});
        return Response.json({sfu:{sessionId:'session_'+(++seq)}});
      }
      return Response.json({sfu:{sessionDescription:sdp}});
    }};
  vm.runInNewContext(src,ctx);
  const auth={auth:{getSession:async()=>({data:{session:{access_token:'test-only'}}})}};
  const c=new ctx.window.DartArenaSecureSFU('https://example.invalid',{kind:'match',id:'fixture'},auth);
  const publication={sessionId:'remote',tracks:['camera']};
  await c.subscribe(publication,()=>{});
  try{
    const pending=c.subscribe(publication,()=>{});
    // Attach rejection handler immediately so the unpatched client fails cleanly.
    const outcome=pending.then(value=>({value}),error=>({error}));
    await tick();
    assert.equal(events.filter(e=>e.path==='/api/sfu/session').length,1);
    assert.equal(closing,true);
    releaseClose();
    const result=await outcome;
    assert.ifError(result.error);
    assert.equal(result.value,'session_2');
    assert.ok(!events.some(e=>e.path==='/api/sfu/session'&&e.closing));
    assert.equal(c.subscriberSessionId,'session_2');
  }finally{
    releaseClose();
    c.close();
  }
});

test('stalled cleanup times out without new allocation; recovery works once cleanup completes',async()=>{
  let releaseClose,allocations=0,fireDeadline;
  const gate=new Promise(resolve=>{releaseClose=resolve});
  const sdp={type:'offer',sdp:'v=0'};
  class Peer{
    constructor(){this.signalingState='stable';this.iceGatheringState='complete'}
    async setRemoteDescription(d){this.remoteDescription=d}
    async createAnswer(){return {type:'answer',sdp:'v=0'}}
    async setLocalDescription(d){this.localDescription=d}
    close(){this.signalingState='closed'}
  }
  const ctx={window:{},RTCPeerConnection:Peer,
    setTimeout:(fn,ms)=>{assert.equal(ms,2000);fireDeadline=fn;return 1;},
    clearTimeout:()=>{},
    fetch:async(url)=>{
      const path=new URL(url).pathname;
      if(path==='/api/sfu/close'){await gate;return Response.json({ok:true});}
      if(path==='/api/sfu/session')return Response.json({sfu:{sessionId:'session_'+(++allocations)}});
      return Response.json({sfu:{sessionDescription:sdp}});
    }};
  vm.runInNewContext(src,ctx);
  const auth={auth:{getSession:async()=>({data:{session:{access_token:'test-only'}}})}};
  const c=new ctx.window.DartArenaSecureSFU('https://example.invalid',{kind:'match',id:'fixture'},auth);
  const publication={sessionId:'remote',tracks:['camera']};
  await c.subscribe(publication,()=>{});
  try{
    const pending=c.subscribe(publication,()=>{});
    const rejected=assert.rejects(pending,/cleanup timed out/);
    await tick();
    assert.equal(allocations,1);
    assert.equal(typeof fireDeadline,'function');
    fireDeadline();
    await rejected;
    assert.equal(allocations,1);
    assert.equal(c.subscriber,null);
    releaseClose();
    await tick();
    assert.equal(await c.subscribe(publication,()=>{}),'session_2');
  }finally{releaseClose();c.close();}
});

test('rapid replacement and cancellation during cleanup only permits the newest subscriber',async()=>{
  let releaseClose;
  const gate=new Promise(resolve=>{releaseClose=resolve});
  let allocations=0;
  const requests=[],peers=[];
  const sdp={type:'offer',sdp:'v=0'};
  class Peer{
    constructor(){this.signalingState='stable';this.iceGatheringState='complete';peers.push(this);}
    async setRemoteDescription(d){this.remoteDescription=d}
    async createAnswer(){return {type:'answer',sdp:'v=0'}}
    async setLocalDescription(d){this.localDescription=d}
    close(){this.signalingState='closed'}
  }
  const ctx={window:{},RTCPeerConnection:Peer,setTimeout,clearTimeout,
    fetch:async(url,opt)=>{
      const path=new URL(url).pathname,body=opt.body?JSON.parse(opt.body):null;
      requests.push({path,body});
      if(path==='/api/sfu/close'){await gate;return Response.json({ok:true});}
      if(path==='/api/sfu/session')return Response.json({sfu:{sessionId:'session_'+(++allocations)}});
      return Response.json({sfu:{sessionDescription:sdp}});
    }};
  vm.runInNewContext(src,ctx);
  const auth={auth:{getSession:async()=>({data:{session:{access_token:'test-only'}}})}};
  const c=new ctx.window.DartArenaSecureSFU('https://example.invalid',{kind:'match',id:'fixture'},auth);
  const pub=id=>({sessionId:id,tracks:['camera']});
  const callbacks=[];
  await c.subscribe(pub('remote_a'),()=>callbacks.push('a'));
  try{
    const b=assert.rejects(c.subscribe(pub('remote_b'),()=>callbacks.push('b')),/superseded/);
    const d=assert.rejects(c.subscribe(pub('remote_c'),()=>callbacks.push('c')),/superseded/);
    c.closeSubscriber();
    const newest=c.subscribe(pub('remote_d'),()=>callbacks.push('d'));
    const outcome=newest.then(value=>({value}),error=>({error}));
    await tick();
    assert.equal(allocations,1);
    releaseClose();
    await Promise.all([b,d]);
    const result=await outcome;
    assert.ifError(result.error);
    assert.equal(result.value,'session_2');
    assert.equal(allocations,2);
    assert.deepEqual(requests.filter(x=>x.path==='/api/sfu/subscribe').map(x=>x.body.tracks[0].sessionId),['remote_a','remote_d']);
    for(const peer of peers)peer.ontrack?.({track:{id:'video'}});
    assert.deepEqual(callbacks,['d']);
    assert.equal(c.subscriber,peers[3]);
  }finally{releaseClose();c.close();}
});
test('publisher replacement waits for cleanup and preserves authentication and new session ownership',async()=>{
  let releaseClose,allocations=0;
  const gate=new Promise(resolve=>{releaseClose=resolve});
  const requests=[];
  const sdp={type:'answer',sdp:'v=0'};
  class Peer{
    constructor(){this.signalingState='stable';this.iceGatheringState='complete'}
    addTransceiver(){return {mid:'0'}}
    async createOffer(){return {type:'offer',sdp:'v=0'}}
    async setLocalDescription(d){this.localDescription=d}
    async setRemoteDescription(d){this.remoteDescription=d}
    close(){this.signalingState='closed'}
  }
  const ctx={window:{},RTCPeerConnection:Peer,setTimeout,clearTimeout,
    fetch:async(url,opt)=>{
      const path=new URL(url).pathname,body=opt.body?JSON.parse(opt.body):null;
      requests.push({path,body,headers:opt.headers});
      if(path==='/api/sfu/close'){await gate;return Response.json({ok:true});}
      if(path==='/api/sfu/session')return Response.json({sfu:{sessionId:'session_'+(++allocations)}});
      return Response.json({sfu:{sessionDescription:sdp}});
    }};
  vm.runInNewContext(src,ctx);
  const auth={auth:{getSession:async()=>({data:{session:{access_token:'test-only'}}})}};
  const c=new ctx.window.DartArenaSecureSFU('https://example.invalid',{kind:'match',id:'fixture'},auth);
  const stream={getTracks:()=>[{kind:'video'}]};
  await c.publish(stream);
  try{
    const pending=c.publish(stream);
    const outcome=pending.then(value=>({value}),error=>({error}));
    await tick();
    assert.equal(allocations,1);
    releaseClose();
    const result=await outcome;
    assert.ifError(result.error);
    assert.equal(result.value.sessionId,'session_2');
    assert.equal(c.publisherSessionId,'session_2');
    assert.deepEqual(requests.filter(x=>x.path==='/api/sfu/close').map(x=>x.body.sessionId),['session_1']);
    assert.ok(requests.every(x=>x.headers.Authorization==='Bearer test-only'&&x.headers['X-DartArena-Room-Id']==='fixture'));
  }finally{releaseClose();c.close();}
});

test('same-document room replacement waits for cleanup on another client without closing active handoff media',async()=>{
  let releaseClose;
  const gate=new Promise(resolve=>{releaseClose=resolve});
  let closing=0,allocations=0;
  const requests=[];
  const sdp={type:'answer',sdp:'v=0'};
  class Peer{
    constructor(){this.signalingState='stable';this.iceGatheringState='complete'}
    addTransceiver(){return {mid:'0'}}
    async createOffer(){return {type:'offer',sdp:'v=0'}}
    async setLocalDescription(d){this.localDescription=d}
    async setRemoteDescription(d){this.remoteDescription=d}
    close(){this.signalingState='closed'}
  }
  const ctx={window:{},RTCPeerConnection:Peer,setTimeout,clearTimeout,
    fetch:async(url,opt)=>{
      const path=new URL(url).pathname,body=opt.body?JSON.parse(opt.body):null;
      requests.push({path,body,room:opt.headers['X-DartArena-Room-Id']});
      if(path==='/api/sfu/close'){closing++;await gate;closing--;return Response.json({ok:true});}
      if(path==='/api/sfu/session'){
        if(closing)return Response.json({ok:false,error:'mock concurrent cleanup'},{status:429});
        return Response.json({sfu:{sessionId:'session_'+(++allocations)}});
      }
      return Response.json({sfu:{sessionDescription:sdp}});
    }};
  vm.runInNewContext(src,ctx);
  const auth={auth:{getSession:async()=>({data:{session:{access_token:'test-only'}}})}};
  const C=ctx.window.DartArenaSecureSFU;
  const url='https://example.invalid',stream={getTracks:()=>[{kind:'video'}]};
  const room=new C(url,{kind:'tournament_match',id:'room'},auth);
  const match=new C(url,{kind:'match',id:'match'},auth);
  const replacement=new C(url,{kind:'match',id:'match'},auth);
  try{
    await room.publish(stream);
    await match.publish(stream);
    assert.equal(room.publisher.signalingState,'stable');
    assert.equal(match.publisher.signalingState,'stable');
    assert.equal(requests.filter(x=>x.path==='/api/sfu/close').length,0);
    room.close();
    const pending=replacement.publish(stream);
    const outcome=pending.then(value=>({value}),error=>({error}));
    await tick();
    assert.equal(allocations,2);
    assert.equal(closing,1);
    releaseClose();
    const result=await outcome;
    assert.ifError(result.error);
    assert.equal(result.value.sessionId,'session_3');
    assert.equal(match.publisherSessionId,'session_2');
    assert.deepEqual(requests.filter(x=>x.path==='/api/sfu/close').map(x=>[x.room,x.body.sessionId]),[['room','session_1']]);
  }finally{releaseClose();room.close();match.close();replacement.close();}
});
