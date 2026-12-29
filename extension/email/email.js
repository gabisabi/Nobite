/**
 * email/email.js — the “Check an email” page. Works only with what the user pastes or
 * drops here. It never reads a mailbox or an open mail page.
 */
'use strict';
const { report: R, storage: S, emailView: V } = globalThis.Nobite;
const $ = (id) => document.getElementById(id);

R.applyStyles(document);
V.applyStyles();

const panel = V.createEmailCheck({
  async lists() {
    const state = await S.load();
    return { allow: state.lists.allow, block: state.lists.block, ratings: S.contentConfig(state, '').ratings };
  },
  show(result) {
    $('report').hidden = !result?.ok;
    $('headline').textContent = !result ? 'Checking…' : result.ok ? V.HEADLINES[result.level] : 'Nobite could not check that';
    if (!result) return;
    $('lead').textContent = result.ok ? 'Checked on this device. Nothing was opened, saved or sent.' : result.error;
    document.title = `${result.ok ? result.label : 'Check an email'} – Nobite`;
    if (!result.ok) return;
    $('report').replaceChildren(V.renderEmail(result));
    $('form').classList.add('again');
    scrollTo({ top: 0 });
  },
});
$('form').append(panel.form);

async function gate() {
  const { consented } = await S.load();
  $('setup').hidden = consented;
  $('tool').hidden = !consented;
}
gate();
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.consent) gate(); });
$('open-setup').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('welcome/welcome.html') }));

// Accept a dropped email anywhere: the browser would open it otherwise.
const hasFile = (event) => event.dataTransfer?.types.includes('Files');
addEventListener('dragover', (event) => { if (hasFile(event)) event.preventDefault(); });
addEventListener('drop', (event) => {
  if (!hasFile(event)) return;
  event.preventDefault();
  if (!$('tool').hidden && event.dataTransfer.files[0]) panel.check(event.dataTransfer.files[0]);
});
