const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const V1=require('../seer-visit'), V2=require('../seer-tracking-v2');
const hit=(Cam,darts,dx,dy,base_score,multiplier=1)=>({Cam,darts,dx,dy,base_score,multiplier,score:base_score*multiplier});
const across=(n,x,y,base,m=1)=>[0,1,2,3].map(Cam=>hit(Cam,n,x+Cam*80,y+Cam*40,base,m));
const frame=(throwId,observations)=>({throwId,calibrationId:'c',calibrationError:false,observations});
const selected=v=>[1,2,3].map(n=>v.darts.has(n)?V1.selected(v.darts.get(n)):null);
const empty=()=>[0,1,2,3].map(Cam=>hit(Cam,1,0,0,0));
test('physical ordering survives slot permutations, ghosts and an actual dart in slot four',()=>{
 const v=new V2(),a=across(1,100,100,5,3),b=across(2,300,300,19),c=across(3,500,500,18);
 v.receive(frame('a',a));v.receive(frame('b',[...b.map(o=>({...o,darts:1})),...a.map(o=>({...o,darts:2})),hit(0,3,900,900,3)]));
 v.receive(frame('c',[...c.map(o=>({...o,darts:1})),...b.filter(o=>o.Cam!==1).map(o=>({...o,darts:2})),...a.map(o=>({...o,darts:4})),hit(0,3,900,900,3)]));
 assert.deepEqual(selected(v),['T5','S19','S18']);assert.equal(v.total,52);
 v.receive(frame('d',across(4,800,800,20,3)));assert.equal(v.darts.size,3);assert.equal(v.total,52);
});
test('two distinct same-sector darts, repeated snapshots and duplicate close observations',()=>{
 const v=new V2(),a=across(1,100,100,20),b=across(2,140,140,20);
 v.receive(frame('a',a));v.receive(frame('a2',a));assert.equal(v.darts.size,1);
 v.receive(frame('b',[...a,...b]));assert.deepEqual(selected(v),['S20','S20',null]);
 v.receive(frame('b2',[...a,...b,...b.map(o=>({...o,dx:o.dx+1,darts:4}))]));assert.equal(v.darts.size,2);
});
test('two versus two is unresolved, missing detection can be corrected, correction freezes visit',()=>{
 const v=new V2();v.receive(frame('a',across(1,100,100,5).map(o=>o.Cam<2?o:{...o,score:20,base_score:20})));
 assert.equal(selected(v)[0],null);assert.ok(v.correct(1,'S5'));assert.ok(v.correct(2,'MISS'));assert.ok(v.correct(3,'S19'));assert.equal(v.total,24);
 v.receive(frame('b',across(1,300,300,20,3)));assert.equal(v.total,24);assert.equal(v.correct(4,'S20'),false);
});
test('removal requires two empty frames and quiet interval; ghost S5 resets guard',()=>{
 const v=new V2();v.receive(frame('a',across(1,100,100,20)),{at:0});v.confirm();
 v.receive(frame('e1',empty()),{at:100});v.receive(frame('e2',empty()),{at:200});
 v.remove(300);assert.equal(v.awaitEmpty,true);assert.equal(v.ready(300),false);
 v.receive(frame('ghost',across(1,500,500,5)),{at:734});assert.equal(v.darts.size,0);
 v.receive(frame('e3',empty()),{at:843});assert.equal(v.ready(2000),false);
 v.receive(frame('e4',empty()),{at:1056});assert.equal(v.ready(1733),false);assert.equal(v.ready(1734),true);
 assert.equal(v.receive(frame('a',across(1,100,100,20)),{at:2000}),false);
 v.receive(frame('new',across(1,300,300,19)),{at:2001});assert.equal(v.total,19);assert.equal(v.awaitEmpty,false);
});
test('empty evidence before removal can rearm without further empty messages',()=>{
 const v=new V2();v.receive(frame('a',across(1,100,100,20)),{at:0});v.confirm();
 v.receive(frame('e1',empty()),{at:100});v.receive(frame('e2',empty()),{at:200});v.remove(300);
 assert.equal(v.ready(1299),false);assert.equal(v.ready(1300),true);
 v.receive(frame('b',across(1,300,300,19)),{at:1400});assert.equal(v.total,19);
});
test('three single camera candidates permit 2:1 majority or unresolved slot',()=>{
 const v=new V2(),a=across(1,100,100,20);v.receive(frame('a',a));
 const b=across(2,300,300,5).slice(0,3).map(o=>o.Cam===2?{...o,base_score:1,score:1}:o);
 v.receive(frame('b',[...a,...b]));assert.deepEqual(selected(v),['S20','S5',null]);
 const c=across(3,500,500,18).slice(0,3).map(o=>({...o,base_score:18+o.Cam,score:18+o.Cam}));
 v.receive(frame('c',[...a,...b,...c]));assert.equal(v.darts.size,3);assert.equal(selected(v)[2],null);
});
test('calibration changes block automatic suggestions and one camera cannot create a dart',()=>{
 const v=new V2();v.receive(frame('a',[hit(0,1,100,100,20)]));assert.equal(v.darts.size,0);
 v.receive(frame('b',across(1,100,100,20)));assert.equal(v.total,20);
 v.receive({...frame('c',across(1,100,100,20)),calibrationId:'new'});assert.equal(v.total,0);assert.equal(v.closed,true);
});
test('V2 page is owner-only via existing guarded controller; V1 is unchanged in selection',()=>{
 const html=fs.readFileSync('owner-seer-v2.html','utf8'), v1=fs.readFileSync('owner-seer-test.html','utf8'), js=fs.readFileSync('owner-seer-test.js','utf8');
 assert.match(html,/data-seer-version="2"/);assert.match(html,/seer-tracking-v2\.js[^\n]+\n\s*<script src="dartarena-dialog\.js[^\n]+\n\s*<script src="seer-calibration-status\.js[^<]+<\/script>\s*<script src="owner-seer-test\.js/);
 assert.doesNotMatch(v1,/seer-tracking-v2/);assert.match(js,/db\.rpc\('is_owner'\)/);assert.match(js,/if \(!owner\) return;/);
 assert.match(js,/record\.proposal =/);assert.match(js,/record\.confirmation = raw/);
});

test('SEER negative miss is a real first dart, not an empty camera slot',()=>{
 const v=new V2(),miss=across(1,200,326,-1),a=across(2,400,300,17),b=across(3,600,500,5);
 v.receive(frame('m',miss)); assert.deepEqual(selected(v),['MISS',null,null]);
 v.receive(frame('a',[...miss,...a]));v.receive(frame('b',[...miss,...a,...b]));
 assert.deepEqual(selected(v),['MISS','S17','S5']);assert.equal(v.total,22);
 assert.equal(V2.hit({...miss[0],dx:0,dy:0}),null);
 assert.equal(V2.hit({...miss[0],score:-2,base_score:-2}),null);
 assert.equal(V1.hit(miss[0]),null);
});
test('normalize 50 x 1 inner bull alongside conventional 25 x 2 and outer bull',()=>{
 const v=new V2(),a=across(1,100,100,50).map(o=>o.Cam===2?{...o,base_score:25,multiplier:2}:o);
 v.receive(frame('a',a)); assert.equal(selected(v)[0],'D25');assert.equal(v.total,50);
 const b=across(2,300,300,25);v.receive(frame('b',[...a,...b]));
 assert.deepEqual(selected(v),['D25','S25',null]);assert.equal(v.total,75);
 assert.equal(V2.hit({...a[0],multiplier:2}),null);
 assert.equal(V2.hit({...a[0],dx:0,dy:0}),null);
});
test('manual empty-board override is explicit, waits for quiet and retains duplicate protection',()=>{
 const v=new V2();v.receive(frame('a',across(1,100,100,20)),{at:0});v.confirm();v.remove(100);
 assert.equal(v.manualRearm(3099),false);
 v.receive(frame('ghost',across(1,500,500,5)),{at:534});
 assert.equal(v.darts.size,0);assert.equal(v.manualRearm(3533),false);
 assert.equal(v.manualRearm(3534),true);assert.equal(v.awaitEmpty,false);
 assert.equal(v.manualRearm(4000),false);
 assert.equal(v.receive(frame('ghost',across(1,500,500,5)),{at:4000}),false);
 v.receive(frame('next',across(1,300,300,19)),{at:4001});assert.equal(v.total,19);
});
test('manual override is only on V2 and logged after owner and socket checks',()=>{
 const h=fs.readFileSync('owner-seer-v2.html','utf8'),v1=fs.readFileSync('owner-seer-test.html','utf8'),js=fs.readFileSync('owner-seer-test.js','utf8');
 assert.match(h,/id="seerManualRearm"[^>]*hidden disabled/);assert.doesNotMatch(v1,/seerManualRearm/);
 assert.match(js,/if \(!owner \|\| !socket \|\| !visit\.canManualRearm\(\) \|\| !window\.DartArenaDialog\?\.confirm\) return;/);
 assert.match(js,/await window\.DartArenaDialog\.confirm\(/);
 assert.match(js,/if \(!ok \|\| !owner \|\| socket!==connection \|\| visit!==expected \|\| authCheck!==epoch \|\| !visit\.canManualRearm\(\) \|\| !visit\.manualRearm\(\)\) return;\s*addEvent\('manual_rearm', null\)/);
});

test('fresh startup accepts one complete empty frame after quiet, never silence, stale or partial observations',()=>{
 const v=new V2();v.remove(100);
 assert.equal(v.startupRearm(5000),false);
 v.receive(frame('first',empty()),{at:200});
 assert.equal(v.ready(5000),false);assert.equal(v.startupRearm(1199),false);
 assert.equal(v.startupRearm(1200),true);assert.equal(v.awaitEmpty,false);
 v.receive(frame('dart',across(1,100,100,20)),{at:1300});assert.equal(v.total,20);
 const stale=new V2();stale.remove(0);stale.receive(frame('old',across(1,100,100,20)),{at:100});stale.receive(frame('empty',empty()),{at:200});
 assert.equal(stale.startupRearm(5000),false);assert.equal(stale.ready(5000),false);
 stale.receive(frame('empty2',empty()),{at:600});assert.equal(stale.ready(5000),true);
 const partial=new V2();partial.remove(0);partial.receive(frame('partial',empty().slice(0,3)),{at:200});assert.equal(partial.startupRearm(5000),false);
 const interrupted=new V2();interrupted.remove(0);interrupted.receive(frame('e',empty()),{at:100});interrupted.receive(frame('ghost',across(1,100,100,20)),{at:500});assert.equal(interrupted.startupRearm(5000),false);
});

test('late full startup snapshot from physical 170 log can arm after 500ms without another score',()=>{
 const Core=require('../seer-core'),v=Core.createTracker(V2),start=Date.parse('2026-12-05T10:04:45.899Z'),at=Date.parse('2026-12-05T10:04:59.797Z');
 v.remove(start);assert.equal(Core.tryStartupRearm(v,true,at-1),false);
 const obs=[0,1,2,3].flatMap(Cam=>[1,2,3].map(darts=>hit(Cam,darts,0,0,0)));
 v.receive(frame('id-1',obs),{at});
 assert.equal(v.startupEmptyAt,at);
 assert.equal(Core.tryStartupRearm(v,false,at+500),false);
 assert.equal(Core.tryStartupRearm(v,true,at+499),false);
 assert.equal(Core.tryStartupRearm(v,true,at+500),true);
 assert.equal(v.awaitEmpty,false);
 v.receive(frame('next',across(1,100,100,19)),{at:at+1000});assert.equal(v.total,19);
});
test('dedicated startup deadline requires verified evidence and cancels on nonempty or changed tracker',async()=>{
 const Core=require('../seer-core');let v=Core.createTracker(V2),armed=0,allowed=true;
 const w=Core.createStartupWatch({tracker:()=>v,eligible:()=>allowed,finish:()=>armed++});
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 v.remove(Date.now()-2000);w.sync();await pause(50);assert.equal(armed,0);
 v.receive(frame('e',empty()));w.sync();await pause(100);
 v.receive(frame('ghost',across(1,100,100,19)));w.sync();await pause(550);assert.equal(armed,0);
 v=Core.createTracker(V2);v.remove(Date.now()-2000);v.receive(frame('e2',empty()));w.sync();
 await pause(650);assert.equal(armed,1);assert.equal(v.awaitEmpty,false);
 w.cancel();
});

test('local X01: real 501 log seq 79,81,82 resolves stable T12 plurality, preserves 2:2 on third dart',()=>{
 const Core=require('../seer-core'),v=Core.createTracker(V2,{stablePlurality:true}),legacy=Core.createTracker(V2);
 const frames=[
 [[0,866,451,12,1],[0,834,487,5,3],[1,494,613,5,3],[2,419,394,5,3],[3,747,330,5,3]],
 [[0,834,488,5,3],[0,864,452,12,1],[1,495,612,5,3],[1,534,615,12,3],[2,419,394,5,3],[2,409,408,12,3],[3,746,330,5,3],[3,720,326,5,3]],
 [[0,644,429,5,1],[0,834,487,5,3],[0,864,452,12,1],[1,593,476,12,1],[1,495,612,5,3],[1,534,615,12,3],[2,570,436,12,1],[2,419,394,5,3],[2,410,410,12,3],[3,746,330,5,3],[3,685,414,5,1]]
 ];
 for(const [i,obs] of frames.entries()){
  const f=frame('real-'+i,obs.map(([cam,x,y,b,m],n)=>hit(cam,n+1,x,y,b,m)));
  v.receive(f);legacy.receive(f);
  if(i===1)assert.equal(Core.select(v.darts.get(2),V1),null);
 }
 assert.deepEqual([1,2,3].map(n=>Core.select(v.darts.get(n),V1)),['T5','T12',null]);
 assert.equal(v.darts.get(2).lockedHit,undefined);
 assert.equal(Core.select(legacy.darts.get(2),V1),null);
});
test('stable plurality never resolves a repeated 2:2 tie or a single-camera detection',()=>{
 const Core=require('../seer-core'),v=Core.createTracker(V2,{stablePlurality:true});
 const tie=across(1,100,100,20).map(o=>o.Cam<2?o:{...o,score:60,multiplier:3});
 v.receive(frame('tie1',tie));v.receive(frame('tie2',tie));v.receive(frame('tie3',tie));
 assert.equal(Core.select(v.darts.get(1),V1),null);
 const one=Core.createTracker(V2,{stablePlurality:true});
 one.receive(frame('one1',[hit(0,1,100,100,20)]));one.receive(frame('one2',[hit(0,1,100,100,20)]));
 assert.equal(one.darts.size,0);
});

const {test:anchoredTest}=require('node:test'),anchoredAssert=require('node:assert/strict');

// Dec 9 physical log 105–111 and 138–140: two established darts and
// a third ambiguous dart, later isolated with unanimous four-camera evidence.
function anchoredRemovalFixture(){
 const Core=require('../seer-core'),V=require('../seer-visit'),T=require('../seer-tracking-v2');
 const make=(id,groups)=>({throwId:String(id),calibrationId:'c',observations:groups.flatMap((g,Cam)=>g.map(([score,dx,dy,multiplier=1])=>({Cam,score,dx,dy,multiplier,base_score:score/multiplier,c:150})))});
 const tr=Core.createTracker(T,{stablePlurality:true});
 const frames=[
 [105,[[[20,848,572]],[[20,384,613]],[[20,434,343]],[[20,825,326]]]],
 [107,[[[60,804,530,3],[20,846,572],[15,810,530,3]],[[60,443,582,3],[20,382,614]],[[20,434,343],[60,457,364,3]],[[20,824,327],[60,792,338,3]]]],
 [109,[[[60,804,530,3],[20,810,544],[20,848,572],[5,842,513]],[[60,442,580,3],[20,424,587],[60,418,540,3],[20,384,614]],[[20,435,343],[60,457,364,3]],[[20,824,328],[60,792,336,3],[60,804,337,3]]]],
 [111,[[[60,804,530,3],[20,848,572],[20,810,542],[5,843,514]],[[60,442,580,3],[20,426,588],[20,384,614],[60,418,540,3]],[[20,434,343],[60,457,364,3]],[[20,824,328],[60,804,337,3],[60,792,337,3]]]]
 ];
 for(const [id,g] of frames)tr.receive(make(id,g));
 tr.confirm();
 const a=make(138,[[[20,812,545]],[[20,424,586]],[[20,455,357]],[[20,805,337]]]);
 const b=make(140,[[[20,810,546]],[[20,424,588]],[[20,455,356]],[[20,805,337]]]);
 return {Core,V,tr,a,b};
}

anchoredTest('Dec 9 physical log: existing unresolved S20 recovers during removal with stable independent evidence',()=>{
 const {Core,V,tr,a,b}=anchoredRemovalFixture(),overrides=[null,null,null];
 anchoredAssert.deepEqual([1,2,3].map(n=>Core.select(tr.darts.get(n),V)),['S20','T20',null]);
 anchoredAssert.equal(Core.recoverUnresolvedDuringRemoval(tr,a,overrides),null);
 const result=Core.recoverUnresolvedDuringRemoval(tr,b,overrides);
 anchoredAssert.equal(result?.hit,'S20');anchoredAssert.equal(result?.dart,3);
 anchoredAssert.deepEqual([1,2,3].map(n=>Core.select(tr.darts.get(n),V)),['S20','T20','S20']);
 anchoredAssert.equal(tr.darts.size,3);
});
anchoredTest('removal refinement cannot invent missing slots or overwrite player corrections or cross calibration',()=>{
 const {Core,V,tr,a,b}=anchoredRemovalFixture(),none=[null,null,null];
 anchoredAssert.equal(Core.recoverUnresolvedDuringRemoval(tr,a,[null,null,'S5']),null);
 anchoredAssert.equal(Core.recoverUnresolvedDuringRemoval(tr,b,[null,null,'S5']),null);
 anchoredAssert.equal(Core.recoverUnresolvedDuringRemoval(tr,a,none),null);
 anchoredAssert.equal(Core.recoverUnresolvedDuringRemoval(tr,{...b,calibrationId:'new'},none),null);
 anchoredAssert.equal(Core.select(tr.darts.get(3),V),null);
 tr.darts.delete(3);
 anchoredAssert.equal(Core.recoverUnresolvedDuringRemoval(tr,a,none),null);
 anchoredAssert.equal(Core.recoverUnresolvedDuringRemoval(tr,b,none),null);
 anchoredAssert.equal(tr.darts.size,2);
});


function clusteredSlotFixture(){
 const Core=require('../seer-core'),Visit=require('../seer-visit'),Tracker=require('../seer-tracking-v2');
 const make=(id,groups)=>({throwId:String(id),calibrationId:'c',observations:groups.flatMap((g,Cam)=>g.map(([score,dx,dy,multiplier=1])=>({Cam,score,dx,dy,multiplier,base_score:score/multiplier,c:150})))});
 // Dec 9 live log seq 789, 791, 794: second S20 missed in a tight group.
 const frames=[
 [789,[[[20,763,535]],[[20,446,556]],[[20,488,363]],[[1,797,356]]]],
 [791,[[[20,767,522],[20,740,554]],[[20,445,557]],[[20,488,364],[60,512,349,3]],[[18,822,374],[1,797,356]]]],
 [794,[[[20,822,546],[20,740,552]],[[20,447,558],[20,422,598]],[[20,444,356],[20,488,362],[60,512,349,3]],[[18,822,373],[1,797,356]]]]
 ].map(([id,g])=>make(id,g));
 const tr=Core.createTracker(Tracker,{stablePlurality:true});
 return {tr,frames,Core,Visit,make};
}

const clusteredAssert=require('node:assert/strict');
const {test:clusteredTest}=require('node:test');
clusteredTest('Dec 9 clustered dart: preserve physical second slot without guessing its value',()=>{
 const {tr,frames,Core,Visit}=clusteredSlotFixture();
 const hits=()=>[1,2,3].map(n=>Core.select(tr.darts.get(n),Visit));
 tr.receive(frames[0]);clusteredAssert.deepEqual(hits(),['S20',null,null]);
 tr.receive(frames[1]);clusteredAssert.equal(tr.darts.size,2);
 clusteredAssert.deepEqual(hits(),['S20',null,null]);
 tr.receive(frames[2]);clusteredAssert.equal(tr.darts.size,3);
 clusteredAssert.deepEqual(hits(),['S20',null,'S20']);
 clusteredAssert.equal(Core.resolveVisit(hits(),[true,true,true],false,()=>({darts:3,score:40})),null);
});
clusteredTest('clustered fallback requires three separated camera pairs and never resolves a weak second dart',()=>{
 const {tr,frames,Core,Visit}=clusteredSlotFixture();
 tr.receive(frames[0]);
 const weak={...frames[1],observations:frames[1].observations.filter(o=>!(o.Cam===3&&o.score===18))};
 tr.receive(weak);clusteredAssert.equal(tr.darts.size,1);
 clusteredAssert.equal(Core.select(tr.darts.get(1),Visit),'S20');
});


 // Real Dec 9 log, 05:35:18 UTC export, seq 278,280,282,294,296:
 // T20, unresolved T5, S5; fourth camera reports T20 instead of T5.
 function threeViewRemovalFixture(){
   const Core=require('../seer-core'),v=Core.createTracker(V2,{stablePlurality:true});
   const frames=[
     [278,[[0,761,558,20,3],[1,414,550,20,3],[2,494,350,20,3],[3,823,358,1,3]]],
     [280,[[0,761,558,20,3],[1,436,567,20,3],[1,467,588,5,3],[2,448,374,5,3],[2,494,349,20,3],[3,824,358,1,3],[3,772,338,20,3]]],
     [282,[[0,746,487,5,1],[0,761,558,20,3],[1,512,546,5,1],[1,468,587,5,3],[1,439,568,20,3],[2,489,391,5,1],[2,448,374,5,3],[2,495,349,20,3],[3,824,358,1,3],[3,772,337,20,3],[3,748,361,20,1]]],
     [294,[[0,808,515,5,3],[1,467,588,5,3],[2,448,374,5,3],[3,772,338,20,3]]],
     [296,[[0,808,516,5,3],[1,468,588,5,3],[2,448,374,5,3],[3,772,338,20,3]]]
   ].map(([id,obs])=>frame(String(id),obs.map(([cam,x,y,b,m],i)=>hit(cam,i+1,x,y,b,m))));
   for(const f of frames.slice(0,3))v.receive(f);
   v.confirm();
   return {Core,v,a:frames[3],b:frames[4],none:[null,null,null],hits:()=>[1,2,3].map(n=>Core.select(v.darts.get(n),V1))};
 }
 test('Dec 9 real log: stable three-view recovery of existing unresolved T5 with one disagreeing camera',()=>{
   const {Core,v,a,b,none,hits}=threeViewRemovalFixture();
   assert.deepEqual(hits(),['T20',null,'S5']);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,none),null);
   const result=Core.recoverUnresolvedDuringRemoval(v,b,none);
   assert.equal(result?.hit,'T5');assert.equal(result?.dart,2);
   assert.equal(result?.mode,'anchored_removal_three_view');
   assert.deepEqual(hits(),['T20','T5','S5']);assert.equal(v.total,80);
 });
 test('three-view recovery rejects two-two, changed camera majority, duplicate captures and new calibration',()=>{
   const {Core,v,a,b,none,hits}=threeViewRemovalFixture();
   const changed=(f,cam,base,multiplier)=>({...f,observations:f.observations.map(o=>o.Cam===cam?{...o,base_score:base,multiplier,score:base*multiplier}:o)});
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,changed(b,0,20,3),none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,changed(changed(b,0,20,3),3,5,3),none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,{...b,calibrationId:'new'},none),null);
   assert.deepEqual(hits(),['T20',null,'S5']);
 });
 test('three-view recovery requires history, cannot create a slot, overwrite manual correction or survive empty board',()=>{
   let {Core,v,a,b,none,hits}=threeViewRemovalFixture();
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,none),null);
   v.receive(frame('empty',empty()));
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,b,none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,[null,'S1',null]),null);
   ({Core,v,a,b,none,hits}=threeViewRemovalFixture());
   v.recoveryFrames=v.recoveryFrames.slice(-1);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,b,none),null);
   assert.deepEqual(hits(),['T20',null,'S5']);
   ({Core,v,a,b,none,hits}=threeViewRemovalFixture());
   v.darts.delete(2);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,a,none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,b,none),null);
   assert.equal(v.darts.size,2);
 });


 // Dec 9 live log 06:52:55 UTC export, seq 579,581,584,586,595,597,599.
 // Third T20 is next to first T20. S20 has only two agreeing anchored views.
 function closePairFixture(){
   const Core=require('../seer-core'),v=Core.createTracker(V2,{stablePlurality:true});
   const frames=[
     [579,[[0,754,557,20,3],[0,796,518,5,3],[1,414,545,20,3],[2,501,348,20,3],[3,824,361,1,3]]],
     [581,[[0,754,556,20,3],[1,414,544,20,3],[2,501,348,20,3],[3,824,360,1,3]]],
     [584,[[0,754,556,20,3],[0,778,588,20,1],[1,414,544,20,3],[1,373,560,20,1],[2,501,348,20,3],[3,824,360,1,3],[3,854,354,18,1]]],
     [586,[[0,756,556,20,3],[0,802,489,5,1],[0,776,588,20,1],[1,415,546,20,3],[1,374,560,20,1],[1,420,545,20,3],[2,493,348,20,3],[2,501,349,20,3],[3,818,357,1,3],[3,853,354,18,1],[3,824,360,1,3]]],
     [595,[[0,760,553,20,3],[1,420,550,20,3],[2,494,352,20,3],[3,818,357,1,3]]],
     [597,[[0,761,552,20,3],[1,420,550,20,3],[2,494,352,20,3],[3,818,357,1,3]]],
     [599,[[0,760,551,20,3],[1,420,550,20,3],[2,494,351,20,3],[3,818,357,1,3]]]
   ].map(([id,obs])=>frame(String(id),obs.map(([cam,x,y,b,m],i)=>hit(cam,i+1,x,y,b,m))));
   for(const f of frames.slice(0,4))v.receive(f);
   v.confirm();
   return {Core,v,frames:frames.slice(4),none:[null,null,null],hits:()=>[1,2,3].map(n=>Core.select(v.darts.get(n),V1))};
 }
 test('Dec 9 close T20 pair: use three co-visible camera witnesses and three stable singleton frames',()=>{
   const {Core,v,frames,none,hits}=closePairFixture();
   assert.deepEqual(hits(),['T20','S20',null]);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,frames[0],none),null);
   assert.equal(Core.recoverUnresolvedDuringRemoval(v,frames[1],none),null);
   const r=Core.recoverUnresolvedDuringRemoval(v,frames[2],none);
   assert.equal(r?.mode,'close_pair_removal');assert.equal(r?.dart,3);assert.equal(r?.hit,'T20');
   assert.deepEqual(hits(),['T20','S20','T20']);
   assert.equal(v.total,140);
 });
 test('close pair: remaining already scored dart must not be counted twice',()=>{
   const {Core,v,frames,none,hits}=closePairFixture();
   for(const [i,f] of frames.entries()){
     const original={...f,observations:f.observations.map(o=>({...o,...v.darts.get(1).anchors.get(o.Cam)}))};
     assert.equal(Core.recoverUnresolvedDuringRemoval(v,original,none),null);
   }
   assert.deepEqual(hits(),['T20','S20',null]);
 });
 test('close pair: missing origin, insufficient views, duplicate, empty or calibration change blocks recovery',()=>{
   let {Core,v,frames,none,hits}=closePairFixture();
   const rec=f=>Core.recoverUnresolvedDuringRemoval(v,f,none);
   assert.equal(rec(frames[0]),null);assert.equal(rec(frames[0]),null);
   assert.equal(rec(frames[1]),null);assert.equal(rec(frames[2]),null);
   assert.equal(hits()[2],null);
   ({Core,v,frames,none,hits}=closePairFixture());
   v.recoveryFrames=v.recoveryFrames.filter(f=>f.id!=='586');
   for(const f of frames)assert.equal(rec(f),null);
   ({Core,v,frames,none,hits}=closePairFixture());
   assert.equal(rec(frames[0]),null);assert.equal(rec(frames[1]),null);
   v.receive(frame('e',empty()));
   assert.equal(rec(frames[2]),null);
   assert.equal(hits()[2],null);
   ({Core,v,frames,none,hits}=closePairFixture());
   assert.equal(rec(frames[0]),null);assert.equal(rec(frames[1]),null);
   assert.equal(rec({...frames[2],calibrationId:'new'}),null);
   assert.equal(hits()[2],null);
   ({Core,v,frames,none,hits}=closePairFixture());
   for(const f of frames)assert.equal(rec({...f,observations:f.observations.filter(o=>o.Cam!==2)}),null);
   assert.equal(hits()[2],null);
 });
