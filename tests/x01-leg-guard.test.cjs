const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

function game(t){
 t.mock.timers.enable({apis:['setTimeout']});
 const element=()=>Object.assign(new EventTarget(),{value:'',classList:{toggle(){},contains(){return true}},focus(){}});
 const nodes={},document=Object.assign(element(),{getElementById:id=>nodes[id]??=element()});
 const window=Object.assign(element(),{DartArenaCheckout:{possibleDarts:()=>[3],askDarts:async()=>3},
   DartArenaManualDarts:{mount(api){window.picker=api},isOpen:()=>false}});
 let row={id:'m',game:501,current_set:1,current_leg:1,status:'playing',player1_id:'A',player2_id:'B',
   turn_player_id:'A',player1_score:76,player2_score:40,updated_at:'v1'};
 const calls=[];
 const applyScoreState=next=>{row=next;window.dispatchEvent(new Event('dartarena:score-state'))};
 const db={from(){return {select(){return this},eq(){return this},abortSignal(){return this},single:async()=>({data:row})}},rpc(name,args){
   calls.push(args.p_score);
   return {abortSignal:async()=>({data:{match:{...row,updated_at:'v'+(calls.length+1),current_leg:2,
    player1_score:501,player2_score:501,turn_player_id:args.p_darts?'A':'B'}}})};
 }};
 window.DartArenaMatchEngineState={match:()=>row,profile:()=>({id:'A'}),client:()=>db,matchId:()=>'m',applyScoreState};
 let boot;
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../set-engine.js'),'utf8'),{
   window,document,navigator:{onLine:true},Event,AbortController,console,setInterval:f=>{boot=f},clearInterval(){},
   setTimeout,clearTimeout,requestAnimationFrame:f=>f()
 });
 boot();
 const input=nodes.matchScoreInput;
 const enter=async(value='')=>{
   input.value=value;input.dispatchEvent(new Event('input'));
   input.dispatchEvent(Object.assign(new Event('keydown'),{key:'Enter'}));
   await new Promise(setImmediate);
 };
 return {input,window,document,calls,enter,button:nodes.matchScoreBtn,update:patch=>applyScoreState({...row,...patch})};
}

test('Checkout followed by extra Enter, click and manual darts, then normal empty Enter',async t=>{
 const {input,window,calls,button,enter,update}=game(t);
 await enter('76');
 assert.equal(input.disabled,true);
 t.mock.timers.tick(710);
 update({}); // duplicate realtime snapshot must not extend the guard
 await enter();
 input.value='60';button.dispatchEvent(new Event('click'));
 assert.equal(window.picker.context(),null);
 assert.equal(await window.picker.submit({token:'v2',rest:501},{kind:'score',score:60}),false);
 t.mock.timers.tick(1289);
 assert.equal(button.disabled,true);
 assert.deepEqual(calls,[76]);
 t.mock.timers.tick(1);
 assert.equal(input.disabled,false);
 await enter();
 assert.deepEqual(calls,[76,0]);
});
test('SEER registers during the guard and expiry preserves opponent turn',async t=>{
 const {window,update,calls,input}=game(t);
 const auto=window.DartArenaX01AutoScore;
 auto.setLocked(true);
 assert.equal(await auto.submit('v1',{kind:'checkout',score:76,darts:3}),true);
 t.mock.timers.tick(100);
 assert.equal(auto.available(),true);
 assert.equal(await auto.submit('v2',{kind:'score',score:60}),true);
 auto.setLocked(false);
 t.mock.timers.tick(2000);
 assert.equal(input.disabled,true);
 assert.deepEqual(calls,[76,60]);
});
test('New set via remote update, ordinary visit and match end',async t=>{
 const {update,input}=game(t);
 update({current_leg:3,updated_at:'v2'});
 t.mock.timers.tick(2000);
 update({current_set:2,current_leg:1,updated_at:'v3'});
 assert.equal(input.disabled,true);
 t.mock.timers.tick(2000);
 assert.equal(input.disabled,false);
 update({updated_at:'v4'});
 assert.equal(input.disabled,false);
 update({status:'finished',updated_at:'v5'});
 t.mock.timers.tick(2000);
 assert.equal(input.disabled,true);
});

test('Mobile keypad ignores taps during the guard, then submits normally',async t=>{
 const {input,button,window,document,calls}=game(t);
 const keys=[];
 let tap;
 window.matchMedia=()=>({matches:true,addEventListener(){}});
 document.body={classList:{contains:()=>true}};
 document.getElementById=id=>({matchScoreInput:input,matchScoreBtn:button})[id];
 document.querySelector=()=>({insertAdjacentElement(){}});
 document.createElement=()=>({
   dataset:{},setAttribute(){},closest(){return this},appendChild:b=>keys.push(b),
   querySelectorAll:()=>keys,addEventListener(k,fn){tap=fn}
 });
 input.getAttribute=()=>null;
 input.setAttribute=()=>{};
 button.click=()=>button.dispatchEvent(new Event('click'));
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../mobile-x01-keypad.js'),'utf8'),{
   document,window,Event,KeyboardEvent:class extends Event{constructor(k,e){super(k);this.key=e.key}},
   MutationObserver:class{observe(){}}
 });
 const press=async(...values)=>{
   for(const v of values)tap({target:keys.find(b=>(b.dataset.digit??b.dataset.action)===String(v))});
   await new Promise(setImmediate);
 };
 await press(7,6,'enter');
 t.mock.timers.tick(710);
 await press('enter',0,'enter');
 assert.deepEqual(calls,[76]);
 assert.equal(input.value,'');
 t.mock.timers.tick(1290);
 await press(6,0,'enter');
 assert.deepEqual(calls,[76,60]);
});
