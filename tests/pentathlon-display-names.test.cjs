const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const p=read('pentathlon-room-test.js'),x=read('match.js');
const resolver=require('../profile-name-link.js');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const profiles=[{id:ids[0],username:'Nick A'},{id:ids[1],username:'Nick B'}];
test('Pentathlon resolves current profile preferences without changing saved game state',async()=>{
 const start=p.indexOf('function withDisplayNames('),end=p.indexOf('const player=',start);
 assert.ok(start>=0&&end>start);
 const db={from(table){return{select(){return this},async in(){return table==='profiles'?{data:profiles}:{data:[{user_id:ids[0],full_name:'Full A',display_mode:'full'},{user_id:ids[1],full_name:'Full B',display_mode:'both'}]}}}}};
 const ctx={window:{DartArenaProfileLink:resolver},db};
 vm.runInNewContext(p.slice(start,end)+';globalThis.api={withDisplayNames,resolveDisplayNames}',ctx);
 const labels=await ctx.api.resolveDisplayNames(ids,profiles);
 const state={players:['Old A','Old B'],current:{turn:1},total:[12,24]};
 const before=JSON.stringify(state);
 const view=ctx.api.withDisplayNames(state,labels);
 assert.deepEqual(Array.from(view.players),['Full A','Full B «Nick B»']);
 assert.equal(JSON.stringify(state),before);
 assert.equal(view.current,state.current);
 assert.deepEqual(Array.from(ctx.api.withDisplayNames(state,[null,'New B']).players),['Old A','New B']);
 assert.match(p,/s=withDisplayNames\(game\(\),displayNames\)/);
 assert.match(p,/displayNames=await resolveDisplayNames\(matchPlayerIds,players\|\|\[\]\)/);
 assert.match(p,/withDisplayNames\(archived\.state,await resolveDisplayNames/);
 assert.match(p,/p_state:seed/);
 assert.match(p,/const name=id=>players\?\.find\(p=>p\.id===id\)\?\.username/);
});
test('X01 boot uses the same preference resolver on every entry route',()=>{
 assert.match(x,/DartArenaProfileLink\.resolve\(db,p\|\|\[\],\{fresh:true\}\)/);
 const html=read('match.html');
 assert.ok(html.indexOf('profile-name-link.js')<html.indexOf('match.js?v=20261201-pentanames1'));
 for(const path of ['challenge-same-page-handoff-dev.js','tournament-same-page-handoff-dev.js']){
  const h=read(path);
  assert.ok(h.indexOf("await script('profile-name-link.js")<h.indexOf("await script('match.js?v=20261201-pentanames1"));
 }
 assert.match(read('room.html'),/pentathlon-room-test\.js\?v=20261201-pentanames1/);
});
