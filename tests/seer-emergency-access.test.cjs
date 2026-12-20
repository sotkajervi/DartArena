'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),Core=require('../seer-core.js');
function clock(){
 let seq=0;const jobs=new Map();
 return {jobs,setTimer(fn,ms){jobs.set(++seq,{fn,ms});return seq},clearTimer(id){jobs.delete(id)},run(ms){const entry=[...jobs].find(([,v])=>v.ms===ms);a.ok(entry,'missing timer '+ms);jobs.delete(entry[0]);return entry[1].fn()}};
}
test('An active ordinary player is checked periodically and stopped once when access is revoked',async()=>{
 const t=clock();let allow=true,revoked=0,calls=0;
 const cancel=Core.watchPlayerAccess({rpc:async n=>{a.equal(n,'seer_player_access');calls++;return {data:allow}}},{isOwner:false},()=>revoked++,t);
 await t.run(300000);a.equal(calls,1);a.equal(revoked,0);
 allow=false;await t.run(300000);a.equal(calls,2);a.equal(revoked,1);a.equal(t.jobs.size,0);cancel();
});
test('Owner is not disconnected or polled by player access watcher',()=>{
 const t=clock();Core.watchPlayerAccess({rpc(){throw Error('unexpected')}},{isOwner:true},()=>a.fail('Owner revoked'),t);a.equal(t.jobs.size,0);
});
test('Lost server response fails closed once and cannot reopen old socket',async()=>{
 const t=clock();let done,revoked=0;
 Core.watchPlayerAccess({rpc:()=>new Promise(r=>done=r)},{isOwner:false},()=>revoked++,t);
 const pending=t.run(300000);t.run(5000);a.equal(revoked,1);done({data:true});await pending;a.equal(t.jobs.size,0);a.equal(revoked,1);
});
test('Stopped sessions ignore delayed authorization results',async()=>{
 const t=clock();let done;
 const cancel=Core.watchPlayerAccess({rpc:()=>new Promise(r=>done=r)},{isOwner:false},()=>a.fail('stale callback'),t);
 const pending=t.run(300000);cancel();done({data:false});await pending;a.equal(t.jobs.size,0);
});
test('RPC failure stops active player; no retry loop',async()=>{
 const t=clock();let revoked=0;
 Core.watchPlayerAccess({rpc:async()=>{throw Error('offline')}},{isOwner:false},()=>revoked++,t);
 await t.run(300000);a.equal(revoked,1);a.equal(t.jobs.size,0);
});
function realtime(rpc){
 let notify,subscribed,removed=0,channels=0;
 const channel={on(type,filter,fn){a.equal(type,'postgres_changes');a.deepEqual(filter,{event:'UPDATE',schema:'seer_access_private',table:'access_control'});notify=fn;return this},subscribe(fn){subscribed=fn;return this}};
 const db={rpc,channel(name){a.match(name,/^seer-access-mode:/);channels++;return channel},removeChannel(c){a.equal(c,channel);removed++;return Promise.resolve('ok')}};
 return {db,event:()=>notify(),status:v=>subscribed(v),get removed(){return removed},get channels(){return channels}};
}
const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve()};
test('Realtime mode changes wake the server gate immediately; no fast polling',async()=>{
 const t=clock();let allowed=true,calls=0,revoked=0;
 const rt=realtime(async()=>{calls++;return {data:allowed}});
 Core.watchPlayerAccess(rt.db,{isOwner:false},()=>revoked++,t);
 a.equal(rt.channels,1);a.equal(calls,0);a.ok([...t.jobs.values()].some(j=>j.ms===300000));
 rt.status('SUBSCRIBED');await flush();a.equal(calls,1);
 allowed=false;rt.event();await flush();a.equal(calls,2);a.equal(revoked,1);a.equal(rt.removed,1);a.equal(t.jobs.size,0);
 rt.event();rt.status('SUBSCRIBED');await flush();a.equal(calls,2);
});
test('Resubscribing checks for missed changes; channel errors retain reserve timer',async()=>{
 const t=clock();let allowed=true,calls=0,revoked=0;
 const rt=realtime(async()=>{calls++;return {data:allowed}});
 Core.watchPlayerAccess(rt.db,{isOwner:false},()=>revoked++,t);
 rt.status('SUBSCRIBED');await flush();rt.status('CHANNEL_ERROR');a.equal(calls,1);
 await t.run(300000);a.equal(calls,2);
 allowed=false;rt.status('SUBSCRIBED');await flush();a.equal(revoked,1);a.equal(rt.removed,1);
});
test('A mode change during an in-flight check is revalidated without overlapping requests',async()=>{
 const t=clock();let finish,calls=0,revoked=0;
 const rt=realtime(()=>{calls++;return new Promise(r=>finish=r)});
 Core.watchPlayerAccess(rt.db,{isOwner:false},()=>revoked++,t);
 rt.status('SUBSCRIBED');rt.event();rt.event();a.equal(calls,1);
 finish({data:true});await flush();a.equal(calls,2);finish({data:false});await flush();a.equal(revoked,1);
});
test('Cancel removes Realtime subscription and ignores delayed notifications',async()=>{
 const t=clock();let calls=0;
 const rt=realtime(async()=>{calls++;return {data:true}});
 const cancel=Core.watchPlayerAccess(rt.db,{isOwner:false},()=>a.fail('revoked'),t);
 cancel();cancel();rt.event();rt.status('SUBSCRIBED');await flush();a.equal(rt.removed,1);a.equal(calls,0);a.equal(t.jobs.size,0);
});
test('All socket adapters start and cancel the player watcher and preserve manual scoring',()=>{
 const core=fs.readFileSync('seer-core.js','utf8'),live=fs.readFileSync('seer-live-501.js','utf8');
 a.equal((core.match(/cancelAccessWatch=(?:Core\.)?watchPlayerAccess\(/g)||[]).length,3);
 a.match(live,/cancelAccessWatch=Core\.watchPlayerAccess\(/);
 a.equal((core.match(/cancelAccessWatch\(\);cancelAccessWatch=\(\)=>\{\}/g)||[]).length,3);
 a.match(live,/cancelAccessWatch\(\);cancelAccessWatch=\(\)=>\{\}/);
 a.match(core,/layout\(busy\|\|!boardRecovery/);a.match(core,/layout\?\.\(committing\|\|!resumeRequired&&\(connected\|\|connecting\),!resumeRequired&&!!socket\)/);
});
test('Staged control starts in pilot mode, requires Owner and preserves expiring pilot grants',()=>{
 const s=fs.readFileSync('sql/seer_emergency_access_stage.sql','utf8');
 a.match(s,/values\(true,'pilot'\) on conflict\(singleton\) do nothing/);
 a.match(s,/auth\.uid\(\) is null or not coalesce\(public\.is_owner\(\),false\)/);
 a.match(s,/public\.seer_access_mode\(\)='pilot' and exists/);
 a.match(s,/p\.user_id=auth\.uid\(\) and p\.expires_at>now\(\)/);
 a.match(s,/revoke all on table .* from public,anon,authenticated/);
 a.match(s,/grant select on table .* to authenticated/);
 a.match(s,/alter publication supabase_realtime add table seer_access_private\.access_control/);
 const h=fs.readFileSync('admin-center.html','utf8'),j=fs.readFileSync('admin-center.js','utf8');
 for(const mode of ['owner_only','pilot','public'])a.match(h,new RegExp('data-seer-mode="'+mode+'" disabled'));
 a.match(j,/seerOwner=o\.data===true/);a.match(j,/await dialog\.confirm\(/);a.doesNotMatch(j,/w\.confirm\(/);
});

function adminDialogFixture({owner=true,dialogAvailable=true}={}){
 const vm=require('node:vm'),calls=[],dialogs=[],buttons=['owner_only','pilot','public'].map(mode=>({dataset:{seerMode:mode},disabled:true,setAttribute(){}}));
 const panel={hidden:true},status={textContent:''},control={hidden:true,querySelectorAll:()=>buttons},els={daAdminCenterContent:panel,daSeerAccessStatus:status,daSeerAccessControl:control};
 let mode='pilot',notify,answer;
 const db={auth:{getSession:async()=>({data:{session:{user:{id:'owner'}}}}),onAuthStateChange(fn){notify=fn}},rpc:async(name,args)=>{calls.push([name,args]);if(name==='is_owner')return {data:owner};if(name==='is_admin')return {data:true};if(name==='seer_access_mode')return {data:mode};if(name==='set_seer_access_mode'){mode=args.p_mode;return {data:mode}}throw Error(name)}};
 const window={supabase:{},DartArenaSupabaseClient:db,DartArenaI18n:{getLanguage:()=>'en'},addEventListener(){},location:{replace(){}}};
 if(dialogAvailable)window.DartArenaDialog={confirm(message,options){dialogs.push({message,options});return new Promise(resolve=>answer=resolve)}};
 vm.runInNewContext(fs.readFileSync('admin-center.js','utf8'),{window,document:{getElementById:id=>els[id]||null,addEventListener(){}},setTimeout});
 return {buttons,calls,dialogs,status,ready:()=>window.DartArenaAdminCenter.prepare('owner'),answer:v=>answer(v),signOut:()=>notify('SIGNED_OUT'),get mode(){return mode}};
}
test('SEER access changes use DA confirmation, serialize clicks, and leave mode unchanged on cancel',async()=>{
 const f=adminDialogFixture();await f.ready();await flush();
 const publicBtn=f.buttons[2],pending=publicBtn.onclick();await flush();
 a.equal(f.dialogs[0].options.confirmText,'Open beta');a.equal(f.dialogs[0].options.cancelText,'Cancel');a.equal(f.dialogs[0].options.tone,'info');
 a.ok(f.buttons.every(b=>b.disabled));await f.buttons[0].onclick();a.equal(f.dialogs.length,1);
 a.equal(f.calls.filter(c=>c[0]==='set_seer_access_mode').length,0);f.answer(false);await pending;a.equal(f.mode,'pilot');a.equal(publicBtn.disabled,false);
 const accepted=publicBtn.onclick();f.answer(true);await accepted;a.equal(f.mode,'public');
 const stop=f.buttons[0].onclick();a.equal(f.dialogs.at(-1).options.tone,'danger');f.answer(true);await stop;a.equal(f.mode,'owner_only');
 const pilot=f.buttons[1].onclick();a.equal(f.dialogs.at(-1).options.tone,'warning');f.answer(true);await pilot;a.equal(f.mode,'pilot');
});
test('Missing modal, non-owner, and sign-out during confirmation cannot change access',async()=>{
 for(const opts of [{owner:false},{dialogAvailable:false}]){
  const f=adminDialogFixture(opts);await f.ready();await flush();await f.buttons[2].onclick();a.equal(f.mode,'pilot');a.equal(f.dialogs.length,0);
 }
 const f=adminDialogFixture();await f.ready();await flush();const pending=f.buttons[2].onclick();f.signOut();f.answer(true);await pending;
 a.equal(f.mode,'pilot');a.equal(f.calls.filter(c=>c[0]==='set_seer_access_mode').length,0);
});
