'use strict';
/* اختبارات v20: المشروع ظاهر في كشف العميل والمورد وكل جهة،
 * وفلترة كشف الجهة على مشروع بعينه من مشاريعها فقط،
 * وإجماليات كل مشروع، والجهة المقابلة في كشف المشروع. */
const test = require('node:test');
const assert = require('node:assert');
const Logic = require('../src/shared/logic');

function state() {
  return {
    settings: {},
    accounts: [{ id: 'cash', name: 'الخزينة', openingBalance: 0 }],
    projects: [
      { id: 'prj-1001', name: 'عين شمس' },
      { id: 'prj-1002', name: 'التجمع' }
    ],
    parties: [
      { id: 'client1', kind: 'client', name: 'المنزلاوي', code: 'CLI-0001', openingBalance: 0 },
      { id: 'sup1', kind: 'supplier', name: 'مورد الحديد', code: 'SUP-0001', openingBalance: 0 },
      { id: 'emp1', kind: 'employee', name: 'مهندس أحمد', code: 'EMP-0001', openingBalance: 0 }
    ],
    transactions: [
      { id: 't1', date: '2026-12-01', voucherNo: 'قبض-0001', kind: 'receipt',
        description: 'دفعة من العميل', responsible: 'حامد',
        lines: [{ accountId: 'cash', amount: 150000, method: 'كاش' }],
        allocations: [
          { partyId: 'client1', projectId: 'prj-1001', amount: 100000 },
          { partyId: 'client1', projectId: 'prj-1002', amount: 50000 }
        ] },
      { id: 't2', date: '2026-12-02', voucherNo: 'صرف-0001', kind: 'payment',
        description: 'حديد للموقع', responsible: 'حامد',
        lines: [{ accountId: 'cash', amount: 70000, method: 'كاش' }],
        allocations: [
          { partyId: 'sup1', projectId: 'prj-1001', amount: 40000 },
          { partyId: 'sup1', projectId: null, amount: 30000 }
        ] }
    ],
    billings: [
      { id: 'b1', date: '2026-12-03', number: 'مستخلص-1', kind: 'client_cert',
        partyId: 'client1', projectId: 'prj-1001', net: 200000, retention: 10000, status: 'open' },
      { id: 'b2', date: '2026-12-04', number: 'فاتورة-1', kind: 'supplier_invoice',
        partyId: 'sup1', projectId: 'prj-1002', net: 80000, retention: 0, status: 'open' }
    ],
    advances: [
      { id: 'a1', date: '2026-12-05', voucherNo: 'عهدة-0001', partyId: 'emp1',
        projectId: 'prj-1002', amount: 20000, settled: 5000, settledDate: '2026-12-06' }
    ],
    budgets: [], checks: [], guarantees: [], recurring: [], labor: [], stockMoves: []
  };
}

test('v20 كشف العميل: سند متقسم على مشروعين يظهر سطر لكل مشروع', () => {
  const st = Logic.statementFor(state(), { type: 'party', id: 'client1' });
  const receiptRows = st.rows.filter(r => r.voucherNo === 'قبض-0001');
  assert.strictEqual(receiptRows.length, 2);
  assert.deepStrictEqual(
    receiptRows.map(r => [r.projectName, r.projectCode, r.out]),
    [['عين شمس', 'P-1001', 100000], ['التجمع', 'P-1002', 50000]]);
  // مستخلص العميل واحتجازه مربوطان بمشروعهما
  const cert = st.rows.find(r => r.voucherNo === 'مستخلص-1' && r.kind === 'client_cert');
  assert.strictEqual(cert.projectName, 'عين شمس');
  assert.strictEqual(cert.partyCode, 'CLI-0001');
  // الرصيد الرسمي لم يتغير بتقسيم السطور
  assert.strictEqual(st.closing, Logic.partyBalance(state(), 'client1'));
});

test('v20 فلتر العميل على مشروع بعينه: حركاته وإجمالياتها بس', () => {
  const st = Logic.statementFor(state(), { type: 'party', id: 'client1' });
  const f = Logic.filterStatementByProject(st, 'prj-1001');
  assert.strictEqual(f.filtered, true);
  assert.ok(f.rows.length > 0);
  assert.ok(f.rows.every(r => r.projectId === 'prj-1001'));
  assert.strictEqual(f.totalIn, 210000); // مستخلص 200 ألف + احتجاز 10 آلاف
  assert.strictEqual(f.totalOut, 100000); // قبض عين شمس بس
  assert.strictEqual(f.net, 110000);
  // قائمة مشاريع الجهة من حركاتها هي بس
  assert.deepStrictEqual(new Set(f.projectTotals.map(g => g.id)),
    new Set(['prj-1001', 'prj-1002']));
  // الكل يرجع كل الحركات
  const all = Logic.filterStatementByProject(st, '');
  assert.strictEqual(all.rows.length, st.rows.length);
  assert.strictEqual(all.totalIn, st.totalIn);
  assert.strictEqual(all.totalOut, st.totalOut);
});

test('v20 إجماليات كل مشروع مجموعها إجمالي الكشف', () => {
  const st = Logic.statementFor(state(), { type: 'party', id: 'client1' });
  const totals = Logic.statementProjectTotals(st.rows);
  assert.strictEqual(totals.reduce((s, g) => s + g.totalIn, 0), st.totalIn);
  assert.strictEqual(totals.reduce((s, g) => s + g.totalOut, 0), st.totalOut);
  const ain = totals.find(g => g.id === 'prj-1001');
  assert.strictEqual(ain.projectCode, 'P-1001');
  assert.strictEqual(ain.net, 110000);
});

test('v20 كشف المورد: المصروف باين اتصرف على أنهي مشروع ومن غير مشروع', () => {
  const st = Logic.statementFor(state(), { type: 'party', id: 'sup1' });
  const payRows = st.rows.filter(r => r.voucherNo === 'صرف-0001');
  assert.strictEqual(payRows.length, 2);
  assert.strictEqual(payRows.find(r => r.in === 40000).projectName, 'عين شمس');
  assert.strictEqual(payRows.find(r => r.in === 30000).projectId, null);
  const none = Logic.filterStatementByProject(st, '__none');
  assert.strictEqual(none.rows.length, 1);
  assert.strictEqual(none.totalIn, 30000);
  const invoice = st.rows.find(r => r.voucherNo === 'فاتورة-1');
  assert.strictEqual(invoice.projectName, 'التجمع');
  assert.strictEqual(st.closing, Logic.partyBalance(state(), 'sup1'));
});

test('v20 كشف الموظف: العهدة وتصفيتها على مشروعها', () => {
  const st = Logic.statementFor(state(), { type: 'party', id: 'emp1' });
  assert.strictEqual(st.rows.length, 2);
  assert.ok(st.rows.every(r => r.projectName === 'التجمع' && r.projectCode === 'P-1002'));
  const f = Logic.filterStatementByProject(st, 'prj-1002');
  assert.strictEqual(f.totalIn, 20000);
  assert.strictEqual(f.totalOut, 5000);
  assert.strictEqual(st.closing, 15000);
});

test('v20 كشف المشروع: الجهة المقابلة ظاهرة وفلترتها', () => {
  const st = Logic.statementFor(state(), { type: 'project', id: 'prj-1001' });
  assert.ok(st.rows.every(r => r.projectId === 'prj-1001'));
  assert.ok(st.rows.some(r => r.partyName === 'المنزلاوي' && r.partyCode === 'CLI-0001'));
  assert.ok(st.rows.some(r => r.partyName === 'مورد الحديد' && r.partyCode === 'SUP-0001'));
  const f = Logic.filterStatementByParty(st, 'sup1');
  assert.ok(f.rows.every(r => r.partyId === 'sup1'));
  assert.strictEqual(f.totalIn, 40000);
  assert.strictEqual(st.closing, Logic.projectBalance(state(), 'prj-1001'));
  const totals = Logic.statementPartyTotals(st.rows);
  assert.strictEqual(totals.reduce((s, g) => s + g.totalIn, 0), st.totalIn);
  assert.strictEqual(totals.reduce((s, g) => s + g.totalOut, 0), st.totalOut);
});
