const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
test('all migrated constructors use authenticated match context and never the legacy worker',()=>{
 for(const p of ['one-to-one-media.js','jdc-match-media.js','sixty-one-match.js','half-it.js','half-it-standard.js']){
  const s=read(p);a.doesNotMatch(s,/new (?:window\.)?DartArenaSFU\(/,p);
  const constructors=[...s.matchAll(/new window\.DartArenaSecureSFU\([^;]+\)/g)];
  a.ok(constructors.length,p);
  for(const [code] of constructors){
   a.equal(code,"new window.DartArenaSecureSFU(window.DARTARENA_SFU.secureWorkerUrl,{kind:'match',id:matchId},db)");
   const expectedDb={auth:{}},calls=[];
   const client=vm.runInNewContext(code,{window:{DARTARENA_SFU:{secureWorkerUrl:'https://secure.invalid'},DartArenaSecureSFU:class{constructor(...args){calls.push(args)}}},matchId:'test-match',db:expectedDb});
   a.equal(calls[0][0],'https://secure.invalid');a.equal(calls[0][1].kind,'match');a.equal(calls[0][1].id,'test-match');a.equal(calls[0][2],expectedDb);
  }
 }
});
test('secure dependency precedes media engines on every migrated page',()=>{
 for(const p of ['61-match.html','jdc-match.html']){
  const s=read(p),i=s.search(/sfu-client-secure\.js\?v=[\w-]+/);
  a.ok(i>=0,p);a.ok(s.indexOf('one-to-one-media.js?v=20261212-source3')>i,p);a.doesNotMatch(s,/src="sfu-client\.js\?/);
  if(p==='61-match.html')a.ok(s.indexOf('sixty-one-match.js?v=20261212-source3')>i);
 }
 const b=read('half-it-bootstrap.js');
 a.equal((b.match(/sfu-client-secure\.js\?v=[\w-]+/g)||[]).length,2);
 a.doesNotMatch(b,/sfu-client\.js\?/);a.match(read('half-it.html'),/half-it-bootstrap\.js\?v=[\w-]+/);
 a.doesNotMatch(read('sfu-test.html'),/new DartArenaSFU|getUserMedia|sfu-client\.js/);
});
test('authenticated fallback request transmits user token and exact room, never retries on denial',async()=>{
 const calls=[];const root={};vm.runInNewContext(read('sfu-client-secure.js'),{window:root,fetch:async(url,opts)=>{calls.push({url,opts});return {ok:false,status:403,json:async()=>({error:'denied'})}}});
 const c=new root.DartArenaSecureSFU('https://secure.invalid',{kind:'match',id:'fixture-id'},{auth:{getSession:async()=>({data:{session:{access_token:'fixture-token'}}}),refreshSession:async()=>{throw Error('unexpected refresh')}}});
 await a.rejects(c.request('/api/sfu/session',undefined,'POST','subscribe'),/403/);a.equal(calls.length,1);a.equal(calls[0].opts.headers.Authorization,'Bearer fixture-token');a.equal(calls[0].opts.headers['X-DartArena-Room-Id'],'fixture-id');a.equal(calls[0].opts.headers['X-DartArena-SFU-Intent'],'subscribe');
});


// Exercise the actual same-page bridge with simulated script loads and a
// functioning authenticated match transport. Never use a live SFU in CI.
function handoffFixture(failedScript){
 const marks=[],loads=[],navigations=[],calls=[];
 const id='11111111-1111-1111-1111-111111111111',me='22222222-2222-2222-2222-222222222222',opponent='33333333-3333-3333-3333-333333333333';
 const client={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{id,status:'playing',player1_id:me,player2_id:opponent,game_variant:'x01'}})})})})};
 const root={DartArenaChallengeRoomState:{client:()=>client,user:()=>me,stream:()=>({}),takeMediaOwnership:()=>null,releaseForHandoff:()=>calls.push('release')},
   DartArenaRoomMediaRouter:{beginHandoff:()=>calls.push('freeze-router')},DartArenaRoomMedia:{beginHandoff:()=>calls.push('freeze-transport')},
   DartArenaMatchSceneHost:{prepare:async()=>{},enter:async()=>{}},DartArenaCaptureHandoff:{transfer:()=>true,discard:()=>calls.push('discard')},
   DartArenaBootLiveMatch:async()=>{},DartArenaMatchMedia:{readyForHandoff:()=>true},DartArenaHandoffBarrier:{wait:async()=>calls.push('barrier')},
   DartArenaMediaTrace:{mark:(name,detail)=>marks.push({name,detail})}};
 const classList={add(){},remove(){}};
 const document={scripts:[],createElement:()=>({}),documentElement:{classList},body:{classList,appendChild(el){
   loads.push(el.src);queueMicrotask(()=>el.src.startsWith(failedScript)?el.onerror():el.onload());
 }}};
 const location={hostname:'sotkajervi.github.io',href:'https://sotkajervi.github.io/DartArena/room.html?id=fixture',replace:url=>navigations.push(url)};
 vm.runInNewContext(read('challenge-same-page-handoff-dev.js'),{window:root,document,location,URL,console:{warn(){},error(){}},setTimeout});
 return {root,id,marks,loads,navigations,calls};
}
test('spectator module network failure cannot navigate or interrupt a successful media handoff',async()=>{
 const h=handoffFixture('spectator-presence.js');
 a.equal(await h.root.DartArenaChallengeSamePageHandoff.enter({liveMatchId:h.id}),true);
 await new Promise(resolve=>setImmediate(resolve));
 a.deepEqual(h.calls,['freeze-router','freeze-transport','barrier','release']);
 a.equal(h.navigations.length,0);
 a.ok(h.marks.some(m=>m.name==='HANDOFF_SUCCESS'));
 a.ok(h.marks.some(m=>m.name==='HANDOFF_OPTIONAL_MODULE_FAILED'&&m.detail.src.startsWith('spectator-presence.js')));
 a.ok(h.loads.some(src=>src.startsWith('match-spectator-broadcast.js')));
 a.ok(!h.marks.some(m=>m.name==='HANDOFF_FAILED'));
});
test('critical match load failure recovers the same match using SFU instead of peer-first',async()=>{
 const h=handoffFixture('match-controls.js');
 a.equal(await h.root.DartArenaChallengeSamePageHandoff.enter({liveMatchId:h.id}),true);
 a.equal(h.navigations.length,1);
 const target=new URL(h.navigations[0]);
 a.equal(target.pathname,'/DartArena/match.html');
 a.equal(target.searchParams.get('id'),h.id);
 a.equal(target.searchParams.get('mediaRecovery'),'sfu');
 a.ok(h.calls.includes('discard'));a.ok(!h.calls.includes('release'));
});
test('waiting-room router freezes even if the initial media preference resolves late',async()=>{
 let resolveMode;const scripts=[],timers=[],marks=[];
 const root={DartArenaMediaMode:{getMode:()=>new Promise(resolve=>{resolveMode=resolve})},DartArenaMediaTrace:{mark:m=>marks.push(m)}};
 const task=vm.runInNewContext(read('room-media-router.js'),{window:root,document:{head:{appendChild:s=>scripts.push(s)}},setInterval:fn=>{timers.push(fn);return 1},clearInterval(){},console});
 root.DartArenaRoomMediaRouter.beginHandoff();resolveMode('sfu');await task;
 a.equal(root.DartArenaRoomMediaRouter.isHandoffStarted(),true);
 a.equal(scripts.length,0);a.equal(timers.length,0);
 a.deepEqual(marks,['CHALLENGE_ROOM_ROUTER_FROZEN']);
});
test('waiting-room router cannot overwrite match mode or start fallback after handoff',async()=>{
 const scripts=[],timers=[],cleared=[],root={DartArenaMediaMode:{getMode:async()=> 'legacy'},addEventListener(){}};
 let now=1000;
 await vm.runInNewContext(read('room-media-router.js'),{window:root,document:{getElementById:()=>null,createElement:()=>({}),head:{appendChild:s=>scripts.push(s)}},localReady:true,remoteReady:true,pc:null,setInterval:fn=>{timers.push(fn);return 7},clearInterval:id=>cleared.push(id),Date:{now:()=>now},console});
 timers[0]();root.DartArenaRoomMediaRouter.beginHandoff();root.DARTARENA_ACTIVE_MEDIA_MODE='sfu';
 now+=30000;timers[0]();a.equal(scripts.length,0);a.equal(root.DARTARENA_ACTIVE_MEDIA_MODE,'sfu');a.ok(cleared.includes(7));
});
test('recovery navigation chooses SFU immediately without starting the peer timeout',async()=>{
 const scripts=[],root={DartArenaMediaMode:{getMode:async()=> 'legacy'}};
 await vm.runInNewContext(read('match-media-router.js'),{window:root,location:{search:'?id=fixture&mediaRecovery=sfu'},URLSearchParams,document:{getElementById:()=>null,createElement:()=>({}),head:{appendChild:s=>scripts.push(s)}},clearInterval(){},setInterval(){throw Error('peer timer must not start')},console});
 a.equal(root.DARTARENA_ACTIVE_MEDIA_MODE,'sfu');a.equal(scripts.length,1);
 a.match(scripts[0].src,/^match-sfu-media\.js\?/);
});


// Tournament handoff keeps its own authenticated tournament context and
// releases old media only after both players are connected to the live match.
function tournamentHandoffFixture(failedScript){
 const marks=[],loads=[],navigations=[],calls=[];
 const id='11111111-1111-1111-1111-111111111111',me='22222222-2222-2222-2222-222222222222',opponent='33333333-3333-3333-3333-333333333333',tournamentId='44444444-4444-4444-4444-444444444444';
 const client={from:()=>({select:()=>({eq:()=>({single:async()=>({data:{id,status:'playing',player1_id:me,player2_id:opponent}})})})})};
 const root={DartArenaTournamentRoomState:{client:()=>client,userId:()=>me},
   DartArenaMatchSceneHost:{prepare:async()=>{},enter:async()=>{}},DartArenaCaptureHandoff:{discard:()=>calls.push('discard')},
   DartArenaTournamentMediaOwnership:{take:()=>({})},
   DartArenaBootLiveMatch:async liveId=>{a.equal(liveId,id);calls.push('boot')},
   DartArenaMatchMedia:{readyForHandoff:()=>true},
   DartArenaHandoffBarrier:{wait:async args=>{a.equal(args.matchId,id);a.equal(args.me,me);a.equal(args.opponent,opponent);calls.push('barrier')}},
   DartArenaMediaTrace:{mark:(name,detail)=>marks.push({name,detail})}};
 const classList={add(){},remove(){}};
 const document={scripts:[],createElement:()=>({}),body:{classList,appendChild(el){
   loads.push(el.src);calls.push(el.src.split('?')[0]);queueMicrotask(()=>el.src.startsWith(failedScript)?el.onerror():el.onload());
 }}};
 const location={hostname:'sotkajervi.github.io',search:'?id='+tournamentId+'&samePageDev=1',href:'https://sotkajervi.github.io/DartArena/tournament-match-room.html?id='+tournamentId+'&samePageDev=1',replace:url=>navigations.push(url)};
 vm.runInNewContext(read('tournament-same-page-handoff-dev.js'),{window:root,document,location,URL,URLSearchParams,console:{warn(){},error(){}},setTimeout});
 const enter=()=>root.DartArenaTournamentHandoff.enter({liveMatchId:id,tournamentMatchId:tournamentId,transferCapture:()=>{calls.push('transfer');return true},releaseWaitingRoom:()=>calls.push('release')});
 return {enter,id,tournamentId,marks,loads,navigations,calls};
}
for(const optional of ['spectator-presence.js','match-spectator-broadcast.js']){
 test('tournament optional failure '+optional+' cannot interrupt both-player handoff',async()=>{
   const h=tournamentHandoffFixture(optional);
   a.equal(await h.enter(),true);
   await new Promise(resolve=>setImmediate(resolve));
   a.equal(h.navigations.length,0);
   a.ok(h.calls.indexOf('barrier')>=0);
   a.ok(h.calls.indexOf('release')>h.calls.indexOf('barrier'));
   for(const name of ['spectator-presence.js','match-spectator-broadcast.js']){
     a.ok(h.calls.indexOf(name)>h.calls.indexOf('release'));
   }
   a.ok(h.marks.some(m=>m.name==='HANDOFF_SUCCESS'));
   a.ok(h.marks.some(m=>m.name==='HANDOFF_OPTIONAL_MODULE_FAILED'&&m.detail.src.startsWith(optional)));
   a.ok(!h.marks.some(m=>m.name==='HANDOFF_FAILED'));
 });
}
test('tournament critical script failure recovers same live and tournament match via SFU',async()=>{
 const h=tournamentHandoffFixture('match-controls.js');
 a.equal(await h.enter(),true);
 a.equal(h.navigations.length,1);
 const target=new URL(h.navigations[0]);
 a.equal(target.pathname,'/DartArena/match.html');
 a.equal(target.searchParams.get('id'),h.id);
 a.equal(target.searchParams.get('tournamentMatch'),h.tournamentId);
 a.equal(target.searchParams.get('mediaRecovery'),'sfu');
 a.ok(h.calls.includes('discard'));a.ok(!h.calls.includes('release'));
 a.ok(!h.loads.some(src=>src.startsWith('spectator-presence.js')));
});

// Regression: a missing result module must not restart either X01 room.
for(const kind of ['challenge','tournament']){
 for(const failed of ['none','online-heatmap-result.js','heatmap-storage.js','online-heatmap-chart.js','autozoom/heatmap-math.js']){
  test('heatmap handoff '+kind+' '+failed+' preserves match media',async()=>{
   const h=kind==='challenge'?handoffFixture(failed):tournamentHandoffFixture(failed);
   a.equal(await (kind==='challenge'?h.root.DartArenaChallengeSamePageHandoff.enter({liveMatchId:h.id}):h.enter()),true);
   await new Promise(resolve=>setImmediate(resolve));
   a.equal(h.navigations.length,0);a.ok(h.calls.includes('release'));a.ok(!h.calls.includes('discard'));
   a.ok(h.marks.some(m=>m.name==='HANDOFF_SUCCESS'));
   a.ok(!h.marks.some(m=>m.name==='HANDOFF_FAILED'));
   a.ok(h.loads.some(s=>s.startsWith('match-spectator-broadcast.js')));
   const sequence=['autozoom/heatmap-math.js?v=20261023-final2','online-heatmap-chart.js?v=20261125-weighted1','heatmap-storage.js?v=20261125-persistent2','online-heatmap-result.js?v=20261125-persistent2'];
   const attempted=failed==='none'?sequence:sequence.slice(0,sequence.findIndex(s=>s.startsWith(failed))+1);
   a.deepEqual(h.loads.filter(s=>sequence.some(x=>x.split('?')[0]===s.split('?')[0])),attempted);
   if(failed!=='none')a.ok(h.marks.some(m=>m.name==='HANDOFF_OPTIONAL_MODULE_FAILED'&&m.detail.src.startsWith(failed)));
   if(kind==='tournament')a.ok(h.calls.indexOf('release')<h.calls.indexOf('autozoom/heatmap-math.js'));
  });
 }
}
