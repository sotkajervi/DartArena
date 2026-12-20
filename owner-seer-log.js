(()=>{
'use strict';
const $=id=>document.getElementById(id),content=$('logContent'),rows=$('logRows'),status=$('logStatus');
const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
$('logTitle').textContent=tr('SEER-historikk','SEER history');
$('logRefresh').textContent=tr('Oppdater','Refresh');
$('logInfo').textContent=tr('Logger fra PayloadHelper og ScoreV2. Lagres kun i denne nettleseren i opptil 7 dager. Nye logger lagres i IndexedDB. Eldre delvise logger kan ikke gjenopprettes. Ved full lagring varsles du. Inneholder private diagnosedata.','Logs from PayloadHelper and ScoreV2. Stored only in this browser for up to 7 days. New logs use IndexedDB. Old partial logs cannot be recovered. You will be warned if storage fills. Contains private diagnostic data.');
let serial=0,account=null,watching=false;
const inFlight=new Set(),terminal=new Set(['accepted','ignored']),statusMemory=new Map();
function hide(){account=null;content.hidden=true;rows.replaceChildren()}
async function authorize(){
 const n=++serial;hide();status.textContent=tr('Kontrollerer Owner-tilgang …','Checking Owner access …');
 try{
   const a=await window.DartArenaSeerAccount.load();if(n!==serial)return null;
   if(!a)throw Error('Owner required');
   if(!watching){watching=true;a.db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'||event==='SIGNED_IN'&&session?.user?.id!==a.userId){serial++;hide();status.textContent=tr('Tilgang krever Owner.','Owner access is required.')}})}
   account=a;const archive=window.DartArenaSeerCore.createPersistentLogArchive(window.localStorage,a.userId,window.indexedDB);
   return {a,archive,n};
 }catch{if(n===serial){hide();status.textContent=tr('Krever Owner-tilgang og tilgjengelig lokal lagring.','Owner access and available local storage required.')}return null}
}
function save(id,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=data.engine==='ScoreV2'?'seer-'+id+'.json':window.DartArenaSeerCore.logFilename?.(data,'seer-helper-'+id+'.json')||'seer-helper-'+id+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
// Owner explicitly reviews the committed correction, outside the game flow.
function showFeedback(data,access,sessionId){
 const candidates=data?.partial?[]:window.DartArenaSeerCore.feedbackCandidates(data?.events);
 const unchanged=async report=>{const latest=await access.archive.read(sessionId);return !latest?.partial&&JSON.stringify(window.DartArenaSeerCore.feedbackCandidates(latest?.events).find(e=>e.report.report_id===report.report_id)?.report)===JSON.stringify(report)};
 const section=document.createElement('section');section.className='card';
 const heading=document.createElement('h2');heading.textContent=tr('SEER-feilrapporter','SEER wrong-score feedback');section.append(heading);
 const note=document.createElement('p');note.textContent=tr('Send kun bekreftede feil i SEERs deteksjon. Rapporten endrer ikke kampresultatet.','Send only verified SEER detection errors. Feedback does not change the match result.');section.append(note);
 if(!candidates.length){const msg=document.createElement('p');msg.textContent=data?.partial?tr('Delvis logg. Feilrapporter kan ikke sendes sikkert.','Partial log. Feedback cannot safely be sent.'):tr('Ingen rapporterbare korrigeringer i denne loggen.','No reportable corrections in this log.');section.append(msg)}
 for(const entry of candidates){
   const report=entry.report,p=report.payload,key='dartarena-seer-feedback:'+access.a.userId+':'+report.report_id;
   const row=document.createElement('div');row.className='log-row';
   const label=document.createElement('span');
   const pairs=['1','2','3'].filter(i=>p.scores?.[i]!==p.manualScores?.[i]).map(i=>tr('Pil ','Dart ')+i+': '+p.scores?.[i]+' → '+p.manualScores?.[i]);
   label.textContent=new Date(entry.at).toLocaleString(en?'en-GB':'nb-NO')+' · '+pairs.join(' · ');row.append(label);
   const send=document.createElement('button');send.type='button';send.className='outline';
   let state=statusMemory.get(key)||'';try{state=state||localStorage.getItem(key)||''}catch{}
   const message=document.createElement('small');message.setAttribute('role','status');
   const update=()=>{
     send.textContent=state==='accepted'?tr('Rapportert','Reported'):state==='ignored'?tr('Ikke knyttet til kast','Not attached'):tr('Rapporter til SEER','Report to SEER');
     send.disabled=terminal.has(state)||inFlight.has(key)||report.board_id!==access.a.board;
   };
   update();
   send.onclick=async()=>{
     if(send.disabled||inFlight.has(key)||access.n!==serial)return;
     inFlight.add(key);update();
     try{
       if(!await unchanged(report)||access.n!==serial){message.textContent=tr('Rapporten er endret. Oppdater historikken.','Report changed. Refresh history.');return}
       const ok=await window.DartArenaSeerCore.confirmDialog(tr('Bekrefter du at dette er en faktisk SEER-feildeteksjon? '+pairs.join(' · '),'Confirm this is a genuine SEER detection error? '+pairs.join(' · ')),{title:tr('Rapporter feil til SEER','Report error to SEER'),confirmText:tr('Send rapport','Send report'),cancelText:tr('Avbryt','Cancel')});
       if(!ok||access.n!==serial)return;
       if(!await unchanged(report)||access.n!==serial){message.textContent=tr('Rapporten er endret. Oppdater historikken.','Report changed. Refresh history.');return}
       const fresh=await window.DartArenaSeerAccount.load();
       if(access.n!==serial||!fresh||fresh.userId!==access.a.userId||fresh.board!==report.board_id){message.textContent=tr('Tilgangen er endret.','Access changed.');return}
       if(!await unchanged(report)||access.n!==serial){message.textContent=tr('Rapporten er endret. Oppdater historikken.','Report changed. Refresh history.');return}
       const latest=statusMemory.get(key)||localStorage.getItem(key);if(terminal.has(latest)){state=latest;return}
       const result=await fresh.db.functions.invoke('seer-score-feedback',{body:report});
       if(result.error)throw Error('feedback unavailable');
       state=result.data?.status;
       if(terminal.has(state)){
         statusMemory.set(key,state);try{localStorage.setItem(key,state)}catch{}
         message.textContent=state==='accepted'?tr('Godtatt av SEER.','Accepted by SEER.'):tr('SEER fant ingen tilknyttet korrigering. Ikke send samme rapport igjen.','SEER found no attached correction. Do not resend the same report.');
       }else if(state==='provider_auth_failed')message.textContent=tr('SEER-nøkkelen ble avvist.','SEER rejected the API key.');
       else if(state==='provider_invalid_report')message.textContent=tr('SEER avviste rapportformatet.','SEER rejected the report format.');
       else message.textContent=tr('Ikke bekreftet. Prøv igjen senere med samme rapport-ID.','Not confirmed. Try again later with the same report ID.');
     }catch{message.textContent=tr('Rapportering ikke tilgjengelig. Ingen bekreftet innsending.','Reporting unavailable. No confirmed submission.')}
     finally{inFlight.delete(key);update()}
   };
   row.append(send,message);section.append(row);
 }
 rows.append(section);
}
function showConnection(row,data){
 const box=document.createElement('section');box.className='card';
 const title=document.createElement('strong');title.textContent=tr('Tilkobling · ScoreV2','Connection · ScoreV2');box.append(title);
 const list=document.createElement('ul');
 const seconds=e=>Number.isFinite(e.elapsedMs)?' · '+(e.elapsedMs/1000).toFixed(1)+' s':'';
 const faults={board_offline:tr('Skiva er frakoblet','Board offline'),calibration_error:tr('Kalibreringsfeil','Calibration error'),board_error:tr('Skivefeil','Board error')};
 for(const e of data.events){
   let label='';
   switch(e.event){
    case 'transport_lost':label=tr('Nettleseren mistet kontakten med SEER-tjenesten','Browser connection to SEER lost')+' ('+e.reason+')';break;
    case 'connected':label=e.reconnect?(e.recovered?tr('Forbindelsen og økten gjenopprettet','Connection and session recovered'):tr('Tilkoblet igjen · sjekk siste runde før Start','Reconnected · check last visit before Start'))+seconds(e):tr('Tilkoblet SEER-tjenesten','Connected to SEER');break;
    case 'board_fault':label=faults[e.fault]||tr('Skivefeil','Board error');break;
    case 'board_signal_restored':label=tr('Skiva svarer igjen · Start kreves','Board signal restored · Start required')+seconds(e);break;
    case 'connect_error':label=tr('Tilkobling mislyktes','Connection failed');break;
    case 'join_refused':label=tr('Tilgang til skiva avvist','Board access refused');break;
    case 'manual_disconnect':label=tr('Tilkoblingen ble avsluttet lokalt','Connection closed locally');break;
    case 'match_finished':label=tr('Kamp ferdig','Match finished');break;
    case 'page_left':label=tr('Kamprom forlatt','Room left');break;
    case 'missing_end':if(!e.turnId)continue;label=tr('Mangler avslutning på runden','Missing end of visit');break;
    case 'armed':label=tr('Klar for kast','Ready to throw');break;
    default:continue;
   }
   const item=document.createElement('li');
   item.textContent=new Date(e.at).toLocaleTimeString(en?'en-GB':'nb-NO')+' · '+label+
     (e.dartsSeen?' · '+e.dartsSeen+(e.dartsSeen===1?tr(' pil registrert',' dart detected'):tr(' piler registrert',' darts detected')):'');
   list.append(item);
 }
 box.append(list);row.after(box);
}
async function show(action=null){
 const access=await authorize();if(!access||access.n!==serial)return;
 const {archive}=access;
 try{
   if(action?.type==='download'){const data=await archive.read(action.id);if(access.n!==serial)return;if(data)save(action.id,data)}
   if(action?.type==='delete')await archive.remove(action.id);
   const sessions=await archive.list();if(access.n!==serial)return;rows.replaceChildren();
   status.textContent=sessions.length?'':tr('Ingen lagrede logger i denne nettleseren.','No saved logs in this browser.');
   for(const s of sessions){
     const row=document.createElement('div');row.className='log-row';
     const label=document.createElement('span');label.textContent=new Date(s.started).toLocaleString(en?'en-GB':'nb-NO')+' · '+(s.mode==='scorev2-local-rival'?'ScoreV2 · AI Rival':s.mode==='scorev2-local-x01'?'ScoreV2 · X01':s.mode.replace(/^scorev2-/,'ScoreV2 · '))+(s.opponent&&s.game?' · '+s.game+' · '+s.opponent:'')+' · '+s.count+' '+tr('hendelser','events')+(s.partial?' · '+tr('delvis logg','partial log'):'');
     const download=document.createElement('button');download.type='button';download.className='outline';download.textContent=tr('Last ned','Download');download.onclick=()=>void show({type:'download',id:s.id});
     const remove=document.createElement('button');remove.type='button';remove.className='outline';remove.textContent=tr('Slett','Delete');remove.onclick=async()=>{const expected=serial,user=account?.userId;remove.disabled=true;try{if(await window.DartArenaSeerCore.confirmDialog(tr('Slette denne lagrede loggen?','Delete this saved log?'),{title:tr('Slett kastelogg','Delete throw log'),tone:'danger',confirmText:tr('Slett','Delete'),cancelText:tr('Avbryt','Cancel')})&&expected===serial&&account?.userId===user)void show({type:'delete',id:s.id})}finally{remove.disabled=false}};
     const feedback=document.createElement('button');feedback.type='button';feedback.className='outline';feedback.textContent=tr('Feilrapporter','Wrong-score reports');feedback.onclick=()=>void show({type:'feedback',id:s.id});
     const v2=s.mode.startsWith('scorev2-');
     if(v2){
       feedback.textContent=tr('Tilkobling','Connection');
       feedback.onclick=()=>void show({type:'connection',id:s.id});
     }
     row.append(label,download,feedback,remove);rows.append(row);
     if(v2&&action?.type==='connection'&&action.id===s.id){
       const data=await archive.read(s.id);if(access.n!==serial)return;
       if(data?.engine==='ScoreV2')showConnection(row,data);
     }
   }
   if(action?.type==='feedback'){const data=await archive.read(action.id);if(access.n!==serial)return;showFeedback(data,access,action.id)}
   content.hidden=false;
 }catch{if(access.n===serial){hide();status.textContent=tr('Kunne ikke lese lagret historikk.','Could not read saved history.')}}
}
$('logRefresh').onclick=()=>void show();void show();
})();
