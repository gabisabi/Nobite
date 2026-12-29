/** lib/checker.js — starts file_worker.js when needed and stops it when idle or stuck. */
'use strict';
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const IDLE = 20_000, LONGEST = { check: 60_000, mail: 10_000, fingerprint: 600_000 };
let worker = null, idle = null, next = 1;
const waiting = new Map();

function stop(reason) {
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
  for (const { fail, timer } of waiting.values()) { clearTimeout(timer); fail(new Error(reason)); }
  waiting.clear();
}

function start() {
  const mine = new Worker(path.join(__dirname, 'file_worker.js'));
  mine.on('message', ({ id, value, error }) => {
    const job = waiting.get(id);
    if (!job) return;
    waiting.delete(id);
    clearTimeout(job.timer);
    if (error) job.fail(new Error(error)); else job.done(value);
    if (!waiting.size) idle = setTimeout(() => stop('idle'), IDLE).unref();
  });
  mine.on('error', (error) => { if (worker === mine) stop(error.message); });
  mine.unref();
  return mine;
}

function run(job, input) {
  clearTimeout(idle);
  worker ??= start();
  const id = next++;
  return new Promise((done, fail) => {
    waiting.set(id, { done, fail, timer: setTimeout(() => stop('timeout'), LONGEST[job]).unref() });
    worker.postMessage({ id, job, input });
  });
}

module.exports = { check: (file, options) => run('check', { file, ...options }), mail: (copied, options) => run('mail', { ...copied, ...options }), fingerprint: (file) => run('fingerprint', { file }), stop };
