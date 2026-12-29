/**
 * shared/wording.js — does a message read like known scams?
 *
 * A small word table, learned from public collections of scam and honest messages (sources in
 * docs/WORDING.md). Every word or pair of words has a weight: above zero is more common in
 * scams, below zero in honest mail. Adding them up needs no network and no AI service, and the
 * phrases that counted most are shown, so the result can be checked by eye.
 * English only. It is one sign among others and never enough for "Danger" by itself.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  if (root.wording) return;

  const { start, weights } = root.wordingTable;
  const TABLE = new Map(Object.entries(weights).flatMap(([weight, list]) => list.split('|').map((word) => [word, Number(weight) / 10])));

  const MAX_WORDS = 700; // the message itself; long quoted threads below it say little
  const NOT_WORDS = /https?:\/\/\S+|www\.\S+|\S+@\S+|<[^<>\s]{1,40}>|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?/gi;

  /** The words of a message, without addresses, numbers and mail headers. */
  function words(text) {
    const plain = root.heuristics.foldLookalikes(String(text ?? '').slice(0, 20_000))
      .toLowerCase().replace(/[’‘`´]/g, "'").replace(/^(subject|from|to|date|cc|sent|reply-to):/gm, ' ').replace(NOT_WORDS, ' | ');
    return (plain.match(/[a-z]+(?:'[a-z]+)?|[|.!?\n]/g) ?? []).slice(0, MAX_WORDS * 2);
  }

  /** Every word and every pair of neighbouring words, once. */
  function features(text) {
    const found = new Set();
    let single = 0, before = '';
    for (const word of words(text)) {
      if (word.length < 2) { before = ''; continue; } // a full stop ends the pair
      if (!found.has(word)) { found.add(word); single++; }
      if (before) found.add(`${before} ${word}`);
      before = word;
    }
    return { found, single };
  }

  /**
   * How much a text reads like known scams. Around 0 is a coin toss; honest mail is mostly below
   * zero. `because` holds the phrases that counted most, for the reader.
   */
  function rate(text) {
    const { found, single } = features(text);
    if (single < 6) return { score: 0, because: [] };
    const known = [...found].filter((word) => TABLE.has(word)).map((word) => ({ word, weight: TABLE.get(word) }));
    const score = start + known.reduce((sum, { weight }) => sum + weight, 0) / Math.sqrt(single);
    const because = [];
    for (const { word } of known.filter(({ weight }) => weight > 0).sort((a, b) => b.weight * (b.word.includes(' ') ? 1.5 : 1) - a.weight * (a.word.includes(' ') ? 1.5 : 1))) {
      if (word.length > 3 && !because.some((other) => other.includes(word) || word.includes(other))) because.push(word);
      if (because.length === 4) break;
    }
    return { score, because };
  }

  root.wording = Object.freeze({ features, rate });
})();
