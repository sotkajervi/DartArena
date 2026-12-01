const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
const source=read('pentathlon-room-test.js'),start=source.indexOf('function placePentathlonMicrophone('),end=source.indexOf('async function ensureScene()',start);
a.ok(start>=0&&end>start);
const helper=source.slice(start,end);
test('Pentathlon microphone stays visible and toggles only audio on both turns, desktop and mobile',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:1366,height:768},{width:1280,height:720},{width:390,height:844}]){
   const page=await browser.newPage({viewport});
   const html=read('match.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'').replace(/<img\b[^>]*>/gi,'');
   await page.setContent(html);
   for(const f of ['style.css','match-controls.css','opponent-focus.css','match-own-turn.css','match-mobile-scroll.css','button-theme.css','pentathlon-room-test.css','mobile-games-2026.css'])await page.addStyleTag({content:read(f)});
   await page.evaluate(()=>{
    document.body.classList.add('match-page','match-tv-layout','standard-tv-layout','pt-online-test');
    document.querySelector('.match-grid').id='ptPanel';
    const actions=document.querySelector('.match-head .top-actions');
    for(const label of ['Resultatliste','Poengoversikt']){const b=document.createElement('button');b.className='outline';b.textContent=label;actions.prepend(b)}
    document.getElementById('matchTitle').textContent='Fullt Spillernavn A vs Fullt Spillernavn B';
    document.querySelector('.match-grid').style.setProperty('overflow','hidden','important');
    document.querySelector('.match-grid').style.setProperty('height','180px','important');
    window.audioTrack={readyState:'live',enabled:true};window.videoTrack={readyState:'live',enabled:true};
    window.DartArenaMatchEngineState={stream:()=>({getAudioTracks:()=>[window.audioTrack],getVideoTracks:()=>[window.videoTrack]})};
   });
   await page.addScriptTag({content:read('match-microphone.js')});
   await page.evaluate(code=>{const original=document.getElementById('micBtn');eval(code+';placePentathlonMicrophone(document.getElementById("matchView"));placePentathlonMicrophone(document.getElementById("matchView"));');if(original!==document.getElementById('micBtn'))throw Error('Original control replaced')},helper);
   for(const own of [true,false]){
    await page.evaluate(own=>{document.body.classList.toggle('own-turn-focus',own);document.body.classList.toggle('opponent-focus',!own)},own);
    const mic=page.locator('#micBtn');a.equal(await mic.count(),1);
    const rect=await mic.boundingBox();a.ok(rect&&rect.width>0&&rect.height>0&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=viewport.width+1&&rect.y+rect.height<=viewport.height+1,JSON.stringify({viewport,rect}));
    await mic.click({timeout:3000});
    a.equal(await page.evaluate(()=>window.audioTrack.enabled),false);
    a.equal(await page.evaluate(()=>window.videoTrack.enabled),true);
    await mic.click({timeout:3000});
    a.equal(await page.evaluate(()=>window.audioTrack.enabled),true);
   }
   await page.close();
  }
 }finally{await browser.close()}
});
