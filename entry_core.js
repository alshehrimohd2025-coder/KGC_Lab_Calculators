/* ============================================================
   Typed readings — reading what the engineer typed
   ------------------------------------------------------------
   Three jobs, all of them pure text and arithmetic so they can be tested
   without a page:

     number()  a figure as it is typed on an Arabic keyboard — ٤٫٨ , 4,8 ,
               1,250 — as one plain number.
     check()   is this figure possible for that reading, or is it the last
               one with its decimal point in the wrong place?
     parse()   "فلكس ph 4.8 حديد 1.2" as a bath and a list of readings.

   Nothing here decides what to do with the answer: the search box shows it
   for confirmation, and the forms ask before saving.
   ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KGCEntryCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* ---------------- figures ---------------- */

  const latinDigits = s => String(s == null ? '' : s)
    .replace(/[\u0660-\u0669]/g, c => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, c => String(c.charCodeAt(0) - 0x06F0));

  /* One typed figure in plain form. A comma (either keyboard's) is a decimal
     mark unless exactly three digits follow it, where it is a thousands mark:
     "4,8" is 4.8 and "1,250" is 1250. The Arabic decimal mark is always one. */
  function numText(s) {
    let x = latinDigits(s).replace(/[\s\u00A0\u200E\u200F\u066C]/g, '').replace(/\u066B/g, '.').replace(/[\u060C;]/g, ',').replace(/[\u2212\u2013]/g, '-');
    if (x.indexOf(',') !== -1) {
      if (x.indexOf('.') !== -1) x = x.replace(/,/g, '');
      else if (/^-?\d{1,3}(,\d{3})+$/.test(x) && !/^-?0,/.test(x)) x = x.replace(/,/g, '');
      else x = x.replace(/,(?=[^,]*$)/, '.').replace(/,/g, '');
    }
    return x;
  }
  /** The number, or NaN when the text is not one. Blank is NaN, never 0. */
  function number(s) {
    const x = numText(s);
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(x) ? Number(x) : NaN;
  }

  /* ---------------- is it possible ---------------- */

  /* What each reading can be at all, well outside any working range: past
     these the figure is a slip of the hand, not a bad bath. */
  const POSSIBLE = {
    ph: [0, 14], fe: [0, 350], acidPercent: [0, 38], baume: [0, 45], sg: [0.95, 1.6], conc: [0, 100],
    temp: [-5, 110], ec: [0, 200000], zn: [0, 350], salt: [0, 800], t: [0, 250], sp: [380, 600], level: [0, 400]
  };
  const near = (a, b) => b > 0 && Math.abs(a / b - 1) < 0.35;

  /** null when the figure is believable; else { kind, suggest } where kind is
      'impossible' or 'slip' and suggest the figure probably meant. */
  function check(key, v, last, p) {
    const lim = POSSIBLE[key];
    v = Number(v);
    if (!isFinite(v)) return { kind: 'impossible', suggest: null };
    const inside = x => !lim || (x >= lim[0] && x <= lim[1]);
    const usual = function (x) {
      if (last > 0) return near(x, last);
      if (!p) return false;
      const lo = p.min != null ? p.min * 0.6 : 0, hi = p.max != null ? p.max * 1.4 : Infinity;
      return x >= lo && x <= hi && hi !== Infinity;
    };
    const guess = function () {
      const c = [v / 10, v * 10, v / 100, v * 100, v / 1000].find(x => inside(x) && usual(x));
      return c == null ? null : Number(c.toPrecision(12));
    };
    if (v === 0) return null;                                 // "no reading" on this site, handled where it is saved
    if (!inside(v)) return { kind: 'impossible', suggest: guess(), lo: lim[0], hi: lim[1] };
    if (last > 0 && (v / last >= 7 || v / last <= 1 / 7)) {
      const g = guess();
      if (g != null) return { kind: 'slip', suggest: g };
    }
    return null;
  }

  /* ---------------- "flux ph 4.8" ---------------- */

  /** Letters written the several ways people type them, brought to one. */
  function fold(s) {
    return latinDigits(s).toLowerCase()
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/é/g, 'e');
  }
  /** Words and figures of a line, "ال" dropped and "ph4.8" pulled apart. */
  function words(s) {
    let x = fold(s)
      .replace(/(\d)\s*[\u066B]\s*(\d)/g, '$1.$2').replace(/\u066C/g, '')
      .replace(/(\d)[,\u060C](\d{3})(?![\d.])/g, (m, a, b, i, all) => (/(^|\D)0$/.test(all.slice(0, i + 1)) ? a + '.' + b : a + b))
      .replace(/(\d)[,\u060C](\d)/g, '$1.$2')
      .replace(/fl\s*-?\s*0*1\b/g, ' flux ')
      .replace(/[%°=:;\u061B\u060C,()\[\]\/\\|#]+/g, ' ')
      .replace(/([^\d\s.\-])(-?\d)/g, '$1 $2').replace(/(\d)([^\d\s.])/g, '$1 $2');
    return x.split(/\s+/).filter(Boolean).map(w => (/^ال.{2,}/.test(w) ? w.slice(2) : w));
  }
  const isNum = w => /^-?(\d+\.?\d*|\.\d+)$/.test(w);

  /* Longest name first, so "حمض موقت" is not read as the acid reading. */
  const TANK_NAMES = [
    [1, ['ازاله شحوم', 'تنظيف شحوم', 'شحوم', 'ديقريس', 'ديجريس', 'degreasing', 'degreaser', 'degrease']],
    [2, ['غسيل قبل حمض', 'غسيل اول', 'غسيل 1', 'رينس 1', 'رنس 1', 'rinsing before acid', 'rinse before acid', 'rinse 1']],
    [9, ['غسيل قبل فلكس', 'غسيل بعد حمض', 'غسيل ثاني', 'غسيل 2', 'رينس 2', 'رنس 2', 'rinsing 2', 'rinsing tank 2', 'rinse 2', 'rinse before flux']],
    [7, ['حمض تعريه', 'تعريه', 'ريباس', 'stripping acid', 'stripping', 'strip']],
    [8, ['حمض موقت', 'موقت', 'temporary acid', 'temporary', 'temp acid']],
    [3, ['حمض 1', 'اسيد 1', 'acid 1']], [4, ['حمض 2', 'اسيد 2', 'acid 2']],
    [5, ['حمض 3', 'اسيد 3', 'acid 3']], [6, ['حمض 4', 'اسيد 4', 'acid 4']],
    [10, ['فلكس', 'فلوكس', 'flux']],
    [11, ['دراينج', 'مجفف', 'تجفيف', 'درايير', 'drying', 'dryer']],
    [12, ['فرن زنك', 'حمام زنك', 'حوض زنك', 'فرن', 'kettle', 'zinc bath', 'zinc tank', 'zinc']]
  ];
  const PARAM_NAMES = [
    ['ph', ['ph', 'بي اتش', 'بي اش', 'باتش', 'حموضه']],
    ['fe', ['fe', 'حديد', 'iron']],
    ['acidPercent', ['نسبه حمض', 'تركيز حمض', 'حمض', 'اسيد', 'acid', 'hcl']],
    ['baume', ['بوميه', 'بومي', 'baume', 'be']],
    ['sg', ['كثافه نوعيه', 'كثافه', 'sg', 'density']],
    ['conc', ['تركيز', 'concentration', 'conc']],
    ['temp', ['درجه حراره', 'حراره', 'temperature', 'temp']],
    ['ec', ['توصيليه', 'موصليه', 'conductivity', 'ec']],
    ['zn', ['زنك', 'zn', 'zinc']],
    ['salt', ['املاح', 'ملح', 'salt']]
  ];
  const flat = list => list.reduce((a, x) => a.concat(x[1].map(n => ({ v: x[0], w: n.split(' ') }))), []).sort((a, b) => b.w.length - a.w.length || b.w.join('').length - a.w.join('').length);
  const TANKS = flat(TANK_NAMES), PARAMS = flat(PARAM_NAMES);
  const at = (ws, i, name) => name.every((w, j) => ws[i + j] === w);

  /** o.fields(tankId) lists the readings that tank takes. */
  function parse(text, o) {
    const ws = words(text), fields = (o && o.fields) || (() => null);
    const out = { tankId: null, pairs: [], bare: [], unknown: [] };
    const used = ws.map(() => false);

    // the bath: "حوض 10", else the longest name found anywhere in the line
    for (let i = 0; i < ws.length - 1 && out.tankId == null; i++) {
      if (/^(تانك|حوض|tank)$/.test(ws[i]) && /^\d{1,2}$/.test(ws[i + 1]) && +ws[i + 1] >= 1 && +ws[i + 1] <= 12) {
        out.tankId = +ws[i + 1]; used[i] = used[i + 1] = true;
      }
    }
    for (let k = 0; k < TANKS.length && out.tankId == null; k++) {
      for (let i = 0; i + TANKS[k].w.length <= ws.length; i++) {
        if (!at(ws, i, TANKS[k].w)) continue;
        out.tankId = TANKS[k].v;
        TANKS[k].w.forEach((w, j) => { used[i + j] = true; });
        break;
      }
    }
    ws.forEach((w, i) => { if (/^(تانك|حوض|tank|و|and)$/.test(w)) used[i] = true; });

    // then "name figure" pairs in whatever is left
    const own = out.tankId != null ? fields(out.tankId) : null;
    const key = function (k) {                       // the dryer and the kettle call their temperature by another name
      if (!own) return k;
      if (k === 'temp' && own.indexOf('temp') === -1) return own.indexOf('t') !== -1 ? 't' : own.indexOf('sp') !== -1 ? 'sp' : k;
      return k;
    };
    let pending = null;
    for (let i = 0; i < ws.length; i++) {
      if (used[i]) continue;
      if (isNum(ws[i])) {
        if (pending) out.pairs.push({ key: key(pending), v: Number(ws[i]) }); else out.bare.push(Number(ws[i]));
        pending = null;
        continue;
      }
      const hit = PARAMS.find(p => at(ws, i, p.w) && p.w.every((w, j) => !used[i + j]));
      if (hit) { pending = hit.v; i += hit.w.length - 1; }
      else { pending = null; out.unknown.push(ws[i]); }
    }
    if (pending) out.asked = key(pending);            // a reading was named and its figure is still to come
    return out;
  }

  return {
    latinDigits: latinDigits, numText: numText, number: number,
    POSSIBLE: POSSIBLE, check: check, fold: fold, words: words, parse: parse
  };
});
