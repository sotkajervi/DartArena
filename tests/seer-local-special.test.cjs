const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Core=require('../seer-core'),S=require('../seer-local-special');
const sandbox={window:{}};vm.runInNewContext(fs.readFileSync('local-h2h-engine.js','utf8'),sandbox);vm.runInNewContext(fs.readFileSync('local-special-engine.js','utf8'),sandbox);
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
test('all six authorized games are supported; no independent camera implementation',()=>{
 for(const g of ['cricket','half_standard','half_dartcounter','sixty_one','jdc','chicago'])a.equal(S.supports(g),true);
 a.equal(S.supports('unknown'),false);
 const js=fs.readFileSync('local-special.js','utf8'),html=fs.readFileSync('local-special.html','utf8');
 a.match(js,/Core\.mountVisitPanel\(/);a.match(js,/await \(w\.DartArenaSeerAccount\?\.loadPlayer\|\|w\.DartArenaSeerAccount\?\.load\)\?\.\(\)/);a.match(js,/await \(w\.DartArenaSeerAccount\.loadPlayer\|\|w\.DartArenaSeerAccount\.load\)\(\)/);a.match(html,/id="specialSeerMount" hidden/);
 a.doesNotMatch(js,/new SeerTrackingV2|createSocket\(/);
});

test('61 requires a legal ordered double-out; early checkout, bust and highscore use the original attempt engine',()=>{
 const s=init('sixty_one');
 let r=round(s,['T7','D20',null],[true,true,true]);
 a.equal(r.p.darts,2);a.equal(r.p.next.visits[0].hit,true);a.equal(r.p.next.target[0],66);a.equal(r.p.next.high61[0],61);a.equal(r.p.next.attempts[0],1);
 a.equal(s.target[0],61);a.equal(s.visits.length,0);
 for(const hits of [['T20','S1','MISS'],['T20','D1','MISS'],['T20','MISS','MISS'],['S20','S20','S20'],['T19','S4','MISS']]){
   r=round(s,hits);a.equal(r.p.next.visits[0].hit,false);a.equal(r.p.next.target[0],60);a.equal(r.p.next.high61[0],0);
 }
 r=round(s,['T20',null,null],[true,true,false]);a.equal(r.p.darts,1);a.equal(r.p.next.target[0],60);
 r=round(s,['T7',null,'D20']);a.equal(r,null);
 s.target[0]=50;r=round(s,['D25',null,null],[true,true,false]);a.equal(r.p.darts,1);a.equal(r.p.next.target[0],55);
 s.target[0]=170;r=round(s,['T20','T20','D25']);a.equal(r.p.next.high61[0],170);a.equal(r.p.next.target[0],170);
 s.paused=true;a.equal(round(s,['T20','T20','D25']),null);
});
test('61 existing timer, equal attempts and sudden death remain authoritative',()=>{
 let s=init('sixty_one');s.phaseStart=Date.now()-11*60000;
 s=round(s,['T7','D20',null],[true,true,false]).p.next;
 a.equal(E.tick(s),s); // opponent still owes an attempt
 s=round(s,['T20','MISS','MISS']).p.next;
 s=E.tick(s);a.equal(s.status,'finished');a.equal(s.winner,0);
 s=init('sixty_one');s.phaseStart=Date.now()-11*60000;s=E.tick(s);a.equal(s.sudden,true);
 s=round(s,['T7','D20',null],[true,true,false]).p.next;
 s=round(s,['T20','MISS','MISS']).p.next;a.equal(s.status,'finished');a.equal(s.winner,0);
});
test('JDC maps physical darts to Shanghai, ordered doubles, bull and final Shanghai using existing points engine',()=>{
 const s=init('jdc');
 let r=round(s,['S10','D10','T10']);a.equal(r.p.next.scores[0],160);a.equal(r.p.next.visits[0].bonus,true);
 r=round(s,['S10','D11','T10']);a.equal(r.p.next.scores[0],40);
 s.round[0]=7;r=round(s,['D1','D2','D3']);a.equal(r.p.next.scores[0],150);a.equal(r.p.next.round[0],10);
 r=round(s,['D2','D1','D3']);a.equal(r.p.next.scores[0],50);
 s.round[0]=25;r=round(s,['D19','D20','D25']);a.equal(r.p.next.scores[0],200);a.equal(r.p.next.round[0],28);
 r=round(s,['D19','D20','S25']);a.equal(r.p.next.scores[0],100);
 s.round[0]=28;r=round(s,['S15','D15','T15']);a.equal(r.p.next.scores[0],190);
 s.round[0]=33;s.round[1]=34;r=round(s,['S20','D20','T20']);a.equal(r.p.next.status,'finished');a.equal(r.p.next.scores[0],220);
 a.equal(round(s,['S20',null,'T20']),null);
});

test('Local JDC visits every Shanghai target and all doubles for both players, without skipping',()=>{
 for(const starter of [0,1]){
   let s=E.init({game:'jdc',name1:'A',name2:'B',bestOf:1,starter});
   const targets=[...Array.from({length:6},(_,i)=>({r:i+1,hits:['S'+(10+i),'D'+(10+i),'T'+(10+i)],points:6*(10+i)+100})),
     ...Array.from({length:7},(_,i)=>({r:7+3*i,hits:[0,1,2].map(j=>'D'+(3*i+j===20?25:3*i+j+1)),points:i===6?200:150})),
     ...Array.from({length:6},(_,i)=>({r:28+i,hits:['S'+(15+i),'D'+(15+i),'T'+(15+i)],points:6*(15+i)+100}))];
   let points=0;
   for(const t of targets){
     for(const p of [starter,1-starter]){
       a.equal(s.turn,p);a.equal(E.round(s),t.r);
       const result=round(s,t.hits);a.ok(result);
       a.equal(result.p.next.visits.at(-1).points,t.points);
       s=result.p.next;a.equal(s.scores[p],points+t.points);
     }
     points+=t.points;
   }
   a.equal(s.status,'finished');a.equal(s.winner,null);
   a.deepEqual(Array.from(s.round),[34,34]);a.deepEqual(Array.from(s.scores),[3380,3380]);
   for(const p of [0,1]){
     const visits=s.visits.filter(v=>v.player===p);
     a.equal(visits.length,19);a.equal(visits.reduce((n,v)=>n+v.codes.length,0),57);
   }
   const undone=E.undo(s);a.equal(undone.status,'playing');a.equal(E.round(undone),33);
 }
});

test('Chicago uses existing X01 ordered scoring and DIDO opening rule, including bull and bust',()=>{
 const s=init('chicago');
 let r=round(s,['T20','S20','T20']);a.equal(r.p.next.scores[0],301);a.equal(r.p.next.entered[0],false);
 r=round(s,['T20','D20','T20']);a.equal(r.p.next.scores[0],201);a.equal(r.p.next.entered[0],true);a.equal(r.p.score,100);
 r=round(s,['S20','S20','D25']);a.equal(r.p.next.scores[0],251);
 a.equal(round(s,['S20',null,'D20']),null);
 s.scores[0]=61;s.entered[0]=true;
 r=round(s,['T7','D20',null],[true,true,true]);a.equal(r.p.darts,2);a.equal(r.p.next.stage,2);a.equal(r.p.next.legs[0],1);a.equal(r.p.next.turn,1);a.deepEqual(Array.from(r.p.next.scores),[0,0]);
 r=round(s,['T20',null,null],[true,false,false]);a.equal(r.p.next.visits[0].bust,true);a.equal(r.p.next.scores[0],61);a.equal(r.p.darts,1);
 r=round(s,['T19','S4',null],[true,true,false]);a.equal(r.p.next.visits[0].bust,true);a.equal(r.p.next.scores[0],61);
});
test('Chicago uses existing Cricket adapter, retains early finish and switches to SIDO or ends 2–0',()=>{
 for(const sweep of [true,false]){
   let s=init('chicago');s.scores[0]=40;s.entered[0]=true;
   s=round(s,['D20',null,null],[true,false,false]).p.next;a.equal(s.stage,2);
   const winner=sweep?0:1;s.turn=winner;
   for(const t of E.TARGETS)s.marks[winner][t]=3;s.marks[winner]['20']=2;
   const r=round(s,['S20',null,null],[true,true,false]);a.equal(r.p.darts,1);
   s=r.p.next;
   if(sweep){a.equal(s.status,'finished');a.equal(s.winner,0);a.deepEqual(Array.from(s.legs),[2,0]);continue}
   a.equal(s.stage,3);a.equal(s.turn,0);a.deepEqual(Array.from(s.scores),[501,501]);
   s=round(s,['T20','T20','T20']).p.next;a.equal(s.scores[0],321);
   s.turn=0;s.scores[0]=50;
   s=round(s,['D25',null,null],[true,false,false]).p.next;a.equal(s.status,'finished');a.equal(s.winner,0);a.deepEqual(Array.from(s.legs),[2,1]);
   const undo=E.undo(s);a.equal(undo.stage,3);a.equal(undo.scores[0],50);
 }
});

test('Chicago live rest reuses X01 preview and does not change committed scores',()=>{
 const s=init('chicago'),preview=(hits,tracked=[true,true,true])=>S.previewX01(E,s,hits,tracked);
 a.deepEqual(preview(['T20','D20','T20']),{total:100,rest:201,kind:'score'});
 a.deepEqual(preview(['T20','S20','T20']),{total:0,rest:301,kind:'score'});
 a.deepEqual(preview(['T20',null,'D20']),{total:40,rest:null,kind:'unknown'});
 a.deepEqual(preview(['T20',null,null],[true,false,false]),{total:0,rest:301,kind:'score'});
 s.entered[0]=true;s.scores[0]=76;
 a.deepEqual(preview(['S5','T13','D16']),{total:76,rest:0,kind:'checkout'});
 a.deepEqual(preview(['S5','T13',null],[true,true,false]),{total:44,rest:32,kind:'score'});
 a.deepEqual(preview(['T20','S16',null],[true,true,false]),{total:76,rest:76,kind:'bust'});
 a.deepEqual(preview(['S5',null,'D16']),{total:37,rest:null,kind:'unknown'});
 a.equal(s.scores[0],76);a.equal(s.visits.length,0);
 s.stage=2;a.equal(preview(['T20','T20','T20']),null);
 s.stage=3;s.scores[0]=501;a.deepEqual(preview(['T20','T20','T20']),{total:180,rest:321,kind:'score'});
 s.status='finished';a.equal(preview(['T20','T20','T20']),null);
});
