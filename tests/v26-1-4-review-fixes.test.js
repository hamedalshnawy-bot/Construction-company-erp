'use strict';
/* 26.1.4: تنفيذ اقتراحات تعديل مراجعة 26.1.3 كاملة:
 * نسخة مجدولة مشفرة مؤجلة لما بعد دخول المدير، منع حفظ مزدوج،
 * تنبيه تكرار قابل للتأكيد، إعداد نسخ أول تشغيل، منع ترحيل
 * تجريبي غير لازم، فصل نسخة الأمان الداخلية عن المجدولة،
 * صياغة دعم احترافية، وتحديث تبعيات البناء الضعيفة بأمان. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const Logic = require('../src/shared/logic');
const { createNetwork } = require('../src/main/network');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const VERSION = '26.2.4';

function freshDb(existingDir) {
  const dir = existingDir ||
    fs.mkdtempSync(path.join(os.tmpdir(), 'erp-v2614-'));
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

function freshBrowser(seedStore) {
  const data = {};
  if (seedStore) data['construction-erp-v1'] = JSON.stringify(seedStore);
  const downloads = [];
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    btoa, atob,
    Blob: class Blob {
      constructor(parts) { this.parts = parts; }
    },
    URL: Object.assign(function (u) { return new URL(u); }, {
      createObjectURL: () => 'blob:test',
      revokeObjectURL: () => {}
    }),
    crypto: require('crypto').webcrypto,
    localStorage: {
      getItem: k => (k in data ? data[k] : null),
      setItem: (k, v) => { data[k] = String(v); },
      removeItem: k => { delete data[k]; }
    },
    document: {
      createElement: () => ({
        click() {
          downloads.push({ name: this.download,
            content: this._blob && this._blob.parts
              ? this._blob.parts.join('') : '' });
        },
        remove() {}, style: {}
      }),
      body: { appendChild() {} }
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  for (const file of ['src/shared/logic.js', 'src/shared/data-transfer.js',
    'src/browser/browser-api.js'])
    vm.runInContext(read(file), sandbox, { filename: file });
  /* browser-api ينشئ Blob ثم URL.createObjectURL؛ نربط المحتوى
   * بالرابط الوهمي حتى يثبت الاختبار أن الملف المنزّل مشفر فعلًا. */
  const originalCreate = sandbox.URL.createObjectURL;
  sandbox.URL.createObjectURL = blob => {
    sandbox.document._lastBlob = blob;
    return originalCreate(blob);
  };
  const originalCreateElement = sandbox.document.createElement;
  sandbox.document.createElement = () => {
    const el = originalCreateElement();
    const click = el.click.bind(el);
    el.click = () => {
      el._blob = sandbox.document._lastBlob;
      click();
    };
    return el;
  };
  const call = (action, d) => sandbox.window.api.call(action, d || {});
  const ok = async (action, d) => {
    const r = await call(action, d);
    assert.equal(r.ok, true, action + ': ' + r.error);
    return r;
  };
  return { call, ok, data, downloads };
}

function filesIn(dir) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
}

test('26.1.4 عاجل1 ويندوز: قبل دخول المدير لا ملف ولا استهلاك، وبعد الدخول نسخة مشفرة', () => {
  const h = freshDb();
  h.ok('setupPasswords', { openPassword: 'admin123', wipePassword: 'wipe123' });
  const folder = path.join(h.dir, 'flash-backups');
  h.ok('saveSettings', { settings: {
    backupSchedule: { mode: 'daily', folder, keep: 30, encrypt: true },
    backupSetupState: 'configured'
  } });
  h.ok('logout');

  const deferred = h.call('runScheduledBackup', {});
  assert.equal(deferred.ok, true);
  assert.equal(deferred.due, true);
  assert.equal(deferred.deferred, true);
  assert.equal(deferred.deferredReason, 'waiting-admin-login');
  assert.deepEqual(filesIn(folder), [], 'لا ملف قبل الدخول');
  assert.equal(deferred.state.settings.lastScheduledBackupAt || '', '',
    'المحاولة قبل الدخول لا تُحسب منجزة');

  h.ok('login', { userId: 'admin', password: 'admin123' });
  const done = h.ok('runScheduledBackup', {});
  assert.equal(done.encrypted, true);
  assert.ok(fs.existsSync(done.backupPath));
  const saved = JSON.parse(fs.readFileSync(done.backupPath, 'utf8'));
  assert.equal(saved.encrypted, true);
  assert.equal(saved.cipher, 'AES-256-GCM');
  assert.ok(done.state.settings.lastScheduledBackupAt);
  assert.equal(done.state.settings.lastScheduledBackupEncrypted, true);
});

test('26.1.5 ويندوز: بلا باسورد فتح أصلًا المجدولة تتعمل عادية محذّرة، وبوجوده تنتظر الدخول', () => {
  const h = freshDb();
  const folder = path.join(h.dir, 'encrypted-only');
  h.ok('saveSettings', { settings: {
    backupSchedule: { mode: 'daily', folder, keep: 30, encrypt: true }
  } });
  const plain = h.call('runScheduledBackup', {});
  assert.equal(plain.ok, true, plain.error);
  assert.equal(plain.due, true);
  assert.equal(plain.deferred, undefined);
  assert.equal(plain.encrypted, false);
  assert.equal(plain.plainBecauseNoPassword, true);
  assert.match(plain.warning, /مش متعيّن أصلًا.*عيّن باسورد فتح/);
  assert.equal(filesIn(folder).length, 1);
  assert.notEqual(JSON.parse(fs.readFileSync(plain.backupPath, 'utf8')).encrypted, true);
  assert.ok(plain.state.settings.lastScheduledBackupAt);
  assert.equal(plain.state.settings.lastScheduledBackupEncrypted, false);
  const status = Logic.scheduledBackupEncryptionStatus(plain.state.settings);
  assert.equal(status.state, 'plain-no-password');
  assert.match(status.message, /عيّن باسورد فتح/);

  h.ok('setupPasswords', { openPassword: 'admin123', wipePassword: 'wipe123' });
  h.ok('logout');
  const deferred = h.call('runScheduledBackup', { force: true });
  assert.equal(deferred.ok, false);
  assert.equal(deferred.deferred, true);
  assert.equal(deferred.deferredReason, 'waiting-admin-login');
  assert.equal(filesIn(folder).length, 1, 'بوجود باسورد لا نسخة عادية قبل الدخول');
  h.ok('login', { userId: 'admin', password: 'admin123' });
  const done = h.ok('runScheduledBackup', { force: true });
  assert.equal(done.encrypted, true);
  assert.equal(JSON.parse(fs.readFileSync(done.backupPath, 'utf8')).encrypted, true);
});

test('26.1.4 عاجل1 ويندوز: جلسة موظف لا تستهلك المجدولة، وencrypt=false صريح بعد دخول المدير فقط', () => {
  const h = freshDb();
  h.ok('setupPasswords', { openPassword: 'admin123', wipePassword: 'wipe123' });
  const folder = path.join(h.dir, 'employee-wait');
  h.ok('saveSettings', { settings: {
    backupSchedule: { mode: 'daily', folder, keep: 30, encrypt: true }
  } });
  const permissions = Logic.defaultUserPermissions();
  h.ok('saveUser', {
    item: { id: 'emp-2614', name: 'موظف النسخ', username: 'emp2614',
      active: true, permissions },
    password: 'user123'
  });
  h.ok('logout');
  h.ok('login', { userId: 'emp-2614', password: 'user123' });
  const deferred = h.call('runScheduledBackup', {});
  assert.equal(deferred.deferred, true);
  assert.equal(deferred.deferredReason, 'waiting-admin-login');
  assert.deepEqual(filesIn(folder), []);

  h.ok('logout');
  h.ok('login', { userId: 'admin', password: 'admin123' });
  h.ok('saveSettings', { settings: {
    backupSchedule: { mode: 'daily', folder, keep: 30, encrypt: false }
  } });
  const plain = h.ok('runScheduledBackup', { force: true });
  assert.equal(plain.encrypted, false,
    'اختيار المدير الصريح بعد دخوله محفوظ ولا يُفرض عليه تشفير');
  assert.match(plain.warning, /غير مشفرة|مش مشفرة|باسورد/);
  assert.notEqual(JSON.parse(fs.readFileSync(plain.backupPath, 'utf8')).encrypted,
    true);
});

test('26.1.4 عاجل1 متصفح: لا تنزيل عادي قبل الدخول، وبعده تنزيل مشفر', async () => {
  const b = freshBrowser();
  await b.ok('setupPasswords',
    { openPassword: 'admin123', wipePassword: 'wipe123' });
  await b.ok('saveSettings', { settings: {
    backupSchedule: { mode: 'daily', folder: '', keep: 30, encrypt: true },
    backupSetupState: 'configured'
  } });
  await b.ok('logout');
  const deferred = await b.call('runScheduledBackup', {});
  assert.equal(deferred.deferred, true);
  assert.equal(deferred.deferredReason, 'waiting-admin-login');
  assert.equal(b.downloads.length, 0, 'لا تنزيل قبل الدخول');
  assert.equal(deferred.state.settings.lastScheduledBackupAt || '', '');

  await b.ok('login', { userId: 'admin', password: 'admin123' });
  const done = await b.ok('runScheduledBackup', {});
  assert.equal(done.encrypted, true);
  assert.equal(b.downloads.length, 1);
  assert.equal(JSON.parse(b.downloads[0].content).encrypted, true);
  assert.ok(done.state.settings.lastScheduledBackupAt);
});

test('26.1.4 أصغر: نسخة الأمان الداخلية اليوم لا تؤخر أول مجدولة خارجية', () => {
  assert.equal(Logic.scheduledBackupDue({
    backupSchedule: { mode: 'daily' },
    lastBackupAt: new Date().toISOString()
  }, Logic.localDate()), true);

  const h = freshDb();
  h.ok('setupPasswords', { openPassword: 'admin123', wipePassword: 'wipe123' });
  const manual = h.ok('manualBackup', {});
  assert.ok(manual.state.settings.lastBackupAt, 'الداخلية اتسجلت اليوم');
  assert.equal(manual.state.settings.lastScheduledBackupAt || '', '');
  const folder = path.join(h.dir, 'external-first');
  h.ok('saveSettings', { settings: {
    backupSchedule: { mode: 'daily', folder, keep: 30, encrypt: true }
  } });
  const scheduled = h.ok('runScheduledBackup', {});
  assert.equal(scheduled.due, true);
  assert.equal(scheduled.encrypted, true);
  assert.ok(scheduled.state.settings.lastExternalBackupAt);
});

async function duplicateScenario(call, ok, label) {
  const initial = (await ok('getState', {})).state;
  const supplier = initial.parties.find(p => p.kind === 'supplier');
  const otherSupplier = initial.parties.find(p =>
    p.kind === 'supplier' && p.id !== supplier.id) || supplier;
  const project = initial.projects[0];
  const account = initial.accounts.find(a => a.currency === 'EGP') ||
    initial.accounts[0];
  assert.ok(supplier && project && account, label + ': بيانات بداية كافية');

  /* جهة بنفس الاسم بعد التطبيع */
  const party = (await ok('saveParty', { item: {
    id: 'dup-party-' + label, name: 'شركة النور ١٢٣', kind: 'supplier',
    openingBalance: 0, creditDays: 30
  } })).state.parties.find(p => p.id === 'dup-party-' + label);
  let r = await call('saveParty', {
    clientSubmissionId: 'dup-party-submit-' + label,
    item: { name: 'شركه النور 123', kind: 'supplier', openingBalance: 0 }
  });
  assert.equal(r.ok, false, label + ' جهة مكررة لا تُحفظ صامتًا');
  assert.equal(r.requiresConfirmation, true);
  assert.equal(r.confirmationType, 'duplicate');
  assert.match(r.error, /ده اتسجل قبل كده، متأكد/);
  r = await ok('saveParty', {
    clientSubmissionId: 'dup-party-submit-' + label,
    confirmDuplicate: true,
    item: { name: 'شركه النور 123', kind: 'supplier', openingBalance: 0 }
  });
  assert.equal(r.state.parties.filter(p =>
    Logic.duplicateWarning({ parties: [party] }, 'saveParty',
      { item: p }) && p.kind === 'supplier').length >= 1, true);
  const partyCount = r.state.parties.length;
  const replay = await ok('saveParty', {
    clientSubmissionId: 'dup-party-submit-' + label,
    confirmDuplicate: true,
    item: { name: 'شركه النور 123', kind: 'supplier', openingBalance: 0 }
  });
  assert.equal(replay.duplicateSubmission, true);
  assert.equal(replay.state.parties.length, partyCount,
    label + ': إعادة نفس الإرسال لا تصنع جهة ثالثة');

  /* تعديل مشروع بلا تغيير الاسم لا يزعج، وتغيير اسم آخر إلى مكرر يحذر */
  r = await ok('saveParty', { item: Object.assign({}, party,
    { phone: '01000000001' }) });
  assert.equal(r.ok, true, label + ': تعديل هاتف بلا تغيير اسم');
  const otherParty = (await ok('saveParty', { item: {
    id: 'dup-other-' + label, name: 'جهة مختلفة ' + label,
    kind: 'supplier', openingBalance: 0
  } })).state.parties.find(p => p.id === 'dup-other-' + label);
  r = await call('saveParty', { item: Object.assign({}, otherParty,
    { name: 'شركة النور 123' }) });
  assert.equal(r.confirmationType, 'duplicate',
    label + ': إعادة التسمية إلى مكرر تحذر');

  /* فاتورة مورد بنفس الرقم لنفس المورد فقط */
  const invoice = {
    id: 'dup-invoice-' + label, kind: 'supplier_invoice',
    partyId: supplier.id, projectId: project.id, number: 'INV-١٢٣',
    date: '2026-12-20', dueDate: '2026-12-30', gross: 10000,
    retention: 0, taxWithheld: 100, vat: 0, net: 9900,
    status: 'approved', description: 'فاتورة اختبار تكرار'
  };
  await ok('saveBilling', { item: invoice });
  r = await call('saveBilling', { item: Object.assign({}, invoice, {
    id: 'dup-invoice-2-' + label, number: 'inv 123'
  }) });
  assert.equal(r.confirmationType, 'duplicate',
    label + ': نفس رقم الفاتورة لنفس المورد');
  assert.match(r.error, /ده اتسجل قبل كده، متأكد/);
  if (otherSupplier.id !== supplier.id) {
    r = await ok('saveBilling', { item: Object.assign({}, invoice, {
      id: 'dup-invoice-other-' + label, partyId: otherSupplier.id,
      number: 'INV-123'
    }) });
    assert.equal(r.ok, true, label + ': نفس الرقم لمورد آخر مشروع');
  }
  r = await ok('saveBilling', { item: Object.assign({}, invoice,
    { gross: 11000, net: 10900 }) });
  assert.equal(r.ok, true, label + ': تعديل فاتورة بلا تغيير رقم/مورد');
  const secondInvoice = Object.assign({}, invoice, {
    id: 'dup-invoice-change-' + label, number: 'INV-999'
  });
  await ok('saveBilling', { item: secondInvoice });
  r = await call('saveBilling', { item: Object.assign({}, secondInvoice,
    { number: 'INV-123' }) });
  assert.equal(r.confirmationType, 'duplicate',
    label + ': تغيير رقم فاتورة إلى مكرر يحذر');

  /* سند مطابق تمامًا */
  const tx = {
    id: 'dup-tx-' + label, kind: 'payment', date: '2026-12-21',
    description: 'شاي وقهوة اختبار تكرار', responsible: 'حامد',
    confirmOverdraft: true,
    lines: [{ accountId: account.id, method: 'كاش', amount: 250 }],
    allocations: [{ partyId: supplier.id, projectId: project.id,
      amount: 250, category: 'شاي وقهوة', nature: 'direct' }]
  };
  const savedTx = (await ok('saveVoucher', { tx })).state.transactions
    .find(t => t.id === tx.id);
  assert.ok(savedTx && savedTx.voucherNo);
  r = await call('saveVoucher', {
    clientSubmissionId: 'dup-voucher-submit-' + label,
    tx: Object.assign({}, tx, { id: 'dup-tx-2-' + label })
  });
  assert.equal(r.confirmationType, 'duplicate',
    label + ': سند مطابق يحذر');
  assert.match(r.error, /ده اتسجل قبل كده، متأكد/);
  const beforeConfirm = (await ok('getState', {})).state.transactions.length;
  r = await ok('saveVoucher', {
    clientSubmissionId: 'dup-voucher-submit-' + label,
    confirmDuplicate: true,
    tx: Object.assign({}, tx, { id: 'dup-tx-2-' + label })
  });
  assert.equal(r.state.transactions.length, beforeConfirm + 1,
    label + ': التأكيد الصريح يحفظ مرة واحدة');
  const txReplay = await ok('saveVoucher', {
    clientSubmissionId: 'dup-voucher-submit-' + label,
    confirmDuplicate: true,
    tx: Object.assign({}, tx, { id: 'dup-tx-2-' + label })
  });
  assert.equal(txReplay.duplicateSubmission, true);
  assert.equal(txReplay.state.transactions.length, beforeConfirm + 1);

  /* تعديل أحد المكررين دون تغيير بصمته لا يحذر رغم وجود نسخة */
  r = await ok('saveVoucher', { tx: Object.assign({}, savedTx,
    { confirmOverdraft: true }) });
  assert.equal(r.ok, true, label + ': تعديل سند مكرر بلا تغيير بصمة');
  const distinctTx = Object.assign({}, tx, {
    id: 'dup-tx-distinct-' + label, description: 'مصروف مختلف ' + label,
    lines: [{ accountId: account.id, method: 'كاش', amount: 251 }],
    allocations: [{ partyId: supplier.id, projectId: project.id,
      amount: 251, category: 'شاي وقهوة', nature: 'direct' }]
  });
  const distinctSaved = (await ok('saveVoucher', { tx: distinctTx }))
    .state.transactions.find(t => t.id === distinctTx.id);
  r = await call('saveVoucher', { tx: Object.assign({}, distinctSaved, {
    description: tx.description,
    lines: tx.lines, allocations: tx.allocations, confirmOverdraft: true
  }) });
  assert.equal(r.confirmationType, 'duplicate',
    label + ': تغيير سند إلى نسخة من آخر يحذر');

  /* سند ملغي لا يصنع تحذيرًا لسند جديد مطابق */
  const cancelTx = Object.assign({}, tx, {
    id: 'dup-tx-cancel-' + label, date: '2026-12-22',
    description: 'سند ملغي اختبار ' + label
  });
  await ok('saveVoucher', { tx: cancelTx });
  await ok('cancelVoucher', { id: cancelTx.id, reason: 'اختبار' });
  r = await ok('saveVoucher', { tx: Object.assign({}, cancelTx,
    { id: 'dup-tx-after-cancel-' + label }) });
  assert.equal(r.ok, true, label + ': الملغي لا يُحسب مكررًا');
}

test('26.1.4 عاجل2+3 ويندوز: مورد/فاتورة/سند مكرر بتحذير وتأكيد وحفظ واحد', async () => {
  const h = freshDb();
  await duplicateScenario(
    (a, d) => Promise.resolve(h.call(a, d)),
    (a, d) => Promise.resolve(h.ok(a, d)), 'windows');
});

test('26.1.4 عاجل2+3 متصفح: نفس تحذيرات التكرار والتأكيد والحفظ الواحد', async () => {
  const b = freshBrowser();
  await duplicateScenario(b.call, b.ok, 'browser');
});

test('26.1.4 عاجل2: نفس clientSubmissionId لمورد لا يكرره، وحمولة مختلفة خطأ', async () => {
  const h = freshDb();
  const payload = {
    clientSubmissionId: 'supplier-once-2614',
    item: { name: 'مورد الحفظ الواحد', kind: 'supplier', openingBalance: 0 }
  };
  const first = h.ok('saveParty', payload);
  const second = h.ok('saveParty', payload);
  assert.equal(second.duplicateSubmission, true);
  assert.equal(second.state.parties.filter(p =>
    p.name === 'مورد الحفظ الواحد').length, 1);
  const conflict = h.call('saveParty', {
    clientSubmissionId: 'supplier-once-2614',
    item: { name: 'مورد آخر بنفس معرف الإرسال', kind: 'supplier' }
  });
  assert.equal(conflict.ok, false);
  assert.match(conflict.error, /بيانات مختلفة/);
  assert.equal(first.state.parties.filter(p =>
    p.name === 'مورد آخر بنفس معرف الإرسال').length, 0);

  const b = freshBrowser();
  const browserPayload = {
    clientSubmissionId: 'supplier-browser-once-2614',
    item: { name: 'مورد متصفح مرة واحدة', kind: 'supplier',
      openingBalance: 0 }
  };
  const [a, c] = await Promise.all([
    b.call('saveParty', browserPayload),
    b.call('saveParty', browserPayload)
  ]);
  assert.equal(a.ok, true, a.error);
  assert.equal(c.ok, true, c.error);
  assert.ok(a.duplicateSubmission || c.duplicateSubmission,
    'إحدى الضغطتين المتزامنتين إعادة لا تنفيذ ثانٍ');
  const state = (await b.ok('getState', {})).state;
  assert.equal(state.parties.filter(p =>
    p.name === 'مورد متصفح مرة واحدة').length, 1);
});

test('26.1.4 عاجل2+3 واجهة: كل فورم يقفل، الإرسال الثاني يقف، والتأكيد يعيد بعلم صريح', () => {
  const app = read('src/renderer/app.js');
  const css = read('src/renderer/styles.css');
  assert.match(app, /function lockSubmitForm\(form\)/);
  assert.match(app, /item\.el\.disabled=true/);
  assert.match(app, /document\.addEventListener\('submit',e=>\{[\s\S]*?if\(SUBMIT_LOCKS\.has\(form\)\)\{[\s\S]*?stopImmediatePropagation\(\)/);
  assert.match(app, /document\.addEventListener\('click',e=>\{[\s\S]*?SUBMIT_LOCKS\.has\(form\)/);
  assert.match(app, /PENDING_API_CALLS>0\|\|waitingConfirm/);
  assert.match(app, /ACTIVE_SAVE_CALLS\.has\(fingerprint\)/);
  assert.match(app, /data\.clientSubmissionId=/);
  assert.match(app, /خلي بالك: ده اتسجل قبل كده، متأكد؟/);
  assert.match(app, /confirmDuplicate:true/);
  assert.match(css, /\.is-submitting/);
});

function makeNetworkFakeDb() {
  const users = [{ id: 'emp1', name: 'سارة الموظفة', username: 'sara',
    role: 'user', password: 'sara123',
    permissions: { vouchers: true, parties: true } }];
  const db = {
    users, parties: [], transactions: [], audit: [],
    sync: new Map(), idmap: new Map(),
    publicUser(u) {
      return { id: u.id, name: u.name, username: u.username,
        role: u.role, permissions: u.permissions };
    },
    stateAs(userId) {
      const me = users.find(u => u.id === userId);
      return {
        settings: { users: users.map(u => db.publicUser(u)),
          currentUser: me ? db.publicUser(me) : null,
          hasOpenPassword: true },
        parties: JSON.parse(JSON.stringify(db.parties)),
        transactions: JSON.parse(JSON.stringify(db.transactions)),
        projects: [], accounts: [], billings: [], checks: [], advances: []
      };
    },
    handleAs(userId, action, data) {
      const warning = Logic.duplicateWarning(db.stateAs(userId), action, data);
      if (warning) return { ok: false, requiresConfirmation: true,
        confirmationType: 'duplicate', duplicate: warning,
        warnings: [warning.message], error: warning.message };
      if (action === 'saveParty') {
        const item = Object.assign({}, data.item || {});
        if (!item.id || String(item.id).startsWith('tmp-'))
          item.id = crypto.randomUUID();
        db.parties.push(item);
        return { ok: true, resultId: item.id, state: db.stateAs(userId) };
      }
      return { ok: false, error: 'أكشن غير مدعوم في fake' };
    },
    getStateAs(userId) { return db.stateAs(userId); },
    verifyLogin(userId, password) {
      const me = users.find(u => u.id === userId);
      if (!me || me.password !== password)
        return { ok: false, error: 'باسورد المستخدم غلط' };
      return { ok: true, user: db.publicUser(me) };
    },
    findUserIdByUsername(username) {
      const me = users.find(u => u.username === username);
      return me ? me.id : null;
    },
    recordExists() { return false; },
    withTransaction(fn) { return fn(); },
    syncGet(key) { return db.sync.get(key) || null; },
    syncPut(record) { db.sync.set(record.key, Object.assign({}, record)); },
    syncList(status) {
      return Array.from(db.sync.values())
        .filter(r => !status || r.status === status);
    },
    syncIdMapGet(d, t) { return db.idmap.get(d + '|' + t) || null; },
    syncIdMapPut(d, t, r) { db.idmap.set(d + '|' + t, r); },
    auditAs(userId, action, entityType, entityId, label, details) {
      db.audit.push({ userId, action, entityType, entityId, label, details });
    },
    currentLocalUser() {
      return { id: 'admin', role: 'admin', name: 'المدير الرئيسي' };
    }
  };
  return db;
}

test('26.1.4 شبكة: صادر أوفلاين يحذر من التكرار، نفس الإرسال مرة، ولقطة قديمة تروح مراجعة المدير', async t => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-net-2614-'));
  const mainDir = path.join(rootDir, 'main');
  const clientDir = path.join(rootDir, 'client');
  const db = makeNetworkFakeDb();
  const instances = [];
  const track = net => { instances.push(net); return net; };
  const main = track(createNetwork({ db, userDataDir: mainDir,
    appVersion: VERSION, port: 0, discoveryPort: 0, monitorMs: 60000 }));
  const client = track(createNetwork({ db: makeNetworkFakeDb(),
    userDataDir: clientDir, appVersion: VERSION, port: 0,
    discoveryPort: 0, monitorMs: 60000 }));
  t.after(async () => {
    for (const net of instances) await net.shutdown().catch(() => {});
    fs.rmSync(rootDir, { recursive: true, force: true });
  });
  await main.init(); await client.init();
  assert.equal((await main.localAction('networkSetMode',
    { mode: 'main', deviceName: 'جهاز المدير' },
    { isAdmin: true, userId: 'admin' })).ok, true);
  const mainPort = main.status({ isAdmin: true }).port;
  const code = await main.localAction('networkPairingCode', {},
    { isAdmin: true, userId: 'admin' });
  const paired = await client.localAction('networkPair', {
    host: '127.0.0.1', port: mainPort, code: code.code,
    username: 'sara', password: 'sara123', deviceName: 'جهاز سارة'
  }, {});
  assert.equal(paired.ok, true, paired.error);

  await main.shutdown();
  await client.intercept('logout', {});
  const offline = await client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(offline.ok, true, offline.error);

  const firstPayload = {
    clientSubmissionId: 'offline-party-once',
    item: { id: 'tmp-offline-party-1', name: 'مورد أوفلاين',
      kind: 'supplier', openingBalance: 0 }
  };
  const first = await client.intercept('saveParty', firstPayload);
  assert.equal(first.queued, true, first.error);
  const repeat = await client.intercept('saveParty', firstPayload);
  assert.equal(repeat.queued, true);
  assert.equal(repeat.duplicateSubmission, true);
  assert.equal(client.status({}).outboxPending, 1,
    'نفس ضغطة الحفظ لا تدخل الصادر مرتين');

  const duplicate = await client.intercept('saveParty', {
    clientSubmissionId: 'offline-party-duplicate',
    item: { id: 'tmp-offline-party-2', name: 'مورد أوفلاين',
      kind: 'supplier', openingBalance: 0 }
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.confirmationType, 'duplicate');
  assert.equal(client.status({}).outboxPending, 1,
    'التكرار غير المؤكد لا يدخل الصادر');
  const confirmed = await client.intercept('saveParty', {
    clientSubmissionId: 'offline-party-duplicate',
    confirmDuplicate: true,
    item: { id: 'tmp-offline-party-2', name: 'مورد أوفلاين',
      kind: 'supplier', openingBalance: 0 }
  });
  assert.equal(confirmed.queued, true, confirmed.error);
  assert.equal(client.status({}).outboxPending, 2);

  /* لقطة قديمة: جهة ثالثة لم تكن في لقطة الموظف، لكنها ظهرت على
   * الرئيسي أثناء غيابه؛ عند الدمج تروح لمراجعة المدير. */
  const stale = await client.intercept('saveParty', {
    clientSubmissionId: 'offline-party-stale',
    item: { id: 'tmp-offline-party-3', name: 'مورد ظهر على الرئيسي',
      kind: 'supplier', openingBalance: 0 }
  });
  assert.equal(stale.queued, true, stale.error);
  db.parties.push({ id: 'main-existing', name: 'مورد ظهر على الرئيسي',
    kind: 'supplier', openingBalance: 0 });

  const main2 = track(createNetwork({ db, userDataDir: mainDir,
    appVersion: VERSION, port: mainPort, discoveryPort: 0,
    monitorMs: 60000 }));
  await main2.init();
  await client.intercept('logout', {});
  const online = await client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(online.ok, true, online.error);
  const conflicts = main2.status({ isAdmin: true }).conflicts;
  assert.equal(conflicts.length, 1);
  assert.match(conflicts[0].reason, /اتسجل قبل كده|بنفس الاسم/);
  assert.equal(db.parties.filter(p =>
    p.name === 'مورد ظهر على الرئيسي').length, 1,
    'التكرار من لقطة قديمة لم يندمج صامتًا');
  assert.equal(db.parties.filter(p => p.name === 'مورد أوفلاين').length, 2,
    'الأصل والمكرر المؤكد صراحة اندمجا فقط');
});

test('26.1.4 عاجل4: أول تشغيل pending، قائم بلا علامة لا يُفاجأ، وحفظ configured/skipped وصلاحياته', async () => {
  const h = freshDb();
  assert.equal(h.ok('getState', {}).state.settings.backupSetupState,
    'pending');
  const exported = JSON.parse(h.ok('exportBackup', {}).json);
  assert.equal(exported.state.settings.backupSetupState, undefined,
    'حالة جهاز أول تشغيل لا تسافر داخل النسخة');

  h.ok('saveSettings', { settings: { backupSetupState: 'skipped' } });
  assert.equal(h.ok('getState', {}).state.settings.backupSetupState,
    'skipped');
  const bad = h.call('saveSettings',
    { settings: { backupSetupState: 'anything' } });
  assert.equal(bad.ok, false);

  /* محاكاة مستخدم قائم من قبل 26.1.4: لا علامة أصلًا. */
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(path.join(h.dir, 'construction-erp.db'));
  raw.prepare("DELETE FROM settings WHERE key='backupSetupState'").run();
  raw.close();
  const reopened = freshDb(h.dir);
  assert.equal(reopened.ok('getState', {}).state.settings.backupSetupState,
    '', 'القائم لا تظهر له شاشة أول تشغيل قسرية');

  const b = freshBrowser();
  assert.equal((await b.ok('getState', {})).state.settings.backupSetupState,
    'pending');
  await b.ok('saveSettings', { settings: { backupSetupState: 'configured' } });
  assert.equal((await b.ok('getState', {})).state.settings.backupSetupState,
    'configured');
  const browserExport = JSON.parse((await b.ok('exportBackup', {})).json);
  assert.equal(browserExport.state.settings.backupSetupState, undefined);

  const tables = ['accounts', 'parties', 'projects', 'transactions', 'checks',
    'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
    'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
    'attachments', 'openingEntries', 'chartAccounts', 'manualEntries',
    'materials', 'stockMoves', 'purchaseRequests', 'quotations',
    'purchaseOrders', 'goodsReceipts'];
  const existingStore = { settings: { companyName: 'شركة قائمة',
    taxRates: { vat: 14, schedule: 8, withholding: 1 },
    idleLockMinutes: 0, dataSchemaVersion: 26, appUsers: [] },
    journal: [], auditLog: [] };
  tables.forEach(name => { existingStore[name] = []; });
  const existingBrowser = freshBrowser(existingStore);
  assert.equal((await existingBrowser.ok('getState', {}))
    .state.settings.backupSetupState, '');
});

test('26.1.4 عاجل4 واجهة: فلاشة/مجلد، باسورد أولًا، أول نسخة قبل configured، تخطٍ محذر وبطاقة قائم', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /backupSetupState==='pending'/);
  assert.match(app, /اختيار مجلد \/ فلاشة/);
  assert.match(app, /chooseBackupFolder/);
  assert.match(app, /اختار فلاشة أو مجلدًا خارجيًا الأول/);
  assert.match(app, /نسخة المتصفح ما تقدرش تكتب في فلاشة/);
  assert.match(app, /تعيين باسوردات المدير الأول/);
  assert.match(app, /backupSchedule:\{mode:'daily',folder:folder,keep:30,encrypt:true\}/);
  assert.ok(app.indexOf("runScheduledBackup',{force:true}") <
    app.indexOf("backupSetupState:'configured'"),
    'أول نسخة ناجحة قبل اعتبار الإعداد مكتملًا');
  assert.match(app, /متأكد إنك هتخطي النسخ اليومي؟/);
  assert.match(app, /backupSetupState:'skipped'/);
  assert.match(app, /فعّل النسخ اليومي المشفر/);
  assert.match(app, /data-act="backup-setup-open"/);
});

test('26.1.4 أصغر: تثبيت جديد لا ترحيل v26 ولا نسخة أمان عند إعادة الفتح', () => {
  const h = freshDb();
  const first = h.ok('getState', {}).state;
  assert.equal(first.settings.dataSchemaVersion, 26);
  assert.ok(first.projects.length > 0, 'بيانات تجريبية أول تثبيت موجودة');
  const reopened = freshDb(h.dir);
  const state = reopened.ok('getState', {}).state;
  assert.equal(state.settings.dataSchemaVersion, 26);
  assert.ok(!state.auditLog.some(a => /ترحيل البيانات إلى v26/.test(a.label || '')));
  const backupFiles = [];
  const walk = dir => {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (/pre-v26|قبل-ترحيل-v26/.test(name)) backupFiles.push(full);
    }
  };
  walk(h.dir);
  assert.deepEqual(backupFiles, []);
});

test('26.1.4 أصغر: لا اسم سنوسى في البناء/التشغيل/التوثيق والملف الواحد', () => {
  const files = [
    'BUILD-EXE.bat', 'START-PROGRAM.bat', 'خطوات-بناء-الEXE.txt',
    'دليل-الشبكة-والمزامنة.txt', 'README.md',
    'src/renderer/app.js', 'src/main/db.js', 'src/main/main.js',
    'src/main/network.js', 'src/browser/browser-api.js',
    'construction-erp-program.html'
  ];
  for (const file of files) {
    if (!fs.existsSync(path.join(root, file))) continue;
    assert.doesNotMatch(read(file), /سنوسى|Sanusi/i, file);
  }
  assert.match(read('BUILD-EXE.bat'), /program support team|IT administrator/);
  assert.match(read('src/renderer/app.js'),
    /لفريق الدعم أو لمسؤول صيانة البرنامج/);
});

test('26.1.4 npm: تبعيات بناء محدثة/مقيدة بأمان والباقي موثق كحد upstream', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.version, VERSION);
  assert.equal(lock.version, VERSION);
  assert.equal(lock.packages[''].version, VERSION);
  assert.equal(pkg.devDependencies.electron, '^45.8.2');
  assert.equal(pkg.devDependencies['electron-builder'], '^26.18.0');
  assert.equal(pkg.dependencies, undefined,
    'لا تبعيات تشغيل؛ أدوات البناء dev فقط');
  assert.equal(pkg.overrides['app-builder-lib'].tar, '^8.1.12');
  assert.equal(pkg.overrides['node-gyp'].tar, '^8.1.12');
  assert.equal(pkg.overrides['app-builder-lib'].semver, '^7.8.6');
  assert.equal(pkg.overrides['minimatch@>=7.0.0 <11.0.21'], '11.0.21');
  assert.equal(lock.packages['node_modules/tar'].version, '8.1.12');
  assert.equal(lock.packages['node_modules/minimatch'].version, '11.0.21');
  assert.equal(lock.packages['node_modules/semver'].version, '7.8.6');
  assert.equal(lock.packages['node_modules/tmp'].version, '0.2.7',
    'tmp الحالي هو إصلاح GHSA-7c78-jf6q-g5cm');
  assert.equal(lock.packages['node_modules/glob'].version, '7.2.3',
    'glob يبقى حد upstream موثقًا لا override كاسرًا');
  const changelog = read('CHANGELOG-v26.1.4.md');
  assert.match(changelog, /npm audit/);
  assert.match(changelog, /403|policy_denied|تعذّر/);
  assert.match(changelog, /glob@7\.2\.3|glob 7\.2\.3/);
  assert.match(changelog, /GHSA-c6wh-w8c3-cv3g/);
  assert.match(changelog, /minimatch/);
  assert.match(changelog, /devDependencies|أدوات بناء/);
});

test('26.1.4 إصدار موحد في المنطق والمتصفح والحزمة', () => {
  assert.equal(Logic.APP_VERSION, VERSION);
  assert.match(read('src/browser/browser-api.js'),
    new RegExp("APP_VERSION\\s*=\\s*['\"]" + VERSION.replace(/\./g, '\\.') + "['\"]"));
  assert.equal(JSON.parse(read('package.json')).version, VERSION);
});
