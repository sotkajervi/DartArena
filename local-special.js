/* DartArena local special games: keyboard-first, optional Owner-only SEER. */
(function(){
'use strict';
const E=window.DartArenaLocalSpecial,$=id=>document.getElementById(id);
if(!E||!$('specialSetupForm'))return;
const KEY_PREFIX='dartarena-local-special-v1:',config={
 cricket:'Cricket',half_standard:'Half-It (Standard)',half_dartcounter:'Half-It (DartCounter)',
 sixty_one:'61',jdc:'JDC Challenge',chicago:'Chicago Style'
};
const requestedGame=new URLSearchParams(location.search).get('game');
const fixedGame=Object.hasOwn(config,requestedGame)?requestedGame:null;
let state=null,pending=[],selectedMult=1,editingIndex=null,message='',isError=false,nextTimer=null,cricketDisclosureInitialized=false,coinBusy=false;
let seerPanel=null,seerLocked=false,newGamePending=false;
const w=window,dom={
 setup:$('specialSetup'),game:$('specialGame'),mode:$('specialMode'),name1:$('specialSetupName1'),
 name2:$('specialSetupName2'),legs:$('specialLegs'),minutes:$('specialMinutes'),starter:$('specialStarter'),
 controls:$('specialControls'),submit:$('specialSubmit'),miss:$('specialMiss'),remove:$('specialRemove'),
 selected:$('specialPending'),progress:$('specialProgress'),stats:$('specialStats'),
 hist:$('specialHistory'),checkout:$('specialCheckout'),choice:$('specialCheckoutButtons')
};
window.DartArenaLocalNameHistory?.attach(['specialSetupName1','specialSetupName2']);
const esc=text=>String(text).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const mode=()=>E.stageMode(state);
function fail(text){message=text;isError=true;$('specialMessage').textContent=text;$('specialMessage').classList.add('is-error')}
function info(text){message=text;isError=false;$('specialMessage').textContent=text;$('specialMessage').classList.remove('is-error')}
function storageKey(game){return KEY_PREFIX+game}
function store(gameToDelete){
  try{
    if(gameToDelete)localStorage.removeItem(storageKey(gameToDelete));
    if(state)localStorage.setItem(storageKey(state.game),JSON.stringify(state));
  }catch(e){fail('Kunne ikke lagre kampen lokalt.')}
}
function resetPending(){pending=[];selectedMult=1;editingIndex=null;dom.checkout.hidden=true}
function cricketMobile(){return !!state&&mode()==='cricket'&&!!w.matchMedia?.('(max-width: 700px)')?.matches}
function mobileSpecialStats(){
 return ((state&&mode()==='cricket')||(state?.game==='half_standard'&&state?.status==='playing'))&&
  !!w.matchMedia?.('(max-width: 700px)')?.matches;
}
// The mobile Standard Half-It scoring screen prioritizes the scorepad.
// Reuse the existing stats modal to keep the full cast history available.
function syncHalfHistoryPlacement(){
 const panel=$('specialStatsPanel'),history=document.querySelector('.local-history-card');
 if(!panel||!history)return;
 const inDialog=state?.game==='half_standard'&&state?.status==='playing'&&
  !!w.matchMedia?.('(max-width: 700px)')?.matches;
 if(inDialog&&history.parentElement!==panel)panel.appendChild(history);
 else if(!inDialog&&history.parentElement===panel)dom.game.appendChild(history);
}
function closeCricketStats(){
 document.body.classList.remove('special-cricket-stats-open');
 $('specialStatsBackdrop').hidden=true;
 $('specialStatsOpen').setAttribute('aria-expanded','false');
 $('specialStatsPanel').removeAttribute('role');
 $('specialStatsPanel').removeAttribute('aria-modal');
}
function openCricketStats(){
 if(!mobileSpecialStats())return;
 document.body.classList.add('special-cricket-stats-open');
 $('specialStatsBackdrop').hidden=false;
 $('specialStatsOpen').setAttribute('aria-expanded','true');
 $('specialStatsPanel').setAttribute('role','dialog');
 $('specialStatsPanel').setAttribute('aria-modal','true');
 $('specialStatsClose').focus({preventScroll:true});
}
$('specialStatsOpen').addEventListener('click',openCricketStats);
$('specialStatsClose').addEventListener('click',closeCricketStats);
$('specialStatsBackdrop').addEventListener('click',closeCricketStats);
document.addEventListener('keydown',event=>{
 if(!newGamePending&&!w.DartArenaDialog?.isOpen()&&event.key==='Escape'&&document.body.classList.contains('special-cricket-stats-open')){
   event.preventDefault();
   event.stopImmediatePropagation();
   closeCricketStats();
 }
},true);
function formatScore(value){return Number(value||0).toLocaleString('nb-NO')}
function labelDart(d){
 if(typeof d==='string')return ({M:'MISS',S:'Single',D:'Double',T:'Triple',H:'Treff'})[d]||d;
 if('target' in d)return d.target==='MISS'?'MISS':(d.mult===1?'S':d.mult===2?'D':'T')+(d.target==='B'?'BULL':d.target);
 return d.n===0?'MISS':d.n===25?(d.mult===1?'25':'50'):(d.mult===1?'S':d.mult===2?'D':'T')+d.n;
}
function neededJdc(){let r=E.round(state);return r>=7&&r<=27?Math.min(27,9+3*Math.floor((r-7)/3))-r+1:3}
function setupVisibility(){
 const val=fixedGame||dom.mode.value;
 if(fixedGame){
   dom.mode.value=fixedGame;dom.mode.disabled=true;
   $('specialModeField').hidden=true;
 }
 $('localSpecialHeading').textContent=config[val]||'Lokale spill';
 $('specialSetupTitle').textContent=fixedGame?config[fixedGame]:'Start lokal kamp';
 $('specialLegsField').hidden=val==='jdc'||val==='chicago';
 $('specialMinutesField').hidden=val!=='sixty_one';
}
function renderScores(){
 for(let p=0;p<2;p++){
   const visits=state.visits.filter(v=>v.player===p&&(state.game!=='chicago'||v.stage===state.stage)),legVisits=visits.filter(v=>v.leg===state.leg);
   $('specialName'+p).textContent=state.players[p];
   $('specialPlayer'+p).classList.toggle('active',state.status==='playing'&&state.turn===p);
   $('specialPlayer'+p).style.order=mode()==='cricket'?p:p===(state.game==='chicago'&&state.stage===2?1-state.firstStarter:state.firstStarter)?0:1;
   const game=state.game;
   const value=game==='sixty_one'?state.target[p]:state.scores[p];
   $('specialScore'+p).textContent=formatScore(value);
   let darts=legVisits.reduce((sum,v)=>sum+(Array.isArray(v.darts)?v.darts.length:Number.isInteger(v.darts)?v.darts:Array.isArray(v.codes)?v.codes.length:(typeof v.hit==='boolean'?1:3)),0);
   $('specialDarts'+p).textContent=String(game==='sixty_one'?state.attempts[p]:darts);
   $('specialDarts'+p).nextElementSibling.textContent=game==='sixty_one'?(w.DartArenaI18n?.getLanguage?.()==='en'?'ATTEMPTS':'FORSØK'):(w.DartArenaI18n?.getLanguage?.()==='en'?'DARTS':'PILER');
   let average=0,unit='AVG';
   if(mode()==='cricket'){
     const marks=legVisits.reduce((sum,v)=>sum+Number(v.marks||0),0);
     average=legVisits.length?marks/legVisits.length:0;unit='MPR';
   }else if(mode()==='half'||mode()==='jdc'){
     average=visits.length?visits.reduce((sum,v)=>sum+Number(v.points||0),0)/visits.length:0;
     unit=mode()==='half'?'P/R':'P/R';
   }else if(mode()==='sixty_one'){
     average=Number(state.high61?.[p]||0);unit='HIGHSCORE';
   }else {
     const dartsSum=visits.reduce((sum,v)=>sum+(v.darts||3),0);
     const pts=visits.reduce((sum,v)=>sum+Number(v.score||0),0);
     average=dartsSum?pts/dartsSum*3:0;unit='AVG';
   }
   $('specialAvg'+p).textContent=mode()==='sixty_one'?String(average):average.toFixed(2);
   $('specialAvgLabel'+p).textContent=unit;
   $('specialLegText'+p).textContent=state.legs[p]+' LEGS';
 }
}
function stats(){
 const cards=[];
 const overall=state.game==='chicago'?state.visits.filter(v=>v.stage===state.stage):state.visits;
 function card(title,values){
   return '<div class="special-stats-cell"><span>'+esc(title)+'</span><strong>'+
     esc(String(values[0]))+'</strong><strong>'+esc(String(values[1]))+'</strong></div>';
 }
 const stat=(p,fn)=>fn(overall.filter(v=>v.player===p),p);
 if(mode()==='cricket'){
   cards.push(card('MPR',[0,1].map(p=>{const vis=overall.filter(v=>v.player===p),marks=vis.reduce((sum,v)=>sum+(v.marks||0),0);return vis.length?(marks/vis.length).toFixed(2):'0.00'})));
   cards.push(card('Poeng',state.scores));
   cards.push(card('Lukkede felt',[0,1].map(p=>E.TARGETS.filter(t=>state.marks[p][t]===3).length+'/7')));
   cards.push(card('Kast',[0,1].map(p=>stat(p,v=>v.length))));
 }else if(mode()==='half'){
   cards.push(card('Score',state.scores));
   cards.push(card('Runde',[0,1].map(p=>Math.min(12,state.round[p]-1)+'/12')));
   cards.push(card('Vellykkede runder',[0,1].map(p=>stat(p,v=>v.filter(t=>t.success).length))));
   cards.push(card('Høyeste runde',[0,1].map(p=>stat(p,v=>Math.max(0,...v.map(t=>t.points||0))))));
 }else if(mode()==='sixty_one'){
   cards.push(card('Nåværende mål',state.target));
   cards.push(card('Forsøk',state.attempts));
   cards.push(card('Highscore',state.high61||[0,0]));
   cards.push(card('Treff',[0,1].map(p=>stat(p,v=>v.filter(t=>t.hit).length))));
   cards.push(card('Bom',[0,1].map(p=>stat(p,v=>v.filter(t=>!t.hit).length))));
 }else if(mode()==='jdc'){
   cards.push(card('JDC-poeng',state.scores));
   cards.push(card('Mål fullført',[0,1].map(p=>(state.round[p]-1)+'/33')));
   cards.push(card('Shanghai-bonus',[0,1].map(p=>stat(p,v=>v.filter(t=>t.bonus).length))));
   cards.push(card('Beste runde',[0,1].map(p=>stat(p,v=>Math.max(0,...v.map(t=>t.points||0))))));
   const tier=score=>score>=1250?'Gold':score>=850?'Black':score>=700?'Red':score>=600?'Blue':score>=450?'Green':score>=300?'Yellow':score>=150?'Purple':'White';
   cards.push(card('JDC tier',state.scores.map(tier)));
 }else{
   cards.push(card('Gjenstår',state.scores));
   cards.push(card('Fase',[state.stage,state.stage]));
   cards.push(card('Kast',[0,1].map(p=>stat(p,v=>v.length))));
   cards.push(card('Utsjekk',[0,1].map(p=>stat(p,v=>Math.max(0,...v.filter(t=>t.checkout).map(t=>t.score))))));
 }
 dom.stats.innerHTML='<div class="special-stats-names"><span></span><strong>'+esc(state.players[0])+'</strong><strong>'+esc(state.players[1])+'</strong></div>'+cards.join('');
}
function cricketBoard(){
 const counts=Object.fromEntries(E.TARGETS.map(t=>[t,0]));
 for(const t of pending){if(counts[t]!==undefined)counts[t]++}
 const historical=(state.visits||[]).filter(v=>Number(v.leg)===Number(state.leg)&&(state.game!=='chicago'||Number(v.stage)===2));
 const glyph=(n,p,t)=>window.DartArenaCricketMarkHistory?.display(historical,p,t,n)??(n>=3?'◯':n===2?'×':n===1?'╱':'–');
 const rows=E.TARGETS.map(t=>{
   const label=t==='B'?'BULL':t,n=counts[t];
   return '<div class="special-cricket-row'+(state.marks[0][t]>=3&&state.marks[1][t]>=3?' both-closed':'')+'">'+
      '<span class="special-cricket-mark'+(state.marks[0][t]>=3?' closed':'')+'" aria-label="'+esc(state.players[0])+': '+state.marks[0][t]+' merker">'+glyph(state.marks[0][t],0,t)+'</span>'+
      '<button type="button" class="special-cricket-target'+(n?' has-pending':'')+
      '" data-mark="'+t+'" aria-label="Legg til ett merke på '+label+' (hurtigtast '+({20:'0',19:'9',18:'8',17:'7',16:'6',15:'5',B:'B'})[t]+')">'+label+' <span class="da-key">'+({20:'0',19:'9',18:'8',17:'7',16:'6',15:'5',B:'B'})[t]+'</span>'+
      (n?'<small>+'+n+'</small>':'')+'</button>'+
      '<span class="special-cricket-mark'+(state.marks[1][t]>=3?' closed':'')+'" aria-label="'+esc(state.players[1])+': '+state.marks[1][t]+' merker">'+glyph(state.marks[1][t],1,t)+'</span>'+
      '</div>';
 }).join('');
 return '<div class="special-cricket-vertical'+(state.status==='playing'?' my-turn-p'+(state.turn+1):'')+'" aria-label="Cricket – 20 til 15 og Bull">'+
   '<div class="special-cricket-head"><span>'+esc(state.players[0])+'</span><strong>FELT</strong><span>'+esc(state.players[1])+'</span></div>'+
   rows+'</div><p class="muted compact special-cricket-hint">Trykk én gang per merke, f.eks. 20 fire ganger = 4 merker. Maks tre piler per tur. Trykk Enter for å registrere.</p>';
}
function halfDartCounterMobileGuide(rule){
 if(state.game!=='half_dartcounter'||!w.matchMedia('(max-width: 700px)').matches)return '';
 const colorNames={black:'Svart',white:'Hvit',red:'Rød',green:'Grønn'};
 const legend=['black','white','red','green'].map(color=>
  '<span class="special-half-color-item"><i class="special-half-color-dot is-'+color+'" aria-hidden="true"></i>'+colorNames[color]+'</span>'
 ).join('');
 let title='',hint='',showLegend=false;
 if(rule==='same'){title='Samme farge';hint='Alle 3 pilene må treffe samme farge.';showLegend=true;}
 else if(rule==='different'){title='Forskjellige farger';hint='Treff 3 forskjellige farger med 3 piler.';showLegend=true;}
 else if(rule==='exact'){title='Eksakt score';hint='Velg en poengsum. Treff nøyaktig målet (121: minst 121).';}
 else if(rule==='double'){title='Dobbel';hint='Bare treff i dobbelringen teller.';}
 else if(rule==='treble'){title='Trippel';hint='Bare treff i trippelringen teller.';}
 else if(rule==='bull'){title='Bull';hint='Grønn bull gir 25, rød bull gir 50.';showLegend=false;}
 else if(typeof rule==='number'){title='Treff '+rule;hint='Kun dette tallet teller. Enkel, dobbel eller trippel.';}
 return '<div class="special-half-mobile-guide" role="note">'+
  '<div class="special-half-mobile-guide-text"><strong>'+title+'</strong><span>'+hint+'</span></div>'+
  (showLegend?'<div class="special-half-color-key" aria-label="Farger på dartskiven">'+legend+'</div>':'')+
  '</div>';
}
function halfPad(){
 const rule=E.halfRule(state),choice=rule==='exact'?
  '<div class="special-choice-row">'+state.exactOptions.map(x=>'<button class="'+(state.exactChoice===x?'primary':'outline')+'" type="button" data-exact="'+x+'">'+x+'</button>').join('')+'</div>':'';
 const guide=halfDartCounterMobileGuide(rule);
 if(rule===41)return '<div class="special-half-controls">'+guide+'<div class="special-choice-row">'+
  '<button type="button" class="primary" data-half41="hit">TREFF (+41) <span class="da-key">Enter</span></button>'+
  '<button type="button" class="outline" data-half41="bust">BOM (halver score) <span class="da-key">Backspace</span></button>'+
  '</div></div>';
 let keys='';
 if(typeof rule==='number'&&rule!==41){keys=[1,2,3].map(mult=>({n:rule,mult}))}
 else if(rule==='bull'){keys=[{n:25,mult:1},{n:25,mult:2}]}
 else{
   if(rule==='double'||rule==='treble'){keys=Array.from({length:20},(_,i)=>({n:i+1,mult:rule==='double'?2:3}));if(rule==='double')keys.push({n:25,mult:2})}
   else{keys=Array.from({length:20},(_,i)=>({n:i+1,mult:selectedMult}));if(selectedMult<=2)keys.push({n:25,mult:selectedMult})}
 }
 const multis=['same','different','exact',41].includes(rule)?'<div class="special-choice-row">'+
  [1,2,3].map(m=>'<button type="button" class="'+(selectedMult===m?'primary':'outline')+'" data-mult="'+m+'">'+({1:'SINGLE',2:'DOBBEL',3:'TRIPPEL'})[m]+' <span class="da-key">'+m+'</span></button>').join('')+'</div>':'';
 const showColors=state.game==='half_dartcounter'&&w.matchMedia('(max-width: 700px)').matches&&['same','different'].includes(rule);
 const colors={black:'svart',white:'hvit',red:'rød',green:'grønn'};
 const pad=keys.map(d=>{
   const color=showColors?E.dartColor(d):null;
   const value=labelDart(d);
   const dot=color?'<i class="special-half-color-dot is-'+color+'" aria-hidden="true"></i>':'';
   const aria=color?' aria-label="'+value+', '+colors[color]+' felt"':'';
   return '<button type="button" class="outline special-choice" data-n="'+d.n+'" data-m="'+d.mult+'"'+aria+'>'+value+
    dot+(typeof rule==='number'&&rule!==41?' <span class="da-key">'+d.mult+'</span>':'')+'</button>';
 }).join('');
 return '<div class="special-half-controls">'+guide+choice+multis+
  '<div class="special-numbers">'+pad+'</div></div>'+
  '<p class="muted compact special-half-classic-hint">Velg treff og trykk Enter for å avslutte turen. Ubrukte piler regnes som MISS. Bare Enter = tre bom.</p>';
}
function jdcPad(){
 const r=E.round(state),double=r>=7&&r<=27;
 const buttons=double?[['M','MISS','0'],['H','TREFF','2']]:[['M','MISS','0'],['S','SINGLE','1'],['D','DOUBLE','2'],['T','TRIPLE','3']];
 return '<div class="special-choice-row special-jdc-actions">'+buttons.map(([code,label,key])=>'<button type="button" class="outline special-choice" data-jdc="'+code+'">'+label+' <span class="da-key">'+key+'</span></button>').join('')+'</div>';
}
function sixtyPad(){
 return '<div class="special-choice-row special-61-actions"><button type="button" class="primary" data-hit="yes">TREFF <span class="da-key">Enter</span></button>'+
  '<button type="button" class="outline" data-hit="no">BOM <span class="da-key">Backspace</span></button>'+
  '<button type="button" class="outline" data-pause="1">'+(state.paused?'FORTSETT':'PAUSE')+' <span class="da-key">P</span></button></div>';
}
function chicagoPad(){
 const is301=state.stage===1;
 return '<div class="local-score-form special-chicago-input"><label for="specialX01">Score for tre piler</label>'+
  '<div class="local-entry-controls"><input id="specialX01" type="text" inputmode="numeric" maxlength="3" pattern="[0-9]{1,3}" autocomplete="off" placeholder="0–180" aria-label="Score for tre piler">'+
  '<button class="primary" id="specialX01Submit" type="button">Registrer / Enter</button><button class="outline" id="specialX01Bust" type="button">BUST</button></div></div>'+
  "<div id=\"specialMobileKeypad\" class=\"local-mobile-keypad\" role=\"group\" aria-label=\"Talltastatur for score\">\n        <button type=\"button\" data-keypad-digit=\"1\">1</button>\n        <button type=\"button\" data-keypad-digit=\"2\">2</button>\n        <button type=\"button\" data-keypad-digit=\"3\">3</button>\n        <button type=\"button\" data-keypad-digit=\"4\">4</button>\n        <button type=\"button\" data-keypad-digit=\"5\">5</button>\n        <button type=\"button\" data-keypad-digit=\"6\">6</button>\n        <button type=\"button\" data-keypad-digit=\"7\">7</button>\n        <button type=\"button\" data-keypad-digit=\"8\">8</button>\n        <button type=\"button\" data-keypad-digit=\"9\">9</button>\n        <button type=\"button\" data-keypad-action=\"delete\" aria-label=\"Slett siste siffer\">⌫</button>\n        <button type=\"button\" data-keypad-digit=\"0\">0</button>\n        <button type=\"button\" data-keypad-action=\"enter\" class=\"local-keypad-enter\" aria-label=\"Registrer scoren\">Enter</button>\n      </div>"+
  (is301&&!state.entered[state.turn]?'<label class="special-double-in"><input id="specialDoubleIn" type="checkbox"> Første tellende pil traff dobbel (DOUBLE IN)</label>':'');
}
function cricketEditing(){return state?.game==='cricket'&&editingIndex!==null}
function entryLocked(){return seerLocked&&!cricketEditing()}
function canCorrectCricket(){
 return !seerLocked||(state?.game==='cricket'&&!cricketEditing()&&!!seerPanel?.canEditPrevious?.());
}
function syncSeerLayout(){
 const locked=entryLocked()&&!!state&&state.status==='playing'&&!!w.DartArenaSeerSpecial?.supports(state.game);
 document.body.classList.toggle('special-seer-active',locked);
 for(const b of dom.controls.querySelectorAll('button')){
   if(locked&&!b.hasAttribute('data-exact')&&!b.hasAttribute('data-pause')&&!b.disabled){b.disabled=true;b.dataset.seerDisabled='true'}
   else if(!locked&&b.dataset.seerDisabled==='true'){b.disabled=false;delete b.dataset.seerDisabled}
 }
 $('specialCorrections').inert=locked&&!canCorrectCricket();w.DartArenaManualDarts?.sync();
}
// Presentation only: the existing engine is the sole source of the target.
function renderSpecialTarget(){
 const panel=$('specialHalfTarget');
 const kind=state&&E.stageMode(state);
 const visible=!!state&&state.status==='playing'&&['half','sixty_one','jdc'].includes(kind);
 panel.hidden=!visible;
 if(!visible)return;
 const en=w.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
 if(kind==='sixty_one'){
   const remaining=Math.max(0,state.minutes*60*1000-(state.paused?state.pausedAt-state.phaseStart:Date.now()-state.phaseStart));
   const seconds=Math.ceil(remaining/1000),clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
   $('specialHalfRound').textContent=state.sudden?'SUDDEN DEATH':(state.paused?tr('PAUSE','PAUSED'):tr('TID IGJEN','TIME LEFT'))+' '+clock;
   $('specialHalfTargetLabel').textContent=tr('CHECKOUT-MÅL','CHECKOUT TARGET');
   $('specialHalfTargetValue').textContent=String(state.target[state.turn]);
   $('specialHalfTargetHint').textContent=tr('Dobbel ut • Forsøk ','Double out • Attempts ')+state.attempts[state.turn];
   return;
 }
 if(kind==='jdc'){
   const r=E.round(state),expected=neededJdc(),block=r>=7&&r<=27;
   $('specialHalfRound').textContent=tr('FASE ','PHASE ')+(r<=6?1:r<=27?2:3)+' · '+r+'/33';
   $('specialHalfTargetLabel').textContent=block?tr('DOBLER','DOUBLES'):'SHANGHAI';
   $('specialHalfTargetValue').textContent=block?Array.from({length:expected},(_,i)=>r+i===27?'BULL':'D'+(r+i-6)).join(' · '):String(r<=6?9+r:r-13);
   $('specialHalfTargetHint').textContent=block?tr('Én pil per mål, i rekkefølge','One dart per target, in order'):tr('Tre piler · Shanghai-bonus +100','Three darts · Shanghai bonus +100');
   return;
 }
 const rule=E.halfRule(state);
 const labels={double:tr('DOBBEL','DOUBLE'),treble:tr('TRIPPEL','TREBLE'),
   bull:'BULL',different:tr('3 ULIKE FARGER','3 DIFFERENT COLORS'),same:tr('SAMME FARGE','SAME COLOR'),
   exact:state.exactChoice===121?'121+':String(state.exactChoice)};
 const hints={double:tr('Alle dobler teller','All doubles count'),treble:tr('Alle tripler teller','All trebles count'),
   bull:tr('25 og 50 teller','25 and 50 count'),different:tr('Tre piler i tre forskjellige farger','Three darts in three different colors'),
   same:tr('Tre piler i samme farge','Three darts in the same color'),
   exact:state.exactChoice===121?tr('Minst 121 poeng','At least 121 points'):tr('Treff nøyaktig poengsummen','Score exactly this total')};
 $('specialHalfRound').textContent=tr('RUNDE ','ROUND ')+E.round(state)+'/12';
 $('specialHalfTargetLabel').textContent=tr('MÅL','TARGET');
 $('specialHalfTargetValue').textContent=labels[rule]??String(rule);
 $('specialHalfTargetHint').textContent=hints[rule]??(rule===41?tr('Nøyaktig 41 med tre treff','Exactly 41 with three scoring darts'):tr('Kun dette tallet teller','Only this number counts'));
}
function renderPad(){
 w.DartArenaManualDarts?.sync();
 renderSpecialTarget();
 if(state.status!=='playing'){dom.controls.replaceChildren();return}
 const game=mode();let contents='';
 if(game==='cricket')contents=cricketBoard();
 else if(game==='half')contents=halfPad();
 else if(game==='jdc')contents=jdcPad();
 else if(game==='sixty_one')contents=sixtyPad();
 else if(game==='x01')contents=chicagoPad();
 dom.controls.innerHTML=contents;
 if(game==='x01')w.DartArenaManualDarts?.mount({input:$('specialX01'),
   context:()=>!manualGuard?.blocked()&&!seerLocked&&!newGamePending&&state?.status==='playing'&&!state.paused&&mode()==='x01'&&dom.checkout.hidden?{token:state,rest:state.scores[state.turn],opening:state.stage===1&&!state.entered[state.turn]}:null,
   submit(ctx,p){if(manualGuard?.blocked()||state!==ctx.token||seerLocked||newGamePending||!dom.checkout.hidden)return false;
     commit(()=>E.submit(state,{score:p.score,bust:p.kind==='bust',doubleIn:p.options.doubleInConfirmed===true,...(p.kind==='checkout'?{darts:p.darts,doubleConfirmed:true}:{})}),p.kind==='bust'?'BUST':p.kind==='checkout'?'Checkout '+p.score:'Score registrert.');
     return state!==ctx.token;
   }
 });
 const usual=['cricket','half','jdc'].includes(game);
 dom.selected.parentElement.hidden=!usual;
 dom.submit.hidden=!usual;dom.remove.hidden=!usual;dom.miss.hidden=!['cricket','half'].includes(game);
 dom.miss.innerHTML=game==='cricket'?'MISS <span class="da-key">M</span>':'MISS <span class="da-key">0</span>';
 const max=game==='jdc'?neededJdc():3;
 dom.submit.disabled=state.paused||(game!=='half'&&!pending.length)||(game==='jdc'&&pending.length!==max);
 dom.submit.innerHTML=editingIndex===null?'Registrer <span class="da-key">Enter</span>':'Lagre korrigering <span class="da-key">Enter</span>';
 dom.remove.disabled=!pending.length;
 if(usual){
   dom.selected.replaceChildren();
   if(!pending.length)dom.selected.textContent='–';
   else{
     if(game==='cricket'){
     const counts=Object.fromEntries(E.TARGETS.map(t=>[t,0]));
     let misses=0;
     for(const t of pending){if(t==='MISS')misses++;else if(counts[t]!==undefined)counts[t]++}
     for(const t of E.TARGETS){
       if(!counts[t])continue;
       const chip=document.createElement('span');chip.className='special-dart-chip';
       chip.textContent=(t==='B'?'BULL':t)+' × '+counts[t];
       dom.selected.appendChild(chip);
     }
     if(misses){const chip=document.createElement('span');chip.className='special-dart-chip';chip.textContent='MISS × '+misses;dom.selected.appendChild(chip)}
     const count=document.createElement('small');
     count.textContent=pending.filter(t=>t!=='MISS').length+' merker';
     dom.selected.appendChild(count);
   }else{
     for(const d of pending){
       const chip=document.createElement('span');chip.className='special-dart-chip';
       if(game==='half'){
         const color=E.dartColor(d);
         chip.classList.add('dart-'+color);
         chip.title=({black:'SORT',white:'HVIT',red:'RØD',green:'GRØNN',miss:'MISS'})[color]||color;
       }
       chip.textContent=labelDart(d);
       dom.selected.appendChild(chip);
     }
     const count=document.createElement('small');
     count.textContent=pending.length+'/'+max;
     dom.selected.appendChild(count);
   }
   }
 }
 $('specialInfo').textContent=game==='half'?'':
 game==='jdc'?'':
 game==='cricket'?'Lukk 20–15 og Bull, ta poeng ved overskytende merker.':
 game==='x01'&&state.stage===1&&!state.entered[state.turn]?'DOUBLE IN · Første tellende pil må være dobbel.':'';
 syncSeerLayout();
}
function renderCorrections(){
 const section=$('specialCorrections');
 section.hidden=!(state.game==='cricket'&&state.status==='playing');
 if(section.hidden)return;
 $('specialEditActions').hidden=editingIndex===null;
 if(editingIndex!==null){
   const old=state.visits[editingIndex];
   $('specialEditLabel').textContent='Korriger '+state.players[old.player]+' – endre pilene, og lagre.';
 }
 for(let p=0;p<2;p++){
   $('specialThrowName'+p).textContent=state.players[p];
   const host=$('specialThrowChips'+p);host.replaceChildren();
   const last=state.visits.map((v,i)=>({visit:v,index:i}))
      .filter(({visit})=>visit.player===p&&visit.leg===state.leg&&visit.darts).slice(-3);
   const allowed=new Set(E.editableCricket(state,p));
   if(!last.length){const blank=document.createElement('span');blank.className='local-throw-empty';blank.textContent='Ingen kast ennå';host.appendChild(blank);continue}
   for(const row of last){
     const editable=allowed.has(row.index);
     const node=document.createElement(editable?'button':'span');
     node.className='local-throw-chip'+(editable?' editable':'');
     const taps=E.cricketDartTaps(row.visit.darts);
     const labels=E.TARGETS.filter(t=>taps.includes(t)).map(t=>(t==='B'?'BULL':t)+'×'+taps.filter(x=>x===t).length);
     const label=labels.join(' ')||'MISS';
     node.textContent=label+' ('+(row.visit.points||0)+'p)';
     if(editable){
       node.type='button';node.title='Korriger '+label;
       node.setAttribute('aria-label','Korriger '+label);
       node.addEventListener('click',()=>{
         if(!canCorrectCricket()||newGamePending||state.visits[row.index]!==row.visit)return;
         if(seerPanel?.beginCorrection?.(state)===false)return;
         editingIndex=row.index;pending=E.cricketDartTaps(row.visit.darts);
         info('Korriger kastet, og trykk Lagre korrigering.');
         seerPanel?.sync();
         renderPad();renderCorrections();
       });
     }
     host.appendChild(node);
   }
 }
}
function renderHistory(){
 dom.hist.replaceChildren();
 const last=state.visits.slice(-14).reverse();
 if(!last.length){const item=document.createElement('p');item.className='muted';item.textContent='Ingen kast registrert.';dom.hist.append(item);return}
 for(const v of last){
   const item=document.createElement('div');item.className='local-history-row';
   const title=document.createElement('strong'),detail=document.createElement('span'),point=document.createElement('strong');
   title.textContent=state.players[v.player];
   detail.textContent=(v.round?'Runde '+v.round:'Leg '+v.leg)+(v.codes?' · '+v.codes.join(','):typeof v.hit41==='boolean'?' · '+(v.hit41?'TREFF 41':'BUST'):Array.isArray(v.darts)?' · '+v.darts.map(labelDart).join(' '):v.hit!==undefined?' · '+(v.hit?'Treff':'Bom'):'');
   point.textContent=v.score!==undefined?String(v.score):v.points!==undefined?String(v.points):'';
   item.append(title,detail,point);dom.hist.append(item);
 }
}
const manualGuard=w.DartArenaManualLegGuard?.create(()=>{
 syncManualGuard();
 if(!seerLocked&&!newGamePending&&document.activeElement===document.body)$('specialX01')?.focus({preventScroll:true});
});
function syncManualGuard(){
 dom.controls.inert=dom.miss.inert=dom.submit.inert=dom.remove.inert=manualGuard?.blocked();
 w.DartArenaManualDarts?.sync();
}
function render(){
 manualGuard?.observe(state);
 syncManualGuard();
 dom.setup.hidden=!!state;dom.game.hidden=!state;
 const cricketStage=!!state&&mode()==='cricket';
 document.body.classList.toggle('local-cricket-playing',cricketStage);
 document.body.classList.toggle('local-chicago-x01-playing',state?.game==='chicago'&&mode()==='x01');
 if(!cricketStage&&document.body.classList.contains('special-cricket-stats-open'))closeCricketStats();
 document.body.classList.toggle('local-half-standard-playing',state?.game==='half_standard'&&state?.status==='playing');
 syncHalfHistoryPlacement();
 document.body.classList.toggle('local-half-dartcounter-playing',state?.game==='half_dartcounter'&&state?.status==='playing');
 document.body.classList.toggle('local-61-playing',state?.game==='sixty_one'&&state?.status==='playing');
 document.body.classList.toggle('local-jdc-playing',state?.game==='jdc'&&state?.status==='playing');
 document.body.classList.toggle('local-special-finished',state?.status==='finished');
 if(!state){renderSpecialTarget();seerPanel?.sync();window.DartArenaLocalResults?.syncSpecial(null,newGame);return;}
 if(cricketStage&&!cricketDisclosureInitialized){
   $('specialCorrections').open=!cricketMobile();
   cricketDisclosureInitialized=true;
 }
 $('localSpecialHeading').textContent=config[state.game]||'Lokale spill';
 $('specialGameName').textContent=E.stageName(state);
 $('specialStage').textContent=state.game==='chicago'?'Game '+state.stage+'/3':'Leg '+state.leg;
 $('specialFormat').textContent=state.game==='chicago'?'Best av 3 spill':state.game==='jdc'?'33 mål':state.game==='sixty_one'?state.minutes+' min/leg':'Best av '+state.bestOf;
 renderScores();stats();renderPad();renderCorrections();renderHistory();
 $('specialUndo').disabled=!state.undo?.length;
 $('specialBetween').hidden=state.status!=='between';
 $('specialFinish').hidden=state.status!=='finished';
 $('specialMessage').textContent=message||'Velg treff, og trykk Enter.';
 $('specialMessage').classList.toggle('is-error',isError);
 if(state.status==='between')$('specialBetweenText').textContent=state.game==='sixty_one'?'Leg ferdig':'Leg '+state.leg+' ferdig';
 if(state.status==='finished'){
   $('specialFinishTitle').textContent=state.winner===null?'Uavgjort':state.players[state.winner]+' vant!';
   $('specialFinishText').textContent=state.scores[0]+' – '+state.scores[1]+' · '+E.stageName(state);
 }
 $('specialTurn').textContent=state.status==='playing'?state.players[state.turn]+' kaster':state.status==='between'?'Leg ferdig':'Kampen er ferdig';
 if(mode()==='sixty_one'){
   dom.submit.hidden=true;dom.miss.hidden=true;dom.remove.hidden=true;dom.selected.parentElement.hidden=true;
 }
 const x=$('specialX01');if(x&&state.status==='playing'&&!newGamePending&&!seerLocked)x.focus({preventScroll:true});
 if(state.status==='finished'&&document.body.classList.contains('special-cricket-stats-open'))closeCricketStats();
 window.DartArenaLocalResults?.syncSpecial(state,newGame);
 seerPanel?.sync();
}
function commit(fn,msg){
 try{state=fn();resetPending();message=msg||'Registrert.';isError=false;store();render()}
 catch(e){fail(e?.message||String(e))}
}
function pushCricketMark(target){
 if(!state||state.status!=='playing'||state.paused)return;
 const candidate=[...pending,target];
 try{E.cricketMarkDarts(candidate)}
 catch(e){return fail(e?.message||'Maks tre piler per tur.')}
 pending=candidate;info('');renderPad();
}
function push(dart){if(!state||state.status!=='playing'||state.paused)return;
 const max=mode()==='jdc'?neededJdc():3;if(pending.length>=max)return fail('Maks '+max+' piler per tur.');
 pending.push(dart);info('');renderPad();
}
function submit(){
 if(!state||state.status!=='playing')return;
 if(mode()==='jdc'&&pending.length!==neededJdc())return fail('Registrer alle pilene før Enter.');
 if(!pending.length&&mode()!=='half')return fail('Velg minst én pil.');
 let darts;
 try{darts=mode()==='cricket'?E.cricketMarkDarts(pending):clonePending();
     if(mode()==='half')while(darts.length<3)darts.push({n:0,mult:0})}
 catch(e){return fail(e?.message||String(e))}
 if(editingIndex!==null){
   const index=editingIndex;
   commit(()=>E.correctCricket(state,index,darts),'Cricket-kast korrigert.');
   if(editingIndex===null)seerPanel?.finishCorrection?.(state);
 }else commit(()=>E.submit(state,mode()==='jdc'?{codes:darts}:{darts,exactChoice:state.exactChoice}),'Kast registrert.');
}
function clonePending(){return pending.map(x=>typeof x==='string'?x:{...x})}
function submit41(hit){if(mode()!=='half'||E.halfRule(state)!==41||state.status!=='playing'||state.paused)return;pending=[];commit(()=>E.submit(state,{darts:[{n:0,mult:0},{n:0,mult:0},{n:0,mult:0}],hit41:hit}),hit?'41 TREFF registrert.':'41 BOM registrert.')} 
 function submit61(hit){if(state?.game!=='sixty_one'||state.status!=='playing'||state.paused)return;
 commit(()=>E.submit(state,{hit}),hit?'TREFF registrert.':'BOM registrert.')}
function x01score(allowEmptyBust=false){
 if(manualGuard?.blocked())return;
 const input=$('specialX01');if(!input||seerLocked||newGamePending||!state||state.status!=='playing'||state.paused||mode()!=='x01'||!dom.checkout.hidden||w.DartArenaManualDarts?.isOpen()||w.DartArenaDialog?.isOpen?.())return;
 const raw=input.value.trim(),n=Number(raw);
 if(!raw&&allowEmptyBust){commit(()=>E.submit(state,{score:0,bust:true}),'BUST');return}
 if(!raw||!Number.isInteger(n))return fail('Skriv score 0–180.');
 if(n===state.scores[state.turn]){
   const opts=[1,2,3].filter(d=>w.DartArenaLocalH2HEngine?.validCheckout(n,d));
   if(!opts.length)return fail('Ugyldig dobbel-ut.');
   dom.choice.innerHTML=opts.map(d=>'<button class="primary" type="button" data-checkout="'+d+'">'+d+'</button>').join('');
   $('specialCheckoutLabel').textContent='Checkout '+n;
   dom.checkout.hidden=false;return;
 }
 const doubleIn=$('specialDoubleIn')?.checked===true;
 commit(()=>E.submit(state,{score:n,doubleIn}),'Score registrert.');
}
function finalizeCheckout(darts){
 const n=Number($('specialX01')?.value),doubleIn=$('specialDoubleIn')?.checked===true;
 commit(()=>E.submit(state,{score:n,darts,doubleIn}),'Checkout registrert.');
}
dom.mode.addEventListener('change',setupVisibility);
$('specialSetupForm').addEventListener('submit',async event=>{
 event.preventDefault();
 if(coinBusy)return;
 try{
  const useCoin=dom.starter.value==='coin';
  if(useCoin&&!w.DartArenaLocalCoin)throw Error('Myntkastet er ikke tilgjengelig. Oppdater siden.');
  const starter=useCoin?w.DartArenaLocalCoin.winner():Number(dom.starter.value);
  if(![0,1].includes(starter))throw Error('Velg hvem som starter første leg.');
  // Validate the game before animation; do not expose state until the toss is finished.
  const created=E.init({game:fixedGame||dom.mode.value,name1:dom.name1.value,name2:dom.name2.value,
    bestOf:dom.legs.value,minutes:dom.minutes.value,starter});
  let animationFailed=false;
  if(useCoin){
    coinBusy=true;
    const startButton=$('specialSetupForm').querySelector('button[type="submit"]');
    if(startButton)startButton.disabled=true;
    try{
      const result=await w.DartArenaLocalCoin.animate(created.players,starter);
      animationFailed=result.animationFailed;
    }finally{
      coinBusy=false;
      if(startButton)startButton.disabled=false;
    }
  }
  state=created;
  window.DartArenaLocalNameHistory?.remember(state.players);
  closeCricketStats();cricketDisclosureInitialized=false;
  resetPending();store();
  message=(useCoin?(animationFailed?'Myntkast trukket, men animasjonen kunne ikke vises. ':''):'')+
    created.players[starter]+' starter kampen.';
  isError=false;render();
 }catch(e){$('specialSetupError').textContent=e?.message||'Kunne ikke starte kampen.';$('specialSetupError').hidden=false}
});
dom.controls.addEventListener('click',event=>{
 const button=event.target.closest('button');if(!button||!state||manualGuard?.blocked()||entryLocked()&&!button.hasAttribute('data-exact')&&!button.hasAttribute('data-pause'))return;
 if(button.dataset.ct)push({target:button.dataset.ct,mult:Number(button.dataset.cm)});
 else if(button.dataset.mark)pushCricketMark(button.dataset.mark);
 else if(button.dataset.n)push({n:Number(button.dataset.n),mult:Number(button.dataset.m)});
 else if(button.dataset.jdc)push(button.dataset.jdc);
 else if(button.dataset.mult){selectedMult=Number(button.dataset.mult);renderPad()}
 else if(button.dataset.exact){state.exactChoice=Number(button.dataset.exact);store();renderPad()}
 else if(button.dataset.half41)submit41(button.dataset.half41==='hit');
  else if(button.dataset.hit)submit61(button.dataset.hit==='yes');
 else if(button.dataset.pause)commit(()=>E.pause(state),state.paused?'Fortsett':'Pause');
 else if(button.id==='specialX01Submit')x01score();
 else if(button.id==='specialX01Bust')commit(()=>E.submit(state,{score:0,bust:true}),'BUST');
 else if(button.dataset.keypadDigit!==undefined||button.dataset.keypadAction){
   const input=$('specialX01');if(!input)return;
   if(button.dataset.keypadAction==='enter')x01score(true);
   else if(button.dataset.keypadAction==='delete')input.value=input.value.slice(0,-1);
   else if(input.value.length<3)input.value+=button.dataset.keypadDigit;
 }
});
dom.choice.addEventListener('click',e=>{if(e.target.dataset.checkout)finalizeCheckout(Number(e.target.dataset.checkout))});
$('specialCheckoutCancel').addEventListener('click',()=>{dom.checkout.hidden=true;$('specialX01')?.focus()});
dom.miss.addEventListener('click',()=>{if(!manualGuard?.blocked()&&!entryLocked())mode()==='cricket'?pushCricketMark('MISS'):push({n:0,mult:0})});
dom.remove.addEventListener('click',()=>{if(entryLocked())return;pending.pop();renderPad()});
dom.submit.addEventListener('click',()=>{if(!manualGuard?.blocked()&&!entryLocked())submit()});
$('specialCancelEdit').addEventListener('click',()=>{editingIndex=null;pending=[];info('Korrigeringen er avbrutt.');render();seerPanel?.finishCorrection?.(state)});
$('specialUndo').addEventListener('click',()=>{if(pending.length){pending.pop();renderPad()}else if(state?.undo?.length)commit(()=>E.undo(state),'Angret siste registrering.')});
$('specialNext').addEventListener('click',()=>commit(()=>E.next(state),'Neste leg startet.'));
async function newGame(){
 if(newGamePending||!state)return;
 newGamePending=true;
 const matchId=state.id;
 try{
   if(state.status!=='finished'){
     const en=w.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
     dom.game.inert=true;
     const confirmed=await w.DartArenaDialog.confirm(
       tr('Avslutte denne lokale kampen? Resultatet kan ikke gjenopprettes etterpå.','End this local match? The result cannot be recovered afterwards.'),
       {title:tr('Starte ny kamp?','Start a new match?'),confirmText:tr('Start ny kamp','Start new match'),cancelText:tr('Fortsett kampen','Continue match')});
     if(!confirmed||state?.id!==matchId)return;
   }
   const players=state?.players||[],oldGame=state?.game;
   closeCricketStats();cricketDisclosureInitialized=false;
   state=null;resetPending();dom.name1.value=players[0]||'';dom.name2.value=players[1]||'';
   store(oldGame);seerPanel?.reset();render();dom.name1.focus();
 }finally{
   dom.game.inert=false;newGamePending=false;
   if(state&&!dom.game.hidden)$('specialNew').focus({preventScroll:true});
 }
}
$('specialNew').addEventListener('click',newGame);$('specialAgain').addEventListener('click',newGame);
document.addEventListener('keydown',event=>{
 if(w.DartArenaManualDarts?.isOpen()||newGamePending||w.DartArenaDialog?.isOpen()||manualGuard?.blocked()||entryLocked()||event.ctrlKey||event.altKey||event.metaKey||event.isComposing||!state||state.status!=='playing')return;
 if(event.repeat&&(mode()==='sixty_one'||(mode()==='half'&&E.halfRule(state)===41))){event.preventDefault();return}
 if(!dom.checkout.hidden){
   if(event.key==='Escape'){event.preventDefault();dom.checkout.hidden=true}
   else if(['1','2','3'].includes(event.key)){
     const b=dom.choice.querySelector('[data-checkout="'+event.key+'"]');
     if(b){event.preventDefault();finalizeCheckout(Number(event.key))}
   }return;
 }
 if(state.paused&&event.key.toLowerCase()!=='p')return;
 if(mode()==='x01'){
   if(event.key==='Enter'&&event.target===$('specialX01')){event.preventDefault();if(!event.repeat)x01score(true)}
   else if(event.key==='Enter'&&$('specialX01')?.value.trim()&&!['BUTTON','A','TEXTAREA','SELECT'].includes(event.target?.tagName)){event.preventDefault();if(!event.repeat)x01score()}
   else if(event.target?.tagName!=='INPUT'&&/^[0-9]$/.test(event.key)){
     const input=$('specialX01');if(input){event.preventDefault();input.value=event.key;input.focus()}
   }return;
 }
 if(event.target?.tagName==='INPUT'||event.target?.tagName==='TEXTAREA'||event.target?.tagName==='SELECT')return;
 const modeNow=mode(),key=event.key.toLowerCase();
 if(modeNow==='sixty_one'){
   if(event.code==='Enter'||event.code==='NumpadEnter'){event.preventDefault();submit61(true)}
   else if(event.key==='Backspace'){event.preventDefault();submit61(false)}
   else if(key==='p'){event.preventDefault();commit(()=>E.pause(state),'Pause endret.')}
   else if(key==='z'){event.preventDefault();if(state.undo?.length)commit(()=>E.undo(state),'Angret.')}
   return;
 }
 if(modeNow==='half'&&E.halfRule(state)===41){if(event.code==='Enter'||event.code==='NumpadEnter'){event.preventDefault();submit41(true)}else if(event.key==='Backspace'){event.preventDefault();submit41(false)}return}
  if(event.key==='Enter'){event.preventDefault();submit();return}
 if(event.key==='Backspace'){event.preventDefault();pending.pop();renderPad();return}
 if(modeNow==='cricket'){
   const t=({'0':'20','9':'19','8':'18','7':'17','6':'16','5':'15','b':'B'})[key];
   if(t){event.preventDefault();pushCricketMark(t)}
   else if(key==='m'){event.preventDefault();pushCricketMark('MISS')}
 }else if(modeNow==='jdc'){
   const code=E.round(state)>=7&&E.round(state)<=27?({'0':'M','2':'H'})[key]:
      ({'0':'M','1':'S','2':'D','3':'T'})[key];
   if(code){event.preventDefault();push(code)}
 }else if(modeNow==='half'){
   if(key==='0'){event.preventDefault();push({n:0,mult:0})}
   else if(['1','2','3'].includes(key)){
     const rule=E.halfRule(state);
     if(typeof rule==='number'&&rule!==41){event.preventDefault();push({n:rule,mult:Number(key)})}
     else if(rule==='bull'&&key!=='3'){event.preventDefault();push({n:25,mult:Number(key)})}
     else{event.preventDefault();selectedMult=Number(key);renderPad()}
   }
 }
});
// The existing shared panel owns all camera and visit logic. This page only
// supplies the current game's state and commits through its existing engine.
async function initSeerSpecial(){
 const mount=$('specialSeerMount');
 try{
   const account=await (w.DartArenaSeerAccount?.loadPlayer||w.DartArenaSeerAccount?.load)?.();
   if(!account?.board)return;
   for(const src of ['seer-core.js?v=20261217-emptyrevision1-scorev2all1-diag1-cricketedit2-start2-resume1','seer-live-501.js?v=20261215-access2-scorev2all1','seer-local-special.js?v=20261216-reconnect1']){
     await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='./'+src;script.onload=resolve;script.onerror=reject;document.body.append(script)});
   }
   const fresh=await (w.DartArenaSeerAccount.loadPlayer||w.DartArenaSeerAccount.load)();
   if(!fresh?.board||fresh.userId!==account.userId)return;
   const Core=w.DartArenaSeerCore,A=w.DartArenaSeerSpecial;
   const supported=()=>!!state&&A.supports(state.game);
   const context=()=>{
     if(!supported()||state.status!=='playing'||state.paused||coinBusy||pending.length||editingIndex!==null||!dom.checkout.hidden)return null;
     return {state,player:state.turn,stage:state.game==='chicago'?'chicago-'+state.stage:state.game,name:state.players[state.turn]};
   };
   seerPanel=Core.mountVisitPanel({element:mount,db:fresh.db,account:fresh,context,
     resolveResult:(c,hits,tracked,missOnly)=>A.resolve(Core,E,c.state,hits,tracked,missOnly),
     logFormat:'dartarena-seer-local-special-v1',logPrefix:'dartarena-seer-local-special',
     showTotal:c=>!!c&&c.state.game==='chicago'&&E.stageMode(c.state)==='x01'&&(c.state.stage===3||c.state.entered[c.player]),
     renderPreview(frame){
       const view=frame&&A.previewX01(E,frame.context.state,frame.hits,frame.tracked);
       for(let p=0;p<2;p++){
         const el=$('specialSeerRest'+p);
         el.hidden=!view||frame.context.player!==p;
         if(el.hidden){el.textContent='';delete el.dataset.kind;continue}
         const en=w.DartArenaI18n?.getLanguage?.()==='en';
         el.dataset.kind=view.kind;
         el.textContent='Rest: '+(view.rest===null?'–':view.rest)+(view.kind==='bust'?' · BUST':view.kind==='checkout'?' · '+(en?'OUT':'UT'):'');
       }
     },
     layout(enabled){
       mount.hidden=!supported()||cricketEditing();
       seerLocked=!!enabled&&supported()&&state.status==='playing';
       syncSeerLayout();
       if(!enabled)for(let p=0;p<2;p++){const el=$('specialSeerRest'+p);el.hidden=true;el.textContent='';delete el.dataset.kind}
     },
     commit(expected,hits){
       if(context()?.state!==expected)return false;
       const plan=A.plan(E,state,hits);
       state=plan.next;resetPending();message='SEER: '+hits.map(h=>h==='MISS'?'BOM':h).join(' · ');isError=false;
       store();render();return true;
     }});
 }catch(error){console.warn('SEER local special unavailable',error);mount.hidden=true;seerLocked=false;syncSeerLayout()}
}
const chosen=fixedGame||'cricket';
const stored=(()=>{try{return E.restore(JSON.parse(localStorage.getItem(storageKey(chosen))||'null'))}catch{return null}})();
if(stored&&stored.game===chosen){state=stored;window.DartArenaLocalNameHistory?.remember(state.players);message='Kamp gjenopprettet fra denne nettleseren.'}
dom.mode.value=chosen;
setupVisibility();render();initSeerSpecial();
document.addEventListener('dartarena:languagechange',renderSpecialTarget);
const halfViewport=w.matchMedia('(max-width: 700px)');
halfViewport.addEventListener('change',()=>{
 if(state?.game==='half_dartcounter')renderPad();
 if(state?.game==='half_standard'){
  if(!halfViewport.matches&&document.body.classList.contains('special-cricket-stats-open'))closeCricketStats();
  syncHalfHistoryPlacement();
 }
});
setInterval(()=>{
 if(!newGamePending&&state?.game==='sixty_one'&&state.status==='playing'){
   if(!state.paused){const next=E.tick(state);if(next!==state){state=next;store();render();return}}
   renderSpecialTarget();
 }
},1000);
})();
