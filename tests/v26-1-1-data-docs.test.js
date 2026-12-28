'use strict';
/*
 * 26.1.1 — طبقة البيانات والتوثيق:
 * - م9: ترويسة db.js على الإصدار الحالي، باسوردات المتصفح
 *   PBKDF2 في README، وأقسام README التاريخية موسومة بوضوح.
 * - م2: getStatePage نقل جزئي حقيقي (صفحة جدول واحد) بنفس
 *   صفوف وفلترة getState للمستخدم نفسه، وgetState الافتراضية
 *   لم تتغير. قياس حجم/زمن قبل/بعد في اختبار القياس تحت.
 * - م8: لا تقسيم logic.js لملف جديد بلا مواضع تحميله الثلاثة؛
 *   البديل فهرس أقسام في الترويسة (يُتحقق من وجوده وسببه).
 * - ن1: changePasswords لا يغيّر باسورد موظف شبكة، وحدّ معرفة
 *   طبقة البيانات بالجلسات/الصادر موثق لا مخترع.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Logic = require('../src/shared/logic');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

function freshDb(dir) {
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) =>
    db.handle(action, Object.assign({}, data || {}, { sessionToken: token }));
  return { db, call, token };
}
function tmpDir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'erp-2611-' + tag + '-'));
}

test('26.1.1 إصدار logic وتوثيق م9: ترويسة db وPBKDF2 وأقسام تاريخية', () => {
  assert.strictEqual(Logic.APP_VERSION, '26.2.4');
  const dbSrc = read('src/main/db.js');
  assert.match(dbSrc, /db\.js — Construction ERP 26\.2\.4/);
  assert.doesNotMatch(dbSrc, /db\.js — Construction ERP 26\.0\.6/);
  const readme = read('README_AR.txt');
  assert.match(readme, /جديد 26\.1\.1/);
  assert.match(readme, /أقسام تاريخية — سجل الإصدارات السابقة/);
  assert.match(readme, /أقسام تاريخية أقدم — تحديثات v7 حتى 26\.0\.1/);
  /* الموضع القديم الخاطئ اختفى، والصحيح موجود في القسم التشغيلي */
  assert.doesNotMatch(readme, /في نسخة المتصفح SHA-256\./);
  assert.match(readme,
    /في نسخة المتصفح PBKDF2-SHA256\s+‏210,000 تكرار/);
  assert.match(readme, /Construction ERP Setup 26\.2\.4\.exe/);
  /* التاريخي لم يُحذف: سجل 26.1.0 و26.0.6 وv8 ما زال موجودًا */
  assert.match(readme, /جديد 26\.1\.0 — شبكة ومزامنة/);
  assert.match(readme, /جديد 26\.0\.6 — إصلاح كل بنود تقرير مراجعة 26\.0\.5/);
  assert.match(readme, /تحديث v8 \(إصدار 8\.0\.0\)/);
});

test('26.1.1 م8: فهرس أقسام logic وسبب عدم التقسيم موثقان', () => {
  const src = read('src/shared/logic.js');
  assert.match(src, /فهرس الأقسام/);
  assert.match(src, /لماذا لا يُقسَّم هذا الملف الآن/);
  assert.match(src, /scripts\/build-single\.js/);
  assert.match(src, /src\/renderer\/index\.html/);
  /* عناوين أقسام حقيقية ما زالت قابلة للبحث كما يقول الفهرس */
  for (const marker of ['مدفوع المستخلص من مصدر واحد',
      'القيود المحاسبية التلقائية', 'مستخدمون وصلاحيات',
      'فلترة الحالة حسب صلاحيات المستخدم'])
    assert.ok(src.includes(marker), marker);
});

test('26.1.1 pageMeta نفس قواعد paginateRows بالضبط', () => {
  for (const total of [0, 1, 9, 10, 50, 51, 200, 10006])
    for (const page of [undefined, 0, 1, 2, 3, 999, 'x'])
      for (const size of [undefined, 0, 5, 10, 50, 200, 9999]) {
        const rows = Array.from({ length: total }, (_, i) => i);
        const paged = Logic.paginateRows(rows, page, size);
        const meta = Logic.pageMeta(total, page, size);
        const { rows: slice, ...pagedMeta } = paged;
        assert.deepStrictEqual(meta, pagedMeta,
          `total=${total} page=${page} size=${size}`);
        assert.strictEqual(slice.length,
          total ? meta.to - meta.from + 1 : 0);
        if (total) assert.strictEqual(slice[0], meta.from - 1);
      }
  assert.ok(Logic.STATE_PAGE_TABLES.includes('transactions'));
  assert.ok(Logic.STATE_PAGE_TABLES.includes('journal'));
  assert.ok(!Logic.STATE_PAGE_TABLES.includes('settings'));
  assert.ok(!Logic.STATE_PAGE_TABLES.includes('sync_items'));
  assert.strictEqual(Logic.actionPermissions('getStatePage', {}), null);
});

test('26.1.1 getStatePage للمدير: شريحة getState نفسها لكل جدول', () => {
  const { call } = freshDb(tmpDir('admin'));
  const full = call('getState').state;
  assert.strictEqual(full.settings.appVersion, '26.2.4');
  for (const table of Logic.STATE_PAGE_TABLES) {
    const r = call('getStatePage', { table, page: 1, pageSize: 10 });
    assert.strictEqual(r.ok, true, table + ': ' + r.error);
    const expected = Logic.paginateRows(full[table], 1, 10);
    assert.deepStrictEqual(r.rows, expected.rows, table);
    assert.strictEqual(r.total, expected.total, table);
    assert.strictEqual(r.pages, expected.pages, table);
  }
  /* حصر الصفحة والحجم كما في paginateRows */
  const clamped = call('getStatePage',
    { table: 'transactions', page: 999, pageSize: 9999 });
  assert.strictEqual(clamped.pageSize, 200);
  assert.strictEqual(clamped.page, clamped.pages);
  const tiny = call('getStatePage',
    { table: 'transactions', page: 0, pageSize: 1 });
  assert.strictEqual(tiny.page, 1);
  assert.strictEqual(tiny.pageSize, 10);
  /* جدول غير معروف/غير قابل للترقيم خطأ صريح، لا حالة كاملة */
  for (const table of ['settings', 'sync_items', 'sync_id_map', '', 'x'])
    assert.strictEqual(call('getStatePage', { table }).ok, false, table);
});

test('26.1.1 getStatePage بلا توكن جلسة مرفوض كأي أكشن غير عام', () => {
  const { db } = freshDb(tmpDir('token'));
  const r = db.handle('getStatePage', { table: 'transactions' });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /جلسة غير موثقة/);
});

test('26.1.1 getStatePage قبل الدخول فارغ وللمقيد بفلترة getState نفسها', () => {
  const { call } = freshDb(tmpDir('restricted'));
  assert.strictEqual(call('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' }).ok, true);
  const permissions = {};
  for (const sec of Logic.PERMISSION_SECTIONS) permissions[sec.id] = false;
  permissions.vouchers = { view: true, create: false, edit: false,
    delete: false, export: false, import: false, print: false,
    approve: false };
  let r = call('saveUser', {
    item: { id: 'emp-1', name: 'موظف سندات', username: 'emp1',
      active: true, permissions },
    password: 'emp12345'
  });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(call('logout').ok, true);
  /* قبل الدخول: صفحة فارغة بلا تسريب، كما جداول getState فارغة */
  r = call('getStatePage', { table: 'transactions', page: 1, pageSize: 50 });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.rows, []);
  assert.strictEqual(r.total, 0);
  r = call('login', { userId: 'emp-1', password: 'emp12345' });
  assert.strictEqual(r.ok, true, r.error);
  const full = call('getState').state;
  for (const table of Logic.STATE_PAGE_TABLES) {
    const page = call('getStatePage', { table, page: 1, pageSize: 200 });
    assert.strictEqual(page.ok, true, table);
    assert.deepStrictEqual(page.rows,
      Logic.paginateRows(full[table], 1, 200).rows, table);
    assert.strictEqual(page.total, full[table].length, table);
  }
  /* أقسام ممنوعة صراحة: قيود وتدقيق وحسابات لا تخرج */
  assert.strictEqual(call('getStatePage', { table: 'journal' }).total, 0);
  assert.strictEqual(call('getStatePage', { table: 'auditLog' }).total, 0);
  assert.strictEqual(call('getStatePage', { table: 'accounts' }).total, 0);
  /* سندات صاحب الشركة لا تخرج بصلاحية السندات وحدها */
  const txPage = call('getStatePage',
    { table: 'transactions', page: 1, pageSize: 200 });
  assert.ok(txPage.rows.every(t =>
    t.kind !== 'owner_in' && t.kind !== 'owner_out'));
});

test('26.1.1 ن1: تغيير باسورد المدير لا يغيّر باسورد موظف الشبكة', () => {
  const { db, call } = freshDb(tmpDir('n1'));
  assert.strictEqual(call('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' }).ok, true);
  let r = call('saveUser', {
    item: { id: 'emp-9', name: 'موظف شبكة', username: 'emp9',
      active: true, permissions: Logic.defaultUserPermissions() },
    password: 'emp12345'
  });
  assert.strictEqual(r.ok, true, r.error);
  r = call('changePasswords',
    { currentOpen: 'admin123', newOpen: 'admin456' });
  assert.strictEqual(r.ok, true, r.error);
  /* باسورد الموظف كما هو: دخول الشبكة verifyLogin بنفس الباسورد */
  assert.strictEqual(db.verifyLogin('emp-9', 'emp12345').ok, true);
  assert.strictEqual(call('logout').ok, true);
  assert.strictEqual(call('login',
    { userId: 'admin', password: 'admin123' }).ok, false);
  assert.strictEqual(call('login',
    { userId: 'admin', password: 'admin456' }).ok, true);
  /* الحد موثق في الكود وREADME، لا تحذير مخترع بلا مصدر */
  assert.match(read('src/main/db.js'), /حدّ شبكي موثق \(26\.1\.1، ن1\)/);
  assert.match(read('README_AR.txt'), /حدّ باسوردات وشبكة موثق صراحة/);
});

test('26.1.1 قياس م2: صفحة 50 من آلاف الصفوف أصغر وأسرع بمراحل', (t) => {
  const dir = tmpDir('measure');
  freshDb(dir);
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(path.join(dir, 'construction-erp.db'));
  raw.exec('BEGIN');
  const insTx = raw.prepare(
    'INSERT INTO transactions(id,data,updated_at) VALUES(?,?,?)');
  for (let i = 0; i < 3000; i++)
    insTx.run('mtx' + i, JSON.stringify({
      id: 'mtx' + i, voucherNo: 'صرف-' + String(i).padStart(5, '0'),
      kind: 'payment', date: '2026-01-15',
      description: 'مصروف موقع رقم ' + i, responsible: 'أمين الخزينة',
      lines: [{ accountId: 'cash', method: 'cash', amount: 1000 + i }],
      allocations: [{ partyId: 'p1', projectId: 'pr1',
        category: 'مواد', amount: 1000 + i }]
    }), '2026-01-15');
  const insJ = raw.prepare(
    'INSERT INTO journal(id,date,voucher_no,tx_id,data) VALUES(?,?,?,?,?)');
  for (let i = 0; i < 3000; i++)
    insJ.run('mj' + i, '2026-01-15', 'صرف-' + String(i).padStart(5, '0'),
      'mtx' + i, JSON.stringify({
        id: 'mj' + i, date: '2026-01-15',
        voucherNo: 'صرف-' + String(i).padStart(5, '0'), txId: 'mtx' + i,
        description: 'قيد مصروف ' + i,
        lines: [{ account: '5100', debit: 1000 + i, credit: 0 },
          { account: '1100', debit: 0, credit: 1000 + i }]
      }));
  const insAtt = raw.prepare(
    'INSERT INTO attachments(id,data,updated_at) VALUES(?,?,?)');
  insAtt.run('att-1', JSON.stringify({
    id: 'att-1', entityType: 'project', entityId: 'pr1',
    name: 'فاتورة.pdf', mime: 'application/pdf', size: 1234,
    dataBase64: 'QUJD'.repeat(5000)
  }), '2026-01-15');
  raw.exec('COMMIT');
  raw.close();

  const { call } = freshDb(dir);
  const bench = (fn) => {
    let best = Infinity, out;
    for (let i = 0; i < 5; i++) {
      const t0 = process.hrtime.bigint();
      out = fn();
      best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6);
    }
    return { out, ms: best,
      bytes: Buffer.byteLength(JSON.stringify(out), 'utf8') };
  };
  const full = bench(() => call('getState'));
  const page = bench(() => call('getStatePage',
    { table: 'transactions', page: 2, pageSize: 50 }));
  const journalPage = bench(() => call('getStatePage',
    { table: 'journal', page: 1, pageSize: 50 }));
  t.diagnostic('getState كاملة: ' + full.bytes + ' بايت، ' +
    full.ms.toFixed(2) + 'ms (أفضل 5)');
  t.diagnostic('getStatePage سندات ص2/50: ' + page.bytes + ' بايت، ' +
    page.ms.toFixed(2) + 'ms');
  t.diagnostic('getStatePage قيود ص1/50: ' + journalPage.bytes +
    ' بايت، ' + journalPage.ms.toFixed(2) + 'ms');
  assert.strictEqual(page.out.ok, true);
  assert.strictEqual(page.out.rows.length, 50);
  assert.strictEqual(page.out.total,
    full.out.state.transactions.length);
  assert.deepStrictEqual(page.out.rows,
    Logic.paginateRows(full.out.state.transactions, 2, 50).rows);
  assert.deepStrictEqual(journalPage.out.rows,
    Logic.paginateRows(full.out.state.journal, 1, 50).rows);
  assert.ok(page.bytes < full.bytes / 20,
    'الصفحة أصغر من الحالة الكاملة بأكثر من 20 مرة');
  assert.ok(page.ms < full.ms, 'الصفحة أسرع من تحميل الحالة كاملة');
  /* المرفق بلا dataBase64 في الصفحة كما في getState */
  const att = call('getStatePage', { table: 'attachments', pageSize: 50 });
  assert.strictEqual(att.ok, true);
  assert.ok(att.rows.every(a => a.dataBase64 === undefined));
  assert.ok(full.out.state.attachments
    .every(a => a.dataBase64 === undefined));
});
