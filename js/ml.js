// Features (past-only), models (LR baseline, boosted-stump challenger, transparent rules) and metrics.
var FT = window.FT || (window.FT = {});

// [key, label, how it is computed, look-back window]. Everything is known before the payment is decided.
FT.FEATURES = [
  ['logAmt', 'Transaction amount (log)', 'log(1 + amount)', 'current payment'],
  ['ratio', 'Share of balance moved', 'amount / balance before, capped at 1.5', 'current payment'],
  ['drain', 'Drains >80% of balance', '1 if share of balance > 0.8', 'current payment'],
  ['isTransfer', 'Type is TRANSFER', '1 if type is TRANSFER', 'current payment'],
  ['isCashOut', 'Type is CASH_OUT', '1 if type is CASH_OUT', 'current payment'],
  ['newDevice', 'New device for this sender', '1 if the sender has history but never used this device', 'all earlier payments'],
  ['devShare', 'Accounts on this device (7d)', 'log(1 + other accounts seen on the device)', '7 days'],
  ['newRecv', 'First payment to this receiver', '1 if the sender has history but never paid this account', 'all earlier payments'],
  ['fanIn', 'Senders into receiver (24h)', 'log(1 + other distinct senders into the receiver)', '24 hours'],
  ['velocity', 'Sender payments in last 24h', 'log(1 + earlier payments by the sender)', '24 hours'],
  ['night', 'Night-time (00:00-05:59)', '1 if hour < 6', 'current payment'],
  ['amtDev', 'Amount vs sender\'s usual', 'log amount minus the sender\'s running mean (needs 3+ payments)', 'all earlier payments'],
  ['kycHigh', 'High KYC risk customer', '1 if the KYC rating is high', 'customer profile'],
  ['passThru', 'Amount vs money just received (24h)', 'amount / money received, capped at 2', '24 hours'],
  ['recvSenders', 'Different senders paying receiver (72h)', 'log(1 + distinct senders into the receiver)', '72 hours'],
  ['recvAge', 'How long the receiver has been seen', 'log(1 + days since the receiver first appeared)', 'all earlier payments'],
  ['newRecvBurst', 'New receivers paid by sender (6h)', 'log(1 + new receivers already paid)', '6 hours'],
];

// Each row only sees events that come before it in (step, sequence) order: state is updated after the features are read.
// Rolling windows expire by time, never by record count, so busy accounts keep all of their in-window events.
FT.buildFeatures = function (data) {
  const devAcc = {}, senderDev = {}, senderRecv = {}, recvIn = {}, senderHist = {}, sAmt = {}, inflow = {}, firstSeen = {}, newPaid = {};
  const kycOf = {}; data.customers.forEach((c) => (kycOf[c.account] = c.kyc));
  const get = (map, k, mk) => map[k] || (map[k] = mk());
  // drops [step, ...] entries at or beyond `hours` old from the front of a time-ordered queue
  const live = (map, k, s, hours) => { const q = get(map, k, () => []); let n = 0; while (n < q.length && q[n][0] <= s - hours) n++; if (n) q.splice(0, n); return q; };
  const others = (q, from, self) => { const set = new Set(); q.forEach((e) => { if (e[0] > from) set.add(e[1]); }); set.delete(self); return set.size; };
  const tx = data.tx, X = new Array(tx.length);
  for (let i = 0; i < tx.length; i++) {
    const t = tx[i], s = t.step, toAccount = t.to.startsWith('A') && !t.to.startsWith('ATM');
    const dev = live(devAcc, t.device, s, 168), hist = live(senderHist, t.from, s, 24), inQ = live(inflow, t.from, s, 24), burst = live(newPaid, t.from, s, 6);
    const recv = toAccount ? live(recvIn, t.to, s, 72) : [];
    const sd = get(senderDev, t.from, () => new Set()), sr = get(senderRecv, t.from, () => new Set()), st = get(sAmt, t.from, () => ({ n: 0, m: 0 }));
    const la = Math.log1p(t.amount), ratio = t.oldBal > 0 ? Math.min(1.5, t.amount / t.oldBal) : 1.5;
    const inf = inQ.reduce((a, e) => a + e[1], 0), isNewRecv = toAccount && sr.size > 0 && !sr.has(t.to);
    X[i] = [la, ratio, ratio > 0.8 ? 1 : 0, t.type === 'TRANSFER' ? 1 : 0, t.type === 'CASH_OUT' ? 1 : 0,
      sd.size > 0 && !sd.has(t.device) ? 1 : 0, Math.log1p(others(dev, -Infinity, t.from)),
      isNewRecv ? 1 : 0, Math.log1p(others(recv, s - 24, t.from)),
      Math.log1p(hist.length), t.hour < 6 ? 1 : 0, st.n > 2 ? la - st.m : 0, kycOf[t.from] === 'high' ? 1 : 0,
      inf > 0 ? Math.min(2, t.amount / inf) : 0, Math.log1p(others(recv, -Infinity, null)),
      toAccount && firstSeen[t.to] != null ? Math.log1p((s - firstSeen[t.to]) / 24) : 0, Math.log1p(burst.length)];
    dev.push([s, t.from]); hist.push([s]); sd.add(t.device); sr.add(t.to);
    if (isNewRecv) burst.push([s]);
    if (toAccount) recv.push([s, t.from]);
    st.m = (st.m * st.n + la) / (st.n + 1); st.n++;
    if (firstSeen[t.to] == null) firstSeen[t.to] = s;
    const into = t.type === 'CASH_IN' ? t.from : toAccount ? t.to : null;
    if (into) get(inflow, into, () => []).push([s, t.amount]);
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
// Rows with the same score are always handled as one group, so no result depends on row order.
// A row is flagged when score >= threshold, everywhere.
FT.metrics = {
  // Descending unique scores with cumulative counts. Rejects anything that is not a finite score or a 0/1 label.
  groups(scores, y, idx) {
    idx.forEach((i) => {
      if (!Number.isFinite(scores[i])) throw new TypeError('Score at row ' + i + ' is not a finite number');
      if (y[i] !== 0 && y[i] !== 1) throw new TypeError('Label at row ' + i + ' must be 0 or 1');
    });
    const s = idx.slice().sort((a, b) => scores[b] - scores[a]), out = []; let tp = 0, fp = 0;
    s.forEach((i, k) => { if (y[i]) tp++; else fp++; if (k === s.length - 1 || scores[s[k + 1]] !== scores[i]) out.push({ s: scores[i], tp, fp }); });
    return { list: out, P: tp, N: fp };
  },
  confusion(scores, y, idx, thr) {
    let tp = 0, fp = 0, tn = 0, fn = 0;
    idx.forEach((i) => { const p = scores[i] >= thr; if (p && y[i]) tp++; else if (p) fp++; else if (y[i]) fn++; else tn++; });
    const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
    return { tp, fp, tn, fn, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, alerts: tp + fp, n: idx.length };
  },
  // Average Precision: sum of (recall step x precision) over unique score thresholds. Shown as "PR-AUC" in the UI;
  // it is not the trapezoidal area. Undefined without positives, reported as 0.
  prAuc(scores, y, idx) {
    const g = FT.metrics.groups(scores, y, idx); if (!g.P) return 0;
    let ap = 0, prev = 0; g.list.forEach((e) => { ap += ((e.tp - prev) / g.P) * (e.tp / (e.tp + e.fp)); prev = e.tp; });
    return ap;
  },
  // Chance that a random fraud outranks a random legitimate row, ties counting half. 0.5 when one class is missing.
  rocAuc(scores, y, idx) {
    const g = FT.metrics.groups(scores, y, idx); if (!g.P || !g.N) return 0.5;
    let area = 0, tp = 0, fp = 0; g.list.forEach((e) => { area += (e.fp - fp) * (tp + e.tp) / 2; tp = e.tp; fp = e.fp; });
    return area / (g.P * g.N);
  },
  prCurve(scores, y, idx, pts) {
    const g = FT.metrics.groups(scores, y, idx), step = Math.max(1, Math.floor(g.list.length / (pts || 120)));
    return g.list.filter((_, k) => k % step === 0 || k === g.list.length - 1).map((e) => [g.P ? e.tp / g.P : 0, e.tp / (e.tp + e.fp)]);
  },
  // High = lowest threshold with precision >= hp; Medium = highest threshold with recall >= mr.
  // `achieved` is measured by applying the returned threshold; `met` is false when no threshold reaches the target.
  pickThresholds(scores, y, idx, hp, mr) {
    const M = FT.metrics, g = M.groups(scores, y, idx), NONE = 1.000001; // above every score: raises no alerts
    const at = (e) => ({ precision: e.tp / (e.tp + e.fp), recall: g.P ? e.tp / g.P : 0 }), enough = g.list.filter((e) => e.tp >= 3);
    const ok = enough.filter((e) => at(e).precision >= hp);
    const hi = ok.length ? ok[ok.length - 1] : enough.reduce((b, e) => (!b || at(e).precision > at(b).precision ? e : b), null); // fallback: the most precise one available
    const med = g.P ? g.list.find((e) => at(e).recall >= mr) : null;
    const high = hi ? hi.s : NONE, medium = med ? Math.min(med.s, high) : high, got = (t) => { const c = M.confusion(scores, y, idx, t); return { precision: c.precision, recall: c.recall }; };
    const H = got(high), L = got(medium);
    return { medium, high, achieved: { high: Object.assign(H, { target: hp, met: H.precision >= hp }), medium: Object.assign(L, { target: mr, met: L.recall >= mr }) } };
  },
  wilson(k, n, z) {
    z = z || 1.96; if (!n) return [0, 0, 0];
    const p = k / n, d = 1 + (z * z) / n, c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return [p, Math.max(0, c - h), Math.min(1, c + h)];
  },
};
