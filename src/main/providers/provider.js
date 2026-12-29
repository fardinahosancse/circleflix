// Runs one provider file: asks its server and turns the answers into LocalFlix titles, using the mapping.
const { cleanTitle, norm, SUB_EXT } = require('../names');
const { isObject } = require('./format');
const readListing = require('./listing');

const LIST_MS = 5 * 60 * 1000;
const MAX_ANSWER = 30 * 1024 * 1024;

/* ---------- reading values ---------- */
const at = (data, path) => (path === '' ? data : path.split('.').reduce((v, k) => (v !== null && typeof v === 'object' && Object.hasOwn(v, k) ? v[k] : undefined), data));
const pick = (data, where) => {
  if (where === undefined) return undefined;
  for (const p of [].concat(where)) { const v = at(data, p); if (v !== undefined && v !== null && v !== '') return v; }
  return undefined;
};
const str = (v) => (['string', 'number'].includes(typeof v) ? String(v).trim() : '');
const list = (v) => (Array.isArray(v) ? v : []);

module.exports = function createProvider(def, { builtIn = false } = {}) {
  const { api, fields = {}, folders } = def;
  const base = api && api.base.replace(/\/$/, '');
  // Titles of different servers can share a number. The built-in one keeps the bare ids of CircleFlix 1.x,
  // so that existing history still fits.
  const prefix = builtIn ? '' : `p:${def.id}:`;
  const imageBase = def.images || (api ? `${new URL(api.base).origin}/` : '');

  /* ---------- the only servers this provider may use ---------- */
  const hosts = [...new Set([...(def.hosts || []), ...[api && api.base, def.images, def.videos, ...(folders || []).flatMap((g) => g.items.map((i) => i.url))].filter(Boolean).map((u) => new URL(u).hostname)].map((h) => h.toLowerCase()))];
  const isIp = (h) => /^[\d.]+$/.test(h);
  const allowed = (host) => hosts.some((h) => host === h || (!isIp(h) && host.endsWith(`.${h}`)));
  function assertMediaUrl(url) {
    let u;
    try { u = new URL(url); } catch { throw new Error('Invalid media address'); }
    if (!/^https?:$/.test(u.protocol) || !allowed(u.hostname)) throw new Error(`${u.hostname || 'This address'} is not one of the servers of ${def.name}`);
    return u.href;
  }

  async function get(url, ms = 20000) {
    const res = await fetch(assertMediaUrl(url), { signal: AbortSignal.timeout(ms) }).catch(() => { throw new Error(`No answer from ${new URL(url).hostname}`); });
    if (res.url) assertMediaUrl(res.url); // a redirect must not lead to another server
    if (!res.ok) throw new Error(`${def.name} answered ${res.status}`);
    if (Number(res.headers.get('content-length')) > MAX_ANSWER) throw new Error(`The answer of ${def.name} is too large`);
    return res;
  }
  async function ask(template, values = {}, ms) {
    const path = template.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(values[k] ?? ''));
    const res = await get(path.startsWith('/') ? base + path : path, ms);
    return res.json().catch(() => { throw new Error(`${def.name} did not send valid data`); });
  }

  /* ---------- titles ---------- */
  const video = (v) => { const s = str(Array.isArray(v) ? v[0] : v); if (!s) return ''; try { return new URL(s, def.videos || (base && `${base}/`)).href; } catch { return ''; } };
  const typeOf = (raw) => {
    if (!fields.type) return pick(raw, fields.seasons) || pick(raw, fields.episodes) || !fields.video ? 'series' : 'singleVideo';
    const v = str(pick(raw, fields.type.from));
    const has = (l) => list(l).some((x) => String(x) === v);
    return has(fields.type.series) ? 'series' : has(fields.type.movie) ? 'singleVideo' : null; // null: not a video
  };
  function title(raw) {
    if (!isObject(raw)) return null;
    const id = pick(raw, fields.id);
    const name = str(pick(raw, fields.name));
    const type = typeOf(raw);
    if (!str(id) || !name || !type) return null;
    const image = str(pick(raw, fields.poster));
    return {
      id: prefix ? prefix + str(id) : id, type, name, title: str(pick(raw, fields.fullName)) || name, image: image || str(pick(raw, fields.thumb)), imageSm: str(pick(raw, fields.thumb)) || image,
      year: str(pick(raw, fields.year)).slice(0, 10), quality: str(pick(raw, fields.quality)), watchTime: str(pick(raw, fields.length)), rating: str(pick(raw, fields.rating)), metaData: str(pick(raw, fields.description)),
    };
  }
  const titles = (raw) => list(raw).map(title).filter(Boolean);

  const episode = (e, i) => ({ title: (isObject(e) && str(pick(e, fields.episodeName))) || `Episode ${i + 1}`, link: video(isObject(e) ? pick(e, fields.episodeVideo) : e) });
  function content(raw, type) {
    if (type !== 'series') return video(pick(raw, fields.video));
    const seasons = fields.seasons === undefined ? [raw] : list(pick(raw, fields.seasons));
    return seasons.map((s, i) => ({ seasonName: str(pick(s, fields.seasonName)) || `Season ${i + 1}`, episodes: list(pick(s, fields.episodes)).map(episode) }));
  }
  const genre = (g) => str(isObject(g) ? g.name : g);

  async function post(id) {
    id = String(id);
    if (prefix && !id.startsWith(prefix)) throw new Error('This title belongs to another provider');
    const answer = await ask(api.title.url, { id: id.slice(prefix.length) });
    const raw = api.title.item === undefined ? answer : pick(answer, api.title.item);
    const t = title(raw);
    if (!t) throw new Error('This title has no video');
    const genres = pick(raw, fields.genres);
    const map = api.categories;
    return {
      ...t, content: content(raw, t.type), genres: (typeof genres === 'string' ? genres.split(',') : list(genres)).map(genre).filter(Boolean),
      categories: map ? list(pick(raw, fields.categories)).filter(isObject).map((c) => ({ id: str(pick(c, map.id)), name: str(pick(c, map.name)), parentId: str(c.parentId) })).filter((c) => c.id && c.name) : [],
    };
  }

  async function posts({ category, sub, searchTerm, page = 1, limit = 30 } = {}) {
    const t = api && api.titles;
    const url = t && (searchTerm ? t.search : sub ? t.subcategory : t.category);
    if (!url) throw new Error(`${def.name} does not support this`);
    const d = await ask(url, { page: page - 1 + (api.firstPage ?? 1), limit, offset: (page - 1) * limit, category, sub, search: searchTerm });
    const raw = list(pick(d, t.list));
    const total = Number(pick(d, t.total)) || 0;
    // Without a page count, a full page means there may be another one.
    const pages = Number(pick(d, t.pages)) || (total ? Math.ceil(total / limit) : raw.length >= limit ? page + 1 : page);
    return { posts: titles(raw), pagination: { pages, total } };
  }

  async function home() {
    const h = api.home;
    const d = await ask(h.url);
    const rows = h.rows.map((r) => ({ name: r.name, ranked: Boolean(r.ranked), posts: titles(pick(d, r.list)) }));
    const c = h.categoryRows;
    if (c) rows.push(...list(pick(d, c.list)).map((g) => ({ id: str(pick(g, c.id)), name: str(pick(g, c.name)), posts: titles(pick(g, c.titles)) })));
    return { rows: rows.filter((r) => r.posts.length) };
  }

  async function categories() {
    const c = api.categories;
    const read = (x) => ({ id: str(pick(x, c.id)), name: str(pick(x, c.name)) });
    const ok = (x) => x.id && x.name;
    return list(pick(await ask(c.url), c.list ?? '')).map((x) => ({ ...read(x), children: api.titles.subcategory ? list(pick(x, c.children)).map(read).filter(ok) : [] })).filter(ok);
  }

  /* ---------- folders on the file servers ---------- */
  async function ftpRoots() {
    const own = (folders || []).map((g) => ({ name: g.name, icon: g.icon, items: g.items }));
    const f = api && api.folders;
    if (!f) return own;
    const only = f.only && f.only.map((x) => x.toLowerCase());
    const read = (x) => ({ name: str(pick(x, f.name)), url: str(pick(x, f.link)) });
    const usable = (x) => { try { return Boolean(x.name && assertMediaUrl(x.url)); } catch { return false; } };
    const sent = list(pick(await ask(f.url), f.list ?? '')).map((g) => {
      const kids = list(pick(g, f.children));
      return { name: read(g).name, items: (kids.length ? kids : [g]).map(read).filter(usable) };
    }).filter((g) => g.items.length && (!only || only.includes(g.name.toLowerCase())));
    return [...own, ...sent];
  }

  const listed = new Map(); // address -> { at, items }
  async function ftpList(url) {
    url = assertMediaUrl(url);
    const hit = listed.get(url);
    if (hit && Date.now() - hit.at < LIST_MS) return hit.items;
    const items = readListing(await (await get(url)).text(), url).filter((i) => { try { return Boolean(assertMediaUrl(i.url)); } catch { return false; } });
    listed.set(url, { at: Date.now(), items });
    return items;
  }

  // Subtitle files often sit next to the video.
  async function siblingSubtitles(url) {
    return (await ftpList(new URL('.', assertMediaUrl(url)).href)).filter((i) => SUB_EXT.test(i.name)).map(({ url: u, name }) => ({ url: u, name }));
  }

  // A poster for a folder: the title in the catalog with exactly this name.
  const posters = new Map();
  function ftpPoster(rawName) {
    const { title: name, year } = cleanTitle(rawName);
    if (!name || name.length < 2 || !api || !api.titles.search) return Promise.resolve(null);
    const key = `${norm(name)}|${year}`;
    if (!posters.has(key)) {
      posters.set(key, posts({ searchTerm: name, limit: 10 }).then(({ posts: found }) => {
        const same = found.filter((p) => norm(p.name) === norm(name));
        return same.find((x) => !year || x.year === year) || same[0] || null;
      }).catch(() => { posters.delete(key); return null; }));
    }
    return posters.get(key);
  }

  // "Is this provider reachable from here?" for the settings page.
  async function ping() {
    if (api) await ask((api.categories || api.home || api.folders || {}).url || (api.titles.search || api.titles.category), { page: api.firstPage ?? 1, limit: 1, offset: 0, search: 'a' }, 6000);
    else await get(folders[0].items[0].url, 6000);
  }

  const canBrowse = Boolean(api && api.categories && api.titles.category);
  return {
    id: def.id, name: def.name, description: def.description || '', hosts, builtIn,
    // What the pages need to know. A part the file does not describe gets no menu entry.
    info: () => ({
      id: def.id, name: def.name, imageBase, hosts, prefix, browse: def.browse || null, shelves: def.shelves || {},
      has: { home: Boolean(api && api.home), browse: canBrowse, search: Boolean(api && api.titles.search), folders: Boolean(folders || (api && api.folders)) },
    }),
    ping, home, categories, post, posts, siblingSubtitles, assertMediaUrl, ftpRoots, ftpList, ftpPoster,
  };
};
