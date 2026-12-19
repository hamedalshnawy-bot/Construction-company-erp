'use strict';
/* اختبارات v16: تعديل بنود الخطة والموازنة + فلتر مشاريع/مستخلصات
 * الجهة في سند القبض/الصرف. منطق نقي + قاعدة بيانات فعلية. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');

function baseState() {
  return {
    parties: [
      { id: 'c1', kind: 'client', name: 'المنزلاوي' },
      { id: 'c2', kind: 'client', name: 'عميل تاني' },
      { id: 's1', kind: 'supplier', name: 'مورد حديد' }
    ],
    projects: [
      { id: 'p1', name: 'عين شمس', clientId: 'c1', contractValue: 5000000 },
      { id: 'p2', name: 'التجمع', clientId: 'c1', contractValue: 3000000 },
      { id: 'p3', name: 'زايد', clientId: 'c2', contractValue: 2000000 },
      { id: 'p4', name: 'أكتوبر', clientId: null, contractValue: 1000000 }
    ],
    accounts: [{ id: 'a1', name: 'خزينة', kind: 'cash', openingBalance: 0 }],
    transactions: [], billings: [], budgets: [], advances: []
  };
}

test('v16 خطة: تعديل بند يزوّد ويقلّل وكل الأرقام المرتبطة تتحدث من مصدر واحد', () => {
  const st = baseState();
  st.budgets = [
    { id: 'b1', projectId: 'p1', category: 'أجور عمال', planned: 600000, notes: '' },
    { id: 'b2', projectId: 'p1', category: 'مواد بناء', planned: 200000, notes: '' }
  ];
  st.transactions = [{
    id: 't1', kind: 'payment', date: '2026-12-18', cancelled: false,
    lines: [{ accountId: 'a1', method: 'كاش', amount: 100000 }],
    allocations: [{ partyId: null, projectId: 'p1', category: 'أجور عمال', amount: 100000 }]
  }];
  let plan = Logic.budgetPlanSummary(st, 'p1');
  assert.strictEqual(plan.totalPlanned, 800000);
  assert.strictEqual(plan.totalActual, 100000);
  assert.strictEqual(plan.totalDiff, 700000);
  assert.strictEqual(plan.lines.find(l => l.category === 'أجور عمال').pct, 17);
  assert.strictEqual(Logic.projectSummary(st, 'p1').plannedCost, 800000);
  assert.strictEqual(Logic.projectSummary(st, 'p1').expectedProfit, 4200000);
  // زوّد بند الأجور وقلّل بند المواد — زي ما حامد طلب
  st.budgets[0].planned = 900000;
  st.budgets[1].planned = 150000;
  plan = Logic.budgetPlanSummary(st, 'p1');
  assert.strictEqual(plan.totalPlanned, 1050000);
  assert.strictEqual(plan.totalDiff, 950000);
  assert.strictEqual(plan.lines.find(l => l.category === 'أجور عمال').pct, 11);
  const sum = Logic.projectSummary(st, 'p1');
  assert.strictEqual(sum.plannedCost, 1050000);
  assert.strictEqual(sum.expectedProfit, 3950000);
  const dash = Logic.dashboardSummary(st, '2026-12-18');
  const row = dash.projects.find(p => p.id === 'p1') || dash.projects[0];
  assert.ok(row, 'لوحة المتابعة فيها المشروع');
});

test('v16 خطة: مبلغ صفر أو سالب مرفوض برسالة عربية بسيطة', () => {
  const st = baseState();
  for (const planned of [0, -5000, '', 'abc', NaN]) {
    const err = Logic.validateBudgetItem(st,
      { id: 'b1', projectId: 'p1', category: 'مواد بناء', planned });
    assert.ok(err && err.includes('أكبر من صفر'), 'planned=' + planned);
  }
  assert.strictEqual(Logic.validateBudgetItem(st,
    { id: 'b1', projectId: 'p1', category: 'مواد بناء', planned: 1 }), null);
  assert.ok(Logic.validateBudgetItem(st,
    { projectId: 'nope', category: 'مواد بناء', planned: 100 }));
  assert.ok(Logic.validateBudgetItem(st,
    { projectId: 'p1', category: ' ', planned: 100 }));
});

test('v16 خطة: حذف بند بلا صرف مسموح، وبند عليه صرف فعلي ممنوع مع شرح', () => {
  const st = baseState();
  st.budgets = [
    { id: 'b1', projectId: 'p1', category: 'أجور عمال', planned: 600000 },
    { id: 'b2', projectId: 'p1', category: 'مواد بناء', planned: 200000 }
  ];
  assert.strictEqual(Logic.budgetDeleteError(st, 'b1'), null);
  st.transactions = [{
    id: 't1', kind: 'payment', date: '2026-12-18', cancelled: false,
    lines: [{ accountId: 'a1', method: 'كاش', amount: 50000 }],
    allocations: [{ partyId: null, projectId: 'p1', category: 'أجور عمال', amount: 50000 }]
  }];
  const err = Logic.budgetDeleteError(st, 'b1');
  assert.ok(err && err.includes('اتصرف عليه فعلًا') && err.includes('عدّل مبلغه'));
  assert.strictEqual(Logic.budgetDeleteError(st, 'b2'), null);
  // سند ملغي لا يمنع الحذف
  st.transactions[0].cancelled = true;
  assert.strictEqual(Logic.budgetDeleteError(st, 'b1'), null);
  assert.ok(Logic.budgetDeleteError(st, 'missing'));
});

test('v16 سند قبض: اختيار العميل يعرض مشاريعه بس، وكل المشاريع خيار متاح', () => {
  const st = baseState();
  assert.deepStrictEqual(
    Logic.projectsForParty(st, 'c1', '', false).map(p => p.id), ['p1', 'p2']);
  assert.deepStrictEqual(
    Logic.projectsForParty(st, 'c2', '', false).map(p => p.id), ['p3']);
  // خيار «كل المشاريع» يفك الفلتر
  assert.strictEqual(Logic.projectsForParty(st, 'c1', '', true).length, 4);
  // من غير جهة: كل المشاريع
  assert.strictEqual(Logic.projectsForParty(st, '', '', false).length, 4);
  // مشروع مختار حاليًا يفضل ظاهر حتى لو مش بتاع العميل (مسودة قديمة)
  assert.ok(Logic.projectsForParty(st, 'c1', 'p3', false).some(p => p.id === 'p3'));
});

test('v16 سند صرف: مشاريع المورد من مستخلصاته وسنداته، وبلا علاقة لا تقييد', () => {
  const st = baseState();
  st.billings = [{ id: 'bl1', kind: 'supplier_invoice', partyId: 's1',
    projectId: 'p2', gross: 100000, net: 100000, status: 'approved' }];
  assert.deepStrictEqual(
    Logic.projectsForParty(st, 's1', '', false).map(p => p.id), ['p2']);
  const st2 = baseState();
  assert.strictEqual(Logic.projectsForParty(st2, 's1', '', false).length, 4);
});

test('v16 سند: المستخلصات بتاعة الجهة والمشروع المختار بس', () => {
  const st = baseState();
  st.billings = [
    { id: 'bl1', kind: 'client_cert', partyId: 'c1', projectId: 'p1', gross: 500000, net: 500000, status: 'approved' },
    { id: 'bl2', kind: 'client_cert', partyId: 'c1', projectId: 'p2', gross: 300000, net: 300000, status: 'approved' },
    { id: 'bl3', kind: 'client_cert', partyId: 'c2', projectId: 'p3', gross: 200000, net: 200000, status: 'approved' }
  ];
  assert.deepStrictEqual(
    Logic.billingsForParty(st, 'c1', '', '').map(b => b.id), ['bl1', 'bl2']);
  assert.deepStrictEqual(
    Logic.billingsForParty(st, 'c1', 'p1', '').map(b => b.id), ['bl1']);
  assert.deepStrictEqual(
    Logic.billingsForParty(st, 'c2', 'p1', '').map(b => b.id), []);
});

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v16-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  return { handle: (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token })) };
}

test('v16 قاعدة البيانات: حفظ وتعديل وحذف بند خطة مع التحقق', () => {
  const db = freshDb();
  const st0 = db.handle('getState', {});
  const proj = (st0.state.projects || [])[0];
  assert.ok(proj, 'بيانات تجريبية فيها مشروع');
  let r = db.handle('saveBudget', { item: { id: 'bud-test-1', projectId: proj.id,
    category: 'صيانة', planned: 100000, notes: 'أول مرة' } });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  // تعديل: تزويد
  r = db.handle('saveBudget', { item: { id: 'bud-test-1', projectId: proj.id,
    category: 'صيانة', planned: 175000, notes: 'زوّدنا' } });
  assert.strictEqual(r.ok, true);
  let saved = r.state.budgets.find(b => b.id === 'bud-test-1');
  assert.strictEqual(saved.planned, 175000);
  assert.strictEqual(saved.notes, 'زوّدنا');
  // صفر مرفوض
  r = db.handle('saveBudget', { item: { id: 'bud-test-1', projectId: proj.id,
    category: 'صيانة', planned: 0, notes: '' } });
  assert.strictEqual(r.ok, false);
  assert.ok(r.error.includes('أكبر من صفر'));
  // حذف بلا صرف
  r = db.handle('deleteBudget', { id: 'bud-test-1' });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.ok(!r.state.budgets.some(b => b.id === 'bud-test-1'));
});

test('v16 مكان الفلوس: خزينة وبنك وإنستا ومحافظ وطرق كل مكان', () => {
  assert.deepStrictEqual(Logic.PLACE_TYPES.map(p => p.name),
    ['خزينة', 'بنك', 'إنستا', 'محافظ']);
  assert.deepStrictEqual(Logic.methodsForPlace('treasury'), ['كاش']);
  assert.deepStrictEqual(Logic.methodsForPlace('bank'),
    ['تحويل بنكي', 'InstaPay', 'شيك']);
  assert.deepStrictEqual(Logic.methodsForPlace('insta'), ['InstaPay']);
  assert.deepStrictEqual(Logic.methodsForPlace('wallet'),
    ['فودافون كاش', 'أورانج كاش', 'اتصالات كاش', 'WE Pay']);
});

test('v16 مكان الفلوس: الحسابات تتفلتر حسب النوع والبيانات القديمة متوافقة', () => {
  const st = baseState();
  st.accounts = [
    { id: 'a1', name: 'خزينة رئيسية', type: 'cash', active: true },
    { id: 'a2', name: 'بنك مصر', type: 'bank', bankName: 'بنك مصر', active: true },
    { id: 'a3', name: 'InstaPay الشركة', type: 'wallet', bankName: 'InstaPay', active: true },
    { id: 'a4', name: 'فودافون كاش', type: 'wallet', bankName: 'Vodafone Cash', active: true },
    { id: 'a5', name: 'أورانج كاش', type: 'wallet', bankName: 'أورانج كاش', active: true },
    { id: 'a6', name: 'شيكات تحت التحصيل', type: 'check', active: true },
    { id: 'a7', name: 'خزينة موقوفة', type: 'cash', active: false }
  ];
  assert.strictEqual(Logic.accountPlace(st.accounts[0]), 'treasury');
  assert.strictEqual(Logic.accountPlace(st.accounts[1]), 'bank');
  assert.strictEqual(Logic.accountPlace(st.accounts[2]), 'insta');
  assert.strictEqual(Logic.accountPlace(st.accounts[3]), 'wallet');
  assert.strictEqual(Logic.accountPlace(st.accounts[5]), 'bank');
  assert.deepStrictEqual(Logic.accountsForPlace(st, 'treasury', '').map(a => a.id), ['a1']);
  assert.deepStrictEqual(Logic.accountsForPlace(st, 'bank', '').map(a => a.id), ['a2', 'a6']);
  assert.deepStrictEqual(Logic.accountsForPlace(st, 'insta', '').map(a => a.id), ['a3']);
  assert.deepStrictEqual(Logic.accountsForPlace(st, 'wallet', '').map(a => a.id), ['a4', 'a5']);
  // حساب مختار حاليًا يفضل ظاهر حتى لو موقوف
  assert.ok(Logic.accountsForPlace(st, 'treasury', 'a7').some(a => a.id === 'a7'));
  // طريقة غير مناسبة للمكان ترجع لأول طريقة مناسبة
  assert.strictEqual(Logic.defaultMethodForPlace('treasury', 'شيك'), 'كاش');
  assert.strictEqual(Logic.defaultMethodForPlace('bank', 'شيك'), 'شيك');
  assert.strictEqual(Logic.defaultMethodForPlace('wallet', 'كاش'), 'فودافون كاش');
});

test('v16 فلترة معممة: مشروع يجيب جهاته وجهة تجيب مشاريعها', () => {
  const st = baseState();
  st.billings = [
    { id: 'bl1', kind: 'supplier_invoice', partyId: 's1', projectId: 'p1', gross: 50000, net: 50000 },
    { id: 'bl2', kind: 'client_cert', partyId: 'c2', projectId: 'p3', gross: 70000, net: 70000 }
  ];
  st.transactions = [{
    id: 't1', kind: 'payment', date: '2026-12-10', cancelled: false,
    lines: [{ accountId: 'a1', method: 'كاش', amount: 20000 }],
    allocations: [{ partyId: 's1', projectId: 'p2', category: 'مواد بناء', amount: 20000 }]
  }];
  // جهات مشروع عين شمس: عميله المنزلاوي + المورد من فاتورته
  assert.deepStrictEqual(
    Logic.partiesForProject(st, 'p1', '', false).map(p => p.id).sort(), ['c1', 's1']);
  // الكل يفك الفلتر
  assert.strictEqual(Logic.partiesForProject(st, 'p1', '', true).length, 3);
  // مشروع بلا علاقات معروفة: لا تقييد
  assert.strictEqual(Logic.partiesForProject(st, 'p4', '', false).length, 3);
  // مشاريع المورد من فاتورته وسنده
  assert.deepStrictEqual(
    Logic.projectsForParty(st, 's1', '', false).map(p => p.id).sort(), ['p1', 'p2']);
});

test('v16 فلترة معممة: حركات ومستخلصات وإجماليات على حسب المشروع والجهة', () => {
  const st = baseState();
  st.transactions = [
    { id: 't1', kind: 'receipt', date: '2026-12-05', cancelled: false,
      lines: [{ accountId: 'a1', method: 'تحويل بنكي', amount: 100000 }],
      allocations: [{ partyId: 'c1', projectId: 'p1', amount: 100000 }] },
    { id: 't2', kind: 'receipt', date: '2026-12-06', cancelled: false,
      lines: [{ accountId: 'a1', method: 'تحويل بنكي', amount: 40000 }],
      allocations: [{ partyId: 'c2', projectId: 'p3', amount: 40000 }] },
    { id: 't3', kind: 'payment', date: '2026-12-07', cancelled: false,
      lines: [{ accountId: 'a1', method: 'كاش', amount: 30000 }],
      allocations: [{ partyId: 's1', projectId: 'p1', amount: 30000 }] }
  ];
  st.billings = [
    { id: 'bl1', kind: 'client_cert', partyId: 'c1', projectId: 'p1', gross: 1, net: 1 },
    { id: 'bl2', kind: 'supplier_invoice', partyId: 's1', projectId: 'p1', gross: 1, net: 1 },
    { id: 'bl3', kind: 'client_cert', partyId: 'c2', projectId: 'p3', gross: 1, net: 1 }
  ];
  assert.strictEqual(Logic.txMatchesScope(st.transactions[0], { projectId: 'p1' }), true);
  assert.strictEqual(Logic.txMatchesScope(st.transactions[1], { projectId: 'p1' }), false);
  assert.strictEqual(Logic.txMatchesScope(st.transactions[2],
    { projectId: 'p1', partyId: 's1' }), true);
  assert.strictEqual(Logic.txMatchesScope(st.transactions[2],
    { projectId: 'p1', partyId: 'c1' }), false);
  assert.deepStrictEqual(
    Logic.scopedTxTotals(st, { periodKey: '2026-12', projectId: 'p1' }),
    { in: 100000, out: 30000, net: 70000 });
  assert.deepStrictEqual(
    Logic.scopedTxTotals(st, { periodKey: '2026-12', partyId: 'c2' }),
    { in: 40000, out: 0, net: 40000 });
  assert.deepStrictEqual(
    Logic.billingsInScope(st, { projectId: 'p1' }).map(b => b.id), ['bl1', 'bl2']);
  assert.deepStrictEqual(
    Logic.billingsInScope(st, { partyId: 'c1' }).map(b => b.id), ['bl1']);
  // من غير فلتر: الكل (الأرقام الرسمية ما بتتغيرش)
  assert.strictEqual(Logic.billingsInScope(st, {}).length, 3);
  assert.deepStrictEqual(Logic.scopedTxTotals(st, { periodKey: '2026-12' }),
    { in: 140000, out: 30000, net: 110000 });
});

test('v16 عمال: كل عامل لوحده بكود WRK ثابت', () => {
  const st = baseState();
  st.parties.push({ id: 'w1', kind: 'worker', name: 'عم حسن حداد', dailyWage: 450 });
  const coded = Logic.ensurePartyCodes(st.parties);
  const w = coded.find(p => p.id === 'w1');
  assert.ok(/^WRK-\d{4}$/.test(w.code), w.code);
  assert.strictEqual(Logic.nextPartyCode(coded, 'worker'), 'WRK-0002');
});

test('v16 عمال: كشف العامل بسلفه وتصفيتها وأجوره والباقي', () => {
  const st = baseState();
  st.parties.push({ id: 'w1', kind: 'worker', name: 'عم حسن', dailyWage: 450, projectId: 'p1' });
  st.labor = [
    { id: 'l1', projectId: 'p1', workerId: 'w1', date: '2026-12-16', workers: 1, dailyWage: 450, advances: 100 },
    { id: 'l2', projectId: 'p1', workerId: 'w1', date: '2026-12-17', workers: 1, dailyWage: 500, advances: 0 },
    { id: 'l3', projectId: 'p1', date: '2026-12-17', workers: 10, dailyWage: 400, advances: 500 }
  ];
  st.advances = [
    { id: 'ad1', partyId: 'w1', projectId: 'p1', amount: 2000, settled: 500, date: '2026-12-10' },
    { id: 'ad2', partyId: 'w1', projectId: 'p1', amount: 1000, settled: 1000, date: '2026-12-01' }
  ];
  const ws = Logic.workerSummary(st, 'w1');
  assert.strictEqual(ws.days, 2);
  assert.strictEqual(ws.wages, 950);
  assert.strictEqual(ws.netWages, 850);
  assert.strictEqual(ws.advancesTotal, 3000);
  assert.strictEqual(ws.advancesSettled, 1500);
  assert.strictEqual(ws.advancesOpen, 1500);
  // اليومية الجماعية القديمة لسه شغالة في حساباتها
  assert.strictEqual(Logic.laborGross(st.labor[2]), 4000);
  assert.strictEqual(Logic.laborNet(st.labor[2]), 3500);
});

test('v16 عمال: فلترة العمال حسب المشروع', () => {
  const st = baseState();
  st.parties.push(
    { id: 'w1', kind: 'worker', name: 'عامل عين شمس', projectId: 'p1' },
    { id: 'w2', kind: 'worker', name: 'عامل زايد', projectId: 'p3' },
    { id: 'w3', kind: 'worker', name: 'عامل متنقل' });
  assert.deepStrictEqual(
    Logic.workersForProject(st, 'p1', '').map(p => p.id).sort(), ['w1', 'w3']);
  assert.strictEqual(Logic.workersForProject(st, '', '').length, 3);
});
