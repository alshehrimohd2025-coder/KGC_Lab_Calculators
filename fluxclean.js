/* ============================================================
   Clearing the flux — flux page, its own tab (editor only)
   ------------------------------------------------------------
   Three steps in the order they are done: measure the separated iron, turn
   the best jar into a tank dose, then filter and log each cartridge. Figures
   update as they are typed; only the two save buttons write, to
   flux_cleanup/<id>:
     { kind:'sample', date, ts, level, volumeL, total, filtered, note }
     { kind:'filter', date, ts, micron, minutes, note }
   The arithmetic is in fluxclean_core.js.
   ============================================================ */
(function () {
  'use strict';
  const C = window.KGCFluxCleanCore, T = window.KGCTank;
  const mount = document.getElementById('flux-clean');
  if (!C || !T || !mount || typeof IS_EDITOR === 'undefined' || !IS_EDITOR) return;

  let log = {}, seeded = false, msg = {};
  const v = { level: '', dil: '1000', total: '', filtered: '', ml: '', jar: '1000', flow: '', date: '', micron: '', minutes: '', fdate: '', note: '' };

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = k => (v[k] === '' ? NaN : parseFloat(v[k]));
  const n = (x, d) => (x == null || !isFinite(x) ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: d == null ? 0 : d }));
  const fig = (x, d) => '<bdi dir="ltr">' + n(x, d) + '</bdi>';
  const signedIn = () => typeof IS_AUTHED !== 'undefined' && IS_AUTHED;
  const entries = kind => Object.keys(log).map(k => Object.assign({ _k: k }, log[k])).filter(r => r.kind === kind && r.date)
    .sort((a, b) => (a.date === b.date ? (a.ts || 0) - (b.ts || 0) : a.date < b.date ? -1 : 1));
  const sepOf = r => C.separated(r.total, r.filtered, r.volumeL);

  function field(k, label, o) {
    o = o || {};
    const body = o.options
      ? '<select data-fc="' + k + '">' + o.options.map(x => '<option value="' + x[0] + '"' + (v[k] === x[0] ? ' selected' : '') + '>' + esc(x[1]) + '</option>').join('') + '</select>'
      : '<input data-fc="' + k + '" type="' + (o.type || 'number') + '"' + (o.type ? '' : ' min="0" step="any" inputmode="decimal"') + (o.max ? ' max="' + o.max + '"' : '') + ' value="' + esc(v[k]) + '">';
    return '<label class="tp-field"><span>' + esc(label) + (o.unit ? ' <small><bdi dir="ltr">' + esc(o.unit) + '</bdi></small>' : '') + '</span>' + body + '</label>';
  }
  const out = (html, tone) => '<p class="fc-out' + (tone ? ' s-' + tone : '') + '">' + html + '</p>';

  function measured() {
    const vol = C.volume(num('level')), total = C.iron(num('total'), num('dil')), filtered = C.iron(num('filtered'), num('dil'));
    return { vol: vol, total: total, filtered: filtered, sep: C.separated(total, filtered, vol) };
  }

  function results() {
    const m = measured(), a = [], ph = T.current(10, 'ph');
    if (v.level !== '' && m.vol == null) a.push(out(esc(t('fc.levelBad', { m: C.DEPTH })), 'crit'));
    else if (m.vol) a.push(out(t('fc.vol', { v: fig(m.vol / 1000, 1) })));
    if (C.overRange(num('total')) || C.overRange(num('filtered'))) a.push(out(esc(t('fc.over')), 'warn'));
    if (m.sep && m.sep.error) a.push(out(esc(t('fc.reversed')), 'crit'));
    else if (m.sep) {
      a.push(out(t(m.sep.kg != null ? 'fc.sepKg' : 'fc.sep', { g: fig(m.sep.gL, 2), p: fig(m.sep.share * 100), kg: fig(m.sep.kg, 1) })));
      if (m.sep.share < 0.1) a.push(out(esc(t('fc.notIron')), 'warn'));
    }
    if (ph && ph.value > 5) a.push(out(t('fc.ph', { p: fig(ph.value, 2) }), 'warn'));

    const b = [], d = C.dose(num('ml'), num('jar'), m.vol);
    if (v.ml !== '' && !m.vol) b.push(out(esc(t('fc.needLevel')), 'warn'));
    if (d) { b.push(out(t('fc.dose', { g: fig(d.grams), l: fig(d.solutionL), c: fig(d.gm3, 1) }))); if (d.gm3 > 10) b.push(out(esc(t('fc.high')), 'warn')); }

    const c = [];
    if (v.flow !== '' && !m.vol) c.push(out(esc(t('fc.needLevel')), 'warn'));
    else if (C.hours(m.vol, num('flow'), 0.5)) c.push(out(t('fc.hours', { a: fig(C.hours(m.vol, num('flow'), 0.63), 1), b: fig(C.hours(m.vol, num('flow'), 0.86), 1), c: fig(C.hours(m.vol, num('flow'), 0.95), 1) })));
    [a, b, c].forEach((x, i) => { const el = mount.querySelector('[data-fc-out="' + i + '"]'); if (el && el.innerHTML !== x.join('')) el.innerHTML = x.join(''); });
  }

  const del = r => (signedIn() ? '<td><button type="button" class="btn mini danger" data-fc-del="' + esc(r._k) + '">' + esc(t('lab.delete')) + '</button></td>' : '');
  function logs() {
    const s = entries('sample'), f = entries('filter'), top = Math.max.apply(null, s.map(r => (sepOf(r) || {}).gL || 0).concat(0.01));
    const first = s.length ? sepOf(s[0]) : null, last = s.length ? sepOf(s[s.length - 1]) : null;
    const h = signedIn() ? '<th></th>' : '';
    let html = '';
    if (s.length) {
      html += '<h3>' + esc(t('fc.samples')) + '</h3>' +
        (s.length > 1 && first && last && first.gL > 0 ? '<p class="fc-sum">' + t(last.gL <= first.gL ? 'fc.down' : 'fc.up', { p: fig(Math.abs(1 - last.gL / first.gL) * 100), d: '<bdi dir="ltr">' + esc(s[0].date) + '</bdi>' }) + '</p>' : '') +
        '<div class="tablewrap"><table><thead><tr><th>' + esc(t('lab.col.date')) + '</th><th>' + esc(t('fc.c.sep')) + '</th><th>' + esc(t('fc.c.total')) + '</th><th>' + esc(t('fc.c.filt')) + '</th><th>' + esc(t('fc.c.vol')) + '</th>' + h + '</tr></thead><tbody>' +
        s.slice().reverse().map(function (r) {
          const p = sepOf(r), g = p && !p.error ? p.gL : null;
          return '<tr><td class="num">' + esc(r.date) + '</td><td class="num"><span class="fc-bar"><i style="width:' + (g == null ? 0 : g / top * 100).toFixed(1) + '%"></i></span>' + fig(g, 2) + '</td><td class="num">' + fig(r.total, 2) + '</td><td class="num">' + fig(r.filtered, 2) + '</td><td class="num">' + fig(r.volumeL ? r.volumeL / 1000 : null, 1) + '</td>' + del(r) + '</tr>';
        }).join('') + '</tbody></table></div>';
    }
    if (f.length) {
      const mins = f.reduce((a, r) => a + (Number(r.minutes) || 0), 0);
      html += '<h3>' + esc(t('fc.filters')) + '</h3><p class="fc-sum">' + t('fc.fsum', { n: fig(f.length), h: fig(mins / 60, 1) }) + '</p>' +
        '<div class="tablewrap"><table><thead><tr><th>' + esc(t('lab.col.date')) + '</th><th>' + esc(t('fc.micron')) + '</th><th>' + esc(t('fc.minutes')) + '</th><th>' + esc(t('lab.col.note')) + '</th>' + h + '</tr></thead><tbody>' +
        f.slice().reverse().map(r => '<tr><td class="num">' + esc(r.date) + '</td><td class="num">' + fig(r.micron) + '</td><td class="num">' + fig(r.minutes) + '</td><td>' + esc(r.note || '') + '</td>' + del(r) + '</tr>').join('') + '</tbody></table></div>';
    }
    const el = mount.querySelector('[data-fc-logs]');
    if (el) el.innerHTML = html || '<p class="tp-empty">' + esc(t('fc.none')) + '</p>';
  }

  const tell = k => '<span class="tp-msg' + (msg[k] && msg[k].bad ? ' bad' : '') + '" role="status" data-fc-msg="' + k + '">' + esc(msg[k] ? msg[k].m : '') + '</span>';
  function say(k, m, bad) { msg = {}; msg[k] = { m: m, bad: bad }; const el = mount.querySelector('[data-fc-msg="' + k + '"]'); if (el) { el.textContent = m; el.classList.toggle('bad', !!bad); } }

  function render() {
    const today = T.todayKey();
    if (!v.date) v.date = today;
    if (!v.fdate) v.fdate = today;
    mount.innerHTML = '<div class="fc">' +
      '<section><h3>' + esc(t('fc.s1')) + '</h3><p class="fc-how">' + esc(t('fc.s1how')) + '</p><div class="tp-fields">' +
        field('level', t('fc.level'), { unit: 'cm', max: C.DEPTH }) + field('dil', t('fc.dil'), { options: [['1', t('fc.dil0')], ['100', '1 : 100'], ['500', '1 : 500'], ['1000', '1 : 1000']] }) +
        field('total', t('fc.total'), { unit: 'mg/L' }) + field('filtered', t('fc.filtered'), { unit: 'mg/L' }) + field('date', t('lab.col.date'), { type: 'date', max: today }) + '</div>' +
        '<div data-fc-out="0" aria-live="polite"></div><div class="tp-end"><button type="button" class="btn" data-fc-save="sample">' + esc(t('fc.saveSample')) + '</button>' + tell('sample') + '</div></section>' +
      '<section><h3>' + esc(t('fc.s2')) + '</h3><p class="fc-how">' + esc(t('fc.s2how')) + '</p><div class="tp-fields">' +
        field('ml', t('fc.ml'), { unit: 'mL' }) + field('jar', t('fc.jar'), { options: [['1000', '1000 mL'], ['500', '500 mL'], ['250', '250 mL']] }) + '</div><div data-fc-out="1" aria-live="polite"></div></section>' +
      '<section><h3>' + esc(t('fc.s3')) + '</h3><p class="fc-how">' + esc(t('fc.s3how')) + '</p><div class="tp-fields">' + field('flow', t('fc.flow'), { unit: 'm³/h' }) + '</div><div data-fc-out="2" aria-live="polite"></div>' +
        '<h4>' + esc(t('fc.logFilter')) + '</h4><div class="tp-fields">' + field('micron', t('fc.micron'), { unit: 'µm' }) + field('minutes', t('fc.minutes')) + field('fdate', t('lab.col.date'), { type: 'date', max: today }) + field('note', t('lab.col.note'), { type: 'text' }) + '</div>' +
        '<div class="tp-end"><button type="button" class="btn ghost" data-fc-save="filter">' + esc(t('fc.saveFilter')) + '</button>' + tell('filter') + '</div></section>' +
      '<section data-fc-logs></section></div>';
    results(); logs();
  }

  function save(kind) {
    if (!signedIn()) { say(kind, t('tp.signin'), true); return; }
    const today = T.todayKey(), date = v[kind === 'sample' ? 'date' : 'fdate'];
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date > today) { say(kind, t('fc.badDate'), true); return; }
    let rec;
    if (kind === 'sample') {
      const m = measured();
      if (m.total == null || m.filtered == null) { say(kind, t('fc.needBoth'), true); return; }
      if (m.sep.error) { say(kind, t('fc.reversed'), true); return; }
      if (v.level !== '' && m.vol == null) { say(kind, t('fc.levelBad', { m: C.DEPTH }), true); return; }
      rec = { kind: kind, date: date, ts: Date.now(), level: m.vol ? num('level') : null, volumeL: m.vol ? Math.round(m.vol) : null, total: Number(m.total.toFixed(3)), filtered: Number(m.filtered.toFixed(3)) };
    } else {
      if (!(num('micron') > 0) || !(num('minutes') > 0)) { say(kind, t('fc.needFilter'), true); return; }
      rec = { kind: kind, date: date, ts: Date.now(), micron: num('micron'), minutes: num('minutes'), note: v.note.trim().slice(0, 120) || null };
    }
    database.ref('flux_cleanup').push(rec).then(function () {
      (kind === 'sample' ? ['total', 'filtered'] : ['minutes', 'note']).forEach(k => { v[k] = ''; const el = mount.querySelector('[data-fc="' + k + '"]'); if (el) el.value = ''; });
      results(); say(kind, t('lab.inv.saved'));
    }).catch(e => say(kind, t('lab.inv.errSave') + ' ' + (e && e.message || ''), true));
  }

  mount.addEventListener('input', function (e) { const k = e.target.dataset.fc; if (k) { v[k] = e.target.value; results(); } });
  mount.addEventListener('change', function (e) { const k = e.target.dataset.fc; if (k) { v[k] = e.target.value; results(); } });
  mount.addEventListener('click', function (e) {
    const s = e.target.closest('[data-fc-save]'), d = e.target.closest('[data-fc-del]');
    if (s) save(s.dataset.fcSave);
    if (d && signedIn() && confirm(t('lab.confirmDelete'))) database.ref('flux_cleanup/' + d.dataset.fcDel).remove().catch(err => alert(t('lab.inv.errSave') + ' ' + (err.message || '')));
  });
  database.ref('flux_cleanup').on('value', function (s) {
    log = s.val() || {};
    const last = entries('sample').filter(r => r.level).pop(), lf = entries('filter').pop();
    if (!seeded) {
      seeded = true;
      if (last && v.level === '') v.level = String(last.level);       // the depth and the filter grade rarely change between entries
      if (lf && v.micron === '') v.micron = String(lf.micron);
      render();
    } else logs();
  });
  T.onChange(results);
  if (window.I18N) I18N.onChange(() => { msg = {}; render(); });
  render();
  window.KGCFluxClean = { render: render };
})();
