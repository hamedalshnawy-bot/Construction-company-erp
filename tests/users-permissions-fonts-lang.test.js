'use strict';
/* اختبارات v18: مستخدمون إضافيون وصلاحيات لكل قسم، منع فعلي في الحفظ،
 * مكتبة خطوط مضمّنة، ولغة واجهة عربي/إنجليزي محفوظة. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');

test('v18 الصلاحيات: متوقف يعني لا عرض ولا تسجيل ولا تعديل ولا مسح', () => {
  const p = Logic.normalizePermissions({
    projects: false,
    accounts: { view: true, create: true },
    vouchers: { edit: true },
    reports: { delete: true }
  });
  assert.deepStrictEqual(p.projects,
    { view: false, create: false, edit: false, delete: false,
      export: false, import: false, print: false, approve: false });
  assert.deepStrictEqual(p.accounts,
    { view: true, create: true, edit: false, delete: false,
      export: true, import: true, print: true, approve: false });
  assert.strictEqual(p.vouchers.view, true, 'التعديل يستلزم العرض');
  assert.strictEqual(p.reports.view, true, 'المسح يستلزم العرض');
  assert.strictEqual(p.settings.view, true, 'الافتراضي عرض فقط');
  assert.strictEqual(p.settings.create, false);
});

test('v18 الصلاحيات: ربط الأكشنز بالأقسام والعمليات والمدير فقط', () => {
  assert.deepStrictEqual(
    Logic.actionPermissions('saveProject', { item: { id: 'p1' } }, false),
    [['projects', 'create']]);
  assert.deepStrictEqual(
    Logic.actionPermissions('saveProject', { item: { id: 'p1' } }, true),
    [['projects', 'edit']]);
  assert.deepStrictEqual(
    Logic.actionPermissions('cancelVoucher', { id: 't1' }),
    [['vouchers', 'delete']]);
  assert.deepStrictEqual(
    Logic.actionPermissions('postCheck', { id: 'c1' }),
    [['checks', 'edit'], ['vouchers', 'create']]);
  assert.strictEqual(
    Logic.actionPermissions('wipeAll', {}).adminOnly, true);
  assert.strictEqual(
    Logic.actionPermissions('importBackup', {}).adminOnly, true);
  assert.strictEqual(
    Logic.actionPermissions('saveUser', {}).adminOnly, true);
});

test('v18 الخطوط واللغة: قيم آمنة والعربية افتراضية', () => {
  assert.strictEqual(Logic.normalizeUiFont('kufi'), 'kufi');
  assert.strictEqual(Logic.normalizeUiFont('مش موجود'), 'system');
  assert.strictEqual(Logic.normalizeUiLang('en'), 'en');
  assert.strictEqual(Logic.normalizeUiLang('ar'), 'ar');
  assert.strictEqual(Logic.normalizeUiLang('fr'), 'ar');
  for (const key of ['kufi', 'sansArabic', 'naskh', 'liberation']) {
    const font = Logic.UI_FONTS.find(f => f.id === key);
    assert.ok(font, key);
    assert.match(font.family, /Binaa/);
  }
  const fontDir = path.join(__dirname, '..', 'src', 'renderer', 'fonts');
  for (const file of [
    'NotoKufiArabic-Regular.ttf', 'NotoKufiArabic-Bold.ttf',
    'NotoSansArabic-Regular.ttf', 'NotoSansArabic-Bold.ttf',
    'NotoNaskhArabic-Regular.ttf', 'NotoNaskhArabic-Bold.ttf',
    'LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf'
  ]) assert.ok(fs.statSync(path.join(fontDir, file)).size > 10000, file);
});

function freshDb(dir) {
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  return { db, call };
}

test('v18 المستخدمون: إنشاء ودخول ومنع حفظ وسجل تدقيق باسمه', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v18-users-'));
  const { call } = freshDb(dir);
  assert.strictEqual(call('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' }).ok, true);

  const permissions = Logic.defaultUserPermissions();
  permissions.projects = { view: true, create: true, edit: false, delete: false };
  permissions.accounts = false; /* متوقف */
  permissions.vouchers = { view: true, create: false, edit: false, delete: false };
  permissions.settings = false;
  let r = call('saveUser', {
    item: { id: 'user-ahmed', name: 'أحمد المحاسب', username: 'ahmed',
      active: true, permissions },
    password: 'user123'
  });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.state.settings.users.length, 1);
  assert.strictEqual(r.state.settings.users[0].passwordHash, undefined,
    'هاش الباسورد لا يخرج للواجهة');

  assert.strictEqual(call('logout').ok, true);
  let state = call('getState').state;
  assert.strictEqual(state.projects.length, 0, 'قبل الدخول لا تظهر البيانات');
  assert.strictEqual(state.settings.users[0].name, 'أحمد المحاسب');
  assert.strictEqual(call('login',
    { userId: 'user-ahmed', password: 'غلط' }).ok, false);
  r = call('login', { userId: 'user-ahmed', password: 'user123' });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.state.settings.currentUser.name, 'أحمد المحاسب');

  r = call('saveProject', { item: { id: 'p-user', name: 'مشروع أحمد',
    contractValue: 100000, status: 'active' } });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.state.auditLog.some(a =>
    a.actor === 'أحمد المحاسب' && /مشروع أحمد/.test(a.label)),
    'سجل التدقيق يبين من فعل ماذا');

  r = call('saveProject', { item: { id: 'p-user', name: 'تعديل ممنوع',
    contractValue: 200000, status: 'active' } });
  assert.strictEqual(r.ok, false, 'لا يملك تعديل المشاريع');
  assert.match(r.error, /صلاحيتك/);
  r = call('saveAccount', { item: { id: 'acc-x', name: 'خزينة ممنوعة',
    type: 'cash', openingBalance: 0 } });
  assert.strictEqual(r.ok, false, 'قسم الخزن متوقف');
  r = call('wipeAll', { wipePassword: 'wipe123' });
  assert.strictEqual(r.ok, false, 'المسح الكلي للمدير فقط');
  r = call('importBackup', { json: '{}' });
  assert.strictEqual(r.ok, false, 'الاسترجاع للمدير فقط');
  r = call('saveUser', { item: { id: 'x', name: 'x' }, password: '1234' });
  assert.strictEqual(r.ok, false, 'إدارة المستخدمين للمدير فقط');

  /* تفضيلات شخصية مسموحة حتى لو الإعدادات متوقفة */
  r = call('saveSettings', { settings: { uiFont: 'naskh', uiLang: 'en', uiZoom: 90 } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.state.settings.uiFont, 'naskh');
  assert.strictEqual(r.state.settings.uiLang, 'en');
  r = call('saveSettings', { settings: { companyName: 'ممنوع' } });
  assert.strictEqual(r.ok, false, 'إعدادات الشركة ليست تفضيلًا شخصيًا');

  /* النسخة الاحتياطية لا تحمل باسوردات المستخدمين */
  assert.strictEqual(call('logout').ok, true);
  assert.strictEqual(call('login',
    { userId: 'admin', password: 'admin123' }).ok, true);
  const backup = call('exportBackup');
  assert.strictEqual(backup.ok, true, backup.error);
  assert.ok(!backup.json.includes('passwordHash'));
  assert.ok(!backup.json.includes('user123'));
});

test('v18 الخط واللغة: يتحفظان ويفضلان بعد إعادة الفتح', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v18-prefs-'));
  let { call } = freshDb(dir);
  let state = call('getState').state;
  assert.strictEqual(state.settings.uiLang, 'ar', 'العربية افتراضية');
  assert.strictEqual(state.settings.uiFont, 'system');
  let r = call('saveSettings',
    { settings: { uiFont: 'liberation', uiLang: 'en' } });
  assert.strictEqual(r.ok, true, r.error);
  ({ call } = freshDb(dir));
  state = call('getState').state;
  assert.strictEqual(state.settings.uiFont, 'liberation');
  assert.strictEqual(state.settings.uiLang, 'en');
  r = call('saveSettings', { settings: { uiFont: 'bad', uiLang: 'fr' } });
  assert.strictEqual(r.state.settings.uiFont, 'system');
  assert.strictEqual(r.state.settings.uiLang, 'ar');
});
