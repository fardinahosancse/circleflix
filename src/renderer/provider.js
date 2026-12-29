// Pages of the connected internet provider: home, movies, series, browse by category.
import { icon } from './icons.js';
import { esc, toast } from './util.js';
import { S, posterCard, contCard, continueWatching, row, skeletonRows, heroShell, runHero, getPost, setCleanup, loadHome } from './app.js';
import { rootsHtml } from './ftp.js';

const $ = (sel) => document.querySelector(sel);

// The upper part of Home in online mode: what the provider offers, as far as its file describes it.
async function homeRows() {
  const { has, shelves, browse } = S.prov;
  if (has.home) return (await loadHome()).rows;
  if (!has.browse) return [];
  if (!S.home) {
    const cats = await categoriesList();
    const picked = choose(cats, [...(shelves.movies || []).slice(0, 3), ...(shelves.series || []).slice(0, 3), ...(browse || []).flatMap((g) => g.categories.slice(0, 2))]);
    const some = [...new Set(picked.length ? picked : cats)].slice(0, 6);
    const lists = await Promise.all(some.map((c) => window.lf.posts({ category: c.id, limit: 24 })));
    S.home = { rows: some.map((c, i) => ({ id: c.id, name: c.name, posts: lists[i].posts })).filter((r) => r.posts.length) };
  }
  return S.home.rows;
}

export async function onlineHomeView(view, localHtml) {
  const prov = S.prov;
  const cw = row('Continue watching', continueWatching().slice(0, 20).map(contCard).join(''), { see: '#/history' });
  if (!S.home) view.innerHTML = `<div class="hero"><div class="hero-bg skel" style="border-radius:0"></div></div>${skeletonRows()}`;
  let rows = [];
  let folders = '';
  let problem = '';
  try {
    rows = await homeRows();
    if (!rows.length && prov.has.folders) folders = await rootsHtml();
  } catch (e) { problem = e.message; }
  if (S.prov !== prov || !/^(#\/home.*|#?\/?)$/.test(location.hash)) return;
  const large = rows.find((r) => !r.ranked);
  const heroes = rows.length ? rows[0].posts.slice(0, 7) : [];
  view.innerHTML = `${heroes.length ? heroShell(heroes) : ''}<div class="rows ${heroes.length ? '' : 'flat bare'}">
    ${problem ? `<div class="notice">${icon('wifiOff', 24)}<div><b>Can’t reach ${esc(prov.name)}</b><p>${esc(problem)}. Your local videos still work.</p></div><button class="btn btn-primary btn-sm" data-act="retry">Try again</button></div>` : ''}
    ${cw}${rows.map((r) => row(r.name, (r.ranked ? r.posts.slice(0, 10) : r.posts).map((p, i) => posterCard(p, r.ranked ? i + 1 : 0)).join(''), { see: r.id && prov.has.browse ? browseHref(r.id) : '', style: r.ranked ? 'ranked' : r === large ? 'large' : '' })).join('')}
    ${folders ? `<div class="pad">${folders}</div>` : ''}
    <div class="local-head">${icon('film', 22)}<h2>Local</h2><span>Videos on this computer</span></div>${localHtml}</div>`;
  if (heroes.length) runHero(heroes, { describe: async (p) => (await getPost(p.id)).metaData });
}

async function categoriesList() {
  if (!S.cats) S.cats = await window.lf.categories();
  return S.cats;
}

// The provider file may choose and group categories ("browse", "shelves"); without that all are shown.
const choose = (cats, ids) => ids.map((id) => cats.find((c) => c.id === String(id))).filter(Boolean);
const browseHref = (id, sub) => `#/browse/${encodeURIComponent(id)}${sub ? `/${encodeURIComponent(sub)}` : ''}`;
// Sub-categories are often years ("English 2023"): then the year is enough, newest first.
const subLabel = (s) => ((s.name.match(/((?:19|20)\d{2}.*)$/) || [s.name])[0]).replace(/&\s*Before/i, '& earlier');
const subYear = (s) => Number((s.name.match(/(?:19|20)\d{2}/) || [0])[0]);

export async function onlineShelfView(view, kind) {
  view.innerHTML = skeletonRows();
  const hash = location.hash;
  const cats = await categoriesList();
  const chosen = choose(cats, S.prov.shelves[kind === 'series' ? 'series' : 'movies'] || []);
  const results = await Promise.all(chosen.map((c) => window.lf.posts({ category: c.id, limit: 24 }).catch(() => ({ posts: [] }))));
  if (location.hash !== hash) return;
  view.innerHTML = `<div class="page" style="padding-left:0;padding-right:0">
    <div class="page-title" style="padding:0 40px"><h1>${kind === 'series' ? 'Series' : 'Movies'}</h1><span class="count">on ${esc(S.prov.name)}</span></div>
    <div class="rows flat">${chosen.map((c, i) => row(c.name, results[i].posts.map((p) => posterCard(p)).join(''), { see: browseHref(c.id) })).join('')}</div></div>`;
}

export async function browseView(view, catId, subId) {
  const all = await categoriesList();
  const groups = (S.prov.browse ? S.prov.browse.map((g) => [g.name, g.icon || 'grid', choose(all, g.categories)]) : [['Categories', 'grid', all]]).filter((g) => g[2].length);
  const shown = groups.flatMap((g) => g[2]);
  const cat = shown.find((c) => c.id === catId) || shown[0];
  if (!cat) throw new Error('No categories were sent.');
  const subs = [...cat.children];
  const years = subs.length > 0 && subs.every(subYear);
  if (years) subs.sort((a, b) => subYear(b) - subYear(a));
  view.innerHTML = `<div class="page">
    <div class="page-title"><h1>${esc(cat.name)}</h1><span class="count" id="count"></span></div>
    <div class="cat-groups">${groups.map(([label, ic, cs]) => `<div class="cat-group"><span class="cat-label">${icon(ic, 15)} ${esc(label)}</span>
      <div class="cat-bar">${cs.map((c) => `<a class="chip ${c.id === cat.id ? 'on' : ''}" href="${browseHref(c.id)}">${esc(c.name)}</a>`).join('')}</div></div>`).join('')}</div>
    ${subs.length ? `<div class="sub-bar"><span class="cat-label">${icon(years ? 'calendar' : 'layers', 15)} ${years ? 'Year' : 'Section'}</span><a class="chip ${!subId ? 'accent' : ''}" href="${browseHref(cat.id)}">${years ? 'All years' : 'All'}</a>${subs.map((s) => `<a class="chip ${String(s.id) === String(subId) ? 'accent' : ''}" href="${browseHref(cat.id, s.id)}">${esc(years ? subLabel(s) : s.name)}</a>`).join('')}</div>` : ''}
    <div class="grid" id="grid"></div><div class="sentinel" id="sentinel"><div class="spinner"></div></div></div>`;
  const grid = $('#grid');
  let page = 1, pages = Infinity, busy = false;
  const load = async () => {
    if (busy || page > pages) return;
    busy = true;
    try {
      const r = await window.lf.posts({ category: cat.id, sub: subId, page, limit: 36 });
      if (!grid.isConnected) return;
      pages = r.pagination.pages;
      if (r.pagination.total) $('#count').textContent = `${r.pagination.total.toLocaleString()} titles`;
      grid.insertAdjacentHTML('beforeend', r.posts.map((p) => posterCard(p)).join(''));
      page++;
      if (page > pages) $('#sentinel').innerHTML = '';
    } catch (e) { toast(e.message, 'err'); }
    busy = false;
  };
  const io = new IntersectionObserver((en) => en[0].isIntersecting && load(), { root: view, rootMargin: '600px' });
  io.observe($('#sentinel'));
  setCleanup(() => io.disconnect());
}
