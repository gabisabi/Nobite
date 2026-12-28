/**
 * content/search_cleaner.js — Module 3, plus the trust tags of Module 4.
 *
 * On Google, Bing and DuckDuckGo result pages: tones down ads, dims or hides
 * listed domains, tags each result, and adds filter buttons. Works only on
 * what is already in the page; the query is never read except to edit it when
 * a filter button is pressed.
 */
(() => {
  'use strict';
  const { heuristics: H, report: R, common: C, searchLists } = globalThis.Porchlight;
  const { h } = R;
  if (!C.isTop) return;
  const engine = searchLists.ENGINES.find((candidate) => candidate.host(location.hostname, H));
  if (!engine) return; // e.g. www.google.evil.example matched the manifest glob

  const page = document.documentElement;
  const cards = new Map();    // result element -> { href, domain, row, state }
  const counted = new Set();  // results already added to the counter
  let bar = null;
  let lastBlocked = '';

  C.onConfig(() => { page.dataset.porchlightAds = C.active('search') ? C.config.settings.ads : 'off'; schedule(); });

  // ───────────────────────── Scheduling ─────────────────────────

  let timer = 0;
  function schedule() { timer ||= setTimeout(() => { timer = 0; update(); }, 80); }
  document.addEventListener('DOMContentLoaded', () => {
    // Results arrive late and in batches on all three engines.
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    schedule();
  });

  function update() {
    if (!C.config || !document.body) return;
    const on = C.active('search');
    if (on) { findCards(); findAds(); }
    for (const [card, info] of cards) {
      if (!card.isConnected) { cards.delete(card); continue; }
      decorate(card, info, on);
    }
    renderBar(on);
  }

  // ───────────────────────── Results ─────────────────────────

  function findCards() {
    for (const card of document.querySelectorAll(engine.results)) {
      if (card.parentElement.closest(engine.results)) continue; // nested match
      const link = card.querySelector(engine.link);
      if (!link || !/^https?:/.test(link.href)) continue;
      const known = cards.get(card);
      if (known?.href === link.href) continue;
      known?.row?.host.remove();
      const target = H.unwrap(new URL(link.href)).url;
      cards.set(card, { href: link.href, host: target.hostname, domain: H.registrableDomain(target.hostname), row: null });
    }
  }

  function findAds() {
    for (const link of document.querySelectorAll(engine.adLinks)) {
      if (link.closest(engine.adBlocks)) continue;
      link.closest(`${engine.results}, li, article`)?.setAttribute('data-porchlight-ad', '');
    }
  }

  /** What should happen to one result under the current settings. */
  function treatment(info) {
    const { settings, allow, block } = C.config;
    const blocked = H.findDomain(info.host, block);
    const allowed = H.findDomain(info.host, allow);
    if (blocked && !(allowed && allowed.length > blocked.length)) return { action: settings.blockedResults, blocked };
    if (!allowed && settings.contentFarms !== 'off' && H.findDomain(info.host, searchLists.CONTENT_FARMS)) return { action: settings.contentFarms, farm: true };
    return { action: '' };
  }

  function decorate(card, info, on) {
    const plan = on ? treatment(info) : { action: '' };
    if (plan.action) card.dataset.porchlightResult = plan.action; else delete card.dataset.porchlightResult;
    if (plan.action && !counted.has(info.href)) { counted.add(info.href); C.count('spamHidden'); }
    info.action = plan.action;

    if (!on) { info.row?.host.remove(); info.row = null; return; }
    info.row ??= createRow();
    if (!info.row.host.isConnected) card.append(info.row.host);
    renderRow(info, plan);
  }

  // Colours are inherited, so rows fit the light and dark themes of each engine.
  const ROW_CSS = `
    :host { display: block !important; margin: 4px 0 2px !important; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font: 12px/1.5 var(--pl-font); color: inherit; }
    .tag { opacity: .75; } .tag::before { content: ""; display: inline-block; width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; background: currentColor; opacity: .5; }
    .tag.trusted::before, .tag.allowed::before { background: #2f9e67; opacity: 1; }
    .tag.caution::before { background: #d18a00; opacity: 1; } .tag.blocked::before { background: #d64533; opacity: 1; }
    button { font: inherit; color: inherit; opacity: .75; padding: 1px 6px; background: none; border: 1px solid transparent; border-radius: 5px; cursor: pointer; }
    button:hover, button:focus-visible { opacity: 1; border-color: currentColor; }`;

  function createRow() {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'closed' });
    R.applyStyles(shadow, ROW_CSS);
    const row = h('div.row');
    shadow.append(row);
    return { host, row, shown: '' };
  }

  function renderRow(info, plan) {
    const { settings, ratings, noted } = C.config;
    const result = H.analyzeLink({ href: info.href, allow: C.config.allow, block: C.config.block, ratings });
    if (!info.checked) { info.checked = true; C.count('linksChecked'); }
    const rated = H.findDomain(info.host, Object.keys(ratings));
    const extras = [plan.farm && 'on the copycat list', rated && `you: ${ratings[rated]}/5`, H.findDomain(info.host, noted) && 'has your note'].filter(Boolean);
    const label = [result.tagLabel, ...extras].join(' · ');
    const key = `${settings.trustTags}|${label}|${plan.blocked ?? ''}`;
    if (info.row.shown === key) return; // avoid feeding our own MutationObserver
    info.row.shown = key;

    const why = `${result.displayHost}: score ${result.score} of 100. ${result.summary}. Heuristic signal, not a guarantee.`;
    info.row.row.replaceChildren(
      ...(settings.trustTags || plan.action ? [h(`span.tag.${result.tag}`, { title: why }, label)] : []),
      plan.blocked
        ? h('button', { type: 'button', onclick: (event) => event.isTrusted && unblock(plan.blocked) }, `Unblock ${H.toUnicodeHost(plan.blocked)}`)
        : h('button', { type: 'button', title: `Block ${info.domain} from my results`, 'aria-label': `Block ${info.domain} from my results`,
            onclick: (event) => event.isTrusted && block(info.domain) }, 'Block this domain'));
  }

  async function block(domain) {
    if (await C.send({ type: 'list:add', list: 'block', domain })) { lastBlocked = domain; schedule(); }
  }
  async function unblock(domain) {
    await C.send({ type: 'list:remove', list: 'block', domain });
    if (lastBlocked === domain) lastBlocked = '';
    schedule();
  }

  // ───────────────────────── Filter bar ─────────────────────────

  const BAR_CSS = `
    :host { display: block !important; margin: 6px 0 14px !important; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; font: 13px/1.5 var(--pl-font); color: inherit; }
    button { font: inherit; color: inherit; padding: 3px 11px; background: none; border: 1px solid color-mix(in srgb, currentColor 30%, transparent); border-radius: 14px; cursor: pointer; }
    button:hover, button:focus-visible { border-color: currentColor; }
    button[aria-pressed="true"] { background: color-mix(in srgb, currentColor 14%, transparent); border-color: currentColor; font-weight: 600; }
    .status { opacity: .75; } .status button { padding: 0 4px; border: 0; text-decoration: underline; }`;

  const query = () => new URLSearchParams(location.search).get('q') ?? '';
  const withoutFilters = (text) => Object.values(engine.chips).reduce((q, filter) => q.replaceAll(filter, ' '), text).replace(/\s+/g, ' ').trim();

  function search(text) {
    const url = new URL(location.href);
    url.searchParams.set('q', text);
    for (const name of engine.paging) url.searchParams.delete(name);
    location.assign(url);
  }

  function renderBar(on) {
    if (!on) { bar?.host.remove(); bar = null; return; }
    const before = document.querySelector(engine.barBefore);
    if (!before) return;
    if (!bar) {
      const host = document.createElement('div');
      const shadow = host.attachShadow({ mode: 'closed' });
      R.applyStyles(shadow, BAR_CSS);
      const row = h('div.bar', { role: 'group', 'aria-label': 'Porchlight search filters' });
      shadow.append(row);
      bar = { host, row, shown: '' };
    }
    if (bar.host.nextElementSibling !== before) before.before(bar.host);

    const { settings } = C.config;
    const actions = [...cards.values()].map((info) => info.action);
    const hidden = actions.filter((action) => action === 'hide').length;
    const dimmed = actions.filter((action) => action === 'dim').length;
    const ads = settings.ads === 'off' ? 0 : new Set([...document.querySelectorAll(`${engine.adBlocks}, [data-porchlight-ad]`)]
      .filter((ad) => !ad.parentElement.closest(engine.adBlocks))).size;
    const revealed = 'porchlightReveal' in page.dataset;
    const q = query();
    const active = Object.keys(engine.chips).find((name) => q.includes(engine.chips[name]));
    const key = JSON.stringify([hidden, dimmed, ads, revealed, q, settings.searchChips, settings.ads, lastBlocked]);
    if (bar.shown === key) return;
    bar.shown = key;

    const chip = (name, label) => h('button', {
      type: 'button', 'aria-pressed': String(active === name),
      onclick: () => search(active === name ? withoutFilters(q) : `${withoutFilters(q)} ${engine.chips[name]}`),
    }, label);
    const parts = [];
    if (hidden) parts.push(`${hidden} ${hidden === 1 ? 'result' : 'results'} hidden`);
    if (dimmed) parts.push(`${dimmed} ${dimmed === 1 ? 'result' : 'results'} dimmed`);
    if (ads) parts.push(`${ads} ad ${ads === 1 ? 'block' : 'blocks'} ${settings.ads === 'hide' ? 'hidden' : 'dimmed'}`);
    const canReveal = hidden > 0 || (ads > 0 && settings.ads === 'hide');

    bar.row.replaceChildren(
      ...(settings.searchChips && q ? [chip('forums', 'Forums & Reddit'), chip('docs', 'Official Docs')] : []),
      ...(active ? [h('button', { type: 'button', onclick: () => search(withoutFilters(q)) }, 'Clear Custom Filters')] : []),
      ...(lastBlocked ? [h('span.status', { role: 'status' }, `Blocked ${H.toUnicodeHost(lastBlocked)}.`, h('button', { type: 'button', onclick: () => unblock(lastBlocked) }, 'Undo'))] : []),
      ...(parts.length ? [h('span.status', {}, `${parts.join(', ')}.`, canReveal && h('button', {
        type: 'button',
        onclick: () => { if (revealed) delete page.dataset.porchlightReveal; else page.dataset.porchlightReveal = ''; schedule(); },
      }, revealed ? 'Hide again' : 'Show'))] : []));
  }
})();
