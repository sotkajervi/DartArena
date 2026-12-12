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
