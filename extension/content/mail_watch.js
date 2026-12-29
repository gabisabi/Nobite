/**
 * content/mail_watch.js — checks each email you open in Gmail or Outlook on the web.
 *
 * Reads the message that is on the screen: sender, subject, text, links and the names of
 * attached files. A risky one opens a card by itself; a clean one gets a short note, so
 * silence never looks like an answer. Nothing leaves this page, and no file is fetched.
 *
 * Gmail and Outlook change their page code without notice. If this stops finding emails,
 * the lists GMAIL and OUTLOOK below are what to update, and no note appears in the meantime.
 */
(() => {
  'use strict';
  const N = globalThis.Nobite;
  const { common: C, email: E, emailView: V, report: R } = N;
  const { h } = R;
  if (!C.isTop || !(document instanceof HTMLDocument) || !document.body) return;

  const GMAIL = {
    bodies: 'div.ii.gt, .adP', message: '[data-message-id], [data-legacy-message-id], .adn', sender: 'span.gD[email], td.gF span[email]', subject: '.ha h2, h2.hP',
    files: '.aQH > span[download_url], .aQH > span', fileName: '.aV3',
  };
  const OUTLOOK = { // the reading pane; the box for writing has the same label but can be edited
    bodies: '[id^="UniqueMessageBody"], [aria-label="Message body"]', message: '', sender: '[aria-label^="From:"], [aria-label^="From "]', subject: '[role="heading"][title], [role="heading"][aria-level="2"]',
    files: '[aria-label][role="option"][draggable="true"], [data-attachment-id]', fileName: '[title]',
  };
  const site = location.hostname === 'mail.google.com' ? GMAIL : OUTLOOK;

  const ADDRESS = /[^\s<>()"',;:@]+@[^\s<>()"',;:@]+\.[^\s<>()"',;:@]+/;
  const done = new WeakMap();   // message body -> what it held when it was checked
  const greeted = new Set();    // clean emails get their note once
  const dismissed = new Set();
  let current = null;           // { body, key, result, open }
  let surface = null;
  let timer = 0;

  // ───────────────────────── Reading the open message ─────────────────────────

  const shown = (element) => element.checkVisibility?.() ?? true;

  function readBody(body) {
    const links = [...body.querySelectorAll('a[href], area[href]')].map((link) => ({
      href: link.getAttribute('href').trim(),
      text: `${link.textContent} ${[...link.querySelectorAll('img[alt]')].map((image) => image.alt).join(' ')}`.trim(),
    }));
    return { text: (body.innerText ?? '').slice(0, E.LIMITS.text), links, password: Boolean(body.querySelector('input[type="password"]')) };
  }

  /** Name and address from an element, whichever way the site writes them. */
  function personIn(element) {
    const address = element.getAttribute('email') || [element.getAttribute('title'), element.getAttribute('aria-label'), element.textContent].map((text) => text?.match(ADDRESS)?.[0]).find(Boolean);
    if (!address) return '';
    const text = element.getAttribute('name') || (element.textContent || element.getAttribute('aria-label') || '').replace(/^from:?\s*/i, '');
    const name = text.split(address)[0].replace(/[<(\[\s]+$/, '').replace(/\s+/g, ' ').trim().slice(0, 200);
    return `"${name.replaceAll('"', '')}" <${address}>`;
  }

  /** The message around a body: the nearest box that also names a sender, above the text. */
  function readMessage(body) {
    let box = (site.message && body.closest(site.message)) || body.parentElement;
    let from = '';
    for (let steps = 0; box && box !== document.body && steps < 12 && !from; steps++) {
      from = [...box.querySelectorAll(site.sender)].filter((element) => element.compareDocumentPosition(body) === Node.DOCUMENT_POSITION_FOLLOWING).map(personIn).find(Boolean) ?? '';
      if (!from) box = box.parentElement;
    }
    const scope = from && box ? box : body;
    const names = [...scope.querySelectorAll(site.files)].filter((file) => !body.contains(file) || site === GMAIL).map((file) => {
      const coded = file.getAttribute('download_url')?.split(':')[1];
      if (coded) { try { return decodeURIComponent(coded); } catch { return coded; } }
      const label = file.querySelector(site.fileName);
      return (label?.getAttribute('title') || label?.textContent || file.getAttribute('title') || '').trim();
    }).filter((name) => /\.\w{1,12}$/.test(name));
    const subject = [...document.querySelectorAll(site.subject)].find(shown)?.textContent.trim().slice(0, 300) ?? '';
    return { sender: from, subject, page: readBody(body), names: [...new Set(names)].slice(0, 50) };
  }

  /** Is this link part of an email that got its own result? */
  N.inCheckedMail = (node) => {
    if (!C.active('mail')) return false;
    for (let box = node; box; box = box.parentElement) if (done.get(box)?.state) return true;
    return false;
  };

  // ───────────────────────── Watching ─────────────────────────

  const lists = () => ({ allow: C.config.allow, block: C.config.block, ratings: C.config.ratings });

  async function look() {
    timer = 0;
    if (!C.active('mail')) return clear();
    if (current && (!current.body.isConnected || !shown(current.body))) clear();
    const bodies = [...document.querySelectorAll(site.bodies)].filter((body, _, all) => shown(body) && !body.isContentEditable && !all.some((other) => other !== body && other.contains(body)));
    for (const body of bodies) {
      const state = `${body.textContent.length}:${body.querySelectorAll('a[href]').length}`;
      const before = done.get(body);
      if (before?.state === state || !body.textContent.trim()) continue;
      const message = readMessage(body);
      // The names can appear a moment after the text, so look again a few times.
      const tries = (before?.tries ?? 0) + 1;
      if (!message.sender && tries < 4) { done.set(body, { tries }); soon(); continue; }
      done.set(body, { state, tries });
      N.lookAround?.();       // marks the dangerous links in it
      N.onDangerousLinks?.(); // the card covers them, so the other note does not have to
      // Your own messages in a conversation: Gmail puts your address in the title of the page.
      const { address } = E.parseSender(message.sender);
      if (address && document.title.toLowerCase().includes(address.toLowerCase())) continue;
      const result = await E.checkOpened(message, lists());
      if (!body.isConnected || !result.ok) continue;
      if (!before?.state) C.count('mailsChecked');
      const key = `${address}\n${message.subject}\n${result.score}`;
      const { mailResults } = C.config.settings;
      if (dismissed.has(key) || (result.level === 'safe' && mailResults !== 'all') || (result.level === 'caution' && mailResults === 'danger')) continue;
      // With several messages open, the worst one keeps the card.
      if (current && current.result.score > result.score) continue;
      if (result.level === 'safe') {
        if (greeted.has(key) || (current && current.result.level !== 'safe' && current.body !== body)) continue;
        greeted.add(key);
      }
      current = { body, key, result, open: result.level === 'danger' };
      draw();
    }
  }
  const soon = () => { timer ||= setTimeout(look, 500); };

  let watching = false;
  C.onConfig(() => {
    if (C.active('mail') && !watching) {
      watching = true;
      new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
    }
    soon();
  });

  // ───────────────────────── The card ─────────────────────────

  const CSS = `${V.CSS}
    aside { position: fixed; top: 14px; right: 14px; box-sizing: border-box; width: min(400px, calc(100vw - 28px)); max-height: calc(100vh - 28px); overflow: auto; border: 1px solid var(--pl-line); border-radius: 12px;
      background: var(--pl-bg); color: var(--pl-text); font: 14px/1.45 var(--pl-font); text-align: left; box-shadow: 0 10px 34px rgb(0 0 0 / .4); }
    aside.pl-danger { border: 2px solid var(--pl-danger); } aside.pl-caution { border-color: var(--pl-caution); } aside.note { width: max-content; max-width: min(400px, calc(100vw - 28px)); }
    .top { display: flex; align-items: center; gap: 8px; padding: 10px 8px 10px 14px; } .top > span { flex: 1; overflow-wrap: anywhere; } .top b { color: var(--pl-tone); }
    .all { padding: 4px 16px 14px; border-top: 1px solid var(--pl-line); } .all > .pl-report { margin-top: 12px; } .fine { margin: 0; font-size: 12.5px; color: var(--pl-dim); }`;
  let fade = 0;

  function clear() { clearTimeout(fade); current = null; surface?.host.remove(); }
  function dismiss() { if (current) dismissed.add(current.key); clear(); }

  function draw() {
    clearTimeout(fade);
    const { result, open } = current;
    surface ??= C.createSurface(CSS);
    const small = (label, action) => h('button.pl-button.pl-plain.pl-small', { type: 'button', onclick: action }, label);
    if (result.level === 'safe') {
      surface.shadow.replaceChildren(h('aside.note.pl-safe', { role: 'status', 'aria-label': 'Nobite' }, h('div.top', {}, h('span', {}, h('b', {}, 'No warning signs'), ' in this email. That does not prove it is honest.'), small('OK', clear))));
      fade = setTimeout(clear, 6000);
    } else {
      surface.shadow.replaceChildren(h(`aside.pl-${result.level}`, { role: 'alert', 'aria-label': 'Nobite' },
        h('div.top', {}, h('span', {}, h('b', {}, `${V.HEADLINES[result.level]}. `), !open && R.visible(result.summary)),
          small(open ? 'Less' : 'Why?', () => { current.open = !open; draw(); }), small('Close', dismiss)),
        open && h('div.all', {}, V.renderEmail(result), h('p.fine', {}, 'Heuristic Signal: patterns, not proof. Checked on this device.'))));
    }
    surface.attach();
  }
})();
