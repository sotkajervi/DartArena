// Camera/microphone selection for the tournament waiting room.
// The selected device IDs are persisted and are authoritative for the match room.
(()=>{
  if(window.__dartArenaTournamentPreferredMedia)return;
  window.__dartArenaTournamentPreferredMedia=true;

  const $=id=>document.getElementById(id);
  const CAMERA_KEY='dartarena-preferred-camera';
  const MIC_KEY='dartarena-preferred-microphone';
  const cameraSelect=document.getElementById('cameraDeviceSelect');
  const micSelect=document.getElementById('micDeviceSelect');
  const micLevelFill=document.getElementById('micLevelFill');
  const micLevelText=document.getElementById('micLevelText');
  let zoomSession=null,pictureSession=null,digitalSession=null,sourceMode=null,sourceSelect=null;
  const sourceKey=()=> 'dartarena-seer-tournament-room:'+state()?.tournamentMatchId?.()+':'+state()?.userId?.();
  const readMode=()=>{try{const mode=sessionStorage.getItem(sourceKey());return ['manual','seer','digital'].includes(mode)?mode:null}catch{return null}};
  function installSourceSelect(){
    if(sourceSelect||!cameraSelect)return;
    const label=document.createElement('label');label.className='field';
    const title=document.createElement('span');title.textContent='Spilloppsett · SEER';label.append(title);
    sourceSelect=document.createElement('select');sourceSelect.setAttribute('aria-label','Spilloppsett · SEER');
    const en=window.DartArenaI18n?.getLanguage?.()==='en';
    for(const [value,no,eng] of [['manual','Kun kamera','Camera only'],['seer','SEER + kamera','SEER + camera'],['digital','SEER · digital skive','SEER · digital board']]){
      const option=document.createElement('option');option.value=value;option.textContent=en?eng:no;sourceSelect.append(option);
    }
    sourceSelect.value=sourceMode;label.append(sourceSelect);
    const hint=document.createElement('small');hint.textContent=en?'Changing video source reconnects this waiting room.':'Bytte av videokilde kobler venterommet til på nytt.';label.append(hint);
    (cameraSelect.closest('label')||cameraSelect).after(label);
    sourceSelect.addEventListener('change',()=>{
      const next=sourceSelect.value;
      if(switching||state()?.isStarting?.()||state()?.isHandoffStarted?.()){sourceSelect.value=sourceMode;return}
      try{sessionStorage.setItem(sourceKey(),next)}catch{sourceSelect.value=sourceMode;return}
      if((sourceMode==='digital')!==(next==='digital'))location.reload();else sourceMode=next;
    });
  }
  window.DartArenaTournamentSource=Object.freeze({rememberMatch:(id,user)=>{
    const mode=sourceMode||readMode();if(mode)window.DartArenaSeerDigital?.setMode(id,user,mode);
  }});
  // Transfer processed camera ownership with the stream. Otherwise Zoom-cam
  // tracking remains owned by the waiting room and cannot follow match turns.
  window.DartArenaTournamentMediaOwnership={
    take:()=>{
      const handoff={zoomSession,pictureSession,digitalSession};
      digitalSession=null;
      zoomSession=null;
      pictureSession=null;
      stopMeter().catch(()=>{});
      return handoff;
    }
  };
  const state=()=>window.DartArenaTournamentRoomState;
  const roomStream=()=>state()?.stream?.()||null;
  const roomPublisher=()=>state()?.publisher?.()||null;
  window.DartArenaTournamentCameraDiagnosticSource=()=>({zoom:zoomSession,picture:pictureSession,digital:!!digitalSession,stream:roomStream()});
  const updateRoomStream=next=>window.DartArenaTournamentRoomState?.setStream?.(next);
  let switching=false;
  let meterContext=null,meterSource=null,meterAnalyser=null,meterFrame=0;

  function preferredConstraints(cameraId,micId){
    return{
      video:{
        ...(cameraId?{deviceId:{exact:cameraId}}:{}),
        width:{ideal:1280},
        height:{ideal:720},
        frameRate:{ideal:30,max:30}
      },
      audio:{
        ...(micId?{deviceId:{exact:micId}}:{}),
        echoCancellation:true,
        noiseSuppression:true,
        autoGainControl:true
      }
    };
  }

  function currentDeviceId(kind){
    const track=kind==='video'&&zoomSession?.sourceTrack?.readyState==='live'
      ?zoomSession.sourceTrack
      :kind==='video'&&pictureSession?.sourceTrack?.readyState==='live'
      ?pictureSession.sourceTrack
      :roomStream()?.getTracks?.().find(t=>t.kind===kind&&t.readyState==='live');
    return track?.getSettings?.().deviceId||'';
  }

  function setMeter(value){
    if(micLevelFill)micLevelFill.style.width=`${Math.max(0,Math.min(100,Math.round(value)))}%`;
  }

  async function stopMeter(){
    if(meterFrame)cancelAnimationFrame(meterFrame);
    meterFrame=0;
    if(meterSource){try{meterSource.disconnect()}catch{}meterSource=null}
    meterAnalyser=null;
    if(meterContext){try{await meterContext.close()}catch{}meterContext=null}
    setMeter(0);
  }

  async function startMeter(track){
    await stopMeter();
    if(!track||track.readyState!=='live'){
      if(micLevelText)micLevelText.textContent='Ingen mikrofon';
      return;
    }
    const AudioContextCtor=window.AudioContext||window.webkitAudioContext;
    if(!AudioContextCtor){
      if(micLevelText)micLevelText.textContent='Mikrofon aktiv';
      return;
    }
    try{
      meterContext=new AudioContextCtor();
      await meterContext.resume().catch(()=>{});
      meterSource=meterContext.createMediaStreamSource(new MediaStream([track]));
      meterAnalyser=meterContext.createAnalyser();
      meterAnalyser.fftSize=512;
      meterAnalyser.smoothingTimeConstant=.72;
      meterSource.connect(meterAnalyser);
      const data=new Uint8Array(meterAnalyser.fftSize);
      const tick=()=>{
        if(!meterAnalyser)return;
        meterAnalyser.getByteTimeDomainData(data);
        let sum=0;
        for(const sample of data){const v=(sample-128)/128;sum+=v*v}
        const level=Math.min(100,Math.sqrt(sum/data.length)*330);
        setMeter(level);
        if(micLevelText)micLevelText.textContent=level>6?'Mikrofon registrerer lyd':'Snakk for å teste mikrofonen';
        meterFrame=requestAnimationFrame(tick);
      };
      tick();
    }catch{
      if(micLevelText)micLevelText.textContent='Mikrofon aktiv';
    }
  }

  function fillSelect(select,devices,preferredId,activeId,label){
    if(!select)return;
    const ids=new Set(devices.map(d=>d.deviceId));
    const wanted=ids.has(preferredId)?preferredId:ids.has(activeId)?activeId:devices[0]?.deviceId||'';
    select.innerHTML='';
    if(!devices.length){
      const option=document.createElement('option');
      option.value='';
      option.textContent=`Ingen ${label.toLowerCase()} funnet`;
      select.appendChild(option);
      select.disabled=true;
      return;
    }
    devices.forEach((device,index)=>{
      const option=document.createElement('option');
      option.value=device.deviceId;
      option.textContent=device.label||`${label} ${index+1}`;
      select.appendChild(option);
    });
    if(wanted)select.value=wanted;
    if(select===cameraSelect&&window.DartArenaZoomCam){
      const Z=window.DartArenaZoomCam;
      const config=Z.loadConfig(localStorage);
      if(config&&ids.has(config.deviceId)){
        const option=document.createElement('option');
        option.value=Z.ZOOM_VALUE;
        option.textContent='Zoom-cam (kalibrert)';
        select.appendChild(option);
        if(zoomSession||Z.selected(localStorage))select.value=Z.ZOOM_VALUE;
      }
    }
    select.disabled=switching||select===cameraSelect&&sourceMode==='digital';
  }

  async function refreshDevices(){
    if(!navigator.mediaDevices?.enumerateDevices)return;
    try{
      const devices=await navigator.mediaDevices.enumerateDevices();
      fillSelect(cameraSelect,devices.filter(d=>d.kind==='videoinput'),localStorage.getItem(CAMERA_KEY)||'',currentDeviceId('video'),'Kamera');
      fillSelect(micSelect,devices.filter(d=>d.kind==='audioinput'),localStorage.getItem(MIC_KEY)||'',currentDeviceId('audio'),'Mikrofon');
    }catch(error){
      console.warn('Kunne ikke hente kamera/mikrofonliste',error);
    }
  }

  async function getPreferredStream(cameraId,micId){
    try{
      return await navigator.mediaDevices.getUserMedia(preferredConstraints(cameraId,micId));
    }catch(error){
      if(!['NotFoundError','OverconstrainedError'].includes(error?.name))throw error;

      if(cameraId&&micId){
        try{
          const keptCamera=await navigator.mediaDevices.getUserMedia(preferredConstraints(cameraId,''));
          localStorage.removeItem(MIC_KEY);
          return keptCamera;
        }catch(cameraError){
          if(!['NotFoundError','OverconstrainedError'].includes(cameraError?.name))throw cameraError;
        }
        try{
          const keptMic=await navigator.mediaDevices.getUserMedia(preferredConstraints('',micId));
          localStorage.removeItem(CAMERA_KEY);
          return keptMic;
        }catch(micError){
          if(!['NotFoundError','OverconstrainedError'].includes(micError?.name))throw micError;
        }
      }else if(cameraId){
        try{return await navigator.mediaDevices.getUserMedia(preferredConstraints(cameraId,''))}
        catch(cameraError){
          if(!['NotFoundError','OverconstrainedError'].includes(cameraError?.name))throw cameraError;
          localStorage.removeItem(CAMERA_KEY);
        }
      }else if(micId){
        try{return await navigator.mediaDevices.getUserMedia(preferredConstraints('',micId))}
        catch(micError){
          if(!['NotFoundError','OverconstrainedError'].includes(micError?.name))throw micError;
          localStorage.removeItem(MIC_KEY);
        }
      }
      return navigator.mediaDevices.getUserMedia(preferredConstraints('',''));
    }
  }

  async function tearDownLocalPublication(){
    if(state()?.isHandoffStarted?.())return;
    await stopMeter();
    if(state()?.isHandoffStarted?.())return;
    if(digitalSession){digitalSession.stop();digitalSession=null;}
    if(zoomSession){zoomSession.stop();zoomSession.sourceTrack?.stop();zoomSession=null;}
    if(pictureSession){pictureSession.stop();pictureSession.sourceTrack?.stop();pictureSession=null;}
    if(roomStream()){
      try{roomStream().getTracks().forEach(track=>track.stop())}catch{}
      updateRoomStream(null);
    }
    try{roomPublisher()?.close()}catch{}
    state()?.setPublisher?.(null);
    state()?.setPublication?.(null);
    state()?.resetSubscription?.();
    const video=$('localVideo');
    if(video){video.pause?.();video.srcObject=null}
  }

  async function startPreferredCamera(){
    if(switching||state()?.isHandoffStarted?.())return;
    switching=true;
    const retry=$('retryCameraBtn');
    retry?.classList.add('hidden');
    if(cameraSelect)cameraSelect.disabled=true;
    if(micSelect)micSelect.disabled=true;
    state()?.setReadyUi?.();
    state()?.setStatus?.('Starter valgt kamera…');

    try{
      const A=window.DartArenaSeerAccount,D=window.DartArenaSeerDigital;
      if(sourceMode===null){
        const {data:{session}}=await state().client().auth.getSession();
        const preferred=A?.preferredMode(session?.user?.user_metadata);
        const chosen=readMode()||preferred||'manual';
        let a=null;
        if(chosen==='manual'){
          try{a=await (A?.loadPlayer||A?.load)?.()}catch{}
          sourceMode='manual';
        }else{
          const resolved=await A?.resolveMode?.(state()?.userId?.(),chosen);
          sourceMode=resolved?.mode||'manual';a=resolved?.account||null;
        }
        if(a?.userId===state()?.userId?.()&&a.board)installSourceSelect();
        if(sourceMode!==chosen)try{sessionStorage.setItem(sourceKey(),'manual')}catch{}
      }
      if(state()?.isHandoffStarted?.())return;
      const Z=window.DartArenaZoomCam;
      const zoomWanted=!!(Z&&Z.selected(localStorage));
      const selectedCamera=cameraSelect?.value||'';
      const wantedCamera=selectedCamera===Z?.ZOOM_VALUE
        ?Z.loadConfig(localStorage)?.deviceId||localStorage.getItem(CAMERA_KEY)||''
        :selectedCamera||localStorage.getItem(CAMERA_KEY)||'';
      const wantedMic=micSelect?.value||localStorage.getItem(MIC_KEY)||'';
      const activeCamera=currentDeviceId('video');
      const activeMic=currentDeviceId('audio');
      const wrongCamera=sourceMode!=='digital'&&!!wantedCamera&&activeCamera!==wantedCamera;
      const wrongMic=!!wantedMic&&activeMic!==wantedMic;

      if(roomStream()&&(wrongCamera||wrongMic))await tearDownLocalPublication();
      if(!roomStream()&&sourceMode==='digital'){
        if(!D)throw Error('Digital board module unavailable');
        const audio=preferredConstraints('',wantedMic).audio;
        try{digitalSession=await D.capture(navigator.mediaDevices,audio)}catch(error){
          if(!wantedMic||!['NotFoundError','OverconstrainedError'].includes(error?.name))throw error;
          digitalSession=await D.capture(navigator.mediaDevices,preferredConstraints('','').audio);
        }
        if(state()?.isHandoffStarted?.()){digitalSession.stop();digitalSession.stream.getAudioTracks().forEach(t=>t.stop());digitalSession=null;return}
        updateRoomStream(digitalSession.stream);
      }else if(!roomStream()){
        const raw=await getPreferredStream(wantedCamera,wantedMic);
        if(state()?.isHandoffStarted?.()){
          raw.getTracks().forEach(track=>track.stop());
          return;
        }
        updateRoomStream(raw);
        const Z=window.DartArenaZoomCam;
        if(Z?.selected(localStorage)){
          const config=Z.loadConfig(localStorage);
          if(config){
            try{zoomSession=Z.create(raw,config);updateRoomStream(zoomSession.stream)}
            catch(error){console.warn('Tournament Zoomcam unavailable; regular video used',error);zoomSession=null}
          }
        }
      }

      if(sourceMode!=='digital'&&!zoomSession&&!pictureSession){
        try{pictureSession=window.DartArenaCameraPicture?.createStream(roomStream())||null;
          if(pictureSession)updateRoomStream(pictureSession.stream);
        }catch(error){console.warn('Turnering: bildejustering ikke tilgjengelig',error)}
      }
      const videoTrack=zoomSession?.sourceTrack||pictureSession?.sourceTrack||roomStream().getVideoTracks()[0];
      const audioTrack=roomStream().getAudioTracks()[0];
      const actualCamera=videoTrack?.getSettings?.().deviceId||'';
      const actualMic=audioTrack?.getSettings?.().deviceId||'';

      if(actualCamera)localStorage.setItem(CAMERA_KEY,actualCamera);
      if(actualMic)localStorage.setItem(MIC_KEY,actualMic);

      const v=$('localVideo');
      v.srcObject=roomStream();
      v.muted=true;
      v.playsInline=true;
      await v.play().catch(()=>{});
      digitalSession?.mount(v);
      $('localPlaceholder')?.classList.add('hidden');
      await startMeter(audioTrack);
      await refreshDevices();

      if(state()?.isHandoffStarted?.())return; // Do not replace the old session during handoff.
      state()?.setStatus?.('Publiserer valgt kamera via Cloudflare…');
      const selected=await window.DartArenaMediaMode?.getMode?.()||'legacy';
      if(state()?.isHandoffStarted?.())return;
      try{roomPublisher()?.close()}catch{}
      const SfuClient=window.DartArenaSecureSFU;
      if(!SfuClient)throw Error('Valgt videosystem er ikke tilgjengelig');
      const nextSfu=new SfuClient(window.DARTARENA_SFU.secureWorkerUrl,
        {kind:'tournament_match',id:state()?.tournamentMatchId?.()},state()?.client?.());
      state()?.setPublisher?.(nextSfu);
      state()?.setPublication?.(null);
      state()?.resetSubscription?.();
      state()?.setPublication?.(await nextSfu.publish(roomStream()));

      state()?.setReadyUi?.();
      state()?.setStatus?.('Valgt kamera klart – dette brukes i kampen');
      await state()?.sendState?.();
      if(state()?.remotePublication?.())await state()?.subscribeRemote?.(state().remotePublication());
    }catch(error){
      if(state()?.isHandoffStarted?.())return;
      console.error('Tournament preferred camera error',error);
      state()?.setPublication?.(null);
      try{roomPublisher()?.close()}catch{}
      state()?.setPublisher?.(null);
      state()?.resetSubscription?.();
      state()?.setReadyUi?.();
      $('localPlaceholder')?.classList.remove('hidden');
      if($('localPlaceholder'))$('localPlaceholder').textContent='Kamera ikke startet';
      state()?.setStatus?.(state()?.cameraErrorText?.(error)||'Kamera kunne ikke startes');
      retry?.classList.remove('hidden');
      await refreshDevices();
    }finally{
      switching=false;
      if(cameraSelect)cameraSelect.disabled=sourceMode==='digital'||!cameraSelect.options.length;
      if(micSelect)micSelect.disabled=!micSelect.options.length;
    }
  }

  async function changeDevice(kind){
    if(switching||state()?.isHandoffStarted?.()||kind==='video'&&sourceMode==='digital')return;
    const select=kind==='video'?cameraSelect:micSelect;
    const value=select?.value||'';
    if(!value)return;
    const Z=window.DartArenaZoomCam;
    if(kind==='video'&&Z&&value===Z.ZOOM_VALUE){
      const config=Z.loadConfig(localStorage);
      if(!config)return;
      localStorage.setItem(CAMERA_KEY,config.deviceId);
      Z.setSelected(localStorage,true);
    }else{
      localStorage.setItem(kind==='video'?CAMERA_KEY:MIC_KEY,value);
      if(kind==='video')Z?.setSelected(localStorage,false);
    }

    if(typeof localReady!=='undefined'&&localReady){
      localReady=false;
      try{state()?.setReadyUi?.()}catch{}
      const msg=$('roomMessage');
      if(msg)msg.textContent='Kamera/mikrofon endret. Marker deg klar igjen.';
      try{await state()?.sendState?.()}catch{}
    }

    await tearDownLocalPublication();
    await startPreferredCamera();
  }

  cameraSelect?.addEventListener('change',()=>changeDevice('video'));
  micSelect?.addEventListener('change',()=>changeDevice('audio'));
  navigator.mediaDevices?.addEventListener?.('devicechange',refreshDevices);
  document.addEventListener('pointerdown',()=>meterContext?.resume?.().catch(()=>{}),{passive:true});

  // Replace the tournament waiting-room camera starter before the realtime channel subscribes.
  state()?.setCameraStarter?.(startPreferredCamera);

  refreshDevices();

  // Safety: if an older/default stream won the startup race, enforce the saved choice.
  let checks=0;
  const timer=setInterval(()=>{
    if(state()?.isHandoffStarted?.()||sourceMode==='digital'){clearInterval(timer);return}
    checks++;
    if(checks>40){clearInterval(timer);return}
    if(!window.DartArenaTournamentRoomState?.userId?.()||!window.DartArenaTournamentRoomState?.stream?.())return;
    const wanted=localStorage.getItem(CAMERA_KEY)||'';
    const active=currentDeviceId('video');
    if(wanted&&active&&wanted!==active){
      clearInterval(timer);
      tearDownLocalPublication().then(startPreferredCamera);
    }else if(active){
      clearInterval(timer);
      refreshDevices();
      startMeter(roomStream()?.getAudioTracks?.()[0]);
    }
  },250);

  window.addEventListener('pagehide',()=>{
    clearInterval(timer);
    digitalSession?.stop();digitalSession=null;
    stopMeter();
  },{once:true});
})();