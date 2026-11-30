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
test('Shanghai shows stage and cumulative totals in video order with correct active turn',()=>{const $=render(state);a.equal($('spectateGame').textContent,'Pentathlon');a.match($('spectateFormat').textContent,/5\/7 · Shanghai/);a.equal($('spectateResult1').textContent,'4');a.equal($('spectateSub2').textContent,'13 P TOTALT');a.equal($('spectateDarts2').textContent,'6');a.ok($('spectateVideoCard2').classes.has('active-turn'));a.ok(!$('spectateVideoCard1').classes.has('active-turn'));});
test('X01 stage uses remaining, Half-It stage uses half score, review does not double count',()=>{const x=render({...state,stageIndex:0,current:{...state.current,kind:'x01',remaining:[320,401]}});a.equal(x('spectateResult1').textContent,'320');const h=render({...state,stageIndex:6,status:'review',total:[14,13],current:{...state.current,kind:'half',halfScores:[53,46]}});a.equal(h('spectateResult1').textContent,'53');a.equal(h('spectateSub1').textContent,'14 P TOTALT');a.ok(!h('spectateVideoCard2').classes.has('active-turn'));});
test('No stored state or finished match does not show fabricated 501 score',()=>{const n=render(null);a.equal(n('spectateResult1').textContent,'–');const f=render({...state,status:'finished',stageIndex:7,total:[17,22]},'finished');a.equal(f('spectateResult2').textContent,'22');a.match(f('spectateFormat').textContent,/Fullført/);});
