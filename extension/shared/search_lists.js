/**
 * shared/search_lists.js — search-engine selectors, filter chips and the starter
 * list of low-value result domains. Data only; the logic is in search_cleaner.js.
 *
 * Search pages change their markup without notice. If results stop being
 * tagged, this is the only file that should need an edit.
 */
(() => {
  'use strict';
  const root = (globalThis.Porchlight ??= {});

  /**
   * Starter list: sites that public community filter lists commonly describe as
   * republishing Stack Overflow or GitHub content. It is an editorial choice, not
   * a safety verdict, and may be out of date. Results are dimmed by default, and
   * adding a domain to the allowlist exempts it. One registrable domain per line.
   */
  const CONTENT_FARMS = [
    'askcodes.net',
    'bleepcoder.com',
    'code-examples.net',
    'codegrepper.com',
    'coder.work',
    'developreference.com',
    'exceptionshub.com',
    'fantashit.com',
    'githubmemory.com',
    'gitmemory.com',
    'icode9.com',
    'issueexplorer.com',
    'it-swarm.dev',
    'itnan.ru',
    'legkovopros.ru',
    'newbedev.com',
    'programmersought.com',
    'python2.net',
    'solveforum.com',
    'stackoom.com',
    'thinbug.com',
    'titanwolf.org',
    'wake-up-neo.com',
  ];

  /**
   * results     one organic result card
   * link        the result's main link inside a card
   * barBefore   the filter bar goes directly before the first match
   * adBlocks    whole ad containers, also listed in search_cleaner.css
   * adLinks     links that only ads use; their card is treated as an ad
   * paging      parameters dropped when a filter changes the query
   */
  const ENGINES = [
    {
      id: 'google', name: 'Google',
      host: (host, heuristics) => host.startsWith('www.google.') && heuristics.GOOGLE_SUFFIXES.has(host.slice('www.google.'.length)),
      results: '#rso .MjjYud, #rso .g, #botstuff .MjjYud, #botstuff .g',
      link: 'a[href]:has(h3), .yuRUbf a[href]',
      barBefore: '#taw, #search, #rso',
      adBlocks: '#tads, #tadsb, #bottomads, #taw .commercial-unit-desktop-top, .commercial-unit-desktop-rhs, .cu-container, [data-text-ad]',
      adLinks: 'a[href*="/aclk?"], a[href*="googleadservices.com/"]',
      paging: ['start'],
      chips: {
        forums: '(site:reddit.com OR site:stackexchange.com OR inurl:forum OR inurl:community)',
        docs: '(inurl:docs OR inurl:documentation OR inurl:reference OR site:readthedocs.io)',
      },
    },
    {
      id: 'bing', name: 'Bing',
      host: (host) => host === 'www.bing.com',
      results: '#b_results > li.b_algo',
      link: 'h2 a[href]',
      barBefore: '#b_results',
      adBlocks: '#b_results > li.b_ad, .b_adTop, .b_adBottom, .b_adLastChild, #b_context .b_ad',
      adLinks: 'a[href*="bing.com/aclk"], a[href*="bing.com/aclick"]',
      paging: ['first'],
      chips: {
        forums: '(site:reddit.com OR site:stackexchange.com OR inurl:forum)',
        docs: '(inurl:docs OR inurl:documentation OR site:readthedocs.io)',
      },
    },
    {
      id: 'duckduckgo', name: 'DuckDuckGo',
      host: (host) => host === 'duckduckgo.com' || host === 'html.duckduckgo.com',
      results: 'article[data-testid="result"], .results > .result:not(.result--ad)',
      link: 'a[data-testid="result-title-a"], a.result__a',
      barBefore: '.react-results--main, [data-testid="mainline"], #links',
      adBlocks: 'article[data-testid="ad"], [data-testid="ads"], .result--ad, .module--carousel-products',
      adLinks: 'a[href*="duckduckgo.com/y.js?"]',
      paging: ['s'],
      // DuckDuckGo documents site: and OR, but not nested groups.
      chips: {
        forums: 'site:reddit.com OR site:stackexchange.com',
        docs: 'site:readthedocs.io OR site:developer.mozilla.org OR site:learn.microsoft.com',
      },
    },
  ];

  root.searchLists = Object.freeze({ CONTENT_FARMS: new Set(CONTENT_FARMS), ENGINES });
})();
