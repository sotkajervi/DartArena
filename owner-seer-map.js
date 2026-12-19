(function(root){
'use strict';
const names=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
function field(x,y){
 const r=Math.hypot(x,y);
 if(r<=6.35)return 'D25';
 if(r<=15.9)return 'S25';
 if(r>170)return 'MISS';
 const n=names[(20+Math.round(Math.atan2(x,-y)*10/Math.PI))%20];
 return (r>=162?'D':r>=99&&r<=107?'T':'S')+n;
}
function analyze(events){
 const result={points:[],visits:0,used:0,total:0,miss:0};
 const seen=new Set();
 let stage='',frame=null;
 for(const e of events){
  if(!e)continue;
  if(e.event==='armed'){
   stage=['local-x01-501','local-rival-501'].includes(e.stage)?e.stage:'';
   frame=null;continue;
  }
  if(!stage)continue;
  if(e.event==='score'){
   if(e.decision==='outdated'||e.decision==='outdated_calibration')continue;
   const meta=e.payload?.[1],est=meta?.dart_estimation;
   if(meta?.has_calibration_error){frame=null;continue}
   if(est?.status==='empty'||e.decision==='reset')continue;
   if(e.decision==='update')frame=est?.status==='ok'?{est,id:e.throwId}:null;
   continue;
  }
  if(e.event!=='visit_confirmed')continue;
  const eligible=e.accepted===true&&stage===e.stage;
  stage='';
  const hits=e.hits;
  if(!eligible||!Array.isArray(hits)||!hits.length||hits.length>3)continue;
  result.visits++;result.total+=hits.length;result.miss+=hits.filter(h=>h==='MISS').length;
  const darts=frame?.est.darts;
  if(!frame?.id||seen.has(frame.id)||!Array.isArray(darts)||darts.length!==hits.length)continue;
  seen.add(frame.id);
  // SEER labels are not throw order. Compare the multiset, including repeated hits.
  const zones=darts.map(d=>({'Outer bull':'S25','Inner bull':'D25',Bull:'D25',Miss:'MISS'})[d?.zone]||d?.zone);
  if(darts.some((d,i)=>!d||d.ambiguous!==false||!Number.isFinite(d.x_mm)||!Number.isFinite(d.y_mm)||
   field(d.x_mm,d.y_mm)!==zones[i])||[...zones].sort().join()!==[...hits].sort().join())continue;
  result.used++;
  darts.forEach((d,i)=>{if(zones[i]!=='MISS')result.points.push({u:d.x_mm/170,v:d.y_mm/170,hit:zones[i]})});
 }
 return result;
}
function render(host,r){
 const doc=host.ownerDocument;
 host.replaceChildren();
 function add(tag,text,parent=host){
  const el=doc.createElement(tag);el.textContent=text;parent.append(el);return el;
 }
 host.className='seerMap';
 add('h2','SEER · Heatmap');
 if(!r.points.length){add('p','Ingen sikre treffpunkter. Velg en lokal 501- eller AI Rival-logg med PayloadHelper og fullførte runder.');return}
 const grid=add('div','');grid.className='hmGrid';
 const stack=add('div','',grid);stack.style.position='relative';
 const base=add('div','',stack);base.className='da-result-hm-player';
 const canvas=add('canvas','',base),overlay=add('canvas','',stack);
 for(const c of [canvas,overlay]){c.width=c.height=760;c.style.cssText='width:100%;display:block;border-radius:50%'}
 overlay.style.position='absolute';overlay.style.inset='0';overlay.style.pointerEvents='none';
 canvas.setAttribute('aria-label','Treff på dartskiva');
 const side=add('div','',grid);
 const controls=add('div','',side);
 const heat=add('button','Varmekart',controls),dots=add('button','Treffpunkter',controls);
 heat.type=dots.type='button';
 const shown=r.points.slice(-600);
 function draw(density){
  heat.setAttribute('aria-pressed',String(density));dots.setAttribute('aria-pressed',String(!density));
  root.DartArenaHeatmapChart.draw(canvas,density?shown:[]);
  const ctx=overlay.getContext('2d');ctx.clearRect(0,0,760,760);
  if(!density)for(const p of shown){
   ctx.beginPath();ctx.arc((.496+.362*p.u)*760,(.493+.362*p.v)*760,5.5,0,2*Math.PI);
   ctx.fillStyle='#27fff0';ctx.fill();ctx.strokeStyle='#00131b';ctx.lineWidth=2;ctx.stroke();
  }
 }
 heat.onclick=()=>draw(true);dots.onclick=()=>draw(false);draw(true);
 add('h3',shown.length+' av '+r.total+' piler vist',side);
 add('p',r.visits+' runder · '+r.miss+' bom · '+(r.visits-r.used)+' runder utelatt',side);
 add('strong','Flest treff på kartet',side);
 const counts=new Map();
 for(const p of shown)counts.set(p.hit,(counts.get(p.hit)||0)+1);
 for(const [key,n] of [...counts].sort((a,b)=>b[1]-a[1]).slice(0,5)){
  const line=add('div',key+' · '+n,side);line.style.marginTop='10px';
  line.style.borderBottom='4px solid #29e6ce';line.style.width=Math.max(32,100*n/Math.max(...counts.values()))+'%';
 }
 add('p','Viser inntil 600 treff. Bom, usikre runder og avvik fra godkjente kast er filtrert bort. Lokale spillere på samme skive vises samlet. Senere rettelser er ikke med.',host);
}
const api={analyze,render};
if(typeof module==='object'&&module.exports)module.exports=api;else root.SeerOwnerMap=api;
})(globalThis);
