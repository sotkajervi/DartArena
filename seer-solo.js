// Solo game-rule adapters. The existing shared SEER panel owns all camera tracking,
// correction, removal, uncertainty and recovery. Existing solo games own scoring.
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./seer-core.js'):root.DartArenaSeerCore,
 typeof module==='object'&&module.exports?require('./seer-live-501.js'):root.DartArenaSeerLive501,
 typeof module==='object'&&module.exports?require('./seer-local-special.js'):root.DartArenaSeerSpecial);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.DartArenaSeerSolo=api;
})(typeof window==='object'?window:null,function(Core,X01,Special){
 'use strict';
 function plan(spec,values){
   if(!spec||!Array.isArray(values)||values.length!==3)return null;
   const last=values.findLastIndex(h=>h!==null);
   if(last<0||values.slice(0,last+1).some(h=>Core.points(h)===null))return null;
   if(spec.kind==='sixty_one'){
     const p=X01.proposal(spec.target,values);
     return p?{darts:p.darts,score:p.kind==='checkout'?spec.target:0,hit:p.kind==='checkout'}:null;
   }
   const ds=values.slice(0,last+1).map(Special.dart);
   if(spec.kind==='half'){
     if(ds.length!==3)return null;
     const result=spec.evaluate(ds);
     return {darts:3,score:result.success?result.points:0,physical:ds};
   }
   if(spec.kind==='jdc'){
     const positions=spec.positions;
     if(!positions?.length||ds.length<positions.length||ds.slice(positions.length).some(d=>d.n!==0))return null;
     const codes=positions.map((pos,i)=>Special.jdcCode(ds[i],pos.target,pos.kind==='double'));
     return {darts:positions.length,score:spec.evaluate(codes),codes};
   }
   return null;
 }
 function resolve(spec,hits,tracked,missOnly){
   return Core.resolveVisit(hits,tracked,missOnly,values=>plan(spec,values));
 }
 function attach({context,commit,layout,renderPreview,logPrefix,showTotal=()=>false}){
   let panel=null,locked=false,closed=false;
   const sync=()=>panel?.sync();
   const reset=()=>panel?.reset();
   const stop=()=>panel?.stop();
   async function boot(){
     const mount=document.getElementById('soloSeerMount');
     if(!mount)return;
     try{
       const account=await (window.DartArenaSeerAccount?.loadPlayer||window.DartArenaSeerAccount?.load)?.();
       if(closed||!account?.board)return;
       const fresh=await (window.DartArenaSeerAccount.loadPlayer||window.DartArenaSeerAccount.load)();
       if(closed||!fresh?.board||fresh.userId!==account.userId)return;
       panel=Core.mountVisitPanel({element:mount,db:fresh.db,account:fresh,context,
         resolveResult:(c,hits,tracked,missOnly)=>resolve(c.spec,hits,tracked,missOnly),
         commit(expected,hits){
           const c=context();if(!c||c.state!==expected)return false;
           const result=plan(c.spec,[...hits,...Array(3-hits.length).fill(null)]);
           return !!result&&commit(expected,result);
         },
         layout(enabled){
           locked=!!enabled;document.body.classList.toggle('solo-seer-active',locked);
           layout?.(locked);
         },
         renderPreview,
         logFormat:'dartarena-seer-solo-v1',logPrefix,showTotal,postCommitGuardMs:1000});
       sync();
     }catch(error){locked=false;document.body.classList.remove('solo-seer-active');layout?.(false);mount.hidden=true;console.warn('Solo SEER unavailable',error)}
   }
   window.addEventListener('pagehide',()=>{closed=true},{once:true});
   if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else void boot();
   return {sync,reset,stop,locked:()=>locked};
 }
 return Object.freeze({plan,resolve,attach});
});
