/**
 * lib/browsers.js — which browsers are installed on Windows, and which one it uses.
 * Reads the registry with Windows' own reg.exe. Changes nothing.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const PROG_ID = 'NobiteURL'; // written by the installer
const LISTS = ['HKCU\\Software\\Clients\\StartMenuInternet', 'HKLM\\SOFTWARE\\Clients\\StartMenuInternet', 'HKLM\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet'];
const CHOICE = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice';

/** Runs "reg query" by its full path. Resolves to '' when the key does not exist. */
function query(key, ...options) {
  if (process.platform !== 'win32') return Promise.resolve('');
  const tool = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  return new Promise((done) => execFile(tool, ['query', key, ...options], { windowsHide: true, timeout: 5000, maxBuffer: 4e6 }, (error, stdout) => done(error ? '' : String(stdout))));
}

/** "reg query" output as [{ key, name, value }]. The default value's name is translated, so it becomes ''. */
function parse(output) {
  const rows = [];
  let key = '';
  for (const line of output.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) { key = line.trim(); continue; }
    const match = line.match(/^ {4}(.+?) {4}REG_(?:EXPAND_)?SZ {4}(.*)$/);
    if (match && key) rows.push({ key, name: /^\(.*\)$/.test(match[1]) ? '' : match[1], value: match[2].trim() });
  }
  return rows;
}

/** The program in a command such as "C:\…\chrome.exe" -- "%1". */
function programIn(command) {
  const match = String(command ?? '').match(/^\s*"([^"]+\.exe)"|^\s*(.+?\.exe)(?=\s|$)/i);
  return (match?.[1] ?? match?.[2] ?? '').replace(/%([^%]+)%/g, (whole, name) => process.env[name] ?? whole);
}

function browsersIn(output) {
  const found = new Map();
  for (const { key, name, value } of parse(output)) {
    const at = key.match(/\\StartMenuInternet\\([^\\]+)(\\shell\\open\\command)?$/i);
    if (!at || name || /^(iexplore\.exe|nobite)$/i.test(at[1])) continue;
    const entry = found.get(at[1]) ?? { name: at[1].replace(/\.exe$/i, ''), path: '' };
    if (at[2]) entry.path = programIn(value); else if (value) entry.name = value;
    found.set(at[1], entry);
  }
  return [...found.values()].filter((entry) => entry.path);
}

async function list() {
  const outputs = await Promise.all(LISTS.map((key) => query(key, '/s')));
  const seen = new Set();
  return outputs.flatMap(browsersIn).filter(({ path: program }) => {
    const id = program.toLowerCase();
    if (seen.has(id) || !fs.existsSync(program)) return false;
    return seen.add(id);
  });
}

/** { ours, path }: is Nobite the link handler now, and otherwise which program is? */
async function current() {
  const id = parse(await query(CHOICE, '/v', 'ProgId'))[0]?.value ?? '';
  if (!/^[\w.-]+$/.test(id)) return { ours: false, path: '' };
  if (id === PROG_ID) return { ours: true, path: '' };
  return { ours: false, path: programIn(parse(await query(`HKCR\\${id}\\shell\\open\\command`, '/ve'))[0]?.value) };
}

const command = (program, href) => [program, [href]];
const isNobite = (program) => path.resolve(program).toLowerCase() === process.execPath.toLowerCase();
// Windows lets only the user change this, in its own settings.
const makeDefault = () => require('electron').shell.openExternal('ms-settings:defaultapps?registeredAppUser=Nobite');

module.exports = { list, current, command, isNobite, makeDefault, parse, browsersIn, programIn };
