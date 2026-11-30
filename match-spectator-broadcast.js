// Publish each player's local camera to Cloudflare SFU only when a spectator is present.
(()=>{
  const params=new URLSearchParams(location.search),liveMatchId=window.DartArenaMatchEngineState?.matchId?.()||params.get('id');
  if(!liveMatchId||!window.supabase)return;
  const engine=()=>window.DartArenaMatchEngineState;
  const currentProfile=()=>engine()?.profile?.()||(typeof profile!=='undefined'?profile:null);
  const currentMatch=()=>engine()?.match?.()||(typeof m!=='undefined'?m:null);
  const currentStream=()=>engine()?.stream?.()||(typeof stream!=='undefined'?stream:null);
  const client=(engine()?.client?.()||window.DartArenaSupabaseClient||window.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK'));
  let sfu=null,publication=null,publishedTrackId=null,ch=null,heartbeat=null,viewerWatch=null,publishing=false,stopped=false,spectatorRequested=false;

  async function announce(){
    const p=currentProfile();
    if(!ch||!publication||!p?.id)return;
    await ch.send({type:'broadcast',event:'spectator-publication',payload:{from:p.id,publication}}).catch(()=>{});
  }

  async function publishIfReady(){
    // Secure SFU: reuse the player's existing authenticated match publication.
    // Never publish a second camera stream through the unsecured legacy gateway.
    const selected=await window.DartArenaMediaMode?.getMode?.();
    // Same-page Pentathlon owns an SFU publication even in the legacy selection.
    // Wait for that publication instead of allocating another publisher.
    if(selected==='sfu'||currentMatch()?.game_variant==='pentathlon'||typeof window.DartArenaMatchMedia?.publicationInfo==='function'){
      if(stopped||!spectatorRequested)return;
      const info=window.DartArenaMatchMedia?.publicationInfo?.();
      if(info?.sessionId&&info.tracks?.includes('camera')){
        publication=info;
        await announce();
      }
      return;
    }
    if(stopped||!spectatorRequested||publishing||!window.DartArenaSecureSFU||!window.DARTARENA_SFU)return;
    const capture=currentStream();
    if(!currentProfile()?.id||!currentMatch()?.id||!capture?.active)return;
    const video=capture.getVideoTracks().find(t=>t.readyState==='live');
    if(!video)return;
    if(publication&&publishedTrackId===video.id){await announce();return}
    publishing=true;
    try{
      sfu?.close();
      sfu=new window.DartArenaSecureSFU(window.DARTARENA_SFU.secureWorkerUrl,{kind:'match',id:liveMatchId},client);
      publication=await sfu.publish(new MediaStream([video]));
      publishedTrackId=video.id;
      await announce();
    }catch(e){
      console.error('Spectator video publish failed',e);
      publication=null;
      publishedTrackId=null;
    }finally{
      publishing=false;
    }
  }

  function armSpectatorPublishing(){
    if(stopped)return;
    spectatorRequested=true;
    publishIfReady();
    if(!heartbeat)heartbeat=setInterval(publishIfReady,2500);
  }

  async function boot(){
    ch=client.channel(`match-spectator-media-${liveMatchId}`)
      .on('broadcast',{event:'spectator-request'},armSpectatorPublishing)
      .subscribe();

    // Also observe the existing Presence counter. This covers the tiny race where
    // a spectator requests video before this media channel has finished subscribing.
    viewerWatch=setInterval(()=>{
      const viewers=Number(document.getElementById('viewerCountNumber')?.textContent||0);
      if(viewers>0)armSpectatorPublishing();
    },1000);
  }

  function cleanup(){
    stopped=true;
    clearInterval(heartbeat);
    clearInterval(viewerWatch);
    heartbeat=null;
    viewerWatch=null;
    try{sfu?.close()}catch{}
    sfu=null;
    publication=null;
    try{if(ch)client.removeChannel(ch)}catch{}
    ch=null;
  }

  window.addEventListener('pagehide',cleanup);
  boot();
})();
