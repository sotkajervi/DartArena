const {test}=require('node:test'),a=require('node:assert/strict'),D=require('../seer-digital-board.js');
test('Digital board uses valid segment markers, not raw camera coordinates',()=>{
 a.equal(D.parse('T20').points,60);a.equal(D.parse('D25').points,50);a.equal(D.parse('MISS').points,0);a.equal(D.parse('T25'),null);
 a.equal(D.marker('MISS'),null);a.ok(Math.abs(D.marker('T20').u)<1e-8);a.ok(D.marker('T20').v<0);a.ok(D.marker('T19').v>0);
 a.ok(Math.hypot(...Object.values(D.marker('D20')))>.9);a.ok(Math.hypot(...Object.values(D.marker('D25')))<.038);
 a.notDeepEqual(D.marker('T20',0,2),D.marker('T20',1,2));
});
test('Digital source preference is match-scoped for X01 variants',()=>{
 const values=new Map();global.sessionStorage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const m={id:'match',game_variant:'x01',game:501};
 a.equal(D.requested(m,'me'),false);a.equal(D.set(m.id,'me',true),true);a.equal(D.requested(m,'me'),true);
 a.equal(D.requested(m,'other'),false);a.equal(D.requested({...m,game:301},'me'),true);a.equal(D.requested({...m,game_config:{chicago:true}},'me'),true);a.equal(D.requested({...m,game_variant:'cricket'},'me'),true);a.equal(D.requested({...m,game_variant:'unsupported'},'me'),false);
 D.set(m.id,'me',false);a.equal(D.requested(m,'me'),false);a.equal(D.choice(m,'me'),false);delete global.sessionStorage;
});

test('Dark background removes perimeter-connected white only, preserves enclosed light areas',()=>{
 const w=5,h=5,data=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const outer=x===0||y===0||x===4||y===4,center=x===2&&y===2;
   data.set(outer||center?[255,255,255,255]:[35,30,20,255],(y*w+x)*4);
 }
 D.darkenOutside(data,w,h);
 a.deepEqual([...data.slice(0,4)],[7,16,18,255]);
 a.deepEqual([...data.slice(12*4,13*4)],[255,255,255,255]);
 a.deepEqual([...data.slice(6*4,7*4)],[35,30,20,255]);
});

test('Display snapshots are bounded, validated and cannot roll back within a source epoch',()=>{
 const v={version:1,epoch:1,seq:4,visible:true,connected:true,hits:['T20','S25','']};
 a.deepEqual(D.normalizeSnapshot(v),v);
 for(const bad of [{...v,hits:['T20','T25','']},{...v,hits:['T20']},{...v,seq:-1},{...v,visible:'true'},{...v,epoch:NaN}])a.equal(D.normalizeSnapshot(bad),null);
 a.equal(D.newer({...v,seq:3},v),false);a.equal(D.newer({...v,seq:4},v),true);a.equal(D.newer({...v,epoch:2,seq:0},v),true);
 a.equal(D.ordinary({game_variant:'x01',game:501}),true);a.equal(D.ordinary({game_variant:'x01',game:501,game_config:{chicago:true}}),false);
});

test('Shared SEER account mode migrates old settings without silently disabling camera',async()=>{
 const vm=require('node:vm'),fs=require('node:fs');let updates;
 const user={id:'owner',user_metadata:{seer_board_id:'board-1',seer_default_enabled:true}};
 const window={DartArenaSupabaseClient:{auth:{getUser:async()=>({data:{user}}),updateUser:async({data})=>{updates=data;return {data:{user}}}},rpc:async()=>({data:true})}};
 vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../seer-account.js'),'utf8'),{window,document:{readyState:'loading',addEventListener(){}}});
 const A=window.DartArenaSeerAccount;
 a.equal(A.preferredMode(user.user_metadata),'seer');
 a.equal(A.preferredMode({seer_board_id:'board-1',seer_default_enabled:false}),'manual');
 a.equal(A.preferredMode({seer_board_id:'board-1',seer_media_mode:'digital'}),'digital');
 a.equal(A.preferredMode({seer_media_mode:'digital'}),'manual');
 a.equal(A.preferredMode({seer_board_id:'board-1',seer_media_mode:'invalid'}),'manual');
 const account=await A.load();a.equal(account.mediaMode,'seer');a.equal(account.defaultEnabled,true);
 await A.save(account,'board-1','digital');a.equal(updates.seer_media_mode,'digital');a.equal(updates.seer_default_enabled,true);
 await A.save(account,'',true);a.equal(updates.seer_media_mode,'manual');a.equal(updates.seer_default_enabled,false);
});

test('Digital display bridge rejects wrong match and sender and does not write score state',()=>{
 const emitted=[],b=D.bridge({matchId:'a',other:'opponent',video:null,send:(event,payload)=>emitted.push({event,payload})});
 const view={version:1,epoch:1,seq:1,visible:false,connected:false,hits:['','','']};
 b.attach({mount(_video,send){send(view)},snapshot:()=>view},null);
 b.heartbeat();a.equal(emitted.length,2);a.equal(emitted[0].event,'seer-digital-view');a.equal(emitted[0].payload.matchId,'a');
 a.equal(b.accept({from:'wrong',matchId:'a',view}),false);a.equal(b.accept({from:'opponent',matchId:'wrong',view}),false);
 a.equal(b.accept({from:'opponent',matchId:'a',view}),true);b.stop();b.heartbeat();a.equal(emitted.length,2);
});
