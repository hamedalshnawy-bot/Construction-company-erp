'use strict';
/* 26.0.6 حزمة B: بناء قابل لإعادة الإنتاج، حد رد GitHub، تقليم
 * تدقيق معلن ومسجل، قفل خمول افتراضي، حالة تشفير مجدولة للمحدود،
 * وتوحيد الإصدار والتوثيق — سلوكيًا قدر الإمكان. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Logic = require('../src/shared/logic');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v2606b-'));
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

function freshBrowser(seedStore) {
  const data = {};
  if (seedStore) data['construction-erp-v1'] = JSON.stringify(seedStore);
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder, Blob,
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} },
    crypto: require('crypto').webcrypto,
    localStorage: {
      getItem: k => (k in data ? data[k] : null),
      setItem: (k, v) => { data[k] = String(v); },
      removeItem: k => { delete data[k]; }
    },
    document: {
      createElement: () => ({ click() {}, remove() {}, style: {} }),
      body: { appendChild() {} }
    },
    Logic
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('src/browser/browser-api.js'), sandbox);
  const call = (action, d) => sandbox.window.api.call(action, d || {});
  const ok = async (action, d) => {
    const r = await call(action, d);
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r;
  };
  return { call, ok, data };
}

function auditSeed(count) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    rows.push({ id: 'audit-' + i,
      at: '2026-01-01T00:' + String(Math.floor(i / 60) % 60).padStart(2, '0') +
        ':' + String(i % 60).padStart(2, '0') + '.' +
        String(i).padStart(6, '0') + 'Z',
      actor: 'اختبار', action: 'update', entityType: 'data',
      entityId: null, label: 'سر-قديم-' + i, details: '' });
  }
  return rows;
}

test('26.0.6 ع4: BUILD-EXE لا يحذف lock/node_modules ويبني بـnpm ci عند توفر القفل', () => {
  const bat = read('BUILD-EXE.bat');
  assert.doesNotMatch(bat, /^\s*del\s[^\n]*package-lock\.json/im);
  assert.doesNotMatch(bat, /^\s*rmdir\s[^\n]*node_modules/im);
  assert.match(bat, /if exist "package-lock\.json" \([\s\S]*?call npm ci/);
  assert.match(bat, /else \([\s\S]*?call npm install/);
});

test('26.0.6 م4: حد رد تحديث GitHub ‏1MB مع إجهاض في الويندوز والمتصفح', () => {
  assert.strictEqual(Logic.UPDATE_RESPONSE_MAX_BYTES, 1024 * 1024);
  assert.strictEqual(Logic.updateResponseTooLarge(1024 * 1024), false);
  assert.strictEqual(Logic.updateResponseTooLarge(1024 * 1024 + 1), true);
  const main = read('src/main/main.js');
  assert.match(main, /updateResponseTooLarge\(declared\)/);
  assert.match(main, /updateResponseTooLarge\(received\)/);
  assert.match(main, /res\.destroy\(\); req\.destroy\(\)/);
  const browser = read('src/browser/browser-api.js');
  assert.match(browser, /updateResponseTooLarge\(declared\)/);
  assert.match(browser, /updateResponseTooLarge\(received\)/);
  assert.match(browser, /controller\.abort\(\)/);
});

test('26.0.6 م5: تقليم تدقيق الويندوز عند 20k يترك حدثًا آمنًا باقيًا', () => {
  const { ok } = freshDb();
  const exported = JSON.parse(ok('exportBackup').json);
  exported.state.auditLog = auditSeed(Logic.AUDIT_LOG_LIMIT);
  const restored = ok('importBackup', { json: JSON.stringify(exported) });
  const log = restored.state.auditLog;
  const prune = log.find(a => a.action === 'audit_prune');
  assert.ok(prune, 'حدث التقليم موجود في السجل نفسه');
  assert.strictEqual(prune.auditLimit, 20000);
  assert.ok(prune.prunedCount >= 1000);
  assert.ok(prune.prunedFrom && prune.prunedTo);
  assert.ok(!JSON.stringify(prune).includes('سر-قديم'),
    'حدث التقليم لا يحمل تفاصيل من المحذوف');
  assert.ok(log.length <= Logic.AUDIT_LOG_KEEP + 2,
    'السجل رجع لحد الاحتفاظ تقريبًا: ' + log.length);
  assert.ok(!log.some(a => a.id === 'audit-0'), 'الأقدم اتقلم فعلًا');
  assert.strictEqual(Logic.AUDIT_ACTION_LABELS.audit_prune,
    'تقليم سجل التدقيق');
  assert.match(read('src/renderer/app.js'), /AUDIT_LOG_LIMIT/);
});

test('26.0.6 م5: تقليم تدقيق المتصفح عند 20k يترك حدثًا آمنًا باقيًا', async () => {
  const tables = ['accounts', 'parties', 'projects', 'transactions', 'checks',
    'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
    'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
    'attachments', 'openingEntries', 'chartAccounts', 'manualEntries',
    'materials', 'stockMoves', 'purchaseRequests', 'quotations',
    'purchaseOrders', 'goodsReceipts'];
  const store = { settings: { companyName: 'شركتي للمقاولات',
    taxRates: { vat: 14, schedule: 8, withholding: 1 },
    idleLockMinutes: 0, dataSchemaVersion: 26,
    paidBaselineRepairV2604: true }, journal: [],
    auditLog: auditSeed(Logic.AUDIT_LOG_LIMIT) };
  tables.forEach(t => { store[t] = []; });
  const { ok } = freshBrowser(store);
  const r = await ok('recordExport', { title: 'اختبار', format: 'xlsx' });
  const log = r.state.auditLog;
  const prune = log.find(a => a.action === 'audit_prune');
  assert.ok(prune, 'حدث التقليم موجود في متصفح أيضًا');
  assert.strictEqual(prune.auditLimit, 20000);
  assert.ok(prune.prunedCount >= 1000);
  assert.ok(!JSON.stringify(prune).includes('سر-قديم'));
  assert.ok(log.length <= Logic.AUDIT_LOG_KEEP + 2);
  assert.ok(!log.some(a => a.id === 'audit-0'));
});

test('26.0.6 م7: قفل خمول 15 عند أول باسورد فتح فقط دون تغيير قائم (ويندوز)', () => {
  let h = freshDb();
  assert.strictEqual(h.ok('getState').state.settings.idleLockMinutes, 0);
  let st = h.ok('setupPasswords',
    { openPassword: 'open123', wipePassword: 'wipe123' }).state;
  assert.strictEqual(st.settings.idleLockMinutes, 15,
    'أول تعيين باسورد فتح يضبط 15');
  h.ok('saveSettings', { settings: { idleLockMinutes: 0 } });
  st = h.ok('changePasswords',
    { currentOpen: 'open123', newOpen: 'open456' }).state;
  assert.strictEqual(st.settings.idleLockMinutes, 0,
    'تغيير الباسورد لا يغيّر مدة قائمة اختارها المستخدم');

  h = freshDb();
  h.ok('saveSettings', { settings: { idleLockMinutes: 30 } });
  st = h.ok('setupPasswords', { openPassword: 'open123' }).state;
  assert.strictEqual(st.settings.idleLockMinutes, 30,
    'مدة ظبطها المستخدم قبل أول باسورد تفضل كما هي');

  h = freshDb();
  st = h.ok('setupPasswords', { wipePassword: 'wipe123' }).state;
  assert.strictEqual(st.settings.idleLockMinutes, 0,
    'باسورد المسح وحده لا يفعّل الافتراضي');
  st = h.ok('setupPasswords', { openPassword: 'open123' }).state;
  assert.strictEqual(st.settings.idleLockMinutes, 15);
});

test('26.0.6 م7: قفل خمول 15 عند أول باسورد فتح فقط (متصفح)', async () => {
  let b = freshBrowser();
  let st = (await b.ok('setupPasswords',
    { openPassword: 'open123', wipePassword: 'wipe123' })).state;
  assert.strictEqual(st.settings.idleLockMinutes, 15);
  await b.ok('saveSettings', { settings: { idleLockMinutes: 0 } });
  st = (await b.ok('changePasswords',
    { currentOpen: 'open123', newOpen: 'open456' })).state;
  assert.strictEqual(st.settings.idleLockMinutes, 0);

  b = freshBrowser();
  await b.ok('saveSettings', { settings: { idleLockMinutes: 45 } });
  st = (await b.ok('setupPasswords', { openPassword: 'open123' })).state;
  assert.strictEqual(st.settings.idleLockMinutes, 45);
});

test('26.0.6 م6: حالة تشفير المجدولة من طبقة البيانات للمحدود دون تفاصيل', () => {
  const { ok } = freshDb();
  ok('setupPasswords', { openPassword: 'admin123', wipePassword: 'wipe123' });
  const secretFolder = 'Z:\\SecretBackupFolder';
  ok('saveSettings', { settings: { backupSchedule:
    { mode: 'daily', folder: secretFolder, keep: 5, encrypt: true } } });
  const permissions = Logic.defaultUserPermissions();
  for (const section of Object.keys(permissions))
    permissions[section] = { view: false, create: false, edit: false,
      delete: false, export: false, import: false, print: false,
      approve: false };
  permissions.vouchers = { view: true, create: false, edit: false,
    delete: false, export: false, import: false, print: false,
    approve: false };
  ok('saveUser', { item: { id: 'limited-2606', name: 'محدود',
    username: 'limited', active: true, permissions },
    password: 'limited123' });
  const exported = ok('exportBackup');
  assert.ok(!exported.json.includes('scheduledBackupEncrypted'),
    'الحالة المشتقة لا تُصدّر');
  ok('logout');
  const login = ok('login',
    { userId: 'limited-2606', password: 'limited123' });
  const s = login.state.settings;
  assert.strictEqual(s.scheduledBackupEncrypted, true,
    'المحدود يعرف أن المجدولة مشفرة');
  assert.ok(!JSON.stringify(login.state).includes(secretFolder),
    'بلا مجلد أو أي تفاصيل جدولة');
  assert.strictEqual(s.lastScheduledBackupPath, '');
  assert.strictEqual(s.lastScheduledBackupError, '');
  assert.strictEqual((s.backupSchedule || {}).folder || '', '');

  ok('logout');
  ok('login', { userId: 'admin', password: 'admin123' });
  ok('saveSettings', { settings: { backupSchedule:
    { mode: 'daily', folder: secretFolder, keep: 5, encrypt: false } } });
  ok('logout');
  const relogin = ok('login',
    { userId: 'limited-2606', password: 'limited123' });
  assert.strictEqual(relogin.state.settings.scheduledBackupEncrypted, false,
    'تعطيل التشفير ينعكس على المحدود أيضًا');
  assert.strictEqual(Logic.scheduledBackupEncrypted(
    { hasOpenPassword: false, backupSchedule: { encrypt: true } }), false,
    'بلا باسورد فتح لا ادعاء تشفير');
  assert.doesNotMatch(read('src/renderer/app.js'), /scheduledBackupEncrypted/);
});

test('26.0.6 م9: توحيد الإصدار والتوثيق وتصحيح scrypt/PBKDF2 وحذف v5/v6', () => {
  assert.strictEqual(Logic.APP_VERSION, '26.2.4');
  assert.strictEqual(JSON.parse(read('package.json')).version, '26.2.4');
  const lock = JSON.parse(read('package-lock.json'));
  assert.strictEqual(lock.version, '26.2.4');
  assert.strictEqual(lock.packages[''].version, '26.2.4');
  for (const f of ['src/main/db.js', 'src/browser/browser-api.js',
      'src/main/main.js'])
    assert.match(read(f), /Logic\.APP_VERSION/, f);
  assert.doesNotMatch(read('src/renderer/app.js'), /26\.0\.5/);
  const readme = read('README_AR.txt');
  assert.match(readme, /جديد 26\.0\.7/);
  assert.match(readme, /Construction ERP Setup 26\.2\.4\.exe/);
  assert.doesNotMatch(readme, /\(v6\)|وفي v5/);
  assert.match(readme, /الويندوز scrypt/);
  assert.match(readme, /باسوردات نسخة المتصفح PBKDF2-SHA256/);
  assert.doesNotMatch(readme, /باسوردات المتصفح SHA-256/);
  assert.match(readme, /PBKDF2-SHA256/);
  assert.match(readme, /npm ci/);
  assert.match(read('خطوات-بناء-الEXE.txt'), /26\.2\.4/);
  const changelog = read('CHANGELOG-v26.0.6.md');
  for (const token of ['npm ci', '1MB', '20,000', 'audit_prune',
      '15 دقيقة', 'scheduledBackupEncrypted', 'scrypt', 'PBKDF2'])
    assert.ok(changelog.includes(token), 'changelog: ' + token);
  const { ok } = freshDb();
  assert.strictEqual(ok('getState').state.settings.appVersion, '26.2.4');
});

test('26.0.6 v8: إطار هجرات مرقم ورفض مخطط أحدث دون رجوع للخلف', () => {
  assert.strictEqual(Logic.SCHEMA_VERSION, 26);
  const plan = Logic.migrationPlan(25);
  assert.strictEqual(plan.ok, true);
  assert.deepStrictEqual(plan.steps.map(s => s.to), [26]);
  assert.strictEqual(Logic.migrationPlan(26).steps.length, 0);
  const newer = Logic.migrationPlan(27);
  assert.strictEqual(newer.ok, false);
  assert.match(newer.error, /أحدث/);
  const { ok, call } = freshDb();
  const exported = JSON.parse(ok('exportBackup').json);
  exported.dataSchemaVersion = 27;
  exported.state.settings.dataSchemaVersion = 27;
  const denied = call('importBackup', { json: JSON.stringify(exported) });
  assert.strictEqual(denied.ok, false);
  assert.match(denied.error, /أحدث/);
  assert.strictEqual(ok('getState').state.settings.dataSchemaVersion, 26,
    'الرفض لم يمس البيانات الحالية');
  for (const f of ['src/main/db.js', 'src/browser/browser-api.js'])
    assert.match(read(f), /Logic\.migrationPlan/, f);
});

test('26.0.6 v8: سفر الإعدادات — ما يسافر وما يبقى حالة جهاز محلي', () => {
  const a = freshDb();
  a.ok('setupPasswords', { openPassword: 'admin123', wipePassword: 'wipe123' });
  a.ok('saveSettings', { settings: { companyName: 'شركة السفر',
    idleLockMinutes: 20, uiLang: 'en', uiZoom: 120,
    deliveryAlertDays: 10, fxRates: { USD: 50 },
    backupSchedule: { mode: 'daily', folder: 'Z:\\LocalOnly',
      keep: 3, encrypt: true } } });
  const exported = a.ok('exportBackup');
  const parsed = JSON.parse(exported.json);
  const s = parsed.state.settings;
  assert.strictEqual(s.companyName, 'شركة السفر');
  assert.strictEqual(s.idleLockMinutes, 20);
  assert.strictEqual(s.uiLang, 'en');
  assert.strictEqual(s.deliveryAlertDays, 10);
  assert.strictEqual(s.backupSchedule, undefined);
  assert.strictEqual(s.scheduledBackupEncrypted, undefined);
  assert.ok(!exported.json.includes('LocalOnly'));
  assert.ok(!exported.json.includes('admin123'));

  const b = freshDb();
  b.ok('setupPasswords', { openPassword: 'other123', wipePassword: 'wipe456' });
  b.ok('saveSettings', { settings: { backupSchedule:
    { mode: 'weekly', folder: 'D:\\KeepMe', keep: 7, encrypt: false } } });
  const restored = b.ok('importBackup', { json: exported.json }).state;
  assert.strictEqual(restored.settings.companyName, 'شركة السفر');
  assert.strictEqual(restored.settings.idleLockMinutes, 20);
  assert.strictEqual(restored.settings.uiLang, 'en');
  assert.strictEqual(restored.settings.backupSchedule.folder, 'D:\\KeepMe',
    'جدولة الجهاز المحلي لا تُستبدل من النسخة');
  assert.strictEqual(restored.settings.backupSchedule.mode, 'weekly');
  b.ok('logout');
  assert.strictEqual(b.call('login',
    { userId: 'admin', password: 'admin123' }).ok, false,
    'باسورد الجهاز المصدر لا يسافر');
  assert.strictEqual(b.ok('login',
    { userId: 'admin', password: 'other123' }).ok, true);
});

test('26.0.6 v8: غلاف مشفر بتكرار مختلف يُرفض بوضوح وفحص بناء سليم', () => {
  const wrapper = { app: 'construction-erp', encrypted: true,
    cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations: 600000,
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iv: 'AAAAAAAAAAAAAAAA',
    data: 'AAAA' };
  assert.match(Logic.validateEncryptedWrapper(wrapper), /مش مدعوم/);
  wrapper.iterations = Logic.ENCRYPTED_BACKUP.iterations;
  assert.strictEqual(Logic.validateEncryptedWrapper(wrapper), null);
  const out = require('child_process').execFileSync(process.execPath,
    [path.join(root, 'scripts/verify-build-config.js')],
    { encoding: 'utf8' });
  assert.match(out, /فحص البناء سليم/);
  assert.match(out, /SmartScreen/);
  assert.strictEqual(JSON.parse(read('package.json'))
    .scripts['verify:build'], 'node scripts/verify-build-config.js');
});
