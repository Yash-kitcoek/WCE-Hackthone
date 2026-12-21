// Features (past-only), models (LR baseline, boosted-stump challenger, transparent rules) and metrics.
var FT = window.FT || (window.FT = {});

FT.FEATURES = [
  ['logAmt', 'Transaction amount (log)'],
  ['ratio', 'Share of balance moved'],
  ['drain', 'Drains >80% of balance'],
  ['isTransfer', 'Type is TRANSFER'],
  ['isCashOut', 'Type is CASH_OUT'],
  ['newDevice', 'New device for this sender'],
  ['devShare', 'Accounts on this device (7d)'],
  ['newRecv', 'First payment to this receiver'],
  ['fanIn', 'Senders into receiver (24h)'],
  ['velocity', 'Sender payments in last 24h'],
  ['night', 'Night-time (00:00-05:59)'],
  ['amtDev', 'Amount vs sender\'s usual'],
  ['kycHigh', 'High KYC risk customer'],
  ['passThru', 'Amount vs money just received (24h)'],
  ['recvSenders', 'Different senders paying receiver (72h)'],
  ['recvAge', 'How long the receiver has been seen'],
  ['newRecvBurst', 'New receivers paid by sender (6h)'],
];

// Every feature uses only events strictly before the current transaction (no future leakage).
// Post-transaction balances are never used.
FT.buildFeatures = function (data) {
  const devAcc = {}, senderDev = {}, senderRecv = {}, recvIn = {}, senderHist = {}, sAmt = {}, inflow = {}, firstSeen = {}, newPaid = {};
  const kycOf = {}; data.customers.forEach((c) => (kycOf[c.account] = c.kyc));
  const tx = data.tx, X = new Array(tx.length);
  for (let i = 0; i < tx.length; i++) {
    const t = tx[i], s = t.step;
    const dA = (devAcc[t.device] = devAcc[t.device] || []);
    const devShare = new Set(dA.filter((e) => e[0] > s - 168).map((e) => e[1])); devShare.add(t.from);
    const sd = (senderDev[t.from] = senderDev[t.from] || new Set());
    const sr = (senderRecv[t.from] = senderRecv[t.from] || new Set());
    const ri = (recvIn[t.to] = recvIn[t.to] || []);
    const fan = new Set(ri.filter((e) => e[0] > s - 24).map((e) => e[1])); fan.add(t.from);
    const sh = (senderHist[t.from] = senderHist[t.from] || []);
    const vel = sh.filter((x) => x > s - 24).length;
    const st = (sAmt[t.from] = sAmt[t.from] || { n: 0, m: 0 });
    const la = Math.log1p(t.amount);
    const ratio = t.oldBal > 0 ? Math.min(1.5, t.amount / t.oldBal) : 1.5;
    const ext = t.to.startsWith('A');
    const inf = (inflow[t.from] || []).filter((e) => e[0] > s - 24).reduce((a, e) => a + e[1], 0);
    const rs72 = new Set(ri.filter((e) => e[0] > s - 72).map((e) => e[1]));
    const age = firstSeen[t.to] == null ? 0 : s - firstSeen[t.to];
    const np = (newPaid[t.from] || []).filter((e) => e > s - 6).length;
    X[i] = [la, ratio, ratio > 0.8 ? 1 : 0, t.type === 'TRANSFER' ? 1 : 0, t.type === 'CASH_OUT' ? 1 : 0,
      sd.size > 0 && !sd.has(t.device) ? 1 : 0, Math.log1p(devShare.size - 1),
      ext && sr.size > 0 && !sr.has(t.to) ? 1 : 0, ext ? Math.log1p(fan.size - 1) : 0,
      Math.log1p(vel), t.hour < 6 ? 1 : 0, st.n > 2 ? la - st.m : 0, kycOf[t.from] === 'high' ? 1 : 0,
      inf > 0 ? Math.min(2, t.amount / inf) : 0, ext ? Math.log1p(rs72.size) : 0, ext ? Math.log1p(age / 24) : 0, Math.log1p(np)];
    // update state AFTER computing features
    dA.push([s, t.from]); if (dA.length > 60) dA.shift();
    if (ext && sr.size > 0 && !sr.has(t.to)) { const q = (newPaid[t.from] = newPaid[t.from] || []); q.push(s); if (q.length > 20) q.shift(); }
    sd.add(t.device); sr.add(t.to);
    ri.push([s, t.from]); if (ri.length > 60) ri.shift();
    sh.push(s); if (sh.length > 40) sh.shift();
    st.m = (st.m * st.n + la) / (st.n + 1); st.n++;
    if (firstSeen[t.to] == null) firstSeen[t.to] = s;
    const into = t.type === 'CASH_IN' ? t.from : ext ? t.to : null;
    if (into) { const f = (inflow[into] = inflow[into] || []); f.push([s, t.amount]); if (f.length > 30) f.shift(); }
  }
  return X;
};

FT.sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

FT.standardizer = function (X, idx) {
  const d = X[0].length, mu = new Array(d).fill(0), sd = new Array(d).fill(0);
  idx.forEach((i) => X[i].forEach((v, j) => (mu[j] += v))); mu.forEach((v, j) => (mu[j] = v / idx.length));
  idx.forEach((i) => X[i].forEach((v, j) => (sd[j] += (v - mu[j]) ** 2))); sd.forEach((v, j) => (sd[j] = Math.sqrt(v / idx.length) || 1));
  return { mu, sd, apply: (x) => x.map((v, j) => (v - mu[j]) / sd[j]) };
};

// Logistic regression, class-weighted, Adam optimiser, L2.
FT.trainLR = function (X, y, idx, opts) {
  opts = opts || {};
  const std = FT.standardizer(X, idx), Z = idx.map((i) => std.apply(X[i])), Y = idx.map((i) => y[i]);
  const d = Z[0].length, w = new Array(d).fill(0); let b = 0;
  const pos = Y.reduce((a, v) => a + v, 0), wPos = (Y.length - pos) / Math.max(1, pos);
  const m = new Array(d + 1).fill(0), v = new Array(d + 1).fill(0), lr = 0.05, l2 = opts.l2 || 1e-3;
  for (let it = 1; it <= (opts.iters || 250); it++) {
    const g = new Array(d + 1).fill(0); let W = 0;
    for (let n = 0; n < Z.length; n++) {
      const z = Z[n]; let s = b; for (let j = 0; j < d; j++) s += w[j] * z[j];
      const cw = Y[n] ? wPos : 1, e = (FT.sigmoid(s) - Y[n]) * cw; W += cw;
      for (let j = 0; j < d; j++) g[j] += e * z[j]; g[d] += e;
    }
    for (let j = 0; j <= d; j++) {
      const gj = g[j] / W + (j < d ? l2 * w[j] : 0);
      m[j] = 0.9 * m[j] + 0.1 * gj; v[j] = 0.999 * v[j] + 0.001 * gj * gj;
      const step = (lr * (m[j] / (1 - 0.9 ** it))) / (Math.sqrt(v[j] / (1 - 0.999 ** it)) + 1e-8);
      if (j < d) w[j] -= step; else b -= step;
    }
  }
  return {
    kind: 'lr', name: 'Logistic regression', w, b, std,
    score: (x) => { const z = std.apply(x); let s = b; for (let j = 0; j < d; j++) s += w[j] * z[j]; return FT.sigmoid(s); },
    explain: (x) => std.apply(x).map((zj, j) => ({ f: j, c: w[j] * zj })),
  };
};

// Gradient-boosted decision stumps (Newton steps on log-loss), class-weighted.
FT.trainBoost = function (X, y, idx, opts) {
  opts = opts || {};
  const rounds = opts.rounds || 80, eta = opts.eta || 0.3, d = X[0].length;
  const Y = idx.map((i) => y[i]), pos = Y.reduce((a, v) => a + v, 0), wPos = (Y.length - pos) / Math.max(1, pos);
  const cand = []; // candidate thresholds = quantiles per feature
  for (let j = 0; j < d; j++) {
    const vals = idx.map((i) => X[i][j]).sort((a, b) => a - b), set = new Set();
    for (let q = 1; q < 20; q++) set.add(vals[Math.floor((q / 20) * vals.length)]);
    cand.push([...set]);
  }
  const F = new Array(idx.length).fill(0), stumps = [];
  for (let r = 0; r < rounds; r++) {
    const g = new Array(idx.length), h = new Array(idx.length);
    for (let n = 0; n < idx.length; n++) { const p = FT.sigmoid(F[n]), cw = (Y[n] ? wPos : 1) * (opts.weight ? opts.weight(idx[n]) : 1); g[n] = (Y[n] - p) * cw; h[n] = Math.max(1e-6, p * (1 - p) * cw); }
    let best = null;
    for (let j = 0; j < d; j++) for (const t of cand[j]) {
      let gl = 0, hl = 0, gr = 0, hr = 0;
      for (let n = 0; n < idx.length; n++) { if (X[idx[n]][j] <= t) { gl += g[n]; hl += h[n]; } else { gr += g[n]; hr += h[n]; } }
      const gain = (gl * gl) / (hl + 1) + (gr * gr) / (hr + 1);
      if (!best || gain > best.gain) best = { j, t, gain, L: (eta * gl) / (hl + 1), R: (eta * gr) / (hr + 1) };
    }
    stumps.push(best);
    for (let n = 0; n < idx.length; n++) F[n] += X[idx[n]][best.j] <= best.t ? best.L : best.R;
  }
  return {
    kind: 'boost', name: 'Boosted stumps', stumps,
    score: (x) => { let s = 0; for (const st of stumps) s += x[st.j] <= st.t ? st.L : st.R; return FT.sigmoid(s); },
    explain: (x) => { const c = new Array(d).fill(0); for (const st of stumps) c[st.j] += x[st.j] <= st.t ? st.L : st.R; return c.map((v, j) => ({ f: j, c: v })); },
  };
};

// Transparent rules: points a reviewer can recompute by hand.
FT.RULES = [
  [2, 0.5, 30, 'Drains most of the balance'], [5, 0.5, 20, 'New device'], [6, 0.6, 20, 'Device shared by 2+ accounts this week'],
  [7, 0.5, 10, 'New receiver'], [8, 0.6, 15, 'Receiver collecting from several senders'], [10, 0.5, 10, 'Night-time'],
  [3, 0.5, 5, 'Transfer'], [12, 0.5, 5, 'High KYC risk'],
];
FT.rulesModel = {
  kind: 'rules', name: 'Transparent rules',
  score: (x) => FT.RULES.reduce((s, r) => s + (x[r[0]] > r[1] ? r[2] : 0), 0) / 115,
  explain: (x) => FT.RULES.map((r) => ({ f: r[0], c: x[r[0]] > r[1] ? r[2] / 20 : 0 })),
};

// ---------- metrics ----------
FT.metrics = {
  confusion(scores, y, idx, thr) {
    let tp = 0, fp = 0, tn = 0, fn = 0;
    idx.forEach((i) => { const p = scores[i] >= thr; if (p && y[i]) tp++; else if (p) fp++; else if (y[i]) fn++; else tn++; });
    const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
    return { tp, fp, tn, fn, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, alerts: tp + fp, n: idx.length };
  },
  // Average precision (area under PR curve, step-wise)
  prAuc(scores, y, idx) {
    const s = idx.slice().sort((a, b) => scores[b] - scores[a]), P = s.reduce((a, i) => a + y[i], 0);
    if (!P) return 0; let tp = 0, ap = 0;
    s.forEach((i, k) => { if (y[i]) { tp++; ap += tp / (k + 1); } });
    return ap / P;
  },
  rocAuc(scores, y, idx) {
    const s = idx.slice().sort((a, b) => scores[a] - scores[b]); let rank = 0, sumPos = 0, P = 0;
    s.forEach((i) => { rank++; if (y[i]) { sumPos += rank; P++; } });
    const N = idx.length - P; return P && N ? (sumPos - (P * (P + 1)) / 2) / (P * N) : 0.5;
  },
  prCurve(scores, y, idx, pts) {
    const s = idx.slice().sort((a, b) => scores[b] - scores[a]), P = s.reduce((a, i) => a + y[i], 0), out = [];
    let tp = 0; const step = Math.max(1, Math.floor(s.length / (pts || 120)));
    s.forEach((i, k) => { if (y[i]) tp++; if (k % step === 0 || k === s.length - 1) out.push([P ? tp / P : 0, tp / (k + 1)]); });
    return out;
  },
  // Thresholds frozen on validation: High = lowest thr with precision >= hp, Medium = highest thr with recall >= mr
  pickThresholds(scores, y, idx, hp, mr) {
    const s = idx.slice().sort((a, b) => scores[b] - scores[a]), P = s.reduce((a, i) => a + y[i], 0);
    let tp = 0, high = scores[s[0]], med = null;
    s.forEach((i, k) => { if (y[i]) tp++; if (tp / (k + 1) >= hp && tp > 2) high = scores[i]; if (med === null && tp / P >= mr) med = scores[i]; });
    if (med === null) med = scores[s[s.length - 1]];
    return { medium: Math.min(med, high), high: Math.max(med, high) };
  },
  wilson(k, n, z) {
    z = z || 1.96; if (!n) return [0, 0, 0];
    const p = k / n, d = 1 + (z * z) / n, c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return [p, Math.max(0, c - h), Math.min(1, c + h)];
  },
};
