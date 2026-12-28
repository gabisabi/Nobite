/**
 * lib/browsers_linux.js — browsers on Linux, found through their .desktop files.
 * A browser's "path" is the path of that file.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');

const OURS = 'nobite.desktop';
const WEB = 'x-scheme-handler/https';

function folders(env = process.env) {
  const home = env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share');
  const shared = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':');
  const extra = [path.join(home, 'flatpak/exports/share'), '/var/lib/flatpak/exports/share', '/var/lib/snapd/desktop'];
  return [...new Set([home, ...shared, ...extra])].filter(Boolean).map((folder) => path.join(folder, 'applications'));
}

/** The [Desktop Entry] part of the file as an object. */
function parse(text) {
  const entry = {};
  let inside = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('[')) { inside = line.trim() === '[Desktop Entry]'; continue; }
    const match = inside && line.match(/^([\w-]+)\s*=\s*(.*?)\s*$/);
    if (match) entry[match[1]] = match[2].replace(/\\([sntr\\])/g, (_, code) => ({ s: ' ', n: '\n', t: '\t', r: '\r', '\\': '\\' })[code]);
  }
  return entry;
}

/** An Exec line as a list of arguments, with the address in the place marked for it. No shell is involved. */
function argumentsOf(exec, href) {
  const out = [];
  let placed = false;
  for (const [part] of exec.matchAll(/(?:"(?:\\.|[^"\\])*"|[^\s"])+/g)) {
    if (/^%[uUfF]$/.test(part)) { if (!placed) out.push(href); placed = true; continue; }
    if (/^%[a-zA-Z]$/.test(part)) continue; // icon, translated name and other things a browser does not need
    out.push(part.replace(/"((?:\\.|[^"\\])*)"/g, (_, inner) => inner.replace(/\\(.)/g, '$1')).replace(/%%/g, '%'));
  }
  if (!placed) out.push(href);
  return out;
}

const read = (file) => { try { return parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

async function list() {
  const seen = new Set([OURS]), found = [];
  for (const folder of folders()) {
    let names = [];
    try { names = fs.readdirSync(folder); } catch { continue; }
    for (const name of names) {
      if (!name.endsWith('.desktop') || seen.has(name)) continue;
      const entry = read(path.join(folder, name));
      if (!entry) continue;
      seen.add(name); // the first folder wins, as it does for the desktop itself
      if (entry.Hidden === 'true' || entry.NoDisplay === 'true' || !entry.Exec || !entry.MimeType?.split(';').includes(WEB)) continue;
      found.push({ name: entry.Name || name.replace(/\.desktop$/, ''), path: path.join(folder, name) });
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

const run = (...args) => new Promise((done) => execFile('xdg-mime', args, { timeout: 8000 }, (error, stdout) => done(error ? '' : String(stdout).trim())));

async function current() {
  const id = await run('query', 'default', WEB);
  if (id === OURS) return { ours: true, path: '' };
  const file = /^[\w.@+-]+\.desktop$/.test(id) && folders().map((folder) => path.join(folder, id)).find((name) => fs.existsSync(name));
  return { ours: false, path: file || '' };
}

function command(program, href) {
  const [name, ...args] = argumentsOf(read(program)?.Exec ?? '', href);
  return [name, args];
}

const isNobite = (program) => path.basename(program) === OURS;
const makeDefault = () => run('default', OURS, 'x-scheme-handler/http', WEB);

module.exports = { list, current, command, isNobite, makeDefault, parse, argumentsOf };
