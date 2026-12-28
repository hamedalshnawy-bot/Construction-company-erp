'use strict';
/* اختبارات المرحلة 3 (v13): مرفقات + تدقيق + إقفال فترة + قيد
 * عكسي + نسخ مجدول/مشفر + قيود افتتاحية + فصل عملات.
 * منطق نقي + تكامل قاعدة بيانات Electron (db.js) على مجلد مؤقت. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');

function baseState() {
  return {
    settings: {},
    accounts: [
      { id: 'cash', name: 'خزينة', type: 'cash', currency: 'EGP', openingBalance: 100000, active: true },
      { id: 'usd', name: 'بنك دولار', type: 'bank', currency: 'USD', openingBalance: 1000, active: true },
      { id: 'old', name: 'حساب قديم', type: 'cash', currency: 'جنيه مصري', openingBalance: 5000, active: true }
    ],
    parties: [{ id: 'c1', name: 'عميل', kind: 'client', openingBalance: 0 }],
    projects: [{ id: 'p1', name: 'مشروع', clientId: 'c1', contractValue: 1000000 }],
    transactions: [], checks: [], billings: [], budgets: [], advances: [],
    guarantees: [], recurring: [], labor: [], cashCounts: [],
    boqItems: [], changeOrders: [], retentionReleases: [],
    attachments: [], auditLog: [], openingEntries: [], journal: []
  };
}

/* ---------- فصل العملات ---------- */
test('v13 عملات: إجمالي الجنيه ما يخلطش الدولار والأرصدة منفصلة', () => {
  const s = baseState();
  assert.strictEqual(Logic.currencyCodeOf(s.accounts[2]), 'EGP'); // قديم بالعربي
  assert.strictEqual(Logic.totalLiquidity(s), 105000); // جنيه بس
  const by = Logic.liquidityByCurrency(s);
  assert.strictEqual(by.find(r => r.code === 'EGP').total, 105000);
  assert.strictEqual(by.find(r => r.code === 'USD').total, 1000);
  const conv = Logic.convertedLiquidity(s, { USD: 48.5 });
  assert.strictEqual(conv.totalEgp, 105000 + 48500);
  assert.deepStrictEqual(Logic.convertedLiquidity(s, {}).missingRates, ['USD']);
});

test('v13 عملات: سند من حساب دولار بسعر يدوي وقيد بالجنيه متوازن', () => {
  const s = baseState();
  const tx = { id: 't1', date: '2026-12-01', kind: 'payment',
    lines: [{ accountId: 'usd', amount: 100, fxRate: 48.5 }],
    allocations: [{ partyId: 'c1', amount: 4850 }] };
  assert.strictEqual(Logic.validateVoucher(tx, s), null);
  const entry = Logic.buildJournal(s, tx);
  assert.ok(Logic.journalBalanced(entry));
  assert.strictEqual(entry.lines.find(l => l.code === '1020').credit, 4850);
  // من غير سعر تحويل يترفض برسالة واضحة
  const bad = JSON.parse(JSON.stringify(tx));
  delete bad.lines[0].fxRate;
  assert.match(Logic.validateVoucher(bad, s), /سعر التحويل اليدوي/);
});

test('v13 عملات: تحويل دولار لجنيه بسعر يدوي وفروق عملة في القيد', () => {
  const s = baseState();
  const tx = { id: 't2', date: '2026-12-02', kind: 'transfer', fee: 10, fxRate: 48.5,
    lines: [
      { accountId: 'usd', amount: 110, dir: 'out', fxRate: 48 },
      { accountId: 'cash', amount: 4850, dir: 'in' }
    ], allocations: [] };
  assert.strictEqual(Logic.validateVoucher(tx, s), null);
  const entry = Logic.buildJournal(s, tx);
  assert.ok(Logic.journalBalanced(entry));
  // خارج 110×48=5280، داخل 4850، رسوم 10×48=480، فرق ربح 50
  assert.strictEqual(entry.lines.find(l => l.code === '4030').credit, 50);
  assert.strictEqual(entry.lines.find(l => l.code === '5030').debit, 480);
  const bad = JSON.parse(JSON.stringify(tx));
  bad.lines[1].amount = 4000;
  assert.match(Logic.validateVoucher(bad, s), /سعر التحويل/);
  const noRate = JSON.parse(JSON.stringify(tx));
  delete noRate.fxRate;
  assert.match(Logic.validateVoucher(noRate, s), /سعر تحويل يدوي/);
});

/* ---------- إقفال الفترة ---------- */
test('v13 إقفال فترة: تاريخ داخل المقفل مرفوض برسالة بسيطة', () => {
  const s = baseState();
  s.settings.closedThrough = '2026-11-30';
  assert.strictEqual(Logic.isDateClosed(s, '2026-11-30'), true);
  assert.strictEqual(Logic.isDateClosed(s, '2026-12-01'), false);
  const err = Logic.periodCloseError(s, '2026-11-15', 'تسجيل سند');
  assert.match(err, /مقفلة محاسبيًا/);
  assert.match(err, /وضع المحاسب/);
  assert.strictEqual(Logic.periodCloseError(s, '2026-12-05', 'تسجيل سند'), null);
  assert.strictEqual(Logic.periodCloseError(baseState(), '2020-01-01'), null);
});

/* ---------- قيد عكسي + افتتاحي ---------- */
test('v13 قيد عكسي: يعكس المدين والدائن والميزان يفضل متوازن', () => {
  const s = baseState();
  const tx = { id: 't1', voucherNo: 'قبض-0001', date: '2026-12-01', kind: 'receipt',
    lines: [{ accountId: 'cash', amount: 7000 }],
    allocations: [{ partyId: 'c1', amount: 7000 }] };
  const original = Logic.buildJournal(s, tx);
  original.id = 'j1'; original.txId = 't1';
  const reversal = Logic.buildReversalEntry(original,
    { date: '2026-12-10', reason: 'غلطة', actor: 'حامد' });
  assert.strictEqual(reversal.type, 'reversal');
  assert.strictEqual(reversal.date, '2026-12-10');
  assert.match(reversal.description, /سبب الإلغاء: غلطة/);
  assert.ok(Logic.journalBalanced(reversal));
  const trial = Logic.trialBalance([original, reversal]);
  trial.forEach(r => assert.strictEqual(r.balance, 0));
});

test('v13 قيد افتتاحي: متوازن إجباريًا ويدخل الميزان وكشف الحساب', () => {
  const s = baseState();
  const entry = { id: 'o1', date: '2026-01-01', description: 'أول مدة',
    lines: [{ code: '1010', debit: 50000, credit: 0 },
            { code: '1110', debit: 20000, credit: 0 },
            { code: '3010', debit: 0, credit: 70000 }] };
  assert.strictEqual(Logic.validateOpeningEntry(entry), null);
  const bad = JSON.parse(JSON.stringify(entry));
  bad.lines[2].credit = 69000;
  assert.match(Logic.validateOpeningEntry(bad), /مش متوازن/);
  const badCode = JSON.parse(JSON.stringify(entry));
  badCode.lines[0].code = '9999';
  assert.match(Logic.validateOpeningEntry(badCode), /دليل الحسابات/);
  s.openingEntries = [entry];
  const trial = Logic.trialBalance(Logic.accountantJournal(s));
  assert.strictEqual(trial.find(r => r.code === '1010').balance, 50000);
  const ledger = Logic.accountLedger(s, '3010');
  assert.strictEqual(ledger.balance, -70000);
  assert.strictEqual(ledger.rows[0].type, 'opening');
});

/* ---------- مرفقات وتدقيق ---------- */
test('v13 مرفقات: نوع وحجم محدودين وربط بالسجل', () => {
  assert.strictEqual(Logic.validateAttachmentMeta(
    { name: 'عقد.pdf', mime: 'application/pdf', size: 1024 }), null);
  assert.match(Logic.validateAttachmentMeta(
    { name: 'ملف.exe', mime: 'application/x-msdownload', size: 10 }), /مش مدعوم/);
  assert.match(Logic.validateAttachmentMeta(
    { name: 'كبير.png', mime: 'image/png', size: 11 * 1024 * 1024 }), /الحد المسموح/);
  assert.match(Logic.validateAttachmentMeta(
    { name: 'صورة.png', mime: 'image/png', size: 2 * 1024 * 1024 },
    Logic.ATTACHMENT_MAX_BYTES_BROWSER), /الحد المسموح/);
  const s = baseState();
  s.attachments = [
    { id: 'a1', entityType: 'project', entityId: 'p1', name: 'أ.png' },
    { id: 'a2', entityType: 'billing', entityId: 'p1', name: 'ب.png' }
  ];
  assert.strictEqual(Logic.attachmentsFor(s, 'project', 'p1').length, 1);
});

test('v13 سجل تدقيق: فلترة بالتاريخ والنوع والبحث', () => {
  const log = [
    Logic.makeAuditEntry({ id: '1', at: '2026-12-01T10:00:00Z', actor: 'حامد',
      action: 'create', entityType: 'transaction', label: 'سند قبض-0001' }),
    Logic.makeAuditEntry({ id: '2', at: '2026-12-05T10:00:00Z', actor: 'المحاسب',
      action: 'cancel', entityType: 'transaction', label: 'سند قبض-0001',
      details: 'سبب الإلغاء: غلطة' }),
    Logic.makeAuditEntry({ id: '3', at: '2026-11-01T10:00:00Z', actor: 'حامد',
      action: 'period_close', entityType: 'period', label: 'إقفال الفترة' })
  ];
  assert.strictEqual(Logic.filterAuditLog(log, {}).length, 3);
  assert.strictEqual(Logic.filterAuditLog(log, { action: 'cancel' }).length, 1);
  assert.strictEqual(Logic.filterAuditLog(log,
    { from: '2026-12-01', to: '2026-12-31' }).length, 2);
  assert.strictEqual(Logic.filterAuditLog(log, { q: 'غلطة' }).length, 1);
  assert.strictEqual(Logic.filterAuditLog(log, {})[0].id, '2'); // الأحدث أول
});

/* ---------- نسخ مجدول/مشفر (منطق) ---------- */
test('v13 نسخ مجدول: استحقاق يومي/أسبوعي وتنبيه القدم', () => {
  assert.strictEqual(Logic.scheduledBackupDue(
    { backupSchedule: { mode: 'off' } }, '2026-12-18'), false);
  assert.strictEqual(Logic.scheduledBackupDue(
    { backupSchedule: { mode: 'daily' }, lastScheduledBackupAt: '2026-12-17T09:00:00Z' },
    '2026-12-18'), true);
  assert.strictEqual(Logic.scheduledBackupDue(
    { backupSchedule: { mode: 'daily' }, lastScheduledBackupAt: '2026-12-18T09:00:00Z' },
    '2026-12-18'), false);
  assert.strictEqual(Logic.scheduledBackupDue(
    { backupSchedule: { mode: 'weekly' }, lastScheduledBackupAt: '2026-12-10' },
    '2026-12-18'), true);
  /* نسخة أمان داخلية اليوم لا تؤخر أول نسخة مجدولة خارجية */
  assert.strictEqual(Logic.scheduledBackupDue(
    { backupSchedule: { mode: 'daily' }, lastBackupAt: '2026-12-18T09:00:00Z' },
    '2026-12-18'), true);
  assert.ok(Logic.backupStaleAlert(
    { backupSchedule: { mode: 'daily' }, lastBackupAt: '2026-12-01' }, '2026-12-18'));
  assert.strictEqual(Logic.backupStaleAlert(
    { backupSchedule: { mode: 'off' }, lastBackupAt: '2026-12-17' }, '2026-12-18'), null);
  assert.ok(Logic.backupStaleAlert(
    { backupSchedule: { mode: 'weekly' } }, '2026-12-18').never);
});

test('v13 توافق استيراد: جداول v13 اختيارية والغلط مرفوض', () => {
  const s = baseState();
  s.attachments = [{ id: 'a1', entityType: 'project', entityId: 'p1',
    name: 'عقد.pdf', mime: 'application/pdf', size: 100, dataBase64: 'aGVsbG8=' }];
  s.auditLog = [Logic.makeAuditEntry({ id: 'au1', action: 'create',
    entityType: 'project', label: 'مشروع' })];
  s.openingEntries = [{ id: 'o1', date: '2026-01-01',
    lines: [{ code: '1010', debit: 100, credit: 0 },
            { code: '3010', debit: 0, credit: 100 }] }];
  s.settings = { closedThrough: '2026-11-30' };
  const backup = { app: 'construction-erp', version: 2, state: s };
  assert.strictEqual(Logic.validateImportBackup(backup).ok, true);
  const broken = JSON.parse(JSON.stringify(backup));
  broken.state.attachments[0].entityId = 'مش-موجود';
  const brokenResult = Logic.validateImportBackup(broken);
  assert.strictEqual(brokenResult.ok, true, 'المرفق اليتيم يتنظف ولا يفسد النسخة');
  assert.strictEqual(brokenResult.state.attachments.length, 0);
  const unbalanced = JSON.parse(JSON.stringify(backup));
  unbalanced.state.openingEntries[0].lines[1].credit = 50;
  assert.strictEqual(Logic.validateImportBackup(unbalanced).ok, false);
  // نسخة v12 بلا الجداول الجديدة تستورد عادي
  const v12 = baseState();
  delete v12.attachments; delete v12.auditLog; delete v12.openingEntries;
  assert.strictEqual(Logic.validateImportBackup(
    { app: 'construction-erp', version: 2, state: v12 }).ok, true);
});

/* ---------- تكامل قاعدة بيانات Electron ---------- */
function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v13-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  return { db, dir, call };
}

test('v13 تكامل: إلغاء سند بقيد عكسي وتدقيق وميزان متوازن', () => {
  const { call } = freshDb();
  let st = call('getState').state;
  assert.strictEqual(st.auditLog.length, 0); // التجريبي ما يلوثش التدقيق
  call('saveSettings', { settings: { actorName: 'حامد' } });
  const cash = st.accounts[0];
  const client = st.parties.find(p => p.kind === 'client');
  let r = call('saveVoucher', { tx: { date: '2026-12-18', kind: 'receipt',
    description: 'قبض اختبار', lines: [{ accountId: cash.id, amount: 3000 }],
    allocations: [{ partyId: client.id, amount: 3000 }] } });
  assert.strictEqual(r.ok, true, r.error);
  const tx = r.state.transactions.find(t => t.description === 'قبض اختبار');
  r = call('cancelVoucher', { id: tx.id, reason: 'اتسجل مرتين' });
  assert.strictEqual(r.ok, true, r.error);
  st = r.state;
  const entries = st.journal.filter(e => e.txId === tx.id);
  assert.strictEqual(entries.length, 2); // الأصلي + العكسي
  assert.ok(entries.some(e => e.type === 'reversal' &&
    /اتسجل مرتين/.test(e.description)));
  const cancelled = st.transactions.find(t => t.id === tx.id);
  assert.strictEqual(cancelled.cancelled, true);
  assert.strictEqual(cancelled.cancelledBy, 'حامد');
  const trial = Logic.trialBalance(Logic.accountantJournal(st));
  assert.strictEqual(trial.reduce((s2, x) => s2 + x.debit, 0),
    trial.reduce((s2, x) => s2 + x.credit, 0));
  assert.ok(st.auditLog.some(a => a.action === 'cancel' && a.actor === 'حامد'));
  // الملغي ما يتعدلش
  r = call('saveVoucher', { tx: Object.assign({}, cancelled, { cancelled: false }) });
  assert.strictEqual(r.ok, false);
});

test('v13 تكامل: إقفال فترة يمنع ويفتح بباسورد ويتسجل تدقيق', () => {
  const { call } = freshDb();
  call('setupPasswords', { openPassword: 'open1234', wipePassword: 'wipe1234' });
  let r = call('closePeriod', { date: '2026-11-30', password: 'غلط' });
  assert.strictEqual(r.ok, false);
  r = call('closePeriod', { date: '2026-11-30', password: 'open1234' });
  assert.strictEqual(r.ok, true, r.error);
  const st = r.state;
  const cash = st.accounts[0];
  const client = st.parties.find(p => p.kind === 'client');
  r = call('saveVoucher', { tx: { date: '2026-11-10', kind: 'receipt',
    lines: [{ accountId: cash.id, amount: 100 }],
    allocations: [{ partyId: client.id, amount: 100 }] } });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /مقفلة محاسبيًا/);
  r = call('saveBilling', { item: { kind: 'client_cert', partyId: client.id,
    number: 'م-قديم', date: '2026-11-05', gross: 1000, net: 1000 } });
  assert.strictEqual(r.ok, false);
  r = call('openPeriod', { password: 'open1234' });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.state.auditLog.some(a => a.action === 'period_close'));
  assert.ok(r.state.auditLog.some(a => a.action === 'period_open'));
});

test('v13 تكامل: مرفق على قرص + نسخة تشمله واستيراد يرجعه', () => {
  const { call, dir } = freshDb();
  const st = call('getState').state;
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);
  let r = call('addAttachment', { entityType: 'project',
    entityId: st.projects[0].id, name: 'مخطط.png', mime: 'image/png',
    size: png.length, dataBase64: png.toString('base64') });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(fs.readdirSync(path.join(dir, 'attachments')).length, 1);
  // الحالة للواجهة من غير بيانات الملف
  assert.strictEqual(r.state.attachments[0].dataBase64, undefined);
  r = call('openAttachment', { id: r.attachmentId });
  assert.strictEqual(r.dataBase64, png.toString('base64'));
  r = call('addAttachment', { entityType: 'project',
    entityId: st.projects[0].id, name: 'شرير.exe',
    mime: 'application/x-msdownload', size: 3, dataBase64: 'AAAA' });
  assert.strictEqual(r.ok, false);
  // النسخة تشمل الملف، والاستيراد يرجعه على القرص
  const exported = call('exportBackup').json;
  assert.ok(exported.includes(png.toString('base64')));
  const attId = JSON.parse(exported).state.attachments[0].id;
  r = call('deleteAttachment', { id: attId });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(fs.readdirSync(path.join(dir, 'attachments')).length, 0);
  r = call('importBackup', { json: exported });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(fs.readdirSync(path.join(dir, 'attachments')).length, 1);
  assert.ok(r.state.auditLog.some(a => a.action === 'import'));
});

test('v13 تكامل: نسخة مشفرة حقيقية وباسورد غلط مرفوض وجدولة', async () => {
  const { call, dir } = freshDb();
  let r = call('exportEncryptedBackup', { password: 'سر-قوي-123' });
  assert.strictEqual(r.ok, true, r.error);
  const parsed = JSON.parse(r.json);
  assert.strictEqual(parsed.encrypted, true);
  assert.strictEqual(parsed.cipher, 'AES-256-GCM');
  assert.ok(!r.json.includes('عمارة التجمع')); // المحتوى مش باين
  r = call('importBackup', { json: r.json, password: 'غلط' });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /باسورد النسخة المشفرة غلط/);
  const encJson = call('exportEncryptedBackup', { password: 'سر-قوي-123' }).json;
  r = call('importBackup', { json: encJson, password: 'سر-قوي-123' });
  assert.strictEqual(r.ok, true, r.error);
  // توافق المتصفح: فك تشفير نسخة الويندوز بـ WebCrypto زي browser-api
  const p2 = JSON.parse(encJson);
  const b64 = (x) => Uint8Array.from(Buffer.from(x, 'base64'));
  const base = await crypto.subtle.importKey('raw',
    new TextEncoder().encode('سر-قوي-123'), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(p2.salt), iterations: 210000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64(p2.iv) }, key, b64(p2.data));
  assert.strictEqual(JSON.parse(new TextDecoder().decode(plain)).app,
    'construction-erp');
  // جدولة في مجلد مختار
  const schedDir = path.join(dir, 'my-backups');
  call('setupPasswords', { openPassword: 'admin123', wipePassword: 'wipe123' });
  call('saveSettings', { settings: { backupSchedule: { mode: 'daily', folder: schedDir } } });
  r = call('runScheduledBackup', { force: true });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(fs.existsSync(r.backupPath));
  assert.ok(r.state.settings.lastBackupAt);
  assert.ok(r.state.auditLog.some(a => a.action === 'backup'));
});

test('v13 تكامل: قيد افتتاحي وحساب دولار وترحيل يتدققوا', () => {
  const { call } = freshDb();
  let r = call('saveOpeningEntry', { item: { date: '2026-01-01',
    description: 'أول مدة', lines: [{ code: '1010', debit: 9000, credit: 0 },
    { code: '3010', debit: 0, credit: 8000 }] } });
  assert.strictEqual(r.ok, false); // مش متوازن
  r = call('saveOpeningEntry', { item: { date: '2026-01-01',
    description: 'أول مدة', lines: [{ code: '1010', debit: 9000, credit: 0 },
    { code: '3010', debit: 0, credit: 9000 }] } });
  assert.strictEqual(r.ok, true, r.error);
  r = call('saveAccount', { item: { name: 'بنك دولار', type: 'bank',
    currency: 'USD', openingBalance: 2000, active: true } });
  assert.strictEqual(r.ok, true, r.error);
  const usd = r.state.accounts.find(a => a.name === 'بنك دولار');
  const cash = r.state.accounts.find(a => a.currency === 'EGP');
  const egpBefore = Logic.totalLiquidity(r.state);
  r = call('saveTransfer', { tx: { date: '2026-12-18', kind: 'transfer',
    fee: 0, fxRate: 48.5,
    lines: [{ accountId: usd.id, amount: 100, dir: 'out', fxRate: 48.5 },
            { accountId: cash.id, amount: 4850, dir: 'in' }],
    allocations: [] } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(Logic.accountBalance(r.state, usd.id), 1900);
  assert.strictEqual(Logic.totalLiquidity(r.state), egpBefore + 4850);
  assert.ok(r.state.auditLog.some(a => a.action === 'opening_save'));
  assert.ok(r.state.auditLog.some(a => a.entityType === 'account'));
});

test('v13 تعديل مشروع: قيمة عقد صفر ثم يدوية تحدث الربح، والمقايسة تغذي القيمة', () => {
  const s = baseState();
  s.projects = [{ id: 'ain', name: 'عين شمس', clientId: 'c1', contractValue: 0 }];
  s.budgets = [{ id: 'b1', projectId: 'ain', category: 'مواد', planned: 1700000 }];
  let sum = Logic.projectSummary(s, 'ain');
  assert.strictEqual(sum.contractValue, 0);
  assert.strictEqual(sum.expectedProfit, -1700000); // شكوى حامد بالظبط
  // تعديل قيمة العقد يدويًا (مفيش مقايسة) -> الربح والمتبقي فورًا
  s.projects[0].contractValue = 5000000;
  sum = Logic.projectSummary(s, 'ain');
  assert.strictEqual(sum.contractValue, 5000000);
  assert.strictEqual(sum.expectedProfit, 3300000);
  assert.strictEqual(sum.remaining, 5000000);
  // لو فيه مقايسة: إجماليها + أوامر التغيير المعتمدة يغذي قيمة العقد
  // والقيمة اليدوية ما تكسرش التزامن
  s.boqItems = [{ id: 'q1', projectId: 'ain', description: 'خرسانة',
    unit: 'م3', quantity: 1000, unitPrice: 3000 }];
  s.changeOrders = [{ id: 'co1', projectId: 'ain', status: 'approved',
    approvedBy: 'العميل', lines: [{ description: 'زيادة', unit: 'م3',
      deltaQty: 100, unitPrice: 3000 }] }];
  sum = Logic.projectSummary(s, 'ain');
  assert.strictEqual(sum.contractValue, 3300000);
  assert.strictEqual(sum.expectedProfit, 1600000);
});

/* ---------- ترابط الأرقام: مصدر واحد لكل رقم (طلب حامد) ----------
 * سيناريو متكامل واحد: مستخلص عميل + احتجاز، قبض، فاتورة مورد،
 * مستخلص مقاول باطن + احتجاز، عهدة موظف وتسوية جزئية، شيك مرحّل،
 * يومية عمال مرحّلة، مصروف متكرر مرحّل، وشيك لسه ما استحقش.
 * كل رقم لازم يطلع نفسه في: الكروت الرئيسية، الخزينة/البنوك،
 * كشف المشروع، كشف الجهة، كشف الموظف/العهدة، التنبيهات،
 * تقارير الداخل/الخارج، وميزان المراجعة. */
test('ترابط: سيناريو متكامل — كل الأرقام مسمّعة من بعضها', () => {
  const { call } = freshDb();
  const D = '2027-03-'; // شهر معزول عن البيانات التجريبية
  let st = call('getState').state;
  const liq0 = Logic.totalLiquidity(st);

  const mk = (action, item) => {
    const r = call(action, { item });
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r.state;
  };
  st = mk('saveAccount', { id: 'lk-cash', name: 'خزينة الترابط', type: 'cash',
    currency: 'EGP', openingBalance: 100000, active: true });
  st = mk('saveAccount', { id: 'lk-bank', name: 'بنك الترابط', type: 'bank',
    currency: 'EGP', openingBalance: 50000, active: true });
  st = mk('saveParty', { id: 'lk-client', name: 'عميل الترابط', kind: 'client', openingBalance: 0 });
  st = mk('saveParty', { id: 'lk-sup', name: 'مورد الترابط', kind: 'supplier', openingBalance: 0 });
  st = mk('saveParty', { id: 'lk-con', name: 'مقاول الترابط', kind: 'contractor', openingBalance: 0 });
  st = mk('saveParty', { id: 'lk-emp', name: 'مهندس الترابط', kind: 'employee', openingBalance: 0 });
  st = mk('saveProject', { id: 'lk-proj', name: 'عين شمس', clientId: 'lk-client',
    contractValue: 5000000, status: 'active' });
  st = mk('saveBudget', { id: 'lk-bud', projectId: 'lk-proj', category: 'تنفيذ', planned: 1700000 });

  // مستخلص عميل 1,000,000 احتجاز 50,000 صافي 950,000 — وقبض 600,000
  st = mk('saveBilling', { id: 'lk-b1', kind: 'client_cert', partyId: 'lk-client',
    projectId: 'lk-proj', date: D + '01', dueDate: D + '10', gross: 1000000,
    retention: 50000, net: 950000, status: 'approved' });
  let r = call('saveVoucher', { tx: { date: D + '05', kind: 'receipt',
    description: 'قبض من العميل', lines: [{ accountId: 'lk-cash', amount: 600000 }],
    allocations: [{ partyId: 'lk-client', projectId: 'lk-proj', billingId: 'lk-b1', amount: 600000 }] } });
  assert.strictEqual(r.ok, true, r.error); st = r.state;

  // فاتورة مورد 250,000 — وصرف 200,000 من البنك
  st = mk('saveBilling', { id: 'lk-b2', kind: 'supplier_invoice', partyId: 'lk-sup',
    projectId: 'lk-proj', date: D + '02', dueDate: D + '22', gross: 250000, net: 250000, status: 'approved' });
  r = call('saveVoucher', { tx: { confirmOverdraft: true, date: D + '06', kind: 'payment', category: 'خامات',
    description: 'صرف للمورد', lines: [{ accountId: 'lk-bank', amount: 200000 }],
    allocations: [{ partyId: 'lk-sup', projectId: 'lk-proj', billingId: 'lk-b2', amount: 200000 }] } });
  assert.strictEqual(r.ok, true, r.error); st = r.state;

  // مستخلص مقاول باطن 300,000 احتجاز 15,000 صافي 285,000 — وصرف 100,000
  st = mk('saveBilling', { id: 'lk-b3', kind: 'contractor_cert', partyId: 'lk-con',
    projectId: 'lk-proj', date: D + '03', dueDate: D + '25', gross: 300000,
    retention: 15000, net: 285000, status: 'approved' });
  r = call('saveVoucher', { tx: { date: D + '07', kind: 'payment',
    description: 'صرف للمقاول', lines: [{ accountId: 'lk-cash', amount: 100000 }],
    allocations: [{ partyId: 'lk-con', projectId: 'lk-proj', billingId: 'lk-b3', amount: 100000 }] } });
  assert.strictEqual(r.ok, true, r.error); st = r.state;

  // عهدة مهندس 50,000 وتسوية جزئية 30,000
  st = mk('saveAdvance', { id: 'lk-adv', partyId: 'lk-emp', projectId: 'lk-proj',
    accountId: 'lk-cash', paymentMethod: 'كاش', cashPosted: true,
    date: D + '04', amount: 50000, settled: 0, purpose: 'عهدة موقع' });
  st = mk('saveAdvance', { id: 'lk-adv', partyId: 'lk-emp', projectId: 'lk-proj',
    accountId: 'lk-cash', paymentMethod: 'كاش', cashPosted: true,
    date: D + '04', amount: 50000, settled: 30000, settledDate: D + '12',
    settlements: [{ id: 'lk-adv-set1', date: D + '12', amount: 30000,
      type: 'expense', projectId: 'lk-proj', category: 'مصروفات موقع' }],
    purpose: 'عهدة موقع' });

  // شيك صادر للمورد 40,000 وترحيله من البنك
  st = mk('saveCheck', { id: 'lk-chk1', direction: 'out', partyId: 'lk-sup',
    projectId: 'lk-proj', accountId: 'lk-bank', amount: 40000, checkNo: '1001',
    date: D + '08', dueDate: D + '15', status: 'pending' });
  r = call('postCheck', { id: 'lk-chk1', accountId: 'lk-bank', date: D + '15' });
  assert.strictEqual(r.ok, true, r.error); st = r.state;

  // يومية عمال: 20 × 500 = 10,000 ناقص سلف 2,000 = صافي 8,000 وترحيلها
  st = mk('saveLabor', { id: 'lk-lab', projectId: 'lk-proj', date: D + '09',
    workers: 20, dailyWage: 500, advances: 2000 });
  r = call('postLabor', { id: 'lk-lab', accountId: 'lk-cash', date: D + '09' });
  assert.strictEqual(r.ok, true, r.error); st = r.state;

  // مصروف متكرر (إيجار) 15,000 من البنك وترحيله
  st = mk('saveRecurring', { id: 'lk-rec', name: 'إيجار مكتب', amount: 15000,
    category: 'مصروفات إدارية', active: true });
  r = call('postRecurring', { id: 'lk-rec', accountId: 'lk-bank', date: D + '10' });
  assert.strictEqual(r.ok, true, r.error); st = r.state;

  // شيك صادر لسه ما استحقش 25,000 (للالتزامات والتنبيهات)
  st = mk('saveCheck', { id: 'lk-chk2', direction: 'out', partyId: 'lk-sup',
    projectId: 'lk-proj', accountId: 'lk-bank', amount: 25000, checkNo: '1002',
    date: D + '11', dueDate: D + '20', status: 'pending' });

  /* ----- التحقق: نفس الرقم في كل الشاشات ----- */
  // الخزينة والبنوك وكارت «معايا كام»
  assert.strictEqual(Logic.accountBalance(st, 'lk-cash'), 542000); // 100+600−100−50 عهدة−8
  assert.strictEqual(Logic.accountBalance(st, 'lk-bank'), -205000); // 50−200−40−15
  assert.strictEqual(Logic.totalLiquidity(st) - liq0, 337000); // 150 افتتاحي +187 صافي الشهر
  assert.strictEqual(Logic.statementFor(st, { type: 'account', id: 'lk-cash' }).closing, 542000);
  assert.strictEqual(Logic.statementFor(st, { type: 'account', id: 'lk-bank' }).closing, -205000);

  // تقارير الداخل/الخارج وحركة البنوك لنفس الشهر
  const per = Logic.totalsByPeriod(st, 'month', '2027-03');
  assert.deepStrictEqual([per.in, per.out, per.net], [600000, 413000, 187000]);
  const mv = Logic.bankMovement(st, 'month', '2027-03');
  const mvCash = mv.find(x => x.account.id === 'lk-cash');
  const mvBank = mv.find(x => x.account.id === 'lk-bank');
  assert.deepStrictEqual([mvCash.in, mvCash.out, mvCash.balance], [600000, 158000, 542000]);
  assert.deepStrictEqual([mvBank.in, mvBank.out, mvBank.balance], [0, 255000, -205000]);
  assert.strictEqual(mvCash.in + mvBank.in, per.in);
  assert.strictEqual(mvCash.out + mvBank.out, per.out);

  // الجهات: الرصيد الرسمي = آخر صف في كشف حساب الجهة
  const bal = id => Logic.partyBalance(st, id);
  assert.strictEqual(bal('lk-client'), 400000); // 950 صافي +50 احتجاز −600 قبض
  assert.strictEqual(bal('lk-sup'), -10000); // −250 فاتورة +200 صرف +40 شيك
  assert.strictEqual(bal('lk-con'), -200000); // −(285+15) +100 صرف
  assert.strictEqual(bal('lk-emp'), 20000); // عهدة 50 − تسوية 30
  for (const id of ['lk-client', 'lk-sup', 'lk-con', 'lk-emp'])
    assert.strictEqual(Logic.statementFor(st, { type: 'party', id }).closing, bal(id), id);
  // كروت «ليا كام / عليا كام» من نفس الأرصدة
  const owedToMe = ['lk-client', 'lk-sup', 'lk-con', 'lk-emp']
    .reduce((s, id) => s + Math.max(0, bal(id)), 0);
  const iOwe = ['lk-client', 'lk-sup', 'lk-con', 'lk-emp']
    .reduce((s, id) => s + Math.max(0, -bal(id)), 0);
  assert.deepStrictEqual([owedToMe, iOwe], [420000, 210000]);

  // العهدة: ملخص السلف = رصيد الموظف
  const adv = Logic.advanceSummary(st, 'lk-emp');
  assert.deepStrictEqual([adv.total, adv.settled, adv.open], [50000, 30000, 20000]);
  assert.strictEqual(adv.open, bal('lk-emp'));

  // المشروع: ملخصه وكشفه وخطته
  const ps = Logic.projectSummary(st, 'lk-proj');
  assert.strictEqual(ps.contractValue, 5000000);
  assert.strictEqual(ps.received, 600000);
  assert.strictEqual(ps.paid, 378000); // 200 مورد +100 مقاول +40 شيك +8 يومية +30 تسوية عهدة مصروف
  assert.strictEqual(ps.owed, 225000); // 10 مورد +185 مقاول +15 احتجاز +15 زيادة شيك
  assert.strictEqual(ps.remaining, 4400000);
  assert.strictEqual(ps.expectedProfit, 3300000); // 5,000,000 − خطة 1,700,000
  assert.strictEqual(ps.retentionHeldForUs, 50000);
  assert.strictEqual(ps.retentionHeldByUs, 15000);
  assert.strictEqual(Logic.statementFor(st, { type: 'project', id: 'lk-proj' }).closing,
    Logic.projectBalance(st, 'lk-proj'));
  assert.strictEqual(Logic.projectBalance(st, 'lk-proj'), 152000); // يشمل يومية العمال 8,000 تكلفة مباشرة على المشروع

  // المستخلصات والاحتجاز
  const b1 = st.billings.find(b => b.id === 'lk-b1');
  assert.strictEqual(Logic.billingRemaining(st, b1), 350000); // 950 − 600
  assert.strictEqual(Logic.billingRemaining(st, b1) + 50000, bal('lk-client'));

  // الالتزامات والتنبيهات وأقدر أصرف
  const obs = Logic.obligations(st, D + '18')
    .filter(o => o.project && o.project.id === 'lk-proj');
  assert.strictEqual(obs.reduce((s, o) => s + o.amount, 0), 210000); // 195 مستحقات +15 احتجاز (الشيك بلا مشروع فيظهر في الالتزامات العامة)
  const alerts = Logic.homeAlerts(st, D + '18');
  const overdue = alerts.find(a => a.type === 'client_overdue');
  assert.ok(overdue && overdue.amount >= 350000, 'تنبيه تأخير العميل بمبلغ المستخلص المتبقي');
  const soon = alerts.find(a => a.type === 'check_soon');
  assert.ok(soon && soon.amount >= 25000, 'تنبيه الشيك القريب');

  // ميزان المراجعة متوازن والقيود مدين=دائن
  const journal = Logic.accountantJournal(st);
  const tb = Logic.trialBalance(journal);
  assert.strictEqual(Math.round(tb.reduce((s, r) => s + r.debit, 0) * 100),
    Math.round(tb.reduce((s, r) => s + r.credit, 0) * 100));
  const dr = journal.reduce((s, e) => s + e.lines.reduce((x, l) => x + l.debit, 0), 0);
  const cr = journal.reduce((s, e) => s + e.lines.reduce((x, l) => x + l.credit, 0), 0);
  assert.strictEqual(Math.round(dr * 100), Math.round(cr * 100));

  // إلغاء سند القبض بقيد عكسي: كل الأرقام ترجع مع بعضها فورًا
  const receipt = st.transactions.find(t => t.description === 'قبض من العميل');
  r = call('cancelVoucher', { id: receipt.id, reason: 'اختبار ترابط' });
  assert.strictEqual(r.ok, true, r.error); st = r.state;
  assert.strictEqual(Logic.accountBalance(st, 'lk-cash'), -58000);
  assert.strictEqual(Logic.partyBalance(st, 'lk-client'), 1000000);
  assert.strictEqual(Logic.projectSummary(st, 'lk-proj').received, 0);
  const tb2 = Logic.trialBalance(Logic.accountantJournal(st));
  assert.strictEqual(Math.round(tb2.reduce((s, r) => s + r.debit, 0) * 100),
    Math.round(tb2.reduce((s, r) => s + r.credit, 0) * 100));
});
