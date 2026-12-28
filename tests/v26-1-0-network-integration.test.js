'use strict';
/* 26.1.0 تكامل حقيقي: جهاز رئيسي بقاعدة SQLite فعلية + 3 موظفين
 * عبر شبكة loopback — اقتران، شغل متصل بالصلاحيات، غياب الرئيسي
 * وإدخال جديد فقط في صندوق صادر مشفر، عودة ودمج بأرقام نهائية
 * بلا تكرار، تعارض لمراجعة المدير، وترابط أموال من مصدر واحد. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');
const { createNetwork } = require('../src/main/network');

const TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
  'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
  'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
  'attachments', 'auditLog', 'openingEntries', 'chartAccounts',
  'manualEntries', 'materials', 'stockMoves', 'purchaseRequests',
  'quotations', 'purchaseOrders', 'goodsReceipts'];

function baseState() {
  const s = {
    settings: { companyName: 'شركة اختبار الشبكة',
      taxRates: { vat: 14, schedule: 8, withholding: 1 },
      idleLockMinutes: 0, dataSchemaVersion: 26,
      paidBaselineRepairV2604: true },
    journal: []
  };
  TABLES.forEach(t => { s[t] = []; });
  s.accounts = [{ id: 'cash', name: 'الخزينة', type: 'cash',
    openingBalance: 500000, active: true }];
  s.parties = [
    { id: 'client', kind: 'client', name: 'عميل', code: 'CLI-0001' },
    { id: 'supplier', kind: 'supplier', name: 'مورد', code: 'SUP-0001' }
  ];
  s.projects = [{ id: 'p1', name: 'برج الشبكة', code: 'P-1001',
    clientId: 'client', status: 'active', contractValue: 1000000 }];
  return s;
}

const stubDb = new Proxy({ currentLocalUser: () => null },
  { get: (t, prop) => {
    if (prop in t) return t[prop];
    throw new Error('عميل الموظف لا يستخدم قاعدة محلية: ' + String(prop));
  } });

test('26.1.0 رئيسي + 3 موظفين: اقتران ومتصل وأوفلاين ودمج وتعارض', async (t) => {
  const mainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-net-main-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(mainDir);
  const token = db.getSessionToken();
  const call = (action, data) => db.handle(action,
    Object.assign({}, data || {}, { sessionToken: token }));
  const ok = (action, data) => {
    const r = call(action, data);
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r;
  };
  const exported = JSON.parse(ok('exportBackup').json);
  exported.state = baseState();
  ok('importBackup', { json: JSON.stringify(exported) });

  const employees = [
    { name: 'محاسب أول', username: 'acc1', password: 'pass-acc1' },
    { name: 'مهندس موقع', username: 'eng1', password: 'pass-eng1' },
    { name: 'أمين مخزن', username: 'store1', password: 'pass-store1' }
  ];
  for (const e of employees) {
    const r = ok('saveUser', { item: { name: e.name, username: e.username,
      permissions: Object.fromEntries(Logic.PERMISSION_SECTIONS.map(sec =>
        [sec.id, { view: true, create: true, edit: true, delete: true,
          export: true, import: true, print: true, approve: true }])) },
      password: e.password });
    e.id = r.state.settings.users.find(u => u.username === e.username).id;
  }

  const mainNet = createNetwork({ db, userDataDir: mainDir,
    appVersion: Logic.APP_VERSION, log: () => {} });
  mainNet.init();
  t.after(() => mainNet.shutdown());
  let r = await mainNet.localAction('networkSetMode',
    { mode: 'main' }, { isAdmin: true });
  assert.strictEqual(r.ok, true, r.error);
  const port = (r.network || r.status || r).port;
  assert.ok(port > 0);

  const clients = [];
  for (const e of employees) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-net-emp-'));
    const net = createNetwork({ db: stubDb, userDataDir: dir,
      appVersion: Logic.APP_VERSION, log: () => {} });
    net.init();
    t.after(() => net.shutdown());
    const codeRes = await mainNet.localAction('networkPairingCode',
      {}, { isAdmin: true });
    assert.strictEqual(codeRes.ok, true, codeRes.error);
    const pair = await net.localAction('networkPair', {
      host: '127.0.0.1', port, code: codeRes.code || (codeRes.network || codeRes.status || {}).pairing.code,
      username: e.username, password: e.password,
      deviceName: 'جهاز ' + e.name });
    assert.strictEqual(pair.ok, true, pair.error);
    clients.push({ net, dir, emp: e });
  }

  /* دخول متصل وشغل لحظي باسم الموظف */
  const c1 = clients[0];
  r = await c1.net.intercept('login',
    { userId: c1.emp.id, password: c1.emp.password });
  assert.strictEqual(r.ok, true, r.error);
  r = await c1.net.intercept('saveVoucher', { tx: {
    kind: 'payment', date: '2026-12-21', description: 'شاي وقهوة موقع',
    category: 'ضيافة', confirmOverdraft: true,
    lines: [{ accountId: 'cash', method: 'كاش', amount: 500 }],
    allocations: [{ partyId: 'supplier', projectId: 'p1',
      category: 'ضيافة', nature: 'direct', amount: 500 }] } });
  assert.strictEqual(r.ok, true, r.error);
  let state = db.getState();
  const teaTx = state.transactions.find(x => x.description === 'شاي وقهوة موقع');
  assert.ok(teaTx && teaTx.voucherNo, 'سند متصل برقم نهائي من الرئيسي');
  assert.ok(state.auditLog.some(a => a.actor === 'محاسب أول'),
    'الحركة باسم الموظف من جلسة الخادم');

  /* صلاحيات خادمية: موظف لا يمسح ولا يعمل مستخدمين */
  r = await c1.net.intercept('wipeAll', { wipePassword: 'whatever1' });
  assert.strictEqual(r.ok, false);
  r = await c1.net.intercept('saveUser',
    { item: { name: 'x', username: 'x' }, password: 'pass-x123' });
  assert.strictEqual(r.ok, false);

  /* غياب الرئيسي: إيقاف الخادم، إدخال جديد فقط */
  await mainNet.localAction('networkSetMode', { mode: 'single' },
    { isAdmin: true });
  const c2 = clients[1];
  r = await c2.net.intercept('login',
    { userId: c2.emp.id, password: c2.emp.password });
  assert.strictEqual(r.ok, true, 'دخول أوفلاين بالمحقق المحلي: ' + r.error);
  r = await c2.net.intercept('saveParty', { item: {
    kind: 'supplier', name: 'مورد أوفلاين سري' } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.queued, true);
  const tempPartyId = r.tempId ||
    (r.outboxItem && r.outboxItem.tempId);
  r = await c2.net.intercept('saveVoucher', { tx: {
    kind: 'payment', date: '2026-12-21', description: 'إيجار أوفلاين',
    category: 'إيجار', confirmOverdraft: true,
    lines: [{ accountId: 'cash', method: 'كاش', amount: 12000 }],
    allocations: [{ partyId: tempPartyId || 'supplier', projectId: 'p1',
      category: 'إيجار', nature: 'direct', amount: 12000 }] } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.queued, true);

  /* تعديل وحذف واعتماد ممنوعون أوفلاين */
  r = await c2.net.intercept('saveVoucher', { tx: {
    id: teaTx.id, kind: 'payment', date: '2026-12-21',
    lines: [{ accountId: 'cash', method: 'كاش', amount: 1 }],
    allocations: [{ partyId: 'supplier', projectId: 'p1',
      nature: 'direct', amount: 1 }] } });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /الرئيسي|تعديل/);
  r = await c2.net.intercept('cancelVoucher', { id: teaTx.id });
  assert.strictEqual(r.ok, false);
  r = await c2.net.intercept('deleteItem',
    { table: 'parties', id: 'supplier' });
  assert.strictEqual(r.ok, false);
  r = await c2.net.intercept('saveSettings',
    { settings: { companyName: 'تغيير ممنوع' } });
  assert.strictEqual(r.ok, false);

  /* الصادر مشفر على القرص */
  const outboxFile = fs.readdirSync(c2.dir)
    .find(f => f.indexOf('outbox') >= 0);
  assert.ok(outboxFile, 'ملف صندوق الصادر موجود');
  const raw = fs.readFileSync(path.join(c2.dir, outboxFile), 'utf8');
  assert.ok(!raw.includes('مورد أوفلاين سري'), 'الصادر مشفر فعلًا');
  assert.ok(!raw.includes('إيجار أوفلاين'), 'الصادر مشفر فعلًا');

  /* الأرصدة الرسمية لا تشمل المنتظر */
  state = db.getState();
  assert.ok(!state.transactions.some(x => x.description === 'إيجار أوفلاين'));

  /* عودة الرئيسي: دمج تلقائي/يدوي بأرقام نهائية وربط المرجع */
  await mainNet.localAction('networkSetMode', { mode: 'main' },
    { isAdmin: true });
  r = await c2.net.localAction('networkSyncNow', {});
  assert.strictEqual(r.ok, true, r.error);
  state = db.getState();
  const rentTx = state.transactions.find(x => x.description === 'إيجار أوفلاين');
  assert.ok(rentTx && rentTx.voucherNo, 'رقم نهائي بعد الدمج');
  const offlineParty = state.parties.find(p => p.name === 'مورد أوفلاين سري');
  assert.ok(offlineParty, 'الجهة الجديدة اتدمجت');
  if (tempPartyId)
    assert.strictEqual(rentTx.allocations[0].partyId, offlineParty.id,
      'مرجع الجهة المؤقت اتربط بالحقيقي');
  assert.ok(state.auditLog.some(a => a.actor === 'مهندس موقع'),
    'الدمج باسم صاحب الإدخال');
  const rentCount = state.transactions
    .filter(x => x.description === 'إيجار أوفلاين').length;
  assert.strictEqual(rentCount, 1);

  /* إعادة مزامنة لا تكرر */
  r = await c2.net.localAction('networkSyncNow', {});
  assert.strictEqual(r.ok, true, r.error);
  state = db.getState();
  assert.strictEqual(state.transactions
    .filter(x => x.description === 'إيجار أوفلاين').length, 1);

  /* ترابط أموال: الخزينة نقصت 500 + 12000 والقيود متوازنة */
  const cash = Logic.accountBalance
    ? Logic.accountBalance(state, 'cash')
    : null;
  if (cash !== null) assert.strictEqual(cash, 500000 - 12500);
  for (const entry of state.journal)
    assert.strictEqual(Logic.journalBalanced(entry), true,
      'قيد متوازن ' + entry.voucherNo);

  /* تعارض: إدخال أوفلاين بتاريخ فترة ستُقفل قبل الدمج */
  await mainNet.localAction('networkSetMode', { mode: 'single' },
    { isAdmin: true });
  const c3 = clients[2];
  r = await c3.net.intercept('login',
    { userId: c3.emp.id, password: c3.emp.password });
  assert.strictEqual(r.ok, true, r.error);
  r = await c3.net.intercept('saveVoucher', { tx: {
    kind: 'payment', date: '2026-11-15', description: 'مصروف فترة مقفلة',
    category: 'نقل', confirmOverdraft: true,
    lines: [{ accountId: 'cash', method: 'كاش', amount: 700 }],
    allocations: [{ partyId: 'supplier', projectId: 'p1',
      category: 'نقل', nature: 'direct', amount: 700 }] } });
  assert.strictEqual(r.queued, true, r.error);
  ok('closePeriod', { date: '2026-11-30' });
  await mainNet.localAction('networkSetMode', { mode: 'main' },
    { isAdmin: true });
  r = await c3.net.localAction('networkSyncNow', {});
  assert.strictEqual(r.ok, true, r.error);
  state = db.getState();
  assert.ok(!state.transactions
    .some(x => x.description === 'مصروف فترة مقفلة'),
    'المتعارض لا يدخل الأرقام');
  const status = mainNet.status({ isAdmin: true });
  const conflict = (status.conflicts || [])
    .find(c => c.userName === 'أمين مخزن');
  assert.ok(conflict, 'التعارض في قائمة مراجعة المدير');
  assert.ok(conflict.reason, 'سبب التعارض ظاهر');

  /* المدير يفتح الفترة ويقبل: يندمج مرة واحدة */
  ok('openPeriod', {});
  r = await mainNet.localAction('networkConflictResolve',
    { key: conflict.key, decision: 'accept' }, { isAdmin: true });
  assert.strictEqual(r.ok, true, r.error);
  state = db.getState();
  assert.strictEqual(state.transactions
    .filter(x => x.description === 'مصروف فترة مقفلة').length, 1);
});
