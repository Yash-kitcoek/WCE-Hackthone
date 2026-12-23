// Persistence (localStorage): append-only verdict log, proposals, versions, tamper-evident audit chain, roles.
var FT = window.FT || (window.FT = {});

FT.hash = function (str) { // cyrb53: fast non-cryptographic hash, enough to show tampering in a demo
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
};

FT.emptyState = () => ({ verdicts: [], proposals: [], versions: [], audit: [], driftLog: [], lowSample: [], er: {}, user: null, clockH: null, theme: 'dark' });
// Keeps only the parts of a stored state that have the expected shape. Returns { state, dropped: [names] }.
FT.cleanState = function (raw) {
  const st = FT.emptyState(), dropped = [], obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), str = (v) => typeof v === 'string', num = Number.isFinite;
  if (!obj(raw)) return { state: st, dropped: ['everything'] };
  const list = (k, ok) => { if (raw[k] === undefined) return; if (Array.isArray(raw[k]) && raw[k].every((x) => obj(x) && ok(x))) st[k] = raw[k]; else dropped.push(k); };
  const thresholds = (x) => str(x.model) && num(x.medium) && num(x.high);
  list('verdicts', (x) => str(x.caseId) && str(x.at) && str(x.hash) && ['suspicious', 'legit', 'review'].includes(x.verdict));
  list('audit', (x) => str(x.action) && str(x.at) && str(x.hash));
  list('proposals', (x) => num(x.id) && str(x.by) && str(x.status) && Array.isArray(x.history) && thresholds(x));
  list('versions', (x) => num(x.v) && thresholds(x));
  list('driftLog', (x) => str(x.at) && str(x.a) && str(x.b) && num(x.psi));
  if (st.versions.length && st.versions.filter((v) => v.active === true).length !== 1) { st.versions = []; dropped.push('versions'); }
  if (Array.isArray(raw.lowSample) && raw.lowSample.every(str)) st.lowSample = raw.lowSample;
  if (obj(raw.er)) st.er = raw.er;
  if (obj(raw.user) && str(raw.user.name) && ['analyst', 'lead', 'viewer'].includes(raw.user.role)) st.user = { name: raw.user.name, role: raw.user.role };
  if (num(raw.clockH)) st.clockH = raw.clockH;
  if (raw.theme === 'light') st.theme = 'light';
  return { state: st, dropped };
};

FT.store = {
  KEY: 'drishti.v2',
  s: null,
  problem: null, // set when saved data could not be read in full; the UI shows it once
  // Unreadable data is copied to <KEY>.corrupt before a clean state replaces it.
  load() {
    this.problem = null; let text = null;
    try { text = localStorage.getItem(this.KEY); } catch (e) { this.problem = 'This browser blocks local storage, so decisions will be lost on reload.'; }
    if (text === null) { this.s = FT.emptyState(); return this.s; }
    let raw; try { raw = JSON.parse(text); } catch (e) { raw = null; }
    const r = FT.cleanState(raw); this.s = r.state;
    if (r.dropped.length) { this.problem = 'Saved data was damaged (' + r.dropped.join(', ') + '). A copy was kept and the damaged part was reset.'; try { localStorage.setItem(this.KEY + '.corrupt', text); } catch (e) { /* storage full: nothing more to do */ } }
    return this.s;
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.s)); return true; } catch (e) { if (FT.toast) FT.toast('Could not save: browser storage is full or blocked. Export your logs before closing this tab.', 'bad'); return false; } },
  // Clears this scenario's decisions only; the signed-in demo user and theme stay.
  reset() { const keep = this.s || {}; localStorage.removeItem(this.KEY); this.s = Object.assign(FT.emptyState(), { user: keep.user || null, theme: keep.theme || 'dark' }); this.save(); return this.s; },
  chain(list, rec) { rec.prev = list.length ? list[list.length - 1].hash : 'GENESIS'; rec.hash = FT.hash(rec.prev + JSON.stringify(Object.assign({}, rec, { hash: undefined }))); list.push(rec); return rec; },
  verify(list) {
    for (let i = 0; i < list.length; i++) {
      const r = list[i], prev = i ? list[i - 1].hash : 'GENESIS';
      if (r.prev !== prev || r.hash !== FT.hash(prev + JSON.stringify(Object.assign({}, r, { hash: undefined })))) return { ok: false, at: i };
    }
    return { ok: true };
  },
  audit(action, detail, data) { this.chain(this.s.audit, { at: new Date().toISOString(), by: this.s.user ? this.s.user.name : 'system', role: this.s.user ? this.s.user.role : '-', action, detail, data: data || null }); this.save(); },
  addVerdict(caseId, verdict, note, source, modelVersion) {
    const u = this.s.user || { name: 'Simulator', role: 'system' };
    const rec = this.chain(this.s.verdicts, { at: new Date().toISOString(), caseId, verdict, note: note || '', by: u.name, role: u.role, source: source || 'human', modelVersion: modelVersion == null ? null : modelVersion });
    if (source !== 'simulated') this.audit('verdict', `${caseId}: ${verdict}`);
    this.save(); return rec;
  },
  latestVerdicts() { const m = {}; this.s.verdicts.forEach((v) => (m[v.caseId] = v)); return m; },
  can(action) {
    const r = this.s.user && this.s.user.role;
    return { verdict: r === 'analyst' || r === 'lead', propose: r === 'analyst' || r === 'lead', approve: r === 'lead' }[action] || false;
  },
};
