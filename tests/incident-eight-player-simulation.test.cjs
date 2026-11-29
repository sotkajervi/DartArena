'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('tournament-live-refresh.js','utf8');
const sfuSrc=fs.readFileSync('sfu-client-secure.js','utf8');
const rounds=[
 [[0,1],[2,3],[4,5],[6,7]],
 [[0,2],[1,3],[4,6],[5,7]],
 [[0,3],[1,2],[4,7],[5,6]],
 [[0,4],[1,5]],[[0,1]]
];
const fixture=rounds.map((pairs,r)=>pairs.map(([a,b],i)=>({id:'tm-'+r+'-'+i,live_match_id:'live-'+r+'-'+i,stage:r<3?'group':'cup',status:'waiting',player1_id:'p'+a,player2_id:'p'+b,player1_legs:0,player2_legs:0})));
const all=fixture.flat();
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('eight simulated tournament views, four simultaneous matches, group rounds and cup',async()=>{
 let reads=0, peak=0, inFlight=0, stage='groups';
 const live=new Map(), clients=[];
 const request=async(data)=>{reads++;inFlight++;peak=Math.max(peak,inFlight);await tick();inFlight--;return {data,error:null};};
 const code=src.replace(/\}\)\(\);\s*$/, 'globalThis.sim={readSnapshot,pollLiveLegs};})();');
 for(let i=0;i<8;i++){
   const channels=[],cards=new Map(all.map(m=>{const score={textContent:'0–0'};return [m.id,{dataset:{match:m.id},score,querySelector:()=>score,classList:{toggle(){}}}]}));
   const db={auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})},
    from(table){return{select(){return this},eq(){return this},
      maybeSingle(){return request({id:'tour',status:stage})},
      in(field,ids){assert.equal(table,'matches');return request(Array.from(ids,id=>live.get(id)).filter(Boolean))},
      then(ok,err){return request(table==='tournament_members'?Array.from({length:8},(_,n)=>({user_id:'p'+n,role:'participant'})):all.map(m=>({...m}))).then(ok,err)}
    }},
    channel(name){const ch={name,events:[],removed:false,on(type,opts,cb){this.events.push({opts,cb});return this},subscribe(){return this}};channels.push(ch);return ch},
    removeChannel(ch){ch.removed=true;return Promise.resolve()}
   };
   const ctx={window:{supabase:{createClient:()=>db},addEventListener(){}},document:{visibilityState:'visible',addEventListener(){},querySelectorAll(sel){return [...cards.values()].filter(c=>sel.startsWith('#cupBracket')?all.find(m=>m.id===c.dataset.match).stage==='cup':all.find(m=>m.id===c.dataset.match).stage==='group')}},
    location:{search:'?id=tour'},URLSearchParams,console:{warn(){},error(){}},setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};
   vm.runInNewContext(code,ctx);
   clients.push({ctx,channels,cards});
 }
 await tick();
 let updates=0;
 for(let r=0;r<fixture.length;r++){
  if(r===3)stage='cup';
  const current=fixture[r];
  for(const m of current){m.status='live';live.set(m.live_match_id,{id:m.live_match_id,status:'playing',player1_legs:0,player2_legs:0});}
  await Promise.all(clients.map(c=>c.ctx.sim.readSnapshot()));await tick();
  for(const c of clients){
   const channel=c.channels.filter(x=>x.name.startsWith('tournament-leg-scores')&&!x.removed);
   assert.equal(channel.length,1);
   assert.deepEqual(channel[0].events.map(e=>e.opts.filter).sort(),current.map(m=>'id=eq.'+m.live_match_id).sort());
  }
  for(let n=1;n<=3;n++){
   for(const m of current){
    const row={id:m.live_match_id,status:'playing',player1_legs:n,player2_legs:n-1};
    live.set(row.id,row);
    for(const c of clients){
      const ch=c.channels.find(x=>x.name.startsWith('tournament-leg-scores')&&!x.removed);
      ch.events.find(e=>e.opts.filter==='id=eq.'+row.id).cb({new:row});
      assert.equal(c.cards.get(m.id).score.textContent,n+'–'+(n-1));updates++;
    }
   }
  }
  // Miss a Realtime event, then recover via actual fallback code.
  for(const m of current)live.set(m.live_match_id,{id:m.live_match_id,status:'playing',player1_legs:3,player2_legs:2});
  await Promise.all(clients.map(c=>c.ctx.sim.pollLiveLegs()));
  for(const c of clients)for(const m of current)assert.equal(c.cards.get(m.id).score.textContent,'3–2');
  // Hidden pages must not issue fallback reads.
  const before=reads;for(const c of clients)c.ctx.document.visibilityState='hidden';
  await Promise.all(clients.map(c=>c.ctx.sim.pollLiveLegs()));assert.equal(reads,before);
  for(const c of clients)c.ctx.document.visibilityState='visible';
  for(const m of current){m.status='finished';m.player1_legs=3;m.player2_legs=2;live.delete(m.live_match_id);}
  await Promise.all(clients.map(c=>c.ctx.sim.readSnapshot()));await tick();
  for(const c of clients)assert.equal(c.channels.filter(x=>x.name.startsWith('tournament-leg-scores')&&!x.removed).length,0);
 }
 assert.equal(all.length,15);assert.equal(updates,360);
 console.log(JSON.stringify({views:8,groupMatches:12,cupMatches:3,peakMatches:4,verifiedRealtimeScoreUpdates:updates,mockReads:reads,peakMockReadConcurrency:peak}));
});
test('eight SFU clients, four concurrent matches, repeated group/cup room transitions',async()=>{
 let seq=0,peak=0;const sessions=new Map(),counts={};
 const offer={type:'offer',sdp:'v=0'},answer={type:'answer',sdp:'v=0'};
 class Peer{constructor(){this.signalingState='stable';this.iceGatheringState='complete'}addTransceiver(){return {mid:'0'}}async createOffer(){return offer}async createAnswer(){return answer}async setLocalDescription(x){this.localDescription=x}async setRemoteDescription(x){this.remoteDescription=x}close(){this.signalingState='closed'}}
 const contexts=Array.from({length:8},(_,i)=>{
  const actor='p'+i,auth={auth:{getSession:async()=>({data:{session:{access_token:actor}}})}};
  const ctx={window:{},RTCPeerConnection:Peer,setTimeout,clearTimeout,fetch:async(url,opt)=>{
    const path=new URL(url).pathname,body=opt.body?JSON.parse(opt.body):{},room=opt.headers['X-DartArena-Room-Id'];
    assert.equal(opt.headers.Authorization,'Bearer '+actor);counts[path]=(counts[path]||0)+1;await tick();
    if(path==='/api/sfu/session'){const id='s'+(++seq);sessions.set(id,{actor,room});peak=Math.max(peak,sessions.size);return Response.json({sfu:{sessionId:id}})}
    const own=sessions.get(body.sessionId);assert.ok(own&&own.actor===actor&&own.room===room,'ownership and room context');
    if(path==='/api/sfu/close'){sessions.delete(body.sessionId);return Response.json({ok:true})}
    if(path==='/api/sfu/subscribe'){for(const t of body.tracks)assert.equal(sessions.get(t.sessionId)?.room,room);return Response.json({sfu:{sessionDescription:offer}})}
    return Response.json({sfu:{sessionDescription:answer}});
  }};
  vm.runInNewContext(sfuSrc,ctx);
  return (kind,id)=>new ctx.window.DartArenaSecureSFU('https://example.invalid',{kind,id},auth);
 });
 const stream={getTracks:()=>[{kind:'video'}]};
 for(let r=0;r<rounds.length;r++){
  const pairs=rounds[r],waiting=[],playing=[];
  async function connect(kind,dest){await Promise.all(pairs.map(async([a,b],i)=>{
   const id=kind+'-'+r+'-'+i,ca=contexts[a](kind,id),cb=contexts[b](kind,id);dest.push(ca,cb);
   const [pa,pb]=await Promise.all([ca.publish(stream),cb.publish(stream)]);
   await Promise.all([ca.subscribe(pb,()=>{}),cb.subscribe(pa,()=>{})]);
  }))}
  await connect('tournament_match',waiting);
  await connect('match',playing);
  assert.ok(waiting.every(c=>c.publisher&&c.subscriber),'waiting room preserved until replacement ready');
  waiting.forEach(c=>c.close());await tick();await tick();
  assert.equal(sessions.size,pairs.length*4);
  playing.forEach(c=>c.close());await tick();await tick();
  assert.equal(sessions.size,0,'all owned sessions cleaned up');
 }
 assert.equal(seq,120);assert.equal(peak,32);assert.equal(counts['/api/sfu/close'],120);
 console.log(JSON.stringify({simulatedPlayers:8,matches:15,peakMockSessions:peak,allocations:seq,closed:counts['/api/sfu/close'],remaining:sessions.size,requests:counts}));
});
