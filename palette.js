/* ============================================================
   Search and quick entry — one box for the whole site (editor only)
   ------------------------------------------------------------
   Ctrl+K or "/" from anywhere. Type a line the way it is said in the lab —
   "فلكس ph 4.8 حديد 1.2" — see what it was read as, press Enter, and the
   reading is saved for today; the box clears for the next bath. The same
   box opens any tank profile, page or form by name.

   Nothing is saved from the text alone: every option says exactly what it
   will write, against the last reading, before Enter is pressed.

   The reading of the line is in entry_core.js. Writes go through
   recordTankReadings() in index.html.
   ============================================================ */
(function () {
  'use strict';
  const C = window.KGCEntryCore, T = window.KGCTank, TC = window.KGCTrend, P = window.KGCProfile;
  if (!C || !T || !P || typeof IS_EDITOR === 'undefined' || !IS_EDITOR) return;

  let dlg = null, box = null, items = [], at = 0, saved = [];

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const ltr = s => '<bdi dir="ltr">' + esc(s) + '</bdi>';
  const signedIn = () => typeof IS_AUTHED !== 'undefined' && IS_AUTHED;
  const tankById = id => tanks.find(x => x.id === Number(id));
  const name = id => tankLabel(tankById(id).name);
  const I = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const ICON = {
    save: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), tank: I('<path d="M5 5v11a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V5"/><path d="M5 10h14"/>'),
    page: I('<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/>'), edit: I('<path d="M12 5v14M5 12h14"/>'), find: I('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>')
  };

  /* ---------------- what the text could mean ---------------- */

  const PAGES = [
    ['page-tasks', 'nav.tab.tasks', 'مهام tasks today'], ['page-tanks', 'nav.tanks', 'لوحه احواض dashboard tanks'], ['page-timing', 'nav.timing', 'زمن انتاج دفعات timing batches'],
    ['page-acid', 'nav.acid', 'معايره حمض titration'], ['page-pickling', 'nav.pickling', 'تخليل اضافه حمض pickling acid addition'], ['page-ironcap', 'nav.ironcap', 'سعه حديد iron'],
    ['page-flux', 'nav.flux', 'فلكس امونيا بيروكسيد ملح flux ammonia peroxide salt'], ['page-lab', 'nav.lab', 'صحه احواض مخزون inventory stock'], ['page-kettle', 'nav.kettle', 'حمام زنك معايره اجهزه calibration kettle'],
    ['page-standards', 'nav.standards', 'معايير حدود standards limits'], ['page-coating', 'nav.coating', 'سماكه طلاء coating thickness'], ['page-zinc', 'nav.zinc', 'زنك استهلاك zinc consumption'],
    ['page-zincbal', 'nav.zincbal', 'ميزان زنك balance'], ['page-actions', 'nav.actions', 'معالجه اجراء بطاقه actions treatment'], ['page-weekly', 'nav.weekly', 'تقرير اسبوعي weekly report']
  ];
  const label = (k, id) => { const s = t(k); return s === k ? id.slice(5) : s; };
  const hits = (q, hay) => { const h = C.fold(hay); return q.every(w => h.indexOf(w) !== -1); };

  function saveOption(id, vals) {
    const ks = Object.keys(vals);
    const parts = ks.map(function (k) {
      const p = T.param(id, k), tier = p && !p.unavailable ? TC.tierOf(vals[k], p) : '', last = window.KGCEntry.lastReading(id, k), q = window.KGCEntry.question(id, k, vals[k]);
      const cur = last ? last.v : T.current(id, k);
      return '<span class="cmd-r"><span>' + esc(T.label(id, k)) + '</span> <b dir="ltr">' + esc(vals[k]) + '</b>' +
        (q ? ' <em class="s-crit">' + esc(q.suggest != null ? t('eg.short', { v: q.suggest }) : t('eg.shortNo')) + '</em>'
          : tier === 'good' || tier === 'warn' || tier === 'crit' ? ' <em class="s-' + tier + '">' + esc(t('spec.tier.' + tier)) + '</em>' : '') +
        (TC.isReading(cur) ? ' <small>' + (last ? t('tp.was', { v: ltr(T.fmt(cur, k, id)), d: T.ago(T.today() - Math.floor(last.d)) }) : t('tp.wasOnly', { v: ltr(T.fmt(cur, k, id)) })) + '</small>' : '') + '</span>';
    }).join('');
    return { icon: ICON.save, html: '<b>' + esc(t('cmd.save', { t: name(id) })) + '</b>' + parts, save: true, run: function () {
      if (!signedIn()) { note(t('tp.signin'), true); return; }
      if (!window.KGCEntry.confirmReadings(id, vals)) return;
      recordTankReadings(id, vals);
      saved.unshift({ id: id, text: ks.map(k => T.label(id, k) + ' ' + vals[k]).join(' · ') });
      box.value = ''; suggest(); note(t('cmd.saved', { t: name(id) }));
    } };
  }
  const openTank = (id, form) => ({ icon: form ? ICON.edit : ICON.tank, html: '<b>' + esc(form ? t('cmd.enter', { t: name(id) }) : name(id)) + '</b>', run: () => leave(() => P.open(id, form ? { form: form } : null)) });
  const openPage = p => ({ icon: ICON.page, html: '<b>' + esc(label(p[1], p[0])) + '</b>', run: () => leave(() => showAppPage(p[0])) });

  /** Could this bare figure be that reading of that bath? */
  function fits(id, k, v) {
    const lim = C.POSSIBLE[k];
    if (!lim || v < lim[0] || v > lim[1] || v <= 0) return false;
    const last = window.KGCEntry.lastReading(id, k), cur = last ? last.v : T.current(id, k);
    return TC.isReading(cur) ? v / cur < 2.5 && v / cur > 0.4 : true;
  }

  function options(text) {
    const q = text.trim(), out = [];
    if (!q) return PAGES.slice(0, 6).map(openPage);
    const r = C.parse(q, { fields: P.fieldsOf }), id = r.tankId;
    const vals = {}; r.pairs.forEach(p => { vals[p.key] = p.v; });
    const ks = Object.keys(vals);
    if (id != null) {
      const own = P.fieldsOf(id), mine = {};
      ks.filter(k => own.indexOf(k) !== -1).forEach(k => { mine[k] = vals[k]; });
      if (Object.keys(mine).length && !r.bare.length && !r.unknown.length) out.push(saveOption(id, mine));
      else if (!ks.length && r.bare.length === 1) own.filter(k => fits(id, k, r.bare[0])).forEach(k => out.push(saveOption(id, { [k]: r.bare[0] })));
      if (own.length && !out.length) out.push(openTank(id, 'read'));
      out.push(openTank(id));
      if (id === 12) out.push(openPage(PAGES.find(p => p[0] === 'page-kettle')));
    } else if (ks.length && !r.unknown.length && !r.bare.length) {
      // a reading with no bath named: every bath that takes it, the likely ones first
      tanks.map(x => x.id).filter(i => ks.every(k => P.fieldsOf(i).indexOf(k) !== -1))
        .sort((a, b) => ks.filter(k => fits(b, k, vals[k])).length - ks.filter(k => fits(a, k, vals[k])).length || a - b)
        .slice(0, 8).forEach(i => out.push(saveOption(i, vals)));
    }
    const words = C.words(q).filter(w => w.length > 1);
    if (words.length) {
      if (id == null) tanks.filter(x => hits(words, x.name + ' ' + tankLabel(x.name))).forEach(x => out.push(openTank(x.id)));
      PAGES.filter(p => hits(words, label(p[1], p[0]) + ' ' + p[2])).slice(0, 5).forEach(p => out.push(openPage(p)));
    }
    return out;
  }

  /* ---------------- the box ---------------- */

  function note(msg, bad) { const n = dlg.querySelector('.cmd-note'); n.textContent = msg || ''; n.classList.toggle('bad', !!bad); }
  function suggest() {
    items = options(box.value); at = 0;
    const list = dlg.querySelector('.cmd-list');
    list.innerHTML = items.length ? items.map((x, i) => '<li role="option" id="cmd-o' + i + '" data-i="' + i + '" class="' + (x.save ? 'cmd-save' : '') + '">' + x.icon + '<div>' + x.html + '</div></li>').join('')
      : '<li class="cmd-none">' + esc(t('cmd.none')) + '</li>';
    dlg.querySelector('.cmd-done').innerHTML = saved.length ? '<h3>' + esc(t('cmd.session')) + '</h3>' + saved.slice(0, 5).map(s => '<p><b>' + esc(name(s.id)) + '</b> ' + ltr(s.text) + '</p>').join('') : '';
    dlg.querySelector('.cmd-help').hidden = !!box.value.trim();
    pick(0);
  }
  function pick(i) {
    at = Math.max(0, Math.min(items.length - 1, i));
    dlg.querySelectorAll('[role="option"]').forEach(function (o, j) {
      o.setAttribute('aria-selected', String(j === at));
      if (j === at) o.scrollIntoView({ block: 'nearest' });
    });
    if (items.length) box.setAttribute('aria-activedescendant', 'cmd-o' + at); else box.removeAttribute('aria-activedescendant');
  }
  function leave(fn) { dlg.close(); fn(); }

  function build() {
    dlg = document.createElement('dialog');
    dlg.className = 'cmd'; dlg.id = 'cmd';
    document.body.appendChild(dlg);
    dlg.addEventListener('mousedown', e => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('input', () => { note(''); suggest(); });
    dlg.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) return dlg.close();
      const ex = e.target.closest('[data-ex]');
      if (ex) { box.value = ex.textContent; box.focus(); suggest(); return; }
      const o = e.target.closest('[role="option"]'); if (o) { items[Number(o.dataset.i)].run(); if (dlg.open) box.focus(); }
    });
    dlg.addEventListener('mousemove', e => { const o = e.target.closest('[role="option"]'); if (o && Number(o.dataset.i) !== at) pick(Number(o.dataset.i)); });
    dlg.addEventListener('keydown', function (e) {
      if (e.isComposing || e.target !== box) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); pick(at + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); pick(at - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (items[at]) items[at].run(); }
    });
  }
  function open() {
    if (!dlg) build();
    if (dlg.open) return;
    dlg.setAttribute('aria-label', t('cmd.open'));
    dlg.innerHTML = '<div class="cmd-in">' + ICON.find + '<input type="text" dir="auto" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" role="combobox" aria-expanded="true" aria-controls="cmd-list" aria-autocomplete="list" aria-label="' + esc(t('cmd.open')) + '" placeholder="' + esc(t('cmd.ph')) + '">' +
      '<button type="button" class="tp-ib" data-close aria-label="' + esc(t('tp.close')) + '">' + I('<path d="M6 6l12 12M18 6L6 18"/>') + '</button></div>' +
      '<p class="cmd-help">' + esc(t('cmd.help')) + ' ' + ['cmd.ex1', 'cmd.ex2', 'cmd.ex3'].map(k => '<button type="button" data-ex>' + esc(t(k)) + '</button>').join(' ') + '</p>' +
      '<p class="cmd-note" role="status"></p><ul class="cmd-list" id="cmd-list" role="listbox"></ul><div class="cmd-done"></div>';
    box = dlg.querySelector('input'); saved = [];
    dlg.showModal(); suggest(); box.focus();
  }

  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-cmd-open]')) open(); });
  // by key position, so it works with the Arabic layout on too
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') { e.preventDefault(); if (!document.querySelector('dialog[open]')) open(); return; }
    const el = e.target, field = el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
    if (e.code === 'Slash' && !field && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !document.querySelector('dialog[open]')) { e.preventDefault(); open(); }
  });
  window.KGCPalette = { open: open, options: options };
})();
