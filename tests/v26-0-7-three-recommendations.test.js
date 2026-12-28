'use strict';
/* 26.0.7: أول ثلاث توصيات وافق عليها حامد — اعتماد مستخلصات
 * خفيف، ربط مصروف ببند مقايسة اختياريًا، وتنبيهات أسبوعية
 * وطلبات شراء داخل البرنامج فقط وتنبيه لا منع. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Logic = require('../src/shared/logic');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
  'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
  'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
  'attachments', 'auditLog', 'openingEntries', 'chartAccounts',
  'manualEntries', 'materials', 'stockMoves', 'purchaseRequests',
  'quotations', 'purchaseOrders', 'goodsReceipts'];

function baseState() {
  const s = {
    settings: { companyName: 'شركة اختبار 26.0.7',
      taxRates: { vat: 14, schedule: 8, withholding: 1 },
      idleLockMinutes: 0, dataSchemaVersion: 26,
      paidBaselineRepairV2604: true },
    journal: []
  };
  TABLES.forEach(t => { s[t] = []; });
  s.accounts = [{ id: 'cash', name: 'الخزينة', type: 'cash',
    openingBalance: 500000, active: true }];
  s.parties = [
    { id: 'client', kind: 'client', name: 'عميل', code: 'CLI-0001' },
    { id: 'contractor', kind: 'contractor', name: 'مقاول باطن', code: 'CON-0001' },
    { id: 'landlord', kind: 'supplier', name: 'صاحب مخزن', code: 'SUP-0001' }
  ];
  s.projects = [{ id: 'p1', name: 'برج الاختبار', code: 'P-1001',
    clientId: 'client', status: 'active', contractValue: 150000 }];
  s.boqItems = [
    { id: 'boq1', projectId: 'p1', description: 'خرسانة مسلحة',
      unit: 'م3', quantity: 100, unitPrice: 1000 },
    { id: 'boq2', projectId: 'p1', description: 'محارة',
      unit: 'م2', quantity: 10, unitPrice: 5000 }
  ];
  s.materials = [{ id: 'cement', name: 'أسمنت', code: 'MAT-0001',
    unit: 'شيكارة', minQty: 20 }];
  s.stockMoves = [{ id: 'stock-in', kind: 'in', materialId: 'cement',
    locationId: 'main', date: '2026-12-18', qty: 10,
    unitPrice: 200, amount: 2000 }];
  return s;
}

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v2607-'));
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
  const exported = JSON.parse(ok('exportBackup').json);
  exported.state = baseState();
  ok('importBackup', { json: JSON.stringify(exported) });
  return { call, ok };
}

function freshBrowser() {
  const data = new Map();
  data.set('construction-erp-v1', JSON.stringify(baseState()));
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    Blob, URL, crypto: require('crypto').webcrypto,
    localStorage: {
      getItem: k => data.has(k) ? data.get(k) : null,
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: k => data.delete(k)
    },
    document: {
      createElement: () => ({ click() {}, remove() {}, style: {} }),
      body: { appendChild() {} }
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('src/shared/logic.js'), sandbox);
  vm.runInContext(read('src/shared/data-transfer.js'), sandbox);
  vm.runInContext(read('src/browser/browser-api.js'), sandbox);
  const call = (action, d) => sandbox.window.api.call(action, d || {});
  const ok = async (action, d) => {
    const r = await call(action, d);
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r;
  };
  return { call, ok };
}

test('26.0.7 اعتماد خفيف: مراحل بلا قفز وصلاحيات وتاريخ', () => {
  const legacy = { id: 'b0', status: 'open', net: 1000 };
  assert.strictEqual(Logic.billingApprovalStatusOf(legacy), 'legacy');
  assert.match(Logic.billingApprovalTransitionError(legacy, 'manager_approved'),
    /ما ينفعش تنقل/);
  const review = Logic.applyBillingApproval(legacy, 'review',
    'محاسب', '2026-12-21T10:00:00Z');
  assert.strictEqual(review.item.approvalStatus, 'review');
  assert.strictEqual(review.item.approvalHistory[0].by, 'محاسب');
  const approved = Logic.applyBillingApproval(review.item,
    'manager_approved', 'المدير', '2026-12-21T11:00:00Z', 'تمام');
  assert.strictEqual(approved.item.approvalStatus, 'manager_approved');
  assert.strictEqual(approved.item.net, 1000);
  assert.match(Logic.billingApprovalTransitionError(
    { approvalStatus: 'draft', status: 'open' }, 'manager_approved'),
    /مسودة ← مراجعة ← اعتماد مدير/);
  assert.deepStrictEqual(Logic.actionPermissions('billingApprovalStatus',
    { status: 'review', fromStatus: 'draft' }, true),
    [['billings', 'edit']]);
  assert.deepStrictEqual(Logic.actionPermissions('billingApprovalStatus',
    { status: 'manager_approved', fromStatus: 'review' }, true),
    [['billings', 'edit'], ['billings', 'approve']]);
  assert.deepStrictEqual(Logic.actionPermissions('billingApprovalStatus',
    { status: 'review', fromStatus: 'manager_approved' }, true),
    [['billings', 'edit'], ['billings', 'approve']]);
});

test('26.0.7 ترابط التكلفة: مقاول وإيجار وشاي ويومية ومواد بلا ازدواج', () => {
  const s = baseState();
  s.billings = [{ id: 'sub1', kind: 'contractor_cert',
    partyId: 'contractor', projectId: 'p1', boqItemId: 'boq1',
    number: 'مقاول-1', date: '2026-12-20', gross: 20000,
    penalty: 1000, materialsDeduction: 500, retention: 0,
    taxWithheld: 0, vat: 0, net: 18500, status: 'open',
    approvalStatus: 'draft' }];
  s.transactions = [
    { id: 'rent', kind: 'payment', date: '2026-12-20',
      voucherNo: 'ص-1', category: 'إيجار',
      lines: [{ accountId: 'cash', method: 'كاش', amount: 12000 }],
      allocations: [{ partyId: 'landlord', projectId: 'p1',
        category: 'إيجار', nature: 'direct', boqItemId: 'boq1',
        amount: 12000 }], cancelled: false },
    { id: 'tea', kind: 'payment', date: '2026-12-20',
      voucherNo: 'ص-2', category: 'ضيافة',
      lines: [{ accountId: 'cash', method: 'كاش', amount: 500 }],
      allocations: [{ partyId: 'landlord', projectId: 'p1',
        category: 'شاي وقهوة', nature: 'direct', amount: 500 }],
      cancelled: false },
    { id: 'pay-sub', kind: 'payment', date: '2026-12-20',
      voucherNo: 'ص-3', category: 'مستخلص مقاول',
      lines: [{ accountId: 'cash', method: 'كاش', amount: 5000 }],
      allocations: [{ partyId: 'contractor', projectId: 'p1',
        billingId: 'sub1', category: 'مستخلص مقاول',
        nature: 'account', amount: 5000 }],
      cancelled: false }
  ];
  s.labor = [{ id: 'lab1', projectId: 'p1', boqItemId: 'boq2',
    date: '2026-12-20', workers: 20, dailyWage: 500, advances: 2000 }];
  s.stockMoves.push(
    { id: 'issue', kind: 'issue', materialId: 'cement',
      locationId: 'main', projectId: 'p1', boqItemId: 'boq1',
      date: '2026-12-20', qty: 30, amount: 6000 },
    { id: 'return', kind: 'return', materialId: 'cement',
      locationId: 'main', projectId: 'p1', boqItemId: 'boq1',
      date: '2026-12-20', qty: 5, amount: 1000 });

  const summary = Logic.projectSummary(s, 'p1');
  assert.strictEqual(summary.actualCost, 46000,
    'مقاول 18500 + إيجار 12000 + شاي 500 + يومية 10000 + مواد 5000');
  assert.strictEqual(Logic.billingPaid(s, s.billings[0]), 5000);
  assert.strictEqual(Logic.billingRemaining(s, s.billings[0]), 13500);
  const d = Logic.projectCostVsBoq(s, 'p1');
  assert.strictEqual(d.rows.find(r => r.id === 'boq1').linkedCost, 35500,
    'مقاول 18500 + إيجار 12000 + مواد صافية 5000؛ سداد 5000 لا يتكرر');
  assert.strictEqual(d.rows.find(r => r.id === 'boq2').linkedCost, 10000);
  assert.strictEqual(d.totals.linkedCost, 45500);
  assert.strictEqual(d.totals.unlinkedActualCost, 500, 'الشاي غير موزع برقمه');
  assert.strictEqual(d.totals.linkedCost + d.totals.unlinkedActualCost,
    d.totals.actualCost);
  const invalidBoqOnBillingPayment = JSON.parse(JSON.stringify(
    s.transactions.find(t => t.id === 'pay-sub')));
  invalidBoqOnBillingPayment.id = 'pay-sub-boq';
  invalidBoqOnBillingPayment.allocations[0].boqItemId = 'boq1';
  assert.match(Logic.validateVoucher(invalidBoqOnBillingPayment, s),
    /للمصروف المباشر بس/);
  assert.match(Logic.boqItemDeleteError(s, s.boqItems[0]),
    /مربوط بمصروف أو مستخلص/);
});

test('26.0.7 طلب شراء: تجميع مكرر وتجاوز مقايسة ووحدة تنبيه فقط', () => {
  const s = baseState();
  const req = { id: 'pr1', projectId: 'p1', date: '2026-12-21',
    status: 'draft', lines: [
      { materialId: 'cement', description: 'أسمنت', unit: 'شيكارة',
        qty: 8, boqItemId: 'boq1' },
      { materialId: 'cement', description: 'أسمنت', unit: 'شيكارة',
        qty: 8, boqItemId: 'boq1' },
      { materialId: 'cement', description: 'أسمنت بالطن', unit: 'طن',
        qty: 1, boqItemId: 'boq1' }
    ] };
  /* بند المقايسة وحدته م3، فالمقارنة الكمية معلومة مع تحذير وحدة.
   * نغيّر وحدة البند هنا لاختبار التجاوز العددي نفسه. */
  s.boqItems[0].unit = 'شيكارة';
  s.boqItems[0].quantity = 12;
  const info = Logic.purchaseRequestStockInfo(s, req);
  assert.strictEqual(info.lines[0].aggregateRequestedQty, 17);
  assert.strictEqual(info.lines[0].shortageQty, 7);
  assert.strictEqual(info.lines[0].boqExcessQty, 5);
  assert.strictEqual(info.lines[0].boqWarning, true);
  assert.strictEqual(info.lines[2].materialUnitMismatch, true);
  assert.strictEqual(info.summary.warningOnly, true);
  assert.strictEqual(info.summary.externalSend, false);
  const prepared = Logic.validatePurchaseRequest(s, req);
  assert.strictEqual(prepared.error, undefined,
    'النقص والتجاوز لا يمنعان التحقق/الحفظ');
  const weekly = Logic.weeklyAlertsDigest(s, '2026-12-21');
  assert.strictEqual(weekly.internalOnly, true);
  assert.strictEqual(weekly.externalSend, false);
});

async function exerciseActions(call, ok) {
  let r = await ok('saveBilling', { item: {
    id: 'sub1', kind: 'contractor_cert', partyId: 'contractor',
    projectId: 'p1', boqItemId: 'boq1', number: 'مقاول-1',
    date: '2026-12-20', gross: 20000, penalty: 1000,
    materialsDeduction: 500, retentionPct: 0, retention: 0,
    taxWithheld: 0, vat: 0, status: 'open',
    approvalStatus: 'manager_approved',
    approvalHistory: [{ to: 'manager_approved', by: 'مزور' }]
  } });
  let billing = r.state.billings.find(b => b.id === 'sub1');
  assert.strictEqual(billing.approvalStatus, 'draft',
    'نموذج الحفظ لا يفرض اعتماد مدير');
  assert.strictEqual(billing.approvalHistory.length, 1);
  assert.notStrictEqual(billing.approvalHistory[0].by, 'مزور');
  const paidBefore = Logic.billingPaid(r.state, billing);
  const jump = await call('billingApprovalStatus',
    { id: 'sub1', status: 'manager_approved' });
  assert.strictEqual(jump.ok, false);
  r = await ok('billingApprovalStatus', { id: 'sub1', status: 'review' });
  r = await ok('billingApprovalStatus',
    { id: 'sub1', status: 'manager_approved', note: 'راجعته' });
  billing = r.state.billings.find(b => b.id === 'sub1');
  assert.strictEqual(billing.approvalStatus, 'manager_approved');
  assert.strictEqual(billing.approvalHistory.length, 3);
  assert.strictEqual(Logic.billingPaid(r.state, billing), paidBefore);
  assert.ok(r.state.auditLog.some(a =>
    a.action === 'billing_approval' && a.entityId === 'sub1'));

  r = await ok('saveVoucher', { tx: {
    id: 'rent', kind: 'payment', date: '2026-12-20',
    description: 'إيجار موقع', category: 'إيجار',
    confirmOverdraft: true,
    lines: [{ accountId: 'cash', method: 'كاش', amount: 12000 }],
    allocations: [{ partyId: 'landlord', projectId: 'p1',
      category: 'إيجار', nature: 'direct', boqItemId: 'boq1',
      amount: 12000 }] } });
  r = await ok('saveLabor', { item: {
    id: 'lab1', projectId: 'p1', boqItemId: 'boq2',
    date: '2026-12-20', workers: 20, dailyWage: 500,
    advances: 0, notes: 'محارة' } });
  const cost = Logic.projectCostVsBoq(r.state, 'p1');
  assert.strictEqual(cost.rows.find(x => x.id === 'boq1').linkedCost, 30500);
  assert.strictEqual(cost.rows.find(x => x.id === 'boq2').linkedCost, 10000);

  r = await ok('savePurchaseRequest', { item: {
    id: 'pr1', projectId: 'p1', date: '2026-12-21',
    neededDate: '2026-12-22', status: 'approved',
    lines: [{ materialId: 'cement', description: 'أسمنت',
      unit: 'شيكارة', qty: 500, boqItemId: 'boq1' }] } });
  let pr = r.state.purchaseRequests.find(x => x.id === 'pr1');
  assert.strictEqual(pr.status, 'draft',
    'الحفظ لا يفرض اعتماد طلب الشراء');
  const info = Logic.purchaseRequestStockInfo(r.state, pr);
  assert.ok(info.lines[0].warnings.length > 0);
  r = await ok('purchaseRequestStatus', { id: 'pr1', status: 'approved' });
  pr = r.state.purchaseRequests.find(x => x.id === 'pr1');
  assert.strictEqual(pr.status, 'approved',
    'نقص الرصيد وتجاوز المقايسة لا يمنعان الاعتماد');

  billing = r.state.billings.find(b => b.id === 'sub1');
  r = await ok('saveBilling', { item: Object.assign({}, billing,
    { gross: 21000 }) });
  billing = r.state.billings.find(b => b.id === 'sub1');
  assert.strictEqual(billing.approvalStatus, 'draft',
    'تعديل أرقام مستخلص معتمد يرجعه مسودة للمتابعة');
  assert.match(billing.approvalHistory[billing.approvalHistory.length - 1].note,
    /اتعدلت بعد المراجعة\/الاعتماد/);
}

test('26.0.7 أكشنز ويندوز: اعتماد وربط وطلب شراء بلا منع', () => {
  const { call, ok } = freshDb();
  return exerciseActions(
    (a, d) => Promise.resolve(call(a, d)),
    (a, d) => Promise.resolve(ok(a, d)));
});

test('26.0.7 أكشنز متصفح: نفس الاعتماد والربط وطلب الشراء', async () => {
  const { call, ok } = freshBrowser();
  await exerciseActions(call, ok);
});

test('26.0.7 واجهة وتوثيق وإصدار بلا إرسال خارجي للتنبيهات', () => {
  assert.strictEqual(Logic.APP_VERSION, '26.2.4');
  assert.strictEqual(JSON.parse(read('package.json')).version, '26.2.4');
  const app = read('src/renderer/app.js');
  for (const token of ['billingApprovalButtons', 'billing-approval',
    'بند مقايسة للمصروف (اختياري)', 'بند مقايسة لليومية (اختياري)',
    'تكلفة موزعة على البند', 'غير موزع',
    'مفيش أي إرسال خارجي أو أرقام بتخرج',
    'تجاوزه تنبيه فقط ومش هيمنع الحفظ أو الاعتماد'])
    assert.ok(app.includes(token), 'واجهة: ' + token);
  assert.doesNotMatch(app, /ntfy|whatsapp|sendBeacon|new Notification/i);
  const readme = read('README_AR.txt');
  assert.match(readme, /جديد 26\.0\.7/);
  assert.match(readme, /محاسب حامد الشناوي|01113210087/);
  assert.match(read('CHANGELOG-v26.0.7.md'), /اعتماد مستخلصات خفيف/);
});
