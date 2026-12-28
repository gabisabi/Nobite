/**
 * lib/file_worker.js — reads files on its own thread, so a large or slow file
 * cannot freeze the app. The checks are the same ones the extension uses.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parentPort } = require('node:worker_threads');

const shared = path.join(__dirname, '..', '..', 'extension', 'shared');
require(path.join(shared, 'heuristics.js'));
require(path.join(shared, 'files.js'));
const { files: F } = globalThis.Nobite;

const JOBS = {
  async check({ file, ...options }) {
    return F.checkFile(await fs.openAsBlob(file), { name: path.basename(file), ...options });
  },
  async fingerprint({ file }) {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file, { highWaterMark: 1 << 20 })) hash.update(chunk);
    return hash.digest('hex');
  },
};

parentPort.on('message', async ({ id, job, input }) => {
  try { parentPort.postMessage({ id, value: await JOBS[job](input) }); } catch (error) { parentPort.postMessage({ id, error: error.code ?? error.name }); }
});
