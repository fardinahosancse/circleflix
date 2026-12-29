const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { Integrations } = require('../src/main/integrations');
const { Subtitles, openSubtitles, subdl, movieHash } = require('../src/main/subtitles');

const SRT = '1\n00:00:01,000 --> 00:00:02,000\nHello\n';
function zip(files) {
  const parts = [], dir = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), d = zlib.deflateRawSync(text);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(d.length, 18); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, e]);
}
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });

function setup(t, answer) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => { asked.push({ url: String(url), ...o }); return answer(String(url), o); });
  const store = { data: { integrations: {} }, save() {} };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-subs-'));
  const flip = (s) => Buffer.from(s).reverse().toString('latin1');
  const apps = new Integrations(store, { encrypt: flip, decrypt: (x) => Buffer.from(x, 'latin1').reverse().toString() }, [openSubtitles('LocalFlix v2'), subdl('LocalFlix v2')]);
  return { apps, s: new Subtitles(apps, dir), store, asked };
}
const good = (url) => {
  if (url.includes('opensubtitles.com/api/v1/login')) return json({ token: 'T', base_url: 'vip-api.opensubtitles.com' });
  if (url.includes('/download')) return json({ link: 'https://dl.example/x.srt', file_name: 'x.srt', remaining: 19 });
  if (url.includes('api.opensubtitles.com')) return json({ data: [
    { attributes: { language: 'en', release: 'Other.Release', download_count: 900, files: [{ file_id: 1 }] } },
    { attributes: { language: 'en', release: 'Show.S01E02.WEB', download_count: 5, files: [{ file_id: 2 }] } }] });
  if (url.includes('api.subdl.com')) return json({ status: true, subtitles: [{ release_name: 'Show S01 pack', language: 'EN', url: '/subtitle/1-2.zip' }] });
  if (url.includes('dl.subdl.com')) return new Response(zip([['Show.S01E01.srt', 'one'], ['Show.S01E02.srt', SRT]]));
  return new Response(SRT);
};

test('searches both services, groups per service, and downloads from each', async (t) => {
  const { apps, s, store, asked } = setup(t, good);
  await apps.connect('opensubtitles', { key: ' K1 ', username: 'me', password: 'pw' });
  await apps.connect('subdl', { key: 'K2' });
  assert.ok(!JSON.stringify(store.data).includes('K1'));
  assert.ok(!JSON.stringify(apps.list()).match(/K1|K2|pw/));
  asked.length = 0;
  const groups = await s.search({ title: 'Show', imdb: 'tt0386676', season: 1, episode: 2, lang: 'en', release: 'Show.S01E02.WEB.mkv' });
  assert.deepStrictEqual(groups.map((g) => [g.name, g.items.length]), [['OpenSubtitles', 2], ['SubDL', 1]]);
  assert.equal(groups[0].items[0].name, 'Show.S01E02.WEB');
  assert.ok(!JSON.stringify(groups).includes('K2'));
  assert.equal(asked[0].url, 'https://api.opensubtitles.com/api/v1/subtitles?episode_number=2&languages=en&parent_imdb_id=386676&season_number=1');
  assert.equal(asked[0].headers['Api-Key'], 'K1');
  const a = await s.download('opensubtitles:0', 'C:\\v.mkv');
  assert.equal(a.left, 19);
  assert.ok(asked.some((x) => x.url === 'https://vip-api.opensubtitles.com/api/v1/download' && x.headers.Authorization === 'Bearer T'));
  const b = await s.download('subdl:0', 'C:\\v.mkv');
  assert.equal(fs.readFileSync(b.file, 'utf8'), SRT); // the right episode out of the season pack
  assert.equal((await s.savedFor('c:\\V.mkv')).length, 2);
});

test('a rejected key is not saved, and one failing service does not hide the other', async (t) => {
  let subdlDown = false;
  const { apps, s } = setup(t, (url) => (url.includes('api.subdl.com') && subdlDown ? json({ status: false, error: 'not_authorized' }, 403) : good(url)));
  subdlDown = true;
  await assert.rejects(apps.connect('subdl', { key: 'bad' }), /not accepted/);
  assert.equal(apps.list()[1].connected, false);
  subdlDown = false;
  await apps.connect('subdl', { key: 'k' });
  await apps.connect('opensubtitles', { key: 'k' });
  subdlDown = true;
  const g = await s.search({ title: 'Film' });
  assert.equal(g[0].items.length, 2);
  assert.match(g[1].error, /not accepted/);
  apps.enable('subdl', false);
  assert.equal((await s.search({ title: 'Film' })).length, 1);
});

test('movie hash', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-hash-')), 'v');
  const b = Buffer.alloc(200000); b.writeBigUInt64LE(5n, 0); b.writeBigUInt64LE(2n, 199992);
  fs.writeFileSync(f, b);
  assert.equal(await movieHash(f), (200007).toString(16).padStart(16, '0'));
});
