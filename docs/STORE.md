# Publish Nobite to the Chrome Web Store

This store charges US$5 once. [Edge Add-ons](EDGE.md) is free.

Everything to paste or upload is on this page. Requirements were checked against Google's documentation on 28 December 2026.

## Before you start

1. **Try it in real Chrome** with [TESTING.md](TESTING.md). The automated tests use Chromium on Linux.
2. **Rename this repository and make it public.** On GitHub, open Settings → General, set the repository name to `nobite`, then scroll to Danger Zone → Change visibility. The links below only work after both. Open the privacy policy link in a private window to check.
3. **Build the upload** with `node tools/package.mjs`, or use the `nobite-1.3.0.zip` you were given.

## 1. Create the developer account

Open <https://chrome.google.com/webstore/devconsole>, accept the agreement and pay the one-time US$5 fee.

- **Choose the Google account carefully.** Its email address cannot be changed later.
- On the **Account** page, set a publisher name and verify a contact email. **Both are shown publicly**, so use an address you are happy to publish.
- Turn on two-step verification for the Google account. Publishing requires it.
- Say whether you are a trader. This is shown to people in the EU and is your decision to make.

## 2. Upload

**Add new item** → choose `nobite-1.3.0.zip`.

## 3. Store Listing tab

| Field | Value |
|---|---|
| Category | Privacy & Security |
| Language | English |
| Store icon | `store/icon-128.png` |
| Screenshots, in this order | the five `store/screenshot-….png` files |
| Small promo tile | `store/promo-small-440x280.png` |
| Marquee promo tile | `store/promo-marquee-1400x560.png` |
| Homepage URL | `https://github.com/gabisabi/nobite` |
| Support URL | `https://github.com/gabisabi/nobite/issues` |
| Mature content | No |

The name and the summary come from the package. The summary is:

> Checks links, emails and downloads for scam signs. Strips tracking, tidies search, flags pressure tactics. Runs locally, no account.

**Description**

```text
Nobite helps you decide whether to trust a link before you click it.

It works by itself: dangerous links on a page are marked, and an email you open in Gmail or Outlook on the web is checked for signs of a scam. If an address uses a trick that is common in scams, such as a look-alike name, a hidden real domain or a disguised download, Nobite pauses the click and explains why.

WHAT IT DOES
• Links: marks dangerous ones on the page, shows the real destination when you point at one, and warns you before a risky one opens
• Emails: checks the sender, wording, links and file names of the email you open, and says what to do. You can also paste or drop in an email from any mail program
• Files: checks the name and source of each download, tells you the result by itself, and looks inside a file when you drop it on the “Check a file” page
• Tracking: removes common tracking codes from addresses and blocks about 100 known trackers
• Search: dims or hides ads and sites you do not want in results from Google, Bing and DuckDuckGo
• Pages: points out fake urgency and countdowns that start over, always marked as a heuristic signal

You can switch off each part, pause Nobite on one site, and keep your own lists and notes.

YOUR DATA
Free, with no account, ads or analytics. Nobite reads links, page text and the email on your screen to check them, in your browser, after you agree to it. It keeps no history of what you visit. Emails and files you check are never uploaded. You can switch the email check off.

The optional Deep Scan uses your own VirusTotal key. It sends the address, or the fingerprint of a file, to VirusTotal only when you ask, or on link warning pages if you turn that on.

WHAT IT CANNOT DO
Nobite spots warning signs. It cannot confirm that a site, email or file is safe, will miss some scams and will sometimes flag honest ones. Scam wording is checked in English only. It works alongside your browser's built-in protection and does not replace antivirus software.
```

**Do not add:** “blocks all phishing”, “guarantees safety”, “antivirus”, “verified safe”, “real-time threat protection”, “detects AI content”, “blocks all trackers”, or “never sends data” without mentioning Deep Scan. Google also rejects lists of brand names and words repeated more than five times without need.

## 4. Privacy tab

**Single purpose**

```text
Nobite helps people avoid being misled into clicking. It shows where a link really goes, warns about risky links, the emails that carry them and the disguised files they download, removes tracking from addresses, and marks the ads, copycat sites and pressure tactics that push people towards a click.
```

**Permission justifications**

| Permission | Text |
|---|---|
| Host permission | `Links can appear on any page and have to be checked where they appear, before they are opened. In Gmail and Outlook on the web, the open email is checked for signs of a scam. Chrome also applies address-cleaning rules only on sites the extension has access to. Page content is processed on the device and is not sent anywhere.` |
| `storage` | `Saves the user's settings, allow and block lists, notes, counters and consent on the device.` |
| `declarativeNetRequestWithHostAccess` | `Blocks known trackers and removes tracking parameters with a rule file bundled in the package. The extension does not see the requests.` |
| `declarativeNetRequestFeedback` | `Counts how often the extension's own rules fired, to show the user what was blocked on the current page. Chrome returns rule and tab numbers, not addresses.` |
| `downloads` | `When a download finishes, checks its name and web address for signs of a disguised or risky file, and lets the user show or delete that file. The extension does not start downloads or open files.` |
| `alarms` | `Wakes the service worker once after a page loads to update those counters, so it does not have to stay awake.` |

**Remote code:** No, I am not using remote code.

**Data usage.** Tick these four. Google counts data that never leaves the device, and wording in the form may differ slightly.

| Tick | Because |
|---|---|
| Personal communications | The email you open in Gmail or Outlook, or paste, is read, on the device only |
| Authentication information | The user's own VirusTotal key is stored in the browser and sent to VirusTotal |
| Web history | A Deep Scan sends the address being scanned to VirusTotal. The addresses of finished downloads are checked on the device |
| Website content | Links, page text and files the user picks are read, on the device only. A Deep Scan of a file sends its fingerprint to VirusTotal |

Leave the others empty. From January 2027 the form gets an “I do not collect any user data” box. **Do not tick it**, because Deep Scan sends data.

Tick all three certifications. They are true: nothing is sold, used for an unrelated purpose, or used for credit decisions.

**Privacy policy URL.** First add this sentence to the Sharing section of `docs/PRIVACY.md`, because Google requires it: “Nobite's use of information received through browser permissions follows the Chrome Web Store User Data Policy, including the Limited Use requirements.” Microsoft's store does not allow a mention of other browsers, so it is left out until you publish here.

```text
https://github.com/gabisabi/nobite/blob/main/docs/PRIVACY.md
```

## 5. Distribution tab

Free of charge, visibility **Public**, all regions.

## 6. Test instructions tab

```text
No account or login is needed.

1. After installation a page opens. Click "Agree and turn on". Every feature is off until then.
2. Click the toolbar icon and paste this into "Paste a link to scan", then click Scan:
   [https://www.northbank.example/login](http://203.0.113.7/northbank/login)
   Expected: Danger, because the text shows a different site and the link opens a raw IP address. Nothing is opened. These addresses are reserved for documentation.
3. Click the Nobite icon, then "Check an email". Write this as the sender:
   PayPal Support <help-desk@example.com>
   and this as the email, then click "Check this email":
   Dear customer, your account has been limited. Verify it within 24 hours at http://203.0.113.7/verify
   Expected: Danger, with the reasons and what to do. The same check runs by itself when an email is opened in Gmail or Outlook on the web.
4. Open https://example.com/?utm_source=test&page=2
   Expected: the address becomes https://example.com/?page=2
5. Search for anything on Google, Bing or DuckDuckGo.
   Expected: ads are dimmed, and filter buttons and small trust tags appear.

Deep Scan is optional and needs a free VirusTotal API key. Without one it sends nothing.
```

## 7. Submit

Click **Submit for Review**. In the dialog, clear the box that publishes automatically. You then get 30 days after approval to press Publish yourself.

New accounts can publish two extensions. For an update, raise `version` in `manifest.json`, build again and upload the new zip.

## What reviewers may question

- **Single purpose.** This is the most likely reason for a rejection, because reviewers may see several features. The text above presents them as one. If they disagree, search cleanup is the easiest part to remove.
- **Access to all sites.** Expect a closer look and possibly a longer review. The justification above is the honest one.
- **Storage.** Google's FAQ asks for stored user data to be encrypted. Nobite uses the browser's normal extension storage, as described in the privacy policy. Encrypting it with a key kept in the same place would not protect it.
- **Copycat list.** It names 18 real sites. All were on a public community list in December 2026, but publishing it makes it your statement.
