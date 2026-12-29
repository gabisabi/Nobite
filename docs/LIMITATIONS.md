# What Nobite cannot do

## The short version

Nobite reads addresses, link text, emails and page wording. It finds **patterns that scams often use**. It does not know whether a site, email or file is honest, is not antivirus, and does not replace the protection you already have. Keep Safe Browsing (Chrome, Brave) or SmartScreen (Edge) turned on, and your antivirus too.

“Safe” means a score under 30: no local red flags. It is not a verdict about the site. An address that is written correctly but does not exist, such as `asdf.asdf`, also gets it, because Nobite does not look addresses up online. If you want a stricter label, change `LEVEL_LABELS` in `shared/heuristics.js` to something like “No flags”.

## Links

**Can notice:** look-alike and misspelled names for 11 much-copied brands, the names of about 130 more companies on addresses that are not theirs, fake letters from other alphabets, link text that names a different site, raw or disguised IP addresses, `@` tricks, a well-known ending in the middle of an address, names made of alarm words, free hosting and home servers that scammers like, pages hidden in a site's system folders, often-abused endings, shorteners, and downloads whose name shows a risky type.

**It misses more scam links than it notices.** In a test with 21,819 scam links it had never seen, it warned about 38 of every 100, and wrongly about 2 of every 1,000 ordinary links. [How this was measured](WORDING.md#how-well-it-works).

**Cannot notice:**

- A scam on a new domain with an ordinary name, or on a real site that was hacked. Both can score 0.
- Imitations of companies outside the list, such as a small bank.
- Where a short link leads. Finding out would need a request.
- What is inside a file behind a link. Before the download it only sees the name in the address.

**Marked by themselves:** links rated Danger get a red dashed line, and a note lists them. Links rated Caution show it only when you point at or click them. On very long pages the first 3,000 links are checked.

**Clicks it does not intercept:** right-click then “Open link in new tab”, dragging a link, form buttons, scripts that navigate without a link, links inside closed shadow roots, and addresses you type or open from another program. If such a page has a risky address, the trust shield may still show a note after it loads.

**False alarms happen.** Honest downloads from unlisted sites show Caution, as do fan sites with a brand in the name. “Always trust” fixes one domain at a time.

Domain owners are worked out with a compact suffix table instead of the full Public Suffix List, so a few unusual country endings may be split wrongly.

It does not run on browser pages, the extension stores or the built-in PDF viewer.

## Emails

**By itself,** the extension checks an email when you open it in Gmail or Outlook on the web. It does not work in other webmail, or in mail programs such as Thunderbird or the Outlook app. For those, use “Check an email”.

- **It has been tried on copies of Gmail's and Outlook's page code, not on real accounts.** Google and Microsoft change that code without notice. If no note appears when you open an email, it was not checked.
- Scam wording is English only. In other languages it still checks links, files and the sender.
- **It misses some scams.** In tests with messages it had never seen, it noticed about 8 of 10 real phishing emails and half of the scam text messages, and wrongly warned about 1 or 2 of every 100 honest emails. New kinds of scams will be missed more often. [How this was measured](WORDING.md#how-well-it-works).
- An address can be forged. Only a saved email shows whether your mail service could confirm the sender. Outlook on the web may leave that part out of the file it saves.
- It knows the real addresses of a limited list of companies. A fake of one that is not listed, such as a small bank, can look clean.
- A scam that is only a picture, or a polite first message with no request yet, shows no warning signs.
- Attached files of an open email are checked by name only.
- Honest emails are flagged too, for example a forwarded scam, a short link or a ZIP file.
- Outlook's own .msg files cannot be read.

## Files

**Every download** is checked by name and source as soon as it finishes. Browsers do not let an extension read downloaded files, so this cannot see what is inside. Caution and Danger open a window by themselves. A clean result shows a short note on the page you are on, or only in the popup if you are on a page extensions cannot reach, such as a new tab.

**The list of dangers says what could happen, not what will.** It follows from the kind of file or trick. Nobite does not run the file or watch what it does.

**A file you drop on “Check a file”** is also checked by its contents: whether it is what the name claims, whether an archive holds programs, whether a document has macros, and whether a web page file asks for a password.

- **It is not a virus scanner.** It recognises disguises and risky types, not known malware. A harmful program that is honestly named and unsigned shows Caution, not Danger, and a carefully made harmful document can show no warning signs.
- It says whether a Windows program carries a signature, not whether the signature is valid.
- It lists ZIP archives by file name only. It cannot look inside RAR, 7z, disk images, password-protected files or compressed parts of a PDF.
- Honest files are flagged too. Every program shows Caution, and so does every ZIP download until you check its contents.
- It checks a file after it has been saved, and does not stop you from opening it.
- A Deep Scan of a file only finds files VirusTotal has already seen.

## Desktop app

- **It can only check links the system hands to it.** That needs Nobite to be the default browser. Links clicked inside a browser stay in that browser, so use the extension there too. Apps that open links in a window of their own are not covered.
- **It cannot see what is open in other programs,** including your mail. Reading other windows is what spyware does. Copy a message and it is checked, or save an email to Downloads. For copied messages it speaks up only for Danger, to avoid interrupting you. This part is new in version 1.3.0.
- It looks at the Downloads folder only, and at files directly inside it.
- It checks files after they are saved, and does not stop you from opening them.
- It is not signed, so Windows warns about an unknown publisher, and macOS refuses to open it until you allow it in System Settings.
- On Linux, browsers do not note where a file came from, so only its name and contents are checked. It uses X11, also on Wayland desktops, because Wayland hides copied text from programs in the background.
- Deep Scan does not work on networks that need a proxy server.
- It does not update itself. Install a newer version over the old one.
- It has been tested with automated checks on macOS 15, macOS 26 and Ubuntu, with the shared parts for Windows, and by hand on one Windows PC only. It needs more testing on others.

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

- Settings, lists, notes, counters and the optional API key are stored in the browser profile, unencrypted. The [privacy policy](PRIVACY.md) lists everything that is read, stored and sent.
- Pages can sometimes tell that something changed them, for example when an ad is hidden.
- Countdown deadlines are kept in memory only, under a shortened code instead of the address, and vanish when the browser closes.
- A Deep Scan of a file sends its fingerprint, never the file. A Deep Scan of a link sends the full address (without the part after `#`) to VirusTotal. “Submit for a new scan” makes it visible to VirusTotal's community. Do not scan private links such as password resets.
