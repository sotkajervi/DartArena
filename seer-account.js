// Private account preference; never used to authorize owner access.
(function(root){
 'use strict';
 const key='seer_board_id',defaultKey='seer_default_enabled',helperKey='seer_payload_helper_enabled',valid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
 function client(){return root.DartArenaSupabaseClient||(root.DartArenaSupabaseClient=root.supabase?.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK'))}
 async function load(){
   const db=client();if(!db)return null;
   const {data,error}=await db.auth.getUser();if(error||!data?.user)return null;
   const role=await db.rpc('is_owner');if(role.error||role.data!==true)return null;
   const board=data.user.user_metadata?.[key];
   return {db,userId:data.user.id,board:valid(board)?board:'',defaultEnabled:valid(board)&&data.user.user_metadata?.[defaultKey]===true,...(valid(board)&&data.user.user_metadata?.[helperKey]===true?{helperEnabled:true}:{})};
 }
 async function save(account,value,defaultEnabled=false,helperEnabled=account.helperEnabled===true){
   const v=value.trim();if(v&&!valid(v))throw Error('Ugyldig Board ID / Invalid board ID');
   const current=await load();if(!current||current.userId!==account.userId)throw Error('Owner required');
   const result=await current.db.auth.updateUser({data:{[key]:v||null,[defaultKey]:!!v&&defaultEnabled===true,[helperKey]:!!v&&helperEnabled===true}});
   if(result.error)throw result.error;
   if(result.data?.user?.id!==account.userId)throw Error('Account changed');
   return v;
 }
 async function profile(){
   const section=document.getElementById('seerAccountSettings');if(!section)return;
   try{
     const a=await load();if(!a||new URLSearchParams(location.search).get('id')!==a.userId)return;
     const en=root.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
     section.innerHTML='<div class="heading"><div><small>OWNER · BETA</small><h2>Autoscoring · Unicorn SEER</h2></div></div><form id="seerAccountForm"><label class="field">Board ID<input id="seerAccountBoard" type="password" autocomplete="off" maxlength="128" spellcheck="false"></label><label class="seer-profile-default"><span class="seer-profile-switch"><input type="checkbox" role="switch" id="seerAccountDefault" aria-describedby="seerAccountDefaultHint"><span class="seer-profile-track" aria-hidden="true"></span></span><strong id="seerAccountDefaultLabel"></strong></label><p class="muted compact" id="seerAccountDefaultHint"></p><label class="field"><span id="seerAccountAlgorithmLabel"></span><select id="seerAccountAlgorithm"><option value="legacy" id="seerAccountLegacy"></option><option value="helper" id="seerAccountHelper"></option></select></label><p class="muted compact" id="seerAccountAlgorithmHint"></p><p class="muted compact" id="seerAccountHint"></p><button type="submit" class="primary" id="seerAccountSave"></button><button type="button" class="outline" id="seerAccountShow"></button><p role="status" id="seerAccountStatus"></p></form>';
     const $=id=>section.querySelector('#'+id),field=$('seerAccountBoard'),preferred=$('seerAccountDefault'),algorithm=$('seerAccountAlgorithm');
     field.value=a.board;preferred.checked=a.defaultEnabled;algorithm.value=a.helperEnabled?'helper':'legacy';
     $('seerAccountAlgorithmLabel').textContent=tr('SEER scoringalgoritme','SEER scoring algorithm');$('seerAccountLegacy').textContent=tr('Vanlig SEER','Standard SEER');$('seerAccountHelper').textContent='Payload Helper (Owner beta)';$('seerAccountAlgorithmHint').textContent=tr('Gjelder nye støttede onlinekamper: 501, 170, Cricket, Half-It og Pentathlon. De øvrige spillene bruker vanlig SEER.','Applies to new supported online matches: 501, 170, Cricket, Half-It and Pentathlon. Other games use standard SEER.');
     $('seerAccountDefaultLabel').textContent=tr('SEER som standard','SEER by default');
     $('seerAccountDefaultHint').textContent=tr('Velg SEER automatisk i nye støttede kamper (170, 301, 501 og 1001). Du kan fortsatt velge manuell scoring i kampoppsettet.','Automatically select SEER for new supported matches (170, 301, 501 and 1001). You can still choose manual scoring in setup.');
     const refreshDefault=()=>{preferred.disabled=!valid(field.value.trim());algorithm.disabled=preferred.disabled;if(preferred.disabled){preferred.checked=false;algorithm.value='legacy'}};
     field.addEventListener('input',refreshDefault);refreshDefault();
     $('seerAccountHint').textContent=tr('Privat kontoinnstilling. Brukes automatisk i støttede spill. Tøm feltet for å fjerne ID.','Private account setting. Used automatically in supported games. Clear to remove.');
     $('seerAccountSave').textContent=tr('Lagre SEER','Save SEER');$('seerAccountShow').textContent=tr('Vis/skjul','Show/hide');
     $('seerAccountShow').onclick=()=>{field.type=field.type==='password'?'text':'password'};
     let epoch=0;
     a.db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'&&session?.user?.id!==a.userId){epoch++;field.value='';preferred.checked=false;section.hidden=true}});
     $('seerAccountForm').onsubmit=async e=>{e.preventDefault();const ticket=++epoch;$('seerAccountSave').disabled=true;try{const v=await save(a,field.value,preferred.checked,algorithm.value==='helper');if(ticket!==epoch)return;field.value=v;field.type='password';refreshDefault();$('seerAccountStatus').textContent=tr('Lagret.','Saved.')}catch{$('seerAccountStatus').textContent=tr('Kunne ikke lagre. Kontroller ID og innlogging.','Could not save. Check ID and login.')}finally{if(ticket===epoch)$('seerAccountSave').disabled=false}};
     section.hidden=false;
   }catch{/* ordinary profile remains available */}
 }
 root.DartArenaSeerAccount=Object.freeze({load,save,valid});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',profile,{once:true});else profile();
})(window);
