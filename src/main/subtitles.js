// Subtitle integrations the user connects in Settings with their own account: OpenSubtitles and SubDL.
// One search asks every connected service at the same time.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createHash } = require('crypto');
const { SUB_EXT, cleanTitle, parsePath } = require('./names');

const digits = (imdb) => String(imdb || '').replace(/^tt0*/, '');
const isEpisode = (q) => q.season != null && q.episode != null;

async function call(url, options, explain) {
  let res;
  try { res = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) }); } catch { throw new Error('No answer. Check your internet connection.'); }
  if (res.ok) return res;
  let body = {};
  try { body = await res.json(); } catch { /* not JSON */ }
  throw new Error(explain(res.status, body));
}

/* ---------- OpenSubtitles.com ---------- */
const OS = 'https://api.opensubtitles.com/api/v1';
const osError = (status, b) => {
  const said = b.message || (b.errors && b.errors.join(', ')) || '';
  if (status === 401) return 'Wrong username or password.';
  if (status === 403) return 'This API key was not accepted.';
  if (status === 406) return `Daily download limit reached.${b.reset_time ? ` Resets in ${b.reset_time}.` : ''}`;
  if (status === 429) return 'Too many requests. Wait a moment and try again.';
  return said || `OpenSubtitles answered ${status}.`;
};
const osCodes = { pt: 'pt-pt,pt-br', zh: 'zh-cn,zh-tw' };

function openSubtitles(userAgent) {
  let session = null; // { user, token, base, at }: tokens last 24 hours
  const headers = (c, extra) => ({ 'Api-Key': c.key, 'User-Agent': userAgent, Accept: 'application/json', ...extra });
  async function login(c) {
    if (!c.username) return null;
    if (session && session.user === c.username && Date.now() - session.at < 20 * 3600e3) return session;
    const res = await call(`${OS}/login`, { method: 'POST', headers: headers(c, { 'Content-Type': 'application/json' }), body: JSON.stringify({ username: c.username, password: c.password }) }, osError);
    const d = await res.json();
    const host = /^[a-z0-9.-]+\.opensubtitles\.com$/i.test(d.base_url || '') ? `https://${d.base_url}/api/v1` : OS;
    session = { user: c.username, token: d.token, base: host, at: Date.now() };
    return session;
  }
  // The API redirects unless parameters are sorted and lower case.
  const query = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v).toLowerCase()]).sort(([a], [b]) => (a < b ? -1 : 1)));

  return {
    id: 'opensubtitles', name: 'OpenSubtitles', site: 'https://www.opensubtitles.com/consumers',
    description: 'The largest subtitle catalog. Matches the exact video file when possible.',
    group: 'subtitles', fields: ['key', 'username', 'password'],
    check: (c) => (!c.key ? 'Enter an API key.' : c.username && !c.password ? 'Enter the password for this account, or leave the username empty.' : ''),
    async verify(c) {
      session = null;
      await call(`${OS}/subtitles?${query({ imdb_id: 1375666, languages: 'en' })}`, { headers: headers(c) }, osError);
      await login(c);
    },
    async search(c, q) {
      const id = digits(q.imdb);
      const what = id ? (isEpisode(q) ? { parent_imdb_id: id } : { imdb_id: id }) : { query: q.title, year: isEpisode(q) ? '' : q.year, type: isEpisode(q) ? 'episode' : 'movie' };
      const res = await call(`${OS}/subtitles?${query({ ...what, season_number: isEpisode(q) ? q.season : '', episode_number: isEpisode(q) ? q.episode : '', languages: osCodes[q.lang] || q.lang, moviehash: q.hash })}`, { headers: headers(c) }, osError);
      const { data = [] } = await res.json();
      return data.map((x) => x.attributes).filter((a) => a && a.files && a.files.length).map((a) => ({
        name: a.release || a.files[0].file_name || q.title, lang: String(a.language || '').toLowerCase(), hi: Boolean(a.hearing_impaired), forced: Boolean(a.foreign_parts_only),
        ai: Boolean(a.ai_translated || a.machine_translated), downloads: a.download_count || 0, exact: Boolean(a.moviehash_match), get: { file: a.files[0].file_id },
      }));
    },
    async download(c, get) {
      const s = await login(c);
      const res = await call(`${s ? s.base : OS}/download`, { method: 'POST', headers: headers(c, { 'Content-Type': 'application/json', ...(s ? { Authorization: `Bearer ${s.token}` } : {}) }), body: JSON.stringify({ file_id: get.file }) }, osError);
      const d = await res.json();
      if (!/^https:\/\//.test(d.link || '')) throw new Error(d.message || 'OpenSubtitles sent no download link.');
      const file = await call(d.link, { headers: { 'User-Agent': userAgent } }, osError);
      return { data: Buffer.from(await file.arrayBuffer()), name: d.file_name || 'subtitle.srt', left: d.remaining };
    },
  };
}

/* ---------- SubDL ---------- */
const SUBDL = 'https://api.subdl.com/api/v1/subtitles';
const subdlError = (status, b) => {
  if (status === 403 || status === 401) return 'This API key was not accepted.';
  if (status === 402) return b.message || 'This needs a paid SubDL plan.';
  if (status === 429) return /limit_exceeded|daily/.test(b.error || '') ? 'Daily limit reached for this API key.' : 'Too many requests. Wait a moment and try again.';
  return b.message || `SubDL answered ${status}.`;
};

function subdl(userAgent) {
  const headers = { 'User-Agent': userAgent, Accept: 'application/json' };
  async function ask(c, params) {
    const q = new URLSearchParams(Object.entries({ ...params, api_key: c.key }).filter(([, v]) => v != null && v !== ''));
    const d = await (await call(`${SUBDL}?${q}`, { headers }, subdlError)).json();
    if (d.status === false && !/can.t find/i.test(d.error || d.message || '')) throw new Error(d.message || d.error || 'SubDL could not search.');
    return d.subtitles || [];
  }
  return {
    id: 'subdl', name: 'SubDL', site: 'https://subdl.com/panel/api',
    description: 'Community subtitles in many languages, often quick with new releases.',
    group: 'subtitles', fields: ['key'],
    check: (c) => (c.key ? '' : 'Enter an API key.'),
    async verify(c) { await ask(c, { film_name: 'Inception', type: 'movie', languages: 'EN' }); },
    async search(c, q) {
      const base = { type: isEpisode(q) ? 'tv' : 'movie', languages: (q.lang || '').toUpperCase(), subs_per_page: 30, unpack: 1, ...(isEpisode(q) ? { season_number: q.season, episode_number: q.episode } : {}) };
      // SubDL refuses quotes, slashes and brackets in names.
      const list = await ask(c, q.imdb ? { ...base, imdb_id: q.imdb } : { ...base, film_name: q.title.replace(/[<>{}[\]'"`´’;\\/]/g, ' ').replace(/\s+/g, ' ').trim(), year: isEpisode(q) ? '' : q.year });
      return list.filter((x) => x.url).map((x) => {
        // A season pack lists its files; take the wanted episode straight away.
        const one = isEpisode(q) && (x.unpack_files || []).find((f) => Number(f.episode) === q.episode && (f.season == null || Number(f.season) === q.season));
        return {
          name: x.release_name || (x.releases || [])[0] || x.name, lang: String(x.language || x.lang || '').toLowerCase().replace('br_pt', 'pt-br').replace('zh_bg', 'zh-tw'),
          hi: Boolean(x.hi), forced: false, ai: Boolean(x.ai_translated), downloads: 0, exact: false, get: { url: one ? one.url : x.url, season: q.season, episode: q.episode },
        };
      });
    },
    async download(c, get) {
      const url = new URL(get.url, 'https://dl.subdl.com');
      if (url.protocol !== 'https:' || !/(^|\.)subdl\.com$/i.test(url.hostname)) throw new Error('SubDL sent an unexpected download address.');
      if (!url.searchParams.has('api_key')) url.searchParams.set('api_key', c.key);
      const data = Buffer.from(await (await call(url, { headers: { 'User-Agent': userAgent } }, subdlError)).arrayBuffer());
      if (data.readUInt32LE(0) !== 0x04034b50) return { data, name: SUB_EXT.test(url.pathname) ? path.basename(url.pathname) : 'subtitle.srt' };
      const files = unzip(data).filter((f) => SUB_EXT.test(f.name));
      const tag = get.episode != null && new RegExp(`(?:e|x|ep|episode)[\\s._-]*0*${get.episode}(?!\\d)`, 'i');
      const file = (tag && files.find((f) => tag.test(f.name))) || (tag && files.length > 1 ? null : files[0]);
      if (!file) throw new Error('This download has no subtitle for this video.');
      return { data: file.read(), name: file.name };
    },
  };
}

// Just enough of the zip format for subtitle archives: the central directory, stored or deflated files.
const MAX_FILE = 20e6;
function unzip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('The downloaded archive is damaged.');
  const out = [];
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; n--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), at = buf.readUInt32LE(p + 42), nameLen = buf.readUInt16LE(p + 28);
    const name = path.posix.basename(buf.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/'));
    out.push({
      name,
      read() {
        const from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
        const raw = buf.subarray(from, from + size);
        return method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: MAX_FILE });
      },
    });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

// OpenSubtitles' file fingerprint: size plus the 64-bit sums of the first and last 64 KB.
async function movieHash(file) {
  const CHUNK = 65536;
  const fh = await fs.promises.open(file);
  try {
    const { size } = await fh.stat();
    if (size < CHUNK * 2) return '';
    let sum = BigInt(size);
    for (const at of [0, size - CHUNK]) {
      const { buffer } = await fh.read(Buffer.alloc(CHUNK), 0, CHUNK, at);
      for (let i = 0; i < CHUNK; i += 8) sum += buffer.readBigUInt64LE(i);
    }
    return BigInt.asUintN(64, sum).toString(16).padStart(16, '0');
  } finally { await fh.close(); }
}

class Subtitles {
  constructor(integrations, dir) {
    Object.assign(this, { integrations, dir });
    this.found = new Map(); // result id -> what is needed to download it
  }

  // What to search for, from what is known about the video or what the viewer typed.
  describe(q, url, file) {
    let release = String(url || '').split(/[\\/]/).pop();
    try { release = decodeURIComponent(release); } catch { /* a plain name with a % in it */ }
    // Typed text may name an episode: "Dark S01E02".
    const typed = q.text ? parsePath([String(q.text)]) : null;
    const named = typed || cleanTitle(q.title);
    return { ...q, ...(typed ? { imdb: '', season: typed.season, episode: typed.episode } : {}), title: named.title || q.title, year: named.year || q.year, file, release };
  }

  // Resolves one group per connected service. One service failing does not hide the other's results.
  async search(q) {
    q = {
      title: String(q.title || '').trim().slice(0, 200), year: String(q.year || ''), imdb: /^tt\d+$/.test(q.imdb || '') ? q.imdb : '', lang: /^[a-z]{2}$/.test(q.lang || '') ? q.lang : '',
      season: Number.isInteger(q.season) ? q.season : null, episode: Number.isInteger(q.episode) ? q.episode : null, file: q.file, release: String(q.release || ''),
    };
    if (!q.title && !q.imdb) throw new Error('Enter a title to search for.');
    if (q.file) q.hash = await movieHash(q.file).catch(() => '');
    this.found.clear();
    const want = new Set((q.release.toLowerCase().match(/[a-z0-9]+/g) || []));
    const likeness = (name) => (String(name).toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => want.has(w)).length;
    return Promise.all(this.integrations.active('subtitles').map(async (s) => {
      try {
        const c = this.integrations.credentials(s.id);
        if (!c) throw new Error('The saved key cannot be read on this computer. Connect it again in Settings.');
        const list = await s.search(c, q);
        // Best first: exact file, then the release name closest to this video, then popularity.
        list.sort((a, b) => b.exact - a.exact || likeness(b.name) - likeness(a.name) || a.ai - b.ai || b.downloads - a.downloads);
        return { id: s.id, name: s.name, items: list.slice(0, 60).map(({ get, ...x }, i) => { const id = `${s.id}:${i}`; this.found.set(id, { service: s, get, lang: x.lang, name: x.name }); return { id, ...x }; }) };
      } catch (e) { return { id: s.id, name: s.name, items: [], error: e.message }; }
    }));
  }

  folder(url) { return path.join(this.dir, createHash('sha1').update(String(url).toLowerCase()).digest('hex').slice(0, 16)); }

  // Saves the subtitle for this video, so it is there next time without internet.
  async download(id, url) {
    const hit = this.found.get(id);
    if (!hit) throw new Error('Search again, this list is out of date.');
    const { data, name, left } = await hit.service.download(this.integrations.credentials(hit.service.id), hit.get);
    if (!data.length || data.length > MAX_FILE) throw new Error('The subtitle file is empty or damaged.');
    const dir = this.folder(url);
    const ext = (SUB_EXT.exec(name) || ['.srt'])[0].toLowerCase();
    const label = `${hit.service.name} - ${hit.name}`.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').slice(0, 110).trim();
    const file = path.join(dir, `${label}.${(hit.lang || 'und').slice(0, 5)}${ext}`);
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(file, data);
    return { file, left, lang: hit.lang, title: label };
  }

  // Subtitles downloaded earlier for this video, newest first.
  async savedFor(url) {
    const dir = this.folder(url);
    const names = await fs.promises.readdir(dir).catch(() => []);
    const list = await Promise.all(names.filter((n) => SUB_EXT.test(n)).map(async (n) => ({ file: path.join(dir, n), at: (await fs.promises.stat(path.join(dir, n))).mtimeMs, lang: (/\.([a-z-]{2,5})\.\w+$/.exec(n) || [])[1] || '', title: n.replace(/\.[a-z-]{2,5}\.\w+$/, '') })));
    return list.sort((a, b) => b.at - a.at);
  }
}

module.exports = { Subtitles, openSubtitles, subdl, unzip, movieHash };
