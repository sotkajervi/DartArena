'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const s=fs.readFileSync('autozoom/camera-calibration.js','utf8');
test('two consecutive darts use existing detector and require explicit tip correction',()=>{
 assert.match(s,/onStableHit:raw=>/);
 assert.match(s,/t\.session\?\.pauseTracking\(\)/);
 assert.match(s,/t\.samples\.push\(sample\);t\.draft=[^\n]+;\s*armWizard\(\)/);
 assert.match(s,/t\.samples\.length!==1/);
 assert.match(s,/!t\.raw\|\|!t\.corrected/);
 assert.match(s,/average\(samples\.map\(s=>s\.dx\)\)/);
 assert.match(s,/average\(samples\.map\(s=>s\.dy\)\)/);
 assert.doesNotMatch(s,/t\.verify/);
 const avg=s.match(/const average=([^;]+);/)[1];
 const f=vm.runInNewContext(avg);
 assert.equal(f([.2,.4]).toFixed(2),'0.30');
 assert.equal(f([-.1,.1]),0);
});
test('wizard commits only on save, cancellation preserves settings and physical track',()=>{
 const trial=s.slice(s.indexOf('const wizard=document.createElement'));
 assert.equal((trial.match(/Z\.saveConfig\(/g)||[]).length,1);
 assert.match(trial,/wSave\.addEventListener\('click'/);
 const stop=s.slice(s.indexOf('function wizardStop'),s.indexOf('function wizardRender'));
 assert.match(stop,/trial\.session\?\.stop\(\)/);
 assert.doesNotMatch(stop,/physical\.stop|removeItem|saveConfig/);
});

test('modal warns before first dart and maps second dart crop back to source coordinates',()=>{
 assert.match(s,/<dialog id="camWizardBody"/);
 assert.match(s,/Viktig: La pil 1 stå i skiva/);
 assert.match(s,/wBody\.showModal\(\)/);
 assert.match(s,/wBody\.close\(\)/);
 assert.match(s,/t\.crop=window\.DartArenaAutoZoom\.zoomCrop/);
 assert.match(s,/const crop=t\.samples\.length===1\?t\.crop:/);
 assert.match(s,/crop\.x\+\(event\.clientX-rect\.left\)\/rect\.width\*crop\.width/);
 assert.match(s,/crop\.y\+\(event\.clientY-rect\.top\)\/rect\.height\*crop\.height/);
 assert.match(s,/wCtx\.drawImage\(video,crop\.x,crop\.y,crop\.width,crop\.height,0,0,w,h\)/);
});
