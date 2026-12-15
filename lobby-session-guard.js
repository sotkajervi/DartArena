/* Lobby-only request circuit breaker. Decoded claims are hints to stop stale
 * requests, never authorization. Supabase remains the authority. No replay. */
(function(root){
'use strict';
function claims(token){
 try{const p=token.split('.')[1];if(!p)return null;return JSON.parse(atob(p.replace(/-/g,'+').replace(/_/g,'/')))}catch{return null}
}
function userClaims(token){const p=claims(token||'');return p?.role==='authenticated'&&typeof p.sub==='string'&&Number.isFinite(p.exp)?p:null}
function createGuard({origin,fetch,auth,onState=()=>{},schedule=fn=>setTimeout(fn,0),now=()=>Date.now(),online=()=>true,enabled=()=>true}){
 const rejected=new Set();
 let pending=false,nextAttempt=0,failures=0,needsLogin=false,incident=false;
 let generation=0,currentToken=null,signedOut=false,lastState=null;
 const stale=token=>{const p=userClaims(token);return !!p&&(p.exp*1000<=now()||rejected.has(token))};
 function reject(token){rejected.add(token);if(rejected.size>8)rejected.delete(rejected.values().next().value)}
 function notify(state){if(lastState===state)return;lastState=state;try{onState(state)}catch{}}
 function recover({manual=false}={}){
  if(!enabled()||!incident||signedOut||pending||(!manual&&needsLogin)||now()<nextAttempt||!online())return false;
  pending=true;nextAttempt=now()+30000;
  const started=generation;
  notify('recovering');
  // Defer beyond the SDK's fetch/auth stack; do not wait for refresh inside fetch.
  schedule(async()=>{
   if(started!==generation)return;
   if(!enabled()){pending=false;return;}
   try{
    let result=await auth().getSession();
    if(started!==generation||!enabled())return;
    if(result.error)throw result.error;
    let session=result.data?.session;
    // getSession already renews expired sessions when needed. Only explicitly
    // refresh a returned, rejected token; never reuse captured refresh tokens.
    if(session?.access_token&&stale(session.access_token)){
     result=await auth().refreshSession();if(started!==generation||!enabled())return;
     if(result.error)throw result.error;session=result.data?.session;
    }
    if(!session?.access_token){needsLogin=true;notify('login');return}
    if(!userClaims(session.access_token)||stale(session.access_token))throw Error('No fresh session');
    currentToken=session.access_token;incident=false;needsLogin=false;failures=0;notify('ready');
   }catch{
    if(started!==generation)return;
    failures++;nextAttempt=now()+Math.min(120000,30000*2**Math.min(failures-1,2));
    notify('offline');
   }finally{if(started===generation)pending=false;}
  });
  return true;
 }
 function flag(token){
  if(!enabled())return;
  reject(token);
  // Stale in-flight requests from an earlier session must not restart recovery
  // if the SDK already has a newer valid token or the user signed out.
  if(signedOut||(currentToken&&currentToken!==token&&!stale(currentToken)))return;
  incident=true;
  if(!recover()&&!pending&&!needsLogin)notify('offline');
 }
 function local401(){return new Response(JSON.stringify({code:'PGRST301',message:'Session expired. Renew the session before trying again.',details:null,hint:null}),{status:401,headers:{'Content-Type':'application/json'}})}
 async function guardedFetch(input,init){
  if(!enabled())return fetch(input,init);
  let url,token;
  try{
   url=new URL(typeof input==='string'||input instanceof URL?input:input.url,origin);
   const headers=new Headers(init?.headers??input?.headers);
   token=(headers.get('authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1];
  }catch{return fetch(input,init)}
  // Only this project's data and HTTP broadcast endpoints. Auth refresh,
  // login, recovery and other origins always pass through unchanged.
  if(url.origin!==origin||!/^\/(?:rest\/v1\/|storage\/v1\/|realtime\/v1\/api\/broadcast(?:\/|$))/.test(url.pathname)||!userClaims(token))return fetch(input,init);
  if(stale(token)){flag(token);return local401()}
  const response=await fetch(input,init);
  if(response.status===401){
   let expired=stale(token);
   if(!expired)try{const body=await response.clone().json();expired=/\bJWT (?:has )?expired\b/i.test(String(body?.message||body?.msg||''))}catch{}
   if(expired)flag(token);
  }
  return response;
 }
 function authChanged(event,session){
  if(event==='SIGNED_OUT'){
   const wasRecovering=incident;
   generation++;currentToken=null;signedOut=true;pending=false;incident=false;needsLogin=false;failures=0;nextAttempt=0;notify(wasRecovering?'login':'signedout');return;
  }
  if(['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED'].includes(event)&&session?.access_token&&!stale(session.access_token)){
   const changed=currentToken!==session.access_token;currentToken=session.access_token;signedOut=false;
   if(incident||lastState==='login'){
    if(!changed&&pending)return;
    generation++;pending=false;incident=false;needsLogin=false;failures=0;nextAttempt=0;notify('ready');
   }
  }
 }
 return Object.freeze({fetch:guardedFetch,recover,authChanged});
}
if(typeof module==='object'&&module.exports){module.exports={createGuard};return}
if(!root.supabase||root.DartArenaSupabaseClient||!root.fetch)return;
const origin='https://jqpxlbhwvskhjbqrbidk.supabase.co';
let client,notice,noticeText,button;
const inLobby=()=>!document.body?.classList.contains('match-page')&&!document.body?.classList.contains('da-prematch-active')&&/(?:^|\/)(?:index\.html|tournament\.html)?$/.test(location.pathname);
let latestState=null;
function state(value){
 latestState=value;
 if(!inLobby()){notice?.remove();notice=null;return;}
 if(value==='signedout'||value==='ready'){
  notice?.remove();notice=null;
  if(value==='ready')root.dispatchEvent(new CustomEvent('dartarena:session-restored'));
  return;
 }
 const english=()=>root.DartArenaI18n?.getLanguage?.()==='en'||document.documentElement.lang==='en';
 if(!notice){
  notice=document.createElement('div');notice.id='daSessionRecoveryNotice';notice.setAttribute('role','status');notice.setAttribute('data-no-i18n','');
  notice.style.cssText='position:fixed;bottom:16px;left:16px;right:16px;z-index:9999;max-width:650px;margin:auto;padding:12px 16px;background:#102126;color:#ecf7f7;border:1px solid #24d6d0;border-radius:10px;display:flex;align-items:center;flex-wrap:wrap;gap:12px;box-shadow:0 4px 20px #0008';
  noticeText=document.createElement('span');noticeText.style.flex='1';button=document.createElement('button');button.type='button';button.className='outline';
  notice.append(noticeText,button);document.body.appendChild(notice);
 }
 const en=english();
 noticeText.textContent=value==='recovering'?(en?'Reconnecting securely…':'Gjenoppretter tilkoblingen…'):value==='login'?(en?'Session ended. Sign in again.':'Økten er avsluttet. Logg inn på nytt.'):(en?'Connection or session recovery failed. Retry when connected (up to 2 minutes between attempts).':'Tilkobling eller øktgjenoppretting mislyktes. Prøv igjen når du er tilkoblet (inntil 2 minutter mellom forsøk).');
 button.textContent=value==='login'?(en?'Sign in':'Logg inn'):(en?'Retry':'Prøv igjen');button.disabled=value==='recovering';
 button.onclick=()=>{if(value==='login'){root.location.assign('index.html');return}guard.recover({manual:true})};
}
const guard=createGuard({origin,fetch:root.fetch.bind(root),auth:()=>client.auth,onState:state,online:()=>root.navigator.onLine!==false,enabled:inLobby});
client=root.supabase.createClient(origin,'sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK',{global:{fetch:guard.fetch}});
root.DartArenaSupabaseClient=client;
client.auth.onAuthStateChange((event,session)=>{setTimeout(()=>guard.authChanged(event,session),0)});
root.addEventListener('online',()=>guard.recover());
root.addEventListener('focus',()=>guard.recover());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)guard.recover()});
document.addEventListener('dartarena:languagechange',()=>{if(notice&&latestState)state(latestState)});
})(typeof window!=='undefined'?window:globalThis);
