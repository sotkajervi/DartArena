const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
const matchId='11111111-1111-4111-8111-111111111111',challengeId='22222222-2222-4222-8222-222222222222';
const key='dartarena-seer-online-match:'+matchId+':me';
const mime={js:'application/javascript',mjs:'application/javascript',css:'text/css'};
function fixture({owner=true,room=true,opted=false,game=501,tournament=false,gameConfig={},helper=false}={}){
 const setup=`
 window.calls=[];window.authChecks=0;window.visits=0;window.checkoutPrompts=0;window.holdRpc=false;
 const id=${JSON.stringify(matchId)},challenge=${JSON.stringify(challengeId)},owner=${owner};
 let stamp=0,server={id,status:'playing',game_variant:'x01',game:${game},game_config:${JSON.stringify(gameConfig)},turn_player_id:'me',player1_id:'me',player2_id:'opp',player1_score:${game},player2_score:${game},current_leg:1,current_set:1,updated_at:'v0'},row=${room?'null':'{...server}'};
 const apply=x=>{row={...x};window.dispatchEvent(new Event('dartarena:score-state'))};
 window.turnBack=rest=>{server={...server,turn_player_id:'me',player1_score:rest,updated_at:'v'+(++stamp)};apply(server)};
 window.DartArenaCheckout={possibleDarts:()=>[1,2,3],askDarts:async()=>{window.checkoutPrompts++;return 1}};
 const db={
   auth:{getUser:async()=>({data:{user:{id:'me',user_metadata:{seer_board_id:'test-board',seer_default_enabled:true,seer_payload_helper_enabled:${helper}}}}}),onAuthStateChange:()=>{}},
   from(){return {select(){return this},eq(){return this},abortSignal(){return this},async maybeSingle(){return {data:{...server}}},async single(){return {data:{...server}}}}},
   rpc(name,p){
     if(name==='is_owner'){window.authChecks++;return Promise.resolve({data:owner})}
     if(name!=='submit_x01_checked')throw Error('Unexpected RPC '+name);
     return {async abortSignal(){
       window.calls.push({...p});
       if(window.holdRpc)await new Promise(resolve=>window.releaseRpc=()=>{window.holdRpc=false;resolve()});
       if(p.p_expected_at!==server.updated_at||server.turn_player_id!=='me')return {error:Error('DA_STALE_SCORE_STATE')};
       if(window.failRpc)return {error:Error('network failure')};
       const rest=server.player1_score-p.p_score,bust=rest<0||rest===1;
       if(rest===0&&!p.p_darts)return {error:Error('Checkout requires dart count')};
       window.visits++;server={...server,player1_score:bust?server.player1_score:rest,turn_player_id:'opp',updated_at:'v'+(++stamp)};
       if(p.p_darts)server={...server,status:'finished',turn_player_id:null};
       if(window.lostReply)return {error:Error('lost reply')};
       return {data:{match:{...server},bust}};
     }};
   }
 };
 window.DartArenaSupabaseClient=db;
 window.DartArenaMatchEngineState={match:()=>row,profile:()=>({id:'me'}),client:()=>db,matchId:()=>id,applyScoreState:apply};
 window.DartArenaChallengeRoomState={challengeId:()=>challenge,user:()=>'me',client:()=>db};
 window.DartArenaChallengeSamePageHandoff={enter:async()=>{document.getElementById('waiting')?.remove();document.getElementById('matchArea').hidden=false;apply(server);return true}};
 window.enterTournament=()=>{document.getElementById('waiting')?.remove();document.getElementById('matchArea').hidden=false;apply(server)};
 if(${opted})sessionStorage.setItem(${JSON.stringify(key+(gameConfig.chicago?':chicago_'+gameConfig.chicago_stage:''))},'seer');
 `;
 return '<!doctype html><html><head><meta charset="utf-8"></head><body class="match-page">'+
  (room?(tournament?'<div id="waiting">Tournament waiting room</div>':'<div id="waiting"><label>Spill<select id="roomGame"><option value="501">501</option></select></label></div>'):'')+
  '<section id="matchArea"'+(room?' hidden':'')+'><div class="score-entry"><input id="matchScoreInput"><button id="matchScoreBtn">Registrer</button></div><p id="matchMessage"></p><div id="matchFormat"></div><div id="matchLegs1"></div><div id="matchLegs2"></div></section>'+
  '<script>'+setup+'</script><script src="/challenge-x01-transition.js"></script><script src="/set-engine.js"></script><script src="/seer-online-501.js"></script></body></html>';
}
test('Tournament entrypoints load the shared adapter and current checked X01 controller',()=>{
 a.match(fs.readFileSync('tournament-match-room.html','utf8'),/seer-online-501\.js\?v=20261209-native1/);
 a.match(fs.readFileSync('tournament-match-room.html','utf8'),/tournament-same-page-handoff-dev\.js\?v=20261208-seer1/);
 a.match(fs.readFileSync('tournament-same-page-handoff-dev.js','utf8'),/set-engine\.js\?v=20261208-seer-online1/);
 a.match(fs.readFileSync('match.html','utf8'),/seer-online-501\.js\?v=20261209-native1/);
});
test('Online 501: explicit Owner choice, checked score revision, pending lock, opposite turn, bust and checkout',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  async function open(opts){
   const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async r=>{
     const u=new URL(r.request().url());
     if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('socket.io'))return r.fulfill({contentType:mime.js,body:'window.io=()=>{window.socketCount=(window.socketCount||0)+1;const h={};window.mockScore=(n,p)=>h[n]?.(p);return {on:(n,f)=>h[n]=f,emit:(n,v)=>{if(n===\'join\')window.joinRole=v.client_role},connect:()=>h.connect(),disconnect:()=>{},removeAllListeners:()=>{}}}'});
     if(u.hostname!=='dartarena.test')return r.abort();
     const file=u.pathname.slice(1);
     if(file==='room.html'||file==='match.html'||file==='tournament-match-room.html')return r.fulfill({contentType:'text/html',body:fixture(opts)});
     if((!(/^[A-Za-z0-9_.-]+$/.test(file)||file==='seer/helper-panel.mjs'||/^vendor\/seer-payload-helper\/src\/[A-Za-z0-9_.-]+\.js$/.test(file)))||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.fulfill({status:404,body:''});
     return r.fulfill({contentType:mime[file.split('.').pop()]||'application/octet-stream',body:fs.readFileSync(file)});
   });
   const path=opts.tournament==='fallback'?'match.html?id='+matchId+'&tournamentMatch='+challengeId:opts.tournament?'tournament-match-room.html?id='+challengeId+'&samePageDev=1':opts.room===false?'match.html?id='+matchId:'room.html?id='+challengeId+'&challengeSeamlessDev=1';
   await page.goto('http://dartarena.test/'+path);
   return {page,errors};
  }
  async function ready(p){await p.waitForFunction(()=>{const d=document.querySelector('#saLiveDarts'),t=document.querySelector('#saTile0');return !!d&&!!t&&!d.hidden&&!t.disabled})}
  async function start(p){
   await p.locator('#seerOnlineMount').waitFor();
   await p.locator('#saRearm').waitFor({timeout:8000});await p.locator('#saRearm').click();await ready(p);
   await p.evaluate(()=>{
     let seq=0;const send=obs=>window.mockScore('score',[{id:'online-'+(++seq)},{calibration_id:'c',has_calibration_error:false},...obs]);
     window.emptyBoard=()=>{const obs=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));send(obs);send(obs)};
     window.throwDarts=ds=>{const obs=[];ds.forEach(([n,m],i)=>{for(let Cam=0;Cam<4;Cam++)obs.push({Cam,darts:i+1,dx:100*(i+1)+Cam*10,dy:100*(i+1),score:n*m,base_score:n,multiplier:m});send(obs.slice())})};
   });
  }
  async function turn(p,rest){await p.evaluate(n=>{window.turnBack(n);window.emptyBoard()},rest);await ready(p)}
  async function visit(p,ds,n){await ready(p);await p.evaluate(d=>{window.throwDarts(d);window.emptyBoard()},ds);await p.waitForFunction(k=>window.calls.length===k,kSafe(n))}
  const kSafe=n=>n;
  // A normal player cannot activate SEER even if local preference is forged.
  {
   const {page:p,errors}=await open({owner:false,room:false,opted:true,helper:true});
   await p.waitForFunction(()=>window.authChecks>0&&!!window.DartArenaX01AutoScore,null,{timeout:8000}).catch(async e=>{
     throw Error('Owner denial bootstrap: '+JSON.stringify({errors,...await p.evaluate(k=>({authChecks:window.authChecks,scoreReady:!!window.DartArenaX01AutoScore,adapterReady:!!window.DartArenaSeerOnline,accountReady:!!window.DartArenaSeerAccount,preference:sessionStorage.getItem(k),match:window.DartArenaMatchEngineState?.match(),scripts:[...document.scripts].map(s=>s.src)}),key)})+'; '+e.message)
   });
   await p.waitForTimeout(150);
   a.equal(await p.locator('#seerOnlineMount').count(),0);a.equal(await p.locator('#matchScoreInput').isDisabled(),false);
   a.equal(await p.evaluate(()=>window.socketCount||0),0);a.deepEqual(errors,[]);await p.close();
  }
  for(const opts of [{owner:true,room:false,opted:false},{owner:true,room:false,opted:true,game:601},{owner:true,room:false,opted:true,tournament:true,game:601}]){
   const {page:p,errors}=await open(opts);await p.waitForFunction(()=>!!window.DartArenaX01AutoScore);await p.waitForTimeout(150);
   a.equal(await p.locator('#seerOnlineMount').count(),0);a.equal(await p.evaluate(()=>window.authChecks),0);a.deepEqual(errors,[]);await p.close();
  }
  // Newly supported formats use the same guarded submission and require explicit activation.
  for(const game of [170,301,1001,2001]){
   const {page:p,errors}=await open({owner:true,room:false,opted:true,game});
   await start(p);await visit(p,[[20,1],[20,1],[20,1]],1);
   await p.waitForFunction(()=>window.visits===1);
   a.equal(await p.evaluate(()=>window.calls[0].p_score),60);
   a.equal(await p.evaluate(()=>window.DartArenaMatchEngineState.match().player1_score),game-60);
   a.deepEqual(errors,[]);await p.close();
  }
  // Chicago DIDO: a triple before the opening double is not credited.
  {
   const {page:p,errors}=await open({owner:true,room:false,opted:true,game:301,gameConfig:{chicago:true,chicago_stage:1}});
   await start(p);await visit(p,[[20,3],[20,3],[20,3]],1);
   await p.waitForFunction(()=>window.visits===1);
   a.equal(await p.evaluate(()=>window.calls[0].p_score),0);
   await turn(p,301);await visit(p,[[20,3],[20,2],[20,3]],2);
   await p.waitForFunction(()=>window.visits===2);
   a.equal(await p.evaluate(()=>window.calls[1].p_score),100);
   await turn(p,201);await visit(p,[[20,3],[20,3],[20,3]],3);
   await p.waitForFunction(()=>window.visits===3);
   a.equal(await p.evaluate(()=>window.calls[2].p_score),180);
   a.deepEqual(errors,[]);await p.close();
  }
  // The tournament handoff and fallback both use the authenticated live match,
  // never the tournament match ID, and begin in manual mode for a fresh match.
  for(const tournament of [true,'fallback']){
   const {page:p,errors}=await open({owner:false,room:false,tournament,opted:true});
   await p.waitForFunction(()=>window.authChecks>0&&!!window.DartArenaX01AutoScore);
   await p.waitForTimeout(150);
   a.equal(await p.locator('#seerOnlineMount').count(),0);
   a.equal(await p.locator('#matchScoreInput').isDisabled(),false);
   a.equal(await p.evaluate(()=>window.socketCount||0),0);
   a.deepEqual(errors,[]);await p.close();
  }
  for(const tournament of [true,'fallback']){
   const samePage=tournament===true;
   const {page:p,errors}=await open({owner:true,room:samePage,tournament});
   if(samePage){
     await p.waitForTimeout(200);
     a.equal(await p.locator('#seerOnlineMount').count(),0);
     a.equal(await p.evaluate(()=>window.authChecks),0);
     await p.evaluate(()=>window.enterTournament());
   }
   await p.locator('#seerOnlineMount').waitFor();
   a.equal(await p.locator('#matchScoreInput').isDisabled(),false);
   a.equal(await p.evaluate(()=>window.socketCount||0),0);
   await p.locator('#saResume').click();await start(p);
   a.equal(await p.locator('#matchScoreInput').isDisabled(),true);
   await visit(p,[[20,1],[20,1],[20,1]],1);
   await p.waitForFunction(()=>window.visits===1);
   a.deepEqual(await p.evaluate(()=>window.calls[0]),{p_match_id:matchId,p_score:60,p_expected_at:'v0',p_darts:null});
   await p.evaluate(()=>{window.throwDarts([[20,3]]);window.emptyBoard()});
   await p.waitForTimeout(500);a.equal(await p.evaluate(()=>window.calls.length),1);
   await turn(p,40);await visit(p,[[20,2]],2);
   await p.waitForFunction(()=>window.DartArenaMatchEngineState.match().status==='finished');
   a.equal(await p.evaluate(()=>window.calls[1].p_darts),1);
   a.deepEqual(errors,[]);await p.close();
  }
  // Owner enters through the real challenge transition, not a separate game room.
  {
   const {page:p,errors}=await open({owner:true,room:true});
   const toggle=p.locator('#seerOnlineRoomToggle');await toggle.waitFor();a.equal(await toggle.isChecked(),false);await toggle.check();
   await p.evaluate(id=>window.DartArenaChallengeStart.open(id,'x01'),matchId);await start(p);
   a.equal(await p.evaluate(k=>sessionStorage.getItem(k),key),'seer');
   a.equal(await p.locator('#matchScoreInput').isDisabled(),true);
   await p.evaluate(()=>window.holdRpc=true);await visit(p,[[20,3],[20,3],[20,3]],1);
   a.equal(await p.evaluate(()=>window.visits),0);
   a.equal(await p.locator('#saTile0').isDisabled(),true);
   await p.evaluate(()=>{
     const input=document.getElementById('matchScoreInput');input.value='60';
     document.getElementById('matchScoreBtn').dispatchEvent(new MouseEvent('click',{bubbles:true}));
     window.throwDarts([[20,3]]);window.emptyBoard();
   });
   await p.waitForTimeout(800);a.equal(await p.evaluate(()=>window.calls.length),1);
   await p.evaluate(()=>window.releaseRpc());await p.waitForFunction(()=>window.visits===1);
   a.equal(await p.evaluate(()=>window.DartArenaMatchEngineState.match().player1_score),321);
   a.deepEqual(await p.evaluate(()=>window.calls[0]),{p_match_id:matchId,p_score:180,p_expected_at:'v0',p_darts:null});
   // Off-turn frames must never become a new server visit.
   await p.evaluate(()=>{window.throwDarts([[20,3],[20,3],[20,3]]);window.emptyBoard()});
   await p.waitForTimeout(800);a.equal(await p.evaluate(()=>window.calls.length),1);
   await turn(p,40);await visit(p,[[20,1],[20,1]],2);
   await p.waitForFunction(()=>window.visits===2);a.equal(await p.evaluate(()=>window.calls[1].p_score),0);
   a.equal(await p.evaluate(()=>window.calls[1].p_darts),null);
   a.equal(await p.evaluate(()=>window.DartArenaMatchEngineState.match().player1_score),40);
   await turn(p,40);await visit(p,[[20,2]],3);
   await p.waitForFunction(()=>window.DartArenaMatchEngineState.match().status==='finished');
   a.equal(await p.evaluate(()=>window.calls[2].p_darts),1);a.equal(await p.evaluate(()=>window.checkoutPrompts),0);
   a.deepEqual(errors,[]);await p.close();
  }
  // Presentation regression using the actual TV docking styles and a simulated video frame.
  {
   const {page:p,errors}=await open({owner:true,room:false,opted:true});
   await start(p);
   await p.addStyleTag({url:'http://dartarena.test/opponent-focus.css'});
   await p.addStyleTag({url:'http://dartarena.test/match-own-turn.css'});
   await p.evaluate(()=>{
     const view=document.getElementById('matchArea');view.id='matchView';
     const grid=document.createElement('div');grid.id='videoGrid';
     grid.innerHTML='<div class="remote-card"></div><div class="focus-local-pip"></div>';
     const dock=document.createElement('div');dock.id='focusInputDock';dock.className='focus-input-dock';
     view.append(grid,dock);
     dock.append(document.getElementById('seerOnlineMount'),document.querySelector('.score-entry'));
     document.body.classList.add('match-tv-layout','standard-tv-layout','own-turn-focus');
     window.throwDarts([[20,1],[1,1],[1,1]]);
   });
   await p.locator('#seerOnlineRest').waitFor();
   a.equal(await p.locator('#seerOnlineRest').textContent(),'Rest: 479');
   a.equal(await p.locator('#seerOnlineRest').evaluate(el=>!!el.closest('.seer-online-visit')),true);
   for(const width of [1280,900]){
    await p.setViewportSize({width,height:900});
    await p.waitForTimeout(350);
    const frame=await p.locator('#videoGrid').boundingBox(),hud=await p.locator('.seer-online-visit').boundingBox(),pip=await p.locator('.focus-local-pip').boundingBox(),badge=await p.locator('#saDetails').boundingBox();
    a.ok(frame&&hud&&pip&&badge);
    a.ok(hud.x>=frame.x&&hud.y>=frame.y&&hud.y+hud.height<=frame.y+frame.height+1,'HUD inside camera');
    a.ok(hud.x+hud.width<=pip.x,'HUD clear of own camera');
    a.ok(badge.x>=frame.x&&badge.y>=frame.y&&badge.y+badge.height<hud.y,'status at top');
    a.equal(await p.locator('#matchScoreInput').isVisible(),false);
   }
   await p.locator('#saDetails summary').click();
   a.equal(await p.locator('#saLog').isVisible(),true);
   await p.locator('#saDetails summary').click();
   await p.locator('#saTile0').click();
   a.equal(await p.locator('#saPicker').isVisible(),true);
   await p.locator('#saPickerClose').click();
   await p.setViewportSize({width:600,height:850});
   a.equal(await p.locator('#seerOnlineMount').evaluate(el=>getComputedStyle(el).position),'static');
   a.equal(await p.locator('#saTile0').isVisible(),true);
   a.deepEqual(errors,[]);await p.close();
  }
  // Automatic recalibration on a confirmed empty board must preserve the visit.
  {
    const {page:p,errors}=await open({owner:true,room:false,opted:true});await start(p);
    const sockets=await p.evaluate(()=>window.socketCount);
    await p.evaluate(()=>{
      window.throwDarts([[20,1],[20,1],[20,1]]);
      const obs=[0,1,2,3].map(Cam=>({Cam,dx:0,dy:0,score:0}));
      for(let i=0;i<2;i++)window.mockScore('score',[{id:'new-cal-empty-'+i},{calibration_id:'after-removal'},...obs]);
    });
    await p.waitForFunction(()=>window.calls.length===1);
    a.equal(await p.evaluate(()=>window.calls[0].p_score),60);
    a.equal(await p.evaluate(()=>window.socketCount),sockets);
    a.deepEqual(errors,[]);await p.close();
  }
  // Real log regression: ping-only connection, manual Start, protected recalibration,
  // manual fallback, reconnect, and a subsequent healthy first throw.
  {
   const {page:p,errors}=await open({owner:true,room:false,opted:true});await start(p);
   const status=p.locator('#saConnection'),state=()=>status.getAttribute('data-seer-state');
   a.equal(await state(),'waiting_data');
   a.equal(await p.evaluate(()=>window.joinRole),'app');
   await p.evaluate(()=>window.mockScore('ping'));
   a.equal(await state(),'waiting_data');
   a.match(await p.locator('#saStatus').textContent(),/Venter på kastdata/);
   await p.evaluate(()=>window.throwDarts([[20,1]]));
   a.equal(await state(),'ready');a.equal(await p.locator('#saTileHit0').textContent(),'S20');
   await p.evaluate(()=>window.mockScore('score',[{id:'calibration-change'},{calibration_id:'new-calibration',has_calibration_error:false},...[0,1,2,3].map(Cam=>({Cam,darts:1,dx:100+Cam*10,dy:100,score:20,base_score:20,multiplier:1}))]));
   a.equal(await state(),'waiting_board');
    a.match(await p.locator('#saStatus').textContent(),/SEER rekalibrert/);
    a.equal(await p.locator('#saTileHit0').textContent(),'S20');
    await p.evaluate(()=>window.mockScore('score',[{id:'new-epoch-dart'},{calibration_id:'new-calibration'},...[0,1,2,3].map(Cam=>({Cam,dx:210+Cam*10,dy:210,score:6,base_score:6,multiplier:1}))]));
    a.equal(await p.locator('#saTileHit1').textContent(),'–');
    a.equal(await p.locator('#saEnd').isDisabled(),true);
    a.equal(await p.evaluate(()=>window.calls.length),0);
    await p.locator('#saManual').click();
    a.equal(await p.locator('#matchScoreInput').isDisabled(),false);
    await p.locator('#saResume').click();await p.locator('#saRearm').waitFor();await p.locator('#saRearm').click();await ready(p);
   a.equal(await state(),'waiting_data');
   await p.evaluate(()=>window.mockScore('ping'));
   a.equal(await state(),'waiting_data');
   await p.evaluate(()=>window.mockScore('calibration-failed'));
   a.equal(await state(),'error');a.match(await p.locator('#saStatus').textContent(),/Kalibreringsfeil/);
   await p.waitForTimeout(300);a.equal(await state(),'error');
   a.equal(await p.locator('#matchScoreInput').isDisabled(),false);
   await p.locator('#saResume').click();await p.locator('#saRearm').waitFor();await p.locator('#saRearm').click();await ready(p);
   a.equal(await state(),'waiting_data');
   await p.evaluate(()=>window.mockScore('board_status',{status:'idle',board_connected:true,problems:[],last_calibration_at:Date.now(),calibration_failure_message:null}));
   a.equal(await state(),'ready');a.equal(await p.locator('#saTileHit0').textContent(),'–');
   await p.evaluate(()=>window.mockScore('board_status',{status:'slow_event',board_connected:true,problems:[],last_calibration_at:Date.now()}));
   a.equal(await state(),'slow');
   await p.evaluate(()=>window.mockScore('board_status',{status:'in_game',board_connected:true,problems:[],last_calibration_at:Date.now()}));
   a.equal(await state(),'ready');
   await p.evaluate(()=>window.throwDarts([[20,3]]));
   a.equal(await state(),'ready');
   await p.evaluate(()=>{window.mockScore('hand_detected',{});window.mockScore('hand_detected',{});window.throwDarts([[20,3],[5,1]])});
   a.equal(await p.locator('#saTileHit0').textContent(),'T20');
   a.equal(await p.locator('#saTileHit1').textContent(),'–');
   await p.evaluate(()=>window.mockScore('score',[{id:'invalid-confirmation'},{calibration_id:'c',is_additional_capture:1},...[0,1,2,3].map(Cam=>({Cam,dx:20,dy:20,score:5,base_score:5,multiplier:1}))]));
   await p.waitForTimeout(700);a.equal(await p.evaluate(()=>window.calls.length),0);
   // An additional empty frame followed by a hand must never submit.
   await p.evaluate(()=>{window.emptyBoard();window.mockScore('hand_detected',{});window.mockScore('hand_detected',{})});
   await p.waitForTimeout(800);a.equal(await p.evaluate(()=>window.calls.length),0);
   a.equal(await p.locator('#saTileHit0').textContent(),'T20');
   // Even a hand arriving during the final resolve/commit window cancels it.
   await p.evaluate(()=>{
     window.handResetSeen=false;
     const status=document.getElementById('saStatus');
     const observer=new MutationObserver(()=>{if(status.textContent.includes('Kontroller uavklarte piler')){observer.disconnect();window.handResetSeen=true;window.mockScore('hand_detected',{})}});
     observer.observe(status,{childList:true,subtree:true,characterData:true});
     window.emptyBoard();
   });
   await p.waitForFunction(()=>window.handResetSeen);
   await p.waitForTimeout(800);a.equal(await p.evaluate(()=>window.calls.length),0);
   a.equal(await p.locator('#saTileHit0').textContent(),'T20');
   await p.evaluate(()=>window.mockScore('score',[{id:'confirmed-empty'},{calibration_id:'c',is_additional_capture:1},...[0,1,2,3].map(Cam=>({Cam,darts:0,dx:0,dy:0,score:0}))]));
   await p.waitForFunction(()=>window.visits===1);
   a.equal(await p.evaluate(()=>window.calls.length),1);
   a.equal(await p.evaluate(()=>window.calls[0].p_score),60);
   await p.waitForTimeout(700);a.equal(await p.evaluate(()=>window.calls.length),1);
   a.deepEqual(errors,[]);await p.close();
  }
  // A joined socket does not imply an online board. Errors restore manual mode.
  {
   const {page:p,errors}=await open({owner:true,room:false,opted:true});await start(p);
   await p.evaluate(()=>window.mockScore('board_status',{status:'no_ping',board_connected:false,problems:[]}));
   a.equal(await p.locator('#saConnection').getAttribute('data-seer-state'),'error');
   a.match(await p.locator('#saStatus').textContent(),/SEER-enheten er frakoblet/);
   a.equal(await p.locator('#matchScoreInput').isDisabled(),false);
   a.equal(await p.evaluate(()=>window.calls.length),0);
   await p.locator('#saResume').click();await p.locator('#saRearm').waitFor();await p.locator('#saRearm').click();await ready(p);
   await p.evaluate(()=>window.mockScore('board_status',{status:'error',board_connected:true,problems:['calibration_failed'],calibration_failure_message:'private diagnostic'}));
   a.match(await p.locator('#saStatus').textContent(),/Kalibreringsfeil/);
   a.equal(await p.evaluate(()=>window.calls.length),0);
   await p.locator('#saResume').click();await p.locator('#saRearm').waitFor();await p.locator('#saRearm').click();await ready(p);
   await p.evaluate(()=>window.mockScore('join_refused',{}));
   a.match(await p.locator('#saStatus').textContent(),/avviste tilkoblingen/);
   a.deepEqual(errors,[]);await p.close();
  }
  // Lost reply: server accepted exactly once, refresh reconciles it, SEER stops and never retries.
  {
   const {page:p,errors}=await open({owner:true,room:false,opted:true});await start(p);
   await p.evaluate(()=>window.lostReply=true);await visit(p,[[20,1],[20,1],[20,1]],1);
   await p.waitForFunction(()=>window.visits===1&&document.querySelector('#saResume')&&!document.querySelector('#saResume').hidden);
   a.equal(await p.evaluate(()=>window.DartArenaMatchEngineState.match().player1_score),441);
   await p.waitForTimeout(800);a.equal(await p.evaluate(()=>window.calls.length),1);
   a.equal(await p.evaluate(k=>sessionStorage.getItem(k),key),'manual');
   await p.evaluate(()=>window.turnBack(441));await p.waitForFunction(()=>!document.querySelector('#matchScoreInput').disabled);
   a.deepEqual(errors,[]);await p.close();
  }
  // Native supplier module is imported through the real shared online host.
  // All sockets and server writes are intercepted, including checkout.
  for(const opts of [{owner:true,room:false,opted:true,helper:true,game:501},{owner:true,room:false,opted:true,helper:true,game:170},{owner:true,room:false,opted:false,helper:true,tournament:true,game:501}]){
   const {page:p,errors}=await open(opts);
   await p.locator('#seerOnlineMount').waitFor();
   if(!opts.opted)await p.locator('#saResume').click();
   await p.waitForFunction(()=>typeof window.mockScore==='function'&&window.socketCount===1&&document.querySelector('#saConnection')?.dataset.seerState!=='connecting');
   await p.evaluate(()=>{
    let ms=Date.now();
    window.helperShot=ds=>{
     ms+=3000;const t=String(BigInt(ms)*1000000n);
     const payload=[{id:'helper-'+ms},{calibration_id:'synthetic',time:{rpi_capture_finished_time:t,rpi_change_time:t,rpi_to_api_duration:500000000,unit:'ns'}}];
     for(let Cam=0;Cam<4;Cam++)for(let i=0;i<3;i++){
      const [n,m]=ds[i]||[0,1],hit=i<ds.length;
      payload.push({Cam,darts:i+1,dx:hit?100+100*i+Cam:0,dy:hit?200+100*i+Cam:0,c:hit?200:0,bbx:hit?110+100*i+Cam:0,bby:hit?210+100*i+Cam:0,score:n*m,base_score:n,multiplier:m});
     }
     window.mockScore('score',payload);return payload;
    };
    window.helperShot([]);
   });
   await ready(p);
   await p.evaluate(()=>{window.helperShot([[20,3]]);window.helperShot([[20,3],[19,1]]);window.helperShot([[20,3],[19,1],[25,2]]);window.mockScore('hand_detected',{});window.helperShot([[1,1]]);});
   a.equal(await p.locator('#saTileHit2').textContent(),'BULL');
   a.equal(await p.evaluate(()=>window.calls.length),0);
   await p.evaluate(()=>{window.lastHelperReset=window.helperShot([])});
   await p.waitForFunction(()=>window.visits===1);
   a.equal(await p.evaluate(()=>window.calls[0].p_score),129);
   a.equal(await p.evaluate(()=>window.DartArenaMatchEngineState.match().player1_score),opts.game-129);
   await p.evaluate(()=>window.mockScore('score',window.lastHelperReset));
   await p.waitForTimeout(700);a.equal(await p.evaluate(()=>window.calls.length),1);
   await p.evaluate(()=>window.turnBack(40));await ready(p);
   await p.evaluate(()=>{window.helperShot([[20,2]]);window.mockScore('hand_detected',{});window.helperShot([])});
   await p.waitForFunction(()=>window.visits===2);
   a.equal(await p.evaluate(()=>window.calls[1].p_darts),1);
   a.deepEqual(errors,[]);await p.close();
  }
 }finally{await browser.close()}
});
