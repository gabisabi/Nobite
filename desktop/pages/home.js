/** pages/home.js — setup and the main window. All state lives in main.js. */
'use strict';
const { heuristics: H, report: R, emailView: V } = globalThis.Nobite;
const { h } = R;
const $ = (id) => document.getElementById(id);
const ask = (name, input) => globalThis.nobite.call(name, input);

const SWITCHES = [
  ['links', 'Links from other programs', 'Discord, email, documents and others'],
  ['copied', 'Links and messages you copy', 'A warning opens if one looks risky'],
  ['downloads', 'New downloads', 'Name, source and what is inside'],
  ['startup', globalThis.words.startup, `Waits ${globalThis.words.place}`],
];

let turn = 0; // a slow answer must not overwrite a newer one

R.applyStyles(document);
V.applyStyles();
$('switches').append(...SWITCHES.map(([name, title, detail]) =>
  h('label.row', {}, h('span', {}, h('b', {}, title), h('small', {}, detail)),
    h('input', { type: 'checkbox', role: 'switch', id: `switch-${name}`, onchange: (event) => ask('home:switch', { name, on: event.target.checked }) }))));
wire();
refresh();
globalThis.nobite.onChange(refresh);

async function refresh() {
  const mine = ++turn;
  const state = await ask('home:state');
  if (mine !== turn) return;
  const { agreed, switches } = state;
  $('setup').hidden = agreed;
  $('tool').hidden = $('master-box').hidden = !agreed;
  if (!agreed) {
    // Asked again after an update: say why, and keep the earlier choices.
    if (state.agreedBefore && !$('setup').dataset.filled) {
      $('setup').dataset.filled = 'yes';
      $('setup-lead').textContent = 'Nobite can now check emails and messages you copy too, so it needs your agreement again. It stays off until then.';
      for (const name of ['copied', 'downloads', 'startup']) $(`setup-${name}`).checked = switches[name];
    }
    return;
  }

  $('master').checked = !switches.paused;
  $('master-label').textContent = switches.paused ? 'Paused' : 'On';
  for (const [name] of SWITCHES) $(`switch-${name}`).checked = switches[name];

  $('default').hidden = state.isDefault || !switches.links;
  const chosen = state.browsers.find((entry) => entry.path.toLowerCase() === state.browser.toLowerCase());
  $('next-browser').textContent = chosen?.name ?? 'your browser';
  $('browser').replaceChildren(...state.browsers.map((entry) => h('option', { value: entry.path, selected: entry === chosen }, entry.name)));
  $('browser').hidden = !state.browsers.length;
  $('no-browser').hidden = state.browsers.length > 0;

  $('recent').replaceChildren(...state.recent.map(({ kind, name, level, label }, index) =>
    h('li', {}, h(`button.pl-${level}`, { type: 'button', disabled: kind !== 'file', onclick: () => ask('home:recent', index) }, h('span', {}, R.visible(name)), h('span', {}, label)))));
  $('recent-empty').hidden = state.recent.length > 0;

  $('trusted').replaceChildren(...(state.trusted.length ? state.trusted.map((domain) =>
    h('li', {}, h('span.name', {}, H.toUnicodeHost(domain)), h('button.pl-button.pl-plain.pl-small', { type: 'button', 'aria-label': `Remove ${domain}`, onclick: () => ask('home:untrust', domain) }, 'Remove')))
    : [h('li.empty', {}, 'None yet.')]));
  $('key').hidden = !state.hasKey;
  $('version').textContent = state.version;
}

function wire() {
  const mail = V.createEmailCheck({
    lists: async () => ({ allow: (await ask('home:state')).trusted }), main: '.pl-button.pl-primary.pl-small', other: '.pl-button.pl-small',
    show(result) {
      $('mail-problem').textContent = result && !result.ok ? result.error : '';
      $('mail-result').replaceChildren(...(result?.ok ? [h('h2', {}, V.HEADLINES[result.level]), V.renderEmail(result)] : []));
      if (result?.ok) $('mail-result').scrollIntoView({ block: 'start' });
    },
  });
  $('mail-form').append(mail.form);
  $('agree').addEventListener('click', () => ask('home:agree', { copied: $('setup-copied').checked, downloads: $('setup-downloads').checked, startup: $('setup-startup').checked }));
  $('master').addEventListener('change', () => ask('home:switch', { name: 'paused', on: !$('master').checked }));
  $('make-default').addEventListener('click', () => ask('home:defaults'));
  $('browser').addEventListener('change', () => ask('home:browser', $('browser').value));
  $('key-remove').addEventListener('click', () => ask('key:set', ''));
  $('pick').addEventListener('click', () => ask('check:file'));
  $('scan').addEventListener('submit', async (event) => {
    event.preventDefault();
    $('scan-problem').textContent = $('scan-input').value.trim() ? await ask('check:link', $('scan-input').value) : 'Paste a link first.';
  });
  addEventListener('dragover', (event) => { event.preventDefault(); document.body.classList.add('over'); });
  addEventListener('dragleave', (event) => { if (!event.relatedTarget) document.body.classList.remove('over'); });
  addEventListener('drop', (event) => {
    event.preventDefault();
    document.body.classList.remove('over');
    const [file] = event.dataTransfer.files;
    if (file && !$('tool').hidden) ask('check:file', globalThis.nobite.pathOf(file));
  });
}
