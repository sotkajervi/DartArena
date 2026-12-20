'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{chromium}=require('playwright');
test('Manual darts in the actual guarded online controller: checkout, bust, correction, cancel, stale turn and SEER lock',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 for(const width of [1200,390]){
 const page=await browser.newPage({viewport:{width,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<!doctype html><html><head><style>.score-entry{display:grid;grid-template-columns:1fr auto;gap:10px}.hidden{display:none}</style></head><body><div class="score-entry"><input id="matchScoreInput"><button id="matchScoreBtn">Registrer</button></div><p id="matchMessage"></p></body></html>');
 await page.evaluate(()=>{
   window.calls=[];window.prompts=0;let rev=0;let row={id:'m',game:501,game_variant:'x01',status:'playing',turn_player_id:'me',player1_id:'me',player2_id:'opp',player1_score:501,player2_score:501,updated_at:'v0'};
   const apply=x=>{row=x;window.dispatchEvent(new Event('dartarena:score-state'))};
   window.turn=(rest,player='me',game=501,game_config={})=>apply({...row,game,game_config,status:'playing',player1_score:rest,turn_player_id:player,updated_at:'v'+(++rev)});
   window.DartArenaI18n={getLanguage:()=>window.english?'en':'no'};
   window.DartArenaCheckout={possibleDarts:()=>[1,2,3],askDarts:async()=>{window.prompts++;return 1}};
   const db={from:()=>({select(){return this},eq(){return this},abortSignal(){return this},async single(){return {data:row}}}),rpc:(name,p)=>({async abortSignal(){
    calls.push({name,...p});const bust=row.player1_score-p.p_score<0||row.player1_score-p.p_score===1;
    return {data:{match:{...row,player1_score:bust?row.player1_score:row.player1_score-p.p_score,turn_player_id:'opp',updated_at:'v'+(++rev)},bust}};
   }})};
   window.DartArenaMatchEngineState={match:()=>row,matchId:()=>row.id,profile:()=>({id:'me'}),client:()=>db,applyScoreState:apply};
 });
 await page.addScriptTag({path:'manual-darts.js'});await page.addScriptTag({path:'set-engine.js'});
 const trigger=page.locator('.da-manual-darts-trigger'),modal=page.locator('.da-manual-picker dialog'),save=modal.locator('.primary');
 await trigger.waitFor();await trigger.click();a.equal(await modal.locator('[data-hit]').count(),63);a.equal(await save.isDisabled(),true);
 const hit=h=>modal.locator('[data-hit="'+h+'"]').click();
 await hit('T20');await hit('T19');await hit('MISS');
 await modal.locator('[data-slot="1"]').click();await hit('T20');
 a.match(await modal.locator('.da-manual-dart-footer strong').textContent(),/120/);
 await modal.getByRole('button',{name:'Avbryt',exact:true}).click();a.equal(await page.evaluate(()=>calls.length),0);
 await trigger.click();await hit('T20');await hit('T20');await hit('MISS');await save.click();
 await page.waitForFunction(()=>calls.length===1);a.equal(await page.evaluate(()=>calls[0].p_score),120);
 await page.evaluate(()=>turn(40));await trigger.click();await hit('D20');await save.click();await page.waitForFunction(()=>calls.length===2);a.deepEqual(await page.evaluate(()=>[calls[1].p_score,calls[1].p_darts,prompts]),[40,1,0]);
 await page.evaluate(()=>turn(40));await trigger.click();await hit('T20');await save.click();await page.waitForFunction(()=>calls.length===3);a.equal(await page.evaluate(()=>calls[2].p_score),60);
 await page.evaluate(()=>turn(40));await trigger.click();await hit('S20');await hit('S20');await save.click();await page.waitForFunction(()=>calls.length===4);a.deepEqual(await page.evaluate(()=>[calls[3].p_score,calls[3].p_darts]),[0,null]);
 await page.evaluate(()=>turn(301,'me',301,{double_in:true}));await trigger.click();await hit('T20');await hit('D20');await hit('T20');await save.click();await page.waitForFunction(()=>calls.length===5);a.equal(await page.evaluate(()=>calls[4].p_score),100);
 await page.evaluate(()=>turn(501));await trigger.click();await hit('T20');await page.evaluate(()=>turn(501,'opp'));await modal.waitFor({state:'hidden'});a.equal(await trigger.isDisabled(),true);a.equal(await page.evaluate(()=>calls.length),5);
 await page.evaluate(()=>{turn(501);DartArenaX01AutoScore.setLocked(true)});a.equal(await trigger.isDisabled(),true);
 await page.evaluate(()=>DartArenaX01AutoScore.setLocked(false));await trigger.click();await page.evaluate(()=>DartArenaX01AutoScore.setLocked(true));await modal.waitFor({state:'hidden'});a.equal(await page.evaluate(()=>calls.length),5);
 await page.evaluate(()=>{DartArenaX01AutoScore.setLocked(false);window.english=true;document.dispatchEvent(new CustomEvent('dartarena:languagechange'))});
 a.equal(await trigger.textContent(),'Dart by dart');await trigger.click();a.equal(await modal.locator('h2').textContent(),'Enter darts');await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.locator('#matchScoreInput').fill('45');await page.locator('#matchScoreBtn').click();await page.waitForFunction(()=>calls.length===6);a.equal(await page.evaluate(()=>calls[5].p_score),45);
 // Empty Enter is a deliberate zero visit, not an implicit checkout or a duplicate.
 await page.evaluate(()=>turn(501));await page.locator('#matchScoreBtn').click();
 a.equal(await page.evaluate(()=>calls.length),6);
 await page.locator('#matchScoreInput').press('Enter');
 await page.waitForFunction(()=>calls.length===7);a.deepEqual(await page.evaluate(()=>[calls[6].p_score,calls[6].p_darts]),[0,null]);
 a.match(await page.locator('#matchMessage').textContent(),/Bust/);
 await page.evaluate(()=>turn(501));await page.locator('#matchScoreInput').dispatchEvent('keydown',{key:'Enter',repeat:true});
 a.equal(await page.evaluate(()=>calls.length),7);
 await page.evaluate(()=>DartArenaX01AutoScore.setLocked(true));await page.locator('#matchScoreInput').dispatchEvent('keydown',{key:'Enter'});
 a.equal(await page.evaluate(()=>calls.length),7);
 await page.evaluate(()=>DartArenaX01AutoScore.setLocked(false));await trigger.click();
 await page.locator('#matchScoreInput').dispatchEvent('keydown',{key:'Enter'});a.equal(await page.evaluate(()=>calls.length),7);
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();
 // Mobile keypad must use the same empty-Enter path.
 if(width===390){
  await page.evaluate(()=>document.body.classList.add('match-page'));await page.addScriptTag({path:'mobile-x01-keypad.js'});
  await page.locator('.da-mobile-x01-pad [data-action="enter"]').click();await page.waitForFunction(()=>calls.length===8);
  a.equal(await page.evaluate(()=>calls[7].p_score),0);
 }
 a.deepEqual(errors,[]);await page.close();
 }
 }finally{await browser.close()}
});

test('Opening and reopening X01 corrections selects the old score for immediate replacement',async()=>{
 const fs=require('node:fs'),browser=await chromium.launch({headless:true});
 try{
  for(const [pageName,controller,prefix] of [['ai-rival-501','ai-rival-h2h','local'],['local-head-to-head','local-h2h','local'],['pentathlon-2p','pentathlon-2p','penta']]){
   const html=fs.readFileSync(pageName+'.html','utf8'),js=fs.readFileSync(controller+'.js','utf8');
   const form=html.match(new RegExp('<form id="'+prefix+'CorrectionForm"[^]*?</form>'))[0];
   const open=js.slice(js.indexOf('function openCorrection(index)'),js.indexOf(prefix==='penta'?'function saveCorrection(':'function updateCorrectionCheckout('));
   const page=await browser.newPage();
   await page.setContent('<button id="edit">Edit</button><div hidden id="'+prefix+'CorrectionModal">'+form+'</div>');
   await page.addScriptTag({content:`
     const $=id=>document.getElementById(id);
     const visit={player:0,type:'visit',score:40,leg:1};
     const state={status:'playing',stageIndex:0,players:['A','B'],visits:[visit],current:{kind:'x01',entries:[visit]},undo:[{stageIndex:0,status:'playing',current:{entries:[]}}]};
     const E={editableIndices:()=>[0]},cancelBot=()=>{},rivalTurn=()=>false,automated=()=>false,correctionOptions=()=>{},updateCorrectionCheckout=()=>{};
     let correctionIndex,editingIndex,seerLive;
     const ui={correction:$('localCorrectionModal'),correctionTitle:$('localCorrectionTitle'),correctionContext:$('localCorrectionContext'),correctionScore:$('localCorrectionScore'),correctionError:$('localCorrectionError')};
     ${open}
     $('edit').onclick=()=>openCorrection(0);
   `});
   const field=page.locator('#'+prefix+'CorrectionScore');
   for(const score of ['60','0','180','181']){
    await page.locator('#edit').click({timeout:3000});
    a.deepEqual(await field.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd]),[true,0,2]);
    await page.keyboard.type(score);
    a.equal(await field.inputValue(),score);
    a.equal(await field.evaluate(el=>el.checkValidity()),score!=='181');
    await page.locator('#'+prefix+'CorrectionModal').evaluate(el=>el.hidden=true);
   }
   await page.close();
  }
 }finally{await browser.close()}
});
