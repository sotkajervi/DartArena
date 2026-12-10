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
