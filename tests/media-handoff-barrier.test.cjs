'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('media-handoff-barrier.js','utf8');
const matchId='00000000-0000-0000-0000-000000000001',A='00000000-0000-0000-0000-000000000002',B='00000000-0000-0000-0000-000000000003';
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
function harness({drop=()=>false,fail=()=>false}={}){
 const channels=[],timers=new Map(),marks=[],sends=[];let next=1;
 const set=(fn,ms,repeat)=>{const id=next++;timers.set(id,{fn,ms,repeat});return id};
 const context={window:{DartArenaMediaTrace:{mark:(label,detail)=>marks.push({label,detail})}},setTimeout:(fn,ms)=>set(fn,ms,false),setInterval:(fn,ms)=>set(fn,ms,true),clearInterval:id=>timers.delete(id),clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(source,context);
 function client(){
  return {channel(){const ch={closed:false,on(_type,_filter,fn){this.receive=fn;return this},subscribe(fn){this.status=fn;channels.push(this);return this},async send(msg){sends.push(msg.payload.from);if(fail(msg))return 'error';if(!drop(msg))for(const peer of channels)if(peer!==this&&!peer.closed)peer.receive({payload:msg.payload});return 'ok'}};return ch},async removeChannel(ch){ch.closed=true}};
 }
 function start(me,opponent){return context.window.DartArenaHandoffBarrier.wait({client:client(),matchId,me,opponent})}
 function fire(ms){for(const [id,t] of [...timers])if(t.ms===ms&&timers.has(id)){if(!t.repeat)timers.delete(id);t.fn()}}
 return {channels,marks,sends,start,fire,timers};
}
test('a missed reciprocal ready can be recovered without delaying the first successful client',async()=>{
 let allowA=false;
 const h=harness({drop:m=>m.payload.from===A&&!allowA});
 let aDone=false,bDone=false;
 const pa=h.start(A,B).then(()=>{aDone=true}),pb=h.start(B,A).then(()=>{bDone=true});
 h.channels.forEach(ch=>ch.status('SUBSCRIBED'));await flush();
 a.equal(aDone,true);a.equal(bDone,false);a.equal(h.channels[0].closed,false);
 allowA=true;h.fire(400);await flush();await Promise.all([pa,pb]);
 a.equal(bDone,true);a.ok(h.marks.some(m=>m.label==='HANDOFF_PEER_READY_RECEIVED'));
 h.fire(4000);await flush();a.ok(h.channels.every(ch=>ch.closed));a.equal(h.timers.size,0);
});
test('unmatched ready cannot release media; timeout reports diagnostic counters and closes',async()=>{
 const h=harness(),p=h.start(A,B);const rejected=a.rejects(p,/Both-player SFU readiness timeout/);
 h.channels[0].status('SUBSCRIBED');
 h.channels[0].receive({payload:{matchId,from:A}});
 h.channels[0].receive({payload:{matchId:'wrong',from:B}});
 await flush();h.fire(12000);await rejected;
 const failure=h.marks.find(m=>m.label==='HANDOFF_BARRIER_FAILED');
 a.equal(failure.detail.peerSeen,false);a.equal(h.channels[0].closed,true);a.equal(h.timers.size,0);
});
test('failed ready send is retried and cannot release the barrier until a successful send',async()=>{
 let failA=true;const h=harness({fail:m=>m.payload.from===A&&failA});
 let completed=false;const p=h.start(A,B).then(()=>{completed=true});
 h.channels[0].status('SUBSCRIBED');h.channels[0].receive({payload:{matchId,from:B}});await flush();
 a.equal(completed,false);failA=false;h.fire(400);await p;
 a.equal(completed,true);a.ok(h.marks.find(m=>m.label==='HANDOFF_BOTH_CLIENTS_READY').detail.sendFailures>=1);
 h.fire(4000);a.equal(h.timers.size,0);
});
test('repeated publication heartbeats are not logged but still call subscribe recovery',()=>{
 const src=fs.readFileSync('match-sfu-media.js','utf8');
 a.match(src,/if\(nextId!==previousId\)note\('REMOTE publication',nextId\|\|'none'\)/);
 a.match(src,/if\(remotePublication\)await subscribe\(remotePublication,changed\)/);
});
