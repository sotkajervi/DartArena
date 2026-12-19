const {test}=require('node:test'),assert=require('node:assert/strict');
const {analyze}=require('../owner-seer-map.js');
function visit(stage='local-x01-501',id='a'){
 const darts=[{zone:'S20',x_mm:0,y_mm:-120,ambiguous:false},{zone:'S20',x_mm:1,y_mm:-121,ambiguous:false},{zone:'T20',x_mm:0,y_mm:-103,ambiguous:false}];
 return [{event:'armed',stage},{event:'score',decision:'update',throwId:id,payload:[{},{dart_estimation:{status:'ok',darts}}]},{event:'visit_confirmed',accepted:true,stage,hits:['T20','S20','S20']}];
}
test('maps confirmed visits once, preserves repeated segments and excludes tournaments',()=>{
 const a=visit(),b=visit('local-rival-501','b');
 const result=analyze([...a,...a,...b,...visit('tournament-rival-501','c')]);
 assert.equal(result.points.length,6);assert.equal(result.points[0].v,-120/170);
});
test('rejects uncertainty, corrections, calibration errors, missing and mismatched points',()=>{
 for(const change of [d=>d.ambiguous=true,d=>d.x_mm=100,d=>delete d.y_mm,d=>d.zone='T20']){
  const a=visit();change(a[1].payload[1].dart_estimation.darts[0]);assert.equal(analyze(a).points.length,0);
 }
 const a=visit();a[2].hits[0]='S1';assert.equal(analyze(a).points.length,0);
 const b=visit();b[1].payload[1].has_calibration_error=true;assert.equal(analyze(b).points.length,0);
 const c=visit();c[2].accepted=false;assert.equal(analyze(c).points.length,0);
 assert.equal(analyze([a[0],a[1],b[0],b[2]]).points.length,0);
});
