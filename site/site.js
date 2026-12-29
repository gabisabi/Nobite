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
  const tackle = $('tackle').style;
  let marks = [];      // [position on the page, depth in metres], top to bottom
  let waiting = false;
  let audio = null, volume, muffle, timer, deep = 0; // sound, see the end; deep is 0 at the surface and 1 at the bottom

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
    tune(Math.max(depth, 0));
    // Not in the sky, and not over the install steps on the sea floor.
    $('depth').hidden = depth < 0 || scrollY < innerHeight * 0.3 || eye > marks.at(-1)[0] + 220;
    $('meters').textContent = `${Math.round(Math.max(depth, 0)).toLocaleString('en')} m`;
    $('zone').textContent = ZONES.find(([from]) => Math.max(depth, 0) >= from)[1];
    tackle.setProperty('--dark', Math.min(Math.max((depth - 150) / 1200, 0), 1).toFixed(2));
    waiting = false;
  }
  const wake = () => { if (!waiting) { waiting = true; requestAnimationFrame(frame); } };

  new ResizeObserver(() => { measure(); wake(); }).observe(document.body);
  addEventListener('scroll', wake, { passive: true });

  // Each animal draws itself when you reach it.
  document.documentElement.classList.add('js');
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) if (isIntersecting) { target.classList.add('in'); watcher.unobserve(target); }
  }, { rootMargin: '0px 0px -22% 0px' });
  for (const animal of document.querySelectorAll('.creature')) watcher.observe(animal);

  // Show the install steps for the visitor's own system and browser first.
  const system = /Mac/.test(navigator.platform) ? 'mac' : /Linux/.test(navigator.platform) ? 'linux' : 'windows';
  const browser = /Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome';
  for (const name of ['windows', 'mac', 'linux', 'edge', 'chrome']) $(name).open = name === system || name === browser || $(name).matches(':target');

  // ───────────── Sound ─────────────
  // Bubbles and water, made by the browser itself, so there is no file to load.
  // Silent until the button is pressed: browsers and visitors both prefer that.

  function tune(depth) {
    deep = Math.min(Math.log10(1 + depth) / 4, 1);
    muffle?.frequency.setTargetAtTime(5000 - 3900 * deep, audio.currentTime, 0.4);
  }

  /** One bubble: a short, soft tone that slides up. Big ones are lower and longer. */
  function bubble(at, size, loudness) {
    const tone = audio.createOscillator(), level = audio.createGain(), side = audio.createStereoPanner();
    const pitch = 1150 - 880 * size, length = 0.06 + 0.13 * size;
    tone.frequency.setValueAtTime(pitch, at);
    tone.frequency.exponentialRampToValueAtTime(pitch * (1.5 + Math.random() * 0.7), at + length);
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(loudness, at + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, at + length);
    side.pan.value = Math.random() * 1.4 - 0.7;
    tone.connect(level).connect(side).connect(muffle);
    tone.start(at);
    tone.stop(at + length + 0.02);
  }

  /** A few bubbles together, then a pause that grows with the depth. */
  function drift() {
    const now = audio.currentTime + 0.05;
    for (let i = 0, count = 1 + Math.floor(Math.random() * 4); i < count; i++) bubble(now + i * (0.07 + Math.random() * 0.09), Math.min(Math.random() * 0.6 + deep * 0.5, 1), 0.05 + Math.random() * 0.07);
    timer = setTimeout(drift, 700 + Math.random() * 1600 + deep * 1500);
  }

  function prepare() {
    audio = new AudioContext();
    volume = new GainNode(audio, { gain: 0 });
    muffle = new BiquadFilterNode(audio, { type: 'lowpass', frequency: 5000, Q: 0.4 });
    muffle.connect(volume).connect(audio.destination);
    // The water itself: quiet, low noise that repeats without a gap you would notice.
    const water = new AudioBuffer({ length: audio.sampleRate * 6, sampleRate: audio.sampleRate });
    const samples = water.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * Math.min(i, samples.length - i, 4000) / 4000;
    const flow = new AudioBufferSourceNode(audio, { buffer: water, loop: true });
    flow.connect(new BiquadFilterNode(audio, { type: 'lowpass', frequency: 260 })).connect(new GainNode(audio, { gain: 0.09 })).connect(muffle);
    flow.start();
    wake(); // sets the depth
  }

  async function sound(on) {
    $('sound').setAttribute('aria-pressed', String(on));
    clearTimeout(timer);
    if (on && !audio) prepare();
    if (on) await audio.resume();
    volume.gain.setTargetAtTime(on ? 2.2 : 0, audio.currentTime, on ? 0.15 : 0.12);
    if (!on) { timer = setTimeout(() => audio.suspend(), 700); return; }
    // The splash: many bubbles at once, fewer and smaller as they rise away.
    const now = audio.currentTime + 0.05;
    for (let i = 0; i < 26; i++) bubble(now + 2.2 * (i / 26) ** 1.5 + Math.random() * 0.05, Math.max(0.95 - i / 30, 0.05) * (0.6 + Math.random() * 0.4), 0.16 - i * 0.004);
    timer = setTimeout(drift, 2800);
  }

  $('sound').hidden = !globalThis.AudioContext;
  $('sound').addEventListener('click', () => sound($('sound').getAttribute('aria-pressed') !== 'true'));
  document.addEventListener('visibilitychange', () => { // quiet in the background
    if ($('sound').getAttribute('aria-pressed') !== 'true') return;
    clearTimeout(timer);
    if (document.hidden) audio.suspend(); else audio.resume().then(drift);
  });
})();
