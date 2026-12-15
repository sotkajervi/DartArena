'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('seer-account.js','utf8');
function fixture({owner=false,beta=false,authenticated=true,fail=false,metadata={}}={}){
 const calls=[],updates=[];
 const db={auth:{getUser:async()=>({data:{user:authenticated?{id:'player',user_metadata:metadata}:null}}),updateUser:async value=>{updates.push(value);return {data:{user:{id:'player'}}}}},rpc:async name=>{
 calls.push(name);if(name==='is_owner')return {data:owner};if(name==='seer_player_access'){if(fail)throw Error('missing RPC');return {data:beta}}throw Error('unexpected RPC');
 }};
 const window={DartArenaSupabaseClient:db};vm.runInNewContext(src,{window,document:{readyState:'loading',addEventListener(){}}});
 return {api:window.DartArenaSeerAccount,calls,updates};
}
test('Owner tools stay private even when SEER Public Beta is enabled',async()=>{
 const {api}=fixture({beta:true,metadata:{seer_board_id:'test-board',seer_media_mode:'digital',is_owner:true}});
 assert.equal(await api.load(),null);
 const account=await api.loadPlayer();assert.equal(account.isOwner,false);assert.equal(account.mediaMode,'digital');
});
test('Player access fails closed without a server entitlement',async()=>{
 for(const opts of [{beta:false},{beta:true,fail:true},{authenticated:false,beta:true}]){
  const {api}=fixture({...opts,metadata:{seer_board_id:'test-board',seer_media_mode:'seer',seer_public_beta_enabled:true}});
  assert.equal(await api.loadPlayer(),null);
 }
});
test('Existing Owner access remains available with beta disabled',async()=>{
 const {api,calls}=fixture({owner:true,metadata:{seer_board_id:'test-board',seer_media_mode:'seer'}});
 assert.equal((await api.load()).isOwner,true);assert.equal((await api.loadPlayer()).board,'test-board');
 assert.ok(calls.every(c=>c==='is_owner'));
});
test('Staged migration remains closed and preserves existing scoring guards',()=>{
 const sql=fs.readFileSync('sql/seer_public_beta_stage.sql','utf8');
 assert.match(sql,/as \$\$ select false \$\$/);
 assert.match(sql,/auth\.uid\(\) is not null/);
 assert.match(sql,/is_anonymous/);
 for(const file of ['seer_half_it_guard.sql','seer_cricket_guard.sql','seer_61_jdc_guard.sql']){
 const old=fs.readFileSync('sql/'+file,'utf8').replace(/^--[^\n]*\n/,'').trim();
 const expected=old.replaceAll("auth.uid() is null or not public.is_owner() then raise exception 'Owner required'","auth.uid() is null or not public.seer_player_access() then raise exception 'SEER access required'");
 assert.ok(sql.includes(expected),file+' must preserve all existing scoring checks and grants');
 }
});

test('Authorized public player can save only their own SEER preference',async()=>{
 const {api,updates}=fixture({beta:true});const account=await api.loadPlayer();
 assert.equal(await api.save(account,'test-board','digital'),'test-board');
 assert.equal(updates[0].data.seer_media_mode,'digital');assert.equal(updates[0].data.seer_board_id,'test-board');
 await assert.rejects(api.save({...account,userId:'other'},'test-board','seer'));
 assert.equal(updates.length,1);
 const closed=fixture({beta:false});await assert.rejects(closed.api.save({userId:'player'},'test-board','seer'));assert.equal(closed.updates.length,0);
});

test('Closed beta, missing RPC, or different user falls back to camera; entitled preferences stay intact',async()=>{
 for(const opts of [{beta:false},{beta:true,fail:true},{authenticated:false,beta:true}]){
  const {api}=fixture({...opts,metadata:{seer_board_id:'test-board',seer_media_mode:'digital'}});
  for(const mode of ['digital','seer'])assert.equal((await api.resolveMode('player',mode)).mode,'manual');
 }
 const {api}=fixture({beta:true,metadata:{seer_board_id:'test-board'}});
 assert.equal((await api.resolveMode('player','digital')).mode,'digital');
 assert.equal((await api.resolveMode('player','seer')).mode,'seer');
 assert.equal((await api.resolveMode('other','digital')).mode,'manual');
 assert.equal((await api.resolveMode('player','manual')).mode,'manual');
 assert.equal((await fixture({beta:true}).api.resolveMode('player','digital')).mode,'manual');
});
test('Own reset is available with beta closed and cannot change the board ID or another user',async()=>{
 const {api,updates}=fixture({metadata:{seer_board_id:'test-board',seer_media_mode:'digital'}});
 await api.resetPreference('player');
 assert.equal(updates.length,1);
 assert.equal(updates[0].data.seer_media_mode,'manual');
 assert.equal(updates[0].data.seer_default_enabled,false);
 assert.equal(Object.hasOwn(updates[0].data,'seer_board_id'),false);
 await assert.rejects(api.resetPreference('other'));
 assert.equal(updates.length,1);
 await assert.rejects(fixture({authenticated:false}).api.resetPreference('player'));
});
test('Both waiting rooms resolve stale SEER modes before camera capture and retain manual override',()=>{
 const room=fs.readFileSync('room.js','utf8'),tournament=fs.readFileSync('tournament-room-preferred-media.js','utf8');
 assert.match(room,/const chosen=\['manual','seer','digital'\].includes\(stored\)\?stored:requested/);
 assert.match(room,/resolveMode\?\.\(profile.id,chosen\)/);
 assert.match(tournament,/resolveMode\?\.\(state\(\)\?\.userId\?\.\(\),chosen\)/);
 for(const js of [room,tournament])assert.doesNotMatch(js,/throw Error\('Digital SEER source not authorized'\)/);
});
