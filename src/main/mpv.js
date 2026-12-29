// mpv as a separate program: one process per playback session, controlled over its JSON IPC pipe,
// plus short one-shot runs that grab a frame and read a file's basic facts for the library.
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

function binary() {
  if (process.env.MPV_PATH) return process.env.MPV_PATH;
  if (process.platform !== 'win32') return 'mpv';
  const packed = process.resourcesPath && path.join(process.resourcesPath, 'mpv', 'mpv.exe');
  return packed && fs.existsSync(packed) ? packed : path.join(__dirname, '..', '..', 'vendor', 'mpv', 'mpv.exe');
}

// User configs and scripts are ignored so the app behaves the same on every computer.
const BASE = ['--no-config', '--load-scripts=no', '--ytdl=no', '--osc=no'];

const OBSERVE = [
  'time-pos', 'duration', 'pause', 'volume', 'mute', 'speed', 'track-list', 'aid', 'sid', 'secondary-sid', 'chapter-list', 'chapter',
  'seeking', 'paused-for-cache', 'demuxer-cache-time', 'cache-speed', 'eof-reached', 'sub-delay', 'audio-delay', 'sub-scale', 'sub-pos',
  'sub-color', 'panscan', 'video-aspect-override', 'video-rotate', 'deinterlace', 'brightness', 'contrast', 'saturation', 'gamma',
  'ab-loop-a', 'ab-loop-b', 'loop-file', 'hwdec-current', 'video-params', 'video-codec', 'audio-codec-name', 'container-fps', 'frame-drop-count',
  'video-bitrate', 'audio-device', 'audio-device-list', 'af', 'media-title', 'seekable', 'sub-speed', 'sub-outline-size', 'audio-channels',
];

// mpv cannot read inside app.asar, so package.json keeps this file outside of it.
const ON_TOP = path.join(__dirname, 'on-top.lua').replace('app.asar', 'app.asar.unpacked');

// Picture quality: how much work the graphics card does to scale and smooth the picture.
const QUALITY = { light: ['--profile=fast'], normal: [], high: ['--profile=high-quality'] };

class Mpv extends EventEmitter {
  // `ahead`: how much of a video is read in advance, in MB. `scripts`, `shaders`: files the user switched on, see addons.js.
  constructor({ wid, hwdec, quality = 'normal', ahead = 512, scripts = [], shaders = [] }) {
    super();
    this.pipe = process.platform === 'win32' ? `\\\\.\\pipe\\localflix-${crypto.randomUUID()}` : `/tmp/localflix-${crypto.randomUUID()}.sock`;
    this.pending = new Map();
    this.seq = 0;
    this.closed = false;
    this.proc = spawn(binary(), [
      ...BASE, ...(QUALITY[quality] || []), `--wid=${wid}`, `--input-ipc-server=${this.pipe}`, '--idle=yes', '--force-window=yes', '--keep-open=yes',
      '--terminal=no', '--input-default-bindings=no', '--input-vo-keyboard=no', '--input-cursor=no', '--cursor-autohide=no', '--osd-level=0',
      `--hwdec=${hwdec ? 'auto-safe' : 'no'}`, '--volume-max=200', '--audio-file-auto=no', '--sub-auto=fuzzy', '--slang=', '--subs-with-matching-audio=yes',
      '--cache=auto', `--demuxer-max-bytes=${ahead}MiB`, `--demuxer-max-back-bytes=${Math.round(ahead / 4)}MiB`, '--demuxer-readahead-secs=300', '--network-timeout=20',
      '--audio-client-name=LocalFlix', '--screenshot-format=png',
      ...[ON_TOP, ...scripts].map((f) => `--scripts-append=${f}`), ...shaders.map((f) => `--glsl-shaders-append=${f}`),
    ], { windowsHide: true, stdio: 'ignore' });
    this.proc.on('error', (e) => this.end(e.code === 'ENOENT' ? 'The mpv player is missing. Reinstall LocalFlix.' : e.message));
    this.proc.on('exit', () => this.end('The player stopped unexpectedly.'));
    this.ready = this.connect();
    this.ready.catch(() => {});
  }

  end(reason) {
    if (this.closed) return;
    this.closed = true;
    for (const { reject } of this.pending.values()) reject(new Error(reason));
    this.pending.clear();
    if (this.sock) this.sock.destroy();
    this.emit('gone', reason);
  }

  async connect() {
    const deadline = Date.now() + 10000;
    while (!this.closed) { // the pipe appears a moment after the process starts
      try {
        this.sock = await new Promise((resolve, reject) => {
          const s = net.connect(this.pipe, () => { s.off('error', reject); resolve(s); });
          s.once('error', reject);
        });
        break;
      } catch (e) {
        if (Date.now() > deadline) throw new Error('The player did not start.');
        await new Promise((r) => setTimeout(r, 40));
      }
    }
    if (this.closed) throw new Error('The player stopped unexpectedly.');
    this.sock.on('error', () => {});
    let buf = '';
    this.sock.setEncoding('utf8');
    this.sock.on('data', (d) => {
      const lines = (buf + d).split('\n');
      buf = lines.pop();
      for (const l of lines) if (l.trim()) { try { this.onMessage(JSON.parse(l)); } catch (e) { console.error('[mpv]', e.message); } }
    });
    OBSERVE.forEach((name, i) => this.send(['observe_property', i + 1, name]).catch(() => {}));
  }

  onMessage(m) {
    if (m.request_id && this.pending.has(m.request_id)) {
      const { resolve, reject } = this.pending.get(m.request_id);
      this.pending.delete(m.request_id);
      if (m.error === 'success') resolve(m.data); else reject(new Error(m.error));
    } else if (m.event) this.emit('event', m);
  }

  send(command) {
    return new Promise((resolve, reject) => {
      if (this.closed || !this.sock) return reject(new Error('The player is not running.'));
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      this.sock.write(JSON.stringify({ command, request_id: id }) + '\n');
    });
  }

  quit() {
    if (this.closed) return;
    this.send(['quit']).catch(() => {});
    const { proc } = this;
    const t = setTimeout(() => proc.kill(), 1500);
    proc.once('exit', () => clearTimeout(t));
    this.end('closed');
  }
}

// Saves one frame of `file` to `out` (jpg) and resolves { duration, width, height, codec }.
let grabId = 0;
function grab(file, out, { start = '18%', width = 640 } = {}) {
  const dir = `${out}.${process.pid}-${++grabId}`;
  return new Promise((resolve, reject) => {
    execFile(binary(), [
      ...BASE, '--ao=null', '--aid=no', '--sid=no', '--sub-auto=no', '--hwdec=no', '--vo=image', '--vo-image-format=jpg', '--vo-image-jpeg-quality=84',
      `--vo-image-outdir=${dir}`, '--frames=1', `--start=${start}`, `--vf=scale=${width}:-2`, '--hr-seek=no',
      '--term-playing-msg=LF|${=duration}|${width}|${height}|${video-format}|', '--', file,
    ], { timeout: 30000, windowsHide: true }, async (err, stdout) => {
      try {
        const m = /LF\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|/.exec(stdout || '');
        const shots = await fs.promises.readdir(dir).catch(() => []);
        if (shots.length) await fs.promises.rename(path.join(dir, shots[0]), out);
        if (!m && !shots.length) throw err || new Error('Unreadable video');
        resolve({ frame: shots.length > 0, duration: Number(m && m[1]) || 0, width: Number(m && m[2]) || 0, height: Number(m && m[3]) || 0, codec: (m && /^\w+$/.test(m[4]) && m[4]) || '' });
      } catch (e) { reject(e); } finally { fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {}); }
    });
  });
}

// Reads a whole file without showing it. Resolves the problems mpv reported; none means it is intact.
// Picture and sound are read apart: together, mpv would wait at a gap in the file for one to catch up.
async function verify(file, signal) {
  const read = (options) => new Promise((resolve, reject) => {
    execFile(binary(), [...BASE, '--vo=null', '--ao=null', '--ao-null-untimed=yes', '--untimed', '--sid=no', '--sub-auto=no', '--audio-display=no', '--hwdec=no', '--msg-level=all=error', ...options, '--', file],
      { windowsHide: true, signal, maxBuffer: 32e6 }, (e, out, err) => {
        if (signal && signal.aborted) { reject(new Error('Stopped')); return; }
        const lines = `${out}\n${err}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        resolve(lines.length || !e ? lines : ['The file could not be opened.']);
      });
  });
  return [...new Set((await Promise.all([read(['--aid=no']), read(['--vid=no'])])).flat())];
}

module.exports = { verify, Mpv, grab, binary, BASE };
