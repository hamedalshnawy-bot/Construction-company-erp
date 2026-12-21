'use strict';
/* اختبارات منطق الأعمال: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert');
const Logic = require('../src/shared/logic');

function demoState() {
  return {
    accounts: [
      { id: 'cash', name: 'خزينة المكتب', type: 'cash', openingBalance: 100000, active: true },
      { id: 'bank', name: 'بنك مصر', type: 'bank', openingBalance: 500000, active: true },
      { id: 'insta', name: 'InstaPay', type: 'wallet', openingBalance: 10000, active: true }
    ],
    parties: [
      { id: 'client1', name: 'عميل', kind: 'client', openingBalance: 0 },
      { id: 'sup1', name: 'مورد أسمنت', kind: 'supplier', openingBalance: 0 },
      { id: 'con1', name: 'مقاول خرسانات', kind: 'contractor', openingBalance: 0 }
    ],
    projects: [{ id: 'p1', name: 'عمارة التجمع', clientId: 'client1', contractValue: 2000000 }],
    budgets: [{ id: 'b1', projectId: 'p1', category: 'مواد', planned: 900000 }],
    billings: [
      { id: 'bl1', kind: 'client_cert', partyId: 'client1', projectId: 'p1', number: 'م-1', date: '2026-10-01', dueDate: '2026-10-31', gross: 1000000, net: 940000, paid: 900000, status: 'approved' },
      { id: 'bl2', kind: 'supplier_invoice', partyId: 'sup1', projectId: 'p1', number: 'ف-1', date: '2026-11-01', dueDate: '2026-12-01', gross: 300000, net: 297000, paid: 100000, status: 'approved' }
    ],
    advances: [{ id: 'a1', partyId: 'con1', projectId: 'p1', amount: 50000, settled: 20000 }],
    checks: [{ id: 'c1', direction: 'out', checkNo: '99', partyId: 'sup1', amount: 70000, dueDate: '2026-12-20', status: 'issued' }],
    transactions: [
      { id: 't1', voucherNo: 'قبض-0001', date: '2026-10-15', kind: 'receipt', description: 'دفعة مستخلص', responsible: 'المدير المالي',
        lines: [{ accountId: 'bank', method: 'bank_transfer', amount: 800000 }, { accountId: 'cash', method: 'cash', amount: 100000 }],
        allocations: [{ partyId: 'client1', projectId: 'p1', category: 'مستخلصات', amount: 900000 }] },
      { id: 't2', voucherNo: 'صرف-0001', date: '2026-11-10', kind: 'payment', description: 'دفعة مورد', responsible: 'أمين الخزينة',
        lines: [{ accountId: 'insta', method: 'instapay', amount: 100000 }],
        allocations: [{ partyId: 'sup1', projectId: 'p1', category: 'مواد', amount: 100000 }] },
      { id: 't3', voucherNo: 'تحويل-0001', date: '2026-11-12', kind: 'transfer', description: 'تحويل للخزينة', responsible: 'المحاسب', fee: 0,
        lines: [{ accountId: 'bank', method: 'bank_transfer', amount: 50000, dir: 'out' },
                { accountId: 'cash', method: 'cash', amount: 50000, dir: 'in' }],
        allocations: [] }
    ]
  };
}

test('أرصدة الحسابات بعد قبض وصرف وتحويل', () => {
  const s = demoState();
  assert.strictEqual(Logic.accountBalance(s, 'cash'), 250000);   // 100k +100k قبض +50k تحويل
  assert.strictEqual(Logic.accountBalance(s, 'bank'), 1250000);  // 500k +800k -50k
  assert.strictEqual(Logic.accountBalance(s, 'insta'), -90000);  // 10k -100k
  assert.strictEqual(Logic.totalLiquidity(s), 1410000);
});

test('رصيد العميل: مستخلص ناقص المحصل = لينا عنده', () => {
  const s = demoState();
  assert.strictEqual(Logic.partyBalance(s, 'client1'), 40000); // 940k - 900k
});

test('رصيد المورد: فاتورة ناقص المدفوع = علينا له (سالب)', () => {
  const s = demoState();
  assert.strictEqual(Logic.partyBalance(s, 'sup1'), -197000); // -(297k) + 100k
});

test('سلفة مقاول غير مسواة = لينا عنده', () => {
  const s = demoState();
  assert.strictEqual(Logic.partyBalance(s, 'con1'), 30000);
});

test('ملخص المشروع', () => {
  const s = demoState();
  const sum = Logic.projectSummary(s, 'p1');
  assert.strictEqual(sum.received, 900000);
  assert.strictEqual(sum.paid, 100000);
  assert.strictEqual(sum.remaining, 1100000);
  assert.strictEqual(sum.plannedCost, 900000);
  assert.strictEqual(sum.net, 800000);
});

test('كشف حساب المشروع بالرصيد الجاري', () => {
  const s = demoState();
  const st = Logic.statementFor(s, { type: 'project', id: 'p1' });
  assert.ok(st.rows.length >= 3);
  // v8 (تصحيح توقع قديم): totalIn = مستخلص عميل صافي 940,000 (وارد)
  //   + صرف لجهة على المشروع 100,000 (وارد في كشف المستحقات) = 1,040,000.
  // التوقع القديم 1,840,000 (900,000 قبض + 940,000 مستخلص) كان بيعدّ نفس
  // الفلوس مرتين، لأن القبض في كشف المستحقات منصرف (out) لا وارد.
  assert.strictEqual(st.totalIn, 940000 + 100000);
  // totalOut = فاتورة مورد 297,000 + قبض على المشروع 900,000
  assert.strictEqual(st.totalOut, 297000 + 900000);
  assert.strictEqual(st.closing, -157000);
  assert.strictEqual(st.closing, Logic.projectBalance(s, 'p1'));
  assert.strictEqual(st.rows[st.rows.length - 1].balance, st.closing);
});

test('كشف حساب بنك', () => {
  const s = demoState();
  const st = Logic.statementFor(s, { type: 'account', id: 'bank' });
  assert.strictEqual(st.opening, 500000);
  assert.strictEqual(st.closing, 1250000);
});

test('تقارير شهرية وحسب طريقة الدفع', () => {
  const s = demoState();
  const oct = Logic.totalsByPeriod(s, 'month', '2026-10');
  assert.strictEqual(oct.in, 900000);
  assert.strictEqual(oct.byMethod.bank_transfer.in, 800000);
  assert.strictEqual(oct.byMethod.cash.in, 100000);
  const nov = Logic.totalsByPeriod(s, 'month', '2026-11');
  assert.strictEqual(nov.out, 100000);
  assert.strictEqual(nov.byMethod.instapay.out, 100000);
});

test('حركة البنوك الشهرية', () => {
  const s = demoState();
  const rows = Logic.bankMovement(s, 'month', '2026-11');
  const cash = rows.find(r => r.account.id === 'cash');
  assert.strictEqual(cash.in, 50000);
  assert.strictEqual(cash.balance, 250000);
});

test('متأخرات عملاء والتزامات وأقدر أصرف', () => {
  const s = demoState();
  const late = Logic.overdueClients(s, '2026-12-17');
  assert.strictEqual(late.length, 1);
  assert.strictEqual(late[0].amount, 40000);
  assert.strictEqual(late[0].daysLate, 47);
  const obl = Logic.obligations(s, '2026-12-17');
  assert.ok(obl.some(o => o.amount === 197000));
  // الشيك الصادر 70,000 لنفس المورد مغطى من متبقي فاتورته، فلا يُعد مرتين
  assert.ok(!obl.some(o => o.amount === 70000));
  assert.strictEqual(Logic.canSpend(s, 30, '2026-12-17'), 1410000 - 197000);
});

test('عدّاد فئات النقدية', () => {
  assert.strictEqual(Logic.countCash({ '200': 10, '100': 5, '50': 2, coins: 12.5 }), 2612.5);
});

test('قيود محاسبية متوازنة لكل أنواع العمليات', () => {
  const s = demoState();
  for (const tx of s.transactions) {
    const entry = Logic.buildJournal(s, tx);
    assert.ok(Logic.journalBalanced(entry), 'قيد غير متوازن: ' + tx.voucherNo);
  }
  const ownerIn = Logic.buildJournal(s, { kind: 'owner_in', date: '2026-12-01', voucherNo: 'قبض-9', lines: [{ accountId: 'cash', amount: 50000 }], allocations: [] });
  assert.ok(Logic.journalBalanced(ownerIn));
  const tb = Logic.trialBalance(s.transactions.map(tx => Logic.buildJournal(s, tx)));
  const d = tb.reduce((sum, r) => sum + r.debit, 0);
  const c = tb.reduce((sum, r) => sum + r.credit, 0);
  assert.strictEqual(Math.round(d * 100), Math.round(c * 100));
});

test('التحقق من السندات', () => {
  assert.strictEqual(Logic.validateVoucher(demoState().transactions[0]), null);
  const bad = JSON.parse(JSON.stringify(demoState().transactions[0]));
  bad.lines[0].amount = 1;
  assert.ok(Logic.validateVoucher(bad));
  assert.ok(Logic.validateVoucher({ kind: 'payment', lines: [], allocations: [] }));
});

test('تنسيق الأرقام بنقطة عشرية', () => {
  assert.strictEqual(Logic.fmt(1234567.5), '1,234,567.50');
  assert.strictEqual(Logic.fmt(-2500), '-2,500.00');
});

test('كشف حساب الطرف يطابق partyBalance (عميل ومورد ومقاول بسلفة)', () => {
  const s = demoState();
  for (const partyId of ['client1', 'sup1', 'con1']) {
    const st = Logic.statementFor(s, { type: 'party', id: partyId });
    assert.strictEqual(st.closing, Logic.partyBalance(s, partyId), partyId);
    if (st.rows.length)
      assert.strictEqual(st.rows[st.rows.length - 1].balance, st.closing, partyId);
  }
  // قيم صريحة متوقعة من بيانات الاختبار
  assert.strictEqual(Logic.statementFor(s, { type: 'party', id: 'client1' }).closing, 40000);
  assert.strictEqual(Logic.statementFor(s, { type: 'party', id: 'sup1' }).closing, -197000);
  assert.strictEqual(Logic.statementFor(s, { type: 'party', id: 'con1' }).closing, 30000);
});

test('المدفوع مشتق من تخصيصات السندات المرتبطة مع fallback للقديم', () => {
  const s = demoState();
  const bl1 = s.billings[0];
  const bl2 = s.billings[1];
  // بدون أي تخصيص مرتبط (billingId): القيمة المخزنة القديمة paid تُستخدم كما هي (توافق v7)
  assert.strictEqual(Logic.billingPaid(s, bl1), 900000);
  assert.strictEqual(Logic.billingPaid(s, bl2), 100000);
  assert.strictEqual(Logic.billingRemaining(s, bl2), 197000);
  // ربط تخصيص القبض بالمستخلص وتغيير المخزَّن لرقم خاطئ: المشتق من السندات يكسب
  s.transactions[0].allocations[0].billingId = 'bl1';
  bl1.paid = 123;
  assert.strictEqual(Logic.billingPaid(s, bl1), 900000);
  assert.strictEqual(Logic.billingRemaining(s, bl1), 40000);
  // تخصيص مرتبط تانٍ جزئي يتجمع مع الأول
  s.transactions.push({
    id: 't4', voucherNo: 'قبض-0002', date: '2026-12-01', kind: 'receipt',
    description: 'باقي مستخلص', responsible: 'المدير المالي',
    lines: [{ accountId: 'cash', method: 'cash', amount: 40000 }],
    allocations: [{ partyId: 'client1', projectId: 'p1', billingId: 'bl1', category: 'مستخلصات', amount: 40000 }]
  });
  assert.strictEqual(Logic.billingPaid(s, bl1), 940000);
  assert.strictEqual(Logic.billingRemaining(s, bl1), 0);
  // سند ملغي لا يدخل في الاشتقاق
  s.transactions[3].cancelled = true;
  assert.strictEqual(Logic.billingPaid(s, bl1), 900000);
});

test('تسوية السلفة الرقمية وقبول boolean القديم (v7)', () => {
  // من v8: settled رقم = مبلغ مُسوّى بالجنيه
  assert.strictEqual(Logic.settledValue({ amount: 50000, settled: 20000 }), 20000);
  assert.strictEqual(Logic.isSettledAdvance({ amount: 50000, settled: 20000 }), false);
  assert.strictEqual(Logic.isSettledAdvance({ amount: 50000, settled: 50000 }), true);
  // الزيادة عن مبلغ السلفة تُختصر عند مبلغ السلفة نفسها
  assert.strictEqual(Logic.settledValue({ amount: 50000, settled: 999999 }), 50000);
  assert.strictEqual(Logic.isSettledAdvance({ amount: 50000, settled: 999999 }), true);
  // توافق v7: settled كان boolean — true = السلفة كلها اتسوّت، false = صفر
  assert.strictEqual(Logic.settledValue({ amount: 50000, settled: true }), 50000);
  assert.strictEqual(Logic.isSettledAdvance({ amount: 50000, settled: true }), true);
  assert.strictEqual(Logic.settledValue({ amount: 50000, settled: false }), 0);
  assert.strictEqual(Logic.isSettledAdvance({ amount: 50000, settled: false }), false);
  assert.strictEqual(Logic.settledValue({ amount: 50000 }), 0);
  // وأثره على رصيد الجهة: سلفة مُسوّاة كلها بـtrue القديم لا تظهر مديونية
  const s = demoState();
  s.advances = [{ id: 'a9', partyId: 'con1', projectId: 'p1', amount: 50000, settled: true }];
  assert.strictEqual(Logic.partyBalance(s, 'con1'), 0);
  s.advances[0].settled = 20000;
  assert.strictEqual(Logic.partyBalance(s, 'con1'), 30000);
});

test('استيراد سليم: تنسيق v8 وv7 وحالة خام قديمة', () => {
  const wrap = (state, version) => ({ app: 'construction-erp', version: version, schema: version, state: state });
  const v8 = Logic.validateImportBackup(wrap(demoState(), 2));
  assert.strictEqual(v8.ok, true);
  assert.strictEqual(v8.state.transactions.length, 3);
  const v7 = Logic.validateImportBackup(wrap(demoState(), 1));
  assert.strictEqual(v7.ok, true);
  // حالة خام (bare state) من نسخ قديمة جدًا تُقبل للتوافق
  const bare = Logic.validateImportBackup(demoState());
  assert.strictEqual(bare.ok, true);
  // قيد محاسبي متوازن داخل النسخة يُقبل
  const withJournal = demoState();
  withJournal.journal = [{
    date: '2026-10-15', voucherNo: 'قبض-0001',
    lines: [
      { code: '1110', account: 'بنك', debit: 100, credit: 0 },
      { code: '2110', account: 'عميل', debit: 0, credit: 100 }
    ]
  }];
  assert.strictEqual(Logic.validateImportBackup(wrap(withJournal, 2)).ok, true);
});

test('استيراد مرفوض: تطبيق/إصدار غلط وجداول أساسية ناقصة ومعرفات مكررة', () => {
  const wrap = (state, version) => ({ app: 'construction-erp', version: version, state: state });
  assert.strictEqual(Logic.validateImportBackup({}).ok, false);
  assert.strictEqual(Logic.validateImportBackup(null).ok, false);
  assert.strictEqual(Logic.validateImportBackup('نص مش نسخة').ok, false);
  // ملف مغلف من غير app: يُعامَل كحالة خام فتنقصه الجداول الأساسية فيُرفض
  assert.strictEqual(Logic.validateImportBackup({ state: demoState() }).ok, false);
  assert.strictEqual(Logic.validateImportBackup({ app: 'برنامج تاني', version: 2, state: demoState() }).ok, false);
  assert.strictEqual(Logic.validateImportBackup(wrap(demoState(), 99)).ok, false);
  assert.strictEqual(Logic.validateImportBackup(wrap(demoState(), undefined)).ok, true); // version غائب داخل غلاف صالح = مقبول تاريخيًا
  const missing = demoState();
  delete missing.transactions;
  assert.strictEqual(Logic.validateImportBackup(wrap(missing, 2)).ok, false);
  const dupId = demoState();
  dupId.parties.push({ id: 'client1', name: 'نسخة مكررة', kind: 'client', openingBalance: 0 });
  assert.strictEqual(Logic.validateImportBackup(wrap(dupId, 2)).ok, false);
  const dupVoucher = demoState();
  const dupTx = JSON.parse(JSON.stringify(dupVoucher.transactions[0]));
  dupTx.id = 't-dup';
  dupVoucher.transactions.push(dupTx);
  assert.strictEqual(Logic.validateImportBackup(wrap(dupVoucher, 2)).ok, false);
});

test('استيراد مرفوض: مراجع مكسورة وسندات وقيود غير متوازنة وتسوية خارج النطاق', () => {
  const wrap = (state) => ({ app: 'construction-erp', version: 2, state: state });
  const clone = () => JSON.parse(JSON.stringify(demoState()));
  // مرجع مكسور: مستخلص لجهة غير موجودة
  let s = clone();
  s.billings[0].partyId = 'ghost';
  assert.strictEqual(Logic.validateImportBackup(wrap(s)).ok, false);
  // مرجع مكسور: تخصيص مرتبط بمستخلص غير موجود
  s = clone();
  s.transactions[0].allocations[0].billingId = 'ghost';
  assert.strictEqual(Logic.validateImportBackup(wrap(s)).ok, false);
  // مرجع مكسور: سطر سند لحساب غير موجود
  s = clone();
  s.transactions[0].lines[0].accountId = 'ghost';
  assert.strictEqual(Logic.validateImportBackup(wrap(s)).ok, false);
  // سند غير متوازن: مجموع التوزيعات لا يساوي مجموع طرق الدفع
  s = clone();
  s.transactions[0].allocations[0].amount = 1;
  assert.strictEqual(Logic.validateImportBackup(wrap(s)).ok, false);
  // قيد محاسبي غير متوازن داخل النسخة
  s = clone();
  s.journal = [{
    date: '2026-10-15', voucherNo: 'قبض-0001',
    lines: [
      { code: '1110', account: 'بنك', debit: 100, credit: 0 },
      { code: '2110', account: 'عميل', debit: 0, credit: 90 }
    ]
  }];
  assert.strictEqual(Logic.validateImportBackup(wrap(s)).ok, false);
  // مبلغ تسوية سلفة رقمية أكبر من مبلغ السلفة نفسها
  s = clone();
  s.advances[0].settled = 999999;
  assert.strictEqual(Logic.validateImportBackup(wrap(s)).ok, false);
  // تاريخ غير صالح
  s = clone();
  s.billings[0].date = '2026-13-40';
  assert.strictEqual(Logic.validateImportBackup(wrap(s)).ok, false);
});

/* ---------- v10: تكويد الموظفين والمهندسين وربطهم بالسلف والعهد ---------- */
function employeeState() {
  const s = demoState();
  s.parties.push(
    { id: 'emp1', code: 'EMP-0001', name: 'م. أحمد سامي', kind: 'employee', jobTitle: 'مهندس موقع', phone: '01000000001', openingBalance: 5000 },
    { id: 'emp2', code: 'EMP-0002', name: 'عم سيد', kind: 'employee', jobTitle: 'مشرف عمال', openingBalance: 0 }
  );
  s.advances.push(
    { id: 'a-emp1', voucherNo: 'عهدة-0002', partyId: 'emp1', projectId: 'p1', amount: 30000, date: '2026-12-02', purpose: 'عهدة مشتريات موقع', settled: 12000, settledDate: '2026-12-09', dueDate: '2026-12-25' },
    { id: 'a-emp2', voucherNo: 'عهدة-0003', partyId: 'emp2', projectId: 'p1', amount: 8000, date: '2026-12-06', purpose: 'سلفة على المرتب', settled: 0 }
  );
  return s;
}

test('v10: كود الموظف التلقائي فريد ومتسلسل وما يتكررش', () => {
  const parties = [
    { id: 'e1', kind: 'employee', code: 'EMP-0001' },
    { id: 'e2', kind: 'employee', code: 'EMP-0007' },
    { id: 'c1', kind: 'client', code: 'CLI-0003' }
  ];
  assert.strictEqual(Logic.nextPartyCode(parties, 'employee'), 'EMP-0008');
  assert.strictEqual(Logic.nextPartyCode(parties, 'client'), 'CLI-0004');
  assert.strictEqual(Logic.nextPartyCode([], 'employee'), 'EMP-0001');
  // إضافة موظفين ورا بعض: كل واحد كود مختلف
  const list = parties.slice();
  for (const id of ['e3', 'e4', 'e5']) {
    const item = Logic.assignPartyCode(list, { id, kind: 'employee', name: id });
    list.push(item);
  }
  const codes = list.filter(x => x.kind === 'employee').map(x => x.code);
  assert.strictEqual(new Set(codes).size, codes.length);
  // التعديل يثبّت الكود الحالي حتى لو الواجهة بعتت كود تاني
  const edited = Logic.assignPartyCode(list, { id: 'e1', kind: 'employee', code: 'EMP-9999' });
  assert.strictEqual(edited.code, 'EMP-0001');
  // كود مكرر من بره يتبدل بكود فريد
  const clash = Logic.assignPartyCode(list, { id: 'e9', kind: 'employee', code: 'EMP-0001' });
  assert.notStrictEqual(clash.code, 'EMP-0001');
});

test('v10: الجهات القديمة بلا كود تأخذ أكوادها تلقائيًا (ترقية v9)', () => {
  const parties = [
    { id: 'c1', kind: 'client' }, { id: 's1', kind: 'supplier' },
    { id: 'k1', kind: 'contractor' }, { id: 'e1', kind: 'employee' },
    { id: 'e2', kind: 'employee', code: 'EMP-0005' }, { id: 'e3', kind: 'employee', code: 'EMP-0005' }
  ];
  const changed = Logic.ensurePartyCodes(parties);
  assert.deepStrictEqual(parties.map(p => p.code),
    ['CLI-0001', 'SUP-0001', 'CON-0001', 'EMP-0006', 'EMP-0005', 'EMP-0007']);
  assert.strictEqual(changed.length, 5); // الكل ما عدا صاحب EMP-0005 الأصلي
  assert.strictEqual(new Set(parties.map(p => p.code)).size, parties.length);
  // تشغيلها تاني ما بيغيرش حاجة (الأكواد ثابتة)
  assert.strictEqual(Logic.ensurePartyCodes(parties).length, 0);
});

test('v10: ربط سلفة/عهدة بموظف مكوّد وملخصه وكشفه يطابق رصيده', () => {
  const s = employeeState();
  // ملخص الموظف: عهدة 30,000 اتسوّى منها 12,000 — الباقي 18,000
  const sum1 = Logic.advanceSummary(s, 'emp1');
  assert.deepStrictEqual([sum1.count, sum1.openCount, sum1.total, sum1.settled, sum1.open],
    [1, 1, 30000, 12000, 18000]);
  const sum2 = Logic.advanceSummary(s, 'emp2');
  assert.deepStrictEqual([sum2.count, sum2.openCount, sum2.total, sum2.settled, sum2.open],
    [1, 1, 8000, 0, 8000]);
  // رصيد المهندس = سلفة قديمة أول مدة 5,000 + باقي العهدة 18,000
  assert.strictEqual(Logic.partyBalance(s, 'emp1'), 23000);
  const st = Logic.statementFor(s, { type: 'party', id: 'emp1' });
  assert.strictEqual(st.opening, 5000);
  assert.strictEqual(st.closing, Logic.partyBalance(s, 'emp1'));
  assert.strictEqual(st.rows[st.rows.length - 1].balance, st.closing);
  // الكشف بيوري العهدة وارد بمبلغها كله والتسوية الجزئية منصرف برقمها وتاريخها
  const advRow = st.rows.find(r => r.kind === 'advance');
  const setRow = st.rows.find(r => r.kind === 'advance_settlement');
  assert.strictEqual(advRow.in, 30000);
  assert.strictEqual(advRow.voucherNo, 'عهدة-0002');
  assert.strictEqual(advRow.date, '2026-12-02');
  assert.strictEqual(setRow.out, 12000);
  assert.strictEqual(setRow.date, '2026-12-09');
  assert.ok(setRow.description.includes('تسوية جزئية'));
});

test('v10: تسوية جزئية ثم كاملة — الكشف والرصيد بيتحركوا مع بعض', () => {
  const s = employeeState();
  const adv = s.advances.find(a => a.id === 'a-emp1');
  adv.settled = 30000; adv.settledDate = '2026-12-20';
  assert.strictEqual(Logic.isSettledAdvance(adv), true);
  assert.strictEqual(Logic.advanceSummary(s, 'emp1').open, 0);
  assert.strictEqual(Logic.advanceSummary(s, 'emp1').openCount, 0);
  // فضل بس رصيد أول المدة القديم
  assert.strictEqual(Logic.partyBalance(s, 'emp1'), 5000);
  const st = Logic.statementFor(s, { type: 'party', id: 'emp1' });
  assert.strictEqual(st.closing, 5000);
  const setRow = st.rows.find(r => r.kind === 'advance_settlement');
  assert.strictEqual(setRow.out, 30000);
  assert.ok(setRow.description.includes('تسوية كاملة'));
  // سلف المقاول القديمة لسه شغالة بنفس المنطق (توافق خلفي)
  assert.strictEqual(Logic.partyBalance(s, 'con1'), 30000);
  assert.strictEqual(Logic.statementFor(s, { type: 'party', id: 'con1' }).closing, 30000);
});

test('v10: استيراد ملف v9 بدون موظفين ولا أكواد يعدي، ومرجع موظف مكسور يترفض', () => {
  const wrap = (state) => ({ app: 'construction-erp', version: 2, state });
  // ملف v9: جهات بلا code وسلفة مقاول بس — مقبول كما هو
  const v9 = demoState();
  assert.strictEqual(Logic.validateImportBackup(wrap(v9)).ok, true);
  // ملف v10 بموظفين مكوّدين وسلف مربوطة بيهم — مقبول
  assert.strictEqual(Logic.validateImportBackup(wrap(employeeState())).ok, true);
  // سلفة مربوطة بموظف غير موجود في الملف — مرجع مكسور يترفض
  const broken = employeeState();
  broken.advances.find(a => a.id === 'a-emp1').partyId = 'emp-ghost';
  const check = Logic.validateImportBackup(wrap(broken));
  assert.strictEqual(check.ok, false);
  assert.ok(check.errors.some(e => e.includes('مرجع مكسور')));
  // كود موظف مكرر في الملف يترفض
  const dupCode = employeeState();
  dupCode.parties.find(p => p.id === 'emp2').code = 'EMP-0001';
  assert.strictEqual(Logic.validateImportBackup(wrap(dupCode)).ok, false);
  // تاريخ تسوية غلط يترفض
  const badDate = employeeState();
  badDate.advances.find(a => a.id === 'a-emp1').settledDate = '2026-13-40';
  assert.strictEqual(Logic.validateImportBackup(wrap(badDate)).ok, false);
});

test('v10: رقم إذن العهدة التالي متسلسل', () => {
  assert.strictEqual(Logic.nextAdvanceNo([]), 'عهدة-0001');
  assert.strictEqual(Logic.nextAdvanceNo(employeeState().advances), 'عهدة-0004');
});

/* ================= المرحلة 1 (v11) ================= */
function phase1State() {
  const s = demoState();
  s.parties.push(
    { id: 'emp1', code: 'EMP-0001', name: 'م. أحمد سامي', kind: 'employee', jobTitle: 'مهندس موقع', openingBalance: 0 },
    { id: 'free1', name: 'جهة بلا حركات', kind: 'supplier', openingBalance: 0 });
  s.projects.push({ id: 'p-free', name: 'مشروع بلا حركات', clientId: null, contractValue: 0 });
  s.billings.push({ id: 'bl-free', kind: 'supplier_invoice', partyId: 'free1', projectId: null,
    number: 'ف-حر', date: '2026-12-01', gross: 1000, net: 1000, paid: 0, status: 'open' });
  s.checks = [
    { id: 'chk-in', direction: 'in', checkNo: 'CHK-501', bankName: 'بنك مصر', partyId: 'client1',
      projectId: 'p1', amount: 40000, issueDate: '2026-12-01', dueDate: '2026-12-20',
      status: 'pending', accountId: 'bank' },
    { id: 'chk-out', direction: 'out', checkNo: 'CHK-902', bankName: 'بنك مصر', partyId: 'sup1',
      projectId: 'p1', amount: 70000, issueDate: '2026-12-05', dueDate: '2026-12-22',
      status: 'pending', accountId: 'bank' },
    { id: 'chk-late', direction: 'out', checkNo: 'CHK-777', bankName: 'CIB', partyId: 'sup1',
      projectId: 'p1', amount: 10000, issueDate: '2026-11-01', dueDate: '2026-12-10',
      status: 'pending', accountId: 'bank' }
  ];
  s.labor = [{ id: 'lab1', projectId: 'p1', date: '2026-12-17', workers: 25,
    dailyWage: 400, advances: 1000, notes: 'حدادة' }];
  s.recurring = [{ id: 'rec1', name: 'إيجار مكتب الشركة', amount: 25000,
    category: 'إيجار مقر', projectId: null, dayOfMonth: 1, active: true }];
  s.guarantees = [
    { id: 'g-soon', kind: 'ابتدائي', projectId: 'p1', bankName: 'بنك مصر',
      amount: 130000, cover: 32500, commission: 2600, expiryDate: '2027-01-10' },
    { id: 'g-expired', kind: 'نهائي', projectId: 'p1', bankName: 'CIB',
      amount: 50000, cover: 0, commission: 0, expiryDate: '2026-12-01' }
  ];
  s.transactions.push({ id: 't-chk', voucherNo: 'صرف-0002', date: '2026-12-02', kind: 'payment',
    description: 'دفعة بشيك', responsible: 'أمين الخزينة',
    lines: [{ accountId: 'bank', method: 'شيك', amount: 30000, ref: 'CHK-555' }],
    allocations: [{ partyId: 'sup1', projectId: 'p1', category: 'مواد', amount: 30000 }] });
  return s;
}
const TODAY = '2026-12-18';

test('v11 أرشفة: المؤرشف يتخفى افتراضيًا ويظهر بخيار، والاستعادة ترجّعه', () => {
  const s = phase1State();
  const sup = s.parties.find(p => p.id === 'sup1');
  Logic.setArchived(sup, true, TODAY);
  assert.strictEqual(Logic.isArchived(sup), true);
  assert.ok(!Logic.visibleItems(s.parties, false).some(p => p.id === 'sup1'));
  assert.ok(Logic.visibleItems(s.parties, true).some(p => p.id === 'sup1'));
  // الرصيد يفضل يتحسب وهو مؤرشف (فلوس حقيقية ما تختفيش)
  assert.strictEqual(Logic.partyBalance(s, 'sup1'), -167000); // -197k +30k شيك t-chk
  Logic.setArchived(sup, false);
  assert.strictEqual(Logic.isArchived(sup), false);
  assert.ok(Logic.visibleItems(s.parties, false).some(p => p.id === 'sup1'));
});

test('26.0.2 أرشفة مستخلص مفتوح: الفلوس ما تختفيش من المتأخرات والالتزامات', () => {
  const s = phase1State();
  assert.ok(Logic.overdueClients(s, TODAY).some(o => o.billing.id === 'bl1'));
  Logic.setArchived(s.billings.find(b => b.id === 'bl1'), true, TODAY);
  assert.ok(Logic.overdueClients(s, TODAY).some(o => o.billing.id === 'bl1'));
  const obsBefore = Logic.obligations(s, TODAY).length;
  Logic.setArchived(s.billings.find(b => b.id === 'bl2'), true, TODAY);
  assert.strictEqual(Logic.obligations(s, TODAY).length, obsBefore);
});

test('v11 حذف فعلي مقيد بمن لا حركات له فقط', () => {
  const s = phase1State();
  assert.strictEqual(Logic.canHardDelete(s, 'parties', 'free1'), false); // له فاتورة bl-free
  s.billings = s.billings.filter(b => b.id !== 'bl-free');
  assert.strictEqual(Logic.canHardDelete(s, 'parties', 'free1'), true);
  assert.strictEqual(Logic.canHardDelete(s, 'parties', 'sup1'), false);
  assert.ok(Logic.movementRefs(s, 'parties', 'sup1').reasons.length >= 2);
  assert.strictEqual(Logic.canHardDelete(s, 'projects', 'p-free'), true);
  assert.strictEqual(Logic.canHardDelete(s, 'projects', 'p1'), false);
  assert.strictEqual(Logic.canHardDelete(s, 'billings', 'bl1'), false); // مدفوع قديم
  assert.strictEqual(Logic.canHardDelete(s, 'accounts', 'cash'), false); // نوع غير قابل
});

test('v11 حقول محمية: تعديل النموذج ما يمسحش الأرشفة ولا الترحيل', () => {
  const existing = { id: 'x', archived: true, archivedAt: TODAY, postedTxId: 'tx1',
    postedPeriods: ['2026-12'], code: 'SUP-0001' };
  const item = { id: 'x', name: 'جديد' };
  Logic.mergeProtectedFields(existing, item);
  assert.strictEqual(item.archived, true);
  assert.strictEqual(item.postedTxId, 'tx1');
  assert.deepStrictEqual(item.postedPeriods, ['2026-12']);
  assert.strictEqual(item.code, 'SUP-0001');
});

test('v11 بحث الحركات: رقم إذن ومبلغ ورقم شيك وبيان وجهة ومشروع', () => {
  const s = phase1State();
  const byVoucher = Logic.searchMovements(s, 'قبض-0001');
  assert.strictEqual(byVoucher[0].type, 'transaction');
  assert.strictEqual(byVoucher[0].matched, 'رقم الإذن');
  const byAmount = Logic.searchMovements(s, '900,000');
  assert.ok(byAmount.some(r => r.id === 't1' && r.matched === 'المبلغ'));
  const byCheck = Logic.searchMovements(s, 'CHK-902');
  assert.strictEqual(byCheck[0].type, 'check');
  const byRef = Logic.searchMovements(s, 'chk-555');
  assert.ok(byRef.some(r => r.id === 't-chk'));
  const byParty = Logic.searchMovements(s, 'مورد اسمنت');
  assert.ok(byParty.length >= 2 && byParty.some(r => r.partyId === 'sup1'));
  const byProject = Logic.searchMovements(s, 'عمارة التجمع');
  assert.ok(byProject.some(r => r.projectId === 'p1'));
  const byDesc = Logic.searchMovements(s, 'دفعة بشيك');
  assert.ok(byDesc.some(r => r.id === 't-chk' && r.matched === 'البيان'));
  const arabicDigits = Logic.searchMovements(s, '٧٠٠٠٠');
  assert.ok(arabicDigits.some(r => r.id === 'chk-out'));
  assert.deepStrictEqual(Logic.searchMovements(s, '   '), []);
});

test('v11 تنبيهات الرئيسية: شيكات ويومية ومتكررة وضمانات ومتأخرات', () => {
  const s = phase1State();
  const alerts = Logic.homeAlerts(s, TODAY);
  const types = alerts.map(a => a.type);
  for (const t of ['client_overdue', 'check_overdue', 'check_soon', 'labor_due',
                   'recurring_due', 'guarantee_expired', 'guarantee_soon'])
    assert.ok(types.includes(t), 'تنبيه ناقص: ' + t);
  const labor = alerts.find(a => a.type === 'labor_due');
  assert.strictEqual(labor.amount, 9000); // 25×400 − 1000
  assert.strictEqual(labor.view, 'labor');
  const rec = alerts.find(a => a.type === 'recurring_due');
  assert.strictEqual(rec.amount, 25000);
  assert.ok(alerts.every(a => a.view && a.count > 0));
  // بعد ترحيل الكل تختفي تنبيهاتهم
  const chkTx = Logic.buildCheckPosting(s, s.checks[2], { accountId: 'bank', date: TODAY }).tx;
  chkTx.id = 'tx-posted-chk'; s.transactions.push(chkTx);
  const labTx = Logic.buildLaborPosting(s, s.labor[0], { accountId: 'cash', date: TODAY }).tx;
  labTx.id = 'tx-posted-lab'; s.transactions.push(labTx);
  const recTx = Logic.buildRecurringPosting(s, s.recurring[0], { accountId: 'cash', date: TODAY }).tx;
  recTx.id = 'tx-posted-rec'; s.transactions.push(recTx);
  const types2 = Logic.homeAlerts(s, TODAY).map(a => a.type);
  assert.ok(!types2.includes('check_overdue'));
  assert.ok(!types2.includes('labor_due'));
  assert.ok(!types2.includes('recurring_due'));
});

test('v11 ترحيل شيك وارد: حركة نقدية تحدّث البنك وكشف العميل والقيد متوازن', () => {
  const s = phase1State();
  const bankBefore = Logic.accountBalance(s, 'bank');
  const clientBefore = Logic.partyBalance(s, 'client1');
  const built = Logic.buildCheckPosting(s, s.checks[0], { date: TODAY });
  assert.ok(!built.error, built.error);
  assert.strictEqual(built.tx.kind, 'receipt');
  assert.strictEqual(Logic.validateVoucher(built.tx), null);
  built.tx.id = 'tx-chk-in'; built.tx.voucherNo = Logic.nextVoucherNo(s, 'receipt');
  s.transactions.push(built.tx);
  assert.strictEqual(Logic.accountBalance(s, 'bank'), bankBefore + 40000);
  assert.strictEqual(Logic.partyBalance(s, 'client1'), clientBefore - 40000);
  assert.strictEqual(Logic.statementFor(s, { type: 'party', id: 'client1' }).closing,
    Logic.partyBalance(s, 'client1'));
  const entry = Logic.buildJournal(s, built.tx);
  assert.ok(Logic.journalBalanced(entry));
  // منع الترحيل المكرر
  const again = Logic.buildCheckPosting(s, s.checks[0], { date: TODAY });
  assert.ok(again.error && again.error.includes('اترحّل خلاص'));
  // إلغاء السند يسمح بالترحيل تاني
  built.tx.cancelled = true;
  assert.ok(!Logic.buildCheckPosting(s, s.checks[0], { date: TODAY }).error);
  // شيك راجع/ملغي ما يترحّلش
  assert.ok(Logic.buildCheckPosting(s, { ...s.checks[0], id: 'z1', status: 'bounced' }, {}).error);
  assert.ok(Logic.buildCheckPosting(s, { ...s.checks[0], id: 'z2', status: 'cancelled' }, {}).error);
  // من غير حساب ما يترحّلش
  assert.ok(Logic.buildCheckPosting(s, { ...s.checks[0], id: 'z3', accountId: null }, {}).error);
});

test('v11 ترحيل شيك صادر: يخصم من البنك وينقّص اللي علينا للمورد', () => {
  const s = phase1State();
  const bankBefore = Logic.accountBalance(s, 'bank');
  const supBefore = Logic.partyBalance(s, 'sup1');
  const built = Logic.buildCheckPosting(s, s.checks[1], { accountId: 'bank', date: TODAY });
  assert.ok(!built.error, built.error);
  assert.strictEqual(built.tx.kind, 'payment');
  built.tx.id = 'tx-chk-out'; s.transactions.push(built.tx);
  assert.strictEqual(Logic.accountBalance(s, 'bank'), bankBefore - 70000);
  assert.strictEqual(Logic.partyBalance(s, 'sup1'), supBefore + 70000);
  assert.ok(Logic.journalBalanced(Logic.buildJournal(s, built.tx)));
  // الشيك المرحّل يخرج من الالتزامات
  s.checks[1].status = 'cleared';
  assert.ok(!Logic.obligations(s, TODAY).some(o => o.label.includes('CHK-902')));
});

test('v11 ترحيل يومية عمال: مصروف على المشروع وحركة صرف ومنع تكرار', () => {
  const s = phase1State();
  assert.strictEqual(Logic.laborNet(s.labor[0]), 9000);
  const cashBefore = Logic.accountBalance(s, 'cash');
  const paidBefore = Logic.projectSummary(s, 'p1').paid;
  const built = Logic.buildLaborPosting(s, s.labor[0], { accountId: 'cash', date: TODAY });
  assert.ok(!built.error, built.error);
  built.tx.id = 'tx-lab'; s.transactions.push(built.tx);
  assert.strictEqual(Logic.accountBalance(s, 'cash'), cashBefore - 9000);
  assert.strictEqual(Logic.projectSummary(s, 'p1').paid, paidBefore + 9000);
  const entry = Logic.buildJournal(s, built.tx);
  assert.ok(Logic.journalBalanced(entry));
  assert.ok(entry.lines.some(l => l.code === '5010' && l.debit === 9000)); // تكلفة مشاريع
  assert.ok(Logic.buildLaborPosting(s, s.labor[0], { accountId: 'cash' }).error);
  // صافي صفر ما يترحّلش
  assert.ok(Logic.buildLaborPosting(s,
    { id: 'lab0', projectId: 'p1', date: TODAY, workers: 10, dailyWage: 100, advances: 1000 },
    { accountId: 'cash' }).error);
  // تعديل يومية مرحّلة مرفوض
  assert.ok(Logic.postedEditError(s, 'labor', s.labor[0], { ...s.labor[0], workers: 30 }));
  assert.strictEqual(Logic.postedEditError(s, 'labor', s.labor[0], { ...s.labor[0], notes: 'جديد' }), null);
});

test('v11 ترحيل مصروف متكرر: سند فعلي ومنع تكرار نفس الشهر وسماح بشهر جديد', () => {
  const s = phase1State();
  const info = Logic.recurringDueInfo(s, s.recurring[0], TODAY);
  assert.strictEqual(info.isDue, true);
  assert.strictEqual(info.dueDate, '2026-12-01');
  const cashBefore = Logic.accountBalance(s, 'cash');
  const built = Logic.buildRecurringPosting(s, s.recurring[0], { accountId: 'cash', date: TODAY });
  assert.ok(!built.error, built.error);
  assert.strictEqual(built.periodKey, '2026-12');
  assert.strictEqual(Logic.validateVoucher(built.tx), null); // مصروف عام من غير جهة/مشروع
  built.tx.id = 'tx-rec'; s.transactions.push(built.tx);
  assert.strictEqual(Logic.accountBalance(s, 'cash'), cashBefore - 25000);
  const entry = Logic.buildJournal(s, built.tx);
  assert.ok(Logic.journalBalanced(entry));
  assert.ok(entry.lines.some(l => l.code === '5020' && l.debit === 25000));
  // نفس الشهر تاني ممنوع، شهر جديد مسموح
  assert.ok(Logic.buildRecurringPosting(s, s.recurring[0], { accountId: 'cash', date: TODAY }).error);
  assert.ok(!Logic.buildRecurringPosting(s, s.recurring[0],
    { accountId: 'cash', date: '2027-01-02' }).error);
  assert.strictEqual(Logic.recurringDueInfo(s, s.recurring[0], TODAY).posted, true);
  // يوم 31 في شهر قصير يتظبط لآخر يوم
  assert.strictEqual(Logic.recurringDueDate({ dayOfMonth: 31 }, '2027-02'), '2027-02-28');
  // موقوف ما يترحّلش
  assert.ok(Logic.buildRecurringPosting(s, { ...s.recurring[0], id: 'r2', active: false },
    { accountId: 'cash', date: TODAY }).error);
});

test('v11 توافق: نسخة v10 بلا حقول جديدة تستورد، وحقول v11 تستورد وترفض الغلط', () => {
  const wrap = (state) => ({ app: 'construction-erp', version: 2, state });
  assert.strictEqual(Logic.validateImportBackup(wrap(phase1State())).ok, true);
  const s = phase1State();
  Logic.setArchived(s.parties[0], true, TODAY);
  const tx = Logic.buildCheckPosting(s, s.checks[0], { date: TODAY }).tx;
  tx.id = 'tx-imp'; tx.voucherNo = 'قبض-0099';
  s.transactions.push(tx);
  s.checks[0].status = 'cleared'; s.checks[0].postedTxId = 'tx-imp'; s.checks[0].postedAt = TODAY;
  s.recurring[0].postedPeriods = ['2026-12'];
  assert.strictEqual(Logic.validateImportBackup(wrap(s)).ok, true);
  const badArch = phase1State();
  badArch.parties[0].archived = 'yes';
  assert.strictEqual(Logic.validateImportBackup(wrap(badArch)).ok, false);
  const badPeriods = phase1State();
  badPeriods.recurring[0].postedPeriods = '2026-12';
  assert.strictEqual(Logic.validateImportBackup(wrap(badPeriods)).ok, false);
});

test('v11 شيك بحالة قديمة under_collection يدخل التنبيهات ويترحّل', () => {
  const s = phase1State();
  s.checks[0].status = 'under_collection'; // حالة من بيانات تجريبية/قديمة
  const soon = Logic.homeAlerts(s, TODAY).find(a => a.type === 'check_soon');
  assert.ok(soon && soon.count === 2); // الوارد 20/12 والصادر 22/12
  assert.ok(!Logic.buildCheckPosting(s, s.checks[0], { date: TODAY }).error);
});

/* ================= المرحلة 2 (v12) ================= */
function phase2State() {
  const s = demoState();
  s.projects[0].retentionPct = 5;
  s.boqItems = [
    { id: 'boq1', projectId: 'p1', description: 'خرسانة مسلحة', unit: 'م3', quantity: 1000, unitPrice: 1500 },
    { id: 'boq2', projectId: 'p1', description: 'مباني طوب', unit: 'م2', quantity: 2000, unitPrice: 250 }
  ];
  s.changeOrders = [];
  s.retentionReleases = [];
  return s;
}

test('v12 مقايسة: إجمالي البنود يغذي قيمة المشروع', () => {
  const s = phase2State();
  assert.strictEqual(Logic.boqItemTotal(s.boqItems[0]), 1500000);
  assert.strictEqual(Logic.boqTotal(s, 'p1'), 2000000);
  assert.strictEqual(Logic.projectContractValue(s, s.projects[0]), 2000000);
  assert.strictEqual(Logic.projectSummary(s, 'p1').contractValue, 2000000);
  // من غير مقايسة: قيمة العقد المكتوبة زي ما هي (توافق قديم)
  const s2 = demoState();
  assert.strictEqual(Logic.projectContractValue(s2, s2.projects[0]), 2000000);
  s2.projects[0].contractValue = 777;
  assert.strictEqual(Logic.projectSummary(s2, 'p1').contractValue, 777);
});

test('v12 مستخلص عميل بالبنود: قيمة حالية وتراكمي ومتبقي واحتجاز بالنسبة', () => {
  const s = phase2State();
  const r1 = Logic.prepareBilling(s, {
    id: 'c1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    number: 'م-1', date: '2026-12-01',
    certLines: [{ boqItemId: 'boq1', currentQty: 400 }, { boqItemId: 'boq2', currentQty: 500 }],
    taxWithheld: 0, vat: 0
  });
  assert.ok(!r1.error, r1.error);
  assert.strictEqual(r1.item.gross, 400 * 1500 + 500 * 250); // 725,000
  assert.strictEqual(r1.item.retentionPct, 5); // نسبة المشروع
  assert.strictEqual(r1.item.retention, 36250);
  assert.strictEqual(r1.item.net, 725000 - 36250);
  assert.strictEqual(r1.item.certLines[0].cumulativeQty, 400);
  s.billings.push(r1.item);
  const prog = Logic.boqProgress(s, 'p1');
  assert.strictEqual(prog.executedValue, 725000);
  assert.strictEqual(prog.remainingValue, 2000000 - 725000);
  const row1 = prog.rows.find(r => r.id === 'boq1');
  assert.strictEqual(row1.executedQty, 400);
  assert.strictEqual(row1.remainingQty, 600);
  assert.strictEqual(row1.remainingValue, 900000);
  // مستخلص تاني يكمل التراكمي
  const r2 = Logic.prepareBilling(s, {
    id: 'c2', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-20', certLines: [{ boqItemId: 'boq1', currentQty: 100 }]
  });
  assert.ok(!r2.error, r2.error);
  assert.strictEqual(r2.item.certLines[0].previousQty, 400);
  assert.strictEqual(r2.item.certLines[0].cumulativeQty, 500);
  assert.strictEqual(r2.item.gross, 150000);
});

test('v12 منع تجاوز كمية المقايسة دون أمر تغيير معتمد، والسماح بعده', () => {
  const s = phase2State();
  s.billings.push(Logic.prepareBilling(s, {
    id: 'c1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-01', certLines: [{ boqItemId: 'boq1', currentQty: 900 }]
  }).item);
  const over = Logic.prepareBilling(s, {
    id: 'c2', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-20', certLines: [{ boqItemId: 'boq1', currentQty: 200 }]
  });
  assert.ok(over.error && over.error.includes('أمر تغيير معتمد'), over.error);
  // مسودة ما تسمحش
  s.changeOrders.push({ id: 'co1', projectId: 'p1', status: 'draft', date: '2026-12-21',
    lines: [{ boqItemId: 'boq1', deltaQty: 200, unitPrice: 1500 }] });
  assert.ok(Logic.prepareBilling(s, {
    id: 'c2', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-22', certLines: [{ boqItemId: 'boq1', currentQty: 200 }]
  }).error);
  assert.strictEqual(Logic.boqTotal(s, 'p1'), 2000000); // المسودة ما غيّرتش القيمة
  // اعتمادها يسمح ويحدّث قيمة المشروع
  s.changeOrders[0].status = 'approved';
  s.changeOrders[0].approvedBy = 'العميل';
  assert.strictEqual(Logic.boqTotal(s, 'p1'), 2300000);
  assert.strictEqual(Logic.projectSummary(s, 'p1').contractValue, 2300000);
  assert.strictEqual(Logic.approvedChangeTotal(s, 'p1'), 300000);
  const ok = Logic.prepareBilling(s, {
    id: 'c2', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-22', certLines: [{ boqItemId: 'boq1', currentQty: 200 }]
  });
  assert.ok(!ok.error, ok.error);
});

test('v12 أمر تغيير: بند جديد ونقص، ومرفوض ما يغيّرش، واعتماد بلا معتمِد مرفوض', () => {
  const s = phase2State();
  const co = { id: 'co9', projectId: 'p1', status: 'approved', date: '2026-12-10',
    approvedBy: 'م. أحمد', reason: 'طلب العميل',
    lines: [
      { boqItemId: null, description: 'عزل أسطح', unit: 'م2', deltaQty: 500, unitPrice: 400 },
      { boqItemId: 'boq2', deltaQty: -200, unitPrice: 250 }
    ] };
  assert.strictEqual(Logic.validateChangeOrder(s, co), null);
  assert.strictEqual(Logic.changeOrderTotal(co), 200000 - 50000);
  s.changeOrders.push(co);
  assert.strictEqual(Logic.boqTotal(s, 'p1'), 2000000 + 150000);
  const eff = Logic.effectiveBoqItems(s, 'p1');
  assert.ok(eff.some(r => r.description === 'عزل أسطح' && r.quantity === 500));
  assert.strictEqual(eff.find(r => r.id === 'boq2').quantity, 1800);
  co.status = 'rejected';
  assert.strictEqual(Logic.boqTotal(s, 'p1'), 2000000);
  const noApprover = { id: 'co10', projectId: 'p1', status: 'approved', date: '2026-12-10',
    lines: [{ boqItemId: 'boq1', deltaQty: 10, unitPrice: 1500 }] };
  assert.ok(Logic.validateChangeOrder(s, noApprover).includes('اعتماد من'));
  const belowExecuted = { id: 'co11', projectId: 'p1', status: 'approved', date: '2026-12-10',
    approvedBy: 'x', lines: [{ boqItemId: 'boq1', deltaQty: -2000, unitPrice: 1500 }] };
  assert.ok(Logic.validateChangeOrder(s, belowExecuted));
});

test('v12 بند مقايسة: تعديل/حذف قبل التنفيذ، ومنع بعد التنفيذ', () => {
  const s = phase2State();
  assert.strictEqual(Logic.validateBoqItem(s,
    { id: 'boq1', projectId: 'p1', description: 'خرسانة', quantity: 900, unitPrice: 1500 },
    s.boqItems[0]), null);
  assert.strictEqual(Logic.boqItemDeleteError(s, s.boqItems[0]), null);
  s.billings.push(Logic.prepareBilling(s, {
    id: 'c1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-01', certLines: [{ boqItemId: 'boq1', currentQty: 400 }]
  }).item);
  assert.ok(Logic.boqItemDeleteError(s, s.boqItems[0]).includes('اتنفذ'));
  assert.ok(Logic.validateBoqItem(s,
    { id: 'boq1', projectId: 'p1', description: 'خرسانة', quantity: 300, unitPrice: 1500 },
    s.boqItems[0]).includes('المنفذ'));
  assert.ok(Logic.validateBoqItem(s,
    { id: 'boq1', projectId: 'p1', description: 'خرسانة', quantity: 1000, unitPrice: 1600 },
    s.boqItems[0]).includes('سعر'));
});

test('v12 مستخلص قديم بمبلغ إجمالي يفضل شغال، والاحتجاز مستحق في الرصيد والكشف', () => {
  const s = phase2State();
  const legacy = Logic.prepareBilling(s, {
    id: 'old1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-11-01', gross: 100000, retention: 5000, retentionPct: 0,
    taxWithheld: 1000, vat: 0
  });
  // نسبة المشروع 5% بتتطبق لو مفيش نسبة مستخلص — نفس الـ5000
  assert.ok(!legacy.error, legacy.error);
  assert.strictEqual(legacy.item.net, 94000);
  const before = Logic.partyBalance(s, 'client1');
  s.billings.push(legacy.item);
  // لينا الصافي + الاحتجاز المؤجل
  assert.strictEqual(Logic.partyBalance(s, 'client1'), before + 94000 + 5000);
  const st = Logic.statementFor(s, { type: 'party', id: 'client1' });
  assert.strictEqual(st.closing, Logic.partyBalance(s, 'client1'));
  const pst = Logic.statementFor(s, { type: 'project', id: 'p1' });
  assert.strictEqual(pst.closing, Logic.projectBalance(s, 'p1'));
});

test('v12 احتجاز: كشف محتجَز ومسترد وباقي، واسترداد على دفعات بحركة فعلية', () => {
  const s = phase2State();
  s.billings = s.billings.filter(b => b.id !== 'bl1');
  s.transactions = s.transactions.filter(t => t.id !== 't1');
  s.billings.push(Logic.prepareBilling(s, {
    id: 'c1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-01', certLines: [{ boqItemId: 'boq1', currentQty: 400 }]
  }).item); // إجمالي 600k احتجاز 5% = 30k صافي 570k
  let sum = Logic.retentionSummary(s, { projectId: 'p1' });
  assert.strictEqual(sum.client.held, 30000);
  assert.strictEqual(sum.client.remaining, 30000);
  const balBefore = Logic.partyBalance(s, 'client1');
  const bankBefore = Logic.accountBalance(s, 'bank');
  const built = Logic.buildRetentionRelease(s, {
    id: 'rr1', direction: 'client', partyId: 'client1', projectId: 'p1',
    amount: 10000, accountId: 'bank', date: '2026-12-15', kind: 'partial'
  });
  assert.ok(!built.error, built.error);
  built.tx.id = 'tx-rr1'; built.tx.voucherNo = 'قبض-9001';
  built.release.txId = 'tx-rr1';
  s.transactions.push(built.tx);
  s.retentionReleases.push(built.release);
  sum = Logic.retentionSummary(s, { projectId: 'p1' });
  assert.strictEqual(sum.client.released, 10000);
  assert.strictEqual(sum.client.remaining, 20000);
  assert.strictEqual(Logic.accountBalance(s, 'bank'), bankBefore + 10000);
  assert.strictEqual(Logic.partyBalance(s, 'client1'), balBefore - 10000);
  // قيد الاسترداد متوازن وعلى حساب الاحتجازات
  const entry = Logic.buildJournal(s, built.tx);
  assert.ok(Logic.journalBalanced(entry));
  assert.ok(entry.lines.some(l => l.code === '1130' && l.credit === 10000));
  // استرداد أكبر من الباقي مرفوض
  assert.ok(Logic.buildRetentionRelease(s, {
    direction: 'client', partyId: 'client1', projectId: 'p1',
    amount: 25000, accountId: 'bank', date: '2026-12-16'
  }).error.includes('الباقي'));
  // إلغاء سند الاسترداد يرجّع الباقي
  built.tx.cancelled = true;
  assert.strictEqual(Logic.retentionSummary(s, { projectId: 'p1' }).client.remaining, 30000);
});

test('v12 مستخلص باطن بالبنود: غرامة وحجز خامات واحتجاز وصافي، والمدفوع من السندات', () => {
  const s = phase2State();
  const r = Logic.prepareBilling(s, {
    id: 'sub1', kind: 'contractor_cert', partyId: 'con1', projectId: 'p1',
    number: 'باطن-1', date: '2026-12-05',
    certLines: [{ description: 'خرسانة أعمدة', unit: 'م3', currentQty: 100, unitPrice: 1000 }],
    retentionPct: 5, penalty: 3000, materialsDeduction: 7000, taxWithheld: 1000, vat: 0
  });
  assert.ok(!r.error, r.error);
  assert.strictEqual(r.item.gross, 100000);
  assert.strictEqual(r.item.retention, 5000);
  assert.strictEqual(r.item.net, 100000 - 5000 - 3000 - 7000 - 1000);
  s.billings.push(r.item);
  // دفع جزئي بسند مرتبط بالمستخلص
  s.transactions.push({ id: 'tpay', voucherNo: 'صرف-9001', date: '2026-12-10', kind: 'payment',
    lines: [{ accountId: 'cash', amount: 50000 }],
    allocations: [{ partyId: 'con1', projectId: 'p1', billingId: 'sub1', category: 'مقاولو باطن', amount: 50000 }] });
  assert.strictEqual(Logic.billingPaid(s, r.item), 50000);
  assert.strictEqual(Logic.billingRemaining(s, r.item), 34000);
  const st = Logic.subcontractorStatement(s, 'con1', 'p1');
  assert.strictEqual(st.gross, 100000);
  assert.strictEqual(st.penalty, 3000);
  assert.strictEqual(st.materialsDeduction, 7000);
  assert.strictEqual(st.retentionRemaining, 5000);
  assert.strictEqual(st.remaining, 34000);
  // رد احتجاز الباطن
  const built = Logic.buildRetentionRelease(s, {
    id: 'rr2', direction: 'contractor', partyId: 'con1', projectId: 'p1',
    amount: 5000, accountId: 'cash', date: '2027-01-05', kind: 'final'
  });
  assert.ok(!built.error, built.error);
  assert.strictEqual(built.tx.kind, 'payment');
  const entry = Logic.buildJournal(s, built.tx);
  assert.ok(Logic.journalBalanced(entry));
  assert.ok(entry.lines.some(l => l.code === '2040' && l.debit === 5000));
});

test('v12 مستخلص باطن بنسبة إنجاز تراكمية', () => {
  const s = phase2State();
  const r1 = Logic.prepareBilling(s, {
    id: 'sub1', kind: 'contractor_cert', partyId: 'con1', projectId: 'p1',
    date: '2026-12-01', subContractValue: 500000, progressPct: 40, retentionPct: 0
  });
  assert.ok(!r1.error, r1.error);
  assert.strictEqual(r1.item.gross, 200000);
  s.billings.push(r1.item);
  const r2 = Logic.prepareBilling(s, {
    id: 'sub2', kind: 'contractor_cert', partyId: 'con1', projectId: 'p1',
    date: '2026-12-20', subContractValue: 500000, progressPct: 65, retentionPct: 0
  });
  assert.strictEqual(r2.item.gross, 125000); // 325k تراكمي − 200k قبل كده
  const back = Logic.prepareBilling(s, {
    id: 'sub3', kind: 'contractor_cert', partyId: 'con1', projectId: 'p1',
    date: '2026-12-25', subContractValue: 500000, progressPct: 30, retentionPct: 0
  });
  assert.ok(back.error);
});

test('v12 قيود المستخلصات متوازنة وتظهر في قيود المحاسب', () => {
  const s = phase2State();
  const client = Logic.prepareBilling(s, {
    id: 'c1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-01', certLines: [{ boqItemId: 'boq1', currentQty: 100 }],
    taxWithheld: 1500, vat: 21000
  }).item;
  const sub = Logic.prepareBilling(s, {
    id: 'sub1', kind: 'contractor_cert', partyId: 'con1', projectId: 'p1',
    date: '2026-12-05', gross: 80000, retentionPct: 5, penalty: 2000,
    materialsDeduction: 3000, taxWithheld: 800
  }).item;
  s.billings.push(client, sub);
  for (const b of [client, sub]) {
    const e = Logic.buildBillingJournal(s, b);
    assert.ok(e && Logic.journalBalanced(e), JSON.stringify(e));
  }
  const ce = Logic.buildBillingJournal(s, client);
  assert.ok(ce.lines.some(l => l.code === '1130' && l.debit === client.retention));
  assert.ok(ce.lines.some(l => l.code === '4010' && l.credit === client.gross));
  const se = Logic.buildBillingJournal(s, sub);
  assert.ok(se.lines.some(l => l.code === '2040' && l.credit === sub.retention));
  assert.ok(se.lines.some(l => l.code === '4020' && l.credit === 5000));
  s.journal = s.transactions.map(t => Logic.buildJournal(s, t));
  const all = Logic.accountantJournal(s);
  // + قيد افتتاحي مشتق من الأرصدة الافتتاحية + إعادة تصنيف الشيك المفتوح
  assert.strictEqual(all.length, s.journal.length + s.billings.length + 2);
  const tb = Logic.trialBalance(all);
  const totD = tb.reduce((x, r) => x + r.debit, 0);
  const totC = tb.reduce((x, r) => x + r.credit, 0);
  assert.strictEqual(Math.round(totD * 100), Math.round(totC * 100));
});

test('v12 توافق: نسخة v11 بلا جداول جديدة تستورد، وحقول v12 تستورد وترفض الغلط', () => {
  const s = phase2State();
  s.billings.push(Logic.prepareBilling(s, {
    id: 'c1', kind: 'client_cert', partyId: 'client1', projectId: 'p1',
    date: '2026-12-01', certLines: [{ boqItemId: 'boq1', currentQty: 100 }]
  }).item);
  s.changeOrders.push({ id: 'co1', projectId: 'p1', status: 'approved', date: '2026-12-02',
    approvedBy: 'العميل', lines: [{ boqItemId: 'boq1', deltaQty: 50, unitPrice: 1500 }] });
  s.retentionReleases.push({ id: 'rr1', direction: 'client', partyId: 'client1',
    projectId: 'p1', amount: 1000, date: '2026-12-15', accountId: 'bank' });
  const backup = { app: 'construction-erp', version: 2, state: JSON.parse(JSON.stringify(s)) };
  const ok = Logic.validateImportBackup(backup);
  assert.ok(ok.ok, JSON.stringify(ok.errors));
  // نسخة v11: شيل الجداول والحقول الجديدة
  const old = JSON.parse(JSON.stringify(backup));
  delete old.state.boqItems; delete old.state.changeOrders; delete old.state.retentionReleases;
  old.state.billings.forEach(b => { delete b.certLines; delete b.retentionPct; });
  delete old.state.projects[0].retentionPct;
  assert.ok(Logic.validateImportBackup(old).ok);
  // مرجع مكسور في بند مقايسة مرفوض
  const bad = JSON.parse(JSON.stringify(backup));
  bad.state.boqItems[0].projectId = 'مش-موجود';
  assert.ok(!Logic.validateImportBackup(bad).ok);
  const bad2 = JSON.parse(JSON.stringify(backup));
  bad2.state.changeOrders[0].status = 'معلق';
  assert.ok(!Logic.validateImportBackup(bad2).ok);
  const bad3 = JSON.parse(JSON.stringify(backup));
  bad3.state.billings[bad3.state.billings.length - 1].certLines[0].boqItemId = 'مش-موجود';
  assert.ok(!Logic.validateImportBackup(bad3).ok);
});
