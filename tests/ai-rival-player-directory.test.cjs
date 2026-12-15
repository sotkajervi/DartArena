'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),D=require('../ai-rival-player-directory.js');
test('Only players with a finite positive 501 average and played matches appear',()=>{
 const base={user_id:'a',username:'Alice',matches:1,x01_avg:'52.21'};
 const rows=[base,{...base,user_id:'b',matches:0},{...base,user_id:'c',x01_avg:null},{...base,user_id:'d',x01_avg:0},{...base,user_id:'e',x01_avg:'NaN'},{...base,user_id:'f',x01_avg:181},{...base,user_id:'049fdb78-ee46-41cb-a25f-a48d90a028e5'}];
 a.deepEqual(D.eligible(rows),[{id:'a',username:'Alice',average:52.21}]);
});
test('Fetch fresh public averages, use display names, no raw history, show two decimals',async()=>{
 let calls=0,rows=[{user_id:'a',username:'Alice',matches:1,x01_avg:52.2},{user_id:'b',username:'Bob',matches:0,x01_avg:0}];
 const db={rpc:async(name,args)=>{calls++;a.equal(name,'get_player_directory_stats');a.deepEqual(args,{p_search:'',p_limit:500});return{data:rows}}};
 const resolve=async(_db,p)=>Object.fromEntries(p.map(x=>[x.id,'Full '+x.username]));
 const first=await D.load(db,resolve);a.equal(first.length,1);a.equal(D.label(first[0],'a'),'Full Alice (deg selv) (52.20)');a.equal(D.label(first[0],'a',true),'Full Alice (yourself) (52.20)');
 rows[1]={...rows[1],matches:1,x01_avg:45};const next=await D.load(db,resolve);a.equal(next.length,2);a.equal(D.label(next[1],'a'),'Full Bob (45.00)');a.equal(calls,2);
 await a.rejects(D.load({rpc:async()=>({error:{message:'Unavailable'}})},resolve));
});
test('Both X01 pickers use the shared source, and load it before their own scripts',()=>{
 for(const [html,script] of [['ai-rival.html','ai-rival.js'],['ai-rival-501.html','ai-rival-501-bridge.js']]){
  const h=fs.readFileSync(html,'utf8'),j=fs.readFileSync(script,'utf8');new vm.Script(j);
  a.ok(h.indexOf('ai-rival-player-directory.js?v=20261215-avg1')>=0);
  a.ok(h.indexOf('ai-rival-player-directory.js?v=20261215-avg1')<h.indexOf(script+'?v=20261215-avg1'));
  a.match(j,/directory\.load\(db,window\.DartArenaProfileLink.resolve\)/);a.match(j,/directory\.label\(/);a.match(j,/\.eq\('matches.game',501\)/);
 }
});
