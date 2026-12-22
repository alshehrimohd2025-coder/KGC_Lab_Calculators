/* ============================================================
   One bath's whole record, assembled once
   ------------------------------------------------------------
   A bath's readings, the additions and renewals that changed it, and its
   limits sit in nine different places. This gathers them per tank so the
   tank profile, the line map, the early-warning list and the compliance
   map read one history and give one answer. The arithmetic itself is in
   trend_core.js, which has no page or database in it and is unit-tested.

   Read only: nothing here writes to the database.

   Depends on globals from index.html: database, tanks, t(), and on
   KGCTrend, KGCSpecs, KGCKettle (zinc bath ranges).
   ============================================================ */
(function () {
  'use strict';

  if (typeof database === 'undefined' || !window.KGCTrend) {
    console.error('[tankdata] the database or the trend engine is not available.');
    return;
  }
  const TC = window.KGCTrend;

  const PATHS = {
    readings: 'readings_log', renewals: 'renewals', acid: 'acid_additions',
    ammonia: 'flux_treatments', peroxide: 'peroxide_treatments', salt: 'flux_salt_additions',
    cards: 'actions', faults: 'operational_events', bath: 'zinc_bath'
  };
  const FLUX = 10, KETTLE = 12;
  const ZONE = { 1: 'degrease', 2: 'rinse', 3: 'acid', 4: 'acid', 5: 'acid', 6: 'acid', 7: 'acid', 8: 'acid', 9: 'rinse', 10: 'flux', 11: 'dry', 12: 'kettle' };
  const LOGGED = ['ph', 'fe', 'baume', 'acidPercent', 'sg', 'conc', 'temp', 'ec', 'zn', 'salt', 'level'];
  const DP = { ph: 2, sg: 3, ec: 0, salt: 0, fe: 1, baume: 1, acidPercent: 2, conc: 2, temp: 1, zn: 1, level: 0 };
  const EXTRA_UNIT = { temp: '°C', level: '', t: '°C', sp: '°C' };

  /* Which readings each addition puts back. A renewal or a clean-out resets
     them all; an addition only the ones it is made to correct. */
  const STRENGTH = {
    acid: ['acidPercent', 'baume', 'sg'], flux: ['salt', 'baume', 'sg'], degrease: ['conc', 'sg'],
    rinse: ['ph', 'fe', 'ec']
  };
  const BY_MATERIAL = {
    hcl: ['acidPercent', 'baume', 'sg'], ammonia: ['ph'], peroxide: ['fe'],
    flux_salt: ['salt', 'baume', 'sg'], degreaser: ['conc', 'sg']
  };

  const src = {};
  let cache = {}, queued = false;
  const listeners = [];

  const zone = id => ZONE[Number(id)] || '';
  const list = o => Object.keys(o || {}).map(k => Object.assign({ _k: k }, o[k])).filter(x => x && typeof x === 'object');
  const pad = n => (n < 10 ? '0' : '') + n;
  function todayKey() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  const today = () => TC.dayNum(todayKey());
  /* A treatment's own day when it has one, else the day it was typed in. */
  function dayOf(r) {
    if (r.date) return String(r.date).slice(0, 10);
    const ms = typeof r.ts === 'number' ? r.ts : Date.parse(r.ts || '');
    if (!isFinite(ms)) return '';
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  const stamp = r => (typeof r.ts === 'number' ? r.ts : Date.parse(r.ts || '') || 0);
  const memo = (key, fn) => (key in cache ? cache[key] : (cache[key] = fn()));

  /* ---------------- limits, names, numbers ---------------- */

  function paramsFor(id) {
    id = Number(id);
    if (id === KETTLE) {
      const K = window.KGCKettle;
      return K && K._elements ? K._elements.map(e => ({ key: e.key, min: e.min || null, max: e.max, critMax: e.crit, unit: e.unit, dp: e.dp })) : [];
    }
    return window.KGCSpecs ? window.KGCSpecs.paramsFor(id) : [];
  }
  const param = (id, key) => paramsFor(id).find(p => p.key === key) || null;

  function label(id, key) {
    const k = Number(id) === KETTLE ? 'kettle.el.' + key : key === 'level' ? 'tp.level' : 'f.' + (key === 't' || key === 'sp' ? 'temp' : key);
    const s = t(k);
    return s === k ? key : s;
  }
  function unit(id, key) {
    const p = param(id, key);
    return (p && p.unit) || EXTRA_UNIT[key] || '';
  }
  /** "5 أيام" / "5 days": Arabic counts change the noun, so nobody builds this by hand. */
  function days(n) {
    n = Math.max(0, Math.round(n));
    if (window.I18N && window.I18N.lang === 'en') return n + (n === 1 ? ' day' : ' days');
    return n === 0 ? 'أقل من يوم' : n === 1 ? 'يوم واحد' : n === 2 ? 'يومين' : n + (n <= 10 ? ' أيام' : ' يومًا');
  }
  /** How long ago: "اليوم", "أمس", "قبل 5 أيام". */
  function ago(n) { return n <= 0 ? t('tp.age0') : n === 1 ? t('tp.age1') : t('tp.ageN', { d: days(n) }); }

  /** A reading as it should be written: 4.35, 1.150, 1,250 — without trailing noise. */
  function fmt(v, key, id) {
    if (v == null || v === '' || !isFinite(Number(v))) return '—';
    const p = Number(id) === KETTLE ? param(id, key) : null;
    const dp = p && p.dp != null ? p.dp : DP[key] != null ? DP[key] : 2;
    let s = Number(v).toFixed(dp);
    if (dp > 0 && key !== 'sg' && key !== 'ph') s = s.replace(/\.?0+$/, '');
    if (key === 'ph') s = s.replace(/0$/, '');
    if (Math.abs(Number(v)) >= 1000) s = Number(s).toLocaleString('en-US', { maximumFractionDigits: dp });
    return s;
  }

  /* ---------------- events ---------------- */

  /** Everything that happened to one bath, newest first. */
  function events(id) {
    id = Number(id);
    return memo('ev' + id, function () {
      const z = zone(id), out = [];
      const add = (r, o) => { const date = dayOf(r); if (date) out.push(Object.assign({ key: r._k, date: date, ts: stamp(r), before: {}, after: {}, resets: [] }, o)); };

      list(src.renewals).filter(r => Number(r.tankId) === id).forEach(function (r) {
        add(r, {
          kind: r.type === 'cleaning' ? 'cleaning' : r.type === 'addition' ? 'addition' : 'renewal',
          qty: Number(r.qty) || null, unit: r.unit || '', note: r.note || '',
          resets: r.type === 'addition' ? (STRENGTH[z] || []) : '*'
        });
      });
      list(src.acid).filter(r => Number(r.tankId) === id).forEach(function (r) {
        add(r, { kind: 'acid', qty: Number(r.tons) || null, unit: 't', note: r.note || '', by: r.operator || '',
          before: { acidPercent: r.before }, resets: STRENGTH.acid });
      });
      if (id === FLUX) {
        list(src.ammonia).forEach(function (r) {
          const salted = Number(r.saltKg) > 0;
          add(r, { kind: 'ammonia', qty: Number(r.liters) || null, unit: 'L', note: r.note || '', by: r.operator || '',
            before: { ph: r.phBefore, baume: r.beBefore }, after: { ph: r.phAfter, baume: r.beAfter },
            resets: salted ? ['ph', 'salt', 'baume', 'sg'] : ['ph'] });
        });
        list(src.peroxide).forEach(function (r) {
          add(r, { kind: 'peroxide', qty: Number(r.liters) || null, unit: 'L', note: r.note || '', by: r.operator || '',
            before: { fe: r.feBefore }, after: { fe: r.feAfter }, resets: ['fe'] });
        });
        list(src.salt).forEach(function (r) {
          add(r, { kind: 'salt', qty: Number(r.kg) || null, unit: 'kg', note: r.note || '',
            before: { baume: r.beBefore }, after: { baume: r.beAfter }, resets: STRENGTH.flux });
        });
      }
      /* A treatment card records the same addition from the other side. When the
         material's own log already has that day, the card is attached to it
         instead of being listed twice. */
      const KIND = { hcl: 'acid', ammonia: 'ammonia', peroxide: 'peroxide', flux_salt: 'salt' };
      list(src.cards).filter(c => Number(c.tankId) === id).forEach(function (c) {
        const a = c.action;
        if (!a || !a.at) {
          add({ _k: c._k, date: String((c.before && c.before.at) || '').slice(0, 10), ts: c.createdTs }, { kind: 'cardOpen', card: c._k, note: c.reason || '', status: c.status });
          return;
        }
        const date = String(a.at).slice(0, 10);
        const twin = out.find(e => e.date === date && e.kind === KIND[a.material] && !e.card);
        if (twin) { twin.card = c._k; if (!twin.note) twin.note = c.reason || ''; return; }
        add({ _k: c._k, date: date, ts: Date.parse(a.at) || 0 }, {
          kind: 'card', card: c._k, material: a.material, materialOther: a.materialOther || '',
          qty: a.actualQty != null ? Number(a.actualQty) : null, unit: a.actualUnit || '', note: c.reason || a.note || '', by: a.by || '',
          result: c.evaluation ? c.evaluation.result : null,
          resets: a.material === 'water' && z === 'rinse' ? '*' : (BY_MATERIAL[a.material] || [])
        });
      });
      list(src.faults).filter(f => Number(f.tankId) === id && (f.start || f.createdAt)).forEach(function (f) {
        add({ _k: f._k, date: f.start || null, ts: f.createdAt }, { kind: 'fault', title: f.title || '', note: f.action || f.note || '', status: f.status });
      });
      return out.sort((a, b) => (a.date === b.date ? b.ts - a.ts : a.date < b.date ? 1 : -1));
    });
  }
  const touches = (e, key) => e.resets === '*' || (e.resets && e.resets.indexOf(key) !== -1);

  /* ---------------- one reading's history ---------------- */

  function rows(id, key) {
    id = Number(id);
    if (id === KETTLE) return list(src.bath).map(r => ({ date: dayOf(r), v: r[key] }));
    return list(src.readings).filter(r => Number(r.tankId) === id && r[key] != null).map(r => ({ date: r.date, v: r[key] }));
  }

  /** { points, resets } for one parameter, oldest first. */
  function series(id, key) {
    return memo('s' + id + key, function () {
      const evs = events(id).filter(e => touches(e, key) || TC.isReading(e.before[key]) || TC.isReading(e.after[key]))
        .map(e => ({ date: e.date, ts: e.ts, type: e.kind, before: e.before[key], after: e.after[key], reset: touches(e, key) }));
      return TC.buildSeries(rows(id, key), evs);
    });
  }
  const rule = (id, key) => (TC.JUMP[zone(id)] || {})[key] || null;
  const cyclesOf = (id, key) => memo('c' + id + key, function () { const s = series(id, key); return TC.cycles(s.points, s.resets, rule(id, key)); });
  /** Readings of the current cycle only, slips left out. */
  function currentCycle(id, key) { const c = cyclesOf(id, key); return c.length ? c[c.length - 1] : { from: null, points: [] }; }

  function forecast(id, key) {
    return memo('f' + id + key, function () {
      const s = series(id, key), p = param(id, key);
      const f = TC.forecast({ points: s.points, resets: s.resets, param: p && p.unavailable ? null : p, rule: rule(id, key),
        lowOk: key === 'fe' || key === 'zn' || key === 'ec', today: today() });
      return Object.assign(f, { tankId: Number(id), key: key });
    });
  }

  /** Parameters worth a line for this tank: the ones with limits, then its
      other card fields, then anything else that has been logged for it. */
  function keys(id) {
    id = Number(id);
    return memo('k' + id, function () {
      const out = paramsFor(id).map(p => p.key);
      const tk = typeof tanks !== 'undefined' ? tanks.find(x => x.id === id) : null;
      if (id !== KETTLE) ((tk && tk.fields) || []).forEach(k => { if (k !== 'time' && out.indexOf(k) === -1) out.push(k); });
      LOGGED.forEach(k => { if (out.indexOf(k) === -1 && id !== KETTLE && rows(id, k).filter(r => TC.isReading(r.v)).length >= 2) out.push(k); });
      return out;
    });
  }

  /** Latest value to show now: the live card, or the newest record for the kettle. */
  function current(id, key) {
    id = Number(id);
    if (id !== KETTLE) {
      const tk = typeof tanks !== 'undefined' ? tanks.find(x => x.id === id) : null;
      if (tk && tk[key] !== undefined && (tk.fields || []).indexOf(key) !== -1) return tk[key];
    }
    const pts = series(id, key).points;
    return pts.length ? pts[pts.length - 1].v : null;
  }

  /* ---------------- early warning ---------------- */

  const WATCH_DAYS = 10, STALE = 21;
  /** Readings still inside a limit and heading for it within `days`, soonest first. */
  function warnings(days) {
    days = days || WATCH_DAYS;
    return memo('w' + days, function () {
      const out = [];
      (typeof tanks !== 'undefined' ? tanks : []).forEach(function (tk) {
        const st = typeof normalizeStatus === 'function' ? normalizeStatus(tk.status) : tk.status;
        if (st === 'out_of_service' || st === 'maintenance') return;
        paramsFor(tk.id).forEach(function (p) {
          if (p.unavailable) return;
          const f = forecast(tk.id, p.key);
          // a projection from a reading this old says more about the gap than the bath
          if (f.state !== 'ahead' || f.days > days || f.age > STALE) return;
          out.push(f);
        });
      });
      return out.sort((a, b) => a.days - b.days);
    });
  }
  const soonest = id => warnings().find(f => f.tankId === Number(id)) || null;

  /** Share of a tank's judged readings that were in range between two days. */
  function compliance(id, key, from, to) {
    const ks = key ? [key] : paramsFor(id).filter(p => !p.unavailable).map(p => p.key);
    const sum = { n: 0, good: 0, warn: 0, crit: 0, pct: null };
    ks.forEach(function (k) {
      const c = TC.compliance(series(id, k).points, param(id, k), from, to);
      ['n', 'good', 'warn', 'crit'].forEach(f => { sum[f] += c[f]; });
    });
    if (sum.n) sum.pct = Math.round(sum.good / sum.n * 100);
    return sum;
  }

  /* ---------------- wiring ---------------- */

  function touch() {
    cache = {};
    if (queued) return;
    queued = true;
    setTimeout(function () { queued = false; listeners.forEach(fn => { try { fn(); } catch (e) { console.error('[tankdata]', e); } }); }, 40);
  }
  Object.keys(PATHS).forEach(function (k) {
    src[k] = {};
    database.ref(PATHS[k]).on('value', s => { src[k] = s.val() || {}; touch(); });
  });
  database.ref('tanks_data').on('value', () => setTimeout(touch, 0));     // after index.html has taken the new figures
  database.ref('tank_specs').on('value', () => setTimeout(touch, 0));     // after specs.js has taken the new limits
  if (window.I18N) I18N.onChange(touch);
  // the day rolls over on a page left open
  let day = todayKey();
  setInterval(function () { if (todayKey() !== day) { day = todayKey(); touch(); } }, 60000);

  window.KGCTank = {
    zone: zone, today: today, todayKey: todayKey,
    paramsFor: paramsFor, param: param, keys: keys, label: label, unit: unit, fmt: fmt, days: days, ago: ago, current: current,
    events: events, touches: touches, series: series, cycles: cyclesOf, currentCycle: currentCycle, forecast: forecast,
    warnings: warnings, soonest: soonest, compliance: compliance, WATCH_DAYS: WATCH_DAYS,
    onChange: fn => listeners.push(fn), refresh: touch
  };
})();
