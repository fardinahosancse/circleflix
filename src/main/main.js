const { app, BrowserWindow, ipcMain, shell, screen, dialog, protocol, safeStorage, powerSaveBlocker } = require('electron');
const fs = require('fs');
const path = require('path');
const { Store } = require('./store');
const { Library } = require('./library');
const { Player } = require('./player');
const { Downloads } = require('./downloads');
const { Share } = require('./share');
const { Integrations } = require('./integrations');
const { Subtitles, openSubtitles, subdl } = require('./subtitles');
const tmdb = require('./tmdb');
const { VIDEO_EXT, cleanTitle } = require('./names');
const providers = require('./providers');
const m3u = require('./m3u');
const { verify } = require('./mpv');
const { Addons } = require('./addons');
const pkg = require('../../package.json');

let store;
let library;
let downloads;
let player;
let integrations;
let subtitles;
let share;
let addons;
let win;

const OVERLAY = {
  dark: { color: '#00000000', symbolColor: '#e8e8ea', height: 40 },
  light: { color: '#00000000', symbolColor: '#1b1c1f', height: 40 },
};
const filesIn = (argv) => argv.slice(1).filter((a) => VIDEO_EXT.test(a) && path.isAbsolute(a) && fs.existsSync(a));

// The id of CircleFlix 1.x is kept on purpose: Windows then treats LocalFlix as the same app, so the
// installer upgrades the old version in place.
if (process.platform === 'win32') app.setAppUserModelId('net.circleflix.app');
protocol.registerSchemesAsPrivileged([{ scheme: 'lf', privileges: { standard: true, secure: true } }]);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    openFiles(filesIn(argv));
  });
  app.whenReady().then(start);
}

function openFiles(files) {
  if (files.length) win.webContents.send('app:open', files);
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1440, area.width),
    height: Math.min(900, area.height),
    backgroundColor: store.me.prefs.theme === 'light' ? '#f5f5f3' : '#0b0c0e',
    title: 'LocalFlix',
    icon: path.join(__dirname, '..', '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: OVERLAY[store.me.prefs.theme] || OVERLAY.dark,
    show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => { if (store.data.settings.maximized) win.maximize(); win.show(); });
  for (const [ev, on] of [['maximize', true], ['unmaximize', false]]) win.on(ev, () => store.setSettings({ maximized: on }));
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(zoom()));
  // Two window states only: the default size, or maximized/fullscreen. Dragging an edge does nothing.
  win.on('will-resize', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault()); // e.g. a file dropped outside the drop zone
  player = new Player(win, {
    localPath: (url) => downloads.localPath(url),
    settings: () => store.data.settings,
    subtitles,
    tempDir: library.art,
    addons,
    partsFile: path.join(app.getPath('userData'), 'episode-parts.json'),
  });
  win.on('closed', () => { player.dispose(); app.quit(); });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

const zoom = () => Math.min(1.75, Math.max(0.8, Number(store.data.settings.zoom) || 1));
const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };

// lf://frame/<file id> and lf://art/<name>: images of the local library.
async function serveImage(req) {
  try {
    const u = new URL(req.url);
    const name = decodeURIComponent(u.pathname.slice(1));
    const file = u.hostname === 'frame' ? await library.frame(name, true) : path.join(library.art, path.basename(name));
    return new Response(await fs.promises.readFile(file), { headers: { 'Cache-Control': 'max-age=31536000' } });
  } catch { return new Response('', { status: 404 }); }
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => fn(...args));
}

function start() {
  const userData = app.getPath('userData');
  store = new Store(userData, path.join(app.getPath('appData'), 'CircleFlix', 'circleflix-data.json'));
  addons = new Addons(path.join(userData, 'player-addons'), () => store.data.settings);
  providers.init(userData);
  providers.use(store.data.settings.online ? store.data.settings.provider : null);
  const agent = `LocalFlix v${app.getVersion()}`;
  integrations = new Integrations(store, {
    encrypt: (text) => {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('This computer cannot store keys safely right now.');
      return safeStorage.encryptString(text).toString('base64');
    },
    decrypt: (secret) => safeStorage.decryptString(Buffer.from(secret, 'base64')),
  }, [tmdb(), openSubtitles(agent), subdl(agent)]);
  subtitles = new Subtitles(integrations, path.join(userData, 'subtitles'));
  const tmdbLookup = () => {
    const [service] = integrations.active('artwork');
    const c = service && integrations.credentials(service.id);
    return c ? (...args) => service.lookup(c, ...args) : null;
  };
  library = new Library(userData, { onlineArt: () => store.data.settings.onlineArt, tmdb: tmdbLookup, notify: (s) => { send('library:update', s); if (share) share.push('library'); } });
  downloads = new Downloads(store, app.getPath('downloads'), (item) => send('downloads:update', item));
  protocol.handle('lf', serveImage);
  let blocker = null;
  share = new Share({
    store, library, providers, downloads, integrations,
    subtitles: new Subtitles(integrations, path.join(userData, 'subtitles')), // its own search results, apart from the player's
    info: { version: app.getVersion() },
    notify: () => send('share:update'),
    awake: (on) => { if (on) blocker = powerSaveBlocker.start('prevent-app-suspension'); else if (blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; } },
  });
  if (store.data.settings.share) share.start().catch((e) => console.error('[share]', e.message));

  handle('app:info', () => ({
    version: app.getVersion(), repo: pkg.homepage, bugs: pkg.bugs.url, author: pkg.author.name, authorUrl: pkg.author.url,
    videosDir: app.getPath('videos'),
  }));
  handle('app:ready', () => { openFiles(filesIn(process.argv)); });
  handle('ui:theme', (theme) => {
    theme = theme === 'light' ? 'light' : 'dark';
    store.setPrefs({ theme });
    if (process.platform === 'win32') win.setTitleBarOverlay(OVERLAY[theme]);
  });
  handle('ui:open', (url) => { if (/^https:\/\/(github\.com|www\.opensubtitles\.com|www\.themoviedb\.org|subdl\.com)\//.test(String(url))) shell.openExternal(url); });

  handle('ui:settings', () => { player.close(); send('app:go', '#/settings/apps'); }); // from the player

  /* library */
  const pick = async (properties, filters) => {
    const r = await dialog.showOpenDialog(win, { properties, filters, defaultPath: app.getPath('videos') });
    return r.canceled ? [] : r.filePaths;
  };
  const VIDEOS = [{ name: 'Videos', extensions: ['mkv', 'mp4', 'avi', 'm4v', 'webm', 'mov', 'ts', 'm2ts', 'mts', 'wmv', 'flv', 'mpg', 'mpeg', 'ogv', '3gp', 'vob', 'divx', 'rmvb', 'asf'] }];
  const addAll = (paths) => { if (paths.length) library.add(paths); return paths.length; };
  handle('lib:list', () => library.list());
  handle('lib:status', () => library.status());
  handle('lib:addFolder', async () => addAll(await pick(['openDirectory', 'multiSelections'])));
  handle('lib:addFiles', async () => addAll(await pick(['openFile', 'multiSelections'], VIDEOS)));
  handle('lib:addPaths', (paths) => addAll([].concat(paths).filter((p) => typeof p === 'string' && path.isAbsolute(p))));
  handle('lib:remove', (root) => library.remove(root));
  handle('lib:scan', () => { library.watch(); library.scan(); });
  handle('lib:fix', (id, f) => library.fix(id, f));
  handle('lib:setPoster', async (id) => {
    const [file] = await pick(['openFile'], [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }]);
    if (file) await library.setPoster(id, file);
    return Boolean(file);
  });
  handle('lib:edit', (id, own) => library.edit(id, own));
  handle('lib:duplicates', () => library.duplicates());
  handle('lib:skipFolder', async () => { const [dir] = await pick(['openDirectory']); if (dir) library.setSkipped(dir, true); return Boolean(dir); });
  handle('lib:unskip', (dir) => { library.setSkipped(dir, false); });
  // One file at a time; a new check or `null` stops the running one.
  let checking = null;
  handle('lib:check', (file) => {
    if (checking) checking.abort();
    checking = null;
    if (!file) return null;
    if (!library.rootOf(String(file))) throw new Error('This file is not in the library');
    checking = new AbortController();
    return verify(file, checking.signal);
  });
  handle('lib:hide', (id) => library.hide(id));
  handle('lib:unhideAll', () => library.unhideAll());
  handle('lib:retryArt', () => library.retryArt());
  handle('lib:reveal', (file) => { if (library.rootOf(String(file))) shell.showItemInFolder(file); });
  handle('lib:pickFile', () => pick(['openFile'], VIDEOS));

  /* playlists */
  handle('m3u:open', async () => {
    const [file] = await pick(['openFile'], [{ name: 'Playlist', extensions: ['m3u', 'm3u8'] }]);
    if (!file) return null;
    if ((await fs.promises.stat(file)).size > 5e6) throw new Error('This playlist is too large.');
    return { name: path.basename(file).replace(/\.m3u8?$/i, ''), items: m3u.read(await fs.promises.readFile(file, 'utf8'), path.dirname(file)) };
  });
  handle('m3u:save', async (name, items) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('videos'), `${String(name).replace(/[<>:"/\\|?*]/g, ' ')}.m3u8`), filters: [{ name: 'Playlist', extensions: ['m3u8'] }] });
    if (!r.canceled) await fs.promises.writeFile(r.filePath, m3u.write(items, path.dirname(r.filePath)));
    return !r.canceled;
  });

  /* player add-ons */
  handle('addons:list', () => addons.list());
  handle('addons:toggle', (name, on) => { store.setSettings({ addons: addons.toggle(name, on) }); });
  handle('addons:folder', () => { fs.mkdirSync(addons.dir, { recursive: true }); shell.openPath(addons.dir); });

  /* provider */
  const pauseDownloads = () => { for (const it of downloads.list()) downloads.pause(it.url); };
  handle('prov:list', () => providers.list());
  handle('prov:ping', (id) => providers.ping(id));
  handle('prov:active', () => { const p = providers.active(); return p && p.info(); });
  // Adding a file takes two steps: the page shows what the file says and which servers it uses, then asks.
  let chosen = null;
  handle('prov:choose', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'LocalFlix provider', extensions: ['json'] }] });
    if (r.canceled) return null;
    if ((await fs.promises.stat(r.filePaths[0])).size > 256 * 1024) throw new Error('Provider file: is larger than 256 KB');
    const source = await fs.promises.readFile(r.filePaths[0], 'utf8');
    const found = providers.check(source);
    chosen = source;
    return found;
  });
  handle('prov:add', () => { const source = chosen; chosen = null; if (!source) throw new Error('Choose a file first'); return providers.add(source); });
  handle('prov:remove', (id) => {
    if (store.data.settings.provider === id) { store.setSettings({ provider: null, online: false }); providers.use(null); share.push('provider'); pauseDownloads(); }
    providers.remove(id);
  });
  handle('prov:save', async (id) => {
    const source = providers.source(id);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), `${path.basename(id)}.json`), filters: [{ name: 'LocalFlix provider', extensions: ['json'] }] });
    if (!r.canceled) await fs.promises.writeFile(r.filePath, source);
    return !r.canceled;
  });
  handle('api:home', () => providers.require().home());
  handle('api:categories', () => providers.require().categories());
  handle('api:post', (id) => providers.require().post(id));
  handle('api:posts', (q) => providers.require().posts(q));
  handle('ftp:roots', () => providers.require().ftpRoots());
  handle('ftp:list', (url) => providers.require().ftpList(url));
  handle('ftp:poster', (name) => providers.require().ftpPoster(name));
  handle('ftp:clean', (name) => cleanTitle(name));

  /* downloads */
  handle('dl:list', () => downloads.list());
  handle('dl:add', (meta) => downloads.add(meta));
  handle('dl:pause', (url) => downloads.pause(url));
  handle('dl:resume', (url) => downloads.resume(url));
  handle('dl:remove', (urls) => downloads.remove(urls));
  handle('dl:folder', () => downloads.folder());
  handle('dl:useDefault', () => downloads.setFolder());
  handle('dl:chooseFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Where should LocalFlix save downloads?', buttonLabel: 'Save here', properties: ['openDirectory', 'createDirectory'], defaultPath: path.dirname(downloads.folder().path) });
    return r.canceled ? null : downloads.setFolder(r.filePaths[0]);
  });
  handle('dl:reveal', (url) => {
    const it = url && downloads.items()[url];
    if (it && fs.existsSync(it.file)) shell.showItemInFolder(it.file);
    else { const dir = downloads.folder().path; fs.mkdirSync(dir, { recursive: true }); shell.openPath(dir); }
  });

  /* player */
  handle('player:open', (session) => player.open(session));
  handle('player:load', (url, opts) => player.load(url, opts));
  handle('player:set', (name, value) => player.set(name, value));
  handle('player:command', (args) => player.command(args));
  handle('player:addSubtitle', (from) => player.addSubtitle(from));
  handle('player:siblingSubs', (url) => player.siblingSubs(url));
  handle('player:screenshot', () => player.screenshot());
  handle('player:addAudio', () => player.addAudio());
  handle('player:syncSubtitle', () => player.syncSubtitle());
  handle('player:episodeParts', (others) => player.episodeParts(others));
  handle('player:stats', () => player.stats());
  handle('player:report', (save) => player.report(Boolean(save)));
  handle('player:preview', (t) => player.preview(t));
  handle('player:window', (a) => player.windowAction(a));
  handle('player:close', () => player.close());
  handle('player:finished', () => send('player:closed'));

  /* integrations: TMDB, OpenSubtitles, SubDL */
  const artworkChanged = (id) => { if (id === 'tmdb' && tmdbLookup()) library.refreshArt(); };
  handle('apps:list', () => integrations.list());
  handle('apps:connect', async (id, input) => { await integrations.connect(id, input || {}); artworkChanged(id); });
  handle('apps:disconnect', (id) => integrations.disconnect(id));
  handle('apps:enable', (id, on) => { integrations.enable(id, on); artworkChanged(id); });
  handle('subs:search', (q) => player.searchSubtitles(q || {}));
  handle('subs:use', (id) => player.useSubtitle(id));

  /* LocalCast Share */
  handle('share:status', () => share.status());
  handle('share:enable', async (on) => { if (on) await share.start(); else share.stop(); store.setSettings({ share: Boolean(on) }); });
  handle('share:removeDevice', (id) => share.removeDevice(id));

  /* profiles, history, settings */
  handle('store:get', () => store.snapshot());
  handle('store:saveProfile', (p) => store.saveProfile(p));
  handle('store:useProfile', (id) => store.useProfile(id));
  handle('store:deleteProfile', (id) => store.deleteProfile(id));
  handle('store:addWatch', (w) => store.addWatch(w));
  handle('store:upsertHistory', (entry) => store.upsertHistory(entry));
  handle('store:removeHistory', (keys) => store.removeHistory(keys));
  handle('store:clearHistory', () => store.clearHistory());
  handle('store:toggleList', (item) => store.toggleList(item));
  handle('store:setMarks', (key, marks) => store.setMarks(key, marks));
  handle('store:saveCollection', (c) => store.saveCollection(c || {}));
  handle('store:deleteCollection', (id) => store.deleteCollection(id));
  handle('store:setPrivate', (on) => { store.isPrivate = on; });
  handle('store:setPrefs', (p) => store.setPrefs(p));
  handle('store:setSettings', (s) => {
    delete s.downloadDir; // only through the folder dialog
    delete s.share; // through share:enable
    delete s.addons; // through addons:toggle
    const next = { ...store.data.settings, ...s };
    if (next.online && !providers.has(next.provider)) throw new Error('Choose a provider first');
    store.setSettings(s);
    if ('provider' in s || 'online' in s) {
      providers.use(next.online ? next.provider : null);
      share.push('provider');
      pauseDownloads(); // offline means offline, and another provider has other servers
    }
    if (s.onlineArt) library.retryArt();
    if ('zoom' in s) win.webContents.setZoomFactor(zoom());
  });

  createWindow();
  library.scan();
}

app.on('before-quit', () => {
  if (downloads) for (const it of downloads.list()) if (it.status === 'downloading' || it.status === 'queued') it.status = 'paused';
  if (player) player.dispose();
  if (library) library.close();
  if (store) store.flush();
});
app.on('window-all-closed', () => app.quit());
