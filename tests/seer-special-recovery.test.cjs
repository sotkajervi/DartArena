'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
function part(s,start,end){const i=s.indexOf(start),j=s.indexOf(end,i+start.length);a.ok(i>=0&&j>i,start);return s.slice(i,j)}
function timers(){let seq=0;const jobs=new Map();return {jobs,setTimeout(fn){jobs.set(++seq,fn);return seq},clearTimeout(id){jobs.delete(id)},run(){const it=jobs.entries().next().value;a.ok(it);jobs.delete(it[0]);return it[1]()}}}
const turns=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
for(const path of ['cricket-keyboard-log.js','cricket-seamless-bundle.js']){
 for(const scenario of ['lost acknowledgement','missing acknowledgement','lost refresh']){
 test(path+' '+scenario+' blocks manual scoring and never replays',async()=>{
  const s=read(path),t=timers(),messages={textContent:''};let writes=0,reads=0,online=false;
  const ctx=vm.createContext({...t,console,window:{DartArenaSeerOnlineGames:{cricketPlan:()=>({visit:[]})}},
    m:{id:'m',status:'playing',game_variant:'cricket',turn_player_id:'a',player1_id:'a',player2_id:'b',updated_at:'r',player1_score:0,player2_score:0},profile:{id:'a'},state:{player1_marks:{},player2_marks:{}},
    submitting:false,editingVisitId:null,selectedDarts:[],isChicago:()=>false,canThrow:()=>true,renderEntry(){},renderLog(){},$:()=>messages,
    refreshGame:async()=>{reads++;if(scenario==='lost refresh'&&reads===1)throw Error('offline');return online},
    db:{rpc:async()=>{writes++;return scenario==='lost acknowledgement'?{error:Error('network')}:{data:scenario==='missing acknowledgement'?null:{points_scored:0}}}},
  });
  vm.runInContext(part(s,'let seerPanel=null','  async function mountSeer()')+'\n'+part(s,'  function canInput()','  function canAdd('),ctx);
  vm.runInContext('seerLocked=true',ctx);
  const result=await vm.runInContext('commitSeer(seerContext().state,["S20","S19","MISS"])',ctx);
  a.equal(result,false);a.equal(writes,1);a.equal(t.jobs.size,1);
  vm.runInContext('seerLocked=false',ctx);
  a.equal(vm.runInContext('canInput()',ctx),false);
  a.equal(vm.runInContext('canThrow()',ctx),false);
  a.equal(vm.runInContext('seerContext()',ctx),null);
  a.equal(await vm.runInContext('commitSeer({},[])',ctx),false);
  t.run();await turns();a.equal(t.jobs.size,1);a.equal(vm.runInContext('canInput()',ctx),false);
  online=true;t.run();await turns();a.equal(vm.runInContext('canInput()',ctx),true);a.equal(t.jobs.size,0);a.equal(writes,1);
  a.match(messages.textContent,/Kontroller siste kast/);
 });
 }
}
test('Cricket log reads distinguish missing history from an authoritative empty log',async()=>{
 const {createVisitLoader}=require('../cricket-mark-history.js');let rows=null;const applied=[];
 const load=createVisitLoader(async()=>rows,r=>applied.push(r));
 a.equal(await load(),false);a.equal(applied.length,0);
 rows=[];a.equal(await load(),true);a.deepEqual(applied,[[]]);
});
test('Pentathlon SEER: a failed RPC and failed refresh lock writes until a successful authoritative read',async()=>{
 const s=read('pentathlon-room-test.js'),t=timers();let writes=0,online=false,responseVersion=0;
 const ctx=vm.createContext({...t,console,uid:'a',challenge:{},challengeId:'c',activeMatchId:'m',cancelled:false,record:{version:1},pending:[],saving:false,stageReadyError:'',
  msg(){},render(){},isCancelled:()=>false,presentCancellation(){},broadcast:async()=>{},$:()=>({value:''}),
  db:{rpc:async()=>{writes++;return {error:Error('network')}},from(){return{select(){return this},eq(){return this},async maybeSingle(){return online?{data:{version:responseVersion,match_status:{status:'playing'}}}:{error:{message:'offline'}}}}}}
 });
 vm.runInContext('let seerUncertain=false,seerRecovering=false,seerRetry=null,seerClosed=false;\n'+part(s,'async function refresh(){','async function broadcast(){')+'\n'+part(s,'async function save(action,next','function turnState('),ctx);
 a.equal(await vm.runInContext('save("turn",{},true)',ctx),false);
 a.equal(vm.runInContext('seerUncertain',ctx),true);a.equal(writes,1);
 for(const action of ['turn','undo','advance','correct'])a.equal(await vm.runInContext('save('+JSON.stringify(action)+',{})',ctx),false);
 online=true;responseVersion=0;t.run();await turns();a.equal(vm.runInContext('seerUncertain',ctx),true);
 responseVersion=2;t.run();await turns();a.equal(vm.runInContext('seerUncertain',ctx),false);a.equal(vm.runInContext('record.version',ctx),2);a.equal(writes,1);a.equal(t.jobs.size,0);
});
test('Both routes are versioned and every recovery gate remains wired to scoring and corrections',()=>{
 const h=read('cricket.html'),r=read('room.html'),handoff=read('cricket-seamless-handoff.js'),p=read('pentathlon-room-test.js');
 for(const s of [h,handoff])a.match(s,/cricket-mark-history\.js\?v=20261215-seerrecover1/);
 a.match(h,/cricket-keyboard-log\.js\?v=20261215-seerrecover1/);a.match(handoff,/cricket-seamless-bundle\.js\?v=20261217-emptyrevision1/);
 a.match(r,/cricket-seamless-handoff\.js\?v=20261217-emptyrevision1/);a.match(r,/pentathlon-room-test\.js\?v=20261217-pentahud1/);
 for(const path of ['cricket-keyboard-log.js','cricket-seamless-bundle.js']){
  const s=read(path);a.match(s,/canInput\(\)\{return !seerLocked&&!seerUncertain/);a.match(s,/if\(seerLocked\|\|seerUncertain\|\|isChicago/);a.match(s,/const logOk=await loadVisits\(\);await baseRefresh\(\);renderLog\(\);return logOk/);
 }
 a.match(p,/const mine=\(\)=>!seerUncertain/);a.match(p,/ptAdvance'\)\.disabled=saving\|\|seerUncertain/);a.match(p,/save\('turn',turnState\(next\),true\)/);
 a.equal((p.match(/if\(seerUncertain\|\|seerLocked\)\{msg\(seerUncertain/g)||[]).length,1); // undo remains blocked while SEER is active
 a.match(p,/if\(seerUncertain\)\{msg\(/);
 a.match(p,/if\(seerLocked&&seerPanel\?\.canEditPrevious\?\.\(\)!==true\)/);
 for(const name of ['ClockDart','ShanghaiDart','HalfDart','Visit']){
   const section=part(p,'async function correctPentathlon'+name+'(index){','\n}');
   a.equal((section.match(/if\(!canCorrectPentathlon\(\)\)return;/g)||[]).length,2,name);
 }
});
