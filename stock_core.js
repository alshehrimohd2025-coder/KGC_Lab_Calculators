/* ============================================================
   How long the stock lasts — the arithmetic
   ------------------------------------------------------------
   Two records say how fast a chemical goes: what was issued from the store
   and what was logged as added to a bath. They describe the same drums, so
   they are never added together; the higher of the two is the use, because
   the lower one is the one somebody forgot to fill in.
   ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KGCStockCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const WINDOW = 120;          // days of history the daily use is read from
  const MIN_SPAN = 14;         // a shorter record says nothing about a month
  const LEAD = 14;             // days an order takes, near enough
  const COVER = 60;            // days a purchase should last

  const dayNum = s => Math.round(Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000);
  const dateOf = d => new Date(d * 86400000).toISOString().slice(0, 10);

  function sum(list, from, to) {
    let n = 0, qty = 0, first = Infinity;
    (list || []).forEach(function (x) {
      const d = dayNum(x.date), q = Number(x.qty);
      if (!isFinite(d) || !(q > 0) || d < from || d > to) return;
      n++; qty += q; first = Math.min(first, d);
    });
    return { n: n, qty: qty, first: first };
  }

  /** Daily use from { moves, uses } — each a list of { date, qty } in one unit. */
  function usage(o, today) {
    const best = ['moves', 'uses'].map(function (k) {
      const s = sum(o[k], today - WINDOW + 1, today);
      const span = today - s.first + 1;
      return { from: k, n: s.n, qty: s.qty, span: span, rate: s.n >= 2 && span >= MIN_SPAN ? s.qty / span : 0 };
    }).sort((a, b) => b.rate - a.rate)[0];
    return best.rate > 0 ? best : null;
  }

  /** Round an order up to a figure one would actually write: 1,284 → 1,300. */
  function roundUp(q) {
    if (!(q > 0)) return 0;
    const step = q > 5000 ? 500 : q > 1000 ? 100 : q > 200 ? 50 : 10;
    return Math.ceil(q / step) * step;
  }

  /** state: 'below' the minimum, 'soon' (inside the time an order takes), 'ok', 'unknown'. */
  function runway(item, use, today) {
    const qty = Number(item.qty) || 0, min = Number(item.min) || 0;
    const out = { qty: qty, min: min, rate: use ? use.rate : null, order: 0 };
    if (use) {
      out.toMin = min > 0 ? Math.max(0, Math.floor((qty - min) / use.rate)) : null;
      out.toEmpty = Math.floor(qty / use.rate);
      out.limitDate = dateOf(today + (out.toMin != null ? out.toMin : out.toEmpty));
      out.order = roundUp(use.rate * (LEAD + COVER) + min - qty);
    }
    const left = out.toMin != null ? out.toMin : out.toEmpty;
    out.state = qty <= min && (min > 0 || use) ? 'below' : !use ? 'unknown' : left <= LEAD ? 'soon' : 'ok';
    if (out.state === 'below' && !out.order) out.order = roundUp(min * 2 - qty);
    return out;
  }

  /** What the baths took and the store never issued, since the store was last counted. */
  function gap(o, since, today) {
    const u = sum(o.uses, dayNum(since), today), m = sum(o.moves, dayNum(since), today);
    const g = u.qty - m.qty;
    return u.n && g > Math.max(1, u.qty * 0.1) ? { used: u.qty, issued: m.qty, gap: g, n: u.n } : null;
  }

  return { WINDOW: WINDOW, LEAD: LEAD, COVER: COVER, dayNum: dayNum, dateOf: dateOf, usage: usage, runway: runway, gap: gap, roundUp: roundUp };
});
