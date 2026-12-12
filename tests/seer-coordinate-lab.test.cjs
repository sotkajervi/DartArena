const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../seer-coordinate-lab.js');
test('automatically fits an affine model and checks held-out segment predictions',()=>{
 const ns=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
 const rows=ns.map(n=>{const target=D.center(n,3);return {x:target[0]*.7+.1,y:target[1]*.5-.05,target,hit:'T'+n,cam:0,cal:'synthetic'}});
 const [g]=D.evaluate(rows);assert.equal(g.validation,5);assert.equal(g.agreement,1);assert.equal(D.fit(rows.slice(0,3)),null);
 assert.equal(D.evaluate([...rows,...rows])[0].distinct,20);
 assert.equal(D.evaluate(rows.map(r=>({...r,cal:'new'})).concat(rows)).length,2);
});
test('accepts single-dart consensus only and rejects calibration failures and ambiguous frames',()=>{
 const box={0:[0,0,100,100],1:[0,0,100,100],2:[0,0,100,100],3:[0,0,100,100]};
 const rows=[0,1,2,3].map(Cam=>({Cam,dx:50,dy:20,c:150,score:60,multiplier:3,base_score:20}));
 const event={event:'score',payload:[{id:'capture',board_bound_boxes:box},{calibration_id:'a'},...rows]};
 assert.equal(D.observations({events:[event,event]}).length,4);
 assert.equal(D.observations({events:[{...event,payload:[event.payload[0],{calibration_id:'a',has_calibration_error:true},...rows]}]}).length,0);
 assert.equal(D.observations({events:[{...event,payload:[...event.payload,{...rows[0],dx:55}]}]}).length,0);
 assert.equal(D.observations({events:[{...event,payload:[...event.payload.slice(0,2),...rows.slice(0,2)]}]}).length,0);
});