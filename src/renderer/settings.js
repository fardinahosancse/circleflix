// Settings: library folders, internet provider, integrations, playback, appearance, about.
import { icon } from './icons.js';
import { esc, toast, modal } from './util.js';
import { S, setProvider, refreshStore, route, loadLibrary } from './app.js';
import { applyTheme } from './profile.js';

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
      ${line('Skip buttons', 'How far a double tap jumps', seg('step', [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']], prefs.step))}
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
  const [apps, provs, shared] = await Promise.all([window.lf.apps.list(), window.lf.provider.list(), window.lf.share.status()]);
  const { settings, prefs } = S.store;
  const lib = S.libStatus;
  const on = (id) => Boolean(S.prov && S.prov.id === id);
  const app = (a) => `<div class="app-card ${a.enabled ? 'on' : ''}">${icon(APP_ICON[a.id] || 'plug', 26)}<div><b>${esc(a.name)}</b><small>${esc(a.description)}</small>
      ${a.connected ? `<small class="state ok">${a.enabled ? 'Connected' : 'Connected, switched off'}${a.account ? ` as ${esc(a.account)}` : ''}</small>` : a.needsKey ? '<small class="state bad">The saved key cannot be read on this computer. Connect again.</small>' : ''}</div>
      ${a.connected ? `<button class="btn btn-glass btn-sm" data-appcon="${a.id}">Change</button><button class="btn btn-glass btn-sm" data-appdis="${a.id}">Disconnect</button>${sw(a.enabled, `data-appon="${a.id}"`, `Use ${a.name}`)}` : `<button class="btn btn-primary btn-sm" data-appcon="${a.id}">Connect</button>`}</div>`;
  view.innerHTML = `<div class="page settings"><div class="page-title"><h1>Settings</h1></div>
    <section class="panel" id="s-library"><h3>Library folders</h3><p class="hint">${lib.files.toLocaleString()} videos. New files in these folders are picked up on their own.</p>
      ${lib.roots.map((r) => `<div class="path-row">${icon('folder', 18)}<span title="${esc(r.path)}">${esc(r.path)}</span>${r.online ? '' : '<small>Not connected</small>'}<button class="ibtn" data-rmroot="${esc(r.path)}" title="Remove from library" aria-label="Remove ${esc(r.path)}">${icon('x', 15)}</button></div>`).join('')}
      <div class="acts-row"><button class="btn btn-primary btn-sm" data-act="addFolder">${icon('folderPlus', 16)} Add folder</button><button class="btn btn-glass btn-sm" data-act="addFiles">${icon('filePlus', 16)} Add files</button>
        ${lib.roots.length ? `<button class="btn btn-glass btn-sm" id="rescan" ${lib.scanning ? 'disabled' : ''}>${icon('refresh', 16)} ${lib.scanning ? 'Scanning…' : 'Scan again'}</button>` : ''}${lib.hidden ? `<button class="btn btn-glass btn-sm" id="unhide">${icon('eyeOff', 16)} Show ${lib.hidden} hidden</button>` : ''}</div></section>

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
      ${line('Skip buttons', 'How far the arrow keys and skip buttons jump', seg('step', [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']], prefs.step))}
      ${line('Decode on the graphics card', 'Smoother 4K and less power. Turn off if the picture has errors.', sw(settings.hwdec, 'data-set="hwdec"', 'Decode on the graphics card'))}</section>

    <section class="panel"><h3>Appearance and storage</h3><p class="hint">Theme is saved per profile</p>
      ${line('Theme', 'The player is always dark', seg('theme-set', [['dark', 'Dark'], ['light', 'Light']], prefs.theme === 'light' ? 'light' : 'dark'))}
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
      else if (b.id === 'unhide') { await window.lf.lib.unhideAll(); await loadLibrary(); again(); }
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
