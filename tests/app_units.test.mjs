// The Windows-only parts, fed with what Windows prints. Run: node --test tests/app_units.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const load = (path) => require(new URL(`../${path}`, import.meta.url).pathname);
load('extension/shared/heuristics.js');
const browsers = load('windows/lib/browsers.js');
const downloads = load('windows/lib/downloads.js');
const { open, clean, DEFAULTS, DATA_PRACTICES } = load('windows/lib/settings.js');

test('installed browsers are read from the registry, without Nobite and Internet Explorer', () => {
  const key = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet';
  const output = ['', `${key}\\Google Chrome`, '    (Default)    REG_SZ    Google Chrome', '',
    `${key}\\Google Chrome\\shell\\open\\command`, '    (Default)    REG_SZ    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"', '',
    `${key}\\Google Chrome\\Capabilities`, '    ApplicationName    REG_SZ    Google Chrome', '',
    `${key}\\Firefox-308046B0AF4A39CB`, '    (Standard)    REG_SZ    Mozilla Firefox', '',
    `${key}\\Firefox-308046B0AF4A39CB\\shell\\open\\command`, '    (Standard)    REG_SZ    C:\\Program Files\\Mozilla Firefox\\firefox.exe', '',
    `${key}\\IEXPLORE.EXE\\shell\\open\\command`, '    (Default)    REG_SZ    C:\\IE\\iexplore.exe', '',
    `${key}\\Nobite`, '    (Default)    REG_SZ    Nobite', `${key}\\Nobite\\shell\\open\\command`, '    (Default)    REG_SZ    "C:\\N\\Nobite.exe"', ''].join('\r\n');
  assert.deepEqual(browsers.browsersIn(output), [
    { name: 'Google Chrome', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
    { name: 'Mozilla Firefox', path: 'C:\\Program Files\\Mozilla Firefox\\firefox.exe' },
  ]);
  assert.deepEqual(browsers.browsersIn(''), []);
});

test('the program is taken out of an open command', () => {
  assert.equal(browsers.programIn('"C:\\A b\\chrome.exe" --single-argument %1'), 'C:\\A b\\chrome.exe');
  assert.equal(browsers.programIn('C:\\A b\\firefox.exe -osint -url "%1"'), 'C:\\A b\\firefox.exe');
  process.env.NOBITE_TEST = 'C:\\X';
  assert.equal(browsers.programIn('"%NOBITE_TEST%\\b.exe" %1'), 'C:\\X\\b.exe');
  assert.equal(browsers.programIn('rundll32 nothing'), '');
  assert.equal(browsers.programIn(undefined), '');
});

test('the source of a download is read from the note browsers attach', () => {
  assert.equal(downloads.parseZone('[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://site.example/\r\nHostUrl=https://cdn.example/a.exe?x=1\r\n'), 'https://cdn.example/a.exe?x=1');
  assert.equal(downloads.parseZone('[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://site.example/\r\nHostUrl=about:internet\r\n'), 'https://site.example/');
  assert.equal(downloads.parseZone('[ZoneTransfer]\r\nZoneId=3'), '');
  for (const name of ['a.crdownload', 'a.zip.part', '~$letter.docx', '.hidden', 'desktop.ini', 'x.TMP']) assert.ok(downloads.UNFINISHED.test(name), name);
  for (const name of ['a.zip', 'party.exe', 'temp.txt']) assert.ok(!downloads.UNFINISHED.test(name), name);
});

test('settings: damaged or hostile files fall back to safe values', () => {
  assert.deepEqual(clean(null), { ...DEFAULTS, trusted: [] });
  assert.deepEqual(clean({ paused: 'yes', trusted: ['https://A.example/x', 5, ''], links: false, extra: 1 }), { ...DEFAULTS, links: false, trusted: ['a.example'] });
  const folder = mkdtempSync(join(tmpdir(), 'nobite-'));
  writeFileSync(join(folder, 'settings.json'), '{"agreed": 1, "pau');
  const settings = open(folder);
  assert.equal(settings.agreed(), false);
  settings.update({ agreed: DATA_PRACTICES, paused: true });
  assert.equal(open(folder).agreed(), true);
  assert.equal(open(folder).get().paused, true);
  settings.update({ agreed: DATA_PRACTICES - 1 });
  assert.equal(open(folder).agreed(), false, 'new data practices ask again');
  rmSync(folder, { recursive: true });
});
