/**
 * content/page_hygiene.js — Module 4 (fake urgency, scam wording, low-signal
 * copy) and the optional newsletter pop-up hider from Module 5.
 *
 * Also lists the dangerous links that link_shield.js found on the page.
 *
 * Reads the page after it settles and shows one small, dismissible note, which
 * opens by itself when the address looks dangerous or the page reads like a scam. Each
 * finding is labelled "Heuristic Signal" and quotes its evidence. Page text
 * never leaves this script.
 */
(() => {
  'use strict';
  const N = globalThis.Nobite;
  const { heuristics: H, report: R, textSignals: T, common: C } = N;
  const { h } = R;
  if (!C.isTop || !(document instanceof HTMLDocument) || !document.body) return;

  const MAX_TEXT = 200_000;
  const signals = new Map();   // id -> { title, detail, level, dangers }
  let started = false;
  let dismissed = false;
  let open = false;            // is the note unfolded?

  C.onConfig(() => {
    if (!started && (C.active('trust') || popupsOn())) { started = true; setTimeout(begin, 600); }
    render();
  });

  function begin() {
    if (C.active('trust')) { checkAddress(); checkText(); checkCountdowns(); }
    watchPopups();
  }

  /** `alert` opens the note without a click. */
  const signal = (id, title, detail, { level = 'caution', dangers = N.dangersOf([{ id }]), alert = false } = {}) => {
    signals.set(id, { title, detail, level, dangers });
    if (alert) open = true;
    render();
  };
  const shown = (element) => element.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? true;

  // ───────────────────────── Address and wording ─────────────────────────

  /** People also arrive from email apps, QR codes and typing, where no click was checked. */
  function checkAddress() {
    const { allow, block, ratings } = C.config;
    const result = H.analyzeLink({ href: location.href, allow, block, ratings });
    if (!result.ok || result.tag === 'allowed') return;
    const password = [...document.querySelectorAll('input[type="password"]')].some(shown);
    const why = result.reasons[0]?.title.toLowerCase();
    if (result.level === 'safe') return;
    const about = { level: result.level, dangers: N.dangersIn(result), alert: password || result.level === 'danger' };
    if (password) {
      signal('address', 'Asks for a password on a flagged address', `${result.displayHost} scored ${result.score} of 100: ${why}. Check the address before typing anything.`, about);
    } else {
      signal('address', `This page’s own address looks ${result.level === 'danger' ? 'dangerous' : 'risky'}`, `${result.displayHost} scored ${result.score} of 100: ${why}.`, about);
    }
  }

  function checkText() {
    const text = (document.body.innerText ?? '').slice(0, MAX_TEXT);
    const urgency = T.findUrgency(text);
    if (urgency.length >= 2) signal('urgency', 'Several pressure tactics on one page', urgency.map((u) => `${u.label}: “${u.quote}”`).join('. ') + '.');

    if (!H.officialBrand(location.hostname)) {
      const hasInput = Boolean(document.querySelector('input:not([type="hidden"]):not([type="search"]), textarea'));
      for (const scam of T.findScams(text, { hasInput })) signal(scam.id, scam.title, `Matched “${scam.quote}”. News and help articles can use the same words.`, { alert: true });
    }

    const language = document.documentElement.lang.toLowerCase();
    if (!language || language.startsWith('en')) {
      const copy = T.findLowSignalCopy(mainText());
      if (copy) signal('copy', copy.title, copy.detail);
    }
  }

  /** Article text without code, tables and navigation, which repeat for good reasons. */
  function mainText() {
    const source = document.querySelector('article, main, [role="main"]') ?? document.body;
    let text = '';
    const walker = document.createTreeWalker(source, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      return node.matches('script, style, noscript, pre, code, table, nav, header, footer, aside, form, svg') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    });
    while (walker.nextNode() && text.length < MAX_TEXT) text += walker.currentNode.data + ' ';
    return text;
  }

  // ───────────────────────── Countdown timers ─────────────────────────

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const remaining = (element) => (element.isConnected ? T.parseRemaining(element.innerText ?? '') : null);

  function findCountdowns() {
    const named = document.querySelectorAll('[role="timer"], [class*="countdown" i], [class*="count-down" i], [id*="countdown" i], [class*="timer" i], [id*="timer" i], [class*="clock" i]');
    const found = [];
    for (const element of [...named].slice(0, 150)) {
      if ((element.textContent?.length ?? 0) > 400 || element.closest('video, audio, [class*="player" i], [class*="video" i]')) continue;
      if (found.some((other) => other.contains(element))) continue;
      const seconds = remaining(element);
      if (seconds !== null && seconds > 0 && seconds < 30 * 86400 && shown(element)) found.push(element);
    }
    return found.slice(0, 5);
  }

  async function checkCountdowns() {
    const before = findCountdowns().map((element) => ({ element, seconds: remaining(element), at: Date.now() }));
    if (!before.length) return;
    await wait(2500);
    // Only something that really ticks down counts; a clock or a match time does not.
    const live = before.filter((timer) => {
      const now = remaining(timer.element);
      const dropped = timer.seconds - (now ?? timer.seconds);
      timer.seconds = now;
      timer.at = Date.now();
      return dropped >= 1 && dropped <= 5;
    }).slice(0, 3);
    if (!live.length || !C.active('trust')) return;

    const pressure = T.findUrgency((document.body.innerText ?? '').slice(0, MAX_TEXT));
    if (pressure.length === 1 && !signals.has('urgency')) {
      signal('urgency', 'Countdown combined with pressure wording', `${pressure[0].label}: “${pressure[0].quote}”.`);
    }

    // 1. Did the deadline move since an earlier visit in this browser session?
    live.forEach(async (timer, index) => {
      const deadline = Date.now() + timer.seconds * 1000;
      const previous = await C.send({ type: 'timer:observe', key: `${hash(location.host + location.pathname)}:${index}`, deadline });
      if (previous !== null && deadline - previous > 120_000) {
        signal('timer', 'Countdown starts over on each visit', 'Its end time is later than when you were here before, so the deadline is probably not real.');
      }
    });

    // 2. Does it jump back up while the page is open?
    const watch = setInterval(() => {
      if (document.hidden) { for (const timer of live) timer.at = 0; return; }
      for (const timer of live) {
        const now = remaining(timer.element);
        if (now === null) continue;
        if (timer.at && now > timer.seconds + 3) signal('timer', 'Countdown restarted while you were here', 'It reached its end, or near it, and began again.');
        timer.seconds = now;
        timer.at = Date.now();
      }
    }, 2000);
    setTimeout(() => clearInterval(watch), 20 * 60_000);
  }

  /** Short one-way label, so the in-memory timer list holds no page addresses. */
  function hash(text) {
    let value = 2166136261;
    for (const char of text) value = Math.imul(value ^ char.codePointAt(0), 16777619);
    return (value >>> 0).toString(36);
  }

  // ───────────────────────── Newsletter pop-ups ─────────────────────────

  let undoPopup = null;
  let keepPopups = false;   // the user asked to see one: stop hiding on this page
  function popupsOn() { return Boolean(C.config?.settings.hidePopups && !C.config.settings.paused && !C.config.sitePaused); }

  function watchPopups() {
    // Pop-ups wait for time, scrolling or an exit movement. Checking at those
    // moments is far cheaper than observing every change to the page.
    for (const seconds of [0, 2, 5, 10, 20, 40]) setTimeout(hidePopup, seconds * 1000);
    let timer = 0;
    const soon = () => { clearTimeout(timer); timer = setTimeout(hidePopup, 500); };
    addEventListener('scroll', soon, { passive: true });
    document.documentElement.addEventListener('mouseleave', soon);
  }

  /** Publishers mark paywalled pages for search engines. On those, touch nothing. */
  function isPaywalled() {
    if (document.querySelector('[class*="paywall" i], [id*="paywall" i], meta[name="article:content_tier"][content="metered"], meta[name="article:content_tier"][content="locked"]')) return true;
    return [...document.querySelectorAll('script[type="application/ld+json"]')].some((script) => /"isAccessibleForFree"\s*:\s*"?false/i.test(script.textContent));
  }

  const CANDIDATES = 'dialog[open], [role="dialog"], [aria-modal="true"], [class*="popup" i], [class*="pop-up" i], [class*="modal" i], [class*="newsletter" i], [id*="popup" i], [id*="modal" i], [id*="newsletter" i]';

  /** The outermost fixed or absolutely placed box around an element, if it floats above the page. */
  function floatingRoot(element) {
    let rootElement = null;
    for (let node = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (node.matches('dialog[open]')) rootElement = node;
      const style = getComputedStyle(node);
      if (style.position === 'fixed' || (style.position === 'absolute' && Number(style.zIndex) >= 100)) rootElement = node;
    }
    return rootElement;
  }

  function hidePopup() {
    if (keepPopups || !popupsOn() || document.hidden || isPaywalled()) return;
    const middle = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    const roots = new Set([middle, ...[...document.querySelectorAll(CANDIDATES)].slice(0, 80)].filter(Boolean).map(floatingRoot).filter(Boolean));
    for (const box of roots) {
      const size = box.getBoundingClientRect();
      if (size.width < 200 || size.height < 100 || !shown(box)) continue;
      const marketing = T.isMarketingOverlay({
        text: (box.innerText ?? '').trim(),
        hasEmailField: Boolean(box.querySelector('input[type="email"], input[name*="email" i], input[placeholder*="email" i]')),
        hasPasswordField: Boolean(box.querySelector('input[type="password"]')),
        hasSensitiveField: Boolean(box.querySelector('input[autocomplete^="cc-"], iframe[src*="captcha" i], iframe[src*="challenge" i], iframe[src*="stripe" i], iframe[src*="paypal" i]')),
      });
      if (marketing) return conceal(box);
    }
  }

  function conceal(box) {
    const undo = [];
    const set = (element, property, value) => {
      const old = [element.style.getPropertyValue(property), element.style.getPropertyPriority(property)];
      element.style.setProperty(property, value, 'important');
      undo.push(() => (old[0] ? element.style.setProperty(property, ...old) : element.style.removeProperty(property)));
    };
    if (box.matches('dialog:modal')) { box.close(); undo.push(() => box.showModal()); } // a hidden modal would still freeze the page
    else set(box, 'display', 'none');

    // Leftover backdrop: covers the screen and contains nothing to read or use.
    const cover = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    const backdrop = cover && floatingRoot(cover);
    if (backdrop) {
      const size = backdrop.getBoundingClientRect();
      const empty = !(backdrop.innerText ?? '').trim() && !backdrop.querySelector('input, button, a, img, video, iframe, canvas');
      if (empty && size.width >= innerWidth * 0.95 && size.height >= innerHeight * 0.95) set(backdrop, 'display', 'none');
    }
    for (const element of [document.documentElement, document.body]) {
      const style = getComputedStyle(element);
      if (style.overflowY === 'hidden') set(element, 'overflow', 'auto');
      if (style.position === 'fixed') set(element, 'position', 'static');
    }
    undoPopup = () => { undo.reverse().forEach((step) => step()); undoPopup = null; keepPopups = true; render(); };
    C.count('popupsHidden');
    render();
  }

  // ───────────────────────── The note ─────────────────────────

  const CSS = `
    aside { position: fixed; left: 14px; bottom: 14px; box-sizing: border-box; width: max-content; max-width: min(360px, calc(100vw - 28px)); max-height: calc(100vh - 28px); overflow: auto;
      border: 1px solid var(--pl-line); border-radius: 10px; background: var(--pl-bg); color: var(--pl-text); font: 13px/1.45 var(--pl-font); text-align: left; box-shadow: 0 6px 20px rgb(0 0 0 / .3); }
    .line { display: flex; align-items: center; gap: 4px; padding: 4px 4px 4px 12px; }
    .line > span { flex: 1; overflow-wrap: anywhere; } .file { font-family: var(--pl-mono); font-size: 12px; }
    aside.pl-danger { border-color: var(--pl-danger); } .verdict { color: var(--pl-tone); } p.could { margin: 0; padding: 9px 0; border-top: 1px solid var(--pl-line); color: var(--pl-text); }
    details { padding: 0 12px; } summary { padding: 8px 0; cursor: pointer; font-weight: 600; }
    summary:focus-visible { outline: 2px solid var(--pl-accent); border-radius: 4px; }
    ul { list-style: none; margin: 0; padding: 0 0 4px; } li { padding: 9px 0; border-top: 1px solid var(--pl-line); }
    small { display: block; color: var(--pl-caution); font-size: 12px; } p { margin: 2px 0 0; color: var(--pl-dim); overflow-wrap: anywhere; }
    .link { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; } .link > span { min-width: 0; overflow-wrap: anywhere; }
    .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 6px 0 8px; border-top: 1px solid var(--pl-line); color: var(--pl-dim); }`;
  let surface = null;

  N.onDangerousLinks = () => render(); // the list itself is N.dangerousLinks

  /** Scrolls to a link and makes it stand out for a moment. */
  function pointAt(node) {
    node.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) node.animate([{ outlineOffset: '14px' }, { outlineOffset: '2px' }], { duration: 700, iterations: 2 });
  }

  // The service worker reports a finished download that had no warning signs.
  let cleanDownload = '';
  let cleanTimer = 0;
  try {
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (sender.id !== chrome.runtime.id || message?.type !== 'download:clean') return;
      cleanDownload = String(message.name).slice(0, 120);
      clearTimeout(cleanTimer);
      cleanTimer = setTimeout(() => { cleanDownload = ''; render(); }, 8000);
      render();
    });
  } catch { /* extension context already gone */ }

  function render() {
    const visible = C.active('trust') && !dismissed ? [...signals.values()] : [];
    const links = dismissed ? [] : (N.dangerousLinks ?? []).filter((link) => !N.inCheckedMail?.(link.node));
    if (links.length) {
      const same = new Map(links.map((link) => [link.node.href, link]));
      visible.push({
        title: same.size === 1 ? 'a link on this page looks dangerous' : `${same.size} links on this page look dangerous`, level: 'danger', dangers: links.flatMap((link) => link.dangers),
        detail: 'Marked with a red dashed line. Nobite also stops you if you click one.', links: [...same.values()],
      });
    }
    const popup = popupsOn() && undoPopup;
    if (!visible.length && !popup && !cleanDownload) { surface?.host.remove(); return; }
    surface ??= C.createSurface(CSS);
    const small = (label, action) => h('button.pl-button.pl-plain.pl-small', { type: 'button', onclick: action }, label);

    const box = h('aside', { 'aria-label': 'Nobite notes about this page' });
    if (popup) box.append(h('div.line', {}, h('span', {}, 'Newsletter pop-up hidden'), small('Show it', popup), small('OK', () => { undoPopup = null; render(); })));
    if (cleanDownload) {
      box.append(h('div.line', { role: 'status' }, h('span', {}, h('b', {}, 'No warning signs'), ' in the name or source of ', h('span.file', {}, R.visible(cleanDownload)), '. The contents were not checked.'),
        small('OK', () => { cleanDownload = ''; render(); })));
    }
    if (visible.length) {
      const worst = visible.find(({ level }) => level === 'danger') ?? visible[0];
      box.className = `pl-${worst.level}`;
      const dangers = [...new Map(visible.flatMap((entry) => entry.dangers).map((danger) => [danger.id, danger])).values()];
      const details = h('details', { open: open },
        h('summary', {}, h('span.verdict', {}, worst.level === 'danger' ? 'Danger: ' : 'Caution: '), worst.title, visible.length > 1 && ` (and ${visible.length - 1} more)`),
        h('ul', {}, ...visible.map(({ title, detail, links: found }) => h('li', {}, h('small', {}, 'Heuristic Signal'), h('b', {}, title[0].toUpperCase() + title.slice(1)), h('p', {}, R.visible(detail)),
          ...(found ?? []).slice(0, 5).map((link) => h('div.link', {}, h('span', {}, h('span.file', {}, R.visible(link.host)), h('p', {}, link.title)), small('Show', () => pointAt(link.node)))),
          found?.length > 5 && h('p', {}, `And ${found.length - 5} more.`)))),
        dangers.length > 0 && h('p.could', {}, `If ${visible.length === 1 && links.length ? 'such a link' : 'this page'} is harmful, it could ${N.dangersInWords(dangers)}.`),
        h('div.foot', {}, h('span', {}, 'Patterns, not proof.'), small('Dismiss', () => { dismissed = true; render(); })));
      details.addEventListener('toggle', () => { open = details.open; });
      box.append(details);
    }
    surface.shadow.replaceChildren(box);
    surface.attach();
  }
})();
