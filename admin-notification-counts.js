(function(w){
'use strict';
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

async function errorRows(db){
 const {data,error}=await db.rpc('admin_recent_client_errors',{p_limit:100});if(error)throw error;
 const rows=(data||[]).map(r=>({...r})),ids=rows.map(r=>r.id);
 const reviews=ids.length?await db.from('client_error_reviews').select('log_id').in('log_id',ids):{data:[]};
 if(reviews.error)throw reviews.error;
 const done=new Set((reviews.data||[]).map(r=>String(r.log_id)));
 for(const r of rows)r.reviewed=done.has(String(r.id));
 return rows;
}
async function newReports(db){
 const results=await Promise.all(['issue_reports','player_reports'].map(table=>db.from(table).select('id',{count:'exact',head:true}).eq('status','new')));
 if(results.some(r=>r.error||!Number.isSafeInteger(r.count)||r.count<0))throw Error('Report count unavailable');
 return results.reduce((n,r)=>n+r.count,0);
}
const api={groupRows,errorRows,newReports};
if(typeof module==='object'&&module.exports){module.exports=api;return}
w.DartArenaAdminCounts=api;
const d=w.document,main=d.getElementById('daAdminCenterBtn'),panel=d.getElementById('daAdminCenterContent');
if((!main&&!panel)||!w.supabase)return;
const db=w.DartArenaSupabaseClient||(w.DartArenaSupabaseClient=w.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK'));
let reports=null,errors=null,epoch=0,busy=false,rerun=false;
const style=d.createElement('style');style.textContent='.da-admin-count{display:inline-flex!important;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 5px;margin-left:6px;box-sizing:border-box;border-radius:999px;background:#d52f45;color:#fff;font:800 11px/1 system-ui;white-space:nowrap;flex:0 0 auto;vertical-align:middle}.da-admin-count[hidden]{display:none!important}';d.head.append(style);
function badge(id,n,no,en){
 const b=d.getElementById(id);if(!b)return;
 let tag=b.querySelector('.da-admin-count');
 if(n==null||n===0){tag?.remove();return}
 if(!tag){tag=d.createElement('span');tag.className='da-admin-count';tag.setAttribute('data-no-i18n','');b.append(tag)}
 tag.textContent=n>999?'999+':String(n);
 const label=w.DartArenaI18n?.getLanguage()==='en'?en:no;
 tag.title=n+' '+label;tag.setAttribute('aria-label',tag.title);
}
function paint(){
 badge('daIssueAdminBtn',reports,'nye rapporter','new reports');
 badge('adminErrorLogBtn',errors,'ubehandlede feilgrupper','unreviewed error groups');
 badge('daAdminCenterBtn',reports==null||errors==null?null:reports+errors,'nye rapporter og ubehandlede feilgrupper','new reports and unreviewed error groups');
}
function clear(){epoch++;reports=errors=null;paint()}
async function refresh(){
 if(d.hidden||w.navigator?.onLine===false)return;
 if(busy){rerun=true;return}
 busy=true;const token=epoch;
 try{
   const {data,error}=await db.auth.getSession();if(token!==epoch)return;
   const uid=data?.session?.user?.id;
   if(error||!uid){clear();return}
   const role=await db.rpc('is_admin');if(token!==epoch)return;
   if(role.error||role.data!==true){clear();return}
   const [r,e]=await Promise.allSettled([newReports(db),errorRows(db).then(rows=>groupRows(rows.filter(x=>!x.reviewed)).length)]);
   if(token!==epoch)return;
   const session=await db.auth.getSession();if(token!==epoch||session.error||session.data?.session?.user?.id!==uid){if(token===epoch)clear();return}
   reports=r.status==='fulfilled'?r.value:null;errors=e.status==='fulfilled'?e.value:null;paint();
 }catch{if(token===epoch)clear()}
 finally{busy=false;if(rerun){rerun=false;void refresh()}}
}
const host=d.getElementById('lobbyStatsActions');
if(host&&w.MutationObserver)new w.MutationObserver(paint).observe(host,{childList:true});
db.auth.onAuthStateChange?.((event)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='USER_UPDATED'){clear();if(event!=='SIGNED_OUT')setTimeout(refresh,0)}});
d.addEventListener('visibilitychange',()=>{if(!d.hidden)refresh()});
d.addEventListener('dartarena:languagechange',paint);
w.addEventListener('dartarena:admin-counts-changed',refresh);
w.addEventListener('dartarena:lobby-ready',refresh);
w.addEventListener('dartarena:lobby-left',clear);
w.addEventListener('online',refresh);
setInterval(refresh,60000);void refresh();
})(typeof window!=='undefined'?window:globalThis);
