# Nobite privacy policy

Last updated: 29 December 2026

**Nobite has no servers, accounts, analytics or ads. Its developer receives no data about you. Everything runs on your own device, except an optional Deep Scan, which sends an address or a file's fingerprint to VirusTotal with your own key.**

Nobite reads nothing until you agree on the page that opens after installation.

## What Nobite looks at, and why

This part is about the browser extension. The desktop app has its own section below. To do its job, the extension reads the following on pages you visit. All of it is processed on your device and none of it is sent anywhere.

| What | Why |
|---|---|
| Links: their address and visible text | To check them for warning signs and show where they lead |
| The email you open in Gmail or Outlook on the web, unless you switch this off: sender, subject, text, links and the names of attached files | To warn you about scams and fake senders |
| An email you paste or choose on the “Check an email” page | The same |
| Page text, countdowns and pop-ups | To point out pressure tactics and, if you turn it on, hide newsletter pop-ups |
| Results on Google, Bing and DuckDuckGo | To dim ads, tag results and hide domains you blocked |
| Downloads: name, size and web address, when one finishes | To warn you about disguised or risky files |
| A file you choose or drop on the “Check a file” page: its contents | To see what it really is and look for warning signs |
| Which of its own tracker rules fired, in which tab and when | To show counters. The browser does not tell the extension which address was involved |

Nobite does not look inside downloads by itself, and never uploads a file. It reads only the email on your screen, not your inbox, and does not open or download its files. It does not keep a history of the pages you visit, or of the links and emails you check.

## What is stored on your device

In the browser's extension storage, unencrypted:

- your settings, and the lists of domains you allow, block or pause
- ratings and notes you write about sites
- daily and all-time counters, as numbers only
- your VirusTotal API key, if you add one
- the date you agreed to the data use described here

The address of a link you are being warned about, the results for your last five downloads, and short codes used to notice countdowns that start over are held in memory only and disappear when the browser closes.

An exported backup is a file you save yourself. It contains your settings, lists and notes, and never your API key.

## Deep Scan (optional, off until you add a key)

If you add your own VirusTotal API key and run a Deep Scan, Nobite sends **the full address being scanned**, without the part after `#`, **and your API key** to `www.virustotal.com` over an encrypted connection. As with any web request, VirusTotal also sees your IP address.

For a file, it sends **the file's SHA-256 fingerprint and your API key**. The fingerprint is a code worked out from the contents. It lets VirusTotal recognise a file it already knows, but the file cannot be rebuilt from it. The file and its name are never sent.

This happens only when:

- you press **Deep Scan** or **Submit for a new scan**, or
- a full-page link warning opens and you have turned on **Look up automatically on warning pages**, which is off by default.

VirusTotal shares submitted addresses with its community, so do not scan links that are private to you, such as password resets, invitations or shared documents. VirusTotal handles what it receives under its own privacy policy, published on virustotal.com.

## The desktop app

The app is separate from the extension and also reads nothing until you agree in its first window. After that it looks at:

| What | Why |
|---|---|
| Links that other programs open, if you make Nobite your default browser | To check them before passing them to your real browser |
| Copied text, once a second, if you leave this on | To check it when it is a single link, or long enough to be an email or message. No copy is kept, and text that a password manager marks as secret is skipped. Version 1.2.0 checks single links only |
| New files in your Downloads folder, if you leave this on: name, contents and the web address your browser noted for them | To warn you about disguised or risky files |
| Files you choose, drop on Nobite or, on Windows, right-click, and emails you paste | The same |
| The list of installed browsers | To know where to open links |

All of this stays on your computer. The app stores your settings, the sites you trust, your chosen browser and your VirusTotal key, which Windows, the Mac’s Keychain or your Linux desktop’s password store encrypts for your account. Without a password store, the app does not save the key. The last five results are kept in memory until you quit. Deep Scan works as described above, and the app blocks every other connection. On Windows, uninstalling it deletes everything it stored. On a Mac, also delete the folder `~/Library/Application Support/Nobite`. On Linux, also delete `~/.config/Nobite` and `~/.config/autostart/nobite.desktop`.

## The website

The page at https://gabisabi.github.io/Nobite/ has no cookies or analytics. The link, email and file check on it runs in your browser and sends nothing. GitHub hosts the page and may log visits, including IP addresses, under its own privacy statement.

## Sharing

Your data is not sold, not used for advertising or credit decisions, and not passed to anyone except VirusTotal as described above. No person can read it, because it never reaches the developer.

Nobite uses information it receives through browser permissions only for the features described here.

Nobite's use of information received through browser permissions follows the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Your choices

You can turn off each shield or pause everything, and remove list entries, notes and your API key inside the extension or app. Removing Nobite from the browser deletes everything it stored.

## Changes and contact

Changes to this policy are published on this page with a new date. If a change affects how data is handled, the extension switches itself off and asks for your agreement again.

Questions: open an issue at https://github.com/gabisabi/nobite/issues.
