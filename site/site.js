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

  // ───────────── The dive ─────────────

  const ZONES = [[6000, 'The trenches'], [4000, 'The abyss'], [1000, 'Midnight zone'], [200, 'Twilight zone'], [0, 'Sunlight zone']];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const tackle = $('tackle').style;
  let marks = [];      // [position on the page, depth in metres], top to bottom
  let last = scrollY;
  let speed = 0;
  let running = false;

  function measure() {
    marks = [...document.querySelectorAll('[data-depth]')].map((node) => {
      const { top, height } = node.getBoundingClientRect();
      // An animal is at its depth when it is in the middle of the screen.
      return [top + scrollY + (node.matches('.creature') ? height / 2 : 0), Number(node.dataset.depth)];
    });
  }

  function depthAt(y) {
    const next = marks.findIndex(([top]) => top > y);
    if (next === 0) return -1; // still above the water
    if (next < 0) return marks.at(-1)[1];
    const [[top, from], [bottom, to]] = [marks[next - 1], marks[next]];
    return from + (to - from) * (y - top) / (bottom - top);
  }

  function frame() {
    const eye = scrollY + innerHeight * 0.5;
    const depth = depthAt(eye);
    // Not in the sky, and not over the install steps on the sea floor.
    $('depth').hidden = depth < 0 || scrollY < innerHeight * 0.3 || eye > marks.at(-1)[0] + 220;
    $('meters').textContent = `${Math.round(Math.max(depth, 0)).toLocaleString('en')} m`;
    $('zone').textContent = ZONES.find(([from]) => Math.max(depth, 0) >= from)[1];
    tackle.setProperty('--dark', Math.min(Math.max((depth - 150) / 1200, 0), 1).toFixed(2));
    // The hook trails behind a little, and the fish points where it is swimming.
    speed = calm.matches ? 0 : speed * 0.86 + (scrollY - last) * 0.14;
    last = scrollY;
    const push = Math.max(-1, Math.min(1, speed / 60));
    tackle.setProperty('--lag', `${(-push * 9).toFixed(2)}px`);
    tackle.setProperty('--tilt', `${(-push * 38).toFixed(1)}deg`);
    running = Math.abs(speed) > 0.05;
    if (running) requestAnimationFrame(frame);
  }
  const wake = () => { if (!running) { running = true; requestAnimationFrame(frame); } };

  new ResizeObserver(() => { measure(); wake(); }).observe(document.body);
  addEventListener('scroll', wake, { passive: true });

  // Each animal draws itself when you reach it.
  document.documentElement.classList.add('js');
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) if (isIntersecting) { target.classList.add('in'); watcher.unobserve(target); }
  }, { rootMargin: '0px 0px -22% 0px' });
  for (const animal of document.querySelectorAll('.creature')) watcher.observe(animal);
})();
