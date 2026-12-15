(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const access = $('seerAccess');
  const log = $('seerLog');
  const last = $('seerLast');
  const board = $('seerBoard');
  const connect = $('seerConnect');
  const disconnect = $('seerDisconnect');
  const demo = $('seerDemo');
  const clear = $('seerClear');
  const save = $('seerSave');
  const note = $('seerNote');
  const records = [];
  const aliases = new Map();
  const boards = new Map();
  const visits = new Map();
  const calibration = window.DartArenaSeerCalibration.create();
  const trackingV2 = document.documentElement.dataset.seerVersion === '2' && typeof SeerTrackingV2 !== 'undefined';
  const makeVisit = () => trackingV2 ? new SeerTrackingV2() : new SeerVisit();
  let visit = makeVisit();
  let readyTimer = null;
  let demoRun = 0;
  let boardAlias = null;
  let sampleMode = false;
  const english = window.DartArenaI18n?.getLanguage() === 'en';
  const tr = (no, en) => english ? en : no;
  const events = [
    'score', 'calibration-successfully', 'calibration-failed',
    'board-calibration-error', 'ping', 'message',
  ];
  let socket = null;
  let owner = false;
  let authCheck = 0;

  document.documentElement.lang = english ? 'en' : 'no';
  $('seerIdLabel').textContent = tr('Skive-ID fra SEER', 'SEER board ID');
  connect.textContent = tr('Koble til', 'Connect');
  disconnect.textContent = tr('Koble fra', 'Disconnect');
  demo.textContent = tr('Vis testdata', 'Show sample data');
  clear.textContent = tr('Tøm logg', 'Clear log');
  $('seerLogTitle').textContent = tr('Hendelseslogg', 'Event log');

  save.textContent = tr('Lagre testlogg (.json)', 'Save test log (.json)');
  $('seerServerLabel').textContent = tr('SEER-server', 'SEER server');
  $('seerPingLabel').textContent = tr('Sist mottatt ping', 'Last ping received');
  $('seerScoreLabel').textContent = tr('Sist mottatt kast', 'Last score received');
  function renderCalibration() {
    const en=window.DartArenaI18n?.getLanguage?.()==='en';
    $('seerCalibrationLabel').textContent=en?'Last known calibration':'Sist kjente kalibrering';
    const state=calibration.read(sampleMode?'demo':boardAlias);
    $('seerCalibration').textContent=state?(state.ok?(en?'Successful':'Vellykket'):(en?'Calibration error':'Kalibreringsfeil'))+' · '+clock.format(new Date(state.at))+(sampleMode?(en?' · Sample data':' · Testdata'):''):(en?'Unknown':'Ukjent');
  }
  document.addEventListener('dartarena:languagechange',renderCalibration);
  $('seerNoteLabel').textContent = tr('Kastnotat (tas med i eksporten)', 'Throw note (included in export)');
  note.placeholder = tr('Faktisk T20', 'Actual hit: T20');
  $('seerAddNote').textContent = tr('Legg til notat', 'Add note');
  $('seerRemoved').textContent = tr('Pilene tatt ut', 'Darts removed');

  const scenario = $('seerScenario');
  scenario.setAttribute('aria-label', tr('Velg testdata', 'Select sample data'));
  scenario.options[1].textContent = tr('T20 · gjentatt melding', 'T20 · repeated event');
  scenario.options[2].textContent = tr('To piler i S20', 'Two darts in S20');
  scenario.options[3].textContent = tr('Uenige kameraer', 'Camera disagreement');
  $('seerProposalTitle').textContent = trackingV2 ? tr('Kastforslag V2 · fysisk rekkefølge', 'Suggested hits V2 · physical order') : tr('Kastforslag', 'Suggested hits');
  if (trackingV2) {
    $('seerV2Guide').textContent = tr('Kast tre piler. Korriger i faktisk kasterekkefølge, bekreft runden før du tar ut pilene, og trykk deretter Pilene tatt ut. Vent på Klar for neste kast. Ved låsing kan du bekrefte tom skive manuelt etter sperretiden.', 'Throw three darts. Correct in actual throw order, confirm the visit before removing darts, then press Darts removed. Wait for Ready for next throw. If stuck, manually confirm the empty board after the guard interval.');
    $('seerConfirm').textContent = tr('Bekreft runde', 'Confirm visit');
    $('seerManualRearm').textContent = tr('Skiven er tom – fortsett', 'Board is empty – continue');
    $('seerManualRearm').addEventListener('click', async () => {
      if (!owner || !socket || !visit.canManualRearm() || !window.DartArenaDialog?.confirm) return;
      const expected=visit,connection=socket,epoch=authCheck,button=$('seerManualRearm');
      button.disabled=true;
      let ok=false;
      try{ok=await window.DartArenaDialog.confirm(tr('Bekreft at alle pilene er tatt ut, og at ingen står foran skiven.', 'Confirm all darts have been removed and nobody is in front of the board.'),{kicker:'SEER',title:tr('Bekreft tom skive','Confirm empty board'),confirmText:tr('Bekreft','Confirm'),cancelText:tr('Avbryt','Cancel')})}finally{renderVisit()}
      if (!ok || !owner || socket!==connection || visit!==expected || authCheck!==epoch || !visit.canManualRearm() || !visit.manualRearm()) return;
      addEvent('manual_rearm', null);
      renderVisit();
    });
    $('seerConfirm').addEventListener('click', () => {
      if (!owner) return;
      const hits = [1,2,3].map(number => visit.darts.has(number) ? SeerVisit.selected(visit.darts.get(number)) : null);
      if (hits.some(hit => hit === null)) return;
      visit.confirm();
      addEvent('visit_confirmed', { hits, total: visit.total });
      renderVisit();
    });
  }

  function hitLabel(hit) {
    if (hit === 'MISS') return tr('Bom', 'Miss');
    if (hit === 'D25') return 'Bull';
    if (hit === 'S25') return '25';
    return hit;
  }

  function renderVisit() {
    if (readyTimer !== null) { clearTimeout(readyTimer); readyTimer = null; }
    const waiting = trackingV2 && visit.awaitEmpty && !visit.ready();
    if (waiting) {
      const now = Date.now();
      const deadlines = [visit.manualAfter, ...(visit.emptyStreak >= 2 ? [visit.rearmAfter] : [])].filter(at => at > now);
      if (deadlines.length) readyTimer = setTimeout(renderVisit, Math.max(1, Math.min(...deadlines) - now + 10));
    }
    const list = $('seerDarts');
    list.replaceChildren();
    let pending = 0;
    const rows = trackingV2 ? [1,2,3].map(number => [number, visit.darts.get(number) ?? {hits: [], corrected: null, throwId: visit.lastId}]) : [...visit.darts].sort(([a], [b]) => a - b);
    for (const [number, dart] of rows) {
      const row = document.createElement('li');
      const text = document.createElement('span');
      const selected = SeerVisit.selected(dart);
      const prefix = tr('Pil', 'Dart') + ' ' + number;
      let result;
      if (selected !== null) {
        result = hitLabel(selected) + ' · ' + SeerVisit.points.get(selected);
        if (dart.corrected !== null) result += tr(' (korrigert)', ' (corrected)');
      } else {
        pending++;
        if (dart.calibrationError) result = tr('Kalibreringsfeil', 'Calibration error');
        else if (dart.hits.length) result = tr('Uenige kameraer', 'Camera disagreement') + ' · ' + dart.hits.map(hitLabel).join(' / ');
        else result = tr('Ikke detektert', 'Not detected');
      }
      text.textContent = prefix + ': ' + result;
      const correction = document.createElement('select');
      correction.setAttribute('aria-label', tr('Korriger pil ', 'Correct dart ') + number);
      correction.add(new Option(tr('Velg treff …', 'Select hit …'), ''));
      correction.options[0].disabled = true;
      for (const hit of new Set([...dart.hits, ...SeerVisit.points.keys()])) {
        correction.add(new Option(hitLabel(hit), hit));
      }
      correction.value = dart.corrected ?? '';
      if (waiting) correction.disabled = true;
      correction.addEventListener('change', () => {
        if (!owner || !visit.correct(number, correction.value)) return;
        addEvent('correction', { dart: number, hit: correction.value, throwId: dart.throwId });
        renderVisit();
      });
      row.append(text, correction);
      list.append(row);
    }
    let total = tr('Foreslått sum', 'Suggested total') + ': ' + visit.total;
    if (pending) total += ' · ' + pending + tr(' uavklart', ' unresolved');
    if (sampleMode) total += tr(' · Testdata', ' · Sample data');
    $('seerVisitTotal').textContent = visit.darts.size ? total : tr('Venter på kast.', 'Waiting for darts.');
    if (trackingV2) {
      $('seerConfirm').disabled = pending !== 0 || waiting;
      $('seerManualRearm').hidden = !waiting;
      $('seerManualRearm').disabled = !owner || !socket || !visit.canManualRearm();
      if (waiting) $('seerVisitTotal').textContent = tr('Venter på stabil tom skive …', 'Waiting for a stable empty board …');
      else if (!visit.darts.size) $('seerVisitTotal').textContent = tr('Klar for neste kast.', 'Ready for next throw.');
    }
  }

  const clock = new Intl.DateTimeFormat(english ? 'en-GB' : 'nb-NO', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3,
  });

  function resetSignals() {
    $('seerPing').textContent = '—';
    $('seerScore').textContent = '—';
  }

  function alias(map, value, prefix) {
    if (!map.has(value)) map.set(value, prefix + (map.size + 1));
    return map.get(value);
  }

  // A score ID can contain the board ID. Keep equality across events without exporting identifiers.
  function exportScore(payload) {
    if (!Array.isArray(payload)) return null;
    const [identity, metadata, ...observations] = payload;
    return {
      throwId: typeof identity?.id === 'string' && identity.id.trim() ? alias(aliases, identity.id, 'id-') : null,
      calibrationId: typeof metadata?.calibration_id === 'string' ? alias(aliases, metadata.calibration_id, 'id-') : null,
      calibrationError: typeof metadata?.has_calibration_error === 'boolean' ? metadata.has_calibration_error : null,
      observations: observations.map(dart => {
        const result = {};
        for (const key of ['Cam', 'darts', 'dx', 'dy', 'bbx', 'bby', 'c', 'score', 'multiplier', 'base_score']) {
          if (Number.isFinite(dart?.[key])) result[key] = dart[key];
        }
        return result;
      }),
    };
  }

  function status(no, en) {
    $('seerStatus').textContent = tr(no, en);
  }

  function resetLog() {
    visits.clear();
    calibration.clear();
    visit = makeVisit();
    records.length = 0;
    aliases.clear();
    boards.clear();
    boardAlias = socket ? alias(boards, board.value.trim(), 'board-') : null;
    sampleMode = false;
    if (socket) visits.set(boardAlias, visit);
    renderVisit();
    note.value = '';
    save.disabled = true;
    resetSignals();
    renderCalibration();
    log.replaceChildren();
    last.textContent = tr('Ingen hendelser ennå.', 'No events yet.');
    clear.disabled = true;
  }

  function setConnected(active) {
    board.disabled = active;
    connect.disabled = active;
    demo.disabled = active;
    scenario.disabled = active;
    disconnect.disabled = !active;
  }

  function stop(reason) {
    if (socket && reason) addEvent(reason, null);
    const previous = socket;
    socket = null;
    previous?.disconnect();
    setConnected(false);
    status('Frakoblet', 'Disconnected');
  }

  function formatHit(dart) {
    if (dart.dx === 0 && dart.dy === 0 && dart.score === 0) {
      return tr('Ikke detektert', 'Not detected');
    }
    if (dart.base_score === 25 && dart.multiplier === 2) return 'Bull · 50';
    if (dart.base_score === 25) return '25';
    if (dart.score === 0) return tr('Bom · 0', 'Miss · 0');
    const ring = { 1: 'S', 2: 'D', 3: 'T' }[dart.multiplier] || '';
    return `${ring}${dart.base_score} · ${dart.score}`;
  }

  function scoreSummary(payload) {
    if (!Array.isArray(payload)) return '';
    const observations = new Map();
    let extra = false;
    for (const dart of payload.slice(2)) {
      if (!Number.isInteger(dart?.darts) || !Number.isInteger(dart?.score)) continue;
      if (dart.darts < 1 || dart.darts > 3) {
        if (dart.darts > 3 && SeerVisit.hit(dart) !== null) extra = true;
        continue;
      }
      if (!observations.has(dart.darts)) observations.set(dart.darts, new Set());
      observations.get(dart.darts).add(formatHit(dart));
    }
    const summary = [...observations.entries()].sort(([a], [b]) => a - b)
      .map(([number, hits]) => `${tr('Pil', 'Dart')} ${number}: ${[...hits].join(' / ')}`);
    if (extra) summary.push(tr('Ekstra observasjon ignorert', 'Extra observation ignored'));
    return summary.join(' | ');
  }

  function addEvent(name, raw, sample = sampleMode) {
    let payload = raw;
    let invalidJson = false;
    if (typeof raw === 'string' && name !== 'note') {
      try {
        payload = JSON.parse(raw);
      } catch {
        invalidJson = true;
      }
    }
    const received = new Date();
    const time = clock.format(received);
    if(calibration.observe(sample?'demo':boardAlias,name,received.getTime()))renderCalibration();
    const record = {
      seq: records.length + 1, at: received.toISOString(), event: name,
      source: sample ? 'demo' : 'live', board: sample ? null : boardAlias,
    };
    if (name === 'score') {
      record.score = exportScore(payload);
      if(record.score?.calibrationError===true&&calibration.observe(sample?'demo':boardAlias,'board-calibration-error',received.getTime()))renderCalibration();
      // Limit diagnostic scoring only; keep all raw camera observations in the export.
      if (trackingV2) {
        visit.receive(record.score, { at: received.getTime() });
        record.proposal = [1,2,3].map(number => visit.darts.has(number) ? SeerVisit.selected(visit.darts.get(number)) : null);
        renderVisit();
      } else if (visit.receive(record.score, { maxDarts: 3 })) renderVisit();
    }
    if (name === 'correction') record.correction = raw;
    if (name === 'visit_confirmed') record.confirmation = raw;
    if (name === 'darts_removed') {
      if (trackingV2) visit.remove(received.getTime());
      else visit.darts.clear();
      renderVisit();
    }
    if (name === 'note') record.note = raw;
    if (invalidJson) record.invalidJson = true;
    records.push(record);
    save.disabled = false;
    const source = sample ? ` · ${tr('Testdata', 'Sample data')}` : '';
    if (name === 'ping') $('seerPing').textContent = time + source;
    if (name === 'score' && Array.isArray(payload)) $('seerScore').textContent = time + source;
    const displayName = name === 'darts_removed' ? $('seerRemoved').textContent : name;
    const summary = document.createElement('summary');
    const hits = name === 'score' ? (trackingV2 ? tr('Rådata · kameranummerering', 'Raw data · camera numbering') : scoreSummary(payload)) : '';
    summary.textContent = [`${time} · ${displayName}${source}`, hits, name === 'note' ? raw : '',
      invalidJson ? tr('Ugyldig JSON', 'Invalid JSON') : ''].filter(Boolean).join(' · ');
    const data = document.createElement('pre');
    data.textContent = (typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2) ?? '').slice(0, 32000);
    const details = document.createElement('details');
    details.append(summary, data);
    const item = document.createElement('li');
    if (payload !== null && name !== 'note') item.append(details);
    else item.textContent = summary.textContent;
    log.prepend(item);
    if (log.childElementCount > 100) log.lastElementChild.remove();
    clear.disabled = false;
    last.textContent = `${tr('Siste hendelse', 'Last event')}: ${time}${source} · ${tr('Totalt', 'Total')}: ${records.length}`;
  }

  $('seerForm').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!owner || socket) return;
    const boardId = board.value.trim();
    if (!boardId) {
      status('Skriv inn skive-ID.', 'Enter a board ID.');
      board.focus();
      return;
    }
    if (typeof window.io !== 'function') {
      status('Kunne ikke laste Socket.IO. Last inn siden på nytt.', 'Could not load Socket.IO. Reload the page.');
      return;
    }
    sampleMode = false;
    resetSignals();
    boardAlias = alias(boards, boardId, 'board-');
    renderCalibration();
    if (!visits.has(boardAlias)) visits.set(boardAlias, makeVisit());
    visit = visits.get(boardAlias);
    renderVisit();
    addEvent('connect_attempt', null);
    let joined = false;
    const connection = window.io('https://autoscoring-socket.dartsorakel.com', {
      autoConnect: false,
      forceNew: true,
    });
    socket = connection;
    setConnected(true);
    status('Kobler til …', 'Connecting …');
    connection.on('connect', () => {
      if (socket !== connection) return;
      resetSignals();
      addEvent(joined ? 'reconnected' : 'connected', null);
      joined = true;
      connection.emit('join', { board_id: boardId });
      status('Tilkoblet', 'Connected');
    });
    connection.on('connect_error', () => {
      if (socket !== connection) return;
      addEvent('connect_error', null);
      status('Kunne ikke koble til SEER-serveren.', 'Could not connect to the SEER server.');
    });
    connection.on('disconnect', () => {
      if (socket !== connection) return;
      addEvent('disconnected', null);
      if (connection.active) status('Forbindelsen brøt. Prøver igjen …', 'Connection lost. Reconnecting …');
      else stop();
    });
    for (const name of events) {
      connection.on(name, (raw) => {
        if (socket === connection) addEvent(name, raw);
      });
    }
    connection.connect();
  });

  demo.addEventListener('click', () => {
    if (!owner || socket) return;
    sampleMode = true;
    calibration.remove('demo');
    renderCalibration();
    resetSignals();
    addEvent('ping', {}, true);
    visit = makeVisit();
    demoRun++;
    const first = { Cam: 0, darts: 1, dx: 842, dy: 513, score: 60, multiplier: 3, base_score: 20 };
    const single = { ...first, score: 20, multiplier: 1 };
    const frame = (index, ...observations) => JSON.stringify([
      { id: `demo-${demoRun}-${index}` }, { calibration_id: 'demo-calibration' }, ...observations,
    ]);
    if (trackingV2) {
      const across = (d, offset = 0) => [0,1,2,3].map(Cam => ({...d, Cam, dx: d.dx + Cam * 30 + offset, dy: d.dy + Cam * 10}));
      if (scenario.value === 'two') {
        const a = across(single), b = across({...single,darts:2},40);
        addEvent('score', frame(1,...a));
        addEvent('score', frame(2,...b.map(o=>({...o,darts:1})),...a.map(o=>({...o,darts:2}))));
      } else if (scenario.value === 'conflict') {
        addEvent('score', frame(1,...across(first).map(o=>o.Cam<2?o:{...o,score:20,multiplier:1})));
      } else {
        const message=frame(1,...across(first));
        addEvent('score',message);
        if (scenario.value === 'repeat') addEvent('score',message);
      }
      return;
    }
    if (scenario.value === 'two') {
      addEvent('score', frame(1, single));
      addEvent('score', frame(2, single, { ...single, darts: 2 }));
    } else if (scenario.value === 'conflict') {
      addEvent('score', frame(1, first, { ...single, Cam: 1 }));
    } else {
      const observations = [first, { ...first, Cam: 1 }];
      if (scenario.value === 'single') observations.push({ Cam: 0, darts: 2, dx: 0, dy: 0, score: 0 });
      const message = frame(1, ...observations);
      addEvent('score', message);
      if (scenario.value === 'repeat') addEvent('score', message);
    }
  });

  $('seerNotes').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!owner || !note.value.trim()) return;
    addEvent('note', note.value.trim());
    note.value = '';
  });
  $('seerRemoved').addEventListener('click', () => {
    if (owner) addEvent('darts_removed', null);
  });
  save.addEventListener('click', () => {
    if (!owner || !records.length) return;
    const events = records.map(record => {
      if (record.event !== 'note') return record;
      let text = record.note;
      for (const id of boards.keys()) text = text.replaceAll(id, '[board]');
      return { ...record, note: text };
    });
    const json = JSON.stringify({ format: 'dartarena-seer-v1', ...(trackingV2 ? {algorithm: 'tracking-v2.2-experimental'} : {}), events }, null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'dartarena-seer-' + events[0].at.replace(/[:.]/g, '-') + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  disconnect.addEventListener('click', () => stop('manual_disconnect'));
  clear.addEventListener('click', resetLog);
  window.addEventListener('pagehide', () => stop('page_left'));
  resetLog();
  stop();

  const db = window.supabase?.createClient(
    'https://jqpxlbhwvskhjbqrbidk.supabase.co',
    'sb_publishable_aqx1Q36C3cznImJ5KMDk3w_I1uUTHQK',
  );

  function applyAccess(allowed, message) {
    owner = allowed;
    $('seerTest').hidden = !allowed;
    $('seerEvents').hidden = !allowed;
    $('seerProposals').hidden = !allowed;
    access.hidden = allowed;
    access.textContent = message;
    if (!allowed) {
      stop();
      board.value = '';
      resetLog();
    }
  }

  async function checkAccess() {
    const ticket = ++authCheck;
    try {
      const { data, error } = await db.auth.getUser();
      if (ticket !== authCheck) return;
      if (error || !data?.user) {
        applyAccess(false, tr('Logg inn med Owner-kontoen.', 'Sign in with an Owner account.'));
        return;
      }
      const role = await db.rpc('is_owner');
      if (ticket !== authCheck) return;
      if (role.error) throw role.error;
      applyAccess(role.data === true, tr('Tilgang krever Owner.', 'Owner access is required.'));
    } catch {
      if (ticket === authCheck) {
        applyAccess(false, tr('Kunne ikke kontrollere Owner-tilgang.', 'Could not verify Owner access.'));
      }
    }
  }

  if (db) {
    db.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        authCheck++;
        applyAccess(false, tr('Logg inn med Owner-kontoen.', 'Sign in with an Owner account.'));
      }
    });
  }
  checkAccess();
})();
