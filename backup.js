/* ============================================================
   Backup — every record in one file (weekly page, editor only)
   ------------------------------------------------------------
   Reads the whole database once and hands it over as JSON, the format the
   Firebase console imports. Nothing is written to the database; the date of
   the last download is remembered on this device only.
   ============================================================ */
(function () {
  'use strict';
  const mount = document.getElementById('backup');
  if (!mount || typeof IS_EDITOR === 'undefined' || !IS_EDITOR) return;
  const KEY = 'kgc-backup-at', DUE = 30;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  let msg = null, busy = false;
  const today = () => (window.KGCTank ? KGCTank.todayKey() : new Date().toISOString().slice(0, 10));
  const last = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };

  function render() {
    const at = last(), age = at && window.KGCTank ? KGCTank.today() - Math.floor(Date.parse(at + 'T00:00:00Z') / 86400000) : null;
    const line = !at ? t('bk.never') : t('bk.last', { d: at });
    mount.innerHTML = '<h3>' + esc(t('bk.title')) + '</h3><p>' + esc(t('bk.sub')) + '</p><div class="tp-end"><button type="button" class="btn ghost"' + (busy ? ' disabled' : '') + '>' + esc(t(busy ? 'bk.busy' : 'bk.go')) + '</button>' +
      '<span class="tp-msg' + (msg ? (msg.bad ? ' bad' : '') : ' bk-age' + (age == null || age > DUE ? ' due' : '')) + '" role="status">' + esc(msg ? msg.m : line) + '</span></div>';
  }
  mount.addEventListener('click', function (e) {
    if (!e.target.closest('button') || busy) return;
    if (typeof IS_AUTHED !== 'undefined' && !IS_AUTHED) { msg = { m: t('tp.signin'), bad: true }; render(); return; }
    busy = true; msg = null; render();
    // offline, once() waits for ever; say so instead
    const limit = new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 30000));
    Promise.race([database.ref('/').once('value'), limit]).then(function (s) {
      const data = s.val();
      if (!data || !Object.keys(data).length) throw new Error('empty');
      const text = JSON.stringify(data, null, 1), a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = 'kgc-backup-' + today() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      try { localStorage.setItem(KEY, today()); } catch (err) {}
      msg = { m: t('bk.done', { n: Object.keys(data).length, s: (text.length / 1048576).toFixed(1) }) };
    }).catch(err => { msg = { m: t(err.message === 'timeout' ? 'bk.slow' : 'bk.fail'), bad: true }; })
      .then(() => { busy = false; render(); });
  });
  if (window.I18N) I18N.onChange(() => { msg = null; render(); });
  render();
})();
