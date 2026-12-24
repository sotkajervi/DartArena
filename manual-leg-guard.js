// Keep the original two-second window across leg summaries and Chicago navigation.
(()=>{
 'use strict';
 const key=id=>'da:manual-leg:'+id;
 function remember(id){
   try{sessionStorage.setItem(key(id),String(Date.now()+2000))}catch{}
 }
 function remaining(id){
   try{
     const end=Number(sessionStorage.getItem(key(id)));
     sessionStorage.removeItem(key(id));
     return Number.isFinite(end)?Math.max(0,Math.min(2000,end-Date.now())):0;
   }catch{return 0}
 }
 function create(refresh){
   let previous=null,timer=null;
   function arm(ms){
     clearTimeout(timer);
     timer=ms>0?setTimeout(()=>{
       timer=null;
       if(previous?.status==='playing')refresh();
     },ms):null;
   }
   function observe(s){
     if(!s){previous=null;arm(0);return}
     const next={id:s.id??s.createdAt,status:s.status,
       set:Number(s.current_set??s.currentSet??1),
       leg:Number(s.current_leg??s.leg??1),
       stage:Number(s.game_config?.chicago_stage??s.stageIndex??s.stage??0)};
     const last=previous;
     previous=next;
     if(!last||last.id!==next.id){
       arm(next.status==='playing'&&s.game_config?.chicago?remaining(next.id):0);
       return;
     }
     // Start counting during the existing summary, never restart on dismissal.
     if(next.status==='between'||next.status==='review'){
       if(last.status==='playing')arm(2000);
     }else if(next.status!=='playing')arm(0);
     else if(last.status==='playing'&&(next.set>last.set||
       (next.set===last.set&&next.leg>last.leg)||next.stage>last.stage))arm(2000);
   }
   return {observe,blocked:()=>timer!==null};
 }
 window.DartArenaManualLegGuard={create,remember,remaining};
})();
