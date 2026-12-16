'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('online-heatmap-result.js','utf8');
function harness(){
 const me='self',other='opponent',id='test-match';
 const row={id,status:'playing',turn_player_id:me};
 const local={srcObject:{getVideoTracks:()=>[track('local')]}};
 let engineRow=row,media=null;
 const window={DartArenaAutoZoom:{},DartArenaHeatmapMath:{},DartArenaHeatmapChart:{},DartArenaZoomCam:{},DartArenaHeatmapStorage:{},supabase:{createClient:()=>({})},addEventListener(){},DartArenaMatchEngineState:{matchId:()=>id,match:()=>engineRow,cameraDiagnosticSource:()=>media}};
 const document={createElement:()=>({getContext:()=>({})}),getElementById:k=>k==='localVideo'?local:{disabled:true},addEventListener(){}};
 const boot="start().catch(e=>console.warn('Online heatmap beta unavailable',e?.message||e));";
 a.ok(src.includes(boot));
 vm.runInNewContext(src.replace(boot,"userId='self';m={id:'test-match',status:'playing',turn_player_id:'self'};window.hooks={ownTurn,source,setRow:r=>{m=r}};"),{window,document,location:{search:'?id='+id},URLSearchParams,sessionStorage:{getItem:()=>null},console});
 return {hooks:window.hooks,setEngine:r=>{engineRow=r},setMedia:r=>{media=r},window,local,row,me,other};
}
function track(id,props={}){return{id,readyState:'live',enabled:true,muted:false,...props}}
test('SEER locked score input does not prevent own-turn sampling',()=>{
 const h=harness();a.equal(h.hooks.ownTurn(),true);
 h.setEngine({...h.row,turn_player_id:h.other});a.equal(h.hooks.ownTurn(),false);
 h.setEngine({...h.row,status:'finished'});a.equal(h.hooks.ownTurn(),false);
});
test('fallback uses updated row not manual input; terminal state never samples',()=>{
 const h=harness();h.setEngine(null);a.equal(h.hooks.ownTurn(),true);
 h.hooks.setRow({...h.row,turn_player_id:h.other});a.equal(h.hooks.ownTurn(),false);
 h.setEngine(h.row);h.hooks.setRow({...h.row,status:'finished'});a.equal(h.hooks.ownTurn(),false);
});
test('raw physical input is used for zoom and picture; ordinary camera works',()=>{
 const h=harness();a.equal(h.hooks.source().key,'local:local');
 for(const mode of ['zoom','picture']){
  const raw=track(mode);h.setMedia({[mode]:{sourceTrack:raw}});
  a.equal(h.hooks.source().track,raw);a.equal(h.hooks.source().clone,true);
 }
 h.setMedia(null);h.window.DartArenaX01ZoomSession={sourceTrack:track('legacy')};
 a.equal(h.hooks.source().key,'raw:legacy');
});
test('no heatmap from digital graphics or dead, muted, disabled physical input',()=>{
 const h=harness();h.setMedia({digital:true});a.equal(h.hooks.source(),null);
 for(const props of [{readyState:'ended'},{enabled:false},{muted:true}]){
  h.setMedia({zoom:{sourceTrack:track('raw',props)}});a.equal(h.hooks.source(),null);
 }
});
test('all three loading paths use the same version; no new camera or scoring access',()=>{
 const files=['match.html','challenge-same-page-handoff-dev.js','tournament-same-page-handoff-dev.js'];
 for(const path of files)a.match(fs.readFileSync(path,'utf8'),/online-heatmap-result\.js\?v=20261216-turnsource1/);
 a.doesNotMatch(src,/getUserMedia|\.rpc\(|\.insert\(|\.update\(/);
});
