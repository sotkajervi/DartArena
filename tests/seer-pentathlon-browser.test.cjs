const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
test('SEER Pentathlon ordinary owner 1vs1, automatic removal, same picker and manual fallback',async()=>{
 const b=await chromium.launch({headless:true});
 try{
  async function open(allowed,optIn){
   const p=await b.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase'))return r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"owner",user_metadata:{seer_board_id:"test-board",seer_default_enabled:true}}}}),onAuthStateChange:cb=>window.mockAuth=cb},rpc:async()=>({data:'+allowed+'})})}'});
    if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('socket.io'))return r.fulfill({contentType:'application/javascript',body:'window.io=()=>{const h={};window.mockScore=(name,payload)=>h[name]?.(payload);return {on:(n,f)=>h[n]=f,emit:()=>{},connect:()=>h.connect(),disconnect:()=>{},removeAllListeners:()=>{}}}'});
    if(u.hostname!=='dartarena.test')return r.abort();
    const path=u.pathname.slice(1);
    if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.includes('..')||!fs.existsSync(path)||!fs.statSync(path).isFile())return r.fulfill({status:404,body:''});
    if(path==='issue-center.js')return r.fulfill({contentType:'application/javascript',body:''});
    const type=path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'application/octet-stream';
    return r.fulfill({contentType:type,body:path.endsWith('.html')?fs.readFileSync(path,'utf8').replace(/ integrity="[^"]+" crossorigin="anonymous"/g,''):fs.readFileSync(path)});
   });
   await p.goto('http://dartarena.test/pentathlon-2p.html'+(optIn?'?seer=1':''));
   await p.locator('#pentaStarter').selectOption('0');await p.locator('#pentaStart').click();await p.locator('#pentaGame').waitFor();
   return {p,errors};
  }
  for(const optIn of [false,true]){const {p,errors}=await open(false,optIn);await p.waitForTimeout(150);a.equal(await p.locator('#pentaSeerMount').isVisible(),false);a.equal(await p.locator('script[src*="seer-pentathlon.js"]').count(),0);a.deepEqual(errors,[]);await p.close()}
  const {p,errors}=await open(true,false);await p.locator('#pentaSeerMount #saDetails').waitFor();
  a.equal(await p.locator('#pentaX01Controls #pentaSeerMount').count(),1);
  a.equal(await p.locator('#saDetails').getAttribute('open'),null);
  await p.waitForFunction(()=>typeof window.mockScore==='function'&&document.querySelector('#saManual')&&!document.querySelector('#saManual').hidden);
  await p.evaluate(()=>{
    let seq=0;const send=(id,darts)=>window.mockScore('score',[{id:id+'-'+(++seq)},{calibration_id:'c',has_calibration_error:false},...darts]);
    const empty=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));
    window.sendEmpty=(count=2)=>{for(let i=0;i<count;i++)send('e',empty)};
    window.sendDarts=()=>{const all=[];for(let n=1;n<=3;n++){for(let Cam=0;Cam<4;Cam++)all.push({Cam,darts:n,dx:100*n+Cam*10,dy:100*n,score:60,base_score:20,multiplier:3});send('d'+n,all.slice())}};
  });
  // Hardware may emit no empty frame on connection; use the same X01 Start button.
  await p.locator('#saRearm').waitFor({timeout:6000});a.equal(await p.locator('#saRearm').textContent(),'Start!');
  await p.locator('#saRearm').click();
  await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
  a.equal(await p.locator('#pentaX01Form').isVisible(),false);
  await p.evaluate(()=>window.sendDarts());
  await p.waitForFunction(()=>!document.querySelector('#saEnd').disabled);
  a.equal(await p.locator('#pentaH2HScore0').textContent(),'501');
  await p.locator('#saTile2').click();await p.locator('#saPicker [data-hit="S20"]').click();
  a.equal(await p.locator('#saTileHit2').textContent(),'S20');
  a.equal(await p.locator('#pentaH2HScore0').textContent(),'501');
  await p.evaluate(()=>window.sendEmpty(1));await p.waitForTimeout(200);
  await p.evaluate(()=>window.sendDarts());await p.waitForTimeout(700);
  a.equal(await p.locator('#pentaH2HScore0').textContent(),'501');
  // Reproduce 95-point bug: one complete empty snapshot, no more frames until next turn.
  await p.evaluate(()=>window.sendEmpty(1));
  await p.waitForFunction(()=>document.querySelector('#pentaH2HScore0').textContent==='361');
  a.equal(await p.locator('#pentaH2HScore1').textContent(),'501');
  a.equal(await p.locator('#pentaH2HScore0').textContent(),'361');
  await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
  await p.evaluate(()=>window.sendDarts());await p.evaluate(()=>window.sendEmpty(1));
  await p.waitForFunction(()=>document.querySelector('#pentaH2HScore1').textContent==='321');
  await p.locator('#saDetails summary').click();await p.locator('#saManual').click();
  await p.locator('#pentaVisit').fill('100');await p.locator('#pentaSubmitVisit').click();
  await p.waitForFunction(()=>document.querySelector('#pentaH2HScore0').textContent==='261');
  a.deepEqual(errors,[]);await p.close();
 }finally{await b.close()}
});
