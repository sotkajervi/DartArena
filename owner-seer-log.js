(()=>{
'use strict';
const $=id=>document.getElementById(id),content=$('logContent'),rows=$('logRows'),status=$('logStatus');
const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
$('logTitle').textContent=tr('SEER-historikk','SEER history');
$('logRefresh').textContent=tr('Oppdater','Refresh');
$('logInfo').textContent=tr('Logger fra den nye SEER-motoren. Lagres kun i denne nettleseren i opptil 7 dager. Eldre hendelser kan fjernes tidligere ved full lagring. Inneholder private diagnosedata.','Logs from the new SEER engine. Stored only in this browser for up to 7 days. Older events may be removed sooner if storage fills. Contains private diagnostic data.');
let serial=0,account=null,watching=false;
function hide(){account=null;content.hidden=true;rows.replaceChildren()}
async function authorize(){
 const n=++serial;hide();status.textContent=tr('Kontrollerer Owner-tilgang …','Checking Owner access …');
 try{
   const a=await window.DartArenaSeerAccount.load();if(n!==serial)return null;
   if(!a)throw Error('Owner required');
   if(!watching){watching=true;a.db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'||event==='SIGNED_IN'&&session?.user?.id!==a.userId){serial++;hide();status.textContent=tr('Tilgang krever Owner.','Owner access is required.')}})}
   account=a;const archive=window.DartArenaSeerCore.createLogArchive(window.localStorage,a.userId);
   return {a,archive,n};
 }catch{if(n===serial){hide();status.textContent=tr('Krever Owner-tilgang og tilgjengelig lokal lagring.','Owner access and available local storage required.')}return null}
}
function save(id,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='seer-helper-'+id+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function show(action=null){
 const access=await authorize();if(!access||access.n!==serial)return;
 const {archive}=access;
 try{
   if(action?.type==='download'){const data=archive.read(action.id);if(data)save(action.id,data)}
   if(action?.type==='delete')archive.remove(action.id);
   const sessions=archive.list();rows.replaceChildren();
   status.textContent=sessions.length?'':tr('Ingen lagrede logger i denne nettleseren.','No saved logs in this browser.');
   for(const s of sessions){
     const row=document.createElement('div');row.className='log-row';
     const label=document.createElement('span');label.textContent=new Date(s.started).toLocaleString(en?'en-GB':'nb-NO')+' · '+s.mode+' · '+s.count+' '+tr('hendelser','events')+(s.partial?' · '+tr('delvis logg','partial log'):'');
     const download=document.createElement('button');download.type='button';download.className='outline';download.textContent=tr('Last ned','Download');download.onclick=()=>void show({type:'download',id:s.id});
     const remove=document.createElement('button');remove.type='button';remove.className='outline';remove.textContent=tr('Slett','Delete');remove.onclick=async()=>{const expected=serial,user=account?.userId;remove.disabled=true;try{if(await window.DartArenaSeerCore.confirmDialog(tr('Slette denne lagrede loggen?','Delete this saved log?'),{title:tr('Slett kastelogg','Delete throw log'),tone:'danger',confirmText:tr('Slett','Delete'),cancelText:tr('Avbryt','Cancel')})&&expected===serial&&account?.userId===user)void show({type:'delete',id:s.id})}finally{remove.disabled=false}};
     row.append(label,download,remove);rows.append(row);
   }
   content.hidden=false;
 }catch{hide();status.textContent=tr('Kunne ikke lese lagret historikk.','Could not read saved history.')}
}
$('logRefresh').onclick=()=>void show();void show();
})();
