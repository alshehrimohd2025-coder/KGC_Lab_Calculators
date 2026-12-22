'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../trend_core.js');

const D0 = T.dayNum('2026-11-01');
const date = off => T.dateOf(D0 + off);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);
const FLUX_PH = { key: 'ph', min: 4, max: 5 };
const ACID_FE = { key: 'fe', min: 80, max: 140, critMax: 150 };

test('day numbers survive the round trip and weeks start on Sunday', () => {
  assert.equal(T.dateOf(T.dayNum('2026-12-22')), '2026-12-22');
  assert.equal(T.dayNum('2026-12-23') - T.dayNum('2026-12-22'), 1);
  assert.equal(T.dateOf(T.weekStart(T.dayNum('2026-12-22'))), '2026-12-20');   // Tuesday -> Sunday
  assert.equal(T.dateOf(T.weekStart(T.dayNum('2026-12-20'))), '2026-12-20');
  assert.equal(T.dateOf(T.weekStart(T.dayNum('2026-12-19'))), '2026-12-13');
  assert.ok(Number.isNaN(T.dayNum('')));
});

test('a treatment form adds its before and after figures, and the same figure in the log is not counted twice', () => {
  const s = T.buildSeries(
    [{ date: date(0), v: 4.6 }, { date: date(4), v: 4.8 }, { date: date(6), v: 4.7 }],
    [{ date: date(4), type: 'ammonia', before: 4.1, after: 4.8 }]);
  assert.deepEqual(s.points.map(p => p.v), [4.6, 4.1, 4.8, 4.7]);
  assert.equal(s.resets.length, 1);
  const c = T.cycles(s.points, s.resets);
  assert.deepEqual(c.map(x => x.points.map(p => p.v)), [[4.6, 4.1], [4.8, 4.7]]);
});

test('a same-day reading goes with the figure it is closer to; without figures it describes the new bath', () => {
  let s = T.buildSeries([{ date: date(4), v: 4.15 }], [{ date: date(4), type: 'ammonia', before: 4.1, after: 4.8 }]);
  let c = T.cycles(s.points, s.resets);
  assert.deepEqual(c.map(x => x.points.map(p => p.v)), [[4.15, 4.1], [4.8]]);
  s = T.buildSeries([{ date: date(3), v: 130 }, { date: date(4), v: 5 }], [{ date: date(4), type: 'renewal' }]);
  c = T.cycles(s.points, s.resets);
  assert.deepEqual(c.map(x => x.points.map(p => p.v)), [[130], [5]]);
});

test('blank, missing and zero values are not readings', () => {
  const s = T.buildSeries([{ date: date(0), v: 0 }, { date: date(1), v: null }, { date: date(2), v: '' }, { date: date(3), v: 'x' }, { date: 'bad', v: 4 }, { date: date(4), v: 4.2 }],
    [{ date: date(5), before: 0, after: null, type: 'ammonia' }]);
  assert.deepEqual(s.points.map(p => p.v), [4.2]);
  assert.equal(s.resets.length, 1);
});

test('steady fall inside one cycle: days to the lower limit', () => {
  // 4.80 falling 0.05 a day, read every 2 days for 10 days; last = 4.30
  const rows = [0, 2, 4, 6, 8, 10].map(x => ({ date: date(x), v: 4.8 - 0.05 * x }));
  const s = T.buildSeries(rows, []);
  const f = T.forecast({ points: s.points, resets: s.resets, param: FLUX_PH, rule: T.JUMP.flux.ph, today: D0 + 10 });
  assert.equal(f.state, 'ahead');
  assert.equal(f.source, 'cycle');
  near(f.slope, -0.05, 1e-6);
  near(f.days, 6, 0.01);
  assert.equal(f.limit, 4); assert.equal(f.kind, 'min');
  assert.equal(f.date, date(16));
  assert.equal(f.tier, 'good');
});

test('days are counted from today, not from the last reading, and a limit already passed says so', () => {
  const rows = [0, 2, 4, 6, 8, 10].map(x => ({ date: date(x), v: 4.8 - 0.05 * x }));
  const s = T.buildSeries(rows, []);
  let f = T.forecast({ points: s.points, resets: [], param: FLUX_PH, today: D0 + 13 });
  near(f.days, 3, 0.01); assert.equal(f.age, 3); near(f.now, 4.15, 1e-6);
  f = T.forecast({ points: s.points, resets: [], param: FLUX_PH, today: D0 + 20 });
  assert.equal(f.state, 'ahead'); assert.equal(f.due, true); assert.ok(f.days < 0);
});

test('one mistyped reading does not swing the forecast', () => {
  const rows = [0, 2, 4, 6, 8, 10, 12].map(x => ({ date: date(x), v: 90 + 3 * x }));
  rows[3].v = 9.6;      // 96 typed as 9.6
  const s = T.buildSeries(rows, []);
  // no jump rule here, so the slip stays inside the cycle and only the median protects the rate
  const f = T.forecast({ points: s.points, resets: [], param: ACID_FE, today: D0 + 12 });
  near(f.slope, 3, 0.35);
  assert.equal(f.kind, 'max');
});

test('a reading on the day of an addition lands on the right side of it', () => {
  // only the figure before the acid went in is known: 12.1 was clearly taken after
  const top = [{ date: date(4), ts: 1, before: 8.4, reset: true }];
  let s = T.buildSeries([{ date: date(4), v: 12.1 }], top);
  assert.deepEqual(s.points.map(p => p.v), [8.4, 12.1]);
  assert.ok(s.points[1].d > s.resets[0].d);
  // ...and 8.5 is the same bath measured again before it
  s = T.buildSeries([{ date: date(4), v: 8.5 }], top);
  assert.ok(s.points.every(p => p.d < s.resets[0].d));
});

test('a slip between two agreeing readings is marked and left out; a real fall is not', () => {
  const rows = [0, 2, 4, 6, 8, 10, 12].map(x => ({ date: date(x), v: 90 + 3 * x }));
  rows[3].v = 9.6;
  const s = T.buildSeries(rows, []);
  const c = T.cycles(s.points, [], T.JUMP.acid.fe);
  assert.equal(c.length, 1);
  assert.deepEqual(s.points.filter(p => p.odd).map(p => p.v), [9.6]);
  near(T.rateOf(c).slope, 3, 1e-6);
  // renewed bath: the fall stays down, so it is a new cycle and nothing is marked
  const r = T.buildSeries([120, 126, 30, 34, 38].map((v, i) => ({ date: date(i * 3), v })), []);
  assert.equal(T.cycles(r.points, [], T.JUMP.acid.fe).length, 2);
  assert.equal(r.points.some(p => p.odd), false);
});

test('iron cannot climb 98 g/L in three days: the old figure was wrong, so a new cycle starts', () => {
  const s = T.buildSeries([[0, 40], [3, 42], [6, 140], [9, 143], [12, 146]].map(([x, v]) => ({ date: date(x), v })), []);
  const c = T.cycles(s.points, [], T.JUMP.acid.fe);
  assert.deepEqual(c.map(x => x.points.length), [2, 3]);
});

test('a young cycle uses the usual rate of the earlier ones, and says so', () => {
  const rows = [], events = [];
  // four cycles of 8 days, falling 0.09 a day from 4.8, treated on day 8, 16, 24, 32
  for (let c = 0; c < 4; c++) for (const x of [1, 4, 7]) rows.push({ date: date(c * 8 + x), v: +(4.8 - 0.09 * x).toFixed(3) });
  for (let c = 1; c <= 4; c++) events.push({ date: date(c * 8), type: 'ammonia', before: +(4.8 - 0.09 * 8).toFixed(3), after: 4.8 });
  const s = T.buildSeries(rows, events);
  const f = T.forecast({ points: s.points, resets: s.resets, param: FLUX_PH, rule: T.JUMP.flux.ph, today: D0 + 32 });
  assert.equal(f.source, 'history');
  assert.ok(f.cycles >= 4);
  assert.equal(f.last, 4.8);
  near(f.slope, -0.09, 0.005);
  near(f.days, 0.8 / 0.09, 1);
  assert.equal(f.since, date(32));
});

test('a jump nobody logged still ends the cycle', () => {
  const rows = [0, 3, 6, 9, 12, 15].map(x => ({ date: date(x), v: 100 + 3 * x })).concat([18, 21, 24, 27, 30].map(x => ({ date: date(x), v: 20 + 3 * (x - 18) })));
  const s = T.buildSeries(rows, []);
  const c = T.cycles(s.points, s.resets, T.JUMP.acid.fe);
  assert.equal(c.length, 2);
  assert.equal(c[1].inferred, true);
  const f = T.forecast({ points: s.points, resets: [], param: ACID_FE, rule: T.JUMP.acid.fe, lowOk: true, today: D0 + 30 });
  near(f.slope, 3, 1e-6);
  assert.equal(f.inferred, true);
  near(f.days, (140 - 56) / 3, 0.01);
});

test('readings that move both ways are steady, not a trend', () => {
  const v = [4.5, 4.4, 4.55, 4.42, 4.53, 4.41, 4.52];
  const s = T.buildSeries(v.map((x, i) => ({ date: date(i * 2), v: x })), []);
  assert.equal(T.forecast({ points: s.points, resets: [], param: FLUX_PH, today: D0 + 12 }).state, 'steady');
});

test('too few readings stay quiet', () => {
  const s = T.buildSeries([{ date: date(0), v: 4.5 }, { date: date(3), v: 4.3 }], []);
  assert.equal(T.forecast({ points: s.points, resets: [], param: FLUX_PH, today: D0 + 3 }).state, 'insufficient');
  assert.equal(T.forecast({ points: [], resets: [], param: FLUX_PH, today: D0 }).state, 'none');
});

test('a bath changed after its last reading is unmeasured, not forecast', () => {
  const rows = [0, 2, 4, 6, 8, 10].map(x => ({ date: date(x), v: 90 + 4 * x }));
  const s = T.buildSeries(rows, [{ date: date(12), type: 'renewal' }]);
  const f = T.forecast({ points: s.points, resets: s.resets, param: ACID_FE, today: D0 + 13 });
  assert.equal(f.state, 'unmeasured');
  assert.equal(f.since, date(12));
});

test('past the operating limit, the critical one is next; past both, it is out', () => {
  const up = (a, b) => [0, 2, 4, 6, 8, 10].map(x => ({ date: date(x), v: a + b * x }));
  let f = T.forecast({ points: T.buildSeries(up(135, 1), []).points, resets: [], param: ACID_FE, today: D0 + 10 });
  assert.equal(f.tier, 'warn'); assert.equal(f.kind, 'critMax'); near(f.days, 5, 0.01);
  f = T.forecast({ points: T.buildSeries(up(150, 1), []).points, resets: [], param: ACID_FE, today: D0 + 10 });
  assert.equal(f.state, 'out');
  // iron rising out of the "fresh acid" side heads for the upper limit, not the lower one
  f = T.forecast({ points: T.buildSeries(up(20, 3), []).points, resets: [], param: ACID_FE, lowOk: true, today: D0 + 10 });
  assert.equal(f.state, 'ahead'); assert.equal(f.kind, 'max'); assert.equal(f.tier, 'warn');
  // rinse water climbing back to its range is recovering, not heading for the far side
  f = T.forecast({ points: T.buildSeries(up(3, 0.2), []).points, resets: [], param: { key: 'ph', min: 5.5, max: 7 }, today: D0 + 10 });
  assert.equal(f.state, 'back'); assert.equal(f.limit, 5.5); near(f.days, 2.5, 0.01);
});

test('far limits are marked far, and movement away from every limit is not a warning', () => {
  const s = T.buildSeries([0, 5, 10, 15, 20, 25].map(x => ({ date: date(x), v: 82 + 0.4 * x })), []);
  assert.equal(T.forecast({ points: s.points, resets: [], param: ACID_FE, today: D0 + 25 }).state, 'far');
  const d = T.buildSeries([0, 2, 4, 6, 8, 10].map(x => ({ date: date(x), v: 0.9 - 0.05 * x })), []);
  assert.equal(T.forecast({ points: d.points, resets: [], param: { key: 'fe', max: 1, critMax: 5 }, today: D0 + 10 }).state, 'away');
});

test('the range around the estimate brackets it and widens with scatter', () => {
  const noisy = [0, 2, 4, 6, 8, 10, 12, 14].map((x, i) => ({ date: date(x), v: 90 + 2 * x + (i % 2 ? 5 : -5) }));
  const f = T.forecast({ points: T.buildSeries(noisy, []).points, resets: [], param: ACID_FE, today: D0 + 14 });
  assert.equal(f.state, 'ahead');
  assert.ok(f.early <= f.days && f.days <= f.late, `${f.early} <= ${f.days} <= ${f.late}`);
  assert.ok(f.late - f.early > 1);
});

test('tiers agree with the limits engine on every edge', () => {
  assert.equal(T.tierOf(140, ACID_FE), 'good');
  assert.equal(T.tierOf(140.1, ACID_FE), 'warn');
  assert.equal(T.tierOf(150, ACID_FE), 'crit');
  assert.equal(T.tierOf(79.9, ACID_FE), 'warn');
  assert.equal(T.tierOf(0, ACID_FE), 'none');
  assert.equal(T.tierOf(null, ACID_FE), 'none');
  assert.equal(T.tierOf(5, { unavailable: true, max: 1 }), 'na');
  assert.equal(T.tierOf(5, null), 'free');
});

test('compliance counts only judged readings inside the window', () => {
  const s = T.buildSeries([[0, 4.5], [1, 3.9], [2, 5.2], [3, 4.0], [9, 3.0]].map(([x, v]) => ({ date: date(x), v })), []);
  assert.deepEqual(T.compliance(s.points, FLUX_PH, D0, D0 + 3), { n: 4, good: 2, warn: 2, crit: 0, pct: 50 });
  assert.equal(T.compliance(s.points, FLUX_PH, D0 + 20, D0 + 30).pct, null);
});
