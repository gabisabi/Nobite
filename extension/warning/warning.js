/**
 * warning/warning.js — the full-page interstitial.
 *
 * The link arrives through storage.session under the id in this page's fragment,
 * and is scored again here with the current lists. Nothing is fetched unless
 * the user presses Deep Scan (or turned on automatic lookups).
 */
'use strict';
const { heuristics: H, report: R, storage: S, createDeepScan } = globalThis.Porchlight;
const $ = (id) => document.getElementById(id);

const HEADLINES = {
  danger: 'This link looks dangerous',
  caution: 'Take a second look at this link',
  safe: 'This link has no local red flags',
};

R.applyStyles(document);
start();

async function start() {
  const { warnings = [] } = await chrome.storage.session.get('warnings');
  const entry = warnings.find((warning) => warning.id === location.hash.slice(1));
  $('back').addEventListener('click', () => goBack(entry));
  $('actions').hidden = false;
  $('back').focus(); // the safe choice is what Enter does

  if (!entry) {
    $('headline').textContent = 'This warning has expired';
    $('lead').textContent = 'Warnings are kept in memory only and disappear when the browser closes. Return to the page and click the link again.';
    $('inspect').remove();
    $('open').remove();
    return;
  }

  const { settings, lists, notes } = await S.load();
  const { ratings } = S.contentConfig({ settings, lists, notes }, '');
  const result = H.analyzeLink({ ...entry.link, pageHost: entry.pageHost, allow: lists.allow, block: lists.block, ratings });
  if (!result.ok) { $('lead').textContent = result.error; $('open').remove(); return; }

  document.title = `${result.label}: ${result.displayHost} – Porchlight`;
  $('headline').textContent = result.tag === 'blocked' ? 'You blocked this site' : HEADLINES[result.level];
  $('lead').textContent = `Nothing has been opened yet. The link was on ${entry.pageHost ? H.toUnicodeHost(entry.pageHost) : 'the previous page'}.`;
  $('report').append(R.render(result));

  $('inspect').addEventListener('click', () => {
    const details = $('details');
    if (!details.hasChildNodes()) details.append(R.inspect(result.target));
    details.hidden = !details.hidden;
    $('inspect').setAttribute('aria-expanded', String(!details.hidden));
  });
  $('open').addEventListener('click', () => open(entry.link.href));
  R.holdBriefly($('open'), $('trust'));

  $('rules').hidden = false;
  $('trust').textContent = `Always trust ${result.registrable}`;
  $('trust').addEventListener('click', async () => { await S.addToList('allow', result.registrable); open(entry.link.href); });
  if (result.tag === 'blocked') $('block').remove();
  else {
    $('block').textContent = `Block ${result.registrable}`;
    $('block').addEventListener('click', async () => {
      await S.addToList('block', result.registrable);
      $('block').textContent = `${result.registrable} is now on your blocklist`;
      $('block').disabled = true;
    });
  }

  const deepScan = createDeepScan(() => result.target);
  $('deep-scan').append(deepScan);
  if (settings.autoDeepScan && await S.getVirusTotalKey()) deepScan.run();
}

/** Replaces this entry, so the browser's Back button returns to the original page. */
function open(href) {
  const url = new URL(href);
  if (/^https?:$/.test(url.protocol)) location.replace(url.href);
}

async function goBack(entry) {
  if (!entry?.newTab && history.length > 1) return history.back();
  const tab = await chrome.tabs.getCurrent();
  chrome.tabs.remove(tab.id);
}
