'use strict';
const test=require('node:test');
const a=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const help=read('help.html'),translations=read('help-translations.js');
const dict=JSON.parse(translations.match(/Object\.freeze\(([\s\S]*?)\);/)[1]);
test('SEER guide is searchable, linked and bilingual',()=>{
 a.equal((help.match(/id="seer"/g)||[]).length,1);
 a.match(help,/<a href="#seer">SEER-guide<\/a>/);
 const section=help.match(/<article[^>]*id="seer"[^>]*data-help[^>]*>([\s\S]*?)<\/article>/)[1];
 a.equal((section.match(/help-step-number/g)||[]).length,6);
 for(const fragment of section.replace(/<[^>]*>/g,'\n').split('\n').map(x=>x.trim()).filter(x=>x&&!/^\d+$/.test(x)))a.ok(dict[fragment],fragment+' missing English translation');
 a.match(help,/help-translations\.js\?v=20261217-helpupdate1/);
});
test('Correction warning is before dart removal, in both languages',()=>{
 const warning='VIKTIG: Korriger alltid feilregistrerte piler FØR du tar dem ut av skiven.';
 a.ok(help.includes('<p class="help-seer-warning"><strong>'+warning+'</strong>'));
 a.match(dict[warning],/BEFORE removing/);
 a.match(help,/\.help-step \.help-seer-warning\{border:1px solid #e7b84e/);
});
test('Own profile and lobby link to guide without changing scoring or access',()=>{
 a.match(read('seer-account.js'),/id="seerAccountGuide"[^>]*href="\.\/help\.html#seer"/);
 a.match(read('player.html'),/seer-account\.js\?v=20261218-scorev2-pilot1/);
 a.match(read('index.html'),/href="\.\/help\.html#seer"[^>]*data-seer-no="SEER-guide"[^>]*data-seer-en="SEER guide"/);
});
