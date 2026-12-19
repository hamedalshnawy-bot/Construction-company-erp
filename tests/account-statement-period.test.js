'use strict';
/* اختبارات v17: كشف حساب خزينة/بنك/محفظة بفترة محددة،
 * رصيد أول/آخر الفترة، فلترة مشروع/جهة/نوع، ومطابقة الرصيد الرسمي. */
const test = require('node:test');
const assert = require('node:assert');
const Logic = require('../src/shared/logic');

function state() {
  return {
    accounts: [
      { id: 'cash', name: 'خزينة رئيسية', type: 'cash', openingBalance: 1000 },
      { id: 'bank', name: 'بنك مصر', type: 'bank', openingBalance: 5000 },
      { id: 'wallet', name: 'فودافون كاش', type: 'wallet', bankName: 'فودافون كاش', openingBalance: 200 }
    ],
    parties: [
      { id: 'c1', kind: 'client', name: 'المنزلاوي' },
      { id: 's1', kind: 'supplier', name: 'مورد حديد' },
      { id: 'k1', kind: 'contractor', name: 'مقاول باطن' }
    ],
    projects: [
      { id: 'p1', name: 'عين شمس', clientId: 'c1' },
      { id: 'p2', name: 'التجمع', clientId: 'c1' }
    ],
    transactions: [
      { id: 't0', kind: 'receipt', date: '2026-11-20', voucherNo: 'قبض-0001',
        description: 'دفعة قديمة', responsible: 'حامد',
        lines: [{ accountId: 'cash', method: 'كاش', amount: 500 }],
        allocations: [{ partyId: 'c1', projectId: 'p1', amount: 500 }] },
      { id: 't1', kind: 'payment', date: '2026-12-01', voucherNo: 'صرف-0001',
        description: 'حديد', responsible: 'أمين الخزينة',
        lines: [{ accountId: 'cash', method: 'كاش', amount: 300 }],
        allocations: [{ partyId: 's1', projectId: 'p1', amount: 300 }] },
      { id: 't2', kind: 'receipt', date: '2026-12-10', voucherNo: 'قبض-0002',
        description: 'مستخلص', responsible: 'حامد',
        lines: [{ accountId: 'cash', method: 'كاش', amount: 2000 }],
        allocations: [{ partyId: 'c1', projectId: 'p2', amount: 2000 }] },
      { id: 't3', kind: 'transfer', date: '2026-12-12', voucherNo: 'تحويل-0001',
        description: 'تحويل للبنك', responsible: 'حامد',
        lines: [{ accountId: 'cash', method: 'كاش', amount: 700, dir: 'out' },
                { accountId: 'bank', method: 'تحويل بنكي', amount: 700, dir: 'in' }],
        allocations: [] },
      { id: 't4', kind: 'payment', date: '2026-12-15', voucherNo: 'صرف-0002',
        description: 'مقاول باطن', responsible: 'مهندس الموقع',
        lines: [{ accountId: 'cash', method: 'كاش', amount: 400 }],
        allocations: [{ partyId: 'k1', projectId: 'p1', amount: 400 }] },
      { id: 't5', kind: 'receipt', date: '2027-01-05', voucherNo: 'قبض-0003',
        description: 'بعد الفترة', responsible: 'حامد',
        lines: [{ accountId: 'cash', method: 'كاش', amount: 900 }],
        allocations: [{ partyId: 'c1', projectId: 'p1', amount: 900 }] },
      { id: 't6', kind: 'payment', date: '2026-12-16', voucherNo: 'صرف-ملغي',
        cancelled: true, description: 'ملغي لا يظهر',
        lines: [{ accountId: 'cash', method: 'كاش', amount: 9999 }],
        allocations: [{ partyId: 's1', projectId: 'p1', amount: 9999 }] },
      { id: 't7', kind: 'owner_in', date: '2026-12-17', voucherNo: 'صاحب-0001',
        description: 'صاحب الشركة حط', responsible: 'صاحب الشركة',
        lines: [{ accountId: 'wallet', method: 'فودافون كاش', amount: 250 }],
        allocations: [] }
    ],
    billings: [], budgets: [], advances: []
  };
}

test('v17 اختصارات الفترة: النهاردة والأسبوع والشهر واللي فات والسنة والكل', () => {
  const today = '2026-12-18'; // جمعة
  assert.deepStrictEqual(Logic.statementPeriodRange('today', today),
    { preset: 'today', from: today, to: today });
  assert.deepStrictEqual(Logic.statementPeriodRange('week', today),
    { preset: 'week', from: '2026-12-12', to: today }); // من السبت
  assert.deepStrictEqual(Logic.statementPeriodRange('month', today),
    { preset: 'month', from: '2026-12-01', to: today });
  assert.deepStrictEqual(Logic.statementPeriodRange('lastMonth', today),
    { preset: 'lastMonth', from: '2026-11-01', to: '2026-11-30' });
  assert.deepStrictEqual(Logic.statementPeriodRange('year', today),
    { preset: 'year', from: '2026-01-01', to: today });
  assert.deepStrictEqual(Logic.statementPeriodRange('all', today),
    { preset: 'all', from: '', to: '' });
  assert.deepStrictEqual(Logic.statementPeriodRange('lastMonth', '2027-01-15'),
    { preset: 'lastMonth', from: '2026-12-01', to: '2026-12-31' });
});

test('v17 كشف فترة: رصيد أول الفترة وداخل وخارج وآخر الفترة من مصدر واحد', () => {
  const st = state();
  const r = Logic.accountStatement(st, 'cash',
    { from: '2026-12-01', to: '2026-12-31' });
  assert.strictEqual(r.opening, 1500); // 1000 افتتاحي + 500 قبل الفترة
  assert.strictEqual(r.totalIn, 2000);
  assert.strictEqual(r.totalOut, 1400); // 300 + 700 تحويل + 400
  assert.strictEqual(r.closing, 2100);
  assert.strictEqual(r.opening + r.net, r.closing);
  assert.strictEqual(r.rows.length, 4); // الملغي وبعد الفترة بره
  assert.deepStrictEqual(r.rows.map(x => x.balance), [1200, 3200, 2500, 2100]);
  assert.deepStrictEqual(r.rows[1].partyNames, ['المنزلاوي']);
  assert.deepStrictEqual(r.rows[1].projectNames, ['التجمع']);
  assert.deepStrictEqual(r.rows[2].methods, ['كاش']);
  assert.strictEqual(r.currentBalance, 3000); // شامل حركة يناير
  assert.strictEqual(r.currentBalance, Logic.accountBalance(st, 'cash'));
});

test('v17 كشف الكل: آخر صف يساوي الرصيد الرسمي للحساب', () => {
  const st = state();
  for (const id of ['cash', 'bank', 'wallet']) {
    const r = Logic.accountStatement(st, id, {});
    assert.strictEqual(r.closing, Logic.accountBalance(st, id), id);
    if (r.rows.length)
      assert.strictEqual(r.rows[r.rows.length - 1].balance, r.closing, id);
  }
  const bank = Logic.accountStatement(st, 'bank',
    { from: '2026-12-01', to: '2026-12-31' });
  assert.strictEqual(bank.opening, 5000);
  assert.strictEqual(bank.totalIn, 700);
  assert.strictEqual(bank.closing, 5700);
  const wallet = Logic.accountStatement(st, 'wallet',
    { from: '2026-12-01', to: '2026-12-31' });
  assert.strictEqual(wallet.opening, 200);
  assert.strictEqual(wallet.totalIn, 250);
  assert.strictEqual(wallet.closing, 450);
});

test('v17 فلترة مشروع وجهة ونوع حركة مع مطابقة الرصيد الفعلي', () => {
  const st = state();
  const byProject = Logic.accountStatement(st, 'cash',
    { from: '2026-12-01', to: '2026-12-31', projectId: 'p1' });
  assert.deepStrictEqual(byProject.rows.map(x => x.id), ['t1', 't4']);
  assert.strictEqual(byProject.totalIn, 0);
  assert.strictEqual(byProject.totalOut, 700);
  assert.strictEqual(byProject.opening, 1500);
  assert.strictEqual(byProject.closing, 2100); // رصيد الحساب الفعلي آخر الفترة
  assert.strictEqual(byProject.opening + byProject.net + byProject.hiddenNet,
    byProject.closing);

  const byParty = Logic.accountStatement(st, 'cash',
    { from: '2026-12-01', to: '2026-12-31', partyId: 'c1' });
  assert.deepStrictEqual(byParty.rows.map(x => x.id), ['t2']);
  assert.strictEqual(byParty.totalIn, 2000);

  const byKind = Logic.accountStatement(st, 'cash',
    { from: '2026-12-01', to: '2026-12-31', kind: 'payment' });
  assert.deepStrictEqual(byKind.rows.map(x => x.id), ['t1', 't4']);
  const transfers = Logic.accountStatement(st, 'cash',
    { from: '2026-12-01', to: '2026-12-31', kind: 'transfer' });
  assert.deepStrictEqual(transfers.rows.map(x => x.id), ['t3']);
  const owner = Logic.accountStatement(st, 'wallet',
    { from: '2026-12-01', to: '2026-12-31', kind: 'owner' });
  assert.deepStrictEqual(owner.rows.map(x => x.id), ['t7']);
});

test('v17 فترة فاضية وتواريخ معكوسة وحساب غير موجود', () => {
  const st = state();
  const empty = Logic.accountStatement(st, 'cash',
    { from: '2026-06-01', to: '2026-06-30' });
  assert.strictEqual(empty.rows.length, 0);
  assert.strictEqual(empty.opening, 1000);
  assert.strictEqual(empty.closing, 1000);
  const swapped = Logic.accountStatement(st, 'cash',
    { from: '2026-12-31', to: '2026-12-01' });
  assert.strictEqual(swapped.from, '2026-12-01');
  assert.strictEqual(swapped.to, '2026-12-31');
  assert.strictEqual(swapped.closing, 2100);
  const missing = Logic.accountStatement(st, 'nope', {});
  assert.strictEqual(missing.rows.length, 0);
  assert.strictEqual(missing.closing, 0);
});
