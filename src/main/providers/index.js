// Local internet providers. Each one is a JSON file that maps a server to LocalFlix (docs/PROVIDERS.md).
// CircleFlix ships with the app; files the user adds are kept in <user data>/providers.
// LocalFlix works fully offline; at most one provider is switched on at a time.
const fs = require('fs');
const path = require('path');
const { parse } = require('./format');
const createProvider = require('./provider');

const BUILT_IN = path.join(__dirname, 'circleflix.json');

let dir = null;
let all = new Map(); // id -> { source, file, provider } or { file, error }
let activeId = null;

const isBuiltIn = (id) => id === 'circleflix';

function read(file, builtIn) {
  const source = fs.readFileSync(file, 'utf8');
  const def = parse(source);
  const old = all.get(def.id);
  return [def.id, old && old.source === source ? old : { source, file, provider: createProvider(def, { builtIn }) }];
}

// Read again whenever the list is shown, so edits made in a text editor are picked up.
function load() {
  const next = new Map([read(BUILT_IN, true)]);
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /\.json$/i.test(f)).sort(); } catch { /* none added yet */ }
  for (const f of files) {
    const file = path.join(dir, f);
    const id = path.basename(f, path.extname(f));
    try {
      const [real, entry] = read(file, false);
      if (real !== id) throw new Error(`Provider file: "id" is "${real}", so the file must be named ${real}.json`);
      if (isBuiltIn(real)) throw new Error('Provider file: the id "circleflix" is taken by the built-in provider');
      next.set(id, entry);
    } catch (e) { if (!next.has(id)) next.set(id, { file, error: e.message }); }
  }
  all = next;
}
const known = (id) => { const e = all.get(id); if (!e) throw new Error('Unknown provider'); return e; };
const active = () => (all.get(activeId) || {}).provider || null;

module.exports = {
  init(userData) { dir = path.join(userData, 'providers'); load(); },
  use(id) { activeId = id || null; },
  active,
  require() {
    if (!active()) throw new Error('No internet provider is turned on. You can turn one on in Settings.');
    return active();
  },
  has: (id) => Boolean((all.get(id) || {}).provider),
  async ping(id) { const e = known(id); if (e.error) throw new Error(e.error); await e.provider.ping(); },
  list() {
    load();
    return [...all].map(([id, { provider: p, error }]) => (p ? { id, name: p.name, description: p.description, hosts: p.hosts, builtIn: p.builtIn } : { id, name: `${id}.json`, description: '', hosts: [], builtIn: false, error }));
  },

  // Check a file before it is added, for the question "Add this provider?".
  check(source) {
    const def = parse(source);
    if (isBuiltIn(def.id)) throw new Error('Provider file: the id "circleflix" is taken by the built-in provider. Choose another "id".');
    const p = createProvider(def);
    return { id: p.id, name: p.name, description: p.description, hosts: p.hosts, replaces: all.has(p.id) };
  },
  add(source) {
    const { id } = this.check(source);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id}.json`);
    fs.writeFileSync(`${file}.tmp`, source);
    fs.renameSync(`${file}.tmp`, file);
    load();
    return id;
  },
  remove(id) {
    if (isBuiltIn(id)) throw new Error('The built-in provider cannot be removed');
    fs.rmSync(known(id).file, { force: true });
    if (activeId === id) activeId = null;
    load();
  },
  source: (id) => fs.readFileSync(known(id).file || BUILT_IN, 'utf8'),
};
