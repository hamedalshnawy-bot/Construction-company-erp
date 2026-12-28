'use strict';
/*
 * 26.1.2 (ج2/م2) — استعلام getStatePage لهجرة شاشتي القيود
 * وسجل التدقيق: data.query {search, from, to, action, entityType}.
 * - journal: قيود accountantJournal على الحالة المفلترة
 *   بالصلاحيات، بحث normAr كالواجهة، from/to، الأحدث أولًا،
 *   totals على كل المفلتر لا الصفحة.
 * - auditLog: نفس filterAuditLog بـq:search، الأحدث أولًا.
 * - بلا query (أو لجدول آخر) السلوك القديم حرفيًا.
 * - مقيد بلا محاسب لا يتسرب له شيء، وتكافؤ db/browser، وقياس
 *   حجم/زمن على 10,000 سند/قيد + 10,000 سجل تدقيق.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');
const Logic = require('../src/shared/logic');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
  'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
  'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
  'attachments', 'auditLog', 'openingEntries', 'chartAccounts',
  'manualEntries', 'materials', 'stockMoves', 'purchaseRequests',
  'quotations', 'purchaseOrders', 'goodsReceipts'];

function freshDb(dir) {
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  return { db, call, token };
}
function tmpDir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'erp-2612-' + tag + '-'));
}
/* نسخة حرفية من بحث شاشة القيود في app.js (normAr + الفلتر +
 * القلب بالتاريخ فقط) — مرجع المطابقة، لا إعادة تنفيذ حرة. */
function uiNormAr(x) {
  return String(x == null ? '' : x).toLowerCase()
    .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[ً-ْ]/g, '').replace(/\s+/g, ' ').trim();
}
function uiJournalRows(state, q) {
  const allRows = Logic.accountantJournal(state).slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return q ? allRows.filter(j => uiNormAr([j.voucherNo, j.description,
    j.date, (j.lines || []).map(l => l.account + ' ' + l.code).join(' ')]
    .join(' ')).includes(uiNormAr(q))) : allRows;
}
function totalsOf(rows) {
  let debitP = 0, creditP = 0;
  for (const j of rows) for (const l of j.lines || []) {
    debitP += Logic.toPiasters(l.debit);
    creditP += Logic.toPiasters(l.credit);
  }
  return { debit: Logic.fromPiasters(debitP),
    credit: Logic.fromPiasters(creditP) };
}
function seedStore(settings, extra) {
  const store = { settings: Object.assign({
    companyName: 'شركة اختبار',
    taxRates: { vat: 14, schedule: 8, withholding: 1 },
    idleLockMinutes: 0, dataSchemaVersion: 26,
    paidBaselineRepairV2604: true
  }, settings || {}), journal: [] };
  TABLES.forEach(t => { store[t] = []; });
  return Object.assign(store, extra || {});
}
function browserEnv(seed) {
  const data = new Map();
  if (seed) data.set('construction-erp-v1', JSON.stringify(seed));
  const localStorage = {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: k => data.delete(k)
  };
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    Blob, URL, localStorage, crypto: nodeCrypto.webcrypto,
    document: { createElement: () => ({ click() {}, remove() {}, style: {} }),
      body: { appendChild() {} } }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('src/shared/logic.js'), sandbox);
  vm.runInContext(read('src/shared/data-transfer.js'), sandbox);
  vm.runInContext(read('src/browser/browser-api.js'), sandbox);
  return { api: sandbox.window.api };
}

/* قاعدة فيها يدوي وافتتاحي وعكسي وسجلات تدقيق ثابتة التواريخ */
function seededDb(tag) {
  const dir = tmpDir(tag);
  let { call } = freshDb(dir);
  const manual = (date, description, amount) => {
    const r = call('saveManualEntry', { item: { date, description,
      lines: [{ code: '5020', debit: amount, credit: 0 },
        { code: '1010', debit: 0, credit: amount }] } });
    assert.strictEqual(r.ok, true, r.error);
    return r.state.manualEntries
      .find(m => m.description === description);
  };
  const m1 = manual('2026-12-10', 'مصروفات إدارية شهرية مميزة', 100.25);
  manual('2026-12-12', 'إيجار مكتب إداري', 200);
  manual('2026-11-05', 'مصروفات إدارية قديمة', 50.5);
  for (let i = 0; i < 15; i++)
    manual('2026-10-' + String(i + 1).padStart(2, '0'),
      'بند ترقيم مميز ' + i, 10);
  let r = call('saveOpeningEntry', { item: { date: '2026-01-01',
    description: 'رأس مال افتتاحي مميز',
    lines: [{ code: '1010', debit: 9000, credit: 0 },
      { code: '3010', debit: 0, credit: 9000 }] } });
  assert.strictEqual(r.ok, true, r.error);
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(path.join(dir, 'construction-erp.db'));
  raw.prepare('INSERT INTO journal(id,date,voucher_no,tx_id,data) ' +
    'VALUES(?,?,?,?,?)').run('rev-2612', '2026-12-15', 'صرف-9999',
    'gone-tx', JSON.stringify({ id: 'rev-2612', date: '2026-12-15',
      voucherNo: 'صرف-9999', txId: 'gone-tx', type: 'reversal',
      description: 'قيد عكسي مميز لإلغاء سند',
      lines: [{ code: '1010', account: 'الخزينة النقدية',
          debit: 75, credit: 0 },
        { code: '5020', account: 'مصروفات إدارية وتشغيلية',
          debit: 0, credit: 75 }] }));
  const insAudit = raw.prepare(
    'INSERT INTO audit_log(id,data,updated_at) VALUES(?,?,?)');
  const auditRows = [
    { id: 'au-1', at: '2026-12-01T10:00:00.000Z', actor: 'حامد',
      action: 'create', entityType: 'transaction',
      entityId: 'tx1', label: 'سند مميز أول', details: 'إنشاء سند' },
    { id: 'au-2', at: '2026-12-05T10:00:00.000Z', actor: 'المحاسب',
      action: 'cancel', entityType: 'transaction',
      entityId: 'tx1', label: 'سند مميز أول',
      details: 'سبب الإلغاء: غلطة مميزة' },
    { id: 'au-3', at: '2026-11-01T10:00:00.000Z', actor: 'حامد',
      action: 'period_close', entityType: 'period',
      entityId: null, label: 'إقفال الفترة', details: '' },
    { id: 'au-4', at: '2026-12-05T10:00:00.000Z', actor: 'حامد',
      action: 'update', entityType: 'party',
      entityId: 'p1', label: 'جهة مميزة', details: 'تعديل جهة' }
  ];
  for (const a of auditRows)
    insAudit.run(a.id, JSON.stringify(a), a.at);
  raw.close();
  ({ call } = freshDb(dir));
  return { dir, call, m1 };
}

test('26.1.2 منطق نقي: normAr كالواجهة وتطبيع الاستعلام وفلترة القيود', () => {
  for (const s of ['مصروفات إدارية', 'إيجارٌ مكتبى', '  أ  ب ',
      'ABC ةىإأآ', '', null, undefined, 5020])
    assert.strictEqual(Logic.normAr(s), uiNormAr(s), String(s));
  assert.strictEqual(Logic.normalizeStatePageQuery(undefined), null);
  assert.strictEqual(Logic.normalizeStatePageQuery(null), null);
  assert.strictEqual(Logic.normalizeStatePageQuery('بحث'), null);
  assert.strictEqual(Logic.normalizeStatePageQuery([]), null);
  assert.deepStrictEqual(Logic.normalizeStatePageQuery({}),
    { search: '', from: '', to: '', action: '', entityType: '' });
  assert.deepStrictEqual(
    Logic.normalizeStatePageQuery({ search: '  س  ', from: '2026-01-01' }),
    { search: 'س', from: '2026-01-01', to: '', action: '',
      entityType: '' });
  const entries = [
    { date: '2026-12-10', voucherNo: 'ب-2', description: 'ثانٍ',
      lines: [{ code: '5020', account: 'مصروفات إدارية',
        debit: 0.1, credit: 0 }, { code: '1010', account: 'خزينة',
        debit: 0, credit: 0.1 }] },
    { date: '2026-12-10', voucherNo: 'أ-1', description: 'أول',
      lines: [{ code: '5020', account: 'مصروفات إدارية',
        debit: 0.2, credit: 0 }, { code: '1010', account: 'خزينة',
        debit: 0, credit: 0.2 }] },
    { date: '2026-12-11', voucherNo: 'ج-3', description: 'أحدث',
      lines: [{ code: '5010', account: 'تكلفة', debit: 5, credit: 0 },
        { code: '1010', account: 'خزينة', debit: 0, credit: 5 }] }
  ];
  const all = Logic.filterJournalEntries(entries, {});
  /* الأحدث أولًا، وداخل اليوم voucherNo تصاعدي كالشاشة */
  assert.deepStrictEqual(all.rows.map(r => r.voucherNo),
    ['ج-3', 'أ-1', 'ب-2']);
  assert.deepStrictEqual(all.totals, { debit: 5.3, credit: 5.3 });
  const ranged = Logic.filterJournalEntries(entries,
    { search: 'اداريه', from: '2026-12-10', to: '2026-12-10' });
  assert.strictEqual(ranged.rows.length, 2);
  assert.deepStrictEqual(ranged.totals, { debit: 0.3, credit: 0.3 });
});

test('26.1.2 قيود باستعلام: بحث يطابق الواجهة ويدوي/افتتاحي/عكسي وإجماليات', () => {
  const { call, m1 } = seededDb('journal');
  const full = call('getState').state;
  for (const q of ['', 'اداريه', '5020', 'قيد عكسي', 'افتتاحي مميز',
      'مصروفات اداريه وتشغيليه', '2026-12-15', m1.voucherNo]) {
    const r = call('getStatePage',
      { table: 'journal', page: 1, pageSize: 200, query: { search: q } });
    assert.strictEqual(r.ok, true, r.error);
    const expected = uiJournalRows(full, q);
    assert.deepStrictEqual(r.rows, expected.slice(0, 200),
      'بحث: ' + q);
    assert.strictEqual(r.total, expected.length, 'بحث: ' + q);
    assert.deepStrictEqual(r.totals, totalsOf(expected), 'بحث: ' + q);
  }
  /* الأنواع الثلاثة ظاهرة في نتائج الاستعلام كما الشاشة */
  const types = new Set(call('getStatePage',
    { table: 'journal', pageSize: 200, query: {} }).rows
    .map(r => r.type));
  for (const t of ['manual', 'opening', 'reversal'])
    assert.ok(types.has(t), t);
  /* from/to شاملان على date */
  const ranged = call('getStatePage', { table: 'journal', pageSize: 200,
    query: { search: 'اداريه', from: '2026-12-01', to: '2026-12-31' } });
  assert.ok(ranged.rows.every(r =>
    r.date >= '2026-12-01' && r.date <= '2026-12-31'));
  assert.ok(ranged.rows.some(r =>
    r.description.includes('شهرية مميزة')));
  assert.ok(!ranged.rows.some(r =>
    r.description.includes('إدارية قديمة')));
  const expectedRanged = uiJournalRows(full, 'اداريه')
    .filter(r => r.date >= '2026-12-01' && r.date <= '2026-12-31');
  assert.deepStrictEqual(ranged.totals, totalsOf(expectedRanged));
  /* ترقيم: totals على كل 15 لا على صفحة العشرة */
  const p1 = call('getStatePage', { table: 'journal', page: 1,
    pageSize: 10, query: { search: 'بند ترقيم مميز' } });
  const p2 = call('getStatePage', { table: 'journal', page: 2,
    pageSize: 10, query: { search: 'بند ترقيم مميز' } });
  assert.strictEqual(p1.total, 15);
  assert.strictEqual(p1.rows.length, 10);
  assert.strictEqual(p2.rows.length, 5);
  assert.deepStrictEqual(p1.totals, { debit: 150, credit: 150 });
  assert.deepStrictEqual(p2.totals, p1.totals);
  assert.ok(p1.rows[0].date > p1.rows[9].date, 'الأحدث أولًا');
  const seen = new Set(p1.rows.concat(p2.rows)
    .map(r => r.description));
  assert.strictEqual(seen.size, 15, 'لا تكرار بين الصفحتين');
});

test('26.1.2 تدقيق باستعلام: تاريخ/نوع/كيان/بحث يطابق filterAuditLog', () => {
  const { call } = seededDb('audit');
  const full = call('getState').state;
  const combos = [
    {}, { from: '2026-12-01', to: '2026-12-31' },
    { action: 'cancel' }, { entityType: 'transaction' },
    { search: 'غلطة مميزة' }, { search: 'إلغاء' },
    { from: '2026-12-01', action: 'create', entityType: 'transaction',
      search: 'مميز' },
    { from: '2027-01-01' }
  ];
  for (const query of combos) {
    const r = call('getStatePage',
      { table: 'auditLog', page: 1, pageSize: 200, query });
    assert.strictEqual(r.ok, true, r.error);
    const expected = Logic.filterAuditLog(full.auditLog,
      { from: query.from, to: query.to, action: query.action,
        entityType: query.entityType, q: query.search });
    assert.deepStrictEqual(r.rows, expected.slice(0, 200),
      JSON.stringify(query));
    assert.strictEqual(r.total, expected.length, JSON.stringify(query));
    assert.strictEqual(r.totals, undefined, 'لا totals للتدقيق');
  }
  /* الأحدث أولًا وكسر تعادل الوقت الواحد بترتيب الإدراج */
  const dec = call('getStatePage', { table: 'auditLog', pageSize: 200,
    query: { from: '2026-12-01', to: '2026-12-05', search: 'مميز' } });
  assert.deepStrictEqual(dec.rows.map(r => r.id),
    ['au-2', 'au-4', 'au-1']);
  /* ترقيم على المفلتر */
  const p2 = call('getStatePage', { table: 'auditLog', page: 2,
    pageSize: 10, query: {} });
  const expectedAll = Logic.filterAuditLog(full.auditLog, {});
  assert.strictEqual(p2.total, expectedAll.length);
  assert.deepStrictEqual(p2.rows, expectedAll.slice(10, 20));
});

test('26.1.2 بلا query السلوك القديم، وquery لجدول آخر يُتجاهل', () => {
  const { call } = seededDb('legacy');
  const full = call('getState').state;
  for (const table of ['journal', 'auditLog', 'transactions']) {
    const plain = call('getStatePage', { table, page: 1, pageSize: 10 });
    assert.deepStrictEqual(plain.rows,
      Logic.paginateRows(full[table], 1, 10).rows, table);
    assert.strictEqual(plain.total, full[table].length, table);
    assert.strictEqual(plain.totals, undefined, table);
    /* query ليست كائنًا = بلا استعلام */
    const junk = call('getStatePage',
      { table, page: 1, pageSize: 10, query: 'بحث' });
    assert.deepStrictEqual(junk, plain, table);
  }
  /* جدول آخر مع query: تجاهل موثق، نفس الصفحة حرفيًا */
  const txPlain = call('getStatePage',
    { table: 'transactions', page: 1, pageSize: 10 });
  const txQuery = call('getStatePage', { table: 'transactions',
    page: 1, pageSize: 10,
    query: { search: 'لا يطابق شيئًا', from: '2999-01-01' } });
  assert.deepStrictEqual(txQuery, txPlain);
});

test('26.1.2 صلاحيات: قبل الدخول فارغ ومقيد بلا محاسب لا يتسرب له', () => {
  const { call } = seededDb('restricted');
  assert.strictEqual(call('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' }).ok, true);
  const mkPerms = (section) => {
    const permissions = {};
    for (const sec of Logic.PERMISSION_SECTIONS) permissions[sec.id] = false;
    if (section) permissions[section] = { view: true, create: false,
      edit: false, delete: false, export: false, import: false,
      print: false, approve: false };
    return permissions;
  };
  let r = call('saveUser', { item: { id: 'emp-v', name: 'موظف سندات',
    username: 'empv', active: true, permissions: mkPerms('vouchers') },
    password: 'emp12345' });
  assert.strictEqual(r.ok, true, r.error);
  r = call('saveUser', { item: { id: 'emp-a', name: 'موظف محاسب',
    username: 'empa', active: true, permissions: mkPerms('accountant') },
    password: 'emp12345' });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(call('logout').ok, true);
  /* قبل الدخول */
  r = call('getStatePage', { table: 'journal', query: { search: 'مميز' } });
  assert.deepStrictEqual(r.rows, []);
  assert.strictEqual(r.total, 0);
  assert.deepStrictEqual(r.totals, { debit: 0, credit: 0 });
  r = call('getStatePage', { table: 'auditLog', query: {} });
  assert.deepStrictEqual(r.rows, []);
  assert.strictEqual(r.total, 0);
  /* مقيد سندات: سنداته ظاهرة لكن قيودها المشتقة لا تتسرب */
  assert.strictEqual(call('login',
    { userId: 'emp-v', password: 'emp12345' }).ok, true);
  assert.ok(call('getState').state.transactions.length > 0);
  r = call('getStatePage', { table: 'journal', query: {} });
  assert.deepStrictEqual(r.rows, []);
  assert.deepStrictEqual(r.totals, { debit: 0, credit: 0 });
  r = call('getStatePage', { table: 'auditLog', query: {} });
  assert.deepStrictEqual(r.rows, []);
  assert.strictEqual(call('logout').ok, true);
  /* مقيد محاسب: يرى اليدوي والتدقيق من حالته المفلترة */
  assert.strictEqual(call('login',
    { userId: 'emp-a', password: 'emp12345' }).ok, true);
  const empState = call('getState').state;
  r = call('getStatePage', { table: 'journal', pageSize: 200,
    query: { search: 'بند ترقيم مميز' } });
  assert.strictEqual(r.total, 15);
  assert.deepStrictEqual(r.totals, { debit: 150, credit: 150 });
  const oracle = Logic.filterJournalEntries(
    Logic.accountantJournal(empState), { search: 'بند ترقيم مميز' });
  assert.deepStrictEqual(r.rows, oracle.rows);
  r = call('getStatePage', { table: 'auditLog', pageSize: 200,
    query: { search: 'غلطة مميزة' } });
  assert.deepStrictEqual(r.rows.map(x => x.id), ['au-2']);
});

test('26.1.2 تكافؤ db/browser في الاستعلام وقبل الدخول', async () => {
  const { call } = seededDb('equiv');
  const full = call('getState').state;
  const extra = { journal: full.journal };
  for (const t of TABLES) extra[t] = full[t];
  const env = browserEnv(seedStore({}, extra));
  for (const data of [
    { table: 'journal', page: 1, pageSize: 200,
      query: { search: 'اداريه' } },
    { table: 'journal', page: 2, pageSize: 10,
      query: { search: 'بند ترقيم مميز' } },
    { table: 'journal', pageSize: 200,
      query: { from: '2026-12-01', to: '2026-12-31' } },
    { table: 'auditLog', pageSize: 200,
      query: { from: '2026-12-01', search: 'مميز' } },
    { table: 'auditLog', page: 2, pageSize: 10, query: {} },
    { table: 'transactions', page: 1, pageSize: 10,
      query: { search: 'مميز' } },
    { table: 'journal', page: 1, pageSize: 10 }
  ]) {
    const dbPage = call('getStatePage', data);
    const brPage = await env.api.call('getStatePage', data);
    assert.strictEqual(brPage.ok, true, brPage.error);
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(brPage)),
      JSON.parse(JSON.stringify(dbPage)),
      JSON.stringify(data));
  }
  /* متصفح قبل الدخول: فارغ بإجمالي صفري كـdb */
  const legacy = '0123456789abcdef0123456789abcdef:' +
    nodeCrypto.createHash('sha256')
      .update('0123456789abcdef0123456789abcdef:open123').digest('hex');
  const locked = browserEnv(seedStore(
    { openPasswordHash: legacy }, extra));
  const r = await locked.api.call('getStatePage',
    { table: 'journal', query: { search: 'مميز' } });
  /* JSON لتجاوز اختلاف realm الـvm في deepStrictEqual */
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.rows)), []);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.totals)),
    { debit: 0, credit: 0 });
  const ra = await locked.api.call('getStatePage',
    { table: 'auditLog', query: {} });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ra.rows)), []);
  /* متصفح مقيد سندات بلا محاسب: فارغ كـdb، لا قيود مشتقة */
  const permissions = {};
  for (const sec of Logic.PERMISSION_SECTIONS) permissions[sec.id] = false;
  permissions.vouchers = { view: true, create: false, edit: false,
    delete: false, export: false, import: false, print: false,
    approve: false };
  const restricted = browserEnv(seedStore({ appUsers: [
    { id: 'emp-v', name: 'موظف سندات', username: 'empv', active: true,
      permissions, passwordHash: legacy }] }, extra));
  const login = await restricted.api.call('login',
    { userId: 'emp-v', password: 'open123' });
  assert.strictEqual(login.ok, true, login.error);
  const rj = await restricted.api.call('getStatePage',
    { table: 'journal', query: {} });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rj.rows)), []);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rj.totals)),
    { debit: 0, credit: 0 });
  const rau = await restricted.api.call('getStatePage',
    { table: 'auditLog', query: {} });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rau.rows)), []);
});

test('26.1.2 قياس: 10,000 قيد و10,000 تدقيق — صفحة الاستعلام مقابل الحالة', (t) => {
  const dir = tmpDir('measure');
  const seedCall = freshDb(dir).call;
  const demo = seedCall('getState').state;
  const accountId = demo.accounts[0].id;
  const partyId = demo.parties[0].id;
  const projectId = demo.projects[0].id;
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(path.join(dir, 'construction-erp.db'));
  raw.exec('BEGIN');
  /* حجم القيود الواقعي مشتق من سندات؛ 10,000 سند صرف = 10,000 قيد */
  const insTx = raw.prepare(
    'INSERT INTO transactions(id,data,updated_at) VALUES(?,?,?)');
  for (let i = 0; i < 10000; i++) {
    const date = '2026-' + String((i % 12) + 1).padStart(2, '0') +
      '-' + String((i % 28) + 1).padStart(2, '0');
    insTx.run('mt' + i, JSON.stringify({ id: 'mt' + i, date,
      voucherNo: 'صرف-' + String(i).padStart(5, '0'), kind: 'payment',
      description: 'مصروف قياس مميز رقم ' + i,
      responsible: 'أمين الخزينة',
      lines: [{ accountId, method: 'cash', amount: 100 }],
      allocations: [{ partyId, projectId, category: 'مواد',
        amount: 100 }] }), date);
  }
  const insAudit = raw.prepare(
    'INSERT INTO audit_log(id,data,updated_at) VALUES(?,?,?)');
  for (let i = 0; i < 10000; i++) {
    const at = '2026-' + String((i % 12) + 1).padStart(2, '0') +
      '-' + String((i % 28) + 1).padStart(2, '0') + 'T10:00:00.000Z';
    insAudit.run('ma' + i, JSON.stringify({ id: 'ma' + i, at,
      actor: 'حامد', action: i % 2 ? 'update' : 'create',
      entityType: 'transaction', entityId: 'tx' + i,
      label: 'سجل قياس مميز ' + i, details: 'تفاصيل قياس' }), at);
  }
  raw.exec('COMMIT');
  raw.close();
  const { call } = freshDb(dir);
  const bench = (fn) => {
    let best = Infinity, out;
    for (let i = 0; i < 5; i++) {
      const t0 = process.hrtime.bigint();
      out = fn();
      best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6);
    }
    return { out, ms: best,
      bytes: Buffer.byteLength(JSON.stringify(out), 'utf8') };
  };
  const full = bench(() => call('getState'));
  const journal = bench(() => call('getStatePage',
    { table: 'journal', page: 1, pageSize: 50,
      query: { search: 'مصروف قياس مميز' } }));
  const audit = bench(() => call('getStatePage',
    { table: 'auditLog', page: 1, pageSize: 50,
      query: { action: 'create', search: 'سجل قياس مميز' } }));
  t.diagnostic('getState كاملة: ' + full.bytes + ' بايت، ' +
    full.ms.toFixed(2) + 'ms (أفضل 5)');
  t.diagnostic('getStatePage قيود query ص1/50 من ' + journal.out.total +
    ': ' + journal.bytes + ' بايت، ' + journal.ms.toFixed(2) + 'ms');
  t.diagnostic('getStatePage تدقيق query ص1/50 من ' + audit.out.total +
    ': ' + audit.bytes + ' بايت، ' + audit.ms.toFixed(2) + 'ms');
  assert.strictEqual(journal.out.total, 10000);
  assert.strictEqual(journal.out.rows.length, 50);
  assert.deepStrictEqual(journal.out.totals,
    { debit: 1000000, credit: 1000000 });
  assert.strictEqual(audit.out.total, 5000);
  assert.strictEqual(audit.out.rows.length, 50);
  assert.ok(journal.bytes < full.bytes / 20,
    'صفحة القيود أصغر من الحالة الكاملة بأكثر من 20 مرة');
  assert.ok(audit.bytes < full.bytes / 20,
    'صفحة التدقيق أصغر من الحالة الكاملة بأكثر من 20 مرة');
});
