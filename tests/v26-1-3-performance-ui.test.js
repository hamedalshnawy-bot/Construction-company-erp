'use strict';
/* 26.1.3 م2/ج2 + م8: مهلة بحث 300ms، كاش اشتقاق قيود،
 * قياس منفصل للاشتقاق مقابل نقل صفحة 50 عند 10,000+،
 * وصفحة/بحث تدقيق كبير بصلاحيات مقيد لا مدير فقط. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');
const ErpUi = require('../src/renderer/ui-helpers');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

function freshDb(dir) {
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  return { db, call };
}
function bench(fn, runs) {
  let best = Infinity, out;
  for (let i = 0; i < (runs || 5); i++) {
    const t0 = process.hrtime.bigint();
    out = fn();
    best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return { out, ms: best,
    bytes: Buffer.byteLength(JSON.stringify(out), 'utf8') };
}

test('م8: مجدول البحث يلغي السابق ولا ينفذ إلا الأحدث', () => {
  const timers = new Map();
  let nextId = 1;
  const fake = {
    setTimeout(fn, delay) {
      const id = nextId++;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); }
  };
  const scheduler = ErpUi.createDebouncedScheduler(300, fake);
  const calls = [];
  const seq1 = scheduler.schedule(seq => calls.push(['old', seq]));
  const seq2 = scheduler.schedule(seq => calls.push(['new', seq]));
  assert.ok(seq2 > seq1);
  assert.equal(timers.size, 1, 'المؤقت السابق اتلغى');
  const only = Array.from(timers.values())[0];
  assert.equal(only.delay, 300);
  timers.clear();
  only.fn();
  assert.deepEqual(calls, [['new', seq2]]);
  assert.equal(scheduler.pending(), false);
  scheduler.schedule(seq => calls.push(['cancelled', seq]));
  scheduler.cancel();
  assert.equal(timers.size, 0);
});

test('واجهة: مهلة 300ms وتسميات كلمة المرور منفصلة بصدق', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /STATE_PAGE_SEARCH_DEBOUNCE_MS=300/);
  assert.match(app, /STATE_PAGE_SCHEDULERS\[table\]\.schedule\(fetchNow\)/);
  assert.match(app, /STATE_PAGE_SEQ\[table\]!==seq/);
  assert.match(app, /تغيير كلمة مرور الحساب على الرئيسي/);
  assert.match(app, /networkChangeAccountPassword/);
  assert.match(app, /إعادة تشفير ملفات الجهاز \/ الاسترداد/);
  assert.match(app, /ما يغيّرش كلمة مرور حسابك على الرئيسي/);
  assert.doesNotMatch(app, /<h3>تغيير باسوردي<\/h3>/);
});

test('قياس وكاش: اشتقاق القيود منفصل عن نقل صفحة 50 وتدقيق مقيد 10,000', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-2613-measure-'));
  let { call } = freshDb(dir);
  const demo = call('getState').state;
  const accountId = demo.accounts[0].id;
  const partyId = demo.parties[0].id;
  const projectId = demo.projects[0].id;
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(path.join(dir, 'construction-erp.db'));
  raw.exec('BEGIN');
  const insTx = raw.prepare(
    'INSERT INTO transactions(id,data,updated_at) VALUES(?,?,?)');
  for (let i = 0; i < 10000; i++) {
    const date = '2026-' + String((i % 12) + 1).padStart(2, '0') +
      '-' + String((i % 28) + 1).padStart(2, '0');
    insTx.run('mt' + i, JSON.stringify({ id: 'mt' + i, date,
      voucherNo: 'صرف-' + String(i).padStart(5, '0'), kind: 'payment',
      description: 'مصروف قياس مميز رقم ' + i,
      responsible: 'أمين الخزينة',
      lines: [{ accountId, method: 'cash', amount: 100 }],
      allocations: [{ partyId, projectId, category: 'مواد',
        amount: 100 }] }), date);
  }
  const insAudit = raw.prepare(
    'INSERT INTO audit_log(id,data,updated_at) VALUES(?,?,?)');
  for (let i = 0; i < 10000; i++) {
    const at = '2026-' + String((i % 12) + 1).padStart(2, '0') +
      '-' + String((i % 28) + 1).padStart(2, '0') + 'T10:00:00.000Z';
    insAudit.run('ma' + i, JSON.stringify({ id: 'ma' + i, at,
      actor: 'حامد', action: i % 2 ? 'update' : 'create',
      entityType: 'transaction', entityId: 'tx' + i,
      label: 'سجل قياس مميز ' + i, details: 'تفاصيل قياس' }), at);
  }
  raw.exec('COMMIT');
  raw.close();
  ({ call } = freshDb(dir));

  const state = call('getState').state;
  const derivation = bench(() => Logic.accountantJournal(state), 3);
  const journalCold = bench(() => call('getStatePage',
    { table: 'journal', page: 1, pageSize: 50,
      query: { search: 'مصروف قياس مميز' } }), 1);
  const journalWarm = bench(() => call('getStatePage',
    { table: 'journal', page: 1, pageSize: 50,
      query: { search: 'مصروف قياس مميز' } }), 5);
  const auditAdmin = bench(() => call('getStatePage',
    { table: 'auditLog', page: 1, pageSize: 50,
      query: { action: 'create', search: 'سجل قياس مميز' } }), 5);
  t.diagnostic('اشتقاق accountantJournal وحده من ' +
    derivation.out.length + ' قيد: ' + derivation.ms.toFixed(2) +
    'ms (أفضل 3)');
  t.diagnostic('صفحة قيود 50 باردة/دافئة: ' +
    journalCold.ms.toFixed(2) + '/' + journalWarm.ms.toFixed(2) +
    'ms، ' + journalWarm.bytes + ' بايت نقل');
  t.diagnostic('صفحة تدقيق مدير 50 من ' + auditAdmin.out.total +
    ': ' + auditAdmin.ms.toFixed(2) + 'ms، ' +
    auditAdmin.bytes + ' بايت');
  assert.equal(journalWarm.out.total, 10000);
  assert.equal(journalWarm.out.rows.length, 50);
  assert.deepEqual(journalWarm.out.totals,
    { debit: 1000000, credit: 1000000 });
  assert.equal(auditAdmin.out.total, 5000);
  assert.ok(journalWarm.bytes < derivation.bytes / 20);

  /* كاش لا يعيش بعد كتابة: قيد يدوي جديد يظهر فورًا */
  const saved = call('saveManualEntry', { item: {
    date: '2026-12-21', description: 'قيد كاش جديد مميز',
    lines: [{ code: '5020', debit: 77, credit: 0 },
      { code: '1010', debit: 0, credit: 77 }] } });
  assert.equal(saved.ok, true, saved.error);
  const afterWrite = call('getStatePage',
    { table: 'journal', page: 1, pageSize: 50,
      query: { search: 'قيد كاش جديد مميز' } });
  assert.equal(afterWrite.total, 1);
  assert.deepEqual(afterWrite.totals, { debit: 77, credit: 77 });

  /* مقيد محاسب: تدقيق كبير بصلاحياته، لا مدير */
  assert.equal(call('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' }).ok, true);
  const permissions = {};
  for (const sec of Logic.PERMISSION_SECTIONS) permissions[sec.id] = false;
  permissions.accountant = { view: true, create: false, edit: false,
    delete: false, export: false, import: false, print: false,
    approve: false };
  assert.equal(call('saveUser', { item: { id: 'emp-a',
    name: 'موظف محاسب', username: 'empa', active: true, permissions },
    password: 'emp12345' }).ok, true);
  assert.equal(call('logout').ok, true);
  assert.equal(call('login',
    { userId: 'emp-a', password: 'emp12345' }).ok, true);
  const auditRestricted = bench(() => call('getStatePage',
    { table: 'auditLog', page: 1, pageSize: 50,
      query: { action: 'create', search: 'سجل قياس مميز' } }), 5);
  t.diagnostic('صفحة تدقيق مقيد محاسب 50 من ' +
    auditRestricted.out.total + ': ' +
    auditRestricted.ms.toFixed(2) + 'ms، ' +
    auditRestricted.bytes + ' بايت');
  assert.equal(auditRestricted.out.total, 5000);
  assert.equal(auditRestricted.out.rows.length, 50);
  assert.ok(auditRestricted.bytes < 100000);
});
