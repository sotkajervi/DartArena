// Owner-only local Pentathlon experiment. No network scoring, no changes to the engine.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.DartArenaSeerPentathlon=api;
})(typeof window==='object'?window:null,function(){
 'use strict';
 function dart(hit){
   if(hit==='MISS')return {n:0,m:0};
   const m=/^([SDT])([1-9]|1[0-9]|20|25)$/.exec(hit||'');
   if(!m||m[1]==='T'&&m[2]==='25')throw Error('Velg et gyldig treff for hver kastet pil.');
   return {n:Number(m[2]),m:{S:1,D:2,T:3}[m[1]]};
 }
 function plan(E,state,hits){
   if(state?.status!=='playing'||state.current.pending.length||!Array.isArray(hits)||hits.length<1||hits.length>3)throw Error('Ingen gyldig, tom tur.');
   const c=state.current,p=c.turn,ds=hits.map(dart);
   if(!ds.every(E.isDart))throw Error('Ugyldig treff.');
   if(c.kind==='x01'){
     let rest=c.remaining[p],score=0,bust=false,checkout=false;
     for(let i=0;i<ds.length;i++){
       const d=ds[i],value=d.n*d.m;score+=value;rest-=value;
       bust=rest<0||rest===1||(rest===0&&d.m!==2);
       checkout=rest===0&&!bust;
       if((bust||checkout)&&i!==ds.length-1)throw Error('Turen sluttet tidligere. Velg riktig antall kastede piler.');
     }
     if(ds.length!==3&&!bust&&!checkout)throw Error('Velg tre piler med mindre turen er avsluttet.');
     const next=E.submitX01(state,{score,bust,doubleConfirmed:checkout,darts:ds.length});
     return {next,label:'SEER: '+(bust?'BUST':checkout?'Utsjekk '+score:String(score)),score:bust?0:score};
   }
   if(!['shanghai','clock','half'].includes(c.kind))throw Error('Øvelsen støttes ikke.');
   if(c.kind!=='clock'&&ds.length!==3)throw Error('Denne øvelsen krever tre piler.');
   let next=state;
   for(let i=0;i<ds.length;i++){
     if(next.status!=='playing'||next.current.turn!==p||next.current.done[p]||
        (i>0&&next.current.pending.length===0))throw Error('Turen er allerede avsluttet. Velg riktig antall piler.');
     next=E.submitDart(next,ds[i]);
   }
   if(next.status==='playing'&&next.current.pending.length)throw Error('Registrer resten av de tre pilene.');
   return {next,label:'SEER: '+ds.map(E.labelDart).join(' · '),score:ds.reduce((a,d)=>a+d.n*d.m,0)};
 }
 // Apply the same visit resolution as X01, but let the Pentathlon engine
 // decide the actual number of darts and all game-specific points.
 function resolve(Core,E,state,hits,tracked,missOnly=false){
   return Core.resolveVisit(hits,tracked,missOnly,values=>{
     const last=values.findLastIndex(h=>h!=null);
     if(last<0||values.slice(0,last+1).some(h=>h==null))return null;
     try{return {...plan(E,state,values.slice(0,last+1)),darts:last+1}}catch{return null}
   });
 }
 function mount({element,db,account,engine,context,commit,layout}){
   const Core=window.DartArenaSeerCore;
   return Core.mountVisitPanel({element,db,account,context,commit,layout,
     resolveResult:(c,hits,tracked,missOnly)=>resolve(Core,engine,c.state,hits,tracked,missOnly),
     logFormat:'dartarena-seer-pentathlon-v1',logPrefix:'dartarena-seer-pentathlon'});
 }
 return Object.freeze({dart,plan,resolve,mount});
});
