// Drishti UI: hash router + views. All state lives in memory (pipeline) and localStorage (decisions).
(function () {
  const S = FT.store, C = FT.CONFIG, M = FT.metrics, D = FT.drift, ch = FT.chart;
  const $ = (s) => document.querySelector(s), view = $('#view');
  const esc = ch.esc, pct = (v, d) => (v * 100).toFixed(d == null ? 1 : d) + '%';
  const money = (v) => '₹' + Math.round(v).toLocaleString('en-IN');
  const dayDate = (d) => new Date(C.startDate + d * 864e5).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  const when = (t) => dayDate(t.day) + ' ' + String(t.hour).padStart(2, '0') + ':00';
  let P, custByAcct = {}, fbCache = {};
  const st = { band: 'all', type: 'all', status: 'all', awin: 'test', page: 0, hops: 2, win: 168, find: '', mon: { feat: 'amount' }, cfg: null, cmp: null, lab: null, labModel: null, fbRes: null, tab: 'compare', erBand: 'all', pick: null, verdictSel: null };

  FT.toast = (msg, kind) => { const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.innerHTML = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3800); };

  // ---------- model / version helpers ----------
  const clock = () => (S.s.clockH == null ? C.days * 24 : S.s.clockH);
  const known = (i) => (P.data.tx[i].labelAt <= clock() ? P.y[i] : null);
  const active = () => S.s.versions.find((v) => v.active);
  function verdictsUpTo(iso) { const m = {}; S.s.verdicts.forEach((v) => { if (!iso || v.at <= iso) m[v.caseId] = v; }); return m; }
  function modelOf(v) {
    if (v.model !== 'fb') return { model: P.models[v.model], scores: P.scores[v.model] };
    const k = v.meta.cutDay + '|' + v.meta.labelsAt; // same cut and same verdict snapshot always rebuild the same model
    if (!fbCache[k]) { const r = FT.trainChallenger(P, v.meta.cutDay, verdictsUpTo(v.meta.labelsAt)); fbCache[k] = { model: r.model, scores: r.scores }; }
    return fbCache[k];
  }
  const modelName = (k) => ({ lr: 'Logistic regression', boost: 'Boosted stumps', rules: 'Transparent rules', fb: 'Boosted stumps, retrained on feedback' }[k] || k);
  function initVersions() {
    if (S.s.versions.length) return;
    const base = (v, model, extra) => Object.assign({ v, model, medium: P.th[model].medium, high: P.th[model].high, proposedBy: 'system', approvedBy: '-', meta: { trainDays: [1, C.trainEnd], calibDays: [C.trainEnd + 1, C.valEnd], cutDay: C.valEnd } }, extra);
    S.s.versions = [base(1, 'lr', { status: 'baseline', active: false, rationale: 'Baseline logistic regression' }), base(2, P.champ, { status: 'champion', active: true, approvedBy: 'Initial offline selection', rationale: 'Best validation PR-AUC; thresholds fixed on validation' })];
    S.audit('init', `Version 2 (${modelName(P.champ)}) selected as the first champion`, { model: P.champ, trainDays: [1, C.trainEnd], calibDays: [C.trainEnd + 1, C.valEnd] });
  }
  const changeDay = () => (FT.CUSTOM ? C.valEnd : P.data.scenario.changeDay);
  const scenarioName = () => (FT.CUSTOM ? 'Uploaded file' : FT.SCENARIOS[P.data.scenario.id].name);
  // What the simulator was told to change, in words. Shown wherever a chart needs that context.
  function scenarioNote() {
    if (FT.CUSTOM) return `Uploaded file <b>${esc(FT.CUSTOM.name)}</b>. PaySim has no devices or KYC data, so one device per account is synthesised. Label delays are simulated.`;
    const c = P.data.scenario, d = c.changeDay + 1;
    return { seasonal: `From day ${d} customers pay more often and spend more. Fraud does not change.`, emerging: `From day ${d} night-time account drains give way to daytime scam payments into a few collection accounts. Customer behaviour does not change.`, combined: `From day ${d} customers pay more often and spend more, and at the same time night-time account drains give way to daytime scam payments into a few collection accounts.` }[c.id];
  }
  function monitorWith(w) { const v = active(); return FT.monitor.compare({ tx: P.data.tx, X: P.X, y: P.y, scores: modelOf(v).scores, medium: v.medium, known, trainEnd: v.meta.trainDays[1] }, w); }
  const defWin = () => ({ a0: C.trainEnd, a1: C.valEnd, b0: C.valEnd, b1: C.days });
  function alerts(win) {
    const v = active(), s = modelOf(v).scores, out = [];
    (win === 'both' ? P.split.val.concat(P.split.test) : P.split[win || 'test']).forEach((i) => { if (s[i] >= v.medium) out.push({ i, score: s[i], band: s[i] >= v.high ? 'High' : 'Medium' }); });
    return out.sort((a, b) => b.score - a.score);
  }
  const bandOf = (score, v) => (score >= v.high ? 'High' : score >= v.medium ? 'Medium' : 'Low');
  const bandChip = (b) => `<span class="chip ${b === 'High' ? 'bad' : b === 'Medium' ? 'warn' : ''}">${b}</span>`;
  const vChip = (v) => (!v ? '<span class="mute small">—</span>' : `<span class="chip ${v.verdict === 'suspicious' ? 'bad' : v.verdict === 'legit' ? 'ok' : 'warn'}">${{ suspicious: 'Suspicious', legit: 'Likely legitimate', review: 'Needs review' }[v.verdict]}</span>`);
  const caseStatus = (v) => (!v ? 'Unreviewed' : v.verdict === 'review' ? 'Under review' : 'Reviewed');
  const labelChip = (i) => { const k = known(i); return k === null ? '<span class="chip" title="Label not matured yet (delayed feedback)">pending</span>' : k ? '<span class="chip bad">fraud</span>' : '<span class="chip ok">legit</span>'; };

  function reasonText(f, x, t) {
    const n = (v) => Math.round(Math.expm1(v));
    return [
      `Amount ${money(t.amount)}`, `Moves ${pct(Math.min(1, x[1]), 0)} of the balance`, `Drains ${pct(Math.min(1, x[1]), 0)} of the balance`, 'Transfer to another account', 'Cash-out',
      `New device ${esc(t.device)} for this sender`, `Device used by ${n(x[6])} other account(s) this week`, 'First payment to this receiver',
      `Receiver got money from ${n(x[8])} other sender(s) in 24h`, `${n(x[9])} payment(s) by the sender in the last 24h`, `Night-time payment (${String(t.hour).padStart(2, '0')}:00)`,
      `Amount ${x[11] >= 0 ? '×' + Math.exp(x[11]).toFixed(1) + ' above' : 'below'} the sender's usual`, 'Customer has high KYC risk',
      `Amount is ${x[13].toFixed(1)}× the money the sender received in the last 24h`, `${n(x[14])} different sender(s) paid this receiver in the last 72h`,
      `Receiver first seen ${n(x[15])} day(s) ago`, `${n(x[16])} other new receiver(s) paid by the sender in the last 6h`,
    ][f];
  }
  function reasons(i, model) {
    const x = P.X[i], t = P.data.tx[i];
    return model.explain(x).filter((r) => r.c > 0.05).sort((a, b) => b.c - a.c).slice(0, 5).map((r) => ({ label: reasonText(r.f, x, t), c: r.c, f: r.f }));
  }

  // ---------- layout ----------
  function header(title, lead, extra) { return `<div class="row"><h1>${title}</h1><span class="sp"></span>${extra || ''}</div><p class="lead">${lead}</p>`; }
  function kpi(icon, color, val, label, sub) { return `<div class="card kpi"><div class="ki" style="background:${color}">${icon}</div><div><b>${val}</b><span>${label}</span><small>${sub || ''}</small></div></div>`; }
  function setUserBtn() { const u = S.s.user; $('#userBtn').textContent = u ? `${u.name} · ${{ analyst: 'Analyst', lead: 'Risk lead', viewer: 'Viewer' }[u.role]}` : 'Sign in (demo)'; }

  function uploadCard() {
    return `<div class="card" style="margin-top:14px"><h3>Use real data <span class="chip">${FT.CUSTOM ? 'loaded: ' + esc(FT.CUSTOM.name) : 'PaySim CSV'}</span></h3>
      <p class="small">Drop in a CSV in the public <b>PaySim</b> format (columns step, type, amount, nameOrig, oldbalanceOrg, nameDest, isFraud). It is parsed in your browser (nothing is uploaded anywhere) and the whole pipeline (features, 3 models, thresholds, alerts, drift, feedback) reruns on it. Up to 150,000 rows; devices, KYC and label delays are synthesised because PaySim lacks them.</p>
      <div class="row"><label class="btn pri" style="cursor:pointer">⇪ Choose CSV<input type="file" accept=".csv,text/csv" data-act="csvload" hidden></label>${FT.CUSTOM ? '<button class="btn" data-act="backdemo">↺ Back to the synthetic demo</button>' : ''}<span class="small mute" id="csvmsg" role="status"></span></div><div class="small" id="csverr" role="alert">${FT.CUSTOM && FT.CUSTOM.errors.length ? `<b>${FT.CUSTOM.skipped} row(s) skipped.</b> ` + FT.CUSTOM.errors.slice(0, 5).map((e) => `Line ${e.line}, ${esc(e.field)}: ${esc(e.why)}`).join('; ') : ''}</div></div>`;
  }

  // ---------- OVERVIEW ----------
  function dailyStats() {
    const v = active(), s = modelOf(v).scores, days = [];
    for (let d = 0; d < C.days; d++) days.push({ n: 0, al: 0, fr: 0, mat: 0, amt: 0 });
    P.data.tx.forEach((t, i) => { const r = days[t.day]; r.n++; r.amt += Math.log1p(t.amount); if (s[i] >= v.medium) r.al++; const k = known(i); if (k !== null) { r.mat++; r.fr += k; } });
    return days;
  }
  function vOverview() {
    const A = alerts(), v = active(), sc = modelOf(v).scores, hi = A.filter((a) => a.band === 'High').length;
    const fraudKnown = P.data.tx.reduce((a, t, i) => a + (known(i) === 1 ? 1 : 0), 0);
    const mon = monitorWith(defWin()), days = dailyStats(), lv = S.latestVerdicts(), log = S.s.audit.slice(-5).reverse();
    const testPR = M.prAuc(sc, P.y, P.split.test), base = P.evals.lr.test.base;
    return header('Overview', 'Where this month stands: payments, alerts, detector health and recent decisions. All worked out in your browser.', `<span class="chip info">${FT.CUSTOM ? 'Uploaded file' : 'Synthetic data'}</span>`) +
      `<div class="banner ${mon.error ? 'warn' : mon.level}"><b>Monitoring: ${esc(mon.error || mon.headline)}</b>${mon.error ? '' : esc(mon.summary)} <a href="#/monitor">Open monitor →</a></div>
      <div class="grid g4">
        ${kpi('⇅', '#1d4ed8', P.data.tx.length.toLocaleString('en-IN'), 'Transactions scored', `${C.days} days · ${P.data.customers.length} customers`)}
        ${kpi('⚑', '#c2410c', A.length, 'Live alerts (test window)', `${hi} high, ${A.length - hi} medium · ${pct(A.length / P.split.test.length, 2)} of payments`)}
        ${kpi('◔', '#0e7490', testPR.toFixed(3), `PR-AUC, test · v#${v.v}`, `No-skill = ${pct(base, 2)} · ${modelName(v.model)}`)}
        ${kpi('✓', '#047857', Object.keys(lv).length, 'Cases with a verdict', `${Object.values(lv).filter((x) => x.verdict === 'review').length} still under review · ${fraudKnown} confirmed fraud labels`)}
      </div>
      <div class="grid g4" style="margin-top:14px">
        ${[['Detect', 'Score every payment', 'Alerts sorted by risk, each with its reasons.', 'detect'], ['Connect', 'Follow the money', 'Open the top alert, its timeline and its graph.', 'case'], ['Monitor', 'Notice when things shift', 'Did payments change, or did the detector get worse?', 'monitor'], ['Feedback', 'Let people correct it', 'Verdicts, retraining, and changes that need a second person.', 'feedback']].map(([n, h, p, r]) => `<a class="card" href="#/${r}" style="color:inherit;text-decoration:none"><div class="loop"><div><div class="n">${n}</div><h3>${h}</h3><div class="mute small">${p}</div></div></div></a>`).join('')}
      </div>
      <div class="card" style="margin-top:14px"><h3>Daily volume, alert rate and matured fraud rate <span class="chip">active v#${v.v}</span></h3>
        ${ch.combo({ labels: days.map((_, d) => 'D' + (d + 1)), bars: [{ name: 'Transactions', values: days.map((d) => d.n), color: '#b58aa8' }], lines: [{ name: 'Alert rate', values: days.map((d) => d.al / d.n), color: '#d9822b' }, { name: 'Matured fraud rate', values: days.map((d) => (d.mat ? d.fr / d.mat : 0)), color: '#f87171', dash: 1 }], bands: [{ from: 0, to: C.trainEnd, label: 'train', color: '#64748b' }, { from: C.trainEnd, to: C.valEnd, label: 'validation', color: '#b58aa8' }, { from: C.valEnd, to: C.days, label: 'test (live)', color: '#d9822b' }], fmtR: (z) => pct(z, 1) })}
        <p class="small mute">${scenarioNote()} The newest fraud labels have not arrived yet, so the dashed line drops at the end. That is missing data, not less fraud.</p>
      </div>
      <div class="grid g3" style="margin-top:14px">
        <div class="card"><h3>Active detector <span class="chip ok">v#${v.v} ${v.status}</span></h3><table>
          <tr><td class="mute">Model</td><td><b>${modelName(v.model)}</b></td></tr><tr><td class="mute">Medium at</td><td class="mono">${v.medium.toFixed(4)}</td></tr><tr><td class="mute">High at</td><td class="mono">${v.high.toFixed(4)}</td></tr><tr><td class="mute">Approved by</td><td>${esc(v.approvedBy)}</td></tr></table></div>
        <div class="card"><h3>Time-aware split</h3><table>
          ${['train', 'val', 'test'].map((w) => { const ix = P.split[w]; return !ix.length ? '' : `<tr><td><b>${{ train: 'Train', val: 'Validation', test: 'Test' }[w]}</b><div class="small mute">days ${P.data.tx[ix[0]].day + 1}-${P.data.tx[ix[ix.length - 1]].day + 1}</div></td><td>${ix.length.toLocaleString()} txns<div class="small mute">${ix.reduce((a, i) => a + P.y[i], 0)} fraud</div></td></tr>`; }).join('')}
        </table><p class="small mute">Past-only features. Thresholds frozen on validation. Post-transaction balances never used.</p></div>
        <div class="card"><h3>Keep in mind</h3><ul class="tight small">
          <li>The payments are simulated, so real results would differ.</li><li>Scores and links tell you where to look. People decide what it means.</li><li>The model stays as it is until two people agree to change it.</li></ul>
          <button class="btn pri" data-act="tour">▶ Run the guided demo</button></div>
      </div>
      <div class="card" style="margin-top:14px"><h3>Recent activity <a class="small" href="#/feedback" data-act="openaudit">Full audit trail →</a></h3><table>${log.map((x) => `<tr><td class="small mute">${new Date(x.at).toLocaleString()}</td><td>${esc(x.by)}</td><td class="small">${esc(x.detail)}</td></tr>`).join('')}</table></div>` + uploadCard();
  }

  // ---------- DETECT ----------
  function evalOn(scores, thr, idx, maturedOnly) {
    const ix = maturedOnly ? idx.filter((i) => known(i) !== null) : idx;
    return Object.assign(M.confusion(scores, P.y, ix, thr), { pr: M.prAuc(scores, P.y, ix), roc: M.rocAuc(scores, P.y, ix) });
  }
  function cmHtml(c, title) { return `<div><div class="small mute" style="margin-bottom:6px"><b>${title}</b></div><div class="cm"><div class="h"></div><div class="h">Pred. fraud</div><div class="h">Pred. legit</div><div class="h">Fraud</div><div class="tp"><b>${c.tp}</b>TP</div><div class="fn"><b>${c.fn}</b>FN</div><div class="h">Legit</div><div class="fp"><b>${c.fp}</b>FP</div><div class="tn"><b>${c.tn.toLocaleString()}</b>TN</div></div><div class="small mute" style="margin-top:6px">Precision ${pct(c.precision)} · Recall ${pct(c.recall)} · F1 ${c.f1.toFixed(2)}</div></div>`; }
  function vDetect() {
    const v = active(), mo = modelOf(v), A = alerts(st.awin), lv = S.latestVerdicts(), find = st.find.trim().toUpperCase();
    const hit = (t) => !find || [t.id, t.from, t.to, t.device].some((x) => x.includes(find));
    const stOk = (id) => st.status === 'all' || (st.status === 'open' ? !lv[id] : !!lv[id] && lv[id].verdict === st.status);
    let rows = A.filter((a) => (st.band === 'all' || a.band === st.band) && (st.type === 'all' || P.data.tx[a.i].type === st.type) && stOk(P.data.tx[a.i].id) && hit(P.data.tx[a.i]));
    const per = 25, pages = Math.max(1, Math.ceil(rows.length / per)); st.page = Math.min(st.page, pages - 1);
    const pageRows = rows.slice(st.page * per, st.page * per + per);
    const keys = ['lr', 'boost', 'rules'];
    const imp = mo.model.kind === 'lr' ? mo.model.w.map((w, j) => ({ label: FT.FEATURES[j][1], value: w, color: w > 0 ? '#f87171' : '#34d399' })) : FT.FEATURES.map((f, j) => { let s = 0; P.split.val.forEach((i) => { const e = mo.model.explain(P.X[i]); s += Math.abs(e[j].c); }); return { label: f[1], value: s / P.split.val.length, color: '#7a2e62' }; });
    imp.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    return header('Detect', `Three detectors are trained on days 1-${C.trainEnd} only, with thresholds frozen on the validation window (days ${C.trainEnd + 1}-${C.valEnd}): <b>High</b> = precision ≥ 80%, <b>Medium</b> = recall ≥ 90%. They are then judged out-of-sample on days ${C.valEnd + 1}-${C.days}.`, `<button class="btn sm" data-act="csv">⇩ Export alerts CSV</button>`) +
      `<div class="card"><h3>Model comparison (champion vs challengers)</h3><div class="tw"><table><tr><th>Model</th><th>Val PR-AUC</th><th>Test PR-AUC</th><th>Test ROC-AUC</th><th>Test precision @Med</th><th>Test recall @Med</th><th>Test precision @High</th><th>Test recall @High</th><th>Test F1</th><th>Alerts / 1k</th><th>Targets on validation</th></tr>
        ${keys.map((k) => { const e = P.evals[k]; return `<tr><td><b>${modelName(k)}</b>${k === v.model ? ' <span class="chip ok">active</span>' : ''}</td><td>${e.val.pr.toFixed(3)}</td><td>${e.test.pr.toFixed(3)}</td><td>${e.test.roc.toFixed(3)}</td><td>${pct(e.test.med.precision)}</td><td>${pct(e.test.med.recall)}</td><td>${pct(e.test.high.precision)}</td><td>${pct(e.test.high.recall)}</td><td>${e.test.med.f1.toFixed(2)}</td><td>${((e.test.med.alerts / e.test.med.n) * 1000).toFixed(1)}</td><td class="small">${['high', 'medium'].map((b) => { const t = P.th[k].achieved[b], v2 = b === 'high' ? t.precision : t.recall; return `<span class="chip ${t.met ? 'ok' : 'bad'}">${b === 'high' ? 'High precision' : 'Medium recall'} ${pct(v2, 0)} ${t.met ? '✓' : 'below ' + pct(t.target, 0)}</span>`; }).join(' ')}</td></tr>`; }).join('')}
        <tr><td class="mute">No-skill reference</td><td>${pct(P.evals.lr.val.base, 2)}</td><td>${pct(P.evals.lr.test.base, 2)}</td><td>0.500</td><td colspan="7" class="small mute">PR-AUC of a random ranker equals the fraud base rate (heavy class imbalance).</td></tr></table></div>
        <p class="small mute">"PR-AUC" here is Average Precision, and payments with the same score count as one group, so row order never matters. Models and thresholds only used labels that had arrived by day ${C.valEnd}. The test columns use every label, including ones that arrive later; the Monitor page uses only labels that have arrived. ${FT.CUSTOM ? '' : scenarioNote()}</p></div>
      <div class="card" style="margin-top:14px"><h3>Confusion matrices · ${modelName(v.model)} v#${v.v}</h3><div class="grid g3">${cmHtml(evalOn(mo.scores, v.medium, P.fit.val), 'Validation @ Medium (' + v.medium.toFixed(4) + ')')}${cmHtml(evalOn(mo.scores, v.medium, P.split.test), 'Test @ Medium (' + v.medium.toFixed(4) + ')')}${cmHtml(evalOn(mo.scores, v.high, P.split.test), 'Test @ High (' + v.high.toFixed(4) + ')')}</div><p class="small mute">Lower the bar and you catch more fraud but bother more honest customers. Medium leans one way, High the other. Nothing was adjusted after seeing the newest days.</p></div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h3>Precision-recall curves (test)</h3>${ch.xy({ xl: 'Recall', yl: 'Precision', series: keys.map((k, n) => ({ name: modelName(k), color: ['#7a2e62', '#d9822b', '#fbbf24'][n], pts: M.prCurve(P.scores[k], P.y, P.split.test) })) })}</div>
        <div class="card"><h3>What drives the active model</h3>${ch.hbars(imp.slice(0, 8), (z) => z.toFixed(2))}<p class="small mute">${mo.model.kind === 'lr' ? 'Standardised coefficients: red raises risk, green lowers it.' : 'Mean absolute contribution on validation.'}</p></div>
      </div>
      <div class="card" style="margin-top:14px"><h3>Alert queue <span class="chip">${rows.length} of ${A.length}</span></h3>
        <div class="row" style="margin-bottom:10px">
          <input type="text" data-set="find" value="${esc(st.find)}" placeholder="Payment, account or device" aria-label="Filter alerts by payment, account or device">
          <select aria-label="Risk band" data-set="band"><option value="all">All bands</option><option ${st.band === 'High' ? 'selected' : ''}>High</option><option ${st.band === 'Medium' ? 'selected' : ''}>Medium</option></select>
          <select aria-label="Payment type" data-set="type"><option value="all">All types</option>${['TRANSFER', 'CASH_OUT', 'PAYMENT', 'DEBIT', 'CASH_IN'].map((t) => `<option ${st.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <select aria-label="Review status" data-set="status"><option value="all">Any status</option><option value="open" ${st.status === 'open' ? 'selected' : ''}>Not reviewed</option>${[['suspicious', 'Suspicious'], ['legit', 'Likely legitimate'], ['review', 'Needs review']].map(([k, l]) => `<option value="${k}" ${st.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <select aria-label="Time window" data-set="awin">${[['test', 'Test window (live)'], ['val', 'Validation window'], ['both', 'Both windows']].map(([k, l]) => `<option value="${k}" ${st.awin === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <span class="sp"></span><button class="btn sm" aria-label="Previous page" data-act="pg" data-d="-1" ${st.page ? '' : 'disabled'}>‹</button><span class="small mute">page ${st.page + 1} / ${pages}</span><button class="btn sm" aria-label="Next page" data-act="pg" data-d="1" ${st.page < pages - 1 ? '' : 'disabled'}>›</button>
        </div>
        <div class="tw"><table><tr><th>Txn</th><th>When</th><th>Type</th><th>Amount</th><th>From → To</th><th>Score</th><th>Band</th><th>Why it fired</th><th>Verdict</th></tr>
        ${pageRows.map((a) => { const t = P.data.tx[a.i], r = reasons(a.i, mo.model).slice(0, 2); return `<tr class="click" data-go="#/case/${esc(t.id)}"><td class="mono">${esc(t.id)}</td><td>${when(t)}</td><td>${t.type}</td><td>${money(t.amount)}</td><td class="mono">${esc(t.from)} → ${esc(t.to)}</td><td>${(a.score * 100).toFixed(1)}</td><td>${bandChip(a.band)}</td><td class="small">${r.length ? r.map((x) => esc(x.label)).join('<br>') : '—'}</td><td>${vChip(lv[t.id])}</td></tr>`; }).join('') || '<tr><td colspan="9" class="mute">No alerts match.</td></tr>'}
        </table></div></div>`;
  }

  // ---------- CASE / CONNECT ----------
  function vCase(id) {
    const A = alerts();
    if (!id) { const lv = S.latestVerdicts(), f = A.find((a) => !lv[P.data.tx[a.i].id]) || A[0]; id = f && P.data.tx[f.i].id; }
    const i = P.data.tx.findIndex((t) => t.id === id);
    if (i < 0) return header('Connect', 'Transaction not found.') + '<a href="#/detect">Back to alerts</a>';
    const t = P.data.tx[i], v = active(), mo = modelOf(v), score = mo.scores[i], band = bandOf(score, v), R = reasons(i, mo.model);
    const cs = custByAcct[t.from], rc = custByAcct[t.to], m = P.data.merchants.find((x) => x.id === t.to);
    const linked = FT.linkedRecords(P.data, P.index, i, st.win), lv = S.latestVerdicts(), myV = S.s.verdicts.filter((x) => x.caseId === t.id);
    const pos = A.findIndex((a) => a.i === i), prev = A[pos - 1], next = A[pos + 1];
    const erHits = identitiesOf(cs).slice(0, 4), others = linked.filter((l) => l.i !== i), before = others.filter((l) => l.i < i).length;
    st.caseIdx = i; const risky = confirmedReceivers(i);
    const recvTx = (P.index[t.to] || []).map((k) => P.data.tx[k]), recvFirst = recvTx[0];
    const recvSenders = new Set(recvTx.filter((x) => x.to === t.to).map((x) => x.from)).size;
    const devAccounts = new Set((P.index[t.device] || []).map((k) => P.data.tx[k].from)).size;
    const hubs = [t.from, t.to, t.device].map((id) => ({ id, n: (P.index[id] || []).filter((k) => Math.abs(P.data.tx[k].step - t.step) <= 168).length })).filter((h) => h.n > FT.HUB_DEGREE && h.id !== t.from);
    const isAlert = (k) => mo.scores[k] >= v.medium && P.data.tx[k].day >= C.trainEnd;
    return header(`Case ${esc(t.id)}`, `${t.type} of <b>${money(t.amount)}</b> on ${when(t)}. Score ${(score * 100).toFixed(1)} under ${modelName(v.model)} v#${v.v}. Use the links below to decide what to check next.`,
      `${bandChip(band)} <span class="chip">${caseStatus(lv[t.id])}</span> <button class="btn sm" data-act="casejson">⇩ Case file (JSON)</button> <button class="btn sm" data-act="casecsv">⇩ Timeline (CSV)</button> ${prev ? `<a class="btn sm" href="#/case/${esc(P.data.tx[prev.i].id)}">‹ Prev alert</a>` : ''} ${next ? `<a class="btn sm" href="#/case/${esc(P.data.tx[next.i].id)}">Next alert ›</a>` : ''}`) +
      `<details class="card" id="picker" style="margin-bottom:14px"><summary><b>Pick another alert</b> <span class="mute small">${A.length} in the test days, highest score first</span></summary><div class="tw" style="margin-top:8px"><table><tr><th>Alert</th><th>Risk</th><th>Amount</th><th>From → To</th><th>Why</th><th>Status</th></tr>${A.filter((a) => a.i !== i).map((a) => { const x = P.data.tx[a.i]; return `<tr><td><a class="mono" href="#/case/${esc(x.id)}">${esc(x.id)}</a></td><td>${bandChip(a.band)}</td><td>${money(x.amount)}</td><td class="mono">${esc(x.from)} → ${esc(x.to)}</td><td class="small">${reasons(a.i, mo.model).slice(0, 2).map((r) => esc(r.label)).join('; ')}</td><td class="small">${caseStatus(lv[x.id])}</td></tr>`; }).join('')}</table></div></details>
      <div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)">
        <div class="card"><h3>Transaction facts</h3><div class="facts">
          <div><small>Sender</small><b>${esc(t.from)}</b><div class="small mute">${cs ? esc(cs.name) + ' · KYC ' + cs.kyc + ' · ' + cs.city : ''}</div></div>
          <div><small>Receiver</small><b>${esc(t.to)}</b><div class="small mute">${rc ? esc(rc.name) + (risky.has(t.to) ? ' · <span style="color:var(--bad)">received confirmed fraud</span>' : '') : m ? esc(m.name) + ' · ' + m.category : 'external'}</div></div>
          <div><small>Device</small><b>${esc(t.device)}</b><div class="small mute">${(P.data.devices[t.device] || {}).kind || ''} · ${(P.index[t.device] || []).length} txns</div></div>
          <div><small>When</small><b>${when(t)}</b><div class="small mute">step ${t.step}</div></div>
          <div><small>Amount</small><b>${money(t.amount)}</b></div><div><small>Balance before</small><b>${money(t.oldBal)}</b></div>
          <div><small>Share moved</small><b>${pct(Math.min(1, P.X[i][1]), 0)}</b></div><div><small>Label</small><b>${labelChip(i)}</b></div>
          <div><small>Receiver first seen</small><b>${recvFirst ? when(recvFirst) : '—'}</b></div><div><small>Senders who paid receiver (ever)</small><b>${recvSenders}</b></div>
          <div><small>Accounts on this device (ever)</small><b>${devAccounts}</b></div><div><small>Sender profile (synthetic)</small><b>${cs ? cs.segment + ' · KYC ' + cs.kyc : '—'}</b></div>
        </div>
        <h3 style="margin-top:14px">Why this payment scored high</h3>${R.length ? ch.hbars(R.map((r) => ({ label: r.label, value: r.c, color: '#d9822b' })), (z) => '+' + z.toFixed(2)) : '<p class="mute">No strong drivers.</p>'}
        <p class="small mute">${mo.model.kind === 'lr' ? 'Contribution = coefficient × standardised value (exact for this model).' : mo.model.kind === 'boost' ? 'Contribution = sum of stump outputs on each feature (exact for this model).' : 'Rule points that fired.'}</p></div>
        <div class="card"><h3>Record a verdict</h3>
          ${S.can('verdict') ? `<div class="row">${[['suspicious', 'Suspicious', 'bad'], ['legit', 'Likely legitimate', 'ok'], ['review', 'Needs review', 'warn']].map(([k, l, c]) => `<button class="btn vbtn ${st.verdictSel === k ? 'sel ' + c : ''}" data-act="vsel" data-v="${k}">${l}</button>`).join('')}</div>
          <textarea id="vnote" placeholder="Note for the record (what you checked, why)" style="margin-top:8px"></textarea>
          <button class="btn pri" data-act="vsave" style="margin-top:8px;width:100%" ${st.verdictSel ? '' : 'disabled'}>Record verdict as ${esc(S.s.user.name)}</button>` : `<p class="mute">Sign in as an analyst or risk lead to record a verdict.</p><button class="btn pri" data-act="signin">Sign in (demo)</button>`}
          <h3 style="margin-top:14px">History for this case</h3>${myV.length ? `<table>${myV.slice().reverse().map((x) => `<tr><td>${vChip(x)}</td><td class="small">${esc(x.by)} · ${new Date(x.at).toLocaleString()}<div class="mute">${esc(x.note)}</div></td></tr>`).join('')}</table>` : '<p class="small mute">No verdicts yet. Verdicts are append-only: a new one supersedes, the old one stays.</p>'}
          <h3 style="margin-top:14px">Identity records</h3>${erHits.length ? erHits.map((e) => `<div class="small" style="margin-bottom:6px"><span class="chip ${e.band === 'strong' ? 'bad' : 'warn'}">${e.band} · ${e.score.toFixed(1)} of ${e.max}</span> ${esc(e.a.name)} (${esc(e.a.id)}, ${esc(e.a.source)}) and ${esc(e.b.name)} (${esc(e.b.id)}, ${esc(e.b.source)}). Same: ${e.matched.join(', ') || 'nothing exact'}.</div>`).join('') + '<a class="small" href="#/entities">All identity matches →</a>' : '<p class="small mute">No duplicate identity records found for the sender.</p>'}
        </div></div>
      <div class="grid g3" style="margin-top:14px">
        <div class="card"><h3>Connected evidence</h3><div id="paths" class="small"></div></div>
        <div class="card"><h3>Around this payment in time</h3><p class="small"><b>${before}</b> related payment(s) before it and <b>${others.length - before}</b> after, within ${st.win / 24} day(s) each side. <b>${others.filter((l) => known(l.i) === 1).length}</b> of them are confirmed fraud and <b>${others.filter((l) => known(l.i) === null).length}</b> still wait for a label.</p></div>
        <div class="card"><h3>Status</h3><p class="small">Investigation: <b>${caseStatus(lv[t.id])}</b><br>Verdict: ${vChip(lv[t.id])}<br>Label: ${labelChip(i)}</p></div></div>
      <div class="card" style="margin-top:14px"><h3>Investigation steps <span class="row"><span class="chip">fixed rules, no AI model</span><button class="btn sm pri" data-act="agents">▶ Run the five steps</button><button class="btn sm" data-act="copysum">Copy summary</button></span></h3><div class="agents" id="agents" aria-live="polite"><p class="mute small">Triage, entity linking, evidence, drift and governance run in order. Each shows what it read, what it found and whether it finished.</p></div></div>
      <div class="card" style="margin-top:14px"><h3>Hub guard <span class="chip">${hubs.length ? hubs.length + ' hub(s) not expanded' : 'no hubs'}</span></h3>${hubs.length ? hubs.map((h) => `<div class="small"><b class="mono">${esc(h.id)}</b> touches ${h.n} transactions within ±7 days. Treated as a hub and not expanded.</div>`).join('') : '<div class="small mute">None of the case entities is a busy hub.</div>'}<p class="small mute">Half the town may pay the same grocery store. Following every one of those payments would connect strangers, so busy places appear on the graph but the trail stops there.</p></div>
      <div class="card" style="margin-top:14px"><h3>Entity graph <span class="row">
          <span class="tabs" style="margin:0"><button class="${st.g3d ? '' : 'on'}" data-act="g3d" data-v="0">2D</button><button class="${st.g3d ? 'on' : ''}" data-act="g3d" data-v="1">3D</button></span>
          <label class="small mute">Steps out <select data-set="hops">${[1, 2, 3].map((h) => `<option ${st.hops === h ? 'selected' : ''}>${h}</option>`).join('')}</select></label>
          <label class="small mute">Window <select data-set="win">${[[24, '±1 day'], [72, '±3 days'], [168, '±7 days']].map(([h, l]) => `<option value="${h}" ${st.win === h ? 'selected' : ''}>${l}</option>`).join('')}</select></label></span></h3>
        <div class="legend"><span><i style="background:#60a5fa"></i>account</span><span><i style="background:#a78bfa"></i>device</span><span><i style="background:#34d399"></i>merchant</span><span><i style="background:transparent;border:2px solid #fbbf24"></i>this case</span><span><i style="background:transparent;border:2px solid #f87171"></i>received confirmed fraud</span><span><i style="background:#f87171"></i>link with confirmed fraud</span><span>dashed ring = hub (shown, not expanded)</span></div>
        <div id="graph" style="margin-top:8px"></div><div id="gpick" class="small mute" style="margin-top:6px">Drag nodes to rearrange. Click a node for details.</div>
        <details style="margin-top:8px"><summary class="small"><b>What supports each link</b></summary><div class="tw" id="edges" style="max-height:260px"></div></details></div>
      <div class="card" style="margin-top:14px"><h3>Linked records in time order <span class="chip">${linked.length} within ${st.win === 168 ? '±7 days' : st.win === 72 ? '±3 days' : '±1 day'}</span></h3>
        <div class="tw"><table><tr><th>When</th><th>Txn</th><th>Type</th><th>Amount</th><th>From → To</th><th>Device</th><th>Score</th><th>Why linked</th><th>Label</th><th>Verdict</th></tr>
        ${linked.map((l) => { const x = P.data.tx[l.i]; return `<tr class="click ${l.i === i ? 'hl' : ''}" data-go="#/case/${esc(x.id)}"><td>${when(x)}</td><td class="mono">${esc(x.id)}${l.i === i ? ' <span class="chip info">selected</span>' : isAlert(l.i) ? ' <span class="chip warn">alert</span>' : ''}</td><td>${x.type}</td><td>${money(x.amount)}</td><td class="mono">${esc(x.from)} → ${esc(x.to)}</td><td class="mono">${esc(x.device)}</td><td>${(mo.scores[l.i] * 100).toFixed(1)}</td><td>${l.reasons.map((r) => `<span class="chip">${r}</span>`).join(' ')}</td><td>${labelChip(l.i)}</td><td>${vChip(lv[x.id])}</td></tr>`; }).join('')}</table></div></div>`;
  }
  // Accounts that received fraud confirmed by the label clock (the case itself does not count)
  function confirmedReceivers(except) { const out = new Set(); P.data.tx.forEach((t, k) => { if (k !== except && known(k) === 1 && FT.entityKind(t.to) === 'account') out.add(t.to); }); return out; }
  const identitiesOf = (c) => (c ? P.er.filter((e) => e.a.id === c.id || e.b.id === c.id) : []);
  function afterCase() {
    const i = st.caseIdx; if (i == null || !$('#graph')) return;
    const g = FT.caseGraph(P.data, P.index, i, st.hops, st.win, known), risky = confirmedReceivers(i), paths = FT.pathsToRisk(g, (id) => risky.has(id));
    g.nodes.forEach((n) => (n.risky = risky.has(n.id)));
    st.graph = g; st.paths = paths;
    (st.g3d ? FT.graph3D : FT.forceGraph)($('#graph'), g, (n) => { $('#gpick').innerHTML = `<b>${esc(n.id)}</b> · ${n.kind} · ${n.deg} payments on record · ${n.depth} step(s) from the case${n.risky ? ' · <span style="color:var(--bad)">received confirmed fraud</span>' : ''}${n.hub ? ' · busy hub, shown but not followed' : ''}${custByAcct[n.id] ? ' · ' + esc(custByAcct[n.id].name) : ''}`; });
    if (g.truncated.length) $('#gpick').innerHTML += ` <span class="chip warn">Graph cut at its limits: ${g.truncated.join(', ')}. Use fewer steps or a shorter window.</span>`;
    const at = (h) => dayDate(Math.floor(h / 24)) + ' ' + String(h % 24).padStart(2, '0') + ':00';
    $('#edges').innerHTML = `<table><tr><th>Link</th><th>Payments</th><th>First to last</th><th>Confirmed fraud</th><th>Proof</th></tr>${g.edges.slice().sort((a, b) => b.fraud - a.fraud || b.n - a.n).map((e) => `<tr><td>${esc(e.reason)}</td><td>${e.n}</td><td class="small">${at(e.first)}${e.last !== e.first ? ' to ' + at(e.last) : ''}</td><td>${e.fraud || ''}</td><td>${e.evidence.map((id) => `<a class="mono" href="#/case/${esc(id)}">${esc(id)}</a>`).join(' ')}</td></tr>`).join('')}</table>`;
    $('#paths').innerHTML = paths.length ? 'Routes from this case to accounts that already received confirmed fraud:' + paths.slice(0, 3).map((p) => `<div class="chip warn mono" style="margin-top:6px;white-space:normal">${p.map(esc).join(' → ')}</div>`).join('') : '<span class="mute">No route to an account with confirmed fraud within these steps. Labels may still be on their way.</span>';
  }
  function runAgents(animate) {
    const i = st.caseIdx, t = P.data.tx[i], v = active(), mo = modelOf(v), linked = FT.linkedRecords(P.data, P.index, i, 168).filter((l) => l.i !== i), lv = S.latestVerdicts()[t.id];
    const res = FT.runAgents({
      t,
      detection: () => ({ band: bandOf(mo.scores[i], v), score: mo.scores[i], model: `${modelName(v.model)} v${v.v}`, reasons: reasons(i, mo.model).map((r) => r.label) }),
      links: () => ({ records: linked.length, entities: st.graph.nodes.length, hops: st.hops, truncated: st.graph.truncated, paths: st.paths.map((p) => p.join(' → ')), identities: identitiesOf(custByAcct[t.from]).map((e) => `${e.a.id} and ${e.b.id} (${e.band})`) }),
      evidence: () => ({ before: linked.filter((l) => l.i < i).length, after: linked.filter((l) => l.i > i).length, confirmed: linked.filter((l) => known(l.i) === 1).length, pending: linked.filter((l) => known(l.i) === null).length, key: linked.filter((l) => known(l.i) === 1).slice(0, 5).map((l) => `${P.data.tx[l.i].id}: ${l.reasons.join(', ')}`) }),
      drift: () => { const m = monitorWith(defWin()); if (m.error) throw new Error(m.error); return { headline: m.headline, action: m.action, status: m.status, evidence: [`${m.a.positives} and ${m.b.positives} confirmed fraud labels in the two windows`].concat(m.shifted.map((x) => x + ' shifted')) }; },
      governance: () => ({ status: caseStatus(lv), label: known(i) === null ? 'Its label has not arrived.' : 'Its label has arrived.', open: S.s.proposals.filter(FT.gov.open).length, rules: ['A different risk lead must approve any model change', 'Nothing retrains or switches on its own'] }),
    });
    st.trace = res;
    st.summary = `${t.id}: ${t.type} of ${money(t.amount)} from ${t.from} to ${t.to}, ${when(t)}. ` + res.trace.map((r) => r.agent + ': ' + (r.summary || r.status + ' (' + r.error + ')')).join(' ') + ' ' + res.advice;
    $('#agents').innerHTML = res.trace.map((r) => `<div class="st"><b>${r.order}. ${r.agent}</b><div><span class="chip ${r.status === 'done' ? 'ok' : 'bad'}">${r.status === 'done' ? r.done : r.status}</span> <span class="mute small">read: ${esc(r.input)} · ${new Date(r.at).toLocaleTimeString()}</span><div>${esc(r.summary || r.error)}</div>${r.evidence.length ? `<div class="small mute">${r.evidence.map(esc).join(' · ')}</div>` : ''}</div></div>`).join('') + `<div class="banner ${res.ok ? '' : 'bad'}" style="margin-top:10px"><b>${res.ok ? 'All five steps finished' : 'Some steps did not finish'}</b>${esc(res.advice)}</div>`;
    [...document.querySelectorAll('#agents .st')].forEach((e, k) => (animate ? setTimeout(() => e.classList.add('on'), 150 * (k + 1)) : e.classList.add('on')));
    S.audit('agents', `Investigation steps run for ${t.id}: ${res.trace.map((r) => r.status).join(', ')}`);
  }
  // Everything a reviewer needs to hand the case over, built only from what the page shows
  function caseFile() {
    const i = st.caseIdx, t = P.data.tx[i], v = active(), mo = modelOf(v), lab = (k) => ({ 1: 'fraud', 0: 'legitimate' }[known(k)] || 'not arrived'), hist = S.s.verdicts.filter((x) => x.caseId === t.id);
    return {
      caseId: 'CASE-' + t.id, exportedAt: new Date().toISOString(), data: scenarioName() + (FT.CUSTOM ? '' : ' (synthetic)'), status: caseStatus(hist[hist.length - 1]),
      transaction: { id: t.id, time: when(t), hour: t.step, type: t.type, amount: t.amount, from: t.from, to: t.to, device: t.device, balanceBefore: t.oldBal, label: lab(i) },
      model: { version: v.v, name: modelName(v.model), score: mo.scores[i], band: bandOf(mo.scores[i], v), medium: v.medium, high: v.high }, reasons: reasons(i, mo.model).map((r) => ({ text: r.label, contribution: r.c })),
      timeline: FT.linkedRecords(P.data, P.index, i, st.win).map((l) => { const x = P.data.tx[l.i]; return { id: x.id, time: when(x), hour: x.step, type: x.type, amount: x.amount, from: x.from, to: x.to, device: x.device, score: mo.scores[l.i], linkedBy: l.i === i ? ['this case'] : l.reasons, label: lab(l.i) }; }),
      relationships: st.graph.edges.map((e) => ({ from: e.a, to: e.b, type: e.type, reason: e.reason, payments: e.n, firstHour: e.first, lastHour: e.last, confirmedFraud: e.fraud, evidence: e.evidence })), graphLimitsHit: st.graph.truncated, pathsToConfirmedFraud: st.paths,
      identities: identitiesOf(custByAcct[t.from]).map((e) => ({ a: e.a.id, b: e.b.id, heuristicScore: e.score, outOf: e.max, band: e.band, matched: e.matched, mismatched: e.mismatched, missing: e.missing, decision: S.s.er[e.a.id + '~' + e.b.id] || 'not confirmed' })),
      verdicts: hist, investigationSteps: st.trace ? st.trace.trace : null,
    };
  }

  // ---------- MONITOR ----------
  const presets = () => [['Validation vs test', defWin()], ['Test window, first vs second half', { a0: C.valEnd, a1: C.valEnd + Math.floor((C.days - C.valEnd) / 2), b0: C.valEnd + Math.floor((C.days - C.valEnd) / 2), b1: C.days }], ['Train vs test', { a0: 0, a1: C.trainEnd, b0: C.valEnd, b1: C.days }], ['Before vs after go-live', { a0: Math.min(7, C.trainEnd - 1), a1: C.valEnd, b0: C.valEnd, b1: C.days }], ['First week vs last week', { a0: 0, a1: 7, b0: C.days - 7, b1: C.days }], ['No-change control', { a0: 7, a1: C.trainEnd, b0: C.trainEnd, b1: C.valEnd }]].filter(([, w]) => w.a1 > w.a0 && w.b1 > w.b0);
  const pv = (p) => (p < 0.001 ? '<0.001' : p.toFixed(3));
  function ciBar(w, color) { return `<div class="ci"><span style="left:${w[1] * 100}%;width:${Math.max(0.5, (w[2] - w[1]) * 100)}%;background:${color}"></span><i style="left:calc(${w[0] * 100}% - 1px);background:${color}"></i></div><div class="small mute">${pct(w[0])} (95% CI ${pct(w[1])}–${pct(w[2])})</div>`; }
  function vMonitor() {
    const m = st.mon, r = monitorWith(m), daySel = (k, from) => `<select data-mon="${k}">${Array.from({ length: C.days + 1 }, (_, d) => d).filter((d) => (from ? d < C.days : d > 0)).map((d) => `<option value="${d}" ${m[k] === d ? 'selected' : ''}>Day ${from ? d + 1 : d}</option>`).join('')}</select>`;
    const same = (w) => ['a0', 'a1', 'b0', 'b1'].every((k) => w[k] === m[k]);
    const top0 = header('Monitor', 'Pick two time windows. Drishti reports separately whether the payments changed and whether the detector got worse, because they mean different things.') +
      `<div class="card"><div class="row">
        <label class="f">Window A, from${daySel('a0', 1)}</label><label class="f">to${daySel('a1')}</label>
        <label class="f">Window B, from${daySel('b0', 1)}</label><label class="f">to${daySel('b1')}</label>
        <span class="sp"></span><button class="btn sm pri" data-act="savedrift" ${r.error ? 'disabled' : ''}>⊕ Save to drift log</button></div>
        <div class="row" style="margin-top:10px">${presets().map(([n, w], k) => `<button class="btn sm ${same(w) ? 'pri' : ''}" data-act="preset" data-p="${k}">${n}</button>`).join('')}</div></div>`;
    if (r.error) return top0 + `<div class="banner bad" style="margin-top:14px" role="alert"><b>These windows cannot be compared</b>${esc(r.error)}</div>`;
    const F = r.feats.find((x) => x.k === m.feat) || r.feats[0], ed = F.bins.edges, labels = ed.length ? ed.map((e) => '≤' + fmtN(e)).concat('>' + fmtN(ed[ed.length - 1])) : ['all'], chip = (x) => (x.flag ? '<span class="chip warn">flagged</span>' : '<span class="chip ok">steady</span>');
    // per-type breakdown (legitimate-change analysis)
    const types = ['PAYMENT', 'TRANSFER', 'CASH_OUT', 'DEBIT', 'CASH_IN'].map((ty) => {
      const a = r.A.filter((i) => P.data.tx[i].type === ty), b = r.B.filter((i) => P.data.tx[i].type === ty);
      const am = (ix) => ix.map((i) => P.data.tx[i].amount);
      return { ty, sa: a.length / r.A.length, sb: b.length / r.B.length, psi: D.psi(am(a), am(b)).psi, ma: D.mean(am(a)), mb: D.mean(am(b)), fa: a.filter((i) => known(i) === 1).length / Math.max(1, a.filter((i) => known(i) !== null).length), fb: b.filter((i) => known(i) === 1).length / Math.max(1, b.filter((i) => known(i) !== null).length) };
    });
    // seasonality: expected B volume from A's weekday profile
    const dow = (d) => new Date(C.startDate + d * 864e5).getUTCDay(), byDow = {}, cnt = {};
    for (let d = m.a0; d < m.a1; d++) { const n = P.data.tx.filter((t) => t.day === d).length; byDow[dow(d)] = (byDow[dow(d)] || 0) + n; cnt[dow(d)] = (cnt[dow(d)] || 0) + 1; }
    let exp = 0, obs = 0; for (let d = m.b0; d < m.b1; d++) { const k = dow(d); if (cnt[k]) { exp += byDow[k] / cnt[k]; obs += P.data.tx.filter((t) => t.day === d).length; } }
    const top = types.slice().sort((a, b) => b.psi - a.psi)[0];
    // formal detectors on daily series
    const days = dailyStats(), series = [
      ['Daily volume', days.map((d) => d.n), (z) => Math.round(z)], ['Alert rate', days.map((d) => d.al / d.n), (z) => pct(z, 2)],
      ['Mean log amount', days.map((d) => d.amt / d.n), (z) => z.toFixed(2)], ['Matured fraud rate', days.map((d) => (d.mat ? d.fr / d.mat : 0)).slice(0, Math.max(3, Math.floor((clock() - 48) / 24))), (z) => pct(z, 2)],
    ].map(([name, s, fmt]) => { const sd = Math.sqrt(D.vari(s)) || 1; return { name, s, fmt, cp: D.changePoint(s), ph: D.pageHinkley(s, 0.3 * sd, 3 * sd) }; });
    const marks = series[1].cp.kind !== 'none' ? [{ at: series[1].cp.t, label: 'alert-rate change' }] : [], dlog = S.s.driftLog;
    const line = (n, f, g) => `<tr><td>${n}</td><td>${f(r.a)}</td><td>${(g || f)(r.b)}</td></tr>`;
    return top0 +
      `<div class="banner ${r.level}" style="margin-top:14px"><b>${r.headline}</b>${esc(r.summary)}<div class="small" style="margin-top:4px"><b>Suggested next step:</b> ${esc(r.action)}</div>${r.inSample ? '<div class="small">⚠ One window includes days the active model was trained on, so its performance there looks better than it really is.</div>' : ''}${r.warm ? '<div class="small">⚠ One window includes the first week, when history-based features are still filling up.</div>' : ''}${r.small ? '<div class="small">⚠ Fewer than 50 payments in a window: treat every test here as rough.</div>' : ''}</div>
      <div class="grid g2">
        <div class="card"><h3>What is in each window <span class="chip">labels as of day ${Math.floor(clock() / 24)}</span></h3><table><tr><th></th><th>A · days ${m.a0 + 1}-${m.a1}</th><th>B · days ${m.b0 + 1}-${m.b1}</th></tr>
          ${line('Payments', (x) => x.n.toLocaleString())}${line('Labels arrived / still waiting', (x) => x.matured.toLocaleString() + ' / ' + x.pending.toLocaleString())}${line('Confirmed fraud', (x) => x.positives)}${line('Fraud share of arrived labels', (x) => pct(x.prevalence, 2))}${line('Alert rate', (x) => pct(x.alert[0], 2))}${line('Mean amount', (x) => money(x.amount))}</table>
          <p class="small mute">Labels that have not arrived are left out, not counted as legitimate. Move the label clock on the Feedback page to see late ones arrive.</p></div>
        <div class="card"><h3>Performance on arrived labels ${r.enough ? '' : '<span class="chip warn">too few frauds to compare</span>'}</h3>
          <div class="grid g2"><div><b>Recall</b><div class="small mute">A</div>${ciBar(r.a.recall, '#7a2e62')}<div class="small mute">B</div>${ciBar(r.b.recall, '#d9822b')}</div><div><b>Precision</b><div class="small mute">A</div>${ciBar(r.a.precision, '#7a2e62')}<div class="small mute">B</div>${ciBar(r.b.precision, '#d9822b')}</div></div>
          <table style="margin-top:8px"><tr><th></th><th>A</th><th>B</th></tr>${line('PR-AUC (average precision)', (x) => x.ap.toFixed(3))}${line('F1', (x) => x.c.f1.toFixed(2))}${line('Fraud caught / missed', (x) => x.c.tp + ' / ' + x.c.fn)}${line('False alerts / correctly cleared', (x) => x.c.fp + ' / ' + x.c.tn.toLocaleString())}</table></div>
      </div>
      <div class="card" style="margin-top:14px"><h3>Which inputs moved</h3><div class="tw"><table><tr><th>Input</th><th>PSI</th><th>KS distance</th><th>p-value</th><th>Adjusted p</th><th>Mean A → B</th><th>Reading</th></tr>
        ${r.feats.map((x) => `<tr class="${x.k ? 'click' : ''} ${x.k === F.k ? 'hl' : ''}" ${x.k ? `data-act="pickfeat" data-f="${x.k}"` : ''}><td><b>${x.name}</b></td><td>${x.psi.toFixed(3)}</td><td>${x.k ? x.d.toFixed(3) : '–'}</td><td>${x.k ? pv(x.p) : '–'}</td><td>${x.k ? pv(x.q) : '–'}</td><td>${x.k ? fmtN(x.ma) + ' → ' + fmtN(x.mb) : '–'}</td><td>${chip(x)}</td></tr>`).join('')}</table></div>
        <p class="small mute">Testing nine inputs at once would raise false alarms, so p-values are adjusted (Benjamini-Hochberg). With thousands of payments even tiny changes look significant, so an input is flagged only when the adjusted p is below 0.05 <b>and</b> PSI or KS distance reaches 0.1. That 0.1 is a common rule of thumb, not a law. The model score is shown for context and never counts as an input. Click a row to see its distribution.</p>
        <h3>${F.name}</h3>${ch.hist({ a: F.bins.pa, b: F.bins.pb, labels })}${ch.legend([{ name: `A: days ${m.a0 + 1}-${m.a1}`, color: '#7a2e62' }, { name: `B: days ${m.b0 + 1}-${m.b1}`, color: '#d9822b' }])}</div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h3>Is it a harmless change? By payment type</h3><div class="tw"><table><tr><th>Type</th><th>Share A → B</th><th>Mean amount A → B</th><th>Amount PSI</th><th>Matured fraud rate A → B</th></tr>
          ${types.map((x) => `<tr><td><b>${x.ty}</b></td><td>${pct(x.sa)} → ${pct(x.sb)}</td><td>${money(x.ma)} → ${money(x.mb)}</td><td><span class="chip ${D.psiBand(x.psi)[1]}">${x.psi.toFixed(3)}</span></td><td>${pct(x.fa, 2)} → ${pct(x.fb, 2)}</td></tr>`).join('')}</table></div>
          <p class="small">Largest amount shift: <b>${top.ty}</b> (PSI ${top.psi.toFixed(2)}). ${top.ty === 'PAYMENT' ? 'Merchant spending is up with no rise in its fraud rate, which fits a busy season.' : 'A shift concentrated in transfers deserves a closer look at the fraud pattern behind it.'}</p></div>
        <div class="card"><h3>Seasonality check: weekday-adjusted volume</h3>
          <p>Window B saw <b>${obs.toLocaleString()}</b> transactions where window A's weekday profile predicts <b>${Math.round(exp).toLocaleString()}</b>: <b>${exp ? (obs / exp >= 1 ? '+' : '') + pct(obs / exp - 1, 0) : 'n/a'}</b>.</p>
          <p class="small mute">Weekends are busier, so raw counts mislead when the two windows hold different weekdays. A lift across every payment type points to a season; a lift only in transfers to new receivers does not. Thirty simulated days cannot show yearly seasons.</p></div>
      </div>
      <div class="card" style="margin-top:14px"><h3>When did it change? Daily screening <span class="chip">rough signals, not proof</span></h3>
        ${ch.combo({ labels: days.map((_, d) => 'D' + (d + 1)), bars: [{ name: 'Transactions', values: days.map((d) => d.n), color: '#b58aa8' }], lines: [{ name: 'Alert rate', values: days.map((d) => d.al / d.n), color: '#d9822b' }, { name: 'Confirmed fraud rate', values: days.map((d) => (d.mat ? d.fr / d.mat : 0)), color: '#b8262c', dash: 1 }], marks, fmtR: (z) => pct(z, 1), h: 200 })}
        <div class="tw"><table><tr><th>Series</th><th>Change point</th><th>Before → after</th><th>Shape</th><th>Page-Hinkley alarms</th><th>Weekly pattern (lag-7 autocorr.)</th></tr>
        ${series.map((x) => `<tr><td><b>${x.name}</b></td><td>${x.cp.kind === 'none' ? '—' : 'D' + (x.cp.t + 1) + ' (t=' + x.cp.stat.toFixed(1) + ')'}</td><td>${x.cp.kind === 'none' ? '—' : x.fmt(x.cp.before) + ' → ' + x.fmt(x.cp.after)}</td><td><span class="chip ${x.cp.kind === 'none' ? 'ok' : 'warn'}">${x.cp.kind}</span></td><td>${x.ph.length ? x.ph.map((p) => 'D' + (p.t + 1) + (p.dir === 'up' ? '↑' : '↓')).join(', ') : 'none'}</td><td>${x.cp.ac7.toFixed(2)} ${x.cp.recurring ? '<span class="chip info">recurring</span>' : ''}</td></tr>`).join('')}</table></div>
        <p class="small mute">Change-point search and Page-Hinkley point at days worth a look; they are not significance tests. Sudden: a step fits better than a straight line. Gradual: a line fits as well. Recurring: the series repeats weekly. The fraud series stops where labels have not arrived.</p></div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h3>What the readings mean</h3><ul class="tight small">
          <li><b>Inputs shifted:</b> payments look different. A busy season, a new product or different customers can all do that.</li>
          <li><b>Performance fell:</b> recall or precision dropped on confirmed labels by more than their 95% intervals.</li>
          <li><b>Possible concept drift:</b> a performance drop that fits a new link between behaviour and fraud. Never claimed from inputs alone.</li>
          <li><b>Not enough evidence:</b> under ${FT.monitor.MIN_POSITIVES} confirmed frauds in a window. No conclusion is drawn.</li></ul><p class="small">${scenarioNote()} A real bank sees many overlapping changes, so treat each signal as a question for the business.</p></div>
        <div class="card"><h3>Drift log <span class="chip">${dlog.length} saved</span></h3>${dlog.length ? `<div class="tw" style="max-height:300px"><table><tr><th>When</th><th>By</th><th>Windows</th><th>Input viewed</th><th>PSI</th><th>Reading</th></tr>${dlog.slice().reverse().map((d) => `<tr><td class="small">${new Date(d.at).toLocaleString()}</td><td>${esc(d.by)}</td><td class="small">${esc(d.a)} vs ${esc(d.b)}</td><td class="small">${esc(d.feat)}</td><td>${d.psi.toFixed(3)}</td><td><span class="chip ${d.level === 'ok' ? 'ok' : 'warn'}">${esc(d.headline)}</span></td></tr>`).join('')}</table></div>` : '<p class="small mute">No saved comparisons. Sign in and press "Save to drift log" to keep a reviewed comparison for later review.</p>'}</div>
      </div>`;
  }
  const fmtN = (v) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-IN') : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2));

  // ---------- FEEDBACK ----------
  function labRows(model, scores, med, high) {
    const v = active(), cur = modelOf(v).scores;
    const val = P.fit.val, te = P.split.test.filter((i) => known(i) !== null);
    const row = (sc, th, ix) => { const c = M.confusion(sc, P.y, ix, th); return c; };
    const a = [row(scores, med, val), row(cur, v.medium, val), row(scores, med, te), row(cur, v.medium, te)];
    const lv = S.latestVerdicts(), rev = P.split.test.filter((i) => lv[P.data.tx[i].id] && lv[P.data.tx[i].id].verdict !== 'review');
    const revP = (sc, th) => { const f = rev.filter((i) => sc[i] >= th); const k = f.filter((i) => lv[P.data.tx[i].id].verdict === 'suspicious').length; return f.length ? k + '/' + f.length + ' (' + pct(k / f.length, 0) + ')' : 'n/a'; };
    const fm = (x, y, f, better) => { const d = f(x) - f(y); return `${fmt(f(x))} <span class="mute small">from ${fmt(f(y))}</span> ${Math.abs(d) < 1e-9 ? '' : (d > 0) === better ? '<span style="color:var(--ok)">▲</span>' : '<span style="color:var(--bad)">▼</span>'}`; };
    let fmt;
    const lines = [['Alerts per 1,000 txns', (c) => (c.alerts / c.n) * 1000, false, (z) => z.toFixed(1)], ['Fraud caught', (c) => c.tp, true, (z) => z], ['Fraud missed', (c) => c.fn, false, (z) => z], ['False alerts', (c) => c.fp, false, (z) => z], ['Precision', (c) => c.precision, true, (z) => pct(z, 0)], ['Recall', (c) => c.recall, true, (z) => pct(z, 0)]];
    return `<table><tr><th>Candidate vs active</th><th>Validation</th><th>Test (matured labels)</th></tr>${lines.map(([n, f, b, ff]) => { fmt = ff; return `<tr><td>${n}</td><td>${fm(a[0], a[1], f, b)}</td><td>${fm(a[2], a[3], f, b)}</td></tr>`; }).join('')}<tr><td>Reviewer-confirmed precision</td><td colspan="2">${revP(scores, med)} <span class="mute small">from ${revP(cur, v.medium)} · reviewed test cases only</span></td></tr></table>`;
  }
  function vFeedback() {
    const v = active(), lv = S.latestVerdicts(), all = Object.values(lv), human = S.s.verdicts.filter((x) => x.source === 'human').length, sim = S.s.verdicts.filter((x) => x.source === 'simulated').length;
    const idOf = {}; P.data.tx.forEach((t, i) => (idOf[t.id] = i));
    const decided = all.filter((x) => x.verdict !== 'review' && known(idOf[x.caseId]) !== null);
    const agree = decided.filter((x) => (x.verdict === 'suspicious') === (known(idOf[x.caseId]) === 1)).length;
    const sc = modelOf(v).scores, bands = ['High', 'Medium'].map((b) => { const xs = all.filter((x) => x.verdict !== 'review' && bandOf(sc[idOf[x.caseId]], v) === b); const k = xs.filter((x) => x.verdict === 'suspicious').length; return { b, k, n: xs.length, w: M.wilson(k, xs.length) }; });
    const lowIds = (S.s.lowSample || []).filter((id) => idOf[id] != null), lowDone = lowIds.filter((id) => lv[id] && lv[id].verdict !== 'review');
    const lowW = M.wilson(lowDone.filter((id) => lv[id].verdict === 'suspicious').length, lowDone.length), lowN = P.split.test.filter((k) => sc[k] < v.medium).length;
    const lab = st.lab || (st.lab = { model: v.model === 'fb' ? P.champ : v.model, medium: v.model === 'fb' ? P.th[P.champ].medium : v.medium, high: v.model === 'fb' ? P.th[P.champ].high : v.high });
    const labMo = { scores: P.scores[lab.model] };
    const pend = S.s.proposals.filter(FT.gov.open), chain = S.verify(S.s.verdicts), achain = S.verify(S.s.audit);
    const lg = (x) => Math.log10(Math.max(1e-5, x));
    const fb = st.fbRes;
    const tabs = [['compare', 'Verdicts & review'], ['lab', 'Threshold lab'], ['challenger', 'Retrained challenger'], ['gov', `Approvals & versions${pend.length ? ' (' + pend.length + ')' : ''}`], ['audit', 'Audit trail']];
    let body = '';
    if (st.tab === 'compare') body = `
      <div class="grid g4">${kpi('✓', '#047857', all.length, 'Cases with a verdict', 'latest per case')}${kpi('☺', '#1d4ed8', human, 'Human verdicts', 'append-only log')}${kpi('⚙', '#6d28d9', sim, 'Simulated verdicts', 'delayed-feedback demo')}${kpi('≈', '#0e7490', decided.length ? pct(agree / decided.length, 0) : 'n/a', 'Agreement with late label', decided.length + ' matured cases')}</div>
      <div class="grid g2" style="margin-top:14px"><div class="card"><h3>Reviewed precision by risk band</h3>${bands.map((b) => `<b>${b.b}</b> <span class="small mute">n=${b.n}</span>${b.n ? ciBar(b.w, b.b === 'High' ? '#f87171' : '#fbbf24') : '<div class="small mute">no reviewed cases yet</div>'}`).join('<div style="height:8px"></div>')}
        <p class="small mute">Share of reviewed alerts that people called suspicious. Reviewers usually start at the top of the list, so expect this to look better than the full list would. The random sample below balances it.</p></div>
        <div class="card"><h3>How outcomes feed later review</h3><ol class="small" style="padding-left:18px;margin:0"><li>Each verdict is appended to a hash-chained log (never edited).</li><li>Verdicts give an early precision read per band, before chargebacks arrive.</li><li>When the late label matures, the reviewer's call is checked against it (agreement rate).</li><li>Verdicts and arrived labels train a <b>challenger</b>, tested against the champion on days neither has used.</li><li>Any threshold/model change is proposed with a rationale and approved by a different, named risk lead.</li></ol>
        <div class="row" style="margin-top:10px"><button class="btn" data-act="simulate">⚙ Simulate 25 reviewer verdicts</button><span class="small mute">85% accurate simulated reviewer, marked "simulated"</span></div></div></div>
      <div class="card" style="margin-top:14px"><h3>Low-score review sample <span class="chip">corrects review bias</span></h3>
        <p class="small">Reviewers only see alerts, so nobody checks what the detector <b>missed</b>. A random sample of <b>un-alerted</b> test payments (Low band) is sent for review too. The suspicious rate in that sample estimates how much fraud sits below the threshold.</p>
        <div class="row"><button class="btn pri" data-act="lowsample">⚄ Draw 30 random low-score payments</button>${lowIds.length ? `<button class="btn" data-act="lowsim">⚙ Simulate verdicts on the sample</button>` : ''}<span class="small mute">${lowIds.length} in sample · ${lowDone.length} reviewed</span></div>
        ${lowDone.length ? `<div style="margin-top:10px"><b>Suspicious rate below the threshold</b> <span class="small mute">n=${lowDone.length}</span>${ciBar(lowW, '#a78bfa')}<p class="small">Estimated missed fraud in the test window: <b>~${Math.round(lowW[0] * lowN)}</b> payments (95% CI ${Math.round(lowW[1] * lowN)}–${Math.round(lowW[2] * lowN)}) out of ${lowN.toLocaleString()} un-alerted payments. ${lowW[0] > 0 ? 'Worth checking whether the threshold or the model misses a pattern.' : 'No missed fraud found in this sample; a larger sample narrows the interval.'}</p></div>` : ''}
        ${lowIds.length ? `<div class="tw" style="max-height:240px;margin-top:8px"><table><tr><th>Txn</th><th>When</th><th>Type</th><th>Amount</th><th>Score</th><th>Verdict</th></tr>${lowIds.map((id) => { const k = idOf[id], t = P.data.tx[k]; return `<tr class="click" data-go="#/case/${esc(id)}"><td class="mono">${esc(id)}</td><td>${when(t)}</td><td>${t.type}</td><td>${money(t.amount)}</td><td>${(sc[k] * 100).toFixed(2)}</td><td>${vChip(lv[id])}</td></tr>`; }).join('')}</table></div>` : ''}</div>
      <div class="card" style="margin-top:14px"><h3>Delayed labels: label clock <span class="chip">D${(clock() / 24).toFixed(0)}</span></h3><input type="range" min="${C.valEnd * 24}" max="${(C.days + maxDelay()) * 24}" aria-label="Label clock" step="24" value="${clock()}" data-act="clock"><div class="row small mute"><span>D${C.valEnd}</span><span class="sp"></span><span>end of data D${C.days}</span><span class="sp"></span><span>D${C.days + maxDelay()}</span></div>
        <p class="small mute">Fraud is confirmed days after the payment; legitimate payments settle after 48 hours. Move the clock forward and watch late labels reach the Monitor page. ${P.data.tx.filter((t, i) => P.y[i] && t.labelAt > clock()).length} fraud labels are still pending at this clock.</p></div>
      <div class="card" style="margin-top:14px"><h3>Verdict log <span class="row"><span class="chip ${chain.ok ? 'ok' : 'bad'}">${chain.ok ? '✓ hash chain intact' : '✗ chain broken at #' + chain.at}</span><button class="btn sm" data-act="exportlog">⇩ JSON</button></span></h3>
        <div class="tw"><table><tr><th>When</th><th>Case</th><th>Verdict</th><th>By</th><th>Note</th><th>Hash</th></tr>${S.s.verdicts.slice().reverse().slice(0, 200).map((x) => `<tr class="click" data-go="#/case/${esc(x.caseId)}"><td class="small">${new Date(x.at).toLocaleString()}</td><td class="mono">${esc(x.caseId)}</td><td>${vChip(x)}</td><td>${esc(x.by)} <span class="chip">${esc(x.source)}</span></td><td class="small">${esc(x.note)}</td><td class="mono mute">${x.hash.slice(0, 10)}</td></tr>`).join('') || '<tr><td colspan="6" class="mute">No verdicts yet. Open a case, or simulate reviewer verdicts above.</td></tr>'}</table></div></div>`;
    if (st.tab === 'lab') body = `<div class="card"><h3>Threshold lab <span class="chip">nothing changes until a risk lead approves</span></h3>
      <div class="grid g3"><label class="f">Model<select data-lab="model">${['lr', 'boost', 'rules'].map((k) => `<option value="${k}" ${lab.model === k ? 'selected' : ''}>${modelName(k)}</option>`).join('')}</select></label>
      <label class="f">Medium at <b class="mono" style="color:var(--text)">${lab.medium.toFixed(5)}</b><input type="range" min="-4" max="0" step="0.01" value="${lg(lab.medium)}" data-lab="medium"></label>
      <label class="f">High at <b class="mono" style="color:var(--text)">${lab.high.toFixed(5)}</b><input type="range" min="-4" max="0" step="0.01" value="${lg(lab.high)}" data-lab="high"></label></div>
      <div class="row small mute" style="margin:6px 0 10px">Active now: ${modelName(v.model)} medium ${v.medium.toFixed(4)}, high ${v.high.toFixed(4)} (v#${v.v}). Sliders are logarithmic. <button class="btn sm" data-act="labreset">Reset to frozen validation thresholds</button></div>
      ${labRows(lab.model, labMo.scores, lab.medium, lab.high)}
      <ul class="tight small mute"><li>These are simulated payments. Try any threshold on real data before trusting it.</li><li>On the newest days the fraud itself changed, so a low recall there is not only about the threshold.</li><li>Payments still waiting for a label are left out.</li></ul>
      <label class="f" style="margin-top:8px">Rationale (shown to the approver, 15+ characters)<textarea id="rat" placeholder="e.g. Raise recall on the new scam pattern; accepts ~3 more false alerts per 1,000"></textarea></label>
      <button class="btn pri" data-act="propose" style="margin-top:8px" ${S.can('propose') ? '' : 'disabled'}>Save as proposal</button> ${S.can('propose') ? '' : '<span class="small mute">Sign in as analyst or risk lead to propose.</span>'}</div>`;
    if (st.tab === 'challenger') body = `<div class="card"><h3>Retrained challenger</h3><p class="small">Builds a new boosted model as if today were the start of the chosen day. Three periods never share a payment:</p>
      <div class="flow"><span class="chip">1. Train on the oldest days</span> → <span class="chip">2. Set thresholds on the next ${FT.CHALLENGER.calibDays} days</span> → <span class="chip info">3. Compare on untouched later days</span></div>
      <p class="small mute">Only labels that had arrived by the chosen day are used, plus reviewer verdicts on payments at least 24 hours old by then (the assumed review time). Everything else is left out, not guessed. The last ${FT.CHALLENGER.recentDays} training days count three times, so the model leans towards newer behaviour.</p>
      <div class="row"><label class="f">Build it at the start of<select id="cut">${[5, 4, 3, 2].map((k) => C.days - k).filter((d) => d > C.valEnd).map((d) => `<option value="${d}" ${(fb ? fb.meta.cutDay === d : d === C.days - 3) ? 'selected' : ''}>Day ${d + 1}</option>`).join('')}</select></label><button class="btn pri" data-act="train" style="align-self:flex-end">Train and compare</button></div>
      ${fb ? (() => { const h = fb.hold, k = fb.meta, champV = S.s.versions.find((x) => x.v === fb.champV), row = (n, key, fmt) => `<tr><td>${n}</td><td>${fmt(h.champ[key])}</td><td><b>${fmt(h.chal[key])}</b></td></tr>`, p0 = (z) => pct(z, 0), p3 = (z) => z.toFixed(3); return `<div style="margin-top:12px" id="chalres">
        <table><tr><th></th><th>Days</th><th>Payments used</th><th>Known frauds</th></tr><tr><td>Training</td><td>${k.trainDays.join('-')}</td><td>${k.trainN.toLocaleString()}</td><td>${k.trainFraud}</td></tr><tr><td>Calibration</td><td>${k.calibDays.join('-')}</td><td>${k.calibN.toLocaleString()}</td><td>${k.calibFraud}</td></tr><tr><td>Holdout</td><td>${h.days.join('-')}</td><td>${h.n.toLocaleString()} (${h.pending.toLocaleString()} labels still waiting)</td><td>${h.positives}</td></tr></table>
        <p class="small">${k.fromVerdicts} label(s) came from reviewer verdicts. ${k.excluded.toLocaleString()} payment(s) were left out because their label had not arrived.</p>
        ${h.enough ? '' : `<div class="banner warn"><b>Too few confirmed frauds to judge</b>The holdout has ${h.positives}; at least ${FT.monitor.MIN_POSITIVES} are needed. <button class="btn sm" data-act="lateclock">Move the label clock to when all labels are in</button></div>`}
        ${k.calibFraud < 10 ? '<div class="banner warn"><b>Thin calibration</b>Fewer than 10 known frauds set these thresholds, so expect them to be rough.</div>' : ''}
        <table><tr><th>Same holdout payments</th><th>Champion v${champV.v} (trained to day ${champV.meta.trainDays[1]})</th><th>Challenger (trained to day ${k.trainDays[1]})</th></tr>${row('PR-AUC (average precision)', 'pr', p3)}${row('ROC-AUC', 'roc', p3)}${row('Recall at Medium', 'recall', p0)}${row('Precision at Medium', 'precision', p0)}${row('F1', 'f1', (z) => z.toFixed(2))}${row('Alerts', 'alerts', (z) => z)}${row('Frauds caught', 'tp', (z) => z)}${row('Frauds missed', 'fn', (z) => z)}${row('False alerts', 'fp', (z) => z)}</table>
        <p class="small mute">With ${h.positives} frauds, one or two payments move these numbers noticeably. Read them as a hint, not a ranking.</p>
        <button class="btn pri" data-act="proposefb" ${S.can('propose') ? '' : 'disabled'}>Submit for approval</button> ${S.can('propose') ? '' : '<span class="small mute">Sign in as analyst or risk lead first.</span>'}</div>`; })() : ''}</div>`;
    if (st.tab === 'gov') { const me = S.s.user, own = (p) => me && FT.gov.same(p.by, me.name); body = `<div class="card"><h3>Waiting for a decision <span class="chip">whoever proposes cannot approve</span></h3>
      ${pend.length ? `<div class="tw"><table><tr><th>#</th><th>Candidate</th><th>Proposed by</th><th>Reason</th><th>What was measured</th><th>Status</th><th></th></tr>${pend.map((p) => { const e = p.evaluation, off = S.can('approve') && !own(p) ? '' : 'disabled'; return `<tr><td>${p.id}</td><td><b>${esc(modelName(p.model))}</b><div class="small mono">Medium ${p.medium.toFixed(4)}<br>High ${p.high.toFixed(4)}</div></td><td>${esc(p.by)}<div class="small mute">${new Date(p.at).toLocaleString()}</div></td><td class="small">${esc(p.rationale)}</td><td class="small">${esc(e.on)}: ${e.positives} known frauds<br>PR-AUC ${e.before.pr.toFixed(3)} → ${e.after.pr.toFixed(3)}<br>Recall ${pct(e.before.recall, 0)} → ${pct(e.after.recall, 0)}<br>Precision ${pct(e.before.precision, 0)} → ${pct(e.after.precision, 0)}<br>Alerts ${e.before.alerts} → ${e.after.alerts}${e.enough ? '' : '<br><span class="chip warn">too few frauds to judge</span>'}</td><td><span class="chip">${p.status}</span></td><td><div class="row">${p.status === 'approved' ? `<button class="btn sm ok" data-act="promote" data-id="${p.id}" ${off}>Make active</button>` : `<button class="btn sm ok" data-act="approve" data-id="${p.id}" ${off}>Approve</button><button class="btn sm bad" data-act="reject" data-id="${p.id}" ${off}>Reject</button>`}</div></td></tr>`; }).join('')}</table></div>${!S.can('approve') ? '<p class="small mute">Only a signed-in risk lead can decide.</p>' : pend.some(own) ? '<p class="small mute">You proposed one of these, so another risk lead has to decide on it.</p>' : ''}` : '<p class="mute">Nothing is waiting. Submit a candidate from the threshold lab or the challenger tab.</p>'}</div>
      <div class="card" style="margin-top:14px"><h3>Decided</h3>${S.s.proposals.some((p) => !FT.gov.open(p)) ? `<table><tr><th>#</th><th>Candidate</th><th>Path</th></tr>${S.s.proposals.filter((p) => !FT.gov.open(p)).map((p) => `<tr><td>${p.id}</td><td>${esc(modelName(p.model))}</td><td class="small">${p.history.map((h) => `${h.status} (${esc(h.by)})`).join(' → ')}</td></tr>`).join('')}</table>` : '<p class="small mute">No decisions yet.</p>'}</div>
      <div class="card" style="margin-top:14px"><h3>Versions</h3><div class="tw"><table><tr><th>#</th><th>Status</th><th>Model</th><th>Trained / calibrated on days</th><th>Medium</th><th>High</th><th>Approved by</th><th>Reason</th><th></th></tr>${S.s.versions.slice().reverse().map((x) => `<tr><td>${x.v}</td><td><span class="chip ${x.active ? 'ok' : ''}">${x.active ? 'active' : esc(x.status)}</span></td><td>${esc(modelName(x.model))}</td><td>${x.meta.trainDays.join('-')} / ${x.meta.calibDays.join('-')}</td><td class="mono">${x.medium.toFixed(4)}</td><td class="mono">${x.high.toFixed(4)}</td><td>${esc(x.approvedBy)}</td><td class="small">${esc(x.rationale || '')}</td><td>${!x.active && S.can('approve') ? `<button class="btn sm" data-act="rollback" data-v="${x.v}">Roll back to this</button>` : ''}</td></tr>`).join('')}</table></div></div>`; }
    if (st.tab === 'audit') body = `<div class="card"><h3>Audit trail <span class="row"><span class="chip ${achain.ok ? 'ok' : 'bad'}">${achain.ok ? '✓ hash chain intact' : '✗ chain broken at #' + achain.at}</span><button class="btn sm" data-act="exportaudit">⇩ JSON</button></span></h3>
      <div class="tw"><table><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th><th>Hash</th></tr>${S.s.audit.slice().reverse().map((a) => `<tr><td class="small">${new Date(a.at).toLocaleString()}</td><td>${esc(a.by)} <span class="chip">${esc(a.role)}</span></td><td><b>${esc(a.action)}</b></td><td class="small">${esc(a.detail)}</td><td class="mono mute">${a.hash.slice(0, 10)}</td></tr>`).join('')}</table></div>
      <p class="small mute">Each entry stores the hash of the previous one, so editing any past entry breaks the chain (this shows edits in a demo; browser storage is not secure, and anyone with this computer could rewrite the whole chain).</p></div>`;
    return header('Feedback and approvals', 'Record what reviewers decide, check the detector against it, and change the model only when a second person agrees.') +
      `<div class="tabs">${tabs.map(([k, l]) => `<button class="${st.tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>` + body;
  }

  // ---------- ENTITIES ----------
  function vEntities() {
    const dec = S.s.er || (S.s.er = {});
    const rows = P.er.filter((e) => st.erBand === 'all' || e.band === st.erBand);
    const flagged = new Set(alerts().map((a) => P.data.tx[a.i].from));
    const accOf = {}; P.data.customers.forEach((c) => (accOf[c.id] = c.account));
    const key = (e) => e.a.id + '~' + e.b.id;
    const truthOk = P.er.filter((e) => e.band === 'strong'), tp = truthOk.filter((e) => e.a.truth === e.b.id || e.b.truth === e.a.id || (e.a.truth && e.a.truth === e.b.truth)).length;
    return header('Duplicate identities', 'The same person can appear in the core, cards, loans and legacy systems with initials, reversed names or a reformatted ID. Drishti lists likely duplicates with the evidence for and against. A person confirms each one; nothing merges by itself.') +
      `<div class="grid g4">${kpi('⇄', '#1d4ed8', P.er.length, 'Candidate pairs', 'after blocking')}${kpi('●', '#b91c1c', P.er.filter((e) => e.band === 'strong').length, 'Strong', `${tp} are true duplicates in the simulated data`)}${kpi('◐', '#b45309', P.er.filter((e) => e.band === 'probable').length, 'Probable', 'some fields disagree')}${kpi('○', '#475569', P.er.filter((e) => e.band === 'possible').length, 'Possible', 'weak evidence')}</div>
      <div class="card" style="margin-top:14px"><div class="row" style="margin-bottom:8px"><select data-set="erBand"><option value="all">All bands</option>${['strong', 'probable', 'possible'].map((b) => `<option ${st.erBand === b ? 'selected' : ''}>${b}</option>`).join('')}</select><span class="sp"></span><span class="small mute">Confirm or reject a match: the decision is audited. Nothing merges automatically.</span></div>
      <div class="tw"><table><tr><th>Record A</th><th>Record B</th><th>Evidence for</th><th>Evidence against</th><th>Heuristic score</th><th>Decision</th></tr>
      ${rows.map((e) => { const acc = accOf[e.a.id] || accOf[e.b.id], k = key(e), hit = acc && flagged.has(acc) && alerts().find((a) => P.data.tx[a.i].from === acc), pts = (f) => e.parts.find((p) => p.field === f), tag = (f, c) => `<span class="chip ${c}">${f} +${pts(f).points.toFixed(1)}</span>`; return `<tr><td><b>${esc(e.a.name)}</b><div class="small mono mute">${esc(e.a.id)} · ${esc(e.a.source)}</div>${hit ? `<a class="chip bad" href="#/case/${esc(P.data.tx[hit.i].id)}">has alerts</a>` : ''}</td><td><b>${esc(e.b.name)}</b><div class="small mono mute">${esc(e.b.id)} · ${esc(e.b.source)}</div></td><td>${e.matched.map((f) => tag(f, 'ok')).join(' ')} ${e.partial.map((f) => `<span class="chip warn">${f} partly +${pts(f).points.toFixed(1)}</span>`).join(' ')}</td><td>${e.mismatched.map((f) => `<span class="chip bad">${f} differs</span>`).join(' ')} ${e.missing.map((f) => `<span class="chip">${f} missing</span>`).join(' ')}</td><td style="min-width:120px"><div class="bar"><span style="width:${(e.score / e.max) * 100}%"></span></div><span class="small">${e.score.toFixed(1)} of ${e.max} · ${e.band}</span></td><td>${dec[k] ? `<span class="chip ${dec[k] === 'confirmed' ? 'ok' : 'bad'}">${esc(dec[k])}</span>` : S.can('verdict') ? `<div class="row"><button class="btn sm" data-act="er" data-k="${esc(k)}" data-d="confirmed">Same person</button><button class="btn sm" data-act="er" data-k="${esc(k)}" data-d="rejected">Different</button></div>` : '<span class="small mute">sign in to decide</span>'}</td></tr>`; }).join('') || '<tr><td colspan="6" class="mute">No identity records to compare in this dataset.</td></tr>'}</table></div>
      <p class="small mute">The weights (name 4, ID 3, phone 2.5, date of birth 2, email 1.5) are chosen by hand, so the score ranks pairs; it is not a probability. A missing field neither helps nor hurts. Some pairs are different people who share a name, on purpose.</p></div>`;
  }

  // ---------- METHOD ----------
  function vMethod() {
    const e = P.evals, v = active(), cnt = P.data.tx.length, fr = P.y.reduce((a, b) => a + b, 0);
    return header('Method & limits', 'The technical note, short form. All numbers on this page are computed live from the pipeline run in this browser.', '<button class="btn sm" data-act="print">⎙ Print / save as PDF</button>') +
      `<div class="grid g2"><div class="card"><h3>Data and provenance</h3><ul class="tight small">
        <li><b>Source:</b> ${FT.CUSTOM ? `uploaded file <b>${esc(FT.CUSTOM.name)}</b> (${FT.CUSTOM.rows.toLocaleString()} rows, ${FT.CUSTOM.skipped} invalid rows skipped). Devices, KYC and label delays are synthesised. The synthetic-data notes below describe the built-in demo.</li><li><b>Built-in demo:</b> ` : ''}generated in-browser by a seeded simulator (seed ${FT.CUSTOM ? 2027 : P.data.scenario.seed}, scenario "${FT.CUSTOM ? 'Both at once' : scenarioName()}") using the PaySim schema (step, type, amount, origin/destination, balance before). It is <b>not</b> PaySim and no figure here is a PaySim result.</li>
        <li><b>Size:</b> ${cnt.toLocaleString()} transactions over ${C.days} days (${C.days * 24} hourly steps); ${fr} labelled fraud (${pct(fr / cnt, 2)}), deliberately imbalanced.</li>
        <li><b>Entities:</b> ${P.data.customers.length} customers with KYC fields, ${Object.keys(P.data.devices).length} devices, ${P.data.merchants.length} merchants, ${P.data.mules.length} synthetic mule accounts, ${P.data.kyc.length} identity records from 4 source systems.</li>
        <li><b>Behaviour:</b> daily and weekly rhythm, families sharing a device, new phones, large but honest transfers. ${scenarioNote()}</li>
        <li><b>Late labels:</b> fraud is confirmed days later (up to ${FT.CUSTOM ? 10 : P.data.scenario.labelDelayDays}); legitimate payments settle after 48 hours.</li>
        <li><b>Privacy:</b> no real customer or personal data anywhere.</li></ul></div>
      <div class="card"><h3>Detection and evaluation</h3><ul class="tight small">
        <li><b>Features:</b> ${FT.FEATURES.length} features, each using only earlier payments (table below). Balances after the payment are never used because they give the answer away.</li>
        <li><b>Split:</b> time-aware. Train D1-D${C.trainEnd}, validation D${C.trainEnd + 1}-D${C.valEnd}, test D${C.valEnd + 1}-D${C.days}. No shuffling. Fitting and thresholds only use labels that had arrived by day ${C.valEnd}.</li>
        <li><b>Imbalance:</b> class-weighted loss for both learned models; judged by PR-AUC against the base rate.</li>
        <li><b>Thresholds:</b> frozen on validation (High: precision of 80% or more; Medium: recall of 90% or more). The Detect page shows whether each target was actually met.</li>
        <li><b>Metric:</b> "PR-AUC" is Average Precision over unique scores; ROC-AUC counts ties as half.</li>
        <li><b>Results (test):</b> LR PR-AUC ${e.lr.test.pr.toFixed(3)}, boosted stumps ${e.boost.test.pr.toFixed(3)}, rules ${e.rules.test.pr.toFixed(3)}; no-skill ${pct(e.lr.test.base, 2)}. Validation PR-AUC ${e.lr.val.pr.toFixed(3)} / ${e.boost.val.pr.toFixed(3)} / ${e.rules.val.pr.toFixed(3)}. Active: ${modelName(v.model)} v#${v.v}.</li>
        <li><b>Explanations:</b> exact per-feature contributions (LR: coefficient × standardised value; stumps: summed leaf outputs).</li></ul></div>
      <div class="card"><h3>Monitoring and change control</h3><ul class="tight small"><li>PSI (ten bins from window A, empty bins floored at 0.0001) and two-sample KS per input, with Benjamini-Hochberg adjusted p-values.</li><li>Precision, recall and PR-AUC on arrived labels only, with 95% Wilson intervals. Under ${FT.monitor.MIN_POSITIVES} confirmed frauds in a window the answer is "not enough evidence".</li><li>Overlapping windows are refused. Change-point and Page-Hinkley screening is labelled as rough.</li><li>A challenger is trained, calibrated and tested on three separate periods.</li><li>Every change goes proposed → evaluated → awaiting approval → approved → promoted, with a different person approving, and can be rolled back.</li></ul></div>
      <div class="card"><h3>Where it falls short</h3><ul class="tight small"><li>Simulated data; metrics will not transfer to a real bank. 30 days give no real seasonality.</li><li>People review the top of the list first, which flatters the reviewed numbers.</li><li>A shared phone can be a family, not a fraud ring.</li><li>Holdout and calibration periods hold few frauds, so challenger results are noisy.</li><li>Reviewers are assumed to finish an alert within 24 hours.</li><li>The sign-in only shows how roles work. Real access control and storage need a trusted server; everything here sits in this browser and can be edited by whoever uses it.</li><li>Agents are deterministic rules, not an LLM; they summarise, they do not decide.</li></ul></div></div>
      <div class="card" style="margin-top:14px"><h3>The ${FT.FEATURES.length} features</h3><div class="tw"><table><tr><th>Feature</th><th>How it is computed</th><th>Looks back</th></tr>${FT.FEATURES.map((x) => `<tr><td><b>${x[1]}</b></td><td class="small">${esc(x[2])}</td><td class="small">${x[3]}</td></tr>`).join('')}</table></div><p class="small mute">Payments in the same hour are read in sequence order. Logistic regression standardises features with training-period averages only.</p></div>
      <div class="card" style="margin-top:14px"><h3>Built and planned</h3><table><tr><th>Capability</th><th>Problem statement</th><th>Status</th></tr>
      ${[['Three detectors, time-based split, confusion matrices, precision, recall, PR curves', 'Must have: detection'], ['Case page with reasons, related payments in time order and linked entities', 'Must have: investigation'], ['Two-window comparison that separates input change from performance change', 'Must have: drift'], ['Three verdicts in a kept log that later checks the detector', 'Must have: feedback'], ['Plain readings, including "not enough evidence"', 'Must have: interpretation'], ['KS with adjusted p-values, PSI, change-point and Page-Hinkley screening', 'Good to have: drift algorithms'], ['Seasonal, new-fraud and combined scenarios with a side-by-side comparison', 'Good to have: seasonality'], ['Duplicate identities with evidence for and against', 'Good to have: entity resolution'], ['Multi-step graph with proof on every link, 2D and 3D', 'Good to have: relationship graph'], ['Champion and challenger on a separate holdout, approval steps, rollback', 'Good to have: champion-challenger'], ['Late labels, retraining on feedback, traced investigation steps', 'Good to have: delayed feedback, agents']].map(([a, b]) => `<tr><td>${a}</td><td class="small">${b}</td><td><span class="chip ok">Built</span></td></tr>`).join('')}<tr><td>Server storage, real sign-in, the full 6.3 million-row PaySim file, bank data under agreement</td><td class="small">Beyond the prototype</td><td><span class="chip">Planned</span></td></tr></table></div>`;
  }

  // ---------- SCENARIO LAB ----------
  function vLab() {
    const c = st.cfg || (st.cfg = Object.assign({}, FT.CUSTOM ? FT.scenarioConfig() : P.data.scenario)), cur = FT.CUSTOM ? null : P.data.scenario, m = monitorWith(defWin()), r = st.cmp;
    const num = (k, label, lo, hi, step, hint) => `<label class="f">${label}<input type="number" data-cfg="${k}" min="${lo}" max="${hi}" step="${step}" value="${c[k]}"><span class="small mute" style="font-weight:500">${hint}</span></label>`;
    return header('Scenario lab', 'Change the simulated world and see how Drishti reacts. Every page switches to the new data. The same settings always give the same result.', '<span class="chip info">Synthetic data only</span>') +
      `<div class="grid g3">${Object.entries(FT.SCENARIOS).map(([k, x]) => `<button class="card pick ${c.id === k ? 'on' : ''}" data-act="pickscn" data-id="${k}" aria-pressed="${c.id === k}"><h3>${x.name}${cur && cur.id === k ? ' <span class="chip ok">loaded</span>' : ''}</h3><span class="small">${x.about}</span></button>`).join('')}</div>
      <div class="card" style="margin-top:14px"><h3>Settings</h3><div class="grid g4">${num('seed', 'Random seed', 1, 2147483647, 1, 'same seed, same data')}${num('days', 'Days', 24, 60, 1, '24 to 60')}${num('changeDay', 'Quiet days before the change', 5, 57, 1, 'then the scenario starts')}${num('labelDelayDays', 'Longest label delay (days)', 2, 20, 1, 'fraud is confirmed late')}${num('fraudLevel', 'Fraud level', 0.5, 3, 0.1, '1 = normal')}${num('seasonLevel', 'Season strength', 0.5, 2, 0.1, 'seasonal scenarios')}${num('tacticLevel', 'New-tactic strength', 0.5, 2, 0.1, 'new-fraud scenarios')}</div>
        <div class="row" style="margin-top:12px"><button class="btn pri" data-act="runscn">Run scenario</button><button class="btn" data-act="cmpscn">Compare all three with these settings</button><span id="labmsg" class="small mute" role="status"></span></div></div>
      <div class="card" style="margin-top:14px"><h3>What happened in the loaded data</h3><table>
        <tr><td class="mute">What changed, and when</td><td>${scenarioNote()}</td></tr>
        <tr><td class="mute">Harmless part</td><td>${cur ? (FT.SCENARIOS[cur.id].seasonal ? 'More payments and bigger merchant purchases by ordinary customers.' : 'None. Customers behave as before.') : 'Unknown for an uploaded file.'}</td></tr>
        <tr><td class="mute">Harmful part</td><td>${cur ? (FT.SCENARIOS[cur.id].emerging ? 'Several small daytime transfers from a victim to collection accounts, often from the victim\'s own phone.' : 'No new tactic. The usual account drains continue.') : 'Unknown for an uploaded file.'}</td></tr>
        <tr><td class="mute">What monitoring noticed</td><td>${m.error ? esc(m.error) : `<b>${m.headline}.</b> ${esc(m.summary)}`} <a href="#/monitor">Open monitor →</a></td></tr></table></div>
      ${r ? `<div class="card" style="margin-top:14px" id="cmpres"><h3>Side by side <span class="chip">seed ${r[0].cfg.seed}, ${r[0].cfg.days} days</span></h3><div class="tw"><table><tr><th></th>${r.map((x) => `<th>${FT.SCENARIOS[x.cfg.id].name}</th>`).join('')}</tr>
        ${[['Payments', (x) => x.n.toLocaleString()], ['Fraud share', (x) => pct(x.fraud, 2)], ['Payments per day, before → after', (x) => Math.round(x.vol[0]) + ' → ' + Math.round(x.vol[1])], ['Fraud payments per day, before → after', (x) => x.fpd[0].toFixed(1) + ' → ' + x.fpd[1].toFixed(1)], ['Alert rate, validation → test', (x) => pct(x.alert[0], 2) + ' → ' + pct(x.alert[1], 2)], ['Inputs flagged as moved', (x) => x.shifted.join(', ') || 'none'], ['PR-AUC, validation → test', (x) => x.ap[0].toFixed(2) + ' → ' + x.ap[1].toFixed(2)], ['Recall at Medium, validation → test', (x) => pct(x.rec[0], 0) + ' → ' + pct(x.rec[1], 0)], ['Most senders into one account in 72h, before → after', (x) => x.fan.join(' → ')], ['Monitor says', (x) => '<b>' + x.headline + '</b>']].map(([n, g]) => `<tr><td>${n}</td>${r.map((x) => `<td>${g(x)}</td>`).join('')}</tr>`).join('')}</table></div>
        <p class="small mute">Here every label is assumed to have arrived, so the three are compared on equal terms. One simulated month says how the software behaves, not how well it would catch real fraud.</p></div>` : ''}`;
  }
  // One scenario run end to end, reduced to the numbers in the comparison table
  function scenarioSummary(cfg) {
    const Q = FT.runPipeline(FT.generate(cfg)), k = Q.champ, t = Q.th[k].medium, d = cfg.changeDay, tx = Q.data.tx, C2 = FT.CONFIG;
    const m = FT.monitor.compare({ tx, X: Q.X, y: Q.y, scores: Q.scores[k], medium: t, known: (i) => Q.y[i], trainEnd: C2.trainEnd }, defWin());
    const per = (g) => [tx.filter((x) => x.day < d && g(x)).length / d, tx.filter((x) => x.day >= d && g(x)).length / (cfg.days - d)], fan = (g) => Q.X.reduce((a, x, i) => (g(tx[i]) ? Math.max(a, Math.round(Math.expm1(x[14]))) : a), 0);
    return { cfg, n: tx.length, fraud: Q.y.reduce((a, b) => a + b, 0) / tx.length, vol: per(() => true), fpd: per((x) => x.fraud), alert: [m.a.alert[0], m.b.alert[0]], shifted: m.shifted, ap: [m.a.ap, m.b.ap], rec: [m.a.recall[0], m.b.recall[0]], fan: [fan((x) => x.day < d), fan((x) => x.day >= d)], headline: m.headline };
  }

  // ---------- router ----------
  const tourSteps = [
    ['#/overview', 'Start here', 'The numbers for the loaded data, and what the monitor currently thinks.'],
    ['#/detect', '1. Detect', 'Three detectors learned from the oldest days, were tuned on later days and are judged on the newest. The table shows whether each target was really met.'],
    ['#/case', '2. Connect', 'The top open alert: why it scored high, what surrounds it, and proof for every link. Run the five steps, then record a verdict.'],
    ['#/monitor', '3. Monitor', 'Two windows side by side: did payments change, did the detector get worse, and is there enough evidence to say so?'],
    ['#/feedback', '4. Feedback', 'Verdicts are kept for good. Retrain a challenger, submit it, then sign in as someone else to approve it.'],
    ['#/lab', '5. Scenario lab', 'Replay the month with only a busy season, only a new scam, or both, and see how the readings differ.'],
    ['#/method', 'How it works', 'Data, features, metrics and limits, with live numbers.'],
  ];
  function tour(k) {
    const old = $('.tour'); if (old) old.remove(); if (k == null || k >= tourSteps.length) return;
    const [h, t, p] = tourSteps[k]; location.hash = h;
    const el = document.createElement('div'); el.className = 'card tour';
    el.innerHTML = `<div class="small mute">Guided demo · ${k + 1}/${tourSteps.length}</div><h3>${t}</h3><p class="small">${p}</p><div class="row"><button class="btn sm" data-t="end">Close</button><span class="sp"></span>${k ? `<button class="btn sm" data-t="${k - 1}">Back</button>` : ''}<button class="btn sm pri" data-t="${k + 1}">${k === tourSteps.length - 1 ? 'Finish' : 'Next'}</button></div>`;
    el.onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) tour(b.dataset.t === 'end' ? null : +b.dataset.t); };
    document.body.appendChild(el);
  }
  // ---------- LANDING ----------
  // Validation and test days only: the model never trained on them
  function catchChart() {
    const s = P.scores[P.champ], m = P.th[P.champ].medium, days = Array.from({ length: C.days - C.trainEnd }, (_, k) => C.trainEnd + k), count = (d, hit) => P.data.tx.reduce((a, t, i) => a + (t.day === d && P.y[i] && (s[i] >= m) === hit ? 1 : 0), 0);
    return ch.combo({ title: 'Frauds caught and missed per day', w: 620, h: 300, labels: days.map((d) => d + 1), bars: [{ name: 'Caught', values: days.map((d) => count(d, true)), color: '#7a2e62' }, { name: 'Missed', values: days.map((d) => count(d, false)), color: '#e0913a' }], lines: [], marks: FT.CUSTOM || changeDay() < C.trainEnd ? [] : [{ at: changeDay() - C.trainEnd, label: 'change' }] });
  }
  function homeGraph() {
    const top = alerts()[0], el = $('#homeGraph'); if (!top || !el) return;
    const g = FT.caseGraph(P.data, P.index, top.i, 1, 168, known, { nodes: 26, perNode: 12 }), risky = confirmedReceivers(top.i); g.nodes.forEach((n) => (n.risky = risky.has(n.id)));
    FT.forceGraph(el, g);
  }
  function vHome() {
    const e = P.evals, c = P.champ, fr = P.y.reduce((a, b) => a + b, 0);
    const top = alerts()[0], tt = top && P.data.tx[top.i], v = active(), linked = top ? FT.linkedRecords(P.data, P.index, top.i, 168).filter((l) => l.i !== top.i) : [];
    const mon = monitorWith(defWin()), rs = top ? reasons(top.i, modelOf(v).model).slice(0, 4) : [], conf = linked.filter((l) => known(l.i) === 1).length;
    const jump = [['story', 'How it works'], ['worlds', 'Scenarios'], ['models', 'Results'], ['roles', 'People'], ['inside', 'Features'], ['faq', 'Questions']];
    const inside = [
      ['Find it', 'detect', ['Three detectors side by side', 'Exact reasons for every score', 'High and Medium thresholds, with missed targets marked', 'Filters, search and CSV export']],
      ['Look into it', 'case', ['Related payments in time order', '2D and 3D graph with proof on each link', 'Five traced investigation steps', 'Case file to download']],
      ['Know who it is', 'entities', ['Duplicate identities across four systems', 'Evidence for and against each match', 'A person confirms, nothing merges itself']],
      ['Watch it', 'monitor', ['Any two periods, or six ready-made ones', 'Nine inputs tested, false alarms controlled', 'Weekday-adjusted volume', 'Saved comparisons']],
      ['Improve it', 'feedback', ['Threshold lab', 'Label clock for late confirmations', 'Random checks of payments that raised no alert', 'Retrained challenger, approval, rollback']],
      ['Test it', 'lab', ['Busy season, new scam, or both', 'Your own seed, length and strength', 'All three compared in one table', 'PaySim CSV upload on the Overview page']],
    ];
    const faq = [
      ['Is this real bank data?', 'No. A simulator creates the payments, customers and frauds. The same seed always gives the same month.'],
      ['Why does the score drop on the newest days?', 'In the default month a scam the detector has barely seen starts on day 22. The drop is what Drishti is built to notice. In the lab you can switch that scam off and compare.'],
      ['How do you avoid cheating with future data?', 'Each feature reads earlier payments only, the days are never shuffled, and a label counts only after it would have arrived.'],
      ['Does a red line in the graph prove fraud?', 'No. It means a payment on that link was confirmed as fraud. Families share phones and many people pay the same shop.'],
      ['What if there are too few confirmed frauds?', 'Drishti says there is not enough evidence and draws no conclusion.'],
      ['Can the model change on its own?', 'No. Someone proposes, a different risk lead approves, and only then can it be made active. Every step is logged.'],
      ['Is there an AI chatbot inside?', 'No. The investigation steps are fixed rules, so the same case always gives the same answer.'],
      ['Could a bank use this tomorrow?', 'Not yet. It needs a server, real sign-in and testing on real data.'],
    ];
    const row = (n, h, p, href, cta, visual) => `<article class="lp-row"><div><div class="lp-num">${n}</div><h3>${h}</h3><p>${p}</p><a class="lp-link" href="${href}">${cta} →</a></div><div class="lp-visual">${visual}</div></article>`;
    const caseUrl = tt ? '#/case/' + esc(tt.id) : '#/detect';
    return `<header class="lp-head"><div class="wrap"><a class="lp-brand" href="#/home"><svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="16" fill="#f0a94e"/><path d="M5 16s4-7 11-7 11 7 11 7-4 7-11 7S5 16 5 16z" stroke="#2b1126" stroke-width="2.2" fill="none"/><circle cx="16" cy="16" r="3.4" fill="#2b1126"/></svg>Drishti</a>
        <nav aria-label="On this page">${jump.map(([k, l]) => `<button data-act="jump" data-to="${k}">${l}</button>`).join('')}</nav><button class="lp-theme" data-act="theme" aria-label="Switch light or dark">◐</button><a class="lp-btn" href="#/overview">Open app</a></div></header>
      <section class="lp-hero"><div class="wrap"><div><p class="lp-kicker">Team Cipher, WCE Hackathon 2027</p><h1>Fraud changes its habits. <em>Drishti notices.</em></h1>
        <p class="lp-lead">Spot risky payments. Follow the money. Tell a busy season from a new scam. And never let a model change without a person saying yes.</p>
        <div class="row"><a class="lp-btn" href="#/overview">Open the app</a><button class="lp-btn ghost" data-act="tour">Take the tour</button></div><p class="lp-note">Simulated payments. Nothing to install, nothing leaves your browser.</p></div>
        <figure class="lp-chart"><figcaption>Frauds our first model caught and missed, day by day</figcaption>${catchChart()}${FT.CUSTOM ? '' : '<p>At the dotted line the month changes. Watch what happens to the orange bars.</p>'}</figure></div>
        <div class="wrap lp-stats"><div><b>${P.data.tx.length.toLocaleString('en-IN')}</b>payments in this month</div><div><b>${fr}</b>of them are fraud</div><div><b>${FT.FEATURES.length}</b>signals read per payment</div><div><b>2</b>people needed to change the model</div></div></section>
      <section class="lp-sec" id="story"><div class="wrap"><h2>One payment, start to finish</h2><p class="lp-sub">Everything below is live. It comes from the data loaded right now.</p>
        ${tt ? row(1, 'An alert goes up', `${esc(tt.from)} sends <b>${money(tt.amount)}</b> to ${esc(tt.to)} on ${when(tt)}. Out of ${P.split.test.length.toLocaleString()} recent payments, this one scores highest. Drishti lists exactly why.`, '#/detect', 'See all alerts', `<b>${esc(tt.id)}</b> ${bandChip(top.band)}<div style="margin-top:12px">${ch.hbars(rs.map((r) => ({ label: r.label, value: r.c, color: '#d9822b' })), (z) => '+' + z.toFixed(1))}</div>`)
          + row(2, 'The analyst follows the money', `${linked.length} other payments touch the same people or phone within a week. ${conf} are already confirmed fraud. Every line on the map names the payments behind it.`, caseUrl, 'Open this case', '<div id="homeGraph"></div><small>Blue is an account, purple a phone, green a shop. A red ring received confirmed fraud.</small>') : ''}
        ${mon.error ? '' : row(3, 'Is it one bad payment, or is something changing?', `${esc(mon.headline)}. ${esc(mon.action)} Drishti compares two periods and keeps "customers changed" separate from "the detector got worse".`, '#/monitor', 'Compare any two periods', `<b>Share of fraud caught</b><p class="small mute">Days ${C.trainEnd + 1} to ${C.valEnd}</p>${ciBar(mon.a.recall, '#7a2e62')}<p class="small mute">Days ${C.valEnd + 1} to ${C.days}</p>${ciBar(mon.b.recall, '#d9822b')}<p class="small">Based on ${mon.a.positives} and ${mon.b.positives} confirmed frauds. The bar shows how sure we can be.</p>`)}
        ${row(4, 'People decide what happens next', 'The analyst\'s verdict helps train a challenger. It is tested on days it never saw. Then someone other than the proposer has to approve it, and it can always be rolled back.', '#/feedback', 'See verdicts and approvals', '<ol class="lp-steps"><li><b>Analyst</b> records a verdict</li><li><b>Drishti</b> trains and tests a challenger</li><li><b>Analyst</b> submits it with the results</li><li><b>Risk lead</b> approves or rejects</li><li><b>Everyone</b> can read the log</li></ol>')}</div></section>
      <section class="lp-sec tint" id="worlds"><div class="wrap"><h2>Pick a month and see what it says</h2><p class="lp-sub">Load one and the whole app switches to it.</p><div class="grid g3">${Object.entries(FT.SCENARIOS).map(([k, x]) => `<button class="lp-world" data-act="loadworld" data-id="${k}"><h3>${x.name}</h3><p>${x.about}</p><span>${!FT.CUSTOM && P.data.scenario.id === k ? 'Loaded now' : 'Load this month →'}</span></button>`).join('')}</div><p style="margin-top:16px"><a class="lp-link" href="#/lab">Set your own seed, length and strength →</a></p></div></section>
      <section class="lp-sec" id="models"><div class="wrap"><h2>The results, good and bad</h2><p class="lp-sub">Newest days only. No detector saw them while learning.</p><div class="tw"><table><tr><th>Detector</th><th>Frauds caught</th><th>Alerts raised</th><th>Alerts that were right</th><th>PR-AUC before</th><th>PR-AUC on newest days</th></tr>${['lr', 'boost', 'rules'].map((k) => { const x = e[k].test.med; return `<tr><td><b>${modelName(k)}</b>${k === c ? ' <span class="chip ok">first champion</span>' : ''}</td><td>${x.tp} of ${x.tp + x.fn}</td><td>${x.alerts}</td><td>${pct(x.precision, 0)}</td><td>${e[k].val.pr.toFixed(2)}</td><td>${e[k].test.pr.toFixed(2)}</td></tr>`; }).join('')}</table></div><p class="mute">${scenarioNote()} Guessing at random would score about ${e.lr.test.base.toFixed(2)}. The champion was chosen before these days were opened, so we kept it even where another detector did better.</p></div></section>
      <section class="lp-sec tint" id="roles"><div class="wrap"><h2>Who does what</h2><div class="tw"><table><tr><th></th><th>Drishti</th><th>Analyst</th><th>Risk lead</th></tr><tr><td><b>A suspicious payment</b></td><td>Scores it and lists the reasons</td><td>Checks the links and records a verdict</td><td>Can review it too</td></tr><tr><td><b>Something changed</b></td><td>Compares periods and says how sure it is</td><td>Looks at missed fraud</td><td>Checks with the business</td></tr><tr><td><b>A better model</b></td><td>Trains and tests a challenger on separate days</td><td>Submits it with a reason</td><td>Approves or rejects, never their own</td></tr><tr><td><b>It went wrong</b></td><td>Keeps every version and log entry</td><td>Reports it</td><td>Rolls back</td></tr></table></div></div></section>
      <section class="lp-sec" id="inside"><div class="wrap"><h2>Everything inside</h2><div class="lp-inside">${inside.map(([n, r, xs]) => `<a href="#/${r}"><h3>${n}</h3><ul>${xs.map((x) => `<li>${x}</li>`).join('')}</ul></a>`).join('')}</div></div></section>
      <section class="lp-sec tint" id="care"><div class="wrap grid g2"><div><h2>What we were careful about</h2><ul><li>A score or a link only suggests where to look.</li><li>Labels that have not arrived are left out, never counted as "not fraud".</li><li>The investigator sees nothing a real one could not know.</li><li>No model goes live because software said so.</li></ul></div><div><h2>What it is not</h2><ul><li>Not tested on a real bank. Expect different numbers there.</li><li>Not secure storage. Sign-in and decisions are for the demo.</li><li>Not a chatbot. The investigation steps follow rules you can read.</li></ul></div></div></section>
      <section class="lp-sec" id="faq"><div class="wrap narrow"><h2>Questions people ask</h2>${faq.map(([q, a]) => `<details class="faq"><summary><b>${q}</b></summary><p>${a}</p></details>`).join('')}</div></section>
      <section class="lp-end"><div class="wrap"><h2>See it catch something.</h2><div class="row"><a class="lp-btn" href="${caseUrl}">Open the top alert</a><a class="lp-btn ghost" href="#/method">Read how it works</a><a class="lp-btn ghost" href="https://github.com/Yash-kitcoek/WCE-Hackthone">Code on GitHub</a></div><p class="lp-note">Drishti by Team Cipher, Kolhapur Institute of Technology. WCE Hackathon 2027, problem statement 1.</p></div></section>`;
  }

  // Sidebar context: monitor status, labels, work left
  function sideContext() {
    const m = monitorWith(defWin()), lv = S.latestVerdicts(), A = alerts(), open = A.filter((a) => !lv[P.data.tx[a.i].id]), wait = P.data.tx.reduce((n, t, i) => n + (known(i) === null ? 1 : 0), 0), pend = S.s.proposals.filter(FT.gov.open).length;
    return `<div><h4>Detector health</h4><a href="#/monitor"><span class="dot ${m.error ? 'warn' : m.level}"></span>${esc(m.error ? 'Not compared yet' : m.headline)}</a></div>
      <div><h4>Labels, day ${Math.floor(clock() / 24)}</h4><a href="#/feedback">${wait ? wait.toLocaleString() + ' still to arrive' : 'All arrived'}</a></div>
      <div><h4>Waiting for you</h4><a href="#/feedback">${pend ? pend + ' model change(s) to decide' : 'No model change to decide'}</a></div>
      <div><h4>Open alerts (${open.length} of ${A.length})</h4>${open.slice(0, 5).map((a) => { const t = P.data.tx[a.i]; return `<a class="case" href="#/case/${esc(t.id)}"><span><span class="dot ${a.band === 'High' ? 'bad' : 'warn'}"></span>${esc(t.id)}</span><span>${money(t.amount)}</span></a>`; }).join('') || 'All reviewed'}</div>`;
  }
  function render() {
    const [r, arg] = location.hash.replace(/^#\/?/, '').split('/');
    const route = r || 'home';
    document.body.classList.toggle('landing', route === 'home');
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === route));
    const V = { home: vHome, overview: vOverview, detect: vDetect, case: () => vCase(arg), monitor: vMonitor, feedback: vFeedback, entities: vEntities, lab: vLab, method: vMethod }[route] || vOverview;
    try { view.innerHTML = V(); } catch (err) { console.error(err); view.innerHTML = `<div class="banner bad"><b>Something went wrong rendering this view.</b>${esc(err.message)}</div>`; }
    if (route === 'case') afterCase();
    if (route === 'home') homeGraph();
    setUserBtn(); $('#ctx').innerHTML = sideContext();
    $('#scnChip').textContent = FT.CUSTOM ? 'Uploaded file' : scenarioName() + ' · synthetic'; $('#verChip').textContent = 'Model v' + active().v;
    view.querySelectorAll('tr.click').forEach((r) => { r.tabIndex = 0; }); // rows open with Enter as well as a click
  }
  function rerender() { const y = window.scrollY; render(); window.scrollTo(0, y); }

  // ---------- events ----------
  function signIn() {
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="card"><h3>Sign in (demo identity)</h3><p class="small mute">Roles show human oversight: analysts record verdicts and propose changes; a risk lead approves them, and cannot approve their own proposal. This is not real authentication.</p>
      <div class="row"><button class="btn" data-q="Asha Patil|analyst">Asha · Analyst</button><button class="btn" data-q="Rahul Joshi|lead">Rahul · Risk lead</button><button class="btn" data-q="Guest|viewer">Guest · Viewer</button></div>
      <div class="row" style="margin-top:10px"><input type="text" id="un" placeholder="Your name" style="flex:1"><select id="ur"><option value="analyst">Analyst</option><option value="lead">Risk lead</option><option value="viewer">Viewer</option></select></div>
      <div class="row" style="margin-top:12px"><button class="btn" data-c="1">Cancel</button>${S.s.user ? '<button class="btn" data-o="1">Sign out</button>' : ''}<span class="sp"></span><button class="btn pri" data-s="1">Sign in</button></div></div>`;
    const done = (name, role) => { S.s.user = { name, role }; S.save(); S.audit('sign-in', `${name} as ${role}`); m.remove(); rerender(); FT.toast(`Signed in as <b>${esc(name)}</b>`, 'ok'); };
    m.onclick = (e) => {
      const q = e.target.closest('[data-q]'); if (q) { const [n, r] = q.dataset.q.split('|'); return done(n, r); }
      if (e.target.dataset.c || e.target === m) return m.remove();
      if (e.target.dataset.o) { S.audit('sign-out', S.s.user.name); S.s.user = null; S.save(); m.remove(); return rerender(); }
      if (e.target.dataset.s) { const n = $('#un').value.trim(); if (n.length < 2) return FT.toast('Enter a name (2+ characters)', 'bad'); done(n.slice(0, 40), $('#ur').value); }
    };
    document.body.appendChild(m); setTimeout(() => $('#un') && $('#un').focus(), 50);
  }
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  // Runs a governed step and shows the reason when it is refused
  function governed(fn) { try { fn(); S.save(); rerender(); } catch (err) { FT.toast(esc(err.message), 'bad'); } }
  function busy(el, text, fn) { el.disabled = true; el.textContent = text; setTimeout(() => { try { fn(); } catch (err) { console.error(err); FT.toast(esc(err.message), 'bad'); } rerender(); }, 30); }
  view.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]'); if (go && !e.target.closest('a,button')) { location.hash = go.dataset.go; return; }
    const tb = e.target.closest('[data-tab]'); if (tb) { st.tab = tb.dataset.tab; return rerender(); }
    const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT') return;
    const act = b.dataset.act;
    if (act === 'tour') tour(0);
    if (act === 'toloop') { e.preventDefault(); $('#loop').scrollIntoView({ behavior: 'smooth' }); }
    if (act === 'signin') signIn();
    if (act === 'theme') $('#themeBtn').click();
    if (act === 'loadworld') { const id = b.dataset.id; b.querySelector('span').textContent = 'Loading…'; setTimeout(() => { loadScenario(FT.scenarioConfig({ id })); location.hash = '#/overview'; FT.toast(`Loaded <b>${FT.SCENARIOS[id].name}</b>. Every page now uses it.`, 'ok'); }, 30); }
    if (act === 'jump') $('#' + b.dataset.to).scrollIntoView({ behavior: 'smooth' });
    if (act === 'pg') { st.page += +b.dataset.d; rerender(); }
    if (act === 'csv') { const lv = S.latestVerdicts(); download('drishti_alerts.csv', FT.toCsv([['txn_id', 'time', 'type', 'amount', 'from', 'to', 'device', 'score', 'band', 'verdict']].concat(alerts(st.awin).map((a) => { const t = P.data.tx[a.i]; return [t.id, when(t), t.type, t.amount, t.from, t.to, t.device, +a.score.toFixed(5), a.band, lv[t.id] ? lv[t.id].verdict : '']; }))), 'text/csv'); }
    if (act === 'casejson') { const c = caseFile(); download(c.caseId + '.json', JSON.stringify(c, null, 2)); S.audit('export', 'Case file for ' + c.transaction.id); }
    if (act === 'casecsv') { const c = caseFile(); download(c.caseId + '_timeline.csv', FT.toCsv([['txn_id', 'time', 'type', 'amount', 'from', 'to', 'device', 'score', 'why_linked', 'label']].concat(c.timeline.map((x) => [x.id, x.time, x.type, x.amount, x.from, x.to, x.device, +x.score.toFixed(5), x.linkedBy.join('; '), x.label]))), 'text/csv'); S.audit('export', 'Timeline for ' + c.transaction.id); }
    if (act === 'openaudit') st.tab = 'audit';
    if (act === 'pickscn') { st.cfg.id = b.dataset.id; rerender(); }
    if (act === 'runscn') { const cfg = FT.scenarioConfig(st.cfg); busy(b, 'Running…', () => { loadScenario(cfg); FT.toast(`Loaded <b>${FT.SCENARIOS[cfg.id].name}</b>, seed ${cfg.seed}. Every page now uses it.`, 'ok'); }); }
    if (act === 'cmpscn') { const cfg = FT.scenarioConfig(st.cfg); st.cfg = cfg; busy(b, 'Comparing…', () => { const now = C.days; FT.setDays(cfg.days); try { st.cmp = Object.keys(FT.SCENARIOS).map((id) => scenarioSummary(Object.assign({}, cfg, { id }))); } finally { FT.setDays(now); } }); }
    if (act === 'lateclock') { S.s.clockH = (C.days + maxDelay()) * 24; S.audit('label-clock', 'Day ' + S.s.clockH / 24); compareFb(); rerender(); }
    if (act === 'vsel') { st.verdictSel = b.dataset.v; const note = $('#vnote') && $('#vnote').value; rerender(); if (note) $('#vnote').value = note; }
    if (act === 'vsave') {
      if (!S.can('verdict')) return signIn();
      const t = P.data.tx[st.caseIdx], note = $('#vnote').value.trim().slice(0, 500);
      S.addVerdict(t.id, st.verdictSel, note, 'human', active().v); st.verdictSel = null;
      FT.toast(`Verdict recorded for <b>${esc(t.id)}</b>. It is appended to the log and cannot be edited.`, 'ok'); rerender();
    }
    if (act === 'agents') runAgents(true);
    if (act === 'g3d') { st.g3d = b.dataset.v === '1'; afterCase(); document.querySelectorAll('[data-act=g3d]').forEach((x) => x.classList.toggle('on', x === b)); }
    if (act === 'copysum') { if (!st.summary) runAgents(false); navigator.clipboard && navigator.clipboard.writeText(st.summary).then(() => FT.toast('Evidence summary copied', 'ok'), () => FT.toast('Copy blocked by the browser', 'bad')); }
    if (act === 'preset') { Object.assign(st.mon, presets()[+b.dataset.p][1]); rerender(); }
    if (act === 'pickfeat') { st.mon.feat = b.dataset.f; rerender(); }
    if (act === 'savedrift') {
      if (!S.can('verdict')) return signIn();
      const m = st.mon, r = monitorWith(m); if (r.error) return;
      const x = r.feats.find((z) => z.k === m.feat), a = `days ${m.a0 + 1}-${m.a1}`, bb = `days ${m.b0 + 1}-${m.b1}`;
      S.s.driftLog.push({ at: new Date().toISOString(), by: S.s.user.name, a, b: bb, feat: x.name, psi: x.psi, headline: r.headline, level: r.level, ver: active().v });
      S.audit('drift-log', `${a} vs ${bb}: ${r.headline}`, { status: r.status, positives: [r.a.positives, r.b.positives], shifted: r.shifted });
      FT.toast('Comparison saved to the drift log', 'ok'); rerender();
    }
    if (act === 'simulate') {
      const lv = S.latestVerdicts(), r = FT.rng(7 + S.s.verdicts.length), pick = alerts().filter((a) => !lv[P.data.tx[a.i].id]).slice(0, 25);
      pick.forEach((a) => { const truth = P.y[a.i], u = r(); const v = u < 0.1 ? 'review' : u < 0.95 ? (truth ? 'suspicious' : 'legit') : truth ? 'legit' : 'suspicious'; S.addVerdict(P.data.tx[a.i].id, v, 'Simulated reviewer (about 85% accurate)', 'simulated', active().v); });
      S.audit('simulate', `${pick.length} simulated reviewer verdicts added`); FT.toast(`${pick.length} simulated verdicts added (marked "simulated")`, 'ok'); rerender();
    }
    if (act === 'lowsample') {
      const v = active(), sc = modelOf(v).scores, r = FT.rng(11 + S.s.lowSample.length), lv = S.latestVerdicts();
      const pool = P.split.test.filter((k) => sc[k] < v.medium && !lv[P.data.tx[k].id]), pick = [];
      while (pick.length < 30 && pool.length) pick.push(P.data.tx[pool.splice(r.int(pool.length), 1)[0]].id); // uniform, without replacement
      S.s.lowSample = (S.s.lowSample || []).concat(pick); S.audit('low-sample', `${pick.length} random low-score payments sent for review`);
      FT.toast(`${pick.length} random low-score payments added to the review sample`, 'ok'); rerender();
    }
    if (act === 'lowsim') {
      const lv = S.latestVerdicts(), r = FT.rng(13 + S.s.verdicts.length), idOf = {}; P.data.tx.forEach((t, k) => (idOf[t.id] = k));
      const todo = (S.s.lowSample || []).filter((id) => !lv[id]);
      todo.forEach((id) => { const truth = P.y[idOf[id]], u = r(); S.addVerdict(id, u < 0.97 ? (truth ? 'suspicious' : 'legit') : truth ? 'legit' : 'suspicious', 'Simulated reviewer on low-score sample', 'simulated'); });
      S.audit('simulate', `${todo.length} simulated verdicts on the low-score sample`); rerender();
    }
    if (act === 'exportlog') download('drishti_verdicts.json', JSON.stringify(S.s.verdicts, null, 2));
    if (act === 'exportaudit') download('drishti_audit.json', JSON.stringify({ audit: S.s.audit, versions: S.s.versions, proposals: S.s.proposals, driftLog: S.s.driftLog }, null, 2));
    if (act === 'labreset') { st.lab.medium = P.th[st.lab.model].medium; st.lab.high = P.th[st.lab.model].high; rerender(); }
    if (act === 'propose' || act === 'proposefb') {
      if (!S.can('propose')) return signIn();
      const v = active(), cur = modelOf(v).scores, pick = (e) => ({ pr: e.pr, roc: e.roc, recall: e.recall, precision: e.precision, f1: e.f1, alerts: e.alerts });
      governed(() => {
        let cand, ev;
        if (act === 'proposefb') {
          const k = st.fbRes, h = k.hold;
          cand = { model: 'fb', medium: k.th.medium, high: k.th.high, meta: k.meta, rationale: `Retrained on days ${k.meta.trainDays.join('-')} with labels that had arrived and ${k.meta.fromVerdicts} reviewer verdict(s).` };
          ev = { on: `Holdout days ${h.days.join('-')}`, positives: h.positives, enough: h.enough, before: pick(h.champ), after: pick(h.chal) };
        } else {
          const ix = P.split.test.filter((i) => known(i) !== null), after = FT.evaluate(P.scores[st.lab.model], P.y, ix, st.lab.medium);
          cand = { model: st.lab.model, medium: st.lab.medium, high: st.lab.high, meta: S.s.versions[0].meta, rationale: $('#rat').value.trim().slice(0, 500) };
          ev = { on: 'Test days, arrived labels', positives: after.positives, enough: after.positives >= FT.monitor.MIN_POSITIVES, before: pick(FT.evaluate(cur, P.y, ix, v.medium)), after: pick(after) };
        }
        const p = FT.gov.propose(S.s, cand, ev, S.s.user);
        S.audit('propose', `Proposal ${p.id}: ${modelName(p.model)}, Medium ${p.medium.toFixed(4)}, High ${p.high.toFixed(4)}`, { evaluation: ev, meta: cand.meta });
        st.tab = 'gov'; FT.toast(`Proposal ${p.id} was evaluated and now waits for another risk lead.`, 'ok');
      });
    }
    if (act === 'approve' || act === 'reject') governed(() => {
      const p = S.s.proposals.find((x) => x.id === +b.dataset.id), to = act === 'approve' ? 'approved' : 'rejected';
      FT.gov.move(p, to, S.s.user); S.audit(act, `Proposal ${p.id} ${to}`); FT.toast(act === 'approve' ? `Proposal ${p.id} approved. It is not active until you press "Make active".` : `Proposal ${p.id} rejected.`, 'ok');
    });
    if (act === 'promote' && confirm('Make this the active model? Every alert will be scored again.')) governed(() => {
      const nv = FT.gov.promote(S.s, +b.dataset.id, S.s.user); S.audit('promote', `Proposal ${b.dataset.id} is now version ${nv.v} (${modelName(nv.model)})`, { version: nv.v, meta: nv.meta }); st.lab = null; FT.toast(`Version ${nv.v} is active. Alerts were scored again.`, 'ok');
    });
    if (act === 'rollback' && confirm('Go back to version ' + b.dataset.v + '?')) governed(() => {
      const nv = FT.gov.rollback(S.s, +b.dataset.v, S.s.user); S.audit('rollback', `Version ${nv.restores} restored as version ${nv.v}`, { version: nv.v, restores: nv.restores }); st.lab = null; FT.toast(`Version ${nv.restores} is active again, as version ${nv.v}.`, 'ok');
    });
    if (act === 'train') { const cutDay = +$('#cut').value; busy(b, 'Training…', () => {
      const at = new Date().toISOString(), r = FT.trainChallenger(P, cutDay, S.latestVerdicts()); r.meta.labelsAt = at;
      fbCache[cutDay + '|' + at] = { model: r.model, scores: r.scores }; st.fbRes = r; compareFb();
      S.audit('challenger', `${modelName('fb')}: trained on days ${r.meta.trainDays.join('-')}, calibrated on days ${r.meta.calibDays.join('-')}, tested on days ${r.hold.days.join('-')}`, r.meta);
    }); }
    if (act === 'er') { S.s.er[b.dataset.k] = b.dataset.d; S.audit('entity', `${b.dataset.k} ${b.dataset.d}`); S.save(); rerender(); }
    if (act === 'print') window.print();
    if (act === 'backdemo') busy(b, 'Loading…', () => loadScenario(FT.scenarioConfig()));
  });
  // Champion and challenger on the same untouched days, with the labels that have arrived by the label clock
  function compareFb() { const v = active(), r = st.fbRes; if (!r) return; r.champV = v.v; r.hold = FT.compareOnHoldout(P, r.meta.cutDay, { scores: modelOf(v).scores, medium: v.medium }, { scores: r.scores, medium: r.th.medium }, known); }
  const maxDelay = () => (FT.CUSTOM ? 10 : P.data.scenario.labelDelayDays);
  // Swaps in a dataset and clears everything derived from the old one. Each dataset keeps its own saved decisions.
  function useData(data, key, custom) {
    P = FT.runPipeline(data); FT.CUSTOM = custom; custByAcct = {}; P.data.customers.forEach((c) => (custByAcct[c.account] = c)); fbCache = {};
    Object.assign(st, { page: 0, lab: null, fbRes: null, caseIdx: null, graph: null, paths: null, trace: null, summary: null, verdictSel: null, cfg: null, cmp: null, find: '', mon: Object.assign({ feat: 'amount' }, defWin()) });
    const old = S.s; S.KEY = key; S.load(); if (old) { S.s.user = old.user; S.s.theme = old.theme; }
    initVersions(); S.save(); if (S.problem) FT.toast(esc(S.problem), 'bad');
  }
  function loadScenario(cfg) {
    FT.setDays(cfg.days); useData(FT.generate(cfg), 'drishti.v2.' + FT.hash(JSON.stringify(cfg)), null);
    try { localStorage.setItem('drishti.scenario', JSON.stringify(cfg)); } catch (e) { /* storage blocked: the default loads next time */ }
  }
  function loadCsv(file) {
    const msg = (m) => { const el = $('#csvmsg'); if (el) el.textContent = m; }, fail = (m) => { msg(''); const el = $('#csverr'); if (el) el.textContent = m; FT.toast(esc(m), 'bad'); };
    if (file.size > FT.CSV_LIMITS.bytes) return fail(`The file is larger than ${FT.CSV_LIMITS.bytes / 1e6} MB. Use a sample, such as the first 150,000 rows.`);
    msg('Reading…'); const rd = new FileReader();
    rd.onerror = () => fail('The file could not be read.');
    rd.onload = () => setTimeout(() => {
      const now = C.days;
      try {
        const res = FT.parsePaySim(String(rd.result));
        if (res.days < 10) throw new Error(`The file covers ${res.days} day(s). At least 10 are needed to train, tune and test on separate days.`);
        FT.setDays(res.days);
        const goLive = C.valEnd * 24, has = (a, b, h) => res.data.tx.some((t) => t.day >= a && t.day < b && t.fraud && t.labelAt <= h);
        if (!has(0, C.trainEnd, goLive) || !has(C.trainEnd, C.valEnd, goLive) || !has(C.valEnd, C.days, Infinity)) throw new Error('Training, validation and test days each need at least one confirmed fraud. Include more hours.');
        msg('Training…'); localStorage.removeItem('drishti.v2.csv');
        useData(res.data, 'drishti.v2.csv', { name: file.name.slice(0, 80), rows: res.data.tx.length, skipped: res.skipped, errors: res.errors });
        S.audit('dataset', `Loaded ${file.name.slice(0, 80)}: ${res.data.tx.length} rows, ${res.skipped} skipped`);
        FT.toast(`Loaded <b>${esc(FT.CUSTOM.name)}</b>: ${FT.CUSTOM.rows.toLocaleString()} rows${res.skipped ? ', ' + res.skipped + ' skipped' : ''}. Every page now uses it.`, 'ok');
        location.hash = '#/overview'; render();
      } catch (err) { FT.setDays(now); fail(err.message); }
    }, 30);
    rd.readAsText(file);
  }
  // Clears only Drishti's own entries, then starts from the default scenario
  function resetDemo() {
    if (!confirm('Reset the demo? This deletes every verdict, proposal, version and log entry Drishti saved in this browser. It cannot be undone.')) return;
    Object.keys(localStorage).filter((k) => k.startsWith('drishti.')).forEach((k) => localStorage.removeItem(k));
    S.s = null; loadScenario(FT.scenarioConfig()); applyTheme(); st.tab = 'compare'; location.hash = '#/overview'; render(); FT.toast('Demo reset. Everything is back to the start.', 'ok');
  }
  view.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.act === 'csvload' && t.files[0]) return loadCsv(t.files[0]);
    if (t.dataset.cfg) st.cfg[t.dataset.cfg] = t.value;
    if (t.dataset.set) { st[t.dataset.set] = /^(hops|win)$/.test(t.dataset.set) ? +t.value : t.value; st.page = 0; rerender(); }
    if (t.dataset.mon) { st.mon[t.dataset.mon] = t.dataset.mon === 'feat' ? t.value : +t.value; rerender(); }
    if (t.dataset.lab === 'model') { st.lab = { model: t.value, medium: P.th[t.value].medium, high: P.th[t.value].high }; rerender(); }
    if (t.dataset.act === 'clock') { S.s.clockH = +t.value; S.save(); S.audit('label-clock', 'Day ' + t.value / 24); compareFb(); rerender(); }
  });
  view.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.lab === 'medium' || t.dataset.lab === 'high') { st.lab[t.dataset.lab] = Math.pow(10, +t.value); clearTimeout(st.lt); st.lt = setTimeout(() => { const rat = $('#rat') && $('#rat').value; rerender(); if (rat) $('#rat').value = rat; }, 120); }
  });
  view.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('tr.click')) e.target.click(); });
  $('#q').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return; const q = e.target.value.trim().toUpperCase(); if (!q) return;
    const sc = modelOf(active()).scores;
    let t = P.data.tx.find((x) => x.id === q || x.id === 'T' + q.replace(/^T/, '').padStart(6, '0'));
    if (!t && P.index[q]) { const best = P.index[q].slice().sort((a, b) => sc[b] - sc[a])[0]; t = P.data.tx[best]; FT.toast(`Showing the highest-scored transaction involving <b>${esc(q)}</b>`); }
    if (t) location.hash = '#/case/' + t.id; else FT.toast(`Nothing found for <b>${esc(q)}</b>. Try T000123, A50012, D70010 or M30005.`, 'bad');
  });
  $('#userBtn').onclick = signIn;
  $('#tourBtn').onclick = () => tour(0);
  $('#resetBtn').onclick = resetDemo;
  const applyTheme = () => document.documentElement.setAttribute('data-theme', S.s.theme || 'light');
  $('#themeBtn').onclick = () => { S.s.theme = S.s.theme === 'light' ? 'dark' : 'light'; S.save(); applyTheme(); };
  window.addEventListener('hashchange', () => { st.verdictSel = null; render(); window.scrollTo(0, 0); });

  // ---------- boot ----------
  setTimeout(() => {
    try {
      let saved = null; try { saved = JSON.parse(localStorage.getItem('drishti.scenario')); } catch (e) { /* unreadable: use the default */ }
      const t0 = performance.now(); loadScenario(FT.scenarioConfig(saved)); applyTheme();
      console.info(`Drishti ready in ${Math.round(performance.now() - t0)} ms`);
      $('#loading').remove(); render();
    } catch (err) { console.error(err); $('#loading').innerHTML = `<div role="alert"><b>Drishti could not start</b><div class="mute">${esc(err.message)}</div></div>`; }
  }, 30);
})();
