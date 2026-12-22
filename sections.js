/* Long pages show one group of sections at a time.
   ------------------------------------------------------------
   A small switcher under the page header picks the group; the other groups
   are hidden, not removed. Presentation only: every section is still
   rendered by its own script, and this file never reads or writes records.

   Static sections are tagged in index.html with data-sec="<group>". Pages
   whose script rebuilds its sections (pickling, zinc) get a tagger that
   marks them after every render; a MutationObserver re-applies the choice,
   so a live update never brings a hidden group back. Groups are switched
   with the sec-off class, never the hidden attribute, so a script that hides
   its own section keeps control of it.

   Printing shows every group (see kgc-ui.css), and the choice per page is
   remembered on this device. */
(function () {
  'use strict';
  const root = document.documentElement;
  const isEditor = root.classList.contains('mode-edit');

  const $$ = (sel, scope) => Array.from((scope || document).querySelectorAll(sel));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tag = (els, key) => els.forEach(el => { if (el && el.dataset.sec !== key) el.dataset.sec = key; });
  // placement helpers move the bar only when it is out of place, so the
  // observer that re-applies after every change does not loop
  const first = (page, bar) => { if (page.firstElementChild !== bar) page.prepend(bar); };
  const after = (ref, bar, page) => { if (!ref) return first(page, bar); if (ref.nextElementSibling !== bar) ref.after(bar); };
  const before = (ref, bar, page) => { if (!ref) return first(page, bar); if (ref.previousElementSibling !== bar) ref.before(bar); };
  // a group counts only when something in it would show: not hidden by its
  // own script, and not an empty mount
  const shows = el => !el.hidden && el.style.display !== 'none' && el.children.length > 0;

  /* page id -> { groups: [[key, i18n label]], place(page, bar), tagger(page) } */
  const PAGES = {
    'page-tanks': {
      groups: [['line', 'experience.tanks'], ['prod', 'sec.prod'], ['flux', 'sec.flux'], ['inv', 'lab.inv.title']],
      // the overview (alerts and key figures) stays above the switcher, even
      // after lab.js inserts the manager's inventory right after the overview
      place: (page, bar) => after(document.getElementById('executive-overview'), bar, page),
      tagger: () => {
        tag($$('#tanks-dashboard, #attention'), 'line');
        tag($$('#mgr-production, #manager-comparison'), 'prod');
        tag($$('#manager-flux-treatment'), 'flux');
        tag($$('#manager-inventory'), 'inv');      // added by lab.js for the manager view only
      }
    },
    'page-lab': {
      groups: [['dg', 'sec.degreaser'], ['iron', 'sec.iron'], ['inv', 'lab.inv.title']],
      place: (page, bar) => first(page, bar)
    },
    'page-flux': {
      groups: [['dose', 'sec.doses'], ['salt', 'sec.salt'], ['clean', 'sec.clean'], ['theory', 'sec.theory'], ['steps', 'sec.steps']],
      place: (page, bar) => first(page, bar)
    },
    'page-pickling': {
      groups: [['status', 'sec.pkStatus'], ['daily', 'pk.s3'], ['adds', 'pk.s4'], ['calc', 'sec.calcs']],
      place: (page, bar) => before(document.getElementById('pickling-main'), bar, page),
      // pickling.js renders: status, routing, daily log, additions, then the calculators
      tagger: () => $$('#pickling-main > section').forEach((s, i) => tag([s], ['status', 'status', 'daily', 'adds'][i] || 'calc'))
    },
    'page-zinc': {
      groups: [['sum', 'sec.summary'], ['days', 'sec.days'], ['rec', 'sec.rec']],
      place: (page, bar) => before(document.getElementById('zn-body'), bar, page),
      // zinc.js renders flat blocks: figures and charts, the daily table, then the reconciliation
      tagger: () => {
        let part = 'sum';
        $$('#zn-body > *').forEach(el => {
          if (el.classList.contains('lab-empty')) return;
          if (part === 'sum' && el.classList.contains('tablewrap')) part = 'days';
          else if (part === 'days' && !el.classList.contains('tablewrap')) part = 'rec';
          tag([el], part);
        });
      }
    }
  };

  let chosen = {};
  try { chosen = JSON.parse(localStorage.getItem('kgc-sections') || '{}') || {}; } catch (e) { chosen = {}; }
  const remember = () => { try { localStorage.setItem('kgc-sections', JSON.stringify(chosen)); } catch (e) { /* storage unavailable */ } };

  function apply(pageId) {
    const conf = PAGES[pageId];
    const page = document.getElementById(pageId);
    if (!conf || !page) return;
    if (conf.tagger) conf.tagger(page);
    // only groups that have something to show get a button
    const present = conf.groups.filter(g => $$('[data-sec="' + g[0] + '"]', page).some(shows));
    let bar = document.getElementById('sectabs-' + pageId);
    if (present.length < 2) {
      if (bar) bar.hidden = true;
      $$('[data-sec]', page).forEach(el => el.classList.remove('sec-off'));
      return;
    }
    let key = chosen[pageId];
    if (!present.some(g => g[0] === key)) key = present[0][0];
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'sectabs';
      bar.id = 'sectabs-' + pageId;
      bar.setAttribute('role', 'tablist');
      bar.addEventListener('click', e => {
        const b = e.target.closest('[data-sec-tab]');
        if (b) pick(pageId, b.dataset.secTab, true);
      });
      bar.addEventListener('keydown', e => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) === -1) return;
        const list = $$('[data-sec-tab]', bar);
        const i = list.findIndex(b => b.getAttribute('aria-selected') === 'true');
        const step = (e.key === 'ArrowLeft') === (root.dir === 'rtl') ? 1 : -1;
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (i + step + list.length) % list.length;
        e.preventDefault();
        pick(pageId, list[next].dataset.secTab, true);
      });
    }
    conf.place(page, bar);
    bar.hidden = false;
    bar.setAttribute('aria-label', t('sec.label'));
    // rebuild the buttons only when something they show changed: rewriting them
    // every time would drop focus and wake the observer again
    const sig = key + '|' + root.lang + '|' + present.map(g => g[0]).join(',');
    if (bar.dataset.sig !== sig) {
      bar.dataset.sig = sig;
      bar.innerHTML = present.map(g => {
        const on = g[0] === key;
        return '<button type="button" role="tab" data-sec-tab="' + g[0] + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '">' +
          esc(t(g[1])) + '</button>';
      }).join('');
    }
    $$('[data-sec]', page).forEach(el => el.classList.toggle('sec-off', el.dataset.sec !== key));
  }

  function pick(pageId, key, focus) {
    chosen[pageId] = key;
    remember();
    apply(pageId);
    if (focus) {
      const b = document.querySelector('#sectabs-' + pageId + ' [data-sec-tab="' + key + '"]');
      if (b) b.focus();
    }
  }

  function watch(pageId) {
    const page = document.getElementById(pageId);
    if (!page) return;
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; apply(pageId); });
    }).observe(page, { childList: true, subtree: true });
    apply(pageId);
  }

  function start() {
    Object.keys(PAGES).forEach(id => {
      if (!isEditor && id !== 'page-tanks') return;   // the manager only has the tanks page
      watch(id);
    });
    if (window.I18N) I18N.onChange(() => Object.keys(PAGES).forEach(apply));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  window.KGCSections = { apply: apply, pick: pick };
})();
