// Model change control. A candidate moves one step at a time and never becomes active without a second person.
//   proposed -> evaluated -> awaiting approval -> approved -> promoted
//                                             \-> rejected
// Demo control only: names and roles live in the browser. Real enforcement belongs on a trusted server.
var FT = window.FT || (window.FT = {});

FT.gov = {
  NEXT: { proposed: ['evaluated'], evaluated: ['awaiting approval'], 'awaiting approval': ['approved', 'rejected'], approved: ['promoted'], rejected: [], promoted: [] },
  same: (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase(),
  open: (p) => p.status === 'awaiting approval' || p.status === 'approved',
  move(p, to, user, note) {
    if (!(FT.gov.NEXT[p.status] || []).includes(to)) throw new Error(`A proposal that is ${p.status} cannot become ${to}.`);
    if (['approved', 'rejected', 'promoted'].includes(to)) {
      if (!user || user.role !== 'lead') throw new Error('Only a risk lead can decide on a model change.');
      if (FT.gov.same(p.by, user.name)) throw new Error('Four-eyes rule: you cannot decide on your own proposal. Sign in as a different risk lead.');
    }
    p.status = to; p.history.push({ status: to, at: new Date().toISOString(), by: user ? user.name : 'system', note: note || '' });
    return p;
  },
  // candidate: { model, medium, high, rationale, meta? }   evaluation: the numbers the approver will see
  propose(state, candidate, evaluation, user) {
    if (!user || !['analyst', 'lead'].includes(user.role)) throw new Error('Sign in as an analyst or risk lead to propose a change.');
    if (!Number.isFinite(candidate.medium) || !Number.isFinite(candidate.high) || candidate.medium > candidate.high) throw new Error('The Medium threshold must not be above High.');
    if (String(candidate.rationale || '').trim().length < 15) throw new Error('Rationale needs 15+ characters.');
    if (!evaluation) throw new Error('A candidate must be evaluated before it is submitted.');
    const at = new Date().toISOString(), p = Object.assign({}, candidate, { id: state.proposals.length + 1, by: user.name, at, status: 'proposed', evaluation, history: [{ status: 'proposed', at, by: user.name, note: '' }] });
    FT.gov.move(p, 'evaluated'); FT.gov.move(p, 'awaiting approval');
    state.proposals.push(p); return p;
  },
  activate(state, v) {
    state.versions.forEach((x) => { if (x.active) { x.active = false; x.status = 'retired'; } });
    const nv = Object.assign(v, { v: Math.max(0, ...state.versions.map((x) => x.v)) + 1, active: true }); state.versions.push(nv); return nv;
  },
  promote(state, id, user) {
    const p = state.proposals.find((x) => x.id === id); if (!p) throw new Error('Proposal not found.');
    const approver = (p.history.find((h) => h.status === 'approved') || {}).by; FT.gov.move(p, 'promoted', user);
    const nv = FT.gov.activate(state, { model: p.model, medium: p.medium, high: p.high, status: 'champion', proposedBy: p.by, approvedBy: approver, rationale: p.rationale, meta: p.meta || null });
    p.version = nv.v; return nv;
  },
  // Restores an earlier version as a new one, so history is never rewritten
  rollback(state, versionNo, user) {
    if (!user || user.role !== 'lead') throw new Error('Only a risk lead can roll back.');
    const x = state.versions.find((v) => v.v === versionNo); if (!x) throw new Error('Version not found.'); if (x.active) throw new Error('That version is already active.');
    return FT.gov.activate(state, { model: x.model, medium: x.medium, high: x.high, status: 'champion', proposedBy: user.name, approvedBy: user.name, rationale: 'Rollback to v' + x.v, meta: x.meta || null, restores: x.v });
  },
};
