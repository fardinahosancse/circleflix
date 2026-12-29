const test = require('node:test');
const assert = require('node:assert');
const { lookup } = require('../src/main/metadata');
const tmdb = require('../src/main/tmdb')();

const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
const mock = (t, fn) => { const asked = []; t.mock.method(globalThis, 'fetch', async (u, o = {}) => { asked.push({ url: new URL(u), headers: o.headers || {} }); return fn(new URL(u)); }); return asked; };

test('TMDB: exact title and year, with pictures and episode names', async (t) => {
  const asked = mock(t, (u) => (u.pathname === '/3/search/tv'
    ? json({ results: [{ id: 1, name: 'Dark Matter', first_air_date: '2017-01-01' }, { id: 2, name: 'Dark', first_air_date: '2017-12-01' }] })
    : json({ name: 'Dark', first_air_date: '2017-12-01', overview: 'x', genres: [{ name: 'Drama' }], vote_average: 8.41, poster_path: '/p.jpg', backdrop_path: '/b.jpg',
      external_ids: { imdb_id: 'tt5753856' }, images: { logos: [{ file_path: '/l.svg' }, { file_path: '/l.png' }] }, 'season/1': { episodes: [{ episode_number: 2, name: 'Lies' }] } })));
  const m = await tmdb.lookup({ token: 'T' }, 'series', 'Dark', '2017', [1, 1]);
  assert.equal(m.imdb, 'tt5753856');
  assert.equal(m.posterUrl, 'https://image.tmdb.org/t/p/w500/p.jpg');
  assert.equal(m.backdropUrl, 'https://image.tmdb.org/t/p/w1280/b.jpg');
  assert.equal(m.logoUrl, 'https://image.tmdb.org/t/p/w500/l.png');
  assert.equal(m.episodes['1:2'].name, 'Lies');
  assert.equal(asked[1].url.pathname, '/3/tv/2');
  assert.equal(asked[1].headers.Authorization, 'Bearer T');
  assert.equal(asked[1].url.searchParams.get('append_to_response'), 'credits,external_ids,images,season/1');
});

test('TMDB: the API key works alone, and a wrong key is explained', async (t) => {
  const asked = mock(t, (u) => (u.searchParams.get('api_key') === 'good' ? json({ images: {} }) : json({ status_code: 7 }, 401)));
  assert.match(tmdb.check({}), /Enter/);
  await tmdb.verify({ key: 'good' });
  assert.equal(asked[0].headers.Authorization, undefined);
  await assert.rejects(tmdb.verify({ key: 'bad' }), /not accepted/);
  await assert.rejects(tmdb.verify({ token: 'bad', key: 'good' }), /not accepted/);
});

test('public catalogs still answer when TMDB fails', async (t) => {
  mock(t, (u) => (u.hostname === 'api.themoviedb.org' ? json({}, 401)
    : u.pathname.includes('/catalog/') ? json({ metas: [{ id: 'tt1', name: 'Heat', releaseInfo: '1995' }] }) : json({ meta: { id: 'tt1', name: 'Heat', releaseInfo: '1995' } })));
  const m = await lookup('movie', 'Heat', '1995', (...a) => tmdb.lookup({ key: 'x' }, ...a));
  assert.equal(m.name, 'Heat');
});
