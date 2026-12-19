'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
const M=require('../manual-darts.js');
test('Exact SEER segment choices, scoring and terminal dart rules',()=>{
 a.equal(M.choices.length,63);a.equal(new Set(M.choices).size,63);a.equal(M.points('T25'),null);
 a.deepEqual(M.evaluate(501,['T20','T20','T20']),{score:180,rest:321,kind:'score',darts:3,options:{}});
 a.equal(M.evaluate(501,['T20']).kind,'pending');
 a.equal(M.evaluate(501,['MISS','MISS','MISS']).score,0);
 a.deepEqual(M.evaluate(40,['D20']),{score:40,rest:0,kind:'checkout',darts:1,options:{doubleConfirmed:true,darts:1}});
 a.equal(M.evaluate(40,['S20','S20']).kind,'bust');
 a.equal(M.evaluate(40,['T20']).rest,40);
 a.equal(M.evaluate(41,['D20']).kind,'bust');
 a.equal(M.evaluate(40,['D20','MISS']),null);
 a.equal(M.evaluate(50,['D25']).kind,'checkout');
 a.equal(M.evaluate(50,['S25','S25']).kind,'bust');
 a.equal(M.evaluate(301,['T20','D20','T20'],true).score,100);
 a.equal(M.evaluate(301,['T20','S20','MISS'],true).score,0);
 a.equal(M.evaluate(301,['MISS','MISS','D25'],true).options.doubleInConfirmed,true);
 a.equal(M.evaluate(301,['D1','T20','T20'],true).rest,179);
});
test('Standalone and both same-page handoffs use the shared module before controllers',()=>{
 for(const [file,controller] of [['match.html','set-engine.js'],['local-head-to-head.html','local-h2h.js'],['ai-rival-501.html','ai-rival-h2h.js'],['local-special.html','local-special.js'],['pentathlon-2p.html','pentathlon-2p.js'],['challenge-same-page-handoff-dev.js','set-engine.js'],['tournament-same-page-handoff-dev.js','set-engine.js']]){
  const s=fs.readFileSync(file,'utf8');const n=s.indexOf('manual-darts.js?v=20261215-dartbydart1'),c=s.indexOf(controller+'?v='+(controller==='local-special.js'?'20261219-cricketedit1':controller==='pentathlon-2p.js'?'20261217-emptyrevision1':'20261215-dartbydart1'));a.ok(n>=0&&c>n,file);
 }
 for(const file of ['local-h2h.js','ai-rival-h2h.js','local-special.js','pentathlon-2p.js','set-engine.js'])a.match(fs.readFileSync(file,'utf8'),/DartArenaManualDarts\?\.mount/);
});
