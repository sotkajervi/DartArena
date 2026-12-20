// Shared online SEER host: owner authorization, one visit panel and a manual fallback.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 else root.DartArenaSeerOnlineGames=api;
})(typeof window==='object'?window:null,function(){
 'use strict';
 // Online replay treats a non-double at zero as a checkout from its raw score.
 // Submit an ordinary zero visit for this physical bust, retaining the actual
 // hits in SEER's log. Natural overshoot/rest-one busts are replayable unchanged.
 function pentathlonPlan(E,P,state,hits){
   const p=P.plan(E,state,hits),entry=p.next.current.entries.at(-1);
   if(state.current.kind==='x01'&&entry?.bust&&entry.attempt===state.current.remaining[state.current.turn])
     return {...p,next:E.submitX01(state,{score:0}),score:0};
   // The manual online special-game log stores only target hits or misses.
   // Preserve this format so existing per-dart correction remains usable;
   // the shared SEER diagnostic log still retains every physical hit.
   if(state.current.kind!=='x01'){
     let next=state;
     for(const h of hits){
       const d=P.dart(h),target=E.currentTarget(next);
       const legal=d.n===target.number&&(target.mult?d.m===target.mult:target.type==='double'?d.m===2:true);
       next=E.submitDart(next,legal?d:{n:0,m:0});
     }
     return {...p,next};
   }
   return p;
 }
 function pentathlonResolve(Core,E,P,state,hits,tracked,missOnly){
   return Core.resolveVisit(hits,tracked,missOnly,values=>{
     const last=values.findLastIndex(h=>h!=null);
     if(last<0||values.slice(0,last+1).some(h=>h==null))return null;
     try{return {...pentathlonPlan(E,P,state,values.slice(0,last+1)),darts:last+1}}catch{return null}
   });
 }
 const scripts=new Map();
 async function load(src,ready){
   if(ready())return;
   if(!scripts.has(src))scripts.set(src,new Promise((resolve,reject)=>{
     const el=document.createElement('script');el.src=src;
     el.onload=()=>ready()?resolve():reject(Error('SEER module unavailable'));
     el.onerror=()=>{el.remove();reject(Error('SEER module unavailable'))};document.body.append(el);
   }).catch(e=>{scripts.delete(src);throw e}));
   await scripts.get(src);
 }
 let activeMount=null;
 async function mount({anchor,userId,matchId,context,commit,layout,prepare,resolveResult,logPrefix,showTotal=()=>true,renderPreview,standardHud=false}){
   if(!anchor?.isConnected||!userId||!matchId||activeMount)return null;
   const ticket={};activeMount=ticket;
   let element=null,panel=null,preview=null,closed=false;
   const release=()=>{if(activeMount===ticket)activeMount=null};
   try{
     await load('./seer-account.js?v=20261212-publicbeta1-scorev2all1',()=>!!window.DartArenaSeerAccount);
     const A=window.DartArenaSeerAccount;const a=await (A.loadPlayer||A.load)();
     if(a?.userId!==userId||!a.board||!anchor.isConnected){release();return null}
     const sharedMode=window.DartArenaSeerDigital?.mode({id:matchId},userId);
     if((sharedMode||a.mediaMode)==='manual'){release();return null}
     await load('./seer-core.js?v=20261217-emptyrevision1-scorev2all1-diag1',()=>!!window.DartArenaSeerCore);
     if(prepare)await prepare(load);
     if(!anchor.isConnected){release();return null}
     if(!document.querySelector('link[data-seer-online-css]')){
       const css=document.createElement('link');css.rel='stylesheet';css.href='./seer-core.css?v=20261209-seerdialog1';css.dataset.seerOnlineCss='1';document.head.append(css);
     }
     element=document.createElement('div');element.className='seer-online-game-panel';element.hidden=true;
      if(standardHud){element.id='seerOnlineMount';preview=document.createElement('div');preview.id='seerOnlineRest';preview.className='seer-live-rest';preview.hidden=true}
      anchor.before(element);
     // New game integrations are explicitly opt-in, including after reload.
     panel=window.DartArenaSeerCore.mountVisitPanel({element,db:a.db,account:{...a,defaultEnabled:a.mediaMode==='digital'&&!!window.DartArenaSeerDigital&&window.DartArenaSeerDigital.choice({id:matchId},userId)!==false||['seer','digital'].includes(window.DartArenaSeerDigital?.mode({id:matchId},userId))||(a.isOwner===false||a.scoreEngine==='scorev2')&&['seer','digital'].includes(sharedMode||a.mediaMode)},
       context:()=>closed?null:context(),commit:(expected,hits)=>closed?false:commit(expected,hits),
       layout:(connected,pending)=>{
         layout(!closed&&(!!connected||!!pending));
         const D=window.DartArenaSeerDigital;if(D?.isDigitalStream(document.getElementById('localVideo')?.srcObject)){
           if(!connected&&!pending)D.connection(false);else if(connected&&!pending)D.connection(true);
         }
       },resolveResult,
       logPrefix,logFormat:logPrefix+'-v1',logIdentity:()=>({matchId,game:logPrefix.replace(/^dartarena-seer-(?:online-|tournament-)?/,''),opponent:document.getElementById('remoteVideoName')?.textContent?.trim()}),showTotal,renderPreview:frame=>{
         window.DartArenaSeerDigital?.preview(frame);renderPreview?.(frame);
          if(preview){
            preview.hidden=!frame||!Number.isInteger(frame.context.rest)||!frame.hits.some(Boolean)&&!frame.tracked.some(Boolean);
            if(!preview.hidden){const p=window.DartArenaSeerLive501.previewVisit(frame.context.rest,frame.hits,frame.tracked);preview.dataset.kind=p.kind;preview.textContent=(window.DartArenaI18n?.getLanguage?.()==='en'?'Left: ':'Rest: ')+(p.rest===null?'–':p.rest)+(p.kind==='bust'?' · BUST':p.kind==='checkout'?' · CHECKOUT':'')}
          }
       }});
     const details=element.querySelector('#saDetails');if(details)details.open=true;
      // Use the same existing visit HUD structure and styling as tournament X01.
      if(standardHud){const live=element.querySelector('#saLiveDarts'),footer=element.querySelector('#saFooter');if(live&&footer){const hud=document.createElement('div');hud.className='seer-online-visit';live.before(hud);hud.append(live,footer);live.append(preview)}}
     const stop=()=>{if(closed)return;closed=true;(panel.dispose||panel.stop)();layout(false);element.hidden=true;release()};
     window.addEventListener('pagehide',stop,{once:true});
     return {sync(){if(!closed)panel.sync()},canEditPrevious(){return !closed&&panel.canEditPrevious?.()===true},stop};
   }catch(e){closed=true;if(panel)(panel.dispose||panel.stop)();element?.remove();layout(false);release();console.warn('SEER unavailable; manual scoring remains active',e);return null}
 }
 // Cricket: preserve the physical order and actual number of darts. Hits
 // outside the seven scoring targets are genuine misses, not uncertain slots.
 function cricketDart(hit){
   if(hit==='MISS')return {target:'MISS',mult:0};
   const m=/^([SDT])([1-9]|1[0-9]|20|25)$/.exec(hit||'');
   if(!m||m[1]==='T'&&m[2]==='25')throw Error('Invalid SEER dart');
   const n=Number(m[2]),mult={S:1,D:2,T:3}[m[1]];
   return n===25?{target:'B',mult}:n>=15&&n<=20?{target:String(n),mult}:{target:'MISS',mult:0};
 }
 function cricketPlan(state,hits){
   if(!state||!Array.isArray(hits)||hits.length<1||hits.length>3)return null;
   const targets=['20','19','18','17','16','15','B'],own={...state.own},opp=state.opp;
   let points=Number(state.points),scored=0;const darts=[];
   if(!opp||!Number.isFinite(points)||!Number.isFinite(state.opponentPoints)||!targets.every(t=>Number.isInteger(own[t])&&own[t]>=0&&own[t]<=3&&Number.isInteger(opp[t])&&opp[t]>=0&&opp[t]<=3))return null;
   for(let i=0;i<hits.length;i++){
     let d;try{d=cricketDart(hits[i])}catch{return null}
     darts.push(d);
     if(d.target!=='MISS'){
       const t=d.target,extra=Math.max(0,d.mult-Math.max(0,3-own[t]));
       own[t]=Math.min(3,own[t]+d.mult);
       if(opp[t]<3){const add=extra*(t==='B'?25:Number(t));points+=add;scored+=add}
     }
     if(targets.every(t=>own[t]===3)&&points>=state.opponentPoints){
       if(hits.slice(i+1).some(h=>h!=='MISS'))return null;
       return {darts:i+1,visit:darts,score:scored,won:true};
     }
   }
   return hits.length===3?{darts:3,visit:darts,score:scored,won:false}:null;
 }
 function cricketResolve(Core,state,hits,tracked,missOnly){
   const result=Core.resolveVisit(hits,tracked,missOnly,values=>{
     const last=values.findLastIndex(h=>h!=null);
     if(last<0||values.slice(0,last+1).some(h=>h==null))return null;
     return cricketPlan(state,values.slice(0,last+1));
   });
   return result?{...result,hits:result.hits.slice(0,result.p.darts)}:null;
 }
 function mountCricket(options){
   return mount({...options,resolveResult:(c,hits,tracked,missOnly)=>cricketResolve(window.DartArenaSeerCore,c.state,hits,tracked,missOnly),
     logPrefix:'dartarena-seer-online-cricket',showTotal:()=>false});
 }
 function mountPentathlon(options){
   return mount({...options,standardHud:true,prepare:async load=>{
      await load('./seer-pentathlon.js?v=20261205-x01all1',()=>!!window.DartArenaSeerPentathlon);
      await load('./seer-live-501.js?v=20261215-access2-scorev2all1',()=>!!window.DartArenaSeerLive501);
    },
     resolveResult:(c,hits,tracked,missOnly)=>pentathlonResolve(window.DartArenaSeerCore,options.engine,window.DartArenaSeerPentathlon,c.state.game,hits,tracked,missOnly),
     logPrefix:'dartarena-seer-online-pentathlon',showTotal:c=>c?.state?.game?.current?.kind==='x01'});
 }
 return Object.freeze({mount,mountPentathlon,pentathlonPlan,pentathlonResolve,mountCricket,cricketDart,cricketPlan,cricketResolve});
});
