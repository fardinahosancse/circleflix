const test = require('node:test');
const assert = require('node:assert');
const { cleanTitle, parsePath } = require('../src/main/names');

test('movie names', () => {
  for (const [raw, title, year] of [
    ['Inception.2010.1080p.BluRay.x264.mkv', 'Inception', '2010'],
    ['Blade Runner 2049 (2017) [1080p].mkv', 'Blade Runner 2049', '2017'],
    ['Wonder.Woman.1984.2020.2160p.mkv', 'Wonder Woman 1984', '2020'],
    ['2001 A Space Odyssey (1968).mkv', '2001 A Space Odyssey', '1968'],
    ['1917.2019.720p.mp4', '1917', '2019'],
    ['2012.mkv', '2012', ''],
    ['Show (TV Series 2016-2019)', 'Show', '2016'],
    ['100.Streets.2016.720p.BluRay', '100 Streets', '2016'],
    ['home holiday clip.mp4', 'home holiday clip', ''],
    ['আয়নাবাজি (2016).mkv', 'আয়নাবাজি', '2016'],
  ]) assert.deepStrictEqual(cleanTitle(raw), { title, year }, raw);
});

test('episodes', () => {
  const p = (s) => { const { kind, title, season, episode } = parsePath(s.split('/')); return `${kind}|${title}|${season}|${episode}`; };
  assert.equal(p('Shows/The Office (2005)/Season 1/The.Office.US.S01E02.720p.mkv'), 'series|The Office US|1|2');
  assert.equal(p('Shows/Dark/Dark - 1x02 - Lies.mkv'), 'series|Dark|1|2');
  assert.equal(p('Shows/Dark/Season 2/S02E03.mkv'), 'series|Dark|2|3');
  assert.equal(p('Shows/Dark (2017)/Season 3/05 - Life and Death.mkv'), 'series|Dark|3|5');
  assert.equal(p('Anime/[Group] Cowboy Bebop - 07 [1080p].mkv'), 'series|Cowboy Bebop|1|7');
  assert.equal(p('Shows/Fargo Season 2/Episode 4.mkv'), 'series|Fargo|2|4');
});

test('movies are not mistaken for episodes, and folders fill in missing years', () => {
  assert.equal(parsePath(['Movies', 'Se7en.1995.mkv']).kind, 'movie');
  assert.equal(parsePath(['Movies', '12 Angry Men (1957).mkv']).title, '12 Angry Men');
  const m = parsePath(['Movies', 'Heat (1995)', 'movie.mkv']);
  assert.deepStrictEqual([m.kind, m.title, m.year], ['movie', 'Heat', '1995']);
});
