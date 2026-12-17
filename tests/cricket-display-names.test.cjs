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
 assert.ok(direct.indexOf('profile-name-link.js')<direct.indexOf('cricket.js?v=20261212-source4'));
 assert.ok(room.includes('profile-name-link.js'));
 assert.ok(room.includes('cricket-seamless-handoff.js?v=20261217-emptyrevision1'));
 assert.ok(room.indexOf('profile-name-link.js')<room.indexOf('cricket-seamless-handoff.js?v=20261217-emptyrevision1'));
 assert.match(handoff,/cricket-seamless-bundle\.js\?v=20261217-emptyrevision1/);
});

test('waiting room resolves both players in either orientation and respects nickname-only preference',async()=>{
 const src=fs.readFileSync('room.js','utf8'),start=src.indexOf("const{data:p}=await db.from('profiles').select('id,username').in('id',[profile.id,other])"),end=src.indexOf('setupChannel()',start);
 assert.ok(start>=0&&end>start);
 const h=fs.readFileSync('room.html','utf8');
 const roomScript=h.search(/<script\b[^>]*\bsrc=["'](?:\.\/)?room\.js\?v=[\w-]+["']/i);
 assert.ok(roomScript>=0&&h.indexOf('profile-name-link.js')>=0&&h.indexOf('profile-name-link.js')<roomScript);
 assert.equal((h.match(/profile-name-link\.js/g)||[]).length,1);
 for(const [self,mode] of [[0,'full'],[1,'nick'],[1,'both']]){
  const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,{dataset:{},textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v}});return nodes.get(id)};
  let calls=0;
  const db={from(table){return{select(){return this},async in(key,value){
   assert.deepEqual(Array.from(value).sort(),ids.slice().sort());
   if(table==='profiles')return{data:players};
   assert.equal(table,'player_details');calls++;
   return{data:[{user_id:ids[0],full_name:'Full A',display_mode:'full'},{user_id:ids[1],full_name:'Full B',display_mode:mode}]};
  }}}};
  const expected=['Full A',mode==='nick'?'NickB':mode==='both'?'Full B «NickB»':'Full B'];
  const ctx={window:{DartArenaProfileLink:link},db,$,profile:{id:ids[self]},other:ids[1-self],names:{}};
  await vm.runInNewContext('(async()=>{'+src.slice(start,end)+'})()',ctx);
  assert.equal(calls,1);
  assert.equal($('roomTitle').textContent,expected[self]+' vs '+expected[1-self]);
  assert.equal($('localVideoName').textContent,expected[self]);assert.equal($('remoteVideoName').textContent,expected[1-self]);
  assert.equal($('localVideoName').dataset.userId,ids[self]);
  assert.equal($('remoteVideoName').dataset.userId,ids[1-self]);
  for(const id of ['roomTitle','localVideoName','remoteVideoName'])assert.equal($(id).attrs['data-no-i18n'],'');
 }
});


test('X01 names are resolved for both players in scoreboard, title and cameras',async()=>{
 const src=fs.readFileSync('match.js','utf8'),start=src.indexOf("const{data:p}=await db.from('profiles').select('id,username').in("),end=src.indexOf("$('matchFormat').textContent",start);
 assert.ok(start>=0&&end>start);
 for(const [self,mode] of [[0,'full'],[1,'nick'],[1,'both']]){
  const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{dataset:{},textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v}});return elements.get(id)};
  const db={from(table){return{select(){return this},async in(){return table==='profiles'?{data:players}:{data:[{user_id:ids[0],full_name:'Full A',display_mode:'full'},{user_id:ids[1],full_name:'Full B',display_mode:mode}]}}}}};
  const m={player1_id:ids[0],player2_id:ids[1]},profile={id:ids[self]},other=ids[1-self],ctx={window:{DartArenaProfileLink:link},db,$,m,profile,other,names:{}};
  await vm.runInNewContext('(async()=>{'+src.slice(start,end)+'})()',ctx);
  const expected=['Full A',mode==='nick'?'NickB':mode==='both'?'Full B «NickB»':'Full B'];
  assert.equal($('matchName1').textContent,expected[0]);assert.equal($('matchName2').textContent,expected[1]);
  assert.equal($('matchTitle').textContent,expected.join(' vs '));
  assert.equal($('localVideoName').textContent,expected[self]);assert.equal($('remoteVideoName').textContent,expected[1-self]);
  assert.equal($('matchName1').dataset.userId,ids[0]);assert.equal($('matchName2').dataset.userId,ids[1]);
 }
 assert.match(src,/names\[m\.turn_player_id\]/);
 const matchHtml=fs.readFileSync('match.html','utf8');
 const matchScript=matchHtml.match(/<script\b[^>]*\bsrc=["'](?:\.\/)?(match\.js\?v=[\w-]+)["']/i);
 assert.ok(matchScript,'Versioned X01 script must exist');
 for(const path of ['match.html','room.html','tournament-match-room.html']){
  const html=fs.readFileSync(path,'utf8');
  assert.ok(html.includes('profile-name-link.js'));assert.equal((html.match(/profile-name-link\.js/g)||[]).length,1);
  if(path==='match.html')assert.ok(html.indexOf('profile-name-link.js')<matchScript.index);
 }
 for(const path of ['challenge-same-page-handoff-dev.js','tournament-same-page-handoff-dev.js']){
  const handoff=fs.readFileSync(path,'utf8');
  assert.equal(handoff.match(/\bscript\(['"](match\.js\?v=[\w-]+)['"]/i)?.[1],matchScript[1],path+' must load the same X01 version');
 }
});

 test('Tournament waiting room respects preferred names on both sides, cameras and ready labels',async()=>{
 const src=fs.readFileSync('tournament-match-room.js','utf8'),start=src.indexOf("const {data:profiles}=await db.from('profiles').select('id,username')"),end=src.indexOf('setReadyUi();',start);
 assert.ok(start>=0&&end>start);
 for(const [self,mode] of [[0,'full'],[1,'nick'],[1,'both']]){
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,{dataset:{},textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v}});return nodes.get(id)};
 const db={from(table){return{select(){return this},async in(){return table==='profiles'?{data:players}:{data:[{user_id:ids[0],full_name:'Full A',display_mode:'full'},{user_id:ids[1],full_name:'Full B',display_mode:mode}]}}}}};
 const ctx={window:{DartArenaProfileLink:link},db,$,tm:{player1_id:ids[0],player2_id:ids[1],best_of:5},me:ids[self],other:ids[1-self],names:{}};
 await vm.runInNewContext('(async()=>{'+src.slice(start,end)+'})()',ctx);
 const expected=['Full A',mode==='nick'?'NickB':mode==='both'?'Full B «NickB»':'Full B'];
 assert.equal($('roomTitle').textContent,expected.join(' vs '));
 for(const id of ['localVideoName','localReadyName']){assert.equal($(id).textContent,expected[self]);assert.equal($(id).dataset.userId,ids[self]);}
 for(const id of ['remoteVideoName','remoteReadyName']){assert.equal($(id).textContent,expected[1-self]);assert.equal($(id).dataset.userId,ids[1-self]);}
 }
 const html=fs.readFileSync('tournament-match-room.html','utf8');const nameScript=html.indexOf('profile-name-link.js'),roomScript=html.indexOf('tournament-match-room.js?v=');assert.ok(nameScript>=0&&roomScript>nameScript);
 });

for(const path of ['half-it.js','half-it-standard.js','sixty-one-match.js','jdc-match.js'])test(path+' resolves public name preferences',async()=>{
 const src=fs.readFileSync(path,'utf8'),start=src.indexOf('names=window.DartArenaProfileLink?.resolve'),end=src.indexOf(';',start);assert.ok(start>=0&&end>start);
 for(const mode of ['full','nick','both']){
 const db={from(){return{select(){return this},async in(){return{data:[{user_id:ids[0],full_name:'Full A',display_mode:'full'},{user_id:ids[1],full_name:'Full B',display_mode:mode}]}}}}};
 const ctx={window:{DartArenaProfileLink:link},db,p:players,names:{}};
 await vm.runInNewContext('(async()=>{'+src.slice(start,end+1)+'})()',ctx);
 assert.equal(ctx.names[ids[0]],'Full A');assert.equal(ctx.names[ids[1]],mode==='full'?'Full B':mode==='nick'?'NickB':'Full B «NickB»');
 }
});

test('Tournament viewer uses the same public display preferences before render',async()=>{
 const src=fs.readFileSync('tournament-match-viewer.js','utf8'),html=fs.readFileSync('tournament-match-viewer.html','utf8');
 assert.ok(html.indexOf('profile-name-link.js')>=0&&html.indexOf('profile-name-link.js')<html.indexOf('tournament-match-viewer.js'));
 assert.match(src,/names=window\.DartArenaProfileLink\?\.resolve\?await window\.DartArenaProfileLink\.resolve\(db,profiles\|\|\[\],\{fresh:true\}\)/);
});
