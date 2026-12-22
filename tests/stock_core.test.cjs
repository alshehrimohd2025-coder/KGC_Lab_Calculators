const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../stock_core.js');
const T0 = S.dayNum('2026-12-22'), d = n => S.dateOf(T0 - n);

test('use is the higher of the two records, never their sum', () => {
  const u = S.usage({ moves: [{ date: d(59), qty: 100 }, { date: d(30), qty: 100 }], uses: [{ date: d(59), qty: 150 }, { date: d(29), qty: 150 }] }, T0);
  assert.equal(u.from, 'uses'); assert.equal(u.rate, 5);
});
test('one record, or a week of them, is not a rate', () => {
  assert.equal(S.usage({ moves: [{ date: d(50), qty: 100 }], uses: [] }, T0), null);
  assert.equal(S.usage({ moves: [{ date: d(5), qty: 100 }, { date: d(2), qty: 50 }], uses: [] }, T0), null);
  assert.equal(S.usage({}, T0), null);
});
test('runway counts to the minimum, then to empty, and sizes the order', () => {
  const u = { rate: 10 };
  const r = S.runway({ qty: 1500, min: 1000 }, u, T0);
  assert.deepEqual([r.toMin, r.toEmpty, r.state, r.limitDate], [50, 150, 'ok', '2027-02-10']);
  assert.equal(r.order, 250);                              // 74 days × 10 + 1000 − 1500 = 240 → 250
  assert.equal(S.runway({ qty: 1100, min: 1000 }, u, T0).state, 'soon');
  assert.equal(S.runway({ qty: 900, min: 1000 }, u, T0).state, 'below');
  assert.equal(S.runway({ qty: 900, min: 1000 }, null, T0).order, 1100);
  assert.equal(S.runway({ qty: 500, min: 0 }, null, T0).state, 'unknown');
});
test('gap: what the baths took and the store never issued', () => {
  const o = { uses: [{ date: d(20), qty: 60 }, { date: d(5), qty: 60 }, { date: d(90), qty: 500 }], moves: [{ date: d(5), qty: 60 }] };
  assert.equal(S.gap(o, d(43), T0).gap, 60);
  assert.equal(S.gap({ uses: o.uses.slice(0, 2), moves: [{ date: d(4), qty: 115 }] }, d(43), T0), null);
});
