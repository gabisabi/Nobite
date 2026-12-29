# Install and test on Windows

## 1. Get the files

To run the demo pages below you need the whole repository: on GitHub choose **Code → Download ZIP**, then right-click it and choose **Extract All**. Put it somewhere permanent, because the browser loads the extension from that folder every time it starts. If you only want to use Nobite, follow the shorter steps in the [README](../README.md).

## 2. Load the extension

1. Open the extensions page: `chrome://extensions` in Chrome, `edge://extensions` in Edge, `brave://extensions` in Brave.
2. Turn on **Developer mode** (top right in Chrome and Brave, left side in Edge). Leave it on, because current versions switch unpacked extensions off without it.
3. Click **Load unpacked** and choose the `extension` folder inside it, the one that contains `manifest.json`.
4. A page opens that says what Nobite reads and sends. Click **Agree and turn on**. Until you do, every shield is off.
5. Click the puzzle icon in the toolbar and pin Nobite.
6. **Reload any tabs that were already open.** The extension starts working in a tab when the page loads.

After changing a file, press the reload arrow on the extension's card, then reload the page you are testing.

For Incognito or InPrivate, open **Details** on the card and turn on **Allow in Incognito**.

## 3. Test links without opening anything

Click the Nobite icon and paste addresses from this table into **Paste a link to scan**. Nothing is opened. For rows with link text, paste the whole `[text](address)` form.

Names ending in `.example` are reserved and belong to nobody. `192.0.2.10` and `2001:db8::1` are documentation addresses. Names starting with `_` cannot be registered. The `bit.ly`, `github.com` and `google.com` rows use real sites with dummy paths, so do not choose “Open Anyway” on those.

<!-- table:start (from tests/safe-links.json) -->
| Checks | Paste this | Expected |
|---|---|---|
| Lookalike: 1 for l | `https://paypa1.example/signin` | Danger |
| Lookalike: rn for m | `https://rnicrosoft.example/` | Danger |
| Lookalike: 0 for o | `https://g00gle.example/` | Danger |
| Lookalike inside a longer name | `https://faceb00k-login.example/` | Danger |
| Typosquat: extra letter | `https://gooogle.example/` | Danger |
| Typosquat: swapped letters | `https://stemacommunity.example/` | Danger |
| Homograph: Cyrillic а in “аpple” | `https://xn--pple-43d.example/` | Danger |
| Homograph: “аррӏе”, all Cyrillic | `https://xn--80ak6aa92e.example/` | Danger |
| Brand plus bait words | `https://discord-nitro-free.example/` | Danger |
| Brand on the wrong domain | `https://roblox.example/` | Caution |
| Real domain used as a subdomain | `https://accounts.google.com.session.example/` | Danger |
| Deceptive text: brand shown | `[https://www.paypal.com/activity](https://dummy-destination.example/)` | Danger |
| Deceptive text: other site shown | `[www.dummy-shop.example](https://dummy-destination.example/)` | Caution |
| @ trick | `https://www.paypal.com@dummy-destination.example/` | Danger |
| Raw IP address | `http://192.0.2.10/login` | Caution |
| Disguised IP address | `http://3221225994/` | Danger |
| Raw IPv6 address | `http://[2001:db8::1]/` | Caution |
| Many subdomains and login words | `https://a.b.c.d.secure-login.example/` | Caution |
| Ending that comes too early | `https://www.dummy-shop.com.session.example/` | Caution |
| Name made of alarm words | `https://secure-login-verify.example/` | Caution |
| Company name plus alarm words | `https://dhl-parcel-fee.example/pay` | Caution |
| Page on a home connection service | `https://_nobite-dummy.duckdns.org/` | Caution |
| Page hidden in a system folder | `https://dummy.example/wp-content/uploads/login.php` | Caution |
| Real address copied into the path | `https://dummy.example/www.paypal.com/signin` | Caution |
| Often-abused ending (.tk) | `https://_nobite-dummy.tk/` | Caution |
| Often-abused ending (.zip) | `https://_nobite-dummy.zip/` | Caution |
| Program download | `https://downloads.example/setup.exe` | Caution |
| Script download | `https://downloads.example/get?file=update.ps1` | Caution |
| Archive download | `https://downloads.example/photos.zip` | Caution |
| Double extension | `https://downloads.example/invoice.pdf.exe` | Danger |
| Padded double extension | `https://downloads.example/photo.jpg%20%20%20%20.scr` | Danger |
| Download on a trusted host | `https://github.com/_nobite/_dummy/releases/download/v0/tool.exe` | Caution |
| Link shortener | `https://bit.ly/__nobite__dummy__` | Caution |
| Risk hidden behind a Google redirect | `https://www.google.com/url?q=https%3A%2F%2Fpaypa1.example%2F` | Danger |
| Clean: unknown site | `https://example.com/` | Safe |
| Clean: official brand domain | `https://support.google.com/` | Safe |
| Clean: tracking parameters only | `https://example.com/?utm_source=dummy&fbclid=dummy&page=2` | Safe |
| Clean: honest link text | `[example.com](https://www.example.com/)` | Safe |
<!-- table:end -->

## 4. Test hovering, clicking and pages

The demo pages need [Node.js](https://nodejs.org). Open a terminal in the extracted folder, the one that contains `tests`, and run:

```bash
node tests/serve.mjs
```

Then open `http://localhost:8099`.

**Module 1: links.** The Danger rows get a red dashed line, and a note at the bottom left lists them. Hover any row for the badge. Click a Caution row: a dialog opens on the page. Click a Danger row: a full warning page opens. Try **Go Back Safely** and **Inspect Only (No Open)** on both, then middle-click a Danger row to see the warning in its own tab. The rows marked safe open normally.

**Module 2: privacy.** Open `https://example.com/?utm_source=test&fbclid=123&page=2`. The address bar should end up as `https://example.com/?page=2`. Then visit a large news site and open the popup: it lists what was blocked on that page. If a site misbehaves, use **Pause on this site**.

**Module 3: search.** Search on Google, Bing and DuckDuckGo. You should see filter buttons above the results, faded ads, and a tag with **Block this domain** under each result. Block one, check that it disappears, then press **Undo**. Press **Forums & Reddit**, then **Clear Custom Filters**. Choose Dim or Hide in the popup under Settings.

**Module 4: trust signals.** From the demo page, open:

| Page | Expected note at the bottom left |
|---|---|
| Fake urgency | Pressure tactics, then a countdown that restarted, after about ten seconds |
| Countdown that starts over | Nothing at first. Reload after more than two minutes: the deadline moved |
| Keyword stuffing | One phrase repeated |
| Support-scam wording | Reads like a fake support alert |

In the popup, choose **Rate or add a note** and give a site 1 or 2. Links to it from other sites now show Caution.

**File checks.** Nothing here can run or do harm. Open Notepad, type a few words and save the file as `invoice.pdf.exe` (with **Save as type** set to **All files**). Then click the Nobite icon, press **Check a file** and drop it in. Expected: Danger, “Disguised as a .pdf file”. Delete the file afterwards. An ordinary photo or PDF should show “No warning signs”. Then download any small ZIP: a window opens by itself with Caution and lists what could go wrong. Download a picture: a short note says it has no warning signs.

**Email checks.** Open any email in Gmail or Outlook on the web. A short note says it has no warning signs, or a card opens with what to do. To see a warning without waiting for a scam, send yourself an email with the text `Dear customer, your account has been limited. Verify it within 24 hours: https://paypa1.example/x` and open it. The address does not exist. If nothing appears, press **Check an email** in the popup and paste it there.

**Module 5: dashboard.** Turn on **Hide newsletter pop-ups** in Settings. The newsletter demo should lose its pop-up and offer **Show it**, while the paywall, login and cookie demos keep theirs. Switch each shield and the main switch off and on. In Lists & notes, export a backup, remove an entry and import the file again (importing opens a full tab, because a file window closes the popup).

**Deep Scan (optional).** Scan any address in the popup, press **Deep Scan with VirusTotal** and paste your own free key. Use a public address such as `https://example.com/`, because VirusTotal receives it.

## 5. Test the desktop app

1. Install it, agree in the first window, then make it the default browser. On Windows, press **Open Windows Settings** and choose Nobite for **HTTP** and **HTTPS**. On a Mac or Linux, press **Make Nobite the default**.
2. Paste `https://example.com/` into a notes program, Discord or an email to yourself and click it there. It should open in your normal browser as usual.
3. Do the same with `https://paypa1.example/signin`. Nobite should ask first, and **Do Not Open** should leave it closed. The address does not exist, so nothing can load.
4. Copy `https://paypa1.example/signin`. A warning should open by itself.
5. Copy `Dear customer, your account has been limited. Verify it within 24 hours: https://paypa1.example/x`. A warning should open by itself (version 1.3.0 and later).
6. Save the Notepad file `invoice.pdf.exe` from the file check above into **Downloads**. A warning should open by itself.
7. On Windows, right-click any file (on Windows 11, choose **Show more options** first) and press **Check with Nobite**. Elsewhere, open Nobite and choose or drop a file.
8. Restart the computer. The Nobite icon should be next to the clock on Windows (perhaps behind the small arrow) and in the menu bar on a Mac. Some Linux desktops do not show such icons.

To undo it all, choose your old browser as the default again and uninstall Nobite like any other app.

## If something does not work

- **Nothing happens on a page:** reload the tab, and check that the main switch is on and the site is not paused.
- **“Manifest file is missing”:** you chose a folder one level too high or too low.
- **Errors on the card:** open **Errors** there. The service worker link next to it shows its console.
