'use strict';
/* v26: أمان أرقام وصلاحيات ومرفقات وواجهة بعد مراجعة v25. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');
const DataTransfer = require('../src/shared/data-transfer');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function baseState() {
  return {
    settings: { companyName: 'شركة الاختبار' },
    accounts: [
      { id: 'cash', name: 'الخزينة', type: 'cash', openingBalance: 100000, active: true },
      { id: 'bank', name: 'البنك', type: 'bank', openingBalance: 50000, active: true }
    ],
    parties: [
      { id: 'client1', kind: 'client', name: 'عميل', code: 'CLI-0001', openingBalance: 0 },
      { id: 'supplier1', kind: 'supplier', name: 'مورد', code: 'SUP-0001', openingBalance: 0 },
      { id: 'emp1', kind: 'employee', name: 'مهندس', code: 'EMP-0001', openingBalance: 0 }
    ],
    projects: [{ id: 'p1', name: 'مشروع', code: 'P-1001', contractValue: 500000, status: 'active' }],
    transactions: [], checks: [], billings: [], budgets: [], advances: [],
    guarantees: [], recurring: [], labor: [], boqItems: [], changeOrders: [],
    retentionReleases: [], materials: [], stockMoves: [], purchaseRequests: [],
    quotations: [], purchaseOrders: [], goodsReceipts: [], attachments: [],
    auditLog: [], openingEntries: [], chartAccounts: [], manualEntries: [],
    cashCounts: []
  };
}
function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v26-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) => db.handle(action,
    Object.assign({}, data || {}, { sessionToken: token }));
  const ok = (action, data) => {
    const r = call(action, data);
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r;
  };
  return { db, dir, call, ok };
}

test('v26 سلفة: خروج نقدي مرة وتسوية مصروف ورد وخصم بلا ازدواج', () => {
  const s = baseState();
  s.billings.push({ id: 'b1', kind: 'supplier_invoice', partyId: 'supplier1',
    projectId: 'p1', date: '2026-12-01', gross: 20000, net: 20000, status: 'approved' });
  s.advances.push({ id: 'adv1', partyId: 'emp1', projectId: 'p1',
    accountId: 'cash', paymentMethod: 'كاش', cashPosted: true,
    date: '2026-12-02', amount: 10000, settled: 7000,
    settlements: [
      { id: 's1', date: '2026-12-03', amount: 4000, type: 'expense', projectId: 'p1', category: 'مواد' },
      { id: 's2', date: '2026-12-04', amount: 2000, type: 'cash_return', accountId: 'bank', category: 'رد' },
      { id: 's3', date: '2026-12-05', amount: 1000, type: 'deduction', projectId: 'p1', billingId: 'b1', category: 'خصم' }
    ] });
  assert.strictEqual(Logic.accountBalance(s, 'cash'), 90000);
  assert.strictEqual(Logic.accountBalance(s, 'bank'), 52000);
  assert.strictEqual(Logic.partyBalance(s, 'emp1'), 4000); // مفتوح 3000 + مقابل خصم 1000
  assert.strictEqual(Logic.advanceSummary(s, 'emp1').open, 3000);
  assert.strictEqual(Logic.projectSummary(s, 'p1').paid, 5000); // مصروف 4000 + خصم 1000
  assert.strictEqual(Logic.billingPaid(s, s.billings[0]), 1000);
  assert.strictEqual(Logic.billingRemaining(s, s.billings[0]), 19000);
  assert.strictEqual(Logic.statementFor(s, { type: 'account', id: 'cash' }).closing, 90000);
  assert.strictEqual(Logic.statementFor(s, { type: 'party', id: 'emp1' }).closing, 4000);
  assert.ok(Logic.accountantJournal(s).every(e => Logic.journalBalanced(e)));
});

test('v26 ترحيل قديم: سلفة ومستخلص بلا قفزة أو خصم رجعي', () => {
  const s = baseState();
  s.advances.push({ id: 'old-adv', partyId: 'emp1', projectId: 'p1',
    date: '2026-11-01', amount: 10000, settled: 4000, settledDate: '2026-11-10' });
  s.billings.push({ id: 'old-b', kind: 'supplier_invoice', partyId: 'supplier1',
    projectId: 'p1', date: '2026-11-01', gross: 1000, net: 1000, paid: 800, status: 'approved' });
  const cash0 = Logic.accountBalance(s, 'cash');
  const party0 = Logic.partyBalance(s, 'supplier1');
  Logic.normalizeStateV26(s);
  assert.strictEqual(Logic.accountBalance(s, 'cash'), cash0);
  assert.strictEqual(s.advances[0].legacyAdvance, true);
  assert.strictEqual(s.advances[0].cashPosted, false);
  assert.strictEqual(Logic.advanceSummary(s, 'emp1').open, 6000);
  assert.strictEqual(Logic.billingPaid(s, s.billings[0]), 800);
  assert.strictEqual(Logic.billingRemaining(s, s.billings[0]), 200);
  assert.strictEqual(Logic.partyBalance(s, 'supplier1'), -200);
  assert.strictEqual(party0, -200);
  s.transactions.push({ id: 'pay100', kind: 'payment', date: '2026-12-01',
    voucherNo: 'صرف-1', lines: [{ accountId: 'cash', method: 'كاش', amount: 100 }],
    allocations: [{ partyId: 'supplier1', projectId: 'p1', billingId: 'old-b', amount: 100 }],
    cancelled: false });
  assert.strictEqual(Logic.billingPaid(s, s.billings[0]), 900);
  assert.strictEqual(Logic.billingRemaining(s, s.billings[0]), 100);
  assert.strictEqual(Logic.partyBalance(s, 'supplier1'), -100);
});

test('v26 شيك مرتبط: الالتزامات وأقدر أصرف لا يعدان الفاتورة مرتين', () => {
  const s = baseState();
  s.billings.push({ id: 'inv1', kind: 'supplier_invoice', partyId: 'supplier1',
    projectId: 'p1', date: '2026-12-01', dueDate: '2026-12-20',
    gross: 100000, net: 100000, status: 'approved' });
  s.checks.push({ id: 'chk1', direction: 'out', partyId: 'supplier1', projectId: 'p1',
    billingId: 'inv1', accountId: 'bank', amount: 100000,
    issueDate: '2026-12-02', dueDate: '2026-12-20', status: 'pending' });
  const obs = Logic.obligations(s, '2026-12-10');
  assert.strictEqual(obs.reduce((sum, o) => sum + o.amount, 0), 100000);
  assert.strictEqual(Logic.canSpend(s, 30, '2026-12-10'), 50000);
  const report = DataTransfer.obligationsForReport(s, Logic, '2026-12-10');
  assert.strictEqual(report.total, 100000);
});

test('v26 تحقق: مراجع وهمية ومؤرشفة وتجاوز مستخلص وsourceRef', () => {
  const s = baseState();
  s.parties[1].archived = true;
  s.billings.push({ id: 'b1', kind: 'supplier_invoice', partyId: 'supplier1',
    projectId: 'p1', date: '2026-12-01', gross: 1000, net: 1000, status: 'approved' });
  const tx = { kind: 'payment', date: '2026-12-02', requirePartyProject: true,
    lines: [{ accountId: 'cash', method: 'كاش', amount: 1001 }],
    allocations: [{ partyId: 'supplier1', projectId: 'p1', billingId: 'b1', amount: 1001 }] };
  assert.match(Logic.validateVoucher(tx, s), /مؤرشف|أكبر|يتجاوز|الصافي/);
  tx.allocations[0].partyId = 'ghost';
  assert.match(Logic.validateVoucher(tx, s), /مش موجود|غير موجود/);
  const forged = { kind: 'payment', date: '2026-12-02',
    lines: [{ accountId: 'cash', method: 'كاش', amount: 10 }],
    allocations: [{ partyId: 'emp1', projectId: 'p1', amount: 10 }],
    sourceRef: { type: 'check', id: 'ghost-check' } };
  assert.match(Logic.validateVoucher(forged, s), /ترحيل|شيك|مش موجود/);
});

test('v26 صلاحيات منطق: فلترة حالة وأقسام بديلة', () => {
  const s = baseState();
  s.transactions.push({ id: 'owner1', kind: 'owner_out', date: '2026-12-01',
    lines: [{ accountId: 'cash', amount: 10 }], allocations: [] });
  s.auditLog.push({ id: 'a1', at: '2026-12-01', action: 'create', label: 'سر' });
  const permissions = Logic.defaultUserPermissions();
  for (const section of Object.keys(permissions))
    permissions[section] = { view: false, create: false, edit: false, delete: false,
      export: false, import: false, print: false, approve: false };
  permissions.vouchers = { view: true, create: true, edit: false, delete: false,
    export: false, import: false, print: false, approve: false };
  const user = { id: 'u1', name: 'مقيد', permissions };
  const filtered = Logic.filterStateForUser(s, user);
  assert.strictEqual(filtered.auditLog.length, 0);
  assert.ok(!filtered.transactions.some(t => t.kind === 'owner_out'));
  assert.ok(Logic.actionPermissions('saveVoucher', { tx: { kind: 'owner_out' } }, false)
    .some(([section]) => section === 'owner'));
  assert.deepStrictEqual(Logic.actionPermissions('runScheduledBackup', {}, false), { adminOnly: true });
  assert.ok(Logic.actionPermissions('archiveItem', { table: 'parties' }, true).length > 0);
});

test('v26 استيراد: مرفق يتيم يتنظف ومسار خطر يترفض', () => {
  const s = baseState();
  s.attachments = [{ id: 'att1', entityType: 'check', entityId: 'deleted-check',
    name: 'فاتورة.png', mime: 'image/png', size: 4,
    storedName: 'att1.png', dataBase64: 'aGVsbG8=' }];
  const ok = Logic.validateImportBackup({ app: 'construction-erp', version: 2, state: s });
  assert.strictEqual(ok.ok, true, JSON.stringify(ok.errors));
  assert.strictEqual(ok.state.attachments.length, 0);
  const bad = baseState();
  bad.checks.push({ id: 'chk1', direction: 'out', partyId: 'supplier1',
    projectId: 'p1', amount: 10, status: 'pending' });
  bad.attachments = [{ id: '../../pwn', entityType: 'check', entityId: 'chk1',
    name: 'x.png', mime: 'image/png', size: 4,
    storedName: '../../pwn.png', dataBase64: 'aGVsbG8=' }];
  assert.strictEqual(Logic.validateImportBackup(
    { app: 'construction-erp', version: 2, state: bad }).ok, false);
});

test('v26 حدود Excel: ملف وصفوف وخلايا قبل التحليل الكامل', async () => {
  await assert.rejects(() => DataTransfer.parseXlsx(new Uint8Array(11 * 1024 * 1024)),
    /حجم|كبير|الحد/);
  assert.match(DataTransfer.validateImportRows(
    Array.from({ length: 50001 }, () => ['x'])), /صف|الحد|كبير/);
  assert.match(DataTransfer.validateImportRows([['x'.repeat(40000)]]),
    /خلية|نص|الحد|كبير/);
});

test('v26 تكامل DB: سلفة ومستخلص وشيك ومرفق ونسخ واسترجاع مترابط', () => {
  const { dir, call, ok } = freshDb();
  let st = call('getState').state;
  const cash = st.accounts.find(a => a.type === 'cash') || st.accounts[0];
  const emp = st.parties.find(p => p.kind === 'employee') || st.parties[0];
  const supplier = st.parties.find(p => p.kind === 'supplier');
  const project = st.projects[0];
  const cash0 = Logic.accountBalance(st, cash.id);
  const paidBefore = Logic.projectSummary(st, project.id).paid;
  const openBefore = Logic.advanceSummary(st, emp.id).open;
  let r = ok('saveAdvance', { item: { id: 'v26-adv', partyId: emp.id,
    projectId: project.id, accountId: cash.id, paymentMethod: 'كاش',
    cashPosted: true, date: '2026-12-20', amount: 10000, settled: 0,
    purpose: 'عهدة v26' } });
  assert.strictEqual(Logic.accountBalance(r.state, cash.id), cash0 - 10000);
  r = ok('saveAdvance', { item: { id: 'v26-adv', partyId: emp.id,
    projectId: project.id, accountId: cash.id, paymentMethod: 'كاش',
    cashPosted: true, date: '2026-12-20', amount: 10000, settled: 6000,
    settlements: [
      { id: 'v26-set-exp', date: '2026-12-21', amount: 4000, type: 'expense',
        projectId: project.id, category: 'مواد' },
      { id: 'v26-set-ret', date: '2026-12-22', amount: 2000, type: 'cash_return',
        accountId: cash.id, category: 'رد نقدي' }
    ], purpose: 'عهدة v26' } });
  assert.strictEqual(Logic.accountBalance(r.state, cash.id), cash0 - 8000);
  assert.strictEqual(Logic.advanceSummary(r.state, emp.id).open - openBefore, 4000);

  ok('saveParty', { item: { id: 'v26-supplier', name: 'مورد v26', kind: 'supplier', openingBalance: 0 } });
  ok('saveProject', { item: { id: 'v26-project', name: 'مشروع v26', contractValue: 100000, status: 'active' } });
  r = ok('saveBilling', { item: { id: 'v26-inv', kind: 'supplier_invoice',
    partyId: 'v26-supplier', projectId: 'v26-project', date: '2026-12-20',
    dueDate: '2026-12-27', gross: 50000, net: 50000, status: 'approved' } });
  r = ok('saveCheck', { item: { id: 'v26-check', direction: 'out',
    partyId: 'v26-supplier', projectId: 'v26-project', billingId: 'v26-inv',
    accountId: cash.id, amount: 50000, checkNo: 'V26', date: '2026-12-20',
    dueDate: '2026-12-27', status: 'pending' } });
  const obs = Logic.obligations(r.state, '2026-12-20')
    .filter(o => o.billingId === 'v26-inv' || o.id === 'v26-check');
  assert.strictEqual(obs.reduce((sum, o) => sum + o.amount, 0), 50000);

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
  r = ok('addAttachment', { entityType: 'check', entityId: 'v26-check',
    name: 'شيك-v26.png', mime: 'image/png', size: 4, dataBase64: png });
  const attachmentId = r.attachmentId;
  r = ok('deleteMovement', { type: 'check', id: 'v26-check' });
  assert.ok(!r.state.checks.some(c => c.id === 'v26-check'));
  assert.ok(!r.state.attachments.some(a => a.id === attachmentId),
    'حذف الشيك ينظف مرفقه ولا يفسد النسخة');
  const exp = ok('exportBackup');
  const parsed = JSON.parse(exp.json);
  assert.strictEqual(Logic.validateImportBackup(parsed).ok, true);
  r = ok('importBackup', { json: exp.json });
  assert.ok(r.state.advances.some(a => a.id === 'v26-adv'));
  assert.ok(fs.existsSync(dir));
});

test('v26 تكامل DB: مستخدم مقيد لا يرى ولا يصدّر ولا يمرر مالك أو نسخ', () => {
  const { call, ok } = freshDb();
  const adminAccount = call('getState').state.accounts[0];
  ok('setupPasswords', { openPassword: 'admin123', wipePassword: 'wipe123' });
  const permissions = Logic.defaultUserPermissions();
  for (const section of Object.keys(permissions))
    permissions[section] = { view: false, create: false, edit: false, delete: false,
      export: false, import: false, print: false, approve: false };
  permissions.vouchers = { view: true, create: true, edit: false, delete: false,
    export: false, import: false, print: false, approve: false };
  ok('saveUser', { item: { id: 'restricted-v26', name: 'مقيد', username: 'restricted',
    active: true, permissions }, password: 'restricted123' });
  ok('logout');
  const login = ok('login', { userId: 'restricted-v26', password: 'restricted123' });
  assert.strictEqual(login.state.auditLog.length, 0);
  assert.ok(!login.state.transactions.some(t =>
    t.kind === 'owner_in' || t.kind === 'owner_out'));
  const account = adminAccount;
  for (const [action, data] of [
    ['recordExport', { section: 'vouchers', title: 'سندات' }],
    ['recordPrint', { section: 'vouchers', title: 'سند' }],
    ['runScheduledBackup', { force: true }],
    ['exportBackup', {}],
    ['saveVoucher', { tx: { kind: 'owner_out', date: '2026-12-20',
      lines: [{ accountId: account.id, method: 'كاش', amount: 10 }],
      allocations: [{ amount: 10 }] } }]
  ]) {
    const denied = call(action, data);
    assert.strictEqual(denied.ok, false, action + ' لازم يتمنع');
  }
});

test('v26 تكامل DB: سند ترحيل لا يعدل مباشرة وsourceRef لا يتزور', () => {
  const { call, ok } = freshDb();
  let st = call('getState').state;
  const cash = st.accounts.find(a => a.type === 'cash') || st.accounts[0];
  const supplier = st.parties.find(p => p.kind === 'supplier');
  const project = st.projects[0];
  ok('saveCheck', { item: { id: 'v26-post-check', direction: 'out',
    partyId: supplier.id, projectId: project.id, accountId: cash.id,
    amount: 7000, checkNo: 'P26', date: '2026-12-20',
    dueDate: '2026-12-20', status: 'pending' } });
  let r = ok('postCheck', { id: 'v26-post-check', accountId: cash.id, date: '2026-12-20' });
  const posted = r.state.transactions.find(t =>
    t.sourceRef && t.sourceRef.type === 'check' && t.sourceRef.id === 'v26-post-check');
  assert.ok(posted);
  const edited = JSON.parse(JSON.stringify(posted));
  edited.lines[0].amount = 1;
  edited.allocations[0].amount = 1;
  r = call('saveVoucher', { tx: edited });
  assert.strictEqual(r.ok, false, 'تعديل سند الترحيل مباشرة ممنوع');
  r = call('saveVoucher', { tx: { kind: 'payment', date: '2026-12-20',
    lines: [{ accountId: cash.id, method: 'كاش', amount: 10 }],
    allocations: [{ partyId: supplier.id, projectId: project.id, amount: 10 }],
    sourceRef: { type: 'check', id: 'ghost' } } });
  assert.strictEqual(r.ok, false, 'تزوير sourceRef ممنوع');
  r = ok('cancelVoucher', { id: posted.id, reason: 'إلغاء ترحيل' });
  const check = r.state.checks.find(c => c.id === 'v26-post-check');
  assert.notStrictEqual(check.status, 'cleared',
    'إلغاء سند الترحيل يرجع حالة الشيك');
});

test('v26 إقفال فترة: تعديل قديم أو نقل تاريخه ممنوع', () => {
  const { call, ok } = freshDb();
  let st = call('getState').state;
  const cash = st.accounts.find(a => a.type === 'cash') || st.accounts[0];
  const supplier = st.parties.find(p => p.kind === 'supplier');
  const project = st.projects[0];
  let r = ok('saveCheck', { item: { id: 'v26-old-check', direction: 'out',
    partyId: supplier.id, projectId: project.id, accountId: cash.id,
    amount: 1000, checkNo: 'OLD26', date: '2026-11-01',
    dueDate: '2026-11-10', status: 'pending' } });
  ok('closePeriod', { date: '2026-11-30' });
  r = call('saveCheck', { item: { id: 'v26-old-check', direction: 'out',
    partyId: supplier.id, projectId: project.id, accountId: cash.id,
    amount: 2000, checkNo: 'OLD26', date: '2026-12-20',
    dueDate: '2026-12-27', status: 'pending' } });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /مقفلة|إقفال|فترة/);
});

test('v26 واجهة: شريط علوي وقوائم ونسخ مبلغ وعدّادات وهوية ثابتة', () => {
  const app = read('src/renderer/app.js');
  const css = read('src/renderer/styles.css');
  assert.match(app, /26\.0\.4/);
  assert.match(app, /محاسب حامد الشناوي/);
  assert.match(app, /01113210087/);
  assert.match(app, /أحمد المنزلاوي/);
  assert.match(css, /topbar|top-bar|header/);
  assert.ok(/list-before-form|قائمة|إضافة/.test(app));
  assert.ok(/auto.*amount|نسخ.*المبلغ|sync.*amount|payment.*amount/i.test(app));
  assert.ok(/fmtCount|count.*toLocaleString|عدد/.test(app + read('src/shared/logic.js')));
});
