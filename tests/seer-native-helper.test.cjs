const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=fs.readFileSync('seer-payload-helper-0.1.3.js');
const w={};vm.runInNewContext(source.toString('utf8'),{window:w,console});
const {AutoscoringBoard,parsePayload}=w.DartArenaSeerPayloadHelper;
function payload(i,n){
 return [{id:'synthetic-'+i},{calibration_id:'synthetic-cal',has_calibration_error:false,time:{rpi_change_time:10000000000+i*2000000000,rpi_capture_finished_time:10000000000+i*2000000000,rpi_to_api_duration:300000000,unit:'ns'}},...[0,1,2,3].flatMap(Cam=>[1,2,3].map(darts=>({Cam,darts,dx:darts<=n?100+60*darts+Cam*10:0,dy:darts<=n?300+darts*40+Cam*12:0,bbx:darts<=n?110+darts*60+Cam*10:0,bby:darts<=n?270+darts*40+Cam*12:0,c:darts<=n?180:0,score:darts<=n?[19,57,21][darts-1]:0,multiplier:darts<=n?[1,3,3][darts-1]:1,base_score:darts<=n?[19,19,7][darts-1]:0})))];
}
test('Pinned vendor bundle matches the locally verified upstream build',()=>a.equal(crypto.createHash('sha256').update(source).digest('hex'),'8c8f8a9e76d16282bc631f8a4dd270610198188b576c715bb9ba15863aafcb0b'));
test('Vendor recognizes three distinct darts and returns completed visit on reset',()=>{
 const b=new AutoscoringBoard();a.equal(b.addPayload(payload(0,0)).type,'reset');
 for(let i=1;i<=3;i++)a.equal(b.addPayload(payload(i,i)).type,'update');
 const u=b.addPayload(payload(4,0));a.equal(u.type,'reset');a.deepEqual(Array.from(u.endedTurn.darts,d=>d.score),[19,57,21]);a.equal(u.endedTurn.totalScore,97);a.equal(b.getTurn().dartsDetected,0);
});
test('Vendor rejects stale capture and upload over five seconds',()=>{
 const b=new AutoscoringBoard();b.addPayload(payload(4,0));a.equal(b.addPayload(payload(3,3)).type,'outdated');
 const late=payload(5,1);late[1].time.rpi_to_api_duration=6000000000;a.equal(b.addPayload(late).type,'tooOld');a.equal(b.getTurn().dartsDetected,0);
});
test('Precise timestamp parsing and existing CommonJS legacy API',()=>{
 a.equal(parsePayload('[{"id":"test"},{"time":{"rpi_capture_finished_time":1792142145226971600}}]')[1].time.rpi_capture_finished_time,'1792142145226971600');
 const c=require('../seer-core.js');a.equal(c.points('D25'),50);a.equal(typeof c.mountVisitPanel,'function');
});
