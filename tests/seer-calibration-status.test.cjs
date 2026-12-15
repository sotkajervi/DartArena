'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),{create}=require('../seer-calibration-status.js');
test('calibration status retains last observed event and separates boards and samples',()=>{
 const c=create();a.equal(c.read('a'),null);a.equal(c.observe('a','ping',10),false);
 a.equal(c.observe('a','calibration-successfully',20),true);
 a.deepEqual(c.read('a'),{ok:true,at:20});a.equal(c.read('b'),null);
 c.observe('b','calibration-failed',30);c.observe('demo','board-calibration-error',40);
 a.deepEqual(c.read('a'),{ok:true,at:20});a.deepEqual(c.read('b'),{ok:false,at:30});
 a.equal(c.observe('b','calibration-successfully',25),false);c.remove('demo');a.equal(c.read('demo'),null);
 c.clear();a.equal(c.read('a'),null);
});
test('both Owner test pages load diagnostic helper before UI; normal match pages do not',()=>{
 for(const p of ['owner-seer-test.html','owner-seer-v2.html']){const h=fs.readFileSync(p,'utf8');a.match(h,/id="seerCalibration"/);a.ok(h.indexOf('seer-calibration-status.js')<h.indexOf('owner-seer-test.js'));}
 for(const p of ['match.html','room.html','local-head-to-head.html','cricket.html'])a.doesNotMatch(fs.readFileSync(p,'utf8'),/seer-calibration-status\.js/);
});
