// Reads the folder pages of file servers: h5ai, Apache, nginx, lighttpd and other plain link lists.
const { cleanTitle } = require('../names');

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(?:0?39|x27);/gi, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const plain = (html) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const UNIT = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };
const segment = (url) => { const s = url.pathname.replace(/\/$/, '').split('/').pop(); try { return decodeURIComponent(s); } catch { return s; } };
const entry = (kind, name, url, date, size) => ({ kind, name, ...cleanTitle(name), url, date, size });

// h5ai: a table with icon, name, date and size. Its folder links may lack the final slash.
function h5ai(html, base) {
  const items = [];
  for (const row of html.matchAll(/<tr>(.*?)<\/tr>/gs)) {
    const m = row[1].match(/alt="([^"]+)".*?href="([^"]+)">(.*?)<\/a>.*?fb-d">(.*?)<.*?fb-s">(.*?)</s);
    if (!m || m[1] === 'folder-parent') continue;
    const kb = parseInt(m[5], 10);
    items.push(entry(m[1] === 'folder' ? 'folder' : 'file', decode(m[3]), new URL(decode(m[2]), base).href, m[4].trim(), Number.isFinite(kb) ? kb * 1024 : 0));
  }
  return items;
}

// Everything else: links that lead exactly one level down, with the date and size in the text after them.
function links(html, base) {
  const dir = new URL('.', base);
  const found = new Map();
  for (const part of html.split(/<a\s/i).slice(1)) {
    const m = part.match(/^[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/i);
    if (!m) continue;
    let url;
    try { url = new URL(decode(m[1] ?? m[2] ?? m[3]), base); } catch { continue; }
    const rest = url.pathname.startsWith(dir.pathname) ? url.pathname.slice(dir.pathname.length) : '';
    if (url.origin !== dir.origin || url.search || url.hash || !rest || /\/./.test(rest)) continue;
    const after = plain(part.slice(part.search(/<\/a>/i) + 4));
    const date = (after.match(/\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?|\d{1,2}-[A-Z][a-z]{2}-\d{4}(?: \d{2}:\d{2})?/) || [''])[0];
    const s = after.replace(date, '').match(/^\D{0,3}(?::\d\d)?\s*([\d.]+)\s*([KMGT])?i?B?\b/i);
    const folder = rest.endsWith('/');
    if (!found.has(url.href)) found.set(url.href, entry(folder ? 'folder' : 'file', segment(url), url.href, date, !folder && s ? Math.round(Number(s[1]) * (UNIT[(s[2] || '').toUpperCase()] || 1)) || 0 : 0));
  }
  return [...found.values()];
}

module.exports = (html, base) => { const table = h5ai(html, base); return table.length ? table : links(html, base); };
