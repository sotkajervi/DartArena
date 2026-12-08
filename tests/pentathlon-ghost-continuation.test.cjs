'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const E=require('../pentathlon-2p-engine.js'),window={};
vm.runInNewContext(fs.readFileSync('pentathlon-ghost.js','utf8'),{window});
const G=window.DartArenaPentathlonGhost;
const fresh=()=>E.create({name1:'Player',name2:'Ghost',starter:1});
function historical(scores,finish=false){
 let s=fresh();
 for(let i=0;i<scores.length;i++){
  const checkout=finish&&i===scores.length-1;
  s=E.submitX01(s,{score:scores[i],darts:checkout?2:3,doubleConfirmed:checkout});
  if(s.status==='playing')s=E.submitX01(s,{score:0});
 }
 const stage=s.status==='review'?s.summaries[0]:{kind:'x01',entries:s.current.entries,winner:0};
 return {record:{summaries:[stage]},player:1};
}
function replay(p){
 let s=fresh();
 const visits=p.record.summaries[0].entries.filter(e=>e.player===1).length;
 for(let i=0;i<visits;i++){
  s=G.step(s,p,E,()=>{throw Error('AI must not run during recording')});
  if(s.status==='playing')s=E.submitX01(s,{score:0});
 }
 return s;
}
test('recorded checkout ends immediately and awards win and speed points',()=>{
 const p=historical([180,140,140,41],true),s=replay(p);
 assert.equal(s.status,'review');assert.equal(s.summaries[0].winner,1);
 assert.equal(s.current.remaining[1],0);assert.equal(s.current.used[1],11);
 assert.equal(s.total[1],13);assert.equal(s.current.entries.at(-1).legPoints,2);assert.equal(s.current.entries.at(-1).speedBonus,4);
});
test('unfinished recording continues with AI and a legal checkout awards points once',()=>{
 const p=historical([180,140,141]),s=replay(p);
 assert.equal(s.status,'playing');assert.equal(s.current.remaining[1],40);
 const prior=s.current.pent[1],next=G.step(s,p,E,()=>0);
 assert.equal(next.status,'review');assert.equal(next.summaries[0].winner,1);assert.equal(next.current.remaining[1],0);
 assert.equal(next.total[1],prior+2+E.finishBonus(next.current.used[1]));
 assert.equal(next.current.entries.at(-1).ghostAI,true);
 assert.equal(G.step(next,p,E),next);
 assert.equal(s.current.remaining[1],40);
});
test('player can finish before AI checks out; resume preserves recorded visit count and turn',()=>{
 const p=historical([180,140,141]);let s=replay(p);
 s.current.remaining[0]=40;
 s=G.step(s,p,E,()=>.99);
 assert.equal(s.status,'playing');assert.equal(s.current.turn,0);assert.equal(s.current.entries.at(-1).ghostAI,true);
 s=E.restore(JSON.parse(JSON.stringify(s)));
 s=E.submitX01(s,{score:40,darts:1,doubleConfirmed:true});
 assert.equal(s.status,'review');assert.equal(s.summaries[0].winner,0);
 assert.equal(s.current.remaining[1],40);
});
test('no historical visits: odd low remainder can be set up and finished',()=>{
 let s=fresh();s.current.remaining[1]=3;const p=historical([]);
 s=G.step(s,p,E,()=>.99);assert.equal(s.current.remaining[1],2);
 s=E.submitX01(s,{score:0});s=G.step(s,p,E,()=>0);
 assert.equal(s.summaries[0].winner,1);
});

test('Compact local save preserves every cast, summary and undo snapshot without shared references',()=>{
 let s=fresh();
 for(let i=0;i<18;i++)s=E.submitX01(s,{score:0});
 const summary={kind:'x01',entries:s.current.entries.slice(),pent:[0,0],used:[27,27]};
 // Simulate identical completed summaries carried in many undo snapshots.
 s.summaries=[summary];for(const u of s.undo)u.summaries=[summary];
 const json=JSON.stringify(s),packed=G.encodeState(s);
 assert.ok(packed.length<json.length/2,packed.length+' / '+json.length);
 const restored=E.restore(G.decodeState(packed));
 assert.equal(JSON.stringify(restored),json);
 assert.equal(JSON.stringify(G.decodeState(json)),json);
 const copy=G.decodeState(packed);copy.summaries[0].entries[0].score=99;
 assert.equal(copy.undo.at(-1).summaries[0].entries[0].score,0);
 assert.equal(JSON.stringify(E.undo(restored)),JSON.stringify(E.undo(JSON.parse(json))));
 const invalid=JSON.parse(packed);invalid.state.summaries=[999999];
 assert.throws(()=>G.decodeState(JSON.stringify(invalid)),/Invalid Pentathlon record reference/);
});
test('Quota failure preserves old history; compact replacement can free space for the new archive',()=>{
 const records=new Map(),storage={
  get length(){return records.size},key:i=>Array.from(records.keys())[i]??null,
  getItem:k=>records.get(k)??null,
  setItem(k,v){const next=new Map(records);next.set(k,v);const size=[...next].reduce((n,[a,b])=>n+2*(a.length+b.length),0);
   if(size>this.limit){const e=Error('quota');e.name='QuotaExceededError';throw e}
   records.set(k,v)},limit:Infinity
 };
 const active='dartarena-pentathlon-local-2p-v1';
 let s=fresh();for(let i=0;i<18;i++)s=E.submitX01(s,{score:0});
 s.status='finished';s.stageIndex=7;s.summaries=Array.from({length:7},()=>({kind:'x01',entries:s.current.entries,pent:[0,0],used:[27,27]}));
 for(const u of s.undo)u.summaries=s.summaries.slice(0,6);
 const old={...s,createdAt:s.createdAt-1};assert.equal(G.archive(storage,old),true);
 const oldJson=storage.getItem('dartarena-pentathlon-history-v1:human:'+old.createdAt);
 storage.setItem(active,JSON.stringify(s));storage.limit=G.storageUsage(storage).total;
 assert.throws(()=>G.archive(storage,s),e=>G.storageIssue(e)==='quota');
 storage.setItem(active,G.encodeState(s));assert.equal(G.archive(storage,s),true);
 assert.equal(storage.getItem('dartarena-pentathlon-history-v1:human:'+old.createdAt),oldJson);
 assert.equal(G.list(storage).length,2);assert.equal(G.storageUsage(storage).count,2);
 assert.equal(JSON.stringify(G.decodeState(storage.getItem(active))),JSON.stringify(s));
 assert.equal(G.storageIssue({name:'SecurityError'}),'blocked');
 assert.equal(G.storageIssue(new Error('unexpected')),'unknown');
});
