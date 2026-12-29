// Player controls. The picture is drawn by mpv in the window underneath; this page is transparent and
// talks to mpv through the main process: `M` mirrors mpv's properties, set()/command() change them.
import { icon } from './icons.js';
import { esc, art, fmtTime, toast, histKey, epTag } from './util.js';
import { SHORTCUTS, keyOf, keyName } from './keys.js';

const api = window.lf.player;
const root = document.getElementById('player');
const phone = window.lf.phone; // LocalCast Share: touch instead of a mouse, see phone.js
const $ = (sel) => root.querySelector(sel);

const LANGS = { eng: 'English', en: 'English', hin: 'Hindi', hi: 'Hindi', ben: 'Bengali', bn: 'Bengali', tam: 'Tamil', ta: 'Tamil', tel: 'Telugu', te: 'Telugu', mal: 'Malayalam', ml: 'Malayalam', kan: 'Kannada', kn: 'Kannada', jpn: 'Japanese', ja: 'Japanese', kor: 'Korean', ko: 'Korean', spa: 'Spanish', es: 'Spanish', fre: 'French', fra: 'French', fr: 'French', ger: 'German', deu: 'German', de: 'German', ita: 'Italian', it: 'Italian', chi: 'Chinese', zho: 'Chinese', zh: 'Chinese', rus: 'Russian', ru: 'Russian', por: 'Portuguese', pt: 'Portuguese', ara: 'Arabic', ar: 'Arabic', tur: 'Turkish', tr: 'Turkish', urd: 'Urdu', ur: 'Urdu', ind: 'Indonesian', id: 'Indonesian', tha: 'Thai', th: 'Thai' };
const langName = (code) => (code && code !== 'und' ? LANGS[code.toLowerCase()] || code.toUpperCase() : 'Unknown language');
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const ASPECTS = [['-1', 'Original'], ['16:9', '16:9'], ['4:3', '4:3'], ['21:9', '21:9'], ['1:1', '1:1']];
const SUB_COLORS = [['#FFFFFF', 'White'], ['#FFE14D', 'Yellow'], ['#7CE0FF', 'Cyan'], ['#9BF59B', 'Green']];
const SUB_LANGS = [['en', 'English'], ['bn', 'Bengali'], ['hi', 'Hindi'], ['ar', 'Arabic'], ['zh', 'Chinese'], ['nl', 'Dutch'], ['fr', 'French'], ['de', 'German'], ['id', 'Indonesian'], ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['ms', 'Malay'], ['ml', 'Malayalam'], ['fa', 'Persian'], ['pl', 'Polish'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['es', 'Spanish'], ['ta', 'Tamil'], ['te', 'Telugu'], ['th', 'Thai'], ['tr', 'Turkish'], ['ur', 'Urdu'], ['vi', 'Vietnamese'], ['', 'Any language']];
const SUB_FONTS = [['', 'Standard'], ['Arial', 'Arial'], ['Verdana', 'Verdana'], ['Trebuchet MS', 'Trebuchet'], ['Georgia', 'Georgia'], ['Consolas', 'Consolas']];
const SUB_LOOKS = { // ready-made styles: preference -> value
  Standard: { subColor: '#FFFFFF', subBox: false, subScale: 1, subOutline: 1.65, subShadow: 0 },
  Cinema: { subColor: '#FFE14D', subBox: false, subScale: 1, subOutline: 1.2, subShadow: 1 },
  'Easy to read': { subColor: '#FFFFFF', subBox: true, subScale: 1.25, subOutline: 0, subShadow: 0 },
  Quiet: { subColor: '#FFFFFF', subBox: false, subScale: 0.8, subOutline: 1, subShadow: 0 },
};
const SUB_PROPS = { subColor: 'sub-color', subScale: 'sub-scale', subPos: 'sub-pos', subOutline: 'sub-outline-size', subShadow: 'sub-shadow-offset', subFont: 'sub-font' };
const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const EQS = { Flat: [], Bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0], Treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6], Voice: [-4, -3, -2, 0, 2, 4, 4, 3, 0, -2], 'Small speakers': [-6, -3, 2, 3, 1, 0, 1, 2, 3, 2], Headphones: [3, 3, 1, 0, -1, 0, 1, 2, 3, 3] };
const PICTURE = { brightness: 0, contrast: 0, saturation: 0, gamma: 0, panscan: 0, 'video-rotate': 0, 'video-aspect-override': '-1', deinterlace: false };
const LOOKS = { Normal: [0, 0, 0, 0], Vivid: [0, 7, 18, 0], Soft: [0, -7, -5, 5], 'Dark scenes': [2, 0, 0, 16] };
// All sound filters together, as one mpv filter.
const soundFilter = () => {
  const list = BANDS.map((f, i) => (prefs.eq[i] ? `equalizer=f=${f}:t=o:w=1:g=${prefs.eq[i]}` : '')).filter(Boolean);
  if (prefs.voice) list.push('equalizer=f=140:t=o:w=2:g=-5', 'equalizer=f=2600:t=o:w=2:g=5');
  if (prefs.night) list.push('dynaudnorm=f=250:g=15');
  return list.length ? `lavfi=[${list.join(',')}]` : '';
};

let P = null; // the current session
let M = {}; // mpv properties
let prefs = {};
let settings = {};
let history = {};
let allMarks = {};
let pip = false;
let fullscreen = false;

const set = (name, value) => { M[name] = value; return api.set(name, value).catch((e) => toast(e.message, 'err')); };
const command = (...args) => api.command(args).catch(() => {});
const savePrefs = (p) => { Object.assign(prefs, p); window.lf.store.setPrefs(p); };
// A language choice becomes the profile's default and is also remembered for this movie or series.
function pickFor(choice) {
  Object.assign(P.mine, choice);
  const titles = { ...prefs.titles };
  delete titles[P.post.id]; // re-added last, so the oldest go first
  titles[P.post.id] = P.mine;
  for (const id of Object.keys(titles).slice(0, -400)) delete titles[id];
  const defaults = Object.fromEntries(['audioLang', 'subLang'].filter((k) => k in choice).map((k) => [k, choice[k]]));
  savePrefs({ ...defaults, titles });
}
// The timing of the subtitle belongs to this one video. `rate`: for subtitles made for another frame rate.
function setSubDelay(v, rate = M['sub-speed'] || 1) {
  const key = histKey(P.post.id, P.item);
  const keep = (map, value, normal) => { const next = { ...map, [key]: value }; if (value === normal) delete next[key]; return next; };
  pickFor({ delays: keep(P.mine.delays, v, 0), rates: keep(P.mine.rates, rate, 1) });
}
// Picture settings belong to the title: an old film may need more brightness, the next one not.
function savePicture() {
  const picture = Object.fromEntries(Object.entries(PICTURE).map(([k, normal]) => [k, M[k] ?? normal]).filter(([k, v]) => String(v) !== String(PICTURE[k])));
  pickFor({ picture });
}
const pos = () => P.drag ?? P.seekTo ?? M['time-pos'] ?? 0;
const dur = () => M.duration || 0;
const live = () => Boolean(P && P.ready && !dur());

/* ---------------- session ---------------- */
api.onMessage(({ type, data }) => {
  if (type === 'session') start(data);
  else if (type === 'window') onWindow(data);
  else if (!P) return;
  else if (type === 'prop') onProp(data.name, data.data);
  else if (type === 'loaded') onLoaded();
  else if (type === 'error') showError(data);
  else if (type === 'key' && ACTIONS[data]) { ACTIONS[data](); showUi(); } // the play and skip keys of a remote control
  else if (type === 'end') { finish(); api.finished(); }
});

// `queue`: sessions of the same shape that follow this one, used by collections.
async function start({ post, items, index, startAt, queue = [] }) {
  if (P) finish();
  const s = await window.lf.store.get();
  prefs = s.prefs;
  history = s.history;
  allMarks = s.marks || {};
  settings = s.settings;
  document.documentElement.dataset.theme = 'dark';
  M = {};
  P = { post, items, queue, item: null, acc: 0, sleep: null };
  buildKeys();
  render();
  loadItem(items[index], startAt);
}

// Saves everything and clears the page. The windows are closed by the main process.
function finish() {
  saveProgress(true);
  flushWatch();
  clearTimeout(P.uiTimer); clearTimeout(P.nextTimer); clearTimeout(P.sleepTimer); clearInterval(P.statsTimer);
  P = null;
  root.innerHTML = '';
  root.className = 'player';
}

async function loadItem(item, startAt = 0) {
  saveProgress(true);
  flushWatch();
  const s = P;
  clearTimeout(P.nextTimer);
  Object.assign(P, { skipLabel: '', parts: [], skipped: new Set(), syncing: false, item, ready: false, ended: false, lastSave: 0, nextQueued: false, noNext: false, seekTo: null, drag: null, external: [], counted: false, watched: 0, lastPos: null, wantStart: startAt, find: null });
  M['time-pos'] = undefined; M.duration = undefined; M['track-list'] = [];
  const { post } = P;
  const mine = { audioLang: prefs.audioLang, subLang: prefs.subLang, delays: {}, rates: {}, ...prefs.titles[post.id] };
  P.mine = mine;
  const sub = post.type === 'series' ? `${epTag(post, item)} · ${item.title}` : [post.year, post.quality].filter(Boolean).join(' · ');
  $('#title').textContent = post.name;
  $('#sub').textContent = sub;
  $('#coverTitle').textContent = post.name;
  $('#coverSub').textContent = sub;
  $('#pipTitle').textContent = post.type === 'series' ? `${post.name} · ${epTag(post, item)}` : post.name;
  $('#error').innerHTML = ''; $('#upnext').innerHTML = ''; $('#skip').innerHTML = '';
  $('#cover').classList.remove('gone');
  root.classList.add('busy');
  $('#next').hidden = !nextUp();
  $('#prev').hidden = P.items.length < 2;
  closePanel();
  draw();
  try {
    const r = await api.load(item.url, {
      start: startAt,
      props: {
        speed: M.speed || 1, volume: Math.round((mine.volume ?? prefs.volume ?? 1) * 100), 'sub-scale': prefs.subScale ?? 1, 'sub-pos': prefs.subPos ?? 96,
        'sub-color': prefs.subColor || '#FFFFFF', 'sub-border-style': prefs.subBox ? 'background-box' : 'outline-and-shadow',
        'sub-font': prefs.subFont || 'sans-serif', 'sub-outline-size': prefs.subOutline ?? 1.65, 'sub-shadow-offset': prefs.subShadow || 0,
        ...PICTURE, ...mine.picture, af: soundFilter(), 'audio-channels': prefs.channels || 'auto-safe',
        'sub-delay': mine.delays[histKey(post.id, item)] || 0, 'sub-speed': mine.rates[histKey(post.id, item)] || 1, 'audio-delay': 0, 'ab-loop-a': 'no', 'ab-loop-b': 'no', sid: mine.subLang ? 'auto' : 'no', aid: 'auto',
        alang: mine.audioLang || '', slang: mine.subLang && mine.subLang !== 'und' ? mine.subLang : '',
      },
    });
    if (s !== P || P.item !== item) return;
    P.local = r.local;
  } catch (e) { if (s === P) showError(e.message); return; }
  api.siblingSubs(item.url).then((list) => { if (s === P && P.item === item) { P.external = list || []; if (P.panel === 'subs') openPanel('subs', true); } }).catch(() => {});
}

function onLoaded() {
  P.ready = true;
  $('#cover').classList.add('gone');
  root.classList.remove('busy');
  showUi();
  const { item } = P;
  setTimeout(() => { if (P && P.item === item && P.ready) autoSubs().catch(() => {}); }, 1200);
  setTimeout(() => { if (P && P.item === item && P.ready) findParts().catch(() => {}); }, 2500); // by then all tracks are listed
}

// Where the opening and the credits are: from the chapter names, or by listening for the music that
// episodes of a season share.
async function findParts() {
  const { item, post, items } = P;
  const ch = M['chapter-list'] || [];
  const named = (re) => { const i = ch.findIndex((c) => re.test(c.title || '')); return i < 0 ? null : [ch[i].time, ch[i + 1] ? ch[i + 1].time : dur()]; };
  let intro = named(/^\W*(intro|opening|op|title sequence|opening credits)\W*\d*$/i);
  let credits = named(/^\W*((end|closing)? ?credits|ending|outro|ed)\W*\d*$/i);
  const at = items.indexOf(item);
  if (!(intro && credits) && post.type === 'series' && P.local && items.length > 1 && !live()) {
    const near = items.map((x, i) => [x, Math.abs(i - at) + (x.season === item.season ? 0 : 1000)]).filter(([x]) => x !== item && !x.missing).sort((a, b) => a[1] - b[1]).map(([x]) => x.url);
    const found = await api.episodeParts(near.slice(0, 6));
    if (!P || P.item !== item) return;
    if (!intro) intro = found.intro;
    if (!credits && found.credits) credits = found.credits.map((t) => dur() - t);
  }
  P.parts = [intro && { kind: 'intro', from: intro[0], to: intro[1] }, credits && { kind: 'credits', from: credits[0], to: credits[1] }].filter((x) => x && x.to - x.from > 5);
  drawChapters();
}
const partAt = (t) => P.parts.find((x) => t >= x.from && t < x.to - 2);
const isEnd = (part) => Boolean(part && part.kind === 'credits' && dur() - part.to < 20); // nothing comes after these credits
function skipPart() {
  const part = P.ready && partAt(pos());
  if (!part) return;
  P.skipped.add(part);
  if (isEnd(part)) { if (nextUp()) playNext(); else seekTo(dur()); } else seekTo(part.to);
}

// Subtitles are on, but this video has none in the viewer's language: take the best match online.
async function autoSubs() {
  const { post, item, mine } = P;
  const lang = mine.subLang;
  if (!settings.autoSubs || !lang || lang === 'und' || live() || tracks('sub').some((t) => langName(t.lang) === langName(lang))) return;
  if (!(await window.lf.apps.list()).some((s) => s.group === 'subtitles' && s.enabled)) return;
  const two = (SUB_LANGS.find(([v, l]) => v && l === langName(lang)) || [''])[0];
  if (!two) return;
  const found = (await window.lf.subs.search({ ...searchFacts(), lang: two })).flatMap((g) => g.items);
  const best = found.find((x) => x.exact) || found.find((x) => !x.ai && !x.forced);
  if (!best || !P || P.item !== item || P.find) return;
  await window.lf.subs.use(best.id);
  if (P && P.item === item) toast(`${langName(two)} subtitle found for ${post.name}`);
}

function showError(msg) {
  P.ready = false;
  root.classList.remove('busy');
  if (pip) api.window('full');
  $('#error').innerHTML = `<div class="p-error" role="alert">${icon('alert', 44)}<h2>Can’t play this title</h2><p>${esc(msg)}</p>
    <div class="acts"><button class="btn btn-primary btn-sm" data-a="retry">Try again</button><button class="btn btn-glass btn-sm" data-a="close">Close</button></div></div>`;
  showUi();
}

/* ---------------- mpv state ---------------- */
function onProp(name, value) {
  M[name] = value;
  switch (name) {
    case 'time-pos': onTime(value); break;
    case 'pause': syncPlay(); if (value) showUi(); break;
    case 'volume': case 'mute': syncVolume(); break;
    case 'speed': $('#speed').textContent = value && Math.abs(value - 1) > 0.001 ? `${+value.toFixed(2)}×` : ''; break;
    case 'seeking': if (!value) P.seekTo = null; break;
    case 'paused-for-cache': root.classList.toggle('busy', Boolean(value) || !P.ready); break;
    case 'eof-reached': if (value && P.ready) onEnd(); break;
    case 'sid': $('#ccBtn').classList.toggle('on', Boolean(value)); break;
    case 'chapter-list': drawChapters(); break;
    case 'duration': drawChapters(); draw(); break;
    case 'ab-loop-a': case 'ab-loop-b': draw(); break;
  }
  if (P.panel && !['find', 'marks', 'eq'].includes(P.panel) && !P.sliding && ['track-list', 'aid', 'sid', 'secondary-sid', 'chapter', 'speed', 'sub-delay', 'audio-delay', 'video-params', 'hwdec-current', 'audio-device-list'].includes(name)) openPanel(P.panel, true);
}

function onTime(t) {
  if (t == null) return;
  const step = P.lastPos == null ? 0 : t - P.lastPos;
  P.lastPos = t;
  if (P.ready && step > 0 && step < 1 + 0.5 * (M.speed || 1)) { // real playback, not a jump
    const real = step / (M.speed || 1);
    P.acc += real; P.watched += real;
    if (!P.counted && P.watched >= Math.min(60, dur() ? dur() * 0.5 : 60)) { P.counted = true; flushWatch(true); }
    else if (P.acc >= 30) flushWatch();
  }
  draw();
  saveProgress();
  const next = nextUp();
  const part = P.ready ? partAt(t) : null;
  if (part && prefs.autoSkip && step > 0 && !isEnd(part) && !P.skipped.has(part)) { skipPart(); toast(part.kind === 'intro' ? 'Intro skipped' : 'Credits skipped'); return; }
  const offer = next && prefs.autoNext !== false && !P.noNext && P.ready && dur() > 300 && (dur() - t < 25 || isEnd(part));
  if (offer && !$('#upnext').innerHTML) offerNext(next, 12);
  const label = part && !offer && !$('#upnext').innerHTML && !(isEnd(part) && !next) ? (part.kind === 'intro' ? 'Skip intro' : 'Skip credits') : '';
  if (label !== P.skipLabel) { P.skipLabel = label; $('#skip').innerHTML = label ? `<button class="btn btn-primary skip-part" data-a="skipPart">${icon('next', 16)} ${label}</button>` : ''; }
}

function onEnd() {
  if (P.ended) return;
  P.ended = true;
  saveProgress(true);
  const next = nextUp();
  if (P.sleep === 'end') { api.close(); return; }
  if (next && prefs.autoNext !== false && !P.noNext) playNext();
  else if (!next) api.close();
  else showUi();
}

function offerNext(next, seconds) {
  $('#upnext').innerHTML = `<div class="upnext"><small>Up next</small><b>${esc(next.label)}</b>
    <div class="acts"><button class="btn btn-primary btn-sm" data-a="next"><i style="animation-duration:${seconds}s"></i>${icon('play', 14)}<span>Play now</span></button>
    <button class="btn btn-glass btn-sm" data-a="stay">Watch credits</button></div></div>`;
  P.nextTimer = setTimeout(playNext, seconds * 1000);
}

/* ---------------- progress, history, statistics ---------------- */
const indexNow = () => P.items.indexOf(P.item);
const nextItem = () => (P.post.type === 'series' ? P.items[indexNow() + 1] : null);
// What follows: the next episode, or the next title of the collection.
const nextUp = () => {
  const item = nextItem();
  if (item) return { item, label: `${epTag(P.post, item)} · ${item.title}` };
  return P.queue.length ? { session: { ...P.queue[0], queue: P.queue.slice(1) }, label: P.queue[0].post.name } : null;
};

function entryFor(item, position, duration, completed) {
  const p = P.post;
  return {
    key: histKey(p.id, item), postId: p.id, type: p.type, name: p.name, image: p.image, imageSm: p.imageSm, backdrop: p.backdrop || '', ftp: p.ftp,
    quality: p.quality, year: p.year, season: item.season, episode: item.episode, epTitle: item.title, url: item.url, position, duration, completed,
  };
}
const store = (e) => { history[e.key] = { ...history[e.key], ...e }; window.lf.store.upsertHistory(e); };

function saveProgress(force = false) {
  if (!P || !P.item || !P.ready) return;
  const t = M['time-pos'] || 0;
  const now = Date.now();
  if ((!force && now - P.lastSave < 5000) || t < 3) return;
  P.lastSave = now;
  const d = dur();
  const completed = d > 0 && (t / d > 0.94 || (d > 600 && d - t < 45) || isEnd(partAt(t)));
  store(entryFor(P.item, completed ? d : t, d, completed));
  const next = completed && nextItem();
  if (next && !P.nextQueued) { // "Continue watching" then offers the next episode
    P.nextQueued = true;
    const h = history[histKey(P.post.id, next)];
    if (!h || h.completed) store(entryFor(next, 0, 0, false));
  }
}

function flushWatch(play = false) {
  if (!P || (P.acc < 1 && !play)) return;
  const p = P.post;
  const cats = p.genres && p.genres.length ? p.genres : (p.categories || []).filter((c) => c.type === 'main' && c.name !== 'Featured Post').map((c) => c.name);
  window.lf.store.addWatch({ seconds: P.acc, play, cats, name: p.name, imageSm: p.imageSm || p.image || '', postId: p.id, type: p.type });
  P.acc = 0;
}

function playItem(item) {
  if (!item) return;
  const h = history[histKey(P.post.id, item)];
  loadItem(item, h && !h.completed ? h.position : 0);
}
function playNext() {
  const next = P && nextUp();
  if (!next) return;
  if (next.item) { playItem(next.item); return; }
  const h = history[histKey(next.session.post.id, next.session.items[next.session.index])];
  start({ ...next.session, startAt: h && !h.completed ? h.position : 0 });
}
function playPrev() { if (pos() > 5 || indexNow() < 1) seekTo(0); else playItem(P.items[indexNow() - 1]); }

/* ---------------- page ---------------- */
function render() {
  const { post } = P;
  const cover = post.backdrop || post.imageFull || post.image || art(post.name);
  const key = (id) => { const k = keyOf(id, prefs.keys); return k ? ` (${keyName(k)})` : ''; };
  const btn = (a, ic, title, extra = '', size = 23) => `<button class="pbtn" data-a="${a}" ${extra} title="${title}" aria-label="${title}">${icon(ic, size)}</button>`;
  root.innerHTML = `
    <div class="p-cover" id="cover"><img src="${esc(cover)}" alt=""><div class="inner"><h2 id="coverTitle"></h2><p id="coverSub"></p></div></div>
    <div class="p-loading"><div class="spinner"></div></div>
    <div class="p-surface" data-a="surface"></div>
    <div class="p-top">
      ${btn('close', 'back', 'Back (Esc)')}
      <div class="t"><b id="title"></b><span id="sub"></span></div>
      <div class="win">${btn('minimize', 'minus', 'Minimize', '', 18)}${btn('maximize', 'square', 'Maximize or restore', '', 15)}${btn('close', 'x', 'Close player', '', 19)}</div>
    </div>
    <div class="p-bottom">
      <div class="seek" id="seek" role="slider" aria-label="Position" tabindex="${phone && phone.tv ? 0 : -1}">
        <div class="rail"><div class="buf" id="buf"></div><div class="loop" id="loop"></div><div class="fill" id="fill"></div><div class="marks" id="marks"></div></div>
        <div class="knob" id="knob"></div>
        <div class="tip" id="tip"><img id="tipImg" alt="" hidden><span id="tipChapter"></span><b id="tipTime">0:00</b></div>
      </div>
      <div class="p-row">
        ${btn('toggle', 'play', `Play or pause${key('toggle')}`, 'id="play"', 28)}
        ${btn('prev', 'next', `Previous episode${key('prev')}`, 'id="prev"', 21)}
        ${btn('back', 'rewind', `Back ${prefs.step || 10} seconds${key('back')}`)}
        ${btn('fwd', 'forward', `Forward ${prefs.step || 10} seconds${key('fwd')}`)}
        ${btn('next', 'next', `Next episode${key('next')}`, 'id="next"', 21)}
        <div class="vol">${btn('mute', 'volume', `Mute${key('mute')}`, 'id="volBtn"')}<input type="range" id="vol" min="0" max="200" step="1" aria-label="Volume"><small id="volPct"></small></div>
        <button class="p-time" data-a="timeMode" title="Show time left or total" id="time">0:00</button>
        <span class="p-net" id="net"></span>
        <span class="spacer"></span>
        <button class="pbtn wide" data-a="speed" title="Playback speed" aria-label="Playback speed">${icon('speed', 23)}<small id="speed"></small></button>
        ${P.items.length > 1 ? btn('eps', 'list', `${post.type === 'series' ? 'Episodes' : 'Files'}${key('eps')}`) : ''}
        ${btn('audio', 'music', `Audio${key('audio')}`)}
        ${btn('subs', 'cc', `Subtitles${key('subs')}`, 'id="ccBtn"')}
        ${btn('video', 'sliders', `Picture and tools${key('video')}`)}
        ${btn('pip', 'pip', `Picture in picture${key('pip')}`, '', 21)}
        ${btn('fs', 'expand', `Full screen${key('fs')}`, 'id="fs"', 21)}
      </div>
    </div>
    <div id="skip"></div>
    <div id="stats"></div>
    <div id="panel"></div>
    <div id="upnext"></div>
    <div id="error"></div>
    <div class="p-pip"><div class="drag"></div><div class="t" id="pipTitle"></div>
      <div class="tr">${btn('full', 'maximize2', 'Back to LocalFlix', '', 16)}${btn('close', 'x', 'Close', '', 17)}</div>
      <div class="c">${btn('back', 'rewind', 'Back', '', 20)}${btn('toggle', 'pause', 'Play or pause', 'id="pipPlay"', 24)}${btn('fwd', 'forward', 'Forward', '', 20)}</div>
      <div class="line"><i id="pipFill"></i></div></div>`;
  $('#cover img').onerror = (e) => { e.target.onerror = null; e.target.src = art(post.name); };
  $('#vol').oninput = (e) => { set('mute', false); set('volume', Number(e.target.value)); syncVolume(); };
  bindSeek();
  onWindow({ pip, fullscreen });
  showUi();
}

function onWindow(w) {
  if ('pip' in w) pip = w.pip;
  if ('fullscreen' in w) fullscreen = w.fullscreen;
  root.classList.toggle('pip', pip);
  root.classList.toggle('fullscreen', fullscreen);
  if (!P) return;
  $('#fs').innerHTML = icon(fullscreen ? 'shrink' : 'expand', 21);
  if (pip) closePanel();
  showUi();
}

function draw() {
  const d = dur();
  const t = pos();
  const at = (x) => `${d ? Math.min(100, (x / d) * 100) : 0}%`;
  $('#fill').style.width = $('#knob').style.left = $('#pipFill').style.width = at(t);
  const cached = P.local ? 0 : M['demuxer-cache-time'] || 0;
  $('#buf').style.width = at(Math.max(cached, 0));
  $('#time').innerHTML = live() ? `<i class="live"></i>Live · ${fmtTime(t)}` : `${fmtTime(t)} <span>/ ${P.timeLeft ? `-${fmtTime((d - t) / (M.speed || 1))}` : fmtTime(d)}</span>`;
  const a = Number(M['ab-loop-a']), b = Number(M['ab-loop-b']);
  const loop = $('#loop');
  loop.style.left = at(a || 0);
  loop.style.width = Number.isFinite(a) ? (Number.isFinite(b) ? at(b - a) : '2px') : '0';
  const speed = (M['cache-speed'] || 0) / 1048576;
  $('#net').innerHTML = P.local === false && P.ready ? `${icon('zap', 13)} ${speed.toFixed(1)} MB/s${cached > t ? `<i></i>${fmtTime(cached - t)} ahead` : ''}` : '';
}

function drawChapters() {
  const d = dur();
  $('#marks').innerHTML = d ? (M['chapter-list'] || []).filter((c) => c.time > 1).map((c) => `<i style="left:${(c.time / d) * 100}%"></i>`).join('')
    + P.parts.map((x) => `<i class="part" style="left:${(x.from / d) * 100}%;width:${((x.to - x.from) / d) * 100}%"></i>`).join('')
    + marks().map((m) => `<i class="mark" style="left:${(m.t / d) * 100}%"></i>`).join('') : '';
}

function syncPlay() {
  $('#play').innerHTML = icon(M.pause ? 'play' : 'pause', 28);
  $('#pipPlay').innerHTML = icon(M.pause ? 'play' : 'pause', 24);
}
function syncVolume() {
  const v = M.mute ? 0 : Math.round(M.volume ?? 100);
  $('#vol').value = v;
  $('#vol').style.setProperty('--v', `${v / 2}%`);
  $('#vol').classList.toggle('boost', v > 100);
  $('#volPct').textContent = `${v}%`;
  $('#volBtn').innerHTML = icon(v === 0 ? 'mute' : v < 50 ? 'volumeLow' : 'volume', 23);
  clearTimeout(syncVolume.t);
  if (!M.mute && M.volume != null) syncVolume.t = setTimeout(() => { if (P && P.mine && P.mine.volume != null) { if (P.mine.volume !== M.volume / 100) pickFor({ volume: M.volume / 100 }); } else savePrefs({ volume: Math.min(1, M.volume / 100) }); }, 600); // a boost is only kept for a title with its own volume
}

// Subtitles move up while the controls are on the screen. mpv counts the distance on a picture 720 high.
function liftSubs(up) {
  const seek = up && !pip && $('#seek');
  const free = seek ? (innerHeight - seek.getBoundingClientRect().top) / innerHeight - (100 - (M['sub-pos'] ?? 96)) / 100 : 0;
  const margin = Math.max(34, Math.round(free * 720) + 10);
  if ((M['sub-margin-y'] ?? 34) !== margin) set('sub-margin-y', margin);
}

function showUi() {
  if (!P) return;
  if (P.ready) liftSubs(true);
  root.classList.add('ui');
  root.classList.remove('idle');
  clearTimeout(P.uiTimer);
  P.uiTimer = setTimeout(() => {
    if (!P || M.pause || P.panel || P.drag != null || !P.ready || (!phone && root.querySelector('.p-bottom:hover, .p-top:hover'))) return;
    hideUi();
  }, phone ? (phone.tv ? 6000 : 4000) : 2600);
}

function hideUi() { if (phone && document.activeElement) document.activeElement.blur(); root.classList.remove('ui'); root.classList.add('idle'); liftSubs(false); }

function flash(name, text = '') {
  root.querySelectorAll('.flash').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'flash';
  el.innerHTML = `${name ? icon(name, 34) : ''}${text ? `<b>${esc(text)}</b>` : ''}`;
  root.append(el);
  setTimeout(() => el.remove(), 750);
}

/* ---------------- actions ---------------- */
function toggle() {
  if (!P.ready) return;
  if (P.ended) { P.ended = false; seekTo(0); set('pause', false); return; }
  set('pause', !M.pause);
  syncPlay();
  if (!pip) flash(M.pause ? 'pause' : 'play');
}
function seekTo(t) {
  if (!P.ready) return;
  t = Math.max(0, dur() ? Math.min(t, dur() - 0.5) : t);
  P.seekTo = t; P.ended = false; P.lastPos = null;
  command('seek', t, 'absolute');
  clearTimeout(P.nextTimer);
  $('#upnext').innerHTML = '';
  draw();
}
const skip = (dir) => { const s = (prefs.step || 10) * dir; seekTo(pos() + s); if (!pip) flash(dir < 0 ? 'rewind' : 'forward'); };
function setSpeed(v) { v = Math.min(4, Math.max(0.25, Math.round(v * 100) / 100)); set('speed', v); flash('', `${v}×`); }
function setVolume(v) { v = Math.min(200, Math.max(0, Math.round(v))); set('mute', false); set('volume', v); syncVolume(); flash(v ? 'volume' : 'mute', `${v}%`); }
function nudge(name, by, label) { const v = Math.round(((M[name] || 0) + by) * 100) / 100; set(name, v); if (name === 'sub-delay') setSubDelay(v); flash('', `${label} ${v > 0 ? '+' : ''}${v}s`); }

async function screenshot() {
  try { const f = await api.screenshot(); if (f) toast(`Saved to Pictures › LocalFlix`); } catch (e) { toast(e.message, 'err'); }
}
function loopPoint() {
  const a = M['ab-loop-a'], b = M['ab-loop-b'];
  const off = (x) => x == null || x === 'no' || x === false;
  if (off(a)) { set('ab-loop-a', pos()); toast('Loop start set. Press again at the end.'); }
  else if (off(b)) { set('ab-loop-b', pos()); toast('Repeating this part'); }
  else { set('ab-loop-a', 'no'); set('ab-loop-b', 'no'); toast('Loop removed'); }
  draw();
}
function setSleep(v) {
  clearTimeout(P.sleepTimer);
  P.sleep = v;
  if (typeof v === 'number') P.sleepTimer = setTimeout(() => { set('pause', true); toast('Sleep timer: paused'); if (P) P.sleep = null; }, v * 60000);
}
/* bookmarks */
const marks = () => (P.item && allMarks[histKey(P.post.id, P.item)]) || [];
function saveMarks(list) {
  const key = histKey(P.post.id, P.item);
  allMarks[key] = list.sort((a, b) => a.t - b.t);
  window.lf.store.setMarks(key, list).catch((e) => toast(e.message, 'err'));
  drawChapters();
  if (P.panel === 'marks') openPanel('marks', true);
}
function bookmark(name = '') {
  if (!P.ready || !dur()) return;
  saveMarks([...marks(), { t: Math.round(pos() * 10) / 10, name }]);
  toast(`Bookmark at ${fmtTime(pos())}`);
}
// "1:02:03", "62:03", or "62" for minute 62.
function readTime(text) {
  const p = text.trim().split(':').map((x) => (/^\d+(\.\d+)?$/.test(x.trim()) ? Number(x) : NaN));
  if (!p.length || p.length > 3 || p.some(Number.isNaN)) return null;
  return p.length === 1 ? p[0] * 60 : p.reduce((s, x) => s * 60 + x, 0);
}

async function matchVoices() {
  if (P.syncing) return;
  const { item } = P;
  P.syncing = true;
  openPanel('subs', true);
  try {
    const r = await api.syncSubtitle();
    if (!r || !P || P.item !== item) return;
    M['sub-delay'] = r.delay; M['sub-speed'] = r.speed;
    setSubDelay(r.delay, r.speed);
    toast(Math.abs(r.delay) < 0.15 && r.speed === 1 ? 'This subtitle already fits' : `Subtitle moved by ${r.delay > 0 ? '+' : ''}${r.delay.toFixed(1)} s${r.speed === 1 ? '' : ' and fitted to the speed of this video'}`);
  } catch (e) { if (P && P.item === item && e.message !== 'Stopped') toast(e.message, 'err'); } finally {
    if (P && P.item === item) { P.syncing = false; if (P.panel === 'subs') openPanel('subs', true); }
  }
}

function toggleStats() {
  clearInterval(P.statsTimer);
  P.statsTimer = null;
  if ($('#stats').innerHTML) { $('#stats').innerHTML = ''; return; }
  const paint = async () => {
    const s = await api.stats().catch(() => ({}));
    if (!P || !P.statsTimer) return;
    const kb = (v) => (v ? `${(v / 1e6).toFixed(1)} Mbit/s` : '—');
    const v = M['video-params'] || {};
    const rows = [['Picture', [v.w ? `${v.w}×${v.h}` : '', M['video-codec'], v.gamma].filter(Boolean).join(' · ')], ['Decoder', s['hwdec-current'] && s['hwdec-current'] !== 'no' ? s['hwdec-current'] : 'processor'],
      ['Output', [s['current-vo'], s['current-gpu-context'], s['current-ao']].filter(Boolean).join(' · ')], ['Frame rate', `${(s['estimated-vf-fps'] || M['container-fps'] || 0).toFixed(2)} on ${(s['display-fps'] || 0).toFixed(0)} Hz`],
      ['Sound ahead of picture', `${Math.round((s.avsync || 0) * 1000)} ms`], ['Dropped frames', `${s['frame-drop-count'] || 0} shown late, ${s['decoder-frame-drop-count'] || 0} not decoded`],
      ['Video data', kb(s['video-bitrate'])], ['Audio data', kb(s['audio-bitrate'])], ['Read ahead', `${Math.round(s['demuxer-cache-duration'] || 0)} s`]];
    $('#stats').innerHTML = `<dl class="p-stats">${rows.map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>`;
  };
  P.statsTimer = setInterval(paint, 1000);
  paint();
}
async function report(save) { try { if (await api.report(save)) toast(save ? 'Report saved' : 'Report copied'); } catch (e) { toast(e.message, 'err'); } }

async function addSub(from) {
  try {
    if (await api.addSubtitle(from)) { toast('Subtitle added'); if (!P.mine.subLang) pickFor({ subLang: 'und' }); }
  } catch (e) { toast(e.message, 'err'); }
}

/* ---------------- seek bar ---------------- */
function bindSeek() {
  const seek = $('#seek');
  const at = (e) => { const r = seek.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur(); };
  let timer;
  let shown = -1;
  const hover = (e) => {
    if (!dur()) return;
    const t = at(e);
    const w = seek.clientWidth;
    $('#tip').style.left = `${Math.max(70, Math.min(w - 70, (t / dur()) * w))}px`;
    $('#tipTime').textContent = fmtTime(t);
    const ch = [...(M['chapter-list'] || [])].reverse().find((c) => c.time <= t);
    $('#tipChapter').textContent = (ch && ch.title) || '';
    if (!P.local) return;
    const slot = Math.round(t / 5) * 5; // nearby positions share a picture
    if (slot === shown) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const src = await api.preview(Math.min(slot, dur() - 1)).catch(() => '');
      if (P && src && $('#tipImg')) { shown = slot; $('#tipImg').src = src; $('#tipImg').hidden = false; }
    }, 90);
  };
  seek.addEventListener('pointermove', (e) => { hover(e); if (P.drag != null) { P.drag = at(e); draw(); } });
  seek.addEventListener('pointerdown', (e) => {
    if (!dur() || e.button) return;
    seek.setPointerCapture(e.pointerId);
    seek.classList.add('drag');
    P.drag = at(e);
    draw();
  });
  const end = (e) => {
    if (!P || P.drag == null) return;
    seek.classList.remove('drag');
    P.drag = null;
    seekTo(at(e));
    showUi();
  };
  seek.addEventListener('pointerup', end);
  seek.addEventListener('pointercancel', end);
}

/* ---------------- panels ---------------- */
const opt = (on, attrs, label, note = '') => `<button class="opt ${on ? 'sel' : ''}" ${attrs}><span class="ck">${on ? icon('check', 16) : ''}</span><span class="l">${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}</button>`;
const slider = (name, label, min, max, step, value, unit = '') => `<label class="sl"><span>${label}</span><input type="range" data-prop="${name}" min="${min}" max="${max}" step="${step}" value="${value}" style="--v:${((value - min) / (max - min)) * 100}%"><output>${+Number(value).toFixed(2)}${unit}</output></label>`;
const stepper = (name, label) => `<div class="sl"><span>${label}</span><button class="chip" data-nudge="${name}:-0.1" aria-label="Earlier">−0.1</button><output>${+Number(M[name] || 0).toFixed(2)}s</output><button class="chip" data-nudge="${name}:0.1" aria-label="Later">+0.1</button><button class="chip" data-nudge="${name}:0">Reset</button></div>`;
const chips = (attr, list, cur) => `<div class="chips">${list.map(([v, l]) => `<button class="chip ${String(v) === String(cur) ? 'active' : ''}" data-${attr}="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
const tracks = (type) => (M['track-list'] || []).filter((t) => t.type === type);
const trackLabel = (t) => [langName(t.lang), t.title].filter(Boolean).join(' · ');

const eqName = () => Object.keys(EQS).find((n) => BANDS.every((_, i) => (EQS[n][i] || 0) === (prefs.eq[i] || 0))) || 'Own';

const PANELS = {
  audio() {
    const list = tracks('audio');
    const dev = M['audio-device-list'] || [];
    return `<div class="col"><h4>Audio track</h4>${list.map((t) => opt(t.selected, `data-aid="${t.id}"`, trackLabel(t), `${(t.codec || '').toUpperCase()} ${t['demux-channel-count'] ? `${t['demux-channel-count']}ch` : ''}`)).join('') || '<p>No audio in this video</p>'}
      ${phone ? '' : `<div class="acts"><button class="btn btn-glass btn-sm" data-a="addAudio">${icon('upload', 15)} Add audio file</button></div>`}
      <h4>Sound</h4>
      ${opt(prefs.night, 'data-t="night"', 'Even out loud and quiet parts')}
      ${opt(prefs.voice, 'data-t="voice"', 'Clearer voices')}
      ${opt(P.mine.volume != null, 'data-t="ownVolume"', 'Keep a separate volume for this title')}
      <button class="opt" data-a="eq"><span class="ck">${icon('sliders', 16)}</span><span class="l">Equalizer</span><small>${esc(eqName())}</small></button>
      ${stepper('audio-delay', 'Audio delay')}
      ${phone ? '' : `<div class="sl"><span>Speakers</span>${chips('channels', [['auto-safe', 'Automatic'], ['stereo', 'Stereo'], ['5.1', '5.1'], ['7.1', '7.1']], prefs.channels || 'auto-safe')}</div>`}</div>
      ${dev.length > 1 ? `<div class="col"><h4>Play through</h4>${dev.map((d) => opt((M['audio-device'] || 'auto') === d.name, `data-device="${esc(d.name)}"`, d.name === 'auto' ? 'System default' : d.description)).join('')}</div>` : ''}`;
  },
  eq() {
    return `<div class="col"><div class="col-head"><button class="pbtn" data-a="audio" aria-label="Back to audio">${icon('back', 18)}</button><h4>Equalizer</h4></div>${chips('eqset', Object.keys(EQS).map((n) => [n, n]), eqName())}
      ${BANDS.map((f, i) => { const v = prefs.eq[i] || 0; return `<label class="sl"><span>${f < 1000 ? `${f} Hz` : `${f / 1000} kHz`}</span><input type="range" data-band="${i}" min="-12" max="12" step="1" value="${v}" style="--v:${((v + 12) / 24) * 100}%"><output>${v > 0 ? '+' : ''}${v} dB</output></label>`; }).join('')}</div>`;
  },
  marks() {
    return `<div class="col"><h4>Jump to a time</h4><form class="jump" data-form="jump"><input id="jumpText" placeholder="1:23:45" aria-label="Time" autocomplete="off"><button class="btn btn-primary btn-sm">Go</button></form>
      <h4>Bookmarks</h4>${marks().map((m, i) => `<div class="opt-row"><button class="opt" data-mark="${i}"><b class="wide">${fmtTime(m.t)}</b><span class="l">${esc(m.name || 'Bookmark')}</span></button><button class="pbtn" data-unmark="${i}" title="Remove" aria-label="Remove bookmark at ${fmtTime(m.t)}">${icon('x', 15)}</button></div>`).join('') || '<p>Keep a moment to come back to it later.</p>'}
      <form class="jump" data-form="mark"><input id="markText" placeholder="Name (optional)" aria-label="Bookmark name" maxlength="80" autocomplete="off"><button class="btn btn-glass btn-sm">Add at ${fmtTime(pos())}</button></form></div>`;
  },
  subs() {
    const list = tracks('sub');
    const second = M['secondary-sid'];
    return `<div class="col"><h4>Subtitles</h4>
      ${opt(!M.sid, 'data-sid="no"', 'Off')}
      ${list.map((t) => opt(M.sid === t.id, `data-sid="${t.id}"`, `${t.external && !t.lang ? t.title || 'External file' : trackLabel(t)}${t.forced ? ' (forced)' : ''}`, t.external ? 'File' : '')).join('')}
      ${P.external.filter((x) => !list.some((t) => t['external-filename'] === x.url)).map((x) => opt(false, `data-suburl="${esc(x.url)}"`, x.name, 'Server')).join('')}
      <div class="acts"><button class="btn btn-primary btn-sm" data-a="find">${icon('search', 15)} Search online</button>
      <button class="btn btn-glass btn-sm" data-a="addSub">${icon('upload', 15)} Add file</button></div>
      ${phone ? '' : '<p>Or drop an .srt, .ass or .vtt file on the video.</p>'}
      ${list.length > 1 ? `<h4>Second line</h4>${chips('sid2', [['no', 'Off'], ...list.filter((t) => t.id !== M.sid).map((t) => [t.id, t.title || langName(t.lang)])], second || 'no')}` : ''}</div>
      <div class="col"><h4>Style</h4>${chips('look', Object.keys(SUB_LOOKS).map((n) => [n, n]), Object.keys(SUB_LOOKS).find((n) => Object.entries(SUB_LOOKS[n]).every(([k, v]) => (prefs[k] ?? SUB_LOOKS.Standard[k]) === v)))}
      ${slider('sub-scale', 'Size', 0.5, 2.5, 0.05, M['sub-scale'] ?? 1, '×')}
      ${slider('sub-pos', 'Position', 50, 110, 1, M['sub-pos'] ?? 96, '%')}
      ${slider('sub-outline-size', 'Outline', 0, 5, 0.1, prefs.subOutline ?? 1.65)}
      ${slider('sub-shadow-offset', 'Shadow', 0, 4, 0.5, prefs.subShadow || 0)}
      ${phone ? '' : `<h4>Font</h4>${chips('font', SUB_FONTS, prefs.subFont || '')}`}
      <h4>Colour</h4>${chips('color', SUB_COLORS, prefs.subColor || '#FFFFFF')}
      ${opt(prefs.subBox, 'data-t="subBox"', 'Dark box behind text')}
      <h4>Timing</h4>${!phone && P.local && M.sid ? `<button class="btn btn-glass btn-sm add" data-a="matchVoices" ${P.syncing ? 'disabled' : ''}>${P.syncing ? '<i class="spinner"></i> Listening to the video…' : `${icon('zap', 15)} Match to the voices`}</button>` : ''}
      ${stepper('sub-delay', 'Delay')}
      <div class="sl"><span>Sync by line</span><button class="chip" data-line="-1">Previous line now</button><button class="chip" data-line="1">Next line now</button></div>
      <p>Press when you hear a line, to move all subtitles to it.</p></div>`;
  },
  video() {
    const v = M['video-params'] || {};
    const aspect = ASPECTS.find(([a]) => a !== '-1' && Math.abs(Number(M['video-aspect-override']) - a.split(':')[0] / a.split(':')[1]) < 0.01);
    const loops = Number.isFinite(Number(M['ab-loop-a'] ?? NaN)) && M['ab-loop-a'] !== false;
    const ch = M['chapter-list'] || [];
    return `<div class="col"><h4>Picture</h4>${chips('picture', Object.keys(LOOKS).map((n) => [n, n]), Object.keys(LOOKS).find((n) => ['brightness', 'contrast', 'saturation', 'gamma'].every((k, i) => (M[k] || 0) === LOOKS[n][i])))}
      <div class="sl"><span>Shape</span>${chips('aspect', ASPECTS, aspect ? aspect[0] : '-1')}</div>
      <div class="sl"><span>Rotate</span>${chips('rotate', [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']], M['video-rotate'] || 0)}</div>
      ${opt((M.panscan || 0) > 0, 'data-t="fill"', 'Fill the screen (crop black bars)')}
      ${opt(M.deinterlace, 'data-t="deinterlace"', 'Deinterlace')}
      ${['brightness', 'contrast', 'saturation', 'gamma'].map((n) => slider(n, n[0].toUpperCase() + n.slice(1), -50, 50, 1, M[n] || 0)).join('')}
      <button class="btn btn-glass btn-sm add" data-a="resetPicture">Reset picture</button></div>
      <div class="col"><h4>Tools</h4>
      <button class="opt" data-a="shot"><span class="ck">${icon('camera', 16)}</span><span class="l">Take a screenshot</span><small>${keyName(keyOf('shot', prefs.keys))}</small></button>
      <button class="opt" data-a="frameBack"><span class="ck">${icon('stepB', 16)}</span><span class="l">Previous frame</span><small>${keyName(keyOf('frameBack', prefs.keys))}</small></button>
      <button class="opt" data-a="frame"><span class="ck">${icon('stepF', 16)}</span><span class="l">Next frame</span><small>${keyName(keyOf('frame', prefs.keys))}</small></button>
      <button class="opt ${loops ? 'sel' : ''}" data-a="ab"><span class="ck">${icon('repeat', 16)}</span><span class="l">Repeat a part (A–B)</span><small>${keyName(keyOf('ab', prefs.keys))}</small></button>
      ${opt(Boolean(M['loop-file']), 'data-t="loop"', 'Repeat the whole video')}
      <button class="opt" data-a="marks"><span class="ck">${icon('bookmark', 16)}</span><span class="l">Bookmarks and jump to a time</span><small>${keyName(keyOf('marks', prefs.keys))}</small></button>
      <h4>Sleep timer</h4>${chips('sleep', [['', 'Off'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], ['end', 'After this']], P.sleep || '')}
      ${ch.length > 1 ? `<h4>Chapters</h4><div class="scroll">${ch.map((c, i) => opt(M.chapter === i, `data-chapter="${i}"`, c.title || `Chapter ${i + 1}`, fmtTime(c.time))).join('')}</div>` : ''}
      <h4>Video info</h4><dl>
        <dt>Video</dt><dd>${esc([v.w ? `${v.w}×${v.h}` : '', M['container-fps'] ? `${(+M['container-fps']).toFixed(2)} fps` : '', M['video-codec'] || ''].filter(Boolean).join(' · ') || '—')}</dd>
        <dt>Audio</dt><dd>${esc(M['audio-codec-name'] || '—')}</dd>
        <dt>Decoder</dt><dd>${M['hwdec-current'] && M['hwdec-current'] !== 'no' ? `Graphics card (${esc(M['hwdec-current'])})` : 'Processor'}</dd>
        <dt>Dropped</dt><dd>${M['frame-drop-count'] || 0} frames</dd></dl>
      ${phone ? '' : `<button class="opt" data-a="stats"><span class="ck">${icon('info', 16)}</span><span class="l">Live playback details</span><small>${keyName(keyOf('stats', prefs.keys))}</small></button>
      <div class="acts"><button class="btn btn-glass btn-sm" data-a="reportCopy">Copy report</button><button class="btn btn-glass btn-sm" data-a="reportSave">Save report</button></div>`}</div>`;
  },
  find() {
    const f = P.find;
    const langs = SUB_LANGS.map(([v, l]) => `<option value="${v}" ${v === f.lang ? 'selected' : ''}>${l}</option>`).join('');
    const row = (x) => `<button class="opt found ${f.used.has(x.id) ? 'sel' : ''}" data-sub="${esc(x.id)}" ${f.busy ? 'disabled' : ''} title="${esc(x.name)}"><span class="ck">${f.busy === x.id ? '<i class="spinner"></i>' : icon(f.used.has(x.id) ? 'check' : 'download', 16)}</span>
      <span class="l">${esc(x.name)}</span>${x.exact ? '<em class="good">Exact match</em>' : ''}${x.hi ? '<em title="For the hard of hearing">SDH</em>' : ''}${x.forced ? '<em>Forced</em>' : ''}${x.ai ? '<em>AI</em>' : ''}<small>${esc(langName(x.lang))}${x.downloads ? ` · ${x.downloads.toLocaleString()} downloads` : ''}</small></button>`;
    const body = f.none ? `<div class="p-none"><b>Connect a subtitle service first</b><p>Add your OpenSubtitles or SubDL key in Settings. Every service you connect is searched at the same time.</p><button class="btn btn-primary btn-sm" data-a="settings">Open Settings</button></div>`
      : f.loading ? '<div class="p-none"><div class="spinner"></div><p>Searching…</p></div>'
        : f.error ? `<div class="p-none"><p>${esc(f.error)}</p></div>`
          : f.groups.map((g) => `<section><h4>${esc(g.name)} <span>${g.error ? '' : g.items.length}</span></h4>${g.error ? `<p class="bad">${esc(g.error)}</p>` : g.items.length ? g.items.map(row).join('') : '<p>Nothing found here. Try a shorter title or another language.</p>'}</section>`).join('');
    return `<div class="col find"><form class="find-bar"><button type="button" class="pbtn" data-a="subs" aria-label="Back to subtitles">${icon('back', 18)}</button>
      <input type="search" id="findText" value="${esc(f.text)}" aria-label="Title" spellcheck="false" autocomplete="off"><select id="findLang" aria-label="Language">${langs}</select>
      <button class="btn btn-primary btn-sm">${icon('search', 15)} Search</button></form><div class="found-list">${body}</div></div>`;
  },
  speed() {
    return `<div class="col narrow"><h4>Speed</h4>${SPEEDS.map((r) => opt(Math.abs((M.speed || 1) - r) < 0.001, `data-rate="${r}"`, r === 1 ? 'Normal' : `${r}×`)).join('')}</div>`;
  },
  eps() {
    let last = null;
    return `<div class="col eps">${P.items.map((x, i) => {
      const h = history[histKey(P.post.id, x)];
      const head = x.seasonName && x.seasonName !== last ? `<h4>${esc(x.seasonName)}</h4>` : '';
      last = x.seasonName;
      const pct = h && h.duration ? (h.completed ? 100 : (h.position / h.duration) * 100) : 0;
      return `${head}<button class="opt ${x === P.item ? 'sel' : ''}" data-item="${i}">${P.post.type === 'series' ? `<b>${x.episode + 1}</b>` : ''}<span class="l">${esc(x.title)}</span>${pct ? `<span class="bar"><i style="width:${pct}%"></i></span>` : ''}</button>`;
    }).join('')}</div>`;
  },
};

function openPanel(kind, refresh = false) {
  if (!refresh && P.panel === kind) { closePanel(); return; }
  const old = $('#panel .p-panel');
  const top = refresh && old ? [...old.querySelectorAll('.col, .found-list')].map((c) => c.scrollTop) : [];
  P.panel = kind;
  $('#panel').innerHTML = `<div class="p-panel ${refresh ? 'still' : ''}">${PANELS[kind]()}</div>`;
  if (refresh) $('#panel').querySelectorAll('.col, .found-list').forEach((c, i) => { c.scrollTop = top[i] || 0; });
  else { const sel = $('#panel .eps .sel'); if (sel) sel.scrollIntoView({ block: 'center' }); }
  root.querySelectorAll('.p-row .pbtn').forEach((b) => b.classList.toggle('open', b.dataset.a === ({ find: 'subs', eq: 'audio', marks: 'video' }[kind] || kind)));
  if (!refresh) showUi();
}
function closePanel() {
  if (!P || !P.panel) return;
  P.panel = null;
  $('#panel').innerHTML = '';
  root.querySelectorAll('.pbtn.open').forEach((b) => b.classList.remove('open'));
  showUi();
}

/* ---------------- online subtitle search ---------------- */
function searchName() {
  const { post, item } = P;
  if (post.ftp) return item.title;
  return post.type === 'series' ? `${post.name} S${String(item.season + 1).padStart(2, '0')}E${String(item.episode + 1).padStart(2, '0')}` : post.name;
}
const searchFacts = () => {
  const { post, item } = P;
  const ep = post.type === 'series';
  return post.ftp ? { text: item.title } : { title: post.name, year: post.year, imdb: post.imdb, season: ep ? item.season + 1 : null, episode: ep ? item.episode + 1 : null };
};
async function findSubs() {
  if (!P.find) P.find = { text: searchName(), lang: prefs.subSearchLang ?? 'en', groups: [], used: new Set() };
  const f = P.find;
  const run = (f.run = (f.run || 0) + 1);
  const mine = () => P && P.find === f && f.run === run;
  const show = () => { if (mine() && P.panel === 'find') openPanel('find', true); };
  Object.assign(f, { loading: true, error: '', none: false });
  if (P.panel === 'find') show(); else openPanel('find');
  try {
    if (!(await window.lf.apps.list()).some((s) => s.group === 'subtitles' && s.enabled)) { f.none = true; return; }
    // An unchanged title searches by what is known about this video; a typed one is taken as written.
    const groups = await window.lf.subs.search({ ...(f.text === searchName() ? searchFacts() : { text: f.text }), lang: f.lang });
    if (mine()) { f.groups = groups; f.used.clear(); }
  } catch (e) { if (mine()) f.error = e.message; } finally { if (mine()) { f.loading = false; show(); } }
}
async function useSub(id) {
  const f = P.find;
  f.busy = id;
  try {
    const r = await window.lf.subs.use(id);
    f.used.add(id);
    if (P && P.find === f) pickFor({ subLang: (r.lang || 'und').slice(0, 2) });
    toast(r.left != null ? `Subtitle on. ${r.left} OpenSubtitles downloads left today.` : 'Subtitle on');
  } catch (e) { toast(e.message, 'err'); }
  f.busy = null;
  if (P && P.find === f && P.panel === 'find') openPanel('find', true);
}

const TOGGLES = {
  night: () => { savePrefs({ night: !prefs.night }); set('af', soundFilter()); },
  voice: () => { savePrefs({ voice: !prefs.voice }); set('af', soundFilter()); },
  ownVolume: () => pickFor({ volume: P.mine.volume != null ? undefined : (M.volume ?? 100) / 100 }),
  subBox: () => { savePrefs({ subBox: !prefs.subBox }); set('sub-border-style', prefs.subBox ? 'background-box' : 'outline-and-shadow'); },
  fill: () => { set('panscan', M.panscan > 0 ? 0 : 1); savePicture(); },
  deinterlace: () => { set('deinterlace', !M.deinterlace); savePicture(); },
  loop: () => set('loop-file', M['loop-file'] ? 'no' : 'inf'),
};

/* ---------------- input ---------------- */
const ACTIONS = {
  surface: () => { if (P.panel) closePanel(); else if (!phone) toggle(); else if (root.classList.contains('ui') && P.ready) hideUi(); else showUi(); },
  toggle, prev: playPrev, next: () => { clearTimeout(P.nextTimer); playNext(); },
  back: () => skip(-1), fwd: () => skip(1),
  mute: () => { set('mute', !M.mute); syncVolume(); },
  timeMode: () => { P.timeLeft = !P.timeLeft; draw(); },
  speed: () => openPanel('speed'), eps: () => openPanel('eps'), audio: () => openPanel('audio'), subs: () => openPanel('subs'), video: () => openPanel('video'),
  pip: () => api.window('pip'), full: () => api.window('full'), fs: () => api.window('fullscreen'),
  minimize: () => api.window('minimize'), maximize: () => api.window('maximize'), close: () => api.close(),
  retry: () => loadItem(P.item, P.wantStart),
  stay: () => { P.noNext = true; clearTimeout(P.nextTimer); $('#upnext').innerHTML = ''; },
  find: () => { if (P.find && P.find.groups.length) openPanel('find'); else findSubs(); }, settings: () => window.lf.openSettings(),
  addSub: () => addSub(), shot: screenshot, ab: () => { loopPoint(); openPanel('video', true); },
  frame: () => command('frame-step'), frameBack: () => command('frame-back-step'),
  resetPicture: () => { for (const [k, v] of Object.entries(PICTURE)) set(k, v); savePicture(); openPanel('video', true); },
  skipPart, matchVoices, bookmark: () => bookmark(), stats: toggleStats, reportCopy: () => report(false), reportSave: () => report(true),
  marks: () => { openPanel('marks'); const f = $('#jumpText'); if (f && !phone) f.focus(); }, eq: () => openPanel('eq'),
  addAudio: () => api.addAudio().then((ok) => ok && toast('Audio added'), (e) => toast(e.message, 'err')),
};

const PICKS = {
  aid: (v) => { const t = tracks('audio').find((x) => x.id === Number(v)); set('aid', Number(v)); if (t && t.lang) pickFor({ audioLang: t.lang }); },
  sid: (v) => { const t = tracks('sub').find((x) => x.id === Number(v)); set('sid', v === 'no' ? 'no' : Number(v)); M.sid = v === 'no' ? false : Number(v); pickFor({ subLang: t ? t.lang || 'und' : null }); },
  sid2: (v) => set('secondary-sid', v === 'no' ? 'no' : Number(v)),
  sub: (v) => { useSub(v); },
  suburl: (v) => addSub(v),
  device: (v) => set('audio-device', v),
  color: (v) => { savePrefs({ subColor: v }); set('sub-color', v); },
  font: (v) => { savePrefs({ subFont: v }); set('sub-font', v || 'sans-serif'); },
  look: (v) => { savePrefs(SUB_LOOKS[v]); for (const [k, x] of Object.entries(SUB_LOOKS[v])) if (SUB_PROPS[k]) set(SUB_PROPS[k], x); set('sub-border-style', prefs.subBox ? 'background-box' : 'outline-and-shadow'); },
  picture: (v) => { ['brightness', 'contrast', 'saturation', 'gamma'].forEach((k, i) => set(k, LOOKS[v][i])); savePicture(); },
  eqset: (v) => { savePrefs({ eq: [...EQS[v]] }); set('af', soundFilter()); },
  channels: (v) => { savePrefs({ channels: v }); set('audio-channels', v); },
  unmark: (v) => saveMarks(marks().filter((_, i) => i !== Number(v))),
  mark: (v) => seekTo(marks()[Number(v)].t),
  aspect: (v) => { set('video-aspect-override', v); savePicture(); },
  rotate: (v) => { set('video-rotate', Number(v)); savePicture(); },
  chapter: (v) => set('chapter', Number(v)),
  sleep: (v) => setSleep(v === 'end' ? v : Number(v) || null),
  t: (v) => TOGGLES[v](),
  nudge: (v) => { const [name, by] = v.split(':'); const to = Number(by) ? Math.round(((M[name] || 0) + Number(by)) * 100) / 100 : 0; set(name, to); if (name === 'sub-delay') setSubDelay(to); },
  line: (v) => { command('sub-step', Number(v)).then(() => setTimeout(() => { if (P) setSubDelay(M['sub-delay'] || 0); }, 300)); },
};

if (phone) phone.wake = showUi;
if (phone) phone.bind({ back: () => { if (!P) return false; if (P.panel) closePanel(); else api.close(); return true; } });

let clickTimer;
root.addEventListener('click', (e) => {
  if (!P) return;
  const a = e.target.closest('[data-a]');
  if (a) {
    const act = a.dataset.a;
    if (act === 'surface') { // wait a moment: a double click means full screen, not pause
      clearTimeout(clickTimer);
      if (e.detail === 1) clickTimer = setTimeout(() => P && (phone || P.panel || prefs.click !== 'none') && ACTIONS.surface(), 210);
    } else ACTIONS[act]();
    if (e.detail) a.blur();
    return;
  }
  const rate = e.target.closest('[data-rate]');
  if (rate) { setSpeed(Number(rate.dataset.rate)); closePanel(); return; }
  const it = e.target.closest('[data-item]');
  if (it) { const x = P.items[Number(it.dataset.item)]; if (x !== P.item) playItem(x); else closePanel(); return; }
  for (const k of Object.keys(PICKS)) {
    const el = e.target.closest(`[data-${k}]`);
    if (el) { PICKS[k](el.dataset[k]); if (P && P.panel) openPanel(P.panel, true); return; }
  }
});
root.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!P) return;
  const kind = e.target.dataset.form;
  if (kind === 'mark') { bookmark($('#markText').value.trim()); return; }
  if (kind === 'jump') { const t = readTime($('#jumpText').value); if (t == null) toast('Write a time like 1:23:45', 'err'); else { seekTo(t); closePanel(); } return; }
  if (!P.find) return;
  P.find.text = $('#findText').value.trim() || searchName();
  P.find.lang = $('#findLang').value;
  savePrefs({ subSearchLang: P.find.lang });
  findSubs();
});
root.addEventListener('dblclick', (e) => {
  if (!P || !e.target.closest('.p-surface')) return;
  if (phone) { const x = e.clientX / innerWidth; if (x < 0.35) skip(-1); else if (x > 0.65) skip(1); else toggle(); return; }
  api.window(pip ? 'full' : 'fullscreen');
});
root.addEventListener('mousemove', (e) => { if (!phone && (e.movementX || e.movementY)) showUi(); });
root.addEventListener('mouseleave', () => { if (P && pip) root.classList.remove('ui'); });
root.addEventListener('wheel', (e) => { if (!P || e.target.closest('.p-panel') || prefs.wheel === 'none') return; if (prefs.wheel === 'seek') skip(e.deltaY < 0 ? 1 : -1); else setVolume((M.volume ?? 100) + (e.deltaY < 0 ? 5 : -5)); }, { passive: true });
root.addEventListener('input', (e) => {
  const band = e.target.closest('[data-band]');
  if (band) { const v = Number(band.value); band.style.setProperty('--v', `${((v + 12) / 24) * 100}%`); band.nextElementSibling.textContent = `${v > 0 ? '+' : ''}${v} dB`; return; }
  const el = e.target.closest('[data-prop]');
  if (!el) return;
  const v = Number(el.value);
  P.sliding = true;
  set(el.dataset.prop, v);
  el.style.setProperty('--v', `${((v - el.min) / (el.max - el.min)) * 100}%`);
  el.nextElementSibling.textContent = `${+v.toFixed(2)}${{ 'sub-scale': '×', 'sub-pos': '%' }[el.dataset.prop] || ''}`;
});
root.addEventListener('change', (e) => {
  const band = e.target.closest('[data-band]');
  if (band) { const eq = BANDS.map((_, i) => prefs.eq[i] || 0); eq[band.dataset.band] = Number(band.value); savePrefs({ eq }); set('af', soundFilter()); openPanel('eq', true); return; }
  const el = e.target.closest('[data-prop]');
  if (!el) return;
  P.sliding = false;
  const key = Object.keys(SUB_PROPS).find((k) => SUB_PROPS[k] === el.dataset.prop);
  if (key) savePrefs({ [key]: Number(el.value) });
  else if (el.dataset.prop in PICTURE) savePicture();
  openPanel(P.panel, true);
});

// Drop a subtitle on the video to use it.
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (P && f) addSub(window.lf.pathOf(f));
});

// What a shortcut does when it is not simply one of ACTIONS. The keys are in keys.js.
const BY_KEY = {
  toggle, prev: playPrev, pip: () => api.window(pip ? 'full' : 'pip'), shot: screenshot, ab: loopPoint,
  volUp: () => setVolume((M.volume ?? 100) + 5), volDown: () => setVolume((M.volume ?? 100) - 5),
  slower: () => setSpeed((M.speed || 1) - 0.25), faster: () => setSpeed((M.speed || 1) + 0.25), normal: () => setSpeed(1),
  subEarlier: () => nudge('sub-delay', -0.1, 'Subtitles'), subLater: () => nudge('sub-delay', 0.1, 'Subtitles'),
  subToggle: () => { if (M.sid) { P.lastSid = M.sid; set('sid', 'no'); M.sid = false; flash('cc', 'Off'); } else if (tracks('sub').length) { set('sid', P.lastSid || 'auto'); flash('cc', 'On'); } },
  start: () => seekTo(0), chapterNext: () => jumpChapter(1), chapterPrev: () => jumpChapter(-1),
};
let KEYS = {};
function buildKeys() {
  KEYS = {
    k: toggle, j: () => skip(-1), l: () => skip(1), // as on YouTube, unless the viewer chose them for something else
    escape: () => { if (P.panel) closePanel(); else if (fullscreen) api.window('fullscreen'); else if (pip) api.window('full'); else api.close(); },
  };
  for (const [id] of SHORTCUTS) { const k = keyOf(id, prefs.keys); if (k) KEYS[k] = BY_KEY[id] || ACTIONS[id]; }
}
function jumpChapter(by) { const n = (M['chapter-list'] || []).length; if (n) set('chapter', Math.max(0, Math.min(n - 1, (M.chapter || 0) + by))); }

document.addEventListener('keydown', (e) => {
  if (!P || e.ctrlKey || e.altKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (e.target.closest('input:not([type=range]), select')) { if (k === 'escape') closePanel(); return; }
  if (e.target.closest('input[type=range]') && k.startsWith('arrow')) return;
  if (k === ' ' && e.target.closest('button')) return; // Space on a focused button presses it
  if (/^[0-9]$/.test(k)) { if (dur()) seekTo((dur() * Number(k)) / 10); }
  else if (KEYS[k]) KEYS[k]();
  else if (k === 'mediaplaypause') toggle();
  else return;
  e.preventDefault();
  showUi();
});
