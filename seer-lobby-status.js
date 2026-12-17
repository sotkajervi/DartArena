// Read-only SEER monitor for entitled players. No score listener, scoring controller or device commands.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 else api.boot(root);
})(typeof window==='object'?window:null,function(){
 'use strict';
 function object(input){
   if(typeof input==='string'){try{input=JSON.parse(input)}catch{return null}}
   return input&&typeof input==='object'&&!Array.isArray(input)?input:null;
 }
 function summarize(row){if(!row?.samples?.length)return null;const avg=k=>{const a=row.samples.map(s=>s[k]).filter(Number.isFinite);return a.length?a.reduce((x,y)=>x+y,0)/a.length:null};const totals=row.samples.map(s=>s.total).filter(Number.isFinite);return {...row,upload:avg('upload'),analysis:avg('analysis'),total:avg('total'),browser:avg('browser'),max:totals.length?Math.max(...totals):null}}
 const time=v=>Number.isFinite(v)&&v>0?v:null;
 const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
 const short=v=>typeof v==='string'&&v.trim()&&v.length<=120?v.trim():null;
 function boardInfo(Core,input){
   const raw=object(input),health=Core.readBoardStatus(raw);if(!health)return null;
   return {...health,lastPingAt:time(raw.last_ping_at),lastThrowAt:time(raw.last_throw_at),
     gameActive:typeof raw.game_active==='boolean'?raw.game_active:null,
     appCount:Number.isInteger(raw.app_count)&&raw.app_count>=0?raw.app_count:null,
     problems:Array.isArray(raw.problems)?raw.problems.map(short).filter(Boolean).slice(0,12):null,
     calibrationMessage:short(raw.calibration_failure_message),
     firmware:short(raw.rpi_code_version)??short(raw.firmware_version)};
 }
 function pingInfo(input){
   const p=object(input);if(!p)return null;
   // Display only explicit operational fields, never identifiers, SSIDs, IPs or raw payloads.
   const wifi=object(p.wifi)||p;
   const dbm=number(wifi.signal_dbm)??number(wifi.rssi_dbm)??number(wifi.wifi_signal_dbm)??number(wifi.rssi);
   const signal=dbm!==null&&dbm>=-150&&dbm<0?dbm+' dBm':
     number(wifi.signal_percent)!==null&&wifi.signal_percent>=0&&wifi.signal_percent<=100?wifi.signal_percent+' %':
     short(wifi.signal_strength)??number(wifi.signal_strength)??short(wifi.wifi_signal)??number(wifi.wifi_signal)??short(wifi.signal)??number(wifi.signal)??null;
   const value=v=>short(v)??number(v);
   const level=value(p.signal_level)??value(wifi.signal_level)??signal;
   const description=short(p.signal_level_description)??short(wifi.signal_level_description);
   return {connectionType:short(p.connection_type),firmware:short(p.rpi_code_version)??short(p.firmware_version),signal:level!=null&&description&&String(level)!==description?String(level)+' · '+description:level??description??null,
     download:value(p.download_speed)??value(wifi.download_speed),upload:value(p.upload_speed)??value(wifi.upload_speed),
     throughput:number(wifi.throughput_mbps)??number(wifi.bitrate_mbps)??null,
     lastCalibrationAt:time(p.last_calibration_time)&&p.last_calibration_time<1e11?p.last_calibration_time*1000:null};
 }
 function view({connected,connecting,health,fault,lastPingAt,sleeping=false,now=Date.now()}){
   if(sleeping)return 'sleeping';
   if(fault||health?.fault)return 'error';
   if(connecting)return 'connecting';
   if(!connected)return 'offline';
   if(!health)return 'waiting';
   if(lastPingAt&&now-lastPingAt>35000)return 'stale';
   if(health.status==='very_slow_event')return 'very_slow';
   if(health.status==='slow_event')return 'slow';
   if(health.ready&&health.connected===true&&lastPingAt)return 'ready';
   return 'waiting';
 }
 // Keep reported response latency separate from confirmed connectivity.
 function presentation(input){
   const state=view(input),slow=state==='slow'||state==='very_slow';
   if(slow&&input.health?.connected===false)return {connection:'offline',response:'unknown'};
   const connection=state==='error'&&(input.fault==='board_offline'||input.health?.fault==='board_offline')?'offline':slow?(input.health?.connected===true?'ready':'waiting'):state;
   return {connection,response:slow?state:state==='ready'?'normal':'unknown'};
 }
 // Only one timeout; pointer movement updates the deadline without creating
 // a timer per event. No socket heartbeat or DOM mutation counts as activity.
 function idleController({now=Date.now,setTimer,clearTimer,onSleep,onWake,delay=300000}){
   let active=false,sleeping=false,last=0,timer=null;
   const cancel=()=>{if(timer!==null){clearTimer(timer);timer=null}};
   function arm(){
     cancel();if(!active||sleeping)return;
     timer=setTimer(check,Math.max(0,delay-(now()-last)));
   }
   function check(){
     timer=null;if(!active||sleeping)return;
     if(now()-last<delay){arm();return}
     sleeping=true;onSleep();
   }
   function enable(){if(active)return;active=true;sleeping=false;last=now();arm()}
   function disable(){active=false;sleeping=false;cancel()}
   function activity(){
     if(!active)return;
     last=now();
     if(sleeping){sleeping=false;arm();onWake()}
   }
   return Object.freeze({enable,disable,activity,sleeping:()=>sleeping});
 }
 function boot(root){
   const doc=root.document,db=root.DartArenaSupabaseClient;
   const box=doc.getElementById('seerLobbyInfo'),lobby=doc.getElementById('lobbyView');
   const match=doc.getElementById('activeMatchCard'),waiting=doc.getElementById('activeWaitingRoomCard');
   if(!box||!lobby||!db)return;
   const $=id=>doc.getElementById(id),tr=(no,en)=>root.DartArenaI18n?.getLanguage?.()==='en'?en:no;
   const labels={sleeping:['Hvilemodus · Venter på aktivitet','Sleep mode · Waiting for activity'],ready:['Tilkoblet','Connected'],connecting:['Kobler til …','Connecting …'],waiting:['Venter på enhetsstatus','Waiting for board status'],offline:['Frakoblet','Disconnected'],stale:['Ingen fersk respons','No recent response'],error:['Enhets-/tilkoblingsfeil','Device / connection error']};
   const responseLabels={normal:['Normal respons','Normal response'],slow:['Treg respons','Slow response'],very_slow:['Svært treg respons','Very slow response'],unknown:['','']};
   let account=null,lobbyReady=false,epoch=0,socket=null,connecting=false,connected=false,health=null,ping=null,fault='',lastPingAt=null,pingSeen=false,timer=null,loading=false,test=null,testTimer=null;
   const idle=idleController({setTimer:(fn,ms)=>root.setTimeout(fn,ms),clearTimer:id=>root.clearTimeout(id),onSleep:()=>stop(),onWake:()=>{if(allowed())void refresh()}});
   const scripts=new Map();
   function load(src,ready){
     if(ready())return Promise.resolve();
     if(!scripts.has(src))scripts.set(src,new Promise((resolve,reject)=>{
       const el=doc.createElement('script');el.src=src;el.onload=()=>ready()?resolve():reject(Error('Unavailable'));el.onerror=()=>{el.remove();reject(Error('Unavailable'))};doc.body.append(el);
     }).catch(e=>{scripts.delete(src);throw e}));
     return scripts.get(src);
   }
   const visible=el=>!!el&&!el.hidden&&!el.classList.contains('hidden');
   const allowed=()=>lobbyReady&&visible(lobby)&&!visible(match)&&!visible(waiting)&&!doc.hidden;
   const date=v=>v?new Date(v).toLocaleString(root.DartArenaI18n?.getLanguage?.()==='en'?'en-GB':'nb-NO'):'–';
   const show=(id,value)=>{const el=$(id),text=String(value??'–');if(el&&el.textContent!==text)el.textContent=text};
   const ms=v=>Number.isFinite(v)?(v>=1000?(v/1000).toLocaleString(tr('nb-NO','en-GB'),{maximumFractionDigits:2})+' s':v.toLocaleString(tr('nb-NO','en-GB'),{maximumFractionDigits:1})+' ms'):'–';
   function testMessage(){
     if(!test)return '';
     const relay=test.relay?tr('Relay OK','Relay OK'):tr('Relay: venter','Relay: waiting');
     const board=test.board?tr('SEER på nett','SEER online'):tr('Enhet: ikke bekreftet','Device: unconfirmed');
     const heartbeat=test.heartbeat?tr('Fersk heartbeat OK','Fresh heartbeat OK'):tr('Heartbeat: venter','Heartbeat: waiting');
     return [relay,board,heartbeat,test.done?(test.relay&&test.board&&test.heartbeat?tr('Test bestått. API-tid krever et ekte kast.','Test passed. API timing requires a real throw.'):tr('Test avsluttet – ikke alle ledd bekreftet.','Test ended – some checks unconfirmed.')):tr('Tester tilkobling …','Testing connection …')].join(' · ');
   }
   function endTest(){if(testTimer!==null){root.clearTimeout(testTimer);testTimer=null}if(test)test.done=true;}
   function render(){
     const {connection,response}=presentation({connected,connecting,health,fault,lastPingAt,sleeping:idle.sleeping()});
     box.dataset.state=connection;
     box.dataset.response=response;
     show('seerLobbyState',tr(...labels[connection]));
     const responseText=tr(...responseLabels[response]);
     show('seerLobbyResponseSummary',responseText);
     for(const el of box.querySelectorAll('[data-seer-no]')){const text=tr(el.dataset.seerNo,el.dataset.seerEn);if(el.textContent!==text)el.textContent=text}
     show('seerLobbyResponse',responseText||'–');
     show('seerLobbyBoard',health?.connected===true?tr('På nett','Online'):health?.connected===false?tr('Frakoblet','Offline'):'–');
     show('seerLobbyCalibration',health?.fault==='calibration_error'||fault==='calibration_error'?tr('Feil','Error'):health?.lastCalibrationAt?tr('Sist godkjent','Last successful'):'–');
     show('seerLobbyCalTime',date(health?.lastCalibrationAt??ping?.lastCalibrationAt));show('seerLobbyPing',date(lastPingAt));show('seerLobbyThrow',date(health?.lastThrowAt));
     show('seerLobbyFirmware',ping?.firmware??health?.firmware);show('seerLobbySignal',ping?.signal);
     show('seerLobbySpeed',ping?.download!=null||ping?.upload!=null?[ping.download!=null?'↓ '+ping.download:null,ping.upload!=null?'↑ '+ping.upload:null].filter(Boolean).join(' · '):ping?.throughput==null?null:ping.throughput+' Mbit/s');
     show('seerLobbyActivity',health?.gameActive==null?null:health.gameActive?tr('Nylig kastaktivitet','Recent throw activity'):tr('Inaktiv','Idle'));
     show('seerLobbyApps',health?.appCount);
     show('seerLobbyProblems',health?.problems?.length?health.problems.join(' · '):health?.problems?.length===0?tr('Ingen rapportert','None reported'):'–');
     show('seerLobbyDetail',idle.sleeping()?tr('SEER er frakoblet for å spare ressurser. Beveg musen, trykk på siden eller koble til på nytt.','SEER disconnected to save resources. Move the mouse, interact with the page or reconnect.'):health?.calibrationMessage|| (fault?tr('Kontroller SEER og nettverket.','Check SEER and the network.'):''));
     let metrics=null;try{if(account?.userId)metrics=summarize(root.DartArenaSeerCore?.readLobbyMetrics?.(account.userId,root.localStorage))}catch{}
     show('seerLobbyMeasured',ms(metrics?.total));
     show('seerLobbyMetricSource',metrics?tr('Siste økt · ','Latest session · ')+metrics.samples.length+tr(' siste målinger · ',' recent samples · ')+date(metrics.at):tr('Ingen lokale målinger ennå. Spill en SEER-kamp.','No local measurements yet. Play a SEER match.'));
     for(const [id,key] of [['seerLobbyUpload','upload'],['seerLobbyAnalysis','analysis'],['seerLobbyBrowser','browser'],['seerLobbyMax','max']])show(id,ms(metrics?.[key]));
     show('seerLobbySlowCount',metrics?.slow);show('seerLobbyDisconnects',metrics?.disconnects);
     show('seerLobbyConnectionType',ping?.connectionType);
     show('seerLobbyPingAge',lastPingAt?Math.max(0,Math.floor((Date.now()-lastPingAt)/1000))+' s':'–');
     show('seerLobbyExplanation',['slow','very_slow'].includes(response)?tr('SEER rapporterer forsinkelse. God signalstyrke alene utelukker ikke treg opplasting.','SEER reports latency. Good signal alone does not rule out slow upload.'):tr('Målinger fra siste spilløkt, ikke en live hastighetstest.','Measurements from the latest session, not a live speed test.'));
     const graph=$('seerLobbyGraph');if(graph&&typeof graph.replaceChildren==='function'){const a=metrics?.samples.map(s=>s.total).filter(Number.isFinite)||[],max=Math.max(1,...a);const key=a.join(',');if(graph.dataset.values!==key){graph.dataset.values=key;graph.replaceChildren(...a.map(v=>{const b=doc.createElement('i');b.style.height=Math.max(3,v/max*100)+'%';b.title=ms(v);return b}));}}
     show('seerLobbyTestResult',testMessage());
     if($('seerLobbyTest'))$('seerLobbyTest').disabled=!!test&&!test.done;
     $('seerLobbyReconnect').disabled=connecting;
   }
   function stop(){
     endTest();epoch++;connecting=false;loading=false;connected=false;
     if(socket){const s=socket;socket=null;s.removeAllListeners();s.disconnect()}
     if(timer!==null){root.clearInterval(timer);timer=null}
     health=null;ping=null;lastPingAt=null;pingSeen=false;fault='';render();
   }
   function hide(){endTest();test=null;idle.disable();box.hidden=true;if(socket||connecting||loading||timer!==null||health||ping||fault)stop()}
   async function start(){
     if(!allowed()||idle.sleeping()||!account?.board||socket||connecting)return;
     const ticket=++epoch;connecting=true;fault='';render();
     try{
       await load('./seer-core.js?v=20261217-emptyrevision1',()=>!!root.DartArenaSeerCore);
       await load('https://cdn.jsdelivr.net/npm/socket.io-client@4.8.1/dist/socket.io.min.js',()=>typeof root.io==='function');
       if(ticket!==epoch||!allowed()||idle.sleeping())return;
       const Core=root.DartArenaSeerCore,s=Core.createSocket();socket=s;
       const current=()=>socket===s&&ticket===epoch&&allowed()&&!idle.sleeping();
       s.on('connect',()=>{if(!current())return;connecting=false;connected=true;health=null;ping=null;lastPingAt=null;pingSeen=false;fault='';if(test&&!test.done){test.relay=true;test.board=false;test.heartbeat=false}Core.join(s,account.board);render()});
       s.on('board_status',input=>{if(!current())return;const h=boardInfo(Core,input);if(!h)return;health=h;fault=h.fault;if(test&&!test.done){test.board=h.connected===true;if(test.board&&test.heartbeat&&test.relay)endTest()}if(h.lastPingAt)lastPingAt=Math.max(lastPingAt||0,h.lastPingAt);render()});
       s.on('ping',input=>{if(!current())return;const p=pingInfo(input);if(p){ping={...p,firmware:p.firmware??ping?.firmware,lastCalibrationAt:p.lastCalibrationAt??ping?.lastCalibrationAt};}if(pingSeen){lastPingAt=Date.now();if(test&&!test.done){test.heartbeat=true;if(test.board&&test.relay)endTest()}}pingSeen=true;render()});
       for(const event of ['calibration-failed','board-calibration-error'])s.on(event,()=>{if(current()){fault='calibration_error';render()}});
       s.on('calibration-successfully',()=>{if(current()&&fault==='calibration_error'){fault='';render()}});
       s.on('join_refused',()=>{if(current()){stop();fault='join_refused';render()}});
       s.on('disconnect',()=>{if(current()){if(test&&!test.done){test.relay=false;test.board=false;test.heartbeat=false}connected=false;connecting=true;health=null;ping=null;lastPingAt=null;pingSeen=false;render()}});
       s.on('connect_error',()=>{if(current()){stop();fault='connect_error';render()}});
       timer=root.setInterval(()=>{if(!allowed())hide();else render()},5000);
       s.connect();
     }catch{if(ticket===epoch){stop();fault='connect_error';render()}}
   }
   async function refresh(){
     if(!allowed()){hide();return}
     if(account?.board){box.hidden=false;idle.enable();if(!idle.sleeping())void start();return}
     if(loading)return;
     const ticket=++epoch;loading=true;
     try{
       await load('./seer-account.js?v=20261212-publicbeta1',()=>!!root.DartArenaSeerAccount);
       const a=await root.DartArenaSeerAccount.loadPlayer();
       if(ticket!==epoch||!allowed())return;
       account=a;
       if(!a?.board){hide();return}
       box.hidden=false;idle.enable();void start();
     }catch{if(ticket===epoch)hide()}finally{if(ticket===epoch)loading=false}
   }
   function revoke(){account=null;hide()}
   $('seerLobbyReconnect').onclick=()=>{if(idle.sleeping()){idle.activity();return}idle.activity();stop();void refresh()};
   if($('seerLobbyTest'))$('seerLobbyTest').onclick=()=>{if(!allowed()||!account?.board||test&&!test.done)return;stop();test={relay:false,board:false,heartbeat:false,done:false};idle.activity();testTimer=root.setTimeout(()=>{endTest();render()},25000);render();void refresh()};
   const activity=event=>{if(event.isTrusted!==false&&allowed()&&account?.board)idle.activity()};
   for(const event of ['pointermove','pointerdown','keydown','touchstart','wheel'])doc.addEventListener(event,activity,{passive:true,capture:true});
   root.addEventListener('dartarena:lobby-ready',()=>{lobbyReady=true;void refresh()});
   root.addEventListener('dartarena:lobby-left',()=>{lobbyReady=false;revoke()});
   root.addEventListener('dartarena:lobby-entered',()=>{lobbyReady=false;revoke()});
   root.addEventListener('pagehide',hide);
   root.addEventListener('pageshow',()=>{if(lobbyReady)void refresh()});
   doc.addEventListener('visibilitychange',()=>{void refresh()});
   const observer=new MutationObserver(()=>{if(!allowed())hide();else if(box.hidden)void refresh()});
   for(const el of [lobby,match,waiting].filter(Boolean))observer.observe(el,{attributes:true,attributeFilter:['class','hidden']});
   db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'||event==='SIGNED_IN'&&account&&session?.user?.id!==account.userId){revoke();if(event!=='SIGNED_OUT')root.setTimeout(refresh,0)}});
 }
 return Object.freeze({boardInfo,pingInfo,view,presentation,idleController,summarize,boot});
});
