const SUPABASE_URL='https://jqpxlbhwvskhjbqrbidk.supabase.co',SUPABASE_KEY='sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK',db=(window.DartArenaSupabaseClient||(window.DartArenaSupabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY))),$=id=>document.getElementById(id);let mode='login',session=null,profile=null,activeMatch=null,lobbyStarted=false,lobbyLoading=false,lobbyInitToken=0,challengeRealtime=null,initialAuthResolved=false,queuedAuthState=null,lobbyEnteringUserId=null;
function setSessionView(view){
 const loading=$('sessionLoadingView'),auth=$('authView'),lobby=$('lobbyView'),retry=$('sessionRetryBtn'),text=$('sessionLoadingText');
 loading?.classList.toggle('hidden',view!=='loading');
 auth?.classList.toggle('hidden',view!=='auth');
 lobby?.classList.toggle('hidden',view!=='lobby');
 $('suspensionLogout')?.remove();
 if(view==='loading'){
   loading?.setAttribute('aria-busy','true');
   retry?.classList.add('hidden');
   if(text)text.textContent='Laster DartArena…';
   $('headerStatus').innerHTML='<i></i> Laster…';
 }
}
function showSessionError(message){
 setSessionView('loading');
 const loading=$('sessionLoadingView'),retry=$('sessionRetryBtn'),text=$('sessionLoadingText');
 loading?.setAttribute('aria-busy','false');
 if(text)text.textContent=message;
 retry?.classList.remove('hidden');
 if(retry)retry.onclick=()=>initializeAuth();
 $('headerStatus').innerHTML='<i></i> Tilkoblingsproblem';
}
let lastSuspensionCheck=0;
async function showSuspended(s){
 lobbyInitToken++;lobbyStarted=false;lobbyLoading=false;lobbyEnteringUserId=null;profile=null;activeMatch=null;
 if(challengeRealtime){void db.removeChannel(challengeRealtime);challengeRealtime=null}
 setSessionView('loading');$('sessionLoadingView')?.setAttribute('aria-busy','false');
 const t=v=>window.DartArenaI18n?.t?.(v)||v;
 $('sessionLoadingText').textContent=t('Online-spill er suspendert.')+' '+(s.ends_at?t('Til: ')+new Date(s.ends_at).toLocaleString():t('Permanent.'))+' '+t('Begrunnelse: ')+s.reason;
 $('headerStatus').textContent=t('Suspendert');
 const retry=$('sessionRetryBtn');retry?.classList.remove('hidden');if(retry)retry.onclick=()=>initializeAuth();
 let logout=$('suspensionLogout');if(!logout){logout=document.createElement('button');logout.id='suspensionLogout';logout.type='button';logout.className='outline';retry?.insertAdjacentElement('afterend',logout)}logout.textContent=t('Logg ut');logout.onclick=async()=>{await db.auth.signOut();showAuth()};
 window.dispatchEvent(new CustomEvent('dartarena:lobby-left'));
}
async function checkSuspension(){const {data,error}=await db.rpc('get_my_suspension');if(error)throw error;lastSuspensionCheck=Date.now();return data}
function authMode(n){mode=n;const r=n==='register';$('loginTab').classList.toggle('active',!r);$('registerTab').classList.toggle('active',r);$('usernameLabel').classList.toggle('hidden',!r);$('username').required=r;const passwordInput=$('password');passwordInput.autocomplete=r?'new-password':'current-password';passwordInput.placeholder=r?'Minst 8 tegn':'Passord';if(r)passwordInput.minLength=8;else passwordInput.removeAttribute('minlength');$('authSubmit').textContent=r?'Opprett konto':'Logg inn';setMsg('')}function setMsg(t,c=''){$('authMessage').textContent=t;$('authMessage').className='message '+c}$('loginTab').onclick=()=>authMode('login');$('registerTab').onclick=()=>authMode('register');authMode('login');
$('authForm').onsubmit=async e=>{e.preventDefault();const email=$('email').value.trim(),password=$('password').value,b=$('authSubmit'),submittedMode=mode;if(b.disabled)return;b.disabled=true;b.textContent=mode==='register'?'Oppretter…':'Logger inn…';setMsg('Jobber...');try{if(mode==='register'){const username=$('username').value.trim();if(password.length<8){setMsg('Bruk minst 8 tegn i passordet.','error');return}if(!window.DartArenaIdentity?.validNick(username)){setMsg(window.DartArenaI18n?.t?.('Kallenavnet må ha 2–24 tegn: bokstaver, tall, punktum, bindestrek eller understrek. Mellomrom er ikke tillatt.')||'Kallenavnet må ha 2–24 tegn: bokstaver, tall, punktum, bindestrek eller understrek. Mellomrom er ikke tillatt.','error');$('username').focus();return}const captchaToken=await window.DartArenaAuthCaptcha.token('authForm');if(mode!==submittedMode)return;const{data,error}=await db.auth.signUp({email,password,options:{data:{username,nickname_signup:true,da_welcome_v1:true,da_signup_language:window.DartArenaI18n?.getLanguage?.()==='en'?'en':'no'},...(captchaToken?{captchaToken}:{})}});if(error)throw error;if(!data.session)setMsg('Konto opprettet. Sjekk e-posten din for bekreftelse.','ok')}else{const captchaToken=await window.DartArenaAuthCaptcha.token('authForm');if(mode!==submittedMode)return;const{error}=await db.auth.signInWithPassword({email,password,...(captchaToken?{options:{captchaToken}}:{})});if(error)throw error}}catch(x){setMsg(window.DartArenaAuthCaptcha.message(x)||window.DartArenaWelcome?.authError(x)||'Noe gikk galt.','error')}finally{b.disabled=false;b.textContent=mode==='register'?'Opprett konto':'Logg inn'}};
$('logoutBtn').onclick=async()=>{const b=$('logoutBtn');if(b.disabled)return;b.disabled=true;b.textContent='Logger ut…';try{if(profile)await db.from('profiles').update({status:'unavailable',last_seen:new Date().toISOString()}).eq('id',profile.id);if(challengeRealtime)await db.removeChannel(challengeRealtime);challengeRealtime=null;lobbyStarted=false;profile=null;await db.auth.signOut()}catch(e){console.error('Logout failed',e);b.disabled=false;b.textContent='Logg ut'}};$('refreshBtn').onclick=manualRefresh;$('availabilityBtn').onclick=async()=>{if(!profile||activeMatch)return;const b=$('availabilityBtn'),next=profile.status==='available'?'unavailable':'available';b.disabled=true;b.textContent='Lagrer…';try{const{error}=await db.from('profiles').update({status:next,last_seen:new Date().toISOString()}).eq('id',profile.id);if(error)throw error;profile.status=next;renderAvailability();await loadPlayers()}catch(e){console.error('Availability update failed',e);alert('Kunne ikke oppdatere status: '+(e.message||e))}finally{renderAvailability()}};$('reopenMatchBtn').onclick=()=>activeMatch&&openMatch(activeMatch.id,true,activeMatch.game_variant);$('solo61Btn').onclick=()=>window.open('61.html','dartarena-training-61');
function renderAvailability(){const a=profile?.status==='available';$('availabilityBtn').textContent=activeMatch?'I kamp':a?'Available':'Unavailable';$('availabilityBtn').className='availability '+(a?'available':'unavailable');$('availabilityBtn').disabled=!!activeMatch}
async function manualRefresh(){if(!profile)return;const b=$('refreshBtn');if(b.disabled)return;const old=b.textContent;b.disabled=true;b.textContent='Oppdaterer…';try{await Promise.all([loadPlayers(),loadChallenges()])}catch(e){console.error('Manuell lobbyoppdatering feilet',e)}finally{b.textContent=old;b.disabled=false}}
async function enterLobby(s=session){
 if(!s?.user?.id)return showAuth();
 if(lobbyStarted&&profile?.id===s.user.id){setSessionView('lobby');return}
 if(lobbyEnteringUserId===s.user.id)return;
 lobbyEnteringUserId=s.user.id;
 const token=++lobbyInitToken;
 session=s;
 setSessionView('loading');
 let suspension;try{suspension=await checkSuspension()}catch(error){if(token===lobbyInitToken){lobbyEnteringUserId=null;showSessionError('Kunne ikke kontrollere kontotilgang. Prøv igjen.')}return}
 if(token!==lobbyInitToken||session?.user?.id!==s.user.id)return;
 if(suspension?.active)return showSuspended(suspension);
 const{data,error}=await db.from('profiles').select('*').eq('id',s.user.id).single();
 if(token!==lobbyInitToken||session?.user?.id!==s.user.id){if(lobbyEnteringUserId===s.user.id)lobbyEnteringUserId=null;return}
 if(error){if(lobbyEnteringUserId===s.user.id)lobbyEnteringUserId=null;showSessionError('Kunne ikke laste lobbyen. Kontroller nettet og prøv igjen.');console.error('Profile load failed',error);return}
 // Optional staff UI verifies its own permissions on lobby-entered; do not block player login.
 profile=data;
 lobbyStarted=true;
 setSessionView('lobby');
 $('welcomeName').dataset.userId=profile.id;$('welcomeName').dataset.nickname=profile.username;
 $('welcomeName').textContent='Hei, '+profile.username;
 $('headerStatus').innerHTML='<i></i> Pålogget';
 window.dispatchEvent(new CustomEvent('dartarena:lobby-entered',{detail:{userId:profile.id,welcomePending:s.user.user_metadata?.da_welcome_v1===true,signupLanguage:s.user.user_metadata?.da_signup_language}}));
 const profileId=data.id;
 await db.from('profiles').update({last_seen:new Date().toISOString()}).eq('id',profileId);
 if(token!==lobbyInitToken||profile?.id!==profileId)return;
 setupChallengeRealtime();
 if(lobbyEnteringUserId===s.user.id)lobbyEnteringUserId=null;
 await loadLobby();
 if(token===lobbyInitToken&&profile?.id===profileId){
   window.dispatchEvent(new CustomEvent('dartarena:lobby-ready',{detail:{userId:profileId}}));
 }
}
function showAuth(){
 lobbyInitToken++;
 lobbyStarted=false;
 lobbyLoading=false;
 lobbyEnteringUserId=null;
 profile=null;
 activeMatch=null;
 setSessionView('auth');
 $('headerStatus').innerHTML='<i></i> Ikke innlogget';
 window.dispatchEvent(new CustomEvent('dartarena:lobby-left'));
}
function setupChallengeRealtime(){const profileId=profile?.id;if(!profileId)return;if(challengeRealtime)db.removeChannel(challengeRealtime);challengeRealtime=db.channel('lobby-challenges-'+profileId).on('postgres_changes',{event:'UPDATE',schema:'public',table:'challenges',filter:`challenger_id=eq.${profileId}`},payload=>{const row=payload.new;if(row.status==='room')enterAcceptedRoom(row.id);loadChallenges()}).on('postgres_changes',{event:'INSERT',schema:'public',table:'challenges',filter:`challenged_id=eq.${profileId}`},()=>loadChallenges()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'challenges',filter:`challenged_id=eq.${profileId}`},()=>loadChallenges()).subscribe()}
function enterAcceptedRoom(id){if(id)window.location.assign(`room.html?id=${encodeURIComponent(id)}`)}
async function findActiveMatch(profileId=profile?.id){if(!profileId)return null;const{data,error}=await db.from('matches').select('*').or(`player1_id.eq.${profileId},player2_id.eq.${profileId}`).in('status',['waiting','playing']).order('created_at',{ascending:false}).limit(1);if(error)throw error;return data?.[0]||null}
async function findWaitingRoom(profileId){if(!profileId)return null;const {data,error}=await db.from('challenges').select('id,challenger_id,challenged_id').eq('status','room').or(`challenger_id.eq.${profileId},challenged_id.eq.${profileId}`).order('created_at',{ascending:false}).limit(1);if(error)throw error;return data?.[0]||null}
async function loadLobby(){const profileId=profile?.id;if(!profileId||lobbyLoading)return;lobbyLoading=true;try{if(Date.now()-lastSuspensionCheck>60000){try{const suspension=await checkSuspension();if(profile?.id!==profileId)return;if(suspension?.active)return showSuspended(suspension)}catch(error){console.warn('Suspension check failed',error)}}let nextMatch,waitingRoom;try{nextMatch=await findActiveMatch(profileId);if(profile?.id!==profileId)return;waitingRoom=nextMatch?null:await findWaitingRoom(profileId)}catch(error){console.warn('Could not verify lobby match state',error);return}if(profile?.id!==profileId)return;activeMatch=nextMatch;const waitingCard=$('activeWaitingRoomCard');if(waitingCard){waitingCard.classList.toggle('hidden',!waitingRoom);if(waitingRoom){$('activeWaitingRoomText').textContent='Du har et aktivt venterom';$('reopenWaitingRoomBtn').onclick=()=>location.assign(`room.html?id=${encodeURIComponent(waitingRoom.id)}`)}}if(activeMatch){if(profile.status!=='in_game'){await db.from('profiles').update({status:'in_game'}).eq('id',profileId);if(profile?.id!==profileId)return;profile.status='in_game'}$('activeMatchCard').classList.remove('hidden');const opp=activeMatch.player1_id===profileId?activeMatch.player2_id:activeMatch.player1_id,{data:p}=await db.from('profiles').select('username').eq('id',opp).single();if(profile?.id!==profileId)return;const chicago=String(activeMatch.game_config?.chicago??'false').toLowerCase()==='true',chicagoStage=Number(activeMatch.game_config?.chicago_stage||activeMatch.current_leg||1),chicagoLabel=chicagoStage===1?'301 DI/DO':chicagoStage===2?'Cricket':'501 DO',gameLabel=chicago?'Chicago Style':activeMatch.game_variant==='cricket'?'Cricket':activeMatch.game_variant==='half_it'?'Half-It':activeMatch.game_variant==='sixty_one'?'61':activeMatch.game,formatLabel=chicago?`Game ${chicagoStage}/3 • ${chicagoLabel}`:activeMatch.game_variant==='half_it'?'12 runder':activeMatch.game_variant==='sixty_one'?`Best of ${activeMatch.legs} • ${Math.round(Number(activeMatch.game_config?.duration_seconds||600)/60)} min/leg`:`Best of ${activeMatch.legs}`;$('activeMatchText').textContent=`Mot ${p?.username||'motstander'} • ${gameLabel} • ${formatLabel}`;}else{$('activeMatchCard').classList.add('hidden');if(profile.status==='in_game'){await db.from('profiles').update({status:'unavailable'}).eq('id',profileId);if(profile?.id!==profileId)return;profile.status='unavailable'}}renderAvailability();await Promise.all([loadPlayers(profileId),loadChallenges(profileId)])}finally{lobbyLoading=false}}
function openMatch(id,manual,variant='x01'){const page=variant==='cricket'?'cricket.html':variant==='half_it'?'half-it.html':variant==='sixty_one'?'61-match.html':'match.html';window.location.assign(`${page}?id=${encodeURIComponent(id)}`);return true}
async function loadPlayers(profileId=profile?.id){
 if(!profileId||!window.DartArenaSocialLobby?.refreshPlayers)return;
 return window.DartArenaSocialLobby.refreshPlayers({db,profileId,activeMatch,sendInvite,esc});
}
async function sendInvite(button){if(activeMatch||!button||button.disabled)return;const id=button.dataset.id,old=button.textContent;button.disabled=true;button.textContent='Sender…';const{error}=await db.from('challenges').insert({challenger_id:profile.id,challenged_id:id,game:501,legs:5,allow_draw:false,starter:'me',status:'pending'});if(error){button.disabled=false;button.textContent=old;return alert(error.message)}button.textContent='Sendt';setTimeout(()=>{if(button.isConnected&&!activeMatch){button.disabled=false;button.textContent=old}},1200)}
async function resolveChallengeDisplayNames(people){
 const fallback=Object.fromEntries(people.map(p=>[p.id,p.username]));
 try{return window.DartArenaProfileLink?.resolve?{...fallback,...await window.DartArenaProfileLink.resolve(db,people)}:fallback}catch(error){console.warn('Challenge display names unavailable',error);return fallback}
}
async function loadChallenges(profileId=profile?.id){if(!profileId)return;if(activeMatch)return $('challengeList').innerHTML='<p class="muted">Du er i kamp.</p>';const{data,error}=await db.from('challenges').select('id,challenger_id,status,created_at').eq('challenged_id',profileId).eq('status','pending').order('created_at',{ascending:false});if(profile?.id!==profileId)return;if(error)return $('challengeList').innerHTML=`<p class="muted">${esc(error.message)}</p>`;if(!data?.length)return $('challengeList').innerHTML='<p class="muted">Ingen ventende utfordringer.</p>';const ids=[...new Set(data.map(c=>c.challenger_id))],{data:people}=await db.from('profiles').select('id,username').in('id',ids);if(profile?.id!==profileId)return;const names=await resolveChallengeDisplayNames(people||[]);if(profile?.id!==profileId||activeMatch)return;$('challengeList').innerHTML=data.map(c=>`<div class="challenge-row"><div><div class="player-name" data-user-id="${esc(c.challenger_id)}" data-no-i18n>${esc(names[c.challenger_id]||'Spiller')}</div><div class="status">Vil koble til kamera og avtale kamp</div></div><div class="challenge-actions"><button class="small-btn accept" data-action="accepted" data-id="${c.id}">Godta</button><button class="small-btn decline" data-action="declined" data-id="${c.id}">Avslå</button></div></div>`).join('');document.querySelectorAll('.challenge-actions button').forEach(b=>b.onclick=()=>respondChallenge(b))}
async function respondChallenge(b){const id=b.dataset.id;if(b.dataset.action==='declined'){const old=b.textContent;b.disabled=true;b.textContent='Avslår…';const{error}=await db.from('challenges').update({status:'declined'}).eq('id',id);if(error){b.disabled=false;b.textContent=old;return alert(error.message)}return loadChallenges()}b.disabled=true;b.textContent='Kobler til…';const{data:accepted,error}=await db.from('challenges').update({status:'room'}).eq('id',id).eq('status','pending').select('id').maybeSingle();if(error||!accepted?.id){b.disabled=false;b.textContent='Godta';await loadChallenges();return alert(error?.message==='Challenge unavailable'?(window.DartArenaI18n?.t?.('Utfordringen er ikke tilgjengelig.')||'Utfordringen er ikke tilgjengelig.'):(error?.message||'Utfordringen er ikke lenger tilgjengelig.'))}window.location.assign(`room.html?id=${encodeURIComponent(accepted.id)}`)}
function esc(v=''){return String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}window.addEventListener('message',e=>{if(e.origin===location.origin&&profile)loadLobby()});

function handleAuthState(event,s){
 session=s;
 if(event==='SIGNED_OUT'||!s){showAuth();return}
 if(event==='SIGNED_IN'||event==='TOKEN_REFRESHED'||event==='USER_UPDATED'){
   if(!lobbyStarted||profile?.id!==s.user.id)enterLobby(s).catch(error=>{
     console.error('Lobby auth transition failed',error);
     if(session?.user?.id===s.user.id)showSessionError('Kunne ikke åpne lobbyen. Prøv igjen.')
   });
 }
}

db.auth.onAuthStateChange((event,s)=>{
 if(event==='INITIAL_SESSION')return;
 if(!initialAuthResolved){queuedAuthState={event,s};return}
 setTimeout(()=>handleAuthState(event,s),0);
});

async function initializeAuth(){
 setSessionView('loading');
 try{
   const{data,error}=await db.auth.getSession();
   if(error)throw error;
   session=data.session;
 }catch(error){
   console.error('Initial session check failed',error);
   initialAuthResolved=true;
   showSessionError('Kunne ikke kontrollere innloggingen. Prøv igjen.');
   return;
 }
 initialAuthResolved=true;
 if(queuedAuthState){
   const queued=queuedAuthState;
   queuedAuthState=null;
   return handleAuthState(queued.event,queued.s);
 }
 if(session)return enterLobby(session);
 showAuth();
}

window.addEventListener('dartarena:session-restored',()=>{
 if(!lobbyStarted&&!lobbyEnteringUserId)void initializeAuth().catch(error=>console.warn('Lobby recovery failed',error));
});
initializeAuth().catch(error=>{
 console.error('Auth initialization failed',error);
 showSessionError('Kunne ikke starte DartArena. Prøv igjen.');
});
// Background tabs keep Realtime and auth, not recurring lobby reads.
function refreshVisibleLobby(){
  if(document.hidden||!profile||lobbyLoading)return;
  void loadLobby().catch(error=>console.warn('Lobby refresh failed',error));
}
setInterval(refreshVisibleLobby,5000);
document.addEventListener('visibilitychange',refreshVisibleLobby);
