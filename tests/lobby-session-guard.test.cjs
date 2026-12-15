'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
const {createGuard}=require('../lobby-session-guard.js');
const origin='https://example.supabase.co',path='/rest/v1/rpc/get_lobby_active_matches';
const jwt=(exp,sub='player')=>'e30.'+Buffer.from(JSON.stringify({exp,sub,role:'authenticated'})).toString('base64url')+'.test';
function setup({response=()=>new Response('{}'),session=jwt(2000),fail=false}={}){
 let now=1000000,net=0,gets=0,refreshes=0,online=true,enabled=true;const jobs=[],states=[],requests=[];
 const auth={async getSession(){gets++;if(fail)throw Error('offline');return{data:{session:session?{access_token:session}:null}}},async refreshSession(){refreshes++;return{data:{session:{access_token:jwt(3000)}}}}};
 const guard=createGuard({origin,fetch:async(i,o)=>{net++;requests.push([i,o]);return response(i,o)},auth:()=>auth,now:()=>now,online:()=>online,enabled:()=>enabled,schedule:fn=>jobs.push(fn),onState:s=>states.push(s)});
 const request=(token=jwt(999),url=origin+path,method='POST')=>guard.fetch(url,{method,headers:{Authorization:'Bearer '+token}});
 return{guard,request,jobs,states,requests,auth,counts:()=>({net,gets,refreshes}),advance:ms=>now+=ms,setOnline:v=>online=v,setEnabled:v=>enabled=v};
}
test('700 expired requests including broadcast never reach the network; one recovery job',async()=>{
 const s=setup();const replies=await Promise.all(Array.from({length:700},(_,i)=>s.request(jwt(999),origin+(i%2?path:'/realtime/v1/api/broadcast'))));
 a.ok(replies.every(r=>r.status===401));a.equal(s.counts().net,0);a.equal(s.jobs.length,1);
 await s.jobs.shift()();a.deepEqual(s.counts(),{net:0,gets:1,refreshes:0});a.equal(s.states.at(-1),'ready');
 a.equal((await s.request(jwt(2000))).status,200);a.equal(s.counts().net,1);
});
test('auth endpoints, other origins, anonymous requests and ordinary permission errors are untouched',async()=>{
 const s=setup({response:()=>new Response(JSON.stringify({code:'42501',message:'permission denied'}),{status:401})});
 await s.request(jwt(999),origin+'/auth/v1/token');await s.request(jwt(999),'https://other.example/rest/v1/profiles');
 await s.request('sb_publishable_example');await s.request(jwt(2000));await s.request(jwt(2000));
 a.equal(s.counts().net,5);a.equal(s.jobs.length,0);
});
test('server rejected JWT is quarantined, recovery uses SDK and never replays a mutation',async()=>{
 const token=jwt(2000),s=setup({session:token,response:()=>new Response(JSON.stringify({code:'PGRST301',message:'JWT expired'}),{status:401})});
 await s.request(token,origin+'/rest/v1/profiles','PATCH');await s.request(token);a.equal(s.counts().net,1);
 await s.jobs.shift()();a.equal(s.counts().refreshes,1);a.equal(s.counts().net,1);a.equal(s.states.at(-1),'ready');
});
test('network failure backs off and never floods refresh; offline and missing session require safe recovery',async()=>{
 const s=setup({fail:true});s.setOnline(false);await s.request();a.equal(s.jobs.length,0);
 s.setOnline(true);s.guard.recover();await s.jobs.shift()();a.equal(s.states.at(-1),'offline');
 for(let i=0;i<20;i++)await s.request();a.equal(s.jobs.length,0);a.equal(s.counts().gets,1);
 s.advance(30000);await s.request();a.equal(s.jobs.length,1);await s.jobs.shift()();
 s.advance(30000);await s.request();a.equal(s.jobs.length,0);
 const t=setup({session:null});await t.request();await t.jobs.shift()();a.equal(t.states.at(-1),'login');t.advance(120000);await t.request();a.equal(t.jobs.length,0);
});
test('fresh session event supersedes old queued recovery, and logout never resumes old requests',async()=>{
 const s=setup();await s.request();s.guard.authChanged('TOKEN_REFRESHED',{access_token:jwt(3000)});a.equal(s.states.at(-1),'ready');
 await s.jobs.shift()();a.equal(s.states.at(-1),'ready');
 s.guard.authChanged('SIGNED_OUT');a.equal(s.states.at(-1),'signedout');a.equal((await s.request(jwt(999))).status,401);a.equal(s.counts().net,0);
});
test('guard initializes ahead of all shared lobby clients, not live game rooms',()=>{
 for(const page of ['index.html','tournament.html']){const h=fs.readFileSync(page,'utf8');const i=h.indexOf('lobby-session-guard.js?v=20261215-sessionguard3');a.ok(i>h.indexOf('@supabase/supabase-js'));a.ok(i<h.indexOf(page==='index.html'?'admin-center.js?v=':'tournament.js?v='));}
 for(const page of ['match.html','cricket.html','room.html','tournament-match-room.html'])a.doesNotMatch(fs.readFileSync(page,'utf8'),/lobby-session-guard\.js/);
});

test('leaving lobby disables filtering and cancels queued recovery',async()=>{
 const s=setup();await s.request();a.equal(s.jobs.length,1);
 s.setEnabled(false);await s.jobs.shift()();a.equal(s.counts().gets,0);
 a.equal((await s.request()).status,200);a.equal(s.counts().net,1);
});
test('non-expiry JWT validation failures are not quarantined',async()=>{
 const s=setup({response:()=>new Response(JSON.stringify({code:'PGRST301',message:'Invalid JWT signature'}),{status:401})});
 await s.request(jwt(2000));await s.request(jwt(2000));a.equal(s.counts().net,2);a.equal(s.jobs.length,0);
});

test('failed match and waiting-room reads do not masquerade as no active match',async()=>{
 const vm=require('node:vm'),app=fs.readFileSync('app.js','utf8');
 const start=app.indexOf('async function findActiveMatch('),end=app.indexOf('async function loadLobby()',start);
 a.ok(start>=0&&end>start);
 const error=Error('expired session');const query={};for(const method of ['select','or','in','order','eq'])query[method]=()=>query;query.limit=async()=>({data:null,error});
 const ctx={db:{from:()=>query}};vm.runInNewContext(app.slice(start,end),ctx);
 await a.rejects(ctx.findActiveMatch('player'),/expired session/);await a.rejects(ctx.findWaitingRoom('player'),/expired session/);
 a.match(app,/catch\(error\)\{console\.warn\('Could not verify lobby match state',error\);return\}if\(profile\?\.id!==profileId\)return;activeMatch=nextMatch;/);
});
