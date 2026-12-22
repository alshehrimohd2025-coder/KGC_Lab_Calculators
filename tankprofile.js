/* ============================================================
   Tank profile — one bath on one sheet
   ------------------------------------------------------------
   Opened from any place that names a bath (a card, the line map, a task,
   the search box). Every reading the bath has is drawn as a strip on one
   shared time axis, the way a chart recorder shows several pens on one
   paper, so what a treatment did to pH can be read against what iron did
   the same day. Each event draws its line only through the readings it
   changes. The dashed part is where the reading is heading (trend_core.js).

   Writes, all through the editor's sign-in:
     readings            recordTankReadings() in index.html
     renewals/<id>       a change, a clean-out or a top-up
     readings_log/<id>   a past figure corrected in the table

   Depends on globals from index.html: tanks, tankLabel(), database,
   IS_EDITOR, IS_AUTHED, normalizeStatus(), setStatus(), and on KGCTank,
   KGCTrend. Uses KGCHints, KGCForecast, KGCActions, KGCMgr when loaded.
   ============================================================ */
(function () {
  'use strict';
  const T = window.KGCTank, TC = window.KGCTrend;
  if (!T || !TC) return;

  const RANGES = [30, 90, 180, 0];             // days back; 0 = the whole record
  const FLUX = 10, DRYER = 11, KETTLE = 12;
  const ACID = [3, 4, 5, 6, 7, 8];
  // readings worth logging that have no place on the card
  const EXTRA = { 10: ['temp'], 3: ['temp'], 4: ['temp'], 5: ['temp'], 6: ['temp'] };
  const KIND_SHAPE = { renewal: 'ring', cleaning: 'ring', fault: 'dia', cardOpen: 'open' };
  const EVENTS_SHOWN = 6;

  let dlg = null, openId = null, form = null, allEvents = false, tableOpen = false;
  let active = null, V = null, flashMsg = '', editing = null, closing = false;
  let range = 90;
  try { const r = localStorage.getItem('kgc-tank-range'); if (r !== null && RANGES.indexOf(Number(r)) !== -1) range = Number(r); } catch (e) {}

  /* ---------------- helpers ---------------- */

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const ltr = s => '<bdi dir="ltr">' + esc(s) + '</bdi>';
  const editor = () => typeof IS_EDITOR !== 'undefined' && IS_EDITOR;
  const canEdit = () => editor() && typeof IS_AUTHED !== 'undefined' && IS_AUTHED;
  // the manager opens a profile only once the engineer has switched it on
  const allowed = () => editor() || !!(window.KGCMgr && window.KGCMgr.isOn('profile'));
  // the engineer also decides whether the manager sees a judgement on the acid baths
  const verdicts = id => editor() || !window.KGCMgr || window.KGCMgr.diagShown(id);
  const tankById = id => (typeof tanks !== 'undefined' ? tanks.find(x => x.id === Number(id)) : null);
  const order = () => tanks.map(x => x.id).sort((a, b) => a - b);
  const en = () => !!(window.I18N && window.I18N.lang === 'en');
  const comma = () => (en() ? ', ' : '، ');
  const $ = sel => dlg.querySelector(sel);
  const I = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const ICON = {
    close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
    back: I('<path d="M14.5 5.5L8 12l6.5 6.5"/>'), fwd: I('<path d="M9.5 5.5L16 12l-6.5 6.5"/>'),
    add: I('<path d="M12 5v14M5 12h14"/>'),
    swap: I('<path d="M4 9h13l-3.5-3.5"/><path d="M20 15H7l3.5 3.5"/>'),
    drop: I('<path d="M12 3.5s6 6.2 6 10.4a6 6 0 0 1-12 0c0-4.2 6-10.4 6-10.4Z"/>'),
    card: I('<rect x="4.5" y="3.5" width="15" height="17" rx="2"/><path d="M8.5 9h7M8.5 13h7M8.5 17h4"/>'),
    clock: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>')
  };
  const weekday = d => new Date(TC.dateOf(d) + 'T12:00:00').toLocaleDateString(en() ? 'en-GB' : 'ar-SA-u-ca-gregory-nu-latn', { weekday: 'long' });
  const per = v => { const a = Math.abs(v); return String(Number(a.toPrecision(2))); };

  function rangeText(p) {
    if (!p || (p.min == null && p.max == null)) return '';
    return p.min != null && p.max != null ? p.min + '–' + p.max : p.max != null ? '≤ ' + p.max : '≥ ' + p.min;
  }
  const unitName = u => { const k = 'tp.u.' + u, s = u ? t(k) : ''; return s === k ? u : s; };
  function kindName(e) {
    if (e.kind === 'card') return t('tp.ev.card', { m: e.material === 'other' ? (e.materialOther || t('ac.mat.other')) : materialName(e.material) });
    if (e.kind === 'fault') return e.title ? t('tp.ev.fault') + ': ' + e.title : t('tp.ev.fault');
    return t('tp.ev.' + e.kind);
  }
  function materialName(m) {
    const item = { hcl: 'lab.item.hcl', ammonia: 'lab.item.ammonia', peroxide: 'lab.item.peroxide', flux_salt: 'tp.mat.salt' }[m] || 'ac.mat.' + m;
    const s = t(item);
    return s === item ? m : s;
  }
  const amount = e => (e.qty ? ltr(Number(e.qty).toLocaleString('en-US', { maximumFractionDigits: 2 })) + (e.unit ? ' ' + esc(unitName(e.unit)) : '') : '');

  /* ---------------- what one reading is doing ---------------- */

  function words(f, id) {
    const L = v => ltr(T.fmt(v, f.key, id)), crit = /^crit/.test(f.kind || '');
    const move = () => t(f.slope > 0 ? 'tp.st.up' : 'tp.st.down', { r: ltr(per(f.slope)) });
    const between = function () {
      const a = Math.max(0, Math.round(f.early)), b = Math.round(f.late);
      // worth saying only when it changes what one would plan
      return b - a > Math.max(2, f.days * 0.2) && b < 200 ? t('tp.st.between', { a: ltr(a), b: T.days(b) }) : '';
    };
    switch (f.state) {
      case 'none': return { main: t('tp.st.none') };
      case 'unmeasured': return { main: t('tp.st.unmeasured'), tone: 'warn' };
      case 'insufficient': return { main: t('tp.st.insufficient') };
      case 'steady': return { main: t('tp.st.steady') };
      case 'out': return { main: t('tp.st.out'), sub: move(), tone: f.tier === 'crit' ? 'crit' : 'warn' };
      case 'away': return { main: move() };
      case 'back': return { main: move(), sub: t('tp.st.back', { l: L(f.limit), d: T.days(f.days) }) };
      case 'far': return { main: move(), sub: crit ? t('tp.st.farCrit', { l: L(f.limit) }) : t('tp.st.far') };
      default:
        if (f.due) return { main: t('tp.st.due', { l: L(f.limit) }), sub: move(), tone: 'warn', near: true };
        return { main: t(crit ? 'tp.st.aheadCrit' : 'tp.st.ahead', { l: L(f.limit), d: T.days(f.days) }), sub: [move(), between()].filter(Boolean).join(comma()),
          tone: f.days <= 3 ? 'crit' : f.days <= T.WATCH_DAYS ? 'warn' : '', near: f.days <= T.WATCH_DAYS };
    }
  }
  function basis(f) {
    if (!f.source) return '';
    return (f.source === 'cycle' ? t('tp.basis.cycle', { n: f.n }) : t('tp.basis.history', { n: f.cycles })) + (f.rough ? ' · ' + t('tp.rough') : '');
  }

  /* ---------------- the recorder ---------------- */

  function model(id) {
    const today = T.today();
    const lanes = T.keys(id).map(k => ({ key: k, p: T.param(id, k), s: T.series(id, k), cyc: T.cycles(id, k), f: T.forecast(id, k), cur: T.current(id, k) }));
    let first = Infinity;
    lanes.forEach(l => { if (l.s.points.length) first = Math.min(first, Math.floor(l.s.points[0].d)); });
    const events = T.events(id);
    const has = isFinite(first);
    let d0 = Math.max(range ? today - range : -Infinity, has ? first - 1 : today - 30);
    if (today - d0 < 10) d0 = today - 10;
    const span = today - d0;
    let ahead = Math.max(1, span * 0.03);
    if (verdicts(id)) lanes.forEach(function (l) {
      if (l.f.state !== 'ahead' && l.f.state !== 'back') return;
      ahead = Math.max(ahead, Math.min(Math.max(l.f.days, 0) * 1.15 + 1, Math.max(span * 0.28, 7)));
    });
    const days = {};
    lanes.forEach(l => l.s.points.forEach(p => { const d = Math.floor(p.d); if (d >= d0) days[d] = 1; }));
    events.forEach(e => { const d = TC.dayNum(e.date); if (d >= d0 && d <= today) days[d] = 1; });
    return { id: id, lanes: lanes, today: today, d0: d0, d1: today + 1 + ahead, has: has, events: events,
      days: Object.keys(days).map(Number).sort((a, b) => a - b) };
  }
  const PL = 6, PR = 46;
  const xOf = (d, W) => PL + (d - V.d0) / (V.d1 - V.d0) * (W - PL - PR);
  const n1 = v => Math.round(v * 10) / 10;

  function yRange(l) {
    const vs = l.s.points.filter(p => p.d >= V.d0 - 4).map(p => p.v), p = l.p || {};
    if (!vs.length) vs.push(l.s.points[l.s.points.length - 1].v);
    let lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    const dataHi = hi, dataLo = lo;
    if (p.min != null) lo = Math.min(lo, p.min);
    if (p.max != null) hi = Math.max(hi, p.max);
    const band = (p.min != null && p.max != null ? p.max - p.min : p.max != null ? p.max : hi - lo) || 1;
    // the critical limit is drawn once it is close enough to matter, not to flatten the rest
    if (p.critMax != null && p.max != null && (p.critMax - p.max <= band * 0.6 || dataHi > p.max + (p.critMax - p.max) * 0.5)) hi = Math.max(hi, p.critMax);
    if (p.critMin != null && p.min != null && (p.min - p.critMin <= band * 0.6 || dataLo < p.min - (p.min - p.critMin) * 0.5)) lo = Math.min(lo, p.critMin);
    if (hi === lo) { const w = Math.abs(hi) * 0.1 || 1; hi += w; lo -= w; }
    const pad = (hi - lo) * 0.12, floor = dataLo >= 0 ? 0 : -Infinity;
    return [Math.max(floor, lo - pad), hi + pad];
  }

  function laneSVG(l, W, H) {
    const id = V.id, yr = yRange(l), p = l.p || {};
    const X = d => n1(xOf(d, W)), Y = v => n1(H - 5 - (v - yr[0]) / (yr[1] - yr[0]) * (H - 10));
    const right = W - PR, clip = 'tpc-' + id + '-' + l.key;
    let s = '<svg class="tp-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' +
      '<defs><clipPath id="' + clip + '"><rect x="' + PL + '" y="0" width="' + (right - PL) + '" height="' + H + '"/></clipPath></defs>';
    let over = '';                             // what may sit on the edge of the plot
    // the operating range, and what is still to come
    if (p.min != null || p.max != null) {
      const top = p.max != null ? Y(p.max) : 0, bot = p.min != null ? Y(p.min) : H;
      s += '<rect class="tp-band" x="' + PL + '" y="' + top + '" width="' + (right - PL) + '" height="' + Math.max(1, bot - top) + '"/>';
    }
    s += '<rect class="tp-future" x="' + X(V.today + 1) + '" y="0" width="' + Math.max(0, right - X(V.today + 1)) + '" height="' + H + '"/>';
    // limits carry their own figure at the end; the scale is read off them
    const marks = [];
    [['max', p.max], ['min', p.min], ['critMax', p.critMax], ['critMin', p.critMin]].forEach(function (m) {
      if (m[1] == null || m[1] < yr[0] || m[1] > yr[1]) return;
      const crit = m[0].indexOf('crit') === 0;
      s += '<line class="' + (crit ? 'tp-crit' : 'tp-lim') + '" x1="' + PL + '" x2="' + right + '" y1="' + Y(m[1]) + '" y2="' + Y(m[1]) + '"/>';
      marks.push({ v: m[1], y: Y(m[1]), crit: crit });
    });
    if (!marks.length) {                       // nothing to judge against: show the scale itself
      const vs = l.s.points.filter(q => q.d >= V.d0).map(q => q.v);
      if (vs.length) [Math.max.apply(null, vs), Math.min.apply(null, vs)].forEach((v, i, a) => { if (!i || v !== a[0]) marks.push({ v: v, y: Y(v) }); });
    }
    marks.sort((a, b) => a.y - b.y).forEach(function (m, i) { if (i && m.y - marks[i - 1].at < 12) m.at = marks[i - 1].at + 12; else m.at = m.y; });
    marks.forEach(m => { s += '<text class="tp-num' + (m.crit ? ' crit' : '') + '" x="' + (right + 6) + '" y="' + Math.min(H - 2, Math.max(9, m.at + 3.5)) + '">' + esc(T.fmt(m.v, l.key, id)) + '</text>'; });

    // only the events that move this reading
    l.s.resets.forEach(r => { if (r.d >= V.d0) s += '<line class="tp-ev" x1="' + X(r.d) + '" x2="' + X(r.d) + '" y1="0" y2="' + H + '"/>'; });

    // where it is heading
    const f = l.f, last = l.s.points[l.s.points.length - 1];
    s += '<g clip-path="url(#' + clip + ')">';
    if (verdicts(id) && (f.state === 'ahead' || f.state === 'back') && last) {
      const hit = d => V.today + 0.5 + d, y0 = Y(last.v), yl = Y(f.limit);
      s += '<path class="tp-cone" d="M' + X(last.d) + ' ' + y0 + 'L' + X(hit(f.early)) + ' ' + yl + 'L' + X(hit(Math.max(f.late, f.early))) + ' ' + yl + 'Z"/>' +
        '<path class="tp-proj" d="M' + X(last.d) + ' ' + y0 + 'L' + X(hit(f.days)) + ' ' + yl + '"/>';
      if (!f.due && f.state === 'ahead' && X(hit(f.days)) <= right) over += '<circle class="tp-hit" cx="' + X(hit(f.days)) + '" cy="' + yl + '" r="4"/>';
    }
    // the readings, one line per cycle
    const seen = l.s.points.filter(q => q.d >= V.d0), r = seen.length > 110 ? 2 : seen.length > 55 ? 3 : 4;
    l.cyc.forEach(function (c) {
      const pts = c.points;
      let i = pts.findIndex(q => q.d >= V.d0);
      if (i === -1) return;
      if (i) i--;
      s += '<path class="tp-line" d="M' + pts.slice(i).map(q => X(q.d) + ' ' + Y(q.v)).join('L') + '"/>';
    });
    seen.forEach(function (q) {
      const tier = TC.tierOf(q.v, l.p && !l.p.unavailable ? l.p : null);
      over += '<circle class="tp-pt' + (q.odd ? ' odd' : tier === 'warn' || tier === 'crit' ? ' ' + tier : '') + (r < 3 ? ' sm' : '') + '" data-d="' + Math.floor(q.d) + '" cx="' + X(q.d) + '" cy="' + Y(q.v) + '" r="' + r + '"/>';
    });
    s += '</g><line class="tp-now" x1="' + X(V.today + 1) + '" x2="' + X(V.today + 1) + '" y1="0" y2="' + H + '"/>' + over +
      '<line class="tp-x" x1="0" x2="0" y1="0" y2="' + H + '"/></svg>';
    return s;
  }

  function shape(kind, x, y) {
    const k = KIND_SHAPE[kind] || 'tri';
    if (k === 'ring') return '<circle class="tp-mk ring" cx="' + x + '" cy="' + y + '" r="5"/>';
    if (k === 'open') return '<circle class="tp-mk open" cx="' + x + '" cy="' + y + '" r="4.5"/>';
    if (k === 'dia') return '<path class="tp-mk dia" d="M' + x + ' ' + (y - 5.5) + 'l5.5 5.5l-5.5 5.5l-5.5 -5.5Z"/>';
    return '<path class="tp-mk tri" d="M' + x + ' ' + (y - 5.5) + 'l5.5 9.5h-11Z"/>';
  }
  function eventSVG(W) {
    const seen = {};
    return '<svg class="tp-svg" width="' + W + '" height="22" viewBox="0 0 ' + W + ' 22" aria-hidden="true">' +
      V.events.map(function (e) {
        const d = TC.dayNum(e.date);
        if (!(d >= V.d0 && d <= V.today)) return '';
        const k = d + (KIND_SHAPE[e.kind] || 'tri');
        if (seen[k]) return '';
        seen[k] = 1;
        return '<g data-d="' + d + '">' + shape(e.kind, n1(xOf(d + 0.5, W)), 11) + '</g>';
      }).join('') + '<line class="tp-x" x1="0" x2="0" y1="0" y2="22"/></svg>';
  }
  function axisSVG(W) {
    const span = V.today - V.d0, step = [1, 2, 7, 14, 28, 56, 91, 182, 364].find(s => span / s <= Math.max(3, W / 95)) || 364;
    let s = '<svg class="tp-svg" width="' + W + '" height="20" viewBox="0 0 ' + W + ' 20" aria-hidden="true">';
    const xNow = xOf(V.today + 0.5, W);
    for (let d = V.today - step; d >= V.d0; d -= step) {
      const x = xOf(d + 0.5, W);
      if (x < 16 || xNow - x < 46) continue;
      s += '<text class="tp-tick" x="' + n1(x) + '" y="14" text-anchor="middle">' + TC.dateOf(d).slice(span > 330 ? 2 : 5, span > 330 ? 7 : 10) + '</text>';
    }
    return s + '<text class="tp-tick now" x="' + n1(xNow) + '" y="14" text-anchor="middle">' + esc(t('tp.today')) + '</text></svg>';
  }

  /** "82% of 45 readings in range" over the period on show. */
  function shareHTML(l) {
    const c = TC.compliance(l.s.points, l.p && !l.p.unavailable ? l.p : null, V.d0, V.today);
    return c.n >= 3 ? '<p class="tp-share">' + t('tp.share', { p: ltr(c.pct + '%'), n: c.n }) + '</p>' : '';
  }
  function laneLabel(l) {
    const id = V.id, p = l.p, f = l.f, off = p && p.unavailable;
    const has = TC.isReading(l.cur), tier = off ? 'na' : TC.tierOf(l.cur, p);
    const st = tier === 'good' || tier === 'warn' || tier === 'crit' ? '<span class="tp-st s-' + tier + '">' + esc(t('spec.tier.' + tier)) + '</span>' : '';
    const u = T.unit(id, l.key), rt = rangeText(p);
    let h = '<div class="tp-lbl"><div class="tp-l1"><span class="tp-name">' + esc(T.label(id, l.key)) + (u ? ' <small>' + ltr(u) + '</small>' : '') + '</span>' +
      '<b class="tp-val' + (tier === 'warn' || tier === 'crit' ? ' s-' + tier : '') + '" dir="ltr">' + (has ? esc(T.fmt(l.cur, l.key, id)) : '—') + '</b></div>';
    if (off) return h + '<p class="tp-l2">' + esc(t('tp.noInstrument')) + '</p></div>';
    if (rt || st) h += '<p class="tp-l2">' + (rt ? '<span>' + esc(t('tp.range')) + ' ' + ltr(rt) + '</span>' : '') + st + '</p>';
    if (verdicts(id) && l.s.points.length) {
      const w = words(f, id), b = basis(f);
      h += '<p class="tp-l3' + (w.tone ? ' s-' + w.tone : '') + '"' + (b ? ' title="' + esc(b) + '"' : '') + '>' + (w.near ? ICON.clock : '') + '<span>' + w.main + '</span></p>' +
        (w.sub ? '<p class="tp-l4">' + w.sub + (f.rough ? comma() + esc(t('tp.rough')) : '') + '</p>' : '');
    }
    return h + shareHTML(l) + '</div>';
  }

  function recorderHTML() {
    if (!V.has) return '<p class="tp-empty">' + esc(V.id === DRYER ? t('tp.noHistDryer') : t('tp.noHist')) + '</p>' +
      '<div class="tp-lanes tp-bare">' + V.lanes.map(l => '<div class="tp-lane">' + laneLabel(l) + '</div>').join('') + '</div>';
    return '<div class="tp-bar">' +
        '<div class="tp-seg" role="group" aria-label="' + esc(t('tp.period')) + '">' + RANGES.map(r =>
          '<button type="button" data-range="' + r + '" aria-pressed="' + (r === range) + '">' + esc(r ? t('tp.r' + r) : t('tp.rAll')) + '</button>').join('') + '</div>' +
        '<div class="tp-key"><span><i class="k-band"></i>' + esc(t('tp.key.band')) + '</span>' +
          (verdicts(V.id) ? '<span><i class="k-proj"></i>' + esc(t('tp.key.proj')) + '</span>' : '') +
          (!V.events.length ? '' : '<span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">' + shape('acid', 6, 6.5) + '</svg>' + esc(t('tp.key.add')) + '</span>' +
          '<span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">' + shape('renewal', 6, 6) + '</svg>' + esc(t('tp.key.renew')) + '</span>') + '</div>' +
      '</div>' +
      '<div class="tp-lanes" tabindex="0" role="group" aria-label="' + esc(t('tp.chartLabel', { t: tankLabel(tankById(V.id).name) })) + '">' +
        (V.events.length ? '<div class="tp-lane tp-evlane"><div class="tp-lbl"><span class="tp-name">' + esc(t('tp.events')) + '</span></div><div class="tp-chart" data-lane="ev"></div></div>' : '') +
        V.lanes.map(l => '<div class="tp-lane' + (l.s.points.length ? '' : ' tp-none') + '">' + laneLabel(l) +
          '<div class="tp-chart"' + (l.s.points.length ? ' data-lane="' + l.key + '"' : '') + '>' +
            (l.s.points.length ? '' : '<p class="tp-nodata">' + esc(l.p && l.p.unavailable ? '' : t('tp.st.none')) + '</p>') + '</div></div>').join('') +
        '<div class="tp-lane tp-axlane"><div class="tp-lbl"></div><div class="tp-chart" data-lane="ax"></div></div>' +
      '</div><div class="tp-tip" hidden></div><div class="tp-live" aria-live="polite"></div>';
  }
  function paint() {
    if (!V || !V.has) return;
    const any = $('.tp-chart[data-lane]');
    if (!any) return;
    const W = Math.floor(any.clientWidth), H = window.innerWidth < 720 ? 92 : 104;
    if (W < 60) return;
    dlg.querySelectorAll('.tp-chart[data-lane]').forEach(function (c) {
      const k = c.dataset.lane;
      c.innerHTML = k === 'ev' ? eventSVG(W) : k === 'ax' ? axisSVG(W) : laneSVG(V.lanes.find(l => l.key === k), W, H);
    });
    if (active != null) mark(active, false);
  }

  /* one crosshair through every strip, and one box that reads them all */
  function mark(d, speak, py) {
    active = d;
    const tip = $('.tp-tip'), charts = dlg.querySelectorAll('.tp-chart[data-lane]');
    if (!tip || !charts.length) return;
    dlg.querySelectorAll('.tp-pt.on').forEach(c => c.classList.remove('on'));
    if (d == null) { dlg.querySelectorAll('.tp-x').forEach(x => x.classList.remove('on')); tip.hidden = true; return; }
    const W = charts[0].clientWidth, x = n1(xOf(d + 0.5, W));
    dlg.querySelectorAll('.tp-x').forEach(function (g) { g.setAttribute('x1', x); g.setAttribute('x2', x); g.classList.add('on'); });
    dlg.querySelectorAll('.tp-pt[data-d="' + d + '"]').forEach(c => c.classList.add('on'));

    const rows = V.lanes.map(function (l) {
      const ps = l.s.points.filter(p => Math.floor(p.d) === d);
      if (!ps.length) return '';
      const v = ps[ps.length - 1], tier = l.p && !l.p.unavailable ? TC.tierOf(v.v, l.p) : '';
      const vals = ps.map(p => T.fmt(p.v, l.key, V.id)).filter((s, i, a) => !i || s !== a[i - 1]);
      return '<div class="tp-tr"><b dir="ltr">' + esc(vals.join(' → ')) + '</b><span>' + esc(T.label(V.id, l.key)) + '</span>' +
        (v.odd ? '<em>' + esc(t('tp.odd')) + '</em>' : tier === 'warn' || tier === 'crit' ? '<em class="s-' + tier + '">' + esc(t('spec.tier.' + tier)) + '</em>' : '') + '</div>';
    }).join('');
    const evs = V.events.filter(e => TC.dayNum(e.date) === d).map(e => '<div class="tp-te">' + esc(kindName(e)) + (e.qty ? ' ' + amount(e) : '') + '</div>').join('');
    tip.innerHTML = '<div class="tp-td">' + esc(weekday(d)) + ' ' + ltr(TC.dateOf(d)) + '</div>' + rows + evs;
    tip.hidden = false;
    const host = $('.tp-rec').getBoundingClientRect(), c = charts[0].getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let left = c.left - host.left + x + 14;
    if (left + w > c.right - host.left) left = c.left - host.left + x - w - 14;
    left = Math.max(0, Math.min(left, host.width - w));
    const lanes = $('.tp-lanes').getBoundingClientRect();
    let top = py != null ? py - host.top - h / 2 : lanes.top - host.top + 26;
    top = Math.max(lanes.top - host.top, Math.min(top, lanes.bottom - host.top - h));
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
    if (speak) $('.tp-live').textContent = tip.textContent;
  }
  function dayAt(clientX) {
    const c = $('.tp-chart[data-lane]');
    if (!c || !V.days.length) return null;
    const r = c.getBoundingClientRect(), W = c.clientWidth;
    const d = V.d0 + (clientX - r.left - PL) / (W - PL - PR) * (V.d1 - V.d0) - 0.5;
    let best = V.days[0];
    V.days.forEach(x => { if (Math.abs(x - d) < Math.abs(best - d)) best = x; });
    return best;
  }

  /* ---------------- the rest of the sheet ---------------- */

  function factsHTML(id) {
    const tk = tankById(id), out = [];
    const st = typeof normalizeStatus === 'function' ? normalizeStatus(tk.status) : tk.status;
    const opts = ['in_service', 'needs_review', 'maintenance', 'out_of_service'];
    out.push('<div><dt>' + esc(t('tp.f.status')) + '</dt><dd>' + (canEdit()
      ? '<select class="tp-status s-' + st + '" data-status aria-label="' + esc(t('tp.f.status')) + '">' + opts.map(o => '<option value="' + o + '"' + (o === st ? ' selected' : '') + '>' + esc(t('st.' + o)) + '</option>').join('') + '</select>'
      : '<span class="tp-badge s-' + st + '">' + esc(t('st.' + st)) + '</span>') + '</dd></div>');
    const ch = T.events(id).find(e => e.kind === 'renewal' || e.kind === 'cleaning');
    if (id !== DRYER && id !== KETTLE) out.push('<div><dt>' + esc(ch && ch.kind === 'cleaning' ? t('tank.lastClean') : t('tank.lastChange')) + '</dt><dd>' +
      (ch ? esc(T.ago(T.today() - TC.dayNum(ch.date))) + ' <small>' + ltr(ch.date) + '</small>' : esc(t('tp.notLogged'))) + '</dd></div>');
    let last = null;
    T.keys(id).forEach(function (k) { const p = T.series(id, k).points; if (p.length && (last == null || p[p.length - 1].d > last)) last = p[p.length - 1].d; });
    if (last != null) out.push('<div><dt>' + esc(id === KETTLE ? t('tp.f.lastAnalysis') : t('tp.f.lastReading')) + '</dt><dd>' + esc(T.ago(T.today() - Math.floor(last))) + ' <small>' + ltr(TC.dateOf(last)) + '</small></dd></div>');
    const F = window.KGCForecast && window.KGCForecast.forecast(id);
    if (F && F.state === 'ok') out.push('<div><dt>' + esc(t('tp.f.life')) + '</dt><dd>' + esc(T.days(F.mean)) +
      ' <small>' + esc(F.remaining >= 0 ? t('tp.f.left', { d: T.days(F.remaining) }) : t('tp.f.over', { d: T.days(-F.remaining) })) + '</small></dd></div>');
    if (Number(tk.time) > 0 && id !== KETTLE) out.push('<div><dt>' + esc(t('tp.f.dip')) + '</dt><dd>' + ltr(tk.time) + ' ' + esc(t('tp.min')) + '</dd></div>');
    return '<dl class="tp-facts">' + out.join('') + '</dl>';
  }

  function headHTML(id) {
    const ids = order(), i = ids.indexOf(id), rtl = document.documentElement.dir === 'rtl';
    const prev = ids[i - 1], next = ids[i + 1];
    const nav = (to, icon, label) => '<button type="button" class="tp-ib"' + (to ? ' data-go="' + to + '"' : ' disabled') + ' aria-label="' + esc(label + (to ? ': ' + tankLabel(tankById(to).name) : '')) + '"' +
      (to ? ' title="' + esc(tankLabel(tankById(to).name)) + '"' : '') + '>' + icon + '</button>';
    return '<span class="tp-no">' + id + '</span><h2 id="tp-title">' + esc(tankLabel(tankById(id).name)) + '</h2>' +
      '<div class="tp-nav">' + nav(prev, rtl ? ICON.fwd : ICON.back, t('tp.prev')) + nav(next, rtl ? ICON.back : ICON.fwd, t('tp.next')) +
      '<button type="button" class="tp-ib" data-close aria-label="' + esc(t('tp.close')) + '">' + ICON.close + '</button></div>';
  }

  function actionsHTML(id) {
    if (!editor()) return '';
    if (!canEdit()) return '<p class="tp-note">' + esc(t('tp.signin')) + '</p>';
    const btn = (attr, icon, label, main) => '<button type="button" class="btn' + (main ? '' : ' ghost') + '" ' + attr + '>' + icon + '<span>' + esc(label) + '</span></button>';
    let h = '';
    if (id === KETTLE) h = btn('data-page-go="page-kettle"', ICON.add, t('tp.a.analysis'), true);
    else {
      h = btn('data-form="read" aria-expanded="' + (form === 'read') + '"', ICON.add, t('tp.a.read'), true);
      if (id !== DRYER) h += btn('data-form="change" aria-expanded="' + (form === 'change') + '"', ICON.swap, t('tp.a.change'));
      if (id === FLUX) h += btn('data-page-go="page-flux"', ICON.drop, t('tp.a.flux'));
      if (ACID.indexOf(id) !== -1) h += btn('data-page-go="page-pickling"', ICON.drop, t('tp.a.acid'));
      if (window.KGCActions && T.paramsFor(id).length) h += btn('data-card-new', ICON.card, t('tp.a.card'));
    }
    return h;
  }

  /* ---------------- forms ---------------- */

  /** The readings that can be entered for a tank (the kettle's come from its analysis page). */
  function fieldsOf(id) {
    const tk = tankById(id);
    return !tk || Number(id) === KETTLE ? [] : (tk.fields || []).filter(k => k !== 'time' && !(T.param(id, k) || {}).unavailable).concat(EXTRA[id] || []);
  }

  function formHTML(id) {
    if (!form || !canEdit()) return '';
    const today = T.todayKey();
    if (form === 'read') {
      const ks = fieldsOf(id);
      return '<form class="tp-form" novalidate><div class="tp-fields">' + ks.map(function (k) {
        const last = window.KGCEntry && window.KGCEntry.lastReading(id, k), p = T.param(id, k), u = T.unit(id, k), cur = T.current(id, k);
        const was = last ? t('tp.was', { v: ltr(T.fmt(last.v, k, id)), d: T.ago(T.today() - Math.floor(last.d)) }) : TC.isReading(cur) ? t('tp.wasOnly', { v: ltr(T.fmt(cur, k, id)) }) : '';
        return '<label class="tp-field"><span>' + esc(T.label(id, k)) + (u ? ' <small>' + ltr(u) + '</small>' : '') + '</span>' +
          '<input type="number" step="any" inputmode="decimal" data-tp="' + k + '" autocomplete="off">' +
          '<small class="tp-fb" data-fb="' + k + '">' + (was || (rangeText(p) ? esc(t('tp.range')) + ' ' + ltr(rangeText(p)) : '&nbsp;')) + '</small></label>';
      }).join('') +
        (id === DRYER ? '' : '<label class="tp-field"><span>' + esc(t('tp.date')) + '</span><input type="date" data-date value="' + today + '" max="' + today + '"><small class="tp-fb">' + esc(t('tp.dateHint')) + '</small></label>') +
        '</div>' + formEnd('tp.save.read') + '</form>';
    }
    // a change of the bath itself; treatments have their own pages, with their calculators
    const types = ['renewal', 'cleaning'].concat(id === FLUX || ACID.indexOf(id) !== -1 ? [] : ['addition']);
    return '<form class="tp-form" novalidate><div class="tp-fields">' +
      '<label class="tp-field"><span>' + esc(t('lab.col.type')) + '</span><select data-ch="type">' + types.map(k => '<option value="' + k + '">' + esc(t('tp.ev.' + k)) + '</option>').join('') + '</select></label>' +
      '<label class="tp-field"><span>' + esc(t('tp.date')) + '</span><input type="date" data-ch="date" value="' + today + '" max="' + today + '"></label>' +
      '<label class="tp-field"><span>' + esc(t('tp.qty')) + '</span><span class="tp-qty"><input type="number" step="any" min="0" inputmode="decimal" data-ch="qty" autocomplete="off">' +
        '<select data-ch="unit" aria-label="' + esc(t('tp.unit')) + '"><option value="L">' + esc(t('tp.u.L')) + '</option><option value="kg">' + esc(t('tp.u.kg')) + '</option><option value="t">' + esc(t('tp.u.t')) + '</option></select></span></label>' +
      '<label class="tp-field tp-wide"><span>' + esc(t('lab.col.note')) + '</span><input type="text" data-ch="note" maxlength="160" autocomplete="off"></label>' +
      '</div><p class="tp-note">' + esc(t(id === FLUX ? 'tp.changeNoteFlux' : ACID.indexOf(id) !== -1 ? 'tp.changeNoteAcid' : 'tp.changeNote')) + '</p>' + formEnd('tp.save.change') + '</form>';
  }
  const formEnd = key => '<div class="tp-end"><button type="submit" class="btn">' + esc(t(key)) + '</button>' +
    '<button type="button" class="btn ghost" data-form-close>' + esc(t('tp.cancel')) + '</button><span class="tp-msg" role="status"></span></div>';

  function say(msg, bad) {
    const m = $('.tp-form .tp-msg');
    if (m) { m.textContent = msg; m.classList.toggle('bad', !!bad); }
  }
  function submit() {
    if (!canEdit()) return;
    const f = $('.tp-form');
    if (form === 'read') {
      const vals = {}, day = (f.querySelector('[data-date]') || {}).value || T.todayKey();
      f.querySelectorAll('[data-tp]').forEach(function (i) { const v = parseFloat(i.value); if (String(i.value).trim() !== '' && isFinite(v)) vals[i.dataset.tp] = v; });
      if (!Object.keys(vals).length) return say(t('tk.e.empty'), true);
      if (day > T.todayKey()) return say(t('tp.e.future'), true);
      if (window.KGCEntry && !window.KGCEntry.confirmReadings(openId, vals)) return;
      recordTankReadings(openId, vals, day);
      done(t('tp.saved.read'));
      return;
    }
    const v = k => String((f.querySelector('[data-ch="' + k + '"]') || {}).value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v('date')) || v('date') > T.todayKey()) return say(t('tp.e.future'), true);
    const qty = parseFloat(v('qty'));
    database.ref('renewals').push({ tankId: openId, date: v('date'), ts: Date.now(), type: v('type'), qty: isFinite(qty) && qty > 0 ? qty : 0, unit: v('unit'), note: v('note') })
      .catch(e => { flashMsg = ''; form = 'change'; draw('form'); say(t('flux.d.failed') + ' ' + (e.message || ''), true); });
    done(t('tp.saved.change'));
  }
  function done(msg) {
    form = null; flashMsg = msg;
    draw('form'); draw('actions');
    const b = $('[data-form="read"]');
    if (b) b.focus();
    setTimeout(function () { if (flashMsg === msg) { flashMsg = ''; const m = dlg && $('.tp-done'); if (m) m.remove(); } }, 6000);
  }
  /** Say what a figure means while it is still being typed. */
  function feedback(inp) {
    const k = inp.dataset.tp, el = $('[data-fb="' + k + '"]');
    if (!el) return;
    if (el.dataset.rest == null) el.dataset.rest = el.innerHTML;
    const v = parseFloat(inp.value);
    if (String(inp.value).trim() === '' || !isFinite(v)) { el.innerHTML = el.dataset.rest; el.className = 'tp-fb'; return; }
    const q = window.KGCEntry && window.KGCEntry.question(openId, k, v);
    if (q) { el.textContent = q.suggest != null ? t('eg.short', { v: q.suggest }) : t('eg.shortNo'); el.className = 'tp-fb s-crit'; return; }
    const p = T.param(openId, k), tier = p && !p.unavailable ? TC.tierOf(v, p) : '';
    if (tier !== 'good' && tier !== 'warn' && tier !== 'crit') { el.innerHTML = el.dataset.rest; el.className = 'tp-fb'; return; }
    el.innerHTML = esc(t('spec.tier.' + tier)) + (rangeText(p) ? ' · ' + ltr(rangeText(p)) : '');
    el.className = 'tp-fb s-' + tier;
  }

  /* ---------------- what happened, and the figures ---------------- */

  function eventsHTML(id) {
    const list = V.events;
    if (!list.length) return id === DRYER || id === KETTLE ? '' : '<h3>' + esc(t('tp.events')) + '</h3><p class="tp-empty">' + esc(t('tp.noEvents')) + '</p>';
    const row = function (e) {
      const ks = Object.keys(e.before || {}).filter(k => TC.isReading(e.before[k]) || TC.isReading(e.after[k]));
      const eff = ks.map(function (k) {
        const a = TC.isReading(e.before[k]) ? T.fmt(e.before[k], k, id) : '', b = TC.isReading(e.after[k]) ? T.fmt(e.after[k], k, id) : '';
        if (a === b) return '';
        return '<span class="tp-eff">' + esc(T.label(id, k)) + ' ' + ltr(a && b ? a + ' → ' + b : a || b) + '</span>';
      }).join('');
      return '<li><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">' + shape(e.kind, 7, 7.5) + '</svg>' +
        '<div><p><b>' + esc(kindName(e)) + '</b>' + (e.qty ? ' <span>' + amount(e) + '</span>' : '') + eff + '</p>' +
        '<p class="tp-when">' + ltr(e.date) + ' · ' + esc(T.ago(T.today() - TC.dayNum(e.date))) + (e.by ? ' · ' + esc(e.by) : '') + '</p>' +
        (e.note ? '<p class="tp-enote">' + esc(e.note) + '</p>' : '') + '</div>' +
        (editor() && e.card ? '<button type="button" class="btn mini ghost" data-card="' + esc(e.card) + '">' + esc(t('tk.b.openCard')) + '</button>' : '') +
        (canEdit() && ['renewal', 'cleaning', 'addition'].indexOf(e.kind) !== -1 ? '<button type="button" class="btn mini ghost" data-del="' + esc(e.key) + '">' + esc(t('tp.delete')) + '</button>' : '') + '</li>';
    };
    return '<h3>' + esc(t('tp.events')) + ' <small>' + list.length + '</small></h3><ol class="tp-events">' + (allEvents ? list : list.slice(0, EVENTS_SHOWN)).map(row).join('') + '</ol>' +
      (list.length > EVENTS_SHOWN ? '<button type="button" class="btn mini ghost" data-more>' + esc(allEvents ? t('tp.less') : t('tp.more', { n: list.length - EVENTS_SHOWN })) + '</button>' : '');
  }

  function tableHTML(id) {
    if (!V.has) return '';
    const by = {}, ks = V.lanes.filter(l => l.s.points.some(p => p.src === 'log' && p.d >= V.d0)).map(l => l.key);
    V.lanes.forEach(l => l.s.points.forEach(function (p) { if (p.src === 'log' && p.d >= V.d0) (by[p.date] = by[p.date] || {})[l.key] = p; }));
    const dates = Object.keys(by).sort().reverse();
    if (!dates.length) return '';
    const edit = canEdit() && id !== KETTLE;
    // one column, one number of decimals
    const dec = {};
    ks.forEach(k => { dec[k] = Math.max.apply(null, dates.map(d => (by[d][k] ? (String(T.fmt(by[d][k].v, k, id)).split('.')[1] || '').length : 0))); });
    const cell = (v, k) => { const s = String(T.fmt(v, k, id)), n = (s.split('.')[1] || '').length; return n >= dec[k] ? s : s + (n ? '' : '.') + '0'.repeat(dec[k] - n); };
    let h = '<details class="tp-data"' + (tableOpen ? ' open' : '') + '><summary>' + esc(t('tp.table')) + ' <small>' + dates.length + '</small></summary>';
    if (!tableOpen) return h + '</details>';
    if (edit) h += '<p class="tp-note">' + esc(t('tp.tableHint')) + '</p>';
    h += '<div class="tp-tw"><table><thead><tr><th>' + esc(t('tp.date')) + '</th>' + ks.map(k => '<th>' + esc(T.label(id, k)) + '</th>').join('') + '</tr></thead><tbody>' +
      dates.map(d => '<tr><th scope="row" dir="ltr">' + d + '</th>' + ks.map(function (k) {
        const p = by[d][k], par = T.param(id, k), tier = p && par && !par.unavailable ? TC.tierOf(p.v, par) : '';
        if (editing && editing.date === d && editing.key === k) return '<td><input type="number" step="any" inputmode="decimal" class="tp-cellin" data-cell value="' + (p ? p.v : '') + '" aria-label="' + esc(T.label(id, k) + ' ' + d) + '"></td>';
        const txt = p ? esc(cell(p.v, k)) : '—', cls = (tier === 'warn' || tier === 'crit' ? ' s-' + tier : '') + (p && p.odd ? ' odd' : '');
        return '<td dir="ltr">' + (edit ? '<button type="button" class="tp-cell' + cls + '" data-edit="' + d + '|' + k + '" aria-label="' + esc(T.label(id, k) + ' ' + d + ': ' + (p ? T.fmt(p.v, k, id) : '—')) + '">' + txt + '</button>' : '<span class="' + cls.trim() + '">' + txt + '</span>') + '</td>';
      }).join('') + '</tr>').join('') + '</tbody></table></div>';
    return h + '</details>';
  }

  /** Put a past figure right. Blank removes it; an emptied day is removed too. */
  function saveCell(date, key, raw) {
    const id = openId, tk = tankById(id), log = (window.KGCLab && window.KGCLab._readings()[id + '_' + date]) || {};
    const v = String(raw).trim() === '' ? null : parseFloat(raw);
    editing = null;
    if ((v !== null && !isFinite(v)) || v === (log[key] == null ? null : Number(log[key]))) { draw('table'); return; }
    if (v !== null && window.KGCEntry) {
      const lim = window.KGCEntryCore.POSSIBLE[key];
      if (lim && (v < lim[0] || v > lim[1]) && v !== 0 && !confirm(t('eg.impossible', { p: T.label(id, key), v: v, a: lim[0], b: lim[1] }) + '\n\n' + t('eg.save', { v: v }))) { draw('table'); return; }
    }
    const rest = Object.keys(log).filter(k => ['tankId', 'date', 'ts', key].indexOf(k) === -1 && log[k] != null && log[k] !== '');
    const ref = database.ref('readings_log/' + id + '_' + date + (v === null && !rest.length ? '' : '/' + key));
    (v === null ? ref.remove() : ref.set(v)).catch(e => alert(t('flux.d.failed') + ' ' + (e.message || '')));
    // the card shows the latest figure, so it follows when this was the one
    if (tk && (tk.fields || []).indexOf(key) !== -1 && tk.measured && tk.measured[key] === date) {
      if (v !== null) tk[key] = v;
      else {
        const older = T.series(id, key).points.filter(p => p.src === 'log' && p.date < date).pop();
        tk[key] = older ? older.v : null;
        tk.measured = Object.assign({}, tk.measured, { [key]: older ? older.date : null });
      }
      saveToStorage(); renderAll();
    }
    draw('table');
  }

  /* ---------------- drawing ---------------- */

  /** One part of the sheet, or all of it. Open forms are only replaced when
      asked for, so a sync from another device never wipes what is being typed. */
  function draw(part) {
    if (!dlg || openId == null) return;
    const id = openId;
    if (part !== 'form') V = model(id);
    const put = (sel, html) => { const el = $(sel); if (el && el.innerHTML !== html) el.innerHTML = html; };
    if (!part || part === 'head') put('.tp-head', headHTML(id));
    if (!part || part === 'data') {
      if (!(document.activeElement && document.activeElement.matches('[data-status]'))) put('.tp-top', factsHTML(id));
      put('.tp-diag', verdicts(id) && window.KGCHints ? window.KGCHints.diagnosisHTML(tankById(id)) : '');
    }
    if (!part || part === 'actions' || part === 'data') {
      if (!(document.activeElement && document.activeElement.closest && document.activeElement.closest('.tp-acts'))) put('.tp-acts', actionsHTML(id));
      else dlg.querySelectorAll('[data-form]').forEach(b => b.setAttribute('aria-expanded', String(form === b.dataset.form)));
    }
    if (!part || part === 'form') put('.tp-formbox', formHTML(id) + (flashMsg ? '<p class="tp-done" role="status">' + esc(flashMsg) + '</p>' : ''));
    if (!part || part === 'data' || part === 'rec') { put('.tp-rec', recorderHTML()); paint(); }
    if (!part || part === 'data' || part === 'events') put('.tp-evbox', eventsHTML(id));
    if ((!part || part === 'data' || part === 'table') && !(editing && part === 'data')) {
      put('.tp-tbl', tableHTML(id));
      const c = $('[data-cell]');
      if (c) { c.focus(); c.select(); }
    }
  }

  function build() {
    dlg = document.createElement('dialog');
    dlg.className = 'tp'; dlg.id = 'tank-profile';
    dlg.setAttribute('aria-labelledby', 'tp-title');
    dlg.innerHTML = '<div class="tp-sheet"><header class="tp-head"></header><div class="tp-body">' +
      '<div class="tp-top"></div><div class="tp-diag"></div><div class="tp-acts"></div><div class="tp-formbox"></div>' +
      '<section class="tp-rec"></section><section class="tp-evbox"></section><section class="tp-tbl"></section></div></div>';
    document.body.appendChild(dlg);

    dlg.addEventListener('close', function () {
      openId = null; form = null; editing = null; active = null; flashMsg = '';
      document.documentElement.classList.remove('tp-open');
      if (!closing && history.state && history.state.tankProfile) history.back();
      closing = false;
    });
    dlg.addEventListener('wheel', e => { if (e.target === dlg) e.preventDefault(); }, { passive: false });
    dlg.addEventListener('mousedown', e => { if (e.target === dlg) dlg.close(); });

    dlg.addEventListener('click', function (e) {
      const on = sel => e.target.closest(sel);
      let b;
      if (on('[data-close]')) return dlg.close();
      if ((b = on('[data-go]'))) return show(Number(b.dataset.go));
      if ((b = on('[data-range]'))) {
        range = Number(b.dataset.range); active = null;
        try { localStorage.setItem('kgc-tank-range', String(range)); } catch (err) {}
        draw('rec'); draw('table');
        const again = $('[data-range="' + range + '"]'); if (again) again.focus();
        return;
      }
      if ((b = on('[data-form]'))) {
        form = form === b.dataset.form ? null : b.dataset.form; flashMsg = '';
        draw('form'); draw('actions');
        const f = $('.tp-form input, .tp-form select'); if (f) f.focus();
        return;
      }
      if (on('[data-form-close]')) { form = null; draw('form'); draw('actions'); return; }
      if ((b = on('[data-page-go]'))) return leave(() => showAppPage(b.dataset.pageGo));
      if (on('[data-card-new]')) return leave(startCard.bind(null, openId));
      if ((b = on('[data-card]'))) return leave(function () { window.KGCActions.focus(b.dataset.card); showAppPage('page-actions'); });
      if (on('[data-more]')) { allEvents = !allEvents; draw('events'); return; }
      if ((b = on('[data-del]'))) {
        if (canEdit() && confirm(t('flux.d.confirmDel'))) database.ref('renewals/' + b.dataset.del).remove();
        return;
      }
      if ((b = on('[data-edit]'))) { const x = b.dataset.edit.split('|'); editing = { date: x[0], key: x[1] }; draw('table'); }
    });
    dlg.addEventListener('submit', e => { e.preventDefault(); submit(); });
    dlg.addEventListener('input', e => { if (e.target.dataset.tp) feedback(e.target); });
    dlg.addEventListener('change', e => { if (e.target.matches('[data-status]')) { setStatus(openId, e.target.value); e.target.className = 'tp-status s-' + e.target.value; } });
    dlg.addEventListener('toggle', e => { if (e.target.matches && e.target.matches('.tp-data') && e.target.open !== tableOpen) { tableOpen = e.target.open; draw('table'); } }, true);
    dlg.addEventListener('focusout', e => { if (e.target.matches('[data-cell]') && editing) saveCell(editing.date, editing.key, e.target.value); });

    // reading the strips
    const chart = e => e.target.closest('.tp-chart[data-lane]');
    dlg.addEventListener('pointermove', function (e) { if (chart(e)) mark(dayAt(e.clientX), false, e.clientY); else if (active != null && e.pointerType === 'mouse') mark(null); });
    dlg.addEventListener('pointerdown', function (e) { if (chart(e)) mark(dayAt(e.clientX), false, e.clientY); });
    dlg.addEventListener('focusout', e => { if (e.target.matches('.tp-lanes')) mark(null); });
    dlg.addEventListener('keydown', function (e) {
      if (e.target.matches('[data-cell]')) {
        if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editing = null; draw('table'); }
        return;
      }
      if (!e.target.matches('.tp-lanes') || !V.days.length) return;
      const i = active == null ? V.days.length : V.days.indexOf(active);
      // the time axis runs left to right in both languages
      const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: V.days.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      mark(V.days[Math.max(0, Math.min(V.days.length - 1, to))], true);
    });
    if (window.ResizeObserver) {
      let w = 0;
      new ResizeObserver(function () { const c = $('.tp-chart[data-lane]'); if (c && c.clientWidth !== w) { w = c.clientWidth; paint(); } }).observe($('.tp-body'));
    }
  }

  function startCard(id) {
    const tk = tankById(id), vals = {}, bad = [];
    let day = '';
    T.paramsFor(id).forEach(function (p) {
      if (p.unavailable || !tk || !TC.isReading(tk[p.key])) return;
      vals[p.key] = Number(tk[p.key]);
      const m = (tk.measured || {})[p.key]; if (m && m > day) day = m;
      const tier = TC.tierOf(tk[p.key], p);
      if (tier === 'warn' || tier === 'crit') bad.push(T.label(id, p.key) + ' ' + T.fmt(tk[p.key], p.key, id) + ' (' + rangeText(p) + ')');
    });
    window.KGCActions.startNew({ tankId: id, reason: bad.join(' · '), readings: vals, sampleDate: day || T.todayKey() });
    showAppPage('page-actions');
  }

  /** Close first, then act: the browser's Back entry is gone before the page changes. */
  function leave(fn) {
    const wait = !!(history.state && history.state.tankProfile);
    dlg.close();
    if (!wait) return fn();
    let ran = false;
    const go = () => { if (!ran) { ran = true; window.removeEventListener('popstate', go); fn(); } };
    window.addEventListener('popstate', go);
    setTimeout(go, 400);
  }
  window.addEventListener('popstate', function () {
    if (dlg && dlg.open && !(history.state && history.state.tankProfile)) { closing = true; dlg.close(); }
  });

  function show(id) {
    openId = Number(id); form = null; editing = null; active = null; allEvents = false; flashMsg = '';
    draw();
    $('.tp-body').scrollTop = 0;
  }
  function open(id, o) {
    id = Number(id);
    if (!allowed() || !tankById(id)) return;
    if (!dlg) build();
    const fresh = !dlg.open;
    if (fresh) {
      dlg.showModal();
      document.documentElement.classList.add('tp-open');
      try { history.pushState({ tankProfile: true }, ''); } catch (e) {}
    }
    show(id);
    if (o && o.form && canEdit()) { form = o.form; draw('form'); draw('actions'); const f = $('.tp-form input'); if (f) f.focus(); }
    else if (fresh) { const c = $('[data-close]'); if (c) c.focus({ focusVisible: false }); }
  }

  // anything on the page can offer a bath: <button data-tank-open="10">
  document.addEventListener('click', function (e) {
    const b = e.target.closest && e.target.closest('[data-tank-open]');
    if (b) open(b.dataset.tankOpen, { form: b.dataset.tankForm });
  });
  T.onChange(() => { if (dlg && dlg.open) { draw('head'); draw('data'); } });

  window.KGCProfile = { open: open, allowed: allowed, verdicts: verdicts, words: words, basis: basis, rangeText: rangeText, fieldsOf: fieldsOf, startCard: startCard };
})();
