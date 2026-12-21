'use strict';
/* 26.0.2: اختبارات ترابط شاملة للفجوات المؤكدة في مراجعة 26.0.1.
 * كل سيناريو بأرقام يدوية مستقلة. */
const test = require('node:test');
const assert = require('node:assert');
const Logic = require('../src/shared/logic');

function baseState() {
  return {
    settings: {},
    accounts: [
      { id: 'cash', name: 'الخزينة', type: 'cash', currency: 'EGP', openingBalance: 100000, active: true },
      { id: 'bank', name: 'البنك', type: 'bank', currency: 'EGP', openingBalance: 50000, active: true },
      { id: 'usd', name: 'دولار', type: 'bank', currency: 'USD', openingBalance: 0, active: true }
    ],
    parties: [
      { id: 'client', name: 'عميل', kind: 'client', openingBalance: 0 },
      { id: 'supplier', name: 'مورد', kind: 'supplier', openingBalance: 0 },
      { id: 'contractor', name: 'مقاول', kind: 'contractor', openingBalance: 0 },
      { id: 'worker', name: 'عامل', kind: 'worker', openingBalance: 0 },
      { id: 'other', name: 'جهة أخرى', kind: 'other', openingBalance: 0 }
    ],
    projects: [{ id: 'project', name: 'مشروع', clientId: 'client', contractValue: 500000, retentionPct: 5, status: 'active' }],
    transactions: [], checks: [], billings: [], budgets: [], advances: [],
    guarantees: [], recurring: [], labor: [], cashCounts: [], boqItems: [],
    changeOrders: [], retentionReleases: [], attachments: [], auditLog: [],
    openingEntries: [], manualEntries: [], chartAccounts: [], journal: [],
    materials: [], stockMoves: [], purchaseRequests: [], quotations: [],
    purchaseOrders: [], goodsReceipts: []
  };
}
const tx = (id, kind, date, accountId, amount, alloc, extra = {}) => ({
  id, kind, date, voucherNo: id, description: id, category: alloc.category || '',
  lines: [{ accountId, method: 'كاش', amount, ...(extra.line || {}) }],
  allocations: [{ amount, ...alloc }], cancelled: false, ...extra.tx
});
const trial = s => Object.fromEntries(
  Logic.trialBalance(Logic.accountantJournal(s)).map(r => [r.code, r.balance]));
const obligationsTotal = (s, date) =>
  Logic.obligations(s, date).reduce((sum, o) => sum + o.amount, 0);

test('26.0.2 استرداد الاحتجاز لا يخصم من صافي المستخلص مرة تانية', () => {
  const s = baseState();
  s.billings.push({ id: 'b1', kind: 'client_cert', partyId: 'client', projectId: 'project',
    date: '2026-01-01', dueDate: '2026-01-10', gross: 100000, retention: 10000,
    retentionPct: 10, net: 90000, status: 'approved' });
  const rel = Logic.buildRetentionRelease(s, { id: 'rr1', direction: 'client',
    partyId: 'client', projectId: 'project', billingId: 'b1', amount: 10000,
    accountId: 'bank', date: '2026-02-01' });
  assert.ifError(rel.error);
  s.transactions.push(rel.tx);
  s.retentionReleases.push({ ...rel.release, txId: rel.tx.id });
  assert.strictEqual(Logic.billingPaid(s, s.billings[0]), 0);
  assert.strictEqual(Logic.billingRemaining(s, s.billings[0]), 90000);
  assert.strictEqual(Logic.partyBalance(s, 'client'), 90000);
});

test('26.0.2 احتجاز المورد صفر صريح لا يرث نسبة المشروع', () => {
  const s = baseState();
  const prepared = Logic.prepareBilling(s, { id: 'sup1', kind: 'supplier_invoice',
    partyId: 'supplier', projectId: 'project', date: '2026-01-01', gross: 100000,
    retentionPct: 0, retention: 0, status: 'approved' });
  assert.ifError(prepared.error);
  const b = prepared.billing || prepared.item || prepared;
  assert.strictEqual(b.retention, 0);
  assert.strictEqual(b.net, 100000);
});

test('26.0.2 شيك مفتوح مرتبط لا يضاعف الالتزام وغير المرتبط يدخل مرة', () => {
  const s = baseState();
  s.billings.push({ id: 'b1', kind: 'supplier_invoice', partyId: 'supplier', projectId: 'project',
    date: '2026-01-01', dueDate: '2026-01-10', gross: 10000, net: 10000, status: 'approved' });
  s.checks.push({ id: 'c1', direction: 'out', partyId: 'supplier', projectId: 'project',
    amount: 10000, issueDate: '2026-01-02', dueDate: '2026-01-15', status: 'pending' });
  assert.strictEqual(obligationsTotal(s, '2026-01-20'), 10000);
  assert.strictEqual(Logic.homeTotals(s, '2026-01-20').iOwe, 10000);
  s.checks[0].amount = 13000;
  assert.strictEqual(obligationsTotal(s, '2026-01-20'), 13000);
  assert.ok(Logic.validateCheck(s, { ...s.checks[0], status: 'paid' }));
});

test('26.0.2 يومية العامل: خصم العهدة يقفل المستحق مرة واحدة', () => {
  const s = baseState();
  s.advances.push({ id: 'adv1', partyId: 'worker', projectId: 'project', accountId: 'cash',
    cashPosted: true, date: '2026-01-01', amount: 3000, settled: 3000,
    settlements: [{ id: 'set1', date: '2026-01-03', amount: 3000, type: 'deduction',
      projectId: 'project', category: 'أجور عمال' }] });
  s.labor.push({ id: 'lab1', projectId: 'project', workerId: 'worker', date: '2026-01-03',
    workers: 1, dailyWage: 4000, advances: 0 });
  assert.strictEqual(Logic.laborNet(s.labor[0], s), 1000);
  assert.strictEqual(obligationsTotal(s, '2026-01-04'), 1000);
  const posting = Logic.buildLaborPosting(s, s.labor[0], { accountId: 'cash', date: '2026-01-04' });
  assert.ifError(posting.error);
  assert.strictEqual(posting.tx.allocations[0].amount, 1000);
});

test('26.0.2 مزامنة سلفة اليومية تنشئ خصم عهدة مرتبطًا', () => {
  const s = baseState();
  s.advances.push({ id: 'adv1', partyId: 'worker', projectId: 'project', accountId: 'cash',
    cashPosted: true, date: '2026-01-01', amount: 3000, settled: 0, settlements: [] });
  const item = { id: 'lab1', projectId: 'project', workerId: 'worker', date: '2026-01-03',
    workers: 1, dailyWage: 4000, advances: 3000 };
  const plan = Logic.planLaborAdvanceSync(s, item, null);
  assert.ifError(plan.error);
  assert.strictEqual(plan.advances.length, 1);
  assert.strictEqual(plan.advances[0].settlements[0].laborId, 'lab1');
  assert.strictEqual(plan.advances[0].settlements[0].amount, 3000);
});

test('26.0.2 مصروف متكرر: الشهور الفائتة كلها مستحقة وترحيلها يقفلها', () => {
  const s = baseState();
  const rec = { id: 'rent', name: 'إيجار', amount: 12000, category: 'إيجارات',
    projectId: 'project', dayOfMonth: 1, startDate: '2026-10-01', startPeriod: '2026-10', active: true };
  s.recurring.push(rec);
  const info = Logic.recurringDueInfo(s, rec, '2026-12-20');
  assert.strictEqual(info.count, 3);
  assert.strictEqual(info.amountDue, 36000);
  const posting = Logic.buildRecurringPosting(s, rec, { accountId: 'bank', date: '2026-12-20', today: '2026-12-20' });
  assert.ifError(posting.error);
  assert.strictEqual(posting.tx.allocations[0].amount, 36000);
});

test('26.0.2 أرصدة افتتاحية تولد قيدًا يوازن المركز المالي', () => {
  const s = baseState();
  s.parties[0].openingBalance = 30000;
  s.parties[1].openingBalance = 20000;
  const rec = Logic.openingBalanceReconciliation(s);
  assert.strictEqual(rec.derived, true);
  const fin = Logic.financialStatements(s);
  assert.strictEqual(fin.balanced, true);
  assert.strictEqual(fin.assets, 180000);
  assert.strictEqual(fin.liabilities, 20000);
});

test('26.0.2 ضرائب: جدول وخصم أرباح منفصلان وسداد الضريبة يقفل المستحق', () => {
  const s = baseState();
  s.billings.push(
    { id: 'b1', kind: 'contractor_cert', partyId: 'contractor', projectId: 'project',
      date: '2026-01-01', gross: 100000, taxWithheld: 8000, taxType: 'schedule',
      net: 92000, status: 'approved' },
    { id: 'b2', kind: 'supplier_invoice', partyId: 'supplier', projectId: 'project',
      date: '2026-01-01', gross: 100000, taxWithheld: 1000, taxType: 'withholding',
      net: 99000, status: 'approved' });
  let due = Logic.taxPayableDetails(s);
  assert.strictEqual(due.schedule, 8000);
  assert.strictEqual(due.withholding, 1000);
  s.transactions.push(tx('taxpay', 'payment', '2026-01-05', 'bank', 8000,
    { category: 'سداد ضرائب مستحقة', nature: 'tax', taxType: 'schedule', taxSettlement: true }));
  due = Logic.taxPayableDetails(s);
  assert.strictEqual(due.schedule, 0);
  assert.strictEqual(due.withholding, 1000);
  assert.strictEqual(trial(s)['2051'] || 0, 0);
});

test('26.0.2 خطاب ضمان مرحل نقديًا يحرك الحساب والقيد ويرجع عند الإفراج', () => {
  const s = baseState();
  s.guarantees.push({ id: 'g1', kind: 'نهائي', projectId: 'project', amount: 100000,
    cover: 20000, coverAmount: 20000, commission: 1500, issueDate: '2026-01-01',
    expiryDate: '2026-12-31', status: 'ساري', accountId: 'bank', guaranteeCashPosted: true });
  assert.strictEqual(Logic.accountBalance(s, 'bank'), 28500);
  assert.strictEqual(trial(s)['1170'], 20000);
  assert.strictEqual(trial(s)['5030'], 1500);
  s.guarantees[0].status = 'مفرج عنه';
  s.guarantees[0].releaseDate = '2026-06-01';
  assert.strictEqual(Logic.accountBalance(s, 'bank'), 48500);
  assert.strictEqual(trial(s)['1170'] || 0, 0);
});

test('26.0.2 مخزن: مرتجع مشروع بقيمة الصرف الأصلية وتحويل ومرتجع مورد', () => {
  const s = baseState();
  s.materials.push({ id: 'mat', name: 'أسمنت', unit: 'طن' });
  s.stockMoves.push(
    { id: 'm1', kind: 'in', materialId: 'mat', locationId: 'main', qty: 10, unitPrice: 100, amount: 1000, date: '2026-01-01' },
    { id: 'm2', kind: 'issue', materialId: 'mat', locationId: 'main', projectId: 'project', qty: 10, amount: 1000, date: '2026-01-02' },
    { id: 'm3', kind: 'in', materialId: 'mat', locationId: 'main', qty: 10, unitPrice: 200, amount: 2000, date: '2026-01-03' });
  const ret = Logic.prepareStockMove(s, { kind: 'return', materialId: 'mat', locationId: 'main',
    projectId: 'project', qty: 5, date: '2026-01-04' });
  assert.ifError(ret.error);
  const retMove = ret.move || ret.item || ret;
  assert.strictEqual(retMove.amount, 500);
  s.stockMoves.push(retMove);
  const transfer = Logic.prepareStockMove(s, { kind: 'transfer', materialId: 'mat',
    locationId: 'main', toLocationId: 'project', qty: 5, date: '2026-01-05' });
  assert.ifError(transfer.error);
  s.stockMoves.push(transfer.move || transfer.item || transfer);
  assert.strictEqual(Logic.stockBalance(s, 'mat', 'project').qty, 5);
  assert.strictEqual(Logic.projectMaterialsCost(s, 'project'), 500);
});

test('26.0.2 أمر توريد ببنود مكررة وقيمة باقية بسعر الأمر', () => {
  const s = baseState();
  s.materials.push({ id: 'mat', name: 'حديد', unit: 'طن' });
  const order = { id: 'po1', supplierId: 'supplier', projectId: 'project', date: '2026-01-01',
    status: 'open', total: 2000, lines: [
      { materialId: 'mat', description: 'حديد', unit: 'طن', qty: 10, unitPrice: 100 },
      { materialId: 'mat', description: 'حديد', unit: 'طن', qty: 10, unitPrice: 100 }] };
  s.purchaseOrders.push(order);
  s.goodsReceipts.push({ id: 'gr1', orderId: 'po1', supplierId: 'supplier', date: '2026-01-02',
    lines: [{ materialId: 'mat', description: 'حديد', unit: 'طن', qty: 10, unitPrice: 300 }] });
  const st = Logic.purchaseOrderStatus(s, order);
  assert.strictEqual(st.lines.reduce((sum, l) => sum + l.remainingQty, 0), 10);
  assert.strictEqual(st.remainingValue, 1000);
});

test('26.0.2 عرض سعر ناقص يترفض إلا لو جزئي صريح', () => {
  const s = baseState();
  s.materials.push({ id: 'steel', name: 'حديد', unit: 'طن' }, { id: 'cement', name: 'أسمنت', unit: 'شيكارة' });
  s.purchaseRequests.push({ id: 'pr1', projectId: 'project', date: '2026-01-01', status: 'approved',
    lines: [{ materialId: 'steel', description: 'حديد', unit: 'طن', qty: 100 }] });
  const quote = { id: 'q1', requestId: 'pr1', supplierId: 'supplier', date: '2026-01-02',
    lines: [{ materialId: 'cement', description: 'أسمنت', unit: 'شيكارة', qty: 5, unitPrice: 10 }] };
  assert.ok(Logic.validateQuotation(s, quote).error);
  assert.ifError(Logic.validateQuotation(s, { ...quote, partialQuote: true }).error);
});

test('26.0.2 مقايسة: طبقات أسعار أمر التغيير في التنفيذ', () => {
  const s = baseState();
  s.boqItems.push({ id: 'boq1', projectId: 'project', description: 'خرسانة', unit: 'م3', quantity: 10, unitPrice: 100 });
  s.changeOrders.push({ id: 'co1', projectId: 'project', date: '2026-01-02', status: 'approved',
    lines: [{ boqItemId: 'boq1', deltaQty: 10, unitPrice: 200 }] });
  const progress = Logic.boqProgress(s, 'project');
  const row = (progress.rows || progress.items || [])[0];
  assert.ok(row);
  assert.strictEqual(Logic.boqExecutedValue(row, 20), 3000);
});

test('26.0.2 عملة أجنبية: فرق سعر الصرف يظهر ربحًا', () => {
  const s = baseState();
  s.transactions.push(
    tx('fx-in', 'receipt', '2026-01-01', 'usd', 1000,
      { partyId: 'client', projectId: 'project', category: 'مستخلص', nature: 'account' },
      { line: { fxRate: 50 }, tx: { allocations: [{ partyId: 'client', projectId: 'project', category: 'مستخلص', nature: 'account', amount: 50000 }] } }),
    { id: 'fx-out', kind: 'transfer', date: '2026-01-02', voucherNo: 'fx-out', description: 'تحويل',
      lines: [
        { accountId: 'usd', method: 'تحويل بنكي', amount: 1000, dir: 'out', fxRate: 52 },
        { accountId: 'bank', method: 'تحويل بنكي', amount: 51480, dir: 'in' }],
      allocations: [], cancelled: false, fee: 10 });
  const t = trial(s);
  assert.strictEqual(t['4030'], -2000);
});

test('26.0.2 جهة أخرى تحت الحساب أصل لا مصروف إداري', () => {
  const s = baseState();
  s.transactions.push(tx('other-pay', 'payment', '2026-01-01', 'cash', 7000,
    { partyId: 'other', projectId: 'project', category: 'دفعة تحت الحساب', nature: 'account' }));
  assert.strictEqual(Logic.partyBalance(s, 'other'), 7000);
  assert.strictEqual(trial(s)['1180'], 7000);
  assert.strictEqual(trial(s)['5020'] || 0, 0);
});

test('26.0.2 عد خزينة بالفكة واسترجاع فترة مقفلة وسحب على المكشوف', () => {
  assert.strictEqual(Logic.countCash({ 200: 2, 100: 1, coins: 12.5 }), 512.5);
  const s = baseState();
  s.transactions.push(tx('t1', 'payment', '2026-01-01', 'cash', 10000,
    { partyId: 'supplier', projectId: 'project', category: 'مواد', nature: 'direct' }));
  const imported = JSON.parse(JSON.stringify(s));
  imported.transactions[0].allocations[0].amount = 77777;
  imported.transactions[0].lines[0].amount = 77777;
  assert.ok(Logic.closedPeriodRestoreError(s, imported, '2026-01-31'));
  const warnings = Logic.overdraftWarnings(s,
    tx('t2', 'payment', '2026-01-02', 'cash', 200000,
      { partyId: 'supplier', projectId: 'project', category: 'مواد', nature: 'direct' }), null);
  assert.ok(warnings.length > 0);
});

test('26.0.2 قوائم فترة وكشف حساب محاسبي بفترة', () => {
  const s = baseState();
  s.billings.push(
    { id: 'b1', kind: 'client_cert', partyId: 'client', projectId: 'project', date: '2026-01-15', gross: 10000, net: 10000, status: 'approved' },
    { id: 'b2', kind: 'client_cert', partyId: 'client', projectId: 'project', date: '2026-02-15', gross: 20000, net: 20000, status: 'approved' });
  const fin = Logic.financialStatements(s, { from: '2026-02-01', to: '2026-02-28' });
  assert.strictEqual(fin.revenue, 20000);
  assert.strictEqual(fin.cumulativeRevenue, 30000);
  const ledger = Logic.accountLedger(s, '1110', { from: '2026-02-01', to: '2026-02-28' });
  assert.strictEqual(ledger.openingBalance, 10000);
  assert.strictEqual(ledger.closingBalance, 30000);
});

test('26.0.2 مستخلص مؤرشف مفتوح لا يختفي من الالتزامات', () => {
  const s = baseState();
  s.billings.push({ id: 'b1', kind: 'supplier_invoice', partyId: 'supplier', projectId: 'project',
    date: '2026-01-01', dueDate: '2026-01-10', gross: 45000, net: 45000,
    status: 'approved', archived: true });
  assert.strictEqual(obligationsTotal(s, '2026-01-20'), 45000);
  assert.strictEqual(Logic.partyBalance(s, 'supplier'), -45000);
});
