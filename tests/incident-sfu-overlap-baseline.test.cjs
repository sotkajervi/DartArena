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
