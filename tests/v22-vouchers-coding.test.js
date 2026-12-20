'use strict';
/* v22: تعديلات حامد — سند بجهة ومشروع، كل السدادات، فتح الحركة
 * للتعديل، مقايسة تفتح، تكويد كامل، محافظ، وحساب بنك مش خزينة */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Logic = require('../src/shared/logic');

function baseState() {
  return {
    accounts: [
      { id: 'cash', name: 'خزينة المكتب', type: 'cash', openingBalance: 10000, active: true },
      { id: 'wal', name: 'فودافون كاش', type: 'wallet', bankName: 'فودافون كاش', openingBalance: 0, active: true }
    ],
    parties: [{ id: 'c1', name: 'عميل', kind: 'client', openingBalance: 0 }],
    projects: [{ id: 'p1', name: 'مشروع', clientId: 'c1', contractValue: 100000 }],
    billings: [], transactions: []
  };
}
function manualTx(alloc) {
  return { id: 'tx1', date: '2026-12-20', kind: 'receipt',
    requirePartyProject: true,
    lines: [{ accountId: 'cash', method: 'كاش', amount: 5000 }],
    allocations: [Object.assign({ category: 'مستخلص', amount: 5000 }, alloc)] };
}

test('v22 سند يدوي: من غير جهة أو من غير مشروع ما يتحفظش', () => {
  const st = baseState();
  assert.ok(Logic.validateVoucher(manualTx({ projectId: 'p1' }), st).includes('الجهة'));
  assert.ok(Logic.validateVoucher(manualTx({ partyId: 'c1' }), st).includes('المشروع'));
  assert.ok(Logic.validateVoucher(manualTx({}), st));
  assert.strictEqual(
    Logic.validateVoucher(manualTx({ partyId: 'c1', projectId: 'p1' }), st), null);
});

test('v22 سند يدوي: دفع استلام مواد المخزن على المورد بس استثناء', () => {
  const st = baseState();
  st.billings = [{ id: 'gr1', kind: 'supplier_invoice', source: 'goods_receipt',
    partyId: 'c1', gross: 5000, net: 5000, status: 'approved' }];
  const tx = manualTx({ partyId: 'c1', billingId: 'gr1' });
  tx.kind = 'payment';
  assert.strictEqual(Logic.validateVoucher(tx, st), null);
});

test('v22 كل السدادات: قبض وصرف وغير مصنف وإجماليات مترابطة', () => {
  const st = baseState();
  st.transactions = [
    { id: 'a', voucherNo: 'قبض-0001', date: '2026-12-01', kind: 'receipt',
      lines: [{ accountId: 'cash', method: 'كاش', amount: 5000 }],
      allocations: [{ partyId: 'c1', projectId: 'p1', amount: 5000 }] },
    { id: 'b', voucherNo: 'قبض-0002', date: '2026-12-02', kind: 'receipt',
      lines: [{ accountId: 'cash', method: 'كاش', amount: 3000 }],
      allocations: [{ partyId: 'c1', amount: 3000 }] },
    { id: 'c', voucherNo: 'صرف-0001', date: '2026-12-03', kind: 'payment',
      lines: [{ accountId: 'cash', method: 'كاش', amount: 2000 }],
      allocations: [{ projectId: 'p1', amount: 2000 }] },
    { id: 'd', voucherNo: 'تحويل-0001', date: '2026-12-04', kind: 'transfer', fee: 0,
      lines: [{ accountId: 'cash', amount: 1000, dir: 'out' },
              { accountId: 'wal', amount: 1000, dir: 'in' }], allocations: [] },
    { id: 'e', voucherNo: 'قبض-0003', date: '2026-12-05', kind: 'receipt', cancelled: true,
      lines: [{ accountId: 'cash', method: 'كاش', amount: 9000 }],
      allocations: [{ partyId: 'c1', projectId: 'p1', amount: 9000 }] }
  ];
  const all = Logic.voucherList(st, {});
  assert.deepStrictEqual(all.rows.map(r => r.id), ['e', 'c', 'b', 'a']);
  assert.strictEqual(all.totalIn, 8000);
  assert.strictEqual(all.totalOut, 2000);
  assert.strictEqual(all.unclassifiedCount, 2);
  const uncl = Logic.voucherList(st, { unclassifiedOnly: true });
  assert.deepStrictEqual(uncl.rows.map(r => r.id), ['c', 'b']);
  assert.strictEqual(Logic.voucherList(st, { kind: 'receipt' }).rows.length, 3);
  assert.strictEqual(Logic.voucherList(st, { projectId: 'p1' }).rows.length, 3);
});

test('v22 محافظ: الحساب يظهر «محافظ» وطريقة الدفع تحدد الشركة', () => {
  assert.strictEqual(Logic.accountVoucherLabel(
    { type: 'wallet', name: 'فودافون كاش', bankName: 'فودافون كاش' }), 'محافظ');
  assert.strictEqual(Logic.accountVoucherLabel(
    { type: 'wallet', name: 'محفظة الموقع', bankName: 'اتصالات كاش' }),
    'محافظ — محفظة الموقع');
  assert.deepStrictEqual(Logic.methodsForPlace('wallet'),
    ['فودافون كاش', 'أورانج كاش', 'اتصالات كاش', 'WE Pay']);
  const acc = Logic.normalizeAccount({ name: '', type: 'cash' }, 'wallet');
  assert.strictEqual(acc.type, 'wallet');
  assert.strictEqual(acc.name, 'محافظ');
});

test('v22 تكويد بنك: يفضل بنكًا ومش بيظهر خزينة كاش', () => {
  const a = Logic.normalizeAccount(
    { name: 'بنك CIB', type: 'cash', bankName: '' }, 'bank');
  assert.strictEqual(a.type, 'bank');
  assert.strictEqual(a.bankName, 'بنك CIB');
  assert.strictEqual(Logic.accountPlace(a), 'bank');
  const b = Logic.normalizeAccount(
    { name: 'حساب الشركة', type: 'cash', bankName: 'البنك الأهلي' }, '');
  assert.strictEqual(b.type, 'bank');
  const c = Logic.normalizeAccount({ name: 'خزينة المكتب', type: 'bank' }, 'treasury');
  assert.strictEqual(c.type, 'cash');
});

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v22-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  return { handle: (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token })) };
}

test('v22 قاعدة البيانات: منع ناقص، تعديل غير مصنف، حذف، وترابط الأرصدة', () => {
  const db = freshDb();
  const st0 = db.handle('getState', {}).state;
  const cash = st0.accounts.find(a => a.type === 'cash');
  const client = st0.parties.find(p => p.kind === 'client');
  const proj = st0.projects[0];
  assert.ok(cash && client && proj, 'بيانات تجريبية كاملة');
  const bal0 = Logic.accountBalance(st0, cash.id);

  // سند يدوي ناقص مشروع يترفض في طبقة الحفظ نفسها
  let r = db.handle('saveVoucher', { tx: {
    id: 'v22-bad', date: '2026-12-20', kind: 'receipt', requirePartyProject: true,
    lines: [{ accountId: cash.id, method: 'كاش', amount: 7000 }],
    allocations: [{ partyId: client.id, category: 'مستخلص', amount: 7000 }] } });
  assert.strictEqual(r.ok, false);
  assert.ok(r.error.includes('المشروع'));

  // سند قديم غير مصنف (من غير علامة اليدوي) يظهر في القائمة
  r = db.handle('saveVoucher', { tx: {
    id: 'v22-old', date: '2026-12-20', kind: 'receipt',
    lines: [{ accountId: cash.id, method: 'كاش', amount: 7000 }],
    allocations: [{ partyId: client.id, category: 'مستخلص', amount: 7000 }] } });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  let list = Logic.voucherList(r.state, { unclassifiedOnly: true });
  assert.ok(list.rows.some(x => x.id === 'v22-old'));
  assert.strictEqual(Logic.accountBalance(r.state, cash.id), bal0 + 7000);

  // تعديله بإضافة المشروع: نفس السند ورقم الإذن، ويتصنف
  const saved = r.state.transactions.find(t => t.id === 'v22-old');
  r = db.handle('saveVoucher', { tx: Object.assign({}, saved, {
    requirePartyProject: true,
    allocations: [{ partyId: client.id, projectId: proj.id,
      category: 'مستخلص', amount: 9000 }],
    lines: [{ accountId: cash.id, method: 'كاش', amount: 9000 }] }) });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  list = Logic.voucherList(r.state, { unclassifiedOnly: true });
  assert.ok(!list.rows.some(x => x.id === 'v22-old'));
  assert.strictEqual(Logic.accountBalance(r.state, cash.id), bal0 + 9000);
  const edited = r.state.transactions.find(t => t.id === 'v22-old');
  assert.strictEqual(edited.voucherNo, saved.voucherNo);

  // حذف الغلط (إلغاء): يتشال من الرصيد ويفضل باين ملغي
  r = db.handle('cancelVoucher', { id: 'v22-old', reason: 'اتسجل غلط' });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(Logic.accountBalance(r.state, cash.id), bal0);
  const after = Logic.voucherList(r.state, {});
  assert.ok(after.rows.some(x => x.id === 'v22-old' && x.cancelled));
});

test('v22 قاعدة البيانات: تكويد بنك من مكان البنك يتحفظ بنكًا', () => {
  const db = freshDb();
  const r = db.handle('saveAccount', {
    item: { id: 'v22-bank', name: 'بنك CIB', type: 'cash', bankName: '',
      accountNo: '123', currency: 'EGP', openingBalance: 0, active: true },
    placeHint: 'bank' });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  const acc = r.state.accounts.find(a => a.id === 'v22-bank');
  assert.strictEqual(acc.type, 'bank');
  assert.strictEqual(Logic.accountPlace(acc), 'bank');
});

test('v22 واجهة: مقايسة تفتح، كل السدادات، تعديل حركة، تكويد كامل', () => {
  const app = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  // سبب عطل المقايسة كان params غير معرّفة داخل boqTabHtml
  const boq = app.slice(app.indexOf('function boqTabHtml'),
    app.indexOf('function coLineRow'));
  assert.ok(!boq.includes('scopeFilterHtml(params)'), 'المقايسة من غير params مكسورة');
  assert.ok(app.includes("view:'vouchers',label:'كل السدادات'"));
  assert.ok(app.includes('VIEWS.vouchers=function'));
  assert.ok(app.includes("data-act=\"edit-movement\""), 'فتح وتعديل من القوائم');
  assert.ok(app.includes('function editMovement(id)'));
  assert.ok(app.includes('function voucherDraftFromTx(t)'));
  assert.ok(app.includes('showPartyCodingModal'), 'تكويد عميل كامل');
  assert.ok(app.includes('showProjectCodingModal'), 'تكويد مشروع كامل');
  assert.ok(app.includes('showAccountCodingModal'), 'تكويد حساب كامل');
  assert.ok(app.includes('تكويد حساب بنك كامل'));
  assert.ok(app.includes('accountVoucherLabel'), 'الحساب يظهر محافظ');
  assert.ok(!app.includes("promptBox(isReceipt?'عميل جديد'"), 'مش اسم بس');
  assert.ok(!app.includes("promptBox('مشروع جديد'"), 'مش اسم بس');
  assert.ok(!app.includes("promptBox('خزينة / حساب جديد'"), 'مش اسم بس');
});
