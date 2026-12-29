// Artwork and details for local titles. TMDB is asked first when the user has connected it (tmdb.js),
// then public catalogs that need no account:
// Cinemeta (movies and series) first, then TVmaze (series) or the iTunes store (movies).
// Only the title and year are sent.
const { norm } = require('./names');

const CINEMETA = 'https://v3-cinemeta.strem.io';

async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const yearOf = (x) => Number((String(x || '').match(/\d{4}/) || [0])[0]);

// A wrong poster is worse than none, so only an exact title is accepted; the year breaks ties.
function pick(list, title, year, nameOf, dateOf) {
  const want = norm(title);
  const same = list.filter((x) => norm(nameOf(x)) === want);
  if (!year) return same[0] || null;
  return same.find((x) => yearOf(dateOf(x)) === Number(year))
    || same.find((x) => Math.abs(yearOf(dateOf(x)) - Number(year)) <= 1) || null;
}

async function cinemeta(kind, title, year) {
  const type = kind === 'series' ? 'series' : 'movie';
  const r = await json(`${CINEMETA}/catalog/${type}/top/search=${encodeURIComponent(title)}.json`);
  const hit = pick((r && r.metas) || [], title, year, (m) => m.name, (m) => m.releaseInfo);
  if (!hit) return null;
  const full = await json(`${CINEMETA}/meta/${type}/${encodeURIComponent(hit.id)}.json`);
  const m = (full && full.meta) || hit;
  const episodes = {};
  for (const v of m.videos || []) if (v.season != null) episodes[`${v.season}:${v.episode ?? v.number}`] = { name: v.name || v.title || '', overview: v.overview || v.description || '' };
  return {
    imdb: /^tt\d+$/.test(m.id || '') ? m.id : '', name: m.name, year: String(yearOf(m.releaseInfo || m.year) || ''), description: m.description || '',
    genres: m.genres || m.genre || [], rating: m.imdbRating || '', runtime: m.runtime || '',
    cast: (m.cast || []).slice(0, 6), director: [].concat(m.director || []).slice(0, 2), episodes,
    posterUrl: String(m.poster || '').replace('/poster/small/', '/poster/medium/'), backdropUrl: m.background || '', logoUrl: m.logo || '',
  };
}

async function tvmaze(title, year) {
  const r = await json(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(title)}`);
  const s = pick((r || []).map((x) => x.show), title, year, (x) => x.name, (x) => x.premiered);
  return s && {
    name: s.name, year: String(yearOf(s.premiered) || ''), description: String(s.summary || '').replace(/<[^>]+>/g, ''),
    genres: s.genres || [], rating: s.rating && s.rating.average ? String(s.rating.average) : '', runtime: s.averageRuntime ? `${s.averageRuntime} min` : '',
    posterUrl: s.image ? s.image.original : '',
  };
}

async function itunes(title, year) {
  const r = await json(`https://itunes.apple.com/search?media=movie&limit=20&term=${encodeURIComponent(title)}`);
  const m = pick((r && r.results) || [], title, year, (x) => String(x.trackName || '').replace(/\s*\(\d{4}\)$/, ''), (x) => x.releaseDate);
  return m && {
    name: m.trackName, year: String(yearOf(m.releaseDate) || ''), description: m.longDescription || '', genres: [m.primaryGenreName].filter(Boolean),
    posterUrl: String(m.artworkUrl100 || '').replace('100x100', '600x900'),
  };
}

// `first`: optional (kind, title, year) lookup to ask before the public catalogs.
// Resolves null when no catalog knows the title; rejects when none could be reached (so it is retried later).
async function lookup(kind, title, year, first) {
  const names = [title];
  const noCountry = title.replace(/\s+(US|UK|AU)$/i, '');
  if (noCountry !== title) names.push(noCountry);
  let answered = false;
  let error;
  for (const name of names) {
    for (const source of [first && first.bind(null, kind), cinemeta.bind(null, kind), kind === 'series' ? tvmaze : itunes].filter(Boolean)) {
      try {
        const hit = await source(name, year);
        answered = true;
        if (hit) return hit;
      } catch (e) { error = e; }
    }
  }
  if (!answered) throw error;
  return null;
}

async function image(url) {
  if (!/^https:\/\//.test(url || '')) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok || !/^image\//.test(res.headers.get('content-type') || '')) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > 500 && buf.length < 15e6 ? buf : null;
}

module.exports = { lookup, image, pick };
