/**
 * Builds the app for the system that the Electron zip is for. Works on Linux and macOS.
 *
 *   npm install --no-save @electron/asar @electron/fuses @electron/packager resedit
 *   node tools/build_app.mjs electron-v45.8.2-win32-x64.zip      ->  dist/Nobite-Setup-<version>.exe
 *   node tools/build_app.mjs electron-v45.8.2-linux-x64.zip      ->  dist/Nobite-<version>-linux.deb
 *   node tools/build_app.mjs electron-v45.8.2-darwin-arm64.zip   ->  dist/Nobite-<version>-mac-apple-silicon.zip
 *   node tools/build_app.mjs electron-v45.8.2-darwin-x64.zip     ->  dist/Nobite-<version>-mac-intel.zip
 *
 * Download the Electron zips from its GitHub releases and compare them with SHASUMS256.txt first.
 * Windows needs makensis (NSIS 3), Linux needs dpkg-deb. A Mac app needs codesign, or rcodesign
 * (https://crates.io/crates/apple-codesign) when it is built on Linux.
 */
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [zip] = process.argv.slice(2);
const [, electronVersion, platform, arch] = basename(zip ?? '').match(/^electron-v([\d.]+)-(win32|linux|darwin)-(x64|arm64)\.zip$/) ?? [];
if (!platform || !existsSync(zip)) { console.error('Usage: node tools/build_app.mjs electron-v<version>-<win32|linux|darwin>-<x64|arm64>.zip'); process.exit(1); }
const root = fileURLToPath(new URL('..', import.meta.url));
// The build tools may live elsewhere: BUILD_TOOLS=/path/with/node_modules
const near = createRequire(join(resolve(process.env.BUILD_TOOLS ?? root), 'x.js'));
const load = (name) => import(pathToFileURL(near.resolve(name)));
const run = (program, ...args) => execFileSync(program, args, { stdio: ['ignore', 'ignore', 'inherit'] });
const [asar, { flipFuses, FuseVersion, FuseV1Options }] = await Promise.all(['@electron/asar', '@electron/fuses'].map(load));

const manifest = JSON.parse(readFileSync(join(root, 'desktop/package.json'), 'utf8'));
const { version } = manifest;
const out = join(root, 'dist/app', `${platform}-${arch}`);
const target = join(out, 'Nobite');
const staging = join(out, 'staging');
rmSync(out, { recursive: true, force: true });
mkdirSync(target, { recursive: true });

// Everything the app loads, and nothing else of the extension.
const parts = ['desktop/main.js', 'desktop/preload.js', 'desktop/lib', 'desktop/pages', 'extension/shared', 'extension/background/deep_scan.js', 'extension/popup/popup.css', 'extension/files/files.css',
  'extension/icons/icon32.png', 'extension/icons/icon48.png', 'extension/icons/icon128.png', ...(platform === 'darwin' ? ['desktop/icons/menuTemplate.png', 'desktop/icons/menuTemplate@2x.png'] : [])];
for (const part of parts) cpSync(join(root, part), join(staging, part), { recursive: true });
writeFileSync(join(staging, 'package.json'), JSON.stringify({ ...manifest, main: 'desktop/main.js' }, null, 2));
const archive = join(out, 'app.asar');
await asar.createPackage(staging, archive);

/** Switches in the program file: it may only run this app, and not act as plain Node.js. */
const lock = (program) => flipFuses(program, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
});

const made = await { win32: buildWindows, linux: buildLinux, darwin: buildMac }[platform]();
console.log(`${made}\n${(statSync(made).size / 1e6).toFixed(0)} MB`);

function unpack() {
  run('unzip', '-q', resolve(zip), '-d', target);
  rmSync(join(target, 'resources/default_app.asar'));
  cpSync(archive, join(target, 'resources/app.asar'));
  // The interface is English only.
  for (const name of readdirSync(join(target, 'locales'))) if (name !== 'en-US.pak') rmSync(join(target, 'locales', name));
}

// ───────────────────────────── Windows ─────────────────────────────

async function buildWindows() {
  const ResEdit = await load('resedit');
  unpack();
  // Icon and file details.
  const icon = join(out, 'nobite.ico');
  writeFileSync(icon, ico([16, 32, 48, 128].map((size) => [size, readFileSync(join(root, `extension/icons/icon${size}.png`))])));
  const program = join(target, 'Nobite.exe');
  renameSync(join(target, 'electron.exe'), program);
  const exe = ResEdit.NtExecutable.from(readFileSync(program));
  const resources = ResEdit.NtExecutableResource.from(exe);
  const group = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries)[0];
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, ResEdit.Data.IconFile.from(readFileSync(icon)).icons.map((entry) => entry.data));
  const info = ResEdit.Resource.VersionInfo.fromEntries(resources.entries)[0];
  const [major, minor, patch] = version.split('.').map(Number);
  info.setFileVersion(major, minor, patch, 0);
  info.setProductVersion(major, minor, patch, 0);
  const [language] = info.getAllLanguagesForStringValues();
  info.setStringValues(language, { ProductName: 'Nobite', FileDescription: 'Nobite', CompanyName: 'Nobite', InternalName: 'Nobite', OriginalFilename: 'Nobite.exe', FileVersion: version, ProductVersion: version, LegalCopyright: 'Nobite. Contains Electron and Chromium, see the license files.' });
  info.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  writeFileSync(program, Buffer.from(exe.generate()));
  await lock(program);

  const setup = join(root, `dist/Nobite-Setup-${version}.exe`);
  run('makensis', '-V2', `-DVERSION=${version}`, `-DSOURCE=${target}`, `-DICON=${icon}`, `-DOUTPUT=${setup}`, join(root, 'desktop/installer.nsi'));
  return setup;
}

// ───────────────────────────── Linux: a package for Ubuntu, Debian and Mint ─────────────────────────────

async function buildLinux() {
  unpack();
  renameSync(join(target, 'electron'), join(target, 'nobite'));
  await lock(join(target, 'nobite'));
  const tree = join(out, 'deb');
  const put = (path, text) => { const file = join(tree, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
  mkdirSync(join(tree, 'opt'), { recursive: true });
  renameSync(target, join(tree, 'opt/Nobite'));
  // Chromium's own sandbox helper. It only works with this mode, and Ubuntu blocks the alternative.
  chmodSync(join(tree, 'opt/Nobite/chrome-sandbox'), 0o4755);
  mkdirSync(join(tree, 'usr/bin'), { recursive: true });
  symlinkSync('/opt/Nobite/nobite', join(tree, 'usr/bin/nobite'));
  // X11, because Wayland does not let a program in the background see what was copied.
  put('usr/share/applications/nobite.desktop', `[Desktop Entry]
Type=Application
Name=Nobite
Comment=Checks links, emails and downloads for warning signs
Exec=/opt/Nobite/nobite --ozone-platform=x11 -- %U
Icon=nobite
StartupWMClass=Nobite
Categories=Network;Security;
Keywords=link;scam;phishing;download;
MimeType=x-scheme-handler/http;x-scheme-handler/https;
`);
  for (const size of [32, 48, 128]) put(`usr/share/icons/hicolor/${size}x${size}/apps/nobite.png`, readFileSync(join(root, `extension/icons/icon${size}.png`)));
  put('usr/share/doc/nobite/copyright', `Nobite, from https://github.com/gabisabi/Nobite\nCopyright: its author, gabisabi. Free to use.\n\nContains Electron and Chromium. Their licenses are in /opt/Nobite/LICENSE and /opt/Nobite/LICENSES.chromium.html.\n`);
  const size = Number(execFileSync('du', ['-sk', tree], { encoding: 'utf8' }).split('\t')[0]);
  put('DEBIAN/control', `Package: nobite
Version: ${version}
Architecture: ${arch === 'x64' ? 'amd64' : 'arm64'}
Maintainer: gabisabi <gabisabi@users.noreply.github.com>
Installed-Size: ${size}
Depends: libasound2 | libasound2t64, libatk-bridge2.0-0 | libatk-bridge2.0-0t64, libgbm1, libgtk-3-0 | libgtk-3-0t64, libnotify4, libnss3, libsecret-1-0, libxss1, libxtst6, xdg-utils
Recommends: libayatana-appindicator3-1
Section: utils
Priority: optional
Homepage: https://gabisabi.github.io/Nobite/
Description: Checks links, emails and downloads for warning signs
 Checks links that other programs open, links you copy and new downloads for
 the tricks that scams use. Everything is checked on your own computer.
`);
  run('chmod', '-R', 'u=rwX,go=rX', join(tree, 'usr'), join(tree, 'DEBIAN'));
  const file = join(root, `dist/Nobite-${version}-linux.deb`);
  rmSync(file, { force: true });
  run('dpkg-deb', '--root-owner-group', '-Zxz', '--build', tree, file);
  return file;
}

// ───────────────────────────── macOS ─────────────────────────────

async function buildMac() {
  const { packager } = await load('@electron/packager');
  const [folder] = await packager({
    dir: staging, prebuiltAsar: archive, out: join(out, 'packed'), tmpdir: join(out, 'tmp'), platform, arch, electronVersion, electronZipDir: dirname(resolve(zip)), quiet: true,
    name: 'Nobite', appVersion: version, buildVersion: version, appBundleId: 'io.github.gabisabi.nobite', appCategoryType: 'public.app-category.utilities', icon: join(root, 'desktop/icons/nobite.icns'),
    appCopyright: 'Nobite. Contains Electron and Chromium, see the license files.',
    protocols: [{ name: 'Web address', schemes: ['http', 'https'] }],
    extendInfo: {
      LSUIElement: true, // lives in the menu bar, not in the Dock
      NSDownloadsFolderUsageDescription: 'Nobite checks new files in your Downloads folder for warning signs. It does not change or upload them.',
      // Web pages make it a choice under “Default web browser”. Any other file can be dropped on its icon, but Nobite never becomes the program that opens it.
      CFBundleDocumentTypes: [
        { CFBundleTypeName: 'Web page', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate', LSItemContentTypes: ['public.html', 'public.xhtml'] },
        { CFBundleTypeName: 'File to check', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'None', LSItemContentTypes: ['public.data'] },
      ],
    },
  });
  const program = join(folder, 'Nobite.app');
  await lock(program);
  for (const name of ['LICENSE', 'LICENSES.chromium.html']) cpSync(join(folder, name), join(program, 'Contents/Resources', name));
  // A signature without a name. Apple silicon runs nothing unsigned; a named one costs money.
  if (process.platform === 'darwin') run('codesign', '--force', '--deep', '--sign', '-', program);
  else run(process.env.RCODESIGN ?? 'rcodesign', 'sign', program);
  const file = join(root, `dist/Nobite-${version}-mac-${arch === 'arm64' ? 'apple-silicon' : 'intel'}.zip`);
  rmSync(file, { force: true });
  execFileSync('zip', ['-qry', file, 'Nobite.app'], { cwd: folder }); // -y keeps the links inside the app
  return file;
}

/** An .ico file whose pictures are PNGs, which Windows accepts since Vista. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(([size, data], index) => {
    const at = 6 + 16 * index;
    head[at] = head[at + 1] = size % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map(([, data]) => data)]);
}
