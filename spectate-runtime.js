(()=>{
  const $=id=>document.getElementById(id);
  const title=$('spectateTitle');
  if(title)title.textContent='Starter Spectate…';

  async function waitForSupabase(){
    for(let i=0;i<80;i++){
      if(window.supabase?.createClient)return true;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    return false;
  }

  async function start(){
    const ready=await waitForSupabase();
    if(!ready){if(title)title.textContent='Kunne ikke starte Spectate • Supabase mangler';return}

    const db=window.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK');
    const matchId=new URLSearchParams(location.search).get('id');
    // A tournament's live X01 match uses this same Spectate page.
    // Only the close action changes, so its layout, media and FX stay identical.
    const tournamentId=new URLSearchParams(location.search).get('tournament');
    if(tournamentId&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(tournamentId)){
      const close=document.getElementById('spectateCloseBtn');
      if(close){
        close.textContent='Til turnering';
        close.onclick=()=>location.assign('tournament.html?id='+encodeURIComponent(tournamentId));
      }
    }

    let match=null,names={},fxVisits=null,timer=null,channel=null,fxTimer=null,fxPolling=false,fxStarted=false,leaving=false,clients=new Map(),publications=new Map();
    let mediaRequestTimer=null,mediaRequestCount=0,mediaSubscribed=false;
    const mediaAttempts=new Map();
    if(title)title.textContent='Kobler til kamp…';

    const isX01=m=>!['jdc','cricket','half_it','sixty_one','pentathlon'].includes(m?.game_variant||'x01');
    const supportsVideo=m=>isX01(m)||['pentathlon','cricket'].includes(m?.game_variant);
    function gameLabel(m){if(m.game_variant==='pentathlon')return'Pentathlon';if(m.game_variant==='jdc')return'JDC Challenge';if(m.game_variant==='cricket')return'Cricket';if(m.game_variant==='half_it')return'Half-It';if(m.game_variant==='sixty_one')return'61';return String(m.game||501)}
    function formatLabel(m){if(m.game_variant==='pentathlon'){const p=m.pentathlon;const stages=['501 · Leg 1','501 · Leg 2','1001','2001','Shanghai','Klokka rundt på dobbel','Half-It'];return p?.status==='finished'?'7 øvelser · Fullført':Number.isInteger(p?.stageIndex)&&stages[p.stageIndex]?'Øvelse '+(p.stageIndex+1)+'/7 · '+stages[p.stageIndex]:'7 øvelser · Venter på poeng'}if(m.game_variant==='jdc')return'57 piler hver';if(m.game_variant==='half_it')return'12 runder';return`Best of ${Number(m.legs||1)}`}
    function setText(id,value){const el=$(id);if(el)el.textContent=String(value)}
    function hardMuteVideo(video){
      if(!video)return;
      video.muted=true;
      video.defaultMuted=true;
      video.volume=0;
    }
    function setX01Stats(index,m){
      setText(`spectateAvg${index}`,Number(m[`player${index}_avg`]||0).toFixed(2));
      setText(`spectate100P${index}`,Number(m[`player${index}_100`]||0));
      setText(`spectate140P${index}`,Number(m[`player${index}_140`]||0));
      setText(`spectate180P${index}`,Number(m[`player${index}_180`]||0));
      setText(`spectateCheckout${index}`,Number(m[`player${index}_high_checkout`]||0));
      $(`spectateStats${index}`)?.classList.remove('hidden');
    }
    const pentathlonStatKeys=['100P','140P','180P','Checkout','FastLeg'];
    function setPentathlonStatRow(slot,labels,values){
      pentathlonStatKeys.forEach((key,i)=>{
        setText('spectateLabel'+key+slot,labels[i]);
        setText('spectate'+key+slot,values[i]??'–');
      });
      $('spectateStats'+slot)?.classList.remove('hidden');
    }
    function renderPentathlonSpecial(p,c,i,number){
      const slot=i+1,used=number(c.used?.[i]),stats=c.specialStats?.[i];
      const hits=number(stats?.hits),misses=used===null||hits===null?null:Math.max(0,used-hits);
      const max=c.kind==='shanghai'?27:c.kind==='clock'?42:21;
      const clock=number(c.clockTarget?.[i]);
      const done=c.done?.[i]===true||p.status==='review'||used!==null&&used>=max||c.kind==='clock'&&clock===21;
      const half=['20','16','D7','14','T10','17','BULL 50'];
      const target=done?'FERDIG':c.kind==='clock'?(clock!==null&&clock>=1&&clock<=20?'D'+clock:'–'):used===null?'–':c.kind==='shanghai'?String(Math.floor(used/3)+1):half[Math.floor(used/3)]??'–';
      const points=number(c.pent?.[i]),rounds=used===null?null:Math.ceil(used/3);
      const perRound=points===null||rounds===null?null:rounds?points/rounds:0;
      setText('spectateCardAvg'+slot,perRound===null?'–':perRound.toFixed(2));
      setText('spectateMetricLabel'+slot,'P/R');
      if(c.kind==='shanghai'){
        setPentathlonStatRow(slot,['MÅL','S','D','T','SHANGHAI'],[target,number(stats?.singles),number(stats?.doubles),number(stats?.triples),number(stats?.shanghai)]);
      }else if(c.kind==='clock'){
        setPentathlonStatRow(slot,['MÅL','DOBLER','BOM','PILER IGJEN','BONUS'],[target,hits,misses,used===null?null:done?0:Math.max(0,42-used),clock===null||used===null?null:clock===21?Math.max(0,42-used):0]);
      }else{
        setPentathlonStatRow(slot,['MÅL','TREFF','BOM','HALVERINGER','SISTE RUNDE'],[target,hits,misses,number(stats?.halvings),number(stats?.lastRound)]);
      }
    }
    function renderPentathlon(m){
      const p=m.pentathlon,c=p?.current;
      const live=p?.status==='playing',finished=p?.status==='finished';
      const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
      const x01=!finished&&c?.kind==='x01';
      for(const i of [0,1]){
        const slot=i+1,stagePoints=number(c?.pent?.[i]),total=number(p?.total?.[i]);
        const score=finished?total:c?.kind==='x01'?number(c.remaining?.[i]):c?.kind==='half'?number(c.halfScores?.[i]):stagePoints;
        const running=total===null?null:live?(stagePoints===null?null:total+stagePoints):total;
        setText('spectateResult'+slot,score??'–');
        setText('spectateSub'+slot,running===null?'TOTAL –':running+' P TOTALT');
        setText('spectateDarts'+slot,number(c?.used?.[i])??'–');
        if(x01){
          const stats=c.x01Stats?.[i],darts=number(c.used?.[i]);
          const start=[501,501,1001,2001][p.stageIndex],remaining=number(c.remaining?.[i]);
          const avg=darts===0?0:darts&&Number.isFinite(start)&&remaining!==null?(start-remaining)*3/darts:null;
          setText('spectateCardAvg'+slot,avg===null?'–':avg.toFixed(2));
          setText('spectateMetricLabel'+slot,'AVG');
          setText('spectateSub'+slot,(stagePoints===null?'–':stagePoints)+' P ØVELSE · '+(running===null?'–':running)+' P TOTALT');
          setPentathlonStatRow(slot,['100+','140+','180','HØY UTG.','RASKESTE LEG'],[number(stats?.c100),number(stats?.c140),number(stats?.c180),number(stats?.checkout)||'–',number(stats?.checkout)>0&&darts?darts+' PILER':'–']);
        }else if(!finished&&['shanghai','clock','half'].includes(c?.kind)){
          setText('spectateSub'+slot,(stagePoints===null?'–':stagePoints)+' P ØVELSE · '+(running===null?'–':running)+' P TOTALT');
          renderPentathlonSpecial(p,c,i,number);
        }else{
          setText('spectateCardAvg'+slot,stagePoints??'–');
          setText('spectateMetricLabel'+slot,'ØVELSE P');
          $('spectateStats'+slot)?.classList.add('hidden');
        }
      }
      if(m.status==='playing')setText('spectateStatus',p?.status==='review'?'Øvelse fullført · Venter på neste':live?'Pågår':'Venter på Pentathlon-poeng');
    }
    function renderCricket(m){
      setText('spectateCricketPlayer1',names[m.player1_id]||'Spiller 1');setText('spectateCricketPlayer2',names[m.player2_id]||'Spiller 2');
      const c=m.cricket,targets=['20','19','18','17','16','15','B'];
      for(const i of [0,1]){
        const slot=i+1,stats=c?.players?.[i],points=m['player'+slot+'_score'],legs=m['player'+slot+'_legs'];
        setText('spectateResult'+slot,typeof points==='number'?points:'–');
        setText('spectateSub'+slot,typeof legs==='number'?legs+' LEGS':'– LEGS');
        setText('spectateDarts'+slot,typeof stats?.rounds==='number'?stats.rounds*3:'–');
        setText('spectateMetricLabel'+slot,'MPR');
        setText('spectateCardAvg'+slot,typeof stats?.mpr==='number'?stats.mpr.toFixed(2):'–');
        $('spectateStats'+slot)?.classList.add('hidden');
      }
      for(const key of targets){
        const a=c?.players?.[0]?.marks?.[key],b=c?.players?.[1]?.marks?.[key];
        $('spectateCricketTarget'+key)?.classList.toggle('both-closed',a===3&&b===3);
        for(const [i,marks] of [[0,a],[1,b]]){
          const cell=$('spectateCricketMark'+(i+1)+key);if(!cell)continue;
          const before=c?.players?.[i]?.closureBefore?.[key];
          const kind=marks===3?(before===1?'slash-circle':before===2?'cross-circle':'circle'):marks===2?'cross':marks===1?'slash':'empty';
          // Only fixed glyph names from validated numeric marks; no arbitrary markup.
          cell.innerHTML=typeof marks==='number'?(window.DartArenaCricketMarkHistory?.render?.(kind)??(marks===3?'◯':marks===2?'×':marks===1?'╱':'–')):'–';
          cell.classList.toggle('closed',marks===3);
          cell.setAttribute('aria-label',typeof marks==='number'?String(marks)+' treff':'Ukjent');
        }
      }
    }
    function render(){
      if(!match)return;
      const p1=names[match.player1_id]||'Spiller 1',p2=names[match.player2_id]||'Spiller 2';
      setText('spectateTitle',`${p1} vs ${p2}`);
      setText('spectateName1',p1);setText('spectateName2',p2);
      setText('spectatePlayer1',p1);setText('spectatePlayer2',p2);
      setText('spectateGame',gameLabel(match));
      setText('spectateFormat',(match.is_warmup?'Oppvarming • ':'')+formatLabel(match));
      setText('spectateStatus',match.status==='playing'?(match.is_warmup?'Pågår • Oppvarming':'Pågår'):match.status==='finished'?'Ferdig':'Avbrutt');

      $('spectateCricketBoard')?.classList.toggle('hidden',match.game_variant!=='cricket');
      if(match.game_variant==='cricket'){
        renderCricket(match);
      }else if(match.game_variant==='pentathlon'){
        renderPentathlon(match);
      }else if(isX01(match)){
        setText('spectateResult1',Number(match.player1_score||0));
        setText('spectateResult2',Number(match.player2_score||0));
        setText('spectateSub1',`${Number(match.player1_legs||0)} LEGS`);
        setText('spectateSub2',`${Number(match.player2_legs||0)} LEGS`);
        setX01Stats(1,match);setX01Stats(2,match);
      }else if(match.game_variant==='jdc'){
        setText('spectateResult1',Number(match.player1_score||0));
        setText('spectateResult2',Number(match.player2_score||0));
        setText('spectateSub1','POENG');setText('spectateSub2','POENG');
        $('spectateStats1')?.classList.add('hidden');$('spectateStats2')?.classList.add('hidden');
      }else{
        setText('spectateResult1',Number(match.player1_legs||0));
        setText('spectateResult2',Number(match.player2_legs||0));
        setText('spectateSub1','LEGS');setText('spectateSub2','LEGS');
        $('spectateStats1')?.classList.add('hidden');$('spectateStats2')?.classList.add('hidden');
      }

      hardMuteVideo($('spectateVideo1'));hardMuteVideo($('spectateVideo2'));
      if(!supportsVideo(match)){
        [$('spectatePlaceholder1'),$('spectatePlaceholder2')].forEach(el=>{if(el){el.textContent='Live video er foreløpig ikke koblet til denne spilltypen.';el.classList.remove('hidden')}});
      }
      const throwing=match.status!=='playing'?null:match.game_variant==='pentathlon'?(match.pentathlon?.status==='playing'?(match.pentathlon.current?.turn===0?match.player1_id:match.pentathlon.current?.turn===1?match.player2_id:null):null):match.turn_player_id;
      for(const [index,id] of [[1,match.player1_id],[2,match.player2_id]]){
        $('spectatePlayerCard'+index)?.classList.toggle('active',throwing===id);
        $('spectateVideoCard'+index)?.classList.toggle('active-turn',throwing===id);
      }
      if(!['pentathlon','cricket'].includes(match.game_variant)){
        window.DartArenaSpectatorScorecard?.sync(match,fxVisits,{mode:'spectate'});
        window.DartArenaSpectatorFX?.snapshot(match);
      }
      window.DartArenaSpectateRolePolish?.apply?.(p1,p2);
    }
    function stopVideo(){clearInterval(mediaRequestTimer);mediaRequestTimer=null;mediaSubscribed=false;mediaRequestCount=0;mediaAttempts.clear();clients.forEach(c=>{try{c.close()}catch{}});clients.clear();publications.clear();if(channel){db.removeChannel(channel).catch(()=>{});channel=null}}
    function blockPrivate(){match=null;stopVideo();setText('spectateTitle','Kampen finnes ikke eller er ikke offentlig live');document.querySelectorAll('.spectate-grid,.spectate-meta,#spectateCricketBoard').forEach(el=>el.style.display='none')}
    async function refresh(){
      if(!matchId){setText('spectateTitle','Mangler kamp-ID');return false}
      const [{data,error},{data:fxData,error:fxError}]=await Promise.all([
        db.rpc('get_spectate_match',{p_match_id:matchId}),
        db.rpc('get_spectate_fx_state',{p_match_id:matchId})
      ]);
      if(error){console.error('Spectate match load failed',error);setText('spectateTitle',`Kunne ikke laste kampen • ${error.code||'RPC-feil'}`);return false}
      if(fxError)console.warn('Spectator FX state unavailable',fxError);
      const base=Array.isArray(data)?data[0]:data;
      const m=base?{...base,...(fxError?{}:fxData||{})}:null;
      if(!m){blockPrivate();return false}
      match=m;
      names={[m.player1_id]:m.player1_name||'Spiller 1',[m.player2_id]:m.player2_name||'Spiller 2'};
      document.querySelectorAll('.spectate-grid,.spectate-meta,#spectateCricketBoard').forEach(el=>el.style.removeProperty('display'));
      render();
      return true;
    }
    async function subscribePlayer(playerId,pub){
      if(!supportsVideo(match)||!playerId||!pub?.sessionId||!window.DartArenaSecureSFU||!window.DARTARENA_SFU)return;
      const index=playerId===match.player1_id?1:playerId===match.player2_id?2:0;if(!index)return;
      const old=publications.get(playerId);if(old===pub.sessionId)return;
      // The secure publisher uses the fixed camera track name. Spectators are muted.
      if(!Array.isArray(pub.tracks)||!pub.tracks.includes('camera'))return;
      const prior=mediaAttempts.get(playerId);
      const attempts=prior?.sessionId===pub.sessionId?prior.count:0;
      if(attempts>=3)return;
      const attempt={sessionId:pub.sessionId,count:attempts+1,pub,startedAt:Date.now(),firstFrame:false};
      mediaAttempts.set(playerId,attempt);
      console.debug('[SPECTATE VIDEO] camera',index,'subscribe attempt',attempt.count);
      publications.set(playerId,pub.sessionId);
      try{clients.get(playerId)?.close()}catch{}

      const client=new window.DartArenaSecureSFU(window.DARTARENA_SFU.secureWorkerUrl,{kind:'match',id:matchId},db);clients.set(playerId,client);
      const video=$(`spectateVideo${index}`),placeholder=$(`spectatePlaceholder${index}`);video.srcObject=new MediaStream();hardMuteVideo(video);
      if(placeholder){placeholder.textContent='Kobler til kamera…';placeholder.classList.remove('hidden');}
      try{
        await client.subscribe({...pub,tracks:['camera']},async event=>{
          if(leaving||clients.get(playerId)!==client)return;
          let rs=video.srcObject;if(!(rs instanceof MediaStream)){rs=new MediaStream();video.srcObject=rs}
          const tracks=event.streams?.[0]?.getTracks?.()||[event.track];
          tracks.forEach(track=>{
            if(!track)return;
            if(track.kind==='audio'){
              track.enabled=false;
              return;
            }
            if(track.kind==='video'&&!rs.getTracks().some(t=>t.id===track.id))rs.addTrack(track);
          });
          hardMuteVideo(video);await video.play().catch(()=>{});
          if(clients.get(playerId)===client)markFirstFrame(playerId,index);
        });
        if(clients.get(playerId)===client)console.debug('[SPECTATE VIDEO] camera',index,'negotiated',Date.now()-attempt.startedAt,'ms');
      }catch(e){
        console.warn('Spectator subscribe failed',e);
        if(clients.get(playerId)===client){clients.delete(playerId);publications.delete(playerId);try{client.close()}catch{}}
      }
    }
    function markFirstFrame(playerId,index){
      const attempt=mediaAttempts.get(playerId);
      const video=$(`spectateVideo${index}`);
      if(!attempt||attempt.firstFrame||!video||video.readyState<2||!(video.videoWidth>0))return;
      if(!video.srcObject?.getVideoTracks?.().some(t=>t.readyState==='live'&&!t.muted))return;
      attempt.firstFrame=true;
      $(`spectatePlaceholder${index}`)?.classList.add('hidden');
      console.debug('[SPECTATE VIDEO] camera',index,'first frame',Date.now()-attempt.startedAt,'ms');
    }
    function checkStalledMedia(){
      if(leaving||match?.status!=='playing')return;
      for(const [index,playerId] of [[1,match.player1_id],[2,match.player2_id]]){
        const attempt=mediaAttempts.get(playerId),client=clients.get(playerId);
        if(!attempt||!client)continue;
        markFirstFrame(playerId,index);
        if(attempt.firstFrame||Date.now()-attempt.startedAt<12000)continue;
        // Do not recycle an already working camera, or retry beyond three attempts.
        if(attempt.count>=3){
          if(!attempt.reported){attempt.reported=true;console.warn('[SPECTATE VIDEO] camera',index,'no first frame after three attempts');}
          const placeholder=$(`spectatePlaceholder${index}`);
          if(placeholder)placeholder.textContent='Venter fortsatt på kamera…';
          continue;
        }
        console.debug('[SPECTATE VIDEO] camera',index,'first-frame timeout; retry');
        clients.delete(playerId);publications.delete(playerId);try{client.close()}catch{}
        void subscribePlayer(playerId,attempt.pub);
      }
    }
    async function pollFxVisits(){
      if(!fxStarted||fxPolling||leaving||document.hidden||!isX01(match))return;
      fxPolling=true;
      try{
        const {data,error}=await db.rpc('get_spectate_fx_visits',{p_match_id:matchId});
        if(error)throw error;
        if(!leaving){
          fxVisits=Array.isArray(data)?data:[];
          window.DartArenaSpectatorScorecard?.sync(match,fxVisits,{mode:'spectate'});
          window.DartArenaSpectatorFX?.visits(fxVisits);
        }
      }catch(error){console.warn('Spectator FX visit refresh unavailable',error)}
      finally{fxPolling=false}
    }
    async function setupFx(){
      if(fxStarted||!match||!isX01(match)||!window.DartArenaSpectatorFX)return;
      fxStarted=true;
      // Baseline only: previous visits must never animate on join.
      await pollFxVisits();
      if(leaving)return;
      // Ordinary spectators cannot read the raw match_throws table. Poll the
      // restricted, read-only RPC without opening another Realtime socket.
      fxTimer=setInterval(pollFxVisits,2000);
    }
    async function requestMissingMedia(){
      if(leaving||!mediaSubscribed||!channel||match?.status!=='playing')return;
      checkStalledMedia();
      if(mediaRequestCount>=8)return;
      // A known publication is either negotiating or connected. Do not replace it.
      if([match.player1_id,match.player2_id].every(id=>publications.has(id)))return;
      mediaRequestCount++;
      await channel.send({type:'broadcast',event:'spectator-request',payload:{from:'spectator'}}).catch(()=>{});
    }
    async function setupVideo(){
      if(!supportsVideo(match)||channel)return;
      channel=db.channel(`match-spectator-media-${matchId}`)
        .on('broadcast',{event:'spectator-publication'},({payload})=>{if(payload?.from&&payload?.publication)subscribePlayer(payload.from,payload.publication)})
        .subscribe(async status=>{
          mediaSubscribed=status==='SUBSCRIBED';
          if(!mediaSubscribed)return;
          mediaRequestCount=0;
          await requestMissingMedia();
        });
      clearInterval(mediaRequestTimer);
      mediaRequestTimer=setInterval(requestMissingMedia,2500);
    }
    async function boot(){
      const{data:{session},error}=await db.auth.getSession();
      if(error){setText('spectateTitle','Kunne ikke lese innlogging');return}
      if(!session){setText('spectateTitle','Du må være innlogget');return}
      hardMuteVideo($('spectateVideo1'));hardMuteVideo($('spectateVideo2'));
      const allowed=await refresh();if(!allowed)return;
      // This viewer always uses authenticated SFU; no mode lookup is necessary.
      await setupVideo();
      await setupFx();
      timer=setInterval(async()=>{
        const ok=await refresh();
        if(ok){if(!channel)await setupVideo();if(!fxStarted)await setupFx()}
      },1500);
    }
    function cleanup(){
      leaving=true;clearInterval(timer);clearInterval(fxTimer);stopVideo();
      window.DartArenaSpectatorFX?.destroy();
    }
    window.addEventListener('pagehide',cleanup,{once:true});
    await boot();
  }

  start().catch(e=>{
    console.error('Spectate fatal startup error',e);
    const t=document.getElementById('spectateTitle');
    if(t)t.textContent=`Spectate-feil • ${e?.name||'ukjent feil'}`;
  });
})();