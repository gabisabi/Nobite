/**
 * shared/email.js — looks for signs of a scam in an email.
 *
 *   checkEmailFile(blob, lists)                    a saved email (.eml): sender, sender proof,
 *                                                  every link, the attachments and the wording
 *   checkPasted({ text, html, sender }, lists)     a pasted email, or its raw source
 *   checkOpened({ sender, subject, page, names })  an email that is open in Gmail or Outlook
 *
 * Runs on the device: it never loads pictures, opens links or sends anything. Reuses the
 * link checks (heuristics.js) and file checks (files.js), so all of them always agree.
 * The wording patterns are English only and find what scams often say, not intent.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  if (root.email) return;
  const { heuristics: H, files: F, textSignals: T, wording: W } = root;

  const LIMITS = Object.freeze({ size: 64 * 1024 * 1024, links: 300, parts: 200, depth: 8, text: 200_000 });
  const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

  // ───────────────────────── Reading a saved email ─────────────────────────
  // The file is handled as one character per byte and decoded part by part.

  const latin = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return text; };
  function bytesOf(binary) { const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); return bytes; }
  function decode(binary, charset = 'utf-8') {
    let decoder;
    try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
    return decoder.decode(bytesOf(binary));
  }
  function fromBase64(text) {
    const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
    try { return atob(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0))); } catch { return ''; }
  }
  const fromQuoted = (text) => text.replace(/=[ \t]*\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

  /** "=?utf-8?B?UGF5UGFs?=" -> "PayPal" */
  function decodeWords(value) {
    const plain = /[\x80-\xff]/.test(value) ? decode(value) : value;
    return plain.replace(/(\?=)\s+(?==\?)/g, '$1').replace(/=\?([^?\s]{1,40})\?([bq])\?([^?]*)\?=/gi, (_, charset, how, text) =>
      decode(how.toLowerCase() === 'b' ? fromBase64(text) : fromQuoted(text.replaceAll('_', ' ')), charset.split('*')[0]));
  }

  function splitMessage(raw) {
    const gap = raw.match(/^\r?\n|\r?\n\r?\n/);
    const top = (gap ? raw.slice(0, gap.index) : raw).replace(/\r?\n[ \t]+/g, ' ');
    const headers = [];
    for (const line of top.split(/\r?\n/)) {
      const at = line.indexOf(':');
      if (at > 0) headers.push([line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim()]);
    }
    return { headers, body: gap ? raw.slice(gap.index + gap[0].length) : '' };
  }
  const header = (headers, name) => headers.find(([key]) => key === name)?.[1] ?? '';

  /** One parameter of a header, such as the boundary or a file name, in any of the ways it can be written. */
  function parameter(value, wanted) {
    const pieces = [];
    for (const [, name, quoted, bare] of value.slice(0, 10_000).matchAll(/;\s*([\w-]+(?:\*\d+)?\*?)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^\s;]*))/g)) {
      const [base, order = '0'] = name.toLowerCase().replace(/\*$/, '').split('*');
      if (base === wanted) pieces.push({ order: Number(order), coded: name.endsWith('*'), text: quoted?.replace(/\\(.)/g, '$1') ?? bare });
    }
    if (!pieces.length) return '';
    pieces.sort((a, b) => a.order - b.order);
    if (!pieces.some((piece) => piece.coded)) return decodeWords(pieces.map((piece) => piece.text).join(''));
    const [, charset, text] = pieces.map((piece) => piece.text).join('').match(/^(?:([^']*)'[^']*')?([\s\S]*)$/);
    return decode(text.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))), charset || 'utf-8');
  }

  function splitParts(body, boundary) {
    const parts = [];
    let current = null;
    for (const chunk of ('\n' + body).split('\n--' + boundary)) {
      const rest = chunk.match(/^(--)?[ \t]*(?:\r?\n|$)/);
      if (current === null) { current = -1; continue; } // text before the first part is not shown
      if (!rest) { if (current >= 0) parts[current] += '\n--' + boundary + chunk; continue; } // only looks like the boundary
      if (rest[1]) break;
      current = parts.push(chunk.slice(rest[0].length)) - 1;
    }
    return parts.map((part) => part.replace(/\r$/, ''));
  }

  /** The raw text of an email as { headers, text, html, files, mails }. */
  function readSource(raw) {
    const mail = { headers: splitMessage(raw).headers, text: '', html: '', files: [], mails: [] };
    let count = 0;
    const walk = (source, depth) => {
      if (++count > LIMITS.parts || depth > LIMITS.depth) return;
      const { headers, body } = splitMessage(source);
      const type = header(headers, 'content-type') || 'text/plain';
      const kind = type.split(';')[0].trim().toLowerCase();
      if (kind.startsWith('multipart/')) {
        for (const part of splitParts(body, parameter(type, 'boundary'))) walk(part, depth + 1);
        return;
      }
      const how = header(headers, 'content-transfer-encoding').toLowerCase();
      const content = how.includes('base64') ? fromBase64(body) : how.includes('quoted-printable') ? fromQuoted(body) : body;
      const disposition = header(headers, 'content-disposition');
      const name = parameter(disposition, 'filename') || parameter(type, 'name');
      if (kind === 'message/rfc822') mail.mails.push({ name: name || 'Attached email', raw: content });
      else if (name || /^attachment/i.test(disposition) || !/^text\//.test(kind)) mail.files.push({ name: name || `unnamed ${kind}`, blob: new Blob([bytesOf(content)]) });
      else mail[kind === 'text/html' ? 'html' : 'text'] += decode(content, parameter(type, 'charset') || 'utf-8') + '\n';
    };
    walk(raw, 0);
    return mail;
  }

  // ───────────────────────── Reading HTML ─────────────────────────
  // A small reader instead of the browser's, so that the same code runs in the app's
  // file checker. It goes through the text once and follows the browser's rules for tags.

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '\u200c', zwj: '\u200d', shy: '\u00ad', colon: ':', sol: '/', period: '.', commat: '@', quest: '?', equals: '=', num: '#', percnt: '%',
    lowbar: '_', hyphen: '‐', Tab: '\t', NewLine: '\n', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', ndash: '–', mdash: '—', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', bull: '•', middot: '·' };
  const entities = (text) => text.replace(/&(?:#(?:x([0-9a-f]{1,6})|(\d{1,7}));?|(\w{2,10});)/gi, (whole, hex, number, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole;
    try { return String.fromCodePoint(hex ? parseInt(hex, 16) : Number(number)); } catch { return ''; }
  });

  /** The attributes of a tag and where it ends, or null when it never does. `i` is just after the tag's name. */
  function readTag(html, i) {
    const attributes = new Map();
    const skip = (pattern) => { while (i < html.length && pattern.test(html[i])) i++; };
    for (;;) {
      skip(/[\s/]/);
      if (i >= html.length) return null;
      if (html[i] === '>') return { attributes, end: i + 1 };
      let start = i++;
      skip(/[^\s/>=]/);
      const name = html.slice(start, i).toLowerCase();
      let value = '';
      skip(/\s/);
      if (html[i] === '=') {
        i++;
        skip(/\s/);
        if (html[i] === '"' || html[i] === "'") {
          const end = html.indexOf(html[i], i + 1);
          if (end < 0) return null;
          value = html.slice(i + 1, end);
          i = end + 1;
        } else {
          start = i;
          skip(/[^\s>]/);
          value = html.slice(start, i);
        }
      }
      if (!attributes.has(name)) attributes.set(name, entities(value));
    }
  }

  const BREAKS = new Set('br p div tr li ul ol table h1 h2 h3 h4 h5 h6 blockquote section article header footer hr'.split(' '));

  /** HTML as { text, links: [{ href, text }], password }. */
  function readHtml(html, depth = 0) {
    const links = [];
    let text = '', open = null, password = false, i = 0;
    const say = (words) => { text += words; if (open) open.text += words; };
    while (i < html.length) {
      const at = html.indexOf('<', i);
      if (at < 0) { say(entities(html.slice(i))); break; }
      say(entities(html.slice(i, at)));
      if (html.startsWith('<!--', at)) {
        const end = html.indexOf('-->', at + 2); // "<!-->" is a whole comment
        const inside = html.slice(at + 4, end < 0 ? undefined : Math.max(end, at + 4));
        // Outlook shows what is in these comments, buttons included.
        if (depth < 2 && inside.startsWith('[if')) links.push(...readHtml(inside, depth + 1).links);
        if (end < 0) break;
        i = end + 3;
        continue;
      }
      const [, slash, tag] = html.slice(at, at + 40).match(/^<([/!?]?)([a-z][\w:-]*)?/i);
      if (!tag && !slash) { say('<'); i = at + 1; continue; }
      const read = readTag(html, at + 1 + slash.length + (tag?.length ?? 0));
      if (!read) break;
      i = read.end;
      const name = (tag ?? '').toLowerCase();
      if (name === 'td' || name === 'th') say(' ');
      else if (BREAKS.has(name)) say('\n');
      if (slash) { if (name === 'a') open = null; continue; }
      const { attributes } = read;
      const href = name === 'form' ? attributes.get('action') : name === 'link' || name === 'base' ? '' : attributes.get('href');
      if (name === 'a') open = null;
      if (href) {
        const link = { href: href.trim(), text: '' };
        links.push(link);
        if (name === 'a') open = link;
      }
      if (name === 'img') say(` ${attributes.get('alt') ?? ''} `);
      if (name === 'input' && /^\s*password\s*$/i.test(attributes.get('type') ?? '')) password = true;
      if (/^(?:style|script|title|template|xmp|iframe)$/.test(name)) { // not shown as text
        const close = html.slice(i).search(new RegExp(`</${name}`, 'i'));
        if (close < 0) break;
        i += close;
      }
    }
    return { text, links, password };
  }

  const BARE = /(?<![\w/.@:=-])(?:[a-z0-9][a-z0-9-]*\.)+([a-z]{2,8})(\/[^\s<>"'`]*)?(?![\w@-])/g;
  const BARE_ENDINGS = new Set('com org info biz top shop xyz click site online store live link club vip icu cyou buzz help support cash finance bond sbs cfd app page web website space fun world center today life'.split(' '));
  const NOT_ENDINGS = new Set('md py js ts sh pl cc rs so ps cs rb go kt vb exe zip mov pdf doc docx xls xlsx jpg jpeg png gif txt html htm php mp3 mp4 csv json xml yml yaml log cfg ini conf dll sys bat jar apk iso dmg eml net'.split(' '));

  function linksInText(text) {
    const found = [];
    for (const [written] of text.matchAll(/\bhttps?:\/\/[^\s<>"'`]+|(?<![\w/.@-])www\.[^\s<>"'`]+/gi)) {
      const clean = written.replace(/[.,;:!?)\]}*_…]+$/, '');
      found.push({ href: /^www\./i.test(clean) ? 'https://' + clean : clean, text: '' });
    }
    // "netflix-promo.info": phones turn these into links too. "notes.md" and "Node.js" are no addresses.
    for (const [written, ending, path] of text.matchAll(BARE)) {
      if (written.startsWith('www.') || !(BARE_ENDINGS.has(ending) || /[a-z]-[a-z]|\.(?:co|com)\.[a-z]{2}(?:\/|$)/.test(written) || path?.length > 1) || NOT_ENDINGS.has(ending) || H.domainInText(written.split('/')[0]) === null && !BARE_ENDINGS.has(ending) && !path && !written.includes('-')) continue;
      found.push({ href: 'https://' + written.replace(/[.,;:!?)\]}*_…]+$/, ''), text: '' });
    }
    return found;
  }

  // ───────────────────────── The sender ─────────────────────────

  // Anyone can open a mailbox here in a minute. No company writes to customers from one.
  const FREE_MAIL = new Set(('gmail.com googlemail.com outlook.com live.com msn.com icloud.com me.com mac.com aol.com mail.com proton.me protonmail.com pm.me tuta.com tutanota.com ' +
    'zoho.com zohomail.com fastmail.com hushmail.com inbox.com web.de t-online.de freenet.de libero.it virgilio.it orange.fr wanadoo.fr free.fr laposte.net mail.ru bk.ru inbox.ru list.ru ' +
    'rambler.ru qq.com 163.com 126.com sina.com naver.com hanmail.net daum.net rediffmail.com yopmail.com mailinator.com guerrillamail.com onmicrosoft.com').split(' '));
  const FREE_MAIL_NAMES = new Set(['yahoo', 'ymail', 'gmx', 'hotmail', 'yandex', 'outlook']); // in many countries
  function isFreeMail(host) {
    const { registrable, label } = H.splitHost(host);
    return FREE_MAIL.has(registrable) || FREE_MAIL_NAMES.has(label);
  }

  // Whom scammers like to write as: the brands and companies in heuristics.js, by name or by the
  // way they appear in addresses. `word`: also an ordinary word or first name.
  const COMPANIES = H.COMPANIES.map(({ name, domains, keys, ambiguous }) => ({ name, domains, word: ambiguous, phrases: [...new Set([name, ...keys.filter((key) => key.length >= 6)])] }));
  const CLAIMS = [...H.BRANDS.map(({ id, name, domains, keys }) => ({ id, name, domains, word: false, phrases: [...new Set([name, ...keys])] })), ...COMPANIES];

  /** "cnnmoney" and "cnn": one name starts with the other. */
  const related = (a, b) => Boolean(a && b) && Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a));

  // "PayPal Support Team" speaks for PayPal. "PayPal tips by Ann" does not.
  const OFFICE_WORDS = new Set(('support help helpdesk helpline desk service services customer customers client care team security secure account accounts billing payment payments invoice invoices alert alerts notification notifications notice update updates ' +
    'verification verify admin administrator center centre department dept online official info information no reply noreply donotreply do not mail email message messages delivery deliveries shipping shipment parcel package packages express tracking order orders store shop ' +
    'bank banking card cards refund refunds reward rewards prize gift fraud protection prevention recovery id login sign in the of for and your via from inc ltd llc corp gmbh com net group global international uk us usa eu 365 office cloud pay wallet pro business ' +
    'credit union financial savings checking federal plc mobile server webmail postmaster system webmaster provider quota storage desktop client ' +
    'review reviews safety trust activity confirmation confirm important urgent new subscription subscriptions renewal member membership limited technical tech').split(' '));

  const words = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  function positionOf(all, part, same) {
    for (let i = 0; i + part.length <= all.length; i++) if (part.every((word, j) => same(all[i + j], word))) return i;
    return -1;
  }
  /** Which company does a name speak for? { claim, faked } or null. */
  function claimIn(name) {
    const all = words(name.replace(INVISIBLE, ''));
    if (!all.length || all.length > 12) return null;
    for (const faked of [false, true]) {
      for (const claim of CLAIMS) {
        for (const phrase of claim.phrases) {
          const part = words(phrase);
          if (faked && part.join('').length < 5) continue; // short names look like too many others
          const at = positionOf(all, part, faked ? (a, b) => H.skeleton(a) === H.skeleton(b) : (a, b) => a === b);
          if (at < 0) continue;
          const others = all.toSpliced(at, part.length);
          if (others.every((word) => OFFICE_WORDS.has(word) || /^\d+$/.test(word)) && (others.length || !claim.word)) return { claim, faked };
        }
      }
    }
    return null;
  }

  const hostOf = (address) => H.normalizeDomain(address.slice(address.lastIndexOf('@') + 1)) ?? '';
  const ADDRESS = /[^\s<>()"',;:@]+@[^\s<>()"',;:@]+\.[^\s<>()"',;:@]+/;

  /** '"PayPal" <a@b.example>' -> { name, address, host } */
  function parseSender(value) {
    const text = decodeWords(String(value ?? '')).trim().slice(0, 1000);
    const angled = text.match(/^([\s\S]*)<\s*([^<>]*@[^<>]*?)\s*>[^<>]*$/);
    const address = angled ? angled[2] : text.match(ADDRESS)?.[0] ?? '';
    const name = (angled ? angled[1] : text.replace(address, '').replace(/[()<>]/g, ' ')).replace(/^[\s"']+|[\s"']+$/g, '').replace(/\\(.)/g, '$1');
    return { name, address, host: address ? hostOf(address) : '' };
  }

  function speaksFor(claim, host) {
    if (isFreeMail(host)) return false;
    if (claim.id) return H.officialBrand(host)?.id === claim.id;
    return claim.domains.some((domain) => H.hostMatches(host, domain));
  }

  function senderReasons({ name, address, host }, lists) {
    const reasons = [];
    const add = (id, points, title, detail, kind = '') => reasons.push({ id, points, title, detail, ...(kind && { kind }) });
    if (!host) return reasons;
    const shown = H.toUnicodeHost(host);

    // The address behind the @, with the same checks as a link to it.
    const link = H.analyzeLink({ href: `https://${host}/`, rawHref: `https://${host}/`, ...lists });
    const about = link.ok && link.tag !== 'allowed' ? link.reasons.filter((reason) => reason.id !== 'free-hosting') : [];
    const points = about.reduce((sum, reason) => sum + reason.points, 0);
    if (points >= 20) add('sender-domain', Math.min(points, 75), `The sender’s address looks suspicious: ${about[0].title}`, `It was sent from ${shown}. ${about[0].detail}`, about[0].id);

    const inName = name.match(ADDRESS)?.[0];
    if (inName && H.registrableDomain(hostOf(inName) || inName) !== H.registrableDomain(host)) {
      // "ann@example.com via Help Desk" is how mailing lists and ticket systems write it.
      add('sender-decoy', /\bvia\b/i.test(name) ? 15 : 60, 'The name shows a different address', `It is written to look like ${inName}, but it was sent from ${address}.`);
    }
    // "example.com Mail Server", sent from somewhere else
    const site = inName ? null : name.toLowerCase().match(/(?:^|\s)((?:[a-z0-9-]+\.)+(?:com|net|org|edu|gov|[a-z]{2}))(?=$|[\s:,|-])/)?.[1];
    const role = site ? words(name.toLowerCase().replace(site, ' ')) : [];
    if (role.length && role.every((word) => OFFICE_WORDS.has(word)) && H.registrableDomain(site) !== H.registrableDomain(host) && !related(H.splitHost(site).label, H.splitHost(host).label)) {
      add('sender-decoy', 45, `Says it is ${site}, but the address is not`, `It was sent from ${shown}. The mail service of ${site} would write from its own address.`);
    }

    const found = claimIn(inName ? name.replace(inName, ' ') : name) ?? claimIn(address.split('@')[0].replace(INVISIBLE, ''));
    if (found && link.tag !== 'allowed' && !speaksFor(found.claim, host)) {
      const { claim, faked } = found;
      const free = isFreeMail(host);
      if (faked) add('sender-letters', 70, `Imitates the name ${claim.name}`, 'The name uses look-alike letters. Honest senders have no reason to do that.');
      else if (H.countryForm(claim.phrases.map((phrase) => words(phrase).join('')), host)) { if (!points) add('sender-brand', 15, `Says it is ${claim.name}, from an address Nobite does not know`, `${shown} may be real. Nobite only knows the main addresses of ${claim.name}.`); }
      else if (free) add('sender-brand', 65, `Says it is ${claim.name}, but uses a free mailbox`, `Anyone can open an address at ${shown}. ${claim.name} does not write to customers from one.`);
      else add('sender-brand', claim.id ? 60 : 40, `Says it is ${claim.name}, but the address is not`, `It was sent from ${shown}. The real one is ${claim.domains[0]}.`);
    }
    return reasons;
  }

  /** The first entry was added by the reader's own mail service. Older ones could be written by the sender. */
  function readProof(headers) {
    const line = header(headers, 'authentication-results');
    const of = (name) => line.match(new RegExp(`\\b${name}\\s*=\\s*(\\w+)`, 'i'))?.[1].toLowerCase() ?? '';
    const server = line.split(';')[0].trim().split(/\s/)[0];
    return { server: /^[\w.-]+\.[a-z]{2,}$/i.test(server) ? server : 'Your mail service', dmarc: of('dmarc'), spf: of('spf'), dkim: of('dkim') };
  }

  // ───────────────────────── The wording ─────────────────────────

  const NEVER = String.raw`(?<!\b(?:never|not|don['’]?t|won['’]?t|cannot|can['’]?t)\b[^.!?]{0,60})`; // "we will never ask you to …"
  const ASKS = /\b(?:verify|confirm|update|validate|restore|unlock|reactivate|review|sign ?in|log ?in|click|tap|open|download|visit|follow)\b/i;
  // `soft`: real companies write this too, so it does not count when the sender is proven to be one.
  const WORDING = [
    { id: 'mail-blackmail', points: 65, title: 'Reads like blackmail', detail: 'Emails like this go to thousands of people, usually without any recording or hack behind them. Do not pay and do not answer.',
      all: [/\b(?:recorded you|filmed you|video of you|recording of you|webcam|your camera|adult (?:web)?sites?|porn\w*|masturbat\w*|intimate|compromising)\b/i, /\b(?:bitcoins?|btc|crypto(?:currency)?|monero|xmr|ethereum|usdt|litecoin)\b/i, /\b(?:your contacts|friends|family|relatives|colleagues|co-?workers|publish|leak|everyone you know)\b/i] },
    { id: 'mail-wallet', points: 60, title: 'Asks for a crypto wallet recovery phrase', detail: 'Whoever gets it can empty the wallet. No real service asks for it.',
      all: [new RegExp(NEVER + String.raw`\b(?:enter|type|confirm|verify|provide|send|submit|validate|import|sync)\b[^.!?]{0,40}\b(?:(?:12|24)[- ]word|seed|secret recovery|recovery|mnemonic|secret)\s+(?:phrase|words)\b`, 'i')] },
    { id: 'mail-gift-cards', points: 60, title: 'Asks you to buy gift cards for someone', detail: 'This is how scammers get paid while posing as a boss, a friend or an office. Call the person on a number you already have.',
      all: [/\bgift ?cards?\b/i, /\b(?:scratch(?:ed)?|(?:send|email|text|give|forward|share)\s+(?:me|us)\b[^.!?]{0,50}\b(?:codes?|pins?|photos?|pictures?|cards?)|back of the cards?|reimburse|(?:i['’]ll|i will|we will) (?:pay|refund|reimburse) you)\b/i] },
    { id: 'mail-fortune', points: 45, title: 'Reads like a “fortune is waiting for you” scam', detail: 'First comes a promise of money, then a request for a fee or your bank details. The money does not exist.',
      all: [/\b(?:next of kin|inheritance|beneficiary|barrister|late (?:client|husband|father)|unclaimed|deceased|compensation fund|united nations|diplomat\w*|consignment|atm (?:visa )?card|lottery|foreign (?:partner|investor))\b/i, /(?:[$€£]|\b(?:usd?|eur|gbp)\b)\s?\$?\d|\bmillions?\b/i, /\b(?:transfer|claim|release[ds]?|percent|reply|contact (?:me|him|her|us)|get back to me|your (?:full )?names?)\b/i] },
    { id: 'mail-secrets', points: 45, title: 'Asks you to send secret details', detail: 'Passwords, codes and card numbers never belong in an email, whoever is asking.',
      all: [new RegExp(NEVER + String.raw`(?:(?<!\b(?:we|we['’]ll|we will|to|will) )\b(?:send|text|txt|tell|give|read|forward|share)\s+(?:(?:it|that|them|back|to|me|us|out|aloud)\s+){0,3}(?:the|your|that|a)?\s*(?:otp|(?:\d[- ]digit |verification |security |confirmation |reversal |sms |login )?(?:code|pin) (?:you|we|back|from|that|to me|aloud|sent)|\d[- ]digit (?:code|pin))\b)|` + NEVER + String.raw`\b(?:reply with|respond with|send (?:me|us)|provide|give (?:me|us)|forward (?:me|us)|submit|fill in|tell (?:me|us))\b[^.!?]{0,60}\b(?:password|passcode|pin (?:code|number)|cvv|card (?:number|details)|bank(?:ing)? details|social security|ssn|one[- ]time (?:code|password)|verification code|security code|(?:copy|photo|scan) of your (?:id|passport|driver\S* licen[sc]e))\b`, 'i')] },
    { id: 'mail-family', points: 45, title: 'Says it is family with a new number', detail: 'A very common trick. Call the number you already had for them before you answer or send money.',
      all: [/\b(?:(?:hi|hey|hello|hiya) (?:mum|mom|mummy|mommy|mam|dad|daddy|grandma|grandpa|nan)\b|(?:it['’]?s|this is) (?:me|your (?:son|daughter|child))\b)/i, /\bnew (?:temporary )?(?:number|phone|sim)\b|\b(?:phone|mobile|cell)\b[^.!?]{0,25}\b(?:broke(?:n)?|smashed|cracked|lost|stolen|damaged|not working|water)\b|\b(?:lost|broke|dropped|smashed) my (?:phone|mobile)\b|\bfriend['’]?s (?:phone|number)\b/i] },
    { id: 'mail-police', points: 35, title: 'Threatens you with the police or a court', detail: 'Police, courts and tax offices do not settle cases by message, and never for a quick payment.',
      all: [/\b(?:arrest(?:ed)?(?: warrant)?|warrant|police (?:case|complaint|report)|criminal (?:case|charges)|legal action|lawsuit|court (?:case|action|summons)|jail|prosecut\w+)\b/i, /\b(?:pay|settle|transfer|send|call|contact)\b[^.!?]{0,60}\b(?:now|immediately|today|fines?|fees?|money|us|me|this number|officers?|(?:the|your|this) case|[$€£₹]\s?\d)/i, /\b(?:you|your)\b/i] },
    { id: 'mail-bank-change', points: 45, title: 'Says to pay into a different bank account', detail: 'Criminals break into mailboxes and change the account on real invoices. Call the company on a number you already have before you pay.',
      all: [/\b(?:our|my)\b[^.!?]{0,40}\b(?:bank(?:ing)? (?:account|details|information)|(?:new|different|another) bank|bank (?:has|was) changed|iban|account (?:details|number)|payment details|direct deposit)\b/i, /\b(?:chang(?:ed?|ing)|new|updated?|different|switched|no longer (?:use|valid|active))\b/i, /\b(?:invoices?|payments?|transfers?|remit\w*|wire|payroll|salary|deposit|pay)\b/i] },
    { id: 'mail-prize', points: 40, title: 'Says you won something', detail: 'You cannot win a contest you did not enter. The “prize” is a way to get a fee or your card number.',
      all: [/\byou(?:['’]ve| have| are)?\s+(?:just )?(?:won\b|(?:the|our|a) (?:lucky )?winner)|\bcongratulations\b[^.!?]{0,20}[.!]?[^.!?]{0,60}\b(?:winner|won|prize)\b|\b(?:been|were|are) (?:selected|chosen)\b[^.!?]{0,60}\b(?:win|prize|rewards?|gift|receive a|iphone|voucher)\b|\bclaim your (?:prize|reward|winnings|free gift)\b/i, /\b(?:claim|click|confirm|verify|fees?|survey|reply|contact|details|address)\b/i] },
    { id: 'mail-easy-money', points: 35, title: 'Promises easy money', detail: 'Nobody can guarantee a profit. High pay for little work is how fake jobs and investments start.',
      all: [/\b(?:guaranteed (?:returns?|profits?|income)|double your (?:money|investment|bitcoin)|risk[- ]free (?:investment|profits?)|(?:earn(?:ing)?|make|making|paid|pays?|paying|salary|income)\b[^.!?]{0,30}?(?:[$€£₹]|\b(?:usd|eur|gbp|rs\.?|inr)\b)\s?\d[\d.,]*k?(?:\s?(?:-|–|to)\s?[$€£₹]?\d[\d.,]*k?)? ?(?:an?|per|every|\/) ?(?:day|week)|daily (?:pay|salary|income|earnings?|profits?) (?:is|of|up to)|\d+\s?% (?:daily|weekly) (?:returns?|profits?))\b/i] },
    { id: 'mail-callback', points: 35, title: 'Wants you to phone about a payment', detail: 'Fake bills give a number that leads to the scammer, even inside real PayPal or DocuSign emails. Look the number up yourself, on the company’s website or your card.',
      all: [/\b(?:renew(?:ed|al)?|subscription|order|invoice|charged?|payment|purchase|transaction|debited)\b/i, /\b(?:call|phone|dial|contact|reach|toll[- ]?free|helpline|hotline|number)\b[^.!?]{0,60}\+?\(?\d[\d\s().-]{8,16}\d/i, /\b(?:(?:did(?:n['’]?t| not)|have not|haven['’]?t) (?:authori[sz]ed?|made?|placed?|recogni[sz]ed?|ordered?|request(?:ed)?)|not authori[sz]ed|unauthori[sz]ed|to (?:cancel|dispute|stop)|(?:cancel|refund|dispute) (?:this|the|your|it))\b/i] },
    { id: 'mail-mailbox', points: 30, title: 'Says your mailbox or password needs attention', detail: 'A common way to steal email passwords. Go to your email provider yourself instead of using the link.', soft: true,
      all: [/\b(?:mail ?box|inbox|e?-?mail (?:account|storage|quota))\b[^.!?]{0,60}\b(?:full|quota|exceeded|limit|closed|deactivated|suspended|shut ?down|upgrade)\b|\bpassword\b[^.!?]{0,30}\b(?:expires?|expiring|expired)\b|\bkeep (?:the |your |my )?(?:same|current) password\b|\b(?:undelivered|pending|held|quarantined) (?:incoming )?(?:messages|mails?|e-?mails?)\b/i, ASKS] },
    { id: 'mail-boss', points: 30, title: 'Reads like a fake request from someone you know', detail: 'Scammers write as a boss or friend who is “busy” and cannot talk. Call the person before you do anything.',
      all: [/\bare you (?:available|free|at your desk|in the office)\b|\b(?:need|do me) (?:a|your) (?:quick |small )?(?:favou?r|help)\b|\bquick (?:favou?r|task)\b/i, /\b(?:in a meeting|can(?:['’]?t|not) (?:talk|call|speak)|discreet\w*|confidential\w*|urgent(?:ly)?|asap|right away|personal (?:number|cell|phone)|cell (?:phone )?number)\b/i] },
    { id: 'mail-threat', points: 25, title: 'Threatens your account', detail: 'Fear makes people click. Real warnings can also be found when you sign in to the site yourself.', soft: true,
      all: [/\b(?:account|access|profile|card|membership|subscription|service|wallet|apple id)\b[^.!?]{0,70}\b(?:suspend\w*|limited|restrict\w*|locked|disabled|deactivat\w*|terminat\w*|closed|closure|blocked|deleted|on hold|compromised)\b|\b(?:unusual|suspicious|unauthori[sz]ed|unrecogni[sz]ed) (?:sign[- ]?in|log[- ]?in|activity|access|attempt|transaction|payment)\b/i, ASKS] },
    { id: 'mail-parcel', points: 25, title: 'Asks for a fee for a parcel', detail: 'Check your order on the shop’s or courier’s own site. A small “fee” is a way to get your card number.', soft: true,
      all: [/\b(?:parcel|package|shipment|courier)\b/i, /\b(?:customs|re-?delivery|clearance|handling|small|outstanding|unpaid|shipping)\s+(?:fees?|charges?|duty|duties|payment)\b/i, /\b(?:pay|settle|confirm|schedule|reschedule|update)\b/i] },
    { id: 'mail-refund', points: 25, title: 'Offers money from the government', detail: 'Tax offices do not send refunds through an email link.', soft: true,
      all: [/\b(?:tax|government|hmrc|irs|council|stimulus)\b[^.!?]{0,50}\b(?:refund|rebate|relief|grant|repayment)\b/i, ASKS] },
    { id: 'mail-deadline', points: 15, title: 'Puts you under time pressure', detail: 'Hurry is a common trick. An honest matter can wait until you have checked it.', soft: true,
      all: [/\b(?:within (?:the next )?(?:\d{1,2}|twenty[- ]four|forty[- ]eight) ?(?:hours?|hrs?)|immediate(?:ly)? (?:action|attention)|act (?:now|immediately|fast)|final (?:notice|warning|reminder)|last (?:warning|reminder|chance)|(?:urgent|immediate) (?:action|attention|response|reply|notice|security)|(?:reply|respond|act|contact \w+|pay|call) urgently|before it['’]?s too late|expires? (?:today|tonight|in \d+ hours?))\b/i] },
    { id: 'mail-urgent', points: 5, title: 'Says it is urgent', detail: 'Plenty of honest emails do too. Take your time anyway.', soft: true, all: [/\burgent(?:ly)?\b/i] },
    { id: 'mail-pills', points: 30, title: 'Reads like a spam advert', detail: 'Pills, replicas and casinos advertised by email are fakes at best. Ordering gives a stranger your card number.',
      all: [/\b(?:viagra|cialis|levitra|penis|erections?|male enhancement|(?:replica|fake) (?:watch(?:es)?|rolex\w*|handbags?|bags)|rolex replicas?|online (?:pharmacy|casino)|casino bonus|weight ?loss (?:pills?|miracle))\b/i, /\b(?:buy|order|cheap\w*|discounts?|prices?|shop|click|visit|save|no prescription|lowest|deposit|free)\b/i] },
    { id: 'mail-greeting', points: 5, title: 'Does not use your name', detail: 'A company you have an account with usually knows it.', soft: true,
      all: [/\b(?:dear|hello|hi|attention)\s+(?:valued |esteemed |our )?(?:customers?|users?|clients?|members?|account (?:holder|owner|user)|sir(?:\s*\/\s*|\s+or\s+|\s+)madam|beneficiary|friend|winner|e-?mail (?:user|owner)|subscriber)\b/i] },
  ];
  // From the score of the word table to points; see docs/WORDING.md for how often each step is wrong.
  const CONTACT = /<[a-z_ ]+>|\S@\S|(?:\d[\s().-]{0,2}){7,}|\b(?:whatsapp|telegram|signal)\b/i; // a link, address or number, or where one was taken out
  const LEARNED = [[4.5, 50], [3.5, 40], [2.5, 30], [2, 20], [1.5, 10]];
  // What honest news and newsletters touch on too; counts half when the rest reads honest.
  const TOPICS = new Set(['mail-fortune', 'mail-prize', 'mail-easy-money', 'mail-callback', 'mail-bank-change', 'mail-secrets', 'mail-police', 'mail-pills', 'mail-gift-cards', 'mail-threat', 'mail-mailbox']);
  const PAGE_SCAMS = { 'tech-support': 45, 'crypto-doubling': 60, 'gift-card-payment': 35 }; // from text_signals.js

  function wordingReasons(text) {
    const reasons = [];
    for (const { id, points, title, detail, soft = false, all } of WORDING) {
      const matches = all.map((pattern) => text.match(pattern));
      if (matches.every(Boolean)) reasons.push({ id, points, title, detail: `It says “${T.quote(matches.reduce((a, b) => (b[0].length > a[0].length ? b : a)))}”. ${detail}`, soft });
    }
    for (const { id, title, quote } of T.findScams(text)) {
      if (id === 'gift-card-payment' && reasons.some((reason) => reason.id === 'mail-gift-cards')) continue;
      reasons.push({ id, points: PAGE_SCAMS[id], title, detail: `It says “${quote}”.` });
    }
    return reasons;
  }

  const COMMON = new Set('the to and of a in you your is for this that we have with on it are be will as at by not or from if i my me was please our has can us an all so do no'.split(' '));
  function looksEnglish(text) {
    const all = text.toLowerCase().match(/\p{L}+/gu) ?? [];
    return all.length < 8 ? null : all.filter((word) => COMMON.has(word)).length / all.length >= 0.12;
  }

  // ───────────────────────── Links and attachments ─────────────────────────

  // Newsletter services send every click through themselves first, so the text of an honest
  // link often names another site than its address does.
  const CLICK_COUNTERS = new Set(('list-manage.com mailchimp.com mailchi.mp mandrillapp.com sendgrid.net sendgrid.com hubspotlinks.com hubspotemail.net hs-sites.com exct.net exacttarget.com awstrack.me rs6.net constantcontact.com ' +
    'createsend.com cmail19.com cmail20.com klclick.com klclick1.com klclick2.com klclick3.com klaviyomail.com sendibm1.com sendibm2.com sendibm3.com sendinblue.com brevo.com mailerlite.com mlsend.com customeriomail.com convertkit-mail.com ' +
    'substack.com beehiiv.com mailgun.org sparkpostmail.com mktoweb.com mkt.com activehosted.com emltrk.com mjt.lu getresponse.com').split(' '));

  function checkLinks(found, sender, lists) {
    const seen = new Map();
    for (const { href, text } of found) {
      const words = text.replace(/\s+/g, ' ').trim();
      const key = `${href}\n${H.domainInText(words) ?? ''}`;
      if (!seen.has(key)) seen.set(key, { href, text: words }); else seen.get(key).text ||= words;
    }
    const results = [];
    for (const link of [...seen.values()].slice(0, LIMITS.links)) {
      const result = H.analyzeLink({ href: link.href, rawHref: link.href, text: link.text, ...lists });
      if (!result.ok) continue; // mailto:, tel: and anchors inside the email
      const mismatch = result.reasons.find((reason) => reason.id === 'deceptive-text');
      const counter = CLICK_COUNTERS.has(result.registrable);
      const own = sender.host && result.registrable === H.registrableDomain(sender.host);
      if (mismatch) {
        const famous = mismatch.points >= 75;
        if (counter || (own && !famous)) {
          mismatch.points = famous ? 30 : 10;
          mismatch.detail += ' Newsletters often count clicks this way, so it may be harmless.';
          rescore(result);
        }
      }
      results.push(result);
    }
    return { links: results.sort((a, b) => b.score - a.score), skipped: Math.max(0, seen.size - LIMITS.links) };
  }
  function rescore(result) {
    result.reasons.sort((a, b) => b.points - a.points);
    result.score = Math.min(100, result.reasons.reduce((sum, reason) => sum + reason.points, 0));
    result.level = result.score >= H.THRESHOLDS.danger ? 'danger' : result.score >= H.THRESHOLDS.caution ? 'caution' : 'safe';
    result.label = H.LEVEL_LABELS[result.level];
  }

  const kindOf = (reason) => (reason ? `${reason.id}:${reason.kind ?? ''}` : '');
  const several = (count, one, many) => (count === 1 ? one : `${count} ${many}`);

  // ───────────────────────── The full check ─────────────────────────

  /**
   * @param {object} mail    { sender, replyTo, subject, text, html: string[], files, mails, proof, given }
   *                         or, for an open email, pages: [{ text, links, password }] and names: string[]
   *                         given: the sender comes from the email's own header or was typed in,
   *                         not read out of the pasted text
   */
  async function check(mail, lists = {}, depth = 0) {
    const { sender, replyTo = parseSender(''), subject = '', proof = null } = mail;
    const pages = mail.pages ?? (mail.html ?? []).map((html) => readHtml(html));
    const shown = pages.map((page) => page.text).join('\n') || mail.text || '';
    const all = `${subject}\n${shown}`.slice(0, LIMITS.text);
    const text = all.replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '').replace(/[\s\u00a0]+/g, ' ').trim();
    const reasons = senderReasons(sender, lists);
    const notes = [];

    // Addresses written as plain text count too, unless they are only the text of a link.
    const buttons = pages.flatMap((page) => page.links);
    const labels = buttons.slice(0, LIMITS.links).map((link) => link.text).join('\n');
    const written = linksInText(`${pages.length ? `${shown}\n` : ''}${mail.text ?? ''}`.slice(0, LIMITS.text)).filter(({ href }) => !labels.includes(href.replace(/^https?:\/\//i, '')));
    const { links, skipped } = checkLinks([...buttons, ...written], sender, lists);
    const risky = links.filter((link) => link.level !== 'safe');
    if (risky.length) {
      const [worst] = risky;
      const points = worst.level === 'danger' ? Math.min(90, worst.score) : 30;
      reasons.push({ id: 'mail-link', kind: kindOf(worst.reasons[0]), points,
        title: worst.level === 'danger' ? several(risky.filter((link) => link.level === 'danger').length, 'A link in it looks dangerous', 'links in it look dangerous') : several(risky.length, 'A link in it needs a second look', 'links in it need a second look'),
        detail: `${worst.text ? `“${worst.text.slice(0, 60)}” opens` : 'It opens'} ${worst.displayHost || worst.target.slice(0, 60)}. ${worst.reasons[0].title}.` });
    }
    if (skipped) notes.push(`This email has very many links. The first ${LIMITS.links} were checked.`);

    const files = await Promise.all([
      ...(mail.files ?? []).map(({ name, blob }) => F.checkFile(blob, { name, ...lists })),
      ...(mail.names ?? []).map((name) => F.checkDownload({ name, ...lists })),
      ...(mail.mails ?? []).map(async ({ name, raw }) => ({ ...(depth < 2 ? await checkSource(raw, lists, depth + 1) : { ok: false }), name })),
    ]);
    const opened = files.filter((file) => file.ok).map((file) => {
      const page = file.kind !== 'email' && /\.(?:x?html?|shtml|svg)$/i.test(file.name) && file.level === 'safe';
      return page ? F.addReason(file, { id: 'html-file', points: 30, title: 'A web page sent as a file', detail: 'Scammers attach pages to get past email filters. Do not open it or type a password into it.' }) : file;
    }).sort((a, b) => b.score - a.score);
    const unsafe = opened.filter((file) => file.level !== 'safe');
    if (unsafe.length) {
      const [worst] = unsafe;
      reasons.push({ id: 'mail-file', kind: kindOf(worst.reasons[0]), points: worst.level === 'danger' ? Math.min(90, worst.score) : 30,
        title: worst.level === 'danger' ? 'An attached file looks dangerous' : 'An attached file needs a second look', detail: `“${worst.name.slice(0, 80)}”: ${worst.reasons[0].title}.` });
    }
    if (opened.some((file) => file.reasons.some(({ id }) => id === 'zip-locked' || id === 'locked')) && /\b(?:password|passcode|pass|pw|code)\b[^.!?]{0,20}(?:\bis\b|:)\s*\S/i.test(text)) {
      reasons.push({ id: 'mail-locked', points: 35, title: 'Sends a locked file together with its password', detail: 'This keeps antivirus and email filters from looking inside.' });
    }

    if (pages.some((page) => page.password)) reasons.push({ id: 'mail-form', points: 60, title: 'Asks for a password inside the email', detail: 'What you type goes to whoever made it. Real services never do this.' });
    if ((all.match(/\p{L}[\u200b\u2060\ufeff]+(?=\p{L})/gu) ?? []).length >= 5) reasons.push({ id: 'mail-hidden', points: 25, title: 'Has invisible characters inside its words', detail: 'They hide words such as “password” from spam filters. You would not see them.' });

    if (replyTo.host && sender.host && H.registrableDomain(replyTo.host) !== H.registrableDomain(sender.host)) {
      const odd = senderReasons({ ...replyTo, name: '' }, lists).reduce((sum, reason) => sum + reason.points, 0) >= H.THRESHOLDS.caution;
      if (odd) reasons.push({ id: 'mail-reply', points: 40, title: 'Answers go to a suspicious address', detail: `If you reply, it goes to ${replyTo.address} instead of ${sender.host}.` });
      else if (isFreeMail(replyTo.host)) reasons.push({ id: 'mail-reply', points: 20, title: 'Answers go to a private mailbox', detail: `If you reply, it goes to ${replyTo.address} instead of ${sender.host}.` });
    }

    let proven = false;
    if (proof) {
      const failed = (result) => ['fail', 'permerror'].includes(result);
      if (failed(proof.dmarc)) reasons.push({ id: 'mail-forged', points: 45, title: 'The sender’s address may be forged', detail: `${proof.server} could not confirm that it came from ${sender.host || 'that address'}. This can also happen when an email is forwarded.` });
      else if (!proof.dmarc && failed(proof.spf) && proof.dkim !== 'pass') reasons.push({ id: 'mail-forged', points: 30, title: 'The sender’s address may be forged', detail: `${proof.server} says that this email did not come from a computer ${sender.host || 'the sender'} uses.` });
      proven = proof.dmarc === 'pass';
      if (proven) notes.push(`${proof.server} confirmed that it was sent from ${sender.host}. That does not mean the sender is honest.`);
    }

    // A company's own alerts sound like the fake ones. They are told apart by where they come
    // from and lead to. Plain pasted text does not show where its buttons lead.
    const company = sender.host ? CLAIMS.find((claim) => speaksFor(claim, sender.host)) : null;
    const leadsHome = Boolean(company) && pages.length > 0 && links.length > 0 && links.every((link) => link.tag === 'trusted' ? speaksFor(company, link.host) : !company.id && speaksFor(company, link.host));
    const trusted = !reasons.length && (leadsHome || (proven && Boolean(company ?? H.findDomain(sender.host, lists.allow))));
    const wording = wordingReasons(text).filter((reason) => !(reason.soft && trusted));
    const english = looksEnglish(text);
    const reads = english === false ? { score: 0, because: [] } : W.rate(text);
    if (reads.score < -1) for (const reason of wording) if (TOPICS.has(reason.id)) reason.points = Math.round(reason.points / 2);
    // The word table and the "soft" rules look at the same words, so together they stay below Danger.
    const soft = wording.reduce((sum, reason) => sum + (reason.soft ? reason.points : 0), 0);
    // "Please send me the money for the pizza": with nothing to click, call or open and no other sign, it takes more to warn.
    const least = wording.length || links.length || opened.length || CONTACT.test(text) ? 0 : 3.5;
    const points = LEARNED.find(([above]) => reads.score > above)?.[1] ?? 0;
    const learned = Math.min(reads.score > least ? points : Math.min(points, 20), 55 - soft);
    if (learned >= 10 && !trusted) {
      wording.push({ id: 'mail-reads', points: learned, title: 'Reads like known scam messages', detail: `Compared with thousands of real ones, on your device. What counted most: ${reads.because.map((phrase) => `“${phrase}”`).join(', ')}.` });
    }
    reasons.push(...wording);

    // For pasted emails without a sender: it talks as a company, but nothing in it leads there.
    if (!reasons.some((reason) => reason.id.startsWith('sender-')) && wording.some((reason) => ['mail-threat', 'mail-mailbox', 'mail-parcel', 'mail-refund'].includes(reason.id) || (reason.id === 'mail-reads' && reason.points >= 30)) && links.length) {
      const about = CLAIMS.find((claim) => !claim.word && claim.phrases.some((phrase) => phrase.length >= 5 && new RegExp(`\\b${phrase.replace(/\W/g, '\\W')}\\b`, 'i').test(text)));
      const leads = about && links.some((link) => speaksFor(about, link.host));
      if (about && !leads && !(sender.host && mail.given && speaksFor(about, sender.host))) {
        reasons.push({ id: 'mail-brand', points: 30, title: `Talks about ${about.name}, but no link goes there`, detail: `Its links open ${[...new Set(links.map((link) => link.registrable).filter(Boolean))].slice(0, 3).join(', ')}. The real address is ${about.domains[0]}.` });
      }
    }

    // What was left out. A clean result must not hide that.
    if (english === false) notes.push('The text does not look English, so its wording was not checked. Links, files and the sender were.');
    if (mail.names?.length) notes.push('The files were checked by name only. Drop one on “Check a file” to look inside.');
    if (!sender.host) notes.push('Nobite did not see who sent it. Add the sender’s address for a better check.');
    else if (!mail.given) notes.push('The sender was read from the text you pasted. Compare it with the address your mail program shows.');
    else if (!proven && !reasons.some((reason) => reason.id === 'mail-forged')) notes.push('An address can be forged, and nothing here proves this one is real.');
    if (!links.length && !opened.length && !sender.host && (text.length < 40 || english === false)) {
      return { ok: false, error: text.length < 40 ? 'That is too short to check. Paste the whole email, and add who sent it.' : 'Nobite found nothing it can check: no links, no sender, and text it cannot read. It only knows English scam wording.' };
    }

    reasons.sort((a, b) => b.points - a.points);
    const score = Math.min(100, reasons.reduce((sum, reason) => sum + reason.points, 0));
    const level = score >= H.THRESHOLDS.danger ? 'danger' : score >= H.THRESHOLDS.caution ? 'caution' : 'safe';
    return {
      ok: true, kind: 'email', name: subject || 'Email', subject, sender, replyTo: replyTo.address && replyTo.address.toLowerCase() !== sender.address.toLowerCase() ? replyTo : null,
      score, level, label: F.LABELS[level], reasons, notes, links, files: opened, summary: reasons[0]?.title ?? 'No warning signs noticed',
    };
  }

  function checkSource(raw, lists, depth = 0) {
    const mail = readSource(raw);
    const value = (name) => header(mail.headers, name);
    if (!value('from') && !value('subject') && !value('received')) return { ok: false, error: 'That does not look like a saved email. Save the email as an .eml file, or paste it instead.' };
    return check({
      ...mail, html: mail.html ? [mail.html] : [], subject: decodeWords(value('subject')), given: true,
      sender: parseSender(value('from') || value('sender') || value('return-path')), replyTo: parseSender(value('reply-to')), proof: value('authentication-results') ? readProof(mail.headers) : null,
    }, lists, depth);
  }

  const isEmailFile = (name) => /\.(?:eml|msg)$/i.test(String(name));

  async function checkEmailFile(blob, lists) {
    let bytes;
    try { bytes = new Uint8Array(await blob.slice(0, LIMITS.size).arrayBuffer()); } catch { return { ok: false, error: 'The file could not be read. It may have been moved, or removed by your antivirus.' }; }
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return { ok: false, error: 'Nobite cannot read Outlook’s own .msg files. Copy the email and paste it instead, or save it as an .eml file.' };
    return checkSource(latin(bytes).replace(/^(?:\xef\xbb\xbf)?\s*/, ''), lists);
  }

  const RAW = /^(?:(?:from|to|cc|subject|date|received|return-path|delivered-to|mime-version|message-id|reply-to|content-type|dkim-signature|authentication-results|received-spf|x-[\w-]+|arc-[\w-]+)[ \t]*:[^\n]*\n(?:[ \t]+[^\n]*\n)*){3}/i;

  /** @param {{ text: string, html?: string[], sender?: string }} input */
  async function checkPasted({ text = '', html = [], sender = '' }, lists) {
    const source = text.trimStart();
    const start = source.search(/^(?:Delivered-To|Received|Return-Path):/im);
    for (const raw of [source, start > 0 ? source.slice(start) : '']) {
      if (RAW.test(raw) && /^(?:received|message-id|mime-version|return-path|content-type):/im.test(raw.slice(0, 20_000))) return checkSource(latin(new TextEncoder().encode(raw)), lists);
    }
    // Forwarded emails and copies of a whole mail page name the sender in the text.
    const named = text.match(/^[ \t]*\*?(?:from|von|de|van|da)[ \t]*:\*?[ \t]*(.{0,200}@.{0,200})$/im)?.[1] ?? text.match(/^[^\n<>]{1,100}<[^\s<>@]+@[^\s<>@]+>[ \t]*$/m)?.[0] ?? '';
    const subject = text.match(/^[ \t]*\*?(?:subject|betreff)[ \t]*:\*?[ \t]*(.{1,300})$/im)?.[1] ?? '';
    const typed = parseSender(sender);
    if (sender.trim() && !typed.host) return { ok: false, error: 'The sender is not an email address. It should look like name@example.com.' };
    return check({ text, html, subject, sender: typed.host ? typed : parseSender(named), given: Boolean(typed.host) }, lists);
  }

  /** @param {{ sender: string, subject: string, page: { text: string, links: object[] }, names: string[] }} opened */
  const checkOpened = ({ sender, subject, page, names }, lists) => check({ sender: parseSender(sender), subject, pages: [page], names, given: true }, lists);

  root.email = Object.freeze({ checkEmailFile, checkPasted, checkOpened, isEmailFile, parseSender, readSource, readHtml, LIMITS });
})();
