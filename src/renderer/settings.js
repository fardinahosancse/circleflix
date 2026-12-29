// Settings: library folders, internet provider, integrations, playback, appearance, about.
import { icon } from './icons.js';
import { esc, toast, modal } from './util.js';
import { S, setProvider, refreshStore, route, loadLibrary } from './app.js';
import { applyTheme } from './profile.js';
import { SHORTCUTS, RESERVED, keyOf, keyName } from './keys.js';

const sw = (on, attrs, label) => `<button class="switch" role="switch" aria-checked="${Boolean(on)}" aria-label="${esc(label)}" ${attrs}></button>`;
const line = (title, text, control) => `<div class="set-row"><div><b>${title}</b><small>${text}</small></div>${control}</div>`;
const seg = (attr, list, cur) => `<div class="seg">${list.map(([v, l]) => `<button data-${attr}="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const APP_ICON = { tmdb: 'image', opensubtitles: 'cc', subdl: 'cc' };
const reach = {}; // provider id -> last reachability test

// On a phone: what belongs to the viewer. Everything else is set up on the computer.
function phoneSettings(view) {
  const { prefs, settings } = S.store;
  view.innerHTML = `<div class="page settings"><div class="page-title"><h1>Settings</h1></div>
    <section class="panel"><h3>Connection</h3><p class="hint">Videos stream from this computer. LocalFlix must be open there.</p>
      <div class="app-card on">${icon('cast', 26)}<div><b>${esc(S.info.computer)}</b><small>LocalFlix ${esc(S.info.version)}</small></div><button class="btn btn-glass btn-sm" id="phDisc">Disconnect</button></div></section>
    <section class="panel"><h3>Playback</h3><p class="hint">For ${esc(S.store.profile ? S.store.profile.name : 'this profile')}, on every device</p>
      ${line('Play the next episode', 'Starts by itself when the credits roll', sw(prefs.autoNext, 'data-pref="autoNext"', 'Play the next episode'))}
      ${line('Skip buttons', window.lf.phone.tv ? 'How far left and right jump' : 'How far a double tap jumps', seg('step', [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']], prefs.step))}
      ${line('Theme', 'The player is always dark', seg('theme-set', [['dark', 'Dark'], ['light', 'Light']], prefs.theme === 'light' ? 'light' : 'dark'))}</section></div>`;
  view.querySelector('.settings').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (b.id === 'phDisc') { window.lf.phone.disconnect(); return; }
    if (d.pref) await window.lf.store.setPrefs({ [d.pref]: !prefs[d.pref] });
    else if (d.step) await window.lf.store.setPrefs({ step: Number(d.step) });
    else if (d.themeSet) { applyTheme(d.themeSet); await window.lf.setTheme(d.themeSet); }
    await refreshStore(); route(true);
  };
}

const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 3 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 1440 ? `${Math.round(m / 60)} hours ago` : new Date(t).toLocaleDateString(); };
function shareCard(s) {
  return `<div class="app-card ${s.on ? 'on' : ''}">${icon('cast', 26)}<div><b>LocalCast Share</b><small>Watch on your Android phone. The videos stream from this computer over your home network.</small>${s.error ? `<small class="state bad">${esc(s.error)}</small>` : ''}</div>${sw(s.on, 'data-share', 'LocalCast Share')}</div>
    ${s.on ? `<div class="share-box"><div class="share-code"><small>Code for a new phone</small><b>${s.code.slice(0, 3)} ${s.code.slice(3)}</b></div>
      <div><p>Open the LocalCast Share app on a phone in the same Wi-Fi, choose <b>${esc(s.name)}</b> and enter this code. It works for one phone.</p>
      <p>Not in the list? Type this address: ${s.addresses.map((a) => `<b>${esc(a)}</b>`).join(' or ') || '<b>no home network found</b>'}. If Windows asks, allow LocalFlix on private networks.</p>
      <p>The connection is not encrypted. Use it only in a Wi-Fi you trust. LocalFlix has to stay open.</p></div></div>
      ${s.devices.map((d) => `<div class="path-row">${icon('phone', 18)}<span>${esc(d.name)}</span><em>${d.watching ? 'Watching now' : `Seen ${ago(d.seenAt)}`}</em><button class="ibtn" data-unshare="${esc(d.id)}" title="Remove this phone" aria-label="Remove ${esc(d.name)}">${icon('x', 15)}</button></div>`).join('')}` : ''}`;
}
let shareTimer;
export function bindShare() { // a phone was paired, or started or stopped watching
  window.lf.share.onUpdate(() => { clearTimeout(shareTimer); shareTimer = setTimeout(async () => { const el = document.getElementById('shareCard'); if (el) el.innerHTML = shareCard(await window.lf.share.status()); }, 300); });
}

export async function settingsView(view, section) {
  if (window.lf.phone) { phoneSettings(view); return; }
  const [apps, provs, shared, addons] = await Promise.all([window.lf.apps.list(), window.lf.provider.list(), window.lf.share.status(), window.lf.addons.list()]);
  const { settings, prefs } = S.store;
  const lib = S.libStatus;
  const on = (id) => Boolean(S.prov && S.prov.id === id);
  const app = (a) => `<div class="app-card ${a.enabled ? 'on' : ''}">${icon(APP_ICON[a.id] || 'plug', 26)}<div><b>${esc(a.name)}</b><small>${esc(a.description)}</small>
      ${a.connected ? `<small class="state ok">${a.enabled ? 'Connected' : 'Connected, switched off'}${a.account ? ` as ${esc(a.account)}` : ''}</small>` : a.needsKey ? '<small class="state bad">The saved key cannot be read on this computer. Connect again.</small>' : ''}</div>
      ${a.connected ? `<button class="btn btn-glass btn-sm" data-appcon="${a.id}">Change</button><button class="btn btn-glass btn-sm" data-appdis="${a.id}">Disconnect</button>${sw(a.enabled, `data-appon="${a.id}"`, `Use ${a.name}`)}` : `<button class="btn btn-primary btn-sm" data-appcon="${a.id}">Connect</button>`}</div>`;
  view.innerHTML = `<div class="page settings"><div class="page-title"><h1>Settings</h1></div>
    <section class="panel" id="s-library"><h3>Library folders</h3><p class="hint">${lib.files.toLocaleString()} videos. New files in these folders are picked up on their own.</p>
      ${lib.roots.map((r) => `<div class="path-row">${icon('folder', 18)}<span title="${esc(r.path)}">${esc(r.path)}</span>${r.online ? '' : '<small>Not connected</small>'}<button class="ibtn" data-rmroot="${esc(r.path)}" title="Remove from library" aria-label="Remove ${esc(r.path)}">${icon('x', 15)}</button></div>`).join('')}
      ${lib.skip.map((p) => `<div class="path-row">${icon('eyeOff', 18)}<span title="${esc(p)}">${esc(p)}</span><em>Left out</em><button class="ibtn" data-unskip="${esc(p)}" title="Include again" aria-label="Include ${esc(p)} again">${icon('x', 15)}</button></div>`).join('')}
      <div class="acts-row"><button class="btn btn-primary btn-sm" data-act="addFolder">${icon('folderPlus', 16)} Add folder</button><button class="btn btn-glass btn-sm" data-act="addFiles">${icon('filePlus', 16)} Add files</button>
        ${lib.roots.length ? `<button class="btn btn-glass btn-sm" id="rescan" ${lib.scanning ? 'disabled' : ''}>${icon('refresh', 16)} ${lib.scanning ? 'Scanning…' : 'Scan again'}</button>` : ''}${lib.hidden ? `<button class="btn btn-glass btn-sm" id="unhide">${icon('eyeOff', 16)} Show ${lib.hidden} hidden</button>` : ''}
        ${lib.roots.length ? `<button class="btn btn-glass btn-sm" id="skipDir">${icon('eyeOff', 16)} Leave out a folder</button>` : ''}${lib.duplicates ? `<a class="btn btn-glass btn-sm" href="#/duplicates">${icon('layers', 16)} ${lib.duplicates} ${lib.duplicates === 1 ? 'duplicate' : 'duplicates'}</a>` : ''}</div></section>

    <section class="panel" id="s-provider"><h3>Internet provider</h3><p class="hint">The movie server of your local network, used in Online mode. One at a time. Any server can be added with a <span class="link" data-ext="${esc(S.info.repo)}/blob/main/docs/PROVIDERS.md" role="button" tabindex="0">provider file</span>.</p>
      ${provs.map((p) => { const r = reach[p.id]; return `<div class="app-card ${on(p.id) ? 'on' : ''}">${icon('server', 26)}<div><b>${esc(p.name)}</b><small>${esc(p.error || p.description || p.hosts.join(', '))}</small>${p.error ? '<small class="state bad">This file has a mistake. Fix it or add it again.</small>' : ''}${r ? `<small class="state ${r.ok ? 'ok' : 'bad'}">${esc(r.text)}</small>` : ''}</div>
        ${p.error ? '' : `<button class="btn btn-glass btn-sm" data-ping="${p.id}">Test</button>`}<button class="ibtn" data-provsave="${esc(p.id)}" title="Save a copy of the file" aria-label="Save a copy of ${esc(p.name)}">${icon('download', 16)}</button>
        ${p.builtIn ? '' : `<button class="ibtn" data-provrm="${esc(p.id)}" title="Remove" aria-label="Remove ${esc(p.name)}">${icon('trash', 16)}</button>`}${p.error ? '' : sw(on(p.id), `data-prov="${p.id}"`, `Connect ${p.name}`)}</div>`; }).join('')}
      <div class="acts-row"><button class="btn btn-glass btn-sm" id="provAdd">${icon('filePlus', 16)} Add provider file</button></div></section>

    <section class="panel" id="s-apps"><h3>Integrations</h3><p class="hint">Use your own free account. Keys are encrypted on this computer and only sent to that service.</p>
      ${apps.map(app).join('')}
      <div id="shareCard">${shareCard(shared)}</div>
      ${line('Find subtitles automatically', 'When subtitles are on and a video has none in your language, get the best match from the connected services.', sw(settings.autoSubs, 'data-set="autoSubs"', 'Find subtitles automatically'))}</section>

    <section class="panel"><h3>Artwork</h3><p class="hint">Posters and details for your own videos</p>
      ${line('Look up artwork online', 'Sends only the title and year. TMDB is asked first when connected, then Cinemeta, TVmaze and iTunes.', sw(settings.onlineArt, 'data-set="onlineArt"', 'Look up artwork online'))}
      ${line('Missing posters', 'Search again for titles without a poster', `<button class="btn btn-glass btn-sm" id="retryArt">${icon('refresh', 15)} Search again</button>`)}</section>

    <section class="panel"><h3>Playback</h3><p class="hint">For ${esc(S.store.profile ? S.store.profile.name : 'this profile')}, except the graphics card setting</p>
      ${line('Play the next episode', 'Starts by itself when the credits roll', sw(prefs.autoNext, 'data-pref="autoNext"', 'Play the next episode'))}
      ${line('Skip intros and credits', 'By itself. Otherwise a button appears. Series are compared episode by episode to find them.', sw(prefs.autoSkip, 'data-pref="autoSkip"', 'Skip intros and credits'))}
      ${line('When you stopped in the middle', 'What happens when you play the title again', seg('p-resume', [['always', 'Continue'], ['ask', 'Ask me']], prefs.resume))}
      ${line('Skip buttons', 'How far the arrow keys and skip buttons jump', seg('step', [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']], prefs.step))}
      ${line('Click on the video', 'A double click is always full screen', seg('p-click', [['pause', 'Pause'], ['none', 'Nothing']], prefs.click))}
      ${line('Mouse wheel', 'While a video plays', seg('p-wheel', [['volume', 'Volume'], ['seek', 'Skip'], ['none', 'Nothing']], prefs.wheel))}
      ${line('Decode on the graphics card', 'Smoother 4K and less power. Turn off if the picture has errors.', sw(settings.hwdec, 'data-set="hwdec"', 'Decode on the graphics card'))}
      ${line('Picture quality', 'Light suits old computers. High scales more carefully and needs a real graphics card. For the next video you open.', seg('s-quality', [['light', 'Light'], ['normal', 'Normal'], ['high', 'High']], settings.quality))}
      ${line('Read ahead', 'Memory for videos from the network. More helps with an uneven connection.', seg('s-ahead', [[128, '128 MB'], [512, '512 MB'], [1024, '1 GB']], settings.ahead))}</section>

    <section class="panel" id="s-keys"><h3>Keyboard shortcuts</h3><p class="hint">In the player. Click a key, then press the new one. Digits jump to 10 to 90 percent and Esc goes back.</p>
      <div class="keys">${SHORTCUTS.map(([id, label]) => `<div class="key"><span>${label}</span><button data-key="${id}" aria-label="Change the key for ${label}">${esc(keyName(keyOf(id, prefs.keys)))}</button></div>`).join('')}</div>
      ${Object.keys(prefs.keys).length ? `<div class="acts-row"><button class="btn btn-glass btn-sm" id="keysReset">${icon('refresh', 15)} Standard keys</button></div>` : ''}</section>

    <section class="panel" id="s-addons"><h3>Player add-ons</h3><p class="hint">mpv scripts (.lua, .js) and picture shaders (.glsl, .hook). Put them into the add-on folder, then switch them on. A script can do everything a program can, so only use files from people you trust.</p>
      ${addons.map((a) => line(esc(a.name), a.kind === 'script' ? 'Script' : 'Picture shader', sw(a.on, `data-addon="${esc(a.name)}"`, a.name))).join('')}
      <div class="acts-row"><button class="btn btn-glass btn-sm" id="addonDir">${icon('folderOpen', 16)} Open add-on folder</button></div></section>

    <section class="panel"><h3>Privacy</h3><p class="hint">History never leaves this computer</p>
      ${line('Keep history', 'Older entries are deleted, including what you marked as watched', seg('p-keepdays', [[0, 'Forever'], [365, '1 year'], [90, '90 days'], [30, '30 days']], prefs.keepDays))}
      ${line('Private session', 'Nothing you watch is written down until you end it or close LocalFlix', sw(S.store.private, 'data-act="private"', 'Private session'))}</section>

    <section class="panel"><h3>Appearance and storage</h3><p class="hint">Theme is saved per profile</p>
      ${line('Theme', 'The player is always dark', seg('theme-set', [['dark', 'Dark'], ['light', 'Light']], prefs.theme === 'light' ? 'light' : 'dark'))}
      ${line('Size of text and buttons', 'On this computer', seg('s-zoom', [[0.9, '90%'], [1, '100%'], [1.1, '110%'], [1.25, '125%'], [1.5, '150%']], settings.zoom))}
      ${line('Download folder', `${esc(S.dlFolder.path)}. Finished downloads stay where they are when you change it.`, `<button class="btn btn-glass btn-sm" id="dlChange">${icon('pencil', 15)} Change</button><button class="btn btn-glass btn-sm" data-dlreveal="">${icon('folderOpen', 15)} Open</button>`)}</section>

    <section class="panel" id="s-about"><h3>About</h3><p class="hint"></p><div class="about"><img src="icon.svg" alt=""><div><h3>LocalFlix ${esc(S.info.version)}</h3><p>By <span class="link" data-ext="${esc(S.info.authorUrl)}" role="button" tabindex="0">${esc(S.info.author)}</span>. Video playback by mpv.</p>
      <div class="links"><button class="btn btn-glass btn-sm" data-ext="${esc(S.info.repo)}">${icon('git', 15)} Source code</button><button class="btn btn-glass btn-sm" data-ext="${esc(S.info.bugs)}">${icon('bug', 15)} Report a bug</button></div></div></div>
      <div class="credit"><img src="tmdb.svg" alt="TMDB"><small>This product uses the TMDB API but is not endorsed or certified by TMDB. Other artwork and details come from Cinemeta, TVmaze and iTunes.</small></div></section></div>`;
  if (section) { const el = view.querySelector(`#s-${CSS.escape(section)}`); if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' }); }

  view.querySelector('.settings').onclick = async (e) => {
    const b = e.target.closest('button, [data-ext]');
    if (!b) return;
    const d = b.dataset;
    const again = async () => { await refreshStore(); route(true); };
    try {
      if (d.ext) window.lf.openExternal(d.ext);
      else if (d.rmroot) { await window.lf.lib.remove(d.rmroot); await loadLibrary(); toast('Removed from the library. The files are still on your disk.'); again(); }
      else if (b.id === 'rescan') { await window.lf.lib.scan(); await loadLibrary(); again(); }
      else if (d.unskip) { await window.lf.lib.unskip(d.unskip); toast('Included again. Looking for its videos…'); again(); }
      else if (b.id === 'skipDir') { if (await window.lf.lib.skipFolder()) { toast('Left out'); await loadLibrary(); again(); } }
      else if (d.addon) { await window.lf.addons.toggle(d.addon, b.getAttribute('aria-checked') !== 'true'); toast('For the next video you open'); again(); }
      else if (b.id === 'addonDir') window.lf.addons.folder();
      else if (d.key) { catchKey(b, d.key, prefs, again); return; }
      else if (b.id === 'keysReset') { await window.lf.store.setPrefs({ keys: {} }); again(); }
      else if (PICK.some((k) => k in d)) {
        const k = PICK.find((x) => x in d);
        const [where, name] = [k[0], NAME[k]];
        const v = Number.isNaN(Number(d[k])) ? d[k] : Number(d[k]);
        if (where === 'p') await window.lf.store.setPrefs({ [name]: v }); else await window.lf.store.setSettings({ [name]: v });
        again();
      } else if (b.id === 'unhide') { await window.lf.lib.unhideAll(); await loadLibrary(); again(); }
      else if (b.id === 'retryArt') { await window.lf.lib.retryArt(); toast('Searching for posters'); }
      else if (d.prov) {
        const start = !on(d.prov);
        await setProvider(start ? d.prov : null);
        toast(start ? 'You are online. Its catalog is on Home now.' : 'You are offline.');
        again();
        if (start) ping(d.prov);
      } else if (d.ping) ping(d.ping);
      else if ('share' in d) { await window.lf.share.enable(b.getAttribute('aria-checked') !== 'true'); again(); }
      else if (d.unshare) { await window.lf.share.removeDevice(d.unshare); toast('Phone removed. It needs a new code to connect again.'); }
      else if (b.id === 'dlChange') { const f = await window.lf.dl.chooseFolder(); if (f) { S.dlFolder = f; toast('Download folder changed'); again(); } }
      else if (b.id === 'provAdd') { const f = await window.lf.provider.choose(); if (f) addProvider(f); }
      else if (d.provsave) { if (await window.lf.provider.save(d.provsave)) toast('Copy saved'); }
      else if (d.provrm) removeProvider(provs.find((p) => p.id === d.provrm));
      else if (d.appcon) connectDialog(apps.find((a) => a.id === d.appcon));
      else if (d.appdis) { await window.lf.apps.disconnect(d.appdis); toast('Disconnected. The key was deleted.'); again(); }
      else if (d.appon) { await window.lf.apps.enable(d.appon, b.getAttribute('aria-checked') !== 'true'); again(); }
      else if (d.set) { await window.lf.store.setSettings({ [d.set]: !settings[d.set] }); again(); }
      else if (d.pref) { await window.lf.store.setPrefs({ [d.pref]: !prefs[d.pref] }); again(); }
      else if (d.step) { await window.lf.store.setPrefs({ step: Number(d.step) }); again(); }
      else if (d.themeSet) { applyTheme(d.themeSet); await window.lf.setTheme(d.themeSet); again(); }
    } catch (err) { toast(err.message, 'err'); }
  };
}

// The choices above, by their data attribute: `p` is saved in the profile, `s` for this computer.
const NAME = { pResume: 'resume', pClick: 'click', pWheel: 'wheel', pKeepdays: 'keepDays', sQuality: 'quality', sAhead: 'ahead', sZoom: 'zoom' };
const PICK = Object.keys(NAME);

// Waits for one key press and gives that key to `id`. If another action had it, the two swap.
function catchKey(b, id, prefs, again) {
  b.textContent = 'Press a key';
  b.classList.add('wait');
  const done = async (keys) => { document.removeEventListener('keydown', press, true); b.removeEventListener('blur', stop); if (keys) await window.lf.store.setPrefs({ keys }); again(); };
  const stop = () => done(null);
  const press = (e) => {
    e.preventDefault(); e.stopPropagation();
    const k = e.key.toLowerCase();
    if (k === 'escape') { stop(); return; }
    if (['shift', 'control', 'alt', 'meta', 'altgraph'].includes(k)) return;
    if (RESERVED.test(k) || e.ctrlKey || e.altKey || e.metaKey) { toast('This key cannot be used', 'err'); return; }
    const keys = { ...prefs.keys };
    const before = keyOf(id, keys);
    const other = SHORTCUTS.find(([x]) => x !== id && keyOf(x, keys) === k);
    keys[id] = k;
    if (other) keys[other[0]] = before;
    for (const [x, , normal] of SHORTCUTS) if (keys[x] === normal) delete keys[x];
    done(keys);
  };
  document.addEventListener('keydown', press, true);
  b.addEventListener('blur', stop);
}

function addProvider(f) {
  const m = modal(`<h2>${f.replaces ? 'Update' : 'Add'} ${esc(f.name)}?</h2><p>${esc(f.description)}</p>
    <p>While it is switched on, LocalFlix connects to ${f.hosts.map((h) => `<b>${esc(h)}</b>`).join(', ')}. Only add files from people you trust.</p>
    <p class="err" id="paE" role="alert"></p><div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Cancel</button><button class="btn btn-primary">${f.replaces ? 'Update' : 'Add'}</button></div>`);
  m.$('form').onsubmit = async () => {
    try {
      const id = await window.lf.provider.add();
      if (S.prov && S.prov.id === id) await setProvider(id);
      m.close(); toast(f.replaces ? 'Updated' : 'Added. Switch it on to use it.'); route(true);
    } catch (e) { m.$('#paE').textContent = e.message; }
  };
}
function removeProvider(p) {
  const m = modal(`<h2>Remove ${esc(p.name)}?</h2><p>This deletes LocalFlix’s copy of the provider file. Downloads and history stay. Save a copy first if you want to keep the file.</p>
    <div class="modal-acts"><button type="button" class="btn btn-glass" data-close>Keep</button><button class="btn btn-danger">Remove</button></div>`);
  m.$('form').onsubmit = async () => {
    try { if (S.prov && S.prov.id === p.id) await setProvider(null); await window.lf.provider.remove(p.id); toast('Removed'); } catch (e) { toast(e.message, 'err'); }
    m.close(); route(true);
  };
}

async function ping(id) {
  reach[id] = { ok: true, text: 'Testing…' };
  const show = () => { if (location.hash.startsWith('#/settings')) route(true); };
  show();
  try { await window.lf.provider.ping(id); reach[id] = { ok: true, text: 'Reachable from this connection' }; } catch (e) { reach[id] = { ok: false, text: `Not reachable. ${e.message}` }; }
  show();
}

const FIELDS = {
  token: ['API Read Access Token', 'password'], key: ['API key', 'password'], username: ['Username', 'text'], password: ['Password', 'password'],
};
const HELP = {
  tmdb: 'Paste the API Read Access Token or the API key from your TMDB account. One of them is enough.',
  opensubtitles: 'The key alone allows 5 downloads a day. With your account you get your own daily limit.',
  subdl: 'Paste the API key from your SubDL account.',
};
function connectDialog(a) {
  const m = modal(`<h2>${esc(a.name)}</h2><p>${esc(HELP[a.id] || '')}</p>
    ${a.fields.map((f) => `<label class="field"><span>${FIELDS[f][0]}${f === 'username' || f === 'password' ? ' (optional)' : ''}</span><input name="${f}" type="${FIELDS[f][1]}" autocomplete="off" spellcheck="false"></label>`).join('')}
    <p class="err" id="cnE" role="alert"></p><div class="modal-acts"><button type="button" class="btn btn-glass" id="cnGet">${icon('external', 16)} Get a key</button><button class="btn btn-primary" id="cnOk">Connect</button></div><button type="button" class="skip" data-close>Cancel</button>`);
  m.$('#cnGet').onclick = () => window.lf.openExternal(a.site);
  m.$('form').onsubmit = async () => {
    const ok = m.$('#cnOk');
    ok.disabled = true; ok.textContent = 'Checking…'; m.$('#cnE').textContent = '';
    try {
      await window.lf.apps.connect(a.id, Object.fromEntries(new FormData(m.$('form'))));
      m.close(); toast(a.id === 'tmdb' ? 'Connected. Updating your artwork.' : `${a.name} connected`); route(true);
    } catch (e) { m.$('#cnE').textContent = e.message; ok.disabled = false; ok.textContent = 'Connect'; }
  };
}
