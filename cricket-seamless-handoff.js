/* Cricket make-before-break: enabled by default in production.
 * Explicit cricketSeamlessDev=0 disables it for rollback testing; dev hosts
 * still require cricketSeamlessDev=1. Legacy Cricket remains the fallback. */
(()=>{
 const flag=new URLSearchParams(location.search).get('cricketSeamlessDev');
 const enabled=flag==='1'||(location.hostname==='sotkajervi.github.io'&&flag!=='0');
 if(!enabled)return;
 let entering=false;
 const load=src=>new Promise((ok,fail)=>{const el=document.createElement('script');el.src=src;el.async=false;el.onload=ok;el.onerror=()=>fail(Error('Could not load '+src));document.body.appendChild(el)});
 window.DartArenaCricketSamePage={async enter({liveMatchId}={}){
  if(entering)return true;
  const state=window.DartArenaChallengeRoomState;
  const client=state?.client?.(),me=state?.user?.();
  if(!client||!me||!liveMatchId)return false;
  const {data:match,error}=await client.from('matches').select('id,game_variant,player1_id,player2_id,status').eq('id',liveMatchId).maybeSingle();
  if(error||!match||match.game_variant!=='cricket'||!['playing','live'].includes(match.status)||![match.player1_id,match.player2_id].includes(me))return false;
  entering=true;let released=false;
  try{
   const host=window.DartArenaCricketSceneHost;
   if(!host)throw Error('Cricket scene unavailable');
   await host.prepare();await host.enter();
   if(!window.DartArenaCaptureHandoff?.transfer?.(state.stream()))throw Error('Capture transfer failed');
   window.DartArenaTransferredMediaOwnership=state.takeMediaOwnership?.()||null;
   await load('cricket-mark-history.js?v=20261125-mark-sync1');
   await load('cricket-correction-dialog.js?v=20261130-correction1');
   if(!window.DartArenaProfileLink?.resolve)await load('profile-name-link.js?v=20261127-displaynames1');
   await load('cricket-seamless-bundle.js?v=20261201-displaynames1');
   await window.DartArenaBootCricketSeamless(liveMatchId);
   await load('match-microphone.js?v=20261201-mic1');
   await load('cricket-leg-starter.js?v=20261104-starter-badge1');
   // Bind the existing DartArena confirmation dialog to Cricket cancellation.
   await load('dartarena-dialog.js?v=20261002-dialog1');
   await load('cricket-seamless-cancel.js?v=20261104-confirm-rpc1');
   // Same cancellation notification as ordinary Cricket, missing from seamless room.
   await load('cancelled-match-modal.js?v=20261104-cricket-notice1');
   // Apply the same Cricket TV docking layout used by ordinary cricket.html.
   // Load after the Cricket board exists, before SFU attaches its live tracks.
   await load('opponent-focus.js?v=20261105-cricket-pip1');
   await load('cricket-status-align.js?v=20261104-stable-video-height1');
   await load('cricket-sfu-media.js?v=20261201-cricket-rejoin1');
   await load('shared-results.js?v=20261125-stat-align1');
   await load('post-match-media-lifecycle.js?v=20261104-shared-auth1');
   const deadline=Date.now()+15000;
   while(!window.DartArenaMatchMedia?.readyForHandoff?.()){
    if(Date.now()>deadline)throw Error('Cricket video handoff timeout');
    await new Promise(r=>setTimeout(r,250));
   }
   if(!window.DartArenaHandoffBarrier?.wait)throw Error('Handoff barrier unavailable');
   await window.DartArenaHandoffBarrier.wait({client,matchId:liveMatchId,me,opponent:me===match.player1_id?match.player2_id:match.player1_id});
   state.releaseForHandoff?.();released=true;
   // Spectator-only listeners start after the player transport has completed.
   // The shared broadcaster reuses publicationInfo; no extra camera publisher.
   void load('spectator-presence.js?v=20261104-shared-auth1').catch(error=>console.warn('[Cricket viewers]',error));
   void load('match-spectator-broadcast.js?v=20261130-pentaspectate1').catch(error=>console.warn('[Cricket spectator video]',error));
   window.DartArenaMediaTrace?.mark('CRICKET_HANDOFF_SUCCESS',{matchId:liveMatchId.slice(0,8)});
   return true;
  }catch(err){
   console.error('[CRICKET HANDOFF] using original Cricket page',err);
   window.DartArenaMediaTrace?.mark('CRICKET_HANDOFF_FAILED',String(err?.message||err));
   if(!released)window.DartArenaCaptureHandoff?.discard?.();
   location.replace('cricket.html?id='+encodeURIComponent(liveMatchId));
   return true;
  }
 }};
})();