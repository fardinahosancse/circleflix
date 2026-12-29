// Downloads the pinned mpv build into vendor/mpv (run by `npm install` and by CI).
// The archive must match the SHA-256 below, so a changed or tampered release never gets bundled.
const { createHash } = require('crypto');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const VERSION = 'v0.42.0';
const ASSET = `mpv-${VERSION}-x86_64-pc-windows-msvc.zip`;
const SHA256 = '8dd69cbab079086765fa5d873c09513b2834b85d146c1301718a757e8c0595ef';
const URL_ = `https://github.com/mpv-player/mpv/releases/download/${VERSION}/${ASSET}`;

const dir = path.join(__dirname, '..', 'vendor', 'mpv');
const stamp = path.join(dir, 'VERSION');

(async () => {
  if (process.platform !== 'win32') return console.log('mpv: skipped, install mpv from your package manager');
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === SHA256) return console.log(`mpv ${VERSION} already present`);
  const res = await fetch(URL_);
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${URL_}`);
  const data = Buffer.from(await res.arrayBuffer());
  const got = createHash('sha256').update(data).digest('hex');
  if (got !== SHA256) throw new Error(`mpv checksum mismatch\n expected ${SHA256}\n got      ${got}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const zip = path.join(dir, ASSET);
  fs.writeFileSync(zip, data);
  // Windows ships bsdtar, which reads zip files. The full path avoids picking up Git's GNU tar.
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', dir]);
  fs.rmSync(zip);
  fs.writeFileSync(stamp, SHA256);
  console.log(`mpv ${VERSION} ready in vendor/mpv`);
})().catch((e) => { console.error(e.message); process.exit(1); });
