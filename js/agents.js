// Five fixed-rule steps that prepare a case for a person. No language model is involved and nothing here decides.
var FT = window.FT || (window.FT = {});

// ctx supplies functions, so each step reads live results. A failed step is reported; steps that need it are skipped.
FT.runAgents = function (ctx) {
  const out = {}, trace = [];
  const step = (key, agent, input, needs, done, fn) => {
    const r = { order: trace.length + 1, key, agent, input, at: new Date().toISOString(), status: 'done', done, summary: '', evidence: [], error: null }, miss = needs.find((n) => !out[n]);
    if (miss) { r.status = 'skipped'; r.error = 'Needs the ' + miss + ' step, which did not finish.'; }
    else { try { const v = fn(); out[key] = v; r.summary = v.summary; r.evidence = v.evidence || []; } catch (e) { r.status = 'failed'; r.error = String((e && e.message) || e); } }
    trace.push(r);
  };
  const t = ctx.t;
  step('triage', 'Triage', `Payment ${t.id} and its model output`, [], 'Detection complete', () => {
    const d = ctx.detection(); return Object.assign(d, { summary: `${d.band} priority, score ${(d.score * 100).toFixed(1)} from ${d.model}.`, evidence: d.reasons.slice(0, 3) });
  });
  step('linking', 'Entity linking', `Accounts and devices around ${t.id}`, ['triage'], 'Entity links found', () => {
    const l = ctx.links(); return Object.assign(l, { summary: `${l.records} related payments and ${l.entities} entities within ${l.hops} hop(s). ${l.identities.length} possible duplicate identity record(s) for the sender.${l.truncated.length ? ' The graph was cut at its limits (' + l.truncated.join(', ') + ').' : ''}`, evidence: l.identities.concat(l.paths) });
  });
  step('evidence', 'Evidence', 'Related payments in time order', ['linking'], 'Evidence generated', () => {
    const e = ctx.evidence(), miss = []; if (e.pending) miss.push(`${e.pending} related label(s) have not arrived yet`); if (!out.linking.paths.length) miss.push('no path to an account with confirmed fraud');
    return Object.assign(e, { missing: miss, summary: `${e.before} related payment(s) before and ${e.after} after. ${e.confirmed} already confirmed as fraud.${miss.length ? ' Missing: ' + miss.join('; ') + '.' : ''}`, evidence: e.key });
  });
  step('drift', 'Drift', 'Validation window against the test window', [], 'Drift assessed', () => { const d = ctx.drift(); return { summary: d.headline + '. ' + d.action, evidence: d.evidence, status: d.status }; });
  step('governance', 'Governance', 'Verdict, label and open proposals', [], 'Governance checked', () => { const g = ctx.governance(); return { summary: `Case is ${g.status.toLowerCase()}. ${g.label} ${g.open ? g.open + ' model proposal(s) await a risk lead.' : 'No model change is waiting.'}`, evidence: g.rules }; });
  const ok = trace.every((r) => r.status === 'done');
  let advice = 'Not enough steps finished to suggest a priority.';
  if (out.triage && out.linking && out.evidence) {
    const signs = (out.triage.band === 'High') + (out.evidence.confirmed > 0) + (out.linking.paths.length > 0);
    advice = signs >= 2 ? 'Several signs point the same way. Suggest reviewing this case first.' : signs === 1 ? 'The evidence is mixed. Suggest a normal review with a look at the linked payments.' : 'Little supporting evidence. A new phone, a family device or a one-off payment could explain it.';
  }
  return { trace, ok, advice: advice + ' The decision belongs to the reviewer.', results: out };
};
