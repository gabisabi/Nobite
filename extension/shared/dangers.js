/**
 * shared/dangers.js — says in plain words what could go wrong.
 *
 * The checks collect signs ("ends in .exe"). People need the consequence ("it could
 * steal your logins"). This maps every sign to the harm it usually goes with. These
 * are possibilities, never findings: nothing here watched a file or a page do them.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  if (root.dangersIn) return;

  // Each title completes the sentence "If it is harmful, it could …".
  const DANGERS = {
    // links and pages
    fake: ['Steal passwords or card details', 'A fake page sends whatever you type to the person who made it.'],
    hidden: ['Take you somewhere you did not choose', 'The real destination is out of sight. It could be a scam page or a download.'],
    snoop: ['Let others see what you type', 'The page is not encrypted, so people on the same network can read or change it.'],
    hijack: ['Take over an account you are signed in to', 'Code in an address can act as you on the site that is open.'],
    rush: ['Rush you into paying', 'Made-up deadlines leave no time to compare prices or check the shop.'],
    remote: ['Get into your computer', 'Fake support asks to control your PC, or to be paid for a repair you do not need.'],
    money: ['Take money you cannot get back', 'Gift cards and crypto are almost never refunded.'],
    wallet: ['Empty your crypto wallet', 'Whoever has the recovery phrase owns the wallet. No real service asks for it.'],
    // emails
    advance: ['Take a “fee” and give you nothing', 'The promised money, prize or job does not exist.'],
    diverted: ['Send your payment to a criminal', 'A bank transfer is hard to get back once it is sent.'],
    identity: ['Use your details to pretend to be you', 'Passwords, codes and documents are enough to get into accounts or open new ones.'],
    pills: ['Send you fake medicine, or none', 'Medicine sold this way can be harmful, and the card you pay with can be misused.'],
    // files
    access: ['Read, change or lock your files', 'A program you open can reach the same files as you.'],
    logins: ['Steal your logins', 'It can copy saved passwords and get into your accounts, games and chats.'],
    extras: ['Install things you did not ask for', 'Installers can add other programs, ads or browser changes. Read each step before you click Next.'],
    phone: ['Read messages and accounts on your phone', 'Apps from outside the official store are not checked by it.'],
    system: ['Change how Windows works', 'It edits settings that programs and Windows itself rely on.'],
    inside: ['Hide a harmful file inside', 'After you unpack it, check the files again before you open them.'],
    fooled: ['Trick you into running it', 'It is made to look like something else, which honest files do not need.'],
    copy: ['Be a fake or altered copy', 'The address it came from is suspicious, so it may not be the real thing.'],
    stranger: ['Come from someone other than it says', 'Without a signature, nothing proves who made it.'],
    macros: ['Start a program from inside the document', 'This happens when somebody presses “Enable content”.'],
    fetch: ['Bring in something harmful later', 'It can load more from the internet after it was checked.'],
    unseen: ['Get past your antivirus', 'Antivirus cannot look inside without the password.'],
    outside: ['Replace files elsewhere on your PC', 'Unpacking it could put files outside the folder you chose.'],
    flood: ['Fill your disk or freeze your PC', 'It unpacks to far more than its size suggests.'],
  };

  const INSTALLERS = new Set(['exe', 'msi', 'msix', 'appx', 'application', 'pkg', 'dmg']);
  const CONTAINERS = new Set(['zip', 'rar', '7z', 'iso', 'img', 'vhd', 'vhdx']);
  const POINTERS = new Set(['url', 'library-ms', 'search-ms']);
  function ofProgram(ending) {
    if (CONTAINERS.has(ending)) return ['inside'];
    if (POINTERS.has(ending)) return ['hidden'];
    if (ending === 'apk') return ['phone', 'logins'];
    if (ending === 'reg') return ['system'];
    return ['access', 'logins', ...(INSTALLERS.has(ending) ? ['extras'] : [])];
  }

  /** For a link or a file inside an email: “sign:kind” of the worst thing about it. */
  function within(sign) {
    const [id, kind = ''] = sign.split(':');
    return dangerIds({ id, kind });
  }

  const disguised = (ending) => ['fooled', ...ofProgram(ending)];
  const BY_SIGN = {
    // heuristics.js
    'script-url': ['hijack'], 'custom-block': [], userinfo: ['fake'], 'deceptive-text': ['fake'], homograph: ['fake'], lookalike: ['fake'], typosquat: ['fake'], 'mixed-script': ['fake'], punycode: ['fake'],
    'raw-ip': ['fake', 'hidden'], shortener: ['hidden'], 'risky-download': ofProgram, 'double-extension': disguised, 'user-content': ['fake'], 'nested-redirect': ['hidden'],
    'no-https': ['snoop'], 'low-rating': [], 'many-subdomains': ['fake'], 'risky-tld': ['fake'], 'free-hosting': ['fake'], 'many-hyphens': ['fake'], 'bait-words': ['fake'], 'odd-port': ['fake'],
    'early-ending': ['fake'], 'home-server': ['fake'], 'random-name': ['fake'], 'system-folder': ['fake'], 'copied-address': ['fake'], 'login-page': ['fake'], 'email-inside': ['fake'],
    // files.js
    type: ofProgram, 'name-flipped': disguised, 'name-decoy': disguised, 'name-padded': disguised, 'name-hidden': ['fooled'], mismatch: (kind) => (kind ? ['fooled', 'access', 'logins'] : ['fooled']), source: ['copy'], unsigned: ['stranger'],
    macros: ['macros', 'logins'], 'remote-template': ['fetch'], embedded: ['inside'], unreadable: ['inside'], 'zip-disguise': ['fooled', 'access', 'logins'], 'zip-program': ['access', 'logins'],
    'zip-locked': ['unseen'], locked: ['unseen'], 'zip-nested': ['inside'], 'zip-escape': ['outside'], 'zip-bomb': ['flood'],
    'svg-code': ['fake', 'fetch'], 'html-login': ['fake'], 'html-smuggle': ['fetch', 'access'], 'html-hidden': ['fake', 'fetch'], 'html-file': ['fake'],
    'script-fetch': ['fetch', 'access'], 'pdf-launch': ['access'], 'pdf-script': ['fetch'], 'pdf-attachment': ['inside'], 'shortcut-tool': ['access', 'fetch'],
    // email.js
    'sender-domain': ['fake'], 'sender-decoy': ['fake'], 'sender-brand': ['fake'], 'sender-letters': ['fake'], 'mail-brand': ['fake'], 'mail-forged': ['fake'], 'mail-reply': ['identity'], 'mail-form': ['fake'],
    'mail-link': within, 'mail-file': within, 'mail-locked': ['unseen'], 'mail-hidden': [], 'mail-greeting': [], 'mail-deadline': [],
    'mail-threat': ['fake'], 'mail-mailbox': ['fake'], 'mail-parcel': ['fake'], 'mail-refund': ['fake'], 'mail-secrets': ['identity'], 'mail-wallet': ['wallet'],
    'mail-blackmail': ['money'], 'mail-gift-cards': ['money'], 'mail-boss': ['money'], 'mail-callback': ['remote'], 'mail-bank-change': ['diverted'], 'mail-fortune': ['advance', 'identity'], 'mail-prize': ['advance', 'fake'], 'mail-easy-money': ['advance'],
    'mail-family': ['money'], 'mail-police': ['money', 'identity'], 'mail-pills': ['pills'], 'mail-urgent': [], 'mail-reads': ['fake', 'money'],
    // text_signals.js and page_hygiene.js
    urgency: ['rush'], timer: ['rush'], copy: [], 'tech-support': ['remote', 'money'], 'crypto-doubling': ['money'], 'gift-card-payment': ['money'], 'recovery-phrase': ['wallet'],
  };

  function dangerIds({ id, kind = '' }) {
    const entry = Object.hasOwn(BY_SIGN, id) ? BY_SIGN[id] : id.startsWith('brand-') ? ['fake'] : [];
    return typeof entry === 'function' ? entry(kind) : entry;
  }

  /** The dangers that go with some signs: [{ id, title, detail }], the strongest sign first. */
  function dangersOf(reasons, limit = 4) {
    return [...new Set(reasons.flatMap(dangerIds))].slice(0, limit).map((id) => ({ id, title: DANGERS[id][0], detail: DANGERS[id][1] }));
  }

  /** The same for a whole result. A result without a warning has none to list. */
  const dangersIn = (result) => (!result.ok || result.level === 'safe' ? [] : dangersOf(result.reasons));

  /** "steal your logins, install things you did not ask for" */
  const inWords = (dangers) => dangers.map(({ title }) => title[0].toLowerCase() + title.slice(1)).join(', ');

  Object.assign(root, { dangersIn, dangersOf, dangersInWords: inWords, DANGER_SIGNS: Object.freeze(Object.keys(BY_SIGN)) });
})();
