/* ============================================================
   Zinc efficiency & production — KGC
   ------------------------------------------------------------
   Reads the plant's own monthly "Daily production Report" .xlsx
   in the browser and tracks zinc consumption against the limit
   written in that same sheet (B35: "Less Than 4% Or More Than 9%").

   The xlsx is unzipped with the browser's native DecompressionStream
   and parsed with DOMParser — no external library, matching the
   dependency-free approach used everywhere else in this project.

   Parsing is keyed on the Description column text, not on fixed row
   numbers, so inserting a row in the template doesn't break it.

   Depends on globals from index.html:
     database, IS_EDITOR, IS_AUTHED, I18N / t()
   ============================================================ */
(function () {
  'use strict';

  if (typeof database === 'undefined') {
    console.error('[zinc] Firebase database is not available.');
    return;
  }

  // The plant's own control band, taken from the report sheet itself.
  const PCT_MIN = 4, PCT_MAX = 9;

  let days = {};   // 'YYYY-MM-DD' -> {dayTon, nightTon, totalTon, dayPct, nightPct, totalPct, ...}

  /* The report's "Tonnage" rows are kilograms despite the name: a month
     reading 1.8 million cannot be tonnes, the zinc added divides into it at
     the consumption percentage the same sheet reports, and it puts a jig at
     about a tonne. The stored records keep the sheet's own numbers, so old
     and new imports stay consistent; the conversion happens here, on the way
     to the screen. Output per jig stays in kg, which is what a jig load is. */
  const KG_PER_TONNE = 1000;
  const toT = kg => (Number(kg) || 0) / KG_PER_TONNE;
  const fmtT = kg => toT(kg).toLocaleString('en-US', { maximumFractionDigits: 1 });

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const pad = n => (n < 10 ? '0' : '') + n;
  const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };

  /* ---------------- xlsx reading (no library) ---------------- */

  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /** Minimal ZIP central-directory reader — enough for xlsx parts. */
  async function unzip(buf) {
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    // locate End Of Central Directory
    let eocd = -1;
    for (let i = u8.length - 22; i >= 0 && i > u8.length - 65558; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('not a zip');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);

    const out = {};
    const dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const cmtLen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));

      // local header tells us where the data actually starts
      const lNameLen = dv.getUint16(lho + 26, true);
      const lExtraLen = dv.getUint16(lho + 28, true);
      const dataStart = lho + 30 + lNameLen + lExtraLen;
      const raw = u8.subarray(dataStart, dataStart + compSize);

      if (name.endsWith('.xml')) {
        out[name] = method === 0 ? raw : await inflateRaw(raw);
      }
      p += 46 + nameLen + extraLen + cmtLen;
    }
    return out;
  }

  const colOf = ref => (ref.match(/^[A-Z]+/) || [''])[0];
  const rowOf = ref => parseInt(ref.replace(/^[A-Z]+/, ''), 10);

  /** Parse the workbook into {sheetName, grid: {row: {col: value}}}. */
  async function readWorkbook(file) {
    const parts = await unzip(await file.arrayBuffer());
    const dec = new TextDecoder();
    const dp = new DOMParser();

    const shared = [];
    if (parts['xl/sharedStrings.xml']) {
      const sx = dp.parseFromString(dec.decode(parts['xl/sharedStrings.xml']), 'application/xml');
      sx.querySelectorAll('si').forEach(si => {
        shared.push(Array.from(si.querySelectorAll('t')).map(t => t.textContent).join(''));
      });
    }

    const sheetPath = Object.keys(parts).find(n => /^xl\/worksheets\/sheet1\.xml$/.test(n));
    if (!sheetPath) throw new Error('no sheet');
    const sx = dp.parseFromString(dec.decode(parts[sheetPath]), 'application/xml');

    const grid = {};
    sx.querySelectorAll('c').forEach(c => {
      const ref = c.getAttribute('r'); if (!ref) return;
      const type = c.getAttribute('t');
      let val = null;
      const is = c.querySelector('is');
      const v = c.querySelector('v');
      if (is) val = Array.from(is.querySelectorAll('t')).map(t => t.textContent).join('');
      else if (v) val = type === 's' ? shared[parseInt(v.textContent, 10)] : v.textContent;
      if (val == null) return;
      const r = rowOf(ref);
      (grid[r] = grid[r] || {})[colOf(ref)] = val;
    });
    return grid;
  }

  /* ---------------- report interpretation ---------------- */

  const MONTHS = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };

  /** "Daily production Report KGC- SEP 2026" -> {year, month} */
  function periodFrom(grid) {
    const title = (grid[1] && grid[1].A) || '';
    const m = title.match(/([A-Za-z]{3})[A-Za-z]*\s+(\d{4})/);
    if (!m) return null;
    const mon = MONTHS[m[1].toLowerCase()];
    return mon ? { year: parseInt(m[2], 10), month: mon } : null;
  }

  /** Column letter -> day number, read from the day-number header row. */
  function dayColumns(grid) {
    for (let r = 1; r <= 8; r++) {
      const row = grid[r]; if (!row) continue;
      const map = {};
      Object.keys(row).forEach(col => {
        const n = Number(row[col]);
        if (col !== 'A' && col !== 'B' && Number.isInteger(n) && n >= 1 && n <= 31) map[col] = n;
      });
      if (Object.keys(map).length >= 20) return map;   // a real day header, not a stray number row
    }
    return null;
  }

  /* Rows are found by their Description text so the template can gain or
     lose rows without breaking the import. */
  const WANTED = [
    { key: 'jigs',    re: /^jigs$/i },
    { key: 'znOpen',  re: /^zinc\s*opening$/i },
    { key: 'actOpen', re: /^actual\s*opening$/i },
    { key: 'actClose',re: /^actual\s*closing$/i },
    { key: 'ton',     re: /^tonnage$/i },
    { key: 'consCM',  re: /^consumption\s*cm$/i },
    { key: 'consPct', re: /^consumption\s*%$/i },
    { key: 'dross',   re: /^drossing$/i },
    { key: 'release', re: /^zinc\s*release$/i },
    { key: 'totTon',  re: /^total\s*ton$/i }
  ];

  /** Walk rows top-down, tracking which block (day/night/total) we're inside. */
  function extract(grid, dayCols) {
    const rows = Object.keys(grid).map(Number).sort((a, b) => a - b);
    let block = null;
    const found = {};   // block -> key -> {col: value}

    rows.forEach(r => {
      const row = grid[r];
      const b = (row.B || '').trim();
      if (/day\s*production/i.test(b)) { block = 'day'; return; }
      if (/night\s*production/i.test(b)) { block = 'night'; return; }
      if (/^total$/i.test(b)) { block = 'total'; return; }
      if (!block || !b) return;
      const hit = WANTED.find(w => w.re.test(b));
      if (!hit) return;
      (found[block] = found[block] || {})[hit.key] = row;
    });
    return found;
  }

  function buildDays(grid) {
    const period = periodFrom(grid);
    const dayCols = dayColumns(grid);
    if (!period || !dayCols) return null;
    const found = extract(grid, dayCols);

    const out = {};
    Object.keys(dayCols).forEach(col => {
      const dnum = dayCols[col];
      const date = period.year + '-' + pad(period.month) + '-' + pad(dnum);

      const get = (block, key) => {
        const row = found[block] && found[block][key];
        return row && row[col] != null ? num(row[col]) : 0;
      };

      const rec = {
        date: date,
        dayTon: get('day', 'ton'),
        nightTon: get('night', 'ton'),
        dayJigs: get('day', 'jigs'),
        nightJigs: get('night', 'jigs'),
        dayCM: get('day', 'consCM'),
        nightCM: get('night', 'consCM'),
        totalCM: get('total', 'consCM'),
        dross: get('total', 'dross'),
        release: get('total', 'release'),
        // bath level, theoretical vs measured — the basis of the reconciliation
        dayZnOpen: get('day', 'znOpen'),
        dayActOpen: get('day', 'actOpen'),
        dayActClose: get('day', 'actClose'),
        nightZnOpen: get('night', 'znOpen'),
        nightActOpen: get('night', 'actOpen'),
        nightActClose: get('night', 'actClose')
      };
      rec.totalTon = get('total', 'totTon') || (rec.dayTon + rec.nightTon);

      // Percentages in the sheet are stored as fractions (0.0734 = 7.34%)
      const pct = v => v > 0 && v < 1 ? v * 100 : v;
      rec.dayPct = pct(get('day', 'consPct'));
      rec.nightPct = pct(get('night', 'consPct'));
      rec.totalPct = pct(get('total', 'consPct'));

      /* Keep any day that carries a figure, not just a day that produced.
         The template ships pre-filled with zeros for the whole month, which
         is what this filter is for — but dross is pulled during the weekly
         maintenance stop, on precisely the days that produce nothing, so a
         production-only test threw those readings away. */
      if (rec.totalTon > 0 || rec.dayTon > 0 || rec.nightTon > 0 ||
          rec.dross > 0 || rec.release > 0 || rec.totalCM > 0) out[date] = rec;
    });
    return { period: period, days: out };
  }

  /* ---------------- import flow ---------------- */

  async function handleFile(file) {
    const status = document.getElementById('zn-status');
    const say = (msg, bad) => { if (status) { status.textContent = msg; status.style.color = bad ? 'var(--crit)' : 'var(--accent)'; } };

    if (!IS_EDITOR || !IS_AUTHED) { say(t('zn.needAuth'), true); return; }
    if (typeof DecompressionStream === 'undefined') { say(t('zn.noSupport'), true); return; }

    say(t('zn.reading'));
    try {
      const grid = await readWorkbook(file);
      const parsed = buildDays(grid);
      if (!parsed) { say(t('zn.badFormat'), true); return; }
      const keys = Object.keys(parsed.days);
      if (!keys.length) { say(t('zn.noRows'), true); return; }

      const updates = {};
      keys.forEach(d => { updates['zinc_daily/' + d] = parsed.days[d]; });
      await database.ref().update(updates);
      say(t('zn.imported', { n: keys.length }));
    } catch (e) {
      console.error('[zinc] import failed', e);
      say(t('zn.failed') + ' ' + (e.message || ''), true);
    }
  }

  /* ---------------- rendering ---------------- */

  function tier(pct) {
    if (!pct) return null;
    if (pct < PCT_MIN) return 'low';
    if (pct > PCT_MAX) return 'high';
    return 'ok';
  }
  const TIER_VAR = { ok: '--accent', low: '--warn', high: '--crit' };

  function pill(pct) {
    const tr = tier(pct);
    if (!tr) return '<span class="zn-pill" style="color:var(--ink-3);border-color:var(--line);background:var(--recess)">—</span>';
    const v = 'var(' + TIER_VAR[tr] + ')';
    return '<span class="zn-pill" style="color:' + v + ';border-color:' + v + '66;background:' + v + '1a">' +
      pct.toFixed(2) + '% · ' + esc(t('zn.tier.' + tr)) + '</span>';
  }

  function sorted() {
    return Object.values(days).filter(d => d && d.date).sort((a, b) => a.date < b.date ? -1 : 1);
  }

  /* Weekly off days (and any other day with nothing run) are kept in the log
     when they carry a drossing/release event — see buildDays — but a zero
     tonnage point still bends the trend line down to the floor and back up,
     making every real swing in the % or tonnage series look smaller than it
     is. Charts only care about days something actually moved through the
     kettle, so they draw from this instead of the full log. */
  const productionDays = list => list.filter(d => Number.isFinite(Number(d.totalTon)) && Number(d.totalTon) > 0);

  // Chart range is a view preference only; the saved records and summary
  // calculations remain unchanged. Missing percentages in the report are
  // represented as gaps, never as zero consumption.
  const chartRanges = { editor: 30, manager: 14 };
  const reading = value => value !== null && value !== '' && value !== undefined &&
    Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const pctText = value => reading(value) === null ? '—' : Number(value).toFixed(2) + '%';

  function chartDate(date) {
    const value = new Date(date + 'T00:00:00Z');
    if (!Number.isFinite(value.getTime())) return date;
    return new Intl.DateTimeFormat(window.I18N && I18N.lang === 'en' ? 'en-GB' : 'ar', {
      day: 'numeric', month: 'short', timeZone: 'UTC'
    }).format(value);
  }

  // Keep both ends without crowding the last two dates into the same space.
  function dateTicks(list, X, y) {
    const count = Math.min(6, list.length);
    const indices = new Set(Array.from({ length: count }, (_, i) =>
      count === 1 ? 0 : Math.round(i * (list.length - 1) / (count - 1))));
    return Array.from(indices).map(i => '<text class="axis-label chart-date" x="' +
      X(i).toFixed(1) + '" y="' + y + '" text-anchor="middle">' + esc(chartDate(list[i].date)) + '</text>').join('');
  }

  function chartScale(high, floor) {
    const target = Math.max(floor, high * 1.16);
    const raw = target / 4;
    const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 3, 5, 10].find(n => n * magnitude >= raw) * magnitude;
    return { step: step, top: Math.ceil(target / step) * step };
  }

  function pointDetail(d, isProduction) {
    const pct = reading(d.totalPct);
    const percentage = pct === null ? t('design.chart.missing') : pct.toFixed(2) + '% · ' + t('zn.tier.' + tier(pct));
    const rows = isProduction ? [
      t('zn.legend.ton') + ': ' + fmtT(d.totalTon) + ' ' + t('mgr.ton'),
      t('zn.col.dayTon') + ': ' + fmtT(d.dayTon) + ' · ' + t('zn.col.nightTon') + ': ' + fmtT(d.nightTon),
      t('zn.legend.pct') + ': ' + percentage
    ] : [t('zn.legend.pct') + ': ' + percentage,
      t('zn.legend.ton') + ': ' + fmtT(d.totalTon) + ' ' + t('mgr.ton')];
    return { html: '<b>' + esc(d.date) + '</b>' + rows.map(row => '<i>' + esc(row) + '</i>').join(''),
      label: d.date + '. ' + rows.join('. ') };
  }

  function pointAttributes(d, isProduction) {
    const detail = pointDetail(d, isProduction);
    return ' tabindex="0" role="img" aria-label="' + esc(detail.label) + '" data-tip="' + esc(detail.html) + '"';
  }

  function chart(list) {
    if (!list.length) return '';
    const W = 680, H = 286, PL = 52, PR = 28, PT = 20, PB = 46;
    const iw = W - PL - PR, ih = H - PT - PB;
    const values = list.map(d => reading(d.totalPct)).filter(v => v !== null);
    const scale = chartScale(Math.max(0, ...values), 12);
    const X = i => PL + iw / list.length * (i + .5);
    const Y = v => PT + ih - v / scale.top * ih;
    let grid = '';
    for (let v = 0; v <= scale.top; v += scale.step) {
      grid += '<line class="grid" x1="' + PL + '" y1="' + Y(v).toFixed(1) + '" x2="' + (W - PR) + '" y2="' + Y(v).toFixed(1) + '"/>' +
        '<text class="axis-label" x="' + (PL - 12) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end">' + Number(v.toFixed(2)) + '%</text>';
    }
    const band = '<rect class="control-band" x="' + PL + '" y="' + Y(PCT_MAX).toFixed(1) + '" width="' + iw +
      '" height="' + (Y(PCT_MIN) - Y(PCT_MAX)).toFixed(1) + '" fill="var(--accent)" opacity=".06"/>' +
      [PCT_MIN, PCT_MAX].map(v => '<line class="limit-line" stroke="var(--accent)" x1="' + PL + '" y1="' + Y(v).toFixed(1) +
        '" x2="' + (W - PR) + '" y2="' + Y(v).toFixed(1) + '"/>' +
        '<text class="axis-limit" x="' + (W - PR - 5) + '" y="' + (Y(v) - 6).toFixed(1) +
        '" text-anchor="end" fill="var(--accent)">' + v + '%</text>').join('');

    const points = list.map((d, i) => ({ x: X(i), value: reading(d.totalPct), d: d }));
    let line = '', segment = [], areas = '';
    const closeArea = () => {
      if (segment.length > 1) areas += '<path class="chart-area" d="' + segment.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + Y(p.value).toFixed(1)).join(' ') +
        ' L' + segment[segment.length - 1].x.toFixed(1) + ' ' + (PT + ih) + ' L' + segment[0].x.toFixed(1) + ' ' + (PT + ih) + ' Z" fill="var(--fact)" opacity=".05"/>';
      segment = [];
    };
    points.forEach(p => {
      if (p.value === null) { closeArea(); return; }
      line += (segment.length ? ' L' : ' M') + p.x.toFixed(1) + ' ' + Y(p.value).toFixed(1);
      segment.push(p);
    });
    closeArea();
    const dots = points.map((p, i) => {
      const attrs = pointAttributes(p.d, false), x = p.x.toFixed(1);
      if (p.value === null) return '<g class="pt-g chart-point is-missing" data-missing="true"' + attrs + '>' +
        '<path class="missing-mark" d="M' + (p.x - 3).toFixed(1) + ' ' + (PT + ih + 10) + ' h6" stroke="var(--ink-3)" stroke-width="2"/>' +
        '<circle class="hit" r="13" cx="' + x + '" cy="' + (PT + ih + 10) + '" fill="transparent"/></g>';
      const y = Y(p.value).toFixed(1), color = 'var(' + TIER_VAR[tier(p.value)] + ')';
      return '<g class="pt-g chart-point' + (i === points.length - 1 ? ' is-latest' : '') + '"' + attrs + '>' +
        '<line class="chart-guide" x1="' + x + '" y1="' + PT + '" x2="' + x + '" y2="' + (PT + ih) + '"/>' +
        (i === points.length - 1 ? '<circle class="latest-halo" r="10" cx="' + x + '" cy="' + y + '" fill="' + color + '" opacity=".13"/>' : '') +
        '<circle class="pt-dot" r="4.3" cx="' + x + '" cy="' + y + '" fill="var(--surface)" stroke="' + color + '" stroke-width="2.5"/>' +
        '<circle class="hit" r="15" cx="' + x + '" cy="' + y + '" fill="transparent"/></g>';
    }).join('');
    const legend = '<div class="chart-legend"><span class="lg"><i class="sw sw-pct"></i>' + esc(t('zn.legend.pct')) +
      '</span><span class="lg chart-range"><i class="sw sw-band"></i>' + esc(t('design.chart.controlBand')) + ' 4–9%</span></div>';
    return '<div class="chart-wrap zinc-chart">' + legend + '<div class="chart-tip" aria-hidden="true"></div>' +
      '<svg class="lab-svg" viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="' + esc(t('zn.legend.pct')) + '" preserveAspectRatio="xMidYMid meet">' +
      '<title>' + esc(t('zn.legend.pct')) + '</title>' + band + grid + areas +
      '<path class="series zinc-series" d="' + line.trim() + '"/>' + dots + dateTicks(list, X, H - 13) + '</svg></div>';
  }

  /** Average output per jig for one shift, over the days that logged both. */
  function jigTon(list, tonKey, jigKey) {
    let ton = 0, jigs = 0;
    list.forEach(function (d) {
      if ((d[jigKey] || 0) > 0 && (d[tonKey] || 0) > 0) { ton += d[tonKey]; jigs += d[jigKey]; }
    });
    return jigs ? ton / jigs : 0;
  }

  /* ---------------- zinc reconciliation ----------------
     The report records a theoretical opening level for each shift alongside
     the level actually measured. Where they part company is zinc that left
     the kettle without being booked — the figure that goes unnoticed while
     only consumption % is watched. */

  function reconcile(list) {
    const rows = [];
    list.forEach(function (d) {
      [['day', d.dayZnOpen, d.dayActOpen], ['night', d.nightZnOpen, d.nightActOpen]].forEach(function (p) {
        const theo = num(p[1]), act = num(p[2]);
        if (!theo || !act) return;            // shift not recorded
        rows.push({ date: d.date, shift: p[0], theo: theo, act: act, diff: act - theo });
      });
    });
    if (!rows.length) return null;

    const diffs = rows.map(r => r.diff);
    const net = diffs.reduce((s, v) => s + v, 0);
    const absSum = diffs.reduce((s, v) => s + Math.abs(v), 0);
    const worst = rows.slice().sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0];
    return { rows: rows, net: net, absSum: absSum, mean: net / rows.length, worst: worst };
  }

  function reconcileHTML(list) {
    const r = reconcile(list);
    if (!r) return '';
    const stat = (k, v, unit, hot) =>
      '<div class="pt-stat' + (hot ? ' hot' : '') + '"><span class="k">' + esc(k) + '</span>' +
      '<span class="v">' + v + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</span></div>';
    const sign = v => (v > 0 ? '+' : '') + v.toFixed(2);
    // a persistent one-way gap matters more than noise that cancels out
    const biased = Math.abs(r.net) > r.absSum * 0.5 && Math.abs(r.net) > 1;

    const worstRows = r.rows.slice().sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 8);
    return '<p class="panel-label" style="margin:26px 0 10px">' + esc(t('zn.rec.title')) + '</p>' +
      '<div class="pt-stats">' +
        stat(t('zn.rec.shifts'), r.rows.length) +
        stat(t('zn.rec.net'), sign(r.net), 'cm', biased) +
        stat(t('zn.rec.mean'), sign(r.mean), 'cm') +
        stat(t('zn.rec.gross'), r.absSum.toFixed(2), 'cm') +
      '</div>' +
      '<div class="zn-note" style="' + (biased ? '' : 'color:var(--ink-3);background:var(--recess);border-color:var(--line)') + '">' +
        esc(biased ? t('zn.rec.biased', { d: sign(r.net) }) : t('zn.rec.balanced')) + '</div>' +
      '<div class="tablewrap"><table><thead><tr>' +
        '<th>' + esc(t('zn.col.date')) + '</th><th>' + esc(t('zn.rec.shift')) + '</th>' +
        '<th>' + esc(t('zn.rec.theo')) + '</th><th>' + esc(t('zn.rec.act')) + '</th>' +
        '<th>' + esc(t('zn.rec.diff')) + '</th>' +
      '</tr></thead><tbody>' +
      worstRows.map(function (x) {
        const col = Math.abs(x.diff) >= 0.5 ? (x.diff < 0 ? 'var(--crit)' : 'var(--warn)') : 'var(--ink)';
        return '<tr>' +
          '<td class="num">' + esc(x.date) + '</td>' +
          '<td>' + esc(t(x.shift === 'day' ? 'zn.shift.day' : 'zn.shift.night')) + '</td>' +
          '<td class="num">' + x.theo.toFixed(2) + '</td>' +
          '<td class="num">' + x.act.toFixed(2) + '</td>' +
          '<td class="num" style="color:' + col + '">' + sign(x.diff) + '</td>' +
        '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function render() {
    const mount = document.getElementById('zn-body');
    if (!mount) return;
    const list = sorted();
    const chartDays = productionDays(list);

    if (!list.length) {
      mount.innerHTML = '<div class="lab-empty">' + esc(t('zn.empty')) + '</div>';
      return;
    }

    const totTon = list.reduce((s, d) => s + (d.totalTon || 0), 0);
    const totCM = list.reduce((s, d) => s + (d.totalCM || 0), 0);
    const avgPct = list.filter(d => d.totalPct > 0);
    const mean = avgPct.length ? avgPct.reduce((s, d) => s + d.totalPct, 0) / avgPct.length : 0;
    const outside = avgPct.filter(d => tier(d.totalPct) !== 'ok').length;

    /* Jigs, drossing and zinc release come in with every import but were never
       surfaced. Output per jig is the plant's own productivity measure, and a
       shift can breach the limit while the day's total still looks fine — so
       the shifts are counted separately from the daily totals. */
    const totDross = list.reduce((s, d) => s + (d.dross || 0), 0);
    const totRelease = list.reduce((s, d) => s + (d.release || 0), 0);
    const totJigs = list.reduce((s, d) => s + (d.dayJigs || 0) + (d.nightJigs || 0), 0);
    const perJig = totJigs ? totTon / totJigs : 0;

    const dayJigTon = jigTon(list, 'dayTon', 'dayJigs');
    const nightJigTon = jigTon(list, 'nightTon', 'nightJigs');

    // shifts outside the band, counted one by one
    let shiftBad = 0, hiddenDays = 0;
    list.forEach(function (d) {
      const bad = (d.dayPct > 0 && tier(d.dayPct) !== 'ok' ? 1 : 0) +
                  (d.nightPct > 0 && tier(d.nightPct) !== 'ok' ? 1 : 0);
      shiftBad += bad;
      // the day's total hides the breach — the case worth flagging
      if (bad && d.totalPct > 0 && tier(d.totalPct) === 'ok') hiddenDays++;
    });

    const stat = (k, v, unit, hot) =>
      '<div class="pt-stat' + (hot ? ' hot' : '') + '"><span class="k">' + esc(k) + '</span>' +
      '<span class="v">' + v + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</span></div>';

    const rows = list.slice().reverse().map(function (d) {
      const jigs = (d.dayJigs || 0) + (d.nightJigs || 0);
      const pj = jigs ? (d.totalTon || 0) / jigs : 0;
      const shiftIssue = (d.dayPct > 0 && tier(d.dayPct) !== 'ok') || (d.nightPct > 0 && tier(d.nightPct) !== 'ok');
      const masked = shiftIssue && d.totalPct > 0 && tier(d.totalPct) === 'ok';
      return '<tr' + (masked ? ' class="zn-masked"' : '') + '>' +
        '<td class="num">' + esc(d.date) +
          (masked ? ' <span class="zn-flag" title="' + esc(t('zn.maskedHint')) + '">!</span>' : '') + '</td>' +
        '<td class="num">' + fmtT(d.dayTon) + '</td>' +
        '<td class="num">' + fmtT(d.nightTon) + '</td>' +
        '<td class="num">' + fmtT(d.totalTon) + '</td>' +
        '<td class="num">' + (jigs ? (d.dayJigs || 0) + ' / ' + (d.nightJigs || 0) : '—') + '</td>' +
        '<td class="num">' + (pj ? Math.round(pj).toLocaleString('en-US') : '—') + '</td>' +
        '<td>' + pill(d.dayPct) + '</td>' +
        '<td>' + pill(d.nightPct) + '</td>' +
        '<td>' + pill(d.totalPct) + '</td>' +
      '</tr>';
    }).join('');

    mount.innerHTML =
      '<div class="pt-stats">' +
        stat(t('zn.days'), list.length) +
        stat(t('zn.totalTon'), fmtT(totTon), t('mgr.ton')) +
        stat(t('zn.totalCM'), totCM.toFixed(2)) +
        stat(t('zn.avgPct'), mean.toFixed(2), '%', tier(mean) !== 'ok') +
        stat(t('zn.outside'), outside, '', outside > 0) +
        stat(t('zn.shiftOutside'), shiftBad, '', shiftBad > 0) +
        stat(t('zn.perJig'), perJig ? Math.round(perJig).toLocaleString('en-US') : '—') +
        stat(t('zn.release'), Math.round(totRelease).toLocaleString('en-US')) +
        stat(t('zn.dross'), totDross ? Math.round(totDross).toLocaleString('en-US') : '0') +
      '</div>' +
      (hiddenDays ? '<div class="zn-note">' + esc(t('zn.maskedNote', { n: hiddenDays })) + '</div>' : '') +
      ((dayJigTon && nightJigTon) ? '<div class="zn-shifts">' +
        '<span class="zn-shift"><b>' + esc(t('zn.shift.day')) + '</b> ' +
          Math.round(dayJigTon).toLocaleString('en-US') + ' <small>' + esc(t('zn.perJigUnit')) + '</small></span>' +
        '<span class="zn-shift"><b>' + esc(t('zn.shift.night')) + '</b> ' +
          Math.round(nightJigTon).toLocaleString('en-US') + ' <small>' + esc(t('zn.perJigUnit')) + '</small></span>' +
        '<span class="zn-gap">' + esc(t('zn.shiftGap', {
          p: (Math.abs(dayJigTon - nightJigTon) / Math.max(dayJigTon, nightJigTon) * 100).toFixed(1),
          s: dayJigTon >= nightJigTon ? t('zn.shift.day') : t('zn.shift.night')
        })) + '</span>' +
      '</div>' : '') +
      chartsHTML(chartDays, 'editor') +
      '<div class="tablewrap"><table><thead><tr>' +
        '<th>' + esc(t('zn.col.date')) + '</th>' +
        '<th>' + esc(t('zn.col.dayTon')) + '</th>' +
        '<th>' + esc(t('zn.col.nightTon')) + '</th>' +
        '<th>' + esc(t('zn.col.totalTon')) + '</th>' +
        '<th>' + esc(t('zn.col.jigs')) + '</th>' +
        '<th>' + esc(t('zn.col.perJig')) + '</th>' +
        '<th>' + esc(t('zn.col.dayPct')) + '</th>' +
        '<th>' + esc(t('zn.col.nightPct')) + '</th>' +
        '<th>' + esc(t('zn.col.totalPct')) + '</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      reconcileHTML(list);

    attachChartTips(mount);
  }

  /* ---------------- manager overview (on the tanks page) ----------------
     Managers only ever see the tanks page, so the production figures have to
     come to them there rather than living on a page they can't open. */

  // bars are drawn from the raw kg but always labelled in tonnes
  const shortTon = kg => { const t = toT(kg); return t >= 1000 ? (t / 1000).toFixed(1) + 'k' : t.toFixed(t < 10 ? 1 : 0); };

  function tonnageChart(list) {
    if (!list.length) return '';
    const W = 680, H = 286, PL = 52, PR = 28, PT = 20, PB = 46;
    const iw = W - PL - PR, ih = H - PT - PB;
    const scale = chartScale(Math.max(0, ...list.map(d => reading(d.totalTon) || 0)), 1000);
    const slot = iw / list.length, bw = Math.max(1, Math.min(32, slot * .62));
    const X = i => PL + slot * (i + .5);
    const Y = v => PT + ih - v / scale.top * ih;
    let grid = '';
    for (let v = 0; v <= scale.top; v += scale.step) {
      grid += '<line class="grid" x1="' + PL + '" y1="' + Y(v).toFixed(1) + '" x2="' + (W - PR) + '" y2="' + Y(v).toFixed(1) + '"/>' +
        '<text class="axis-label" x="' + (PL - 12) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end">' + shortTon(v) + '</text>';
    }
    const bars = list.map((d, i) => {
      const val = reading(d.totalTon) || 0, y = Y(val), height = PT + ih - y;
      return '<g class="bar-g chart-point' + (i === list.length - 1 ? ' is-latest' : '') + '"' + pointAttributes(d, true) + '>' +
        '<rect class="bar-track" x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + PT + '" width="' + bw.toFixed(1) + '" height="' + ih + '" rx="5"/>' +
        '<rect class="bar" x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + height.toFixed(1) + '" rx="5"/>' +
        (list.length <= 16 ? '<text class="bar-val" x="' + X(i).toFixed(1) + '" y="' + (y - 9).toFixed(1) + '" text-anchor="middle">' + shortTon(val) + '</text>' : '') +
        '<rect class="hit" x="' + (X(i) - slot / 2).toFixed(1) + '" y="' + PT + '" width="' + slot.toFixed(1) + '" height="' + ih + '" fill="transparent"/></g>';
    }).join('');
    const legend = '<div class="chart-legend"><span class="lg"><i class="sw sw-ton"></i>' + esc(t('zn.legend.ton')) +
      '</span><span class="lg chart-unit">' + esc(t('mgr.ton')) + '</span></div>';
    return '<div class="chart-wrap production-chart">' + legend + '<div class="chart-tip" aria-hidden="true"></div>' +
      '<svg class="lab-svg" viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="' + esc(t('mgr.tonChart')) + '" preserveAspectRatio="xMidYMid meet">' +
      '<title>' + esc(t('mgr.tonChart')) + '</title>' + grid + bars + dateTicks(list, X, H - 13) + '</svg></div>';
  }

  function chartsHTML(allDays, context) {
    if (!allDays.length) return '';
    const range = chartRanges[context], list = range ? allDays.slice(-range) : allDays;
    const last = list[list.length - 1];
    const rangeText = list[0].date + ' — ' + last.date;
    const options = [14, 30, 0].map(n => '<option value="' + n + '"' + (range === n ? ' selected' : '') + '>' +
      esc(t('design.chart.' + (n ? 'last' + n : 'all'))) + '</option>').join('');
    const card = (production) => '<article class="lab-chart-card zn-chart-card' + (production ? ' chart-production-card' : ' chart-zinc-card') + '">' +
      '<div class="lab-chart-head"><span class="lab-chart-title">' + esc(t(production ? 'mgr.tonChart' : 'zn.legend.pct')) + '</span>' +
      '<span class="lab-chart-meta">' + esc(t('design.chart.productionDays')) + '</span></div>' +
      '<div class="chart-summary"><div><div class="chart-headline" dir="ltr">' +
      (production ? fmtT(last.totalTon) + '<small>' + esc(t('mgr.ton')) + '</small>' : pctText(last.totalPct)) +
      '</div><div class="chart-kicker">' + esc(t(production ? 'mgr.lastDay' : 'mgr.lastPct')) + '</div></div>' +
      '<time class="chart-context" datetime="' + esc(last.date) + '" dir="ltr">' + esc(last.date) + '</time></div>' +
      (production ? tonnageChart(list) : chart(list)) + '</article>';
    const dataRows = list.slice().reverse().map(d => '<tr><td><bdi>' + esc(d.date) + '</bdi></td><td>' + fmtT(d.totalTon) + '</td><td>' +
      (reading(d.totalPct) === null ? esc(t('design.chart.missing')) : pctText(d.totalPct)) + '</td></tr>').join('');
    return '<div class="chart-toolbar"><label class="chart-period">' + esc(t('design.chart.period')) +
      '<select data-chart-range="' + context + '">' + options + '</select></label><span class="chart-context" dir="ltr">' + esc(rangeText) + '</span></div>' +
      '<div class="zn-chart-grid">' + card(true) + card(false) + '</div>' +
      '<details class="chart-data"><summary>' + esc(t('design.chart.details')) + '</summary><div class="tablewrap"><table class="chart-data-table"><thead><tr>' +
      '<th scope="col">' + esc(t('zn.col.date')) + '</th><th scope="col">' + esc(t('zn.col.totalTon')) + '</th>' +
      '<th scope="col">' + esc(t('zn.col.totalPct')) + '</th></tr></thead><tbody>' + dataRows + '</tbody></table></div></details>';
  }

  /** Pointer, touch and keyboard access share the same visible detail. */
  function attachChartTips(root) {
    if (!root) return;
    root.querySelectorAll('[data-chart-range]').forEach(select => {
      select.addEventListener('change', () => {
        const context = select.getAttribute('data-chart-range'), value = Number(select.value);
        if (![0, 14, 30].includes(value) || !(context in chartRanges)) return;
        chartRanges[context] = value;
        context === 'editor' ? render() : renderOverview();
        const replacement = root.querySelector('[data-chart-range="' + context + '"]');
        if (replacement) replacement.focus();
      });
    });
    root.querySelectorAll('.chart-wrap').forEach(wrap => {
      const tip = wrap.querySelector('.chart-tip');
      if (!tip) return;
      const hide = () => tip.classList.remove('on');
      const show = el => {
        tip.innerHTML = el.getAttribute('data-tip');
        const anchor = el.querySelector('.pt-dot, .missing-mark, .bar') || el;
        const wr = wrap.getBoundingClientRect(), er = anchor.getBoundingClientRect();
        tip.style.maxWidth = Math.max(120, wr.width - 20) + 'px';
        const half = tip.offsetWidth / 2;
        const cx = Math.max(half + 8, Math.min(wr.width - half - 8, er.left + er.width / 2 - wr.left));
        tip.style.left = cx + 'px';
        tip.style.top = Math.max(tip.offsetHeight + 12, er.top - wr.top) + 'px';
        tip.classList.add('on');
      };
      wrap.querySelectorAll('[data-tip]').forEach(el => {
        el.addEventListener('mouseenter', () => show(el));
        el.addEventListener('mouseleave', hide);
        el.addEventListener('focus', () => show(el));
        el.addEventListener('blur', hide);
        el.addEventListener('click', () => show(el));
        el.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
      });
      wrap.addEventListener('mouseleave', hide);
    });
  }

  /** Where each running batch currently sits on the line. */
  function lineStatusHTML() {
    const P = window.KGCProduction;
    if (!P) return '';
    let batches = [];
    try { batches = Object.values(P._batches() || {}).filter(b => b && b.status === 'active'); } catch (e) { return ''; }
    if (!batches.length) {
      return '<p class="panel-label" style="margin:22px 0 10px">' + esc(t('mgr.line')) + '</p>' +
             '<div class="lab-empty">' + esc(t('mgr.noActive')) + '</div>';
    }
    const rows = batches.sort((a, b) => (a.startTs || 0) - (b.startTs || 0)).map(function (b) {
      const segs = Array.isArray(b.segments) ? b.segments : [];
      const open = segs.find(s => s && !s.endTs);
      const stageKey = open ? open.stageKey : '';
      const stage = stageKey ? (t('pt.stage.' + stageKey) === 'pt.stage.' + stageKey ? (open.stageName || stageKey) : t('pt.stage.' + stageKey)) : '—';
      const since = open ? open.startTs : b.startTs;
      const mins = since ? Math.round((Date.now() - since) / 60000) : 0;
      return '<tr>' +
        '<td class="name">' + esc(b.batchNumber || '—') + '</td>' +
        '<td>' + esc(b.product || t('pt.noProduct')) + '</td>' +
        '<td class="num">' + (Number(b.weight) || 0).toLocaleString('en-US') + '</td>' +
        '<td>' + esc(stage) + '</td>' +
        '<td class="num">' + mins + ' ' + esc(t('mgr.min')) + '</td>' +
      '</tr>';
    }).join('');

    return '<p class="panel-label" style="margin:22px 0 10px">' + esc(t('mgr.line')) + '</p>' +
      '<div class="tablewrap"><table><thead><tr>' +
      '<th>' + esc(t('pt.h.batch')) + '</th><th>' + esc(t('pt.h.product')) + '</th>' +
      '<th>' + esc(t('pt.h.weight')) + '</th><th>' + esc(t('pt.currentStage')) + '</th>' +
      '<th>' + esc(t('mgr.elapsed')) + '</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderOverview() {
    const mount = document.getElementById('mgr-production');
    if (!mount) return;
    const list = sorted();
    const line = lineStatusHTML();

    if (!list.length) {
      mount.innerHTML = line
        ? '<div class="sechead"><span class="secnum">٢</span><h2 class="sectitle">' + esc(t('mgr.title')) + '</h2></div>' + line
        : '';
      return;
    }

    const chartDays = productionDays(list);
    const totTon = list.reduce((s, d) => s + (d.totalTon || 0), 0);
    const withPct = list.filter(d => d.totalPct > 0);
    const mean = withPct.length ? withPct.reduce((s, d) => s + d.totalPct, 0) / withPct.length : 0;
    const last = list[list.length - 1];

    const stat = (k, v, unit, hot) =>
      '<div class="pt-stat' + (hot ? ' hot' : '') + '"><span class="k">' + esc(k) + '</span>' +
      '<span class="v">' + v + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</span></div>';

    mount.innerHTML =
      '<div class="sechead"><span class="secnum">٢</span><h2 class="sectitle">' + esc(t('mgr.title')) + '</h2></div>' +
      '<p class="secsub">' + esc(t('mgr.sub')) + '</p>' +
      '<div class="pt-stats">' +
        stat(t('mgr.lastDay'), fmtT(last.totalTon), t('mgr.ton')) +
        stat(t('mgr.lastPct'), (last.totalPct || 0).toFixed(2), '%', tier(last.totalPct) !== 'ok') +
        stat(t('zn.avgPct'), mean.toFixed(2), '%', tier(mean) !== 'ok') +
        stat(t('zn.totalTon'), fmtT(totTon), t('mgr.ton')) +
      '</div>' +
      chartsHTML(chartDays, 'manager') +
      line;

    attachChartTips(mount);
  }

  /* ---------------- wiring ---------------- */

  function wire() {
    const inp = document.getElementById('zn-file');
    if (!inp || inp.dataset.wired) return;
    inp.dataset.wired = '1';
    inp.addEventListener('change', function () {
      if (inp.files && inp.files[0]) handleFile(inp.files[0]);
      inp.value = '';
    });
  }

  function renderAll() { render(); renderOverview(); }

  database.ref('zinc_daily').on('value', s => { days = s.val() || {}; renderAll(); });
  // the line status reflects live batches, so follow those too
  database.ref('production/batches').on('value', renderOverview);
  if (window.I18N) I18N.onChange(renderAll);
  document.addEventListener('DOMContentLoaded', function () { wire(); renderAll(); });
  // keep the "elapsed" column honest without redrawing the charts
  setInterval(renderOverview, 60000);

  window.KGCZinc = { _days: () => days, reconcile: reconcile, render: renderAll, _buildDays: buildDays, _readWorkbook: readWorkbook };
})();
