const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Core=require('../seer-core'),S=require('../seer-local-special');
const sandbox={window:{}};vm.runInNewContext(fs.readFileSync('local-special-engine.js','utf8'),sandbox);
const E=sandbox.window.DartArenaLocalSpecial,init=game=>E.init({game,name1:'A',name2:'B',bestOf:1,starter:0});
const round=(s,hits,tracked=[true,true,true])=>S.resolve(Core,E,s,hits,tracked);
test('Cricket uses real dart order, ignores non-cricket segments and records bulls correctly',()=>{
 const s=init('cricket'),r=round(s,['T20','D25','T5']);
 a.equal(r.p.next.marks[0]['20'],3);a.equal(r.p.next.marks[0].B,2);a.equal(r.p.next.visits[0].marks,5);a.equal(r.p.next.visits[0].darts.length,3);a.equal(r.p.next.turn,1);a.equal(s.marks[0]['20'],0);
 const next=round(r.p.next,['T19','T19','MISS']).p.next;a.equal(next.scores[1],57);
 a.equal(round(s,['T20',null,'S19']),null);
});
test('Cricket early finish uses actual number of darts, not fabricated misses',()=>{
 const s=init('cricket');for(const t of E.TARGETS)s.marks[0][t]=3;s.marks[0]['20']=2;
 const out=round(s,['S20',null,null],[true,true,false]);a.equal(out.p.next.status,'finished');a.equal(out.p.darts,1);a.equal(out.p.next.visits[0].darts.length,1);
});
test('Half-It Standard target, halving and 41 use existing physical-dart rules',()=>{
 const s=init('half_standard');let r=round(s,['T13','D13','T20']);a.equal(r.p.next.scores[0],65);a.equal(r.p.next.visits[0].points,65);a.equal(s.scores[0],0);
 s.scores[0]=65;r=round(s,['S20','S20','MISS']);a.equal(r.p.next.scores[0],33);
 s.round[0]=9;r=round(s,['S20','S20','S1']);a.equal(r.p.next.scores[0],106);a.equal(r.p.next.visits[0].success,true);
 r=round(s,['D20','S1','MISS']);a.equal(r.p.next.scores[0],33);a.equal(r.p.next.visits[0].success,false);
});
test('Half-It DartCounter exact choice and color rules remain in existing engine',()=>{
 const s=init('half_dartcounter');s.round[0]=8;s.exactOptions=[60,90,121];s.exactChoice=90;
 let r=round(s,['T20','S20','S10']);a.equal(r.p.next.scores[0],90);a.equal(r.p.next.visits[0].choice,90);
 r=round(s,['T20','S20','S9']);a.equal(r.p.next.scores[0],0);
 s.round[0]=6;r=round(s,['S20','S1','T20']);a.equal(r.p.next.scores[0],81);
 s.round[0]=10;r=round(s,['S20','S18','S13']);a.equal(r.p.next.scores[0],51);
 a.equal(round(s,['T20',null,'S19']),null);
});
test('only the three authorized games are supported; no independent camera implementation',()=>{
 for(const g of ['sixty_one','jdc','chicago'])a.equal(S.supports(g),false);
 a.equal(round(init('jdc'),['S20','S20','S20']),null);
 const js=fs.readFileSync('local-special.js','utf8'),html=fs.readFileSync('local-special.html','utf8');
 a.match(js,/Core\.mountVisitPanel\(/);a.match(js,/DartArenaSeerAccount\?\.load\(/);a.match(html,/id="specialSeerMount" hidden/);
 a.doesNotMatch(js,/new SeerTrackingV2|createSocket\(/);
});
