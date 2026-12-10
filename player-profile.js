const SUPABASE_URL='https://jqpxlbhwvskhjbqrbidk.supabase.co';
const SUPABASE_KEY='sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK';
const db=window.DartArenaSupabaseClient||(window.DartArenaSupabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY));
const $=id=>document.getElementById(id);
const userId=new URLSearchParams(location.search).get('id');
const esc=(v='')=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let me=null,allMatches=[],activeFilter='all',activeSort='newest';

$('backBtn').onclick=()=>location.href='players.html';

function fmtDate(value,withTime=false){
  if(!value)return'–';
  const options=withTime?{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}:{day:'2-digit',month:'2-digit',year:'numeric'};
  return new Intl.DateTimeFormat('nb-NO',options).format(new Date(value));
}
function num(v){return Number(v||0)}
function avg(v){return num(v)>0?num(v).toFixed(2):'–'}
function pct(v){return `${num(v).toFixed(1)}%`}
function variantOf(m){return m.game_variant||'x01'}
function isChicago(m){return String(m?.game_config?.chicago??'false').toLowerCase()==='true'}
function halfItMode(m){return m.game_config?.half_it_mode==='standard'?'standard':'dartcounter'}
function gameLabel(m){
  if(isChicago(m))return'Chicago Style';
  const v=variantOf(m);
  if(v==='cricket')return'Cricket';
  if(v==='half_it')return halfItMode(m)==='standard'?'Half-It Standard':'Half-It DartCounter';
  if(v==='sixty_one')return'61';
  if(v==='jdc')return'JDC Challenge';
  if(v==='x01')return String(m.game||501);
  return v;
}
function scorePair(m){
  const v=variantOf(m);
  if(v==='jdc')return [num(m.player1_score),num(m.player2_score)];
  if(v==='half_it'){
    if(num(m.player1_legs)+num(m.player2_legs)>0)return[num(m.player1_legs),num(m.player2_legs)];
    return[num(m.player1_score),num(m.player2_score)];
  }
  if(v==='x01'&&m.match_mode==='sets')return[num(m.player1_sets),num(m.player2_sets)];
  return[num(m.player1_legs),num(m.player2_legs)];
}
function formatLabel(m){
  if(isChicago(m))return'301 DIDO • Cricket • 501 SIDO';
  const v=variantOf(m);
  if(v==='jdc')return'57 piler hver';
  if(v==='half_it')return num(m.player1_legs)+num(m.player2_legs)>0?`Best of ${m.legs||1} legs`:'12 runder';
  if(v==='sixty_one')return `Best of ${m.legs||1} legs`;
  if(v==='cricket')return `Best of ${m.legs||1} legs`;
  return m.match_mode==='sets'?`Best of ${m.best_of_sets||1} sets • Bo${m.legs||1} legs`:`Best of ${m.legs||1} legs`;
}
function contextLabel(m){return m.tournament_id?`${m.tournament_name||'Turnering'} • ${m.tournament_stage==='group'?'Pulje':'Cup'}`:'Onlinekamp'}
function canOpenStats(m){return !isChicago(m)&&variantOf(m)==='x01'&&(!!m.tournament_id||m.player1_id===me||m.player2_id===me)}
// Career AVG comparisons use standard 501 games only; other formats stay in history.
function is501Match(m){return !isChicago(m)&&variantOf(m)==='x01'&&Number(m.game)===501}
function match501Avg(m){
  if(!is501Match(m)||m.player_avg===null||m.player_avg===undefined)return null;
  const value=Number(m.player_avg);
  return Number.isFinite(value)?value:null;
}
function matchTime(m){return new Date(m.finished_at||m.created_at||0).getTime()||0}

function renderStats(s){
  if(!$('playerName').dataset.daPresentationReady)$('playerName').textContent=s.username||'Spiller';
  $('playerMeta').textContent=`Registrert ${fmtDate(s.registered_at)} • ${num(s.total_matches)} ferdige onlinekamper`;
  if(!$('playerName').dataset.daPresentationReady)document.title=`DartArena • ${s.username||'Spiller'}`;
  $('statMatches').textContent=num(s.total_matches);
  $('statWins').textContent=num(s.wins);
  $('statWinPct').textContent=pct(s.win_pct);
  $('statAvg').textContent=avg(s.three_dart_avg);
  $('statFirst9').textContent=avg(s.first9_avg);
  $('statBestAvg').textContent=avg(s.best_match_avg);
  $('statCheckout').textContent=num(s.highest_checkout)||'–';
  $('statFastLeg').textContent=s.fastest_leg?`${num(s.fastest_leg)} piler`:'–';
  $('stat180').textContent=num(s.c180);
  $('statWld').textContent=`${num(s.wins)} / ${num(s.losses)} / ${num(s.draws)}`;
  $('detailX01').textContent=num(s.x01_matches);
  $('detailLegs').textContent=`${num(s.x01_legs_for)}–${num(s.x01_legs_against)}`;
  $('detail60').textContent=num(s.c60);
  $('detail100').textContent=num(s.c100);
  $('detail140').textContent=num(s.c140);
  $('detail170').textContent=num(s.c170);
  $('detail180').textContent=num(s.c180);
  $('detailScore').textContent=num(s.total_score).toLocaleString('nb-NO');
  $('detailDarts').textContent=num(s.total_darts).toLocaleString('nb-NO');
  $('profileState').classList.add('hidden');
  $('profileStats').classList.remove('hidden');
  window.DartArenaRoleVisuals?.scan?.();
}
function renderCricketStats(s){
  const matches=num(s?.cricket_matches),wins=num(s?.cricket_wins);
  const hasMatches=matches>0;
  $('cricketMatches').textContent=matches;
  $('cricketWins').textContent=wins;
  $('cricketWinPct').textContent=hasMatches?pct(100*wins/matches):'–';
  $('cricketMpr').textContent=hasMatches?num(s?.cricket_mpr).toFixed(2):'–';
  $('cricketBestMpr').textContent=hasMatches?num(s?.best_match_mpr).toFixed(2):'–';
}

function visibleMatches(){
  const visible=allMatches.filter(m=>{
    if(activeFilter==='x01')return !isChicago(m)&&variantOf(m)==='x01';
    if(activeFilter==='cricket')return !isChicago(m)&&variantOf(m)==='cricket';
    if(activeFilter==='chicago')return isChicago(m);
    if(activeFilter==='tournament')return !!m.tournament_id;
    if(activeFilter==='online')return !m.tournament_id;
    return true;
  });
  if(activeSort==='oldest')return visible.sort((a,b)=>matchTime(a)-matchTime(b));
  if(activeSort==='avg_desc'||activeSort==='avg_asc'){
    return visible.sort((a,b)=>{
      const aAvg=match501Avg(a),bAvg=match501Avg(b);
      // Missing AVG and all non-501 formats go last, without mixing game formats.
      if(aAvg===null)return bAvg===null?matchTime(b)-matchTime(a):1;
      if(bAvg===null)return -1;
      const byAverage=activeSort==='avg_desc'?bAvg-aAvg:aAvg-bAvg;
      return byAverage||matchTime(b)-matchTime(a);
    });
  }
  return visible; // The database returns history newest-first.
}

function renderMatches(){
  const visible=visibleMatches();
  const sortLabel={newest:'nyeste først',oldest:'eldste først',avg_desc:'høyeste 501-AVG først',avg_asc:'laveste 501-AVG først'}[activeSort]||'nyeste først';
  $('matchCount').textContent=`${visible.length} ${visible.length===1?'kamp':'kamper'} • ${sortLabel}`;
  if(!visible.length){$('matchList').innerHTML='<p class="muted history-empty">Ingen kamper i dette utvalget.</p>';return}
  $('matchList').innerHTML=visible.map(m=>{
    const [a,b]=scorePair(m),isP1=m.player1_id===userId,own=isP1?a:b,opp=isP1?b:a;
    const opponent=isP1?(m.player2_name||'Spiller'):(m.player1_name||'Spiller');
    const won=m.winner_id===userId,lost=!!m.winner_id&&!won,draw=!m.winner_id&&a===b;
    const stats=is501Match(m)&&m.player_avg!==null?`<div class="profile-match-stats"><span class="mini-stat">AVG <b>${num(m.player_avg).toFixed(2)}</b></span><span class="mini-stat">First 9 <b>${m.player_first9!==null?num(m.player_first9).toFixed(2):'–'}</b></span><span class="mini-stat">CO <b>${num(m.player_high_checkout)||'–'}</b></span><span class="mini-stat">Raskeste <b>${m.player_fastest_leg?`${num(m.player_fastest_leg)}p`:'–'}</b></span><span class="mini-stat">100+ <b>${num(m.player_c100)}</b></span><span class="mini-stat">140+ <b>${num(m.player_c140)}</b></span><span class="mini-stat">180 <b>${num(m.player_c180)}</b></span></div>`:'';
    const action=canOpenStats(m)?`<button class="small-btn" data-stats-id="${m.id}">Se statistikk</button>`:'';
    return `<article class="profile-match"><div><div class="profile-match-title"><span class="match-tag">${esc(gameLabel(m))}</span><span>vs</span>${window.DartArenaProfileLink.html(isP1?m.player2_id:m.player1_id,opponent,'history-player player-name')}<span class="profile-match-result ${won?'winner':''}">${own}–${opp}</span>${won?'<span class="match-tag">SEIER</span>':lost?'<span class="match-tag" style="color:var(--muted);border-color:rgba(255,255,255,.12)">TAP</span>':draw?'<span class="match-tag">UAVGJORT</span>':''}</div><div class="profile-match-meta"><span>${fmtDate(m.finished_at||m.created_at,true)}</span><span>${esc(formatLabel(m))}</span><span>${esc(contextLabel(m))}</span></div>${stats}</div><div class="profile-actions">${action}</div></article>`;
  }).join('');
  void window.DartArenaProfileLink?.paint(db,$('matchList'));
  document.querySelectorAll('[data-stats-id]').forEach(button=>button.onclick=()=>window.open(`match-stats.html?id=${encodeURIComponent(button.dataset.statsId)}`,`dartarena-match-stats-${button.dataset.statsId}`));
  window.DartArenaRoleVisuals?.scan?.();
}

async function boot(){
  const {data:{session}}=await db.auth.getSession();
  if(!session)return location.replace('./');
  if(!userId)return location.replace('player.html?id='+encodeURIComponent(session.user.id));
  me=session.user.id;
  const sortSelect=$('historySort');
  if(sortSelect)sortSelect.onchange=()=>{activeSort=sortSelect.value;renderMatches()};
  document.querySelectorAll('.history-filter').forEach(button=>button.onclick=()=>{
    activeFilter=button.dataset.filter;
    document.querySelectorAll('.history-filter').forEach(x=>x.classList.toggle('active',x===button));
    renderMatches();
  });

  const [
    {data:stats,error:statsError},
    {data:cricketStats,error:cricketStatsError},
    {data:matches,error:matchesError}
  ]=await Promise.all([
    db.rpc('get_player_career_stats',{p_user_id:userId}),
    db.rpc('get_player_cricket_career_stats',{p_user_id:userId}),
    db.rpc('get_player_profile_matches',{p_user_id:userId,p_limit:1000})
  ]);
  if(statsError)throw statsError;
  if(cricketStatsError)throw cricketStatsError;
  if(matchesError)throw matchesError;
  const row=stats?.[0];
  if(!row){
    $('playerName').textContent='Spiller ikke funnet';
    $('profileState').textContent='Denne spillerprofilen finnes ikke.';
    $('matchCount').textContent='';
    $('matchList').innerHTML='';
    return;
  }
  allMatches=matches||[];
  renderStats(row);
  window.DartArenaProfileRecords?.mount({db,userId,me});
  renderCricketStats(cricketStats?.[0]||{});
  renderMatches();
}

boot().catch(error=>{
  console.error('Player profile failed',error);
  $('profileState').textContent='Kunne ikke laste spillerstatistikken.';
  $('matchCount').textContent='Kunne ikke laste';
  $('matchList').innerHTML='<p class="muted history-empty">Kunne ikke laste kamphistorikken.</p>';
});