'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
function load(lang){const window={},document={head:{appendChild(){}},body:null,documentElement:{},title:'DartArena',readyState:'loading',createElement(){return {setAttribute(){}}},addEventListener(){},dispatchEvent(){}};vm.runInNewContext(read('dartarena-i18n.js'),{window,document,localStorage:{getItem(){return lang},setItem(){}},CustomEvent:class{}});return window.DartArenaI18n;}
const cases=[
  [
    "Velg botnavn",
    "Choose bot name"
  ],
  [
    "Korriger nylige kast",
    "Correct recent visits"
  ],
  [
    "Start ved runde 1, pil 1. Gå kronologisk fra pil til pil; korrigerte poeng er tydelig merket. Ingen bilder slettes.",
    "Start at visit 1, dart 1. Proceed through the darts in order; corrected scores are clearly marked. No images are deleted."
  ],
  [
    "Trykk på det nøyaktige spisspunktet",
    "Select the exact dart tip position"
  ],
  [
    "Neste mål: —",
    "Next target: —"
  ],
  [
    "Solo er trening. Kun JDC-kamper mot en annen spiller teller på offisiell Top 10 og JDC-tier.",
    "Solo is practice. Only JDC matches against another player count towards the official Top 10 and JDC tier."
  ],
  [
    "Start Pentathlon",
    "Start Pentathlon"
  ],
  [
    "Klar til å spille?",
    "Ready to play?"
  ],
  [
    "LIVE PÅ",
    "LIVE ON"
  ],
  [
    "=registrer · tomt kast = 3 miss",
    "=submit · empty visit = 3 misses"
  ],
  [
    "Poeng og bonus",
    "Points and bonuses"
  ],
  [
    "Måltall × 1",
    "Target × 1"
  ],
  [
    "Måltall × 2",
    "Target × 2"
  ],
  [
    "Måltall × 3",
    "Target × 3"
  ],
  [
    "Single + Double + Triple på samme mål",
    "Single + Double + Triple on the same target"
  ],
  [
    "Doubles: treff D1–D20",
    "Doubles: hit D1–D20"
  ],
  [
    "50 per treff",
    "50 per hit"
  ],
  [
    "100 per treff",
    "100 per hit"
  ],
  [
    "Bom gir 0 poeng. Shanghai-spill spilles på 10–15 og 15–20, tre piler per måltall. Doubles går fra D1 til D20 og Bull.",
    "A miss scores 0. Shanghai is played on 10–15 and 15–20, with three darts per target. Doubles runs from D1 to D20 and Bull."
  ],
  [
    "Registrerte kast",
    "Recorded visits"
  ],
  [
    "Gjør klar kampen",
    "Prepare the match"
  ],
  [
    "Velg hvem som begynner. Begge må være klare før kampen starter.",
    "Choose who starts. Both players must be ready before the match begins."
  ],
  [
    "Sjekk kamera og mikrofon, og marker deg klar når du er ferdig.",
    "Check your camera and microphone, then mark yourself ready."
  ],
  [
    "Enkeltpiler, ekte felt og dobbel-ut. Ingen kamera, API-kostnader eller påvirkning på online ranking.",
    "Individual darts, real board segments and double-out. No camera, API costs or impact on online rankings."
  ],
  [
    "Adaptive AI (lærer mellom kamper)",
    "Adaptive AI (learns between matches)"
  ],
  [
    "3-dart-snitt (ønsket botnivå)",
    "3-dart average (target bot level)"
  ],
  [
    "Standard: angitt snitt brukes som statistisk mål. Faktiske kampsnitt vil variere.",
    "Standard: the selected average is a statistical target. Actual match averages will vary."
  ],
  [
    "Adaptive AI justerer botnivået mellom fullførte kamper basert på ditt registrerte 3-dart-snitt. Dette er lokal statistisk tilpasning, ikke en ekstern språkmodell.",
    "Adaptive AI adjusts the bot level between completed matches based on your recorded 3-dart average. This is local statistical adaptation, not an external language model."
  ],
  [
    "Nullstill adaptivt nivå",
    "Reset adaptive level"
  ],
  [
    "Ingen botkamper ennå.",
    "No bot matches yet."
  ],
  [
    "Klar for kamp.",
    "Ready to play."
  ],
  [
    "Botten kaster én pil om gangen internt; du ser hvilke felter den forsøkte og traff.",
    "The bot throws one dart at a time internally; you can see the segments it aimed for and hit."
  ],
  [
    "Cricket treff",
    "Cricket hits"
  ],
  [
    "Målt responstid",
    "Measured response time"
  ],
  [
    "Koble til på nytt",
    "Reconnect"
  ],
  [
    "Kun status · ingen kast registreres i lobbyen.",
    "Status only · no throws recorded in the lobby."
  ],
  [
    "Åpne verktøymeny",
    "Open tools menu"
  ],
  [
    "501-tallene inkluderer bare fullførte ordinære 501-kamper, både online og i 501-turneringer. 170, 301, 1001 og Chicago påvirker ikke snitt, rekorder eller 501-kampresultater. Cricket-karrieren vises separat. Oppvarming og slettede kamper teller ikke.",
    "501 statistics include only completed regular 501 matches, online and in 501 tournaments. 170, 301, 1001 and Chicago do not affect 501 averages, records or match results. Cricket career statistics are shown separately. Warm-ups and deleted matches do not count."
  ],
  [
    "Eldste først",
    "Oldest first"
  ],
  [
    "Høyeste 501-AVG",
    "Highest 501 average"
  ],
  [
    "501 AVG • høyest",
    "501 AVG • highest"
  ],
  [
    "Laster rekorder…",
    "Loading records…"
  ],
  [
    "Velg spillkategori",
    "Choose game category"
  ],
  [
    "Velg rekordtype",
    "Choose record type"
  ],
  [
    "Velg ny turneringsleder",
    "Choose new tournament director"
  ],
  [
    "Ingen spillere funnet.",
    "No players found."
  ],
  [
    "Søk etter spiller",
    "Search for player"
  ],
  [
    "Søk etter spiller…",
    "Search for player…"
  ],
  [
    "Nødstopp · kun Owner",
    "Emergency stop · Owner only"
  ],
  [
    "Sist mottatt kast",
    "Last received throw"
  ],
  [
    "Lagre testlogg (.json)",
    "Save test log (.json)"
  ],
  [
    "Tøm logg",
    "Clear log"
  ],
  [
    "Velg testdata",
    "Choose test data"
  ],
  [
    "Bekreft runde",
    "Confirm visit"
  ],
  [
    "Treff etter korrigering",
    "Hits after correction"
  ],
  [
    "Best av 3 spill",
    "Best of 3 games"
  ],
  [
    "33 mål",
    "33 targets"
  ],
  [
    "Velg opptil tre piler.",
    "Select up to three darts."
  ],
  [
    "Kampstatus oppdatert. Kontroller siste kast i loggen.",
    "Match status updated. Check the latest visit in the log."
  ],
  [
    "Usikker registrering. Venter på kampstatus – scoring sperret.",
    "Unconfirmed visit. Waiting for match status – scoring locked."
  ],
  [
    "Korriger siste kast med tastene. Enter lagrer, Esc avbryter.",
    "Correct the last visit with the keys. Enter saves, Esc cancels."
  ],
  [
    "Bare siste registrerte kast i aktivt leg kan korrigeres.",
    "Only the last recorded visit in the active leg can be corrected."
  ],
  [
    "Pentathlon-kampen pågår. Gå til hovedlobbyen?",
    "The Pentathlon match is still in progress. Go to the main lobby?"
  ],
  [
    "PENTATHLON • 7 ØVELSER",
    "PENTATHLON • 7 EVENTS"
  ],
  [
    "Kastoversikt for denne øvelsen",
    "Visit history for this event"
  ],
  [
    "PENTATHLON · FULLFØRT",
    "PENTATHLON · COMPLETED"
  ],
  [
    "FULLFØRT",
    "COMPLETED"
  ],
  [
    "ØVELSE FULLFØRT",
    "EVENT COMPLETED"
  ],
  [
    "KAMP FULLFØRT",
    "MATCH COMPLETED"
  ],
  [
    "Starter denne øvelsen",
    "Starts this event"
  ],
  [
    "Lukk øvelsesresultat",
    "Close event result"
  ],
  [
    "Øvelse fullført",
    "Event completed"
  ],
  [
    "VENTER PÅ MOTSTANDER … (1/2)",
    "WAITING FOR OPPONENT … (1/2)"
  ],
  [
    "Du er klar. Venter på motstanderen (1/2).",
    "You are ready. Waiting for the opponent (1/2)."
  ],
  [
    "Motstanderen er klar (1/2). Bekreft når du er klar.",
    "Your opponent is ready (1/2). Confirm when you are ready."
  ],
  [
    "Poengene er lagt til den samlede stillingen. Begge må bekrefte (0/2).",
    "Points have been added to the overall score. Both players must confirm (0/2)."
  ],
  [
    "Endelig resultat etter sju øvelser",
    "Final result after seven events"
  ],
  [
    "Scoringen klargjøres. Prøv igjen om et øyeblikk.",
    "Scoring is being prepared. Try again in a moment."
  ],
  [
    "Digital SEER-skive kunne ikke startes. Prøv på nytt.",
    "Could not start the digital SEER board. Try again."
  ],
  [
    "Kampen pågår fortsatt. Gå til hovedlobbyen?",
    "The match is still in progress. Go to the main lobby?"
  ],
  [
    "Registrerer treff…",
    "Recording hit…"
  ],
  [
    "Tiden er ute – avgjør legen…",
    "Time is up – deciding the leg…"
  ],
  [
    "Ingen profiler tilgjengelig",
    "No profiles available"
  ],
  [
    "Senere kast må fremdeles være gyldige. Ingen endringer er lagret.",
    "Subsequent visits must still be valid. No changes have been saved."
  ],
  [
    "Ghost-kast",
    "Ghost visit"
  ],
  [
    "AI Rival-kast",
    "AI Rival visit"
  ],
  [
    "Velg opptil 3 piler. Enter registrerer turen; ubrukte piler blir bom.",
    "Select up to 3 darts. Enter submits the visit; unused darts count as misses."
  ],
  [
    "Ghost-opptaket er slutt. Kun faktisk registrerte kast og poeng teller.",
    "The ghost recording has ended. Only recorded visits and points count."
  ],
  [
    "Kunne ikke lagre resultatet. Angre siste pil og registrer den på nytt for å prøve igjen.",
    "Could not save the result. Undo the last dart and record it again to retry."
  ],
  [
    "Din beste: ingen registrert score ennå.",
    "Your best: no recorded score yet."
  ],
  [
    "Starte puljespillet med denne trekningen?",
    "Start the group stage with this draw?"
  ],
  [
    "Etter start er puljene låst.",
    "Once started, the groups are locked."
  ],
  [
    "Stenge påmeldingen?",
    "Close registration?"
  ],
  [
    "Spillere kan ikke melde seg av etter dette.",
    "Players cannot withdraw after this."
  ],
  [
    "Kamp klar – beholder lyd og bilde fram til felles start…",
    "Match ready – keeping audio and video until both players start…"
  ],
  [
    "Du er ikke logget inn, eller kampadressen mangler. Åpne turneringen etter innlogging.",
    "You are not signed in, or the match link is missing. Open the tournament after signing in."
  ],
  [
    "Denne kontoen er ikke registrert som spiller i kampen. Kontroller at du er logget inn med riktig konto.",
    "This account is not registered as a player in the match. Check that you are signed in with the correct account."
  ],
  [
    "Kampen står fortsatt som pågår. Du kan avbryte den og starte den på nytt fra turneringen.",
    "The match is still marked as in progress. You can cancel it and restart it from the tournament."
  ],
  [
    "Avbryt og nullstill denne kampen",
    "Cancel and reset this match"
  ],
  [
    "Avbryte denne turneringskampen og gjøre den klar til å starte på nytt?",
    "Cancel this tournament match and prepare it for a restart?"
  ],
  [
    "Prøv nullstilling på nytt",
    "Retry reset"
  ],
  [
    "Denne kampen kan ikke startes akkurat nå.",
    "This match cannot be started right now."
  ],
  [
    "Forskjellige video-versjoner i samme venterom. Begge må åpne kamprommet på nytt fra hovedsiden etter at Owner har valgt videosystem.",
    "Different video versions in the same waiting room. Both players must reopen the match room from the main page after the Owner selects the video system."
  ],
  [
    "Begge bruker nå samme videosystem. Kontroller lyd og bilde før dere blir klare.",
    "Both players now use the same video system. Check audio and video before marking ready."
  ],
  [
    "Motstanderen forlot venterommet. Venter på at spilleren kommer tilbake…",
    "Your opponent left the waiting room. Waiting for the player to return…"
  ],
  [
    "Forbindelsen til venterommet ble brutt. Prøver å koble til igjen…",
    "Connection to the waiting room was lost. Trying to reconnect…"
  ],
  [
    "Begge er klare. Gjør klart myntkast…",
    "Both players are ready. Preparing the coin toss…"
  ],
  [
    "Kunne ikke åpne venterommet.",
    "Could not open the waiting room."
  ],
  [
    "Kunne ikke gjenfinne aktiv kamp. Prøv Oppdater. Kampen er ikke avsluttet.",
    "Could not recover the active match. Try Refresh. The match has not ended."
  ],
  [
    "Digital skive klar – venter på motstander…",
    "Digital board ready – waiting for opponent…"
  ],
  [
    "Kunne ikke kontrollere turneringsresultatet. Oppdater siden og prøv igjen.",
    "Could not verify the tournament result. Refresh and try again."
  ],
  [
    "Slett kamp",
    "Delete match"
  ],
  [
    "Siste fullførte Head-to-Head-kamp ble gjenopprettet i historikken.",
    "The last completed Head-to-Head match was restored to history."
  ],
  [
    "DartArena • Hall of Fame – resultat",
    "DartArena • Hall of Fame – result"
  ],
  [
    "Resultatet er ikke tilgjengelig eller er ikke lenger en gyldig rekord.",
    "The result is unavailable or is no longer a valid record."
  ],
  [
    "TREFF 41",
    "HIT 41"
  ],
  [
    "SORT",
    "BLACK"
  ],
  [
    "HVIT",
    "WHITE"
  ],
  [
    "Spiller 3",
    "Player 3"
  ],
  [
    "Treff 15",
    "Hit 15"
  ],
  [
    "ØVELSE 3",
    "EVENT 3"
  ],
  [
    "D20 FULLFØRT",
    "D20 COMPLETE"
  ],
  [
    "Legg til ett merke på 20 (hurtigtast 0)",
    "Add one mark to 20 (shortcut 0)"
  ],
  [
    "Runde 3 · TREFF 41",
    "Round 3 · HIT 41"
  ],
  [
    "Runde 2 · S20 D20",
    "Round 2 · S20 D20"
  ]
];
test('Audit: new UI and scoring strings translate in both languages',()=>{const api=load('en');const mismatches=cases.map(([no,en])=>({source:no,expected:en,actual:api.t(no)})).filter(x=>x.actual!==x.expected);a.deepEqual(mismatches,[]);api.setLanguage('no');for(const [no] of cases)a.equal(api.t(no),no,no);});
test('Hall of Fame archived result has shared language engine',()=>a.match(read('hof-archived-result.html'),/dartarena-i18n\.js\?v=/));

const dec16Cases=[
  [
    "Siste kalibrering",
    "Last calibration"
  ],
  [
    "Siste heartbeat",
    "Last heartbeat"
  ],
  [
    "FJERN SISTE",
    "REMOVE LAST"
  ],
  [
    "Poenggrenser · begge spillere",
    "Score thresholds · both players"
  ],
  [
    "Begge spillere",
    "Both players"
  ],
  [
    "Din Zoom-cam i AI Rival",
    "Your Zoom-cam in AI Rival"
  ],
  [
    "K = kamper, V = vunnet, T = tapt.",
    "K = matches, V = won, T = lost."
  ],
  [
    "Spilltype og antall legs er bestemt i turneringen og kan ikke endres her.",
    "Game type and number of legs are set by the tournament and cannot be changed here."
  ],
  [
    "501-kamper",
    "501 matches"
  ],
  [
    "Ferdige kamper mellom DartArena-spillere – X01, Cricket, begge Half-It-variantene, 61 og JDC Challenge og Pentathlon.",
    "Completed matches between DartArena players – X01, Cricket, both Half-It variants, 61, JDC Challenge and Pentathlon."
  ],
  [
    "De beste prestasjonene og rekordene fra DartArena-turneringer og onlinekamper.",
    "The best performances and records from DartArena tournaments and online matches."
  ],
  [
    ". Bare 501-spill i 501-turneringer teller. 170, 301, 1001, Chicago, onlinekamper, trening, WO, BYE og turneringer med Form stats AV teller ikke. 100+, 140+ og 170+ er separate intervaller. Farget prikk ved navnet viser spillerens beste JDC Challenge-tier.",
    ". Only 501 games in 501 tournaments count. 170, 301, 1001, Chicago, online matches, practice, WO, BYE and tournaments with Form stats OFF are excluded. 100+, 140+ and 170+ are separate ranges. The coloured dot by the name shows the player's highest JDC Challenge tier."
  ],
  [
    "SEER · tilgang",
    "SEER · access"
  ],
  [
    "Siste tilkobling",
    "Last connection"
  ],
  [
    "Digital SEER-skive kunne ikke startes. Kontroller profilinnstillingen.",
    "Could not start the digital SEER board. Check your profile setting."
  ],
  [
    "Zoom-cam kunne ikke startes. Vanlig kamera brukes. Åpne Cam-test og kontroller kalibrering og kameravalg.",
    "Could not start Zoom-cam. The regular camera is being used. Open Camera test and check calibration and camera selection."
  ],
  [
    "Kampstatus er endret. Kontroller kastloggen før du registrerer på nytt.",
    "Match status has changed. Check the visit log before submitting again."
  ],
  [
    "Kampstatus er oppdatert. Registrer poengsummen på nytt ved behov.",
    "Match status has been updated. Submit the score again if needed."
  ],
  [
    "Kampstatus er endret. Kontroller kastloggen. Ikke registrer samme kast på nytt.",
    "Match status has changed. Check the visit log. Do not submit the same visit again."
  ],
  [
    "Kampstatus er bekreftet. Kontroller kastloggen før du eventuelt registrerer på nytt.",
    "Match status is confirmed. Check the visit log before submitting again if needed."
  ],
  [
    "Ingen nettforbindelse. Vent til forbindelsen er tilbake.",
    "No internet connection. Wait until the connection is restored."
  ],
  [
    "Venter på bekreftet kampstatus. Kastet sendes ikke på nytt.",
    "Waiting for confirmed match status. The visit will not be resubmitted."
  ],
  [
    "Skriv en gyldig score fra 0 til 180.",
    "Enter a valid score from 0 to 180."
  ],
  [
    "Kampstatus mangler. Prøv igjen.",
    "Match status is unavailable. Try again."
  ],
  [
    "Kampstatus er endret. Skriv poengsummen på nytt.",
    "Match status has changed. Enter the score again."
  ],
  [
    "Det er ikke din tur. Kampstatus oppdateres.",
    "It is not your turn. Match status is being updated."
  ],
  [
    "Kampstatus er endret. Kontroller scoren før du prøver igjen.",
    "Match status has changed. Check the score before trying again."
  ],
  [
    "Kastet er ikke bekreftet, men kampstatus er uendret. Kontroller kastloggen før du eventuelt registrerer på nytt.",
    "The visit is not confirmed, but match status has not changed. Check the visit log before submitting again if needed."
  ],
  [
    "Kastet er ikke bekreftet. Vent på bekreftet kampstatus. Kastet sendes ikke automatisk på nytt.",
    "The visit is not confirmed. Wait for confirmed match status. The visit will not be resubmitted automatically."
  ],
  [
    "Registreringen ble avbrutt. Prøv igjen.",
    "Submission was interrupted. Try again."
  ],
  [
    "Kampen er vunnet!",
    "Match won!"
  ],
  [
    "Kunne ikke registrere kastet.",
    "Could not submit the visit."
  ],
  [
    "Det er ikke din tur.",
    "It is not your turn."
  ],
  [
    "Kunne ikke starte Cricket-kampen.",
    "Could not start the Cricket match."
  ],
  [
    "12/12 ferdig",
    "12/12 completed"
  ],
  [
    "Siste mål – ingen flere runder",
    "Final target – no more rounds"
  ],
  [
    "Vises i runde 8",
    "Shown in round 8"
  ],
  [
    "Kunne ikke registrere runden.",
    "Could not submit the round."
  ],
  [
    "Kunne ikke starte Half-It-kampen.",
    "Could not start the Half-It match."
  ],
  [
    "Kamera kunne ikke startes",
    "Could not start camera"
  ],
  [
    "Kunne ikke registrere.",
    "Could not submit."
  ],
  [
    "Siste registrering er angret.",
    "Last submission undone."
  ],
  [
    "Kunne ikke angre.",
    "Could not undo."
  ],
  [
    "Kunne ikke starte 61-kampen.",
    "Could not start the 61 match."
  ],
  [
    "66 mål registrert totalt",
    "66 targets recorded in total"
  ],
  [
    "Registrert.",
    "Submitted."
  ],
  [
    "Kunne ikke starte JDC-kampen.",
    "Could not start the JDC match."
  ],
  [
    "Kunne ikke arkivere kampen.",
    "Could not archive the match."
  ],
  [
    "Kunne ikke lagre automatisk.",
    "Could not save automatically."
  ],
  [
    "Gjenoppta forrige Pentathlon",
    "Resume previous Pentathlon"
  ],
  [
    "Kastet ligger ikke lenger i angrehistorikken.",
    "The visit is no longer in the undo history."
  ],
  [
    "SHANGHAI · MÅL",
    "SHANGHAI · TARGET"
  ],
  [
    "HALF-IT · MÅL",
    "HALF-IT · TARGET"
  ],
  [
    "Last ned sikkerhetskopi før du lukker siden.",
    "Download a backup before closing the page."
  ],
  [
    "Bygger AI-profil fra 501-historikken…",
    "Building AI profile from 501 match history…"
  ],
  [
    "Last ned sikkerhetskopi før du forlater kampen.",
    "Download a backup before leaving the match."
  ],
  [
    "Kunne ikke lagre kampen",
    "Could not save the match"
  ],
  [
    "Digital skive støttes i online spill. Velg digital skive i profilen for å unngå fysisk kamera i venterommet.",
    "Digital board is supported in online games. Select digital board in your profile to avoid using a physical camera in the waiting room."
  ],
  [
    "Gjelder denne kampen. Bytte til eller fra digital skive kobler venterommet til på nytt.",
    "Applies to this match. Switching to or from digital board reconnects the waiting room."
  ]
];
test('December 16 audit: recovery, scoring and player UI translate in both languages',()=>{const api=load('en');for(const [no,en] of dec16Cases)a.equal(api.t(no),en,no);api.setLanguage('no');for(const [no] of dec16Cases)a.equal(api.t(no),no,no);});

test('Changelog is translated throughout and page-specific copy loads before the engine',()=>{
 const page=read('changelog.html'),source=read('changelog-translations.js');
 const window={},document={head:{appendChild(){}},body:null,documentElement:{},title:'DartArena',readyState:'loading',createElement(){return {setAttribute(){}}},addEventListener(){},dispatchEvent(){}};
 const ctx={window,document,localStorage:{getItem(){return 'en'},setItem(){}},CustomEvent:class{}};
 vm.runInNewContext(source,ctx);vm.runInNewContext(read('dartarena-i18n.js'),ctx);
 const api=window.DartArenaI18n;
 const visible=page.split('</style>')[1].split('<script')[0].replace(/<[^>]*>/g,'\n');
 const fragments=[...new Set(visible.split('\n').map(x=>x.replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()).filter(Boolean))];
 a.deepEqual(fragments.filter(x=>!(x in api.dictionary)),[]);
 a.ok(page.indexOf('changelog-translations.js?v=')<page.indexOf('dartarena-i18n.js?v='));
 for(const [no,en] of Object.entries(window.DartArenaChangelogTranslations))a.equal(api.t(no),en,no);
 api.setLanguage('no');for(const no of Object.keys(window.DartArenaChangelogTranslations))a.equal(api.t(no),no,no);
});

test('tournament darts average explicitly means won legs in both languages',()=>{
 const source=read('tournament-stats.js'),html=read('tournament.html');
 a.ok(source.includes('<th title="Gjennomsnittlig antall piler per vunnet leg">Snitt piler/vunnet leg</th>'));
 a.equal(load('en').t('Snitt piler/vunnet leg'),'Avg darts/won leg');
 a.equal(load('en').t('Gjennomsnittlig antall piler per vunnet leg'),'Average darts per won leg');
 a.equal(load('no').t('Snitt piler/vunnet leg'),'Snitt piler/vunnet leg');
 a.match(html,/tournament-stats\.js\?v=20261217-wonleg1/);
 a.match(html,/dartarena-i18n\.js\?v=20261217-wonleg1/);
});
