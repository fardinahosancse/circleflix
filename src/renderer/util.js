// Helpers shared by the main window and the player window.
import { icon } from './icons.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Generated poster art for titles without any picture.
const artCache = new Map();
export function art(title = '') {
  if (artCache.has(title)) return artCache.get(title);
  const h = [...title].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 360, 11);
  const initials = title.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '#';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 450' preserveAspectRatio='xMidYMid slice'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${h},38%,38%)'/><stop offset='1' stop-color='hsl(${(h + 40) % 360},45%,12%)'/></linearGradient></defs><rect width='300' height='450' fill='url(#g)'/><text x='150' y='262' font-family='Impact,Arial Black,sans-serif' font-size='120' fill='white' fill-opacity='.85' text-anchor='middle'>${esc(initials)}</text></svg>`;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  artCache.set(title, uri);
  return uri;
}

export const fmtTime = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
export const fmtSize = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : `${Math.round((b || 0) / 1048576)} MB`);
export const fmtDur = (sec) => {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `${icon(kind === 'err' ? 'alert' : 'circleCheck', 18)}<span>${esc(msg)}</span>`;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), 4200);
}

// Items with a `key` (local files) keep their identity when episodes are added; provider items use their position.
export const histKey = (postId, item) => `${postId}:${item.key || `${item.season}:${item.episode}`}`;

// "S2 E5", or the plain position for lists without real season numbers.
export const epTag = (post, item) => (post.type !== 'series' ? '' : post.ftp ? `#${item.episode + 1}` : `S${item.season + 1} E${item.episode + 1}`);

// A dialog. Closes with Esc or a click outside, unless `locked`. Returns its element and close().
export function modal(html, { locked = false, onClose, cls = '' } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.setAttribute('role', 'dialog');
  back.setAttribute('aria-modal', 'true');
  back.innerHTML = `<form class="modal ${cls}" novalidate>${html}</form>`;
  const before = document.activeElement;
  const close = () => { if (!back.isConnected) return; back.remove(); document.removeEventListener('keydown', key, true); if (before && before.focus) before.focus(); if (onClose) onClose(); };
  const key = (e) => { if (e.key === 'Escape' && !locked && back === [...document.querySelectorAll('.modal-back')].pop()) { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  back.addEventListener('mousedown', (e) => { if (e.target === back && !locked) close(); });
  back.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  back.firstElementChild.addEventListener('submit', (e) => e.preventDefault());
  document.body.append(back);
  setTimeout(() => { const f = back.querySelector('input:not([hidden]):not([type=range])'); if (f) f.focus(); }, 40);
  return { el: back, $: (s) => back.querySelector(s), close };
}
