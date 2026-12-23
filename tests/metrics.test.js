const { test, assert, FT, near, all } = require('./harness'), M = FT.metrics;
test('hand-calculated AP and ROC with mixed ties', () => {
  // groups: {.9: 1 fraud}, {.5: 1 fraud 1 legit}, {.1: 1 legit}
  const s = [0.9, 0.5, 0.5, 0.1], y = [1, 1, 0, 0];
  near(M.prAuc(s, y, all(4)), 0.5 * 1 + 0.5 * (2 / 3)); near(M.rocAuc(s, y, all(4)), 3.5 / 4);
});
test('order of tied rows never changes a metric', () => {
  const r = FT.rng(1), n = 400, s = all(n).map(() => r.int(6) / 6), y = all(n).map(() => (r() < 0.2 ? 1 : 0)), base = all(n);
  for (let k = 0; k < 20; k++) {
    const sh = base.slice().sort(() => r() - 0.5);
    near(M.prAuc(s, y, sh), M.prAuc(s, y, base)); near(M.rocAuc(s, y, sh), M.rocAuc(s, y, base));
    assert.deepStrictEqual(M.pickThresholds(s, y, sh, 0.8, 0.9), M.pickThresholds(s, y, base, 0.8, 0.9));
  }
});
test('all scores identical', () => { near(M.rocAuc([1, 1, 1, 1], [1, 0, 0, 0], all(4)), 0.5); near(M.prAuc([1, 1, 1, 1], [1, 0, 0, 0], all(4)), 0.25); });
test('perfect and reversed ranking', () => {
  near(M.rocAuc([3, 2, 1, 0], [1, 1, 0, 0], all(4)), 1); near(M.prAuc([3, 2, 1, 0], [1, 1, 0, 0], all(4)), 1);
  near(M.rocAuc([0, 1, 2, 3], [1, 1, 0, 0], all(4)), 0); near(M.prAuc([0, 1, 2, 3], [1, 1, 0, 0], all(4)), (1 / 3 + 2 / 4) / 2);
});
test('one class only, empty and single row', () => {
  near(M.rocAuc([1, 2], [1, 1], all(2)), 0.5); near(M.prAuc([1, 2], [1, 1], all(2)), 1); near(M.prAuc([1, 2], [0, 0], all(2)), 0);
  near(M.rocAuc([], [], []), 0.5); near(M.prAuc([], [], []), 0); near(M.prAuc([0.3], [1], [0]), 1);
  const t = M.pickThresholds([], [], [], 0.8, 0.9); assert(!t.achieved.high.met && !t.achieved.medium.met && t.medium > 1);
});
test('invalid scores and labels are rejected', () => {
  [NaN, Infinity, undefined].forEach((bad) => assert.throws(() => M.prAuc([bad, 1], [1, 0], all(2)), /finite/));
  [2, 'yes', null].forEach((bad) => assert.throws(() => M.rocAuc([0, 1], [bad, 0], all(2)), /0 or 1/));
});
test('reported precision and recall match the predictions the threshold produces', () => {
  const r = FT.rng(5), n = 600, y = all(n).map(() => (r() < 0.15 ? 1 : 0)), s = y.map((v) => Math.round((v * 0.4 + r() * 0.6) * 20) / 20), t = M.pickThresholds(s, y, all(n), 0.8, 0.9);
  [['high', 'precision'], ['medium', 'recall']].forEach(([b, m]) => { const flagged = all(n).filter((i) => s[i] >= t[b]), tp = flagged.filter((i) => y[i]).length; near(t.achieved[b][m], m === 'precision' ? tp / flagged.length : tp / y.reduce((a, v) => a + v, 0)); });
  assert(t.achieved.high.met && t.achieved.high.precision >= 0.8 && t.medium <= t.high);
});
test('an unreachable precision target is reported, not claimed', () => {
  const t = M.pickThresholds([0.9, 0.9, 0.9, 0.9, 0.9, 0.9], [1, 1, 1, 0, 0, 0], all(6), 0.8, 0.9);
  assert.strictEqual(t.achieved.high.met, false); near(t.achieved.high.precision, 0.5);
});
test('Wilson interval contains the estimate', () => { const w = M.wilson(5, 10); assert(w[1] < 0.5 && w[2] > 0.5); });
