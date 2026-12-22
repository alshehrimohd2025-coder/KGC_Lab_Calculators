/* ============================================================
   Entering a reading — on any keyboard, and only a possible one
   ------------------------------------------------------------
   1. Number boxes take Arabic figures. A browser's number box throws away
      ٤٫٨ without a word, and reads 4,8 as 48. Both are put right as they are
      typed, in every form on the site, without touching the forms.
   2. Before a reading is saved, a figure that cannot be true (pH 46) or that
      is the last one with its decimal point moved (iron 9.6 after 98) is
      asked about, with the figure probably meant. Ordinary change, however
      large, is never questioned here.

   The rules themselves are in entry_core.js.
   ============================================================ */
(function () {
  'use strict';
  const C = window.KGCEntryCore;
  if (!C) return;

  /* ---------------- figures as typed ---------------- */

  const FOREIGN = /[\u0660-\u0669\u06F0-\u06F9\u066B\u066C\u060C,]/;
  const isBox = el => el && el.tagName === 'INPUT' && el.type === 'number' && !el.readOnly && !el.disabled;
  const commaTyped = new WeakSet();
  const put = text => document.execCommand('insertText', false, text);

  document.addEventListener('beforeinput', function (e) {
    if (!isBox(e.target) || !e.cancelable || !e.data || !FOREIGN.test(e.data)) return;
    e.preventDefault();
    if (e.data.length > 1) { put(C.numText(e.data)); return; }         // a whole figure at once
    if (/[,\u060C]/.test(e.data)) commaTyped.add(e.target);
    put(/[\u066B,\u060C]/.test(e.data) ? '.' : C.latinDigits(e.data).replace(/\u066C/g, ''));
  }, true);

  document.addEventListener('paste', function (e) {
    if (!isBox(e.target)) return;
    const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
    if (!FOREIGN.test(text)) return;
    e.preventDefault();
    put(C.numText(text));
  }, true);

  /* A typed comma shows as a decimal point at once. If exactly three digits
     followed it, it was a thousands mark (1,250 kg) unless the box is for
     specific gravity, where 1,150 is 1.150. */
  function settle(el) {
    if (!isBox(el) || !commaTyped.has(el)) return;
    commaTyped.delete(el);
    const v = String(el.value), density = Array.from(el.attributes).some(a => a.value === 'sg' || /(^|-)sg$/.test(a.value)) || /\.\d{3}$/.test(el.step || '');
    if (/^[1-9]\d{0,2}\.\d{3}$/.test(v) && !density) {
      el.value = v.replace('.', '');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  // capture phase: runs before the form's own handler reads the box
  document.addEventListener('change', e => settle(e.target), true);
  document.addEventListener('blur', e => settle(e.target), true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter') settle(e.target); }, true);

  /* ---------------- is it possible ---------------- */

  /** The bath's last reading of this kind since it was last changed. */
  function lastReading(tankId, key) {
    const T = window.KGCTank;
    if (!T) return null;
    const pts = T.currentCycle(tankId, key).points;
    return pts.length ? pts[pts.length - 1] : null;
  }
  /** null, or { kind, suggest, last, text } for a figure worth asking about. */
  function question(tankId, key, v) {
    const T = window.KGCTank, last = lastReading(tankId, key);
    const c = C.check(key, v, last ? last.v : null, T ? T.param(tankId, key) : null);
    if (!c) return null;
    const f = x => (T ? T.fmt(x, key, tankId) : String(x));
    const name = T ? T.label(tankId, key) : key;
    let text = c.kind === 'impossible'
      ? t('eg.impossible', { p: name, v: v, a: c.lo, b: c.hi })
      : t('eg.slip', { p: name, v: v, l: f(last.v), d: last.date });
    if (c.suggest != null) text += '\n' + t('eg.meant', { v: c.suggest });
    return Object.assign(c, { last: last, text: text });
  }
  /** Ask about every doubtful figure in { key: value }. True to go ahead. */
  function confirmReadings(tankId, vals) {
    return Object.keys(vals || {}).every(function (k) {
      const q = question(tankId, k, vals[k]);
      return !q || confirm(q.text + '\n\n' + t('eg.save', { v: vals[k] }));
    });
  }

  window.KGCEntry = { question: question, confirmReadings: confirmReadings, lastReading: lastReading };
})();
