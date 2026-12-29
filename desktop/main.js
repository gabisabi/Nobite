/**
 * desktop/main.js — Nobite for Windows, macOS and Linux. lib/system.js and lib/browsers*.js
 * hold what differs between them.
 *
 * Waits in the background and checks three things with the extension's own code:
 *   links other apps open   the system hands them over when Nobite is the default
 *                           browser. Clean ones go straight on to the real browser.
 *   links that are copied   a warning opens by itself. So it does for a copied email or
 *                           message, but only when it looks dangerous.
 *   new downloads           name, source and contents. Every result shows by itself.
 *
 * Nothing runs before the user agrees in the first window. The app has no network
 * access except VirusTotal, for a Deep Scan the user starts (see lockNetwork).
 */
'use strict';
const { app, BrowserWindow, Menu, Tray, clipboard, dialog, ipcMain, nativeImage, net, safeStorage, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { fileURLToPath } = require('node:url');

const root = path.join(__dirname, '..');
const extension = path.join(root, 'extension');
require(path.join(extension, 'shared', 'heuristics.js'));
require(path.join(extension, 'background', 'deep_scan.js'));
const { heuristics: H, deepScan } = globalThis.Nobite;
const system = require('./lib/system.js');
const checker = require('./lib/checker.js');
const downloads = require('./lib/downloads.js');
const { open: openSettings, DATA_PRACTICES } = require('./lib/settings.js');

const REPORTS = 'https://www.virustotal.com/gui/';
const { isWindows, isMac, browsers } = system;

let settings, tray, home, watcher, started = false;
let recent = [];                 // the last few results, in memory only
const reports = new Map();       // window contents id -> what that window shows

// ───────────────────────────── Start ─────────────────────────────

/**
 * What to check from the command line. The installer registers commands as
 * Nobite.exe -- "%1", and nothing after "--" is ever treated as an option.
 */
function itemsFrom(argv) {
  const mark = argv.indexOf('--');
  const items = mark >= 0 ? argv.slice(mark + 1) : app.isPackaged ? argv.slice(1).filter((text) => !text.startsWith('-')) : [];
  return items.filter((text) => text && text.length <= 8192).slice(0, 5);
}
const launch = { items: itemsFrom(process.argv), background: process.argv.includes('--background'), quit: process.argv.includes('--quit') };

app.setName('Nobite');
app.disableHardwareAcceleration(); // small, mostly still windows; saves a process
if (isWindows) app.setAppUserModelId('Nobite');
if (isMac) {
  // macOS sends links and files as events, not on the command line, and possibly before the app is ready.
  const arrived = (event, item) => { event.preventDefault(); if (started) receive({ items: [item] }); else launch.items.push(item); };
  app.on('open-url', arrived);
  app.on('open-file', arrived);
  app.on('activate', () => { if (started) showHome(); }); // opened again from Applications
}
// The browser engine inside the app has habits of its own, such as fetching a spelling
// dictionary from Google at the first start, before any code here can say no. To it, every
// name except VirusTotal's does not exist. lockNetwork() below guards the rest.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE www.virustotal.com');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');

// The installer runs --quit before it replaces or removes the files.
if (!app.requestSingleInstanceLock(launch) || launch.quit) app.quit();
else {
  // Chromium may reorder the second program's arguments, so they arrive as data instead.
  app.on('second-instance', (_event, _argv, _folder, data) => data?.quit ? app.quit() : receive({ items: Array.isArray(data?.items) ? data.items.filter((text) => typeof text === 'string') : [], background: Boolean(data?.background) }));
  app.on('window-all-closed', () => { /* keep running in the background */ });
  app.on('web-contents-created', (_event, contents) => lockPage(contents));
  app.whenReady().then(ready);
}

async function ready() {
  settings = openSettings(app.getPath('userData'));
  lockNetwork();
  // Without an Edit menu, copy and paste keys do not work on a Mac.
  Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  ipcMain.handle('nobite', answer);
  makeTray();
  if (settings.agreed()) await rememberBrowser();
  applySettings();
  setInterval(checkClipboard, 1000);
  if (isMac) {
    launch.background ||= app.getLoginItemSettings().wasOpenedAtLogin;
    await new Promise((done) => setTimeout(done, 400)); // the link that started Nobite may still be on its way
  }
  started = true;
  await receive(launch);
}

async function receive({ items, background }) {
  await app.whenReady();
  if (!settings) return void setTimeout(() => receive({ items, background }), 50);
  if (!items.length && (!background || !settings.agreed())) return showHome();
  for (const item of items) await handle(item);
  // After an update that reads something new, nothing is checked until the user agrees again.
  // Links still open, so without this window nobody would notice that they are unchecked.
  if (!settings.agreed() && settings.get().agreed > 0 && !askedAgain) { askedAgain = true; showHome(); }
}
let askedAgain = false;

// ───────────────────────────── Safety rails ─────────────────────────────

/** Is this a file of the app, inside the given folder? */
function isOwn(address, folder) {
  const lower = (text) => (isWindows ? text.toLowerCase() : text);
  try { return address.startsWith('file:') && lower(path.normalize(fileURLToPath(address))).startsWith(lower(folder + path.sep)); } catch { return false; }
}

function lockNetwork() {
  const { defaultSession } = session;
  defaultSession.webRequest.onBeforeRequest((request, reply) => {
    const ownFile = isOwn(request.url, root);
    const lookup = request.webContentsId === undefined && request.url.startsWith('https://www.virustotal.com/api/v3/');
    reply({ cancel: !(ownFile || lookup) });
  });
  defaultSession.setSpellCheckerEnabled(false);
  defaultSession.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  defaultSession.setPermissionCheckHandler(() => false);
  // deep_scan.js uses fetch(). This version follows the proxy settings of the system.
  globalThis.fetch = (url, init) => net.fetch(url, init);
}

function lockPage(contents) {
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(REPORTS)) openLink(url);
    return { action: 'deny' };
  });
}

// ───────────────────────────── Settings in effect ─────────────────────────────

const active = (name) => settings.agreed() && !settings.get().paused && settings.get()[name];

function applySettings() {
  watcher?.close();
  watcher = active('downloads') ? downloads.watch(system.downloadsFolder(), (file) => checkPath(file, { automatic: true })) : null;
  if (settings.agreed()) system.setStartup(settings.get().startup);
  updateTray();
  announce();
}

function change(values) {
  settings.update(values);
  applySettings();
}

/** Before Nobite becomes the default browser, note which one it replaces. */
async function rememberBrowser() {
  const { ours, path: program } = await browsers.current();
  if (!ours && program && !browsers.isNobite(program) && fs.existsSync(program) && !settings.get().browser) settings.update({ browser: program });
}

const announce = () => { if (home && !home.isDestroyed()) home.webContents.send('changed'); };

// ───────────────────────────── Checking ─────────────────────────────

const note = (entry) => { recent = [entry, ...recent].slice(0, 5); announce(); };
const analyze = (href, text = '') => H.analyzeLink({ href, rawHref: href, text, allow: settings.get().trusted });

/** A link, or the path of a file, from the command line. */
async function handle(item) {
  if (/^https?:/i.test(item)) return handleLink(item);
  if (/^file:\/\/\//i.test(item) && !isWindows) { try { item = fileURLToPath(item); } catch { return; } } // how Linux file managers name a file
  if (/^[a-z][a-z\d+.-]+:/i.test(item)) return; // some other kind of address; a drive letter is a single letter
  // A Mac's default browser also gets saved web pages that people double-click. Clean ones go on to the real browser.
  return checkPath(path.resolve(item), { pass: isMac && /\.x?html?$/i.test(item) });
}

/** Another app opened a link. It must never get lost, so every doubt ends in opening it or asking. */
async function handleLink(address) {
  let url;
  try { url = new URL(address); } catch { return; }
  if (!/^https?:$/.test(url.protocol)) return;
  if (active('links')) {
    const result = analyze(url.href);
    if (result.ok && result.level !== 'safe') {
      note({ kind: 'link', name: result.displayHost, level: result.level, label: result.label });
      return showReport({ kind: 'link', from: 'app', href: url.href, result });
    }
  }
  await openLink(url.href);
}

/** Opens an http(s) address in the real browser, never in Nobite again. */
async function openLink(address) {
  const { href, protocol } = new URL(address);
  if (/^https?:$/.test(protocol)) await startBrowser(href);
}

async function startBrowser(href) {
  const usable = (program) => program && !browsers.isNobite(program) && fs.existsSync(program);
  let program = settings.get().browser;
  if (!usable(program)) program = (await browsers.list()).map((entry) => entry.path).find(usable);
  if (program) {
    const { CHROME_DESKTOP, ...env } = process.env; // set by this app's own engine; it would mislabel the browser
    const child = spawn(...browsers.command(program, href), { detached: true, stdio: 'ignore', env });
    child.on('error', () => offerCopy(href));
    child.unref();
  } else offerCopy(href);
}

async function offerCopy(href) {
  const { response } = await dialog.showMessageBox({
    type: 'warning', title: 'Nobite', message: 'Nobite could not find a browser to open this link.',
    detail: `${href.slice(0, 300)}\n\nOpen Nobite and choose a browser under “Open links with”.`, buttons: ['Copy the link', 'Close'], defaultId: 0, cancelId: 1, noLink: true,
  });
  if (response === 0) { await clipboard.writeText(href); lastCopied = mark(href); }
}

let lastCopied = null, reading = false;
const mark = (text) => createHash('sha256').update(text).digest('base64');

/**
 * Looks at the clipboard once a second. One single link is checked as a link, and text
 * that is long enough to be a message is checked for scams. Anything else is left alone,
 * and so is everything a password manager marked as secret.
 */
async function checkClipboard() {
  if (!active('copied') || reading) { if (!reading) lastCopied = null; return; }
  reading = true;
  try {
    const text = await system.copiedSecret() ? '' : await clipboard.readText();
    const now = mark(text); // the text itself is not kept
    const first = lastCopied === null;
    if (now === lastCopied) return;
    lastCopied = now;
    if (first) return;
    if (text.length > 4000 || !/^\s*https?:\/\/\S+\s*$/i.test(text)) return void await checkCopiedMail(text);
    const result = analyze(text.trim());
    if (!result.ok || result.level === 'safe') return;
    note({ kind: 'link', name: result.displayHost, level: result.level, label: result.label });
    showReport({ kind: 'link', from: 'copied', href: text.trim(), result });
  } catch { /* another program holds the clipboard; try again next time */ } finally { reading = false; }
}

/** The formatted version of what was copied. Only this holds the real address behind each link. */
async function copiedHtml() {
  try {
    const item = (await clipboard.read()).find(({ types }) => types.includes('text/html'));
    return item ? await (await item.getType('text/html')).text() : '';
  } catch { return ''; }
}

/** People copy all kinds of text, so this speaks up only for Danger, never for Caution. */
async function checkCopiedMail(text) {
  if (text.length < 40 || text.length > 200_000 || !/\s\S+\s/.test(text.trim())) return;
  const html = await copiedHtml();
  const result = await checker.mail({ text, html: html && html.length < 1_000_000 ? [html] : [] }, { allow: settings.get().trusted });
  if (!result.ok || result.level !== 'danger') return;
  note({ kind: 'mail', name: result.subject || 'Copied email or message', level: result.level, label: result.label });
  showReport({ kind: 'mail', from: 'copied', result });
}

async function checkPath(file, { automatic = false, pass = false } = {}) {
  let result;
  try {
    result = await checker.check(file, { url: await downloads.sourceOf(file), allow: settings.get().trusted });
  } catch {
    result = { ok: false, error: 'The file could not be read. It may have been moved, or removed by your antivirus.' };
  }
  if (!result.ok) { if (!automatic) showReport({ kind: 'file', from: 'asked', file, result }); return; }
  if (pass && result.level === 'safe') return startBrowser(file);
  if (automatic) note({ kind: 'file', name: result.name, level: result.level, label: result.label, file });
  if (!automatic || result.level !== 'safe') showReport({ kind: 'file', from: automatic ? 'download' : 'asked', file, result });
  else noteClean(result.name);
}

/** Silence would leave people guessing, so a clean download is mentioned too. */
const noteClean = (name) => system.note(tray, 'No warning signs', `Nobite checked ${name.slice(0, 120)}. This is not proof that it is safe.`, icon(128));

// ───────────────────────────── Windows and tray ─────────────────────────────

const icon = (size) => path.join(extension, 'icons', `icon${size}.png`);
const webPreferences = { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: !app.isPackaged };

function makeWindow(page, options) {
  const window = new BrowserWindow({ show: false, backgroundColor: '#14171c', icon: icon(48), autoHideMenuBar: true, fullscreenable: false, webPreferences, ...options });
  window.loadFile(path.join(__dirname, 'pages', page));
  return window;
}

function showHome() {
  if (home && !home.isDestroyed()) { if (home.isMinimized()) home.restore(); home.show(); home.focus(); return; }
  home = makeWindow('home.html', { width: 560, height: 780, minWidth: 420, minHeight: 480, title: 'Nobite' });
  home.once('ready-to-show', () => { home.show(); if (isMac) app.focus({ steal: true }); });
  home.on('focus', announce); // the default browser may have changed in the system's settings
}

function showReport(data) {
  // Make room for the newest, but never drop a link that is still waiting for an answer.
  const old = [...reports].filter(([, report]) => report.from !== 'app');
  if (old.length >= 5) BrowserWindow.getAllWindows().find((window) => window.webContents.id === old[0][0])?.close();
  // On top, because systems do not let a background program take the focus.
  const window = makeWindow('report.html', { width: 660, height: 760, minWidth: 420, minHeight: 360, title: 'Nobite', alwaysOnTop: true, minimizable: false, maximizable: false });
  const { id } = window.webContents;
  reports.set(id, data);
  window.once('ready-to-show', () => (data.from === 'copied' || data.from === 'download' ? window.showInactive() : (window.show(), window.focus())));
  window.on('closed', () => reports.delete(id));
}

function makeTray() {
  if (isMac) { tray = new Tray(path.join(__dirname, 'icons', 'menuTemplate.png')); return; } // a click opens its menu
  tray = new Tray(nativeImage.createFromPath(icon(32)));
  tray.on('click', showHome);
  tray.on('double-click', showHome);
}

function updateTray() {
  const agreed = settings.agreed(), { paused } = settings.get();
  tray.setToolTip(!agreed ? 'Nobite: finish setup' : paused ? 'Nobite (paused)' : 'Nobite');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: agreed ? 'Open Nobite' : 'Finish setup', click: showHome },
    { label: 'Check a file…', enabled: agreed, click: () => pickFile() },
    { label: 'Pause', type: 'checkbox', checked: paused, enabled: agreed, click: ({ checked }) => change({ paused: checked }) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

async function pickFile(window) {
  const options = { title: 'Choose a file to check', properties: ['openFile', 'dontAddToRecent'], defaultPath: system.downloadsFolder() };
  const { filePaths } = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options));
  if (filePaths[0]) await checkPath(filePaths[0]);
}

// ───────────────────────────── Calls from the pages ─────────────────────────────

const SWITCHES = ['paused', 'links', 'copied', 'downloads', 'startup'];

const CALLS = {
  async 'home:state'() {
    const { trusted, browser, key, ...switches } = settings.get();
    const [installed, { ours }] = await Promise.all([browsers.list(), browsers.current()]);
    if (browser && !installed.some((entry) => entry.path.toLowerCase() === browser.toLowerCase())) installed.unshift({ name: path.basename(browser).replace(/\.(exe|app|desktop)$/i, ''), path: browser });
    return {
      agreed: settings.agreed(), agreedBefore: settings.get().agreed > 0, switches: Object.fromEntries(SWITCHES.map((name) => [name, switches[name]])), trusted, hasKey: Boolean(key),
      browsers: installed, browser: browser || installed[0]?.path || '', isDefault: ours, recent: recent.map(({ file, ...entry }) => entry), folder: system.downloadsFolder(), version: app.getVersion(),
    };
  },
  async 'home:agree'(input) {
    const chosen = Object.fromEntries(['copied', 'downloads', 'startup'].map((name) => [name, input?.[name] === true]));
    settings.update({ ...chosen, agreed: DATA_PRACTICES });
    await rememberBrowser();
    applySettings();
  },
  'home:switch'(input) { if (SWITCHES.includes(input?.name) && typeof input.on === 'boolean') change({ [input.name]: input.on }); },
  async 'home:browser'(input) {
    if ((await browsers.list()).some((entry) => entry.path === input)) change({ browser: input });
  },
  'home:untrust'(domain) { change({ trusted: settings.get().trusted.filter((entry) => entry !== domain) }); },
  async 'home:defaults'() { await rememberBrowser(); await browsers.makeDefault(); announce(); },
  'home:recent'(index) { const entry = recent[index]; if (entry?.file) return checkPath(entry.file); },

  'check:link'(input) {
    const { href, text } = H.parsePastedLink(String(input ?? '').slice(0, 8192));
    const result = analyze(href, text);
    if (!result.ok) return result.error;
    showReport({ kind: 'link', from: 'asked', href, result });
    return '';
  },
  'check:file'(file, window) { return typeof file === 'string' && file ? checkPath(path.resolve(file)) : pickFile(window); },

  'report:get': (_input, _window, report) => report && { kind: report.kind, from: report.from, result: report.result, file: Boolean(report.file) },
  async 'report:act'(action, window, report) {
    if (!report) return '';
    if (action === 'close') window.close();
    if (action === 'open' && report.kind === 'link') { await openLink(report.href); window.close(); }
    if (action === 'trust' && report.kind === 'link' && report.result.registrable) {
      change({ trusted: [...settings.get().trusted, report.result.registrable] });
      if (report.from === 'app') await openLink(report.href);
      window.close();
    }
    if (action === 'folder' && report.file) shell.showItemInFolder(report.file);
    if (action === 'delete' && report.file) {
      try { await shell.trashItem(report.file); return `Moved to the ${system.WORDS.bin}.`; } catch { return 'It could not be moved. It may be open, or already gone.'; }
    }
    return '';
  },

  'key:has': () => Boolean(settings.get().key),
  async 'key:set'(input) {
    const key = String(input ?? '').trim();
    if (!key) { change({ key: '' }); return ''; }
    if (!/^[0-9a-f]{64}$/i.test(key)) return 'A VirusTotal key is 64 characters, using only 0–9 and a–f.';
    // Without a password store, Linux would "encrypt" with a key that everyone knows.
    const open = safeStorage.getSelectedStorageBackend?.() === 'basic_text';
    if (open || !(await safeStorage.isAsyncEncryptionAvailable())) return `${system.WORDS.keeper} could not protect the key, so it was not saved.`;
    change({ key: (await safeStorage.encryptStringAsync(key)).toString('base64') });
    return '';
  },
  async deepscan(input, _window, report) {
    if (!report) return { status: 'error' };
    let key = '';
    try { if (settings.get().key) key = (await safeStorage.decryptStringAsync(Buffer.from(settings.get().key, 'base64'))).result; } catch { /* saved by another user: ask again */ }
    if (!key) return { status: 'not_configured' };
    const { virustotal } = deepScan.providers;
    // What to send comes from this window's own report, not from the page.
    if (report.kind === 'file') {
      try { return await virustotal.lookupFile(await checker.fingerprint(report.file), key); } catch { return { status: 'error', message: 'The file could not be read.' }; }
    }
    if (!/^https?:/i.test(report.result.target)) return { status: 'error', message: 'Only http and https addresses can be scanned.' };
    const target = new URL(report.result.target);
    target.hash = ''; // never needed by a scanner, and may hold private tokens
    return input?.submit === true ? virustotal.submit(target.href, key) : virustotal.lookup(target.href, key);
  },
};

function answer(event, name, input) {
  const { sender, senderFrame } = event;
  if (!isOwn(senderFrame?.url ?? '', path.join(__dirname, 'pages')) || !Object.hasOwn(CALLS, name)) throw new Error('Refused');
  return CALLS[name](input, BrowserWindow.fromWebContents(sender), reports.get(sender.id));
}
