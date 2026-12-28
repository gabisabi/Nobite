// Local demo pages for trying Porchlight by hand. No dependencies.
//   node tests/serve.mjs   ->   http://localhost:8099
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css' };
const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function index() {
  const links = JSON.parse(await readFile(new URL('safe-links.json', import.meta.url), 'utf8'));
  const rows = links.map(({ check, href, text, level }) =>
    `<tr><td>${escape(check)}</td><td><a href="${escape(href)}">${escape(text ?? 'Test link')}</a></td><td>${level}</td></tr>`).join('\n');
  const pages = [['pressure', 'Fake urgency'], ['evergreen', 'Countdown that starts over'], ['stuffed', 'Keyword stuffing'], ['alert', 'Support-scam wording'],
    ['newsletter', 'Newsletter pop-up'], ['paywall', 'Paywall (must stay)'], ['login', 'Login box (must stay)'], ['cookies', 'Cookie choice (must stay)'], ['swap', 'Link that changes when clicked']];
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Porchlight demo</title><link rel="stylesheet" href="style.css">
<h1>Porchlight demo</h1>
<p>Hover each link, then click it. Every address uses a reserved name that cannot belong to anyone, except <code>bit.ly</code>, <code>github.com</code> and
<code>google.com</code>, where the path is a dummy. Nothing here hosts malware. On a warning, choose Go Back Safely.</p>
<table><thead><tr><th>Check</th><th>Link</th><th>Expected</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Page demos</h2><ul>${pages.map(([name, title]) => `<li><a href="${name}.html">${title}</a></li>`).join('')}</ul></html>`;
}

export function handler(request, response) {
  const name = new URL(request.url, 'http://localhost').pathname.slice(1);
  const type = TYPES[name.split('.').pop()];
  const body = name === '' ? index() : /^[a-z]+\.(html|css)$/.test(name) ? readFile(new URL(`demo/${name}`, import.meta.url)) : Promise.reject();
  body.then(
    (content) => { response.writeHead(200, { 'content-type': type ?? TYPES.html, 'cache-control': 'no-store' }); response.end(content); },
    () => { response.writeHead(404); response.end('Not found'); });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT) || 8099;
  createServer(handler).listen(port, '127.0.0.1', () => console.log(`Porchlight demo: http://localhost:${port}`));
}
