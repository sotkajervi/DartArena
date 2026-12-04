// Usage: node scripts/seer-replay.cjs path/to/log.json [more logs...]
// Corrections are labels only: snapshot BEFORE first correction, use final correction per slot.
const fs=require('node:fs'), V1=require('../seer-visit'), V2=require('../seer-tracking-v2');
const sums=[{correct:0,wrong:0,unresolved:0},{correct:0,wrong:0,unresolved:0}];
for(const file of process.argv.slice(2)){
 const events=JSON.parse(fs.readFileSync(file,'utf8')).events;let truth=new Map(),visit=0,a=new V1(),b=new V2(),pred=null;
 function snapshot(){return [a,b].map(v=>[1,2,3].map(n=>v.darts.has(n)?V1.selected(v.darts.get(n)):null));}
 function check(){if(!truth.size)return;visit++;for(const [i,hits] of pred.entries())for(const[n,h]of truth)sums[i][hits[n-1]===h?'correct':hits[n-1]===null?'unresolved':'wrong']++;console.log(file,visit,JSON.stringify([...truth]),JSON.stringify(pred));}
 for(const e of events){
  if(e.event==='score'){a.receive(e.score,{maxDarts:3});b.receive(e.score,{at:Date.parse(e.at)});}
  if(e.event==='correction'){if(!truth.size){pred=snapshot();b.confirm();}truth.set(e.correction.dart,e.correction.hit);}
  if(e.event==='visit_confirmed' && Array.isArray(e.confirmation?.hits)) { if(!truth.size) pred=snapshot(); for(const [i,h] of e.confirmation.hits.entries()) truth.set(i+1,h); b.confirm(); }
  if(e.event==='manual_rearm') b.manualRearm(Date.parse(e.at));
  if(e.event==='darts_removed'){check();a.darts.clear();b.remove(Date.parse(e.at));truth=new Map();pred=null;}
 }
 check();
}
console.log(JSON.stringify({v1:sums[0],v2:sums[1]},null,2));
