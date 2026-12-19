'use strict';
/* اختبارات v15: حجم الشاشة (تصغير/تكبير الواجهة كلها بنسب جاهزة).
 * منطق نقي + حفظ الإعداد في قاعدة البيانات واستمراره بعد إعادة الفتح. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');

test('v15 حجم الشاشة: النسب الجاهزة المطلوبة موجودة', () => {
  assert.deepStrictEqual(Logic.UI_ZOOM_LEVELS,
    [50, 70, 80, 90, 100, 110, 125, 150, 200]);
});

test('v15 حجم الشاشة: أي قيمة غريبة ترجع لأقرب نسبة جاهزة', () => {
  assert.strictEqual(Logic.normalizeUiZoom(50), 50);
  assert.strictEqual(Logic.normalizeUiZoom(200), 200);
  assert.strictEqual(Logic.normalizeUiZoom('80'), 80);
  assert.strictEqual(Logic.normalizeUiZoom(83), 80);
  assert.strictEqual(Logic.normalizeUiZoom(120), 125);
  assert.strictEqual(Logic.normalizeUiZoom(999), 200);
  assert.strictEqual(Logic.normalizeUiZoom(10), 50);
  assert.strictEqual(Logic.normalizeUiZoom(undefined), 100);
  assert.strictEqual(Logic.normalizeUiZoom(null), 100);
  assert.strictEqual(Logic.normalizeUiZoom('abc'), 100);
  assert.strictEqual(Logic.normalizeUiZoom(0), 100);
});

test('v15 حجم الشاشة: زرارا التكبير والتصغير يمشيان على النسب ويقفان عند الطرفين', () => {
  assert.strictEqual(Logic.stepUiZoom(100, 1), 110);
  assert.strictEqual(Logic.stepUiZoom(100, -1), 90);
  assert.strictEqual(Logic.stepUiZoom(80, -1), 70);
  assert.strictEqual(Logic.stepUiZoom(125, 1), 150);
  assert.strictEqual(Logic.stepUiZoom(200, 1), 200);
  assert.strictEqual(Logic.stepUiZoom(50, -1), 50);
  assert.strictEqual(Logic.stepUiZoom(undefined, 1), 110);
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

test('v15 حجم الشاشة: يتحفظ في الإعدادات ويفضل بعد قفل البرنامج وفتحه', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v15-'));
  let { call } = freshDb(dir);
  // الافتراضي 100% من غير أي إعداد سابق (توافق مع بيانات v14)
  assert.strictEqual(call('getState').state.settings.uiZoom, 100);
  let r = call('saveSettings', { settings: { uiZoom: 80 } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.state.settings.uiZoom, 80);
  // قيمة غريبة تتظبط لأقرب نسبة قبل الحفظ
  r = call('saveSettings', { settings: { uiZoom: 123 } });
  assert.strictEqual(r.state.settings.uiZoom, 125);
  r = call('saveSettings', { settings: { uiZoom: 50 } });
  assert.strictEqual(r.state.settings.uiZoom, 50);
  // إعادة فتح البرنامج على نفس مجلد البيانات: الحجم محفوظ
  ({ call } = freshDb(dir));
  assert.strictEqual(call('getState').state.settings.uiZoom, 50);
  // حفظ إعدادات تانية من غير حجم الشاشة ما يمسحوش
  r = call('saveSettings', { settings: { companyName: 'شركة الاختبار' } });
  assert.strictEqual(r.state.settings.uiZoom, 50);
  assert.strictEqual(r.state.settings.companyName, 'شركة الاختبار');
});
