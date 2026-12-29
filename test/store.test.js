const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/main/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lf-store-'));

test('CircleFlix 1.x data is carried over and the old file stays untouched', () => {
  const dir = tmp();
  const old = path.join(dir, 'circleflix-data.json');
  const v1 = JSON.stringify({
    history: { '5:0:0': { key: '5:0:0', postId: 5, position: 10, duration: 100 } }, list: { 5: { id: 5 } }, downloads: { u: { url: 'u' } },
    profile: { name: 'Ana', picture: '', createdAt: 1 }, stats: { seconds: 90, byHour: Array(24).fill(1), byCat: {}, byTitle: {}, byType: { movie: 90, series: 0 } }, prefs: { theme: 'light', volume: 0.4 },
  });
  fs.writeFileSync(old, v1);
  const s = new Store(path.join(dir, 'new'), old).snapshot();
  assert.equal(s.profile.name, 'Ana');
  assert.equal(s.history['5:0:0'].position, 10);
  assert.equal(s.stats.seconds, 90);
  assert.deepStrictEqual(s.stats.byDay, {});
  assert.equal(s.prefs.theme, 'light');
  assert.equal(s.settings.provider, 'circleflix');
  assert.equal(s.settings.online, true);
  assert.equal(fs.readFileSync(old, 'utf8'), v1);
  assert.equal(new Store(path.join(dir, 'new'), old).snapshot().profile.name, 'Ana');
});

test('profiles keep separate history; new installs start offline', () => {
  const s = new Store(tmp());
  assert.equal(s.snapshot().settings.provider, null);
  assert.equal(s.snapshot().settings.online, false);
  const a = s.saveProfile({ name: 'A' });
  s.upsertHistory({ key: 'x', position: 5 });
  s.addWatch({ seconds: 60, play: true, name: 'X', type: 'movie' });
  s.addWatch({ seconds: 30, name: 'X', type: 'movie' });
  const b = s.saveProfile({ name: 'B' });
  assert.deepStrictEqual(s.snapshot().history, {});
  s.useProfile(a);
  assert.equal(s.snapshot().stats.byTitle.X.plays, 1);
  assert.equal(s.snapshot().stats.byTitle.X.sec, 90);
  s.deleteProfile(b);
  assert.throws(() => s.deleteProfile(a), /last profile/);
  assert.throws(() => s.useProfile('__proto__'));
  s.flush();
});
