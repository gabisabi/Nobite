/**
 * Drives the desktop app with real windows, clipboard and files, on Linux or macOS.
 *
 *   ELECTRON=path/to/electron xvfb-run -a node tests/app.mjs
 *
 * What needs Windows itself (registry, default browser, the download's source note,
 * balloons) is covered by tests/app_units.test.mjs.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { _electron: electron } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const program = process.env.ELECTRON;
const shots = process.env.SHOTS;
const work = mkdtempSync(join(tmpdir(), 'nobite-app-'));
const folder = join(work, 'Downloads');
const profile = join(work, 'profile');
const opened = join(work, 'opened.txt');
const onLinux = process.platform === 'linux';
const browser = join(work, onLinux ? 'browser.sh' : 'Stand In.app');
mkdirSync(folder); // there is no setting for it on purpose: Nobite must not watch the whole home folder
mkdirSync(join(work, '.config'));
writeFileSync(join(folder, 'old.pdf.exe'), 'was here before');
// Stands in for the real browser. It writes down what it is asked to open.
if (onLinux) {
  writeFileSync(browser, `#!/bin/sh\nfor last; do :; done\necho "$last" >> "${opened}"\n`);
  chmodSync(browser, 0o755);
} else execFileSync('osacompile', ['-o', browser, '-e', `on open location address\ndo shell script "echo " & quoted form of address & " >> ${opened}"\nend open location`]);

const env = { ...process.env, HOME: work, CFFIXED_USER_HOME: work, XDG_CONFIG_HOME: join(work, '.config'), XDG_DATA_HOME: join(work, 'data'), XDG_DATA_DIRS: join(work, 'shared') };
// On Linux a browser is a .desktop file. One of these is hidden, one is no browser and one is Nobite.
const entry = (name, more = '', opens = 'text/html;x-scheme-handler/https;') => writeFileSync(join(work, 'data/applications', `${name.replace(' ', '-').toLowerCase()}.desktop`), `[Desktop Entry]\nType=Application\nName=${name}\nMimeType=${opens}\nExec=${browser} --new-window %U\n${more}`);
mkdirSync(join(work, 'data/applications'), { recursive: true });
entry('Test Browser');
entry('Old Browser', 'NoDisplay=true\n');
entry('Editor', '', 'text/plain;');
entry('nobite');
writeFileSync(join(work, '.config/mimeapps.list'), '[Default Applications]\nx-scheme-handler/https=test-browser.desktop\n');
// Chromium's sandbox refuses to run as root, which containers usually are.
const asRoot = process.getuid?.() === 0;
const netLog = join(work, 'net.json'); // everything the browser engine tries to reach
const args = [...(asRoot ? ['--no-sandbox'] : []), `--user-data-dir=${profile}`, process.env.APP ?? join(root, 'desktop')];
const settings = () => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8'));
const openedLinks = () => (existsSync(opened) ? readFileSync(opened, 'utf8').trim().split('\n') : []);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(check, what, timeout = 8000) {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(60)) { const value = await check(); if (value) return value; }
  throw new Error(`Timed out waiting for ${what}`);
}

setTimeout(() => { console.log('FAIL took too long'); process.exit(1); }, 100_000).unref();
const connections = [];
/** Every network connection the browser engine tried to make, from its own log. */
function connectionsIn(file) {
  const { constants, events } = JSON.parse(readFileSync(file, 'utf8'));
  const { TCP_CONNECT_ATTEMPT: attempt, URL_REQUEST_START_JOB: request } = constants.logEventTypes;
  assert.ok(events.length, 'the log was written');
  // Chromium wants a spelling dictionary on Linux, which must fail. A Mac brings its own.
  if (onLinux) assert.ok(events.some((event) => event.type === request), 'the log shows requests');
  return events.filter((event) => event.type === attempt).map((event) => event.params?.address).filter(Boolean);
}
const start = (...items) => electron.launch({ executablePath: program, args: [`--log-net-log=${netLog}`, ...args, ...(items.length ? ['--', ...items] : [])], env });
let app = await start();
const problems = [];
const watch = (page) => { page.on('pageerror', (error) => problems.push(String(error))); page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); }); };
app.on('window', watch);
app.windows().forEach(watch);
const page = (name) => app.windows().find((window) => window.url().endsWith(`/${name}.html`));
/** Another program hands something over. */
const hand = (...items) => new Promise((done) => spawn(program, [...args, '--', ...items], { env, stdio: 'ignore' }).on('exit', done));
async function report(headline) {
  return until(async () => {
    for (const window of app.windows()) if (window.url().endsWith('/report.html') && await window.innerText('h1').catch(() => '') === headline) return window;
  }, `a window saying “${headline}”`);
}
const closeReports = async () => { for (const window of app.windows()) if (window.url().endsWith('/report.html')) await window.close(); };
const shot = (window, name) => (shots ? window.screenshot({ path: join(shots, `${name}.png`), fullPage: true }) : null);

let passed = 0;
async function test(name, body) {
  try { await body(); passed++; console.log(`ok   ${name}`); }
  catch (error) { process.exitCode = 1; console.log(`FAIL ${name}\n     ${error.stack.split('\n').slice(0, 8).join('\n     ')}`); }
  await closeReports();
}

const home = await until(() => page('home'), 'the first window');
await test('nothing is checked before the user agrees', async () => {
  await home.waitForSelector('#agree:visible');
  assert.equal(await home.isVisible('#tool'), false);
  await shot(home, 'app-setup');
  await app.evaluate(({ clipboard }) => clipboard.writeText('https://paypa1.example/copied'));
  writeFileSync(join(folder, 'early.pdf.exe'), 'dummy');
  await sleep(2500);
  assert.ok(!page('report'));
  assert.equal(existsSync(join(profile, 'settings.json')), false);
});

await test('agreeing turns the checks on', async () => {
  await home.uncheck('#setup-startup');
  await home.click('#agree');
  await home.waitForSelector('#tool:visible');
  const { agreed, copied, downloads, startup } = settings();
  assert.deepEqual([agreed, copied, downloads, startup], [2, true, true, false]);
  await sleep(1500);
  assert.ok(!page('report'), 'what was copied or saved before is left alone');
  if (onLinux) {
    assert.deepEqual(await home.locator('#browser option').allInnerTexts(), ['Test Browser']);
    assert.match(await home.innerText('#default'), /Make Nobite the default/);
    await home.click('#make-default');
    await until(() => home.isHidden('#default'), 'Nobite as the default browser');
    assert.match(readFileSync(join(work, '.config/mimeapps.list'), 'utf8'), /x-scheme-handler\/https=nobite\.desktop/);
  }
  assert.doesNotMatch(await home.innerText('body'), /Windows|this PC|undefined/);
  await app.close();
  connections.push(...connectionsIn(netLog)); // the next start overwrites the log
  // Elsewhere the list comes from the system, so set the stand-in by hand.
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ ...settings(), browser: onLinux ? '' : browser }));
  app = await start();
  app.on('window', watch);
  await until(() => page('home'), 'the main window again');
});

await test('after an update that reads something new, links still open and Nobite asks again', async () => {
  await app.close();
  connections.push(...connectionsIn(netLog));
  const before = settings();
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ ...before, agreed: 1 }));
  app = await start('https://plain.example/after-update');
  app.on('window', watch);
  const window = await until(() => page('home'), 'the window that asks');
  await window.waitForSelector('#agree:visible');
  await until(() => openedLinks().includes('https://plain.example/after-update'), 'the browser');
  await window.click('#agree');
  await window.waitForSelector('#tool:visible');
  assert.equal(settings().agreed, 2);
  writeFileSync(join(profile, 'settings.json'), JSON.stringify(before));
  await app.close();
  connections.push(...connectionsIn(netLog));
  rmSync(opened);
  app = await start();
  app.on('window', watch);
  await until(() => page('home'), 'the main window again');
});

await test('links from other programs: clean ones go on, risky ones wait', async () => {
  await hand('https://plain.example/a?b=1&c=2');
  await until(() => openedLinks().length === 1, 'the browser');
  assert.deepEqual(openedLinks(), ['https://plain.example/a?b=1&c=2']);
  assert.ok(!page('report'));

  await hand('https://paypa1.example/signin');
  const window = await report('This link looks dangerous');
  const text = await window.innerText('main');
  assert.match(text, /Another program tried to open this link/);
  assert.match(text, /If it is harmful, it could\s+Steal passwords or card details/);
  await shot(window, 'app-link');
  assert.equal(openedLinks().length, 1, 'not opened');
  await window.click('text=Do Not Open').catch(() => {}); // the window may be gone before the click is reported
  await until(() => !page('report'), 'closing');
  assert.equal(openedLinks().length, 1);

  await hand('https://paypa1.example/signin');
  await (await report('This link looks dangerous')).click('text=Open Anyway');
  await until(() => openedLinks().length === 2, 'the browser after Open Anyway');
  assert.equal(openedLinks()[1], 'https://paypa1.example/signin');
});

await test('hostile input from other programs cannot become an option or another kind of address', async () => {
  const before = openedLinks().length;
  await hand('file:///etc/passwd', 'javascript:alert(1)', 'ms-settings:x', '--inspect=1');
  await sleep(1200);
  assert.equal(openedLinks().length, before);
  await closeReports();
  await hand('https://plain.example/"$(touch x)`id`;&--flag');
  await until(() => openedLinks().length === before + 1, 'the browser');
  assert.match(openedLinks().at(-1), /^https:\/\/plain\.example\/%22\$\(touch%20x\)/);
});

await test('trusting a site is remembered and can be undone', async () => {
  await hand('https://paypa1.example/x');
  const before = openedLinks().length;
  await (await report('This link looks dangerous')).click('text=Always trust paypa1.example');
  await until(() => openedLinks().length === before + 1, 'the browser');
  assert.deepEqual(settings().trusted, ['paypa1.example']);
  await hand('https://paypa1.example/y');
  await until(() => openedLinks().length === before + 2, 'the browser, without asking');
  await page('home').click('#trusted button');
  await until(() => settings().trusted.length === 0, 'removal');
});

await test('copied links: a warning opens by itself, everything else is ignored', async () => {
  const copy = (text) => app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text);
  await copy('my secret https://plain.example/ inside a sentence');
  await sleep(1500);
  await copy('https://plain.example/fine');
  await sleep(1500);
  assert.ok(!page('report'));
  await copy('https://bit.ly/abc');
  const window = await report('Take a second look at this link');
  assert.match(await window.innerText('main'), /You just copied this link[\s\S]*Take you somewhere you did not choose/);
});

await test('copied messages: a warning opens by itself for a scam, and for nothing else', async () => {
  const copy = (text, html = '') => app.evaluate(({ clipboard, ClipboardItem }, data) => clipboard.write([new ClipboardItem(data)]), { 'text/plain': text, ...(html && { 'text/html': html }) });
  for (const ordinary of ['Hello, are we still on for lunch tomorrow at noon? Let me know if that works.', 'Dear customer, please check https://bit.ly/abc when you have a moment, thank you.', 'const total = items.reduce((sum, item) => sum + item.price, 0);\nconsole.log(total);']) {
    await copy(ordinary);
    await sleep(1400);
    assert.ok(!page('report'), ordinary);
  }
  // Only the HTML shows where the link really goes.
  await copy('Your parcel is waiting. Track it here: https://www.paypal.com/', '<p>Your parcel is waiting. Track it here: <a href="https://paypa1.example/x">https://www.paypal.com/</a></p>');
  const window = await report('This email looks dangerous');
  const text = await window.innerText('main');
  assert.match(text, /You just copied this email or message[\s\S]*What to do[\s\S]*paypa1\.example/);
  assert.doesNotMatch(text, /Delete this file|Show in folder|VirusTotal/);
  await shot(window, 'app-copied-mail');
});

await test('downloads: finished files are looked into, and a warning opens by itself', async () => {
  writeFileSync(join(folder, 'invoice.pdf.crdownload'), 'MZ dummy');
  await sleep(1500);
  writeFileSync(join(work, 'elsewhere.pdf.exe'), 'dummy');
  await sleep(1500);
  assert.ok(!page('report'), 'unfinished files, and files outside Downloads, are left alone');
  renameSync(join(folder, 'invoice.pdf.crdownload'), join(folder, 'invoice.pdf'));
  const window = await report('This file looks dangerous');
  const text = await window.innerText('main');
  assert.match(text, /just arrived in your Downloads folder[\s\S]*Trick you into running it[\s\S]*A program pretending to be a \.pdf file/);
  await shot(window, 'app-file');
  await closeReports();

  writeFileSync(join(folder, 'Game-Installer.exe'), 'MZ dummy');
  assert.match(await (await report('Take a second look at this file')).innerText('main'), /Read, change or lock your files[\s\S]*Steal your logins[\s\S]*Install things you did not ask for/);
  await closeReports();

  writeFileSync(join(folder, 'notes.txt'), 'hello');
  await until(async () => /notes\.txt\s+No warning signs/.test(await page('home').innerText('#recent')), 'the clean result');
  assert.ok(!page('report'));
  await shot(page('home'), 'app-home');
});

await test('checking by hand: links, files and nonsense', async () => {
  const main = page('home');
  await main.fill('#scan-input', 'asdf');
  await main.click('#scan button');
  await until(async () => /not a web address/.test(await main.innerText('#scan-problem')), 'an explanation');
  await main.fill('#scan-input', 'https://plain.example/');
  await main.press('#scan-input', 'Enter');
  const clean = await report('No warning signs in this link');
  assert.match(await clean.innerText('main'), /not proof that the site is safe/);
  assert.ok(await clean.isVisible('text=Open in browser'));
  await closeReports();
  await hand(join(folder, 'invoice.pdf'));
  const window = await report('This file looks dangerous');
  assert.match(await window.innerText('.lead'), /not opened, changed or uploaded/);
  await closeReports();
  await hand(join(folder, 'missing.txt'));
  await report('Nobite could not read that');
});

await test('emails: a saved one opens a report, and one can be pasted in the main window', async () => {
  const mail = 'From: "PayPal Support" <desk88@gmail.com>\nSubject: Your account has been limited\n\nDear customer, verify your account within 24 hours: https://plain.example/go\n';
  writeFileSync(join(folder, 'mail.eml'), mail);
  await hand(join(folder, 'mail.eml'));
  const window = await report('This email looks dangerous');
  assert.match(await window.innerText('#report'), /What to do[\s\S]*uses a free mailbox[\s\S]*Threatens your account/);
  assert.equal(await window.locator('#deep-scan *').count(), 0, 'an email is never offered to VirusTotal');
  await shot(window, 'app-email');
  await closeReports();
  const main = page('home');
  await main.click('#mail > summary');
  await main.fill('#mail-from', 'asdf');
  await main.click('#mail-form button[type=submit]');
  await until(async () => /name@example\.com/.test(await main.innerText('#mail-problem')), 'an explanation');
  await main.fill('#mail-text', 'Hello, are you free for lunch tomorrow? Let me know if that works for you.');
  await main.fill('#mail-from', 'PayPal <desk88@gmail.com>');
  await main.click('#mail-form button[type=submit]');
  await until(async () => /This email looks dangerous[\s\S]*uses a free mailbox/.test(await main.innerText('#mail-result')), 'the result');
  await shot(main, 'app-email-paste');
  await main.fill('#mail-text', '');
  await main.fill('#mail-from', '');
  await main.click('#mail > summary');
});

await test('Deep Scan asks for a key first; pages cannot reach the internet or leave the app', async () => {
  await hand('https://paypa1.example/z');
  const window = await report('This link looks dangerous');
  await window.click('text=Deep Scan with VirusTotal');
  await window.fill('.ds-key input', 'abc');
  await window.click('.ds-key button');
  await until(async () => /64 characters/.test(await window.innerText('.ds-problem')), 'the key check');
  assert.match(await window.innerText('.ds-output'), onLinux ? /on this computer, encrypted with your desktop’s password store/ : /on this Mac, encrypted with your Mac’s Keychain/);
  assert.equal(await window.evaluate(() => typeof require), 'undefined');
  assert.equal(await window.evaluate(() => { location.href = 'https://plain.example/'; return new Promise((done) => setTimeout(() => done(location.protocol), 500)); }), 'file:');
  const blocked = await app.evaluate(({ net }) => Promise.all(['https://example.com/', 'http://www.virustotal.com/api/v3/x', 'file:///etc/hostname'].map((url) => net.fetch(url).then(() => 'reached', (error) => error.message))));
  assert.ok(blocked.every((message) => /BLOCKED_BY_CLIENT/.test(message)), blocked.join());
  const refused = await window.evaluate(() => globalThis.nobite.call('constructor').then(() => 'answered', () => 'refused'));
  assert.equal(refused, 'refused');
  problems.length = 0; // the page logs its own blocked navigation
});

await test('pausing stops the checks, and links still open', async () => {
  await page('home').uncheck('#master');
  await until(() => settings().paused, 'pause');
  const before = openedLinks().length;
  await hand('https://paypa1.example/paused');
  await until(() => openedLinks().length === before + 1, 'the browser');
  writeFileSync(join(folder, 'later.pdf.exe'), 'dummy');
  await sleep(2000);
  assert.ok(!page('report'));
});

await test('the browser engine connected to nobody', async () => {
  await app.close();
  connections.push(...connectionsIn(netLog));
  assert.deepEqual(connections, []);
});

await test('the app logged no errors', async () => assert.deepEqual(problems, []));
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} passed`);
