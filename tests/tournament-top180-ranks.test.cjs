const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('tournament-results.js','utf8');
const start=src.indexOf('function top180Ranks('),end=src.indexOf('function openMatch(',start);
assert.ok(start>=0&&end>start);
const rank=vm.runInNewContext(src.slice(start,end)+'\ntop180Ranks');
const rows=(...counts)=>counts.map((c180,i)=>({id:String(i),name:String.fromCharCode(65+i),c180,avg:100+i}));
const plain=x=>JSON.parse(JSON.stringify(x));
const places=r=>plain(rank(r).map(x=>[x.player.name,x.rank]));
test('equal counts share rank and every third-place tie appears, regardless of average',()=>{
 const data=rows(2,2,1,1,0);const original=JSON.stringify(data);
 assert.deepEqual(places(data),[['A',1],['B',1],['C',3],['D',3]]);
 assert.equal(JSON.stringify(data),original);
});
test('competition ranks skip places, exclude zero and stop after rank three',()=>{
 assert.deepEqual(places(rows(0,2,4,4,4,1)),[['C',1],['D',1],['E',1]]);
 assert.deepEqual(places(rows(4,3,2,1)),[['A',1],['B',2],['C',3]]);
 assert.deepEqual(places(rows(0,0)),[]);
 assert.deepEqual(places(rows(1,1,1,1,1)),[['A',1],['B',1],['C',1],['D',1],['E',1]]);
});
test('only the 180 leaderboard uses shared ranks; existing highlight cards remain top three',()=>{
 assert.match(src,/const top180=top180Ranks\(rows\)/);
 assert.match(src,/top180\.map\(\(\{player:x,rank\}\)/);
 assert.match(src,/highlight-rank">\$\{rank\}/);
 assert.match(src,/items\.slice\(0,3\)/);
 for(const v of ['topMatch','topLeg','topCo','topMpr'])assert.ok(src.includes('topRows('+v+','));
 assert.match(fs.readFileSync('tournament-results.html','utf8'),/tournament-results\.js\?v=20261217-top180ties1/);
});
