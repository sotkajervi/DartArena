// Owner-only Half-It bridge. Tracking, corrections and removal use the shared SEER panel.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 else {root.DartArenaSeerHalfIt=api;api.boot()}
})(typeof window==='object'?window:null,function(){
 'use strict';
 function dart(hit){
   if(hit==='MISS')return {n:0,mult:0};
   const m=/^([SDT])([1-9]|1[0-9]|20|25)$/.exec(hit||'');
   if(!m||m[1]==='T'&&m[2]==='25')throw Error('Invalid SEER dart');
   return {n:Number(m[2]),mult:{S:1,D:2,T:3}[m[1]]};
 }
 function plan(hits,target=null){
   if(!Array.isArray(hits)||hits.length!==3)return null;
   let visit;try{visit=hits.map(dart)}catch{return null}
   if(target!==null){
     if(!Number.isInteger(target)||target<1||target>180)return null;
     visit[0].exact_target=target;
   }
   return {darts:3,visit,score:visit.reduce((n,d)=>n+d.n*d.mult,0)};
 }
 function resolve(Core,hits,tracked,missOnly,target){return Core.resolveVisit(hits,tracked,missOnly,h=>plan(h,target))}
 function boot(){
   if(window.DartArenaHalfItSeer)return;
   let panel=null,mounting=false,locked=false,uncertain=false,token=null,chosen=null,choiceKey=null;
   let refreshRetry=null;
   const standard=document.body.dataset.halfItMode==='standard';
   const tr=(no,en)=>window.DartArenaI18n?.getLanguage?.()==='en'?en:no;
   const anchor=$('halfDarts');if(!anchor)return;
   const choice=document.createElement('div');choice.hidden=true;anchor.before(choice);
   const matchKey=()=>m&&profile?[m.id,m.updated_at,m.current_leg,m.turn_player_id,currentRoundNo()].join(':'):null;
   const own=()=>m?.status==='playing'&&m.turn_player_id===profile?.id;
   const exact=()=>!standard&&currentRound()?.type==='exact';
   const options=()=>!standard&&typeof state!=='undefined'&&Array.isArray(state?.exact_options)?state.exact_options.map(Number).filter(Number.isInteger):[];
   const dialogs=()=>['halfCorrectionDialog','halfLegBreakDialog'].some(id=>$(id)?.open);
   function updateChoice(){
     const key=matchKey();if(key!==choiceKey){choiceKey=key;chosen=null;choice.replaceChildren()}
     const visible=locked&&!uncertain&&!submitting&&own()&&exact()&&!dialogs();
     choice.hidden=!visible;
     if(!visible)return;
     if(choice.childElementCount)return;
     const label=document.createElement('label');label.textContent=tr('Velg måltall før kast: ','Choose target before throwing: ');
     const select=document.createElement('select'),empty=document.createElement('option');empty.value='';empty.textContent='–';select.append(empty);
     for(const n of options()){const o=document.createElement('option');o.value=String(n);o.textContent=n===121?'121+':String(n);select.append(o)}
     select.value=chosen===null?'':String(chosen);select.disabled=chosen!==null;
     select.onchange=()=>{const n=Number(select.value);if(chosen!==null||!own()||!locked||!options().includes(n))return;chosen=n;select.disabled=true;panel?.sync()};
     label.append(select);choice.append(label);
   }
   function context(){
     if(!own()||submitting||uncertain||dialogs()||selectedDarts.length||!m.updated_at)return null;
     const round=currentRoundNo(),key=matchKey();
     if(!Number.isInteger(round)||round<1||round>12||exact()&&(choiceKey!==key||!options().includes(chosen)))return null;
     const target=exact()?chosen:null,rev=m.updated_at;
     if(!token||token.key!==key||token.target!==target)token={key,target,revision:rev,round};
     return {state:token,player:m.player1_id===profile.id?0:1,stage:(standard?'standard_':'dartcounter_')+round};
   }
   function redraw(){if(m&&profile)render()}
   window.DartArenaHalfItSeer=Object.freeze({locked:()=>locked||uncertain});
   function layout(value){
     const next=!!value;if(next===locked)return;
     locked=next;
     if(!next){chosen=null;choiceKey=null;choice.replaceChildren()}
     document.body.classList.toggle('seer-half-it-active',locked);
     redraw();updateChoice();
   }
   const originalRefresh=refreshGame;
   refreshGame=async function(...args){
     const result=await originalRefresh.apply(this,args);
     if(uncertain){uncertain=false;clearTimeout(refreshRetry);refreshRetry=null;redraw()}
     return result;
   };
   async function commit(expected,hits){
     const c=context();if(!locked||!c||c.state!==expected)return false;
     const p=plan(hits,expected.target);if(!p)return false;
     submitting=true;renderEntry();$('matchMessage').textContent=tr('Registrerer SEER-runde…','Recording SEER visit…');
     let accepted=false;
     try{
       const {data,error}=await db.rpc('submit_seer_half_it_visit',{p_match_id:matchId,p_expected_updated_at:expected.revision,p_expected_round:expected.round,p_darts:p.visit});
       if(error||!data)throw error||Error('Missing score acknowledgement');
       accepted=true;selectedDarts=[];selectedMult=1;
       try{await refreshGame()}catch{uncertain=true;throw Error('Score saved; state refresh failed')}
       $('matchMessage').textContent=data.success?('+'+Number(data.points_scored||0)+' '+tr('poeng','points')):tr('Score halvert til ','Score halved to ')+Number(data.score_after||0);
       if(m.status==='finished')try{await setPlayersUnavailable()}catch(e){console.warn('Half-It presence update failed',e)}
       return true;
     }catch(e){
       uncertain=true;
       try{await refreshGame()}catch{
         if(!refreshRetry)refreshRetry=setTimeout(()=>{refreshRetry=null;refreshGame().catch(()=>{})},1500);
       }
       $('matchMessage').textContent=tr('Kontroller kastloggen. Runden sendes ikke på nytt automatisk.','Check the visit history. The visit is not retried automatically.');
       return accepted;
     }finally{submitting=false;redraw();setTimeout(()=>panel?.sync(),0)}
   }
   const style=document.createElement('style');style.textContent='.seer-half-it-active #halfPad,.seer-half-it-active #halfDarts,.seer-half-it-active .half-actions{display:none!important}';document.head.append(style);
   const base=render;
   function sync(){
     updateChoice();
     if(m?.status!=='playing'){if(!submitting&&panel){panel.stop();panel=null}return}
     if(panel){panel.sync();return}
     if(mounting||!profile||!window.DartArenaSeerOnlineGames||!m.id)return;
     mounting=true;
     window.DartArenaSeerOnlineGames.mount({anchor:choice,userId:profile.id,matchId:m.id,context,commit,layout,
       resolveResult:(c,hits,tracked,missOnly)=>resolve(window.DartArenaSeerCore,hits,tracked,missOnly,c.state.target),
       logPrefix:'dartarena-seer-online-half-it-'+(standard?'standard':'dartcounter'),showTotal:()=>false
     }).then(p=>{panel=p;if(m?.status!=='playing'){panel?.stop();panel=null}else panel?.sync()}).finally(()=>{mounting=false});
   }
   // No repeated owner requests on normal-player renders.
   let attempted=false;
   render=function(...args){const value=base.apply(this,args);if(panel||!attempted&&m?.status==='playing'&&profile){attempted=true;sync()}return value};
   for(const id of ['halfCorrectionDialog','halfLegBreakDialog'])$(id)?.addEventListener('close',()=>{updateChoice();panel?.sync()});
   window.addEventListener('focus',()=>{if(uncertain&&!submitting)refreshGame().catch(()=>{})});
   window.addEventListener('pagehide',()=>{clearTimeout(refreshRetry);panel?.stop()},{once:true});
   if(m&&profile){attempted=true;sync()}
 }
 return Object.freeze({dart,plan,resolve,boot});
});
