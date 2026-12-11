// Profile-only, lazy-loading record drill-down. Does not query while a match is active.
(function(root){
 'use strict';
 function mount({db,userId,me}){
   const $=id=>document.getElementById(id),dialog=$('profileRecordsDialog'),body=$('profileRecordsBody'),title=$('profileRecordsTitle'),tabs=$('profileRecordsTabs');
   if(!dialog||dialog.dataset.mounted)return;
   dialog.dataset.mounted='1';
   const tr=(no,en)=>root.DartArenaI18n?.getLanguage?.()==='en'?en:no;
   let data=null,inflight=null,kind='average',period='all',epoch=0,page=0,pageBusy=false,pageError=false;
   const pages=new Map();
   const el=(tag,copy,cls)=>{const n=document.createElement(tag);if(copy!=null)n.textContent=copy;if(cls)n.className=cls;return n};
   const labels=()=>({average:tr('501-snitt','501 average'),fastest:tr('Topp 99 raskeste legs','Top 99 fastest legs'),highest:tr('Topp 99 høyeste checkouts','Top 99 highest checkouts')});
   const fmt=v=>Number(v).toLocaleString(root.DartArenaI18n?.getLanguage?.()==='en'?'en-GB':'nb-NO');
   const fmtAvg=v=>v==null?'–':Number(v).toFixed(2);
   const date=v=>{const d=new Date(v);return v&&Number.isFinite(d.getTime())?d.toLocaleDateString(root.DartArenaI18n?.getLanguage?.()==='en'?'en-GB':'nb-NO'):'–'};
   const button=(copy,action,active=false)=>{const b=el('button',copy,'outline');b.type='button';b.setAttribute('aria-pressed',String(active));b.onclick=action;return b};
   async function load(){
     if(data)return data;
     if(!inflight)inflight=(async()=>{
       const {data:result,error}=await db.rpc('get_player_501_records',{p_user_id:userId});
       if(error||!result?.periods||!Array.isArray(result.fastest)||!Array.isArray(result.highest))throw Error('Records unavailable');
       // Resolve the same display-name preference used elsewhere in the profile.
       const people=new Map([...result.fastest,...result.highest,...(result.recent_matches||[])].map(r=>[r.opponent_id,{id:r.opponent_id,username:r.opponent_name}]));
       let names={};try{names=await root.DartArenaProfileLink?.resolve(db,[...people.values()])||{}}catch{}
       return {...result,names};
     })().then(result=>{data=result;return result}).finally(()=>inflight=null);
     return inflight;
   }
   function appendRow(list,r,i,valueLabel,details){
     const item=el('li',null,'profile-record-row'),value=el('strong',valueLabel,'profile-record-value'),content=el('div',null,'profile-record-info');
     const opponent=data.names[r.opponent_id]||r.opponent_name||tr('Spiller','Player');
     content.append(el('b',opponent),el('small',date(r.played_at)+' · '+(r.tournament?tr('Turnering','Tournament'):'Online')+' · '+details));
     item.append(el('span',String(i+1),'profile-record-rank'),value,content);
     if(r.can_open===true&&(r.tournament===true||me===userId||me===r.opponent_id)&&root.DartArenaProfileLink?.valid(r.match_id)){
       const action=el('button',tr('Se statistikk','View stats'),'small-btn');action.type='button';action.onclick=()=>root.open('match-stats.html?id='+encodeURIComponent(r.match_id),'dartarena-match-stats-'+r.match_id);item.append(action);
     }
     list.append(item);
   }
   async function changePage(next){
     if(pageBusy||period!=='all'||kind!=='average'||next<0||next*50>=Number(data.periods.all.matches))return;
     if(next===0||pages.has(next)){page=next;pageError=false;render();return}
     const request=epoch;pageBusy=true;pageError=false;render();
     try{
       const {data:rows,error}=await db.rpc('get_player_501_match_page',{p_user_id:userId,p_offset:next*50});
       if(error||!Array.isArray(rows)||!rows.length)throw Error('Match page unavailable');
       const people=[...new Map(rows.map(r=>[r.opponent_id,{id:r.opponent_id,username:r.opponent_name}])).values()];
       try{Object.assign(data.names,await root.DartArenaProfileLink?.resolve(db,people)||{})}catch{}
       pages.set(next,rows);
       if(request===epoch&&dialog.open&&kind==='average'&&period==='all')page=next;
     }catch{if(request===epoch)pageError=true}
     finally{if(request===epoch){pageBusy=false;if(dialog.open)render()}}
   }
   function render(){
     title.textContent=labels()[kind];
     tabs.replaceChildren(...Object.entries(labels()).map(([key,label])=>button(key==='average'?label:key==='fastest'?tr('Raskeste legs','Fastest legs'):tr('Høyeste checkouts','Highest checkouts'),()=>open(key),key===kind)));
     $('profileRecordsClose').textContent=tr('Lukk','Close');
     body.replaceChildren();
     if(!data)return;
     if(kind==='average'){
       const filters=el('div',null,'profile-record-periods');
       for(const [key,label] of [['10',tr('Siste 10','Last 10')],['50',tr('Siste 50','Last 50')],['all',tr('Alle kamper','All time')]])filters.append(button(label,()=>{epoch++;period=key;page=0;pageBusy=false;pageError=false;render()},period===key));
       const r=data.periods[period]||{},summary=el('div',null,'profile-record-average');
       summary.append(el('strong',fmtAvg(r.average)),el('span',fmt(r.matches||0)+' '+tr('kamper','matches')));
       const detail=el('p',fmt(r.points||0)+' '+tr('poeng','points')+' · '+fmt(r.darts||0)+' '+tr('piler','darts'),'muted compact');
       const note=el('p',tr('Samlet score × 3 / antall piler. Kun tellende, fullførte 501-kamper med kaststatistikk.','Total score × 3 / darts thrown. Eligible completed 501 matches with recorded throws only.'),'muted compact');
       body.append(filters,summary,detail,note);
       const limit=period==='10'?10:50;
       if(!Array.isArray(data.recent_matches)){
         body.append(el('p',tr('Kampoversikten er foreløpig ikke tilgjengelig.','Match list is not available yet.'),'muted compact'));return;
       }
       const matches=period==='all'&&page>0?(pages.get(page)||[]):data.recent_matches.slice(0,limit);
       const offset=period==='all'?page*50:0;
       body.append(el('h3',tr('Kampene bak snittet','Matches behind the average')));
       body.append(el('p',period==='all'&&Number(r.matches)>50?tr('Viser kamp '+fmt(offset+1)+'–'+fmt(offset+matches.length)+' av '+fmt(r.matches)+'. Snittet over inkluderer alle.','Showing matches '+fmt(offset+1)+'–'+fmt(offset+matches.length)+' of '+fmt(r.matches)+'. The average above includes all.'):fmt(matches.length)+' '+tr('kamper · nyeste først','matches · newest first'),'muted compact'));
       if(!matches.length){body.append(el('p',tr('Ingen tellende kamper ennå.','No eligible matches yet.'),'muted history-empty'));return}
       const list=el('ol',null,'profile-record-list profile-average-match-list');
       for(const [i,m] of matches.entries())appendRow(list,m,offset+i,fmtAvg(m.average),fmt(m.points)+' '+tr('poeng','points')+' / '+fmt(m.darts)+' '+tr('piler','darts'));
       body.append(list);
       if(period==='all'&&Number(r.matches)>50){
         const controls=el('div',null,'profile-record-periods');
         const prev=button(tr('Nyere kamper','Newer matches'),()=>changePage(page-1)),next=button(tr('Eldre kamper','Older matches'),()=>changePage(page+1));
         prev.disabled=page===0||pageBusy;next.disabled=(page+1)*50>=Number(r.matches)||pageBusy;
         controls.append(prev,next);body.append(controls);
         if(pageBusy)body.append(el('p',tr('Laster kamper…','Loading matches…'),'muted compact'));
         if(pageError)body.append(el('p',tr('Kunne ikke laste flere kamper. Prøv igjen.','Could not load more matches. Try again.'),'muted compact'));
       }
       return;
     }
     const rows=data[kind].slice(0,99);
     body.append(el('p',rows.length+' '+tr('registrerte legs · nyeste først ved lik rekord','recorded legs · newest first for ties'),'muted compact'));
     if(!rows.length){body.append(el('p',tr('Ingen registrerte rekorder ennå.','No records yet.'),'muted history-empty'));return}
     const list=el('ol',null,'profile-record-list');
     for(const [i,r] of rows.entries()){
       appendRow(list,r,i,kind==='fastest'?fmt(r.darts)+' '+tr('piler','darts'):fmt(r.checkout),'Set '+r.set_no+' / Leg '+r.leg_no);
     }
     body.append(list);
   }
   async function open(next){
     kind=next;pageBusy=false;pageError=false;const request=++epoch;
     if(!dialog.open)dialog.showModal();
     render();if(data)return;
     body.append(el('p',tr('Laster statistikk…','Loading statistics…'),'muted'));
     try{await load();if(request===epoch&&dialog.open)render()}
     catch{if(request!==epoch||!dialog.open)return;body.replaceChildren(el('p',tr('Kunne ikke laste statistikken.','Unable to load statistics.')),button(tr('Prøv igjen','Try again'),()=>open(kind)))}
   }
   $('profileRecordsClose').onclick=()=>dialog.close();
   dialog.addEventListener('close',()=>{epoch++});
   for(const b of document.querySelectorAll('[data-profile-records]'))b.onclick=()=>open(b.dataset.profileRecords);
 }
 root.DartArenaProfileRecords=Object.freeze({mount});
})(window);
