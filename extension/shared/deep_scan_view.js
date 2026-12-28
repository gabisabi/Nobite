/**
 * shared/deep_scan_view.js — the Deep Scan panel in the popup and warning page.
 * Explains what leaves the device before anything does. The request itself is
 * made by background/deep_scan.js.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  const { report: { h, visible }, storage: S } = root;

  const MESSAGES = {
    not_found: 'VirusTotal has no report on this address. That is neither good nor bad.',
    queued: 'VirusTotal is scanning it now. This usually takes under a minute.',
    bad_key: 'VirusTotal rejected the API key. Check it in your VirusTotal profile.',
    rate_limited: 'You have used up your VirusTotal quota for now. Free keys allow 4 lookups a minute.',
    error: 'The lookup failed.',
  };

  // A file is looked up by its fingerprint and is never uploaded, so there is no
  // "submit for a new scan" for files.
  const SUBJECTS = {
    link: {
      sends: 'Sends the full address to VirusTotal. Everything else stays on this device.', flags: ' scanners flag this address.',
      clean: 'New scam pages often start with zero flags.', request: (url, submit) => ({ type: 'deepscan:run', url, submit }),
    },
    file: {
      sends: 'Sends only the file’s fingerprint (SHA-256) to VirusTotal, not the file or its name.', flags: ' scanners flag this file.',
      clean: 'New malware often starts with zero flags.', request: (sha256) => ({ type: 'deepscan:file', sha256 }),
      messages: {
        not_found: 'VirusTotal has never seen this exact file. That is normal for personal files, and a reason to be careful with a program.',
        queued: 'VirusTotal knows this file but has no result yet.',
      },
    },
  };

  /**
   * @param {() => string} getTarget the address, or the SHA-256 for a file
   * @returns {HTMLElement & { run: (submit?: boolean) => Promise<void> }}
   */
  function createDeepScan(getTarget, kind = 'link') {
    const subject = SUBJECTS[kind];
    const output = h('div.ds-output', { role: 'status' });
    const start = h('button.pl-button', { type: 'button', onclick: () => run(false) }, 'Deep Scan with VirusTotal');
    const panel = h('section.ds', {}, h('div.ds-controls', {}, start), h('p.pl-none', {}, subject.sends), output);

    async function run(submit = false) {
      if (!(await S.getVirusTotalKey())) return askForKey();
      start.disabled = true;
      output.replaceChildren(h('p.pl-none', {}, submit ? 'Sending to VirusTotal…' : 'Asking VirusTotal…'));
      let result = null;
      try {
        const reply = await chrome.runtime.sendMessage(subject.request(getTarget(), submit));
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
          h(`p.ds-result.pl-${tone}`, {}, h('b', {}, `${flagged} of ${result.total}`), subject.flags),
          ...(result.threats?.length ? [h('p.ds-threats', {}, 'They call it: ', h('b', {}, visible(result.threats.join(', '))))] : []),
          h('p.pl-none', {},
            (result.checked ? `Last checked ${new Date(result.checked).toLocaleDateString()}. ` : '') +
            (flagged ? 'One or two flags can be mistakes; several rarely are.' : subject.clean)),
          h('a.ds-link', { href: result.link, target: '_blank', rel: 'noreferrer' }, 'Open the full report'));
        return;
      }
      output.replaceChildren(h('p.pl-none', {}, result.message ?? subject.messages?.[result.status] ?? MESSAGES[result.status] ?? MESSAGES.error));
      if (result.status === 'not_found' && kind === 'link') {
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
        h('p.pl-none', {}, 'Needs your own free VirusTotal API key (create an account, then open your profile’s API key page). It is stored only ' + (S.keyPlace ?? 'in this browser') + '.'),
        form, problem);
      field.focus();
    }

    panel.run = run;
    return panel;
  }

  root.createDeepScan = createDeepScan;
})();
