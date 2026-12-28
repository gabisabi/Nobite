/**
 * Builds the Windows app and its installer. Works on Linux, macOS and Windows.
 *
 *   npm install --no-save @electron/asar @electron/fuses resedit
 *   node tools/build_app.mjs electron-v45.8.2-win32-x64.zip
 *   ->  dist/app/Nobite/            the unpacked app
 *       dist/Nobite-Setup-<version>.exe
 *
 * Download the Electron zip from its GitHub releases and compare it with
 * SHASUMS256.txt first. Needs makensis (NSIS 3) and tar or unzip.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [zip] = process.argv.slice(2);
if (!zip || !existsSync(zip)) { console.error('Usage: node tools/build_app.mjs <electron-win32-x64.zip>'); process.exit(1); }
const root = fileURLToPath(new URL('..', import.meta.url));
// The three build tools may live elsewhere: BUILD_TOOLS=/path/with/node_modules
const near = createRequire(join(resolve(process.env.BUILD_TOOLS ?? root), 'x.js'));
const load = (name) => import(pathToFileURL(near.resolve(name)));
const [asar, { flipFuses, FuseVersion, FuseV1Options }, ResEdit] = await Promise.all(['@electron/asar', '@electron/fuses', 'resedit'].map(load));

const manifest = JSON.parse(readFileSync(join(root, 'windows/package.json'), 'utf8'));
const { version } = manifest;
const out = join(root, 'dist/app');
const target = join(out, 'Nobite');
const staging = join(out, 'staging');
rmSync(out, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
execFileSync('unzip', ['-q', resolve(zip), '-d', target]);

// Everything the app loads, and nothing else of the extension.
const parts = ['windows/main.js', 'windows/preload.js', 'windows/lib', 'windows/pages', 'extension/shared', 'extension/background/deep_scan.js', 'extension/popup/popup.css', 'extension/files/files.css',
  'extension/icons/icon32.png', 'extension/icons/icon48.png', 'extension/icons/icon128.png'];
for (const part of parts) cpSync(join(root, part), join(staging, part), { recursive: true });
writeFileSync(join(staging, 'package.json'), JSON.stringify({ ...manifest, main: 'windows/main.js' }, null, 2));
rmSync(join(target, 'resources/default_app.asar'));
await asar.createPackage(staging, join(target, 'resources/app.asar'));

// The interface is English only.
for (const name of readdirSync(join(target, 'locales'))) if (name !== 'en-US.pak') rmSync(join(target, 'locales', name));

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

// Switches in the program file: it may only run this app, and not act as plain Node.js.
await flipFuses(program, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
});

const setup = join(root, `dist/Nobite-Setup-${version}.exe`);
execFileSync('makensis', ['-V2', `-DVERSION=${version}`, `-DSOURCE=${target}`, `-DICON=${icon}`, `-DOUTPUT=${setup}`, join(root, 'windows/installer.nsi')], { stdio: 'inherit' });
console.log(`${setup}\n${(readFileSync(setup).length / 1e6).toFixed(0)} MB`);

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
