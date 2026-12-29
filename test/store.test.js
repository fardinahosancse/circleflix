const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/main/store');
const m3u = require('../src/main/m3u');
const { Addons } = require('../src/main/addons');

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return dir;
}
function fresh(t) {
  const store = new Store(temp(t));
  store.saveProfile({ name: 'Ada' });
  t.after(() => clearTimeout(store.timer));
  return store;
}

test('a private session writes nothing down, a phone keeps its own history', (t) => {
  const s = fresh(t);
  const phone = s.forDevice({ profile: s.active });
  s.isPrivate = true;
  s.upsertHistory({ key: 'a', postId: 'a' });
  s.addWatch({ seconds: 30, play: true, name: 'A' });
  s.setPrefs({ titles: { a: { subLang: 'en' } }, step: 30 });
  assert.deepEqual([s.me.history, s.me.stats.seconds, s.me.prefs.titles, s.me.prefs.step], [{}, 0, {}, 30]);
  phone.upsertHistory({ key: 'b', postId: 'b' });
  assert.deepEqual(Object.keys(s.me.history), ['b']);
});

test('old history is dropped after the time the profile chose', (t) => {
  const s = fresh(t);
  s.me.history = { old: { updatedAt: Date.now() - 40 * 864e5 }, new: { updatedAt: Date.now() } };
  s.setPrefs({ step: 5 });
  assert.equal(Object.keys(s.me.history).length, 2);
  s.setPrefs({ keepDays: 30 });
  assert.deepEqual(Object.keys(s.me.history), ['new']);
});

test('bookmarks are sorted and checked', (t) => {
  const s = fresh(t);
  s.setMarks('k', [{ t: 9, name: 'b' }, { t: 'x' }, { t: 2 }]);
  assert.deepEqual(s.me.marks.k, [{ t: 2, name: '' }, { t: 9, name: 'b' }]);
  s.setMarks('k', []);
  assert.deepEqual(s.me.marks, {});
  assert.throws(() => s.setMarks('__proto__', [{ t: 1 }]));
});

test('collections survive a restart', (t) => {
  const s = fresh(t);
  const id = s.saveCollection({ name: ' Weekend ', items: [{ id: 'a', name: 'A', secret: 1 }, {}] });
  s.saveCollection({ id, name: 'Sunday' });
  s.flush();
  const again = new Store(path.dirname(s.file));
  assert.equal(again.me.collections[id].name, 'Sunday');
  assert.deepEqual(again.me.collections[id].items, [{ id: 'a', name: 'A' }]);
  assert.throws(() => again.saveCollection({ id: 'nope', name: 'x' }));
});

test('playlists: relative files, addresses and names go both ways', () => {
  const dir = path.resolve('/films');
  const items = [{ title: 'One, two', url: path.join(dir, 'a', 'one.mkv'), duration: 60 }, { title: 'Net', url: 'https://example.com/x.mp4' }, { title: 'Far', url: path.resolve('/other/far.mkv') }];
  const text = m3u.write(items, dir);
  assert.match(text, /#EXTINF:60,One, two\r\na[\\/]one\.mkv/);
  assert.deepEqual(m3u.read(`\uFEFF${text}`, dir), items.map(({ title, url }) => ({ title, url })));
  assert.deepEqual(m3u.read('b.mkv', dir), [{ title: 'b', url: path.join(dir, 'b.mkv') }]);
});

test('add-ons are off until switched on', (t) => {
  const dir = temp(t);
  for (const n of ['a.lua', 'b.glsl', 'notes.txt']) fs.writeFileSync(path.join(dir, n), '');
  const settings = { addons: ['gone.lua'] };
  const a = new Addons(dir, () => settings);
  assert.deepEqual(a.files(), { scripts: [], shaders: [] });
  a.toggle('b.glsl', true);
  assert.deepEqual(settings.addons, ['b.glsl']);
  assert.deepEqual(a.files(), { scripts: [], shaders: [path.join(dir, 'b.glsl')] });
});
