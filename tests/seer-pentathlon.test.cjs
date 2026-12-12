const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
const E=require('../pentathlon-2p-engine'),S=require('../seer-pentathlon');
const state=(kind='x01')=>{const s=E.create({name1:'A',name2:'B',starter:0});if(kind!=='x01'){s.stageIndex={shanghai:4,clock:5,half:6}[kind];s.current.kind=kind;s.current.remaining=[0,0]}return s};
test('ordinary visit and explicit valid early checkout use existing engine without mutating input',()=>{
 const s=state(),r=S.plan(E,s,['T20','MISS','D25']);a.equal(r.next.current.remaining[0],391);a.equal(s.current.remaining[0],501);
 s.current.remaining[0]=50;const out=S.plan(E,s,['D25']);a.equal(out.next.status,'review');a.equal(out.next.current.entries[0].darts,1);
 a.throws(()=>S.plan(E,s,['D25','MISS','MISS']),/tidligere/);
});
test('X01 bust on single-out, rest 1 or overshoot; early non-terminal and unknown are rejected',()=>{
 const s=state();s.current.remaining[0]=20;
 for(const h of ['S20','S19','T20']){const r=S.plan(E,s,[h]);a.equal(r.next.current.remaining[0],20);a.equal(r.next.current.entries[0].bust,true)}
 a.throws(()=>S.plan(E,s,['S5']),/tre piler/);a.throws(()=>S.plan(E,s,['T25']),/gyldig/);a.throws(()=>S.plan(E,s,['S5',null,'MISS']),/gyldig/);
});
test('Shanghai target and bonus, Half-It fixed multiplier and misses are handled by same engine',()=>{
 let s=state('shanghai'),r=S.plan(E,s,['S1','D1','T1']);a.equal(r.next.current.pent[0],12);a.equal(r.next.current.turn,1);
 s=state('half');s.current.used=[18,18];s.current.halfScores=[20,20];r=S.plan(E,s,['D25','S25','S20']);
 a.equal(r.next.current.pent[0],2);a.equal(r.next.current.halfScores[0],70);
 r=S.plan(E,s,['S25','S20','MISS']);a.equal(r.next.current.halfScores[0],10);
});
test('clock advances target in physical order, early D20 and 42-dart limit stop exactly',()=>{
 const s=state('clock');let r=S.plan(E,s,['D1','D2','D3']);a.equal(r.next.current.clockTarget[0],4);
 s.current.clockTarget[0]=20;r=S.plan(E,s,['D20']);a.equal(r.next.current.done[0],true);a.equal(r.next.current.used[0],1);
 a.throws(()=>S.plan(E,s,['D20','MISS']),/allerede/);
 s.current.clockTarget[0]=19;s.current.used[0]=41;r=S.plan(E,s,['MISS']);a.equal(r.next.current.used[0],42);
});
test('normal local page, server entitlement gate, context guard and saved board wired into existing local page',()=>{
 const js=fs.readFileSync('pentathlon-2p.js','utf8'),h=fs.readFileSync('pentathlon-2p.html','utf8');
 a.doesNotMatch(js,/get\('seer'\)!=='1'/);a.match(js,/const A=window\.DartArenaSeerAccount;const account=await \(A\.loadPlayer\|\|A\.load\)\(\)/);a.match(js,/db\.rpc\('is_owner'\)/);a.match(js,/if\(role\.data!==true\)\{try\{const access=await db\.rpc\('seer_player_access'\);if\(access\.error\|\|access\.data!==true\)return\}catch\{return\}\}/);
 a.match(js,/context\(\)\?\.state!==expected/);a.match(js,/rivalTurn\(\)\|\|starting\|\|resetPending/);
 a.match(h,/id="pentaSeerMount"[^>]*hidden/);a.doesNotMatch(h,/script src="[^"]*seer-pentathlon/);
});

const Core=require('../seer-core');
test('shared removal resolution: X01, Shanghai, Clock and Half-It preserve existing rules',()=>{
 let s=state(),r=S.resolve(Core,E,s,['T20','T20','T20'],[true,true,true]);a.equal(r.p.next.current.remaining[0],321);
 s.current.remaining[0]=50;r=S.resolve(Core,E,s,['D25',null,null],[true,false,false]);a.equal(r.p.darts,1);a.equal(r.p.next.status,'review');a.deepEqual(r.assumed,[]);
 a.equal(S.resolve(Core,E,state(),['S20',null,'S20'],[true,true,true]),null);
 r=S.resolve(Core,E,state(),['S20',null,null],[true,false,false]);a.deepEqual(r.hits,['S20','MISS','MISS']);a.deepEqual(r.assumed,[2,3]);
 s=state('shanghai');r=S.resolve(Core,E,s,['S1','D1','T1'],[true,true,true]);a.equal(r.p.next.current.pent[0],12);
 s=state('clock');r=S.resolve(Core,E,s,['D1','D2','D3'],[true,true,true]);a.equal(r.p.next.current.clockTarget[0],4);
 s.current.clockTarget[0]=20;r=S.resolve(Core,E,s,['D20',null,null],[true,false,false]);a.equal(r.p.darts,1);a.equal(r.p.next.current.done[0],true);
 s=state('half');s.current.used=[18,18];s.current.halfScores=[20,20];r=S.resolve(Core,E,s,['D25','S25','MISS'],[true,true,true]);a.equal(r.p.next.current.halfScores[0],70);
 r=S.resolve(Core,E,s,[null,null,null],[true,true,true],true);a.equal(r.p.next.current.halfScores[0],10);
});

test('shared SEER terminal resolution applies consistently to Pentathlon without changing game rules',()=>{
 let s=state();s.current.remaining[0]=16;
 let r=S.resolve(Core,E,s,['D8',null,null],[true,true,false]);
 a.deepEqual(r.hits,['D8']);a.equal(r.p.darts,1);a.equal(r.p.next.status,'review');a.deepEqual(r.ignoredTrailing,[2]);
 r=S.resolve(Core,E,s,['D8','MISS','MISS'],[true,true,false]);a.deepEqual(r.hits,['D8']);a.equal(r.p.darts,1);
 a.equal(S.resolve(Core,E,s,['D8','S1',null],[true,true,false]),null);
 a.equal(S.resolve(Core,E,s,[null,'D8',null],[true,true,false]),null);
 s=state('clock');s.current.clockTarget[0]=20;r=S.resolve(Core,E,s,['D20',null,null],[true,true,false]);
 a.deepEqual(r.hits,['D20']);a.equal(r.p.next.current.used[0],1);
 s=state('half');a.equal(S.resolve(Core,E,s,['S20',null,null],[true,true,false]),null);
});
