'use strict';
/*
 * اختبارات نواة الشبكة المحلية 26.1.0 — fake adapter بذاكرة يحاكي واجهة
 * db.js المعتمدة: handleAs بصلاحيات وأرقام نهائية، verifyLogin بقفل،
 * sync/idmap/audit. الرئيسي والعميل instanceان حقيقيان على loopback.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createNetwork, isPrivateAddress } = require('../src/main/network');
const Rules = require('../src/shared/network-rules');

const ADMIN_CTX = { isAdmin: true, userId: 'admin' };
const VERSION = '26.2.4';

function makeFakeDb() {
  const users = [
    { id: 'emp1', name: 'سارة الموظفة', username: 'sara', role: 'user',
      password: 'sara123', permissions: { vouchers: true, parties: true } },
    { id: 'emp2', name: 'عمر الموظف', username: 'omar', role: 'user',
      password: 'omar123', permissions: {} }
  ];
  const db = {
    users, parties: [], transactions: [], projects: [],
    audit: [], handleLog: [], sync: new Map(), idmap: new Map(),
    voucherSeq: 0, partySeq: 0, failVouchers: false, loginFails: {},
    publicUser(u) {
      return { id: u.id, name: u.name, username: u.username, role: u.role,
        permissions: u.permissions };
    },
    stateAs(userId) {
      const me = users.find(u => u.id === userId);
      return {
        settings: {
          users: users.map(u => db.publicUser(u)),
          currentUser: userId === 'admin'
            ? { id: 'admin', name: 'المدير الرئيسي', role: 'admin' }
            : (me ? db.publicUser(me) : null),
          hasOpenPassword: true
        },
        parties: JSON.parse(JSON.stringify(db.parties)),
        transactions: JSON.parse(JSON.stringify(db.transactions)),
        projects: JSON.parse(JSON.stringify(db.projects)),
        accounts: [], billings: [], checks: [], advances: []
      };
    },
    handleAs(userId, action, data) {
      db.handleLog.push({ userId, action });
      const me = users.find(u => u.id === userId);
      const isAdmin = userId === 'admin';
      if (!isAdmin && !me) return { ok: false, error: 'مستخدم مش موجود' };
      if (action === 'saveVoucher' || action === 'saveTransfer') {
        if (!isAdmin && !me.permissions.vouchers)
          return { ok: false, error: 'ما عندكش صلاحية السندات' };
        if (db.failVouchers)
          return { ok: false, error: 'الفترة مقفلة لحد آخر الشهر' };
        const tx = Object.assign({}, data.tx || {});
        if (!(Number(tx.amount) > 0))
          return { ok: false, error: 'المبلغ لازم يكون أكبر من صفر' };
        if (tx.partyId && !db.parties.some(p => p.id === tx.partyId))
          return { ok: false, error: 'الجهة مش موجودة' };
        if (!tx.id) tx.id = crypto.randomUUID();
        if (!tx.voucherNo)
          tx.voucherNo = 'RV-' + String(++db.voucherSeq).padStart(4, '0');
        const idx = db.transactions.findIndex(t => t.id === tx.id);
        if (idx >= 0) db.transactions[idx] = tx; else db.transactions.push(tx);
        return { ok: true, state: db.stateAs(userId) };
      }
      if (action === 'saveParty') {
        if (!isAdmin && !me.permissions.parties)
          return { ok: false, error: 'ما عندكش صلاحية الجهات' };
        const item = Object.assign({}, data.item || {});
        if (!String(item.name || '').trim())
          return { ok: false, error: 'اكتب الاسم الأول' };
        if (!item.id) item.id = crypto.randomUUID();
        if (!item.code)
          item.code = 'EMP-' + String(++db.partySeq).padStart(4, '0');
        const idx = db.parties.findIndex(p => p.id === item.id);
        if (idx >= 0) db.parties[idx] = item; else db.parties.push(item);
        return { ok: true, state: db.stateAs(userId) };
      }
      if (action === 'saveProject') {
        const item = Object.assign({}, data.item || {});
        if (!String(item.name || '').trim())
          return { ok: false, error: 'اكتب اسم المشروع' };
        if (!item.id) item.id = crypto.randomUUID();
        db.projects.push(item);
        return { ok: true, state: db.stateAs(userId) };
      }
      return { ok: false, error: 'أكشن مش مدعوم في الـfake: ' + action };
    },
    getStateAs(userId) { return db.stateAs(userId); },
    verifyLogin(userId, password) {
      if ((db.loginFails[userId] || 0) >= 5)
        return { ok: false, error: 'الحساب مقفول مؤقتًا لكتر المحاولات الغلط' };
      const me = users.find(u => u.id === userId);
      if (!me || me.password !== password) {
        db.loginFails[userId] = (db.loginFails[userId] || 0) + 1;
        return { ok: false, error: 'باسورد المستخدم غلط' };
      }
      db.loginFails[userId] = 0;
      return { ok: true, user: db.publicUser(me) };
    },
    findUserIdByUsername(username) {
      if (username === 'admin') return 'admin';
      const me = users.find(u => u.username === username);
      return me ? me.id : null;
    },
    recordExists(action, data) {
      if (action === 'saveParty') {
        const name = String((data.item || {}).name || '').trim().toLowerCase();
        return db.parties.some(p =>
          String(p.name).trim().toLowerCase() === name &&
          p.id !== (data.item || {}).id);
      }
      return false;
    },
    withTransaction(fn) { return fn(); },
    syncGet(key) { return db.sync.get(key) || null; },
    syncPut(record) { db.sync.set(record.key, Object.assign({}, record)); },
    syncList(status) {
      return Array.from(db.sync.values())
        .filter(r => !status || r.status === status);
    },
    syncIdMapGet(deviceId, tempId) {
      return db.idmap.get(deviceId + '|' + tempId) || null;
    },
    syncIdMapPut(deviceId, tempId, realId) {
      db.idmap.set(deviceId + '|' + tempId, realId);
    },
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-net-'));
  const mainDir = path.join(root, 'main');
  const clientDir = path.join(root, 'client');
  const db = makeFakeDb();
  const instances = [];
  const track = (net) => { instances.push(net); return net; };
  const main = track(createNetwork({
    db, userDataDir: mainDir, appVersion: extra.mainVersion || VERSION,
    port: extra.mainPort != null ? extra.mainPort : 0, discoveryPort: 0,
    monitorMs: 60000, pairingTtlMs: extra.pairingTtlMs
  }));
  const client = track(createNetwork({
    db: makeFakeDb(), userDataDir: clientDir,
    appVersion: extra.clientVersion || VERSION,
    port: 0, discoveryPort: 0, monitorMs: extra.clientMonitorMs || 60000
  }));
  await main.init();
  await client.init();
  const setMain = await main.localAction('networkSetMode',
    { mode: 'main', deviceName: 'جهاز المدير' }, ADMIN_CTX);
  assert.equal(setMain.ok, true, setMain.error);
  t.after(async () => {
    for (const net of instances) await net.shutdown().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, mainDir, clientDir, db, main, client, track,
    mainPort: main.status(ADMIN_CTX).port };
}

async function pair(t, world, username, password, client) {
  const codeRes = await world.main.localAction(
    'networkPairingCode', {}, ADMIN_CTX);
  assert.equal(codeRes.ok, true, codeRes.error);
  const res = await (client || world.client).localAction('networkPair', {
    host: '127.0.0.1', port: world.mainPort, code: codeRes.code,
    username: username || 'sara', password: password || 'sara123',
    deviceName: 'جهاز سارة'
  }, {});
  return { code: codeRes.code, res };
}

async function stopMain(world) {
  await world.main.shutdown();
}
async function restartMain(world) {
  const main2 = world.track(createNetwork({
    db: world.db, userDataDir: world.mainDir, appVersion: VERSION,
    port: world.mainPort, discoveryPort: 0, monitorMs: 60000
  }));
  await main2.init();
  assert.equal(main2.status(ADMIN_CTX).serverRunning, true);
  world.main = main2;
  return main2;
}

/* ---------- قواعد نقية ---------- */

test('network-rules: create-only والرسائل العربية', () => {
  assert.equal(Rules.CREATE_ONLY_ACTIONS.length, 19);
  assert.equal(Rules.isCreateOnly('saveParty', { item: { name: 'x' } }), true);
  assert.equal(Rules.isCreateOnly('saveParty',
    { item: { id: 'tmp-abc', name: 'x' } }), true);
  assert.equal(Rules.isCreateOnly('saveParty',
    { item: { id: 'real-id', name: 'x' } }), false);
  assert.equal(Rules.payloadRecordId('saveVoucher', { tx: { id: 'v1' } }), 'v1');
  assert.equal(Rules.offlineForbiddenReason('saveParty', { item: {} }), null);
  assert.match(Rules.offlineForbiddenReason('deleteMovement', {}), /الحذف/);
  assert.match(Rules.offlineForbiddenReason('billingApprovalStatus', {}), /الاعتماد/);
  assert.match(Rules.offlineForbiddenReason('addAttachment', {}), /المرفقات/);
  assert.match(Rules.offlineForbiddenReason('saveManualEntry', {}), /القيود المحاسبية/);
  assert.match(Rules.offlineForbiddenReason('saveSettings', {}), /الإعدادات/);
  assert.equal(isPrivateAddress('192.168.1.5'), true);
  assert.equal(isPrivateAddress('8.8.8.8'), false);
  assert.equal(isPrivateAddress('::ffff:10.0.0.2'), true);
  assert.equal(isPrivateAddress('172.32.0.1'), false);
});

/* ---------- اقتران ---------- */

test('اقتران ناجح: جهاز يتنشئ والرمز استعمال واحد', async (t) => {
  const w = await makeWorld(t);
  const { code, res } = await pair(t, w);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.connected, true);
  assert.equal(res.user.username, 'sara');
  const st = w.main.status(ADMIN_CTX);
  assert.equal(st.devices.length, 1);
  assert.equal(st.devices[0].userName, 'سارة الموظفة');
  assert.equal(st.devices[0].revoked, false);
  assert.ok(!JSON.stringify(st).includes('tokenHash'));
  assert.ok(w.db.audit.some(a => a.action === 'network_pair'));
  assert.ok(w.db.audit.some(a => a.action === 'network_login'));
  /* نفس الرمز تاني يفشل */
  const client2 = w.track(createNetwork({
    db: makeFakeDb(), userDataDir: path.join(w.root, 'c2'),
    appVersion: VERSION, port: 0, discoveryPort: 0, monitorMs: 60000
  }));
  await client2.init();
  const again = await client2.localAction('networkPair', {
    host: '127.0.0.1', port: w.mainPort, code,
    username: 'sara', password: 'sara123', deviceName: 'جهاز تاني'
  }, {});
  assert.equal(again.ok, false);
  assert.match(again.error, /رمز الاقتران/);
});

test('اقتران فاشل: رمز غلط وباسورد غلط وحد محاولات يلغي الرمز', async (t) => {
  const w = await makeWorld(t);
  const codeRes = await w.main.localAction('networkPairingCode', {}, ADMIN_CTX);
  const wrongCode = await w.client.localAction('networkPair', {
    host: '127.0.0.1', port: w.mainPort, code: 'ZZZZZZZZZZ',
    username: 'sara', password: 'sara123'
  }, {});
  assert.equal(wrongCode.ok, false);
  assert.match(wrongCode.error, /رمز الاقتران غلط/);
  const wrongPw = await w.client.localAction('networkPair', {
    host: '127.0.0.1', port: w.mainPort, code: codeRes.code,
    username: 'sara', password: 'غلط'
  }, {});
  assert.equal(wrongPw.ok, false);
  assert.match(wrongPw.error, /باسورد المستخدم غلط/);
  /* 3 محاولات غلط كمان = الحد، فيتلغي الرمز الصح نفسه */
  for (let i = 0; i < 3; i++) {
    await w.client.localAction('networkPair', {
      host: '127.0.0.1', port: w.mainPort, code: 'YYYYYYYYYY',
      username: 'sara', password: 'sara123'
    }, {});
  }
  const afterLimit = await w.client.localAction('networkPair', {
    host: '127.0.0.1', port: w.mainPort, code: codeRes.code,
    username: 'sara', password: 'sara123'
  }, {});
  assert.equal(afterLimit.ok, false);
  assert.match(afterLimit.error, /منتهي|مش موجود/);
});

test('رمز اقتران منتهي الصلاحية يترفض', async (t) => {
  const w = await makeWorld(t, { pairingTtlMs: 30 });
  const codeRes = await w.main.localAction('networkPairingCode', {}, ADMIN_CTX);
  await new Promise(r => setTimeout(r, 60));
  const res = await w.client.localAction('networkPair', {
    host: '127.0.0.1', port: w.mainPort, code: codeRes.code,
    username: 'sara', password: 'sara123'
  }, {});
  assert.equal(res.ok, false);
  assert.match(res.error, /منتهي/);
});

test('رفض دخول المدير عبر الشبكة في الاقتران والدخول', async (t) => {
  const w = await makeWorld(t);
  const codeRes = await w.main.localAction('networkPairingCode', {}, ADMIN_CTX);
  const res = await w.client.localAction('networkPair', {
    host: '127.0.0.1', port: w.mainPort, code: codeRes.code,
    username: 'admin', password: 'whatever'
  }, {});
  assert.equal(res.ok, false);
  assert.match(res.error, /دخول المدير عبر الشبكة ممنوع/);
  /* رمز الاقتران للمدير المحلي بس */
  const noAdmin = await w.main.localAction('networkPairingCode', {},
    { isAdmin: false });
  assert.equal(noAdmin.ok, false);
});

test('اكتشاف UDP unicast على loopback يرجع الرئيسي', async (t) => {
  /* بعض بيئات الاختبار تمنع إرسال UDP أصلًا (EPERM) — العقد: إن أمكن */
  const dgram = require('dgram');
  const udpWorks = await new Promise((resolve) => {
    const probe = dgram.createSocket('udp4');
    probe.on('error', () => resolve(false));
    probe.bind(0, '127.0.0.1', () => {
      probe.send(Buffer.from('x'), probe.address().port, '127.0.0.1',
        (err) => { probe.close(); resolve(!err); });
    });
  });
  if (!udpWorks) return t.skip('UDP ممنوع في بيئة الاختبار دي');
  const w = await makeWorld(t);
  const discoveryPort = w.main.status(ADMIN_CTX).discoveryPort;
  assert.ok(discoveryPort > 0);
  /* 26.1.1 (ن4): الاكتشاف صامت من غير إثبات — لازم رمز اقتران نشط */
  const codeRes = await w.main.localAction('networkPairingCode', {}, ADMIN_CTX);
  assert.equal(codeRes.ok, true, codeRes.error);
  const res = await w.client.localAction('networkDiscover',
    { host: '127.0.0.1', port: discoveryPort, timeoutMs: 600,
      code: codeRes.code }, {});
  assert.equal(res.ok, true);
  assert.equal(res.servers.length, 1);
  assert.equal(res.servers[0].deviceName, 'جهاز المدير');
  assert.equal(res.servers[0].version, VERSION);
  assert.equal(res.servers[0].port, w.mainPort);
});

/* ---------- متصل ---------- */

test('تمرير متصل باسم الموظف وبصلاحياته', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  const res = await w.client.intercept('saveVoucher',
    { tx: { amount: 500, kind: 'receipt' } });
  assert.equal(res.ok, true, res.error);
  assert.equal(w.db.transactions.length, 1);
  assert.equal(w.db.transactions[0].voucherNo, 'RV-0001');
  assert.equal(w.db.handleLog.at(-1).userId, 'emp1');
  assert.equal(res.state.settings.currentUser.id, 'emp1');
  /* أكشن محلي يرجع null فيتنفذ على الجهاز نفسه */
  assert.equal(await w.client.intercept('setUiZoom', { zoom: 1.2 }), null);
  assert.equal(await w.client.intercept('networkStatus', {}), null);
  /* صلاحيات: عمر ما عندوش سندات */
  const client2 = w.track(createNetwork({
    db: makeFakeDb(), userDataDir: path.join(w.root, 'omar'),
    appVersion: VERSION, port: 0, discoveryPort: 0, monitorMs: 60000
  }));
  await client2.init();
  const p2 = await pair(t, w, 'omar', 'omar123', client2);
  assert.equal(p2.res.ok, true, p2.res.error);
  const denied = await client2.intercept('saveVoucher',
    { tx: { amount: 10 } });
  assert.equal(denied.ok, false);
  assert.match(denied.error, /صلاحية/);
});

test('اختلاف الإصدار يمنع الاقتران والكتابة والمزامنة', async (t) => {
  const w = await makeWorld(t, { clientVersion: '26.0.7' });
  const { res } = await pair(t, w);
  assert.equal(res.ok, false);
  assert.match(res.error, /حدّث الجهازين لنفس الإصدار/);

  const w2 = await makeWorld(t);
  await pair(t, w2);
  await w2.client.shutdown();
  /* نفس جهاز الموظف بعد تحديث الرئيسي وحده: قراءة بس، كتابة ممنوعة */
  const oldClient = w2.track(createNetwork({
    db: makeFakeDb(), userDataDir: w2.clientDir, appVersion: '26.0.7',
    port: 0, discoveryPort: 0, monitorMs: 60000
  }));
  await oldClient.init();
  const login = await oldClient.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(login.ok, true, login.error);
  const write = await oldClient.intercept('saveVoucher',
    { tx: { amount: 100 } });
  assert.equal(write.ok, false);
  assert.match(write.error, /حدّث الجهازين لنفس الإصدار/);
  assert.equal(w2.db.transactions.length, 0);
});

/* ---------- غياب الرئيسي ---------- */

test('غياب: دخول أوفلاين، create-only يتصدر مشفرًا، والممنوع يترفض', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  await stopMain(w);
  await w.client.intercept('logout', {});

  const wrong = await w.client.intercept('login',
    { userId: 'emp1', password: 'غلط' });
  assert.equal(wrong.ok, false);
  const login = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(login.ok, true, login.error);
  assert.equal(login.connected, false);
  assert.equal(login.state.settings.currentUser.id, 'emp1');

  const party = await w.client.intercept('saveParty',
    { item: { name: 'مورد سري جدًا', kind: 'supplier' } });
  assert.equal(party.ok, true, party.error);
  assert.equal(party.queued, true);
  assert.match(party.tempId, /^tmp-/);
  const voucher = await w.client.intercept('saveVoucher',
    { tx: { amount: 777123, partyId: party.tempId, kind: 'payment' } });
  assert.equal(voucher.ok, true, voucher.error);
  assert.equal(voucher.outboxPending, 2);
  /* اللقطة المتفائلة فيها الجهة المؤقتة عشان الربط يظهر */
  assert.ok(voucher.state.parties.some(p => p.id === party.tempId));

  /* التشفير على القرص: لا اسم ولا مبلغ ظاهر */
  const outboxRaw = fs.readFileSync(
    path.join(w.clientDir, 'network-outbox.enc.json'), 'utf8');
  const snapshotRaw = fs.readFileSync(
    path.join(w.clientDir, 'network-snapshot.enc.json'), 'utf8');
  assert.ok(!outboxRaw.includes('مورد سري'));
  assert.ok(!outboxRaw.includes('777123'));
  assert.ok(!snapshotRaw.includes('مورد سري'));

  /* تعديل/حذف/اعتماد/إعدادات/مرفق/قيد ممنوعة أوفلاين */
  for (const [action, data] of [
    ['saveParty', { item: { id: 'real-1', name: 'تعديل' } }],
    ['deleteMovement', { id: 'real-1' }],
    ['cancelVoucher', { id: 'real-1' }],
    ['billingApprovalStatus', { id: 'b1', status: 'approved' }],
    ['saveSettings', {}],
    ['addAttachment', { item: {} }],
    ['saveManualEntry', { item: {} }]
  ]) {
    const r = await w.client.intercept(action, data);
    assert.equal(r.ok, false, action);
    assert.ok(r.error.length > 10, action);
  }
  const list = await w.client.localAction('networkOutboxList', {}, {});
  assert.equal(list.items.length, 2);
  assert.equal(list.outboxPending, 2);
});

test('getState قبل أي لقطة يرجع حالة دنيا بشاشة الدخول', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  await w.client.shutdown();
  fs.unlinkSync(path.join(w.clientDir, 'network-snapshot.enc.json'));
  const client2 = w.track(createNetwork({
    db: makeFakeDb(), userDataDir: w.clientDir, appVersion: VERSION,
    port: 0, discoveryPort: 0, monitorMs: 60000
  }));
  await client2.init();
  const res = await client2.intercept('getState', {});
  assert.equal(res.ok, true);
  assert.equal(res.state.settings.hasOpenPassword, true);
  assert.equal(res.state.settings.users.length, 1);
  assert.equal(res.state.settings.users[0].username, 'sara');
  assert.equal(res.state.settings.currentUser, null);
});

/* ---------- عودة ودمج ---------- */

test('عودة الرئيسي: دمج بأرقام نهائية وربط مرجع tmp', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  await stopMain(w);
  await w.client.intercept('logout', {});
  await w.client.intercept('login', { userId: 'emp1', password: 'sara123' });
  const party = await w.client.intercept('saveParty',
    { item: { name: 'مورد أوفلاين', kind: 'supplier' } });
  await w.client.intercept('saveVoucher',
    { tx: { amount: 2500, partyId: party.tempId, voucherNo: 'TMP-9' } });

  await restartMain(w);
  const sync = await w.client.localAction('networkSyncNow', {}, {});
  assert.equal(sync.ok, true, sync.error);
  assert.equal(sync.merged, 2);
  assert.equal(sync.outboxPending, 0);
  assert.equal(w.db.parties.length, 1);
  assert.equal(w.db.parties[0].code, 'EMP-0001');
  assert.ok(!w.db.parties[0].id.startsWith('tmp-'));
  assert.equal(w.db.transactions.length, 1);
  assert.equal(w.db.transactions[0].partyId, w.db.parties[0].id);
  assert.equal(w.db.transactions[0].voucherNo, 'RV-0001'); /* نهائي مش TMP-9 */
  assert.ok(w.db.audit.filter(a => a.action === 'network_merge').length >= 2);
  assert.ok(sync.state.parties.some(p => p.id === w.db.parties[0].id));
  assert.equal(w.client.status({}).lastSyncAt, sync.lastSyncAt);
});

test('إعادة إرسال بعد دمج بلا تكرار (idempotency)', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  await stopMain(w);
  await w.client.intercept('logout', {});
  await w.client.intercept('login', { userId: 'emp1', password: 'sara123' });
  await w.client.intercept('saveVoucher', { tx: { amount: 900 } });
  const outboxBackup = fs.readFileSync(
    path.join(w.clientDir, 'network-outbox.enc.json'));
  await restartMain(w);
  const sync = await w.client.localAction('networkSyncNow', {}, {});
  assert.equal(sync.merged, 1);
  assert.equal(w.db.transactions.length, 1);
  /* محاكاة كراش قبل حفظ حذف العنصر: نرجع نسخة الصادر ونعيد التشغيل */
  await w.client.shutdown();
  fs.writeFileSync(path.join(w.clientDir, 'network-outbox.enc.json'),
    outboxBackup);
  const client2 = w.track(createNetwork({
    db: makeFakeDb(), userDataDir: w.clientDir, appVersion: VERSION,
    port: 0, discoveryPort: 0, monitorMs: 60000
  }));
  await client2.init();
  const login = await client2.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(login.ok, true, login.error);
  assert.equal(login.outboxPending, 0); /* اتزامن تلقائيًا عند الدخول */
  assert.equal(w.db.transactions.length, 1); /* بلا تكرار */
});

test('انقطاع بعد دمج جزئي ثم استكمال بلا تكرار ولا فقد', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  await stopMain(w);
  await w.client.intercept('logout', {});
  await w.client.intercept('login', { userId: 'emp1', password: 'sara123' });
  for (const amount of [100, 200, 300])
    await w.client.intercept('saveVoucher', { tx: { amount } });
  const list = await w.client.localAction('networkOutboxList', {}, {});
  assert.equal(list.items.length, 3);

  await restartMain(w);
  /* أول عنصر اندمج فعلًا على الرئيسي قبل ما الاتصال يقطع */
  const device = w.main._internals.devices()[0];
  const first = list.items[0];
  const mergedFirst = w.main._internals.processSyncItem(device,
    { id: 'emp1', name: 'سارة الموظفة' },
    { key: first.key, action: first.action, data: first.data,
      tempId: first.tempId, createdAt: first.createdAt });
  assert.equal(mergedFirst.status, 'merged');
  assert.equal(w.db.transactions.length, 1);

  const sync = await w.client.localAction('networkSyncNow', {}, {});
  assert.equal(sync.ok, true, sync.error);
  assert.equal(sync.merged, 3);
  assert.equal(w.db.transactions.length, 3);
  assert.deepEqual(w.db.transactions.map(x => x.amount).sort(),
    [100, 200, 300]);
  assert.equal(new Set(w.db.transactions.map(x => x.voucherNo)).size, 3);
});

test('إعادة تشغيل العميل تحفظ الصادر', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  await stopMain(w);
  await w.client.intercept('logout', {});
  await w.client.intercept('login', { userId: 'emp1', password: 'sara123' });
  await w.client.intercept('saveVoucher', { tx: { amount: 4321 } });
  await w.client.shutdown();

  const client2 = w.track(createNetwork({
    db: makeFakeDb(), userDataDir: w.clientDir, appVersion: VERSION,
    port: 0, discoveryPort: 0, monitorMs: 60000
  }));
  await client2.init();
  assert.equal(client2.status({}).outboxPending, 1); /* قبل الدخول حتى */
  const login = await client2.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(login.ok, true, login.error);
  assert.equal(login.connected, false);
  const list = await client2.localAction('networkOutboxList', {}, {});
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].data.tx.amount, 4321);
});

/* ---------- تعارضات ---------- */

test('تعارض لقائمة المدير فقط، وقبول بعد إصلاح ورفض', async (t) => {
  const w = await makeWorld(t);
  /* جهة موجودة على الرئيسي بنفس الاسم اللي هيتدخل أوفلاين */
  w.db.parties.push({ id: 'p-existing', name: 'مورد مكرر',
    kind: 'supplier', code: 'EMP-0009' });
  await pair(t, w);
  await stopMain(w);
  await w.client.intercept('logout', {});
  await w.client.intercept('login', { userId: 'emp1', password: 'sara123' });
  const dupQueue = await w.client.intercept('saveParty',
    { item: { name: 'مورد مكرر', kind: 'supplier' } });
  assert.equal(dupQueue.confirmationType, 'duplicate',
    '26.1.4: التكرار يتحذر قبل الصادر');
  const confirmedDup = await w.client.intercept('saveParty',
    { confirmDuplicate: true,
      item: { name: 'مورد مكرر', kind: 'supplier' } });
  assert.equal(confirmedDup.queued, true, confirmedDup.error);
  await w.client.intercept('saveVoucher', { tx: { amount: 600 } });

  await restartMain(w);
  w.db.failVouchers = true; /* الفترة مقفلة وقت الدمج */
  const sync = await w.client.localAction('networkSyncNow', {}, {});
  assert.equal(sync.ok, true, sync.error);
  assert.equal(sync.conflicts, 2);
  assert.equal(sync.outboxConflicts, 2);
  assert.equal(w.db.transactions.length, 0);

  /* التعارضات للمدير بس في status */
  assert.equal(w.main.status({ isAdmin: false }).conflicts.length, 0);
  const conflicts = w.main.status(ADMIN_CTX).conflicts;
  assert.equal(conflicts.length, 2);
  const partyConflict = conflicts.find(c => c.action === 'saveParty');
  const voucherConflict = conflicts.find(c => c.action === 'saveVoucher');
  assert.match(partyConflict.reason, /موجود أصلًا/);
  assert.match(voucherConflict.reason, /الفترة مقفلة/);
  assert.equal(voucherConflict.payload.tx.amount, 600);
  assert.ok(w.db.audit.some(a => a.action === 'network_conflict'));

  /* قبول السند بعد فتح الفترة يندمج برقم نهائي */
  w.db.failVouchers = false;
  const accept = await w.main.localAction('networkConflictResolve',
    { key: voucherConflict.key, decision: 'accept' }, ADMIN_CTX);
  assert.equal(accept.ok, true, accept.error);
  assert.equal(w.db.transactions.length, 1);
  assert.equal(w.db.transactions[0].voucherNo, 'RV-0001');
  assert.equal(w.db.syncGet(voucherConflict.key).status, 'merged');
  assert.equal(w.db.syncGet(voucherConflict.key).resolvedBy, 'admin');

  /* 26.1.5: قبول المدير للجهة المكررة تأكيد صريح يدمجها مرة. */
  const acceptDup = await w.main.localAction('networkConflictResolve',
    { key: partyConflict.key, decision: 'accept' }, ADMIN_CTX);
  assert.equal(acceptDup.ok, true, acceptDup.error);
  assert.equal(w.db.syncGet(partyConflict.key).status, 'merged');
  assert.equal(w.db.parties.filter(p => p.name === 'مورد مكرر').length, 2);
  assert.ok(w.db.audit.some(a => a.action === 'network_conflict_accept'));

  /* مزامنة العميل التالية تنظف التعارضات المحسومة محليًا */
  const sync2 = await w.client.localAction('networkSyncNow', {}, {});
  assert.equal(sync2.ok, true, sync2.error);
  assert.equal(sync2.outboxConflicts, 0);
});

/* ---------- إلغاء جهاز وفك ربط ---------- */

test('إلغاء جهاز يمنع الطلبات والدخول', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  const deviceId = w.main.status(ADMIN_CTX).devices[0].id;
  const revoke = await w.main.localAction('networkRevokeDevice',
    { deviceId }, ADMIN_CTX);
  assert.equal(revoke.ok, true, revoke.error);
  assert.ok(w.db.audit.some(a => a.action === 'network_revoke'));
  const write = await w.client.intercept('saveVoucher',
    { tx: { amount: 100 } });
  assert.equal(write.ok, false);
  assert.match(write.error, /لغى ربط الجهاز/);
  assert.equal(w.db.transactions.length, 0);
  await w.client.intercept('logout', {});
  const login = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  /* الرئيسي متاح ورفض، فلا دخول أوفلاين صامت بعد الإلغاء */
  assert.equal(login.ok, false);
  assert.match(login.error, /لغى ربط الجهاز/);
});

test('فك الربط ممنوع وفي صادر مستني، ومسموح بعد المزامنة', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  await stopMain(w);
  await w.client.intercept('logout', {});
  await w.client.intercept('login', { userId: 'emp1', password: 'sara123' });
  await w.client.intercept('saveVoucher', { tx: { amount: 111 } });
  const blocked = await w.client.localAction('networkDisconnect', {}, {});
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /صندوق الصادر/);
  await restartMain(w);
  const sync = await w.client.localAction('networkSyncNow', {}, {});
  assert.equal(sync.merged, 1);
  const done = await w.client.localAction('networkDisconnect', {}, {});
  assert.equal(done.ok, true, done.error);
  assert.equal(done.mode, 'single');
  assert.equal(w.main.status(ADMIN_CTX).devices[0].revoked, true);
  assert.equal(await w.client.intercept('saveVoucher',
    { tx: { amount: 1 } }), null); /* وضع جهاز واحد: محلي */
});


test('مراقبة الاتصال: عودة الرئيسي دخول صامت ومزامنة تلقائية', async (t) => {
  const w = await makeWorld(t, { clientMonitorMs: 200 });
  await pair(t, w);
  await stopMain(w);
  await w.client.intercept('logout', {});
  await w.client.intercept('login', { userId: 'emp1', password: 'sara123' });
  await w.client.intercept('saveVoucher', { tx: { amount: 314 } });
  assert.equal(w.client.status({}).connected, false);
  await restartMain(w);
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline &&
      !(w.client.status({}).connected &&
        w.client.status({}).outboxPending === 0))
    await new Promise(r => setTimeout(r, 150));
  assert.equal(w.client.status({}).connected, true);
  assert.equal(w.client.status({}).outboxPending, 0);
  assert.equal(w.db.transactions.length, 1);
  assert.equal(w.db.transactions[0].amount, 314);
});

test('نفس مفتاح المزامنة بحمولة مختلفة رفض أمني لا يمس الأصلي', async (t) => {
  const w = await makeWorld(t);
  await pair(t, w);
  const device = w.main._internals.devices()[0];
  const user = { id: 'emp1', name: 'سارة الموظفة' };
  const item = { key: 'key-1', action: 'saveVoucher',
    data: { tx: { id: 'tmp-aaa', amount: 100 } }, tempId: 'tmp-aaa' };
  const first = w.main._internals.processSyncItem(device, user, item);
  assert.equal(first.status, 'merged');
  const tampered = w.main._internals.processSyncItem(device, user,
    { key: 'key-1', action: 'saveVoucher',
      data: { tx: { id: 'tmp-aaa', amount: 999999 } }, tempId: 'tmp-aaa' });
  assert.equal(tampered.status, 'rejected');
  assert.match(tampered.reason, /رفض أمني/);
  assert.equal(w.db.transactions.length, 1);
  assert.equal(w.db.transactions[0].amount, 100);
  assert.equal(w.db.syncGet('key-1').status, 'merged');
});
