'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('match-spectator-broadcast.js','utf8');
function harness(variant='pentathlon',selected='legacy'){
 const messages=[],timers=[],events={},requests=[];let publication=null;
 const ch={on(type,event,fn){events[event.event]=fn;return this},subscribe(){return this},async send(m){messages.push(m)}};
 const db={channel(name){a.equal(name,'match-spectator-media-live-match');return ch},removeChannel(){}};
 const win={supabase:{createClient(){throw Error('unexpected extra db client')}},DartArenaMatchEngineState:{matchId:()=> 'live-match',profile:()=>({id:'match-player'}),match:()=>({id:'live-match',game_variant:variant}),client:()=>db,stream:()=>({active:true,getVideoTracks:()=>[{id:'cam',readyState:'live'}]})},DartArenaMediaMode:{getMode:async()=>selected},DartArenaMatchMedia:{publicationInfo:()=>publication},DARTARENA_SFU:{secureWorkerUrl:'https://mock.invalid'},DartArenaSecureSFU:class{constructor(...args){requests.push(args)}async publish(){return {sessionId:'extra',tracks:['camera']}}close(){}},addEventListener(k,fn){events[k]=fn}};
 const ctx={window:win,location:{search:'?id=waiting-room'},URLSearchParams,document:{getElementById:()=>null},console:{error(){}},setInterval(fn,ms){timers.push({fn,ms});return timers.length},clearInterval(){},MediaStream:class{}};
 vm.runInNewContext(src,ctx);
 return {messages,requests,timers,events,win,setPublication(p){publication=p},flush:()=>new Promise(setImmediate)};
}
test('Pentathlon waits for existing publication and announces actual match player, not room id',async()=>{
 const h=harness();h.events['spectator-request']();await h.flush();a.equal(h.messages.length,0);a.equal(h.requests.length,0);
 h.setPublication({sessionId:'audio-only',tracks:['microphone-1']});await h.timers.find(t=>t.ms===2500).fn();a.equal(h.messages.length,0);
 h.setPublication({sessionId:'existing-camera',tracks:['camera','microphone-1']});await h.timers.find(t=>t.ms===2500).fn();
 a.equal(h.messages.length,1);a.equal(h.messages[0].payload.from,'match-player');a.equal(h.messages[0].payload.publication.sessionId,'existing-camera');a.equal(h.requests.length,0);
 h.events.pagehide();await h.timers.find(t=>t.ms===2500).fn();a.equal(h.messages.length,1);
});
test('normal authenticated SFU still announces existing publication',async()=>{
 const h=harness('x01','sfu');h.setPublication({sessionId:'existing',tracks:['camera']});h.events['spectator-request']();await h.flush();a.equal(h.messages.length,1);a.equal(h.requests.length,0);
});
test('fallback transport exposes read-only publication descriptor and viewer supports Pentathlon media',()=>{
 const fallback=fs.readFileSync('match-sfu-media.js','utf8'),secure=fs.readFileSync('match-sfu-media-secure.js','utf8');
 const accessor=/publicationInfo:\(\)=>!stopped&&publication\?\{sessionId:publication.sessionId,tracks:\[\.\.\.publication.tracks\]\}:null/;
 a.match(fallback,accessor);a.match(secure,accessor);
 const viewer=fs.readFileSync('spectate-runtime.js','utf8');
 const predicate=viewer.match(/const isX01=m=>[^;]+/)[0];const support=viewer.match(/const supportsVideo=m=>[^;]+/)[0];a.equal(vm.runInNewContext(predicate+';'+support+';supportsVideo({game_variant:"pentathlon"})'),true);
 a.equal(vm.runInNewContext(predicate+';isX01({game_variant:"pentathlon"})'),false);
 a.match(viewer,/subscribe\(\{\.\.\.pub,tracks:\['camera'\]\}/);
});
