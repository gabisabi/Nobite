<img src="extension/icons/icon128.png" alt="" width="96">

# Nobite

**A free browser extension that checks links, emails and downloads for warning signs before you trust them.** It also strips tracking from addresses, tidies search results and points out pressure tactics. The checks run on your own computer, with no account, ads or tracking. Nothing is sent anywhere unless you use the optional Deep Scan with your own VirusTotal key.

**[Open the website](https://gabisabi.github.io/Nobite/)** to try the check on a link without installing anything.

## Install it

Works in Edge, Chrome and Brave on a computer. The same steps are in a plain text file: [README.txt](download/README.txt).

### Edge

**[Get Nobite from Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/maldpfliikhfbnedgagleihcjeffbbmi)**. Open the page in Edge, press **Get**, then press **Agree and turn on** in the page that opens. Edge installs updates by itself.

If you loaded Nobite from a folder before, remove that copy on `edge://extensions`, so that you do not have it twice.

### Chrome and Brave

1. **[Download nobite.zip](https://raw.githubusercontent.com/gabisabi/Nobite/main/download/nobite.zip)**
2. Right-click the file and choose **Extract All**. You get a folder called `nobite`. Keep it somewhere permanent, such as Documents, because the browser loads Nobite from it every time it starts.
3. Open the extensions page: type `chrome://extensions` in the address bar (`brave://extensions` in Brave).
4. Turn on **Developer mode**. Leave it on, or the browser switches Nobite off.
5. Click **Load unpacked** and choose the `nobite` folder. It is the right one if `manifest.json` is directly inside it.
6. A page opens that says what Nobite reads and sends. Click **Agree and turn on**.
7. Reload any tabs that were already open.

**To update:** download the zip again, replace the files in the same folder, then press the reload arrow on Nobite's card on the extensions page. Updates are not automatic when you install it this way.

**If Developer mode is greyed out,** your browser is managed by a school or company that does not allow it.

Nobite spots warning signs. It cannot promise that a link, email or file is safe, and it does not replace antivirus.

## App for Windows, Mac and Linux (test version)

The extension only sees what happens in your browser. The app also checks links you click in other programs such as Discord or email, links you copy, and what is inside each new download. You can use both.

### Windows

1. **[Download Nobite-Setup-1.3.0.exe](https://github.com/gabisabi/Nobite/releases/download/v1.3.0/Nobite-Setup-1.3.0.exe)** (108 MB). Newer versions will be on the [Releases page](https://github.com/gabisabi/Nobite/releases).
2. Open it. Windows may say it protected your PC, because the app is new and not signed. **More info → Run anyway** continues.
3. Press **Agree and turn on**, then **Open Windows Settings**, and choose Nobite for **HTTP** and **HTTPS**. Links still open in your normal browser after the check.

### Mac

Needs macOS 13 or newer. Open the Apple menu and choose **About This Mac** to see which chip you have.

1. **Download the zip for [Apple chips (M1 or later)](https://github.com/gabisabi/Nobite/releases/download/v1.3.0/Nobite-1.3.0-mac-apple-silicon.zip) or [Intel](https://github.com/gabisabi/Nobite/releases/download/v1.3.0/Nobite-1.3.0-mac-intel.zip)**, open it and drag Nobite into **Applications**.
2. Open Nobite. macOS will refuse, because the app is not registered with Apple. Click **Done**, open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.
3. Press **Agree and turn on**, then **Make Nobite the default**. Nobite then waits in the menu bar.

### Linux

For Ubuntu, Debian and Mint on a 64-bit Intel or AMD computer.

1. **[Download Nobite-1.2.0-linux.deb](https://github.com/gabisabi/Nobite/releases/download/v1.2.0/Nobite-1.2.0-linux.deb)** and run this in the same folder:

   ```bash
   sudo apt install ./Nobite-1.2.0-linux.deb
   ```
2. Open Nobite from your list of programs. Press **Agree and turn on**, then **Make Nobite the default**.

### To undo it

Choose your old browser as the default again, then uninstall Nobite like any other app.

## More

- [Test each part](docs/TESTING.md)
- [What it can and cannot detect](docs/LIMITATIONS.md)
- [Privacy policy](docs/PRIVACY.md)
- [Publish it to the Chrome Web Store](docs/STORE.md)

## For developers

Manifest V3, in plain HTML, CSS and JavaScript with no build step. The desktop app is Electron and uses the same checks.

### Layout

| Path | Role |
|---|---|
| `extension/` | The folder to load in the browser |
| `index.html`, `site/` | The website. Its link check uses the code in `extension/shared` |
| `extension/manifest.json` | Permissions, each with a comment saying why it is needed |
| `extension/background/service_worker.js` | Applies settings, counts what the rules did, opens warnings, routes messages |
| `extension/background/deep_scan.js` | VirusTotal lookup and the URLhaus / Safe Browsing hooks. The only networking code |
| `extension/email/` | The “Check an email” page, for emails you paste or choose |
| `extension/files/` | The “Check a file” page, also opened by itself for downloads with a warning |
| `extension/content/common.js` | Messaging, settings snapshot and isolated UI for the content scripts |
| `extension/content/mail_watch.js` | Checks each email you open in Gmail or Outlook on the web. Its selectors need updating if those pages change |
| `extension/content/link_shield.js` | Module 1: marks dangerous links, hover badge, click interception, in-page dialog |
| `extension/content/search_cleaner.js`, `.css` | Module 3: ads, copycat sites, block button, filter chips, trust tags |
| `extension/content/page_hygiene.js` | Modules 4 and 5: pressure tactics, scam wording, newsletter pop-ups |
| `extension/rules/privacy_rules.json` | Module 2: parameter stripping (ids below 1000) and tracker blocking (1000 and up) |
| `extension/shared/heuristics.js` | Scoring engine and brand list |
| `extension/shared/files.js` | File checks: name, source, real type and contents |
| `extension/shared/email.js`, `email_view.js` | Email checks: sender, wording, links and files, and how the result looks |
| `extension/shared/wording.js`, `wording_table.js` | Whether a message reads like known scams. [How it was made and measured](docs/WORDING.md) |
| `extension/shared/dangers.js` | What could go wrong, in plain words, for every sign the checks can report |
| `extension/shared/text_signals.js` | Text patterns for Module 4 |
| `extension/shared/search_lists.js` | Search page selectors and the copycat starter list |
| `extension/shared/storage.js` | Settings, lists, notes, counters, backup |
| `extension/shared/report_view.js`, `deep_scan_view.js` | Result and Deep Scan panels used on every surface |
| `extension/popup/`, `extension/warning/`, `extension/welcome/` | Dashboard, full-page warning, and the page that asks for agreement |
| `download/nobite.zip` | Ready-made copy of the extension for the install steps above. Built by `tools/package.mjs` |
| `desktop/` | The desktop app: `main.js`, `pages/`, and `lib/`, where `system.js` and `browsers*.js` hold what differs between Windows, macOS and Linux. Built by `tools/build_app.mjs` |
| `tests/`, `tools/`, `store/` | Tests and demo pages, the store packager and image generator, the store images |

### How links, emails and files are scored

Each check adds points and a reason. The total is capped at 100: under 30 is Safe (for a file, “No warning signs”), 30 to 59 is Caution, 60 and up is Danger. Your allowlist skips the checks, except the one for disguised file names, and your blocklist always warns.

Caution opens a dialog on the page. Danger opens a page that belongs to the extension, because a hostile page could tamper with anything drawn inside itself.

### Design choices worth knowing

- **Nothing runs before the user agrees.** The Web Store requires consent inside the extension, even for data that stays on the device. If you change what is read, stored or sent, update `welcome.html` and raise `DATA_PRACTICES` in `storage.js`, and everyone is asked again.
- **Websites cannot read your data.** Storage is closed to content scripts. They receive settings, lists and ratings, never note text or the API key.
- **The no-telemetry claim is enforced.** The content security policy makes the browser refuse any request from extension code except to VirusTotal.
- **The counters never see addresses.** The browser reports which rule fired, in which tab and when, but not the URL.
- **`si`, `t` and similar short names are stripped only on sites where they track** (such as YouTube, Spotify and X). Elsewhere they can be essential to the page.
- **Site-specific strip rules repeat the general list.** Chromium applies only the highest-priority redirect rule, even when it changes nothing.

### Common edits

| To | Edit |
|---|---|
| Block another tracker | Copy a line at the end of `privacy_rules.json`, with a new id |
| Strip another parameter | Add it to **every** strip rule in `privacy_rules.json` and to `TRACKING_PARAMS` in `heuristics.js` (a test checks they match) |
| Protect another brand | Add an entry to `COMPANIES` in `heuristics.js`, or to `BRANDS` for the full set of look-alike checks |
| Fix the email check after Gmail or Outlook changes | Update the lists at the top of `mail_watch.js` |
| Fix a search engine after a redesign | Update its selectors in `search_lists.js` and `search_cleaner.css` |

### Run the tests

```bash
node --test tests/unit.test.mjs tests/app_units.test.mjs
```

```bash
node tests/e2e.mjs
```

The second command needs Playwright and runs the real extension in Chromium against a local stand-in for the internet.

`tests/app.mjs` drives the desktop app and `tools/build_app.mjs` builds it for each system. Both say what they need at the top. `.github/workflows/mac.yml` builds the Mac app and tries it on a real Mac.

After any change to `extension/`, rebuild the download (and the store upload, which cannot have comments in `manifest.json`):

```bash
node tools/package.mjs
```
