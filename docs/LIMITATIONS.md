# Limitations and store listing

## The short version

Porchlight reads addresses, link text and page wording. It finds **patterns that scams often use**. It does not know whether a site is honest, does not scan files, and does not replace the browser's own protection. Keep Safe Browsing (Chrome, Brave) or SmartScreen (Edge) turned on.

“Safe” means a score under 30: no local red flags. It is not a verdict about the site. If you want a stricter label, change `LEVEL_LABELS` in `shared/heuristics.js` to something like “No flags”.

## Links

**Can notice:** look-alike and misspelled names for the 11 listed brands, fake letters from other alphabets, link text that names a different site, raw or disguised IP addresses, `@` tricks, deep subdomains, often-abused endings, shorteners, and downloads whose name shows a risky type.

**Cannot notice:**

- A scam on a new domain with an ordinary name, or on a real site that was hacked. Both can score 0.
- Imitations of brands outside the list, such as your bank.
- Where a short link leads. Finding out would need a request.
- What a file contains. It only sees the file name in the address.

**Clicks it does not intercept:** right-click then “Open link in new tab”, dragging a link, form buttons, scripts that navigate without a link, links inside closed shadow roots, and addresses you type or open from another program. If such a page has a risky address, the trust shield may still show a note after it loads.

**False alarms happen.** Honest downloads from unlisted sites show Caution, as do fan sites with a brand in the name. “Always trust” fixes one domain at a time.

Domain owners are worked out with a compact suffix table instead of the full Public Suffix List, so a few unusual country endings may be split wrongly.

It does not run on browser pages, the extension stores or the built-in PDF viewer.

## Privacy

- It blocks about 100 known third-party tracker domains. Full blockers use lists with tens of thousands of entries.
- It does not stop first-party tracking, fingerprinting, cookies, or trackers disguised as part of the site.
- Only listed parameter names are removed, from pages and frames you open. New names get through until they are added.
- The list of trackers for one page can miss some. The browser sometimes records the earliest blocked requests without saying which tab they came from. They are still blocked, and the overall counter includes them.
- A site that insists on re-adding a parameter can loop, and blocking a tracker can break a page. Use “Pause on this site”.
- “Addresses cleaned” counts addresses, not single parameters, because that is what the browser reports.
- In Brave, Shields may block the same trackers first, so the counters stay lower.

## Search

Google, Bing and DuckDuckGo change their page code without notice. When that happens, ads may show again or tags may vanish until the selectors are updated. The copycat list is a small editorial starter list, not a safety judgement.

## Trust signals

Every finding is labelled “Heuristic Signal” because honest pages can match: a shop may really have one item left, and a news story may quote a scam. The copy check measures repetition and stock phrases. **It cannot tell whether AI wrote something**, so do not advertise AI detection. The text patterns are English only.

The newsletter option skips anything that looks like a paywall, login, cookie choice, age check, CAPTCHA or checkout, and does nothing on pages marked as paywalled. It will miss some pop-ups for that reason.

## Data

- Settings, lists, notes, counters and the optional API key are stored in the browser profile, unencrypted.
- Pages can sometimes tell that something changed them, for example when an ad is hidden.
- Countdown deadlines are kept in memory only, under a shortened code instead of the address, and vanish when the browser closes.
- A Deep Scan sends the full address (without the part after `#`) to VirusTotal. “Submit for a new scan” makes it visible to VirusTotal's community. Do not scan private links such as password resets.

---

## Store listing text

**Summary (max. 132 characters, same as the manifest)**

> See where a link really goes before you open it. Strips tracking, tidies search, flags pressure tactics. Runs locally, no account.

**Description**

> Porchlight looks at links on your device and shows where they really lead. If an address uses a trick that is common in scams, such as a look-alike name, a hidden real domain or a disguised download, it pauses the click and explains why.
>
> • Links: hover for a quick check, with a clear warning before risky ones open
> • Privacy: removes common tracking codes from addresses and blocks about 100 known trackers
> • Search: dims or hides ads and domains you do not want on Google, Bing and DuckDuckGo
> • Pages: points out fake urgency and restarting countdowns, always marked as a heuristic signal
>
> Free, with no account, no ads and no analytics. Checks run in your browser. The optional Deep Scan uses your own VirusTotal key and sends an address only when you ask, or on warning pages if you turn that on.
>
> Porchlight spots warning signs. It cannot confirm that a site is safe, will miss some scams and will sometimes flag honest sites. It works alongside your browser's built-in protection and does not replace antivirus software.

**Avoid saying:** “blocks all phishing”, “guarantees safety”, “antivirus”, “verified safe”, “real-time threat protection”, “detects AI content”, “blocks all trackers”, “100% private”, or “never sends data” without mentioning Deep Scan.

**Permission reasons for the review form**

| Permission | Reason |
|---|---|
| Access to all sites | Links must be checked on the page where they appear, and the browser only strips parameters where the extension has access |
| `storage` | Saves settings, lists, notes and counters on the device |
| `declarativeNetRequestWithHostAccess` | Blocks trackers and strips parameters with a bundled rule file |
| `declarativeNetRequestFeedback` | Counts how often those rules fired. Returns no addresses |
| `alarms` | Updates the counters a minute after a page loads |

**Things to settle before publishing**

- **Single purpose.** The store requires one narrow purpose, and reviewers may see five features. Present it as one: making links and pages easier to trust. If it is rejected, search cleanup is the easiest part to split off.
- **Data disclosure.** Deep Scan sends an address to a third party at the user's request. Declare that in the privacy section and link a privacy policy, even though you receive nothing yourself.
- **Copycat list.** It names real sites. Review it, since publishing makes it your statement.
- **Safe Browsing hook.** Google limits that API to non-commercial use. Read the terms before enabling it.
