// Game adapter only. All camera tracking, removal, diagnostics and UI are shared in SEER Core.
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./seer-live-501.js'):root.DartArenaSeerLive501);if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.DartArenaSeerSpecial=api;
})(typeof window==='object'?window:null,function(X01){
 'use strict';
 const supports=game=>['cricket','half_standard','half_dartcounter','sixty_one','jdc','chicago'].includes(game);
 function dart(hit){
   if(hit==='MISS')return {n:0,mult:0};
   const m=/^([SDT])([1-9]|1[0-9]|20|25)$/.exec(hit||'');
   if(!m||m[1]==='T'&&m[2]==='25')throw Error('Ugyldig treff.');
   return {n:Number(m[2]),mult:{S:1,D:2,T:3}[m[1]]};
 }
 // The same opening-double rule is used for both display and committed scoring.
 function x01Hits(state,hits){
   let entered=state.stage!==1||state.entered[state.turn],doubleIn=false;
   const effective=hits.map(h=>{
     if(entered||h==null)return h;
     if(h.startsWith('D')){entered=true;doubleIn=true;return h}
     return 'MISS';
   });
   return {effective,doubleIn};
 }
 function previewX01(E,state,hits,tracked){
   if(state?.game!=='chicago'||state.status!=='playing'||E.stageMode(state)!=='x01')return null;
   const {effective}=x01Hits(state,hits);
   return X01.previewVisit(state.scores[state.turn],effective,tracked);
 }
 function plan(E,state,hits){
   if(!supports(state?.game)||state.status!=='playing'||state.paused||!Array.isArray(hits)||hits.length<1||hits.length>3)throw Error('Ingen gyldig tur.');
   const ds=hits.map(dart),kind=E.stageMode(state);
   let next,used=ds.length;
   if(kind==='cricket'){
     const darts=ds.map(d=>d.n===25?{target:'B',mult:d.mult}:d.n>=15&&d.n<=20?{target:String(d.n),mult:d.mult}:{target:'MISS',mult:0});
     next=E.submit(state,{darts});
     if(hits.length<3&&next.status==='playing'&&next.stage===state.stage)throw Error('Tre piler kreves med mindre leget er avsluttet.');
   }else if(kind==='x01'){
     const {effective,doubleIn}=x01Hits(state,hits);
     const proposal=X01?.proposal(state.scores[state.turn],[...effective,...Array(3-effective.length).fill(null)]);
     if(!proposal)throw Error('Ingen gyldig X01-tur.');
     used=proposal.darts;
     next=E.submit(state,{score:proposal.score,bust:proposal.kind==='bust',doubleIn,
       doubleConfirmed:proposal.kind==='checkout',darts:proposal.kind==='checkout'?used:undefined});
   }else if(kind==='sixty_one'){
     let remaining=state.target[state.turn],hit=false,terminal=false;
     for(let i=0;i<ds.length;i++){
       const d=ds[i];remaining-=E.dartScore(d);
       if(remaining===0&&d.mult===2){hit=true;terminal=true;used=i+1;break}
       if(remaining<=1){terminal=true;used=i+1;break}
     }
     if(!terminal&&ds.length!==3)throw Error('Tre piler kreves med mindre checkout eller bust avslutter forsøket.');
     next=E.submit(state,{hit});
   }else if(kind==='jdc'){
     const r=E.round(state),block=r>=7&&r<=27;
     const expected=block?Math.min(27,9+3*Math.floor((r-7)/3))-r+1:3;
     if(ds.length<expected||ds.slice(expected).some(d=>d.n!==0))throw Error('Registrer alle pilene for JDC-turen.');
     used=expected;
     const target=r<=6?9+r:r-13;
     const codes=ds.slice(0,expected).map((d,i)=>block?
       (d.mult===2&&d.n===(r+i===27?25:r+i-6)?'H':'M'):
       (d.n===target?['M','S','D','T'][d.mult]:'M'));
     next=E.submit(state,{codes});
   }else{
     if(ds.length!==3)throw Error('Half-It krever tre piler.');
     next=E.submit(state,{darts:ds,exactChoice:state.exactChoice});
   }
   return {next,score:kind==='x01'?next.visits.at(-1).score:next.visits.at(-1).points,darts:used};
 }
 function resolve(Core,E,state,hits,tracked,missOnly=false){
   return Core.resolveVisit(hits,tracked,missOnly,values=>{
     const last=values.findLastIndex(h=>h!=null);
     if(last<0||values.slice(0,last+1).some(h=>h==null))return null;
     try{return plan(E,state,values.slice(0,last+1))}catch{return null}
   });
 }
 return Object.freeze({supports,dart,plan,resolve,previewX01});
});
