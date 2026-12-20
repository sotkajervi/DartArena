// Owner-only online and tournament X01 adapter. All tracking and visit resolution stay in
// seer-core / seer-live-501. All writes stay in the existing X01 controller.
(function(root){
 'use strict';
 if(root.DartArenaSeerOnline)return;
 const $=id=>document.getElementById(id);
 const validId=id=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id||'');
 const flag=v=>v===true||String(v).toLowerCase()==='true';
 const stageOf=m=>Number(m?.game_config?.chicago_stage||m?.current_leg||1);
 const doubleIn=m=>flag(m?.game_config?.chicago)?stageOf(m)===1:flag(m?.game_config?.double_in)||flag(m?.game_config?.doubleIn);
 function supported(m){
   if(!m||!validId(m.id)||m.status!=='playing'||m.game_variant!=='x01')return false;
   const game=Number(m.game);
   if(flag(m.game_config?.chicago))return stageOf(m)===1&&game===301||stageOf(m)===3&&game===501;
   return [170,301,501,1001,2001].includes(game)&&(!doubleIn(m)||game===301);
 }
 // A 301 opening cannot bust from 301 in three darts, so a remaining
 // score of 301 is sufficient to identify a player who has not opened.
 function needsOpening(m,rest){return doubleIn(m)&&Number(m.game)===301&&rest===301}
 const stageKey=m=>flag(m.game_config?.chicago)?'chicago_'+stageOf(m):'x01_'+Number(m.game);
 const roomKey=(challenge,user)=>'dartarena-seer-online-room:'+challenge+':'+user;
 const matchKey=(match,user)=>'dartarena-seer-online-match:'+match.id+':'+user+(flag(match.game_config?.chicago)?':'+stageKey(match):'');
 function read(key){try{return sessionStorage.getItem(key)}catch{return null}}
 function write(key,value){try{sessionStorage.setItem(key,value);return true}catch{return false}}
 function remove(key){try{sessionStorage.removeItem(key)}catch{}}
 const tr=(no,en)=>root.DartArenaI18n?.getLanguage?.()==='en'?en:no;
 let roomAccount=null,roomChoice=null,roomChallenge=null,closed=false,booting=false,panel=null,mountedId=null,attemptedId=null;
 const scripts=new Map();
 async function load(src,ready){
   if(ready())return;
   if(!scripts.has(src))scripts.set(src,new Promise((resolve,reject)=>{
     const script=document.createElement('script');script.src=src;
     script.onload=()=>ready()?resolve():reject(Error('SEER module unavailable'));
     script.onerror=()=>{script.remove();reject(Error('SEER module unavailable'))};
     document.body.append(script);
   }).catch(e=>{scripts.delete(src);throw e}));
   await scripts.get(src);
 }
 async function account(){
   await load('./seer-account.js?v=20261212-publicbeta1-scorev2all1',()=>!!root.DartArenaSeerAccount);
   const A=root.DartArenaSeerAccount;return (A.loadPlayer||A.load)();
 }
 function rememberMatch(match,user){
   if(!match||roomAccount?.userId!==user||!roomChallenge||
       ![match.player1_id,match.player2_id].includes(user))return;
   // Preference is only a local UX choice, never an authorization claim.
   const key=matchKey(match,user);
   // Preserve any explicitly chosen match media across rejoin and Chicago stages.
   const D=root.DartArenaSeerDigital;if(D?.choice(match,user)!==null&&D?.choice(match,user)!==undefined)return;
   const preference=read(roomKey(roomChallenge,user));
   if(roomChoice&&['seer','manual','digital'].includes(preference)){
     if(supported(match)&&read(key)===null)write(key,preference==='digital'?'seer':preference);
     root.DartArenaSeerDigital?.setMode(match.id,user,preference);
   }
 }
 root.DartArenaSeerOnline=Object.freeze({rememberMatch,supported,needsOpening,stageKey});
 async function setupRoom(){
   const game=$('roomGame'),state=root.DartArenaChallengeRoomState;
   if(!game||!state||!validId(state.challengeId?.()))return;
   const challenge=state.challengeId();
   try{
     const a=await account();
     if(closed||!a?.board||!game.isConnected)return;
     roomAccount=a;roomChallenge=challenge;
     const label=document.createElement('label');label.className='warmup-option';label.id='seerOnlineRoomOption';
     label.setAttribute('data-no-i18n','');
     const check=document.createElement('select');check.id='seerOnlineRoomToggle';check.setAttribute('aria-label',tr('Scoring og kamera','Scoring and camera'));
     for(const [value,no,en] of [['manual','Kun cam','Camera only'],['seer','SEER + cam','SEER + camera'],['digital','SEER · digital skive','SEER · digital board']]){const option=document.createElement('option');option.value=value;option.textContent=tr(no,en);check.append(option)}
     const copy=document.createElement('span'),title=document.createElement('strong'),hint=document.createElement('small');
     title.textContent='SEER (Beta)';
     hint.textContent=tr('Digital skive støttes i online spill. Velg digital skive i profilen for å unngå fysisk kamera i venterommet.','Digital board supports online games. Select digital board in your profile to avoid physical camera in the waiting room.');
     copy.append(title,hint);label.append(copy,check);game.closest('label').after(label);
     roomChoice=check;const key=roomKey(challenge,a.userId);
     const stored=read(key);
     check.value=['seer','manual','digital'].includes(stored)?stored:a.mediaMode||(a.defaultEnabled?'seer':'manual');
     const refresh=()=>{const option=check.querySelector('option[value="digital"]');option.disabled=!root.DartArenaSeerDigital;const source=state.sourceMode?.();if(source==='digital')check.value='digital';else if(source&&check.value==='digital')check.value=source==='seer'?'seer':'manual';if(option.disabled&&check.value==='digital')check.value='seer';if(!write(key,check.value))check.value='manual'};
     hint.textContent=tr('Gjelder denne kampen. Bytte til eller fra digital skive kobler venterommet til på nytt.','Applies to this match. Switching to or from the digital board reconnects the waiting room.');
     refresh();check.addEventListener('change',()=>{
       const previous=read(key),next=check.value,source=state.sourceMode?.();
       if(state.changeSource&&source&&((source==='digital')!==(next==='digital'))){
         if(!state.changeSource(next))check.value=previous||'manual';
         return;
       }
       if(!write(key,next))check.value=previous||'manual';
     });root.addEventListener('dartarena-room-source-ready',refresh);
     a.db.auth.onAuthStateChange((event,session)=>{
       if(event==='SIGNED_OUT'||event==='USER_UPDATED'||event==='SIGNED_IN'&&session?.user?.id!==a.userId){roomAccount=null;check.value='manual';label.hidden=true;remove(key)}
     });
   }catch(e){console.warn('Online SEER setup unavailable',e)}
 }
 function tournamentPage(){
   return /tournament-match-room/.test(location.pathname)||new URLSearchParams(location.search).has('tournamentMatch');
 }
 async function maybeMount(){
   if(closed||booting||panel)return;
   const state=root.DartArenaMatchEngineState,score=root.DartArenaX01AutoScore;
   const m=state?.match?.(),me=state?.profile?.()?.id,entry=$('matchScoreInput')?.closest('.score-entry');
   if(!score||!entry||!supported(m)||!me||![m.player1_id,m.player2_id].includes(me))return;
   const isTournament=tournamentPage();
   // Fresh tournament matches inherit the verified account preference.
   // An explicit per-match choice (including recovery/manual) always wins.
   const id=m.id,key=matchKey(m,me),initialStage=stageKey(m),stored=read(key);
   if(attemptedId===id)return;
   attemptedId=id;booting=true;
   let mount=null,preview=null,locked=false,token=null,terminal=false,unconfirmed=false;
   try{
     const sharedMode=root.DartArenaSeerDigital?.mode(m,me);
     // Camera-only is a source preference, not a recoverable SEER disconnect.
     if(sharedMode==='manual')return;
     // Session metadata is a UX hint; account() still verifies authorization.
     if(!['seer','manual'].includes(stored)&&!sharedMode&&!isTournament&&!flag(m.game_config?.chicago)){
       const session=await state.client?.()?.auth?.getSession?.();
       const metadata=session?.data?.session?.user?.user_metadata;
       if(!['seer','digital'].includes(metadata?.seer_media_mode)&&(metadata?.seer_media_mode==='manual'||metadata?.seer_default_enabled!==true))return;
     }
     const a=await account();
     if(closed||!a?.board||a.userId!==me||state.match()?.id!==id||!supported(state.match())||!entry.isConnected)return;
     if(!['seer','manual'].includes(stored)&&!sharedMode&&!isTournament&&!flag(m.game_config?.chicago)&&!['seer','digital'].includes(a.mediaMode))return;
     if(!sharedMode&&read(key)===null&&a.mediaMode==='manual')return;
     const mode=read(key)??(sharedMode?'seer':a.defaultEnabled===true?'seer':'manual');
     if(!['seer','manual'].includes(mode))return;
     await load('./seer-core.js?v=20261217-emptyrevision1-scorev2all1-diag1-start2-resume1',()=>!!root.DartArenaSeerCore);
     await load('./seer-live-501.js?v=20261215-access2-scorev2all1',()=>!!root.DartArenaSeerLive501);
     if(closed||state.match()?.id!==id||!supported(state.match())||!entry.isConnected)return;
     const Core=root.DartArenaSeerCore,X01=root.DartArenaSeerLive501;
     if(!document.querySelector('link[data-seer-online-css]')){
       const css=document.createElement('link');css.rel='stylesheet';css.href='./seer-core.css?v=20261209-seerdialog1';css.dataset.seerOnlineCss='1';document.head.append(css);
     }
     mount=document.createElement('div');mount.id='seerOnlineMount';mount.hidden=true;entry.before(mount);
     preview=document.createElement('div');preview.id='seerOnlineRest';preview.className='seer-live-rest';preview.hidden=true;mount.after(preview);
     const player=m.player1_id===me?0:1;
     function context(){
       const row=state.match(),rest=Number(player===0?row?.player1_score:row?.player2_score);
       if(closed||terminal||!supported(row)||row.id!==id||stageKey(row)!==initialStage||row.turn_player_id!==me||
           typeof row.updated_at!=='string'||!row.updated_at||!Number.isInteger(rest)||rest<2||!score.available())return null;
       if(!token||token.revision!==row.updated_at||token.rest!==rest||token.leg!==row.current_leg||token.set!==row.current_set){
         token={revision:row.updated_at,rest,leg:row.current_leg,set:row.current_set};
       }
       return {state:token,rest,player,opening:needsOpening(row,rest),stage:(isTournament?'tournament_':'online_')+initialStage};
     }
     function layout(enabled,pendingSocket=false){
       if(root.DartArenaSeerDigital?.requested(m,me)||a.mediaMode==='digital'&&root.DartArenaSeerDigital?.choice(m,me)!==false){
         // Native helper reports socket presence even after connecting. Do not
         // overwrite the live status on every sync; preview proves live capture.
         if(!enabled&&!pendingSocket)root.DartArenaSeerDigital.connection(false);
         else if(enabled&&!pendingSocket)root.DartArenaSeerDigital.connection(true);
       }
       const next=!closed&&!terminal&&(!!enabled||!!pendingSocket);
       if(next!==locked){
         locked=next;
         // A write in flight survives page navigation in manual mode only.
         if(!closed&&!terminal&&!unconfirmed)write(key,locked?'seer':'manual');
       }
       score.setLocked(next);
       document.body.classList.toggle('seer-online-active',next);
     }
     function renderPreview(frame){
       if(frame&&(root.DartArenaSeerDigital?.requested(m,me)||a.mediaMode==='digital'&&root.DartArenaSeerDigital?.choice(m,me)!==false))root.DartArenaSeerDigital.update(frame.hits);
       if(!frame||!frame.hits.some(Boolean)&&!frame.tracked.some(Boolean)){preview.hidden=true;return}
       const p=X01.previewVisit(frame.context.rest,frame.hits,frame.tracked,frame.context.opening);
       preview.hidden=false;preview.textContent=(frame.context.opening?tr('Double-in · Score: ','Double-in · Score: ')+p.total+' · ':'')+tr('Rest: ','Left: ')+(p.rest===null?'–':p.rest)+(p.kind==='bust'?' · BUST':p.kind==='checkout'?' · CHECKOUT':'');
       preview.dataset.kind=p.kind;
     }
     async function commit(expected,hits){
       const c=context();if(!c||c.state!==expected||!locked)return false;
       const proposal=X01.proposal(c.rest,[...hits,...Array(3-hits.length).fill(null)],c.opening);
       if(!proposal)return false;
       unconfirmed=true;write(key,'manual');
       let accepted=false;
       try{accepted=await score.submit(expected.revision,proposal);return accepted===true}
       finally{
         unconfirmed=false;
         if(!closed&&!terminal&&locked&&accepted===true)write(key,'seer');
         setTimeout(update,0);
       }
     }
     mountedId=id;
     panel=Core.mountVisitPanel({element:mount,db:a.db,account:{...a,defaultEnabled:mode==='seer'},context,
       resolveResult(c,hits,tracked,missOnly){
         const r=X01.removedVisit(c.rest,hits,tracked,missOnly,c.opening);
         return r?.p?.kind==='bust'?{...r,p:{...r.p,score:0}}:r;
       },
       commit,layout,renderPreview,logIdentity:()=>({matchId:id,game:initialStage.startsWith('x01_')?initialStage.slice(4):initialStage,opponent:$('remoteVideoName')?.textContent?.trim()}),logFormat:'dartarena-seer-online-501-v1',logPrefix:'dartarena-seer-'+(isTournament?'tournament-':'online-')+initialStage,showTotal:()=>true});
     // A manual preference or recovery must remain available without auto-connect.
     if(mode==='manual')mount.querySelector('#saDetails').open=true;
     // Presentation only: group the existing live tiles, rest and footer without
     // rebuilding controls or touching the shared tracker and score callbacks.
     const live=mount.querySelector('#saLiveDarts'),footer=mount.querySelector('#saFooter');
     if(live&&footer){
       const hud=document.createElement('div');hud.className='seer-online-visit';
       live.before(hud);hud.append(live,footer);live.append(preview);
     }
     function update(){
       const row=state.match();
       if(!row||row.id!==id||!supported(row)||stageKey(row)!==initialStage){
         if(unconfirmed){panel.sync();return}
         if(!terminal){terminal=true;remove(key);(panel.dispose||panel.stop)();score.setLocked(false);document.body.classList.remove('seer-online-active');preview.hidden=true;mount.hidden=true}
       }else panel.sync();
     }
     root.addEventListener('dartarena:score-state',update);
     root.addEventListener('pagehide',()=>root.removeEventListener('dartarena:score-state',update),{once:true});
     update();
   }catch(e){
     if(panel)(panel.dispose||panel.stop)();panel=null;mountedId=null;mount?.remove();preview?.remove();
     score.setLocked(false);document.body.classList.remove('seer-online-active');
     write(key,'manual');console.warn('Online SEER unavailable; manual scoring remains active',e);
   }finally{booting=false}
 }
 function boot(){
   if($('roomGame'))void setupRoom();
   void maybeMount();
 }
 root.addEventListener('dartarena:x01-score-ready',maybeMount);
 root.addEventListener('dartarena:score-state',()=>{if(!mountedId)void maybeMount()});
 root.addEventListener('pagehide',()=>{closed=true},{once:true});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})(window);
