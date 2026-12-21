'use strict';
/* اختبارات المرحلة 4 (v14): مخازن موقع + طلب شراء وعروض وأمر
 * توريد واستلام + لوحة متابعة وتدفق نقدي.
 * نموذج التكلفة: الشراء على المخزن والصرف على المشروع — لا ازدواج.
 * منطق نقي + تكامل قاعدة بيانات + سيناريو ترابط شامل نهائي. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');

function baseState() {
  return {
    settings: {},
    accounts: [
      { id: 'cash', name: 'خزينة', type: 'cash', currency: 'EGP', openingBalance: 500000, active: true },
      { id: 'bank', name: 'بنك', type: 'bank', currency: 'EGP', openingBalance: 300000, active: true }
    ],
    parties: [
      { id: 'c1', name: 'عميل', kind: 'client', openingBalance: 0 },
      { id: 's1', name: 'مورد أ', kind: 'supplier', openingBalance: 0 },
      { id: 's2', name: 'مورد ب', kind: 'supplier', openingBalance: 0 }
    ],
    projects: [{ id: 'p1', name: 'مشروع', clientId: 'c1', contractValue: 4000000 }],
    transactions: [], checks: [], billings: [], budgets: [], advances: [],
    guarantees: [], recurring: [], labor: [], cashCounts: [],
    boqItems: [], changeOrders: [], retentionReleases: [],
    attachments: [], auditLog: [], openingEntries: [], journal: [],
    materials: [{ id: 'm1', code: 'MAT-0001', name: 'حديد تسليح', unit: 'طن', minQty: 5 }],
    stockMoves: [], purchaseRequests: [], quotations: [],
    purchaseOrders: [], goodsReceipts: []
  };
}
function addMove(s, raw) {
  const r = Logic.prepareStockMove(s, raw);
  assert.strictEqual(r.error, undefined, r.error);
  s.stockMoves.push(r.move);
  if (r.billing) { r.billing.id = r.billing.id || ('bil-' + s.billings.length); s.billings.push(r.billing); }
  return r;
}

/* ---------- مخازن: متوسط تكلفة ومنع الصرف الزائد ---------- */
test('v14 مخزن: وارد بأسعار مختلفة ومتوسط تكلفة وصرف ومرتجع', () => {
  const s = baseState();
  addMove(s, { id: 'mv1', kind: 'in', date: '2027-01-01', materialId: 'm1',
    locationId: 'main', qty: 10, unitPrice: 30000, supplierId: 's1', billingId: 'b-in1' });
  addMove(s, { id: 'mv2', kind: 'in', date: '2027-01-05', materialId: 'm1',
    locationId: 'main', qty: 10, unitPrice: 40000, supplierId: 's1', billingId: 'b-in2' });
  let bal = Logic.stockBalance(s, 'm1', 'main');
  assert.strictEqual(bal.qty, 20);
  assert.strictEqual(bal.value, 700000);
  assert.strictEqual(bal.avgCost, 35000);
  // مستحق المورد اتسجل من الواردين، ومفيش نقدية اتحركت
  assert.strictEqual(Logic.partyBalance(s, 's1'), -700000);
  assert.strictEqual(Logic.totalLiquidity(s), 800000);
  // صرف 8 طن على المشروع بمتوسط التكلفة = 280,000 تكلفة مشروع
  const issue = addMove(s, { id: 'mv3', kind: 'issue', date: '2027-01-10',
    materialId: 'm1', locationId: 'main', qty: 8, projectId: 'p1' });
  assert.strictEqual(issue.move.amount, 280000);
  assert.strictEqual(Logic.projectMaterialsCost(s, 'p1'), 280000);
  assert.strictEqual(Logic.projectSummary(s, 'p1').actualCost, 280000);
  assert.strictEqual(Logic.projectSummary(s, 'p1').materialsCost, 280000);
  // مرتجع 3 طن يخفّض التكلفة والرصيد يرجع
  addMove(s, { id: 'mv4', kind: 'return', date: '2027-01-12',
    materialId: 'm1', locationId: 'main', qty: 3, projectId: 'p1' });
  assert.strictEqual(Logic.projectMaterialsCost(s, 'p1'), 175000);
  bal = Logic.stockBalance(s, 'm1', 'main');
  assert.strictEqual(bal.qty, 15);
  assert.strictEqual(bal.value, 525000);
  assert.strictEqual(Logic.inventoryValue(s), 525000);
  // كشف المشروع فيه الصرف والمرتجع ورصيده = projectBalance
  const st = Logic.statementFor(s, { type: 'project', id: 'p1' });
  assert.strictEqual(st.closing, Logic.projectBalance(s, 'p1'));
  assert.strictEqual(st.closing, -175000);
  assert.ok(st.rows.some(r => r.kind === 'stock_issue'));
  assert.ok(st.rows.some(r => r.kind === 'stock_return'));
});

test('v14 مخزن: منع صرف أكبر من الرصيد ومرتجع أكبر من المصروف بشرح', () => {
  const s = baseState();
  addMove(s, { id: 'mv1', kind: 'in', date: '2027-01-01', materialId: 'm1',
    locationId: 'p1', qty: 5, unitPrice: 1000 });
  const over = Logic.prepareStockMove(s, { kind: 'issue', date: '2027-01-02',
    materialId: 'm1', locationId: 'p1', qty: 6, projectId: 'p1' });
  assert.match(over.error, /رصيد مخزن موقع/);
  assert.match(over.error, /5 طن بس/);
  // الرصيد في موقع تاني ما ينفعش يتصرف من الرئيسي الفاضي
  const wrongLoc = Logic.prepareStockMove(s, { kind: 'issue', date: '2027-01-02',
    materialId: 'm1', locationId: 'main', qty: 1, projectId: 'p1' });
  assert.match(wrongLoc.error, /المخزن الرئيسي 0 طن/);
  addMove(s, { id: 'mv2', kind: 'issue', date: '2027-01-03', materialId: 'm1',
    locationId: 'p1', qty: 2, projectId: 'p1' });
  const overReturn = Logic.prepareStockMove(s, { kind: 'return', date: '2027-01-04',
    materialId: 'm1', locationId: 'p1', qty: 3, projectId: 'p1' });
  assert.match(overReturn.error, /أكبر من صافي اللي اتصرف/);
  // صرف الرصيد كله يأخذ القيمة كلها بلا كسر
  const all = addMove(s, { id: 'mv3', kind: 'issue', date: '2027-01-05',
    materialId: 'm1', locationId: 'p1', qty: 3, projectId: 'p1' });
  assert.strictEqual(all.move.amount, 3000);
  assert.strictEqual(Logic.stockBalance(s, 'm1', 'p1').value, 0);
});

test('v14 مخزن: وارد بلا مورد افتتاحي بلا مستحق، وبمورد بلا سعر مرفوض', () => {
  const s = baseState();
  const r = addMove(s, { id: 'mv1', kind: 'in', date: '2027-01-01',
    materialId: 'm1', locationId: 'main', qty: 2, unitPrice: 5000 });
  assert.strictEqual(r.billing, null);
  assert.strictEqual(Logic.partyBalance(s, 's1'), 0);
  const entry = Logic.buildStockJournal(s, r.move);
  assert.ok(Logic.journalBalanced(entry));
  assert.strictEqual(entry.lines.find(l => l.code === '1160').debit, 10000);
  const bad = Logic.prepareStockMove(s, { kind: 'in', date: '2027-01-01',
    materialId: 'm1', locationId: 'main', qty: 2, unitPrice: 0, supplierId: 's1' });
  assert.match(bad.error, /لازم يكون له سعر/);
  // إقفال الفترة يمنع حركة مخزن بتاريخ مقفل
  s.settings.closedThrough = '2027-01-31';
  const closed = Logic.prepareStockMove(s, { kind: 'in', date: '2027-01-15',
    materialId: 'm1', locationId: 'main', qty: 1, unitPrice: 10 });
  assert.match(closed.error, /مقفلة محاسبيًا/);
});

test('v14 منع الازدواج: دفع استلام مواد على مشروع مرفوض بشرح', () => {
  const s = baseState();
  addMove(s, { id: 'mv1', kind: 'in', date: '2027-01-01', materialId: 'm1',
    locationId: 'main', qty: 10, unitPrice: 1000, supplierId: 's1', billingId: 'b-in' });
  const badTx = { date: '2027-01-10', kind: 'payment',
    lines: [{ accountId: 'bank', amount: 5000 }],
    allocations: [{ partyId: 's1', projectId: 'p1', billingId: 'b-in', amount: 5000 }] };
  assert.match(Logic.validateVoucher(badTx, s), /ما تتحسبش مرتين/);
  const okTx = JSON.parse(JSON.stringify(badTx));
  delete okTx.allocations[0].projectId;
  assert.strictEqual(Logic.validateVoucher(okTx, s), null);
  const wrongParty = JSON.parse(JSON.stringify(okTx));
  wrongParty.allocations[0].partyId = 's2';
  assert.match(Logic.validateVoucher(wrongParty, s), /نفس المورد/);
});

/* ---------- مشتريات: طلب وعروض وأمر واستلام ---------- */
function purchasingState() {
  const s = baseState();
  const pr = Logic.validatePurchaseRequest(s, { id: 'pr1', date: '2027-02-01',
    projectId: 'p1', status: 'approved',
    lines: [{ materialId: 'm1', description: 'حديد تسليح', unit: 'طن', qty: 50 }] });
  assert.strictEqual(pr.error, undefined, pr.error);
  pr.item.number = 'طلب شراء-0001';
  s.purchaseRequests.push(pr.item);
  return s;
}
test('v14 مشتريات: مقارنة عروض واختيار وأمر توريد من المعتمد فقط', () => {
  const s = purchasingState();
  // عرض على طلب مش معتمد مرفوض
  s.purchaseRequests[0].status = 'draft';
  const early = Logic.validateQuotation(s, { requestId: 'pr1', supplierId: 's1',
    date: '2027-02-02', lines: [{ materialId: 'm1', description: 'حديد', unit: 'طن', qty: 50, unitPrice: 40000 }] });
  assert.match(early.error, /اعتمده الأول/);
  s.purchaseRequests[0].status = 'approved';
  for (const [id, sup, price] of [['q1', 's1', 40000], ['q2', 's2', 38000]]) {
    const q = Logic.validateQuotation(s, { id, requestId: 'pr1', supplierId: sup,
      date: '2027-02-02', deliveryDays: 7,
      lines: [{ materialId: 'm1', description: 'حديد تسليح', unit: 'طن', qty: 50, unitPrice: price }] });
    assert.strictEqual(q.error, undefined, q.error);
    s.quotations.push(q.item);
  }
  const cmp = Logic.compareQuotations(s, 'pr1');
  assert.strictEqual(cmp[0].supplier.id, 's2');
  assert.strictEqual(cmp[0].total, 1900000);
  assert.strictEqual(cmp[1].diffFromCheapest, 100000);
  // أمر من عرض غير مختار مرفوض
  assert.match(Logic.buildPurchaseOrder(s, { quotationId: 'q2', date: '2027-02-03' }).error,
    /مش هو المعتمد/);
  s.quotations.find(q => q.id === 'q2').status = 'selected';
  const po = Logic.buildPurchaseOrder(s, { id: 'po1', quotationId: 'q2', date: '2027-02-03' });
  assert.strictEqual(po.error, undefined, po.error);
  assert.strictEqual(po.item.total, 1900000);
  assert.strictEqual(po.item.supplierId, 's2');
  assert.strictEqual(po.item.expectedDate, '2027-02-10');
  po.item.number = 'أمر توريد-0001';
  s.purchaseOrders.push(po.item);
  // أمر تاني من نفس العرض مرفوض
  assert.match(Logic.buildPurchaseOrder(s, { quotationId: 'q2', date: '2027-02-04' }).error,
    /أمر توريد معمول/);
});

test('v14 استلام: جزئي ثم كامل، ومنع تجاوز الأمر، ومستحق المورد', () => {
  const s = purchasingState();
  s.quotations.push({ id: 'q2', requestId: 'pr1', supplierId: 's2', status: 'selected',
    date: '2027-02-02', total: 1900000,
    lines: [{ materialId: 'm1', description: 'حديد تسليح', unit: 'طن', qty: 50, unitPrice: 38000, total: 1900000 }] });
  const po = Logic.buildPurchaseOrder(s, { id: 'po1', quotationId: 'q2', date: '2027-02-03' }).item;
  po.number = 'أمر توريد-0001';
  s.purchaseOrders.push(po);
  const receive = (id, qty, loc) => {
    const r = Logic.prepareGoodsReceipt(s, { id, billingId: 'bil-' + id,
      number: 'إذن استلام-' + id, orderId: 'po1', date: '2027-02-05',
      locationId: loc, dueDate: '2027-03-01',
      lines: [{ materialId: 'm1', description: 'حديد تسليح', unit: 'طن', qty, unitPrice: 38000 }] });
    assert.strictEqual(r.error, undefined, r.error);
    s.goodsReceipts.push(r.receipt);
    r.moves.forEach(m => s.stockMoves.push(m));
    s.billings.push(r.billing);
    return r;
  };
  // تجاوز كمية الأمر مرفوض
  const over = Logic.prepareGoodsReceipt(s, { orderId: 'po1', date: '2027-02-05',
    lines: [{ materialId: 'm1', description: 'حديد', unit: 'طن', qty: 51, unitPrice: 38000 }] });
  assert.match(over.error, /أكبر من الباقي في أمر التوريد/);
  receive('g1', 30, 'p1');
  let st = Logic.purchaseOrderStatus(s, po);
  assert.strictEqual(st.status, 'partial');
  assert.strictEqual(st.receivedValue, 1140000);
  assert.strictEqual(st.remainingValue, 760000);
  assert.strictEqual(Logic.stockBalance(s, 'm1', 'p1').qty, 30);
  assert.strictEqual(Logic.partyBalance(s, 's2'), -1140000);
  receive('g2', 20, 'main');
  st = Logic.purchaseOrderStatus(s, po);
  assert.strictEqual(st.status, 'received');
  assert.strictEqual(st.remainingValue, 0);
  assert.strictEqual(Logic.supplierReceiptsSummary(s, 's2').total, 1900000);
  assert.strictEqual(Logic.supplierReceiptsSummary(s, 's2').remaining, 1900000);
  // استلام بعد الاكتمال مرفوض
  const extra = Logic.prepareGoodsReceipt(s, { orderId: 'po1', date: '2027-02-06',
    lines: [{ materialId: 'm1', description: 'حديد', unit: 'طن', qty: 1, unitPrice: 38000 }] });
  assert.match(extra.error, /استلم كله أصلًا/);
  // الالتزامات شايفة مستحق الاستلام بنفس الرقم
  const obs = Logic.obligations(s, '2027-02-06');
  assert.strictEqual(obs.reduce((x, o) => x + o.amount, 0), 1900000);
  assert.ok(obs.every(o => o.label === 'استلام مواد من مورد'));
});

/* ---------- لوحة متابعة وتدفق نقدي ---------- */
test('v14 تدفق نقدي: فترات وعدم ازدواج الشيك مع الفاتورة', () => {
  const s = baseState();
  s.billings.push(
    { id: 'bc1', kind: 'client_cert', partyId: 'c1', projectId: 'p1',
      date: '2027-01-01', dueDate: '2027-01-10', gross: 100000, retention: 10000, net: 90000 },
    { id: 'bs1', kind: 'supplier_invoice', partyId: 's1', projectId: 'p1',
      date: '2027-01-01', dueDate: '2027-01-20', gross: 60000, net: 60000 });
  // شيك وارد من العميل 40,000 وشيك صادر للمورد 25,000 — نفس الفلوس
  s.checks.push(
    { id: 'ch1', direction: 'in', partyId: 'c1', amount: 40000, dueDate: '2027-01-12', status: 'pending' },
    { id: 'ch2', direction: 'out', partyId: 's1', amount: 25000, dueDate: '2027-01-18', status: 'pending' },
    { id: 'ch3', direction: 'out', partyId: 's2', amount: 5000, dueDate: '2027-01-18', status: 'pending' });
  const f = Logic.cashflowForecast(s, '2027-01-15');
  const row = k => f.rows.find(r => r.key === k);
  assert.strictEqual(f.liquidity, 800000);
  assert.strictEqual(row('overdue').in, 90000);       // مستخلص متأخر
  assert.strictEqual(row('d7').out, 60000 + 5000);    // فاتورة + شيك بلا فاتورة
  assert.strictEqual(row('d7').in, 0);                // شيك العميل ما اتحسبش مرتين
  assert.strictEqual(row('unspecified').in, 10000);   // احتجاز لينا
  assert.strictEqual(f.totalIn, 100000);
  assert.strictEqual(f.totalOut, 65000);
  assert.strictEqual(f.rows[f.rows.length - 1].cumulative, 800000 + 35000);
});

test('v14 توافق استيراد: جداول v14 اختيارية والمراجع المكسورة مرفوضة', () => {
  const v13 = baseState();
  delete v13.materials; delete v13.stockMoves; delete v13.purchaseRequests;
  delete v13.quotations; delete v13.purchaseOrders; delete v13.goodsReceipts;
  assert.strictEqual(Logic.validateImportBackup(
    { app: 'construction-erp', version: 2, state: v13 }).ok, true);
  const broken = baseState();
  broken.stockMoves.push({ id: 'mvx', kind: 'in', date: '2027-01-01',
    materialId: 'مش-موجود', qty: 1, amount: 10 });
  assert.strictEqual(Logic.validateImportBackup(
    { app: 'construction-erp', version: 2, state: broken }).ok, false);
  const good = baseState();
  good.stockMoves.push({ id: 'mv1', kind: 'in', date: '2027-01-01',
    materialId: 'm1', locationId: 'main', qty: 1, amount: 10 });
  assert.strictEqual(Logic.validateImportBackup(
    { app: 'construction-erp', version: 2, state: good }).ok, true);
});

/* ---------- تكامل قاعدة البيانات ---------- */
function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v14-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  return { db, dir, call };
}

test('v14 تكامل: صنف ووارد وصرف وطلب وعرض وأمر واستلام ودفع', () => {
  const { call } = freshDb();
  const ok = (action, data) => {
    const r = call(action, data);
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r;
  };
  let st = call('getState').state;
  const sup = st.parties.find(p => p.kind === 'supplier');
  const proj = st.projects[0];
  let r = ok('saveMaterial', { item: { name: 'رمل', unit: 'م3', minQty: 10 } });
  const mat = r.state.materials.find(m => m.name === 'رمل');
  assert.match(mat.code, /^MAT-\d{4}$/);
  // وارد بمورد: مستحق يتسجل وممنوع تعديله من شاشة الفواتير
  r = ok('saveStockMove', { item: { kind: 'in', date: '2027-05-01',
    materialId: mat.id, locationId: 'main', qty: 100, unitPrice: 300,
    supplierId: sup.id, dueDate: '2027-06-01' } });
  st = r.state;
  const bil = st.billings.find(b => b.source === 'goods_receipt');
  assert.strictEqual(bil.net, 30000);
  const edit = call('saveBilling', { item: Object.assign({}, bil, { gross: 1, net: 1 }) });
  assert.strictEqual(edit.ok, false);
  assert.match(edit.error, /مربوط بالمخزن/);
  // صرف أكبر من الرصيد مرفوض من قاعدة البيانات نفسها
  const over = call('saveStockMove', { item: { kind: 'issue', date: '2027-05-02',
    materialId: mat.id, locationId: 'main', qty: 101, projectId: proj.id } });
  assert.strictEqual(over.ok, false);
  assert.match(over.error, /رصيد/);
  // طلب شراء واعتماد وعرض واختيار وأمر واستلام
  r = ok('savePurchaseRequest', { item: { date: '2027-05-03', projectId: proj.id,
    status: 'draft', lines: [{ materialId: mat.id, description: 'رمل', unit: 'م3', qty: 50 }] } });
  const pr = r.state.purchaseRequests[0];
  assert.match(pr.number, /^طلب شراء-\d{4}$/);
  ok('purchaseRequestStatus', { id: pr.id, status: 'approved' });
  r = ok('saveQuotation', { item: { requestId: pr.id, supplierId: sup.id,
    date: '2027-05-04', deliveryDays: 3,
    lines: [{ materialId: mat.id, description: 'رمل', unit: 'م3', qty: 50, unitPrice: 320 }] } });
  const quote = r.state.quotations[0];
  ok('selectQuotation', { id: quote.id });
  r = ok('createPurchaseOrder', { quotationId: quote.id, date: '2027-05-05' });
  const order = r.state.purchaseOrders[0];
  assert.strictEqual(order.total, 16000);
  r = ok('saveGoodsReceipt', { item: { orderId: order.id, date: '2027-05-06',
    locationId: proj.id, dueDate: '2027-06-05',
    lines: [{ materialId: mat.id, description: 'رمل', unit: 'م3', qty: 50, unitPrice: 320 }] } });
  st = r.state;
  assert.strictEqual(Logic.stockBalance(st, mat.id, proj.id).qty, 50);
  assert.strictEqual(Logic.supplierReceiptsSummary(st, sup.id).total, 30000 + 16000);
  assert.ok(st.auditLog.some(a => a.entityType === 'goodsReceipt'));
  assert.ok(st.auditLog.some(a => a.entityType === 'purchaseOrder'));
  // النسخة الاحتياطية تشمل الجداول الجديدة وتستورد
  const exp = ok('exportBackup');
  const parsed = JSON.parse(exp.json);
  assert.strictEqual(parsed.state.goodsReceipts.length, 1);
  assert.strictEqual(Logic.validateImportBackup(parsed).ok, true);
});

/* ---------- سيناريو الترابط الشامل النهائي ----------
 * طلب شراء وعرضان واختيار وأمر توريد واستلامان وصرف مخزن ومرتجع،
 * مستخلص عميل واحتجاز وقبض، مستخلص مقاول واحتجاز وصرف، عهدة
 * وتصفية جزئية، شيك مرحّل، يومية مرحّلة — وكل الأرقام متطابقة
 * بين الكروت والخزينة والبنوك وكشف المشروع والمورد والموظف
 * والمخزون ولوحة المتابعة والتنبيهات وميزان المراجعة. */
test('ترابط نهائي v14: كل الأرقام مسمّعة من بعضها بالأرقام', () => {
  const { call } = freshDb();
  const D = '2027-04-';
  let st = call('getState').state;
  const liq0 = Logic.totalLiquidity(st);
  const mk = (action, item) => {
    const r = call(action, { item });
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r.state;
  };
  const act = (action, data) => {
    const r = call(action, data);
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r;
  };
  st = mk('saveAccount', { id: 'f-cash', name: 'خزينة نهائية', type: 'cash',
    currency: 'EGP', openingBalance: 500000, active: true });
  st = mk('saveAccount', { id: 'f-bank', name: 'بنك نهائي', type: 'bank',
    currency: 'EGP', openingBalance: 300000, active: true });
  st = mk('saveParty', { id: 'f-client', name: 'عميل نهائي', kind: 'client', openingBalance: 0 });
  st = mk('saveParty', { id: 'f-supA', name: 'مورد حديد أ', kind: 'supplier', openingBalance: 0 });
  st = mk('saveParty', { id: 'f-supB', name: 'مورد حديد ب', kind: 'supplier', openingBalance: 0 });
  st = mk('saveParty', { id: 'f-con', name: 'مقاول نهائي', kind: 'contractor', openingBalance: 0 });
  st = mk('saveParty', { id: 'f-emp', name: 'مهندس نهائي', kind: 'employee', openingBalance: 0 });
  st = mk('saveProject', { id: 'f-proj', name: 'برج الترابط', clientId: 'f-client',
    contractValue: 0, retentionPct: 5, status: 'active' });
  st = mk('saveBoqItem', { id: 'f-boq', projectId: 'f-proj',
    description: 'خرسانة مسلحة', unit: 'م3', quantity: 1000, unitPrice: 4000 });
  st = mk('saveBudget', { id: 'f-bud', projectId: 'f-proj', category: 'تنفيذ', planned: 2500000 });
  st = mk('saveMaterial', { id: 'f-steel', name: 'حديد تسليح', unit: 'طن', minQty: 5 });
  st = mk('saveMaterial', { id: 'f-cement', name: 'أسمنت', unit: 'شيكارة', minQty: 100 });
  // أسمنت افتتاحي بلا مورد: 50 شيكارة × 200 = 10,000 (تحت حد التنبيه)
  st = mk('saveStockMove', { kind: 'in', date: D + '01', materialId: 'f-cement',
    locationId: 'main', qty: 50, unitPrice: 200 });

  // طلب شراء حديد 50 طن واعتماده وعرضان واختيار الأرخص وأمر توريد
  st = mk('savePurchaseRequest', { id: 'f-pr', date: D + '01', projectId: 'f-proj',
    status: 'draft', neededDate: D + '10',
    lines: [{ materialId: 'f-steel', description: 'حديد تسليح', unit: 'طن', qty: 50 }] });
  st = act('purchaseRequestStatus', { id: 'f-pr', status: 'approved' }).state;
  st = mk('saveQuotation', { id: 'f-qA', requestId: 'f-pr', supplierId: 'f-supA',
    date: D + '02', validUntil: D + '25', deliveryDays: 5,
    lines: [{ materialId: 'f-steel', description: 'حديد تسليح', unit: 'طن', qty: 50, unitPrice: 40000 }] });
  st = mk('saveQuotation', { id: 'f-qB', requestId: 'f-pr', supplierId: 'f-supB',
    date: D + '02', validUntil: D + '20', deliveryDays: 10,
    lines: [{ materialId: 'f-steel', description: 'حديد تسليح', unit: 'طن', qty: 50, unitPrice: 38000 }] });
  assert.strictEqual(Logic.compareQuotations(st, 'f-pr')[0].supplier.id, 'f-supB');
  st = act('selectQuotation', { id: 'f-qB' }).state;
  let r = act('createPurchaseOrder', { quotationId: 'f-qB', date: D + '03' });
  st = r.state;
  const order = st.purchaseOrders.find(o => o.quotationId === 'f-qB');
  assert.strictEqual(order.total, 1900000);
  assert.strictEqual(order.expectedDate, D + '13');

  // استلامان: 30 طن بمخزن الموقع + 20 طن بالمخزن الرئيسي
  st = mk('saveGoodsReceipt', { orderId: order.id, date: D + '08',
    locationId: 'f-proj', dueDate: '2027-05-01',
    lines: [{ materialId: 'f-steel', description: 'حديد تسليح', unit: 'طن', qty: 30, unitPrice: 38000 }] });
  assert.strictEqual(Logic.purchaseOrderStatus(st, order).status, 'partial');
  st = mk('saveGoodsReceipt', { orderId: order.id, date: D + '12',
    locationId: 'main', dueDate: '2027-05-10',
    lines: [{ materialId: 'f-steel', description: 'حديد تسليح', unit: 'طن', qty: 20, unitPrice: 38000 }] });
  assert.strictEqual(Logic.purchaseOrderStatus(st, order).status, 'received');
  assert.strictEqual(Logic.partyBalance(st, 'f-supB'), -1900000);
  assert.strictEqual(Logic.totalLiquidity(st), liq0 + 800000); // الاستلام ما حرّكش نقدية

  // صرف 10 طن على المشروع على بند المقايسة ومرتجع 2 طن
  st = mk('saveStockMove', { kind: 'issue', date: D + '14', materialId: 'f-steel',
    locationId: 'f-proj', qty: 10, projectId: 'f-proj', boqItemId: 'f-boq' });
  st = mk('saveStockMove', { kind: 'return', date: D + '15', materialId: 'f-steel',
    locationId: 'f-proj', qty: 2, projectId: 'f-proj' });
  assert.strictEqual(Logic.projectMaterialsCost(st, 'f-proj'), 304000);
  assert.strictEqual(Logic.stockBalance(st, 'f-steel', 'f-proj').qty, 22);
  assert.strictEqual(Logic.stockBalance(st, 'f-steel', 'main').qty, 20);
  assert.strictEqual(Logic.inventoryValue(st), 1596000 + 10000);

  // دفع المورد 900,000 مربوطًا بالاستلام الأول ومن غير مشروع
  const receiptBil = st.billings.find(b => b.source === 'goods_receipt' && b.net === 1140000);
  const badPay = call('saveVoucher', { tx: { date: D + '16', kind: 'payment',
    lines: [{ accountId: 'f-bank', amount: 1000 }],
    allocations: [{ partyId: 'f-supB', projectId: 'f-proj', billingId: receiptBil.id, amount: 1000 }] } });
  assert.strictEqual(badPay.ok, false);
  assert.match(badPay.error, /ما تتحسبش مرتين/);
  r = act('saveVoucher', { tx: { confirmOverdraft: true, date: D + '16', kind: 'payment',
    description: 'دفعة مورد الحديد', lines: [{ accountId: 'f-bank', amount: 900000 }],
    allocations: [{ partyId: 'f-supB', billingId: receiptBil.id, amount: 900000 }] } });
  st = r.state;

  // مستخلص عميل بالبنود: 250 م3 × 4000 = 1,000,000 احتجاز 5% وقبض 600,000
  st = mk('saveBilling', { id: 'f-b1', kind: 'client_cert', partyId: 'f-client',
    projectId: 'f-proj', date: D + '17', dueDate: D + '27',
    certLines: [{ boqItemId: 'f-boq', currentQty: 250 }] });
  const cert = st.billings.find(b => b.id === 'f-b1');
  assert.strictEqual(cert.gross, 1000000);
  assert.strictEqual(cert.retention, 50000);
  assert.strictEqual(cert.net, 950000);
  r = act('saveVoucher', { tx: { date: D + '18', kind: 'receipt',
    description: 'قبض مستخلص', lines: [{ accountId: 'f-cash', amount: 600000 }],
    allocations: [{ partyId: 'f-client', projectId: 'f-proj', billingId: 'f-b1', amount: 600000 }] } });
  st = r.state;

  // مستخلص مقاول 300,000 احتجاز 15,000 وصرف 100,000
  st = mk('saveBilling', { id: 'f-b2', kind: 'contractor_cert', partyId: 'f-con',
    projectId: 'f-proj', date: D + '18', dueDate: D + '28',
    gross: 300000, retention: 15000, net: 285000 });
  r = act('saveVoucher', { tx: { date: D + '19', kind: 'payment',
    description: 'صرف مقاول', lines: [{ accountId: 'f-cash', amount: 100000 }],
    allocations: [{ partyId: 'f-con', projectId: 'f-proj', billingId: 'f-b2', amount: 100000 }] } });
  st = r.state;

  // عهدة مهندس 50,000 وتصفية جزئية 30,000
  st = mk('saveAdvance', { id: 'f-adv', partyId: 'f-emp', projectId: 'f-proj',
    accountId: 'f-cash', paymentMethod: 'كاش', cashPosted: true,
    date: D + '19', amount: 50000, settled: 0, purpose: 'عهدة موقع' });
  st = mk('saveAdvance', { id: 'f-adv', partyId: 'f-emp', projectId: 'f-proj',
    accountId: 'f-cash', paymentMethod: 'كاش', cashPosted: true,
    date: D + '19', amount: 50000, settled: 30000, settledDate: D + '20',
    settlements: [{ id: 'f-adv-set1', date: D + '20', amount: 30000,
      type: 'expense', projectId: 'f-proj', category: 'مصروفات موقع' }],
    purpose: 'عهدة موقع' });

  // شيك صادر للمورد 200,000 وترحيله (يرتبط بأقدم استلام مفتوح)
  st = mk('saveCheck', { id: 'f-chk', direction: 'out', partyId: 'f-supB',
    amount: 200000, checkNo: '2001', issueDate: D + '20', dueDate: D + '25',
    status: 'pending', accountId: 'f-bank' });
  r = act('postCheck', { id: 'f-chk', accountId: 'f-bank', date: D + '25' });
  st = r.state;

  // يومية عمال 20×500−2,000=8,000 وترحيلها من الخزينة على المشروع
  st = mk('saveLabor', { id: 'f-lab', projectId: 'f-proj', date: D + '20',
    workers: 20, dailyWage: 500, advances: 2000 });
  r = act('postLabor', { id: 'f-lab', accountId: 'f-cash', date: D + '21' });
  st = r.state;

  /* ===== التأكيدات النهائية بالأرقام ===== */
  // الخزينة والبنوك والكروت
  assert.strictEqual(Logic.accountBalance(st, 'f-cash'), 500000 + 600000 - 100000 - 50000 - 8000);
  assert.strictEqual(Logic.accountBalance(st, 'f-bank'), 300000 - 900000 - 200000);
  assert.strictEqual(Logic.totalLiquidity(st), liq0 + 800000 - 658000);
  // المورد: استلامات 1,900,000 مدفوع 1,100,000 باقي 800,000 في كل مكان
  const sr = Logic.supplierReceiptsSummary(st, 'f-supB');
  assert.deepStrictEqual([sr.total, sr.paid, sr.remaining], [1900000, 1100000, 800000]);
  assert.strictEqual(Logic.partyBalance(st, 'f-supB'), -800000);
  assert.strictEqual(Logic.statementFor(st, { type: 'party', id: 'f-supB' }).closing, -800000);
  // العميل والمقاول والموظف
  assert.strictEqual(Logic.partyBalance(st, 'f-client'), 400000);
  assert.strictEqual(Logic.statementFor(st, { type: 'party', id: 'f-client' }).closing, 400000);
  assert.strictEqual(Logic.partyBalance(st, 'f-con'), -200000);
  assert.strictEqual(Logic.partyBalance(st, 'f-emp'), 20000);
  assert.strictEqual(Logic.statementFor(st, { type: 'party', id: 'f-emp' }).closing, 20000);
  assert.strictEqual(Logic.advanceSummary(st, 'f-emp').open, 20000);
  // المشروع: ملخص وكشف ولوحة متابعة بنفس الأرقام
  const sum = Logic.projectSummary(st, 'f-proj');
  assert.strictEqual(sum.contractValue, 4000000);
  assert.strictEqual(sum.received, 600000);
  assert.strictEqual(sum.paid, 138000);
  assert.strictEqual(sum.materialsCost, 304000);
  assert.strictEqual(sum.actualCost, 644000); // مقاول 300 + مواد 304 + عهدة 30 + يومية إجمالي 10
  assert.strictEqual(sum.plannedCost, 2500000);
  assert.strictEqual(sum.expectedProfit, 1500000);
  assert.strictEqual(sum.certified, 950000);
  assert.strictEqual(sum.executedValue, 1000000);
  assert.strictEqual(sum.owed, 200000); // 185 متبقي مقاول +15 احتجازه
  assert.strictEqual(sum.retentionHeldForUs, 50000);
  assert.strictEqual(sum.retentionHeldByUs, 15000);
  assert.strictEqual(Logic.statementFor(st, { type: 'project', id: 'f-proj' }).closing, -142000); // يشمل يومية العمال 8,000
  assert.strictEqual(Logic.projectBalance(st, 'f-proj'), -142000);
  const dash = Logic.dashboardSummary(st, D + '20');
  const row = dash.projects.find(x => x.project.id === 'f-proj');
  assert.strictEqual(row.actualCost, sum.actualCost);
  assert.strictEqual(row.materialsCost, 304000);
  assert.strictEqual(row.executedPct, 25);
  assert.strictEqual(row.expectedProfit, 1500000);
  assert.strictEqual(dash.totals.liquidity, Logic.totalLiquidity(st));
  assert.strictEqual(dash.totals.inventoryValue, 1606000);
  assert.strictEqual(dash.openOrders.remainingValue, 0);
  // التنبيهات: أسمنت تحت الحد + عرض أ قرب يخلص
  const alerts = Logic.homeAlerts(st, D + '20');
  assert.ok(alerts.some(a => a.type === 'low_stock' && a.view === 'warehouse'));
  assert.ok(alerts.some(a => a.type === 'quote_expiring' && a.view === 'purchasing'));
  // وضع المحاسب: كل القيود متوازنة وحساب المخزون = قيمة المخزون
  const journal = Logic.accountantJournal(st);
  assert.ok(journal.every(e => Logic.journalBalanced(e)));
  const trial = Logic.trialBalance(journal);
  assert.strictEqual(trial.find(x => x.code === '1160').balance, 1606000);
  assert.strictEqual(trial.reduce((x, r2) => x + r2.debit, 0),
    trial.reduce((x, r2) => x + r2.credit, 0));
  // البحث يلاقي إذن الاستلام والصنف
  assert.ok(Logic.searchMovements(st, 'حديد تسليح')
    .some(x => x.type === 'goodsReceipt' || x.type === 'stockMove'));
  // النسخة الاحتياطية بكل الجداول صالحة للاستيراد
  const exp = act('exportBackup');
  assert.strictEqual(Logic.validateImportBackup(JSON.parse(exp.json)).ok, true);
});
