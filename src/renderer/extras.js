// Downloads from the connected provider.
import { icon } from './icons.js';
import { esc, art, toast, histKey, fmtSize, fmtDur, modal } from './util.js';
import { S, img, getPost, playlist, openPlayer, renderNav } from './app.js';

const poster = (o) => img(o.imageSm || o.image) || art(o.name || '');

const metas = new Map(); // url -> metadata needed to start a download

function dlInner(url, big) {
  const d = S.downloads[url];
  const label = (ic, text) => `${icon(ic, big ? 18 : 15)}${big ? ` ${text}` : ''}`;
  if (!d) return label('download', 'Download');
  if (d.status === 'done') return label('circleCheck', 'Downloaded');
  if (d.status === 'downloading') return `${big ? icon('download', 18) + ' ' : ''}${d.size ? Math.floor((d.received / d.size) * 100) : 0}%`;
  if (d.status === 'queued') return label('timer', 'Queued');
  if (d.status === 'error') return label('alert', 'Retry download');
  return label('pause', 'Paused');
}

// A download button for one playable item. Clicks are handled globally (see initExtras).
export function dlBtn(post, item, big = false) {
  metas.set(item.url, {
    url: item.url, postId: post.id, name: post.name || post.title, year: post.year, type: post.type,
    image: post.image, imageSm: post.imageSm, quality: post.quality,
    season: item.season, episode: item.episode, seasonName: item.seasonName, title: item.title,
  });
  const d = S.downloads[item.url];
  return `<button class="dlbtn ${big ? 'btn btn-glass' : ''} ${d && d.status === 'done' ? 'is-done' : ''}" data-dlurl="${esc(item.url)}" ${big ? 'data-big="1"' : ''} title="Download for offline">${dlInner(item.url, big)}</button>`;
}

// The first download asks where to save. Resolves false when the user cancels.
function folderReady() {
  if (S.dlFolder.chosen) return Promise.resolve(true);
  return new Promise((resolve) => {
    const m = modal(`<h2>Where should downloads go?</h2><p>LocalFlix makes a folder named “LocalFlix” there. You can change this later in Settings.</p>
      <div class="path-row">${icon('folder', 18)}<span title="${esc(S.dlFolder.path)}">${esc(S.dlFolder.path)}</span></div><p class="err" id="dfE" role="alert"></p>
      <div class="modal-acts"><button type="button" class="btn btn-glass" id="dfPick">Choose another place</button><button class="btn btn-primary">Save here</button></div>`, { onClose: () => resolve(S.dlFolder.chosen) });
    const use = async (ask) => { try { const f = await ask(); if (f) { S.dlFolder = f; m.close(); } } catch (e) { m.$('#dfE').textContent = e.message; } };
    m.$('form').onsubmit = () => use(window.lf.dl.useDefault);
    m.$('#dfPick').onclick = () => use(window.lf.dl.chooseFolder);
  });
}

export async function downloadMany(post, items) {
  if (!(await folderReady())) return;
  let n = 0;
  for (const item of items) {
    if (S.downloads[item.url]) continue;
    dlBtn(post, item);
    S.downloads[item.url] = await window.lf.dl.add(metas.get(item.url));
    n++;
  }
  toast(n ? `${n} download${n > 1 ? 's' : ''} added` : 'Already in Downloads');
  refreshDlButtons();
}

function refreshDlButtons(url) {
  document.querySelectorAll('[data-dlurl]').forEach((b) => {
    if (url && b.dataset.dlurl !== url) return;
    const d = S.downloads[b.dataset.dlurl];
    b.innerHTML = dlInner(b.dataset.dlurl, Boolean(b.dataset.big));
    b.classList.toggle('is-done', Boolean(d && d.status === 'done'));
  });
  if (activeDownloads() !== shownActive) { shownActive = activeDownloads(); renderNav(); }
}
let shownActive = 0;
export const activeDownloads = () => Object.values(S.downloads).filter((d) => d.status === 'downloading' || d.status === 'queued').length;

async function onDlClick(btn) {
  const url = btn.dataset.dlurl;
  const d = S.downloads[url];
  if (!d) {
    if (!(await folderReady())) return;
    S.downloads[url] = await window.lf.dl.add(metas.get(url));
    toast('Download started');
  } else if (d.status === 'done') { location.hash = '#/downloads'; return; }
  else if (unfinished(d) && d.status !== 'error') { manageDialog(d); return; }
  else await window.lf.dl.resume(url);
  refreshDlButtons(url);
}

const unfinished = (d) => d.status !== 'done';
async function cancel(items) {
  if (!items.length) return;
  await window.lf.dl.remove(items.map((d) => d.url));
  toast(items.length === 1 ? 'Download cancelled' : `${items.length} downloads cancelled`);
}
// The button on a title page: pause, go on or cancel.
function manageDialog(d) {
  const paused = d.status === 'paused';
  const m = modal(`<h2>${paused ? 'Download paused' : 'Downloading'}</h2><p>${esc(d.title)}</p>
    <div class="modal-acts"><button type="button" class="btn btn-glass" id="mdStop">${icon('x', 16)} Cancel download</button><button class="btn btn-primary">${paused ? 'Resume' : 'Pause'}</button></div><button type="button" class="skip" data-close>Close</button>`);
  const act = (fn) => async () => { m.close(); try { await fn(); } catch (e) { toast(e.message, 'err'); } };
  m.$('#mdStop').onclick = act(() => cancel([d]));
  m.$('form').onsubmit = act(() => (paused ? window.lf.dl.resume(d.url) : window.lf.dl.pause(d.url)));
}
// Deleting finished videos cannot be undone, so it asks. Cancelling an unfinished one does not.
function deleteDialog(items) {
  if (!items.length) return;
  const m = modal(`<h2>Delete ${items.length === 1 ? 'this video' : `${items.length} videos`}?</h2><p>${esc(items[0].name)}${items.length === 1 && items[0].title !== items[0].name ? `: ${esc(items[0].title)}` : ''}. The files are deleted from your disk for good.</p>
    <div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Keep</button><button class="btn btn-danger">Delete</button></div>`);
  m.$('form').onsubmit = async () => { m.close(); try { await window.lf.dl.remove(items.map((d) => d.url)); toast('Deleted'); } catch (e) { toast(e.message, 'err'); } };
}

function dlRow(d, standalone = false) {
  const pct = d.status === 'done' ? 100 : d.size ? (d.received / d.size) * 100 : 0;
  const secLeft = d.speed > 0 && d.size ? (d.size - d.received) / d.speed : 0;
  const left = secLeft ? (secLeft < 60 ? `${Math.ceil(secLeft)}s left` : `${fmtDur(secLeft)} left`) : '';
  const status = {
    done: `${fmtSize(d.size)} · Ready to watch offline`,
    downloading: `${fmtSize(d.received)} of ${fmtSize(d.size)} · ${(d.speed / 1048576).toFixed(1)} MB/s${left ? ' · ' + left : ''}`,
    queued: 'Waiting in queue…',
    paused: `Paused · ${fmtSize(d.received)}${d.size ? ' of ' + fmtSize(d.size) : ''}`,
    error: d.error || 'Download failed',
  }[d.status] || '';
  const ep = d.type === 'series' ? (String(d.postId).startsWith('ftp:') ? d.title : `S${d.season + 1} E${d.episode + 1} · ${d.title}`) : [d.year, d.quality].filter(Boolean).join(' · ') || 'Movie';
  return `<div class="dl-row ${d.status}" data-row="${esc(d.url)}">
    <div class="dl-thumb" data-dlplay="${esc(d.url)}"><img src="${esc(poster(d))}" data-t="${esc(d.name)}" alt=""><span>${icon('play', 20)}</span></div>
    <div class="dl-main"><b>${standalone ? esc(d.name) + ' <span style="color:var(--muted);font-weight:600">· ' + esc(ep) + '</span>' : esc(ep)}</b><small class="${d.status === 'error' ? 'err' : ''}">${esc(status)}</small><div class="bar"><i style="width:${pct}%"></i></div></div>
    <div class="dl-acts">
      ${d.status === 'done' ? `<button class="ibtn" data-dlplay="${esc(d.url)}" title="Play offline">${icon('play', 16)}</button><button class="ibtn" data-dlreveal="${esc(d.url)}" title="Show in folder">${icon('folderOpen', 17)}</button>` : ''}
      ${d.status === 'downloading' || d.status === 'queued' ? `<button class="ibtn" data-dlpause="${esc(d.url)}" title="Pause">${icon('pause', 16)}</button>` : ''}
      ${d.status === 'paused' || d.status === 'error' ? `<button class="ibtn" data-dlresume="${esc(d.url)}" title="Resume">${icon('download', 17)}</button>` : ''}
      ${d.status === 'done' ? `<button class="ibtn danger" data-dldelete="${esc(d.url)}" title="Delete file" aria-label="Delete file">${icon('trash', 16)}</button>` : `<button class="ibtn danger" data-dlcancel="${esc(d.url)}" title="Cancel download" aria-label="Cancel download">${icon('x', 17)}</button>`}
    </div></div>`;
}

// Downloads are shown as folders: one per title, with a section per season inside. A title with
// several files starts collapsed and shows one combined progress line, so a whole season does
// not flood the page.
const openGroups = new Set();
const groupOf = (postId) => Object.values(S.downloads).filter((d) => String(d.postId) === String(postId))
  .sort((x, y) => x.season - y.season || x.episode - y.episode);

function groupSummary(list) {
  const done = list.filter((d) => d.status === 'done').length;
  const active = list.filter((d) => d.status === 'downloading');
  const queued = list.filter((d) => d.status === 'queued').length;
  const paused = list.filter((d) => d.status === 'paused').length;
  const failed = list.filter((d) => d.status === 'error').length;
  const size = list.reduce((n, d) => n + (d.size || 0), 0);
  const got = list.reduce((n, d) => n + (d.status === 'done' ? d.size : d.received || 0), 0);
  const speed = active.reduce((n, d) => n + (d.speed || 0), 0);
  const allSized = list.every((d) => d.size);
  const pct = done === list.length ? 100 : allSized && size ? (got / size) * 100 : (done / list.length) * 100;
  const bits = [`${done} of ${list.length} downloaded`];
  if (active.length) bits.push(`${active.length} downloading · ${(speed / 1048576).toFixed(1)} MB/s`);
  if (queued) bits.push(`${queued} queued`);
  if (paused) bits.push(`${paused} paused`);
  if (failed) bits.push(`${failed} failed`);
  if (got) bits.push(fmtSize(got));
  return { text: bits.join(' · '), pct, done: done === list.length, busy: active.length + queued > 0, resumable: paused + failed > 0 };
}

function groupHead(list) {
  const g = groupSummary(list);
  const id = esc(list[0].postId);
  const seasons = new Set(list.map((d) => d.seasonName || d.season)).size;
  return `<div class="dl-folder-head ${g.done ? 'done' : ''}" data-gtoggle="${id}">
    <div class="dl-thumb"><img src="${esc(poster(list[0]))}" data-t="${esc(list[0].name)}" alt=""></div>
    <div class="dl-main"><b>${icon('folder', 15)} ${esc(list[0].name)}</b>
      <small>${seasons > 1 ? `${seasons} seasons · ` : ''}${list.length} episodes · ${esc(g.text)}</small>
      <div class="bar"><i style="width:${g.pct}%"></i></div></div>
    <div class="dl-acts">
      ${g.busy ? `<button class="ibtn" data-gpause="${id}" title="Pause all">${icon('pause', 16)}</button>` : ''}
      ${g.resumable ? `<button class="ibtn" data-gresume="${id}" title="Resume all">${icon('download', 17)}</button>` : ''}
      <button class="ibtn" data-dlreveal="${esc(list[0].url)}" title="Open folder">${icon('folderOpen', 17)}</button>
      ${g.done ? '' : `<button class="ibtn danger" data-gcancel="${id}" title="Cancel the unfinished downloads of this title" aria-label="Cancel unfinished downloads">${icon('x', 17)}</button>`}
      ${list.some((d) => d.status === 'done') ? `<button class="ibtn danger" data-gdelete="${id}" title="Delete the downloaded files of this title" aria-label="Delete downloaded files">${icon('trash', 16)}</button>` : ''}
      <span class="ibtn chev">${icon('chevDown', 18)}</span>
    </div></div>`;
}

function groupHtml(list) {
  if (list.length === 1) return `<section class="dl-group">${dlRow(list[0], true)}</section>`;
  const id = String(list[0].postId);
  const bySeason = new Map();
  for (const d of list) { const k = d.seasonName || `Season ${d.season + 1}`; if (!bySeason.has(k)) bySeason.set(k, []); bySeason.get(k).push(d); }
  return `<section class="dl-group dl-folder ${openGroups.has(id) ? 'open' : ''}" data-group="${esc(id)}">
    ${groupHead(list)}
    <div class="dl-children">${[...bySeason].map(([name, items]) => `<h4>${icon('layers', 14)} ${esc(name)} <small>${items.length} file${items.length > 1 ? 's' : ''}</small></h4>${items.map((d) => dlRow(d)).join('')}`).join('')}</div>
  </section>`;
}

export function downloadsView(view) {
  const all = Object.values(S.downloads).sort((a, b) => b.addedAt - a.addedAt);
  const ids = [...new Set(all.map((d) => String(d.postId)))];
  const total = all.filter((d) => d.status === 'done').reduce((s, d) => s + d.size, 0);
  view.innerHTML = `<div class="page">
    <div class="page-title"><h1>Downloads</h1><span class="count">${ids.length} title${ids.length === 1 ? '' : 's'} · ${all.length} file${all.length === 1 ? '' : 's'}${total ? ' · ' + fmtSize(total) + ' on disk' : ''}</span>
      <div class="actions">${all.some(unfinished) ? `<button class="btn btn-glass btn-sm" data-dlcancelall>${icon('x', 16)} Cancel all unfinished</button>` : ''}<button class="btn btn-glass btn-sm" data-dlreveal="">${icon('folderOpen', 16)} Open folder</button></div></div>
    ${all.length ? ids.map((id) => groupHtml(groupOf(id))).join('') : `<div class="empty"><div class="big">${icon('download', 34)}</div><h3>Nothing downloaded yet</h3><p>Use the download button on any movie or episode to watch it offline.<br>Files are saved in ${esc(S.dlFolder.path)}</p></div>`}
  </div>`;
}

// Live update of one item without rebuilding the page (keeps folders open and scroll position).
function updateDownloadsPage(item, prev) {
  const view = document.getElementById('view');
  const row = document.querySelector(`[data-row="${CSS.escape(item.url)}"]`);
  const structural = item.status === 'removed' || !row || !prev;
  if (structural) { const top = view.scrollTop; downloadsView(view); view.scrollTop = top; return; }
  row.outerHTML = dlRow(item, !row.closest('.dl-folder'));
  const folder = document.querySelector(`[data-group="${CSS.escape(String(item.postId))}"]`);
  if (folder) folder.querySelector('.dl-folder-head').outerHTML = groupHead(groupOf(item.postId));
}

// Plays a finished download. Works offline: if the catalog can't be reached, a title is rebuilt
// from the downloaded files (same ids, so history and resume still line up).
async function playDownload(url) {
  const d = S.downloads[url];
  if (!d || d.status !== 'done') return;
  let post;
  try {
    post = await getPost(d.postId);
    if (!playlist(post).some((x) => x.url === url)) throw new Error('moved');
  } catch {
    const items = Object.values(S.downloads).filter((x) => String(x.postId) === String(d.postId) && x.status === 'done')
      .sort((a, b) => a.season - b.season || a.episode - b.episode)
      .map((x) => ({ season: x.season, episode: x.episode, seasonName: x.seasonName, title: x.title, url: x.url }));
    post = { id: d.postId, type: d.type, name: d.name, title: d.name, image: d.image, imageSm: d.imageSm, year: d.year, quality: d.quality, ftp: String(d.postId).startsWith('ftp:'), items };
  }
  const item = playlist(post).find((x) => x.url === url);
  const h = S.store.history[histKey(post.id, item)];
  openPlayer(post, item, h && !h.completed ? h.position : 0);
}

export async function initDownloads() {
  S.dlFolder = await window.lf.dl.folder();
  S.downloads = Object.fromEntries((await window.lf.dl.list()).map((d) => [d.url, d]));
  window.lf.dl.onUpdate((item) => {
    const prev = S.downloads[item.url];
    if (item.status === 'removed') delete S.downloads[item.url]; else S.downloads[item.url] = item;
    refreshDlButtons(item.url);
    if (location.hash.startsWith('#/downloads')) updateDownloadsPage(item, prev);
    if (item.status === 'done' && prev && prev.status !== 'done') toast(`Downloaded: ${item.title}`);
    if (item.status === 'error' && prev && prev.status !== 'error') toast(`Download failed: ${item.error}`, 'err');
  });

  // Capture phase so a download button inside a clickable card doesn't also open the card.
  document.addEventListener('click', async (e) => {
    const q = (attr) => e.target.closest(`[${attr}]`);
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    let el;
    try {
      if ((el = q('data-dlurl'))) { stop(); await onDlClick(el); }
      else if ((el = q('data-dlplay'))) { stop(); await playDownload(el.dataset.dlplay); }
      else if ((el = q('data-dlpause'))) { stop(); await window.lf.dl.pause(el.dataset.dlpause); }
      else if ((el = q('data-dlresume'))) { stop(); await window.lf.dl.resume(el.dataset.dlresume); }
      else if ((el = q('data-dlreveal'))) { stop(); await window.lf.dl.reveal(el.dataset.dlreveal); }
      else if ((el = q('data-gpause'))) { stop(); for (const d of groupOf(el.dataset.gpause)) if (d.status === 'downloading' || d.status === 'queued') await window.lf.dl.pause(d.url); }
      else if ((el = q('data-gresume'))) { stop(); for (const d of groupOf(el.dataset.gresume)) if (d.status === 'paused' || d.status === 'error') await window.lf.dl.resume(d.url); }
      else if ((el = q('data-gcancel'))) { stop(); await cancel(groupOf(el.dataset.gcancel).filter(unfinished)); }
      else if ((el = q('data-gdelete'))) { stop(); deleteDialog(groupOf(el.dataset.gdelete).filter((d) => !unfinished(d))); }
      else if ((el = q('data-dlcancelall'))) { stop(); await cancel(Object.values(S.downloads).filter(unfinished)); }
      else if ((el = q('data-gtoggle'))) {
        const id = el.dataset.gtoggle;
        if (openGroups.has(id)) openGroups.delete(id); else openGroups.add(id);
        el.closest('.dl-folder').classList.toggle('open', openGroups.has(id));
      }
      else if ((el = q('data-dlcancel'))) { stop(); await cancel([S.downloads[el.dataset.dlcancel]].filter(Boolean)); }
      else if ((el = q('data-dldelete'))) { stop(); deleteDialog([S.downloads[el.dataset.dldelete]].filter(Boolean)); }
    } catch (err) { toast(err.message, 'err'); }
  }, true);
}
