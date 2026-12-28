/**
 * Drives the Windows app with real windows, clipboard and files.
 *
 *   ELECTRON=path/to/electron xvfb-run -a node tests/app.mjs
 *
 * Runs on Linux too. What needs Windows itself (registry, default browser, the
 * download's source note, balloons) is covered by tests/app_units.test.mjs.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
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
const browser = join(work, 'browser.sh');
mkdirSync(folder);
mkdirSync(join(work, '.config'));
writeFileSync(join(work, '.config', 'user-dirs.dirs'), 'XDG_DOWNLOAD_DIR="$HOME/Downloads"\n');
writeFileSync(join(folder, 'old.pdf.exe'), 'was here before');
writeFileSync(browser, `#!/bin/sh\necho "$1" >> "${opened}"\n`); // stands in for the real browser
chmodSync(browser, 0o755);

const env = { ...process.env, HOME: work, XDG_CONFIG_HOME: join(work, '.config') };
// Chromium's sandbox refuses to run as root, which containers usually are.
const asRoot = process.getuid?.() === 0;
const netLog = join(work, 'net.json'); // everything the browser engine tries to reach
const args = [...(asRoot ? ['--no-sandbox'] : []), `--user-data-dir=${profile}`, process.env.APP ?? join(root, 'windows')];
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
  assert.ok(events.some((event) => event.type === request), 'the log shows requests');
  return events.filter((event) => event.type === attempt).map((event) => event.params?.address).filter(Boolean);
}
const start = () => electron.launch({ executablePath: program, args: [`--log-net-log=${netLog}`, ...args], env });
let app = await start();
const problems = [];
const watch = (page) => { page.on('pageerror', (error) => problems.push(String(error))); page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); }); };
app.on('window', watch);
app.windows().forEach(watch);
const page = (name) => app.windows().find((window) => window.url().endsWith(`/${name}.html`));
/** Another program hands something over, as Windows does. */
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
  assert.equal(page('report'), undefined);
  assert.equal(existsSync(join(profile, 'settings.json')), false);
});

await test('agreeing turns the checks on', async () => {
  await home.uncheck('#setup-startup');
  await home.click('#agree');
  await home.waitForSelector('#tool:visible');
  const { agreed, copied, downloads, startup } = settings();
  assert.deepEqual([agreed, copied, downloads, startup], [1, true, true, false]);
  await sleep(1500);
  assert.equal(page('report'), undefined, 'what was copied or saved before is left alone');
  // The browser list comes from the Windows registry, so set it by hand here.
  await app.close();
  connections.push(...connectionsIn(netLog)); // the next start overwrites the log
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ ...settings(), browser }));
  app = await start();
  app.on('window', watch);
  await until(() => page('home'), 'the main window again');
});

await test('links from other programs: clean ones go on, risky ones wait', async () => {
  await hand('https://plain.example/a?b=1&c=2');
  await until(() => openedLinks().length === 1, 'the browser');
  assert.deepEqual(openedLinks(), ['https://plain.example/a?b=1&c=2']);
  assert.equal(page('report'), undefined);

  await hand('https://paypa1.example/signin');
  const window = await report('This link looks dangerous');
  const text = await window.innerText('main');
  assert.match(text, /Another program tried to open this link/);
  assert.match(text, /If it is harmful, it could\s+Steal passwords or card details/);
  await shot(window, 'app-link');
  assert.equal(openedLinks().length, 1, 'not opened');
  await window.click('text=Do Not Open');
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
  await copy('my secret https://paypa1.example/ inside a sentence');
  await sleep(1500);
  await copy('https://plain.example/fine');
  await sleep(1500);
  assert.equal(page('report'), undefined);
  await copy('https://bit.ly/abc');
  const window = await report('Take a second look at this link');
  assert.match(await window.innerText('main'), /You just copied this link[\s\S]*Take you somewhere you did not choose/);
});

await test('downloads: finished files are looked into, and a warning opens by itself', async () => {
  writeFileSync(join(folder, 'invoice.pdf.crdownload'), 'MZ dummy');
  await sleep(1500);
  assert.equal(page('report'), undefined, 'unfinished files are left alone');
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
  assert.equal(page('report'), undefined);
  await shot(page('home'), 'app-home');
});

await test('checking by hand: links, files and nonsense', async () => {
  const main = page('home');
  await main.fill('#scan-input', 'not a link');
  await main.click('#scan button');
  await until(async () => /not a valid|not web links|Paste/.test(await main.innerText('#scan-problem')), 'an explanation');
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

await test('Deep Scan asks for a key first; pages cannot reach the internet or leave the app', async () => {
  await hand('https://paypa1.example/z');
  const window = await report('This link looks dangerous');
  await window.click('text=Deep Scan with VirusTotal');
  await window.fill('.ds-key input', 'abc');
  await window.click('.ds-key button');
  await until(async () => /64 characters/.test(await window.innerText('.ds-problem')), 'the key check');
  assert.match(await window.innerText('.ds-output'), /on this PC, encrypted by Windows/);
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
  assert.equal(page('report'), undefined);
});

await test('the browser engine connected to nobody', async () => {
  await app.close();
  connections.push(...connectionsIn(netLog));
  assert.deepEqual(connections, []);
});

await test('the app logged no errors', async () => assert.deepEqual(problems, []));
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} passed`);
