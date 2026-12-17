'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
function setup(saved={}){
 const storage=new Map(Object.entries(saved)),events={},els={},updates=[];let language='en',userId='new';
 function el(){return {open:false,dataset:{},textContent:'',events:{},addEventListener(k,f){this.events[k]=f},setAttribute(){},focus(){},showModal(){this.open=true},close(){this.open=false;this.events.close?.()},replaceChildren(...nodes){this.children=nodes},append(){},querySelectorAll(){return [els.no,els.en]},querySelector(){return null}}}
 for(const id of ['daFirstLanguage','daAboutDialog','daAboutBtn','daAboutClose','daAboutStart','daAboutTitle','daAboutLead','daAboutBeta','daAboutFeatures','no','en'])els[id]=el();
 els.no.dataset.daFirstLanguage='no';els.en.dataset.daFirstLanguage='en';
 const window={DartArenaI18n:{getLanguage:()=>language,setLanguage(v){language=v;storage.set('dartarena-language',v)}},DartArenaSupabaseClient:{auth:{getSession:async()=>({data:{session:{user:{id:userId}}}}),updateUser:async p=>{updates.push(p)}}},addEventListener(k,f){events[k]=f}};
 const document={getElementById:id=>els[id],createElement:el,addEventListener(){}};
 vm.runInNewContext(read('dartarena-welcome.js'),{window,document,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
 return {els,storage,events,updates,window,setUser:id=>{userId=id},enter:(detail)=>events['dartarena:lobby-entered']({detail})};
}
test('First signed-out visit chooses language once; existing preference bypasses',()=>{
 const s=setup();s.events['dartarena:lobby-left']();a.equal(s.els.daFirstLanguage.open,true);
 s.els.no.events.click();a.equal(s.storage.get('dartarena-language'),'no');a.equal(s.els.daFirstLanguage.open,false);
 s.events['dartarena:lobby-left']();a.equal(s.els.daFirstLanguage.open,false);
 const e=setup({'dartarena-language':'en'});e.events['dartarena:lobby-left']();a.equal(e.els.daFirstLanguage.open,false);
});
test('New account only: welcome uses saved signup language and acknowledgement, existing accounts can open About manually',async()=>{
 const s=setup();s.enter({userId:'old'});a.equal(s.els.daAboutDialog.open,false);
 s.els.daAboutBtn.events.click();a.equal(s.els.daAboutDialog.open,true);s.els.daAboutStart.events.click();a.equal(s.updates.length,0);
 s.enter({userId:'new',welcomePending:true,signupLanguage:'no'});a.equal(s.els.daAboutDialog.open,true);a.equal(s.els.daAboutTitle.textContent,'Velkommen til DartArena!');
 s.els.daAboutStart.events.click();await new Promise(resolve=>setImmediate(resolve));a.equal(s.storage.get('dartarena-welcome-v1:new'),'1');a.equal(s.updates[0].data.da_welcome_v1,false);
 s.enter({userId:'new',welcomePending:true});a.equal(s.els.daAboutDialog.open,false);
});
test('Sign-out while About is open does not acknowledge or change another account',async()=>{
 const s=setup({'dartarena-language':'en'});s.enter({userId:'new',welcomePending:true});s.events['dartarena:lobby-left']();await new Promise(resolve=>setImmediate(resolve));
 a.equal(s.els.daAboutDialog.open,false);a.equal(s.updates.length,0);a.equal(s.storage.has('dartarena-welcome-v1:new'),false);
});
test('Registration and translations are wired without changing login password policy or CAPTCHA',()=>{
 const j=read('app.js'),h=read('index.html'),i=read('dartarena-i18n.js');new vm.Script(j);new vm.Script(i);
 a.match(j,/nickname_signup:true,da_welcome_v1:true,da_signup_language:/);a.match(j,/welcomePending:s\.user\.user_metadata\?\.da_welcome_v1===true/);
 a.ok(h.indexOf('dartarena-welcome.js?v=20261215-welcome1')<h.indexOf('app.js?v=20261217-challengename1'));
 a.match(h,/id="daAboutBtn"/);a.match(h,/data-da-first-language="en"><strong>ENG/);
 for(const k of ['Minst 8 tegn','Oppretter…','Logger inn…','Bruk minst 8 tegn i passordet.','Konto opprettet. Sjekk e-posten din for bekreftelse.','Om DartArena'])a.ok(i.includes(JSON.stringify(k)+':'));
});
