const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
const read=p=>fs.readFileSync(p,'utf8');
test('Tournament participant rows show selected name, single avatar and adjacent owner badge',async()=>{
 const browser=await chromium.launch({headless:true});try{
 const p=await browser.newPage({viewport:{width:390,height:850}});
 await p.context().route('https://test.invalid/**',r=>r.fulfill({contentType:'text/html',body:read('tournament.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'')}));
 await p.goto('https://test.invalid/tournament.html?id=test');
 await p.addStyleTag({content:read('style.css')});
 await p.evaluate(()=>{
  window.ownerId='11111111-1111-4111-8111-111111111111';window.playerId='22222222-2222-4222-8222-222222222222';
  window.supabase={createClient:()=>({from(table){const data=table==='player_details'?[{user_id:ownerId,full_name:'Full Name',display_mode:'full'},{user_id:playerId,full_name:'Hidden Name',display_mode:'nick'}]:table==='player_avatars'?[{user_id:ownerId}]:[];return{select(){return this},in(){return Promise.resolve({data})}}},storage:{from(){return{createSignedUrls:async()=>({data:[{path:ownerId+'/avatar.jpg',signedUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'}]})}}}})};
 });
 await p.addScriptTag({content:read('profile-name-link.js')});await p.addScriptTag({content:read('profile-avatars.js')});
 const source=read('tournament.js').split('boot().catch(error=>{')[0];
 await p.addScriptTag({content:source+`\nwindow.testRender=async()=>{names={[ownerId]:'OldNick',[playerId]:'Other'};await resolveTournamentNames([ownerId,playerId]);$('participantList').innerHTML=renderParticipantRows([{user_id:ownerId,role:'owner',playing:true},{user_id:playerId,role:'participant',playing:true}]);await DartArenaIdentity.paint(db,$('participantList'));const n=document.querySelector('.player-name');const badge=document.createElement('span');badge.className='player-role-badge owner';badge.textContent='OWNER';n.after(badge);return names[ownerId]};`});
 await p.addStyleTag({content:'.player-role-badge{display:inline-flex;margin-left:7px;padding:2px 6px;font-size:9px}'});
 a.equal(await p.evaluate(()=>testRender()),'OldNick');
 a.deepEqual(await p.locator('#participantList .player-name').allTextContents(),['Full Name','Other']);
 a.equal(await p.locator('#participantList .avatar').count(),2);
 const links=p.locator('#participantList a.tournament-participant-link');
 a.equal(await links.count(),2);
 a.deepEqual(await links.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))),['player.html?id=11111111-1111-4111-8111-111111111111','player.html?id=22222222-2222-4222-8222-222222222222']);
 a.equal(await links.first().getAttribute('target'),'_blank');
 a.equal(await links.first().getAttribute('rel'),'noopener noreferrer');
 const original=p.url();
 const [profile]=await Promise.all([p.waitForEvent('popup'),links.nth(1).locator('.avatar').click()]);
 await profile.waitForURL('**/player.html?id=22222222-2222-4222-8222-222222222222');
 a.equal(p.url(),original);
 await profile.close();
 const [keyboardProfile]=await Promise.all([p.waitForEvent('popup'),links.first().press('Enter')]);
 await keyboardProfile.waitForURL('**/player.html?id=11111111-1111-4111-8111-111111111111');
 a.equal(p.url(),original);
 await keyboardProfile.close();
 a.equal(await p.evaluate(()=>{const row=document.querySelector('#participantList .player-row');const b=document.createElement('button');b.className='tournament-remove-player';b.textContent='Fjern';row.append(b);return b.closest('a')===null}),true);
 a.equal(await p.evaluate(()=>{const wrapper=document.createElement('div');wrapper.innerHTML=renderParticipantRows([{user_id:AI_RIVAL_ID,role:'participant',playing:true},{user_id:'invalid',role:'participant',playing:true}]);return wrapper.querySelectorAll('a').length}),0);
 a.equal(await p.locator('#participantList img[data-player-avatar]').count(),1);
 a.equal(await p.locator('#participantList .avatar').nth(1).textContent(),'O');
 const [n,b,s]=await Promise.all(['#participantList .player-name','#participantList .player-role-badge','#participantList .status'].map(x=>p.locator(x).first().boundingBox()));
 a.ok(Math.abs(n.y+n.height/2-b.y-b.height/2)<8);a.ok(s.y>=b.y+b.height-2);
 }finally{await browser.close()}
});
test('Presentation is separate from ranking and shared across tournament surfaces',()=>{
 const main=read('tournament.js'),stats=read('tournament-stats.js'),cup=read('tournament-cup.js'),chat=read('lobby-chat.js');
 a.match(main,/String\(names\[a.id\]\|\|''\)\.localeCompare\(String\(names\[b.id\]\|\|''\)\)/);
 a.match(stats,/a.name.localeCompare\(b.name,'nb'\)/);
 a.match(stats,/esc\(row.displayName\)/);a.match(stats,/esc\(r.displayName\)/);
 a.match(cup,/tournamentDisplayName\(playerId\)/);a.match(cup,/tournamentDisplayName\(final.winner_id\)/);
 a.match(chat,/window\.DartArenaProfileLink\?\.resolve\?\.\(db,data\|\|\[\],\{fresh\}\)/);
 a.doesNotMatch(chat,/tournamentPage&&window\.DartArenaProfileLink/);
 a.ok(read('tournament.html').indexOf('profile-name-link.js')<read('tournament.html').indexOf('tournament.js?'));
});

test('Group match names wrap without clipping; score, AVG and accessible edit action remain visible',async()=>{
 const browser=await chromium.launch({headless:true});try{
 const p=await browser.newPage({viewport:{width:1280,height:900}});
 const html=read('tournament.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
 await p.context().route('https://test.invalid/**',r=>r.fulfill({contentType:'text/html',body:html}));
 await p.goto('https://test.invalid/tournament.html?id=test');
 await p.addStyleTag({content:read('style.css')});
 await p.addStyleTag({content:read('button-theme.css')});
 const game=read('tournament.js'),editor=read('tournament-result-edit.js');
 const matchCode=game.slice(game.indexOf('function matchHtml('),game.indexOf('async function startGroups('));
 const stylesCode=editor.slice(editor.indexOf('  function ensureStyles('),editor.indexOf('  async function namesFor('));
 const buttonCode=editor.slice(editor.indexOf('  function attachButton('),editor.indexOf('  async function decorateFinishedRows('));
 await p.addScriptTag({content:`(()=>{const esc=v=>String(v),AI_RIVAL_ID='ai',me='p1',tournament={status:'groups'},tournamentDisplayName=uid=>({'p1':'Finn Einar Mørkved Langt Navn','p2':'Runar Sawa Ekstra Langt Navn','ai':'AI Rival'}[uid]||uid),tournamentMatchDisplayName=tournamentDisplayName;let edits=0;const correctResult=()=>{edits++};${matchCode}\n${stylesCode}\n${buttonCode}
 window.testGroupFixture=(width,status='finished')=>{document.body.innerHTML='<main style="padding:0;max-width:none;margin:0"><div class="group-rounds" style="width:'+width+'px;max-width:100%;box-sizing:border-box"></div></main>';const root=document.querySelector('.group-rounds');root.innerHTML=matchHtml({id:'match',player1_id:'p1',player2_id:'p2',status,winner_id:'p2',player1_legs:0,player2_legs:3,_player1_avg:39.7,_player2_avg:46.5,_live_player1_legs:1,_live_player2_legs:2});const row=root.querySelector('.match-row');row.querySelector('.match-state').textContent='Se statistikk';ensureStyles();attachButton(row);return row.outerHTML};window.testEdits=()=>edits;})()`});
 const heights=[];
 for(const width of [560,410,288]){
  await p.evaluate(w=>testGroupFixture(w),width);
  const row=p.locator('.group-match-compact');
  heights.push((await row.boundingBox()).height);
  a.equal(await row.locator('.group-match-name').first().getAttribute('title'),'Finn Einar Mørkved Langt Navn');
  a.equal(await row.locator('.match-score').count(),1);
  a.equal(await row.locator('.match-score').textContent(),'0–3');
  a.deepEqual(await row.locator('.group-match-avg').allTextContents(),['39,7 AVG','46,5 AVG']);
  a.deepEqual(await row.locator('.group-match-player strong').allTextContents(),['Finn Einar Mørkved Langt Navn','Runar Sawa Ekstra Langt Navn']);
  a.equal(await row.locator('.group-match-player.winner strong').textContent(),'Runar Sawa Ekstra Langt Navn');
  const layout=await row.evaluate(el=>{const bounds=el.querySelector('.match-players').getBoundingClientRect(),score=el.querySelector('.match-score').getBoundingClientRect(),edit=el.querySelector('.edit-result-btn').getBoundingClientRect();return {overflow:el.scrollWidth>el.clientWidth+1,center:Math.abs((score.left+score.right)/2-(bounds.left+bounds.right)/2),sameRow:Math.abs((edit.top+edit.bottom)/2-(bounds.top+bounds.bottom)/2)<2,winnerBackground:getComputedStyle(el.querySelector('.winner')).backgroundColor,names:[...el.querySelectorAll('.group-match-player strong')].map(n=>({clipped:n.scrollWidth>n.clientWidth+1,whiteSpace:getComputedStyle(n).whiteSpace}))}});
  a.equal(layout.overflow,false);a.ok(layout.center<2);a.equal(layout.sameRow,true);a.equal(layout.winnerBackground,'rgba(0, 0, 0, 0)');
  a.equal(await row.locator('.group-match-center .match-state').count(),1);
  a.deepEqual(layout.names,[{clipped:false,whiteSpace:'normal'},{clipped:false,whiteSpace:'normal'}]);
  const edit=row.getByRole('button',{name:'Rediger resultat'});
  a.equal(await edit.textContent(),'✎');a.ok((await edit.boundingBox()).width<=31);await edit.click();
  a.equal(await row.locator('.match-state').textContent(),'Se statistikk');
 }
 a.equal(await p.evaluate(()=>testEdits()),3);
 a.deepEqual(heights,[64,64,64]);
 await p.evaluate(()=>{testGroupFixture(560);const row=document.querySelector('.group-match-compact');const names=row.querySelectorAll('.group-match-player strong');names[0].textContent='Stian Stabell';names[1].textContent='TheWoolf'});
 const shortHeight=(await p.locator('.group-match-compact').boundingBox()).height;
 a.equal(shortHeight,heights[0],'Short and long names must have identical card heights');
 a.equal(await p.locator('.match-score').evaluate(el=>getComputedStyle(el).fontSize),'17px');
 a.equal(await p.locator('.edit-result-btn').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
 await p.locator('.edit-result-btn').evaluate(el=>el.remove());
 const plainHeight=(await p.locator('.group-match-compact').boundingBox()).height;
 a.equal(plainHeight,shortHeight,'Non-admin match must keep the same height');
 await p.evaluate(()=>testGroupFixture(288,'live'));
 a.equal(await p.locator('.match-score').textContent(),'1–2');
 await p.evaluate(()=>testGroupFixture(288,'pending'));
 a.equal(await p.locator('.match-score').textContent(),'VS');
 }finally{await browser.close()}
});

test('Single-name group fixture resolution preserves nickname-only preferences and the normal display elsewhere',async()=>{
 const link=require('../profile-name-link.js');
 const players=[{id:'a1111111-1111-4111-8111-111111111111',username:'Lord'},{id:'b1111111-1111-4111-8111-111111111111',username:'OnlyNick'},{id:'c1111111-1111-4111-8111-111111111111',username:'Fallback'},{id:'d1111111-1111-4111-8111-111111111111',username:'FullNick'}];
 let reads=0;const db={from(){return {select(){return this},async in(){reads++;return {data:[{user_id:players[0].id,full_name:'Finn Einar Mørch Bakken',display_mode:'both'},{user_id:players[1].id,full_name:'Hidden Name',display_mode:'nick'},{user_id:players[2].id,full_name:'',display_mode:'both'},{user_id:players[3].id,full_name:'Full Name',display_mode:'full'}]}}}}};
 const normal=await link.resolve(db,players),compact=await link.resolve(db,players,{singleName:true});
 a.deepEqual(players.map(p=>normal[p.id]),['Finn Einar Mørch Bakken «Lord»','OnlyNick','Fallback','Full Name']);
 a.deepEqual(players.map(p=>compact[p.id]),['Finn Einar Mørch Bakken','OnlyNick','Fallback','Full Name']);
 a.equal(reads,1);
});

test('Compact lobby shows 24 participants, separate status and right chat on desktop, stacked on mobile',async()=>{
 const browser=await chromium.launch({headless:true});try{
 const p=await browser.newPage({viewport:{width:1600,height:1000}});
 const html=read('tournament.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
 await p.context().route('https://test.invalid/**',r=>r.fulfill({contentType:'text/html',body:html}));
 await p.goto('https://test.invalid/tournament.html?id=test');
 for(const file of ['style.css','button-theme.css','lobby-chat.css'])await p.addStyleTag({content:read(file)});
 await p.evaluate(()=>{
  const list=document.getElementById('participantList');
  for(let i=0;i<24;i++){
   const row=document.createElement('div');row.className='player-row';row.innerHTML='<a href="#test" class="player-main tournament-participant-link"><div class="avatar tournament-participant-avatar">A</div><div class="tournament-participant-identity"><span class="player-name">'+(i%2?'Finn Einar Ekstra Langt Navn «Lord»':'Kort navn')+'</span><span class="player-role-badge">ADMIN</span><div class="status">'+(i===0?'Turneringsleder • Påmeldt':'Deltaker')+'</div></div></a><button class="small-btn tournament-remove-player" aria-label="Fjern spiller">×</button>';list.append(row);
  }
  document.getElementById('ownerActions').classList.remove('hidden');document.getElementById('leaveBtn').classList.remove('hidden');
  document.getElementById('tInfo').textContent='Spillere og turneringsleder kan melde seg på og av frem til påmeldingen stenges.';
  const chat=document.createElement('section');chat.id='dartArenaChat';chat.className='card dart-chat-card';chat.innerHTML='<div class="dart-chat-messages">'+['owner','admin','user'].map((role,i)=>'<div class="dart-chat-message dart-chat-role-'+role+(i===0?' own':'')+'"><div class="dart-chat-meta"><div class="dart-chat-meta-left"><a class="dart-chat-author" href="#profile">Finn Einar Mørch Bakken «Lord»</a>'+(i<2?'<span class="dart-chat-role-badge">'+role.toUpperCase()+'</span>':'')+'</div><div class="dart-chat-meta-right"><time class="dart-chat-time">20:18</time><span class="dart-chat-delete-slot">×</span></div></div><div class="dart-chat-body">Kort melding</div></div>').join('')+'</div>';
  document.querySelector('.tournament-participant-grid').after(chat);
 });
 const measure=()=>p.evaluate(()=>{
  const box=s=>document.querySelector(s).getBoundingClientRect().toJSON(),list=document.getElementById('participantList');
  return {status:box('.tournament-status-bar'),players:box('.tournament-participant-grid'),chat:box('#dartArenaChat'),cols:getComputedStyle(list).gridTemplateColumns.split(' ').length,overflow:document.documentElement.scrollWidth>innerWidth+1,cardOverflow:[...list.children].some(el=>el.scrollWidth>el.clientWidth+1),count:list.children.length};
 });
 for(const [width,cols,desktop] of [[1600,3,true],[1280,2,true],[850,2,false],[390,1,false]]){
  await p.setViewportSize({width,height:1000});
  const m=await measure();a.equal(m.count,24);a.equal(m.cols,cols);a.equal(m.overflow,false);a.equal(m.cardOverflow,false);
  a.ok(m.status.bottom<=m.players.top);if(desktop){a.ok(Math.abs(m.chat.top-m.players.top)<2);a.ok(m.chat.left>=m.players.right)}else a.ok(m.chat.top>=m.players.bottom);
  const chatLayout=await p.evaluate(()=>[...document.querySelectorAll('#dartArenaChat .dart-chat-message')].map(el=>{
   const name=el.querySelector('.dart-chat-author'),left=el.querySelector('.dart-chat-meta-left'),right=el.querySelector('.dart-chat-meta-right'),bounds=el.getBoundingClientRect(),parent=el.parentElement;
   return {clipped:name.scrollWidth>name.clientWidth+1||name.scrollHeight>name.clientHeight+1,whiteSpace:getComputedStyle(name).whiteSpace,overlap:left.getBoundingClientRect().right>right.getBoundingClientRect().left+1,fullWidth:bounds.width>=parent.clientWidth-parseFloat(getComputedStyle(parent).paddingLeft)-parseFloat(getComputedStyle(parent).paddingRight)-2};
  }));
  for(const row of chatLayout){a.equal(row.clipped,false);a.equal(row.whiteSpace,'normal');a.equal(row.overlap,false);a.equal(row.fullWidth,true)}
  if(width===1600)a.ok(m.chat.width>=460,'Desktop chat should have more room');
 }
 const detail=p.locator('.tournament-leader-transfer');a.equal(await detail.getAttribute('open'),null);
 await detail.locator('summary').click();a.notEqual(await detail.getAttribute('open'),null);a.ok(await p.locator('#leaderTransferSelect').isVisible());
 a.equal(await p.locator('#participantList .tournament-remove-player').first().evaluate(el=>el.closest('a')===null),true);
 }finally{await browser.close()}
});
