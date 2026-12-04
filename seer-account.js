// Private account preference; never used to authorize owner access.
(function(root){
 'use strict';
 const key='seer_board_id',valid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
 function client(){return root.DartArenaSupabaseClient||(root.DartArenaSupabaseClient=root.supabase?.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK'))}
 async function load(){
   const db=client();if(!db)return null;
   const {data,error}=await db.auth.getUser();if(error||!data?.user)return null;
   const role=await db.rpc('is_owner');if(role.error||role.data!==true)return null;
   const board=data.user.user_metadata?.[key];
   return {db,userId:data.user.id,board:valid(board)?board:''};
 }
 async function save(account,value){
   const v=value.trim();if(v&&!valid(v))throw Error('Ugyldig Board ID / Invalid board ID');
   const current=await load();if(!current||current.userId!==account.userId)throw Error('Owner required');
   const result=await current.db.auth.updateUser({data:{[key]:v||null}});
   if(result.error)throw result.error;
   if(result.data?.user?.id!==account.userId)throw Error('Account changed');
   return v;
 }
 async function profile(){
   const section=document.getElementById('seerAccountSettings');if(!section)return;
   try{
     const a=await load();if(!a||new URLSearchParams(location.search).get('id')!==a.userId)return;
     const en=root.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
     section.innerHTML='<div class="heading"><div><small>OWNER · BETA</small><h2>Autoscoring · Unicorn SEER</h2></div></div><form id="seerAccountForm"><label class="field">Board ID<input id="seerAccountBoard" type="password" autocomplete="off" maxlength="128" spellcheck="false"></label><p class="muted compact" id="seerAccountHint"></p><button type="submit" class="primary" id="seerAccountSave"></button><button type="button" class="outline" id="seerAccountShow"></button><p role="status" id="seerAccountStatus"></p></form>';
     const $=id=>section.querySelector('#'+id),field=$('seerAccountBoard');
     field.value=a.board;$('seerAccountHint').textContent=tr('Privat kontoinnstilling. Brukes automatisk i støttede spill. Tøm feltet for å fjerne ID.','Private account setting. Used automatically in supported games. Clear to remove.');
     $('seerAccountSave').textContent=tr('Lagre SEER','Save SEER');$('seerAccountShow').textContent=tr('Vis/skjul','Show/hide');
     $('seerAccountShow').onclick=()=>{field.type=field.type==='password'?'text':'password'};
     let epoch=0;
     a.db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'&&session?.user?.id!==a.userId){epoch++;field.value='';section.hidden=true}});
     $('seerAccountForm').onsubmit=async e=>{e.preventDefault();const ticket=++epoch;$('seerAccountSave').disabled=true;try{const v=await save(a,field.value);if(ticket!==epoch)return;field.value=v;field.type='password';$('seerAccountStatus').textContent=tr('Lagret.','Saved.')}catch{$('seerAccountStatus').textContent=tr('Kunne ikke lagre. Kontroller ID og innlogging.','Could not save. Check ID and login.')}finally{if(ticket===epoch)$('seerAccountSave').disabled=false}};
     section.hidden=false;
   }catch{/* ordinary profile remains available */}
 }
 root.DartArenaSeerAccount=Object.freeze({load,save,valid});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',profile,{once:true});else profile();
})(window);
