// Investigation: linked records, multi-hop entity graph, entity resolution, rule-based evidence agents.
var FT = window.FT || (window.FT = {});

FT.HUB_DEGREE = 30; // entities this busy are shown but not expanded (popular merchants, ATMs)
FT.GRAPH_MAX = 70; // keeps the graph readable; UI says when it was truncated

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

// Multi-hop graph around the case (accounts, devices, merchants), time-bounded, with hub guard.
FT.caseGraph = function (data, index, caseIdx, hops, windowH) {
  const c = data.tx[caseIdx], nodes = new Map(), edges = new Map();
  const kind = (id) => (id[0] === 'A' && id[1] !== 'T' ? 'account' : id[0] === 'D' ? 'device' : id[0] === 'M' ? 'merchant' : 'other');
  const addNode = (id, depth) => { if (!nodes.has(id)) nodes.set(id, { id, kind: kind(id), depth, deg: (index[id] || []).length, hub: (index[id] || []).length > FT.HUB_DEGREE && kind(id) !== 'account', fraud: 0, mule: !!(data.accounts[id] && data.accounts[id].mule) }); return nodes.get(id); };
  const addEdge = (a, b, type, t) => { const k = a < b ? a + '|' + b + '|' + type : b + '|' + a + '|' + type; const e = edges.get(k) || { a, b, type, n: 0, fraud: 0, first: t.step }; e.n++; e.fraud += t.fraud; edges.set(k, e); };
  let frontier = [c.from, c.to, c.device]; frontier.forEach((id) => addNode(id, 0));
  for (let h = 0; h < hops; h++) {
    const next = [];
    frontier.forEach((id) => {
      const n = nodes.get(id); if (n.hub || n.kind === 'other') return;
      (index[id] || []).forEach((i) => {
        const t = data.tx[i]; if (Math.abs(t.step - c.step) > windowH || nodes.size >= FT.GRAPH_MAX) return;
        [t.from, t.to, t.device].forEach((x) => { if (!nodes.has(x) && kind(x) !== 'other') { addNode(x, h + 1); next.push(x); } });
        if (kind(t.to) !== 'other') addEdge(t.from, t.to, 'paid', t);
        addEdge(t.from, t.device, 'used', t);
      });
    });
    frontier = next; if (nodes.size >= FT.GRAPH_MAX) break;
  }
  // keep edges whose nodes are present
  const E = [...edges.values()].filter((e) => nodes.has(e.a) && nodes.has(e.b));
  E.forEach((e) => { if (e.fraud) { nodes.get(e.a).fraud += e.fraud; nodes.get(e.b).fraud += e.fraud; } });
  return { nodes: [...nodes.values()], edges: E, root: [c.from, c.to, c.device] };
};

// Shortest path (BFS) from root set to any mule / known-fraud entity within the graph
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

// Score candidate pairs (blocked by id/phone/dob/surname); returns probability-like confidence + evidence
FT.resolveEntities = function (kyc) {
  const blocks = {}, add = (k, r) => (blocks[k] = blocks[k] || []).push(r);
  kyc.forEach((r) => { add('id:' + FT.normId(r.id), r); add('ph:' + r.phone.slice(0, 8), r); add('dob:' + r.dob + FT.normName(r.name).split(' ').pop(), r); });
  const pairs = new Map();
  Object.values(blocks).forEach((b) => { if (b.length < 2 || b.length > 12) return; for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const k = [b[i].id, b[j].id].sort().join('~'); if (!pairs.has(k) && b[i] !== b[j]) pairs.set(k, [b[i], b[j]]); } });
  const out = [];
  pairs.forEach(([a, b]) => {
    const na = FT.normName(a.name), nb = FT.normName(b.name);
    const initials = (x, y) => { const p = x.split(' '), q = y.split(' '); return p.length === q.length && p.every((w, i) => w === q[i] || (w.length === 1 && q[i][0] === w) || (q[i].length === 1 && w[0] === q[i])); };
    const ev = { name: Math.max(FT.jaroWinkler(na, nb), initials(na, nb) ? 0.95 : 0), id: FT.normId(a.id) === FT.normId(b.id) ? 1 : 0, phone: a.phone === b.phone ? 1 : a.phone.slice(0, 8) === b.phone.slice(0, 8) ? 0.6 : 0, email: a.email === b.email ? 1 : a.email.endsWith(b.email) || b.email.endsWith(a.email) ? 0.7 : 0, dob: a.dob === b.dob ? 1 : 0 };
    // weighted log-odds (Fellegi-Sunter style, hand-set weights)
    const z = -6 + 4 * ev.name + 3 * ev.id + 2.5 * ev.phone + 1.5 * ev.email + 2 * ev.dob;
    const p = FT.sigmoid(z);
    if (p > 0.3) out.push({ a, b, p, ev, band: p > 0.9 ? 'match' : p > 0.6 ? 'probable' : 'possible' });
  });
  return out.sort((x, y) => y.p - x.p);
};

// ---------- rule-based evidence agents (no LLM; deterministic, auditable) ----------
FT.runAgents = function (ctx) {
  const { t, score, band, reasons, linked, graph, paths, driftNote, money } = ctx;
  const mules = graph.nodes.filter((n) => n.mule && !graph.root.includes(n.id)).length;
  const sharedDev = graph.nodes.find((n) => n.id === t.device);
  const linkedFraud = linked.filter((l) => ctx.labelKnown(l.i) === 1).length;
  const steps = [
    { agent: 'Triage agent', out: `Score ${(score * 100).toFixed(1)} → ${band} band. Top drivers: ${reasons.slice(0, 3).map((r) => r.label).join('; ') || 'none'}.` },
    { agent: 'Link agent', out: `${linked.length} records within ±7 days share the sender, receiver or device. ${graph.nodes.length} entities within ${ctx.hops} hops; ${mules} flagged as synthetic mule accounts; device ${t.device} has ${sharedDev ? sharedDev.deg : 0} transactions on record.` },
    { agent: 'Label agent', out: linkedFraud ? `${linkedFraud} linked record(s) already carry a matured fraud label.` : 'No linked record carries a matured fraud label yet (labels may still be delayed).' },
    { agent: 'Path agent', out: paths.length ? `Shortest path to a risk entity: ${paths[0].join(' → ')}.` : 'No path to a known risk entity inside the explored graph.' },
    { agent: 'Drift agent', out: driftNote },
  ];
  const strength = (band === 'High') + (mules > 0) + (linkedFraud > 0) + (paths.length > 0);
  const rec = strength >= 3 ? 'Evidence is consistent with a coordinated pattern. Suggest a human reviewer prioritise this case.' : strength >= 2 ? 'Mixed evidence. Suggest review with attention to the linked records.' : 'Weak linking evidence. Could be legitimate (new phone, family device, one-off payment). Review before any action.';
  steps.push({ agent: 'Policy agent', out: rec + ' This is a recommendation only; the decision belongs to the reviewer.' });
  const summary = `${t.id}: ${t.type} of ${money(t.amount)} from ${t.from} to ${t.to} on ${ctx.when(t)} using device ${t.device}. ${steps[0].out} ${steps[1].out} ${steps[3].out} ${rec}`;
  return { steps, summary };
};
