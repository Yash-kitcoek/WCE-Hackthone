// Compares two time windows and says, in separate terms, whether inputs moved and whether performance got worse.
var FT = window.FT || (window.FT = {});

FT.monitor = {
  MIN_POSITIVES: 10, // matured fraud labels needed in each window before performance is compared
  ALPHA: 0.05, MIN_EFFECT: 0.1, // a feature is flagged when its adjusted p < ALPHA and PSI or KS D reaches MIN_EFFECT

  // [key, label, value(i)]; `score` is context only and never counts as an input shift
  features(ctx) {
    const n = (j) => (i) => Math.round(Math.expm1(ctx.X[i][j]));
    return [['amount', 'Transaction amount', (i) => ctx.tx[i].amount], ['ratio', 'Share of balance moved', (i) => ctx.X[i][1]], ['hour', 'Hour of day', (i) => ctx.tx[i].hour],
      ['velocity', 'Sender payments in 24h', n(9)], ['fanin', 'Senders into receiver (24h)', n(8)], ['devshare', 'Other accounts on device (7d)', n(6)],
      ['passthru', 'Amount vs money just received', (i) => ctx.X[i][13]], ['recvsenders', 'Senders into receiver (72h)', n(14)], ['score', 'Model score (context)', (i) => ctx.scores[i]]];
  },

  // ctx: { tx, X, y, scores, medium, known(i) -> 0 | 1 | null, trainEnd }   w: { a0, a1, b0, b1 } in days, end exclusive
  compare(ctx, w) {
    if (!(w.a1 > w.a0 && w.b1 > w.b0)) return { error: 'Each window needs at least one day.' };
    if (w.a0 < w.b1 && w.b0 < w.a1) return { error: `The windows overlap on days ${Math.max(w.a0, w.b0) + 1}-${Math.min(w.a1, w.b1)}. The same payments would sit on both sides, so pick windows that do not share days.` };
    const M = FT.metrics, D = FT.drift, A = [], B = [];
    ctx.tx.forEach((t, i) => { if (t.day >= w.a0 && t.day < w.a1) A.push(i); else if (t.day >= w.b0 && t.day < w.b1) B.push(i); });
    if (!A.length || !B.length) return { error: 'One of the windows has no transactions.' };
    const side = (ix) => {
      const m = ix.filter((i) => ctx.known(i) !== null), c = M.confusion(ctx.scores, ctx.y, m, ctx.medium), pos = c.tp + c.fn;
      return { n: ix.length, matured: m.length, pending: ix.length - m.length, positives: pos, prevalence: m.length ? pos / m.length : 0, alert: M.wilson(ix.filter((i) => ctx.scores[i] >= ctx.medium).length, ix.length), c, recall: M.wilson(c.tp, pos), precision: M.wilson(c.tp, c.tp + c.fp), ap: M.prAuc(ctx.scores, ctx.y, m), amount: D.mean(ix.map((i) => ctx.tx[i].amount)) };
    };
    const a = side(A), b = side(B);
    const feats = FT.monitor.features(ctx).map(([k, name, f]) => { const va = A.map(f), vb = B.map(f), ks = D.ks(va, vb), psi = D.psi(va, vb); return { k, name, va, vb, psi: psi.psi, bins: psi, d: ks.d, p: ks.p, ma: D.mean(va), mb: D.mean(vb) }; });
    D.bh(feats.map((x) => x.p)).forEach((q, k) => { const x = feats[k]; x.q = q; x.flag = q < FT.monitor.ALPHA && Math.max(x.psi, x.d) >= FT.monitor.MIN_EFFECT; });
    const types = ['PAYMENT', 'TRANSFER', 'CASH_OUT', 'DEBIT', 'CASH_IN'], share = (ix) => types.map((ty) => Math.max(1e-4, ix.filter((i) => ctx.tx[i].type === ty).length / ix.length)), sa = share(A), sb = share(B), mix = sa.reduce((s, x, j) => s + (sb[j] - x) * Math.log(sb[j] / x), 0);
    feats.push({ k: null, name: 'Transaction type mix', psi: mix, flag: mix >= FT.monitor.MIN_EFFECT });
    return Object.assign({ A, B, a, b, feats, small: Math.min(A.length, B.length) < 50, warm: Math.min(w.a0, w.b0) < 7, inSample: Math.min(w.a0, w.b0) < (ctx.trainEnd || 0) }, FT.monitor.interpret(a, b, feats));
  },

  // Turns the numbers into one of five readings. Input change alone is never called concept drift.
  interpret(a, b, feats) {
    const shifted = feats.filter((x) => x.flag && x.k !== 'score').map((x) => x.name), min = FT.monitor.MIN_POSITIVES, enough = a.positives >= min && b.positives >= min;
    const lower = (m) => b[m][2] < a[m][1], higher = (m) => b[m][1] > a[m][2], worse = enough ? ['recall', 'precision'].filter(lower) : [], better = enough ? ['recall', 'precision'].filter(higher) : [];
    const inputs = shifted.length ? `Inputs moved: ${shifted.join(', ')}. ` : 'No input moved enough to flag. ', end = 'This is a reason to investigate, not a verdict.';
    const r = (status, level, headline, summary, action) => ({ status, level, headline, summary: summary + end, action, shifted, worse, better, enough });
    if (!enough) return r('insufficient', 'warn', 'Not enough evidence on performance', `${inputs}Only ${a.positives} and ${b.positives} confirmed fraud labels are available (${min} needed in each window), so performance cannot be compared yet. `, 'Wait for more labels to arrive, or widen the windows.');
    if (worse.length) return r('concept', 'bad', 'Performance fell: possible concept drift', `${worse.join(' and ')} fell beyond the 95% intervals on confirmed labels (${worse.map((m) => m + ' ' + Math.round(a[m][0] * 100) + '% to ' + Math.round(b[m][0] * 100) + '%').join(', ')}). ${inputs}${shifted.length ? 'The drop could come from a new fraud pattern, from the input change, or from both. ' : 'A drop without an input change fits a new fraud pattern. '}`.replace(/^./, (c) => c.toUpperCase()), 'Review missed fraud in the later window and test a retrained challenger.');
    if (shifted.length) return r('input', 'warn', 'Inputs shifted, performance held', `${inputs}Performance on confirmed labels did not clearly fall, which fits a harmless change such as a busy season. `, 'Check the change with the business. No model change is suggested by this alone.');
    return r('stable', 'ok', 'No material change', `${inputs}Performance on confirmed labels looks similar. `, 'Nothing to do now.');
  },
};
