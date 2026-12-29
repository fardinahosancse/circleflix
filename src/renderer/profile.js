// Profiles: who is watching, name and picture, viewing statistics.
import { icon } from './icons.js';
import { esc, art, toast, modal, fmtDur } from './util.js';
import { S, img, refreshStore, route, titleHref } from './app.js';

const $ = (sel, root = document) => root.querySelector(sel);
export const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
export const applyTheme = (theme) => { document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'; };
const face = (p) => (p.picture ? `style="background-image:url('${esc(p.picture)}')"` : '');

async function switchTo(id) {
  await window.lf.store.useProfile(id);
  await refreshStore();
  applyTheme(S.store.prefs.theme);
  window.lf.setTheme(S.store.prefs.theme);
}

// Full-screen choice at start, and from the profile page. Resolves when a profile was picked.
export function whoIsWatching(cancel = false) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'who-screen';
    el.innerHTML = `<h1>Who’s watching?</h1><div class="who-grid">${S.store.profiles.map((p) => `<button data-id="${esc(p.id)}"><div class="face" ${face(p)}>${p.picture ? '' : esc(initials(p.name))}</div>${esc(p.name)}</button>`).join('')}
      <button class="new" data-new><div class="face">${icon('plus', 44)}</div>New profile</button></div>${cancel ? '<div><button class="btn btn-glass btn-sm" data-back>Back</button></div>' : ''}`;
    document.body.append(el);
    const done = () => { el.remove(); resolve(); };
    el.onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if ('back' in b.dataset) done();
      else if ('new' in b.dataset) { if (await profileDialog({})) done(); }
      else { await switchTo(b.dataset.id); done(); }
    };
    $('button', el).focus();
  });
}

// Photo cropper: drag to position, slider / mouse wheel to zoom. Resolves a 256px JPEG data URL, or null.
function cropDialog(file) {
  return new Promise((resolve, reject) => {
    const SIZE = 280;
    const src = URL.createObjectURL(file);
    const im = new Image();
    im.onerror = () => { URL.revokeObjectURL(src); reject(new Error('That file could not be opened as an image')); };
    im.onload = () => {
      const base = SIZE / Math.min(im.naturalWidth, im.naturalHeight); // zoom 1 = image just covers the circle
      let zoom = 1;
      let x = (SIZE - im.naturalWidth * base) / 2;
      let y = (SIZE - im.naturalHeight * base) / 2;
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.style.zIndex = 410;
      back.innerHTML = `<div class="modal">
        <h2>Adjust your photo</h2><p>Drag to move. Use the slider or mouse wheel to zoom.</p>
        <div class="crop" id="cropBox"></div>
        <div class="crop-zoom">${icon('user', 14)}<input type="range" id="cropZoom" min="1" max="4" step="0.01" value="1">${icon('user', 22)}</div>
        <button class="btn btn-primary" id="cropOk" type="button">${icon('check', 18)} Use photo</button>
        <button class="skip" id="cropCancel" type="button">Cancel</button>
      </div>`;
      document.body.append(back);
      const box = $('#cropBox', back);
      const slider = $('#cropZoom', back);
      im.draggable = false;
      box.append(im);
      const draw = () => {
        const k = base * zoom;
        x = Math.min(0, Math.max(SIZE - im.naturalWidth * k, x));
        y = Math.min(0, Math.max(SIZE - im.naturalHeight * k, y));
        im.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
        slider.style.setProperty('--v', `${((zoom - 1) / 3) * 100}%`);
      };
      const setZoom = (z) => { // keep the centre of the circle fixed while zooming
        z = Math.min(4, Math.max(1, z));
        const k0 = base * zoom, k1 = base * z;
        x = SIZE / 2 - ((SIZE / 2 - x) / k0) * k1;
        y = SIZE / 2 - ((SIZE / 2 - y) / k0) * k1;
        zoom = z;
        slider.value = z;
        draw();
      };
      draw();
      slider.oninput = () => setZoom(Number(slider.value));
      box.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.08 : 0.926)); }, { passive: false });
      box.addEventListener('pointerdown', (e) => {
        box.setPointerCapture(e.pointerId);
        box.classList.add('drag');
        let px = e.clientX, py = e.clientY;
        const move = (ev) => { x += ev.clientX - px; y += ev.clientY - py; px = ev.clientX; py = ev.clientY; draw(); };
        const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.classList.remove('drag'); };
        box.addEventListener('pointermove', move);
        box.addEventListener('pointerup', up);
      });
      const close = (v) => { back.remove(); URL.revokeObjectURL(src); resolve(v); };
      $('#cropCancel', back).onclick = () => close(null);
      $('#cropOk', back).onclick = () => {
        const k = base * zoom;
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        c.getContext('2d').drawImage(im, -x / k, -y / k, SIZE / k, SIZE / k, 0, 0, 256, 256);
        close(c.toDataURL('image/jpeg', 0.88));
      };
    };
    im.src = src;
  });
}

// Create a profile (`first`: the very first one, cannot be skipped) or edit `current`. Resolves true when saved.
export function profileDialog({ first = false, current = null }) {
  return new Promise((resolve) => {
    let picture = current ? current.picture : '';
    let saved = false;
    const m = modal(`<h2>${current ? 'Edit profile' : first ? 'Welcome to LocalFlix' : 'New profile'}</h2>
      <p>${current ? 'Change the name or picture.' : 'History, lists and statistics are kept per profile, on this computer only.'}</p>
      <label class="pic-pick" title="Choose a picture"><span id="ppI"></span><span class="cam">${icon('camera', 16)}</span><input type="file" id="ppFile" accept="image/*" hidden></label>
      <label class="field"><span>Name</span><input id="ppName" maxlength="40" value="${esc(current ? current.name : '')}" autocomplete="off" spellcheck="false"><small id="ppErr"></small></label>
      <button class="btn btn-primary">${current ? 'Save' : first ? 'Start watching' : 'Create profile'}</button>
      ${first ? '<div class="skip">The picture is optional</div>' : '<button class="skip" type="button" data-close>Cancel</button>'}`, { locked: first, onClose: () => resolve(saved) });
    const name = m.$('#ppName');
    const pick = m.$('.pic-pick');
    const paint = () => { pick.style.backgroundImage = picture ? `url("${picture}")` : ''; m.$('#ppI').textContent = picture ? '' : name.value.trim() ? initials(name.value) : '?'; };
    paint();
    name.oninput = () => { m.$('#ppErr').textContent = ''; paint(); };
    m.$('#ppFile').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      e.target.value = ''; // allow picking the same file again
      try { const out = await cropDialog(f); if (out) { picture = out; paint(); } } catch (err) { m.$('#ppErr').textContent = err.message; }
    };
    m.$('form').onsubmit = async () => {
      if (!name.value.trim()) { m.$('#ppErr').textContent = 'Enter a name'; name.focus(); return; }
      try { await window.lf.store.saveProfile({ id: current ? current.id : undefined, name: name.value, picture }); await refreshStore(); saved = true; m.close(); } catch (err) { m.$('#ppErr').textContent = err.message; }
    };
  });
}

const DAYPARTS = [['Morning', 'sunrise', 5, 12], ['Afternoon', 'sun', 12, 17], ['Evening', 'sunset', 17, 21], ['Night', 'moon', 21, 29]];
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
const hourLabel = (h) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;

export async function profileView(view) {
  await refreshStore();
  const p = S.store.profile;
  const st = S.store.stats;
  const hist = Object.values(S.store.history);
  const watched = st.seconds > 0;
  const maxH = Math.max(1, ...st.byHour);
  const peak = st.byHour.indexOf(Math.max(...st.byHour));
  const part = DAYPARTS.map(([label, ic, a, b]) => ({ label, ic, sec: st.byHour.reduce((s, v, h) => s + (((h >= a && h < b) || (h + 24 >= a && h + 24 < b)) ? v : 0), 0) })).sort((x, y) => y.sec - x.sec)[0];
  const cats = Object.entries(st.byCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const tops = Object.entries(st.byTitle).sort((a, b) => (b[1].plays || 0) - (a[1].plays || 0) || b[1].sec - a[1].sec).slice(0, 12);
  const typeTotal = st.byType.movie + st.byType.series || 1;
  const days = Array.from({ length: 14 }, (_, i) => { const d = daysAgo(13 - i); return { d, sec: st.byDay[dayKey(d)] || 0 }; });
  const maxD = Math.max(1, ...days.map((x) => x.sec));
  let streak = 0;
  for (let i = st.byDay[dayKey(daysAgo(0))] ? 0 : 1; st.byDay[dayKey(daysAgo(i))]; i++) streak++;
  const stat = (ic, n, label) => `<div class="stat">${icon(ic, 24)}<b>${n}</b><span>${label}</span></div>`;

  view.innerHTML = `<div class="page">
    <section class="prof-head"><div class="prof-pic" ${face(p)}>${p.picture ? '' : esc(initials(p.name))}</div>
      <div><h1>${esc(p.name)}</h1><p>Watching since ${new Date(p.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p></div>
      <div class="actions"><button class="btn btn-glass btn-sm" id="edit">${icon('pencil', 15)} Edit</button><button class="btn btn-glass btn-sm" id="switch">${icon('users', 15)} Switch profile</button>
        ${S.store.profiles.length > 1 ? `<button class="btn btn-glass btn-sm" id="del">${icon('trash', 15)} Delete</button>` : ''}</div></section>
    <div class="stats">${stat('timer', fmtDur(st.seconds), 'Watched in total')}${stat('play', st.plays.toLocaleString(), 'Times you pressed play')}${stat('circleCheck', hist.filter((h) => h.completed).length, 'Movies and episodes finished')}${stat('flame', streak, streak === 1 ? 'Day in a row' : 'Days in a row')}</div>
    <div class="panels even">
      <div class="panel"><h3>Last 14 days</h3><p class="hint">${watched ? `${fmtDur(days.slice(7).reduce((s, x) => s + x.sec, 0))} in the last week` : 'Your viewing days appear here'}</p>
        <div class="week">${days.map((x, i) => `<div class="${i === 13 ? 'today' : ''}" title="${esc(x.d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }))}: ${fmtDur(x.sec)}"><i style="height:${(x.sec / maxD) * 100}%"></i>${x.d.getDate()}</div>`).join('')}</div></div>
      <div class="panel"><h3>Time of day</h3><p class="hint">${watched ? `Mostly in the ${part.label.toLowerCase()}, around ${hourLabel(peak)}` : 'Your daily rhythm appears here'}</p>
        <div class="hours">${st.byHour.map((v, h) => `<i class="${watched && h === peak ? 'hot' : ''}" style="height:${Math.max(3, (v / maxH) * 100)}%" title="${hourLabel(h)}: ${fmtDur(v)}"></i>`).join('')}</div>
        <div class="hours-x"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div></div></div>
    ${cats.length ? `<div class="panel" style="margin-bottom:14px"><h3>What you watch</h3><p class="hint">${Math.round((st.byType.movie / typeTotal) * 100)}% movies, ${Math.round((st.byType.series / typeTotal) * 100)}% series</p>
      <div class="fav">${cats.map(([c, sec]) => `<div class="fav-row"><span>${esc(c)}</span><small>${fmtDur(sec)}</small><div class="bar"><i style="width:${(sec / cats[0][1]) * 100}%"></i></div></div>`).join('')}</div></div>` : ''}
    ${tops.length ? `<div class="panel"><h3>Most watched</h3><p class="hint">How often you started each title, and for how long</p><div class="tops">${tops.map(([name, t]) => {
      const post = S.libById.get(t.postId);
      return `<a class="top" ${t.postId ? `href="${titleHref(t.postId)}"` : ''} title="${esc(name)}"><img src="${esc(img(post ? post.imageSm : t.imageSm) || art(name))}" data-t="${esc(name)}" alt=""><b>${esc(name)}</b><small>${t.plays ? `${t.plays}× · ` : ''}${fmtDur(t.sec)}</small></a>`;
    }).join('')}</div></div>` : ''}</div>`;

  $('#edit').onclick = async () => { if (await profileDialog({ current: p })) route(true); };
  $('#switch').onclick = async () => { await whoIsWatching(true); if (S.store.profile.id !== p.id) location.hash = '#/home'; else route(true); };
  if ($('#del')) $('#del').onclick = () => {
    const m = modal(`<h2>Delete ${esc(p.name)}?</h2><p>This removes the profile’s history, list and statistics for good. Your video files are not touched.</p><div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Keep</button><button class="btn btn-danger">Delete profile</button></div>`);
    m.$('form').onsubmit = async () => { await window.lf.store.deleteProfile(p.id); m.close(); await refreshStore(); applyTheme(S.store.prefs.theme); toast('Profile deleted'); location.hash = '#/home'; };
  };
}
