'use strict';
/* v26.0.4: إصلاحات تقرير مراجعة 26.0.3 المؤكدة بالتشغيل. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function baseState() {
  return {
    settings: { companyName: 'شركة الاختبار' },
    accounts: [{ id: 'cash', name: 'الخزينة', type: 'cash', openingBalance: 100000, active: true }],
    parties: [
      { id: 'supplier1', kind: 'supplier', name: 'مورد', code: 'SUP-0001', openingBalance: 0 },
      { id: 'contractor1', kind: 'contractor', name: 'مقاول', code: 'CON-0001', openingBalance: 0 }
    ],
    projects: [{ id: 'p1', name: 'مشروع', code: 'P-1001', contractValue: 1000000, status: 'active' }],
    transactions: [], checks: [], billings: [], budgets: [], advances: [],
    guarantees: [], recurring: [], labor: [], boqItems: [], changeOrders: [],
    retentionReleases: [], materials: [], stockMoves: [], purchaseRequests: [],
    quotations: [], purchaseOrders: [], goodsReceipts: [], attachments: [],
    auditLog: [], openingEntries: [], chartAccounts: [], manualEntries: [],
    cashCounts: [], journal: []
  };
}
function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v2604-'));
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

test('v26.0.4 مدفوع المستخلص لا يضيع عند التطبيع أو استرجاع نسخة', () => {
  const s = baseState();
  s.billings.push({ id: 'contractor-cert-3', kind: 'contractor_cert',
    partyId: 'contractor1', projectId: 'p1', number: 'مستخلص مقاول-3',
    date: '2026-11-20', dueDate: '2026-12-10', gross: 650000,
    retention: 32500, taxWithheld: 6500, vat: 0, net: 611000,
    paid: 505200, legacyPaidBaseline: 0, paidBaseline: 0,
    status: 'approved', description: 'أعمال خرسانات الدور الثالث' });
  const warnings = Logic.repairBillingPaidBaselines(s);
  assert.ok(warnings.length >= 1, 'لازم تحذير تصحيح واضح');
  assert.strictEqual(s.billings[0].legacyPaidBaseline, 505200);
  assert.strictEqual(s.billings[0].paidBaseline, 505200);
  assert.strictEqual(Logic.billingPaid(s, s.billings[0]), 505200);
  assert.strictEqual(Logic.billingRemaining(s, s.billings[0]), 105800);
  Logic.normalizeStateV26(s);
  assert.strictEqual(Logic.billingPaid(s, s.billings[0]), 505200,
    'التطبيع المتكرر لا يغيّر الرقم');

  const imported = Logic.validateImportBackup({
    app: 'construction-erp', version: 2,
    state: (() => { const x = baseState(); x.billings.push({
      id: 'b-import', kind: 'contractor_cert', partyId: 'contractor1',
      projectId: 'p1', date: '2026-11-20', gross: 650000, net: 611000,
      paid: 505200, legacyPaidBaseline: 0, paidBaseline: 0,
      status: 'approved' }); return x; })()
  });
  assert.strictEqual(imported.ok, true, JSON.stringify(imported.errors));
  assert.strictEqual(Logic.billingPaid(imported.state, imported.state.billings[0]), 505200);
  assert.ok((imported.warnings || []).some(w => /505|مدفوع|baseline|أساس/i.test(w)));
});

test('v26.0.4 حدود منطقية للمبالغ والنصوص وتأكيد التواريخ البعيدة', () => {
  assert.strictEqual(Logic.PASSWORD_MIN_LENGTH, 6);
  assert.ok(Logic.passwordPolicyError('1', 'باسورد الفتح'));
  assert.strictEqual(Logic.passwordPolicyError('123456', 'باسورد الفتح'), null);
  assert.ok(Logic.validateInputLimits({ tx: {
    amount: 1e15, description: 'سند ضخم' } }));
  assert.ok(Logic.validateInputLimits({ item: {
    description: 'x'.repeat(1024 * 1024) } }));
  const warnings = Logic.collectDateRangeWarnings(
    { tx: { date: '1900-01-01' }, item: { dueDate: '2099-01-01' } },
    '2026-12-21');
  assert.strictEqual(warnings.length, 2);

  const { call } = freshDb();
  const st = call('getState').state;
  const cash = st.accounts[0];
  const supplier = st.parties.find(p => p.kind === 'supplier');
  const project = st.projects[0];
  let r = call('saveVoucher', { tx: { kind: 'payment', date: '2026-12-21',
    description: 'مبلغ غير منطقي', confirmOverdraft: true,
    lines: [{ accountId: cash.id, method: 'كاش', amount: 1e15 }],
    allocations: [{ partyId: supplier.id, projectId: project.id, amount: 1e15 }] } });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /مبلغ|حد|كبير/);
  r = call('saveVoucher', { tx: { kind: 'payment', date: '1900-01-01',
    description: 'تاريخ بعيد', confirmOverdraft: true,
    lines: [{ accountId: cash.id, method: 'كاش', amount: 10 }],
    allocations: [{ partyId: supplier.id, projectId: project.id, amount: 10 }] } });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.requiresConfirmation, true);
  assert.strictEqual(r.confirmationType, 'farDates');
  r = call('saveVoucher', { confirmFarDates: true, tx: {
    kind: 'payment', date: '1900-01-01', description: 'تاريخ بعيد مؤكد',
    confirmOverdraft: true,
    lines: [{ accountId: cash.id, method: 'كاش', amount: 10 }],
    allocations: [{ partyId: supplier.id, projectId: project.id, amount: 10 }] } });
  assert.strictEqual(r.ok, true, r.error);
});

test('v26.0.4 باسوردات موحدة وتغيير المسح يطلب الحالي ومنع التطابق', () => {
  const { call, ok } = freshDb();
  assert.strictEqual(call('setupPasswords',
    { openPassword: '1', wipePassword: 'wipe123' }).ok, false);
  assert.strictEqual(call('setupPasswords',
    { openPassword: 'same123', wipePassword: 'same123' }).ok, false);
  ok('setupPasswords', { openPassword: 'open123', wipePassword: 'wipe123' });
  assert.strictEqual(call('changePasswords',
    { currentOpen: 'open123', newWipe: 'newWipe123' }).ok, false,
    'تغيير المسح من غير الحالي ممنوع');
  assert.strictEqual(call('changePasswords',
    { currentOpen: 'open123', currentWipe: 'غلط', newWipe: 'newWipe123' }).ok, false);
  assert.strictEqual(call('changePasswords',
    { currentOpen: 'open123', currentWipe: 'wipe123', newWipe: 'open123' }).ok, false,
    'المسح الجديد لا يساوي الفتح الحالي');
  ok('changePasswords',
    { currentOpen: 'open123', currentWipe: 'wipe123', newWipe: 'newWipe123' });
  assert.strictEqual(call('saveUser', {
    item: { id: 'u-short', name: 'قصير', username: 'short', active: true,
      permissions: Logic.defaultUserPermissions() }, password: '12345' }).ok, false);
  assert.strictEqual(call('exportEncryptedBackup', { password: '12345' }).ok, false);
  assert.strictEqual(call('exportEncryptedBackup', { password: '123456' }).ok, true);
});

test('v26.0.4 حماية الدخول: قفل مؤقت متصاعد وتسجيل ولا قفل نهائي', () => {
  const { call, ok } = freshDb();
  ok('setupPasswords', { openPassword: 'open123', wipePassword: 'wipe123' });
  ok('logout');
  let r;
  for (let i = 0; i < 5; i++) r = call('login', { userId: 'admin', password: 'غلط' });
  assert.strictEqual(r.ok, false);
  r = call('login', { userId: 'admin', password: 'open123' });
  assert.strictEqual(r.ok, false, 'حتى الصح ينتظر أثناء القفل المؤقت');
  assert.match(r.error, /انتظر|ثانية|محاولات|قفل/);
  assert.ok(Number(r.retryAfterSeconds || r.lockSeconds || 0) > 0 ||
    /[0-9]/.test(r.error));
});

test('v26.0.4 نسخ ذرية وتدوير يحمي المهم وفتح شهر واحد', () => {
  const { dir, call, ok } = freshDb();
  const backups = path.join(dir, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  fs.writeFileSync(path.join(backups,
    'backup-20200101-000000-pre-wipe.json'), '{}');
  for (let i = 0; i < 15; i++) {
    const stamp = '202601' + String(i + 1).padStart(2, '0') + '-000000';
    fs.writeFileSync(path.join(backups, 'backup-' + stamp + '-manual.json'), '{}');
  }
  const r = ok('manualBackup');
  assert.ok(fs.existsSync(r.backupPath));
  assert.ok(fs.existsSync(path.join(backups,
    'backup-20200101-000000-pre-wipe.json')),
    'تدوير العادية لا يحذف نسخة قبل المسح المهمة');
  assert.ok(!fs.readdirSync(backups).some(n => /\.tmp($|-)/.test(n)),
    'لا ملفات مؤقتة متبقية بعد كتابة ذرية ناجحة');
  assert.match(r.warning || '', /غير مشفرة/);

  ok('setupPasswords', { openPassword: 'open123', wipePassword: 'wipe123' });
  ok('closePeriod', { date: '2026-11-30', password: 'open123' });
  const opened = ok('openPeriod', { password: 'open123', months: 1 });
  assert.strictEqual(opened.state.settings.closedThrough, '2026-10-31');
});

test('v26.0.4 Electron وملصقات الإصدار والبناء', () => {
  const main = read('src/main/main.js');
  assert.match(main, /requestSingleInstanceLock/);
  assert.match(main, /second-instance/);
  assert.match(main, /setWindowOpenHandler/);
  assert.match(main, /will-navigate/);
  const build = read('BUILD-EXE.bat');
  assert.match(build, /package\.json/);
  assert.doesNotMatch(build, /26\.0\.0/);
  const steps = read('خطوات-بناء-الEXE.txt');
  assert.match(steps, /release/);
  assert.doesNotMatch(steps, /v4|فولدر اسمه dist/);
  assert.match(read('.gitignore'), /^release\/$/m);
  assert.strictEqual(JSON.parse(read('package.json')).version, '26.2.4');
  assert.match(read('src/renderer/app.js'), /APP_VERSION/);
  assert.match(read('src/renderer/app.js'), /currentWipe/);
  assert.match(read('src/renderer/app.js'), /farDates|confirmFarDates/);
});
