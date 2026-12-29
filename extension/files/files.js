/**
 * files/files.js — the "Check a file" page.
 *
 * Opened from the popup, or by the service worker as soon as a download gets a
 * warning. In that case the fragment names an entry in storage.session, and only
 * the name and source are known until the user drops the file here.
 */
'use strict';
const { files: F, email: E, emailView: V, report: R, storage: S, createDeepScan } = globalThis.Nobite;
const { h } = R;
const $ = (id) => document.getElementById(id);

const HEADLINES = { danger: 'This file looks dangerous', caution: 'Take a second look at this file', safe: 'No warning signs in this file' };

let download = null; // the entry this page was opened for
let turn = 0;        // a slow check must not overwrite a newer one

R.applyStyles(document);
V.applyStyles();
start();

async function start() {
  $('open-setup').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('welcome/welcome.html') }));
  await gate();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.consent) gate();
    if (area === 'session' && changes.downloads && download) listOthers(changes.downloads.newValue ?? []);
  });
  wire();
  await openEntry();
  window.addEventListener('hashchange', openEntry);
}

async function gate() {
  const { consented } = await S.load();
  $('setup').hidden = consented;
  $('tool').hidden = !consented;
}

async function openEntry() {
  const id = location.hash.slice(1);
  if (!id) return;
  const { downloads = [] } = await chrome.storage.session.get('downloads');
  download = downloads.find((entry) => entry.id === id) ?? null;
  if (!download) { $('lead').textContent = 'That download is no longer listed. You can still check the file: drop it below.'; return; }
  turn++;
  show(download.result);
  $('lead').textContent = 'You just downloaded this file. Nobite checked its name and where it came from, but has not looked inside.';
  $('drop-text').textContent = 'To check what is inside, drop the file here';
  $('actions').hidden = false;
  listOthers(downloads);
}

/** Several downloads can finish together, and they share one window. */
function listOthers(downloads) {
  const others = downloads.filter((entry) => entry.id !== download.id);
  $('others').hidden = !others.length;
  $('others-list').replaceChildren(...others.map(({ id, result }) =>
    h(`li.pl-${result.level}`, {}, h('a', { href: `#${id}` }, R.visible(result.name)), h('span', {}, result.label))));
}

function show(result) {
  document.title = `${result.label}: ${R.visible(result.name)} – Nobite`;
  const mail = result.kind === 'email';
  $('headline').textContent = (mail ? V.HEADLINES : HEADLINES)[result.level];
  $('report').replaceChildren(mail ? V.renderEmail(result) : R.renderFile(result, F.sizeText));
  $('report').hidden = false;
  $('deep-scan').replaceChildren();
  $('status').textContent = '';
  $('drop').classList.add('small');
}

async function check(file) {
  const mine = ++turn;
  $('headline').textContent = 'Checking…';
  $('report').hidden = true;
  $('actions').hidden = true;
  $('deep-scan').replaceChildren();
  const state = await S.load();
  const { ratings } = S.contentConfig(state, '');
  // The address is only known for the download this page was opened for.
  const same = download && F.baseName(file.name) === download.result.name && file.size === download.result.size;
  const lists = { allow: state.lists.allow, block: state.lists.block, ratings };
  const result = E.isEmailFile(file.name) ? await E.checkEmailFile(file, lists) : await F.checkFile(file, lists);
  if (mine !== turn) return;
  if (!result.ok) { $('headline').textContent = 'Nobite could not read that'; $('lead').textContent = result.error; return; }
  S.addStats({ filesChecked: 1 });
  if (same && result.kind !== 'email') {
    result.source = download.result.source;
    const origin = download.result.reasons.find((reason) => reason.id === 'source');
    if (origin) F.addReason(result, origin);
  }
  show(result);
  $('lead').textContent = 'Checked on your device. The file was not opened, changed or uploaded.';
  $('drop-text').textContent = 'Check another file';
  $('actions').hidden = !same;

  let sha256 = '';
  const panel = createDeepScan(() => sha256, 'file');
  const button = panel.querySelector('button');
  button.disabled = true;
  $('deep-scan').append(panel);
  sha256 = await F.fingerprint(file).catch(() => '');
  if (mine !== turn) return;
  if (sha256) button.disabled = false;
  else $('deep-scan').replaceChildren(h('p.pl-none', {}, 'This file is too large for a Deep Scan.'));
}

function wire() {
  $('choose').addEventListener('click', () => $('picker').click());
  $('picker').addEventListener('change', () => { const [file] = $('picker').files; if (file) check(file); $('picker').value = ''; });

  // Accept a drop anywhere: outside the box, the browser would open the file.
  addEventListener('dragover', (event) => { event.preventDefault(); document.body.classList.add('over'); });
  addEventListener('dragleave', (event) => { if (!event.relatedTarget) document.body.classList.remove('over'); });
  addEventListener('drop', (event) => {
    event.preventDefault();
    document.body.classList.remove('over');
    const [file] = event.dataTransfer.files;
    if (file && !$('tool').hidden) check(file);
  });

  $('show').addEventListener('click', () => chrome.downloads.show(download.downloadId));
  $('delete').addEventListener('click', async () => {
    try {
      await chrome.downloads.removeFile(download.downloadId);
      $('status').textContent = 'Deleted from your computer.';
      $('actions').hidden = true;
    } catch {
      $('status').textContent = 'The browser could not delete it. It may have been moved or deleted already.';
    }
  });
}
