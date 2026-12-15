/* Shared AI Rival picker: public, completed 501 career averages only.
 * Listing does not train models or fetch other players' raw visits. */
(function(root){
 'use strict';
 const excluded=new Set(['d32a4234-68fa-4c94-a0b0-2aff4831344a','049fdb78-ee46-41cb-a25f-a48d90a028e5']);
 function eligible(rows){
  return (Array.isArray(rows)?rows:[]).filter(p=>p?.user_id&&p.username&&!excluded.has(p.user_id)&&Number(p.matches)>0&&Number.isFinite(Number(p.x01_avg))&&Number(p.x01_avg)>0&&Number(p.x01_avg)<=180).map(p=>({id:p.user_id,username:p.username,average:Number(p.x01_avg)}));
 }
 async function load(db,resolve){
  const {data,error}=await db.rpc('get_player_directory_stats',{p_search:'',p_limit:500});
  if(error||!Array.isArray(data))throw Error('501 player statistics unavailable');
  const rows=eligible(data),names=await resolve(db,rows);
  return rows.map(p=>({...p,displayName:names[p.id]||p.username}));
 }
 function label(p,me,en=false){return p.displayName+(p.id===me?(en?' (yourself)':' (deg selv)'):'')+' ('+p.average.toFixed(2)+')'}
 const api={eligible,load,label};
 root.DartArenaRivalDirectory=Object.freeze(api);
 if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
