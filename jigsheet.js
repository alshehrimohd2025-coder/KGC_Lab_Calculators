/* ============================================================
   Digital jig sheet — what the supervisors enter on shift.html
   ------------------------------------------------------------
   The supervisors fill shift.html on their phones (shift_jigs/<date>/<id>,
   shift_close/<date>/<D|N>). This file shows those records on the lab
   site:

   - zinc page (#jig-panel): one day at a time, shift by shift, with the
     recorded weight against the production report, reactive steel,
     re-pass, ash and the dryer, plus the month's figures. The engineer
     can delete a wrong entry. The link to give the supervisors is here.
   - manager page (#mgr-jigs): last month beside this month for reactive
     steel share, re-pass and ash — a block that can be switched off like
     the other manager cards (mgr_settings/show/jigs).

   Entries dated before OFFICIAL_FROM are a trial run: shown to the
   engineer, labelled, and never counted.
   ============================================================ */
(function () {
  'use strict';
  if (typeof database === 'undefined') return;

  const OFFICIAL_FROM = '2027-01-01';
  const REACT_UM = 95;   // same rule as the zinc balance: marked, or averaging 95 um+ without a thick spec

  let jigs = {}, closes = {}, days = {}, day = null;

  const T = (k, v) => (typeof t === 'function' ? t(k, v) : k);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (typeof v === 'number' ? v : parseFloat(v)) || 0;
  const fmt = (v, d) => Number(v).toLocaleString('en-US', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 });
  const ymd = d => d.toLocaleDateString('en-CA');
  const editor = () => typeof IS_EDITOR !== 'undefined' && IS_EDITOR;
  const canSave = () => editor() && typeof IS_AUTHED !== 'undefined' && IS_AUTHED;
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

  /** A jig as rows of the paper sheet. Records saved before rows existed
      (before 14 Dec 2026) carried one weight and one set of readings. */
  function rowsOf(j) {
    if (j.rows) return j.rows.map(r => Object.assign({}, r, { items: r.items || [], r: r.r || [] }));
    const L = j.lines || [];
    return [{ items: L, cust: (L[0] || {}).cust || '', kg: j.kg, spec: j.spec, r: j.r || [], reactive: !!j.reactive, repass: !!j.repass }];
  }

  /** One row (or an old whole-jig record). */
  function isReactive(r) {
    if (r.reactive) return true;
    const m = mean((r.r || []).map(Number).filter(v => v > 0));
    return m != null && m >= REACT_UM && num(r.spec) < 80;
  }
  /** kg of a jig on reactive steel / on re-pass, row by row. */
  const reactKg = j => rowsOf(j).filter(isReactive).reduce((a, r) => a + num(r.kg), 0);
  const repassKg = j => rowsOf(j).filter(r => r.repass).reduce((a, r) => a + num(r.kg), 0);

  /** Everything recorded on one date, split by shift. */
  function dayRecords(date) {
    const all = Object.keys(jigs[date] || {}).map(k => Object.assign({ id: k }, jigs[date][k])).sort((a, b) => a.ts - b.ts);
    return { D: all.filter(j => j.shift === 'D'), N: all.filter(j => j.shift === 'N') };
  }

  /** Month totals over official dates only. */
  function month(ym) {
    const r = { n: 0, kg: 0, reactKg: 0, repassKg: 0, ash: 0, prodKg: 0, coverKg: 0, downShifts: 0, days: 0 };
    Object.keys(jigs).forEach(function (date) {
      if (date < OFFICIAL_FROM || date.slice(0, 7) !== ym) return;
      r.days++;
      Object.values(jigs[date] || {}).forEach(function (j) {
        if (!j || j.void) return;
        r.n++; r.kg += num(j.kg);
        r.reactKg += reactKg(j);
        r.repassKg += repassKg(j);
      });
      const d = days[date];
      if (d) r.prodKg += num(d.dayTon) + num(d.nightTon);
      ['D', 'N'].forEach(s => {
        const c = (closes[date] || {})[s];
        if (c) { r.ash += num(c.ash); if (c.dryer === 'down') r.downShifts++; }
      });
    });
    r.reactPct = r.kg ? r.reactKg / r.kg * 100 : null;
    r.repassPct = r.kg ? r.repassKg / r.kg * 100 : null;
    r.ashT = r.prodKg ? r.ash / r.prodKg * 1000 : null;
    r.cover = r.prodKg ? r.kg / r.prodKg * 100 : null;
    return r;
  }

  /* ---------------- engineer: the zinc page ---------------- */

  function itemText(l) {
    return [l.prod, l.size, l.len, l.gauge ? l.gauge + 'mm' : '', l.qty ? '× ' + l.qty : ''].filter(Boolean).join(' ');
  }
  /** "6.7 → 13.1 cm" before zinc was added, and the same after, if it was. */
  function kettleText(k) {
    if (!k) return '';
    const pair = (a, b) => (a != null ? fmt(a, 1) : '?') + ' → ' + (b != null ? fmt(b, 1) : '?');
    return pair(k.b1, k.b2) + (k.a1 != null || k.a2 != null ? ' | ' + pair(k.a1, k.a2) : '') + ' cm';
  }

  function shiftHTML(date, s, list) {
    const live = list.filter(j => !j.void);
    const kg = live.reduce((a, j) => a + num(j.kg), 0);
    const d = days[date];
    const rep = d ? num(s === 'D' ? d.dayTon : d.nightTon) : 0;
    const diff = rep ? kg - rep : null;
    const react = live.reduce((a, j) => a + reactKg(j), 0);
    const c = (closes[date] || {})[s];
    const head = '<div class="js-sh-head"><b>' + esc(T(s === 'D' ? 'js.day' : 'js.night')) + '</b>' +
      (live[0] ? ' · ' + esc(live[0].sup || '') : '') +
      '<span>' + esc(T('js.count', { n: live.length })) + ' · <bdi>' + fmt(kg) + ' kg</bdi>' +
      (rep ? ' · ' + esc(T('js.report')) + ' <bdi>' + fmt(rep) + ' kg</bdi> <span class="' + (Math.abs(diff) > rep * 0.02 ? 'js-off' : 'js-ok') + '">(' + (diff >= 0 ? '+' : '−') + fmt(Math.abs(diff)) + ')</span>' : '') +
      '</span></div>' +
      '<div class="js-sh-meta">' +
        (kg ? esc(T('js.react', { p: fmt(react / kg * 100, 1) })) : '') +
        (c ? ' · ' + esc(T('js.ash', { kg: fmt(num(c.ash)) })) + ' · ' + esc(c.dryer === 'down' ? T('js.dryDown', { h: c.dryerHrs || '?' }) : T('js.dryOk')) +
             (c.kettle ? ' · ' + esc(T('js.kettle')) + ' <bdi>' + esc(kettleText(c.kettle)) + '</bdi>' : '') : ' · ' + esc(T('js.notClosed'))) +
      '</div>';
    // one table row per row of the paper sheet; the jig number and delete button span them
    const rows = list.map((j, i) => {
      const R = rowsOf(j), n = R.length;
      return R.map((r, k) =>
        '<tr class="' + (j.void ? 'js-void' : '') + (k ? ' js-cont' : '') + '">' +
        (k ? '' : '<td rowspan="' + n + '">' + (i + 1) + (j.dip ? '<br><small>' + esc(fmt(num(j.dip))) + ' min</small>' : '') + '</td>') +
        '<td>' + r.items.map(l => esc(itemText(l))).join(' + ') + (r.cust ? ' · <b>' + esc(r.cust) + '</b>' : '') + '</td>' +
        '<td class="n"><bdi>' + (num(r.kg) ? fmt(num(r.kg)) : '—') + '</bdi></td><td class="n"><bdi>' + esc(r.r.join(' / ')) + '</bdi></td>' +
        '<td>' + (isReactive(r) ? '<span class="js-tag r">Reactive</span>' : '') + (r.repass ? '<span class="js-tag p">Re-pass</span>' : '') + (j.void && !k ? esc(T('js.voided')) : '') + '</td>' +
        (k ? '' : '<td rowspan="' + n + '">' + (canSave() && !j.void ? '<button type="button" class="linkbtn" data-js-void="' + date + '/' + j.id + '">' + esc(T('js.del')) + '</button>' : '') + '</td>') +
        '</tr>').join('');
    }).join('');
    return '<div class="js-sh">' + head + (list.length
      ? '<div class="js-tbl"><table><thead><tr><th>#</th><th>' + esc(T('js.items')) + '</th><th class="n">kg</th><th class="n">µm</th><th></th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<p class="js-none">' + esc(T('js.noneShift')) + '</p>') + '</div>';
  }

  function renderPanel() {
    const mount = document.getElementById('jig-panel');
    if (!mount) return;
    if (!editor()) { mount.innerHTML = ''; return; }
    const dates = Object.keys(jigs).sort();
    if (!day) day = dates.length ? dates[dates.length - 1] : ymd(new Date());
    const R = dayRecords(day);
    const ym = day.slice(0, 7), M = month(ym);
    const link = location.origin + location.pathname.replace(/[^/]*$/, '') + 'shift.html';
    mount.innerHTML = '<div class="js-panel">' +
      '<div class="dr-head">' + esc(T('js.title')) + '<span>' + esc(T('js.sub')) + '</span></div>' +
      '<div class="js-link"><span>' + esc(T('js.linkLbl')) + '</span> <a href="' + esc(link) + '" target="_blank" rel="noopener"><bdi>' + esc(link) + '</bdi></a> ' +
        '<button type="button" class="btn mini ghost" data-js-copy="' + esc(link) + '">' + esc(T('js.copy')) + '</button></div>' +
      '<div class="js-nav"><button type="button" class="btn mini ghost" data-js-day="-1">‹</button>' +
        '<input type="date" value="' + day + '" data-js-pick> <button type="button" class="btn mini ghost" data-js-day="1">›</button>' +
        (day < OFFICIAL_FROM ? '<span class="js-trial">' + esc(T('js.trial')) + '</span>' : '') + '</div>' +
      shiftHTML(day, 'D', R.D) + shiftHTML(day, 'N', R.N) +
      (ym >= OFFICIAL_FROM.slice(0, 7) && M.n
        ? '<div class="js-month"><b>' + esc(T('js.month', { m: ym })) + '</b> ' + esc(T('js.monthLine', {
            n: fmt(M.n), t: fmt(M.kg / 1000, 1), c: M.cover != null ? fmt(M.cover, 0) : '—', r: M.reactPct != null ? fmt(M.reactPct, 1) : '—',
            p: fmt(M.repassKg / 1000, 2), a: M.ashT != null ? fmt(M.ashT, 2) : '—', d: M.downShifts })) + '</div>'
        : '<p class="js-none">' + esc(T('js.monthWait', { d: OFFICIAL_FROM })) + '</p>') +
      '<p class="dr-msg" data-js-msg></p></div>';
  }

  document.addEventListener('click', function (e) {
    const b = e.target.closest && e.target.closest('#jig-panel [data-js-day], #jig-panel [data-js-copy], #jig-panel [data-js-void]');
    if (!b) return;
    if (b.dataset.jsDay) { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + Number(b.dataset.jsDay)); day = ymd(d); renderPanel(); }
    else if (b.dataset.jsCopy) { try { navigator.clipboard.writeText(b.dataset.jsCopy); b.textContent = T('js.copied'); } catch (err) {} }
    else if (b.dataset.jsVoid && canSave() && confirm(T('js.delQ'))) {
      database.ref('shift_jigs/' + b.dataset.jsVoid + '/void').set(true).catch(function (err) {
        const m = document.querySelector('#jig-panel [data-js-msg]'); if (m) m.textContent = err.message;
      });
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.matches && e.target.matches('#jig-panel [data-js-pick]') && e.target.value) { day = e.target.value; renderPanel(); }
  });

  /* ---------------- manager: last month beside this month ---------------- */

  function renderMgr() {
    const mount = document.getElementById('mgr-jigs');
    if (!mount) return;
    const now = new Date(), cur = ymd(now).slice(0, 7);
    const p = new Date(now.getFullYear(), now.getMonth() - 1, 1), prev = ymd(p).slice(0, 7);
    const C = month(cur), P = month(prev);
    if (!C.n && !P.n) { mount.innerHTML = ''; return; }
    const M = window.KGCMgr;
    const on = !M || !M.isOn || M.isOn('jigs');
    if (!on && !editor()) { mount.innerHTML = ''; return; }
    const mName = ym => { try { return new Date(ym + '-01T00:00:00').toLocaleDateString(document.documentElement.classList.contains('lang-en') ? 'en-GB' : 'ar-SA-u-ca-gregory-nu-latn', { month: 'long' }); } catch (e) { return ym; } };
    const col = (lbl, v, unit, d, now) => '<div class="mg-col' + (now ? ' now' : '') + '"><span class="mg-col-k">' + esc(lbl) + '</span><span class="mg-col-v">' +
      (v != null ? fmt(v, d) : '—') + '<small>' + esc(unit) + '</small></span></div>';
    const card = (title, key, unit, d, note) => '<div class="mg-card"><span class="mg-k">' + esc(title) + '</span><div class="mg-pair">' +
      col(mName(prev), P.n ? P[key] : null, unit, d, false) + col(mName(cur), C.n ? C[key] : null, unit, d, true) + '</div>' +
      (note ? '<p class="mg-why">' + esc(note) + '</p>' : '') + '</div>';
    const html = '<div class="mg-grid">' +
      card(T('js.m.react'), 'reactPct', '%', 1, T('js.m.reactNote')) +
      card(T('js.m.repass'), 'repassPct', '%', 2) +
      card(T('js.m.ash'), 'ashT', 'kg/t', 2) +
      card(T('js.m.cover'), 'cover', '%', 0, T('js.m.coverNote')) +
      '</div>';
    mount.innerHTML = on ? html : '<div class="mg-off" data-off-label="' + esc(T('mg.hiddenTag')) + '">' + html + '</div>';
  }

  function renderAll() { renderPanel(); renderMgr(); }

  database.ref('shift_jigs').on('value', s => { jigs = s.val() || {}; renderAll(); }, () => {});
  database.ref('shift_close').on('value', s => { closes = s.val() || {}; renderAll(); }, () => {});
  database.ref('zinc_daily').on('value', s => { days = s.val() || {}; renderAll(); });
  if (window.I18N && I18N.onChange) I18N.onChange(renderAll);
  let lastAuth = null;
  setInterval(function () { const a = canSave(); if (a !== lastAuth) { lastAuth = a; renderPanel(); } }, 1500);

  window.KGCJigs = { render: renderAll, month: month, isReactive: isReactive, rowsOf: rowsOf };
})();
