'use strict';
/* v23: بنود خطة حرة + دليل حسابات قابل للتحرير + قيود يدوية +
 * قوائم مالية + تصدير Excel لكل وضع المحاسب */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Logic = require('../src/shared/logic');
const DT = require('../src/shared/data-transfer');

function baseState() {
  return {
    settings: { closedThrough: '', fxRates: { USD: 50 } },
    accounts: [{ id: 'cash', name: 'خزينة المكتب', type: 'cash',
      openingBalance: 10000, active: true, currency: 'EGP' },
      { id: 'usd', name: 'دولار', type: 'bank', openingBalance: 100,
        active: true, currency: 'USD' }],
    parties: [{ id: 'c1', name: 'عميل', kind: 'client', openingBalance: 0 }],
    projects: [{ id: 'p1', name: 'مشروع', clientId: 'c1', contractValue: 100000 }],
    billings: [], transactions: [], journal: [], budgets: [],
    openingEntries: [], chartAccounts: [], manualEntries: [], auditLog: []
  };
}

test('v23 خطة: بند حر من عند حامد يتحفظ ويتربط بالصرف الفعلي', () => {
  const st = baseState();
  assert.strictEqual(Logic.validateBudgetItem(st,
    { projectId: 'p1', category: 'أعمال محارة خارجية', planned: 40000 }), null);
  st.budgets = [{ id: 'b1', projectId: 'p1', category: 'أعمال محارة خارجية', planned: 40000 }];
  st.transactions = [{ id: 't1', date: '2026-12-20', kind: 'payment',
    lines: [{ accountId: 'cash', amount: 15000 }],
    allocations: [{ projectId: 'p1', category: 'أعمال محارة خارجية', amount: 15000 }] }];
  const sum = Logic.budgetPlanSummary(st, 'p1');
  assert.strictEqual(sum.totalPlanned, 40000);
  assert.strictEqual(sum.totalActual, 15000);
  assert.strictEqual(sum.lines[0].diff, 25000);
  assert.ok(Logic.budgetDeleteError(st, 'b1')); // اتصرف عليه
});

test('v23 دليل: إضافة وتعديل وتعطيل وحماية النظامي والمستخدم', () => {
  const st = baseState();
  assert.strictEqual(Logic.validateChartAccount(st,
    { code: '5050', name: 'دعاية وإعلان', type: 'expense' }), null);
  assert.ok(Logic.validateChartAccount(st,
    { code: '1010', name: 'تكرار', type: 'asset' })); // كود نظامي مكرر بلا existing
  assert.ok(Logic.validateChartAccount(st,
    { code: 'x', name: 'غلط', type: 'expense' }));
  st.chartAccounts = [{ id: 'a1', code: '5050', name: 'دعاية وإعلان', type: 'expense', active: true },
    { id: 'a2', code: '1010', name: 'الخزينة الرئيسية', type: 'asset' }];
  const chart = Logic.effectiveChart(st);
  assert.strictEqual(chart.find(c => c.code === '5050').system, false);
  assert.strictEqual(chart.find(c => c.code === '1010').name, 'الخزينة الرئيسية');
  assert.strictEqual(Logic.chartNameOf(st, '1010'), 'الخزينة الرئيسية');
  assert.ok(Logic.chartAccountDeleteError(st, '1010')); // نظامي
  assert.strictEqual(Logic.chartAccountDeleteError(st, '5050'), null);
  st.manualEntries = [{ id: 'm1', date: '2026-12-20', voucherNo: 'يدوي-001',
    lines: [{ code: '5050', debit: 100, credit: 0 },
      { code: '1010', debit: 0, credit: 100 }] }];
  assert.ok(Logic.chartAccountDeleteError(st, '5050')); // مستخدم
  // معطّل ما يدخلش قيد جديد
  st.chartAccounts[0].active = false;
  assert.ok(Logic.validateManualEntry(st.manualEntries[0], st).includes('معطّل'));
});

test('v23 قيد يدوي وافتتاحي على حساب مضاف يدخلوا الميزان والقوائم', () => {
  const st = baseState();
  st.chartAccounts = [{ id: 'a1', code: '5050', name: 'دعاية وإعلان', type: 'expense', active: true }];
  st.openingEntries = [{ id: 'o1', date: '2026-01-01', voucherNo: 'افتتاحي-001',
    lines: [{ code: '1010', debit: 10000, credit: 0 },
      { code: '3010', debit: 0, credit: 10000 }] }];
  st.manualEntries = [{ id: 'm1', date: '2026-12-20', voucherNo: 'يدوي-001',
    description: 'دعاية',
    lines: [{ code: '5050', debit: 1000, credit: 0 },
      { code: '1010', debit: 0, credit: 1000 }] }];
  assert.strictEqual(Logic.validateManualEntry(st.manualEntries[0], st), null);
  assert.ok(Logic.validateManualEntry({ date: '2026-12-20',
    lines: [{ code: '5050', debit: 5, credit: 0 },
      { code: '1010', debit: 0, credit: 4 }] }, st).includes('متوازن'));
  const fin = Logic.financialStatements(st);
  assert.strictEqual(fin.expenses, 1000);
  assert.strictEqual(fin.netProfit, -1000);
  assert.strictEqual(fin.assets, 9000);
  assert.strictEqual(fin.balanced, true);
  const led = Logic.accountLedger(st, '5050');
  assert.strictEqual(led.account, 'دعاية وإعلان');
  assert.strictEqual(led.balance, 1000);
});

test('v23 تصدير: كل شاشات المحاسب والخطة مجموعات Excel جاهزة', () => {
  const st = baseState();
  st.chartAccounts = [{ id: 'a1', code: '5050', name: 'دعاية وإعلان', type: 'expense', active: true }];
  st.manualEntries = [{ id: 'm1', date: '2026-12-20', voucherNo: 'يدوي-001',
    lines: [{ code: '5050', debit: 1000, credit: 0 },
      { code: '1010', debit: 0, credit: 1000 }] }];
  st.budgets = [{ id: 'b1', projectId: 'p1', category: 'أعمال محارة', planned: 40000 }];
  st.auditLog = [{ id: 'au1', at: '2026-12-20T10:00:00', actor: 'حامد',
    action: 'period_close', entityType: 'period', label: 'إقفال لحد 2026-11-30', details: '' }];
  st.settings.closedThrough = '2026-11-30';
  const ds = DT.exportDatasets(st, Logic);
  const ids = ds.map(d => d.id);
  for (const id of ['chartAccounts', 'journalEntries', 'trialBalance',
    'accountLedgers', 'openingEntries', 'manualEntries', 'periodClosing',
    'auditLog', 'currencies', 'incomeStatement', 'balanceSheet', 'budgets'])
    assert.ok(ids.includes(id), id);
  const chart = ds.find(d => d.id === 'chartAccounts');
  assert.strictEqual(chart.section, 'accountant');
  assert.ok(chart.rows.some(r => r[0] === '5050' && r[8] === 1000));
  const trial = ds.find(d => d.id === 'trialBalance');
  const total = trial.rows[trial.rows.length - 1];
  assert.strictEqual(total[3], total[4]); // مدين = دائن
  assert.ok(ds.find(d => d.id === 'budgets').rows[0].includes('أعمال محارة'));
  assert.ok(ds.find(d => d.id === 'periodClosing').rows[0][1].includes('2026-11-30'));
  // ملف Excel حقيقي من مجموعات المحاسب
  const bytes = DT.makeXlsx(ds.filter(d => d.section === 'accountant')
    .map(d => ({ name: d.sheetName, rows: [d.columns].concat(d.rows), rtl: true })));
  assert.ok(bytes.length > 1000);
});

test('v23 قاعدة بيانات: حساب وقيد يدوي وبند خطة وإقفال فترة', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v23-'));
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const rawHandle = db.handle.bind(db);
  db.handle = (action, data) =>
    rawHandle(action, Object.assign({}, data || {}, { sessionToken: token }));
  let r = db.handle('saveChartAccount',
    { item: { code: '5050', name: 'دعاية وإعلان', type: 'expense', active: true } });
  assert.strictEqual(r.ok, true, r.error);
  r = db.handle('saveManualEntry', { item: { date: '2026-12-20',
    description: 'دعاية', lines: [{ code: '5050', debit: 700, credit: 0 },
      { code: '1010', debit: 0, credit: 700 }] } });
  assert.strictEqual(r.ok, true, r.error);
  const manualId = r.state.manualEntries[0].id;
  assert.ok(r.state.manualEntries[0].voucherNo.startsWith('يدوي-'));
  // حذف حساب مستخدم مرفوض، وحذف القيد يحرره
  r = db.handle('deleteChartAccount', { code: '5050' });
  assert.strictEqual(r.ok, false);
  r = db.handle('deleteManualEntry', { id: manualId });
  assert.strictEqual(r.ok, true, r.error);
  r = db.handle('deleteChartAccount', { code: '5050' });
  assert.strictEqual(r.ok, true, r.error);
  // بند خطة حر على مشروع تجريبي
  const proj = db.handle('getState', {}).state.projects[0];
  r = db.handle('saveBudget', { item: { id: 'bud-v23', projectId: proj.id,
    category: 'أعمال محارة خارجية', planned: 12345, notes: '' } });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.state.budgets.some(b => b.category === 'أعمال محارة خارجية'));
  // نسخة احتياطية تشمل الجداول الجديدة وتستورد
  r = db.handle('saveChartAccount',
    { item: { code: '5060', name: 'ضيافة', type: 'expense', active: true } });
  assert.strictEqual(r.ok, true, r.error);
  const backup = db.handle('exportBackup', {});
  assert.strictEqual(backup.ok, true);
  assert.ok(JSON.parse(backup.json).state.chartAccounts
    .some(a => a.code === '5060'));
});

test('v23 واجهة: بنود حرة وتبويبات محاسب وتصدير ظاهرين في الكود', () => {
  const app = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
  assert.ok(app.includes('list="pay-categories"'));
  assert.ok(app.includes("['manual','القيود اليدوية']"));
  assert.ok(app.includes("['statements','قائمة الدخل والمركز المالي']"));
  assert.ok(app.includes('exportToolbarHtml(tabDatasets[tab]'));
  assert.ok(app.includes('id="chart-form"'));
  assert.ok(app.includes('تواصل معنا'));
});
