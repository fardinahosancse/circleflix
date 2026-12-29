const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cues, loudness, align, fingerprint, shared } = require('../src/main/sound');

const RATE = 8000;
// Repeatable noise, so a failure can be looked at again.
function random(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

// "Speech" of 1 to 4 seconds with pauses, on top of a quiet background.
function talk(seconds, seed) {
  const r = random(seed);
  const pcm = new Int16Array(seconds * RATE);
  for (let i = 0; i < pcm.length; i++) pcm[i] = (r() - 0.5) * 300;
  const lines = [];
  for (let t = 5; t < seconds - 10;) {
    const len = 1 + r() * 3;
    lines.push([t, t + len]);
    for (let i = Math.floor(t * RATE); i < (t + len) * RATE; i++) pcm[i] += (r() - 0.5) * 9000 * (0.4 + 0.6 * Math.abs(Math.sin(i / 900)));
    t += len + 0.4 + r() * 6;
  }
  return { pcm, lines };
}

test('subtitle times are read from srt, vtt and ass', () => {
  assert.deepEqual(cues('1\n00:01:02,500 --> 00:01:04,000\nHi'), [[62.5, 64]]);
  assert.deepEqual(cues('WEBVTT\n\n01:02.500 --> 01:04.000\nHi'), [[62.5, 64]]);
  assert.deepEqual(cues('Dialogue: 0,0:01:02.50,0:01:04.00,Default,,0,0,0,,Hi'), [[62.5, 64]]);
});

test('a shifted subtitle is lined up with the voices', async () => {
  const { pcm, lines } = talk(600, 7);
  const found = await align(loudness(pcm), lines.map(([a, b]) => [a - 12.34, b - 12.34]));
  assert.ok(Math.abs(found.delay - 12.34) < 0.15, `delay ${found.delay}`);
  assert.equal(found.speed, 1);
});

test('a subtitle for another frame rate is lined up too', async () => {
  const { pcm, lines } = talk(1200, 8);
  const speed = 25 / 23.976;
  const found = await align(loudness(pcm), lines.map(([a, b]) => [(a - 3) / speed, (b - 3) / speed]));
  assert.equal(found.speed, speed);
  assert.ok(Math.abs(found.delay - 3) < 0.2, `delay ${found.delay}`);
});

test('a subtitle of another film gives no answer', async () => {
  assert.equal(await align(loudness(talk(600, 9).pcm), talk(600, 10).lines), null);
});

test('the opening two episodes share is found', async () => {
  const tune = (() => { // changing notes, as music has
    const r = random(3); const pcm = new Int16Array(40 * RATE); let f = 440; let g = 660;
    for (let i = 0; i < pcm.length; i++) { if (i % 1600 === 0) { f = 320 + r() * 1500; g = 320 + r() * 1500; } pcm[i] = 5000 * Math.sin((2 * Math.PI * f * i) / RATE) + 4000 * Math.sin((2 * Math.PI * g * i) / RATE); }
    return pcm;
  })();
  const episode = (seed, at) => { const { pcm } = talk(150, seed); pcm.set(tune, Math.round(at * RATE)); return pcm; };
  const hit = await shared(await fingerprint(episode(21, 20.3)), await fingerprint(episode(22, 65.7)));
  assert.ok(hit, 'found');
  assert.ok(Math.abs(hit.a[0] - 20.3) < 1.5 && Math.abs(hit.a[1] - 60.3) < 1.5, `first ${hit.a}`);
  assert.ok(Math.abs(hit.b[0] - 65.7) < 1.5 && Math.abs(hit.b[1] - 105.7) < 1.5, `second ${hit.b}`);
  assert.equal(await shared(await fingerprint(talk(120, 31).pcm), await fingerprint(talk(120, 32).pcm)), null);
});
