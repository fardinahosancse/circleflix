// Offline downloads from the active provider: saves files to <folder>/<Title>/[<Season>/]<file>.
// Resumable (HTTP Range), two at a time, state persisted in the store.
const fs = require('fs');
const path = require('path');
const { once } = require('events');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const providers = require('./providers');
const { VIDEO_EXT } = require('./names');

const FOLDER = 'LocalFlix';
const MAX_ACTIVE = 2;
const clean = (s) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 120) || 'Untitled';

class Downloads {
  constructor(store, defaultParent, notify) {
    this.store = store;
    this.defaultParent = defaultParent;
    this.notify = notify;
    this.active = new Map(); // url -> AbortController, until its file is closed
    for (const it of Object.values(this.items())) { // nothing survives a restart mid-transfer
      if (it.status === 'downloading' || it.status === 'queued') it.status = 'paused';
      it.speed = 0;
    }
  }

  items() { return this.store.data.downloads; }
  list() { return Object.values(this.items()).sort((a, b) => b.addedAt - a.addedAt); }

  /* ---------- where files go ---------- */
  // `chosen` is false until the user has confirmed a place.
  folder() { const dir = this.store.data.settings.downloadDir; return { path: dir || path.join(this.defaultParent, FOLDER), chosen: Boolean(dir) }; }

  // Makes a "LocalFlix" folder in the chosen place. Files that are already downloaded stay where they are.
  setFolder(parent = this.defaultParent) {
    const dir = path.basename(parent).toLowerCase() === FOLDER.toLowerCase() ? parent : path.join(parent, FOLDER);
    try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); } catch { throw new Error(`LocalFlix cannot save files in ${parent}. Choose another place.`); }
    this.store.setSettings({ downloadDir: dir });
    return this.folder();
  }

  localPath(url) {
    const it = this.items()[url];
    return it && it.status === 'done' && fs.existsSync(it.file) ? it.file : null;
  }

  /* ---------- queue ---------- */
  add(meta) {
    const url = providers.require().assertMediaUrl(meta.url);
    const existing = this.items()[url];
    if (existing) {
      if (existing.status === 'done' && !fs.existsSync(existing.file)) delete this.items()[url]; // file was deleted by hand
      else { if (['paused', 'error'].includes(existing.status)) this.resume(url); return existing; }
    }
    if (!this.folder().chosen) throw new Error('Choose where to save downloads first');
    let fileName = clean(decodeURIComponent(new URL(url).pathname.split('/').pop()));
    if (!VIDEO_EXT.test(fileName)) fileName += '.mp4'; // some servers use addresses without a file name; never save another type
    const titleDir = clean(meta.name + (meta.year ? ` (${meta.year})` : ''));
    const dir = path.join(this.folder().path, titleDir, ...(meta.type === 'series' && meta.seasonName ? [clean(meta.seasonName)] : []));
    const it = {
      url, postId: meta.postId, name: meta.name, year: meta.year || '', type: meta.type, image: meta.image || '', imageSm: meta.imageSm || '',
      quality: meta.quality || '', season: meta.season || 0, episode: meta.episode || 0, seasonName: meta.seasonName || '', title: meta.title || meta.name,
      file: path.join(dir, fileName), size: 0, received: 0, speed: 0, status: 'queued', error: '', addedAt: Date.now(),
    };
    this.items()[url] = it;
    this.store.save();
    this.pump();
    this.notify(it);
    return it;
  }

  pump() {
    // oldest request first; a whole season added at once keeps episode order
    const order = Object.values(this.items()).sort((a, b) => a.addedAt - b.addedAt || a.season - b.season || a.episode - b.episode);
    for (const it of order) {
      if (this.active.size >= MAX_ACTIVE) break;
      if (it.status === 'queued' && !this.active.has(it.url)) this.run(it);
    }
  }

  async run(it) {
    const ac = new AbortController();
    this.active.set(it.url, ac);
    const part = it.file + '.part';
    let out;
    try {
      let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
      const res = await fetch(it.url, { signal: ac.signal, headers: have ? { Range: `bytes=${have}-` } : {} });
      if (res.status === 416) { fs.rmSync(part, { force: true }); throw new Error('The file on the server has changed. Try again.'); }
      if (!res.ok) throw new Error(res.status === 404 ? 'File is no longer on the server' : `Server answered ${res.status}`);
      if (have && res.status !== 206) have = 0; // server ignored Range: start over
      it.size = have + (Number(res.headers.get('content-length')) || 0);
      it.received = have;
      it.status = 'downloading';
      it.error = '';
      this.notify(it);
      // Folder and file in one go: cancelling another episode removes the folder while it is empty.
      fs.mkdirSync(path.dirname(it.file), { recursive: true });
      out = fs.createWriteStream(part, { fd: fs.openSync(part, have ? 'a' : 'w') });
      const count = this.counter(it);
      await pipeline(Readable.fromWeb(res.body), async function* (chunks) { for await (const c of chunks) { count(c.length); yield c; } }, out, { signal: ac.signal });
      if (!out.closed) await once(out, 'close');
      await this.finish(part, it.file, ac.signal);
      it.status = 'done'; it.doneAt = Date.now();
      if (!it.size) it.size = it.received;
    } catch (e) {
      if (it.status !== 'removed') {
        it.status = ac.signal.aborted ? 'paused' : 'error';
        if (it.status === 'error') it.error = this.explain(it, e);
      }
    }
    it.speed = 0;
    // Windows cannot delete a file that is still open, so wait for it before anything else uses the name.
    if (out && !out.closed) await once(out, 'close').catch(() => {});
    if (it.status === 'removed') this.clean(it, part);
    this.active.delete(it.url);
    this.store.save();
    if (it.status !== 'removed') this.notify(it);
    this.pump();
  }

  // A virus scanner may hold a new file for a moment; that must not lose a finished download.
  async finish(part, file, signal) {
    for (let tries = 1; ; tries++) {
      signal.throwIfAborted();
      try { fs.renameSync(part, file); return; } catch (e) { if (tries === 10 || !/^(EPERM|EACCES|EBUSY)$/.test(e.code)) throw e; }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  counter(it) {
    let lastT = Date.now(), lastB = it.received, lastSave = lastT;
    return (bytes) => {
      it.received += bytes;
      const now = Date.now();
      if (now - lastT < 700) return;
      const inst = ((it.received - lastB) / (now - lastT)) * 1000;
      it.speed = it.speed ? it.speed * 0.6 + inst * 0.4 : inst;
      lastT = now; lastB = it.received;
      if (it.status !== 'removed') this.notify(it);
      if (now - lastSave > 5000) { lastSave = now; this.store.save(); }
    };
  }

  explain(it, e) {
    const code = String((e.cause && e.cause.code) || e.code || '');
    if (code === 'ENOSPC') return 'The disk is full';
    if (/^(EACCES|EPERM|ENOENT|EROFS)$/.test(code)) return 'LocalFlix cannot write to the download folder';
    if (/fetch failed|ECONN|ETIMEDOUT|terminated|network/i.test(`${code} ${e.cause || e.message}`)) return `Server "${new URL(it.url).hostname.split('.')[0]}" is not responding`;
    return e.message;
  }

  pause(url) {
    const it = this.items()[url];
    if (!it) return;
    const ac = this.active.get(url);
    if (ac) ac.abort(); else if (it.status === 'queued') { it.status = 'paused'; this.store.save(); this.notify(it); }
  }

  resume(url) {
    const it = this.items()[url];
    if (!it || it.status === 'done' || it.status === 'downloading') return;
    providers.require().assertMediaUrl(url); // only from the provider that is switched on
    it.status = 'queued'; it.error = '';
    this.store.save();
    this.notify(it);
    this.pump();
  }

  // Cancels unfinished downloads and deletes finished ones. All are taken out of the queue first, so
  // cancelling a season does not start its next episode.
  remove(urls) {
    const items = [].concat(urls).map((u) => this.items()[u]).filter(Boolean);
    let inUse = 0;
    for (const it of items) {
      if (it.status === 'done') {
        try { fs.rmSync(it.file, { force: true }); } catch { inUse++; continue; }
      }
      const finished = it.status === 'done';
      it.status = 'removed';
      delete this.items()[it.url];
      const ac = this.active.get(it.url);
      if (ac) ac.abort(); // run() deletes the part file once it is closed
      else this.clean(it, finished ? null : it.file + '.part');
      this.notify({ url: it.url, status: 'removed' });
    }
    this.store.save();
    this.pump();
    if (inUse) throw new Error(inUse === 1 ? 'A file is in use and was not deleted. Close the player and try again.' : `${inUse} files are in use and were not deleted. Close the player and try again.`);
  }

  // Deletes the unfinished file, then the season and title folders if nothing is left in them.
  // Another program may hold them for a moment, so it tries again unless the video was added again.
  clean(it, part, tries = 5) {
    const again = () => { if (tries > 1) setTimeout(() => { if (!this.items()[it.url]) this.clean(it, part, tries - 1); }, 300); };
    if (part) { try { fs.rmSync(part, { force: true }); } catch { again(); return; } }
    let dir = path.dirname(it.file);
    for (let levels = it.type === 'series' && it.seasonName ? 2 : 1; levels > 0; levels--, dir = path.dirname(dir)) {
      try { fs.rmdirSync(dir); } catch (e) {
        if (e.code === 'ENOENT') continue; // gone already: go on with the title folder
        if (/^(EPERM|EACCES|EBUSY)$/.test(e.code)) again();
        break;
      }
    }
  }
}

module.exports = { Downloads };
