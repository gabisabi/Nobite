/**
 * lib/file_worker.js — reads files and copied emails on its own thread, so a large
 * or slow one cannot freeze the app. The checks are the same ones the extension uses.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parentPort } = require('node:worker_threads');

const shared = path.join(__dirname, '..', '..', 'extension', 'shared');
for (const name of ['heuristics', 'files', 'text_signals', 'wording_table', 'wording', 'email']) require(path.join(shared, `${name}.js`));
const { files: F, email: E } = globalThis.Nobite;

const JOBS = {
  async check({ file, ...options }) {
    const blob = await fs.openAsBlob(file), name = path.basename(file);
    if (E.isEmailFile(name)) return { ...await E.checkEmailFile(blob, options), name };
    return F.checkFile(blob, { name, ...options });
  },
  mail: ({ text, html, ...options }) => E.checkPasted({ text, html, sender: '' }, options),
  async fingerprint({ file }) {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file, { highWaterMark: 1 << 20 })) hash.update(chunk);
    return hash.digest('hex');
  },
};

parentPort.on('message', async ({ id, job, input }) => {
  try { parentPort.postMessage({ id, value: await JOBS[job](input) }); } catch (error) { parentPort.postMessage({ id, error: error.code ?? error.name }); }
});
