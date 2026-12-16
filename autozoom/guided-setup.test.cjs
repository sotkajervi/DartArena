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

test('retry preserves approved first dart and waits for removal confirmation',()=>{
 const handler=s.slice(s.indexOf("wq('camWizardRetry').addEventListener"),s.indexOf("wSave.addEventListener"));
 assert.match(handler,/t\.session\?\.stop\(\)/);
 assert.match(handler,/t\.raw=null;t\.corrected=null;t\.crop=null;t\.phase='retry'/);
 assert.doesNotMatch(handler,/t\.samples\s*=|t\.draft\s*=|armWizard\(/);
 assert.match(s,/Bekreft at kun pil 1 står igjen/);
 assert.match(s,/\['empty','retry'\]\.includes\(trial\.phase\)/);
 assert.match(s,/button\.style\.display=show\?'':'none'/);
 assert.match(s,/visible\(wRetry,retry\)/);
 assert.match(s,/visible\(wSave,n===2&&review&&!!t\.corrected\)/);
 const code=handler.slice(handler.indexOf('()=>{')+5,handler.lastIndexOf('});'));
 for(const samples of [[],[{dx:.1,dy:.2}]]){
   const draft={hitOffsetX:.1,hitOffsetY:.2};
   let stopped=0,prompted=0;
   const trial={samples,draft,session:{stop(){stopped++}},raw:{},corrected:{},crop:{},phase:'review'};
   vm.runInNewContext('(function(){'+code+'})()', {trial,clearTimeout(){},wizardPrompt(){prompted++}});
   assert.equal(trial.samples,samples);
   assert.equal(trial.draft,draft);
   assert.equal(trial.phase,'retry');
   assert.equal(trial.raw,null);
   assert.equal(stopped,1);
   assert.equal(prompted,1);
 }
});

test('unified wizard starts without saved geometry and commits only after both darts',()=>{
 assert.doesNotMatch(s,/camWizardStart/);
 assert.match(s,/trial=\{config:null,physical,width,height/);
 assert.match(s,/phase:'bull'/);
 assert.match(s,/t\.bull=pt;t\.phase='d20'/);
 assert.match(s,/Z\.calibration\(video,t\.bull,pt,t\.device\)/);
 assert.match(s,/t\.config=\{\.\.\.settings,\.\.\.framing/);
 assert.match(s,/t\.phase='empty';wizardPrompt\(\);return/);
 assert.match(s,/Z\.saveConfig\(localStorage,\{\.\.\.t\.config,\.\.\.offset\}\)/);
});

test('practice popup uses match compositor and continuous tracking without saving calibration',()=>{
 const source=s.slice(s.indexOf('/* Local practice'),s.indexOf('loadFraming();updateHelp();\n})();'));
 assert.match(source,/Z\.create\(new MediaStream\(\[physical\]\),config,\{recoverSource:false\}\)/);
 assert.match(source,/practiceVideo\.srcObject=p\.session\.stream/);
 assert.doesNotMatch(source,/p\.session\.pauseTracking\(\)/);
 assert.match(source,/p\.session\.resetToT20\(\)/);
 assert.match(source,/p\.session\?\.stop\(\)/);
 assert.match(source,/practiceVideo\.srcObject=null/);
 assert.doesNotMatch(source,/Bekreft tom skive|Avslutt runde|Neste runde/);
 assert.match(source,/Nullstill til T20/);
 assert.match(source,/practiceVideo\.srcObject=p\.session\.stream;\s*startPracticeRound\(p\)/);
 assert.doesNotMatch(source,/Z\.saveConfig|Z\.setSelected|physical\.stop\(/);
});
