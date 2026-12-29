// Listens to the soundtrack of a file on disk, to
//   - line up a subtitle file with the voices (syncSubtitle), and
//   - find the opening that two episodes of a series share (findIntro).
// mpv decodes the sound to plain samples; everything else happens here, on this computer.
const { execFile } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { binary, BASE } = require('./mpv');

const RATE = 8000;

// The sound of `file` as 16-bit mono samples. `band` keeps only the frequencies of speech.
async function samples(file, { start = 0, length = 0, band = false, signal } = {}) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'localflix-sound-'));
  const out = path.join(dir, 'sound.pcm');
  try {
    await new Promise((resolve, reject) => {
      execFile(binary(), [
        ...BASE, '--no-video', '--sid=no', '--sub-auto=no', '--audio-display=no', '--ao=pcm', `--ao-pcm-file=${out}`, '--ao-pcm-waveheader=no',
        `--audio-samplerate=${RATE}`, '--audio-channels=mono', '--audio-format=s16', ...(band ? ['--af=lavfi=[highpass=f=250,lowpass=f=3000]'] : []),
        ...(start ? [`--start=${start}`] : []), ...(length ? [`--length=${length}`] : []), '--', file,
      ], { windowsHide: true, timeout: 10 * 60000, signal }, (e) => (e ? reject(e) : resolve()));
    });
    const buf = await fs.promises.readFile(out);
    return new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1);
  } catch (e) {
    if (signal && signal.aborted) throw new Error('Stopped');
    throw new Error('The sound of this video could not be read.');
  } finally { fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {}); }
}
const breathe = () => new Promise((r) => setImmediate(r)); // long sums run in slices, so the app stays responsive

/* ---------- subtitles ---------- */
// The times of all lines in .srt, .vtt, .ass and .ssa, as [start, end] in seconds.
function cues(text) {
  const out = [];
  const time = (h, m, s, f) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(`0.${f}`);
  for (const m of text.matchAll(/(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/g)) out.push([time(m[1], m[2], m[3], m[4]), time(m[5], m[6], m[7], m[8])]);
  if (!out.length) for (const m of text.matchAll(/^Dialogue:[^,]*,(\d+):(\d{2}):(\d{2})\.(\d{2}),(\d+):(\d{2}):(\d{2})\.(\d{2})/gm)) out.push([time(m[1], m[2], m[3], m[4]), time(m[5], m[6], m[7], m[8])]);
  return out.filter(([a, b]) => b > a && b - a < 20).sort((x, y) => x[0] - y[0]);
}

const STEP = 0.02; // seconds per loudness value
// How much louder than its surroundings (about 20 s) each moment is, summed up so that any span is one subtraction.
function loudness(pcm) {
  const n = Math.round(RATE * STEP);
  const len = Math.floor(pcm.length / n);
  const level = new Float64Array(len);
  for (let i = 0; i < len; i++) { let e = 0; for (let j = i * n; j < (i + 1) * n; j++) e += pcm[j] * pcm[j]; level[i] = Math.log10(e / n + 30); }
  const sum = new Float64Array(len + 1);
  for (let i = 0; i < len; i++) sum[i + 1] = sum[i] + level[i];
  const half = Math.round(10 / STEP);
  const total = new Float64Array(len + 1);
  for (let i = 0; i < len; i++) {
    const a = Math.max(0, i - half), b = Math.min(len, i + half);
    total[i + 1] = total[i] + Math.max(-1, Math.min(1, level[i] - (sum[b] - sum[a]) / (b - a)));
  }
  return total;
}

// Subtitles made for another frame rate drift: they are also tried at these speeds.
const RATIOS = [1, 25 / 23.976, 23.976 / 25, 25 / 24, 24 / 25, 24 / 23.976, 23.976 / 24];
const REACH = 90; // seconds a subtitle may be off

// Finds { delay, speed } so that  video time = subtitle time × speed + delay.  null: no clear answer.
async function align(total, list) {
  const len = total.length - 1;
  const reach = Math.round(REACH / STEP);
  let best = null;
  for (const speed of RATIOS) {
    const spans = list.map(([a, b]) => [Math.round((a * speed) / STEP), Math.round((b * speed) / STEP)]);
    const score = new Float64Array(2 * reach + 1);
    for (let lag = -reach; lag <= reach; lag++) {
      let s = 0;
      for (const [a, b] of spans) {
        const x = a + lag, y = b + lag;
        if (y <= 0 || x >= len) continue;
        s += total[y > len ? len : y] - total[x < 0 ? 0 : x];
      }
      score[lag + reach] = s;
    }
    await breathe();
    let top = 0; let mean = 0; let sq = 0;
    for (let i = 0; i < score.length; i++) { if (score[i] > score[top]) top = i; mean += score[i]; sq += score[i] * score[i]; }
    mean /= score.length;
    const sure = (score[top] - mean) / Math.sqrt(sq / score.length - mean * mean || 1);
    // The original speed wins unless another one is clearly better.
    if (!best || score[top] > best.score * 1.08) best = { score: score[top], sure, speed, delay: (top - reach) * STEP };
  }
  return best && best.sure > 4.2 && best.score > 0 ? { delay: Math.round(best.delay * 100) / 100, speed: best.speed, sure: best.sure } : null;
}

async function syncSubtitle(video, subtitle, signal) {
  const raw = await fs.promises.readFile(subtitle);
  const text = raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8');
  const list = cues(text);
  if (list.length < 8) throw new Error('This subtitle has too few lines to compare.');
  const found = await align(loudness(await samples(video, { band: true, signal })), list);
  if (!found) throw new Error('No clear match. This subtitle may belong to another version of the video.');
  return found;
}

/* ---------- openings ---------- */
const FRAME = 4096;
const HOP = 512;
const HOP_S = HOP / RATE;
const cos = new Float64Array(FRAME / 2).map((_, i) => Math.cos((2 * Math.PI * i) / FRAME));
const sin = new Float64Array(FRAME / 2).map((_, i) => -Math.sin((2 * Math.PI * i) / FRAME));
const hann = new Float64Array(FRAME).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
function fft(re, im) {
  for (let i = 1, j = 0; i < FRAME; i++) {
    let bit = FRAME >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= FRAME; size <<= 1) {
    const half = size >> 1; const step = FRAME / size;
    for (let i = 0; i < FRAME; i += size) for (let j = 0; j < half; j++) {
      const c = cos[j * step], s = sin[j * step], a = i + j, b = a + half;
      const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}
// 32 bits per moment: does the energy between neighbouring tones rise or fall compared to the moment before?
const EDGES = Array.from({ length: 34 }, (_, i) => Math.round((300 * (2000 / 300) ** (i / 33) * FRAME) / RATE));
async function fingerprint(pcm) {
  const n = Math.max(0, Math.floor((pcm.length - FRAME) / HOP));
  const out = new Int32Array(n);
  const quiet = new Uint8Array(n);
  const re = new Float64Array(FRAME), im = new Float64Array(FRAME);
  let prev = new Float64Array(33);
  for (let i = 0; i < n; i++) {
    let loud = 0;
    for (let j = 0; j < FRAME; j++) { const v = pcm[i * HOP + j]; re[j] = v * hann[j]; loud += v * v; }
    im.fill(0);
    quiet[i] = loud / FRAME < 400 ? 1 : 0;
    fft(re, im);
    const band = new Float64Array(33);
    for (let b = 0; b < 33; b++) for (let k = EDGES[b]; k < Math.max(EDGES[b] + 1, EDGES[b + 1]); k++) band[b] += re[k] * re[k] + im[k] * im[k];
    let bits = 0;
    for (let b = 0; b < 32; b++) if (band[b] - band[b + 1] - (prev[b] - prev[b + 1]) > 0) bits |= 1 << b;
    out[i] = bits;
    prev = band;
    if (i % 400 === 399) await breathe();
  }
  return { bits: out, quiet };
}
const ones = (x) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

// The longest stretch both prints share: { a: [from, to], b: [from, to] } in seconds, or null.
async function shared(p, q, { min = 15, max = 200 } = {}) {
  let best = { len: 0 };
  const WINDOW = 32; // about 2 seconds are compared at a time, which forgives single differences
  for (let off = -(q.bits.length - 1); off < p.bits.length; off++) {
    const from = Math.max(0, off), to = Math.min(p.bits.length, q.bits.length + off);
    if (to - from <= WINDOW) continue;
    let diff = 0; let start = -1;
    const d = (i) => (p.quiet[i] || q.quiet[i - off] ? 16 : ones(p.bits[i] ^ q.bits[i - off]));
    for (let i = from; i < to; i++) {
      diff += d(i);
      if (i - from < WINDOW) continue;
      diff -= d(i - WINDOW);
      const same = diff / WINDOW < 10.5; // unrelated sound differs in about 16 of 32 bits
      if (same && start < 0) start = i - WINDOW + 1;
      if (start >= 0 && (!same || i === to - 1)) { if (i - start > best.len) best = { len: i - start, start, off }; start = -1; }
    }
    if (off % 256 === 0) await breathe();
  }
  const secs = best.len * HOP_S;
  if (secs < min || secs > max) return null;
  const at = (i) => Math.round(i * HOP_S * 10) / 10;
  return { a: [at(best.start), at(best.start + best.len)], b: [at(best.start - best.off), at(best.start - best.off + best.len)] };
}

// The opening and the closing music that an episode shares with another one, looked for in the first ten
// and the last five minutes. { intro: [from, to] in seconds, credits: the same, counted back from the end } — each may be missing.
async function findParts(file, other, signal) {
  const part = async (options) => {
    const a = await samples(file, { ...options, signal });
    const hit = await shared(await fingerprint(a), await fingerprint(await samples(other, { ...options, signal })));
    return hit && { from: hit.a[0], to: hit.a[1], length: a.length / RATE };
  };
  const found = {};
  const intro = await part({ length: 600 });
  if (intro) found.intro = [intro.from, intro.to];
  const end = await part({ start: -300 });
  if (end) found.credits = [end.from, end.to].map((t) => Math.round((end.length - t) * 10) / 10);
  return found;
}

// Results are kept, because listening to two episodes takes a while.
class Parts {
  constructor(file) {
    this.file = file;
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* nothing found yet */ }
  }

  // `others`: episodes to compare with, the best candidate first. Files that are only online (OneDrive) are left
  // alone: reading them would download them.
  async of(file, others, signal) {
    const stat = (f) => fs.promises.stat(f).then((s) => (s.size > 0 && s.blocks === 0 ? null : s), () => null);
    const me = await stat(file);
    if (!me) return {};
    const id = createHash('sha1').update(`${file}|${me.size}|${me.mtimeMs}`).digest('hex').slice(0, 20);
    if (Object.hasOwn(this.data, id)) return this.data[id];
    let other = null;
    for (const o of others) if (o !== file && await stat(o)) { other = o; break; }
    if (!other) return {};
    const found = await findParts(file, other, signal);
    this.data[id] = found;
    const keys = Object.keys(this.data);
    for (const k of keys.slice(0, Math.max(0, keys.length - 5000))) delete this.data[k];
    await fs.promises.writeFile(this.file, JSON.stringify(this.data));
    return found;
  }
}

module.exports = { syncSubtitle, findParts, Parts, cues, loudness, align, fingerprint, shared, samples };
