#!/usr/bin/env node
/*
 * Restore binary assets (fonts + icon) from their .b64 text copies.
 *
 * The upload path used to publish this repository accepts UTF-8 text
 * files only, so the .ttf fonts and assets/icon.png are stored as
 * Base64 text next to their original locations (e.g. icon.png.b64).
 * This script decodes any missing asset back to its original file.
 * It runs automatically before `npm start`, `npm test` and
 * `npm run dist` (see the pre* scripts in package.json), and the
 * Windows .bat files do the same thing with PowerShell/certutil
 * before Node is even available. No dependencies.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const assetDirs = [
  path.join(root, 'assets'),
  path.join(root, 'src', 'renderer', 'fonts'),
];

let restored = 0;
for (const dir of assetDirs) {
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.b64')) continue;
    const target = path.join(dir, name.slice(0, -'.b64'.length));
    if (fs.existsSync(target)) continue;
    const b64 = fs.readFileSync(path.join(dir, name), 'utf8');
    fs.writeFileSync(target, Buffer.from(b64, 'base64'));
    console.log('Restored ' + path.relative(root, target));
    restored += 1;
  }
}
if (restored === 0) console.log('Assets already restored (fonts + icon present).');
