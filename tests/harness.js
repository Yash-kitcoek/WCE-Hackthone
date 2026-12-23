// Loads the browser scripts into Node and gives each test file a tiny runner. Exit code is non-zero on any failure.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
global.window = global;
global.localStorage = { s: {}, getItem(k) { return k in this.s ? this.s[k] : null; }, setItem(k, v) { this.s[k] = String(v); }, removeItem(k) { delete this.s[k]; } };
['data', 'csv', 'ml', 'drift', 'monitor', 'graph', 'agents', 'store', 'governance', 'pipeline'].forEach((f) => { const p = path.join(__dirname, '../js', f + '.js'); if (fs.existsSync(p)) vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p }); });
let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + (e.stack || e).split('\n').slice(0, 4).join('\n  ')); } };
process.on('exit', () => { if (!process.argv[1].endsWith('.test.js')) return; console.log(`${path.basename(process.argv[1])}: ${pass} passed, ${fail} failed`); if (fail || (!pass && !process.exitCode)) process.exitCode = 1; });
module.exports = { test, assert, FT: global.FT, near: (a, b, e) => assert(Math.abs(a - b) < (e || 1e-9), `${a} is not close to ${b}`), all: (n) => Array.from({ length: n }, (_, i) => i) };
