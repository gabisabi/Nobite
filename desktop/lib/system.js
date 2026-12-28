/** lib/system.js — the few things Windows, macOS and Linux do differently, apart from browsers. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { app, clipboard, nativeImage, Notification } = require('electron');

const { platform } = process;
const isWindows = platform === 'win32', isMac = platform === 'darwin';

const browsers = require(isWindows ? './browsers.js' : isMac ? './browsers_mac.js' : './browsers_linux.js');

/** Password managers mark what they copy. */
const SECRET = isWindows ? ['ExcludeClipboardContentFromMonitorProcessing'] : isMac ? ['org.nspasteboard.ConcealedType', 'org.nspasteboard.TransientType'] : ['x-kde-passwordManagerHint'];
const copiedSecret = async () => (await Promise.all(SECRET.map((format) => clipboard.has(`electron application/osclipboard;format="${format}"`).catch(() => false)))).includes(true);

/** Start with the computer, or stop doing so. Only for the installed app. */
function setStartup(on) {
  if (!app.isPackaged) return;
  if (isWindows) app.setLoginItemSettings({ name: 'Nobite', openAtLogin: on, path: process.execPath, args: ['--background'] });
  else if (isMac) { if (app.getLoginItemSettings().openAtLogin !== on) app.setLoginItemSettings({ openAtLogin: on }); } // each change shows a note
  else {
    const file = path.join(app.getPath('appData'), 'autostart', 'nobite.desktop');
    if (!on) return void fs.rmSync(file, { force: true });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Nobite\nIcon=nobite\nExec="${process.execPath}" --ozone-platform=x11 --background\n`);
  }
}

/** A Linux desktop without a Downloads folder in its settings names the whole home folder instead. */
function downloadsFolder() {
  const folder = path.resolve(app.getPath('downloads'));
  return folder === path.resolve(app.getPath('home')) ? path.join(folder, 'Downloads') : folder;
}

/** A short note in the corner of the screen. */
function note(tray, title, text, picture) {
  if (isWindows) tray.displayBalloon({ title, content: text, icon: nativeImage.createFromPath(picture), noSound: true, respectQuietTime: true });
  else if (Notification.isSupported()) new Notification({ title, body: text, silent: true, ...(isMac ? {} : { icon: picture }) }).show();
}

const WORDS = isWindows ? { bin: 'Recycle Bin', keeper: 'Windows' } : { bin: 'Trash', keeper: isMac ? 'macOS' : 'Your desktop’s password store' };

module.exports = { isWindows, isMac, browsers, copiedSecret, setStartup, downloadsFolder, note, WORDS };
