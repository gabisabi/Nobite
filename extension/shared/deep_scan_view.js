/**
 * shared/deep_scan_view.js — the Deep Scan panel in the popup and warning page.
 * Explains what leaves the device before anything does. The request itself is
 * made by background/deep_scan.js.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  const { report: { h }, storage: S } = root;

  const MESSAGES = {
    not_found: 'VirusTotal has no report on this address. That is neither good nor bad.',
    queued: 'VirusTotal is scanning it now. This usually takes under a minute.',
    bad_key: 'VirusTotal rejected the API key. Check it in your VirusTotal profile.',
    rate_limited: 'You have used up your VirusTotal quota for now. Free keys allow 4 lookups a minute.',
    error: 'The lookup failed.',
  };

  /** @returns {HTMLElement & { run: (submit?: boolean) => Promise<void> }} */
  function createDeepScan(getUrl) {
    const output = h('div.ds-output', { role: 'status' });
    const start = h('button.pl-button', { type: 'button', onclick: () => run(false) }, 'Deep Scan with VirusTotal');
    const panel = h('section.ds', {}, h('div.ds-controls', {}, start), h('p.pl-none', {}, 'Sends the full address to VirusTotal. Everything else stays on this device.'), output);

    async function run(submit = false) {
      if (!(await S.getVirusTotalKey())) return askForKey();
      start.disabled = true;
      output.replaceChildren(h('p.pl-none', {}, submit ? 'Sending to VirusTotal…' : 'Asking VirusTotal…'));
      let result = null;
      try {
        const reply = await chrome.runtime.sendMessage({ type: 'deepscan:run', url: getUrl(), submit });
        result = reply?.ok ? reply.value : null;
      } catch { /* worker restarted; reported below */ }
      start.disabled = false;
      show(result ?? { status: 'error' });
    }

    function show(result) {
      if (result.status === 'not_configured') return askForKey();
      if (result.status === 'found') {
        const flagged = result.malicious + result.suspicious;
        const tone = result.malicious >= 2 ? 'danger' : flagged ? 'caution' : 'safe';
        output.replaceChildren(
          h(`p.ds-result.pl-${tone}`, {}, h('b', {}, `${flagged} of ${result.total}`), ' scanners flag this address.'),
          h('p.pl-none', {},
            (result.checked ? `Last checked ${new Date(result.checked).toLocaleDateString()}. ` : '') +
            (flagged ? 'One or two flags can be mistakes; several rarely are.' : 'New scam pages often start with zero flags.')),
          h('a.ds-link', { href: result.link, target: '_blank', rel: 'noreferrer' }, 'Open the full report'));
        return;
      }
      output.replaceChildren(h('p.pl-none', {}, result.message ?? MESSAGES[result.status] ?? MESSAGES.error));
      if (result.status === 'not_found') {
        output.append(
          h('p.pl-none', {}, 'You can ask for a new scan. VirusTotal shares submitted addresses with its community, so do not submit links that are private to you, such as password resets, invitations or shared documents.'),
          h('button.pl-button.pl-small', { type: 'button', onclick: () => run(true) }, 'Submit for a new scan'));
      } else if (result.status === 'queued') {
        output.append(h('button.pl-button.pl-small', { type: 'button', onclick: () => run(false) }, 'Check for the result'));
      } else if (result.status === 'bad_key') {
        askForKey();
      }
    }

    function askForKey() {
      const field = h('input.field', { type: 'password', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'VirusTotal API key', placeholder: '64-character API key' });
      const problem = h('p.ds-problem', { role: 'alert' });
      const form = h('form.ds-key', {}, field, h('button.pl-button.pl-small', { type: 'submit' }, 'Save key and scan'));
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        try {
          if (!field.value.trim()) throw new Error('Paste your key first.');
          await S.setVirusTotalKey(field.value);
          run(false);
        } catch (error) { problem.textContent = error.message; }
      });
      output.replaceChildren(
        h('p.pl-none', {}, 'Needs your own free VirusTotal API key (create an account, then open your profile’s API key page). It is stored only in this browser.'),
        form, problem);
      field.focus();
    }

    panel.run = run;
    return panel;
  }

  root.createDeepScan = createDeepScan;
})();
