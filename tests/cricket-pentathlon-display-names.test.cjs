const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),link=require('../profile-name-link.js');
const read=p=>fs.readFileSync(p,'utf8');
test('Both Cricket paths use chosen profile display mode with fresh batched lookup',()=>{
 for(const path of ['cricket.js','cricket-seamless-bundle.js']){const s=read(path);new vm.Script(s);a.match(s,/names=await window\.DartArenaProfileLink\.resolve\(db,p\|\|\[\],\{fresh:true\}\)/);}
 a.ok(read('cricket.html').indexOf('profile-name-link.js')<read('cricket.html').indexOf('cricket.js?v='));
 a.ok(read('room.html').indexOf('profile-name-link.js')<read('room.html').indexOf('pentathlon-room-test.js'));
 a.match(read('shared-results.js'),/game_variant==='cricket'&&window\.DartArenaProfileLink\?\.resolve/);
});
test('Pentathlon renders resolved names without altering saved state or engine seed',()=>{
 const src=read('pentathlon-room-test.js');new vm.Script(src);a.match(src,/s=presentation\(game\(\)\)/);a.match(src,/s=presentation\(archived\.state\)/);
 const fn=src.match(/function presentation\(s\)\{[^\n]+\}/)[0];
 const ctx={displayNames:{a:'Full name',b:'Nick'},matchPlayerIds:['a','b']};
 vm.runInNewContext(fn+';this.presentation=presentation',ctx);
 const state={players:['Nick A','Nick B'],total:[1,2],current:{kind:'half'}};
 const out=ctx.presentation(state);a.deepEqual([...out.players],['Full name','Nick']);a.deepEqual(state.players,['Nick A','Nick B']);a.equal(out.current,state.current);
 a.match(src,/const name=id=>players\?\.find\(p=>p\.id===id\)\?\.username/);
});
test('All three profile preferences and fallback work through shared resolver',async()=>{
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
 let count=0;const db={from(){return{select(){return this},async in(){count++;return {data:ids.slice(0,3).map((user_id,i)=>({user_id,full_name:'Name '+i,display_mode:['full','nick','both'][i]}))}}}}};
 const got=await link.resolve(db,ids.map((id,i)=>({id,username:'Nick '+i})),{fresh:true});a.deepEqual(Object.values(got),['Name 0','Nick 1','Name 2 «Nick 2»','Nick 3']);a.equal(count,1);
});
