/* Shared Cricket correction dialog. Scoring, authorization and save remain in the existing engine. */
(function(root){
 'use strict';
 function create(callbacks){
  let dialog=null,focusBefore=null;
  const targets=['20','19','18','17','16','15','B'];
  const keyTargets={'0':'20','9':'19','8':'18','7':'17','6':'16','5':'15','b':'B'};
  function open(visit){
   if(dialog?.open)return;
   focusBefore=document.activeElement;
   dialog=document.createElement('dialog');
   dialog.className='da-cricket-correction';
   dialog.setAttribute('aria-labelledby','daCricketCorrectionTitle');
   dialog.innerHTML='<small>CRICKET</small><h2 id="daCricketCorrectionTitle">Korriger kast</h2><p data-part="visit"></p><div class="da-cricket-correction-targets">'+targets.map(t=>'<button type="button" class="outline" data-target="'+t+'">'+(t==='B'?'Bull':t)+'<b>0</b></button>').join('')+'</div><p data-part="summary" aria-live="polite"></p><p data-part="message" aria-live="polite"></p><div class="da-cricket-correction-actions"><button type="button" class="outline" data-action="miss">Bom</button><button type="button" class="outline" data-action="undo">Angre</button><button type="button" class="outline" data-action="clear">Nullstill</button></div><p class="da-cricket-correction-help">0=20 · 9=19 · 8=18 · 7=17 · 6=16 · 5=15 · B=Bull · Space=Bom · Backspace=Angre</p><div class="da-cricket-correction-actions"><button type="button" class="outline" data-action="cancel">Avbryt</button><button type="button" class="primary" data-action="save">Lagre korrigering</button></div>';
   dialog.querySelector('[data-part="visit"]').textContent='Leg '+visit.leg_no+' · Kast '+visit.visit_no;
   dialog.querySelectorAll('[data-target]').forEach(b=>b.onclick=()=>callbacks.add(b.dataset.target));
   for(const action of ['miss','undo','clear','cancel','save'])dialog.querySelector('[data-action="'+action+'"]').onclick=()=>callbacks[action]();
   // Use the dialog's own keyboard handler; do not let background scoring see these keys.
   dialog.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
    const t=keyTargets[e.key.toLowerCase()];
    const action=t?()=>callbacks.add(t):e.code==='Space'?callbacks.miss:e.key==='Backspace'?callbacks.undo:e.key==='Enter'?callbacks.save:e.key==='Escape'?callbacks.cancel:null;
    if(action){e.preventDefault();e.stopPropagation();action();}
   });
   dialog.addEventListener('cancel',e=>{e.preventDefault();callbacks.cancel();});
   document.body.appendChild(dialog);
   dialog.showModal();
   dialog.querySelector('[data-target="20"]').focus();
  }
  function sync({counts,misses,used,message,busy,valid,canAdd,canMiss,hasItems}){
   if(!dialog?.open)return;
   for(const b of dialog.querySelectorAll('[data-target]')){
    b.querySelector('b').textContent=String(counts[b.dataset.target]||0);
    b.disabled=busy||!valid||!canAdd(b.dataset.target);
   }
   dialog.querySelector('[data-part="summary"]').textContent='Bom: '+misses+' · Min. '+used+' av 3 piler';
   dialog.querySelector('[data-part="message"]').textContent=message||'';
   for(const action of ['miss','undo','clear','cancel','save']){
    const b=dialog.querySelector('[data-action="'+action+'"]');
    b.disabled=busy||(action!=='cancel'&&!valid)||(action==='miss'&&!canMiss)||(['undo','clear'].includes(action)&&!hasItems);
   }
  }
  function close(){
   if(!dialog)return;
   dialog.close();dialog.remove();dialog=null;
   if(focusBefore?.isConnected)focusBefore.focus();
   focusBefore=null;
  }
  return {open,sync,close,isOpen:()=>!!dialog?.open};
 }
 root.DartArenaCricketCorrectionDialog=Object.freeze({create});
})(window);
