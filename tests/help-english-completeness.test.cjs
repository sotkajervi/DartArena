'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'help.html'),'utf8');
const langSrc=fs.readFileSync(path.join(root,'help-translations.js'),'utf8');
const i18nSrc=fs.readFileSync(path.join(root,'dartarena-i18n.js'),'utf8');
const dict=JSON.parse(langSrc.match(/Object\.freeze\(([\s\S]*?)\);/)?.[1]||'{}');
const constant=new Set(['1','2','3','4','5','6','X01','DIDO','SIDO','MPR:','3-dart AVG:','First 9 AVG:','BETA','T20','Bull','D20','Chicago Style','Zoom-cam','Cam-test','Available','Unavailable','↑','↓','←','→','.',',','Cricket, Half-It, 61 og JDC','DartArena','100 %','+','−']);
test('English Help translations load before the existing bilingual engine',()=>{
  assert.ok(html.indexOf('help-translations.js?v=20261217-helpupdate1')>0);
  assert.ok(html.indexOf('help-translations.js?v=20261217-helpupdate1')<html.indexOf('dartarena-i18n.js?v=20261215-languageaudit1'));
  assert.match(i18nSrc,/\.\.\.\(window\.DartArenaHelpTranslations\|\|\{\}\)/);
  assert.match(i18nSrc,/localStorage\.setItem\(KEY,lang\)/);
});
test('Every visible Help source fragment has a deliberate English translation',()=>{
  const visible=html.split('</style>')[1].split('<script>')[0].replace(/<[^>]*>/g,'\n');
  const nodes=[...new Set(visible.split('\n').map(x=>x.trim()).filter(Boolean))];
  const untranslated=nodes.filter(x=>!constant.has(x)&&!/^\d+$/.test(x)&&!(x in dict));
  assert.deepEqual(untranslated,[], 'Untranslated Help fragments: '+untranslated.join(' / '));
  assert.ok(Object.keys(dict).length>150);
});
test('Current guided calibration and new Help chapters translated accurately',()=>{
  assert.match(dict['ikke automatisk poengregistrering'],/not automatic scoring/);
  assert.match(dict['Viktig: La pil 1 stå i skiva helt til pil 2 er godkjent og testen er lagret.'],/Leave dart 1/);
  assert.match(dict['Zoomvinduet fryser?'],/frozen/);
  assert.match(dict['Slik setter du opp Zoom-cam'],/How to set up Zoom-cam/);
  for(const id of ['lokal','profil','turnering','zoomcam','seer'])assert.ok(html.includes('id="'+id+'"'));
});
test('Page remains searchable with both languages',()=>{
  assert.match(html,/helpSearch/);
  assert.match(html,/card\.textContent\.toLowerCase\(\)\.includes\(term\)/);
  assert.match(html,/\.help-shell\{position:relative;z-index:1\}/);
});

test('Current guide uses the two-dart wizard, not the retired poster',()=>{
  assert.match(html,/Start testveiviseren/);
  assert.match(html,/Grovjustering – pil 1/);
  assert.match(html,/Finjustering – pil 2/);
  assert.match(html,/Lagre og fullfør/);
  assert.doesNotMatch(html,/help-zoomcam-poster/);
});

test('Help does not advertise a removed Zoom-cam speed selector',()=>{
  assert.doesNotMatch(html,/Velg hastighet etter behov/);
  assert.ok(!('Velg hastighet etter behov:' in dict));
  assert.match(html,/Normal \(stabil\)/);
});

test('New December help topics are linked and bilingual',()=>{
  for(const id of ['kameralogg','pilforpil','heatmap']){
    assert.ok(html.includes('id="'+id+'"'));
    assert.ok(html.includes('href="#'+id+'"'));
  }
  assert.equal(dict['Kameralogg'],'Camera log');
  assert.equal(dict['Pil for pil'],'Dart by dart');
  assert.equal(dict['Heatmap'],'Heatmap');
});

test('December 17 help explains current tournament layout and labels recovery as beta',()=>{
 assert.match(html,/Snitt piler\/vunnet leg: gjennomsnittlig/);
 assert.match(html,/Den lille ×-knappen/);
 assert.match(html,/Sendte og mottatte utfordringer viser spillerens valgte visningsnavn/);
 assert.match(html,/Pentathlon online \(SEER-beta\)/);
 assert.match(html,/Automatisk gjenoppkobling er fortsatt under praktisk betatesting/);
 assert.match(html,/Gjenoppkobling er fortsatt under praktisk betatesting/);
});
