// TMDB (themoviedb.org) as a source for posters, backdrops, logos and episode names, with the user's own
// key. Accepts the API Read Access Token or the shorter API key; both give the same access.
const { pick } = require('./metadata');

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const MAX_SEASONS = 16; // one request may append 20 parts, three of them are used below

module.exports = function tmdb() {
  async function get(c, path, params = {}) {
    const q = new URLSearchParams(Object.entries(c.token ? params : { ...params, api_key: c.key }).filter(([, v]) => v !== '' && v != null));
    let res;
    try {
      res = await fetch(`${API}${path}?${q}`, { headers: { Accept: 'application/json', ...(c.token ? { Authorization: `Bearer ${c.token}` } : {}) }, signal: AbortSignal.timeout(12000) });
    } catch { throw new Error('No answer. Check your internet connection.'); }
    if (res.status === 401) throw new Error('This key or token was not accepted.');
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`TMDB answered ${res.status}.`);
    return res.json();
  }

  return {
    id: 'tmdb', name: 'TMDB', group: 'artwork', site: 'https://www.themoviedb.org/settings/api',
    description: 'Posters, backdrops, logos and episode names for the local videos in your library only.',
    fields: ['token', 'key'],
    check: (c) => (c.token || c.key ? '' : 'Enter the API Read Access Token or the API key.'),
    async verify(c) {
      // Test each one that was entered, so a wrong one is not saved next to a good one.
      if (c.token) await get({ token: c.token }, '/configuration');
      if (c.key) await get({ key: c.key }, '/configuration');
    },

    async lookup(c, kind, title, year, seasons = []) {
      const type = kind === 'series' ? 'tv' : 'movie';
      const date = (x) => x.first_air_date || x.release_date;
      const find = async (params) => {
        const r = await get(c, `/search/${type}`, { query: title, include_adult: 'false', ...params });
        const list = (r && r.results) || [];
        return pick(list, title, year, (x) => x.name || x.title, date) || pick(list, title, year, (x) => x.original_name || x.original_title, date);
      };
      const hit = (year && await find({ [type === 'tv' ? 'first_air_date_year' : 'year']: year })) || await find({});
      if (!hit) return null;

      const wanted = type === 'tv' ? [...new Set(seasons)].slice(0, MAX_SEASONS) : [];
      const m = await get(c, `/${type}/${hit.id}`, {
        append_to_response: ['credits', 'external_ids', 'images', ...wanted.map((n) => `season/${n}`)].join(','), include_image_language: 'en,null',
      });
      if (!m) return null;
      const episodes = {};
      for (const n of wanted) for (const e of (m[`season/${n}`] || {}).episodes || []) episodes[`${n}:${e.episode_number}`] = { name: e.name || '', overview: e.overview || '' };
      const logo = ((m.images && m.images.logos) || []).find((x) => /\.png$/i.test(x.file_path));
      const people = m.credits || {};
      const minutes = m.runtime || (m.episode_run_time || [])[0];
      const url = (size, p) => (p ? `${IMG}/${size}${p}` : '');
      return {
        source: 'tmdb', imdb: m.imdb_id || (m.external_ids || {}).imdb_id || '', name: m.name || m.title, year: String(date(m) || '').slice(0, 4), description: m.overview || '',
        genres: (m.genres || []).map((g) => g.name), rating: m.vote_average ? m.vote_average.toFixed(1) : '', runtime: minutes ? `${minutes} min` : '',
        cast: (people.cast || []).slice(0, 6).map((p) => p.name),
        director: (type === 'tv' ? m.created_by || [] : (people.crew || []).filter((p) => p.job === 'Director')).slice(0, 2).map((p) => p.name),
        episodes, posterUrl: url('w500', m.poster_path), backdropUrl: url('w1280', m.backdrop_path), logoUrl: url('w500', logo && logo.file_path),
      };
    },
  };
};
