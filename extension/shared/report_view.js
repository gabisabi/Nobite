/**
 * shared/report_view.js — draws a scoring result.
 *
 * The in-page overlay, the full-page warning and the popup all use this, so a
 * link always gets the same verdict and wording. Text comes from untrusted pages
 * and is only ever inserted with textContent, never as HTML.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  if (root.report) return;
  const H = root.heuristics;

  /** h('p.note', { title: 'x' }, 'text', childNode) */
  function h(spec, props = {}, ...children) {
    const [tag, ...classes] = spec.split('.');
    const node = document.createElement(tag);
    if (classes.length) node.className = classes.join(' ');
    for (const [name, value] of Object.entries(props)) {
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else if (value === true) node.setAttribute(name, '');
      else if (value !== false && value != null) node.setAttribute(name, value);
    }
    node.append(...children.filter((c) => c != null && c !== false));
    return node;
  }

  // Bidi controls and zero-width characters can reorder or hide what is shown.
  const visible = (text) => String(text).replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '\ufffd');

  /** Address with the owner domain emphasised and everything else quieter. */
  function address(href, limit = 160) {
    let url;
    try { url = new URL(href); } catch { return h('span.pl-address', {}, visible(href).slice(0, limit)); }
    if (!url.hostname) return h('span.pl-address', {}, visible(href).slice(0, limit));
    const { registrable, subdomain } = H.splitHost(url.hostname);
    const rest = (url.pathname === '/' ? '' : url.pathname) + url.search + url.hash;
    return h('span.pl-address', { title: visible(href).slice(0, 1000) },
      h('span.pl-quiet', {}, `${url.protocol}//${subdomain ? H.toUnicodeHost(subdomain) + '.' : ''}`),
      h('strong', {}, H.toUnicodeHost(registrable)),
      h('span.pl-quiet', {}, visible((url.port ? ':' + url.port : '') + rest).slice(0, limit) + (rest.length > limit ? '…' : '')));
  }

  /** Verdict word, score and a scale marked with the two thresholds. */
  function verdict(result) {
    const bar = h('span.pl-scale-fill');
    bar.style.width = `${Math.max(result.score, 2)}%`;
    return h(`div.pl-verdict.pl-${result.level}`, {},
      h('div.pl-verdict-row', {},
        h('span.pl-level', {}, result.label),
        h('span.pl-score', {}, h('b', {}, String(result.score)), ' / 100 risk')),
      h('div.pl-scale', { role: 'img', 'aria-label': `Risk score ${result.score} of 100. Caution starts at ${H.THRESHOLDS.caution}, danger at ${H.THRESHOLDS.danger}.` }, bar));
  }

  function destination(result) {
    const rows = h('dl.pl-dest');
    const row = (name, ...value) => rows.append(h('dt', {}, name), h('dd', {}, ...value));
    if (result.text && result.textHost) row('Link text', h('span.pl-address', {}, visible(result.text)));
    row(result.textHost || result.via.length ? 'Really opens' : 'Opens', address(result.target));
    if (result.host !== result.displayHost) row('ASCII name', h('span.pl-address', {}, result.host));
    if (result.via.length) row('Passes through', h('span.pl-address', {}, result.via.join(' → ')));
    return rows;
  }

  function reasons(result) {
    if (!result.reasons.length) {
      return h('p.pl-none', {}, result.tag === 'allowed'
        ? 'You added this domain to your allowlist, so the checks were skipped.'
        : 'No local warning signs. This is not proof that the site is safe: a new or hacked site can look clean.');
    }
    return h('ul.pl-reasons', {}, ...result.reasons.map((reason) =>
      h('li', {},
        h('span.pl-points', { title: 'Points added to the score' }, `+${reason.points}`),
        h('div', {}, h('b', {}, visible(reason.title)), h('p', {}, visible(reason.detail))))));
  }

  /** What could go wrong, in plain words. Nothing to show for a clean result. */
  function dangers(result) {
    const found = root.dangersIn(result);
    if (!found.length) return null;
    return h(`section.pl-dangers.pl-${result.level}`, {},
      h('h2.pl-head', {}, 'If it is harmful, it could'),
      h('ul', {}, ...found.map(({ title, detail }) => h('li', {}, h('b', {}, title), h('p', {}, detail)))),
      h('p.pl-none', {}, 'Nobite has not seen it do any of this. It found the signs below.'));
  }
  const why = (result) => (result.reasons.length && result.level !== 'safe' ? h('h2.pl-head', {}, 'Why Nobite warns you') : null);

  const block = (...parts) => h('div.pl-report', {}, ...parts);

  /** Verdict, destination, dangers and reasons as one block. */
  const render = (result) => block(verdict(result), destination(result), dangers(result), why(result), reasons(result));

  /** The same block for a file from shared/files.js. */
  function renderFile(result, sizeText) {
    const facts = h('dl.pl-dest');
    const row = (name, ...value) => facts.append(h('dt', {}, name), h('dd', {}, ...value));
    row('File', h('span.pl-address', {}, visible(result.name).slice(0, 200)));
    if (result.type) row('Really is', result.type);
    if (Number.isFinite(result.size) && result.size >= 0) row('Size', sizeText(result.size));
    if (result.source) row('Came from', h('span.pl-address', {}, visible(result.source)));
    return block(verdict(result), facts, dangers(result), why(result),
      result.reasons.length ? reasons(result) : h('p.pl-none', {}, result.contents
        ? 'Nothing suspicious in the name, type or contents. This is not proof that the file is safe: new malware can look clean.'
        : 'Nothing suspicious in the name or source. The contents were not checked.'),
      ...result.notes.map((note) => h('p.pl-none.pl-note', {}, note)));
  }

  /** "Inspect Only": the address taken apart. Nothing is requested. */
  function inspect(href) {
    const table = h('dl.pl-inspect');
    for (const row of H.inspectUrl(href)) {
      table.append(h('dt', {}, visible(row.name)),
        h('dd', {}, h('span.pl-address', {}, visible(row.value)), row.note && h(`span.pl-tag${row.note === 'tracking' ? '.pl-tag-warn' : ''}`, {}, row.note)));
    }
    const copy = h('button.pl-button.pl-small', { type: 'button' }, 'Copy as harmless text');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(H.defang(href));
        copy.textContent = 'Copied (hxxp form)';
      } catch {
        copy.textContent = 'The browser blocked copying here';
      }
    });
    return h('section.pl-inspector', { 'aria-label': 'Address details' },
      h('p.pl-none', {}, 'Nothing was opened or requested. This is the address, taken apart.'), table, copy);
  }

  // One palette for every surface. Green, amber and red are reserved for
  // verdicts; controls use the blue so they are never mistaken for one.
  const CSS = `
    :host, :root {
      --pl-bg: #14171c; --pl-surface: #1c2027; --pl-raised: #262b34; --pl-line: #333a45;
      --pl-text: #eceae5; --pl-dim: #a7adb7; --pl-accent: #8fbcf0; --pl-on-accent: #0e1a28;
      --pl-safe: #74c99a; --pl-caution: #ecb950; --pl-danger: #f57f6e;
      --pl-font: "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", sans-serif;
      --pl-mono: "Cascadia Mono", Consolas, ui-monospace, Menlo, monospace;
    }
    .pl-report, .pl-inspector { font: 14px/1.45 var(--pl-font); color: var(--pl-text); text-align: left; }
    .pl-safe { --pl-tone: var(--pl-safe); } .pl-caution { --pl-tone: var(--pl-caution); } .pl-danger { --pl-tone: var(--pl-danger); }
    .pl-verdict-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .pl-level { font-size: 22px; font-weight: 650; letter-spacing: -.01em; color: var(--pl-tone); }
    .pl-score { color: var(--pl-dim); font-variant-numeric: tabular-nums; }
    .pl-score b { color: var(--pl-text); font-size: 18px; font-weight: 650; }
    .pl-scale { position: relative; height: 6px; margin: 8px 0 14px; border-radius: 3px; background: var(--pl-raised); overflow: hidden; }
    .pl-scale-fill { display: block; height: 100%; background: var(--pl-tone); }
    .pl-scale::before, .pl-scale::after { content: ""; position: absolute; top: 0; bottom: 0; width: 2px; background: var(--pl-bg); }
    .pl-scale::before { left: 30%; } .pl-scale::after { left: 60%; }
    .pl-dest, .pl-inspect { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; margin: 0 0 14px; }
    .pl-dest dt, .pl-inspect dt { color: var(--pl-dim); overflow-wrap: anywhere; }
    .pl-inspect { grid-template-columns: minmax(0, 9.5em) minmax(0, 1fr); }
    .pl-dest dd, .pl-inspect dd { margin: 0; min-width: 0; }
    .pl-address { font: 13px/1.5 var(--pl-mono); overflow-wrap: anywhere; direction: ltr; unicode-bidi: isolate; }
    .pl-address strong { font-weight: 700; color: var(--pl-text); }
    .pl-quiet { color: var(--pl-dim); }
    .pl-head { margin: 0 0 8px; font: 650 14px/1.3 var(--pl-font); color: var(--pl-text); }
    .pl-dangers { margin: 0 0 16px; padding: 12px 14px 4px; background: var(--pl-surface); border-radius: 8px; }
    .pl-dangers ul { list-style: none; margin: 0 0 10px; padding: 0; }
    .pl-dangers li { position: relative; margin: 0 0 8px; padding-left: 18px; }
    .pl-dangers li::before { content: "!"; position: absolute; left: 3px; font-weight: 700; color: var(--pl-tone, var(--pl-caution)); }
    .pl-dangers b { font-weight: 600; } .pl-dangers p { margin: 1px 0 0; color: var(--pl-dim); }
    .pl-reasons { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--pl-line); }
    .pl-reasons li { display: grid; grid-template-columns: 2.6em minmax(0, 1fr); gap: 8px; padding: 9px 0; border-bottom: 1px solid var(--pl-line); }
    .pl-reasons b { font-weight: 600; } .pl-reasons p { margin: 1px 0 0; color: var(--pl-dim); overflow-wrap: anywhere; }
    .pl-points { color: var(--pl-dim); font-variant-numeric: tabular-nums; }
    .pl-none { margin: 0 0 10px; color: var(--pl-dim); } .pl-reasons + .pl-note { margin-top: 12px; }
    .pl-tag { margin-left: 8px; color: var(--pl-dim); font-size: 12px; } .pl-tag-warn { color: var(--pl-caution); }
    .pl-button {
      font: 600 14px/1.2 var(--pl-font); color: var(--pl-text); background: var(--pl-raised); border: 1px solid var(--pl-line);
      border-radius: 7px; padding: 9px 14px; cursor: pointer; }
    .pl-button:hover { border-color: var(--pl-dim); }
    .pl-button:focus-visible { outline: 2px solid var(--pl-accent); outline-offset: 2px; }
    .pl-button:disabled { opacity: .55; cursor: default; }
    .pl-primary { background: var(--pl-accent); border-color: var(--pl-accent); color: var(--pl-on-accent); }
    .pl-primary:hover { background: #a9ccf5; border-color: #a9ccf5; }
    .pl-plain { background: none; border-color: transparent; color: var(--pl-dim); }
    .pl-plain:hover { color: var(--pl-text); border-color: var(--pl-line); }
    .pl-small { font-size: 13px; padding: 6px 10px; }`;

  const sheets = new Map();
  function sheetFor(css) {
    if (!sheets.has(css)) { const sheet = new CSSStyleSheet(); sheet.replaceSync(css); sheets.set(css, sheet); }
    return sheets.get(css);
  }
  /** Applies the shared styles to a document or shadow root (works under any page CSP). */
  function applyStyles(target, extra = '') {
    target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheetFor(CSS), ...(extra ? [sheetFor(extra)] : [])];
  }

  /**
   * Keeps "open" buttons inert for a moment after a warning appears, so the
   * second half of a double-click cannot confirm it by accident.
   */
  function holdBriefly(...buttons) {
    for (const button of buttons) button.disabled = true;
    setTimeout(() => { for (const button of buttons) button.disabled = false; }, 500);
  }

  root.report = Object.freeze({ h, holdBriefly, visible, address, render, renderFile, verdict, dangers, why, reasons, block, inspect, applyStyles });
})();
