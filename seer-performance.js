(()=>{
'use strict';
const $=id=>document.getElementById(id),Core=window.DartArenaSeerCore,accountApi=window.DartArenaSeerAccount;
let account=null,serial=0,rows=[],selected=[],status='loading',lastActiveUser=null;
const tr=(no,en)=>window.DartArenaI18n?.getLanguage?.()==='en'?en:no;
const num=n=>Number(n).toLocaleString(tr('nb-NO','en-GB'),{maximumFractionDigits:1});
const ms=n=>n===null?'–':num(Math.round(n))+' ms';
const H=3600000;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
function tile(label,value,caption){const d=el('div',undefined,'perf-tile');d.append(el('small',label),el('strong',value),el('span',caption));return d}
function bar(label,value,max,display){const d=el('div',undefined,'perf-bar-row'),track=el('div',undefined,'perf-bar'),fill=el('i');fill.style.width=Math.max(0,Math.min(100,max>0?value/max*100:0))+'%';track.append(fill);d.append(el('span',label),track,el('span',display,'perf-bar-value'));return d}
function labelMode(s){return s.replace(/^dartarena-seer-/,'').replace(/-/g,' ')}
function hide(message){account=null;rows=[];selected=[];$('perfContent').hidden=true;$('perfExport').hidden=true;$('perfStatus').textContent=message}
function localize(){
 document.documentElement.lang=tr('no','en');
 for(const [id,no,en] of [['perfBack','Til Admin Center','Back to Admin Center'],['perfExport','Eksporter JSON','Export JSON'],['perfPeriodLabel','Periode','Period'],['perfModeLabel','Spillmodus','Game mode'],['perfLocal','Passiv beta-diagnostikk. Data lagres kun i denne nettleseren, opptil 30 dager (ikke i Supabase). Ingen ekstra SEER-tilkoblinger.','Passive beta diagnostics. Data is stored only in this browser for up to 30 days (not in Supabase). No extra SEER connections.'],['perfLatencyTitle','Målt responstid','Measured latency'],['perfQualityTitle','Diagnostikk','Diagnostics'],['perfTrendTitle','Responstid over tid','Latency over time'],['perfCorrectionTitle','Treff etter korrigering','Corrected destination hits'],['perfModesTitle','Fordeling per spillmodus','By game mode'],['perfLatencyNote','Kun captures med synlige piler og gyldige API-tidsmålinger. Opplasting og analyse er separate gjennomsnitt. Summen beregnes kun når begge målingene finnes i samme capture. API-total måles bare når API-et sender total_duration; ikke nettleserforsinkelse eller tid per kamera.','Only occupied captures with valid API timing. Upload and analysis are separate averages. The sum uses only captures with both measurements. API total is measured only when the API sends total_duration; not browser latency or per-camera timing.'],['perfFootnote','Korrigeringer under registrering er ikke et mål på faktisk presisjon. Uavklart = ingen automatisk forslag ved bekreftelse, uten antatte bom. Etterrettinger telles som handlinger. Kalibreringsfeil teller rapporterte signaler, ikke unike feil. Perioder bruker timeblokker, siste tilkobling kan være del av en kamp.','Corrections before submission are not ground-truth accuracy. Unresolved = no automatic proposal at confirmation, excluding inferred misses. Later edits count as actions. Calibration errors count reported signals, not unique incidents. Periods use hourly buckets; latest connection may be part of a match.']])$(id).textContent=tr(no,en);
 const opts=$('perfPeriod').options;[tr('Siste tilkobling','Latest connection'),tr('24 timer','24 hours'),tr('7 dager','7 days'),tr('30 dager','30 days')].forEach((v,i)=>opts[i].textContent=v);
}
function render(){
 if(!account)return;localize();
 const mode=$('perfMode').value,period=$('perfPeriod').value;
 let list=rows.filter(r=>!mode||r.mode===mode);
 if(period==='latest'){const latest=list.reduce((best,r)=>!best||r.lastAt>best.lastAt?r:best,null)?.session;list=list.filter(r=>r.session===latest)}else list=list.filter(r=>r.at+H>Date.now()-Number(period)*H);
 selected=list;
 const s=Core.summarizePerformance(list),c=s.counts,rate=c.darts?num(c.corrected/c.darts*100)+' %':'–';
 $('perfStatus').textContent=list.length?tr('Lokal diagnostikk · oppdateres automatisk','Local diagnostics · updates automatically'):tr('Ingen målinger i valgt periode. Spill en SEER-kamp for å samle data.','No measurements in this period. Play a SEER match to collect data.');
 $('perfTiles').replaceChildren(tile(tr('Opplasting + analyse','Upload + analysis'),ms(s.pipelineMs),num(c.pipelineN)+' captures'),tile(tr('Registrerte piler','Recorded darts'),num(c.darts),num(c.visits)+tr(' bekreftede runder',' confirmed visits')),tile(tr('Korrigeringer','Corrections'),rate,num(c.corrected)+tr(' piler før bekreftelse',' darts before confirmation')),tile(tr('Uavklarte ved bekreftelse','Unresolved at confirmation'),num(c.unresolved),num(c.assumed)+tr(' antatte bom',' inferred misses')));
 const timings=[[tr('Opplasting','Upload'),s.uploadMs],[tr('Analyse','Analysis'),s.analysisMs],[tr('Opplasting + analyse','Upload + analysis'),s.pipelineMs],[tr('API-total','API total'),s.totalMs]],max=Math.max(1,...timings.map(x=>x[1]||0));
 $('perfLatency').replaceChildren(...timings.map(([k,v])=>bar(k,v||0,max,ms(v))));
 $('perfQuality').replaceChildren(...[[tr('Captures med piler','Occupied captures'),c.occupied],[tr('Tomme captures','Empty captures'),c.empty],[tr('Duplikater','Duplicates'),c.duplicates],[tr('Ute av rekkefølge','Out of order'),c.outOfOrder],[tr('Håndsignaler','Hand signals'),c.handEvents],[tr('Kalibreringssignaler','Calibration signals'),c.calibrationEvents],[tr('Kalibreringsfeil','Calibration errors'),c.calibrationErrors],[tr('Frakoblingssignaler','Disconnect signals'),c.disconnects],[tr('Etterrettinger','Later edits'),c.postEdits]].map(([k,v])=>{const d=el('div',undefined,'perf-bar-row');d.append(el('span',k),el('span',''),el('span',num(v),'perf-bar-value'));return d}));
 const trend=new Map();for(const r of list){const date=new Date(r.at).toLocaleDateString(tr('nb-NO','en-GB'),{day:'2-digit',month:'short'});const key=period==='24'||period==='latest'?date+' '+new Date(r.at).getHours().toString().padStart(2,'0')+':00':date;if(!trend.has(key))trend.set(key,[]);trend.get(key).push(r)}
 const values=[...trend].map(([k,r])=>{const z=Core.summarizePerformance(r);return [k,z.pipelineMs]}).filter(x=>x[1]!==null);
 $('perfTrend').replaceChildren(...(values.length?values.slice(-30).map(([k,v])=>bar(k,v,Math.max(1,...values.map(x=>x[1])),ms(v))):[el('p',tr('Ingen komplette opplastings- og analysemålinger i perioden.','No paired upload and analysis measurements in this period.'),'perf-note')]));
 const corr=Object.entries(s.corrections).sort((a,b)=>b[1]-a[1]).slice(0,12);
 $('perfCorrections').replaceChildren(...(corr.length?corr.map(([k,v])=>bar(k,v,corr[0][1],num(v))):[el('p',tr('Ingen korrigeringer registrert.','No corrections recorded.'),'perf-note')]));
 const grouped=new Map();for(const r of list){if(!grouped.has(r.mode))grouped.set(r.mode,[]);grouped.get(r.mode).push(r)}
 const head=el('tr');for(const h of [tr('Modus','Mode'),tr('Piler','Darts'),tr('Rettinger','Corrections'),tr('Oppl. + analyse','Upload + analysis')])head.append(el('th',h));$('perfModeHead').replaceChildren(head);
 $('perfModeBody').replaceChildren(...[...grouped].map(([k,r])=>{const v=Core.summarizePerformance(r),t=el('tr');for(const a of [labelMode(k),num(v.counts.darts),num(v.counts.corrected),ms(v.pipelineMs)])t.append(el('td',a));return t}));
 $('perfExport').disabled=!list.length;
}
function refresh(){if(!account)return;try{rows=Core.readPerformance(account.userId,localStorage)}catch{rows=[]}
 const modes=[...new Set(rows.map(r=>r.mode))].sort(),old=$('perfMode').value;$('perfMode').replaceChildren(new Option(tr('Alle','All'),''),...modes.map(k=>new Option(labelMode(k),k)));if(modes.includes(old))$('perfMode').value=old;render()}
async function authorize(){const ticket=++serial;hide(tr('Kontrollerer tilgang …','Verifying access …'));try{const a=await accountApi.load();if(ticket!==serial)return;if(!a){hide(tr('Tilgang krever Owner.','Owner access required.'));return}account=a;lastActiveUser=a.userId;$('perfContent').hidden=false;$('perfExport').hidden=false;refresh();if(!a.db.__daPerformanceAuth){a.db.__daPerformanceAuth=true;a.db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user?.id!==lastActiveUser){serial++;hide(tr('Tilgang krever Owner.','Owner access required.'))}})}}catch{if(ticket===serial)hide(tr('Kunne ikke kontrollere tilgang.','Unable to verify access.'))}}
$('perfPeriod').onchange=render;$('perfMode').onchange=render;
$('perfExport').onclick=()=>{if(!account||!selected.length)return;const data={format:'dartarena-seer-performance-v1',exportedAt:new Date().toISOString(),period:$('perfPeriod').value,summary:Core.summarizePerformance(selected),rows:selected};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='dartarena-seer-performance-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
window.addEventListener('storage',e=>{if(account&&e.key?.startsWith('dartarena-seer-performance-v1:'+account.userId+':'))refresh()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)authorize()});
document.addEventListener('dartarena:languagechange',()=>{localize();refresh()});
localize();authorize();
})();
