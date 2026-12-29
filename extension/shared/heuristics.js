/**
 * shared/heuristics.js — local URL / domain risk scoring engine + brand list.
 *
 * Pure functions only: no network, no storage, no DOM. The same file runs in
 * content scripts, the service worker, extension pages and Node (unit tests),
 * so it is a classic script that hangs one object off `globalThis.Nobite`
 * (declared content scripts cannot be ES modules).
 *
 * Every check adds points and a plain-English reason. The score is the capped
 * sum. A low score means "no local red flags", never "verified safe".
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  if (root.heuristics) return;

  // ───────────────────────────── Tunables ─────────────────────────────

  const THRESHOLDS = Object.freeze({ caution: 30, danger: 60 });
  const LEVEL_LABELS = Object.freeze({ safe: 'Safe', caution: 'Caution', danger: 'Danger' });
  const TAG_LABELS = Object.freeze({
    trusted: 'Trusted Brand',
    allowed: 'Custom Allowed',
    blocked: 'Custom Blocked',
    caution: 'Caution',
    unknown: 'Unknown',
  });

  // ───────────────────────────── Brand list ───────────────────────────

  // Google and Amazon run one storefront per country. Only these exact
  // suffixes count as official: google.xyz is NOT Google.
  const GOOGLE_SUFFIXES = new Set(
    ('com ac ad ae com.af com.ag al am co.ao com.ar as at com.au az ba com.bd be bf bg com.bh bi bj com.bn ' +
     'com.bo com.br bs bt co.bw by com.bz ca cat cd cf cg ch ci co.ck cl cm cn com.co co.cr com.cu cv com.cy ' +
     'cz de dj dk dm com.do dz com.ec ee com.eg es com.et fi com.fj fm fr ga ge gg com.gh com.gi gl gm gr ' +
     'com.gt gy com.hk hn hr ht hu co.id ie co.il im co.in iq is it je com.jm jo co.jp co.ke com.kh ki kg ' +
     'co.kr com.kw kz la com.lb li lk co.ls lt lu lv com.ly co.ma md me mg mk ml com.mm mn com.mt mu mv mw ' +
     'com.mx com.my co.mz com.na com.ng com.ni ne nl no com.np nr nu co.nz com.om com.pa com.pe com.pg com.ph ' +
     'com.pk pl pn com.pr ps pt com.py com.qa ro ru rw com.sa com.sb sc se com.sg sh si sk com.sl sn so sm sr ' +
     'st com.sv td tg co.th com.tj tl tm tn to com.tr tt com.tw co.tz com.ua co.ug co.uk com.uy co.uz com.vc ' +
     'co.ve vg co.vi com.vn vu ws rs co.za co.zm co.zw').split(' ')
  );
  const AMAZON_SUFFIXES = new Set(
    ('com co.uk de fr it es ca in co.jp com.br com.mx com.au nl se pl sg ae sa eg com.tr com.be cn ie co.za').split(' ')
  );

  /**
   * To protect another brand, add an entry:
   *   keys     names attackers imitate (lowercase, letters/digits only)
   *   domains  registrable domains the brand really owns
   *   suffixes optional Set of country suffixes for `${keys[0]}.<suffix>`
   *   generic  keys that are also ordinary words -> fewer points, to limit
   *            false alarms such as steam-cleaning.example
   *   lookOnly keys compared only for character swaps, never as a plain word
   *            ("meta" appears in thousands of honest hostnames)
   */
  const BRANDS = [
    { id: 'google', name: 'Google', keys: ['google', 'gmail', 'youtube'], suffixes: GOOGLE_SUFFIXES,
      domains: ['google.com', 'gmail.com', 'youtube.com', 'youtu.be', 'googlemail.com', 'googleapis.com',
        'googleusercontent.com', 'googleblog.com', 'gstatic.com', 'withgoogle.com', 'withyoutube.com', 'goo.gle',
        'g.co', 'forms.gle', 'chrome.com', 'android.com', 'chromium.org', 'google.dev', 'web.dev', 'youtube-nocookie.com',
        'ytimg.com', 'googlevideo.com', 'blog.google', 'about.google', 'abc.xyz'] },
    { id: 'microsoft', name: 'Microsoft', keys: ['microsoft', 'outlook', 'office365', 'onedrive'],
      domains: ['microsoft.com', 'microsoftonline.com', 'live.com', 'outlook.com', 'office.com', 'office365.com',
        'office.net', 'hotmail.com', 'msn.com', 'bing.com', 'azure.com', 'azureedge.net', 'windows.com', 'windows.net',
        'xbox.com', 'skype.com', 'sharepoint.com', 'onedrive.com', 'visualstudio.com', 'microsoft365.com', 'aka.ms',
        '1drv.ms', 'azurewebsites.net', 'cloud.microsoft', 'msft.net', 'microsoftstore.com', 'linkedin.com'] },
    { id: 'apple', name: 'Apple', keys: ['apple', 'icloud', 'appleid'], generic: ['apple'],
      domains: ['apple.com', 'icloud.com', 'me.com', 'mac.com', 'apple.news', 'apple.co', 'mzstatic.com',
        'cdn-apple.com', 'itunes.com', 'appleid.com', 'icloud-content.com', 'swift.org'] },
    { id: 'paypal', name: 'PayPal', keys: ['paypal'],
      domains: ['paypal.com', 'paypal.de', 'paypal.co.uk', 'paypal.me', 'paypalobjects.com', 'paypal-community.com', 'paypal-corp.com', 'xoom.com', 'venmo.com'] },
    { id: 'amazon', name: 'Amazon', keys: ['amazon'], generic: ['amazon'], suffixes: AMAZON_SUFFIXES,
      domains: ['amazon.com', 'amzn.to', 'amzn.com', 'a.co', 'amazonaws.com', 'aws.com', 'media-amazon.com',
        'ssl-images-amazon.com', 'primevideo.com', 'amazon.jobs', 'aboutamazon.com', 'cloudfront.net', 'amazonpay.com',
        'audible.com', 'aws.dev', 'amazon.dev', 'awsstatic.com'] },
    { id: 'steam', name: 'Steam', keys: ['steam', 'steamcommunity', 'steampowered'], generic: ['steam'],
      domains: ['steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steamusercontent.com', 'steamgames.com',
        's.team', 'steam.tv', 'steamdeck.com', 'valvesoftware.com', 'steamcontent.com', 'steamserver.net', 'steamstat.us'] },
    { id: 'discord', name: 'Discord', keys: ['discord', 'discordapp'], generic: ['discord'],
      domains: ['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.new',
        'discord.gift', 'discordstatus.com', 'discord.dev', 'discordmerch.com'] },
    { id: 'roblox', name: 'Roblox', keys: ['roblox'],
      domains: ['roblox.com', 'rbxcdn.com', 'rbx.com', 'robloxlabs.com', 'ro.blox.com', 'blox.com'] },
    { id: 'epic', name: 'Epic Games', keys: ['epicgames', 'fortnite'],
      domains: ['epicgames.com', 'epicgames.dev', 'fortnite.com', 'unrealengine.com', 'epicgamescdn.com', 'ol.epicgames.com'] },
    { id: 'github', name: 'GitHub', keys: ['github'],
      domains: ['github.com', 'githubusercontent.com', 'githubassets.com', 'github.blog', 'githubstatus.com', 'git.io',
        'github.dev', 'githubapp.com', 'githubcopilot.com', 'githubnext.com', 'npmjs.com'] },
    { id: 'meta', name: 'Meta', keys: ['facebook', 'instagram', 'whatsapp', 'meta'], lookOnly: ['meta'],
      domains: ['facebook.com', 'fb.com', 'fb.me', 'fb.watch', 'fbcdn.net', 'instagram.com', 'cdninstagram.com',
        'ig.me', 'whatsapp.com', 'whatsapp.net', 'wa.me', 'messenger.com', 'm.me', 'meta.com', 'meta.ai',
        'threads.net', 'threads.com', 'oculus.com', 'facebook.net', 'facebookmail.com', 'metamail.com'] },
  ];

  // Official hosts where *anyone* can publish. The brand is real; the content
  // is not vetted by it, so these never get the "Trusted Brand" tag.
  const USER_CONTENT_HOSTS = [
    'sites.google.com', 'docs.google.com', 'drive.google.com', 'script.google.com', 'forms.gle',
    'storage.googleapis.com', 'firebasestorage.googleapis.com', 'googleusercontent.com',
    'blob.core.windows.net', 'web.core.windows.net', 'azurewebsites.net', 'azureedge.net', 'sharepoint.com',
    'onedrive.live.com', '1drv.ms', 'forms.office.com',
    'amazonaws.com', 'cloudfront.net',
    'cdn.discordapp.com', 'media.discordapp.net',
    'githubusercontent.com', 'gist.github.com',
  ];
  // Trusted pages, but their *downloads* are uploaded by users.
  const USER_DOWNLOAD_HOSTS = ['github.com', ...USER_CONTENT_HOSTS];

  // Ordinary words one edit away from a brand name. Not lookalikes.
  const REAL_WORDS = new Set(
    ('team teams stream streams steamy stem steal steed seam steams ample apples applet apply appel dapple grapple ' +
     'goggle goggles googled gaggle discords discard discards discus discordant concord outlooks outlook outlook ' +
     'gitlab amazing amazons amazonia meat beta mate metal metro metre merta mega roblo fortnight fortnights ' +
     'snapple steak stead smail mail email amail ymail hmail cloud icloudy').split(' ')
  );

  // Words phishing hostnames lean on. Meaningless alone, telling next to a brand.
  const BAIT_WORDS = [
    'login', 'logon', 'signin', 'verify', 'verification', 'secure', 'security', 'account', 'accounts', 'update',
    'confirm', 'unlock', 'suspended', 'billing', 'wallet', 'support', 'helpdesk', 'recover', 'recovery', 'gift',
    'gifts', 'giftcard', 'free', 'bonus', 'reward', 'rewards', 'claim', 'nitro', 'robux', 'vbucks', 'skins', 'trade',
    'airdrop', 'giveaway', 'prize', 'password', 'auth', 'refund', 'invoice', 'com', 'https',
  ];

  // ───────────────────────────── Other lists ──────────────────────────

  const SHORTENERS = new Set(
    ('bit.ly tinyurl.com t.co goo.gl ow.ly is.gd v.gd buff.ly cutt.ly rebrand.ly shorturl.at rb.gy t.ly tiny.cc ' +
     'bl.ink s.id soo.gd lnkd.in dlvr.it trib.al shorte.st adf.ly ouo.io clck.ru u.to x.gd urlz.fr tny.im short.gy ' +
     'bit.do mcaf.ee snip.ly shorturl.com tinu.be qr.net j.mp po.st cli.gs surl.li').split(' ')
  );
  // A platform's own shortener on that platform is expected and unavoidable.
  const SHORTENER_HOME = { 't.co': ['x.com', 'twitter.com'], 'lnkd.in': ['linkedin.com'] };

  // Two tiers, from what public abuse reports have repeatedly singled out.
  // Most sites on these endings are honest, which is why the mild tier alone
  // can never raise a warning.
  const TLD_HIGH_ABUSE = new Set(
    ('tk ml ga cf gq zip mov cfd sbs cyou icu bond top click country stream download racing loan win bid men party ' +
     'review work rest buzz quest monster gdn kim cam lol hair makeup autos boats').split(' ')
  );
  const TLD_MILD_ABUSE = new Set('xyz online site store live club info shop link vip pw cc ws su fun space website host press'.split(' '));

  // Extension -> [points, description]
  const RISKY_EXTENSIONS = {
    exe: [45, 'a Windows program'], msi: [45, 'a Windows installer'], scr: [55, 'a screensaver file, which is a program'],
    bat: [55, 'a Windows batch script'], cmd: [55, 'a Windows command script'], ps1: [55, 'a PowerShell script'],
    vbs: [55, 'a VBScript file'], vbe: [55, 'an encoded VBScript file'], jse: [55, 'an encoded script file'],
    wsf: [55, 'a Windows script file'], hta: [55, 'an HTML application, which runs as a program'],
    lnk: [55, 'a Windows shortcut'], pif: [55, 'a legacy program file'], reg: [45, 'a registry change file'],
    jar: [40, 'a Java program'], apk: [40, 'an Android app package'], msix: [40, 'a Windows app package'],
    appx: [40, 'a Windows app package'], iso: [35, 'a disk image'], img: [35, 'a disk image'],
    vhd: [40, 'a virtual disk'], dmg: [35, 'a macOS disk image'], pkg: [35, 'a macOS installer'],
    zip: [30, 'an archive that can contain anything'], rar: [30, 'an archive that can contain anything'],
    '7z': [30, 'an archive that can contain anything'],
  };
  const ARCHIVES = new Set(['zip', 'rar', '7z']);
  const DECOY_EXTENSIONS = new Set('pdf doc docx xls xlsx ppt pptx txt rtf csv jpg jpeg png gif webp mp3 mp4 avi mkv html htm'.split(' '));

  // Must stay identical to rule 1 in rules/privacy_rules.json (unit-tested).
  // Used here only to *label* parameters in the Inspect view.
  const TRACKING_PARAMS = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name', 'utm_reader',
    'utm_brand', 'utm_social', 'utm_social-type', 'utm_cid', 'utm_referrer', 'utm_pubreferrer', 'utm_swu',
    'utm_viz_id', 'utm_source_platform', 'utm_creative', 'utm_creative_format', 'utm_marketing_tactic',
    'utm_campaignid', 'utm_adgroup', 'utm_keyword', 'utm_place', 'utm_user', 'utm_userid', 'utm_channel',
    'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'srsltid', 'msclkid', 'yclid', 'ysclid', 'ttclid',
    'twclid', 'li_fat_id', 'epik', 'ScCid', 'irclickid', 'igshid', 'igsh', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi',
    '__hssc', '__hstc', '__hsfp', 'hsCtaTracking', 'vero_id', 'vero_conv', 'oly_enc_id', 'oly_anon_id', '__s',
    'rb_clickid', 's_cid', 'wickedid', 'ml_subscriber', 'ml_subscriber_hash', '_openstat', 'guce_referrer',
    'guce_referrer_sig', 'at_medium', 'at_campaign', 'ga_source', 'ga_medium', 'ga_campaign', 'ga_content', 'ga_term',
  ];

  // Link wrappers that carry the real destination in a parameter. Scoring the
  // wrapper would let "google.com/url?q=<phish>" inherit Google's reputation.
  const WRAPPERS = [
    { host: /(^|\.)google\.[a-z.]+$/, path: /^\/(url|imgres)$/, params: ['q', 'url', 'imgurl'] },
    { host: /^(l|lm)\.(facebook|instagram|messenger)\.com$/, path: /^\/(l\.php)?$/, params: ['u'] },
    { host: /^(www\.)?youtube\.com$/, path: /^\/redirect$/, params: ['q'] },
    { host: /^out\.reddit\.com$/, path: /^\//, params: ['url'] },
    { host: /^(www\.)?duckduckgo\.com$/, path: /^\/l\/$/, params: ['uddg'] },
    { host: /^(www\.)?bing\.com$/, path: /^\/ck\/a$/, params: ['u'], decode: 'bing' },
    { host: /\.safelinks\.protection\.outlook\.com$/, path: /^\//, params: ['url'] },
    { host: /^(www\.)?linkedin\.com$/, path: /^\/(safety\/go|redir\/redirect)/, params: ['url'] },
    { host: /^steamcommunity\.com$/, path: /^\/linkfilter/, params: ['u', 'url'] },
    { host: /^slack-redir\.net$/, path: /^\/link$/, params: ['url'] },
  ];

  // ─────────────────────────── Domain helpers ─────────────────────────

  // The full Public Suffix List is ~250 KB. This compact rule set covers the
  // common shapes; docs/LIMITATIONS.md states the trade-off.
  const SECOND_LEVEL = new Set('co com net org gov edu ac mil gob gouv nom ltd plc sch or ne go'.split(' '));
  const EXTRA_SUFFIXES = new Set('me.uk id.au asn.au gen.tr web.tr web.za in.net co.com uk.com us.com eu.com de.com'.split(' '));
  // Free-hosting suffixes: every subdomain belongs to a different stranger.
  const HOSTING_SUFFIXES = new Set(
    ('github.io gitlab.io pages.dev workers.dev netlify.app vercel.app web.app firebaseapp.com herokuapp.com ' +
     'onrender.com surge.sh glitch.me repl.co replit.app blogspot.com wordpress.com weebly.com wixsite.com ' +
     'webflow.io framer.app framer.website carrd.co square.site myshopify.com 000webhostapp.com ngrok.io ngrok.app ' +
     'ngrok-free.app trycloudflare.com r2.dev fly.dev deno.dev azurewebsites.net notion.site godaddysites.com ' +
     'tumblr.com neocities.org duckdns.org ddns.net').split(' ')
  );

  const isIPv4 = (host) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const isIPv6 = (host) => host.startsWith('[');

  /** Loopback, LAN and intranet names: router pages and dev servers. */
  function isPrivateHost(host) {
    if (isIPv4(host)) {
      const [a, b] = host.split('.').map(Number);
      return a === 10 || a === 127 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
    }
    if (isIPv6(host)) return /^\[(::1\]|f[cd]|fe[89ab])/i.test(host);
    return !host.includes('.') || /\.(localhost|local|lan|internal|home\.arpa)$/.test(host);
  }

  /** Splits a hostname into { registrable, suffix, label, subdomain, hosting }. */
  function splitHost(host) {
    host = host.replace(/\.$/, '');
    if (isIPv4(host) || isIPv6(host)) return { registrable: host, suffix: '', label: host, subdomain: '', hosting: false };
    const parts = host.split('.');
    if (parts.length < 2) return { registrable: host, suffix: '', label: host, subdomain: '', hosting: false };

    let suffixLength = 1;
    let hosting = false;
    const lastTwo = parts.slice(-2).join('.');
    if (parts.length >= 3) {
      if (HOSTING_SUFFIXES.has(lastTwo)) { suffixLength = 2; hosting = true; }
      else if (EXTRA_SUFFIXES.has(lastTwo)) suffixLength = 2;
      else if (parts.at(-1).length === 2 && SECOND_LEVEL.has(parts.at(-2))) suffixLength = 2;
    }
    const cut = parts.length - suffixLength - 1;
    return {
      registrable: parts.slice(cut).join('.'),
      suffix: parts.slice(cut + 1).join('.'),
      label: parts[cut],
      subdomain: parts.slice(0, cut).join('.'),
      hosting,
    };
  }

  const registrableDomain = (host) => splitHost(host).registrable;

  /** True when `host` equals `domain` or is a subdomain of it. */
  const hostMatches = (host, domain) => host === domain || host.endsWith('.' + domain);

  /** Finds the most specific entry of `domains` (Set, Map or Array) covering `host`. */
  function findDomain(host, domains) {
    if (!domains) return null;
    const has = Array.isArray(domains) ? (d) => domains.includes(d) : (d) => domains.has(d);
    for (let h = host; h; h = h.includes('.') ? h.slice(h.indexOf('.') + 1) : '') if (has(h)) return h;
    return null;
  }

  /**
   * Turns user input ("https://WWW.Example.com/x", "*.example.com") into a bare
   * ASCII hostname, or null when it is not one. All stored lists go through this.
   */
  function normalizeDomain(input) {
    if (typeof input !== 'string') return null;
    let text = input.trim().toLowerCase().replace(/^\*\./, '');
    if (!text || text.length > 2048 || /\s/.test(text)) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = 'http://' + text;
    try {
      const url = new URL(text);
      if (!/^https?:$/.test(url.protocol)) return null;
      const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
      // The result is used as an object key, so refuse the one name that is unsafe there.
      return host && host.length <= 253 && host !== '__proto__' ? host : null;
    } catch {
      return null;
    }
  }

  // ───────────────────── Punycode, confusables, distance ──────────────

  /** RFC 3492 decoder for one label (without the xn-- prefix). */
  function decodePunycode(input) {
    const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
    let n = 128, i = 0, bias = 72;
    const dash = input.lastIndexOf('-');
    const output = dash > 0 ? [...input.slice(0, dash)].map((c) => c.codePointAt(0)) : [];
    let pos = dash > 0 ? dash + 1 : 0;
    while (pos < input.length) {
      const start = i;
      for (let w = 1, k = base; ; k += base) {
        if (pos >= input.length) throw new RangeError('truncated punycode');
        const c = input.charCodeAt(pos++);
        const digit = c >= 48 && c <= 57 ? c - 22 : c >= 97 && c <= 122 ? c - 97 : c >= 65 && c <= 90 ? c - 65 : base;
        if (digit >= base) throw new RangeError('bad punycode digit');
        i += digit * w;
        const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
        if (digit < t) break;
        w *= base - t;
      }
      const size = output.length + 1;
      let delta = start === 0 ? Math.floor(i / damp) : Math.floor((i - start) / 2);
      delta += Math.floor(delta / size);
      let k = 0;
      for (; delta > ((base - tMin) * tMax) / 2; k += base) delta = Math.floor(delta / (base - tMin));
      bias = k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
      n += Math.floor(i / size);
      i %= size;
      output.splice(i++, 0, n);
    }
    return String.fromCodePoint(...output);
  }

  function toUnicodeHost(host) {
    return host.split('.').map((label) => {
      if (!label.startsWith('xn--')) return label;
      try { return decodePunycode(label.slice(4)); } catch { return label; }
    }).join('.');
  }

  // Non-Latin (and odd Latin) letters that look like an ASCII letter.
  const CONFUSABLES = new Map(Object.entries({
    а: 'a', ɑ: 'a', α: 'a', в: 'b', ь: 'b', β: 'b', с: 'c', ϲ: 'c', ԁ: 'd', ɗ: 'd', е: 'e', ҽ: 'e', є: 'e', ε: 'e',
    ƒ: 'f', ɡ: 'g', ց: 'g', һ: 'h', հ: 'h', н: 'h', і: 'i', ı: 'i', ι: 'i', ї: 'i', ј: 'j', к: 'k', κ: 'k', ӏ: 'l',
    ⅼ: 'l', ł: 'l', м: 'm', ո: 'n', η: 'n', п: 'n', о: 'o', ο: 'o', օ: 'o', σ: 'o', ø: 'o', р: 'p', ρ: 'p', ԛ: 'q',
    г: 'r', ѕ: 's', ʂ: 's', т: 't', τ: 't', ц: 'u', υ: 'u', ս: 'u', ѵ: 'v', ν: 'v', ѡ: 'w', ω: 'w', ԝ: 'w', х: 'x',
    χ: 'x', у: 'y', ү: 'y', γ: 'y', ʏ: 'y', ᴢ: 'z', đ: 'd',
  }));

  const foldConfusables = (text) =>
    [...text.toLowerCase()].map((c) => CONFUSABLES.get(c) ?? c).join('').normalize('NFKD').replace(/\p{M}/gu, '');

  /** Collapses characters people misread (0/o, 1/l/i, rn/m, vv/w) to one form. */
  const skeleton = (text) =>
    foldConfusables(text)
      .replace(/rn/g, 'm').replace(/vv/g, 'w')
      .replace(/0/g, 'o').replace(/[1i|]/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');

  /** Optimal-string-alignment distance (insert, delete, replace, swap neighbours). */
  function editDistance(a, b) {
    if (a === b) return 0;
    let before = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      }
      before = prev;
      prev = row;
    }
    return prev[b.length];
  }

  const SCRIPTS = { Latin: /\p{Script=Latin}/u, Cyrillic: /\p{Script=Cyrillic}/u, Greek: /\p{Script=Greek}/u, Armenian: /\p{Script=Armenian}/u };
  const scriptsIn = (text) => Object.keys(SCRIPTS).filter((name) => SCRIPTS[name].test(text));

  // ───────────────────────────── Brand checks ─────────────────────────

  const BRAND_KEYS = BRANDS.flatMap((brand) => brand.keys.map((key) => ({
    brand, key, skeleton: skeleton(key),
    generic: brand.generic?.includes(key) ?? false,
    lookOnly: brand.lookOnly?.includes(key) ?? false,
  })));

  /** Returns the brand that owns `host`, or null. */
  function officialBrand(host) {
    const { registrable, label, suffix } = splitHost(host);
    return BRANDS.find((brand) =>
      brand.domains.some((domain) => hostMatches(host, domain) || registrable === domain) ||
      (brand.suffixes?.has(suffix) && label === brand.keys[0])) ?? null;
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  /** Strongest impersonation signal for a host that is not official, or null. */
  function brandSignal(host) {
    const parts = splitHost(host);
    const labels = [parts.label, ...parts.subdomain.split('.').filter(Boolean)];
    const real = (key) => key.brand.domains.find((d) => d.startsWith(key.key + '.')) ?? key.brand.domains[0];
    const found = [];
    const add = (points, id, key, title, detail) => found.push({ points, id, title, detail, brand: key.brand, key });

    // 1. A complete official domain used as a prefix: paypal.com.evil.example
    for (const brand of BRANDS) {
      const hit = brand.domains.find((d) => d.length > 5 && ('.' + parts.subdomain + '.').includes('.' + d + '.'));
      if (hit) add(75, 'brand-domain-in-subdomain', { brand, key: '' }, `Pretends to be ${hit}`,
        `The address starts with “${hit}”, but it belongs to ${parts.registrable}. Only the end of a hostname shows who owns it.`);
    }

    labels.forEach((rawLabel, index) => {
      const isMain = index === 0;
      const isIdn = rawLabel.startsWith('xn--');
      const label = isIdn ? toUnicodeHost(rawLabel) : rawLabel;
      const joined = label.replace(/[-_]/g, '');
      const tokens = [...new Set([joined, ...label.split(/[-_]/)])].filter(Boolean);

      for (const key of BRAND_KEYS) {
        for (const token of tokens) {
          if (token === key.key) continue;
          const comparable = key.lookOnly ? token === joined : true; // short names: whole label only
          // 2. Same shape, different characters: paypa1, rnicrosoft, аpple
          if (comparable && skeleton(token) === key.skeleton) {
            if (isIdn) add(85, 'homograph', key, `Fake letters imitating “${key.key}”`,
              `“${label}” uses look-alike characters from another alphabet. In plain ASCII it is ${rawLabel}. The real site is ${real(key)}.`);
            else add(isMain ? 75 : 55, 'lookalike', key, `Lookalike of “${key.key}”`,
              `“${token}” swaps similar characters (such as 0/o, 1/l or rn/m). The real site is ${real(key)}.`);
          } else if (isMain && !key.lookOnly && !REAL_WORDS.has(token) && token.length >= 5) {
            // 3. One or two typos away: gooogle, mircosoft
            const allowed = key.key.length >= 9 ? 2 : key.key.length >= 5 ? 1 : 0;
            if (allowed && Math.abs(token.length - key.key.length) <= allowed) {
              const distance = editDistance(isIdn ? foldConfusables(token) : token, key.key);
              if (distance > 0 && distance <= allowed) {
                const points = key.key.length >= 6 ? 65 : 40;
                add(points, 'typosquat', key, `Misspelling of “${key.key}”`,
                  `“${token}” is ${plural(distance, 'character')} away from “${key.key}”. The real site is ${real(key)}.`);
              }
            }
          }
        }
        if (key.lookOnly) continue;

        // 4. The brand name spelled correctly, on somebody else's domain
        const pieces = label.split(/[-_]/);
        if (joined === key.key) {
          if (isMain) add(key.generic ? 30 : 50, 'brand-wrong-domain', key, `“${key.key}” on an unofficial domain`,
            `${parts.registrable} is not on the list of domains ${key.brand.name} is known to use.`);
          else add(key.generic ? 10 : 20, 'brand-in-subdomain', key, `Uses the name “${key.key}”`,
            `“${key.key}” is only a subdomain here. The site belongs to ${parts.registrable}.`);
        } else if (pieces.includes(key.key)) {
          add(isMain ? (key.generic ? 25 : 35) : 20, 'brand-combo', key, `Combines “${key.key}” with other words`,
            `${parts.registrable} is not on the list of domains ${key.brand.name} is known to use.`);
        } else if (key.key.length >= 6 && joined.includes(key.key)) {
          add(20, 'brand-substring', key, `Contains the name “${key.key}”`,
            `${parts.registrable} is not on the list of domains ${key.brand.name} is known to use.`);
        }
      }
    });
    if (!found.length) return null;
    const best = found.sort((a, b) => b.points - a.points)[0];

    // Bait words turn a merely odd name into a typical phishing pattern.
    if (best.id.startsWith('brand-') && best.id !== 'brand-domain-in-subdomain') {
      const rest = [parts.label, parts.subdomain].join('.').replaceAll(best.key.key, '.');
      const tokens = rest.split(/[^a-z0-9]+/);
      // Whole words first; longer ones also count when glued on ("discordnitrofree").
      const bait = BAIT_WORDS.filter((word) => tokens.includes(word) || (word.length >= 5 && rest.includes(word)));
      if (bait.length) {
        best.points += bait.length > 1 ? 40 : 30;
        best.detail += ` It is paired with ${bait.slice(0, 3).map((w) => `“${w}”`).join(', ')}, a common phishing pattern.`;
      }
    }
    delete best.key;
    return best;
  }

  // ───────────────────────────── Link checks ──────────────────────────

  // Bare "word.tld" text counts as a claimed destination only for endings
  // people write as addresses; otherwise "socket.io" or "README.md" would trip it.
  const TEXT_SUFFIXES = /\.(com|org|net|edu|gov|co\.[a-z]{2}|com\.[a-z]{2})$/;
  const TEXT_EXCEPTIONS = new Set(['asp.net', 'vb.net', 'ado.net', 'java.net', 'paint.net', 'ml.net']);

  /** Hostname a link's visible text claims to lead to, or null. */
  function domainInText(text) {
    if (typeof text !== 'string') return null;
    const clean = text.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim();
    if (!clean || clean.length > 300) return null;
    const withScheme = clean.match(/^\W{0,2}https?:\/\/([^\s/?#"'<>]+)/i);
    if (withScheme) return normalizeDomain(withScheme[1].split('@').pop());
    const bare = clean.match(/^((?:[\p{L}\p{N}_-]+\.)+[\p{L}\p{N}-]{2,})(?:[/?#]\S*)?[.…]*$/u);
    if (!bare) return null;
    const host = normalizeDomain(bare[1]);
    if (!host || TEXT_EXCEPTIONS.has(host)) return null;
    return /^www\./i.test(bare[1]) || TEXT_SUFFIXES.test(host) || officialBrand(host) ? host : null;
  }

  const safeDecode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

  /** File names a URL might download: last path segment and query values. */
  function fileNames(url, downloadName) {
    const names = [safeDecode(url.pathname.split('/').pop() ?? '')];
    for (const value of url.searchParams.values()) if (value.length < 300) names.push(value.split(/[\\/]/).pop());
    if (downloadName) names.push(String(downloadName));
    return names.filter((name) => name.includes('.'));
  }

  function downloadSignal(url, downloadName) {
    let best = null;
    for (const name of fileNames(url, downloadName)) {
      const flat = name.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
      const pieces = flat.toLowerCase().split('.').map((p) => p.trim());
      const ext = pieces.at(-1);
      const risk = Object.hasOwn(RISKY_EXTENSIONS, ext) ? RISKY_EXTENSIONS[ext] : null;
      if (!risk) continue;
      const shown = flat.replace(/\s+/g, ' ').slice(0, 80);
      let signal = { id: 'risky-download', kind: ext, points: risk[0], archive: ARCHIVES.has(ext), title: `Downloads a .${ext} file`,
        detail: `“${shown}” is ${risk[1]}. Only open it if you asked for it and know the source.` };
      if (!ARCHIVES.has(ext) && pieces.length > 2 && DECOY_EXTENSIONS.has(pieces.at(-2))) {
        signal = { id: 'double-extension', kind: ext, points: 80, archive: false, title: `Program disguised as a .${pieces.at(-2)} file`,
          detail: `“${shown}” ends in .${ext}, so it runs as a program. The “.${pieces.at(-2)}” part is a decoy, and Windows hides the real ending by default.` };
      } else if (flat !== name && /[\u202a-\u202e]/.test(name)) {
        signal = { id: 'double-extension', kind: ext, points: 80, archive: false, title: 'File name uses a text-direction trick',
          detail: `Hidden characters reverse part of the name. The real ending is .${ext}.` };
      }
      if (!best || signal.points > best.points) best = signal;
    }
    return best;
  }

  function decodeBing(value) {
    // Bing wraps targets as "a1" + base64url(url)
    try { return atob(value.replace(/^a1/, '').replace(/-/g, '+').replace(/_/g, '/')); } catch { return ''; }
  }

  function parseHttp(text) {
    try {
      const url = new URL(text);
      return /^https?:$/.test(url.protocol) ? url : null;
    } catch {
      return null;
    }
  }

  /** Follows known link wrappers locally (no request). */
  function unwrap(url) {
    let current = url;
    const via = [];
    for (let depth = 0; depth < 3; depth++) {
      const wrapper = WRAPPERS.find((w) => w.host.test(current.hostname) && w.path.test(current.pathname));
      const raw = wrapper?.params.map((p) => current.searchParams.get(p)).find(Boolean);
      const next = raw && parseHttp(wrapper.decode === 'bing' ? decodeBing(raw) : raw);
      if (!next) break;
      via.push(current.hostname);
      current = next;
    }
    return { url: current, via };
  }

  const levelFor = (score) => (score >= THRESHOLDS.danger ? 'danger' : score >= THRESHOLDS.caution ? 'caution' : 'safe');

  /**
   * Scores one link.
   *
   * @param {object} input
   * @param {string} input.href           absolute URL
   * @param {string} [input.rawHref]      href exactly as written (reveals obfuscated IPs)
   * @param {string} [input.text]         visible link text
   * @param {string} [input.downloadName] value of the anchor's download attribute
   * @param {string} [input.pageHost]     host of the page that contains the link
   * @param {Set|Array} [input.allow]     user's allowlist
   * @param {Set|Array} [input.block]     user's blocklist
   * @param {object} [input.ratings]      { domain: 1..5 } set by the user
   */
  function analyzeLink(input) {
    const href = String(input.href ?? '').trim();
    let original;
    try { original = new URL(href); } catch { return { ok: false, error: 'That is not a web address. Try something like example.com/page.' }; }

    const reasons = [];
    const add = (id, points, title, detail, kind = '') => reasons.push({ id, points, title, detail, ...(kind && { kind }) });
    const textHost = domainInText(input.text);
    let via = [];

    if (!/^https?:$/.test(original.protocol)) {
      if (/^(javascript|data|vbscript|file|blob):$/.test(original.protocol)) {
        add('script-url', 70, `Uses a ${original.protocol} address`,
          'This runs code or opens local content instead of visiting a website. Never paste one of these into the address bar for someone else.');
        return finish({ url: original, host: '', parts: { registrable: '', subdomain: '' }, tag: 'caution' });
      }
      return { ok: false, error: `“${original.protocol}” addresses are not web links, so there is nothing to score.` };
    }

    const unwrapped = unwrap(original);
    const url = unwrapped.url;
    via = unwrapped.via;
    const host = url.hostname.replace(/\.$/, '');
    const parts = splitHost(host);
    const privateHost = isPrivateHost(host);
    const brand = officialBrand(host);
    const userContent = USER_CONTENT_HOSTS.some((d) => hostMatches(host, d));
    const sameSite = Boolean(input.pageHost) && registrableDomain(input.pageHost) === parts.registrable;

    const blockedBy = findDomain(host, input.block);
    const allowedBy = findDomain(host, input.allow);
    // The more specific entry wins; a tie goes to the block.
    if (blockedBy && !(allowedBy && allowedBy.length > blockedBy.length)) {
      add('custom-block', 90, 'On your blocklist', `You blocked ${blockedBy}. This is your own rule, not a security finding.`);
      return finish({ url, host, parts, tag: 'blocked', brand });
    }
    if (allowedBy) return finish({ url, host, parts, tag: 'allowed', brand });

    // — Tricks that matter no matter who owns the domain —
    if (url.username || url.password) {
      const shown = safeDecode(url.username);
      const looksLikeSite = /\.[a-z]{2,}/i.test(shown);
      add('userinfo', looksLikeSite ? 75 : 50, 'Text before an @ hides the real site',
        `Browsers ignore “${shown.slice(0, 60)}”. The link really opens ${host}.`);
    }

    if (textHost && registrableDomain(textHost) !== parts.registrable && !allowedPair(textHost, brand, original)) {
      const claimed = officialBrand(textHost);
      add('deceptive-text', claimed ? 75 : 40, 'Link text shows a different site',
        `The text says ${toUnicodeHost(textHost)}, but the link opens ${toUnicodeHost(host)}.`);
    }

    // — Who owns the host —
    if (!brand && !privateHost && !sameSite) {
      if (isIPv4(host) || isIPv6(host)) {
        const written = String(input.rawHref ?? href).match(/^\s*[a-z]+:[\\/]*(?:[^\\/?#@]*@)?([^\\/?#:]*)/i)?.[1] ?? '';
        const disguised = isIPv4(host) && written && written !== host && !written.startsWith('[');
        add('raw-ip', disguised ? 70 : 45, disguised ? 'Disguised IP address' : 'Raw IP address instead of a name',
          disguised ? `“${written}” is another way to write ${host}. Real sites do not do this.`
            : `${host} has no domain name, so nothing shows who runs it.`);
      } else {
        hostSignals();
      }
    }

    if (SHORTENERS.has(host.replace(/^www\./, '')) && url.pathname.length > 1) {
      const short = host.replace(/^www\./, '');
      const home = SHORTENER_HOME[short]?.some((d) => input.pageHost && hostMatches(input.pageHost, d));
      if (home) add('shortener', 5, 'Shortened by this platform', `${short} links are how this site writes every link, so the destination is not visible here.`);
      else if (!sameSite) add('shortener', 35, 'Shortened link hides its destination',
        `${short} will forward you somewhere this check cannot see. Ask the sender for the full address if you are unsure.`);
    }

    if (!privateHost && (!brand || USER_DOWNLOAD_HOSTS.some((d) => hostMatches(host, d)))) {
      const download = downloadSignal(url, input.downloadName);
      if (download) {
        const known = brand && download.id === 'risky-download';
        add(download.id, known ? (download.archive ? 15 : 30) : download.points, download.title,
          download.detail + (known ? ` ${brand.name} hosts it, but anyone can upload there.` : ''), download.kind);
      }
    }

    if (userContent) add('user-content', 10, 'Anyone can publish here',
      `${brand ? brand.name : parts.registrable} runs this service, but the page itself could be made by anyone. Do not enter passwords.`);

    for (const [name, value] of url.searchParams) {
      const nested = /^https?:\/\//i.test(value) ? parseHttp(value) : null;
      if (nested && registrableDomain(nested.hostname) !== parts.registrable) {
        add('nested-redirect', 10, 'May forward to another site', `The “${name.slice(0, 30)}” parameter contains an address on ${nested.hostname}.`);
        break;
      }
    }

    if (url.protocol === 'http:' && !privateHost) add('no-https', 10, 'Not encrypted', 'Uses http://, so others on the network can read or change the page.');

    const ratedAs = findDomain(host, input.ratings && new Set(Object.keys(input.ratings)));
    const rating = ratedAs ? input.ratings[ratedAs] : 0;
    if (rating && rating <= 2) add('low-rating', 35, `You rated this site ${rating} out of 5`, `From your own notes on ${ratedAs}.`);

    return finish({ url, host, parts, brand, trusted: brand && !userContent });

    /** Checks on the hostname itself; only for unknown, public, cross-site hosts. */
    function hostSignals() {
      const signal = brandSignal(host);
      if (signal) add(signal.id, signal.points, signal.title, signal.detail);

      if (host.includes('xn--') && signal?.id !== 'homograph') {
        const mixed = toUnicodeHost(host).split('.').some((label) => scriptsIn(label).length > 1);
        const readable = toUnicodeHost(host);
        if (mixed) add('mixed-script', 50, 'Mixes alphabets in one word', `“${readable}” combines letters from different alphabets, a common way to fake a name.`);
        else if (/^[\x00-\x7f]+$/.test(foldConfusables(parts.label.startsWith('xn--') ? toUnicodeHost(parts.label) : parts.label)) && !SCRIPTS.Latin.test(toUnicodeHost(parts.label)))
          add('mixed-script', 40, 'Foreign letters that look like Latin ones', `“${readable}” can be mistaken for a Latin-alphabet name. In ASCII it is ${host}.`);
        else add('punycode', 5, 'International domain name', `Shown as “${readable}”, registered as ${host}. Normal for non-English sites.`);
      }

      const depth = parts.subdomain ? parts.subdomain.split('.').filter((l) => l !== 'www').length : 0;
      if (depth >= 3) add('many-subdomains', depth >= 4 ? 30 : 15, 'Unusually many subdomains',
        `${depth} levels come before ${parts.registrable}, which can push the real owner out of view.`);

      const tld = host.split('.').pop();
      if (TLD_HIGH_ABUSE.has(tld)) add('risky-tld', 30, `“.${tld}” is often abused`,
        `This ending is over-represented in spam and phishing reports. Many .${tld} sites are fine.`);
      else if (TLD_MILD_ABUSE.has(tld)) add('risky-tld', 10, `“.${tld}” is sometimes abused`, 'A weak signal by itself.');

      if (parts.hosting) add('free-hosting', 10, 'Free hosting', `Anyone can create a site under ${parts.suffix}.`);
      if ((parts.label.match(/-/g)?.length ?? 0) >= 3 && !parts.label.startsWith('xn--')) add('many-hyphens', 10, 'Many hyphens in the name', `“${parts.label}” is an unusual pattern for an established site.`);
      if (!signal) {
        const tokens = host.split(/[^a-z0-9]+/);
        const bait = BAIT_WORDS.filter((w) => w.length > 3 && w !== 'https' && tokens.includes(w));
        if (bait.length >= 2) add('bait-words', 20, 'Name built from alarm words', `Contains ${bait.slice(0, 4).map((w) => `“${w}”`).join(', ')}.`);
      }
      if (url.port) add('odd-port', 10, 'Unusual port', `Connects to port ${url.port} instead of the standard one.`);
    }

    /** Text and target differ, but both belong to one brand, or the text names the wrapper. */
    function allowedPair(claimedHost, targetBrand, outer) {
      const claimedBrand = officialBrand(claimedHost);
      if (claimedBrand && targetBrand && claimedBrand.id === targetBrand.id && !userContent) return true;
      // A platform's own shortener (t.co on X) legitimately shows the real domain as text.
      const home = SHORTENER_HOME[outer.hostname];
      return Boolean(home?.some((d) => input.pageHost && hostMatches(input.pageHost, d)));
    }

    function finish({ url: target, host: finalHost, parts: split, tag, brand: owner = null, trusted = false }) {
      const score = Math.min(100, reasons.reduce((sum, r) => sum + r.points, 0));
      const level = levelFor(score);
      const resolvedTag = tag ?? (level !== 'safe' ? 'caution' : trusted ? 'trusted' : 'unknown');
      reasons.sort((a, b) => b.points - a.points);
      return {
        ok: true,
        href: original.href,
        target: target.href,
        via,
        host: finalHost,
        displayHost: toUnicodeHost(finalHost),
        registrable: split.registrable,
        textHost,
        text: typeof input.text === 'string' ? input.text.replace(/\s+/g, ' ').trim().slice(0, 200) : '',
        sameSite: Boolean(input.pageHost) && registrableDomain(input.pageHost) === split.registrable,
        score, level, label: LEVEL_LABELS[level],
        tag: resolvedTag, tagLabel: TAG_LABELS[resolvedTag],
        brand: owner?.name ?? null,
        summary: summarize(level, resolvedTag, owner),
        reasons,
      };
    }

    function summarize(level, tag, owner) {
      if (tag === 'allowed') return 'On your allowlist, so checks are skipped.';
      if (reasons.length && level !== 'safe') return reasons[0].title;
      if (tag === 'trusted') return `Official ${owner.name} domain`;
      if (reasons[0]?.points >= 10) return `Minor note: ${reasons[0].title}`;
      return 'No local red flags found';
    }
  }

  /** Parses loose input from the "paste a link" box: URL, bare domain, Markdown or HTML link. */
  function parsePastedLink(input) {
    const text = String(input ?? '').trim();
    const markdown = text.match(/^\[([^\]]*)\]\(\s*<?([^)\s>]+)>?[^)]*\)$/);
    if (markdown) return { href: typedAddress(markdown[2]), text: markdown[1] };
    const html = text.match(/^<a\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>$/i);
    if (html) return { href: typedAddress(html[1].replaceAll('&amp;', '&')), text: html[2].replace(/<[^>]+>/g, '') };
    return { href: typedAddress(text), text: '' };
  }

  /**
   * Typed text as an address, or '' if it cannot be one. Browsers accept almost anything after
   * https://, such as "asdf", "some words" or "123", and nothing in those looks risky. Without
   * this check they would score "Safe".
   */
  function typedAddress(text) {
    if (/^(javascript|data|vbscript|file|blob|mailto|tel|ftp):/i.test(text)) return text;
    const complete = /^https?:/i.test(text);
    const href = complete ? text : 'https://' + text.replace(/^\/+/, '');
    let host;
    try { host = new URL(href).hostname.replace(/\.$/, ''); } catch { return ''; }
    if (host.startsWith('[')) return href; // IPv6
    // Browsers read any number as an IP address. Scams hide behind those too, but then with http:// in front.
    if (/^\d+(\.\d+){3}$/.test(host)) return complete || /^\/*(\d+\.){3}\d+(?![\d.])/.test(text) ? href : '';
    return /^([a-z\d_-]+\.)+[a-z][a-z\d-]*[a-z\d]$/.test(host) ? href : '';
  }

  /** Breaks a URL into labelled parts for the "Inspect Only" view. Opens nothing. */
  function inspectUrl(href) {
    let url;
    try { url = new URL(href); } catch { return []; }
    const rows = [];
    const add = (name, value, note = '') => rows.push({ name, value: String(value), note });
    if (!url.hostname) return [{ name: 'Address', value: href.slice(0, 500), note: '' }];
    const parts = splitHost(url.hostname);
    add('Connection', url.protocol.slice(0, -1), url.protocol === 'https:' ? 'encrypted' : 'not encrypted');
    if (url.username) add('Ignored text before @', safeDecode(url.username), 'has no effect on where the link goes');
    add('Owner domain', toUnicodeHost(parts.registrable), 'the part that decides who runs the site');
    if (parts.subdomain) add('Subdomain', toUnicodeHost(parts.subdomain), 'chosen freely by the owner');
    if (url.hostname.includes('xn--')) add('ASCII form', url.hostname, 'international name as registered');
    if (url.port) add('Port', url.port);
    if (url.pathname !== '/') add('Path', safeDecode(url.pathname));
    for (const [name, value] of [...url.searchParams].slice(0, 25)) {
      add(`Parameter ${name}`, value.slice(0, 300) || '(empty)', TRACKING_PARAMS.includes(name) ? 'tracking' : parseHttp(value) ? 'contains another address' : '');
    }
    if (url.hash) add('Fragment', safeDecode(url.hash.slice(1)).slice(0, 300), 'stays in the browser');
    return rows;
  }

  /** hxxps://example[.]com — safe to paste into a chat or report. */
  const defang = (href) => href.replace(/^http/i, 'hxxp').replace(/^([^/]*\/\/[^/]*)/, (m) => m.replaceAll('.', '[.]'));

  root.heuristics = Object.freeze({
    THRESHOLDS, LEVEL_LABELS, TAG_LABELS, BRANDS, SHORTENERS, TRACKING_PARAMS, GOOGLE_SUFFIXES,
    RISKY_EXTENSIONS, ARCHIVES, DECOY_EXTENSIONS,
    analyzeLink, parsePastedLink, inspectUrl, defang, unwrap,
    splitHost, registrableDomain, hostMatches, findDomain, normalizeDomain, isPrivateHost, officialBrand,
    decodePunycode, toUnicodeHost, skeleton, editDistance, domainInText,
  });
})();
