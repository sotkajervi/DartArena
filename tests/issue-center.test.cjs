const test=require('node:test'),assert=require('node:assert/strict');
const {diagnostics,sanitizeEvent,contextFor}=require('../issue-center.js');
test('allowlist drops raw console text, credentials, track IDs and arbitrary data',()=>{
 const secret='Bearer PRIVATE_TOKEN https://example.com?key=PRIVATE_TOKEN';
 const raw=JSON.stringify({events:[{type:'STATE',data:{page:'match.html',mode:'sfu',local:{stream:[{kind:'video',id:secret,state:'live',enabled:true}],size:[1280,720]},placeholder:secret}},{type:'CONSOLE_ERROR',data:{message:'SFU '+secret}},{type:'MARK',data:{label:secret,detail:secret}},{type:'SCRIPT_ERROR',data:{message:secret,line:12}},{type:secret}]});
 const out=diagnostics(raw,'Mozilla Windows Chrome/130.0.0.0',null);
 assert.equal(out.events.length,4);assert.equal(out.events[0].data.local.stream[0].kind,'video');assert.equal(out.events[1].data.area,'SFU');assert.equal(out.events[2].data.label,'OTHER_MARK');assert.equal(out.events[3].data.line,12);
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE_TOKEN|https:\/\/example/);assert.equal(out.browser.browser,'Chrome/130');
});
test('bad trace and huge trace are bounded',()=>{
 assert.equal(diagnostics('{','',null).mediaTraceAvailable,false);
 const out=diagnostics(JSON.stringify({events:Array.from({length:1000},()=>({type:'STATE',data:{local:{stream:Array.from({length:30},()=>({kind:'audio',state:'live'}))}}}))}),'',null);
 assert.ok(out.events.length<=120);assert.ok(JSON.stringify(out).length<=40000);
});
test('context excludes arbitrary query parameters and external script versions',()=>{
 const loc=new URL('https://example.com/match.html?id=abc&token=SECRET&mode=online');
 const d={querySelectorAll:()=>[{getAttribute:()=>'/app.js?v=20261125-v1'},{getAttribute:()=> 'https://outside.test/a?v=SECRET'}]};
 const out=contextFor(loc,d);assert.equal(out.page,'match.html');assert.equal(out.context.match_id,null);assert.deepEqual(out.context.versions,['20261125-v1']);assert.doesNotMatch(JSON.stringify(out),/SECRET/);
});

test('technical reporter names use one deduplicated profile lookup and preserve fallback on failure',async()=>{
 const {reporterNames}=require('../issue-center.js');
 const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
 let calls=0;
 const c={from(table){assert.equal(table,'profiles');return {select(cols){assert.equal(cols,'id,username');return {async in(key,ids){calls++;assert.equal(key,'id');assert.deepEqual(ids,[a,b]);return {data:[{id:a,username:'Hans_E'},{id:'unrequested',username:'Ignore'}]}}}}}}};
 const rows=[{user_id:a},{user_id:b},{user_id:a},{user_id:'invalid'}];
 const names=await reporterNames(c,rows);
 assert.equal(calls,1);assert.equal(names.get(a),'Hans_E');assert.equal(names.has(b),false);assert.equal(names.has('unrequested'),false);
 assert.equal((await reporterNames({from(){throw Error('denied')}},rows)).size,0);
 assert.equal((await reporterNames(c,[])).size,0);assert.equal(calls,1);
});

test('admin center retires legacy SEER test link but keeps operational controls and current reporter UI',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
 const html=read('admin-center.html'),js=read('admin-center.js');
 assert.doesNotMatch(html,/daSeerTestLink|owner-seer-test\.html/);
 assert.doesNotMatch(js,/daSeerTestLink|\bseerLink\b/);
 for(const id of ['daSeerPerformanceLink','daSeerHistoryLink','daSeerAccessControl'])assert.ok(html.includes(id)&&js.includes(id),id);
 assert.match(html,/issue-center\.js\?v=20261217-reportertags1/);
});

test('reporter pills use public roles by author ID, owner precedence and neutral fallback',async()=>{
 const {reporterRoles}=require('../issue-center.js');
 const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',c='10000000-0000-4000-8000-000000000003';
 let calls=0;
 const db={async rpc(name){calls++;assert.equal(name,'get_public_user_roles');return {data:[{user_id:a,role:'owner'},{user_id:a,role:'admin'},{user_id:b,role:'admin'},{user_id:c,role:'leader'},{user_id:'other',role:'owner'}]}}};
 const rows=[{user_id:a},{user_id:b},{user_id:c},{user_id:a}];
 assert.deepEqual([...await reporterRoles(db,rows)],[[a,'owner'],[b,'admin']]);
 assert.equal(calls,1);
 assert.equal((await reporterRoles(db,[])).size,0);
 assert.equal(calls,1);
 assert.equal((await reporterRoles({rpc(){throw Error('denied')}},rows)).size,0);
 const fs=require('node:fs'),path=require('node:path');
 const js=fs.readFileSync(path.join(__dirname,'..','issue-center.js'),'utf8');
 assert.ok(js.includes('a.da-issue-reporter-tag:visited'));
 assert.ok(js.includes('--reporter-color:#fff')&&js.includes('--reporter-color:#00eaf4')&&js.includes('--reporter-color:#ff9f43'));
 assert.ok(js.includes("el('a',name,tagClass)"));
});
