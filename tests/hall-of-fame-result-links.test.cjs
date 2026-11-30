const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync('hall-of-fame.js','utf8'),html=fs.readFileSync('hall-of-fame.html','utf8');
new vm.Script(js);
const ctx={};vm.runInNewContext(js.slice(js.indexOf('function resultUrl('),js.indexOf('function displayNumber('))+';this.resultUrl=resultUrl',ctx);
const id='12345678-1234-1234-1234-123456789abc';
test('Single-match records open the existing archived statistics route',()=>{
 for(const metric of ['avg','checkout','fast_leg'])a.equal(ctx.resultUrl({match_id:id},'501',metric),'match-stats.html?id='+id);
});
test('Aggregate, unsupported, missing and malformed record IDs never open a match',()=>{
 for(const metric of ['100','140','180'])a.equal(ctx.resultUrl({match_id:id},'501',metric),null);
 for(const cat of ['half_standard','half_dartcounter','jdc','pentathlon'])a.equal(ctx.resultUrl({match_id:id},cat,'score'),null);
 for(const row of [null,{}, {match_id:'javascript:alert(1)'}])a.equal(ctx.resultUrl(row,'501','avg'),null);
});
test('Result action opens separate tab without opener and mobile layout is present',()=>{
 a.match(js,/window\.open\(url,'_blank','noopener'\)/);a.match(js,/Se resultat/);a.match(html,/hof-record\.has-result \.hof-result/);
});
