/**
 * welcome/welcome.js — says what is read, stored and sent, and asks for agreement.
 * Opens after installation; every shield stays off until the answer is yes. The
 * Settings tab links here too, so the same text can be read again later.
 */
'use strict';
const { report: R, storage: S } = globalThis.Nobite;
const $ = (id) => document.getElementById(id);

R.applyStyles(document);
show();
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.consent) show(); });

$('agree').addEventListener('click', async () => {
  $('agree').disabled = true;
  await S.updateSettings((settings) => { settings.shields.mail = $('mail').checked; });
  await S.agree();
  await chrome.runtime.sendMessage({ type: 'state:apply' });
  $('status').textContent = 'Nobite is on. Reload any pages that were already open. Settings are behind its toolbar icon.';
});
$('mail').addEventListener('change', async () => {
  if ((await S.load()).consented) S.updateSettings((settings) => { settings.shields.mail = $('mail').checked; });
});
$('decline').addEventListener('click', () => {
  $('status').textContent = 'Nobite stays off. To turn it on later, click its toolbar icon.';
});

async function show() {
  const { consented, agreedBefore, settings } = await S.load();
  if (consented) $('mail').checked = settings.shields.mail;
  $('choice').hidden = consented;
  if (!consented && agreedBefore) $('lead').textContent = 'Nobite now checks the emails you open too, so it needs your agreement again. It stays off until then.';
  if (consented) $('lead').textContent = 'Nobite has to read links, pages, emails and download names to check them. You agreed to this, and you can pause or remove it at any time.';
}
