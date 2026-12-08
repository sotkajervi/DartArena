/* Local Pentathlon archive and deterministic Ghost replay; no network or database. */
(function(root){
'use strict';
const PREFIX='dartarena-pentathlon-history-v1:';
const clone=x=>JSON.parse(JSON.stringify(x));
const nameKey=n=>String(n||'').trim().toLocaleLowerCase('nb-NO');
const mode=s=>s.ghost?'ghost':s.rival?'rival':'human';
// Lossless disk representation: completed summaries and cast entries are repeated
// in up to 80 undo snapshots. Store identical records only once. Legacy saves
// are still readable; the envelope is intentionally not a playable engine state.
const STATE_FORMAT='dartarena-pentathlon-state-v2';
function encodeState(state){
 const pool=[],index=new Map();
 function intern(value){
  const json=JSON.stringify(value);
  if(index.has(json))return index.get(json);
  const i=pool.length;index.set(json,i);pool.push(value);return i;
 }
 function pack(s){
  return {...s,summaries:s.summaries.map(intern),current:{...s.current,entries:s.current.entries.map(intern)}};
 }
 const packed=pack(state);
 packed.undo=(state.undo||[]).map(pack);
 return JSON.stringify({format:STATE_FORMAT,state:packed,pool});
}
function decodeState(json){
 const value=JSON.parse(json||'null');
 if(value?.format!==STATE_FORMAT)return value;
 const {state,pool}=value;
 if(!Array.isArray(pool)||!Array.isArray(state?.undo))throw Error('Invalid Pentathlon save');
 function lookup(i){
  if(!Number.isInteger(i)||i<0||i>=pool.length)throw Error('Invalid Pentathlon record reference');
  return clone(pool[i]);
 }
 function unpack(s){
  return {...s,summaries:s.summaries.map(lookup),current:{...s.current,entries:s.current.entries.map(lookup)}};
 }
 const restored=unpack(state);restored.undo=state.undo.map(unpack);return restored;
}
function storageIssue(error){
 if(error?.name==='QuotaExceededError'||error?.name==='NS_ERROR_DOM_QUOTA_REACHED'||error?.code===22||error?.code===1014)return 'quota';
 if(error?.name==='SecurityError'||error?.name==='NotAllowedError')return 'blocked';
 return 'unknown';
}
// Size is a local estimate, not a browser quota guarantee. No values or names
// from other applications are returned, only aggregate lengths and counts.
function storageUsage(storage){
 let total=0,history=0,count=0,active=0;
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i);if(key===null)continue;
  const value=storage.getItem(key);if(value===null)continue;
  const bytes=2*(key.length+value.length);total+=bytes;
  if(key.startsWith(PREFIX)){history+=bytes;count++}
  if(key.startsWith('dartarena-pentathlon-local-2p-v1'))active+=bytes;
 }
 return {total,history,count,active};
}
function archive(storage,s){
 if(s?.status!=='finished'||s.summaries?.length!==7||!Number.isFinite(s.createdAt))return false;
 const id=mode(s)+':'+s.createdAt;
 const record={id,mode:mode(s),createdAt:s.createdAt,players:s.players,total:s.total,firstStarter:s.firstStarter,summaries:s.summaries};
 const key=PREFIX+id,json=JSON.stringify(record);
 if(storage.getItem(key)!==json)storage.setItem(key,json);
 return true;
}
function valid(r){return !!r&&Array.isArray(r.players)&&r.players.length===2&&Array.isArray(r.total)&&r.total.length===2&&r.total.every(Number.isFinite)&&[0,1].includes(r.firstStarter)&&r.summaries?.length===7&&r.summaries.every(s=>Array.isArray(s.entries)&&Array.isArray(s.pent)&&Array.isArray(s.used));}
function get(storage,id){try{const r=JSON.parse(storage.getItem(PREFIX+id)||'null');return valid(r)?r:null}catch{return null}}
function list(storage){
 const rows=[];
 for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith(PREFIX)){const r=get(storage,k.slice(PREFIX.length));if(r)rows.push(r)}}
 return rows.sort((a,b)=>b.createdAt-a.createdAt);
}
function candidates(storage,name){
 const key=nameKey(name);if(!key)return [];
 return list(storage).flatMap(r=>r.players.flatMap((n,p)=>nameKey(n)===key&&(p===0||r.mode==='human')?[{id:r.id+'|'+p,record:r,player:p,total:r.total[p]}]:[])).sort((a,b)=>b.total-a.total||b.record.createdAt-a.record.createdAt);
}
function profile(storage,id){
 const pos=String(id||'').lastIndexOf('|');
 if(pos<0)return null;
 const record=get(storage,id.slice(0,pos)),player=Number(id.slice(pos+1));
 if(!record||![0,1].includes(player)||(player===1&&record.mode!=='human'))return null;
 return {id,record,player,total:record.total[player]};
}
function dart(hit){
 if(hit==='BOM')return{n:0,m:0};
 if(hit==='BULL 50')return{n:25,m:2};
 if(hit==='BULL 25')return{n:25,m:1};
 const m=/^([SDT])([1-9]|1[0-9]|20)$/.exec(hit);
 if(!m)throw Error('Ukjent pil i Ghost-opptaket.');
 return{n:Number(m[2]),m:{S:1,D:2,T:3}[m[1]]};
}
// Continue a lost historical leg using the recorded player's own X01 visits.
// Sparse recordings remain playable without online history or a new dependency.
function continueX01(s,p,E,rng){
 const rest=s.current.remaining[1],rows=[];
 for(const stage of p.record.summaries){
  if(stage.kind!=='x01')continue;
  for(const v of stage.entries){
   if(v.player!==p.player||v.type!=='visit'||!E.isScore(v.score))continue;
   const before=Number(v.remaining)+Number(v.score);
   if(Number.isFinite(before))rows.push({before,score:v.score,checkout:v.checkout===true,darts:v.darts});
  }
 }
 const options=[1,2,3].filter(d=>E.isCheckout(rest,d));
 const near=rows.filter(v=>v.before<=170&&Math.abs(v.before-rest)<=Math.max(20,rest*.5));
 const wins=near.filter(v=>v.checkout).length;
 // Smoothed checkout probability, reduced for longer finishes.
 const rate=Math.min(.65,Math.max(.04,(wins+1)/(near.length+5)))*(options[0]===1?1:options[0]===2?.65:.4);
 let payload;
 if(options.length&&rng()<rate){
  const finishes=near.filter(v=>v.checkout&&options.includes(v.darts));
  const darts=finishes.length?finishes[Math.min(finishes.length-1,Math.floor(rng()*finishes.length))].darts:options[0];
  payload={score:rest,darts,doubleConfirmed:true};
 }else{
  const legal=rows.filter(v=>!v.checkout&&v.score<=rest-2);
  const close=legal.filter(v=>Math.abs(v.before-rest)<=Math.max(20,rest*.5));
  const pool=close.length?close:legal;
  let score=pool.length?pool[Math.min(pool.length-1,Math.floor(rng()*pool.length))].score:0;
  // With no usable positive historical visit, choose a legal setup rather than
  // trap the replay forever at a non-checkout remainder.
  if(rest>50&&(!pool.some(v=>v.score>0)||!options.length)){
   if(!pool.some(v=>v.score>0))score=Math.min(60,rest-2);
   if(!E.isScore(score))score=0;
  }
  if(rest<=50&&!pool.some(v=>v.score>0)){
   // Set up a double from an odd remainder; otherwise count a missed visit.
   score=rest%2?1:0;
  }
  payload={score};
 }
 const next=E.submitX01(s,payload);
 const entry=next.current.entries.at(-1);entry.ghostAI=true;
 if(next.status==='review')next.summaries.at(-1).entries.at(-1).ghostAI=true;
 return next;
}
function step(s,p,E,rng=Math.random){
 if(s.status!=='playing'||s.current.turn!==1)return s;
 const reference=p.record.summaries[s.stageIndex];
 if(!reference||reference.kind!==s.current.kind)throw Error('Ghost-opptaket samsvarer ikke med øvelsen.');
 const own=reference.entries.filter(e=>e.player===p.player);
 let index=s.current.entries.filter(e=>e.player===1).length;
 if(s.current.kind==='x01'){
  const v=own[index];
  if(!v)return continueX01(s,p,E,rng);
  return E.submitX01(s,{score:v.attempt??v.score,bust:v.bust===true,doubleConfirmed:v.checkout===true,darts:v.darts});
 }
 for(let i=0;i<3&&s.status==='playing'&&s.current.turn===1;i++){
  const v=own[index++];
  if(!v)throw Error('Ghost-opptaket mangler en pil.');
  if(v.target!==E.currentTarget(s)?.label)throw Error('Ghost-opptaket har et annet mål.');
  s=E.submitDart(s,dart(v.hit));
 }
 return s;
}
function starter(p){return p.record.firstStarter===p.player?1:0}
function comparison(s,p){
 const n=s.summaries.length,reference=p.record.summaries.slice(0,n).reduce((sum,x)=>sum+x.pent[p.player],0);
 return {completed:n,target:p.total,reference,difference:s.total[0]-reference};
}
root.DartArenaPentathlonGhost=Object.freeze({archive,get,list,candidates,profile,step,starter,comparison,encodeState,decodeState,storageIssue,storageUsage});
})(window);
