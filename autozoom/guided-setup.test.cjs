'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const s=fs.readFileSync('autozoom/camera-calibration.js','utf8');
test('guided trial uses current detector and does not save before explicit confirmation',()=>{
 assert.match(s,/onStableHit:raw=>/);
 assert.match(s,/t\.session\?\.pauseTracking\(\)/);
 assert.match(s,/t\.samples\.length<3/);
 assert.match(s,/t\.verify===3\?'done':'empty'/);
 const trial=s.slice(s.indexOf('const wizard=document.createElement'));
 assert.equal((trial.match(/Z\.saveConfig\(/g)||[]).length,1);
 assert.match(trial,/wSave\.addEventListener\('click'/);
 assert.match(trial,/t\.phase!=='done'/);
});
test('wizard only stops its own session',()=>{
 const stop=s.slice(s.indexOf('function wizardStop'),s.indexOf('function wizardRender'));
 assert.match(stop,/trial\.session\?\.stop\(\)/);
 assert.doesNotMatch(stop,/physical\.stop|removeItem|saveConfig/);
});
