const test = require('node:test');
const assert = require('node:assert/strict');
const SeerVisit = require('../seer-visit.js');

const treble = { Cam: 0, darts: 1, base_score: 20, multiplier: 3, score: 60, dx: 40, dy: 80 };
const single = { ...treble, multiplier: 1, score: 20 };
const frame = (throwId, ...observations) => ({ throwId, observations });

test('a replay and two agreeing cameras propose one T20', () => {
  const visit = new SeerVisit();
  const score = frame('a', treble, { ...treble, Cam: 1 });
  assert.ok(visit.receive(score));
  assert.equal(visit.receive(score), false);
  assert.equal(visit.total, 60);
  assert.equal(visit.darts.size, 1);
  visit.darts.clear();
  assert.equal(visit.receive(score), false);
  assert.equal(visit.total, 0);
});

test('overlapping and partial frames preserve distinct darts in the same sector', () => {
  const visit = new SeerVisit();
  visit.receive(frame('a', single));
  visit.receive(frame('b', single, { ...single, darts: 2 }));
  assert.equal(visit.total, 40);
  visit.receive(frame('c', { ...single, darts: 3 }));
  assert.equal(visit.total, 60);
});

test('conflicts require a choice, which persists through further observations', () => {
  const visit = new SeerVisit();
  visit.receive(frame('a', treble, { ...single, Cam: 1 }));
  assert.equal(SeerVisit.selected(visit.darts.get(1)), null);
  assert.equal(visit.correct(1, 'T25'), false);
  assert.ok(visit.correct(1, 'D25'));
  visit.receive(frame('b', single, { ...single, darts: 2 }));
  assert.equal(visit.total, 70);
});

test('distinguishes missing detections, real misses, invalid hits and a calibration error', () => {
  const visit = new SeerVisit();
  const missing = { Cam: 0, darts: 1, dx: 0, dy: 0, score: 0 };
  visit.receive(frame('a', missing, { ...missing, darts: 2, dx: 40 }, { ...treble, darts: 3, score: 59 }));
  assert.equal(SeerVisit.selected(visit.darts.get(1)), null);
  assert.equal(SeerVisit.selected(visit.darts.get(2)), 'MISS');
  assert.equal(SeerVisit.selected(visit.darts.get(3)), null);
  visit.receive({ ...frame('b', treble), calibrationError: true });
  assert.equal(SeerVisit.selected(visit.darts.get(1)), null);
  assert.ok(visit.correct(1, 'T20'));
  assert.equal(visit.total, 60);
  assert.equal(visit.receive(frame(null, single)), false);
});


test('owner diagnostic visit never includes a fourth dart in its score or corrections', () => {
  const visit = new SeerVisit();
  const observations = [1, 2, 3, 4, 5].map(darts => ({ ...treble, darts }));
  assert.ok(visit.receive(frame('a', ...observations), { maxDarts: 3 }));
  assert.deepEqual([...visit.darts.keys()], [1, 2, 3]);
  assert.equal(visit.total, 180);
  assert.equal(visit.correct(4, 'S20'), false);
  assert.equal(visit.receive(frame('b', { ...single, darts: 4 }), { maxDarts: 3 }), false);
  assert.equal(visit.total, 180);
  assert.equal(observations.length, 5);
  visit.darts.clear();
  assert.ok(visit.receive(frame('c', single, { ...treble, darts: 4 }), { maxDarts: 3 }));
  assert.equal(visit.total, 20);
});
test('owner page retains the raw observations but limits the diagnostic visit and summary', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const src = fs.readFileSync('owner-seer-test.js', 'utf8');
  assert.match(src, /record\.score = exportScore\(payload\)/);
  assert.match(src, /else if \(visit\.receive\(record\.score, \{ maxDarts: 3 \}\)\)/);
  const code = src.slice(src.indexOf('  function scoreSummary('),src.indexOf('  function addEvent('));
  const ctx = {SeerVisit, tr: no => no, formatHit: d => SeerVisit.hit(d)};
  vm.runInNewContext(code,ctx);
  const raw = [{},{},...([1,2,3,4].map(darts=>({...single,darts})))];
  const summary = ctx.scoreSummary(raw);
  assert.match(summary,/Pil 3: S20/);
  assert.doesNotMatch(summary,/Pil 4:/);
  assert.match(summary,/Ekstra observasjon ignorert/);
  assert.equal(raw[5].darts,4);
  const html=fs.readFileSync('owner-seer-test.html','utf8');
  assert.match(html,/seer-visit\.js\?v=20261204-three-darts1/);
  assert.match(html,/owner-seer-test\.js\?v=20261204-three-darts1/);
});
