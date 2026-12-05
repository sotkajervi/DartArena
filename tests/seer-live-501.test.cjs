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

test('170 uses existing X01 engine, checkout and bust; other formats remain outside scope',()=>{
 for(const f of [170,'170',501,'501'])a.equal(S.supportsFormat(f),true);
 for(const f of [301,1001,null])a.equal(S.supportsFormat(f),false);
 a.equal(S.supportsMatch({format:170,doubleIn:true}),false);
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
