/* ============================================================
   Outbox — saves that have not reached the database yet
   ------------------------------------------------------------
   With no internet the Firebase library shows a save at once but holds it in
   the page's memory, and closing the page loses it with no warning. This
   counts every save from the moment it is made until the server answers, so
   the page can say how many are waiting, and asks before a tab with waiting
   saves is closed.

   It wraps the references one database object hands out, not the library, and
   passes every argument and result through unchanged.
   ============================================================ */
(function () {
  'use strict';
  let waiting = 0;
  const listeners = [];
  const tell = () => listeners.forEach(fn => { try { fn(waiting); } catch (e) { console.error('[outbox]', e); } });

  function track(p) {
    if (!p || typeof p.then !== 'function') return p;
    waiting++; tell();
    const done = () => { waiting = Math.max(0, waiting - 1); tell(); };
    // a refused save still reaches whoever made it; this only stops counting it
    p.then(done, e => { done(); console.warn('[outbox] save refused:', e && (e.code || e.message)); });
    return p;
  }

  function wrap(ref) {
    if (!ref || ref.__outbox) return ref;
    ['set', 'update', 'remove', 'transaction'].forEach(function (m) {
      const f = ref[m];
      if (typeof f === 'function') ref[m] = function () { return track(f.apply(ref, arguments)); };
    });
    const push = ref.push, child = ref.child;
    if (typeof push === 'function') ref.push = function (v) {
      const r = push.apply(ref, arguments);
      // push() with no value only reserves a key; the save is the set() that follows
      return v === undefined ? wrap(r) : track(r);
    };
    if (typeof child === 'function') ref.child = function () { return wrap(child.apply(ref, arguments)); };
    try { Object.defineProperty(ref, '__outbox', { value: true }); } catch (e) {}
    return ref;
  }

  function watch(db) {
    const ref = db.ref;
    db.ref = function () { return wrap(ref.apply(db, arguments)); };
  }

  window.addEventListener('beforeunload', function (e) { if (waiting) { e.preventDefault(); e.returnValue = ''; } });
  window.KGCOutbox = { watch: watch, waiting: () => waiting, onChange: fn => listeners.push(fn) };
})();
