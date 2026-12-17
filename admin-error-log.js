(()=>{
  if(window.__dartArenaAdminErrorLog||!window.supabase)return;
  window.__dartArenaAdminErrorLog=true;
  const db=(window.DartArenaSupabaseClient||(window.DartArenaSupabaseClient=window.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK')));
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let box=null,loadSerial=0,filter='all',reviewFilter='open';
  const date=t=>new Date(t).toLocaleString('nb-NO');
  function classify(message){
    if(/^X01 score: invalid_(score|checkout)(?:\s|$)/.test(message))return 'input';
    if(/^X01 score: (stale_server_state|entry_invalidated|stale_input|turn_not_current|checkout_state_changed)(?:\s|$)/.test(message))return 'sync';
    return 'system';
  }
  function groupRows(rows){
    const groups=new Map(),bursts=new Map();
    const sorted=[...rows].sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
    for(const r of sorted){
      const identity=[r.user_id||r.username||'',r.match_id||'',r.page||''];
      const resource=/^Ressursfeil: (SCRIPT|LINK)$/.test(r.message||'');
      const at=Date.parse(r.created_at);
      let key=JSON.stringify([...identity,r.message||'',r.source||'',r.line_no||null]);
      if(resource&&Number.isFinite(at)&&(r.user_id||r.username)){
        const scope=JSON.stringify(identity);
        let burst=bursts.get(scope);
        if(!burst||at-burst.first>10000){
          burst={first:at,key:JSON.stringify(['resource',...identity,r.id])};bursts.set(scope,burst);
        }
        key=burst.key;
      }
      let g=groups.get(key);
      if(!g){g={...r,count:0,first:r.created_at,last:r.created_at,events:[],type:classify(r.message||''),resource};groups.set(key,g)}
      g.count++;g.events.push(r);g.last=r.created_at;
    }
    for(const g of groups.values()){
      if(g.resource&&g.count>1){g.resourceCount=new Set(g.events.map(e=>e.source||e.message)).size;g.message='Ressursfeil: sidelasting · '+g.resourceCount+' ulike ressurser'}
    }
    return [...groups.values()].sort((a,b)=>Date.parse(b.last)-Date.parse(a.last));
  }
  function renderRows(list,rows,filter){
    const open=rows.filter(r=>!r.reviewed),reviewed=rows.filter(r=>r.reviewed);
    const selected=reviewFilter==='open'?open:reviewFilter==='reviewed'?reviewed:rows;
    const groups=groupRows(selected),visible=groups.filter(g=>filter==='all'||g.type===filter);
    const labels={system:'System / nettverk',sync:'Synkronisering',input:'Brukerinput'};
    const colors={system:'#ffb2b7',sync:'#e5bf75',input:'#9cb4b8'};
    list.innerHTML='<div class="muted" style="margin:0 0 12px">'+open.length+' ubehandlede · '+reviewed.length+' behandlet (siste 100 registreringer, inntil 30 dager)</div>'+
      (visible.length?visible.map(g=>`<div style="padding:12px;border:1px solid var(--line);border-radius:10px;background:#091416;margin:0 0 8px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><strong>${esc(g.username||'Ukjent')} • ${esc(g.page)}</strong><span style="color:${colors[g.type]};font-size:12px;font-weight:800">${labels[g.type]} · ×${g.count}</span></div>
      <div style="margin:7px 0;color:${colors[g.type]};overflow-wrap:anywhere">${esc(g.message)}</div><small>Siste: ${esc(date(g.last))}${g.count>1?' · Første: '+esc(date(g.first)):''}</small>
      <details style="margin-top:8px"><summary style="cursor:pointer;color:#9cb4b8;font-size:12px">Detaljer og registreringer</summary>
      <div class="muted" style="font-size:11px;overflow-wrap:anywhere;margin:6px 0">Kamp-ID: ${esc(g.match_id||'–')} · Kilde: ${esc(g.source||'–')}</div>
      ${g.events.map(e=>'<div class="muted" style="font-size:11px;padding:3px 0;overflow-wrap:anywhere">'+esc(date(e.created_at))+' · '+esc(e.message||'')+(e.source?' · '+esc(e.source):'')+(e.line_no?':'+esc(e.line_no)+(e.column_no?':'+esc(e.column_no):''):'')+(e.reviewed?' · Behandlet':'')+'</div>').join('')}</details>${g.events.some(e=>!e.reviewed)?'<button type="button" class="outline" data-review-group="'+visible.indexOf(g)+'" style="margin-top:8px">Marker som behandlet</button>':''}</div>`).join(''):'<p class="muted">Ingen registreringer i denne kategorien.</p>');
    for(const b of list.querySelectorAll('[data-review-group]'))b.onclick=async()=>{
      const g=visible[Number(b.dataset.reviewGroup)],ids=g?.events.filter(e=>!e.reviewed).map(e=>e.id)||[];
      if(!ids.length||ids.some(id=>!Number.isSafeInteger(Number(id))||Number(id)<=0))return;
      b.disabled=true;const serial=loadSerial;
      try{
        const {data:session}=await db.auth.getSession();if(serial!==loadSerial||!session?.session?.user)return;
        const {data:admin,error:authError}=await db.rpc('is_admin');if(serial!==loadSerial||authError||admin!==true)throw Error('Adminrettigheter kreves.');
        const {error}=await db.from('client_error_reviews').insert(ids.map(log_id=>({log_id})));
        if(error&&error.code!=='23505')throw error;
        if(serial===loadSerial)await load();
      }catch{if(serial===loadSerial){b.disabled=false;b.textContent='Kunne ikke markere – prøv igjen'}}
    };
  }
  async function load(){
    const serial=++loadSerial,list=box.querySelector('[data-list]'),filters=box.querySelector('[data-error-filters]'),reviewFilters=box.querySelector('[data-review-filters]');
    filters.replaceChildren();reviewFilters.replaceChildren();list.innerHTML='<p class="muted">Laster…</p>';
    const {data,error}=await db.rpc('admin_recent_client_errors',{p_limit:100});
    if(serial!==loadSerial)return;
    if(error){list.textContent='Kunne ikke hente feillogg.';return}
    const rows=data||[];
    const ids=rows.map(r=>r.id);
    const reviews=ids.length?await db.from('client_error_reviews').select('log_id').in('log_id',ids):{data:[]};
    if(serial!==loadSerial)return;
    if(reviews.error){list.textContent='Kunne ikke hente behandlingsstatus.';return}
    const done=new Set((reviews.data||[]).map(r=>String(r.log_id)));for(const r of rows)r.reviewed=done.has(String(r.id));
    reviewFilters.replaceChildren(...[['open','Ubehandlet'],['reviewed','Behandlet'],['all','Alle statuser']].map(([id,label])=>{
      const b=document.createElement('button');b.type='button';b.className='outline';b.textContent=label;b.setAttribute('aria-pressed',String(id===reviewFilter));
      b.onclick=()=>{reviewFilter=id;for(const item of reviewFilters.children)item.setAttribute('aria-pressed',String(item===b));renderRows(list,rows,filter)};return b;
    }));
    filters.replaceChildren(...[['all','Alle'],['system','System / nettverk'],['sync','Synkronisering'],['input','Brukerinput']].map(([id,label])=>{
      const b=document.createElement('button');b.type='button';b.className='outline';b.textContent=label;b.setAttribute('aria-pressed',String(id===filter));
      b.onclick=()=>{filter=id;for(const item of filters.children)item.setAttribute('aria-pressed',String(item===b));renderRows(list,rows,filter)};
      return b;
    }));
    renderRows(list,rows,filter);
  }
  function modal(){
    if(box)return box;
    box=document.createElement('div');box.className='modal hidden';
    box.innerHTML='<div class="modal-backdrop" data-close></div><section class="card challenge-modal-card" style="width:min(850px,96vw);max-height:84vh;overflow:auto"><div class="heading"><div><small>ADMIN</small><h2>Feillogg</h2></div><button class="outline" data-close>Lukk</button></div><div data-review-filters style="display:flex;gap:7px;flex-wrap:wrap;margin:12px 0"></div><div data-error-filters style="display:flex;gap:7px;flex-wrap:wrap;margin:12px 0"></div><style>[data-error-filters] button[aria-pressed=true],[data-review-filters] button[aria-pressed=true]{border-color:#00eaf4;color:#00eaf4;background:#103338}</style><div data-list></div></section>';
    document.body.appendChild(box);box.querySelectorAll('[data-close]').forEach(x=>x.onclick=()=>{loadSerial++;box.classList.add('hidden');box.querySelector('[data-list]').replaceChildren()});return box;
  }
  async function boot(){
    const {data:{session}}=await db.auth.getSession();if(!session?.user)return;
    const {data:isAdmin}=await db.rpc('is_admin');if(!isAdmin)return;
    const host=document.getElementById('lobbyStatsActions');if(!host)return;
    const btn=document.createElement('button');btn.id='adminErrorLogBtn';btn.className='small-btn lobby-utility-btn';btn.innerHTML='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="17" height="17" style="vertical-align:-3px;margin-right:5px;fill:none;stroke:#00eaf4;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M12 11v4M12 18h.01"/></svg><span>Feillogg</span>';btn.onclick=()=>{modal().classList.remove('hidden');load()};host.appendChild(btn);
  }
  db.auth.onAuthStateChange?.((event)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='USER_UPDATED'){loadSerial++;if(box){box.classList.add('hidden');box.querySelector('[data-list]').replaceChildren()}}});
  boot().catch(()=>{});
})();
