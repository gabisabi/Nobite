/**
 * content/link_shield.js — Module 1.
 *
 *  1. Hover or keyboard focus: a small badge with verdict and real domain.
 *  2. Click: risky links are stopped before navigation. Caution opens an in-page
 *     dialog. Danger opens the full-page warning, which belongs to the extension
 *     and so cannot be altered by the page.
 *
 *  3. By itself: goes through the links on the page and marks the dangerous ones.
 *     page_hygiene.js shows them in its note.
 *
 * Step 3 works in small slices while the page is idle, at a few moments after loading
 * and after scrolling, instead of watching every change.
 */
(() => {
  'use strict';
  if (!(document instanceof HTMLDocument)) return; // XML, SVG, plain feeds
  const { heuristics: H, report: R, common: C } = globalThis.Nobite;
  const { h } = R;

  const HOVER_DELAY = 120;
  const cache = new Map();   // "href\ntext" -> result
  const counted = new Set();

  // ───────────────────────── Finding and scoring links ─────────────────────────

  /** The link under an event, including links inside open shadow roots and SVG. */
  function linkFrom(event) {
    for (const node of event.composedPath()) {
      if (node === document) break;
      if (node.localName === 'a' || node.localName === 'area') return describe(node);
    }
    return null;
  }

  function describe(node) {
    let href = node.href;
    if (typeof href === 'object' && href) { // SVG <a>
      try { href = new URL(href.baseVal, document.baseURI).href; } catch { return null; }
    }
    if (!href || !/^https?:/i.test(href)) return null;
    return {
      node, href,
      rawHref: node.getAttribute('href') ?? href,
      text: (node.textContent ?? '').slice(0, 400),
      downloadName: node.getAttribute('download') || '',
      target: (node.getAttribute('target') ?? '').toLowerCase(),
    };
  }

  function check(link) {
    const key = `${link.href}\n${link.text}\n${link.downloadName}`;
    let result = cache.get(key);
    if (!result) {
      result = H.analyzeLink({
        href: link.href, rawHref: link.rawHref, text: link.text, downloadName: link.downloadName,
        pageHost: C.pageHost(), allow: C.config?.allow, block: C.config?.block, ratings: C.config?.ratings,
      });
      if (cache.size > 500) cache.delete(cache.keys().next().value);
      cache.set(key, result);
    }
    if (C.config && !counted.has(key)) {
      if (counted.size > 5000) counted.clear();
      counted.add(key);
      C.count('linksChecked');
    }
    return result;
  }

  C.onConfig(() => { cache.clear(); if (!C.active('links')) hideBadge(); });

  // ───────────────────────────── Interface ─────────────────────────────

  let surface = null;
  let badge = null;
  let badgeTimer = 0;
  let hovered = null;

  const CSS = `
    .badge { position: fixed; inset: auto; margin: 0; max-width: min(340px, calc(100vw - 16px)); box-sizing: border-box; padding: 6px 10px;
      border: 1px solid var(--pl-line); border-left: 3px solid var(--pl-tone); border-radius: 6px; background: var(--pl-bg); color: var(--pl-text);
      font: 12.5px/1.4 var(--pl-font); pointer-events: none; box-shadow: 0 4px 14px rgb(0 0 0 / .35); text-align: left; }
    .badge b { color: var(--pl-tone); font-weight: 650; }
    .badge .host { font: 12px/1.4 var(--pl-mono); margin-left: 6px; overflow-wrap: anywhere; }
    .badge .why { display: block; color: var(--pl-dim); }
    .badge .could { display: block; margin-top: 2px; }
    dialog { box-sizing: border-box; width: min(520px, calc(100vw - 24px)); max-height: calc(100vh - 32px); overflow: auto; padding: 20px 22px;
      border: 1px solid var(--pl-line); border-radius: 12px; background: var(--pl-bg); color: var(--pl-text); font: 14px/1.45 var(--pl-font); text-align: left; }
    dialog::backdrop { background: rgb(8 10 13 / .72); }
    h1 { margin: 0 0 14px; font: 600 15px/1.3 var(--pl-font); color: var(--pl-dim); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .more { display: flex; flex-wrap: wrap; gap: 4px; margin: 10px 0 0 -10px; }
    .pl-inspector { margin-top: 16px; }`;

  function ui() {
    if (!surface) {
      surface = C.createSurface(CSS);
      badge = h('div.badge', { popover: 'manual', role: 'status' });
      surface.shadow.append(badge);
    }
    surface.attach();
    return surface.shadow;
  }

  function showBadge(link, result, x, y) {
    ui();
    badge.className = `badge pl-${result.level}`;
    const dangers = globalThis.Nobite.dangersIn(result).slice(0, 2);
    badge.replaceChildren(...[
      h('b', {}, result.level === 'safe' ? result.label : `${result.label} ${result.score}`),
      h('span.host', {}, R.visible(result.displayHost)),
      h('span.why', {}, R.visible(result.summary)),
      dangers.length && h('span.could', {}, `It could ${globalThis.Nobite.dangersInWords(dangers)}.`)].filter(Boolean));
    try { badge.showPopover(); } catch { return; } // already open, or the page is going away
    const box = badge.getBoundingClientRect();
    badge.style.left = `${Math.max(8, Math.min(x + 12, innerWidth - box.width - 8))}px`;
    badge.style.top = `${y + 18 + box.height > innerHeight ? Math.max(8, y - box.height - 10) : y + 18}px`;
  }

  function hideBadge() {
    clearTimeout(badgeTimer);
    hovered = null;
    if (badge?.matches(':popover-open')) badge.hidePopover();
  }

  async function onPoint(event) {
    const link = linkFrom(event);
    if (link?.node === hovered) return;
    hideBadge();
    if (!link) return;
    hovered = link.node;
    if (!C.config) await C.ready();
    if (hovered !== link.node || !C.active('links')) return;
    let x = event.clientX, y = event.clientY;
    if (event.type === 'focusin') {
      if (!link.node.matches(':focus-visible')) return;
      ({ left: x, bottom: y } = link.node.getBoundingClientRect());
    }
    badgeTimer = setTimeout(() => {
      const result = check(link);
      const scope = C.config.settings.hoverBadge;
      if (!result.ok || hovered !== link.node) return;
      if (result.level === 'safe' && (scope === 'risky' || (scope === 'external' && result.sameSite))) return;
      showBadge(link, result, x, y);
    }, HOVER_DELAY);
  }

  addEventListener('pointerover', onPoint, { capture: true, passive: true });
  addEventListener('focusin', onPoint, { capture: true, passive: true });
  for (const type of ['pointerdown', 'keydown', 'blur']) addEventListener(type, hideBadge, { capture: true, passive: true });
  // A scroll event can arrive just after the pointer lands on a new link, so it
  // closes a visible badge but does not cancel one that is about to open.
  addEventListener('scroll', () => { if (badge?.matches(':popover-open')) hideBadge(); }, { capture: true, passive: true });

  // ───────────────────────────── The whole page ─────────────────────────────

  const MOST_LINKS = 3000;
  const found = new Map();        // link element -> { href, host, title, dangers }
  const looked = new WeakMap();   // link element -> the address that was checked
  let looking = false, again = false;

  const idle = () => new Promise((resolve) => requestIdleCallback(resolve, { timeout: 1500 }));
  const wanted = () => C.active('links');
  function tell() {
    globalThis.Nobite.dangerousLinks = [...found].map(([node, link]) => ({ node, ...link }));
    globalThis.Nobite.onDangerousLinks?.();
  }

  function mark(node, on) {
    if (on) node.style.setProperty('outline', '2px dashed #e5484d', 'important');
    else { node.style.removeProperty('outline'); if (!node.getAttribute('style')) node.removeAttribute('style'); }
  }

  /** Checks links that were not checked before. Tells page_hygiene.js when the list changed. */
  async function lookAround() {
    if (looking) { again = true; return; }
    if (document.hidden || !wanted()) return;
    looking = true;
    let changed = false;
    for (const [node, link] of found) if (!node.isConnected || describe(node)?.href !== link.href) { mark(node, false); found.delete(node); changed = true; }
    try {
      const links = [...document.links].slice(0, MOST_LINKS).filter((node) => looked.get(node) !== node.href);
      for (let start = 0; start < links.length && wanted(); start += 50) {
        await idle();
        for (const node of links.slice(start, start + 50)) {
          looked.set(node, node.href);
          const link = describe(node);
          // The page's own address is judged once, by page_hygiene.js, not for every menu item.
          if (!link || !node.isConnected || !node.hostname || node.hostname === C.pageHost()) continue;
          const result = check(link);
          if (!result.ok || result.level !== 'danger' || !(node.checkVisibility?.() ?? true)) continue;
          mark(node, true);
          found.set(node, { href: link.href, host: result.displayHost, title: result.reasons[0].title, dangers: globalThis.Nobite.dangersIn(result) });
          changed = true;
        }
      }
    } finally { looking = false; }
    if (changed) tell();
    if (again) { again = false; lookAround(); }
  }

  function forget() {
    for (const node of found.keys()) { mark(node, false); looked.delete(node); }
    if (found.size) { found.clear(); tell(); }
  }

  if (C.isTop) {
    globalThis.Nobite.lookAround = lookAround; // mail_watch.js asks for it when an email opens
    let begun = false;
    let later = 0;
    const begin = () => {
      for (const seconds of [0, 2, 6, 15]) setTimeout(lookAround, seconds * 1000 + 300);
      addEventListener('scroll', () => { clearTimeout(later); later = setTimeout(lookAround, 700); }, { capture: true, passive: true });
      document.addEventListener('visibilitychange', () => setTimeout(lookAround, 300));
    };
    C.onConfig(() => {
      // Lists and switches may have changed, so earlier answers no longer count.
      forget();
      for (const node of document.links) looked.delete(node);
      if (!begun) { begun = true; if (document.readyState === 'complete') begin(); else addEventListener('load', begin, { once: true }); } else setTimeout(lookAround, 100);
    });
  }

  // ───────────────────────────── Interception ─────────────────────────────

  let approved = null;   // { node, href } the user chose to open: valid for one click
  let lastChecked = null;

  const stop = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };

  function onClick(event) {
    if (event.button > 1) return;
    const link = linkFrom(event);
    if (!link) return;
    if (approved && approved.node === link.node && approved.href === link.href) { approved = null; return; }
    lastChecked = { node: link.node, href: link.href };
    if (C.config && !C.active('links')) return;

    const result = check(link);
    if (!result.ok || result.level === 'safe') return;
    stop(event);
    hideBadge();
    const newTab = !C.isTop || event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey ||
      (link.target !== '' && !['_self', '_top', '_parent'].includes(link.target));
    intercept(link, result, newTab);
  }

  async function intercept(link, result, newTab) {
    // A click can beat the settings on a very fast first interaction. The link was
    // held using default rules; now decide again with the user's own lists.
    if (!C.config) {
      await C.ready();
      result = check(link);
      if (C.config && (!C.active('links') || result.level === 'safe')) return proceed(link, newTab);
    }
    C.count('threatsWarned');
    // Frames are often too small for a dialog, so they always use the full page.
    if (result.level === 'danger' || !C.isTop) {
      const { href, rawHref, text, downloadName } = link;
      if (await C.send({ type: 'warning:open', link: { href, rawHref, text, downloadName }, newTab })) return;
    }
    showDialog(link, result, newTab);
  }

  function proceed(link, newTab) {
    if (newTab) return void window.open(link.href, '_blank', 'noopener');
    // Re-click the original so downloads and in-page routers behave normally,
    // but only if the page has not changed the address since it was reviewed.
    if (link.node.isConnected && describe(link.node)?.href === link.href) {
      approved = { node: link.node, href: link.href };
      link.node.click();
      approved = null;
    } else {
      location.assign(link.href);
    }
  }

  function showDialog(link, result, newTab) {
    const shadow = ui();
    shadow.querySelector('dialog')?.remove();
    const dialog = h('dialog', { 'aria-labelledby': 'title' });
    const close = () => dialog.close();
    dialog.addEventListener('close', () => dialog.remove());

    // isTrusted: only a real person's click may open the link.
    const button = (kind, label, action) =>
      h(`button.pl-button${kind}`, { type: 'button', onclick: (event) => { if (event.isTrusted) action(event); } }, label);

    const details = h('div');
    const back = button('.pl-primary', 'Go Back Safely', close);
    back.autofocus = true;
    const openWarning = async () => {
      const { href, rawHref, text, downloadName } = link;
      await C.send({ type: 'warning:open', link: { href, rawHref, text, downloadName }, newTab: true });
      close();
    };

    const openAnyway = button('.pl-plain', 'Open Anyway', () => { close(); proceed(link, newTab); });
    const trust = result.tag !== 'blocked' && button('.pl-plain.pl-small', `Always trust ${result.registrable}`, async () => {
      await C.send({ type: 'list:add', list: 'allow', domain: result.registrable });
      close();
      proceed(link, newTab);
    });
    R.holdBriefly(...[openAnyway, trust].filter(Boolean));

    dialog.append(
      h('h1', { id: 'title' }, 'Nobite paused this link'),
      R.render(result),
      h('div.actions', {}, back,
        button('', 'Inspect Only (No Open)', (event) => { details.replaceChildren(R.inspect(result.target)); event.target.disabled = true; }),
        openAnyway),
      h('div.more', {}, trust,
        button('.pl-plain.pl-small', 'Full page with Deep Scan', openWarning)),
      details);
    shadow.append(dialog);
    dialog.showModal();
  }

  /**
   * Some pages swap a link's address inside their own click handler, after our
   * check. This second listener runs last and re-checks if the address changed.
   */
  function onClickLate(event) {
    if (event.defaultPrevented || event.button > 1 || !lastChecked) return;
    const link = linkFrom(event);
    if (link && link.node === lastChecked.node && link.href !== lastChecked.href) onClick(event);
  }

  // `window` + capture runs before any handler the page itself can register.
  addEventListener('click', onClick, { capture: true });
  addEventListener('auxclick', onClick, { capture: true });
  addEventListener('click', onClickLate);
})();
