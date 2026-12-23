// Drift / change monitoring. Every output here is a reason to look, never a verdict.
var FT = window.FT || (window.FT = {});

FT.drift = {
  // Population Stability Index with quantile bins from the reference window
  psi(a, b, bins) {
    // Empty bins are floored at 0.0001 so the logarithm stays finite.
    bins = bins || 10; if (!a.length || !b.length) return { psi: 0, edges: [], pa: [], pb: [] };
    const s = a.slice().sort((x, y) => x - y), edges = [];
    for (let k = 1; k < bins; k++) edges.push(s[Math.floor((k / bins) * s.length)]);
    const uniq = [...new Set(edges)];
    const hist = (arr) => { const h = new Array(uniq.length + 1).fill(0); arr.forEach((v) => { let k = 0; while (k < uniq.length && v > uniq[k]) k++; h[k]++; }); return h.map((c) => c / arr.length); };
    const pa = hist(a), pb = hist(b); let psi = 0;
    pa.forEach((p, k) => { const x = Math.max(p, 1e-4), y = Math.max(pb[k], 1e-4); psi += (y - x) * Math.log(y / x); });
    return { psi, edges: uniq, pa, pb };
  },
  // Two-sample Kolmogorov-Smirnov statistic + asymptotic p-value
  ks(a, b) {
    const x = a.slice().sort((p, q) => p - q), y = b.slice().sort((p, q) => p - q);
    if (!x.length || !y.length) return { d: 0, p: 1 };
    let i = 0, j = 0, d = 0;
    while (i < x.length && j < y.length) { const v = Math.min(x[i], y[j]); while (i < x.length && x[i] <= v) i++; while (j < y.length && y[j] <= v) j++; d = Math.max(d, Math.abs(i / x.length - j / y.length)); }
    const ne = (x.length * y.length) / (x.length + y.length), l = (Math.sqrt(ne) + 0.12 + 0.11 / Math.sqrt(ne)) * d;
    if (l < 0.2) return { d, p: 1 }; // the series below does not converge near zero, where p is 1
    let p = 0; for (let k = 1; k <= 100; k++) p += 2 * (k % 2 ? 1 : -1) * Math.exp(-2 * k * k * l * l);
    return { d, p: Math.max(0, Math.min(1, p)) };
  },
  // Benjamini-Hochberg adjusted p-values, in the original order
  bh(ps) {
    const n = ps.length, order = ps.map((p, i) => i).sort((a, b) => ps[b] - ps[a]), out = new Array(n); let min = 1;
    order.forEach((i, k) => { min = Math.min(min, (ps[i] * n) / (n - k)); out[i] = min; });
    return out;
  },
  psiBand: (v) => (v < 0.1 ? ['stable', 'ok'] : v < 0.25 ? ['moderate shift', 'warn'] : ['major shift', 'bad']),

  // Page-Hinkley test for an upward or downward mean change in a series
  pageHinkley(series, delta, lambda) {
    const out = []; let mean = 0, mUp = 0, minUp = 0, mDn = 0, maxDn = 0, n = 0;
    series.forEach((x, t) => {
      n++; mean += (x - mean) / n;
      mUp += x - mean - delta; minUp = Math.min(minUp, mUp);
      mDn += x - mean + delta; maxDn = Math.max(maxDn, mDn);
      if (mUp - minUp > lambda) { out.push({ t, dir: 'up' }); mean = x; n = 1; mUp = minUp = mDn = maxDn = 0; }
      else if (maxDn - mDn > lambda) { out.push({ t, dir: 'down' }); mean = x; n = 1; mUp = minUp = mDn = maxDn = 0; }
    });
    return out;
  },
  // Best single change point (max t-statistic of mean difference) + shape classification
  changePoint(series) {
    const n = series.length; let best = { t: -1, stat: 0 };
    for (let t = 3; t <= n - 3; t++) {
      const A = series.slice(0, t), B = series.slice(t), ma = FT.drift.mean(A), mb = FT.drift.mean(B);
      const v = FT.drift.vari(A) / A.length + FT.drift.vari(B) / B.length, stat = Math.abs(mb - ma) / Math.sqrt(v || 1e-12);
      if (stat > best.stat) best = { t, stat, before: ma, after: mb };
    }
    // gradual vs sudden: compare fit of a step vs a linear trend
    const xs = series.map((_, i) => i), lin = FT.drift.linfit(xs, series);
    const sseLin = series.reduce((s, y, i) => s + (y - (lin.a + lin.b * i)) ** 2, 0);
    const sseStep = best.t > 0 ? series.reduce((s, y, i) => s + (y - (i < best.t ? best.before : best.after)) ** 2, 0) : Infinity;
    const ac7 = FT.drift.autocorr(series, 7);
    let kind = 'none';
    if (best.stat > 3) kind = sseStep < sseLin * 0.9 ? 'sudden' : 'gradual';
    else if (Math.abs(lin.b) * n > 2 * Math.sqrt(FT.drift.vari(series))) kind = 'gradual';
    return Object.assign(best, { kind, slope: lin.b, recurring: ac7 > 0.35, ac7 });
  },
  mean: (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0),
  vari(a) { const m = FT.drift.mean(a); return a.length > 1 ? a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1) : 0; },
  linfit(x, y) { const mx = FT.drift.mean(x), my = FT.drift.mean(y); let sxy = 0, sxx = 0; x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) ** 2; }); const b = sxx ? sxy / sxx : 0; return { a: my - b * mx, b }; },
  autocorr(s, lag) {
    if (s.length <= lag + 2) return 0;
    const m = FT.drift.mean(s); let num = 0, den = 0;
    s.forEach((v, i) => { den += (v - m) ** 2; if (i >= lag) num += (v - m) * (s[i - lag] - m); });
    return den ? num / den : 0;
  },
  quantile(a, q) { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; },
};
