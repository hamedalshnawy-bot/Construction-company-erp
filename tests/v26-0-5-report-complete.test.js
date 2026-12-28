'use strict';
/* 26.0.5: إكمال بنود تقرير 26.0.3 وفحص ما لم يُفحص — سلوكيًا. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v2605-'));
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
function payment(st, amount, description) {
  const cash = st.accounts.find(a => a.type === 'cash') || st.accounts[0];
  const supplier = st.parties.find(p => p.kind === 'supplier');
  const project = st.projects[0];
  return { kind: 'payment', date: '2026-12-21', description,
    confirmOverdraft: true,
    lines: [{ accountId: cash.id, method: 'كاش', amount }],
    allocations: [{ partyId: supplier.id, projectId: project.id,
      amount, category: 'شاي وقهوة', nature: 'direct' }] };
}

test('26.0.5 نسخ تلقائية/مجدولة مشفرة افتراضيًا بباسورد فتح المدير واسترجاعها', () => {
  const { dir, call, ok } = freshDb();
  ok('setupPasswords', { openPassword: 'open123', wipePassword: 'wipe123' });
  let st = ok('getState').state;
  assert.strictEqual(st.settings.autoBackupEncrypted, true);
  assert.strictEqual(Logic.backupScheduleOf({}).encrypt, true);
  const manual = ok('manualBackup');
  assert.strictEqual(manual.encrypted, true);
  const manualJson = fs.readFileSync(manual.backupPath, 'utf8');
  assert.strictEqual(Logic.isEncryptedBackup(JSON.parse(manualJson)), true);
  assert.ok(!manualJson.includes(st.settings.companyName),
    'النص الصريح لا يظهر في النسخة المشفرة');

  const folder = path.join(dir, 'flash');
  ok('saveSettings', { settings: { backupSchedule:
    { mode: 'daily', folder, keep: 5 } } });
  const scheduled = ok('runScheduledBackup', { force: true });
  assert.strictEqual(scheduled.encrypted, true);
  assert.strictEqual(Logic.isEncryptedBackup(
    JSON.parse(fs.readFileSync(scheduled.backupPath, 'utf8'))), true);
  st = ok('getState').state;
  assert.ok(st.settings.lastExternalBackupAt, 'مجلد مختار = نسخة خارجية');
  assert.strictEqual(st.settings.lastExternalBackupEncrypted, true);
  assert.strictEqual(Logic.externalBackupStaleAlert(st.settings, '2026-12-21'), null);
  assert.ok(Logic.externalBackupStaleAlert(
    { lastExternalBackupAt: '2026-12-01' }, '2026-12-21'));
  assert.ok(Logic.externalBackupStaleAlert({}, '2026-12-21'));

  const before = st.transactions.length;
  ok('saveVoucher', { tx: payment(st, 777, 'بعد النسخة') });
  assert.strictEqual(ok('getState').state.transactions.length, before + 1);
  const restored = ok('importBackup',
    { json: manualJson, password: 'open123' });
  assert.strictEqual(restored.state.transactions.length, before,
    'استرجاع النسخة المشفرة بباسورد الفتح يعيد الحالة');
  assert.strictEqual(call('importBackup',
    { json: manualJson, password: 'wrong123' }).ok, false);
});

test('26.0.5 فحص سلامة عند الطلب يكشف اختلالًا دون إصلاح صامت', () => {
  const { ok } = freshDb();
  let r = ok('runIntegrityCheck');
  assert.strictEqual(r.integrity.ok, true, JSON.stringify(r.integrity.issues));
  assert.strictEqual(r.integrity.summary.trialDifference, 0);

  const s = JSON.parse(JSON.stringify(r.state));
  const billing = s.billings[0];
  billing.paid = Number(billing.paid || 0) + 12345;
  const bad = Logic.dataIntegrityCheck(s);
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.issues.some(i => i.type === 'billing_paid_mismatch'));
  assert.strictEqual(s.billings[0].paid, billing.paid,
    'الفحص لا يعدّل البيانات صامتًا');

  const tx = s.transactions.find(t => !t.cancelled);
  s.journal = (s.journal || []).filter(e => e.txId !== tx.id);
  const missing = Logic.dataIntegrityCheck(s);
  assert.ok(missing.issues.some(i => i.type === 'missing_saved_voucher_journal' ||
    i.type === 'unbalanced_voucher_journal'));
});

test('26.0.5 تعديل سند له أثر قبل/بعد وقيدين وسجل عربي واضح', () => {
  const { ok } = freshDb();
  let st = ok('getState').state;
  const created = ok('saveVoucher', { tx: payment(st, 500, 'شاي وقهوة') });
  st = created.state;
  const tx = st.transactions.find(t => t.description === 'شاي وقهوة');
  const edited = JSON.parse(JSON.stringify(tx));
  edited.description = 'شاي وقهوة ومياه';
  edited.lines[0].amount = 650;
  edited.allocations[0].amount = 650;
  edited.confirmOverdraft = true;
  const r = ok('saveVoucher', { tx: edited });
  const audit = r.state.auditLog.find(a =>
    a.entityId === tx.id && a.action === 'update');
  assert.ok(audit, 'سجل تعديل موجود');
  assert.strictEqual(audit.before.description, 'شاي وقهوة');
  assert.strictEqual(audit.after.description, 'شاي وقهوة ومياه');
  assert.match(audit.changeSummary, /500|650|البيان/);
  assert.ok(Logic.journalBalanced(audit.beforeJournal[0]));
  assert.ok(Logic.journalBalanced(audit.afterJournal[0]));
  assert.strictEqual(r.state.journal.filter(e =>
    e.txId === tx.id && e.type !== 'reversal').length, 1,
    'لا ازدواج قيد بعد التعديل');
});

test('26.0.5 إحياء مدفوع ملغي لا يحدث: دفع ثم إلغاء ثم تصدير/استرجاع', () => {
  const { ok } = freshDb();
  let st = ok('getState').state;
  const billing = st.billings.find(b => b.kind === 'contractor_cert') ||
    st.billings[0];
  const paidBefore = Logic.billingPaid(st, billing);
  const cash = st.accounts.find(a => a.type === 'cash') || st.accounts[0];
  const tx = { kind: billing.kind === 'client_cert' ? 'receipt' : 'payment',
    date: '2026-12-21', description: 'دفعة اختبار إلغاء',
    confirmOverdraft: true,
    lines: [{ accountId: cash.id, method: 'كاش', amount: 1000 }],
    allocations: [{ partyId: billing.partyId, projectId: billing.projectId,
      amount: 1000, billingId: billing.id, nature: 'account' }] };
  st = ok('saveVoucher', { tx }).state;
  const saved = st.transactions.find(t => t.description === tx.description);
  const afterPay = st.billings.find(b => b.id === billing.id);
  assert.strictEqual(afterPay.paid, paidBefore + 1000,
    'paid المخزن يتزامن في ويندوز بعد الدفع');
  st = ok('cancelVoucher', { id: saved.id, reason: 'اختبار' }).state;
  const afterCancel = st.billings.find(b => b.id === billing.id);
  assert.strictEqual(afterCancel.paid, paidBefore,
    'paid المخزن يرجع بعد الإلغاء');
  const exported = ok('exportBackup');
  const restored = ok('importBackup', { json: exported.json });
  const afterRestore = restored.state.billings.find(b => b.id === billing.id);
  assert.strictEqual(Logic.billingPaid(restored.state, afterRestore), paidBefore);
  assert.strictEqual(afterRestore.paid, paidBefore);
});

test('26.0.5 حالة جهاز النسخ لا تُصدّر ولا تُستورد', () => {
  const { dir, ok } = freshDb();
  const folder = path.join(dir, 'local-only');
  ok('saveSettings', { settings: { backupSchedule:
    { mode: 'weekly', folder, keep: 9, encrypt: true } } });
  const exported = ok('exportBackup');
  const parsed = JSON.parse(exported.json);
  assert.strictEqual(parsed.state.settings.backupSchedule, undefined);
  assert.strictEqual(parsed.state.settings.lastExternalBackupAt, undefined);
  parsed.state.settings.backupSchedule =
    { mode: 'daily', folder: 'Z:\\\\OtherDevice', keep: 1, encrypt: false };
  parsed.state.settings.lastExternalBackupAt = '2026-12-21T00:00:00Z';
  const restored = ok('importBackup', { json: JSON.stringify(parsed) });
  assert.strictEqual(restored.state.settings.backupSchedule.folder, folder);
  assert.strictEqual(restored.state.settings.backupSchedule.mode, 'weekly');
});

test('26.0.5 تحديث GitHub اختياري: مقارنة إصدارات واستخراج Setup', () => {
  assert.ok(Logic.compareVersions('26.0.10', '26.0.5') > 0);
  assert.strictEqual(Logic.compareVersions('v26.0.5', '26.0.5'), 0);
  const info = Logic.updateInfoFromRelease({
    tag_name: 'v26.0.6', html_url: 'https://example.test/release',
    published_at: '2026-12-22T00:00:00Z',
    assets: [{ name: 'notes.txt', browser_download_url: 'https://example.test/n' },
      { name: 'construction-erp-setup-v26.0.6.exe',
        browser_download_url: 'https://example.test/setup.exe' }]
  }, '26.0.5');
  assert.strictEqual(info.updateAvailable, true);
  assert.strictEqual(info.assetName, 'construction-erp-setup-v26.0.6.exe');
  assert.match(read('src/main/main.js'), /checkForUpdates/);
  assert.match(read('src/browser/browser-api.js'), /checkForUpdates/);
  assert.doesNotMatch(read('src/renderer/app.js'),
    /checkDataIntegrity\(false\); checkForUpdates/);
});

test('26.0.5 ضرائب افتراضية موثقة وقابلة للتعديل ومثبت عربي', () => {
  assert.deepStrictEqual(Logic.DEFAULT_TAX_RATES,
    { vat: 14, schedule: 8, withholding: 1 });
  assert.match(Logic.TAX_RATES_NOTE, /قابلة للتعديل|مسؤولية المحاسب/);
  assert.match(read('src/renderer/app.js'), /مسؤولية المحاسب/);
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.version, '26.2.4');
  assert.deepStrictEqual(pkg.build.nsis.installerLanguages, ['ar_SA', 'en_US']);
  assert.strictEqual(pkg.build.nsis.language, '1025');
  assert.strictEqual(pkg.build.nsis.unicode, true);
});

test('26.0.5 مطابقة منطق حرج بين سطح المكتب والمتصفح', () => {
  const db = read('src/main/db.js');
  const browser = read('src/browser/browser-api.js');
  for (const token of ['runIntegrityCheck', 'checkForUpdates',
    'sessionBackupPassword', 'lastExternalBackupAt',
    'syncBillingPaidFields', 'voucherChangeSummary',
    'حالة جهاز محلي']) {
    assert.ok(db.includes(token), 'desktop: ' + token);
    assert.ok(browser.includes(token), 'browser: ' + token);
  }
  assert.match(db, /PRAGMA quick_check/);
  assert.match(db, /PRAGMA synchronous = FULL/);
});

test('26.0.5 حمل 10000 سند: بحث وميزان وسلامة ولوحة مؤشرات', () => {
  const { ok } = freshDb();
  const st = ok('getState').state;
  const cash = st.accounts.find(a => a.type === 'cash') || st.accounts[0];
  const supplier = st.parties.find(p => p.kind === 'supplier');
  const project = st.projects[0];
  st.transactions = []; st.journal = []; st.auditLog = []; st.billings = [];
  for (let i = 0; i < 10000; i++) {
    const tx = { id: 'load-' + i, kind: 'payment',
      voucherNo: 'صرف-' + String(i + 1).padStart(5, '0'),
      date: '2026-12-' + String(i % 28 + 1).padStart(2, '0'),
      description: 'حمل اختبار ' + (i % 100), cancelled: false,
      lines: [{ accountId: cash.id, method: 'كاش', amount: 100 }],
      allocations: [{ partyId: supplier.id, projectId: project.id,
        amount: 100, category: 'مواد بناء', nature: 'direct' }] };
    st.transactions.push(tx);
    const entry = Logic.buildJournal(st, tx);
    entry.id = 'j-' + i; entry.txId = tx.id; st.journal.push(entry);
  }
  const started = Date.now();
  assert.ok(Logic.voucherList(st, { q: 'حمل اختبار 99' }).rows.length > 0);
  const journal = Logic.accountantJournal(st);
  assert.strictEqual(Logic.trialBalance(journal)
    .reduce((sum, r) => sum + Math.round(r.balance * 100), 0), 0);
  assert.strictEqual(Logic.dataIntegrityCheck(st).ok, true);
  assert.ok(Logic.dashboardSummary(st, '2026-12-21'));
  assert.ok(Date.now() - started < 5000,
    'عمليات 10000 سند لازم تفضل تفاعلية');
});
