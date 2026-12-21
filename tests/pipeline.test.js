// Self-check: node tests/pipeline.test.js  (loads the browser scripts into a fake window)
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
global.window = global; global.localStorage = { s: {}, getItem(k) { return this.s[k] || null; }, setItem(k, v) { this.s[k] = v; }, removeItem(k) { delete this.s[k]; } };
['data', 'ml', 'drift', 'graph', 'store', 'pipeline'].forEach((f) => { const p = path.join(__dirname, '../js', f + '.js'); if (fs.existsSync(p)) vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p }); });
const M = FT.metrics, D = FT.drift;

// metric unit checks
assert.strictEqual(M.prAuc([0.9, 0.8, 0.1], [1, 1, 0], [0, 1, 2]), 1);
assert.strictEqual(M.rocAuc([0.1, 0.9], [0, 1], [0, 1]), 1);
const w = M.wilson(5, 10); assert(w[1] < 0.5 && w[2] > 0.5);
assert(D.psi([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).psi < 1e-9);
assert(D.ks([1, 2, 3], [10, 11, 12]).d === 1);
assert(D.changePoint([1, 1, 1, 1, 1, 1, 5, 5, 5, 5, 5, 5].map((v, i) => v + (i % 2) * 0.1)).kind === 'sudden');
assert(FT.jaroWinkler('Martha', 'Marhta') > 0.95);
const c = { verdicts: [] }; FT.store.load(); FT.store.addVerdict('T1', 'suspicious'); FT.store.addVerdict('T2', 'legit');
assert(FT.store.verify(FT.store.s.verdicts).ok); FT.store.s.verdicts[0].verdict = 'legit'; assert(!FT.store.verify(FT.store.s.verdicts).ok);

let t0 = Date.now(); const data = FT.generate(); const y = data.tx.map((t) => t.fraud);
console.log('tx', data.tx.length, 'fraud', y.reduce((a, b) => a + b, 0), 'gen ms', Date.now() - t0);
t0 = Date.now(); const X = FT.buildFeatures(data); console.log('features ms', Date.now() - t0);
const C = FT.CONFIG, idx = (a, b) => data.tx.map((t, i) => i).filter((i) => data.tx[i].day >= a && data.tx[i].day < b);
const tr = idx(0, C.trainEnd), va = idx(C.trainEnd, C.valEnd), te = idx(C.valEnd, C.days);
for (const [nm, fn] of [['lr', () => FT.trainLR(X, y, tr)], ['boost', () => FT.trainBoost(X, y, tr)], ['rules', () => FT.rulesModel]]) {
  t0 = Date.now(); const m = fn(); const s = X.map(m.score); const th = M.pickThresholds(s, y, va, 0.8, 0.9);
  console.log(nm, 'ms', Date.now() - t0, 'valPR', M.prAuc(s, y, va).toFixed(3), 'testPR', M.prAuc(s, y, te).toFixed(3), 'th', th.medium.toFixed(4), th.high.toFixed(4),
    'testRecall@med', M.confusion(s, y, te, th.medium).recall.toFixed(2), 'prec', M.confusion(s, y, te, th.medium).precision.toFixed(2));
}
const er = FT.resolveEntities(data.kyc); console.log('ER pairs', er.length, 'match', er.filter((e) => e.band === 'match').length, 'true-dup found', er.filter((e) => e.a.truth === e.b.id || e.b.truth === e.a.id).length);
console.log('ALL CHECKS PASSED');

// CSV loader round trip on the bundled PaySim-format sample
const csv = fs.readFileSync(path.join(__dirname, '../samples/paysim_sample.csv'), 'utf8');
const parsed = FT.parsePaySim(csv);
assert(parsed.data.tx.length > 10000 && parsed.days === 30, 'csv parsed');
assert.throws(() => FT.parsePaySim('a,b\n1,2'), /Missing columns/);
const P2 = FT.runPipeline(parsed.data);
console.log('csv pipeline: tx', P2.data.tx.length, 'test PR', P2.evals[P2.champ].test.pr.toFixed(3));
console.log('CSV CHECKS PASSED');
