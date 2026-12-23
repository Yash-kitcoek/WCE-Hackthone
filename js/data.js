// Drishti synthetic data generator (PaySim-style schema + KYC, devices, merchants, mules).
// Deterministic: same seed -> same dataset, so every result is reproducible.
var FT = window.FT || (window.FT = {});

FT.rng = function (seed) {
  let a = seed >>> 0;
  const r = function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = (n) => Math.floor(r() * n);
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.normal = () => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  r.logn = (mu, s) => Math.exp(mu + s * r.normal());
  return r;
};

FT.CONFIG = {
  seed: 2027, startDate: Date.UTC(2026, 10, 1), // 1 Nov 2026 (synthetic)
  matureLegitH: 48,                             // legitimate payments count as settled after 48h
};
// Day boundaries: [0,trainEnd) train, [trainEnd,valEnd) validation, [valEnd,days) test. valEnd is also "go-live".
FT.setDays = function (days) { return Object.assign(FT.CONFIG, { days, trainEnd: Math.max(2, Math.round(days * 0.47)), valEnd: Math.max(3, Math.round(days * 0.7)) }); };
FT.setDays(30);

// What each scenario switches on from the change day. All of it is synthetic.
FT.SCENARIOS = {
  seasonal: { name: 'Seasonal rush', seasonal: 1, emerging: 0, about: 'Customers simply pay more often and spend more. Fraud keeps its old habits.' },
  emerging: { name: 'New fraud tactic', seasonal: 0, emerging: 1, about: 'Customer behaviour stays flat. Night-time account drains give way to daytime scam payments into collection accounts.' },
  combined: { name: 'Both at once', seasonal: 1, emerging: 1, about: 'A seasonal rush and the new scam start together, so the harmless change can hide the harmful one.' },
};
// Validated scenario settings; anything missing or out of range falls back to the default.
FT.scenarioConfig = function (o) {
  o = o || {}; const num = (v, lo, hi, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, +v)) : d);
  const id = Object.prototype.hasOwnProperty.call(FT.SCENARIOS, o.id) ? o.id : 'combined', days = Math.round(num(o.days, 24, 60, 30));
  return { id, seed: Math.round(num(o.seed, 1, 2147483647, 2027)), days, fraudLevel: num(o.fraudLevel, 0.5, 3, 1), seasonLevel: num(o.seasonLevel, 0.5, 2, 1), tacticLevel: num(o.tacticLevel, 0.5, 2, 1), changeDay: Math.round(num(o.changeDay, 5, days - 3, Math.round(days * 0.7))), labelDelayDays: Math.round(num(o.labelDelayDays, 2, 20, 10)) };
};

FT.generate = function (options) {
  const C = FT.CONFIG, cfg = FT.scenarioConfig(typeof options === 'number' ? { seed: options } : options), r = FT.rng(cfg.seed);
  const season = FT.SCENARIOS[cfg.id].seasonal * cfg.seasonLevel, tactic = FT.SCENARIOS[cfg.id].emerging;
  const first = ['Aarav','Vivaan','Aditya','Ishaan','Rohan','Priya','Ananya','Sneha','Kavya','Riya','Rahul','Amit','Neha','Pooja','Sanjay','Vikram','Meera','Arjun','Nikhil','Divya','Karan','Swati','Yash','Omkar','Sakshi','Tanvi','Harsh','Gauri','Pranav','Shreya'];
  const last = ['Patil','Sharma','Kulkarni','Deshmukh','Joshi','Gaikwad','Pawar','Shinde','Jadhav','Iyer','Reddy','Mehta','Shah','Nair','Kumar','More','Chavan','Bhosale','Rao','Verma'];
  const cities = ['Sangli','Pune','Mumbai','Kolhapur','Satara','Nashik','Nagpur','Solapur'];
  const mcat = ['Grocery','Fuel','Electronics','Travel','Dining','Utilities','Pharmacy','Apparel','E-commerce','Jewellery'];

  // --- customers / accounts / devices ---
  const customers = [], accounts = {}, devices = {};
  const NC = 700;
  for (let i = 0; i < NC; i++) {
    const fn = r.pick(first), ln = r.pick(last);
    const c = {
      id: 'C' + (10000 + i), name: fn + ' ' + ln, city: r.pick(cities),
      phone: '9' + String(100000000 + r.int(899999999)), dob: (1960 + r.int(45)) + '-' + String(1 + r.int(12)).padStart(2, '0') + '-' + String(1 + r.int(28)).padStart(2, '0'),
      kyc: r() < 0.08 ? 'high' : r() < 0.3 ? 'medium' : 'low', segment: r() < 0.15 ? 'business' : 'retail',
      mule: false, activity: r.logn(0, 0.7), source: 'core',
    };
    c.email = (fn + '.' + ln + (r.int(90) + 10)).toLowerCase() + '@mail.test';
    customers.push(c);
    const acct = 'A' + (50000 + i);
    c.account = acct;
    accounts[acct] = { id: acct, customer: c.id, balance: r.logn(10.2, 0.9), opened: -r.int(900), contacts: [], devices: [] };
    const nd = r() < 0.3 ? 2 : 1;
    for (let k = 0; k < nd; k++) { const d = 'D' + (70000 + Object.keys(devices).length); devices[d] = { id: d, kind: r.pick(['Android', 'iOS', 'Web']), owners: [acct] }; accounts[acct].devices.push(d); }
  }
  // households: some customers legitimately share a device (makes links "leads, not proof")
  for (let i = 0; i < 40; i++) { const a = customers[r.int(NC)].account, b = customers[r.int(NC)].account; if (a === b) continue; const d = accounts[a].devices[0]; accounts[b].devices.push(d); devices[d].owners.push(b); }
  // mule accounts (synthetic), recently opened, sharing a few fraud devices
  const mules = [], fraudDevices = [];
  for (let k = 0; k < 6; k++) { const d = 'D' + (79000 + k); devices[d] = { id: d, kind: 'Android', owners: [], fraud: true }; fraudDevices.push(d); }
  for (let i = 0; i < 24; i++) {
    const c = { id: 'C' + (19000 + i), name: r.pick(first) + ' ' + r.pick(last), city: r.pick(cities), phone: '8' + String(100000000 + r.int(899999999)), dob: (1990 + r.int(12)) + '-0' + (1 + r.int(9)) + '-1' + r.int(9), kyc: r() < 0.5 ? 'high' : 'medium', segment: 'retail', mule: true, activity: 0, source: 'core' };
    c.email = 'user' + r.int(99999) + '@mail.test';
    customers.push(c);
    const acct = 'A' + (59000 + i); c.account = acct;
    const d = fraudDevices[i % 6];
    accounts[acct] = { id: acct, customer: c.id, balance: 500, opened: -r.int(20), contacts: [], devices: [d], mule: true };
    devices[d].owners.push(acct); mules.push(acct);
  }
  // contacts (usual payees)
  const retail = customers.filter((c) => !c.mule);
  retail.forEach((c) => { const a = accounts[c.account]; const n = 2 + r.int(4); for (let k = 0; k < n; k++) a.contacts.push(r.pick(retail).account); });
  const merchants = [];
  for (let i = 0; i < 60; i++) merchants.push({ id: 'M' + (30000 + i), name: r.pick(['Shree', 'Om', 'Sai', 'Royal', 'City', 'Metro', 'Star', 'Green']) + ' ' + r.pick(mcat), category: mcat[i % mcat.length], popularity: r.logn(0, 1) });

  // KYC duplicates with inconsistent identifiers (for entity resolution)
  const kyc = customers.map((c) => Object.assign({}, c));
  const variants = [
    (c) => ({ name: c.name.split(' ')[0][0] + '. ' + c.name.split(' ')[1] }),
    (c) => ({ name: c.name.toUpperCase(), id: c.id.replace('C', 'c-') }),
    (c) => ({ name: c.name.replace(/a/g, 'aa').replace('ee', 'i'), email: 'x' + c.email }),
    (c) => ({ name: c.name.split(' ').reverse().join(', '), phone: c.phone.slice(0, 8) + '00' }),
  ];
  for (let i = 0; i < 45; i++) {
    const base = i < 12 ? customers[NC + (i % 24)] : r.pick(retail); // half of mule dupes: ring re-uses identities
    const v = Object.assign({}, base, variants[i % 4](base));
    v.id = v.id === base.id ? base.id + '-B' : v.id; v.source = r.pick(['cards', 'loans', 'legacy']);
    v.truth = base.id; kyc.push(v);
  }
  // near-miss (different people with similar names) to show uncertainty
  for (let i = 0; i < 15; i++) { const b = r.pick(retail); kyc.push(Object.assign({}, b, { id: b.id + '-N', name: b.name, phone: '7' + String(100000000 + r.int(899999999)), email: 'other' + i + '@mail.test', dob: '1999-01-0' + (1 + (i % 9)), source: 'cards', truth: 'different' })); }

  // --- transactions ---
  const tx = []; let seq = 0;
  const actW = retail.map((c) => c.activity), actSum = actW.reduce((a, b) => a + b, 0);
  const pickCust = () => { let x = r() * actSum; for (let i = 0; i < retail.length; i++) { x -= actW[i]; if (x <= 0) return retail[i]; } return retail[0]; };
  const merchW = merchants.map((m) => m.popularity), mSum = merchW.reduce((a, b) => a + b, 0);
  const pickMerch = () => { let x = r() * mSum; for (let i = 0; i < merchants.length; i++) { x -= merchW[i]; if (x <= 0) return merchants[i]; } return merchants[0]; };
  function push(step, type, amount, from, to, device, fraud, pattern) {
    const a = accounts[from]; amount = Math.round(Math.max(10, Math.min(amount, a.balance > 50 ? a.balance : amount)) * 100) / 100;
    const old = a.balance;
    if (type === 'CASH_IN') a.balance += amount; else a.balance = Math.max(0, a.balance - amount);
    if (accounts[to]) accounts[to].balance += (type === 'CASH_IN' ? 0 : amount);
    const labelDelay = fraud ? 24 + r.int((cfg.labelDelayDays - 1) * 24) : C.matureLegitH; // chargebacks arrive days later
    tx.push({ id: 'T' + String(++seq).padStart(6, '0'), step, day: Math.floor(step / 24), hour: step % 24, type, amount, from, to, device, oldBal: Math.round(old * 100) / 100, fraud: fraud ? 1 : 0, pattern: pattern || '', labelAt: step + labelDelay });
  }
  const H = cfg.days * 24, pending = [];
  for (let s = 0; s < H; s++) {
    const day = Math.floor(s / 24), hr = s % 24, dow = new Date(C.startDate + day * 864e5).getUTCDay();
    const diurnal = 0.25 + Math.max(0, Math.sin(((hr - 6) / 24) * 2 * Math.PI)) * 1.6;
    const weekly = dow === 0 || dow === 6 ? 1.25 : 1;
    const changed = day >= cfg.changeDay, surge = changed ? 1 + (0.35 + 0.05 * (day - cfg.changeDay)) * season : 1; // seasonal rush (legitimate)
    const n = Math.round(18 * diurnal * weekly * surge * (0.8 + 0.4 * r()));
    for (let k = 0; k < n; k++) {
      const c = pickCust(), a = accounts[c.account];
      const dev = r() < 0.025 ? 'D' + (80000 + seq) : a.devices[r.int(a.devices.length)]; // occasional new phone (legit)
      if (!devices[dev]) { devices[dev] = { id: dev, kind: 'Android', owners: [c.account] }; a.devices.push(dev); }
      const u = r();
      if (u < 0.45) { const m = pickMerch(); push(s, 'PAYMENT', r.logn(6.3, 0.9) * (changed ? 1 + 0.45 * season : 1), c.account, m.id, dev); }
      else if (u < 0.65) { const to = r() < 0.85 ? r.pick(a.contacts) : r.pick(retail).account; push(s, 'TRANSFER', r() < 0.06 ? a.balance * (0.8 + 0.2 * r()) : r.logn(7.6, 1), c.account, to === c.account ? a.contacts[0] : to, dev); }
      else if (u < 0.8) push(s, 'CASH_OUT', r.logn(7.8, 0.8), c.account, 'ATM' + (100 + r.int(40)), dev);
      else if (u < 0.9) push(s, 'DEBIT', r.logn(6, 0.7), c.account, 'BANK', dev);
      else push(s, 'CASH_IN', r.logn(8.5, 0.8), c.account, 'BRANCH', dev);
    }
    // fraud: pattern A = account takeover drain at night, then mule cash-out
    const rateA = (changed && tactic ? 0.05 : 0.14) * cfg.fraudLevel;
    if (r() < rateA * (hr < 6 ? 2 : 0.7)) {
      const v = pickCust(), mule = r.pick(mules), d = r() < 0.55 ? accounts[mule].devices[0] : accounts[v.account].devices[0]; // some takeovers run on the victim's own (compromised) phone
      push(s, 'TRANSFER', accounts[v.account].balance * (0.85 + 0.15 * r()), v.account, mule, d, 1, 'ATO-drain');
      const st = Math.min(H - 1, s + 1 + r.int(3));
      pending.push({ step: st, mule, amount: tx[tx.length - 1].amount * 0.98, d });
    }
    // pattern B (rare at first, dominant after the change day when the scenario switches it on) = daytime smurfing: several small transfers to different mules
    if (changed && tactic ? hr >= 9 && hr <= 20 && r() < 0.11 * cfg.tacticLevel * cfg.fraudLevel : hr === 14 && day % 3 === 1) {
      const v = pickCust(), d = r() < 0.5 ? accounts[v.account].devices[0] : r.pick(fraudDevices), k = 3 + r.int(3); // scam: victim pays from own phone
      for (let j = 0; j < k; j++) push(s, 'TRANSFER', accounts[v.account].balance * (0.08 + 0.1 * r()), v.account, mules[r.int(8)], d, 1, 'Smurfing'); // ring funnels into 8 collection accounts
    }
    for (let i = pending.length - 1; i >= 0; i--) if (pending[i].step === s) { const p = pending[i]; push(s, 'CASH_OUT', p.amount, p.mule, 'ATM' + (100 + r.int(40)), p.d, 1, 'Mule-cashout'); pending.splice(i, 1); }
  }
  return { customers, accounts, devices, merchants, kyc, tx, mules, scenario: cfg };
};
