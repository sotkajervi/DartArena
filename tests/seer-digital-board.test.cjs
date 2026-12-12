const {test}=require('node:test'),a=require('node:assert/strict'),D=require('../seer-digital-board.js');
test('Digital board uses valid segment markers, not raw camera coordinates',()=>{
 a.equal(D.parse('T20').points,60);a.equal(D.parse('D25').points,50);a.equal(D.parse('MISS').points,0);a.equal(D.parse('T25'),null);
 a.equal(D.marker('MISS'),null);a.ok(Math.abs(D.marker('T20').u)<1e-8);a.ok(D.marker('T20').v<0);a.ok(D.marker('T19').v>0);
 a.ok(Math.hypot(...Object.values(D.marker('D20')))>.9);a.ok(Math.hypot(...Object.values(D.marker('D25')))<.038);
 a.notDeepEqual(D.marker('T20',0,2),D.marker('T20',1,2));
});
test('Digital source is explicit and limited to ordinary X01 501',()=>{
 const values=new Map();global.sessionStorage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const m={id:'match',game_variant:'x01',game:501};
 a.equal(D.requested(m,'me'),false);a.equal(D.set(m.id,'me',true),true);a.equal(D.requested(m,'me'),true);
 a.equal(D.requested(m,'other'),false);a.equal(D.requested({...m,game:301},'me'),false);a.equal(D.requested({...m,game_config:{chicago:true}},'me'),false);
 D.set(m.id,'me',false);a.equal(D.requested(m,'me'),false);delete global.sessionStorage;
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
