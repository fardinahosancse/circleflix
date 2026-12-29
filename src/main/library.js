// The offline library: watches the folders and files the user added, groups videos into movies and
// series, and fills in artwork in the background. Index: library.json, images: artwork/.
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { parsePath, norm, VIDEO_EXT } = require('./names');
const metadata = require('./metadata');
const { grab } = require('./mpv');

const SKIP_DIR = /^(\$.*|\..*|node_modules|system volume information|appdata|windows|program files.*|featurettes?|trailers?|samples?|extras)$/i;
const RETRY_MS = 14 * 24 * 3600 * 1000; // a title no catalog knew is looked up again after two weeks
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 14);
const fileId = (p) => hash(process.platform === 'win32' ? p.toLowerCase() : p);

// Runs jobs a few at a time; urgent ones (an image on screen) jump the queue.
class Queue {
  constructor(max) { this.max = max; this.jobs = []; this.active = 0; }
  add(fn, urgent = false) {
    return new Promise((resolve, reject) => {
      this.jobs[urgent ? 'unshift' : 'push'](() => fn().then(resolve, reject));
      this.pump();
    });
  }
  pump() {
    while (this.active < this.max && this.jobs.length) {
      this.active++;
      this.jobs.shift()().finally(() => { this.active--; this.pump(); });
    }
  }
}

class Library {
  constructor(dir, { onlineArt, tmdb, notify }) {
    this.file = path.join(dir, 'library.json');
    this.art = path.join(dir, 'artwork');
    this.onlineArt = onlineArt; // () => boolean
    this.tmdb = tmdb; // () => a lookup function, or null when TMDB is not connected
    this.notify = notify;
    fs.mkdirSync(this.art, { recursive: true });
    this.data = { roots: [], files: {}, titles: {}, skip: [] };
    try { this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { /* first run: the index can always be rebuilt */ }
    this.frames = new Queue(2);
    this.lookups = new Queue(3);
    this.grabbing = new Map();
    this.watchers = new Map();
    this.pending = 0;
    this.scanning = null;
    this.watch();
  }

  /* ---------- persistence ---------- */
  changed() {
    this.groups = null;
    if (this.closed) return; // work that was still running when the app closed
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 1500);
    if (!this.noteTimer) this.noteTimer = setTimeout(() => { this.noteTimer = null; this.notify(this.status()); }, 700);
  }
  flush() {
    clearTimeout(this.saveTimer);
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  status() {
    return {
      roots: this.data.roots.map((r) => ({ path: r, online: fs.existsSync(r) })), files: Object.keys(this.data.files).length,
      skip: this.data.skip, duplicates: this.duplicates().length, scanning: Boolean(this.scanning), pending: this.pending, hidden: Object.values(this.data.titles).filter((t) => t.hidden).length,
    };
  }

  /* ---------- roots ---------- */
  add(paths) {
    for (const p of paths) {
      const full = path.resolve(p);
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      if (!st.isDirectory() && !VIDEO_EXT.test(full)) continue;
      if (!this.data.roots.some((r) => fileId(r) === fileId(full))) this.data.roots.push(full);
    }
    this.watch();
    this.changed();
    return this.scan();
  }

  remove(root) {
    this.data.roots = this.data.roots.filter((r) => r !== root);
    for (const f of Object.values(this.data.files)) if (!this.rootOf(f.path)) delete this.data.files[f.id];
    this.watch();
    this.changed();
  }

  // Folders inside the library whose videos are left out.
  setSkipped(dir, skip) {
    const full = path.resolve(String(dir));
    if (skip && !this.rootOf(full)) throw new Error('Choose a folder inside one of your library folders.');
    if (skip && this.data.roots.some((r) => fileId(r) === fileId(full))) throw new Error('This is a library folder. Remove it from the list instead.');
    this.data.skip = this.data.skip.filter((d) => fileId(d) !== fileId(full));
    if (skip) this.data.skip.push(full);
    this.changed();
    return this.scan();
  }

  rootOf(file) {
    const low = file.toLowerCase();
    return this.data.roots.filter((r) => low === r.toLowerCase() || low.startsWith(r.toLowerCase().replace(/[\\/]+$/, '') + path.sep))
      .sort((a, b) => b.length - a.length)[0];
  }

  watch() {
    for (const [r, w] of this.watchers) if (!this.data.roots.includes(r)) { w.close(); this.watchers.delete(r); }
    for (const r of this.data.roots) {
      if (this.watchers.has(r) || !fs.existsSync(r)) continue;
      try {
        const w = fs.watch(r, { recursive: true }, () => { clearTimeout(this.watchTimer); this.watchTimer = setTimeout(() => this.scan(), 4000); });
        w.on('error', () => { w.close(); this.watchers.delete(r); }); // drive unplugged
        this.watchers.set(r, w);
      } catch { /* network shares may not support watching; "Rescan" still works */ }
    }
  }

  /* ---------- scanning ---------- */
  scan() {
    if (this.scanning) { this.again = true; return this.scanning; }
    this.scanning = this.walkAll().catch((e) => console.error('[library]', e)).finally(() => {
      this.scanning = null;
      this.changed();
      if (this.again) { this.again = false; this.scan(); } else this.enrich();
    });
    this.changed();
    return this.scanning;
  }

  async walkAll() {
    const seen = new Set();
    for (const root of [...this.data.roots]) {
      let st;
      try { st = await fs.promises.stat(root); } catch {
        // Drive not connected: keep what is known about it instead of forgetting the titles.
        for (const f of Object.values(this.data.files)) if (this.rootOf(f.path) === root) seen.add(f.id);
        continue;
      }
      if (st.isDirectory()) await this.walk(root, seen, 0); else this.see(root, st, seen);
    }
    for (const id of Object.keys(this.data.files)) if (!seen.has(id)) delete this.data.files[id];
  }

  async walk(dir, seen, depth) {
    if (depth > 12) return;
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch {
      const low = dir.toLowerCase() + path.sep; // unreadable right now: keep its known files
      for (const f of Object.values(this.data.files)) if (f.path.toLowerCase().startsWith(low)) seen.add(f.id);
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIR.test(e.name) && !this.data.skip.some((d) => fileId(d) === fileId(full))) await this.walk(full, seen, depth + 1); }
      else if (e.isFile() && VIDEO_EXT.test(e.name)) {
        try { this.see(full, await fs.promises.stat(full), seen); } catch { /* vanished while scanning */ }
      }
    }
  }

  see(full, st, seen) {
    if (/\.ts$/i.test(full) && st.size < 5e6) return; // TypeScript source, not a transport stream
    if (/\bsample\b/i.test(path.basename(full)) && st.size < 150e6) return;
    const id = fileId(full);
    seen.add(id);
    const old = this.data.files[id];
    if (old && old.size === st.size && old.mtime === st.mtimeMs) return;
    // OneDrive and similar report no allocated blocks for online-only files. Reading them would
    // download the whole video, so they are listed without a preview.
    this.data.files[id] = { id, path: full, size: st.size, mtime: st.mtimeMs, added: old ? old.added : Date.now(), cloud: st.size > 0 && st.blocks === 0 };
    if (old) fs.rmSync(this.framePath(id), { force: true });
    this.changed();
  }

  /* ---------- grouping ---------- */
  build() {
    if (this.groups) return this.groups;
    const groups = new Map();
    for (const f of Object.values(this.data.files)) {
      const root = this.rootOf(f.path);
      if (!root) continue;
      // The added folder's own name counts too: people add "Dark (2017)" directly.
      const rel = path.relative(path.dirname(root), f.path).split(path.sep);
      const p = parsePath(rel);
      const id = `local:${hash(p.kind === 'series' ? `s|${norm(p.title)}` : `m|${norm(p.title)}|${p.year}`)}`;
      let g = groups.get(id);
      if (!g) groups.set(id, g = { id, kind: p.kind, title: p.title, year: p.year, files: [] });
      if (!g.year) g.year = p.year;
      g.files.push({ f, p });
    }
    for (const g of groups.values()) g.files.sort((a, b) => (a.p.season || 0) - (b.p.season || 0) || (a.p.episode || 0) - (b.p.episode || 0) || a.f.path.localeCompare(b.f.path, undefined, { numeric: true }));
    this.groups = groups;
    return groups;
  }

  // The same film or episode more than once: [{ id, name, files: [{ path, size, width, height, online }] }].
  duplicates() {
    const out = [];
    for (const g of this.build().values()) {
      const same = new Map();
      for (const x of g.files) {
        const part = /\b(?:cd|dis[ck]|part|pt)[\s._-]*(\d{1,2})\b/i.exec(path.basename(x.f.path)); // a film in two files is no duplicate
        const k = `${x.p.season ?? ''}:${x.p.episode ?? ''}:${part ? part[1] : ''}`;
        same.set(k, [...(same.get(k) || []), x]);
      }
      const t = this.data.titles[g.id] || {};
      if (t.hidden) continue;
      const name = (t.fix || {}).title || (t.meta || {}).name || g.title;
      for (const list of same.values()) if (list.length > 1) {
        const { season, episode } = list[0].p;
        out.push({ id: g.id, name: g.kind === 'series' ? `${name} S${season} E${episode}` : name, files: list.map(({ f }) => ({ path: f.path, size: f.size, width: f.width || 0, height: f.height || 0 })).sort((a, b) => b.height - a.height || b.size - a.size) });
      }
    }
    return out;
  }

  title(id) { return this.data.titles[id] || (this.data.titles[id] = {}); }

  idOf(file) { return fileId(file); }
  fileById(id) { return Object.hasOwn(this.data.files, id) ? this.data.files[id].path : ''; }

  // Same shape as a provider title, so cards, details, history and the player treat both alike.
  toPost(g) {
    const t = this.data.titles[g.id] || {};
    const m = t.meta || {};
    const fix = t.fix || {};
    const own = t.own || {}; // details the user wrote
    const first = g.files[0].f;
    const name = own.name || fix.title || m.name || g.title;
    const frame = first.cloud || first.bad ? '' : `lf://frame/${first.id}?${Math.round(first.mtime)}`;
    const art = (file) => (file ? `lf://art/${file}` : '');
    const series = g.kind === 'series';
    const height = Math.max(...g.files.map((x) => (x.f.width > 3000 ? 2160 : x.f.width > 1800 ? 1080 : x.f.width > 1200 ? 720 : x.f.height || 0)));
    const items = g.files.map(({ f, p }, i) => {
      const ep = series && m.episodes ? m.episodes[`${p.season}:${p.episode}`] : null;
      return {
        key: f.id, season: series ? p.season - 1 : 0, episode: series ? p.episode - 1 : i,
        seasonName: series ? (p.season === 0 ? 'Specials' : `Season ${p.season}`) : '',
        title: series ? (ep && ep.name) || p.epTitle || `Episode ${p.episode}` : g.files.length > 1 ? path.basename(f.path) : name,
        overview: (ep && ep.overview) || '', url: f.path, size: f.size, duration: f.duration || 0, width: f.width || 0, height: f.height || 0,
        thumb: f.cloud || f.bad ? '' : `lf://frame/${f.id}?${Math.round(f.mtime)}`, missing: !this.isOnline(f.path),
      };
    });
    return {
      id: g.id, local: true, type: series ? 'series' : 'singleVideo', name, title: name, year: own.year || fix.year || m.year || g.year, edited: Boolean(t.own),
      image: art(t.poster) || frame, imageSm: art(t.poster) || frame, noPoster: !t.poster, backdrop: art(t.backdrop) || frame, logo: fix.title || own.name ? '' : art(t.logo),
      imdb: m.imdb || '', metaData: own.description || m.description || '', genres: own.genres || m.genres || [], rating: m.rating || '', cast: m.cast || [], director: m.director || [],
      watchTime: series ? m.runtime || '' : first.duration ? `${Math.round(first.duration / 60)} min` : m.runtime || '',
      quality: height >= 2160 ? '4K' : height ? `${height}p` : g.files[0].p.quality, addedAt: Math.max(...g.files.map((x) => x.f.added)),
      missing: items.every((x) => x.missing), parsed: { title: g.title, year: g.year }, items,
    };
  }

  isOnline(file) {
    const root = this.rootOf(file);
    return this.watchers.has(root) || fs.existsSync(root);
  }

  list() {
    return [...this.build().values()].filter((g) => !(this.data.titles[g.id] || {}).hidden).map((g) => this.toPost(g));
  }

  /* ---------- background work: frames + artwork ---------- */
  track(p) {
    this.pending++;
    return p.catch(() => {}).finally(() => { this.pending--; this.changed(); });
  }

  enrich() {
    for (const f of Object.values(this.data.files)) if (!f.probed && !f.cloud) this.track(this.frame(f.id));
    for (const g of this.build().values()) {
      const t = this.data.titles[g.id] || {};
      if (t.hidden || (t.poster && !t.stale) || (t.tried && Date.now() - t.tried < RETRY_MS)) continue;
      this.track(this.lookups.add(() => this.fetchArt(g)));
    }
  }

  framePath(id) { return path.join(this.art, `frame-${id}.jpg`); }

  // A still from the video itself: the fallback artwork, and the picture on episode cards.
  frame(id, urgent = false) {
    const f = this.data.files[id];
    if (!f || f.cloud) return Promise.reject(new Error('No preview'));
    const out = this.framePath(id);
    if (f.probed && fs.existsSync(out)) return Promise.resolve(out);
    if (!this.grabbing.has(id)) {
      this.grabbing.set(id, this.frames.add(async () => {
        try {
          const { frame, ...info } = await grab(f.path, out);
          Object.assign(f, info, { probed: true, bad: !frame });
          if (!frame) throw new Error('No picture');
          return out;
        } catch (e) { if (fs.existsSync(f.path)) Object.assign(f, { probed: true, bad: true }); throw e; } finally { this.grabbing.delete(id); this.changed(); }
      }, urgent));
    }
    return this.grabbing.get(id);
  }

  async saveImage(id, kind, buf) {
    const t = this.title(id);
    const name = `${id.slice(6)}-${kind}-${hash(buf)}.img`; // content hash: a new picture gets a new address
    await fs.promises.writeFile(path.join(this.art, name), buf);
    if (t[kind] && t[kind] !== name) fs.promises.rm(path.join(this.art, t[kind]), { force: true }).catch(() => {});
    t[kind] = name;
  }

  // Artwork the user keeps next to the video wins over anything from the internet.
  async sidecarPoster(g) {
    const file = g.files[0].f.path;
    const dir = path.dirname(file);
    const base = path.basename(file).replace(VIDEO_EXT, '');
    const names = [`${base}-poster`, base];
    const others = [...this.build().values()].some((o) => o !== g && o.files.some((x) => path.dirname(x.f.path) === dir));
    const dirs = [dir];
    if (!others) names.push('poster', 'folder', 'cover');
    if (g.kind === 'series' && this.data.roots.some((r) => path.dirname(dir).toLowerCase().startsWith(r.toLowerCase()) && path.dirname(dir) !== r)) dirs.push(path.dirname(dir));
    for (const d of dirs) for (const n of names) for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
      try { return await fs.promises.readFile(path.join(d, n + ext)); } catch { /* next candidate */ }
    }
    return null;
  }

  // Is at least one video of this title on a disk that is connected right now?
  available(g) { return g.files.some((x) => fs.existsSync(x.f.path)); }

  // TMDB and the other catalogs are only asked about videos of the library that are really there.
  async fetchArt(g) {
    if (!this.available(g)) return;
    const t = this.title(g.id);
    const own = await this.sidecarPoster(g);
    if (own) await this.saveImage(g.id, 'poster', own);
    if (!this.onlineArt()) return;
    const tmdb = this.tmdb();
    const { title, year } = { ...{ title: g.title, year: g.year }, ...(t.fix || {}) };
    const hit = await metadata.lookup(g.kind, title, year, tmdb && ((kind, name, y) => tmdb(kind, name, y, g.files.map((x) => x.p.season)))); // throws when offline: `tried` stays unset, so the next start retries
    t.tried = Date.now();
    delete t.stale;
    if (!hit) return;
    const { posterUrl, backdropUrl, logoUrl, ...meta } = hit;
    t.meta = meta;
    this.changed();
    await Promise.all([
      own || t.ownPoster ? null : metadata.image(posterUrl).then((b) => b && this.saveImage(g.id, 'poster', b)),
      metadata.image(backdropUrl).then((b) => b && this.saveImage(g.id, 'backdrop', b)).catch(() => {}),
      metadata.image(logoUrl).then((b) => b && this.saveImage(g.id, 'logo', b)).catch(() => {}),
    ]);
  }

  /* ---------- user corrections ---------- */
  async fix(id, { title, year }) {
    const g = this.build().get(id);
    if (!g) throw new Error('This title is no longer in the library');
    const t = this.title(id);
    title = String(title || '').trim().slice(0, 200);
    year = (String(year || '').match(/^(19|20)\d{2}$/) || [''])[0];
    if (!title) throw new Error('Title is required');
    if (!this.available(g)) throw new Error('This video is not available right now. Connect its drive and try again.');
    for (const k of ['poster', 'backdrop', 'logo']) {
      if (k === 'poster' && t.ownPoster) continue;
      if (t[k]) fs.promises.rm(path.join(this.art, t[k]), { force: true }).catch(() => {});
      delete t[k];
    }
    delete t.meta; delete t.tried;
    t.fix = { title, year };
    this.changed();
    await this.fetchArt(g);
    this.changed();
    return Boolean(t.meta);
  }

  // Details written by the user win over every catalog. Without `own` they are removed again.
  edit(id, own) {
    if (!this.build().has(id)) throw new Error('This title is no longer in the library');
    const t = this.title(id);
    if (!own) delete t.own;
    else {
      const name = String(own.name || '').trim().slice(0, 200);
      if (!name) throw new Error('Title is required');
      t.own = {
        name, year: (String(own.year || '').match(/^(19|20)\d{2}$/) || [''])[0], description: String(own.description || '').trim().slice(0, 4000),
        genres: [].concat(own.genres || []).map((g) => String(g).trim().slice(0, 40)).filter(Boolean).slice(0, 12),
      };
    }
    this.changed();
  }

  async setPoster(id, file) {
    if (!this.build().has(id)) throw new Error('This title is no longer in the library');
    await this.saveImage(id, 'poster', await fs.promises.readFile(file));
    this.title(id).ownPoster = true;
    this.changed();
  }

  hide(id) { this.title(id).hidden = true; this.changed(); }
  unhideAll() { for (const t of Object.values(this.data.titles)) delete t.hidden; this.changed(); }
  // TMDB was just connected: replace pictures from the other catalogs. Old ones stay until a new one is saved.
  refreshArt() {
    for (const g of this.build().values()) { const t = this.title(g.id); if (!t.meta || t.meta.source !== 'tmdb') { delete t.tried; t.stale = true; } }
    this.enrich();
    this.changed();
  }
  retryArt() { for (const t of Object.values(this.data.titles)) if (!t.poster) delete t.tried; this.enrich(); this.changed(); }

  close() {
    for (const w of this.watchers.values()) w.close();
    clearTimeout(this.watchTimer);
    this.closed = true;
    this.flush();
  }
}

module.exports = { Library };
