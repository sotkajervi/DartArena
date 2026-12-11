const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
test('Profile records load only on click, display all three periods and individual ranks on mobile',async()=>{
 const b=await chromium.launch({headless:true});
 try{
 const p=await b.newPage({viewport:{width:390,height:844}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 const html=fs.readFileSync('player.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
 await p.setContent(html);await p.addStyleTag({content:fs.readFileSync('style.css','utf8')});await p.addStyleTag({content:fs.readFileSync('player-details.css','utf8')});await p.addStyleTag({content:fs.readFileSync('button-theme.css','utf8')});
 await p.evaluate(()=>{
   const userId='11111111-1111-4111-8111-111111111111',opponent_id='22222222-2222-4222-8222-222222222222',match_id='33333333-3333-4333-8333-333333333333';
   window.requests=0;window.fixture={userId,db:{rpc:async(name,args)=>{window.requests++;const row={opponent_id,opponent_name:'Nick',match_id,darts:15,checkout:130,played_at:'2026-12-10',leg_no:1,set_no:1,tournament:false,can_open:true};if(name==='get_player_501_match_page')return {data:Array.from({length:Math.min(50,110-args.p_offset)},(_,i)=>({...row,rn:args.p_offset+i+1,average:48.12,points:501,darts:30}))};return {data:{periods:{'10':{average:63.42,matches:10,points:6342,darts:300},'50':{average:61.12,matches:50},all:{average:58.19,matches:110}},recent_matches:Array.from({length:50},(_,i)=>({...row,rn:i+1,average:i===0?72.15:49.21,points:501,darts:21,can_open:i!==1})),fastest:[row,{...row,leg_no:2,darts:18}],highest:[row]}}}}};
   window.DartArenaProfileLink={resolve:async()=>({[opponent_id]:'Preferred Name'}),valid:()=>true};
   document.querySelector('#profileStats').classList.remove('hidden');
 });
 await p.addScriptTag({content:fs.readFileSync('player-501-records.js','utf8')});
 await p.evaluate(()=>DartArenaProfileRecords.mount({...fixture,me:fixture.userId}));
 a.equal(await p.evaluate(()=>requests),0);
 await p.locator('[data-profile-records="average"]').click();await p.locator('.profile-record-average strong').waitFor();
 a.equal(await p.locator('.profile-record-average strong').textContent(),'58.19');
 a.equal(await p.locator('.profile-average-match-list li').count(),50);
 a.match(await p.locator('#profileRecordsBody').textContent(),/Viser kamp 1–50 av 110/);
 await p.getByRole('button',{name:'Siste 10',exact:true}).click();a.equal(await p.locator('.profile-record-average strong').textContent(),'63.42');a.equal(await p.locator('.profile-average-match-list li').count(),10);
 await p.getByRole('button',{name:'Siste 50',exact:true}).click();a.equal(await p.locator('.profile-record-average strong').textContent(),'61.12');
 a.equal(await p.locator('.profile-average-match-list li').count(),50);
 a.match(await p.locator('.profile-average-match-list li').first().textContent(),/72.15.*Preferred Name.*501 poeng.*21 piler/);
 a.equal(await p.locator('.profile-average-match-list li').nth(1).getByRole('button').count(),0);
 a.equal(await p.locator('.profile-average-match-list li').first().getByRole('button',{name:'Se statistikk'}).count(),1);
 a.equal(await p.getByRole('button',{name:'Siste 50',exact:true}).getAttribute('aria-pressed'),'true');
 a.equal(await p.getByRole('button',{name:'Siste 50',exact:true}).evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(0, 234, 244)');
 await p.getByRole('button',{name:'Alle kamper',exact:true}).click();
 await p.getByRole('button',{name:'Eldre kamper',exact:true}).click();
 await p.waitForFunction(()=>document.querySelector('.profile-record-rank')?.textContent==='51');
 a.equal(await p.locator('.profile-average-match-list li').count(),50);
 await p.getByRole('button',{name:'Eldre kamper',exact:true}).click();
 await p.waitForFunction(()=>document.querySelector('.profile-record-rank')?.textContent==='101');
 a.equal(await p.locator('.profile-average-match-list li').count(),10);
 a.equal(await p.getByRole('button',{name:'Eldre kamper',exact:true}).isDisabled(),true);
 await p.getByRole('button',{name:'Nyere kamper',exact:true}).click();
 a.equal(await p.locator('.profile-record-rank').first().textContent(),'51');
 await p.getByRole('button',{name:'Raskeste legs',exact:true}).click();a.equal(await p.locator('.profile-record-row').count(),2);
 a.match(await p.locator('.profile-record-row').first().textContent(),/15 piler.*Preferred Name/);
 await p.getByRole('button',{name:'Høyeste checkouts',exact:true}).click();a.equal(await p.locator('.profile-record-row').count(),1);
 a.equal(await p.locator('.profile-record-value').textContent(),'130');
 await p.getByRole('button',{name:'501-snitt',exact:true}).click();a.equal(await p.locator('.profile-record-average strong').textContent(),'58.19');
 a.equal(await p.evaluate(()=>requests),3);
 a.ok(await p.locator('#profileRecordsDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+2));
 await p.getByRole('button',{name:'Lukk',exact:true}).click();a.equal(await p.locator('#profileRecordsDialog').isVisible(),false);
 a.deepEqual(errors,[]);
 }finally{await b.close()}
});