/* ============================================================
   Line map and early warning
   ------------------------------------------------------------
   Line map: the whole line at one glance, above the tank cards. Twelve
   baths in the order the steel meets them (first bath on the right, as on
   the floor), each with the one reading that decides its state, and the
   batches now in the line hanging over the bath they are in.

   Early warning: readings that are still inside their limit and will leave
   it within ten days at the rate they are moving. Shown to the engineer on
   the tasks page, before anything is out of range.

   Read only. Depends on tanks, tankLabel(), normalizeStatus(), and on
   KGCTank, KGCTrend, KGCProfile. Uses KGCProduction, KGCMgr when loaded.
   ============================================================ */
(function () {
  'use strict';
  const T = window.KGCTank, TC = window.KGCTrend, P = window.KGCProfile;
  if (!T || !TC || !P) return;

  const LEAD = { 1: 'conc', 2: 'ph', 3: 'acidPercent', 4: 'acidPercent', 5: 'acidPercent', 6: 'acidPercent', 7: 'acidPercent', 8: 'acidPercent', 9: 'ph', 10: 'ph', 11: 't', 12: 'temp' };
  const STAGE = { degreasing: [1, 1], rinse_pre_acid: [2, 2], acid: [3, 6], rinse_post_acid: [9, 9], flux: [10, 10], drying: [11, 11], zinc: [12, 12] };
  // the exact bath, once the crew has said which one the batch went into
  const PTANK = { acid_1: 3, acid_2: 4, acid_3: 5, acid_4: 6, stripping: 7, rinse_1: 2, rinse_2: 9 };
  const RANK = { crit: 3, warn: 2, good: 1 };
  const STALE = 7;                              // days before a figure is called old
  const SHOWN = window.innerWidth < 720 ? 3 : 5;
  let warnAll = false;

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const ltr = s => '<bdi dir="ltr">' + esc(s) + '</bdi>';
  const editor = () => typeof IS_EDITOR !== 'undefined' && IS_EDITOR;
  const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';

  /** The reading that decides how a bath stands: its worst one, else its main one. */
  function deciding(id, judged) {
    let best = null;
    if (judged) T.paramsFor(id).forEach(function (p) {
      const v = T.current(id, p.key);
      if (p.unavailable || !TC.isReading(v)) return;
      const tier = TC.tierOf(v, p), rank = (RANK[tier] || 0) * 2 + (p.key === LEAD[id] ? 1 : 0);
      if (!best || rank > best.rank) best = { key: p.key, v: v, tier: tier, rank: rank };
    });
    if (best) return best;
    const v = T.current(id, LEAD[id]);
    return TC.isReading(v) ? { key: LEAD[id], v: v, tier: '' } : null;
  }
  function ageOf(id, key) {
    const pts = T.series(id, key).points;
    return pts.length ? T.today() - Math.floor(pts[pts.length - 1].d) : null;
  }

  const short = (id, k) => (id === 12 && k === 'temp' ? t('f.temp') : T.label(id, k));
  function stationHTML(tk, i) {
    const id = tk.id, st = normalizeStatus(tk.status), off = st === 'maintenance' || st === 'out_of_service';
    const judged = P.verdicts(id), r = deciding(id, judged);
    const tier = judged && !off && r ? r.tier : '', bad = tier === 'warn' || tier === 'crit';
    const near = judged && !off && !bad ? T.soonest(id) : null, age = r ? ageOf(id, r.key) : null;
    const word = off || (st === 'needs_review' && !bad) ? t('st.' + st) : tier ? t('spec.tier.' + tier) : r ? '' : t('lm.none');
    const cls = off ? 'off' : bad ? tier : st === 'needs_review' ? 'warn' : tier || 'plain';
    const inner = '<span class="lm-top"><i class="lm-no">' + id + '</i><span class="lm-name">' + esc(tankLabel(tk.name)) + '</span></span>' +
      '<span class="lm-tank"><b dir="ltr">' + (r ? esc(T.fmt(r.v, r.key, id)) : '—') + '</b>' +
        '<small>' + (r ? esc(short(id, r.key)) : '&nbsp;') + '</small></span>' +
      '<span class="lm-foot"><span class="lm-word">' + esc(word) + '</span>' +
        (near ? '<span class="lm-near" title="' + esc(T.label(id, near.key)) + '">' + (near.key === r.key ? '' : esc(short(id, near.key)) + ' ') + '<span>' + CLOCK + ' ' + esc(T.days(near.days)) + '</span></span>'
          : age != null && age >= STALE ? '<span class="lm-age">' + esc(T.ago(age)) + '</span>' : '') + '</span>';
    const attrs = 'class="lm-st lm-' + cls + '" style="--col:' + (i + 1) + '"';
    return '<li>' + (P.allowed()
      ? '<button type="button" ' + attrs + ' data-tank-open="' + id + '">' + inner + '</button>'
      : '<div ' + attrs + '>' + inner + '</div>') + '</li>';
  }

  /* the batches in the line, over the bath each one is in */
  function railHTML() {
    const all = window.KGCProduction ? window.KGCProduction._batches() || {} : {};
    const act = Object.keys(all).map(k => all[k]).filter(b => b && b.status === 'active');
    if (!act.length) return '';
    const over = [], other = [];
    act.forEach(function (b) {
      const segs = b.segments || [], s = segs[segs.length - 1];
      if (!s) return;
      const mins = Math.max(0, Math.round((Date.now() - s.startTs) / 60000));
      const time = mins < 60 ? mins + t('u.m') : mins < 1440 ? Math.floor(mins / 60) + t('u.h') : T.days(mins / 1440);
      const x = { no: b.batchNumber, time: time, at: PTANK[s.tank] ? [PTANK[s.tank], PTANK[s.tank]] : STAGE[s.stageKey], stage: t('pt.stage.' + s.stageKey) };
      (x.at ? over : other).push(x);
    });
    const chip = b => '<b dir="ltr">' + esc(b.no) + '</b> ' + esc(b.time);
    const groups = {};
    over.forEach(b => (groups[b.at.join('/')] = groups[b.at.join('/')] || []).push(b));
    return '<div class="lm-rail" aria-label="' + esc(t('lm.batches')) + '" role="group">' + Object.keys(groups).map(function (k) {
      const g = groups[k], a = g[0].at;
      return '<div class="lm-load" style="grid-column:' + a[0] + ' / ' + (a[1] + 1) + '"><span class="lm-stage">' + esc(g[0].stage) + '</span>' +
        g.slice(0, 2).map(b => '<span class="lm-batch">' + chip(b) + '</span>').join('') + (g.length > 2 ? '<span class="lm-batch">+' + (g.length - 2) + '</span>' : '') + '</div>';
    }).join('') + '</div>' +
      (other.length ? '<p class="lm-other">' + other.map(b => '<span>' + esc(b.stage) + ': ' + chip(b) + '</span>').join('') + '</p>' : '');
  }

  function renderMap() {
    const m = document.getElementById('line-map');
    if (!m || typeof tanks === 'undefined') return;
    const on = !window.KGCMgr || window.KGCMgr.isOn('linemap');
    if (!on && !editor()) { m.innerHTML = ''; return; }
    if (m.contains(document.activeElement) && document.activeElement !== m) { const id = document.activeElement.dataset.tankOpen; draw(); const b = m.querySelector('[data-tank-open="' + id + '"]'); if (b) b.focus(); }
    else draw();
    function draw() {
      const html = railHTML() + '<ol class="lm-line">' + tanks.slice().sort((a, b) => a.id - b.id).map(stationHTML).join('') + '</ol>';
      const full = on ? html : '<div class="mg-off" data-off-label="' + esc(t('mg.hiddenTag')) + '">' + html + '</div>';
      if (m._html !== full) { m.innerHTML = full; m._html = full; }
    }
  }

  /* ---------------- early warning ---------------- */

  function renderWarn() {
    const m = document.getElementById('early-warning');
    if (!m) return;
    const list = editor() ? T.warnings() : [];
    if (!list.length) { m.innerHTML = ''; return; }
    const row = function (f) {
      const w = P.words(f, f.tankId), u = f.key === 'acidPercent' ? '' : T.unit(f.tankId, f.key), tk = tanks.find(x => x.id === f.tankId);
      return '<li><button type="button" class="ew-row' + (f.due || f.days <= 3 ? ' ew-now' : '') + '" data-tank-open="' + f.tankId + '">' +
        CLOCK + '<span class="ew-main"><b>' + esc(tankLabel(tk.name)) + '</b> <span>' + esc(T.label(f.tankId, f.key)) + ' ' + ltr(T.fmt(f.last, f.key, f.tankId)) + (u ? ' ' + ltr(u) : '') + '</span></span>' +
        '<span class="ew-when">' + w.main + '</span>' +
        '<span class="ew-basis">' + (w.sub ? w.sub + ' · ' : '') + esc(P.basis(f)) + '</span></button></li>';
    };
    m.innerHTML = '<section class="ew"><h3>' + esc(t('ew.title')) + '</h3><p>' + esc(t('ew.sub', { n: T.WATCH_DAYS })) + '</p>' +
      '<ul>' + (warnAll ? list : list.slice(0, SHOWN)).map(row).join('') + '</ul>' +
      (list.length > SHOWN ? '<button type="button" class="btn mini ghost" data-ew-more>' + esc(warnAll ? t('tp.less') : t('tp.more', { n: list.length - SHOWN })) + '</button>' : '') + '</section>';
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-ew-more]')) { warnAll = !warnAll; renderWarn(); const b = document.querySelector('[data-ew-more]'); if (b) b.focus(); }
  });

  const render = () => { renderMap(); renderWarn(); };
  T.onChange(render);
  database.ref('production').on('value', () => setTimeout(renderMap, 0));
  database.ref('mgr_settings/show').on('value', () => setTimeout(renderMap, 0));
  setInterval(renderMap, 60000);                // batch minutes
  window.KGCLineMap = { render: render };
})();
