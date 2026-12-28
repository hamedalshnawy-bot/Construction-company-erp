'use strict';
/* 26.2.2: اقتراحات مراجعة 26.2.1 — إبطال كاش صفحات الواجهة
 * برقم مراجعة حالة، منع تكرار دائم بعد إعادة التشغيل في ويندوز
 * والمتصفح، واختبار كلمة مرور موظف على SQLite الإنتاجية عبر
 * خادم الشبكة الحقيقي. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { DatabaseSync } = require('node:sqlite');
const Logic = require('../src/shared/logic');
const { createNetwork } = require('../src/main/network');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

function freshDb(existingDir) {
  const dir = existingDir ||
    fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v2622-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  const call = (action, data) => db.handle(action,
    Object.assign({}, data || {}, { sessionToken: token }));
  const ok = (action, data) => {
    const r = call(action, data);
    assert.equal(r.ok, true, action + ': ' + r.error);
    return r;
  };
  return { db, dir, call, ok };
}

function freshBrowser(sharedData) {
  const data = sharedData || {};
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    btoa, atob,
    Blob: class Blob { constructor(parts) { this.parts = parts; } },
    URL: Object.assign(function (u) { return new URL(u); }, {
      createObjectURL: () => 'blob:test', revokeObjectURL: () => {}
    }),
    crypto: require('crypto').webcrypto,
    localStorage: {
      getItem: k => (k in data ? data[k] : null),
      setItem: (k, v) => { data[k] = String(v); },
      removeItem: k => { delete data[k]; }
    },
    document: {
      createElement: () => ({ click() {}, remove() {}, style: {} }),
      body: { appendChild() {} }
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  for (const file of ['src/shared/logic.js', 'src/shared/data-transfer.js',
    'src/browser/browser-api.js'])
    vm.runInContext(read(file), sandbox, { filename: file });
  const call = (action, d) => sandbox.window.api.call(action, d || {});
  const ok = async (action, d) => {
    const r = await call(action, d);
    assert.equal(r.ok, true, action + ': ' + r.error);
    return r;
  };
  return { call, ok, data };
}

function voucherPayload(state, submissionId, description, amount) {
  const supplier = state.parties.find(p => p.kind === 'supplier');
  const project = state.projects[0];
  const account = state.accounts.find(a => a.currency === 'EGP') ||
    state.accounts[0];
  return {
    clientSubmissionId: submissionId,
    tx: {
      id: 'tx-' + submissionId, kind: 'payment', date: '2026-12-22',
      description, responsible: 'حامد', confirmOverdraft: true,
      lines: [{ accountId: account.id, method: 'كاش', amount }],
      allocations: [{ partyId: supplier.id, projectId: project.id,
        amount, category: 'شاي وقهوة', nature: 'direct' }]
    }
  };
}

test('26.2.2 كاش واجهة: مفتاح الصفحة مربوط بمراجعة الحالة والكتابة والمزامنة تبطلانه', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /let STATE_REVISION=0;/);
  assert.match(app, /function invalidateStatePageCache\(\)\{[\s\S]*?STATE_REVISION\+=1;[\s\S]*?STATE_PAGE_CACHE\.journal=null;[\s\S]*?STATE_PAGE_CACHE\.auditLog=null;/);
  assert.match(app,
    /return JSON\.stringify\(\[table,req\.page,req\.query,STATE_REVISION,localLen\]\);/);
  assert.match(app,
    /if\(r&&r\.state\)\{ S=r\.state; noteStateUpdated\(\); \}/);
  assert.match(app,
    /else if\(r&&r\.ok!==false&&!API_READ_ONLY_ACTIONS\.has\(action\)\)\s*noteStateUpdated\(\);/);
  assert.match(app, /network\.lastSyncAt/);
  assert.match(app, /if\(snapshotChanged\) noteStateUpdated\(\);/);

  /* محاكاة دالة المفتاح نفسها: نفس الصفحة والبحث وعدد الصفوف،
   * وتغيّر مراجعة الحالة وحده يصنع مفتاحًا جديدًا للجدولين. */
  const start = app.indexOf('function statePageKey(table,req)');
  const end = app.indexOf('/* يرجع كاش الجدول الحالي', start);
  const sandbox = {
    STATE_REVISION: 7,
    journal: () => [{}, {}],
    auditLog: () => [{}, {}, {}]
  };
  vm.createContext(sandbox);
  vm.runInContext(app.slice(start, end), sandbox);
  const req = { page: 1, query: { search: 'شاي' } };
  const journalBefore = sandbox.statePageKey('journal', req);
  const auditBefore = sandbox.statePageKey('auditLog', req);
  sandbox.STATE_REVISION = 8;
  assert.notEqual(sandbox.statePageKey('journal', req), journalBefore);
  assert.notEqual(sandbox.statePageKey('auditLog', req), auditBefore);
});

test('26.2.2 قيود/تدقيق: تعديل سند قائم بثبات عدد الصفوف يظهر فورًا في الصفحتين', () => {
  const h = freshDb();
  const initial = h.ok('getState').state;
  const payload = voucherPayload(initial, 'cache-edit-2622',
    'وصف قبل تعديل الكاش', 321);
  const saved = h.ok('saveVoucher', payload);
  const tx = saved.state.transactions.find(t => t.id === payload.tx.id);
  assert.ok(tx && tx.voucherNo);
  const txCount = saved.state.transactions.length;
  const journalCount = saved.state.journal.length;

  let page = h.ok('getStatePage', {
    table: 'journal', page: 1, pageSize: 50,
    query: { search: 'وصف قبل تعديل الكاش' }
  });
  assert.equal(page.total, 1);
  assert.equal(page.totals.debit, 321);

  const edited = h.ok('saveVoucher', {
    tx: Object.assign({}, tx, {
      description: 'وصف بعد تعديل الكاش', confirmOverdraft: true,
      lines: tx.lines.map(l => Object.assign({}, l, { amount: 654 })),
      allocations: tx.allocations.map(a =>
        Object.assign({}, a, { amount: 654 }))
    })
  });
  assert.equal(edited.state.transactions.length, txCount,
    'عدد السندات ثابت رغم التعديل');
  assert.equal(edited.state.journal.length, journalCount,
    'عدد القيود ثابت رغم التعديل');

  page = h.ok('getStatePage', {
    table: 'journal', page: 1, pageSize: 50,
    query: { search: 'وصف بعد تعديل الكاش' }
  });
  assert.equal(page.total, 1, 'صفحة القيود ترى الوصف المعدّل');
  assert.equal(page.totals.debit, 654);
  assert.equal(page.totals.credit, 654);

  const audit = h.ok('getStatePage', {
    table: 'auditLog', page: 1, pageSize: 50,
    query: { search: tx.voucherNo }
  });
  assert.ok(audit.total >= 2, 'إنشاء وتعديل السند في التدقيق');
  assert.ok(audit.rows.some(r =>
    String(r.label || '').includes('تعديل') ||
    String(r.details || '').includes('وصف بعد تعديل الكاش') ||
    String(r.entityId || '') === tx.id));
});

test('26.2.2 ويندوز: منع تكرار سند دائم بعد إعادة تشغيل البرنامج', () => {
  const first = freshDb();
  const payload = voucherPayload(first.ok('getState').state,
    'durable-voucher-2622', 'سند منع تكرار دائم', 777);
  const saved = first.ok('saveVoucher', payload);
  const tx = saved.state.transactions.find(t => t.id === payload.tx.id);
  const counts = {
    tx: saved.state.transactions.length,
    journal: saved.state.journal.length,
    audit: saved.state.auditLog.length
  };

  /* إعادة تحميل وحدة db وinit على نفس المجلد = إعادة تشغيل. */
  const second = freshDb(first.dir);
  const replay = second.ok('saveVoucher', payload);
  assert.equal(replay.duplicateSubmission, true);
  assert.equal(replay.voucherNo, tx.voucherNo);
  assert.equal(replay.state.transactions.length, counts.tx);
  assert.equal(replay.state.journal.length, counts.journal);
  assert.equal(replay.state.auditLog.length, counts.audit,
    'لا قيد ولا تدقيق ثانٍ بعد إعادة التشغيل');

  const conflictPayload = JSON.parse(JSON.stringify(payload));
  conflictPayload.tx.description = 'حمولة مختلفة بنفس المعرف';
  conflictPayload.tx.lines[0].amount = 778;
  conflictPayload.tx.allocations[0].amount = 778;
  const conflict = second.call('saveVoucher', conflictPayload);
  assert.equal(conflict.ok, false);
  assert.match(conflict.error, /بيانات مختلفة/);
  assert.equal(second.ok('getState').state.transactions.length, counts.tx);

  const sqlite = new DatabaseSync(
    path.join(first.dir, 'construction-erp.db'), { readOnly: true });
  const row = sqlite.prepare(
    'SELECT fingerprint, result FROM completed_submissions WHERE submission_id = ?')
    .get('durable-voucher-2622');
  sqlite.close();
  assert.ok(row, 'سجل منع التكرار موجود في SQLite');
  assert.match(row.fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(JSON.parse(row.result).voucherNo, tx.voucherNo);
  assert.equal(JSON.parse(row.result).state, undefined,
    'النتيجة الدائمة بلا حالة كاملة متقادمة');
});

test('26.2.2 متصفح: منع تكرار سند دائم بعد إعادة فتح الصفحة وبصمة مجزأة', async () => {
  const first = freshBrowser();
  const payload = voucherPayload((await first.ok('getState')).state,
    'durable-browser-2622', 'سند متصفح دائم', 888);
  const saved = await first.ok('saveVoucher', payload);
  const tx = saved.state.transactions.find(t => t.id === payload.tx.id);
  const counts = {
    tx: saved.state.transactions.length,
    journal: saved.state.journal.length,
    audit: saved.state.auditLog.length
  };
  const raw = JSON.parse(first.data['construction-erp-v1']);
  const records = Object.values(raw.completedSubmissions || {});
  assert.equal(records.length, 1);
  assert.match(records[0].fingerprint, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(records).includes('سند متصفح دائم'),
    'البصمة والنتيجة لا تحملان حمولة السند صريحة');

  const second = freshBrowser(first.data);
  const replay = await second.ok('saveVoucher', payload);
  assert.equal(replay.duplicateSubmission, true);
  assert.equal(replay.voucherNo, tx.voucherNo);
  assert.equal(replay.state.transactions.length, counts.tx);
  assert.equal(replay.state.journal.length, counts.journal);
  assert.equal(replay.state.auditLog.length, counts.audit);

  const conflictPayload = JSON.parse(JSON.stringify(payload));
  conflictPayload.tx.description = 'مختلف بنفس معرف المتصفح';
  const conflict = await second.call('saveVoucher', conflictPayload);
  assert.equal(conflict.ok, false);
  assert.match(conflict.error, /بيانات مختلفة/);
});

const TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
  'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
  'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
  'attachments', 'auditLog', 'openingEntries', 'chartAccounts',
  'manualEntries', 'materials', 'stockMoves', 'purchaseRequests',
  'quotations', 'purchaseOrders', 'goodsReceipts'];

function baseState() {
  const s = {
    settings: { companyName: 'شركة اختبار كلمة المرور',
      taxRates: { vat: 14, schedule: 8, withholding: 1 },
      idleLockMinutes: 0, dataSchemaVersion: 26,
      paidBaselineRepairV2604: true },
    journal: []
  };
  TABLES.forEach(t => { s[t] = []; });
  s.accounts = [{ id: 'cash', name: 'الخزينة', type: 'cash',
    openingBalance: 500000, active: true }];
  s.parties = [{ id: 'supplier', kind: 'supplier', name: 'مورد',
    code: 'SUP-0001' }];
  s.projects = [{ id: 'p1', name: 'برج كلمة المرور', code: 'P-1001',
    status: 'active', contractValue: 1000000 }];
  return s;
}

const stubDb = new Proxy({ currentLocalUser: () => null },
  { get: (t, prop) => {
    if (prop in t) return t[prop];
    throw new Error('عميل الموظف لا يستخدم قاعدة محلية: ' + String(prop));
  } });

async function makeProductionPasswordWorld(t, hooks) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-pw-prod-'));
  const mainDir = path.join(rootDir, 'main');
  const clientDir = path.join(rootDir, 'client');
  const h = freshDb(mainDir);
  const exported = JSON.parse(h.ok('exportBackup').json);
  exported.state = baseState();
  h.ok('importBackup', { json: JSON.stringify(exported) });
  const permissions = Object.fromEntries(
    Logic.PERMISSION_SECTIONS.map(sec => [sec.id,
      { view: true, create: true, edit: true, delete: true,
        export: true, import: true, print: true, approve: true }]));
  const userResult = h.ok('saveUser', {
    item: { name: 'سارة الموظفة', username: 'sara', permissions },
    password: 'sara123'
  });
  const employee = userResult.state.settings.users
    .find(u => u.username === 'sara');
  assert.ok(employee && employee.id);

  const instances = [];
  const track = net => { instances.push(net); return net; };
  let main = track(createNetwork({ db: h.db, userDataDir: mainDir,
    appVersion: Logic.APP_VERSION, port: 0, discoveryPort: 0,
    monitorMs: 60000, log: () => {} }));
  const client = track(createNetwork({ db: stubDb,
    userDataDir: clientDir, appVersion: Logic.APP_VERSION,
    port: 0, discoveryPort: 0, monitorMs: 60000, log: () => {},
    passwordChangeHooks: hooks }));
  await main.init();
  await client.init();
  t.after(async () => {
    for (const net of instances) await net.shutdown().catch(() => {});
    fs.rmSync(rootDir, { recursive: true, force: true });
  });
  let r = await main.localAction('networkSetMode',
    { mode: 'main', deviceName: 'جهاز المدير' }, { isAdmin: true });
  assert.equal(r.ok, true, r.error);
  const port = main.status({ isAdmin: true }).port;
  const code = await main.localAction('networkPairingCode', {},
    { isAdmin: true });
  r = await client.localAction('networkPair', {
    host: '127.0.0.1', port, code: code.code,
    username: 'sara', password: 'sara123', deviceName: 'جهاز سارة'
  }, {});
  assert.equal(r.ok, true, r.error);

  const world = { rootDir, mainDir, clientDir, h, db: h.db,
    employee, main, client, port, track,
    async queueOffline(amount, description) {
      await world.main.shutdown();
      await client.intercept('logout', {});
      const offline = await client.intercept('login',
        { userId: employee.id, password: 'sara123' });
      assert.equal(offline.ok, true, offline.error);
      const queued = await client.intercept('saveVoucher', { tx: {
        kind: 'payment', date: '2026-12-22', description,
        category: 'شاي وقهوة', confirmOverdraft: true,
        lines: [{ accountId: 'cash', method: 'كاش', amount }],
        allocations: [{ partyId: 'supplier', projectId: 'p1',
          category: 'شاي وقهوة', nature: 'direct', amount }]
      } });
      assert.equal(queued.queued, true, queued.error);
      const restarted = track(createNetwork({ db: h.db,
        userDataDir: mainDir, appVersion: Logic.APP_VERSION,
        port, discoveryPort: 0, monitorMs: 60000, log: () => {} }));
      await restarted.init();
      world.main = restarted;
      return queued;
    },
    storedPasswordHash() {
      const sqlite = new DatabaseSync(
        path.join(mainDir, 'construction-erp.db'), { readOnly: true });
      const row = sqlite.prepare(
        "SELECT value FROM settings WHERE key = 'appUsers'").get();
      sqlite.close();
      const users = JSON.parse(row.value);
      return users.find(u => u.id === employee.id).passwordHash;
    }
  };
  return world;
}

test('26.2.2 كلمة مرور إنتاجية: SQLite حقيقية عبر الشبكة وصادر ولقطة بالجديدة', async (t) => {
  const w = await makeProductionPasswordWorld(t);
  await w.queueOffline(1500, 'شاي وقهوة قبل تغيير كلمة المرور');
  assert.equal(w.client.status({}).outboxPending, 1);
  const hashBefore = w.storedPasswordHash();
  assert.match(hashBefore, /^[^:]+:[0-9a-f]+$/i,
    'كلمة المرور مخزنة hash لا نصًا صريحًا');
  assert.ok(!hashBefore.includes('sara123'));

  const changed = await w.client.localAction(
    'networkChangeAccountPassword',
    { currentPassword: 'sara123', newPassword: 'sara456' }, {});
  assert.equal(changed.ok, true, changed.error);
  assert.equal(changed.centralChanged, true);
  assert.equal(changed.localReencrypted, true);
  const hashAfter = w.storedPasswordHash();
  assert.notEqual(hashAfter, hashBefore);
  assert.ok(!hashAfter.includes('sara456'));
  assert.equal(w.db.verifyLogin(w.employee.id, 'sara123').ok, false);
  assert.equal(w.db.verifyLogin(w.employee.id, 'sara456').ok, true);
  assert.ok(w.h.ok('getState').state.auditLog.some(a =>
    a.actor === 'سارة الموظفة' &&
    String(a.label || '').includes('غيّر كلمة مرور حسابه')),
    'تدقيق تغيير كلمة المرور في القاعدة الحقيقية');

  await w.client.intercept('logout', {});
  const oldLogin = await w.client.intercept('login',
    { userId: w.employee.id, password: 'sara123' });
  assert.equal(oldLogin.ok, false);
  const newLogin = await w.client.intercept('login',
    { userId: w.employee.id, password: 'sara456' });
  assert.equal(newLogin.ok, true, newLogin.error);
  const state = w.h.ok('getState').state;
  const merged = state.transactions.filter(x =>
    x.description === 'شاي وقهوة قبل تغيير كلمة المرور');
  assert.equal(merged.length, 1, 'الصادر اندمج مرة واحدة');
  assert.ok(merged[0].voucherNo);
  const entry = state.journal.find(e => e.txId === merged[0].id);
  assert.ok(entry && Logic.journalBalanced(entry),
    'قيد السند المدمج متوازن ومربوط به');

  await w.main.shutdown();
  await w.client.intercept('logout', {});
  const offlineNew = await w.client.intercept('login',
    { userId: w.employee.id, password: 'sara456' });
  assert.equal(offlineNew.ok, true, offlineNew.error);
  assert.equal(offlineNew.offline, true,
    'الصادر واللقطة والمحقق يفتحون بالجديدة أوفلاين');
});

test('26.2.2 كلمة مرور إنتاجية: فشل جزئي يرجع hash للقديمة والصادر يندمج', async (t) => {
  let failOnce = true;
  const w = await makeProductionPasswordWorld(t, {
    afterServerChange() {
      if (failOnce) { failOnce = false; throw new Error('حقن فشل إنتاجي'); }
    }
  });
  await w.queueOffline(2500, 'مصروف قبل فشل تغيير كلمة المرور');
  const hashBefore = w.storedPasswordHash();
  const changed = await w.client.localAction(
    'networkChangeAccountPassword',
    { currentPassword: 'sara123', newPassword: 'sara456' }, {});
  assert.equal(changed.ok, false);
  assert.equal(changed.centralChanged, false);
  assert.equal(changed.rolledBack, true);
  assert.notEqual(w.storedPasswordHash(), hashBefore,
    'الرجوع يعيد تعيين hash للقديمة بملح جديد');
  assert.equal(w.db.verifyLogin(w.employee.id, 'sara123').ok, true);
  assert.equal(w.db.verifyLogin(w.employee.id, 'sara456').ok, false);
  assert.equal(w.client.status({}).outboxPending, 1);

  await w.client.intercept('logout', {});
  const login = await w.client.intercept('login',
    { userId: w.employee.id, password: 'sara123' });
  assert.equal(login.ok, true, login.error);
  const state = w.h.ok('getState').state;
  assert.equal(state.transactions.filter(x =>
    x.description === 'مصروف قبل فشل تغيير كلمة المرور').length, 1);
  assert.equal(w.client.status({}).outboxPending, 0);
});

test('26.2.2 إصدار وتوثيق وبطاقة تواصل وaudit بلا force', () => {
  assert.equal(Logic.APP_VERSION, '26.2.4');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.version, '26.2.4');
  assert.equal(lock.version, '26.2.4');
  assert.equal(lock.packages[''].version, '26.2.4');
  assert.ok(read('CHANGELOG-v26.2.2.md').includes('منع تكرار دائم'));
  assert.ok(read('README_AR.txt').includes('جديد 26.2.2'));
  assert.equal(pkg.overrides.plist, '5.2.2');
  assert.equal(lock.packages['node_modules/plist'].version, '5.2.2');
  assert.ok(read('src/renderer/app.js').includes('01113210087'));
  assert.ok(read('src/renderer/app.js').includes('أحمد المنزلاوي'));
});
