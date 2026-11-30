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
const back=()=>location.assign('hall-of-fame.html'+(Object.hasOwn(labels,cat)?'#'+cat:''));
$('back').onclick=back;
function halfPayload(d,model){
 const [a,b]=d.players,stats={};
 for(let i=0;i<2;i++)stats[d.players[i]]=model.stats.map(r=>({label:r[0].toUpperCase(),value:r[i+1]}));
 const wins=[0,0];
 const summary=model.details.map((r,i)=>{
  const x=r[1],y=r[2];let winner=x==='–'||y==='–'?null:x>y?a:y>x?b:null;
  if(!winner&&i===model.details.length-1)winner=d.winner_id||null;
  if(winner===a)wins[0]++;else if(winner===b)wins[1]++;
  const ordered=d.winner_id===b?[wins[1],wins[0]]:wins;
  return {label:r[0],winnerId:winner,score:ordered.join(' – '),metric:{label:'SLUTTSCORE',values:{[a]:x,[b]:y}}};
 });
 return {stats,summary,score:{a:d.legs[0],b:d.legs[1],label:'LEGS'},label:labels[d.category]};
}
async function jdcPayload(d){
 // JDC's saved official result already includes the 57 recorded hit codes.
 // Read only the validated, finished record's two players under existing RLS.
 const {data,error}=await db.from('jdc_challenge_results').select('user_id,hits').eq('match_id',d.match_id).eq('result_source','online').in('user_id',d.players);
 if(error)throw error;
 const [a,b]=d.players,byId=Object.fromEntries(d.rows.map(r=>[r.player_id,r]));
 const provider=window.DartArenaResults.getProvider('jdc');
 // Feed the existing standard JDC provider an in-memory, read-only adapter.
 // No live turns, channels, or participant access is needed.
 const stored=(data||[]).filter(r=>d.players.includes(r.user_id)&&Array.isArray(r.hits)&&r.hits.length===57);
 if(stored.length!==2||!byId[a]||!byId[b])throw Error('Incomplete archived JDC result');
 const m={id:d.match_id,player1_id:a,player2_id:b,player1_score:byId[a].score,player2_score:byId[b].score,winner_id:d.winner_id};
 const adapter={from:()=>({select:()=>({eq:async()=>({data:stored.map(r=>({player_id:r.user_id,hits:r.hits}))})})})};
 return provider(m,adapter);
}
async function boot(){
 const {data:{session}}=await db.auth.getSession();if(!session)return location.replace('./');
 if(!Object.hasOwn(labels,cat))throw Error('Invalid category');
 const {data:d,error}=await db.rpc('get_hof_archived_result',{p_category:cat,p_user:params.get('user'),p_match:params.get('match'),p_record:params.get('record'),p_score:params.get('score'),p_date:params.get('date')});
 if(error||!d||d.category!==cat||!Array.isArray(d.players)||d.players.length!==2)throw Error('Unavailable result');
 const {data:profiles}=await db.from('profiles').select('id,username').in('id',d.players);
 const names=await window.DartArenaProfileLink.resolve(db,profiles||[]);
 const pairNames=d.players.map((id,i)=>names[id]||'Spiller '+(i+1));
 if(cat==='pentathlon'){
  if(!Array.isArray(d.totals)||d.rows?.length!==7)throw Error('Incomplete Pentathlon result');
  window.DartArenaPentathlonFinalPresentation.show({players:pairNames,total:d.totals,summaries:d.rows},back);
 }else{
  const m={id:d.match_id,status:'finished',game_variant:cat==='jdc'?'jdc':'half_it',player1_id:d.players[0],player2_id:d.players[1],winner_id:d.winner_id,legs:Math.max(...d.legs)*2-1,game_config:{half_it_mode:cat==='half_standard'?'standard':'dartcounter'}};
  const payload=cat==='jdc'?await jdcPayload(d):halfPayload(d,resultModel(d));
  // Archived best-of format is not part of the approved RPC payload.
  if(cat!=='jdc')payload.format='Fullført onlinekamp';
  const shown=Object.fromEntries(d.players.map((id,i)=>[id,pairNames[i]]));
  await window.DartArenaResults.showArchived(m,shown,payload,back);
  if(cat==='jdc')window.DartArenaJdcArchivePolish?.();
 }
}
boot().catch(()=>{$('meta').textContent='Resultatet er ikke tilgjengelig eller er ikke lenger en gyldig rekord.';$('score').textContent='';$('details').replaceChildren()});
})();
