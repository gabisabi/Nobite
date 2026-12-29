/**
 * Step 2: turns texts.jsonl into tokens.tsv, with the same code the extension uses to read
 * a message (shared/wording.js), so that training and checking see the same words.
 *
 *     node tools/wording/words.mjs <folder>
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import '../../extension/shared/heuristics.js';
import '../../extension/shared/wording_table.js';
import '../../extension/shared/wording.js';

const folder = process.argv[2];
const out = createWriteStream(`${folder}/tokens.tsv`);
for await (const line of createInterface({ input: createReadStream(`${folder}/texts.jsonl`) })) {
  const [part, source, label, text] = JSON.parse(line);
  const { found, single } = globalThis.Nobite.wording.features(text);
  if (single >= 3) out.write(`${[part, source, label, single, [...found].join('|')].join('\t')}\n`);
}
out.end();
