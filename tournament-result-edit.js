(()=>{
  const tournamentId=new URLSearchParams(location.search).get('id');
  if(!tournamentId||!window.supabase)return;

  const client=window.DartArenaTournamentDb;

  let isOwner=false,isAdmin=false,decorating=false;let groupVariant='x01',cupVariant='x01';
  const nameCache={};
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function getDialog(){for(let i=0;i<40&&!window.DartArenaDialog;i++)await sleep(50);return window.DartArenaDialog||null}

  function ensureStyles(){
    if(document.getElementById('admin-result-edit-styles'))return;
    const style=document.createElement('style');
    style.id='admin-result-edit-styles';
    style.textContent=`
      .edit-result-btn{position:relative;z-index:4;white-space:nowrap}
      .cup-match{position:relative}
      .cup-match .edit-result-btn{display:block;width:100%;margin-top:7px;padding:7px 9px;font-size:11px}
      .match-row .edit-result-btn{padding:7px 10px;font-size:11px}
      @media(max-width:850px){.match-row .edit-result-btn{padding:6px 8px;font-size:10px}}
      .group-match-compact>.edit-result-btn.group-edit-icon{display:inline-grid;place-items:center;width:30px;min-width:30px;min-height:30px;height:30px;padding:0!important;font-size:16px;line-height:1;border-color:transparent!important;background:transparent!important;color:var(--muted)!important;box-shadow:none!important}
      .group-match-compact>.group-edit-icon:hover:not(:disabled){color:#00eaf4!important;border-color:rgba(0,234,244,.35)!important;background:rgba(0,234,244,.06)!important;box-shadow:none!important}
      .group-edit-icon:focus-visible{outline:2px solid #00eaf4;outline-offset:2px}
    `;
    document.head.appendChild(style);
  }

  async function namesFor(ids){
    const missing=[...new Set(ids.filter(Boolean).filter(id=>!nameCache[id]))];
    if(missing.length){
      const {data}=await client.from('profiles').select('id,username').in('id',missing);
      const shown=window.DartArenaProfileLink?.resolve?await window.DartArenaProfileLink.resolve(client,data||[]):{};
      (data||[]).forEach(p=>nameCache[p.id]=shown[p.id]||p.username||'Spiller');
    }
    return ids.map((id,i)=>nameCache[id]||`Spiller ${i+1}`);
  }

  function targetWins(best){return Math.floor(Number(best||5)/2)+1}

  async function refreshTournament(){
    try{if(typeof window.loadGroupLobby==='function')await window.loadGroupLobby()}catch(error){console.warn('Group refresh after correction failed',error)}
    try{if(typeof window.dartArenaLoadCup==='function')await window.dartArenaLoadCup()}catch(error){console.warn('Cup refresh after correction failed',error)}
  }

  async function correctResult(matchId,button){
    button.disabled=true;
    const oldText=button.textContent;
    const oldLabel=button.getAttribute('aria-label');
    const compact=button.classList.contains('group-edit-icon');
    button.textContent=compact?'…':'Lagrer…';
    if(compact)button.setAttribute('aria-label','Lagrer resultat');
    try{
      const {data:match,error}=await client
        .from('tournament_matches')
        .select('id,tournament_id,stage,round_no,match_no,status,best_of,player1_id,player2_id,player1_legs,player2_legs,winner_id,live_match_id,updated_at')
        .eq('id',matchId)
        .single();

      if(error||!match)throw error||new Error('Kampen ble ikke funnet.');
      if(!['pending','finished','wo'].includes(match.status)&&!(match.stage==='cup'&&match.status==='live'))throw new Error('Denne kampen kan ikke redigeres.');
      if(!match.player1_id||!match.player2_id)throw new Error('WO/BYE uten to spillere kan ikke endres til et vanlig kampresultat.');

      const [n1,n2]=await namesFor([match.player1_id,match.player2_id]);
      const isChicago=(match.stage==='cup'?cupVariant:groupVariant)==='chicago';
      const needed=targetWins(match.best_of);
      const current=['pending','live'].includes(match.status)?'':`${Number(match.player1_legs||0)}-${Number(match.player2_legs||0)}`;
      const dialog=await getDialog();
      if(!dialog?.prompt)throw new Error('DartArena-dialogen kunne ikke lastes. Oppdater turneringen og prøv igjen.');
      const unit=isChicago?'games':'legs';
      const promptMessage=`${n1} vs ${n2}\n${isChicago?'Chicago Style':'Best av '+match.best_of} • vinner må ha ${needed} ${unit}\n\nSkriv nytt resultat (${n1}-${n2}):`;
      const input=await dialog.prompt(promptMessage,{
        title:['pending','live'].includes(match.status)?'Registrer resultat':'Korriger resultat',
        kicker:'DARTARENA · TURNERING',
        value:current,inputLabel:'NYTT RESULTAT',confirmText:'Lagre resultat'
      });
      if(input===null)return;

      const parsed=input.trim().match(/^(\d+)\s*[-–:]\s*(\d+)$/);
      if(!parsed){await dialog.alert('Skriv resultatet som for eksempel 3-1.',{title:'Ugyldig resultat',tone:'warning'});return;}

      const p1=Number(parsed[1]),p2=Number(parsed[2]);
      if(!((p1===needed&&p2<needed)||(p2===needed&&p1<needed))){
        const text=isChicago
          ?`Ugyldig resultat. I Chicago Style må vinneren ha ${needed} games.`
          :`Ugyldig resultat. I Best av ${match.best_of} må vinneren ha ${needed} legs.`;
        await dialog.alert(text,{title:'Ugyldig resultat',tone:'warning'});
        return;
      }

      const newWinner=p1>p2?match.player1_id:match.player2_id;
      if(match.winner_id&&newWinner!==match.winner_id){
        const winnerName=newWinner===match.player1_id?n1:n2;
        const oldWinnerName=match.winner_id===match.player1_id?n1:n2;
        const text=`Dette endrer vinner fra ${oldWinnerName} til ${winnerName}.\n\nHvis dette er en cupkamp, oppdateres neste runde automatisk dersom den ikke har startet. Fortsette?`;
        const ok=await dialog.confirm(text,{title:'Bytt kampvinner?',tone:'warning',confirmText:'Fortsett'});
        if(!ok)return;
      }

      const externalCupMatch=match.stage==='cup'&&(match.status==='live'||(match.status==='pending'&&!!match.live_match_id));
      if(externalCupMatch){
        const approved=await dialog.confirm('Denne kampen har en aktiv eller tidligere tilkoblet scorer.\n\nBekreft at dere har avsluttet den i DartArena og spilt den utenfor systemet. Den gamle scoren kobles fra cupresultatet, men slettes ikke.',{title:'Registrer ekstern cupkamp?',tone:'warning',confirmText:'Koble fra og lagre'});
        if(!approved)return;
      }
      const method=match.stage==='cup'?'manage_cup_result':match.live_match_id?'correct_finished_tournament_result':'record_tournament_result';
      const args=match.stage==='cup'?{
        p_tournament_match_id:matchId,
        p_player1_legs:p1,
        p_player2_legs:p2,
        p_override_live:externalCupMatch,
        p_expected_updated_at:match.updated_at
      }:{
        p_tournament_match_id:matchId,
        p_player1_legs:p1,
        p_player2_legs:p2
      };
      const {error:rpcError}=await client.rpc(method,args);
      if(rpcError)throw rpcError;

      await dialog.alert('Resultatet er lagret.',{title:'Resultat lagret',tone:'success'});
      if(match.stage==='cup'){
        // Keep success feedback independent of expensive tournament-wide refreshes.
        Promise.resolve(window.dartArenaLoadCup?.()).catch(error=>console.warn('Cup refresh after correction failed',error));
      }else{
        await refreshTournament();
      }
    }catch(error){
      const message=String(error?.message||'Kunne ikke endre resultatet.')
        .replace('Cannot change cup winner because the next match has already started','Kan ikke bytte vinner fordi neste cupkamp allerede har startet.')
        .replace('Next-round bracket slot no longer matches the old winner','Neste cuprunde er allerede endret og kan ikke overskrives automatisk.')
        .replace('Group results are locked after the cup has been created','Puljeresultater kan ikke endres etter at cupen er opprettet.');
      const dialog=await getDialog();
      if(dialog?.alert)await dialog.alert(message,{title:'Kunne ikke endre resultatet',tone:'danger'});
      else {const status=document.getElementById('tInfo');if(status)status.textContent=message;console.error('Tournament correction dialog unavailable',message)}
    }finally{
      button.disabled=false;
      button.textContent=oldText;
      if(compact&&oldLabel)button.setAttribute('aria-label',oldLabel);
    }
  }

  function attachButton(row){
    if(row.querySelector(':scope > .edit-result-btn'))return;
    const button=document.createElement('button');
    button.type='button';
    button.className='small-btn edit-result-btn';
    const label=row.dataset.editPending==='1'?'Legg inn resultat':'Rediger resultat';
    const compact=row.classList.contains('group-match-compact');
    button.textContent=compact?'✎':label;
    button.title=compact?label:'Registrer eller korriger kampresultat';
    if(compact){button.classList.add('group-edit-icon');button.setAttribute('aria-label',label)}
    button.addEventListener('click',event=>{
      event.preventDefault();
      event.stopPropagation();
      correctResult(row.dataset.match,button);
    });
    if(row.classList.contains('match-row')&&!compact)row.style.gridTemplateColumns='minmax(0,1fr) auto auto';
    row.appendChild(button);
  }

  async function decorateFinishedRows(){
    if((!isOwner&&!isAdmin)||decorating)return;
    decorating=true;
    try{
      ensureStyles();
      const rows=[...document.querySelectorAll('.match-row[data-match]:not(.simulation-match),.cup-match[data-match]')];
      const undecorated=rows.filter(r=>!r.querySelector(':scope > .edit-result-btn'));
      if(!undecorated.length)return;
      const ids=[...new Set(undecorated.map(r=>r.dataset.match).filter(Boolean))];
      const {data,error}=await client.from('tournament_matches').select('id,status,stage,player1_id,player2_id,live_match_id').in('id',ids);
      if(error)return console.error('Could not inspect finished matches for admin edit',error);
      const editable=new Set((data||[]).filter(m=>(m.stage==='cup'?['pending','finished','live','wo'].includes(m.status):['pending','finished','wo'].includes(m.status)&&(m.status!=='pending'||!m.live_match_id))&&m.player1_id&&m.player2_id).map(m=>m.id));
      undecorated.forEach(row=>{if(editable.has(row.dataset.match)){row.dataset.editPending=(data||[]).find(m=>m.id===row.dataset.match)?.status==='pending'?'1':'0';attachButton(row)}});
    }finally{decorating=false}
  }

  async function boot(){
    const {data:{session}}=await client.auth.getSession();
    if(!session)return;
    const [{data:tournament},{data:adminFlag}]=await Promise.all([
      client.from('tournaments').select('owner_id,game_variant,cup_game_variant').eq('id',tournamentId).single(),
      client.rpc('is_admin')
    ]);
    isOwner=tournament?.owner_id===session.user.id;
    isAdmin=adminFlag===true;
    groupVariant=String(tournament?.game_variant||'x01').toLowerCase();
    cupVariant=String((tournament?.cup_game_variant??tournament?.game_variant)||'x01').toLowerCase();
    if(!isOwner&&!isAdmin)return;

    await decorateFinishedRows();
    let timer=null;
    new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(decorateFinishedRows,100)}).observe(document.documentElement,{subtree:true,childList:true});
  }

  boot().catch(error=>console.error('Tournament result editor init failed',error));
})();
