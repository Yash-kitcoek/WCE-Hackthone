// CSV in and out. Everything read from a file is untrusted until it has passed these checks.
var FT = window.FT || (window.FT = {});

FT.CSV_LIMITS = { bytes: 60e6, rows: 150000, badShare: 0.05, minRows: 500 };

// RFC 4180 reader: quoted fields, "" escapes, commas and line breaks inside quotes, LF or CRLF.
// Returns [{ line, cells }] and stops after maxRows records. A broken quote is recorded on that record as `error`.
FT.parseCsv = function (text, maxRows) {
  const out = [], n = text.length; let i = text.charCodeAt(0) === 0xfeff ? 1 : 0, line = 1;
  while (i < n && out.length < (maxRows || Infinity)) {
    const rec = { line, cells: [] };
    for (;;) {
      let v = '';
      if (text[i] === '"') {
        i++;
        for (;;) {
          const q = text.indexOf('"', i);
          if (q < 0) { rec.error = 'quoted field is never closed'; v += text.slice(i); i = n; break; }
          v += text.slice(i, q); i = q + 1;
          if (text[i] === '"') { v += '"'; i++; } else break;
        }
        for (let k = 0; k < v.length; k++) if (v[k] === '\n') line++;
        if (i < n && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') { rec.error = rec.error || 'text after a closing quote'; while (i < n && text[i] !== ',' && text[i] !== '\n') i++; }
      } else {
        const st = i; while (i < n && text[i] !== ',' && text[i] !== '\n') i++;
        v = text.slice(st, i); if (text[i] !== ',' && v.endsWith('\r')) v = v.slice(0, -1);
        if (v.includes('"')) rec.error = 'stray quote inside an unquoted field';
      }
      rec.cells.push(v);
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '\r') i++;
      if (text[i] === '\n') i++;
      break;
    }
    line++;
    if (rec.cells.length > 1 || rec.cells[0].trim() !== '') out.push(rec);
  }
  return out;
};

// Spreadsheet-safe export: text that a spreadsheet could run as a formula gets a leading apostrophe. Numbers are left alone.
FT.csvCell = function (v) {
  let s = v == null ? '' : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
FT.toCsv = (rows) => rows.map((r) => r.map(FT.csvCell).join(',')).join('\r\n');

// Load a CSV in the public PaySim format (step,type,amount,nameOrig,oldbalanceOrg,...,nameDest,...,isFraud).
// PaySim has no devices or KYC, so one device per account is synthesised and the UI says so. Label delays are simulated.
// Bad rows are skipped and reported by line and field; the file is refused when more than 5% are bad.
FT.parsePaySim = function (text, maxRows) {
  const L = FT.CSV_LIMITS, recs = FT.parseCsv(text, (maxRows || L.rows) + 1);
  if (!recs.length) throw new Error('The file is empty.');
  if (recs[0].error) throw new Error('Header row: ' + recs[0].error + '.');
  const head = recs[0].cells.map((h) => h.trim().toLowerCase()), dup = head.find((h, k) => h && head.indexOf(h) !== k);
  if (dup) throw new Error('Duplicate column "' + dup.slice(0, 40) + '".');
  const NEED = { step: 'step', type: 'type', amount: 'amount', from: 'nameOrig', old: 'oldbalanceOrg', to: 'nameDest', fraud: 'isFraud' }, ix = {};
  Object.entries(NEED).forEach(([k, h]) => (ix[k] = head.indexOf(h.toLowerCase())));
  const missing = Object.keys(NEED).filter((k) => ix[k] < 0).map((k) => NEED[k]);
  if (missing.length) throw new Error('Not a PaySim-format CSV. Missing columns: ' + missing.join(', ') + '.');
  const number = (s) => (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) && Number.isFinite(+s) ? +s : null);
  const TYPES = ['PAYMENT', 'TRANSFER', 'CASH_OUT', 'DEBIT', 'CASH_IN'], errors = [], rows = [];
  for (let k = 1; k < recs.length; k++) {
    const r = recs[k], c = r.cells, bad = (field, why) => errors.push({ line: r.line, field, why });
    if (r.error) { bad('row', r.error); continue; }
    if (c.length !== head.length) { bad('row', `has ${c.length} fields, the header has ${head.length}`); continue; }
    const g = (f) => c[ix[f]].trim(), step = number(g('step')), amount = number(g('amount')), old = number(g('old')), type = g('type');
    if (step === null || !Number.isInteger(step) || step < 1 || step > 24 * 366) { bad('step', 'must be a whole number of hours from 1 to 8784'); continue; }
    if (!TYPES.includes(type)) { bad('type', 'must be one of ' + TYPES.join(', ')); continue; }
    if (amount === null || amount < 0) { bad('amount', 'must be a number of 0 or more'); continue; }
    if (old === null || old < 0) { bad('oldbalanceOrg', 'must be a number of 0 or more'); continue; }
    if (!/^C\d{1,15}$/.test(g('from'))) { bad('nameOrig', 'must look like C123456'); continue; }
    if (!/^[CM]\d{1,15}$/.test(g('to'))) { bad('nameDest', 'must look like C123456 or M123456'); continue; }
    if (g('fraud') !== '0' && g('fraud') !== '1') { bad('isFraud', 'must be 0 or 1'); continue; }
    rows.push({ step: step - 1, type, amount, from: g('from'), to: g('to'), old, fraud: +g('fraud') });
  }
  const first = errors.slice(0, 3).map((e) => `line ${e.line}, ${e.field}: ${e.why}`).join('; ');
  if (errors.length > (recs.length - 1) * L.badShare) throw new Error(`${errors.length} of ${recs.length - 1} rows are invalid. First problems: ${first}.`);
  if (rows.length < L.minRows) throw new Error(`Too few valid rows (${rows.length}, need ${L.minRows}).`);
  // PaySim only gives the hour, so rows inside one hour get a fixed content-based order: shuffling the file cannot change results.
  const key = (t) => [t.from, t.to, t.type, t.amount, t.old].join('|');
  rows.sort((a, b) => a.step - b.step || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  const rnd = FT.rng(99), accounts = {}, devices = {}, customers = [], merchants = {};
  const entity = (name) => {
    const num = name.slice(1);
    if (name[0] === 'M') { const m = 'M' + num; merchants[m] = merchants[m] || { id: m, name: 'Merchant ' + num, category: 'Merchant', popularity: 1 }; return m; }
    const id = 'A' + num;
    if (!accounts[id]) {
      devices['D' + num] = { id: 'D' + num, kind: 'synthetic', owners: [id] };
      accounts[id] = { id, customer: 'C' + num, balance: 0, devices: ['D' + num], contacts: [] };
      customers.push({ id: 'C' + num, account: id, name: 'Customer ' + num, city: '-', phone: '', email: '', dob: '', kyc: 'low', segment: 'retail', source: 'csv' });
    }
    return id;
  };
  const tx = rows.map((t, k) => { const from = entity(t.from), to = entity(t.to); return { id: 'T' + String(k + 1).padStart(6, '0'), step: t.step, day: Math.floor(t.step / 24), hour: t.step % 24, type: t.type, amount: t.amount, from, to, device: accounts[from].devices[0], oldBal: t.old, fraud: t.fraud, pattern: '', labelAt: t.step + (t.fraud ? 24 + rnd.int(216) : 48) }; });
  return { data: { customers, accounts, devices, merchants: Object.values(merchants), kyc: [], tx, mules: [] }, days: tx[tx.length - 1].day + 1, skipped: errors.length, errors: errors.slice(0, 20) };
};
