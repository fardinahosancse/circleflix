// Services the user connects in Settings with their own key. Keys are encrypted with the Windows account
// (safeStorage), stay in the main process and are never handed to a page.
// A service has { id, name, group, site, description, fields, check(credentials) -> problem, verify(credentials) }.
class Integrations {
  // `vault`: { encrypt(text) -> string, decrypt(string) -> text }
  constructor(store, vault, services) { Object.assign(this, { store, vault, services }); }

  saved() { return this.store.data.integrations; }

  credentials(id) {
    const s = this.saved()[id];
    if (!s) return null;
    try { return JSON.parse(this.vault.decrypt(s.secret)); } catch { return null; } // copied from another computer or account
  }

  list() {
    return this.services.map(({ id, name, group, description, fields, site }) => {
      const c = this.credentials(id);
      return { id, name, group, description, fields, site, connected: Boolean(c), needsKey: Boolean(this.saved()[id] && !c), enabled: Boolean(c && this.saved()[id].enabled), account: (c && c.username) || '' };
    });
  }

  // Services of one group that are switched on.
  active(group) { return this.services.filter((s) => s.group === group && this.saved()[s.id] && this.saved()[s.id].enabled); }

  // Stored only after the service has accepted it.
  async connect(id, input) {
    const s = this.services.find((x) => x.id === id);
    if (!s) throw new Error('Unknown integration');
    const c = {};
    for (const f of s.fields) c[f] = f === 'password' ? String(input[f] || '') : String(input[f] || '').trim();
    const problem = s.check(c);
    if (problem) throw new Error(problem);
    await s.verify(c);
    this.saved()[id] = { enabled: true, secret: this.vault.encrypt(JSON.stringify(c)) };
    this.store.save();
  }
  disconnect(id) { delete this.saved()[id]; this.store.save(); }
  enable(id, on) { if (this.saved()[id]) { this.saved()[id].enabled = Boolean(on); this.store.save(); } }
}

module.exports = { Integrations };
