const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parse } = require('../src/main/providers/format');
const createProvider = require('../src/main/providers/provider');
const readListing = require('../src/main/providers/listing');
const providers = require('../src/main/providers');

const answer = (o) => new Response(typeof o === 'string' ? o : JSON.stringify(o));
const serve = (t, pages) => { const asked = []; t.mock.method(globalThis, 'fetch', async (u) => { asked.push(String(u)); const key = Object.keys(pages).find((k) => String(u).startsWith(k)); return key ? answer(pages[key]) : new Response('', { status: 404 }); }); return asked; };
const folderFile = { localflix: 1, id: 'my-ftp', name: 'My FTP', folders: [{ name: 'Movies', items: [{ name: 'English', url: 'http://172.16.50.4/English/' }] }] };
const apiFile = {
  localflix: 1, id: 'other', name: 'Other', images: 'http://media.other.lan/posters/', videos: 'http://media.other.lan/files/',
  api: { base: 'http://api.other.lan/v1/', firstPage: 0, titles: { search: '/find?q={search}&skip={offset}&p={page}', list: 'data.items' }, title: { url: '/item/{id}', item: 'data' } },
  fields: { id: 'uid', name: ['title_en', 'title'], poster: 'art.big', genres: 'tags', type: { from: 'kind', movie: [1], series: [2] }, video: 'file', seasons: 'parts', seasonName: 'label', episodes: 'eps', episodeName: 'n', episodeVideo: 'f' },
};

test('the built-in CircleFlix file is valid and maps the CircleFTP answers', async (t) => {
  const p = createProvider(parse(fs.readFileSync(path.join(__dirname, '../src/main/providers/circleflix.json'), 'utf8')), { builtIn: true });
  const B = 'http://new.circleftp.net:5000/api';
  const movie = { id: 5, type: 'singleVideo', name: 'Heat', title: 'Heat (1995)', image: 'a.jpg', imageSm: 'b.jpg', year: '1995', content: 'http://ftp5.circleftp.net/Heat.mkv', categories: [{ id: 153, parentId: 20, name: 'X 1995' }] };
  const asked = serve(t, {
    [`${B}/home-page`]: { mostVisitedPosts: [movie, { id: 6, type: 'singleFile', name: 'An app' }], latestPost: [], categoryPosts: [{ id: 6, name: 'English', posts: [movie] }] },
    [`${B}/categories`]: [{ id: 6, name: 'English', subCategory: [{ id: 153, name: 'English 1995' }] }],
    [`${B}/posts/5`]: movie, [`${B}/posts?`]: { posts: [movie], pagination: { pages: 3, total: 70 } },
    [`${B}/index-links`]: { indexLinks: [{ name: 'Movies', children: [{ name: 'A', link: 'http://ftp5.circleftp.net/A/' }, { name: 'Bad', link: 'http://evil.example/' }] }, { name: 'Games', link: 'http://ftp5.circleftp.net/G/' }] },
  });
  const h = await p.home();
  assert.deepEqual(h.rows.map((r) => [r.name, r.posts.length]), [['Most watched today', 1], ['English', 1]]);
  assert.strictEqual(h.rows[0].posts[0].id, 5); // same as in CircleFlix 1.x, so old history still matches
  assert.deepEqual(await p.categories(), [{ id: '6', name: 'English', children: [{ id: '153', name: 'English 1995' }] }]);
  assert.deepEqual((await p.posts({ category: '6', sub: '153', page: 2, limit: 36 })).pagination, { pages: 3, total: 70 });
  assert.equal(asked.at(-1), `${B}/posts?order=desc&page=2&limit=36&categoryExact=6,153`);
  const full = await p.post(5);
  assert.equal(full.content, movie.content);
  assert.deepEqual(full.categories, [{ id: '153', name: 'X 1995', parentId: '20' }]);
  assert.deepEqual(await p.ftpRoots(), [{ name: 'Movies', items: [{ name: 'A', url: 'http://ftp5.circleftp.net/A/' }] }]);
});

test('another server with another data format works with only a file', async (t) => {
  const p = createProvider(parse(JSON.stringify(apiFile)));
  const show = { uid: 'a/1', kind: 2, title: 'Dark', art: { big: 'dark.jpg' }, tags: 'Drama, Sci-Fi', parts: [{ label: 'One', eps: [{ n: 'Secrets', f: 'dark/1.mkv' }] }] };
  const asked = serve(t, { 'http://api.other.lan/v1/find': { data: { items: [show, { uid: 2, kind: 9, title: 'Song' }] } }, 'http://api.other.lan/v1/item/': { data: show } });
  const r = await p.posts({ searchTerm: 'dark & co', page: 2, limit: 1 });
  assert.equal(asked[0], 'http://api.other.lan/v1/find?q=dark%20%26%20co&skip=1&p=1');
  assert.equal(r.posts.length, 1);
  assert.equal(r.posts[0].id, 'p:other:a/1');
  assert.equal(r.pagination.pages, 3); // a full page: there may be another one
  const full = await p.post('p:other:a/1');
  assert.equal(asked[1], 'http://api.other.lan/v1/item/a%2F1');
  assert.deepEqual(full.genres, ['Drama', 'Sci-Fi']);
  assert.deepEqual(full.content, [{ seasonName: 'One', episodes: [{ title: 'Secrets', link: 'http://media.other.lan/files/dark/1.mkv' }] }]);
  await assert.rejects(p.post('5'), /another provider/);
  assert.deepEqual(p.info().has, { home: false, browse: false, search: true, folders: false });
});

test('folder pages of common servers', () => {
  const at = 'http://172.16.50.4/English/';
  const nginx = readListing('<a href="../">../</a>\n<a href="Heat%20(1995)/">Heat (1995)/</a>   02-Jan-2024 10:20    -\n<a href="Alien.1979.mkv">Alien.1979.mkv</a>  02-Jan-2024 10:20   734003200\n', at);
  assert.deepEqual(nginx.map((i) => [i.kind, i.name, i.title, i.year, i.size, i.date]), [['folder', 'Heat (1995)', 'Heat', '1995', 0, '02-Jan-2024 10:20'], ['file', 'Alien.1979.mkv', 'Alien', '1979', 734003200, '02-Jan-2024 10:20']]);
  const apache = readListing('<tr><th><a href="?C=N;O=D">Name</a></th></tr><tr><td><a href="/">Parent Directory</a></td></tr><tr><td><a href="Up.mp4">Up.mp4</a></td><td align="right">2024-01-02 10:20  </td><td align="right">1.5G</td></tr><a href="http://evil.example/x.mkv">x</a>', at);
  assert.deepEqual(apache.map((i) => [i.name, i.size, i.date]), [['Up.mp4', 1610612736, '2024-01-02 10:20']]);
  const h5ai = readListing('<tr><td class="fb-i"><img src="x" alt="folder"/></td><td class="fb-n"><a href="/English/Up">Up</a></td><td class="fb-d">2024-01-02 10:20</td><td class="fb-s"></td></tr>', at);
  assert.deepEqual(h5ai.map((i) => [i.kind, i.url]), [['folder', 'http://172.16.50.4/English/Up']]);
});

test('mistakes are named, and a provider stays on its own servers', async (t) => {
  const bad = (change, why) => assert.throws(() => parse(JSON.stringify({ ...structuredClone(apiFile), ...change })), why);
  bad({ id: '../x' }, /"id"/);
  bad({ nmae: 'x' }, /"nmae" is not a known field/);
  bad({ images: 'file:///c:/' }, /"images"/);
  bad({ hosts: ['net'] }, /"hosts\[0\]"/);
  bad({ fields: { ...apiFile.fields, id: 5 } }, /"fields\.id"/);
  bad({ api: { ...apiFile.api, title: { url: '/x/{uid}' } } }, /\{uid\}/);
  assert.throws(() => parse('{"localflix":1,'), /not valid JSON/);
  assert.throws(() => parse('{"localflix":1,"id":"ab","name":"x"}'), /"folders" or "api"/);
  const p = createProvider(parse(JSON.stringify(folderFile)));
  assert.throws(() => p.assertMediaUrl('http://1.172.16.50.4/x.mkv'));
  assert.throws(() => p.assertMediaUrl('http://172.16.50.5/x.mkv'), /not one of the servers/);
  assert.throws(() => p.assertMediaUrl('file:///c:/x.mkv'), /not one of the servers/);
  t.mock.method(globalThis, 'fetch', async () => { const r = answer('x'); Object.defineProperty(r, 'url', { value: 'http://evil.example/' }); return r; });
  await assert.rejects(p.ftpList('http://172.16.50.4/English/'), /evil\.example/);
});

test('files can be added, updated, broken by hand and removed', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-prov-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  providers.init(dir);
  assert.deepEqual(providers.list().map((p) => p.id), ['circleflix']);
  assert.throws(() => providers.add(JSON.stringify({ ...folderFile, id: 'circleflix' })), /built-in/);
  assert.equal(providers.add(JSON.stringify(folderFile)), 'my-ftp');
  providers.use('my-ftp');
  assert.equal(providers.active().info().has.folders, true);
  assert.equal(providers.check(JSON.stringify(folderFile)).replaces, true);
  fs.writeFileSync(path.join(dir, 'providers', 'my-ftp.json'), '{');
  assert.match(providers.list()[1].error, /not valid JSON/);
  assert.equal(providers.active(), null);
  providers.remove('my-ftp');
  assert.deepEqual(providers.list().map((p) => p.id), ['circleflix']);
  assert.throws(() => providers.remove('circleflix'), /cannot be removed/);
});
