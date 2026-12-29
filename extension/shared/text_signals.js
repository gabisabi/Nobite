/**
 * shared/text_signals.js — pure text checks behind Module 4 and the newsletter
 * pop-up option. No DOM, so every rule is unit-tested.
 *
 * These find *patterns*, not intent. An honest shop can really have two left,
 * and a news story can quote a scam. The interface therefore labels all of it
 * "Heuristic Signal" and always quotes the text that triggered it.
 * Patterns are English only.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});

  const URGENCY = [
    ['scarcity', 'Scarcity claim', [
      /\b(?:only|just)\s+\d{1,3}\s+(?:(?:items?|units?|rooms?|seats?|spots?|tickets?|pieces?|pairs?|in stock)\s+)?(?:left|remaining|available)\b/i,
      /\b\d{1,3}\s+left\s+(?:in stock|at this price)\b/i,
      /\b(?:almost gone|almost sold out|selling (?:out )?fast|low in stock)\b/i,
    ]],
    ['viewers', 'Live audience claim', [
      /\b\d{1,5}\s+(?:other\s+)?(?:people|customers|shoppers|visitors|users|others)\s+(?:are\s+|is\s+)?(?:currently\s+|also\s+|now\s+)?(?:viewing|looking|watching|browsing)\b/i,
      /\bin\s+\d{1,5}\s+(?:other\s+)?(?:people['’]?s\s+)?(?:carts|baskets)\b/i,
      /\b\d{1,5}\s+(?:people|customers|shoppers|others)\s+have\s+(?:this|it)\s+in\s+their\s+(?:cart|basket)/i,
    ]],
    ['purchases', 'Recent purchase claim', [
      /\b\d{1,5}\s+(?:people\s+|customers\s+)?(?:sold|bought|purchased|ordered|booked)\s+(?:this\s+)?(?:in\s+)?(?:the\s+)?(?:last|past)\s+(?:\d+\s+)?(?:hours?|minutes?|mins?|hrs?|day)\b/i,
      /\bsomeone\s+(?:in|from)\s+[\p{L} ,.'-]{2,40}\s+(?:just\s+)?(?:bought|purchased|ordered)\b/iu,
    ]],
    ['deadline', 'Time pressure', [
      /\b(?:offer|deal|sale|discount|price|coupon|cart|order)s?\s+(?:is\s+|are\s+)?(?:reserved\s+for|expires?|expiring|ends?|ending)\s+(?:in|soon|today|tonight)\b/i,
      /\b(?:hurry|act now|act fast|last chance|before it['’]?s too late|don['’]?t miss out)\b/i,
    ]],
  ];

  const quote = (match) => {
    const text = match[0].replace(/\s+/g, ' ').trim();
    return text.length > 90 ? text.slice(0, 89) + '…' : text;
  };

  /** Distinct kinds of pressure wording, each with the text that matched. */
  function findUrgency(text) {
    const found = [];
    for (const [id, label, patterns] of URGENCY) {
      const match = patterns.map((pattern) => text.match(pattern)).find(Boolean);
      if (match) found.push({ id, label, quote: quote(match) });
    }
    return found;
  }

  /** Wording typical of common scam pages. `hasInput`: the page has a text field. */
  function findScams(text, { hasInput = false } = {}) {
    const found = [];
    const test = (id, title, patterns) => {
      const matches = patterns.map((pattern) => text.match(pattern));
      if (matches.every(Boolean)) found.push({ id, title, quote: quote(matches[0]) });
    };
    test('tech-support', 'Reads like a fake virus or support alert', [
      /\b(?:your|this)\s+(?:computer|pc|device|mac|phone|windows|system)\s+(?:is|has been|was|may be)\s+(?:infected|locked|blocked|compromised|hacked|disabled)\b/i,
      /\bcall\s+(?:us\b|now\b|immediately|microsoft|windows|apple|support|our\b|toll|the\s+number|\+?1?[\s(.-]*\d{3})/i,
    ]);
    test('crypto-doubling', 'Reads like a “send crypto, get more back” giveaway', [
      /\bsend\s+(?:any\s+amount|[\d.,]+)\s*(?:of\s+)?(?:btc|eth|bitcoin|ethereum|usdt|sol|xrp|doge)\b/i,
      /\b(?:get|receive|sent?)\s+(?:back\s+)?(?:double|twice|2x|x2|[\d.,]+\s*(?:btc|eth|usdt|sol|xrp|doge))\b/i,
    ]);
    test('gift-card-payment', 'Asks for payment in gift cards', [
      /\b(?:pay|payment|settle|refund)\b[^.]{0,40}\b(?:google play|apple|steam|itunes|amazon|razer)\s+gift\s*cards?\b/i,
    ]);
    if (hasInput) {
      test('recovery-phrase', 'Asks for a crypto wallet recovery phrase', [
        /\b(?:enter|type|paste|import|provide|confirm|verify)\s+(?:your\s+)?(?:12|24|secret|seed|recovery|wallet)[\s\w-]{0,24}(?:phrase|words)\b/i,
      ]);
    }
    return found;
  }

  /** "00:14:59", "14m 59s", "02 Hours 14 Min 33 Sec" -> seconds, or null. */
  function parseRemaining(input) {
    const text = String(input).replace(/\s+/g, ' ').trim().toLowerCase();
    if (!text || text.length > 120) return null;
    const units = { d: 86400, h: 3600, m: 60, s: 1 };
    let total = 0, parts = 0;
    for (const [, amount, unit] of text.matchAll(/(\d{1,3})\s*:?\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])/g)) {
      total += Number(amount) * units[unit[0]];
      parts++;
    }
    if (parts >= 2) return total;
    const clock = text.match(/(?:^|[^\d:])(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*(\d{2}))?(?:\s*:\s*(\d{2}))?(?![\d:]|\s*[ap]\.?m)/);
    if (!clock) return null;
    const numbers = clock.slice(1).filter((part) => part !== undefined).map(Number);
    return numbers.reduceRight((sum, value, index) => sum + value * [1, 60, 3600, 86400][numbers.length - 1 - index], 0);
  }

  const STOPWORDS = new Set(
    ('the a an and or but if of to in on for with at by from as is are was were be been it its this that these those ' +
     'you your we our they their he she his her not no can will has have had do does did so than then there here what ' +
     'which who when where how all any more most other some such only own same too very just also into over out up down ' +
     'about after before between each through i me my us them may one two new use used get').split(' '));

  const FILLER = [
    /\bin today['’]?s (?:fast-paced|digital|modern|ever-changing) (?:world|age|era|landscape)\b/i,
    /\bit(?:['’]s| is) (?:important|worth|crucial|essential) (?:to note|noting|to remember)\b/i,
    /\bwhether you(?:['’]re| are) a (?:beginner|seasoned|novice)\b/i,
    /\b(?:look no further|without further ado|let['’]s dive (?:in|into)|dive deeper into)\b/i,
    /\b(?:unlock|unleash) (?:the|your) (?:full |true )?(?:power|potential|secrets)\b/i,
    /\b(?:ultimate|comprehensive|definitive) guide\b/i,
    /\bin (?:conclusion|summary),/i,
    /\b(?:game[- ]changer|ever-evolving|rich tapestry|seamlessly integrat)/i,
    /\bthe world of \w+/i,
  ];

  /**
   * Repetitive, low-information copy. Returns null or { title, detail }.
   * This measures repetition and stock phrases. It cannot tell who, or what, wrote it.
   */
  function findLowSignalCopy(text) {
    const words = text.toLowerCase().match(/[a-z][a-z'’-]+/g) ?? [];
    if (words.length < 250) return null;
    const grams = new Map();
    for (let i = 0; i + 2 < words.length; i++) {
      const gram = words.slice(i, i + 3);
      if (gram.filter((word) => !STOPWORDS.has(word)).length < 2) continue;
      const key = gram.join(' ');
      grams.set(key, (grams.get(key) ?? 0) + 1);
    }
    let phrase = '', repeats = 0;
    for (const [key, n] of grams) if (n > repeats) { phrase = key; repeats = n; }
    if (repeats >= 8 && (repeats * 3) / words.length >= 0.045) {
      return { title: 'Repeats one phrase like search-engine bait', detail: `“${phrase}” appears ${repeats} times in ${words.length} words.` };
    }
    const filler = FILLER.map((pattern) => text.match(pattern)).filter(Boolean);
    if (filler.length >= 4) {
      return { title: 'Padded with stock phrases', detail: `For example ${filler.slice(0, 3).map((match) => `“${match[0].trim()}”`).join(', ')}.` };
    }
    return null;
  }

  // Anything here means "leave it alone": access control, consent and safety
  // prompts are not ours to dismiss.
  const PROTECTED_OVERLAY = [
    /\b(?:log|sign)\s?in\b|\bpassword\b|\bforgot\b/i,
    /\b(?:subscribe|sign\s?up|register|join|create (?:an?|your) (?:free )?account)\s+(?:now\s+)?(?:to|for)\s+(?:continue|keep|read|unlock|access|view|see|full|unlimited)\b/i,
    /\balready (?:a |have )(?:subscriber|member|an account|subscription)/i,
    /\b(?:subscriber|member)s?[- ]only\b|\b(?:free|remaining|more)\s+(?:articles?|stories)\b|\bcontinue reading\b|\bpaywall\b/i,
    /(?:\/|\bper\s|\ba\s)(?:mo|month|week|yr|year)\b/i,
    /\b(?:we use cookies|uses cookies|cookie (?:settings|preferences|policy|notice)|(?:accept|reject)(?: all)? cookies|manage (?:consent|preferences|choices))\b/i,
    /\b(?:are you (?:over|at least|18|21)|verify your age|date of birth|18 or older|21 or older)\b/i,
    /\b(?:captcha|not a robot|verify you are human)\b/i,
    /\b(?:checkout|card number|payment method|place order|your cart)\b/i,
  ];
  const MARKETING_OVERLAY = [
    /\b(?:newsletter|mailing list|email list)\b/i,
    /\b(?:sign\s?up|subscribe|join)\b[^.!?]{0,60}\b(?:offers?|deals?|discounts?|updates?|news|tips|inbox|emails?|list|club|community)\b/i,
    /\b(?:get|save|take|enjoy|unlock|claim)\b[^.!?]{0,30}\b\d{1,2}\s?%/i,
    /\b\d{1,2}\s?%\s+off\b/i,
    /\b(?:exclusive|special) (?:offers?|deals?|discounts?)\b/i,
  ];

  /** Is this overlay a newsletter or marketing pop-up that is safe to hide? */
  function isMarketingOverlay({ text, hasEmailField = false, hasPasswordField = false, hasSensitiveField = false }) {
    if (hasPasswordField || hasSensitiveField || !text || text.length > 1500) return false;
    if (PROTECTED_OVERLAY.some((pattern) => pattern.test(text))) return false;
    const matches = MARKETING_OVERLAY.filter((pattern) => pattern.test(text)).length;
    return hasEmailField ? matches >= 1 : matches >= 2;
  }

  root.textSignals = Object.freeze({ quote, findUrgency, findScams, parseRemaining, findLowSignalCopy, isMarketingOverlay });
})();
