(()=>{
  if(window.__dartArenaClientErrorLog||!window.supabase)return;
  window.__dartArenaClientErrorLog=true;
  const db=(window.DartArenaSupabaseClient||(window.DartArenaSupabaseClient=window.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK')));
  if(typeof db.auth?.getSession!=='function')return;
  const key='dartarena-client-error-queue-v1',MAX=30,TTL=86400000,delays=[30000,120000,300000];
  const uuid=v=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v||'')?v:null;
  const seen=new Map();let userId=undefined,epoch=0,queue=[],timer=null,sending=false,warned=false;
  function clean(v,limit){
    return String(v??'').replace(/\b(?:data|blob):[^\s"'<>]+/gi,'[resource]')
      .replace(/https?:\/\/[^\s"'<>]+/gi,u=>{try{const x=new URL(u);return x.origin+x.pathname}catch{return '[url]'}})
      .replace(/([?&#](?:[^=\s&]+)=)[^\s"'<>]*/g,'[redacted]')
      .replace(/\bBearer\s+[^\s"'<>]+/gi,'Bearer [redacted]')
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[redacted]')
      .replace(/\b(?:sb_secret_|sbp_)[A-Za-z0-9_-]+/g,'[redacted]')
      .replace(/\b(token|access_token|refresh_token|api[_-]?key|secret|authorization|password)\s*[:=]\s*["']?[^\s,;"'}]+/gi,'$1=[redacted]').slice(0,limit);
  }
  function row(entry){
    return {user_id:userId,page:clean(entry.page||location.pathname.split('/').pop()||'index.html',120),
      match_id:uuid(entry.match_id??new URLSearchParams(location.search).get('id')),
      message:clean(entry.message||'Ukjent feil',1000),source:clean(entry.source,500)||null,
      line_no:Number.isInteger(entry.line_no)?entry.line_no:null,column_no:Number.isInteger(entry.column_no)?entry.column_no:null,
      user_agent:clean(navigator.userAgent,500)};
  }
  function persist(){try{if(userId&&queue.length)sessionStorage.setItem(key,JSON.stringify({user:userId,queue}));else sessionStorage.removeItem(key)}catch{}}
  function warn(){if(!warned){warned=true;console.warn('[DartArena] Feillogg kunne ikke leveres; lokal kø er begrenset.')}} 
  function switchUser(id){
    if(id===userId)return;epoch++;if(timer!==null){clearTimeout(timer);timer=null}queue=[];seen.clear();warned=false;userId=id;
    try{const old=JSON.parse(sessionStorage.getItem(key)||'null');
      if(id&&old?.user===id&&Array.isArray(old.queue))queue=old.queue.filter(x=>x?.row?.user_id===id&&Number.isFinite(x.at)&&Date.now()-x.at<TTL&&Number.isInteger(x.attempt)&&x.attempt>=0&&x.attempt<4).slice(-MAX).map(x=>({row:row(x.row),at:x.at,attempt:x.attempt,next:Number.isFinite(x.next)?Math.min(x.next,Date.now()+300000):Date.now()}));
    }catch{}persist();schedule();
  }
  function schedule(){
    if(timer!==null){clearTimeout(timer);timer=null}
    if(!userId||sending||!queue.length||navigator.onLine===false)return;
    timer=setTimeout(()=>{timer=null;void flush()},Math.max(0,queue[0].next-Date.now()));
  }
  function enqueue(entry,expectedUser){
    if(!userId||expectedUser&&expectedUser!==userId)return false;
    const r=row(entry),now=Date.now(),sig=JSON.stringify([r.page,r.match_id,r.message,r.source,r.line_no]);
    if(seen.has(sig)&&now-seen.get(sig)<15000)return true;
    if(seen.size>=100)seen.clear();seen.set(sig,now);
    if(queue.length>=MAX){warn();return true}
    queue.push({row:r,at:now,attempt:0,next:now});persist();schedule();return true;
  }
  async function flush(){
    if(sending||!userId||navigator.onLine===false)return;
    while(queue.length&&Date.now()-queue[0].at>=TTL)queue.shift();
    if(!queue.length){persist();return}
    const item=queue[0],generation=epoch;if(item.next>Date.now()){schedule();return}
    sending=true;let retry=false,ok=false,timeout=null;
    try{
      // Session identity is checked again immediately before any insert.
      const session=await db.auth.getSession();if(generation!==epoch)return;
      if(session?.data?.session?.user?.id!==item.row.user_id){switchUser(session?.data?.session?.user?.id||null);return}
      const controller=new AbortController();timeout=setTimeout(()=>controller.abort(),8000);
      const request=db.from('client_error_logs').insert({...item.row,created_at:new Date(item.at).toISOString()});
      const result=await request.abortSignal(controller.signal);
      ok=!!result&&!result.error;
      const status=Number(result?.status||0);
      retry=!ok&&(status===0||status===408||status===429||status>=500);
    }catch{retry=true}finally{
      if(timeout!==null)clearTimeout(timeout);
      if(generation===epoch&&queue[0]===item){
        if(ok)queue.shift();else if(retry&&item.attempt<delays.length){item.next=Date.now()+delays[item.attempt++];warn()}else{queue.shift();warn()}
        persist();
      }
      sending=false;schedule();
    }
  }
  window.DartArenaClientErrorLog=Object.freeze({enqueue,clean});
  let authChanged=false;
  db.auth.onAuthStateChange?.((event,session)=>{authChanged=true;switchUser(session?.user?.id||null)});
  db.auth.getSession().then(({data})=>{if(!authChanged)switchUser(data?.session?.user?.id||null)}).catch(()=>{});
  window.addEventListener('online',schedule);
  window.addEventListener('error',e=>{
    if(e.target&&e.target!==window){
      const tag=e.target.tagName||'resource',src=e.target.src||e.target.href||'';
      enqueue({message:'Ressursfeil: '+tag,source:src});return;
    }
    enqueue({message:e.message||'JavaScript-feil',source:e.filename,line_no:e.lineno,column_no:e.colno});
  },true);
  window.addEventListener('unhandledrejection',e=>{
    const r=e.reason;enqueue({message:'Unhandled promise: '+(r?.message||String(r||'ukjent')),source:r?.stack?String(r.stack).split('\n')[1]||'promise':''});
  });
})();
