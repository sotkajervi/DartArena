'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const X=require('../seer-live-501.js');
global.window={};
require('../local-h2h-engine.js');
const E=window.DartArenaLocalH2HEngine;
function fixture(format,starter,bestOf=3,mode='legs'){
 let s=E.setup({name1:'A',name2:'B',starter,format,bestOf,mode,bestOfSets:3,doubleIn:format===301});
 let left=format-4;
 while(left){
   const score=left===166?100:Math.min(left,180);
   // A D20 opening plus two T20s for 301 double-in.
   const n=format===301&&left===297?160:score;
   s=E.submit(s,n,{doubleInConfirmed:true});s.visits.at(-1).seerFeedbackRef=12;
   s=E.submit(s,40,{doubleInConfirmed:true});left-=n;
 }
 s=E.submit(s,3);s.visits.at(-1).seerHits=['S2','S1'];return s;
}
for(const format of [170,301,501,1001])for(const starter of [0,1]){
 test(format+' bust to checkout, player '+starter,()=>{
   const s=fixture(format,starter),i=s.visits.length-1;
   a.equal(s.visits[i].bust,true);
   a.equal(X.proposal(4,['D2','S1',null]),null);
   a.equal(X.editedProposal(s,i,['S2','S2']).kind,'bust');
   for(const [hits,n] of [[['D2','S1'],1],[['S2','D1'],2],[['MISS','S2','D1'],3]]){
     const p=X.editedProposal(s,i,hits);
     a.equal(p.kind,'checkout');a.equal(p.darts,n);
     const next=E.correctVisit(s,i,p.score,p.darts);
     a.equal(next.status,'between');a.equal(next.legs[starter],1);
     a.equal(next.visits[i].darts,n);a.equal(next.visits[i].bust,false);
     a.equal(E.nextLeg(next).turn,1-starter);
     a.deepEqual(E.undo(next),s);
   }
 });
}
test('later visits require explicit rollback and undo restores both players',()=>{
 const s=E.submit(fixture(501,0),60),i=s.visits.length-2;
 a.throws(()=>E.correctVisit(s,i,4,1));
 a.throws(()=>E.correctVisit(s,i,4,4,true));
 const next=E.correctVisit(s,i,4,1,true);
 a.equal(next.visits.length,i+1);a.equal(next.visits[0].seerFeedbackRef,12);
 a.equal(next.scores[1],s.scores[1]+60);
 a.deepEqual(E.undo(next),s);
});
test('match and set finishes use the normal scoring path',()=>{
 for(const mode of ['legs','sets']){
  const s=fixture(501,1,1,mode);
  const next=E.correctVisit(s,s.visits.length-1,4,1);
  if(mode==='legs')a.equal(next.winner,1);
  else {a.equal(next.betweenType,'set');a.equal(next.sets[1],1)}
 }
});
