/**
 * lib/settings.js — one small JSON file in the user's profile. No history is kept.
 * Everything read from disk is checked, so a damaged file falls back to defaults.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { heuristics: H } = globalThis.Nobite;

// Raise this when the app starts to read, store or send something new, and update
// the setup text in pages/home.html. Everyone is then asked again.
//   1  links from other programs, copied links, new downloads
//   2  copied emails and messages
const DATA_PRACTICES = 2;

const DEFAULTS = Object.freeze({
  agreed: 0,         // the DATA_PRACTICES version the user agreed to
  paused: false,
  links: true,       // links other apps hand to Nobite
  copied: true,      // links, emails and messages on the clipboard
  downloads: true,   // new files in the Downloads folder
  startup: true,     // start with the computer
  browser: '',       // the program that opens links after the check
  trusted: Object.freeze([]),
  key: '',           // VirusTotal key, encrypted by the system for this user
});

function clean(input) {
  const source = typeof input === 'object' && input !== null ? input : {};
  const out = {};
  for (const [name, fallback] of Object.entries(DEFAULTS)) {
    const value = Object.hasOwn(source, name) ? source[name] : undefined;
    if (Array.isArray(fallback)) out[name] = [...new Set((Array.isArray(value) ? value : []).slice(0, 2000).map((entry) => H.normalizeDomain(entry)).filter(Boolean))].sort();
    else out[name] = typeof value === typeof fallback ? value : fallback;
  }
  return out;
}

function open(folder) {
  const file = path.join(folder, 'settings.json');
  let data;
  try { data = clean(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { data = clean(null); }
  return {
    get: () => data,
    agreed: () => data.agreed === DATA_PRACTICES,
    update(change) {
      data = clean({ ...data, ...change });
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(`${file}.new`, JSON.stringify(data, null, 2)); // then swap, so a crash cannot leave half a file
      fs.renameSync(`${file}.new`, file);
      return data;
    },
  };
}

module.exports = { open, clean, DEFAULTS, DATA_PRACTICES };
