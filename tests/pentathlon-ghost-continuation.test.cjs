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
