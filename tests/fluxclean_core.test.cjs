const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../fluxclean_core.js');
const near = (a, b, e) => assert.ok(Math.abs(a - b) < (e || 0.01), a + ' vs ' + b);
test('volume from depth', () => { near(C.volume(350), 27720); near(C.volume(160), 12672); assert.equal(C.volume(400), null); assert.equal(C.volume(0), null); });
test('kit reading at 1 in 1000 is g/L', () => { near(C.iron(2.4, 1000), 2.4); near(C.iron(5, 100), 0.5); assert.equal(C.iron(NaN, 1000), null); assert.ok(C.overRange(10)); });
test('separated iron', () => {
  const s = C.separated(3, 0.6, 12672); near(s.gL, 2.4); near(s.kg, 30.41); near(s.share, 0.8);
  assert.equal(C.separated(0.50, 0.55, 1000).gL, 0); assert.equal(C.separated(0.5, 2, 1000).error, 'reversed'); assert.equal(C.separated(1, null, 1000), null);
});
test('jar to tank', () => { const d = C.dose(1.5, 500, 12672); near(d.gm3, 3); near(d.grams, 38.02); near(d.solutionL, 38.02); assert.equal(C.dose(0, 500, 1), null); });
test('filtering time', () => { near(C.hours(12672, 4, 0.95), 9.49); near(C.hours(12672, 4, 1 - Math.exp(-1)), 3.168); });
