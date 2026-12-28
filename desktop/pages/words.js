/** pages/words.js — puts the names of the user's own system into the pages. Written for Windows, replaced elsewhere. */
'use strict';
globalThis.words = {
  win32: { device: 'this PC', system: 'Windows', startup: 'Start with Windows', place: 'next to the clock', vault: 'encrypted by Windows', guard: 'so keep Windows Security turned on',
    allow: 'In Windows Settings, choose Nobite for HTTP and HTTPS.', button: 'Open Windows Settings' },
  darwin: { device: 'this Mac', system: 'macOS', startup: 'Open at login', place: 'in the menu bar', vault: 'encrypted with your Mac’s Keychain', guard: 'so keep macOS up to date',
    allow: 'When macOS asks, choose Nobite.', button: 'Make Nobite the default' },
}[globalThis.nobite.platform] ?? { device: 'this computer', system: 'Your desktop', startup: 'Start when you log in', place: 'in the background', vault: 'encrypted with your desktop’s password store', guard: 'so only run programs you trust',
  allow: 'If links still open elsewhere, choose Nobite as the web browser in your system settings.', button: 'Make Nobite the default' };
for (const node of document.querySelectorAll('[data-word]')) node.textContent = globalThis.words[node.dataset.word];
