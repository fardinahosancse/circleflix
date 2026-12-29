// Turns release-style file names into titles: "The.Office.US.S02E01.720p.mkv" -> The Office US, season 2, episode 1.
const VIDEO_EXT = /\.(mkv|mp4|avi|m4v|webm|mov|ts|m2ts|mts|wmv|flv|mpg|mpeg|ogv|3gp|vob|divx|rmvb|asf)$/i;
const SUB_EXT = /\.(srt|ass|ssa|vtt|sub|sup)$/i;
const QUALITY = /\b(2160p|4k|1440p|1080p|1080i|720p|576p|480p)\b/i;
const JUNK = /\b(2160p|1440p|1080[pi]|720p|576p|480p|4k|uhd|blu-?ray|b[dr]rip|web-?(?:dl|rip)|hdtv|hd-?rip|dvd-?(?:rip|scr)|x26[45]|h\.?26[45]|hevc|xvid|remux|dual[ .-]audio|proper|repack|extended|unrated|remastered)\b.*$/i;
const EPISODE = [
  /\bS(\d{1,2})[\s._-]*E(\d{1,4})/i,
  /\bSeason[\s._-]*(\d{1,2})[\s._-]*(?:Episode|Ep?)[\s._-]*(\d{1,4})/i,
  /(?:^|[\s._[-])(\d{1,2})x(\d{2,3})(?=$|[\s._\]-])/i,
];
const EPISODE_ONLY = /(?:^|[\s._-])(?:Episode|Ep|E)[\s._-]*(\d{1,4})(?=$|[\s._\]-])/i;
const SEASON_DIR = /^(?:.*[\s._-])?(?:season|series|s)[\s._-]*(\d{1,2})\b.*$/i;
const SPECIALS_DIR = /^(specials?|extras?|ova)$/i;

const spaces = (s) => s.replace(/[._]/g, ' ').replace(/\s+/g, ' ').trim();

// "100.Streets.2016.720p.BluRay" -> { title: "100 Streets", year: "2016" }
function cleanTitle(raw) {
  let s = String(raw || '').replace(VIDEO_EXT, '').replace(/^\s*(?:\[[^\]]*\]\s*)+/, '').replace(/^www\.\S+\s+-\s+/i, '');
  const head = s.replace(JUNK, '');
  if (head.replace(/[^\p{L}\p{N}]/gu, '')) s = head;
  // The release year is the last plausible one ("Blade Runner 2049 (2017)"); in a range ("2016-2019") the first.
  const max = new Date().getFullYear() + 1;
  let year = '';
  let cut = -1;
  for (const m of s.matchAll(/(?<=^|[\s.(_[-])((?:19|20)\d{2})(?=$|[\s.)_\]–-])/g)) {
    if (m.index === 0 || Number(m[1]) > max) continue;
    if (cut >= 0 && /^\d{4}\s*[-–]\s*$/.test(s.slice(cut, m.index))) continue;
    year = m[1]; cut = m.index;
  }
  if (cut > 0) s = s.slice(0, cut);
  s = spaces(s).replace(/\((?:TV|Mini).*$/i, '').replace(/\[[^\]]*\]/g, '').replace(/\(\s*\)/g, '')
    .replace(/[\s([\-–]+$/g, '').replace(/\s+/g, ' ').trim();
  return { title: s, year };
}

const norm = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');

// `segs` is the file path relative to the added folder, split into parts (file name last).
function parsePath(segs) {
  const file = segs[segs.length - 1];
  const base = file.replace(VIDEO_EXT, '');
  const dirs = segs.slice(0, -1);
  const quality = ((segs.join(' ').match(QUALITY) || [''])[0] || '').toLowerCase().replace('4k', '2160p');

  let dirSeason = null;
  let showDir = dirs.length - 1;
  while (showDir >= 0) { // step over "Season 2" / "Specials" up to the show's own folder
    const d = dirs[showDir].trim();
    const m = SEASON_DIR.exec(spaces(d));
    if (SPECIALS_DIR.test(d)) dirSeason ??= 0;
    else if (m) { dirSeason ??= Number(m[1]); if (cleanTitle(spaces(d).replace(/\b(?:season|series|s)\s*\d{1,2}\b.*$/i, '')).title) break; }
    else break;
    showDir--;
  }
  const showName = showDir >= 0 ? dirs[showDir].replace(/[\s._-]*\b(?:season|series|s)[\s._-]*\d{1,2}\b.*$/i, '') : '';

  for (const re of EPISODE) {
    const m = re.exec(base);
    if (!m) continue;
    const own = cleanTitle(base.slice(0, m.index));
    const show = own.title ? own : cleanTitle(showName);
    if (!show.title) break;
    const rest = spaces(base.slice(m.index + m[0].length).replace(JUNK, '').replace(/^[\s._\-\]–]+/, '')).replace(/[\s([\-–]+$/, '');
    return { kind: 'series', title: show.title, year: show.year || cleanTitle(showName).year, season: Number(m[1]), episode: Number(m[2]), epTitle: rest, quality };
  }
  const only = EPISODE_ONLY.exec(base);
  const anime = /^\s*\[[^\]]+\].*?\s-\s(\d{1,4})(?=$|[\s[(v])/i.exec(base);
  const lead = dirSeason !== null && /^\s*(\d{1,3})(?=$|[\s._-])/.exec(base);
  const n = only || anime || lead;
  if (n && (dirSeason !== null || anime || only)) {
    const own = anime ? cleanTitle(base.slice(0, base.lastIndexOf(' - ' + n[1]))) : only ? cleanTitle(base.slice(0, only.index)) : { title: '', year: '' };
    const dir = cleanTitle(showName);
    const show = dir.title && dirSeason !== null ? dir : own.title ? own : dir;
    if (show.title) return { kind: 'series', title: show.title, year: show.year, season: dirSeason ?? 1, episode: Number(n[1]), epTitle: '', quality };
  }

  const own = cleanTitle(base);
  const dir = dirs.length ? cleanTitle(dirs[dirs.length - 1]) : { title: '', year: '' };
  // "Heat (1995)/movie.mkv": the folder knows more than the file.
  const pick = !own.year && dir.year && dir.title ? dir : own;
  return { kind: 'movie', title: pick.title || base, year: pick.year, quality };
}

module.exports = { cleanTitle, parsePath, norm, VIDEO_EXT, SUB_EXT };
