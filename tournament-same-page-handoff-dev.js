/* Opt-in development handoff: same document, real scoring engine.
 * Usage: tournament-match-room.html?id=...&samePageDev=1
 * The existing production transition stays unchanged without that flag.
 */
(()=>{
 'use strict';
 // Explicit opt-in on the isolated test deployment only.
 // Production tournament rooms retain the original navigation.
 if(new URLSearchParams(location.search).get('samePageDev')!=='1')return;
 if(!['dartarena-test.pages.dev','sotkajervi.github.io'].includes(location.hostname)){
   console.warn('[DartArena] Same-page handoff is limited to the test deployment.');
   return;
 }
 if(window.DartArenaTournamentHandoff)return;
 let entering=false;
 function script(src){
   return new Promise((resolve,reject)=>{
     const el=document.createElement('script');
     el.src=src;el.async=false;
     el.onload=resolve;
     el.onerror=()=>reject(new Error('Kunne ikke laste '+src));
     document.body.appendChild(el);
   });
 }
 window.DartArenaTournamentHandoff={
   async enter({liveMatchId,tournamentMatchId,transferCapture,releaseWaitingRoom}={}){
     if(entering)return true;
     if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(liveMatchId||''))return false;
     const state=window.DartArenaTournamentRoomState;
     const client=state?.client?.();
     if(!client||!state?.userId?.())return false;
     // Validate match membership before taking ownership of media.
     const {data:match,error}=await client.from('matches')
       .select('id,player1_id,player2_id,status')
       .eq('id',liveMatchId).single();
     if(error||!match||!['playing','live'].includes(match.status)||
        ![match.player1_id,match.player2_id].includes(state.userId()))return false;
     entering=true;
     window.DartArenaMediaTrace?.mark('HANDOFF_BEGIN',{kind:'tournament',liveMatchId:String(liveMatchId).slice(0,8)});
     let released=false;
     try{
       const host=window.DartArenaMatchSceneHost;
       if(!host)throw Error('Kamp-scene er ikke lastet');
       await host.prepare();
       window.DartArenaMediaTrace?.mark('MATCH_SCENE_PREPARED');
       // No second document or iframe. The same video nodes are moved into place.
       await host.enter();
       window.DartArenaMediaTrace?.mark('MATCH_SCENE_VISIBLE');
       document.body.classList.add('match-page');
       document.body.classList.remove('da-prematch-active');
       // Stage the same local tracks while the waiting room remains connected.
       // Only the match engine may claim this capture.
       if(typeof transferCapture!=='function'||!transferCapture()){
         throw Error('Kamerastrømmen kunne ikke overføres');
       }
       // Keep the processor alive after the waiting-room engine releases media.
       window.DartArenaTransferredMediaOwnership=
         window.DartArenaTournamentMediaOwnership?.take?.()||null;
       // match.js is now safe to load: tournament engine is IIFE scoped.
       // The match page owns the new authenticated SFU session.
       await script('match-preferred-media.js?v=20261031-owner1');
       await script('match.js?v=20261215-camdiag1-x01rev1');
       if(typeof window.DartArenaBootLiveMatch!=='function')throw Error('Kampmotor mangler');
       await window.DartArenaBootLiveMatch(liveMatchId);
       window.DartArenaMediaTrace?.mark('MATCH_ENGINE_BOOTED');
       // Load the existing match modules only after the room is released and
       // scoring has an authenticated live-match ID. Reuse scripts already on
       // the tournament page instead of initializing duplicate media listeners.
       const modules=[
         'fx-live.js?v=20261125-score-roll1',
         'fx-match-bridge.js?v=20261125-score-roll1',
         'match-media-router.js?v=20261216-readyretry1',
         'match-controls.js?v=20261201-mic-sidebar1',
         'match-microphone.js?v=20261201-mic-sidebar1',
         'opponent-focus.js?v=20261026-owncam-pip1',
         'dartarena-dialog.js?v=20261027-correction2',
         'cancelled-match-modal.js?v=20261103-tournament-return3',
         'throw-log.js?v=20261125-score-roll1-warmthrow1',
         'manual-darts.js?v=20261215-dartbydart1',
         'set-engine.js?v=20261215-dartbydart1-emptybust1-x01rev1-legguard1-guard2',
         'x01-leg-starter-marker.js?v=20261125-live-starter1',
         'checkout-engine.js?v=20261121-score-sync1',
         'secure-match-cancel.js?v=20261201-lobby-isolation1',
         'x01-stats.js?v=20260929-first9a',
         'match-room-polish.js?v=20261002-matchrooms2',
         'result-screenshot.js?v=20261023-shareheat1',
         'live-avg.js?v=20261102-live-id-fix3',
         'stats-engine.js?v=20261109-tournament-return1',
         'tournament-match-sync.js?v=20261103-cancel-tab-fix1',
         'match-media-telemetry.js?v=20261121-telemetry10s1',
         'ui-feedback.js?v=20260930-cam2',
         'shared-results.js?v=20261102-finish-liveid5',
         'chicago-flow.js?v=20261006-chicago5-guard2',
         'x01-result-leg-details.js?v=20261102-live-id-fix3',
         'mobile-x01-keypad.js?v=20261025-mobile1-emptybust1',
         'post-match-media-lifecycle.js?v=20261112-postmatch60m1'
       ];
       window.DartArenaMediaTrace?.mark('MATCH_MODULES_LOADING',{count:modules.length});
       for(const src of modules){
         const path=src.split('?')[0];
         if([...document.scripts].some(el=>el.src&&new URL(el.src).pathname.endsWith('/'+path)))continue;
         await script(src);
       }
       // Do not cut the waiting-room transport until both a new publication
       // and a live subscribed opponent video are visible in the match session.
       window.DartArenaMediaTrace?.mark('HANDOFF_WAIT_NEW_SFU');
       const deadline=Date.now()+15000;
       while(!window.DartArenaMatchMedia?.readyForHandoff?.()){
         if(Date.now()>deadline)throw Error('Kampvideo ble ikke klar før overgang');
         await new Promise(resolve=>setTimeout(resolve,250));
       }
       window.DartArenaMediaTrace?.mark('HANDOFF_NEW_SFU_READY');
       // Make-before-break must be mutual: a faster player must not close
       // their waiting-room SFU while the opponent is still preparing match SFU.
       if(!window.DartArenaHandoffBarrier?.wait)throw Error('Both-player media barrier is not loaded');
       await window.DartArenaHandoffBarrier.wait({
         client,matchId:liveMatchId,me:state.userId(),
         opponent:match.player1_id===state.userId()?match.player2_id:match.player1_id
       });
       window.DartArenaMediaTrace?.mark('HANDOFF_RELEASING_OLD_MEDIA');
       releaseWaitingRoom?.();
       released=true;
       window.DartArenaMediaTrace?.mark('HANDOFF_SUCCESS');
       // Supplementary spectator services must not block or restart a
       // playable tournament match. Both players' media is already ready.
       void (async()=>{
         // Heatmaps are optional: keep the match and media alive even if a
         // dependency fails to load. Use the same versions as match.html.
         try{
           for(const src of ['autozoom/heatmap-math.js?v=20261023-final2','online-heatmap-chart.js?v=20261125-weighted1','heatmap-storage.js?v=20261125-persistent2','online-heatmap-result.js?v=20261216-turnsource1']){
             const path=src.split('?')[0];
             if([...document.scripts].some(el=>el.src&&new URL(el.src).pathname.endsWith('/'+path)))continue;
             try{await script(src)}catch(error){
               window.DartArenaMediaTrace?.mark('HANDOFF_OPTIONAL_MODULE_FAILED',{src,message:error?.message||String(error)});
               throw error;
             }
           }
         }catch(error){console.warn('[match heatmap module]',error)}
         for(const src of ['spectator-presence.js?v=20261102-live-id-fix3','match-spectator-broadcast.js?v=20261127-secureonly1']){
           const path=src.split('?')[0];
           if([...document.scripts].some(el=>el.src&&new URL(el.src).pathname.endsWith('/'+path)))continue;
           try{await script(src)}catch(error){
             window.DartArenaMediaTrace?.mark('HANDOFF_OPTIONAL_MODULE_FAILED',{src,message:error?.message||String(error)});
             console.warn('[tournament spectator module]',error);
           }
         }
       })();
       return true;
     }catch(err){
       window.DartArenaMediaTrace?.mark('HANDOFF_FAILED',err?.message||String(err));
       console.error('[same-page match handoff]',err);
       // Scoring may already have booted, so a clean navigation is safer
       // than trying to resume the old room with two engines active.
       if(!released)window.DartArenaCaptureHandoff?.discard?.();
       // After transport teardown, never revive the old SFU room.
       // Navigate only as a recovery path, not as a second active connection.
       const url=new URL('match.html',location.href);
       url.searchParams.set('id',liveMatchId);
       url.searchParams.set('tournamentMatch',tournamentMatchId);
       url.searchParams.set('mediaRecovery','sfu');
       window.DartArenaMediaTrace?.mark('HANDOFF_FALLBACK_NAVIGATION');
       location.replace(url.href);
       return true;
     }
   }
 };
})();