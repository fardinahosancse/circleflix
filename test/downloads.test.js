const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { Store } = require('../src/main/store');
const { Downloads } = require('../src/main/downloads');
const providers = require('../src/main/providers');

const until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 15)); } throw new Error(`timeout: ${what}`); };
const files = (dir) => fs.readdirSync(dir, { recursive: true }).map(String);

// "/slow/…" sends a first piece and then never ends; "/fast/…" sends four bytes, "/late/…" after a moment.
async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-dl-'));
  const server = http.createServer((q, r) => { if (q.url.startsWith('/slow')) { r.writeHead(200, { 'Content-Length': 1e9 }); r.write(Buffer.alloc(70000)); } else if (q.url.startsWith('/late')) setTimeout(() => r.end('done'), 150); else r.end('done'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  providers.init(dir);
  providers.add(JSON.stringify({ localflix: 1, id: 'test', name: 'Test', folders: [{ name: 'A', items: [{ name: 'A', url: `${base}/` }] }] }));
  providers.use('test');
  const store = new Store(path.join(dir, 'data'));
  const parent = path.join(dir, 'My videos');
  const d = new Downloads(store, parent, () => {});
  t.after(() => { store.flush(); server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  return { d, base, parent, root: path.join(parent, 'LocalFlix') };
}
const episode = (base, kind, n) => ({ url: `${base}/${kind}/e${n}.mkv`, postId: 7, name: 'Show', year: '2020', type: 'series', season: 0, episode: n, seasonName: 'Season 1', title: `E${n}` });

test('downloads go to a LocalFlix folder in the chosen place', async (t) => {
  const { d, base, parent, root } = await setup(t);
  assert.throws(() => d.add(episode(base, 'fast', 1)), /Choose where/);
  assert.deepEqual(d.folder(), { path: root, chosen: false });
  assert.deepEqual(d.setFolder(parent), { path: root, chosen: true });
  assert.equal(d.setFolder(root).path, root); // not LocalFlix\LocalFlix
  const it = d.add(episode(base, 'fast', 1));
  await until(() => it.status === 'done', 'download');
  assert.equal(it.file, path.join(root, 'Show (2020)', 'Season 1', 'e1.mkv'));
  assert.equal(fs.readFileSync(it.file, 'utf8'), 'done');
  d.remove(it.url);
  await until(() => !files(root).length, 'nothing left on disk');
});

test('cancelling a season stops everything, leaves no files, and frees the queue', async (t) => {
  const { d, base, root } = await setup(t);
  d.setFolder();
  const items = [1, 2, 3, 4].map((n) => d.add(episode(base, 'slow', n)));
  await until(() => items[0].received && items[1].received, 'two running');
  assert.equal(items[2].status, 'queued');
  d.remove(items.map((x) => x.url));
  assert.deepEqual(d.list(), []);
  await until(() => d.active.size === 0, 'stopped');
  await until(() => !files(root).length, 'nothing left on disk');
  const next = d.add(episode(base, 'fast', 9)); // the slots are free again
  await until(() => next.status === 'done', 'next download');
});

test('cancel and start the same video again at once; pause keeps the part', async (t) => {
  const { d, base, root } = await setup(t);
  d.setFolder();
  const first = d.add(episode(base, 'slow', 1));
  await until(() => first.received, 'running');
  d.remove(first.url);
  const second = d.add(episode(base, 'slow', 1));
  await until(() => second.received, 'running again');
  assert.equal(d.active.size, 1);
  d.pause(second.url);
  await until(() => second.status === 'paused', 'paused');
  assert.ok(files(root).some((f) => f.endsWith('.part')));
  d.remove(second.url); // cancel while paused
  await until(() => !files(root).length, 'nothing left on disk');
});

test('cancelling one episode does not break another that is just starting', async (t) => {
  const { d, base } = await setup(t);
  d.setFolder();
  const late = d.add(episode(base, 'late', 1));
  const other = d.add(episode(base, 'slow', 2));
  await until(() => other.received, 'running');
  d.remove(other.url); // empties the season folder
  await until(() => late.status === 'done' || late.status === 'error', 'the late one');
  assert.equal(late.status, 'done', late.error);
});

test('a finished download survives a file that is locked for a moment', async (t) => {
  const { d, base } = await setup(t);
  d.setFolder();
  const real = fs.renameSync;
  let refused = 0;
  fs.renameSync = (...a) => { if (refused++ < 2) throw Object.assign(new Error('locked'), { code: 'EBUSY' }); return real(...a); };
  t.after(() => { fs.renameSync = real; });
  const it = d.add(episode(base, 'fast', 1));
  await until(() => it.status === 'done' || it.status === 'error', 'download');
  assert.equal(it.status, 'done', it.error);
});
