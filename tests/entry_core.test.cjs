const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../entry_core.js');

const FIELDS = { 1: ['conc', 'sg', 'temp', 'time'], 4: ['acidPercent', 'fe', 'baume', 'sg', 'time'], 10: ['salt', 'ph', 'baume', 'sg', 'fe', 'time'], 11: ['t'], 12: ['sp', 'time'] };
const parse = s => E.parse(s, { fields: id => FIELDS[id] || null });

test('a figure typed on an Arabic keyboard is the same figure', () => {
  assert.equal(E.number('٤٫٨٩'), 4.89);
  assert.equal(E.number('٤,٨'), 4.8);
  assert.equal(E.number('4،8'), 4.8);
  assert.equal(E.number('۱۲۵'), 125);
  assert.equal(E.number(' 1,250 '), 1250);
  assert.equal(E.number('١٬٢٥٠'), 1250);
  assert.equal(E.number('1,250.5'), 1250.5);
  assert.equal(E.number('0,125'), 0.125);
  assert.equal(E.number('-3.5'), -3.5);
  assert.equal(E.number('.5'), 0.5);
});

test('blank and half-typed text is not a number, and never 0', () => {
  ['', ' ', null, undefined, '-', '.', '4.8.1', 'abc', '4a'].forEach(s => assert.ok(Number.isNaN(E.number(s)), JSON.stringify(s)));
});

test('impossible figures and slipped decimal points are caught, ordinary change is not', () => {
  assert.equal(E.check('ph', 4.6, 4.5), null);
  assert.deepEqual(E.check('ph', 46, 4.5), { kind: 'impossible', suggest: 4.6, lo: 0, hi: 14 });
  assert.equal(E.check('sg', 1150, 1.14).suggest, 1.15);
  assert.equal(E.check('sg', 1150, null, { min: 1.13, max: 1.18 }).suggest, 1.15);
  assert.deepEqual(E.check('fe', 9.6, 98), { kind: 'slip', suggest: 96 });
  // fresh acid after a renewal: iron really is a tenth of what it was, so it is only a question
  assert.equal(E.check('fe', 12, 118).kind, 'slip');
  assert.equal(E.check('fe', 40, 118), null);
  assert.equal(E.check('fe', 0.5, 0.05).kind, 'slip');
  assert.equal(E.check('ec', 2400, 900), null);
  assert.equal(E.check('ph', 0, 4.5), null);
});

test('a bath and several readings on one line', () => {
  assert.deepEqual(parse('فلكس ph 4.8 حديد 1.2'), { tankId: 10, pairs: [{ key: 'ph', v: 4.8 }, { key: 'fe', v: 1.2 }], bare: [], unknown: [] });
  assert.deepEqual(parse('الفلكس PH٤٫٨').pairs, [{ key: 'ph', v: 4.8 }]);
  assert.deepEqual(parse('flux ph4.8 fe=1.2 baume 17').pairs, [{ key: 'ph', v: 4.8 }, { key: 'fe', v: 1.2 }, { key: 'baume', v: 17 }]);
  assert.deepEqual(parse('FL-01 salt 480'), { tankId: 10, pairs: [{ key: 'salt', v: 480 }], bare: [], unknown: [] });
});

test('"acid 2" is the bath and "acid 12.5" after it is the reading', () => {
  const a = parse('حمض 2 حمض 12.5 حديد 118');
  assert.equal(a.tankId, 4);
  assert.deepEqual(a.pairs, [{ key: 'acidPercent', v: 12.5 }, { key: 'fe', v: 118 }]);
  assert.equal(parse('الحمض المؤقت حديد 90').tankId, 8);
  assert.equal(parse('حوض 4 حديد 118').tankId, 4);
  assert.equal(parse('تانك غسيل 2 ph 6.1').tankId, 9);
  assert.equal(parse('تانك غسيل قبل الحمض ph 6.1').tankId, 2);
});

test('temperature goes to the field that bath uses for it', () => {
  assert.deepEqual(parse('المجفف حرارة 115').pairs, [{ key: 't', v: 115 }]);
  assert.deepEqual(parse('فرن الزنك حراره 451').pairs, [{ key: 'sp', v: 451 }]);
  assert.deepEqual(parse('شحوم حرارة 35').pairs, [{ key: 'temp', v: 35 }]);
});

test('a bare figure, a missing bath and an unfinished line are reported, not guessed', () => {
  assert.deepEqual(parse('فلكس 4.8').bare, [4.8]);
  const p = parse('ph 4.8');
  assert.equal(p.tankId, null); assert.deepEqual(p.pairs, [{ key: 'ph', v: 4.8 }]);
  assert.equal(parse('فلكس حديد').asked, 'fe');
  assert.deepEqual(parse('التقرير الاسبوعي'), { tankId: null, pairs: [], bare: [], unknown: ['تقرير', 'اسبوعي'] });
  assert.equal(parse('توصيليه 1,250').pairs[0].v, 1250);
  assert.equal(parse('حديد 0,125').pairs[0].v, 0.125);
});
