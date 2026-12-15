'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('app.js','utf8');
const presence=fs.readFileSync('lobby-presence.js','utf8');
const active=fs.readFileSync('active-matches.js','utf8');
function lobby(hidden){
 let reads=0;const listeners={},timers=[];
 const ctx={document:{hidden,addEventListener:(k,fn)=>{listeners[k]=fn}},profile:{id:'p'},lobbyLoading:false,loadLobby:async()=>{reads++},console:{warn(){}},setInterval:(fn,ms)=>timers.push({fn,ms})};
 vm.runInNewContext(app.slice(app.indexOf('function refreshVisibleLobby(){')),ctx);
 return {ctx,timers,reads:()=>reads,show(){ctx.document.hidden=false;listeners.visibilitychange()},hide(){ctx.document.hidden=true;listeners.visibilitychange()}};
}
test('five lobby tabs: four hidden tabs make no scheduled lobby reads',()=>{
 const tabs=Array.from({length:5},(_,i)=>lobby(i!==0));
 for(let i=0;i<120;i++)for(const t of tabs)t.timers[0].fn();
 assert.deepEqual(tabs.map(t=>t.reads()),[120,0,0,0,0]);
 tabs[0].hide();tabs[1].show();assert.equal(tabs[1].reads(),1);
 for(let i=0;i<12;i++)for(const t of tabs)t.timers[0].fn();
 assert.deepEqual(tabs.map(t=>t.reads()),[120,13,0,0,0]);
 assert.ok(tabs.every(t=>t.timers[0].ms===5000));
});
test('visible lobby skips logged-out and in-flight refreshes',()=>{
 const f=lobby(false);f.ctx.lobbyLoading=true;f.timers[0].fn();f.ctx.lobbyLoading=false;f.ctx.profile=null;f.timers[0].fn();assert.equal(f.reads(),0);f.ctx.profile={id:'p'};f.timers[0].fn();assert.equal(f.reads(),1);
});
test('player-list queued read rechecks visibility at execution time',async()=>{
 let job,reads=0;
 const code=presence.match(/function refreshPlayersSoon\(delay=120\)\{[^\n]+/)[0];
 const ctx={document:{hidden:false},refreshTimer:null,lastRefresh:0,ready:()=>true,loadPlayers:async()=>{reads++},clearTimeout(){},setTimeout(fn){job=fn;return 1},console:{warn(){}}};
 vm.runInNewContext(code,ctx);
 ctx.refreshPlayersSoon(0);ctx.document.hidden=true;await job();assert.equal(reads,0);
 ctx.document.hidden=false;ctx.refreshPlayersSoon(0);await job();assert.equal(reads,1);
 assert.match(presence,/playersPollTimer=setInterval\(\(\)=>\{if\(!document.hidden\)refreshPlayersSoon\(0\)\},20000\)/);
 assert.match(presence,/heartbeatTimer=setInterval\(\(\)=>\{heartbeat\(\)/);
});
test('active match list pauses hidden RPCs and resumes on visibility',async()=>{
 let calls=0;const listeners={},intervals=[];const host={innerHTML:'',querySelectorAll(){return[]}};
 const doc={hidden:true,readyState:'complete',getElementById:id=>id==='liveMatchesList'?host:null,addEventListener:(k,fn)=>listeners[k]=fn};
 const db={auth:{getSession:async()=>({data:{session:{user:{id:'p'}}}})},rpc:async name=>{assert.equal(name,'get_lobby_active_matches');calls++;return {data:[]}}};
 vm.runInNewContext(active,{document:doc,window:{supabase:{createClient:()=>db},addEventListener(){}},setInterval:(fn,ms)=>{intervals.push({fn,ms});return 1},clearInterval(){},console:{error(){}}});
 for(let i=0;i<20;i++)await intervals[0].fn();assert.equal(calls,0);
 doc.hidden=false;listeners.visibilitychange();await new Promise(setImmediate);assert.equal(calls,1);
 await intervals[0].fn();assert.equal(calls,2);assert.equal(intervals[0].ms,3000);
 doc.hidden=true;listeners.visibilitychange();await intervals[0].fn();assert.equal(calls,2);
});
test('existing challenge realtime and one-second visible fallback remain',()=>{
 assert.match(app,/if\(row.status==='room'\)enterAcceptedRoom\(row.id\)/);
 assert.match(app,/event:'INSERT',schema:'public',table:'challenges'/);
 const reconcile=fs.readFileSync('challenge-live-reconcile.js','utf8');
 assert.match(reconcile,/if\(busy\|\|document.hidden\)return/);
 assert.match(reconcile,/setInterval\(\(\)=>reconcile\(false\),1000\)/);
 const h=fs.readFileSync('index.html','utf8');
 const appVersion=h.match(/app\.js\?v=(\d{8})-[\w-]+/);assert.ok(appVersion);assert.ok(appVersion[1]>='20261130');
 assert.match(h,/lobby-presence\.js\?v=20261130-visible1/);
});
