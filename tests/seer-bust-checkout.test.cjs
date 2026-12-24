'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{chromium}=require('playwright'),fs=require('node:fs');
test('ScoreV2 corrects bust to checkout in local X01 and AI Rival',async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.LOCAL_CHROMIUM?{executablePath:process.env.LOCAL_CHROMIUM}:{})});
 try{
  for(const rival of [false,true])for(const method of [1,2,3]){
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
    for(const score of [180,180,137]){
      state=E.submit(state,score);state=E.submit(state,40);
    }
    state=E.submit(state,3);state.visits.at(-1).seerHits=['S2','S1'];
    state=E.submit(state,60);if(!rival)state.visits.at(-1).seerHits=['S20','S20','S20'];
    const mode=rival?'dartarena-seer-ai-rival-mode-v1:501':'dartarena-seer-local-501-mode-v1';
    window.key=rival?'dartarena-ai-rival-501-state-v1':'dartarena-local-h2h-state-v1';
    localStorage.setItem(window.key,JSON.stringify(state));
    if(rival)localStorage.setItem('dartarena-ai-rival-501-bot-session-v1',JSON.stringify({id:state.id,config:{profile:window.DartArenaBotEngine.profiles[0],mode:'standard',average:50,sigma:10}}));
    localStorage.setItem('dartarena-seer-engine-match-v1:owner:'+mode,JSON.stringify({match:state.id,engine:'scorev2'}));
    localStorage.setItem(mode,JSON.stringify({match:state.id,user:'owner',mode:'seer'}));
    const handlers={};
    window.io=()=>({on:(n,f)=>{handlers[n]=f},emit(){},connect(){handlers.connect();handlers.board_status({status:'idle',board_connected:true,problems:[],last_calibration_at:Date.now()})},disconnect(){},removeAllListeners(){}});
    window.fireScore=e=>handlers.scoreV2(e);
    window.DartArenaDialog={confirm:async()=>window.approved===true,isOpen:()=>false};
    window.DartArenaSeerAccount={loadPlayer:async()=>({isOwner:true,userId:'owner',board:'board',scoreEngine:'scorev2',defaultEnabled:true,db:{auth:{onAuthStateChange(){}}}})};
   },rival);
   await page.addScriptTag({path:rival?'ai-rival-h2h.js':'local-h2h.js'});
   await page.evaluate(()=>window.dispatchEvent(new Event('DOMContentLoaded')));
   a.deepEqual(errors,[]);
   await page.locator('#saRearm').click();
   const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(window.key)));
   let save;
   if(method===3){
     await page.locator('button.local-throw-chip').filter({hasText:/BUST/i}).click();
     await page.locator('#localCorrectionScore').fill('4');
     await page.locator('#localCorrectionDarts').selectOption('2');
     save=page.locator('#localCorrectionSubmit');
   }else{
     await page.evaluate(()=>document.getElementById('saDetails').open=true);
     await page.locator('#saPreviousEdit').click();
     if(!rival)await page.locator('#saPreviousEdit + div select').selectOption('0');
     await page.locator('#saPreviousDart'+(method-1)).click();
     await page.locator('#saPreviousPicker [data-hit="'+(method===1?'D2':'D1')+'"]').click();
     save=page.locator('#saPreviousSave');
   }
   await save.click();
   a.equal((await read()).visits.length,8);
   await page.evaluate(()=>window.approved=true);
   await save.click();
   const after=await read();
   a.deepEqual(errors,[]);
   a.equal(after.status,'between');
   a.deepEqual(after.legs,[1,0]);
   a.equal(after.visits.length,7);
   const v=after.visits.at(-1);
   a.equal(v.checkout,true);a.equal(v.bust,false);a.equal(v.darts,method===1?1:2);
   if(method!==3)a.deepEqual(v.seerHits,method===1?['D2']:['S2','D1']);
   await page.close();
  }
 }finally{await browser.close()}
});
