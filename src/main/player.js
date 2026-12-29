// Player windows. mpv draws into a plain native window; a transparent window on top holds the controls.
//   main window > video window (mpv) > controls window (renderer/player.html)
// Both follow the main window. In picture-in-picture they detach into a small always-on-top window.
const { BaseWindow, BrowserWindow, dialog, app, clipboard } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Mpv, grab } = require('./mpv');
const { SUB_EXT } = require('./names');
const { syncSubtitle, Parts } = require('./sound');
const providers = require('./providers');

const PIP = { width: 480, height: 270 };
const STREAM = /^(https?|ftps?|rtsps?|rtmps?|rtmpt|rtmpts|rtp|srtp|udp|tcp|mms|mmsh|mmst|webdavs?|davs?):\/\//i;
const isPath = (p) => path.isAbsolute(p) && !/^[a-z][a-z0-9+.-]+:\/\//i.test(p);

// The controls page may only do what a player needs; mpv also has commands that run programs or write files.
const PROPS = new Set(['pause', 'volume', 'mute', 'speed', 'aid', 'sid', 'secondary-sid', 'chapter', 'sub-delay', 'audio-delay', 'sub-scale', 'sub-pos',
  'sub-color', 'sub-border-style', 'panscan', 'video-aspect-override', 'video-rotate', 'deinterlace', 'brightness', 'contrast', 'saturation', 'gamma',
  'ab-loop-a', 'ab-loop-b', 'loop-file', 'audio-device', 'af', 'hwdec', 'sub-ass-override', 'sub-speed', 'sub-font', 'sub-outline-size',
  'sub-shadow-offset', 'sub-margin-y', 'audio-channels']);
const COMMANDS = new Set(['seek', 'frame-step', 'frame-back-step', 'sub-step', 'stop']);
const AUDIO = ['mka', 'm4a', 'aac', 'ac3', 'eac3', 'dts', 'flac', 'mp3', 'ogg', 'opus', 'wav'];
const STATS = ['avsync', 'total-avsync-change', 'frame-drop-count', 'decoder-frame-drop-count', 'mistimed-frame-count', 'vo-delayed-frame-count', 'estimated-vf-fps', 'display-fps',
  'video-bitrate', 'audio-bitrate', 'demuxer-cache-duration', 'hwdec-current', 'current-vo', 'current-ao', 'current-gpu-context'];
const FACTS = ['mpv-version', 'ffmpeg-version', 'file-format', 'file-size', 'duration', 'time-pos', 'speed', 'video-codec', 'audio-codec-name', 'container-fps', 'video-params', 'video-out-params',
  'audio-params', 'audio-out-params', 'track-list', 'af', 'vf', ...STATS];

function explain(url, reason) {
  if (isPath(url)) return fs.existsSync(url) ? 'This file looks damaged or is not a video.' : 'The file is not there any more. It may have been moved, or its drive is not connected.';
  let host = '';
  try { host = new URL(url).hostname; } catch { /* keep empty */ }
  return `${host || 'The server'} did not send a playable video (${reason || 'unknown error'}). Check the address and your connection, then try again.`;
}

class Player {
  constructor(main, { localPath, settings, subtitles, tempDir, addons, partsFile }) {
    Object.assign(this, { main, localPath, settings, subtitles, tempDir, addons, parts: new Parts(partsFile) });
    this.mpv = null;
    this.mode = null; // null | 'full' | 'pip'
    for (const ev of ['move', 'resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) main.on(ev, () => this.follow());
    main.on('enter-full-screen', () => this.tell('window', { fullscreen: true }));
    main.on('leave-full-screen', () => this.tell('window', { fullscreen: false }));
  }

  tell(type, data) { if (this.ui && !this.ui.isDestroyed()) this.ui.webContents.send('player', { type, data }); }

  /* ---------- windows ---------- */
  createWindows() {
    const common = { show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, roundedCorners: false };
    this.video = new BaseWindow({ ...common, parent: this.main, backgroundColor: '#000000', focusable: false });
    this.ui = new BrowserWindow({
      ...common, parent: this.video, transparent: true, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    this.ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.ui.webContents.on('will-navigate', (e) => e.preventDefault());
    // Dragging the player's title bar moves the controls window; the others follow it.
    this.ui.on('will-move', (e) => { if (this.mode === 'full' && (this.main.isMaximized() || this.main.isFullScreen())) e.preventDefault(); });
    this.ui.on('move', () => {
      if (this.syncing || !this.mode) return;
      const b = this.ui.getBounds();
      if (this.mode === 'pip') { this.video.setBounds({ ...PIP, x: b.x, y: b.y }); return; }
      const c = this.main.getContentBounds();
      const w = this.main.getBounds();
      if (b.x === c.x && b.y === c.y) return;
      this.syncing = true;
      this.video.setBounds({ ...c, x: b.x, y: b.y });
      this.main.setPosition(w.x + b.x - c.x, w.y + b.y - c.y);
      this.syncing = false;
    });
    this.ui.on('close', (e) => { if (!this.disposing) { e.preventDefault(); this.close(); } }); // Alt+F4 on the player
    this.loaded = this.ui.loadFile(path.join(__dirname, '..', 'renderer', 'player.html'));
  }

  follow() {
    if (this.mode !== 'full' || this.syncing || this.main.isMinimized()) return;
    this.syncing = true;
    const b = this.main.getContentBounds();
    this.video.setBounds(b);
    this.ui.setBounds(b);
    this.syncing = false;
  }

  setMode(mode) {
    if (mode === this.mode || !this.video) return;
    const pip = mode === 'pip';
    if (pip) {
      if (this.main.isFullScreen()) this.main.setFullScreen(false);
      const m = this.main.getContentBounds();
      const b = { ...PIP, x: m.x + m.width - PIP.width - 28, y: m.y + m.height - PIP.height - 28 };
      this.mode = mode;
      this.video.setParentWindow(null);
      this.syncing = true;
      this.video.setBounds(b);
      this.ui.setBounds(b);
      this.syncing = false;
    } else {
      this.mode = mode;
      if (this.main.isMinimized()) this.main.restore();
      this.video.setParentWindow(this.main);
      this.follow();
    }
    this.video.setAlwaysOnTop(pip, 'floating');
    this.ui.setAlwaysOnTop(pip, 'floating');
    this.ui.moveTop();
    if (pip) this.main.focus(); else this.ui.focus();
    this.tell('window', { pip });
  }

  /* ---------- session ---------- */
  async open(session) {
    if (!this.ui || this.ui.isDestroyed()) this.createWindows();
    this.session = session;
    await this.loaded;
    if (this.mode === null) {
      this.mode = 'full';
      this.follow();
      this.video.showInactive();
      this.ui.show();
    } else this.setMode('full');
    this.tell('window', { pip: false, fullscreen: this.main.isFullScreen() });
    this.tell('session', session);
  }

  ensureMpv() {
    if (this.mpv && !this.mpv.closed) return this.mpv;
    const h = this.video.getNativeWindowHandle();
    const { hwdec, quality, ahead } = this.settings();
    const mpv = new Mpv({ wid: h.length === 8 ? h.readBigUInt64LE() : h.readUInt32LE(), hwdec, quality, ahead, ...this.addons.files() });
    this.mpv = mpv;
    let last = 0;
    let timer = null;
    mpv.on('event', (m) => {
      if (this.mpv !== mpv) return;
      if (m.event === 'property-change' && m.name === 'time-pos') { // changes on every frame; ten updates a second are plenty
        clearTimeout(timer);
        const wait = 100 - (Date.now() - last);
        const push = () => { last = Date.now(); this.tell('prop', { name: 'time-pos', data: m.data }); };
        if (wait <= 0 || m.data == null) push(); else timer = setTimeout(push, wait);
      } else if (m.event === 'property-change') this.tell('prop', { name: m.name, data: m.data });
      else if (m.event === 'file-loaded') { this.tell('loaded', {}); this.attachSaved(mpv).catch(() => {}); }
      else if (m.event === 'end-file' && m.reason === 'error') this.tell('error', explain(this.url, m.file_error));
    });
    mpv.on('gone', (reason) => { if (this.mpv === mpv) { this.mpv = null; if (reason !== 'closed') this.tell('error', reason); } });
    return mpv;
  }

  // Plays a file on disk, a finished download, or a network address.
  async load(url, { start = 0, props = {} } = {}) {
    this.wantSubs = props.sid !== 'no';
    this.stopListening();
    url = String(url || '');
    if (!isPath(url) && !STREAM.test(url)) throw new Error('This address cannot be played. Use a file, or a link starting with http, https, ftp, ftps, rtsp, rtsps, rtmp or udp.');
    this.url = url;
    const file = isPath(url) ? url : this.localPath(url);
    if (isPath(url) && !fs.existsSync(url)) throw new Error(explain(url));
    this.source = file || url;
    const mpv = this.ensureMpv();
    await mpv.ready;
    for (const [k, v] of Object.entries(props)) if (PROPS.has(k) || k === 'alang' || k === 'slang') await mpv.send(['set_property', k, v]).catch(() => {});
    await mpv.send(['set_property', 'pause', false]);
    await mpv.send(['loadfile', this.source, 'replace', -1, `start=${Math.max(0, Number(start) || 0).toFixed(2)}`]);
    return { local: Boolean(file) };
  }

  set(name, value) {
    if (!PROPS.has(name)) throw new Error(`Property not allowed: ${name}`);
    return this.mpv ? this.mpv.send(['set_property', name, value]) : undefined;
  }

  command(args) {
    if (!Array.isArray(args) || !COMMANDS.has(args[0])) throw new Error('Command not allowed');
    return this.mpv ? this.mpv.send(args) : undefined;
  }

  // `from`: a dropped file path, a web address, or nothing to ask with a file dialog.
  async addSubtitle(from) {
    if (!from) {
      const dir = isPath(this.source || '') ? path.dirname(this.source) : undefined;
      const r = await dialog.showOpenDialog(this.ui, { title: 'Choose a subtitle file', defaultPath: dir, properties: ['openFile'], filters: [{ name: 'Subtitles', extensions: ['srt', 'ass', 'ssa', 'vtt', 'sub', 'sup'] }] });
      if (r.canceled) return false;
      [from] = r.filePaths;
    }
    const ok = isPath(from) ? SUB_EXT.test(from) : /^https?:\/\//i.test(from);
    if (!ok) throw new Error('Not a subtitle file. Use .srt, .ass, .ssa, .vtt, .sub or .sup.');
    if (!this.mpv) return false;
    await this.mpv.send(['sub-add', from, 'select']);
    return true;
  }

  // Subtitles downloaded for this video before. The latest is switched on if the viewer uses subtitles.
  async attachSaved(mpv) {
    const list = await this.subtitles.savedFor(this.url);
    for (const [i, s] of list.entries()) await mpv.send(['sub-add', s.file, i === 0 && this.wantSubs ? 'select' : 'auto', s.title, s.lang]);
  }

  searchSubtitles(q) { return this.subtitles.search(this.subtitles.describe(q, this.url, isPath(this.source || '') ? this.source : '')); }

  async useSubtitle(id) {
    const { url, mpv } = this;
    const s = await this.subtitles.download(id, url);
    if (mpv && this.mpv === mpv && this.url === url) await mpv.send(['sub-add', s.file, 'select', s.title, s.lang]);
    return { left: s.left, lang: s.lang };
  }

  async addAudio() {
    const dir = isPath(this.source || '') ? path.dirname(this.source) : undefined;
    const r = await dialog.showOpenDialog(this.ui, { title: 'Choose an audio file', defaultPath: dir, properties: ['openFile'], filters: [{ name: 'Audio', extensions: AUDIO }] });
    if (r.canceled || !this.mpv) return false;
    await this.mpv.send(['audio-add', r.filePaths[0], 'select']);
    return true;
  }

  // Long listening jobs stop when another video starts or the player closes.
  listen(kind, job) {
    this.jobs ||= {};
    if (this.jobs[kind]) this.jobs[kind].abort();
    const stop = this.jobs[kind] = new AbortController();
    return job(stop.signal);
  }
  stopListening() { for (const j of Object.values(this.jobs || {})) j.abort(); this.jobs = {}; }

  // Moves the subtitle that is on to where people speak.
  async syncSubtitle() {
    const { mpv, source } = this;
    if (!mpv || !source) return null;
    const track = (await mpv.send(['get_property', 'track-list'])).find((t) => t.type === 'sub' && t.selected && t['main-selection'] === 0);
    if (!track) throw new Error('Switch a subtitle on first.');
    const file = track['external-filename'];
    if (!file || !isPath(file) || /\.(sub|sup)$/i.test(file)) throw new Error('Only subtitle files can be adjusted: .srt, .vtt, .ass or .ssa. Subtitles inside a video normally fit already.');
    if (!isPath(source)) throw new Error('This works for videos on this computer.');
    const found = await this.listen('sync', (signal) => syncSubtitle(source, file, signal));
    if (this.mpv !== mpv || this.source !== source) return null;
    await mpv.send(['set_property', 'sub-speed', found.speed]);
    await mpv.send(['set_property', 'sub-delay', found.delay]);
    return found;
  }

  // Where the opening and the credits are, by comparing with other episodes of the season.
  async episodeParts(others) {
    const { source } = this;
    if (!source || !isPath(source)) return {};
    const files = [].concat(others || []).slice(0, 6).map((u) => (isPath(String(u)) ? String(u) : this.localPath(String(u)))).filter(Boolean);
    return this.listen('parts', (signal) => this.parts.of(source, files, signal)).catch(() => ({}));
  }

  async read(names) {
    const { mpv } = this;
    if (!mpv) return {};
    return Object.fromEntries((await Promise.all(names.map(async (n) => [n, await mpv.send(['get_property', n]).catch(() => null)]))).filter(([, v]) => v != null));
  }
  stats() { return this.read(STATS); }

  // Everything needed to look into a playback problem. No folder names, addresses or keys.
  async report(save) {
    const f = await this.read(FACTS);
    const show = (v) => (typeof v === 'object' ? JSON.stringify(v) : String(v));
    const clean = (f['track-list'] || []).map((t) => ({ type: t.type, codec: t.codec, lang: t.lang, selected: t.selected, external: t.external, w: t['demux-w'], h: t['demux-h'], channels: t['demux-channel-count'] }));
    const gpu = await app.getGPUInfo('basic').then((g) => (g.gpuDevice || []).map((d) => `${d.vendorId.toString(16)}:${d.deviceId.toString(16)}${d.active ? ' (active)' : ''}`).join(', '), () => '');
    const { hwdec, quality, ahead, addons } = this.settings();
    const text = [`LocalFlix ${app.getVersion()} playback report`, new Date().toISOString(), '',
      `System: ${os.version()} ${os.release()} ${os.arch()}`, `Processor: ${(os.cpus()[0] || {}).model} x${os.cpus().length}`, `Memory: ${Math.round(os.totalmem() / 2 ** 30)} GB`, `Graphics: ${gpu}`,
      `Settings: hwdec=${hwdec} quality=${quality} ahead=${ahead}MB addons=${addons.length}`,
      `Source: ${isPath(this.source || '') ? 'file' : 'network'} ${path.extname(String(this.source || '').split('?')[0])}`, '',
      ...Object.entries(f).map(([k, v]) => `${k}: ${show(k === 'track-list' ? clean : v)}`)].join('\r\n');
    if (!save) { clipboard.writeText(text); return true; }
    const r = await dialog.showSaveDialog(this.ui, { defaultPath: path.join(app.getPath('documents'), 'LocalFlix playback report.txt'), filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (!r.canceled) await fs.promises.writeFile(r.filePath, text);
    return !r.canceled;
  }

  async screenshot() {
    if (!this.mpv) return '';
    const dir = path.join(app.getPath('pictures'), 'LocalFlix');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `LocalFlix ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-')}.png`);
    await this.mpv.send(['screenshot-to-file', file, 'subtitles']);
    return file;
  }

  // Small picture for the seek bar. Files on disk only: a remote server should not be hit on every hover.
  async preview(t) {
    const src = this.source;
    if (!src || !isPath(src) || this.previewing) return '';
    this.previewing = true;
    try {
      const out = path.join(this.tempDir, 'seek-preview.jpg');
      await grab(src, out, { start: String(Math.max(0, Number(t) || 0)), width: 240 });
      return src === this.source ? `data:image/jpeg;base64,${(await fs.promises.readFile(out)).toString('base64')}` : '';
    } catch { return ''; } finally { this.previewing = false; }
  }

  windowAction(a) {
    if (a === 'pip') this.setMode('pip');
    else if (a === 'full') this.setMode('full');
    else if (a === 'fullscreen' && this.mode === 'pip') { this.setMode('full'); this.main.setFullScreen(true); }
    else if (a === 'fullscreen') this.main.setFullScreen(!this.main.isFullScreen());
    else if (a === 'minimize') this.main.minimize();
    else if (a === 'maximize') { if (this.main.isMaximized()) this.main.unmaximize(); else this.main.maximize(); }
  }

  async siblingSubs(url) {
    const p = providers.active();
    return p && !isPath(url) ? p.siblingSubtitles(url).catch(() => []) : [];
  }

  close() {
    if (!this.mode) return;
    this.mode = null;
    this.stopListening();
    if (this.mpv) { const m = this.mpv; this.mpv = null; m.quit(); }
    this.tell('end', {}); // the page saves progress, then reports back through player:finished
    this.ui.hide();
    this.video.hide();
    this.video.setAlwaysOnTop(false);
    this.ui.setAlwaysOnTop(false);
    this.video.setParentWindow(this.main);
    if (this.main.isFullScreen()) this.main.setFullScreen(false);
    this.main.focus();
  }

  dispose() {
    this.disposing = true;
    this.stopListening();
    this.mode = null;
    if (this.mpv) this.mpv.quit();
    for (const w of [this.ui, this.video]) if (w && !w.isDestroyed()) w.destroy();
  }
}

module.exports = { Player, isPath, STREAM };
