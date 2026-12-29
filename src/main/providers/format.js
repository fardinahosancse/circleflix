// The provider file: which fields exist and what they may hold. docs/PROVIDERS.md explains each one.
// A file is untrusted input: anything unknown or malformed is refused with a message naming the field.
const MAX_BYTES = 256 * 1024;

const fail = (at, why) => { throw new Error(`Provider file: ${at ? `"${at}" ` : ''}${why}`); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/* ---------- kinds of values ---------- */
const text = (max) => (v, at) => { if (typeof v !== 'string' || !v.trim() || v.length > max) fail(at, `must be text of 1 to ${max} characters`); };
const http = (v, at) => {
  let u;
  try { u = new URL(v); } catch { fail(at, 'must be a full address starting with http:// or https://'); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) fail(at, 'must be an http or https address without a password in it');
};
// "/path?page={page}", added to api.base, or a full address.
const template = (...names) => (v, at) => {
  text(2000)(v, at);
  if (!v.startsWith('/')) http(v.replace(/\{\w+\}/g, 'x'), at);
  for (const [, n] of v.matchAll(/\{(\w+)\}/g)) if (!names.includes(n)) fail(at, `uses {${n}}, which is not known here. Known: ${names.map((x) => `{${x}}`).join(', ') || 'none'}`);
};
// Where a value is in the answer: "a.b.0.c", "" for the answer itself, or a list of places to try in order.
const where = (v, at) => {
  const list = Array.isArray(v) ? v : [v];
  if (!list.length || list.length > 10 || list.some((x) => typeof x !== 'string' || x.length > 200)) fail(at, 'must be a path such as "data.items", or a list of such paths');
};
const listOf = (kind, max) => (v, at) => { if (!Array.isArray(v) || !v.length || v.length > max) fail(at, `must be a list of 1 to ${max} entries`); v.forEach((x, i) => kind(x, `${at}[${i}]`)); };
const scalar = (v, at) => { if (!['string', 'number'].includes(typeof v)) fail(at, 'must be text or a number'); };
const host = (v, at) => { if (typeof v !== 'string' || !/^(localhost|[a-z0-9-]+(\.[a-z0-9-]+)+)$/i.test(v)) fail(at, 'must be a host name such as "ftp.example.net", without http:// and without a port'); };
const oneOf = (...all) => (v, at) => { if (!all.includes(v)) fail(at, `must be one of ${all.join(', ')}`); };
// Fields ending in "!" are required.
const shape = (fields) => {
  const kinds = Object.fromEntries(Object.entries(fields).map(([k, kind]) => [k.replace('!', ''), kind]));
  const needed = Object.keys(fields).filter((k) => k.endsWith('!')).map((k) => k.slice(0, -1));
  return (v, at) => {
    if (!isObject(v)) fail(at, 'must be an object { }');
    const name = (k) => (at ? `${at}.${k}` : k);
    for (const k of Object.keys(v)) { if (!Object.hasOwn(kinds, k)) fail(name(k), 'is not a known field'); kinds[k](v[k], name(k)); }
    for (const k of needed) if (!Object.hasOwn(v, k)) fail(name(k), 'is missing');
  };
};

const flag = oneOf(true, false);
const icon = oneOf('film', 'tv', 'tvSeries', 'globe', 'award', 'trophy', 'sparkle', 'music', 'folder', 'star');
const PAGE = ['page', 'limit', 'offset'];
const FILE = shape({
  'localflix!': (v, at) => { if (v !== 1) fail(at, 'must be 1. A newer file needs a newer LocalFlix'); },
  'id!': (v, at) => { if (typeof v !== 'string' || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(v)) fail(at, 'must be 2 to 40 small letters, digits or dashes'); },
  'name!': text(40), description: text(200),
  hosts: listOf(host, 50), images: http, videos: http,
  folders: listOf(shape({ 'name!': text(80), icon, 'items!': listOf(shape({ 'name!': text(120), 'url!': http }), 500) }), 50),
  api: shape({
    'base!': http, firstPage: oneOf(0, 1),
    home: shape({ 'url!': template(), 'rows!': listOf(shape({ 'name!': text(60), 'list!': where, ranked: flag }), 20), categoryRows: shape({ 'list!': where, 'id!': where, 'name!': where, 'titles!': where }) }),
    categories: shape({ 'url!': template(), list: where, 'id!': where, 'name!': where, children: where }),
    'titles!': shape({
      category: template(...PAGE, 'category'), subcategory: template(...PAGE, 'category', 'sub'), search: template(...PAGE, 'search'),
      'list!': where, pages: where, total: where,
    }),
    'title!': shape({ 'url!': template('id'), item: where }),
    folders: shape({ 'url!': template(), list: where, 'name!': where, 'link!': where, children: where, only: listOf(text(120), 100) }),
  }),
  fields: shape({
    'id!': where, 'name!': where, fullName: where, poster: where, thumb: where, year: where, quality: where, length: where, description: where, rating: where, genres: where, categories: where,
    type: shape({ 'from!': where, movie: listOf(scalar, 50), series: listOf(scalar, 50) }),
    video: where, seasons: where, seasonName: where, episodes: where, episodeName: where, episodeVideo: where,
  }),
  browse: listOf(shape({ 'name!': text(60), icon, 'categories!': listOf(scalar, 200) }), 20),
  shelves: shape({ movies: listOf(scalar, 100), series: listOf(scalar, 100) }),
});

function parse(source) {
  if (Buffer.byteLength(source) > MAX_BYTES) fail('', 'is larger than 256 KB');
  let d;
  try { d = JSON.parse(source.replace(/^\uFEFF/, '')); } catch (e) { fail('', `is not valid JSON. ${e.message}`); }
  FILE(d, '');
  if (!d.api && !d.folders) fail('', 'needs "folders" or "api", otherwise there is nothing to show');
  if (d.api && !d.fields) fail('fields', 'is missing. "api" needs it');
  if (d.api && !d.fields.video && !d.fields.episodes) fail('fields.video', 'is missing. Without "video" or "episodes" nothing can be played');
  if (d.fields && d.fields.episodes && !d.fields.episodeVideo) fail('fields.episodeVideo', 'is missing. "episodes" needs it');
  if ((d.browse || d.shelves) && !(d.api && d.api.categories && d.api.titles.category)) fail(d.browse ? 'browse' : 'shelves', 'needs "api.categories" and "api.titles.category"');
  return d;
}

module.exports = { parse, isObject };
