const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');

test('Pentathlon mounts the same tournament HUD structure and X01 rest preview',async()=>{
  const nodes={};
  const make=()=>({isConnected:true,children:[],dataset:{},hidden:false,append(...items){for(const item of items){if(item.parent)item.parent.children=item.parent.children.filter(x=>x!==item);item.parent=this;this.children.push(item)}},before(item){const parent=this.parent;assert.ok(parent);item.parent=parent;parent.children.splice(parent.children.indexOf(this),0,item)},querySelector(id){return nodes[id]},remove(){}});
  const dock=make(),anchor=make();dock.append(anchor);
  let args,canEdit=true,stopped=false;
  const window={addEventListener(){},DartArenaSeerAccount:{loadPlayer:async()=>({userId:'user',board:'board',mediaMode:'seer'})},DartArenaSeerCore:{mountVisitPanel(options){args=options;for(const id of ['#saDetails','#saLiveDarts','#saFooter']){nodes[id]=make();options.element.append(nodes[id])}return {sync(){},stop(){stopped=true},canEditPrevious:()=>canEdit}}},DartArenaSeerPentathlon:{},DartArenaSeerLive501:{previewVisit:()=>({kind:'score',rest:321})}};
  const document={createElement:make,querySelector:()=>true,getElementById:()=>null};
  vm.runInNewContext(source('seer-online-games.js'),{window,document,console});
  const panel=await window.DartArenaSeerOnlineGames.mountPentathlon({anchor,userId:'user',matchId:'match',engine:{},context:()=>null,commit(){},layout(){}});
  assert.ok(panel);
  const mount=dock.children[0];
  assert.equal(mount.id,'seerOnlineMount');
  assert.equal(dock.children[1],anchor);
  const hud=mount.children.find(x=>x.className==='seer-online-visit');
  assert.ok(hud);
  assert.deepEqual(hud.children,[nodes['#saLiveDarts'],nodes['#saFooter']]);
  const preview=nodes['#saLiveDarts'].children[0];
  assert.equal(preview.id,'seerOnlineRest');
  args.renderPreview({context:{rest:501},hits:['T20','T20','T20'],tracked:[true,true,true]});
  assert.equal(preview.textContent,'Rest: 321');
  assert.equal(preview.hidden,false);
  args.renderPreview({context:{},hits:['T20','',''],tracked:[true,false,false]});
  assert.equal(preview.hidden,true);
  assert.equal(panel.canEditPrevious(),true);
  canEdit=false;assert.equal(panel.canEditPrevious(),false);
  panel.stop();assert.equal(stopped,true);assert.equal(panel.canEditPrevious(),false);
});

test('previous corrections use the safe SEER boundary both before and after the dialog',()=>{
  const js=source('pentathlon-room-test.js');
  const guard=js.match(/function canCorrectPentathlon\(\)\{[\s\S]*?\n\}/)[0];
  const ctx={seerUncertain:false,seerLocked:true,seerPanel:{canEditPrevious:()=>true},saving:false,isCancelled:()=>false,msg(){}};
  vm.createContext(ctx);vm.runInContext(guard,ctx);
  assert.equal(ctx.canCorrectPentathlon(),true);
  ctx.seerPanel.canEditPrevious=()=>false;assert.equal(ctx.canCorrectPentathlon(),false);
  ctx.seerLocked=false;assert.equal(ctx.canCorrectPentathlon(),true);
  ctx.seerUncertain=true;assert.equal(ctx.canCorrectPentathlon(),false);
  ctx.seerUncertain=false;ctx.saving=true;assert.equal(ctx.canCorrectPentathlon(),false);
  for(const name of ['ClockDart','ShanghaiDart','HalfDart','Visit']){
    const section=js.split('async function correctPentathlon'+name+'(index){')[1].split('\n}')[0];
    assert.equal((section.match(/if\(!canCorrectPentathlon\(\)\)return;/g)||[]).length,2,name);
  }
  assert.match(js,/mountPentathlon\(\{anchor:\$\('ptX01'\)/);
  assert.match(js,/classList\.toggle\('seer-online-active',live&&seerLocked\)/);
  assert.match(source('pentathlon-room-test.css'),/body\.pt-online-test\.seer-online-active #focusInputDock #ptSpecial\{display:none!important\}/);
});


test('Pentathlon pagehide prevents late SEER layout callbacks from rendering into a detached dock',async()=>{
  const js=source('pentathlon-room-test.js');
  const part=(a,b)=>js.slice(js.indexOf(a),js.indexOf(b,js.indexOf(a)));
  let layout,resolveMount,stopped=0,lookups=0,handler,options;
  const ctx={
    seerClosed:false,sceneReady:true,seerLocked:false,seerPanel:null,
    seerRetry:7,poll:8,channel:'subscription',record:{state:{status:'playing'}},
    uid:'u',challenge:{},activeMatchId:'match',cancelled:false,
    game:()=>({status:'playing'}),mine:()=>true,isCancelled:()=>false,E:{},
    $:()=>{lookups++;return {}},clearTimeout(){},clearInterval(){},
    db:{removeChannel:async()=>{}},
    window:{
      addEventListener(name,fn,opts){assert.equal(name,'pagehide');handler=fn;options=opts},
      DartArenaSeerOnlineGames:{mountPentathlon(args){layout=args.layout;return new Promise(resolve=>{resolveMount=resolve})}}
    }
  };
  vm.createContext(ctx);
  vm.runInContext(part('function render(){','async function refresh(){')+
    part('async function refresh(){','async function recoverSeer(){')+
    part('function seerContext(){','async function save(action,next')+
    part("window.addEventListener('pagehide'","window.addEventListener('dartarena:pentathlon-resume'"),ctx);
  const mounting=ctx.mountSeer();
  assert.equal(lookups,1,'mount locates anchor in active scene');
  assert.equal(options.capture,true);
  handler();
  assert.equal(ctx.seerClosed,true);assert.equal(ctx.sceneReady,false);
  // opponent-focus pagehide has removed #ptSpecial; any attempted DOM access now fails.
  ctx.$=()=>{throw Error('score dock detached')};
  layout(true);layout(false);
  ctx.render();
  assert.equal(ctx.seerContext(),null);
  assert.equal(await ctx.refresh(),false);
  resolveMount({stop(){stopped++;layout(false)}});
  await mounting;
  assert.equal(stopped,1,'late SEER mount is disposed');
  assert.equal(ctx.seerPanel,null);
});

test('Pentathlon in-flight realtime refresh is ignored after pagehide',async()=>{
  const js=source('pentathlon-room-test.js');
  let resolveRead,rendered=0;
  const original={version:1};
  const ctx={seerClosed:false,uid:'u',challenge:{},activeMatchId:'match',cancelled:false,
    isCancelled:()=>false,record:original,pending:[],render(){rendered++},
    db:{from:()=>({select:()=>({eq:()=>({maybeSingle:()=>new Promise(r=>{resolveRead=r})})})})}};
  vm.createContext(ctx);
  vm.runInContext(js.slice(js.indexOf('async function refresh(){'),js.indexOf('async function recoverSeer(){')),ctx);
  const reading=ctx.refresh();
  ctx.seerClosed=true;
  resolveRead({data:{version:2,state:{status:'playing'}}});
  assert.equal(await reading,false);assert.equal(ctx.record,original);assert.equal(rendered,0);
});
