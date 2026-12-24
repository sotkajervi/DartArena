(()=>{
  const matchId=new URLSearchParams(location.search).get('id');
  if(!matchId||!window.supabase)return;
  const db=window.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK');
  const loadScript=src=>new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=reject;document.body.appendChild(s)});
  (async()=>{
    const{data:{session}}=await db.auth.getSession();if(!session)return location.replace('./');
    const{data:m,error}=await db.from('matches').select('game_variant,game_config').eq('id',matchId).single();
    if(error||!m||m.game_variant!=='half_it')return location.replace('./');
    const mode=m.game_config?.half_it_mode==='standard'?'standard':'dartcounter';
    if(mode==='standard'){
      document.body.dataset.halfItMode='standard';
      await loadScript('sfu-config.js?v=20261006-device2');
      await loadScript('sfu-client-secure.js?v=20261128-rollback1');
      await loadScript('half-it-standard.js?v=20261212-source4-guard2');
      await loadScript('match-media-telemetry.js?v=20261002-peer3');
      await loadScript('half-it-standard-41-buttons.js?v=20261125-starter41');
      await loadScript('role-visuals.js?v=20261002-matchrooms1');
      await loadScript('match-room-polish.js?v=20261002-matchrooms2');
      await loadScript('half-it-round-correction.js?v=20261209-seer1');
    await loadScript('half-it-leg-break.js?v=20261125-leg-popup1');
    await loadScript('seer-online-games.js?v=20261217-emptyrevision1-scorev2all1-diag1-start2-resume1');
    await loadScript('seer-half-it.js?v=20261209-seer1');
      return;
    }
    document.body.dataset.halfItMode='dartcounter';
    await loadScript('sfu-config.js?v=20261006-device2');
    await loadScript('sfu-client-secure.js?v=20261128-rollback1');
    await loadScript('half-it.js?v=20261212-source3-guard2');
    await loadScript('one-to-one-media.js?v=20261212-source3');
    await loadScript('match-media-telemetry.js?v=20261002-peer3');
    await loadScript('half-it-multileg.js?v=20261125-single-result1');
    await loadScript('half-it-exact-choice.js?v=20261125-enter-autofill1');
    await loadScript('half-it-ui.js?v=20260929-halfit3');
    await loadScript('role-visuals.js?v=20261002-matchrooms1');
    await loadScript('match-room-polish.js?v=20261002-matchrooms2');
    await loadScript('match-controls.js?v=20261201-mic-sidebar1');
    await loadScript('half-it-round-correction.js?v=20261209-seer1');
    await loadScript('half-it-leg-break.js?v=20261125-leg-popup1');
    await loadScript('seer-online-games.js?v=20261217-emptyrevision1-scorev2all1-diag1-start2-resume1');
    await loadScript('seer-half-it.js?v=20261209-seer1');
  })().catch(e=>{const m=document.getElementById('matchMessage');if(m)m.textContent=e?.message||'Kunne ikke laste Half-It.';console.error(e)});
})();
