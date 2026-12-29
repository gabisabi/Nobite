/**
 * popup/popup.js — dashboard, lists and settings.
 *
 * Runs as the toolbar popup and as a full tab (the options page). It writes
 * through shared/storage.js; the service worker notices and applies the change.
 */
'use strict';
const { heuristics: H, report: R, storage: S, createDeepScan } = globalThis.Nobite;
const { h } = R;
const $ = (id) => document.getElementById(id);

const SHIELDS = [
  ['links', 'Link safety', 'Marks dangerous links, stops risky clicks'],
  ['mail', 'Email checks', 'Checks emails you open in Gmail or Outlook'],
  ['files', 'File checks', 'Checks the name and source of each download'],
  ['privacy', 'Privacy', 'Strips tracking from addresses, blocks trackers'],
  ['search', 'Search cleanup', 'Tones down ads and copycat sites in results'],
  ['trust', 'Trust signals', 'Points out pressure tactics on pages'],
];
const COUNTER_LABELS = [
  ['linksChecked', 'Links checked locally'],
  ['threatsWarned', 'Risky links stopped'],
  ['mailsChecked', 'Emails checked'],
  ['filesChecked', 'Files checked'],
  ['trackersBlocked', 'Tracker requests blocked'],
  ['urlsCleaned', 'Addresses cleaned of tracking'],
  ['spamHidden', 'Spam results toned down'],
  ['popupsHidden', 'Newsletter pop-ups hidden'],
];
const STRENGTH = [['off', 'Leave as is'], ['dim', 'Dim'], ['hide', 'Hide']];
const FIELDS = [
  ['Links', [
    ['hoverBadge', 'Hover badge', 'Risky links are always stopped when clicked', [['external', 'Links to other sites'], ['all', 'Every link'], ['risky', 'Risky links only']]],
  ]],
  ['Emails', [
    ['mailResults', 'Show results by themselves', 'When you open one in Gmail or Outlook', [['all', 'Every email'], ['risky', 'Caution and Danger'], ['danger', 'Danger only']]],
  ]],
  ['Downloads', [
    ['downloadResults', 'Show results by themselves', 'As soon as a download finishes', [['all', 'Every download'], ['risky', 'Caution and Danger'], ['danger', 'Danger only']]],
  ]],
  ['Search results', [
    ['ads', 'Sponsored results', '', STRENGTH],
    ['contentFarms', 'Copycat content sites', 'Built-in starter list; allow a domain to exempt it', STRENGTH],
    ['blockedResults', 'Domains you blocked', '', [['dim', 'Dim'], ['hide', 'Hide']]],
    ['searchChips', 'Filter buttons', 'Forums & Reddit, Official Docs'],
    ['trustTags', 'Trust tags', 'Trusted Brand, Caution, Unknown and your own'],
  ]],
  ['Pages', [
    ['hidePopups', 'Hide newsletter pop-ups', 'Leaves paywalls, logins and cookie choices alone'],
    ['siteSummary', 'Show per-site privacy summary', 'On the dashboard, for the current tab'],
  ]],
];

let state = null;      // { settings, lists, notes }
let currentTab = null; // { id, host } of the page behind the popup
let editingNote = null;

R.applyStyles(document);
init();

async function init() {
  // Anything wider than the popup is the options page in a full tab.
  const ownTab = await chrome.tabs.getCurrent();
  document.body.classList.toggle('full', Boolean(ownTab));
  if (!ownTab) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    try {
      const url = new URL(tab.url);
      if (/^https?:$/.test(url.protocol)) currentTab = { id: tab.id, host: url.hostname, href: url.href };
    } catch { /* browser page: no site section */ }
  }
  buildShields();
  buildSettings();
  wire();
  await refresh();
  await refreshStats();
  await renderDownloads();
  if (location.hash) selectTab(location.hash.slice(1));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.downloads) renderDownloads();
    if (area !== 'local') return;
    if (changes.settings || changes.lists || changes.notes || changes.consent) refresh();
    if (changes.stats) refreshStats();
  });
  // Asking for the site summary also brings the counters up to date.
  if (currentTab) refreshSummary();
}

async function refresh() {
  state = await S.load();
  const { settings, consented } = state;
  $('setup').hidden = consented;
  document.body.classList.toggle('needs-setup', !consented);
  $('master').checked = !settings.paused;
  $('master-label').textContent = settings.paused ? 'Paused' : 'On';
  document.body.classList.toggle('paused', settings.paused);
  for (const [name] of SHIELDS) $(`shield-${name}`).checked = settings.shields[name];
  for (const [, fields] of FIELDS) {
    for (const [name, , , choices] of fields) {
      if (choices) $(name).value = settings[name]; else $(name).checked = settings[name];
    }
  }
  $('autoDeepScan').checked = settings.autoDeepScan;
  renderSite();
  renderLists();
  renderKey();
}

// ───────────────────────────── Dashboard ─────────────────────────────

const toggle = (id, title, detail, onchange) =>
  h('label.row', {}, h('span', {}, h('b', {}, title), detail && h('small', {}, detail)), h('input', { type: 'checkbox', role: 'switch', id, onchange }));

function buildShields() {
  $('shields').append(...SHIELDS.map(([name, title, detail]) =>
    toggle(`shield-${name}`, title, detail, (event) => S.updateSettings((settings) => { settings.shields[name] = event.target.checked; }))));
}

async function refreshStats() {
  const stats = await S.getStats();
  $('counters').replaceChildren(...COUNTER_LABELS.map(([name, label]) =>
    h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, stats.today[name].toLocaleString()), h('td', {}, stats.total[name].toLocaleString()))));
}

function analyze(href, text = '') {
  const { ratings } = S.contentConfig(state, '');
  return H.analyzeLink({ href, rawHref: href, text, allow: state.lists.allow, block: state.lists.block, ratings });
}

function scan(link) {
  const box = $('scan-result');
  const result = analyze(link.href, link.text);
  box.hidden = false;
  if (!result.ok) { box.replaceChildren(h('p.pl-none', {}, result.error)); return; }
  S.addStats({ linksChecked: 1 });
  const details = h('div');
  const web = /^https?:/.test(result.target);
  box.replaceChildren(R.render(result),
    h('div.buttons', {},
      h('button.pl-button.pl-small', { type: 'button', onclick: (event) => { event.target.disabled = true; details.append(R.inspect(result.target)); } }, 'Inspect'),
      web && h('button.pl-button.pl-small', { type: 'button', onclick: () => openNote(result.registrable) }, 'Rate or add a note')),
    details);
  if (web) box.append(createDeepScan(() => result.target));
}

/** Opens a page of the extension. The popup closes, because the new tab takes focus. */
const openPage = (path) => chrome.tabs.create({ url: chrome.runtime.getURL(path) });

async function renderDownloads() {
  const { downloads = [] } = await chrome.storage.session.get('downloads');
  $('downloads').hidden = !downloads.length;
  $('download-list').replaceChildren(...downloads.slice(0, 3).map(({ id, result }) =>
    h('li', {}, h(`button.pl-${result.level}`, { type: 'button', onclick: () => openPage(`files/files.html#${id}`) },
      h('span', {}, R.visible(result.name)), h('span', {}, result.label)))));
}

function renderSite() {
  if (!currentTab) return;
  const { host, href } = currentTab;
  const paused = H.findDomain(host, state.lists.pausedSites);
  const result = analyze(href);
  const rated = H.findDomain(host, Object.keys(state.notes));
  $('site').hidden = false;
  $('site-host').textContent = H.toUnicodeHost(host.replace(/^www\./, ''));
  $('site-tag').className = `tag ${result.tag}`;
  $('site-tag').textContent = result.tagLabel + (rated && state.notes[rated].rating ? ` · you: ${state.notes[rated].rating}/5` : '');
  $('site-pause').textContent = paused ? 'Resume on this site' : 'Pause on this site';
  $('site-pause').onclick = async () => {
    await (paused ? S.removeFromList('pausedSites', paused) : S.addToList('pausedSites', host));
    // Reload only after the browser has the new rules, or the old ones apply once more.
    await chrome.runtime.sendMessage({ type: 'state:apply' }).catch(() => {});
    chrome.tabs.reload(currentTab.id);
  };
  $('site-note').onclick = () => openNote(host);
  if (paused || state.settings.paused || !state.settings.shields.privacy) {
    $('site-summary').textContent = paused ? 'All shields are paused on this site.' : '';
    $('site-trackers').hidden = true;
  }
}

async function refreshSummary() {
  let summary = null;
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'privacy:site', tabId: currentTab.id });
    summary = reply?.ok ? reply.value : null;
  } catch { /* worker restarting */ }
  const { settings, lists } = state;
  if (!settings.siteSummary || settings.paused || !settings.shields.privacy || H.findDomain(currentTab.host, lists.pausedSites)) return;
  if (!summary) { $('site-summary').textContent = 'The browser limits how often this can be read. Try again in a few minutes.'; return; }
  const parts = [summary.blocked ? `${summary.blocked} tracker ${summary.blocked === 1 ? 'request' : 'requests'} blocked on this page` : 'No blocked trackers recorded for this page'];
  if (summary.cleaned) parts.push(`${summary.cleaned} ${summary.cleaned === 1 ? 'address' : 'addresses'} cleaned`);
  $('site-summary').textContent = parts.join(', ') + '.';
  $('site-trackers').hidden = !summary.trackers.length;
  $('tracker-list').replaceChildren(...summary.trackers.map(({ name, count }) => h('li', {}, h('span', {}, name), h('span', {}, String(count)))));
}

// ───────────────────────────── Lists & notes ─────────────────────────────

const emptyRow = (text) => h('li.empty', {}, text);
const LIST_EMPTY = { allow: 'Nothing allowed yet.', block: 'Nothing blocked yet.', pausedSites: 'No paused sites.' };

function renderLists() {
  for (const name of S.LIST_NAMES) {
    const domains = state.lists[name];
    $(`${name}-count`).textContent = domains.length || '';
    $(`${name}-list`).replaceChildren(...(domains.length ? domains.map((domain) =>
      h('li', {}, h('span.name', {}, H.toUnicodeHost(domain)),
        h('button.pl-button.pl-plain.pl-small', { type: 'button', 'aria-label': `Remove ${domain}`, onclick: () => S.removeFromList(name, domain) }, 'Remove')))
      : [emptyRow(LIST_EMPTY[name])]));
  }
  const notes = Object.entries(state.notes).sort(([a], [b]) => a.localeCompare(b));
  $('notes-count').textContent = notes.length || '';
  $('notes-list').replaceChildren(...(notes.length ? notes.map(([domain, { rating, note }]) =>
    h('li', {}, h('span.name', {}, H.toUnicodeHost(domain), (rating || note) && h('small', {}, [rating && `${rating}/5`, note].filter(Boolean).join(' – '))),
      h('span.side', {},
        h('button.pl-button.pl-plain.pl-small', { type: 'button', 'aria-label': `Edit note for ${domain}`, onclick: () => openNote(domain) }, 'Edit'),
        h('button.pl-button.pl-plain.pl-small', { type: 'button', 'aria-label': `Remove note for ${domain}`, onclick: () => S.setNote(domain, {}) }, 'Remove'))))
    : [emptyRow('No ratings or notes yet.')]));
}

function openNote(input) {
  const domain = H.normalizeDomain(input);
  if (!domain) return false;
  editingNote = domain;
  const existing = state.notes[domain];
  $('note-title').textContent = H.toUnicodeHost(domain);
  $('note-text').value = existing?.note ?? '';
  document.querySelector(`[name="rating"][value="${existing?.rating ?? 0}"]`).checked = true;
  $('note-form').hidden = false;
  selectTab('lists');
  $('note-text').focus();
  return true;
}

function selectTab(name) {
  const known = ['home', 'lists', 'settings'];
  if (!known.includes(name)) return;
  for (const id of known) {
    $(id).hidden = id !== name;
    $(`tab-${id}`).setAttribute('aria-selected', String(id === name));
    $(`tab-${id}`).tabIndex = id === name ? 0 : -1;
  }
}

async function exportBackup() {
  const blob = new Blob([JSON.stringify(await S.exportBackup(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: `nobite-backup-${S.today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  $('backup-status').textContent = 'Backup saved to your downloads.';
}

async function importBackup(file) {
  try {
    if (file.size > S.LIMITS.importBytes) throw new Error('That file is too large to be a Nobite backup.');
    const n = await S.importBackup(await file.text());
    $('backup-status').textContent = `Imported settings, ${n.allow} allowed, ${n.block} blocked, ${n.pausedSites} paused and ${n.notes} notes.`;
  } catch (error) {
    $('backup-status').textContent = error.message;
  }
}

// ───────────────────────────── Settings ─────────────────────────────

function buildSettings() {
  $('settings-fields').append(...FIELDS.map(([title, fields], index) =>
    h(index ? 'section.block' : 'section', {}, h('h2', {}, title), ...fields.map(([name, label, detail, choices]) => {
      const save = (value) => S.updateSettings((settings) => { settings[name] = value; });
      if (!choices) return toggle(name, label, detail, (event) => save(event.target.checked));
      return h('label.row', {}, h('span', {}, h('b', {}, label), detail && h('small', {}, detail)),
        h('select', { id: name, onchange: (event) => save(event.target.value) }, ...choices.map(([value, text]) => h('option', { value }, text))));
    }))));
}

async function renderKey() {
  const key = await S.getVirusTotalKey();
  $('key-input').placeholder = key ? `Saved, ends in ${key.slice(-4)}` : '64-character API key';
  $('key-save').textContent = key ? 'Replace' : 'Save';
  $('key-status').replaceChildren(...(key ? [h('button.pl-button.pl-plain.pl-small', { type: 'button', onclick: async () => { await S.setVirusTotalKey(''); renderKey(); } }, 'Remove key')] : []));
}

// ───────────────────────────── Events ─────────────────────────────

function wire() {
  for (const id of ['open-setup', 'data-use']) $(id).addEventListener('click', () => openPage('welcome/welcome.html'));
  $('check-email').addEventListener('click', () => openPage('email/email.html'));
  $('check-file').addEventListener('click', () => openPage('files/files.html'));
  $('master').addEventListener('change', (event) => S.updateSettings((settings) => { settings.paused = !event.target.checked; }));

  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab.getAttribute('aria-controls')));
    tab.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const next = tabs[(index + step + tabs.length) % tabs.length];
      selectTab(next.getAttribute('aria-controls'));
      next.focus();
    });
  });

  // Copying a link out of an email pastes only its *visible text*, which is what a
  // deceptive link lies about. The HTML on the clipboard has the real address.
  let richLink = null;
  $('scan-input').addEventListener('paste', (event) => {
    richLink = null;
    const html = event.clipboardData.getData('text/html');
    if (!html) return;
    const anchors = new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]');
    const href = anchors.length === 1 ? anchors[0].getAttribute('href') : '';
    if (!/^https?:/i.test(href)) return;
    event.preventDefault();
    richLink = { href, text: anchors[0].textContent.trim() };
    event.target.value = href;
    $('scan-hint').textContent = 'Read the real address behind the copied link.';
    scan(richLink);
  });
  $('scan-input').addEventListener('input', () => { richLink = null; });
  $('scan').addEventListener('submit', (event) => {
    event.preventDefault();
    const value = $('scan-input').value.trim();
    if (value) scan(richLink ?? H.parsePastedLink(value));
  });

  $('list-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const action = event.submitter?.value ?? 'allow';
    const input = $('list-domain').value;
    const ok = action === 'note' ? openNote(input) : await S.addToList(action, input);
    $('list-problem').textContent = ok ? '' : 'Enter a domain such as example.com.';
    if (ok) $('list-domain').value = '';
  });
  $('note-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const rating = Number(new FormData(event.target).get('rating'));
    await S.setNote(editingNote, { rating, note: $('note-text').value });
    $('note-form').hidden = true;
  });
  $('note-cancel').addEventListener('click', () => { $('note-form').hidden = true; });

  $('export').addEventListener('click', exportBackup);
  $('import').addEventListener('click', async () => {
    // A file picker takes focus, which closes the popup before the file arrives.
    if (document.body.classList.contains('full')) $('import-file').click();
    else { await openPage('popup/popup.html#lists'); window.close(); }
  });
  $('import-file').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (file) await importBackup(file);
    event.target.value = '';
  });

  $('key-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!$('key-input').value.trim()) return;
    try {
      await S.setVirusTotalKey($('key-input').value);
      $('key-input').value = '';
      await renderKey();
    } catch (error) { $('key-status').textContent = error.message; }
  });
  $('autoDeepScan').addEventListener('change', (event) => S.updateSettings((settings) => { settings.autoDeepScan = event.target.checked; }));
  $('reset-stats').addEventListener('click', async (event) => { await S.resetStats(); event.target.textContent = 'Counters reset'; });
}
