const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('cricket-correction-dialog.js','utf8');
function harness(){
 let opened=0,closed=0,removed=0,focused=0,events={},nodes=new Map(),calls=[];
 const el=k=>{if(!nodes.has(k))nodes.set(k,{dataset:{target:k},textContent:'',querySelector:()=>el(k+'-b'),focus(){focused++}});return nodes.get(k)};
 const targets=['20','19','18','17','16','15','B'].map(el);
 const dialog={open:false,querySelector:s=>s==='[data-target="20"]'?el('20'):el(s),querySelectorAll:()=>targets,setAttribute(){},addEventListener(k,v){events[k]=v},showModal(){this.open=true;opened++},close(){this.open=false;closed++},remove(){removed++}};
 const window={},document={activeElement:{isConnected:true,focus(){focused++}},createElement:()=>dialog,body:{appendChild(){}}};
 vm.runInNewContext(source,{window,document});
 const callbacks=Object.fromEntries(['add','miss','undo','clear','cancel','save'].map(k=>[k,(...args)=>calls.push([k,...args])]));
 const api=window.DartArenaCricketCorrectionDialog.create(callbacks);
 return {api,dialog,el,events,calls,counts:()=>[opened,closed,removed,focused]};
}
test('shared correction dialog opens, updates, accepts keyboard and closes',()=>{
 const h=harness();h.api.open({leg_no:1,visit_no:3});a.equal(h.api.isOpen(),true);a.match(h.el('[data-part="visit"]').textContent,/Kast 3/);
 h.api.sync({counts:{20:5},misses:1,used:3,message:'Korriger',busy:false,valid:true,canAdd:()=>false,canMiss:false,hasItems:true});
 a.equal(h.el('20-b').textContent,'5');a.equal(h.el('20').disabled,true);a.equal(h.el('[data-action="save"]').disabled,false);
 h.events.keydown({key:'9',preventDefault(){},stopPropagation(){}});a.deepEqual(h.calls,[['add','19']]);
 h.el('[data-action="save"]').onclick();a.deepEqual(h.calls[1],['save']);
 h.events.cancel({preventDefault(){}});a.deepEqual(h.calls[2],['cancel']);
 h.api.close();a.equal(h.api.isOpen(),false);a.deepEqual(h.counts(),[1,1,1,2]);
});
test('both cricket engines reuse same correction RPC and dialog, preserve draft and keep eligibility guard',()=>{
 for(const path of ['cricket-keyboard-log.js','cricket-seamless-bundle.js']){
 const s=fs.readFileSync(path,'utf8');a.match(s,/DartArenaCricketCorrectionDialog\?\.create/);a.match(s,/if\(!canCorrect\(v\)\|\|submitting\|\|editingVisitId!==null\)return/);a.match(s,/mine\.slice\(-3\)/);a.match(s,/modal\?\.open\(v\)/);a.match(s,/correct_last_cricket_visit/);a.match(s,/restoreCorrectionDraft/);a.match(s,/if\(modal\?\.isOpen\(\)\)return/);
 }
 const h=fs.readFileSync('cricket-seamless-handoff.js','utf8');a.ok(h.indexOf("load('cricket-correction-dialog.js")<h.indexOf("load('cricket-seamless-bundle.js"));
 const html=fs.readFileSync('cricket.html','utf8');a.ok(html.indexOf('cricket-correction-dialog.js')<html.indexOf('cricket-keyboard-log.js'));a.match(html,/\.da-cricket-correction::backdrop/);
});
