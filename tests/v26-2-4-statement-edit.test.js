'use strict';
/* 26.2.4 انحدار: «فتح وتعديل» في كشف حساب المشروع كان يعرض
 * «الحركة مش موجودة» لأن سطور الكشف لم تحمل معرفًا أصلًا، والزر
 * كان يفترض أن كل سطر سند مالي. الآن كل سطر يحمل sourceType و
 * sourceId لمصدره الحقيقي، والمشتق يفتح مصدره. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Logic = require('../src/shared/logic');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function state() {
  return {
    accounts: [{ id: 'cash', name: 'خزينة', type: 'cash', openingBalance: 0, active: true }],
    parties: [
      { id: 'client1', name: 'عميل', kind: 'client', openingBalance: 0 },
      { id: 'sup1', name: 'مورد', kind: 'supplier', openingBalance: 0 },
      { id: 'con1', name: 'مقاول', kind: 'contractor', openingBalance: 0 }
    ],
    projects: [{ id: 'p1', name: 'مشروع', clientId: 'client1' }],
    materials: [{ id: 'm1', name: 'أسمنت', unit: 'طن' }],
    billings: [
      { id: 'bl1', kind: 'client_cert', partyId: 'client1', projectId: 'p1', number: 'م-1',
        date: '2026-12-01', gross: 100000, net: 90000, retention: 5000,
        legacyPaidBaseline: 10000, paid: 10000, status: 'approved' },
      { id: 'bl2', kind: 'supplier_invoice', partyId: 'sup1', projectId: 'p1', number: 'ف-1',
        date: '2026-12-02', gross: 40000, net: 40000, retention: 2000, paid: 0, status: 'approved' },
      { id: 'bl3', kind: 'contractor_cert', partyId: 'con1', projectId: 'p1', number: 'مق-1',
        date: '2026-12-03', gross: 30000, net: 30000, paid: 0, status: 'approved' }
    ],
    transactions: [
      { id: 't1', voucherNo: 'قبض-1', date: '2026-12-04', kind: 'receipt', description: 'قبض عميل',
        lines: [{ accountId: 'cash', method: 'cash', amount: 20000 }],
        allocations: [{ partyId: 'client1', projectId: 'p1', billingId: 'bl1', amount: 20000 }] },
      { id: 't2', voucherNo: 'صرف-1', date: '2026-12-05', kind: 'payment', description: 'صرف مورد',
        lines: [{ accountId: 'cash', method: 'cash', amount: 15000 }],
        allocations: [{ partyId: 'sup1', projectId: 'p1', billingId: 'bl2', amount: 15000 }] },
      { id: 't3', voucherNo: 'صرف-2', date: '2026-12-06', kind: 'payment', description: 'مصروف مباشر',
        lines: [{ accountId: 'cash', method: 'cash', amount: 3000 }],
        allocations: [{ partyId: null, projectId: 'p1', category: 'نثريات', amount: 3000 }] }
    ],
    stockMoves: [
      { id: 'sm1', kind: 'issue', projectId: 'p1', materialId: 'm1', qty: 2, amount: 8000, date: '2026-12-07', number: 'صرف-مخزن-1' },
      { id: 'sm2', kind: 'return', projectId: 'p1', materialId: 'm1', qty: 1, amount: 4000, date: '2026-12-08', number: 'مرتجع-1' },
      { id: 'sm3', kind: 'supplier_return', projectId: 'p1', supplierId: 'sup1', materialId: 'm1', qty: 1, amount: 1000, date: '2026-12-09', number: 'مرتجع-مورد-1' }
    ],
    advances: [{
      id: 'a1', partyId: 'con1', projectId: 'p1', accountId: 'cash', amount: 50000,
      date: '2026-12-10', voucherNo: 'سلفة-1', cashPosted: true,
      settlements: [
        { id: 'st1', type: 'expense', amount: 6000, date: '2026-12-11', projectId: 'p1', category: 'مواد' },
        { id: 'st2', type: 'deduction', amount: 7000, date: '2026-12-12', projectId: 'p1', billingId: 'bl3' },
        { id: 'st3', type: 'cash_return', amount: 5000, date: '2026-12-13', accountId: 'cash', projectId: 'p1' }
      ]
    }],
    guarantees: [{
      id: 'g1', partyId: 'client1', projectId: 'p1', accountId: 'cash',
      guaranteeCashPosted: true, coverAmount: 10000, commission: 500,
      issueDate: '2026-12-14', releaseDate: '2026-12-15', status: 'released'
    }]
  };
}

const byKind = rows => {
  const m = new Map();
  for (const r of rows) { if (!m.has(r.kind)) m.set(r.kind, []); m.get(r.kind).push(r); }
  return m;
};

test('26.2.4 كشف المشروع: كل سطر له مصدر حقيقي قابل للفتح', () => {
  const s = state();
  const st = Logic.statementFor(s, { type: 'project', id: 'p1' });
  assert.ok(st.rows.length >= 12, 'سطور كافية: ' + st.rows.length);
  for (const r of st.rows) {
    assert.ok(r.sourceType, 'sourceType مفقود لسطر ' + r.kind);
    assert.ok(r.sourceId, 'sourceId مفقود لسطر ' + r.kind);
    assert.strictEqual(r.id, r.sourceId);
  }
  const k = byKind(st.rows);
  // سندات قبض وصرف ومصروف مباشر تفتح السند نفسه
  assert.deepStrictEqual(k.get('receipt').map(r => [r.sourceType, r.sourceId]),
    [['transaction', 't1']]);
  assert.deepStrictEqual(k.get('payment').map(r => r.sourceId).sort(), ['t2', 't3']);
  assert.ok(k.get('payment').every(r => r.sourceType === 'transaction'));
  // مستخلصات واحتجاز ومدفوع سابق تفتح المستخلص مصدرها
  for (const kind of ['client_cert', 'supplier_invoice', 'contractor_cert'])
    assert.strictEqual(k.get(kind)[0].sourceType, 'billing', kind);
  assert.deepStrictEqual(k.get('retention').map(r => r.sourceId).sort(), ['bl1', 'bl2']);
  assert.ok(k.get('retention').every(r => r.sourceType === 'billing'));
  assert.deepStrictEqual(k.get('legacy_paid').map(r => [r.sourceType, r.sourceId]),
    [['billing', 'bl1']]);
  // مخزن بأنواعه يفتح حركة المخزن
  assert.deepStrictEqual(k.get('stock_issue').map(r => [r.sourceType, r.sourceId]),
    [['stockMove', 'sm1']]);
  assert.deepStrictEqual(k.get('stock_return').map(r => [r.sourceType, r.sourceId]),
    [['stockMove', 'sm2']]);
  assert.deepStrictEqual(k.get('supplier_return').map(r => [r.sourceType, r.sourceId]),
    [['stockMove', 'sm3']]);
  // تسويات سلفة (مصروف وخصم) تفتح السلفة مصدرها
  const adv = k.get('advance_settlement');
  assert.ok(adv.length >= 2);
  assert.ok(adv.every(r => r.sourceType === 'advanceSettlement' && r.sourceId === 'a1'));
  // الترابط لم يتغير: آخر صف = الرصيد الرسمي
  assert.strictEqual(st.closing, Logic.projectBalance(s, 'p1'));
  assert.strictEqual(st.rows[st.rows.length - 1].balance, st.closing);
});

test('26.2.4 كشف الجهة والحساب: نفس المصدر الحقيقي لكل سطر', () => {
  const s = state();
  const party = Logic.statementFor(s, { type: 'party', id: 'con1' });
  for (const r of party.rows) assert.ok(r.sourceType && r.sourceId, r.kind);
  const pk = byKind(party.rows);
  assert.deepStrictEqual(pk.get('advance').map(r => [r.sourceType, r.sourceId]),
    [['advance', 'a1']]);
  assert.ok(pk.get('advance_settlement').every(r => r.sourceId === 'a1'));
  assert.strictEqual(party.closing, Logic.partyBalance(s, 'con1'));

  const account = Logic.statementFor(s, { type: 'account', id: 'cash' });
  for (const r of account.rows) assert.ok(r.sourceType && r.sourceId, r.kind);
  const ak = byKind(account.rows);
  assert.ok(ak.get('receipt').every(r => r.sourceType === 'transaction'));
  assert.deepStrictEqual(ak.get('advance').map(r => [r.sourceType, r.sourceId]),
    [['advance', 'a1']]);
  assert.ok(ak.get('advance_settlement').every(
    r => r.sourceType === 'advanceSettlement' && r.sourceId === 'a1'));
  assert.ok((ak.get('guarantee_issue') || []).every(
    r => r.sourceType === 'guarantee' && r.sourceId === 'g1'));

  const period = Logic.accountStatement(s, 'cash', { preset: 'all' });
  for (const r of period.rows) assert.ok(r.sourceType && r.sourceId, r.kind);
  const rk = byKind(period.rows);
  assert.ok(rk.get('advance').every(r => r.sourceType === 'advance' && r.sourceId === 'a1'));
  assert.ok(rk.get('advance_settlement').every(
    r => r.sourceType === 'advanceSettlement' && r.sourceId === 'a1'));
  assert.ok((rk.get('guarantee_issue') || []).every(
    r => r.sourceType === 'guarantee' && r.sourceId === 'g1'));
});

test('26.2.4 واجهة: زر الكشف يفتح بالنوع والمعرف لا كسند دائمًا', () => {
  const app = read('src/renderer/app.js');
  assert.ok(app.includes('function statementEditButtonHtml(r)'));
  assert.ok(app.includes('data-act="movement-open" data-type="'));
  assert.strictEqual(app.split('data-act="edit-movement" data-id="\'+esc(r.id)').length - 1, 1,
    'الباقي الوحيد زر سند معروف النوع في كل الحركات، لا زر كشف');
  assert.ok(app.includes("act==='movement-open'"), 'معالج الفتح بالنوع موجود');
  assert.ok(app.includes("type==='advance'||type==='advanceSettlement'"));
  assert.ok(app.includes("type==='billing'") && app.includes("type==='stockMove'"));
  assert.ok(app.includes("type==='guarantee'"));
});

test('26.2.4 إصدار وبطاقة تواصل وإهداء', () => {
  assert.strictEqual(Logic.APP_VERSION, '26.2.4');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.strictEqual(pkg.version, '26.2.4');
  assert.strictEqual(lock.version, '26.2.4');
  assert.strictEqual(lock.packages[''].version, '26.2.4');
  const app = read('src/renderer/app.js');
  assert.ok(app.includes('محاسب حامد الشناوي') && app.includes('01113210087'));
  assert.ok(app.includes('أحمد المنزلاوي'));
  assert.ok(read('CHANGELOG-v26.2.4.md').includes('الحركة مش موجودة'));
  assert.ok(read('README_AR.txt').includes('جديد 26.2.4'));
});
