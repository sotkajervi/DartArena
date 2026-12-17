(()=>{
'use strict';
const w=window,d=document,button=d.getElementById('daAdminCenterBtn'),panel=d.getElementById('daAdminCenterContent'),status=d.getElementById('daAdminCenterStatus');
if((!button&&!panel)||!w.supabase)return;
const db=w.DartArenaSupabaseClient||(w.DartArenaSupabaseClient=w.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK'));
const performanceLink=d.getElementById('daSeerPerformanceLink'),historyLink=d.getElementById('daSeerHistoryLink');
const fxLink=d.getElementById('daFxStudioLink'),seerGroup=d.getElementById('daAdminSeerGroup'),devGroup=d.getElementById('daAdminDevGroup');
const seerControl=d.getElementById('daSeerAccessControl'),seerStatus=d.getElementById('daSeerAccessStatus');
const seerButtons=Array.from(seerControl?.querySelectorAll('[data-seer-mode]')||[]);
let seerMode=null,seerBusy=false,seerOwner=false;
const setSeerButtons=()=>seerButtons.forEach(b=>{b.disabled=!seerOwner||seerBusy||!seerMode||b.dataset.seerMode===seerMode;b.setAttribute('aria-pressed',String(b.dataset.seerMode===seerMode))});
let serial=0,verifiedUser=null,pending=null;
const tr=(no,en)=>w.DartArenaI18n?.getLanguage()==='en'?en:no;
function hide(){if(seerGroup)seerGroup.hidden=true;if(devGroup)devGroup.hidden=true;seerOwner=false;seerMode=null;if(seerControl)seerControl.hidden=true;setSeerButtons();verifiedUser=null;if(fxLink)fxLink.hidden=true;if(performanceLink)performanceLink.hidden=true;if(historyLink)historyLink.hidden=true;if(button)button.hidden=true;if(panel)panel.hidden=true;}
async function readSeerMode(token){
 if(!seerControl||!seerOwner)return;
 try{const {data,error}=await db.rpc('seer_access_mode');if(token!==serial||!seerOwner)return;if(error||!['owner_only','pilot','public'].includes(data))throw Error('Unavailable');seerMode=data;seerStatus.textContent=({owner_only:tr('Nødstopp aktiv · kun Owner','Emergency stop · Owner only'),pilot:tr('Pilotmodus · Public Beta stengt','Pilot mode · Public Beta closed'),public:tr('Public Beta åpen','Public Beta open')})[data]}
 catch{if(token!==serial||!seerOwner)return;seerMode=null;seerStatus.textContent=tr('Tilgangsbryter ikke tilgjengelig. Ingen endring gjort.','Access switch unavailable. No change made.')}
 finally{setSeerButtons()}
}
for(const b of seerButtons)b.onclick=async()=>{
 const mode=b.dataset.seerMode,token=serial,user=verifiedUser,previousMode=seerMode;
 if(!seerOwner||seerBusy||!seerMode||mode===seerMode||!['owner_only','pilot','public'].includes(mode))return;
 const dialog=w.DartArenaDialog;
 if(!dialog?.confirm){seerStatus.textContent=tr('Bekreftelsesdialogen er ikke tilgjengelig. Oppdater siden. Ingen endring gjort.','Confirmation dialog unavailable. Refresh the page. No change made.');return}
 const options={
  public:{title:tr('Åpne SEER Public Beta','Open SEER Public Beta'),message:tr('Vil du åpne SEER for alle registrerte brukere? Du kan når som helst stenge tilgangen igjen i Admin Center.','Open SEER to all registered users? You can close access again at any time in Admin Center.'),confirmText:tr('Åpne beta','Open beta'),tone:'info'},
  pilot:{title:tr('Bytt til pilotmodus','Switch to pilot mode'),message:tr('Public Beta stenges. Kun Owner og brukere med gyldig pilottilgang kan bruke SEER.','Public Beta closes. Only Owner and users with valid pilot access can use SEER.'),confirmText:tr('Aktiver pilotmodus','Enable pilot mode'),tone:'warning'},
  owner_only:{title:tr('Aktiver nødstopp','Activate emergency stop'),message:tr('SEER-tilgangen stenges for alle unntatt Owner. Berørte spillere må fortsette med manuell scoring.','SEER access closes for everyone except Owner. Affected players must continue with manual scoring.'),confirmText:tr('Aktiver nødstopp','Activate emergency stop'),tone:'danger'}
 }[mode];
 seerBusy=true;setSeerButtons();
 try{
  let accepted=false;
  try{accepted=await dialog.confirm(options.message,{title:options.title,confirmText:options.confirmText,cancelText:tr('Avbryt','Cancel'),tone:options.tone,kicker:'DARTARENA · SEER'})}catch{if(token===serial&&seerOwner)seerStatus.textContent=tr('Bekreftelsesdialogen kunne ikke åpnes. Ingen endring gjort.','Could not open confirmation dialog. No change made.');return}
  if(accepted!==true||token!==serial||!seerOwner||verifiedUser!==user||seerMode!==previousMode)return;
  try{const {data,error}=await db.rpc('set_seer_access_mode',{p_mode:mode});if(error||data!==mode)throw Error('Unconfirmed change');await readSeerMode(token)}catch{await readSeerMode(token);if(token===serial&&seerOwner)seerStatus.textContent+=tr(' · Endring kunne ikke bekreftes.',' · Change could not be confirmed.')}
 }finally{seerBusy=false;setSeerButtons()}
};
async function check(expectedUser){
 const token=++serial;
 try{
  const {data,error}=await db.auth.getSession();if(token!==serial)return;
  if(error||!data?.session?.user){hide();if(status)status.textContent=tr('Logg inn som administrator for å fortsette.','Sign in as an administrator to continue.');return;}
  const userId=data.session.user.id;if(expectedUser&&expectedUser!==userId){hide();return;}if(verifiedUser!==userId)hide();
  const [a,o]=await Promise.all([db.rpc('is_admin'),db.rpc('is_owner')]);if(token!==serial)return;
  if(a.error||o.error||(a.data!==true&&o.data!==true)){hide();if(status)status.textContent=tr('Tilgang krever Admin eller Owner.','Admin or Owner access is required.');return;}
  verifiedUser=userId;
  seerOwner=o.data===true;if(seerControl){seerControl.hidden=!seerOwner;if(seerOwner)void readSeerMode(token);else{seerMode=null;setSeerButtons()}}
  if(seerGroup)seerGroup.hidden=o.data!==true;if(devGroup)devGroup.hidden=o.data!==true;
  if(fxLink)fxLink.hidden=o.data!==true;
  if(performanceLink)performanceLink.hidden=o.data!==true;if(historyLink){historyLink.hidden=o.data!==true;historyLink.textContent=tr('SEER-historikk','SEER history');}
  if(button)button.hidden=false;
  if(panel)panel.hidden=false;
  if(status)status.textContent='';
 }catch{if(token===serial){hide();if(status)status.textContent=tr('Kunne ikke kontrollere tilgang.','Unable to verify access.');}}
}
function refresh(){if(pending)return pending;const task=check();pending=task;task.finally(()=>{if(pending===task)pending=null});return task;}
w.DartArenaAdminCenter={prepare:async userId=>{if(pending)await pending;if(verifiedUser!==userId)await refresh();}};
if(button)button.onclick=()=>{w.location.href='admin-center.html'};
w.addEventListener('dartarena:lobby-entered',refresh);
w.addEventListener('dartarena:lobby-ready',refresh);
w.addEventListener('dartarena:lobby-left',()=>{serial++;pending=null;hide()});
db.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){serial++;pending=null;hide();if(panel)w.location.replace('index.html');}else setTimeout(refresh,0)});
const groupHeadings=Array.from(d.querySelectorAll?.('[data-admin-heading-en]')||[]).map(el=>({el,no:el.textContent,en:el.dataset.adminHeadingEn}));
function updateGroupHeadings(){for(const {el,no,en} of groupHeadings)el.textContent=tr(no,en)}
updateGroupHeadings();
d.addEventListener('dartarena:languagechange',()=>{updateGroupHeadings();if(panel&&panel.hidden)refresh()});
refresh();
})();