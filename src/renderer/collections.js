// Collections: titles in an order the viewer chose, played one after another. Also reads and writes M3U playlists.
import { icon } from './icons.js';
import { esc, toast, modal } from './util.js';
import { S, view, route, refreshStore, getPost, playlist, poster, titleHref, titleOf, playQueue, emptyState, canOpen } from './app.js';

const all = () => Object.entries(S.store.collections || {}).map(([id, c]) => ({ id, ...c })).sort((a, b) => b.createdAt - a.createdAt);
const now = (x) => S.libById.get(x.id) || x;
const count = (n) => `${n} ${n === 1 ? 'title' : 'titles'}`;
const entry = (post) => ({ id: post.id, name: titleOf(post), title: post.title, image: post.image, imageSm: post.imageSm, quality: post.quality, year: post.year, type: post.type });
async function save(c) { const id = await window.lf.store.saveCollection(c); await refreshStore(); return id; }

export function collectionTiles() {
  const list = all();
  if (!list.length) return '';
  return `<h2 class="sec">Collections</h2><div class="coll-grid">${list.map((c) => `<a class="coll" href="#/collection/${esc(c.id)}"><div class="coll-pics">${c.items.slice(0, 3).map((x) => `<img loading="lazy" src="${esc(poster(now(x)))}" data-t="${esc(x.name)}" alt="">`).join('') || icon('layers', 30)}</div><b>${esc(c.name)}</b><small>${count(c.items.length)}</small></a>`).join('')}</div>`;
}

function nameDialog({ title, name = '', ok }, done) {
  const m = modal(`<h2>${title}</h2><label class="field"><span>Name</span><input id="cnN" value="${esc(name)}" maxlength="60" autocomplete="off"></label><p class="err" id="cnErr"></p>
    <div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Cancel</button><button class="btn btn-primary">${ok}</button></div>`);
  m.$('form').onsubmit = async () => {
    const v = m.$('#cnN').value.trim();
    if (!v) { m.$('#cnErr').textContent = 'Enter a name'; return; }
    try { await done(v); m.close(); } catch (e) { m.$('#cnErr').textContent = e.message; }
  };
}

export const newCollection = () => nameDialog({ title: 'New collection', ok: 'Create' }, async (name) => { location.hash = `#/collection/${await save({ name, items: [] })}`; });

export async function importPlaylist() {
  const f = await window.lf.m3u.open();
  if (!f) return;
  if (!f.items.length) { toast('This playlist is empty', 'err'); return; }
  const byPath = new Map(S.lib.flatMap((p) => p.items.map((x) => [x.url.toLowerCase(), p])));
  const items = new Map();
  for (const x of f.items) {
    const p = byPath.get(x.url.toLowerCase());
    const e = p ? entry(p) : { id: `url:${x.url}`, name: x.title, title: x.title, type: 'singleVideo' };
    items.set(e.id, e);
  }
  location.hash = `#/collection/${await save({ name: f.name, items: [...items.values()] })}`;
  toast(`${count(items.size)} imported`);
}

export function addToCollection(post) {
  const e = entry(post);
  const list = all();
  const has = (c) => c.items.some((x) => String(x.id) === String(e.id));
  if (!list.length) { nameDialog({ title: 'New collection', ok: 'Create and add' }, async (name) => { await save({ name, items: [e] }); toast(`Added to ${name}`); }); return; }
  const m = modal(`<h2>Add to a collection</h2>${list.map((c) => `<button type="button" class="app-card" data-c="${esc(c.id)}">${icon(has(c) ? 'check' : 'layers', 22)}<div><b>${esc(c.name)}</b><small>${has(c) ? 'Already in it. Click to take it out.' : count(c.items.length)}</small></div></button>`).join('')}
    <div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Cancel</button><button type="button" class="btn btn-glass" id="acNew">${icon('plus', 16)} New collection</button></div>`);
  m.$('#acNew').onclick = () => { m.close(); nameDialog({ title: 'New collection', ok: 'Create and add' }, async (name) => { await save({ name, items: [e] }); toast(`Added to ${name}`); }); };
  m.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-c]');
    if (!b) return;
    const c = list.find((x) => x.id === b.dataset.c);
    const out = has(c);
    await save({ id: c.id, items: out ? c.items.filter((x) => String(x.id) !== String(e.id)) : [...c.items, e] });
    m.close(); toast(`${out ? 'Taken out of' : 'Added to'} ${c.name}`);
  });
}

export function collectionView(id) {
  const c = all().find((x) => x.id === id);
  if (!c) { location.hash = '#/list'; return; }
  const own = !window.lf.phone;
  view().innerHTML = `<div class="page"><div class="page-title"><h1>${esc(c.name)}</h1><span class="count">${count(c.items.length)}</span>
      <div class="actions">${c.items.length ? `<button class="btn btn-primary btn-sm" data-do="play">${icon('play', 15)} Play all</button><button class="btn btn-glass btn-sm" data-do="mix">${icon('shuffle', 15)} Shuffle</button>` : ''}
        ${own ? `<button class="btn btn-glass btn-sm" data-do="rename">${icon('pencil', 15)} Rename</button>${c.items.length ? `<button class="btn btn-glass btn-sm" data-do="export">${icon('download', 15)} Save as playlist</button>` : ''}<button class="btn btn-glass btn-sm" data-do="drop">${icon('trash', 15)} Delete</button>` : ''}</div></div>
    ${c.items.length ? `<ol class="coll-list">${c.items.map((x, i) => { const p = now(x); const ok = canOpen(x.id); return `<li class="${ok ? '' : 'gone'}"><span class="n">${i + 1}</span><a href="${titleHref(x.id)}"><img loading="lazy" src="${esc(poster(p))}" data-t="${esc(x.name)}" alt=""><div><b>${esc(titleOf(p))}</b><small>${ok ? esc([p.year, p.type === 'series' ? 'Series' : ''].filter(Boolean).join(' · ')) : 'Not available right now'}</small></div></a>
      ${own ? `<button class="ibtn" data-move="${i}:-1" ${i ? '' : 'disabled'} title="Move up" aria-label="Move ${esc(x.name)} up"><span style="transform:rotate(180deg)">${icon('chevDown', 16)}</span></button><button class="ibtn" data-move="${i}:1" ${i < c.items.length - 1 ? '' : 'disabled'} title="Move down" aria-label="Move ${esc(x.name)} down">${icon('chevDown', 16)}</button><button class="ibtn" data-out="${i}" title="Take out" aria-label="Take out ${esc(x.name)}">${icon('x', 16)}</button>` : ''}</li>`; }).join('')}</ol>`
    : emptyState('layers', 'This collection is empty', 'Open a title and choose “Add to a collection” from its menu.')}</div>`;
  const change = async (items) => { await save({ id, items }); route(true); };
  view().querySelector('.page').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    try {
      if (d.do === 'play' || d.do === 'mix') await playQueue(d.do === 'mix' ? [...c.items].map((x) => [Math.random(), x]).sort((a, z) => a[0] - z[0]).map(([, x]) => x) : c.items);
      else if (d.do === 'rename') nameDialog({ title: 'Rename collection', name: c.name, ok: 'Save' }, async (name) => { await save({ id, name }); route(true); });
      else if (d.do === 'export') {
        const posts = (await Promise.all(c.items.filter((x) => canOpen(x.id)).map((x) => getPost(x.id).then((p) => [x, p], () => null)))).filter(Boolean);
        const list = posts.flatMap(([x, p]) => playlist(p).map((i) => ({ title: p.type === 'series' ? `${x.name} - ${i.title}` : x.name, url: i.url, duration: i.duration })));
        if (await window.lf.m3u.save(c.name, list)) toast('Playlist saved');
      } else if (d.do === 'drop') {
        const m = modal(`<h2>Delete ${esc(c.name)}?</h2><p>Only the collection is removed. Your videos stay.</p><div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Keep</button><button class="btn btn-danger">Delete</button></div>`);
        m.$('form').onsubmit = async () => { await window.lf.store.deleteCollection(id); await refreshStore(); m.close(); location.hash = '#/list'; };
      } else if (d.out) await change(c.items.filter((_, i) => i !== Number(d.out)));
      else if (d.move) { const [i, by] = d.move.split(':').map(Number); const items = [...c.items]; [items[i], items[i + by]] = [items[i + by], items[i]]; await change(items); }
    } catch (err) { toast(err.message, 'err'); }
  };
}
