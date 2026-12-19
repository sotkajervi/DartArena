/* Standalone AI Rival. Only validated human positions live in this tab. */
(function(root){
'use strict';
const params=new URLSearchParams(location.search);
if(['tournamentAiMatch','tournamentMatch','tournament','review','training'].some(k=>params.has(k)))return;
const names=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
function field(x,y){
 const r=Math.hypot(x,y);
 if(r<=6.35)return 'D25';
 if(r<=15.9)return 'S25';
 if(r>170)return 'MISS';
 const n=names[(20+Math.round(Math.atan2(x,-y)*10/Math.PI))%20];
 return (r>=162?'D':r>=99&&r<=107?'T':'S')+n;
}

const frames=new WeakMap(),visits=new Map();
let match=null;
function observe(state,estimate){
 if(state?.format!==501||state.turn!==0)return;
 frames.delete(state);
 if(estimate?.status!=='ok'||!Array.isArray(estimate.darts)||!estimate.darts.length||estimate.darts.length>3)return;
 const points=[];
 for(const d of estimate.darts){
  const hit=({'Outer bull':'S25','Inner bull':'D25',Bull:'D25',Miss:'MISS'})[d?.zone]||d?.zone;
  if(!d||d.ambiguous!==false||!Number.isFinite(d.x_mm)||!Number.isFinite(d.y_mm)||field(d.x_mm,d.y_mm)!==hit)return;
  points.push({u:d.x_mm/170,v:d.y_mm/170,hit});
 }
 frames.set(state,points);
}
function accept(state,visit){
 const points=frames.get(state);frames.delete(state);
 if(!points||visit.player!==0||!Array.isArray(visit.seerHits))return;
 // Camera numbering differs, including on repeated segments.
 if(points.map(p=>p.hit).sort().join()!==visit.seerHits.slice().sort().join())return;
 if(match!==state.id){visits.clear();match=state.id}
 visits.set(state.visits.length,{at:visit.at,hits:visit.seerHits.join(),points:points.filter(p=>p.hit!=='MISS')});
}
function collect(state){
 if(!state||state.format!==501||state.id!==match)return null;
 const points=[];let total=0;
 state.visits.forEach((v,i)=>{
  if(v.player!==0)return;
  total+=v.darts;
  const entry=visits.get(i);
  if(entry&&entry.at===v.at&&v.seerHits?.join()===entry.hits)points.push(...entry.points);
 });
 return points.length?{points,total}:null;
}
function tr(no,en){return root.DartArenaI18n?.getLanguage?.()==='en'?en:no}
function add(parent,tag,text){
 const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
}
let loading;
function chart(){
 if(!loading)loading=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.onload=()=>{
   const image=new Image();
   image.onload=()=>requestAnimationFrame(()=>resolve(root.DartArenaHeatmapChart));
   image.onerror=reject;
   image.src='./assets/dartarena-heatmap-board.png?v=20261023-heatmap3';
  };
  script.onerror=reject;script.src='./online-heatmap-chart.js?v=20261219-rival1';document.head.append(script);
 }).catch(e=>{loading=null;throw e});
 return loading;
}
async function open(host,result){
 const box=add(host,'dialog','');box.className='rivalSeerMap';box.setAttribute('aria-label','SEER heatmap');box.setAttribute('data-no-i18n','');
 const close=add(box,'button',tr('Lukk','Close'));close.style.float='right';close.onclick=()=>box.close();
 box.onclose=()=>box.remove();
 add(box,'h2',tr('Dine treff','Your hits')+' · SEER');
 const info=add(box,'p',tr('Laster skive …','Loading board …'));
 box.showModal();
 try{
  const api=await chart();if(!box.open)return;
  const shown=result.points.slice(-600);
  info.textContent=shown.length+tr(' av ',' of ')+result.total+tr(' piler vist. Bom og runder med usikre eller manglende posisjoner utelates.',' darts shown. Misses and visits with uncertain or missing positions are omitted.');
  const canvas=add(box,'canvas','');canvas.width=canvas.height=760;canvas.setAttribute('aria-label',tr('Treff på skiva','Board hits'));
  const dots=add(box,'button',tr('Treffpunkter','Hit locations')),heat=add(box,'button',tr('Varmekart','Heatmap'));
  function draw(density){
   dots.setAttribute('aria-pressed',String(!density));heat.setAttribute('aria-pressed',String(density));
   api.draw(canvas,density?shown:[]);
   const ctx=canvas.getContext('2d');
   if(!density)for(const p of shown){
    ctx.beginPath();ctx.arc((.496+.362*p.u)*760,(.493+.362*p.v)*760,5.5,0,2*Math.PI);
    ctx.fillStyle='#27fff0';ctx.fill();ctx.strokeStyle='#00131b';ctx.lineWidth=2;ctx.stroke();
   }
  }
  dots.onclick=()=>draw(false);heat.onclick=()=>draw(true);draw(false);
 }catch{info.textContent=tr('Kunne ikke laste skiva. Lukk og prøv igjen.','Could not load the board. Close and retry.')}
}
function show(state){
 if(state?.status!=='finished')return;
 const actions=document.querySelector('#dartArenaResultOverlay .da-result-actions');
 if(!actions||actions.querySelector('#rivalSeerMap'))return;
 const result=collect(state);if(!result)return;
 const button=add(actions,'button','SEER Heatmap');button.id='rivalSeerMap';button.type='button';button.className='outline';
 actions.classList.add('withRivalMap');button.onclick=()=>open(actions.parentNode,result);
}
root.DartArenaRivalMap={observe,accept,show,collect};
})(window);
