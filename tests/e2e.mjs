/**
 * End-to-end test: loads the real extension in Chromium.
 *
 *   node tests/e2e.mjs        (needs Playwright; optional for users)
 *
 * Starts one browser per section and runs the sections side by side. To run a
 * single section or test: SECTION=links or ONLY="part of the test name".
 * To test another browser, such as Edge: BROWSER=/path/to/msedge.
 *
 * All hostnames are mapped to a local server, so nothing reaches the internet
 * and no real site, search engine or VirusTotal account is involved. The search
 * pages are fixtures modelled on known markup, not live results.
 */
import assert from 'node:assert/strict';
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { handler as demo } from './serve.mjs';

const SECTIONS = ['setup', 'links', 'demo links', 'files', 'mail', 'privacy', 'search', 'pages', 'overlays', 'popup'];
if (!process.env.SECTION && !process.env.ONLY) {
  const runs = await Promise.all(SECTIONS.map((section) => new Promise((done) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SECTION: section }, stdio: ['ignore', 'pipe', 'inherit'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.on('close', (code) => { console.log(`── ${section}\n${output.trimEnd()}`); done(code); });
  })));
  process.exit(runs.some(Boolean) ? 1 : 0);
}

const { chromium } = createRequire(import.meta.url)('playwright');
const extension = process.env.EXTENSION_DIR ?? fileURLToPath(new URL('../extension', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'nobite-'));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

// ───────────────────────── Fake internet ─────────────────────────

const seen = [];
/** Requests the browser makes for itself, such as Edge's own block lists. */
const BROWSER_OWN = /^(accounts\.google\.com\/ListAccounts|[\w.-]+\.(microsoft|msn|msedge)\.(com|net)\/|www\.bing\.com\/(api|bloomfilterfiles)\/)/;
const vt = { mode: 'found', calls: [] };
const SEARCH = {
  'www.google.com': (q) => `<div id="rcnt"><div id="center_col"><div id="taw"><div id="tads"><div data-text-ad><a href="https://www.google.com/aclk?x=1"><h3>Ad: Buy now</h3></a></div></div></div>
    <div id="search"><div id="rso">
      ${[['https://en.wikipedia.org/wiki/URL', 'Wikipedia'], ['https://support.google.com/x', 'Google help'], ['https://codegrepper.com/a', 'Copied answer'],
        ['https://spam.example/a', 'Spam page'], ['https://paypa1.example/', 'PayPal login']].map(([u, t]) => `<div class="MjjYud"><div class="g"><div class="yuRUbf"><a href="${u}"><h3>${t}</h3></a></div><p>Snippet for ${t}.</p></div></div>`).join('')}
    </div></div></div></div>`,
  'www.bing.com': () => `<div id="b_content"><ol id="b_results"><li class="b_ad"><h2><a href="https://www.bing.com/aclick?x">Ad</a></h2></li>
      <li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&u=a1${Buffer.from('https://spam.example/b').toString('base64url')}">Spam via Bing</a></h2><p>Snippet</p></li>
      <li class="b_algo"><h2><a href="https://github.com/x">GitHub</a></h2><p>Snippet</p></li></ol></div>`,
  'duckduckgo.com': () => `<div data-testid="mainline"><ol class="react-results--main"><li><article data-testid="ad"><h2><a data-testid="result-title-a" href="https://duckduckgo.com/y.js?ad">Ad</a></h2></article></li></ol></div>
      <script>setTimeout(() => { document.querySelector('ol').insertAdjacentHTML('beforeend', '<li><article data-testid="result"><h2><a data-testid="result-title-a" href="https://spam.example/c">Late spam</a></h2><p>Snippet</p></article></li>'); }, 400);</script>`,
};

function internet(request, response) {
  const host = request.headers.host.replace(/:\d+$/, '');
  const url = new URL(request.url, `http://${request.headers.host}`);
  seen.push(host + request.url);
  const html = (body, headers = {}) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers }); response.end(`<!DOCTYPE html><html lang="en"><title>${host}</title><body>${body}`); };
  if (host === 'localhost') return demo(request, response);
  if (host === 'www.virustotal.com') {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      vt.calls.push({ method: request.method, path: url.pathname, key: request.headers['x-apikey'], body });
      const reply = (status, data) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(data)); };
      if (request.method === 'POST') return reply(200, { data: { id: 'analysis' } });
      if (vt.mode === 'found') return reply(200, { data: { attributes: { last_analysis_date: 1700000000, last_analysis_stats: { malicious: 7, suspicious: 1, harmless: 60, undetected: 22 },
        popular_threat_classification: { suggested_threat_label: 'trojan.dummy/test' }, last_analysis_results: { A: { category: 'malicious', result: 'phishing' }, B: { category: 'malicious', result: 'malicious' }, C: { category: 'harmless', result: 'clean' } } } } });
      reply({ not_found: 404, bad_key: 401, rate_limited: 429 }[vt.mode], {});
    });
    return;
  }
  if (url.pathname.startsWith('/get/')) { // a download called whatever follows /get/
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${url.pathname.slice(5)}"` });
    return response.end('dummy, cannot run');
  }
  if (SEARCH[host]) return html(SEARCH[host](url.searchParams.get('q')));
  if (host === 'csp.example') return html('<a id="l" href="https://bit.ly/x">x</a>', { 'content-security-policy': "default-src 'none'; style-src 'none'" });
  if (host === 'frame.example') return html('<a id="l" href="https://paypa1.example/">in a frame</a>');
  if (host === 'app.example') return html(`<iframe src="https://frame.example/" width="400" height="200"></iframe>
      <script src="https://www.google-analytics.com/a.js"></script><script src="https://www.googletagmanager.com/b.js"></script><script src="https://cdn.app.example/ok.js"></script>`);
  if (host === 'mail.google.com') return html(GMAIL);
  if (host === 'outlook.live.com') return html(OUTLOOK);
  html(`<h1>${host}</h1>`);
}

// Page code as two maintained libraries describe it: gmail.js and InboxSDK (2026 layout).
const GMAIL = `<div id="list">Inbox</div><div role="main" id="view"></div><script>
  document.title = 'Inbox (2) - me@gmail.com - Gmail';
  const message = ({ name, address, body, file }) => '<div class="adn ads" data-message-id="#msg-f:' + Math.random().toString().slice(2) + '"><table><tr class="acZ"><td class="gF"><h3 class="iw"><span class="qu"><span class="gD" email="' + address + '" name="' + name + '">' + name + '</span></span></h3></td></tr><tr><td><div class="hb">to <span email="me@gmail.com" name="me">me</span></div></td></tr></table><div class="ii gt"><div class="a3s aiL">' + body + '</div></div>'
    + (file ? '<div class="hq gt"><div class="aQH"><span class="aZo" download_url="application/octet-stream:' + encodeURIComponent(file) + ':https://mail.google.com/x"><span class="aV3">' + file + '</span></span></div></div>' : '') + '</div>';
  window.show = (subject, ...messages) => { document.getElementById('view').innerHTML = subject ? '<div class="ha"><h2 class="hP">' + subject + '</h2></div>' + messages.map(message).join('') : ''; };
</script>`;
// Outlook's page code could not be confirmed as well; this follows its accessible labels.
const OUTLOOK = `<div role="main" id="view"></div><script>
  window.show = (subject, name, address, body) => { document.getElementById('view').innerHTML = '<div role="heading" aria-level="2" title="' + subject + '">' + subject + '</div><div><div><span aria-label="From: ' + name + '"><span>' + name + '&lt;' + address + '&gt;</span></span><div aria-label="To: me">me&lt;me@outlook.com&gt;</div></div><div role="document" aria-label="Message body" id="UniqueMessageBody">' + body + '</div></div>'; };
</script>`;

execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=test', '-keyout', join(work, 'k'), '-out', join(work, 'c')], { stdio: 'ignore' });
const plain = createHttp(internet).listen(0, '127.0.0.1');
const secure = createHttps({ key: readFileSync(join(work, 'k')), cert: readFileSync(join(work, 'c')) }, internet).listen(0, '127.0.0.1');
await Promise.all([plain, secure].map((server) => server.listening || new Promise((done) => server.once('listening', done))));

// ───────────────────────── Browser ─────────────────────────

const context = await chromium.launchPersistentContext(join(work, 'profile'), {
  ...(process.env.BROWSER ? { executablePath: process.env.BROWSER } : { channel: 'chromium' }), headless: true, viewport: { width: 1100, height: 800 }, deviceScaleFactor: shots ? 2 : 1, colorScheme: 'light',
  args: ['--no-proxy-server', '--ignore-certificate-errors', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
    `--host-resolver-rules=MAP *:443 127.0.0.1:${secure.address().port}, MAP *:80 127.0.0.1:${plain.address().port}`],
});
context.setDefaultTimeout(6000);
const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
const id = new URL(worker.url()).host;
const anchor = await context.newPage(); // stays open, because Edge quits with its last tab
const base = 'http://localhost';
const problems = [];
context.on('page', (page) => {
  page.on('pageerror', (error) => problems.push(`${page.url()}: ${error}`));
  page.on('console', (message) => { if (message.type() === 'error' && message.location().url.startsWith('chrome-extension:')) problems.push(`${page.url()}: ${message.text()} (${message.location().url})`); });
});

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(check, what, timeout = 6000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(60);
  }
}

/** Closed shadow roots are invisible to page scripts, so read them over the debugger. */
async function shadow(page) {
  const cdp = await context.newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const roots = [];
  const walk = (node) => { for (const s of node.shadowRoots ?? []) if (s.shadowRootType === 'closed') roots.push(s); for (const c of [...node.children ?? [], ...node.shadowRoots ?? []]) walk(c); };
  walk(root);
  const text = (node) => (node.nodeName === '#text' ? node.nodeValue : (node.children ?? []).map(text).join(' '));
  const find = (node, match) => (match(node) ? node : (node.children ?? []).map((c) => find(c, match)).find(Boolean));
  const buttons = (label) => roots.map((r) => find(r, (n) => n.nodeName === 'BUTTON' && !n.attributes.includes('disabled') && text(n).trim().startsWith(label))).filter(Boolean);
  return {
    text: roots.map(text).join('\n').replace(/[ \t]+/g, ' '),
    count: roots.length,
    has: (label, nth = 0) => buttons(label).length > nth,
    async click(label, nth = 0) {
      const hits = buttons(label);
      await cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId: hits[nth].nodeId });
      const { model } = await cdp.send('DOM.getBoxModel', { nodeId: hits[nth].nodeId });
      const [x1, y1, , , x3, y3] = model.content;
      await page.mouse.click((x1 + x3) / 2, (y1 + y3) / 2);
    },
  };
}
/** Clicks a button inside our interface as soon as it is there. */
async function press(page, label, nth = 0) {
  await until(async () => (await shadow(page)).has(label, nth), `“${label}” button`);
  await (await shadow(page)).click(label, nth);
}
const shadowText = async (page) => (await shadow(page)).text;
const storage = (key) => worker.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
const setSettings = (change) => worker.evaluate(async (c) => { await Nobite.storage.updateSettings((s) => { const { shields, ...rest } = c; Object.assign(s, rest); Object.assign(s.shields, shields); }); await applying; }, change);
const shot = (page, name, options) => (shots ? page.screenshot({ path: join(shots, `${name}.png`), ...options }) : null);

async function open(url) { const page = await context.newPage(); await page.goto(url); await sleep(150); return page; }
async function popup(url, hash = '') {
  // Opening the real toolbar popup is not scriptable in headless mode, so load
  // the same page in a tab and tell it which tab it belongs to.
  const page = await context.newPage();
  await page.setViewportSize({ width: 380, height: 600 });
  if (url) {
    await page.addInitScript((target) => {
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.getCurrent = async () => undefined;
      chrome.tabs.query = async (q) => (q.active ? (await query({})).filter((t) => t.url === target) : query(q));
    }, url);
  }
  await page.goto(`chrome-extension://${id}/popup/popup.html${hash}`);
  await page.waitForSelector('#counters tr', { state: 'attached' });
  return page;
}

let passed = 0;
let section = 'setup';
async function test(name, body) {
  if (process.env.ONLY ? !name.includes(process.env.ONLY) : section !== process.env.SECTION) return;
  try { await body(); passed++; console.log(`ok   ${name}`); }
  catch (error) { process.exitCode = 1; console.log(`FAIL ${name}\n     ${error.stack.split('\n').slice(0, 9).join('\n     ')}`); }
  for (const page of context.pages()) if (page !== anchor) await page.close();
}

// ───────────────────────── Module 1 ─────────────────────────

const rulesOn = () => worker.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets().then((r) => r.length > 0));
const welcomeTab = () => context.pages().find((page) => page.url().endsWith('/welcome/welcome.html'));

await test('nothing runs before the user agrees, and declining keeps it off', async () => {
  await until(welcomeTab, 'welcome page after installation');
  const welcome = welcomeTab();
  await welcome.waitForSelector('#agree:visible');
  assert.match(await welcome.innerText('main'), /Sends\s+Nothing, unless you use the optional Deep Scan/);
  await shot(welcome, 'welcome');

  const quiet = async (when) => {
    seen.length = 0;
    const page = await open('https://app.example/?utm_source=dummy');
    await until(() => seen.some((s) => s.startsWith('www.google-analytics.com')), `tracker untouched ${when}`);
    assert.ok(page.url().includes('utm_source'), 'the address is left alone');
    await page.goto(base);
    await page.hover('a[href="https://paypa1.example/signin"]');
    await sleep(700);
    assert.equal((await shadow(page)).count, 0, 'no badge');
    await page.close();
    assert.equal(await rulesOn(), false);
    assert.equal(await storage('stats'), undefined, 'nothing is counted');
  };
  await quiet('before an answer');
  await welcome.click('#decline');
  assert.match(await welcome.innerText('#status'), /stays off/);
  await quiet('after “Not now”');

  // Neither a backup nor a page can answer for the user.
  await worker.evaluate(() => Nobite.storage.importBackup(JSON.stringify({ app: 'nobite', consent: { version: 1 }, settings: { paused: false, consent: { version: 1 } } })));
  assert.equal(await storage('consent'), undefined);
  assert.equal(await rulesOn(), false);

  const dash = await popup('');
  assert.ok(await dash.isVisible('#open-setup') && !(await dash.isVisible('main')) && !(await dash.isVisible('.master')));
  await shot(dash, 'popup-setup');
});

await test('agreeing turns everything on, once', async () => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/welcome/welcome.html`);
  const waiting = await popup('');
  await page.click('#agree');
  await until(async () => /Nobite is on/.test(await page.innerText('#status')), 'confirmation');
  assert.equal(await rulesOn(), true);
  assert.ok(!(await page.isVisible('#choice')) && await waiting.isVisible('main') && !(await waiting.isVisible('#setup')));
  const shop = await open('https://shop.example/?utm_source=dummy');
  assert.equal(shop.url(), 'https://shop.example/');
  // Changed data practices ask again: an older agreement no longer counts.
  await worker.evaluate(async () => { await chrome.storage.local.set({ consent: { version: 1, date: '2026-01-01' } }); await scheduleApply(); });
  assert.equal(await rulesOn(), false);
  await page.reload();
  await page.waitForSelector('#agree:visible');
  assert.match(await page.innerText('#lead'), /now checks the emails you open too/);
});

// Every other test starts after setup.
if (process.env.SECTION !== 'setup') await until(welcomeTab, 'welcome page'); // the first section closed it already
await worker.evaluate(async () => { await Nobite.storage.agree(); await scheduleApply(); });
await until(rulesOn, 'startup');
await welcomeTab()?.close();
section = 'links';

await test('hover badge shows verdict and real domain, only after pointing', async () => {
  const page = await open(base);
  assert.doesNotMatch(await shadowText(page), /Danger \d/, 'no badge before pointing');
  await page.hover('a[href="https://paypa1.example/signin"]');
  await until(async () => /Danger 75\s+paypa1\.example/.test(await shadowText(page)), 'danger badge');
  await shot(page, 'badge-danger', { clip: { x: 0, y: 180, width: 900, height: 260 } });
  await page.hover('a[href="https://bit.ly/__nobite__dummy__"]');
  await until(async () => /Caution 35\s+bit\.ly/.test(await shadowText(page)), 'caution badge');
  await page.hover('a[href="https://support.google.com/"]');
  await until(async () => /Safe\s+support\.google\.com\s+Official Google domain/.test(await shadowText(page)), 'safe badge');
  await page.mouse.move(5, 5);
});

section = 'demo links';
await test('every demo link: safe ones navigate, risky ones never reach the network', async () => {
  const links = JSON.parse(readFileSync(new URL('safe-links.json', import.meta.url), 'utf8'));
  const page = await open(base);
  for (const [index, { check, href, level }] of links.entries()) {
    // Compare with this link's own host: Chromium also makes requests of its own.
    const reached = () => seen.some((s) => s.startsWith(new URL(href).hostname + new URL(href).pathname));
    await page.goto(base); // also clears a dialog left by the previous link
    await page.waitForSelector('table a');
    await sleep(60);
    seen.length = 0;
    await page.locator('table a').nth(index).click();
    if (level === 'safe') await until(reached, `${check} to open`);
    else if (level === 'danger') await page.waitForURL(/chrome-extension:.*warning\.html/);
    else {
      await until(async () => /Nobite paused this link/.test(await shadowText(page)), `${check} dialog`);
      assert.equal(page.url(), `${base}/`);
    }
    if (level !== 'safe') assert.ok(!reached(), `${check}: the address was requested`);
  }
});

section = 'links';
await test('dangerous links on a page are pointed out by themselves', async () => {
  const page = await open(base);
  await until(async () => /Danger:\s+\d+ links on this page look dangerous/.test(await shadowText(page)), 'the note');
  const marked = () => page.evaluate(() => [...document.links].filter((link) => link.style.outlineStyle === 'dashed').map((link) => link.href));
  const links = await marked();
  assert.ok(links.includes('https://paypa1.example/signin') && !links.includes('https://support.google.com/') && !links.includes('https://bit.ly/__nobite__dummy__'), links.join());
  await page.mouse.click(120, 800 - 32); // unfold the note
  await until(async () => (await shadow(page)).has('Show'), 'the list');
  await shot(page, 'page-links');
  await page.evaluate(() => { document.body.style.marginTop = '4000px'; });
  await press(page, 'Show');
  await until(() => page.evaluate(() => scrollY > 1000), 'scrolling to the link');
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<a href="https://arnazon-login.example/">late</a>'); scrollBy(0, 200); });
  await until(async () => (await marked()).includes('https://arnazon-login.example/'), 'a link added later');
  // Allowing the site, or switching links off, takes the marks away.
  await setSettings({ shields: { links: false } });
  await until(async () => !(await marked()).length, 'no marks');
  await until(async () => !/on this page look/.test(await shadowText(page)), 'no note');
  await setSettings({ shields: { links: true } });
  await until(async () => (await marked()).length >= links.length, 'marks again');
  const plain = await open('https://plain.example/');
  await sleep(900);
  assert.equal((await shadow(plain)).count, 0, 'nothing is added to a page without them');
});

await test('caution dialog: Go Back, Inspect and Open Anyway', async () => {
  const page = await open(base);
  const link = 'a[href="https://bit.ly/__nobite__dummy__"]';
  await page.click(link);
  await until(async () => /Go Back Safely/.test(await shadowText(page)), 'dialog');
  await press(page, 'Inspect Only');
  await until(async () => /Nothing was opened or requested/.test(await shadowText(page)), 'inspector');
  await shot(page, 'dialog-caution');
  await press(page, 'Go Back Safely');
  await until(async () => !/Go Back Safely/.test(await shadowText(page)), 'dialog to close');
  assert.equal(page.url(), `${base}/`);
  await page.click(link);
  await until(async () => /Open Anyway/.test(await shadowText(page)), 'dialog again');
  await press(page, 'Open Anyway');
  await page.waitForURL('https://bit.ly/__nobite__dummy__');
});

await test('danger page: contents, Inspect, Go Back, Open Anyway, and a clean history', async () => {
  const page = await open(base);
  await page.click('a[href="https://dummy-destination.example/"]');
  await page.waitForURL(/warning\.html/);
  await page.waitForSelector('.pl-verdict');
  const body = await page.innerText('main');
  for (const text of ['This link looks dangerous', '75 / 100 risk', 'https://www.paypal.com/activity', 'dummy-destination.example', 'Link text shows a different site']) assert.ok(body.includes(text), text);
  assert.doesNotMatch(page.url(), /paypal|dummy-destination/, 'the risky address stays out of the URL and history');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'back');
  await shot(page, 'warning-danger', { fullPage: true });
  await page.click('#inspect');
  assert.match(await page.innerText('#details'), /Owner domain/);
  await page.click('#back');
  await page.waitForURL(`${base}/`);

  await page.click('a[href="https://dummy-destination.example/"]');
  await page.waitForURL(/warning\.html/);
  await page.click('#open');
  await page.waitForURL('https://dummy-destination.example/');
  await page.goBack();
  await page.waitForURL(`${base}/`);
});

await test('new-tab clicks and frames open the warning in its own tab; Go Back closes it', async () => {
  const page = await open(base);
  let [warning] = await Promise.all([context.waitForEvent('page'), page.click('a[href="https://paypa1.example/signin"]', { modifiers: ['Control'] })]);
  await warning.waitForURL(/warning\.html/);
  await warning.waitForSelector('#back:visible');
  await Promise.all([warning.waitForEvent('close'), warning.click('#back')]);
  [warning] = await Promise.all([context.waitForEvent('page'), page.click('a[href="https://paypa1.example/signin"]', { button: 'middle' })]);
  await warning.waitForURL(/warning\.html/);
  await warning.close();

  const app = await open('https://app.example/');
  [warning] = await Promise.all([context.waitForEvent('page'), app.frameLocator('iframe').locator('#l').click()]);
  await warning.waitForURL(/warning\.html/);
  assert.equal(app.url(), 'https://app.example/');
});

await test('a double-click cannot confirm the warning it triggers', async () => {
  const page = await open(base);
  await page.click('a[href="https://bit.ly/__nobite__dummy__"]');
  await until(async () => /Open Anyway/.test(await shadowText(page)), 'dialog');
  assert.ok(!(await shadow(page)).has('Open Anyway') && (await shadow(page)).has('Go Back Safely'), 'only the safe choice is ready at once');
  await until(async () => (await shadow(page)).has('Open Anyway'), 'button to become available');
});

await test('works under a strict page CSP, and catches an address swapped during the click', async () => {
  const page = await open('https://csp.example/');
  await page.click('#l');
  await until(async () => /Nobite paused this link/.test(await shadowText(page)), 'dialog under CSP');
  const swap = await open(`${base}/swap.html`);
  seen.length = 0;
  await swap.click('#swap');
  await swap.waitForURL(/warning\.html/);
  assert.ok(!seen.some((s) => s.startsWith('paypa1')));
});

await test('page scripts cannot read storage, press the buttons or reach the extension', async () => {
  const page = await open(base);
  await page.click('a[href="https://bit.ly/__nobite__dummy__"]');
  await until(async () => /Open Anyway/.test(await shadowText(page)), 'dialog');
  assert.equal(await page.evaluate(() => [...document.documentElement.children].filter((e) => e.shadowRoot).length), 0);
  assert.equal(await page.evaluate(() => globalThis.Nobite), undefined);
  assert.equal(await page.evaluate(async (u) => { try { await fetch(u); return 'readable'; } catch { return 'refused'; } }, `chrome-extension://${id}/manifest.json`), 'refused');
  // Content scripts run beside the page; storage must be closed to them too.
  const cdp = await context.newCDPSession(page);
  const worlds = [];
  cdp.on('Runtime.executionContextCreated', ({ context: c }) => worlds.push(c));
  await cdp.send('Runtime.enable');
  const world = await until(() => worlds.find((w) => w.origin.startsWith('chrome-extension:')), 'content-script world');
  const { result } = await cdp.send('Runtime.evaluate', { contextId: world.id, awaitPromise: true, returnByValue: true, expression: "chrome.storage.local.get(null).then(() => 'readable', (e) => 'refused: ' + e.message)" });
  assert.match(result.value, /^refused/);
});

// ───────────────────────── Module 2 ─────────────────────────
section = 'files';

/** Saves downloads under their own name. Playwright replaces it with a random one. */
async function keepNames() {
  const folder = mkdtempSync(join(work, 'downloads-'));
  const cdp = await context.newCDPSession(anchor);
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  return folder;
}
const recent = () => worker.evaluate(async () => ((await chrome.storage.session.get('downloads')).downloads ?? []).map(({ result }) => [result.name, result.level]));
const filePage = () => context.pages().find((page) => page.url().includes('/files/files.html#'));
async function fetchFile(address) {
  const page = await open('https://plain.example/');
  await page.evaluate((href) => { location.href = href; }, address);
  await sleep(300);
}

await test('every download gets a result by itself: a note when clean, a window when not', async () => {
  const folder = await keepNames();
  seen.length = 0;
  await fetchFile('https://plain.example/get/notes.txt');
  await until(async () => (await recent()).length === 1, 'first check');
  const clean = await until(async () => { for (const page of context.pages()) { const text = await shadowText(page); if (/No warning signs/.test(text)) { await shot(page, 'download-clean'); return text; } } }, 'note about a clean download');
  assert.match(clean, /No warning signs in the name or source of notes\.txt ?\. The contents were not checked/);
  assert.equal(filePage(), undefined, 'a clean file does not open a window');
  await fetchFile('https://plain.example/get/tool.zip');
  await until(async () => (await recent()).length === 2, 'second check');
  assert.deepEqual(await recent(), [['tool.zip', 'caution'], ['notes.txt', 'safe']]);
  const first = await until(filePage, 'window for a cautious result');
  await first.waitForSelector('.pl-dangers');
  assert.match(await first.innerText('#report'), /Caution[\s\S]*If it is harmful, it could[\s\S]*Hide a harmful file inside[\s\S]*Why Nobite warns you/);
  assert.match(await first.innerText('#others'), /notes\.txt\s+No warning signs/);
  await shot(first, 'file-caution', { fullPage: true });

  const dash = await popup('');
  assert.match(await dash.innerText('#download-list'), /tool\.zip\s+Caution\s+notes\.txt\s+No warning signs/);
  await shot(dash, 'popup-downloads');
  await fetchFile('https://paypa1.example/get/notes2.txt');
  const page = await until(filePage, 'file page');
  await until(async () => await page.innerText('h1') === 'This file looks dangerous', 'the open window shows the newest warning');
  assert.equal(context.pages().filter((open) => open.url().includes('/files/files.html#')).length, 1, 'one window, not one per file');
  assert.match(await page.innerText('#report'), /paypa1\.example[\s\S]*Came from a suspicious address/);
  assert.match(await page.innerText('#lead'), /has not looked inside/);
  await shot(page, 'file-download', { fullPage: true });
  assert.ok(existsSync(join(folder, 'notes2.txt')));
  await page.click('#delete');
  await until(async () => /Deleted/.test(await page.innerText('#status')), 'deletion');
  assert.ok(!existsSync(join(folder, 'notes2.txt')) && existsSync(join(folder, 'notes.txt')), 'only that file is gone');
  assert.equal((await storage('stats')).total.filesChecked, 3);
  // Chromium itself asks Google for signed-in accounts now and then.
  assert.deepEqual(seen.filter((address) => !/^(plain|paypa1)\.example/.test(address) && !BROWSER_OWN.test(address)), [], 'checking sends nothing');
});

await test('a disguised download is caught, then its contents are checked when dropped', async () => {
  await keepNames();
  await fetchFile('https://plain.example/get/photo.jpg.scr');
  const page = await until(filePage, 'file page');
  await page.waitForSelector('.pl-reasons');
  assert.match(await page.innerText('#report'), /Disguised as a \.jpg file/);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(['dummy, cannot run'], 'photo.jpg.scr'));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await until(async () => /Checked on your device/.test(await page.innerText('#lead')), 'full check');
  assert.match(await page.innerText('#report'), /plain\.example/, 'the source is still known');
  assert.ok(await page.isVisible('#delete'));
});

await test('switching file checks off, pausing, or allowing a site is respected', async () => {
  await keepNames();
  const before = await recent();
  await setSettings({ shields: { files: false } });
  await fetchFile('https://plain.example/get/a.pdf.exe');
  await setSettings({ shields: { files: true }, paused: true });
  await fetchFile('https://plain.example/get/b.pdf.exe');
  await setSettings({ paused: false });
  await worker.evaluate(() => Nobite.storage.addToList('pausedSites', 'plain.example'));
  await fetchFile('https://plain.example/get/c.pdf.exe');
  await sleep(500);
  assert.deepEqual(await recent(), before);
  assert.equal(filePage(), undefined);
  await worker.evaluate(() => Nobite.storage.removeFromList('pausedSites', 'plain.example'));
});

await test('Check a file: verdicts, hidden characters, and Deep Scan by fingerprint only', async () => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/files/files.html`);
  const pick = async (name, content) => {
    await page.setInputFiles('#picker', { name, mimeType: '', buffer: Buffer.from(content) });
    await until(async () => (await page.title()).includes(name.replace(/[\u202a-\u202e]/g, '\ufffd')), `verdict for ${name}`);
    return page.innerText('#report');
  };
  await shot(page, 'file-page');
  seen.length = 0;
  vt.calls.length = 0;
  assert.match(await pick('letter.pdf', '%PDF-1.7'), /^No warning signs[\s\S]*not proof that the file is safe/);
  assert.match(await pick('invoice.pdf', 'MZ dummy'), /^Danger[\s\S]*A program pretending to be a \.pdf file/);
  await shot(page, 'file-danger', { fullPage: true });
  assert.match(await pick('photo\u202egpj.exe', 'MZ dummy'), /photo\ufffdgpj\.exe[\s\S]*text-direction trick/);
  assert.match(await pick('<img src=x>.txt', 'x'), /<img src=x>\.txt/);
  assert.equal(await page.isVisible('#actions'), false, 'nothing to delete for a picked file');
  assert.deepEqual(seen.filter((address) => !BROWSER_OWN.test(address)), [], 'nothing is sent');

  await page.waitForSelector('.ds-controls button:enabled');
  await page.click('.ds-controls button');
  await page.fill('.ds-key input', 'ab'.repeat(32));
  await page.click('.ds-key button');
  await until(async () => /8 of 90 scanners flag this file[\s\S]*They call it: trojan\.dummy\/test, phishing\n/.test(await page.innerText('.ds-output')), 'result');
  assert.deepEqual(vt.calls.map(({ method, path, body }) => [method, path, body]), [['GET', '/api/v3/files/2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881', '']], 'only the SHA-256 of “x”');
  vt.mode = 'not_found';
  await page.click('.ds-controls button');
  await until(async () => /never seen this exact file/.test(await page.innerText('.ds-output')), 'unknown file');
  assert.equal(await page.locator('text=Submit for a new scan').count(), 0, 'files are never submitted');
  vt.mode = 'found';
  await worker.evaluate(() => Nobite.storage.setVirusTotalKey(''));
});

await test('Check an email: pasted with its hidden links, saved with its files, and nothing leaves', async () => {
  const dash = await popup('');
  const [page] = await Promise.all([context.waitForEvent('page'), dash.click('#check-email')]);
  await page.waitForSelector('#mail-text');
  assert.match(page.url(), /\/email\/email\.html$/);
  await shot(page, 'email-page', { fullPage: true });
  seen.length = 0;
  vt.calls.length = 0;
  const title = (wanted) => until(async () => (await page.innerText('#headline')) === wanted, wanted);

  // Pasting is enough. The visible text is harmless; only the HTML shows where the link goes.
  await page.evaluate(() => {
    const box = document.getElementById('mail-text'), data = new DataTransfer();
    data.setData('text/plain', 'Hello, your statement is ready. View it here: https://www.paypal.com/');
    data.setData('text/html', '<p>Hello, your statement is ready. View it here: <a href="https://paypa1.example/x">https://www.paypal.com/</a></p><img src="https://plain.example/pixel.gif">');
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    box.value = data.getData('text/plain');
  });
  await title('This email looks dangerous');
  assert.match(await page.innerText('#report'), /Danger[\s\S]*What to do\nDo not click its links[\s\S]*A link in it looks dangerous[\s\S]*Links in it \(1\)\nDanger\nhttps:\/\/paypa1\.example\/x/);

  await page.fill('#mail-text', 'Are we still on for lunch tomorrow? Let me know if that works for you!');
  await page.fill('#mail-from', 'PayPal <desk88@gmail.com>');
  await page.press('#mail-from', 'Enter');
  await until(async () => /uses a free mailbox/.test(await page.innerText('#report')), 'the sender');
  await page.fill('#mail-from', 'Tom <tom@bakery.example>');
  await page.press('#mail-from', 'Enter');
  await title('No warning signs in this email');
  assert.match(await page.innerText('#report'), /not proof that the email is honest/);

  const file = (name, content) => page.setInputFiles('#mail-file', { name, mimeType: '', buffer: Buffer.from(content) });
  await file('saved.eml', 'From: "PayPal Support" <desk88@gmail.com>\r\nReply-To: refunds <x@mailer.example>\r\nSubject: <img src=x onerror=alert(1)> Your account has been limited\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/html\r\n\r\n<p>Dear customer, verify your account within 24 hours.</p><img src="https://plain.example/pixel.gif"><script src="https://plain.example/x.js"></script><a href="https://plain.example/go">Verify</a>\r\n--b\r\nContent-Type: application/pdf; name="Invoice.pdf.exe"\r\nContent-Disposition: attachment\r\n\r\nMZ dummy\r\n--b--\r\n');
  await title('This email looks dangerous');
  const report = await page.innerText('#report');
  assert.match(report, /<img src=x onerror=alert\(1\)> Your account/);
  assert.match(report, /Answers go to\s+refunds x@mailer\.example/);
  assert.match(report, /Links in it \(1\)\nNothing odd by itself\nhttps:\/\/plain\.example\/go\nShown as “Verify”/);
  assert.match(report, /Files in it \(1\)\nDanger\nInvoice\.pdf\.exe/);
  await shot(page, 'email-danger', { fullPage: true });
  await file('note.eml', 'just text');
  await title('Nobite could not check that');
  assert.equal(await page.isVisible('#report'), false);

  // The same saved email dropped on “Check a file”.
  const files = await context.newPage();
  await files.goto(`chrome-extension://${id}/files/files.html`);
  await files.setInputFiles('#picker', { name: 'saved.eml', mimeType: '', buffer: Buffer.from('From: "PayPal" <x@gmail.com>\nSubject: Hi\n\nHello') });
  await until(async () => (await files.innerText('#headline')) === 'This email looks dangerous', 'the email report');
  assert.deepEqual(seen.filter((address) => !BROWSER_OWN.test(address)), [], 'no pictures are loaded and nothing is sent');
  assert.deepEqual(vt.calls, []);
});

section = 'privacy';

section = 'mail';

const PHISH = { name: 'PayPal Support', address: 'desk88@gmail.com', body: '<p>Dear customer, your account has been limited. Verify it within 24 hours.</p><a href="https://paypa1.example/x">https://www.paypal.com/</a>', file: 'Statement.pdf.exe' };
const LUNCH = { name: 'Tom', address: 'tom@bakery.example', body: '<p>Hello, are we still on for lunch tomorrow at noon?</p>' };

await test('Gmail: an opened email is checked by itself, and a risky one opens a card', async () => {
  await setSettings({ mailResults: 'all', shields: { mail: true } });
  const page = await open('https://mail.google.com/mail/u/0/');
  seen.length = 0;
  await sleep(900);
  assert.equal((await shadow(page)).count, 0, 'quiet on the list of emails');

  await page.evaluate((mail) => show('Your account has been limited', mail), PHISH);
  await until(async () => /This email looks dangerous/.test(await shadowText(page)), 'the card');
  const card = await shadowText(page);
  assert.match(card, /From\s+PayPal Support\s+desk88@\s*gmail\.com/);
  assert.match(card, /What to do[\s\S]*free mailbox[\s\S]*Links in it \(1\)\s+Danger\s+[\s\S]*paypa1\.example[\s\S]*Files in it \(1\)\s+Danger\s+Statement\.pdf\.exe/);
  assert.doesNotMatch(card, /on this page look/, 'one message about it, not two');
  await until(() => page.evaluate(() => document.querySelector('.a3s a').style.outlineStyle === 'dashed'), 'the marked link');
  await shot(page, 'gmail-danger');

  await press(page, 'Less');
  await until(async () => !/What to do/.test(await shadowText(page)), 'the small card');
  await press(page, 'Close');
  await until(async () => !/looks dangerous/.test(await shadowText(page)), 'closing');
  await page.evaluate((mail) => show('Your account has been limited', mail), PHISH);
  await sleep(1300);
  assert.doesNotMatch(await shadowText(page), /This email looks dangerous/, 'closed stays closed');

  await page.evaluate((mail) => show('Lunch', mail), LUNCH);
  await until(async () => /No warning signs\s+in this email/.test(await shadowText(page)), 'the note for a clean email');
  await shot(page, 'gmail-clean');
  // A conversation: your own reply is left out, and the worst message keeps the card.
  await page.evaluate(([a, b, c]) => show('Re: Refund', a, b, c), [LUNCH, { ...PHISH, name: 'Tax Office', file: '' }, { name: 'me', address: 'me@gmail.com', body: PHISH.body }]);
  await until(async () => /This email looks dangerous[\s\S]*Tax Office/.test(await shadowText(page)), 'the card for the conversation');
  await page.evaluate(() => show(''));
  await until(async () => !/looks dangerous/.test(await shadowText(page)), 'nothing left once the email is closed');
  await page.evaluate((mail) => show('Mine', mail), { name: 'me', address: 'me@gmail.com', body: PHISH.body });
  await sleep(1300);
  assert.doesNotMatch(await shadowText(page), /This email looks/);
  assert.deepEqual(seen.filter((entry) => !BROWSER_OWN.test(entry)), [], 'nothing was requested');
  await until(async () => (await storage('stats'))?.total.mailsChecked >= 3, 'the counter');
});

await test('Outlook on the web, and the switches for emails', async () => {
  const page = await open('https://outlook.live.com/mail/0/');
  const phish = () => page.evaluate((mail) => show('Your account has been limited', mail.name, mail.address, mail.body), PHISH);
  await phish();
  await until(async () => /This email looks dangerous[\s\S]*desk88@\s*gmail\.com[\s\S]*free mailbox/.test(await shadowText(page)), 'the card');
  assert.match(await shadowText(page), /Subject\s+Your account has been limited/);

  await setSettings({ shields: { mail: false } });
  await until(async () => !/This email looks/.test(await shadowText(page)), 'switched off');
  await until(async () => /link on this page looks dangerous/.test(await shadowText(page)), 'the link itself is still pointed out');
  await setSettings({ mailResults: 'danger', shields: { mail: true } });
  await page.evaluate((mail) => show('Lunch', mail.name, mail.address, mail.body), LUNCH);
  await sleep(1300);
  assert.doesNotMatch(await shadowText(page), /No warning signs/);
  await setSettings({ mailResults: 'all' });
});

await test('emails are left alone until the user agrees to it', async () => {
  await worker.evaluate(async () => { await chrome.storage.local.set({ consent: { version: 2, date: '2026-01-01' } }); await scheduleApply(); });
  const page = await open('https://mail.google.com/mail/u/0/');
  await page.evaluate((mail) => show('Your account has been limited', mail), PHISH);
  await sleep(1300);
  assert.equal((await shadow(page)).count, 0);
  const welcome = await context.newPage();
  await welcome.goto(`chrome-extension://${id}/welcome/welcome.html`);
  await welcome.waitForSelector('#agree:visible');
  assert.match(await welcome.innerText('#lead'), /now checks the emails you open too/);
  await shot(welcome, 'welcome-again');
  await welcome.uncheck('#mail');
  await welcome.click('#agree');
  await until(async () => /link on this page looks dangerous/.test(await shadowText(page)), 'links are checked');
  assert.doesNotMatch(await shadowText(page), /This email looks/, 'agreed, but without emails');
  await welcome.check('#mail');
  await until(async () => /This email looks dangerous/.test(await shadowText(page)), 'emails as well');
});

section = 'privacy';

await test('tracking parameters are stripped before the request; others are kept', async () => {
  const page = await context.newPage();
  const cases = [
    ['https://shop.example/a?utm_source=x&id=7&fbclid=1&gclid=2', 'https://shop.example/a?id=7'],
    ['https://www.youtube.com/watch?v=abc&si=track&t=30&utm_medium=x', 'https://www.youtube.com/watch?v=abc&t=30'],
    ['https://www.youtube.com/watch?v=abc&utm_medium=x', 'https://www.youtube.com/watch?v=abc'],
    ['https://shop.example/a?si=keep&s=2&t=3', 'https://shop.example/a?si=keep&s=2&t=3'],
    ['https://shop.example/a?q=1%202&b=', 'https://shop.example/a?q=1%202&b='],
  ];
  for (const [from, to] of cases) { seen.length = 0; await page.goto(from); assert.equal(page.url(), to); assert.ok(!seen.some((s) => /utm_|fbclid|gclid|si=track/.test(s)), seen.join()); }
});

await test('trackers are blocked, first-party scripts load, popup shows the site summary', async () => {
  seen.length = 0;
  const page = await open('https://app.example/?utm_source=dummy');
  await until(() => seen.some((s) => s.startsWith('cdn.app.example')), 'first-party script');
  assert.ok(!seen.some((s) => /google-analytics|googletagmanager/.test(s)));
  // Chromium may record requests made while a page is still opening without a tab,
  // so the per-page list is checked with requests made after that.
  const settled = await open('https://settled.example/?utm_source=dummy');
  await settled.evaluate(() => Promise.all(['www.google-analytics.com/a.js', 'www.googletagmanager.com/b.js'].map((path) => new Promise((done) => {
    document.head.append(Object.assign(document.createElement('script'), { src: `https://${path}`, onload: done, onerror: done }));
  }))));
  assert.ok(!seen.some((s) => /google-analytics|googletagmanager/.test(s)));
  const dash = await popup(settled.url());
  await until(async () => /2 tracker requests blocked on this page/.test(await dash.innerText('#site')), 'site summary');
  assert.match(await dash.innerText('#site'), /1 address cleaned/);
  await dash.click('#site-trackers summary');
  assert.match(await dash.innerText('#tracker-list'), /google-analytics\.com\s*1/);
  await until(async () => (await storage('stats')).today.trackersBlocked >= 2, 'counter');
  await shot(dash, 'popup-dashboard', { fullPage: true });
});

await test('pausing one site lifts every rule there, and resuming restores them', async () => {
  const page = await open('https://app.example/');
  const dash = await popup(page.url());
  seen.length = 0;
  await dash.click('#site-pause');
  await until(() => seen.some((s) => s.startsWith('www.google-analytics.com')), 'tracker allowed on the very first reload');
  await page.goto('https://app.example/?utm_source=dummy');
  assert.match(page.url(), /utm_source/);
  await until(async () => (await dash.innerText('#site-pause')).includes('Resume'), 'button label');
  await dash.click('#site-pause');
  await until(async () => !(await storage('lists')).pausedSites.length, 'resumed');
  await sleep(500);
  seen.length = 0;
  await page.goto('https://app.example/?utm_source=dummy');
  await until(() => seen.some((s) => s.startsWith('cdn.app.example')), 'page scripts');
  assert.ok(!page.url().includes('utm_') && !seen.some((s) => s.startsWith('www.google-analytics.com')));
});

await test('a paused site is exempt from its first request, and stays so when other settings change', async () => {
  const setPaused = (method) => worker.evaluate(async (m) => { await Nobite.storage[m]('pausedSites', 'app.example'); await scheduleApply(); }, method);
  const allowed = (path) => seen.some((s) => s.startsWith(`www.google-analytics.com/${path}`));
  await setPaused('addToList');
  const page = await context.newPage();
  for (let load = 1; load <= 15; load++) { // the race this guards against lost about one load in four
    seen.length = 0;
    await page.goto('https://app.example/');
    await until(() => allowed('a.js'), `first tracker on load ${load}`, 1000);
  }
  await worker.evaluate(async () => { await Nobite.storage.setNote('other.example', { rating: 3 }); await scheduleApply(); });
  await page.evaluate(() => { document.head.append(Object.assign(document.createElement('script'), { src: 'https://www.google-analytics.com/late.js' })); });
  await until(() => allowed('late.js'), 'tracker on the page that was already open');
  await setPaused('removeFromList');
  assert.deepEqual(await worker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules()), []);
});

await test('master pause turns off links, rules and badge; resuming needs no reload', async () => {
  const page = await open(base);
  await setSettings({ paused: true });
  assert.deepEqual(await worker.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets()), []);
  assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), 'off');
  await page.click('a[href="https://paypa1.example/signin"]');
  await page.waitForURL('https://paypa1.example/signin');
  await page.goto(base);
  await setSettings({ paused: false });
  await sleep(150);
  await page.click('a[href="https://paypa1.example/signin"]');
  await page.waitForURL(/warning\.html/);
});

// ───────────────────────── Module 3 + tags ─────────────────────────
section = 'search';

await test('Google: ads dimmed, copycat dimmed, tags, one-click block, undo, chips', async () => {
  const page = await open('https://www.google.com/search?q=test');
  const result = (host) => page.locator('.MjjYud', { has: page.locator(`a[href*="${host}"]`) });
  await until(async () => (await shadow(page)).count === 6, 'five rows and one bar');
  const text = await shadowText(page);
  for (const label of ['Trusted Brand', 'Unknown', 'Caution', 'Forums & Reddit', 'Official Docs', 'on the copycat list']) assert.ok(text.includes(label), label);
  const opacity = (selector) => page.locator(selector).first().evaluate((e) => getComputedStyle(e).opacity);
  await until(async () => await opacity('#tads') === '0.35', 'ads dimmed');
  assert.equal(await result('codegrepper').getAttribute('data-nobite-result'), 'dim');
  await shot(page, 'search-google');

  await press(page, 'Block this domain', 3);
  await until(async () => !(await result('spam.example').isVisible()), 'blocked result to disappear');
  assert.deepEqual((await storage('lists')).block, ['spam.example']);
  assert.match(await shadowText(page), /Blocked spam\.example\./);
  await press(page, 'Undo');
  await until(() => result('spam.example').isVisible(), 'undo');

  await setSettings({ ads: 'hide' });
  await until(async () => !(await page.locator('#tads').isVisible()), 'ads hidden');
  await press(page, 'Show');
  await until(() => page.locator('#tads').isVisible(), 'ads revealed');

  await press(page, 'Forums & Reddit');
  await page.waitForURL(/site%3Areddit\.com/);
  await until(async () => /Clear Custom Filters/.test(await shadowText(page)), 'clear button');
  await press(page, 'Clear Custom Filters');
  await page.waitForURL((url) => url.searchParams.get('q') === 'test');
  await setSettings({ ads: 'dim' });
});

await test('Bing redirects and DuckDuckGo late results are matched to the real domain', async () => {
  await worker.evaluate(() => Nobite.storage.addToList('block', 'spam.example'));
  const bing = await open('https://www.bing.com/search?q=test');
  await until(async () => !(await bing.getByText('Spam via Bing').isVisible()), 'Bing result hidden');
  assert.ok(await bing.getByText('GitHub').isVisible());
  const duck = await open('https://duckduckgo.com/?q=test');
  await until(() => duck.locator('[data-nobite-result="hide"]').count(), 'late DuckDuckGo result hidden');
  await until(async () => await duck.locator('article[data-testid="ad"]').evaluate((e) => getComputedStyle(e).opacity) === '0.35', 'ad dimmed');
  await worker.evaluate(() => Nobite.storage.removeFromList('block', 'spam.example'));
});

await test('search cleanup switches off live and leaves the page as it was', async () => {
  await setSettings({ shields: { links: false } }); // its note about a dangerous result would stay
  const page = await open('https://www.google.com/search?q=test');
  await until(async () => (await shadow(page)).count === 6, 'rows');
  await setSettings({ shields: { search: false } });
  await until(async () => (await shadow(page)).count === 0, 'rows removed');
  assert.equal(await page.locator('[data-nobite-result]').count(), 0);
  assert.equal(await page.locator('#tads').evaluate((e) => getComputedStyle(e).opacity), '1');
  await setSettings({ shields: { search: true, links: true } });
});

// ───────────────────────── Modules 4 and 5 ─────────────────────────
section = 'pages';

await test('pressure page: urgency quoted, restarting countdown caught', async () => {
  const page = await open(`${base}/pressure.html`);
  await until(async () => /Only 1 left/.test(await shadowText(page)), 'urgency signal', 8000);
  assert.match(await shadowText(page), /Heuristic Signal/);
  await until(async () => /Countdown restarted while you were here/.test(await shadowText(page)), 'restart signal', 30000);
  await page.mouse.click(60, 780);
  await sleep(200);
  await shot(page, 'page-signals');
});

await test('evergreen countdown: silent at first, reported once its deadline moves', async () => {
  const page = await open(`${base}/evergreen.html`);
  await sleep(4500);
  assert.doesNotMatch(await shadowText(page), /starts over/);
  // Pretend the first visit was five minutes ago.
  await worker.evaluate(async () => { const { timers } = await chrome.storage.session.get('timers'); for (const k in timers) timers[k] -= 300_000; await chrome.storage.session.set({ timers }); });
  await page.reload();
  await until(async () => /Countdown starts over on each visit/.test(await shadowText(page)), 'evergreen signal', 9000);
});

await test('stuffed copy and support-scam wording are flagged; a plain page is not', async () => {
  const stuffed = await open(`${base}/stuffed.html`);
  await until(async () => /Repeats one phrase/.test(await shadowText(stuffed)), 'copy signal');
  const alert = await open(`${base}/alert.html`);
  await until(async () => /fake virus or support alert/.test(await shadowText(alert)), 'scam signal');
  const calm = await open('https://example.com/');
  await sleep(3500);
  assert.equal((await shadow(calm)).count, 0);
});

section = 'overlays';
await test('newsletter pop-up: untouched by default, hidden on request, restorable', async () => {
  let page = await open(`${base}/newsletter.html`);
  await sleep(3500);
  assert.ok(await page.isVisible('#box'), 'the option is off by default');
  await setSettings({ hidePopups: true });
  page = await open(`${base}/newsletter.html`);
  await page.waitForSelector('#box', { state: 'attached' });
  await until(async () => !(await page.isVisible('#box')) && !(await page.isVisible('#backdrop')), 'pop-up and backdrop hidden', 9000);
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).overflowY), 'hidden');
  await press(page, 'Show it');
  await until(() => page.isVisible('#box'), 'pop-up restored');
  await sleep(3000);
  assert.ok(await page.isVisible('#box'), 'stays once the user asked for it');
});

await test('paywall, login and cookie boxes are never hidden', async () => {
  const pages = await Promise.all(['paywall', 'login', 'cookies'].map((name) => open(`${base}/${name}.html`)));
  await sleep(7000);
  for (const page of pages) assert.ok(await page.isVisible('#box') && await page.isVisible('#backdrop'), page.url());
  await setSettings({ hidePopups: false });
});

section = 'popup';
await test('popup scanner: same verdict as the page, Markdown and copied links', async () => {
  const dash = await popup('');
  for (const { check, href, text, level } of JSON.parse(readFileSync(new URL('safe-links.json', import.meta.url), 'utf8'))) {
    await dash.fill('#scan-input', text ? `[${text}](${href})` : href);
    await dash.press('#scan-input', 'Enter');
    assert.equal((await dash.innerText('#scan-result .pl-level')).toLowerCase(), level, check);
  }
  // A link copied from an email carries its real address only in the HTML flavour.
  for (const nonsense of ['asdf', 'hello world', '123']) {
    await dash.fill('#scan-input', nonsense);
    await dash.press('#scan-input', 'Enter');
    assert.match(await dash.innerText('#scan-result'), /^That is not a web address/, nonsense);
  }
  await dash.fill('#scan-input', '');
  await dash.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'https://www.paypal.com/');
    data.setData('text/html', '<a href="https://dummy-destination.example/">https://www.paypal.com/</a>');
    document.getElementById('scan-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  assert.equal(await dash.inputValue('#scan-input'), 'https://dummy-destination.example/');
  assert.equal(await dash.innerText('#scan-result .pl-level'), 'Danger');
  await shot(dash, 'popup-scan', { fullPage: true });
});

await test('lists, notes, export and import through the interface', async () => {
  const dash = await popup('');
  await dash.click('#tab-lists');
  await dash.fill('#list-domain', 'https://www.friend.example/path');
  await dash.click('button[value="allow"]');
  await until(async () => /friend\.example/.test(await dash.innerText('#allow-list')), 'allowed domain');
  await dash.fill('#list-domain', 'not a domain');
  await dash.click('button[value="block"]');
  await until(async () => /Enter a domain/.test(await dash.innerText('#list-problem')), 'validation message');
  await dash.fill('#list-domain', 'meh.example');
  await dash.click('button[value="note"]');
  await dash.check('[name="rating"][value="2"]');
  await dash.fill('#note-text', 'Slow refunds <b>');
  await dash.click('#note-form button[type="submit"]');
  await until(async () => /meh\.example\s+2\/5 – Slow refunds <b>/.test(await dash.innerText('#notes-list')), 'note');
  await shot(dash, 'popup-lists', { fullPage: true });
  const [download] = await Promise.all([dash.waitForEvent('download'), dash.click('#export')]);
  const path = join(work, 'backup.json');
  await download.saveAs(path);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')).lists.allow, ['friend.example']);

  await dash.click('#allow-list button');
  await until(async () => /Nothing allowed yet/.test(await dash.innerText('#allow-list')), 'removal');
  await dash.setInputFiles('#import-file', path);
  await until(async () => /friend\.example/.test(await dash.innerText('#allow-list')), 'import');
  await dash.setInputFiles('#import-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await until(async () => /not a Nobite backup/.test(await dash.innerText('#backup-status')), 'bad import message');
  await dash.click('#tab-settings');
  await shot(dash, 'popup-settings', { fullPage: true });
});

// ───────────────────────── Deep Scan and network silence ─────────────────────────

await test('Deep Scan: no key means no request; then found, not found, submit, bad key', async () => {
  const dash = await popup('');
  const scan = async () => { await dash.fill('#scan-input', 'https://paypa1.example/x#private'); await dash.press('#scan-input', 'Enter'); await dash.click('.ds-controls button'); };
  vt.calls.length = 0;
  await scan();
  await dash.waitForSelector('.ds-key');
  assert.equal(vt.calls.length, 0);
  await dash.fill('.ds-key input', 'too short');
  await dash.click('.ds-key button');
  await until(async () => /64 characters/.test(await dash.innerText('.ds-problem')), 'key validation');
  await dash.fill('.ds-key input', 'ab'.repeat(32));
  await dash.click('.ds-key button');
  await until(async () => /8 of 90 scanners flag/.test(await dash.innerText('.ds-output')), 'result');
  assert.equal(Buffer.from(vt.calls[0].path.split('/').pop(), 'base64url').toString(), 'https://paypa1.example/x', 'the fragment is not sent');
  assert.equal(vt.calls[0].key, 'ab'.repeat(32));
  vt.mode = 'not_found';
  await scan();
  await until(async () => /no report/.test(await dash.innerText('.ds-output')), 'not found');
  assert.ok(!vt.calls.some((c) => c.method === 'POST'), 'never submits by itself');
  await dash.click('text=Submit for a new scan');
  await until(() => vt.calls.some((c) => c.method === 'POST' && c.body === 'url=https%3A%2F%2Fpaypa1.example%2Fx'), 'submission');
  vt.mode = 'bad_key';
  await scan();
  await dash.waitForSelector('.ds-key');
  vt.mode = 'found';
});

await test('automatic lookups happen only when switched on', async () => {
  await worker.evaluate(() => Nobite.storage.setVirusTotalKey('ab'.repeat(32)));
  const page = await open(base);
  const visit = async () => { await page.goto(base); await page.click('a[href="https://paypa1.example/signin"]'); await page.waitForURL(/warning\.html/); await page.waitForSelector('.pl-verdict'); await sleep(500); };
  vt.calls.length = 0;
  await visit();
  assert.equal(vt.calls.length, 0);
  await setSettings({ autoDeepScan: true });
  await visit();
  assert.equal(vt.calls.length, 1);
  await setSettings({ autoDeepScan: false });
});

await test('the CSP confines extension code to VirusTotal', async () => {
  const attempt = (target) => (url) => target.evaluate(async (u) => { try { await fetch(u); return 'sent'; } catch { return 'refused'; } }, url);
  const dash = await popup('');
  seen.length = 0;
  for (const target of [worker, dash]) {
    assert.equal(await attempt(target)('https://telemetry.example/'), 'refused');
    assert.equal(await attempt(target)('https://www.virustotal.com/api/v3/ping'), 'sent');
  }
  assert.ok(!seen.some((s) => s.startsWith('telemetry')));
});

section = process.env.SECTION;
await test('no errors were logged by extension code', async () => {
  // Two tests above provoke a refusal on purpose.
  const unexpected = problems.filter((p) => !/telemetry\.example|chrome-extension:\/\/invalid/.test(p));
  assert.equal(unexpected.join('\n'), '');
});

if (process.env.ONLY && problems.length) console.log(problems.join('\n'));
console.log(`\n${passed} passed${process.exitCode ? ', with failures' : ''}`);
await context.close();
plain.close();
secure.close();
