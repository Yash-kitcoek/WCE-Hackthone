const { test, assert, FT } = require('./harness'), http = require('http'), path = require('path'), createServer = require('../serve.js');
const HEAD = 'step,type,amount,nameOrig,oldbalanceOrg,nameDest,isFraud', row = (o) => { const r = Object.assign({ step: 1, type: 'TRANSFER', amount: '10.5', from: 'C1', old: '100', to: 'C2', fraud: '0' }, o); return [r.step, r.type, r.amount, r.from, r.old, r.to, r.fraud].join(','); };
const file = (extra, n) => [HEAD, ...Array.from({ length: n || 600 }, (_, i) => row({ step: 1 + (i % 200), from: 'C' + (i + 1) })), ...(extra || [])].join('\n');
test('CSV reader: quotes, commas, escapes, newlines, CRLF, BOM', () => {
  const r = FT.parseCsv('\ufeffa,b\r\n"x, y","say ""hi"""\r\n"two\nlines",2\r\n\r\n,\r\n').map((x) => x.cells);
  assert.deepStrictEqual(r, [['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', '2'], ['', '']]);
  assert(/never closed/.test(FT.parseCsv('a\n"oops')[1].error)); assert(FT.parseCsv('a"b')[0].error); assert.strictEqual(FT.parseCsv('a\n"x\ny"\nz')[2].line, 4);
});
test('quoted numbers are accepted, thousands separators are not', () => { assert.strictEqual(FT.parsePaySim(file([row({ amount: '"12.5"' })])).skipped, 0); assert.strictEqual(FT.parsePaySim(file([row({ amount: '"1,200"' })])).skipped, 1); });
test('missing, duplicate and empty headers', () => {
  assert.throws(() => FT.parsePaySim('a,b\n1,2'), /Missing columns: step/); assert.throws(() => FT.parsePaySim(HEAD + ',step\n' + row({}) + ',1'), /Duplicate column "step"/); assert.throws(() => FT.parsePaySim(''), /empty/);
});
test('each bad field is skipped and explained by line and field', () => {
  const bad = { amount: ['Infinity', 'NaN', '12abc', '', '-5'], step: ['1.5', '0', 'x'], type: ['WIRE', ''], fraud: ['yes', '', '2'], old: ['-1', 'abc'], from: ['M1', '<img src=x onerror=alert(1)>', ''], to: ['Z9'] }, name = { from: 'nameOrig', to: 'nameDest', old: 'oldbalanceOrg', fraud: 'isFraud' };
  Object.entries(bad).forEach(([f, vs]) => vs.forEach((v) => { const r = FT.parsePaySim(file([row({ [f]: v })])); assert.strictEqual(r.skipped, 1, f + '=' + v); assert.strictEqual(r.errors[0].line, 602); assert.strictEqual(r.errors[0].field, name[f] || f); }));
  assert.strictEqual(FT.parsePaySim(file(['1,2,3'])).errors[0].field, 'row');
});
test('mostly broken or tiny files are refused, long files are capped', () => {
  assert.throws(() => FT.parsePaySim(file(Array(100).fill(row({ amount: 'x' })))), /100 of 700 rows are invalid.*line 602, amount/); assert.throws(() => FT.parsePaySim(file([], 10)), /Too few/);
  assert.strictEqual(FT.parsePaySim(file([], 900), 700).data.tx.length, 700);
});
test('shuffling the file gives the same data', () => { const l = file([row({ step: 5, from: 'C7', fraud: '1' })]).split('\n'), a = FT.parsePaySim(l.join('\n')), b = FT.parsePaySim([l[0], ...l.slice(1).reverse()].join('\n')); assert.deepStrictEqual(a.data.tx, b.data.tx); });
test('export: quoting and formula guard, numbers untouched', () => {
  assert.strictEqual(FT.toCsv([['=1+1', '+a', '-b', '@c', -5, 'x,"y"', null]]), `'=1+1,'+a,'-b,'@c,-5,"x,""y""",`);
});
test('damaged saved data is backed up and reset, good parts survive', () => {
  const S = FT.store, K = S.KEY; localStorage.setItem(K, '{not json'); S.load(); assert(S.problem && S.s.verdicts.length === 0); assert.strictEqual(localStorage.getItem(K + '.corrupt'), '{not json');
  localStorage.setItem(K, JSON.stringify({ verdicts: 'x', versions: [{ v: 1, model: 'lr', medium: 'a', high: 1, active: true }], user: { name: 'A', role: 'admin' }, theme: 'light', audit: [] }));
  S.load(); assert(/verdicts, versions/.test(S.problem)); assert.strictEqual(S.s.user, null); assert.strictEqual(S.s.theme, 'light');
  localStorage.removeItem(K); S.load(); assert.strictEqual(S.problem, null);
});
test('hash chain survives a reload and shows edits', () => {
  const S = FT.store; S.load(); S.addVerdict('T1', 'suspicious', 'n', 'human', 2); S.addVerdict('T2', 'legit'); S.load(); assert(S.verify(S.s.verdicts).ok && S.verify(S.s.audit).ok); S.s.verdicts[0].verdict = 'legit'; assert.strictEqual(S.verify(S.s.verdicts).at, 0); S.reset(); assert.strictEqual(S.s.verdicts.length, 0);
});
// server: runs after the sync tests and fails the process on any mismatch
const srv = createServer(path.join(__dirname, '..')).listen(0, '127.0.0.1', async () => {
  const get = (p, method) => new Promise((ok) => http.request({ port: srv.address().port, host: '127.0.0.1', path: p, method: method || 'GET' }, (r) => { r.resume(); ok(r.statusCode); }).end());
  const want = [['/', 200], ['/js/app.js?x=1', 200], ['/%E0%A4%A', 400], ['/%00', 400], ['/../serve.js', 403], ['/..%2f..%2fx', 403], ['/..%5c..%5cx', process.platform === 'win32' ? 403 : 404], ['/.git/config', 403], ['/js', 404], ['/nope', 404], ['/', 200]], got = [];
  for (const [p, code] of want) { const c = await get(p); if (c !== code) got.push(`${p} gave ${c}, expected ${code}`); }
  if ((await get('/', 'POST')) !== 405) got.push('POST was not refused');
  srv.close(); test('server refuses bad paths and stays up', () => assert.deepStrictEqual(got, []));
});
