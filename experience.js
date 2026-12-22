/* Presentation layer only. It never reads or writes factory records. */
(function () {
  'use strict';
  const root = document.documentElement;
  const descriptions = {
    'page-tasks': 'tasks', 'page-tanks': 'tanks', 'page-timing': 'timing',
    'page-actions': 'actions', 'page-acid': 'acid', 'page-pickling': 'pickling',
    'page-flux': 'flux', 'page-lab': 'lab', 'page-kettle': 'kettle',
    'page-coating': 'coating', 'page-standards': 'standards', 'page-zinc': 'zinc',
    'page-zincbal': 'zincbal', 'page-weekly': 'weekly', 'page-ironcap': 'ironcap'
  };
  // Pages whose first section only repeated the page title: that heading is
  // hidden and its more specific instruction becomes the page description.
  const leadText = {
    'page-tasks': 'tk.sub', 'page-actions': 'ac.sub', 'page-acid': 'acid.sub',
    'page-zincbal': 'zb.sub', 'page-weekly': 'wk.sub', 'page-standards': 'std.sub', 'page-zinc': 'zn.sub'
  };
  const editor = root.classList.contains('mode-edit');
  function update() {
    const active = document.querySelector('.topnav button[data-page].active');
    const page = active && active.dataset.page;
    const title = active && active.querySelector('[data-i18n]');
    const group = active && active.closest('.navgroup').querySelector('.navgroup-label');
    const heading = document.getElementById('experience-page-title');
    if (editor && heading && title) heading.textContent = title.textContent;
    document.getElementById('experience-page-group').textContent = editor && group ? group.textContent : t('experience.overview');
    document.getElementById('experience-role').textContent = t(editor ? 'experience.engineer' : 'experience.viewer');
    const shown = typeof currentPage === 'string' ? currentPage : page;
    document.getElementById('experience-description').textContent = editor
      ? t(leadText[shown] || 'experience.desc.' + (descriptions[shown] || 'tasks'))
      : t('experience.desc.manager');
    const date = document.getElementById('experience-date');
    const now = new Date();
    date.dateTime = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    date.textContent = now.toLocaleDateString(root.lang === 'en' ? 'en-GB' : 'ar-SA-u-ca-gregory-nu-latn', { weekday: 'short', day: 'numeric', month: 'short' });
    document.querySelectorAll('[data-i18n-aria]').forEach(el => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
    document.querySelectorAll('.topnav [data-page]').forEach(el => {
      if (el.classList.contains('active')) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
    document.querySelectorAll('.navgroup-label').forEach(el => el.setAttribute('aria-expanded', String(!el.parentElement.classList.contains('folded'))));
    updateThemeLabel();
  }
  function isDark() {
    return root.dataset.theme === 'dark' || (!root.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function updateThemeLabel() {
    const button = document.getElementById('experience-theme');
    const label = t(isDark() ? 'experience.light' : 'experience.dark');
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  document.getElementById('experience-theme').addEventListener('click', function () {
    root.dataset.theme = isDark() ? 'light' : 'dark';
    try { localStorage.setItem('kgc-appearance', root.dataset.theme); } catch (e) { /* unavailable storage */ }
    updateThemeLabel();
  });
  try {
    const theme = localStorage.getItem('kgc-appearance');
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  } catch (e) { /* retain system appearance */ }
  document.addEventListener('kgc:pagechange', update);
  document.addEventListener('click', function (e) {
    if (e.target.closest('.navgroup-label')) requestAnimationFrame(update);
  });
  // Keep the small-screen drawer usable with a keyboard as well as touch.
  document.addEventListener('keydown', function (e) {
    const nav = document.querySelector('.topnav.open');
    if (!nav || window.innerWidth >= 900) return;
    if (e.key === 'Escape') {
      toggleNav(); document.getElementById('navtoggle').focus();
    } else if (e.key === 'Tab') {
      const nodes = [...nav.querySelectorAll('button, [tabindex="0"]')].filter(el => el.getClientRects().length);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  // Bind the existing visual labels to their inputs without changing forms.
  document.querySelectorAll('.input-group, .field').forEach(function (group) {
    const label = group.querySelector('label');
    const input = group.querySelector('input[id], select[id], textarea[id]');
    if (label && input && !label.htmlFor) label.htmlFor = input.id;
  });
  // Connection status from Firebase itself, not a fixed sentence: the dot is
  // green while the database is reachable and amber when it is not.
  (function () {
    const bar = document.getElementById('syncbar');
    const msg = document.getElementById('syncmsg');
    if (!bar || !msg || typeof database === 'undefined') return;
    let state = 'wait', seen = false, unsent = 0, slow = false, timer = 0;
    function paint() {
      // saves made with no connection wait in this page; say how many
      const held = unsent > 0 && state === 'down', sending = unsent > 0 && slow && state === 'on';
      const key = held ? 'sync.waiting' : sending ? 'sync.sending' : state === 'on' ? 'sync.online' : state === 'down' ? 'sync.offline' : 'sync.connecting';
      bar.className = 'syncbar ' + (sending ? 'wait' : state);
      if (held) msg.removeAttribute('data-i18n'); else msg.setAttribute('data-i18n', key);
      msg.textContent = t(key, { n: unsent });
      bar.classList.toggle('held', held);
      bar.title = held ? t('sync.waitingTip') : state === 'on' ? t('sync.onlineTip') : state === 'down' ? t('sync.offlineTip') : '';
    }
    if (window.KGCOutbox) KGCOutbox.onChange(function (n) {
      unsent = n;
      clearTimeout(timer);
      if (!n) slow = false; else timer = setTimeout(function () { slow = true; paint(); }, 2000);
      paint();
    });
    try {
      database.ref('.info/connected').on('value', function (snap) {
        // the first "false" arrives before the socket opens; only a later drop counts
        if (snap.val() === true) { seen = true; state = 'on'; }
        else if (seen) state = 'down';
        paint();
      });
    } catch (e) { /* status stays "connecting" */ }
    // still not connected after a while: say so instead of waiting forever
    setTimeout(function () { if (!seen) { seen = true; state = 'down'; paint(); } }, 8000);
    if (window.I18N) I18N.onChange(paint);
    paint();
  })();
  // The iron capacity calculator is a separate page shown in a frame. It is
  // served from the same site, so it can take the site's colours and font
  // and grow to its own height instead of scrolling inside a fixed box.
  (function () {
    const frame = document.getElementById('ironcap-frame');
    if (!frame) return;
    const TOKENS = ['--surface', '--recess', '--ground', '--ink', '--ink-2', '--ink-3', '--line', '--line-strong',
      '--brand', '--brand-soft', '--brand-line', '--button-bg', '--button-ink', '--accent', '--accent-soft',
      '--warn', '--warn-soft', '--warn-line', '--crit', '--crit-soft', '--sans', '--mono'];
    let doc = null;
    function theme() {
      if (!doc) return;
      const css = getComputedStyle(root), el = doc.documentElement;
      TOKENS.forEach(function (k) { el.style.setProperty(k, css.getPropertyValue(k).trim()); });
      el.style.colorScheme = isDark() ? 'dark' : 'light';
    }
    function fit() {
      if (!doc || !doc.body) return;
      // the body's own height, not the frame viewport, so the frame can shrink too
      frame.style.height = Math.ceil(doc.body.getBoundingClientRect().height) + 'px';
    }
    frame.addEventListener('load', function () {
      try { doc = frame.contentDocument; } catch (e) { doc = null; }
      if (!doc) return;
      doc.documentElement.classList.add('embed');
      theme(); fit();
      if (window.ResizeObserver) new ResizeObserver(fit).observe(doc.body);
    });
    new MutationObserver(theme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
    document.addEventListener('kgc:pagechange', function () { requestAnimationFrame(fit); });
  })();
  if (window.I18N) I18N.onChange(update);
  document.addEventListener('DOMContentLoaded', update);
  update();
})();
