'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
test('foreground lobby recovery uses 15s and refreshes on focus; realtime handlers unchanged',()=>{const s=read('app.js');a.match(s,/setInterval\(\(\)=>\{if\(profile&&!document.hidden\)loadLobby\(\)\},15000\)/);a.match(s,/addEventListener\('focus',\(\)=>\{if\(profile&&!document.hidden\)loadLobby\(\)\}\)/);a.match(s,/table:'challenges',filter:/);a.match(s,/lastSuspensionCheck>60000/)});
test('challenge fallback polls once per 8s, skips hidden and overlapping reads, resumes on focus',async()=>{
 const timers=[],events={},docEvents={};let reads=0,loads=0,release;
 const doc={hidden:false,getElementById:()=>null,addEventListener:(k,v)=>docEvents[k]=v};
 const q={select(){return this},or(){return this},in(){return this},order(){reads++;return new Promise(r=>release=r)}};
 const ctx={window:{addEventListener:(k,v)=>events[k]=v},document:doc,MutationObserver:class{observe(){}disconnect(){}},profile:{id:'me'},activeMatch:null,db:{from:()=>q},loadChallenges:async()=>{loads++},setInterval:(fn,ms)=>timers.push({fn,ms}),setTimeout(){},console};
 vm.runInNewContext(read('challenge-live-reconcile.js'),ctx);a.equal(timers[0].ms,8000);
 doc.hidden=true;await timers[0].fn();a.equal(reads,0);
 doc.hidden=false;const pending=timers[0].fn();await timers[0].fn();a.equal(reads,1);release({data:[]});await pending;a.equal(loads,1);
 const focus=events.focus();a.equal(reads,2);release({data:[]});await focus;a.equal(loads,2);
});
test('live list uses ten-second foreground polling and refreshes on focus',()=>{const s=read('active-matches.js');a.match(s,/loading\|\|document.hidden/);a.match(s,/setInterval\(load,10000\)/);a.match(s,/addEventListener\('focus',load\)/)});
test('tournament realtime events share one scheduled refresh and same-user auth does not trigger extra fetch',()=>{const s=read('tournaments.js');a.match(s,/if\(refreshTimer!==null\|\|document.hidden\|\|!startedUser\)return/);a.equal((s.match(/table:'(?:tournaments|tournament_members|tournament_matches)'\},scheduleRefresh/g)||[]).length,3);a.match(s,/if\(startedUser===userId&&profile\)\{return\}/);a.match(s,/\},30000\)/);a.match(s,/clearTimeout\(refreshTimer\);refreshTimer=null/)});
test('cache versions updated',()=>{const h=read('index.html');for(const n of ['challenge-live-reconcile','app-game-router','tournaments'])a.ok(h.includes(n+'.js?v=20261128-poll1'));a.match(h,/src="app\.js\?v=20261128-(?:poll1|login1)"/);a.ok(read('app-game-router.js').includes('active-matches.js?v=20261128-poll1'))});
