/**
 * background/service_worker.js — coordination only: turns settings into
 * declarativeNetRequest state, keeps the badge and counters, opens the warning
 * page, checks finished downloads, and runs Deep Scans the user asks for.
 *
 * The browser stops this worker whenever it is idle, so nothing important lives
 * in variables. Durable data is in storage.local, short-lived data in
 * storage.session (memory only, cleared when the browser closes).
 */
'use strict';
importScripts('../shared/heuristics.js', '../shared/files.js', '../shared/storage.js', 'deep_scan.js');

const { heuristics: H, files: F, storage: S, deepScan } = globalThis.Nobite;

const RULESET = 'privacy_rules';
const FIRST_BLOCK_RULE = 1000;     // in privacy_rules.json: below = strip, from here = block
const HARVEST_ALARM = 'harvest';

// Content scripts must ask us for settings instead of reading storage directly.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// ───────────────────────────── Settings -> browser state ─────────────────────

async function applyState() {
  const state = await S.load();
  const { settings, lists, consented } = state;
  const on = consented && !settings.paused;
  const privacyOn = on && settings.shields.privacy;

  const enabled = (await chrome.declarativeNetRequest.getEnabledRulesets()).includes(RULESET);
  if (enabled !== privacyOn) {
    await chrome.declarativeNetRequest.updateEnabledRulesets(
      privacyOn ? { enableRulesetIds: [RULESET] } : { disableRulesetIds: [RULESET] });
  }

  // Touch the dynamic rules only when they differ. Installing them again, even
  // unchanged, makes Chromium forget which open pages allowAllRequests exempts.
  const wanted = pausedSiteRules(lists.pausedSites);
  const current = await chrome.declarativeNetRequest.getDynamicRules();
  const domains = (rules) => rules.map(({ condition }) => [...(condition.requestDomains ?? condition.initiatorDomains)].sort().join()).join('|');
  if (current.length !== wanted.length || domains(current) !== domains(wanted)) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: current.map((rule) => rule.id), addRules: wanted });
  }

  // The browser keeps the per-tab blocked count on the badge by itself.
  await chrome.declarativeNetRequest.setExtensionActionOptions({ displayActionCountAsBadgeText: privacyOn });
  await chrome.action.setBadgeBackgroundColor({ color: on ? '#3a5f8a' : '#6b7280' });
  await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setBadgeText({ text: on ? '' : 'off' });
  await chrome.action.setTitle({ title: !consented ? 'Nobite: finish setup' : on ? 'Nobite' : 'Nobite (paused)' });

  for (const tab of await chrome.tabs.query({})) {
    const host = hostOf(tab.url);
    if (!host) continue;
    const config = S.contentConfig(state, host);
    chrome.tabs.sendMessage(tab.id, { type: 'config:changed', config }).catch(() => { /* no content script there */ });
    markTab(tab.id, config.sitePaused && on);
  }
}

/**
 * High-priority rules that switch every other rule off on paused sites. Both are
 * needed. The first covers the page and everything inside its frames, but
 * Chromium starts applying it a moment after the page begins loading, so early
 * requests slip past. The second covers the page's own requests from the start.
 */
function pausedSiteRules(sites) {
  if (!sites.length) return [];
  return [
    { id: 1, priority: 1000, action: { type: 'allowAllRequests' }, condition: { requestDomains: sites, resourceTypes: ['main_frame', 'sub_frame'] } },
    { id: 2, priority: 1000, action: { type: 'allow' }, condition: { initiatorDomains: sites } },
  ];
}

let applying = Promise.resolve();
const scheduleApply = () => (applying = applying.then(applyState, applyState).catch((error) => console.error('Nobite: could not apply settings', error)));

// Ask for agreement after installation, and after an update that changed what the
// extension does with data. Nothing runs until then.
chrome.runtime.onInstalled.addListener(async () => {
  await scheduleApply();
  if (!(await S.load()).consented) await chrome.tabs.create({ url: 'welcome/welcome.html' });
});
chrome.runtime.onStartup.addListener(scheduleApply);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.settings || changes.lists || changes.notes || changes.consent)) scheduleApply();
});

function hostOf(url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.hostname : '';
  } catch { return ''; }
}

const markedTabs = new Set();
function markTab(tabId, paused) {
  if (!paused && !markedTabs.has(tabId)) return;
  if (paused) markedTabs.add(tabId); else markedTabs.delete(tabId);
  chrome.action.setBadgeText({ tabId, text: paused ? 'off' : '' }).catch(() => { /* tab closed */ });
}

// ───────────────────────────── Counting what the rules did ───────────────────

let ruleNames = null;
async function loadRuleNames() {
  if (ruleNames) return ruleNames;
  const rules = await (await fetch(chrome.runtime.getURL('rules/privacy_rules.json'))).json();
  ruleNames = new Map(rules.map(({ id, condition }) =>
    [id, condition.requestDomains?.[0] ?? condition.urlFilter?.replace(/^\|\|/, '').split('/')[0] ?? `rule ${id}`]));
  return ruleNames;
}

/**
 * Adds newly fired rules to the counters and returns all recent matches. The
 * browser reports rule number, tab and time only, never which page or address.
 */
async function harvest() {
  const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({});
  const matches = rulesMatchedInfo.filter((match) => match.rule.rulesetId === RULESET);
  const { harvestedUntil = 0 } = await chrome.storage.session.get('harvestedUntil');
  const fresh = matches.filter((match) => match.timeStamp > harvestedUntil);
  if (fresh.length) {
    await chrome.storage.session.set({ harvestedUntil: Math.max(...fresh.map((match) => match.timeStamp)) });
    const blocked = fresh.filter((match) => match.rule.ruleId >= FIRST_BLOCK_RULE).length;
    await S.addStats({ trackersBlocked: blocked, urlsCleaned: fresh.length - blocked });
  }
  return matches;
}

let harvesting = Promise.resolve([]);
/** Serialised, so two callers never count the same match twice. */
const harvestOnce = () => (harvesting = harvesting.catch(() => []).then(harvest));

// Chrome keeps matches for five minutes after a page closes, so one alarm a
// minute after activity misses nothing and lets the worker sleep otherwise.
async function scheduleHarvest() {
  if (!(await chrome.alarms.get(HARVEST_ALARM))) await chrome.alarms.create(HARVEST_ALARM, { delayInMinutes: 1 });
}
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === HARVEST_ALARM) harvestOnce().catch(() => { /* over Chrome's call quota; the next run catches up */ });
});

/**
 * What was blocked on one page. This can run low: Chromium sometimes records a
 * page's earliest requests without a tab. The overall counters include those.
 */
async function siteSummary(tabId) {
  const [matches, names] = await Promise.all([harvestOnce(), loadRuleNames()]);
  const trackers = {};
  let cleaned = 0;
  for (const { rule, tabId: tab } of matches) {
    if (tab !== tabId) continue;
    if (rule.ruleId < FIRST_BLOCK_RULE) cleaned++;
    else { const name = names.get(rule.ruleId) ?? 'other'; trackers[name] = (trackers[name] ?? 0) + 1; }
  }
  const list = Object.entries(trackers).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  return { trackers: list, blocked: list.reduce((sum, t) => sum + t.count, 0), cleaned };
}

// ───────────────────────────── Warning page ──────────────────────────────────

const text = (value, limit) => (typeof value === 'string' ? value.slice(0, limit) : '');

/**
 * Opens the interstitial. The link travels through storage.session under a random
 * id, so the risky address never lands in browser history.
 */
async function openWarning({ link, newTab }, sender) {
  if (!sender.tab?.id || !hostOf(link?.href)) return false;
  const id = crypto.randomUUID();
  const { warnings = [] } = await chrome.storage.session.get('warnings');
  warnings.push({
    id, newTab: Boolean(newTab), pageHost: hostOf(sender.origin) || hostOf(sender.tab.url),
    link: { href: text(link.href, 8192), rawHref: text(link.rawHref, 8192), text: text(link.text, 400), downloadName: text(link.downloadName, 300) },
  });
  await chrome.storage.session.set({ warnings: warnings.slice(-30) });
  const url = chrome.runtime.getURL(`warning/warning.html#${id}`);
  if (newTab) await chrome.tabs.create({ url, index: sender.tab.index + 1, openerTabId: sender.tab.id });
  else await chrome.tabs.update(sender.tab.id, { url });
  return true;
}

// ───────────────────────────── Downloads ─────────────────────────────────────

/**
 * Checks the name and source of every finished download and says what it found
 * without being asked, because silence reads as "nothing wrong". The browser does
 * not let an extension read the file, so the result offers to check the contents.
 */
async function checkDownload(downloadId) {
  const state = await S.load();
  if (!state.consented || state.settings.paused || !state.settings.shields.files) return;
  const [item] = await chrome.downloads.search({ id: downloadId });
  if (!item?.filename || item.byExtensionId) return;
  // Files that a page builds itself have a blob: address, so use the page instead.
  const url = [item.finalUrl, item.url, item.referrer].find(hostOf) ?? '';
  if (url && H.findDomain(hostOf(url), state.lists.pausedSites)) return;
  const { ratings } = S.contentConfig(state, '');
  const result = F.checkDownload({ name: item.filename, size: item.fileSize, url, allow: state.lists.allow, block: state.lists.block, ratings });
  const entry = { id: crypto.randomUUID(), downloadId, result };
  const { downloads = [] } = await chrome.storage.session.get('downloads');
  await chrome.storage.session.set({ downloads: [entry, ...downloads].slice(0, 5) }); // memory only
  await S.addStats({ filesChecked: 1 });
  const { downloadResults } = state.settings;
  if (result.level === 'danger' || (result.level === 'caution' && downloadResults !== 'danger')) await showResult(entry.id);
  else if (result.level === 'safe' && downloadResults === 'all') await noteResult(result);
}

/** A warning gets its own window, so it shows whatever the user is looking at. */
async function showResult(id) {
  const url = chrome.runtime.getURL(`files/files.html#${id}`);
  const { resultWindow } = await chrome.storage.session.get('resultWindow');
  if (resultWindow) { // still open from the last download: use it again, the page lists both
    try {
      await chrome.tabs.update(resultWindow.tab, { url });
      await chrome.windows.update(resultWindow.id, { focused: true, state: 'normal' });
      return;
    } catch { /* closed meanwhile */ }
  }
  const { id: windowId, tabs } = await chrome.windows.create({ url, type: 'popup', width: 620, height: 780, focused: true, incognito: chrome.extension.inIncognitoContext });
  await chrome.storage.session.set({ resultWindow: { id: windowId, tab: tabs[0].id } });
}

/** A clean result gets a short note on the page the user is on. */
async function noteResult({ name }) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab) await chrome.tabs.sendMessage(tab.id, { type: 'download:clean', name }, { frameId: 0 }).catch(() => { /* no page there, such as a new tab */ });
}

let checking = Promise.resolve();
chrome.downloads.onChanged.addListener(({ id, state }) => {
  if (state?.current === 'complete') checking = checking.then(() => checkDownload(id)).catch((error) => console.error('Nobite: could not check a download', error));
});

// ───────────────────────────── Countdown memory ──────────────────────────────

/**
 * Remembers when a page's countdown was due to end, in memory only. A deadline
 * that has moved later by the next visit means the timer is not real.
 */
async function observeTimer({ key, deadline }) {
  if (typeof key !== 'string' || !Number.isFinite(deadline)) return null;
  const { timers = {} } = await chrome.storage.session.get('timers');
  const entries = Object.entries(timers).slice(-100);
  const previous = entries.find(([name]) => name === key)?.[1] ?? null;
  if (previous === null) await chrome.storage.session.set({ timers: Object.fromEntries([...entries, [text(key, 64), deadline]]) });
  return previous;
}

// ───────────────────────────── Deep Scan ─────────────────────────────────────

async function runDeepScan({ url, submit, provider = 'virustotal' }) {
  const service = Object.hasOwn(deepScan.providers, provider) ? deepScan.providers[provider] : null;
  if (!service || !hostOf(url)) return { status: 'error', message: 'Only http and https addresses can be scanned.' };
  const key = await S.getVirusTotalKey();
  if (!key) return { status: 'not_configured' };
  const target = new URL(url);
  target.hash = ''; // never needed by a scanner, and may hold private tokens
  return submit && service.submit ? service.submit(target.href, key) : service.lookup(target.href, key);
}

async function runFileScan({ sha256 }) {
  if (!/^[0-9a-f]{64}$/.test(sha256)) return { status: 'error' };
  const key = await S.getVirusTotalKey();
  return key ? deepScan.providers.virustotal.lookupFile(sha256, key) : { status: 'not_configured' };
}

// ───────────────────────────── Messages ──────────────────────────────────────

const fromExtensionPage = (sender) => Boolean(sender.url?.startsWith(chrome.runtime.getURL('')));

/** What content scripts may ask for. Assume a hostile page could forge any of these. */
const PAGE_MESSAGES = {
  async 'config:get'(_message, sender) {
    const config = S.contentConfig(await S.load(), hostOf(sender.tab?.url));
    if (sender.frameId === 0) {
      scheduleHarvest();
      markTab(sender.tab.id, config.sitePaused && !config.settings.paused);
    }
    return config;
  },
  async 'stats:add'({ delta }) {
    // Rule counters come from harvest() only.
    const { linksChecked, mailsChecked, threatsWarned, spamHidden, popupsHidden } = delta ?? {};
    await S.addStats({ linksChecked, mailsChecked, threatsWarned, spamHidden, popupsHidden });
    return true;
  },
  'warning:open': openWarning,
  'timer:observe': observeTimer,
  async 'list:add'({ list, domain }) { return list === 'allow' || list === 'block' ? S.addToList(list, domain) : null; },
  async 'list:remove'({ list, domain }) { return list === 'block' ? Boolean(await S.removeFromList('block', domain)) : null; },
};

/** Only the extension's own pages may use these. */
const EXTENSION_MESSAGES = {
  /** Resolves once the latest settings are in force, e.g. before reloading a tab. */
  'state:apply': () => scheduleApply(),
  'privacy:site': ({ tabId }) => siteSummary(tabId),
  'deepscan:run': runDeepScan,
  'deepscan:file': runFileScan,
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || typeof message?.type !== 'string') return false;
  const table = Object.hasOwn(PAGE_MESSAGES, message.type) ? PAGE_MESSAGES
    : fromExtensionPage(sender) && Object.hasOwn(EXTENSION_MESSAGES, message.type) ? EXTENSION_MESSAGES : null;
  if (!table) return false;
  Promise.resolve(table[message.type](message, sender))
    .then((value) => reply({ ok: true, value }), (error) => { console.error('Nobite:', message.type, error); reply({ ok: false }); });
  return true; // reply asynchronously
});
