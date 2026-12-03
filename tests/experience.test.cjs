const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function loadI18n() {
  const nodes = [];
  const document = {
    documentElement: { lang: '', dir: '', classList: { toggle() {} } },
    querySelectorAll() { return nodes; },
    addEventListener() {}
  };
  const context = { window: {}, document, localStorage: { getItem() { return null; }, setItem() {} }, console };
  vm.runInNewContext(read('i18n.js'), context);
  return context.window.I18N;
}

test('the complete experience ships every new visible string in Arabic and English', () => {
  const i18n = loadI18n();
  const required = [
    'experience.skip', 'experience.navSub', 'experience.workspace', 'experience.managerTitle',
    'experience.overview', 'experience.nowNote', 'experience.comparison',
    'experience.comparisonNote', 'experience.production', 'experience.tanks', 'experience.engineer',
    'experience.viewer', 'experience.desc.manager', 'experience.desc.tasks', 'experience.desc.acid',
    'experience.desc.flux', 'experience.desc.zinc', 'experience.desc.weekly',
    'design.chart.productionDays', 'design.chart.controlBand', 'design.chart.missing',
    'design.chart.details', 'design.chart.period', 'design.chart.last14',
    'design.chart.last30', 'design.chart.all'
  ];
  for (const lang of ['ar', 'en']) {
    for (const key of required) assert.notEqual(i18n.tIn(lang, key), key, `${key} missing in ${lang}`);
  }
});

test('workspace structure remains addressable and stylesheet order avoids an unstyled first paint', () => {
  const html = read('index.html');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual(duplicates, []);
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(head, /href="experience\.css(?:\?v=[^"]+)?"/);
  assert.match(head, /href="workspace-design\.css(?:\?v=[^"]+)?"/);
  assert.match(html, /<script src="experience\.js(?:\?v=[^"]+)?"><\/script>/);
  for (const page of ['tasks', 'tanks', 'timing', 'actions', 'acid', 'pickling', 'flux', 'lab', 'kettle', 'coating', 'standards', 'zinc', 'zincbal', 'weekly']) {
    assert.equal((html.match(new RegExp(`id="page-${page}"`, 'g')) || []).length, 1, `page-${page} mount changed`);
  }
  const managerOrder = ['id="mgr-alerts"', 'id="tanks-dashboard"', 'id="mgr-production"', 'id="manager-comparison"']
    .map(marker => html.indexOf(marker));
  assert.ok(managerOrder.every(position => position >= 0), 'manager decision sections exist');
  assert.deepEqual([...managerOrder].sort((a, b) => a - b), managerOrder, 'manager decision sections keep their intended order');
});

test('new presentation styles are structurally balanced', () => {
  for (const file of ['experience.css', 'workspace-design.css', 'kgc-ui.css']) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${file} braces`);
  }
});

test('merged menu: every page is reachable from exactly one menu entry, with tab labels in both languages', () => {
  const html = read('index.html');
  const i18n = loadI18n();
  const entries = [...html.matchAll(/<button type="button"(?: class="active")? data-page="(page-[a-z]+)"(?: data-group="([a-z -]+)")?/g)]
    .map(m => (m[2] ? m[2].split(' ') : [m[1]]));
  const reachable = entries.flat();
  const pages = [...html.matchAll(/<div id="(page-[a-z]+)" class="app-page/g)].map(m => m[1]);
  assert.equal(entries.length, 10, 'ten menu entries');
  assert.deepEqual([...reachable].sort(), [...pages].sort(), 'each page sits under one menu entry');
  assert.equal(new Set(reachable).size, reachable.length, 'no page listed twice');
  // the group's own page opens first, so it must be the first tab
  for (const group of entries) assert.equal(html.includes(`data-page="${group[0]}"`), true);
  const labels = ['nav.picklingGroup', 'nav.qualityGroup', 'nav.zincGroup', 'nav.tab.tasks', 'nav.tabsLabel', 'nav.ironcap',
    'nav.actions', 'nav.pickling', 'nav.acid', 'nav.coating', 'nav.standards', 'nav.zinc', 'nav.zincbal',
    'experience.desc.ironcap', 'sync.online', 'sync.offline', 'sync.connecting', 'sync.onlineTip', 'sync.offlineTip'];
  for (const lang of ['ar', 'en']) for (const key of labels) assert.notEqual(i18n.tIn(lang, key), key, `${key} missing in ${lang}`);
});

test('the final design layer is the last stylesheet in <head>', () => {
  const head = read('index.html').split('</head>')[0];
  const sheets = [...head.matchAll(/<link rel="stylesheet" href="([\w.-]+\.css)/g)].map(m => m[1]);
  assert.equal(sheets[sheets.length - 1], 'kgc-ui.css');
  assert.ok(head.lastIndexOf('kgc-ui.css') > head.lastIndexOf('</style>'), 'after the inline head styles');
});

test('section switcher: every tagged section belongs to a declared group, with labels in both languages', () => {
  const html = read('index.html');
  const src = read('sections.js');
  const i18n = loadI18n();
  // groups declared per page in sections.js: [['key', 'i18n.key'], ...]
  const declared = {};
  for (const m of src.matchAll(/'(page-[a-z]+)': \{\s*groups: \[([^\n]+)\],/g)) {
    declared[m[1]] = [...m[2].matchAll(/\['([a-z]+)', '([\w.]+)'\]/g)].map(g => ({ key: g[1], label: g[2] }));
  }
  assert.deepEqual(Object.keys(declared).sort(), ['page-flux', 'page-lab', 'page-pickling', 'page-tanks', 'page-zinc']);
  // static tags in the markup point at a group of the page they sit in
  for (const pageId of ['page-lab', 'page-flux']) {
    const start = html.indexOf(`<div id="${pageId}"`);
    const body = html.slice(start, html.indexOf('\n</div>', start));
    const keys = new Set([...body.matchAll(/data-sec="([a-z]+)"/g)].map(m => m[1]));
    assert.deepEqual([...keys].sort(), declared[pageId].map(g => g.key).sort(), `${pageId} tags match its groups`);
  }
  for (const lang of ['ar', 'en']) {
    for (const key of ['sec.label', ...Object.values(declared).flat().map(g => g.label)]) {
      assert.notEqual(i18n.tIn(lang, key), key, `${key} missing in ${lang}`);
    }
  }
  // loads after the scripts that render the pages it switches
  assert.ok(html.indexOf('src="sections.js') > html.indexOf('src="pickling.js'), 'after pickling.js');
  assert.ok(html.indexOf('src="sections.js') > html.indexOf('src="zinc.js'), 'after zinc.js');
  // hiding is screen-only, so printing a page prints every group
  assert.match(read('kgc-ui.css'), /@media screen \{ html body \.sec-off \{ display:none !important; \} \}/);
});
