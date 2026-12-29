/**
 * shared/email_view.js — the “Check an email” form and its report.
 *
 * Used by the extension's page, the website and the desktop app. Emails are untrusted:
 * their text is only ever inserted with textContent, and nothing in them is loaded.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  const { email: E, report: R, files: F } = root;
  const { h, visible } = R;

  const HEADLINES = Object.freeze({ danger: 'This email looks dangerous', caution: 'Take a second look at this email', safe: 'No warning signs in this email' });
  const ADVICE = {
    danger: ['Do not click its links, open its files, answer it or pay.', 'If it claims to be a company you use, open that company’s app or type its address yourself, and look there.', 'Report it as phishing in your mail program, then delete it.'],
    caution: ['Do not do what it asks yet. Check it another way first: a phone number you already have, or the company’s own app or website.', 'Do not type a password or card number after clicking a link in it.'],
  };

  const person = ({ name, address, host }) => {
    const [user] = address.split('@');
    return [name && `${visible(name)} `, h('span.pl-address', {}, h('span.pl-quiet', {}, `${visible(user)}@`), h('strong', {}, visible(host ? root.heuristics.toUnicodeHost(host) : address.slice(user.length + 1))))];
  };

  /** In a suspicious email, an ordinary address must not look like an all-clear. */
  function findings(title, items, limit, whole, line) {
    if (!items.length) return null;
    const clean = whole === 'safe' ? ['pl-safe', F.LABELS.safe] : ['pl-plainly', 'Nothing odd by itself'];
    const row = (item) => { const [tone, label] = item.level === 'safe' ? clean : [`pl-${item.level}`, item.label]; return h(`li.${tone}`, {}, h('b.pl-found', {}, label), ...line(item)); };
    const more = items.length > limit ? h('details', {}, h('summary', {}, `Show all ${items.length}`), h('ul.pl-list', {}, ...items.slice(limit).map(row))) : null;
    return h('section', {}, h('h2.pl-head', {}, `${title} (${items.length})`), h('ul.pl-list', {}, ...items.slice(0, limit).map(row)), more);
  }

  function renderEmail(result) {
    const facts = h('dl.pl-dest');
    const row = (name, ...value) => facts.append(h('dt', {}, name), h('dd', {}, ...value.filter(Boolean)));
    row('From', ...(result.sender.address ? person(result.sender) : ['Not known']));
    if (result.replyTo) row('Answers go to', ...person(result.replyTo));
    if (result.subject) row('Subject', visible(result.subject).slice(0, 200));
    return R.block(R.verdict(result), facts,
      ADVICE[result.level] && h('section.pl-dangers', {}, h('h2.pl-head', {}, 'What to do'), h('ol.pl-todo', {}, ...ADVICE[result.level].map((step) => h('li', {}, step)))),
      R.dangers(result), R.why(result),
      result.reasons.length ? R.reasons(result) : h('p.pl-none', {}, 'Nothing suspicious in what Nobite could see. This is not proof that the email is honest. If it asks for money, a password or a code, check another way first.'),
      findings('Links in it', result.links, 5, result.level, (link) => [R.address(link.target, 90), link.text && h('small', {}, `Shown as “${visible(link.text).slice(0, 80)}”`), link.reasons.length > 0 && link.level !== 'safe' && h('small', {}, link.reasons[0].title)]),
      findings('Files in it', result.files, 5, result.level, (file) => [h('span.pl-address', {}, visible(file.name).slice(0, 120)), file.reasons.length > 0 && file.level !== 'safe' && h('small', {}, file.reasons[0].title)]),
      ...result.notes.map((note) => h('p.pl-none.pl-note', {}, note)));
  }

  /**
   * The form. `lists()` gives the user's own lists, `show(result)` gets every result, or
   * null while a check runs. `main` and `other` are the page's button styles.
   * Returns { form, check(file), example(text, sender) }.
   */
  function createEmailCheck({ lists, show, main = '.pl-button.pl-primary', other = '.pl-button' }) {
    const sender = h('input.pl-field', { type: 'text', id: 'mail-from', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, placeholder: 'Name <name@example.com>' });
    const text = h('textarea.pl-field', { id: 'mail-text', rows: '7', autocomplete: 'off', spellcheck: false, placeholder: 'Paste the whole email here' });
    const picker = h('input', { type: 'file', id: 'mail-file', accept: '.eml,.msg,message/rfc822', hidden: true });
    const choose = h(`button${other}`, { type: 'button', onclick: () => picker.click() }, 'Choose a saved email');
    const form = h('form.pl-mail', {},
      h('label', { for: 'mail-text' }, 'The email'), text,
      h('label', { for: 'mail-from' }, 'Who sent it?'), sender,
      h('p.pl-hint', {}, 'Add the address, not only the name. Click the name in your mail program to see it.'),
      h('div.pl-row', {}, h(`button${main}`, { type: 'submit' }, 'Check this email'), choose), picker,
      h('details', {}, h('summary', {}, 'Best result: save the email first'),
        h('p', {}, 'A saved email (.eml) also shows its files, its hidden links and whether the sender is real.'),
        h('ul', {}, h('li', {}, 'Gmail: open the email, press the three dots, then Download message.'), h('li', {}, 'Outlook on the web: press the three dots, then Download.'), h('li', {}, 'Then choose that file here, or drop it on this page.'))));

    let turn = 0;
    let pages = [];  // the HTML of what was pasted, which holds the real links
    let pasted = []; // its words, to notice when another email took its place
    async function run(work) {
      const mine = ++turn;
      show(null);
      let result;
      try { result = await work(await lists()); } catch { result = { ok: false, error: 'Nobite could not read this email.' }; }
      if (mine === turn) show(result);
    }
    const checkText = () => run((own) => (text.value.trim() || sender.value.trim() ? E.checkPasted({ text: text.value, html: pages, sender: sender.value }, own) : { ok: false, error: 'Paste an email first.' }));
    const check = (file) => run((own) => E.checkEmailFile(file, own));

    text.addEventListener('paste', (event) => {
      if (!text.value.trim() || text.selectionEnd - text.selectionStart === text.value.length) pages = [];
      const html = event.clipboardData.getData('text/html');
      if (html) pages.push(html);
      setTimeout(() => { pasted = words(); checkText(); }); // once the text is in the box
    });
    const words = () => [...new Set(text.value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, 2000);
    text.addEventListener('input', () => {
      if (!pages.length) return;
      const now = new Set(words());
      if (pasted.filter((word) => now.has(word)).length < pasted.length / 2 || !now.size) pages = [];
    });
    form.addEventListener('submit', (event) => { event.preventDefault(); checkText(); });
    picker.addEventListener('change', () => { const [file] = picker.files; if (file) check(file); picker.value = ''; });
    return { form, check, example(value, from) { pages = []; text.value = value; sender.value = from; checkText(); } };
  }

  const CSS = `
    .pl-list { list-style: none; margin: 0 0 14px; padding: 0; border-top: 1px solid var(--pl-line); }
    .pl-list li { display: grid; gap: 1px; padding: 8px 0; border-bottom: 1px solid var(--pl-line); }
    .pl-list small { font-size: 13px; color: var(--pl-dim); overflow-wrap: anywhere; } .pl-found { font-size: 13px; font-weight: 600; color: var(--pl-tone); } .pl-plainly { --pl-tone: var(--pl-dim); }
    .pl-report section > .pl-head { margin-top: 18px; } .pl-dangers > .pl-head { margin-top: 0 !important; }
    .pl-report details { margin: 0 0 14px; } .pl-report details .pl-list { margin-top: 8px; } .pl-report summary, .pl-mail summary { cursor: pointer; }
    .pl-dangers .pl-todo { margin: 0 0 10px; padding-left: 20px; } .pl-todo li { margin: 0 0 6px; padding-left: 0; } .pl-todo li::before { content: none !important; }
    .pl-mail { display: grid; gap: 8px; } .pl-mail label { font-weight: 600; } .pl-mail .pl-hint { margin: 0; font-size: 14px; opacity: .8; }
    .pl-mail .pl-row { display: flex; flex-wrap: wrap; gap: 10px; margin: 8px 0 4px; }
    .pl-mail details { font-size: 14px; } .pl-mail details p, .pl-mail details ul { margin: 8px 0 0; } .pl-mail details ul { padding-left: 20px; }
    .pl-mail :where(.pl-field) { padding: 10px 12px; font: 14px/1.45 var(--pl-font); color: var(--pl-text); background: var(--pl-surface); border: 1px solid var(--pl-line); border-radius: 7px; }
    .pl-mail .pl-field { box-sizing: border-box; width: 100%; } .pl-mail .pl-field:focus-visible { outline: 2px solid var(--pl-accent); outline-offset: 1px; }
    .pl-mail textarea { resize: vertical; min-height: 130px; margin-bottom: 6px; }`;
  function applyStyles() { const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; }

  root.emailView = Object.freeze({ CSS, HEADLINES, renderEmail, createEmailCheck, applyStyles });
})();
