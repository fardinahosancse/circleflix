// The main window: navigation, the local library, title pages. The provider's pages are in provider.js.
import { icon } from './icons.js';
import { esc, art, toast, histKey, epTag, modal, fmtSize, fmtDur, fmtTime } from './util.js';
import { onlineHomeView, onlineShelfView, browseView } from './provider.js';
import { ftpRootsView, ftpFolderView, loadFtpPost } from './ftp.js';
import { initDownloads, downloadsView, dlBtn, downloadMany, activeDownloads } from './extras.js';
import { applyTheme, initials, profileView, profileDialog, whoIsWatching } from './profile.js';
import { settingsView, bindShare } from './settings.js';
import { collectionTiles, collectionView, newCollection, importPlaylist, addToCollection } from './collections.js';

/* ---------------- state & helpers ---------------- */
export const S = { store: null, info: null, prov: null, lib: [], libById: new Map(), libStatus: null, home: null, cats: null, ftpRoots: null, posts: new Map(), downloads: {} };

const $ = (sel, root = document) => root.querySelector(sel);
export const view = () => $('#view');
// Library pictures are complete addresses. Provider pictures are addresses relative to its picture folder,
// and are only loaded while it is switched on.
export function img(name) {
  if (!name || /^(lf:|data:|\/lf-img\/)/.test(name)) return name || '';
  if (!S.prov) return '';
  try { const u = new URL(name, S.prov.imageBase || undefined); return /^https?:$/.test(u.protocol) ? (window.lf.image ? window.lf.image(u) : u.href) : ''; } catch { return ''; }
}
export const titleOf = (p) => p.name || p.title || 'Untitled';
export const poster = (p, big = false) => (big ? img(p.image || p.imageSm) : img(p.imageSm || p.image)) || art(titleOf(p));
export const isLocal = (id) => String(id).startsWith('local:');
const isUrl = (id) => String(id).startsWith('url:');
export const titleHref = (id) => (String(id).startsWith('ftp:') ? `#/ftp/${encodeURIComponent(String(id).slice(4))}` : `#/title/${encodeURIComponent(id)}`);
const isSeries = (p) => p.type === 'series';
export const fmtLeft = (h) => `${fmtDur(Math.max(0, (h.duration || 0) - (h.position || 0)))} left`;
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// A video opened by address or file, outside the library.
function urlPost(address) {
  let name = address;
  try { const u = new URL(address); name = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname); } catch { /* a path */ }
  name = name.split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]/g, ' ').trim() || address;
  return { id: `url:${address}`, type: 'singleVideo', name, title: name, image: '', imageSm: '', items: [{ season: 0, episode: 0, seasonName: '', title: name, url: address }] };
}

export async function getPost(id) {
  id = String(id);
  if (isLocal(id)) { const p = S.libById.get(id); if (!p) throw new Error('This title is no longer in your library.'); return p; }
  if (isUrl(id)) return urlPost(id.slice(4));
  if (!S.posts.has(id)) {
    const p = id.startsWith('ftp:') ? loadFtpPost(id.slice(4)) : window.lf.post(id);
    S.posts.set(id, p);
    p.catch(() => S.posts.delete(id));
  }
  return S.posts.get(id);
}

// Flatten a post into a playable list. Series: [{season, episode, ...}], movies: one item.
export function playlist(post) {
  if (post.items) return post.items; // library, addresses, finished downloads
  if (isSeries(post) && Array.isArray(post.content)) {
    const out = [];
    post.content.forEach((s, si) => (s.episodes || []).forEach((ep, ei) => out.push({
      season: si, episode: ei, seasonName: s.seasonName || `Season ${si + 1}`, title: ep.title || `Episode ${ei + 1}`, url: ep.link,
    })));
    return out.filter((x) => x.url);
  }
  const url = Array.isArray(post.content) ? (post.content[0] && (post.content[0].link || post.content[0])) : post.content;
  return url ? [{ season: 0, episode: 0, seasonName: '', title: titleOf(post), url }] : [];
}

/* ---------------- history ---------------- */
const downloaded = (id) => Object.values(S.downloads).some((d) => String(d.postId) === String(id) && d.status === 'done');
// Does this title come from the provider that is switched on?
function online(id) {
  if (!S.prov) return false;
  id = String(id);
  if (!id.startsWith('ftp:')) return S.prov.prefix ? id.startsWith(S.prov.prefix) : !id.startsWith('p:');
  try { const h = new URL(id.slice(4)).hostname; return S.prov.hosts.some((x) => h === x || h.endsWith(`.${x}`)); } catch { return false; }
}
// Titles of another provider or one that is switched off, or files that left the library, cannot be opened.
const reachable = (id) => (isLocal(id) ? S.libById.has(id) : (isUrl(id) && !window.lf.phone) || online(id) || downloaded(id));
export const canOpen = reachable;
export const history = () => Object.values(S.store.history).filter((h) => reachable(h.postId)).sort((a, b) => b.updatedAt - a.updatedAt);
export const lastFor = (postId) => Object.values(S.store.history).filter((h) => String(h.postId) === String(postId)).sort((a, b) => b.updatedAt - a.updatedAt)[0];
export const pct = (h) => (h && h.duration ? Math.min(100, (h.position / h.duration) * 100) : 0);
const seen = (p) => { const l = playlist(p); return l.length > 0 && l.every((x) => (S.store.history[histKey(p.id, x)] || {}).completed); };
const started = (p) => Boolean(lastFor(p.id));

export function continueWatching() {
  const ids = new Set();
  return history().filter((h) => { if (ids.has(h.postId)) return false; ids.add(h.postId); return !h.completed; });
}
export async function refreshStore() { S.store = await window.lf.store.get(); }

/* ---------------- playing ---------------- */
// What the player needs to know about a title.
function sessionOf(post, item) {
  const items = playlist(post);
  const { id, type, name, title, year, quality, image, imageSm, backdrop, genres, categories, ftp, imdb } = post;
  return { post: { id, type, name: name || title, year, quality, image, imageSm, backdrop, genres, categories, ftp, imdb, imageFull: img(image || imageSm) }, items, index: Math.max(0, items.findIndex((x) => x.url === item.url)) };
}
// Resolves the position to start from, or null when the viewer changed their mind.
function askResume(name, at) {
  return new Promise((resolve) => {
    let answer = null;
    const m = modal(`<h2>Continue watching?</h2><p>You stopped ${esc(name)} at ${fmtTime(at)}.</p><div class="modal-acts"><button type="button" class="btn btn-glass" id="arNew">Start over</button><button class="btn btn-primary" id="arGo">Continue</button></div>`, { onClose: () => resolve(answer) });
    m.$('#arNew').onclick = () => { answer = 0; m.close(); };
    m.$('form').onsubmit = () => { answer = at; m.close(); };
    m.$('#arGo').focus();
  });
}
export async function openPlayer(post, item, startAt = 0, queue = []) {
  const session = sessionOf(post, item);
  if (session.items[session.index].missing) { toast('This file is not available right now. Connect its drive and try again.', 'err'); return; }
  if (startAt > 30 && S.store.prefs.resume === 'ask') { startAt = await askResume(titleOf(post), startAt); if (startAt === null) return; }
  try {
    await window.lf.player.open({ ...session, startAt, queue });
  } catch (e) { toast(e.message, 'err'); }
}
// Play a title from its most relevant point: resume the last unfinished item, else the next one.
function nextUp(post) {
  const list = playlist(post);
  const last = lastFor(post.id);
  const i = last ? list.findIndex((x) => histKey(post.id, x) === last.key) : -1;
  if (i < 0) return { item: list[0], start: 0 };
  if (!last.completed) return { item: list[i], start: last.position || 0, last };
  return isSeries(post) && list[i + 1] ? { item: list[i + 1], start: 0, last } : { item: isSeries(post) ? list[0] : list[i], start: 0, last };
}
export async function playPost(postOrId) {
  try {
    const post = typeof postOrId === 'object' ? postOrId : await getPost(postOrId);
    const { item, start } = nextUp(post);
    if (!item) { toast('No playable file for this title', 'err'); return; }
    await openPlayer(post, item, start);
  } catch (e) { toast(e.message, 'err'); }
}
// Plays titles one after another. Those that cannot be opened now are left out.
export async function playQueue(entries) {
  const posts = (await Promise.all(entries.filter((x) => reachable(x.id)).map((x) => getPost(x.id).then((p) => (isUrl(x.id) ? { ...p, name: x.name } : p), () => null)))).filter((p) => p && !p.missing && playlist(p).length);
  if (!posts.length) { toast('None of these titles is available right now', 'err'); return; }
  const [first, ...rest] = posts.map((p) => ({ p, up: nextUp(p) }));
  await openPlayer(first.p, first.up.item, first.up.start, rest.map(({ p, up }) => sessionOf(p, up.item)));
}
const playAddress = (address) => {
  for (const p of S.lib) { const x = p.items.find((i) => i.url.toLowerCase() === address.toLowerCase()); if (x) { const h = S.store.history[histKey(p.id, x)]; return openPlayer(p, x, h && !h.completed ? h.position : 0); } }
  return playPost(urlPost(address));
};

/* ---------------- card templates ---------------- */
export function posterCard(p, rank = 0) {
  const h = lastFor(p.id);
  const bar = h && !h.completed && pct(h) > 1 ? `<div class="bar"><i style="width:${pct(h)}%"></i></div>` : '';
  const q = p.quality || '';
  const sub = p.local && isSeries(p) ? [p.year, plural(p.items.length, 'episode')] : [p.year, p.local ? '' : q];
  return `<a class="card ${p.missing ? 'gone' : ''}" href="${titleHref(p.id)}" title="${esc(titleOf(p))}">${rank ? `<span class="rank" aria-hidden="true">${rank}</span>` : ''}
    <div class="pic"><img loading="lazy" src="${esc(poster(p))}" data-t="${esc(titleOf(p))}" alt="">
      ${/2160|4k/i.test(q) ? '<span class="badge-q">4K</span>' : /1080/.test(q) ? '<span class="badge-q">HD</span>' : ''}
      <button class="play-hint" data-play="${esc(p.id)}" aria-label="Play ${esc(titleOf(p))}">${icon('play', 22)}</button>${bar}</div>
    <h3>${esc(titleOf(p))}</h3>
    <p class="sub">${esc(sub.filter(Boolean).join(' · ') || (isSeries(p) ? 'Series' : 'Movie'))}</p></a>`;
}

function wideCard(p) {
  return `<a class="wcard" href="${titleHref(p.id)}" title="${esc(titleOf(p))}"><div class="pic"><img loading="lazy" src="${esc(img(p.backdrop) || poster(p, true))}" data-t="${esc(titleOf(p))}" alt="">
    <div class="cap">${p.logo ? `<img src="${esc(p.logo)}" alt="${esc(titleOf(p))}">` : `<b>${esc(titleOf(p))}</b>`}<small>${esc([p.year, (p.genres || [])[0], p.watchTime].filter(Boolean).join(' · '))}</small></div></div></a>`;
}

export function contCard(h) {
  const p = isLocal(h.postId) ? S.libById.get(h.postId) : null; // the library may have found better pictures since
  const item = p && playlist(p).find((x) => histKey(p.id, x) === h.key);
  const still = item && item.thumb;
  const ep = h.type === 'series' ? [String(h.postId).startsWith('ftp:') ? `#${h.episode + 1}` : `S${h.season + 1} E${h.episode + 1}`, h.epTitle].filter(Boolean).join(' · ') : h.year || (isUrl(h.postId) ? 'Opened by address' : 'Movie');
  const status = h.completed ? `<span class="chip accent up">${icon('check', 14)} Watched</span>`
    : h.position < 5 ? '<span class="chip accent up">Up next</span>' : `<span class="left">${h.duration ? fmtLeft(h) : ''}</span>`;
  return `<div class="ccard" data-resume="${esc(h.key)}" role="button" tabindex="0" title="${esc(h.name)}">
    <div class="frame ${still ? 'still' : ''}">
      <img class="bgimg" src="${esc(still || poster(p || h, true))}" data-t="${esc(h.name)}" alt="">
      ${still ? '' : `<img class="thumb" src="${esc(poster(p || h))}" data-t="${esc(h.name)}" alt="">`}
      <div class="txt"><b>${esc(p ? p.name : h.name)}</b><span>${esc(ep)}</span></div>
      ${status}<div class="bar"><i style="width:${h.completed ? 100 : pct(h)}%"></i></div>
      <span class="play-hint">${icon('play', 18)}</span></div>
    <button class="rm" data-rm="${esc(h.key)}" title="Remove from history" aria-label="Remove from history">${icon('x', 14)}</button></div>`;
}

export function row(title, itemsHtml, { see = '', extra = '', style = '' } = {}) {
  if (!itemsHtml) return '';
  return `<section class="row ${style}"><div class="row-head"><h2>${esc(title)}</h2>${extra}${see ? `<a class="see" href="${see}">See all ${icon('chevR', 14)}</a>` : ''}</div>
    <div class="row-wrap"><button class="arrow l" data-scroll="-1" aria-label="Scroll left" tabindex="-1"><span>${icon('chevL', 18)}</span></button>
      <div class="track">${itemsHtml}</div><button class="arrow r" data-scroll="1" aria-label="Scroll right" tabindex="-1"><span>${icon('chevR', 18)}</span></button></div></section>`;
}
export const skeletonRows = () => `<div class="page">${[0, 1].map(() => `<div class="skel" style="height:22px;width:220px;margin:10px 0 16px"></div>
  <div style="display:flex;gap:16px;overflow:hidden">${Array(8).fill('<div class="skel" style="flex:none;width:178px;aspect-ratio:2/3"></div>').join('')}</div>`).join('')}</div>`;
export const emptyState = (ic, title, text, extra = '') => `<div class="empty"><div class="big">${icon(ic, 34)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>${extra}</div>`;
const metaLine = (parts, chips = '') => `<div class="meta">${parts.filter(Boolean).map((x) => (typeof x === 'string' ? esc(x) : x.html)).join('<span class="dot"></span>')}${chips}</div>`;
const star = (r) => (r ? { html: `<span class="star">${icon('star', 14)} ${esc(r)}</span>` } : '');

/* ---------------- hero, shared by Home and Discover ---------------- */
let cleanup = null;
export const setCleanup = (fn) => { const prev = cleanup; cleanup = () => { if (prev) prev(); fn(); }; };

export const heroShell = (items) => `<section class="hero" id="hero"><div class="hero-bg"><img id="heroBg" alt=""></div><div class="hero-poster"><img id="heroPoster" alt=""></div>
  <div class="hero-shade"></div><div class="hero-content" id="heroContent"></div>
  ${items.length > 1 ? `<div class="hero-dots">${items.map((_, i) => `<button data-hero="${i}" aria-label="Title ${i + 1}"></button>`).join('')}</div>
    <button class="hero-arrow l" data-step="-1" aria-label="Previous title">${icon('chevL', 34)}</button><button class="hero-arrow r" data-step="1" aria-label="Next title">${icon('chevR', 34)}</button>` : ''}</section>`;

export function runHero(items, { extra = () => '', describe } = {}) {
  let idx = 0;
  let timer;
  const show = (i, user) => {
    idx = (i + items.length) % items.length;
    const p = items[idx];
    const sharp = Boolean(p.local && !p.noPoster && p.backdrop);
    document.querySelectorAll('[data-hero]').forEach((b, k) => b.classList.toggle('active', k === idx));
    $('#hero').classList.toggle('soft', !sharp && !p.local);
    const bg = $('#heroBg');
    const fresh = bg.cloneNode(); // restarts the fade
    fresh.dataset.t = titleOf(p);
    fresh.src = sharp || p.local ? img(p.backdrop) || poster(p, true) : poster(p, true);
    bg.replaceWith(fresh);
    $('#heroPoster').src = poster(p, true);
    const last = lastFor(p.id);
    const c = $('#heroContent');
    c.classList.remove('swap'); void c.offsetWidth; c.classList.add('swap');
    c.innerHTML = `${p.logo ? `<img class="hero-logo" src="${esc(p.logo)}" alt="${esc(titleOf(p))}">` : `<h1 class="hero-title">${esc(titleOf(p))}</h1>`}
      ${metaLine([star(p.rating), p.year, isSeries(p) && p.local ? plural(p.items.length, 'episode') : p.watchTime, (p.genres || []).slice(0, 2).join(', ')], p.quality ? `<span class="chip">${esc(p.quality)}</span>` : '')}
      <p class="hero-desc" id="heroDesc">${esc(p.metaData || '')}</p>
      <div class="hero-actions"><button class="btn btn-primary" data-play="${esc(p.id)}">${icon('play', 18)} ${last && !last.completed ? 'Resume' : 'Play'}</button>
        <a class="btn btn-glass" href="${titleHref(p.id)}">${icon('info', 18)} Details</a>${extra(p)}</div>`;
    if (describe && !p.metaData) describe(p).then((t) => { const d = $('#heroDesc'); if (d && items[idx] === p) d.textContent = t || ''; }).catch(() => {});
    clearTimeout(timer);
    timer = setTimeout(() => show(idx + 1), user ? 20000 : 10000);
  };
  show(0);
  const onDot = (e) => { const b = e.target.closest('[data-hero]'); if (b) show(Number(b.dataset.hero), true); const s = e.target.closest('[data-step]'); if (s) show(idx + Number(s.dataset.step), true); };
  $('#hero').addEventListener('click', onDot);
  setCleanup(() => clearTimeout(timer));
}

/* ---------------- home ---------------- */
let picks = null; // tonight's random titles; they stay the same until reshuffled
function pickRandom() {
  const pool = S.lib.filter((p) => !p.missing);
  const fresh = shuffle(pool.filter((p) => !started(p)));
  picks = [...fresh, ...shuffle(pool.filter((p) => started(p) && !seen(p))), ...shuffle(pool.filter(seen))].map((p) => p.id);
}
const picked = () => { if (!picks) pickRandom(); const got = picks.map((id) => S.libById.get(id)).filter(Boolean); return [...got, ...S.lib.filter((p) => !picks.includes(p.id) && !p.missing)]; };

function welcomeView() {
  if (window.lf.phone) { view().innerHTML = `<div class="page">${emptyState('film', 'No videos yet', 'Add folders to LocalFlix on your computer, or switch to Online.')}</div>`; return; }
  view().innerHTML = `<div class="welcome"><div>
    <h1>Your movies.<br>One place to watch them.</h1>
    <p>Add the folders where you keep movies and shows. LocalFlix sorts them, finds posters and remembers where you stopped. Your files stay where they are.</p>
    <div class="drop">${icon('folderPlus', 38)}<div><b>Drop folders or videos here</b><p>Or choose them yourself.</p></div>
      <div class="acts-row"><button class="btn btn-primary" data-act="addFolder">${icon('folderPlus', 18)} Add folder</button><button class="btn btn-glass" data-act="addFiles">${icon('filePlus', 18)} Add files</button><button class="btn btn-glass" data-act="openUrl">${icon('link', 18)} Open address</button></div></div>
    <p class="alt">On a local network with a movie server? Switch to Online at the top.</p></div></div>`;
}

// Rows of the library and finished downloads. Used on their own offline, and below the provider online.
function localRows() {
  const all = picked();
  const tonight = all.filter((p) => !seen(p)).slice(0, 12);
  const recent = [...S.lib].sort((a, b) => b.addedAt - a.addedAt).slice(0, 24);
  const again = S.lib.filter(seen).slice(0, 20);
  const byGenre = new Map();
  for (const p of S.lib) for (const g of p.genres || []) { if (!byGenre.has(g)) byGenre.set(g, []); byGenre.get(g).push(p); }
  const liked = Object.entries(S.store.stats.byCat).sort((a, b) => b[1] - a[1]).map(([g]) => g).find((g) => (byGenre.get(g) || []).some((p) => !started(p)));
  const genres = [...byGenre].filter(([g, l]) => l.length > 2 && g !== liked).sort((a, b) => b[1].length - a[1].length).slice(0, 6);
  const dls = [...new Map(Object.values(S.downloads).filter((d) => d.status === 'done').map((d) => [String(d.postId), { ...d, id: d.postId }])).values()];
  return `${S.lib.length > 2 ? row('Tonight’s picks', tonight.map(wideCard).join(''), { extra: `<button class="btn btn-glass btn-sm" data-act="reshuffle">${icon('shuffle', 14)} Shuffle</button>` }) : ''}
    ${row('Recently added', recent.map((p) => posterCard(p)).join(''))}
    ${row('Downloaded', dls.map((d) => `<div class="card" data-dlplay="${esc(d.url)}" role="button" tabindex="0"><div class="pic"><img src="${esc(poster(d))}" data-t="${esc(d.name)}" alt=""><span class="play-hint">${icon('play', 22)}</span></div><h3>${esc(d.name)}</h3><p class="sub">Ready offline</p></div>`).join(''), { see: '#/downloads' })}
    ${liked ? row(`Because you like ${liked}`, byGenre.get(liked).filter((p) => !started(p)).slice(0, 24).map((p) => posterCard(p)).join('')) : ''}
    ${genres.map(([g, l]) => row(g, l.slice(0, 24).map((p) => posterCard(p)).join(''), { see: `#/movies/${encodeURIComponent(g)}` })).join('')}
    ${row('Watch again', again.map((p) => posterCard(p)).join(''))}`;
}
const addButtons = () => `<div class="acts-row"><button class="btn btn-primary" data-act="addFolder">${icon('folderPlus', 18)} Add folder</button><button class="btn btn-glass" data-act="addFiles">${icon('filePlus', 18)} Add files</button></div>`;

function homeView() {
  if (S.prov) return onlineHomeView(view(), localRows() + (S.lib.length || window.lf.phone ? '' : `<div class="notice">${icon('folderPlus', 24)}<div><b>Add your own movies</b><p>Choose the folders where you keep them.</p></div>${addButtons()}</div>`));
  const dl = Object.values(S.downloads).some((d) => d.status === 'done');
  if (!S.lib.length && !dl) {
    if (S.libStatus.files || (S.libStatus.scanning && S.libStatus.roots.length)) { view().innerHTML = `<div class="center-load"><div style="display:grid;justify-items:center;gap:16px"><div class="spinner"></div><b>Looking through your folders…</b></div></div>`; return undefined; }
    return welcomeView();
  }
  const all = picked();
  const withArt = all.filter((p) => !p.noPoster);
  const heroes = (withArt.length ? withArt : all).slice(0, 6);
  view().innerHTML = `${heroes.length ? heroShell(heroes) : ''}<div class="rows ${heroes.length ? '' : 'flat bare'}">
    ${row('Continue watching', continueWatching().slice(0, 20).map(contCard).join(''), { see: '#/history' })}
    ${localRows()}${S.lib.length ? '' : `<div class="notice">${icon('folderPlus', 24)}<div><b>Add your own movies</b><p>Choose the folders where you keep them.</p></div>${addButtons()}</div>`}</div>`;
  if (heroes.length) runHero(heroes, { extra: () => (S.lib.length > 1 ? `<button class="btn btn-glass" data-act="surprise">${icon('shuffle', 18)} Surprise me</button>` : '') });
  return undefined;
}

/* ---------------- offline / online ---------------- */
function paintMode() {
  $('#mode').innerHTML = [[false, 'Offline'], [true, 'Online']].map(([on, label]) => `<button data-online="${on}" class="${Boolean(S.prov) === on ? 'on' : ''}" aria-pressed="${Boolean(S.prov) === on}">${label}</button>`).join('');
  $('#private').hidden = !S.store.private;
  $('#mode').title = S.prov ? `Online with ${S.prov.name}` : 'Offline: only videos on this computer';
}
async function setMode(on, id = S.store.settings.provider) {
  if (on === Boolean(S.prov) && (!on || S.prov.id === id)) return;
  if (on) {
    const usable = (await window.lf.provider.list()).filter((p) => !p.error);
    if (!usable.some((p) => p.id === id)) { chooseProvider(usable); return; }
  }
  await setProvider(on ? id : null);
  if (location.hash === '#/home') route(); else location.hash = '#/home';
}
function chooseProvider(list) {
  const m = modal(`<h2>Go online</h2><p>Choose the movie server of your local network. LocalFlix remembers it.</p>
    ${list.map((p) => `<button type="button" class="app-card" data-pick="${esc(p.id)}">${icon('server', 26)}<div><b>${esc(p.name)}</b><small>${esc(p.description || p.hosts.join(', '))}</small></div>${icon('chevR', 18)}</button>`).join('')}
    <div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Stay offline</button><button type="button" class="btn btn-glass" id="cpAdd">${icon('filePlus', 16)} Add another</button></div>`);
  m.$('#cpAdd').onclick = () => { m.close(); location.hash = '#/settings/provider'; };
  m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) { m.close(); setMode(true, b.dataset.pick).catch((err) => toast(err.message, 'err')); } });
}

export async function loadHome() { if (!S.home) S.home = await window.lf.home(); return S.home; }

/* ---------------- movies and series of the library ---------------- */
const SORTS = [['added', 'Recently added'], ['name', 'A to Z'], ['year', 'Newest release'], ['rating', 'Highest rated'], ['watched', 'Recently watched']];
const filters = { sort: 'added', unwatched: false };
function shelfView(kind, genre) {
  const mine = S.lib.filter((p) => isSeries(p) === (kind === 'series'));
  const pool = kind === 'movies' && genre ? S.lib : mine; // a genre picked on Home covers both
  const genres = [...new Set(mine.flatMap((p) => p.genres || []))].sort();
  let list = pool.filter((p) => (!genre || (p.genres || []).includes(genre)) && (!filters.unwatched || !seen(p)));
  const by = { added: (a, b) => b.addedAt - a.addedAt, name: (a, b) => titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true }), year: (a, b) => Number(b.year || 0) - Number(a.year || 0), rating: (a, b) => Number(b.rating || 0) - Number(a.rating || 0), watched: (a, b) => ((lastFor(b.id) || {}).updatedAt || 0) - ((lastFor(a.id) || {}).updatedAt || 0) };
  list = list.sort(by[filters.sort]);
  const label = genre || (kind === 'movies' ? 'Movies' : 'Series');
  view().innerHTML = `<div class="page"><div class="page-title"><h1>${esc(label)}</h1><span class="count">${plural(list.length, 'title')}</span>
      <div class="actions">${S.prov ? `<div class="seg">${[['movies', 'Movies'], ['series', 'Series']].map(([k, l]) => `<button class="${k === kind ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>` : ''}<button class="btn btn-glass btn-sm" data-act="addFolder">${icon('folderPlus', 16)} Add folder</button></div></div>
    ${pool.length ? `<div class="tools"><select id="sort" aria-label="Sort by">${SORTS.map(([v, l]) => `<option value="${v}" ${v === filters.sort ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${genres.length || genre ? `<select id="genre" aria-label="Genre"><option value="">All genres</option>${[...new Set([...genres, ...(genre ? [genre] : [])])].map((g) => `<option ${g === genre ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>` : ''}
      <button class="chip ${filters.unwatched ? 'active' : ''}" id="unwatched" aria-pressed="${filters.unwatched}">Not watched yet</button></div>` : ''}
    ${list.length ? `<div class="grid">${list.map((p) => posterCard(p)).join('')}</div>` : pool.length ? emptyState('film', 'Nothing matches', 'Change the filters to see more.') : emptyState('film', `No ${kind} yet`, 'Add a folder and they show up here.', `<button class="btn btn-primary btn-sm" data-act="addFolder">Add folder</button>`)}</div>`;
  if (!pool.length) return;
  $('#sort').onchange = (e) => { filters.sort = e.target.value; shelfView(kind, genre); };
  $('#unwatched').onclick = () => { filters.unwatched = !filters.unwatched; shelfView(kind, genre); };
  if ($('#genre')) $('#genre').onchange = (e) => { location.hash = `#/${kind}${e.target.value ? `/${encodeURIComponent(e.target.value)}` : ''}`; };
}

async function searchView(q) {
  $('#searchInput').value = q;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (p) => { const t = [titleOf(p), p.parsed.title, p.year, ...(p.genres || []), ...(p.cast || []), ...(p.director || [])].join(' ').toLowerCase(); return words.every((w) => t.includes(w)); };
  const mine = S.lib.filter(hit).sort((a, b) => titleOf(b).toLowerCase().startsWith(words[0]) - titleOf(a).toLowerCase().startsWith(words[0]));
  const section = (name, html) => `<h2 class="sec">${esc(name)}</h2>${html}`;
  const draw = (online) => {
    view().innerHTML = `<div class="page"><div class="page-title"><h1>Search</h1><span class="count">“${esc(q)}”</span></div>
      ${mine.length ? section('In your library', `<div class="grid">${mine.map((p) => posterCard(p)).join('')}</div>`) : ''}
      ${online === 'busy' ? section(`On ${S.prov.name}`, '<div class="sentinel"><div class="spinner"></div></div>') : online && online.length ? section(`On ${S.prov.name}`, `<div class="grid">${online.map((p) => posterCard(p)).join('')}</div>`) : ''}
      ${!mine.length && online !== 'busy' && !(online && online.length) ? emptyState('search', 'Nothing found', 'Try a shorter word, a year, a genre or an actor.') : ''}</div>`;
  };
  if (!S.prov || !S.prov.has.search) { draw(null); return; }
  draw('busy');
  const hash = location.hash;
  const r = await window.lf.posts({ searchTerm: q, limit: 60 }).catch((e) => { toast(e.message, 'err'); return { posts: [] }; });
  if (location.hash === hash) draw(r.posts);
}

function historyView() {
  const all = history();
  view().innerHTML = `<div class="page"><div class="page-title"><h1>History</h1><span class="count">${plural(all.length, 'video')}</span>
      <div class="actions">${window.lf.phone ? '' : `<button class="btn btn-glass btn-sm" data-act="private">${icon('eyeOff', 16)} ${S.store.private ? 'End private session' : 'Private session'}</button>`}${all.length ? `<button class="btn btn-glass btn-sm" id="clearHist">${icon('trash', 16)} Clear all</button>` : ''}</div></div>
    ${all.length ? `<div class="grid hist">${all.map(contCard).join('')}</div>` : emptyState('clock', 'No history yet', 'Everything you watch shows up here with your progress.')}</div>`;
  const btn = $('#clearHist');
  if (btn) btn.onclick = async () => {
    if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.innerHTML = `${icon('alert', 16)} Click again to clear`; return; }
    await window.lf.store.clearHistory(); await refreshStore(); historyView();
  };
}

function listView() {
  const items = Object.values(S.store.list).filter((x) => !isLocal(x.id) || S.libById.has(x.id)).filter((x) => reachable(x.id)).sort((a, b) => b.addedAt - a.addedAt).map((x) => S.libById.get(x.id) || x);
  view().innerHTML = `<div class="page"><div class="page-title"><h1>My list</h1><span class="count">${plural(items.length, 'title')}</span>
      ${window.lf.phone ? '' : `<div class="actions"><button class="btn btn-glass btn-sm" data-act="newCollection">${icon('plus', 16)} New collection</button><button class="btn btn-glass btn-sm" data-act="importPlaylist">${icon('filePlus', 16)} Import playlist</button></div>`}</div>
    ${collectionTiles()}${items.length && collectionTiles() ? '<h2 class="sec">Saved titles</h2>' : ''}
    ${items.length ? `<div class="grid">${items.map((p) => posterCard(p)).join('')}</div>` : collectionTiles() ? '' : emptyState('bookmark', 'Your list is empty', 'Use “My list” on any title to save it for later.')}</div>`;
}

/* ---------------- title page ---------------- */
let season = 0;
async function detailView(id, keepSeason) {
  if (!isLocal(id)) view().innerHTML = '<div class="center-load"><div class="spinner"></div></div>';
  const post = await getPost(id);
  const list = playlist(post);
  const series = isSeries(post);
  const { item: up, last } = nextUp(post);
  const inList = () => Boolean(S.store.list[String(post.id)]);
  const seasons = series ? [...new Map(list.map((x) => [x.season, x.seasonName])).entries()].sort((a, b) => (a[0] < 0) - (b[0] < 0) || a[0] - b[0]) : [];
  if (!keepSeason || !seasons.some(([n]) => n === season)) season = up && series ? up.season : 0;
  const label = !last ? (series && up ? `Play ${epTag(post, up)}` : 'Play') : last.completed && !series ? 'Watch again' : series ? `${last.completed || last.position < 5 ? 'Play' : 'Resume'} ${epTag(post, up)}` : 'Resume';
  const sharp = post.local && post.backdrop && !post.noPoster;
  const plays = (S.store.stats.byTitle[titleOf(post)] || {}).plays;
  const cats = post.local ? (post.genres || []).map((g) => `<a class="chip" href="#/movies/${encodeURIComponent(g)}">${esc(g)}</a>`).join('')
    : (post.categories || []).map((c) => `<a class="chip" href="#/browse/${encodeURIComponent(c.parentId || c.id)}${c.parentId ? `/${encodeURIComponent(c.id)}` : ''}">${esc(c.name)}</a>`).join('');
  const facts = [['Director', (post.director || []).join(', ')], ['Cast', (post.cast || []).join(', ')], ['Watched', plays ? plural(plays, 'time') : ''], ['File', post.local && list.length === 1 ? `${window.lf.phone ? '' : `${list[0].url.split(/[\\/]/).pop()} · `}${fmtSize(list[0].size)}` : '']].filter(([, v]) => v);

  view().innerHTML = `<div class="detail"><div class="detail-bg ${sharp ? 'sharp' : ''}"><img src="${esc(sharp ? post.backdrop : poster(post, true))}" data-t="${esc(titleOf(post))}" alt=""></div>
    <div class="detail-top"><div class="detail-poster"><img src="${esc(poster(post, true))}" data-t="${esc(titleOf(post))}" alt=""></div>
      <div class="detail-info">${post.logo ? `<img class="hero-logo" src="${esc(post.logo)}" alt="${esc(titleOf(post))}">` : `<h1 class="hero-title">${esc(titleOf(post))}</h1>`}
        ${metaLine([star(post.rating), post.year, series ? `${plural(seasons.length, 'season')}, ${plural(list.length, 'episode')}` : '', post.watchTime], post.quality ? `<span class="chip">${esc(post.quality)}</span>` : '')}
        <div class="chips">${cats}</div>
        <p class="hero-desc">${esc(post.metaData || (post.local && !window.lf.phone ? 'No description found for this title. Use “Wrong title or poster?” to look it up under another name.' : 'No description available.'))}</p>
        ${last && !last.completed && last.duration ? `<div class="progress-line"><div class="bar"><i style="width:${pct(last)}%"></i></div><small>${fmtLeft(last)}</small></div>` : ''}
        <div class="hero-actions">
          ${list.length ? `<button class="btn btn-primary" id="mainPlay" ${post.missing ? 'disabled' : ''}>${icon('play', 18)} ${post.missing ? 'Drive not connected' : esc(label)}</button>` : '<span class="chip">No playable files</span>'}
          ${last && !series && !last.completed ? `<button class="btn btn-glass" id="restart">${icon('rewind', 18)} Start over</button>` : ''}
          <button class="btn btn-glass" id="listBtn"></button>
          ${!post.local && !series && list[0] ? dlBtn(post, list[0], true) : ''}
          <div class="more-menu"><button class="btn btn-glass" id="moreBtn" aria-label="More actions" aria-haspopup="menu">${icon('more', 18)}</button><div class="menu" id="menu" role="menu" hidden></div></div>
        </div>
        ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
      </div></div>
    ${series || list.length > 1 ? `<section class="episodes"><div class="ep-head"><h2>${series ? 'Episodes' : 'Files'}</h2><div class="seasons" id="seasons"></div>
        ${series && !post.local ? `<button class="btn btn-glass btn-sm" id="dlSeason" style="margin-left:auto">${icon('download', 15)} Download season</button>` : ''}</div>
      <div class="ep-grid" id="epGrid"></div></section>` : ''}</div>`;

  const paintList = () => { $('#listBtn').innerHTML = `${icon(inList() ? 'check' : 'plus', 18)} My list`; };
  paintList();
  const shown = () => (series ? list.filter((x) => x.season === season) : list);
  const paintEps = () => {
    $('#seasons').innerHTML = seasons.length > 1 ? seasons.map(([n, name]) => `<button class="chip ${n === season ? 'active' : ''}" data-season="${n}">${esc(name)}</button>`).join('') : '';
    $('#epGrid').innerHTML = shown().map((x) => {
      const h = S.store.history[histKey(post.id, x)];
      return `<div class="ep ${x.thumb ? 'still' : ''} ${up === x && series ? 'current' : ''} ${x.missing ? 'gone' : ''}" data-ep="${list.indexOf(x)}" role="button" tabindex="0" title="${esc(x.overview || x.title)}">
        <img loading="lazy" src="${esc(x.thumb || poster(post))}" data-t="${esc(titleOf(post))}" alt="">${x.thumb ? '' : `<span class="num">${x.episode + 1}</span>`}
        <div class="tags">${series ? `<span>E${x.episode + 1}</span>` : ''}${h && h.completed ? `<span class="done">${icon('check', 12)} Watched</span>` : h && h.duration && h.position > 5 ? `<span>${fmtLeft(h)}</span>` : x.duration ? `<span>${fmtDur(x.duration)}</span>` : ''}</div>
        <div class="t">${esc(x.title)}</div><span class="play-hint">${icon('play', 20)}</span>${post.local ? '' : dlBtn(post, x)}
        ${h && h.duration ? `<div class="bar"><i style="width:${h.completed ? 100 : pct(h)}%"></i></div>` : ''}</div>`;
    }).join('');
  };
  if ($('#epGrid')) {
    paintEps();
    $('#seasons').onclick = (e) => { const b = e.target.closest('[data-season]'); if (b) { season = Number(b.dataset.season); paintEps(); } };
    $('#epGrid').onclick = (e) => { const el = e.target.closest('[data-ep]'); if (!el) return; const x = list[Number(el.dataset.ep)]; const h = S.store.history[histKey(post.id, x)]; openPlayer(post, x, h && !h.completed ? h.position : 0); };
    if ($('#dlSeason')) $('#dlSeason').onclick = () => downloadMany(post, shown());
  }
  if ($('#mainPlay')) $('#mainPlay').onclick = () => playPost(post);
  if ($('#restart')) $('#restart').onclick = () => openPlayer(post, list[0], 0);
  $('#listBtn').onclick = async () => {
    const on = await window.lf.store.toggleList({ id: post.id, name: titleOf(post), title: post.title, image: post.image, imageSm: post.imageSm, quality: post.quality, year: post.year, type: post.type });
    await refreshStore(); paintList(); toast(on ? 'Added to My list' : 'Removed from My list');
  };
  const again = () => detailView(id, true);
  const mark = async (done) => {
    if (done) for (const x of list) await window.lf.store.upsertHistory({ key: histKey(post.id, x), postId: post.id, type: post.type, name: titleOf(post), image: post.image, imageSm: post.imageSm, year: post.year, quality: post.quality, season: x.season, episode: x.episode, epTitle: x.title, url: x.url, position: x.duration || 1, duration: x.duration || 1, completed: true });
    else await window.lf.store.removeHistory(list.map((x) => histKey(post.id, x)));
    await refreshStore(); again();
  };
  const MENU = [[seen(post) ? 'eyeOff' : 'check', seen(post) ? 'Mark as not watched' : 'Mark as watched', () => mark(!seen(post))],
    ...(window.lf.phone ? [] : [['layers', 'Add to a collection', () => addToCollection(post)]]),
    ...(post.local ? [['refresh', 'Wrong title or poster?', () => fixDialog(post)],
      ['pencil', 'Edit details', () => editDialog(post)],
      ['image', 'Choose a poster', async () => { if (await window.lf.lib.setPoster(post.id)) { await loadLibrary(); again(); } }],
      ['folderOpen', 'Show in folder', () => window.lf.lib.reveal(list[0].url)],
      ['activity', list.length > 1 ? 'Check files for damage' : 'Check file for damage', () => checkDialog(list)],
      ['eyeOff', 'Hide from library', async () => { await window.lf.lib.hide(post.id); await loadLibrary(); toast('Hidden. Bring it back in Settings.'); location.hash = '#/home'; }]] : [])];
  $('#menu').innerHTML = MENU.map(([ic, l], i) => `<button data-m="${i}" role="menuitem">${icon(ic, 17)} ${l}</button>`).join('');
  $('#moreBtn').onclick = (e) => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; };
  $('#menu').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; $('#menu').hidden = true; Promise.resolve(MENU[Number(b.dataset.m)][2]()).catch((err) => toast(err.message, 'err')); };
}

function fixDialog(post) {
  const m = modal(`<h2>Find the right title</h2><p>Enter the name as it appears on TMDB or IMDb. Your files are not renamed.</p>
    <div class="two"><label class="field"><span>Title</span><input id="fxT" value="${esc(titleOf(post))}" autocomplete="off"></label><label class="field"><span>Year</span><input id="fxY" value="${esc(post.year || '')}" inputmode="numeric" maxlength="4"></label></div>
    <p class="err" id="fxE"></p><div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Cancel</button><button class="btn btn-primary" id="fxOk">Look up</button></div>`);
  m.$('form').onsubmit = async () => {
    m.$('#fxOk').disabled = true; m.$('#fxE').textContent = '';
    try {
      const found = await window.lf.lib.fix(post.id, { title: m.$('#fxT').value, year: m.$('#fxY').value });
      await loadLibrary(); m.close(); toast(found ? 'Title updated' : 'Name saved, but no artwork was found for it', found ? '' : 'err'); route(true);
    } catch (e) { m.$('#fxE').textContent = e.message; m.$('#fxOk').disabled = false; }
  };
}

function editDialog(post) {
  const m = modal(`<h2>Edit details</h2><p>What you write here stays, whatever the catalogs say.</p>
    <div class="two"><label class="field"><span>Title</span><input id="edT" value="${esc(titleOf(post))}" autocomplete="off"></label><label class="field"><span>Year</span><input id="edY" value="${esc(post.year || '')}" inputmode="numeric" maxlength="4"></label></div>
    <label class="field"><span>Genres, separated by commas</span><input id="edG" value="${esc((post.genres || []).join(', '))}" autocomplete="off"></label>
    <label class="field"><span>Description</span><textarea id="edD" rows="5">${esc(post.metaData || '')}</textarea></label>
    <p class="err" id="edE"></p><div class="modal-acts">${post.edited ? '<button type="button" class="btn btn-glass" id="edR">Undo my changes</button>' : '<button type="button" class="btn btn-glass" data-close>Cancel</button>'}<button class="btn btn-primary">Save</button></div>`);
  const save = async (own) => { try { await window.lf.lib.edit(post.id, own); await loadLibrary(); m.close(); route(true); } catch (e) { m.$('#edE').textContent = e.message; } };
  if (m.$('#edR')) m.$('#edR').onclick = () => save(null);
  m.$('form').onsubmit = () => save({ name: m.$('#edT').value, year: m.$('#edY').value, genres: m.$('#edG').value.split(','), description: m.$('#edD').value });
}

// Reads every file from start to end and lists what the decoder complained about.
function checkDialog(list) {
  let open = true;
  const m = modal(`<h2>Checking for damage</h2><p>Each file is read from start to end. This can take several minutes.</p><div class="check" id="ckL"></div><div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Close</button></div>`, { onClose: () => { open = false; window.lf.lib.check(null); } });
  const rows = list.map((x) => ({ x, state: 'wait' }));
  const paint = () => { if (open) m.$('#ckL').innerHTML = rows.map(({ x, state, text }) => `<div class="path-row">${state === 'run' ? '<div class="spinner"></div>' : icon({ wait: 'clock', ok: 'circleCheck', bad: 'alert' }[state], 18)}<span>${esc(x.url.split(/[\\/]/).pop())}${text ? `<br><em title="${esc(text)}">${esc(text)}</em>` : ''}</span></div>`).join(''); };
  (async () => {
    for (const r of rows) {
      if (!open) return;
      r.state = 'run'; paint();
      try {
        const found = r.x.missing ? ['The drive is not connected.'] : await window.lf.lib.check(r.x.url);
        r.state = found.length ? 'bad' : 'ok';
        r.text = found.length ? `${plural(found.length, 'problem')}. First: ${found[0]}` : '';
      } catch (e) { r.state = 'bad'; r.text = e.message; }
      paint();
    }
    if (open) m.$('h2').textContent = rows.some((r) => r.state === 'bad') ? 'Problems found' : 'No damage found';
  })();
}

async function duplicatesView() {
  const sets = await window.lf.lib.duplicates();
  view().innerHTML = `<div class="page"><div class="page-title"><h1>Duplicates</h1><span class="count">${plural(sets.length, 'title')}</span></div>
    ${sets.length ? `<p class="lead">The same film or episode more than once, best quality first. LocalFlix never deletes files; open the folder to do that yourself.</p>${sets.map((d) => `<section class="panel dup"><h3><a href="${titleHref(d.id)}">${esc(d.name)}</a></h3>${d.files.map((f) => `<div class="path-row">${icon('fileVideo', 18)}<span title="${esc(f.path)}">${esc(f.path)}</span><em>${[f.height ? `${f.width}×${f.height}` : '', fmtSize(f.size)].filter(Boolean).join(' · ')}</em><button class="ibtn" data-reveal="${esc(f.path)}" title="Show in folder" aria-label="Show in folder">${icon('folderOpen', 16)}</button></div>`).join('')}</section>`).join('')}` : emptyState('circleCheck', 'No duplicates', 'Every film and episode is in your library once.')}</div>`;
  view().querySelector('.page').onclick = (e) => { const b = e.target.closest('[data-reveal]'); if (b) window.lf.lib.reveal(b.dataset.reveal); };
}

function openUrlDialog() {
  const recent = [...new Set(Object.values(S.store.history).filter((h) => isUrl(h.postId)).sort((a, b) => b.updatedAt - a.updatedAt).map((h) => h.url))].slice(0, 6);
  const m = modal(`<h2>Open</h2><p>Paste a video address, or choose a file. http, https, ftp, ftps, rtsp, rtsps, rtmp and udp work.</p>
    <label class="field"><span>Address</span><input id="ouU" placeholder="rtsp://camera.local/stream" autocomplete="off" spellcheck="false"></label><p class="err" id="ouE"></p>
    ${recent.length ? `<div class="recent">${recent.map((u) => `<button type="button" data-u="${esc(u)}" title="${esc(u)}">${esc(u)}</button>`).join('')}</div>` : ''}
    <div class="modal-acts"><button type="button" class="btn btn-glass" id="ouF">${icon('fileVideo', 17)} Choose file</button><button class="btn btn-primary">${icon('play', 17)} Play</button></div>`);
  const go = (u) => { m.close(); playAddress(u); };
  m.$('form').onsubmit = () => {
    const u = m.$('#ouU').value.trim().replace(/^"|"$/g, '');
    if (!/^[a-z][a-z0-9+.-]*:\/\/.+/i.test(u) && !/^[a-z]:[\\/]|^\\\\/i.test(u)) { m.$('#ouE').textContent = 'Enter a full address, for example https://example.com/video.mp4'; return; }
    go(u);
  };
  m.$('#ouF').onclick = async () => { const [f] = await window.lf.lib.pickFile(); if (f) go(f); };
  m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (b) go(b.dataset.u); });
}

/* ---------------- router ---------------- */
export function renderNav() {
  const active = location.hash.split('/')[1] || 'home';
  const sub = location.hash.replace(/^#\//, '');
  const a = (r, label, ic, extra = '') => `<a href="#/${r}" class="${r === active || (r.includes('/') && sub.startsWith(r)) ? 'active' : ''}" title="${label}">${icon(ic, 20)}<span>${label}</span>${extra}</a>`;
  const n = activeDownloads();
  const { has, shelves } = S.prov || {};
  paintMode();
  // Tabs switch between kinds of titles; the rail holds places. Online, the tabs show the provider and "Local" this computer.
  const tab = (r, label, on = r === active || sub.startsWith(`${r}/`) || r === sub) => `<a href="#/${r}" class="${on ? 'active' : ''}">${label}</a>`;
  $('#tabs').innerHTML = tab('home', 'All') + (S.prov
    ? `${shelves.movies ? tab('online/movies', 'Movies') : ''}${shelves.series ? tab('online/series', 'Series') : ''}${tab('movies', 'Local', active === 'movies' || active === 'series')}`
    : tab('movies', 'Movies') + tab('series', 'Series'));
  $('#sideNav').innerHTML = a('home', 'Home', 'home')
    + (S.prov ? `${has.browse ? a('browse', 'Browse', 'grid') : ''}${has.folders ? a('ftp', 'Folders', 'server') : ''}${a('movies', 'Local movies', 'film')}${a('series', 'Local series', 'tv')}` : a('movies', 'Movies', 'film') + a('series', 'Series', 'tv'))
    + a('list', 'My list', 'bookmark') + a('history', 'History', 'clock')
    + (S.prov || Object.keys(S.downloads).length ? a('downloads', 'Downloads', 'download', n ? `<span class="dot">${n}</span>` : '') : '');
  const p = S.store.profile;
  $('#sideFoot').innerHTML = a('settings', 'Settings', 'settings') + (p ? `<a href="#/profile" class="who ${active === 'profile' ? 'active' : ''}" title="${esc(p.name)}"><div class="avatar" ${p.picture ? `style="background-image:url('${esc(p.picture)}')"` : ''}>${p.picture ? '' : esc(initials(p.name))}</div><div><b>${esc(p.name)}</b><small>Profile</small></div></a>` : '');
}

export async function route(keep = false) {
  if (cleanup) { cleanup(); cleanup = null; }
  const top = view().scrollTop;
  const [name = 'home', a, b] = location.hash.replace(/^#\/?/, '').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  renderNav();
  if (keep !== true) view().scrollTop = 0;
  if (name !== 'search') $('#searchInput').value = '';
  const online = ['online', 'browse', 'ftp'].includes(name);
  try {
    if (online && !S.prov) { location.hash = '#/home'; return; }
    if (name === 'movies' || name === 'series') shelfView(name, a);
    else if (name === 'downloads') downloadsView(view());
    else if (name === 'profile') await profileView(view());
    else if (name === 'settings') await settingsView(view(), a);
    else if (name === 'search') await searchView(a || '');
    else if (name === 'history') historyView();
    else if (name === 'list') listView();
    else if (name === 'collection') collectionView(a);
    else if (name === 'duplicates' && !window.lf.phone) await duplicatesView();
    else if (name === 'title') await detailView(a, keep === true);
    else if (name === 'online') await onlineShelfView(view(), a);
    else if (name === 'browse') await browseView(view(), a, b);
    else if (name === 'ftp') await (a ? ftpFolderView(view(), a) : ftpRootsView(view()));
    else await homeView();
  } catch (e) {
    console.error(e);
    const net = S.prov && !isLocal(a || '');
    view().innerHTML = `<div class="page">${emptyState(net ? 'wifiOff' : 'alert', net ? `Can’t reach ${S.prov.name}` : 'This page can’t be shown', e.message || String(e), '<button class="btn btn-primary btn-sm" data-act="retry">Try again</button>')}</div>`;
  }
  if (keep === true) { view().style.scrollBehavior = 'auto'; view().scrollTop = top; view().style.scrollBehavior = ''; }
  paintTopbar();
}
function paintTopbar() { $('#topbar').classList.toggle('solid', !$('.hero, .detail, .welcome', view()) || view().scrollTop > 60); }

/* ---------------- library updates ---------------- */
let libSig = '';
export async function loadLibrary() {
  [S.lib, S.libStatus] = await Promise.all([window.lf.lib.list(), window.lf.lib.status()]);
  S.libById = new Map(S.lib.map((p) => [p.id, p]));
  const sig = JSON.stringify(S.lib);
  const changed = sig !== libSig;
  libSig = sig;
  return changed;
}
let libTimer;
let libBusy = false;
function paintScan() {
  const s = S.libStatus;
  const text = s.scanning ? 'Looking for videos' : s.pending ? `Getting pictures (${s.pending})` : '';
  $('#scanState').innerHTML = text ? `<div class="scanline"><div class="spinner"></div><span>${text}</span></div>` : '';
}
function onLibrary(status) {
  S.libStatus = status;
  paintScan();
  if (libTimer || libBusy) return;
  libTimer = setTimeout(async () => { // a scan reports often; the page follows at a calm pace
    libTimer = null; libBusy = true;
    const changed = await loadLibrary().catch(() => false);
    libBusy = false;
    paintScan();
    const name = location.hash.split('/')[1] || 'home';
    if (name === 'settings' || (changed && ['home', 'movies', 'series', 'list', 'title', 'history'].includes(name) && !$('.modal-back') && !$('#menu:not([hidden])') && !document.activeElement.matches('select'))) route(true);
    else if (!S.lib.length && name === 'home') route(true);
  }, 1200);
}
async function addToLibrary(fn) {
  try { const n = await fn(); if (n) { toast('Added. Looking for videos…'); if (!S.lib.length) location.hash = '#/home'; onLibrary(await window.lf.lib.status()); } } catch (e) { toast(e.message, 'err'); }
}

export async function setProvider(id) {
  await window.lf.store.setSettings(id ? { provider: id, online: true } : { online: false });
  S.prov = await window.lf.provider.active();
  S.home = null; S.cats = null; S.ftpRoots = null; S.posts.clear();
  await refreshStore();
  renderNav();
}

/* ---------------- global events ---------------- */
export const ACTS = {
  addFolder: () => addToLibrary(window.lf.lib.addFolder), addFiles: () => addToLibrary(window.lf.lib.addFiles), openUrl: openUrlDialog,
  reshuffle: () => { pickRandom(); route(true); },
  surprise: () => { const pool = S.lib.filter((p) => !p.missing && !seen(p) && location.hash !== titleHref(p.id)); const p = shuffle(pool.length ? pool : S.lib)[0]; if (p) location.hash = titleHref(p.id); },
  newCollection, importPlaylist: () => importPlaylist().catch((e) => toast(e.message, 'err')),
  private: async () => { const on = !S.store.private; await window.lf.store.setPrivate(on); await refreshStore(); route(true); toast(on ? 'Private session. History and statistics are paused until you end it or close LocalFlix.' : 'Private session ended'); },
  retry: () => { S.home = null; S.cats = null; S.ftpRoots = null; route(); },
};

function bindGlobal() {
  document.addEventListener('click', async (e) => {
    const t = e.target;
    const menu = $('#menu');
    if (menu && !t.closest('.more-menu')) menu.hidden = true;
    const mode = t.closest('[data-online]');
    if (mode) { setMode(window.lf.phone ? !S.prov : mode.dataset.online === 'true').catch((err) => toast(err.message, 'err')); return; }
    const kind = t.closest('[data-kind]');
    if (kind) { location.hash = `#/${kind.dataset.kind}`; return; }
    const act = t.closest('[data-act]');
    if (act && ACTS[act.dataset.act]) { e.preventDefault(); ACTS[act.dataset.act](); return; }
    const rm = t.closest('[data-rm]');
    if (rm) { await window.lf.store.removeHistory(rm.dataset.rm); await refreshStore(); rm.closest('.ccard').remove(); return; }
    const sc = t.closest('[data-scroll]');
    if (sc) { const tr = sc.parentElement.querySelector('.track'); tr.scrollBy({ left: Number(sc.dataset.scroll) * tr.clientWidth * 0.85 }); return; }
    const play = t.closest('[data-play]');
    if (play) { e.preventDefault(); playPost(play.dataset.play); return; }
    const resume = t.closest('[data-resume]');
    if (!resume) return;
    const h = S.store.history[resume.dataset.resume];
    if (!h) return;
    try {
      const post = await getPost(h.postId);
      const item = playlist(post).find((x) => histKey(post.id, x) === h.key);
      if (item) openPlayer(post, item, h.completed ? 0 : h.position); else location.hash = titleHref(h.postId);
    } catch (err) { // offline: the finished download still plays
      const d = S.downloads[h.url];
      if (d && d.status === 'done') playPost({ id: h.postId, type: h.type, name: h.name, image: h.image, imageSm: h.imageSm, items: [{ season: h.season, episode: h.episode, seasonName: d.seasonName, title: d.title, url: h.url }] });
      else toast(err.message, 'err');
    }
  });
  view().addEventListener('scroll', paintTopbar, { passive: true });

  const input = $('#searchInput');
  let deb;
  input.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => { const q = input.value.trim(); if (q.length > 1) location.hash = `#/search/${encodeURIComponent(q)}`; }, S.prov ? 380 : 160); });
  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest('input, textarea, select');
    if (e.key === '/' && !typing && !$('.modal-back')) { e.preventDefault(); input.focus(); input.select(); }
    if (e.key === 'Escape' && e.target === input) input.blur();
    if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openUrlDialog(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); }
  });
  window.addEventListener('hashchange', () => route());
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true); // posters fade in
  document.addEventListener('error', (e) => { const i = e.target; if (i.tagName === 'IMG' && !i.dataset.failed) { i.dataset.failed = '1'; i.src = art(i.dataset.t || ''); } }, true);

  let depth = 0;
  const files = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  document.addEventListener('dragenter', (e) => { if (files(e)) { depth++; document.body.classList.add('dropping'); } });
  document.addEventListener('dragleave', (e) => { if (files(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dropping'); } });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault(); depth = 0; document.body.classList.remove('dropping');
    const paths = [...e.dataTransfer.files].map((f) => window.lf.pathOf(f)).filter(Boolean);
    if (paths.length) addToLibrary(() => window.lf.lib.addPaths(paths));
  });

  window.lf.lib.onUpdate(onLibrary);
  if (!window.lf.phone) bindShare();
  window.lf.onOpen((list) => { if (list[0]) playAddress(list[0]); });
  if (window.lf.phone) window.lf.phone.bind({ back: () => { const m = [...document.querySelectorAll('.modal-back')].pop(); if (m) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; } if (location.hash === '#/home') return false; window.history.back(); return true; } });
  window.lf.onGo((hash) => { location.hash = hash; });
  window.lf.player.onClosed(async () => { // progress bars everywhere reflect the new position
    await refreshStore();
    const name = location.hash.split('/')[1] || 'home';
    if (!['search', 'browse', 'settings'].includes(name)) route(true);
  });
}

(async function boot() {
  $('#private').innerHTML = `${icon('eyeOff', 15)} Private`;
  $('#searchIcon').innerHTML = icon('search', 18);
  $('#openBtn').innerHTML = `${icon('link', 16)} Open`;
  $('#openBtn').title = 'Open a file or address (Ctrl+O)';
  $('#openBtn').onclick = openUrlDialog;
  const splash = new Promise((r) => setTimeout(r, 2000));
  window.lf.info().then(({ version }) => {
    $('#version').textContent = `Version ${version}`;
    $('.logo').title = `LocalFlix ${version}`;
    const own = window.lf.phone ? window.lf.phone.version : version; // the Android app has a version of its own
    if (own && $('#splashVersion')) $('#splashVersion').textContent = `Version ${own}`;
  }).catch(() => {});
  [S.info, S.prov] = await Promise.all([window.lf.info(), window.lf.provider.active(), refreshStore(), loadLibrary()]);
  applyTheme(S.store.prefs.theme);
  await initDownloads();
  bindGlobal();
  await splash;
  $('#splash').classList.add('out');
  setTimeout(() => $('#splash').remove(), 600);
  if (!S.store.profile) await profileDialog({ first: true });
  else if (S.store.profiles.length > 1) await whoIsWatching();
  paintScan();
  if (!location.hash) window.history.replaceState(null, '', '#/home');
  await route();
  window.lf.ready();
})();
