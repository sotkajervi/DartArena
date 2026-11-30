const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('spectate-runtime.js','utf8');
function run(cricket){
 const elements=new Map(),$=id=>{if(!elements.has(id)){const classes=new Set();elements.set(id,{classes,textContent:'',innerHTML:'',setAttribute(){},classList:{add(k){classes.add(k)},remove(k){classes.delete(k)},toggle(k,v){v?classes.add(k):classes.delete(k)}}})}return elements.get(id)};
 const match={game_variant:'cricket',status:'playing',player1_id:'a',player2_id:'b',turn_player_id:'b',player1_score:45,player2_score:20,player1_legs:1,player2_legs:0,cricket};
 const ctx={$,match,names:{a:'A',b:'B'},window:{DartArenaCricketMarkHistory:{render:k=>k},DartArenaSpectatorScorecard:{sync(){throw Error('wrong layout')}}}};
 vm.runInNewContext(source.slice(source.indexOf('    const isX01='),source.indexOf('    function stopVideo()'))+';render()',ctx);return $;
}
test('Cricket renders live marks, history, points, legs and MPR',()=>{const $=run({players:[{marks:{20:3,19:1},closureBefore:{20:1},rounds:3,mpr:2.333},{marks:{20:3,19:2},closureBefore:{20:0},rounds:2,mpr:3}]});a.equal($('spectateResult1').textContent,'45');a.equal($('spectateSub1').textContent,'1 LEGS');a.equal($('spectateCardAvg1').textContent,'2.33');a.equal($('spectateMetricLabel1').textContent,'MPR');a.equal($('spectateCricketMark120').innerHTML,'slash-circle');a.equal($('spectateCricketMark220').innerHTML,'circle');a.equal($('spectateCricketMark119').innerHTML,'slash');a.equal($('spectateCricketMark219').innerHTML,'cross');a.ok($('spectateCricketTarget20').classes.has('both-closed'));a.ok($('spectateVideoCard2').classes.has('active-turn'));});
test('unknown state is not shown as confirmed zero marks',()=>{const $=run(null);a.equal($('spectateCricketMark120').innerHTML,'–');a.equal($('spectateCardAvg1').textContent,'–');});
