/** lib/browsers_mac.js — browsers on a Mac. macOS itself asks before the default changes. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { app } = require('electron');

const KNOWN = ['Safari', 'Google Chrome', 'Firefox', 'Microsoft Edge', 'Brave Browser', 'Arc', 'Opera', 'Vivaldi', 'DuckDuckGo', 'Orion', 'Zen', 'Chromium', 'LibreWolf', 'Dia', 'Comet'];
const FOLDERS = ['/Applications', path.join(os.homedir(), 'Applications')];

const bundle = (program) => program.replace(/\.app\/Contents\/MacOS\/[^/]+$/, '.app');
const isNobite = (program) => path.resolve(program) === bundle(process.execPath);

async function list() {
  return KNOWN.flatMap((name) => {
    const found = FOLDERS.map((folder) => path.join(folder, `${name}.app`)).find((file) => fs.existsSync(file));
    return found ? [{ name, path: found }] : [];
  });
}

async function current() {
  const program = await app.getApplicationInfoForProtocol('https://example.com/').then((info) => info.path, () => '');
  return isNobite(program) ? { ours: true, path: '' } : { ours: false, path: program };
}

const command = (program, href) => ['/usr/bin/open', ['-a', program, href]];
const makeDefault = () => { app.setAsDefaultProtocolClient('https'); app.setAsDefaultProtocolClient('http'); };

module.exports = { list, current, command, isNobite, makeDefault };
