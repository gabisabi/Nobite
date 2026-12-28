/**
 * The check on the website. It uses the extension's own code from
 * extension/shared, so the page and the extension always agree. The page's
 * content security policy stops it from sending anything anywhere.
 */
(() => {
  'use strict';
  const { heuristics: H, files: F, report: R } = globalThis.Nobite;
  const $ = (id) => document.getElementById(id);
  const NONE = { allow: [], block: [], ratings: {} };
  const EXAMPLES = [
    ['Look-alike name', 'https://paypa1.example/signin'],
    ['Hidden destination', '[https://www.northbank.example/login](http://203.0.113.7/northbank/login)'],
    ['Disguised file', 'https://files.example/invoice.pdf.exe'],
    ['Normal link', 'https://en.wikipedia.org/wiki/Fishing'],
  ];
  let turn = 0; // a slow file check must not replace a newer result

  R.applyStyles(document);

  const show = (...nodes) => $('result').replaceChildren(...nodes);
  const problem = (text) => show(R.h('p.pl-none', {}, text));

  /** Browsers turn “some words” into the host some%20words, which has no dot and leads nowhere. */
  function isAddress(href) {
    try { return /^[^%]+\.[^%]+$|^\[/.test(new URL(href).hostname); } catch { return false; }
  }

  function checkLink() {
    turn++;
    const value = $('link').value.trim();
    for (const button of $('examples').children) button.setAttribute('aria-pressed', String(button.dataset.link === value));
    if (!value) return problem('Paste a link first.');
    const { href, text } = H.parsePastedLink(value);
    if (/^https?:/i.test(href) && !isAddress(href)) return problem('That is not a web address. Try something like example.com/page.');
    const result = H.analyzeLink({ href, rawHref: href, text, ...NONE });
    if (result.ok) show(R.render(result)); else problem(result.error);
  }

  async function checkFile(file) {
    const mine = ++turn;
    problem('Checking…');
    const result = await F.checkFile(file, NONE);
    if (mine !== turn) return;
    if (result.ok) show(R.renderFile(result, F.sizeText)); else problem(result.error);
    $('result').scrollIntoView({ block: 'nearest' });
  }

  $('examples').append(...EXAMPLES.map(([label, link]) => {
    const button = R.h('button', { type: 'button', onclick: () => { $('link').value = link; checkLink(); } }, label);
    button.dataset.link = link;
    return button;
  }));
  $('check').addEventListener('submit', (event) => { event.preventDefault(); checkLink(); });
  $('pick').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', () => { const [file] = $('file').files; if (file) checkFile(file); $('file').value = ''; });

  // Accept a dropped file anywhere: the browser would open it otherwise.
  const tool = document.querySelector('.tool');
  const hasFile = (event) => event.dataTransfer?.types.includes('Files');
  addEventListener('dragover', (event) => { if (hasFile(event)) { event.preventDefault(); tool.classList.add('over'); } });
  addEventListener('dragleave', (event) => { if (!event.relatedTarget) tool.classList.remove('over'); });
  addEventListener('drop', (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    tool.classList.remove('over');
    if (event.dataTransfer.files[0]) checkFile(event.dataTransfer.files[0]);
  });

  checkLink();
})();
