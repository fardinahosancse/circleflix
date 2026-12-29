// LocalCast Share: lets paired phones on the home network browse LocalFlix and stream from this computer.
// The phone app shows the same pages as the desktop (served from here) and plays the original file with
// its own mpv, so nothing is converted. Off until the user switches it on in Settings.
//
// Rules: only private network addresses, only paired devices, only the calls in `api` below. A phone names
// library files by id and never sees or sends a path of this computer.
const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { SUB_EXT, VIDEO_EXT, cleanTitle } = require('./names');

const PORT = 8420;
const QUESTION = 'localcast-share?';
const MAX_BODY = 1024 * 1024;
const MAX_TRIES = 5;
const LOCK_MS = 60 * 1000;
const COOKIE = 'lfs';
const PAGES = path.join(__dirname, '..', 'renderer');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const VIDEO_TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska' };

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const plain = (a) => String(a || '').replace(/^::ffff:/, '');
const isPrivate = (address) => {
  const a = plain(address);
  return a === '::1' || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a) || /^f[cde]/i.test(a);
};
class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }

class Share {
  constructor({ store, library, providers, downloads, subtitles, integrations, info, notify, awake }) {
    Object.assign(this, { store, library, providers, downloads, subtitles, integrations, info, notify, awake });
    this.open = new Map(); // device id -> answers still being sent
    this.live = new Set(); // { device, res } waiting for updates
    this.streams = 0;
    this.failed = 0;
    this.lockedUntil = 0;
    this.newCode();
  }

  get data() { return this.store.data.share; }
  newCode() { this.code = String(crypto.randomInt(0, 1e6)).padStart(6, '0'); this.failed = 0; }

  /* ---------- on and off ---------- */
  async start(port = PORT) {
    if (this.server) return;
    if (!this.data.id) { this.data.id = crypto.randomUUID(); this.store.save(); }
    this.error = '';
    for (let p = port; ; p++) {
      const server = http.createServer((req, res) => this.answer(req, res));
      try {
        await new Promise((resolve, reject) => { server.once('error', reject); server.listen(p, '0.0.0.0', resolve); });
        this.server = server;
        break;
      } catch (e) {
        if (e.code !== 'EADDRINUSE' || p >= port + 5) { this.error = 'LocalCast Share could not start. Another program uses its network port.'; this.notify(); throw new Error(this.error); }
      }
    }
    this.port = this.server.address().port;
    this.finder = dgram.createSocket({ type: 'udp4', reuseAddr: true }); // phones ask the whole network "who is here?"
    this.finder.on('error', () => {}); // without it, the address can still be typed
    this.finder.on('message', (msg, from) => {
      if (String(msg) === QUESTION && isPrivate(from.address)) this.finder.send(JSON.stringify({ app: 'localcast-share', id: this.data.id, name: os.hostname(), port: this.port }), from.port, from.address);
    });
    this.finder.bind(PORT, '0.0.0.0');
    this.notify();
  }

  stop() {
    if (!this.server) return;
    this.finder.close();
    this.server.close();
    this.server.closeAllConnections();
    this.server = null;
    this.live.clear();
    this.newCode();
    this.notify();
  }

  addresses() {
    const virtual = /vethernet|wsl|docker|virtualbox|vmware|hyper-v|tailscale|zerotier|loopback/i;
    return Object.entries(os.networkInterfaces()).filter(([name]) => !virtual.test(name)).flatMap(([, l]) => l)
      .filter((a) => a.family === 'IPv4' && !a.internal && isPrivate(a.address) && !a.address.startsWith('169.254.')).map((a) => `${a.address}:${this.port}`);
  }

  status() {
    const on = Boolean(this.server);
    return {
      on, error: this.error || '', name: os.hostname(), code: on ? this.code : '', addresses: on ? this.addresses() : [],
      devices: Object.entries(this.data.devices).map(([id, d]) => ({ id, name: d.name, addedAt: d.addedAt, seenAt: d.seenAt, watching: [...(this.open.get(id) || [])].some((r) => r.isMedia) })),
    };
  }

  removeDevice(id) {
    if (!Object.hasOwn(this.data.devices, id)) return;
    delete this.data.devices[id];
    this.store.save();
    for (const res of this.open.get(id) || []) res.destroy();
    this.notify();
  }

  // Tells the phones that something changed on this computer.
  push(type, data) { for (const { res } of this.live) res.write(`data: ${JSON.stringify({ type, data })}\n\n`); }

  /* ---------- who is asking ---------- */
  device(req) {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})(?:;|$)`).exec(req.headers.cookie || '');
    if (!m) return null;
    const key = sha(m[1]);
    const hit = Object.entries(this.data.devices).find(([, d]) => d.key === key);
    if (!hit) return null;
    const [id, d] = hit;
    if (Date.now() - (d.seenAt || 0) > 60000) { d.seenAt = Date.now(); this.store.save(); }
    return { id, ...d, record: d };
  }

  pair({ code, name }) {
    if (Date.now() < this.lockedUntil) throw new Refused(429, 'Too many wrong codes. Wait a minute, then use the new code on your computer.');
    if (String(code || '').replace(/\D/g, '') !== this.code) {
      if (++this.failed >= MAX_TRIES) { this.lockedUntil = Date.now() + LOCK_MS; this.newCode(); this.notify(); }
      throw new Refused(403, 'Wrong code. Check it in LocalFlix on your computer.');
    }
    const token = crypto.randomBytes(32).toString('hex');
    const id = crypto.randomUUID();
    this.data.devices[id] = { name: String(name || 'Phone').replace(/[\x00-\x1f]/g, '').trim().slice(0, 60) || 'Phone', key: sha(token), profile: this.store.data.active, addedAt: Date.now(), seenAt: Date.now() };
    this.store.save();
    this.newCode(); // each code works once
    this.notify();
    return { token, id: this.data.id, name: os.hostname() };
  }

  /* ---------- addresses: this computer's <-> the phone's ---------- */
  // Library files are "/media/l/<id>" and pictures "/lf-img/…" for the phone.
  outward(value) {
    const text = JSON.stringify(value === undefined ? null : value);
    return text.replace(/"lf:\/\/(frame|art)\//g, '"/lf-img/$1/');
  }
  remoteUrl(url) { return path.isAbsolute(String(url)) && !/^https?:/i.test(url) ? `/media/l/${this.library.idOf(url)}` : url; }
  // What a phone's video address stands for: { url: as LocalFlix stores it, file: on this computer or '' }.
  source(address) {
    const local = /^\/media\/l\/([a-f0-9]{14})$/.exec(String(address));
    if (local) {
      const f = this.library.fileById(local[1]);
      if (!f) throw new Refused(404, 'This video is no longer in the library.');
      return { url: f, file: f };
    }
    const saved = Object.hasOwn(this.downloads.items(), address) && this.downloads.localPath(address);
    return saved ? { url: address, file: saved } : { url: this.providers.require().assertMediaUrl(address), file: '' };
  }

  /* ---------- the calls a phone may make ---------- */
  api(device) {
    const { library, providers, subtitles } = this;
    const store = this.store.forDevice(device.record);
    const key = (k) => { k = String(k || ''); if (!k || k.length > 2000 || k in Object.prototype) throw new Refused(400, 'Not a valid entry'); return k; };
    const inward = (v) => (typeof v === 'string' ? v.replace(/^\/lf-img\/(frame|art)\//, 'lf://$1/') : v);
    const entry = (e, idField) => {
      if (!e || typeof e !== 'object') throw new Refused(400, 'Not a valid entry');
      key(e[idField]);
      return Object.fromEntries(Object.entries(e).filter(([k, v]) => !(k in Object.prototype) && ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, inward(v)]));
    };
    return {
      'phone:leave': () => { setTimeout(() => this.removeDevice(device.id), 200); }, // after this answer is sent
      'app:info': () => ({ ...this.info, computer: os.hostname() }),
      'lib:list': () => library.list().map((p) => ({ ...p, items: p.items.map((i) => ({ ...i, url: `/media/l/${i.key}` })) })),
      'lib:status': () => { const s = library.status(); return { ...s, roots: s.roots.map((r) => ({ path: '', online: r.online })) }; },
      'prov:active': () => { const p = providers.active(); return p && p.info(); },
      'api:home': () => providers.require().home(),
      'api:categories': () => providers.require().categories(),
      'api:post': (id) => providers.require().post(id),
      'api:posts': (q) => providers.require().posts(q || {}),
      'ftp:roots': () => providers.require().ftpRoots(),
      'ftp:list': (url) => providers.require().ftpList(url),
      'ftp:poster': (name) => providers.require().ftpPoster(String(name)),
      'ftp:clean': (name) => cleanTitle(String(name)),
      'dl:list': () => this.downloads.list().filter((d) => d.status === 'done').map(({ file, ...d }) => d),
      'apps:list': () => this.integrations.list().map(({ id, name, group, enabled }) => ({ id, name, group, enabled })),
      'subs:search': (q, address) => { const s = this.source(address); return subtitles.search(subtitles.describe(q || {}, s.url, s.file)); },
      'subs:use': async (id, address) => { const s = await subtitles.download(String(id), this.source(address).url); return { left: s.left, lang: s.lang, title: s.title, url: this.savedUrl(s.file) }; },
      'subs:beside': (address) => this.subsFor(address),
      'ui:theme': (theme) => store.setPrefs({ theme: theme === 'light' ? 'light' : 'dark' }),
      'store:get': () => {
        const s = store.snapshot();
        const { online, autoSubs, hwdec, provider } = s.settings; // the rest concerns only the computer
        return { ...s, settings: { online, autoSubs, hwdec, provider }, history: Object.fromEntries(Object.entries(s.history).map(([k, h]) => [k, { ...h, url: this.remoteUrl(h.url) }])) };
      },
      'store:saveProfile': (p) => store.saveProfile(p || {}),
      'store:useProfile': (id) => store.useProfile(String(id)),
      'store:addWatch': (w) => { w = w || {}; const name = w.name ? key(w.name) : ''; store.addWatch({ ...w, name, cats: [].concat(w.cats || []).map(key), imageSm: inward(w.imageSm) }); },
      'store:upsertHistory': (e) => store.upsertHistory({ ...entry(e, 'key'), url: this.source(e.url).url }),
      'store:removeHistory': (keys) => store.removeHistory([].concat(keys).map(key)),
      'store:clearHistory': () => store.clearHistory(),
      'store:toggleList': (item) => store.toggleList(entry(item, 'id')),
      'store:setMarks': (k, marks) => store.setMarks(key(k), marks),
      'store:setPrefs': (p) => store.setPrefs(p || {}),
    };
  }

  /* ---------- subtitles that belong to a video ---------- */
  savedUrl(file) { return `/media/s/${path.basename(path.dirname(file))}/${encodeURIComponent(path.basename(file))}`; }
  beside(file) { // "Film.srt" and "Film.en.srt" next to "Film.mkv"
    const base = path.basename(file).replace(VIDEO_EXT, '').toLowerCase();
    try { return fs.readdirSync(path.dirname(file)).filter((n) => SUB_EXT.test(n) && (n.toLowerCase().startsWith(`${base}.`))); } catch { return []; }
  }
  async subsFor(address) {
    const s = this.source(address);
    const saved = (await this.subtitles.savedFor(s.url)).map((x) => ({ url: this.savedUrl(x.file), title: x.title, lang: x.lang, own: true }));
    const id = /^\/media\/l\/(\w+)$/.exec(address);
    if (id) return [...saved, ...this.beside(s.file).map((n) => ({ url: `/media/n/${id[1]}/${encodeURIComponent(n)}`, title: n, lang: (/\.([a-z]{2,3})\.\w+$/i.exec(n) || [])[1] || '', own: true }))];
    const p = this.providers.active();
    const server = s.file || !p ? [] : await p.siblingSubtitles(s.url).catch(() => []);
    return [...saved, ...server.map((x) => ({ url: x.url, title: x.name, name: x.name, lang: '', own: false }))];
  }

  /* ---------- requests ---------- */
  async answer(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    try { await this.route(req, res); } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message || 'Something went wrong' }));
    }
  }

  async route(req, res) {
    if (!isPrivate(req.socket.remoteAddress)) throw new Refused(403, 'Only devices on the home network can connect.');
    // A web page on the internet must not reach this server through a visitor's browser.
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!net.isIPv4(host) && host !== 'localhost') throw new Refused(403, 'Use the address shown in LocalFlix.');
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) throw new Refused(403, 'Not allowed from another page.');
    const url = new URL(req.url, `http://${req.headers.host}`);
    const parts = url.pathname.split('/').slice(1).map((x) => { try { return decodeURIComponent(x); } catch { throw new Refused(400, 'Not a valid address'); } });

    if (req.method === 'POST' && url.pathname === '/pair') return this.json(res, JSON.stringify(this.pair(await this.body(req))));
    const device = this.device(req);
    if (!device) {
      if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'Content-Type': TYPES['.html'] }); return res.end('<!doctype html><meta name="viewport" content="width=device-width"><title>LocalCast Share</title><body style="font:18px/1.5 system-ui;margin:15vh 8vw;background:#0b0c0e;color:#f4f3f1"><h1>LocalCast Share</h1><p>LocalFlix is running on this computer. Open the LocalCast Share app on your phone to connect.</p>'); }
      throw new Refused(401, 'This phone is not connected to LocalFlix any more.');
    }
    if (!this.open.has(device.id)) this.open.set(device.id, new Set());
    const mine = this.open.get(device.id);
    mine.add(res);
    res.on('close', () => mine.delete(res));

    if (req.method === 'POST' && parts[0] === 'api') {
      const args = await this.body(req);
      const calls = this.api(device);
      if (!Object.hasOwn(calls, parts[1]) || !Array.isArray(args)) throw new Refused(404, 'Not available on this device');
      return this.json(res, this.outward(await calls[parts[1]](...args)));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refused(405, 'Not allowed');
    if (url.pathname === '/hello') return this.json(res, JSON.stringify({ id: this.data.id, name: os.hostname() }));
    if (url.pathname === '/events') return this.listen(res, device);
    if (parts[0] === 'media') return this.media(req, res, parts, url);
    if (parts[0] === 'lf-img') return this.picture(res, parts, url);
    return this.page(res, parts.join('/') || 'index.html');
  }

  json(res, text) { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(text); }

  async body(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > MAX_BODY) throw new Refused(413, 'Too much data'); chunks.push(c); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') ?? {}; } catch { throw new Refused(400, 'Not valid data'); }
  }

  listen(res, device) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(':\n\n');
    const me = { device, res };
    const beat = setInterval(() => res.write(':\n\n'), 25000);
    this.live.add(me);
    res.on('close', () => { clearInterval(beat); this.live.delete(me); });
  }

  // The desktop's own pages. The two documents also get the phone parts.
  async page(res, name) {
    const file = path.join(PAGES, path.normalize(`/${name}`));
    const type = TYPES[path.extname(file)];
    if (!type) throw new Refused(404, 'Not found');
    let data;
    try { data = await fs.promises.readFile(file); } catch { throw new Refused(404, 'Not found'); }
    if (path.extname(file) === '.html') data = String(data).replace('</head>', '  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n  <link rel="stylesheet" href="phone.css">\n  <script src="phone.js"></script>\n</head>');
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(data);
  }

  async picture(res, [, kind, name], url) {
    if (kind === 'p') { const r = await this.fetch(url.searchParams.get('u'), {}); if (!/^image\/(?!svg)/.test(r.headers.get('content-type') || '')) throw new Refused(404, 'Not a picture'); return this.pass(res, r, { 'Cache-Control': 'private, max-age=86400' }); }
    let data;
    try { data = await fs.promises.readFile(kind === 'frame' ? await this.library.frame(name, true) : path.join(this.library.art, path.basename(name || ''))); } catch { throw new Refused(404, 'No picture'); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000' });
    return res.end(data);
  }

  async media(req, res, [, kind, a, b], url) {
    if (kind === 's') { // a subtitle downloaded earlier
      if (!/^[a-f0-9]{16}$/.test(a || '') || !SUB_EXT.test(b || '')) throw new Refused(404, 'Not found');
      return this.file(req, res, path.join(this.subtitles.dir, a, path.basename(b)));
    }
    if (kind === 'n') { // a subtitle next to the video
      const { file } = this.source(`/media/l/${a}`);
      const name = this.beside(file).find((n) => n === b);
      if (!name) throw new Refused(404, 'Not found');
      return this.file(req, res, path.join(path.dirname(file), name));
    }
    const s = this.source(kind === 'p' ? url.searchParams.get('u') : url.pathname);
    this.streaming(res);
    if (s.file) return this.file(req, res, s.file);
    const r = await this.fetch(s.url, req.headers.range ? { Range: req.headers.range } : {}, res);
    return this.pass(res, r);
  }

  // The computer must not fall asleep in the middle of a film.
  streaming(res) {
    res.isMedia = true;
    if (++this.streams === 1) this.awake(true);
    this.notify();
    res.on('close', () => { if (--this.streams === 0) this.awake(false); this.notify(); });
  }

  // From the provider's servers only; every redirect is checked too.
  async fetch(address, headers, res) {
    const provider = this.providers.require();
    const stop = new AbortController();
    if (res) res.on('close', () => stop.abort());
    let next = provider.assertMediaUrl(address);
    for (let hop = 0; hop < 5; hop++) {
      const r = await fetch(next, { headers, redirect: 'manual', signal: stop.signal }).catch(() => { throw new Refused(502, `${provider.name} is not responding`); });
      if (r.status < 300 || r.status > 399 || !r.headers.get('location')) {
        if (!r.ok) { if (r.body) r.body.cancel().catch(() => {}); throw new Refused(r.status === 404 || r.status === 416 ? r.status : 502, `${provider.name} answered ${r.status}`); }
        return r;
      }
      if (r.body) r.body.cancel().catch(() => {});
      next = provider.assertMediaUrl(new URL(r.headers.get('location'), next).href);
    }
    throw new Refused(502, 'Too many redirects');
  }
  async pass(res, r, extra = {}) {
    const headers = { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', ...extra };
    if (!r.headers.get('content-encoding')) for (const h of ['content-length', 'content-range', 'accept-ranges']) if (r.headers.get(h)) headers[h] = r.headers.get(h);
    res.writeHead(r.status, headers);
    if (res.req.method === 'HEAD') { res.end(); return; }
    await pipeline(Readable.fromWeb(r.body), res).catch(() => {}); // the phone closed the video or jumped
  }

  async file(req, res, file) {
    let st;
    try { st = await fs.promises.stat(file); } catch { throw new Refused(404, 'The file is not available right now. Its drive may not be connected.'); }
    let start = 0;
    let end = st.size - 1;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
    }
    const headers = { 'Content-Type': VIDEO_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': Math.max(0, end - start + 1), 'Accept-Ranges': 'bytes' };
    if (m) headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    res.writeHead(m ? 206 : 200, headers);
    if (req.method === 'HEAD' || !st.size) { res.end(); return; }
    await pipeline(fs.createReadStream(file, { start, end, highWaterMark: 1024 * 1024 }), res).catch(() => {});
  }
}

module.exports = { Share, isPrivate };
