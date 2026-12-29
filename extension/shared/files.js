/**
 * shared/files.js — looks for warning signs in a file. Reads only, never runs it.
 *
 * Two entry points, one report format (the same shape as heuristics.js):
 *   checkDownload({ name, size, url })   name and source only. Used for every
 *                                        download, because the browser does not let
 *                                        an extension read a downloaded file.
 *   checkFile(blob, { name, url })       contents too. Used when somebody picks or
 *                                        drops a file on the "Check a file" page.
 *
 * This is pattern matching, not antivirus: it knows what disguises look like, not
 * what known malware looks like.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  if (root.files) return;
  const H = root.heuristics;

  // Not "Safe": a clean result only means that nothing suspicious was noticed.
  const LABELS = Object.freeze({ safe: 'No warning signs', caution: 'Caution', danger: 'Danger' });
  const LIMITS = Object.freeze({ scan: 64 * 1024 * 1024, hash: 1024 * 1024 * 1024, directory: 16 * 1024 * 1024, entries: 20_000, part: 2 * 1024 * 1024 });

  // Endings that matter once a file is on disk. They are left out of the link checks,
  // where ".js" or ".com" in an address is normal.
  const FILE_ONLY = {
    js: [45, 'a script that Windows can run directly'], url: [40, 'a shortcut to a web address'], com: [55, 'an old kind of program'],
    dll: [40, 'a program library'], cpl: [60, 'a Control Panel program'], xll: [60, 'an Excel add-in, which is a program'], msc: [60, 'a Windows console file, which can run commands'],
    chm: [50, 'a help file that can run code'], application: [45, 'an installer that downloads its program'], vhdx: [40, 'a virtual disk'],
    'library-ms': [60, 'a Windows library file, often used to open a stranger’s folder'], 'search-ms': [60, 'a Windows search file, often used to open a stranger’s folder'],
  };
  // Hardly ever sent for an honest reason, so they start at Danger.
  const RARELY_HONEST = new Set(['lnk', 'scr', 'pif', 'hta', 'wsf', 'jse', 'vbe']);
  const riskOf = (ext) => {
    const risk = Object.hasOwn(FILE_ONLY, ext) ? FILE_ONLY[ext] : Object.hasOwn(H.RISKY_EXTENSIONS, ext) ? H.RISKY_EXTENSIONS[ext] : null;
    return risk && [risk[0] + (RARELY_HONEST.has(ext) ? 10 : 0), risk[1]];
  };
  const DISKS = new Set(['iso', 'img', 'vhd', 'vhdx', 'dmg']);
  const SCRIPTS = new Set(['js', 'jse', 'vbs', 'vbe', 'wsf', 'hta', 'ps1', 'bat', 'cmd']);
  const HIDDEN = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
  const FLIPS = /[\u202a-\u202e\u2066-\u2069]/;

  // ───────────────────────── Name and source ─────────────────────────

  const baseName = (path) => String(path ?? '').split(/[\\/]/).pop();
  const shorten = (name, limit = 80) => { const flat = name.replace(/\s+/g, ' '); return flat.length > limit ? flat.slice(0, limit - 1) + '…' : flat; };

  function nameParts(name) {
    const flat = name.replace(new RegExp(HIDDEN, 'g'), '').replace(/[. ]+$/, ''); // Windows drops trailing dots and spaces
    const pieces = flat.toLowerCase().split('.').map((piece) => piece.trim());
    return { flat, ext: pieces.length > 1 ? pieces.at(-1) : '', decoy: pieces.length > 2 && H.DECOY_EXTENSIONS.has(pieces.at(-2)) ? pieces.at(-2) : '' };
  }

  /** Is the name built to hide what the file is? */
  function disguise(name) {
    const { flat, ext, decoy } = nameParts(name);
    const risk = riskOf(ext);
    if (FLIPS.test(name)) {
      return { id: 'name-flipped', kind: ext, points: 80, title: 'The name uses a text-direction trick', detail: `Hidden characters show part of the name backwards. The real ending is ${ext ? '.' + ext : 'missing'}.` };
    }
    if (risk && decoy && !H.ARCHIVES.has(ext)) {
      return { id: 'name-decoy', kind: ext, points: 80, title: `Disguised as a .${decoy} file`, detail: `It really ends in .${ext}, so it is ${risk[1]}. Windows hides the real ending by default.` };
    }
    if (risk && /\s{5,}\.[^.]+$/.test(flat)) {
      return { id: 'name-padded', kind: ext, points: 70, title: 'The real ending is pushed out of sight', detail: `A long gap in the name hides the .${ext} at the end.` };
    }
    if (HIDDEN.test(name)) return { id: 'name-hidden', points: 30, title: 'The name contains invisible characters', detail: 'They can make two different names look the same.' };
    return null;
  }

  /** Judges the address a file came from with the link checks, minus those about the file itself. */
  function sourceSignals(url, lists) {
    if (!url || !/^https?:/i.test(url)) return { host: '', allowed: false, reasons: [] };
    const link = H.analyzeLink({ href: url, rawHref: url, ...lists });
    if (!link.ok) return { host: '', allowed: false, reasons: [] };
    const host = link.displayHost;
    if (link.tag === 'allowed') return { host, allowed: true, reasons: [] };
    if (link.tag === 'blocked') return { host, allowed: false, reasons: [{ id: 'source', points: 60, title: 'Came from a site you blocked', detail: `${host} is on your blocklist.` }] };
    const others = link.reasons.filter((reason) => !['risky-download', 'double-extension'].includes(reason.id));
    const points = others.reduce((sum, reason) => sum + reason.points, 0);
    if (points < H.THRESHOLDS.caution) return { host, allowed: false, reasons: [] };
    return { host, allowed: false, reasons: [{ id: 'source', points: points >= H.THRESHOLDS.danger ? 60 : 25, title: 'Came from a suspicious address', detail: `${host}: ${others[0].title}.` }] };
  }

  function finish(result, reasons) {
    reasons.sort((a, b) => b.points - a.points);
    const score = Math.min(100, reasons.reduce((sum, reason) => sum + reason.points, 0));
    const level = score >= H.THRESHOLDS.danger ? 'danger' : score >= H.THRESHOLDS.caution ? 'caution' : 'safe';
    return { ok: true, ...result, score, level, label: LABELS[level], reasons, summary: reasons[0]?.title ?? 'No warning signs noticed' };
  }

  /** Adds a finding to a finished report, for something learned separately. */
  const addReason = (result, reason) => Object.assign(result, finish(result, [...result.reasons, reason]));

  // Office documents say in their ending that they may hold macros; plain .docx and .xlsx cannot.
  const MACRO_DOCUMENT = /^(?:docm|dotm|xlsm|xltm|xlam|pptm|potm|ppsm|ppam)$/;

  function checkDownload({ name, size = null, url = '', allow, block, ratings }) {
    const clean = baseName(name) || 'unnamed file';
    const { ext } = nameParts(clean);
    const source = sourceSignals(url, { allow, block, ratings });
    const reasons = [...source.reasons];
    const trick = disguise(clean);
    const risk = riskOf(ext);
    if (trick) reasons.push(trick);
    else if (risk && !source.allowed) reasons.push({ id: 'type', kind: ext, points: risk[0], title: `A .${ext} file`, detail: `This is ${risk[1]}. Only open it if you asked for it and know the source.` });
    else if (MACRO_DOCUMENT.test(ext) && !source.allowed) reasons.push({ id: 'macros', points: 30, title: 'A document that can hold macros', detail: 'Macros are small programs inside a document. Never press “Enable content” unless you know who made it and why it needs them.' });
    return finish({ name: clean, size, ext, source: source.host, type: '', contents: false, notes: [] }, reasons);
  }

  // ───────────────────────── What the bytes are ─────────────────────────

  const latin = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return text; };
  const wide = (text) => [...text].map((c) => c + '\0').join(''); // as UTF-16LE looks when read one byte at a time

  const KINDS = {
    program: 'Windows program', linux: 'Linux program', mac: 'macOS program or Java class', shortcut: 'Windows shortcut', pdf: 'PDF document', zip: 'ZIP archive',
    ole: 'Older Office document or Windows installer', rar: 'RAR archive', '7z': '7-Zip archive', gzip: 'Compressed archive', cab: 'Windows cabinet archive', image: 'Picture',
    media: 'Media file', disk: 'Disk image', rtf: 'Rich text document', svg: 'SVG picture', html: 'Web page', text: 'Plain text file', empty: 'Empty file', unknown: '',
  };
  const RUNS = new Set(['program', 'linux', 'mac', 'shortcut']);

  function sniff(head) {
    if (!head.length) return 'empty';
    const text = latin(head.subarray(0, 4096));
    const starts = (...options) => options.some((option) => text.startsWith(option));
    if (starts('MZ')) return 'program';
    if (starts('\x7fELF')) return 'linux';
    if (starts('\xfe\xed\xfa\xce', '\xfe\xed\xfa\xcf', '\xce\xfa\xed\xfe', '\xcf\xfa\xed\xfe', '\xca\xfe\xba\xbe')) return 'mac';
    if (starts('L\0\0\0\x01\x14\x02\0')) return 'shortcut';
    if (text.slice(0, 1024).includes('%PDF-')) return 'pdf';
    if (starts('PK\x03\x04', 'PK\x05\x06')) return 'zip';
    if (starts('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')) return 'ole';
    if (starts('Rar!\x1a\x07')) return 'rar';
    if (starts('7z\xbc\xaf\x27\x1c')) return '7z';
    if (starts('\x1f\x8b')) return 'gzip';
    if (starts('MSCF')) return 'cab';
    if (starts('\xff\xd8\xff', '\x89PNG\r\n\x1a\n', 'GIF87a', 'GIF89a', 'II*\0', 'MM\0*', '\0\0\x01\0') || (starts('BM') && head.length > 26 && head[14] < 128 && !head[15]) || (starts('RIFF') && text.slice(8, 12) === 'WEBP')) return 'image';
    if (/^ftyp(avif|heic|heix|mif1)/.test(text.slice(4, 12))) return 'image';
    if (text.slice(4, 8) === 'ftyp' || starts('ID3', '\xff\xfb', '\xff\xf3', '\xff\xf1', 'OggS', 'fLaC', '\x1aE\xdf\xa3', 'RIFF', 'FLV')) return 'media';
    if (starts('vhdxfile', 'conectix') || (head.length > 32774 && latin(head.subarray(32769, 32774)) === 'CD001')) return 'disk';
    if (starts('{\\rtf')) return 'rtf';
    const plain = text.replace(/^(\xef\xbb\xbf)?\s*/, '').toLowerCase();
    if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!doctype svg[^>]*>\s*)?<svg[\s>]/.test(plain)) return 'svg';
    if (/^(<!--[\s\S]*?-->\s*)*<(!doctype html|html|head|body|script|meta|title)[\s>]/.test(plain)) return 'html';
    if (starts('\xff\xfe', '\xfe\xff')) return 'text';
    return /[\0-\x08\x0e-\x1a\x1c-\x1f]/.test(text) ? 'unknown' : 'text';
  }

  // Which contents are normal for an ending. Lenient where programs really do mix
  // them up: pictures are often mislabelled, and many ".xls" exports are web pages.
  const NORMAL = {};
  const normal = (endings, ...kinds) => { for (const ending of endings.split(' ')) NORMAL[ending] = new Set(kinds); };
  normal('pdf', 'pdf');
  normal('docx xlsx pptx docm xlsm pptm', 'zip', 'ole');
  normal('doc xls ppt', 'ole', 'zip', 'rtf', 'html', 'text', 'svg');
  normal('jpg jpeg png gif webp bmp ico tif tiff heic avif', 'image');
  normal('mp3 mp4 m4a m4v mov avi mkv webm wav ogg flac', 'media', 'unknown');
  normal('zip', 'zip');
  normal('rar', 'rar');
  normal('7z', '7z');
  normal('txt csv log md json', 'text', 'html', 'svg', 'unknown');

  // ───────────────────────── Looking inside ─────────────────────────

  /** Reads a ZIP's table of contents without unpacking anything. */
  async function listZip(read, size) {
    const tailStart = Math.max(0, size - 65_557);
    const tail = await read(tailStart, size);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { end = i; break; }
    if (end < 0) return null;
    const view = new DataView(tail.buffer, tail.byteOffset + end);
    const length = view.getUint32(12, true), start = view.getUint32(16, true);
    if (start === 0xffffffff || length > LIMITS.directory || start + length > size) return null;
    const table = await read(start, start + length);
    const data = new DataView(table.buffer, table.byteOffset, table.byteLength);
    const entries = [];
    for (let at = 0; at + 46 <= table.length && entries.length < LIMITS.entries;) {
      if (data.getUint32(at, true) !== 0x02014b50) return null;
      const flags = data.getUint16(at + 8, true), nameLength = data.getUint16(at + 28, true);
      entries.push({
        name: new TextDecoder().decode(table.subarray(at + 46, at + 46 + nameLength)), locked: Boolean(flags & 1), method: data.getUint16(at + 10, true),
        packed: data.getUint32(at + 20, true), full: data.getUint32(at + 24, true), at: data.getUint32(at + 42, true),
      });
      at += 46 + nameLength + data.getUint16(at + 30, true) + data.getUint16(at + 32, true);
    }
    return entries;
  }

  /** Unpacks one small part in memory. Stops at the limit, whatever the ZIP claims. */
  async function zipText(read, entry) {
    if (!entry || entry.locked || entry.packed > LIMITS.part || ![0, 8].includes(entry.method)) return '';
    const header = await read(entry.at, entry.at + 30);
    if (header.length < 30) return '';
    const from = entry.at + 30 + (header[26] | header[27] << 8) + (header[28] | header[29] << 8);
    const packed = await read(from, from + entry.packed);
    if (entry.method === 0) return latin(packed);
    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    let text = '';
    try {
      while (text.length < LIMITS.part) { const { done, value } = await reader.read(); if (done) break; text += latin(value); }
    } catch { /* damaged part: use what was read */ }
    reader.cancel().catch(() => {});
    return text;
  }

  const quoteSome = (names) => names.slice(0, 3).map((name) => `“${shorten(baseName(name), 50)}”`).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');

  async function insideZip(read, size, ext, notes) {
    const entries = await listZip(read, size);
    if (!entries) return { type: '', reasons: [{ id: 'unreadable', points: 30, title: 'The archive could not be read', detail: 'It is damaged, unusually large or built in an unusual way, so Nobite could not list what is inside.' }] };
    const reasons = [];
    const names = new Set(entries.map((entry) => entry.name));
    const files = entries.filter((entry) => !entry.name.endsWith('/'));
    const has = (pattern) => files.find((entry) => pattern.test(entry.name));

    if (names.has('[Content_Types].xml') && !has(/^AppxManifest\.xml$/i)) {
      if (has(/(^|\/)vbaProject\.bin$/i)) reasons.push({ id: 'macros', points: 45, title: 'Contains macros', detail: 'Macros are small programs inside a document. Never press “Enable content” unless you know who made it and why it needs them.' });
      const relations = (await Promise.all(files.filter((entry) => /_rels\/(settings|document|workbook|presentation)\.xml\.rels$/i.test(entry.name)).slice(0, 4).map((entry) => zipText(read, entry)))).join('');
      if (/attachedTemplate[^>]*TargetMode="External"|TargetMode="External"[^>]*attachedTemplate/i.test(relations) && /Target="https?:/i.test(relations)) {
        reasons.push({ id: 'remote-template', points: 60, title: 'Fetches more content from the internet when opened', detail: 'The document loads its template from a web address. Attackers use this to add macros after a file has been checked.' });
      }
      if (has(/embeddings\/.*\.bin$/i)) reasons.push({ id: 'embedded', points: 20, title: 'Has another file embedded in it', detail: 'Do not double-click icons inside the document unless you expected them.' });
      return { type: 'Office document', reasons };
    }
    // Something named .zip is listed like any archive, even if it could also run.
    if (ext !== 'zip' && (ext === 'jar' || names.has('META-INF/MANIFEST.MF'))) return { type: names.has('AndroidManifest.xml') ? 'Android app package' : 'Java program', runs: true, reasons };
    if (ext !== 'zip' && names.has('AndroidManifest.xml')) return { type: 'Android app package', runs: true, reasons };
    if (ext !== 'zip' && has(/^AppxManifest\.xml$/i)) return { type: 'Windows app package', runs: true, reasons };

    const tricks = files.filter((entry) => (disguise(baseName(entry.name))?.points ?? 0) >= 70);
    const programs = files.filter((entry) => { const part = nameParts(baseName(entry.name)).ext; return riskOf(part) && !H.ARCHIVES.has(part) && !DISKS.has(part) && part !== 'dll' && part !== 'js' && part !== 'url'; });
    const nested = files.filter((entry) => { const part = nameParts(baseName(entry.name)).ext; return H.ARCHIVES.has(part) || DISKS.has(part); });
    if (tricks.length) reasons.push({ id: 'zip-disguise', points: 80, title: 'Contains a disguised program', detail: `${quoteSome(tricks.map((entry) => entry.name))} pretends to be something else.` });
    else if (programs.length) reasons.push({ id: 'zip-program', points: 40, title: programs.length === 1 ? 'Contains a program or script' : `Contains ${programs.length} programs or scripts`, detail: `${quoteSome(programs.map((entry) => entry.name))}. Normal for software you chose to download, and a warning sign in an “invoice” or “photos”.` });
    if (files.some((entry) => entry.locked)) reasons.push({ id: 'zip-locked', points: 25, title: 'Password-protected', detail: 'Antivirus cannot look inside without the password. Scammers put the password in the message for exactly that reason.' });
    if (nested.length) reasons.push({ id: 'zip-nested', points: 10, title: 'Contains another archive', detail: `${quoteSome(nested.map((entry) => entry.name))} was not looked into.` });
    if (files.some((entry) => /(^|[\\/])\.\.([\\/]|$)|^[\\/]|^[a-z]:/i.test(entry.name))) reasons.push({ id: 'zip-escape', points: 60, title: 'Tries to write outside its folder', detail: 'A file inside has a path that would place it somewhere else on your computer.' });
    const full = files.reduce((sum, entry) => sum + entry.full, 0);
    if (full > 1e9 && full > size * 200) reasons.push({ id: 'zip-bomb', points: 60, title: 'Unpacks to an extreme size', detail: `About ${sizeText(full)} from ${sizeText(size)}. This can fill a disk or crash programs.` });
    notes.push(`${files.length.toLocaleString('en')} ${files.length === 1 ? 'file' : 'files'} inside, checked by name only.`);
    return { type: '', reasons };
  }

  function insideProgram(bytes, notes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const at = bytes.length > 64 ? view.getUint32(60, true) : 0;
    if (!at || at + 24 + 160 > bytes.length || view.getUint32(at, true) !== 0x4550) return [];
    const optional = at + 24;
    const table = optional + (view.getUint16(optional, true) === 0x20b ? 112 : 96) + 4 * 8; // fifth entry: certificates
    if (table + 8 > bytes.length) return [];
    if (view.getUint32(table + 4, true) > 0) {
      notes.push('Has a digital signature, which Nobite did not verify. In Windows, right-click the file and open Properties, then Digital Signatures, to see who signed it.');
      return [];
    }
    return [{ id: 'unsigned', points: 10, title: 'Not signed by its maker', detail: 'Most well-known software carries a digital signature. Small and hobby projects often do not.' }];
  }

  function insideText(kind, ext, text) {
    const reasons = [];
    if (kind === 'svg' && /<script|\son\w+\s*=|javascript:/i.test(text)) reasons.push({ id: 'svg-code', points: 60, title: 'A picture that runs code', detail: 'This picture contains a script, which ordinary pictures do not need.' });
    if (kind === 'html') {
      if (/type\s*=\s*["']?password/i.test(text)) reasons.push({ id: 'html-login', points: 60, title: 'A web page file that asks for a password', detail: 'Real services do not send their sign-in page as a file. This is a common way to steal passwords.' });
      if (/createObjectURL|msSaveOrOpenBlob/.test(text) && /atob\s*\(|Uint8Array|fromCharCode/.test(text)) reasons.push({ id: 'html-smuggle', points: 60, title: 'Builds another file when opened', detail: 'The page unpacks a hidden file on your computer, which gets past email filters.' });
      else if (/(eval|document\.write)\s*\(\s*(unescape|atob|decodeURIComponent)|(\\x[0-9a-f]{2}){40}|(%[0-9a-f]{2}){80}/i.test(text)) reasons.push({ id: 'html-hidden', points: 35, title: 'Hides part of its code', detail: 'The page scrambles its own code, which honest pages rarely do.' });
      if (!reasons.length) reasons.push({ id: 'html-file', points: 10, title: 'A web page saved as a file', detail: 'Do not type passwords into pages that were sent to you as a file.' });
    }
    if (SCRIPTS.has(ext) && /-e(nc(odedcommand)?)?\s+[a-z0-9+/=]{40}|FromBase64String|DownloadString|DownloadFile|Invoke-WebRequest|Invoke-Expression|\biex\b|bitsadmin|certutil(\.exe)?\s+.*-(urlcache|decode)|mshta|MSXML2\.XMLHTTP|ADODB\.Stream|WScript\.Shell/i.test(text)) {
      reasons.push({ id: 'script-fetch', points: 30, title: 'Hides or downloads more code', detail: 'The script uses commands that fetch or unpack something else and run it.' });
    }
    return reasons;
  }

  function insideBinary(kind, text, ext, notes) {
    const reasons = [];
    if (kind === 'pdf') {
      if (/\/Launch\b/.test(text)) reasons.push({ id: 'pdf-launch', points: 50, title: 'Can start a program', detail: 'The PDF contains a command that opens something else on your computer.' });
      if (/\/JavaScript\b/.test(text)) reasons.push({ id: 'pdf-script', points: 20, title: 'Contains a script', detail: 'Some forms use this. An ordinary invoice or letter does not need it.' });
      if (/\/EmbeddedFile\b/.test(text)) reasons.push({ id: 'pdf-attachment', points: 20, title: 'Has another file attached inside', detail: 'Do not open the attachment unless you expected it.' });
      notes.push('Parts of a PDF can be compressed, and Nobite does not look inside those.');
    }
    if (kind === 'ole') {
      if (text.includes(wide('_VBA_PROJECT'))) reasons.push({ id: 'macros', points: 45, title: 'Contains macros', detail: 'Macros are small programs inside a document. Never press “Enable content” unless you know who made it and why it needs them.' });
      if (text.includes(wide('EncryptedPackage'))) reasons.push({ id: 'locked', points: 25, title: 'Password-protected', detail: 'Antivirus cannot look inside without the password. Scammers put the password in the message for exactly that reason.' });
    }
    if (kind === 'shortcut') {
      const flat = text.replace(/\0/g, '').toLowerCase();
      const tool = ['powershell', 'mshta', 'cmd.exe', 'rundll32', 'wscript', 'cscript', 'regsvr32', 'curl'].find((name) => flat.includes(name));
      if (tool) reasons.push({ id: 'shortcut-tool', points: 30, title: `Starts ${tool}`, detail: 'A shortcut that runs a command tool is a common way to install malware.' });
    }
    return reasons;
  }

  // ───────────────────────── The full check ─────────────────────────

  const isMsi = (ext) => ext === 'msi' || ext === 'msp';

  async function checkFile(blob, { name = blob.name, url = '', allow, block, ratings } = {}) {
    const read = async (from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer());
    const clean = baseName(name) || 'unnamed file';
    const { ext } = nameParts(clean);
    const notes = [];
    let head;
    try { head = await read(0, 65_536); } catch { return { ok: false, error: 'The file could not be read. If it is a folder, choose a file inside it. It may also have been moved, or removed by your antivirus.' }; }

    const kind = sniff(head);
    const source = sourceSignals(url, { allow, block, ratings });
    const reasons = [...source.reasons];
    const trick = disguise(clean);
    if (trick) reasons.push(trick);
    const risk = riskOf(ext);
    let type = KINDS[kind];
    if (isMsi(ext) && kind === 'ole') type = 'Windows installer';

    let inside = [];
    let runs = RUNS.has(kind);
    if (kind === 'zip') {
      const zip = await insideZip(read, blob.size, ext, notes);
      inside = zip.reasons;
      type = zip.type || type;
      runs = Boolean(zip.runs);
    } else if (kind === 'program') {
      inside = insideProgram(head, notes);
    } else if (['pdf', 'ole', 'shortcut', 'svg', 'html', 'text'].includes(kind)) {
      if (blob.size > LIMITS.scan) notes.push(`Only the first ${sizeText(LIMITS.scan)} were searched.`);
      const text = latin(await read(0, LIMITS.scan));
      inside = ['svg', 'html', 'text'].includes(kind) ? insideText(kind, ext, text.replace(/\0/g, '')) : insideBinary(kind, text, ext, notes);
    }

    // What it is, then whether that fits the name.
    const expected = Object.hasOwn(NORMAL, ext) ? NORMAL[ext] : null;
    const shown = (type || 'something else').replace(/^(Compressed|Disk|Media|Older|Picture|Plain|Rich|Web)/, (word) => word.toLowerCase());
    const article = /^([aeiou]|SVG)/i.test(shown) ? 'an' : 'a';
    if (runs && (!risk || H.ARCHIVES.has(ext) || DISKS.has(ext))) {
      reasons.push(expected
        ? { id: 'mismatch', kind: 'program', points: 80, title: `A program pretending to be a .${ext} file`, detail: `The name says .${ext}, but the contents are ${article} ${shown}.` }
        : { id: 'type', kind: ext, points: 45, title: `Contains ${article} ${shown}`, detail: `Its ending${ext ? `, .${ext},` : ''} does not say so.` });
    } else if (H.ARCHIVES.has(ext) && ['rar', '7z'].includes(kind)) {
      reasons.push({ id: 'type', kind: ext, points: 30, title: 'Nobite cannot look inside', detail: `It can only list ZIP archives. Check the files again after you unpack this .${ext} file.` });
    } else if (expected && kind !== 'empty' && !expected.has(kind)) {
      reasons.push({ id: 'mismatch', points: kind === 'unknown' || kind === 'text' ? 20 : 35, title: 'The contents do not match the name', detail: `The name says .${ext}, but ${type ? `the contents look like ${article} ${shown}` : 'the contents are something else'}. It may be a failed download or a disguise.` });
    } else if (risk && !H.ARCHIVES.has(ext) && !trick && !source.allowed) {
      reasons.push({ id: 'type', kind: ext, points: risk[0], title: `A .${ext} file`, detail: `This is ${risk[1]}. Only open it if you asked for it and know the source.` });
    }
    reasons.push(...inside);
    if (kind === 'empty') notes.push('The file is empty, so there was nothing to look at.');
    return finish({ name: clean, size: blob.size, ext, source: source.host, type, contents: true, notes }, reasons);
  }

  /** SHA-256 as hex, or '' when the file is too large to hold in memory. */
  async function fingerprint(blob) {
    if (blob.size > LIMITS.hash) return '';
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function sizeText(bytes) {
    if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024, unit = 0;
    while (value >= 1023.5 && unit < units.length - 1) { value /= 1024; unit++; }
    return `${value < 10 ? value.toFixed(1).replace(/\.0$/, '') : Math.round(value)} ${units[unit]}`;
  }

  root.files = Object.freeze({ checkDownload, checkFile, addReason, fingerprint, sizeText, baseName, LIMITS, LABELS });
})();
