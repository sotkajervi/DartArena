'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('app.js','utf8'),admin=fs.readFileSync('admin-center.js','utf8');
const enter=app.slice(app.indexOf('async function enterLobby('),app.indexOf('function showAuth(){'));
test('lobby entry keeps suspension and profile checks without awaiting optional staff work',()=>{
 assert.doesNotMatch(enter,/DartArenaAdminCenter/);
 assert.match(enter,/await checkSuspension\(\)/);
 assert.match(enter,/if\(suspension\?\.active\)return showSuspended\(suspension\)/);
 assert.match(enter,/if\(error\)\{/);
 assert.match(enter,/dartarena:lobby-entered/);
 assert.match(admin,/addEventListener\('dartarena:lobby-entered',refresh\)/);
 assert.match(admin,/db\.rpc\('is_admin'\),db\.rpc\('is_owner'\)/);
 assert.match(admin,/if\(a\.error\|\|o\.error\|\|\(a\.data!==true&&o\.data!==true\)\)\{hide\(\)/);
});
test('pending staff task cannot delay a verified player; suspended and failed players remain blocked',async()=>{
 async function run({suspended=false,profileError=false}={}){
  const events=[],s={user:{id:'player'}},never=new Promise(()=>{});
  const element={dataset:{},textContent:'',innerHTML:''};
  const ctx={session:s,lobbyStarted:false,profile:null,lobbyEnteringUserId:null,lobbyInitToken:0,setSessionView:v=>events.push(v),checkSuspension:async()=>({active:suspended}),showSuspended:()=>events.push('suspended'),showSessionError:()=>events.push('error'),showAuth:()=>events.push('auth'),db:{from:()=>({select:()=>({eq:()=>({single:async()=>({data:{id:'player',username:'Player'},error:profileError?Error('profile'):null})})}),update:()=>({eq:async()=>({})})})},$:()=>element,window:{DartArenaAdminCenter:{prepare:()=>never},dispatchEvent:e=>events.push(e.type)},CustomEvent:class{constructor(type){this.type=type}},setupChallengeRealtime(){},loadLobby:async()=>{},console:{error(){}}};
  vm.createContext(ctx);vm.runInContext(enter,ctx);
  await Promise.race([ctx.enterLobby(s),new Promise((_,reject)=>setTimeout(()=>reject(Error('lobby blocked')),250))]);
  return events;
 }
 assert.ok((await run()).includes('dartarena:lobby-ready'));
 assert.deepEqual(await run({suspended:true}),['loading','suspended']);
 assert.deepEqual(await run({profileError:true}),['loading','error']);
});
