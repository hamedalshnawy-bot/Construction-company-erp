'use strict';
/* اختبارات v19: تنبيه قرب ميعاد تسليم المشروع.
 * فترة عامة من الإعدادات + فترة خاصة بالمشروع، قرب/النهاردة/تأخر،
 * والمنتهي والمؤرشف ما بيتنبهش عليهم، وتنبيهات الرئيسية. */
const test = require('node:test');
const assert = require('node:assert');
const Logic = require('../src/shared/logic');

const TODAY = '2026-12-18';
function state(projects, settings) {
  return { projects: projects || [], settings: settings || {},
    accounts: [], parties: [], transactions: [], checks: [], billings: [],
    budgets: [], advances: [], guarantees: [], recurring: [], labor: [] };
}
const prj = (over) => Object.assign(
  { id: 'p1', name: 'عين شمس', status: 'active', endDate: '2026-12-25' }, over || {});

test('v19 تسليم: تظبيط فترة التنبيه وحدودها', () => {
  assert.strictEqual(Logic.normalizeDeliveryAlertDays(7), 7);
  assert.strictEqual(Logic.normalizeDeliveryAlertDays('15'), 15);
  assert.strictEqual(Logic.normalizeDeliveryAlertDays(0), 0);
  assert.strictEqual(Logic.normalizeDeliveryAlertDays(-5), 0);
  assert.strictEqual(Logic.normalizeDeliveryAlertDays(9999), 365);
  assert.strictEqual(Logic.normalizeDeliveryAlertDays(''), 30);
  assert.strictEqual(Logic.normalizeDeliveryAlertDays(null), 30);
  assert.strictEqual(Logic.normalizeDeliveryAlertDays('abc'), 30);
});

test('v19 تسليم: الفترة العامة والخاصة بالمشروع', () => {
  assert.strictEqual(Logic.deliveryAlertDaysOf(state([], {}), prj()), 30);
  assert.strictEqual(
    Logic.deliveryAlertDaysOf(state([], { deliveryAlertDays: 15 }), prj()), 15);
  assert.strictEqual(
    Logic.deliveryAlertDaysOf(state([], { deliveryAlertDays: 15 }),
      prj({ deliveryAlertDays: 7 })), 7);
  assert.strictEqual(
    Logic.deliveryAlertDaysOf(state([], { deliveryAlertDays: 15 }),
      prj({ deliveryAlertDays: null })), 15);
  assert.strictEqual(
    Logic.deliveryAlertDaysOf(state([], { deliveryAlertDays: 15 }),
      prj({ deliveryAlertDays: 0 })), 0);
});

test('v19 تسليم: قرب الميعاد داخل الفترة بس', () => {
  const soon = Logic.projectDeliveryInfo(state([], { deliveryAlertDays: 7 }), prj(), TODAY);
  assert.strictEqual(soon.status, 'soon');
  assert.strictEqual(soon.daysLeft, 7);
  assert.strictEqual(soon.severity, 'amber');
  assert.strictEqual(soon.due, true);
  const far = Logic.projectDeliveryInfo(state([], { deliveryAlertDays: 7 }),
    prj({ endDate: '2027-02-01' }), TODAY);
  assert.strictEqual(far.status, 'ok');
  assert.strictEqual(far.due, false);
  // فترة خاصة أقصر تلغي التنبيه رغم الإعداد العام
  const custom = Logic.projectDeliveryInfo(state([], { deliveryAlertDays: 30 }),
    prj({ deliveryAlertDays: 3 }), TODAY);
  assert.strictEqual(custom.status, 'ok');
});

test('v19 تسليم: النهاردة والتأخر بيتصاعدوا للأحمر', () => {
  const today = Logic.projectDeliveryInfo(state([]),
    prj({ endDate: TODAY }), TODAY);
  assert.strictEqual(today.status, 'today');
  assert.strictEqual(today.severity, 'red');
  const late = Logic.projectDeliveryInfo(state([]),
    prj({ endDate: '2026-12-10' }), TODAY);
  assert.strictEqual(late.status, 'overdue');
  assert.strictEqual(late.daysLate, 8);
  assert.strictEqual(late.severity, 'red');
  assert.strictEqual(late.due, true);
});

test('v19 تسليم: المنتهي والمؤرشف ومن غير تاريخ ما بيتنبهش عليهم', () => {
  assert.strictEqual(Logic.projectDeliveryInfo(state([]),
    prj({ status: 'done', endDate: '2026-12-01' }), TODAY), null);
  assert.strictEqual(Logic.projectDeliveryInfo(state([]),
    prj({ archived: true, endDate: '2026-12-01' }), TODAY), null);
  assert.strictEqual(Logic.projectDeliveryInfo(state([]),
    prj({ endDate: '' }), TODAY), null);
  assert.strictEqual(Logic.projectDeliveryInfo(state([]),
    prj({ endDate: 'مش تاريخ' }), TODAY), null);
});

test('v19 تسليم: قائمة التنبيهات مرتبة بالأقرب وتنبيهات الرئيسية', () => {
  const st = state([
    prj({ id: 'far', name: 'بعيد', endDate: '2027-06-01' }),
    prj({ id: 'soon', name: 'قرب', endDate: '2026-12-28' }),
    prj({ id: 'late', name: 'فات', endDate: '2026-12-01' }),
    prj({ id: 'done', name: 'خلص', status: 'done', endDate: '2026-12-01' })
  ], { deliveryAlertDays: 15 });
  const list = Logic.projectDeliveryAlerts(st, TODAY);
  assert.deepStrictEqual(list.map(d => d.projectId), ['late', 'soon']);
  const alerts = Logic.homeAlerts(st, TODAY);
  const over = alerts.find(a => a.type === 'project_delivery_overdue');
  const soon = alerts.find(a => a.type === 'project_delivery_soon');
  assert.ok(over && over.severity === 'red' && over.projectId === 'late');
  assert.strictEqual(over.daysLate, 17);
  assert.ok(soon && soon.severity === 'amber' && soon.projectId === 'soon');
  assert.strictEqual(soon.daysLeft, 10);
});
