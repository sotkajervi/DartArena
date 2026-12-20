const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
test('Same SEER panel across six local games, Owner-only, automatic scoring and manual fallback',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  async function open(game,allowed=true,native=false){
   const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',async r=>{
     const u=new URL(r.request().url());
     if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase'))return r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"owner",user_metadata:{seer_board_id:"test-board",seer_default_enabled:true}}}}),onAuthStateChange:()=>{}},rpc:async()=>({data:'+allowed+'})})}'});
     if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('socket.io'))return r.fulfill({contentType:'application/javascript',body:'window.io=()=>{const h={};window.mockScore=(n,p)=>h[n]?.(p);return {on:(n,f)=>h[n]=f,emit:()=>{},connect:()=>h.connect(),disconnect:()=>{},removeAllListeners:()=>{}}}'});
     if(u.hostname!=='dartarena.test')return r.abort();
     const path=u.pathname.slice(1);
     if(!/^[A-Za-z0-9_./-]+$/.test(path)||path.includes('..')||!fs.existsSync(path)||!fs.statSync(path).isFile())return r.fulfill({status:404,body:''});
     return r.fulfill({contentType:path.endsWith('.html')?'text/html':path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'application/octet-stream',body:path.endsWith('.html')?fs.readFileSync(path,'utf8').replace(/ integrity="[^"]+" crossorigin="anonymous"/g,''):fs.readFileSync(path)});
   });
   if(native==='scorev2')await p.addInitScript(()=>localStorage.setItem('dartarena-seer-score-engine-v1:owner','scorev2'));
   else if(native)await p.addInitScript(()=>localStorage.setItem('dartarena-seer-native-helper-v1:owner','helper'));
   await p.goto('http://dartarena.test/local-special.html?game='+game);
   a.equal(await p.locator('#specialModeField').isVisible(),false);
   a.equal(await p.locator('#specialMode').isDisabled(),true);
   a.equal(await p.locator('#specialMode').inputValue(),game);
   await p.locator('#specialSetupName1').fill('A');await p.locator('#specialSetupName2').fill('B');
   if(!['jdc','chicago'].includes(game))await p.locator('#specialLegs').selectOption('1');await p.locator('#specialStarter').selectOption('0');
   await p.locator('#specialSetupForm button[type="submit"]').click();
   await p.locator('#specialGame').waitFor();
   return {p,errors};
  }
  for(const [game,allowed] of [['cricket',false],['jdc',false],['sixty_one',false],['chicago',false]]){
   const {p,errors}=await open(game,allowed);await p.waitForTimeout(200);
   a.equal(await p.locator('#specialSeerMount').isVisible(),false);
   if(!allowed)a.equal(await p.locator('script[src*="seer-core.js"]').count(),0);
   a.deepEqual(errors,[]);await p.close();
  }
  for(const [game,base,expected] of [['cricket',20,'120'],['half_standard',13,'117'],['half_dartcounter',20,'180']]){
   const {p,errors}=await open(game,true,'scorev2');
   await p.waitForFunction(()=>!!window.mockScore,null,{timeout:8000});
   await p.evaluate(()=>{window.DartArenaDialog={confirm:async()=>true};return window.mockScore('board_status',{status:'idle',board_connected:true,problems:[],last_calibration_at:Date.now()})});
   await p.locator('#saRearm').click({timeout:5000});
   await p.locator('#saLiveDarts').waitFor({timeout:5000});
   await p.evaluate(async base=>{
    const visit={schema_version:1,board_id:'test-board',turn_id:'one',revision:4,status:'ended',reason:'reset',synced:true,total_score:9*base,darts_detected:3,
     darts:[1,2,3].map(number=>({number,segment:'T'+base,base_score:base,score:3*base,multiplier:3}))};
    await window.mockScore('scoreV2',visit);await window.mockScore('scoreV2',visit);
   },base);
   a.equal(await p.locator('#specialScore0').textContent(),expected);
   a.equal(await p.locator('#specialDarts0').textContent(),'3');
   a.equal(await p.locator('#specialScore1').textContent(),'0');
   a.deepEqual(errors,[]);await p.close();
  }
  for(const [game,base,expected] of [['cricket',20,'120'],['half_standard',13,'117'],['half_dartcounter',20,'180']]){
   const {p,errors}=await open(game);
   await p.locator('#specialSeerMount #saDetails').waitFor();
   await p.locator('#saRearm').waitFor({timeout:7000});await p.locator('#saRearm').click();
   await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
   a.equal(await p.locator('#saTotal').isVisible(),false);
   a.equal(await p.locator('#saLiveDarts').isVisible(),true);
   a.equal(await p.locator('#specialSubmit').isVisible(),false);
   if(game.startsWith('half_')){
     a.equal(await p.locator('#specialHalfTarget').isVisible(),true);
     a.equal(await p.locator('#specialHalfTargetValue').textContent(),String(base));
     a.equal(await p.locator('#specialHalfRound').textContent(),'RUNDE 1/12');
     a.ok(await p.locator('#specialHalfTargetValue').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=30));
     a.match(await p.locator('#specialGame .local-board').evaluate(e=>getComputedStyle(e).backgroundImage),/linear-gradient\(145deg, rgb\(13, 25, 28\), rgb\(9, 19, 21\)\)/);
   }
   if(game==='cricket'){
     a.equal(await p.locator('.special-cricket-vertical.my-turn-p1').isVisible(),true);
     a.equal(await p.locator('[data-mark="20"]').isDisabled(),true);
     a.equal(await p.locator('video').count(),0);
     const underlay=await p.locator('#specialGame .local-board').evaluate(e=>getComputedStyle(e).backgroundImage);
     a.match(underlay,/linear-gradient\(145deg, rgb\(13, 25, 28\), rgb\(9, 19, 21\)\)/);
     const colors=await p.locator('.special-cricket-row').first().evaluate(row=>({mark:getComputedStyle(row.firstElementChild).color,active:getComputedStyle(row.firstElementChild).backgroundColor,inactive:getComputedStyle(row.lastElementChild).backgroundColor}));
     a.equal(colors.mark,'rgb(0, 234, 244)');a.notEqual(colors.active,colors.inactive);
   }
   await p.evaluate(base=>{
     let i=0;const send=obs=>window.mockScore('score',[{id:'throw-'+(++i)},{calibration_id:'c',has_calibration_error:false},...obs]);
     const darts=[];
     for(let n=1;n<=3;n++){for(let Cam=0;Cam<4;Cam++)darts.push({Cam,darts:n,dx:100*n+Cam*10,dy:100*n,score:3*base,base_score:base,multiplier:3});send(darts.slice())}
     window.sendEmpty=()=>send([0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1})));
   },base);
   a.equal(await p.locator('#specialScore0').textContent(),'0');
   await p.evaluate(()=>window.sendEmpty());
   await p.waitForFunction(x=>document.querySelector('#specialScore0').textContent===x,expected);
   a.equal(await p.locator('#specialDarts0').textContent(),'3');
   if(game==='cricket'){
     a.equal(await p.locator('.special-cricket-vertical.my-turn-p2').count(),1);
     a.equal(await p.locator('.special-cricket-row').first().locator('.special-cricket-mark.closed').count(),1);
     a.equal(await p.locator('.special-cricket-row').first().locator('.special-cricket-mark.closed').evaluate(e=>getComputedStyle(e).color)==='rgb(0, 234, 244)',false);
   }
   await p.locator('#saDetails summary').click();await p.locator('#saManual').click();
   a.equal(await p.locator('#specialSubmit').isVisible(),true);
   if(game==='cricket'){await p.locator('[data-mark="20"]').click();await p.locator('#specialSubmit').click()}
   else{await p.locator('#specialMiss').click();await p.locator('#specialSubmit').click()}
   await p.waitForFunction(()=>document.querySelector('#specialDarts1').textContent==='3');
   if(game.startsWith('half_')){
     const targets=game==='half_standard'?['14','DOBBEL','15','16','TRIPPEL','17','18','41','19','20','BULL']:['DOBBEL','19','TRIPPEL','18','3 ULIKE FARGER','17','EXACT','16','SAMME FARGE','15','BULL'];
     for(let i=0;i<targets.length;i++){
       if(targets[i]==='EXACT'){
         const choice=p.locator('[data-exact="121"]');await choice.click();
         a.equal(await p.locator('#specialHalfTargetValue').textContent(),'121+');
       }else a.equal(await p.locator('#specialHalfTargetValue').textContent(),targets[i]);
       a.equal(await p.locator('#specialHalfRound').textContent(),'RUNDE '+(i+2)+'/12');
       if(i===targets.length-1)break;
       for(let player=0;player<2;player++){
         if(targets[i]==='41')await p.locator('[data-half41="bust"]').click();
         else await p.locator('#specialSubmit').click();
       }
     }
   }
   // The themed new-match dialog must not leak keyboard input into the game.
   const saved=await p.evaluate(game=>localStorage.getItem('dartarena-local-special-v1:'+game),game);
   await p.locator('#specialNew').click();
   await p.locator('.da-dialog-card').waitFor();
   a.equal(await p.locator('.da-dialog-title').textContent(),'Starte ny kamp?');
   await p.keyboard.press('0');await p.keyboard.press('Backspace');
   await p.locator('.da-dialog-cancel').click();
   await p.locator('.da-dialog-card').waitFor({state:'detached'});
   a.equal(await p.evaluate(game=>localStorage.getItem('dartarena-local-special-v1:'+game),game),saved);
   a.equal(await p.locator('#specialGame').isVisible(),true);
   await p.locator('#specialNew').click();await p.locator('.da-dialog-confirm').click();
   await p.locator('#specialSetup').waitFor();
   a.equal(await p.locator('#specialMode').inputValue(),game);
   a.equal(await p.locator('#specialModeField').isVisible(),false);
   a.equal(await p.evaluate(game=>localStorage.getItem('dartarena-local-special-v1:'+game),game),null);
   a.deepEqual(errors,[]);await p.close();
  }
  for(const game of ['sixty_one','jdc']){
    const {p,errors}=await open(game);
    await p.locator('#specialSeerMount #saDetails').waitFor();
    await p.locator('#saRearm').waitFor({timeout:7000});await p.locator('#saRearm').click();
    await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
    a.equal(await p.locator('#specialHalfTarget').isVisible(),true);
    a.equal(await p.locator('#specialHalfTargetValue').textContent(),game==='sixty_one'?'61':'10');
    a.equal(await p.locator('#saTotal').isVisible(),false);
    a.equal(await p.locator('#specialSubmit').isVisible(),false);
    a.match(await p.locator('#specialGame .local-board').evaluate(e=>getComputedStyle(e).backgroundImage),/linear-gradient\(145deg, rgb\(13, 25, 28\), rgb\(9, 19, 21\)\)/);
    if(game==='sixty_one'){
      a.equal(await p.locator('[data-pause]').isEnabled(),true);
      a.equal(await p.locator('[data-hit="yes"]').isVisible(),false);
      a.match(await p.locator('#specialHalfRound').textContent(),/TID IGJEN/);
    }else a.equal(await p.locator('[data-jdc="S"]').isVisible(),false);
    await p.evaluate(()=>{
      let i=0;
      const send=obs=>window.mockScore('score',[{id:'stage2-'+(++i)},{calibration_id:'c',has_calibration_error:false},...obs]);
      window.stage2Throw=darts=>{
        const obs=[];
        darts.forEach(([base,mult],index)=>{
          for(let Cam=0;Cam<4;Cam++)obs.push({Cam,darts:index+1,dx:100*(index+1)+Cam*10,dy:100*(index+1),score:base*mult,base_score:base,multiplier:mult});
          send(obs.slice());
        });
      };
      window.stage2Empty=()=>send([0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1})));
    });
    await p.evaluate(game=>window.stage2Throw(game==='sixty_one'?[[7,3],[20,2]]:[[10,1],[10,2],[10,3]]),game);
    a.equal(await p.locator('#specialScore0').textContent(),game==='sixty_one'?'61':'0');
    await p.evaluate(()=>{window.stage2Empty();window.stage2Empty()});
    await p.waitForFunction(expected=>document.querySelector('#specialScore0').textContent===expected,game==='sixty_one'?'66':'160');
    a.equal(await p.locator('#specialDarts0').textContent(),game==='sixty_one'?'1':'3');
    if(game==='sixty_one')a.equal(await p.locator('#specialAvg0').textContent(),'61');
    await p.locator('#saDetails summary').click();await p.locator('#saManual').click();
    if(game==='sixty_one'){
      await p.locator('[data-pause]').click();a.match(await p.locator('#specialHalfRound').textContent(),/PAUSE/);
      await p.locator('[data-pause]').click();
      await p.locator('[data-hit="no"]').click();
      a.equal(await p.locator('#specialScore1').textContent(),'60');
      a.equal(await p.locator('#specialHalfTargetValue').textContent(),'66');
    }else{
      // The first player's SEER visit at Shanghai 10 is already registered.
      // Complete all remaining targets and confirm the UI follows the engine.
      const targets=['10',...Array.from({length:5},(_,i)=>[String(11+i),String(11+i)]).flat(),
        ...Array.from({length:7},(_,i)=>{const target=[0,1,2].map(j=>3*i+j===20?'BULL':'D'+(3*i+j+1)).join(' · ');return [target,target]}).flat(),
        ...Array.from({length:6},(_,i)=>[String(15+i),String(15+i)]).flat()];
      for(const expectedTarget of targets){
        a.equal(await p.locator('#specialHalfTargetValue').textContent(),expectedTarget);
        if(expectedTarget.includes(' · '))a.equal(await p.locator('#specialHalfTargetLabel').textContent(),'DOBLER');
        for(let dart=0;dart<3;dart++)await p.locator('[data-jdc="M"]').click();
        await p.locator('#specialSubmit').click();
      }
      const final=await p.evaluate(()=>JSON.parse(localStorage.getItem('dartarena-local-special-v1:jdc')));
      a.equal(final.status,'finished');a.deepEqual(final.round,[34,34]);
      a.equal(final.visits.length,38);a.deepEqual(final.scores,[160,0]);
    }
    a.deepEqual(errors,[]);await p.close();
  }
  // Chicago follows the same panel through 301 DIDO, Cricket and 501 SIDO.
  {
    const {p,errors}=await open('chicago');
    await p.locator('#specialSeerMount #saDetails').waitFor();
    await p.locator('#saRearm').waitFor({timeout:7000});await p.locator('#saRearm').click();
    await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
    a.equal(await p.locator('body.local-chicago-x01-playing').count(),1);
    a.equal(await p.locator('#specialGameName').textContent(),'301 DIDO');
    a.match(await p.locator('#specialInfo').textContent(),/DOUBLE IN/);
    a.equal(await p.locator('#specialSeerRest0').textContent(),'Rest: 301');
    a.equal(await p.locator('#specialSeerRest1').isVisible(),false);
    a.equal(await p.locator('#specialX01').isVisible(),false);
    a.equal(await p.locator('#saTotal').isVisible(),false);
    await p.evaluate(()=>{
      window.originalChicagoPanel=document.querySelector('#saDetails');
      let i=0;
      const send=obs=>window.mockScore('score',[{id:'chicago-'+(++i)},{calibration_id:'c',has_calibration_error:false},...obs]);
      window.chicagoThrow=darts=>{
        const obs=[];
        darts.forEach(([base,mult],index)=>{
          for(let Cam=0;Cam<4;Cam++)obs.push({Cam,darts:index+1,dx:100*(index+1)+Cam*10,dy:100*(index+1),score:base*mult,base_score:base,multiplier:mult});
          send(obs.slice());
        });
      };
      window.chicagoEmpty=()=>send([0,1,2,3].map(Cam=>({Cam,darts:1,dx:0,dy:0,score:0,base_score:0,multiplier:1})));
    });
    await p.evaluate(()=>window.chicagoThrow([[20,3],[20,2],[20,3]]));
    a.equal(await p.locator('#specialSeerRest0').textContent(),'Rest: 201');
    a.equal(await p.locator('#specialScore0').textContent(),'301');
    await p.evaluate(()=>{window.chicagoEmpty();window.chicagoEmpty()});
    await p.waitForFunction(()=>document.querySelector('#specialScore0').textContent==='201');
    await p.locator('#saDetails summary').click();await p.locator('#saManual').click();
    a.equal(await p.locator('#specialX01').isVisible(),true);
    async function score(value,checkout=false){
      await p.locator('#specialX01').fill(String(value));
      await p.locator('#specialX01Submit').click();
      if(checkout)await p.locator('[data-checkout="3"]').click();
    }
    await score(0);await score(100);await score(0);await score(101,true);
    a.equal(await p.locator('#specialGameName').textContent(),'Cricket');
    a.equal(await p.locator('#specialSeerRest0').isVisible(),false);
    a.equal(await p.locator('#specialSeerRest1').isVisible(),false);
    a.equal(await p.locator('.special-cricket-vertical.my-turn-p2').isVisible(),true);
    a.equal(await p.locator('body.local-cricket-playing').count(),1);
    a.equal(await p.locator('#specialDarts0').textContent(),'0');
    a.equal(await p.locator('#specialAvg0').textContent(),'0.00');
    for(const target of ['20','19','18','17','16','15','B']){
      for(let i=0;i<3;i++)await p.locator('[data-mark="'+target+'"]').click();
      await p.locator('#specialSubmit').click();
      if(target!=='B'){await p.locator('#specialMiss').click();await p.locator('#specialSubmit').click()}
    }
    a.equal(await p.locator('#specialGameName').textContent(),'501 SIDO');
    a.equal(await p.locator('body.local-cricket-playing').count(),0);
    a.equal(await p.locator('body.local-chicago-x01-playing').count(),1);
    a.equal(await p.locator('#specialScore0').textContent(),'501');
    a.equal(await p.locator('#specialDarts0').textContent(),'0');
    a.equal(await p.locator('#specialAvg0').textContent(),'0.00');
    a.equal(await p.evaluate(()=>window.originalChicagoPanel===document.querySelector('#saDetails')),true);
    await p.locator('#saResume').click();await p.locator('#saRearm').waitFor({timeout:7000});await p.locator('#saRearm').click();
    await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
    await p.evaluate(()=>window.chicagoThrow([[20,3],[20,3],[20,3]]));
    a.equal(await p.locator('#specialSeerRest0').textContent(),'Rest: 321');
    a.equal(await p.locator('#specialScore0').textContent(),'501');
    await p.evaluate(()=>{window.chicagoEmpty();window.chicagoEmpty()});
    await p.waitForFunction(()=>document.querySelector('#specialScore0').textContent==='321');
    a.equal(await p.locator('#specialDarts0').textContent(),'3');
    a.deepEqual(errors,[]);await p.close();
  }


  // Native vendor payloads through an actual local match, without the extension.
  {
    const {p,errors}=await open('cricket',true,true);
    await p.waitForFunction(()=>document.querySelector('#saDetails summary strong')?.textContent==='SEER · Helper');
    await p.waitForFunction(()=>typeof window.mockScore==='function'&&window.DartArenaSeerPayloadHelper);
    await p.evaluate(()=>{
      let i=0;
      window.nativeFrame=n=>{
        const k=++i,t=10000000000+k*2000000000;
        const payload=[{id:'native-local-'+k},{calibration_id:'synthetic-cal',has_calibration_error:false,time:{rpi_change_time:t,rpi_capture_finished_time:t,rpi_to_api_duration:300000000,unit:'ns'}},...[0,1,2,3].flatMap(Cam=>[1,2,3].map(darts=>({Cam,darts,dx:darts<=n?100+60*darts+Cam*10:0,dy:darts<=n?300+darts*40+Cam*12:0,bbx:darts<=n?110+darts*60+Cam*10:0,bby:darts<=n?270+darts*40+Cam*12:0,c:darts<=n?180:0,score:darts<=n?60:0,multiplier:darts<=n?3:1,base_score:darts<=n?20:0})))];
        window.mockScore('score',payload);
      };
      window.nativeFrame(0);
    });
    await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled);
    await p.evaluate(()=>{for(let n=1;n<=3;n++)window.nativeFrame(n);window.mockScore('hand_detected',{});window.nativeFrame(0)});
    await p.waitForFunction(()=>document.querySelector('#specialScore0').textContent==='120');
    a.equal(await p.locator('#specialDarts0').textContent(),'3');
    const previous=p.locator('#specialThrowChips0 button').first();
    await previous.click({timeout:4000});
    a.equal(await p.locator('#specialSubmit').isVisible(),true);
    await p.locator('#specialRemove').click();
    await p.locator('#specialCancelEdit').click();
    a.equal(await p.locator('#specialScore0').textContent(),'120');
    await previous.click({timeout:4000});
    await p.locator('#specialRemove').click();
    await p.locator('#specialSubmit').click();
    a.equal(await p.locator('#specialScore0').textContent(),'100');
    a.equal(await p.locator('#specialSubmit').isVisible(),false);
    a.equal(await p.locator('.special-cricket-vertical.my-turn-p2').count(),1);
    await p.waitForFunction(()=>!document.querySelector('#saTile0').disabled,null,{timeout:4000});
    await p.evaluate(()=>window.nativeFrame(1));
    a.equal(await p.locator('#specialCorrections').evaluate(el=>el.inert),true);
    await p.evaluate(()=>{window.nativeFrame(2);window.nativeFrame(3);window.mockScore('hand_detected',{});window.nativeFrame(0)});
    await p.waitForFunction(()=>document.querySelector('#specialDarts1').textContent==='3',null,{timeout:5000});
    a.equal(await p.locator('#specialScore0').textContent(),'100');
    await p.waitForFunction(async()=>{const archive=window.DartArenaSeerCore.createPersistentLogArchive(localStorage,'owner',indexedDB);for(const s of await archive.list()){if(s.mode==='local-special'&&(await archive.read(s.id))?.events.some(e=>e.event==='visit_confirmed'&&e.accepted))return true}return false},null,{timeout:7000});
    a.deepEqual(errors,[]);await p.close();
  }
 }finally{await browser.close()}
});
