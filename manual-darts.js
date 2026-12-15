/* Manual visit picker: identical SEER segment list and presentation, no SEER connection. */
(function(root,factory){
 const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.DartArenaManualDarts=api;
})(typeof window==='object'?window:null,function(w){
 'use strict';
 const choices=[...['S','D','T'].flatMap(r=>Array.from({length:20},(_,i)=>r+(i+1))),'MISS','S25','D25'];
 const points=h=>h==='MISS'?0:choices.includes(h)?Number(h.slice(1))*({S:1,D:2,T:3}[h[0]]):null;
 function evaluate(rest,hits,opening=false){
  if(!Number.isInteger(rest)||rest<2||!Array.isArray(hits)||hits.length>3||hits.some(h=>points(h)===null))return null;
  let left=rest,score=0,entered=false;
  for(let i=0;i<hits.length;i++){
   const hit=hits[i];
   if(opening&&!entered){if(hit[0]!=='D')continue;entered=true}
   const n=points(hit);score+=n;left-=n;
   if(left<=1){
    if(i!==hits.length-1)return null;
    const checkout=left===0&&hit[0]==='D';
    return {score,rest:checkout?0:rest,kind:checkout?'checkout':'bust',darts:i+1,options:{...(checkout?{doubleConfirmed:true,darts:i+1}:{bust:true}),...(entered?{doubleInConfirmed:true}:{})}};
   }
  }
  return {score,rest:left,kind:hits.length===3?'score':'pending',darts:hits.length,options:entered?{doubleInConfirmed:true}:{}};
 }
 const same=(a,b)=>!!a&&!!b&&a.token===b.token&&a.rest===b.rest&&a.opening===b.opening;
 let ui=null,active=null;const mounted=new Set();
 const tr=(no,en)=>w?.DartArenaI18n?.getLanguage?.()==='en'?en:no;
 const label=h=>h==='MISS'?tr('BOM','MISS'):h==='S25'?'25':h==='D25'?'BULL':h||'–';
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
 function button(cls,text){const n=el('button',cls,text);n.type='button';return n}
 function ensure(){
  if(ui)return ui;
  const host=el('div','da-manual-picker');host.style.display='contents';host.setAttribute('data-no-i18n','');
  const d=el('dialog','seer-hit-picker');d.setAttribute('aria-labelledby','daManualDartsTitle');
  const head=el('div','seer-picker-head'),titles=el('div'),kicker=el('span','seer-picker-kicker','DARTARENA'),title=el('h2');title.id='daManualDartsTitle';
  const close=button('outline','×');titles.append(kicker,title);head.append(titles,close);
  const slots=el('div','da-manual-dart-slots'),slotButtons=[];
  for(let i=0;i<3;i++){const b=button('outline','');b.dataset.slot=String(i);slots.append(b);slotButtons.push(b)}
  const groups=el('div');
  for(const ring of ['S','D','T','extra']){
   const group=el('section','seer-picker-group seer-picker-'+ring);
   if(ring!=='extra')group.append(el('small','',({S:'SINGLE',D:'DOUBLE',T:'TRIPLE'})[ring]));
   const grid=el('div','seer-picker-grid');
   for(const h of ring==='extra'?['MISS','S25','D25']:choices.filter(x=>x[0]===ring&&x!=='S25'&&x!=='D25')){
    const b=button('',label(h));b.dataset.hit=h;grid.append(b);
   }
   group.append(grid);groups.append(group);
  }
  const footer=el('div','da-manual-dart-footer'),total=el('strong'),actions=el('div','da-manual-dart-actions'),undo=button('outline',''),cancel=button('outline',''),save=button('primary','');
  actions.append(undo,cancel,save);footer.append(total,actions);d.append(head,slots,groups,footer);host.append(d);document.body.append(host);
  const style=el('style');style.textContent=".da-manual-picker .seer-hit-picker{box-sizing:border-box;width:min(94vw,530px);max-height:88vh;overflow:auto;padding:16px;border:1px solid #285054;border-radius:20px;background:linear-gradient(145deg,#0d191c,#081315);color:var(--text,#f2f7f7);box-shadow:0 28px 100px rgba(0,0,0,.78),inset 0 1px 0 rgba(255,255,255,.035);position:fixed;margin:auto;inset:0}\n.da-manual-picker .seer-hit-picker::backdrop{background:rgba(2,7,8,.84);backdrop-filter:blur(8px)}\n.da-manual-picker .seer-picker-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 10px}\n.da-manual-picker .seer-picker-kicker{display:block;color:var(--cyan,#00eaf4);font-size:11px;font-weight:950;letter-spacing:.15em;margin-bottom:7px}\n.da-manual-picker .seer-picker-head h2{font-size:24px;color:var(--text,#f2f7f7);margin:0}\n.da-manual-picker .seer-picker-head button{min-width:36px;min-height:36px;padding:4px;font-size:22px}\n.da-manual-picker .seer-picker-group{margin:0 0 10px}\n.da-manual-picker .seer-picker-group small{display:block;font-size:11px;font-weight:850;letter-spacing:.08em;margin:0 0 5px}\n.da-manual-picker .seer-picker-grid{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px}\n.da-manual-picker .seer-picker-grid button{padding:4px 1px;min-width:0;min-height:38px;border:1px solid #31575d;border-radius:6px;background:#102c31;color:#e2f5f6;font-size:13px;font-weight:800}\n.da-manual-picker .seer-picker-D button,.da-manual-picker .seer-picker-D small{color:#45dca1}\n.da-manual-picker .seer-picker-T button,.da-manual-picker .seer-picker-T small{color:#00eaf4}\n.da-manual-picker .seer-picker-grid button[aria-pressed=\"true\"]{background:#18555c;border-color:#00eaf4}\n.da-manual-picker .seer-picker-grid button:hover,.da-manual-picker .seer-picker-grid button:focus-visible{border-color:#00eaf4;outline:1px solid #00eaf4}\n.da-manual-picker .seer-picker-extra .seer-picker-grid{grid-template-columns:repeat(3,minmax(0,1fr))}\n.da-manual-picker .seer-picker-extra button[data-hit=\"MISS\"]{color:#ff8c9a}\n@media(max-width:480px){.da-manual-picker .seer-hit-picker{padding:10px}.da-manual-picker .seer-picker-grid{grid-template-columns:repeat(5,minmax(0,1fr))}.da-manual-picker .seer-picker-grid button{min-height:34px}}\n.da-manual-darts-trigger{white-space:nowrap;font-weight:800}\n.score-entry.da-manual-darts-entry{grid-template-columns:minmax(0,1fr) auto auto}\n.da-manual-dart-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:12px}\n.da-manual-dart-slots button{display:grid;place-items:center;min-height:47px;border:1px solid #31575d;border-radius:8px;background:#102c31;color:#e2f5f6;font-size:14px;font-weight:850;padding:6px}\n.da-manual-dart-slots button[aria-pressed=\"true\"]{border-color:#00eaf4;background:#18555c;color:#00eaf4}\n.da-manual-dart-footer{border-top:1px solid #285054;padding-top:10px;display:grid;gap:10px}\n.da-manual-dart-footer strong{color:#00eaf4;font-size:17px}\n.da-manual-dart-actions{display:flex;gap:6px;flex-wrap:wrap}\n.da-manual-dart-actions button{flex:1;padding:8px}\n@media(max-width:700px){.score-entry.da-manual-darts-entry{grid-template-columns:minmax(0,1fr) auto;}.score-entry.da-manual-darts-entry .da-manual-darts-trigger{grid-column:1/-1;grid-row:2}.local-entry-controls.da-manual-darts-entry .da-manual-darts-trigger{grid-column:1/-1;grid-row:2;flex:1 1 100%}}\n";document.head.append(style);
  ui={d,title,close,slotButtons,groups,total,undo,cancel,save};
  const end=()=>{active=null;if(d.open)d.close()};
  close.onclick=cancel.onclick=end;
  d.addEventListener('cancel',e=>{e.preventDefault();end()});
  d.addEventListener('close',()=>{if(!d.open)active=null});
  d.addEventListener('keydown',e=>e.stopPropagation());
  d.addEventListener('click',e=>{
   if(!active)return;
   const b=e.target.closest('button');if(!b)return;
   if(b.dataset.slot!==undefined){active.index=Number(b.dataset.slot);render();return}
   if(b.dataset.hit===undefined)return;
   const i=active.index;if(i>active.hits.length||i>2)return;
   const next=active.hits.slice();next[i]=b.dataset.hit;
   // Preserve later darts on an edit unless the corrected visit now ends earlier.
   for(let n=1;n<next.length;n++){const p=evaluate(active.ctx.rest,next.slice(0,n),active.ctx.opening);if(p&&p.kind!=='pending'){next.length=n;break}}
   active.hits=next;active.index=Math.min(i+1,2);render();
  });
  undo.onclick=()=>{if(active){active.hits.pop();active.index=active.hits.length;render()}};
  save.onclick=()=>{
   const a=active;if(!a)return;
   const ctx=a.owner.context(),p=evaluate(a.ctx.rest,a.hits,a.ctx.opening);
   if(!same(a.ctx,ctx)||!p||p.kind==='pending'){end();return}
   const hits=a.hits.slice();end();
   // The host owns all scoring, revision checks, busy locks and result persistence.
   try{void Promise.resolve(a.owner.submit(a.ctx,p,hits)).catch(e=>console.warn('Manual dart visit rejected',e))}catch(e){console.warn('Manual dart visit rejected',e)}
  };
  document.addEventListener('dartarena:languagechange',()=>{sync();if(active)render()});
  return ui;
 }
 function render(){
  if(!ui||!active)return;
  const {ctx,hits,index}=active,p=evaluate(ctx.rest,hits,ctx.opening);
  ui.title.textContent=tr('Registrer piler','Enter darts');
  ui.close.setAttribute('aria-label',tr('Lukk','Close'));
  ui.slotButtons.forEach((b,i)=>{b.textContent=tr('Pil ','Dart ')+(i+1)+' · '+label(hits[i]);b.disabled=i>hits.length||i===hits.length&&p?.kind!=='pending';b.setAttribute('aria-pressed',String(i===index))});
  ui.groups.querySelectorAll('[data-hit]').forEach(b=>{b.textContent=label(b.dataset.hit);b.disabled=index>hits.length||index===hits.length&&p?.kind!=='pending';b.setAttribute('aria-pressed',String(hits[index]===b.dataset.hit))});
  ui.total.textContent=tr('Score: ','Score: ')+(p?.score??'–')+' · '+tr('Rest: ','Left: ')+(p?.rest??'–')+(p?.kind==='bust'?' · BUST':p?.kind==='checkout'?' · CHECKOUT':'');
  ui.undo.textContent=tr('Angre','Undo');ui.cancel.textContent=tr('Avbryt','Cancel');ui.save.textContent=tr('Registrer','Submit');
  ui.undo.disabled=!hits.length;ui.save.disabled=!p||p.kind==='pending';
 }
 function sync(){
  if(active&&!same(active.ctx,active.owner.context())){active=null;if(ui?.d.open)ui.d.close()}
  for(const m of mounted){if(!m.input.isConnected){m.observer?.disconnect();mounted.delete(m)}else m.update()}
 }
 function mount({input,context,submit}){
  if(!w||!input||input.dataset.daManualDartsMounted)return null;
  const owner={context:()=>input.isConnected&&!input.disabled?context():null,submit};
  ensure();const b=button('outline da-manual-darts-trigger',tr('Pil for pil','Dart by dart'));b.setAttribute('data-no-i18n','');
  // Leave the existing input, submit button and keyboard flow untouched.
  input.dataset.daManualDartsMounted='1';input.parentElement.classList.add('da-manual-darts-entry');input.after(b);
  b.onclick=()=>{const ctx=owner.context();if(!ctx)return;const u=ensure();if(u.d.open)return;active={ctx,owner,hits:[],index:0};render();try{u.d.showModal()}catch{active=null}};
  function update(){const text=tr('Pil for pil','Dart by dart');if(b.textContent!==text)b.textContent=text;const disabled=!owner.context();if(b.disabled!==disabled)b.disabled=disabled;}
  const entry={input,update,observer:null};mounted.add(entry);
  // Existing render paths call sync; this observer only watches this input's disabled state.
  if(typeof MutationObserver==='function'){entry.observer=new MutationObserver(sync);entry.observer.observe(input,{attributes:true,attributeFilter:['disabled']});}
  sync();return {sync};
 }
 return Object.freeze({choices,points,evaluate,mount,sync,isOpen:()=>!!ui?.d.open});
});
