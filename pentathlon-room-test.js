
/* Pentathlon Online: both participants use the existing X01 video handoff. */
(()=>{
'use strict';
const R=window.DartArenaChallengeRoomState,E=window.DartArenaPentathlon;
const $=id=>document.getElementById(id);
// Archive mode deliberately never initializes a challenge room, scoring, or media.
if(document.body?.dataset.hofArchive==='true'){
 if(!E)return;
 window.DartArenaPentathlonFinalPresentation=Object.freeze({
  show(s,back){
   document.body.classList.add('pt-online-test');
   document.title='DartArena • Pentathlon-resultat';
   const overlay=node('div','da-result-overlay');
   overlay.id='ptStageOverlay';
   overlay.innerHTML='<section class="da-result-card da-result-card--match pt-stage-modal" role="dialog" aria-modal="true" aria-labelledby="ptWinner">'+
       '<h2 class="da-result-kicker">PENTATHLON · KAMP FERDIG</h2>'+
       '<div id="ptFinished" class="pt-finished">'+
       '<small>ALLE SJU ØVELSER FULLFØRT</small>'+
       '<h3 id="ptWinner"></h3><p id="ptFinalText">Endelig resultat etter sju øvelser</p>'+
       '<strong id="ptFinalScore"></strong>'+
       '<div id="ptFinalDetails" class="pt-final-details"></div></div>'+
       '<div class="da-result-actions"><button id="ptFinishedLobby" type="button" class="primary">Til Hall of Fame</button></div>'+
       '</section>';
   $('ptStageOverlay')?.remove();document.body.append(overlay);
   renderPentathlonWinner(s.total[0]===s.total[1]?'Uavgjort':s.players[s.total[0]>s.total[1]?0:1]+' vant',s.total[0]!==s.total[1]);
   preparePentathlonFinalSurface();
   renderPentathlonFinalScore(s);
   renderFinalPentathlon(s);
   $('ptFinishedLobby').textContent='Til Hall of Fame';
   $('ptFinishedLobby').onclick=back;
   requestAnimationFrame(fitPentathlonFinal);
   document.fonts?.ready?.then(()=>requestAnimationFrame(fitPentathlonFinal));
   $('ptFinishedLobby').focus({preventScroll:true});
  }
 });
 window.addEventListener('resize',()=>requestAnimationFrame(fitPentathlonFinal));
 return;
}
if(!R||!E)return;
const db=R.client(),challengeId=R.challengeId();
if(!challengeId)return;
let uid=null,challenge=null,record=null,channel=null,poll=null,pending=[],saving=false,lastInputTurn=null,sceneReady=false,sceneConfigured=false,sceneLoading=null,activeMatchId=null,entering=null;
let bootReady=false,resumeMatchId=null;
let seerPanel=null,seerLocked=false,seerToken=null;
let seerUncertain=false,seerRecovering=false,seerRetry=null,seerClosed=false;
let lastCompletionPopupKey=null,stageReadyError='',cancelled=false;
const copy=o=>JSON.parse(JSON.stringify(o));
const clean=o=>{const a=copy(o);delete a.undo;return a};
const manualGuard=window.DartArenaManualLegGuard?.create(()=>render());
const game=()=>record?.state,stage=()=>game()?.current;
let matchPlayerIds=null,preferredPlayerNames=null;
const player=()=>matchPlayerIds?matchPlayerIds.indexOf(uid):(uid===challenge?.challenger_id?0:1);
const isCancelled=()=>cancelled||(!!activeMatchId&&window.DartArenaMatchEngineState?.match?.()?.id===activeMatchId&&window.DartArenaMatchEngineState.match().status==='cancelled');
const mine=()=>!seerUncertain&&!isCancelled()&&game()?.status==='playing'&&stage()?.turn===player();
const readyMask=()=>Number(record?.stage_ready_mask||0);
const ownReady=()=>player()>=0&&!!(readyMask() & (1 << player()));
const msg=(s,bad=false)=>{const el=$('ptMessage');if(el){el.textContent=s;el.classList.toggle('error',bad)}};
// Keep the authoritative version checks and never edit through a pending SEER visit.
function canCorrectPentathlon(){
 if(seerUncertain){msg('Venter på bekreftet kampstatus.',true);return false}
 if(seerLocked&&seerPanel?.canEditPrevious?.()!==true){msg('Vent til skiven er tom og runden er registrert før du korrigerer.',true);return false}
 return !saving&&!isCancelled();
}
function node(tag,cls,value){const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el}

function presentCancellation(){
 if(cancelled)return;
 cancelled=true;pending=[];clearTimeout(seerRetry);seerRetry=null;seerPanel?.stop();
 for(const id of ['ptStageOverlay','ptResultsOverlay','ptPointsOverlay']){
   const el=$(id);if(el)el.hidden=true;
 }
 for(const id of ['ptInput','ptXSubmit','ptSSubmit','ptAdvance','cancelMatchBtn']){
   const el=$(id);if(el)el.disabled=true;
 }
 const status=$('ptStatus');if(status)status.textContent='Avbrutt';
 window.DartArenaCancelledMatchModal?.show?.();
}
function setup(){
 document.addEventListener('keydown',e=>{
   if(!sceneReady||!record||isCancelled()||saving||seerUncertain||e.repeat||e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
   if(['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)||e.target?.isContentEditable)return;
   if((manualGuard?.blocked()||seerLocked)&&game().status==='playing')return;
   if(e.key==='Enter'){
     if(game().status==='review'){e.preventDefault();advance()}
     else if(mine()){e.preventDefault();stage().kind==='x01'?$('ptInput')?.focus():submitSpecial()}
   }else if(e.key==='Backspace'&&pending.length){e.preventDefault();pending.pop();render()}
   else if(mine()&&stage().kind!=='x01'){
     const b=[...$('ptChoices').querySelectorAll('button')].find(b=>b.dataset.key===e.key);
     if(b){e.preventDefault();b.click()}
   }
 });
}
// Shared by scene setup and render: focus the action, never the dialog card.
function focusStageAction(){
 const action=$('ptReview')?.hidden ? $('ptCloseStageModal') : $('ptAdvance');
 action?.focus({preventScroll:true});
}
async function ensureScene(){
 if(sceneReady)return;
 if(sceneLoading)return sceneLoading;
 sceneLoading=(async()=>{
   const host=window.DartArenaMatchSceneHost;
   if(!host)throw Error('Eksisterende X01-kamprom er ikke tilgjengelig.');
   // The shared X01 bridge may already have entered this scene.
   // Use the exact same stage/DOM transition as the existing X01 Online room.
   // The host moves existing video elements; no new media stream is created.
   await host.prepare();
   // X01 handoff may already have entered the stage and renamed it to matchView.
   const scene=document.getElementById('daMatchStage')||document.getElementById('matchView');
   if(!sceneConfigured){
   const panel=scene?.querySelector('.match-grid');
   const score=panel?.querySelector('.score-card');
   const aside=panel?.querySelector('.match-info');
   if(!scene||!panel||!score||!aside)throw Error('X01-kamprommet mangler sin opprinnelige layout.');
   panel.id='ptPanel';
   const names={
     matchP1:'ptCard0',matchP2:'ptCard1',matchName1:'ptName0',matchName2:'ptName1',
     matchScore1:'ptScore0',matchScore2:'ptScore1',matchLegs1:'ptDetail0',
     matchLegs2:'ptDetail1',matchScoreInput:'ptInput',matchScoreBtn:'ptXSubmit',
     matchMessage:'ptMessage',matchStatus:'ptStatus',turnText:'ptTurn'
   };
   for(const [source,dest] of Object.entries(names)){
     // X01 opponent-focus moves matchScoreInput and matchScoreBtn out of
     // .match-grid into the shared #focusInputDock. Look up the element in
     // the complete ORIGINAL X01 match scene, never only the score sidebar.
     const element=scene.querySelector('#'+source);
     if(!element)throw Error('X01-felt mangler: '+source);
     element.id=dest;
   }
   for(let i=0;i<2;i++){
     const card=panel.querySelector('#ptCard'+i),sets=card?.querySelector('.match-sets');
     if(!sets)throw Error('X01-spillerstatistikk mangler');
     sets.classList.add('hidden');
     const darts=node('div','live-darts');
     darts.innerHTML='<b id="ptDarts'+i+'">0</b><span>PILER</span>';
     const avg=node('div','live-avg');
     avg.innerHTML='<span id="ptAverageLabel'+i+'">AVG</span><b id="ptAverage'+i+'">0.00</b>';
     card.append(darts,avg);
     const detail=scene.querySelector('#ptDetail'+i);
     if(!detail)throw Error('Pentathlon: X01-poenglinje mangler for spiller '+(i+1));
     detail.classList.add('pt-live-points');
     detail.innerHTML='<span class="pt-points-pair"><span>ØVELSE</span><b id="ptStagePoints'+i+'">0 P</b></span><span class="pt-points-divider" aria-hidden="true"></span><span class="pt-points-pair"><span>TOTALT</span><b id="ptTotalPoints'+i+'">0 P</b></span>';
   }
   const players=score.querySelector('.match-players');
   if(!players)throw Error('X01-spillerkortene mangler');
   players.id='ptBoard';
   score.insertAdjacentHTML('afterbegin',"<div class=\"pt-stage\"><small id=\"ptProgressTitle\">ØVELSE 1 AV 7</small><strong id=\"ptStage\">501 · Leg 1</strong><span id=\"ptDescription\">Dobbel ut</span></div><div id=\"ptCounter\" hidden></div><div id=\"ptProgress\" class=\"pt-progress\" aria-label=\"Pentathlon-øvelser\"></div><div id=\"ptStarterInfo\" class=\"pt-starter-info\" aria-live=\"off\">Starter øvelsen: <strong id=\"ptStarterName\">–</strong></div>");
   const target=node('div','pt-target');target.id='ptTarget';
   players.after(target);
   // The original X01 throw-log markup and CSS, with Pentathlon data.
   if(!window.DartArenaThrowLogUI?.mount)
     throw Error('Den originale X01-kastloggen er ikke lastet.');
   const throwBox=window.DartArenaThrowLogUI.mount(score);
   throwBox.id='ptThrowLog';
   // opponent-focus.js owns the standard X01 scoring dock and camera PiP.
   // Its original score-entry has already moved out of score-card.
   const entry=scene.querySelector('.score-entry');
   const message=score.querySelector('#ptMessage');
   const dock=scene.querySelector('#focusInputDock');
   if(!entry||!message||!dock)throw Error('X01-scorefelt og videolayout er ikke klare.');
   entry.id='ptX01';
   const turn=node('div','pt-x01-turn');turn.id='ptX01Turn';
   dock.prepend(turn);
   dock.insertAdjacentHTML('beforeend',"<div id=\"ptSpecial\" class=\"pt-special\" hidden><div id=\"ptSpecialTurn\" class=\"pt-special-turn\"></div><div class=\"pt-special-target\"><small id=\"ptSpecialPhase\">SHANGHAI</small><strong id=\"ptSpecialTarget\">TALL 1</strong><span id=\"ptSpecialRemaining\">3 piler</span></div><div id=\"ptChoices\" class=\"pt-choices\"></div><div class=\"pt-pending\">Valgt: <b id=\"ptPending\">–</b></div><div class=\"pt-special-actions\"><button type=\"button\" id=\"ptRemove\" class=\"outline pt-special-action-key\" aria-label=\"Fjern siste, Backspace\"><span class=\"pt-special-action-name\">FJERN SISTE</span><span class=\"pt-special-action-shortcut\">BACKSPACE</span></button><button type=\"button\" id=\"ptSSubmit\" class=\"primary pt-special-action-key\" aria-label=\"Registrer, Enter\"><span class=\"pt-special-action-name\">REGISTRER</span><span class=\"pt-special-action-shortcut\">ENTER</span></button></div></div>");
   score.append(message); // Correction messages must remain visible on the opponent's turn.
   // Keep the dock where the original X01 opponent-focus module put it.
   const cameraControl=aside.querySelector('#cameraBtn');
   // Keep the existing X01 camera control visible and functional.
   // match-controls.js owns its actions; no Pentathlon-specific handlers.
   if(cameraControl)cameraControl.hidden=false;
   aside.insertAdjacentHTML('beforeend',"<div id=\"ptReview\" class=\"pt-review\" hidden><small>ØVELSE FULLFØRT</small><h3 id=\"ptReviewTitle\"></h3><p id=\"ptReviewCaption\"></p><div id=\"ptReviewDetails\"></div><button type=\"button\" id=\"ptAdvance\" class=\"primary\">Neste øvelse →</button></div><div id=\"ptFinished\" class=\"pt-finished\" hidden><small>ALLE SJU ØVELSER FULLFØRT</small><h3 id=\"ptWinner\"></h3><p id=\"ptFinalText\"></p><strong id=\"ptFinalScore\"></strong><div id=\"ptFinalDetails\" class=\"pt-final-details\"></div></div><section id=\"ptPointsGuide\" class=\"pt-points-guide\" aria-label=\"Poengregler for aktiv øvelse\"><div class=\"pt-guide-heading\">POENGOVERSIKT <small id=\"ptGuideStage\"></small></div><div id=\"ptGuideRows\" class=\"pt-guide-rows\"></div><p id=\"ptGuideNote\" class=\"pt-guide-note\"></p></section><p class=\"pt-note\">Pentathlon · ikke ranket.</p>");
   // Result list lives in a top-right action and reuses the existing table/log renderers.
   const topActions=scene.querySelector('.match-head .top-actions');
   if(!topActions)throw Error('Kamprommets toppknapper mangler.');
   const resultButton=node('button','outline','Resultatliste');
   resultButton.id='ptResultsButton';resultButton.type='button';
   resultButton.setAttribute('aria-haspopup','dialog');
   resultButton.setAttribute('aria-expanded','false');
   topActions.prepend(resultButton);
   // The points guide belongs behind an action, not inside the X01 sidebar.
   const pointsButton=node('button','outline','Poengoversikt');
   pointsButton.id='ptPointsButton';pointsButton.type='button';
   pointsButton.setAttribute('aria-haspopup','dialog');
   pointsButton.setAttribute('aria-expanded','false');
   resultButton.after(pointsButton);
   const pointsOverlay=node('div','da-dialog-layer');
   pointsOverlay.id='ptPointsOverlay';pointsOverlay.hidden=true;
   pointsOverlay.innerHTML='<div class="da-dialog-backdrop"></div><section class="da-dialog-card pt-points-modal" role="dialog" aria-modal="true" aria-labelledby="ptPointsHeading" tabindex="-1"><span class="da-dialog-kicker">PENTATHLON</span><h2 id="ptPointsHeading" class="da-dialog-title">Poengoversikt</h2><div class="pt-points-modal-body"></div><div class="da-dialog-actions"><button id="ptClosePoints" type="button" class="da-dialog-cancel">Lukk</button></div></section>';
   const rules=aside.querySelector('#ptPointsGuide');
   if(!rules)throw Error('Pentathlon-poengregler mangler');
   pointsOverlay.querySelector('.pt-points-modal-body').append(rules);
   scene.append(pointsOverlay);
   const closePoints=()=>{pointsOverlay.hidden=true;pointsButton.setAttribute('aria-expanded','false');pointsButton.focus()};
   pointsButton.onclick=()=>{pointsOverlay.hidden=false;pointsButton.setAttribute('aria-expanded','true');pointsOverlay.querySelector('.pt-points-modal')?.focus()};
   $('ptClosePoints').onclick=closePoints;
   pointsOverlay.addEventListener('click',e=>{if(e.target===pointsOverlay)closePoints()});
   document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pointsOverlay.hidden){e.preventDefault();closePoints()}});
   const resultOverlay=node('div','pt-results-overlay');
   resultOverlay.id='ptResultsOverlay';resultOverlay.hidden=true;
   resultOverlay.innerHTML='<section class="pt-results-modal" role="dialog" aria-modal="true" aria-labelledby="ptResultsHeading" tabindex="-1"><div class="pt-results-header"><h2 id="ptResultsHeading">Resultatliste · 7 øvelser</h2><button id="ptCloseResults" type="button" class="outline" aria-label="Lukk resultatliste">Lukk ×</button></div><div class="pt-results-body"><div id="ptResultsTable"></div></div></section>';
   scene.append(resultOverlay);
   // Reuse the exact existing results modal frame for stage completion.
   // Move the existing result nodes out of the narrow match-status sidebar.
   // Use the actual shared DartArena dialog components, not results-list styling.
   const stageOverlay=node('div','da-dialog-layer');
   stageOverlay.id='ptStageOverlay';stageOverlay.hidden=true;
   stageOverlay.innerHTML='<div class="da-dialog-backdrop"></div><section class="da-dialog-card pt-stage-modal" role="dialog" aria-modal="true" aria-labelledby="ptStageModalHeading" tabindex="-1"><h2 id="ptStageModalHeading" class="da-dialog-title pt-brand-heading"><span>PENTA</span><span>THLON</span></h2><div class="pt-stage-modal-body"></div><div class="da-dialog-actions"><button id="ptCloseStageModal" type="button" class="da-dialog-cancel" aria-label="Lukk øvelsesresultat">Lukk</button></div></section>';
   const modalBody=stageOverlay.querySelector('.pt-stage-modal-body');
   modalBody.append($('ptReview'),$('ptFinished'));
   // ptReview has just been moved into the detached modal. Query that
   // modal directly; the button is no longer a child of the match scene.
   const advanceButton=modalBody.querySelector('#ptAdvance');
   if(!advanceButton)throw Error('Pentathlon: Neste øvelse-knappen mangler i resultatpopupen');
   advanceButton.classList.remove('primary');
   advanceButton.classList.add('da-dialog-confirm');
   // Match the existing DartArenaDialog.show() mounting point exactly.
   // Attaching inside #matchView allowed match-room styles and layout
   // constraints to leak into the modal; dialogs belong under <body>.
   document.body.appendChild(stageOverlay);
   const closeStage=()=>{
     if(game()?.status==='review')return;
     if(game()?.status==='finished'){location.replace('./');return}
     stageOverlay.hidden=true;
     $('ptShowStageResult')?.focus();
   };
   $('ptCloseStageModal').onclick=closeStage;
   stageOverlay.addEventListener('click',e=>{if(e.target===stageOverlay)closeStage()});
   document.addEventListener('keydown',e=>{
     if(e.key==='Escape'&&!stageOverlay.hidden){e.preventDefault();closeStage()}
   });
   const showStageResult=node('button','outline','Se øvelsesresultat');
   showStageResult.id='ptShowStageResult';showStageResult.type='button';showStageResult.hidden=true;
   aside.append(showStageResult);
   showStageResult.onclick=()=>{
     stageOverlay.hidden=false;
     focusStageAction();
     requestAnimationFrame(fitPentathlonFinal);
   };
   const closeResults=()=>{
     resultOverlay.hidden=true;resultButton.setAttribute('aria-expanded','false');resultButton.focus();
   };
   resultButton.onclick=()=>{resultOverlay.hidden=false;resultButton.setAttribute('aria-expanded','true');resultOverlay.querySelector('.pt-results-modal').focus();};
   $('ptCloseResults').onclick=closeResults;
   resultOverlay.addEventListener('click',e=>{if(e.target===resultOverlay)closeResults()});
   document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!resultOverlay.hidden){e.preventDefault();closeResults()}});
   const cancel=scene.querySelector('#cancelMatchBtn');
   if(cancel){
     cancel.hidden=false;cancel.textContent='Avbryt kamp';
     cancel.onclick=async()=>{
       if(cancel.disabled)return;
       const dialog=window.DartArenaDialog;
       if(!dialog?.confirm){msg('DartArena-dialogen er ikke klar. Prøv igjen.',true);return}
       const confirmed=await dialog.confirm('Vil du avbryte Pentathlon-kampen?',{
         title:'Avbryt kamp?',kicker:'DARTARENA · PENTATHLON',
         cancelText:'Tilbake',confirmText:'Avbryt kamp',
         backdropCancel:false
       });
       if(!confirmed)return;
       cancel.disabled=true;
       window.__dartArenaOwnCancel=true;
       try{
         const {data,error}=await db.rpc('cancel_pentathlon_match_test',{p_match_id:activeMatchId});
         if(error)throw error;
         if(data!==true)throw Error('Kampen er ikke lenger aktiv.');
         await broadcast();
         location.replace('./');
       }catch(error){
         window.__dartArenaOwnCancel=false;
         cancel.disabled=false;
         await refresh();
         await dialog.alert('Kunne ikke avbryte kampen: '+(error?.message||String(error)),{
           title:'Avbrytelse feilet',kicker:'DARTARENA · PENTATHLON',tone:'danger'
         });
       }
     };
   }
   const close=scene.querySelector('#closeMatchBtn');
   if(close){close.textContent='Til hovedlobby';close.onclick=async()=>{
     if(record?.state?.status==='playing'){
       const dialog=window.DartArenaDialog;
       if(!dialog?.confirm){msg('DartArena-dialogen er ikke klar. Prøv igjen.',true);return}
       const leave=await dialog.confirm('Pentathlon-kampen pågår. Gå til hovedlobbyen?',{
         title:'Forlat kamprommet?',kicker:'DARTARENA · PENTATHLON',
         cancelText:'Tilbake',confirmText:'Til hovedlobby',backdropCancel:false
       });
       if(!leave)return;
     }
     location.replace('./');
   }}
   scene.querySelector('#matchFormat').textContent='PENTATHLON • 7 ØVELSER';
   scene.querySelector('#matchTitle').textContent='Pentathlon Online';
   // The X01 media engine bootstraps first. Detach only its score-entry
   // keyboard handler; Pentathlon owns score submission for its seven stages.
   $('ptInput').onkeydown=null;
   $('ptXSubmit').onclick=submitX01;$('ptSSubmit').onclick=submitSpecial;
   $('ptRemove').onclick=()=>{if(seerUncertain||seerLocked||saving)return;pending.pop();render()};$('ptAdvance').onclick=advance;
   $('ptInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey)submitX01(true)}});
   sceneConfigured=true;
   }
   await host.enter();
   const local=document.getElementById('localVideoCard');
   local?.classList.add('focus-local-pip');
   // Keep X01's ORIGINAL microphone button and its match-controls.js
   // handlers. Move that same DOM element beside the original camera button.
   // Do not create a second control or a Pentathlon-specific media handler.
   const mic=local?.querySelector('#micBtn');
   const camera=scene.querySelector('#cameraBtn');
   const controls=scene.querySelector('.match-info');
   if(mic&&camera&&controls){
     mic.hidden=false;
     mic.classList.add('wide');
     camera.after(mic);
   }
   document.body.classList.add('pt-online-test');
   sceneReady=true;
 })();
 try{await sceneLoading}finally{sceneLoading=null}
}

function choice(key,label,dart){
 const b=node('button','outline',label);b.type='button';b.dataset.key=key;

 // Reuse the existing Shanghai / Klokka two-line scoring buttons for
 // all special exercises. Fixed targets share key 2, independent of multiplier.
 const kind=stage()?.kind;
 if(['shanghai','clock','half'].includes(kind)&&['0','1','2','3'].includes(key)){
   b.classList.add('pt-special-hit-choice');
   const fixedHalf=kind==='half'&&!!E.currentTarget(game())?.mult;
   const name=key==='0'?'BOM':kind==='clock'?'TREFF D'+dart.n:fixedHalf?'TREFF':
     key==='1'?'SINGLE':key==='2'?'DOBBEL':'TRIPPEL';
   b.replaceChildren(
     node('span','pt-special-hit-name',name),
     node('span','pt-special-hit-key',key)
   );
 }
 const c=stage();b.disabled=manualGuard?.blocked()||seerLocked||saving||!mine()||pending.length>=Math.min(3-c.pending.length,c.kind==='clock'?42-c.used[c.turn]:3);
 b.onclick=()=>{if(b.disabled)return;pending.push(dart);render()};
 $('ptChoices').append(b);
}
function actions(){
 const c=stage(),kind=c.kind,host=$('ptChoices');host.replaceChildren();
 host.dataset.layout=kind==='shanghai'||(kind==='half'&&!E.currentTarget(game())?.mult)?'four':'two';
 if(kind==='shanghai'){
   const n=E.currentTarget(game()).number;
   choice('1','1 · SINGEL',{n,m:1});choice('2','2 · DOBBEL',{n,m:2});choice('3','3 · TRIPPEL',{n,m:3});
 }else if(kind==='clock'){
   let n=c.clockTarget[c.turn];for(const d of pending)if(d.n===n&&d.m===2)n++;
   if(n<=20)choice('2','TREFF D'+n+' · 2',{n,m:2});
 }else if(kind==='half'){
   const t=E.currentTarget(game());
   if(t.mult)choice('2','TREFF · 2',{n:t.number,m:t.mult});
   else for(const m of [1,2,3]){
     choice(String(m),(m===1?'SINGLE':m===2?'DOUBLE':'TRIPLE')+' · '+m,{n:t.number,m});
   }
 }
 if(!(kind==='clock'&&(c.clockTarget[c.turn]>20||pending.some(d=>d.n===20&&d.m===2))))
   choice('0','BOM · 0',{n:0,m:0});
}
function stLabel(i){return E.STAGES[i]?.label||'Pentathlon'}

// Compact stage-specific scoring reference. No changes to scoring rules.
// Presentation only: use points already awarded by the authoritative stage
// summary. A checkout's score points, leg win and speed bonus are distinct.
function stagePointBreakdown(summary,p){
 const total=summary?.pent?.[p];
 if(!Number.isSafeInteger(total)||total<0||!Array.isArray(summary?.entries))return null;
 if(!['x01','shanghai','clock','half'].includes(summary.kind))return null;
 if(summary.kind==='shanghai'){
   // Show each target independently, including scoreless rounds.
   const rounds=Array.from({length:9},()=>({hits:[],points:0,extra:0}));
   for(const e of summary.entries){
     if(e.player!==p)continue;
     const target=/^TALL ([1-9])$/.exec(e.target||'');
     if(e.type!=='dart'||!target||!Number.isSafeInteger(e.bonus)||e.bonus<0)return null;
     const n=Number(target[1]),round=rounds[n-1],extra=e.shanghai===true?6:0;
     const hit=e.bonus-extra;
     if(round.hits.length>=3||hit<0||hit>3)return null;
     if(hit>0&&e.hit!==['','S','D','T'][hit]+n)return null;
     round.hits.push(['–','S','D','T'][hit]);
     round.points+=e.bonus;round.extra+=extra;
   }
   if(rounds.some(r=>r.hits.length!==3||r.extra!== (['S','D','T'].every(h=>r.hits.includes(h))?6:0))||
      rounds.reduce((sum,r)=>sum+r.points,0)!==total)return null;
   return rounds.map((r,i)=>({label:(i+1)+': '+r.hits.join(' · ')+(r.extra?' (+6)':''),count:1,points:r.points}));
 }
 const groups=new Map();
 let valid=true;
 const add=(label,points,order)=>{
   if(!Number.isSafeInteger(points)||points<0){valid=false;return}
   if(!points)return;
   const row=groups.get(label)||{label,count:0,points:0,order};
   row.count++;row.points+=points;groups.set(label,row);
 };
 for(const e of summary.entries){
   if(e.player!==p)continue;
   const bonus=e.bonus;
   if(!Number.isSafeInteger(bonus)||bonus<0){valid=false;break}
   if(!bonus)continue;
   if(summary.kind==='x01'){
     if(e.type!=='visit'||e.bust){valid=false;break}
     const leg=e.legPoints??0,speed=e.speedBonus??0;
     if(!Number.isSafeInteger(leg)||leg<0||!Number.isSafeInteger(speed)||speed<0){valid=false;break}
     const label=e.checkout?e.score+' utgang':e.score===180?'180':e.score>=160?'160–179':e.score>=131?'131–159':'95–130';
     add(label,bonus-leg-speed,e.checkout?4:e.score===180?0:e.score>=160?1:e.score>=131?2:3);
     add('Vunnet leg',leg,5);
     add(summary.used?.[p]+'-pilers leg',speed,6);
   }else if(summary.kind==='clock'){
     const extra=e.finishBonus??0;
     add('Riktig dobbel',bonus-extra,1);
     add('Ubrukte piler',extra,2);
   }else{
     const label=e.hit==='BULL 50'?'Bull 50':e.hit?.startsWith('S')?'Single':e.hit?.startsWith('D')?'Dobbel':e.hit?.startsWith('T')?'Trippel':null;
     if(!label){valid=false;break}
     add(label,bonus,label==='Single'?1:label==='Dobbel'?2:label==='Trippel'?3:4);
   }
 }
 const rows=[...groups.values()].sort((a,b)=>a.order-b.order||a.label.localeCompare(b.label));
 if(!valid||rows.reduce((sum,row)=>sum+row.points,0)!==total)return null;
 return rows.map(({label,count,points})=>({label,count,points}));
}
function renderStagePointBreakdown(summary,p){
 const box=node('div','pt-stage-point-breakdown');
 const rows=stagePointBreakdown(summary,p);
 if(!rows){box.append(node('span','pt-stage-point-empty','Poengfordeling utilgjengelig'));return box}
 if(!rows.length){box.append(node('span','pt-stage-point-empty','Ingen poeng i øvelsen'));return box}
 for(const row of rows){
   const line=node('div','pt-stage-point-row');
   const quantity=row.label==='Ubrukte piler'?row.points+' stk':row.count>1?row.count+' stk':'';
   line.append(node('span','pt-stage-point-label',row.label+(quantity?' × '+(row.label==='Ubrukte piler'?row.points:row.count):'')),node('b','pt-stage-point-value',row.points+' P'));
   box.append(line);
 }
 return box;
}

function renderPointsGuide(s){
 const index=Math.min(s.stageIndex,E.STAGES.length-1),info=E.STAGES[index];
 if(!info)return;
 const groups=[];
 let note='';
 if(info.kind==='x01'){
   groups.push({title:'KAST / LEG',rows:[['95–130','+1 P'],['131–159','+2 P'],['160–180','+3 P'],['Vunnet leg','+2 P']]});
   groups.push({title:'UTSJEKK',rows:[['9 piler','+10 P'],['10–12 piler','+4 P'],['13–15 piler','+3 P'],['16–18 piler','+2 P'],['19–21 piler','+1 P']]});
   note='Bust: 0 P · Utsjekkbonus kommer i tillegg.';
 }else if(info.kind==='shanghai'){
   groups.push({title:'RIKTIG TALL',rows:[['Single','+1 P'],['Dobbel','+2 P'],['Trippel','+3 P'],['S + D + T i runden','+6 P']]});
   note='Tall 1–9 · Tre piler per tall · Feil tall: 0 P.';
 }else if(info.kind==='clock'){
   groups.push({title:'KLOKKA RUNDT',rows:[['Riktig dobbel','+2 P'],['Fullført D20','+1 P per ubrukt pil']]});
   note='D1–D20 · Maks 42 piler hver.';
 }else if(info.kind==='half'){
   groups.push({title:'HALF-IT',rows:[['20 / 16 / 14 / 17','0 P*'],['D7','+2 P'],['T10','+3 P'],['Bull 50','+2 P']]});
   note='*Kjent feil: vanlige tallmål gir foreløpig 0 P i motoren.';
 }
 $('ptGuideStage').textContent=info.label;
 const host=$('ptGuideRows');host.replaceChildren();
 host.classList.toggle('pt-guide-two-cols',groups.length===2);
 for(const group of groups){
   const col=node('div','pt-guide-group');
   col.append(node('div','pt-guide-subhead',group.title));
   for(const [label,amount] of group.rows){
     const line=node('div','pt-guide-row');
     line.append(node('span','',label),node('strong','',amount));
     col.append(line);
   }
   host.append(col);
 }
 $('ptGuideNote').textContent=note;
}
// The standard X01 throw-log UI, with Pentathlon's own score persistence.
function renderPentathlonThrows(s,c){
 const box=$('ptThrowLog');
 if(!box)return;
 box.hidden=s.status==='finished';
 const entries=(c.entries||[]).map((entry,index)=>({...entry,id:index}));
 const own=entries.filter(t=>t.player===player());
 window.DartArenaThrowLogUI?.orderRows?.(box,player()===0);
 const other=entries.filter(t=>t.player!==player());
 const editable=new Set(s.status==='playing'?
   (c.kind==='x01'?own.filter(t=>t.type==='visit'&&!t.checkout):
    ['shanghai','clock','half'].includes(c.kind)?own.filter(t=>t.type==='dart'):[]).slice(-3).map(t=>t.id):[]);
 const hint=box.querySelector('.throw-log-head small');
 if(hint)hint.textContent=['x01','shanghai','clock','half'].includes(c.kind)?'Trykk på et av dine siste kast for å korrigere':'Kastoversikt for denne øvelsen';
 const draw=(id,visits)=>{
   const dest=$(id);if(!dest)return;
   dest.replaceChildren();
   const latest=visits.slice(-3);
   if(!latest.length){dest.append(node('div','throw-empty','Ingen kast ennå'));return}
   for(const t of latest){
     const label=t.type==='visit'?
       (t.checkout?t.score+' ('+t.darts+'p)':String(t.score)):
       t.hit;
     if(editable.has(t.id)){
       const b=node('button','throw-chip editable');
       b.type='button';b.title='Korriger '+label;
       b.setAttribute('aria-label','Korriger kast '+label);
       b.append(node('span','',label),node('span','throw-edit-icon','✎'));
       b.onclick=()=>c.kind==='shanghai'?correctPentathlonShanghaiDart(t.id):
         c.kind==='clock'?correctPentathlonClockDart(t.id):c.kind==='half'?correctPentathlonHalfDart(t.id):correctPentathlonVisit(t.id);
       dest.append(b);
     }else dest.append(node('span','throw-chip',label));
   }
 };
 draw('myThrowRows',own);draw('oppThrowRows',other);
}
async function correctPentathlonClockDart(index){
 if(!canCorrectPentathlon())return;
 if(saving||!record||game()?.status!=='playing'||stage()?.kind!=='clock')return;
 const entry=stage().entries[index],me=player();
 const own=stage().entries.map((e,i)=>e.player===me&&e.type==='dart'?i:-1).filter(i=>i>=0);
 if(!entry||entry.player!==me||!own.slice(-3).includes(index)){
   msg('Bare dine tre siste Klokka rundt-piler kan korrigeres.',true);return;
 }
 const ui=window.DartArenaDialog;
 if(!ui?.prompt){msg('DartArena-dialogen er ikke tilgjengelig.',true);return}
 const hit=entry.hit==='BOM'?0:2,version=record.version,stageIndex=game().stageIndex;
 const raw=await ui.prompt('Korriger '+entry.hit+' på '+entry.target+'. Velg riktig treff.',{
   title:'Korriger Klokka rundt-kast',kicker:'DARTARENA · KAMPROM',
   inputLabel:'0 BOM · 2 TREFF DOBBEL',
   inputType:'text',inputMode:'numeric',value:String(hit),
   confirmText:'Lagre endring',cancelText:'Avbryt'
 });
 if(raw===null)return;
 if(!/^[02]$/.test(String(raw).trim())){
   msg('Velg 0 (BOM) eller 2 (dobbel).',true);return;
 }
 const corrected=Number(raw);
 if(corrected===hit)return;
 if(!record||record.version!==version||game().stageIndex!==stageIndex){
   msg('Kastloggen er endret. Kontroller siste kast og prøv igjen.',true);return;
 }
 if(!canCorrectPentathlon())return;
 // Validate against the regular Pentathlon clock engine before persisting.
 try{E.correctClockDart(game(),index,corrected,me)}
 catch(error){msg(error?.message||String(error),true);return}
 saving=true;render();
 try{
   const {data,error}=await db.rpc('correct_pentathlon_clock_dart',{
     p_challenge_id:challengeId,p_expected_version:version,
     p_entry_index:index,p_hit:corrected
   });
   if(error)throw error;
   record=data;pending=[];render();msg('Klokka rundt-kast korrigert.');await broadcast();
 }catch(error){
   msg('Kunne ikke korrigere kastet: '+(error?.message||error),true);
   await refresh();
 }finally{saving=false;if(record)render()}
}
async function correctPentathlonShanghaiDart(index){
 if(!canCorrectPentathlon())return;
 if(saving||!record||game()?.status!=='playing'||stage()?.kind!=='shanghai')return;
 const entry=stage().entries[index],me=player();
 const own=stage().entries.map((e,i)=>e.player===me&&e.type==='dart'?i:-1).filter(i=>i>=0);
 if(!entry||entry.player!==me||!own.slice(-3).includes(index)){
   msg('Du kan bare korrigere dine tre siste Shanghai-piler.',true);return;
 }
 const ui=window.DartArenaDialog;
 if(!ui?.prompt){msg('DartArena-dialogen er ikke tilgjengelig.',true);return}
 const multiplier=entry.hit==='BOM'?0:({S:1,D:2,T:3})[entry.hit[0]];
 const version=record.version,stageIndex=game().stageIndex;
 const raw=await ui.prompt('Korriger '+entry.hit+' på '+entry.target+'. Velg riktig treff.',{
   title:'Korriger Shanghai-kast',kicker:'DARTARENA · KAMPROM',
   inputLabel:'0 BOM · 1 SINGEL · 2 DOBBEL · 3 TRIPPEL',
   inputType:'text',inputMode:'numeric',value:String(multiplier),
   confirmText:'Lagre endring',cancelText:'Avbryt'
 });
 if(raw===null)return;
 if(!/^[0123]$/.test(String(raw).trim())){
   msg('Velg 0, 1, 2 eller 3.',true);return;
 }
 const nextMultiplier=Number(raw);
 if(nextMultiplier===multiplier)return;
 if(!record||record.version!==version||game().stageIndex!==stageIndex){
   msg('Kastloggen er endret. Kontroller siste kast og prøv igjen.',true);return;
 }
 if(!canCorrectPentathlon())return;
 // Use the same engine calculation as the local Pentathlon game before
 // submitting. Supabase independently recalculates and authorizes the change.
 try{E.correctShanghaiDart(game(),index,nextMultiplier,me)}
 catch(error){msg(error?.message||String(error),true);return}
 saving=true;render();
 try{
   const {data,error}=await db.rpc('correct_pentathlon_shanghai_dart',{
     p_challenge_id:challengeId,p_expected_version:version,
     p_entry_index:index,p_multiplier:nextMultiplier
   });
   if(error)throw error;
   record=data;pending=[];render();msg('Shanghai-kast korrigert.');await broadcast();
 }catch(error){
   msg('Kunne ikke korrigere kastet: '+(error?.message||error),true);
   await refresh();
 }finally{saving=false;if(record)render()}
}
async function correctPentathlonHalfDart(index){
 if(!canCorrectPentathlon())return;
 if(saving||!record||isCancelled()||game()?.status!=='playing'||stage()?.kind!=='half')return;
 const entry=stage().entries[index],me=player(),version=record.version;
 const own=stage().entries.map((e,i)=>e.player===me&&e.type==='dart'?i:-1).filter(i=>i>=0);
 if(!entry||!own.slice(-3).includes(index))return;
 const fixed=['D7','T10','BULL 50'].includes(entry.target);
 const key=entry.hit==='BOM'?0:fixed?2:({S:1,D:2,T:3})[entry.hit[0]];
 const dialog=window.DartArenaDialog;if(!dialog?.prompt)return;
 const raw=await dialog.prompt('Korriger '+entry.hit+' på '+entry.target+'.',{title:'Korriger Half-It-pil',kicker:'DARTARENA · KAMPROM',inputLabel:fixed?'0 BOM · 2 TREFF':'0 BOM · 1 SINGLE · 2 DOBBEL · 3 TRIPPEL',inputType:'text',inputMode:'numeric',value:String(key),confirmText:'Lagre endring',cancelText:'Avbryt'});
 if(raw===null)return;
 const value=String(raw).trim();if(!(fixed?/^[02]$/:/^[0123]$/).test(value)){msg('Ugyldig treffvalg.',true);return}
 if(Number(value)===key)return;
 if(!record||record.version!==version||isCancelled()){msg('Kampstatus er endret. Prøv igjen.',true);return}
 if(!canCorrectPentathlon())return;
 let next;try{next=E.correctHalfDart(game(),index,Number(value),me)}catch(e){msg(e.message,true);return}
 saving=true;render();
 try{
   const {data,error}=await db.rpc('correct_pentathlon_half_dart',{p_challenge_id:challengeId,p_expected_version:version,p_next:next});
   if(error)throw error;
   if(!record||data.version>=record.version)record=data;
   pending=[];render();msg('Half-It-pil korrigert.');await broadcast();
 }catch(e){msg('Kunne ikke korrigere: '+(e?.message||e),true);await refresh()}
 finally{saving=false;if(record)render()}
}
async function correctPentathlonVisit(index){
 if(!canCorrectPentathlon())return;
 if(saving||checkoutPending||!record||game()?.status!=='playing'||stage()?.kind!=='x01')return;
 const current=game(),selected=current.current.entries[index],me=player();
 const mineEntries=current.current.entries.map((e,i)=>e.type==='visit'&&e.player===me?i:-1).filter(i=>i>=0);
 if(!selected||selected.player!==me||selected.checkout||!mineEntries.slice(-3).includes(index)){
   msg('Kun dine tre siste kast i aktivt X01-leg kan korrigeres.',true);return;
 }
 const ui=window.DartArenaDialog;
 if(!ui?.prompt){msg('DartArena-dialogen er ikke tilgjengelig.',true);return}
 const expectedVersion=record.version,expectedStage=current.stageIndex;
 const raw=await ui.prompt('Endre registrert kast fra '+selected.attempt+' til riktig poengsum.',{
   title:'Korriger kast',kicker:'DARTARENA · KAMPROM',
   inputLabel:'NY SCORE (0–180)',inputType:'text',inputMode:'numeric',
   value:String(selected.attempt),confirmText:'Lagre endring',cancelText:'Avbryt'
 });
 if(raw===null)return;
 const value=String(raw).trim();
 if(!/^\d{1,3}$/.test(value)||!E.isScore(Number(value))){
   msg('Score må være et heltall fra 0 til 180.',true);return;
 }
 if(Number(value)===selected.attempt)return;
 if(record.version!==expectedVersion||game().stageIndex!==expectedStage){
   msg('Kampstatus er endret. Kontroller de siste kastene før du prøver igjen.',true);return;
 }
 const score=Number(value),entries=current.current.entries;
 const before=current.current.start-entries.slice(0,index).filter(e=>e.player===me).reduce((sum,e)=>sum+e.score,0);
 let darts=null;
 if(score===before){
   if(index!==entries.length-1){msg('Senere kast er registrert. Checkout må korrigeres før neste kast.',true);return}
   const checkout=window.DartArenaCheckout;
   if(!checkout?.askDarts||!checkout.possibleDarts(score).length){msg('Ugyldig checkout eller checkout-dialogen er utilgjengelig.',true);return}
   checkoutPending=true;
   try{darts=await checkout.askDarts(score)}
   catch(error){msg(error?.message||String(error),true);return}
   finally{checkoutPending=false}
   if(!darts)return;
 }
 if(!record||record.version!==expectedVersion||game()?.stageIndex!==expectedStage||game()?.status!=='playing'||saving||seerUncertain||isCancelled()){
   msg('Kampstatus er endret. Ingen korrigering er lagret.',true);return;
 }
 try{
   if(!canCorrectPentathlon())return;
   const next=E.correctX01Visit(game(),index,score,me,darts);
   await save('correct',next);
 }catch(error){msg(error?.message||String(error),true)}
}
// Use the same DartArena X01 result-card vocabulary while showing
// only statistics preserved by Pentathlon's seven stage summaries.
// Match X01's fit-to-window principle: fit the entire completed result
// instead of scrolling inside its card. Zoom affects layout (unlike a
// transform) and avoids the clipped dialog seen with tall seven-stage results.
function fitPentathlonFinal(){
 const overlay=$('ptStageOverlay'),card=overlay?.querySelector('.pt-stage-modal');
 if(!overlay||overlay.hidden||!card||$('ptFinished')?.hidden)return;
 card.style.zoom='1';
 const bounds=card.getBoundingClientRect();
 const h=Math.max(card.scrollHeight,bounds.height);
 const w=Math.max(card.scrollWidth,bounds.width);
 if(!h||!w)return;
 const factor=Math.min(1,(window.innerHeight-20)/h,(window.innerWidth-20)/w);
 card.style.zoom=String(Math.max(.2,factor));
}
window.addEventListener('resize',()=>requestAnimationFrame(fitPentathlonFinal));
// The existing live stage dialog and archived result share the X01 final surface.
function preparePentathlonFinalSurface(){
 const overlay=$('ptStageOverlay'),card=overlay?.querySelector('.pt-stage-modal'),finished=$('ptFinished');
 if(!overlay||!card||!finished)return;
 overlay.classList.add('da-result-overlay','pt-standard-final');
 overlay.classList.remove('da-dialog-layer');
 card.classList.add('da-result-card','da-result-card--match');
 card.classList.remove('da-dialog-card');
 card.setAttribute('aria-labelledby','ptWinner');
 document.body.classList.add('da-result-open');
 const kicker=finished.querySelector(':scope > small');
 if(kicker){kicker.textContent='KAMP FERDIG';kicker.classList.add('da-result-kicker')}
 $('ptWinner').classList.add('da-result-title');
 $('ptFinalText').classList.add('da-result-sub');
 $('ptFinalScore').classList.add('da-result-scorebox');
 const action=$('ptFinishedLobby')||$('ptCloseStageModal');
 if(action){action.classList.remove('da-dialog-cancel');action.classList.add('primary');action.parentElement.classList.add('da-result-actions');action.textContent='Til hovedlobby'}
}
function pentathlonResultOrder(s){return s.total[1]>s.total[0]?[1,0]:[0,1]}
function renderPentathlonFinalScore(s){
 const order=pentathlonResultOrder(s);
 $('ptFinalScore').replaceChildren(document.createTextNode(String(s.total[order[0]])),node('span','','–'),document.createTextNode(String(s.total[order[1]])));
}
// Present the winner identically in live and archived result screens.
function renderPentathlonWinner(label,hasWinner){
 const heading=$('ptWinner');
 if(!heading)return;
 heading.replaceChildren();
 if(hasWinner){
   // Existing role-visuals.js adds OWNER/ADMIN immediately after this
   // exact player-name element, as in Online X01.
   const name=String(label).replace(/ vant$/,'');
   heading.append(node('span','da-result-winner-name',name),node('span','',' vant!'));
 }else heading.append(node('span','',label));
 window.DartArenaRoleVisuals?.scan?.(heading);
}
function renderFinalPentathlon(s){
 const root=$('ptFinalDetails');
 if(!root)return;
 root.replaceChildren();
 const summaries=s.summaries||[];
 const totalWins=[0,0],xDarts=[0,0],xScored=[0,0],tons=[0,0];
 for(const stage of summaries){
   if(!stage||!Array.isArray(stage.pent))continue;
   if(stage.pent[0]!==stage.pent[1])totalWins[stage.pent[0]>stage.pent[1]?0:1]++;
   for(let p=0;p<2;p++){
     if(stage.kind==='x01'){
       xDarts[p]+=Number(stage.used?.[p]||0);
       // Archived records contain aggregates rather than private visit entries.
       if(Array.isArray(stage.x01_score)&&Array.isArray(stage.x01_tons)&&document.body?.dataset.hofArchive==='true'){
         xScored[p]+=Number(stage.x01_score[p]||0);tons[p]+=Number(stage.x01_tons[p]||0);
       }else for(const e of stage.entries||[]){
         if(e.type!=='visit'||e.player!==p)continue;
         xScored[p]+=Number(e.score||0);
         if(Number(e.score||0)>=100)tons[p]++;
       }
     }
   }
 }
 const names=node('div','pt-final-players da-result-stats'),order=pentathlonResultOrder(s);
 for(const p of order){
   const isWinner=s.total[0]!==s.total[1]&&s.total[p]>s.total[1-p];
   const card=node('article','pt-final-player da-result-statcard');
   if(isWinner)card.classList.add('winner');
   const header=node('div','da-result-playerhead'),identity=node('div','pt-final-player-identity');
   const badge=node('span','da-result-winner-badge','VINNER');
   if(!isWinner){badge.style.visibility='hidden';badge.setAttribute('aria-hidden','true')}
   identity.append(node('div','pt-final-player-name da-result-stat-name',s.players[p]),badge);
   header.append(node('div','da-result-playericon',isWinner?'♛':String(s.players[p]||'?').trim().slice(0,1).toUpperCase()),identity);
   card.append(header);
   const stats=node('div','pt-final-player-stats da-result-statlist');
   for(const [label,value] of [
     ['TOTALPOENG',String(s.total[p])],
     ['Vunne øvelser',String(totalWins[p])],
     ['X01-snitt',xDarts[p]?(xScored[p]*3/xDarts[p]).toFixed(2):'–'],
     ['X01-kast 100+',String(tons[p])]
   ]){
     const line=node('div','pt-final-stat da-result-statrow');
     line.append(node('span','',label),node('b','',value));
     stats.append(line);
   }
   card.append(stats);names.append(card);
 }
 root.append(names);
 // RoleVisuals is the same module that decorates names everywhere else.
 // It reads the authenticated user's public role records itself.
 window.DartArenaRoleVisuals?.scan?.(names);
 window.dispatchEvent(new Event('dartarena:roles-content-rendered'));
 const section=node('section','pt-final-breakdown');
 section.append(node('h4','','RESULTAT PER ØVELSE'));
 const scroll=node('div','pt-final-table-scroll'),table=node('table','pt-final-table');
 const thead=node('thead'),head=node('tr');
 head.append(node('th','','ØVELSE'),node('th','',s.players[order[0]]),
   node('th','',s.players[order[1]]),node('th','','BEST'));
 thead.append(head);table.append(thead);
 const tbody=node('tbody');
 E.STAGES.forEach((def,i)=>{
   const item=summaries[i],tr=node('tr');
   const label=node('td','pt-final-stage-name');
   label.append(node('strong','',(i+1)+'. '+def.label));
   const details=[];
   if(item?.kind==='x01'){
     const winner=item.winner;
     if(winner===0||winner===1)details.push('Leg: '+s.players[winner]);
   }else if(item?.kind==='shanghai')details.push('1–9 · S/D/T');
   else if(item?.kind==='clock')details.push('D1–D20');
   else if(item?.kind==='half')details.push('7 runder');
   if(item?.used)details.push('Piler: '+item.used[0]+' / '+item.used[1]);
   if(details.length)label.append(node('small','',details.join(' · ')));
   tr.append(label);
   const a=Number(item?.pent?.[0]||0),b=Number(item?.pent?.[1]||0);
   for(const p of order)tr.append(node('td',item&&item.pent[p]>item.pent[1-p]?'pt-final-high':'',item?Number(item.pent[p]||0)+' P':'–'));
   tr.append(node('td','pt-final-stage-winner',item?(a===b?'Lik':a>b?s.players[0]:s.players[1]):'–'));
   tbody.append(tr);
 });
 const footer=node('tr','pt-final-total');
 footer.append(node('td','','TOTALT'),node('td','',s.total[order[0]]+' P'),
   node('td','',s.total[order[1]]+' P'),
   node('td','',s.total[0]===s.total[1]?'Uavgjort':s.players[s.total[0]>s.total[1]?0:1]));
 tbody.append(footer);table.append(tbody);scroll.append(table);section.append(scroll);
 root.append(section);
 root.append(node('p','pt-final-footnote',
   'X01-snitt og 100+ gjelder kun 501, 1001 og 2001. Øvrige poeng inngår i totalsummen.'));
}
function renderPentathlonTarget(s,queued=[]){
 const c=s.current,el=$('ptTarget');
 const live=s.status==='playing'&&c.kind!=='x01';
 let label='';
 if(live){
   label=E.currentTarget(s)?.label||'';
   if(c.kind==='clock'){
     let n=c.clockTarget[c.turn];
     for(const dart of queued)if(dart.n===n&&dart.m===2)n++;
     label=n>20?'D20 FULLFØRT':'D'+n;
   }
 }
 el.hidden=!live;
 el.textContent=label;
 return label;
}
function render(){
 // The shared focus layout removes its scoring dock on pagehide. Late
 // SEER/layout or realtime callbacks must never render into that old scene.
 if(seerClosed||!record||!sceneReady)return;
 if(isCancelled()){presentCancellation();return}
 const panel=$('ptPanel'),raw=game(),s=preferredPlayerNames?{...raw,players:preferredPlayerNames}:raw,c=s.current;
 panel.hidden=false;
 manualGuard?.observe(s);
 const live=s.status==='playing',review=s.status==='review',finished=s.status==='finished';
 // X01 opponent-focus watches this existing grid class to position own
 // camera and the score input. Keep it in sync with Pentathlon turn state.
 $('videoGrid')?.classList.toggle('opponent-throwing',live&&!mine());
 document.body.classList.toggle('opponent-focus',live&&!mine());
 document.body.classList.toggle('own-turn-focus',live&&mine());
 document.body.classList.toggle('pt-special-turn',live&&mine()&&c.kind!=='x01'&&!seerLocked);
 document.body.classList.toggle('seer-online-active',live&&seerLocked);
 // Shanghai keeps its own buttons but follows X01's standard turn-based
 // scoring-dock visibility. No scoring panel on the opponent's turn.
 document.body.classList.toggle('pt-shanghai-active',live&&c.kind==='shanghai');
 const st=E.STAGES[s.stageIndex];
 renderPointsGuide(s);
 $('ptProgressTitle').textContent=finished?'PENTATHLON FULLFØRT':'ØVELSE '+(s.stageIndex+1)+' AV '+E.STAGES.length;
 const formatEl=$('matchFormat');
 if(formatEl)formatEl.textContent=finished?'PENTATHLON · FULLFØRT':'PENTATHLON · '+(s.stageIndex+1)+'/7 · '+stLabel(s.stageIndex);
 const titleEl=$('matchTitle');if(titleEl){titleEl.setAttribute('data-no-i18n','');titleEl.textContent=s.players[0]+' vs '+s.players[1];}
 const progress=$('ptProgress');progress.replaceChildren();
 E.STAGES.forEach((item,i)=>{
   const step=node('div',s.summaries[i]?'done':i===s.stageIndex?'active':'',String(i+1));
   step.title=item.caption||item.label;progress.append(step);
 });
 $('ptCounter').textContent=finished?'FULLFØRT':'ØVELSE '+(s.stageIndex+1);
 $('ptStage').textContent=st?.label||'Pentathlon';
 $('ptDescription').textContent=st?.caption||'';
 $('ptStarterName').textContent=s.players[c.starter]||'Spiller';
 $('ptTurn').textContent=live?s.players[c.turn]+' kaster':review?'ØVELSE FULLFØRT':'KAMP FULLFØRT';
 for(let i=0;i<2;i++){
   const entries=c.entries.filter(e=>e.player===i);
   const scored=entries.filter(e=>e.type==='visit').reduce((sum,e)=>sum+Number(e.score||0),0);
   const visits=Math.ceil(c.used[i]/3);
   const x01=c.kind==='x01';
   const avg=x01?(c.used[i]?scored*3/c.used[i]:0):(visits?c.pent[i]/visits:0);
   const nameEl=$('ptName'+i);
   nameEl.textContent=s.players[i];
   if(c.starter===i&&live){
     const marker=window.DartArenaLegStarterMarkerUI?.create?.();
     if(marker){
       marker.title='Starter denne øvelsen';
       marker.setAttribute('aria-label','Starter denne øvelsen');
       nameEl.appendChild(marker);
     }
   }
   $('ptScore'+i).textContent=x01?c.remaining[i]:c.kind==='half'?c.halfScores[i]:c.pent[i];
   $('ptDarts'+i).textContent=c.used[i];
   $('ptAverage'+i).textContent=avg.toFixed(2);
   $('ptAverageLabel'+i).textContent=x01?'AVG':'P/R';
   $('ptStagePoints'+i).textContent=c.pent[i]+' P';
   $('ptTotalPoints'+i).textContent=(s.total[i]+(live?c.pent[i]:0))+' P';
   const scoreCard=panel.querySelector('#ptCard'+i);
   if(!scoreCard)throw Error('Pentathlon: spillerkort '+(i+1)+' mangler');
   scoreCard.classList.toggle('active',live&&c.turn===i);
 }
 // Keep original X01 scorecards visible through the result screen.
 const specialLabel=renderPentathlonTarget(s,mine()?pending:[]);
 $('ptX01').hidden=!live||c.kind!=='x01';
 $('ptSpecial').hidden=!live||c.kind==='x01';
 $('ptReview').hidden=!review;
 $('ptFinished').hidden=!finished;
 $('ptShowStageResult').hidden=!finished;
 $('ptCloseStageModal').hidden=review;
 $('ptCloseStageModal').textContent=finished?'Til hovedlobby':'Lukk';
 $('ptCloseStageModal').setAttribute('aria-label',finished?'Til hovedlobby':'Lukk øvelsesresultat');
 $('ptShowStageResult').textContent='Se sluttresultat';
 const cancelBtn=$('cancelMatchBtn');if(cancelBtn)cancelBtn.hidden=finished;
 if(review)$('ptStageOverlay').hidden=false;
 const completionKey=(review||finished)?s.stageIndex+':'+s.status:null;
 if(completionKey!==lastCompletionPopupKey){
   lastCompletionPopupKey=completionKey;stageReadyError='';
   if(completionKey){
     const overlay=$('ptStageOverlay');
     overlay.hidden=false;
     requestAnimationFrame(focusStageAction);
   }else $('ptStageOverlay').hidden=true;
 }
 const turnName=s.players[c.turn]||'Spiller';
 if(live&&c.kind==='x01'){
   $('ptX01Turn').textContent=turnName+' kaster'+(mine()?' · din tur':' · vent');
 }
 if(live&&c.kind!=='x01'){
   actions();
   $('ptSpecialTurn').textContent=turnName+' kaster'+(mine()?' · din tur':' · vent');
   const target=E.currentTarget(s);
   $('ptSpecialTarget').textContent=specialLabel;
   $('ptSpecialPhase').textContent=c.kind==='shanghai'?'SHANGHAI · MÅL '+(target?.number||1)+'/9':
     c.kind==='clock'?'KLOKKA · D1–D20':'HALF-IT';
   const remain=Math.max(0,Math.min(3-c.pending.length,c.kind==='clock'?42-c.used[c.turn]:3)-pending.length);
   $('ptSpecialRemaining').textContent=remain+' piler denne turen';
   $('ptPending').textContent=[...c.pending,...pending].map(E.labelDart).join(' · ')||'–';
   $('ptRemove').disabled=manualGuard?.blocked()||seerLocked||saving||!mine()||!pending.length;
   $('ptSSubmit').disabled=manualGuard?.blocked()||seerLocked||saving||!mine();
 }
 $('ptInput').disabled=manualGuard?.blocked()||seerLocked||saving||!mine();
 $('ptXSubmit').disabled=manualGuard?.blocked()||seerLocked||saving||!mine();
 if(live&&c.kind==='x01'&&mine()&&!saving){
   const key=s.stageIndex+':'+c.turn+':'+c.used[c.turn];
   if(lastInputTurn!==key){
     lastInputTurn=key;
     requestAnimationFrame(()=>{
       const el=$('ptInput'),focused=document.activeElement;
       if(el&&!el.disabled&&!document.hidden&&!window.matchMedia?.('(max-width:700px)').matches&&
          (!focused||focused===document.body||focused===el))
         el.focus({preventScroll:true});
     });
   }
 }else lastInputTurn=null;
 $('ptAdvance').disabled=saving||seerUncertain||ownReady();
 $('ptStatus').textContent=review?'Øvelse fullført':finished?'Ferdig':'Pågår';
 $('ptAdvance').textContent=ownReady()?'VENTER PÅ MOTSTANDER … (1/2)':saving&&review?'BEKREFTER …':s.stageIndex===6?'SE SLUTTRESULTAT →':'NESTE ØVELSE →';

 if(review){
   const last=s.summaries.at(-1);
   $('ptReviewTitle').textContent=(last?.label||'Øvelse')+' · Resultat';
   $('ptReviewCaption').textContent=stageReadyError|| (ownReady()?'Du er klar. Venter på motstanderen (1/2).':readyMask()?'Motstanderen er klar (1/2). Bekreft når du er klar.':'Poengene er lagt til den samlede stillingen. Begge må bekrefte (0/2).');
   $('ptReviewDetails').replaceChildren();
   for(let i=0;i<2;i++){
     const card=node('div');card.append(node('h3','',s.players[i]),node('strong','',(last?.pent[i]||0)+' poeng'),
       renderStagePointBreakdown(last,i),
       node('small','','Totalt: '+(last?.after[i]||0)+' Pentathlon-poeng'));
     $('ptReviewDetails').append(card);
   }
 }
 if(finished){
   seerPanel?.stop();
   const victor=s.total[0]===s.total[1]?'Uavgjort':s.players[s.total[0]>s.total[1]?0:1]+' vant';
   renderPentathlonWinner(victor,s.total[0]!==s.total[1]);
   $('ptFinalText').textContent='Endelig resultat etter sju øvelser';
   preparePentathlonFinalSurface();
   renderPentathlonFinalScore(s);
   renderFinalPentathlon(s);
   requestAnimationFrame(fitPentathlonFinal);
 }
 renderPentathlonThrows(s,c);
 const table=$('ptResultsTable');table.replaceChildren();
 const t=node('table','penta-table'),head=node('thead'),header=node('tr');
 ['ØVELSE',s.players[0],s.players[1]].forEach(x=>header.append(node('th','',x)));
 head.append(header);t.append(head);
 const tbody=node('tbody');
 E.STAGES.forEach((item,i)=>{
   const entry=s.summaries[i],tr=node('tr',entry?'':'future');
   tr.append(node('td','',(i+1)+'. '+item.label),node('td','',entry?entry.pent[0]:'–'),node('td','',entry?entry.pent[1]:'–'));
   tbody.append(tr);
 });
 const total=node('tr');
 total.append(node('td','','TOTALT'),node('td','',s.total[0]+(live?c.pent[0]:0)),node('td','',s.total[1]+(live?c.pent[1]:0)));
 tbody.append(total);t.append(tbody);table.append(t);

}
async function refresh(){
 if(seerClosed||!uid||!challenge||!activeMatchId||cancelled)return false;
 if(isCancelled()){presentCancellation();return false}
 const requestedMatch=activeMatchId;
 // Use the existing refresh request to read the authoritative match status.
 // A cancellation changes matches, not the Pentathlon scoring row/version.
 const {data,error}=await db.from('pentathlon_room_tests').select('*,match_status:matches!pentathlon_room_tests_match_id_fkey(status)').eq('match_id',activeMatchId).maybeSingle();
 if(seerClosed||requestedMatch!==activeMatchId)return false;
 if(error){msg('Synkronisering feilet: '+error.message,true);return false}
 if(data?.match_status?.status==='cancelled'||isCancelled()){presentCancellation();return false}
 if(!data||!Number.isInteger(data.version)||record&&data.version<record.version)return false;
 if(!record||data.version>record.version){record=data;pending=[];render()}
 return true;
}
async function recoverSeer(){
 if(!seerUncertain||seerRecovering||seerClosed||isCancelled())return false;
 const id=activeMatchId;seerRecovering=true;clearTimeout(seerRetry);seerRetry=null;
 try{
   if(await refresh()!==true)throw Error('Incomplete score refresh');
   if(seerClosed||isCancelled()||id!==activeMatchId)return false;
   seerUncertain=false;msg('Kampstatus oppdatert. Kontroller siste kast i loggen.');return true;
 }catch{
   if(!seerClosed&&!isCancelled()&&id===activeMatchId){msg('Usikker registrering. Venter på kampstatus – scoring sperret.',true);seerRetry=setTimeout(()=>{seerRetry=null;void recoverSeer()},2500)}
   return false;
 }finally{seerRecovering=false;if(!seerClosed&&!isCancelled()&&id===activeMatchId&&record)render()}
}
async function broadcast(){
 await channel?.send({type:'broadcast',event:'changed',payload:{from:uid}}).catch(()=>{});
}
// Video is bootstrapped by the original X01 handoff (match.js and media router).
// Pentathlon owns only stage UI, score and persistence.

async function enter({matchId,resuming=false,mediaManaged=false}={}){
 if(entering)return entering;
 if(sceneReady&&activeMatchId===matchId)return;
 if(!mediaManaged||window.DartArenaMatchEngineState?.matchId?.()!==matchId)
   throw Error('Pentathlon må åpnes gjennom felles X01-kampmotor');
 entering=(async()=>{
   await bootPromise;
   if(!uid||!challenge)throw Error('Pentathlon-sesjonen er ikke klar');
   const {data:m,error}=await db.from('matches')
     .select('id,player1_id,player2_id,match_starter_id,status,game_variant')
     .eq('id',matchId).maybeSingle();
   if(error||!m||m.game_variant!=='pentathlon'||m.status!=='playing'||
      ![m.player1_id,m.player2_id].includes(uid)||
      ![challenge.challenger_id,challenge.challenged_id].includes(m.player1_id)||
     ![challenge.challenger_id,challenge.challenged_id].includes(m.player2_id)){
     throw error||Error('Ugyldig Pentathlon-kamp');
   }
   matchPlayerIds=[m.player1_id,m.player2_id];
   activeMatchId=m.id;
   try{
     sessionStorage.setItem('dartarena-challenge-match:'+challengeId,m.id);
     const url=new URL(location.href);
     url.searchParams.set('ptMatch',m.id);
     history.replaceState(history.state,'',url.href);
   }catch(error){console.debug('[Pentathlon rejoin URL]',error)}
   const {data:players,error:pe}=await db.from('profiles')
     .select('id,username').in('id',[m.player1_id,m.player2_id]);
   if(pe)throw pe;
   const resolved=window.DartArenaProfileLink?.resolve?await window.DartArenaProfileLink.resolve(db,players||[],{fresh:true}):Object.fromEntries((players||[]).map(p=>[p.id,p.username]));
   const name=id=>resolved[id]||'Spiller';
   preferredPlayerNames=matchPlayerIds.map(name);
   const seed=E.create({name1:name(m.player1_id),name2:name(m.player2_id),
     starter:m.match_starter_id===m.player1_id?0:1});
   const {data,error:initError}=await db.rpc('start_pentathlon_match_test',{
     p_match_id:m.id,p_challenge_id:challengeId,p_state:seed
   });
   if(initError||!data)throw initError||Error('Kunne ikke hente Pentathlon-kampen');
   record=data;pending=[];
   await ensureScene();render();msg('Pentathlon Online · X01-kampmotor aktiv');
   void mountSeer();
 })();
 try{await entering}
 catch(error){
   console.error('[Pentathlon init failed]',error);
   window.DartArenaMediaTrace?.mark('PENTATHLON_INIT_FAILED',error?.message||String(error));
   throw error;
 }finally{entering=null}
}
// Completed Pentathlon matches follow the standard X01 read-only result
// lifecycle: retrieve persisted match result, render it, never restart media.
async function showFinishedResult(matchId){
 try{
   await bootPromise;
   if(!uid||!challenge)throw Error('Innlogging er ikke klar.');
   const {data:match,error:matchError}=await db.from('matches')
      .select('id,status,game_variant,player1_id,player2_id')
      .eq('id',matchId).maybeSingle();
   if(matchError)throw matchError;
   if(!match||match.status!=='finished'||match.game_variant!=='pentathlon'
      ||![match.player1_id,match.player2_id].includes(uid))
     throw Error('Dette er ikke en fullført Pentathlon-kamp du deltok i.');
   const {data:archived,error}=await db.from('pentathlon_room_tests')
     .select('state,player1_id,player2_id,match_id')
     .eq('match_id',matchId).maybeSingle();
   if(error)throw error;
   if(!archived||archived.state?.status!=='finished'
       ||archived.state?.summaries?.length!==E.STAGES.length
       ||![archived.player1_id,archived.player2_id].includes(uid))
     throw Error('Fullført Pentathlon-resultat mangler.');
   const s=archived.state;
   // Use EXACTLY the same final summary renderer and player stats as the
   // live match's end-of-game popup, on X01's result-card surface.
   document.body.classList.add('pt-online-test');
   document.title='DartArena • Pentathlon-resultat';
   let overlay=$('ptStageOverlay');
   if(!overlay){
     // Finished games use the ORIGINAL X01 result overlay. The regular
     // dialog backdrop would stack over .da-result-card and hide it.
     overlay=node('div','da-result-overlay');
     overlay.id='ptStageOverlay';
     overlay.innerHTML='<section class="da-result-card da-result-card--match pt-stage-modal" role="dialog" aria-modal="true" aria-labelledby="ptWinner">'+
       '<h2 class="da-result-kicker">PENTATHLON · KAMP FERDIG</h2>'+
       '<div id="ptFinished" class="pt-finished">'+
       '<small>ALLE SJU ØVELSER FULLFØRT</small>'+
       '<h3 id="ptWinner"></h3><p id="ptFinalText">Endelig resultat etter sju øvelser</p>'+
       '<strong id="ptFinalScore"></strong>'+
       '<div id="ptFinalDetails" class="pt-final-details"></div></div>'+
       '<div class="da-result-actions"><button id="ptFinishedLobby" type="button" class="primary">Til hovedlobby</button></div>'+
       '</section>';
     document.body.append(overlay);
     $('ptFinishedLobby').onclick=()=>location.assign('./');
   }
   renderPentathlonWinner(s.total[0]===s.total[1]?
     'Uavgjort':s.players[s.total[0]>s.total[1]?0:1]+' vant',
     s.total[0]!==s.total[1]);
   preparePentathlonFinalSurface();
   renderPentathlonFinalScore(s);
   renderFinalPentathlon(s);
   document.documentElement.classList.remove('da-penta-rejoin');
   overlay.hidden=false;
   requestAnimationFrame(fitPentathlonFinal);
   document.fonts?.ready?.then(()=>requestAnimationFrame(fitPentathlonFinal));
   $('ptFinishedLobby')?.focus({preventScroll:true});
 }catch(error){
   document.documentElement.classList.remove('da-penta-rejoin');
   const notice=$('roomMessage');
   if(notice)notice.textContent='Kunne ikke vise lagret kampresultat: '+(error.message||error);
   console.error('[Pentathlon finished result]',error);
 }
}
function seerContext(){
 if(seerClosed||!sceneReady||!record||!mine()||saving||checkoutPending||pending.length||stage()?.pending?.length||$('ptInput')?.value.trim())return null;
 if(!seerToken||seerToken.version!==record.version||seerToken.matchId!==activeMatchId)seerToken={version:record.version,matchId:activeMatchId,game:game()};
 return {state:seerToken,player:player(),stage:E.STAGES[game().stageIndex].id,...(stage().kind==='x01'?{rest:stage().remaining[player()]}:{})};
}
async function mountSeer(){
 if(seerClosed||seerPanel||!window.DartArenaSeerOnlineGames)return;
 const id=activeMatchId;
 const panel=await window.DartArenaSeerOnlineGames.mountPentathlon({anchor:$('ptX01'),userId:uid,matchId:id,engine:E,context:seerContext,
   layout(locked){if(seerLocked===locked)return;seerLocked=locked;if(!seerClosed&&sceneReady&&!isCancelled())render()},
   async commit(expected,hits){
     if(!seerLocked||seerContext()?.state!==expected||expected.matchId!==activeMatchId)return false;
     const next=window.DartArenaSeerOnlineGames.pentathlonPlan(E,window.DartArenaSeerPentathlon,game(),hits).next;
     return await save('turn',turnState(next),true)===true;
   }
 });
 if(seerClosed||isCancelled()||id!==activeMatchId||game()?.status==='finished'){panel?.stop();return}
 seerPanel=panel;
}
async function save(action,next,fromSeer=false){
 if(!record||saving||seerUncertain||isCancelled())return false;
 saving=true;const version=record.version;render();
 try{
   const {data,error}=await db.rpc('apply_pentathlon_room_test',{
     p_challenge_id:challengeId,p_expected_version:version,p_action:action,p_next:next
   });
   if(error||!data||!Number.isInteger(data.version))throw error||Error('Mangler bekreftet kampstatus');
   if(!record||data.version>=record.version)record=data;pending=[];$('ptInput').value='';stageReadyError='';render();msg('Registrert.');await broadcast();return true;
 }catch(e){
   if(fromSeer){seerUncertain=true;render();await recoverSeer();return false}
   if(action==='advance')stageReadyError='Kunne ikke bekrefte. Henter kampstatus. Prøv igjen om nødvendig.';msg('Kunne ikke lagre: '+(e.message||e)+'. Henter ny kampstatus.',true);await refresh()
 }
 finally{saving=false;if(record)render()}
}
function turnState(next){const n=clean(next);n.undo=[clean(game())];return n}
let checkoutPending=false;
async function submitX01(allowEmptyBust=false){
 if(manualGuard?.blocked()||seerLocked||!mine()||saving||checkoutPending||stage().kind!=='x01'||window.DartArenaDialog?.isOpen?.())return;
 const raw=$('ptInput').value.trim(),n=Number(raw),emptyBust=allowEmptyBust===true&&!raw;
 if((!raw&&!emptyBust)||!E.isScore(n)){msg('Skriv score fra 0 til 180.',true);return}
 const expectedVersion=record.version,expectedPlayer=player(),expectedStage=game().stageIndex;
 let darts=3,confirmed=false;
 if(n===stage().remaining[stage().turn]){
   const checkout=window.DartArenaCheckout;
   if(!checkout){msg('Checkout-dialogen er ikke lastet. Oppdater siden.',true);return}
   if(!checkout.possibleDarts(n).length){msg(n+' kan ikke avsluttes på tre piler.',true);return}
   checkoutPending=true;
   try{
     darts=await checkout.askDarts(n);
   }catch(e){msg('Checkout-dialogen feilet: '+(e.message||e),true);return}
   finally{checkoutPending=false}
   if(!darts){msg('Checkout avbrutt.');return}
   confirmed=true;
 }
 if(seerLocked||!record||record.version!==expectedVersion||game().stageIndex!==expectedStage||!mine()||player()!==expectedPlayer){
   $('ptInput').value='';
   msg('Kampstatus er endret. Kontroller scoren før du prøver igjen.',true);
   return;
 }
 try{save('turn',turnState(E.submitX01(game(),{score:n,darts,doubleConfirmed:confirmed,...(emptyBust?{bust:true}:{})})))}
 catch(e){msg(e.message||String(e),true)}
}
function submitSpecial(){
 if(manualGuard?.blocked()||seerLocked||!mine()||saving||stage().kind==='x01')return;
 try{
   let next=game(),c=stage();
   if(c.kind==='shanghai')next=E.submitShanghaiTurn(next,pending);
   else if(c.kind==='clock')next=E.submitClockTurn(next,pending);
   else{
     const darts=[...pending];while(darts.length<3-c.pending.length)darts.push({n:0,m:0});
     for(const dart of darts)next=E.submitDart(next,dart);
   }
   save('turn',turnState(next));
 }catch(e){msg(e.message||String(e),true)}
}
function advance(){
 if(game()?.status!=='review'||saving||seerUncertain||ownReady()||isCancelled())return;
 stageReadyError='';
 try{const n=clean(E.nextStage(game()));n.undo=[];save('advance',n)}
 catch(e){msg(e.message||String(e),true)}
}
function undo(){
 if(seerUncertain||seerLocked){msg(seerUncertain?'Venter på bekreftet kampstatus.':'Bytt til manuell scoring for å angre.',true);return}
 if(!record||record.last_actor!==uid||saving||!['playing','review'].includes(game()?.status))return;
 try{const n=clean(E.undo(game()));n.undo=[];save('undo',n)}
 catch(e){msg(e.message||String(e),true)}
}
async function boot(){
 await setup();
 for(let i=0;i<100&&!R.user();i++)await new Promise(resolve=>setTimeout(resolve,100));
 uid=R.user();
 if(!uid)throw Error('Pentathlon: spillerens innlogging ble ikke klar');
 const {data,error}=await db.from('challenges').select('id,challenger_id,challenged_id,status').eq('id',challengeId).maybeSingle();
 if(error)throw Error('Pentathlon: kunne ikke hente utfordring: '+error.message);
 if(!data||!['room','accepted'].includes(data.status)||![data.challenger_id,data.challenged_id].includes(uid))
   throw Error('Pentathlon: spiller eller utfordring er ikke gyldig');
 challenge=data;
 channel=db.channel('pentathlon-room-test-'+challengeId)
  .on('postgres_changes',{event:'*',schema:'public',table:'pentathlon_room_tests',filter:'challenge_id=eq.'+challengeId},()=>refresh())
  .on('broadcast',{event:'changed'},()=>refresh())
  .subscribe();
 bootReady=true;
 // Active match is reopened exclusively by the same X01 challenge bridge.
 poll=setInterval(()=>{if(activeMatchId&&!document.hidden)refresh()},6000);
}
window.addEventListener('focus',()=>{if(seerUncertain&&!saving)void recoverSeer()});
window.addEventListener('pagehide',()=>{
 // Close the scoring lifecycle before the shared media/layout teardown and
 // SEER stop callbacks. This listener is installed before the scene mounts.
 seerClosed=true;sceneReady=false;
 clearTimeout(seerRetry);seerRetry=null;clearInterval(poll);if(channel)db.removeChannel(channel).catch(()=>{});
},{once:true,capture:true});
window.addEventListener('dartarena:pentathlon-resume',event=>{
 const matchId=event.detail?.matchId;
 if(!matchId||!/^[-0-9a-f]{36}$/i.test(matchId))return;
 resumeMatchId=matchId;
 // The room launcher hands this ID to the X01 bridge; no separate media startup.
});
const bootPromise=boot();
window.DartArenaPentathlonMatchTest=Object.freeze({
 enter,
 ready:()=>bootPromise,
 showFinishedResult,
});
if(window.DartArenaPentathlonFinishedMatchId){
 showFinishedResult(window.DartArenaPentathlonFinishedMatchId);
}
bootPromise.catch(e=>{
 console.error('[Pentathlon boot]',e);
 window.DartArenaMediaTrace?.mark('PENTATHLON_BOOT_FAILED',e?.message||String(e));
});
})();