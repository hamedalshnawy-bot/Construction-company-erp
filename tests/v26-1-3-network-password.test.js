'use strict';
/* 26.1.3 ج1: تغيير كلمة مرور الحساب على الرئيسي فعليًا،
 * إعادة تشفير الصادر، دخول جديد/قديم، أوفلاين، وفشل منتصف
 * العملية مع رجوع مركزي بلا قفل حساب أو فقد صادر. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createNetwork } = require('../src/main/network');
const ADMIN_CTX = { isAdmin: true, userId: 'admin' };
const VERSION = '26.2.4';

function makeFakeDb() {
  const users = [{ id: 'emp1', name: 'سارة الموظفة', username: 'sara',
    role: 'user', password: 'sara123',
    permissions: { vouchers: true, parties: true } }];
  const db = {
    users, transactions: [], audit: [], sync: new Map(), idmap: new Map(),
    voucherSeq: 0,
    publicUser(u) { return { id: u.id, name: u.name, username: u.username,
      role: u.role, permissions: u.permissions }; },
    stateAs(userId) {
      const me = users.find(u => u.id === userId);
      return { settings: { users: users.map(u => db.publicUser(u)),
          currentUser: me ? db.publicUser(me) : null,
          hasOpenPassword: true },
        parties: [], transactions: JSON.parse(JSON.stringify(db.transactions)),
        projects: [], accounts: [], billings: [], checks: [], advances: [] };
    },
    handleAs(userId, action, data) {
      if (action !== 'saveVoucher' && action !== 'saveTransfer')
        return { ok: false, error: 'أكشن مش مدعوم في fake' };
      const tx = Object.assign({}, data.tx || {});
      if (!tx.id) tx.id = crypto.randomUUID();
      if (!tx.voucherNo) tx.voucherNo = 'RV-' + (++db.voucherSeq);
      db.transactions.push(tx);
      return { ok: true, state: db.stateAs(userId) };
    },
    getStateAs(userId) { return db.stateAs(userId); },
    verifyLogin(userId, password) {
      const me = users.find(u => u.id === userId);
      if (!me || me.password !== password)
        return { ok: false, error: 'باسورد المستخدم غلط' };
      return { ok: true, user: db.publicUser(me) };
    },
    changeOwnPassword(userId, currentPassword, newPassword) {
      const me = users.find(u => u.id === userId);
      if (!me || me.password !== currentPassword)
        return { ok: false, error: 'كلمة مرور الحساب الحالية غلط' };
      if (String(newPassword).length < 6)
        return { ok: false, error: 'الجديدة قصيرة' };
      if (currentPassword === newPassword)
        return { ok: false, error: 'لازم تختلف' };
      me.password = newPassword;
      db.audit.push({ userId, action: 'settings',
        label: 'غيّر كلمة مرور حسابه' });
      return { ok: true, user: db.publicUser(me) };
    },
    findUserIdByUsername(username) {
      if (username === 'admin') return 'admin';
      const me = users.find(u => u.username === username);
      return me ? me.id : null;
    },
    recordExists() { return false; },
    withTransaction(fn) { return fn(); },
    syncGet(key) { return db.sync.get(key) || null; },
    syncPut(record) { db.sync.set(record.key, Object.assign({}, record)); },
    syncList(status) { return Array.from(db.sync.values())
      .filter(r => !status || r.status === status); },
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

async function makeWorld(t, extra) {
  extra = extra || {};
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-net-2613-'));
  const mainDir = path.join(root, 'main');
  const clientDir = path.join(root, 'client');
  const db = makeFakeDb();
  const instances = [];
  const track = (net) => { instances.push(net); return net; };
  const main = track(createNetwork({ db, userDataDir: mainDir,
    appVersion: VERSION, port: 0, discoveryPort: 0, monitorMs: 60000 }));
  const client = track(createNetwork({ db: makeFakeDb(),
    userDataDir: clientDir, appVersion: VERSION, port: 0,
    discoveryPort: 0, monitorMs: 60000,
    passwordChangeHooks: extra.passwordChangeHooks }));
  await main.init(); await client.init();
  assert.equal((await main.localAction('networkSetMode',
    { mode: 'main', deviceName: 'جهاز المدير' }, ADMIN_CTX)).ok, true);
  t.after(async () => {
    for (const net of instances) await net.shutdown().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  });
  const world = { root, mainDir, clientDir, db, main, client, track,
    mainPort: main.status(ADMIN_CTX).port };
  const code = await main.localAction('networkPairingCode', {}, ADMIN_CTX);
  const paired = await client.localAction('networkPair', {
    host: '127.0.0.1', port: world.mainPort, code: code.code,
    username: 'sara', password: 'sara123', deviceName: 'جهاز سارة'
  }, {});
  assert.equal(paired.ok, true, paired.error);
  return world;
}

async function queueOffline(world, amount) {
  await world.main.shutdown();
  await world.client.intercept('logout', {});
  const offline = await world.client.intercept('login',
    { userId: 'emp1', password: world.db.users[0].password });
  assert.equal(offline.ok, true, offline.error);
  const queued = await world.client.intercept('saveVoucher',
    { tx: { amount, kind: 'payment' } });
  assert.equal(queued.queued, true, queued.error);
  const main2 = world.track(createNetwork({ db: world.db,
    userDataDir: world.mainDir, appVersion: VERSION,
    port: world.mainPort, discoveryPort: 0, monitorMs: 60000 }));
  await main2.init();
  world.main = main2;
  return queued;
}

test('ج1: تغيير مركزي + إعادة تشفير صادر + دخول بالجديدة ورفض القديمة', async (t) => {
  const w = await makeWorld(t);
  await queueOffline(w, 1500);
  assert.equal(w.client.status({}).outboxPending, 1);
  /* دخول متصل من غير مزامنة فورية؟ employeeLogin يزامن الصادر؛
   * عشان نختبر إعادة تشفير معلّق، ندخل بعد إيقاف المزامنة التلقائية
   * بعنصر جديد أوفلاين ثم نتصل عبر ensureSession داخل التغيير. */
  const changed = await w.client.localAction(
    'networkChangeAccountPassword',
    { currentPassword: 'sara123', newPassword: 'sara456' }, {});
  assert.equal(changed.ok, true, changed.error);
  assert.equal(changed.centralChanged, true);
  assert.equal(changed.localReencrypted, true);
  assert.equal(w.db.users[0].password, 'sara456');

  await w.client.intercept('logout', {});
  const oldLogin = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(oldLogin.ok, false);
  const newLogin = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara456' });
  assert.equal(newLogin.ok, true, newLogin.error);
  assert.equal(w.db.transactions.length, 1, 'الصادر اندمج مرة واحدة');

  /* أوفلاين بالجديدة بعد غياب الرئيسي */
  await w.main.shutdown();
  await w.client.intercept('logout', {});
  const offlineNew = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara456' });
  assert.equal(offlineNew.ok, true, offlineNew.error);
  assert.equal(offlineNew.offline, true);
});

test('ج1: غياب الرئيسي لا يدّعي تغييرًا مركزيًا', async (t) => {
  const w = await makeWorld(t);
  await w.main.shutdown();
  await w.client.intercept('logout', {});
  const offline = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(offline.ok, true, offline.error);
  const changed = await w.client.localAction(
    'networkChangeAccountPassword',
    { currentPassword: 'sara123', newPassword: 'sara456' }, {});
  assert.equal(changed.ok, false);
  assert.equal(changed.centralChanged, false);
  assert.match(changed.error, /ما اتغيّرتش/);
  assert.equal(w.db.users[0].password, 'sara123');
});

test('ج1: فشل بعد المركزي يرجع الحساب للقديمة ولا يفقد الصادر', async (t) => {
  let failOnce = true;
  const w = await makeWorld(t, { passwordChangeHooks: {
    afterServerChange() {
      if (failOnce) { failOnce = false; throw new Error('حقن فشل'); }
    }
  } });
  await queueOffline(w, 2500);
  const changed = await w.client.localAction(
    'networkChangeAccountPassword',
    { currentPassword: 'sara123', newPassword: 'sara456' }, {});
  assert.equal(changed.ok, false);
  assert.equal(changed.centralChanged, false);
  assert.equal(changed.rolledBack, true);
  assert.equal(w.db.users[0].password, 'sara123');
  assert.equal(w.client.status({}).outboxPending, 1);

  /* الحساب مش مقفول والصادر يندمج بعد دخول بالقديمة */
  await w.client.intercept('logout', {});
  const login = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(login.ok, true, login.error);
  assert.equal(w.db.transactions.length, 1);
  assert.equal(w.client.status({}).outboxPending, 0);
});
