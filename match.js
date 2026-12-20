const SUPABASE_URL='https://jqpxlbhwvskhjbqrbidk.supabase.co',SUPABASE_KEY='sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK',db=window.DartArenaSupabaseClient||(window.DartArenaSupabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY)),$=id=>document.getElementById(id);
// Share one authenticated client and one Realtime socket across match-room modules.
window.DartArenaMatchDb=db;
let matchId=((/\/tournament-match-room(?:\.html)?$/.test(location.pathname)&&new URLSearchParams(location.search).get('samePageDev')==='1')||(/\/room(?:\.html)?$/.test(location.pathname)&&new URLSearchParams(location.search).get('challengeSeamlessDev')==='1'))?null:new URLSearchParams(location.search).get('id');
// A failed same-page handoff resumes directly on the already selected SFU.
const recoveringHandoff=new URLSearchParams(location.search).get('mediaRecovery')==='sfu';
let matchBootStarted=false;
let profile,m,other,names={},channel,stream=null,pc=null,remoteStream=null;
let zoomCamSession=null,pictureSession=null,digitalSession=null,remoteDigitalView=null;
let localReady=false,remoteReady=false,leaving=false,generation=1,lastSignal='START',candidatePath='?';
let readyTimer=null,answerWatchTimer=null,handshakeTimer=null,disconnectTimer=null,statsTimer=null,trackMuteTimer=null;
let pendingCandidates=[],recoveryState='idle',recoveryStartedAt=0,lastRecoveryRequestAt=0,lastVideoBytes=-1,lastVideoFrames=-1,rtpStalls=0;
const ICE={iceServers:[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302','stun:stun2.l.google.com:19302']}],iceCandidatePoolSize:10,bundlePolicy:'max-bundle'};
const isOfferer=()=>profile?.id===m?.player1_id;
function debug(extra=''){const e=$('webrtcDebug');if(!e)return;e.textContent=`VIDEO DEBUG • RT:${channel?'ON':'OFF'} | Local:${localReady?'YES':'NO'} | Remote:${remoteReady?'YES':'NO'} | Role:${isOfferer()?'OFFER':'ANSWER'} | Peer:${pc?.connectionState||'none'} | ICE:${pc?.iceConnectionState||'none'} | Path:${candidatePath} | Signal:${pc?.signalingState||'none'} | Gen:${generation} | Recovery:${recoveryState} | Last:${lastSignal}${extra?' | '+extra:''}`}
function showRemote(text){const p=$('remotePlaceholder');if(p){p.textContent=text;p.classList.remove('hidden')}}function hideRemote(){$('remotePlaceholder')?.classList.add('hidden')}
async function bootMatchWithId(liveMatchId){
 if(matchBootStarted)return;
 if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(liveMatchId||''))throw Error('Invalid live match ID');
 matchBootStarted=true;
 matchId=liveMatchId;
 try{
 const{data:{session}}=await db.auth.getSession();if(!session||!matchId)return location.replace('./');({data:profile}=await db.from('profiles').select('*').eq('id',session.user.id).single());const{data,error}=await db.from('matches').select('*').eq('id',matchId).single();m=data;if(error||!m||![m.player1_id,m.player2_id].includes(profile.id))return location.replace('./');other=profile.id===m.player1_id?m.player2_id:m.player1_id;const{data:p}=await db.from('profiles').select('id,username').in('id',[m.player1_id,m.player2_id]);names=window.DartArenaProfileLink?.resolve?await window.DartArenaProfileLink.resolve(db,p||[],{fresh:true}):Object.fromEntries((p||[]).map(x=>[x.id,x.username]));for(const [id,user] of [['matchName1',m.player1_id],['matchName2',m.player2_id],['localVideoName',profile.id],['remoteVideoName',other]]){const node=$(id);node.dataset.userId=user;node.setAttribute('data-no-i18n','')}$('matchTitle').setAttribute('data-no-i18n','');$('matchName1').textContent=names[m.player1_id]||'Spiller 1';$('matchName2').textContent=names[m.player2_id]||'Spiller 2';$('localVideoName').textContent=names[profile.id]||'Spiller';$('remoteVideoName').textContent=names[other]||'Spiller';$('matchTitle').textContent=`${names[m.player1_id]||'Spiller 1'} vs ${names[m.player2_id]||'Spiller 2'}`;$('matchFormat').textContent=`${m.game} • BEST OF ${m.legs}`;render();setupChannel();
 }catch(error){matchBootStarted=false;throw error;}
}
// Explicit read-only interface for migrating dependent scripts away from shared globals.
window.DartArenaMatchEngineState=Object.freeze({
  match:()=>m,
  applyScoreState:applyScoreState,
  matchId:()=>matchId,
  profile:()=>profile,
  opponentId:()=>other,
  client:()=>db,
  channel:()=>channel,
  stream:()=>stream,
  cameraDiagnosticSource:()=>({zoom:zoomCamSession,picture:pictureSession,digital:!!digitalSession,stream}),
  peer:()=>pc,
  ready:()=>({local:localReady,remote:remoteReady}),
  isLeaving:()=>leaving
});
window.DartArenaBootLiveMatch=bootMatchWithId;
if(matchId)bootMatchWithId(matchId).catch(error=>console.error('Live match boot failed',error));
function syncZoomCamTurn(previous,next){
  if(!zoomCamSession||!profile||!next)return;
  const mine=next.status==='playing'&&next.turn_player_id===profile.id;
  if(!mine){zoomCamSession.pauseTracking?.();return}
  const newTurn=!previous||previous.turn_player_id!==profile.id||previous.status!=='playing';
  const newLeg=previous&&(previous.current_leg!==next.current_leg||previous.current_set!==next.current_set||previous.game_config?.chicago_stage!==next.game_config?.chicago_stage);
  if(newTurn||newLeg)zoomCamSession.resetToT20?.();
}
// Scoring-only state reconciliation. Keep the newest server row; never
// let a delayed Realtime event overwrite a score returned by the server.
function scoreRevision(row){
  const stamp=String(row?.updated_at||'');
  const ms=Date.parse(stamp);
  const micros=Number((stamp.match(/\.(\d+)/)?.[1]||'').padEnd(6,'0').slice(0,6))%1000;
  return Number.isFinite(ms)?ms*1000+micros:-1;
}
// A checked write can prove that a previously displayed revision is stale.
// Only a direct post-rejection read may replace that exact snapshot.
let supersededX01Revision=null;
function applyScoreState(next,rejectedSnapshot=null){
  if(!m||!next||next.id!==m.id)return false;
  const previous=m;
  const revision=scoreRevision(next),current=scoreRevision(previous);
  if(revision===supersededX01Revision)return false;
  if(revision<current){
    if(previous!==rejectedSnapshot||previous.status!=='playing'||revision<0||
       (previous.game_variant||'x01')!=='x01'||(next.game_variant||'x01')!=='x01')return false;
    // A delayed broadcast of the rejected version must not undo this recovery.
    supersededX01Revision=current;
  }else if(revision===current&&previous.status!=='playing'&&next.status==='playing')return false;
  if(supersededX01Revision!==null&&revision>supersededX01Revision)supersededX01Revision=null;
  if(revision===current&&JSON.stringify(previous)===JSON.stringify(next))return false;
  m=next;
  syncZoomCamTurn(previous,m);
  render();
  if(m.status==='cancelled')window.DartArenaCancelledMatchModal?.show?.();
  return true;
}
let lastScoreFocusKey=null;
function focusScore(){const i=$('matchScoreInput');if(!i||i.disabled)return;requestAnimationFrame(()=>{if(!m||m.status!=='playing'||m.turn_player_id!==profile?.id||i.disabled)return;if(document.activeElement===i&&i.value.trim()!=='')return;i.focus({preventScroll:true});if(i.value.trim()==='')i.select()})}
function render(){if(!m||m.game_variant==='pentathlon')return;window.DartArenaX01BeforeScoreRender?.(m);$('matchScore1').textContent=m.player1_score;$('matchScore2').textContent=m.player2_score;$('matchLegs1').textContent=`${m.player1_legs} legs`;$('matchLegs2').textContent=`${m.player2_legs} legs`;const mine=m.turn_player_id===profile.id&&m.status==='playing';$('matchP1').classList.toggle('active',m.turn_player_id===m.player1_id&&m.status==='playing');$('matchP2').classList.toggle('active',m.turn_player_id===m.player2_id&&m.status==='playing');$('videoGrid')?.classList.toggle('opponent-throwing',m.status==='playing'&&!mine);$('turnText').textContent=m.status==='cancelled'?'Kampen er avbrutt.':m.status==='finished'?`${names[m.winner_id]||'Vinner'} vant kampen.`:mine?'Din tur':`${names[m.turn_player_id]||'Motstanderen'} kaster`;$('matchStatus').textContent=m.status==='playing'?'Pågår':m.status==='finished'?'Ferdig':'Avbrutt';$('matchScoreBtn').disabled=!mine;$('matchScoreInput').disabled=!mine;$('cancelMatchBtn').classList.toggle('hidden',m.status!=='playing');if(mine){const focusKey=[m.current_leg,m.current_set,m.player1_legs,m.player2_legs,m.turn_player_id].join(':');if(focusKey!==lastScoreFocusKey){lastScoreFocusKey=focusKey;focusScore()}}else lastScoreFocusKey=null;window.dispatchEvent(new CustomEvent('dartarena:score-state'))}
async function score(){ // Fail closed until the secure scoring controller is ready.
  const message=$('matchMessage');
  if(message)message.textContent='Scoringen klargjøres. Prøv igjen om et øyeblikk.';
}
$('matchScoreBtn').onclick=()=>score($('matchScoreInput').value);$('matchScoreInput').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();score(e.target.value)}};
// Display-only snapshots; never used as scoring input. Announce digital state before negotiating media.
function acceptDigitalView(payload){
  const d=window.DartArenaSeerDigital;
  if(leaving||!d?.supportedMedia?.(m)||payload?.from!==other||payload?.matchId!==m.id)return;
  if(!d.normalizeSnapshot(payload.view))return;
  try{remoteDigitalView??=d.remoteView($('remoteVideo'));remoteDigitalView.accept(payload.view)}catch(e){remoteDigitalView?.stop();remoteDigitalView=null;console.debug('Digital board display fallback',e)}
}
function sendDigitalView(view=digitalSession?.snapshot()){
  if(view&&!leaving)void send('seer-digital-view',{matchId:m.id,view});
}
function setupChannel(){channel=db.channel('match-'+m.id,{config:{broadcast:{ack:true}}}).on('postgres_changes',{event:'UPDATE',schema:'public',table:'matches',filter:`id=eq.${m.id}`},async p=>{if(applyScoreState(p.new)&&m.status!=='playing')await setPlayersUnavailable()}).on('broadcast',{event:'match-cancelled'},({payload})=>{if(payload?.matchId!==m?.id||payload?.from!==other)return;const previous=m;m={...m,status:'cancelled'};syncZoomCamTurn(previous,m);render();window.DartArenaCancelledMatchModal?.show?.()}).on('broadcast',{event:'seer-digital-view'},({payload})=>acceptDigitalView(payload)).on('broadcast',{event:'ready'},async({payload})=>{if(payload.from!==other)return;if(payload.digitalView)acceptDigitalView({...payload,matchId:m.id,view:payload.digitalView});remoteReady=true;lastSignal=`READY g${payload.generation||1}`;debug();if(isOfferer()&&recoveryState==='idle')await ensureOffer();else if(!isOfferer()&&!pc)armAnswerWatch()}).on('broadcast',{event:'signal'},async({payload})=>{if(payload.from!==other)return;if(payload.digitalView)acceptDigitalView({...payload,matchId:m.id,view:payload.digitalView});remoteReady=true;await handleSignal(payload)}).on('broadcast',{event:'reset-request'},async({payload})=>{if(payload.from!==other||!isOfferer()||leaving)return;lastSignal=`RESET request ${payload.reason||''}`;debug();if(recoveryState!=='idle')return;await startOffererRecovery(payload.reason||'remote')}).subscribe(async s=>{lastSignal=`RT ${s}`;debug();if(s==='SUBSCRIBED'){await startCamera();startHeartbeat()}})}
function startHeartbeat(){clearInterval(readyTimer);readyTimer=setInterval(()=>{if(!leaving&&localReady){send('ready',{generation});sendDigitalView()}if(!isOfferer()&&localReady&&remoteReady&&!pc&&recoveryState==='idle')armAnswerWatch()},5000)}
function armAnswerWatch(){if(recoveringHandoff)return;if(((/\/tournament-match-room(?:\.html)?$/.test(location.pathname)&&new URLSearchParams(location.search).get('samePageDev')==='1')||(/\/room(?:\.html)?$/.test(location.pathname)&&new URLSearchParams(location.search).get('challengeSeamlessDev')==='1')))return;if(isOfferer()||leaving||!localReady||!remoteReady||pc||answerWatchTimer||recoveryState!=='idle')return;answerWatchTimer=setTimeout(async()=>{answerWatchTimer=null;if(!pc&&recoveryState==='idle')await requestReset('answer-no-peer')},5000)}
function zoomCamNotice(message,failed=false){
  let note=$('zoomCamMatchStatus');
  if(!note){
    const cameraButton=$('cameraBtn');
    if(!cameraButton)return;
    note=document.createElement('p');
    note.id='zoomCamMatchStatus';
    note.setAttribute('role','status');
    note.style.cssText='font-size:12px;line-height:1.4;margin:8px 0 0;';
    cameraButton.insertAdjacentElement('afterend',note);
  }
  note.textContent=message;
  note.style.color=failed?'#ffb8b8':'#90dae2';
}
async function startCamera(){
  if(stream?.active)return;
  const digital=window.DartArenaSeerDigital;
  let digitalWanted=false;
  try{digitalWanted=!!(await digital?.resolve(m,profile?.id,db))}catch(e){
    $('localPlaceholder').classList.remove('hidden');$('localPlaceholder').textContent='Digital SEER-skive kunne ikke startes. Kontroller profilinnstillingen.';return;
  }
  if(digitalWanted){
    let raw=null,audio=[],ownership=null;
    try{
      const A=window.DartArenaSeerAccount;const a=await (A?.loadPlayer||A?.load)?.();if(a?.userId!==profile.id||!a.board)throw Error('SEER access required');
      if(leaving)return;
      raw=window.DartArenaCaptureHandoff?.claim()||null;
      ownership=raw?window.DartArenaTransferredMediaOwnership||null:null;
      if(raw)window.DartArenaTransferredMediaOwnership=null;
      audio=(raw?.getAudioTracks()||[]).filter(t=>t.readyState==='live');
      if(!audio.length){const mic=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});audio=mic.getAudioTracks()}
      if(leaving){audio.forEach(t=>t.stop());raw?.getVideoTracks().forEach(t=>t.stop());return}
      digitalSession=ownership?.digitalSession||digital.create(audio,raw?.getVideoTracks()||[],[ownership?.zoomSession,ownership?.pictureSession]);
      stream=digitalSession.stream;
      const v=$('localVideo');v.srcObject=stream;v.muted=true;await v.play().catch(()=>{});
      digitalSession.mount(v,sendDigitalView);
      $('localPlaceholder').classList.add('hidden');$('cameraBtn').textContent='Stopp kamera';
      localReady=true;lastSignal='SEER DIGITAL ready';debug();
      await send('ready',{generation});if(isOfferer())await ensureOffer();else armAnswerWatch();
    }catch(e){
      digitalSession?.stop();digitalSession=null;audio.forEach(t=>t.stop());raw?.getVideoTracks().forEach(t=>t.stop());
      for(const session of [ownership?.zoomSession,ownership?.pictureSession]){session?.stop?.();session?.sourceTrack?.stop?.()}
      stream=null;localReady=false;$('localPlaceholder').classList.remove('hidden');$('localPlaceholder').textContent='Digital SEER-skive kunne ikke startes. Prøv på nytt.';lastSignal='SEER DIGITAL '+(e?.name||'error');debug();
    }
    return;
  }
  try{
    const Z=window.DartArenaZoomCam,config=Z?.loadConfig(localStorage);
    // This is a player-selected video source, not a privileged admin feature.
    // Match access is already validated when the authenticated player joins.
    const useZoom=!!(Z&&config&&Z.selected(localStorage));
    const constraints={
      video:{...(useZoom?{deviceId:{exact:config.deviceId}}:{}),width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}},
      audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}
    };
    let raw=window.DartArenaCaptureHandoff?.claim()||null;
    const reusedCapture=!!raw;
    if(reusedCapture){
      const ownership=window.DartArenaTransferredMediaOwnership||null;
      window.DartArenaTransferredMediaOwnership=null;
      zoomCamSession=ownership?.zoomSession||null;
      pictureSession=ownership?.pictureSession||null;
      if(zoomCamSession){
        window.DartArenaX01ZoomSession=zoomCamSession;
        if(m?.turn_player_id===profile?.id&&m?.status==='playing')zoomCamSession.resetToT20?.();
        else zoomCamSession.pauseTracking?.();
      }
    }
    try{if(!raw)raw=await navigator.mediaDevices.getUserMedia(constraints)}
    catch(error){
      if(!useZoom||!['NotFoundError','OverconstrainedError'].includes(error?.name))throw error;
      raw=await navigator.mediaDevices.getUserMedia({
        ...constraints,video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}}
      });
    }
    stream=raw;
    // Tournament video may already be Zoom-cam/picture processed. Never process
    // the same transferred MediaStream a second time.
    if(useZoom&&!reusedCapture){
      try{
        zoomCamSession=Z.create(raw,config);
        stream=zoomCamSession.stream;
        window.DartArenaX01ZoomSession=zoomCamSession;
         if(m?.turn_player_id!==profile.id||m?.status!=='playing')zoomCamSession.pauseTracking?.();
        zoomCamNotice('Zoom-cam valgt og startet i kamp.');
      }catch(error){
        console.warn('Zoom-cam kunne ikke starte, bruker vanlig kamera',error);
        zoomCamNotice('Zoom-cam kunne ikke startes. Vanlig kamera brukes. Åpne Cam-test og kontroller kalibrering og kameravalg. '+(error?.message||''),true);
        // Preserve the user's choice: a transient camera error must not silently
        // turn Zoom-cam off for the next match.
      }
    }else if(reusedCapture&&zoomCamSession){
      zoomCamNotice('Zoom-cam overført fra venterommet.');
    }else if(!reusedCapture&&config&&!useZoom){
      zoomCamNotice('Zoom-cam er kalibrert, men ikke valgt. Aktiver den i Cam-test eller venterommet.');
    }
    if(!zoomCamSession&&!reusedCapture){
      try{pictureSession=window.DartArenaCameraPicture?.createStream(raw)||null;
        if(pictureSession)stream=pictureSession.stream;
      }catch(error){console.warn('Bildejustering ikke tilgjengelig, sender originalvideo',error)}
    }
    const v=$('localVideo');v.srcObject=stream;v.muted=true;await v.play().catch(()=>{});
    $('localPlaceholder').classList.add('hidden');
    $('cameraBtn').textContent='Stopp kamera';
    localReady=true;lastSignal=zoomCamSession?'ZOOM-CAM ready':'CAMERA ready';debug();
    await send('ready',{generation});
    if(isOfferer())await ensureOffer();else armAnswerWatch();
  }catch(e){
    localReady=false;
    $('localPlaceholder').classList.remove('hidden');
    $('localPlaceholder').textContent='Kamera kunne ikke startes.';
    lastSignal=`CAMERA ${e?.name||'error'}`;debug();
  }
}
function destroyPeer(placeholder=true){clearTimeout(answerWatchTimer);answerWatchTimer=null;clearTimeout(handshakeTimer);handshakeTimer=null;clearTimeout(disconnectTimer);disconnectTimer=null;clearTimeout(trackMuteTimer);trackMuteTimer=null;clearInterval(statsTimer);statsTimer=null;pendingCandidates=[];lastVideoBytes=-1;lastVideoFrames=-1;rtpStalls=0;candidatePath='?';if(pc){pc.ontrack=pc.onicecandidate=pc.onconnectionstatechange=pc.oniceconnectionstatechange=null;try{pc.close()}catch{}}pc=null;remoteStream=null;const v=$('remoteVideo');if(v){v.onloadedmetadata=null;v.oncanplay=null;v.pause?.();v.srcObject=null}if(placeholder)showRemote('Kobler til video…')}
function attachRemoteTrack(e,p,myGen){if(p!==pc||myGen!==generation)return;if(!remoteStream)remoteStream=new MediaStream();if(!remoteStream.getTracks().some(x=>x.id===e.track.id))remoteStream.addTrack(e.track);const v=$('remoteVideo');v.srcObject=remoteStream;if(e.track.kind==='video'){const play=async()=>{if(p!==pc)return;try{v.muted=true;await v.play();hideRemote()}catch(err){lastSignal=`PLAY blocked ${err?.name||''}`;debug();showRemote('Klikk i siden for å starte video')}};e.track.onmute=()=>{if(p!==pc)return;lastSignal='VIDEO track muted';debug();clearTimeout(trackMuteTimer);trackMuteTimer=setTimeout(()=>{trackMuteTimer=null;if(p!==pc||e.track.muted===false)return;lastSignal='VIDEO mute timeout';debug();if(isOfferer())startOffererRecovery('track-muted');else requestReset('track-muted')},4000)};e.track.onunmute=()=>{clearTimeout(trackMuteTimer);trackMuteTimer=null;lastSignal='VIDEO track unmuted';debug();play()};e.track.onended=()=>{lastSignal='VIDEO track ended';debug();if(p===pc&&p.connectionState!=='connected')requestReset('track-ended')};v.onloadedmetadata=play;v.oncanplay=play;play()}lastSignal=`TRACK ${e.track.kind}`;debug()}
function createPeer(){if(pc||!stream?.active)return pc;clearTimeout(answerWatchTimer);answerWatchTimer=null;const myGen=generation,p=new RTCPeerConnection(ICE);pc=p;remoteStream=new MediaStream();$('remoteVideo').srcObject=remoteStream;stream.getTracks().forEach(t=>p.addTrack(t,stream));p.ontrack=e=>attachRemoteTrack(e,p,myGen);p.onicecandidate=e=>{if(p!==pc||myGen!==generation||!e.candidate)return;send('signal',{candidate:e.candidate.toJSON?e.candidate.toJSON():e.candidate,generation:myGen})};p.oniceconnectionstatechange=()=>{if(p!==pc)return;lastSignal=`ICE ${p.iceConnectionState}`;debug();if(p.iceConnectionState==='connected'||p.iceConnectionState==='completed')markConnected(p,myGen);else if(p.iceConnectionState==='disconnected')armDisconnectGrace(p,'ice-disconnected');else if(p.iceConnectionState==='failed')hardFailure(p,'ice-failed')};p.onconnectionstatechange=()=>{if(p!==pc)return;lastSignal=`PEER ${p.connectionState}`;debug();if(p.connectionState==='connected')markConnected(p,myGen);else if(p.connectionState==='disconnected')armDisconnectGrace(p,'peer-disconnected');else if(p.connectionState==='failed')hardFailure(p,'peer-failed')};return p}
function markConnected(p,myGen){if(p!==pc)return;clearTimeout(handshakeTimer);handshakeTimer=null;clearTimeout(disconnectTimer);disconnectTimer=null;recoveryState='idle';recoveryStartedAt=0;lastSignal='CONNECTED';debug();startStatsWatch(p,myGen)}
function armDisconnectGrace(p,reason){if(p!==pc||disconnectTimer)return;disconnectTimer=setTimeout(()=>{disconnectTimer=null;if(p===pc&&(p.connectionState==='disconnected'||p.iceConnectionState==='disconnected'))hardFailure(p,reason)},8000)}
function hardFailure(p,reason){if(p!==pc)return;clearTimeout(disconnectTimer);disconnectTimer=null;lastSignal=`HARD FAIL ${reason}`;debug();if(isOfferer())startOffererRecovery(reason);else requestReset(reason)}
async function ensureOffer(){if(recoveringHandoff)return;if(((/\/tournament-match-room(?:\.html)?$/.test(location.pathname)&&new URLSearchParams(location.search).get('samePageDev')==='1')||(/\/room(?:\.html)?$/.test(location.pathname)&&new URLSearchParams(location.search).get('challengeSeamlessDev')==='1')))return;if(leaving||!isOfferer()||!localReady||!remoteReady||recoveryState!=='idle')return;if(pc)return;const p=createPeer();if(!p)return;await sendOffer(p)}
async function sendOffer(p){try{recoveryState='handshake';const offer=await p.createOffer();if(p!==pc)return;await p.setLocalDescription(offer);lastSignal=`OFFER sent g${generation}`;debug();await send('signal',{description:p.localDescription.toJSON?p.localDescription.toJSON():p.localDescription,generation});clearTimeout(handshakeTimer);handshakeTimer=setTimeout(()=>{if(p===pc&&p.connectionState!=='connected'){lastSignal='HANDSHAKE timeout';debug();recoveryState='idle';if(isOfferer())startOffererRecovery('handshake-timeout');else requestReset('handshake-timeout')}},15000)}catch(e){lastSignal=`OFFER error ${e?.name||''}`;debug();recoveryState='idle'}}
async function startOffererRecovery(reason){if(recoveringHandoff)return;if(leaving||!isOfferer()||recoveryState!=='idle')return;recoveryState='resetting';recoveryStartedAt=Date.now();generation+=1;lastSignal=`RESET g${generation} ${reason}`;debug();destroyPeer();await send('reset',{generation,reason});setTimeout(async()=>{if(leaving||recoveryState!=='resetting')return;recoveryState='idle';await ensureOffer()},700)}
async function requestReset(reason){if(recoveringHandoff)return;if(leaving||isOfferer())return;const now=Date.now();if(recoveryState!=='idle'||now-lastRecoveryRequestAt<12000)return;lastRecoveryRequestAt=now;recoveryState='waiting-reset';lastSignal=`REQUEST RESET ${reason}`;debug();destroyPeer();await send('reset-request',{reason,generation});clearTimeout(handshakeTimer);handshakeTimer=setTimeout(()=>{if(recoveryState==='waiting-reset'){recoveryState='idle';lastSignal='RESET request timeout';debug();armAnswerWatch()}},15000)}
async function handleSignal(s){if(recoveringHandoff)return;if(leaving||!localReady||!stream?.active)return;const sg=Number(s.generation)||1;if(s.description?.type==='offer'){if(isOfferer()||sg<generation)return;if(sg>generation){generation=sg;destroyPeer()}else if(pc)destroyPeer();recoveryState='handshake';const p=createPeer();try{await p.setRemoteDescription(s.description);await flushCandidates(p,sg);const answer=await p.createAnswer();if(p!==pc)return;await p.setLocalDescription(answer);lastSignal=`ANSWER sent g${generation}`;debug();await send('signal',{description:p.localDescription.toJSON?p.localDescription.toJSON():p.localDescription,generation})}catch(e){lastSignal=`ANSWER error ${e?.name||''}`;debug();recoveryState='idle';requestReset('answer-error')}return}if(s.description?.type==='answer'){if(!isOfferer()||!pc||sg!==generation||pc.signalingState!=='have-local-offer')return;try{await pc.setRemoteDescription(s.description);await flushCandidates(pc,sg);lastSignal=`ANSWER set g${generation}`;debug()}catch(e){lastSignal=`ANSWER SET error ${e?.name||''}`;debug()}return}if(s.candidate){if(sg<generation)return;if(!pc||sg>generation||!pc.remoteDescription){pendingCandidates.push({candidate:s.candidate,generation:sg});return}try{await pc.addIceCandidate(s.candidate)}catch{}}}
async function flushCandidates(p,gen){const keep=[];for(const item of pendingCandidates){if(item.generation!==gen){if(item.generation>gen)keep.push(item);continue}try{await p.addIceCandidate(item.candidate)}catch{}}pendingCandidates=keep}
function updatePath(stats){let pair=null;stats.forEach(r=>{if(r.type==='transport'&&r.selectedCandidatePairId)pair=stats.get(r.selectedCandidatePairId);if(!pair&&r.type==='candidate-pair'&&r.state==='succeeded'&&r.nominated)pair=r});if(!pair)return;const l=stats.get(pair.localCandidateId),r=stats.get(pair.remoteCandidateId);candidatePath=`${l?.candidateType||'?'}>${r?.candidateType||'?'}`}
function startStatsWatch(p,myGen){clearInterval(statsTimer);lastVideoBytes=-1;lastVideoFrames=-1;rtpStalls=0;statsTimer=setInterval(async()=>{if(leaving||p!==pc||myGen!==generation||p.connectionState!=='connected')return;try{const stats=await p.getStats();updatePath(stats);let bytes=0,frames=0,found=false,hasFrameCounter=false;stats.forEach(r=>{if(r.type==='inbound-rtp'&&r.kind==='video'&&!r.isRemote){found=true;bytes+=Number(r.bytesReceived||0);if(typeof r.framesDecoded==='number'){hasFrameCounter=true;frames+=Number(r.framesDecoded||0)}}});if(!found)return;const firstSample=lastVideoBytes<0;const moving=firstSample||(hasFrameCounter?frames>lastVideoFrames:bytes>lastVideoBytes);if(moving){rtpStalls=0;hideRemote();lastSignal=`VIDEO ${Math.round(bytes/1024)}KB/${frames}f`}else{rtpStalls++;lastSignal=`VIDEO stall ${rtpStalls}/5`;if(rtpStalls>=5){lastSignal='VIDEO HARD STALL';debug();if(isOfferer())startOffererRecovery('video-stall');else requestReset('video-stall');return}}lastVideoBytes=bytes;lastVideoFrames=frames;debug()}catch(e){lastSignal=`STATS ${e?.name||''}`;debug()}},1000)}
async function send(event,payload={}){if(!channel)return;const digitalView=(event==='ready'||event==='signal'&&payload.description)?digitalSession?.snapshot():null;try{return await channel.send({type:'broadcast',event,payload:{...payload,...(digitalView?{digitalView}:{}),from:profile.id}})}catch(e){lastSignal=`SEND ${event} failed`;debug()}}
// Obsolete reset callback removed: no declaration or consumers exist.
$('cameraBtn').onclick=async()=>{if(!stream)return startCamera();localReady=false;digitalSession?.stop();digitalSession=null;stream.getTracks().forEach(t=>t.stop());pictureSession?.stop();pictureSession?.sourceTrack?.stop();pictureSession=null;if(zoomCamSession){zoomCamSession.stop();zoomCamSession.sourceTrack?.stop();zoomCamSession=null;window.DartArenaX01ZoomSession=null}stream=null;destroyPeer();$('localVideo').srcObject=null;$('localPlaceholder').classList.remove('hidden');showRemote('Venter på motstanderens kamera…');$('cameraBtn').textContent='Start kamera';lastSignal='CAMERA stopped';debug()};
async function setPlayersUnavailable(){if(m)await db.from('profiles').update({status:'unavailable'}).in('id',[m.player1_id,m.player2_id])}
function cleanup(){leaving=true;localReady=false;remoteDigitalView?.stop();remoteDigitalView=null;clearInterval(readyTimer);clearTimeout(answerWatchTimer);clearTimeout(handshakeTimer);clearTimeout(disconnectTimer);clearTimeout(trackMuteTimer);clearInterval(statsTimer);digitalSession?.stop();digitalSession=null;stream?.getTracks().forEach(t=>t.stop());pictureSession?.stop();pictureSession?.sourceTrack?.stop();pictureSession=null;stream=null;
if(zoomCamSession){zoomCamSession.stop();zoomCamSession.sourceTrack?.stop();zoomCamSession=null;window.DartArenaX01ZoomSession=null}destroyPeer(false);if(channel)db.removeChannel(channel)}
$('cancelMatchBtn').onclick=async()=>{
 if(!m||m.status!=='playing')return;
 const params=new URLSearchParams(location.search);
 const inTournamentRoom=location.pathname.endsWith('/tournament-match-room')||location.pathname.endsWith('/tournament-match-room.html');
 const tournamentMatchId=params.get('tournamentMatch')||(inTournamentRoom&&params.get('samePageDev')==='1'?params.get('id'):null);
 const text=tournamentMatchId?'Vil du avbryte denne turneringskampen?\\n\\nKampen nullstilles og kan startes på nytt.':(window.DartArenaI18n?.t?.('Vil du avbryte kampen?')||'Vil du avbryte kampen?');
 if(!confirm(text))return;
 const button=$('cancelMatchBtn');button.disabled=true;
 try{
  if(tournamentMatchId){
   // Atomic cancellation: never cancel only the live match of a tournament.
   const {data,error}=await db.rpc('cancel_tournament_match',{p_tournament_match_id:tournamentMatchId,p_live_match_id:m.id});
   if(error)throw error;
   window.opener?.postMessage({type:'dartarena-tournament-match-cancelled',id:tournamentMatchId},location.origin);
   const url=new URL('tournament.html',location.href);
   if(data)url.searchParams.set('id',data);
   location.replace(url.href);
   return;
  }
  const {error}=await db.from('matches').update({status:'cancelled',finished_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',m.id);
  if(error)throw error;
  try{await channel?.send({type:'broadcast',event:'match-cancelled',payload:{matchId:m.id,from:profile?.id}})}catch(error){console.debug('Cancel broadcast fallback: postgres changes',error)}
  await setPlayersUnavailable();
  window.opener?.postMessage({type:'dartarena-match-ended',id:m.id},location.origin);
  window.DartArenaMediaTrace?.mark('OWN_CANCEL_GO_LOBBY');
  location.replace('./');
 }catch(error){$('matchMessage').textContent='Kunne ikke avbryte: '+(error?.message||error);button.disabled=false}
};
$('closeMatchBtn').onclick=()=>{if(m?.status==='playing'&&!confirm(window.DartArenaI18n?.t?.('Kampen pågår fortsatt. Gå til hovedlobbyen?')||'Kampen pågår fortsatt. Gå til hovedlobbyen?'))return;window.DartArenaMediaTrace?.mark('MATCH_RETURN_TO_LOBBY');location.replace('./')};
window.addEventListener('beforeunload',cleanup);
