// Unit tests for the pure modules. Run: node --test tests/unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const file = (path) => new URL(`../extension/${path}`, import.meta.url);
const read = (path) => readFileSync(file(path), 'utf8');

// Minimal in-memory chrome.storage for shared/storage.js.
const store = {};
globalThis.chrome = {
  storage: { local: {
    async get(keys) { return structuredClone(Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, store[k]]))); },
    async set(values) { Object.assign(store, structuredClone(values)); },
    async remove(key) { delete store[key]; },
  } },
};
for (const name of ['heuristics', 'storage', 'search_lists', 'text_signals']) require(file(`shared/${name}.js`).pathname);
const { heuristics: H, storage: S, textSignals: T, searchLists } = globalThis.Porchlight;

const score = (href, extra = {}) => H.analyzeLink({ href, rawHref: href, ...extra });
const ids = (result) => result.reasons.map((r) => r.id);

test('every entry of the safe test list gives the documented verdict', () => {
  for (const { check, href, text, level, reasons, tag } of JSON.parse(readFileSync(new URL('safe-links.json', import.meta.url)))) {
    const result = score(href, { text });
    assert.equal(result.level, level, `${check}: ${result.score} ${ids(result)}`);
    for (const id of reasons) assert.ok(ids(result).includes(id), `${check}: missing ${id}, got ${ids(result)}`);
    if (tag) assert.equal(result.tag, tag, check);
  }
});

test('docs: the test table and store summary match the code', () => {
  const doc = (name) => readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8');
  const links = JSON.parse(readFileSync(new URL('safe-links.json', import.meta.url)));
  for (const { check, href, text, level } of links) {
    const row = `| ${check} | \`${text ? `[${text}](${href})` : href}\` | ${level[0].toUpperCase()}${level.slice(1)} |`;
    assert.ok(doc('TESTING.md').includes(row), `docs/TESTING.md should contain: ${row}`);
  }
  assert.ok(doc('LIMITATIONS.md').includes(JSON.parse(read('manifest.json').replace(/^\s*\/\/.*$/gm, '')).description));
});

test('ordinary addresses are not flagged', () => {
  const clean = `https://en.wikipedia.org/wiki/URL https://stackoverflow.com/q/1 https://meta.stackoverflow.com/ https://meta.wikimedia.org/
    https://roblox.fandom.com/wiki/A https://team.com https://stream.com https://steamdb.info/ https://discord.js.org/ https://discordjs.guide/
    https://www.bbc.co.uk/news https://www.amazon.co.jp/ https://www.google.com.br/ https://abc.xyz/ https://gitlab.com/ https://nodejs.org/en/download
    https://xn--mnchen-3ya.de/ https://xn--e1afmkfd.xn--p1ai/ https://login.microsoftonline.com/common/oauth2 http://192.168.1.1/setup.exe
    http://localhost:3000/a.zip https://github.com/torvalds/linux/archive/refs/heads/master.zip https://mail.web.de/ https://www.applebees.com/
    https://www.steamcleaning.com https://pineapple.com https://metamask.io https://www.epicgames.com/store https://goggles.com https://snapple.com
    https://accounts.google.com/signin?continue=https%3A%2F%2Fmail.google.com%2F https://s3.us-east-1.amazonaws.com/bucket/page.html
    https://news.ycombinator.com/item?id=1 https://docs.python.org/3/library/zipfile.html https://minecraft.net https://www.apple.com/shop`;
  for (const href of clean.split(/\s+/)) {
    const result = score(href);
    assert.equal(result.level, 'safe', `${href}: ${result.score} ${ids(result)}`);
  }
});

test('link text that names a file or library is not treated as an address', () => {
  for (const text of ['README.md', 'socket.io', 'ASP.NET', 'Node.js', 'v1.2.3', 'System.in', 'index.html', 'support@paypal.com', 'Read more at example.com today'])
    assert.equal(H.domainInText(text), null, text);
  assert.equal(H.domainInText('HTTPS://WWW.PayPal.com/x'), 'paypal.com');
  assert.equal(H.domainInText('paypal.com'), 'paypal.com');
  assert.equal(H.domainInText('discord.gg/abc'), 'discord.gg');
});

test('a brand cannot vouch for content that strangers publish on its hosts', () => {
  assert.equal(score('https://sites.google.com/view/x').tag, 'unknown');
  assert.equal(score('https://cdn.discordapp.com/attachments/1/2/x.exe').level, 'caution');
  assert.equal(score('https://login.github.io/').tag, 'unknown');
  assert.equal(score('https://google.xyz/').level, 'danger', 'only listed Google suffixes are official');
});

test('user lists: block, allow, most specific wins, unwrapped target counts', () => {
  const lists = { allow: ['paypa1.example', 'docs.blocked.example'], block: ['blocked.example'] };
  assert.equal(score('https://paypa1.example/', lists).tag, 'allowed');
  assert.equal(score('https://a.blocked.example/', lists).tag, 'blocked');
  assert.equal(score('https://docs.blocked.example/', lists).tag, 'allowed');
  assert.equal(score('https://www.google.com/url?q=https://blocked.example/', lists).tag, 'blocked');
  assert.equal(score('https://notblocked.example/', lists).tag, 'unknown');
  assert.equal(score('https://fine.example/', { ratings: { 'fine.example': 2 } }).level, 'caution');
  assert.equal(score('https://fine.example/', { ratings: { 'fine.example': 5 } }).level, 'safe');
});

test('same-site links skip host checks but not disguised downloads', () => {
  assert.equal(score('https://paypa1.example/next', { pageHost: 'www.paypa1.example' }).level, 'safe');
  assert.equal(score('https://x.example/a.pdf.exe', { pageHost: 'x.example' }).level, 'danger');
});

test("a platform's own shortener is not a warning on that platform", () => {
  assert.equal(score('https://t.co/abc', { pageHost: 'x.com', text: 'nytimes.com/story' }).level, 'safe');
  assert.equal(score('https://t.co/abc', { pageHost: 'forum.example' }).level, 'caution');
});

test('domain helpers', () => {
  assert.equal(H.registrableDomain('a.b.example.co.uk'), 'example.co.uk');
  assert.equal(H.registrableDomain('evil.github.io'), 'evil.github.io');
  assert.equal(H.registrableDomain('mail.web.de'), 'web.de');
  assert.equal(H.normalizeDomain(' https://WWW.Example.com/path '), 'example.com');
  assert.equal(H.normalizeDomain('*.münchen.de'), 'xn--mnchen-3ya.de');
  for (const bad of ['', 'two words', 'http://', 'javascript:alert(1)//', null, '__proto__']) assert.equal(H.normalizeDomain(bad), null, String(bad));
  assert.equal(H.toUnicodeHost('xn--80ak6aa92e.com'), 'аррӏе.com');
  assert.equal(H.toUnicodeHost('xn--fiqs8s.example'), '中国.example');
  assert.equal(H.toUnicodeHost('xn--\u0000'), 'xn--\u0000');
  assert.equal(H.editDistance('mircosoft', 'microsoft'), 1);
  assert.equal(H.defang('https://a.b.example/x.y'), 'hxxps://a[.]b[.]example/x.y');
});

test('pasted input: bare domain, Markdown and HTML links', () => {
  assert.deepEqual(H.parsePastedLink('paypal.com'), { href: 'https://paypal.com', text: '' });
  assert.deepEqual(H.parsePastedLink('[paypal.com](https://x.example/)'), { href: 'https://x.example/', text: 'paypal.com' });
  assert.deepEqual(H.parsePastedLink('<a class="b" href="https://x.example/?a=1&amp;b=2"><b>paypal.com</b></a>'), { href: 'https://x.example/?a=1&b=2', text: 'paypal.com' });
  assert.equal(score('javascript:alert(1)').level, 'danger');
  assert.equal(score('mailto:a@b.example').ok, false);
  assert.equal(score('not a url').ok, false);
});

test('privacy rules: valid, unique, and in step with the code', () => {
  const rules = JSON.parse(read('rules/privacy_rules.json'));
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
  const strip = (rule) => rule.action.redirect.transform.queryTransform.removeParams;
  assert.deepEqual(strip(rules[0]), H.TRACKING_PARAMS);
  // Chrome applies only the top-priority redirect rule, even when it changes
  // nothing, so each site rule must repeat the whole general list.
  const siteRules = rules.filter((r) => r.action.type === 'redirect' && r.id !== 1);
  assert.ok(siteRules.length >= 5);
  for (const rule of siteRules) {
    assert.ok(rule.priority > rules[0].priority && rule.condition.requestDomains?.length, `rule ${rule.id}`);
    for (const name of H.TRACKING_PARAMS) assert.ok(strip(rule).includes(name), `rule ${rule.id} lacks ${name}`);
  }
  for (const rule of rules.filter((r) => r.action.type === 'block')) {
    assert.ok(rule.id >= 1000, `block rule ${rule.id} would be counted as a cleaned address`);
    assert.equal(rule.condition.domainType, 'thirdParty');
  }
});

test('manifest: every file exists, permissions are the documented minimum', () => {
  const manifest = JSON.parse(read('manifest.json').replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(manifest.permissions.toSorted(), ['alarms', 'declarativeNetRequestFeedback', 'declarativeNetRequestWithHostAccess', 'storage']);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.ok(manifest.description.length <= 132, 'the Web Store limit is 132 characters');
  const files = [manifest.background.service_worker, manifest.action.default_popup, ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap((c) => [...c.js, ...(c.css ?? [])]), 'warning/warning.html'];
  for (const path of files) assert.ok(read(path).length, path);
});

test('no remote code, and only deep_scan.js talks to the network', () => {
  for (const dir of ['background', 'content', 'popup', 'shared', 'warning']) {
    for (const name of readdirSync(file(dir))) {
      const code = read(`${dir}/${name}`);
      assert.doesNotMatch(code, /\beval\(|new Function|innerHTML|insertAdjacentHTML|document\.write/, `${dir}/${name}`);
      assert.doesNotMatch(code, /<script[^>]+src="https?:/, `${dir}/${name}`);
      if (name !== 'deep_scan.js') assert.doesNotMatch(code.replace('fetch(chrome.runtime.getURL(', ''), /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/, `${dir}/${name}`);
    }
  }
});

test('search lists: normalised, and the stylesheet covers every ad selector', () => {
  for (const domain of searchLists.CONTENT_FARMS) assert.equal(H.normalizeDomain(domain), domain);
  const css = read('content/search_cleaner.css');
  for (const engine of searchLists.ENGINES) assert.ok(css.split(engine.adBlocks).length >= 3, `${engine.name}: css needs hide and dim rules for ${engine.adBlocks}`);
  const google = searchLists.ENGINES.find((e) => e.id === 'google');
  assert.ok(google.host('www.google.co.uk', H));
  assert.ok(!google.host('www.google.evil.example', H));
});

test('storage: hostile or damaged input falls back to safe values', () => {
  const settings = S.cleanSettings({ paused: 'yes', ads: 'explode', shields: { links: false, extra: true }, __proto__: { polluted: 1 }, junk: 1 });
  assert.equal(settings.paused, false);
  assert.equal(settings.ads, 'dim');
  assert.deepEqual(settings.shields, { links: false, privacy: true, search: true, trust: true });
  assert.ok(!('junk' in settings));
  assert.deepEqual(S.cleanLists({ allow: ['a.example', 'b.example', 5, 'bad domain'], block: ['B.example'] }), { allow: ['a.example'], block: ['b.example'], pausedSites: [] });
  const notes = S.cleanNotes(JSON.parse('{"__proto__":{"rating":5},"a.example":{"rating":9,"note":" hi "},"b.example":{}}'));
  assert.deepEqual(Object.keys(notes), ['a.example']);
  assert.equal(notes['a.example'].rating, 0);
  assert.equal({}.rating, undefined);
});

test('storage: allow and block exclude each other; backup round-trips without the key', async () => {
  await S.addToList('allow', 'https://www.one.example/x');
  await S.addToList('block', 'one.example');
  await S.addToList('block', 'two.example');
  await S.setNote('three.example', { rating: 4, note: 'Good shop' });
  await S.updateSettings((s) => { s.ads = 'hide'; });
  await S.setVirusTotalKey('a'.repeat(64));
  await assert.rejects(S.setVirusTotalKey('short'), /64 characters/);
  assert.deepEqual((await S.load()).lists, { allow: [], block: ['one.example', 'two.example'], pausedSites: [] });

  const backup = JSON.stringify(await S.exportBackup());
  assert.doesNotMatch(backup, /a{64}|virusTotal/);
  const snapshot = JSON.stringify(S.contentConfig(await S.load(), 'x.example'));
  assert.doesNotMatch(snapshot, /Good shop|a{64}/, 'pages must not receive notes or the key');

  for (const key of Object.keys(store)) delete store[key];
  await S.addToList('allow', 'two.example');
  assert.deepEqual(await S.importBackup(backup), { allow: 0, block: 2, pausedSites: 0, notes: 1 });
  const restored = await S.load();
  assert.deepEqual(restored.lists, { allow: [], block: ['one.example', 'two.example'], pausedSites: [] });
  assert.equal(restored.settings.ads, 'hide');
  assert.equal(restored.notes['three.example'].note, 'Good shop');
  await assert.rejects(S.importBackup('{}'), /not a Porchlight backup/);
  await assert.rejects(S.importBackup('nope'), /not valid JSON/);
});

test('counters: concurrent updates are not lost, "today" resets on a new day', async () => {
  delete store.stats;
  await Promise.all(Array.from({ length: 20 }, () => S.addStats({ linksChecked: 1, bogus: 5, threatsWarned: -3 })));
  let stats = await S.getStats();
  assert.equal(stats.today.linksChecked, 20);
  assert.equal(stats.total.threatsWarned, 0);
  store.stats.day = '2000-01-01';
  stats = await S.getStats();
  assert.equal(stats.today.linksChecked, 0);
  assert.equal(stats.total.linksChecked, 20);
});

test('urgency wording', () => {
  const kinds = (text) => T.findUrgency(text).map((u) => u.id);
  assert.deepEqual(kinds('Only 1 left! 14 people viewing this right now'), ['scarcity', 'viewers']);
  assert.deepEqual(kinds('Hurry! Someone from Austin, Texas just bought this. 38 sold in the last 24 hours'), ['purchases', 'deadline']);
  assert.deepEqual(kinds('Offer ends in 10 minutes'), ['deadline']);
  assert.deepEqual(kinds('Only 3 of us went. The people looking at the painting left. Orders ship in 2 days.'), []);
});

test('scam wording needs the whole pattern, not one word', () => {
  const found = (text, options) => T.findScams(text, options).map((s) => s.id);
  assert.deepEqual(found('WARNING: your computer has been infected. Call Microsoft at 1-800-555-0100'), ['tech-support']);
  assert.deepEqual(found('My computer has been infected before. How do I clean it?'), []);
  assert.deepEqual(found('Send 0.5 BTC and get 1 BTC back'), ['crypto-doubling']);
  assert.deepEqual(found('You must pay the fee using Apple gift cards'), ['gift-card-payment']);
  assert.deepEqual(found('Enter your 12-word recovery phrase', { hasInput: true }), ['recovery-phrase']);
  assert.deepEqual(found('Enter your 12-word recovery phrase'), []);
});

test('countdown parsing', () => {
  assert.equal(T.parseRemaining('00:14:59'), 899);
  assert.equal(T.parseRemaining('02\nHours\n14\nMin\n33\nSec'), 8073);
  assert.equal(T.parseRemaining('14m59s'), 899);
  assert.equal(T.parseRemaining('Ends in 1d 2h 3m 4s'), 93784);
  assert.equal(T.parseRemaining('09 : 30'), 570);
  for (const other of ['10:30 am', 'Posted 5 minutes ago', '2024-01-01', '', 'x'.repeat(200)]) assert.equal(T.parseRemaining(other), null, other);
});

test('low-signal copy: repetition is flagged, normal prose is not', () => {
  const stuffed = 'Looking for the best cheap laptop? Our best cheap laptop list ranks every best cheap laptop so your best cheap laptop search ends here. '.repeat(14);
  assert.match(T.findLowSignalCopy(stuffed).detail, /best cheap laptop/);
  const prose = read('shared/heuristics.js').match(/\/\*\*[\s\S]*?\*\//g).join(' ').repeat(1) + read('background/deep_scan.js').match(/\/\*\*[\s\S]*?\*\//g).join(' ');
  assert.equal(T.findLowSignalCopy(prose), null);
  assert.equal(T.findLowSignalCopy('best cheap laptop '.repeat(20)), null, 'too short to judge');
});

test('pop-ups: marketing may be hidden; paywalls, logins, consent and checkout never', () => {
  const hide = (text, extra = {}) => T.isMarketingOverlay({ text, hasEmailField: true, ...extra });
  for (const text of ['Join our newsletter! Get 10% off your first order. By signing up you consent to receive emails.', 'Subscribe for updates and deals', 'Save 15% today with our mailing list'])
    assert.ok(hide(text), text);
  for (const text of [
    'Subscribe to continue reading this newsletter', 'You have 2 free articles left. Join our newsletter', 'Already a subscriber? Newsletter', 'Log in to get our newsletter',
    'Create a free account to read more. Get 10% off', 'Subscribe now for $4/month and get 50% off', 'We use cookies. Subscribe to our newsletter', 'Are you over 21? Join our mailing list',
    'Verify you are human newsletter', 'Your cart: get 10% off', 'Sign up to read full stories in our newsletter', 'Hello there', ''])
    assert.ok(!hide(text), text);
  assert.ok(!hide('Join our newsletter', { hasPasswordField: true }));
  assert.ok(!hide('Join our newsletter', { hasSensitiveField: true }));
  assert.ok(!hide('Join our newsletter', { hasEmailField: false }), 'one weak match without an email field is not enough');
});
