'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
function fixture(){
  const start=source.indexOf('function refreshVisibleLobby(){');
  assert.ok(start>=0,'visibility-aware lobby scheduler exists');
  const scheduler=source.slice(start);
  const listeners={},intervals=[];
  let calls=0;
  const ctx={profile:{id:'fixture'},lobbyLoading:false,
    document:{hidden:false,addEventListener:(type,fn)=>{listeners[type]=fn;}},
    loadLobby:async()=>{calls++;},
    console:{warn(){}},
    setInterval:(fn,ms)=>{intervals.push({fn,ms});}};
  vm.runInNewContext(scheduler,ctx);
  assert.equal(intervals.length,1);
  assert.equal(intervals[0].ms,5000);
  return {ctx,run:intervals[0].fn,visibility:()=>listeners.visibilitychange(),calls:()=>calls};
}
test('visible lobby retains five-second recovery polling; hidden lobby makes zero scheduled refreshes',()=>{
  const f=fixture();
  for(let i=0;i<12;i++)f.run();
  assert.equal(f.calls(),12);
  f.ctx.document.hidden=true;
  f.visibility();
  for(let i=0;i<120;i++)f.run();
  assert.equal(f.calls(),12);
  f.ctx.document.hidden=false;
  f.visibility();
  assert.equal(f.calls(),13);
  f.run();
  assert.equal(f.calls(),14);
});
test('signed out or busy lobby cannot start duplicate refresh',()=>{
  const f=fixture();
  f.ctx.lobbyLoading=true;
  f.run();f.visibility();
  assert.equal(f.calls(),0);
  f.ctx.lobbyLoading=false;
  f.ctx.profile=null;
  f.run();f.visibility();
  assert.equal(f.calls(),0);
  f.ctx.profile={id:'fixture'};
  f.visibility();
  assert.equal(f.calls(),1);
});
test('existing immediate challenge realtime handlers are retained',()=>{
  assert.match(source,/function setupChallengeRealtime\(\)/);
  assert.match(source,/if\(row.status==='room'\)enterAcceptedRoom\(row.id\)/);
  assert.match(source,/event:'INSERT',schema:'public',table:'challenges'/);
});
