// Game adapter only. All camera tracking, removal, diagnostics and UI are shared in SEER Core.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.DartArenaSeerSpecial=api;
})(typeof window==='object'?window:null,function(){
 'use strict';
 const supports=game=>['cricket','half_standard','half_dartcounter'].includes(game);
 function dart(hit){
   if(hit==='MISS')return {n:0,mult:0};
   const m=/^([SDT])([1-9]|1[0-9]|20|25)$/.exec(hit||'');
   if(!m||m[1]==='T'&&m[2]==='25')throw Error('Ugyldig treff.');
   return {n:Number(m[2]),mult:{S:1,D:2,T:3}[m[1]]};
 }
 function plan(E,state,hits){
   if(!supports(state?.game)||state.status!=='playing'||state.paused||!Array.isArray(hits)||hits.length<1||hits.length>3)throw Error('Ingen gyldig tur.');
   const ds=hits.map(dart),kind=E.stageMode(state);
   let next;
   if(kind==='cricket'){
     const darts=ds.map(d=>d.n===25?{target:'B',mult:d.mult}:d.n>=15&&d.n<=20?{target:String(d.n),mult:d.mult}:{target:'MISS',mult:0});
     next=E.submit(state,{darts});
     if(hits.length<3&&next.status==='playing')throw Error('Tre piler kreves med mindre leget er avsluttet.');
   }else{
     if(ds.length!==3)throw Error('Half-It krever tre piler.');
     next=E.submit(state,{darts:ds,exactChoice:state.exactChoice});
   }
   return {next,score:next.visits.at(-1).points,darts:hits.length};
 }
 function resolve(Core,E,state,hits,tracked,missOnly=false){
   return Core.resolveVisit(hits,tracked,missOnly,values=>{
     const last=values.findLastIndex(h=>h!=null);
     if(last<0||values.slice(0,last+1).some(h=>h==null))return null;
     try{return plan(E,state,values.slice(0,last+1))}catch{return null}
   });
 }
 return Object.freeze({supports,dart,plan,resolve});
});
