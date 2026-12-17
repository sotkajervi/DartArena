const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),link=require('../profile-name-link.js');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
test('shared resolution honours all modes, batches lookup, refreshes changed setting and safely falls back',async()=>{let calls=0;const players=ids.map((id,i)=>({id,username:'Nick'+i}));let rows=ids.map((user_id,i)=>({user_id,full_name:'Full '+i,display_mode:['full','nick','both'][i]}));const db={from:t=>{a.equal(t,'player_details');return{select(){return this},async in(){calls++;return{data:rows}}}}};a.deepEqual(await link.resolve(db,players),{[ids[0]]:'Full 0',[ids[1]]:'Nick1',[ids[2]]:'Full 2 «Nick2»'});rows=rows.map(r=>({...r,display_mode:'nick'}));a.equal((await link.resolve(db,players))[ids[0]],'Full 0');a.equal(calls,1);a.equal((await link.resolve(db,players,{fresh:true}))[ids[0]],'Nick0');a.equal(calls,2);const absent={id:'44444444-4444-4444-8444-444444444444',username:'Fallback'};a.equal((await link.resolve(db,[absent]))[absent.id],'Fallback')});
test('all three paths use shared resolver, role by stable ID and updated script versions',()=>{const read=p=>fs.readFileSync(p,'utf8');for(const f of ['app.js','lobby-welcome.js','role-visuals.js','tournaments.js','tournament-finish-summary.js','profile-name-link.js'])new vm.Script(read(f));a.match(read('app.js'),/welcomeName'\).dataset.userId=profile.id/);a.match(read('role-visuals.js'),/roleById.get\(title.dataset.userId\)/);a.match(read('lobby-welcome.js'),/link.resolve\(db/);a.match(read('tournaments.js'),/DartArenaProfileLink.resolve\(db/);a.match(read('tournament-finish-summary.js'),/esc\(shown\[final.winner_id\]/);a.match(read('tournament-finish-summary.js'),/esc\(shown\[runner\]/);a.match(read('tournament-finish-summary.js'),/esc\(shown\[x\]/);a.match(read('tournament.html'),/profile-name-link.js\?v=20261217-singlename1.*tournament-finish-summary.js\?v=20261127-displaynames1/s);});

test('incoming and outgoing challenges resolve the selected display name, not just username',async()=>{
 const app=fs.readFileSync('app.js','utf8'),out=fs.readFileSync('challenge-outgoing.js','utf8');
 const start=app.indexOf('async function resolveChallengeDisplayNames('),end=app.indexOf('async function loadChallenges(',start);
 a.ok(start>=0&&end>start);
 const players=[{id:'a1111111-1111-4111-8111-111111111111',username:'NickA'},{id:'b1111111-1111-4111-8111-111111111111',username:'NickB'},{id:'c1111111-1111-4111-8111-111111111111',username:'NickC'}];
 const db={from(){return {select(){return this},async in(){return {data:players.map((p,i)=>({user_id:p.id,full_name:'Full '+i,display_mode:['full','nick','both'][i]}))}}}}};
 const ctx={window:{DartArenaProfileLink:link},db,console};vm.runInNewContext(app.slice(start,end),ctx);
 const shown=await ctx.resolveChallengeDisplayNames(players);
 a.deepEqual(players.map(p=>shown[p.id]),['Full 0','NickB','Full 2 «NickC»']);
 ctx.window.DartArenaProfileLink=null;
 const fallback=await ctx.resolveChallengeDisplayNames(players);
 a.deepEqual(players.map(p=>fallback[p.id]),players.map(p=>p.username));
 const incoming=app.slice(end,app.indexOf('async function respondChallenge(',end));
 a.match(incoming,/await resolveChallengeDisplayNames\(people\|\|\[\]\);if\(profile\?\.id!==profileId\|\|activeMatch\)return/);
 a.ok(incoming.includes('data-user-id="${esc(c.challenger_id)}" data-no-i18n'));
 a.match(out,/typeof resolveChallengeDisplayNames==='function'\?await resolveChallengeDisplayNames\(people\|\|\[\]\):Object\.fromEntries/);
 a.match(out,/\s*if\(profile\?\.id!==userId\|\|activeMatch\)return/);
 a.equal(out.split('data-user-id="${esc(c.challenged_id)}" data-no-i18n').length-1,2);
 new vm.Script(out);
 const html=fs.readFileSync('index.html','utf8');
 a.match(html,/app\.js\?v=20261217-challengename1/);
 a.match(html,/challenge-outgoing\.js\?v=20261217-challengename1/);
});
