# Porchlight

A browser extension for Chrome, Edge and Brave (Manifest V3) that shows where a link really goes before you open it, strips tracking, tidies search results and points out pressure tactics. It is plain HTML, CSS and JavaScript with no build step, account, telemetry or subscription.

“Porchlight” is a working name. It appears in `manifest.json`, the page titles and the interface text; check that it is free to use before publishing.

- [Install on Windows and test each module](docs/TESTING.md)
- [What it can and cannot detect, plus store listing text](docs/LIMITATIONS.md)

## Layout

| Path | Role |
|---|---|
| `extension/` | The folder to load in the browser |
| `extension/manifest.json` | Permissions, each with a comment saying why it is needed |
| `extension/background/service_worker.js` | Applies settings, counts what the rules did, opens warnings, routes messages |
| `extension/background/deep_scan.js` | VirusTotal lookup and the URLhaus / Safe Browsing hooks. The only networking code |
| `extension/content/common.js` | Messaging, settings snapshot and isolated UI for the content scripts |
| `extension/content/link_shield.js` | Module 1: hover badge, click interception, in-page dialog |
| `extension/content/search_cleaner.js`, `.css` | Module 3: ads, copycat sites, block button, filter chips, trust tags |
| `extension/content/page_hygiene.js` | Modules 4 and 5: pressure tactics, scam wording, newsletter pop-ups |
| `extension/rules/privacy_rules.json` | Module 2: parameter stripping (ids below 1000) and tracker blocking (1000 and up) |
| `extension/shared/heuristics.js` | Scoring engine and brand list |
| `extension/shared/text_signals.js` | Text patterns for Module 4 |
| `extension/shared/search_lists.js` | Search page selectors and the copycat starter list |
| `extension/shared/storage.js` | Settings, lists, notes, counters, backup |
| `extension/shared/report_view.js`, `deep_scan_view.js` | Result and Deep Scan panels used on every surface |
| `extension/popup/`, `extension/warning/` | Dashboard and full-page warning |
| `tests/`, `tools/` | Tests, demo pages and the store packager |

## How a link is scored

Each check adds points and a reason. The total is capped at 100: under 30 is Safe, 30 to 59 is Caution, 60 and up is Danger. Your allowlist skips the checks, and your blocklist always warns.

Caution opens a dialog on the page. Danger opens a page that belongs to the extension, because a hostile page could tamper with anything drawn inside itself.

## Design choices worth knowing

- **Websites cannot read your data.** Storage is closed to content scripts. They receive settings, lists and ratings, never note text or the API key.
- **The no-telemetry claim is enforced.** The content security policy makes the browser refuse any request from extension code except to VirusTotal.
- **The counters never see addresses.** The browser reports which rule fired, in which tab and when, but not the URL.
- **`si`, `t` and similar short names are stripped only on sites where they track** (such as YouTube, Spotify and X). Elsewhere they can be essential to the page.
- **Site-specific strip rules repeat the general list.** Chromium applies only the highest-priority redirect rule, even when it changes nothing.

## Common edits

| To | Edit |
|---|---|
| Block another tracker | Copy a line at the end of `privacy_rules.json`, with a new id |
| Strip another parameter | Add it to **every** strip rule in `privacy_rules.json` and to `TRACKING_PARAMS` in `heuristics.js` (a test checks they match) |
| Protect another brand | Add an entry to `BRANDS` in `heuristics.js` |
| Fix a search engine after a redesign | Update its selectors in `search_lists.js` and `search_cleaner.css` |

## Develop

```bash
node --test tests/unit.test.mjs
```

```bash
node tests/e2e.mjs
```

The second command needs Playwright and runs the real extension in Chromium against a local stand-in for the internet.

To build the zip for the Chrome Web Store, which rejects comments in `manifest.json`:

```bash
node tools/package.mjs
```
