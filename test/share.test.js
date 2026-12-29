const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { Store } = require('../src/main/store');
const { Library } = require('../src/main/library');
const { Downloads } = require('../src/main/downloads');
const { Subtitles } = require('../src/main/subtitles');
const { Share, isPrivate } = require('../src/main/share');
const providers = require('../src/main/providers');

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-share-'));
  const films = path.join(dir, 'Films');
  fs.mkdirSync(films);
  fs.writeFileSync(path.join(films, 'Arrival (2016).mkv'), '0123456789');
  fs.writeFileSync(path.join(films, 'Arrival (2016).en.srt'), 'subtitle');
  fs.writeFileSync(path.join(films, 'secret.txt'), 'secret');
  // a provider server; "/away" leads to another host
  const origin = http.createServer((q, r) => { if (q.url === '/away.mkv') { r.writeHead(302, { Location: 'http://127.0.0.2:1/x.mkv' }); return r.end(); } r.setHeader('content-type', 'video/mp4'); if (q.headers.range) { r.writeHead(206, { 'Content-Range': 'bytes 2-4/5' }); return r.end('llo'); } return r.end('hello'); });
  await new Promise((r) => origin.listen(0, '127.0.0.1', r));
  const server = `http://127.0.0.1:${origin.address().port}`;
  providers.init(dir);
  providers.add(JSON.stringify({ localflix: 1, id: 'test', name: 'Test', folders: [{ name: 'A', items: [{ name: 'A', url: `${server}/` }] }] }));
  providers.use('test');
  const store = new Store(path.join(dir, 'data'));
  store.saveProfile({ name: 'Ana' });
  const ben = store.saveProfile({ name: 'Ben' });
  const library = new Library(dir, { onlineArt: () => false, tmdb: () => null, notify() {} });
  library.enrich = () => {}; // no mpv in tests
  await library.add([films]);
  const integrations = { list: () => [{ id: 'subdl', name: 'SubDL', group: 'subtitles', enabled: true, account: 'me@example.com' }], active: () => [] };
  const awake = [];
  const share = new Share({ store, library, providers, integrations, downloads: new Downloads(store, dir, () => {}), subtitles: new Subtitles(integrations, path.join(dir, 'subtitles')), info: { version: '1' }, notify() {}, awake: (on) => awake.push(on) });
  await share.start(18420);
  t.after(() => { share.stop(); origin.close(); origin.closeAllConnections(); library.close(); store.flush(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const base = `http://127.0.0.1:${share.port}`;
  const get = (p, headers = {}) => fetch(base + p, { headers });
  const pair = (code) => fetch(`${base}/pair`, { method: 'POST', body: JSON.stringify({ code, name: 'Pixel' }) });
  const connect = async () => { const { token } = await (await pair(share.code)).json(); const cookie = { cookie: `lfs=${token}` }; return { cookie, api: async (name, ...args) => { const r = await fetch(`${base}/api/${name}`, { method: 'POST', headers: cookie, body: JSON.stringify(args) }); return { status: r.status, data: await r.json() }; } }; };
  return { dir, films, store, share, library, base, server, get, pair, connect, awake, ben };
}

test('nothing without pairing; codes work once and guessing is stopped', async (t) => {
  const s = await setup(t);
  for (const p of ['/index.html', '/app.js', '/events', '/hello', '/media/l/00000000000000', '/lf-img/art/x']) assert.equal((await s.get(p)).status, 401, p);
  assert.equal((await fetch(`${s.base}/api/lib:list`, { method: 'POST', body: '[]' })).status, 401);
  const code = s.share.code;
  assert.equal((await s.pair(code)).status, 200);
  assert.equal((await s.pair(code)).status, 403);
  const next = s.share.code;
  for (let i = 0; i < 4; i++) await s.pair('x');
  assert.notEqual(s.share.code, next);
  assert.equal((await s.pair(s.share.code)).status, 429);
  assert.ok(!JSON.stringify(s.store.data.share).includes('token'));
});

test('a phone sees the library but no paths, and only allowed calls', async (t) => {
  const s = await setup(t);
  const { api, cookie } = await s.connect();
  const [film] = (await api('lib:list')).data;
  assert.equal(film.name, 'Arrival');
  const all = JSON.stringify([(await api('lib:list')).data, (await api('lib:status')).data, (await api('store:get')).data, (await api('apps:list')).data, (await api('dl:list')).data]);
  assert.ok(!all.includes('Films') && !all.includes('example.com') && !all.includes(s.dir.split(path.sep).pop()));
  for (const name of ['lib:add', 'lib:remove', 'store:setSettings', 'store:deleteProfile', 'dl:add', 'prov:add', 'apps:connect', 'constructor', '__proto__']) assert.equal((await api(name)).status, 404, name);
  // streaming with ranges
  const { url } = film.items[0];
  assert.equal(await (await s.get(url, cookie)).text(), '0123456789');
  const part = await s.get(url, { ...cookie, range: 'bytes=3-5' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 3-5/10');
  assert.equal(await part.text(), '345');
  assert.equal(await (await s.get(url, { ...cookie, range: 'bytes=-2' })).text(), '89');
  assert.equal((await s.get(url, { ...cookie, range: 'bytes=50-' })).status, 416);
  // the subtitle next to it, but no other file
  const [sub] = (await api('subs:beside', url)).data;
  assert.equal(sub.lang, 'en');
  assert.equal(await (await s.get(sub.url, cookie)).text(), 'subtitle');
  const id = url.split('/').pop();
  for (const p of [`/media/n/${id}/secret.txt`, `/media/n/${id}/..%2Fsecret.txt`, '/..%2Fmain%2Fmain.js', '/..%2F..%2Fpackage.json', '/media/s/0123456789abcdef/..%5C..%5Cx.srt']) assert.equal((await s.get(p, cookie)).status, 404, p);
  assert.match(await (await s.get('/', cookie)).text(), /phone\.js/);
});

test('progress goes to the profile of the phone, with the real path', async (t) => {
  const s = await setup(t);
  const { api } = await s.connect();
  const ana = (await api('store:get')).data.profiles.find((p) => p.name === 'Ana').id;
  await api('store:useProfile', ana);
  assert.equal(s.store.data.active, s.ben); // the computer keeps its own
  const [film] = (await api('lib:list')).data;
  await api('store:upsertHistory', { key: 'k', postId: film.id, url: film.items[0].url, position: 5, imageSm: '/lf-img/frame/abc' });
  const saved = s.store.data.profiles[ana].history.k;
  assert.equal(saved.url, path.join(s.films, 'Arrival (2016).mkv'));
  assert.equal(saved.imageSm, 'lf://frame/abc');
  assert.deepEqual(s.store.data.profiles[s.ben].history, {});
  assert.equal((await api('store:get')).data.history.k.url, film.items[0].url);
  assert.equal((await api('store:upsertHistory', { key: '__proto__', url: film.items[0].url })).status, 400);
  assert.notEqual((await api('store:upsertHistory', { key: 'z', url: 'C:\\Windows\\win.ini' })).status, 200);
});

test('provider videos pass through this computer, and only from its servers', async (t) => {
  const s = await setup(t);
  const { cookie } = await s.connect();
  const via = (u, h = {}) => s.get(`/media/p?u=${encodeURIComponent(u)}`, { ...cookie, ...h });
  assert.equal(await (await via(`${s.server}/a.mkv`)).text(), 'hello');
  const part = await via(`${s.server}/a.mkv`, { range: 'bytes=2-' });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), 'llo');
  for (const u of ['http://127.0.0.2:1/x.mkv', 'http://192.168.0.1/', 'file:///C:/Windows/win.ini', `${s.server}/away.mkv`]) assert.notEqual((await via(u)).status, 200, u);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.awake.filter(Boolean).length, s.awake.filter((x) => !x).length); // sleep is allowed again
});

test('other pages and networks are refused; a removed phone is out', async (t) => {
  const s = await setup(t);
  const { cookie, api } = await s.connect();
  const raw = (headers) => new Promise((resolve) => { http.get({ host: '127.0.0.1', port: s.share.port, path: '/hello', headers: { ...cookie, ...headers } }, (r) => { r.resume(); resolve(r.statusCode); }); });
  assert.equal(await raw({}), 200);
  assert.equal(await raw({ host: 'evil.example' }), 403);
  assert.equal(await raw({ origin: 'http://evil.example' }), 403);
  assert.deepEqual(['192.168.1.5', '::ffff:10.0.0.2', '172.20.1.1', '8.8.8.8', '172.32.0.1', '100.64.0.1'].map(isPrivate), [true, true, true, false, false, false]);
  s.share.removeDevice(s.share.status().devices[0].id);
  assert.equal((await api('lib:list')).status, 401);
});
