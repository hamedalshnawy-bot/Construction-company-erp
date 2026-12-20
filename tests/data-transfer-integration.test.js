'use strict';
/* اختبارات v21: صلاحيات التصدير/الاستيراد + حفظ الاستيراد
 * في قاعدة Electron مع نسخة أمان تلقائية وتقرير أخطاء. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v21-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  return { db, dir, call };
}

test('v21 صلاحيات: الاستيراد والتصدير مربوطان بالقسم والعملية', () => {
  assert.deepStrictEqual(
    Logic.actionPermissions('importParties',
      { kind: 'client', duplicateMode: 'skip' }),
    [['clients', 'import']]);
  assert.deepStrictEqual(
    Logic.actionPermissions('importParties',
      { kind: 'worker', duplicateMode: 'update' }),
    [['workers', 'import'], ['workers', 'edit']]);
  assert.deepStrictEqual(
    Logic.actionPermissions('recordExport', { section: 'clients' }),
    [['clients', 'export']]);
  assert.deepStrictEqual(
    Logic.actionPermissions('recordExport', { section: 'settings' }),
    [['settings', 'export']]);
});

test('v21 تكامل: استيراد عملاء مع تكرار وخطأ ونسخة أمان وتدقيق', () => {
  const { dir, call } = freshDb();
  const before = call('getState').state;
  const existing = before.parties.find(p => p.kind === 'client');
  const rows = [
    ['الاسم', 'الموبايل', 'النشاط', 'الرصيد الافتتاحي'],
    ['عميل مستورد جديد', '01001234567', 'تطوير عقاري', 25000],
    [existing.name, existing.phone || '01000000000', 'مكرر', 0],
    ['', '01009999999', 'صف ناقص', 0],
    ['عميل برقم غلط', '123', 'خطأ', 'مش رقم']
  ];
  const r = call('importParties', {
    kind: 'client', rows, duplicateMode: 'skip', fileName: 'عملاء.xlsx'
  });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.imported, 1);
  assert.ok(r.backupName && r.backupName.includes('pre-party-import'));
  const backups = fs.readdirSync(path.join(dir, 'backups'))
    .filter(f => f.includes('pre-party-import'));
  assert.strictEqual(backups.length, 1);
  const imported = r.state.parties.find(p => p.name === 'عميل مستورد جديد');
  assert.ok(imported && /^CLI-\d{4}$/.test(imported.code));
  assert.strictEqual(imported.phone, '01001234567');
  assert.strictEqual(imported.openingBalance, 25000);
  assert.strictEqual(
    r.state.parties.filter(p => p.name === existing.name).length, 1);
  assert.ok((r.report.summary.errors || 0) >= 1);
  assert.ok(r.state.auditLog.some(a =>
    a.action === 'import' && /عملاء\.xlsx/.test(a.label)));
  const backup = JSON.parse(fs.readFileSync(
    path.join(dir, 'backups', backups[0]), 'utf8'));
  assert.ok(!backup.state.parties.some(p => p.name === 'عميل مستورد جديد'));
});

test('v21 تكامل: تحديث مكرر بالموبايل لا يمسح الحقول الفاضية', () => {
  const { call } = freshDb();
  let r = call('importParties', { kind: 'supplier', duplicateMode: 'skip',
    rows: [['الاسم', 'الموبايل', 'النشاط', 'ملاحظات'],
      ['مورد الاستيراد', '01111222333', 'حديد', 'ملحوظة أصلية']] });
  assert.strictEqual(r.ok, true, r.error);
  const first = r.state.parties.find(p => p.name === 'مورد الاستيراد');
  r = call('importParties', { kind: 'supplier', duplicateMode: 'update',
    rows: [['Name', 'Mobile', 'Activity', 'Notes'],
      ['مورد الاستيراد بعد التحديث', '01111222333', 'أسمنت', '']] });
  assert.strictEqual(r.ok, true, r.error);
  const updated = r.state.parties.find(p => p.id === first.id);
  assert.strictEqual(updated.name, 'مورد الاستيراد بعد التحديث');
  assert.strictEqual(updated.activity, 'أسمنت');
  assert.strictEqual(updated.notes, 'ملحوظة أصلية');
  assert.strictEqual(updated.code, first.code);
});

test('v21 تكامل: تسجيل التصدير في التدقيق', () => {
  const { call } = freshDb();
  const r = call('recordExport', {
    title: 'العملاء', section: 'clients', format: 'xlsx', rows: 3
  });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.state.auditLog.some(a =>
    a.action === 'export' && /العملاء/.test(a.label)));
});
