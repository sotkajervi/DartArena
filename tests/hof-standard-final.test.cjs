const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
test('Archived result uses existing live Pentathlon functions without initializing room',()=>{
 const s=read('pentathlon-room-test.js'),w={DartArenaPentathlon:{},addEventListener(){}};
 vm.runInNewContext(s,{window:w,document:{body:{dataset:{hofArchive:'true'}}}});
 a.equal(typeof w.DartArenaPentathlonFinalPresentation.show,'function');
 a.equal(w.DartArenaPentathlonMatchTest,undefined);
 a.match(s,/renderPentathlonFinalScore\(s\);\s*renderFinalPentathlon\(s\)/);
 a.match(s,/stage\.x01_score\[p\]/);
});
test('Archive uses standard Pentathlon and shared final renderers, never custom table',()=>{
 const s=read('hof-archived-result.js'),h=read('hof-archived-result.html');
 new vm.Script(s);a.match(s,/DartArenaPentathlonFinalPresentation\.show/);a.match(s,/DartArenaResults\.showArchived/);
 a.doesNotMatch(s,/function table\(/);a.match(h,/data-hof-archive="true"/);a.match(h,/shared-results\.css/);a.match(h,/pentathlon-room-test\.css/);
});
test('Shared archive cannot boot live database or subscribe even with supplied id',()=>{
 const s=read('shared-results.js'),w={supabase:{createClient(){throw Error('Archive must not create live client')}},addEventListener(){}};
 vm.runInNewContext(s,{window:w,document:{body:{dataset:{hofArchive:'true'}}},location:{search:'?id=unexpected',pathname:'/hof-archived-result.html'},URLSearchParams,console});
 a.equal(typeof w.DartArenaResults.showArchived,'function');
 a.match(s,/archiveOnly\?null:/);a.match(s,/!archiveOnly&&window\.supabase/);
});
test('JDC reuses official provider, only loads validated finished record data',()=>{
 const s=read('hof-archived-result.js');a.match(s,/getProvider\('jdc'\)/);a.match(s,/eq\('match_id',d.match_id\)/);a.match(s,/r.hits.length===57/);
 a.match(read('jdc-finish-polish.js'),/DartArenaJdcArchivePolish=polishSharedOverlay/);
});
