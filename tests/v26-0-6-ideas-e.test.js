'use strict';
/* حزمة E (أفكار تطوير 26.0.5): لوحة الموقع النهاردة، تكلفة
 * فعلية مقابل مقايسة وخطة بندًا بندًا وإنجاز مالي، ملخص
 * تنبيهات الأسبوع، وطلب شراء مربوط بالمخزن وبند مقايسة.
 * كلها قراءة/ربط اختياري بلا تغيير سير عمل أو أرقام محاسبية. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Logic = require('../src/shared/logic');

const TODAY = '2026-12-20';
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function baseState() {
  return {
    settings: { companyName: 'شركة الاختبار', deliveryAlertDays: 30 },
    accounts: [{ id: 'cash', name: 'الخزينة', type: 'cash', openingBalance: 500000 }],
    parties: [
      { id: 'client1', kind: 'client', name: 'عميل أ', code: 'CLI-0001' },
      { id: 'supplier1', kind: 'supplier', name: 'مورد أ', code: 'SUP-0001' }
    ],
    projects: [
      { id: 'p1', name: 'برج النرجس', code: 'P-1001', clientId: 'client1',
        status: 'active', endDate: '2026-12-25' },
      { id: 'p2', name: 'مشروع هادي', code: 'P-1002', status: 'active' }
    ],
    transactions: [], checks: [], billings: [], budgets: [], advances: [],
    guarantees: [], recurring: [], labor: [], boqItems: [], changeOrders: [],
    retentionReleases: [], materials: [], stockMoves: [],
    purchaseRequests: [], quotations: [], purchaseOrders: [],
    goodsReceipts: [], auditLog: [], attachments: [], chartAccounts: [],
    journal: [], openingEntries: [], manualEntries: []
  };
}
function richState() {
  const s = baseState();
  s.boqItems = [
    { id: 'boq1', projectId: 'p1', description: 'خرسانة مسلحة', unit: 'م3',
      quantity: 100, unitPrice: 1000 },
    { id: 'boq2', projectId: 'p1', description: 'محارة', unit: 'م2',
      quantity: 10, unitPrice: 5000 }
  ];
  s.budgets = [
    { id: 'bud1', projectId: 'p1', category: 'مواد ومشتريات', planned: 20000 },
    { id: 'bud2', projectId: 'p1', category: 'أجور عمال', planned: 5000 }
  ];
  s.materials = [
    { id: 'cement', name: 'أسمنت', code: 'MAT-0001', unit: 'شيكارة', minQty: 80 },
    { id: 'steel', name: 'حديد', code: 'MAT-0002', unit: 'طن', minQty: 1 }
  ];
  s.stockMoves = [
    { id: 'mv-in', kind: 'in', materialId: 'cement', locationId: 'main',
      date: '2026-12-18', qty: 100, unitPrice: 200, amount: 20000 },
    { id: 'mv-issue', kind: 'issue', materialId: 'cement', locationId: 'main',
      projectId: 'p1', boqItemId: 'boq1', date: TODAY, qty: 30, amount: 6000 },
    { id: 'mv-return', kind: 'return', materialId: 'cement', locationId: 'main',
      projectId: 'p1', boqItemId: 'boq1', date: TODAY, qty: 5, amount: 1000 }
  ];
  s.billings = [
    { id: 'cert1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
      number: 'م-1', date: TODAY, dueDate: '2026-12-18', gross: 40000,
      net: 40000, status: 'open',
      certLines: [{ boqItemId: 'boq1', currentQty: 40, unitPrice: 1000 }] },
    { id: 'inv1', kind: 'supplier_invoice', partyId: 'supplier1', projectId: 'p1',
      number: 'ف-1', date: '2026-12-15', dueDate: '2026-12-23', gross: 9000,
      net: 9000, status: 'open' }
  ];
  s.transactions = [{
    id: 'tx1', kind: 'payment', date: TODAY, voucherNo: 'ص-1',
    description: 'أجور', category: 'أجور عمال',
    lines: [{ accountId: 'cash', method: 'كاش', amount: 7000 }],
    allocations: [{ partyId: null, projectId: 'p1', billingId: null,
      category: 'أجور عمال', amount: 7000 }],
    cancelled: false
  }, {
    id: 'tx2', kind: 'receipt', date: TODAY, voucherNo: 'ق-1',
    description: 'تحصيل', category: 'تحصيل',
    lines: [{ accountId: 'cash', method: 'كاش', amount: 15000 }],
    allocations: [{ partyId: 'client1', projectId: 'p1', billingId: 'cert1',
      category: 'تحصيل مستخلص', amount: 15000 }],
    cancelled: false
  }];
  s.labor = [{ id: 'lab1', projectId: 'p1', date: TODAY, workers: 20,
    dailyWage: 500, advances: 2000 }];
  s.checks = [{ id: 'chk1', direction: 'out', partyId: 'supplier1',
    projectId: 'p1', checkNo: '55', amount: 3000, dueDate: TODAY,
    status: 'pending' }];
  s.purchaseRequests = [{ id: 'pr1', number: 'طلب شراء-0001', projectId: 'p1',
    date: '2026-12-19', neededDate: '2026-12-19', status: 'approved',
    lines: [{ materialId: 'cement', description: 'أسمنت', unit: 'شيكارة',
      qty: 80, boqItemId: 'boq1', boqDescription: 'خرسانة مسلحة' }] }];
  s.quotations = [{ id: 'q1', requestId: 'pr1', supplierId: 'supplier1',
    date: TODAY, validUntil: '2026-12-24', status: 'received',
    lines: [{ materialId: 'cement', description: 'أسمنت', unit: 'شيكارة',
      qty: 80, unitPrice: 210, total: 16800, boqItemId: 'boq1' }],
    total: 16800 }];
  s.purchaseOrders = [{ id: 'po1', number: 'أمر-1', requestId: 'pr-other',
    quotationId: 'q-other', supplierId: 'supplier1', projectId: 'p1',
    date: '2026-12-15', expectedDate: TODAY, status: 'open', total: 10000,
    lines: [{ materialId: 'steel', description: 'حديد', unit: 'طن',
      qty: 2, unitPrice: 5000, total: 10000 }] }];
  return s;
}

test('E1 لوحة الموقع النهاردة: عمالة ونقدية ومواد ومتابعة لكل مشروع', () => {
  const d = Logic.siteToday(richState(), TODAY);
  const p1 = d.rows.find(r => r.projectId === 'p1');
  const p2 = d.rows.find(r => r.projectId === 'p2');
  assert.strictEqual(p1.workersToday, 20);
  assert.strictEqual(p1.laborGrossToday, 10000);
  assert.strictEqual(p1.laborNetDueToday, 8000);
  assert.strictEqual(p1.cashInToday, 15000);
  assert.strictEqual(p1.cashOutToday, 7000);
  assert.strictEqual(p1.netCashToday, 8000);
  assert.strictEqual(p1.stockIssueToday, 6000);
  assert.strictEqual(p1.stockReturnToday, 1000);
  assert.strictEqual(p1.netMaterialsToday, 5000);
  assert.strictEqual(p1.billingsToday, 1);
  assert.strictEqual(p1.certifiedInToday, 40000);
  assert.strictEqual(p1.checksDueTodayCount, 1);
  assert.strictEqual(p1.checksDueTodayOut, 3000);
  assert.strictEqual(p1.prNeededCount, 1);
  assert.strictEqual(p1.poDueCount, 1);
  assert.strictEqual(p1.poDueRemaining, 10000);
  assert.strictEqual(p1.hasActivityToday, true);
  assert.strictEqual(p2.hasActivityToday, false);
  assert.strictEqual(d.totals.workersToday, 20);
  assert.strictEqual(d.totals.lowStockCount, 2); /* أسمنت 75 < 80 وحديد صفر < 1 */
  /* نقدي اليوم من السندات فقط — صرف المواد لا يدخل النقدي */
  assert.strictEqual(d.totals.cashOutToday, 7000);
});

test('E2 خطة بندًا بندًا: نسبة حقيقية بلا قص وتجاوز وحالة', () => {
  const plan = Logic.budgetPlanSummary(richState(), 'p1');
  const wages = plan.lines.find(l => l.category === 'أجور عمال');
  const mats = plan.lines.find(l => l.category === 'مواد ومشتريات');
  assert.strictEqual(mats.planned, 20000);
  assert.strictEqual(mats.actual, 14000); /* فاتورة مورد 9000 + مواد مصروفة صافية 5000 */
  assert.strictEqual(mats.pctRaw, 70);
  assert.strictEqual(mats.status, 'ok');
  assert.strictEqual(wages.actual, 17000); /* سند أجور 7000 + يومية غير مرحلة 10000 */
  assert.ok(wages.pctRaw > 100, 'النسبة الحقيقية تعدي 100: ' + wages.pctRaw);
  assert.strictEqual(wages.pct, 100); /* شريط التقدم مقصوص كما كان */
  assert.strictEqual(wages.status, 'over');
  assert.strictEqual(wages.overrun, wages.actual - wages.planned);
  assert.strictEqual(plan.overCount, 1);
  assert.strictEqual(plan.totalOverrun, wages.overrun);
});

test('E2 مقايسة بندًا بندًا: إنجاز مالي ومواد مربوطة وغير مربوطة صريحة', () => {
  const s = richState();
  const d = Logic.projectCostVsBoq(s, 'p1');
  assert.strictEqual(d.totals.boqTotal, 150000);
  assert.strictEqual(d.totals.executedValue, 40000);
  assert.strictEqual(d.totals.financialProgressPct, 26.7);
  assert.strictEqual(d.totals.certified, 40000);
  assert.strictEqual(d.totals.received, 15000);
  assert.strictEqual(d.totals.collectionPctOfCertified, 37.5);
  const boq1 = d.rows.find(r => r.id === 'boq1');
  assert.strictEqual(boq1.pct, 40);
  assert.strictEqual(boq1.linkedMaterialsCost, 5000); /* صرف 6000 − مرتجع 1000 */
  assert.strictEqual(boq1.linkedMaterialsPctOfExecuted, 12.5);
  const boq2 = d.rows.find(r => r.id === 'boq2');
  assert.strictEqual(boq2.linkedMaterialsCost, 0);
  /* التكلفة الفعلية من ملخص المشروع نفسه، والمربوط + غير
   * المربوط = الكلي بالقرش بلا توزيع مخترع */
  assert.strictEqual(d.totals.actualCost, Logic.projectSummary(s, 'p1').actualCost);
  assert.strictEqual(
    Math.round((d.totals.linkedMaterialsCost + d.totals.unlinkedActualCost) * 100),
    Math.round(d.totals.actualCost * 100));
  assert.strictEqual(d.totals.marginOnExecuted,
    Math.round((40000 - d.totals.actualCost) * 100) / 100);
});

test('E3 ملخص الأسبوع: متأخر لوحده و7 أيام باليوم والنوع بلا ازدواج', () => {
  const d = Logic.weeklyAlertsDigest(richState(), TODAY);
  assert.strictEqual(d.until, '2026-12-27');
  /* مستخلص العميل مستحق 18 (متأخر، داخل) وشيك اليوم وفاء
   * المورد 23 (خارج) — المبالغ من dueAlerts وحدها */
  assert.strictEqual(d.totals.overdueIn, 25000); /* 40000 − تحصيل 15000 */
  assert.ok(d.totals.weekOut >= 12000); /* شيك 3000 + فاتورة 9000 */
  assert.strictEqual(d.byDay.length, 8);
  assert.strictEqual(d.byDay[0].date, TODAY);
  assert.ok(d.byDay[3].amountOut >= 9000); /* 23 ديسمبر */
  const billing = d.byType.find(t => t.type === 'billing');
  assert.ok(billing && billing.count >= 2);
  assert.strictEqual(d.extras.lowStockCount, 2);
  assert.strictEqual(d.extras.prNeededCount, 1);
  assert.strictEqual(d.extras.prOverdueCount, 1);
  assert.strictEqual(d.extras.poDueCount, 1);
  assert.strictEqual(d.extras.quotesExpiringCount, 1);
  const dues = Logic.dueAlerts(richState(), TODAY, 7);
  assert.strictEqual(d.totals.overdueCount + d.totals.weekCount, dues.rows.length);
});

test('E5 طلب شراء: رصيد وعجز وحد تنبيه وبند مقايسة', () => {
  const info = Logic.purchaseRequestStockInfo(richState(), 'pr1');
  assert.strictEqual(info.lines[0].balanceQty, 75); /* 100 − 30 + 5 */
  assert.strictEqual(info.lines[0].siteQty, 0);
  assert.strictEqual(info.lines[0].shortageQty, 5);
  assert.strictEqual(info.lines[0].status, 'partial');
  assert.strictEqual(info.lines[0].lowStock, true);
  assert.strictEqual(info.lines[0].boqDescription, 'خرسانة مسلحة');
  assert.strictEqual(info.summary.boqLinkedCount, 1);
  assert.strictEqual(Logic.purchaseRequestStockInfo(richState(), 'nope'), null);
});

test('E5 ربط بند المقايسة يتحقق ويتنقل طلبًا فعرضًا فأمر توريد', () => {
  const s = richState();
  const ok = Logic.validatePurchaseRequest(s, {
    projectId: 'p1', date: TODAY, status: 'draft',
    lines: [{ materialId: 'cement', description: 'أسمنت', unit: 'شيكارة',
      qty: 10, boqItemId: 'boq2' }]
  });
  assert.ok(!ok.error, ok.error);
  assert.strictEqual(ok.item.lines[0].boqItemId, 'boq2');
  assert.strictEqual(ok.item.lines[0].boqDescription, 'محارة');
  const wrongProject = Logic.validatePurchaseRequest(s, {
    projectId: 'p2', date: TODAY, status: 'draft',
    lines: [{ materialId: 'cement', description: 'أسمنت', unit: 'شيكارة',
      qty: 10, boqItemId: 'boq1' }]
  });
  assert.match(wrongProject.error, /مش موجود في مقايسة المشروع/);
  const noProject = Logic.validatePurchaseRequest(s, {
    date: TODAY, status: 'draft',
    lines: [{ materialId: 'cement', description: 'أسمنت', unit: 'شيكارة',
      qty: 10, boqItemId: 'boq1' }]
  });
  assert.match(noProject.error, /اختار مشروع الطلب/);
  const quote = Logic.validateQuotation(s, {
    requestId: 'pr1', supplierId: 'supplier1', date: TODAY,
    lines: [{ materialId: 'cement', description: 'أسمنت', unit: 'شيكارة',
      qty: 80, unitPrice: 210, boqItemId: 'boq1',
      boqDescription: 'خرسانة مسلحة' }]
  });
  assert.ok(!quote.error, quote.error);
  assert.strictEqual(quote.item.lines[0].boqItemId, 'boq1');
  s.quotations.push(Object.assign({}, quote.item, { id: 'q2', status: 'selected' }));
  const po = Logic.buildPurchaseOrder(s, { quotationId: 'q2', date: TODAY });
  assert.ok(!po.error, po.error);
  assert.strictEqual(po.item.lines[0].boqItemId, 'boq1');
  /* تعديل طلب عليه عروض: تغيير بند المقايسة مقفول زي باقي البنود */
  const edited = JSON.parse(JSON.stringify(s.purchaseRequests[0]));
  edited.lines[0].boqItemId = 'boq2';
  assert.match(Logic.purchaseRequestEditError(s, s.purchaseRequests[0], edited),
    /عروض أسعار/);
});

test('E5 نسخة احتياطية: مرجع بند مقايسة مكسور في طلب شراء يترفض', () => {
  const s = richState();
  s.purchaseRequests[0].lines[0].boqItemId = 'boq-missing';
  const v = Logic.validateImportBackup(
    { app: 'construction-erp', version: 2, state: s });
  assert.strictEqual(v.ok, false);
  assert.ok(v.errors.some(e => /بند مقايسة/.test(e)), v.errors.join(' | '));
});

test('E واجهة: اللوحات مربوطة في الرئيسية والمدير والمواعيد والخطة والمشتريات', () => {
  const app = read('src/renderer/app.js');
  for (const needle of ['الموقع النهاردة', 'siteTodayHtml()',
      'ملخص تنبيهات الأسبوع', 'weeklyDigestHtml()',
      'التكلفة الفعلية مقابل المقايسة', 'نسبة الإنجاز المالي',
      'costVsBoqHtml(pr)', 'budgetPlanSummary(S,pr.id)',
      'على بند مقايسة (اختياري)', 'purchaseRequestStockInfo(S,r)',
      'رصيد المخزن دلوقتي'])
    assert.ok(app.includes(needle), 'ناقص في الواجهة: ' + needle);
});
