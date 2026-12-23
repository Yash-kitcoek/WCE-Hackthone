// Investigation: linked records, multi-hop entity graph with evidence on every edge, entity resolution.
// Only uses what a reviewer could know at the label clock: never the hidden fraud truth or generator flags.
var FT = window.FT || (window.FT = {});

FT.HUB_DEGREE = 30; // devices and merchants this busy are shown but not expanded
FT.GRAPH_LIMITS = { nodes: 70, edges: 160, hops: 3, perNode: 25 }; // perNode: payments followed from one entity, nearest in time first

FT.buildIndex = function (data) {
  const by = {}; // entity id -> tx indices
  const add = (k, i) => (by[k] = by[k] || []).push(i);
  data.tx.forEach((t, i) => { add(t.from, i); add(t.to, i); add(t.device, i); });
  return by;
};

// Records within +/- windowH hours sharing sender, receiver or device with the case. Each link states why.
FT.linkedRecords = function (data, index, caseIdx, windowH) {
  windowH = windowH || 168;
  const c = data.tx[caseIdx], seen = new Map();
  const keys = [[c.from, 'same sender'], [c.to, 'same receiver'], [c.device, 'same device']];
  keys.forEach(([k, why]) => {
    const list = index[k] || [];
    if (list.length > 400 && k !== c.from) return; // hub guard
    list.forEach((i) => {
      const t = data.tx[i]; if (Math.abs(t.step - c.step) > windowH) return;
      const reasons = [];
      if (t.from === c.from || t.to === c.from) reasons.push(t.from === c.from ? 'same sender' : 'sender received');
      if (t.to === c.to || t.from === c.to) reasons.push(t.to === c.to ? 'same receiver' : 'receiver sent onward');
      if (t.device === c.device) reasons.push('same device');
      if (!seen.has(i)) seen.set(i, reasons.length ? reasons : [why]);
    });
  });
  return [...seen.entries()].map(([i, reasons]) => ({ i, reasons })).sort((a, b) => data.tx[a.i].step - data.tx[b.i].step || a.i - b.i);
};

FT.entityKind = (id) => (/^A\d/.test(id) ? 'account' : id[0] === 'D' ? 'device' : id[0] === 'M' ? 'merchant' : 'other');

// Multi-hop graph around the case, time-bounded. known(i) returns 1 for fraud confirmed by the label clock.
// Each edge carries its reason, direction, count, first/last hour and the payments that prove it.
FT.caseGraph = function (data, index, caseIdx, hops, windowH, known, limits) {
  const L = Object.assign({}, FT.GRAPH_LIMITS, limits), c = data.tx[caseIdx], nodes = new Map(), edges = new Map(), cut = new Set(), kind = FT.entityKind;
  hops = Math.min(hops, L.hops);
  const addNode = (id, depth) => { const deg = (index[id] || []).length; nodes.set(id, { id, kind: kind(id), depth, deg, hub: deg > FT.HUB_DEGREE && kind(id) !== 'account', confirmed: 0 }); };
  const addEdge = (a, b, type, i) => {
    const t = data.tx[i], k = a + '|' + b + '|' + type; let e = edges.get(k);
    if (!e) { if (edges.size >= L.edges) { cut.add('edges'); return; } e = { a, b, type, reason: type === 'paid' ? a + ' paid ' + b : a + ' used device ' + b, ids: new Set(), fraud: 0, first: t.step, last: t.step }; edges.set(k, e); }
    if (e.ids.has(i)) return;
    e.ids.add(i); e.fraud += known(i) === 1 ? 1 : 0; e.first = Math.min(e.first, t.step); e.last = Math.max(e.last, t.step);
  };
  const root = [...new Set([c.from, c.to, c.device])]; root.forEach((id) => addNode(id, 0));
  let frontier = root;
  for (let h = 0; h < hops && frontier.length; h++) {
    const next = [];
    frontier.forEach((id) => {
      const n = nodes.get(id); if (n.hub || n.kind === 'other') return;
      let near = (index[id] || []).filter((i) => Math.abs(data.tx[i].step - c.step) <= windowH);
      if (near.length > L.perNode) { cut.add('payments per entity'); near = near.sort((x, y) => Math.abs(data.tx[x].step - c.step) - Math.abs(data.tx[y].step - c.step) || x - y).slice(0, L.perNode); }
      near.forEach((i) => {
        const t = data.tx[i];
        [t.from, t.to, t.device].forEach((x) => { if (nodes.has(x) || kind(x) === 'other') return; if (nodes.size >= L.nodes) { cut.add('entities'); return; } addNode(x, h + 1); next.push(x); });
        if (nodes.has(t.from) && nodes.has(t.to)) addEdge(t.from, t.to, 'paid', i);
        if (nodes.has(t.from) && nodes.has(t.device)) addEdge(t.from, t.device, 'used', i);
      });
    });
    frontier = next;
  }
  const E = [...edges.values()].map((e) => { const ids = [...e.ids]; return Object.assign(e, { n: ids.length, ids: undefined, evidence: ids.slice(0, 5).map((i) => data.tx[i].id) }); });
  E.forEach((e) => { if (e.type === 'paid' && e.fraud) nodes.get(e.b).confirmed += e.fraud; });
  return { nodes: [...nodes.values()], edges: E, root, truncated: [...cut] };
};

// Shortest paths (BFS) from the case to accounts that already received confirmed fraud
FT.pathsToRisk = function (g, isRisk) {
  const adj = {}; g.edges.forEach((e) => { (adj[e.a] = adj[e.a] || []).push(e.b); (adj[e.b] = adj[e.b] || []).push(e.a); });
  const prev = {}, q = [...g.root]; g.root.forEach((r) => (prev[r] = null)); const found = [];
  while (q.length && found.length < 5) {
    const u = q.shift();
    if (isRisk(u) && !g.root.includes(u)) { const p = []; let x = u; while (x !== null && x !== undefined) { p.unshift(x); x = prev[x]; } found.push(p); }
    (adj[u] || []).forEach((v) => { if (!(v in prev)) { prev[v] = u; q.push(v); } });
  }
  return found;
};

// ---------- entity resolution ----------
FT.jaroWinkler = function (s1, s2) {
  s1 = s1.toLowerCase(); s2 = s2.toLowerCase(); if (s1 === s2) return 1;
  const m = Math.max(0, Math.floor(Math.max(s1.length, s2.length) / 2) - 1), f1 = [], f2 = []; let match = 0;
  for (let i = 0; i < s1.length; i++) for (let j = Math.max(0, i - m); j < Math.min(s2.length, i + m + 1); j++) if (!f2[j] && s1[i] === s2[j]) { f1[i] = f2[j] = true; match++; break; }
  if (!match) return 0; let t = 0, k = 0;
  for (let i = 0; i < s1.length; i++) if (f1[i]) { while (!f2[k]) k++; if (s1[i] !== s2[k]) t++; k++; }
  const jaro = (match / s1.length + match / s2.length + (match - t / 2) / match) / 3; let l = 0;
  while (l < 4 && s1[l] === s2[l]) l++;
  return jaro + l * 0.1 * (1 - jaro);
};
FT.normName = (n) => { const p = n.replace(/[.,]/g, ' ').toLowerCase().split(/\s+/).filter(Boolean); if (n.includes(',')) p.reverse(); return p.join(' '); };
FT.normId = (id) => id.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/B$|N$/, '');

// Hand-set weights. The total is a ranking score, not a calibrated probability, and every pair needs a person to confirm it.
FT.MATCH_WEIGHTS = { name: 4, id: 3, phone: 2.5, dob: 2, email: 1.5 };
FT.compareRecords = function (a, b) {
  const both = (f) => !!a[f] && !!b[f], na = FT.normName(a.name || ''), nb = FT.normName(b.name || '');
  const initials = (x, y) => { const p = x.split(' '), q = y.split(' '); return p.length === q.length && p.every((w, i) => w === q[i] || (w.length === 1 && q[i][0] === w) || (q[i].length === 1 && w[0] === q[i])); };
  // null = missing on one side: it neither helps nor hurts
  const ev = {
    name: na && nb ? Math.max(FT.jaroWinkler(na, nb), initials(na, nb) ? 0.95 : 0) : null, id: both('id') ? (FT.normId(a.id) === FT.normId(b.id) ? 1 : 0) : null,
    phone: both('phone') ? (a.phone === b.phone ? 1 : a.phone.slice(0, 8) === b.phone.slice(0, 8) ? 0.6 : 0) : null,
    email: both('email') ? (a.email === b.email ? 1 : a.email.endsWith(b.email) || b.email.endsWith(a.email) ? 0.7 : 0) : null, dob: both('dob') ? (a.dob === b.dob ? 1 : 0) : null,
  };
  const W = FT.MATCH_WEIGHTS, parts = Object.keys(W).map((f) => ({ field: f, similarity: ev[f], weight: W[f], points: ev[f] === null ? 0 : W[f] * ev[f] }));
  const score = parts.reduce((s, p) => s + p.points, 0), max = Object.values(W).reduce((s, w) => s + w, 0), pick = (ok) => parts.filter(ok).map((p) => p.field);
  return { a, b, ev, parts, score, max, matched: pick((p) => p.similarity !== null && p.similarity >= 0.85), partial: pick((p) => p.similarity !== null && p.similarity >= 0.6 && p.similarity < 0.85), mismatched: pick((p) => p.similarity !== null && p.similarity < 0.6), missing: pick((p) => p.similarity === null), band: score >= 8.2 ? 'strong' : score >= 6.4 ? 'probable' : 'possible' };
};
// Candidate pairs share an ID, a phone prefix, or date of birth plus surname; blocks over 12 records are too common to be useful.
FT.resolveEntities = function (kyc) {
  const blocks = {}, add = (k, r) => (blocks[k] = blocks[k] || []).push(r), pairs = new Map();
  kyc.forEach((r) => { if (r.id) add('id:' + FT.normId(r.id), r); if (r.phone) add('ph:' + r.phone.slice(0, 8), r); if (r.dob && r.name) add('dob:' + r.dob + FT.normName(r.name).split(' ').pop(), r); });
  Object.values(blocks).forEach((b) => { if (b.length < 2 || b.length > 12) return; for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const k = [b[i].id, b[j].id].sort().join('~'); if (!pairs.has(k)) pairs.set(k, [b[i], b[j]]); } });
  return [...pairs.values()].map(([a, b]) => FT.compareRecords(a, b)).filter((m) => m.score > 5.1).sort((x, y) => y.score - x.score);
};
