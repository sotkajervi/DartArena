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
 for(const [host,expected] of Object.entries({'tournament-x01_301':'tournament-301','tournament-x01_1001':'tournament-1001','tournament-x01_2001':'tournament-2001','online-61':'tournament-61','online-jdc':'tournament-jdc','online-pentathlon':'tournament-pentathlon','online-half-it-standard':'tournament-half-it-standard','online-half-it-dartcounter':'tournament-half-it-dartcounter','tournament-chicago_1':'tournament-chicago-1','tournament-chicago_3':'tournament-chicago-3','online-cricket':'tournament-chicago-cricket','tournament-rival':'tournament-rival'}))a.equal(mode(prefix+host,true),expected,host);
 for(const host of ['tournament-chicago_2','online-chicago_1','online-x01_501'])a.equal(mode(prefix+host,true),null,host);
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


// Real native adapter and pinned vendor engine with fake socket, authoritative
// game tokens and deterministic timers. All payloads are synthetic.
async function nativeHarness({initialRest=501,actualRules=false,publicPlayer=false}={}){
 const base=require('../seer-core.js'),events=[],commits=[],confirmations=[],timers=new Map(),nodes=new Map();
 let seq=0,token={},rest=initialRest,preview=null,available=true,now=Date.now(),locked=false,connectCount=0,joinCount=0;const created=[];const account={board:'synthetic',userId:'owner',...(publicPlayer?{isOwner:false}:{})};
 const element=()=>({hidden:false,disabled:false,open:false,textContent:'',dataset:{},classList:{toggle(){}},
   setAttribute(){},addEventListener(n,fn){this['on'+n]=fn},querySelector(){return element()},querySelectorAll(){return []},
   append(){},before(){},after(){},close(){this.open=false},showModal(){this.open=true}});
 const get=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
 const handlers=new Map();
 const socket={active:true,on:(n,fn)=>handlers.set(n,fn),connect(){connectCount++;handlers.get('connect')?.()},disconnect(){handlers.get('disconnect')?.()},fire(n,p){handlers.get(n)?.(p)}};
 const core={...base,watchPlayerAccess:(db,a,fn)=>base.watchPlayerAccess(db,a,fn,{setTimer:(fn,delay)=>{timers.set(++seq,{fn,delay});return seq},clearTimer:id=>timers.delete(id)}),mountVisitPanel(){throw Error('legacy should not be selected')},
   buildCompactPanel:()=>get,createLogArchive:()=>({newSession:()=> 'synthetic',append:(_id,_seq,e)=>{events.push(e);return true}}),
   confirmDialog:async(message)=>{confirmations.push(message);return true},createSocket:()=>socket,closeSocket(){},join(){joinCount++},loadDependencies:async()=>{},renderConnectionStatus(){}};
 const document={currentScript:{src:'https://dartarena.test/seer-core.js'},createElement:()=>{const el=element();created.push(el);return el}};
 const location={href:'https://dartarena.test/local-head-to-head.html',pathname:'/local-head-to-head.html',search:''};
 const win={document,DartArenaSeerCore:core,DartArenaSeerPayloadHelper:w.DartArenaSeerPayloadHelper,
   DartArenaSeerAccount:{load:async()=>publicPlayer?null:account,loadPlayer:async()=>account},localStorage:{getItem:()=>publicPlayer?'legacy':'helper'},
   crypto:{getRandomValues:x=>x.fill(1)},addEventListener(){}};
 const adapter=fs.readFileSync('seer-core.js','utf8').split('// Owner-only native Payload Helper pilot. Legacy CommonJS API remains unchanged.')[1];
 vm.runInNewContext(adapter,{window:win,document,location,localStorage:win.localStorage,URL,URLSearchParams,structuredClone,queueMicrotask,Date:class extends Date{static now(){return now}},
   setTimeout:(fn,delay)=>{timers.set(++seq,{fn,delay});return seq},clearTimeout:id=>timers.delete(id),setInterval:()=>0,clearInterval(){}});
 const panel=win.DartArenaSeerCore.mountVisitPanel({element:element(),account,logPrefix:'dartarena-seer-local-x01',
   db:{auth:{onAuthStateChange(){}},rpc:async()=>({data:true})},context:()=>available?{state:token,rest,stage:'local-x01-501'}:null,layout(active,pending){locked=!!(active||pending)},
   resolveResult:(c,h,tracked,missOnly)=>actualRules?require('../seer-live-501.js').removedVisit(c.rest,h,tracked,missOnly):h.every(Boolean)?{hits:h,assumed:[]}:null,
   renderPreview:p=>{preview=p},commit:async(expected,h)=>{a.equal(expected,token);commits.push(Array.from(h));rest-=h.reduce((n,v)=>n+base.points(v),0);token={};return true}});
 await panel.connect();
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const runTimer=delay=>{for(const [id,t] of [...timers])if(t.delay===delay){timers.delete(id);t.fn()}};
 const score=p=>socket.fire('score',p);
 const firstVisit=()=>{score(payload(0,0));for(let i=1;i<=3;i++)score(payload(i,i))};
 const manualVisit=async()=>{firstVisit();get('saEnd').onclick();await flush();get('saSaveEdit').onclick();await flush();a.equal(commits.length,1)};
 const newDart=i=>{const p=payload(i,1);for(const d of p.slice(2))if(d.dx){d.dx+=350;d.dy+=250;d.bbx+=350;d.bby+=250}return p};
 return {events,commits,confirmations,get,score,socket,runTimer,flush,firstVisit,manualVisit,newDart,created,preview:()=>preview,changeContext(){token={}},setAvailable(v){available=v},locked:()=>locked,advance(ms){now+=ms;panel.sync()},counts:()=>({connectCount,joinCount}),pendingTimers:()=>[...timers.values()].map(t=>t.delay),stop:()=>panel.stop()};
}

test('Native completed visit survives silent calibration and auto-submits only after verified reset',async()=>{
 const h=await nativeHarness({actualRules:true});h.firstVisit();timedHand(h,4);
 const changed=payload(5,3);changed[1].calibration_id='new-cal';changed[1].is_calibration_reloaded=1;h.score(changed);
 a.ok(h.events.some(e=>e.event==='calibration_complete_visit_preserved'));a.ok(!h.events.some(e=>e.event==='calibration_fault'));
 a.equal(h.get('saSaveEdit').disabled,true);h.runTimer(0);await h.flush();a.equal(h.commits.length,0);
 const reset=payload(6,0);reset[1].calibration_id='new-cal';h.score(reset);
 h.runTimer(0);await h.flush();a.deepEqual(h.commits,[['S19','T19','T7']]);
 a.equal(h.events.find(e=>e.event==='visit_confirmed').reason,'auto_reset');
 const stale=payload(7,1);h.score(stale);a.equal(h.events.filter(e=>e.event!=='score_perf').at(-1).decision,'outdated');
 const actualFault=payload(8,1);actualFault[1].calibration_id='new-cal';actualFault[1].has_calibration_error=true;h.score(actualFault);
 a.ok(h.events.some(e=>e.event==='calibration_fault'&&e.calibrationError===true));
});
test('Native documented silent reload between darts preserves matching hits and completes normally',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.score(payload(1,1));
 const second=payload(2,2);second[1].calibration_id='new-cal';second[1].is_calibration_reloaded=1;h.score(second);
 a.equal(h.preview().hits[0],'S19');a.equal(h.preview().hits[1],'T19');
 const third=payload(3,3);third[1].calibration_id='new-cal';h.score(third);
 const reset=payload(4,0);reset[1].calibration_id='new-cal';h.score(reset);h.runTimer(0);await h.flush();
 a.deepEqual(h.commits,[['S19','T19','T7']]);
 a.ok(h.events.some(e=>e.event==='calibration_continued'));
 a.ok(!h.events.some(e=>e.event==='calibration_hit_conflict'));
});
test('Native unexpected generation switch with unresolved darts remains a manual review',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.score(payload(1,1));
 const second=payload(2,2);second[1].calibration_id='unexpected';h.score(second);
 const reset=payload(3,0);reset[1].calibration_id='unexpected';h.score(reset);
 h.runTimer(0);h.runTimer(800);await h.flush();
 a.equal(h.commits.length,0);
 a.ok(h.events.some(e=>e.event==='visit_review'&&e.manual));
});
test('Native calibration success notification is logged without switching the scoring generation',async()=>{
 const h=await nativeHarness({actualRules:true});h.score(payload(0,0));h.score(payload(1,1));
 h.socket.fire('calibration-successfully',JSON.stringify({calibration_id:'next-cal',time:12345,last_calibration_time:12.345}));
 a.ok(h.events.some(e=>e.event==='calibration-successfully'&&e.calibrationId==='next-cal'&&e.time===12345));
 h.score(payload(2,2));h.score(payload(3,3));h.score(payload(4,0));h.runTimer(0);await h.flush();
 a.deepEqual(h.commits,[['S19','T19','T7']]);
 a.ok(!h.events.some(e=>e.event==='calibration_changed'));
});
test('Native completed visit can auto-submit on a new calibration reset itself',async()=>{
 const h=await nativeHarness({actualRules:true});h.firstVisit();
 const reset=payload(4,0);reset[1].calibration_id='new-cal';reset[1].is_calibration_reloaded=1;h.score(reset);
 h.runTimer(0);await h.flush();
 a.deepEqual(h.commits,[['S19','T19','T7']]);
});

test('Native missing reset recovers first new dart only after an accepted manual visit',async()=>{
 const h=await nativeHarness();await h.manualVisit();
 h.score(h.newDart(6));a.equal(h.events.filter(e=>e.event!=='score_perf').at(-1).decision,'awaiting_late_reset');
 h.runTimer(350);a.ok(h.events.some(e=>e.event==='missing_reset_recovered'));
 a.equal(h.preview().hits[0],'S19');a.equal(h.commits.length,1);
});

test('Native late reset retains next visit dart when captured after reset',async()=>{
 const h=await nativeHarness();await h.manualVisit();
 h.score(h.newDart(6));h.score(payload(5,0));h.runTimer(350);
 a.equal(h.preview().hits[0],'S19');a.equal(h.commits.length,1);
 a.ok(!h.events.some(e=>e.event==='missing_reset_recovered'));
});

test('Native pending recovery cannot cross an authoritative game token change',async()=>{
 const h=await nativeHarness();await h.manualVisit();
 h.score(h.newDart(6));h.changeContext();h.runTimer(350);
 a.equal(h.preview(),null);a.equal(h.commits.length,1);
 a.ok(!h.events.some(e=>e.event==='missing_reset_recovered'));
});

test('Native idle disconnect can rejoin but occupied disconnect falls back to manual',async()=>{
 const h=await nativeHarness();h.socket.fire('disconnect');
 a.ok(h.events.some(e=>e.event==='reconnecting'));a.equal(h.locked(),false);
 h.socket.fire('connect');a.equal(h.locked(),false);h.socket.fire('board_status',{status:'in_game',board_connected:true,last_calibration_at:123,problems:[]});
 h.get('saRearm').onclick();h.firstVisit();
 h.socket.fire('disconnect');a.ok(h.events.some(e=>e.event==='recovery_visit_uncertain'));a.equal(h.locked(),false);a.equal(h.commits.length,0);
});

test('Native verified reset commits two detected darts plus a bounce-out without confirmation',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.score(payload(1,1));h.score(payload(2,2));
 a.equal(h.commits.length,0);
 h.socket.fire('hand_detected');
 h.score(payload(3,0));h.runTimer(800);h.runTimer(0);await h.flush();
 a.deepEqual(h.commits,[['S19','T19','MISS']]);
 a.ok(h.events.some(e=>e.event==='unobserved_darts_as_miss'&&e.slots.join(',')==='3'));
 h.score(payload(3,0));h.runTimer(0);await h.flush();a.equal(h.commits.length,1);
});

test('Native manual end does not silently assume an unobserved dart',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.score(payload(1,1));h.score(payload(2,2));
 h.get('saEnd').onclick();await h.flush();h.runTimer(0);
 a.equal(h.commits.length,0);a.equal(h.get('saSaveEdit').disabled,true);
 a.ok(!h.events.some(e=>e.event==='unobserved_darts_as_miss'));
});

test('Native empty-board reset alone does not register three misses',async()=>{
 const h=await nativeHarness({actualRules:true});h.score(payload(0,0));h.score(payload(1,0));h.runTimer(0);await h.flush();
 a.equal(h.commits.length,0);
});

function timedHand(h,i){
 const p=payload(i,0);
 h.socket.fire('hand_detected',JSON.stringify({time:{unit:'ns',rpi_capture_finished_time:String(p[1].time.rpi_capture_finished_time)}}));
}
test('Native accepts a late pre-hand third dart, even after a reset overtakes it',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.score(payload(1,1));h.score(payload(2,2));
 timedHand(h,4);h.score(payload(5,0));
 h.score(payload(3,3));h.runTimer(800);h.runTimer(0);await h.flush();
 a.deepEqual(h.commits,[['S19','T19','T7']]);
 a.ok(h.events.some(e=>e.event==='late_pre_hand_score'));
 a.ok(!h.events.some(e=>e.event==='unobserved_darts_as_miss'));
});
test('Native ignores a post-hand occupied frame and blocks an unsafe inferred miss',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.score(payload(1,1));h.score(payload(2,2));
 timedHand(h,3);h.score(payload(4,3));h.score(payload(5,0));
 h.runTimer(800);h.runTimer(0);await h.flush();
 a.equal(h.commits.length,0);
 a.ok(h.events.some(e=>e.event==='unobserved_dart_uncertain'));
 a.ok(!h.events.some(e=>e.event==='unobserved_darts_as_miss'));
});
test('Native missing hand timestamp cannot convert an observed possible third dart into MISS',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.score(payload(1,1));h.score(payload(2,2));
 h.socket.fire('hand_detected');h.score(payload(3,3));h.score(payload(4,0));h.runTimer(800);h.runTimer(0);await h.flush();
 a.equal(h.commits.length,0);
 a.ok(h.events.some(e=>e.event==='unobserved_dart_uncertain'));
});
test('Native held reset cannot submit against a changed game token',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.score(payload(1,1));h.score(payload(2,2));h.score(payload(3,0));
 h.changeContext();h.runTimer(800);h.runTimer(0);await h.flush();
 a.equal(h.commits.length,0);
});

test('Native browser timings correlate by throw ID and preserve score decisions',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.firstVisit();h.score(payload(4,0));h.runTimer(0);await h.flush();
 a.deepEqual(h.commits,[['S19','T19','T7']]);
 const samples=h.events.filter(e=>e.event==='score_perf');
 a.equal(samples.length,5);
 for(const sample of samples){
   a.ok(h.events.some(e=>e.event==='score'&&e.throwId===sample.throwId&&e.decision===sample.decision));
   for(const key of ['parseMs','helperMs','logMs','archiveMs','syncMs','previewMs','handlerMs','receiveToDomMs'])
     a.ok(Number.isFinite(sample[key])&&sample[key]>=0,key);
   a.ok(sample.receiveToDomMs<=sample.handlerMs);
 }
 const commit=h.events.find(e=>e.event==='visit_confirmed');
 a.ok(Number.isFinite(commit.commitMs)&&commit.commitMs>=0);
 a.ok(commit.submitMs>=commit.commitMs);
});


test('Native START directly arms the current turn without a confirmation dialog',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.get('saRearm').onclick();
 a.equal(h.confirmations.length,0);
 a.equal(h.events.filter(e=>e.event==='armed'&&e.reason==='manual').length,1);
 h.get('saRearm').onclick();
 a.equal(h.events.filter(e=>e.event==='armed').length,1);
 for(let i=1;i<=3;i++)h.score(payload(i,i));
 h.get('saEnd').onclick();await h.flush();
 a.equal(h.confirmations.length,1);
 a.equal(h.commits.length,0);
 h.get('saSaveEdit').onclick();await h.flush();
 a.deepEqual(h.commits,[['S19','T19','T7']]);
});
test('Native START does not arm while no human turn exists',async()=>{
 const h=await nativeHarness({actualRules:true});h.setAvailable(false);
 h.get('saRearm').onclick();a.equal(h.confirmations.length,0);
 a.ok(!h.events.some(e=>e.event==='armed'));
});


// Real helper with synthetic captures: no change to the vendor itself.
function checkoutPayload(i,n){
 const p=payload(i,n);
 for(const d of p.slice(2))if(d.dx){d.base_score=20;d.multiplier=d.darts===1?1:2;d.score=d.base_score*d.multiplier}
 return p;
}
test('Native locks S20 D20 on hand with 60 left, ignores a late duplicate D20 and waits for reset',async()=>{
 const h=await nativeHarness({actualRules:true,initialRest:60});
 h.score(checkoutPayload(0,0));h.score(checkoutPayload(1,1));h.score(checkoutPayload(2,2));
 timedHand(h,4);
 a.ok(h.events.some(e=>e.event==='checkout_locked'&&e.hits.join(',')==='S20,D20'));
 h.score(checkoutPayload(3,3)); // Timestamp before hand, arrives after hand.
 a.ok(h.events.some(e=>e.event==='score'&&e.decision==='checkout_locked_ignored'));
 a.equal(h.commits.length,0);h.runTimer(0);await h.flush();a.equal(h.commits.length,0);
 h.score(checkoutPayload(5,0));h.runTimer(0);await h.flush();
 a.ok(!h.events.some(e=>e.event==='score'&&e.decision==='reset_buffered'));
 a.deepEqual(h.commits,[['S20','D20']]);
 h.score(checkoutPayload(5,0));h.runTimer(0);await h.flush();a.equal(h.commits.length,1);
});
test('Native checkout lock accepts a proven late second dart, not the following extra dart',async()=>{
 const h=await nativeHarness({actualRules:true,initialRest:60});
 h.score(checkoutPayload(0,0));h.score(checkoutPayload(1,1));timedHand(h,4);
 h.score(checkoutPayload(2,2));h.score(checkoutPayload(3,3));
 a.ok(h.events.some(e=>e.event==='checkout_locked'));
 h.score(checkoutPayload(5,0));h.runTimer(0);await h.flush();
 a.ok(!h.events.some(e=>e.event==='score'&&e.decision==='reset_buffered'));
 a.deepEqual(h.commits,[['S20','D20']]);
});
test('Native early checkout lock does not carry over to a different turn',async()=>{
 const h=await nativeHarness({actualRules:true,initialRest:60});
 h.score(checkoutPayload(0,0));h.score(checkoutPayload(1,1));h.score(checkoutPayload(2,2));timedHand(h,3);
 h.changeContext();h.score(checkoutPayload(4,0));h.runTimer(800);h.runTimer(0);await h.flush();
 a.equal(h.commits.length,0);
});
test('Native non-checkout late third dart is still accepted',async()=>{
 const h=await nativeHarness({actualRules:true,initialRest:100});
 h.score(checkoutPayload(0,0));h.score(checkoutPayload(1,1));h.score(checkoutPayload(2,2));timedHand(h,4);
 h.score(checkoutPayload(3,3));h.score(checkoutPayload(5,0));h.runTimer(800);h.runTimer(0);await h.flush();
 a.ok(!h.events.some(e=>e.event==='checkout_locked'));
 a.deepEqual(h.commits,[['S20','D20','D20']]);
});


test('Native early bust ignores frustration dart before hand, commits once after reset',async()=>{
 const h=await nativeHarness({actualRules:true,initialRest:40});
 h.score(checkoutPayload(0,0));h.score(checkoutPayload(1,1));h.score(checkoutPayload(2,2));
 a.ok(h.events.some(e=>e.event==='bust_locked'&&e.hits.join(',')==='S20,D20'));
 h.score(checkoutPayload(3,3));
 a.ok(h.events.some(e=>e.event==='score'&&e.decision==='bust_locked_ignored'));
 a.equal(h.commits.length,0);
 timedHand(h,4);h.score(checkoutPayload(5,0));h.runTimer(0);await h.flush();
 a.ok(!h.events.some(e=>e.event==='score'&&e.decision==='reset_buffered'));
 a.deepEqual(h.commits,[['S20','D20']]);
 h.score(checkoutPayload(5,0));h.runTimer(0);await h.flush();a.equal(h.commits.length,1);
});
test('Native correction of a locked bust requires review and cannot assume a discarded dart was a miss',async()=>{
 const h=await nativeHarness({actualRules:true,initialRest:40});
 h.score(checkoutPayload(0,0));h.score(checkoutPayload(1,1));h.score(checkoutPayload(2,2));h.score(checkoutPayload(3,3));
 h.get('saTile1').onclick();
 h.get('saPicker').onclick({target:{closest:()=>({dataset:{hit:'S1'}})}});
 a.ok(h.events.some(e=>e.event==='terminal_lock_edited'));
 timedHand(h,4);h.score(checkoutPayload(5,0));h.runTimer(800);h.runTimer(0);await h.flush();
 a.equal(h.commits.length,0);a.equal(h.get('saSaveEdit').disabled,true);
 a.ok(!h.events.some(e=>e.event==='unobserved_darts_as_miss'));
 h.get('saTile2').onclick();h.get('saPicker').onclick({target:{closest:()=>({dataset:{hit:'MISS'}})}});
 h.get('saSaveEdit').onclick();await h.flush();
 a.deepEqual(h.commits,[['S20','S1','MISS']]);
});


test('Public player uses native SEER even with stale legacy preference, without Owner controls or archive',async t=>{
 const h=await nativeHarness({actualRules:true,publicPlayer:true});t.after(()=>h.stop());
 a.ok(h.pendingTimers().includes(300000),'reserve check uses virtual time');
 a.equal(h.created.find(e=>e.id==='saHelperDebug').hidden,true);
 a.equal(h.created.find(e=>e.href==='./owner-seer-log.html').hidden,true);
 a.equal(h.created.find(e=>e.textContent==='Standard SEER'||e.textContent==='Vanlig SEER').hidden,true);
 h.firstVisit();timedHand(h,4);h.score(payload(5,0));h.runTimer(0);await h.flush();
 a.deepEqual(h.commits,[['S19','T19','T7']]);a.equal(h.events.length,0,'no Owner archive writes');
 h.runTimer(300000);await h.flush();a.ok(h.pendingTimers().includes(300000));
 h.stop();a.ok(!h.pendingTimers().includes(300000),'disconnect cancels reserve check');
});


test('Native named logs keep game, opponent, date and short match identifier; old exports retain fallback',()=>{
 const {logFilename}=require('../seer-core.js');
 const data={events:[{event:'match_context',mode:'tournament',game:'501',opponent:'Mikael / Test',at:'2026-12-13T21:10:00.000Z',matchId:'12345678-0000-0000-0000-000000000000'}]};
 a.equal(logFilename(data,'old.json'),'seer-helper-tournament-501-Mikael-Test-2026-12-13T21-10-00-000Z-12345678.json');
 a.equal(logFilename({events:[]},'old.json'),'old.json');
});

test('Native idle board fault waits for health, ignores fault-period scoring and requires empty board confirmation',async()=>{
 const h=await nativeHarness();
 h.socket.fire('board_status',{status:'no_ping',board_connected:false,problems:[]});
 a.ok(h.events.some(e=>e.event==='board_recovery_wait'&&e.reason==='board_offline'));
 h.score(payload(1,1));h.score(payload(2,0));h.runTimer(0);await h.flush();a.equal(h.commits.length,0);
 h.socket.fire('board_status',{status:'error',board_connected:true,problems:['calibration_failed']});
 a.ok(h.events.some(e=>e.event==='board_recovery_status'&&e.reason==='calibration_error'));
 h.socket.fire('board_status',{status:'in_game',board_connected:true,last_calibration_at:123,problems:[]});
 a.ok(h.events.some(e=>e.event==='board_recovered_requires_start'));
 h.score(payload(3,0));h.score(payload(4,1));a.equal(h.preview(),null);a.equal(h.get('saRearm').hidden,false);
 h.get('saRearm').onclick();h.score(payload(5,1));h.score(payload(6,2));h.score(payload(7,3));h.score(payload(8,0));h.runTimer(0);await h.flush();a.equal(h.commits.length,1);
});

test('Native board fault during an occupied visit falls back to manual, no auto-commit',async()=>{
 const h=await nativeHarness();h.firstVisit();
 h.socket.fire('board_status',{status:'no_ping',board_connected:false,problems:[]});
 a.ok(h.events.some(e=>e.event==='recovery_visit_uncertain'));a.equal(h.commits.length,0);
 h.socket.fire('board_status',{status:'in_game',board_connected:true,last_calibration_at:123,problems:[]});h.score(payload(5,0));h.runTimer(0);await h.flush();a.equal(h.commits.length,0);a.equal(h.get('saRearm').hidden,false);a.equal(h.locked(),false);
});

test('Native board recovery timeout leaves status monitoring active and does not replay darts',async()=>{
 const h=await nativeHarness();h.socket.fire('board_status',{status:'error',board_connected:true,problems:[]});
 h.runTimer(120000);a.equal(h.events.at(-1).event,'board_recovery_timeout');a.equal(h.locked(),false);
 h.socket.fire('board_status',{status:'in_game',board_connected:true,last_calibration_at:123,problems:[]});a.ok(h.events.some(e=>e.event==='board_recovered_requires_start'));
 a.equal(h.get('saRearm').hidden,false);a.equal(h.commits.length,0);h.get('saRearm').onclick();a.equal(h.locked(),true);
});

const healthyRecovery={status:'in_game',board_connected:true,last_calibration_at:123,problems:[]};
test('Native transport recovery leaves manual scoring available until healthy board and explicit Start',async()=>{
 const h=await nativeHarness();h.score(payload(0,0));h.socket.fire('disconnect');
 a.equal(h.locked(),false);a.equal(h.pendingTimers().filter(n=>n===120000).length,1);
 h.socket.fire('board_status',healthyRecovery);a.equal(h.get('saRearm').hidden,true,'stale health before transport join');
 h.socket.fire('connect_error');h.socket.fire('connect');a.equal(h.locked(),false);
 h.socket.fire('board_status',{...healthyRecovery,board_connected:undefined});a.equal(h.get('saRearm').hidden,true);
 h.socket.fire('board_status',healthyRecovery);a.equal(h.get('saRearm').hidden,false);a.equal(h.locked(),false);
 h.changeContext();h.score(payload(3,3));h.socket.fire('hand_detected');h.score(payload(4,0));
 h.runTimer(0);await h.flush();a.equal(h.commits.length,0);a.equal(h.get('saRearm').hidden,false);
 h.get('saRearm').onclick();a.equal(h.locked(),true);
 h.score(payload(2,1));a.ok(h.events.some(e=>e.event==='score'&&e.decision==='recovery_outdated'));
 h.score(payload(5,1));h.score(payload(6,2));h.score(payload(7,3));h.score(payload(8,0));h.runTimer(0);await h.flush();
 a.equal(h.commits.length,1);
});
test('Native heartbeat timeout reopens transport once, remains manual until board is healthy',async()=>{
 const h=await nativeHarness();h.advance(35001);
 a.deepEqual(h.counts(),{connectCount:2,joinCount:2});a.equal(h.locked(),false);
 a.ok(h.events.some(e=>e.event==='board_recovery_wait'&&e.reason==='heartbeat_timeout'));
 h.advance(35001);a.deepEqual(h.counts(),{connectCount:2,joinCount:2});
 h.socket.fire('board_status',healthyRecovery);a.equal(h.locked(),false);
 h.get('saRearm').onclick();a.equal(h.locked(),true);
});
test('Native overlapping transport and calibration failures log one timeout but keep monitoring',async()=>{
 const h=await nativeHarness();h.socket.fire('disconnect');h.socket.fire('connect');h.socket.fire('calibration-failed');
 h.socket.fire('disconnect');h.socket.fire('connect_error');
 a.equal(h.pendingTimers().filter(n=>n===120000).length,1);
 h.runTimer(120000);a.equal(h.events.at(-1).event,'board_recovery_timeout');a.equal(h.locked(),false);
 h.socket.fire('connect');h.socket.fire('board_status',healthyRecovery);a.equal(h.locked(),false);
 a.ok(h.events.some(e=>e.event==='board_recovered_requires_start'));a.equal(h.get('saRearm').hidden,false);
});
test('Native explicit disconnect cancels recovery and ignores late reconnect callbacks',async()=>{
 const h=await nativeHarness();h.socket.fire('disconnect');h.get('saManual').onclick();
 a.equal(h.pendingTimers().filter(n=>n===120000).length,0);h.socket.fire('connect');h.socket.fire('board_status',healthyRecovery);
 a.equal(h.locked(),false);a.equal(h.events.at(-1).event,'manual_disconnect');
});
test('Native idle calibration fault in a score payload uses the same recovery guard',async()=>{
 const h=await nativeHarness();const p=payload(1,0);p[1].has_calibration_error=true;h.score(p);
 a.ok(h.events.some(e=>e.event==='board_recovery_wait'&&e.reason==='calibration_error'));a.equal(h.locked(),false);
 h.socket.fire('board_status',healthyRecovery);a.equal(h.get('saRearm').hidden,false);a.equal(h.locked(),false);
});

function freshRecoveryReset(i,n=0){const p=payload(i,n),stamp=String(BigInt(Date.now()+1000)*1000000n);p[1].time.rpi_capture_finished_time=stamp;p[1].time.rpi_change_time=stamp;return p}
test('Clean native visit can automatically rearm only on a fresh verified empty board',async()=>{
 const h=await nativeHarness();h.score(payload(0,0));h.socket.fire('board_status',{status:'no_ping',board_connected:false,problems:[]});
 h.runTimer(120000);h.socket.fire('board_status',healthyRecovery);
 h.score(payload(1,0));a.equal(h.locked(),false,'old reset cannot rearm');
 h.score(freshRecoveryReset(2));a.equal(h.locked(),true);a.ok(h.events.some(e=>e.decision==='recovery_verified_reset'));a.equal(h.commits.length,0);
});
test('Native recovery never auto-arms an occupied or changed visit',async()=>{
 for(const changed of [false,true]){
  const h=await nativeHarness();h.score(payload(0,0));if(!changed)h.score(payload(1,1));
  h.socket.fire('board_status',{status:'no_ping',board_connected:false,problems:[]});if(changed)h.changeContext();
  h.socket.fire('board_status',healthyRecovery);h.score(freshRecoveryReset(3));a.equal(h.locked(),false);a.equal(h.commits.length,0);a.equal(h.get('saRearm').hidden,false);
 }
});
test('Local native X01 stores an explicit scoring choice independently of temporary input layout',()=>{
 const s=fs.readFileSync('seer-live-501.js','utf8');a.match(s,/onScoringMode\(mode\)\{if\(current\(\)\?\.status!=='finished'\)remember\(mode\)\}/);
 a.doesNotMatch(s,/remember\(next\?'seer':'manual'\)/);
});


test('Native slow status without problems list restores connectivity but does not replay uncertain darts',async()=>{
 for(const status of ['slow_event','very_slow_event']){
  const h=await nativeHarness();h.score(payload(0,0));h.score(payload(1,1));
  h.socket.fire('board_status',{status:'no_ping',board_connected:false,problems:[]});
  h.runTimer(120000);
  h.socket.fire('board_status',{status,board_connected:true,last_calibration_at:123});
  a.ok(h.events.some(e=>e.event==='board_status'&&e.status===status&&e.problemCount===null&&e.recoveryEligible===true));
  a.ok(h.events.some(e=>e.event==='board_recovered_requires_start'));a.equal(h.get('saRearm').hidden,false);
  h.score(freshRecoveryReset(2));a.equal(h.locked(),false);a.equal(h.commits.length,0);
 }
});
test('Native slow status does not bypass an explicit device problem or missing calibration',async()=>{
 const h=await nativeHarness();h.socket.fire('board_status',{status:'no_ping',board_connected:false,problems:[]});
 for(const health of [
  {status:'slow_event',board_connected:true,last_calibration_at:123,problems:['calibration_failed']},
  {status:'slow_event',board_connected:true,last_calibration_at:123,problems:['unknown_fault']},
  {status:'slow_event',board_connected:true},
  {status:'slow_event',board_connected:false,last_calibration_at:123}
 ]){
  h.socket.fire('board_status',health);a.equal(h.get('saRearm').hidden,true);
 }
 a.ok(!h.events.some(e=>e.event==='board_recovered_requires_start'));
});
test('Native explicit initial Start can recover on a fresh verified empty snapshot without a previous capture',async()=>{
 const h=await nativeHarness();h.get('saRearm').onclick();a.equal(h.locked(),true);
 h.socket.fire('board_status',{status:'slow_event',board_connected:false});
 a.ok(h.events.some(e=>e.event==='board_recovery_wait'&&e.autoEligible===true));
 h.socket.fire('board_status',{status:'slow_event',board_connected:true,last_calibration_at:123});
 a.equal(h.locked(),false);h.score(freshRecoveryReset(1));a.equal(h.locked(),true);a.equal(h.commits.length,0);
});
test('Native diagnostic logs identify the DartArena build separately from vendor version',async()=>{
 const h=await nativeHarness();a.equal(h.events.find(e=>e.event==='connected').dartArenaVersion,'20261217-emptyrevision1');
 a.match(fs.readFileSync('seer-core.js','utf8'),/native-v1',dartArenaVersion,vendorVersion:/);
});

test('Native correction retains verified empty board and scores next visit without Start',async()=>{
 for(const beforeFrame of [true,false]){
  const h=await nativeHarness({actualRules:true});
  h.score(payload(0,0));h.changeContext();
  if(beforeFrame)h.advance(500);
  h.score(payload(1,1));h.score(payload(2,2));h.score(payload(3,3));h.score(payload(4,0));
  h.runTimer(0);await h.flush();
  a.deepEqual(h.commits,[['S19','T19','T7']]);
  a.ok(h.events.some(e=>e.event==='turn_changed'&&e.emptyBoundaryPreserved===true));
  a.equal(h.counts().connectCount,1);
 }
});
test('Native temporarily unavailable context preserves empty board but not a partial visit',async()=>{
 const h=await nativeHarness({actualRules:true});
 h.score(payload(0,0));h.setAvailable(false);h.advance(500);
 a.equal(h.preview(),null);h.changeContext();h.setAvailable(true);h.advance(500);
 a.ok(h.preview());a.equal(h.get('saRearm').hidden,true);
 h.score(payload(1,1));h.changeContext();h.advance(500);
 a.equal(h.preview(),null);a.equal(h.get('saRearm').hidden,false);
 a.ok(h.events.some(e=>e.event==='turn_changed'&&e.emptyBoundaryPreserved===false));
 a.equal(h.commits.length,0);
});
test('Native manual empty-board confirmation remains valid after remote correction',async()=>{
 const h=await nativeHarness();h.get('saRearm').onclick();h.changeContext();h.advance(500);
 a.ok(h.preview());a.equal(h.get('saRearm').hidden,true);
 a.ok(h.events.some(e=>e.event==='turn_changed'&&e.emptyBoundaryPreserved===true));
 a.equal(h.commits.length,0);
});
