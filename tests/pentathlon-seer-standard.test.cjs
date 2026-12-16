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
