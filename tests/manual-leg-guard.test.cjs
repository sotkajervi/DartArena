const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
function fixture(t){
 t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
 const storage=new Map();
 const context=vm.createContext({window:{},setTimeout,clearTimeout,Date,sessionStorage:{
  getItem:key=>storage.get(key),removeItem:key=>storage.delete(key),setItem:(key,v)=>storage.set(key,v)
 }});
 for(const name of ['manual-leg-guard','local-h2h-engine','local-special-engine'])vm.runInContext(read(name+'.js'),context);
 const api=context.window.DartArenaManualLegGuard;
 const guard=api.create(()=>{});
 return {guard,api,tick:n=>t.mock.timers.tick(n),context};
}
const options={name1:'A',name2:'B',starter:0,bestOf:3};
for(const format of [170,301,501,1001])test('Local X01 '+format+' counts the existing leg pause once',t=>{
 const {guard,tick,context}=fixture(t);
 const E=context.window.DartArenaLocalH2HEngine;
 const initial=E.setup({...options,format});
 initial.scores[0]=40;
 guard.observe(initial);
 const out=E.submit(initial,40,{doubleConfirmed:true,darts:1});
 guard.observe(out);
 tick(1200);
 const next=E.nextLeg(out);
 guard.observe(next);
 assert.equal(next.turn,1);
 tick(799);
 assert.equal(guard.blocked(),true);
 guard.observe({...next});
 tick(1);
 assert.equal(guard.blocked(),false);
 guard.observe(E.submit(next,60));
 assert.equal(guard.blocked(),false);
});
test('Chicago checkout starts a guard even when the leg number is unchanged',t=>{
 const {guard,tick,context}=fixture(t);
 const E=context.window.DartArenaLocalSpecial;
 const s=E.init({...options,game:'chicago'});
 s.entered[0]=true;s.scores[0]=40;
 guard.observe(s);
 const next=E.submit(s,{score:40,darts:1,doubleConfirmed:true});
 assert.equal(next.stage,2);
 guard.observe(next);
 assert.ok(guard.blocked());
 tick(2000);
 assert.ok(!guard.blocked());
});
test('Chicago navigation uses only remaining time, scoped by match',t=>{
 const {guard,tick,api}=fixture(t);
 api.remember('m');tick(710);
 assert.equal(api.remaining('other'),0);
 guard.observe({id:'m',status:'playing',game_config:{chicago:true,chicago_stage:2}});
 assert.ok(guard.blocked());
 tick(1290);
 assert.ok(!guard.blocked());
 assert.equal(api.remaining('m'),0);
});
test('Long Pentathlon review adds no further delay, rapid advance retains the guard',t=>{
 const {guard,tick}=fixture(t);
 const state={createdAt:1,stageIndex:0,status:'playing'};
 guard.observe(state);
 for(const wait of [3000,500]){
   state.status='review';guard.observe(state);tick(wait);
   state.status='playing';state.stageIndex++;guard.observe(state);
   assert.equal(guard.blocked(),wait<2000);tick(2000);
 }
});
test('Online normal turns, duplicate updates, next leg, finish and replacement match',t=>{
 const {guard,tick}=fixture(t);
 const s={id:'m',status:'playing',current_leg:1,current_set:1};
 guard.observe(s);guard.observe({...s,turn_player_id:'B'});
 assert.ok(!guard.blocked());
 s.current_leg++;guard.observe(s);tick(1500);guard.observe(s);
 assert.ok(guard.blocked());tick(500);assert.ok(!guard.blocked());
 guard.observe({...s,current_set:2,current_leg:1});assert.ok(guard.blocked());
 guard.observe({...s,status:'finished'});assert.ok(!guard.blocked());
 guard.observe({...s,id:'new'});assert.ok(!guard.blocked());
});
test('Both Cricket entry points reject a second Enter before it creates three misses',t=>{
 const {api,tick}=fixture(t);
 for(const file of ['cricket-keyboard-log.js','cricket-seamless-bundle.js']){
   const src=read(file);
   const m={id:file,current_leg:1,status:'playing'};
   const ctx=vm.createContext({window:{DartArenaManualLegGuard:api},m,canThrow:()=>true,renderEntry(){},
     seerLocked:false,seerUncertain:false,submitting:false,editingVisitId:null,selectedDarts:[]});
   vm.runInContext(src.slice(src.indexOf('const manualGuard='),src.indexOf('const seerMessage='))+
     src.match(/function canInput\(\).*$/m)[0]+
     src.slice(src.indexOf('submitVisit=async function'),src.indexOf('];',src.indexOf('submitVisit=async function'))+2)+'}};',ctx);
   assert.equal(ctx.canThrow(),true);
   m.current_leg=2;
   ctx.submitVisit({emptyAsMisses:true});assert.equal(ctx.selectedDarts.length,0);
   tick(2000);ctx.submitVisit({emptyAsMisses:true});assert.equal(ctx.selectedDarts.length,3);
 }
});

for(const file of ['local-h2h.js','ai-rival-h2h.js'])test(file+' manual handlers reject accidental scoring after auto-advance',t=>{
 const {context,tick}=fixture(t);
 const elements=new Map();
 const noop=()=>{};
 function node(){
   const events={};
   return {style:{},value:'',dataset:{},options:[{},{}],hidden:true,children:[],
     addEventListener(name,fn){(events[name]??=[]).push(fn)},
     emit(name,extra={}){for(const fn of events[name]||[])fn({preventDefault:noop,stopPropagation:noop,target:this,...extra})},
     click(){this.emit('click')},classList:{add:noop,remove:noop,toggle:noop,contains:()=>false},
     append:noop,prepend:noop,appendChild:noop,replaceChildren:noop,focus:noop,select:noop,setAttribute:noop,
     setSelectionRange:noop,querySelectorAll:()=>[],querySelector:()=>null};
 }
 const get=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id)};
 const media=()=>({...node(),matches:false});
 Object.assign(context.window,{dispatchEvent:noop,matchMedia:media,addEventListener:noop,location:{search:''}});
 Object.assign(context,{Event,location:context.window.location,URLSearchParams,console,matchMedia:media,
   document:{...node(),getElementById:get,body:node(),createElement:node,createTextNode:node},
   localStorage:{getItem:()=>null,setItem:noop,removeItem:noop},requestAnimationFrame:fn=>fn()});
 const src=read(file);
 vm.runInContext(read('x01-stats.js'),context);
 vm.runInContext(src.slice(0,src.lastIndexOf('})();'))+
   'window.driver={start(s){state=s;render()},out(){commit(()=>E.submit(state,40,{doubleConfirmed:true,darts:1}))},current(){return state}};})();',context);
 const driver=context.window.driver;
 const initial=context.window.DartArenaLocalH2HEngine.setup({...options,format:501});
 initial.scores[0]=40;
 driver.start(initial);
 driver.out();
 tick(1200);
 assert.equal(driver.current().leg,2);
 get('localScoreInput').emit('keydown',{key:'Enter'});
 get('localBust').click();
 get('localScoreInput').value='60';
 get('localScoreForm').emit('submit');
 assert.equal(driver.current().visits.length,1);
 assert.equal(get('localScoreForm').inert,true);
 tick(800);
 assert.equal(get('localScoreForm').inert,false);
 get('localScoreForm').emit('submit');
 assert.equal(driver.current().visits.length,2);
});

for(const file of ['half-it-standard.js','half-it.js','sixty-one-match.js']){
 test(file+' manual path unlocks after two seconds without changing SEER availability',t=>{
  const {api,tick}=fixture(t);
  const source=read(file);
  const m={id:file,current_leg:1,status:'playing',turn_player_id:'A'};
  const ctx=vm.createContext({window:{DartArenaManualLegGuard:api},m,submitting:false,profile:{id:'A'},
    renderEntry(){},render(){},canAct:()=>true});
  const sixty=file.startsWith('sixty');
  const end=sixty?source.indexOf('function render(){',source.indexOf('function actionAllowedNow')):source.indexOf('\n',source.indexOf('const canThrow='));
  vm.runInContext(source.slice(source.indexOf('const manualGuard='),end)+
   (sixty?'this.check=actionAllowedNow':'this.check=canThrow'),ctx);
  assert.equal(ctx.check(),true);
  m.current_leg++;
  assert.equal(ctx.check(),false);
  assert.equal(ctx.canAct(),true);
  tick(1999);assert.equal(ctx.check(),false);
  tick(1);assert.equal(ctx.check(),true);
 });
}
