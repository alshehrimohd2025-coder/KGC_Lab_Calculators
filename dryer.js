/* ============================================================
   Dryer status — one answer a day
   ------------------------------------------------------------
   A dryer breakdown sends wet steel into the kettle (more spatter, ash
   and dross), so it raises zinc consumption, but the plant never wrote
   down which days the dryer was down. Without that, breakdown days could
   not be compared with normal days.

   This asks the engineer once a day, at the top of "My tasks today",
   whether the dryer ran normally, and keeps asking for any of the last
   three days left unanswered. Answers are stored on their own at
   dryer_log/<YYYY-MM-DD> = { status: 'ok' | 'down', hours, note, ts }
   — not inside zinc_daily, which the production-report import rewrites
   day by day and would wipe them.

   The zinc page shows the last 30 days and, once there are enough days
   of each kind, zinc consumption on breakdown days against normal days.
   ============================================================ */
(function () {
  'use strict';
  if (typeof database === 'undefined') return;

  const START = '2027-01-01';        // recording starts with the new year; nothing is asked before it
  const LOOKBACK = 3;                // today plus the two days before it
  const MIN_DAYS = 3;                // per group, before a comparison is shown

  let log = {}, days = {}, editing = null, lastAuth = null, reask = null;

  const T = (k, v) => (typeof t === 'function' ? t(k, v) : k);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (typeof v === 'number' ? v : parseFloat(v)) || 0;
  const ymd = d => d.toLocaleDateString('en-CA');
  const canEdit = () => typeof IS_EDITOR !== 'undefined' && IS_EDITOR && typeof IS_AUTHED !== 'undefined' && IS_AUTHED;

  function dayLabel(date) {
    const today = ymd(new Date());
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (date === today) return T('dr.today');
    if (date === ymd(y)) return T('dr.yesterday');
    return date;
  }

  /** Days from START within the look-back window that have no answer, oldest first. */
  function pending() {
    const out = [];
    for (let i = LOOKBACK - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = ymd(d);
      if (k >= START && (!log[k] || k === reask)) out.push(k);
    }
    return out;
  }

  /* ---------------- the daily question (tasks page) ---------------- */

  function askHTML(date) {
    const open = editing === date;
    return '<div class="dr-q" data-date="' + date + '">' +
      '<div class="dr-q-text"><b>' + esc(T('dr.ask', { d: dayLabel(date) })) + '</b></div>' +
      (open
        ? '<div class="dr-form">' +
            '<label>' + esc(T('dr.hours')) + ' <input type="number" min="0" max="24" step="0.5" class="dr-hours" inputmode="decimal"></label>' +
            '<input type="text" class="dr-note" placeholder="' + esc(T('dr.notePh')) + '">' +
            '<button type="button" class="btn mini" data-save-down="' + date + '">' + esc(T('dr.save')) + '</button>' +
            '<button type="button" class="btn mini ghost" data-cancel="1">' + esc(T('dr.cancel')) + '</button>' +
          '</div>'
        : '<div class="dr-btns">' +
            '<button type="button" class="btn mini" data-ok="' + date + '">' + esc(T('dr.ok')) + '</button>' +
            '<button type="button" class="btn mini warn" data-down="' + date + '">' + esc(T('dr.down')) + '</button>' +
          '</div>') +
    '</div>';
  }

  function statusText(r) {
    if (!r) return T('dr.unknown');
    if (r.status === 'ok') return T('dr.wasOk');
    return T('dr.wasDown', { h: r.hours ? r.hours : '?' }) + (r.note ? ' — ' + r.note : '');
  }

  function renderAsk() {
    const mount = document.getElementById('dryer-ask');
    if (!mount) return;
    if (!canEdit()) { mount.innerHTML = ''; return; }
    const a = document.activeElement;
    if (a && mount.contains(a) && a.tagName === 'INPUT') return;   // keep a half-typed entry
    const p = pending();
    const today = ymd(new Date());
    if (p.length) {
      mount.innerHTML = '<div class="dr-card">' +
        '<div class="dr-head">' + esc(T('dr.title')) + '<span>' + esc(T('dr.why')) + '</span></div>' +
        p.map(askHTML).join('') + '<p class="dr-msg"></p></div>';
    } else if (today < START && !log[today]) {
      mount.innerHTML = '';                        // nothing is asked before START, so nothing is done either
    } else {
      mount.innerHTML = '<div class="dr-done">✓ ' + esc(T('dr.doneLine', { s: statusText(log[today]) })) +
        ' <button type="button" class="linkbtn" data-edit="' + today + '">' + esc(T('dr.change')) + '</button></div>';
    }
  }

  function save(date, rec) {
    rec.ts = Date.now();
    return database.ref('dryer_log/' + date).set(rec).catch(function (e) {
      const m = document.querySelector('#dryer-ask .dr-msg');
      if (m) m.textContent = T('dr.err') + ' ' + (e && e.message || e);
    });
  }

  document.addEventListener('click', function (e) {
    const b = e.target.closest && e.target.closest('#dryer-ask button');
    if (!b) return;
    if (b.dataset.ok) { editing = null; reask = null; save(b.dataset.ok, { status: 'ok' }); }
    else if (b.dataset.down) { editing = b.dataset.down; renderAsk(); const h = document.querySelector('#dryer-ask .dr-hours'); if (h) h.focus(); }
    else if (b.dataset.cancel) { editing = null; reask = null; renderAsk(); }
    else if (b.dataset.saveDown) {
      const q = b.closest('.dr-q');
      const hours = num(q.querySelector('.dr-hours').value);
      const note = q.querySelector('.dr-note').value.trim();
      editing = null; reask = null;
      if (document.activeElement) document.activeElement.blur();
      save(b.dataset.saveDown, { status: 'down', hours: hours || null, note: note || null });
    } else if (b.dataset.edit) {
      // ask today's question again; the stored answer stays until a new one is saved
      reask = b.dataset.edit;
      renderAsk();
    }
  });

  /* ---------------- history and comparison (zinc page) ---------------- */

  function renderPanel() {
    const mount = document.getElementById('dryer-panel');
    if (!mount) return;
    const cells = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = ymd(d), r = log[k];
      const cls = !r ? 'na' : r.status === 'ok' ? 'ok' : 'down';
      const tip = k + ' — ' + (k < START ? T('dr.before') : statusText(r));
      cells.push('<span class="dr-cell ' + (k < START ? 'pre' : cls) + '" title="' + esc(tip) + '"></span>');
    }
    // consumption on days of each kind, weighted by tonnage like the monthly figures
    const g = { ok: { kg: 0, zn: 0, n: 0 }, down: { kg: 0, zn: 0, n: 0 } };
    Object.keys(log).forEach(function (k) {
      const r = log[k], d = days[k];
      if (!r || !d || (r.status !== 'ok' && r.status !== 'down')) return;
      const kg = num(d.dayTon) + num(d.nightTon);
      const zn = num(d.dayPct) / 100 * num(d.dayTon) + num(d.nightPct) / 100 * num(d.nightTon);
      if (kg > 0 && zn > 0) { g[r.status].kg += kg; g[r.status].zn += zn; g[r.status].n++; }
    });
    const kgt = x => x.kg ? (x.zn / x.kg * 1000).toFixed(1) : '—';
    const ready = g.ok.n >= MIN_DAYS && g.down.n >= MIN_DAYS;
    const downDays = Object.keys(log).filter(k => log[k] && log[k].status === 'down').length;
    mount.innerHTML = '<div class="dr-panel">' +
      '<div class="dr-head">' + esc(T('dr.panelTitle')) + '<span>' + esc(T('dr.panelSub', { n: downDays })) + '</span></div>' +
      '<div class="dr-strip">' + cells.join('') + '</div>' +
      '<div class="dr-key"><span><i class="dr-cell ok"></i>' + esc(T('dr.kOk')) + '</span><span><i class="dr-cell down"></i>' + esc(T('dr.kDown')) + '</span><span><i class="dr-cell na"></i>' + esc(T('dr.kNa')) + '</span></div>' +
      (ready
        ? '<div class="dr-cmp"><div><span>' + esc(T('dr.cOk', { n: g.ok.n })) + '</span><b>' + kgt(g.ok) + '</b> kg/t</div>' +
          '<div class="down"><span>' + esc(T('dr.cDown', { n: g.down.n })) + '</span><b>' + kgt(g.down) + '</b> kg/t</div></div>'
        : '<p class="dr-wait">' + esc(ymd(new Date()) < START ? T('dr.starts', { d: START }) : T('dr.wait', { a: g.ok.n, b: g.down.n, m: MIN_DAYS })) + '</p>') +
      '</div>';
  }

  function renderAll() { renderAsk(); renderPanel(); }

  database.ref('dryer_log').on('value', function (s) {
    log = s.val() || {};
    renderAll();
  });
  database.ref('zinc_daily').on('value', function (s) { days = s.val() || {}; renderPanel(); });

  // the editor's sign-in arrives after load; the date can roll over on a page left open
  let lastDay = ymd(new Date());
  setInterval(function () {
    const a = canEdit(), d = ymd(new Date());
    if (a !== lastAuth || d !== lastDay) { lastAuth = a; lastDay = d; renderAll(); }
  }, 1500);
  if (window.I18N && I18N.onChange) I18N.onChange(renderAll);
  document.addEventListener('kgc:pagechange', renderAll);

  window.KGCDryer = { log: () => log, render: renderAll };
})();
