/**
 * shared/storage.js — the only module that touches chrome.storage.
 *
 * Used by the service worker, popup and warning page. Content scripts never load
 * it: the service worker restricts storage to extension contexts, then sends
 * pages a reduced snapshot (see contentConfig). A compromised page process
 * therefore cannot read the VirusTotal key or personal notes.
 *
 * Stored in chrome.storage.local (this device, never synced):
 *   settings  toggles and display options
 *   lists     { allow: [], block: [], pausedSites: [] }
 *   notes     { domain: { rating: 0..5, note, updated } }
 *   stats     { total: {...}, today: {...}, day: 'YYYY-MM-DD' }
 *   secrets   { virusTotalKey }   kept apart so exports cannot include it
 *   consent   { version, date }   kept apart so an imported backup cannot grant it
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  if (root.storage) return;
  const H = root.heuristics;

  const LIST_NAMES = ['allow', 'block', 'pausedSites'];
  const COUNTERS = ['linksChecked', 'threatsWarned', 'filesChecked', 'mailsChecked', 'trackersBlocked', 'urlsCleaned', 'spamHidden', 'popupsHidden'];
  const LIMITS = { listEntries: 5000, notes: 5000, noteLength: 500, importBytes: 2_000_000 };

  // Raise this when the extension starts to read, store or send something new, and
  // update welcome.html. Everyone is then asked again before anything runs.
  //   1  links, page text, search results, Deep Scan of addresses
  //   2  name, size and source of downloads, files the user picks, Deep Scan of fingerprints
  //   3  the emails opened in Gmail and Outlook on the web
  const DATA_PRACTICES = 3;

  const DEFAULT_SETTINGS = Object.freeze({
    paused: false,
    shields: Object.freeze({ links: true, mail: true, files: true, privacy: true, search: true, trust: true }),
    hoverBadge: 'external',  // external | all | risky
    downloadResults: 'all',  // all | risky | danger: which results appear by themselves
    mailResults: 'all',      // the same for emails
    ads: 'dim',              // off | dim | hide
    contentFarms: 'dim',     // off | dim | hide
    blockedResults: 'hide',  // dim | hide
    searchChips: true,
    trustTags: true,
    siteSummary: true,
    hidePopups: false,
    autoDeepScan: false,
  });
  // Every accepted value, so imports and messages cannot store anything else.
  const CHOICES = {
    hoverBadge: ['external', 'all', 'risky'],
    downloadResults: ['all', 'risky', 'danger'],
    mailResults: ['all', 'risky', 'danger'],
    ads: ['off', 'dim', 'hide'],
    contentFarms: ['off', 'dim', 'hide'],
    blockedResults: ['dim', 'hide'],
  };

  const zeroCounters = () => Object.fromEntries(COUNTERS.map((name) => [name, 0]));
  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

  // ───────────────────────── Validation ─────────────────────────

  function cleanSettings(input) {
    const source = isObject(input) ? input : {};
    const out = { shields: {} };
    for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
      if (key === 'shields') continue;
      const value = Object.hasOwn(source, key) ? source[key] : undefined;
      if (CHOICES[key]) out[key] = CHOICES[key].includes(value) ? value : fallback;
      else out[key] = typeof value === 'boolean' ? value : fallback;
    }
    const shields = isObject(source.shields) ? source.shields : {};
    for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS.shields)) {
      out.shields[key] = typeof shields[key] === 'boolean' ? shields[key] : fallback;
    }
    return out;
  }

  function cleanList(input) {
    if (!Array.isArray(input)) return [];
    const domains = input.slice(0, LIMITS.listEntries).map((entry) => H.normalizeDomain(entry)).filter(Boolean);
    return [...new Set(domains)].sort();
  }

  function cleanLists(input) {
    const source = isObject(input) ? input : {};
    const lists = Object.fromEntries(LIST_NAMES.map((name) => [name, cleanList(source[name])]));
    const blocked = new Set(lists.block);
    lists.allow = lists.allow.filter((domain) => !blocked.has(domain)); // never both
    return lists;
  }

  function cleanNote(input) {
    if (!isObject(input)) return null;
    const rating = Number.isInteger(input.rating) && input.rating >= 1 && input.rating <= 5 ? input.rating : 0;
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, LIMITS.noteLength) : '';
    if (!rating && !note) return null;
    return { rating, note, updated: Number.isFinite(input.updated) ? input.updated : Date.now() };
  }

  function cleanNotes(input) {
    const out = {};
    if (!isObject(input)) return out;
    for (const [key, value] of Object.entries(input).slice(0, LIMITS.notes)) {
      const domain = H.normalizeDomain(key);
      const note = cleanNote(value);
      if (domain && note) out[domain] = note;
    }
    return out;
  }

  // ───────────────────────── Read / write ───────────────────────

  async function load() {
    const raw = await chrome.storage.local.get(['settings', 'lists', 'notes', 'consent']);
    return {
      settings: cleanSettings(raw.settings), lists: cleanLists(raw.lists), notes: cleanNotes(raw.notes),
      consented: raw.consent?.version === DATA_PRACTICES,
      agreedBefore: Boolean(raw.consent),
    };
  }

  // The popup, warning page and service worker can write at the same moment.
  // Web Locks are shared by every context of the extension, so a
  // read-modify-write inside the lock cannot lose somebody else's change.
  let chain = Promise.resolve();
  function exclusive(task) {
    if (globalThis.navigator?.locks) return navigator.locks.request('nobite-storage', task);
    return (chain = chain.then(task, task));
  }

  function mutate(key, clean, change) {
    return exclusive(async () => {
      const value = clean((await chrome.storage.local.get(key))[key]);
      const next = clean(change(value) ?? value);
      await chrome.storage.local.set({ [key]: next });
      return next;
    });
  }

  /** Records that the user agreed to the data practices described on the welcome page. */
  const agree = () => exclusive(() => chrome.storage.local.set({ consent: { version: DATA_PRACTICES, date: today() } }));

  const updateSettings = (change) => mutate('settings', cleanSettings, change);

  /** Adds a domain to one list. Allow and block are mutually exclusive. */
  function addToList(name, input) {
    const domain = H.normalizeDomain(input);
    if (!domain || !LIST_NAMES.includes(name)) return Promise.resolve(null);
    return mutate('lists', cleanLists, (lists) => {
      lists[name].push(domain);
      const opposite = { allow: 'block', block: 'allow' }[name];
      if (opposite) lists[opposite] = lists[opposite].filter((d) => d !== domain);
    }).then(() => domain);
  }

  const removeFromList = (name, domain) =>
    mutate('lists', cleanLists, (lists) => { if (lists[name]) lists[name] = lists[name].filter((d) => d !== domain); });

  /** Saves a note, or removes it when both rating and text are empty. */
  function setNote(input, value) {
    const domain = H.normalizeDomain(input);
    if (!domain) return Promise.resolve(null);
    return mutate('notes', cleanNotes, (notes) => {
      const note = cleanNote({ ...value, updated: Date.now() });
      if (note) notes[domain] = note; else delete notes[domain];
    }).then(() => domain);
  }

  // ───────────────────────── Statistics ─────────────────────────

  /** Local calendar day, so "today" matches the user's clock. */
  const today = (date = new Date()) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

  function cleanStats(input) {
    const pick = (source) => Object.fromEntries(COUNTERS.map((name) => [name, Math.max(0, Math.floor(Number(source?.[name]) || 0))]));
    const sameDay = input?.day === today();
    return { day: today(), total: pick(input?.total), today: sameDay ? pick(input?.today) : zeroCounters() };
  }

  const getStats = async () => cleanStats((await chrome.storage.local.get('stats')).stats);

  function addStats(delta) {
    const entries = COUNTERS.map((name) => [name, Math.min(10_000, Math.max(0, Math.floor(Number(delta?.[name]) || 0)))]).filter(([, n]) => n);
    if (!entries.length) return Promise.resolve();
    return mutate('stats', cleanStats, (stats) => {
      for (const [name, n] of entries) { stats.total[name] += n; stats.today[name] += n; }
    });
  }

  const resetStats = () => exclusive(() => chrome.storage.local.remove('stats'));

  // ───────────────────────── Secrets ────────────────────────────

  const getVirusTotalKey = async () => (await chrome.storage.local.get('secrets')).secrets?.virusTotalKey ?? '';

  async function setVirusTotalKey(input) {
    const key = String(input ?? '').trim();
    if (key && !/^[0-9a-f]{64}$/i.test(key)) throw new Error('A VirusTotal key is 64 characters, using only 0–9 and a–f.');
    await exclusive(() => (key ? chrome.storage.local.set({ secrets: { virusTotalKey: key } }) : chrome.storage.local.remove('secrets')));
  }

  // ───────────────────────── Backup ─────────────────────────────

  /** Backup without the API key or counters, so the file is safe to share. */
  async function exportBackup() {
    const { settings, lists, notes } = await load();
    return { app: 'nobite', version: 1, exported: new Date().toISOString(), settings, lists, notes };
  }

  /**
   * Restores a backup. Lists and notes merge with what is there; settings are
   * replaced. On conflict the imported allow/block choice wins.
   */
  async function importBackup(text) {
    if (typeof text !== 'string' || text.length > LIMITS.importBytes) throw new Error('That file is too large to be a Nobite backup.');
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
    if (!isObject(data) || data.app !== 'nobite') throw new Error('That file is not a Nobite backup.');
    const incoming = { lists: cleanLists(data.lists), notes: cleanNotes(data.notes) };

    if (isObject(data.settings)) await updateSettings(() => cleanSettings(data.settings));
    await mutate('lists', cleanLists, (lists) => {
      const allow = new Set(incoming.lists.allow), block = new Set(incoming.lists.block);
      return {
        allow: [...lists.allow.filter((d) => !block.has(d)), ...allow],
        block: [...lists.block.filter((d) => !allow.has(d)), ...block],
        pausedSites: [...lists.pausedSites, ...incoming.lists.pausedSites],
      };
    });
    await mutate('notes', cleanNotes, (notes) => ({ ...notes, ...incoming.notes }));
    return {
      allow: incoming.lists.allow.length, block: incoming.lists.block.length,
      pausedSites: incoming.lists.pausedSites.length, notes: Object.keys(incoming.notes).length,
    };
  }

  // ───────────────────────── Snapshot for pages ─────────────────

  /**
   * What a content script may know: settings, lists and numeric ratings.
   * Note text and the API key are left out on purpose.
   */
  function contentConfig({ settings, lists, notes, consented }, topHost) {
    const ratings = {};
    const noted = [];
    for (const [domain, entry] of Object.entries(notes)) {
      if (entry.rating) ratings[domain] = entry.rating;
      if (entry.note) noted.push(domain);
    }
    return {
      settings: consented ? settings : { ...settings, paused: true },
      allow: lists.allow, block: lists.block, ratings, noted,
      sitePaused: Boolean(topHost && H.findDomain(topHost, lists.pausedSites)),
    };
  }

  root.storage = Object.freeze({
    DEFAULT_SETTINGS, LIST_NAMES, COUNTERS, LIMITS,
    load, agree, updateSettings, addToList, removeFromList, setNote,
    getStats, addStats, resetStats, today,
    getVirusTotalKey, setVirusTotalKey,
    exportBackup, importBackup, contentConfig,
    cleanSettings, cleanLists, cleanNotes,
  });
})();
