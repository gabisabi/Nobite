/**
 * content/common.js — plumbing shared by the content scripts: messaging, the
 * settings snapshot, batched counters and an isolated place to draw UI.
 */
(() => {
  'use strict';
  const root = (globalThis.Porchlight ??= {});
  if (root.common) return;

  const isTop = window === window.top;
  let config = null;
  let loading = null;
  const listeners = new Set();

  /** Sends a message; resolves to null when the extension was reloaded or is gone. */
  async function send(message) {
    try {
      const reply = await chrome.runtime.sendMessage(message);
      return reply?.ok ? reply.value : null;
    } catch {
      return null;
    }
  }

  function apply(next) {
    if (!next) return;
    config = { ...next, allow: new Set(next.allow), block: new Set(next.block), noted: new Set(next.noted) };
    for (const listener of listeners) listener(config);
  }

  /** Loads the settings snapshot once. Frames call this lazily to stay cheap. */
  const ready = () => (loading ??= send({ type: 'config:get' }).then((next) => { apply(next); return config; }));

  try {
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (sender.id === chrome.runtime.id && message?.type === 'config:changed') apply(message.config);
    });
  } catch { /* extension context already gone */ }

  /** Is this shield on, for this site, right now? */
  const active = (shield) => Boolean(config && !config.settings.paused && !config.sitePaused && config.settings.shields[shield]);

  // Counters are numbers only. They are batched so that browsing does not wake
  // the service worker for every link.
  let pending = {};
  let timer = 0;
  function count(name, n = 1) {
    pending[name] = (pending[name] ?? 0) + n;
    timer ||= setTimeout(flush, 2000);
  }
  function flush() {
    clearTimeout(timer);
    timer = 0;
    if (!Object.keys(pending).length) return;
    const delta = pending;
    pending = {};
    send({ type: 'stats:add', delta });
  }
  addEventListener('pagehide', flush);

  /** A closed shadow root that page styles and scripts cannot reach into. */
  function createSurface(css) {
    const host = document.createElement('div');
    const style = { all: 'initial', display: 'block', position: 'fixed', top: '0', left: '0', width: '0', height: '0', 'z-index': '2147483647' };
    for (const [name, value] of Object.entries(style)) host.style.setProperty(name, value, 'important');
    const shadow = host.attachShadow({ mode: 'closed' });
    root.report.applyStyles(shadow, css);
    return {
      shadow,
      host,
      /** (Re)attaches the host: single-page apps sometimes replace the whole body. */
      attach() { if (!host.isConnected) document.documentElement.append(host); },
    };
  }

  /** Hostname of this page; frames without one (about:blank, srcdoc) use their parent's. */
  function pageHost() {
    if (location.hostname) return location.hostname;
    try { return new URL(location.ancestorOrigins[0]).hostname; } catch { return ''; }
  }

  root.common = {
    isTop, send, ready, active, count, createSurface, pageHost,
    get config() { return config; },
    /**
     * Calls back with the settings now (if loaded) and on every change. Always
     * asynchronous, so a module can register before the rest of it has run.
     */
    onConfig(listener) { listeners.add(listener); if (config) queueMicrotask(() => listener(config)); },
  };

  if (isTop) ready();
})();
