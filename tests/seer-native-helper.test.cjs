const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=fs.readFileSync('seer-payload-helper-0.1.3.js');
const w={};vm.runInNewContext(source.toString('utf8'),{window:w,console});
const {AutoscoringBoard,parsePayload,setLogger}=w.DartArenaSeerPayloadHelper;
function payload(i,n){
 return [{id:'synthetic-'+i},{calibration_id:'synthetic-cal',has_calibration_error:false,time:{rpi_change_time:10000000000+i*2000000000,rpi_capture_finished_time:10000000000+i*2000000000,rpi_to_api_duration:300000000,unit:'ns'}},...[0,1,2,3].flatMap(Cam=>[1,2,3].map(darts=>({Cam,darts,dx:darts<=n?100+60*darts+Cam*10:0,dy:darts<=n?300+darts*40+Cam*12:0,bbx:darts<=n?110+darts*60+Cam*10:0,bby:darts<=n?270+darts*40+Cam*12:0,c:darts<=n?180:0,score:darts<=n?[19,57,21][darts-1]:0,multiplier:darts<=n?[1,3,3][darts-1]:1,base_score:darts<=n?[19,19,7][darts-1]:0})))];
}
test('Pinned vendor bundle matches the locally verified upstream build',()=>a.equal(crypto.createHash('sha256').update(source.toString('utf8').replace(',setLogger:M.logger.setLogger','')).digest('hex'),'8c8f8a9e76d16282bc631f8a4dd270610198188b576c715bb9ba15863aafcb0b'));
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

function storageMock(){
 const m=new Map();return {get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
}
test('Native history survives new archive instance and is scoped per owner',()=>{
 const {createLogArchive}=require('../seer-core.js'),storage=storageMock(),now=()=>1796850000000;
 const one=createLogArchive(storage,'owner-1',now),id=one.newSession('online-cricket','abcdef123456');
 a.equal(one.append(id,1,{event:'score',throwId:'original-id',payload:[{id:'original-id'}]}),true);
 a.equal(one.append(id,2,{event:'hand_detected'}),true);
 const after=createLogArchive(storage,'owner-1',now),other=createLogArchive(storage,'owner-2',now);
 a.equal(after.list()[0].count,2);a.equal(after.read(id).events[0].payload[0].id,'original-id');
 a.equal(other.list().length,0);a.equal(other.read(id),null);
 other.remove(id);a.equal(after.list().length,1);
 after.remove(id);a.equal(after.read(id),null);
});
test('Native history expires after seven days and reports missing events',()=>{
 const {createLogArchive}=require('../seer-core.js'),storage=storageMock();let time=1796850000000;
 const archive=createLogArchive(storage,'owner',()=>time),id=archive.newSession('online','abcdef123456');
 archive.append(id,1,{event:'connected'});archive.append(id,3,{event:'score'});
 a.equal(archive.list()[0].partial,true);a.equal(archive.read(id).partial,true);
 time+=7*86400000+1;a.deepEqual(archive.list(),[]);a.equal(storage.length,0);
});
test('Native history quota failure does not throw into scoring',()=>{
 const {createLogArchive}=require('../seer-core.js'),storage=storageMock(),archive=createLogArchive(storage,'owner',()=>1796850000000),id=archive.newSession('online','abcdef123456');
 storage.setItem=()=>{throw Error('quota')};a.equal(archive.append(id,1,{event:'score'}),false);
});

test('Native helper covers known online adapters and supported tournament formats',()=>{
 const {nativeHelperMode:mode}=require('../seer-core.js'),prefix='dartarena-seer-';
 for(const [host,expected] of Object.entries({
  'online-x01_170':'online-170','online-x01_301':'online-301','online-x01_501':'online',
  'online-x01_1001':'online-1001','online-x01_2001':'online-2001',
  'online-chicago_1':'online-chicago-1','online-chicago_3':'online-chicago-3',
  'online-cricket':'online-cricket','online-half-it-standard':'online-half-it-standard',
  'online-half-it-dartcounter':'online-half-it-dartcounter','online-pentathlon':'online-pentathlon',
  'online-61':'online-61','online-jdc':'online-jdc'
 }))a.equal(mode(prefix+host),expected,host);
 a.equal(mode(prefix+'tournament-x01_501',true),'tournament');
 a.equal(mode(prefix+'tournament-x01_170',true),'tournament-170');
 for(const [host,expected] of Object.entries({'tournament-x01_301':'tournament-301','tournament-x01_1001':'tournament-1001','tournament-chicago_1':'tournament-chicago-1','tournament-chicago_3':'tournament-chicago-3','online-cricket':'tournament-chicago-cricket','tournament-rival':'tournament-rival'}))a.equal(mode(prefix+host,true),expected,host);
 for(const host of ['tournament-x01_2001','tournament-chicago_2','online-61','online-jdc','online-chicago_1','online-x01_501','online-pentathlon','online-half-it-standard','online-half-it-dartcounter'])a.equal(mode(prefix+host,true),null,host);
 a.equal(mode(prefix+'tournament-rival'),null);
 for(const host of ['local-501','online-x01_601','online-chicago_2','online-unknown','tournament-x01_501'])a.equal(mode(prefix+host),null,host);
});

test('Native ScoringArena and solo adapters share the same selection, without expanding tournament or local X01 yet',()=>{
 const {nativeHelperMode:mode}=require('../seer-core.js'),prefix='dartarena-seer-';
 for(const [host,expected] of Object.entries({'local-special':'local-special','pentathlon':'local-pentathlon','solo-61':'solo-61','solo-half-standard':'solo-half-standard','solo-half-dartcounter':'solo-half-dartcounter','solo-jdc':'solo-jdc'})){
   a.equal(mode(prefix+host),expected);a.equal(mode(prefix+host,true),null);
 }
 a.equal(mode(prefix+'local-501'),null);
});

test('Local X01 and standalone AI Rival opt into the same native engine, never tournament',()=>{
 const {nativeHelperMode:mode}=require('../seer-core.js');
 for(const host of ['local-x01','local-rival']){a.equal(mode('dartarena-seer-'+host),host);a.equal(mode('dartarena-seer-'+host,true),null)}
});

test('Debug logger is opt-in, can be turned off, and does not change results',()=>{
 const run=()=>{const b=new AutoscoringBoard();b.addPayload(payload(0,0));for(let i=1;i<=3;i++)b.addPayload(payload(i,i));return JSON.stringify(b.addPayload(payload(4,0)).endedTurn)};
 const expected=run(),trace=require('../seer-core.js').createDebugTrace();
 setLogger(trace.log);let actual;try{actual=run()}finally{setLogger(null)}
 a.equal(actual,expected);const captured=trace.finish();a.ok(captured.lines.length>0);
 run();a.deepEqual(trace.finish(),captured);
});
test('Debug trace retains first and last decisions and bounds log size',()=>{
 const trace=require('../seer-core.js').createDebugTrace();
 for(let i=0;i<100;i++)trace.log('decision '+i+' '+ 'x'.repeat(300),{Cam:2});
 const result=trace.finish();a.equal(result.lines.length,32);a.equal(result.omitted,68);a.equal(result.truncated,100);
 a.match(result.lines[0],/^decision 0 /);a.match(result.lines.at(-1),/^decision 99 /);a.ok(result.lines.every(l=>l.length<=240));
});
