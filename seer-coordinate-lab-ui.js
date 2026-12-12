(async()=>{
 'use strict';
 const $=id=>document.getElementById(id),status=$('labStatus'),lab=$('lab'),results=$('labResults'),file=$('labFile'),api=window.DartArenaSeerCoordinateLab;
 let account;try{account=await window.DartArenaSeerAccount?.load()}catch{}
 if(!account||!api){status.textContent='Kun Owner har tilgang.';return}
 lab.hidden=false;status.textContent='Klar · ingen ekstra kalibrering.';
 let generation=0;const image=new Image();image.src='./assets/dartarena-heatmap-board.png?v=20261023-heatmap3';
 function draw(canvas,points){const c=canvas.getContext('2d');if(!c)return;c.fillStyle='#071012';c.fillRect(0,0,640,640);if(image.complete&&image.naturalWidth)c.drawImage(image,0,0,640,640);
  for(const p of points){if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||Math.abs(p.x)>1.3||Math.abs(p.y)>1.3)continue;c.beginPath();c.arc(640*.496+p.x*640*.362,640*.493+p.y*640*.362,5,0,Math.PI*2);c.fillStyle=p.hit===p.predicted?'#53e39d':'#ff6f78';c.fill();c.strokeStyle='#071012';c.stroke()}
 }
 function render(groups){results.replaceChildren();for(const g of groups){const panel=document.createElement('article');panel.className='lab-panel';const heading=document.createElement('strong');heading.textContent='Kamera '+(g.cam+1);const info=document.createElement('p');info.textContent=g.distinct+' unike observasjoner · '+g.training+' trening · '+g.validation+' kontroll';const score=document.createElement('p');score.textContent=g.agreement===null?'For lite variasjon i data til en forsvarlig modell.':'Segmentsamsvar: '+(100*g.agreement).toFixed(0)+' %';panel.append(heading,info,score);
   if(g.agreement!==null){const canvas=document.createElement('canvas');canvas.width=canvas.height=640;canvas.className='lab-board';canvas.setAttribute('aria-label','Eksperimentelle kontrollpunkter');panel.append(canvas);draw(canvas,g.points);if(!image.complete)image.addEventListener('load',()=>draw(canvas,g.points),{once:true})}
   results.append(panel);
  }}
 file.onchange=async()=>{const ticket=++generation;results.replaceChildren();const f=file.files?.[0];if(!f)return;if(f.size>30*1024*1024){status.textContent='Filen er for stor (maks 30 MB).';return}
  try{const current=await window.DartArenaSeerAccount.load();if(current?.userId!==account.userId){lab.hidden=true;status.textContent='Tilgang utløpt.';return}const log=JSON.parse(await f.text());if(ticket!==generation)return;const rows=api.observations(log),groups=api.evaluate(rows);render(groups);status.textContent=rows.length?'Analysert '+rows.length+' kameraobservasjoner · '+groups.length+' kamera/kalibrering-grupper.':'Ingen egnede enkeltpil-observasjoner i loggen.'}catch{if(ticket===generation)status.textContent='Kunne ikke analysere loggen.'}
 };
 $('labClear').onclick=()=>{generation++;file.value='';results.replaceChildren();status.textContent='Klar · ingen ekstra kalibrering.'};
 account.db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'&&session?.user?.id!==account.userId){generation++;file.value='';results.replaceChildren();lab.hidden=true;status.textContent='Tilgang utløpt.'}});
})();