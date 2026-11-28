'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
function fixture({suspended=false,failed=false}={}){
 const src=read('app.js'),start=src.indexOf('async function enterLobby('),end=src.indexOf('\nfunction showAuth()',start);
 a.ok(start>=0&&end>start);const views=[],events=[],calls=[],nodes={welcomeName:{dataset:{}},headerStatus:{}};
 const ctx={session:{user:{id:'u'}},lobbyStarted:false,lobbyEnteringUserId:null,lobbyInitToken:0,profile:null,
 setSessionView:v=>views.push(v),showAuth(){views.push('auth')},showSessionError(){views.push('error')},showSuspended(){views.push('suspended')},
 checkSuspension:async()=>{calls.push('suspension');if(failed)throw Error('unavailable');return {active:suspended}},
 db:{from(table){a.equal(table,'profiles');return{select(){return this},eq(){return this},async single(){calls.push('profile');return{data:{id:'u',username:'User'}}},update(){calls.push('presence');return this}}}},
 $:id=>nodes[id],setupChallengeRealtime(){calls.push('realtime')},loadLobby:async()=>calls.push('loadLobby'),
 CustomEvent:class{constructor(type,opt){this.type=type;this.detail=opt.detail}},
 window:{DartArenaAdminCenter:{prepare(){calls.push('blocked staff');return new Promise(()=>{})}},dispatchEvent:e=>events.push(e.type)},console};
 vm.runInNewContext(src.slice(start,end)+'\n;globalThis.enter=enterLobby;',ctx);
 return {ctx,views,events,calls};
}
test('ordinary login opens despite a staff check that never resolves',async()=>{const f=fixture();await f.ctx.enter();a.deepEqual(f.views,['loading','lobby']);a.deepEqual(f.calls,['suspension','profile','presence','realtime','loadLobby']);a.deepEqual(f.events,['dartarena:lobby-entered','dartarena:lobby-ready'])});
test('suspended or failed account check cannot open lobby',async()=>{for(const [opt,view] of [[{suspended:true},'suspended'],[{failed:true},'error']]){const f=fixture(opt);await f.ctx.enter();a.deepEqual(f.views,['loading',view]);a.deepEqual(f.calls,['suspension']);a.deepEqual(f.events,[])}});
test('staff UI remains hidden until server checks succeed',()=>{const s=read('admin-center.js'),h=read('index.html');a.match(h,/<button id="daAdminCenterBtn"[^>]* hidden/);a.match(s,/Promise\.all\(\[db\.rpc\('is_admin'\),db\.rpc\('is_owner'\)\]\)/);a.match(s,/if\(a\.error\|\|o\.error\|\|\(a\.data!==true&&o\.data!==true\)\)\{hide\(\)/);a.match(s,/w\.addEventListener\('dartarena:lobby-entered',refresh\)/);a.match(h,/src="app\.js\?v=20261128-login1"/)});
