# Publish Nobite to Microsoft Edge Add-ons

Free, and about 20 minutes. Copy each grey box into the field with the same name. Checked against [Microsoft's publishing guide](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension) on 28 December 2026.

The files are in the kit you were given, or in this project: `download/nobite.zip` and the `store` folder.

## 1. Make a developer account

1. Open [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/public/login) and sign in with a personal Microsoft account. To use GitHub instead, choose **Sign-in options → Sign in with GitHub**. Work and school accounts are not accepted.
2. Choose your country and **Individual**. **Neither can be changed later.**
3. **Publisher display name** is shown to everyone, so use a nickname such as `gabisabi` if you do not want your real name there.
4. Fill in the contact details. Microsoft may show your address to customers, as the form says.
5. Read the agreement, accept it and press **Finish**. It is a legal contract. If you are under 18, do this step with a parent or guardian.

Wait for the confirmation email if Partner Center says the account is still being checked.

## 2. Packages

Press **Create new extension** and drop in `nobite.zip`. Do not extract it. Then press **Continue**.

## 3. Availability

Leave **Public** and all markets as they are. **Save & Continue**.

## 4. Properties

- **Category:** the one about privacy or security. If there is none, choose Productivity.
- **Mature content:** leave the box empty.

**Website**

```text
https://gabisabi.github.io/Nobite/
```

**Support contact detail**

```text
https://github.com/gabisabi/Nobite/issues
```

This is public too, so do not put your own email address here.

## 5. Privacy

**Single purpose description**

```text
Nobite helps people avoid being misled into clicking. It shows where a link really goes, warns about risky links, the emails that carry them and the disguised files they download, removes tracking from addresses, and marks the ads, copycat sites and pressure tactics that push people towards a click.
```

**Permission justification.** The page shows one box per permission. The order may differ.

`storage`

```text
Saves the user's settings, allow and block lists, notes, counters and consent on the device.
```

`declarativeNetRequestWithHostAccess`

```text
Blocks known trackers and removes tracking parameters with a rule file bundled in the package. The extension does not see the requests.
```

`declarativeNetRequestFeedback`

```text
Counts how often the extension's own rules fired, to show the user what was blocked on the current page. The browser returns rule and tab numbers, not addresses.
```

`alarms`

```text
Wakes the service worker once after a page loads to update those counters, so it does not have to stay awake.
```

`downloads`

```text
When a download finishes, checks its name and web address for signs of a disguised or risky file, and lets the user show or delete that file. The extension does not start downloads or open files.
```

Host permission (`http://*/*` and `https://*/*`)

```text
Links can appear on any page and have to be checked where they appear, before they are opened. In Gmail and Outlook on the web, the open email is checked for signs of a scam. The browser also applies address-cleaning rules only on sites the extension has access to. Page content is processed on the device and is not sent anywhere.
```

**Are you using remote code?** No, I am not using remote code.

**Data usage.** Tick these four and leave the rest empty. They are shown publicly.

| Tick | Because |
|---|---|
| Personal communications | The email you open in Gmail or Outlook, or paste, is read, on the device only |
| Authentication information | The user's own VirusTotal key is stored in the browser and sent to VirusTotal |
| Web history | A Deep Scan sends the address being scanned to VirusTotal |
| Website content | Links, page text and files the user picks are read, on the device only |

Then tick all three boxes under **I certify that the following disclosures are true**. For Nobite they are true: nothing is sold, used for anything unrelated, or used for credit decisions.

**Privacy policy URL**

```text
https://github.com/gabisabi/Nobite/blob/main/docs/PRIVACY.md
```

## 6. Store listings

Press **Edit details** next to English. The name and short description come from the zip.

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

| Field | File |
|---|---|
| Extension logo | `logo-300.png` |
| Small promotional tile | `promo-small-440x280.png` |
| Large promotional tile | `promo-marquee-1400x560.png` |
| Screenshots | the five `screenshot-….png` files, in order |
| YouTube video URL | leave empty, or add your advert later |

**Search terms.** Add them one at a time.

```text
link checker
```

```text
phishing
```

```text
email scam checker
```

```text
suspicious links
```

```text
download checker
```

```text
remove tracking
```

```text
privacy
```

Do not write “blocks all phishing”, “guarantees safety”, “antivirus” or “verified safe”, because none of these is true. Do not name other browsers either. Microsoft's rules forbid misleading descriptions and mentions of other browsers.

## 7. Submit

Press **Publish**, paste this into **Notes for certification**, then press **Publish** again.

```text
No account or login is needed.

1. After installation a page opens. Click "Agree and turn on". Every feature is off until then.
2. Click the Nobite icon in the toolbar (it may be under the puzzle-piece button), paste this into "Paste a link to scan", then click Scan:
   [https://www.northbank.example/login](http://203.0.113.7/northbank/login)
   Expected: Danger, because the text shows a different site and the link opens a raw IP address. Nothing is opened. These addresses are reserved for documentation.
3. Click the Nobite icon, then "Check an email". Write this as the sender:
   PayPal Support <help-desk@example.com>
   and this as the email, then click "Check this email":
   Dear customer, your account has been limited. Verify it within 24 hours at http://203.0.113.7/verify
   Expected: Danger, with the reasons and what to do. The same check runs by itself when an email is opened in Gmail or Outlook on the web.
4. Open https://example.com/?utm_source=test&page=2
   Expected: the address becomes https://example.com/?page=2
5. Search for anything on Bing, Google or DuckDuckGo.
   Expected: ads are dimmed, not removed, and filter buttons and small trust tags appear. The user can change or switch this off.

Deep Scan is optional and needs a free VirusTotal API key. Without one it sends nothing.
```

The review can take up to seven business days. If Microsoft refuses it, the reason is in Partner Center. Fix it and submit again.

## Updating later

Raise `version` in `extension/manifest.json`, run `node tools/package.mjs`, and upload the new `download/nobite.zip` under **Packages**.
