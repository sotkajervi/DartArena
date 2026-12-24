/* Local Head-to-Head UI. No camera, Supabase or remote calls. */
(function(){
'use strict';
const E=window.DartArenaLocalH2HEngine;
const B=window.DartArenaBotEngine;
const FX=window.DartArenaFXLive;
const BOT_SESSION_KEY='dartarena-local-h2h-bot-session-v1';
const ADAPT_KEY='dartarena-bot-adaptive-v1';
const BOT_PERSONAS={
  steady:['Clockwork','The Metronome','Iron Mike'],
  erratic:['Wildcard','Chaos Engine','Boom or Bust'],
  scorer:['Triple Threat','Maximum Max','T20 Titan'],
  finisher:['The Closer','Double Trouble','Deadeye'],
  adaptive:['Nemesis','Chameleon','Evolver']
};
const $=id=>document.getElementById(id);
if(!E||!$('localSetupForm'))return;
const simulation=document.body.dataset.seerSimulation==='true';
 const KEY='dartarena-local-h2h-state-v1';
let state=null,pendingCheckout=null,editingIndex=null,betweenTimer=null,botTimer=null,coinBusy=false,
  botConfig=null,botRecorded=false,message='Skriv score og trykk Enter.',isError=false;
let fx=null,fxMatchId=null;
let seerLive=null;
const didoField=document.getElementById('localDidoField'),didoToggle=document.getElementById('localDido');
const ui={
  setup:$('localSetup'),setupForm:$('localSetupForm'),setupError:$('localSetupError'),
  name1:$('localName1'),name2:$('localName2'),format:$('localFormat'),bestOf:$('localBestOf'),
  opponentType:$('localOpponentType'),opponentField:$('localHumanOpponentField'),opponentLabel:$('localOpponentCardLabel'),
  botSettings:$('localBotSettings'),botMode:$('localBotMode'),botAverage:$('localBotAverage'),
  botProfile:$('localBotProfile'),botName:$('localBotName'),botHint:$('localBotHint'),
  mode:$('localMode'),setsField:$('localSetsField'),bestOfSets:$('localBestOfSets'),starter:$('localStarter'),
  game:$('localGame'),scoreForm:$('localScoreForm'),score:$('localScoreInput'),
  keypad:$('localMobileKeypad'),statsOpen:$('localStatsOpen'),statsClose:$('localStatsClose'),
  statsPanel:$('localStatsPanel'),statsBackdrop:$('localStatsBackdrop'),
  submit:$('localSubmit'),bust:$('localBust'),turn:$('localTurn'),
  between:$('localBetween'),finished:$('localFinished'),checkout:$('localCheckout'),
  checkoutForm:$('localCheckoutForm'),checkoutDarts:$('localCheckoutDarts'),checkoutTitle:$('localCheckoutTitle'),
  checkoutText:$('localCheckoutText'),checkoutChoices:$('localCheckoutChoices'),history:$('localHistory'),message:$('localMessage'),
  correction:$('localCorrectionModal'),correctionForm:$('localCorrectionForm'),
  correctionScore:$('localCorrectionScore'),correctionTitle:$('localCorrectionTitle'),
  correctionContext:$('localCorrectionContext'),correctionError:$('localCorrectionError'),
  correctionCheckout:$('localCorrectionCheckout'),correctionDarts:$('localCorrectionDarts')
};
const doubleInLabel=document.createElement('label');
doubleInLabel.className='field ai-rival-double-in';doubleInLabel.style.cssText='display:flex;gap:9px;align-items:center;margin:10px 0';
doubleInLabel.innerHTML='<input id="localDoubleIn" type="checkbox"> Første tellende pil traff dobbel (DOUBLE IN)';
doubleInLabel.hidden=true;doubleInLabel.style.display='none';ui.scoreForm.prepend(doubleInLabel);
const doubleInCheck=$('localDoubleIn');
function updateDido(){if(!didoField||!didoToggle)return;didoField.hidden=ui.format.value!=='301'||ui.opponentType.value==='bot';didoToggle.disabled=didoField.hidden}
ui.format.addEventListener('change',updateDido);ui.opponentType.addEventListener('change',updateDido);updateDido();
if(!simulation)window.DartArenaLocalNameHistory?.attach(['localName1','localName2']);
function showMessage(text,error=false){message=text;isError=error;ui.message.textContent=text;ui.message.classList.toggle('is-error',error)}
function safeSave(){
  if(simulation)return;
  try{
    if(state)localStorage.setItem(KEY,JSON.stringify(state));else localStorage.removeItem(KEY);
    if(state&&botConfig)localStorage.setItem(BOT_SESSION_KEY,JSON.stringify({id:state.id,config:botConfig,recorded:botRecorded}));
    else localStorage.removeItem(BOT_SESSION_KEY);
    // Persist a finished game before rendering the result screen.
    if(state?.status==='finished')window.DartArenaH2HHistory?.save(state,botConfig);
  }catch{showMessage('Kampen kjører, men kunne ikke lagres i denne nettleseren.',true)}
  window.dispatchEvent(new Event('dartarena:practice-save'));
}
function readAdaptive(){
  try{
    const data=JSON.parse(localStorage.getItem(ADAPT_KEY)||'null');
    return {level:Math.max(20,Math.min(120,Number(data?.level)||55)),games:Math.max(0,Number(data?.games)||0)};
  }catch{return {level:55,games:0}}
}
let botNameContext=null;
function updateBotNames(){
  const context=ui.botMode.value==='adaptive'?'adaptive':ui.botProfile.value;
  const names=BOT_PERSONAS[context]||BOT_PERSONAS.steady;
  if(context===botNameContext&&ui.botName.options.length===names.length)return;
  const previous=ui.botName.value;
  const savedName=botConfig?.mode===ui.botMode.value&&
    (botConfig.mode==='adaptive'||botConfig.profile===ui.botProfile.value)
      ?botConfig.name:null;
  ui.botName.replaceChildren();
  for(const name of names){
    const option=document.createElement('option');
    option.value=name;
    option.textContent=name;
    ui.botName.appendChild(option);
  }
  ui.botName.value=names.includes(previous)?previous:
    names.includes(savedName)?savedName:names[0];
  botNameContext=context;
}
function updateBotFields(){
  const selected=ui.opponentType.value==='bot';
  ui.opponentField.hidden=selected;ui.name2.disabled=selected;ui.name2.required=!selected;
  ui.botSettings.hidden=!selected;
  for(const element of [ui.botMode,ui.botAverage,ui.botProfile,ui.botName])element.disabled=!selected;
  ui.starter.options[1].textContent=selected?'Bot':'Spiller 2';
  if(!selected)return;
  updateBotNames();
  const adaptive=readAdaptive();
  ui.botHint.textContent=ui.botMode.value==='adaptive'
    ?adaptive.games?'Adaptive AI: nivå '+adaptive.level.toFixed(1)+' etter '+adaptive.games+' kamper. Justeres mellom kampene. Botnavnet endrer ikke styrken.':
      'Adaptive AI starter på valgt nivå og lærer mellom fullførte kamper. Botnavnet endrer ikke styrken.'
    :'Standard: valgt snitt er et langsiktig mål. Velg et botnavn for spillestilen.';
}
ui.opponentType.addEventListener('change',updateBotFields);
ui.botMode.addEventListener('change',updateBotFields);
ui.botProfile.addEventListener('change',updateBotFields);
const mobileMatch=window.matchMedia('(max-width: 700px)');
function isMobileView(){return mobileMatch.matches}
function canEnterHumanScore(){
  return state?.status==='playing'&&(!botConfig||state.turn===0)&&!pendingCheckout&&
    editingIndex===null&&ui.checkout.hidden&&ui.correction.hidden;
}
function focusScore(){
  if(window.DartArenaManualDarts?.isOpen())return;
  if(seerLive?.active()||isMobileView()||!canEnterHumanScore())return;
  const id=state.id;
  // A click on Registrer can change focus after submit; restore it after the event.
  setTimeout(()=>{
    if(window.DartArenaManualDarts?.isOpen()||seerLive?.active()||!state||state.id!==id||!canEnterHumanScore()||ui.scoreForm.hidden)return;
    ui.score.focus({preventScroll:true});ui.score.select();
  },0);
}
function closeStats(){
  document.body.classList.remove('local-stats-open');
  ui.statsBackdrop.hidden=true;
  ui.statsPanel.removeAttribute('role');
  ui.statsPanel.removeAttribute('aria-modal');
  ui.statsOpen.setAttribute('aria-expanded','false');
  if(isMobileView())ui.statsOpen.focus({preventScroll:true});
}
function openStats(){
  if(!state||!isMobileView()||!ui.checkout.hidden||!ui.correction.hidden)return;
  document.body.classList.add('local-stats-open');
  ui.statsBackdrop.hidden=false;
  ui.statsPanel.setAttribute('role','dialog');
  ui.statsPanel.setAttribute('aria-modal','true');
  ui.statsOpen.setAttribute('aria-expanded','true');
  ui.statsClose.focus({preventScroll:true});
}
function syncMobileControls(){
  // Keep PC keyboard-first behavior; suppress the system keyboard only in the
  // narrow layout where the in-page keypad is visible.
  ui.score.readOnly=isMobileView();
  ui.score.setAttribute('inputmode',isMobileView()?'none':'numeric');
  if(!isMobileView()&&document.body.classList.contains('local-stats-open'))closeStats();
}
ui.statsOpen.addEventListener('click',openStats);
ui.statsClose.addEventListener('click',closeStats);
ui.statsBackdrop.addEventListener('click',closeStats);
mobileMatch.addEventListener('change',syncMobileControls);
syncMobileControls();
ui.keypad.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(manualGuard?.blocked()||seerLive?.active()||!button||!state||state.status!=='playing'||pendingCheckout||editingIndex!==null||
     !ui.checkout.hidden||!ui.correction.hidden)return;
  const digit=button.dataset.keypadDigit,action=button.dataset.keypadAction;
  if(digit!==undefined){
    if(ui.score.value.length>=3)return;
    ui.score.value+=digit;
    showMessage('Score: '+ui.score.value);
  }else if(action==='delete'){
    ui.score.value=ui.score.value.slice(0,-1);
    showMessage(ui.score.value?'Score: '+ui.score.value:'Skriv score og trykk Enter.');
  }else if(action==='enter'){
    if(!ui.score.value.trim())registerEmptyBust();else ui.scoreForm.requestSubmit();
  }
});
function player(i){return state.players[i]}
function ensureFx(){
  if(!FX)return;
  if(!state){fx?.destroy();fx=null;fxMatchId=null;return}
  if(fx&&fxMatchId===state.id)return;
  fx?.destroy();fx=null;fxMatchId=null;
  try{
    fx=FX.createX01({matchId:state.id,level:'cinematic',
      effects:{...FX.DEFAULT_EFFECTS,neon_relay:false},
      startScore:Number(state.format),initialScores:{p1:state.scores[0],p2:state.scores[1]},
      slots:{p1:{score:'#localScore0',card:'#localPlayer0'},p2:{score:'#localScore1',card:'#localPlayer1'}}});
    fxMatchId=state.id;
  }catch(error){console.warn('Local FX could not initialize',error)}
}
window.addEventListener('pagehide',()=>{fx?.destroy();fx=null;fxMatchId=null});
function cancelBot(){if(botTimer!==null){clearTimeout(botTimer);botTimer=null}}
function scheduleBot(){
  if(botTimer!==null||!botConfig||!B||state?.status!=='playing'||state.turn!==1||
    pendingCheckout||editingIndex!==null)return;
  const id=state.id,set=state.currentSet,leg=state.leg,remaining=state.scores[1];
  botTimer=setTimeout(()=>{
    botTimer=null;
    if(!state||state.id!==id||state.status!=='playing'||state.turn!==1||
      state.currentSet!==set||state.leg!==leg||state.scores[1]!==remaining||
      pendingCheckout||editingIndex!==null)return;
    try{
      const outcome=B.visit(remaining,botConfig);
      const beforeFx=state;
      const updated=E.submit(state,outcome.score,{bust:outcome.bust,doubleConfirmed:outcome.checkout,darts:outcome.darts});
      const visit=updated.visits[updated.visits.length-1];visit.dartDetails=outcome.throws;
      state=updated;
      showMessage(visit.bust?'Bot: BUST.':visit.checkout?'Bot sjekket ut '+visit.score+' med '+visit.darts+' piler.':'Bot scoret '+visit.score+' poeng.');
      safeSave();render();
      fx?.acceptLocalTransition(beforeFx,state,'bot_visit');
    }catch(err){showMessage('Botfeil: '+(err?.message||String(err)),true)}
  },700);
}
function recordAdaptiveMatch(){
  if(simulation)return;
  if(!botConfig||botRecorded||state?.status!=='finished')return;
  botRecorded=true;
  if(botConfig.mode==='adaptive'){
    const saved=readAdaptive(),actual=E.stats(state,0).average;
    if(actual>0){
      try{localStorage.setItem(ADAPT_KEY,JSON.stringify({level:B.nextAdaptive(botConfig.average,actual),games:saved.games+1}))}catch{}
    }
  }
  safeSave();
}
function scheduleBetween(){
  clearTimeout(betweenTimer);betweenTimer=null;
  if(state?.status!=='between')return;
  // Advance automatically after a brief result transition, without clicking.
  const matchId=state.id,leg=state.leg,setNo=state.currentSet;
  betweenTimer=setTimeout(()=>{
    betweenTimer=null;
    if(state?.status!=='between'||state.id!==matchId||state.leg!==leg||state.currentSet!==setNo)return;
    commit(()=>E.nextLeg(state),'Neste '+(state.betweenType==='set'?'sett':'leg')+' startet.');
  },1200);
}
function updateSetsField(){ui.setsField.hidden=ui.mode.value!=='sets';}
ui.mode.addEventListener('change',updateSetsField);
updateSetsField();
function statValue(id,value){$(id).textContent=String(value)}
const manualGuard=window.DartArenaManualLegGuard?.create(()=>{
  ui.scoreForm.inert=ui.keypad.inert=false;
  window.DartArenaManualDarts?.sync();
  focusScore();
});
function render(){
  manualGuard?.observe(state);
  ui.scoreForm.inert=ui.keypad.inert=manualGuard?.blocked();
  renderSeer();
  window.DartArenaManualDarts?.sync();
  ui.setup.hidden=!!state;ui.game.hidden=!state;
  document.body.classList.toggle('local-match-active',!!state);
  document.body.classList.toggle('local-match-finished',state?.status==='finished');
  if(!state){seerLive?.sync();ensureFx();window.DartArenaLocalResults?.syncX01(null,newMatch);return;}
  ensureFx();
  ui.opponentLabel.textContent=botConfig?'BOT':'SPILLER 2';
  statValue('localFormatLabel',state.doubleIn?'301 DI/DO':state.format);
  $('localSetLabel').hidden=state.mode!=='sets';
  statValue('localSetLabel','Set '+state.currentSet);
  statValue('localLegLabel','Leg '+state.leg);
  statValue('localBestLabel',state.mode==='sets'?'Best av '+state.bestOfSets+' sets · '+state.bestOf+' legs':'Best av '+state.bestOf+' legs');
  $('localUndo').disabled=!state.undo?.length;
  // Reuse the exact X01 statistics calculation from online Head-to-Head.
  // Local visits are adapted in memory; nothing is uploaded to Supabase.
  const onlineThrows=state.visits.map(v=>({
    player_id:v.player,score:v.score,is_checkout:v.checkout,
    darts_used:v.darts,set_no:v.set||1,leg_no:v.leg
  }));
  for(let i=0;i<2;i++){
    const st=window.DartArenaX01Stats.statsFor(onlineThrows,i);
    const active=state.status==='playing'&&state.turn===i;
    const card=$('localPlayer'+i);
    // Online X01 puts the original match starter in the left player card.
    card.style.order=i===state.firstStarter?0:1;
    card.classList.toggle('active',active);
    card.classList.toggle('winner',state.status==='finished'&&state.winner===i);
    statValue('localPlayerName'+i,player(i));
    statValue('localScore'+i,state.scores[i]);
    statValue('localLegs'+i,state.legs[i]);
    $('localSetsWrap'+i).hidden=state.mode!=='sets';
    statValue('localSets'+i,state.sets[i]);
    $('localStarterMarker'+i).hidden=state.status!=='playing'||state.starter!==i;
    // Match the online live-darts counter: current leg only, 3 darts per
    // ordinary visit and the actual number used for a winning checkout.
    const currentLegDarts=onlineThrows.filter(v=>v.player_id===i&&v.set_no===state.currentSet&&v.leg_no===state.leg)
      .reduce((sum,v)=>sum+window.DartArenaX01Stats.dartsFor(v),0);
    statValue('localDarts'+i,currentLegDarts);
    statValue('localAverage'+i,onlineThrows.some(v=>v.player_id===i)?st.avg.toFixed(2):'–');
    statValue('localStatsName'+i,player(i));
    statValue('localStatsName'+i+'b',player(i));
    statValue('localStatAvg'+i,st.avg.toFixed(2));
    statValue('localStatFirst9'+i,st.first9.toFixed(2));
    statValue('localStatCheckout'+i,st.high||'–');
    statValue('localStatFastest'+i,st.fast?st.fast+' piler':'–');
    statValue('localStat100'+i,st.c100);
    statValue('localStat140'+i,st.c140);
    statValue('localStat170'+i,st.c170);
    statValue('localStat180'+i,st.c180);
  }
  const playing=state.status==='playing';
  const humanTurn=playing&&(!botConfig||state.turn===0);
  const opening=humanTurn&&state.doubleIn&&!state.entered[state.turn];doubleInLabel.hidden=!opening;doubleInLabel.style.display=opening?'flex':'none';
  ui.scoreForm.hidden=!humanTurn;ui.keypad.hidden=!humanTurn;
  ui.bust.disabled=!humanTurn;ui.submit.disabled=!humanTurn;ui.score.disabled=!humanTurn;
  ui.between.hidden=state.status!=='between';ui.finished.hidden=state.status!=='finished';
  if(playing)ui.turn.textContent=player(state.turn)+(botConfig&&state.turn===1?' tenker…':' kaster')+' · '+state.scores[state.turn]+' igjen';
  else if(state.status==='between'){
    const last=state.visits[state.visits.length-1];
    ui.turn.textContent='Leg '+state.leg+' ferdig';
    const setWon=state.betweenType==='set';
    statValue('localBetweenTitle',player(last.player)+' vant '+(setWon?'sett '+state.currentSet:'leg '+state.leg));
    const nextStarter=E.legStarter(state,setWon?state.currentSet+1:state.currentSet,setWon?1:state.leg+1);
    statValue('localBetweenText',player(nextStarter)+' starter neste '+(setWon?'sett':'leg')+'.');
    $('localNextLeg').textContent='Start neste '+(setWon?'sett':'leg');
  }else{
    ui.turn.textContent='Kampen er ferdig';
    statValue('localWinnerText',player(state.winner)+' vant!');
    statValue('localFinalText',state.mode==='sets'?(state.sets[0]+' – '+state.sets[1]+' i sets · '+state.format+' · best av '+state.bestOfSets+' sets'):(state.legs[0]+' – '+state.legs[1]+' i legs · '+state.format+' · best av '+state.bestOf));
  }
  showMessage(message,isError);
  scheduleBetween();
  renderCorrections();
  ui.history.replaceChildren();
  if(!state.visits.length){
    const empty=document.createElement('p');
    empty.className='muted compact';empty.textContent='Ingen kast registrert ennå.';
    ui.history.append(empty);
  }else{
    for(const visit of state.visits.slice(-14).reverse()){
      const row=document.createElement('div');row.className='local-history-row';
      const title=document.createElement('strong'),score=document.createElement('strong'),detail=document.createElement('span');
      title.textContent=player(visit.player);
      score.textContent=visit.bust?'BUST':visit.score+' poeng';
      detail.textContent='Leg '+visit.leg+' · '+(visit.checkout?'Utsjekk med '+visit.darts+' pil'+(visit.darts!==1?'er':''):visit.remaining+' igjen');
      if(botConfig&&visit.player===1&&Array.isArray(visit.dartDetails))detail.textContent+=' · '+visit.dartDetails.map(d=>d.hit).join(' + ');
      row.append(title,score,detail);ui.history.append(row);
    }
  }
  if(state.status==='finished'){
    cancelBot();recordAdaptiveMatch();
    // Idempotent history writer: repeated renders and reloading must not duplicate a match.
    try{
      const result=window.DartArenaH2HHistory?.save(state,botConfig);
      if(!window.DartArenaH2HHistory||result?.reason==='storage')
        showMessage('Kampen er ferdig, men historikken kunne ikke lagres her. Oppdater siden.',true);
    }catch(error){
      console.warn('Kunne ikke arkivere lokal Head-to-Head-kamp',error);
      showMessage('Kampen er ferdig, men historikken kunne ikke lagres her. Oppdater siden.',true);
    }
    if(document.body.classList.contains('local-stats-open'))closeStats();
  }
  window.DartArenaLocalResults?.syncX01(state,newMatch);
  seerLive?.sync();window.DartArenaManualDarts?.sync();
  if(humanTurn)focusScore();
  else if(playing)scheduleBot();
}
function renderCorrections(){
  if(!state)return;
  const active=state.status==='playing';
  for(let playerIndex=0;playerIndex<2;playerIndex++){
    const host=$('localThrows'+playerIndex);
    const name=$('localThrowsName'+playerIndex);
    name.textContent=state.players[playerIndex];
    host.replaceChildren();
    const recent=state.visits.map((visit,index)=>({visit,index}))
      .filter(({visit})=>visit.player===playerIndex&&visit.leg===state.leg&&(visit.set||1)===state.currentSet)
      .slice(-3);
    const editable=new Set(E.editableIndices(state,playerIndex));
    if(!recent.length){
      const empty=document.createElement('span');
      empty.className='local-throw-empty';empty.textContent='Ingen kast ennå';
      host.appendChild(empty);continue;
    }
    for(const item of recent){
      const isEditable=active&&editable.has(item.index)&&!(botConfig&&playerIndex===1);
      const chip=document.createElement(isEditable?'button':'span');
      chip.className='local-throw-chip'+(isEditable?' editable':'');
      chip.textContent=item.visit.checkout?item.visit.score+' ('+item.visit.darts+'p)':
        item.visit.bust?'BUST':String(item.visit.score);
      if(isEditable){
        chip.type='button';
        chip.title='Korriger score for '+state.players[playerIndex];
        chip.setAttribute('aria-label','Korriger kast '+chip.textContent+' for '+state.players[playerIndex]);
        const icon=document.createElement('span');
        icon.className='local-throw-edit-icon';icon.textContent='✎';icon.setAttribute('aria-hidden','true');
        chip.appendChild(icon);
        chip.addEventListener('click',()=>openCorrection(item.index));
      }
      host.appendChild(chip);
    }
  }
}
function closeCorrection(){
  editingIndex=null;
  ui.correction.hidden=true;
  ui.correctionCheckout.hidden=true;
  ui.correctionError.hidden=true;
  seerLive?.finishCorrection?.(state);
  focusScore();
  scheduleBot();
}
function openCorrection(index){
  if(!state||state.status!=='playing')return;
  const visit=state.visits[index];
  if(!visit||!E.editableIndices(state,visit.player).includes(index))return;
  if(seerLive?.beginCorrection?.(state)===false){
    showMessage(window.DartArenaI18n?.getLanguage?.()==='en'?'Finish the current SEER visit before editing.':'Fullfør pågående SEER-runde før du korrigerer.',true);
    return;
  }
  cancelBot();
  editingIndex=index;
  ui.correctionTitle.textContent='Korriger kast';
  ui.correctionContext.textContent=state.players[visit.player]+' · leg '+visit.leg+' · tidligere '+(visit.bust?'BUST':visit.score+' poeng');
  ui.correctionScore.value=String(visit.score);
  ui.correction.hidden=false;
  ui.correctionError.hidden=true;
  updateCorrectionCheckout();
  ui.correctionScore.focus();
  ui.correctionScore.select();
}
function updateCorrectionCheckout(){
  ui.correctionCheckout.hidden=true;
  if(editingIndex===null||!state)return;
  const visit=state.visits[editingIndex];
  const previous=state.visits.slice(0,editingIndex).filter(v=>v.player===visit.player&&v.leg===visit.leg&&(v.set||1)===(visit.set||1));
  const remainingBefore=previous.length?previous[previous.length-1].remaining:state.format;
  const value=Number(ui.correctionScore.value);
  if(ui.correctionScore.value.trim()===''||!Number.isInteger(value)||value!==remainingBefore)return;
  const valid=E.checkoutOptions(value);
  if(!valid.length||editingIndex!==state.visits.length-1)return;
  const select=ui.correctionDarts;select.replaceChildren();
  for(const dartCount of valid){
    const option=document.createElement('option');option.value=String(dartCount);
    option.textContent=dartCount+' pil'+(dartCount===1?'':'er');select.appendChild(option);
  }
  select.value=String(valid[valid.length-1]);
  ui.correctionCheckout.hidden=false;
}
function commit(fn,msg,fxAction=null){
  cancelBot();
  try{
    const beforeFx=state;
    state=fn();
    pendingCheckout=null;
    ui.checkout.hidden=true;
    editingIndex=null;
    ui.correction.hidden=true;
    ui.score.value='';doubleInCheck.checked=false;
    showMessage(msg||'Score registrert.');
    safeSave();render();
    if(fxAction==='submit')fx?.acceptLocalTransition(beforeFx,state,'submit');
    else fx?.syncSnapshot({p1:state.scores[0],p2:state.scores[1]},{resetEffects:true});
  }catch(e){showMessage(e?.message||'Ugyldig registrering.',true)}
}
function closeCheckout(){
  pendingCheckout=null;
  ui.checkout.hidden=true;
  focusScore();
}
function openCheckout(score){
  resetSeer();
  const available=E.checkoutOptions(score);
  if(!available.length){
    showMessage('Dette er ikke en mulig utsjekk. Bruk BUST hvis turen ble ugyldig.',true);
    return;
  }
  pendingCheckout={score,player:state.turn};
  ui.checkoutTitle.textContent='Utsjekk: '+score+' poeng';
  ui.checkoutText.textContent=player(state.turn)+': bekreft at siste pil traff en dobbel.';
  ui.checkoutDarts.replaceChildren();
  ui.checkoutChoices.replaceChildren();
  for(const darts of available){
    const option=document.createElement('option');
    option.value=String(darts);
    option.textContent=darts+' pil'+(darts===1?'':'er');
    ui.checkoutDarts.appendChild(option);
    const button=document.createElement('button');button.type='button';
    button.textContent=String(darts);button.className='primary';
    button.title=darts+' '+(darts===1?'pil':'piler');
    button.addEventListener('click',()=>finishCheckoutDarts(darts));
    ui.checkoutChoices.appendChild(button);
  }
  ui.checkoutDarts.value=String(available[available.length-1]);
  ui.checkout.hidden=false;ui.checkoutDarts.focus();
}
function finishCheckoutDarts(darts){
  if(!pendingCheckout||!E.checkoutOptions(pendingCheckout.score).includes(darts))return;
  ui.checkoutDarts.value=String(darts);
  ui.checkoutForm.requestSubmit();
}
document.addEventListener('keydown',event=>{
  if(ui.checkout.hidden||!['1','2','3'].includes(event.key))return;
  event.preventDefault();event.stopImmediatePropagation();
  finishCheckoutDarts(Number(event.key));
},true);
ui.setupForm.addEventListener('submit',async event=>{
  event.preventDefault();
  if(coinBusy)return;
  try{
    const useCoin=ui.starter.value==='coin';
    if(useCoin&&!window.DartArenaLocalCoin)throw Error('Myntkastet er ikke tilgjengelig. Oppdater siden.');
    const starter=useCoin?window.DartArenaLocalCoin.winner():Number(ui.starter.value);
    if(![0,1].includes(starter))throw Error('Velg hvem som starter første leg.');
    const selectedBot=!simulation&&ui.opponentType.value==='bot';
    const profile=ui.botProfile.value,botMode=ui.botMode.value,level=Number(ui.botAverage.value);
    if(selectedBot&&(!B||!B.profiles.includes(profile)||!['standard','adaptive'].includes(botMode)||
      !Number.isInteger(level)||level<20||level>120))throw Error('Velg botnivå 20–120 og en gyldig spillestil.');
    const adaptive=readAdaptive();
    const selectedLevel=selectedBot&&botMode==='adaptive'&&adaptive.games?adaptive.level:level;
    const context=botMode==='adaptive'?'adaptive':profile;
    const persona=ui.botName.value;
    if(selectedBot&&!BOT_PERSONAS[context]?.includes(persona))throw Error('Velg et botnavn fra listen.');
    const opponent=selectedBot?persona+' BOT ('+Math.round(selectedLevel)+')':ui.name2.value;
    const created=E.setup({name1:ui.name1.value,name2:opponent,
      format:simulation?501:ui.format.value,mode:ui.mode.value,bestOf:ui.bestOf.value,
      bestOfSets:ui.bestOfSets.value,starter,doubleIn:!simulation&&!selectedBot&&ui.format.value==='301'&&didoToggle?.checked===true});
    let coinAnimationFailed=false;
    if(useCoin){
      coinBusy=true;
      const startButton=ui.setupForm.querySelector('button[type="submit"]');
      if(startButton)startButton.disabled=true;
      try{
        const result=await window.DartArenaLocalCoin.animate(created.players,starter);
        coinAnimationFailed=result.animationFailed;
      }finally{
        coinBusy=false;
        if(startButton)startButton.disabled=false;
      }
    }
    cancelBot();
    state=created;botRecorded=false;
    botConfig=selectedBot?{mode:botMode,profile,name:persona,average:selectedLevel,format:state.format,
      sigma:B.calibrate(selectedLevel,profile,state.format)}:null;
    if(!simulation)window.DartArenaLocalNameHistory?.remember(selectedBot?[state.players[0]]:state.players);
    ui.setupError.hidden=true;
    message=(useCoin?(coinAnimationFailed?'Myntkast trukket, men animasjonen kunne ikke vises. ':''):'')+
      created.players[starter]+' starter første leg.';
    isError=false;
    safeSave();render();
    seerLive?.startSelected();
  }catch(e){ui.setupError.textContent=e.message;ui.setupError.hidden=false}
});
const manualDartPicker=window.DartArenaManualDarts?.mount({
  input:ui.score,context:()=>!manualGuard?.blocked()&&!seerLive?.active()&&canEnterHumanScore()&&!ui.scoreForm.hidden?{token:state,rest:state.scores[state.turn],opening:state.doubleIn===true&&state.entered[state.turn]!==true}:null,
  submit(ctx,p){if(manualGuard?.blocked()||state!==ctx.token||seerLive?.active()||!canEnterHumanScore())return false;
    commit(()=>E.submit(state,p.score,p.options),p.kind==='bust'?'BUST':p.kind==='checkout'?'Checkout '+p.score:'Registrert: '+p.score+' poeng.','submit');
    return state!==ctx.token;
  }
});
function registerEmptyBust(){
  if(manualGuard?.blocked())return;
  if(seerLive?.active()||!canEnterHumanScore()||ui.scoreForm.hidden||ui.score.disabled||window.DartArenaManualDarts?.isOpen()||window.DartArenaDialog?.isOpen?.())return;
  $('localBust').click();
}
ui.score.addEventListener('keydown',event=>{
  if(event.key!=='Enter'||event.isComposing)return;
  if(event.repeat){event.preventDefault();return}
  if(!ui.score.value.trim()&&!event.ctrlKey&&!event.altKey&&!event.metaKey){
    event.preventDefault();event.stopPropagation();registerEmptyBust();
  }
});
ui.scoreForm.addEventListener('submit',event=>{
  event.preventDefault();
  if(manualGuard?.blocked()||seerLive?.active()||!state||state.status!=='playing'||pendingCheckout||(botConfig&&state.turn===1))return;
  const raw=ui.score.value.trim();
  if(!raw){showMessage('Skriv en score fra 0 til 180.',true);return}
  const value=Number(raw);
  if(!Number.isInteger(value)||value<0||value>180){showMessage('Scoren må være fra 0 til 180.',true);return}
  if(state.doubleIn&&!state.entered[state.turn]&&value>0&&!doubleInCheck.checked){showMessage('301 Double In: Bekreft første tellende dobbel, eller registrer 0.',true);return}
  if(value===state.scores[state.turn]){openCheckout(value);return}
  const p=state.turn,old=state.scores[p];
  const isBust=value>old||old-value===1;
  commit(()=>E.submit(state,value,{doubleInConfirmed:doubleInCheck.checked}),isBust?'BUST – '+player(p)+' beholder '+old+'.':'Registrert: '+value+' poeng.','submit');
});
// Keyboard-first scoring: after a mouse click elsewhere, the first digit
// redirects typing to the score field. Enter then submits the same form.
document.addEventListener('keydown',event=>{
  if(manualGuard?.blocked()||window.DartArenaManualDarts?.isOpen()||seerLive?.active()||event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey||
      event.isComposing||!state||state.status!=='playing'||
      pendingCheckout||editingIndex!==null||!ui.checkout.hidden||!ui.correction.hidden||
      (botConfig&&state.turn===1))return;
  const target=event.target;
  if(target===ui.score)return;
  if(target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target?.tagName))return;
  if(event.key>='0'&&event.key<='9'&&event.key.length===1){
    event.preventDefault();
    ui.score.value=event.key;
    ui.score.focus({preventScroll:true});
    ui.score.setSelectionRange(ui.score.value.length,ui.score.value.length);
  }
});
$('localBust').addEventListener('click',()=>{
  if(manualGuard?.blocked()||seerLive?.active()||!state||state.status!=='playing'||(botConfig&&state.turn===1))return;
  const name=player(state.turn);
  commit(()=>E.bust(state),'BUST for '+name+'.');
});

ui.correctionScore.addEventListener('input',()=>{ui.correctionError.hidden=true;updateCorrectionCheckout()});
ui.correctionForm.addEventListener('submit',event=>{
  event.preventDefault();
  if(!state||editingIndex===null)return;
  const index=editingIndex,score=ui.correctionScore.value.trim();
  const darts=ui.correctionCheckout.hidden?null:Number(ui.correctionDarts.value);
  try{
    cancelBot();
    const next=E.correctVisit(state,index,score,darts);
    state=next;
    editingIndex=null;ui.correction.hidden=true;
    ui.score.value='';
    seerLive?.finishCorrection?.(state);
    showMessage('Kast korrigert til '+score+' poeng.');
    safeSave();render();
    fx?.syncSnapshot({p1:state.scores[0],p2:state.scores[1]},{resetEffects:true});
  }catch(e){
    ui.correctionError.textContent=e?.message||'Korrigeringen kunne ikke lagres.';
    ui.correctionError.hidden=false;
  }
});
$('localCorrectionCancel').addEventListener('click',closeCorrection);
$('localUndo').addEventListener('click',()=>{
  if(!state?.undo?.length)return;
  commit(()=>E.undo(state),'Siste registrering angret.');
});
$('localNextLeg').addEventListener('click',()=>commit(()=>E.nextLeg(state),'Neste leg startet.'));
ui.checkoutForm.addEventListener('submit',event=>{
  event.preventDefault();
  if(!pendingCheckout||!state||state.turn!==pendingCheckout.player)return closeCheckout();
  const score=pendingCheckout.score,darts=Number(ui.checkoutDarts.value),name=player(state.turn);
  commit(()=>E.submit(state,score,{doubleConfirmed:true,darts,doubleInConfirmed:doubleInCheck.checked}),name+' sjekket ut '+score+' med '+darts+' pil'+(darts===1?'':'er')+'.','submit');
});
$('localCheckoutCancel').addEventListener('click',closeCheckout);
$('localCheckoutBust').addEventListener('click',()=>{
  if(!pendingCheckout||!state)return closeCheckout();
  const score=pendingCheckout.score,name=player(state.turn);
  commit(()=>E.submit(state,score,{bust:true}),'BUST for '+name+'.','submit');
});
async function newMatch(){
  if(state&&state.status!=='finished'){
    const confirmed=await window.DartArenaDialog.confirm('Avslutte denne lokale kampen? Resultatet kan ikke gjenopprettes etterpå.',{
      title:'Starte ny kamp?',
      confirmText:'Start ny kamp',cancelText:'Fortsett kampen'
    });
    if(!confirmed)return;
  }
  seerLive?.stop();
  clearTimeout(betweenTimer);betweenTimer=null;
  cancelBot();
  const oldPlayers=state?.players||[],wasBot=!!botConfig;
  closeStats();
  state=null;botConfig=null;botRecorded=false;pendingCheckout=null;editingIndex=null;
  ui.checkout.hidden=true;ui.correction.hidden=true;
  ui.name1.value=oldPlayers[0]||'';ui.name2.value=wasBot?'':oldPlayers[1]||'';
  ui.opponentType.value=wasBot?'bot':'human';updateBotFields();
  safeSave();render();seerLive?.resetSetup();ui.name1.focus();
}
$('localNewMatch').addEventListener('click',newMatch);
$('localPlayAgain').addEventListener('click',newMatch);
document.addEventListener('keydown',event=>{if(event.key==='Escape'){
  if(document.body.classList.contains('local-stats-open')){event.preventDefault();closeStats()}
  else if(!ui.correction.hidden){event.preventDefault();closeCorrection()}
  else if(!ui.checkout.hidden){event.preventDefault();closeCheckout()}
}});
if(!simulation){try{state=E.restore(JSON.parse(localStorage.getItem(KEY)||'null'))}catch{state=null}}
if(state){
  try{
    const saved=JSON.parse(localStorage.getItem(BOT_SESSION_KEY)||'null');
    if(saved?.id===state.id&&saved.config&&B?.profiles.includes(saved.config.profile)&&
      ['adaptive','standard'].includes(saved.config.mode)&&Number(saved.config.sigma)>0){
      botConfig=saved.config;botRecorded=saved.recorded===true;
      ui.opponentType.value='bot';ui.botMode.value=botConfig.mode;
      ui.botProfile.value=botConfig.profile;ui.botAverage.value=String(Math.round(botConfig.average));
    }
  }catch{}
  if(!simulation)window.DartArenaLocalNameHistory?.remember(botConfig?[state.players[0]]:state.players);
  message='Lokal kamp gjenopprettet fra denne nettleseren.';isError=false;
}
let seerGuard=null,seerProposal=null,seerState=null,seerEpoch=0;
function resetSeer(){
 if(!seerGuard)return;
 seerGuard.manual();seerProposal=null;
 $('seerLocalConfirm').disabled=true;
 $('seerLocalStatus').textContent='Velg opptil tre piler.';
}
function renderSeer(){
 if(!seerGuard)return;
 $('seerLocalPanel').hidden=!state||state.status!=='playing'||!!botConfig;
 if(seerState!==state){resetSeer();seerState=state;for(let i=1;i<=3;i++)$('seerLocalDart'+i).value='';}
}
function bindSeer(){
 if(!simulation||!window.DartArenaSeerTurnGuard||!$('seerLocalPanel'))return;
 seerGuard=new window.DartArenaSeerTurnGuard();
 for(let i=1;i<=3;i++){
  const select=$('seerLocalDart'+i);
  for(const hit of ['', 'MISS','S25','D25',...Array.from({length:20},(_,n)=>n+1).flatMap(n=>['S'+n,'D'+n,'T'+n])]){
   const o=document.createElement('option');o.value=hit;o.textContent=hit||'—';select.append(o);
  }
  select.addEventListener('change',resetSeer);
 }
 $('seerLocalManual').addEventListener('click',()=>{resetSeer();ui.score.focus();});
 $('seerLocalPreview').addEventListener('click',()=>{
  if(!canEnterHumanScore())return;
  resetSeer();
  const epoch='simulation-'+(++seerEpoch);
  if(!seerGuard.begin(state,{sourceEpoch:epoch,boardClearConfirmed:true}))return;
  const observations=[];
  for(let i=1;i<=3;i++){
   const hit=$('seerLocalDart'+i).value;
   if(!hit)continue;
   const multiplier=({S:1,D:2,T:3})[hit[0]]||0,base=hit==='MISS'?0:Number(hit.slice(1));
   observations.push({darts:i,base_score:base,multiplier,score:base*multiplier,dx:10,dy:10});
  }
  seerGuard.receive(state,{sourceEpoch:epoch,throwId:epoch+'-frame',observations});
  seerProposal=seerGuard.proposal(state);
  $('seerLocalConfirm').disabled=seerProposal.status!=='ready';
  $('seerLocalStatus').textContent=seerProposal.status==='ready'?
   (seerProposal.kind==='bust'?'BUST':seerProposal.kind==='checkout'?'Utsjekk: '+seerProposal.score+' ('+seerProposal.darts+' piler)':seerProposal.score+' poeng') :
   'Ikke klar: '+seerProposal.reason;
 });
 $('seerLocalConfirm').addEventListener('click',()=>{
  if(!canEnterHumanScore()||!seerProposal)return;
  try{
   const proposal=seerProposal,next=seerGuard.confirm(state,proposal,E);
   resetSeer();
   if(next)commit(()=>next,proposal.kind==='bust'?'SEER: BUST':'SEER: '+proposal.score+' poeng.','submit');
  }catch(e){resetSeer();showMessage(e?.message||'SEER-feil',true);}
 });
}

if(!simulation&&!state&&/(?:[?&])opponent=bot(?:&|$)/.test(window.location?.search||''))ui.opponentType.value='bot';
updateBotFields();
bindSeer();
render();
if(!simulation&&$('seer501Setup'))window.addEventListener('DOMContentLoaded',()=>{
  if(!window.DartArenaSeerLive501||!window.DartArenaSeerAccount)return;
  seerLive=window.DartArenaSeerLive501.mount({
    setup:$('seer501Setup'),panel:$('seer501Panel'),format:ui.format,
    context:()=>canEnterHumanScore()&&window.DartArenaSeerLive501.supportsMatch(state)&&!ui.score.value.trim()?state:null,
    current:()=>state,
    manual:(enabled)=>{if(!state)return;const human=state.status==='playing'&&(!botConfig||state.turn===0);ui.scoreForm.hidden=!human||!enabled;ui.keypad.hidden=!human||!enabled;ui.score.disabled=!human||!enabled;ui.submit.disabled=!human||!enabled;ui.bust.disabled=!human||!enabled;},
    engine:E,
    submit(expected,p,hits,feedbackRef=null){
      if(state!==expected||!canEnterHumanScore())return false;
      const next=E.submit(state,p.score,p.options);
      next.visits.at(-1).seerHits=hits.slice(0,p.darts);
      if(Number.isSafeInteger(feedbackRef)&&feedbackRef>0)next.visits.at(-1).seerFeedbackRef=feedbackRef;
      commit(()=>next,p.kind==='bust'?'SEER: BUST':'SEER: '+p.score+' poeng.','submit');
      return state===next;
    },
    correct(expected,index,p,hits){
      if(state!==expected||state.status!=='playing')return false;
      const old=state.visits[index];
      if(!old?.seerHits||!E.editableIndices(state,old.player).includes(index))return false;
      // Existing replay protects later visits; do not rewrite completed legs.
      if(p.kind==='checkout'||p.kind==='bust')throw Error('Bruk Angre / manuell korrigering for endret utsjekk eller bust.');
      if(state.doubleIn&&!!old.doubleInConfirmed!==!!p.options.doubleInConfirmed)throw Error('Endring av åpningsdobbel krever Angre / manuell registrering.');
      const next=E.correctVisit(state,index,p.score);
      next.visits[index].seerHits=hits.slice();
      // Preserve only an opaque local visit reference; capture data stays in the Owner helper.
      for(let i=0;i<next.visits.length;i++)if(Number.isSafeInteger(state.visits[i]?.seerFeedbackRef))next.visits[i].seerFeedbackRef=state.visits[i].seerFeedbackRef;
      for(let i=0;i<next.visits.length;i++)if(i!==index&&state.visits[i]?.seerHits)next.visits[i].seerHits=state.visits[i].seerHits.slice();
      for(let i=0;i<next.visits.length;i++)if(state.visits[i]?.dartDetails)next.visits[i].dartDetails=state.visits[i].dartDetails;
      commit(()=>next,'SEER: kast korrigert.');
      return state===next;
    }
  });
  seerLive.sync();
},{once:true});
})();
