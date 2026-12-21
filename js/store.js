// Persistence (localStorage): append-only verdict log, proposals, versions, tamper-evident audit chain, roles.
var FT = window.FT || (window.FT = {});

FT.hash = function (str) { // cyrb53: fast non-cryptographic hash, enough to show tampering in a demo
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
};

FT.store = {
  KEY: 'fintrace.v2',
  s: null,
  load() {
    try { this.s = JSON.parse(localStorage.getItem(this.KEY)); } catch (e) { this.s = null; }
    if (!this.s || !this.s.verdicts) this.s = { verdicts: [], proposals: [], versions: [], audit: [], user: null, clockH: null, notes: {}, theme: 'dark' };
    return this.s;
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.s)); } catch (e) { FT.toast && FT.toast('Could not save (storage full or blocked)', 'bad'); } },
  reset() { localStorage.removeItem(this.KEY); this.load(); },
  chain(list, rec) { rec.prev = list.length ? list[list.length - 1].hash : 'GENESIS'; rec.hash = FT.hash(rec.prev + JSON.stringify(Object.assign({}, rec, { hash: undefined }))); list.push(rec); return rec; },
  verify(list) {
    for (let i = 0; i < list.length; i++) {
      const r = list[i], prev = i ? list[i - 1].hash : 'GENESIS';
      if (r.prev !== prev || r.hash !== FT.hash(prev + JSON.stringify(Object.assign({}, r, { hash: undefined })))) return { ok: false, at: i };
    }
    return { ok: true };
  },
  audit(action, detail) { this.chain(this.s.audit, { at: new Date().toISOString(), by: this.s.user ? this.s.user.name : 'system', role: this.s.user ? this.s.user.role : '-', action, detail }); this.save(); },
  addVerdict(caseId, verdict, note, source) {
    const u = this.s.user || { name: 'Simulator', role: 'system' };
    const rec = this.chain(this.s.verdicts, { at: new Date().toISOString(), caseId, verdict, note: note || '', by: u.name, role: u.role, source: source || 'human' });
    if (source !== 'simulated') this.audit('verdict', `${caseId}: ${verdict}`);
    this.save(); return rec;
  },
  latestVerdicts() { const m = {}; this.s.verdicts.forEach((v) => (m[v.caseId] = v)); return m; },
  can(action) {
    const r = this.s.user && this.s.user.role;
    return { verdict: r === 'analyst' || r === 'lead', propose: r === 'analyst' || r === 'lead', approve: r === 'lead' }[action] || false;
  },
};
