const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),V=require('../seer-visit'),S=require('../seer-live-501');
const ctx={window:{}};
vm.runInNewContext(fs.readFileSync(require.resolve('../local-h2h-engine.js'),'utf8'),ctx);
const E=ctx.window.DartArenaLocalH2HEngine;
test('three darts auto score; missing does not become zero',()=>{a.equal(S.proposal(501,['T20','T20','S20']).score,140);a.equal(S.proposal(501,['T20',null,'S20']),null);a.equal(S.proposal(501,['MISS','MISS','MISS']).score,0)});
test('early double checkout, bull, single out, overshoot and rest one',()=>{for(const [rest,hit,kind] of [[50,'D25','checkout'],[20,'S20','bust'],[20,'S19','bust'],[20,'T20','bust']]){const p=S.proposal(rest,[hit,null,null]);a.equal(p.kind,kind);a.equal(p.darts,1)}a.equal(S.proposal(50,['D25','S20',null]),null)});
test('existing engine receives actual early checkout darts',()=>{const s=E.setup({name1:'A',name2:'B',format:501,mode:'legs',bestOf:1,starter:0});s.scores[0]=50;const p=S.proposal(50,['D25',null,null]);const next=E.submit(s,p.score,p.options);a.equal(next.status,'finished');a.equal(next.visits[0].darts,1)});
test('low-evidence singleton is not auto-scored, explicit correction stays separate',()=>{const d={hits:['S20'],corrected:null,anchors:new Map([[0,{hit:'S20'}],[1,{hit:'S5'}]])};a.equal(S.select(d,V),null);d.anchors.set(2,{hit:'S20'});a.equal(S.select(d,V),'S20');d.calibrationError=true;a.equal(S.select(d,V),null)});
test('profile owner gate and opt-in; no board ID in public player data or match state',()=>{const a1=fs.readFileSync('seer-account.js','utf8'),h=fs.readFileSync('local-head-to-head.html','utf8'),j=fs.readFileSync('local-h2h.js','utf8');a.match(a1,/db\.rpc\('is_owner'\)/);a.match(a1,/auth\.updateUser\(\{data:/);a.match(a1,/get\('id'\)!==a.userId/);a.match(h,/id="seer501Setup"[^>]*hidden/);a.match(j,/if\(!simulation&&\$\('seer501Setup'\)\)/);a.doesNotMatch(j,/seer_board_id/)});

test('removal fills only undetected slots, preserves tracked uncertainty and early checkout',()=>{
 const r=S.removedVisit(501,['T19',null,null],[true,false,false]);a.equal(r.p.score,57);a.deepEqual(r.hits,['T19','MISS','MISS']);a.deepEqual(r.assumed,[2,3]);
 a.equal(S.removedVisit(501,['T19',null,null],[true,true,false]),null);
 const zero=S.removedVisit(501,[null,null,null],[false,false,false]);a.equal(zero.p.score,0);a.deepEqual(zero.assumed,[1,2,3]);
 const out=S.removedVisit(50,['D25',null,null],[true,false,false]);a.equal(out.p.kind,'checkout');a.equal(out.p.darts,1);
 a.equal(S.removedVisit(50,['D25','S20',null],[true,true,false]),null);
});

test('off-board raw frames: distinguish occupied miss-only board from empty board and scoring conflicts',()=>{
 const miss=(Cam,dx,dy)=>({Cam,dx,dy,score:-1,base_score:-1,multiplier:1});
 // Actual coordinates from live log event 34; duplicate candidates are not independent cameras.
 const frame={observations:[miss(1,556,876),miss(1,335,846),miss(2,198,421),miss(3,692,248),miss(3,700,246)]};
 a.deepEqual(S.missEvidence(frame),{cameras:3,other:false});
 a.deepEqual(S.missEvidence({observations:[miss(1,556,876),miss(1,335,846)]}),{cameras:1,other:false});
 a.deepEqual(S.missEvidence({observations:[0,1,2,3].map(Cam=>({Cam,dx:0,dy:0,score:0}))}),{cameras:0,other:false});
 a.equal(S.missEvidence({observations:[...frame.observations,{Cam:0,dx:50,dy:60,score:9}]}).other,true);
 const r=S.removedVisit(18,[null,null,null],[true,true,true],true);
 a.equal(r.p.score,0);a.deepEqual(r.hits,['MISS','MISS','MISS']);a.deepEqual(r.assumed,[1,2,3]);
 a.equal(S.removedVisit(18,[null,null,null],[true,true,true],false),null);
 a.equal(S.removedVisit(18,['D9',null,null],[true,true,true],true),null);
});

test('all local X01 formats use existing engine; 301 DIDO supported',()=>{
 for(const f of [170,'170',301,'301',501,'501',1001,'1001'])a.equal(S.supportsFormat(f),true);
 for(const f of [201,701,null,undefined])a.equal(S.supportsFormat(f),false);
 a.equal(S.supportsMatch({format:170,doubleIn:true}),false);
 a.equal(S.supportsMatch({format:301,doubleIn:true}),true);
 const s=E.setup({name1:'A',name2:'B',format:170,mode:'legs',bestOf:1,starter:0});
 const out=S.removedVisit(170,['T20','T20','D25'],[true,true,true]);a.equal(out.p.kind,'checkout');
 const next=E.submit(s,out.p.score,out.p.options);a.equal(next.status,'finished');a.equal(next.visits[0].darts,3);
 const bust=S.removedVisit(170,['T20','T20','T20'],[true,true,true]);a.equal(bust.p.kind,'bust');a.equal(E.submit(s,bust.p.score,bust.p.options).scores[0],170);
});

const Core=require('../seer-core');
test('shared core delegates game rules, normalizes raw frames and retains timing guards',()=>{
 a.equal(Core.timing.removalQuietMs+Core.timing.commitQuietMs,600);a.equal(Core.timing.emptyFrames,2);
 const ids=Core.aliaser();const input=[{id:'private-throw'},{calibration_id:'private-calibration'},{Cam:1,dx:123,dy:456,score:-1,base_score:-1,multiplier:1,secret:'ignored'}];
 const frame=Core.cleanScore(JSON.stringify(input),ids.alias);a.equal(frame.throwId,'id-1');a.equal(frame.calibrationId,'id-2');a.equal(frame.observations[0].secret,undefined);a.equal(Core.cleanScore(input,ids.alias).throwId,frame.throwId);
 a.deepEqual(Core.missEvidence(frame),{cameras:1,other:false});a.equal(Core.hasEmptyEvidence({emptyStreak:1}),false);a.equal(Core.hasEmptyEvidence({emptyStreak:2}),true);
 const result=Core.resolveVisit(['S20',null,null],[true,false,false],false,h=>h.every(Boolean)?{darts:3,score:20}:null);
 a.deepEqual(result.hits,['S20','MISS','MISS']);a.deepEqual(result.assumed,[2,3]);
});

const LockTracker=require('../seer-tracking-v2');
test('live 170 log seq 196–208: three-camera S19 remains locked during removal',()=>{
 const v=Core.createTracker(LockTracker),legacy=new LockTracker();
 const f=(id,tuples)=>({throwId:String(id),calibrationId:'c',calibrationError:false,observations:tuples.map(([Cam,darts,dx,dy,score])=>({Cam,darts,dx,dy,score,base_score:score,multiplier:1}))});
 // Exact nonempty camera coordinates and scores from the reported visit.
 const frames=[
 [196,[[0,1,538,364,19],[1,1,692,405,19],[2,1,678,502,19],[3,1,585,477,3]]],
 [198,[[0,1,538,364,19],[0,2,728,524,20],[0,3,714,548,1],[1,1,692,405,19],[1,2,406,506,1],[2,1,542,349,1],[2,2,678,501,19],[3,1,840,388,1],[3,2,585,478,3]]],
 [199,[[0,1,538,364,19],[0,2,443,290,3],[0,3,730,524,20],[0,4,712,552,1],[1,1,692,406,19],[1,2,808,341,3],[1,3,406,506,1],[2,1,678,501,19],[2,2,542,349,1],[2,3,814,604,3],[3,1,840,388,1],[3,2,426,560,3],[3,3,585,478,3]]],
 [200,[[0,1,442,291,3],[0,2,538,364,19],[0,3,728,524,20],[0,4,713,550,1],[1,1,692,406,19],[1,2,808,341,3],[1,3,406,506,1],[2,1,678,501,19],[2,2,542,349,1],[2,3,814,604,3],[3,1,840,388,1],[3,2,426,560,3],[3,3,585,478,3]]],
 [201,[[0,1,443,291,3],[0,2,538,364,19],[0,3,708,559,1],[0,4,729,524,20],[1,1,692,405,19],[1,2,406,505,1],[2,1,542,349,1],[2,2,678,501,19],[3,1,840,388,1],[3,2,584,478,3],[3,3,426,560,3]]],
 [202,[[0,1,538,363,3],[0,2,728,524,20],[0,3,712,554,1],[1,1,692,405,19],[1,2,406,505,1],[2,1,542,349,1],[2,2,678,502,19],[3,1,840,388,1],[3,2,584,478,3]]],
 [203,[[0,1,754,391,9],[0,2,729,524,20],[0,3,708,558,1],[1,1,692,404,19],[1,2,406,506,1],[3,1,840,388,1],[3,2,586,473,3]]],
 [204,[[0,1,795,452,12],[1,1,408,508,1],[2,1,470,346,20],[2,2,540,347,1]]]
 ];
 const hits=t=>[1,2,3].map(n=>Core.select(t.darts.get(n),V));
 for(const [id,data] of frames){v.receive(f(id,data));legacy.receive(f(id,data));a.equal(hits(v)[0],'S19')}
 for(const id of [205,207]){const e=f(id,[0,1,2,3].map(Cam=>[Cam,1,0,0,0]));v.receive(e);legacy.receive(e)}
 a.deepEqual(hits(legacy),[null,'S1','S3']);
 a.deepEqual(hits(v),['S19','S1','S3']);a.equal(v.darts.get(1).lockedHit,'S19');
 a.equal(Core.hasEmptyEvidence(v),true);
 a.equal(S.removedVisit(170,hits(v),[true,true,true]).p.score,23);
 a.equal(v.correct(1,'S3'),true);a.equal(hits(v)[0],'S3');
 v.remove(100);a.equal(v.darts.size,0);
});
test('two-camera proposal is not locked; three fresh matched views can lock, even after disagreement',()=>{
 const v=Core.createTracker(LockTracker);
 const f=(id,values)=>({throwId:id,calibrationId:'c',calibrationError:false,observations:values.map(([Cam,score])=>({Cam,darts:1,dx:100+Cam*20,dy:200,score,base_score:score,multiplier:1}))});
 v.receive(f('a',[[0,19],[1,19],[2,3],[3,3]]));a.equal(Core.select(v.darts.get(1),V),null);
 v.receive(f('b',[[0,19],[1,19],[2,19],[3,3]]));a.equal(Core.select(v.darts.get(1),V),'S19');
 v.receive(f('c',[[0,3],[1,3],[2,3],[3,3]]));a.equal(Core.select(v.darts.get(1),V),'S19');
 v.receive({...f('d',[[0,19],[1,19],[2,19]]),calibrationError:true});a.equal(Core.select(v.darts.get(1),V),null);
 const two=Core.createTracker(LockTracker);two.receive(f('a',[[0,19],[1,19]]));a.equal(two.darts.get(1).lockedHit,undefined);a.equal(Core.select(two.darts.get(1),V),'S19');
});

 test('setup empty evidence requires four distinct valid cameras, no missing coordinates or occupied observations',()=>{
 const C=require('../seer-core'),obs=[0,1,2,3].map(Cam=>({Cam,dx:0,dy:0,score:0}));
 a.equal(C.completeEmptySnapshot({observations:obs}),true);
 a.equal(C.completeEmptySnapshot({observations:obs.slice(0,3)}),false);
 a.equal(C.completeEmptySnapshot({observations:[...obs,{Cam:0,dx:1,dy:0,score:19}]}),false);
 a.equal(C.completeEmptySnapshot({observations:obs.map(o=>({...o,Cam:o.Cam+1}))}),false);
 a.equal(C.completeEmptySnapshot({observations:obs,calibrationError:true}),false);
 });

 test('live 170 4-4-5: recover a late unambiguous third camera without inventing another dart',()=>{
 const frames=[[26,[[0,547,537,4],[0,577,506,4],[1,454,419,4],[1,438,402,13],[2,656,365,4],[3,835,468,4]]],[27,[[0,547,537,4],[0,577,506,4],[1,454,419,4],[1,434,394,13],[2,656,365,4],[3,835,468,4]]],[28,[[0,546,537,4],[0,598,552,18],[0,590,574,18],[1,393,438,18],[1,369,400,4],[1,455,419,4],[1,436,392,13],[2,656,365,4],[3,835,468,4],[3,886,448,4]]],[30,[[0,547,537,4],[0,774,484,5],[0,593,568,18],[0,590,576,18],[1,455,420,4],[1,508,566,5],[2,469,398,5],[2,656,365,4],[2,631,340,4],[3,836,468,4],[3,886,448,4],[3,746,355,5]]],[31,[[0,546,537,4],[0,774,484,5],[0,594,563,18],[0,590,574,18],[1,507,565,5],[1,454,419,4],[1,434,394,13],[2,656,365,4],[2,469,398,5],[2,631,340,4],[3,886,448,4],[3,835,468,4]]],[32,[[0,547,537,4],[0,774,484,5],[0,593,568,18],[0,590,574,18],[1,507,565,5],[1,454,420,4],[2,469,397,5],[2,658,366,4],[3,886,449,4],[3,835,468,4]]],[33,[[0,547,538,4],[0,592,570,18],[0,773,484,5],[0,590,576,18],[1,508,565,5],[2,469,397,5],[3,834,469,4],[3,886,448,4]]],[34,[[0,547,538,4],[0,592,571,18],[0,773,484,5],[1,507,564,5],[2,469,397,5],[2,657,365,4],[3,886,449,4],[3,834,468,4]]],[35,[[0,546,538,4],[0,591,572,18],[0,773,484,5],[0,589,577,4],[1,507,566,5],[1,455,419,4],[2,656,366,4],[3,886,448,4],[3,835,468,4],[3,746,356,5]]],[36,[[0,547,538,4],[0,774,484,5],[0,592,571,18],[0,589,578,4],[2,656,366,4],[2,469,398,5],[2,631,340,4],[3,835,468,4],[3,886,448,4],[3,746,356,5]]],[37,[[0,547,536,4],[0,774,485,5],[0,590,576,18],[0,592,570,18],[2,656,365,4],[2,468,396,5],[2,631,340,4],[3,886,448,4],[3,836,468,4],[3,746,356,5]]],[38,[[0,547,537,4],[0,774,485,5],[0,589,577,4],[0,736,472,5],[2,656,365,4],[2,631,340,4],[3,836,468,4],[3,886,448,4]]],[39,[[0,546,538,4],[0,774,484,5],[0,592,571,18],[0,590,576,18],[2,656,365,4],[3,886,448,4],[3,836,468,4],[3,744,356,5]]],[40,[[0,546,538,4],[0,592,570,18],[0,774,484,5],[0,589,576,4],[2,656,365,4],[3,886,448,4],[3,835,468,4],[3,744,356,5]]],[41,[[0,546,537,4],[0,590,576,18],[0,598,552,18],[2,656,365,4],[3,835,468,4],[3,886,448,4]]],[42,[[0,546,537,4],[0,598,554,18],[0,590,573,18],[1,394,438,18],[1,455,419,4],[1,367,400,4],[2,656,365,4],[3,886,448,4],[3,835,468,4]]],[43,[[0,546,538,4],[0,592,569,18],[0,590,574,18],[0,576,506,4],[1,455,419,4],[1,392,438,18],[1,367,400,4],[2,656,365,4],[3,886,448,4],[3,835,468,4]]],[44,[[0,547,538,4],[0,592,571,18],[1,365,400,4],[1,456,419,4],[1,394,438,18],[2,656,365,4],[3,834,469,4],[3,886,448,4]]],[45,[[0,590,573,18],[0,546,537,4],[0,550,539,4],[1,363,399,4],[1,394,438,18],[3,834,468,4],[3,886,449,4]]],[47,[[0,547,538,4],[0,590,576,18],[1,372,401,4],[1,393,438,18],[3,886,448,4]]],[48,[[0,592,567,18],[0,590,574,18],[1,393,438,18],[1,370,401,4],[2,629,339,4],[3,886,448,4]]],[49,[[0,592,567,18],[0,590,576,18],[1,393,438,18],[1,370,400,4],[2,629,339,4],[3,885,449,4]]],[50,[[0,596,554,18],[0,589,578,4],[1,394,438,18],[2,630,339,4],[3,886,448,4],[3,651,293,9]]],[51,[[2,738,300,13],[3,885,449,4],[3,683,360,12]]],[52,[[2,702,348,13],[2,630,341,4],[3,885,450,4]]],[53,[[0,574,558,4],[2,628,340,4],[3,886,449,4],[3,683,373,12]]],[54,[[2,666,360,4]]],[55,[]],[56,[]]];
 const t=Core.createTracker(LockTracker),legacy=new LockTracker();
 const f=(id,tuples)=>({throwId:String(id),calibrationId:'c',calibrationError:false,observations:(tuples.length?tuples:[0,1,2,3].map(Cam=>[Cam,0,0,0])).map(([Cam,dx,dy,score])=>({Cam,dx,dy,score,base_score:score,multiplier:1}))});
 const hits=v=>[1,2,3].map(n=>Core.select(v.darts.get(n),V));
 for(const [id,tuples] of frames){t.receive(f(id,tuples));legacy.receive(f(id,tuples));a.ok(t.darts.size<=3);if(id===36)a.equal(hits(t)[1],null);}
 a.deepEqual(hits(t),['S4','S4','S5']);a.equal(t.darts.get(2).lockedHit,'S4');a.equal(Core.hasEmptyEvidence(t),true);
 a.equal(S.removedVisit(170,hits(t),[true,true,true]).p.score,13);
 a.equal(hits(legacy)[1],null);
 t.remove(100);a.equal(t.darts.size,0);
 });

 test('account default is explicit, owner-only and cleared with Board ID',async()=>{
 let meta={seer_board_id:'test-board'},allowed=true,updates=[];
 const db={auth:{getUser:async()=>({data:{user:{id:'owner',user_metadata:meta}}}),updateUser:async({data})=>{updates.push(data);meta={...meta,...data};return {data:{user:{id:'owner'}}}}},rpc:async()=>({data:allowed})};
 const c={window:{DartArenaSupabaseClient:db},document:{readyState:'loading',addEventListener(){}}};
 vm.runInNewContext(fs.readFileSync('seer-account.js','utf8'),c);
 const api=c.window.DartArenaSeerAccount;
 let user=await api.load();a.equal(user.defaultEnabled,false);
 await api.save(user,'test-board',true);user=await api.load();a.equal(user.defaultEnabled,true);a.equal(updates.at(-1).seer_default_enabled,true);
 await api.save(user,'test-board',false);a.equal((await api.load()).defaultEnabled,false);
 await api.save(user,'',true);a.equal((await api.load()).defaultEnabled,false);a.equal(updates.at(-1).seer_default_enabled,false);a.equal(updates.at(-1).seer_board_id,null);
 meta={seer_board_id:'test-board',seer_default_enabled:'true'};a.equal((await api.load()).defaultEnabled,false);
 allowed=false;a.equal(await api.load(),null);await a.rejects(api.save(user,'test-board',true));
 });

 test('live remaining is provisional, respects gaps, uncertainty, bust and double checkout',()=>{
 a.deepEqual(S.previewVisit(501,['T20',null,null],[true,false,false]),{total:60,rest:441,kind:'score'});
 a.deepEqual(S.previewVisit(501,['T20','S19','S20'],[true,true,true]),{total:99,rest:402,kind:'score'});
 a.deepEqual(S.previewVisit(501,['T20',null,'S20'],[true,true,true]),{total:80,rest:null,kind:'unknown'});
 a.deepEqual(S.previewVisit(170,['T20','T20','T20'],[true,true,true]),{total:180,rest:170,kind:'bust'});
 a.deepEqual(S.previewVisit(50,['D25',null,null],[true,false,false]),{total:50,rest:0,kind:'checkout'});
 a.deepEqual(S.previewVisit(20,['S20',null,null],[true,false,false]),{total:20,rest:20,kind:'bust'});
 });

test('301 and 1001 reuse X01 state, credited scoring, bust and exact checkout dart count',()=>{
 for(const format of [301,1001]){
   const start=E.setup({name1:'A',name2:'B',format,mode:'legs',bestOf:3,starter:0});
   a.equal(S.supportsMatch(start),true);
   const visit=S.removedVisit(format,['T20','S20','D10'],[true,true,true]);
   a.equal(visit.p.score,100);
   const next=E.submit(start,visit.p.score,visit.p.options);
   a.equal(next.scores[0],format-100);a.equal(next.turn,1);a.equal(next.visits[0].darts,3);
   a.equal(S.previewVisit(format,['T20','S20',null],[true,true,false]).rest,format-80);
   const near={...next,scores:[format-100,40]};
   const out=S.removedVisit(40,['D20',null,null],[true,false,false]);
   const after=E.submit(near,out.p.score,out.p.options);
   a.equal(after.status,'between');a.equal(after.visits.at(-1).darts,1);a.equal(after.visits.at(-1).checkout,true);
   const newLeg=E.nextLeg(after);a.deepEqual(Array.from(newLeg.scores),[format,format]);
   const bust=S.removedVisit(40,['T20',null,null],[true,false,false]);
   a.equal(E.submit(near,bust.p.score,bust.p.options).scores[1],40);
 }
});
test('301 Double In: verify the existing engine and SEER support',()=>{
 const start=E.setup({name1:'A',name2:'B',format:301,mode:'legs',bestOf:3,starter:0,doubleIn:true});
 a.equal(S.supportsMatch(start),true);
 a.equal(start.entered[0],false);
 a.throws(()=>E.submit(start,60));
 const blank=E.submit(start,0);a.equal(blank.scores[0],301);a.equal(blank.entered[0],false);
 const entered=E.submit(start,60,{doubleInConfirmed:true});a.equal(entered.scores[0],241);a.equal(entered.entered[0],true);
 a.equal(entered.entered[1],false);
});



test('V2.8 shadow recovery: either duplicate dart can remain, unanimous singleton requires historical multiplicity',()=>{
 const frame=(id,pattern,calibrationId='c')=>({throwId:id,calibrationId,calibrationError:false,observations:[0,1,2,3].flatMap(Cam=>(pattern(Cam).length?pattern(Cam):[[0,0]]).map(([n,score])=>({Cam,darts:n,dx:n?100*n+Cam*10:0,dy:n?200*n:0,score,base_score:score,multiplier:1})))});
 const hits=['S5','S20',null],full=frame('full',()=>[[1,5],[2,20],[3,20]]);
 for(const retained of [2,3]){
   const r=Core.createSingleDartRecovery(),lone=id=>frame(id,()=>[[retained,20]]);
   a.equal(r.observe(lone('a'),hits),null);
   a.equal(r.observe(full,hits),null);
   const result=r.observe(lone('b'),hits);
   a.equal(result.event,'recovery_candidate');a.equal(result.dart,3);a.equal(result.hit,'S20');a.equal(result.mode,'unanimous_single_frame');
   a.equal(r.observe(lone('c'),hits),null);
   a.deepEqual(hits,['S5','S20',null]);
 }
 const r=Core.createSingleDartRecovery(),two=frame('two',()=>[[1,5],[2,20]]);
 a.equal(r.observe(two,hits),null);
 a.equal(r.observe(frame('lone',()=>[[2,20]]),hits),null);
 r.observe(full,hits);
 a.equal(r.observe(frame('wrong',()=>[[1,5]]),hits),null);
 a.equal(r.observe(frame('conflict',c=>[[2,c===3?1:20]]),hits),null);
 const three=id=>frame(id,c=>c===3?[]:[[2,20]]);
 a.equal(r.observe(three('a'),hits).event,'recovery_single_seen');
 a.equal(r.observe(three('b'),hits).mode,'stable_three_camera');
 r.reset();r.observe(full,hits);
 a.equal(r.observe(frame('new-cal',()=>[[2,20]],'different'),hits),null);
 a.equal(r.observe(frame('new-cal2',()=>[[2,20]],'different'),hits),null);
 r.reset();
 r.observe(frame('onecam',c=>c===0?[[1,5],[2,20],[3,20]]:[[1,5],[2,20]]),hits);
 a.equal(r.observe(frame('single',()=>[[2,20]]),hits),null);
 r.reset();r.observe(full,['S5','S20','S20']);
 a.equal(r.observe(frame('single2',()=>[[2,20]]),hits),null);
});

test('actual Dec 7 log seq 83–89: one surviving S20 snapshot, historical ring disagreement and occlusion',()=>{
 const r=Core.createSingleDartRecovery();
 // Nonzero observations from the supplied log; zero placeholders restored for all cameras.
 const data=[
 [83,['S20',null,null],[[[770,526,20]],[[449,556,20]],[[485,371,20]],[[791,361,20]]]],
 [84,['S20',null,null],[[[746,544,20],[757,532,20]],[[448,556,20]],[[486,371,20],[510,362,20]],[[818,371,60],[792,361,20]]]],
 [86,['S20',null,'S5'],[[[746,544,20],[749,539,20]],[[528,581,5],[449,556,20]],[[447,407,5],[486,370,20],[510,359,20]],[[818,370,60],[792,361,20],[726,345,5]]]],
 [87,['S20',null,'S5'],[[[746,543,20],[764,528,20]],[[450,557,20]],[[485,371,20],[509,361,20]],[[818,370,60],[726,345,5],[791,361,20]]]],
 [88,['S20',null,'S5'],[[[746,543,20]],[[448,556,20]],[[486,370,20],[510,360,20]],[[818,371,60],[791,361,20]]]],
 [89,['S20',null,'S5'],[[[769,526,20]],[[449,557,20]],[[485,370,20]],[[791,360,20]]]]
 ];
 for(const [seq,hits,groups] of data){
   const score={throwId:String(seq),calibrationId:'id-2',calibrationError:false,observations:groups.flatMap((g,Cam)=>Array.from({length:3},(_,i)=>{const [dx,dy,score]=g[i]||[0,0,0];return {Cam,darts:i+1,dx,dy,score,base_score:score===60?20:score,multiplier:score===60?3:1}}))};
   const result=r.observe(score,hits);
   if(seq!==89)a.equal(result,null);
   else{a.equal(result.event,'recovery_candidate');a.equal(result.hit,'S20');a.equal(result.dart,2);a.equal(result.mode,'unanimous_single_frame');a.equal(result.evidenceThrowId,'84');a.equal(result.threeTipThrowId,'86')}
 }
});

test('V2.9 actual Pentathlon round 48: distinct T20 recovery after two S20s, four-camera singleton',()=>{
 const hits=['S20','S20',null],r=Core.createSingleDartRecovery();
 const frames=[
 ['470',[[[770,544,20,3],[842,580,20,1],[828,549,20,1],[869,522,5,1]],[[407,595,20,1],[364,603,20,1],[415,553,20,3]],[[490,356,20,3],[447,344,20,1],[448,356,20,1]],[[840,334,20,1],[816,358,20,3],[810,339,20,1]]]],
 ['471',[[[770,544,20,3],[842,580,20,1],[828,549,20,1],[868,522,5,1]],[],[[490,356,20,3],[448,345,20,1],[448,356,20,1]],[[840,334,20,1],[810,340,20,1],[814,361,20,3]]]],
 ['473',[[[770,544,20,3]],[],[[490,356,20,3]],[[814,359,20,3]]]],
 ['474',[[[770,544,20,3]],[[415,554,20,3]],[[489,356,20,3]],[[815,358,20,3]]]]
 ];
 const score=([id,groups])=>({throwId:id,calibrationId:'c',calibrationError:false,observations:groups.flatMap((g,Cam)=>(g.length?g:[[0,0,0,1]]).map(([dx,dy,base_score,multiplier],i)=>({Cam,darts:i+1,dx,dy,base_score,multiplier,score:base_score*multiplier})))});
 for(const f of frames.slice(0,-1))a.equal(r.observe(score(f),hits),null);
 const candidate=r.observe(score(frames[3]),hits);
 a.equal(candidate.safeToApply,true);a.equal(candidate.mode,'verified_exact_triplet');a.equal(candidate.hit,'T20');a.equal(candidate.dart,3);
 a.deepEqual(Core.mergeVerifiedRecovery(hits,candidate),['S20','S20','T20']);
 a.deepEqual(Core.mergeVerifiedRecovery(['S20','S20','S5'],candidate),['S20','S20','S5']);
 a.deepEqual(Core.mergeVerifiedRecovery(['T20','S20',null],candidate),['T20','S20',null]);
 a.deepEqual(Core.mergeVerifiedRecovery(hits,{...candidate,safeToApply:false}),hits);
 a.deepEqual(hits,['S20','S20',null]);
 const unsafe=Core.createSingleDartRecovery();unsafe.observe(score(frames[0]),hits);
 a.equal(unsafe.observe(score(frames[3]),hits),null,'one earlier full frame is insufficient');
 const changed=Core.createSingleDartRecovery();changed.observe(score(frames[0]),hits);changed.observe(score(frames[1]),hits);
 a.equal(changed.observe({...score(frames[3]),calibrationId:'new'},hits),null,'no cross-calibration recovery');
});
test('V2.9 refuses a two-dart round even with repeated unanimous singleton observations',()=>{
 const r=Core.createSingleDartRecovery(),hits=['S20','S20',null];
 const f=(id,n)=>({throwId:id,calibrationId:'c',calibrationError:false,observations:[0,1,2,3].flatMap(Cam=>Array.from({length:n},(_,i)=>({Cam,darts:i+1,dx:100+i*40,dy:200+i*40,base_score:20,multiplier:1,score:20})))});
 for(const [id,n] of [['a',2],['b',2],['c',1],['d',1],['e',1]])a.equal(r.observe(f(id,n),hits),null);
});

test('V2.9.1 single empty requires complete four-camera frame and three directly resolved tracked hits',()=>{
 const Core=require('../seer-core');const t={lastEmpty:true,emptyStreak:1},h=['S20','T5','T20'],tracked=[true,true,true];
 a.equal(Core.hasRemovalEvidence(t,true,h,tracked),true);
 a.equal(Core.hasRemovalEvidence(t,false,h,tracked),false);
 a.equal(Core.hasRemovalEvidence({...t,lastEmpty:false},true,h,tracked),false);
 a.equal(Core.hasRemovalEvidence(t,true,['S20','T5',null],tracked),false);
 a.equal(Core.hasRemovalEvidence(t,true,h,[true,true,false]),false);
 a.equal(Core.hasRemovalEvidence(t,true,['S20','T5','MISS'],tracked),false);
 a.equal(Core.hasRemovalEvidence({...t,emptyStreak:2},true,['S20',null,null],[true,false,false]),true);
});

test('V2.10 shadow replay of actual 180-point visit: noisy triplets, stable four-camera T20',()=>{
 const d=Core.createRemovalDiagnostic(),hits=['T20','T20',null];
 const frames=[
  [314,[[[773,550,20,3],[800,506,5,3],[810,524,20,3],[773,546,20,3]],[[424,547,20,1],[446,574,20,3],[378,525,1,3],[409,554,20,3]],[[464,369,20,3],[492,356,20,3]],[[788,348,20,3],[822,359,20,3],[818,355,20,3]]]],
  [315,[[[800,506,5,3],[772,550,20,3],[810,525,20,3]],[[378,526,1,3],[444,573,20,3],[423,546,20,1],[407,552,20,3]],[[491,356,20,3],[464,370,20,3]],[[788,347,20,3],[822,358,20,3],[818,354,20,3]]]],
  [320,[[[772,550,20,3]],[[410,554,20,3]],[[491,355,20,3]],[[820,359,20,3]]]],
  [321,[[[772,550,20,3]],[[410,554,20,3]],[[492,356,20,3]],[[821,359,20,3]]]]
 ];
 const frame=([id,groups])=>({throwId:String(id),calibrationId:'c',calibrationError:false,observations:groups.flatMap((g,Cam)=>(g.length?g:[[0,0,0,1]]).map(([dx,dy,base_score,multiplier])=>({Cam,dx,dy,base_score,multiplier,score:base_score*multiplier})))});
 for(const f of frames.slice(0,-1))a.equal(d.observe(frame(f),hits),null);
 const result=d.observe(frame(frames[3]),hits);
 a.equal(result.event,'recovery_v210_candidate');a.deepEqual(result.missing,[3]);a.deepEqual(result.possibleHits,['T20']);a.equal(result.safeToApply,false);a.deepEqual(Core.mergeVerifiedRecovery(hits,result),hits);
 a.equal(d.observe(frame(frames[3]),hits),null);
 const reset=Core.createRemovalDiagnostic();reset.observe(frame(frames[0]),hits);reset.observe(frame(frames[1]),hits);reset.observe(frame(frames[2]),hits);
 a.equal(reset.observe({...frame(frames[3]),calibrationId:'changed'},hits),null);
});
test('V2.10 shadow requires spatially stable majority and historical physical evidence; two unknown hits remain unordered',()=>{
 const frame=(id,groups,cal='c')=>({throwId:String(id),calibrationId:cal,calibrationError:false,observations:groups.flatMap((g,Cam)=>(g.length?g:[[0,0,0,1]]).map(([dx,dy,base_score,multiplier])=>({Cam,dx,dy,base_score,multiplier,score:base_score*multiplier})))});
 const all=(g)=>[g,g,g,g];
 const full=all([[100,100,20,1],[200,200,19,1],[300,300,18,1]]);
 const pair=[[[200,200,19,1],[300,300,18,1]],[[300,300,18,1],[200,200,19,1]],[[200,200,19,1],[300,300,18,1]],[[200,200,7,1],[300,300,18,1]]];
 const h=['S20',null,null],d=Core.createRemovalDiagnostic();
 a.equal(d.observe(frame(1,full),h),null);a.equal(d.observe(frame(2,pair),h),null);
 const v=d.observe(frame(3,pair),h);
 a.deepEqual(v.possibleHits,['S18','S19']);a.deepEqual(v.missing,[2,3]);a.equal(v.ordered,false);a.equal(v.safeToApply,false);
 a.deepEqual(Core.mergeVerifiedRecovery(h,v),h);
 const emptyHistory=Core.createRemovalDiagnostic();emptyHistory.observe(frame(1,pair),h);a.equal(emptyHistory.observe(frame(2,pair),h),null);
 const twoDarts=Core.createRemovalDiagnostic();twoDarts.observe(frame(1,all([[100,100,20,1],[200,200,19,1]])),h);twoDarts.observe(frame(2,pair),h);a.equal(twoDarts.observe(frame(3,pair),h),null);
 const movement=Core.createRemovalDiagnostic();movement.observe(frame(1,full),h);movement.observe(frame(2,pair),h);a.equal(movement.observe(frame(3,pair.map(g=>g.map(([x,y,n,m])=>[x+40,y,n,m]))),h),null);
});

test('SEER recovery is game-independent; X01 compatibility exports share core identity',()=>{
 const core=require('../seer-core');a.equal(S.createRemovalDiagnostic,core.createRemovalDiagnostic);a.equal(S.createSingleDartRecovery,core.createSingleDartRecovery);a.equal(S.mergeVerifiedRecovery,core.mergeVerifiedRecovery);
 const adapter=fs.readFileSync('seer-pentathlon.js','utf8');a.doesNotMatch(adapter,/DartArenaSeerLive501/);a.match(adapter,/Core\.mountVisitPanel\(/);a.match(fs.readFileSync('seer-core.js','utf8'),/Core\.createRemovalDiagnostic\(/);
});

test('D8 checkout regression: real log seq 181–187, false second track during removal',()=>{
 const tracker=Core.createTracker(LockTracker,{stablePlurality:true});
 const frame=(id,tuples)=>({throwId:String(id),calibrationId:'c',calibrationError:false,observations:[...tuples.map(([Cam,darts,dx,dy,score,base_score,multiplier])=>({Cam,darts,dx,dy,score,base_score,multiplier})),...[0,1,2,3].filter(c=>!tuples.some(t=>t[0]===c)).map(Cam=>({Cam,dx:0,dy:0,score:0,base_score:0,multiplier:1}))]});
 tracker.receive(frame(181,[[0,1,708,226,16,8,2],[1,1,1047,544,16,8,2],[2,1,405,767,16,8,2],[3,1,338,360,16,8,2]]));
 tracker.receive(frame(182,[[1,1,966,557,8,8,1],[2,1,648,450,25,25,1],[3,1,371,321,-1,-1,1]]));
 tracker.receive(frame(183,[]));tracker.receive(frame(184,[]));
 const hits=[1,2,3].map(n=>Core.select(tracker.darts.get(n),V));
 const tracked=[1,2,3].map(n=>tracker.darts.has(n));
 a.deepEqual(hits,['D8',null,null]);a.deepEqual(tracked,[true,true,false]);
 a.equal(Core.hasRemovalEvidence(tracker,true,hits,tracked),true);
 const result=S.removedVisit(16,hits,tracked);
 a.deepEqual(result.hits,['D8']);a.equal(result.p.kind,'checkout');a.equal(result.p.darts,1);
 a.deepEqual(result.ignoredTrailing,[2]);a.deepEqual(result.assumed,[]);
 a.deepEqual(S.previewVisit(16,hits,tracked),{total:16,rest:0,kind:'checkout'});
 const corrected=S.removedVisit(16,['D8','MISS','MISS'],tracked);
 a.deepEqual(corrected.hits,['D8']);a.equal(corrected.p.darts,1);
});
test('terminal prefixes ignore trailing unknowns or BOM, not earlier unknowns or known positive hits',()=>{
 a.deepEqual(S.removedVisit(32,['S16','D8','MISS'],[true,true,false]).hits,['S16','D8']);
 a.equal(S.removedVisit(16,[null,'D8',null],[true,true,false]),null);
 a.equal(S.removedVisit(16,['D8','S1',null],[true,true,false]),null);
 a.equal(S.removedVisit(501,['D8',null,null],[true,true,false]),null);
 a.equal(S.removedVisit(16,['T20','MISS','MISS'],[true,true,true]).p.kind,'bust');
 a.deepEqual(S.previewVisit(16,['T20','MISS','MISS'],[true,true,true]),{total:60,rest:16,kind:'bust'});
});
test('single complete empty supports explicitly corrected three slots without guessing misses',()=>{
 const t={lastEmpty:true,emptyStreak:1},raw=['T20','T1',null],tracked=[true,true,true];
 a.equal(Core.hasRemovalEvidence(t,true,raw,tracked,[null,null,'T20']),true);
 a.equal(Core.hasRemovalEvidence(t,true,raw,[true,true,false],[null,null,'T20']),true);
 a.equal(Core.hasRemovalEvidence(t,true,['D8',null,null],[true,true,false],[null,'MISS','MISS']),true);
 a.equal(Core.hasRemovalEvidence(t,true,raw,tracked,[null,null,null]),false);
 a.equal(Core.hasRemovalEvidence(t,true,['T20',null,null],[true,true,false],[null,'S1',null]),false);
 a.equal(Core.hasRemovalEvidence(t,false,raw,tracked,[null,null,'T20']),false);
 a.equal(Core.hasRemovalEvidence({...t,lastEmpty:false},true,raw,tracked,[null,null,'T20']),false);
 a.equal(Core.hasRemovalEvidence(t,true,[null,null,null],[false,false,false],['MISS','MISS','MISS']),false);
});

const v211Frame=(id,tuples,calibrationId='c')=>({throwId:String(id),calibrationId,calibrationError:false,observations:[...tuples.map(([Cam,dx,dy,score,base_score,multiplier])=>({Cam,dx,dy,score,base_score,multiplier})),...[0,1,2,3].filter(c=>!tuples.some(t=>t[0]===c)).map(Cam=>({Cam,dx:0,dy:0,score:0,base_score:0,multiplier:1}))]});
test('V2.11 shadow: actual S1 correction visit, raw coordinates and proposals at seq 231–233',()=>{
 const d=Core.createHitEvidenceDiagnostic(),h=[null,'T5','S19'],tracked=[true,true,true];
 const frames=[
 [231,[[0,461,287,19,19,1],[0,716,555,1,1,1],[0,824,498,15,5,3],[0,716,507,20,20,1],[1,478,600,15,5,3],[1,398,438,18,18,1],[1,814,340,19,19,1],[2,532,350,1,1,1],[2,433,384,15,5,3],[2,794,612,19,19,1],[2,770,554,3,3,1],[3,760,333,15,5,3],[3,835,380,3,1,3],[3,423,546,19,19,1]]],
 [232,[[0,460,287,19,19,1],[0,824,498,15,5,3],[0,717,554,1,1,1],[0,720,509,20,20,1],[1,399,438,18,18,1],[1,478,600,15,5,3],[1,814,340,19,19,1],[2,532,351,1,1,1],[2,433,384,15,5,3],[2,794,613,19,19,1],[2,771,555,3,3,1],[3,759,334,15,5,3],[3,834,381,1,1,1],[3,423,544,19,19,1]]],
 [233,[[0,824,498,15,5,3],[0,717,554,1,1,1],[0,462,283,19,19,1],[0,716,507,20,20,1],[1,398,437,18,18,1],[1,478,600,15,5,3],[1,814,343,19,19,1],[1,461,564,20,20,1],[2,532,351,1,1,1],[2,433,384,15,5,3],[3,759,334,15,5,3],[3,835,381,1,1,1],[3,425,545,19,19,1]]]
 ];
 const output=frames.flatMap(([n,t])=>d.observe(v211Frame(n,t),h,tracked));
 const found=output.filter(x=>x.event==='hit_v211_candidate');
 a.equal(found.length,1);a.equal(found[0].dart,1);a.equal(found[0].hit,'S1');a.equal(found[0].safeToApply,false);a.deepEqual(found[0].stableCameras,[0,2,3]);
 a.deepEqual(h,[null,'T5','S19']);a.equal(S.removedVisit(501,h,tracked),null);
 a.deepEqual(d.observe(v211Frame(...frames[2]),h,tracked),[]);
 d.reset();a.deepEqual(d.observe(v211Frame(...frames[2]),h,tracked),[]);
});
test('V2.11 shadow: do not infer clustered identical S20 from raw seq 174,178,179',()=>{
 const d=Core.createHitEvidenceDiagnostic(),h=['S20','S20',null],tracked=[true,true,true];
 const frames=[
 [174,[[0,806,550,20,20,1],[0,733,531,20,20,1],[0,734,534,20,20,1],[1,442,533,20,20,1],[1,398,574,20,20,1],[1,408,578,20,20,1],[2,464,354,20,20,1],[2,509,366,20,20,1],[2,516,367,20,20,1],[3,806,375,20,20,1]]],
 [178,[[0,733,534,20,20,1],[1,438,530,20,20,1],[2,516,366,20,20,1],[3,809,374,20,20,1]]],
 [179,[[0,732,534,20,20,1],[1,439,531,20,20,1],[2,517,366,20,20,1],[3,808,374,20,20,1]]]
 ];
 a.deepEqual(frames.flatMap(([id,obs])=>d.observe(v211Frame(id,obs),h,tracked)),[]);
});
test('V2.11 shadow: raw D20 seq 448,449 with simulated new unresolved slot flags dropout only',()=>{
 const d=Core.createHitEvidenceDiagnostic(),h=['D20','D20',null];
 const before=[[0,947,665,40,20,2],[1,276,688,40,20,2],[2,412,302,40,20,2],[2,382,319,40,20,2],[3,868,297,40,20,2],[3,904,307,40,20,2]];
 const after=[[0,949,515,5,5,1],[1,258,384,8,4,2],[2,412,303,40,20,2],[2,381,318,40,20,2],[3,868,297,40,20,2],[3,904,308,40,20,2],[3,796,241,-1,-1,1]];
 a.deepEqual(d.observe(v211Frame(448,before),h,[true,true,false]),[]);
 const out=d.observe(v211Frame(449,after),h,[true,true,true]);
 a.equal(out.length,1);a.equal(out[0].event,'hit_v211_dropout');a.equal(out[0].safeToApply,false);a.deepEqual(out[0].slots,[3]);a.equal(out[0].lostViews,2);
 d.reset();d.observe(v211Frame(448,before),h,[true,true,false]);a.deepEqual(d.observe(v211Frame(449,after,'new-calibration'),h,[true,true,true]),[]);
});

test('shared X01 double-in counts only opening double and subsequent darts, with no invented hits',()=>{
 const s=E.setup({name1:'A',name2:'B',format:301,bestOf:1,starter:0,doubleIn:true});
 const open=(h,t=[true,true,true])=>S.removedVisit(301,h,t,false,true);
 let r=open(['T20','S20','T20']);a.equal(r.p.score,0);a.equal(E.submit(s,r.p.score,r.p.options).entered[0],false);
 r=open(['T20','D20','T20']);a.equal(r.p.score,100);a.equal(r.p.options.doubleInConfirmed,true);
 a.deepEqual(r.hits,['T20','D20','T20']);
 let next=E.submit(s,r.p.score,r.p.options);a.equal(next.scores[0],201);a.equal(next.entered[0],true);a.equal(next.entered[1],false);
 a.equal(open(['S20','S20','D25']).p.score,50);
 a.equal(open(['S20',null,'D20']),null);
 a.deepEqual(S.previewVisit(301,['T20','D20','T20'],[true,true,true],true),{total:100,rest:201,kind:'score'});
 a.equal(S.previewVisit(301,[null,'D20',null],[true,true,false],true).kind,'unknown');
 a.equal(S.previewVisit(301,['T20',null,null],[true,false,false],true).rest,301);
 a.equal(S.previewVisit(301,['T20','D20',null],[true,true,false],true).rest,261);
 s.entered[0]=true;s.scores[0]=40;
 r=S.removedVisit(40,['D20',null,null],[true,true,false],false,S.needsDoubleIn(s));a.equal(r.p.kind,'checkout');a.equal(r.p.darts,1);a.equal(E.submit(s,r.p.score,r.p.options).status,'finished');
 a.equal(S.removedVisit(40,['D20','S20',null],[true,true,false],false,false),null);
 a.equal(S.removedVisit(40,['S20','D20','S1'],[true,true,true],false,true),null);
 a.equal(S.needsOpeningBefore(next,0),true);
});

test('documented SEER join role and relay board health distinguish socket from board',()=>{
 const calls=[];Core.join({emit:(...a)=>calls.push(a)},'case-Sensitive');
 a.deepEqual(calls,[['join',{board_id:'case-Sensitive',client_role:'app'}]]);
 const healthy={status:'idle',problems:[],board_connected:true,last_calibration_at:1234,calibration_failure_message:null};
 a.equal(Core.readBoardStatus(healthy).ready,true);
 a.equal(Core.readBoardStatus(JSON.stringify({...healthy,status:'in_game'})).ready,true);
 a.equal(Core.readBoardStatus({...healthy,board_connected:null}).ready,true);
 a.equal(Core.readBoardStatus({...healthy,last_calibration_at:null}).ready,false);
 a.equal(Core.readBoardStatus({...healthy,board_connected:false}).fault,'board_offline');
 a.equal(Core.readBoardStatus({...healthy,status:'no_ping'}).fault,'board_offline');
 a.equal(Core.readBoardStatus({...healthy,status:'error',problems:['calibration_failed']}).fault,'calibration_error');
 a.equal(Core.readBoardStatus({...healthy,calibration_failure_message:'failed'}).fault,'calibration_error');
 a.equal(Core.readBoardStatus({...healthy,status:'slow_event'}).slow,true);
 a.equal(Core.readBoardStatus({...healthy,status:'new_status'}).ready,false);
 a.equal(Core.readBoardStatus('bad JSON'),null);
 const el={dataset:{},style:{}},tr=(no,en)=>no;
 Core.renderConnectionStatus(el,tr,{connected:true,hasData:false,ready:true,health:Core.readBoardStatus(healthy)});
 a.equal(el.dataset.seerState,'ready');
 Core.renderConnectionStatus(el,tr,{connected:true,hasData:false,ready:false,health:Core.readBoardStatus(healthy)});
 a.equal(el.dataset.seerState,'waiting_board');
 Core.renderConnectionStatus(el,tr,{connected:true,hasData:false,ready:true});
 a.equal(el.dataset.seerState,'waiting_data');
});

test('additional capture confirms only a verified four-camera empty board',()=>{
 const ids=Core.aliaser(),empty=[0,1,2,3].map(Cam=>({Cam,dx:0,dy:0,score:0}));
 const make=(obs,flag=1,error=false)=>Core.cleanScore([{id:'frame'},{is_additional_capture:flag,has_calibration_error:error},...obs],ids.alias);
 const t={lastEmpty:true,emptyStreak:1};
 a.equal(Core.confirmAdditionalEmpty(t,make(empty.slice(0,3))),false);
 a.equal(Core.confirmAdditionalEmpty(t,make(empty,0)),false);
 a.equal(Core.confirmAdditionalEmpty(t,make(empty,1,true)),false);
 a.equal(Core.confirmAdditionalEmpty(t,make([...empty,{Cam:1,dx:20,dy:20,score:20}])),false);
 a.equal(t.emptyStreak,1);
 a.equal(Core.confirmAdditionalEmpty(t,make(empty)),true);a.equal(t.emptyStreak,2);
 Core.invalidateEmpty(t);a.equal(t.emptyStreak,0);a.equal(t.lastEmpty,false);
 a.equal(Core.confirmAdditionalEmpty(t,make(empty)),false);
});

test('passive SEER performance measures captures not darts and isolates owner accounts',()=>{
 const Core=require('../seer-core'),data=new Map(),storage={get length(){return data.size},key:i=>[...data.keys()][i],getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 let now=Date.UTC(2026,11,9,12),writes=0;const options={storage,now:()=>now,schedule:()=>++writes,cancel:()=>{},session:'test'};
 const perf=Core.createPerformance('owner','Local X01',options);
 const score={throwId:'id-1',observations:[{dx:4,dy:7}]};
 const frame=(stamp,upload,analysis,total)=>[{id:'secret-capture'},{time:{unit:'ns',rpi_capture_finished_time:stamp,rpi_to_api_duration:upload,api_duration:analysis,total_duration:total}}];
 perf.capture(frame(200,350e6,410e6,900e6),score);
 perf.capture(frame(200,350e6,410e6,900e6),score);
 perf.capture(frame(100,150e6,210e6),{...score,throwId:'id-2'});
 perf.capture(frame(300,100e6,100e6),{throwId:'id-3',observations:[0,1,2,3].map(Cam=>({Cam,dx:0,dy:0,score:0}))});
 perf.capture(frame(400,undefined,100e6),{...score,throwId:'id-4'});
 perf.event('correction',{correction:{dart:1,hit:'S20',throwId:'secret-capture'}});
 perf.event('visit_confirmed',{confirmation:{hits:['S20','T20','MISS'],proposal:[null,'T20',null],assumedMisses:[3]}});
 perf.event('visit_corrected');perf.event('hand_detected');
 a.equal(storage.length,0);a.equal(writes,1);perf.flush();
 const rows=Core.readPerformance('owner',storage,now),s=Core.summarizePerformance(rows);
 a.equal(s.counts.captures,4);a.equal(s.counts.duplicates,1);a.equal(s.counts.outOfOrder,1);a.equal(s.counts.empty,1);a.equal(s.counts.occupied,3);
 a.equal(s.uploadMs,250);a.equal(s.analysisMs,240);a.equal(s.pipelineMs,560);a.equal(s.totalMs,900);a.equal(s.counts.pipelineN,2);
 a.equal(s.counts.darts,3);a.equal(s.counts.corrected,1);a.equal(s.counts.assumed,1);a.equal(s.counts.unresolved,1);a.equal(s.counts.postEdits,1);a.equal(s.corrections.S20,1);
 a.doesNotMatch(JSON.stringify(rows),/secret-capture|id-1/);
 a.equal(Core.readPerformance('another',storage,now).length,0);
 perf.close();perf.event('visit_corrected');a.equal(Core.summarizePerformance(Core.readPerformance('owner',storage,now)).counts.postEdits,1);
 const latest=Core.readLobbyMetrics('owner',storage,now);a.equal(latest.samples.length,3);a.equal(latest.samples[0].upload,350);a.equal(latest.samples[2].upload,null);
 now+=31*24*3600000;a.equal(Core.readPerformance('owner',storage,now).length,0);a.equal(Core.readLobbyMetrics('owner',storage,now),null);a.equal(storage.length,0);
});
test('performance errors or missing timestamps never affect scoring',()=>{
 const Core=require('../seer-core'),bad={get length(){throw Error('blocked')},setItem(){throw Error('quota')}};
 const perf=Core.createPerformance('owner','X01',{storage:bad,schedule:()=>1,cancel:()=>{}});
 a.doesNotThrow(()=>{perf.capture('broken',{throwId:'a',observations:[]});perf.event('visit_confirmed',{confirmation:{hits:['S20']}});perf.close()});
 a.equal(S.proposal(501,['T20','T20','S20']).score,140);
});


test('manual timing contract rejects stale and older captures without requiring metadata from legacy frames',()=>{
 const ids=Core.aliaser(),guard=Core.createCaptureGuard();
 const score=(stamp,delay)=>Core.cleanScore([{id:String(stamp)},{time:{unit:'ns',rpi_capture_finished_time:stamp,rpi_to_api_duration:delay,private:'excluded'}},{Cam:0,dx:1,dy:2,score:20,color:'red'}],ids.alias);
 const current=score(100e9,100e6);a.equal(current.time.rpi_capture_finished_time,100e9);a.equal(current.time.private,undefined);a.equal(current.observations[0].color,'red');
 a.equal(guard.accept(current.time),null);a.equal(guard.accept(score(90e9,100e6).time),'out_of_order');
 a.equal(guard.accept(score(200e9,5e9+1).time),'stale_upload');a.equal(guard.accept(score(110e9,5e9).time),null);
 a.equal(guard.accept(Core.handTiming(JSON.stringify({time:{unit:'ns',rpi_capture_finished_time:109e9}}))),'out_of_order');
 a.equal(guard.accept(null),null);a.equal(Core.handTiming('invalid'),null);a.equal(guard.accept(score(120e9,0).time),null);
});
test('three-camera empty evidence is diagnostic only; conflicting detections do not count as empty',()=>{
 const empty=[0,1,2,3].map(Cam=>({Cam,dx:0,dy:0,score:0}));
 const frame={observations:[...empty,{Cam:2,dx:30,dy:50,score:20}]};
 a.equal(Core.emptyCameraCount(frame),3);a.equal(Core.completeEmptySnapshot(frame),false);
 a.equal(Core.emptyCameraCount({...frame,calibrationError:true}),0);a.equal(Core.emptyCameraCount({observations:empty}),4);
});
test('lobby health consumes documented ping fields without guessing units or exposing SSID',()=>{
 const Lobby=require('../seer-lobby-status');const p=Lobby.pingInfo(JSON.stringify({rpi_code_version:'1.4.2',signal_level:'-60 dBm',signal_level_description:'Good',download_speed:'40 Mbps',upload_speed:'10 Mbps',last_calibration_time:1756631401,current_ssid:'private'}));
 a.equal(p.signal,'-60 dBm · Good');a.equal(p.download,'40 Mbps');a.equal(p.upload,'10 Mbps');a.equal(p.lastCalibrationAt,1756631401000);a.equal(p.firmware,'1.4.2');a.equal(p.current_ssid,undefined);
 a.equal(Lobby.pingInfo({wifi:{signal_dbm:-65,throughput_mbps:12}}).throughput,12);
});


test('P3 reorders real capture timestamp pairs from Dec 9 P2 log without changing strict guard',()=>{
 const Core=require('../seer-core'),assert=require('node:assert/strict');
 let timer=null;const visit={},guard=Core.createCaptureGuard(),accepted=[],rejected=[],reordered=[];
 const order=Core.createCaptureOrder({scope:()=>visit,schedule:f=>{timer=f;return 1},cancel:()=>{timer=null},onReorder:n=>reordered.push(n)});
 // Actual 07:21:13.087Z export: sequence, capture timestamp, arrival delta.
 const pairs=[[156,1796800155361653200,158,1796800155160257300,76],[160,1796800157397783600,162,1796800157189328000,59],[174,1796800178136898300,176,1796800177766801700,140],[426,1796800489193657900,428,1796800488937303000,39],[716,1796800795214434800,718,1796800794984823600,168]];
 for(const [newer,ns,older,os,delay] of pairs){
   assert.ok(delay<200);const push=(id,stamp)=>{const time={unit:'ns',rpi_capture_finished_time:stamp};order.push(time,()=>{const error=guard.accept(time);(error?rejected:accepted).push(id)})};
   push(newer,ns);push(older,os);assert.ok(timer);timer();
 }
 assert.deepEqual(accepted,pairs.flatMap(p=>[p[2],p[0]]));assert.deepEqual(rejected,[]);assert.equal(reordered.length,5);
});
test('P3 drains before empty, calibration or untimed boundary and preserves stale upload guard',()=>{
 const Core=require('../seer-core'),assert=require('node:assert/strict');
 let timer;const visit={},guard=Core.createCaptureGuard(),seen=[];
 const order=Core.createCaptureOrder({scope:()=>visit,schedule:f=>{timer=f;return 1},cancel:()=>{timer=null}});
 const push=(id,stamp,barrier=false,upload=0)=>{const t=stamp===null?null:{unit:'ns',rpi_capture_finished_time:stamp,rpi_to_api_duration:upload};order.push(t,()=>seen.push([id,guard.accept(t)]),barrier)};
 push('score',20);push('hand',30);push('older',10);push('empty',40,true);
 assert.deepEqual(seen,[['older',null],['score',null],['hand',null],['empty',null]]);
 push('late',35);timer();assert.deepEqual(seen.at(-1),['late','out_of_order']);
 push('stale',50,false,5e9+1);assert.deepEqual(seen.at(-1),['stale','stale_upload']);
 push('queued',60);push('legacy',null);assert.deepEqual(seen.slice(-2),[['queued',null],['legacy',null]]);
});
test('P3 queued events cannot cross visit, manual review, or disconnect boundaries',()=>{
 const Core=require('../seer-core'),assert=require('node:assert/strict');
 let scope={},timer=null;const seen=[],drops=[];
 const order=Core.createCaptureOrder({scope:()=>scope,schedule:f=>{timer=f;return 1},cancel:()=>{timer=null},onDrop:t=>drops.push(t)});
 const push=id=>order.push({unit:'ns',rpi_capture_finished_time:id},()=>seen.push(id));
 push(1);scope={};push(2);timer();assert.deepEqual(seen,[2]);assert.equal(drops.length,1);
 push(3);scope=null;timer();assert.deepEqual(seen,[2]);assert.equal(drops.length,2);
 scope={};push(4);order.clear();assert.equal(timer,null);assert.deepEqual(seen,[2]);
 // Context may change while draining. Do not execute remaining events.
 order.push({unit:'ns',rpi_capture_finished_time:5},()=>{seen.push(5);scope={}});push(6);timer();
 assert.deepEqual(seen,[2,5]);assert.equal(drops.length,3);
});
