// Owner-only local Pentathlon experiment. No network scoring, no changes to the engine.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.DartArenaSeerPentathlon=api;
})(typeof window==='object'?window:null,function(){
 'use strict';
 function dart(hit){
   if(hit==='MISS')return {n:0,m:0};
   const m=/^([SDT])([1-9]|1[0-9]|20|25)$/.exec(hit||'');
   if(!m||m[1]==='T'&&m[2]==='25')throw Error('Velg et gyldig treff for hver kastet pil.');
   return {n:Number(m[2]),m:{S:1,D:2,T:3}[m[1]]};
 }
 function plan(E,state,hits){
   if(state?.status!=='playing'||state.current.pending.length||!Array.isArray(hits)||hits.length<1||hits.length>3)throw Error('Ingen gyldig, tom tur.');
   const c=state.current,p=c.turn,ds=hits.map(dart);
   if(!ds.every(E.isDart))throw Error('Ugyldig treff.');
   if(c.kind==='x01'){
     let rest=c.remaining[p],score=0,bust=false,checkout=false;
     for(let i=0;i<ds.length;i++){
       const d=ds[i],value=d.n*d.m;score+=value;rest-=value;
       bust=rest<0||rest===1||(rest===0&&d.m!==2);
       checkout=rest===0&&!bust;
       if((bust||checkout)&&i!==ds.length-1)throw Error('Turen sluttet tidligere. Velg riktig antall kastede piler.');
     }
     if(ds.length!==3&&!bust&&!checkout)throw Error('Velg tre piler med mindre turen er avsluttet.');
     const next=E.submitX01(state,{score,bust,doubleConfirmed:checkout,darts:ds.length});
     return {next,label:'SEER: '+(bust?'BUST':checkout?'Utsjekk '+score:String(score)),score:bust?0:score};
   }
   if(!['shanghai','clock','half'].includes(c.kind))throw Error('Øvelsen støttes ikke.');
   if(c.kind!=='clock'&&ds.length!==3)throw Error('Denne øvelsen krever tre piler.');
   let next=state;
   for(let i=0;i<ds.length;i++){
     if(next.status!=='playing'||next.current.turn!==p||next.current.done[p]||
        (i>0&&next.current.pending.length===0))throw Error('Turen er allerede avsluttet. Velg riktig antall piler.');
     next=E.submitDart(next,ds[i]);
   }
   if(next.status==='playing'&&next.current.pending.length)throw Error('Registrer resten av de tre pilene.');
   return {next,label:'SEER: '+ds.map(E.labelDart).join(' · '),score:ds.reduce((a,d)=>a+d.n*d.m,0)};
 }
 function mount({element,db,engine,context,commit}){
   const en=window.DartArenaI18n?.getLanguage?.()==='en',tr=(no,yes)=>en?yes:no;
   const $=id=>element.querySelector('#'+id);
   element.innerHTML='<div class="heading"><div><small>OWNER · BETA</small><h2>SEER · Pentathlon</h2></div></div>'+
   '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end"><label class="field"><span id="psBoardLabel"></span><input id="psBoard" autocomplete="off" spellcheck="false"></label><button type="button" class="primary" id="psConnect"></button><button type="button" class="outline" id="psDisconnect" disabled></button><button type="button" class="outline" id="psSave" disabled></button></div>'+
   '<p id="psStatus" role="status"></p><div id="psVisit" hidden><p id="psTurn"></p><div style="display:flex;gap:8px;flex-wrap:wrap" id="psDarts"></div><label class="field"><span id="psCountLabel"></span><select id="psCount"><option value="3">3</option><option value="2">2</option><option value="1">1</option></select></label>'+
   '<p id="psPreview" aria-live="polite"></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="primary" id="psConfirm" disabled></button><button type="button" class="outline" id="psRemoved"></button><button type="button" class="outline" id="psManual" hidden disabled></button></div></div>';
   const labels={psBoardLabel:tr('Skive-ID','Board ID'),psConnect:tr('Koble til','Connect'),psDisconnect:tr('Koble fra','Disconnect'),psSave:tr('Lagre SEER-logg','Save SEER log'),psCountLabel:tr('Antall kastede piler','Darts thrown'),psConfirm:tr('Bekreft SEER-runde','Confirm SEER visit'),psRemoved:tr('Pilene tatt ut','Darts removed'),psManual:tr('Skiven er tom – fortsett','Board is empty – continue')};
   for(const [id,label] of Object.entries(labels))$(id).textContent=label;
   const choices=['MISS','S25','D25',...['S','D','T'].flatMap(r=>Array.from({length:20},(_,i)=>r+(i+1)))];
   for(let i=0;i<3;i++){
     const label=document.createElement('label');label.className='field';label.textContent=tr('Pil ','Dart ')+(i+1);
     const select=document.createElement('select');select.id='psDart'+i;
     select.append(new Option(tr('Uavklart','Unresolved'),''));
     for(const hit of choices)select.append(new Option(hit==='MISS'?tr('BOM','MISS'):hit==='S25'?'25':hit==='D25'?'BULL 50':hit,hit));
     label.append(select);$('psDarts').append(label);
   }
   let owner=true,socket=null,connecting=false,connected=false,timer=null,visit=new SeerTrackingV2(),phase='removal',bound=null,overrides=[null,null,null],records=[],aliases=new Map(),boardIndex=0,board=null,authEpoch=0,loading=null,committing=false,notice='';
   const alias=x=>{if(!aliases.has(x))aliases.set(x,'id-'+(aliases.size+1));return aliases.get(x)};
   const proposal=()=>[1,2,3].map(n=>visit.darts.has(n)?SeerVisit.selected(visit.darts.get(n)):null);
   function record(event,extra={}){
     const c=context();
     records.push({seq:records.length+1,at:new Date().toISOString(),event,source:'live',board,stage:c?.stage??null,player:c?.player??null,...extra});
     $('psSave').disabled=!records.length;
   }
   function exportScore(raw){
     if(typeof raw==='string'){try{raw=JSON.parse(raw)}catch{return null}}
     if(!Array.isArray(raw))return null;
     const [identity,meta,...observations]=raw;
     return {throwId:typeof identity?.id==='string'&&identity.id.trim()?alias(identity.id):null,calibrationId:typeof meta?.calibration_id==='string'?alias(meta.calibration_id):null,calibrationError:meta?.has_calibration_error===true,
       observations:observations.map(d=>Object.fromEntries(['Cam','darts','dx','dy','bbx','bby','c','score','multiplier','base_score'].filter(k=>Number.isFinite(d?.[k])).map(k=>[k,d[k]])))};
   }
   function block(reason){
     visit.confirm();phase='removal';bound=null;overrides=[null,null,null];$('psCount').value='3';notice=reason;
   }
   function sync(){
     if(!owner)return;
     const c=context(),now=Date.now();
     if(!committing&&phase==='capture'&&(!c||c.state!==bound))block(tr('Turen er endret. Tøm skiven før neste SEER-runde.','Turn changed. Clear the board before the next SEER visit.'));
     if(connected&&phase==='guard'&&c&&(!visit.awaitEmpty||visit.ready(now))){phase='capture';bound=c.state;notice=''}
     const capture=connected&&phase==='capture'&&c?.state===bound;
     const auto=proposal(),count=Number($('psCount').value),hits=auto.map((h,i)=>overrides[i]===null?h:overrides[i]).slice(0,count);
     $('psVisit').hidden=!socket;
     $('psTurn').textContent=c?c.name+' · '+c.target:tr('Ingen aktiv menneskelig tur','No active human turn');
     $('psStatus').textContent=notice||(connecting?tr('Kobler til …','Connecting …'):!connected?tr('Frakoblet','Disconnected'):phase==='removal'?tr('Ta ut pilene og trykk Pilene tatt ut.','Remove darts and press Darts removed.'):phase==='guard'?tr('Venter på stabil tom skive / aktiv tur …','Waiting for stable empty board / active turn …'):tr('Klar for kast – bekreft før uttak.','Ready for throws – confirm before removal.'));
     $('psConnect').disabled=!!socket||connecting;$('psBoard').disabled=!!socket||connecting;$('psDisconnect').disabled=!socket&&!connecting;
     for(let i=0;i<3;i++){const select=$('psDart'+i);select.value=(overrides[i]===null?auto[i]:overrides[i])||'';select.disabled=!capture||i>=count}
     $('psCount').disabled=!capture;
     $('psRemoved').disabled=!connected||phase==='guard';
     $('psManual').hidden=phase!=='guard'||!connected||!visit.canManualRearm(now);
     $('psManual').disabled=$('psManual').hidden||!c;
     let result=null,message='';
     if(capture&&hits.every(Boolean)){try{result=plan(engine,c.state,hits);message=result.label}catch(e){message=e.message}}
     else if(capture)message=tr('Korriger uavklarte piler før bekreftelse.','Correct unresolved darts before confirmation.');
     $('psPreview').textContent=message;$('psConfirm').disabled=!result||committing;
   }
   function stop(reason){
     if(socket||connecting)record(reason||'manual_disconnect');
     const previous=socket;socket=null;connected=false;connecting=false;
     if(previous){previous.removeAllListeners();previous.disconnect()}
     if(timer!==null){clearInterval(timer);timer=null}
     block('');sync();
   }
   async function loadSocket(){
     if(typeof window.io==='function')return;
     if(!loading)loading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/socket.io-client@4.8.1/dist/socket.io.min.js';script.onload=resolve;script.onerror=()=>{loading=null;script.remove();reject(Error('Socket.IO'))};document.body.append(script)});
     await loading;
   }
   async function connect(){
     if(!owner||socket||connecting)return;
     const id=$('psBoard').value.trim();if(!id){notice=tr('Skriv skive-ID.','Enter board ID.');sync();return}
     const ticket=++authEpoch;connecting=true;notice='';sync();
     try{
       const user=await db.auth.getUser(),role=await db.rpc('is_owner');
       if(ticket!==authEpoch||!owner)return;
       if(user.error||!user.data?.user||role.error||role.data!==true)throw Error('Owner');
       await loadSocket();if(ticket!==authEpoch||!owner)return;
       visit=new SeerTrackingV2();block('');board='board-'+(++boardIndex);record('connect_attempt');
       const s=window.io('https://autoscoring-socket.dartsorakel.com',{autoConnect:false,forceNew:true});socket=s;connecting=false;
       s.on('connect',()=>{if(socket!==s||!owner)return;connected=true;block('');record('connected');s.emit('join',{board_id:id});sync()});
       s.on('disconnect',()=>{if(socket!==s)return;connected=false;block(tr('Forbindelsen brøt. Bekreft tom skive ved ny tilkobling.','Connection lost. Confirm empty board on reconnect.'));record('disconnected');sync()});
       s.on('connect_error',()=>{if(socket===s){connected=false;notice=tr('Kunne ikke koble til SEER.','Could not connect to SEER.');record('connect_error');sync()}});
       s.on('score',raw=>{
         if(socket!==s||!owner||!connected)return;
         const score=exportScore(raw);sync();
         if(score){
           if(score.calibrationError){block(tr('Kalibreringsfeil – kontroller SEER.','Calibration error – check SEER.'));}
           else if(phase==='capture'||phase==='removal'||(phase==='guard'&&(visit.awaitEmpty||context()))){
             // Closed tracker may still collect empty evidence. Never accept throws during AI turns.
             if(phase==='guard'&&!context()&&visit.ready())visit.confirm();
             visit.receive(score,{at:Date.now()});
             if(phase==='guard'&&!context()&&visit.closed){visit.remove();visit.closed=false;}
           }
         }
         record('score',{score,proposal:proposal(),phase});sync();
       });
       for(const name of ['ping','calibration-successfully','calibration-failed','board-calibration-error'])s.on(name,()=>{if(socket!==s)return;record(name);if(name==='calibration-failed'||name==='board-calibration-error'){block(tr('Kalibreringsfeil – kontroller SEER.','Calibration error – check SEER.'));sync()}});
       timer=setInterval(sync,250);s.connect();sync();
     }catch{if(ticket===authEpoch){stop('connect_error');notice=tr('Kunne ikke verifisere Owner eller koble til.','Could not verify Owner or connect.');sync()}}
   }
   $('psConnect').addEventListener('click',connect);
   $('psDisconnect').addEventListener('click',()=>{authEpoch++;stop()});
   $('psRemoved').addEventListener('click',()=>{
     if(!owner||!connected||phase==='guard')return;
     if(phase==='capture'&&proposal().some(Boolean)&&!window.confirm(tr('Forkaste ubekreftet SEER-runde?','Discard unconfirmed SEER visit?')))return;
     visit.remove();phase='guard';bound=null;overrides=[null,null,null];$('psCount').value='3';notice='';record('darts_removed');sync();
   });
   $('psManual').addEventListener('click',()=>{
     if(!owner||!connected||phase!=='guard'||!context()||!visit.canManualRearm())return;
     if(!window.confirm(tr('Bekreft at skiven er helt tom.','Confirm the board is completely empty.')))return;
     if(visit.manualRearm()){record('manual_rearm');sync()}
   });
   for(let i=0;i<3;i++)$('psDart'+i).addEventListener('change',()=>{if(phase==='capture'){overrides[i]=$('psDart'+i).value;sync()}});
   $('psCount').addEventListener('change',sync);
   $('psConfirm').addEventListener('click',()=>{
     const c=context();if(!owner||!connected||committing||phase!=='capture'||!c||c.state!==bound)return;
     const auto=proposal(),hits=auto.map((h,i)=>overrides[i]===null?h:overrides[i]).slice(0,Number($('psCount').value));
     if(!hits.every(Boolean))return;
     try{
       const result=plan(engine,c.state,hits);
       committing=true;
       if(!commit(c.state,hits))return;
       for(let i=0;i<hits.length;i++)if(hits[i]!==auto[i])record('correction',{stage:c.stage,player:c.player,correction:{dart:i+1,hit:hits[i],throwId:visit.lastId}});
       record('visit_confirmed',{stage:c.stage,player:c.player,confirmation:{hits,total:hits.reduce((n,h)=>n+SeerVisit.points.get(h),0),credited:result.score,proposal:auto}});
       block('');
     }catch(e){notice=e.message}
     finally{committing=false;sync()}
   });
   $('psSave').addEventListener('click',()=>{
     if(!owner||!records.length)return;
     const blob=new Blob([JSON.stringify({format:'dartarena-seer-pentathlon-v1',algorithm:'tracking-v2.2-experimental',events:records},null,2)],{type:'application/json'});
     const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dartarena-seer-pentathlon-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   });
   // Avoid global scoring shortcuts while typing or interacting with SEER controls.
   element.addEventListener('keydown',e=>e.stopPropagation());
   db.auth.onAuthStateChange(event=>{if(['SIGNED_OUT','USER_UPDATED','SIGNED_IN'].includes(event)){authEpoch++;owner=false;stop('access_revoked');records=[];aliases.clear();$('psBoard').value='';element.hidden=true}});
   window.addEventListener('pagehide',()=>{authEpoch++;stop('page_left')});
   element.hidden=false;sync();return {sync};
 }
 return Object.freeze({dart,plan,mount});
});
