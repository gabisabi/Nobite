NOBITE - HOW TO SET IT UP
=========================

Nobite checks links, emails and downloads for signs of a scam. It is free,
needs no account, and checks things on your own computer.



WHICH FILE DO I NEED?
---------------------

There are two kinds of Nobite. Pick one, or use both together.

A) THE EXTENSION lives inside your browser.
   It checks links on web pages, your email in Gmail or Outlook on the web,
   and the name and source of downloads.

     Edge              no file: get it from the Edge store (steps below)
     Chrome or Brave   nobite.zip

B) THE APP is a normal program on your computer.
   It checks links from other programs such as Discord, links and messages
   you copy, and what is inside new downloads.

     Windows                      Nobite-Setup-1.3.0.exe
     Mac with M1 chip or newer    Nobite-1.3.0-mac-apple-silicon.zip
     Mac with Intel chip          Nobite-1.3.0-mac-intel.zip
     Linux (Ubuntu, Debian, Mint) Nobite-1.3.0-linux.deb

You need only ONE of these app files, the one for your computer.
1.3.0 is the version. If you see a higher number, take that one.
"Source code" files on GitHub are for programmers. You do not need them.

Not sure? Start with the extension. It is the quickest to set up.


A) SET UP THE EXTENSION
-----------------------

Microsoft Edge (easiest, updates by itself)

  1. Open this page in Edge and press "Get":
     https://microsoftedge.microsoft.com/addons/detail/maldpfliikhfbnedgagleihcjeffbbmi
  2. A page opens. Click "Agree and turn on".
  3. Reload the tabs you already had open.

Chrome and Brave

  1. Download nobite.zip from https://gabisabi.github.io/Nobite/#install
     Did this file come out of nobite.zip? Then you already have it.
  2. Right-click the zip and choose "Extract All". Keep the folder somewhere
     permanent, such as Documents. The browser needs it every time it starts.
  3. Type  chrome://extensions  in the address bar.
     In Brave, type  brave://extensions
  4. Turn on "Developer mode" and leave it on.
  5. Click "Load unpacked" and choose the folder that has manifest.json in it.
  6. A page opens. Click "Agree and turn on".
  7. Reload the tabs you already had open.


B) SET UP THE APP
-----------------

Download it from https://github.com/gabisabi/Nobite/releases
The list at the top says which file is for your computer.

Windows: the file that ends in .exe

  1. Open it. Windows may say "Windows protected your PC", because the app is
     new and not signed. If you downloaded it from the page above, click
     "More info", then "Run anyway".
  2. Click "Agree and turn on".
  3. Click "Open Windows Settings" and choose Nobite for HTTP and HTTPS.
     Links still open in your normal browser after the check.

Mac: the file with "mac" in its name (macOS 13 or newer)

  1. Open the Apple menu, then "About This Mac".
     Chip M1 or later: take the "mac-apple-silicon" file.
     Intel: take the "mac-intel" file.
  2. Open the zip and drag Nobite into Applications. Then open Nobite.
  3. The Mac will refuse, because the app is not registered with Apple.
     Click "Done". Open System Settings, then "Privacy & Security", scroll
     down and click "Open Anyway".
  4. Click "Agree and turn on", then "Make Nobite the default".
     Nobite then waits in the menu bar at the top.

Linux: the file that ends in .deb (Ubuntu, Debian or Mint, 64-bit)

  1. Open a terminal in the folder with the file and type:
     sudo apt install ./Nobite-*-linux.deb
  2. Open Nobite from your list of programs.
  3. Click "Agree and turn on", then "Make Nobite the default".


CHECK THAT IT WORKS
-------------------

Extension: click the Nobite icon (it may be behind the puzzle piece in the
toolbar), paste this address and click "Scan":

     https://paypa1.example/signin

App: with Nobite open, copy that same address.

Nobite should say "Danger". The address is made up and leads nowhere.


GOOD TO KNOW
------------

- Nobite checks nothing until you click "Agree and turn on". After some
  updates it asks again. Until you agree, it is off.
- It spots warning signs. It misses some scams and sometimes warns about
  honest things. It is not an antivirus, so keep yours turned on.
- Scam wording is checked in English only.
- Checks run on your own computer. Only the optional Deep Scan sends something
  out: the address, or a file's fingerprint, to VirusTotal. It is off until you
  add your own free key.


UPDATE
------

Edge from the store:  nothing to do.
Chrome and Brave:     download nobite.zip again, replace the files in the same
                      folder, then press the round arrow on Nobite's card on
                      the extensions page.
App:                  install the new version over the old one.


REMOVE
------

Extension:  open the extensions page and click "Remove" on Nobite's card.
App:        make your old browser the default again, then uninstall Nobite
            like any other app.


HELP
----

Website:             https://gabisabi.github.io/Nobite/
Privacy policy:      https://github.com/gabisabi/Nobite/blob/main/docs/PRIVACY.md
Questions and bugs:  https://github.com/gabisabi/Nobite/issues
                     Everyone can read these, so leave out private details.
