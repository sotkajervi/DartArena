const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('admin-error-log.js','utf8');
function harness({admin=true}={}){
 const inserted=[],buttons=[];
 const db={auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}}),onAuthStateChange(){}},rpc:async()=>({data:admin}),from(table){a.equal(table,'client_error_reviews');return{insert:async rows=>{inserted.push(...rows);return{error:{code:'test-stop'}}}}}};
 const window={supabase:{},DartArenaSupabaseClient:db,DartArenaAdminCounts:require('../admin-notification-counts.js')};
 const code=source.replace('  boot().catch(()=>{});','  window.testReview={renderRows,groupRows,setReview:v=>{reviewFilter=v}};');
 a.notEqual(code,source);vm.runInNewContext(code,{window,Date});
 const list={html:'',set innerHTML(v){this.html=v;buttons.splice(0);for(const m of v.matchAll(/data-review-group="(\d+)"/g))buttons.push({dataset:{reviewGroup:m[1]}})},querySelectorAll:()=>buttons};
 return {api:window.testReview,list,buttons,inserted};
}
const row=(id,reviewed=false,message='X01 score: refresh_failed')=>({id,reviewed,message,user_id:'one',page:'match.html',created_at:'2026-12-10T10:00:00Z'});
test('reviewed events are hidden by default; recurrence remains open',()=>{
 const h=harness(),rows=[row(1,true),row(2),row(3)];
 h.api.renderRows(h.list,rows,'all');a.match(h.list.html,/2 ubehandlede · 1 behandlet/);a.match(h.list.html,/×2/);a.equal(h.buttons.length,1);
 h.api.setReview('reviewed');h.api.renderRows(h.list,rows,'all');a.match(h.list.html,/×1/);a.equal(h.buttons.length,0);
});
test('mark only selected unreviewed log IDs and recheck admin permission',async()=>{
 const rows=[row(1,true),row(2),row(3),row(4,false,'X01 score: invalid_score')];
 const h=harness();h.api.renderRows(h.list,rows,'system');await h.buttons[0].onclick();a.equal(JSON.stringify(h.inserted),JSON.stringify([{log_id:2},{log_id:3}]));
 const denied=harness({admin:false});denied.api.renderRows(denied.list,rows,'system');await denied.buttons[0].onclick();a.equal(denied.inserted.length,0);
});
test('diagnostic text remains escaped',()=>{
 const h=harness();h.api.renderRows(h.list,[row(1,false,'<img src=x onerror=alert(1)>')],'all');a.ok(h.list.html.includes('&lt;img'));a.ok(!h.list.html.includes('<img src=x'));
});

test('Admin Center loads the shared error grouping module before the review controller',()=>{
 const html=fs.readFileSync('admin-center.html','utf8');
 const shared=html.indexOf('src="admin-notification-counts.js?'),review=html.indexOf('src="admin-error-log.js?');
 a.ok(shared>=0&&review>shared,'shared module must load before error review');
});
