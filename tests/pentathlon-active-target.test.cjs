'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const E=require('../pentathlon-2p-engine.js'),src=fs.readFileSync('pentathlon-room-test.js','utf8');
const start=src.indexOf('function renderPentathlonTarget('),end=src.indexOf('function render(){',start);
const el={textContent:'REST 36',hidden:false};
const render=vm.runInNewContext(src.slice(start,end)+'\nrenderPentathlonTarget',{E,$:id=>{assert.equal(id,'ptTarget');return el}});
function stage(kind){let s=E.create({name1:'A',name2:'B',starter:0});s.current.kind=kind;s.current.used=[0,0];return s;}
function check(s,expected,queued=[]){assert.equal(render(s,queued),expected);assert.equal(el.textContent,expected);assert.equal(el.hidden,false);}
test('X01 stale rest never survives into Shanghai, Clock or Half-It',()=>{
 let s=stage('x01');render(s);assert.equal(el.textContent,'');assert.equal(el.hidden,true);
 s.current.kind='shanghai';check(s,'TALL 1');s.current.used=[6,3];check(s,'TALL 3');s.current.turn=1;check(s,'TALL 2');
 s.current.kind='clock';s.current.clockTarget=[2,5];check(s,'D5');s.current.turn=0;check(s,'D2');
 s.current.kind='half';s.current.used=[6,12];check(s,'D7');s.current.turn=1;check(s,'T10');s.current.used[1]=18;check(s,'BULL 50');
});
test('Clock previews own pending darts, remote state and turn changes remain authoritative',()=>{
 let s=stage('clock');s.current.clockTarget=[4,7];check(s,'D6',[{n:4,m:2},{n:5,m:2}]);check(s,'D4');s.current.turn=1;check(s,'D7');s.current.clockTarget[1]=20;check(s,'D20 FULLFØRT',[{n:20,m:2}]);
});
test('review and finished clear target; next stage refreshes without stale value',()=>{
 const s=stage('shanghai');check(s,'TALL 1');s.status='review';render(s);assert.equal(el.hidden,true);assert.equal(el.textContent,'');
 s.status='playing';s.current.kind='clock';s.current.clockTarget=[1,1];check(s,'D1');s.status='finished';render(s);assert.equal(el.hidden,true);assert.equal(el.textContent,'');
 assert.match(src,/const specialLabel=renderPentathlonTarget\(s,mine\(\)\?pending:\[\]\)/);
 assert.match(src,/\$\('ptSpecialTarget'\)\.textContent=specialLabel/);
});
