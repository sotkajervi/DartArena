'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Core=require('../seer-core.js');
function event(id,revision,status='throwing',segments=['T20'],extra={}){
 const darts=segments.map((segment,i)=>{const hit=segment==='BULL'?'D25':segment==='25'?'S25':segment;
  return {number:i+1,segment,score:Core.points(hit),base_score:segment==='BULL'?50:segment==='25'?25:segment==='MISS'?0:Number(segment.slice(1)),multiplier:segment==='BULL'||segment==='25'?1:segment==='MISS'?0:{S:1,D:2,T:3}[segment[0]],throw_id:'board_capture'+i};
 });
 return {schema_version:1,board_id:'board',turn_id:id,revision,status,reason:status==='ended'?'reset':status==='collecting'?'hand_detected':'dart',synced:true,darts,darts_detected:darts.length,total_score:darts.reduce((n,d)=>n+d.score,0),...extra};
}
test('ScoreV2 validates documented whole-turn schema, board, hit order and bull/miss mapping',()=>{
 const f=event('turn',2,'complete',['BULL','25','MISS']);
 a.deepEqual(Core.readScoreV2(f,'board').darts.map(d=>d.hit),['D25','S25','MISS']);
 for(const invalid of [{...f,board_id:'other'},{...f,total_score:5},{...f,revision:-1},{...f,darts:[...f.darts].reverse()},{...f,darts:[{...f.darts[0],base_score:25},...f.darts.slice(1)]},{...f,schema_version:2},{...f,status:'throwing'}])a.equal(Core.readScoreV2(invalid,'board'),null);
 a.equal(Core.readScoreV2(JSON.stringify(f),'board'),null);
});
test('Monotonic revisions and retired physical turns cannot become a second visit',()=>{
 const gate=Core.createScoreV2Gate(),read=f=>Core.readScoreV2(f,'board');
 a.equal(gate.accept(read(event('one',1))),'accepted');
 a.equal(gate.accept(read(event('one',1))),'stale');
 a.equal(gate.accept(read(event('one',3,'complete',['T20','S19','S5']))),'accepted');
 a.equal(gate.accept(read(event('one',2))),'stale');
 a.equal(gate.accept(read(event('two',1))),'missing_end');
 a.equal(gate.accept(read(event('one',4,'ended',['T20','S19','S1']))),'accepted');
 gate.retire();
 a.equal(gate.accept(read(event('one',5,'ended',['T20','S19','S1']))),'retired');
 a.equal(gate.accept(read(event('two',1))),'accepted');
 a.equal(gate.accept(read(event('one',6,'ended',['T20','S19','S1']))),'retired');
});
test('An empty throwing snapshot does not retire the next physical turn ID',()=>{
 const gate=Core.createScoreV2Gate(),read=f=>Core.readScoreV2(f,'board');
 a.equal(gate.accept(read(event('next',0,'throwing',[],{reason:'snapshot'}))),'accepted');
 a.equal(gate.accept(read(event('next',2,'throwing',['T20','S19']))),'accepted');
 gate.retire();
 a.equal(gate.accept(read(event('next',3,'ended',['T20','S19','S5']))),'retired');
 a.equal(gate.accept(read(event('empty',0,'throwing',[],{reason:'snapshot'}))),'accepted');
 gate.retire(); // an empty snapshot was not a scored turn
 a.equal(gate.accept(read(event('empty',1))),'accepted');
});
test('Profile preference is per account and supports granted players',async()=>{
 const store=new Map([['dartarena-seer-score-engine-v1:owner','scorev2']]);
 for(const [isOwner,id,expected] of [[true,'owner','scorev2'],[true,'other',null],[false,'owner','scorev2'],[false,'other','helper']]){
   const db={auth:{getUser:async()=>({data:{user:{id,user_metadata:{seer_board_id:'board'}}}})},rpc:async name=>({data:name==='is_owner'?isOwner:true})};
   const window={localStorage:{getItem:key=>store.get(key)},DartArenaSupabaseClient:db};
   vm.runInNewContext(fs.readFileSync('seer-account.js','utf8'),{window,document:{readyState:'loading',addEventListener(){}}});
   const account=await window.DartArenaSeerAccount.loadPlayer();
   a.equal(account.scoreEngine,expected);
 }
});

test('ScoreV2 X01 history is separate from helper history and private to the owner',()=>{
 const map=new Map(),storage={get length(){return map.size},key:i=>[...map.keys()][i],getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const archive=Core.createLogArchive(storage,'a'),id=archive.newSession('scorev2-local-x01','abcdefgh');
 a.ok(archive.append(id,1,{event:'connect_attempt',dartArenaVersion:'test-build'}));
 a.ok(archive.append(id,3,{event:'transport_lost'}));
 const log=archive.read(id);
 a.equal(log.engine,'ScoreV2');a.equal(log.dartArenaVersion,'test-build');a.equal(log.partial,true);
 a.equal(Core.createLogArchive(storage,'b').read(id),null);
 archive.remove(id);a.deepEqual(archive.list(),[]);
});
