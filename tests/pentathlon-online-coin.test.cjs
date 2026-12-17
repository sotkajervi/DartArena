'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
test('Pentathlon forces visible coin choice and restores other games previous starter',()=>{
 let game='501',delegated=0;const els=new Map();
 const $=id=>{if(!els.has(id))els.set(id,{value:id==='roomStarter'?'opponent':'',disabled:false,classList:{toggle(){},remove(){}}});return els.get(id)};
 const ctx={window:{},selectedGame:()=>game,$,syncGameMode(){},showProposal(p){delegated++;ctx.pendingProposal=p},setMatchMode(){},profile:{id:'a'},names:{},other:'b'};
 vm.runInNewContext(read('room-half-it-multileg.js'),ctx);
 game='pentathlon';ctx.syncGameMode();assert.equal($('roomStarter').value,'random');assert.equal($('roomStarter').disabled,true);
 ctx.syncGameMode();ctx.showProposal({game:'pentathlon',gameVariant:'pentathlon',starter:'random'});assert.equal(delegated,1);assert.equal(ctx.pendingProposal.gameVariant,'pentathlon');
 game='501';ctx.syncGameMode();assert.equal($('roomStarter').value,'opponent');assert.equal($('roomStarter').disabled,false);
});
test('Pentathlon sends null starter to server and both clients use the existing synchronized coin path',async()=>{
 const src=read('room-secure-create.js');
 const a=src.indexOf('    accept.onclick=async()=>{'),b=src.indexOf('    reject.onclick=',a);
 assert.ok(a>=0&&b>a);
 assert.match(src,/const starterChoice=raw==='pentathlon'\?'random':document\.getElementById\('roomStarter'\)\.value/);
 assert.match(src,/starter:raw==='pentathlon'\?'random':data\.starter_id\|\|'random'/);
 const accept={},match={id:'m',game_variant:'pentathlon',player1_id:'a',player2_id:'b',match_starter_id:'b'},calls=[];
 const ctx={accept,pendingProposal:{proposalId:'p',gameVariant:'pentathlon',starter:'random'},db:{rpc:async(name,args)=>{assert.equal(name,'accept_challenge_match_proposal');assert.equal(args.p_proposal_id,'p');return{data:match}}},window:{DartArenaCoinFlipSync:{start:async p=>calls.push(p)},DartArenaRoomMedia:{beginHandoff(){}}},names:{a:'A',b:'B'},document:{getElementById(){return{}}}};
 vm.runInNewContext(src.slice(a,b),ctx);await accept.onclick();
 assert.equal(calls.length,1);assert.equal(calls[0].starterId,'b');assert.equal(calls[0].gameVariant,'pentathlon');
 const sync=read('room-coin-flip-sync.js');let onBroadcast,opened=0,shown=0,release;
 const gate=new Promise(resolve=>release=resolve);
 const channel={on(type,filter,cb){onBroadcast=cb;return this},subscribe(){return this},async send(){return'ok'}};
 const make=()=>{const w={DartArenaCoinFlip:{async play(p){assert.equal(p.winnerId,'b');shown++;await gate}},DartArenaChallengeStart:{open(id,v){assert.equal(id,'m');assert.equal(v,'pentathlon');opened++;return true}},addEventListener(){}};
 const db={channel:()=>channel,from:()=>({select(){return this},in:async()=>({data:[{id:'a',username:'A'},{id:'b',username:'B'}]})})};
 vm.runInNewContext(sync,{window:w,db,location:{search:'?id=room'},URLSearchParams,setTimeout});return w.DartArenaCoinFlipSync;};
 const sender=make(),receiver=make(),receive=onBroadcast;
 const pending=Promise.all([sender.start(calls[0]),receive({payload:calls[0]})]);
 await new Promise(setImmediate);assert.equal(shown,2);assert.equal(opened,0);release();await pending;assert.equal(opened,2);
});

test('manual warmup switch is authoritative for Pentathlon and X01 in either challenge direction',async()=>{
 const src=read('room-secure-create.js');
 const a=src.indexOf('    propose.onclick=async()=>{'),b=src.indexOf('    accept.onclick=',a);
 assert.ok(a>=0&&b>a);
 for(const raw of ['pentathlon','501'])for(const warmup of [false,true])for(const [me,other] of [['a','b'],['b','a']]){
  const propose={},calls=[],messages={};
  const elements={roomWarmup:{checked:warmup},roomLive:{checked:true},roomLegs:{value:'1'},roomStarter:{value:'random'},roomMessage:messages};
  const ctx={propose,selectedGame:()=>raw,resolveVariant:()=>raw==='pentathlon'?'pentathlon':'x01',matchMode:'legs',profile:{id:me},other,challengeId:'c',
   labelFor:()=>raw,document:{getElementById:id=>elements[id]},db:{rpc:async(name,args)=>{
    assert.equal(name,'propose_challenge_match');assert.equal(args.p_is_warmup,warmup);
    if(raw==='pentathlon')assert.equal(args.p_game_config.ranked,false);
    return {data:{id:'p',game_config:args.p_game_config,legs:args.p_legs,best_of_sets:args.p_best_of_sets,match_mode:args.p_match_mode,starter_id:null,is_warmup:warmup,is_live:true}};
   }},send:async(type,payload)=>calls.push({type,payload})};
  vm.runInNewContext(src.slice(a,b),ctx);await propose.onclick();
  assert.equal(calls.length,1);assert.equal(calls[0].payload.isWarmup,warmup);assert.equal(messages.textContent.includes('Oppvarming •'),warmup);
 }
});
test('shared throw log follows scorecards for both player slots without changing ownership',()=>{
 const src=read('throw-log.js');
 const window={};
 vm.runInNewContext(src,{window,document:{},setInterval:()=>0});
 const rows=[],list={get firstElementChild(){return rows[0]},insertBefore(row,first){rows.splice(rows.indexOf(row),1);rows.splice(rows.indexOf(first),0,row)}};
 const mine={parentElement:list},opp={parentElement:list};
 rows.push(mine,opp);
 const box={querySelector:id=>({closest:()=>id==='#myThrowRows'?mine:opp})};
 window.DartArenaThrowLogUI.orderRows(box,false);assert.deepEqual(rows,[opp,mine]);
 window.DartArenaThrowLogUI.orderRows(box,false);assert.deepEqual(rows,[opp,mine]);
 window.DartArenaThrowLogUI.orderRows(box,true);assert.deepEqual(rows,[mine,opp]);
 assert.match(src,/orderRows\(box,match\.player1_id===me\)/);
 assert.match(read('pentathlon-room-test.js'),/orderRows\?\.\(box,player\(\)===0\)/);
 assert.match(read('pentathlon-room-test.js'),/draw\('myThrowRows',own\);draw\('oppThrowRows',other\)/);
});
