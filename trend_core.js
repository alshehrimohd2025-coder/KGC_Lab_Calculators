/* ============================================================
   Trend engine — where a reading is heading, and when it gets there
   ------------------------------------------------------------
   Pure arithmetic: no page, no database. tankdata.js feeds it the
   readings log and the events that change a bath; the tank profile,
   the line map and the early-warning list all read the answer here,
   so they can never disagree.

   How the forecast is made, in plain words:
     1. A treatment or a fresh charge resets the reading, so the log is
        cut into cycles at each one. A slope drawn across a reset would
        average the fall with the correction and mean nothing.
     2. Inside a cycle the rate is the weighted median of the slope
        between every pair of readings (Theil–Sen). One mistyped or odd
        reading cannot swing it, unlike a least-squares line.
     3. When the current cycle is too young to have a rate of its own,
        the usual rate of the earlier cycles is used, and the result says
        so. With neither, it stays quiet instead of guessing.
     4. Days left = distance from the last reading to the next limit,
        divided by that rate. The middle half of the pair slopes gives the
        "between … and … days" around it.

   A reading of 0 counts as "no reading", as everywhere else on the site.
   ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KGCTrend = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const DAY = 86400000;
  const HORIZON = 60;            // days; further out than this is not worth a number
  const OWN = { points: 5, span: 7 };      // the current cycle speaks for itself from here
  const YOUNG = { points: 4, span: 5 };    // ...or, with no history, from here (rough)
  const LEARN = { pairs: 4, cycles: 2 };   // needed before earlier cycles are believed
  const PAST_CYCLES = 12;        // older cycles describe an older plant

  /** Whole day number for 'YYYY-MM-DD', the same in every time zone. */
  function dayNum(date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ''));
    return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY) : NaN;
  }
  const dateOf = n => new Date(Math.floor(n) * DAY).toISOString().slice(0, 10);

  const isReading = v => v !== null && v !== '' && v !== undefined && isFinite(Number(v)) && Number(v) !== 0;

  /* ---------------- building one parameter's history ---------------- */

  /* The log holds one row per tank per day; a treatment form adds the value
     just before and just after it. Within a day the order matters — a reading
     that matches the "after" figure belongs to the new cycle — so each point
     carries a fraction of the day. */
  function buildSeries(rows, events) {
    const byDay = {};
    (events || []).forEach(function (e) {
      const d = dayNum(e.date);
      if (!isFinite(d)) return;
      (byDay[d] = byDay[d] || []).push(e);
    });
    const points = [], resets = [];
    Object.keys(byDay).forEach(function (k) {
      const d = Number(k), list = byDay[k].slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
      list.forEach(function (e, i) {
        const at = d + (i + 0.5) / list.length, step = 0.2 / list.length;
        e = Object.assign({}, e, { d: at });
        if (isReading(e.before)) points.push({ d: at - step, v: Number(e.before), date: e.date, src: 'before' });
        if (isReading(e.after)) points.push({ d: at + step, v: Number(e.after), date: e.date, src: 'after' });
        if (e.reset !== false) resets.push({ d: at, date: e.date, type: e.type });
      });
    });
    (rows || []).forEach(function (r) {
      const d = dayNum(r.date);
      if (!isFinite(d) || !isReading(r.v)) return;
      const v = Number(r.v), day = byDay[d];
      let at = d + 0.5;
      if (day && day.some(e => e.reset !== false || isReading(e.before) || isReading(e.after))) {
        // a figure already carried by the treatment form is the same measurement
        const known = day.reduce((a, e) => a.concat(isReading(e.before) ? [{ v: Number(e.before), side: -1 }] : [],
          isReading(e.after) ? [{ v: Number(e.after), side: 1 }] : []), []);
        if (known.some(x => Math.abs(x.v - v) < 1e-9)) return;
        // otherwise it goes with whichever figure it sits closer to. Given only one
        // of the two, a reading well away from it was taken on the other side; given
        // neither, it describes the bath as it was left
        let side = 1;
        if (known.length) {
          const c = known.slice().sort((a, b) => Math.abs(a.v - v) - Math.abs(b.v - v))[0];
          const both = known.some(x => x.side !== c.side);
          side = both || Math.abs(c.v - v) <= Math.abs(c.v) * 0.05 ? c.side : -c.side;
        }
        at = d + (side > 0 ? 0.95 : 0.05);
      }
      points.push({ d: at, v: v, date: r.date, src: 'log' });
    });
    points.sort((a, b) => a.d - b.d);
    resets.sort((a, b) => a.d - b.d);
    return { points: points, resets: resets };
  }

  /* A jump nobody logged still ends a cycle: iron does not fall by a third on
     its own, and acid does not get stronger. `dir` is the direction of the
     correction, `abs`/`rel` how large it has to be; both must be passed.
     `perDay` is the fastest the reading can really move: anything quicker is a
     wrong figure being put right, not chemistry. */
  const JUMP = {
    acid: { fe: { dir: -1, abs: 25, rel: 0.3, perDay: 15 }, acidPercent: { dir: 1, abs: 2.5, rel: 0.2 }, zn: { dir: -1, abs: 20, rel: 0.3 } },
    flux: { ph: { dir: 1, abs: 0.35, rel: 0 }, fe: { dir: -1, abs: 0.5, rel: 0.35 }, baume: { dir: 1, abs: 1.5, rel: 0.05 },
            salt: { dir: 1, abs: 40, rel: 0.08 }, sg: { dir: 1, abs: 0.012, rel: 0 } },
    rinse: { ph: { dir: 1, abs: 1, rel: 0 }, fe: { dir: -1, abs: 0.3, rel: 0.5 }, ec: { dir: -1, abs: 400, rel: 0.35 } },
    degrease: { conc: { dir: 1, abs: 2, rel: 0.15 }, sg: { dir: 1, abs: 0.01, rel: 0 } }
  };
  function isJump(prev, p, rule) {
    if (!rule) return false;
    if (rule.perDay && Math.abs(p.v - prev.v) / Math.max(1, p.d - prev.d) > rule.perDay) return true;
    const step = (p.v - prev.v) * rule.dir;
    return step >= rule.abs && step >= Math.abs(prev.v) * rule.rel;
  }
  /* One reading far from both neighbours while the neighbours agree: 96 typed
     as 9.6. It stays in the record and on the chart, marked, and is left out
     of the rate. */
  function isSpike(list, i, rule) {
    if (!rule || i < 1 || i > list.length - 2) return false;
    const a = list[i - 1].v, b = list[i].v, c = list[i + 1].v;
    const size = Math.max(rule.abs, Math.abs(a) * rule.rel);
    return Math.abs(b - a) >= size && Math.abs(c - b) >= size * 0.8 && (b - a) * (c - b) < 0 && Math.abs(c - a) < 0.5 * Math.abs(b - a);
  }

  /** Cut the points into cycles at every reset, logged or evident. */
  function cycles(points, resets, rule) {
    const logged = [], rs = resets || [];
    let cur = { from: null, inferred: false, points: [] }, ri = 0;
    (points || []).forEach(function (p) {
      let from = null;
      while (ri < rs.length && rs[ri].d <= p.d) { from = rs[ri].d; ri++; }
      if (from !== null) { if (cur.points.length) logged.push(cur); cur = { from: from, inferred: false, points: [] }; }
      cur.points.push(p);
    });
    // a reset after the last reading: a new cycle nobody has measured yet
    if (ri < rs.length) { if (cur.points.length) logged.push(cur); cur = { from: rs[rs.length - 1].d, inferred: false, points: [] }; }
    if (cur.points.length || cur.from !== null) logged.push(cur);
    if (!rule) return logged;

    const out = [];
    logged.forEach(function (c) {
      let run = { from: c.from, inferred: false, points: [] };
      c.points.forEach(function (p, i) {
        p.odd = isSpike(c.points, i, rule);
        if (p.odd) return;
        const prev = run.points[run.points.length - 1];
        if (prev && isJump(prev, p, rule)) { out.push(run); run = { from: p.d, inferred: true, points: [] }; }
        run.points.push(p);
      });
      out.push(run);
    });
    return out;
  }

  /* ---------------- the rate ---------------- */

  function pairSlopes(points) {
    const out = [];
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[j].d - points[i].d;
        if (dx < 0.9) continue;                      // two readings in one day say nothing about a daily rate
        out.push({ s: (points[j].v - points[i].v) / dx, w: dx });
      }
    }
    return out;
  }
  function weightedQuantile(list, q) {
    if (!list.length) return null;
    const xs = list.slice().sort((a, b) => a.s - b.s);
    const total = xs.reduce((a, x) => a + x.w, 0);
    let run = 0;
    for (let i = 0; i < xs.length; i++) { run += xs[i].w; if (run >= total * q) return xs[i].s; }
    return xs[xs.length - 1].s;
  }
  const summary = pairs => ({ slope: weightedQuantile(pairs, 0.5), low: weightedQuantile(pairs, 0.25), high: weightedQuantile(pairs, 0.75) });

  /** Usual change per day, with where it came from. Null when nothing supports one. */
  function rateOf(cyc) {
    if (!cyc.length) return null;
    const cur = cyc[cyc.length - 1].points.slice(-40);
    const span = cur.length ? cur[cur.length - 1].d - cur[0].d : 0;
    const own = pairSlopes(cur);
    if (cur.length >= OWN.points && span >= OWN.span) {
      return Object.assign(summary(own), { source: 'cycle', n: cur.length, cycles: 1, rough: false });
    }
    let pool = [], used = 0, n = 0;
    cyc.slice(-PAST_CYCLES).forEach(function (c) {
      const ps = pairSlopes(c.points.slice(-40));
      if (!ps.length) return;
      // a long, often-measured cycle must not outvote several short ones
      const total = ps.reduce((a, x) => a + x.w, 0);
      pool = pool.concat(ps.map(x => ({ s: x.s, w: x.w / Math.sqrt(total) })));
      used++; n += c.points.length;
    });
    if (pool.length >= LEARN.pairs && used >= LEARN.cycles) {
      return Object.assign(summary(pool), { source: 'history', n: n, cycles: used, rough: used < 4 });
    }
    if (cur.length >= YOUNG.points && span >= YOUNG.span) {
      return Object.assign(summary(own), { source: 'cycle', n: cur.length, cycles: 1, rough: true });
    }
    return null;
  }

  /* ---------------- limits ---------------- */

  /** Same verdict as KGCSpecs.evaluate, so a chart and a card always agree. */
  function tierOf(v, p) {
    if (!p) return 'free';
    if (p.unavailable) return 'na';
    if (!isReading(v)) return 'none';
    v = Number(v);
    if (p.critMax != null && v >= p.critMax) return 'crit';
    if (p.critMin != null && v <= p.critMin) return 'crit';
    if (p.max != null && v > p.max) return 'warn';
    if (p.min != null && v < p.min) return 'warn';
    return 'good';
  }

  /* ---------------- the forecast ---------------- */

  /**
   * o = { points, resets, param, rule, today, lowOk }
   *   today  — day number of today
   *   lowOk  — a low figure is no fault (iron, zinc, conductivity): rising iron in
   *            fresh acid heads for the upper limit, it is not "recovering"
   * Returns { state, ... } where state is
   *   none          no reading at all
   *   unmeasured    the bath was changed after the last reading
   *   insufficient  too little to say anything about a rate
   *   steady        readings move both ways, or too slowly to matter
   *   away          moving, but toward no limit
   *   back          outside the range and heading back into it (days until it is)
   *   out           already past every limit on the side it is moving to
   *   ahead         a limit lies ahead: days, early, late, limit, kind, date
   */
  function forecast(o) {
    const pts = o.points || [];
    const cyc = cycles(pts, o.resets, o.rule);
    if (!pts.length) return { state: 'none' };
    const last = pts[pts.length - 1];
    const cur = cyc[cyc.length - 1];
    const today = o.today;
    const base = {
      last: last.v, lastDate: last.date, lastD: last.d,
      age: Math.max(0, Math.round(today - Math.floor(last.d))),
      tier: tierOf(last.v, o.param),
      since: cur.from != null ? dateOf(cur.from) : null, inferred: !!cur.inferred,
      cycleN: cur.points.length, cycleCount: cyc.length
    };
    if (!cur.points.length) return Object.assign(base, { state: 'unmeasured' });

    const r = rateOf(cyc);
    if (!r) return Object.assign(base, { state: 'insufficient' });
    Object.assign(base, { slope: r.slope, low: r.low, high: r.high, source: r.source, n: r.n, cycles: r.cycles, rough: r.rough });

    const p = o.param || {};
    const band = p.min != null && p.max != null ? p.max - p.min : Math.abs(p.max != null ? p.max : p.min != null ? p.min : last.v) || 1;
    const oneWay = r.low * r.high > 0;
    if (!oneWay || Math.abs(r.slope) * 30 < band * 0.08) return Object.assign(base, { state: 'steady' });
    // what the bath probably reads now, if it kept going since the last reading
    base.now = last.v + r.slope * base.age;

    const up = r.slope > 0;
    const from = last.d - today - 0.5;              // the last reading, in days relative to the middle of today
    const at = (gap, s) => from + gap / s;
    const span = function (gap) {
      const fast = up ? r.high : r.low, slow = up ? r.low : r.high;
      return { days: at(gap, r.slope), early: at(gap, fast), late: at(gap, slow) };
    };
    const edge = up ? (o.lowOk ? null : p.min) : p.max;
    if (edge != null && (up ? last.v < edge : last.v > edge)) {
      return Object.assign(base, span(edge - last.v), { state: 'back', limit: edge, kind: up ? 'min' : 'max' });
    }
    const limits = (up ? [['max', p.max], ['critMax', p.critMax]] : [['min', p.min], ['critMin', p.critMin]]).filter(x => x[1] != null);
    if (!limits.length) return Object.assign(base, { state: 'away' });
    const next = limits.find(x => up ? last.v < x[1] : last.v > x[1]);
    if (!next) return Object.assign(base, { state: 'out' });

    Object.assign(base, span(next[1] - last.v), { limit: next[1], kind: next[0] });
    const days = base.days;
    base.date = dateOf(today + Math.max(0, Math.round(days)));
    base.state = days > HORIZON ? 'far' : 'ahead';
    base.due = days <= 0;                           // probably past it already: measure to confirm
    // wide spread for the distance involved: say so rather than sound sure
    if (base.late - base.early > Math.max(6, (days - from) * 1.2)) base.rough = true;
    return base;
  }

  /* ---------------- how often was it in range ---------------- */

  /** Share of readings inside the operating range between two day numbers. */
  function compliance(points, param, from, to) {
    const c = { n: 0, good: 0, warn: 0, crit: 0, pct: null };
    (points || []).forEach(function (p) {
      const d = Math.floor(p.d);
      if ((from != null && d < from) || (to != null && d > to)) return;
      const t = tierOf(p.v, param);
      if (t !== 'good' && t !== 'warn' && t !== 'crit') return;
      c.n++; c[t]++;
    });
    if (c.n) c.pct = Math.round(c.good / c.n * 100);
    return c;
  }

  /** First day (Sunday) of the plant week holding this day number. 1970-01-01 was a Thursday. */
  const weekStart = d => Math.floor(d) - ((Math.floor(d) + 4) % 7);

  return {
    HORIZON: HORIZON, JUMP: JUMP,
    dayNum: dayNum, dateOf: dateOf, isReading: isReading, weekStart: weekStart,
    buildSeries: buildSeries, cycles: cycles, pairSlopes: pairSlopes, weightedQuantile: weightedQuantile,
    rateOf: rateOf, tierOf: tierOf, forecast: forecast, compliance: compliance
  };
});
