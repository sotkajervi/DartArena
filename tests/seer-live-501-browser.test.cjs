const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
test('owner 501 connects with stored ID, auto scores once, removes automatically and falls back manually',async()=>{
 const b=await chromium.launch({headless:true});
 try{
  let defaultOn=false;
  const p=await b.newPage({viewport:{width:1440,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase'))return r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"owner",user_metadata:{seer_board_id:"test-board",seer_default_enabled:'+JSON.stringify(defaultOn)+'}}}}),onAuthStateChange:()=>{}},rpc:async()=>({data:true})})}'});
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('socket.io'))return r.fulfill({contentType:'application/javascript',body:'window.io=()=>{window.socketCount=(window.socketCount||0)+1;const h={};window.mockScore=(name,payload)=>h[name]?.(payload);return {on:(n,f)=>h[n]=f,emit:(n,v)=>{window.joined=v.board_id;window.joinRole=v.client_role},connect:()=>h.connect(),disconnect:()=>{},removeAllListeners:()=>{}}}'});
   if(u.hostname!=='dartarena.test')return r.abort();
   const path=u.pathname.slice(1);if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.includes('..')||!fs.existsSync(path)||!fs.statSync(path).isFile())return r.fulfill({status:404,body:''});
   if(['practice-cloud.js','role-visuals.js'].includes(path))return r.fulfill({contentType:'application/javascript',body:''});
   const type=path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'application/octet-stream';
   return r.fulfill({contentType:type,body:path.endsWith('.html')?fs.readFileSync(path,'utf8').replace(/ integrity="[^"]+" crossorigin="anonymous"/g,''):fs.readFileSync(path)});
  });
  await p.goto('http://dartarena.test/local-head-to-head.html');
  await p.locator('#seer501Toggle').waitFor();a.equal(await p.locator('#seer501Toggle').isChecked(),false);
  const knob=p.locator('.seer-switch-track');a.equal(await knob.isVisible(),true);const before=await knob.evaluate(e=>getComputedStyle(e,'::after').transform);
  await p.locator('.seer-method-auto').click();a.equal(await p.locator('#seer501Toggle').isChecked(),true);
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('.seer-switch-track'),'::after').transform==='matrix(1, 0, 0, 1, 26, 0)');
  a.notEqual(await knob.evaluate(e=>getComputedStyle(e,'::after').transform),before);
  await p.locator('.seer-method-manual').click();a.equal(await p.locator('#seer501Toggle').isChecked(),false);
  await p.locator('#seer501Toggle').check();await p.waitForFunction(()=>window.joined==='test-board');
  // The setup connection exists before a game does. Physical observations
  // during setup must never become visits, and occupied evidence revokes readiness.
  await p.evaluate(()=>{const send=(id,empty)=>window.mockScore('score',[{id},{calibration_id:'c',has_calibration_error:false},...[0,1,2,3].map(Cam=>({Cam,darts:1,dx:empty?0:100+Cam*10,dy:empty?0:200,score:empty?0:19,base_score:empty?0:19,multiplier:1}))]);window.preflight=send;send('setup-empty',true)});
  await p.waitForFunction(()=>/SEER klar|SEER ready/.test(document.querySelector('#seer501SetupHint').textContent));
  await p.evaluate(()=>window.preflight('setup-occupied',false));
  await p.waitForFunction(()=>/venter på tom skive|waiting for empty board/.test(document.querySelector('#seer501SetupHint').textContent));
  await p.evaluate(()=>window.preflight('setup-empty2',true));
  await p.waitForFunction(()=>/SEER klar|SEER ready/.test(document.querySelector('#seer501SetupHint').textContent));
  const socketsBeforeStart=await p.evaluate(()=>window.socketCount);
  await p.locator('#localName1').fill('A');await p.locator('#localName2').fill('B');await p.locator('#localStarter').selectOption('0');await p.locator('#localSetupForm button[type="submit"]').click();
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  a.equal(await p.evaluate(()=>window.socketCount),socketsBeforeStart);
  a.equal(await p.locator('#localScore0').textContent(),'501');
  a.equal(await p.locator('#saCompactHits').textContent(),'– · – · –');
  a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length),0);
  a.equal(await p.locator('#saDetails').evaluate(e=>e.open),false);
  a.equal(await p.locator('#saDart0').isVisible(),false);
  a.equal(await p.locator('#saCompactHits').isVisible(),true);
  a.equal(await p.locator('#saStatus').isVisible(),true);
  // A ready setup must transfer without a second connection or new empty snapshot.
  await p.evaluate(()=>{let seq=0;const send=d=>window.mockScore('score',[{id:'e'+(++seq)},{calibration_id:'c',has_calibration_error:false},...d]);window.empty=(count=2)=>{const d=[0,1,2,3].flatMap(Cam=>[1,2,3].map(darts=>({Cam,darts,dx:0,dy:0,score:0,base_score:0,multiplier:1})));for(let i=0;i<count;i++)send(d)};window.throwThree=(count=3)=>{const all=[];for(let n=1;n<=count;n++){for(let Cam=0;Cam<4;Cam++)all.push({Cam,darts:n,dx:100*n+Cam*10,dy:100*n,score:60,base_score:20,multiplier:3});send(all.slice())}};window.empty(1)});
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  a.equal(await p.locator('#saRearm').isVisible(),false);
  await p.evaluate(()=>window.throwThree(1));
  a.equal(await p.locator('#saRest0').textContent(),'Rest: 441');
  await p.evaluate(()=>window.throwThree(2));
  a.equal(await p.locator('#saRest0').textContent(),'Rest: 381');
  await p.evaluate(()=>window.throwThree());
  a.equal(await p.locator('#saRest0').textContent(),'Rest: 321');
  a.equal(await p.locator('#saTileHit1').textContent(),'T20');
  await p.locator('#saTile1').click();a.equal(await p.locator('#saPicker').isVisible(),true);
  a.equal(await p.locator('#saPicker [data-hit]').count(),63);
  await p.locator('#saPicker [data-hit="S20"]').click();
  a.equal(await p.locator('#saPicker').isVisible(),false);
  a.equal(await p.locator('#saTileHit1').textContent(),'S20');
  a.equal(await p.locator('#saRest0').textContent(),'Rest: 361');
  await p.evaluate(()=>window.throwThree());
  a.equal(await p.locator('#saTileHit1').textContent(),'S20');
  await p.waitForTimeout(600);a.equal(await p.locator('#localScore0').textContent(),'501');
  // A single complete but short false empty period must not commit the visit.
  await p.evaluate(()=>window.empty(1));await p.waitForTimeout(200);
  await p.evaluate(()=>window.throwThree());await p.waitForTimeout(650);
  a.equal(await p.locator('#localScore0').textContent(),'501');
  await p.locator('#saTile1').click();
  await p.evaluate(()=>window.empty(1));await p.waitForTimeout(850);
  a.equal(await p.locator('#localScore0').textContent(),'501');
  a.equal(await p.locator('#saPicker').isVisible(),true);
  await p.locator('#saPicker [data-hit="T20"]').click();
  await p.waitForFunction(()=>document.querySelector('#localScore0').textContent==='321');
  a.equal(await p.locator('#saRest0').isVisible(),false);
  a.equal(await p.locator('#localScore1').textContent(),'501');
  a.equal(await p.locator('#saDetails').evaluate(e=>e.open),false);
  a.equal(await p.locator('#saCompactHits').textContent(),'T20 · T20 · T20');
  a.equal(await p.locator('#saTotal').textContent(),'180 P');
  await p.locator('#saDetails summary').click();a.equal(await p.locator('#saDart0').isVisible(),false);
  await p.locator('#saDetails summary').click();a.equal(await p.locator('#saDart0').isVisible(),false);
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  // One detected dart and two unobserved misses. No scoring until removal.
  await p.evaluate(()=>window.throwThree(1));
  await p.waitForTimeout(600);a.equal(await p.locator('#localScore1').textContent(),'501');
  // Incomplete visits must not acquire assumed misses from a single empty frame.
  await p.evaluate(()=>window.empty(1));await p.waitForTimeout(850);
  a.equal(await p.locator('#localScore1').textContent(),'501');
  await p.evaluate(()=>window.empty());
  await p.waitForFunction(()=>document.querySelector('#localScore1').textContent==='441');
  a.equal(await p.locator('#saCompactHits').textContent(),'T20 · BOM · BOM');
  // Refresh an ongoing match: same score, same saved method, new socket.
  a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-seer-local-501-mode-v1')).mode),'seer');
  await p.reload();await p.waitForFunction(()=>window.joined==='test-board');
  a.equal(await p.locator('#localScore0').textContent(),'321');
  a.equal(await p.locator('#localScore1').textContent(),'441');
  a.equal(await p.locator('#saDetails').evaluate(e=>e.open),false);
  // An old nonempty replay immediately after join must never become a new visit.
  await p.evaluate(()=>{let seq=0;const send=d=>window.mockScore('score',[{id:'reload-'+(++seq)},{calibration_id:'c',has_calibration_error:false},...d]);window.empty=()=>{const d=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));send(d);send(d)};window.throwThree=()=>{const all=[];for(let n=1;n<=3;n++){for(let Cam=0;Cam<4;Cam++)all.push({Cam,darts:n,dx:100*n+Cam*10,dy:100*n,score:60,base_score:20,multiplier:3});send(all.slice())}};window.throwThree()});
  await p.waitForTimeout(600);
  a.equal(await p.locator('#localScore0').textContent(),'321');
  await p.evaluate(()=>window.empty());await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>window.throwThree());
  await p.waitForTimeout(600);a.equal(await p.locator('#localScore0').textContent(),'321');
  await p.evaluate(()=>window.empty());
  await p.waitForFunction(()=>document.querySelector('#localScore0').textContent==='141');
  await p.locator('#saDetails summary').click();
  await p.locator('#saManual').click();
  a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-seer-local-501-mode-v1')).mode),'manual');
  await p.reload();await p.locator('#saConnection').waitFor();
  a.match(await p.locator('#saConnection').textContent(),/Manuell|Manual/);
  a.equal(await p.evaluate(()=>typeof window.joined),'undefined');
  a.equal(await p.locator('#localScore0').textContent(),'141');
  await p.locator('#localScoreInput').fill('100');await p.locator('#localSubmit').click();
  await p.waitForFunction(()=>document.querySelector('#localScore1').textContent==='341');
  // Legacy saved match (before this patch): preserve access to SEER without auto-enabling.
  await p.evaluate(()=>localStorage.removeItem('dartarena-seer-local-501-mode-v1'));
  await p.reload();await p.locator('#saConnection').waitFor();
  await p.locator('#saDetails summary').click();await p.locator('#saResume').waitFor();
  a.equal(await p.evaluate(()=>typeof window.joined),'undefined');
  // Reconnect legacy match. Replay off-board detections from the live three-miss log.
  await p.locator('#saResume').click();await p.waitForFunction(()=>window.joined==='test-board');
  const count=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length);
  const beforeMiss=await count();
  await p.evaluate(()=>{
    let seq=0;const send=obs=>window.mockScore('score',[{id:'miss-'+(++seq)},{calibration_id:'c',has_calibration_error:false},...obs]);
    window.empty=()=>{const d=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));send(d);send(d)};
    window.missRound=()=>{
      for(const frame of [
       [[1,1,556,876],[1,2,335,846],[2,1,198,421],[3,1,692,248],[3,2,700,246]],
       [[0,1,970,347],[0,2,1054,450],[1,1,556,874],[1,2,802,832],[2,1,161,529],[2,2,197,421],[3,1,570,258],[3,2,692,248]],
       [[0,1,963,346],[0,2,966,349],[1,1,556,875],[1,2,802,838],[2,1,198,421],[2,2,161,528],[2,3,175,525],[3,1,571,260],[3,2,692,248],[3,3,700,245]]
      ])send(frame.map(([Cam,darts,dx,dy])=>({Cam,darts,dx,dy,score:-1,base_score:-1,multiplier:1})));
    };window.empty()
  });
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>window.missRound());await p.waitForTimeout(800);a.equal(await count(),beforeMiss);
  await p.evaluate(()=>window.empty());await p.waitForFunction(n=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===n+1,beforeMiss);
  a.equal(await p.locator('#saCompactHits').textContent(),'BOM · BOM · BOM');
  a.equal(await p.locator('#saTotal').textContent(),'0 P');
  a.equal(await p.locator('#localScore0').textContent(),'141');
  a.equal(await p.locator('#localScore1').textContent(),'341');
  await p.locator('#saDetails summary').click();
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  a.equal(await p.locator('#saZero').isVisible(),true);
  await p.locator('#saZero').click();await p.waitForFunction(n=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===n+2,beforeMiss);
  a.equal(await p.locator('#localScore0').textContent(),'141');
  a.equal(await p.locator('#localScore1').textContent(),'341');
  // Start an independent 170 game using the account default, not the previous match mode.
  defaultOn=true;
  await p.evaluate(()=>{localStorage.removeItem('dartarena-local-h2h-state-v1');localStorage.removeItem('dartarena-seer-local-501-mode-v1')});
  await p.reload();await p.locator('#seer501Toggle').waitFor();
  a.equal(await p.locator('#seer501Toggle').isChecked(),true);
  await p.waitForFunction(()=>window.joined==='test-board');
  await p.locator('#localFormat').selectOption('301');a.equal(await p.locator('#seer501Setup').isVisible(),true);a.equal(await p.locator('#seer501Toggle').isChecked(),true);
  await p.locator('#localFormat').selectOption('1001');a.equal(await p.locator('#seer501Setup').isVisible(),true);a.equal(await p.locator('#seer501Toggle').isChecked(),true);
  await p.locator('#localFormat').selectOption('170');a.equal(await p.locator('#seer501Toggle').isChecked(),true);
  await p.locator('#seer501Toggle').uncheck();
  await p.locator('#localFormat').selectOption('501');a.equal(await p.locator('#seer501Toggle').isChecked(),false);
  await p.locator('#localFormat').selectOption('170');await p.locator('#seer501Toggle').check();
  await p.locator('#localName1').fill('A');await p.locator('#localName2').fill('B');await p.locator('#localStarter').selectOption('0');
  await p.locator('#localBestOf').selectOption('1');await p.locator('#localSetupForm button[type="submit"]').click();
  await p.waitForFunction(()=>window.joined==='test-board');a.equal(await p.locator('#localScore0').textContent(),'170');
  a.equal(await p.locator('#saConnection').getAttribute('data-seer-state'),'waiting_data');
  // No camera snapshots: the original guarded manual fallback is a single
  // explicit, centered Start! action for the first visit only.
  await p.locator('#saRearm').waitFor({timeout:8000});
  a.equal(await p.locator('#saRearm').textContent(),'Start!');
  a.equal(await p.locator('#saFooter').evaluate(e=>e.classList.contains('seer-initial-start')),true);
  const startBox=await p.locator('#saRearm').boundingBox(),footerBox=await p.locator('#saFooter').boundingBox();
  a.ok(startBox.height>=54);
  a.ok(Math.abs(startBox.x+startBox.width/2-footerBox.x-footerBox.width/2)<3);
  a.equal(await p.locator('#saDart0').isDisabled(),true);
  await p.evaluate(()=>{window.confirm=()=>{throw Error('Unexpected extra start dialog')}});
  await p.locator('#saRearm').click();
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  a.equal(await p.locator('#saRearm').isVisible(),false);
  a.equal(await p.locator('#saConnection').getAttribute('data-seer-state'),'waiting_data');
  a.match(await p.locator('#saStatus').textContent(),/Venter på kastdata/);
  a.equal(await p.evaluate(()=>window.joinRole),'app');
  await p.evaluate(()=>window.mockScore('board_status',{status:'idle',board_connected:true,problems:[],last_calibration_at:Date.now()}));
  a.equal(await p.locator('#saConnection').getAttribute('data-seer-state'),'ready');
  a.equal(await p.locator('#saFooter').evaluate(e=>e.classList.contains('seer-initial-start')),false);
  a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length),0);
  await p.evaluate(()=>{
    let seq=0;const send=obs=>window.mockScore('score',[{id:'170-'+(++seq)},{calibration_id:'c',has_calibration_error:false},...obs]);
    window.empty=()=>{const d=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));send(d);send(d)};
    window.visit170=(scores)=>{const all=[];for(let i=0;i<scores.length;i++){const [score,base_score,multiplier]=scores[i];for(let Cam=0;Cam<4;Cam++)all.push({Cam,darts:i+1,dx:100*(i+1)+Cam*10,dy:100*(i+1),score,base_score,multiplier});send(all.slice())}};
    window.empty()
  });
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>window.visit170([[60,20,3],[60,20,3],[60,20,3]]));
  await p.evaluate(()=>window.empty());await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===1);
  a.equal(await p.locator('#localScore0').textContent(),'170');
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>window.visit170([[60,20,3],[60,20,3],[50,50,1]]));
  await p.evaluate(()=>{window.mockScore('hand_detected',{});window.mockScore('hand_detected',{});window.mockScore('score',[{id:'hand-phantom'},{calibration_id:'c'},...[0,1,2,3].map(Cam=>({Cam,darts:1,dx:400+Cam*10,dy:400,score:5,base_score:5,multiplier:1}))])});
  a.equal(await p.locator('#saTileHit2').textContent(),'BULL');
  await p.waitForTimeout(600);a.equal(await p.locator('#localScore1').textContent(),'170');
  await p.evaluate(()=>{window.empty();window.mockScore('hand_detected',{});window.mockScore('hand_detected',{})});
  await p.waitForTimeout(800);a.equal(await p.locator('#localScore1').textContent(),'170');
  a.equal(await p.locator('#saTileHit2').textContent(),'BULL');
  await p.evaluate(()=>window.mockScore('score',[{id:'hand-confirmed-empty'},{calibration_id:'c',is_additional_capture:1},...[0,1,2,3].map(Cam=>({Cam,darts:0,dx:0,dy:0,score:0}))]));await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).status==='finished');
  await p.waitForFunction(()=>document.querySelector('#saConnection').textContent.includes('Manuell')||document.querySelector('#saConnection').textContent.includes('Manual'));
  await p.evaluate(()=>{window.mockScore('ping');window.empty()});
  const finished170=await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')));
  a.equal(finished170.format,170);a.equal(finished170.visits.at(-1).checkout,true);a.equal(finished170.visits.at(-1).darts,3);
  // Entry card is hidden after the match, but the independent header
  // button exports the same diagnostic data, including the final visit.
  // The result overlay intentionally hides the underlying match page.
  // Return to the completed match screen, just as a player would.
  await p.locator('#daLocalResultReview').click();
  a.equal(await p.locator('#localEntryCard').isVisible(),false);
  await p.locator('#saMatchLog').waitFor({state:'visible'});
  a.equal(await p.locator('#saMatchLog').isVisible(),true);
  const [download]=await Promise.all([p.waitForEvent('download'),p.locator('#saMatchLog').click()]);
  a.match(download.suggestedFilename(),/^dartarena-seer-170-.*\.json$/);
  const exported=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  a.equal(exported.gameFormat,170);
  a.equal(exported.format,'dartarena-seer-v1');
  a.equal(exported.events.filter(e=>e.event==='visit_confirmed').at(-1).confirmation.kind,'checkout');
  a.equal(exported.events.filter(e=>e.event==='hand_detected').length,2);
  a.ok(exported.events.some(e=>e.event==='hand_detected'&&e.emptyReset===true));
  a.ok(exported.events.some(e=>e.event==='collecting_score_ignored'));
  a.ok(exported.events.some(e=>e.event==='additional_empty_confirmed'));
  a.equal(exported.events.at(-1).event,'match_finished');
  a.equal(JSON.stringify(exported).includes('test-board'),false);
  // New formats: account default preconnect, first dart previews, modal
  // correction and physical removal through the same game adapter.
  for(const format of [301,1001]){
    await p.evaluate(()=>{localStorage.removeItem('dartarena-local-h2h-state-v1');localStorage.removeItem('dartarena-seer-local-501-mode-v1')});
    await p.reload();await p.locator('#seer501Toggle').waitFor();
    await p.locator('#localFormat').selectOption(String(format));
    a.equal(await p.locator('#seer501Toggle').isChecked(),true);
    await p.waitForFunction(()=>window.joined==='test-board');
    await p.evaluate(()=>{
      let seq=0;const send=obs=>window.mockScore('score',[{id:'x01-'+(++seq)},{calibration_id:'c',has_calibration_error:false},...obs]);
      window.empty=()=>{const d=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));send(d);send(d)};
      window.visitX01=(scores)=>{const all=[];for(let i=0;i<scores.length;i++){const [score,base_score,multiplier]=scores[i];for(let Cam=0;Cam<4;Cam++)all.push({Cam,darts:i+1,dx:100*(i+1)+Cam*10,dy:100*(i+1),score,base_score,multiplier});send(all.slice())}};
      window.empty();
    });
    await p.waitForFunction(()=>/SEER klar|SEER ready/.test(document.querySelector('#seer501SetupHint').textContent));
    await p.locator('#localName1').fill('A');await p.locator('#localName2').fill('B');await p.locator('#localStarter').selectOption('0');
    await p.locator('#localSetupForm button[type="submit"]').click();
    await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
    // V2.9 is no longer shadow-only for 1001; both formats must be ready for capture.
    a.match(await p.locator('#saStatus').textContent(),/Klar for kast|Ready for throws/);
    a.doesNotMatch(await p.locator('#saStatus').textContent(),/Uttakstest aktiv|Removal test active/);
    await p.evaluate(()=>window.visitX01([[60,20,3],[20,20,1],[20,10,2]]));
    a.equal(await p.locator('#saRest0').textContent(),'Rest: '+(format-100));
    a.equal(await p.locator('#localScore0').textContent(),String(format));
    await p.locator('#saTile2').click();await p.locator('#saPicker [data-hit="S10"]').click();
    a.equal(await p.locator('#saRest0').textContent(),'Rest: '+(format-90));
    await p.evaluate(()=>window.empty());
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===1);
    const stored=await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')));
    a.equal(stored.format,format);a.equal(stored.scores[0],format-90);a.equal(stored.scores[1],format);a.deepEqual(stored.visits[0].seerHits,['T20','S20','S10']);
  }
  // Fresh 1001: routine recalibration after setup / between rounds must not disconnect.
  await p.evaluate(()=>{localStorage.removeItem('dartarena-local-h2h-state-v1');localStorage.removeItem('dartarena-seer-local-501-mode-v1')});
  await p.reload();await p.locator('#seer501Toggle').waitFor();
  await p.locator('#localFormat').selectOption('1001');await p.waitForFunction(()=>window.joined==='test-board');
  await p.evaluate(()=>{
    let seq=0;window.calFrame=(cal,values=[],error=false)=>{
      const obs=[0,1,2,3].flatMap(Cam=>values.length?values.map((base_score,i)=>({Cam,darts:i+1,dx:100*(i+1)+Cam*10,dy:100*(i+1),score:base_score,base_score,multiplier:1})):[{Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}]);
      window.mockScore('score',[{id:'cal-'+(++seq)},{calibration_id:cal,has_calibration_error:error},...obs]);
    };window.calFrame('setup');window.calFrame('setup');
  });
  await p.waitForFunction(()=>/SEER klar|SEER ready/.test(document.querySelector('#seer501SetupHint').textContent));
  await p.locator('#localName1').fill('A');await p.locator('#localName2').fill('B');await p.locator('#localStarter').selectOption('0');
  await p.locator('#localSetupForm button[type="submit"]').click();await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  const calSockets=await p.evaluate(()=>window.socketCount);
  await p.evaluate(()=>{window.calFrame('auto1',[20]);window.calFrame('auto1',[20,20]);window.calFrame('auto1',[20,20,20]);});
  a.equal(await p.locator('#saLiveTotal').textContent(),'60 POENG');
  await p.evaluate(()=>{window.calFrame('auto2');window.calFrame('auto2');});
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===1);
  a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).scores[0]),941);
  a.equal(await p.evaluate(()=>window.socketCount),calSockets);
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>{window.calFrame('auto3',[20]);window.calFrame('auto4',[20,6]);window.calFrame('auto4',[20,6,3]);});
  a.equal(await p.locator('#saTileHit0').textContent(),'S20');
  a.equal(await p.locator('#saTileHit1').textContent(),'–');
  await p.evaluate(()=>{window.calFrame('auto4');window.calFrame('auto4');});
  await p.waitForTimeout(850);
  a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length),1);
  await p.locator('#saTile1').click();await p.locator('#saPicker [data-hit="S6"]').click();
  await p.locator('#saTile2').click();await p.locator('#saPicker [data-hit="S3"]').click();
  await p.locator('#saEnd').click();
  await p.locator('.da-dialog-confirm').click();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===2);
  const calState=await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')));
  a.equal(calState.scores[1],972);a.deepEqual(calState.visits[1].seerHits,['S20','S6','S3']);
  a.equal(await p.evaluate(()=>window.socketCount),calSockets);
  // Dec 7 physical log seq 271–299: two recognized darts, a single
  // complete empty snapshot, explicit end, then three darts without
  // another empty snapshot in between. The next visit must not be lost.
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>{window.calFrame('auto4',[3]);window.calFrame('auto4',[3,3]);window.calFrame('auto4');});
  await p.locator('#saEnd').click();
  await p.locator('.da-dialog-confirm').click();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===3);
  await p.evaluate(()=>{window.calFrame('auto4',[19]);window.calFrame('auto4',[19,3]);window.calFrame('auto4',[19,3,3]);});
  a.equal(await p.locator('#saLiveTotal').textContent(),'25 POENG');
  await p.evaluate(()=>{window.calFrame('auto4');window.calFrame('auto4');});
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===4);
  const afterManual=await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')));
  a.deepEqual(afterManual.visits[2].seerHits,['S3','S3','MISS']);
  a.deepEqual(afterManual.visits[3].seerHits,['S19','S3','S3']);
  a.equal(afterManual.scores[0],935);a.equal(afterManual.scores[1],947);
  // Last-visit editing uses the same picker, with a separate unsaved draft.
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.locator('#saDetails').evaluate(e=>e.open=true);
  await p.locator('#saEdit').click();
  a.equal(await p.locator('#saDart0').isVisible(),false);
  a.equal(await p.locator('#saEditTileHit1').textContent(),'S3');
  await p.locator('#saEditTile1').click();
  a.equal(await p.locator('#saPicker').isVisible(),true);
  a.equal(await p.locator('#saPicker [data-hit="S3"]').getAttribute('aria-pressed'),'true');
  await p.locator('#saPicker [data-hit="T3"]').click();
  a.equal(await p.locator('#saEditTileHit1').textContent(),'T3');
  a.equal(await p.locator('#saPicker').isVisible(),false);
  a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).scores[1]),947);
  await p.locator('#saCancelEdit').click();
  await p.locator('#saEdit').click();
  a.equal(await p.locator('#saEditTileHit1').textContent(),'S3');
  await p.locator('#saEditTile1').click();await p.locator('#saPicker [data-hit="T3"]').click();
  await p.locator('#saSaveEdit').click();
  const correctedVisit=await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')));
  a.equal(correctedVisit.scores[1],941);a.deepEqual(correctedVisit.visits[3].seerHits,['S19','T3','S3']);
  await p.evaluate(()=>{window.calFrame('auto4');window.calFrame('auto4');});
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  a.equal(await p.locator('#saTileHit1').textContent(),'–');
  // A new throw cancels an unsaved previous-visit edit, without losing the new dart.
  await p.locator('#saEdit').click();
  await p.locator('#saEditTile0').click();
  await p.evaluate(()=>window.calFrame('auto4',[3]));
  a.equal(await p.locator('#saPicker').isVisible(),false);
  a.equal(await p.locator('#saTileHit0').textContent(),'S3');
  // An occupied last snapshot must still keep the safety guard, even
  // if a player mistakenly confirms that the board is empty.
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>window.calFrame('auto4',[3]));
  await p.locator('#saEnd').click();
  await p.locator('.da-dialog-confirm').click();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===5);
  a.equal(await p.locator('#saDart0').isDisabled(),true);
  await p.evaluate(()=>window.calFrame('auto4',[3,3]));
  a.equal(await p.locator('#saDart0').isDisabled(),true);
  await p.evaluate(()=>{window.calFrame('auto4');window.calFrame('auto4');});
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>window.calFrame('bad',[],true));
  a.equal(await p.locator('#saConnection').getAttribute('data-seer-state'),'error');
  a.match(await p.locator('#saStatus').textContent(),/Kalibreringsfeil/);
  await p.waitForFunction(()=>/Manuell|Manual/.test(document.querySelector('#saConnection').textContent));
  a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length),5);
  a.deepEqual(errors,[]);
 }finally{await b.close()}
});

test('DIDO and AI Rival share owner SEER, including human-only capture',async()=>{
 const b=await chromium.launch({headless:true});
 try{
 for(const scenario of ['dido','rival','rival-training','rival-tournament','rival-tournament-valid','rival-nonowner']){
  const tournament=scenario==='rival-tournament-valid',rival=scenario.startsWith('rival'),owner=scenario!=='rival-nonowner',allowed=scenario==='dido'||scenario==='rival'||tournament;
  const format=tournament?501:301,firstRest=tournament?341:201,secondRest=firstRest-60;
  const p=await b.newPage({viewport:{width:1440,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(tournament&&u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase'))return r.fulfill({contentType:'application/javascript',body:`window.finishCalls=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"owner",user_metadata:{seer_board_id:"test-board",seer_default_enabled:false}}}}),getSession:async()=>({data:{session:{user:{id:"owner"}}}}),onAuthStateChange:()=>{}},from(table){const data={tournament_ai_group_matches:{id:"test",tournament_id:"tour",human_id:"owner",status:"pending",best_of:3},tournament_ai_rivals:{model_player_id:"model"},tournaments:{game:501,game_variant:"x01"}}[table];return {select(){return this},eq(){return this},async single(){return {data}}}},async rpc(name,p){if(name==="is_owner")return {data:true};window.finishCalls.push({name,p});return {data:true}}})}`});
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase'))return r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"owner",user_metadata:{seer_board_id:"test-board",seer_default_enabled:false}}}}),getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>{}},rpc:async()=>({data:'+JSON.stringify(owner)+'})})}'});
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('socket.io'))return r.fulfill({contentType:'application/javascript',body:'window.io=()=>{window.socketCount=(window.socketCount||0)+1;const h={};window.mockScore=(name,payload)=>h[name]?.(payload);return {on:(n,f)=>h[n]=f,emit:(n,v)=>{window.joined=v.board_id;window.joinRole=v.client_role},connect:()=>h.connect(),disconnect:()=>{},removeAllListeners:()=>{}}}'});
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('tfjs'))return r.fulfill({contentType:'application/javascript',body:''});
   if(u.hostname!=='dartarena.test')return r.abort();
   const path=u.pathname.slice(1);
   if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.includes('..')||!fs.existsSync(path)||!fs.statSync(path).isFile())return r.fulfill({status:404,body:''});
   if(tournament&&path==='tournament-ai-rival-match.js')return r.fulfill({contentType:'application/javascript',body:fs.readFileSync(path)});
   if(['practice-cloud.js','role-visuals.js','ai-rival-501-bridge.js','ai-rival-capture.js','ai-rival-owner-score-assist.js','tournament-ai-rival-match.js'].includes(path))return r.fulfill({contentType:'application/javascript',body:''});
   const type=path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'application/octet-stream';
   return r.fulfill({contentType:type,body:path.endsWith('.html')?fs.readFileSync(path,'utf8').replace(/ integrity="[^"]+" crossorigin="anonymous"/g,''):fs.readFileSync(path)});
  });
  await p.goto('http://dartarena.test/'+(rival?'ai-rival-501.html?format='+format+(scenario==='rival-training'?'&training=1':tournament?'&tournamentAiMatch=test&tournament=tour&player=model&legs=3':scenario==='rival-tournament'?'&tournamentAiMatch=test':''):'local-head-to-head.html'));
  if(!allowed){await p.waitForTimeout(400);a.equal(await p.locator('#seer501Setup').isVisible(),false);a.equal(await p.evaluate(()=>window.socketCount||0),0);await p.close();continue}
  await p.locator('#seer501Toggle').waitFor();await p.locator('#localFormat').selectOption(String(format));
  if(rival){
   await p.locator('#localOpponentType').selectOption('bot');
   await p.evaluate(()=>{window.DartArenaRivalProfile={name:'Rival'};window.DartArenaBotEngine.visit=()=>({score:40,bust:false,checkout:false,darts:3,doubleInConfirmed:true,throws:[{hit:'D20'}]})});
  }else await p.locator('#localDido').check();
  await p.locator('#seer501Toggle').check();await p.waitForFunction(()=>window.joined==='test-board');
  await p.evaluate(()=>{
   let seq=0;const send=d=>window.mockScore('score',[{id:'dido-rival-'+(++seq)},{calibration_id:'c',has_calibration_error:false},...d]);
   window.didoEmpty=()=>{const d=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));send(d);send(d)};
   window.didoThrow=darts=>{const obs=[];darts.forEach(([base,mult],i)=>{for(let Cam=0;Cam<4;Cam++)obs.push({Cam,darts:i+1,dx:100*(i+1)+Cam*10,dy:100*(i+1),score:base*mult,base_score:base,multiplier:mult});send(obs.slice())})};window.didoEmpty();
  });
  await p.waitForFunction(()=>/SEER klar|SEER ready/.test(document.querySelector('#seer501SetupHint').textContent));
  await p.locator('#localName1').fill('A');if(!rival)await p.locator('#localName2').fill('B');
  await p.locator('#localStarter').selectOption('0');await p.locator('#localSetupForm button[type="submit"]').click();
  await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
  await p.evaluate(()=>window.didoThrow([[20,3],[20,2],[20,3]]));
  a.equal(await p.locator('#saRest0').textContent(),'Rest: '+firstRest);a.equal(await p.locator('#localScore0').textContent(),String(format));
  const key=tournament?'dartarena-ai-rival-tournament-state-test':rival?'dartarena-ai-rival-301-state-v1':'dartarena-local-h2h-state-v1';
  await p.evaluate(()=>window.didoEmpty());await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.visits.length>=1,key);
  const first=await p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  a.equal(first.scores[0],firstRest);a.equal(first.entered[0],true);a.deepEqual(first.visits[0].seerHits,['T20','D20','T20']);
  if(rival){
   await p.evaluate(()=>window.didoThrow([[20,3],[20,3],[20,3]]));
   await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.visits.length===2,key);
   const bot=await p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
   a.equal(bot.visits[1].player,1);a.equal(bot.visits[1].seerHits,undefined);a.equal(bot.scores[1],format-40);a.equal(bot.scores[0],firstRest);
   await p.evaluate(()=>window.didoEmpty());await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
   await p.evaluate(()=>window.didoThrow([[20,1],[20,1],[20,1]]));a.equal(await p.locator('#saRest0').textContent(),'Rest: '+secondRest);
   await p.evaluate(()=>window.didoEmpty());await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.visits.length>=3,key);
   const second=await p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);a.equal(second.visits[2].player,0);a.equal(second.scores[0],secondRest);
   if(tournament){a.equal(await p.evaluate(()=>window.finishCalls.length),0);a.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-ai-rival-tournament-session')).fixtureId),'test');}
  }else{
   await p.waitForFunction(()=>!document.querySelector('#saDart0').disabled);
   await p.evaluate(()=>window.didoThrow([[20,3],[20,3],[20,3]]));a.equal(await p.locator('#saRest1').textContent(),'Rest: 301');
   await p.evaluate(()=>window.didoEmpty());await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.visits.length===2,key);
   a.equal(await p.locator('#localScore1').textContent(),'301');
  }
  a.deepEqual(errors,[]);await p.close();
 }
 }finally{await b.close()}
});

test('SEER Performance dashboard is Owner only, passive and renders stored measurements',async()=>{
 const b=await chromium.launch({headless:true});
 try{for(const owner of [true,false]){
  const p=await b.newPage(),errors=[],requests=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>requests.push(r.url()));
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase'))return r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"owner",user_metadata:{seer_board_id:"private-board"}}}}),onAuthStateChange:()=>{}},rpc:async()=>({data:'+JSON.stringify(owner)+'})})}'});
   if(u.hostname!=='dartarena.test')return r.abort();
   const path=u.pathname.slice(1);
   if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.includes('..')||!fs.existsSync(path)||!fs.statSync(path).isFile())return r.fulfill({status:404,body:''});
   return r.fulfill({contentType:path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'application/octet-stream',body:path.endsWith('.html')?fs.readFileSync(path,'utf8').replace(/ integrity="[^"]+" crossorigin="anonymous"/g,''):fs.readFileSync(path)});
  });
  await p.addInitScript(()=>{const at=Math.floor(Date.now()/3600000)*3600000;localStorage.setItem('dartarena-seer-performance-v1:owner:test:'+at,JSON.stringify({at,lastAt:Date.now(),session:'test',mode:'Local X01',counts:{captures:3,occupied:2,visits:1,darts:3,corrected:1,uploadN:1,uploadSum:350,analysisN:1,analysisSum:410,pipelineN:1,pipelineSum:760},corrections:{S20:1}}))});
  await p.goto('http://dartarena.test/seer-performance.html');
  if(owner){
   await p.locator('#perfContent').waitFor();a.match(await p.locator('#perfTiles').textContent(),/760\s*ms/);a.match(await p.locator('#perfCorrections').textContent(),/S20/);
   await p.locator('#perfPeriod').selectOption('latest');a.equal(await p.locator('#perfExport').isEnabled(),true);
  }else{await p.waitForFunction(()=>/Owner/.test(document.querySelector('#perfStatus').textContent));a.equal(await p.locator('#perfContent').isVisible(),false);a.equal(await p.locator('#perfExport').isVisible(),false);}
  a.equal(requests.some(u=>u.includes('socket.io')||u.includes('autoscoring-socket')),false);a.deepEqual(errors,[]);await p.close();
 }}finally{await b.close()}
});

test('Native local 501 against bot: one engine, automatic removal, bot turn isolation, archived visits',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>localStorage.setItem('dartarena-seer-native-helper-v1:owner','helper'));
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase'))return r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"owner",user_metadata:{seer_board_id:"test-board",seer_default_enabled:true}}}}),onAuthStateChange:()=>{}},rpc:async()=>({data:true})})}'});
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('socket.io'))return r.fulfill({contentType:'application/javascript',body:'window.io=()=>{window.socketCount=(window.socketCount||0)+1;const h={};window.mockScore=(name,payload)=>h[name]?.(payload);return {on:(n,f)=>h[n]=f,emit:()=>{},connect:()=>h.connect(),disconnect:()=>{},removeAllListeners:()=>{}}}'});
   if(u.hostname!=='dartarena.test')return r.abort();
   const path=u.pathname.slice(1);if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.includes('..')||!fs.existsSync(path)||!fs.statSync(path).isFile())return r.fulfill({status:404,body:''});
   if(['practice-cloud.js','role-visuals.js'].includes(path))return r.fulfill({contentType:'application/javascript',body:''});
   const type=path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'application/octet-stream';
   return r.fulfill({contentType:type,body:path.endsWith('.html')?fs.readFileSync(path,'utf8').replace(/ integrity="[^"]+" crossorigin="anonymous"/g,''):fs.readFileSync(path)});
  });
  await p.goto('http://dartarena.test/local-head-to-head.html?opponent=bot');
  await p.locator('#seer501Toggle').waitFor();
  a.equal(await p.locator('#seer501Toggle').isChecked(),true);
  a.equal(await p.locator('#localOpponentType').inputValue(),'bot');
  await p.locator('#localName1').fill('Native player');
  await p.locator('#localStarter').selectOption('0');
  await p.locator('#localBestOf').selectOption('1');
  await p.locator('#localSetupForm button[type="submit"]').click();
  await p.waitForFunction(()=>document.querySelector('#saDetails summary strong')?.textContent==='SEER · Helper');
  await p.waitForFunction(()=>typeof window.mockScore==='function');
  await p.locator('#saRearm').click();
  await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
  a.equal(await p.locator('.da-dialog-card').isVisible(),false);
  a.equal(await p.locator('#saRearm').isVisible(),false);
  await p.evaluate(()=>{
   let i=0;window.frame=n=>{
    const k=++i,t=10000000000+k*2000000000;
    const payload=[{id:'test-board_native-x01-'+k},{calibration_id:'synthetic-cal',has_calibration_error:false,time:{rpi_change_time:t,rpi_capture_finished_time:t,rpi_to_api_duration:300000000,unit:'ns'}},...[0,1,2,3].flatMap(Cam=>[1,2,3].map(darts=>({Cam,darts,dx:darts<=n?100+60*darts+Cam*10:0,dy:darts<=n?300+darts*40+Cam*12:0,bbx:darts<=n?110+darts*60+Cam*10:0,bby:darts<=n?270+darts*40+Cam*12:0,c:darts<=n?180:0,score:darts<=n?60:0,multiplier:darts<=n?3:1,base_score:darts<=n?20:0})))];
    window.mockScore('score',payload);
   };window.frame(0);
  });
  await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
  // Capture the actual configured automatic-submit delay; use the genuine
  // timer and scoring path rather than wall-clock thresholds on a busy runner.
  await p.evaluate(()=>{
   const original=window.setTimeout;
   window.autoSubmitDelays=[];
   window.setTimeout=function(fn,delay,...args){
    if(typeof fn==='function'&&String(fn).includes("submit('auto_reset')"))window.autoSubmitDelays.push(delay);
    return original.call(this,fn,delay,...args);
   };
   const proto=window.DartArenaSeerPayloadHelper.AutoscoringBoard.prototype;
   const ignore=proto.ignorePayload;window.ignoredFrames=[];
   proto.ignorePayload=function(payload,options){window.ignoredFrames.push({carryOver:options?.carryOver});return ignore.call(this,payload,options)};
   for(let n=1;n<=3;n++)window.frame(n);
   window.mockScore('hand_detected',{});window.frame(2);window.frame(1);window.frame(0);
  });
  await p.waitForFunction(()=>document.querySelector('#localScore0').textContent==='321');
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits.length===2);
  const visits=await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).visits);
  a.equal(visits[0].player,0);a.deepEqual(visits[0].seerHits,['T20','T20','T20']);a.ok(Number.isSafeInteger(visits[0].seerFeedbackRef));
  a.deepEqual(await p.evaluate(()=>window.autoSubmitDelays),[0]);
  a.deepEqual(await p.evaluate(()=>window.ignoredFrames),[{carryOver:false},{carryOver:false}]);
  a.equal(visits[1].player,1);a.equal(visits[1].seerHits,undefined);
  a.equal(await p.evaluate(()=>window.socketCount),1);
  const saved=await p.evaluate(async()=>{const a=window.DartArenaSeerCore.createPersistentLogArchive(localStorage,'owner',indexedDB);for(const s of await a.list())if(s.mode==='local-x01'&&(await a.read(s.id))?.events.some(e=>e.event==='visit_confirmed'&&e.accepted))return true;return false});
  a.equal(saved,true);
  // Previous-visit correction must use the same S/D/T picker, not a select.
  await p.locator('#saDetails').evaluate(el=>{el.open=true});
  await p.locator('#saPreviousEdit').click();
  await p.locator('#saPreviousDart2').click();
  a.equal(await p.locator('#saPreviousPicker').isVisible(),true);
  a.equal(await p.locator('#saPreviousPicker [data-hit="T20"]').getAttribute('aria-pressed'),'true');
  await p.locator('#saPreviousPicker [data-hit="S20"]').click();
  a.match(await p.locator('#saPreviousDart2').textContent(),/S20/);
  a.equal(await p.locator('#saPreviousReport').isEnabled(),true);
  a.equal(await p.locator('#saPreviousReport').isChecked(),false);
  await p.locator('#saPreviousReport').check();
  await p.locator('#saPreviousCancel').click();
  a.equal(await p.evaluate(async()=>{const a=window.DartArenaSeerCore.createPersistentLogArchive(localStorage,'owner',indexedDB);const logs=await Promise.all((await a.list()).map(s=>a.read(s.id)));return logs.flatMap(s=>window.DartArenaSeerCore.feedbackCandidates(s?.events)).length}),0);
  a.equal(await p.locator('#localScore0').textContent(),'321');
  await p.locator('#saPreviousEdit').click();
  await p.locator('#saPreviousDart2').click();
  await p.locator('#saPreviousPicker [data-hit="S20"]').click();
  a.equal(await p.locator('#saPreviousReport').isChecked(),false);
  await p.locator('#saPreviousReport').check();
  await p.locator('#saPreviousSave').click();
  await p.waitForFunction(()=>document.querySelector('#localScore0').textContent==='361');
  const reports=await p.evaluate(async()=>{const a=window.DartArenaSeerCore.createPersistentLogArchive(localStorage,'owner',indexedDB);const logs=await Promise.all((await a.list()).map(s=>a.read(s.id)));return logs.flatMap(s=>window.DartArenaSeerCore.feedbackCandidates(s?.events)).map(e=>e.report)});
  a.equal(reports.length,1);a.equal(reports[0].report_id,visits[0].seerFeedbackRef);a.equal(reports[0].payload.scores[3],60);a.equal(reports[0].payload.manualScores[3],20);a.match(reports[0].payload.dart3,/^test-board_/);
  // A previous-visit correction changes the authoritative token but must preserve a verified empty board.
  await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled&&document.querySelector('#saRearm').hidden);
  a.equal(await p.evaluate(()=>window.socketCount),1);
  await p.locator('#saPreviousEdit').click();
  await p.locator('#saPreviousDart2').click();
  await p.locator('#saPreviousPicker [data-hit="T20"]').click();
  await p.locator('#saPreviousSave').click();
  await p.waitForFunction(()=>document.querySelector('#localScore0').textContent==='321');
  a.equal(await p.evaluate(async()=>{const a=window.DartArenaSeerCore.createPersistentLogArchive(localStorage,'owner',indexedDB);const logs=await Promise.all((await a.list()).map(s=>a.read(s.id)));return logs.flatMap(s=>window.DartArenaSeerCore.feedbackCandidates(s?.events)).length}),0);
  await p.locator('#saDetails').evaluate(el=>{el.open=true});
  await p.locator('#saManual').click();
  await p.locator('#localScoreInput').waitFor({state:'visible'});
  await p.locator('#localScoreInput').fill('180');await p.locator('#localSubmit').click();
  await p.locator('#localScoreInput').waitFor({state:'visible'});
  await p.locator('#localScoreInput').fill('141');await p.locator('#localSubmit').click();
  await p.locator('#localCheckout').waitFor({state:'visible'});
  await p.locator('#localCheckoutChoices button').filter({hasText:/^3$/}).click();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('dartarena-local-h2h-state-v1')).status==='finished');
  await p.locator('#daLocalResultReview').click();
  a.equal(await p.locator('#localEntryCard').isVisible(),false);
  await p.locator('#saMatchLog').waitFor({state:'visible'});
  const [download]=await Promise.all([p.waitForEvent('download'),p.locator('#saMatchLog').click()]);
  a.match(download.suggestedFilename(),/^seer-helper-local-x01-.*\.json$/);
  const exported=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  a.ok(exported.events.some(e=>e.event==='visit_confirmed'&&e.accepted));
  a.deepEqual(errors,[]);
 }finally{await browser.close()}
});

test('Standalone Rival 501: ordinary helper captures validated positions, shows both modes and drops changed visits',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase'))return r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"owner",user_metadata:{seer_board_id:"test-board",seer_default_enabled:true}}}}),onAuthStateChange:()=>{}},rpc:async()=>({data:true})})}'});
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('socket.io'))return r.fulfill({contentType:'application/javascript',body:'window.io=()=>{window.socketCount=(window.socketCount||0)+1;const h={};window.mockScore=(name,payload)=>h[name]?.(payload);return {on:(n,f)=>h[n]=f,emit:()=>{},connect:()=>h.connect(),disconnect:()=>{},removeAllListeners:()=>{}}}'});
   if(u.hostname!=='dartarena.test')return r.abort();
   const path=u.pathname.slice(1);if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.includes('..')||!fs.existsSync(path)||!fs.statSync(path).isFile())return r.fulfill({status:404,body:''});
   if(path==='seer-account.js')return r.fulfill({contentType:'application/javascript',body:'window.DartArenaSeerAccount={loadPlayer:async()=>({userId:"member",isOwner:false,board:"test-board",defaultEnabled:true,db:{auth:{onAuthStateChange(){}}}})}'});
   if(['practice-cloud.js','role-visuals.js','ai-rival-501-bridge.js','ai-rival-capture.js','tournament-ai-rival-match.js'].includes(path))return r.fulfill({contentType:'application/javascript',body:''});
   const type=path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'application/octet-stream';
   return r.fulfill({contentType:type,body:path.endsWith('.html')?fs.readFileSync(path,'utf8').replace(/ integrity="[^"]+" crossorigin="anonymous"/g,''):fs.readFileSync(path)});
  });
  await p.goto('http://dartarena.test/ai-rival-501.html?format=501&opponent=bot');
  await p.locator('#seer501Toggle').waitFor();
  a.equal(await p.locator('#seer501Toggle').isChecked(),true);
  a.equal(await p.locator('#localOpponentType').inputValue(),'bot');
  await p.locator('#localName1').fill('Native player');
  await p.locator('#localStarter').selectOption('0');
  await p.locator('#localBestOf').selectOption('1');
  await p.locator('#localSetupForm button[type="submit"]').click();
  await p.waitForFunction(()=>document.querySelector('#saDetails summary strong')?.textContent==='SEER');
  await p.waitForFunction(()=>typeof window.mockScore==='function');
  await p.locator('#saRearm').click();
  await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
  a.equal(await p.locator('.da-dialog-card').isVisible(),false);
  a.equal(await p.locator('#saRearm').isVisible(),false);
  await p.evaluate(()=>{
   let i=0;window.frame=n=>{
    const k=++i,t=10000000000+k*2000000000;
    const payload=[{id:'test-board_native-x01-'+k},{calibration_id:'synthetic-cal',has_calibration_error:false,time:{rpi_change_time:t,rpi_capture_finished_time:t,rpi_to_api_duration:300000000,unit:'ns'}},...[0,1,2,3].flatMap(Cam=>[1,2,3].map(darts=>({Cam,darts,dx:darts<=n?100+60*darts+Cam*10:0,dy:darts<=n?300+darts*40+Cam*12:0,bbx:darts<=n?110+darts*60+Cam*10:0,bby:darts<=n?270+darts*40+Cam*12:0,c:darts<=n?180:0,score:darts<=n?60:0,multiplier:darts<=n?3:1,base_score:darts<=n?20:0})))];
    payload[1].dart_estimation={status:n?'ok':'empty',darts:Array.from({length:n},(_,i)=>({zone:'T20',x_mm:(i-1)*9,y_mm:-103,ambiguous:false}))};
    window.mockScore('score',payload);
   };window.frame(0);
  });
  await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
  await p.evaluate(()=>{
   for(let n=1;n<=3;n++)window.frame(n);
   window.mockScore('hand_detected',{});window.frame(0);
  });
  await p.waitForFunction(()=>document.querySelector('#localScore0').textContent==='321',null,{timeout:8000});
  const count=await p.evaluate(()=>{
   const state=JSON.parse(localStorage.getItem('dartarena-ai-rival-501-state-v1'));
   const map=window.DartArenaRivalMap;
   const before=map.collect(state)?.points.length;
   const changed=structuredClone(state);changed.visits[0].seerHits[1]='S20';
   state.visits.push({...state.visits[0],player:1});
   state.status='finished';state.winner=0;state.legs[0]=1;
   window.DartArenaLocalResults.syncX01(state,()=>{});map.show(state);
   return [before,map.collect(changed),map.collect({...state,visits:[]}),map.collect(state)?.points.length];
  });
  a.deepEqual(count,[3,null,null,3]);
  await p.locator('#rivalSeerMap').click({timeout:4000});
  const board=p.locator('.rivalSeerMap canvas');
  await board.waitFor({timeout:5000});
  const pixel=()=>board.evaluate(c=>Array.from(c.getContext('2d').getImageData(377,208,1,1).data));
  a.deepEqual(await pixel(),[39,255,240,255]);
  const [red,green]=await board.evaluate(c=>Array.from(c.getContext('2d').getImageData(377,375,1,1).data));
  a.ok(red>green,'red bull on the same board as T20');
  await p.locator('.rivalSeerMap button[aria-pressed=false]').click();
  a.notDeepEqual(await pixel(),[39,255,240,255]);
  await p.keyboard.press('Escape');a.equal(await p.locator('#daLocalResultLobby').isVisible(),true);
  a.deepEqual(errors,[]);
 }finally{await browser.close()}
});
