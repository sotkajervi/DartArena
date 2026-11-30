'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('spectate-runtime.js','utf8');
function render(state,status='playing'){
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',classes:new Set(),classList:{add(k){elements.get(id).classes.add(k)},remove(k){elements.get(id).classes.delete(k)},toggle(k,v){if(v)this.add(k);else this.remove(k)}}});return elements.get(id)};
 const match={game_variant:'pentathlon',game:501,status,player1_id:'a',player2_id:'b',turn_player_id:'a',pentathlon:state};
 const ctx={$,match,names:{a:'A',b:'B'},window:{DartArenaSpectatorScorecard:{sync(){throw Error('X01 metrics used')}},DartArenaSpectatorFX:{snapshot(){throw Error('X01 FX used')}}}};
 vm.runInNewContext(src.slice(src.indexOf('    const isX01='),src.indexOf('    function stopVideo()'))+';render()',ctx);return $;
}
const state={stageIndex:4,status:'playing',total:[10,8],current:{kind:'shanghai',turn:1,pent:[4,5],used:[3,6]}};
test('Shanghai shows stage and cumulative totals in video order with correct active turn',()=>{const $=render(state);a.equal($('spectateGame').textContent,'Pentathlon');a.match($('spectateFormat').textContent,/5\/7 · Shanghai/);a.equal($('spectateResult1').textContent,'4');a.equal($('spectateSub2').textContent,'5 P ØVELSE · 13 P TOTALT');a.equal($('spectateDarts2').textContent,'6');a.ok($('spectateVideoCard2').classes.has('active-turn'));a.ok(!$('spectateVideoCard1').classes.has('active-turn'));});
test('X01 stage uses remaining, Half-It stage uses half score, review does not double count',()=>{const x=render({...state,stageIndex:0,current:{...state.current,kind:'x01',remaining:[320,401]}});a.equal(x('spectateResult1').textContent,'320');const h=render({...state,stageIndex:6,status:'review',total:[14,13],current:{...state.current,kind:'half',halfScores:[53,46]}});a.equal(h('spectateResult1').textContent,'53');a.equal(h('spectateSub1').textContent,'4 P ØVELSE · 14 P TOTALT');a.ok(!h('spectateVideoCard2').classes.has('active-turn'));});
test('No stored state or finished match does not show fabricated 501 score',()=>{const n=render(null);a.equal(n('spectateResult1').textContent,'–');const f=render({...state,status:'finished',stageIndex:7,total:[17,22]},'finished');a.equal(f('spectateResult2').textContent,'22');a.match(f('spectateFormat').textContent,/Fullført/);});

test('all four X01 stages reuse 501 cards, stats and average with fresh stage scores',()=>{
 for(const [stageIndex,start] of [[0,501],[1,501],[2,1001],[3,2001]]){
  const $=render({...state,stageIndex,current:{kind:'x01',turn:1,remaining:[start-180,start-140],used:[3,3],pent:[3,2],x01Stats:[{c100:0,c140:0,c180:1,checkout:0},{c100:0,c140:1,c180:0,checkout:0}]}});
  a.equal($('spectateResult1').textContent,String(start-180));a.equal($('spectateMetricLabel1').textContent,'AVG');a.equal($('spectateCardAvg1').textContent,'180.00');a.equal($('spectateCardAvg2').textContent,'140.00');a.equal($('spectate180P1').textContent,'1');a.equal($('spectate140P2').textContent,'1');a.ok(!$('spectateStats1').classes.has('hidden'));a.match($('spectateSub1').textContent,/3 P ØVELSE · 13 P TOTALT/);
 }
});
test('unavailable stage stats stay unknown instead of showing fabricated zeros',()=>{
 const $=render({...state,stageIndex:2,current:{kind:'x01',remaining:[900,1001],used:[3,0],pent:[1,0]}});
 a.equal($('spectate180P1').textContent,'–');a.equal($('spectateCardAvg2').textContent,'0.00');
});

test('Shanghai displays per-player next number, S/D/T, bonus and completed target',()=>{
 const $=render({...state,current:{...state.current,used:[3,27],pent:[12,11],specialStats:[{hits:3,singles:1,doubles:1,triples:1,shanghai:1},{hits:7,singles:3,doubles:2,triples:2,shanghai:0}]}});
 a.equal($('spectate100P1').textContent,'2');a.equal($('spectate100P2').textContent,'FERDIG');a.equal($('spectateLabel100P1').textContent,'MÅL');a.equal($('spectateLabelFastLeg1').textContent,'SHANGHAI');a.equal($('spectateFastLeg1').textContent,'1');a.equal($('spectateCardAvg1').textContent,'12.00');a.ok(!$('spectateStats1').classes.has('hidden'));
});
test('Clock shows current double, hits, misses, remaining darts and finish bonus',()=>{
 const $=render({...state,stageIndex:5,current:{kind:'clock',turn:0,used:[9,33],pent:[10,49],clockTarget:[6,21],done:[false,true],specialStats:[{hits:5},{hits:20}]}});
 a.equal($('spectate100P1').textContent,'D6');a.equal($('spectate140P1').textContent,'5');a.equal($('spectate180P1').textContent,'4');a.equal($('spectateCheckout1').textContent,'33');a.equal($('spectate100P2').textContent,'FERDIG');a.equal($('spectateCheckout2').textContent,'0');a.equal($('spectateFastLeg2').textContent,'9');
});
test('Half-It uses correct per-player target, actual score, halvings and last completed round',()=>{
 const $=render({...state,stageIndex:6,current:{kind:'half',turn:0,used:[6,19],pent:[3,9],halfScores:[40,71],specialStats:[{hits:2,halvings:1,lastRound:0},{hits:5,halvings:0,lastRound:17}]}});
 a.equal($('spectate100P1').textContent,'D7');a.equal($('spectate100P2').textContent,'BULL 50');a.equal($('spectateResult1').textContent,'40');a.equal($('spectate180P1').textContent,'4');a.equal($('spectateCheckout1').textContent,'1');a.equal($('spectateFastLeg1').textContent,'0');
});
test('unknown special stats are not invented',()=>{const $=render({...state,stageIndex:5,current:{kind:'clock',used:[3,3],pent:[0,0]}});a.equal($('spectate100P1').textContent,'–');a.equal($('spectate140P1').textContent,'–');a.equal($('spectate180P1').textContent,'–');});

test('Half-It weighted hits count triple as three and misses count physical darts',()=>{
 for(const [used,pent,hits,score,bom] of [[3,5,3,100,0],[3,3,1,60,2],[3,2,1,40,2],[3,0,0,0,3],[6,7,4,132,2]]){
  const $=render({...state,stageIndex:6,current:{kind:'half',turn:1,used:[used,0],pent:[pent,0],halfScores:[score,0],specialStats:[{hits,halvings:0,lastRound:score},{hits:0,halvings:0}]}});
  a.equal($('spectate140P1').textContent,String(pent));a.equal($('spectate180P1').textContent,String(bom));a.equal($('spectateDarts1').textContent,String(used));a.equal($('spectateResult1').textContent,String(score));
 }
});
