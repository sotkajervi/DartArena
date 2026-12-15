'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),Core=require('../seer-core.js');
function clock(){
 let seq=0;const jobs=new Map();
 return {jobs,setTimer(fn,ms){jobs.set(++seq,{fn,ms});return seq},clearTimer(id){jobs.delete(id)},run(ms){const entry=[...jobs].find(([,v])=>v.ms===ms);a.ok(entry,'missing timer '+ms);jobs.delete(entry[0]);return entry[1].fn()}};
}
test('An active ordinary player is checked periodically and stopped once when access is revoked',async()=>{
 const t=clock();let allow=true,revoked=0,calls=0;
 const cancel=Core.watchPlayerAccess({rpc:async n=>{a.equal(n,'seer_player_access');calls++;return {data:allow}}},{isOwner:false},()=>revoked++,t);
 await t.run(15000);a.equal(calls,1);a.equal(revoked,0);
 allow=false;await t.run(15000);a.equal(calls,2);a.equal(revoked,1);a.equal(t.jobs.size,0);cancel();
});
test('Owner is not disconnected or polled by player access watcher',()=>{
 const t=clock();Core.watchPlayerAccess({rpc(){throw Error('unexpected')}},{isOwner:true},()=>a.fail('Owner revoked'),t);a.equal(t.jobs.size,0);
});
test('Lost server response fails closed once and cannot reopen old socket',async()=>{
 const t=clock();let done,revoked=0;
 Core.watchPlayerAccess({rpc:()=>new Promise(r=>done=r)},{isOwner:false},()=>revoked++,t);
 const pending=t.run(15000);t.run(5000);a.equal(revoked,1);done({data:true});await pending;a.equal(t.jobs.size,0);a.equal(revoked,1);
});
test('Stopped sessions ignore delayed authorization results',async()=>{
 const t=clock();let done;
 const cancel=Core.watchPlayerAccess({rpc:()=>new Promise(r=>done=r)},{isOwner:false},()=>a.fail('stale callback'),t);
 const pending=t.run(15000);cancel();done({data:false});await pending;a.equal(t.jobs.size,0);
});
test('RPC failure stops active player; no retry loop',async()=>{
 const t=clock();let revoked=0;
 Core.watchPlayerAccess({rpc:async()=>{throw Error('offline')}},{isOwner:false},()=>revoked++,t);
 await t.run(15000);a.equal(revoked,1);a.equal(t.jobs.size,0);
});
test('All socket adapters start and cancel the player watcher and preserve manual scoring',()=>{
 const core=fs.readFileSync('seer-core.js','utf8'),live=fs.readFileSync('seer-live-501.js','utf8');
 a.equal((core.match(/cancelAccessWatch=Core\.watchPlayerAccess\(/g)||[]).length,2);
 a.match(live,/cancelAccessWatch=Core\.watchPlayerAccess\(/);
 a.equal((core.match(/cancelAccessWatch\(\);cancelAccessWatch=\(\)=>\{\}/g)||[]).length,2);
 a.match(live,/cancelAccessWatch\(\);cancelAccessWatch=\(\)=>\{\}/);
 a.match(core,/layout\(busy\|\|!boardRecovery/);a.match(core,/layout\?\.\(committing\|\|connected\|\|connecting/);
});
test('Staged control starts in pilot mode, requires Owner and preserves expiring pilot grants',()=>{
 const s=fs.readFileSync('sql/seer_emergency_access_stage.sql','utf8');
 a.match(s,/values\(true,'pilot'\) on conflict\(singleton\) do nothing/);
 a.match(s,/auth\.uid\(\) is null or not coalesce\(public\.is_owner\(\),false\)/);
 a.match(s,/public\.seer_access_mode\(\)='pilot' and exists/);
 a.match(s,/p\.user_id=auth\.uid\(\) and p\.expires_at>now\(\)/);
 a.match(s,/revoke all on table .* from public,anon,authenticated/);
 a.match(s,/grant select on table .* to authenticated/);
 const h=fs.readFileSync('admin-center.html','utf8'),j=fs.readFileSync('admin-center.js','utf8');
 for(const mode of ['owner_only','pilot','public'])a.match(h,new RegExp('data-seer-mode="'+mode+'" disabled'));
 a.match(j,/seerOwner=o\.data===true/);a.match(j,/w\.confirm\(/);
});
