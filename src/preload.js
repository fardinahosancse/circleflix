const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Strip Electron's "Error invoking remote method 'x': Error:" wrapper so the UI shows the real message.
const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args).catch((e) => {
  throw new Error(String(e.message || e).replace(/^Error invoking remote method '[^']+':\s*(?:\w*Error:\s*)?/, ''));
});
const group = (prefix, names) => Object.fromEntries(names.map((n) => [n, call(`${prefix}:${n}`)]));
const on = (ch) => (fn) => ipcRenderer.on(ch, (_e, data) => fn(data));

contextBridge.exposeInMainWorld('lf', {
  info: call('app:info'),
  ready: call('app:ready'),
  onOpen: on('app:open'),
  pathOf: (file) => webUtils.getPathForFile(file),
  setTheme: call('ui:theme'),
  openSettings: call('ui:settings'),
  onGo: on('app:go'),
  openExternal: call('ui:open'),
  lib: {
    ...group('lib', ['list', 'status', 'addFolder', 'addFiles', 'addPaths', 'remove', 'scan', 'fix', 'setPoster', 'hide', 'unhideAll', 'retryArt', 'reveal', 'pickFile', 'edit', 'duplicates', 'skipFolder', 'unskip', 'check']),
    onUpdate: on('library:update'),
  },
  provider: group('prov', ['list', 'ping', 'active', 'choose', 'add', 'remove', 'save']),
  ...group('api', ['home', 'categories', 'post', 'posts']),
  ftpRoots: call('ftp:roots'),
  ftpList: call('ftp:list'),
  ftpPoster: call('ftp:poster'),
  ftpClean: call('ftp:clean'),
  dl: { ...group('dl', ['list', 'add', 'pause', 'resume', 'remove', 'reveal', 'folder', 'useDefault', 'chooseFolder']), onUpdate: on('downloads:update') },
  player: {
    ...group('player', ['open', 'load', 'set', 'command', 'addSubtitle', 'siblingSubs', 'screenshot', 'preview', 'addAudio', 'syncSubtitle', 'episodeParts', 'stats', 'report', 'window', 'close', 'finished']),
    onMessage: on('player'),
    onClosed: on('player:closed'),
  },
  m3u: group('m3u', ['open', 'save']),
  addons: group('addons', ['list', 'toggle', 'folder']),
  subs: group('subs', ['search', 'use']),
  share: { ...group('share', ['status', 'enable', 'removeDevice']), onUpdate: on('share:update') },
  apps: group('apps', ['list', 'connect', 'disconnect', 'enable']),
  store: group('store', ['get', 'saveProfile', 'useProfile', 'deleteProfile', 'addWatch', 'upsertHistory', 'removeHistory', 'clearHistory', 'toggleList', 'setMarks', 'saveCollection', 'deleteCollection', 'setPrivate', 'setPrefs', 'setSettings']),
});
