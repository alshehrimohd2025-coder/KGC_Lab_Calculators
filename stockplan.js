/* ============================================================
   Stock plan — how long each chemical lasts, and the order for it
   ------------------------------------------------------------
   Under the inventory cards. For every chemical with a record of use: what
   goes a day, when the balance reaches its minimum, and what to order. The
   ticked lines become a purchase request, ready to copy or send.

   When the baths' own logs show more than the store ever issued, the
   difference is shown with a button that issues it, so the balance can be
   brought back to what is really on the shelf.

   The arithmetic is in stock_core.js. The only write is that button, through
   KGCLab.moveStock.
   ============================================================ */
(function () {
  'use strict';
  const S = window.KGCStockCore, L = window.KGCLab, T = window.KGCTank;
  if (!S || !L || !T || typeof IS_EDITOR === 'undefined' || !IS_EDITOR) return;

  const COUNTED = '2026-11-09';                 // the store sheet the balances started from (lab.js)
  const DENSITY = { ammonia: 0.907, peroxide: 1.13 };   // kg/L at 25 % and 35 %, as supplied
  const src = { log: {}, acid: {}, ammonia: {}, peroxide: {}, salt: {} };
  const picked = {}, amounts = {};              // the user's own choices for the request
  let lang = null, msg = null;

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const ltr = s => '<bdi dir="ltr">' + esc(s) + '</bdi>';
  const rows = o => Object.keys(o || {}).map(k => o[k]).filter(r => r && typeof r === 'object');
  const n0 = v => Math.round(v).toLocaleString('en-US');
  const rate = v => (v >= 10 ? n0(v) : String(Number(v.toPrecision(2))));
  const day = r => String(r.date || r.ts || '').slice(0, 10);
  const signedIn = () => typeof IS_AUTHED !== 'undefined' && IS_AUTHED;

  function record(key) {
    const moves = rows(src.log).filter(r => r.key === key && r.type === 'out').map(r => ({ date: day(r), qty: r.qty }));
    let uses = [];
    if (key === 'hcl') uses = rows(src.acid).map(r => ({ date: day(r), qty: Number(r.tons) * 1000 }));
    if (key === 'ammonia') uses = rows(src.ammonia).map(r => ({ date: day(r), qty: Number(r.liters) * DENSITY.ammonia }));
    if (key === 'peroxide') uses = rows(src.peroxide).map(r => ({ date: day(r), qty: Number(r.liters) * DENSITY.peroxide }));
    if (key === 'flux_salt') uses = rows(src.salt).map(r => ({ date: day(r), qty: r.kg })).concat(rows(src.ammonia).filter(r => Number(r.saltKg) > 0).map(r => ({ date: day(r), qty: r.saltKg })));
    return { moves: moves, uses: uses };
  }

  /** The day the shelf was last known: a stock count, or the store sheet. A count
      settles its own day, so what follows is read from the day after. */
  function lastCount(key) {
    const c = rows(src.log).filter(r => r.key === key && r.type === 'set').map(day).sort().pop();
    return c && c >= COUNTED ? S.dateOf(S.dayNum(c) + 1) : COUNTED;
  }

  function plan() {
    const inv = L._inventory(), today = T.today(), out = [];
    Object.keys(inv).forEach(function (k) {
      const it = inv[k], rec = record(k), use = S.usage(rec, today), r = S.runway(it, use, today);
      if (!use && !(r.min > 0)) return;          // neither used nor kept to a minimum: nothing to say
      const since = lastCount(k);
      out.push(Object.assign(r, { key: k, unit: it.unit || 'kg', use: use, since: since, gap: S.gap(rec, since, today) }));
    });
    const rank = { below: 0, soon: 1, ok: 2, unknown: 3 };
    return out.sort((a, b) => rank[a.state] - rank[b.state] || (a.toEmpty || 0) - (b.toEmpty || 0));
  }

  const name = (k, lg) => (window.I18N && lg ? I18N.tIn(lg, 'lab.item.' + k) : t('lab.item.' + k));
  const isPicked = r => (r.key in picked ? picked[r.key] : r.state === 'below' || r.state === 'soon');
  const amountOf = r => (r.key in amounts ? amounts[r.key] : r.order);

  function requestText(list) {
    const lg = lang || (window.I18N ? I18N.lang : 'ar'), tr = (k, v) => (window.I18N ? I18N.tIn(lg, k, v) : t(k, v));
    const lines = list.filter(r => isPicked(r) && Number(amountOf(r)) > 0);
    if (!lines.length) return '';
    return tr('rw.rq.open') + '\n\n' + lines.map(r => '- ' + tr('rw.rq.line', { m: name(r.key, lg), q: n0(amountOf(r)), u: tr('rw.u.' + r.unit), b: n0(r.qty) })).join('\n') + '\n\n' + tr('rw.rq.close');
  }

  function rowHTML(r) {
    const u = esc(t('rw.u.' + r.unit)), tone = r.state === 'below' ? 'crit' : r.state === 'soon' ? 'warn' : '';
    const left = r.toMin != null ? r.toMin : r.toEmpty;
    const when = r.state === 'below' ? t('rw.below') : r.state === 'unknown' ? t('rw.noUse')
      : t(r.toMin != null ? 'rw.toMin' : 'rw.toEmpty', { d: T.days(left) });
    const sub = r.use ? (r.state === 'below' ? t('rw.emptyIn', { d: T.days(r.toEmpty) }) : ltr(r.limitDate)) : '';
    return '<li class="rw-row"><label class="rw-pick"><input type="checkbox" data-rw-pick="' + r.key + '"' + (isPicked(r) ? ' checked' : '') + '><b>' + esc(name(r.key)) + '</b></label>' +
      '<span class="rw-bal">' + ltr(n0(r.qty)) + ' ' + u + (r.min ? '<small>' + esc(t('lab.min')) + ' ' + ltr(n0(r.min)) + '</small>' : '') + '</span>' +
      '<span class="rw-use">' + (r.use ? t('rw.perDay', { n: ltr(rate(r.rate)), u: u }) + '<small>' + esc(t(r.use.from === 'uses' ? 'rw.fromBaths' : 'rw.fromStore', { n: r.use.n, d: T.days(r.use.span) })) + '</small>' : '—') + '</span>' +
      '<span class="rw-when' + (tone ? ' s-' + tone : '') + '">' + esc(when) + (sub ? '<small>' + sub + '</small>' : '') + '</span>' +
      '<label class="rw-order"><span>' + esc(t('rw.order')) + '</span><input type="number" min="0" step="any" inputmode="decimal" data-rw-qty="' + r.key + '" placeholder="0" value="' + (amountOf(r) || '') + '"> <span>' + u + '</span></label>' +
      (r.gap ? '<p class="rw-gap">' + t(r.gap.gap > r.qty ? 'rw.gapIn' : 'rw.gap', { a: ltr(n0(r.gap.used)), b: ltr(n0(r.gap.issued)), u: u, d: ltr(r.since) }) +
        (signedIn() && r.gap.gap <= r.qty ? ' <button type="button" class="btn mini ghost" data-rw-issue="' + r.key + '" data-q="' + r.gap.gap + '">' + esc(t('rw.issue', { q: n0(r.gap.gap), u: t('rw.u.' + r.unit) })) + '</button>' : '') + '</p>' : '') + '</li>';
  }

  function render(keepText) {
    const m = document.getElementById('stock-plan');
    if (!m) return;
    const a = document.activeElement;
    if (a && m.contains(a) && (a.matches('[data-rw-qty]') || a.tagName === 'TEXTAREA') && !keepText) { m.dataset.held = '1'; return; }
    delete m.dataset.held;
    const list = plan();
    if (!list.length) { m.innerHTML = ''; return; }
    const lg = lang || (window.I18N ? I18N.lang : 'ar'), text = requestText(list);
    m.innerHTML = '<section class="rw"><h3>' + esc(t('rw.title')) + '</h3><p class="rw-sub">' + esc(t('rw.sub', { l: S.LEAD, c: S.COVER })) + '</p>' +
      '<ul class="rw-list">' + list.map(rowHTML).join('') + '</ul>' +
      '<div class="rw-req"><div class="rw-req-h"><h4>' + esc(t('rw.rq.title')) + '</h4><div class="tp-seg" role="group" aria-label="' + esc(t('rw.rq.lang')) + '">' +
        [['ar', 'عربي'], ['en', 'English']].map(x => '<button type="button" data-rw-lang="' + x[0] + '" aria-pressed="' + (lg === x[0]) + '">' + x[1] + '</button>').join('') + '</div></div>' +
        (text ? '<textarea rows="' + Math.min(12, text.split('\n').length + 1) + '" dir="' + (lg === 'ar' ? 'rtl' : 'ltr') + '" aria-label="' + esc(t('rw.rq.title')) + '">' + esc(text) + '</textarea>' +
          '<div class="tp-end"><button type="button" class="btn" data-rw-copy>' + esc(t('rw.copy')) + '</button><button type="button" class="btn ghost" data-rw-wa>' + esc(t('rw.wa')) + '</button><span class="tp-msg' + (msg && msg.bad ? ' bad' : '') + '" role="status">' + esc(msg ? msg.m : '') + '</span></div>'
          : '<p class="tp-empty">' + esc(t('rw.rq.none')) + '</p>') + '</div></section>';
  }
  function say(m, bad) {
    msg = { m: m, bad: bad }; const el = document.querySelector('#stock-plan .tp-msg');
    if (el) { el.textContent = m; el.classList.toggle('bad', !!bad); }
    setTimeout(function () { if (msg && msg.m === m) { msg = null; const e = document.querySelector('#stock-plan .tp-msg'); if (e) e.textContent = ''; } }, 5000);
  }

  function wire() {
    const m = document.getElementById('stock-plan');
    if (!m) return;
    m.addEventListener('change', function (e) {
      const k = e.target.dataset.rwPick, q = e.target.dataset.rwQty;
      if (k) { picked[k] = e.target.checked; render(true); const b = m.querySelector('[data-rw-pick="' + k + '"]'); if (b) b.focus(); }
      if (q) { const v = parseFloat(e.target.value); amounts[q] = isFinite(v) && v >= 0 ? v : 0; picked[q] = amounts[q] > 0; setTimeout(() => render(true), 0); }
    });
    m.addEventListener('focusout', () => setTimeout(function () { if (m.dataset.held && !(document.activeElement && m.contains(document.activeElement))) render(); }, 0));
    m.addEventListener('click', function (e) {
      const on = s => e.target.closest(s), ta = m.querySelector('textarea');
      let b;
      if ((b = on('[data-rw-lang]'))) { lang = b.dataset.rwLang; render(true); return; }
      if (on('[data-rw-copy]')) {
        const fallback = () => { ta.focus(); ta.select(); return document.execCommand('copy'); };
        (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).catch(() => { if (!fallback()) throw new Error('copy'); })
          .then(() => say(t('rw.copied'))).catch(() => say(t('rw.copyFail'), true));
        return;
      }
      if (on('[data-rw-wa]')) { window.open('https://wa.me/?text=' + encodeURIComponent(ta.value), '_blank', 'noopener'); return; }
      if ((b = on('[data-rw-issue]'))) {
        const k = b.dataset.rwIssue, q = Math.round(Number(b.dataset.q) * 10) / 10;
        if (!signedIn() || !confirm(t('rw.issueAsk', { q: n0(q), u: t('rw.u.kg'), m: name(k) }))) return;
        b.disabled = true;
        L.moveStock(k, 'out', q, t('rw.issueNote'), { clamp: true }).then(() => say(t('lab.inv.saved'))).catch(err => { b.disabled = false; say(t('lab.inv.errSave') + ' ' + (err.message || ''), true); });
      }
    });
  }

  wire();
  [['log', 'inventory_log'], ['acid', 'acid_additions'], ['ammonia', 'flux_treatments'], ['peroxide', 'peroxide_treatments'], ['salt', 'flux_salt_additions']]
    .forEach(x => database.ref(x[1]).on('value', s => { src[x[0]] = s.val() || {}; render(); }));
  database.ref('inventory').on('value', () => setTimeout(render, 0));
  if (window.I18N) I18N.onChange(() => { lang = null; render(true); });
  window.KGCStockPlan = { plan: plan, render: render };
})();
