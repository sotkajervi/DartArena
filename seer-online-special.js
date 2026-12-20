// Shared online adapters for timed 61 and ordered JDC targets.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerOnlineSpecial=api;
})(typeof window==='object'?window:null,function(){
 'use strict';
 function sixtyPlan(X01,target,hits){
   if(!Array.isArray(hits)||hits.length<1||hits.length>3)return null;
   const p=X01.proposal(target,[...hits,...Array(3-hits.length).fill(null)]);
   return p?{...p,result:p.kind==='checkout'?'hit':'miss'}:null;
 }
 function sixtyResolve(Core,X01,target,hits,tracked,missOnly){
   return Core.resolveVisit(hits,tracked,missOnly,values=>sixtyPlan(X01,target,values));
 }
 function jdcPlan(S,pos,hits){
   if(!pos||!Array.isArray(hits)||!Number.isInteger(pos.max)||pos.max<1||pos.max>3||
     hits.length<pos.max||hits.slice(pos.max).some(h=>h!==null&&h!=='MISS'))return null;
   let darts;try{darts=hits.slice(0,pos.max).map(S.dart)}catch{return null}
   const codes=darts.map((d,i)=>S.jdcCode(d,pos.kind==='double'?pos.targets[i]:pos.target,pos.kind==='double'));
   const score=pos.kind==='double'?codes.reduce((n,h,i)=>n+(h==='H'?(pos.targets[i]==='BULL'?100:50):0),0):
     codes.reduce((n,h)=>n+Number(pos.target)*({M:0,S:1,D:2,T:3}[h]),0)+(['S','D','T'].every(h=>codes.includes(h))?100:0);
   return {darts:pos.max,codes,score};
 }
 function jdcResolve(Core,S,pos,hits,tracked,missOnly){
   const result=Core.resolveVisit(hits,tracked,missOnly,values=>jdcPlan(S,pos,values));
   return result?{...result,hits:result.hits.slice(0,pos.max)}:null;
 }
 // One host per room, no background writes or replay on failed acknowledgement.
 function host({anchor,user,match,context,send,refresh,render,layout,resolveResult,logPrefix,prepare,message}){
   let panel=null,attempted=false,mounting=false,locked=false,busy=false,uncertain=false,retry=null,closed=false;
   const blocked=()=>locked||busy||uncertain;
   const tr=(no,en)=>window.DartArenaI18n?.getLanguage?.()==='en'?en:no;
   const redraw=()=>{layout(blocked());render()};
   function setLock(value){const next=!!value;if(next===locked)return;locked=next;redraw()}
   function current(){return !busy&&!uncertain&&!closed?context():null}
   function recovered(){if(uncertain){uncertain=false;clearTimeout(retry);retry=null;redraw()}}
   async function reload(){await refresh();recovered()}
   async function commit(expected,hits){
     if(!locked||current()?.state!==expected)return false;
     busy=true;redraw();message(tr('Registrerer SEER…','Recording SEER…'));
     let accepted=false;
     try{
       const result=await send(expected,hits);
       if(!result)return false;
       accepted=true;await reload();message(tr('SEER registrert.','SEER recorded.'));return true;
     }catch(e){
       uncertain=true;
       try{await reload()}catch{if(!retry)retry=setTimeout(()=>{retry=null;reload().catch(()=>{})},1500)}
       message(tr('Kontroller kastloggen. Ingen automatisk ny registrering.','Check the visit history. No automatic retry.'));
       return accepted;
     }finally{busy=false;redraw();setTimeout(sync,0)}
   }
   function sync(){
     if(closed)return;
     const m=match();
     if(m&&m.status!=='playing'){
       if(!busy&&panel){panel.stop();panel=null}
       return;
     }
     if(panel){panel.sync();return}
     if(attempted||mounting||!m?.id||!user()||!anchor?.isConnected)return;
     attempted=true;mounting=true;
     window.DartArenaSeerOnlineGames.mount({anchor,userId:user(),matchId:m.id,context:current,commit,layout:setLock,resolveResult,
       logPrefix,prepare,showTotal:()=>false
     }).then(p=>{panel=p;if(closed||match()?.status!=='playing'){panel?.stop();panel=null}else panel?.sync()}).finally(()=>{mounting=false});
   }
   window.addEventListener('focus',()=>{if(uncertain&&!busy)reload().catch(()=>{})});
   window.addEventListener('pagehide',()=>{closed=true;clearTimeout(retry);panel?.stop()},{once:true});
   return {blocked,sync,recovered};
 }
 const prepare=async load=>{
   await load('./seer-live-501.js?v=20261215-access2-scorev2all1',()=>!!window.DartArenaSeerLive501);
   await load('./seer-local-special.js?v=20261205-x01all1',()=>!!window.DartArenaSeerSpecial);
 };
 function bootSixty(){
   if(window.DartArenaSixtyOneSeer)return;
   const anchor=$('hitBtn')?.parentElement;if(!anchor)return;
   let token=null,bridge=null;
   const dialogs=()=>['sixtyOneLegBreakDialog','sixtyOneHistoryDialog'].some(id=>$(id)?.open);
   function context(){
     if(!m||!state||!profile||submitting||finalizing||!state.game_started_at||state.is_paused||dialogs()||!canAct()||!m.updated_at||!state.updated_at)return null;
     const target=ownTarget(),key=JSON.stringify([m.id,m.updated_at,state.updated_at,m.current_leg,target,ownAttempts()]);
     if(!token||token.key!==key)token={key,revision:m.updated_at,stateRevision:state.updated_at,target};
     return {state:token,player:m.player1_id===profile.id?0:1,stage:'61_'+target};
   }
   const baseRender=render,baseRefresh=refreshGame,baseAction=actionAllowedNow,baseUndo=$('undoBtn').onclick;
   actionAllowedNow=function(){return !bridge?.blocked()&&baseAction()};
   $('undoBtn').onclick=function(...args){if(!bridge?.blocked())return baseUndo?.apply(this,args)};
   bridge=host({anchor,user:()=>profile?.id,match:()=>m,context,
     async send(expected,hits){
       const p=sixtyPlan(window.DartArenaSeerLive501,expected.target,hits);if(!p)return false;
       const {data,error}=await db.rpc('submit_seer_sixty_one_attempt',{p_match_id:matchId,p_expected_updated_at:expected.revision,p_expected_state_at:expected.stateRevision,p_expected_target:expected.target,p_result:p.result});
       if(error||!data)throw error||Error('Missing acknowledgement');
       return true;
     },
     refresh:async()=>{await refreshGame();if(m?.status==='finished')try{await setPlayersUnavailable()}catch{}},
     render:()=>{if(m&&profile&&state)render()},
     layout:active=>{anchor.hidden=active;document.body.classList.toggle('seer-61-active',active)},
     resolveResult:(c,hits,tracked,missOnly)=>sixtyResolve(window.DartArenaSeerCore,window.DartArenaSeerLive501,c.state.target,hits,tracked,missOnly),
     logPrefix:'dartarena-seer-online-61',prepare,message:s=>{$('matchMessage').textContent=s}
   });
   window.DartArenaSixtyOneSeer=bridge;
   render=function(...args){const value=baseRender.apply(this,args);if(bridge.blocked())for(const id of ['hitBtn','missBtn','undoBtn'])$(id).disabled=true;bridge.sync();return value};
   refreshGame=async function(...args){const value=await baseRefresh.apply(this,args);bridge.recovered();return value};
   $('sixtyOneLegBreakDialog')?.addEventListener('close',()=>bridge.sync());
   $('sixtyOneHistoryDialog')?.addEventListener('close',()=>bridge.sync());
   bridge.sync();
 }
 return Object.freeze({sixtyPlan,sixtyResolve,jdcPlan,jdcResolve,host,prepare,bootSixty});
});
