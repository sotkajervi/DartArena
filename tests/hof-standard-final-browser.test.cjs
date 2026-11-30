const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
const read=p=>fs.readFileSync(p,'utf8');
test('Real archive Pentathlon renderer shows winner first and the original seven-stage result surface',async()=>{
 const browser=await chromium.launch({headless:true});try{
 const p=await browser.newPage({viewport:{width:1280,height:800}});
 await p.setContent('<body data-hof-archive="true"><main>Archive</main></body>');
 for(const f of ['style.css','shared-results.css','pentathlon-room-test.css'])await p.addStyleTag({content:read(f)});
 for(const f of ['pentathlon-2p-engine.js','pentathlon-room-test.js'])await p.addScriptTag({content:read(f)});
 await p.evaluate(()=>window.DartArenaPentathlonFinalPresentation.show({players:['A','B'],total:[66,116],summaries:window.DartArenaPentathlon.STAGES.map((s,i)=>({kind:s.kind,pent:[i+1,i+2],used:[18,15],winner:1,x01_score:[300,501],x01_tons:[1,2]}))},()=>{window.returned=true}));
 a.match(await p.locator('#ptWinner').textContent(),/B vant/);
 a.equal((await p.locator('#ptFinalScore').textContent()).replace(/\s/g,''),'116–66');
 a.equal(await p.locator('.pt-final-table tbody tr').count(),8);
 a.equal(await p.locator('.pt-final-player-name').first().textContent(),'B');
 a.equal(await p.locator('.pt-final-player.winner').count(),1);
 a.ok(await p.locator('#ptFinishedLobby').isVisible());
 await p.locator('#ptFinishedLobby').click();a.equal(await p.evaluate(()=>window.returned),true);
 }finally{await browser.close()}
});
test('Standard archived shared result surface uses correct winner and return action',async()=>{
 const browser=await chromium.launch({headless:true});try{
 const p=await browser.newPage();await p.setContent('<body data-hof-archive="true"></body>');
 await p.addStyleTag({content:read('shared-results.css')});
 await p.addScriptTag({content:read('shared-results.js')});
 await p.evaluate(()=>window.DartArenaResults.showArchived({id:'archive',status:'finished',game_variant:'half_it',player1_id:'a',player2_id:'b',winner_id:'b'},{a:'A',b:'B'},{score:{a:0,b:1},stats:{a:[],b:[]},label:'Half-It Standard',format:'Fullført onlinekamp'},()=>{window.returned=true}));
 a.equal(await p.locator('.da-result-title').textContent(),'B vant!');
 a.equal(await p.locator('.da-result-scorebox').textContent(),'1–0');
 await p.locator('#daResultLobby').click();a.equal(await p.evaluate(()=>window.returned),true);
 }finally{await browser.close()}
});
