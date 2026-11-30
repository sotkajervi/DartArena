(()=>{
'use strict';
const labels={half_standard:'Half-It Standard',half_dartcounter:'Half-It DartCounter',jdc:'JDC Challenge',pentathlon:'Pentathlon'};
const stages=['501 · Leg 1','501 · Leg 2','1001','2001','Shanghai','Klokka rundt på dobbel','Half-It · Pentathlon'];
const num=n=>Number(n||0);
const pair=(fn)=>[fn(0),fn(1)];
function resultModel(d){
 const ids=d.players,rows=d.rows||[],stats=[],details=[];
 let score=d.legs;
 const add=(label,values)=>stats.push([label,...values]);
 if(d.category.startsWith('half_')){
  const legs=[...new Set(rows.map(r=>num(r.leg_no)||1))].sort((a,b)=>a-b);
  const per=ids.map(id=>rows.filter(r=>r.player_id===id));
  const last=(p,l)=>per[p].filter(r=>(num(r.leg_no)||1)===l).sort((a,b)=>num(b.round_no)-num(a.round_no))[0];
  add('Treffrunder',per.map(r=>r.filter(x=>x.success).length));add('Halveringer',per.map(r=>r.filter(x=>!x.success).length));add('Suksess',per.map(r=>r.length?Math.round(r.filter(x=>x.success).length*100/r.length)+' %':'–'));
  add('Beste leg',pair(p=>per[p].length?Math.max(...legs.map(l=>num(last(p,l)?.score_after))):'–'));
  for(const l of legs)details.push(['Leg '+l,...pair(p=>last(p,l)?.score_after??'–')]);
 }else if(d.category==='jdc'){
  const per=ids.map(id=>rows.find(r=>r.player_id===id));
  score=per.map(r=>r?.score??'–');
  for(const [label,key] of [['Totalpoeng','score'],['Shanghai 10–15','phase1_score'],['Dobler','doubles_score'],['Shanghai 15–20','phase3_score'],['Dobler truffet','doubles_hit'],['Shanghai','shanghai_count'],['Nivå','badge']])add(label,per.map(r=>r?.[key]??'–'));
 }else if(d.category==='pentathlon'){
  score=d.totals;
  add('Totalpoeng',d.totals);
  add('Vunne øvelser',pair(p=>rows.filter(r=>num(r.pent?.[p])>num(r.pent?.[1-p])).length));
  const sum=(p,k)=>rows.filter(r=>r.kind==='x01').reduce((n,r)=>n+num(r[k]?.[p]),0);
  add('X01-snitt',pair(p=>sum(p,'used')?(sum(p,'x01_score')*3/sum(p,'used')).toFixed(2):'–'));
  add('X01-kast 100+',pair(p=>sum(p,'x01_tons')));
  rows.forEach((r,i)=>details.push([stages[i]||'Øvelse '+(i+1),...pair(p=>r.pent?.[p]??'–')]));
 }
 return {score,stats,details};
}
if(typeof module==='object'&&module.exports){module.exports={resultModel};return}
const $=id=>document.getElementById(id),params=new URLSearchParams(location.search),cat=params.get('category');
const db=window.supabase.createClient('https://jqpxlbhwvskhjbqrbidk.supabase.co','sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK');
const node=(tag,value)=>{const n=document.createElement(tag);n.textContent=String(value??'–');return n};
function table(names,rows){const t=node('table',''),head=node('tr','');['',...names].forEach(x=>head.append(node('th',x)));const h=node('thead','');h.append(head);t.append(h);const b=node('tbody','');rows.forEach(r=>{const tr=node('tr','');r.forEach(x=>tr.append(node('td',x)));b.append(tr)});t.append(b);return t}
$('back').onclick=()=>location.assign('hall-of-fame.html'+(Object.hasOwn(labels,cat)?'#'+cat:''));
async function boot(){
 const {data:{session}}=await db.auth.getSession();if(!session)return location.replace('./');
 if(!Object.hasOwn(labels,cat))throw Error('Invalid category');
 const {data:d,error}=await db.rpc('get_hof_archived_result',{p_category:cat,p_user:params.get('user'),p_match:params.get('match'),p_record:params.get('record'),p_score:params.get('score'),p_date:params.get('date')});
 if(error||!d||d.category!==cat||!Array.isArray(d.players)||d.players.length!==2)throw Error('Unavailable result');
 const {data:profiles}=await db.from('profiles').select('id,username').in('id',d.players);
 const names=await window.DartArenaProfileLink.resolve(db,profiles||[]);
 const pairNames=d.players.map((id,i)=>names[id]||'Spiller '+(i+1));
 const model=resultModel(d);
 $('title').textContent=labels[cat]+' · Kamp ferdig';
 $('meta').textContent=pairNames.join(' vs ')+' · '+(d.finished_at?new Date(d.finished_at).toLocaleDateString('nb-NO'):'');
 $('score').textContent=model.score.join(' – ');
 $('details').replaceChildren(table(pairNames,model.stats));
 if(model.details.length){$('details').append(node('h3',cat==='pentathlon'?'Resultat per øvelse':'Resultat per leg'),table(pairNames,model.details))}
}
boot().catch(()=>{$('meta').textContent='Resultatet er ikke tilgjengelig eller er ikke lenger en gyldig rekord.';$('score').textContent='';$('details').replaceChildren()});
})();
