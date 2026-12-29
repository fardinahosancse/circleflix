// Profiles (history, My List, stats, preferences), downloads and app settings, in one JSON file in userData.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = 'localflix-data.json';
const blankStats = () => ({ seconds: 0, plays: 0, byHour: Array(24).fill(0), byCat: {}, byTitle: {}, byType: { movie: 0, series: 0 }, byDay: {} });
const PREFS = {
  volume: 1, audioLang: null, subLang: null, theme: 'dark', autoNext: true, step: 10,
  subScale: 1, subPos: 96, subColor: '#FFFFFF', subBox: false, subSearchLang: 'en', subFont: '', subOutline: 1.65, subShadow: 0,
  eq: [], night: false, voice: false, channels: 'auto-safe', autoSkip: false, resume: 'always', click: 'pause', wheel: 'volume', keys: {}, keepDays: 0, titles: {}, // titles: choices for one title, see pickFor in renderer/player.js
};
// `provider` is the one last chosen; it is only used while `online` is on.
const SETTINGS = { provider: null, online: false, downloadDir: '', onlineArt: true, hwdec: true, autoSubs: true, share: false, quality: 'normal', ahead: 512, addons: [], zoom: 1, maximized: false };

const newProfile = (id, p = {}) => ({
  id, name: p.name || '', picture: p.picture || '', createdAt: p.createdAt || Date.now(),
  history: p.history || {}, list: p.list || {}, marks: p.marks || {}, collections: p.collections || {},
  stats: { ...blankStats(), ...(p.stats || {}) }, prefs: { ...PREFS, ...(p.prefs || {}) },
});

// CircleFlix 1.x kept one unnamed profile at the top level and was always connected to CircleFTP.
function fromV1(raw) {
  const profiles = {};
  if (raw.profile) profiles.main = newProfile('main', { ...raw.profile, history: raw.history, list: raw.list, stats: raw.stats, prefs: raw.prefs });
  return { version: 2, active: raw.profile ? 'main' : null, profiles, downloads: raw.downloads || {}, integrations: {}, settings: { ...SETTINGS, provider: 'circleflix', online: true } };
}

class Store {
  // `legacyFile`: data of CircleFlix 1.x. It is read once and never modified, so going back stays possible.
  constructor(dir, legacyFile) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, FILE);
    this.timer = null;
    this.data = { version: 2, active: null, profiles: {}, downloads: {}, integrations: {}, share: { id: '', devices: {} }, settings: { ...SETTINGS } };
    const src = fs.existsSync(this.file) ? this.file : legacyFile && fs.existsSync(legacyFile) ? legacyFile : null;
    if (!src) return;
    try {
      const raw = JSON.parse(fs.readFileSync(src, 'utf8'));
      const d = raw.version === 2 ? raw : fromV1(raw);
      for (const [id, p] of Object.entries(d.profiles || {})) this.data.profiles[id] = newProfile(id, p);
      this.data.downloads = d.downloads || {};
      this.data.integrations = d.integrations || {}; // encrypted keys, see subtitles.js
      this.data.share = { id: '', devices: {}, ...(d.share || {}) }; // paired phones, see share.js
      this.data.settings = { ...SETTINGS, ...(d.settings || {}) };
      this.data.active = this.data.profiles[d.active] ? d.active : Object.keys(this.data.profiles)[0] || null;
      for (const p of Object.values(this.data.profiles)) this.forget(p);
      if (src !== this.file) this.flush();
    } catch (e) {
      console.error('[store]', e.message);
      if (src === this.file) fs.copyFileSync(this.file, `${this.file}.unreadable-${Date.now()}`); // keep it recoverable
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }

  flush() {
    clearTimeout(this.timer);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file); // atomic replace: a crash mid-write never corrupts history
  }

  // Which profile is in use: on this computer, or (see forDevice) on a phone.
  get active() { return this.data.active; }
  set active(id) { this.data.active = id; }
  // The same store for a paired phone, which has its own choice of profile.
  forDevice(device) {
    const profiles = this.data.profiles;
    return Object.create(this, { privateSession: { value: false }, active: { get: () => (Object.hasOwn(profiles, device.profile || '') ? device.profile : null), set: (id) => { device.profile = id; } }, save: { value: () => this.save() } });
  }

  get me() { return this.data.profiles[this.active] || (this.guest ||= newProfile('guest')); }

  snapshot() {
    const me = this.me;
    return {
      history: me.history, list: me.list, stats: me.stats, prefs: me.prefs, marks: me.marks, collections: me.collections, private: this.isPrivate,
      profile: this.active ? { id: me.id, name: me.name, picture: me.picture, createdAt: me.createdAt } : null,
      profiles: Object.values(this.data.profiles).map(({ id, name, picture }) => ({ id, name, picture })),
      settings: this.data.settings,
    };
  }

  /* ---------- profiles ---------- */
  // Without an id a new profile is created and becomes the active one.
  saveProfile({ id, name, picture } = {}) {
    name = String(name || '').trim().slice(0, 40);
    if (!name) throw new Error('Name is required');
    picture = typeof picture === 'string' && picture.startsWith('data:image/') && picture.length < 400000 ? picture : '';
    if (id) {
      const p = this.data.profiles[id];
      if (!p) throw new Error('Profile not found');
      Object.assign(p, { name, picture });
    } else {
      id = crypto.randomUUID();
      this.data.profiles[id] = newProfile(id, { name, picture, prefs: { theme: this.me.prefs.theme } });
      this.active = id;
    }
    this.save();
    return id;
  }

  useProfile(id) {
    if (!Object.hasOwn(this.data.profiles, id)) throw new Error('Profile not found');
    this.active = id;
    this.save();
  }

  deleteProfile(id) {
    if (Object.keys(this.data.profiles).length < 2) throw new Error('The last profile cannot be deleted');
    delete this.data.profiles[id];
    if (this.data.active === id) this.data.active = Object.keys(this.data.profiles)[0];
    this.save();
  }

  /* ---------- history / list ---------- */
  // A private session writes down nothing about what is watched. It ends when it is switched off or LocalFlix closes.
  get isPrivate() { return Boolean(this.privateSession); }
  set isPrivate(on) { this.privateSession = Boolean(on); }

  // Drops history older than the profile wants to keep.
  forget(profile) {
    const days = Number(profile.prefs.keepDays) || 0;
    if (!days) return;
    for (const [k, h] of Object.entries(profile.history)) if (h.updatedAt < Date.now() - days * 864e5) delete profile.history[k];
  }

  upsertHistory(entry) {
    if (!entry || !entry.key || this.isPrivate) return;
    this.me.history[entry.key] = { ...this.me.history[entry.key], ...entry, updatedAt: Date.now() };
    this.save();
  }

  removeHistory(keys) {
    for (const k of [].concat(keys)) delete this.me.history[k];
    this.save();
  }

  clearHistory() { this.me.history = {}; this.save(); }

  toggleList(item) {
    const id = String(item.id);
    const list = this.me.list;
    if (list[id]) delete list[id];
    else list[id] = { ...item, addedAt: Date.now() };
    this.save();
    return Boolean(list[id]);
  }

  /* ---------- bookmarks: moments in a video ---------- */
  setMarks(key, marks) {
    key = String(key || '');
    if (!key || key.length > 2000 || key in Object.prototype) throw new Error('Not a valid entry');
    const list = [].concat(marks || []).filter((m) => m && Number.isFinite(m.t) && m.t >= 0).slice(0, 200)
      .map((m) => ({ t: m.t, name: String(m.name || '').slice(0, 80) })).sort((a, b) => a.t - b.t);
    if (list.length) this.me.marks[key] = list; else delete this.me.marks[key];
    this.save();
  }

  /* ---------- collections: titles in an order the viewer chose ---------- */
  // Without an id a new one is made. Returns the id.
  saveCollection({ id, name, items } = {}) {
    const all = this.me.collections;
    if (id && !Object.hasOwn(all, id)) throw new Error('This collection does not exist any more');
    if (!id) all[id = crypto.randomUUID()] = { name: '', items: [], createdAt: Date.now() };
    if (name !== undefined || !all[id].name) all[id].name = String(name || '').trim().slice(0, 60) || 'Collection';
    if (Array.isArray(items)) {
      all[id].items = items.filter((x) => x && x.id).slice(0, 2000)
        .map((x) => Object.fromEntries(['id', 'name', 'title', 'image', 'imageSm', 'quality', 'year', 'type'].filter((k) => ['string', 'number'].includes(typeof x[k])).map((k) => [k, x[k]])));
    }
    this.save();
    return id;
  }
  deleteCollection(id) { delete this.me.collections[id]; this.save(); }

  /* ---------- watch statistics ---------- */
  // `play` counts one viewing of a title; `seconds` adds watch time.
  addWatch({ seconds = 0, play = false, cats, name, imageSm, postId, type }) {
    seconds = Number(seconds) || 0;
    if (seconds < 0 || seconds > 3600 || (!seconds && !play) || this.isPrivate) return;
    const st = this.me.stats;
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    st.seconds += seconds;
    st.byHour[now.getHours()] += seconds;
    st.byDay[day] = (st.byDay[day] || 0) + seconds;
    st.byType[type === 'series' ? 'series' : 'movie'] += seconds;
    if (play) st.plays += 1;
    for (const c of (cats || []).slice(0, 4)) st.byCat[c] = (st.byCat[c] || 0) + seconds;
    if (name) {
      const t = st.byTitle[name] || (st.byTitle[name] = { sec: 0 });
      t.sec += seconds; t.imageSm = imageSm || t.imageSm || ''; t.postId = postId; t.type = type; t.last = now.getTime();
      if (play) t.plays = (t.plays || 0) + 1;
      const keys = Object.keys(st.byTitle);
      if (keys.length > 500) keys.sort((a, b) => st.byTitle[a].sec - st.byTitle[b].sec).slice(0, 50).forEach((k) => delete st.byTitle[k]);
    }
    this.save();
  }

  setPrefs(p) {
    for (const k of Object.keys(PREFS)) if (Object.hasOwn(p, k) && !(k === 'titles' && this.isPrivate)) this.me.prefs[k] = p[k];
    if ('keepDays' in p) this.forget(this.me);
    this.save();
  }
  setSettings(p) {
    for (const k of Object.keys(SETTINGS)) if (Object.hasOwn(p, k)) this.data.settings[k] = p[k];
    this.save();
  }
}

module.exports = { Store };
