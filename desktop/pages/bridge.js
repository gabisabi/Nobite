/** pages/bridge.js — lets the extension's Deep Scan panel run inside the app. */
'use strict';
const ask = (name, input) => globalThis.nobite.call(name, input);

globalThis.Nobite.storage = {
  keyPlace: `on ${globalThis.words.device}, ${globalThis.words.vault}`,
  getVirusTotalKey: () => ask('key:has'),
  async setVirusTotalKey(key) { const problem = await ask('key:set', key); if (problem) throw new Error(problem); },
};
// The panel sends its request as an extension would. main.js decides what is looked up.
globalThis.chrome = { runtime: { sendMessage: async ({ submit }) => ({ ok: true, value: await ask('deepscan', { submit: submit === true }) }) } };
