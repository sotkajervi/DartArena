(()=>{
'use strict';
const $=id=>document.getElementById(id);
const db=window.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK');
const notice=t=>$('rivalNotice').textContent=t;
let me=null,profiles=[],game=null,model=null,modelPlayer=null,modelSummary=null;
const inEnglish=()=>window.DartArenaI18n?.getLanguage?.()==='en';
function renderModelSummary(){
 if(!modelSummary||!$('rivalModel'))return;
 const v=modelSummary,{username,visits,historyAverage,format,estimatedAverage,checkouts}=v;
 $('rivalModel').textContent=inEnglish()
 ?username+' · '+visits+' recorded 501 visits · historical 3-dart average '+historyAverage.toFixed(2)+' · simulated '+format+' average '+estimatedAverage.toFixed(2)+' · '+checkouts+' historical checkouts (501)'+(format===301?' · Double In is estimated':format!==501?' · Based on 501 match history':'')+'.'
 :username+' · '+visits+' registrerte 501-runder · historisk 3-dart-snitt '+historyAverage.toFixed(2)+' · simulert '+format+'-snitt '+estimatedAverage.toFixed(2)+' · '+checkouts+' historiske checkouts (501)'+(format===301?' · Double In er estimert':format!==501?' · 501-historikk brukt som grunnlag':'')+'.';
}
document.addEventListener('dartarena:languagechange',renderModelSummary);
const random=()=>Math.random();
const sample=(arr)=>arr[Math.floor(random()*arr.length)];
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
function modelFrom(visits){
 const rows=visits.filter(v=>Number.isInteger(v.score)&&v.score>=0&&v.score<=180);
 const normal=rows.filter(v=>!v.is_checkout);
 const checkouts=rows.filter(v=>v.is_checkout);
 const scores=normal.map(v=>v.score);
 const avg=scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:0;
 const pressureScores=normal.filter(v=>v.score<=100).map(v=>v.score);
 return {count:rows.length,checkoutCount:checkouts.length,avg,scores,pressureScores,
 checkoutScores:checkouts.map(v=>v.score),checkoutDarts:checkouts.map(v=>clamp(Number(v.darts_used)||3,1,3))};
}
function scoreIsPossibleCheckout(score){
 // With double-out, a finishing total must be reachable by 1–3 darts.
 if(score<2||score>170||score===169||score===168||score===166||score===165||score===163||score===162||score===159)return false;
 return true;
}
function chooseBotTurn(remaining){
 const finishing=remaining<=170&&scoreIsPossibleCheckout(remaining);
 // With only visit-level records we estimate checkout odds rather than claim per-double accuracy.
 const checkoutRate=model.checkoutCount/Math.max(1,model.count);
 const chance=clamp(checkoutRate*(remaining<=40?5:remaining<=80?2.9:1.25),.015,.58);
 if(finishing&&random()<chance)return {score:remaining,darts:sample(model.checkoutDarts)||3,checkout:true};
 const pool=remaining<=100&&model.pressureScores.length>=20?model.pressureScores:model.scores;
 for(let tries=0;tries<30;tries++){
  const value=sample(pool)||0;
  if(remaining-value>1)return {score:value,darts:3,checkout:false};
 }
 return {score:0,darts:3,checkout:false};
}
function snapshot(){return JSON.parse(JSON.stringify({human:game.human,bot:game.bot,hlegs:game.hlegs,blegs:game.blegs,active:game.active,finished:game.finished,log:game.log}))}
function log(label){game.log.unshift(label);game.log=game.log.slice(0,50)}
function restore(s){Object.assign(game,s);render()}
function winLeg(winner,darts){
 if(winner==='human')game.hlegs++;else game.blegs++;
 log((winner==='human'?'Du':'AI Rival')+' vant leg'+(darts?' ('+darts+' piler på siste runde)':''));
 if(game.hlegs>=game.needed||game.blegs>=game.needed){game.finished=true;game.active='none';render();return}
 game.human=game.bot=501;
 // Human throws first in every leg in this initial training prototype.
 game.active='human';
}
function botTurn(){
 if(game.finished)return;
 const t=chooseBotTurn(game.bot);
 const before=game.bot;
 if(t.checkout){game.bot=0;log('AI: '+before+' checkout');winLeg('bot',t.darts)}
 else {game.bot-=t.score;log('AI: '+t.score+' ('+before+' → '+game.bot+')')}
 game.active=game.finished?'none':'human';
 render();
}
function render(){
 if(!game)return;
 $('rivalHumanScore').textContent=game.human;$('rivalBotScore').textContent=game.bot;
 $('rivalHumanLegs').textContent=game.hlegs+' legs';$('rivalBotLegs').textContent=game.blegs+' legs';
 $('rivalHumanScore').classList.toggle('active',game.active==='human');
 $('rivalBotScore').classList.toggle('active',game.active==='bot');
 $('rivalThrow').disabled=game.finished;$('rivalInput').disabled=game.finished;
 $('rivalUndo').disabled=!game.history.length;
 $('rivalStatus').textContent=game.finished?(game.hlegs>game.blegs?'Du vant kampen!':'AI Rival vant kampen!'):'Din tur · '+game.human+' igjen';
 $('rivalLog').replaceChildren(...game.log.map(t=>{const d=document.createElement('div');d.textContent=t;return d}));
}
let modelRequest=0;
async function loadModel(id){
 const request=++modelRequest;
 $('rivalStart').disabled=true;model=null;modelSummary=null;
 $('rivalModel').textContent=inEnglish()?'Loading player statistics…':'Laster spillerstatistikk…';
 const {data,error}=await db.from('match_throws').select('id,match_id,set_no,leg_no,visit_no,score,darts_used,is_checkout,matches!inner(game,game_variant)').eq('player_id',id).eq('matches.game',501).eq('matches.game_variant','x01').order('id',{ascending:false}).limit(2500);
 if(request!==modelRequest)return;
 if(error){$('rivalModel').textContent='Kunne ikke lese 501-historikk: '+error.message;return}
 modelPlayer=profiles.find(p=>p.id===id);
 try{
  const format=Number($('rivalFormat').value);
  const trained=window.DartArenaRivalModel.build(data||[],window.DartArenaLocalH2HEngine,{format,doubleIn:format===301});
  model={...modelFrom(data||[]),count:trained.historyVisits,checkoutCount:trained.historyCheckouts,avg:trained.historyAverage};
  modelSummary={username:modelPlayer.displayName,visits:trained.historyVisits,historyAverage:trained.historyAverage,format,estimatedAverage:trained.estimatedAverage,checkouts:trained.historyCheckouts};
  renderModelSummary();
 }catch(e){model=null;$('rivalModel').textContent=e.message||'Kunne ikke bygge AI-modellen.';return}
 $('rivalStart').disabled=false;
}
function initPlayerPicker(){
 const root=$('rivalPicker'),sel=$('rivalPlayer'),trigger=$('rivalPickerTrigger'),pop=$('rivalPickerPop'),search=$('rivalPickerSearch'),list=$('rivalPickerList'),empty=$('rivalPickerEmpty');
 if(!root||!sel||!trigger||!pop||!search||!list||!empty||!profiles.length)return;
 const ordered=[...profiles].sort((a,b)=>Number(b.id===me)-Number(a.id===me)||a.displayName.localeCompare(b.displayName,inEnglish()?'en':'nb'));
 const name=p=>window.DartArenaRivalDirectory.label(p,me,inEnglish());
 const sync=()=>{$('rivalPickerValue').textContent=name(profiles.find(p=>p.id===sel.value)||ordered[0]);};
 function close(focus=false){pop.hidden=true;trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus();}
 function renderRows(){
  const q=search.value.trim().toLocaleLowerCase();
  const matches=ordered.filter(p=>name(p).toLocaleLowerCase().includes(q));
  list.replaceChildren(...matches.map(p=>{
   const row=document.createElement('button');row.type='button';row.className='rival-picker-row';row.setAttribute('aria-pressed',String(p.id===sel.value));
   const initials=document.createElement('span');initials.className='rival-picker-initials';initials.setAttribute('aria-hidden','true');initials.textContent=p.displayName.trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]||'').join('').toUpperCase();
   const label=document.createElement('span');label.textContent=name(p);row.append(initials,label);
   row.addEventListener('click',()=>{const changed=sel.value!==p.id;sel.value=p.id;sync();close(true);if(changed)sel.dispatchEvent(new Event('change',{bubbles:true}));});return row;
  }));empty.hidden=matches.length!==0;
 }
 function translate(){const s=inEnglish()?'Search players':'Søk etter spiller';search.placeholder=s+'…';search.setAttribute('aria-label',s);empty.textContent=inEnglish()?'No players found.':'Ingen spillere funnet.';sync();if(!pop.hidden)renderRows();}
 function open(){search.value='';translate();renderRows();pop.hidden=false;trigger.setAttribute('aria-expanded','true');search.focus();}
 trigger.addEventListener('click',()=>pop.hidden?open():close(true));
 search.addEventListener('input',renderRows);
 root.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!pop.hidden){e.preventDefault();close(true);return;}
  if(pop.hidden&&e.target===trigger&&e.key==='ArrowDown'){e.preventDefault();open();return;}
  if(pop.hidden)return;
  const rows=[...list.querySelectorAll('button')],i=rows.indexOf(document.activeElement);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=e.key==='ArrowDown'?i+1:i-1;if(n<0){search.focus();return;}rows[Math.min(n,rows.length-1)]?.focus();}
  if(e.key==='Enter'&&e.target===search&&rows.length===1){e.preventDefault();rows[0].click();}
 });
 document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))close();});
 root.addEventListener('focusout',e=>{if(e.relatedTarget&&!root.contains(e.relatedTarget))close();});
 sel.addEventListener('change',sync);document.addEventListener('dartarena:languagechange',translate);
 translate();trigger.hidden=false;trigger.disabled=false;sel.hidden=true;
}
async function init(){
 const {data:{session}}=await db.auth.getSession();
 if(!session){notice('Logg inn i DartArena før du bruker AI Rival.');$('rivalPlayer').innerHTML='<option>Innlogging kreves</option>';return}
 me=session.user.id;
 try{
  const {data:isOwner,error:roleError}=await db.rpc('is_owner');
  const link=$('rivalTrainingReview');
  if(link&&isOwner===true&&!roleError){link.hidden=false;link.style.display='inline-flex'}
 }catch{} // A missing/denied role check leaves the Owner control hidden.
 const directory=window.DartArenaRivalDirectory;
 const sel=$('rivalPlayer');
 try{profiles=await directory.load(db,window.DartArenaProfileLink.resolve)}catch{
  sel.replaceChildren(new Option(inEnglish()?'Unable to load players':'Kunne ikke laste spillere',''));sel.disabled=true;
  notice(inEnglish()?'Could not load 501 averages. Refresh to retry.':'Kunne ikke laste 501-snitt. Oppdater siden for å prøve igjen.');$('rivalModel').textContent='';return;
 }
 if(!profiles.length){
  sel.replaceChildren(new Option(inEnglish()?'No players with a 501 average':'Ingen spillere med 501-snitt',''));sel.disabled=true;
  $('rivalModel').textContent=inEnglish()?'Players appear after completing eligible 501 matches.':'Spillere vises når de har fullført tellende 501-kamper.';return;
 }
 sel.replaceChildren(...profiles.map(p=>new Option(directory.label(p,me,inEnglish()),p.id)));
 document.addEventListener('dartarena:languagechange',()=>{for(const o of sel.options){const p=profiles.find(row=>row.id===o.value);if(p)o.textContent=directory.label(p,me,inEnglish())}});
 sel.value=profiles.some(p=>p.id===me)?me:profiles[0]?.id||'';
 initPlayerPicker();
 if(sel.value)await loadModel(sel.value);
}
$('rivalPlayer').addEventListener('change',e=>loadModel(e.target.value));
$('rivalFormat').addEventListener('change',()=>{if($('rivalPlayer').value)loadModel($('rivalPlayer').value)});
$('rivalStart').addEventListener('click',()=>{
 if(!model||model.count<30||!modelPlayer)return;
 const best=Number($('rivalLegs').value);
 location.href='ai-rival-501.html?player='+encodeURIComponent(modelPlayer.id)+'&format='+encodeURIComponent($('rivalFormat').value)+'&legs='+encodeURIComponent(best);
});

function throwScore(){
 if(!game||game.finished)return;
 const raw=$('rivalInput').value.trim(),n=Number(raw);
 if(raw===''||!Number.isInteger(n)||n<0||n>180){$('rivalStatus').textContent='Skriv en score mellom 0 og 180.';return}
 const before=game.human,rest=before-n;
 if(rest<0||rest===1){game.history.push(snapshot());log('Du: bust ('+n+')');}
 else if(rest===0){
  const darts=Number($('rivalDarts').value);
  if(!scoreIsPossibleCheckout(before)||(darts===1&&!(before===50||(before<=40&&before%2===0)))||(darts===2&&before>110)){$('rivalStatus').textContent='Ugyldig dobbel-ut med '+darts+' piler fra '+before+'.';return}
  game.history.push(snapshot());game.human=0;log('Du: checkout '+n);winLeg('human',darts);
  $('rivalInput').value='';render();return;
 }else{game.history.push(snapshot());game.human=rest;log('Du: '+n+' ('+before+' → '+rest+')')}
 $('rivalInput').value='';
 if(!game.finished){game.active='bot';botTurn()}else render();
}
$('rivalThrow').onclick=throwScore;
$('rivalInput').addEventListener('keydown',e=>{if(e.key==='Enter')throwScore()});
$('rivalUndo').onclick=()=>{if(!game?.history.length)return;const s=game.history.pop();restore(s)};
init().catch(e=>notice('Kunne ikke starte AI Rival: '+e.message));
})();