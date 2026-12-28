/** lib/downloads.js — notices new files in the Downloads folder once they are complete. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

// Browsers save under these endings first and rename the file when it is done.
const UNFINISHED = /\.(crdownload|part|partial|download|opdownload|tmp|!ut|aria2)$|^~\$|^\.|^(desktop\.ini|thumbs\.db)$/i;
const LONGEST_WAIT = 30 * 60_000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms).unref());

/** Resolves to the file's details once its size has stopped changing, or null. */
async function settled(file, step) {
  let last = null;
  for (const end = Date.now() + LONGEST_WAIT; Date.now() < end;) {
    let now;
    try { now = await fs.promises.stat(file); } catch { return null; } // deleted or renamed meanwhile
    if (!now.isFile()) return null;
    if (last && now.size === last.size && now.mtimeMs === last.mtimeMs) {
      try { await (await fs.promises.open(file, 'r')).close(); return now; } catch (error) { if (error.code === 'ENOENT') return null; /* otherwise still locked */ }
    }
    last = now;
    await sleep(step);
  }
  return null;
}

/** Calls found(path) for each new or replaced file. Files that are already there are ignored. */
function watch(folder, found, { step = 700 } = {}) {
  const pending = new Set();
  const seen = new Map();
  let watcher;
  try { fs.mkdirSync(folder, { recursive: true }); watcher = fs.watch(folder); } catch { return null; }
  watcher.on('error', () => watcher.close()); // the folder was moved or its drive removed
  watcher.on('change', async (_type, name) => {
    if (!name || UNFINISHED.test(String(name)) || pending.has(name)) return;
    pending.add(name);
    const file = path.join(folder, String(name));
    const details = await settled(file, step);
    pending.delete(name);
    if (!details) return;
    const mark = `${details.size} ${details.mtimeMs}`;
    if (seen.get(name) === mark) return;
    if (seen.size > 500) seen.clear();
    seen.set(name, mark);
    found(file);
  });
  return watcher;
}

/** The address in the note that browsers attach to a download ("Zone.Identifier"). */
function parseZone(text) {
  for (const name of ['HostUrl', 'ReferrerUrl']) {
    const url = text.match(new RegExp(`^${name}=(https?://\\S+)`, 'im'))?.[1];
    if (url) return url.slice(0, 8192);
  }
  return '';
}

/**
 * The addresses in the note macOS keeps with a download. It is a small binary property list:
 * an array of texts, the file's own address first. Only plain texts (type 5) can be addresses.
 */
function parseWhereFroms(data) {
  if (data.length < 40 || data.toString('latin1', 0, 6) !== 'bplist') return '';
  const end = data.length - 32, offsetSize = data[end + 6], count = Number(data.readBigUInt64BE(end + 8)), table = Number(data.readBigUInt64BE(end + 24));
  for (let index = 0; index < Math.min(count, 20); index++) {
    const at = data.readUIntBE(table + index * offsetSize, offsetSize);
    if (data[at] >> 4 !== 5) continue;
    let length = data[at] & 15, start = at + 1;
    if (length === 15) { const size = 1 << (data[start] & 15); length = data.readUIntBE(start + 1, size); start += 1 + size; }
    const text = data.toString('latin1', start, start + Math.min(length, 8192));
    if (/^https?:\/\//i.test(text)) return text;
  }
  return '';
}

async function sourceOf(file) {
  if (process.platform === 'darwin') {
    const hex = await new Promise((done) => execFile('/usr/bin/xattr', ['-px', 'com.apple.metadata:kMDItemWhereFroms', file], { timeout: 5000 }, (error, stdout) => done(error ? '' : stdout)));
    try { return parseWhereFroms(Buffer.from(hex.replace(/\s/g, ''), 'hex')); } catch { return ''; }
  }
  if (process.platform !== 'win32') return ''; // browsers on Linux leave no note
  try { return parseZone(await fs.promises.readFile(`${file}:Zone.Identifier`, 'utf8')); } catch { return ''; }
}

module.exports = { watch, sourceOf, parseZone, parseWhereFroms, UNFINISHED };
