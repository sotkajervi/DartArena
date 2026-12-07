
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
test('Solo training uses one existing ScoringArena card and owner-only shared SEER',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  async function open(page,owner=true,defaultEnabled=true,viewport={width:1366,height:768}){
   const p=await browser.newPage({viewport}),errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase')){
      const mock='window.supabase={createClient:()=>{const chain={select(){return this},eq(){return this},order(){return this},limit(){return this},maybeSingle(){return Promise.resolve({data:null,error:null})},then(resolve,reject){return Promise.resolve({data:[],error:null}).then(resolve,reject)}};return {auth:{getUser:async()=>({data:{user:{id:"test-user",user_metadata:{seer_board_id:"test-board",seer_default_enabled:'+JSON.stringify(defaultEnabled)+'}}}}),getSession:async()=>({data:{session:{user:{id:"test-user"}}}}),onAuthStateChange:()=>{}},from:()=>chain,rpc:async(name,args)=>{if(name==="is_owner")return{data:'+JSON.stringify(owner)+'};if(name==="submit_jdc_challenge"){window.jdcSubmitted=(window.jdcSubmitted||[]).concat([args.p_hits.slice()]);return{data:null,error:null}}return{data:null,error:null}}}}}';
      return r.fulfill({contentType:'application/javascript',body:mock});
    }
    if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('socket.io'))return r.fulfill({contentType:'application/javascript',body:'window.io=()=>{window.socketCount=(window.socketCount||0)+1;const h={};window.mockScore=(n,p)=>h[n]?.(p);return {on:(n,f)=>h[n]=f,emit:()=>{},connect:()=>h.connect(),disconnect:()=>{},removeAllListeners:()=>{}}}'});
    if(u.hostname!=='dartarena.test')return r.abort();
    const path=u.pathname.slice(1);
    if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.includes('..')||!fs.existsSync(path)||!fs.statSync(path).isFile())return r.fulfill({status:404,body:''});
    if(['personal-records.js','role-visuals.js','jdc-admin.js'].includes(path))return r.fulfill({contentType:'application/javascript',body:''});
    if(path==='shared-results.js')return r.fulfill({contentType:'application/javascript',body:'window.DartArenaResults={showSolo:o=>{window.soloResult=o},hide(){window.soloResult=null}}'});
    const type=path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'application/octet-stream';
    return r.fulfill({contentType:type,body:path.endsWith('.html')?fs.readFileSync(path,'utf8').replace(/ integrity="[^"]+" crossorigin="anonymous"/g,''):fs.readFileSync(path)});
   });
   await p.goto('http://dartarena.test/'+page);
   if(page==='61.html')await p.locator('#startBtn').click();
   a.equal(await p.locator('#specialGame .local-board .local-player').count(),1);
   a.match(await p.locator('#specialGame .local-board').evaluate(e=>getComputedStyle(e).backgroundImage),/linear-gradient\(145deg, rgb\(13, 25, 28\), rgb\(9, 19, 21\)\)/);
   a.ok(await p.locator('#specialHalfTargetValue').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=24));
   if(owner){
    await p.locator('#soloSeerMount #saDetails').waitFor();
    if(defaultEnabled){
     await p.locator('#saRearm').waitFor({timeout:7000});await p.locator('#saRearm').click();
     await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled&& !document.querySelector('#saLiveDarts').hidden);
    }
    await p.evaluate(()=>{
     let seq=0;const send=d=>window.mockScore('score',[{id:'solo-'+(++seq)},{calibration_id:'c',has_calibration_error:false},...d]);
     window.soloEmpty=()=>{const obs=[0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1}));send(obs);send(obs)};
     window.soloThrow=darts=>{const obs=[];darts.forEach(([n,m],i)=>{for(let Cam=0;Cam<4;Cam++)obs.push({Cam,darts:i+1,dx:100*(i+1)+Cam*10,dy:100*(i+1),score:n*m,base_score:n,multiplier:m});send(obs.slice())})};
    });
   }
   return {p,errors};
  }
  async function ready(p){
   await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled&&!document.querySelector('#saLiveDarts').hidden);
  }
  async function visit(p,darts,countId,expected){
   await ready(p);
   await p.evaluate(ds=>window.soloThrow(ds),darts);
   await p.evaluate(()=>window.soloEmpty());
   await p.waitForFunction(([id,n])=>document.getElementById(id).textContent===String(n),[countId,expected]);
  }
  for(const [page,manual] of [['61.html','#hitBtn'],['half-it-solo.html?mode=standard','#soloMissBtn'],['half-it-solo.html?mode=dartcounter','#soloMissBtn'],['jdc-challenge.html','#missBtn']]){
   const {p,errors}=await open(page,false);await p.waitForTimeout(150);
   a.equal(await p.locator('#soloSeerMount').isVisible(),false);a.equal(await p.locator(manual).isVisible(),true);
   a.equal(await p.evaluate(()=>window.socketCount||0),0);a.deepEqual(errors,[]);await p.close();
  }
  {
   const {p,errors}=await open('61.html');
   a.equal(await p.locator('#hitBtn').isVisible(),false);a.equal(await p.locator('#pauseBtn').isVisible(),true);
   a.equal(await p.locator('#saLiveTotal').isVisible(),false);
   // The real themed dialog must offer cancel and never score a cancelled visit.
   await p.locator('#saZero').click();await p.locator('.da-dialog-card').waitFor();
   a.equal(await p.locator('.da-dialog-title').textContent(),'Bekreft bom');
   await p.locator('.da-dialog-cancel').click();
   await p.locator('.da-dialog-card').waitFor({state:'detached'});
   a.equal(await p.locator('#soloAttemptCount').textContent(),'0');
   await visit(p,[[7,3],[20,2]],'soloAttemptCount',1);
   a.equal(await p.locator('#targetValue').textContent(),'66');a.equal(await p.locator('#sessionHighOut').textContent(),'61');
   await p.locator('#pauseBtn').click();
   a.equal(await p.locator('#gameCard').evaluate(e=>e.classList.contains('is-paused')),true);
   await p.evaluate(()=>{window.soloThrow([[20,3],[3,2]]);window.soloEmpty()});
   await p.waitForTimeout(800);a.equal(await p.locator('#soloAttemptCount').textContent(),'1');
   await p.locator('#pauseBtn').click();await p.evaluate(()=>window.soloEmpty());await ready(p);
   // 66 - 60 - 5 = 1: bust ends the attempt after dart two.
   await visit(p,[[20,3],[5,1]],'soloAttemptCount',2);
   a.equal(await p.locator('#targetValue').textContent(),'65');
   await p.locator('#saDetails summary').click();await p.locator('#saManual').click();
   a.equal(await p.locator('#hitBtn').isVisible(),true);await p.locator('#hitBtn').click();
   a.equal(await p.locator('#targetValue').textContent(),'70');a.deepEqual(errors,[]);await p.close();
  }
  {
   const {p,errors}=await open('half-it-solo.html?mode=standard');
   a.equal(await p.locator('#soloPad').isVisible(),false);
   await visit(p,[[13,1],[1,1],[1,1]],'soloDartCount',3);a.equal(await p.locator('#soloScore').textContent(),'13');
   // Reproduce the field log: an apparently empty frame, then a previous
   // dart reappears ~675 ms after the confirmed visit and is removed again.
   a.equal(await p.locator('#saTile0').isDisabled(),true);
   await p.waitForTimeout(450);
   await p.evaluate(()=>window.soloEmpty());
   await p.waitForTimeout(200);
   await p.evaluate(()=>window.soloThrow([[13,1]]));
   a.equal(await p.locator('#saTile0').isDisabled(),true);
   await p.waitForTimeout(100);
   await p.evaluate(()=>window.soloEmpty());
   await ready(p);
   a.equal(await p.locator('#soloDartCount').textContent(),'3');
   a.equal(await p.locator('#soloScore').textContent(),'13');
   a.equal(await p.locator('#saTileHit0').textContent(),'–');

   await visit(p,[[20,1],[20,2],[20,3]],'soloDartCount',6);a.equal(await p.locator('#soloScore').textContent(),'7');
   for(let round=3;round<=8;round++)await visit(p,[[1,1],[2,1],[3,1]],'soloDartCount',round*3);
   a.equal(await p.locator('#soloTarget').textContent(),'41');
   const before=Number(await p.locator('#soloScore').textContent());
   await visit(p,[[20,1],[20,1],[1,1]],'soloDartCount',27);
   a.equal(Number(await p.locator('#soloScore').textContent()),before+41);
   for(let round=10;round<=12;round++)await visit(p,[[1,1],[2,1],[3,1]],'soloDartCount',round*3);
   await p.waitForFunction(()=>window.soloResult?.trainingLog?.length===12);
   const final=await p.evaluate(()=>window.soloResult.trainingLog);
   a.deepEqual(final[8].darts,[{n:20,mult:1},{n:20,mult:1},{n:1,mult:1}]);
   a.equal(final[8].points,41);a.deepEqual(errors,[]);await p.close();
  }
  {
   const {p,errors}=await open('half-it-solo.html?mode=dartcounter',true,true,{width:390,height:844});
   await visit(p,[[20,1],[1,1],[1,1]],'soloDartCount',3);a.equal(await p.locator('#soloScore').textContent(),'20');
   await visit(p,[[1,1],[2,1],[3,1]],'soloDartCount',6);a.equal(await p.locator('#soloScore').textContent(),'10');
   for(let round=3;round<=7;round++)await visit(p,[[1,1],[2,1],[3,1]],'soloDartCount',round*3);
   a.equal(await p.locator('#soloTarget').textContent(),'Eksakt score');
   const choices=p.locator('#exactChoiceWrap button[data-target]');
   a.equal(await choices.count(),3);a.equal(await p.locator('#exactChoiceWrap button.active').count(),0);
   const target=Number(await choices.nth(2).getAttribute('data-target'));
   a.equal(await choices.nth(0).isDisabled(),true);a.equal(await choices.nth(2).isDisabled(),true);
   // No choice click, extra empty frame, or manual rearm at the transition.
   const opts=Array.from({length:20},(_,i)=>i+1).flatMap(n=>[1,2,3].map(m=>[n,m])).concat([[25,1],[25,2]]);
   let ds=null;outer:for(const x of opts)for(const y of opts)for(const z of opts)if(x[0]*x[1]+y[0]*y[1]+z[0]*z[1]===target){ds=[x,y,z];break outer}
   a.ok(ds,'third offered exact target must be reachable');
   await ready(p);
   const before=Number(await p.locator('#soloScore').textContent());
   await p.evaluate(d=>window.soloThrow(d),ds);
   a.equal(await p.locator('#saLiveTotal').textContent(),target+' P');
   await p.evaluate(()=>window.soloEmpty());await p.waitForFunction(()=>document.querySelector('#soloDartCount').textContent==='24');
   a.equal(Number(await p.locator('#soloScore').textContent()),before+target);
   await p.locator('#saDetails summary').click();await p.locator('#saManual').click();
   a.equal(await p.locator('#soloPad').isVisible(),true);
   a.deepEqual(errors,[]);await p.close();
  }
  {
   const {p,errors}=await open('jdc-challenge.html');
   a.equal(await p.locator('#shanghaiActions').isVisible(),false);
   let count=0,total=0;
   for(let n=10;n<=15;n++){
     a.equal(await p.locator('#targetValue').textContent(),String(n));
     count+=3;total+=6*n+100;await visit(p,[[n,1],[n,2],[n,3]],'soloDartCount',count);
     a.equal(Number(await p.locator('#totalScore').textContent()),total);
   }
   for(let start=1;start<=19;start+=3){
     const nums=[start,start+1,start+2].map(n=>n===21?25:n);
     a.equal(await p.locator('#targetValue').textContent(),nums.map(n=>n===25?'BULL':'D'+n).join(' · '));
     count+=3;total+=nums.includes(25)?200:150;await visit(p,nums.map(n=>[n,2]),'soloDartCount',count);
     a.equal(Number(await p.locator('#totalScore').textContent()),total);
   }
   for(let n=15;n<=20;n++){
     a.equal(await p.locator('#targetValue').textContent(),String(n));count+=3;total+=6*n+100;
     await visit(p,[[n,1],[n,2],[n,3]],'soloDartCount',count);
     a.equal(Number(await p.locator('#totalScore').textContent()),total);
   }
   a.equal(total,3380);a.equal(count,57);
   await p.waitForFunction(()=>window.jdcSubmitted?.length===1&&window.soloResult?.score===3380);
   const submitted=await p.evaluate(()=>window.jdcSubmitted[0]);a.equal(submitted.length,57);a.deepEqual(submitted.slice(18,39),Array(21).fill('H'));a.deepEqual(errors,[]);await p.close();
  }
 }finally{await browser.close()}
});
