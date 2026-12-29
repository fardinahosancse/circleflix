// Player add-ons: mpv scripts (.lua, .js) and picture shaders (.glsl, .hook) the user puts into the
// "player-addons" folder. A new file does nothing until it is switched on in Settings.
const fs = require('fs');
const path = require('path');

const SCRIPT = /\.(lua|js)$/i;
const SHADER = /\.(glsl|hook)$/i;

class Addons {
  constructor(dir, settings) { this.dir = dir; this.settings = settings; }

  list() {
    let names = [];
    try { names = fs.readdirSync(this.dir).filter((n) => SCRIPT.test(n) || SHADER.test(n)); } catch { /* no folder yet */ }
    const on = this.settings().addons;
    return names.map((name) => ({ name, kind: SCRIPT.test(name) ? 'script' : 'shader', on: on.includes(name) }));
  }

  // The new list of switched-on names. Names of files that are gone are dropped.
  toggle(name, on) {
    const names = this.list().filter((a) => (a.name === name ? on : a.on)).map((a) => a.name);
    this.settings().addons = names;
    return names;
  }

  files() {
    const pick = (kind) => this.list().filter((a) => a.on && a.kind === kind).map((a) => path.join(this.dir, a.name));
    return { scripts: pick('script'), shaders: pick('shader') };
  }
}

module.exports = { Addons };
