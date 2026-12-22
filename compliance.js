/* ============================================================
   Compliance map — share of readings inside the limits, week by week
   ------------------------------------------------------------
   Standards page. One row per bath, one square per plant week (Sunday to
   Saturday), darker for a higher share in range. Pointing at a square, or
   moving to it with the arrow keys, names it; the table holds the same
   figures. Reads through KGCTank and writes nothing.
   ============================================================ */
(function () {
  'use strict';
  const T = window.KGCTank, TC = window.KGCTrend, mount = document.getElementById('compliance-map');
  if (!T || !TC || !mount || typeof IS_EDITOR === 'undefined' || !IS_EDITOR) return;
  const WEEKS = 12;
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  let at = null, asTable = false;

  function data() {
    const start = TC.weekStart(T.today()), weeks = [];
    for (let i = WEEKS - 1; i >= 0; i--) weeks.push(start - i * 7);
    const rows = tanks.slice().sort((a, b) => a.id - b.id).filter(x => T.paramsFor(x.id).length && x.id !== 11).map(function (x) {
      return { id: x.id, name: tankLabel(x.name), cells: weeks.map(w => T.compliance(x.id, null, w, w + 6)), all: T.compliance(x.id, null, weeks[0], T.today()) };
    }).filter(r => r.all.n);
    return { weeks: weeks, rows: rows };
  }
  const short = d => TC.dateOf(d).slice(5);
  const step = p => (p == null ? '' : p >= 90 ? 4 : p >= 70 ? 3 : p >= 50 ? 2 : p >= 25 ? 1 : 0);
  const words = (r, i, d) => (r.cells[i].n ? t('cm.cell', { t: r.name, a: short(d.weeks[i]), b: short(d.weeks[i] + 6), p: r.cells[i].pct, g: r.cells[i].good, n: r.cells[i].n }) : t('cm.none', { t: r.name, a: short(d.weeks[i]), b: short(d.weeks[i] + 6) }));

  let cur = null;
  function render() {
    const page = document.getElementById('page-standards');
    if (page && !page.offsetParent && page.offsetHeight === 0) { mount.dataset.stale = '1'; return; }
    delete mount.dataset.stale;
    const d = cur = data();
    if (!d.rows.length) { mount.innerHTML = '<h3>' + esc(t('cm.title')) + '</h3><p class="tp-empty">' + esc(t('cm.empty')) + '</p>'; return; }
    const grid = asTable
      ? '<div class="tablewrap"><table><thead><tr><th>' + esc(t('lab.col.tank')) + '</th>' + d.weeks.map(w => '<th><bdi dir="ltr">' + short(w) + '</bdi></th>').join('') + '<th>' + esc(t('cm.all')) + '</th></tr></thead><tbody>' +
        d.rows.map(r => '<tr><td class="name">' + esc(r.name) + '</td>' + r.cells.map(c => '<td class="num">' + (c.n ? c.pct + '%' : '—') + '</td>').join('') + '<td class="num"><b>' + r.all.pct + '%</b></td></tr>').join('') + '</tbody></table></div>'
      : '<div class="cm-scroll"><div class="cm-grid" role="grid" aria-label="' + esc(t('cm.title')) + '" style="--w:' + WEEKS + '"><div role="row" class="cm-r cm-head"><span role="columnheader"></span>' +
        d.weeks.map((w, i) => '<span role="columnheader">' + (i % 2 === WEEKS % 2 ? '<bdi dir="ltr">' + short(w) + '</bdi>' : '') + '</span>').join('') + '<span role="columnheader">' + esc(t('cm.all')) + '</span></div>' +
        d.rows.map((r, y) => '<div role="row" class="cm-r"><span role="rowheader">' + esc(r.name) + '</span>' +
          r.cells.map((c, x) => '<span role="gridcell" class="cm-c s' + step(c.pct) + '" data-y="' + y + '" data-x="' + x + '" tabindex="' + (y === 0 && x === WEEKS - 1 ? 0 : -1) + '" aria-label="' + esc(words(r, x, d)) + '"></span>').join('') +
          '<b role="gridcell"><bdi dir="ltr">' + r.all.pct + '%</bdi></b></div>').join('') + '</div></div>' +
        '<div class="cm-foot"><p class="cm-read" aria-hidden="true"></p><p class="cm-key">' + [0, 1, 2, 3, 4].map(i => '<i class="cm-c s' + i + '"></i><bdi dir="ltr">' + ['<25%', '25–49', '50–69', '70–89', '≥90%'][i] + '</bdi>').join(' ') + '<i class="cm-c s"></i>' + esc(t('cm.noRead')) + '</p></div>';
    mount.innerHTML = '<div class="cm-h"><div><h3>' + esc(t('cm.title')) + '</h3><p>' + esc(t('cm.sub', { n: WEEKS })) + '</p></div><button type="button" class="btn mini ghost" data-cm-table>' + esc(t(asTable ? 'cm.asMap' : 'cm.asTable')) + '</button></div>' + grid;
    show(at);
    // on a narrow screen the newest weeks are the ones to open on
    const sc = mount.querySelector('.cm-scroll');
    if (sc && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = (document.documentElement.dir === 'rtl' ? -1 : 1) * sc.scrollWidth;
  }
  function show(p) {
    const el = mount.querySelector('.cm-read');
    if (!el || !cur) return;
    mount.querySelectorAll('.cm-c.on').forEach(x => x.classList.remove('on'));
    const cell = p && mount.querySelector('[data-y="' + p.y + '"][data-x="' + p.x + '"]');
    at = cell ? p : null;
    if (cell) cell.classList.add('on');
    el.textContent = cell ? words(cur.rows[p.y], p.x, cur) : t('cm.hint');
  }
  const cellOf = e => { const c = e.target.closest && e.target.closest('[data-x]'); return c ? { y: +c.dataset.y, x: +c.dataset.x } : null; };
  ['pointerover', 'click', 'focusin'].forEach(n => mount.addEventListener(n, function (e) {
    if (n === 'click' && e.target.closest('[data-cm-table]')) { asTable = !asTable; render(); mount.querySelector('[data-cm-table]').focus(); return; }
    const p = cellOf(e); if (p) show(p);
  }));
  mount.addEventListener('pointerleave', () => show(null));
  mount.addEventListener('keydown', function (e) {
    const p = cellOf(e), rtl = document.documentElement.dir === 'rtl' ? -1 : 1;
    const go = { ArrowRight: [rtl, 0], ArrowLeft: [-rtl, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!p || !go) return;
    e.preventDefault();
    const to = mount.querySelector('[data-y="' + (p.y + go[1]) + '"][data-x="' + (p.x + go[0]) + '"]');
    if (to) { e.target.tabIndex = -1; to.tabIndex = 0; to.focus(); }
  });
  T.onChange(render);
  // the page draws only while it is on screen
  const page = document.getElementById('page-standards');
  if (page && window.ResizeObserver) new ResizeObserver(() => { if (mount.dataset.stale && page.offsetHeight) render(); }).observe(page);
  render();
  window.KGCCompliance = { render: render };
})();
