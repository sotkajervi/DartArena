const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const link=require('../profile-name-link.js');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const players=[{id:ids[0],username:'NickA'},{id:ids[1],username:'NickB'}];
for(const path of ['cricket.js','cricket-seamless-bundle.js']){
 test(path+' resolves preferred names for both players, header, cameras and board',async()=>{
  const src=fs.readFileSync(path,'utf8'),start=src.indexOf('const{data:p}=await db.from(\'profiles\').select(\'id,username\').in('),end=src.indexOf("$('matchFormat').textContent",start);
  assert.ok(start>=0&&end>start);
  const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{dataset:{},textContent:'',setAttribute(){}});return elements.get(id)};
  const m={player1_id:ids[0],player2_id:ids[1]},profile={id:ids[1]};
  let calls=0;
  const db={from(table){return{select(){return this},async in(key,value){assert.deepEqual(Array.from(value),ids);if(table==='profiles')return{data:players};assert.equal(table,'player_details');calls++;return{data:[{user_id:ids[0],full_name:'Full A',display_mode:'full'},{user_id:ids[1],full_name:'Full B',display_mode:'both'}]}}}}};
  const ctx={window:{DartArenaProfileLink:link},db,$,m,profile,other:ids[0],names:{}};
  await vm.runInNewContext('(async()=>{'+src.slice(start,end)+'})()',ctx);
  assert.equal(calls,1);assert.equal(ctx.names[ids[0]],'Full A');assert.equal(ctx.names[ids[1]],'Full B «NickB»');
  assert.equal($('matchTitle').textContent,'Full A vs Full B «NickB»');assert.equal($('localVideoName').textContent,'Full B «NickB»');assert.equal($('remoteVideoName').textContent,'Full A');
  assert.equal($('localVideoName').dataset.userId,ids[1]);
  assert.match(src,/\$\('cricketName1'\)\.textContent=names\[m.player1_id\]/);
  assert.match(src,/\$\('cricketName2'\)\.textContent=names\[m.player2_id\]/);
 });
}
test('both entry points load resolver ahead of current cricket scripts',()=>{
 const direct=fs.readFileSync('cricket.html','utf8'),room=fs.readFileSync('room.html','utf8'),handoff=fs.readFileSync('cricket-seamless-handoff.js','utf8');
 assert.ok(direct.indexOf('profile-name-link.js')<direct.indexOf('cricket.js?v=20261201-displaynames1'));
 assert.ok(room.indexOf('profile-name-link.js')<room.indexOf('cricket-seamless-handoff.js?v=20261201-displaynames1'));
 assert.match(handoff,/cricket-seamless-bundle\.js\?v=20261201-displaynames1/);
});

for(const path of ['match.js','room.js','tournament-match-room.js','tournament-match-viewer.js']){
 test(path+' resolves profile preferences rather than raw nicks on initial load',async()=>{
  const src=fs.readFileSync(path,'utf8');
  const snippet=src.match(/names=window\.DartArenaProfileLink\?\.resolve\?await window\.DartArenaProfileLink\.resolve\(db,(?:p|profiles)\|\|\[\],\{fresh:true\}\):Object\.fromEntries\([^;]+;/)?.[0];
  assert.ok(snippet,path);
  for(const mode of ['full','both','nick']){
   let calls=0;
   const db={from(table){assert.equal(table,'player_details');return{select(){return this},async in(key,value){calls++;assert.deepEqual(Array.from(value),ids);return{data:[{user_id:ids[0],full_name:'Full A',display_mode:mode},{user_id:ids[1],full_name:'Full B',display_mode:'full'}]}}}}};
   const ctx={window:{DartArenaProfileLink:link},db,p:players,profiles:players,names:{}};
   await vm.runInNewContext('(async()=>{'+snippet+'})()',ctx);
   assert.equal(calls,1);assert.equal(ctx.names[ids[0]],mode==='full'?'Full A':mode==='both'?'Full A «NickA»':'NickA');assert.equal(ctx.names[ids[1]],'Full B');
  }
  const ctx={window:{},p:players,profiles:players,names:{}};
  await vm.runInNewContext('(async()=>{'+snippet+'})()',ctx);assert.equal(ctx.names[ids[0]],'NickA');
 });
}
test('direct and same-page X01 entry points load the resolver and current display-name scripts',()=>{
 for(const [page,script] of [['match.html','match.js'],['room.html','room.js'],['tournament-match-room.html','tournament-match-room.js'],['tournament-match-viewer.html','tournament-match-viewer.js']]){
  const html=fs.readFileSync(page,'utf8'),helper=html.indexOf('profile-name-link.js'),engine=html.indexOf(script+'?v=20261202-displaynames2');assert.ok(helper>=0&&engine>helper,page);
 }
 for(const path of ['challenge-same-page-handoff-dev.js','tournament-same-page-handoff-dev.js'])assert.match(fs.readFileSync(path,'utf8'),/['"]match\.js\?v=20261202-displaynames2['"]/);
});
