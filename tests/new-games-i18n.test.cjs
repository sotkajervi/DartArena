'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
function i18n(){
  const doc={
    head:{appendChild(){}},body:null,documentElement:{lang:'nb'},
    title:'DartArena',readyState:'loading',
    createElement(){return {setAttribute(){},appendChild(){},classList:{add(){},toggle(){}}}},
    addEventListener(){},dispatchEvent(){}
  };
  const win={};
  vm.runInNewContext(read('dartarena-i18n.js'),{
    window:win,document:doc,
    localStorage:{getItem(){return 'en'},setItem(){}},
    CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options?.detail}}
  });
  return {api:win.DartArenaI18n,doc};
}

test('New game labels and dynamic messages translate and restore Norwegian',()=>{
 const {api}=i18n();
 const cases=[
 ['Kampforløp','Match history'],
 ['HØYESTE I LEGET','HIGHEST IN LEG'],
 ['ØVELSE 4 AV 7','EVENT 4 OF 7'],
 ['HALF-IT · MÅL 3/7','HALF-IT · TARGET 3/7'],
 ['NESTE ØVELSE →','NEXT EVENT →'],
 ['Velg rekordopptak','Select personal best recording'],
 ['Din beste: ingen fullført Pentathlon-kamp ennå.','Your best: no completed Pentathlon match yet.'],
 ['Neste øvelse er klar. Åse starter.','The next event is ready. Åse starts.'],
 ['Registrert 60. Bjørn kaster nå.','Recorded 60. Bjørn is throwing now.'],
 ['Løpet er i gang! Åse kaster først.','The race is underway! Åse throws first.'],
 ['3 RUNDER','3 LAPS'],
 ['2 / 3 RUNDER','2 / 3 LAPS'],
 ['Kunne ikke gjenoppta: offline','Could not resume: offline'],
 ['3 forsøk','3 attempts']
 ];
 for(const [no,en] of cases)assert.equal(api.t(no),en,no);
 api.setLanguage('no');
 for(const [no] of cases)assert.equal(api.t(no),no);
 api.setLanguage('en');
 for(const [no,en] of cases)assert.equal(api.t(no),en);
});
test('New games load shared language support',()=>{
 for(const page of ['61-match.html','pentathlon-2p.html','pentathlon-top10.html','pentathlon-rejoin.html','scoringarena.html','arcade-racing.html']){
  assert.match(read(page),/dartarena-i18n\.js/,page);
 }
});

test('Persistent heatmap and new 61 messages translate both directions',()=>{
 const {api}=i18n();
 const cases=[["Mitt heatmap · 501","My heatmap · 501"],["Periode","Period"],["Siste 30 dager","Last 30 days"],["Siste 90 dager","Last 90 days"],["Personlig heatmap","Personal heatmap"],["Laster lagrede treff…","Loading saved hits…"],["Ingen lagrede treff i perioden.","No saved hits in this period."],["Kunne ikke laste heatmap-data.","Could not load heatmap data."],["Kunne ikke hente lagrede heatmap-data.","Could not retrieve saved heatmap data."],["Ingen registrerte heatmap-data for denne kampen.","No heatmap data recorded for this match."],["Kameraestimater, ikke poengfasit. Lagrede treffposisjoner vises når kalibrert kamera har registrert dem.","Camera estimates, not definitive scoring. Saved hit positions are shown when recorded by a calibrated camera."],["Kameraestimater, ikke poengfasit. Kun fullførte ordinære 501-kamper.","Camera estimates, not definitive scoring. Completed regular 501 matches only."],["▶ START TID","▶ START TIMER"],["▶ FORTSETT","▶ RESUME"],["Venter på felles start","Waiting for both players to start"],["Begge klare? Start tiden","Both ready? Start the timer"],["Felles servertid aktiv","Shared server timer active"],["Pauset","Paused"],["Pauset · tiden står stille","Paused · timer stopped"],["Kampen er pauset. Tiden står stille.","Match paused. The timer is stopped."],["Kampen fortsetter.","Match resumed."],["Kunne ikke endre pause.","Could not change pause state."],["Tiden er ute – legen må avgjøres.","Time is up – the leg must be decided."],["Tiden ute · avgjør leg…","Time is up · deciding leg…"],["Tiden ute · ditt siste forsøk","Time is up · your final attempt"],["Tiden ute · motstanderens siste forsøk","Time is up · opponent's final attempt"],["Tiden er ute – siste spiller får like mange forsøk.","Time is up – the last player gets the same number of attempts."],["Tiden er ute – leg avgjort!","Time is up – leg decided!"],["Kampen er avgjort!","Match decided!"],["Neste leg · ENTER","Next leg · ENTER"],["Leget endte uavgjort","The leg ended in a draw"],["Leg avgjort!","Leg decided!"],["15 registrerte kameraestimater fra 3 kamper.","15 recorded camera estimates from 3 matches."],["1 registrerte kameraestimater fra 1 kamper.","1 recorded camera estimate from 1 match."],["Leg 2 · Resultat","Leg 2 · Result"],["Åse vant leget!","Åse won the leg!"],["Leg 3 · Bjørn starter","Leg 3 · Bjørn starts"],["Stilling: 1 – 0","Score: 1 – 0"],["Tiden ute · du har 2 forsøk igjen","Time is up · you have 2 attempts left"]];
 for(const [no,en] of cases)assert.equal(api.t(no),en,no);
 api.setLanguage('no');for(const [no] of cases)assert.equal(api.t(no),no);
 api.setLanguage('en');for(const [no,en] of cases)assert.equal(api.t(no),en,no);
});
test('Both history views, personal profile and live game load the current language dictionary',()=>{
 for(const p of ['match.html','match-stats.html','tournament-match-stats.html','player.html','61-match.html','half-it.html','pentathlon-rejoin.html'])assert.match(read(p),/dartarena-i18n\.js\?v=20261216-languageaudit2/,p);
});

test('Pentathlon result cards translate all seven numbered events and both dialog headings',()=>{
 const {api}=i18n();
 const stages=['1. 501 · Leg 1','2. 501 · Leg 2','3. 1001','4. 2001','5. Shanghai','6. Klokka rundt på dobbel','7. Half-It · Pentathlon'];
 const pairs=[['KONTROLLKORT','SCORECARD'],['Resultatliste','Results'],['Poeng i hver øvelse og akkumulert total.','Points per event and cumulative total.'],['ØVELSE','EVENT'],['TOTALT','TOTAL'],['Resultatliste · 7 øvelser','Results · 7 events'],['Lukk resultatliste','Close results'],['Lukk ×','Close ×'],...stages.map((s,i)=>[s,i===5?'6. Around the Clock on doubles':s])];
 for(const [no,en] of pairs)assert.equal(api.t(no),en,no);
 api.setLanguage('no');for(const [no] of pairs)assert.equal(api.t(no),no);
 api.setLanguage('en');for(const [no,en] of pairs)assert.equal(api.t(no),en);
 const local=read('pentathlon-2p.js'),online=read('pentathlon-room-test.js');
 const localTable=local.slice(local.indexOf('function resultTable(){'),local.indexOf('function review(){'));
 const onlineTable=online.slice(online.indexOf("const table=$('ptResultsTable')"),online.indexOf('async function refresh(){'));
 assert.match(localTable,/create\('td','','TOTALT'\)/);
 assert.match(onlineTable,/node\('td','','TOTALT'\)/);
 assert.match(localTable,/\(i\+1\)\+'\. '\+stage\.label/);
 assert.match(onlineTable,/\(i\+1\)\+'\. '\+item\.label/);
 for(const page of ['pentathlon-2p.html','room.html'])assert.match(read(page),/dartarena-i18n\.js\?v=20261216-languageaudit2/);
 assert.match(read('pentathlon-2p.html'),/pentathlon-2p\.js\?v=20261217-emptyrevision1/);
 assert.match(read('room.html'),/pentathlon-room-test\.js\?v=20261217-pagehide1/);
});

test('Pentathlon correction to checkout preserves previous visits, computes bonus and rejects later turns',()=>{
 const E=require('../pentathlon-2p-engine.js');
 let s=E.create({name1:'A',name2:'B',starter:0});
 for(const n of [180,0,180,0,125,0,1])s=E.submitX01(s,{score:n});
 assert.deepEqual(s.current.remaining,[15,501]);
 const idx=s.current.entries.length-1,original=JSON.stringify(s);
 assert.throws(()=>E.correctX01Visit(s,idx,16,0),/antall piler/);
 assert.throws(()=>E.correctX01Visit(s,idx,16,1,1),/tre siste/);
 const result=E.correctX01Visit(s,idx,16,0,1);
 assert.equal(result.status,'review');
 assert.equal(result.current.win,0);
 assert.equal(result.current.remaining[0],0);
 assert.equal(result.current.used[0],10);
 assert.equal(result.current.entries.at(-1).speedBonus,4);
 assert.equal(result.current.entries.at(-1).legPoints,2);
 assert.equal(result.total[0],13);
 assert.equal(result.summaries.length,1);
 assert.deepEqual(result.current.entries.slice(0,-1),s.current.entries.slice(0,-1));
 assert.equal(JSON.stringify(s),original);
 assert.deepEqual(E.undo(result).current,s.current);
 const later=E.submitX01(s,{score:60});
 assert.throws(()=>E.correctX01Visit(later,idx,16,0,1),/senere kast/);
 assert.equal(later.current.entries.at(-1).score,60);
 assert.equal(E.correctX01Visit(later,idx,2,0).current.remaining[0],14);
 const sql=read('sql/pentathlon-checkout-correction.sql');
 assert.match(sql,/perform dartarena_internal\.pentathlon_validate\(b\)/);
 assert.match(sql,/\(old_log-\(old_n-1\)\) is distinct from \(new_log-\(new_n-1\)\)/);
 assert.match(sql,/old_log->\(old_n-1\)->'player' is distinct from to_jsonb\(slot\)/);
 assert.match(sql,/PENTATHLON_STALE_VERSION/);
});
test('Online Pentathlon correction requests standard checkout darts and rechecks version before saving',async()=>{
 const E=require('../pentathlon-2p-engine.js');
 const src=read('pentathlon-room-test.js'),start=src.indexOf('async function correctPentathlonVisit(index)'),end=src.indexOf('// Use the same DartArena X01',start);
 assert.ok(start>=0&&end>start);
 let s=E.create({name1:'A',name2:'B',starter:0});
 for(const n of [180,0,180,0,125,0,1])s=E.submitX01(s,{score:n});
 for(const mode of ['ok','cancel','stale','later','uncertain','uncertain-during-dialog','seer-safe','seer-busy','seer-busy-during-dialog']){
  const game=mode==='later'?E.submitX01(s,{score:60}):s,record={version:10};
  let saved=null,asked=0;
  const ctx={E,record,game:()=>game,stage:()=>game.current,player:()=>0,saving:false,seerLocked:mode.startsWith('seer-'),seerPanel:{canEditPrevious:()=>mode!=='seer-busy'},seerUncertain:mode==='uncertain',checkoutPending:false,isCancelled:()=>false,msg(){},save:async(action,next)=>{saved={action,next}},window:{DartArenaDialog:{prompt:async()=> '16'},DartArenaCheckout:{possibleDarts:()=>[1,2,3],askDarts:async()=>{asked++;if(mode==='stale')record.version++;if(mode==='uncertain-during-dialog')ctx.seerUncertain=true;if(mode==='seer-busy-during-dialog')ctx.seerPanel.canEditPrevious=()=>false;return mode==='cancel'?null:1}}}};
  const guard=src.match(/function canCorrectPentathlon\(\)\{[\s\S]*?\n\}/)[0];
  await vm.runInNewContext(guard+'\n'+src.slice(start,end)+'\ncorrectPentathlonVisit('+ (s.current.entries.length-1) +')',ctx);
  assert.equal(asked,['later','uncertain','seer-busy'].includes(mode)?0:1);
  if(['ok','seer-safe'].includes(mode)){assert.equal(saved.action,'correct');assert.equal(saved.next.status,'review');assert.equal(saved.next.current.used[0],10)}else assert.equal(saved,null);
 }
});

test('online SEER Pentathlon uses existing engine and handles physical busts with replayable visits',()=>{
 const E=require('../pentathlon-2p-engine'),P=require('../seer-pentathlon'),G=require('../seer-online-games'),C=require('../seer-core');
 let s=E.create({name1:'A',name2:'B',starter:0});
 for(const n of [180,0,180,0,125,0])s=E.submitX01(s,{score:n});
 const before=JSON.stringify(s),close=G.pentathlonResolve(C,E,P,s,['D8',null,null],[true,true,false],false);
 assert.equal(close.p.next.status,'review');assert.equal(close.p.next.current.used[0],10);
 assert.deepEqual(close.hits,['D8']);assert.equal(JSON.stringify(s),before);
 const bust=G.pentathlonPlan(E,P,s,['S16']);
 assert.equal(bust.next.current.remaining[0],16);assert.equal(bust.next.current.entries.at(-1).attempt,0);
 const over=G.pentathlonPlan(E,P,s,['T20']);
 assert.equal(over.next.current.entries.at(-1).bust,true);
 assert.equal(G.pentathlonResolve(C,E,P,s,['S1',null,'S2'],[true,true,true],false),null);
 for(const [idx,kind,hits] of [[4,'shanghai',['S1','D1','T1']],[5,'clock',['D1','D2','D3']],[6,'half',['S20','D20','T20']]]){
  const special=E.create({name1:'A',name2:'B',starter:0});
  special.stageIndex=idx;special.current.kind=kind;special.current.start=null;special.current.remaining=[0,0];
  const res=G.pentathlonResolve(C,E,P,special,hits,[true,true,true],false);
  assert.ok(res);assert.deepEqual(res.p.next.current,P.plan(E,special,hits).next.current);
 }
 const js=read('pentathlon-room-test.js'),h=read('room.html');
 assert.match(js,/seerContext\(\)\?\.state!==expected/);
 assert.match(js,/save\('turn',turnState\(next\),true\)/);
 assert.match(js,/seerLocked\|\|!mine\(\)\|\|saving/);
 assert.ok(h.includes('seer-online-games.js?v=20261217-emptyrevision1'));
 assert.ok(h.indexOf('seer-online-games.js?v=20261217-emptyrevision1')<h.indexOf('pentathlon-room-test.js?v=20261217-pagehide1'));
 assert.match(read('seer-online-games.js'),/defaultEnabled:useSeerByDefault\(a,sharedMode\)/);
 for(const mediaMode of ['seer','digital']){
   assert.equal(G.useSeerByDefault({mediaMode}),true);
   assert.equal(G.useSeerByDefault({mediaMode},'manual'),false);
   assert.equal(G.useSeerByDefault({mediaMode:'manual'},mediaMode),true);
 }
 assert.equal(G.useSeerByDefault({defaultEnabled:true}),true);
 assert.equal(G.useSeerByDefault({defaultEnabled:true,mediaMode:'manual'}),false);
 assert.equal(G.useSeerByDefault({}),false);
});

test('SEER lobby status distinguishes device readiness, response and real signal, with no raw identifiers',()=>{
 const C=require('../seer-core'),L=require('../seer-lobby-status');
 const raw={status:'idle',board_connected:true,problems:[],last_ping_at:1000,last_calibration_at:500,last_throw_at:900,game_active:false,app_count:1,board_id:'private'};
 const h=L.boardInfo(C,raw);
 assert.equal(h.ready,true);assert.equal(h.lastPingAt,1000);assert.equal(h.appCount,1);assert.equal(h.gameActive,false);assert.equal(h.board_id,undefined);
 const state={connected:true,connecting:false,health:h,fault:'',lastPingAt:1000,now:2000};
 assert.equal(L.view(state),'ready');assert.equal(L.view({...state,health:null}),'waiting');assert.equal(L.view({...state,connected:false}),'offline');
 assert.equal(L.view({...state,now:37000}),'stale');
 assert.equal(L.view({...state,health:L.boardInfo(C,{...raw,status:'slow_event'})}),'slow');
 assert.equal(L.view({...state,health:L.boardInfo(C,{...raw,status:'very_slow_event'})}),'very_slow');
 assert.equal(L.view({...state,health:L.boardInfo(C,{...raw,board_connected:false})}),'error');
 assert.equal(L.view({...state,health:L.boardInfo(C,{...raw,board_connected:null})}),'waiting');
 assert.deepEqual(L.pingInfo(JSON.stringify({rpi_code_version:'1.4.2',wifi:{signal_dbm:-65,throughput_mbps:24,ssid:'private'}})),{connectionType:null,firmware:'1.4.2',signal:'-65 dBm',download:null,upload:null,throughput:24,lastCalibrationAt:null});
 assert.equal(L.pingInfo({}).signal,null);assert.equal(L.pingInfo('invalid'),null);
 assert.equal(L.pingInfo({signal_strength:42}).signal,42);
 assert.deepEqual(L.pingInfo({rpi_code_version:'1.4.2',signal_level:'-60 dBm',signal_level_description:'Good',download_speed:'40 Mbps',upload_speed:'10 Mbps',last_calibration_time:1756631401,current_ssid:'private'}),{connectionType:null,firmware:'1.4.2',signal:'-60 dBm · Good',download:'40 Mbps',upload:'10 Mbps',throughput:null,lastCalibrationAt:1756631401000});
 const js=read('seer-lobby-status.js'),html=read('index.html');
 assert.match(js,/!visible\(match\)&&!visible\(waiting\)&&!doc.hidden/);
 assert.match(js,/DartArenaSeerAccount\.loadPlayer\(\)/);
 assert.doesNotMatch(js,/DartArenaSeerAccount\.load\(\)/);
 assert.match(js,/s\.removeAllListeners\(\);s\.disconnect\(\)/);
 assert.doesNotMatch(js,/\.on\(['"]score['"]/);
 assert.match(html,/id="seerLobbyInfo" class="card" hidden/);
 assert.match(html,/seer-lobby-status\.js\?v=20261217-emptyrevision1/);
});

test('SEER Cricket maps physical darts, preserves order and stops on an actual winning dart',()=>{
 const G=require('../seer-online-games'),C=require('../seer-core');
 const zero=Object.fromEntries(['20','19','18','17','16','15','B'].map(t=>[t,0]));
 const st={own:zero,opp:zero,points:0,opponentPoints:0};
 assert.deepEqual(G.cricketPlan(st,['T20','S14','D25']).visit,[{target:'20',mult:3},{target:'MISS',mult:0},{target:'B',mult:2}]);
 assert.equal(G.cricketPlan(st,['T20','D20','S20']).score,60);
 assert.equal(G.cricketPlan(st,['T20']),null);
 assert.equal(G.cricketPlan(st,['T25','MISS','MISS']),null);
 assert.equal(G.cricketPlan(st,['S20','S20','S20']).visit.length,3);
 const winning={...st,own:Object.fromEntries(Object.keys(zero).map(t=>[t,t==='B'?1:3]))};
 const result=G.cricketResolve(C,winning,['D25',null,null],[true,false,false],false);
 assert.equal(result.p.won,true);assert.deepEqual(result.hits,['D25']);
 assert.equal(G.cricketPlan(winning,['D25','T20','MISS']),null);
 assert.equal(G.cricketResolve(C,st,['S20',null,'T19'],[true,true,true],false),null);
 for(const file of ['cricket-keyboard-log.js','cricket-seamless-bundle.js']){
   const code=read(file);
   assert.match(code,/submit_seer_cricket_visit/);
   assert.match(code,/p_expected_updated_at:expected.revision/);
   assert.match(code,/!seerLocked&&!seerUncertain&&!submitting/);
   assert.match(code,/mountCricket/);
 }
 const sql=read('sql/seer_cricket_guard.sql');
 assert.match(sql,/for update/i);assert.match(sql,/not public.is_owner\(\)/i);assert.match(sql,/updated_at is distinct from p_expected_updated_at/i);
});

test('online SEER X01 routes all formats, honors Chicago double-in and rejects stale stage',()=>{
 const win={addEventListener(){}},doc={readyState:'loading',addEventListener(){}};
 vm.runInNewContext(read('seer-online-501.js'),{window:win,document:doc});
 const A=win.DartArenaSeerOnline,X=require('../seer-live-501');
 const m={id:'11111111-1111-4111-8111-111111111111',status:'playing',game_variant:'x01',game:501,game_config:{}};
 for(const game of [170,301,501,1001,2001])assert.equal(A.supported({...m,game}),true);
 assert.equal(A.supported({...m,game:601}),false);
 assert.equal(A.supported({...m,game_variant:'cricket'}),false);
 assert.equal(A.supported({...m,status:'finished'}),false);
 const c1={...m,game:301,game_config:{chicago:true,chicago_stage:1}},c3={...m,game_config:{chicago:true,chicago_stage:3}};
 assert.equal(A.supported(c1),true);assert.equal(A.supported(c3),true);
 assert.equal(A.supported({...c1,game:501}),false);
 assert.equal(A.supported({...c1,game_config:{chicago:true,chicago_stage:2}}),false);
 assert.equal(A.needsOpening(c1,301),true);assert.equal(A.needsOpening(c1,261),false);
 assert.equal(A.needsOpening({...m,game:301},301),false);
 assert.equal(A.needsOpening({...m,game:301,game_config:{double_in:true}},301),true);
 assert.equal(A.needsOpening(c3,501),false);
 assert.notEqual(A.stageKey(c1),A.stageKey(c3));
 assert.equal(X.proposal(301,['T20','D20','T20'],true).score,100);
 assert.equal(X.proposal(301,['T20','T20','T20'],true).score,0);
 assert.equal(X.removedVisit(301,['S20','D20','T20'],[true,true,true],false,true).p.score,100);
 assert.equal(X.proposal(2001,['T20','T20','T20']).score,180);
 assert.equal(X.proposal(40,['D20',null,null]).darts,1);
 assert.equal(X.proposal(40,['S20','S20',null]).kind,'bust');
 const js=read('seer-online-501.js');
 assert.match(js,/stageKey\(row\)!==initialStage/);
 assert.match(js,/score\.submit\(expected\.revision,proposal\)/);
 assert.match(js,/X01\.removedVisit\(c\.rest,hits,tracked,missOnly,c\.opening\)/);
 for(const file of ['match.html','room.html'])assert.match(read(file),/seer-online-501\.js\?v=20261217-emptyrevision1/);
 assert.match(read('tournament-match-room.html'),/seer-online-501\.js\?v=20261217-emptyrevision1/);
});

test('Half-It SEER preserves physical darts and exact target with the shared removal rules',()=>{
 const H=require('../seer-half-it'),C=require('../seer-core');
 assert.deepEqual(H.plan(['T13','S14','D25']).visit,[{n:13,mult:3},{n:14,mult:1},{n:25,mult:2}]);
 assert.deepEqual(H.plan(['S20','S20','S1']).visit,[{n:20,mult:1},{n:20,mult:1},{n:1,mult:1}]);
 assert.equal(H.plan(['S20','S20','S1']).score,41);
 assert.equal(H.plan(['T25','MISS','MISS']),null);
 assert.equal(H.plan(['S20',null,'S1']),null);
 assert.equal(H.plan(['S20']),null);
 assert.deepEqual(H.plan(['T20','T20','S1'],121).visit[0],{n:20,mult:3,exact_target:121});
 assert.equal(H.resolve(C,['T20',null,'S20'],[true,true,true],false,null),null);
 const all=H.resolve(C,[null,null,null],[false,false,false],true,121);
 assert.deepEqual(all.p.visit,[{n:0,mult:0,exact_target:121},{n:0,mult:0},{n:0,mult:0}]);
 const js=read('seer-half-it.js'),sql=read('sql/seer_half_it_guard.sql');
 assert.match(js,/c\.state!==expected/);assert.match(js,/p_expected_round:expected.round/);
 assert.match(js,/p_expected_updated_at:expected.revision/);
 assert.match(js,/options\(\)\.includes\(chosen\)/);
 assert.match(js,/DartArenaSeerOnlineGames\.mount/);
 assert.match(sql,/for update/i);assert.match(sql,/not public.is_owner\(\)/i);
 assert.match(sql,/p_expected_round is distinct from v_round/i);
 assert.match(sql,/submit_half_it_standard_visit/);assert.match(sql,/submit_half_it_visit/);
 for(const file of ['half-it-standard.js','half-it.js','half-it-round-correction.js'])assert.match(read(file),/!window\.DartArenaHalfItSeer\?\.locked\(\)/);
 assert.equal((read('half-it-bootstrap.js').match(/seer-half-it\.js\?v=20261209-seer1/g)||[]).length,2);
});

test('Half-It adapter binds exact target and round revision; manual mode cannot write via SEER',async()=>{
 const make=()=>({children:[],hidden:false,disabled:false,get childElementCount(){return this.children.length},append(...nodes){this.children.push(...nodes)},before(){},replaceChildren(){this.children=[]},addEventListener(){}});
 for(const standard of [true,false]){
   const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,make());return elements.get(id)};
   let config,submitted=[],syncs=0,created=[];
   const win={addEventListener(){},DartArenaSeerOnlineGames:{async mount(opts){config=opts;return {sync(){syncs++},stop(){}}}}};
   const ctx={window:win,document:{body:{dataset:{halfItMode:standard?'standard':'dartcounter'},classList:{toggle(){}}},head:make(),createElement(tag){const el=make();created.push({tag,el});return el}},$:get,
    m:{id:'match',status:'playing',turn_player_id:'me',player1_id:'me',current_leg:1,updated_at:'rev1'},
    profile:{id:'me'},selectedDarts:[],selectedMult:1,submitting:false,state:{exact_options:[41,61,121]},
    currentRoundNo:()=>standard?9:8,currentRound:()=>({type:'exact'}),render(){},renderEntry(){},
    refreshGame:async()=>{},setPlayersUnavailable:async()=>{},matchId:'match',setTimeout(){return 1},clearTimeout(){},
    db:{async rpc(name,p){submitted.push({name,p});return {data:{success:true,points_scored:41}}}},console};
   vm.runInNewContext(read('seer-half-it.js'),ctx);
   await Promise.resolve();await Promise.resolve();
   assert.ok(config);assert.equal(win.DartArenaHalfItSeer.locked(),false);
   config.layout(true);assert.equal(win.DartArenaHalfItSeer.locked(),true);
   if(!standard){
     assert.equal(config.context(),null);
     const select=created.find(x=>x.tag==='select').el;select.value='121';select.onchange();
     assert.equal(select.disabled,true);
   }
   const c=config.context();assert.ok(c);
   assert.equal(c.state.round,standard?9:8);assert.equal(c.state.target,standard?null:121);
   assert.equal(await config.commit({...c.state},['S20','S20','S1']),false);
   assert.equal(submitted.length,0);
   assert.equal(await config.commit(c.state,['S20','S20','S1']),true);
   assert.equal(submitted[0].name,'submit_seer_half_it_visit');
   assert.equal(submitted[0].p.p_expected_updated_at,'rev1');
   assert.equal(submitted[0].p.p_expected_round,standard?9:8);
   assert.equal(submitted[0].p.p_darts[0].exact_target,standard?undefined:121);
   config.layout(false);
   assert.equal(await config.commit(c.state,['S20','S20','S1']),false);
   assert.equal(submitted.length,1);
 }
});

test('Online SEER 61 and JDC preserve actual checkout and ordered targets',()=>{
 const A=require('../seer-online-special'),C=require('../seer-core'),X=require('../seer-live-501'),S=require('../seer-local-special');
 assert.equal(A.sixtyPlan(X,61,['T15','D8']).result,'hit');
 // T20 leaves 1 and ends the attempt immediately. A subsequent positive
 assert.equal(A.sixtyPlan(X,61,['T20','S1']),null); // hit must not be silently discarded.
 assert.equal(A.sixtyPlan(X,61,['T19','S4']).result,'miss');
 assert.equal(A.sixtyPlan(X,61,['T20']).result,'miss');
 assert.equal(A.sixtyPlan(X,61,['T15']),null);
 assert.equal(A.sixtyPlan(X,40,['S20','S20']).result,'miss');
 assert.equal(A.sixtyPlan(X,40,['D20','T20']),null);
 assert.equal(A.sixtyResolve(C,X,61,['T15','D8',null],[true,true,false],false).p.result,'hit');
 assert.equal(A.sixtyResolve(C,X,61,[null,null,null],[false,false,false],true).p.result,'miss');
 const sh={kind:'shanghai',target:'10',max:3};
 assert.deepEqual(A.jdcPlan(S,sh,['S10','D10','T10']),{darts:3,codes:['S','D','T'],score:160});
 assert.deepEqual(A.jdcPlan(S,sh,['S20','D10','T10']).codes,['M','D','T']);
 const block={kind:'double',targets:['D1','D2','D3'],max:3};
 assert.deepEqual(A.jdcPlan(S,block,['D1','D3','D2']).codes,['H','M','M']);
 const bull={kind:'double',targets:['BULL'],max:1};
 assert.equal(A.jdcPlan(S,bull,['S25']).score,0);
 assert.equal(A.jdcPlan(S,bull,['D25']).score,100);
 assert.equal(A.jdcPlan(S,bull,['D25','D20']),null);
 assert.deepEqual(A.jdcResolve(C,S,bull,['D25',null,null],[true,false,false],false).hits,['D25']);
 assert.deepEqual(A.jdcResolve(C,S,bull,[null,null,null],[false,false,false],true).p.codes,['M']);
 assert.equal(A.jdcResolve(C,S,block,['D1',null,'D3'],[true,true,true],false),null);
 const js=read('seer-online-special.js'),jdc=read('jdc-match.js'),sql=read('sql/seer_61_jdc_guard.sql');
 assert.match(js,/state\.is_paused/);assert.match(js,/!state\.game_started_at/);
 assert.match(js,/p_expected_state_at:expected.stateRevision/);
 assert.match(js,/current\(\)\?\.state!==expected/);
 assert.match(jdc,/p_expected_turn:expected.turn/);
 assert.match(jdc,/if\(seerBlocked\(\)\)return/);
 assert.match(sql,/s\.updated_at is distinct from p_expected_state_at/);
 assert.match(sql,/p_expected_turn is distinct from v_turn/);
 assert.equal((sql.match(/not public\.is_owner\(\)/g)||[]).length,2);
 for(const file of ['61-match.html','jdc-match.html'])assert.match(read(file),/seer-online-special\.js\?v=20261215-access2/);
});

test('SEER lobby idle timer uses actual activity, one timeout and a single wake',()=>{
 const L=require('../seer-lobby-status');
 let now=0,seq=0,sleeps=0,wakes=0;
 const timers=new Map(),idle=L.idleController({now:()=>now,setTimer:(fn,ms)=>{const id=++seq;timers.set(id,{fn,at:now+ms});return id},clearTimer:id=>timers.delete(id),onSleep:()=>sleeps++,onWake:()=>wakes++});
 function advance(at){for(const [id,t] of [...timers])if(t.at<=at){now=t.at;timers.delete(id);t.fn()}now=at}
 idle.enable();assert.equal(timers.size,1);
 advance(290000);idle.activity();idle.enable();assert.equal(timers.size,1);
 advance(300000);assert.equal(sleeps,0);assert.equal(timers.size,1);
 advance(589999);assert.equal(idle.sleeping(),false);
 advance(590000);assert.equal(sleeps,1);assert.equal(idle.sleeping(),true);assert.equal(timers.size,0);
 idle.enable();assert.equal(idle.sleeping(),true);assert.equal(wakes,0);
 assert.equal(L.view({sleeping:true,fault:'connect_error'}),'sleeping');
 idle.activity();idle.activity();assert.equal(wakes,1);assert.equal(timers.size,1);assert.equal(idle.sleeping(),false);
 idle.disable();advance(1000000);assert.equal(sleeps,1);assert.equal(timers.size,0);
 idle.activity();assert.equal(wakes,1);
 idle.enable();advance(1300000);assert.equal(sleeps,2);
});
test('SEER lobby disconnects real socket on idle and never wakes from heartbeat or DOM refresh',async()=>{
 const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:['seerLobbyInfo','activeMatchCard','activeWaitingRoomCard'].includes(id),dataset:{},classList:{contains(){return false}},querySelectorAll(){return []},replaceChildren(...children){this.children=children},textContent:''});return nodes.get(id)};
 const events=new Map(),docEvents=new Map(),timers=new Map(),intervals=new Map(),sockets=[];let now=0,seq=0,observer,auth,joins=0,entitled=true;
 const add=(map,k,f)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(f)};
 const emit=(map,k,e={})=>{for(const f of map.get(k)||[])f(e)};
 const doc={hidden:false,getElementById:el,addEventListener:(k,f)=>add(docEvents,k,f)};
 const root={document:doc,addEventListener:(k,f)=>add(events,k,f),DartArenaSupabaseClient:{auth:{onAuthStateChange(f){auth=f}}},
  DartArenaSeerAccount:{async load(){throw Error('Owner-only loader must not be used')},async loadPlayer(){return entitled?{userId:'me',board:'test-board',isOwner:false}:null}},io(){},
  DartArenaSeerCore:{readBoardStatus(raw){return {status:raw.status,ready:true,connected:raw.board_connected}},createSocket(){const handlers=new Map();const s={on(k,f){handlers.set(k,f)},connect(){handlers.get('connect')?.()},removeAllListeners(){handlers.clear()},disconnect(){s.disconnected=true},emit(k,v){handlers.get(k)?.(v)}};sockets.push(s);return s},join(){joins++}},
  setTimeout(fn,ms){const id=++seq;timers.set(id,{fn,at:now+ms});return id},clearTimeout:id=>timers.delete(id),
  setInterval(fn,ms){const id=++seq;intervals.set(id,{fn,ms});return id},clearInterval:id=>intervals.delete(id)
 };
 class FakeDate extends Date{static now(){return now}}
 const ctx={module:{exports:{}},Date:FakeDate,MutationObserver:class{constructor(f){observer=f}observe(){}}};
 vm.runInNewContext(read('seer-lobby-status.js'),ctx);ctx.module.exports.boot(root);
 async function flush(){for(let i=0;i<12;i++)await Promise.resolve()}
 function advance(at){for(const [id,t] of [...timers])if(t.at<=at){now=t.at;timers.delete(id);t.fn()}now=at}
 emit(events,'dartarena:lobby-ready');await flush();
 assert.equal(joins,1);assert.equal(sockets.length,1);assert.equal(intervals.size,1);
 advance(290000);sockets[0].emit('ping',{});observer();emit(events,'dartarena:lobby-ready');await flush();
 advance(300000);assert.equal(sockets[0].disconnected,true);assert.equal(el('seerLobbyInfo').dataset.state,'sleeping');assert.equal(intervals.size,0);
 observer();emit(events,'dartarena:lobby-ready');emit(docEvents,'pointermove',{isTrusted:false});await flush();assert.equal(sockets.length,1);
 emit(docEvents,'pointerdown',{isTrusted:true});await flush();assert.equal(sockets.length,2);assert.equal(joins,2);assert.equal(intervals.size,1);
 el('activeMatchCard').hidden=false;observer();assert.equal(sockets[1].disconnected,true);assert.equal(intervals.size,0);
 advance(700000);emit(docEvents,'keydown',{isTrusted:true});await flush();assert.equal(sockets.length,2);
 el('activeMatchCard').hidden=true;observer();await flush();assert.equal(sockets.length,3);
 doc.hidden=true;emit(docEvents,'visibilitychange');assert.equal(sockets[2].disconnected,true);
 doc.hidden=false;emit(docEvents,'visibilitychange');await flush();assert.equal(sockets.length,4);
 auth('SIGNED_OUT',null);assert.equal(sockets[3].disconnected,true);assert.equal(intervals.size,0);assert.equal(timers.size,0);
 entitled=false;emit(events,'dartarena:lobby-ready');await flush();assert.equal(sockets.length,4);assert.equal(el('seerLobbyInfo').hidden,true);assert.equal(intervals.size,0);
});

// Reuse the real boot path and assert the test cannot count the replayed ping as fresh.
test('SEER connection test requires a fresh heartbeat and cancels on lobby leave',async()=>{
 const C=require('../seer-core'),L=require('../seer-lobby-status'),nodes=new Map(),events=new Map(),sockets=[],timers=new Map();let seq=0;
 const el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:['seerLobbyInfo','activeMatchCard','activeWaitingRoomCard'].includes(id),dataset:{},classList:{contains(){return false}},querySelectorAll(){return []},replaceChildren(){},textContent:''});return nodes.get(id)};
 const root={document:{hidden:false,getElementById:el,addEventListener(){}},addEventListener(k,f){events.set(k,f)},DartArenaSupabaseClient:{auth:{onAuthStateChange(){}}},DartArenaSeerAccount:{async loadPlayer(){return {userId:'me',board:'test-board'}}},io(){},DartArenaSeerCore:{...C,join(){},createSocket(){const h=new Map(),s={on(k,f){h.set(k,f)},connect(){h.get('connect')?.()},removeAllListeners(){h.clear()},disconnect(){},emit(k,v){h.get(k)?.(v)}};sockets.push(s);return s}},setTimeout(f,ms){const id=++seq;timers.set(id,{f,ms});return id},clearTimeout(id){timers.delete(id)},setInterval(){return ++seq},clearInterval(){}};
 const ctx={module:{exports:{}},Date,MutationObserver:class{observe(){}}};vm.runInNewContext(read('seer-lobby-status.js'),ctx);ctx.module.exports.boot(root);const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
 events.get('dartarena:lobby-ready')();await flush();el('seerLobbyTest').onclick();await flush();assert.equal(sockets.length,2);const s=sockets[1];s.emit('board_status',{status:'idle',board_connected:true,problems:[]});s.emit('ping',{});assert.equal(el('seerLobbyTest').disabled,true);s.emit('ping',{});assert.equal(el('seerLobbyTest').disabled,false);assert.match(el('seerLobbyTestResult').textContent,/Test bestått/);
 el('seerLobbyTest').onclick();await flush();const timeout=[...timers.values()].find(t=>t.ms===25000);assert.ok(timeout);timeout.f();assert.match(el('seerLobbyTestResult').textContent,/ikke alle ledd/);el('seerLobbyTest').onclick();await flush();events.get('dartarena:lobby-left')();assert.equal(timers.size,0);assert.equal(el('seerLobbyInfo').hidden,true);
});
