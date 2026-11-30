'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
const html=fs.readFileSync('room.html','utf8'),secure=fs.readFileSync('room-secure-create.js','utf8');
const optionUi=secure.slice(secure.indexOf('  function ensureOptionStyles(){'),secure.indexOf('  function renderProposalFlags('));
test('Waiting room fits laptop and desktop, proposal preserves card geometry, mobile can scroll',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 for(const viewport of [{width:1366,height:768},{width:1536,height:864},{width:1920,height:1080},{width:1280,height:720},{width:390,height:844}]){
  const p=await browser.newPage({viewport});
  await p.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,''));
  for(const match of html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"?]+)(?:\?[^"]*)?"/g)){
   const path=match[1];if(fs.existsSync(path))await p.addStyleTag({content:fs.readFileSync(path,'utf8')});
  }
  await p.evaluate(code=>{eval(code+'\nensureOptionUi();')},optionUi);
  const measure=()=>p.evaluate(()=>{
    const rect=id=>{const r=document.querySelector(id).getBoundingClientRect();return{top:r.top,bottom:r.bottom,height:r.height}};
    return{scroll:document.documentElement.scrollHeight-innerHeight,video:rect('#videoGrid'),cards:rect('.room-options'),accept:rect('#acceptProposalBtn'),width:document.documentElement.scrollWidth-innerWidth,header:rect('header')};
  });
  const empty=await measure();
  await p.evaluate(()=>{
   document.querySelector('#proposalTitle').textContent='OPPVARMING • Chicago Style • 301 DI/DO → Cricket → 501 DO';
   document.querySelector('#proposalText').textContent='Tilfeldig. Oppvarmingskampen teller ikke på AVG, form, historikk, Top 10 eller ranking. Godta for å starte.';
   document.querySelector('#proposalActions').classList.remove('hidden');
   document.querySelector('#proposalOptionFlags').classList.remove('is-empty');
  });
  const offer=await measure();
  assert.ok(offer.width<=1,JSON.stringify({viewport,offer}));
  if(viewport.width>=901&&viewport.height>=768){
   assert.ok(empty.scroll<=1&&offer.scroll<=1,JSON.stringify({viewport,empty,offer}));
   assert.ok(offer.accept.bottom<=viewport.height,JSON.stringify({viewport,offer}));
   assert.ok(Math.abs(empty.video.height-offer.video.height)<=2,JSON.stringify({viewport,empty,offer}));
   assert.ok(Math.abs(empty.cards.top-offer.cards.top)<=2,JSON.stringify({viewport,empty,offer}));
  }
  if(viewport.width>=901)assert.ok(offer.video.height>=135,JSON.stringify({viewport,offer}));
  // All controls remain reachable even on short/mobile screens.
  await p.locator('#acceptProposalBtn').scrollIntoViewIfNeeded();
  assert.ok(await p.locator('#acceptProposalBtn').isVisible());
  await p.evaluate(()=>document.body.classList.add('match-page'));
  const display=await p.locator('#matchView').evaluate(e=>getComputedStyle(e).display);
  assert.notEqual(display,'grid','waiting-only grid must not leak into match scene');
  console.log(JSON.stringify({viewport,empty,offer}));
  await p.close();
 }
 }finally{await browser.close()}
});
