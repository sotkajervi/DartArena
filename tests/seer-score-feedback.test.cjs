const {test}=require('node:test'),a=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {buildScoreFeedback}=require('../seer-core.js');
const ids=['board_20261210_120001_001','board_20261210_120002_002','board_20261210_120003_003'];
const evidence=ids.map((captureId,i)=>({captureId,hit:['S20','T20','S5'][i]}));
const make=()=>buildScoreFeedback('board',123,evidence,['S20','T20','S1'],[false,false,true]);
test('feedback uses the capture of each dart, including later refinement, and only explicit changes',()=>{
 const report=make();a.deepEqual(report,{board_id:'board',report_id:123,payload:{scores:{1:20,2:60,3:5},manualScores:{1:20,2:60,3:1},dart1:ids[0],dart2:ids[1],dart3:ids[2]}});
 a.equal(buildScoreFeedback('board',123,evidence,['S20','T20','S1'],[false,false,false]),null);
 a.equal(buildScoreFeedback('board',123,evidence,['S20','T20','S5'],[true,true,true]),null);
 a.equal(buildScoreFeedback('board',123,evidence,['S20','T20','S1'],[false,false,true]).payload.dart3,ids[2]);
 a.equal(buildScoreFeedback('board',123,[...evidence.slice(0,2),{hit:'S5',captureId:null}],['S20','T20','S1'],[false,false,true]),null);
 a.equal(buildScoreFeedback('board',123,[...evidence.slice(0,2),{hit:'',captureId:null}],['S20','T20','S1'],[false,false,true]),null);
});
test('inferred missing dart remains null, not a false correction',()=>{
 const r=buildScoreFeedback('board',123,evidence.slice(0,2),['S20','S20','MISS'],[false,true,false]);
 a.equal(r.payload.scores[3],null);a.equal(r.payload.manualScores[3],null);a.ok(!('dart3' in r.payload));
});
test('server validates board, actual changes and darts, reconstructs provider event and user identity',async()=>{
 const {buildEvent}=await import('../supabase/functions/seer-score-feedback/feedback.mjs');
 const ctx={boardId:'board',userId:'verified-user',now:Date.UTC(2026,11,10)};
 const input={...make(),external_user_id:'spoofed',type:'board.sync'};
 const event=buildEvent(input,ctx);
 a.equal(event.type,'throw.feedback');a.equal(event.version,1);a.equal(event.data.external_user_id,'verified-user');a.equal(event.data.reported_at,'2026-12-10T00:00:00.000Z');a.equal(event.data.report_id,123);
 for(const mutation of [r=>r.board_id='other',r=>r.report_id=0,r=>r.payload.dart3='other_123',r=>delete r.payload.dart3,r=>r.payload.manualScores[3]=59,r=>r.payload.manualScores[3]=5,r=>r.payload.manualScores[3]=null,r=>delete r.payload.scores[2]]){
  const r=make();mutation(r);a.throws(()=>buildEvent(r,ctx));
 }
});
test('HMAC signs exact transmitted body and fresh timestamp/event id',async()=>{
 const {signEvent,buildEvent}=await import('../supabase/functions/seer-score-feedback/feedback.mjs');
 const event=buildEvent(make(),{boardId:'board',userId:'verified-user',now:0}),secret='synthetic-test-secret-not-a-real-credential';
 const eventId='00000000-0000-4000-8000-000000000001',timestamp='1796900000';
 const signed=await signEvent(event,'fixture-key',secret,{eventId,timestamp,cryptoImpl:crypto.webcrypto});
 a.equal(signed.headers['X-Autoscore-Signature'],crypto.createHmac('sha256',secret).update(timestamp+'.'+eventId+'.'+signed.body).digest('hex'));
 a.equal(signed.headers['X-Autoscore-Key-Id'],'fixture-key');a.equal(signed.headers['X-Autoscore-Event-Id'],eventId);a.equal(signed.headers['X-Autoscore-Timestamp'],timestamp);
 a.deepEqual(JSON.parse(signed.body),event);
});
test('feedback function checks authenticated user, Owner and server board before upstream call',()=>{
 const s=fs.readFileSync('supabase/functions/seer-score-feedback/index.ts','utf8'),up=s.indexOf('fetch("https://autoscoring.dartsorakel.com/v1/webhooks"');
 a.ok(up>0);for(const x of ['db.auth.getUser','db.rpc("is_owner")','owner.data!==true','SEER_FEEDBACK_BOARD_ID','buildEvent(JSON.parse(raw)'])a.ok(s.indexOf(x)>=0&&s.indexOf(x)<up,x);
 a.ok(!s.includes('SUPABASE_SERVICE_ROLE_KEY'));a.ok(s.includes('redirect:"error"'));
});

test('history shows only the latest candidate for each report and hides revoked candidates',()=>{
 const {feedbackCandidates}=require('../seer-core.js'),first={event:'feedback_candidate',report:make()},latest={event:'feedback_candidate',report:buildScoreFeedback('board',123,evidence,['S20','T20','S2'],[false,false,true])};
 const other={event:'feedback_candidate',report:{...make(),report_id:456}};
 a.deepEqual(feedbackCandidates([first,other,latest]).map(e=>e.report),[latest.report,other.report]);
 a.deepEqual(feedbackCandidates([first,other,latest,{event:'feedback_candidate_revoked',report_id:123}]).map(e=>e.report),[other.report]);
});
