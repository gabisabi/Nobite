/**
 * background/deep_scan.js — optional reputation lookups with the user's own key.
 *
 * This is the only code in the extension that talks to the internet. It runs
 * when the user presses Deep Scan, or on a warning screen if they switched on
 * "Look up automatically". It never runs for ordinary browsing.
 *
 * To add a provider:
 *   1. replace its placeholder below with lookup(url, key) -> result
 *   2. add its host to connect-src in manifest.json (the CSP blocks it until then)
 *   3. store its key in shared/storage.js next to virusTotalKey
 *   4. update welcome.html, docs/PRIVACY.md and the store listing
 *
 * Result: { status, ... } where status is one of
 *   found | not_found | queued | bad_key | rate_limited | error | not_configured
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  const VT = 'https://www.virustotal.com/api/v3';

  /** VirusTotal identifies a URL by unpadded base64url of its text. */
  function urlId(url) {
    const bytes = new TextEncoder().encode(url);
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function request(path, key, init = {}) {
    let response;
    try {
      response = await fetch(VT + path, {
        ...init,
        headers: { ...init.headers, 'x-apikey': key, accept: 'application/json' },
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return { problem: { status: 'error', message: 'VirusTotal could not be reached.' } };
    }
    if (response.status === 401 || response.status === 403) return { problem: { status: 'bad_key' } };
    if (response.status === 404) return { problem: { status: 'not_found' } };
    if (response.status === 429) return { problem: { status: 'rate_limited' } };
    if (!response.ok) return { problem: { status: 'error', message: `VirusTotal answered with error ${response.status}.` } };
    try { return { body: await response.json() }; } catch { return { problem: { status: 'error', message: 'VirusTotal sent an unreadable answer.' } }; }
  }

  /** What the scanners call it: the agreed name for a file first, then the most common words. */
  function threatNames(attributes) {
    const votes = new Map();
    const vote = (name, weight) => { if (typeof name === 'string' && name.trim()) votes.set(name.trim().slice(0, 60), (votes.get(name.trim().slice(0, 60)) ?? 0) + weight); };
    vote(attributes.popular_threat_classification?.suggested_threat_label, 1e6);
    for (const entry of Object.values(attributes.last_analysis_results ?? {})) {
      if (['malicious', 'suspicious'].includes(entry?.category) && !['malicious', 'suspicious'].includes(entry.result)) vote(entry.result, 1);
    }
    return [...votes].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
  }

  function summarize(body, link) {
    const attributes = body?.data?.attributes ?? {};
    const stats = attributes.last_analysis_stats ?? {};
    const number = (name) => Number(stats[name]) || 0;
    const total = ['malicious', 'suspicious', 'harmless', 'undetected'].reduce((sum, name) => sum + number(name), 0);
    if (!total) return { status: 'queued' };
    return {
      status: 'found', malicious: number('malicious'), suspicious: number('suspicious'), total,
      checked: Number(attributes.last_analysis_date) * 1000 || null, link, threats: threatNames(attributes),
    };
  }

  const virustotal = {
    name: 'VirusTotal',

    /** Reads an existing report. */
    async lookup(url, key) {
      const id = urlId(url);
      const { body, problem } = await request(`/urls/${id}`, key);
      if (problem) return problem;
      return summarize(body, `https://www.virustotal.com/gui/url/${id}`);
    },

    /** Reads the report on a file by its SHA-256. The file itself is never sent. */
    async lookupFile(sha256, key) {
      const { body, problem } = await request(`/files/${sha256}`, key);
      if (problem) return problem;
      return summarize(body, `https://www.virustotal.com/gui/file/${sha256}`);
    },

    /** Asks for a new scan. VirusTotal shares submitted addresses with its community. */
    async submit(url, key) {
      const { problem } = await request('/urls', key, { method: 'POST', body: new URLSearchParams({ url }) });
      return problem ?? { status: 'queued' };
    },
  };

  // Placeholder hooks, intentionally inactive.
  const placeholder = (name) => ({ name, async lookup() { return { status: 'not_configured' }; } });

  // URLhaus:  POST https://urlhaus-api.abuse.ch/v1/url/   form field "url", header "Auth-Key"
  const urlhaus = placeholder('URLhaus');

  // Google Safe Browsing v4: POST https://safebrowsing.googleapis.com/v4/threatMatches:find?key=…
  // Check Google's terms first: that API is for non-commercial use.
  const safebrowsing = placeholder('Google Safe Browsing');

  root.deepScan = Object.freeze({ providers: { virustotal, urlhaus, safebrowsing }, urlId });
})();
