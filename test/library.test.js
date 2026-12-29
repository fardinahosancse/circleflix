const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../src/main/library');

test('TMDB is asked about local videos that are available, and nothing else', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localflix-'));
  const movies = path.join(dir, 'movies');
  fs.mkdirSync(movies);
  for (const n of ['Heat (1995).mkv', 'Alien (1979).mkv']) fs.writeFileSync(path.join(movies, n), 'x');
  const asked = [];
  const tmdb = async (kind, title) => { asked.push(title); return { source: 'tmdb', name: title, posterUrl: '', backdropUrl: '', logoUrl: '' }; };
  const lib = new Library(path.join(dir, 'data'), { onlineArt: () => true, tmdb: () => tmdb, notify() {} });
  lib.frame = async () => {}; // no real video to take a picture from
  t.after(() => { lib.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const settled = async () => { for (let i = 0; i < 100 && lib.pending; i++) await new Promise((r) => setTimeout(r, 20)); };

  await lib.add([movies]);
  await new Promise((r) => setTimeout(r, 50));
  await settled();
  assert.deepEqual(asked.sort(), ['Alien', 'Heat']);

  // One file is gone, but still in the index, as with a disconnected drive.
  asked.length = 0;
  fs.rmSync(path.join(movies, 'Heat (1995).mkv'));
  for (const x of Object.values(lib.data.titles)) { delete x.tried; delete x.meta; }
  lib.refreshArt();
  await settled();
  assert.deepEqual(asked, ['Alien']);
  const heat = lib.list().find((p) => p.name === 'Heat');
  await assert.rejects(lib.fix(heat.id, { title: 'Heat', year: '1995' }), /not available/);
  assert.deepEqual(asked, ['Alien']);
});

test('duplicates, left-out folders and details written by the user', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localflix-'));
  const root = path.join(dir, 'films');
  const put = (n) => { const f = path.join(root, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, n); };
  ['Heat (1995).mkv', 'old/Heat (1995) 480p.mkv', 'Dark/Dark S01E01.mkv', 'Dark/Dark S01E02.mkv', 'Dune (1984) CD1.avi', 'Dune (1984) CD2.avi', 'private/Secret (2001).mkv'].forEach(put);
  const lib = new Library(path.join(dir, 'data'), { onlineArt: () => false, tmdb: () => null, notify() {} });
  lib.frame = async () => {};
  t.after(() => { lib.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  await lib.add([root]);
  assert.deepEqual(lib.duplicates().map((d) => [d.name, d.files.length]), [['Heat', 2]]);

  assert.throws(() => lib.setSkipped(dir, true), /inside/);
  assert.throws(() => lib.setSkipped(root, true), /library folder/);
  await lib.setSkipped(path.join(root, 'private'), true);
  assert.ok(!lib.list().some((p) => p.name === 'Secret'));
  await lib.setSkipped(path.join(root, 'private'), false);
  const secret = lib.list().find((p) => p.name === 'Secret');
  assert.ok(secret);

  lib.edit(secret.id, { name: 'My film', year: '2002', genres: ['Home', ''], description: 'Mine' });
  const mine = lib.list().find((p) => p.id === secret.id);
  assert.deepEqual([mine.name, mine.year, mine.genres, mine.metaData, mine.edited], ['My film', '2002', ['Home'], 'Mine', true]);
  lib.edit(secret.id, null);
  assert.equal(lib.list().find((p) => p.id === secret.id).name, 'Secret');
});
