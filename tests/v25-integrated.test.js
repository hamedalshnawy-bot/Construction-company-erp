'use strict';
/* v25: استيراد راجع، استحقاقات موحدة، مقارنة مشاريع، نسخ مجدول،
 * سند رسمي، لوحة مدير، مرفقات أوسع، صلاحيات أدق، وتأكيد إغلاق. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Logic = require('../src/shared/logic');
const DataTransfer = require('../src/shared/data-transfer');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function baseState() {
  return {
    settings: { companyName: 'شركة الاختبار', deliveryAlertDays: 30 },
    accounts: [{ id: 'cash', name: 'الخزينة', type: 'cash', openingBalance: 100000 }],
    parties: [
      { id: 'client1', kind: 'client', name: 'عميل أ', code: 'CLI-0001' },
      { id: 'supplier1', kind: 'supplier', name: 'مورد أ', code: 'SUP-0001' },
      { id: 'contractor1', kind: 'contractor', name: 'مقاول أ', code: 'CON-0001' },
      { id: 'emp1', kind: 'employee', name: 'مهندس أ', code: 'EMP-0001' }
    ],
    projects: [
      { id: 'p1', name: 'مشروع جاري', code: 'P-1001', contractValue: 200000,
        status: 'active', endDate: '2026-12-23' },
      { id: 'p2', name: 'مشروع منتهي', code: 'P-1002', contractValue: 100000,
        status: 'completed', archived: true, endDate: '2026-11-01' }
    ],
    transactions: [], checks: [], billings: [], budgets: [], advances: [],
    guarantees: [], recurring: [], labor: [], boqItems: [], changeOrders: [],
    retentionReleases: [], materials: [], stockMoves: [], purchaseOrders: [],
    goodsReceipts: [], auditLog: [], attachments: [], chartAccounts: []
  };
}
function tx(id, kind, amount, alloc, extra) {
  return Object.assign({
    id, kind, date: '2026-12-19', voucherNo: id.toUpperCase(),
    description: 'حركة اختبار', responsible: 'حامد', category: alloc.category || 'عام',
    lines: [{ accountId: 'cash', method: 'كاش', amount }],
    allocations: [Object.assign({ partyId: null, projectId: null,
      billingId: null, category: 'عام', amount }, alloc)],
    cancelled: false
  }, extra || {});
}

test('v25 استحقاقات موحدة: كل الأنواع، متأخر وقريب، بلا مرحّل أو مكرر', () => {
  const s = baseState();
  s.billings = [
    { id: 'b-client', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
      number: 'م-1', gross: 10000, net: 10000, date: '2026-12-01', dueDate: '2026-12-18', status: 'open' },
    { id: 'b-supplier', kind: 'supplier_invoice', partyId: 'supplier1', projectId: 'p1',
      number: 'ف-1', gross: 5000, net: 5000, date: '2026-12-10', dueDate: '2026-12-25', status: 'open' },
    { id: 'b-contractor', kind: 'contractor_cert', partyId: 'contractor1', projectId: 'p1',
      number: 'مق-1', gross: 3000, net: 3000, date: '2026-12-10', dueDate: '2027-01-10', status: 'open' },
    { id: 'b-paid', kind: 'supplier_invoice', partyId: 'supplier1', projectId: 'p1',
      gross: 1000, net: 1000, paid: 1000, date: '2026-12-01', dueDate: '2026-12-01', status: 'paid' }
  ];
  s.transactions = [
    tx('pay-client-part', 'receipt', 2000,
      { partyId: 'client1', projectId: 'p1', billingId: 'b-client', category: 'مستخلصات' }),
    tx('posted-check-tx', 'payment', 1000,
      { partyId: 'supplier1', projectId: 'p1', category: 'شيكات' },
      { sourceRef: { type: 'check', id: 'check-posted' } }),
    tx('posted-labor-tx', 'payment', 800,
      { projectId: 'p1', category: 'أجور عمال' },
      { sourceRef: { type: 'labor', id: 'labor-posted' } }),
    tx('posted-recurring-tx', 'payment', 600,
      { projectId: 'p1', category: 'إيجار' },
      { sourceRef: { type: 'recurring', id: 'rec-posted', periodKey: '2026-12' } })
  ];
  s.checks = [
    { id: 'check-in', direction: 'in', partyId: 'client1', projectId: 'p1',
      checkNo: '101', amount: 4000, dueDate: '2026-12-19', status: 'pending' },
    { id: 'check-out', direction: 'out', partyId: 'supplier1', projectId: 'p1',
      checkNo: '202', amount: 2500, dueDate: '2026-12-27', status: 'pending' },
    { id: 'check-posted', direction: 'out', partyId: 'supplier1', projectId: 'p1',
      amount: 1000, dueDate: '2026-12-19', status: 'pending' },
    { id: 'check-cleared', direction: 'in', partyId: 'client1', projectId: 'p1',
      amount: 9000, dueDate: '2026-12-19', status: 'cleared' },
    { id: 'check-far', direction: 'in', partyId: 'client1', projectId: 'p1',
      amount: 7000, dueDate: '2027-02-01', status: 'pending' }
  ];
  s.advances = [{ id: 'adv1', partyId: 'emp1', projectId: 'p1', amount: 3000,
    settled: 1000, date: '2026-12-01', dueDate: '2026-12-21', voucherNo: 'ADV-1' }];
  s.guarantees = [{ id: 'g1', partyId: 'client1', projectId: 'p1', kind: 'ابتدائي',
    bankName: 'بنك الاختبار', amount: 20000, expiryDate: '2026-12-30' }];
  s.labor = [
    { id: 'labor1', projectId: 'p1', date: '2026-12-19', workers: 2, dailyWage: 500, advances: 200 },
    { id: 'labor-posted', projectId: 'p1', date: '2026-12-19', workers: 1, dailyWage: 800, advances: 0 }
  ];
  s.recurring = [
    { id: 'rec-overdue', name: 'إيجار مكتب', amount: 1200, dayOfMonth: 18,
      projectId: 'p1', category: 'إيجار', active: true },
    { id: 'rec-soon', name: 'إنترنت', amount: 900, dayOfMonth: 25,
      projectId: 'p1', category: 'اتصالات', active: true },
    { id: 'rec-posted', name: 'مرحّل', amount: 600, dayOfMonth: 18,
      projectId: 'p1', category: 'إيجار', active: true },
    { id: 'rec-off', name: 'موقوف', amount: 500, dayOfMonth: 18,
      projectId: 'p1', category: 'إيجار', active: false }
  ];

  const dues = Logic.dueAlerts(s, '2026-12-20', 30);
  const byId = Object.fromEntries(dues.rows.map(r => [r.type + ':' + r.id, r]));
  assert.strictEqual(byId['billing:b-client'].amount, 8000,
    'متبقي المستخلص بعد القبض المرتبط، لا قيمته الكاملة');
  assert.strictEqual(byId['billing:b-client'].status, 'overdue');
  assert.strictEqual(byId['check:check-in'].direction, 'in');
  assert.strictEqual(byId['advance:adv1'].amount, 2000);
  assert.strictEqual(byId['guarantee:g1'].direction, 'none');
  assert.strictEqual(byId['labor:labor1'].amount, 800);
  assert.strictEqual(byId['recurring:rec-overdue'].status, 'overdue');
  assert.strictEqual(byId['projectDelivery:p1'].status, 'soon');
  for (const absent of ['check:check-posted', 'check:check-cleared',
    'check:check-far', 'billing:b-paid', 'labor:labor-posted',
    'recurring:rec-posted', 'recurring:rec-off'])
    assert.ok(!byId[absent], absent + ' لا يظهر');
  assert.deepStrictEqual(dues.totals, {
    count: 11, overdueCount: 4, soonCount: 5,
    overdueIn: 12000, overdueOut: 2000, soonIn: 2000, soonOut: 8400
  });
});

test('v25 مقارنة المشاريع ولوحة المدير من نفس ملخصات المشروع والسيولة', () => {
  const s = baseState();
  s.budgets = [
    { id: 'bud1', projectId: 'p1', category: 'مواد', planned: 120000 },
    { id: 'bud2', projectId: 'p2', category: 'مواد', planned: 130000 }
  ];
  s.billings = [
    { id: 'bc1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
      gross: 150000, net: 150000, date: '2026-12-01', dueDate: '2026-12-10', status: 'open' },
    { id: 'bs1', kind: 'supplier_invoice', partyId: 'supplier1', projectId: 'p1',
      gross: 20000, net: 20000, date: '2026-12-01', dueDate: '2026-12-25', status: 'open' },
    { id: 'bc2', kind: 'client_cert', partyId: 'client1', projectId: 'p2',
      gross: 100000, net: 100000, date: '2026-10-01', dueDate: '2026-10-10', status: 'open' }
  ];
  s.transactions = [
    tx('r1', 'receipt', 90000, { partyId: 'client1', projectId: 'p1', billingId: 'bc1' }),
    tx('pay1', 'payment', 70000,
      { partyId: 'supplier1', projectId: 'p1', category: 'مواد بناء' }),
    tx('pay-old', 'payment', 99999,
      { partyId: 'supplier1', projectId: 'p1', category: 'مصروف قديم' },
      { date: '2026-11-01' }),
    tx('r2', 'receipt', 100000, { partyId: 'client1', projectId: 'p2', billingId: 'bc2' },
      { date: '2026-10-05' }),
    tx('pay2', 'payment', 110000,
      { partyId: 'supplier1', projectId: 'p2', category: 'مواد بناء' },
      { date: '2026-10-06' })
  ];

  const cmp = Logic.projectComparison(s, { includeArchived: true });
  assert.strictEqual(cmp.rows.length, 2, 'المؤرشف داخل المقارنة');
  assert.strictEqual(cmp.rows[0].project.id, 'p1');
  assert.strictEqual(cmp.rows[0].rank, 1);
  assert.strictEqual(cmp.rows[0].expectedProfit,
    Logic.projectSummary(s, 'p1').expectedProfit);
  assert.strictEqual(cmp.rows[0].remainingToCollect, 60000);
  assert.strictEqual(cmp.rows[0].profitMarginPct, 40); // عقد 200 − خطة 120 = 80
  assert.strictEqual(cmp.rows[1].archived, true);
  assert.strictEqual(cmp.rows[1].expectedProfit, -30000);
  assert.strictEqual(cmp.totals.archivedCount, 1);
  assert.strictEqual(cmp.totals.profitableCount, 1);
  assert.strictEqual(cmp.totals.losingCount, 1);
  assert.strictEqual(Logic.projectComparison(s, { includeArchived: false }).rows.length, 1);

  const mgr = Logic.managerDashboard(s, '2026-12-20');
  const dash = Logic.dashboardSummary(s, '2026-12-20');
  assert.strictEqual(mgr.liquidity, dash.totals.liquidity);
  assert.strictEqual(mgr.liquidity, Logic.totalLiquidity(s));
  assert.strictEqual(mgr.cumulative30,
    dash.forecast.rows.find(r => r.key === 'd30').cumulative);
  assert.ok(mgr.overdueClients.total >= 60000);
  assert.strictEqual(mgr.topExpenseCategories[0].label, 'مواد بناء');
  assert.strictEqual(mgr.topExpenseCategories[0].amount, 70000,
    'أعلى مصروفات آخر 30 يوم فقط، والقديم 99,999 خارجها');
  assert.strictEqual(mgr.topExpenseProjects[0].id, 'p1');
  assert.strictEqual(mgr.comparison.totals.archivedCount, 1);
});

test('v25 استيراد بنود الخطة: معاينة وجديد وتكرار وتحديث وخطأ', () => {
  const projects = baseState().projects;
  const existing = [{ id: 'bud-old', projectId: 'p1', category: 'مواد بناء',
    planned: 50000, notes: 'قديم' }];
  const rows = [
    ['المشروع', 'كود المشروع', 'بند الخطة', 'التكلفة المخططة (جنيه)', 'ملاحظات'],
    ['مشروع جاري', 'P-1001', 'أجور عمال', 30000, 'جديد'],
    ['مشروع جاري', 'P-1001', 'أجور عمال', 31000, 'تكرار ملف'],
    ['مشروع جاري', 'P-1001', 'مواد بناء', 55000, ''],
    ['مشروع مش موجود', 'P-9999', 'نقل', 1000, ''],
    ['مشروع منتهي', 'P-1001', 'نقل', 1000, 'كود واسم مختلفين'],
    ['مشروع جاري', 'P-1001', 'بند صفر', 0, '']
  ];
  const skip = DataTransfer.planBudgetImport({ rows, projects,
    existingBudgets: existing, duplicateMode: 'skip', idFactory: () => 'bud-new' });
  assert.strictEqual(skip.ok, true);
  assert.deepStrictEqual(skip.preview.map(r => r.status),
    ['new', 'duplicate', 'duplicate', 'error', 'error', 'error']);
  assert.strictEqual(skip.summary.new, 1);
  assert.strictEqual(skip.summary.duplicates, 2);
  assert.strictEqual(skip.summary.errors, 3);
  assert.strictEqual(skip.itemsToSave[0].id, 'bud-new');

  const update = DataTransfer.planBudgetImport({ rows, projects,
    existingBudgets: existing, duplicateMode: 'update', idFactory: () => 'bud-new2' });
  assert.strictEqual(update.summary.updates, 1);
  const updated = update.itemsToSave.find(x => x.id === 'bud-old');
  assert.strictEqual(updated.planned, 55000);
  assert.strictEqual(updated.notes, 'قديم', 'الخلية الفاضية لا تمسح القديم');
  assert.deepStrictEqual(DataTransfer.genericTemplateRows('budgets')[0],
    ['المشروع', 'كود المشروع', 'بند الخطة', 'التكلفة المخططة (جنيه)', 'ملاحظات']);
});

test('v25 استيراد دليل الحسابات من شكل التصدير: نظامي وجديد وتكرار وخطأ', () => {
  const existing = [{ id: 'chart-old', code: '6010', name: 'مصروفات نقل',
    type: 'expense', parentCode: '', active: true, notes: 'قديم' }];
  const rows = [
    ['الكود', 'اسم الحساب', 'التصنيف', 'الحساب الرئيسي', 'الحالة', 'ملاحظات',
      'النوع', 'مدين', 'دائن', 'الرصيد'],
    ['6010', 'نقل ومعدات', 'مصروفات', '', 'نشط', '', 'expense', 10, 0, 10],
    ['1010', 'الخزينة الرئيسية', 'أصول', '', 'نشط', '', 'asset', 100, 0, 100],
    ['6020', 'صيانة معدات', 'مصروفات', '6010', 'معطل', 'جديد', 'expense', 0, 0, 0],
    ['6020', 'تكرار', 'مصروفات', '', 'نشط', '', 'expense', 0, 0, 0],
    ['6030', 'رئيسي غلط', 'مصروفات', '9999', 'نشط', '', 'expense', 0, 0, 0],
    ['كود غلط', 'اسم', 'تصنيف غلط', '', 'نشط', '', '', 0, 0, 0]
  ];
  const opts = { rows, existingChartAccounts: existing,
    systemCodes: Logic.CHART.map(c => c.code) };
  const skip = DataTransfer.planChartImport(Object.assign({}, opts,
    { duplicateMode: 'skip' }));
  assert.deepStrictEqual(skip.preview.map(r => r.status),
    ['duplicate', 'duplicate', 'new', 'duplicate', 'error', 'error']);
  assert.match(skip.preview[1].warnings.join(' '), /حساب نظامي/);
  assert.strictEqual(skip.itemsToSave[0].active, false);

  const update = DataTransfer.planChartImport(Object.assign({}, opts,
    { duplicateMode: 'update' }));
  assert.strictEqual(update.summary.updates, 2);
  assert.strictEqual(update.itemsToSave.find(x => x.code === '6010').notes, 'قديم');
  const system = update.itemsToSave.find(x => x.code === '1010');
  assert.strictEqual(system.name, 'الخزينة الرئيسية');
  assert.match(update.preview[1].warnings.join(' '), /كوده ثابت/);
});

test('v25 صلاحيات أدق: ترحيل قديم وفصل تصدير واستيراد وطباعة واعتماد', () => {
  const migrated = Logic.normalizePermissions({
    clients: { view: true, create: false, edit: false, delete: false },
    projects: { view: true, create: true, edit: true, delete: false },
    vouchers: { view: false, create: false, edit: false, delete: false }
  });
  assert.deepStrictEqual(migrated.clients, { view: true, create: false,
    edit: false, delete: false, export: true, import: false, print: true,
    approve: false });
  assert.strictEqual(migrated.projects.import, true, 'الاستيراد من التسجيل القديم');
  assert.strictEqual(migrated.projects.approve, true, 'الاعتماد من التعديل القديم');
  assert.deepStrictEqual(migrated.vouchers, { view: false, create: false,
    edit: false, delete: false, export: false, import: false, print: false,
    approve: false });

  const fresh = Logic.defaultUserPermissions();
  assert.strictEqual(fresh.clients.export, true);
  assert.strictEqual(fresh.clients.print, true);
  assert.strictEqual(fresh.clients.import, false);
  assert.strictEqual(fresh.clients.approve, false);
  assert.deepStrictEqual(Logic.actionPermissions('recordExport',
    { section: 'clients' }), [['clients', 'export']]);
  assert.deepStrictEqual(Logic.actionPermissions('recordPrint',
    { section: 'vouchers' }), [['vouchers', 'print']]);
  assert.deepStrictEqual(Logic.actionPermissions('importBudgets',
    { duplicateMode: 'update' }), [['projects', 'import'], ['projects', 'edit']]);
  assert.deepStrictEqual(Logic.actionPermissions('importChartAccounts',
    { duplicateMode: 'skip' }), [['accountant', 'import']]);
  assert.ok(Logic.actionPermissions('saveChangeOrder',
    { item: { status: 'approved' } }, true)
    .some(x => x[0] === 'projects' && x[1] === 'approve'));
  assert.ok(Logic.actionPermissions('selectQuotation', {})
    .some(x => x[0] === 'purchasing' && x[1] === 'approve'));
  assert.ok(Logic.actionPermissions('purchaseRequestStatus',
    { status: 'approved' })
    .some(x => x[0] === 'purchasing' && x[1] === 'approve'));
});

test('v25 سجل حركة ومرفقات ونسخ: آخر تعديل وأقسام المرفقات وعدد الاحتفاظ', () => {
  const s = baseState();
  s.auditLog = [
    { id: 'a1', entityType: 'transaction', entityId: 't1', action: 'create',
      actor: 'أحمد', at: '2026-12-20T10:00:00.000Z', label: 'سند' },
    { id: 'a2', entityType: 'transaction', entityId: 't1', action: 'update',
      actor: 'سارة', at: '2026-12-20T11:00:00.000Z', label: 'سند' },
    { id: 'a3', entityType: 'advance', entityId: 'adv1', action: 'update',
      actor: 'أحمد', at: '2026-12-20T12:00:00.000Z', label: 'سلفة' }
  ];
  assert.deepStrictEqual(Logic.auditTrailFor(s, 'transaction', 't1').map(a => a.id),
    ['a2', 'a1']);
  assert.strictEqual(Logic.lastAuditFor(s, 'advanceSettlement', 'adv1').actor, 'أحمد');
  assert.strictEqual(Logic.attachmentSection('party', 'client'), 'clients');
  assert.strictEqual(Logic.attachmentSection('party', 'worker'), 'workers');
  assert.strictEqual(Logic.attachmentSection('check'), 'checks');
  assert.strictEqual(Logic.attachmentSection('advance'), 'advances');
  assert.strictEqual(Logic.attachmentSection('guarantee'), 'guarantees');
  assert.strictEqual(Logic.attachmentSection('goodsReceipt'), 'purchasing');
  assert.strictEqual(Logic.attachmentSection('purchaseOrder'), 'purchasing');
  for (const t of ['project', 'billing', 'transaction', 'party', 'check',
    'advance', 'guarantee', 'goodsReceipt', 'purchaseOrder'])
    assert.ok(Logic.ATTACHMENT_ENTITY_TYPES.includes(t), t);
  assert.strictEqual(Logic.normalizeBackupKeep(0), 1);
  assert.strictEqual(Logic.normalizeBackupKeep(999), 365);
  assert.deepStrictEqual(Logic.backupScheduleOf({ backupSchedule:
    { mode: 'daily', folder: 'E:\\Backup', keep: 14 } }),
    { mode: 'daily', folder: 'E:\\Backup', keep: 14, encrypt: true });
});

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v25-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  return { db, dir, call };
}

test('v25 تكامل DB: استيراد خطة ودليل مع نسخة أمان وتدقيق وتحديث', () => {
  const { dir, call } = freshDb();
  const state = call('getState').state;
  const project = state.projects[0];
  assert.ok(project, 'بيانات تجريبية فيها مشروع');
  const projectCode = Logic.projectCodeOf(state, project);
  let r = call('importBudgets', { duplicateMode: 'skip', fileName: 'خطة.xlsx',
    rows: [
      ['المشروع', 'كود المشروع', 'بند الخطة', 'التكلفة المخططة (جنيه)', 'ملاحظات'],
      [project.name, projectCode, 'بند مستورد v25', 12345, 'من Excel'],
      [project.name, projectCode, 'بند مستورد v25', 99999, 'تكرار'],
      ['مشروع وهمي', 'P-9999', 'خطأ', 100, '']
    ] });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.imported, 1);
  assert.match(r.backupName, /pre-budget-import/);
  assert.ok(fs.existsSync(path.join(dir, 'backups', r.backupName)));
  const imported = r.state.budgets.find(b => b.category === 'بند مستورد v25');
  assert.strictEqual(imported.planned, 12345);
  assert.ok(r.state.auditLog.some(a => a.action === 'import' &&
    /بنود خطة/.test(a.label) && /خطة\.xlsx/.test(a.label)));

  r = call('importBudgets', { duplicateMode: 'update', fileName: 'خطة2.xlsx',
    rows: [
      ['المشروع', 'كود المشروع', 'بند الخطة', 'التكلفة المخططة (جنيه)', 'ملاحظات'],
      [project.name, projectCode, 'بند مستورد v25', 15000, '']
    ] });
  assert.strictEqual(r.ok, true, r.error);
  const updated = r.state.budgets.find(b => b.id === imported.id);
  assert.strictEqual(updated.planned, 15000);
  assert.strictEqual(updated.notes, 'من Excel');

  r = call('importChartAccounts', { duplicateMode: 'update',
    fileName: 'دليل.xlsx', rows: [
      ['الكود', 'اسم الحساب', 'التصنيف', 'الحساب الرئيسي', 'الحالة', 'ملاحظات'],
      ['6099', 'مصروفات اختبار v25', 'مصروفات', '', 'نشط', 'جديد'],
      ['1010', 'الخزينة بعد الاستيراد', 'أصول', '', 'نشط', 'نظامي'],
      ['6099', 'تكرار', 'مصروفات', '', 'نشط', ''],
      ['6100', 'خطأ رئيسي', 'مصروفات', '9999', 'نشط', '']
    ] });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.imported, 2);
  assert.match(r.backupName, /pre-chart-import/);
  assert.ok(r.state.chartAccounts.some(a => a.code === '6099' &&
    a.name === 'مصروفات اختبار v25'));
  assert.ok(r.state.chartAccounts.some(a => a.code === '1010' &&
    a.name === 'الخزينة بعد الاستيراد'));
  assert.ok(r.state.auditLog.some(a => a.action === 'import' &&
    /دليل حسابات/.test(a.label)));
});

test('v25 تكامل DB: مرفقات جهة وشيك وسلفة وضمان وطباعة رسمية مدققة', () => {
  const { call } = freshDb();
  let state = call('getState').state;
  const project = state.projects[0];
  const client = state.parties.find(p => p.kind === 'client');
  const supplier = state.parties.find(p => p.kind === 'supplier');
  const employee = state.parties.find(p => p.kind === 'employee') || client;
  const account = state.accounts[0];
  let r = call('saveCheck', { item: { id: 'v25-check', direction: 'out',
    partyId: supplier.id, projectId: project.id, accountId: account.id,
    amount: 1000, checkNo: 'V25', date: '2026-12-20',
    dueDate: '2026-12-25', status: 'pending' } });
  assert.strictEqual(r.ok, true, r.error);
  r = call('saveAdvance', { item: { id: 'v25-advance', partyId: employee.id,
    projectId: project.id, accountId: account.id, paymentMethod: 'كاش',
    cashPosted: true, date: '2026-12-20', dueDate: '2026-12-27',
    amount: 2000, settled: 0, purpose: 'عهدة اختبار' } });
  assert.strictEqual(r.ok, true, r.error);
  r = call('saveGuarantee', { item: { id: 'v25-guarantee', kind: 'ابتدائي',
    projectId: project.id, partyId: client.id, bankName: 'بنك',
    amount: 3000, cover: 0, commission: 0, issueDate: '2026-12-20',
    expiryDate: '2027-01-10', status: 'ساري', notes: '' } });
  assert.strictEqual(r.ok, true, r.error);

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
  for (const [entityType, entityId] of [
    ['party', client.id], ['check', 'v25-check'],
    ['advance', 'v25-advance'], ['guarantee', 'v25-guarantee']
  ]) {
    r = call('addAttachment', { entityType, entityId,
      name: 'فاتورة-' + entityType + '.png', mime: 'image/png',
      size: 4, dataBase64: png });
    assert.strictEqual(r.ok, true, entityType + ': ' + r.error);
    assert.ok(r.state.attachments.some(a => a.id === r.attachmentId &&
      a.entityType === entityType && a.entityId === entityId));
    const opened = call('openAttachment', { id: r.attachmentId });
    assert.strictEqual(opened.ok, true, opened.error);
    assert.strictEqual(opened.dataBase64, png);
  }
  r = call('addAttachment', { entityType: 'party', entityId: 'مش-موجود',
    name: 'x.png', mime: 'image/png', size: 4, dataBase64: png });
  assert.strictEqual(r.ok, false);

  const txRow = call('getState').state.transactions[0];
  r = call('recordPrint', { section: 'vouchers', title: 'سند قبض رسمي',
    entityType: 'transaction', entityId: txRow && txRow.id,
    details: 'رقم ' + (txRow && txRow.voucherNo) });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.state.auditLog.some(a => a.action === 'print' &&
    /سند قبض رسمي/.test(a.label)));
});

test('v25 تكامل DB: نسخ يومي لمجلد مختار واحتفاظ وتنظيف آمن وحالة ظاهرة', () => {
  const { dir, call } = freshDb();
  assert.strictEqual(call('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' }).ok, true);
  const folder = path.join(dir, 'flash-backup');
  fs.mkdirSync(folder, { recursive: true });
  for (const name of [
    'backup-20261217-010000-scheduled.json',
    'backup-20261218-010000-scheduled.json',
    'backup-20261219-010000-scheduled.json',
    'ملف-المستخدم.txt'
  ]) fs.writeFileSync(path.join(folder, name), '{}');
  let r = call('saveSettings', { settings: { backupSchedule:
    { mode: 'daily', folder, keep: 2 } } });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual(r.state.settings.backupSchedule,
    { mode: 'daily', folder, keep: 2, encrypt: true });
  r = call('runScheduledBackup', { force: true });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.backupPath.startsWith(folder));
  const names = fs.readdirSync(folder);
  assert.strictEqual(names.filter(n =>
    /^backup-\d{8}-\d{6}-scheduled\.json$/.test(n)).length, 2);
  assert.ok(names.includes('ملف-المستخدم.txt'),
    'التنظيف لا يمس ملفات المستخدم الأخرى');
  {
    const st = call('getState').state;
    assert.ok(st.settings.lastScheduledBackupAt);
    assert.strictEqual(st.settings.lastScheduledBackupPath, r.backupPath);
    assert.strictEqual(st.settings.lastScheduledBackupError, '');
  }
});

test('v25 تكامل DB: مستخدم عرض فقط لا يصدّر ولا يستورد ولا يطبع ولا يعتمد', () => {
  const { call } = freshDb();
  assert.strictEqual(call('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' }).ok, true);
  const permissions = Logic.defaultUserPermissions();
  for (const section of Object.keys(permissions)) {
    permissions[section] = { view: true, create: false, edit: false,
      delete: false, export: false, import: false, print: false, approve: false };
  }
  let r = call('saveUser', { item: { id: 'viewer-v25', name: 'مشاهد فقط',
    username: 'viewer', active: true, permissions }, password: 'viewer123' });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(call('logout').ok, true);
  r = call('login', { userId: 'viewer-v25', password: 'viewer123' });
  assert.strictEqual(r.ok, true, r.error);
  const project = r.state.projects[0];
  for (const [action, data] of [
    ['recordExport', { section: 'clients', title: 'عملاء' }],
    ['recordPrint', { section: 'vouchers', title: 'سند' }],
    ['importBudgets', { duplicateMode: 'skip', rows: [
      ['المشروع', 'كود المشروع', 'بند الخطة', 'التكلفة المخططة (جنيه)'],
      [project.name, Logic.projectCodeOf(r.state, project), 'ممنوع', 100]
    ] }],
    ['importChartAccounts', { duplicateMode: 'skip', rows: [
      ['الكود', 'اسم الحساب', 'التصنيف'], ['6098', 'ممنوع', 'مصروفات']
    ] }]
  ]) {
    const denied = call(action, data);
    assert.strictEqual(denied.ok, false, action + ' لازم يتمنع');
    assert.match(denied.error, /صلاحيتك/);
  }
});

test('v25 نسخة المتصفح: نفس الاستيراد والمرفقات والطباعة والنسخ المجدول', async () => {
  const storage = new Map();
  const downloads = [];
  const context = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder, btoa, atob,
    crypto: require('crypto').webcrypto,
    localStorage: {
      getItem: (k) => storage.has(k) ? storage.get(k) : null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    Blob: class Blob { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} },
    document: {
      body: { appendChild: () => {} },
      createElement: () => ({ click() { downloads.push(this.download); },
        remove() {} })
    }
  };
  context.window = context;
  context.self = context;
  vm.createContext(context);
  for (const file of ['src/shared/logic.js', 'src/shared/data-transfer.js',
    'src/browser/browser-api.js'])
    vm.runInContext(read(file), context, { filename: file });
  const call = (action, data) => context.window.api.call(action, data || {});
  let r = await call('getState');
  assert.strictEqual(r.ok, true, r.error);
  const project = r.state.projects[0];
  const client = r.state.parties.find(p => p.kind === 'client');
  const code = context.Logic.projectCodeOf(r.state, project);

  r = await call('importBudgets', { duplicateMode: 'skip',
    fileName: 'خطة-متصفح.xlsx', rows: [
      ['المشروع', 'كود المشروع', 'بند الخطة', 'التكلفة المخططة (جنيه)'],
      [project.name, code, 'بند متصفح v25', 7777]
    ] });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.imported, 1);
  assert.ok(downloads.some(n => /نسخة-أمان/.test(n)),
    'نسخة أمان تنزل قبل استيراد المتصفح');
  assert.ok(r.state.budgets.some(b => b.category === 'بند متصفح v25'));

  r = await call('importChartAccounts', { duplicateMode: 'skip',
    fileName: 'دليل-متصفح.xlsx', rows: [
      ['الكود', 'اسم الحساب', 'التصنيف', 'الحساب الرئيسي', 'الحالة'],
      ['6097', 'حساب متصفح v25', 'مصروفات', '', 'نشط']
    ] });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.state.chartAccounts.some(a => a.code === '6097'));

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
  r = await call('addAttachment', { entityType: 'party', entityId: client.id,
    name: 'صورة-فاتورة.png', mime: 'image/png', size: 4, dataBase64: png });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.state.attachments.some(a => a.entityType === 'party'));

  r = await call('recordPrint', { section: 'vouchers',
    title: 'سند صرف رسمي', entityType: 'transaction', entityId: 'x' });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.state.auditLog.some(a => a.action === 'print'));

  r = await call('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' });
  assert.strictEqual(r.ok, true, r.error);
  r = await call('saveSettings', { settings: { backupSchedule:
    { mode: 'daily', folder: '', keep: 9 } } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.state.settings.backupSchedule.keep, 9);
  const beforeDownloads = downloads.length;
  r = await call('runScheduledBackup', { force: true });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(downloads.length > beforeDownloads,
    'المتصفح ينزّل النسخة المجدولة كملف');
  assert.ok(r.state.settings.lastScheduledBackupAt);
  assert.ok(r.state.settings.lastScheduledBackupPath);
});
