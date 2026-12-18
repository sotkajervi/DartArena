// Private account preference; never used to authorize owner access.
(function(root){
 'use strict';
 const key='seer_board_id',defaultKey='seer_default_enabled',mediaKey='seer_media_mode',valid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
 // One account preference for all online media entrypoints. Legacy boolean
 // preferences migrate to camera+SEER without opting anyone out of video.
 function preferredMode(metadata){
   if(!valid(metadata?.[key]))return 'manual';
   const mode=metadata?.[mediaKey];
   return ['manual','seer','digital'].includes(mode)?mode:metadata?.[defaultKey]===true?'seer':'manual';
 }
 // Private per-device Owner preference. It is read once when a game
 // mounts; saving it never sends USER_UPDATED to another active match tab.
 const engineKey=id=>'dartarena-seer-score-engine-v1:'+id;
 function preferredEngine(account){
   if(account?.isOwner!==true)return null;
   try{const value=root.localStorage.getItem(engineKey(account.userId));return ['helper','scorev2'].includes(value)?value:null}catch{return null}
 }
 function saveEngine(account,value){
   if(account?.isOwner!==true||!['helper','scorev2'].includes(value))throw Error('Owner required');
   root.localStorage.setItem(engineKey(account.userId),value);
 }
 function client(){return root.DartArenaSupabaseClient||(root.DartArenaSupabaseClient=root.supabase?.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK'))}
 async function loadAccount(playerAccess=false){
   const db=client();if(!db)return null;
   const {data,error}=await db.auth.getUser();if(error||!data?.user)return null;
   const role=await db.rpc('is_owner');if(role.error)return null;
   const isOwner=role.data===true;
   if(!isOwner){
     if(!playerAccess)return null;
     // Fail closed until the server-side Public Beta gate is deployed and enabled.
     try{const access=await db.rpc('seer_player_access');if(access.error||access.data!==true)return null}catch{return null}
   }
   const board=data.user.user_metadata?.[key];
   const mediaMode=preferredMode(data.user.user_metadata);
   return {db,isOwner,userId:data.user.id,board:valid(board)?board:'',defaultEnabled:mediaMode!=='manual',mediaMode,scoreEngine:preferredEngine({isOwner,userId:data.user.id})};
 }
 // Keep load() Owner-only: existing diagnostic pages depend on this contract.
 const load=()=>loadAccount(false),loadPlayer=()=>loadAccount(true);
 async function save(account,value,preference=false){
   const v=value.trim();if(v&&!valid(v))throw Error('Ugyldig Board ID / Invalid board ID');
   const current=await loadPlayer();if(!current||current.userId!==account.userId)throw Error('SEER access required');
   const mode=preferredMode({[key]:v,[mediaKey]:typeof preference==='string'?preference:undefined,[defaultKey]:preference===true});
   const result=await current.db.auth.updateUser({data:{[key]:v||null,[defaultKey]:mode!=='manual',[mediaKey]:mode}});
   if(result.error)throw result.error;
   if(result.data?.user?.id!==account.userId)throw Error('Account changed');
   return v;
 }
 // Resolve an effective source only after checking the current server entitlement.
 // A denied or unavailable gate must never prevent ordinary camera play.
 async function resolveMode(userId,requested){
   if(!userId||!['seer','digital'].includes(requested))return {mode:'manual',account:null};
   try{const account=await loadPlayer();if(account?.userId===userId&&account.board)return {mode:requested,account}}catch{}
   return {mode:'manual',account:null};
 }
 // A signed-in user may always disable their own preference, without gaining
 // access to any SEER feature or exposing/changing their saved board ID.
 async function resetPreference(userId){
   const db=client();if(!db||!userId)throw Error('Account required');
   const {data,error}=await db.auth.getUser();
   if(error||data?.user?.id!==userId)throw Error('Account changed');
   const result=await db.auth.updateUser({data:{[defaultKey]:false,[mediaKey]:'manual'}});
   if(result.error)throw result.error;
   if(result.data?.user?.id!==userId)throw Error('Account changed');
 }
 async function showResetOnly(section){
   const db=client(),id=new URLSearchParams(location.search).get('id');
   if(!db||!id)return;
   const {data,error}=await db.auth.getUser();
   if(error||data?.user?.id!==id||preferredMode(data.user.user_metadata)==='manual')return;
   const en=root.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
   section.replaceChildren();
   const title=document.createElement('h2');title.textContent=tr('Spilloppsett','Match setup');
   const note=document.createElement('p');note.textContent=tr('SEER er ikke tilgjengelig for kontoen nå. Kun kamera brukes. Du kan nullstille det tidligere SEER-valget.','SEER is currently unavailable for this account. Camera only is used. You can reset the previous SEER preference.');
   const button=document.createElement('button');button.type='button';button.className='outline';button.textContent=tr('Nullstill til Kun kamera','Reset to Camera only');
   const status=document.createElement('p');status.setAttribute('role','status');
   let active=true;
   db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'&&session?.user?.id!==id){active=false;section.hidden=true;section.replaceChildren()}});
   button.onclick=async()=>{if(!active)return;button.disabled=true;try{await resetPreference(id);if(!active)return;note.textContent=tr('Kun kamera er lagret som standard.','Camera only is saved as the default.');button.hidden=true;status.textContent=tr('Lagret.','Saved.')}catch{if(active){status.textContent=tr('Kunne ikke lagre. Prøv igjen.','Could not save. Try again.');button.disabled=false}}};
   section.append(title,note,button,status);section.hidden=false;
 }
 async function profile(){
   const section=document.getElementById('seerAccountSettings');if(!section)return;
   try{
     let a=null;try{a=await loadPlayer()}catch{}
     if(!a){await showResetOnly(section);return}
     if(new URLSearchParams(location.search).get('id')!==a.userId)return;
     const en=root.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
     section.innerHTML='<div class="heading"><div><small>SEER · BETA</small><h2>Autoscoring · Unicorn SEER</h2></div></div><form id="seerAccountForm"><label class="field">Board ID<input id="seerAccountBoard" type="password" autocomplete="off" maxlength="128" spellcheck="false"></label><fieldset class="seer-profile-modes" aria-describedby="seerAccountDefaultHint"><legend id="seerAccountDefaultLabel"></legend><select id="seerAccountDefault" hidden aria-hidden="true" tabindex="-1"></select><div class="seer-profile-choices" id="seerAccountChoices"></div></fieldset><p class="muted compact" id="seerAccountDefaultHint"></p><p class="muted compact" id="seerAccountHint"></p><button type="submit" class="primary" id="seerAccountSave"></button><button type="button" class="outline" id="seerAccountShow"></button><p role="status" id="seerAccountStatus"></p></form><p><a id="seerAccountGuide" class="outline" href="./help.html#seer"></a></p>';
     const $=id=>section.querySelector('#'+id),field=$('seerAccountBoard'),preferred=$('seerAccountDefault');
     $('seerAccountGuide').textContent=tr('SEER-guide','SEER guide');
     field.value=a.board;
     for(const [value,no,enText] of [['manual','Kun kamera','Camera only'],['seer','SEER + kamera','SEER + camera'],['digital','SEER + digital skive','SEER + digital board']]){
       const option=document.createElement('option');option.value=value;option.textContent=tr(no,enText);preferred.append(option);
       const label=document.createElement('label');label.className='seer-profile-choice';
       const radio=document.createElement('input');radio.type='radio';radio.name='seerAccountMode';radio.value=value;
       const title=document.createElement('span');title.textContent=option.textContent;
       radio.addEventListener('change',()=>{if(radio.checked){preferred.value=value;preferred.dispatchEvent(new Event('change',{bubbles:true}))}});
       label.append(radio,title);$('seerAccountChoices').append(label);
     }
     preferred.value=a.mediaMode;
     $('seerAccountDefaultLabel').textContent=tr('Standard spilloppsett','Default match setup');
     $('seerAccountDefaultHint').textContent=tr('Gjelder nye støttede kamper. Digital skive bruker mikrofon, ikke fysisk kamera.','Applies to new supported matches. Digital board uses a microphone, not a physical camera.');
     const radios=Array.from($('seerAccountChoices').querySelectorAll('input[type=radio]'));
     const syncChoices=()=>{for(const radio of radios){radio.disabled=preferred.disabled;radio.checked=radio.value===preferred.value}};
     preferred.addEventListener('change',syncChoices);
     const refreshDefault=()=>{preferred.disabled=!valid(field.value.trim());if(preferred.disabled)preferred.value='manual';syncChoices()};
     field.addEventListener('input',refreshDefault);refreshDefault();
     $('seerAccountHint').textContent=tr('Privat kontoinnstilling. Brukes automatisk i støttede spill. Tøm feltet for å fjerne ID.','Private account setting. Used automatically in supported games. Clear to remove.');
     $('seerAccountSave').textContent=tr('Lagre','Save');$('seerAccountShow').textContent=tr('Vis/skjul','Show/hide');
     $('seerAccountShow').onclick=()=>{field.type=field.type==='password'?'text':'password'};
     let epoch=0;
     a.db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'&&session?.user?.id!==a.userId){epoch++;field.value='';preferred.value='manual';syncChoices();section.hidden=true}});
     $('seerAccountForm').onsubmit=async e=>{e.preventDefault();const ticket=++epoch;$('seerAccountSave').disabled=true;try{const v=await save(a,field.value,preferred.value);if(ticket!==epoch)return;field.value=v;field.type='password';refreshDefault();$('seerAccountStatus').textContent=tr('Lagret.','Saved.')}catch{$('seerAccountStatus').textContent=tr('Kunne ikke lagre. Kontroller ID og innlogging.','Could not save. Check ID and login.')}finally{if(ticket===epoch)$('seerAccountSave').disabled=false}};
     if(a.isOwner===true){
       const motor=document.createElement('div'),label=document.createElement('label'),select=document.createElement('select'),note=document.createElement('p'),saveButton=document.createElement('button'),message=document.createElement('p');
       motor.className='seer-profile-modes';label.className='field';label.textContent=tr('Scoringmotor · Owner','Scoring engine · Owner');
       select.id='seerAccountEngine';
       for(const [value,name] of [['helper','PayloadHelper'],['scorev2',tr('ScoreV2 – eksperimentell','ScoreV2 – experimental')]]){const option=document.createElement('option');option.value=value;option.textContent=name;select.append(option)}
       select.value=a.scoreEngine||'helper';label.append(select);note.className='muted compact';
       note.textContent=tr('ScoreV2 testes først i lokal X01 og AI Rival. Andre spill bruker PayloadHelper. Gjelder neste nye kamprom på denne enheten; åpne spillrommet på nytt.','ScoreV2 is initially tested in local X01 and AI Rival. Other games use PayloadHelper. Applies to the next newly opened game room on this device; reopen the game room.');
       saveButton.type='button';saveButton.className='outline';saveButton.textContent=tr('Lagre motorvalg','Save engine choice');message.setAttribute('role','status');
       saveButton.onclick=async()=>{const ticket=epoch,value=select.value;saveButton.disabled=true;try{const current=await load();if(ticket!==epoch||!current||current.userId!==a.userId)throw Error('Owner required');saveEngine(current,value);message.textContent=tr('Lagret for neste kamprom. Pågående kamper endres ikke.','Saved for the next game room. Active matches are unchanged.')}catch{message.textContent=tr('Kunne ikke lagre motorvalg.','Could not save engine choice.')}finally{if(ticket===epoch)saveButton.disabled=false}};
       motor.append(label,note,saveButton,message);section.append(motor);
     }
     section.hidden=false;
   }catch{/* ordinary profile remains available */}
 }
 root.DartArenaSeerAccount=Object.freeze({load,loadPlayer,save,valid,preferredMode,preferredEngine,resolveMode,resetPreference});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',profile,{once:true});else profile();
})(window);
