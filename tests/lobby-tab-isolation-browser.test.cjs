'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const {chromium}=require('playwright');
const scripts=['open-lobby-tab.js','secure-match-cancel.js'];
test('lobby action never navigates a former lobby tab now hosting a match',async()=>{
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/'){res.end('<h1>Lobby</h1>');return}
  if(scripts.includes(u.pathname.slice(1))){
   res.setHeader('Content-Type','application/javascript');res.end(fs.readFileSync(u.pathname.slice(1)));return;
  }
  const dedicated=u.pathname==='/dedicated';
  res.setHeader('Content-Type','text/html');
  res.end('<button id="'+(dedicated?'openLobbyTabBtn':'closeMatchBtn')+'">Lobby</button><button id="cancelMatchBtn">Cancel</button><script>window.DartArenaDialog={};window.name="dartarena-lobby";window.locationMarker=123;document.querySelector("button").onclick=()=>location.href="/wrong";</script><script src="/'+(dedicated?scripts[0]:scripts[1])+'"></script>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const ctx=await browser.newContext();
  const base='http://127.0.0.1:'+server.address().port;
  for(const route of ['/dedicated','/guarded']){
   const match=await ctx.newPage();
   await match.goto(base+route+'?id=test');
   const original=match.url();
   for(let i=0;i<2;i++){
    const [popup]=await Promise.all([match.waitForEvent('popup'),match.locator('button').first().click()]);
    await popup.waitForURL(base+'/');
    assert.equal(match.url(),original);
    assert.equal(await match.evaluate(()=>window.locationMarker),123);
    assert.equal(await popup.evaluate(()=>window.opener===null),true);
    await popup.close();
   }
   await match.close();
  }
  await ctx.close();
 }finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
