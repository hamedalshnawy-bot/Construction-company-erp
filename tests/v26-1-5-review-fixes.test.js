'use strict';
/* 26.1.5: قبول المدير للعملية المكررة من صادر موظف، ونسخ مجدولة
 * لا تقف للأبد عند غياب باسورد الفتح أصلًا. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Logic = require('../src/shared/logic');
const { createNetwork } = require('../src/main/network');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const VERSION = '26.2.4';
const TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
  'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
  'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
  'attachments', 'auditLog', 'openingEntries', 'chartAccounts',
  'manualEntries', 'materials', 'stockMoves', 'purchaseRequests',
  'quotations', 'purchaseOrders', 'goodsReceipts'];

function allPermissions() {
  return Object.fromEntries(Logic.PERMISSION_SECTIONS.map(sec =>
    [sec.id, { view: true, create: true, edit: true, delete: true,
      export: true, import: true, print: true, approve: true }]));
}
function baseState() {
  const s = { settings: { companyName: 'شركة اختبار 26.1.5',
    taxRates: { vat: 14, schedule: 8, withholding: 1 },
    idleLockMinutes: 0, dataSchemaVersion: 26,
    paidBaselineRepairV2604: true }, journal: [] };
  TABLES.forEach(t => { s[t] = []; });
  s.accounts = [{ id: 'cash', name: 'الخزينة', type: 'cash',
    openingBalance: 500000, active: true }];
  s.parties = [
    { id: 'client', kind: 'client', name: 'عميل', code: 'CLI-0001' },
    { id: 'supplier', kind: 'supplier', name: 'مورد أصلي', code: 'SUP-0001' }
  ];
  s.projects = [{ id: 'p1', name: 'برج الاختبار', code: 'P-1001',
    clientId: 'client', status: 'active', contractValue: 1000000 }];
  return s;
}
const stubDb = new Proxy({ currentLocalUser: () => null },
  { get: (t, prop) => {
    if (prop in t) return t[prop];
    throw new Error('عميل الموظف لا يستخدم قاعدة محلية: ' + String(prop));
  } });

test('26.1.5 شبكة حقيقية: قبول المدير يدمج موردًا وسندًا وفاتورة مكررة مرة، بلا تجاوز بصمة/صلاحية/فترة', async t => {
  const mainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-2615-main-'));
  const clientDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-2615-client-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(mainDir);
  const token = db.getSessionToken();
  const call = (action, data) => db.handle(action,
    Object.assign({}, data || {}, { sessionToken: token }));
  const ok = (action, data) => {
    const r = call(action, data);
    assert.equal(r.ok, true, action + ': ' + r.error);
    return r;
  };
  const exported = JSON.parse(ok('exportBackup').json);
  exported.state = baseState();
  ok('importBackup', { json: JSON.stringify(exported) });
  const employee = { name: 'موظف المزامنة', username: 'sync1',
    password: 'pass-sync1' };
  let r = ok('saveUser', { item: { name: employee.name,
    username: employee.username, permissions: allPermissions() },
    password: employee.password });
  employee.id = r.state.settings.users
    .find(u => u.username === employee.username).id;

  const mainNet = createNetwork({ db, userDataDir: mainDir,
    appVersion: VERSION, port: 48195, discoveryPort: 0, monitorMs: 60000,
    log: () => {} });
  const client = createNetwork({ db: stubDb, userDataDir: clientDir,
    appVersion: VERSION, port: 0, discoveryPort: 0, monitorMs: 60000,
    log: () => {} });
  await mainNet.init(); await client.init();
  t.after(async () => {
    await client.shutdown().catch(() => {});
    await mainNet.shutdown().catch(() => {});
    fs.rmSync(mainDir, { recursive: true, force: true });
    fs.rmSync(clientDir, { recursive: true, force: true });
  });
  r = await mainNet.localAction('networkSetMode', { mode: 'main' },
    { isAdmin: true, userId: 'admin' });
  assert.equal(r.ok, true, r.error);
  const port = mainNet.status({ isAdmin: true }).port;
  const code = await mainNet.localAction('networkPairingCode', {},
    { isAdmin: true, userId: 'admin' });
  r = await client.localAction('networkPair', { host: '127.0.0.1', port,
    code: code.code, username: employee.username,
    password: employee.password, deviceName: 'جهاز الموظف' }, {});
  assert.equal(r.ok, true, r.error);
  r = await client.intercept('login',
    { userId: employee.id, password: employee.password });
  assert.equal(r.ok, true, r.error);

  const voucher = { kind: 'payment', date: '2026-12-21',
    description: 'شاي وقهوة مكررة', responsible: 'الموظف',
    category: 'ضيافة', confirmOverdraft: true,
    lines: [{ accountId: 'cash', method: 'كاش', amount: 250 }],
    allocations: [{ partyId: 'supplier', projectId: 'p1', amount: 250,
      category: 'ضيافة', nature: 'direct' }] };
  const closedVoucher = Object.assign({}, voucher, {
    date: '2026-11-15', description: 'مصروف مكرر فترة مقفلة',
    lines: [{ accountId: 'cash', method: 'كاش', amount: 700 }],
    allocations: [{ partyId: 'supplier', projectId: 'p1', amount: 700,
      category: 'نقل', nature: 'direct' }] });
  const invoice = { kind: 'supplier_invoice', partyId: 'supplier',
    projectId: 'p1', number: 'INV-2615', date: '2026-12-20',
    dueDate: '2026-12-30', gross: 10000, retention: 0,
    taxWithheld: 100, vat: 0, net: 9900, status: 'approved',
    description: 'فاتورة مكررة من موظف' };

  async function goOfflineAndQueue(items) {
    await mainNet.localAction('networkSetMode', { mode: 'single' },
      { isAdmin: true, userId: 'admin' });
    await client.intercept('logout', {});
    const login = await client.intercept('login',
      { userId: employee.id, password: employee.password });
    assert.equal(login.ok, true, login.error);
    for (const [action, data] of items) {
      const queued = await client.intercept(action, data);
      assert.equal(queued.queued, true, action + ': ' + queued.error);
    }
  }
  async function restartAndSync() {
    const set = await mainNet.localAction('networkSetMode',
      { mode: 'main' }, { isAdmin: true, userId: 'admin' });
    assert.equal(set.ok, true, set.error);
    const sync = await client.localAction('networkSyncNow', {}, {});
    assert.equal(sync.ok, true, sync.error);
    return sync;
  }
  const conflicts = () => mainNet.status({ isAdmin: true }).conflicts;
  const conflictFor = (action, text) => conflicts().find(c =>
    c.action === action && JSON.stringify(c.payload).includes(text));
  const resolve = (key, decision, note) => mainNet.localAction(
    'networkConflictResolve', { key, decision, note },
    { isAdmin: true, userId: 'admin' });

  await goOfflineAndQueue([
    ['saveParty', { item: { name: 'مورد مكرر قبول', kind: 'supplier',
      openingBalance: 0 } }],
    ['saveVoucher', { tx: voucher }],
    ['saveBilling', { item: invoice }],
    ['saveParty', { item: { name: 'مورد مكرر رفض', kind: 'supplier',
      openingBalance: 0 } }],
    ['saveVoucher', { tx: closedVoucher }]
  ]);
  /* نفس العمليات اتسجلت على الرئيسي أثناء غياب الموظف. */
  ok('saveParty', { item: { name: 'مورد مكرر قبول', kind: 'supplier',
    openingBalance: 0 } });
  ok('saveVoucher', { tx: voucher });
  ok('saveBilling', { item: invoice });
  ok('saveParty', { item: { name: 'مورد مكرر رفض', kind: 'supplier',
    openingBalance: 0 } });
  ok('saveVoucher', { tx: closedVoucher });
  ok('closePeriod', { date: '2026-11-30' });

  let sync = await restartAndSync();
  assert.equal(sync.conflicts, 5);
  assert.equal(conflicts().length, 5);
  let state = db.getState();
  assert.equal(state.parties.filter(p => p.name === 'مورد مكرر قبول').length, 1);
  assert.equal(state.transactions
    .filter(x => x.description === voucher.description).length, 1);
  assert.equal(state.billings.filter(b => b.number === 'INV-2615').length, 1);

  for (const [action, text] of [
    ['saveParty', 'مورد مكرر قبول'],
    ['saveVoucher', voucher.description],
    ['saveBilling', 'INV-2615']
  ]) {
    const conflict = conflictFor(action, text);
    assert.ok(conflict, action + ' في مراجعة المدير');
    assert.match(conflict.reason, /اتسجل قبل كده|بنفس الاسم|بنفس الرقم/);
    const accepted = await resolve(conflict.key, 'accept');
    assert.equal(accepted.ok, true, action + ': ' + accepted.error);
    assert.equal(db.syncGet(conflict.key).status, 'merged');
    assert.equal(db.syncGet(conflict.key).resolvedBy, 'admin');
  }
  state = db.getState();
  assert.equal(state.parties.filter(p => p.name === 'مورد مكرر قبول').length, 2,
    'قبول المورد دمجه مرة واحدة');
  assert.equal(state.transactions
    .filter(x => x.description === voucher.description).length, 2,
    'قبول السند دمجه مرة واحدة');
  assert.equal(state.billings.filter(b => b.number === 'INV-2615').length, 2,
    'قبول الفاتورة دمجها مرة واحدة');
  sync = await client.localAction('networkSyncNow', {}, {});
  assert.equal(sync.ok, true, sync.error);
  state = db.getState();
  assert.equal(state.parties.filter(p => p.name === 'مورد مكرر قبول').length, 2,
    'إعادة المزامنة لا تكرر المقبول');

  const rejectConflict = conflictFor('saveParty', 'مورد مكرر رفض');
  const rejected = await resolve(rejectConflict.key, 'reject', 'مكرر فعلًا');
  assert.equal(rejected.ok, true, rejected.error);
  assert.equal(db.syncGet(rejectConflict.key).status, 'rejected');
  assert.equal(db.syncGet(rejectConflict.key).reason, 'مكرر فعلًا');
  assert.equal(db.getState().parties
    .filter(p => p.name === 'مورد مكرر رفض').length, 1);

  const closedConflict = conflictFor('saveVoucher', closedVoucher.description);
  const closedAccept = await resolve(closedConflict.key, 'accept');
  assert.equal(closedAccept.ok, false,
    'تأكيد التكرار لا يتجاوز الفترة المقفلة');
  assert.equal(db.syncGet(closedConflict.key).status, 'conflict');
  assert.equal(db.getState().transactions
    .filter(x => x.description === closedVoucher.description).length, 1);
  ok('openPeriod', {});
  const openedAccept = await resolve(closedConflict.key, 'accept');
  assert.equal(openedAccept.ok, true, openedAccept.error);
  assert.equal(db.getState().transactions
    .filter(x => x.description === closedVoucher.description).length, 2);

  /* بصمة معدّلة وصلاحية مسحوبة: القبول لا يتجاوز أيًا منهما. */
  await goOfflineAndQueue([
    ['saveParty', { item: { name: 'مورد بصمة معدلة', kind: 'supplier',
      openingBalance: 0 } }],
    ['saveParty', { item: { name: 'مورد صلاحية مسحوبة', kind: 'supplier',
      openingBalance: 0 } }]
  ]);
  ok('saveParty', { item: { name: 'مورد بصمة معدلة', kind: 'supplier',
    openingBalance: 0 } });
  ok('saveParty', { item: { name: 'مورد صلاحية مسحوبة', kind: 'supplier',
    openingBalance: 0 } });
  const noSupplierCreate = allPermissions();
  noSupplierCreate.suppliers.create = false;
  ok('saveUser', { item: { id: employee.id, name: employee.name,
    username: employee.username, permissions: noSupplierCreate } });
  sync = await restartAndSync();
  assert.equal(sync.conflicts, 2);

  const permissionConflict = conflictFor('saveParty', 'مورد صلاحية مسحوبة');
  const permissionAccept = await resolve(permissionConflict.key, 'accept');
  assert.equal(permissionAccept.ok, false,
    'تأكيد التكرار لا يتجاوز صلاحية الموظف');
  assert.equal(db.syncGet(permissionConflict.key).status, 'conflict');
  ok('saveUser', { item: { id: employee.id, name: employee.name,
    username: employee.username, permissions: allPermissions() } });
  const permissionRetry = await resolve(permissionConflict.key, 'accept');
  assert.equal(permissionRetry.ok, true, permissionRetry.error);
  assert.equal(db.getState().parties
    .filter(p => p.name === 'مورد صلاحية مسحوبة').length, 2);

  const tamperConflict = conflictFor('saveParty', 'مورد بصمة معدلة');
  const originalRecord = db.syncGet(tamperConflict.key);
  const tamperedPayload = JSON.parse(originalRecord.payloadJson);
  tamperedPayload.item.name = 'مورد اتبدل بعد التعارض';
  db.syncPut(Object.assign({}, originalRecord,
    { payloadJson: JSON.stringify(tamperedPayload) }));
  const tamperAccept = await resolve(tamperConflict.key, 'accept');
  assert.equal(tamperAccept.ok, false);
  assert.match(tamperAccept.error, /بصمة بيانات التعارض اتغيرت/);
  assert.equal(db.syncGet(tamperConflict.key).status, 'conflict');
  assert.equal(db.getState().parties
    .filter(p => p.name === 'مورد اتبدل بعد التعارض').length, 0);
  db.syncPut(originalRecord);
  const restoredAccept = await resolve(tamperConflict.key, 'accept');
  assert.equal(restoredAccept.ok, true, restoredAccept.error);
  assert.equal(db.getState().parties
    .filter(p => p.name === 'مورد بصمة معدلة').length, 2);
});

function freshBrowser() {
  const data = {}; const downloads = [];
  const sandbox = { console, setTimeout, clearTimeout, TextEncoder,
    TextDecoder, btoa, atob,
    Blob: class Blob { constructor(parts) { this.parts = parts; } },
    URL: Object.assign(function (u) { return new URL(u); },
      { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} }),
    crypto: require('crypto').webcrypto,
    localStorage: { getItem: k => (k in data ? data[k] : null),
      setItem: (k, v) => { data[k] = String(v); },
      removeItem: k => { delete data[k]; } },
    document: { createElement: () => ({
      click() { downloads.push({ name: this.download,
        content: this._blob && this._blob.parts
          ? this._blob.parts.join('') : '' }); },
      remove() {}, style: {} }), body: { appendChild() {} } } };
  sandbox.window = sandbox; sandbox.self = sandbox;
  vm.createContext(sandbox);
  for (const file of ['src/shared/logic.js', 'src/shared/data-transfer.js',
    'src/browser/browser-api.js'])
    vm.runInContext(read(file), sandbox, { filename: file });
  const create = sandbox.URL.createObjectURL;
  sandbox.URL.createObjectURL = blob => {
    sandbox.document._lastBlob = blob; return create(blob);
  };
  const createElement = sandbox.document.createElement;
  sandbox.document.createElement = () => {
    const el = createElement(); const click = el.click.bind(el);
    el.click = () => { el._blob = sandbox.document._lastBlob; click(); };
    return el;
  };
  const call = (action, d) => sandbox.window.api.call(action, d || {});
  const ok = async (action, d) => {
    const r = await call(action, d);
    assert.equal(r.ok, true, action + ': ' + r.error); return r;
  };
  return { call, ok, downloads };
}

test('26.1.5 متصفح: بلا باسورد فتح المجدولة تنزّل عادية محذّرة، وبوجوده تنتظر الدخول', async () => {
  const b = freshBrowser();
  await b.ok('saveSettings', { settings: {
    backupSchedule: { mode: 'daily', folder: '', keep: 30, encrypt: true },
    backupSetupState: 'configured' } });
  const plain = await b.ok('runScheduledBackup', {});
  assert.equal(plain.encrypted, false);
  assert.equal(plain.plainBecauseNoPassword, true);
  assert.match(plain.warning, /مش متعيّن أصلًا.*عيّن باسورد فتح/);
  assert.equal(b.downloads.length, 1);
  assert.notEqual(JSON.parse(b.downloads[0].content).encrypted, true);
  assert.ok(plain.state.settings.lastScheduledBackupAt);
  assert.equal(Logic.scheduledBackupEncryptionStatus(
    plain.state.settings).state, 'plain-no-password');

  await b.ok('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' });
  await b.ok('logout');
  const deferred = await b.call('runScheduledBackup', { force: true });
  assert.equal(deferred.ok, false);
  assert.equal(deferred.deferred, true);
  assert.equal(deferred.deferredReason, 'waiting-admin-login');
  assert.equal(b.downloads.length, 1, 'لا تنزيل عادي وباسورد الفتح موجود');
  await b.ok('login', { userId: 'admin', password: 'admin123' });
  const encrypted = await b.ok('runScheduledBackup', { force: true });
  assert.equal(encrypted.encrypted, true);
  assert.equal(JSON.parse(b.downloads[1].content).encrypted, true);
});

test('26.1.5 واجهة وتوثيق وnpm: تحذير ثابت وحد plist بلا force أو رجوع builder', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /scheduledBackupStatusHtml\(\)/);
  assert.match(read('src/shared/logic.js'), /plain-no-password/);
  assert.match(read('src/shared/logic.js'),
    /عيّن باسورد فتح من الإعدادات عشان تتشفر/);
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.version, VERSION);
  assert.equal(lock.version, VERSION);
  assert.equal(lock.packages[''].version, VERSION);
  assert.equal(pkg.devDependencies['electron-builder'], '^26.18.0');
  assert.equal(lock.packages['node_modules/plist'].version, '5.2.2');
  const changelog = read('CHANGELOG-v26.1.5.md');
  assert.match(changelog, /confirmDuplicate: true/);
  assert.match(changelog, /plain-no-password|بلا باسورد فتح/);
  assert.match(changelog, /plist@3\.1\.0/);
  assert.match(changelog, /audit fix --force/);
  assert.match(changelog, /7 ثغرات عالية|سبع ثغرات عالية/);
  assert.match(changelog, /devDependencies|أدوات بناء/);
  assert.equal(Logic.APP_VERSION, VERSION);
});
