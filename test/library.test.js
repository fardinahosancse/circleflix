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
