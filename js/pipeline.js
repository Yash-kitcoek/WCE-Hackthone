// Orchestrates: data -> features -> time-aware split -> models -> frozen thresholds -> alerts.
var FT = window.FT || (window.FT = {});

FT.runPipeline = function (custom) {
  const C = FT.CONFIG, data = custom || FT.generate(), y = data.tx.map((t) => t.fraud), X = FT.buildFeatures(data);
  const range = (a, b) => data.tx.reduce((acc, t, i) => (t.day >= a && t.day < b && acc.push(i), acc), []);
  const split = { train: range(0, C.trainEnd), val: range(C.trainEnd, C.valEnd), test: range(C.valEnd, C.days) };
  const models = { lr: FT.trainLR(X, y, split.train), boost: FT.trainBoost(X, y, split.train), rules: FT.rulesModel };
  const scores = {}, th = {}, evals = {};
  Object.entries(models).forEach(([k, m]) => {
    scores[k] = X.map(m.score);
    th[k] = FT.metrics.pickThresholds(scores[k], y, split.val, 0.8, 0.9);
    evals[k] = ['val', 'test'].reduce((o, w) => {
      o[w] = { pr: FT.metrics.prAuc(scores[k], y, split[w]), roc: FT.metrics.rocAuc(scores[k], y, split[w]), med: FT.metrics.confusion(scores[k], y, split[w], th[k].medium), high: FT.metrics.confusion(scores[k], y, split[w], th[k].high), base: split[w].reduce((a, i) => a + y[i], 0) / split[w].length };
      return o;
    }, {});
  });
  const champ = evals.boost.val.pr >= evals.lr.val.pr ? 'boost' : 'lr';
  return { data, X, y, split, models, scores, th, evals, champ, index: FT.buildIndex(data), er: FT.resolveEntities(data.kyc) };
};

// Feedback-informed challenger: retrain on everything before `cutDay` using only labels that had matured by then,
// plus reviewer verdicts recorded on that period. Evaluate in hindsight on days after cutDay.
FT.feedbackChallenger = function (P, cutDay, verdicts) {
  const cutH = cutDay * 24, y2 = P.y.slice(), idx = [];
  P.data.tx.forEach((t, i) => {
    if (t.day >= cutDay) return;
    const v = verdicts[t.id];
    if (v && v.verdict !== 'review') { y2[i] = v.verdict === 'suspicious' ? 1 : 0; idx.push(i); }
    else if (t.labelAt <= cutH) idx.push(i); // matured label only; unmatured rows are excluded, not assumed legit
  });
  const m = FT.trainBoost(P.X, y2, idx, { weight: (i) => (P.data.tx[i].day >= cutDay - 7 ? 3 : 1) }); // last 7 days weighted x3 to adapt to drift; same family as the champion, so the comparison isolates the effect of newer labels
  const s = P.X.map(m.score), val = idx.filter((i) => P.data.tx[i].day >= cutDay - 5);
  const th = FT.metrics.pickThresholds(s, y2, val, 0.8, 0.9);
  return { model: m, scores: s, th, trainN: idx.length, fromVerdicts: idx.filter((i) => verdicts[P.data.tx[i].id]).length };
};
