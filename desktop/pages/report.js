/** pages/report.js — one result: a link or a file. */
'use strict';
const { files: F, report: R, emailView: V, createDeepScan } = globalThis.Nobite;
const { h } = R;
const $ = (id) => document.getElementById(id);

const HEADLINES = {
  link: { danger: 'This link looks dangerous', caution: 'Take a second look at this link', safe: 'No warning signs in this link' },
  file: { danger: 'This file looks dangerous', caution: 'Take a second look at this file', safe: 'No warning signs in this file' },
  email: V.HEADLINES,
};
const LEADS = {
  app: 'Another program tried to open this link. Nothing has been opened yet.',
  copied: 'You just copied this link. Nothing has been opened.',
  download: 'This file just arrived in your Downloads folder. Do not open it until you have read this.',
  link: `Checked on ${globalThis.words.device}. Nothing has been opened.`,
  file: `Checked on ${globalThis.words.device}. The file was not opened, changed or uploaded.`,
  email: `Checked on ${globalThis.words.device}. Nothing in the email was opened or sent.`,
};

R.applyStyles(document);
V.applyStyles();
start();

async function start() {
  const report = await ask('report:get');
  if (!report) return;
  const { kind, from, result } = report;
  if (!result.ok) { $('headline').textContent = 'Nobite could not read that'; $('lead').textContent = result.error; addClose(true); return; }

  document.title = `${result.label}: ${R.visible(kind === 'link' ? result.displayHost : result.name)} – Nobite`;
  const shown = result.kind === 'email' ? 'email' : kind;
  const copied = kind === 'mail'; // text, so there is no file to show or delete
  $('headline').textContent = HEADLINES[shown][result.level];
  $('lead').textContent = copied ? 'You just copied this email or message. Do not do what it asks until you have read this.' : shown === 'email' ? LEADS.email : LEADS[from] ?? LEADS[kind];
  $('report').append(shown === 'link' ? R.render(result) : shown === 'email' ? V.renderEmail(result) : R.renderFile(result, F.sizeText));
  if (kind === 'link') forLink(from, result); else if (copied) addClose(true); else forFile();
  if (shown !== 'email') $('deep-scan').append(createDeepScan(() => '', kind));
}

const act = (action) => ask('report:act', action);
// isTrusted: only a real person's click counts.
const button = (kind, label, action) => h(`button.pl-button${kind}`, { type: 'button', onclick: (event) => { if (event.isTrusted) action(event); } }, label);

function addClose(primary, label = 'Close') {
  const close = button(primary ? '.pl-primary' : '', label, () => act('close'));
  $('actions').prepend(close);
  if (primary) close.focus(); // the safe choice is what Enter does
}

function forLink(from, result) {
  const web = /^https?:/i.test(result.target);
  const safe = result.level === 'safe';
  const inspect = button('', 'Inspect Only (No Open)', (event) => { event.target.disabled = true; $('details').append(R.inspect(result.target)); });
  $('actions').append(inspect);
  if (web) {
    const open = button(safe ? '' : '.pl-plain', safe ? 'Open in browser' : 'Open Anyway', () => act('open'));
    $('actions').append(open);
    if (!safe && result.registrable) {
      const trust = button('.pl-plain.pl-small', `Always trust ${result.registrable}`, () => act('trust'));
      $('more').append(trust);
      R.holdBriefly(open, trust);
    }
  }
  addClose(true, from === 'app' ? 'Do Not Open' : 'Close');
}

function forFile() {
  const remove = button('', 'Delete this file', async () => {
    remove.disabled = true;
    $('status').textContent = await act('delete');
  });
  $('actions').append(button('', 'Show in folder', () => act('folder')), remove);
  addClose(true);
}
