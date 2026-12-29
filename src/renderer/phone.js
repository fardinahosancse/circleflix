// LocalCast Share, phone side. Gives the desktop's pages the same `window.lf` they have there, but over
// the network: calls go to src/main/share.js, playback goes to mpv inside the Android app (`LocalCast`).
// Loaded by the server into index.html and player.html before their own scripts.
(() => {
  const app = window.LocalCast; // the bridge of the Android app, see android/…/MainActivity.kt
  const tv = Boolean(app.tv && app.tv()); // the same app on a TV, see tv.js
  const inPlayer = /player\.html$/.test(location.pathname);
  const call = (name) => async (...args) => {
    let r;
    try { r = await fetch(`/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); } catch { throw new Error('No connection to your computer. Is LocalFlix open there?'); }
    const data = await r.json().catch(() => null);
    if (r.status === 401) app.lost();
    if (!r.ok) throw new Error((data && data.error) || 'Your computer did not answer');
    return data;
  };
  const group = (prefix, names) => Object.fromEntries(names.map((n) => [n, call(`${prefix}:${n}`)]));
  const none = (value) => async () => value;
  const listeners = {};
  const on = (type) => (fn) => { (listeners[type] ||= []).push(fn); };
  const emit = (type, data) => (listeners[type] || []).forEach((fn) => fn(data));

  // Online or offline is chosen per phone, as long as the computer has a provider switched on.
  const offline = () => localStorage.getItem('mode') === 'offline';
  const active = call('prov:active');
  const HOST_OFFLINE = 'LocalFlix on your computer is set to Offline. Switch it to Online there first.';

  let hosts = [];
  const isProvider = (u) => hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  const viaComputer = (kind, u) => `/${kind}/p?u=${encodeURIComponent(u)}`;

  let back = () => false;
  window.lfBack = () => back();
  window.lfEmit = emit; // called by the Android app

  const store = group('store', ['get', 'saveProfile', 'useProfile', 'addWatch', 'upsertHistory', 'removeHistory', 'clearHistory', 'toggleList', 'setMarks', 'setPrefs']);

  /* ---------- player ---------- */
  let address = ''; // the video that is playing, as the computer knows it
  let wantSubs = false;
  const toMedia = (url) => (url.startsWith('/media/') ? url : viaComputer('media', url));
  const mpv = (op, data = {}) => app.mpv(JSON.stringify({ op, ...data }));
  const addSub = (s, select) => mpv('sub', { url: toMedia(s.url), title: s.title || '', lang: s.lang || '', select });
  const player = {
    open: async (session) => { app.openPlayer(JSON.stringify(session)); },
    load: async (url, { start = 0, props = {} } = {}) => {
      address = String(url);
      wantSubs = props.sid !== 'no';
      const { volume, ...rest } = props; // the phone's own volume keys are used
      mpv('load', { url: toMedia(address), start: Number(start) || 0, props: rest });
      return { local: false };
    },
    set: async (name, value) => { mpv('set', { name, value }); },
    command: async (args) => { mpv('command', { args: args.map(String) }); },
    addSubtitle: async (from) => { if (!from) return false; addSub({ url: from, title: decodeURIComponent(from.split('/').pop()) }, true); return true; },
    siblingSubs: async (url) => (url.startsWith('/media/') ? [] : (await call('subs:beside')(url)).filter((s) => !s.own).map((s) => ({ url: s.url, name: s.name }))),
    screenshot: none(''), preview: none(''), episodeParts: none({}), stats: none({}), window: async () => {},
    close: async () => { emit('player', { type: 'end', data: {} }); },
    finished: async () => { mpv('stop'); app.closePlayer(); },
    onMessage: on('player'), onClosed: on('player:closed'),
  };
  on('player')(async ({ type }) => { // the first own subtitle is switched on if the viewer uses subtitles
    if (type !== 'loaded') return;
    const at = address;
    const list = (await call('subs:beside')(at).catch(() => [])).filter((s) => s.own);
    if (at === address) list.forEach((s, i) => addSub(s, i === 0 && wantSubs));
  });

  window.lf = {
    phone: { tv, version: app.version ? app.version() : '', wake: () => {}, bind: (b) => { back = b.back; }, disconnect: async () => { await call('phone:leave')().catch(() => {}); app.disconnect(); } },
    image: (u) => (isProvider(u) ? viaComputer('lf-img', u.href) : u.href),
    info: call('app:info'), ready: none(), onOpen: on('open'), pathOf: () => '', onGo: on('go'),
    setTheme: async (t) => { app.theme(t); return call('ui:theme')(t); },
    openSettings: async () => {}, openExternal: async () => {},
    lib: { ...group('lib', ['list', 'status']), onUpdate: on('library') },
    provider: {
      active: async () => { const p = await active(); hosts = p ? p.hosts : []; return offline() ? null : p; },
      list: async () => { const p = await active(); if (!p) throw new Error(HOST_OFFLINE); return [{ id: p.id, name: p.name, hosts: p.hosts }]; },
    },
    ...group('api', ['home', 'categories', 'post', 'posts']),
    ftpRoots: call('ftp:roots'), ftpList: call('ftp:list'), ftpPoster: call('ftp:poster'), ftpClean: call('ftp:clean'),
    dl: { list: call('dl:list'), folder: none({ path: '', chosen: true }), onUpdate: on('download') },
    player,
    subs: {
      search: (q) => call('subs:search')(q, address),
      use: async (id) => { const s = await call('subs:use')(id, address); addSub(s, true); return s; },
    },
    apps: { list: call('apps:list') },
    store: { ...store, setSettings: async (s) => { if ('online' in s) localStorage.setItem('mode', s.online ? 'online' : 'offline'); } },
  };
  document.documentElement.classList.add(tv ? 'tv' : 'phone');
  if (tv) {
    document.querySelector('meta[name=viewport]').content = 'width=1120';
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'tv.css' }));
    document.addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('script'), { src: 'tv.js' })));
  }

  if (inPlayer) return;
  const events = new EventSource('/events');
  events.onerror = () => { window.lf.info().catch(() => {}); }; // tells a removed phone from a pause in the Wi-Fi
  events.onmessage = async (e) => {
    const { type } = JSON.parse(e.data);
    if (type === 'provider') location.reload(); // the computer went online, offline or to another provider
    else if (type === 'library') emit('library', await window.lf.lib.status().catch(() => null) || { roots: [], files: 0 });
  };
})();
