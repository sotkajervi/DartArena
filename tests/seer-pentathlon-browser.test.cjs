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
  const {p,errors}=await open(true,false);await p.locator('#psConnect').waitFor();
  await p.waitForFunction(()=>typeof window.mockScore==='function'&&document.querySelector('#psDisconnect')&&!document.querySelector('#psDisconnect').disabled);
  await p.evaluate(()=>{
    const send=(id,darts)=>window.mockScore('score',[{id},{calibration_id:'c',has_calibration_error:false},...darts]);
    const empty=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));
    send('e1',empty);send('e2',empty);window.sendEmpty=()=>{send('e3',empty);send('e4',empty)};
    window.sendDarts=()=>{const all=[];for(let n=1;n<=3;n++){for(let Cam=0;Cam<4;Cam++)all.push({Cam,darts:n,dx:100*n+Cam*10,dy:100*n,score:60,base_score:20,multiplier:3});send('d'+n,all.slice())}};
  });
  await p.waitForFunction(()=>!document.querySelector('#psDart0').disabled);
  await p.evaluate(()=>window.sendDarts());
  await p.waitForFunction(()=>!document.querySelector('#psConfirm').disabled);
  a.equal(await p.locator('#pentaH2HScore0').textContent(),'501');
  await p.locator('#psDart2').click();await p.locator('#saPicker [data-hit="S20"]').click();
  a.equal(await p.locator('#psHit2').textContent(),'S20');
  a.equal(await p.locator('#pentaH2HScore0').textContent(),'501');
  await p.evaluate(()=>window.sendEmpty());
  await p.waitForFunction(()=>document.querySelector('#pentaH2HScore0').textContent==='361');
  a.equal(await p.locator('#pentaH2HScore1').textContent(),'501');
  a.equal(await p.locator('#psConfirm').isDisabled(),true);
  await p.locator('#psDisconnect').click();
  await p.locator('#pentaVisit').fill('100');await p.locator('#pentaSubmitVisit').click();
  await p.waitForFunction(()=>document.querySelector('#pentaH2HScore1').textContent==='401');
  a.deepEqual(errors,[]);await p.close();
 }finally{await b.close()}
});
