'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),Core=require('../seer-core.js'),Lobby=require('../seer-lobby-status.js');
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),m}};
test('bounded numeric telemetry is per user, excludes identifiers, and expires',()=>{
 const storage=store();let now=100000;const a=Core.createLobbyMetrics('a','rival',{storage,now:()=>now,schedule:()=>1,cancel(){}});
 for(let i=0;i<60;i++){now++;a.sample({unit:'ns',total_duration:1e9+i*1e6,rpi_to_api_duration:800e6,api_duration:150e6,throwId:'secret'},2)}
 a.status('slow_event');a.status('very_slow_event');a.status('in_game');a.disconnect();a.close();
 const r=Core.readLobbyMetrics('a',storage,now);assert.equal(r.samples.length,50);assert.equal(r.slow,2);assert.equal(r.disconnects,1);assert.equal(r.samples[0].total,1010);assert.equal(Lobby.summarize(r).max,1059);assert.equal(Lobby.summarize(r).browser,2);assert.equal(Core.readLobbyMetrics('b',storage,now),null);assert.equal(Core.readLobbyMetrics('a',storage,now+8*86400000),null);assert.ok(![...storage.m.values()][0].includes('secret'));
});
test('missing timing is not zero and invalid records do not overwrite latest session',()=>{
 const storage=store(),options={storage,now:()=>100000,schedule:()=>1,cancel(){}};let a=Core.createLobbyMetrics('a','rival',options);a.sample({unit:'ns',rpi_to_api_duration:100e6});a.close();const r=Lobby.summarize(Core.readLobbyMetrics('a',storage,100000));assert.equal(r.total,null);assert.equal(r.browser,null);assert.equal(r.upload,100);a=Core.createLobbyMetrics('a','empty',options);a.sample({unit:'ms',total_duration:100});a.close();assert.equal(Core.readLobbyMetrics('a',storage,100000).mode,'rival');
});
test('lobby diagnostics use existing documented status and ping, never score or send test commands',()=>{
 const fs=require('node:fs'),src=fs.readFileSync('seer-lobby-status.js','utf8');assert.doesNotMatch(src,/\.on\(['"]score['"]|\.emit\(/);assert.match(src,/if\(pingSeen\)/);assert.match(src,/25000/);assert.equal(Lobby.pingInfo({connection_type:'WiFi'}).connectionType,'WiFi');
});

test('lobby response warning does not change confirmed connection state',()=>{
 const base={connected:true,connecting:false,health:{connected:true,ready:true,status:'idle'},lastPingAt:100000,now:101000};
 assert.deepEqual(Lobby.presentation(base),{connection:'ready',response:'normal'});
 for(const [status,response] of [['slow_event','slow'],['very_slow_event','very_slow']]){
   const health={connected:true,ready:false,status,slow:true};
   assert.deepEqual(Lobby.presentation({...base,health}),{connection:'ready',response});
   assert.deepEqual(Lobby.presentation({...base,health:{...health,connected:null}}),{connection:'waiting',response});
   assert.deepEqual(Lobby.presentation({...base,health,now:140000}),{connection:'stale',response:'unknown'});
   assert.deepEqual(Lobby.presentation({...base,health,connected:false}),{connection:'offline',response:'unknown'});
   assert.deepEqual(Lobby.presentation({...base,health,connecting:true}),{connection:'connecting',response:'unknown'});
   assert.deepEqual(Lobby.presentation({...base,health,sleeping:true}),{connection:'sleeping',response:'unknown'});
   assert.deepEqual(Lobby.presentation({...base,health:{...health,connected:false,fault:'board_offline'}}),{connection:'offline',response:'unknown'});
   assert.deepEqual(Lobby.presentation({...base,health,fault:'calibration_error'}),{connection:'error',response:'unknown'});
 }
 assert.deepEqual(Lobby.presentation({...base,health:null}),{connection:'waiting',response:'unknown'});
});
test('collapsed lobby separates response text and color from connection',()=>{
 const fs=require('node:fs'),html=fs.readFileSync('index.html','utf8'),src=fs.readFileSync('seer-lobby-status.js','utf8');
 assert.match(html,/id="seerLobbyState"[^>]*>[^<]*<\/span><span id="seerLobbyResponseSummary"/);
 assert.match(html,/data-state=ready\] #seerLobbyState\{color:#70e3aa/);
 assert.match(html,/data-response=slow\] :is\(#seerLobbyResponseSummary,#seerLobbyResponse\)/);
 assert.doesNotMatch(html,/data-state=(?:slow|very_slow)\] #seerLobbyState/);
 assert.match(html,/seer-lobby-status\.js\?v=20261217-emptyrevision1/);
 assert.match(src,/box\.dataset\.state=connection/);
 assert.match(src,/box\.dataset\.response=response/);
});
