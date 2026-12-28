/**
 * Regenerates every store image in store/ from the real extension.
 *   node tools/store_assets.mjs     (needs Playwright, like the browser tests)
 *
 * The screenshots are plain captures of the running extension on made-up pages,
 * because the store asks for full-bleed images without padding. The name comes from
 * manifest.json. It also redraws extension/icons from icon.svg. The store wants the
 * 128 px one as 96 px of artwork with 16 px of clear space around it. Edge
 * Add-ons uses logo-300.png instead.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const extension = join(root, 'extension');
const NAME = /"short_name":\s*"([^"]+)"/.exec(readFileSync(join(extension, 'manifest.json'), 'utf8'))[1];
const svg = (name) => `data:image/svg+xml;base64,${readFileSync(join(extension, 'icons', name)).toString('base64')}`;
const icon = svg('icon.svg');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ───────────── Made-up pages to photograph the extension on ─────────────

const STYLE = `<style>body{margin:0;font:17px/1.6 Inter,system-ui,sans-serif;color:#22262b;background:#fff}main{max-width:720px;margin:0 auto;padding:44px 32px}
  h1{font-size:27px;line-height:1.25;margin:0 0 6px}.meta{color:#626b75;font-size:15px;margin:0 0 26px;padding-bottom:18px;border-bottom:1px solid #e3e6ea}a{color:#1a56c4}
  .shop{display:grid;grid-template-columns:300px 1fr;gap:36px;align-items:start}.photo{height:300px;border-radius:10px;background:radial-gradient(circle at 50% 38%,#ffe9b8 0 17%,transparent 18%),linear-gradient(#e9dfd0,#cdbda6)}
  .price{font-size:24px;font-weight:650;margin:0 0 14px}.hot{color:#b3261e;font-weight:650}button{font:600 16px Inter,sans-serif;padding:12px 26px;border:0;border-radius:8px;background:#22262b;color:#fff}</style>`;
const PAGES = {
  'mail.example': `<main><h1>Unusual sign-in to your account</h1><p class="meta">From: Northbank Support &nbsp;·&nbsp; To: you</p>
    <p>Dear customer,</p><p>We noticed a sign-in from a new device. Please confirm your details within 24 hours to keep your account open:</p>
    <p><a id="link" href="http://203.0.113.7/northbank/login">https://www.northbank.example/login</a></p><p>Thank you,<br>The Northbank team</p></main>`,
  'forum.example': `<main><h1>Anyone have the slides from Tuesday?</h1><p class="meta">Posted in General &nbsp;·&nbsp; 6 replies</p>
    <p>Found them, I think. They are here: <a id="link" href="https://bit.ly/__dummy__">https://bit.ly/__dummy__</a></p>
    <p>Let me know if the link still works for you. I can upload them again tonight if it does not.</p></main>`,
  'shop.example': `<main class="shop"><div class="photo"></div><div><h1>Brass desk lamp</h1><p class="price">€49.00</p>
    <p class="hot">Only 1 left in stock!</p><p>14 people are viewing this right now.</p><p>Offer ends in <b class="countdown" id="t">00:00:04</b></p><button>Add to basket</button></div></main>
    <script>let left = 4; setInterval(() => { left = left ? left - 1 : 600; document.getElementById('t').textContent = new Date(left * 1000).toISOString().slice(11, 19); }, 1000);</script>`,
  'news.example': `<main style="margin-left:0"><h1>Tram line 4 reopens after two years</h1><p class="meta">City desk &nbsp;·&nbsp; 3 min read</p>
    <p>The first tram left the harbour at 5:12 this morning, eleven minutes late and with a full car. Repairs to the bridge had kept the line closed since the spring floods.</p>
    <p>Trams run every ten minutes until midnight. The night bus that replaced them stops on Sunday.</p><p>Residents of the hill district had asked for a later last tram. The operator says it will look at passenger numbers in March.</p></main><script src="http://www.google-analytics.com/a.js"></script><script src="http://www.googletagmanager.com/b.js"></script>`,
};
const server = createServer((request, response) => {
  const page = PAGES[request.headers.host.replace(/:\d+$/, '')];
  response.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  response.end(page ? `<!DOCTYPE html><html lang="en"><title>Demo</title>${STYLE}<body>${page}` : '');
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));

// ───────────── Icons first, because the screenshots show them ─────────────

const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const margin = size === 128 ? 16 : 0;
  await page.setContent(`<style>body{margin:${margin}px}img{display:block;width:${size - 2 * margin}px}</style><img src="${size <= 32 ? svg('icon-small.svg') : icon}">`);
  const file = await page.screenshot({ omitBackground: true });
  writeFileSync(join(extension, 'icons', `icon${size}.png`), file);
  if (size === 128) writeFileSync(join(root, 'store', 'icon-128.png'), file);
  await page.close();
}
const logo = await browser.newPage({ viewport: { width: 300, height: 300 }, deviceScaleFactor: 1 });
await logo.setContent(`<style>body{margin:0}img{display:block;width:300px}</style><img src="${icon}">`);
writeFileSync(join(root, 'store', 'logo-300.png'), await logo.screenshot({ omitBackground: true }));
await logo.close();

// ───────────── Photograph the extension ─────────────

const VIEW = { width: 1024, height: 640 }; // times 1.25 = the 1280x800 the store asks for
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'store-')), {
  channel: 'chromium', headless: true, viewport: VIEW, deviceScaleFactor: 1.25, colorScheme: 'light',
  args: ['--no-proxy-server', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
    `--host-resolver-rules=MAP *:80 127.0.0.1:${server.address().port}, MAP * ~NOTFOUND`],
});
context.setDefaultTimeout(8000);
const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
const id = new URL(worker.url()).host;
await worker.evaluate(async () => { await Nobite.storage.agree(); await scheduleApply(); });
const picture = async (page, options) => `data:image/png;base64,${(await page.screenshot(options)).toString('base64')}`;
async function open(host) { const page = await context.newPage(); await page.goto(`http://${host}/`); await sleep(600); return page; }

const mail = await open('mail.example');
await mail.mouse.move(5, 5);
await mail.hover('#link');
await sleep(900);
const hover = await picture(mail);

const [warning] = await Promise.all([mail.waitForURL(/warning\.html/).then(() => mail), mail.click('#link')]);
await sleep(500);
const danger = await picture(warning);

const forum = await open('forum.example');
await forum.click('#link');
await sleep(900); // the buttons unlock after half a second
await forum.keyboard.press('Tab');
await forum.keyboard.press('Enter'); // Inspect Only
await sleep(300);
const caution = await picture(forum);

const shop = await open('shop.example');
await sleep(8000); // long enough for its countdown to run out and start again
await shop.mouse.click(130, 606); // unfold the note; its shadow root is closed to scripts
await sleep(400);
const pressure = await picture(shop);

const news = await open('news.example');
await news.evaluate(() => Promise.all(['www.google-analytics.com/c.js', 'www.googletagmanager.com/d.js'].map((path) => new Promise((done) => {
  document.head.append(Object.assign(document.createElement('script'), { src: `http://${path}`, onload: done, onerror: done }));
}))));
await worker.evaluate(async () => {
  const { storage } = Nobite;
  await storage.addToList('allow', 'library.example');
  await storage.addToList('block', 'account-check.example');
  await storage.setNote('shop.example', { rating: 2, note: 'Countdown starts over' });
});
const popup = await context.newPage();
await popup.setViewportSize({ width: 380, height: 575 });
await popup.addInitScript(() => {
  const query = chrome.tabs.query.bind(chrome.tabs);
  chrome.tabs.getCurrent = async () => undefined; // behave as the toolbar popup, not as a tab
  chrome.tabs.query = async (filter) => (filter.active ? (await query({})).filter((t) => t.url === 'http://news.example/') : query(filter));
});
await popup.goto(`chrome-extension://${id}/popup/popup.html`);
await sleep(900);
const dashboard = await picture(popup);
const article = await picture(news);

// ───────────── Lay the captures out at the sizes the store asks for ─────────────

const BASE = `<meta charset="utf-8"><style>*{box-sizing:border-box;margin:0}body{overflow:hidden;font-family:"Inter Display",Inter,system-ui,sans-serif;color:#fff;background:#131418}
  h1{font-weight:700;letter-spacing:-.015em}img{display:block}</style>`;
const full = (source) => `${BASE}<img src="${source}" style="width:1280px;height:800px">`;
// The browser draws the toolbar popup outside the page, so it is laid over the page here at its real size.
const withPopup = (page, popup) => `${full(page)}<img src="${popup}" style="position:absolute;top:14px;right:18px;width:475px;border-radius:12px;box-shadow:0 10px 40px #0006">`;
// The logo without its tile, and with the fishing line running in from the left edge.
const art = readFileSync(join(extension, 'icons/icon.svg'), 'utf8').replace(/<rect[^>]*>/, '').replace('M0 46.5C', 'M-400 60C-250 30 -90 28 0 46.5C');
if (!art.includes('M-400')) throw new Error('icon.svg changed: adjust the line in store_assets.mjs');
const tile = (width, height, size, side) => `${BASE}<style>body{width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center;gap:${size * 0.3}px}h1{font-size:${size}px;line-height:1}svg{width:${side}px;overflow:visible}</style>
  ${art}<h1>${NAME}</h1>`;

const IMAGES = {
  'screenshot-1-warning': [1280, 800, full(danger)],
  'screenshot-2-hover': [1280, 800, full(hover)],
  'screenshot-3-inspect': [1280, 800, full(caution)],
  'screenshot-4-dashboard': [1280, 800, withPopup(article, dashboard)],
  'screenshot-5-pressure': [1280, 800, full(pressure)],
  'promo-small-440x280': [440, 280, tile(440, 280, 58, 170)],
  'promo-marquee-1400x560': [1400, 560, tile(1400, 560, 150, 430)],
};
for (const [name, [width, height, html]] of Object.entries(IMAGES)) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  writeFileSync(join(root, 'store', `${name}.png`), await page.screenshot());
  await page.close();
}

await Promise.all([browser.close(), context.close()]);
server.close();
console.log(`Wrote ${Object.keys(IMAGES).length + 2} images to store/`);
