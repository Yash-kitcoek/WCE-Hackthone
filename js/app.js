// Drishti UI: hash router + views. All state lives in memory (pipeline) and localStorage (decisions).
(function () {
  const S = FT.store, C = FT.CONFIG, M = FT.metrics, D = FT.drift, ch = FT.chart;
  const $ = (s) => document.querySelector(s), view = $('#view');
  const esc = ch.esc, pct = (v, d) => (v * 100).toFixed(d == null ? 1 : d) + '%';
  const money = (v) => '₹' + Math.round(v).toLocaleString('en-IN');
  const dayDate = (d) => new Date(C.startDate + d * 864e5).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  const when = (t) => dayDate(t.day) + ' ' + String(t.hour).padStart(2, '0') + ':00';
  let P, custByAcct = {}, fbCache = {};
  const st = { band: 'all', type: 'all', status: 'all', awin: 'test', page: 0, hops: 2, win: 168, mon: { a0: 7, a1: C.valEnd, b0: C.valEnd, b1: C.days, feat: 'amount' }, lab: null, labModel: null, fbRes: null, tab: 'compare', erBand: 'all', pick: null, verdictSel: null };

  FT.toast = (msg, kind) => { const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.innerHTML = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3800); };

  // ---------- model / version helpers ----------
  const clock = () => (S.s.clockH == null ? C.days * 24 : S.s.clockH);
  const known = (i) => (P.data.tx[i].labelAt <= clock() ? P.y[i] : null);
  const active = () => S.s.versions.find((v) => v.active);
  function verdictsUpTo(iso) { const m = {}; S.s.verdicts.forEach((v) => { if (!iso || v.at <= iso) m[v.caseId] = v; }); return m; }
  function modelOf(v) {
    if (v.model !== 'fb') return { model: P.models[v.model], scores: P.scores[v.model] };
    if (!fbCache[v.v]) { const r = FT.feedbackChallenger(P, v.fbCut, verdictsUpTo(v.fbAt)); fbCache[v.v] = { model: r.model, scores: r.scores }; }
    return fbCache[v.v];
  }
  const modelName = (k) => ({ lr: 'Logistic regression', boost: 'Boosted stumps', rules: 'Transparent rules', fb: 'Feedback-informed boosted stumps' }[k] || k);
  function initVersions() {
    if (S.s.versions.length) return;
    S.s.versions = [
      { v: 1, model: 'lr', medium: P.th.lr.medium, high: P.th.lr.high, status: 'baseline', active: false, approvedBy: '-', rationale: 'Baseline logistic regression' },
      { v: 2, model: P.champ, medium: P.th[P.champ].medium, high: P.th[P.champ].high, status: 'champion', active: true, approvedBy: 'Initial offline selection', rationale: 'Highest validation PR-AUC; thresholds frozen on validation' },
    ];
    S.audit('init', `Version #2 (${modelName(P.champ)}) set as champion from offline evaluation`);
  }
  function alerts(win) {
    const v = active(), s = modelOf(v).scores, out = [];
    (win === 'both' ? P.split.val.concat(P.split.test) : P.split[win || 'test']).forEach((i) => { if (s[i] >= v.medium) out.push({ i, score: s[i], band: s[i] >= v.high ? 'High' : 'Medium' }); });
    return out.sort((a, b) => b.score - a.score);
  }
  const bandOf = (score, v) => (score >= v.high ? 'High' : score >= v.medium ? 'Medium' : 'Low');
  const bandChip = (b) => `<span class="chip ${b === 'High' ? 'bad' : b === 'Medium' ? 'warn' : ''}">${b}</span>`;
  const vChip = (v) => (!v ? '<span class="mute small">—</span>' : `<span class="chip ${v.verdict === 'suspicious' ? 'bad' : v.verdict === 'legit' ? 'ok' : 'warn'}">${{ suspicious: 'Suspicious', legit: 'Likely legitimate', review: 'Needs review' }[v.verdict]}</span>`);
  const labelChip = (i) => { const k = known(i); return k === null ? '<span class="chip" title="Label not matured yet (delayed feedback)">pending</span>' : k ? '<span class="chip bad">fraud</span>' : '<span class="chip ok">legit</span>'; };

  function reasonText(f, x, t) {
    const n = (v) => Math.round(Math.expm1(v));
    return [
      `Amount ${money(t.amount)}`, `Moves ${pct(Math.min(1, x[1]), 0)} of the balance`, `Drains ${pct(Math.min(1, x[1]), 0)} of the balance`, 'Transfer to another account', 'Cash-out',
      `New device ${t.device} for this sender`, `Device used by ${n(x[6])} other account(s) this week`, 'First payment to this receiver',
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
      <div class="row"><label class="btn pri" style="cursor:pointer">⇪ Choose CSV<input type="file" accept=".csv,text/csv" data-act="csvload" hidden></label>${FT.CUSTOM ? '<button class="btn" data-act="backdemo">↺ Back to the synthetic demo</button>' : ''}<span class="small mute" id="csvmsg"></span></div></div>`;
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
    const mon = monitorCompute(...defWin(), 'amount'), days = dailyStats(), lv = S.latestVerdicts();
    const testPR = M.prAuc(sc, P.y, P.split.test), base = P.evals.lr.test.base;
    return header('Overview', 'One closed loop: flag a transaction, trace what surrounds it, watch for change, and let reviewer verdicts check the detector. Everything below is computed live in your browser.', '<span class="chip info">Synthetic · PaySim-style schema</span>') +
      `<div class="banner ${mon.level}"><b>Monitoring: ${mon.headline}</b>${mon.summary} <a href="#/monitor">Open monitor →</a></div>
      <div class="grid g4">
        ${kpi('⇅', '#1d4ed8', P.data.tx.length.toLocaleString('en-IN'), 'Transactions scored', `${C.days} days · ${P.data.customers.length} customers`)}
        ${kpi('⚑', '#c2410c', A.length, 'Live alerts (test window)', `${hi} high · ${A.length - hi} medium`)}
        ${kpi('◔', '#0e7490', testPR.toFixed(3), `PR-AUC, test · v#${v.v}`, `No-skill = ${pct(base, 2)} · ${modelName(v.model)}`)}
        ${kpi('✓', '#047857', Object.keys(lv).length, 'Cases with a verdict', `${fraudKnown} matured fraud labels`)}
      </div>
      <div class="grid g4" style="margin-top:14px">
        ${[['01 · DETECT', 'Flag it', 'Score every transaction with a time-aware model. Ranked alerts say why they fired.', 'detect'], ['02 · CONNECT', 'Trace it', 'Linked accounts, receivers and devices in time order, multi-hop graph, evidence agents.', 'case'], ['03 · MONITOR', 'Watch for change', 'Two windows, PSI/KS, matured-label performance, formal drift detectors, seasonality.', 'monitor'], ['04 · FEEDBACK', 'Learn from people', 'Append-only verdicts, threshold lab, feedback-informed challenger, four-eyes approval.', 'feedback']].map(([n, h, p, r]) => `<a class="card" href="#/${r}" style="color:inherit;text-decoration:none"><div class="loop"><div><div class="n">${n}</div><h3>${h}</h3><div class="mute small">${p}</div></div></div></a>`).join('')}
      </div>
      <div class="card" style="margin-top:14px"><h3>Daily volume, alert rate and matured fraud rate <span class="chip">active v#${v.v}</span></h3>
        ${ch.combo({ labels: days.map((_, d) => 'D' + (d + 1)), bars: [{ name: 'Transactions', values: days.map((d) => d.n), color: '#3b82f6' }], lines: [{ name: 'Alert rate', values: days.map((d) => d.al / d.n), color: '#f59e0b' }, { name: 'Matured fraud rate', values: days.map((d) => (d.mat ? d.fr / d.mat : 0)), color: '#f87171', dash: 1 }], bands: [{ from: 0, to: C.trainEnd, label: 'train', color: '#64748b' }, { from: C.trainEnd, to: C.valEnd, label: 'validation', color: '#22d3ee' }, { from: C.valEnd, to: C.days, label: 'test (live)', color: '#f472b6' }], fmtR: (z) => pct(z, 1) })}
        <p class="small mute">${FT.CUSTOM ? `Uploaded dataset <b>${esc(FT.CUSTOM.name)}</b>: device, KYC and mule fields are synthesised per account because PaySim does not include them. Label delays are simulated.` : `From day ${C.surgeDay + 1} a simulated festival surge raises legitimate volume and spend, and fraudsters switch from night-time account drains to daytime scam payments split across several mule accounts. Recent fraud labels have not matured yet (chargebacks arrive 1-10 days late), so the dashed line drops at the end. That drop is missing data, not a fall in fraud.`}</p>
      </div>
      <div class="grid g3" style="margin-top:14px">
        <div class="card"><h3>Active detector <span class="chip ok">v#${v.v} ${v.status}</span></h3><table>
          <tr><td class="mute">Model</td><td><b>${modelName(v.model)}</b></td></tr><tr><td class="mute">Medium at</td><td class="mono">${v.medium.toFixed(4)}</td></tr><tr><td class="mute">High at</td><td class="mono">${v.high.toFixed(4)}</td></tr><tr><td class="mute">Approved by</td><td>${esc(v.approvedBy)}</td></tr></table></div>
        <div class="card"><h3>Time-aware split</h3><table>
          ${['train', 'val', 'test'].map((w) => { const ix = P.split[w]; return `<tr><td><b>${{ train: 'Train', val: 'Validation', test: 'Test' }[w]}</b><div class="small mute">days ${P.data.tx[ix[0]].day + 1}-${P.data.tx[ix[ix.length - 1]].day + 1}</div></td><td>${ix.length.toLocaleString()} txns<div class="small mute">${ix.reduce((a, i) => a + P.y[i], 0)} fraud</div></td></tr>`; }).join('')}
        </table><p class="small mute">Past-only features. Thresholds frozen on validation. Post-transaction balances never used.</p></div>
        <div class="card"><h3>What this prototype does not claim</h3><ul class="tight small">
          <li>Data is simulated; metrics will not transfer to a real bank.</li><li>A drift signal, anomaly or graph link is a lead for a person, never proof of fraud or model failure.</li><li>Nothing retrains or changes thresholds automatically. A named risk lead approves every change (four-eyes).</li></ul>
          <button class="btn pri" data-act="tour">▶ Run the guided demo</button></div>
      </div>` + uploadCard();
  }

  // ---------- DETECT ----------
  function evalOn(scores, thr, idx, maturedOnly) {
    const ix = maturedOnly ? idx.filter((i) => known(i) !== null) : idx;
    return Object.assign(M.confusion(scores, P.y, ix, thr), { pr: M.prAuc(scores, P.y, ix), roc: M.rocAuc(scores, P.y, ix) });
  }
  function cmHtml(c, title) { return `<div><div class="small mute" style="margin-bottom:6px"><b>${title}</b></div><div class="cm"><div class="h"></div><div class="h">Pred. fraud</div><div class="h">Pred. legit</div><div class="h">Fraud</div><div class="tp"><b>${c.tp}</b>TP</div><div class="fn"><b>${c.fn}</b>FN</div><div class="h">Legit</div><div class="fp"><b>${c.fp}</b>FP</div><div class="tn"><b>${c.tn.toLocaleString()}</b>TN</div></div><div class="small mute" style="margin-top:6px">Precision ${pct(c.precision)} · Recall ${pct(c.recall)} · F1 ${c.f1.toFixed(2)}</div></div>`; }
  function vDetect() {
    const v = active(), mo = modelOf(v), A = alerts(st.awin), lv = S.latestVerdicts();
    const stOk = (id) => st.status === 'all' || (st.status === 'open' ? !lv[id] : !!lv[id] && lv[id].verdict === st.status);
    let rows = A.filter((a) => (st.band === 'all' || a.band === st.band) && (st.type === 'all' || P.data.tx[a.i].type === st.type) && stOk(P.data.tx[a.i].id));
    const per = 25, pages = Math.max(1, Math.ceil(rows.length / per)); st.page = Math.min(st.page, pages - 1);
    const pageRows = rows.slice(st.page * per, st.page * per + per);
    const keys = ['lr', 'boost', 'rules'];
    const imp = mo.model.kind === 'lr' ? mo.model.w.map((w, j) => ({ label: FT.FEATURES[j][1], value: w, color: w > 0 ? '#f87171' : '#34d399' })) : FT.FEATURES.map((f, j) => { let s = 0; P.split.val.forEach((i) => { const e = mo.model.explain(P.X[i]); s += Math.abs(e[j].c); }); return { label: f[1], value: s / P.split.val.length, color: '#60a5fa' }; });
    imp.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    return header('Detect', `Three detectors are trained on days 1-${C.trainEnd} only, with thresholds frozen on the validation window (days ${C.trainEnd + 1}-${C.valEnd}): <b>High</b> = precision ≥ 80%, <b>Medium</b> = recall ≥ 90%. They are then judged out-of-sample on days ${C.valEnd + 1}-${C.days}.`, `<button class="btn sm" data-act="csv">⇩ Export alerts CSV</button>`) +
      `<div class="card"><h3>Model comparison (champion vs challengers)</h3><div class="tw"><table><tr><th>Model</th><th>Val PR-AUC</th><th>Test PR-AUC</th><th>Test ROC-AUC</th><th>Test precision @Med</th><th>Test recall @Med</th><th>Test F1</th><th>Alerts / 1k</th><th></th></tr>
        ${keys.map((k) => { const e = P.evals[k]; return `<tr><td><b>${modelName(k)}</b>${k === v.model ? ' <span class="chip ok">active</span>' : ''}</td><td>${e.val.pr.toFixed(3)}</td><td>${e.test.pr.toFixed(3)}</td><td>${e.test.roc.toFixed(3)}</td><td>${pct(e.test.med.precision)}</td><td>${pct(e.test.med.recall)}</td><td>${e.test.med.f1.toFixed(2)}</td><td>${((e.test.med.alerts / e.test.med.n) * 1000).toFixed(1)}</td><td class="small mute">${k === 'rules' ? 'hand-set points' : k === 'lr' ? 'class-weighted' : '80 Newton stumps'}</td></tr>`; }).join('')}
        <tr><td class="mute">No-skill reference</td><td>${pct(P.evals.lr.val.base, 2)}</td><td>${pct(P.evals.lr.test.base, 2)}</td><td>0.500</td><td colspan="5" class="small mute">PR-AUC of a random ranker equals the fraud base rate (heavy class imbalance).</td></tr></table></div>
        <p class="small mute">Offline evaluation uses the full synthetic ground truth. Operational monitoring (Monitor tab) uses only labels that have matured by the label clock. The test window contains a new fraud tactic, so the validation-to-test drop is partly concept drift, not just overfitting.</p></div>
      <div class="card" style="margin-top:14px"><h3>Confusion matrices · ${modelName(v.model)} v#${v.v}</h3><div class="grid g3">${cmHtml(evalOn(mo.scores, v.medium, P.split.val), 'Validation @ Medium (' + v.medium.toFixed(4) + ')')}${cmHtml(evalOn(mo.scores, v.medium, P.split.test), 'Test @ Medium (' + v.medium.toFixed(4) + ')')}${cmHtml(evalOn(mo.scores, v.high, P.split.test), 'Test @ High (' + v.high.toFixed(4) + ')')}</div><p class="small mute">Medium catches more fraud with more false alerts; High gives fewer, surer alerts. Test numbers are reported, never tuned on.</p></div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h3>Precision-recall curves (test)</h3>${ch.xy({ xl: 'Recall', yl: 'Precision', series: keys.map((k, n) => ({ name: modelName(k), color: ['#60a5fa', '#f472b6', '#fbbf24'][n], pts: M.prCurve(P.scores[k], P.y, P.split.test) })) })}</div>
        <div class="card"><h3>What drives the active model</h3>${ch.hbars(imp.slice(0, 8), (z) => z.toFixed(2))}<p class="small mute">${mo.model.kind === 'lr' ? 'Standardised coefficients: red raises risk, green lowers it.' : 'Mean absolute contribution on validation.'}</p></div>
      </div>
      <div class="card" style="margin-top:14px"><h3>Alert queue <span class="chip">${rows.length} of ${A.length}</span></h3>
        <div class="row" style="margin-bottom:10px">
          <select data-set="band"><option value="all">All bands</option><option ${st.band === 'High' ? 'selected' : ''}>High</option><option ${st.band === 'Medium' ? 'selected' : ''}>Medium</option></select>
          <select data-set="type"><option value="all">All types</option>${['TRANSFER', 'CASH_OUT', 'PAYMENT', 'DEBIT', 'CASH_IN'].map((t) => `<option ${st.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <select data-set="status"><option value="all">Any status</option><option value="open" ${st.status === 'open' ? 'selected' : ''}>Not reviewed</option>${[['suspicious', 'Suspicious'], ['legit', 'Likely legitimate'], ['review', 'Needs review']].map(([k, l]) => `<option value="${k}" ${st.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <select data-set="awin">${[['test', 'Test window (live)'], ['val', 'Validation window'], ['both', 'Both windows']].map(([k, l]) => `<option value="${k}" ${st.awin === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <span class="sp"></span><button class="btn sm" data-act="pg" data-d="-1" ${st.page ? '' : 'disabled'}>‹</button><span class="small mute">page ${st.page + 1} / ${pages}</span><button class="btn sm" data-act="pg" data-d="1" ${st.page < pages - 1 ? '' : 'disabled'}>›</button>
        </div>
        <div class="tw"><table><tr><th>Txn</th><th>When</th><th>Type</th><th>Amount</th><th>From → To</th><th>Score</th><th>Band</th><th>Why it fired</th><th>Verdict</th></tr>
        ${pageRows.map((a) => { const t = P.data.tx[a.i], r = reasons(a.i, mo.model).slice(0, 2); return `<tr class="click" data-go="#/case/${t.id}"><td class="mono">${t.id}</td><td>${when(t)}</td><td>${t.type}</td><td>${money(t.amount)}</td><td class="mono">${t.from} → ${t.to}</td><td>${(a.score * 100).toFixed(1)}</td><td>${bandChip(a.band)}</td><td class="small">${r.length ? r.map((x) => esc(x.label)).join('<br>') : '—'}</td><td>${vChip(lv[t.id])}</td></tr>`; }).join('') || '<tr><td colspan="9" class="mute">No alerts match.</td></tr>'}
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
    const erHits = P.er.filter((e) => cs && (e.a.id === cs.id || e.b.id === cs.id || e.a.truth === cs.id || e.b.truth === cs.id)).slice(0, 4);
    st.caseIdx = i;
    const recvTx = (P.index[t.to] || []).map((k) => P.data.tx[k]), recvFirst = recvTx[0];
    const recvSenders = new Set(recvTx.filter((x) => x.to === t.to).map((x) => x.from)).size;
    const devAccounts = new Set((P.index[t.device] || []).map((k) => P.data.tx[k].from)).size;
    const hubs = [t.from, t.to, t.device].map((id) => ({ id, n: (P.index[id] || []).filter((k) => Math.abs(P.data.tx[k].step - t.step) <= 168).length })).filter((h) => h.n > FT.HUB_DEGREE && h.id !== t.from);
    const isAlert = (k) => mo.scores[k] >= v.medium && P.data.tx[k].day >= C.trainEnd;
    return header(`Case ${t.id}`, `${t.type} of <b>${money(t.amount)}</b> on ${when(t)}. Score ${(score * 100).toFixed(1)} under ${modelName(v.model)} v#${v.v}. A link below is a lead to check, never proof.`,
      `${bandChip(band)} ${prev ? `<a class="btn sm" href="#/case/${P.data.tx[prev.i].id}">‹ Prev alert</a>` : ''} ${next ? `<a class="btn sm" href="#/case/${P.data.tx[next.i].id}">Next alert ›</a>` : ''}`) +
      `<div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)">
        <div class="card"><h3>Transaction facts</h3><div class="facts">
          <div><small>Sender</small><b>${t.from}</b><div class="small mute">${cs ? esc(cs.name) + ' · KYC ' + cs.kyc + ' · ' + cs.city : ''}</div></div>
          <div><small>Receiver</small><b>${t.to}</b><div class="small mute">${rc ? esc(rc.name) + (rc.mule ? ' · <span style="color:var(--bad)">synthetic mule</span>' : '') : m ? esc(m.name) + ' · ' + m.category : 'external'}</div></div>
          <div><small>Device</small><b>${t.device}</b><div class="small mute">${(P.data.devices[t.device] || {}).kind || ''} · ${(P.index[t.device] || []).length} txns</div></div>
          <div><small>When</small><b>${when(t)}</b><div class="small mute">step ${t.step}</div></div>
          <div><small>Amount</small><b>${money(t.amount)}</b></div><div><small>Balance before</small><b>${money(t.oldBal)}</b></div>
          <div><small>Share moved</small><b>${pct(Math.min(1, P.X[i][1]), 0)}</b></div><div><small>Label</small><b>${labelChip(i)}</b></div>
          <div><small>Receiver first seen</small><b>${recvFirst ? when(recvFirst) : '—'}</b></div><div><small>Senders who paid receiver (ever)</small><b>${recvSenders}</b></div>
          <div><small>Accounts on this device (ever)</small><b>${devAccounts}</b></div><div><small>Sender profile (synthetic)</small><b>${cs ? cs.segment + ' · KYC ' + cs.kyc : '—'}</b></div>
        </div>
        <h3 style="margin-top:14px">Why it was flagged</h3>${R.length ? ch.hbars(R.map((r) => ({ label: r.label, value: r.c, color: '#f59e0b' })), (z) => '+' + z.toFixed(2)) : '<p class="mute">No strong drivers.</p>'}
        <p class="small mute">${mo.model.kind === 'lr' ? 'Contribution = coefficient × standardised value (exact for this model).' : mo.model.kind === 'boost' ? 'Contribution = sum of stump outputs on each feature (exact for this model).' : 'Rule points that fired.'}</p></div>
        <div class="card"><h3>Record a verdict</h3>
          ${S.can('verdict') ? `<div class="row">${[['suspicious', 'Suspicious', 'bad'], ['legit', 'Likely legitimate', 'ok'], ['review', 'Needs review', 'warn']].map(([k, l, c]) => `<button class="btn vbtn ${st.verdictSel === k ? 'sel ' + c : ''}" data-act="vsel" data-v="${k}">${l}</button>`).join('')}</div>
          <textarea id="vnote" placeholder="Note for the record (what you checked, why)" style="margin-top:8px"></textarea>
          <button class="btn pri" data-act="vsave" style="margin-top:8px;width:100%" ${st.verdictSel ? '' : 'disabled'}>Record verdict as ${esc(S.s.user.name)}</button>` : `<p class="mute">Sign in as an analyst or risk lead to record a verdict.</p><button class="btn pri" data-act="signin">Sign in (demo)</button>`}
          <h3 style="margin-top:14px">History for this case</h3>${myV.length ? `<table>${myV.slice().reverse().map((x) => `<tr><td>${vChip(x)}</td><td class="small">${esc(x.by)} · ${new Date(x.at).toLocaleString()}<div class="mute">${esc(x.note)}</div></td></tr>`).join('')}</table>` : '<p class="small mute">No verdicts yet. Verdicts are append-only: a new one supersedes, the old one stays.</p>'}
          <h3 style="margin-top:14px">Identity records</h3>${erHits.length ? erHits.map((e) => `<div class="small" style="margin-bottom:6px"><span class="chip ${e.band === 'match' ? 'bad' : 'warn'}">${pct(e.p, 0)} ${e.band}</span> ${esc(e.a.name)} (${e.a.id}, ${e.a.source}) ≈ ${esc(e.b.name)} (${e.b.id}, ${e.b.source})</div>`).join('') + '<a class="small" href="#/entities">All identity matches →</a>' : '<p class="small mute">No duplicate identity records found for the sender.</p>'}
        </div></div>
      <div class="card" style="margin-top:14px"><h3>Investigation agents <span class="row"><span class="chip">rule-based · no LLM · auditable</span><button class="btn sm pri" data-act="agents">▶ Run agents</button><button class="btn sm" data-act="copysum">Copy summary</button></span></h3><div class="agents" id="agents"><p class="mute small">Five cooperating agents (triage, links, labels, paths, drift) assemble an evidence summary; a policy agent suggests a priority. None of them decides.</p></div></div>
      <div class="card" style="margin-top:14px"><h3>Hub guard <span class="chip">${hubs.length ? hubs.length + ' hub(s) not expanded' : 'no hubs'}</span></h3>${hubs.length ? hubs.map((h) => `<div class="small"><b class="mono">${h.id}</b> touches ${h.n} transactions within ±7 days. Treated as a hub and not expanded.</div>`).join('') : '<div class="small mute">None of the case entities is a busy hub.</div>'}<p class="small mute">Popular merchants, cash agents and shared family devices connect many unrelated people, so they are shown but not expanded. A shared device or receiver is a lead; a link alone never proves wrongdoing.</p></div>
      <div class="card" style="margin-top:14px"><h3>Entity graph <span class="row">
          <span class="tabs" style="margin:0"><button class="${st.g3d ? '' : 'on'}" data-act="g3d" data-v="0">2D</button><button class="${st.g3d ? 'on' : ''}" data-act="g3d" data-v="1">3D</button></span>
          <label class="small mute">Hops <select data-set="hops">${[1, 2, 3].map((h) => `<option ${st.hops === h ? 'selected' : ''}>${h}</option>`).join('')}</select></label>
          <label class="small mute">Window <select data-set="win">${[[24, '±1 day'], [72, '±3 days'], [168, '±7 days']].map(([h, l]) => `<option value="${h}" ${st.win === h ? 'selected' : ''}>${l}</option>`).join('')}</select></label></span></h3>
        <div class="legend"><span><i style="background:#60a5fa"></i>account</span><span><i style="background:#a78bfa"></i>device</span><span><i style="background:#34d399"></i>merchant</span><span><i style="background:transparent;border:2px solid #fbbf24"></i>this case</span><span><i style="background:transparent;border:2px solid #f87171"></i>synthetic mule</span><span><i style="background:#f87171"></i>edge with labelled fraud</span><span>dashed ring = hub (shown, not expanded)</span></div>
        <div id="graph" style="margin-top:8px"></div><div id="gpick" class="small mute" style="margin-top:6px">Drag nodes to rearrange. Click a node for details.</div><div id="paths" class="small" style="margin-top:6px"></div></div>
      <div class="card" style="margin-top:14px"><h3>Linked records in time order <span class="chip">${linked.length} within ${st.win === 168 ? '±7 days' : st.win === 72 ? '±3 days' : '±1 day'}</span></h3>
        <div class="tw"><table><tr><th>When</th><th>Txn</th><th>Type</th><th>Amount</th><th>From → To</th><th>Device</th><th>Score</th><th>Why linked</th><th>Label</th><th>Verdict</th></tr>
        ${linked.map((l) => { const x = P.data.tx[l.i]; return `<tr class="click ${l.i === i ? 'hl' : ''}" data-go="#/case/${x.id}"><td>${when(x)}</td><td class="mono">${x.id}${l.i === i ? ' <span class="chip info">selected</span>' : isAlert(l.i) ? ' <span class="chip warn">alert</span>' : ''}</td><td>${x.type}</td><td>${money(x.amount)}</td><td class="mono">${x.from} → ${x.to}</td><td class="mono">${x.device}</td><td>${(mo.scores[l.i] * 100).toFixed(1)}</td><td>${l.reasons.map((r) => `<span class="chip">${r}</span>`).join(' ')}</td><td>${labelChip(l.i)}</td><td>${vChip(lv[x.id])}</td></tr>`; }).join('')}</table></div></div>`;
  }
  function afterCase() {
    const i = st.caseIdx; if (i == null || !$('#graph')) return;
    const g = FT.caseGraph(P.data, P.index, i, st.hops, st.win);
    const riskSet = new Set(P.data.mules);
    P.data.tx.forEach((t, k) => { if (known(k) === 1 && k !== i) { riskSet.add(t.to); } });
    const paths = FT.pathsToRisk(g, (id) => riskSet.has(id));
    st.graph = g; st.paths = paths;
    (st.g3d ? FT.graph3D : FT.forceGraph)($('#graph'), g, (n) => { $('#gpick').innerHTML = `<b>${n.id}</b> · ${n.kind} · ${n.deg} transactions on record · ${n.depth} hop(s) from the case${n.mule ? ' · <span style="color:var(--bad)">synthetic mule account</span>' : ''}${n.hub ? ' · hub (popular entity, not expanded to avoid false links)' : ''}${n.kind === 'account' && custByAcct[n.id] ? ' · ' + esc(custByAcct[n.id].name) : ''}`; });
    if (g.nodes.length >= FT.GRAPH_MAX) $('#gpick').innerHTML += ' <span class="chip warn">truncated at ' + FT.GRAPH_MAX + ' entities, reduce hops or window</span>';
    $('#paths').innerHTML = paths.length ? '<b>Paths to risk entities</b> (mule or receiver of matured fraud): ' + paths.slice(0, 3).map((p) => `<span class="chip warn mono">${p.join(' → ')}</span>`).join(' ') : '<span class="mute">No path to a known risk entity within these hops.</span>';
  }
  function runAgents(animate) {
    const i = st.caseIdx, t = P.data.tx[i], v = active(), mo = modelOf(v), score = mo.scores[i];
    const mon = monitorCompute(...defWin(), 'amount');
    const res = FT.runAgents({ t, score, band: bandOf(score, v), reasons: reasons(i, mo.model), linked: FT.linkedRecords(P.data, P.index, i, 168), graph: st.graph, paths: st.paths || [], hops: st.hops, labelKnown: known, money, when,
      driftNote: t.day >= C.surgeDay ? `This payment falls in the changed period (day ${C.surgeDay + 1}+). ${mon.headline}: treat the score with extra care.` : 'This payment is before the monitored change; no drift caveat applies.' });
    st.summary = res.summary;
    $('#agents').innerHTML = res.steps.map((s) => `<div class="st"><b>${s.agent}</b><div>${esc(s.out)}</div></div>`).join('') + `<div class="banner" style="margin-top:10px"><b>Evidence summary (generated)</b>${esc(res.summary)}</div>`;
    const els = [...document.querySelectorAll('#agents .st')];
    els.forEach((e, k) => (animate ? setTimeout(() => e.classList.add('on'), 250 * (k + 1)) : e.classList.add('on')));
    S.audit('agents', `Evidence summary generated for ${t.id}`);
  }

  // ---------- MONITOR ----------
  const FEATS = { amount: ['Transaction amount', (i) => P.data.tx[i].amount, true], ratio: ['Share of balance moved', (i) => Math.min(1.5, P.X[i][1])], score: ['Active model score', (i) => modelOf(active()).scores[i]], hour: ['Hour of day', (i) => P.data.tx[i].hour], velocity: ['Sender payments in 24h', (i) => Math.round(Math.expm1(P.X[i][9]))], fanin: ['Receiver fan-in (24h)', (i) => Math.round(Math.expm1(P.X[i][8]))], devshare: ['Accounts per device (7d)', (i) => Math.round(Math.expm1(P.X[i][6]))], passthru: ['Amount vs money just received', (i) => P.X[i][13]], recvsenders: ['Senders paying receiver (72h)', (i) => Math.round(Math.expm1(P.X[i][14]))] };
  // windows follow the loaded dataset (synthetic month or an uploaded CSV)
  const defWin = () => [Math.min(7, C.trainEnd - 1), C.valEnd, C.valEnd, C.days];
  const presets = () => [['Before vs after change', ...defWin()], ['Validation vs test', C.trainEnd, C.valEnd, C.valEnd, C.days], ['Train vs test', Math.min(7, C.trainEnd - 1), C.trainEnd, C.valEnd, C.days], ['First week vs last week', 0, 7, C.days - 7, C.days], ['Week 2 vs week 3 (control)', 7, 14, 14, Math.min(21, C.trainEnd + 7)]];
  function featureTable(A, B) {
    const rows = Object.entries(FEATS).map(([k, f]) => { const a = A.map(f[1]), b = B.map(f[1]), p = D.psi(a, b).psi; return { k, name: f[0], psi: p, ks: D.ks(a, b).d, ma: D.mean(a), mb: D.mean(b) }; });
    const types = ['PAYMENT', 'TRANSFER', 'CASH_OUT', 'DEBIT', 'CASH_IN'], share = (ix) => types.map((ty) => Math.max(1e-4, ix.filter((i) => P.data.tx[i].type === ty).length / ix.length));
    const sa = share(A), sb = share(B); rows.push({ k: null, name: 'Transaction type mix', psi: sa.reduce((s, x, j) => s + (sb[j] - x) * Math.log(sb[j] / x), 0), ks: null });
    return rows;
  }
  function monitorCompute(a0, a1, b0, b1, feat) {
    const v = active(), s = modelOf(v).scores, f = FEATS[feat][1];
    const A = [], B = []; P.data.tx.forEach((t, i) => { if (t.day >= a0 && t.day < a1) A.push(i); else if (t.day >= b0 && t.day < b1) B.push(i); });
    const va = A.map(f), vb = B.map(f), psi = D.psi(va, vb), ks = D.ks(va, vb);
    const ar = (ix) => M.wilson(ix.filter((i) => s[i] >= v.medium).length, ix.length);
    const perf = (ix) => { const m = ix.filter((i) => known(i) !== null), c = M.confusion(s, P.y, m, v.medium); return { c, matured: m.length, pending: ix.length - m.length, rec: M.wilson(c.tp, c.tp + c.fn), prec: M.wilson(c.tp, c.tp + c.fp) }; };
    const pa = perf(A), pb = perf(B), arA = ar(A), arB = ar(B);
    const dataShift = psi.psi >= 0.1, perfN = pa.c.tp + pa.c.fn >= 8 && pb.c.tp + pb.c.fn >= 8;
    const perfChange = perfN && (pb.rec[2] < pa.rec[1] || pb.rec[1] > pa.rec[2] || pb.prec[2] < pa.prec[1] || pb.prec[1] > pa.prec[2]);
    const alertShift = arB[1] > arA[2] || arB[2] < arA[1];
    let level = 'ok', headline = 'no material change', summary = 'The selected feature and matured-label performance look similar across the two windows. ';
    if (perfChange && !dataShift) { level = 'warn'; headline = 'worth a look'; summary = 'Matured-label performance changed with little input shift. This is consistent with concept drift (a new fraud pattern) but does not prove it. '; }
    else if (perfChange && dataShift) { level = 'warn'; headline = 'worth a look'; summary = `Both the input distribution (PSI ${psi.psi.toFixed(2)}) and matured-label performance changed. Could be a new fraud pattern, a legitimate shift (e.g. seasonal spending), or both. `; }
    else if (dataShift) { level = 'warn'; headline = 'data shift only'; summary = `The input distribution moved (PSI ${psi.psi.toFixed(2)}) but matured performance did not clearly change. This is a data-drift signal, not proof of concept drift. `; }
    if (!perfN) summary += 'Too few matured fraud labels in a window to compare performance reliably. ';
    summary += 'This is a reason to investigate, not a verdict.';
    return { A, B, va, vb, psi, ks, pa, pb, arA, arB, dataShift, perfChange, alertShift, level, headline, summary, warm: a0 < 7 || b0 < 7 };
  }
  function ciBar(w, color) { return `<div class="ci"><span style="left:${w[1] * 100}%;width:${Math.max(0.5, (w[2] - w[1]) * 100)}%;background:${color}"></span><i style="left:calc(${w[0] * 100}% - 1px);background:${color}"></i></div><div class="small mute">${pct(w[0])} (95% CI ${pct(w[1])}–${pct(w[2])})</div>`; }
  function vMonitor() {
    const m = st.mon, r = monitorCompute(m.a0, m.a1, m.b0, m.b1, m.feat), F = FEATS[m.feat];
    const labels = r.psi.edges.length ? ['≤' + fmtN(r.psi.edges[0])].concat(r.psi.edges.slice(1).map((e) => '≤' + fmtN(e)), ['>' + fmtN(r.psi.edges[r.psi.edges.length - 1])]) : ['all'];
    const band = D.psiBand(r.psi.psi), daySel = (k, from) => `<select data-mon="${k}">${Array.from({ length: C.days + 1 }, (_, d) => d).filter((d) => (from ? d < C.days : d > 0)).map((d) => `<option value="${d}" ${m[k] === d ? 'selected' : ''}>${from ? 'D' + (d + 1) : 'D' + d}</option>`).join('')}</select>`;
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
    const marks = series[1].cp.kind !== 'none' ? [{ at: series[1].cp.t, label: 'alert-rate change' }] : [];
    const ftab = featureTable(r.A, r.B), dlog = S.s.driftLog || [];
    return header('Monitor', 'Compare two time windows. Data change (inputs moved), alert-rate change and performance change (on matured labels only) are reported separately because they mean different things.') +
      `<div class="card"><div class="row">
        <label class="f">Feature<select data-mon="feat">${Object.entries(FEATS).map(([k, v]) => `<option value="${k}" ${m.feat === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
        <label class="f">Window A from${daySel('a0', 1)}</label><label class="f">to (excl.)${daySel('a1')}</label>
        <label class="f">Window B from${daySel('b0', 1)}</label><label class="f">to (excl.)${daySel('b1')}</label>
        <span class="sp"></span><button class="btn sm pri" data-act="savedrift">⊕ Save to drift log</button></div>
        <div class="row" style="margin-top:10px">${presets().map((p, k) => `<button class="btn sm ${m.a0 === p[1] && m.a1 === p[2] && m.b0 === p[3] && m.b1 === p[4] ? 'pri' : ''}" data-act="preset" data-p="${k}">${p[0]}</button>`).join('')}</div></div>
      <div class="banner ${r.level}" style="margin-top:14px"><b>${r.headline[0].toUpperCase() + r.headline.slice(1)}</b>${r.summary}${r.warm ? '<br><span class="small">⚠ A window includes the first 7 days, where history-based features (velocity, new device, fan-in) are not yet meaningful.</span>' : ''}
        <div class="row small" style="margin-top:6px"><span>Input data: <b>${ftab.some((x) => x.psi >= 0.25) ? 'significant shift' : ftab.some((x) => x.psi >= 0.1) ? 'moderate shift' : 'stable'}</b></span><span>Alert rate: <b>${r.arA[0] ? (r.arB[0] / r.arA[0]).toFixed(2) + '×' : 'n/a'}</b></span><span>Matured-label performance: <b>${r.perfChange ? 'changed' : 'no clear change'}</b></span></div></div>
      <div class="card" style="margin-bottom:14px"><h3>Data change by feature <span class="chip">PSI &lt;0.10 stable · 0.10-0.25 moderate · &gt;0.25 significant</span></h3><div class="tw"><table><tr><th>Feature</th><th>PSI</th><th>KS D</th><th>Mean A → B</th><th>Status</th></tr>
        ${ftab.map((x) => `<tr class="${x.k ? 'click' : ''} ${x.k === m.feat ? 'hl' : ''}" ${x.k ? `data-act="pickfeat" data-f="${x.k}"` : ''}><td><b>${x.name}</b></td><td>${x.psi.toFixed(3)}</td><td>${x.ks == null ? '—' : x.ks.toFixed(3)}</td><td>${x.k ? fmtN(x.ma) + ' → ' + fmtN(x.mb) : '—'}</td><td><span class="chip ${D.psiBand(x.psi)[1]}">${D.psiBand(x.psi)[0]}</span></td></tr>`).join('')}</table></div>
        <p class="small mute">Click a row to see where its distribution moved. The model's own score is shown for context; a score shift can come from input change alone even if the model is still accurate.</p></div>
      <div class="grid g4">
        ${kpi('Δ', band[1] === 'ok' ? '#047857' : band[1] === 'warn' ? '#b45309' : '#b91c1c', r.psi.psi.toFixed(3), 'PSI (' + band[0] + ')', '<0.10 stable · 0.10-0.25 moderate · >0.25 major')}
        ${kpi('KS', '#1d4ed8', r.ks.d.toFixed(3), 'Kolmogorov-Smirnov D', 'p ' + (r.ks.p < 0.001 ? '< 0.001' : '= ' + r.ks.p.toFixed(3)) + ' (large n makes p tiny; read D)')}
        ${kpi('μ', '#0e7490', fmtN(D.mean(r.va)) + ' → ' + fmtN(D.mean(r.vb)), 'Mean ' + F[0].toLowerCase(), `median ${fmtN(D.quantile(r.va, 0.5))} → ${fmtN(D.quantile(r.vb, 0.5))}`)}
        ${kpi('⚑', r.alertShift ? '#b45309' : '#047857', pct(r.arA[0], 2) + ' → ' + pct(r.arB[0], 2), 'Alert rate', r.alertShift ? 'CIs do not overlap' : 'within noise')}
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h3>${F[0]}: distribution A vs B</h3>${ch.hist({ a: r.psi.pa, b: r.psi.pb, labels })}${ch.legend([{ name: `A: D${m.a0 + 1}-D${m.a1} (${r.A.length} txns)`, color: '#60a5fa' }, { name: `B: D${m.b0 + 1}-D${m.b1} (${r.B.length} txns)`, color: '#f472b6' }])}<p class="small mute">Bins are deciles of window A, so a stable feature puts ~10% of B in each bin.</p></div>
        <div class="card"><h3>Performance on matured labels <span class="chip">label clock: D${Math.floor(clock() / 24)}</span></h3>
          <div class="grid g2"><div><b>Recall</b><div class="small mute">A</div>${ciBar(r.pa.rec, '#60a5fa')}<div class="small mute">B</div>${ciBar(r.pb.rec, '#f472b6')}</div><div><b>Precision</b><div class="small mute">A</div>${ciBar(r.pa.prec, '#60a5fa')}<div class="small mute">B</div>${ciBar(r.pb.prec, '#f472b6')}</div></div>
          <table style="margin-top:8px"><tr><th></th><th>A · D${m.a0 + 1}-D${m.a1}</th><th>B · D${m.b0 + 1}-D${m.b1}</th></tr><tr><td>Transactions</td><td>${r.A.length.toLocaleString()}</td><td>${r.B.length.toLocaleString()}</td></tr><tr><td>Alert rate</td><td>${pct(r.arA[0], 2)}</td><td>${pct(r.arB[0], 2)}</td></tr><tr><td>Mean amount</td><td>${money(D.mean(r.A.map((i) => P.data.tx[i].amount)))}</td><td>${money(D.mean(r.B.map((i) => P.data.tx[i].amount)))}</td></tr><tr><td>Matured / pending labels</td><td>${r.pa.matured} / ${r.pa.pending}</td><td>${r.pb.matured} / ${r.pb.pending}</td></tr><tr><td>Fraud caught / missed</td><td>${r.pa.c.tp} / ${r.pa.c.fn}</td><td>${r.pb.c.tp} / ${r.pb.c.fn}</td></tr><tr><td>False alerts</td><td>${r.pa.c.fp}</td><td>${r.pb.c.fp}</td></tr></table>
          <p class="small mute"><b>${r.perfChange ? 'Performance change' : 'No clear performance change'}</b>${r.dataShift ? ' · <b>data change</b>' : ''}. Labels younger than their chargeback delay are excluded, not assumed legitimate. Move the label clock on the Feedback tab to see late labels arrive.</p></div>
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h3>Legitimate-change analysis: by transaction type</h3><div class="tw"><table><tr><th>Type</th><th>Share A → B</th><th>Mean amount A → B</th><th>Amount PSI</th><th>Matured fraud rate A → B</th></tr>
          ${types.map((x) => `<tr><td><b>${x.ty}</b></td><td>${pct(x.sa)} → ${pct(x.sb)}</td><td>${money(x.ma)} → ${money(x.mb)}</td><td><span class="chip ${D.psiBand(x.psi)[1]}">${x.psi.toFixed(3)}</span></td><td>${pct(x.fa, 2)} → ${pct(x.fb, 2)}</td></tr>`).join('')}</table></div>
          <p class="small">Largest amount shift: <b>${top.ty}</b> (PSI ${top.psi.toFixed(2)}). ${top.ty === 'PAYMENT' ? 'Merchant spending rising across the board with no rise in its fraud rate is consistent with seasonal (festival) shopping, i.e. likely legitimate change.' : 'A shift concentrated in transfers deserves a closer look at the fraud pattern behind it.'}</p></div>
        <div class="card"><h3>Seasonality check: weekday-adjusted volume</h3>
          <p>Window B saw <b>${obs.toLocaleString()}</b> transactions where window A's weekday profile predicts <b>${Math.round(exp).toLocaleString()}</b>: <b>${exp ? (obs / exp >= 1 ? '+' : '') + pct(obs / exp - 1, 0) : 'n/a'}</b>.</p>
          <p class="small mute">Weekend volume is ~25% higher by design, so comparing raw daily counts across windows with different weekday mixes would be misleading. A uniform lift across types and segments points to seasonality; a lift concentrated in risky transfers to new receivers does not.</p>
          <ul class="tight small"><li>Changes may come from legitimate behaviour, seasonality, new products, sampling or data limitations.</li><li>A 30-day synthetic log cannot show yearly seasonality; the festival surge is simulated.</li><li>Recent fraud labels are delayed, so performance in the latest days is understated until they mature.</li></ul></div>
      </div>
      <div class="card" style="margin-top:14px"><h3>Formal drift detectors on daily series <span class="chip">Page-Hinkley · change-point (step vs trend) · weekly autocorrelation</span></h3>
        ${ch.combo({ labels: days.map((_, d) => 'D' + (d + 1)), bars: [{ name: 'Transactions', values: days.map((d) => d.n), color: '#3b82f6' }], lines: [{ name: 'Alert rate', values: days.map((d) => d.al / d.n), color: '#f59e0b' }], marks, fmtR: (z) => pct(z, 1), h: 200 })}
        <div class="tw"><table><tr><th>Series</th><th>Change point</th><th>Before → after</th><th>Shape</th><th>Page-Hinkley alarms</th><th>Weekly pattern (lag-7 autocorr.)</th></tr>
        ${series.map((x) => `<tr><td><b>${x.name}</b></td><td>${x.cp.kind === 'none' ? '—' : 'D' + (x.cp.t + 1) + ' (t=' + x.cp.stat.toFixed(1) + ')'}</td><td>${x.cp.kind === 'none' ? '—' : x.fmt(x.cp.before) + ' → ' + x.fmt(x.cp.after)}</td><td><span class="chip ${x.cp.kind === 'none' ? 'ok' : 'warn'}">${x.cp.kind}</span></td><td>${x.ph.length ? x.ph.map((p) => 'D' + (p.t + 1) + (p.dir === 'up' ? '↑' : '↓')).join(', ') : 'none'}</td><td>${x.cp.ac7.toFixed(2)} ${x.cp.recurring ? '<span class="chip info">recurring</span>' : ''}</td></tr>`).join('')}</table></div>
        <p class="small mute">Sudden = a step fits better than a straight-line trend; gradual = a trend fits as well or better; recurring = strong lag-7 autocorrelation (weekly cycle). The matured-fraud series stops where labels have not matured yet. These are signals for a person to examine.</p></div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h3>How to read this</h3><ul class="tight small">
          <li><b>Data change</b> means the inputs look different. <b>Performance change</b> means recall or precision moved on confirmed labels. Only the second can hint at concept drift, and even then small counts and label delay can mislead.</li>
          <li>A data shift can be legitimate: seasonality, a new product, a campaign, or a change in who is transacting.</li>
          <li>Labels arrive late; newer fraud is not yet visible, so recent performance is understated.</li>
          <li>Confirmed fraud counts are small, so intervals are wide (95% Wilson).</li>
          <li>More alerts can mean more fraud, or more legitimate activity crossing the same frozen threshold (v#${active().v}: medium ${active().medium.toFixed(4)}).</li></ul>
          <p class="small"><b>One limitation:</b> the simulated month has one festival surge and one change of fraud tactic. A real bank has many seasons, products and a slowly moving customer mix, so it would show far more legitimate change. Treat each signal as a prompt to check with the business, not as a finding.</p></div>
        <div class="card"><h3>Drift log <span class="chip">${dlog.length} saved</span></h3>${dlog.length ? `<div class="tw" style="max-height:300px"><table><tr><th>When</th><th>By</th><th>Windows</th><th>Feature</th><th>PSI</th><th>Reading</th></tr>${dlog.slice().reverse().map((d) => `<tr><td class="small">${new Date(d.at).toLocaleString()}</td><td>${esc(d.by)}</td><td class="small">${d.a} vs ${d.b}</td><td class="small">${esc(d.feat)}</td><td>${d.psi.toFixed(3)}</td><td><span class="chip ${d.perf ? 'warn' : 'ok'}">${esc(d.headline)}</span></td></tr>`).join('')}</table></div>` : '<p class="small mute">No saved comparisons. Sign in and press "Save to drift log" to keep a reviewed comparison for later review.</p>'}</div>
      </div>`;
  }
  const fmtN = (v) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-IN') : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2));

  // ---------- FEEDBACK ----------
  function labRows(model, scores, med, high) {
    const v = active(), cur = modelOf(v).scores;
    const val = P.split.val, te = P.split.test.filter((i) => known(i) !== null);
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
    const lab = st.lab || (st.lab = { model: v.model === 'fb' ? 'lr' : v.model, medium: v.medium, high: v.high });
    const labMo = lab.model === 'fb' ? modelOf(v) : { scores: P.scores[lab.model] };
    const pend = S.s.proposals.filter((p) => p.status === 'pending'), chain = S.verify(S.s.verdicts), achain = S.verify(S.s.audit);
    const lg = (x) => Math.log10(Math.max(1e-5, x));
    const fb = st.fbRes;
    const tabs = [['compare', 'Verdicts & review'], ['lab', 'Threshold lab'], ['challenger', 'Feedback-informed challenger'], ['gov', `Approvals & versions${pend.length ? ' (' + pend.length + ')' : ''}`], ['audit', 'Audit trail']];
    let body = '';
    if (st.tab === 'compare') body = `
      <div class="grid g4">${kpi('✓', '#047857', all.length, 'Cases with a verdict', 'latest per case')}${kpi('☺', '#1d4ed8', human, 'Human verdicts', 'append-only log')}${kpi('⚙', '#6d28d9', sim, 'Simulated verdicts', 'delayed-feedback demo')}${kpi('≈', '#0e7490', decided.length ? pct(agree / decided.length, 0) : 'n/a', 'Agreement with late label', decided.length + ' matured cases')}</div>
      <div class="grid g2" style="margin-top:14px"><div class="card"><h3>Reviewed precision by risk band</h3>${bands.map((b) => `<b>${b.b}</b> <span class="small mute">n=${b.n}</span>${b.n ? ciBar(b.w, b.b === 'High' ? '#f87171' : '#fbbf24') : '<div class="small mute">no reviewed cases yet</div>'}`).join('<div style="height:8px"></div>')}
        <p class="small mute">suspicious ÷ (suspicious + likely legitimate). Reviewed alerts are usually the highest-ranked ones, so this sample is biased toward easy cases: use it to prompt a check, not as a precision estimate for all alerts.</p></div>
        <div class="card"><h3>How outcomes feed later review</h3><ol class="small" style="padding-left:18px;margin:0"><li>Each verdict is appended to a hash-chained log (never edited).</li><li>Verdicts give an early precision read per band, before chargebacks arrive.</li><li>When the late label matures, the reviewer's call is checked against it (agreement rate).</li><li>Verdicts + matured labels train a <b>feedback-informed challenger</b>, compared against the champion in hindsight.</li><li>Any threshold/model change is proposed with a rationale and approved by a different, named risk lead.</li></ol>
        <div class="row" style="margin-top:10px"><button class="btn" data-act="simulate">⚙ Simulate 25 reviewer verdicts</button><span class="small mute">85% accurate simulated reviewer, marked "simulated"</span></div></div></div>
      <div class="card" style="margin-top:14px"><h3>Low-score review sample <span class="chip">corrects review bias</span></h3>
        <p class="small">Reviewers only see alerts, so nobody checks what the detector <b>missed</b>. A random sample of <b>un-alerted</b> test payments (Low band) is sent for review too. The suspicious rate in that sample estimates how much fraud sits below the threshold.</p>
        <div class="row"><button class="btn pri" data-act="lowsample">⚄ Draw 30 random low-score payments</button>${lowIds.length ? `<button class="btn" data-act="lowsim">⚙ Simulate verdicts on the sample</button>` : ''}<span class="small mute">${lowIds.length} in sample · ${lowDone.length} reviewed</span></div>
        ${lowDone.length ? `<div style="margin-top:10px"><b>Suspicious rate below the threshold</b> <span class="small mute">n=${lowDone.length}</span>${ciBar(lowW, '#a78bfa')}<p class="small">Estimated missed fraud in the test window: <b>~${Math.round(lowW[0] * lowN)}</b> payments (95% CI ${Math.round(lowW[1] * lowN)}–${Math.round(lowW[2] * lowN)}) out of ${lowN.toLocaleString()} un-alerted payments. ${lowW[0] > 0 ? 'Worth checking whether the threshold or the model misses a pattern.' : 'No missed fraud found in this sample; a larger sample narrows the interval.'}</p></div>` : ''}
        ${lowIds.length ? `<div class="tw" style="max-height:240px;margin-top:8px"><table><tr><th>Txn</th><th>When</th><th>Type</th><th>Amount</th><th>Score</th><th>Verdict</th></tr>${lowIds.map((id) => { const k = idOf[id], t = P.data.tx[k]; return `<tr class="click" data-go="#/case/${id}"><td class="mono">${id}</td><td>${when(t)}</td><td>${t.type}</td><td>${money(t.amount)}</td><td>${(sc[k] * 100).toFixed(2)}</td><td>${vChip(lv[id])}</td></tr>`; }).join('')}</table></div>` : ''}</div>
      <div class="card" style="margin-top:14px"><h3>Delayed labels: label clock <span class="chip">D${(clock() / 24).toFixed(0)}</span></h3><input type="range" min="${C.valEnd * 24}" max="${(C.days + 10) * 24}" step="24" value="${clock()}" data-act="clock"><div class="row small mute"><span>D${C.valEnd}</span><span class="sp"></span><span>end of data D${C.days}</span><span class="sp"></span><span>D${C.days + 10}</span></div>
        <p class="small mute">Fraud is confirmed 1-10 days after the payment (chargebacks); legitimate payments settle after 48h. Move the clock forward to watch late labels arrive and matured-label metrics on Monitor and Detect update. ${P.data.tx.filter((t, i) => P.y[i] && t.labelAt > clock()).length} fraud labels are still pending at this clock.</p></div>
      <div class="card" style="margin-top:14px"><h3>Verdict log <span class="row"><span class="chip ${chain.ok ? 'ok' : 'bad'}">${chain.ok ? '✓ hash chain intact' : '✗ chain broken at #' + chain.at}</span><button class="btn sm" data-act="exportlog">⇩ JSON</button></span></h3>
        <div class="tw"><table><tr><th>When</th><th>Case</th><th>Verdict</th><th>By</th><th>Note</th><th>Hash</th></tr>${S.s.verdicts.slice().reverse().slice(0, 200).map((x) => `<tr class="click" data-go="#/case/${x.caseId}"><td class="small">${new Date(x.at).toLocaleString()}</td><td class="mono">${x.caseId}</td><td>${vChip(x)}</td><td>${esc(x.by)} <span class="chip">${x.source}</span></td><td class="small">${esc(x.note)}</td><td class="mono mute">${x.hash.slice(0, 10)}</td></tr>`).join('') || '<tr><td colspan="6" class="mute">No verdicts yet. Open a case, or simulate reviewer verdicts above.</td></tr>'}</table></div></div>`;
    if (st.tab === 'lab') body = `<div class="card"><h3>Threshold lab <span class="chip">nothing changes until a risk lead approves</span></h3>
      <div class="grid g3"><label class="f">Model<select data-lab="model">${['lr', 'boost', 'rules'].map((k) => `<option value="${k}" ${lab.model === k ? 'selected' : ''}>${modelName(k)}</option>`).join('')}</select></label>
      <label class="f">Medium at <b class="mono" style="color:var(--text)">${lab.medium.toFixed(5)}</b><input type="range" min="-4" max="0" step="0.01" value="${lg(lab.medium)}" data-lab="medium"></label>
      <label class="f">High at <b class="mono" style="color:var(--text)">${lab.high.toFixed(5)}</b><input type="range" min="-4" max="0" step="0.01" value="${lg(lab.high)}" data-lab="high"></label></div>
      <div class="row small mute" style="margin:6px 0 10px">Active now: ${modelName(v.model)} medium ${v.medium.toFixed(4)}, high ${v.high.toFixed(4)} (v#${v.v}). Sliders are logarithmic. <button class="btn sm" data-act="labreset">Reset to frozen validation thresholds</button></div>
      ${labRows(lab.model, labMo.scores, lab.medium, lab.high)}
      <ul class="tight small mute"><li>Evaluated on simulated data; a threshold that looks good here is untested on real transactions.</li><li>The test window contains the new fraud tactic, so test recall partly measures the new pattern, not just the threshold.</li><li>Unmatured labels are excluded from the test column.</li></ul>
      <label class="f" style="margin-top:8px">Rationale (shown to the approver, 15+ characters)<textarea id="rat" placeholder="e.g. Raise recall on the new scam pattern; accepts ~3 more false alerts per 1,000"></textarea></label>
      <button class="btn pri" data-act="propose" style="margin-top:8px" ${S.can('propose') ? '' : 'disabled'}>Save as proposal</button> ${S.can('propose') ? '' : '<span class="small mute">Sign in as analyst or risk lead to propose.</span>'}</div>`;
    if (st.tab === 'challenger') body = `<div class="card"><h3>Feedback-informed challenger</h3><p class="small">Retrain the boosted-stump model on all days before the cut (the most recent 7 days weighted ×3, so it adapts to the new pattern), using <b>only labels that had matured by then</b> plus <b>reviewer verdicts</b> (suspicious → 1, likely legitimate → 0, needs review ignored). Unmatured rows are dropped, not assumed legitimate. Then compare it with the active champion on the days after the cut, in hindsight.</p>
      <div class="row"><label class="f">Cut day<select id="cut">${[5, 4, 3, 2].map((k) => C.days - k).filter((d) => d > C.valEnd).map((d) => `<option value="${d}" ${(fb ? fb.cut === d : d === C.days - 3) ? 'selected' : ''}>D${d + 1} (train on D1-D${d})</option>`).join('')}</select></label><button class="btn pri" data-act="train" style="align-self:flex-end">Train &amp; evaluate</button></div>
      ${fb ? `<div style="margin-top:12px"><p class="small">Trained on <b>${fb.trainN.toLocaleString()}</b> rows, <b>${fb.fromVerdicts}</b> labelled by reviewer verdicts. Evaluated on D${fb.cut + 1}-D${C.days} (${fb.evalN.toLocaleString()} txns, ${fb.evalPos} fraud in hindsight).</p>
        <table><tr><th>Metric (after cut)</th><th>Champion v#${v.v}</th><th>Challenger</th></tr>${[['PR-AUC', 'pr', (z) => z.toFixed(3)], ['ROC-AUC', 'roc', (z) => z.toFixed(3)], ['Recall @ frozen medium', 'recall', (z) => pct(z, 0)], ['Precision @ frozen medium', 'precision', (z) => pct(z, 0)], ['Alerts', 'alerts', (z) => z]].map(([n, k, f]) => `<tr><td>${n}</td><td>${f(fb.champ[k])}</td><td><b>${f(fb.chal[k])}</b> ${k === 'alerts' ? '' : fb.chal[k] > fb.champ[k] ? '<span style="color:var(--ok)">▲</span>' : fb.chal[k] < fb.champ[k] ? '<span style="color:var(--bad)">▼</span>' : ''}</td></tr>`).join('')}</table>
        <p class="small mute">Hindsight evaluation uses labels that would only be known later; in production this comparison runs once they mature. With few verdicts, any gain comes mostly from matured labels of the new pattern. Small evaluation windows make the comparison noisy.</p>
        <button class="btn pri" data-act="proposefb" ${S.can('propose') ? '' : 'disabled'}>Propose challenger as new version</button></div>` : ''}</div>`;
    if (st.tab === 'gov') body = `<div class="card"><h3>Awaiting approval <span class="chip">four-eyes: proposer cannot approve</span></h3>
      ${pend.length ? `<table><tr><th>#</th><th>Candidate</th><th>Proposed by</th><th>Rationale</th><th>Effect (test, matured)</th><th></th></tr>${pend.map((p) => { const sc2 = p.model === 'fb' ? (fbCache['p' + p.id] || (fbCache['p' + p.id] = FT.feedbackChallenger(P, p.fbCut, verdictsUpTo(p.fbAt)))).scores : P.scores[p.model]; const te = P.split.test.filter((i) => known(i) !== null), c = M.confusion(sc2, P.y, te, p.medium); return `<tr><td>${p.id}</td><td><b>${modelName(p.model)}</b><div class="small mono">med ${p.medium.toFixed(4)} · high ${p.high.toFixed(4)}</div></td><td>${esc(p.by)}<div class="small mute">${new Date(p.at).toLocaleString()}</div></td><td class="small">${esc(p.rationale)}</td><td class="small">precision ${pct(c.precision, 0)} · recall ${pct(c.recall, 0)} · ${c.alerts} alerts</td><td><div class="row"><button class="btn sm ok" data-act="approve" data-id="${p.id}" ${S.can('approve') ? '' : 'disabled'}>Approve</button><button class="btn sm bad" data-act="reject" data-id="${p.id}" ${S.can('approve') ? '' : 'disabled'}>Reject</button></div></td></tr>`; }).join('')}</table>${S.can('approve') ? '' : '<p class="small mute">Only a signed-in risk lead can decide.</p>'}` : '<p class="mute">No proposals waiting. Save a candidate from the threshold lab or the challenger tab.</p>'}</div>
      <div class="card" style="margin-top:14px"><h3>Version history</h3><table><tr><th>#</th><th>Status</th><th>Model</th><th>Medium</th><th>High</th><th>Approved by</th><th>Rationale</th><th></th></tr>${S.s.versions.slice().reverse().map((x) => `<tr><td>${x.v}</td><td><span class="chip ${x.active ? 'ok' : ''}">${x.active ? 'active' : x.status}</span></td><td>${modelName(x.model)}</td><td class="mono">${x.medium.toFixed(4)}</td><td class="mono">${x.high.toFixed(4)}</td><td>${esc(x.approvedBy)}</td><td class="small">${esc(x.rationale || '')}</td><td>${!x.active && S.can('approve') ? `<button class="btn sm" data-act="rollback" data-v="${x.v}">Roll back to this</button>` : ''}</td></tr>`).join('')}</table></div>`;
    if (st.tab === 'audit') body = `<div class="card"><h3>Audit trail <span class="row"><span class="chip ${achain.ok ? 'ok' : 'bad'}">${achain.ok ? '✓ hash chain intact' : '✗ chain broken at #' + achain.at}</span><button class="btn sm" data-act="exportaudit">⇩ JSON</button><button class="btn sm bad" data-act="resetall">Reset demo data</button></span></h3>
      <div class="tw"><table><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th><th>Hash</th></tr>${S.s.audit.slice().reverse().map((a) => `<tr><td class="small">${new Date(a.at).toLocaleString()}</td><td>${esc(a.by)} <span class="chip">${a.role}</span></td><td><b>${a.action}</b></td><td class="small">${esc(a.detail)}</td><td class="mono mute">${a.hash.slice(0, 10)}</td></tr>`).join('')}</table></div>
      <p class="small mute">Each entry stores the hash of the previous one, so editing any past entry breaks the chain (a demo of tamper evidence, not cryptographic security).</p></div>`;
    return header('Feedback & governance', 'Reviewer verdicts are kept in an append-only log and used to check the detector. Nothing retrains automatically. A change is assessed first, then approved or rejected by a named risk lead.') +
      `<div class="tabs">${tabs.map(([k, l]) => `<button class="${st.tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>` + body;
  }

  // ---------- ENTITIES ----------
  function vEntities() {
    const dec = S.s.er || (S.s.er = {});
    const rows = P.er.filter((e) => st.erBand === 'all' || e.band === st.erBand);
    const flagged = new Set(alerts().map((a) => P.data.tx[a.i].from));
    const accOf = {}; P.data.customers.forEach((c) => (accOf[c.id] = c.account));
    const key = (e) => e.a.id + '~' + e.b.id;
    const truthOk = P.er.filter((e) => e.band === 'match'), tp = truthOk.filter((e) => e.a.truth === e.b.id || e.b.truth === e.a.id || (e.a.truth && e.a.truth === e.b.truth)).length;
    return header('Entity resolution', 'Customer records arrive from several systems (core, cards, loans, legacy) with inconsistent identifiers: initials, reversed names, upper-case, reformatted IDs, truncated phones. Candidate pairs are blocked on ID, phone prefix and date of birth + surname, then scored with Jaro-Winkler name similarity and field agreement. Every match carries its uncertainty.') +
      `<div class="grid g4">${kpi('⇄', '#1d4ed8', P.er.length, 'Candidate pairs', 'after blocking')}${kpi('●', '#b91c1c', P.er.filter((e) => e.band === 'match').length, 'Match (>90%)', `${tp} agree with synthetic truth`)}${kpi('◐', '#b45309', P.er.filter((e) => e.band === 'probable').length, 'Probable (60-90%)', 'needs a person')}${kpi('○', '#475569', P.er.filter((e) => e.band === 'possible').length, 'Possible (30-60%)', 'weak evidence')}</div>
      <div class="card" style="margin-top:14px"><div class="row" style="margin-bottom:8px"><select data-set="erBand"><option value="all">All bands</option>${['match', 'probable', 'possible'].map((b) => `<option ${st.erBand === b ? 'selected' : ''}>${b}</option>`).join('')}</select><span class="sp"></span><span class="small mute">Confirm or reject a match: the decision is audited. Nothing merges automatically.</span></div>
      <div class="tw"><table><tr><th>Record A</th><th>Record B</th><th>Name</th><th>ID</th><th>Phone</th><th>Email</th><th>DOB</th><th>Confidence</th><th>Decision</th></tr>
      ${rows.map((e) => { const acc = accOf[e.a.truth || e.a.id] || accOf[e.a.id], k = key(e); return `<tr><td><b>${esc(e.a.name)}</b><div class="small mono mute">${esc(e.a.id)} · ${e.a.source}</div>${acc && flagged.has(acc) ? `<a class="chip bad" href="#/case/${P.data.tx[alerts().find((a) => P.data.tx[a.i].from === acc).i].id}">has alerts</a>` : ''}</td><td><b>${esc(e.b.name)}</b><div class="small mono mute">${esc(e.b.id)} · ${e.b.source}</div></td>${['name', 'id', 'phone', 'email', 'dob'].map((f) => `<td><span class="chip ${e.ev[f] > 0.85 ? 'ok' : e.ev[f] > 0.4 ? 'warn' : ''}">${e.ev[f].toFixed(2)}</span></td>`).join('')}<td style="min-width:120px"><div class="bar"><span style="width:${e.p * 100}%"></span></div><span class="small">${pct(e.p, 0)} · ${e.band}</span></td><td>${dec[k] ? `<span class="chip ${dec[k] === 'confirmed' ? 'ok' : 'bad'}">${dec[k]}</span>` : S.can('verdict') ? `<div class="row"><button class="btn sm" data-act="er" data-k="${esc(k)}" data-d="confirmed">✓</button><button class="btn sm" data-act="er" data-k="${esc(k)}" data-d="rejected">✗</button></div>` : '<span class="small mute">sign in</span>'}</td></tr>`; }).join('')}</table></div>
      <p class="small mute">Weights are hand-set (Fellegi-Sunter style log-odds), not learned. Near-duplicates of different people (same name, different phone and DOB) are included on purpose to show that a similar name alone is not enough.</p></div>`;
  }

  // ---------- METHOD ----------
  function vMethod() {
    const e = P.evals, v = active(), cnt = P.data.tx.length, fr = P.y.reduce((a, b) => a + b, 0);
    return header('Method & limits', 'The technical note, short form. All numbers on this page are computed live from the pipeline run in this browser.', '<button class="btn sm" data-act="print">⎙ Print / save as PDF</button>') +
      `<div class="grid g2"><div class="card"><h3>Data and provenance</h3><ul class="tight small">
        <li><b>Source:</b> ${FT.CUSTOM ? `uploaded file <b>${esc(FT.CUSTOM.name)}</b> (${FT.CUSTOM.rows.toLocaleString()} rows, ${FT.CUSTOM.skipped} invalid rows skipped). Devices, KYC and label delays are synthesised. The synthetic-data notes below describe the built-in demo.</li><li><b>Built-in demo:</b> ` : ''}generated in-browser by a seeded simulator (seed ${C.seed}) using the PaySim schema (step, type, amount, origin/destination, balance before). It is <b>not</b> PaySim and no figure here is a PaySim result.</li>
        <li><b>Size:</b> ${cnt.toLocaleString()} transactions over ${C.days} days (${C.days * 24} hourly steps); ${fr} labelled fraud (${pct(fr / cnt, 2)}), deliberately imbalanced.</li>
        <li><b>Entities:</b> ${P.data.customers.length} customers with KYC fields, ${Object.keys(P.data.devices).length} devices, ${P.data.merchants.length} merchants, ${P.data.mules.length} synthetic mule accounts, ${P.data.kyc.length} identity records from 4 source systems.</li>
        <li><b>Behaviour:</b> diurnal and weekly cycles; households sharing a device; occasional new phones; legitimate large transfers; festival surge from day ${C.surgeDay + 1}.</li>
        <li><b>Fraud:</b> account takeover drains + mule cash-outs (all period); daytime scam payments split across mules (from day ${C.tacticDay + 1}) = a new tactic.</li>
        <li><b>Delayed labels:</b> fraud confirmed 1-10 days later; legitimate settles after 48h.</li>
        <li><b>Privacy:</b> no real customer or personal data anywhere.</li></ul></div>
      <div class="card"><h3>Detection and evaluation</h3><ul class="tight small">
        <li><b>Features:</b> ${FT.FEATURES.length} past-only features (balance share, new device, device sharing, new receiver, receiver fan-in, velocity, night, amount vs usual, KYC). Post-transaction balances are excluded because they leak the label.</li>
        <li><b>Split:</b> time-aware. Train D1-D${C.trainEnd}, validation D${C.trainEnd + 1}-D${C.valEnd}, test D${C.valEnd + 1}-D${C.days}. No shuffling.</li>
        <li><b>Imbalance:</b> class-weighted loss for both learned models; judged by PR-AUC against the base rate.</li>
        <li><b>Thresholds:</b> frozen on validation (High: precision ≥ 80%; Medium: recall ≥ 90%).</li>
        <li><b>Results (test):</b> LR PR-AUC ${e.lr.test.pr.toFixed(3)}, boosted stumps ${e.boost.test.pr.toFixed(3)}, rules ${e.rules.test.pr.toFixed(3)}; no-skill ${pct(e.lr.test.base, 2)}. Validation PR-AUC ${e.lr.val.pr.toFixed(3)} / ${e.boost.val.pr.toFixed(3)} / ${e.rules.val.pr.toFixed(3)}. Active: ${modelName(v.model)} v#${v.v}.</li>
        <li><b>Explanations:</b> exact per-feature contributions (LR: coefficient × standardised value; stumps: summed leaf outputs).</li></ul></div>
      <div class="card"><h3>Monitoring</h3><ul class="tight small"><li>Two user-chosen windows; PSI (decile bins of A) and two-sample KS on a chosen feature; alert rate with Wilson 95% intervals.</li><li>Precision/recall on matured labels only, with Wilson intervals; unmatured labels excluded.</li><li>Output labels: data change vs performance change vs both, always phrased as a reason to review.</li><li>Formal detectors: Page-Hinkley, best single change point with step-vs-trend shape (sudden/gradual), lag-7 autocorrelation (recurring).</li><li>Legitimate change: per-type breakdown and weekday-adjusted expected volume.</li></ul></div>
      <div class="card"><h3>Known limits</h3><ul class="tight small"><li>Simulated data; metrics will not transfer to a real bank. 30 days give no real seasonality.</li><li>Reviewed cases skew to the highest scores, so reviewed precision is biased.</li><li>Shared devices and merchants are not always fraud; links are leads, hubs are not expanded.</li><li>Hindsight evaluation of challengers uses labels that only mature later.</li><li>The sign-in is a demo identity to show roles and four-eyes approval, not security. Data is stored in this browser only.</li><li>Agents are deterministic rules, not an LLM; they summarise, they do not decide.</li></ul></div></div>
      <div class="card" style="margin-top:14px"><h3>Implemented vs proposed</h3><table><tr><th>Capability</th><th>PS requirement</th><th>Status</th></tr>
      ${[['Baseline LR + boosted challenger + transparent rules, time-aware split, confusion matrix, precision/recall, PR curves', 'Must-have: detection', 1], ['Case view: facts, reasons, linked records in timestamp order, related entities', 'Must-have: investigation', 1], ['Two-window comparison: PSI, KS, alert rate, matured-label performance with CIs, data vs performance change', 'Must-have: drift', 1], ['Verdict capture (3 outcomes), append-only hash-chained log, reviewed precision by band', 'Must-have: feedback', 1], ['Interpretation text on every drift output; limitations listed', 'Must-have: interpretation', 1], ['Page-Hinkley, change-point shape (sudden/gradual), weekly recurrence', 'Good-to-have: formal drift', 1], ['Per-type breakdown + weekday-adjusted volume', 'Good-to-have: seasonality', 1], ['Blocking + Jaro-Winkler entity resolution with confidence bands and human confirm/reject', 'Good-to-have: entity resolution', 1], ['Interactive multi-hop graph, hub guard, paths to risk entities', 'Good-to-have: multi-hop graph', 1], ['Champion vs challenger comparison, threshold lab, four-eyes approval, rollback', 'Good-to-have: champion-challenger', 1], ['Label clock (delayed labels), simulated reviewers, feedback-informed retrain, evidence agents', 'Good-to-have: delayed feedback & agentic', 1], ['Real PaySim/IEEE-CIS ingestion, LLM narrative, server-side storage and real authentication', 'Future', 0]].map(([a, b, c]) => `<tr><td>${a}</td><td class="small">${b}</td><td><span class="chip ${c ? 'ok' : ''}">${c ? 'Implemented' : 'Proposed'}</span></td></tr>`).join('')}</table></div>`;
  }

  // ---------- router ----------
  const tourSteps = [
    ['#/overview', 'The loop', 'Drishti connects four steps: detect, connect, monitor, feedback. The banner already reports a monitoring signal, phrased as a reason to look.'],
    ['#/detect', '1 · Detect', 'Three detectors trained on the first days, thresholds frozen on a later validation window, judged on the final unseen days. See the confusion matrices, PR curves and the ranked alert queue.'],
    ['#/case', '2 · Connect', 'The top open alert: facts, exact reasons, linked records in time order and a multi-hop entity graph. Press "Run agents" for an evidence summary, then record a verdict.'],
    ['#/monitor', '3 · Monitor', 'Window A (before) vs B (after day 21): PSI/KS on a feature, alert rate and matured-label performance, plus formal detectors and a seasonality check.'],
    ['#/feedback', '4 · Feedback', 'Verdicts land in an append-only log. Try the threshold lab or the feedback-informed challenger, propose a change, then approve it as a different risk lead.'],
    ['#/method', 'Technical note', 'Dataset, preprocessing, evaluation, results and limits, all computed live. Print it as the brief technical note.'],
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
  function vHome() {
    const e = P.evals, c = P.champ, fr = P.y.reduce((a, b) => a + b, 0);
    const steps = [
      ['01 · DETECT', 'Flag it', 'Every payment gets a risk score from a time-aware model. Only what crosses a frozen threshold becomes an alert, and each alert says why.', ['Logistic regression baseline, boosted challenger, transparent rules', 'Past-only features, no future leakage', 'Exact per-feature reasons on every alert'], 'detect'],
      ['02 · CONNECT', 'Trace it', 'Open a case and see the accounts, receivers and devices around it, in time order and in a 2D/3D graph. Every link states its reason.', ['Same sender, receiver or device within ±7 days', 'Hubs are shown, not expanded; paths to mule accounts', 'Evidence agents write a summary; a person decides'], 'case'],
      ['03 · MONITOR', 'Watch for change', 'Compare two time windows. See whether the data moved, the alert rate moved, or performance on confirmed labels moved. They are different things.', ['PSI and KS on every feature, Wilson intervals', 'Page-Hinkley and change-point shape (sudden, gradual, recurring)', 'Seasonality check; a reason to look, not a verdict'], 'monitor'],
      ['04 · FEEDBACK', 'Learn from people', 'Reviewer verdicts are kept, never edited. They check the detector and train a challenger. A named risk lead approves any change.', ['Append-only, hash-chained verdict log', 'Delayed-label clock and feedback-informed challenger', 'Four-eyes approval, rollback, audit trail'], 'feedback'],
    ];
    return `<section class="hero"><div class="hero-txt">
        <div class="eyebrow">WCE Hackathon 2027 · Adaptive financial crime intelligence</div>
        <h1 class="big">See the fraud.<br><span class="grad">Trace it. Keep watch.</span><br>Learn from people.</h1>
        <p class="lead">Drishti (दृष्टि, "sight") flags risky payments, shows how accounts and devices connect, watches for change over time and records every human decision. It is built to help a reviewer, not to replace one.</p>
        <div class="row"><a class="btn pri" href="#/overview">Open the live app →</a><button class="btn" data-act="tour">▶ Guided demo</button><a class="btn" href="#/home" data-act="toloop">See how it works</a></div>
        <p class="small mute">Demo data is synthetic. No real customers. Everything, including saving decisions, runs in your browser.</p></div>
        <div class="hero-vis"><canvas id="heroCv"></canvas></div></section>
      <div class="grid g4 stats">
        <div class="card"><b>${P.data.tx.length.toLocaleString('en-IN')}</b><span>Transactions in the demo month</span><small>synthetic, PaySim schema</small></div>
        <div class="card"><b>${pct(fr / P.data.tx.length, 2)}</b><span>Fraud rate (labelled)</span><small>deliberately imbalanced</small></div>
        <div class="card"><b>${e[c].val.pr.toFixed(2)}</b><span>Validation PR-AUC, champion</span><small>vs ${pct(e.lr.val.base, 1)} no-skill</small></div>
        <div class="card"><b>${pct(e[c].test.med.recall, 0)}</b><span>Recall at Medium, test</span><small>out-of-sample, after a fraud-tactic change</small></div>
      </div>
      <h2 id="loop" style="margin-top:34px">The loop <span class="mute small">one closed loop from a flagged payment to a human decision</span></h2>
      <div class="grid g2">${steps.map(([n, h, p, b, r]) => `<a class="card step" href="#/${r}"><div class="n">${n}</div><h3>${h}</h3><p class="small">${p}</p><ul class="tight small">${b.map((x) => `<li>${x}</li>`).join('')}</ul><span class="small" style="color:var(--accent2)">Open ${h.toLowerCase()} →</span></a>`).join('')}</div>
      <div class="grid g2" style="margin-top:34px">
        <div class="card"><div class="eyebrow">Built for the reviewer</div><h2>A workspace, not a score table</h2><p class="small">Open a case and see the facts, the top reasons, the linked records in time order and a 3D map of the entities around it. Run the evidence agents. Record a verdict. The log keeps it and never edits it.</p>
          <ul class="tight small"><li>Alert queue with risk bands and plain-language reasons</li><li>Time-ordered timeline across senders, receivers and devices</li><li>Role-gated verdicts, proposals and four-eyes approvals</li><li>Entity resolution across core, cards, loans and legacy records</li></ul><a class="btn pri" href="#/case">Open a case →</a></div>
        <div class="card"><div class="eyebrow">What makes Drishti different</div><h2>Works end to end, anywhere</h2><ul class="tight small">
          <li><b>No backend:</b> the data simulator, models, drift detectors and governance all run in the browser. Deploy to any static host and every button works.</li>
          <li><b>Honest drift story:</b> a real new fraud tactic appears, the monitor flags it, reviewers label it, and a feedback-trained challenger is proposed and approved.</li>
          <li><b>Beyond the must-haves:</b> formal drift detectors, seasonality analysis, entity resolution, multi-hop 2D/3D graph, champion vs challenger, delayed labels, evidence agents.</li>
          <li><b>Tamper evidence:</b> verdicts and audit entries are hash-chained, and the app shows whether the chain is intact.</li></ul></div></div>
      <h2 style="margin-top:34px">Design principles <span class="mute small">what it will and will not do</span></h2>
      <div class="grid g4">${[['A reason to look, not a verdict', 'Drift and link signals open questions. They never declare fraud or model failure.'], ['Explainable by default', 'Every alert carries its top reasons. Every link carries why it exists.'], ['No silent model changes', 'No automatic retraining. Every change is proposed, assessed and approved by a different named person.'], ['Honest about the data', 'The demo data is synthetic in the PaySim format, and it is labelled that way everywhere.']].map(([h, p]) => `<div class="card"><h3>${h}</h3><p class="small mute">${p}</p></div>`).join('')}</div>
      <div class="card" style="margin-top:34px"><div class="eyebrow">Straight talk</div><h2>What this is, and is not</h2><ul class="tight small">
        <li>The data is generated in the PaySim format; it is not PaySim. Results will not transfer to a real bank.</li>
        <li>One simulated month cannot show real seasonality. Drift results are signals to check, not findings.</li>
        <li>Reviewed precision is biased toward the highest-scored alerts, and the app says so.</li>
        <li>The role sign-in demonstrates human oversight, not security. Decisions are stored in this browser only.</li></ul>
        <div class="row" style="margin-top:10px"><a class="btn pri" href="#/overview">Open Drishti →</a><a class="btn" href="#/method">Read the technical note</a></div></div>
      <p class="small mute" style="text-align:center;margin:28px 0 8px">Drishti · built for the WCE Hackathon 2027 PS1 problem statement · synthetic demo data</p>`;
  }

  function render() {
    const [r, arg] = location.hash.replace(/^#\/?/, '').split('/');
    const route = r || 'home';
    document.body.classList.toggle('landing', route === 'home');
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === route));
    const V = { home: vHome, overview: vOverview, detect: vDetect, case: () => vCase(arg), monitor: vMonitor, feedback: vFeedback, entities: vEntities, method: vMethod }[route] || vOverview;
    try { view.innerHTML = V(); } catch (err) { console.error(err); view.innerHTML = `<div class="banner bad"><b>Something went wrong rendering this view.</b>${esc(err.message)}</div>`; }
    if (route === 'case') afterCase();
    if (route === 'home') FT.heroLoop($('#heroCv'));
    setUserBtn();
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
  function newVersion(p, approver) {
    S.s.versions.forEach((x) => { if (x.active) { x.active = false; x.status = 'retired'; } });
    const nv = { v: Math.max(...S.s.versions.map((x) => x.v)) + 1, model: p.model, medium: p.medium, high: p.high, status: 'approved', active: true, approvedBy: approver, rationale: p.rationale, fbCut: p.fbCut, fbAt: p.fbAt, proposedBy: p.by };
    S.s.versions.push(nv); return nv;
  }
  view.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]'); if (go && !e.target.closest('a,button')) { location.hash = go.dataset.go; return; }
    const tb = e.target.closest('[data-tab]'); if (tb) { st.tab = tb.dataset.tab; return rerender(); }
    const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT') return;
    const act = b.dataset.act;
    if (act === 'tour') tour(0);
    if (act === 'toloop') { e.preventDefault(); $('#loop').scrollIntoView({ behavior: 'smooth' }); }
    if (act === 'signin') signIn();
    if (act === 'pg') { st.page += +b.dataset.d; rerender(); }
    if (act === 'csv') { const lv = S.latestVerdicts(); download('drishti_alerts.csv', 'txn_id,time,type,amount,from,to,device,score,band,verdict\n' + alerts().map((a) => { const t = P.data.tx[a.i]; return [t.id, when(t), t.type, t.amount, t.from, t.to, t.device, a.score.toFixed(5), a.band, lv[t.id] ? lv[t.id].verdict : ''].join(','); }).join('\n'), 'text/csv'); }
    if (act === 'vsel') { st.verdictSel = b.dataset.v; const note = $('#vnote') && $('#vnote').value; rerender(); if (note) $('#vnote').value = note; }
    if (act === 'vsave') {
      if (!S.can('verdict')) return signIn();
      const t = P.data.tx[st.caseIdx], note = $('#vnote').value.trim().slice(0, 500);
      S.addVerdict(t.id, st.verdictSel, note, 'human'); st.verdictSel = null;
      FT.toast(`Verdict recorded for <b>${t.id}</b>. It is appended to the log and cannot be edited.`, 'ok'); rerender();
    }
    if (act === 'agents') runAgents(true);
    if (act === 'g3d') { st.g3d = b.dataset.v === '1'; afterCase(); document.querySelectorAll('[data-act=g3d]').forEach((x) => x.classList.toggle('on', x === b)); }
    if (act === 'copysum') { if (!st.summary) runAgents(false); navigator.clipboard && navigator.clipboard.writeText(st.summary).then(() => FT.toast('Evidence summary copied', 'ok'), () => FT.toast('Copy blocked by the browser', 'bad')); }
    if (act === 'preset') { const p = presets()[+b.dataset.p]; Object.assign(st.mon, { a0: p[1], a1: p[2], b0: p[3], b1: p[4] }); rerender(); }
    if (act === 'pickfeat') { st.mon.feat = b.dataset.f; rerender(); }
    if (act === 'savedrift') {
      if (!S.can('verdict')) return signIn();
      const m = st.mon, r = monitorCompute(m.a0, m.a1, m.b0, m.b1, m.feat);
      (S.s.driftLog = S.s.driftLog || []).push({ at: new Date().toISOString(), by: S.s.user.name, a: `D${m.a0 + 1}-D${m.a1}`, b: `D${m.b0 + 1}-D${m.b1}`, feat: FEATS[m.feat][0], psi: r.psi.psi, headline: r.headline, perf: r.perfChange, ver: active().v });
      S.audit('drift-log', `${FEATS[m.feat][0]} D${m.a0 + 1}-D${m.a1} vs D${m.b0 + 1}-D${m.b1}: ${r.headline}`);
      FT.toast('Comparison saved to the drift log', 'ok'); rerender();
    }
    if (act === 'simulate') {
      const lv = S.latestVerdicts(), r = FT.rng(Date.now() & 0xffff), pick = alerts().filter((a) => !lv[P.data.tx[a.i].id]).slice(0, 25);
      pick.forEach((a) => { const truth = P.y[a.i], u = r(); const v = u < 0.1 ? 'review' : u < 0.95 ? (truth ? 'suspicious' : 'legit') : truth ? 'legit' : 'suspicious'; S.addVerdict(P.data.tx[a.i].id, v, 'Simulated reviewer (85% accurate)', 'simulated'); });
      S.audit('simulate', `${pick.length} simulated reviewer verdicts added`); FT.toast(`${pick.length} simulated verdicts added (marked "simulated")`, 'ok'); rerender();
    }
    if (act === 'lowsample') {
      const v = active(), sc = modelOf(v).scores, r = FT.rng(Date.now() & 0xffff), lv = S.latestVerdicts();
      const pool = P.split.test.filter((k) => sc[k] < v.medium && !lv[P.data.tx[k].id]), pick = [];
      while (pick.length < 30 && pool.length) pick.push(P.data.tx[pool.splice(r.int(pool.length), 1)[0]].id); // uniform, without replacement
      S.s.lowSample = (S.s.lowSample || []).concat(pick); S.audit('low-sample', `${pick.length} random low-score payments sent for review`);
      FT.toast(`${pick.length} random low-score payments added to the review sample`, 'ok'); rerender();
    }
    if (act === 'lowsim') {
      const lv = S.latestVerdicts(), r = FT.rng(Date.now() & 0xfff), idOf = {}; P.data.tx.forEach((t, k) => (idOf[t.id] = k));
      const todo = (S.s.lowSample || []).filter((id) => !lv[id]);
      todo.forEach((id) => { const truth = P.y[idOf[id]], u = r(); S.addVerdict(id, u < 0.97 ? (truth ? 'suspicious' : 'legit') : truth ? 'legit' : 'suspicious', 'Simulated reviewer on low-score sample', 'simulated'); });
      S.audit('simulate', `${todo.length} simulated verdicts on the low-score sample`); rerender();
    }
    if (act === 'exportlog') download('drishti_verdicts.json', JSON.stringify(S.s.verdicts, null, 2));
    if (act === 'exportaudit') download('drishti_audit.json', JSON.stringify({ audit: S.s.audit, versions: S.s.versions, proposals: S.s.proposals }, null, 2));
    if (act === 'labreset') { st.lab.medium = P.th[st.lab.model].medium; st.lab.high = P.th[st.lab.model].high; rerender(); }
    if (act === 'propose' || act === 'proposefb') {
      if (!S.can('propose')) return signIn();
      const fb = act === 'proposefb';
      const rat = fb ? `Feedback-informed boosted stumps trained on D1-D${st.fbRes.cut} (matured labels + ${st.fbRes.fromVerdicts} verdicts). Hindsight PR-AUC ${st.fbRes.chal.pr.toFixed(3)} vs ${st.fbRes.champ.pr.toFixed(3)}.` : ($('#rat').value || '').trim();
      if (rat.length < 15) return FT.toast('Rationale needs 15+ characters', 'bad');
      if (!fb && st.lab.medium > st.lab.high) return FT.toast('Medium threshold must not exceed High', 'bad');
      const p = fb ? { model: 'fb', medium: st.fbRes.th.medium, high: st.fbRes.th.high, fbCut: st.fbRes.cut, fbAt: new Date().toISOString() } : { model: st.lab.model, medium: st.lab.medium, high: st.lab.high };
      Object.assign(p, { id: S.s.proposals.length + 1, by: S.s.user.name, at: new Date().toISOString(), rationale: rat.slice(0, 500), status: 'pending' });
      S.s.proposals.push(p); S.audit('propose', `#${p.id} ${modelName(p.model)} med ${p.medium.toFixed(4)} high ${p.high.toFixed(4)}`);
      st.tab = 'gov'; FT.toast(`Proposal #${p.id} saved. A risk lead other than you must approve it.`, 'ok'); rerender();
    }
    if (act === 'approve' || act === 'reject') {
      const p = S.s.proposals.find((x) => x.id === +b.dataset.id);
      if (!S.can('approve')) return FT.toast('Only a risk lead can decide', 'bad');
      if (p.by === S.s.user.name) return FT.toast('Four-eyes rule: you cannot approve or reject your own proposal. Sign in as a different risk lead.', 'bad');
      p.status = act === 'approve' ? 'approved' : 'rejected'; p.decidedBy = S.s.user.name;
      if (act === 'approve') { const nv = newVersion(p, S.s.user.name); if (p.model === 'fb') fbCache[nv.v] = fbCache['p' + p.id]; S.audit('approve', `#${p.id} → version #${nv.v} active`); st.lab = null; FT.toast(`Version #${nv.v} is now active. Alerts were re-scored.`, 'ok'); }
      else { S.audit('reject', `#${p.id}`); FT.toast(`Proposal #${p.id} rejected`); }
      S.save(); rerender();
    }
    if (act === 'rollback') { const x = S.s.versions.find((y) => y.v === +b.dataset.v); const nv = newVersion(Object.assign({}, x, { rationale: 'Rollback to v#' + x.v, by: S.s.user.name }), S.s.user.name); S.audit('rollback', `to v#${x.v} as v#${nv.v}`); S.save(); st.lab = null; rerender(); }
    if (act === 'train') {
      const cut = +$('#cut').value; b.disabled = true; b.textContent = 'Training…';
      setTimeout(() => {
        const r = FT.feedbackChallenger(P, cut, S.latestVerdicts()), v = active(), cur = modelOf(v).scores;
        const ix = P.data.tx.reduce((a, t, i) => (t.day >= cut && a.push(i), a), []);
        const ev = (s, th) => Object.assign(M.confusion(s, P.y, ix, th), { pr: M.prAuc(s, P.y, ix), roc: M.rocAuc(s, P.y, ix) });
        st.fbRes = Object.assign(r, { cut, champ: ev(cur, v.medium), chal: ev(r.scores, r.th.medium), evalN: ix.length, evalPos: ix.reduce((a, i) => a + P.y[i], 0) });
        S.audit('challenger', `Trained feedback-informed LR, cut D${cut}`); rerender();
      }, 30);
    }
    if (act === 'er') { S.s.er[b.dataset.k] = b.dataset.d; S.audit('entity', `${b.dataset.k} ${b.dataset.d}`); S.save(); rerender(); }
    if (act === 'resetall') { if (confirm('Delete all verdicts, proposals, versions and audit entries stored in this browser? This cannot be undone.')) { S.reset(); fbCache = {}; st.lab = null; st.fbRes = null; initVersions(); applyTheme(); rerender(); FT.toast('Demo data reset'); } }
    if (act === 'print') window.print();
    if (act === 'backdemo') location.reload(); // synthetic demo is rebuilt from the seed; uploaded data is never stored
  });
  function loadCsv(file) {
    const msg = (m) => { const el = $('#csvmsg'); if (el) el.textContent = m; };
    if (file.size > 60e6) return FT.toast('File is larger than 60 MB. Use a sample of the PaySim file (e.g. the first 150,000 rows).', 'bad');
    msg('Reading…'); const rd = new FileReader();
    rd.onerror = () => FT.toast('Could not read the file', 'bad');
    rd.onload = () => setTimeout(() => {
      try {
        const res = FT.parsePaySim(String(rd.result)), days = res.days;
        if (days < 6) throw new Error('Need at least 6 days of steps for a time-aware split (found ' + days + ').');
        const save = Object.assign({}, C);
        Object.assign(C, { days, trainEnd: Math.max(2, Math.round(days * 0.47)), valEnd: Math.max(3, Math.round(days * 0.7)) });
        C.surgeDay = C.tacticDay = C.valEnd;
        const cnt = (a, b) => res.data.tx.filter((t) => t.day >= a && t.day < b && t.fraud).length;
        if (!cnt(0, C.trainEnd) || !cnt(C.trainEnd, C.valEnd) || !cnt(C.valEnd, C.days)) { Object.assign(C, save); throw new Error('Each of train, validation and test needs at least one fraud row. Include more steps.'); }
        msg('Training…');
        P = FT.runPipeline(res.data); custByAcct = {}; P.data.customers.forEach((c) => (custByAcct[c.account] = c));
        FT.CUSTOM = { name: file.name.slice(0, 80), rows: res.data.tx.length, skipped: res.skipped };
        S.KEY = 'drishti.v1.csv'; S.reset(); fbCache = {}; st.lab = null; st.fbRes = null; st.caseIdx = null;
        st.mon = { a0: defWin()[0], a1: C.valEnd, b0: C.valEnd, b1: C.days, feat: 'amount' };
        initVersions(); S.audit('dataset', 'Loaded ' + FT.CUSTOM.name + ' (' + FT.CUSTOM.rows + ' rows)');
        FT.toast('Loaded <b>' + esc(FT.CUSTOM.name) + '</b>: ' + FT.CUSTOM.rows.toLocaleString() + ' rows, ' + P.y.reduce((a, b) => a + b, 0) + ' fraud. All views now use it.', 'ok');
        location.hash = '#/overview'; render();
      } catch (err) { msg(''); FT.toast(esc(err.message), 'bad'); }
    }, 30);
    rd.readAsText(file);
  }
  view.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.act === 'csvload' && t.files[0]) return loadCsv(t.files[0]);
    if (t.dataset.set) { st[t.dataset.set] = /^(hops|win)$/.test(t.dataset.set) ? +t.value : t.value; st.page = 0; rerender(); }
    if (t.dataset.mon) { st.mon[t.dataset.mon] = t.dataset.mon === 'feat' ? t.value : +t.value; if (st.mon.a1 <= st.mon.a0) st.mon.a1 = st.mon.a0 + 1; if (st.mon.b1 <= st.mon.b0) st.mon.b1 = st.mon.b0 + 1; rerender(); }
    if (t.dataset.lab === 'model') { st.lab = { model: t.value, medium: P.th[t.value].medium, high: P.th[t.value].high }; rerender(); }
    if (t.dataset.act === 'clock') { S.s.clockH = +t.value; S.save(); S.audit('label-clock', 'D' + t.value / 24); rerender(); }
  });
  view.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.lab === 'medium' || t.dataset.lab === 'high') { st.lab[t.dataset.lab] = Math.pow(10, +t.value); clearTimeout(st.lt); st.lt = setTimeout(() => { const rat = $('#rat') && $('#rat').value; rerender(); if (rat) $('#rat').value = rat; }, 120); }
  });
  $('#q').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return; const q = e.target.value.trim().toUpperCase(); if (!q) return;
    const sc = modelOf(active()).scores;
    let t = P.data.tx.find((x) => x.id === q || x.id === 'T' + q.replace(/^T/, '').padStart(6, '0'));
    if (!t && P.index[q]) { const best = P.index[q].slice().sort((a, b) => sc[b] - sc[a])[0]; t = P.data.tx[best]; FT.toast(`Showing the highest-scored transaction involving <b>${esc(q)}</b>`); }
    if (t) location.hash = '#/case/' + t.id; else FT.toast(`Nothing found for <b>${esc(q)}</b>. Try T000123, A50012, D70010 or M30005.`, 'bad');
  });
  $('#userBtn').onclick = signIn;
  $('#tourBtn').onclick = () => tour(0);
  const applyTheme = () => document.documentElement.setAttribute('data-theme', S.s.theme || 'dark');
  $('#themeBtn').onclick = () => { S.s.theme = S.s.theme === 'light' ? 'dark' : 'light'; S.save(); applyTheme(); };
  window.addEventListener('hashchange', () => { st.verdictSel = null; render(); window.scrollTo(0, 0); });

  // ---------- boot ----------
  S.load(); applyTheme();
  setTimeout(() => {
    try {
      const t0 = performance.now();
      P = FT.runPipeline();
      P.data.customers.forEach((c) => (custByAcct[c.account] = c));
      initVersions();
      console.info(`Drishti pipeline ready in ${Math.round(performance.now() - t0)} ms`);
      $('#loading').remove(); render();
    } catch (err) { console.error(err); $('#loading').innerHTML = `<div><b>Pipeline failed</b><div class="mute">${esc(err.message)}</div></div>`; }
  }, 30);
})();
