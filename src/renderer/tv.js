// LocalCast Share on a TV: moves the focus with the arrow keys of a remote control. Loaded by phone.js.
// OK presses what has the focus, Back is handled by the Android app.
(() => {
  const FOCUS = 'a[href], button:not([disabled]), input:not([hidden]), select, textarea, [role=button], [role=slider]';
  const SKIP = '.card .play-hint, .ccard .rm, .arrow, .hero-arrow, .hero-dots button, .logo';
  const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  const player = document.getElementById('player');
  const $ = (s) => document.querySelector(s);
  const box = (el) => el.getBoundingClientRect();
  const shown = (el) => { const r = box(el); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const within = (root) => [...root.querySelectorAll(FOCUS)].filter((el) => !el.matches(SKIP) && shown(el));
  let last = null; // where the focus was, for pages that are drawn again
  let lastEl = null;

  // The next element in a direction. Left and right stay in the row; up and down prefer what is right above or below.
  function next(from, list, dir) {
    const flat = dir === 'left' || dir === 'right';
    const sign = dir === 'right' || dir === 'down' ? 1 : -1;
    const mid = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    const [x, y] = mid(from);
    let best = null; let least = Infinity;
    for (const el of list) {
      const r = box(el);
      const [a, b] = mid(r);
      const ahead = (flat ? a - x : b - y) * sign;
      if (ahead < 4) continue;
      const beside = flat ? Math.min(r.bottom, from.bottom) - Math.max(r.top, from.top) : Math.min(r.right, from.right) - Math.max(r.left, from.left);
      if (flat && beside <= 2) continue;
      const score = ahead + (beside > 2 ? 0 : 2 * -beside) + (flat ? 0 : Math.abs(a - x) * 0.2);
      if (score < least) { least = score; best = el; }
    }
    return best;
  }
  const nearest = (r, list) => list.map((el) => { const b = box(el); return [Math.hypot(b.left - r.left, b.top - r.top), el]; }).sort((a, b) => a[0] - b[0]).map(([, el]) => el)[0];

  function focus(el, quick) {
    if (!el) return;
    el.focus({ preventScroll: true });
    if (el.closest('.hero, .detail-top')) $('#view').scrollTo({ top: 0, behavior: 'smooth' });
    else el.scrollIntoView({ block: 'center', inline: 'center', behavior: quick ? 'auto' : 'smooth' });
    last = box(el); lastEl = el;
  }

  // Where the arrows move: the front-most dialog, or the page with its menus.
  const front = () => [...document.querySelectorAll('.modal-back, .who-screen')].pop();
  function move(dir, quick) {
    const now = document.activeElement;
    const top = front();
    const inside = now && now !== document.body && (!top || top.contains(now));
    if (top) { const list = within(top); focus(inside ? next(box(now), list, dir) : list[0], quick); return; }
    const zones = { view: $('#view'), topbar: $('#topbar'), sidebar: $('.sidebar') };
    if (!inside) { const list = within(zones.view); focus(last ? nearest(last, list) : list[0] || within(zones.topbar)[0], quick); return; }
    const here = Object.keys(zones).find((k) => zones[k].contains(now)) || 'view';
    const near = next(box(now), within(zones[here]), dir);
    if (near) { focus(near, quick); return; }
    const to = { view: { up: 'topbar', left: 'sidebar' }, topbar: { down: 'view', left: 'sidebar' }, sidebar: { right: 'view' } }[here][dir];
    if (!to) return;
    let list = within(zones[to]);
    if (to === 'sidebar') list = [zones.sidebar.querySelector('a.active:not(.logo)') || list[0]];
    else if (to === 'view') { const edge = box(zones.topbar).bottom; const seen = list.filter((el) => { const r = box(el); return r.top >= edge - 4 && r.top < innerHeight; }); if (seen.length) list = seen; }
    focus(nearest(box(now), list.filter(Boolean)), quick);
  }

  /* ---------- in the player ---------- */
  const press = (a) => { const b = $(`.p-row [data-a="${a}"]`); if (b) b.click(); };
  function movePlayer(dir, quick) {
    const now = document.activeElement;
    const panel = $('.p-panel') || $('#error .p-error');
    if (panel) { const list = within(panel); focus(panel.contains(now) ? next(box(now), list, dir) : list[0], quick); return; }
    const steer = now && player.contains(now) && player.classList.contains('ui');
    if (!steer) {
      if (dir === 'left' || dir === 'right') { press(dir === 'left' ? 'back' : 'fwd'); return; }
      $('#play').focus();
      return;
    }
    if (now.id === 'seek' && (dir === 'left' || dir === 'right')) { press(dir === 'left' ? 'back' : 'fwd'); return; }
    const list = within(player);
    const to = next(box(now), list, dir) || (dir === 'up' && now.closest('.p-row') ? $('#seek') : null);
    if (to) to.focus({ preventScroll: true });
  }
  function okPlayer(e) {
    const now = document.activeElement;
    if (now && now !== document.body && player.contains(now) && (player.classList.contains('ui') || $('.p-panel'))) {
      if (now.id !== 'seek') return; // a focused button is pressed by the browser
    }
    e.preventDefault();
    const offer = $('.skip-part') || $('#upnext .btn-primary');
    if (offer && now.id !== 'seek') offer.click(); else press('toggle');
  }

  document.addEventListener('keydown', (e) => {
    const dir = ARROWS[e.key];
    const field = e.target.closest && e.target.closest('input, textarea');
    if (player) window.lf.phone.wake();
    if (dir) {
      if (field && (dir === 'left' || dir === 'right')) { e.stopPropagation(); return; } // moves the text cursor or the slider
      e.preventDefault(); e.stopPropagation();
      if (player) movePlayer(dir, e.repeat); else move(dir, e.repeat);
    } else if (e.key === 'Enter' && player && !field) { okPlayer(e); e.stopPropagation(); }
  }, true);
  // Back from the player, Android gives the focus to the first link of the page: return it to where it was.
  if (!player) window.addEventListener('focus', () => setTimeout(() => {
    if (!last || (lastEl.isConnected && document.activeElement === lastEl)) return;
    focus(lastEl.isConnected ? lastEl : nearest(last, within(front() || $('#view'))), true);
  }, 150));

  // Something was drawn again: keep the focus where it was, or start at the main button of a new page.
  let place = location.hash;
  let timer;
  const redrawn = () => {
    const now = document.activeElement;
    if (now && now !== document.body && now.isConnected) return;
    if (player) {
      const panel = $('.p-panel');
      if (panel) { const list = within(panel); focus(last && player.contains(now) ? nearest(last, list) : panel.querySelector('.opt.sel') || nearest(last || { left: 0, top: 0 }, list), true); }
      return;
    }
    if (front()) { const list = within(front()); focus(list.find((el) => el.matches('input, .btn-primary')) || list[0], true); return; }
    const list = within($('#view'));
    if (place !== location.hash || !last) { place = location.hash; focus($('#view .btn-primary') || list[0], true); } else focus(nearest(last, list), true);
  };
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(redrawn, 120); }).observe(document.body, { childList: true, subtree: true });
})();
