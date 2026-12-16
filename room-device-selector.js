// Camera/microphone selection for the DartArena waiting room.
// Keeps the current WebRTC connection alive by replacing the relevant sender track.
(() => {
  const cameraSelect = document.getElementById('cameraDeviceSelect');
  const micSelect = document.getElementById('micDeviceSelect');
  const micLevelFill = document.getElementById('micLevelFill');
  const micLevelText = document.getElementById('micLevelText');
  const controls = document.getElementById('roomDeviceControls');
  if (!cameraSelect || !micSelect || !controls) return;

  const CAMERA_KEY = 'dartarena-preferred-camera';
  const MIC_KEY = 'dartarena-preferred-microphone';
  const Z = window.DartArenaZoomCam;
  const P = window.DartArenaCameraPicture;
  const pictureSession=()=>window.DartArenaRoomPictureSession||null;
  let zoomSession = null;
  let handedOff=false;
  let switching = false;
  let meterContext = null;
  let meterSource = null;
  let meterAnalyser = null;
  let meterFrame = 0;
  let initializedStream = null;

  const currentTrack = kind => stream?.getTracks?.().find(track => track.kind === kind && track.readyState === 'live') || null;
  const sourceVideo=()=>zoomSession?.sourceTrack||pictureSession()?.sourceTrack||currentTrack('video');
  const currentDeviceId = kind => (kind==='video'?sourceVideo():currentTrack(kind))?.getSettings?.().deviceId || '';
  const roomStreamReady = () => !!stream?.getTracks?.().length;

  function setMicLevel(value) {
    const pct = Math.max(0, Math.min(100, Math.round(value)));
    if (micLevelFill) micLevelFill.style.width = `${pct}%`;
  }

  async function stopMeter() {
    if (meterFrame) cancelAnimationFrame(meterFrame);
    meterFrame = 0;
    if (meterSource) {
      try { meterSource.disconnect(); } catch {}
      meterSource = null;
    }
    meterAnalyser = null;
    if (meterContext) {
      try { await meterContext.close(); } catch {}
      meterContext = null;
    }
    setMicLevel(0);
  }

  async function startMeter(track) {
    await stopMeter();
    if(handedOff)return;
    if (!track || track.readyState !== 'live') {
      if (micLevelText) micLevelText.textContent = 'Ingen mikrofon';
      return;
    }

    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
      if (micLevelText) micLevelText.textContent = 'Mikrofon aktiv';
      return;
    }

    try {
      meterContext = new AudioContextCtor();
      await meterContext.resume().catch(() => {});
      if(handedOff||!meterContext){await stopMeter();return}
      meterSource = meterContext.createMediaStreamSource(new MediaStream([track]));
      meterAnalyser = meterContext.createAnalyser();
      meterAnalyser.fftSize = 512;
      meterAnalyser.smoothingTimeConstant = 0.72;
      meterSource.connect(meterAnalyser);
      const data = new Uint8Array(meterAnalyser.fftSize);

      const tick = () => {
        if (!meterAnalyser) return;
        meterAnalyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const sample of data) {
          const v = (sample - 128) / 128;
          sum += v * v;
        }
        const level = Math.min(100, Math.sqrt(sum / data.length) * 330);
        setMicLevel(level);
        if (micLevelText) micLevelText.textContent = level > 6 ? 'Mikrofon registrerer lyd' : 'Snakk for å teste mikrofonen';
        meterFrame = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      if (micLevelText) micLevelText.textContent = 'Mikrofon aktiv';
    }
  }

  function fillSelect(select, devices, preferredId, activeId, fallbackLabel) {
    const availableIds = new Set(devices.map(device => device.deviceId));
    const wanted = availableIds.has(preferredId) ? preferredId : availableIds.has(activeId) ? activeId : devices[0]?.deviceId || '';
    select.innerHTML = '';

    if (!devices.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = `Ingen ${fallbackLabel.toLowerCase()} funnet`;
      select.appendChild(option);
      select.disabled = true;
      return;
    }

    devices.forEach((device, index) => {
      const option = document.createElement('option');
      option.value = device.deviceId;
      option.textContent = device.label || `${fallbackLabel} ${index + 1}`;
      select.appendChild(option);
    });
    if (select===cameraSelect&&Z){
      const config=Z.loadConfig(localStorage);
      if(config&&devices.some(d=>d.deviceId===config.deviceId)){
        const option=document.createElement('option');
        option.value=Z.ZOOM_VALUE;option.textContent='Zoom-cam (kalibrert)';
        select.appendChild(option);
      }
    }
    select.disabled = switching || !roomStreamReady() || (select===cameraSelect&&window.DartArenaChallengeRoomState?.digitalSource?.());
    if (select===cameraSelect&&zoomSession)select.value=Z.ZOOM_VALUE;
    else if(wanted)select.value=wanted;
  }

  async function refreshDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      controls.classList.add('media-unavailable');
      cameraSelect.disabled = true;
      micSelect.disabled = true;
      return;
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      fillSelect(
        cameraSelect,
        devices.filter(device => device.kind === 'videoinput'),
        localStorage.getItem(CAMERA_KEY) || '',
        currentDeviceId('video'),
        'Kamera'
      );
      fillSelect(
        micSelect,
        devices.filter(device => device.kind === 'audioinput'),
        localStorage.getItem(MIC_KEY) || '',
        currentDeviceId('audio'),
        'Mikrofon'
      );
      if (!roomStreamReady()) {
        cameraSelect.disabled = true;
        micSelect.disabled = true;
      }
    } catch (error) {
      console.warn('Kunne ikke hente kamera/mikrofonliste', error);
    }
  }

  function mediaConstraint(kind, deviceId) {
    if (kind === 'video') {
      return {
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 }
        },
        audio: false
      };
    }
    return {
      video: false,
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    };
  }

  async function replaceDevice(kind, deviceId, save = true) {
    if (handedOff || !deviceId || switching || !navigator.mediaDevices?.getUserMedia || !roomStreamReady()) return;
    if(kind==='video'&&window.DartArenaChallengeRoomState?.digitalSource?.())return;
    if(kind==='video'&&deviceId===Z?.ZOOM_VALUE){
      if(!Z||zoomSession)return;
      const config=Z.loadConfig(localStorage),sourceTrack=sourceVideo();
      if(!config||!sourceTrack||!Z.compatible(config,sourceTrack,
        sourceTrack.getSettings?.().width||1280,sourceTrack.getSettings?.().height||720)){
        setStatus('Zoom-cam må kalibreres i Cam-test med samme kamera og bildeformat.');
        await refreshDevices();return;
      }
      switching=true;cameraSelect.disabled=true;micSelect.disabled=true;
      let next=null;
      try{
        next=Z.create(new MediaStream([sourceTrack]),config);
        const sender=pc?.getSenders?.().find(x=>x.track?.kind==='video');
        if(sender)await sender.replaceTrack(next.track);
        const outgoing=currentTrack('video');
        if(outgoing)stream.removeTrack(outgoing);
        stream.addTrack(next.track);
        pictureSession()?.stop();window.DartArenaRoomPictureSession=null;
        zoomSession=next;
        window.DartArenaRoomZoomSession=next;
        Z.setSelected(localStorage,true);
        const v=document.getElementById('localVideo');
        if(v){v.srcObject=stream;await v.play().catch(()=>{})}
        setStatus('Zoom-cam aktiv – motstander ser skive med zoomvindu.');
        await send('ready').catch(()=>{});
      }catch(error){
        next?.stop();
        console.warn('Zoom-cam kunne ikke aktiveres',error);
        Z.setSelected(localStorage,false);
        setStatus('Zoom-cam kunne ikke startes. Vanlig kamera beholdes.');
      }finally{
        switching=false;await refreshDevices();
      }
      return;
    }
    const oldTrack = currentTrack(kind);
    if (!zoomSession&&currentDeviceId(kind) === deviceId) {
      if (save) localStorage.setItem(kind === 'video' ? CAMERA_KEY : MIC_KEY, deviceId);
      if (kind === 'audio') await startMeter(oldTrack);
      return;
    }

    switching = true;
    cameraSelect.disabled = true;
    micSelect.disabled = true;
    const previousStatus = document.getElementById('cameraStatus')?.textContent || '';
    setStatus(kind === 'video' ? 'Bytter kamera…' : 'Bytter mikrofon…');

    try {
      const source=kind==='video'&&zoomSession?.sourceTrack?.getSettings?.().deviceId===deviceId
        ?zoomSession.sourceTrack:null;
      const replacementStream=source?null:await navigator.mediaDevices.getUserMedia(mediaConstraint(kind,deviceId));
      const newTrack=source||(kind==='video'?replacementStream.getVideoTracks()[0]:replacementStream.getAudioTracks()[0]);
      if (!newTrack) throw new Error(`Mangler ${kind}-track`);
      let nextPicture=null;
      if(kind==='video'){
        try{nextPicture=P?.createStream(new MediaStream([newTrack]))||null}
        catch(error){console.warn('Bildejustering ved kamerabytte feilet',error)}
      }
      const outgoingTrack=nextPicture?.track||newTrack;
      const sender = pc?.getSenders?.().find(item => item.track?.kind === kind);
      try{if (sender) await sender.replaceTrack(outgoingTrack)}
      catch(error){nextPicture?.stop();if(!source)newTrack.stop();throw error}

      if (!stream) stream = new MediaStream();
      if (oldTrack) {
        try { stream.removeTrack(oldTrack); } catch {}
        if(zoomSession&&kind==='video'){
          const raw=zoomSession.sourceTrack;
          zoomSession.stop();zoomSession=null;
          window.DartArenaRoomZoomSession=null;
          if(raw!==newTrack)raw.stop();
          Z.setSelected(localStorage,false);
        }else if(kind==='video'&&pictureSession()){
          const oldPicture=pictureSession();oldPicture.stop();
          if(oldPicture.sourceTrack!==newTrack)oldPicture.sourceTrack?.stop();
        }else if(oldTrack!==newTrack)try{oldTrack.stop()}catch{}
      }
      stream.addTrack(outgoingTrack);
      if(kind==='video')window.DartArenaRoomPictureSession=nextPicture;

      const localVideo = document.getElementById('localVideo');
      if (localVideo) {
        localVideo.srcObject = stream;
        localVideo.muted = true;
        await localVideo.play().catch(() => {});
      }

      if (kind === 'video') document.getElementById('localPlaceholder')?.classList.add('hidden');
      if (save) localStorage.setItem(kind === 'video' ? CAMERA_KEY : MIC_KEY, deviceId);
      if (kind === 'audio') await startMeter(newTrack);

      localReady = stream.getVideoTracks().some(track => track.readyState === 'live') && stream.getAudioTracks().some(track => track.readyState === 'live');
      await refreshDevices();
      await send('ready').catch(() => {});
      if (remoteReady) await connectIfReady().catch(() => {});

      if (pc?.connectionState === 'connected') setStatus(`Tilkoblet ${names[other] || 'motstander'}`);
      else setStatus('Kamera og mikrofon klart – venter på motstander…');
    } catch (error) {
      console.error(`Kunne ikke bytte ${kind}`, error);
      setStatus(cameraErrorText?.(error) || `Kunne ikke bytte ${kind === 'video' ? 'kamera' : 'mikrofon'}.`);
      await refreshDevices();
      setTimeout(() => {
        if (document.getElementById('cameraStatus')?.textContent.includes('Kunne ikke')) setStatus(previousStatus || 'Kamera klart');
      }, 2500);
    } finally {
      switching = false;
      cameraSelect.disabled = !roomStreamReady() || !cameraSelect.options.length || !!window.DartArenaChallengeRoomState?.digitalSource?.();
      micSelect.disabled = !roomStreamReady() || !micSelect.options.length;
    }
  }

  async function applySavedDevices() {
    const savedCamera = localStorage.getItem(CAMERA_KEY) || '';
    const savedMic = localStorage.getItem(MIC_KEY) || '';
    const cameraExists = Array.from(cameraSelect.options).some(option => option.value === savedCamera);
    const micExists = Array.from(micSelect.options).some(option => option.value === savedMic);

    if (savedCamera && cameraExists && savedCamera !== currentDeviceId('video')) await replaceDevice('video', savedCamera, false);
    if (savedMic && micExists && savedMic !== currentDeviceId('audio')) await replaceDevice('audio', savedMic, false);
    if(Z&&Z.selected(localStorage)){
      const config=Z.loadConfig(localStorage);
      if(config&&config.deviceId===currentDeviceId('video')){
        await replaceDevice('video',Z.ZOOM_VALUE,false);
      }
    }
  }

  cameraSelect.addEventListener('change', () => replaceDevice('video', cameraSelect.value));
  micSelect.addEventListener('change', () => replaceDevice('audio', micSelect.value));
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
  document.addEventListener('pointerdown', () => meterContext?.resume?.().catch(() => {}), { passive: true });

  async function waitForRoomStream() {
    await refreshDevices();
    const timer = setInterval(async () => {
      if (!stream || initializedStream === stream || !stream.getTracks().length) return;
      initializedStream = stream;
      clearInterval(timer);
      await refreshDevices();
      await startMeter(currentTrack('audio'));
      await applySavedDevices();
    }, 150);
    setTimeout(() => clearInterval(timer), 15000);
  }

  waitForRoomStream();
  window.DartArenaRoomDeviceHandoff=()=>{handedOff=true;zoomSession=null;void stopMeter()};
  window.addEventListener('beforeunload',()=>{
    const raw=zoomSession?.sourceTrack;
    zoomSession?.stop();raw?.stop();
    const enhanced=pictureSession();enhanced?.stop();enhanced?.sourceTrack?.stop();
    window.DartArenaRoomPictureSession=null;
    stopMeter();
  });
})();