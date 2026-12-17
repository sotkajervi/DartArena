const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {roleOf,sortRows,dayKey,decorate}=require('../lobby-chat-feed.js');
const message=(id,sender,minutes,extra={})=>({
  id:String(id),room_id:'main',sender_id:sender,
  body:'Message '+id,created_at:new Date(Date.UTC(2026,9,26,12,0)+minutes*60000).toISOString(),...extra
});

test('owner cyan, admin orange and ordinary users are derived from trusted role map',()=>{
 const roles=new Map([['owner-id','owner'],['admin-id','admin']]);
 assert.equal(roleOf('owner-id',roles),'owner');
 assert.equal(roleOf('admin-id',roles),'admin');
 assert.equal(roleOf('unknown-id',roles),'user');
 assert.equal(roleOf('other-id',new Map([['other-id','leader']])),'user');
 const rows=[message('1','unknown-id',1,{role:'owner',username:'ADMIN'})];
 assert.equal(decorate(rows,roles)[0].role,'user');
});

test('chronological sorting handles updates arriving out of order',()=>{
 const rows=[message('3','a',6),message('1','b',1),message('2','a',4)];
 assert.deepEqual(sortRows(rows).map(r=>r.id),['1','2','3']);
});

test('one author within three minutes collapses repeated name, while role remains attached',()=>{
 const roles=new Map([['admin','admin']]);
 const messages=[message('1','admin',0),message('2','admin',2),message('3','admin',6),message('4','other',7)];
 const result=decorate(messages,roles);
 assert.deepEqual(result.map(x=>x.grouped),[false,true,false,false]);
 assert.deepEqual(result.map(x=>x.role),['admin','admin','admin','user']);
});

test('dates delimit groups across midnight, regardless of sender',()=>{
 const a=message('1','a',0);
 const b=message('2','a',1);
 const c={...message('3','a',2),created_at:new Date(Date.parse(b.created_at)+24*3600000).toISOString()};
 const [first,second,third]=decorate([a,b,c],new Map());
 assert.equal(first.dateChanged,true);
 assert.equal(second.dateChanged,false);
 assert.equal(third.dateChanged,true);
 assert.equal(third.grouped,false);
 assert.notEqual(dayKey(a.created_at),dayKey(c.created_at));
});

test('thirty messages stay thirty in order, with grouped clusters, not independent bubbles',()=>{
 const roles=new Map([['owner','owner']]);
 const rows=Array.from({length:30},(_,i)=>message(i,i<16?'owner':'member',i));
 const ordered=decorate(rows.reverse(),roles);
 assert.equal(ordered.length,30);
 assert.equal(ordered.filter(x=>!x.grouped).length,2);
 assert.equal(ordered.filter(x=>x.role==='owner').length,16);
 assert.equal(ordered.filter(x=>x.role==='user').length,14);
});

test('chat source uses DOM textContent for body and server-side role RPC',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../lobby-chat.js'),'utf8');
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const tournament=fs.readFileSync(path.join(__dirname,'../tournament.html'),'utf8');
 assert.match(source,/db\.rpc\('get_public_user_roles'\)/);
 assert.match(source,/body\.textContent=row\.body\|\|''/);
 assert.match(source,/const badge=document\.createElement\('span'\)/);
 assert.match(source,/right\.append\(time,deleteSlot\)/);
 assert.match(source,/meta\.append\(left,right\)/);
 assert.match(source,/item\.appendChild\(meta\)/);
 assert.match(source,/function loadOlder\(/);
 assert.ok(html.indexOf('lobby-chat-feed.js?v=')<html.indexOf('lobby-chat.js?v='));
 assert.ok(tournament.indexOf('lobby-chat-feed.js?v=')<tournament.indexOf('lobby-chat.js?v='));
});

test('main lobby visually uses one continuous feed without stacked chat bubbles',()=>{
 const css=fs.readFileSync(path.join(__dirname,'../lobby-social.css'),'utf8');
 assert.match(css,/#lobbyView #daSocialLobby \.dart-chat-message,\n/);
 assert.match(css,/max-width:none!important/);
 assert.match(css,/border-radius:0!important/);
 assert.match(css,/\.dart-chat-message\.dart-chat-role-owner \.dart-chat-author/);
 assert.match(css,/\.dart-chat-message\.dart-chat-role-admin \.dart-chat-author/);
});


test('chat timestamps and moderator actions occupy separate columns on all displays',()=>{
 const chat=fs.readFileSync(path.join(__dirname,'../lobby-chat.js'),'utf8');
 const css=fs.readFileSync(path.join(__dirname,'../lobby-chat.css'),'utf8');
 const social=fs.readFileSync(path.join(__dirname,'../lobby-social.css'),'utf8');
 const admin=fs.readFileSync(path.join(__dirname,'../admin-ui.js'),'utf8');
 assert.match(chat,/const left=document\.createElement\('div'\);left\.className='dart-chat-meta-left'/);
 assert.match(chat,/const right=document\.createElement\('div'\);right\.className='dart-chat-meta-right'/);
 assert.match(chat,/right\.append\(time,deleteSlot\)/);
 // Even grouped messages have a meta row, so they retain their timestamp
 // and admins may delete them individually.
 assert.match(chat,/item\.appendChild\(meta\);/);
 assert.doesNotMatch(chat,/if\(grouped\)\{[\s\S]*?else\{\s*const meta=/);
 assert.match(css,/#dartArenaChat \.dart-chat-message \.dart-chat-meta\{[\s\S]*?display:grid;grid-template-columns:minmax\(0,1fr\) max-content;/);
 assert.match(css,/#dartArenaChat \.dart-chat-meta-right \.dart-chat-time\{[\s\S]*?margin:0!important;/);
 assert.match(css,/#dartArenaChat \.dart-chat-delete-slot\{[\s\S]*?width:22px;/);
 assert.match(social,/#lobbyView #daSocialLobby \.dart-chat-meta\{[\s\S]*?display:grid;/);
 assert.doesNotMatch(social,/#lobbyView #daSocialLobby \.dart-chat-time\{[^}]*margin-left:auto/);
 assert.match(admin,/const slot=item\.querySelector\('\.dart-chat-delete-slot'\)/);
 assert.match(admin,/slot\.appendChild\(button\)/);
 assert.doesNotMatch(admin,/\.dart-chat-delete\{margin-left:auto/);
});

test('both chat pages bust caching for fixed timestamps, moderation and styles',()=>{
 const index=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const tournament=fs.readFileSync(path.join(__dirname,'../tournament.html'),'utf8');
 const chat=fs.readFileSync(path.join(__dirname,'../lobby-chat.js'),'utf8');
 const social=fs.readFileSync(path.join(__dirname,'../lobby-social.js'),'utf8');
 // Later releases can change the cache key without reverting the timestamp fix.
 const recent=(source,pattern)=>{
   const version=source.match(pattern);
   assert.ok(version,'Missing versioned asset: '+pattern);
   assert.ok(Number(version[1])>=20261027,'Stale cache version: '+version[0]);
 };
 for(const html of [index,tournament]){
   recent(html,/lobby-chat\.js\?v=(\d{8})-[\w-]+/);
   recent(html,/admin-ui\.js\?v=(\d{8})-[\w-]+/);
 }
 recent(chat,/lobby-chat\.css\?v=(\d{8})-[\w-]+/);
 recent(social,/lobby-social\.css\?v=(\d{8})-[\w-]+/);
});


test('main and tournament chat use shared display preferences and refresh previously loaded names',async()=>{
 const vm=require('node:vm'),profile=require('../profile-name-link.js');
 const js=fs.readFileSync(path.join(__dirname,'../lobby-chat.js'),'utf8');
 const ids=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003'];
 const people=ids.map((id,i)=>({id,username:'Nick'+i}));
 const details=ids.map((id,i)=>({user_id:id,full_name:'Full Name '+i,display_mode:['full','nick','both'][i]}));
 for(const tournamentPage of [false,true]){
   let reads=0;
   const ctx={tournamentPage,window:{DartArenaProfileLink:profile},console,
     db:{from(table){return {select(){return {async in(_key,batch){reads++;return {data:(table==='profiles'?people:details).filter(p=>batch.includes(p.id||p.user_id))}}}}}}}};
   vm.createContext(ctx);
   vm.runInContext(js.slice(js.indexOf('  const names='),js.indexOf('  const roles='))+
     js.slice(js.indexOf('  async function ensureNames('),js.indexOf('  async function refreshVisibleNames('))+
     'this.getName=id=>names[id];',ctx);
   assert.equal(await ctx.ensureNames(ids,{fresh:true}),true);
   assert.equal(ctx.getName(ids[0]),details[0].display_mode==='full'?'Full Name 0':'Nick0');
   assert.equal(ctx.getName(ids[1]),'Nick1');
   assert.equal(ctx.getName(ids[2]),'Full Name 2 «Nick2»');
   const before=reads;assert.equal(await ctx.ensureNames(ids),false);assert.equal(reads,before);
   details[0].display_mode=details[0].display_mode==='full'?'nick':'full';
   assert.equal(await ctx.ensureNames(ids,{fresh:true}),true);
   assert.equal(ctx.getName(ids[0]),details[0].display_mode==='full'?'Full Name 0':'Nick0');
 }
 assert.match(js,/sender\.setAttribute\('data-no-i18n',''\)/);
 assert.doesNotMatch(js,/tournamentPage&&window\.DartArenaProfileLink/);
});

test('both chat surfaces have clickable oval author names with consistent role colors',()=>{
 const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
 const js=read('lobby-chat.js'),css=read('lobby-chat.css'),social=read('lobby-social.css');
 assert.ok(js.includes("const sender=document.createElement('a')"));
 assert.ok(js.includes("sender.href='player.html?id='+encodeURIComponent(row.sender_id)"));
 assert.ok(js.includes("sender.rel='noopener noreferrer'"));
 assert.ok(js.includes("sender.textContent=names[row.sender_id]"));
 for(const styles of [css,social]){
  for(const [role,color] of [['owner','#00eaf4'],['admin','#ff9f43'],['user','#fff']]){
   assert.ok(styles.includes('.dart-chat-role-'+role+' .dart-chat-author{color:'+color+'!important}'));
  }
 }
 assert.ok(css.includes('padding:2px 10px;border-radius:999px'));
 assert.ok(css.includes('a.dart-chat-author:visited'));
 assert.ok(css.includes('a.dart-chat-author:focus-visible'));
 for(const page of ['index.html','tournament.html'])assert.ok(read(page).includes('lobby-chat.js?v=20261217-chatpills1'));
});
