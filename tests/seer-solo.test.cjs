const {test}=require('node:test'),a=require('node:assert/strict'),S=require('../seer-solo');
const visit=(spec,hits,tracked=[true,true,true],missOnly=false)=>S.resolve(spec,hits,tracked,missOnly);
test('61 reuses the X01 checkout proposal, including early bust, bull and uncertainty',()=>{
 const s={kind:'sixty_one',target:61};
 let r=visit(s,['T7','D20',null],[true,true,true]);a.equal(r.p.hit,true);a.equal(r.p.darts,2);a.deepEqual(r.hits,['T7','D20']);
 r=visit(s,['T20',null,null],[true,false,false]);a.equal(r.p.hit,false);a.equal(r.p.darts,1);
 a.equal(visit(s,['S20',null,'D20']),null);
 a.equal(visit(s,['T7','D20','S1']),null);
 r=visit({kind:'sixty_one',target:50},['D25',null,null],[true,false,false]);a.equal(r.p.hit,true);a.equal(r.p.darts,1);
 r=visit(s,[null,null,null],[true,true,true],true);a.equal(r.p.hit,false);a.deepEqual(r.hits,['MISS','MISS','MISS']);
});
test('Half-It passes actual ordered darts to the solo evaluator, including non-target hits',()=>{
 const spec={kind:'half',evaluate:ds=>({success:true,points:ds.filter(d=>d.n===13).reduce((n,d)=>n+d.n*d.mult,0)})};
 const r=visit(spec,['T13','D20','S13']);a.equal(r.p.score,52);a.deepEqual(r.p.physical,[{n:13,mult:3},{n:20,mult:2},{n:13,mult:1}]);
 a.equal(visit(spec,['T13',null,'S13']),null);
 a.equal(visit({...spec,exactRequired:true,exactTarget:null},['T13','D20','S13']),null);
});
test('JDC uses the existing shared target mapping and does not skip partial or ordered doubles',()=>{
 const sh={kind:'jdc',positions:Array.from({length:3},()=>({kind:'shanghai',target:'10'})),evaluate:codes=>codes.join('')==='SDT'?160:0};
 a.deepEqual(visit(sh,['S10','D10','T10']).p.codes,['S','D','T']);a.equal(visit(sh,['S10','D10','T10']).p.score,160);
 const dbl={kind:'jdc',positions:['D19','D20','BULL'].map(target=>({kind:'double',target})),evaluate:codes=>codes.filter(c=>c==='H').length};
 a.deepEqual(visit(dbl,['D19','D20','D25']).p.codes,['H','H','H']);
 a.deepEqual(visit(dbl,['D20','D19','S25']).p.codes,['M','M','M']);
 a.equal(visit(dbl,['D19',null,'D25']),null);
 const partial={...dbl,positions:dbl.positions.slice(2)};
 a.equal(visit(partial,['D25',null,null],[true,false,false]).p.darts,1);
 a.equal(visit(partial,['D25','D20',null]),null);
});
