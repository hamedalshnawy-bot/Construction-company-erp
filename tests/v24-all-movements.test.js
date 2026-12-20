'use strict';
/* v24: شاشة «كل الحركات» — سجل موحد، فلاتر، حذف محروس،
 * تعديل نفس السجل، وترابط الأرقام من مصدر واحد */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Logic = require('../src/shared/logic');

function richState() {
  return {
    settings: { closedThrough: '', fxRates: { USD: 50 } },
    accounts: [{ id: 'cash', name: 'خزينة المكتب', type: 'cash',
      openingBalance: 100000, active: true, currency: 'EGP' }],
    parties: [
      { id: 'c1', name: 'عميل النيل', kind: 'client', openingBalance: 0 },
      { id: 's1', name: 'مورد الأسمنت', kind: 'supplier', openingBalance: 0 },
      { id: 'e1', name: 'مهندس الموقع', kind: 'employee', openingBalance: 0 },
      { id: 'w1', name: 'عامل يومية', kind: 'worker', openingBalance: 0 }],
    projects: [{ id: 'p1', name: 'برج النيل', clientId: 'c1', contractValue: 1000000 }],
    transactions: [
      { id: 't-rec', date: '2026-12-01', kind: 'receipt', voucherNo: 'قبض-001',
        description: 'دفعة مستخلص', responsible: 'حامد',
        lines: [{ accountId: 'cash', amount: 50000 }],
        allocations: [{ partyId: 'c1', projectId: 'p1', amount: 50000 }] },
      { id: 't-pay', date: '2026-12-02', kind: 'payment', voucherNo: 'صرف-001',
        description: 'مصروف نقل', category: 'نقل ومحروقات',
        lines: [{ accountId: 'cash', amount: 3000 }],
        allocations: [{ partyId: 's1', projectId: 'p1', amount: 3000 }] },
      { id: 't-own-in', date: '2026-12-03', kind: 'owner_in', voucherNo: 'صاحب-001',
        description: 'صاحب الشركة حط فلوس',
        lines: [{ accountId: 'cash', amount: 20000 }],
        allocations: [{ amount: 20000 }] },
      { id: 't-own-out', date: '2026-12-04', kind: 'owner_out', voucherNo: 'صاحب-002',
        description: 'صاحب الشركة أخد فلوس',
        lines: [{ accountId: 'cash', amount: 5000 }],
        allocations: [{ amount: 5000 }] },
      { id: 't-lab-pay', date: '2026-12-05', kind: 'payment', voucherNo: 'صرف-002',
        description: 'دفع يومية', sourceRef: { type: 'labor', id: 'lab1' },
        lines: [{ accountId: 'cash', amount: 8000 }],
        allocations: [{ projectId: 'p1', amount: 8000 }] },
      { id: 't-rec-pay', date: '2026-12-06', kind: 'payment', voucherNo: 'صرف-003',
        description: 'إيجار', sourceRef: { type: 'recurring', id: 'rec1' },
        lines: [{ accountId: 'cash', amount: 15000 }],
        allocations: [{ projectId: 'p1', amount: 15000 }] },
      { id: 't-ret', date: '2026-12-07', kind: 'receipt', voucherNo: 'قبض-002',
        description: 'استرداد احتجاز', sourceRef: { type: 'retentionRelease', id: 'rel1' },
        lines: [{ accountId: 'cash', amount: 10000 }],
        allocations: [{ partyId: 'c1', projectId: 'p1', amount: 10000 }] }],
    advances: [{ id: 'adv1', partyId: 'e1', projectId: 'p1', date: '2026-12-02',
      amount: 30000, settled: 12000, settledDate: '2026-12-08',
      purpose: 'عهدة موقع', voucherNo: 'عهدة-001' }],
    labor: [{ id: 'lab1', projectId: 'p1', workerId: 'w1', date: '2026-12-05',
      workers: 20, dailyWage: 500, advances: 2000, notes: 'صب سقف' }],
    guarantees: [{ id: 'g1', partyId: 'c1', projectId: 'p1', kind: 'ابتدائي',
      bankName: 'بنك مصر', amount: 50000, cover: 10000, commission: 500,
      issueDate: '2026-12-01', expiryDate: '2027-06-01', status: 'ساري' }],
    billings: [{ id: 'b1', kind: 'client_cert', partyId: 'c1', projectId: 'p1',
      date: '2026-12-01', number: 'مستخلص-001', gross: 200000,
      retention: 10000, net: 190000, status: 'approved' }],
    retentionReleases: [{ id: 'rel1', direction: 'client', partyId: 'c1',
      projectId: 'p1', accountId: 'cash', date: '2026-12-07', amount: 10000,
      kind: 'partial', txId: 't-ret', voucherNo: 'قبض-002' }],
    recurring: [{ id: 'rec1', name: 'إيجار مكتب', amount: 15000,
      category: 'مصروفات إدارية', projectId: 'p1', dayOfMonth: 1, active: true }],
    checks: [{ id: 'chk1', direction: 'out', partyId: 's1', projectId: 'p1',
      accountId: 'cash', amount: 7000, checkNo: '1001', bankName: 'بنك مصر',
      issueDate: '2026-12-03', dueDate: '2026-12-20', status: 'pending' }],
    materials: [{ id: 'm1', name: 'أسمنت', unit: 'طن', code: 'MAT-0001' }],
    stockMoves: [{ id: 'sm1', kind: 'in', materialId: 'm1', locationId: 'main',
      date: '2026-12-02', number: 'وارد مخزن-0001', qty: 10, unitPrice: 3000,
      amount: 30000, supplierId: 's1', billingId: 'b-stock' }],
    purchaseRequests: [{ id: 'pr1', projectId: 'p1', date: '2026-12-02',
      number: 'طلب شراء-0001', status: 'approved', requestedBy: 'مهندس',
      lines: [{ materialId: 'm1', description: 'أسمنت', unit: 'طن', qty: 10 }] }],
    quotations: [{ id: 'q1', requestId: 'pr1', supplierId: 's1',
      date: '2026-12-03', number: 'عرض سعر-0001', status: 'selected',
      lines: [{ materialId: 'm1', description: 'أسمنت', unit: 'طن', qty: 10, unitPrice: 3100 }] }],
    purchaseOrders: [{ id: 'po1', requestId: 'pr1', quotationId: 'q1',
      supplierId: 's1', projectId: 'p1', date: '2026-12-04',
      number: 'أمر توريد-0001', status: 'open', total: 31000,
      lines: [{ materialId: 'm1', description: 'أسمنت', unit: 'طن', qty: 10, unitPrice: 3100 }] }],
    goodsReceipts: [{ id: 'gr1', orderId: 'po1', supplierId: 's1', projectId: 'p1',
      locationId: 'p1', date: '2026-12-05', number: 'إذن استلام-0001',
      total: 31000, billingId: 'b-gr', receivedBy: 'أمين المخزن',
      lines: [{ materialId: 'm1', description: 'أسمنت', unit: 'طن', qty: 10, unitPrice: 3100 }] }],
    budgets: [{ id: 'bud1', projectId: 'p1', category: 'أعمال محارة', planned: 40000 }],
    boqItems: [{ id: 'boq1', projectId: 'p1', description: 'خرسانة',
      quantity: 100, unit: 'م3', unitPrice: 5000 }],
    changeOrders: [{ id: 'co1', projectId: 'p1', date: '2026-12-06',
      number: 'أمر تغيير-001', reason: 'زيادة بند', status: 'draft',
      lines: [{ description: 'خرسانة', unit: 'م3', deltaQty: 10, unitPrice: 5000 }] }],
    cashCounts: [{ id: 'cc1', accountId: 'cash', date: '2026-12-09',
      bookBalance: 149000, counted: 149000, diff: 0, denominations: { 200: 745 } }],
    openingEntries: [{ id: 'op1', date: '2026-01-01', voucherNo: 'افتتاحي-001',
      description: 'افتتاحي', lines: [{ code: '1010', debit: 100000, credit: 0 },
        { code: '3010', debit: 0, credit: 100000 }] }],
    manualEntries: [{ id: 'man1', date: '2026-12-09', voucherNo: 'يدوي-001',
      description: 'تسوية', lines: [{ code: '5020', debit: 1000, credit: 0 },
        { code: '1010', debit: 0, credit: 1000 }] }],
    journal: [], auditLog: [], chartAccounts: []
  };
}

test('v24 سجل موحد: كل الأنواع موجودة مرة واحدة بمجموعاتها', () => {
  const data = Logic.movementList(richState(), {});
  const types = data.rows.map(r => r.type);
  for (const t of ['transaction', 'advance', 'advanceSettlement', 'labor',
    'guarantee', 'retentionHeld', 'retentionRelease', 'recurring', 'check',
    'billing', 'stockMove', 'purchaseRequest', 'quotation', 'purchaseOrder',
    'goodsReceipt', 'budget', 'boqItem', 'changeOrder', 'cashCount',
    'openingEntry', 'manualEntry'])
    assert.ok(types.includes(t), t);
  const byId = id => data.rows.find(r => r.id === id);
  assert.strictEqual(byId('t-own-in').group, 'owner');
  assert.strictEqual(byId('t-own-out').group, 'owner');
  assert.strictEqual(byId('t-lab-pay').group, 'labor');
  assert.strictEqual(byId('t-rec-pay').group, 'recurring');
  assert.strictEqual(byId('t-ret').group, 'retention');
  assert.strictEqual(byId('t-pay').group, 'payment');
  assert.strictEqual(new Set(data.rows.map(r => r.key)).size, data.rows.length);
  assert.strictEqual(data.totalCount, data.rows.length);
});

test('v24 إجمالي نقدي: من السندات الفعلية بس من غير حساب مزدوج', () => {
  const data = Logic.movementList(richState(), {});
  // داخل: 50 قبض + 20 صاحب + 10 استرداد = 80
  // خارج: 3 مصروف + 5 صاحب + 8 يومية + 15 متكرر = 31
  assert.strictEqual(data.cashIn, 80000);
  assert.strictEqual(data.cashOut, 31000);
  assert.strictEqual(data.cashNet, 49000);
  const owner = Logic.movementList(richState(), { group: 'owner' });
  assert.strictEqual(owner.rows.length, 2);
  assert.strictEqual(owner.cashNet, 15000);
});

test('v24 فلاتر: نوع ومشروع وجهة وفترة وبحث عربي ومبلغ', () => {
  const st = richState();
  assert.ok(Logic.movementList(st, { group: 'labor' }).rows
    .every(r => r.group === 'labor'));
  assert.ok(Logic.movementList(st, { projectId: 'p1' }).rows.length > 10);
  assert.ok(Logic.movementList(st, { partyId: 's1' }).rows
    .every(r => r.partyIds.includes('s1')));
  const period = Logic.movementList(st, { from: '2026-12-05', to: '2026-12-06' });
  assert.ok(period.rows.length > 0);
  assert.ok(period.rows.every(r => r.date >= '2026-12-05' && r.date <= '2026-12-06'));
  assert.ok(Logic.movementList(st, { q: 'برج النيل' }).rows.length > 0);
  assert.ok(Logic.movementList(st, { q: '50000' }).rows
    .some(r => r.id === 't-rec'));
  assert.strictEqual(Logic.movementList(st, { q: 'مش موجود خالص' }).rows.length, 0);
});

test('v24 حذف محروس: المرتبط يترفض بشرح، والحر يعدي', () => {
  const st = richState();
  assert.match(Logic.movementDeleteError(st, 'labor', 'lab1'), /إلغِ سند الدفع/);
  assert.match(Logic.movementDeleteError(st, 'recurring', 'rec1'), /اترحّل/);
  assert.match(Logic.movementDeleteError(st, 'retentionHeld', 'b1'), /جزء من مستخلصه/);
  assert.match(Logic.movementDeleteError(st, 'purchaseRequest', 'pr1'), /عروض أسعار/);
  assert.match(Logic.movementDeleteError(st, 'quotation', 'q1'), /أمر توريد/);
  assert.match(Logic.movementDeleteError(st, 'purchaseOrder', 'po1'), /استلم منه مواد/);
  assert.strictEqual(Logic.movementDeleteError(st, 'transaction', 't-pay'), null);
  assert.strictEqual(Logic.movementDeleteError(st, 'advanceSettlement', 'adv1'), null);
  assert.strictEqual(Logic.movementDeleteError(st, 'guarantee', 'g1'), null);
  assert.strictEqual(Logic.movementDeleteError(st, 'check', 'chk1'), null);
  st.transactions.find(t => t.id === 't-pay').cancelled = true;
  assert.match(Logic.movementDeleteError(st, 'transaction', 't-pay'), /ملغي أصلًا/);
  st.settings.closedThrough = '2026-12-31';
  assert.ok(Logic.movementDeleteError(st, 'guarantee', 'g1'));
  assert.ok(Logic.movementDeleteError(st, 'cashCount', 'cc1'));
});

test('v24 صلاحيات: قسم كل الحركات والقسم الأصلي', () => {
  assert.ok(Logic.PERMISSION_SECTIONS.some(x => x.id === 'movements'));
  assert.deepStrictEqual(
    Logic.actionPermissions('deleteMovement', { type: 'labor' }, true),
    [['movements', 'delete'], ['labor', 'delete']]);
  assert.strictEqual(Logic.movementSectionOf('labor'), 'labor');
  assert.strictEqual(Logic.movementSectionOf('goodsReceipt'), 'purchasing');
  assert.deepStrictEqual(
    Logic.actionPermissions('updateRetentionRelease', {}, true),
    [['guarantees', 'edit'], ['vouchers', 'edit']]);
});

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v24-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  const ok = (action, data) => {
    const r = call(action, data);
    assert.strictEqual(r.ok, true, action + ': ' + r.error);
    return r;
  };
  return { call, ok };
}

test('v24 قاعدة بيانات: صاحب شركة وسلفة وتسوية وحذف مترابط', () => {
  const { call, ok } = freshDb();
  let st = call('getState').state;
  const acc = st.accounts[0];
  const emp = st.parties.find(p => p.kind === 'employee') || st.parties[0];
  const proj = st.projects[0];
  const bal0 = Logic.accountBalance(st, acc.id);
  let r = ok('saveVoucher', { tx: { date: '2026-12-20', kind: 'owner_in',
    description: 'حطيت في الشركة', responsible: 'صاحب الشركة',
    category: 'صاحب الشركة',
    lines: [{ accountId: acc.id, method: 'كاش', amount: 12345 }],
    allocations: [{ amount: 12345 }] } });
  const ownerTx = r.state.transactions.find(t => t.kind === 'owner_in');
  assert.strictEqual(Logic.accountBalance(r.state, acc.id), bal0 + 12345);
  assert.ok(Logic.movementList(r.state, { group: 'owner' }).rows
    .some(x => x.id === ownerTx.id));
  r = ok('deleteMovement', { type: 'transaction', id: ownerTx.id, reason: 'غلط' });
  assert.strictEqual(Logic.accountBalance(r.state, acc.id), bal0);
  assert.strictEqual(r.state.transactions.find(t => t.id === ownerTx.id).cancelled, true);
  // سلفة + تسوية جزئية، حذف التسوية يرجعها مفتوحة، وحذف السلفة يشيلها
  r = ok('saveAdvance', { item: { partyId: emp.id, projectId: proj.id,
    accountId: acc.id, paymentMethod: 'كاش', cashPosted: true,
    date: '2026-12-20', amount: 9000, settled: 4000,
    settledDate: '2026-12-21', purpose: 'عهدة اختبار' } });
  const adv = r.state.advances.find(a => a.purpose === 'عهدة اختبار');
  r = ok('deleteMovement', { type: 'advanceSettlement', id: adv.id });
  assert.strictEqual(Logic.settledValue(
    r.state.advances.find(a => a.id === adv.id)), 0);
  r = ok('deleteMovement', { type: 'advance', id: adv.id });
  assert.ok(!r.state.advances.some(a => a.id === adv.id));
  assert.ok(r.state.auditLog.some(a => a.entityType === 'advance'));
});

test('v24 قاعدة بيانات: احتجاز تعديل وحذف، ومخزن ومشتريات تعديل وحذف', () => {
  const { call, ok } = freshDb();
  let st = call('getState').state;
  const acc = st.accounts[0];
  const client = st.parties.find(p => p.kind === 'client');
  const sup = st.parties.find(p => p.kind === 'supplier');
  const proj = st.projects[0];
  let r = ok('saveBilling', { item: { kind: 'client_cert', partyId: client.id,
    projectId: proj.id, date: '2026-12-01', gross: 100000, retention: 10000,
    net: 90000, status: 'approved' } });
  const bil = r.state.billings.find(b => b.gross === 100000);
  const retBefore = Logic.retentionSummary(r.state,
    { projectId: proj.id }).client.remaining;
  r = ok('releaseRetention', { direction: 'client', partyId: client.id,
    projectId: proj.id, accountId: acc.id, date: '2026-12-10',
    amount: 4000, kind: 'partial', notes: '' });
  const rel = r.state.retentionReleases[0];
  const voucherNo = rel.voucherNo;
  r = ok('updateRetentionRelease', { id: rel.id, direction: 'client',
    partyId: client.id, projectId: proj.id, accountId: acc.id,
    date: '2026-12-11', amount: 6000, kind: 'partial', notes: 'تعديل' });
  assert.strictEqual(r.state.retentionReleases[0].amount, 6000);
  assert.strictEqual(r.state.retentionReleases[0].voucherNo, voucherNo);
  assert.strictEqual(Logic.retentionSummary(r.state,
    { projectId: proj.id }).client.remaining, retBefore - 6000);
  r = ok('deleteMovement', { type: 'retentionRelease', id: rel.id });
  assert.strictEqual(r.state.retentionReleases.length, 0);
  assert.strictEqual(Logic.retentionSummary(r.state,
    { projectId: proj.id }).client.remaining, retBefore);
  assert.ok(bil.id);
  // مخزن: وارد بمورد، تعديل نفس الحركة، حذف يشيل مستحق المورد معاها
  r = ok('saveMaterial', { item: { name: 'حديد اختبار', unit: 'طن', minQty: 0 } });
  const mat = r.state.materials.find(m => m.name === 'حديد اختبار');
  r = ok('saveStockMove', { item: { kind: 'in', date: '2026-12-12',
    materialId: mat.id, locationId: 'main', qty: 2, unitPrice: 40000,
    supplierId: sup.id } });
  const mv = r.state.stockMoves.find(m => m.materialId === mat.id);
  r = ok('saveStockMove', { item: { id: mv.id, kind: 'in', date: '2026-12-12',
    materialId: mat.id, locationId: 'main', qty: 3, unitPrice: 40000,
    supplierId: sup.id } });
  assert.strictEqual(r.state.stockMoves.find(m => m.id === mv.id).qty, 3);
  assert.strictEqual(r.state.billings.find(b => b.id === mv.billingId).net, 120000);
  r = ok('deleteMovement', { type: 'stockMove', id: mv.id });
  assert.ok(!r.state.stockMoves.some(m => m.id === mv.id));
  assert.ok(!r.state.billings.some(b => b.id === mv.billingId));
  // مشتريات: طلب وعرض وأمر واستلام، تعديل الاستلام، حذف محروس ثم حذف
  r = ok('savePurchaseRequest', { item: { date: '2026-12-13', projectId: proj.id,
    status: 'draft', lines: [{ materialId: mat.id, description: 'حديد اختبار',
      unit: 'طن', qty: 1 }] } });
  const pr = r.state.purchaseRequests[0];
  ok('purchaseRequestStatus', { id: pr.id, status: 'approved' });
  r = ok('saveQuotation', { item: { requestId: pr.id, supplierId: sup.id,
    date: '2026-12-13', lines: [{ materialId: mat.id,
      description: 'حديد اختبار', unit: 'طن', qty: 1, unitPrice: 41000 }] } });
  const quote = r.state.quotations[0];
  ok('selectQuotation', { id: quote.id });
  r = ok('createPurchaseOrder', { quotationId: quote.id, date: '2026-12-14' });
  const order = r.state.purchaseOrders[0];
  r = ok('savePurchaseOrder', { id: order.id, date: '2026-12-15',
    expectedDate: '2026-12-20', note: 'مستعجل' });
  assert.strictEqual(r.state.purchaseOrders[0].note, 'مستعجل');
  assert.strictEqual(r.state.purchaseOrders[0].total, 41000);
  r = ok('saveGoodsReceipt', { item: { orderId: order.id, date: '2026-12-16',
    locationId: 'main', lines: [{ materialId: mat.id,
      description: 'حديد اختبار', unit: 'طن', qty: 1, unitPrice: 41000 }] } });
  const gr = r.state.goodsReceipts[0];
  r = ok('saveGoodsReceipt', { item: { id: gr.id, orderId: order.id,
    date: '2026-12-16', locationId: 'main',
    lines: [{ materialId: mat.id, description: 'حديد اختبار', unit: 'طن',
      qty: 1, unitPrice: 42000 }] } });
  assert.strictEqual(r.state.goodsReceipts[0].total, 42000);
  assert.strictEqual(r.state.billings.find(b => b.id === gr.billingId).net, 42000);
  assert.strictEqual(call('deleteMovement',
    { type: 'purchaseOrder', id: order.id }).ok, false);
  r = ok('deleteMovement', { type: 'goodsReceipt', id: gr.id });
  assert.strictEqual(r.state.goodsReceipts.length, 0);
  assert.ok(!r.state.billings.some(b => b.id === gr.billingId));
  r = ok('deleteMovement', { type: 'purchaseOrder', id: order.id });
  assert.strictEqual(r.state.purchaseOrders[0].status, 'cancelled');
});

test('v24 واجهة: شاشة كل الحركات وقائمة صاحب الشركة وروابط التعديل', () => {
  const app = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
  const browser = fs.readFileSync(
    path.join(__dirname, '../src/browser/browser-api.js'), 'utf8');
  assert.ok(app.includes("{view:'movements',label:'كل الحركات'"));
  assert.ok(app.includes('VIEWS.movements=function'));
  assert.ok(app.includes('حركات صاحب الشركة ('));
  assert.ok(app.includes('data-act="movement-open"'));
  assert.ok(app.includes('data-act="movement-delete"'));
  assert.ok(app.includes('openMovementRecord'));
  assert.ok(!app.includes('tdOut.amount'));
  assert.ok(browser.includes('function deleteMovement'));
  assert.ok(browser.includes('function updateRetentionRelease'));
  assert.ok(app.includes('تواصل معنا'));
  assert.ok(app.includes('01113210087'));
});
