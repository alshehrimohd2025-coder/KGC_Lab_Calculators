/* tankdata.js joins nine logs into one record per bath. These check the
   mapping: which event changes which reading, and which it must leave alone. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const T = require('../trend_core.js');

function setup(data, over) {
  const subs = {};
  const database = { ref: p => ({ on: (ev, cb) => { (subs[p] = subs[p] || []).push(cb); cb({ val: () => (data[p] === undefined ? null : data[p]) }); } }) };
  const tanks = [
    { id: 4, status: 'in_service', fields: ['acidPercent', 'fe', 'baume', 'sg', 'time'], acidPercent: 9, fe: 118 },
    { id: 9, status: 'in_service', fields: ['ph', 'fe', 'ec', 'time'], ph: 6 },
    { id: 10, status: 'in_service', fields: ['salt', 'ph', 'baume', 'sg', 'fe', 'time'], ph: 4.4, fe: 1.1 },
    { id: 12, status: 'in_service', fields: ['sp', 'time'], sp: 450 }
  ];
  const PARAMS = {
    4: [{ key: 'acidPercent', min: 8, max: 20, unit: '%' }, { key: 'fe', min: 80, max: 140, critMax: 150, unit: 'g/L' }],
    9: [{ key: 'ph', min: 5.5, max: 7, unit: '' }, { key: 'fe', min: null, max: 0.5, unit: 'g/L' }],
    10: [{ key: 'ph', min: 4, max: 5, unit: '' }, { key: 'fe', min: null, max: 1, critMax: 5, unit: 'g/L' }, { key: 'baume', min: 15, max: 20, unit: '°Bé' }]
  };
  const window = Object.assign({
    KGCTrend: T,
    KGCSpecs: { paramsFor: id => PARAMS[id] || [] },
    KGCKettle: { _elements: [{ key: 'ni', min: 0.04, max: 0.06, crit: 0.1, unit: '%', dp: 3 }, { key: 'fe', min: 0, max: 0.03, crit: 0.05, unit: '%', dp: 3 }] }
  }, over || {});
  const ctx = { window, database, tanks, t: k => k, console, setTimeout: fn => fn && 0, setInterval: () => 0, Date, normalizeStatus: s => s };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'tankdata.js'), 'utf8'), ctx);
  return { K: window.KGCTank, tanks };
}
const local = n => { const d = new Date(); d.setDate(d.getDate() - n); const p = x => (x < 10 ? '0' : '') + x; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const log = (id, rows) => rows.reduce((a, r) => { a[id + '_' + local(r[0])] = Object.assign({ tankId: id, date: local(r[0]), ts: 1 }, r[1]); return a; }, {});

test('an acid addition resets the acid and leaves the iron history whole', () => {
  const { K } = setup({
    readings_log: log(4, [[12, { acidPercent: 10, fe: 100 }], [9, { acidPercent: 9, fe: 106 }], [6, { acidPercent: 8, fe: 112 }], [2, { acidPercent: 12, fe: 118 }]]),
    acid_additions: { a: { tankId: 4, date: local(4), tons: 2, before: 7.5, operator: 'x', ts: 5 } }
  });
  assert.equal(K.cycles(4, 'fe').length, 1);
  assert.equal(K.cycles(4, 'acidPercent').length, 2);
  assert.deepEqual(K.series(4, 'acidPercent').points.map(p => p.v), [10, 9, 8, 7.5, 12]);
  const e = K.events(4)[0];
  assert.equal(e.kind, 'acid'); assert.equal(e.qty, 2); assert.equal(e.unit, 't');
});

test('ammonia moves pH, peroxide moves iron, and neither breaks the other', () => {
  const { K } = setup({
    readings_log: log(10, [[10, { ph: 4.5, fe: 0.6 }], [8, { ph: 4.3, fe: 0.8 }], [5, { ph: 4.6, fe: 1.1 }], [1, { ph: 4.4, fe: 0.5 }]]),
    flux_treatments: { a: { ts: new Date().toISOString(), date: local(6), phBefore: 4.1, phAfter: 4.8, liters: 40 } },
    peroxide_treatments: { b: { ts: new Date().toISOString(), date: local(3), feBefore: 1.3, feAfter: 0.3, liters: 20 } }
  });
  assert.deepEqual(K.cycles(10, 'ph').map(c => c.points.map(p => p.v)), [[4.5, 4.3, 4.1], [4.8, 4.6, 4.4]]);
  assert.deepEqual(K.cycles(10, 'fe').map(c => c.points.map(p => p.v)), [[0.6, 0.8, 1.1, 1.3], [0.3, 0.5]]);
  // Baumé got no figure from the ammonia form, so the treatment does not appear there
  assert.equal(K.series(10, 'baume').resets.length, 0);
});

test('an older treatment without a date uses the day it was logged', () => {
  const { K } = setup({ flux_treatments: { a: { ts: new Date().toISOString(), phBefore: 4.1, phAfter: 4.8, liters: 40 } } });
  assert.equal(K.events(10)[0].date, local(0));
});

test('a renewal or a clean-out resets every reading of that bath only', () => {
  const { K } = setup({
    readings_log: Object.assign(log(10, [[9, { ph: 4.2, fe: 2 }], [1, { ph: 4.8, fe: 0.1 }]]), log(4, [[9, { fe: 100 }], [1, { fe: 110 }]])),
    renewals: { r: { tankId: 10, date: local(4), type: 'cleaning', ts: 3 } }
  });
  assert.equal(K.cycles(10, 'ph').length, 2);
  assert.equal(K.cycles(10, 'fe').length, 2);
  assert.equal(K.cycles(4, 'fe').length, 1);
});

test('a treatment card and its material log are one event, not two', () => {
  const card = { tankId: 10, reason: 'pH low', status: 'open', createdTs: 1, before: { at: local(3) + 'T08:00', readings: { ph: 4.1 } },
    action: { material: 'ammonia', actualQty: 40, actualUnit: 'L', at: local(3) + 'T10:00', by: 'y' } };
  const { K } = setup({
    flux_treatments: { a: { ts: new Date().toISOString(), date: local(3), phBefore: 4.1, phAfter: 4.8, liters: 40 } },
    actions: { c1: card, c2: Object.assign({}, card, { action: Object.assign({}, card.action, { material: 'water', at: local(2) + 'T10:00' }) }) }
  });
  const ev = K.events(10);
  assert.equal(ev.length, 2);
  assert.equal(ev.map(e => e.kind + ':' + e.card).join(' '), 'card:c2 ammonia:c1');
  // water on the flux tank is noted, but it is not a fresh charge
  assert.equal(K.cycles(10, 'fe').length, 0);
});

test('a card with no action yet is listed but moves nothing', () => {
  const { K } = setup({ actions: { c: { tankId: 10, reason: 'x', status: 'open', createdTs: 1, before: { at: local(1) + 'T08:00', readings: {} } } } });
  assert.equal(K.events(10)[0].kind, 'cardOpen');
  assert.equal(K.series(10, 'ph').resets.length, 0);
});

test('the zinc bath reads from its own analyses and limits', () => {
  const { K } = setup({ zinc_bath: { a: { date: local(60), ni: 0.05, fe: 0.02 }, b: { date: local(30), ni: 0.045, fe: 0.025 } } });
  assert.deepEqual(K.keys(12), ['ni', 'fe']);
  assert.deepEqual(K.series(12, 'ni').points.map(p => p.v), [0.05, 0.045]);
  assert.equal(K.current(12, 'ni'), 0.045);
  assert.equal(K.param(12, 'fe').min, null);
});

test('warnings: near limits only, soonest first, nothing stale and nothing out of service', () => {
  const falling = (id, key, from, step) => log(id, [14, 12, 10, 8, 6, 4, 2, 0].map((n, i) => [n, { [key]: +(from - step * i).toFixed(3) }]));
  let s = setup({ readings_log: Object.assign({}, falling(10, 'ph', 4.8, 0.1), falling(4, 'acidPercent', 14, 0.8)) });
  assert.deepEqual(Array.from(s.K.warnings(), f => [f.tankId, f.key]), [[4, 'acidPercent'], [10, 'ph']]);
  assert.equal(s.K.soonest(10).key, 'ph');
  s.tanks[2].status = 'out_of_service'; s.K.refresh();
  assert.deepEqual(Array.from(s.K.warnings(), f => f.tankId), [4]);
  s = setup({ readings_log: log(10, [40, 38, 36, 34, 32, 30].map((n, i) => [n, { ph: 4.8 - 0.1 * i }])) });
  assert.equal(s.K.warnings().length, 0);
});

test('compliance counts only the readings that have a limit', () => {
  const { K } = setup({ readings_log: log(10, [[3, { ph: 4.5, fe: 0.5 }], [2, { ph: 3.5, fe: 0.9, temp: 30 }], [1, { ph: 4.2, fe: 6 }]]) });
  const c = K.compliance(10, null, K.today() - 7, K.today());
  assert.deepEqual([c.n, c.good, c.warn, c.crit, c.pct], [6, 4, 1, 1, 67]);
});

test('figures are written the way the plant writes them', () => {
  const { K } = setup({});
  assert.equal(K.fmt(4.5, 'ph', 10), '4.5');
  assert.equal(K.fmt(4.35, 'ph', 10), '4.35');
  assert.equal(K.fmt(1.15, 'sg', 10), '1.150');
  assert.equal(K.fmt(118, 'fe', 4), '118');
  assert.equal(K.fmt(100, 'fe', 4), '100');
  assert.equal(K.fmt(2850, 'ec', 9), '2,850');
  assert.equal(K.fmt(null, 'ph', 10), '—');
  assert.equal(K.days(1), 'يوم واحد'); assert.equal(K.days(5), '5 أيام'); assert.equal(K.days(14), '14 يومًا');
});
