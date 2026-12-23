// Walks the real app in a browser: node tests/e2e.js
// Uses the installed Edge or Chrome (set BROWSER=chrome). SHOTS=<dir> also saves screenshots.
const { chromium } = require('playwright-core'), assert = require('assert'), fs = require('fs'), path = require('path'), createServer = require('../serve.js');
const channel = process.env.BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'), shots = process.env.SHOTS, sample = path.join(__dirname, '../samples/paysim_sample.csv');

(async () => {
  const srv = createServer(path.join(__dirname, '..'), '/WCE-Hackthone/').listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r)); // sub-path, like GitHub Pages
  const url = `http://127.0.0.1:${srv.address().port}/WCE-Hackthone/`, browser = await chromium.launch({ channel }), problems = [];
  // Each session has its own storage, so they run side by side without affecting each other
  const session = async (run) => {
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage(); page.setDefaultTimeout(15000);
  await page.route((u) => u.hostname !== '127.0.0.1', (r) => (shots ? r.continue() : r.abort())); // tests never need the internet
  page.on('pageerror', (e) => problems.push('exception: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) problems.push('console: ' + m.text()); });
  page.on('response', (r) => { if (r.url().startsWith(url) && r.status() >= 400) problems.push(r.status() + ' ' + r.url()); }); page.on('dialog', (d) => d.accept());
  const ready = () => page.waitForSelector('#loading', { state: 'detached', timeout: 30000 }), text = () => page.innerText('#view'), act = (a, x) => page.click(`[data-act="${a}"]${x || ''}`);
  const go = async (r) => { await page.evaluate((h) => { location.hash = h; }, '#/' + r); await page.waitForTimeout(250); assert(!(await text()).includes('Something went wrong'), r + ' failed to render'); };
  const signIn = async (who) => { await page.click('#userBtn'); await page.click(`[data-q^="${who}"]`); }, tab = (t) => page.click(`[data-tab="${t}"]`), shot = (n, o) => (shots ? page.screenshot(Object.assign({ path: path.join(shots, n + '.png'), style: '.toast{display:none}' }, o)) : null);
  const saveOf = async (fn) => { const [d] = await Promise.all([page.waitForEvent('download'), fn()]); return fs.readFileSync(await d.path(), 'utf8'); };
  const step = async (name, fn) => { try { await fn(); console.log('ok   ' + name); } catch (e) { problems.push(name + ': ' + e.message.split('\n')[0]); console.log('FAIL ' + name + ': ' + e.message.split('\n')[0]); } };
  await page.goto(url); await ready();
  await run({ page, ready, text, act, go, signIn, tab, shot, saveOf, step }); await page.context().close();
  };

  const journey = async ({ page, ready, text, act, go, signIn, tab, shot, saveOf, step }) => {

  await step('starts, and every page renders', async () => { await page.waitForTimeout(300); assert((await page.locator('#homeGraph .gn').count()) > 3); for (const k of ['story', 'worlds', 'models', 'roles', 'inside', 'faq']) await page.click(`[data-to="${k}"]`); await page.click('.faq summary >> nth=1'); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(600); assert(!(await page.isVisible('.side')) && !(await page.isVisible('.top'))); await shot('home'); await go('overview'); await page.click('.side .brand'); await page.waitForSelector('.lp-hero'); await page.evaluate(() => { document.querySelectorAll('.lp-row').forEach((x) => { x.style.animation = 'none'; }); }); await shot('homefull', { fullPage: true }); for (const r of ['overview', 'detect', 'case', 'monitor', 'feedback', 'entities', 'lab', 'method', 'home']) await go(r); });
  await step('detect: filters, search, targets shown', async () => { await go('detect'); await shot('detect'); await page.selectOption('[data-set="band"]', 'High'); assert(!/\bMedium\b/.test(await page.innerText('table >> nth=-1'))); await page.selectOption('[data-set="band"]', 'all'); await page.fill('[data-set="find"]', 'zzz'); await page.press('[data-set="find"]', 'Tab'); assert(/No alerts match/.test(await text())); await page.fill('[data-set="find"]', ''); await page.press('[data-set="find"]', 'Tab'); assert(/High precision \d+%/.test(await text())); });
  await step('case opens with the keyboard; evidence, graph, steps', async () => {
    await page.focus('tr.click >> nth=0'); await page.keyboard.press('Enter'); await page.waitForSelector('#graph svg'); assert(/#\/case\/T\d+/.test(page.url()));
    await page.click('#picker summary'); const first = page.url(); await page.click('#picker a >> nth=0'); await page.waitForFunction((u) => location.href !== u, first); assert(/#\/case\/T\d+/.test(page.url())); await page.goBack(); await page.waitForSelector('#graph svg');
    await page.click('summary:has-text("What supports")'); assert((await page.locator('#edges a').count()) > 0); assert(!/mule/i.test(await text())); await act('g3d', '[data-v="1"]'); await page.waitForSelector('#graph canvas'); await act('g3d', '[data-v="0"]');
    await act('agents'); await page.waitForTimeout(1000); assert(/All five steps finished/.test(await page.innerText('#agents'))); assert.strictEqual(await page.locator('#agents .st.on').count(), 5);
  });
  await step('verdict needs sign-in, is kept after reload', async () => { assert((await page.locator('[data-act="vsave"]').count()) === 0); await signIn('Asha'); await act('vsel', '[data-v="suspicious"]'); const note = shots ? 'Shared device; victim paid several new accounts within the hour.' : '<img src=x onerror="window.pwned=1">'; await page.fill('#vnote', note); await act('vsave'); await page.reload(); await ready(); assert((await text()).includes(note)); assert.strictEqual(await page.evaluate(() => window.pwned), undefined); assert(/Reviewed/.test(await text())); await shot('case', { fullPage: true }); });
  await step('case exports are valid', async () => { const c = JSON.parse(await saveOf(() => act('casejson'))); assert(c.caseId && c.timeline.length && c.relationships.every((e) => e.evidence.length) && c.verdicts.length === 1 && c.reasons.length); assert((await saveOf(() => act('casecsv'))).startsWith('txn_id,')); });
  await step('monitor: overlap refused, control window, save', async () => { await go('monitor'); await shot('monitor'); assert(/Adjusted p/i.test(await text())); await page.selectOption('[data-mon="b0"]', '15'); assert(/overlap/.test(await text())); await act('preset', '[data-p="0"]'); await act('savedrift'); assert(/1 saved/i.test(await text())); await act('pickfeat', '[data-f="velocity"]'); });
  await step('challenger: late labels, submit', async () => { await go('feedback'); await act('simulate'); await act('lowsample'); await act('lowsim'); await shot('feedback'); await tab('challenger'); await act('train'); await page.waitForSelector('#chalres', { timeout: 30000 }); if (await page.locator('[data-act="lateclock"]').count()) await act('lateclock'); await shot('challenger'); await act('proposefb'); await page.waitForSelector('text=awaiting approval'); });
  await step('approval: analyst cannot, proposer cannot, second lead can', async () => {
    assert(await page.isDisabled('[data-act="approve"]')); await page.click('#userBtn'); await page.fill('#un', 'asha patil'); await page.selectOption('#ur', 'lead'); await page.click('[data-s]'); assert(await page.isDisabled('[data-act="approve"]'));
    await signIn('Rahul'); await act('approve'); assert(/Model v2/.test(await page.innerText('#verChip'))); await act('promote'); await page.waitForSelector('#verChip:has-text("v3")'); await shot('approvals'); await page.reload(); await ready(); assert(/Model v3/.test(await page.innerText('#verChip'))); await go('overview'); await shot('overview');
  });
  await step('rollback, and the audit trail is complete and intact', async () => { await go('feedback'); await tab('gov'); await act('rollback', '[data-v="2"]'); await page.waitForSelector('#verChip:has-text("v4")'); await tab('audit'); const t = await text(); ['verdict', 'propose', 'approve', 'promote', 'rollback', 'drift-log'].forEach((a) => assert(t.includes(a), a)); assert(/chain intact/.test(t)); });
  };

  const scenarios = async ({ page, ready, text, act, go, shot, step }) => {
  await step('scenarios: compare, switch, nothing stale, same seed repeats', async () => {
    await go('lab'); await act('cmpscn'); await page.waitForSelector('#cmpres', { timeout: 60000 }); const a = await page.innerText('#cmpres'); await shot('lab', { fullPage: true }); await act('cmpscn'); await page.waitForTimeout(300); await page.waitForSelector('[data-act="cmpscn"]:not([disabled])', { timeout: 60000 }); assert.strictEqual(await page.innerText('#cmpres'), a);
    await go('home'); await act('loadworld', '[data-id="emerging"]'); await page.waitForSelector('#scnChip:has-text("New fraud")', { state: 'visible', timeout: 30000 }); await go('lab'); await act('pickscn', '[data-id="seasonal"]'); await act('runscn'); await page.waitForSelector('#scnChip:has-text("Seasonal")', { timeout: 30000 }); assert(/Model v2/.test(await page.innerText('#verChip'))); await go('feedback'); assert(/No verdicts yet/.test(await text())); await go('monitor'); await page.reload(); await ready(); assert(/Seasonal/.test(await page.innerText('#scnChip')));
  });
  };

  const files = async ({ page, ready, text, go, step }) => {
  await step('CSV: bad files explained and inert, good file loads', async () => {
    await go('overview'); const put = (name, body) => page.setInputFiles('[data-act="csvload"]', { name, mimeType: 'text/csv', buffer: Buffer.from(body) }), good = fs.readFileSync(sample, 'utf8'), lines = good.split('\n');
    await put('a.csv', 'x,y\n1,2'); await page.waitForSelector('#csverr:has-text("Missing columns")');
    await put('b.csv', [lines[0], ...lines.slice(1, 700).map((l) => l.replace(/,C\d+,/, ',<img src=x onerror="window.pwned=1">,'))].join('\n')); await page.waitForSelector('#csverr:has-text("nameOrig")'); assert.strictEqual(await page.evaluate(() => window.pwned), undefined); assert(/Both/.test(await page.innerText('#scnChip')));
    await put('<b>evil</b>.csv', good + '\n1,WIRE,1,C1,1,1,C2,0,0,0,0'); await page.waitForSelector('#scnChip:has-text("Uploaded")', { timeout: 60000 }); assert(/<b>evil<\/b>\.csv/.test(await text())); assert(/Line 12382, type/.test(await text())); for (const r of ['detect', 'case', 'monitor', 'feedback', 'entities', 'lab', 'method']) await go(r);
  });
  await step('damaged storage recovers; reset leaves other data alone', async () => {
    await page.evaluate(() => { localStorage.setItem('other.app', 'keep'); }); await go('overview'); await page.click('#resetBtn'); await page.waitForSelector('#scnChip:has-text("Both")', { timeout: 30000 }); assert.deepStrictEqual(await page.evaluate(() => [localStorage.getItem('other.app'), Object.keys(localStorage).filter((k) => k.startsWith('drishti.v2')).length]), ['keep', 1]);
    await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('drishti.v2')); localStorage.setItem(k, '{broken'); localStorage.setItem('drishti.scenario', '{"id":"nope","days":-9'); }); await page.reload(); await ready(); assert(/damaged/.test(await page.innerText('.toast'))); await go('detect');
  });
  };

  const layout = (w, h) => async ({ page, go, step }) => {
  await step(`no sideways scrolling at ${w}px`, async () => { { await page.setViewportSize({ width: w, height: h }); for (const r of ['home', 'overview', 'detect', 'case', 'monitor', 'feedback', 'entities', 'lab', 'method']) { await go(r); const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(over <= 1, `${r} is ${over}px too wide`); } } });
  };

  await Promise.all([journey, scenarios, files, layout(1280, 720), layout(375, 812)].map(session));

  await browser.close(); srv.close();
  if (problems.length) { console.error('\n' + problems.length + ' problem(s):\n' + problems.join('\n')); process.exit(1); }
  console.log('\nAll browser checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
