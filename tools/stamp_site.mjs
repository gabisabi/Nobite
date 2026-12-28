// Adds a short fingerprint to every script and style address in index.html, so a browser
// never mixes a new page with an old saved file. Run it after changing the website or extension/shared.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const page = new URL('index.html', root);

export const stamped = (html) => html.replace(/((?:src|href)=")((?:site|extension)\/[^"?]+\.(?:css|js))(?:\?v=\w+)?"/g, (_, start, file) =>
  `${start}${file}?v=${createHash('sha256').update(readFileSync(new URL(file, root))).digest('hex').slice(0, 10)}"`);

if (process.argv[1]?.endsWith('stamp_site.mjs')) writeFileSync(page, stamped(readFileSync(page, 'utf8')));
