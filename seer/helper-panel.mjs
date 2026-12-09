// Native Owner beta. Scoring logic lives in the unchanged, pinned supplier module.
import * as vendor from '../vendor/seer-payload-helper/src/index.js';

function diagnosticPayload(p){
 const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>o?.[k]!==undefined).map(k=>[k,o[k]]));
 const time=pick(p[1]?.time,['unit','rpi_change_time','rpi_capture_start_time','rpi_change_to_capture_duration','rpi_capture_finished_time','rpi_capture_duration','api_start_time','rpi_to_api_duration','api_request_start_time','api_queue_duration','api_end_time','api_duration','total_duration']);
 const meta=pick(p[1],['rpi_code_version','calibration_id','is_calibration_reloaded','is_additional_capture','has_calibration_error','calibration_error_on_camera','board_bound_boxes','edges_color']);
 return [{...pick(p[0],['id','board_bound_boxes'])},{...meta,time},...p.slice(2).map(o=>pick(o,['Cam','darts','dx','dy','c','bbx','bby','score','multiplier','base_score','color','translation']))];
}
const tournamentPage=location=>/tournament-match-room\.html$/i.test(location?.pathname||'')||new URLSearchParams(location?.search||'').has('tournamentMatch');
// Only known shared online hosts are opted in; local and other games stay untouched.
const specialModes=Object.freeze({'dartarena-seer-online-cricket':'online-cricket','dartarena-seer-online-half-it-standard':'online-half-it-standard','dartarena-seer-online-half-it-dartcounter':'online-half-it-dartcounter','dartarena-seer-online-pentathlon':'online-pentathlon'});
export const modeFor=(args,location=globalThis.location)=>{
 const prefix=args?.logPrefix;
 if(typeof prefix!=='string')return null;
 if(Object.hasOwn(specialModes,prefix))return specialModes[prefix];
 const x01=/^dartarena-seer-(online|tournament)-x01_(501|170)$/.exec(prefix);
 if(!x01||(x01[1]==='tournament')!==tournamentPage(location))return null;
 return x01[1]+(x01[2]==='170'?'-170':'');
};
const label=d=>!d?.detected?'':d.score===50&&(d.baseScore===25||d.baseScore===50)?'D25':d.score===25&&d.baseScore===25?'S25':d.score===0||d.score===-1?'MISS':Number.isInteger(d.baseScore)&&d.baseScore>=1&&d.baseScore<=20&&[1,2,3].includes(d.multiplier)&&d.baseScore*d.multiplier===d.score?['','S','D','T'][d.multiplier]+d.baseScore:'';
export function mountHelperPanel(Core,args,legacyMount){
 const root=window;
 const {element,account,context,layout,commit,resolveResult,renderPreview,showTotal=()=>true,db}=args;
 const mode=modeFor(args);
 const x01Host=/^dartarena-seer-(online|tournament)-x01_/.test(args.logPrefix);
 const en=root.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
 const $=Core.buildCompactPanel(element,tr);
 element.setAttribute('data-no-i18n','');
 const details=$('saDetails'),status=$('saStatus'),dialog=$('saPicker');
 details.open=true;details.querySelector('summary strong').textContent='SEER · Helper';
 $('saDarts').hidden=true;
 const log=[];let delegate=null,stopped=false,autoAttempted=false,hasData=false,health=null,socket=null,connecting=false,online=false,board=null,turn=null,phase='idle',collecting=false,pending=null,cal=null,seen=new Set(),lastPing=0,ticket=0,busy=false,picker=null,overrides=['','',''],fault='',boardReady=false,lastSubmitted=null,autoTimer=null,autoReview=false;
 const record=(event,extra={})=>log.push({seq:log.length+1,at:new Date().toISOString(),event,...extra});
 const normal=document.createElement('button');normal.type='button';normal.className='outline';normal.textContent=tr('Vanlig SEER','Standard SEER');$('saManual').before(normal);
 normal.onclick=()=>{if(stopped||socket||connecting||busy)return;stopped=true;clearInterval(tick);const preview=element.querySelector('#seerOnlineRest');if(preview)element.after(preview);element.replaceChildren();delegate=legacyMount({...args,account:{...account,defaultEnabled:false}});const live=element.querySelector('#saLiveDarts'),footer=element.querySelector('#saFooter');if(x01Host&&live&&footer){const hud=document.createElement('div');hud.className='seer-online-visit';live.before(hud);hud.append(live,footer);if(preview)live.append(preview)}};
 const start=$('saResume'),disconnect=$('saManual'),arm=$('saRearm'),finish=$('saEnd'),send=$('saSaveEdit'),download=$('saLog');
 start.textContent=tr('Koble til Payload Helper','Connect Payload Helper');start.onclick=connect;
 disconnect.onclick=()=>stop('manual_disconnect');
 arm.textContent=tr('Start!','Start!');arm.onclick=()=>{const c=context();if(!online||busy||phase!=='waiting'||!c||c.state===lastSubmitted||collecting||!window.confirm(tr('Er skiven helt tom?','Is the board completely empty?')))return;board.clear({keepLastReset:true});boardReady=true;armTurn(c,'manual');sync()};
 finish.textContent=tr('Avslutt runden manuelt','End visit manually');finish.onclick=()=>{if(phase!=='capture'||!valid()||busy||collecting||!window.confirm(tr('Er alle pilene tatt ut?','Are all darts removed?')))return;review(board.getTurn(),true)};
 send.textContent=tr('Bekreft og registrer score','Confirm and submit score');send.onclick=()=>void submit('manual');
 // Place confirmation in the existing clickable HUD, not the collapsed settings.
 $('saFooter').querySelector('.seer-compact-actions').append(finish,send);
 const selects=[0,1,2].map(i=>$('saDart'+i));
 const shown=()=> (phase==='review'?(pending||['','','']):current()).map((h,i)=>overrides[i]||h||'');
 function closePicker(){picker=null;if(dialog.open)dialog.close()}
 for(let i=0;i<3;i++)$('saTile'+i).onclick=()=>{if(!valid()||busy||!['capture','review'].includes(phase)||collecting&&phase==='capture')return;cancelAuto();picker={i,turn};$('saPickerTitle').textContent=tr('Korriger pil ','Correct dart ')+(i+1);for(const b of dialog.querySelectorAll('[data-hit]'))b.setAttribute('aria-pressed',String(b.dataset.hit===shown()[i]));dialog.showModal()};
 $('saPickerClose').onclick=closePicker;dialog.addEventListener('cancel',e=>{e.preventDefault();closePicker()});dialog.addEventListener('close',()=>{picker=null;sync()});dialog.addEventListener('click',e=>{const b=e.target.closest('[data-hit]');if(!b||!picker)return;if(valid()&&picker.turn===turn&&!busy&&['capture','review'].includes(phase)){overrides[picker.i]=b.dataset.hit;record('correction_selected',{dart:picker.i+1,hit:b.dataset.hit});}closePicker();sync()});
 download.onclick=()=>{const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify({format:'dartarena-seer-helper-'+mode+'-v1',algorithm:'payload-helper',upstream:'4256da00aa0bafa38241a83f5cb6935450c7e533',events:log},null,2)],{type:'application/json'}));a.href=url;a.download='seer-helper-'+mode+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
 element.addEventListener('keydown',e=>e.stopPropagation());element.hidden=false;
 function valid(){return !!turn&&context()?.state===turn}
 function current(){return board?.getTurn()?.darts.map(label)||['','','']}
 function cancelAuto(){if(autoTimer!==null){clearTimeout(autoTimer);autoTimer=null}}
 function armTurn(c,reason){if(!boardReady||collecting||!c||c.state===lastSubmitted||busy||phase!=='waiting')return;turn=c.state;phase='capture';pending=null;overrides=['','',''];autoReview=false;record('armed',{rest:c.rest,stage:c.stage,reason})}
 function clearTurn({preserveReset=false}={}){cancelAuto();closePicker();overrides=['','',''];turn=null;pending=null;autoReview=false;phase=online?'waiting':'idle';if(!preserveReset){boardReady=false;collecting=false;if(board)board.clear({keepLastReset:true})}selects.forEach(s=>s.value='')}
 function resolved(c){if(!c)return null;const all=shown().map(h=>h||null),r=resolveResult(c,all,all.map(Boolean),false);return r&&!r.assumed?.length&&r.hits.every((h,i)=>all[i]===h)&&!all.slice(r.hits.length).some(h=>h&&h!=='MISS')?r:null}
 function scheduleAuto(){if(!online||busy||picker||phase!=='review'||!valid()||!autoReview||!boardReady||collecting||!resolved(context())){cancelAuto();return}if(autoTimer!==null)return;const expected=turn,n=ticket;autoTimer=setTimeout(()=>{autoTimer=null;if(ticket===n&&turn===expected&&valid()&&autoReview&&boardReady&&!collecting&&!picker)void submit('auto_reset')},500)}
 function stop(reason='manual_disconnect'){autoAttempted=true;hasData=false;health=null;fault=Core.connectionFault(reason,tr);if(delegate){delegate.stop(reason);return}ticket++;const old=socket;socket=null;connecting=false;online=false;clearTurn();if(old)Core.closeSocket(old);layout(false);renderPreview?.(null);record(reason);sync()}
 function review(t,manual=false){if(!valid())return;closePicker();pending=t.darts.map(label);phase='review';autoReview=!manual;selects.forEach((s,i)=>s.value=pending[i]||'');record('visit_review',{proposal:pending,manual});sync()}
 async function submit(reason){
  if(!online||busy||picker||phase!=='review'||!valid()||reason==='auto_reset'&&(!autoReview||!boardReady||collecting))return;
  const c=context(),id=turn,token=ticket,r=resolved(c);
  if(!r){status.textContent=tr('Kontroller alle kast. Velg BOM for manglende piler.','Check all darts. Select MISS for missing darts.');return}
  cancelAuto();busy=true;lastSubmitted=id;const proposal=pending?.slice();sync();let ok=false;try{ok=await commit(id,r.hits)===true}catch(e){record('commit_error',{message:String(e)})}finally{busy=false;record('visit_confirmed',{accepted:ok,proposal,hits:r.hits,rest:c.rest,stage:c.stage,reason});if(token===ticket){if(ok)clearTurn({preserveReset:reason==='auto_reset'||autoReview});else stop('commit_rejected')}sync()}
 }
 function sync(){if(delegate){delegate.sync();return}if(stopped)return;
  if(online&&!busy&&turn&&!valid()){record('turn_changed');const wasCollecting=collecting;clearTurn();collecting=wasCollecting}
  if(online&&Date.now()-lastPing>35000){stop('heartbeat_timeout');return}
  const c=context();if(!online&&!connecting&&!socket&&!autoAttempted&&!busy&&c&&account.defaultEnabled){autoAttempted=true;void connect();return}if(online&&!busy&&phase==='waiting'&&boardReady&&!collecting&&c&&c.state!==lastSubmitted)armTurn(c,'verified_reset');const active=online&&valid()&&['capture','review'].includes(phase);layout(online||connecting,!!socket);
  normal.hidden=!!socket||connecting;normal.disabled=busy;start.hidden=!!socket||connecting;start.disabled=busy;disconnect.hidden=!socket&&!connecting;disconnect.disabled=busy;
  arm.hidden=!online||phase!=='waiting'||!c||c.state===lastSubmitted||boardReady||collecting;arm.disabled=busy;finish.hidden=!active||phase!=='capture'||collecting;finish.disabled=busy||!!picker;send.hidden=!active||phase!=='review'||(autoReview&&boardReady&&!collecting&&!!resolved(c));send.disabled=busy||!!picker||!resolved(c);download.disabled=!log.length;
  $('saFooter').classList.toggle('seer-initial-start',!arm.hidden);
  const h=shown().map(x=>x||null),names=h.map(v=>v==='D25'?'BULL':v==='S25'?'25':v==='MISS'?tr('BOM','MISS'):v||'–');
  $('saLiveDarts').hidden=!active;$('saCompactHits').textContent=names.join(' · ');$('saTotal').hidden=!showTotal(c);$('saLiveTotal').hidden=!showTotal(c);const total=h.reduce((n,v)=>n+(Core.points(v)||0),0);$('saTotal').textContent=active&&h.some(Boolean)?total+' P':'–';$('saLiveTotal').textContent=h.some(Boolean)?total+' P':'';
  for(let i=0;i<3;i++){$('saTileHit'+i).textContent=names[i];$('saTile'+i).disabled=!active||busy||collecting&&phase==='capture';$('saTile'+i).dataset.corrected=String(!!overrides[i]);selects[i].value=h[i]||''}
  renderPreview?.(active?{context:c,hits:h,tracked:h.map(Boolean)}:null);
  Core.renderConnectionStatus($('saConnection'),tr,{connected:online,connecting,hasData,health,ready:active&&!collecting,fault});
  status.textContent=busy?tr('Registrerer…','Saving…'):connecting?tr('Kobler til…','Connecting…'):!online?fault||tr('Manuell scoring aktiv.','Manual scoring active.'):!c?tr('Venter på din tur','Waiting for your turn'):phase==='waiting'?tr('Venter på tom skive','Waiting for empty board'):phase==='review'?(autoReview&&boardReady&&!collecting&&resolved(c)?tr('Registrerer runden automatisk …','Submitting visit automatically …'):tr('Kontroller uavklarte piler','Check unresolved darts')):collecting?tr('Piluttak – venter på reset','Collecting – waiting for reset'):tr('Klar for kast','Ready for throws');
  scheduleAuto();
 }
 async function connect(){if(stopped||socket||connecting||busy)return;autoAttempted=true;const n=++ticket;fault='';hasData=false;health=null;connecting=true;sync();try{
   const a=await root.DartArenaSeerAccount.load();if(n!==ticket||stopped)return;if(!a?.board||a.userId!==account.userId||a.helperEnabled!==true)throw Error('Owner access required');
   await Core.loadDependencies();if(n!==ticket||stopped)return;
   board=new vendor.AutoscoringBoard();seen=new Set();cal=null;lastSubmitted=null;const s=Core.createSocket();socket=s;
   s.on('connect',()=>{if(s!==socket)return;online=true;connecting=false;lastPing=Date.now();clearTurn();details.open=false;Core.join(s,a.board);record('connected');sync()});
   s.on('ping',()=>{if(s===socket)lastPing=Date.now()});
   s.on('board_status',input=>{if(s!==socket)return;const st=Core.readBoardStatus(input);if(st){health=st;record('board_status',{status:st.status,fault:st.fault});if(st.fault)stop(st.fault);else sync()}});
   for(const e of ['disconnect','connect_error','join_refused','calibration-failed','board-calibration-error'])s.on(e,()=>{if(s===socket)stop(e)});
   s.on('hand_detected',input=>{if(s!==socket||!online)return;collecting=true;boardReady=false;cancelAuto();if(phase==='capture'&&valid())closePicker();record('hand_detected',{collecting});sync()});
   s.on('score',input=>{if(s!==socket||!online)return;lastPing=Date.now();try{
     const p=typeof input==='string'?vendor.parsePayload(input):structuredClone(input);if(!Array.isArray(p)||!p[0]?.id||!p[1]?.time)throw Error('Invalid payload');const raw=diagnosticPayload(p);const throwId=p[0].id;hasData=true;
     if(seen.has(throwId))return;seen.add(throwId);if(seen.size>10000)throw Error('Diagnostic session limit');
     const meta=p[1];if(meta.has_calibration_error===true||cal!=null&&meta.calibration_id!=null&&cal!==meta.calibration_id){record('calibration_fault',{throwId});stop('calibration_fault');return}if(meta.calibration_id!=null)cal=meta.calibration_id;
     if(!busy&&turn&&!valid()){record('turn_changed');const wasCollecting=collecting;clearTurn();collecting=wasCollecting}
     let decision='inactive';
     if(board.isOutdated(p))decision='outdated';
     else if(board.isReset(p)){
       const u=board.addPayload(p);decision=u.type;
       if(u.type==='reset'){
         collecting=false;boardReady=true;
         if(phase==='capture'&&valid()&&!busy){if(u.endedTurn.dartsDetected>0||overrides.some(Boolean))review(u.endedTurn);else pending=null}
       }
     }
     else if(collecting){decision='hand_ignored'; /* ignore all scoring data until the vendor reset */}
     else if(phase==='capture'&&valid()&&!busy){
       boardReady=false;
       if(board.isTooOld(p)){decision='tooOld';board.ignorePayload(p,{carryOver:false})}
       else decision=board.addPayload(p).type;
     }else{
       // Never score an opponent's darts or frames during an outstanding write.
       // A non-reset payload invalidates the previous clear-board evidence.
       boardReady=false;cancelAuto();
       if(phase==='review'&&!busy){autoReview=false;record('auto_review_cancelled',{throwId})}
     }
     record('score',{throwId,payload:raw,decision,proposal:pending??current()});sync();
   }catch(e){record('payload_error',{message:String(e)});stop('payload_error')}});
   s.connect();
 }catch(e){if(n===ticket){record('connect_error',{message:String(e)});stop('connect_error')}}}
 const tick=setInterval(()=>{if(stopped||delegate){clearInterval(tick);return}sync()},500);
 db.auth.onAuthStateChange((e,session)=>{if(e==='SIGNED_OUT'||e==='USER_UPDATED'||e==='SIGNED_IN'&&session?.user?.id!==account.userId){stop('access_revoked');stopped=true;log.length=0;seen.clear();element.hidden=true;clearInterval(tick)}});
 root.addEventListener('pagehide',()=>{stop('page_left');stopped=true;clearInterval(tick)},{once:true});
 sync();return {sync,stop(){if(stopped&&!delegate)return;stop('stopped');stopped=true;clearInterval(tick)},reset(){if(delegate)delegate.reset();else stop('match_reset')}};
}
