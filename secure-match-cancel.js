(()=>{
  if(window.__dartArenaSecureCancel)return;
  window.__dartArenaSecureCancel=true;

  let dialogPromise=null;
  function ensureDialog(){
    if(window.DartArenaDialog)return Promise.resolve(window.DartArenaDialog);
    if(dialogPromise)return dialogPromise;
    dialogPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='dartarena-dialog.js?v=20261002-dialog1';
      script.onload=()=>resolve(window.DartArenaDialog);
      script.onerror=()=>reject(new Error('Kunne ikke laste DartArena-dialog.'));
      document.head.appendChild(script);
    });
    return dialogPromise;
  }
  ensureDialog().catch(()=>{});

  const brand=document.querySelector('header .brand');
  if(brand&&brand.dataset.homeLinkReady!=='1'){
    brand.dataset.homeLinkReady='1';
    brand.setAttribute('role','link');
    brand.setAttribute('tabindex','0');
    brand.setAttribute('aria-label','Til hovedlobby');
    brand.setAttribute('title','Til hovedlobby');
    brand.style.cursor='pointer';
    const goHome=()=>{location.href='./'};
    brand.addEventListener('click',goHome);
    brand.addEventListener('keydown',event=>{
      if(event.key==='Enter'||event.key===' '){event.preventDefault();goHome()}
    });
  }

  const params=new URLSearchParams(location.search);
  const inTournamentRoom=location.pathname.endsWith('/tournament-match-room')||location.pathname.endsWith('/tournament-match-room.html');
  const inChallengeRoom=location.pathname.endsWith('/room')||location.pathname.endsWith('/room.html');
  const isTournament=()=>params.has('tournamentMatch')||(inTournamentRoom&&params.get('samePageDev')==='1');
  const isChallengeHandoff=()=>!!(inChallengeRoom&&params.get('challengeSeamlessDev')==='1');

  function installCloseGuard(){
    const close=document.getElementById('closeMatchBtn');
    const cancel=document.getElementById('cancelMatchBtn');
    if(!close||close.dataset.dartArenaCloseGuard==='1')return !!close;
    close.dataset.dartArenaCloseGuard='1';
    if(!isTournament()&&!isChallengeHandoff())close.textContent='Åpne lobby i ny fane';
    close.addEventListener('click',async event=>{
      const tournamentRoom=isTournament()||isChallengeHandoff();
      // Preserve the tournament room's existing close behavior.
      if(tournamentRoom&&(!cancel||cancel.classList.contains('hidden')))return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if(!tournamentRoom){
        // This runs directly on the player's click: no async popup blocking.
        // A named lobby tab may now contain this or another live match.
        // Never target an existing tab from this action.
        const lobbyTab=window.open('./','_blank');
        if(lobbyTab){
          try{lobbyTab.opener=null;lobbyTab.focus()}catch{}
        }else alert('Nettleseren blokkerte lobbyfanen. Tillat popup-vinduer for DartArena.');
        return;
      }
      const dialog=await ensureDialog().catch(()=>null);
      const ok=dialog
        ?await dialog.confirm('Kampen pågår fortsatt.\n\nVil du lukke kampfanen uten å avbryte kampen?',{title:'Lukk kampfane?',tone:'warning',confirmText:'Lukk kampfane'})
        :confirm('Kampen pågår fortsatt. Lukk kampfanen?');
      if(ok)window.close();
    },true);
    return true;
  }
  if(!installCloseGuard()){
    const closeTimer=setInterval(()=>{if(installCloseGuard())clearInterval(closeTimer)},80);
    setTimeout(()=>clearInterval(closeTimer),10000);
  }

  // Tournament matches have their own RPC that resets the bracket match for restart.
  if(isTournament())return;
  const matchId=window.DartArenaMatchEngineState?.matchId?.()||params.get('id');
  if(!matchId)return;

  const install=()=>{
    const button=document.getElementById('cancelMatchBtn');
    if(!button||!window.supabase)return false;
    if(button.dataset.secureCancel==='1')return true;
    button.dataset.secureCancel='1';

    const db=(window.DartArenaSupabaseClient||window.supabase.createClient(
      'https://jqpxlbhwvskhjbqrbidk.supabase.co',
      'sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK'
    ));
    let busy=false;

    button.addEventListener('click',async event=>{
      event.preventDefault();
      event.stopImmediatePropagation();
      if(busy)return;
      const dialog=await ensureDialog().catch(()=>null);
      const ok=dialog
        ?await dialog.confirm('Vil du avbryte kampen?\n\nKampen avsluttes for begge spillere.',{title:'Avbryt kamp',tone:'danger',confirmText:'Avbryt kamp'})
        :confirm('Vil du avbryte kampen?');
      if(!ok)return;
      window.__dartArenaOwnCancel=true;
      busy=true;
      const old=button.textContent;
      button.disabled=true;
      button.textContent='Avbryter…';
      try{
        const {data,error}=await db.rpc('cancel_match',{p_match_id:matchId});
        if(error)throw error;
        try{await window.DartArenaMatchEngineState?.channel?.()?.send({type:'broadcast',event:'match-cancelled',payload:{matchId,from:window.DartArenaMatchEngineState?.profile?.()?.id}})}catch(error){console.debug('Cancel broadcast fallback: postgres changes',error)}
        button.classList.add('hidden');
        const msg=document.getElementById('matchMessage');
        if(msg)msg.textContent='Kampen er avbrutt.';
        try{window.opener?.postMessage({type:'dartarena-match-ended',id:matchId},location.origin)}catch{}
        // A successful cancellation must return the cancelling player to the lobby,
        // regardless of whether the RPC returns a payload.
        window.DartArenaMediaTrace?.mark('OWN_SECURE_CANCEL_GO_LOBBY');
        location.replace('./');
      }catch(error){
        window.__dartArenaOwnCancel=false;
        const msg=document.getElementById('matchMessage');
        if(msg)msg.textContent='Kunne ikke avbryte: '+(error?.message||'ukjent feil');
        button.disabled=false;
        button.textContent=old;
        busy=false;
      }
    },true);
    return true;
  };

  if(!install()){
    const timer=setInterval(()=>{if(install())clearInterval(timer)},80);
    setTimeout(()=>clearInterval(timer),10000);
  }
})();