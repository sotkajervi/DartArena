'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{chromium}=require('playwright'),fs=require('node:fs');
const Core=require('../seer-core.js');
function event(id,revision,status='throwing',segments=['T20'],extra={}){
 const darts=segments.map((segment,i)=>{const hit=segment==='BULL'?'D25':segment==='25'?'S25':segment;
  return {number:i+1,segment,score:Core.points(hit),base_score:segment==='BULL'?50:segment==='25'?25:segment==='MISS'?0:Number(segment.slice(1)),multiplier:segment==='BULL'||segment==='25'?1:segment==='MISS'?0:{S:1,D:2,T:3}[segment[0]],throw_id:'board_capture'+i};
 });
 return {schema_version:1,board_id:'board',turn_id:id,revision,status,reason:status==='ended'?'reset':status==='collecting'?'hand_detected':'dart',synced:true,darts,darts_detected:darts.length,total_score:darts.reduce((n,d)=>n+d.score,0),...extra};
}
test('Owner ScoreV2 pilot consumes only V2, commits latest ended visit once, reviews ambiguity, handles faults',async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.LOCAL_CHROMIUM?{executablePath:process.env.LOCAL_CHROMIUM}:{})});
 try{
  const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('https://dartarena.test/**',r=>r.fulfill({contentType:'text/html',body:'<div id="panel"></div>'}));
  await p.goto('https://dartarena.test/local-head-to-head.html');
  await p.addScriptTag({content:fs.readFileSync('seer-core.js','utf8')});
  await p.addScriptTag({content:fs.readFileSync('seer-live-501.js','utf8')});
  await p.evaluate(()=>{
   const handlers={};let state={},rest=501;
   window.DartArenaDialog={confirm:async()=>true}; // No raw tracker/helper dependency in ScoreV2.
   window.io=()=>window.testSocket={active:false,recovered:false,on:(n,f)=>{handlers[n]=f},emit:()=>{},connect:()=>handlers.connect(),disconnect(){},removeAllListeners(){}};
   window.fire=(n,v)=>handlers[n]?.(v);window.hasHandler=n=>!!handlers[n];
   window.commits=[];window.preview=null;window.locked=false;
   const db={auth:{onAuthStateChange(){}}},account={db,isOwner:true,userId:'owner',board:'board',scoreEngine:'scorev2'};
   window.DartArenaSeerAccount={loadPlayer:async()=>account};
   window.setRest=n=>{rest=n;state={};window.panel.sync()};
   window.panel=window.DartArenaSeerCore.mountVisitPanel({element:document.getElementById('panel'),db,account,context:()=>({state,rest}),layout:v=>window.locked=v,resolveResult:(c,h,t)=>window.DartArenaSeerLive501.removedVisit(c.rest,h,t),commit:async(token,hits)=>{if(token!==state)return false;window.commits.push(hits);state={};return true},renderPreview:v=>window.preview=v,logPrefix:'dartarena-seer-local-rival'});
  });
  await p.locator('#saResume').click();
  await p.waitForFunction(()=>window.hasHandler('scoreV2'));
  a.equal(await p.evaluate(()=>window.hasHandler('score')),false);
  const fire=(n,data)=>p.evaluate(([n,data])=>window.fire(n,data),[n,data]);
  await fire('board_status',{status:'idle',problems:[],board_connected:true,last_calibration_at:Date.now()});
  await fire('scoreV2',event('old',5,'ended',['S20'],{reason:'snapshot'}));
  a.equal(await p.locator('#saRearm').textContent(),'Start!');
  a.equal(await p.locator('#saFooter').evaluate(el=>el.classList.contains('seer-initial-start')),true);
  await p.locator('#saRearm').click();
  await p.waitForFunction(()=>window.preview!==null);
  a.equal(await p.locator('#saFooter').evaluate(el=>el.classList.contains('seer-initial-start')),false);
  await fire('score',[]); // ignored
  const packet=event('one',1,'throwing',['T20'],{scoring_version:'0.1.4',time:{unit:'ns',rpi_to_api_duration:12345},future_value:'unlogged'});
  packet.darts[0].captured_at='1788184931650000000';
  await fire('scoreV2',packet);
  await fire('scoreV2',event('one',2,'complete',['T20','S19','S5']));
  a.equal(await p.locator('#saTileHit2').textContent(),'S5');
  await fire('scoreV2',event('one',1,'throwing',['S1']));
  a.equal(await p.locator('#saTileHit2').textContent(),'S5');
  await fire('scoreV2',event('one',3,'collecting',['T20','S19','S5']));
  a.deepEqual(await p.evaluate(()=>window.commits),[]);
  const final=event('one',4,'ended',['T20','S19','S1']);
  await fire('scoreV2',final);await p.waitForFunction(()=>window.commits.length===1);
  await fire('scoreV2',final);
  a.deepEqual(await p.evaluate(()=>window.commits),[['T20','S19','S1']]);
  // No inferred miss: an incomplete visit requires explicit review.
  await fire('scoreV2',event('two',1,'throwing',['S20'],{synced:false}));
  await fire('scoreV2',event('two',2,'ended',['S20'],{synced:false}));
  a.equal(await p.locator('#saSaveEdit').isDisabled(),true);
  for(const i of [1,2]){await p.locator('#saTile'+i).click();await p.locator('#saPicker [data-hit="MISS"]').click()}
  await p.locator('#saSaveEdit').click();await p.waitForFunction(()=>window.commits.length===2);
  a.deepEqual(await p.evaluate(()=>window.commits[1]),['S20','MISS','MISS']);
  // Terminal double does not need dummy extra darts.
  await p.evaluate(()=>window.setRest(50));
  // A changed game token disarms an already armed empty visit; rearm explicitly.
  await p.locator('#saRearm').click();
  await fire('scoreV2',event('three',1,'throwing',['BULL']));
  await fire('scoreV2',event('three',2,'ended',['BULL']));
  await p.waitForFunction(()=>window.commits.length===3);
  a.deepEqual(await p.evaluate(()=>window.commits[2]),['D25']);
  await fire('scoreV2',event('four',1,'throwing',['S20']));
  await fire('disconnect','transport close');
  a.equal(await p.evaluate(()=>window.locked),false);
  await fire('scoreV2',event('four',2,'ended',['S20','S20','S20']));
  a.equal(await p.evaluate(()=>window.commits.length),3);

  // Real pilot regression: joining an empty throwing snapshot already has
  // the next physical turn ID. The first live update is not necessarily rev 1.
  await p.evaluate(()=>window.setRest(501));
  await p.locator('#saResume').click();
  await p.waitForFunction(()=>document.querySelector('#saConnection').dataset.seerState==='waiting_data');
  await fire('board_status',{status:'idle',problems:[],board_connected:true,last_calibration_at:Date.now()});
  await fire('scoreV2',event('five',1,'throwing',[],{reason:'snapshot'}));
  await p.locator('#saRearm').click();
  await p.waitForFunction(()=>window.preview!==null);
  await fire('board_status',{status:'slow_event',problems:['slow_event'],board_connected:true,last_calibration_at:Date.now()});
  await fire('scoreV2',event('five',3,'complete',['S20','S19','S5'],{synced:false}));
  a.equal(await p.locator('#saTileHit0').textContent(),'S20');
  await p.locator('#saTile1').click();
  await p.locator('#saPicker [data-hit="T19"]').click();
  await fire('scoreV2',event('five',4,'ended',['S20','S19','S5'],{reason:'missed_reset',synced:true}));
  await p.waitForFunction(()=>window.commits.length===4);
  a.deepEqual(await p.evaluate(()=>window.commits[3]),['S20','T19','S5']);
  a.equal(await p.locator('#saSaveEdit').isVisible(),false);
  await fire('scoreV2',event('five',5,'ended',['S20','S19','S5']));
  a.equal(await p.evaluate(()=>window.commits.length),4);

  // A final authoritative turn can contain a later physical dart after checkout.
  await p.evaluate(()=>window.setRest(40));
  await p.locator('#saRearm').click();
  await fire('scoreV2',event('six',4,'ended',['D20','S1','S1']));
  await p.waitForFunction(()=>window.commits.length===5);
  a.deepEqual(await p.evaluate(()=>window.commits[4]),['D20']);

  // Let Socket.IO recover the room and deliver a full revision. A fresh join
  // instead requires the user to verify the board, never rescore a snapshot.
  await p.evaluate(()=>window.setRest(501));
  await p.locator('#saRearm').click();
  await fire('scoreV2',event('seven',1,'throwing',['S20']));
  await p.evaluate(()=>window.testSocket.active=true);
  await fire('disconnect');
  await fire('scoreV2',event('seven',3,'complete',['S20','S19','S5']));
  await fire('scoreV2',event('seven',4,'ended',['S20','S19','S5']));
  await p.evaluate(()=>window.testSocket.recovered=true);
  await fire('connect');
  await p.waitForFunction(()=>window.commits.length===6);
  a.deepEqual(await p.evaluate(()=>window.commits[5]),['S20','S19','S5']);
  await fire('disconnect');
  await p.evaluate(()=>window.testSocket.recovered=false);
  await fire('connect');
  await fire('board_status',{status:'in_game',problems:[],board_connected:true,last_calibration_at:Date.now()});
  await fire('scoreV2',event('seven',4,'ended',['S20','S19','S5'],{reason:'snapshot'}));
  a.equal(await p.evaluate(()=>window.commits.length),6);
  await p.locator('#saRearm').waitFor();
  await p.locator('#saRearm').click();
  await fire('scoreV2',event('eight',1));
  for(const status of ['in_game','no_ping'])await fire('board_status',{status,board_connected:false});
  await fire('board_status',{status:'idle',board_connected:true,problems:[],last_calibration_at:Date.now()});
  await fire('board_status',{status:'error',problems:['calibration_failed'],board_connected:true});
  await p.waitForFunction(async()=>{
   const archive=window.DartArenaSeerCore.createPersistentLogArchive(localStorage,'owner',indexedDB);
   const [s]=await archive.list();return s&&(await archive.read(s.id)).events.at(-1).fault==='calibration_error';
  },null,{timeout:5000});
  const history=await p.evaluate(async()=>{
   const archive=window.DartArenaSeerCore.createPersistentLogArchive(localStorage,'owner',indexedDB);
   const rows=await archive.list();return {rows,data:await archive.read(rows[0].id)};
  });
  a.equal(history.rows.length,1);a.equal(history.rows[0].mode,'scorev2-local-rival');
  const {data}=history;
  a.equal(data.format,'dartarena-seer-scorev2-pilot-v1');a.equal(data.partial,undefined);
  a.equal(data.vendorVersion,undefined);
  const events=name=>data.events.filter(e=>e.event===name);
  const diag=events('scoreV2').find(e=>e.turnId==='one'&&e.revision===1).diagnostics;
  a.equal(diag.fields.scoring_version,'0.1.4');
  a.equal(diag.fields.darts[0].captured_at,'1788184931650000000');
  a.equal(diag.fields.time.rpi_to_api_duration,12345);
  a.equal(diag.extraFields.future_value,'string');
  a.ok(diag.receivedAt>0);a.doesNotMatch(JSON.stringify(data),/unlogged/);
  a.equal(events('transport_lost')[0].reason,'transport close');
  a.equal(events('transport_lost')[0].dartsSeen,1);
  a.equal(events('connected').filter(e=>e.reconnect&&e.elapsedMs>=0).length,2);
  a.deepEqual(events('board_fault').map(e=>e.fault),['board_offline','calibration_error']);
  a.equal(events('board_signal_restored').length,1);
  a.equal(events('visit_confirmed').length,6);
  await p.goto('https://dartarena.test/owner-seer-log.html');
  await p.setContent('<div id="logTitle"></div><div id="logInfo"></div><div id="logStatus"></div><button id="logRefresh"></button><div id="logContent"><div id="logRows"></div></div>');
  await p.addScriptTag({content:fs.readFileSync('seer-core.js','utf8')});
  await p.evaluate(()=>{window.DartArenaSeerAccount={load:async()=>({userId:'owner',isOwner:true,db:{auth:{onAuthStateChange(){}}}})}});
  await p.addScriptTag({content:fs.readFileSync('owner-seer-log.js','utf8')});
  await p.getByRole('button',{name:'Tilkobling'}).click({timeout:5000});
  await p.getByText(/Kalibreringsfeil/).waitFor({timeout:5000});
  a.match(await p.locator('#logRows').innerText(),/transport close/);
  const download=p.waitForEvent('download',{timeout:5000});
  await p.getByRole('button',{name:'Last ned'}).click();
  a.match((await download).suggestedFilename(),/scorev2-local-rival/);
  a.deepEqual(errors,[]);
 }finally{await browser.close()}
});
test('Profile motor dropdown supports authorized SEER players and changes local preference without updating auth/match state',async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.LOCAL_CHROMIUM?{executablePath:process.env.LOCAL_CHROMIUM}:{})});
 try{
  for(const owner of [true,false]){
   const p=await browser.newPage();await p.route('https://dartarena.test/**',r=>r.fulfill({contentType:'text/html',body:'<section id="seerAccountSettings" hidden></section>'}));
   await p.goto('https://dartarena.test/player.html?id=player');
   await p.evaluate(owner=>{window.updates=0;window.DartArenaSupabaseClient={rpc:async n=>({data:n==='is_owner'?owner:true}),auth:{getUser:async()=>({data:{user:{id:'player',user_metadata:{seer_board_id:'board'}}}}),updateUser:async()=>{window.updates++;return{data:{user:{id:'player'}}}},onAuthStateChange(){}}}},owner);
   await p.addScriptTag({content:fs.readFileSync('seer-account.js','utf8')});await p.locator('#seerAccountBoard').waitFor();
   {await p.locator('#seerAccountEngine').selectOption('scorev2');await p.getByRole('button',{name:'Lagre motorvalg'}).click();await p.waitForFunction(()=>localStorage.getItem('dartarena-seer-score-engine-v1:player')==='scorev2');a.equal(await p.evaluate(()=>window.updates),0)}
   await p.close();
  }
 }finally{await browser.close()}
});

test('ScoreV2 stays armed after cancelling and saving a 135 correction in local X01 and AI Rival',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const rival of [false,true]){
   const page=await browser.newPage(),errors=[];
   page.setDefaultTimeout(5000);
   page.on('pageerror',e=>errors.push(e.message));
   const path=rival?'ai-rival-501.html':'local-head-to-head.html';
   const html=fs.readFileSync(path,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
   await page.route('https://dartarena.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
   await page.goto('https://dartarena.test/'+path);
   for(const name of ['manual-leg-guard','x01-stats','local-h2h-engine','bot-engine','seer-core','seer-live-501'])await page.addScriptTag({path:name+'.js'});
   await page.evaluate(rival=>{
    const E=window.DartArenaLocalH2HEngine;
    let state=E.setup({name1:'B',name2:'S',format:501,bestOf:3,starter:0});
    state=E.submit(state,135);state.visits[0].seerHits=['T5','T20','T20'];state=E.submit(state,40);
    const mode=rival?'dartarena-seer-ai-rival-mode-v1:501':'dartarena-seer-local-501-mode-v1';
    window.key=rival?'dartarena-ai-rival-501-state-v1':'dartarena-local-h2h-state-v1';
    localStorage.setItem(window.key,JSON.stringify(state));
    if(rival)localStorage.setItem('dartarena-ai-rival-501-bot-session-v1',JSON.stringify({id:state.id,config:{profile:window.DartArenaBotEngine.profiles[0],mode:'standard',average:50,sigma:10}}));
    localStorage.setItem('dartarena-seer-engine-match-v1:owner:'+mode,JSON.stringify({match:state.id,engine:'scorev2'}));
    localStorage.setItem(mode,JSON.stringify({match:state.id,user:'owner',mode:'seer'}));
    const handlers={};
    window.io=()=>({on:(n,f)=>{handlers[n]=f},emit(){},connect(){handlers.connect();handlers.board_status({status:'idle',board_connected:true,problems:[],last_calibration_at:Date.now()})},disconnect(){},removeAllListeners(){}});
    window.fireScore=e=>handlers.scoreV2(e);
    window.DartArenaDialog={confirm:async()=>true,isOpen:()=>false};
    window.DartArenaSeerAccount={loadPlayer:async()=>({isOwner:true,userId:'owner',board:'board',scoreEngine:'scorev2',defaultEnabled:true,db:{auth:{onAuthStateChange(){}}}})};
   },rival);
   await page.addScriptTag({path:rival?'ai-rival-h2h.js':'local-h2h.js'});
   await page.evaluate(()=>window.dispatchEvent(new Event('DOMContentLoaded')));
   a.deepEqual(errors,[]);
   await page.locator('#saRearm').click();
   const chip=page.locator('button.local-throw-chip').filter({hasText:'135'});
   await chip.click();
   await page.waitForTimeout(600); // let the real periodic context check run
   await page.locator('#localCorrectionCancel').click();
   a.equal(await page.locator('#saRearm').isVisible(),false);
   await chip.click();
   await page.locator('#localCorrectionScore').fill('125');
   await page.locator('#localCorrectionForm').evaluate(f=>f.requestSubmit());
   a.equal(await page.locator('#saRearm').isVisible(),false);
   await page.evaluate(e=>window.fireScore(e),event('after-edit',1,'throwing',['S20']));
   await page.locator('button.local-throw-chip').filter({hasText:'125'}).click();
   a.equal(await page.locator('#localCorrectionModal').isVisible(),false);
   const end=event('after-edit',4,'ended',['S20','S20','S20']);
   await page.evaluate(e=>window.fireScore(e),end);
   await page.evaluate(e=>window.fireScore(e),end);
   a.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem(window.key)).visits.filter(v=>v.player===0).map(v=>v.score)),[125,60]);
   a.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser.close()}
});

test('ScoreV2 mounts hidden SEER hosts, preserves empty corrections and rejects stale throws',async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.LOCAL_CHROMIUM?{executablePath:process.env.LOCAL_CHROMIUM}:{})});
 try{
  const p=await browser.newPage();
  await p.route('https://dartarena.test/**',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}));
  await p.goto('https://dartarena.test/match.html');
  await p.addScriptTag({path:'seer-core.js'});
  await p.addScriptTag({path:'seer-live-501.js'});
  const results=await p.evaluate(async ({first,last})=>{
   const rows=[],core=window.DartArenaSeerCore;
   for(const tournament of [false,true]){
    history.replaceState({},'',tournament?'/tournament-match-room.html':'/match.html');
    const modes=['online-cricket','online-half-it-standard','online-half-it-dartcounter','online-61','online-jdc','online-pentathlon'];
    if(!tournament)modes.push('local-special','pentathlon','solo-jdc','solo-61','solo-half-standard','solo-half-dartcounter');
    else modes.push('tournament-rival');
    for(const mode of modes){
     let state={},commits=0,locked=false,connections=0,dialogs=0;
     const handlers={},element=document.createElement('div');element.hidden=true;document.body.append(element);
     const db={auth:{onAuthStateChange(){}}},account={db,isOwner:false,userId:'player',board:'board',scoreEngine:'scorev2',defaultEnabled:true};
     window.DartArenaSeerAccount={loadPlayer:async()=>account};
     window.DartArenaDialog={confirm:async()=>{dialogs++;return false}};
     window.io=()=>({on:(n,f)=>handlers[n]=f,emit(){},connect:()=>{connections++;handlers.connect()},disconnect(){},removeAllListeners(){}});
     const panel=core.mountVisitPanel({element,db,account,logPrefix:'dartarena-seer-'+mode,context:()=>state?{state}:null,
      layout:v=>locked=v,resolveResult:(c,h,t)=>window.DartArenaSeerLive501.removedVisit(501,h,t),
      commit:async(token,hits)=>{if(token!==state||hits.join()!=='S20,S20,S20')return false;commits++;state={};return true}});
     const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
     await settle();
     if(connections!==1)throw Error(mode+' did not connect exactly once');
     if(mode==='local-special'){
       element.querySelector('#saManual').click();panel.sync();await settle();
       if(connections!==1||locked)throw Error('Manual selection overridden');
       state=null;panel.reset();panel.sync();await settle();
       if(connections!==1)throw Error('Connected during setup');
       state={};panel.sync();panel.sync();await settle();
       if(connections!==2)throw Error('New Cricket match did not auto-connect');
     }
     await handlers.board_status({status:'idle',problems:[],board_connected:true,last_calibration_at:Date.now()});
     const start=element.querySelector('#saRearm');
     if(start.hidden)throw Error(mode+' missing start');
     start.click();
     if(dialogs||!start.hidden)throw Error(mode+' requires more than one click');
     if(mode==='local-special'){
       Object.assign(state,{game:'cricket',id:'cricket-1',status:'playing',turn:1,leg:1,visits:[{}]});
       for(const save of [false,true]){
         const previous=state;
         if(!panel.canEditPrevious()||!panel.beginCorrection(previous))throw Error('Cannot edit Cricket');
         state=null;panel.sync();
         state=save?{...previous}:previous;panel.sync();panel.finishCorrection(state);
         if(!start.hidden)throw Error('Cricket correction did not resume');
       }
     }else{state=null;panel.sync();state={};panel.sync();}
     await handlers.scoreV2(first);await handlers.scoreV2(first);
     await handlers.scoreV2(last);state={};panel.sync();
     await handlers.scoreV2({...first,turn_id:last.turn_id,revision:5});
     const ok=!element.hidden&&locked&&commits===1&&!start.hidden&&!panel.hasLog();
     panel.dispose();element.remove();
     if(!ok||locked)rows.push(mode);
    }
   }
   return rows;
  },{first:event('a',3,'ended',['S20','S20','S20']),last:event('b',1)});
  a.deepEqual(results,[]);
 }finally{await browser.close()}
});

test('ScoreV2 recovers S15 for the same interrupted turn without booking a snapshot',async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.LOCAL_CHROMIUM?{executablePath:process.env.LOCAL_CHROMIUM}:{})});
 try{
  const page=await browser.newPage();
  await page.route('https://dartarena.test/**',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}));
  await page.goto('https://dartarena.test/match.html');
  await page.addScriptTag({path:'seer-core.js'});
  await page.addScriptTag({path:'seer-live-501.js'});
  await page.evaluate(async ({empty,one,end})=>{
   const core=window.DartArenaSeerCore;
   for(const scenario of ['first','empty','repeat','newPlayer','newMatch','wrongTurn','unsynced','fresh','manualReconnect','recovered']){
    const element=document.createElement('div');document.body.append(element);
    let state={},player=1,commits=0;
    const handlers={},db={auth:{onAuthStateChange(){}}},account={db,isOwner:false,userId:'u',board:'board',scoreEngine:'scorev2'};
    window.DartArenaSeerAccount={loadPlayer:async()=>account};
    window.io=()=>({active:scenario!=='manualReconnect',recovered:scenario==='recovered',on:(n,f)=>handlers[n]=f,emit(){},connect:()=>handlers.connect(),disconnect(){},removeAllListeners(){}});
    const panel=core.mountVisitPanel({element,db,account,logPrefix:'dartarena-seer-online-x01_501',context:()=>({state,player}),layout(){},
      resolveResult:(c,h,t)=>window.DartArenaSeerLive501.removedVisit(501,h,t),
      commit:async(token,hits)=>{if(token!==state||hits.join()!=='S15,S20,S20')return false;commits++;state={};return true}});
    const status=()=>handlers.board_status({status:'idle',board_connected:true,problems:[],last_calibration_at:Date.now()});
    const start=element.querySelector('#saRearm');
    await panel.connect();await status();
    if(scenario!=='fresh'){
      if(scenario!=='first')await handlers.scoreV2(empty);
      start.click();
      if(scenario==='repeat')await handlers.scoreV2({...one,reason:'dart'});
      handlers.disconnect('transport close');
      if(scenario==='newPlayer')player=2;
      if(scenario==='newMatch')state={};
      if(scenario==='manualReconnect')await panel.connect();else handlers.connect();
    }
    const id=scenario==='wrongTurn'?'other':one.turn_id;
    const packet={...one,turn_id:id,synced:scenario!=='unsynced'};
    await handlers.scoreV2(packet);await handlers.scoreV2(packet);await status();
    const resume=['first','empty','repeat','manualReconnect','recovered'].includes(scenario);
    if(commits||start.hidden!==resume||start.disabled)throw Error(scenario+' start state');
    if(resume&&element.querySelector('#saTileHit0').textContent!=='S15')throw Error(scenario+' missing S15');
    if(!resume)start.click();
    await handlers.scoreV2({...end,turn_id:id});await handlers.scoreV2({...end,turn_id:id});
    if(commits!==Number(resume))throw Error(scenario+' commits '+commits);
    panel.dispose();element.remove();
   }
  },{empty:event('turn',0,'throwing',[],{reason:'snapshot'}),one:event('turn',1,'throwing',['S15'],{reason:'snapshot'}),end:event('turn',2,'ended',['S15','S20','S20'])});
 }finally{await browser.close()}
});
