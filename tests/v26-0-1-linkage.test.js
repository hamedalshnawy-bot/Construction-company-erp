'use strict';
/* 26.0.1: ترابط السلف والمصروف المباشر والدفعة تحت الحساب.
 * سيناريو بأرقام يدوية: موظف/مهندس/عامل، إيجار وشاي وقهوة
 * ومرتب، دفعة مقدمة عميل وتحت حساب مورد ومقاول ثم مستخلصات. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Logic = require('../src/shared/logic');

function baseState() {
  return {
    settings: {},
    accounts: [
      { id: 'cash', name: 'الخزينة', type: 'cash', currency: 'EGP', openingBalance: 100000, active: true },
      { id: 'bank', name: 'البنك', type: 'bank', currency: 'EGP', openingBalance: 50000, active: true },
      { id: 'wallet', name: 'محافظ', type: 'wallet', bankName: 'Vodafone Cash', currency: 'EGP', openingBalance: 20000, active: true }
    ],
    parties: [
      { id: 'client', name: 'عميل', kind: 'client', openingBalance: 0 },
      { id: 'supplier', name: 'مورد', kind: 'supplier', openingBalance: 0 },
      { id: 'contractor', name: 'مقاول', kind: 'contractor', openingBalance: 0 },
      { id: 'employee', name: 'موظف', kind: 'employee', openingBalance: 0 },
      { id: 'engineer', name: 'مهندس', kind: 'employee', openingBalance: 0 },
      { id: 'worker', name: 'عامل', kind: 'worker', openingBalance: 0 },
      { id: 'landlord', name: 'صاحب المقر', kind: 'other', openingBalance: 0 },
      { id: 'tea', name: 'محل شاي وقهوة', kind: 'supplier', openingBalance: 0 },
      { id: 'employee2', name: 'موظف مرتب', kind: 'employee', openingBalance: 0 }
    ],
    projects: [{ id: 'project', name: 'مشروع الترابط', clientId: 'client', contractValue: 500000, status: 'active' }],
    transactions: [], checks: [], billings: [], budgets: [], advances: [],
    guarantees: [], recurring: [], labor: [], cashCounts: [], boqItems: [],
    changeOrders: [], retentionReleases: [], attachments: [], auditLog: [],
    openingEntries: [], journal: [], materials: [], stockMoves: [],
    purchaseRequests: [], quotations: [], purchaseOrders: [], goodsReceipts: []
  };
}
const tx = (id, kind, date, accountId, amount, alloc, category) => ({
  id, kind, date, voucherNo: id, description: id, category,
  lines: [{ accountId, method: accountId === 'bank' ? 'تحويل بنكي' : accountId === 'wallet' ? 'فودافون كاش' : 'كاش', amount }],
  allocations: [{ projectId: 'project', amount, ...alloc }], cancelled: false
});
const trialMap = (s) => Object.fromEntries(
  Logic.trialBalance(Logic.accountantJournal(s)).map(r => [r.code, r.balance]));

test('26.0.1 ترابط كامل: سلف ومصروف مباشر ودفعات تحت الحساب ومستخلصات', () => {
  const s = baseState();
  const D = '2027-01-';
  s.advances.push(
    { id: 'adv-emp', partyId: 'employee', projectId: 'project', accountId: 'cash', cashPosted: true, date: D + '02', amount: 5000, settled: 3000,
      settlements: [{ id: 'emp-ded', date: D + '05', amount: 3000, type: 'deduction', projectId: 'project', category: 'خصم من المرتب' }] },
    { id: 'adv-eng', partyId: 'engineer', projectId: 'project', accountId: 'bank', cashPosted: true, date: D + '02', amount: 10000, settled: 7000,
      settlements: [
        { id: 'eng-exp', date: D + '03', amount: 4000, type: 'expense', projectId: 'project', category: 'مواد' },
        { id: 'eng-ret', date: D + '04', amount: 2000, type: 'cash_return', accountId: 'wallet', category: 'رد نقدي' },
        { id: 'eng-ded', date: D + '05', amount: 1000, type: 'deduction', projectId: 'project', category: 'خصم من مستحق' }] },
    { id: 'adv-worker', partyId: 'worker', projectId: 'project', accountId: 'wallet', cashPosted: true, date: D + '02', amount: 3000, settled: 3000,
      settlements: [{ id: 'worker-ded', date: D + '06', amount: 3000, type: 'deduction', projectId: 'project', category: 'خصم من اليومية' }] }
  );
  s.labor.push({ id: 'labor-worker', projectId: 'project', workerId: 'worker', date: D + '06', workers: 1, dailyWage: 4000, advances: 3000 });
  const laborPosting = Logic.buildLaborPosting(s, s.labor[0], { accountId: 'cash', date: D + '06' }).tx;
  laborPosting.id = 'tx-labor'; laborPosting.voucherNo = 'tx-labor';
  s.transactions.push(laborPosting);

  // بعد السلف وتسوياتها واليومية: المفتوح فقط هو رصيد كل شخص
  assert.deepStrictEqual(
    ['employee', 'engineer', 'worker'].map(id => Logic.partyBalance(s, id)),
    [2000, 3000, 0]);
  assert.deepStrictEqual(
    [Logic.accountBalance(s, 'cash'), Logic.accountBalance(s, 'bank'), Logic.accountBalance(s, 'wallet')],
    [94000, 40000, 19000]);
  assert.strictEqual(Logic.homeTotals(s, D + '31').owedToMe, 5000);
  assert.strictEqual(Logic.projectSummary(s, 'project').actualCost, 12000);
  assert.strictEqual(trialMap(s)['1120'], 5000);
  assert.strictEqual(trialMap(s)['5010'], 12000);

  // إيجار وشاي وقهوة ومرتب: نقدية وتكلفة، بلا رصيد وهمي على الجهة
  s.transactions.push(
    tx('rent', 'payment', D + '07', 'bank', 12000, { partyId: 'landlord', category: 'إيجار مقر', nature: 'direct' }, 'إيجار مقر'),
    tx('tea', 'payment', D + '07', 'cash', 500, { partyId: 'tea', category: 'شاي وقهوة', nature: 'direct' }, 'شاي وقهوة'),
    tx('salary', 'payment', D + '07', 'wallet', 4000, { partyId: 'employee2', category: 'مرتبات وأجور', nature: 'direct' }, 'مرتبات وأجور')
  );
  assert.deepStrictEqual(
    ['landlord', 'tea', 'employee2'].map(id => Logic.partyBalance(s, id)), [0, 0, 0]);
  for (const id of ['landlord', 'tea', 'employee2'])
    assert.strictEqual(Logic.statementFor(s, { type: 'party', id }).closing, 0);
  assert.deepStrictEqual(
    [Logic.accountBalance(s, 'cash'), Logic.accountBalance(s, 'bank'), Logic.accountBalance(s, 'wallet'), Logic.totalLiquidity(s)],
    [93500, 28000, 15000, 136500]);
  assert.strictEqual(Logic.projectSummary(s, 'project').paid, 28500);
  assert.strictEqual(Logic.projectBalance(s, 'project'), -28500);
  assert.strictEqual(Logic.statementFor(s, { type: 'project', id: 'project' }).closing, -28500);
  assert.strictEqual(trialMap(s)['5010'], 28500); // كل مصروف مباشر على المشروع بما فيه الإيجار
  assert.strictEqual(trialMap(s)['5020'] || 0, 0);

  // دفعات مقدمة/تحت الحساب قبل المستخلصات
  s.transactions.push(
    tx('client-down', 'receipt', D + '08', 'bank', 30000, { partyId: 'client', category: 'دفعة مقدمة', nature: 'account' }, 'دفعة مقدمة'),
    tx('supplier-down', 'payment', D + '08', 'cash', 20000, { partyId: 'supplier', category: 'دفعة تحت الحساب', nature: 'account' }, 'دفعة تحت الحساب'),
    tx('contractor-down', 'payment', D + '08', 'wallet', 15000, { partyId: 'contractor', category: 'دفعة تحت الحساب', nature: 'account' }, 'دفعة تحت الحساب')
  );
  assert.deepStrictEqual(
    ['client', 'supplier', 'contractor'].map(id => Logic.partyBalance(s, id)),
    [-30000, 20000, 15000]);

  s.billings.push(
    { id: 'bill-client', kind: 'client_cert', partyId: 'client', projectId: 'project', date: D + '10', dueDate: D + '20', gross: 100000, net: 100000, paid: 0, status: 'approved' },
    { id: 'bill-supplier', kind: 'supplier_invoice', partyId: 'supplier', projectId: 'project', date: D + '10', dueDate: D + '20', gross: 60000, net: 60000, paid: 0, status: 'approved' },
    { id: 'bill-contractor', kind: 'contractor_cert', partyId: 'contractor', projectId: 'project', date: D + '10', dueDate: D + '20', gross: 50000, net: 50000, paid: 0, status: 'approved' }
  );
  // الدفعات تتخصم لوحدها من المدفوع والمتبقي والالتزامات والتقادم
  assert.deepStrictEqual(s.billings.map(b => Logic.billingPaid(s, b)), [30000, 20000, 15000]);
  assert.deepStrictEqual(s.billings.map(b => Logic.billingRemaining(s, b)), [70000, 40000, 35000]);
  assert.strictEqual(Logic.obligations(s, D + '31').reduce((x, o) => x + o.amount, 0), 75000);
  assert.strictEqual(Logic.aging(s, D + '31').d30, 70000);
  assert.strictEqual(Logic.projectSummary(s, 'project').owed, 75000);
  assert.deepStrictEqual(
    [Logic.homeTotals(s, D + '31').owedToMe, Logic.homeTotals(s, D + '31').iOwe],
    [75000, 75000]);

  // سداد البواقي الحقيقية فقط يصفّي كل شيء
  s.transactions.push(
    tx('client-rest', 'receipt', D + '11', 'bank', 70000, { partyId: 'client', billingId: 'bill-client', category: 'مستخلص' }, 'مستخلص'),
    tx('supplier-rest', 'payment', D + '11', 'cash', 40000, { partyId: 'supplier', billingId: 'bill-supplier', category: 'مواد بناء' }, 'مواد بناء'),
    tx('contractor-rest', 'payment', D + '11', 'wallet', 35000, { partyId: 'contractor', billingId: 'bill-contractor', category: 'مقاولو باطن' }, 'مقاولو باطن')
  );
  assert.deepStrictEqual(s.billings.map(b => Logic.billingRemaining(s, b)), [0, 0, 0]);
  assert.deepStrictEqual(
    ['client', 'supplier', 'contractor'].map(id => Logic.partyBalance(s, id)), [0, 0, 0]);
  assert.strictEqual(Logic.obligations(s, D + '31').length, 0);
  const ps = Logic.projectSummary(s, 'project');
  assert.deepStrictEqual([ps.received, ps.paid, ps.actualCost, ps.owed], [100000, 138500, 138500, 0]);
  const mv = Logic.movementList(s, { projectId: 'project', from: D + '01', to: D + '31' });
  assert.deepStrictEqual([mv.cashIn, mv.cashOut, mv.cashNet], [102000, 145500, -43500]);
  const journal = Logic.accountantJournal(s);
  assert.ok(journal.every(e => Logic.journalBalanced(e)));
  const trial = trialMap(s);
  assert.deepStrictEqual(
    [trial['1110'], trial['2010'], trial['2020'], trial['1120'], trial['4010'], trial['5010'], trial['5020'] || 0],
    [0, 0, 0, 5000, -100000, 138500, 0]);
});

test('26.0.1 يومية ودوري مستحقان يدخلان عليا والالتزامات والاستحقاق بلا ازدواج', () => {
  const s = baseState();
  const today = Logic.localDate();
  s.labor.push({ id: 'labor-due', projectId: 'project', date: today, workers: 2, dailyWage: 3000, advances: 0 });
  s.recurring.push({ id: 'rent-due', name: 'إيجار شهري', amount: 12000, category: 'إيجار مقر', projectId: null, dayOfMonth: 1, active: true });
  const obs = Logic.obligations(s, today);
  assert.strictEqual(obs.reduce((x, o) => x + o.amount, 0), 18000);
  assert.strictEqual(Logic.homeTotals(s, today).iOwe, 18000);
  assert.strictEqual(Logic.projectSummary(s, 'project').owed, 6000);
  assert.strictEqual(Logic.projectSummary(s, 'project').actualCost, 6000);
  assert.strictEqual(Logic.canSpend(s, 30, today), 170000 - 18000);
  const trial = trialMap(s);
  assert.deepStrictEqual([trial['2060'], trial['2070'], trial['5010'], trial['5020']],
    [-6000, -12000, 6000, 12000]);
});

test('26.0.1 تجميع تحت الحساب بالترتيب ولا يبتلع مصروفًا مباشرًا ولا يضاعف القديم', () => {
  const s = baseState();
  s.transactions.push(
    tx('down', 'payment', '2027-01-01', 'cash', 25000,
      { partyId: 'supplier', category: 'دفعة تحت الحساب', nature: 'account' }, 'دفعة تحت الحساب'),
    tx('tea-direct', 'payment', '2027-01-02', 'cash', 500,
      { partyId: 'supplier', category: 'شاي وقهوة', nature: 'direct' }, 'شاي وقهوة')
  );
  s.billings.push(
    { id: 'b1', kind: 'supplier_invoice', partyId: 'supplier', projectId: 'project', date: '2027-01-10', gross: 20000, net: 20000, paid: 0, status: 'approved' },
    { id: 'b2', kind: 'supplier_invoice', partyId: 'supplier', projectId: 'project', date: '2027-01-11', gross: 20000, net: 20000, paid: 0, status: 'approved' }
  );
  assert.deepStrictEqual(s.billings.map(b => Logic.billingPaid(s, b)), [20000, 5000]);
  assert.deepStrictEqual(s.billings.map(b => Logic.billingRemaining(s, b)), [0, 15000]);

  const legacy = baseState();
  legacy.transactions.push(tx('old-down', 'payment', '2027-01-01', 'cash', 20000,
    { partyId: 'supplier', category: 'دفعة تحت الحساب', nature: 'account' }, 'دفعة تحت الحساب'));
  legacy.billings.push({ id: 'old-bill', kind: 'supplier_invoice', partyId: 'supplier',
    projectId: 'project', date: '2027-01-10', gross: 60000, net: 60000, paid: 60000, status: 'paid' });
  Logic.normalizeStateV26(legacy);
  assert.strictEqual(legacy.billings[0].legacyPaidBaseline, 40000);
  assert.strictEqual(Logic.billingPaid(legacy, legacy.billings[0]), 60000);
  assert.strictEqual(Logic.billingRemaining(legacy, legacy.billings[0]), 0);
});

test('26.0.1 واجهة السند تشرح طبيعة المبلغ وكروت الرئيسية من homeTotals', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
  assert.match(app, /دفعة تحت الحساب \/ سداد مستحق/);
  assert.match(app, /مصروف مباشر خلص/);
  assert.match(app, /شاي وقهوة/);
  assert.match(app, /homeTotals\(S,todayISO\(\)\)/);
});
