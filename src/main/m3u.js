// Playlists in the M3U format, as other players read and write them.
const path = require('path');

// [{ title, url }] -> text. Files below `dir` are written relative to it, so the folder can be moved.
function write(items, dir) {
  const place = (url) => { const rel = dir && path.isAbsolute(url) ? path.relative(dir, url) : ''; return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : url; };
  return ['#EXTM3U', ...items.flatMap((x) => [`#EXTINF:${Math.round(x.duration || -1)},${String(x.title || '').replace(/[\r\n]+/g, ' ')}`, place(x.url)]), ''].join('\r\n');
}

function read(text, dir) {
  const out = [];
  let title = '';
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (/^#EXTINF:/i.test(line)) title = line.slice(line.indexOf(',') + 1).trim();
    if (!line || line.startsWith('#')) continue;
    const address = /^[a-z][a-z0-9+.-]+:\/\//i.test(line);
    let url = line;
    if (/^file:\/\//i.test(line)) { try { url = require('url').fileURLToPath(line); } catch { title = ''; continue; } } else if (!address) url = path.resolve(dir, line);
    out.push({ title: title || path.basename(url).replace(/\.\w{2,4}$/, ''), url });
    title = '';
  }
  return out.slice(0, 5000);
}

module.exports = { read, write };
