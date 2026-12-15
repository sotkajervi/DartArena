(()=>{'use strict';
const w=window,d=document,$=id=>d.getElementById(id),key='dartarena-language',seenPrefix='dartarena-welcome-v1:';
const lang=() => w.DartArenaI18n?.getLanguage?.()==='en'?'en':'no';
const tr=(no,en)=>lang()==='en'?en:no;
const get=k=>{try{return localStorage.getItem(k)}catch{return null}};
const put=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
const language=$('daFirstLanguage'),about=$('daAboutDialog');
let chosen=false,current=null,automatic=null;
const texts=[
 ['Unicorn SEER','Automatisk scoring med integrert SEER-støtte.','Automatic scoring with native SEER integration.'],
 ['Online Darts','Spill online med webkamera, mikrofon og ZoomCam.','Play online with webcam, microphone and ZoomCam.'],
 ['ScoringArena','Spill lokalt mot venner eller tren alene.','Play locally against friends or practise on your own.'],
 ['AI Rival','Møt AI-motstandere basert på ekte spillerstatistikk.','Challenge AI opponents based on real player statistics.'],
 ['Turneringer|Tournaments','Delta i eller arranger turneringer med pulje- og cupspill.','Join or organise tournaments with group and knockout stages.'],
 ['Statistikk|Statistics','Følg utviklingen, kamphistorikken og dine personlige rekorder.','Track your progress, match history and personal records.']
];
function render(){
 $('daAboutTitle').textContent=tr('Velkommen til DartArena!','Welcome to DartArena!');
 $('daAboutLead').textContent=tr('Spill hjemme, på puben eller mot spillere fra hele verden.','Play at home, at the pub or against players around the world.');
 $('daAboutBeta').textContent=tr('DartArena er i offentlig beta. Vi setter pris på tilbakemeldinger og feilrapporter.','DartArena is in public beta. Feedback and bug reports are appreciated.');
 $('daAboutStart').textContent=tr('Kom i gang',"Let's play");$('daAboutClose').setAttribute('aria-label',tr('Lukk','Close'));
 $('daAboutFeatures').replaceChildren(...texts.map(([name,no,en])=>{
  const row=d.createElement('div'),title=d.createElement('strong'),desc=d.createElement('span');
  const [n,e]=name.split('|');title.textContent=tr(n,e||n);desc.textContent=tr(no,en);row.append(title,desc);return row;
 }));
}
function showLanguage(){
 if(chosen||['no','en'].includes(get(key))||!language||language.open||!language.showModal)return;
 try{language.showModal();language.querySelector('[data-da-first-language="'+lang()+'"]')?.focus()}catch{}
}
function choose(value){
 chosen=true;w.DartArenaI18n?.setLanguage(value);if(language?.open)language.close();
}
language?.querySelectorAll('[data-da-first-language]').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.daFirstLanguage)));
language?.addEventListener('cancel',e=>{e.preventDefault();choose(lang())});
function openAbout(userId=null){
 if(!about?.showModal||about.open||language?.open)return;
 automatic=userId;render();try{about.showModal()}catch{automatic=null}
}
function closeAbout(){if(about?.open)about.close()}
$('daAboutBtn')?.addEventListener('click',()=>openAbout());
$('daAboutClose')?.addEventListener('click',closeAbout);
$('daAboutStart')?.addEventListener('click',closeAbout);
about?.addEventListener('close',()=>{
 const id=automatic;automatic=null;if(!id||current!==id)return;
 put(seenPrefix+id,'1');
 // Presentation preference only; never use this user-editable flag for authorization.
 const auth=w.DartArenaSupabaseClient?.auth;
 if(!auth)return;
 void (async()=>{try{
  const {data,error}=await auth.getSession();
  if(!error&&current===id&&data?.session?.user?.id===id)await auth.updateUser({data:{da_welcome_v1:false}});
 }catch{}})();
});
w.addEventListener('dartarena:lobby-left',()=>{
 current=null;automatic=null;closeAbout();showLanguage();
});
w.addEventListener('dartarena:lobby-entered',e=>{
 const {userId,welcomePending,signupLanguage}=e.detail||{};current=userId||null;
 if(language?.open)language.close();
 if(!userId||welcomePending!==true||get(seenPrefix+userId)==='1')return;
 if(!['no','en'].includes(get(key))&&['no','en'].includes(signupLanguage))w.DartArenaI18n?.setLanguage(signupLanguage);
 openAbout(userId);
});
d.addEventListener('dartarena:languagechange',()=>{if(about?.open)render()});
function authError(error){
 const no={invalid_credentials:'Ugyldig e-post eller passord.',email_not_confirmed:'Bekreft e-postadressen din før du logger inn.',user_already_exists:'Denne e-postadressen kan allerede være registrert.',email_exists:'Denne e-postadressen kan allerede være registrert.',over_email_send_rate_limit:'For mange forsøk. Prøv igjen senere.',over_request_rate_limit:'For mange forsøk. Prøv igjen senere.',email_address_invalid:'Ugyldig e-postadresse.',validation_failed:'Kunne ikke fullføre. Prøv igjen.',weak_password:'Passordet oppfyller ikke sikkerhetskravene.'};
 return no[error?.code]||'Kunne ikke fullføre. Prøv igjen.';
}
w.DartArenaWelcome=Object.freeze({authError});
})();
