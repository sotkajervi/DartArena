const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('client-error-log.js','utf8');
const user='owner-a',key='dartarena-client-error-queue-v1';
async function harness({storage=new Map(),results=[],initial=user}={}){
 let now=1796910000000,session=initial,auth,seq=0,online=true;const calls=[],timers=new Map(),events={},warnings=[];
 const db={auth:{getSession:async()=>({data:{session:session?{user:{id:session}}:null}}),onAuthStateChange:fn=>{auth=fn}},
 from(table){assert.equal(table,'client_error_logs');return {insert(row){calls.push(row);return {abortSignal:async()=>results.shift()||{status:201,error:null}}}}}};
 const window={supabase:{},DartArenaSupabaseClient:db,addEventListener:(n,f)=>events[n]=f};
 const context={window,URL,URLSearchParams,AbortController,location:{pathname:'/DartArena/match.html',search:'?id=12345678-1234-1234-1234-123456789abc'},navigator:{get onLine(){return online},userAgent:'test'},
 sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
 Date:class extends Date{static now(){return now}},console:{warn:(...args)=>warnings.push(args)},setTimeout:(f,ms)=>{timers.set(++seq,{f,at:now+ms});return seq},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(source,context);await Promise.resolve();await Promise.resolve();
 return {api:window.DartArenaClientErrorLog,calls,storage,warnings,events,login(id){session=id;auth(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null)},offline(){online=false},online(){online=true;events.online()},
 async advance(ms=0){now+=ms;for(let n=0;n<100;n++){const next=[...timers].filter(([,t])=>t.at<=now).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;timers.delete(next[0]);next[1].f();for(let i=0;i<8;i++)await Promise.resolve()}}};
}
test('sanitize signed URLs, fragments, bearer, credential assignments before queue or insert',async()=>{
 const h=await harness();h.api.enqueue({source:'https://example.test/avatar.jpg?token=sensitive-value#abc',message:'Fetch https://example.test/api?secret=sensitive-value Bearer hidden-auth password=private-value'});
 const saved=h.storage.get(key);assert.ok(saved.includes('avatar.jpg'));for(const v of ['sensitive-value','hidden-auth','private-value'])assert.ok(!saved.includes(v));
 await h.advance();assert.equal(h.calls.length,1);assert.equal(h.calls[0].source,'https://example.test/avatar.jpg');assert.ok(!JSON.stringify(h.calls).includes('sensitive-value'));assert.equal(h.storage.has(key),false);
});
test('returned network error retries with backoff and deduplicates repeated events',async()=>{
 const h=await harness({results:[{status:0,error:{message:'network'}},{status:201,error:null}]});h.api.enqueue({message:'timeout'});h.api.enqueue({message:'timeout'});await h.advance();assert.equal(h.calls.length,1);assert.equal(h.warnings.length,1);await h.advance(29999);assert.equal(h.calls.length,1);await h.advance(1);assert.equal(h.calls.length,2);assert.equal(h.storage.has(key),false);
});
test('offline queue is bounded, survives same-tab reload and never crosses users',async()=>{
 const h=await harness();h.offline();for(let i=0;i<35;i++)h.api.enqueue({message:'error '+i});await h.advance();assert.equal(h.calls.length,0);assert.equal(JSON.parse(h.storage.get(key)).queue.length,30);
 const h2=await harness({storage:h.storage});h2.login('owner-b');await h2.advance();assert.equal(h2.calls.length,0);assert.equal(h2.storage.has(key),false);assert.equal(h2.api.enqueue({message:'old owner'},user),false);
 h2.api.enqueue({message:'new owner'},'owner-b');await h2.advance();assert.equal(h2.calls[0].user_id,'owner-b');
});
test('permanent HTTP refusal is not retried and sign-out clears pending logs',async()=>{
 const h=await harness({results:[{status:403,error:{message:'denied'}}]});h.api.enqueue({message:'denied'});await h.advance();await h.advance(300000);assert.equal(h.calls.length,1);h.offline();h.api.enqueue({message:'later'});h.login(null);h.online();await h.advance();assert.equal(h.calls.length,1);assert.equal(h.storage.has(key),false);
});
test('same-account reload delivers pending event only after authentication',async()=>{
 const h=await harness();h.offline();h.api.enqueue({message:'pending'});const h2=await harness({storage:h.storage});await h2.advance();assert.equal(h2.calls.length,1);assert.equal(h2.calls[0].message,'pending');assert.equal(h2.storage.has(key),false);
});


test('resource bursts are grouped only within a ten-second window and matching user, page and match',()=>{
 const src=fs.readFileSync('admin-error-log.js','utf8');
 const group=vm.runInNewContext(src.slice(src.indexOf('  function classify('),src.indexOf('  function renderRows('))+';groupRows');
 const row=(id,sec,extra={})=>({id,user_id:'a',page:'tournament-match-room.html',match_id:'m',message:'Ressursfeil: SCRIPT',source:'script-'+id+'.js',created_at:new Date(1796910000000+sec*1000).toISOString(),...extra});
 const rows=Array.from({length:26},(_,i)=>row(i+1,i/10));
 rows.push(row(27,3,{message:'Ressursfeil: LINK'}),row(28,4,{user_id:'b'}),row(29,5,{match_id:'other'}),row(30,6,{message:'Ressursfeil: IMG'}),row(31,11),row(32,7,{message:'Uncaught TypeError',source:'a.js',line_no:872}),row(33,8,{message:'Uncaught TypeError',source:'a.js',line_no:883}));
 const groups=group(rows.reverse());
 assert.equal(groups.length,7);
 const burst=groups.find(g=>g.count===27);
 assert.equal(burst.resourceCount,27);assert.equal(burst.events.length,27);
 assert.equal(burst.events[0].id,1);assert.equal(burst.events[26].id,27);
 assert.equal(groups.filter(g=>g.message==='Uncaught TypeError').length,2);
 assert.equal(groups.find(g=>g.message==='Ressursfeil: IMG').count,1);
 assert.equal(rows.length,33);
});

test('avatar failure renews signed URL once and keeps fallback after a second failure',async()=>{
 const id='50000000-0000-4000-8000-000000000001';
 let current=null,signs=0;
 const node={isConnected:true,dataset:{avatarId:id},style:{},matches:()=>true,querySelectorAll:()=>[],querySelector:()=>current,append(img){current=img}};
 const w={document:{createElement:()=>({dataset:{},style:{},getAttribute(k){return this[k]},remove(){if(current===this)current=null}})}};
 const context={window:w};vm.runInNewContext(fs.readFileSync('profile-avatars.js','utf8'),context);
 const db={from:()=>({select:()=>({in:async()=>({data:[{user_id:id}]})})}),storage:{from:()=>({createSignedUrls:async()=>({data:[{path:id+'/avatar.jpg',signedUrl:'signed-'+(++signs)}]})})}};
 await w.DartArenaIdentity.paint(db,node);assert.equal(current.src,'signed-1');
 await current.onerror();assert.equal(current.src,'signed-2');assert.equal(current.loading,'eager');
 await current.onerror();assert.equal(current,null);assert.equal(signs,2);
 await w.DartArenaIdentity.paint(db,node);assert.equal(current,null);assert.equal(signs,2);
});
