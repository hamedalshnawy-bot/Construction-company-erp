'use strict';
/*
 * اختبارات شبكة 26.1.2 — بنود تقرير مراجعة 26.1.1:
 * ج1 إبلاغ عدد عناصر الصادر المعلقة (outboxPending، عدد فقط بلا
 *    محتوى) من الموظف للرئيسي مع ping/login/sync/action، ويظهر
 *    في status.devices مع outboxReportedAt، والقيمة الفاسدة تُتجاهل.
 * ج3 حفظ مجمّع لملف الأجهزة: touchDevice لا يكتب مع كل طلب،
 *    والحفظ يحدث دوريًا وعند الإيقاف/الإلغاء/الاقتران/تغيّر العدد.
 * ج4 دوال نقية مستخرجة إلى src/main/network-helpers.js بلا تغيير سلوك.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const networkModule = require('../src/main/network');
const helpers = require('../src/main/network-helpers');
const { createNetwork } = networkModule;

const ADMIN_CTX = { isAdmin: true, userId: 'admin' };
const VERSION = '26.2.4';

function makeFakeDb() {
  const users = [
    { id: 'emp1', name: 'سارة الموظفة', username: 'sara', role: 'user',
      password: 'sara123', permissions: { vouchers: true, parties: true } }
  ];
  const db = {
    users, parties: [], transactions: [], projects: [],
    audit: [], sync: new Map(), idmap: new Map(), voucherSeq: 0,
    hook: null,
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
      const me = users.find(u => u.id === userId);
      if (userId !== 'admin' && !me)
        return { ok: false, error: 'مستخدم مش موجود' };
      if (action === 'saveVoucher' || action === 'saveTransfer') {
        if (db.hook) db.hook(action);
        const tx = Object.assign({}, data.tx || {});
        if (!(Number(tx.amount) > 0))
          return { ok: false, error: 'المبلغ لازم يكون أكبر من صفر' };
        if (!tx.id) tx.id = crypto.randomUUID();
        if (!tx.voucherNo)
          tx.voucherNo = 'RV-' + String(++db.voucherSeq).padStart(4, '0');
        const idx = db.transactions.findIndex(t => t.id === tx.id);
        if (idx >= 0) db.transactions[idx] = tx; else db.transactions.push(tx);
        return { ok: true, state: db.stateAs(userId) };
      }
      return { ok: false, error: 'أكشن مش مدعوم في الـfake: ' + action };
    },
    getStateAs(userId) { return db.stateAs(userId); },
    verifyLogin(userId, password) {
      const me = users.find(u => u.id === userId);
      if (!me || me.password !== password)
        return { ok: false, error: 'باسورد المستخدم غلط' };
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-net-2612-'));
  const mainDir = path.join(root, 'main');
  const clientDir = path.join(root, 'client');
  const db = makeFakeDb();
  const instances = [];
  const track = (net) => { instances.push(net); return net; };
  const main = track(createNetwork({
    db, userDataDir: mainDir, appVersion: VERSION,
    port: 0, discoveryPort: 0, monitorMs: extra.monitorMs || 60000,
    deviceSaveMs: extra.deviceSaveMs, now: extra.now
  }));
  const client = track(createNetwork({
    db: makeFakeDb(), userDataDir: clientDir, appVersion: VERSION,
    port: 0, discoveryPort: 0, monitorMs: extra.monitorMs || 60000,
    now: extra.now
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
    mainPort: main.status(ADMIN_CTX).port,
    mainFile: path.join(mainDir, 'network-main.json') };
}

async function pair(world) {
  const codeRes = await world.main.localAction(
    'networkPairingCode', {}, ADMIN_CTX);
  assert.equal(codeRes.ok, true, codeRes.error);
  const res = await world.client.localAction('networkPair', {
    host: '127.0.0.1', port: world.mainPort, code: codeRes.code,
    username: 'sara', password: 'sara123', deviceName: 'جهاز سارة'
  }, {});
  assert.equal(res.ok, true, res.error);
  return res;
}

const deviceOf = (world) => world.main.status(ADMIN_CTX).devices[0];
const fileDevice = (world) =>
  JSON.parse(fs.readFileSync(world.mainFile, 'utf8')).devices[0];

async function waitFor(fn, label) {
  const deadline = Date.now() + 3000;
  for (;;) {
    if (fn()) return;
    if (Date.now() > deadline) assert.fail('timeout: ' + label);
    await new Promise(r => setTimeout(r, 25));
  }
}

/* طلب /api خام موثّق بتوكن الجهاز المقترن — للتحكم في outboxPending
 * المُرسل (قيم فاسدة/محددة) زي ما عميل قديم أو تالف ممكن يبعت. */
function rawApi(world, payload) {
  const config = JSON.parse(fs.readFileSync(
    path.join(world.clientDir, 'network.json'), 'utf8'));
  const key = networkModule.apiKeyFromToken(config.token);
  const envelope = Object.assign({
    version: VERSION, ts: Date.now(), nonce: crypto.randomUUID()
  }, payload);
  const body = Buffer.from(JSON.stringify({
    deviceId: config.deviceId,
    enc: networkModule.encryptJson(key, envelope)
  }), 'utf8');
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: world.mainPort, path: '/api',
      method: 'POST',
      headers: { 'Content-Type': 'application/json',
        'Content-Length': body.length }
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(json.enc ? networkModule.decryptJson(key, json.enc) : json);
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

/* ---------- ج4: الدوال المستخرجة ---------- */

test('ج4: helpers نقية ونفس مراجع network.js بلا تغيير سلوك', () => {
  assert.equal(networkModule.isPrivateAddress, helpers.isPrivateAddress);
  assert.equal(networkModule.pairingKey, helpers.pairingKey);
  assert.equal(networkModule.generatePairingCode,
    helpers.generatePairingCode);
  assert.equal(networkModule.normalizePairingCode,
    helpers.normalizePairingCode);
  assert.equal(networkModule.stableStringify, helpers.stableStringify);
  assert.equal(networkModule._test.resolveBindAddress,
    helpers.resolveBindAddress);
  assert.equal(networkModule._test.validOutboxPending,
    helpers.validOutboxPending);
  assert.equal(helpers.DEVICE_SAVE_INTERVAL_MS, 60000);
  assert.equal(networkModule._test.DEVICE_SAVE_INTERVAL_MS, 60000);

  for (const ok of ['127.0.0.1', '10.0.0.5', '172.16.0.1', '172.31.255.1',
      '192.168.1.10', '169.254.1.1', '::1', '::ffff:192.168.1.2',
      'fe80::1', 'fd00::1'])
    assert.equal(helpers.isPrivateAddress(ok), true, ok);
  for (const bad of ['', null, '8.8.8.8', '172.32.0.1', '192.169.1.1',
      'example.com', '999.1.1.1', '2001:4860::8888'])
    assert.equal(helpers.isPrivateAddress(bad), false, String(bad));

  assert.equal(helpers.normalizePairingCode('abcd-2345-ef'), 'ABCD2345EF');
  const stream = [255, 248, 0, 1, 30, 31, 62, 247, 5, 6, 7, 8];
  let offset = 0;
  const code = helpers.generatePairingCode((n) => {
    const chunk = stream.slice(offset, offset + n);
    offset += chunk.length;
    return Buffer.from(chunk);
  });
  assert.equal(code, [0, 1, 30, 0, 0, 30, 5, 6, 7, 8]
    .map(i => helpers.PAIRING_CODE_ALPHABET[i]).join(''));
  const expectedKey = crypto.pbkdf2Sync('ABCD2345EF',
    'construction-erp-pairing-v1', helpers.PAIRING_PBKDF2_ITERATIONS,
    32, 'sha256');
  assert.deepEqual(helpers.pairingKey('abcd-2345-ef'), expectedKey);

  assert.equal(helpers.resolveBindAddress('', []).address, '127.0.0.1');
  assert.equal(helpers.resolveBindAddress('192.168.99.99',
    ['192.168.1.10']).fallback, true);
  assert.equal(helpers.stableStringify({ b: 1, a: [2, { d: 4, c: 3 }] }),
    '{"a":[2,{"c":3,"d":4}],"b":1}');

  assert.equal(helpers.validOutboxPending(0), 0);
  assert.equal(helpers.validOutboxPending(7), 7);
  for (const bad of [-1, 1.5, '3', null, undefined, NaN, Infinity, {}, []])
    assert.equal(helpers.validOutboxPending(bad), null, String(bad));
});

/* ---------- ج1: إبلاغ العدد ---------- */

test('ج1: login وaction يبلّغان العدد ويظهر في devices مع الوقت', async (t) => {
  let fakeNow = Date.now();
  const w = await makeWorld(t, { now: () => fakeNow });
  await pair(w); /* الاقتران يعقبه login فوري يبلّغ 0 */
  let device = deviceOf(w);
  assert.equal(device.outboxPending, 0);
  assert.equal(device.outboxReportedAt, new Date(fakeNow).toISOString());
  /* أول إبلاغ تغيّر قيمة: محفوظ في الملف فورًا، والاقتران نفسه فوري */
  assert.equal(fileDevice(w).outboxPending, 0);
  assert.equal(fileDevice(w).outboxReportedAt, device.outboxReportedAt);
  /* لا محتوى صادر في قائمة الأجهزة — عدد ووقت بس */
  assert.deepEqual(Object.keys(device).sort(), [
    'createdAt', 'id', 'lastSeenAt', 'name', 'outboxPending',
    'outboxReportedAt', 'revoked', 'userId', 'userName'
  ].sort());

  fakeNow += 60 * 1000;
  const action = await w.client.intercept('saveVoucher',
    { tx: { amount: 100, kind: 'receipt' } });
  assert.equal(action.ok, true, action.error);
  device = deviceOf(w);
  assert.equal(device.outboxPending, 0);
  assert.equal(device.outboxReportedAt, new Date(fakeNow).toISOString());
});

test('ج1: إبلاغ خام صالح يظهر ويُحفظ فورًا، والفاسد يُتجاهل', async (t) => {
  let fakeNow = Date.now();
  const w = await makeWorld(t, { now: () => fakeNow });
  await pair(w);

  fakeNow += 60 * 1000;
  const pong = await rawApi(w, { type: 'ping', ts: fakeNow,
    outboxPending: 7 });
  assert.equal(pong.ok, true);
  let device = deviceOf(w);
  assert.equal(device.outboxPending, 7);
  assert.equal(device.outboxReportedAt, new Date(fakeNow).toISOString());
  /* تغيّرت القيمة 0→7: حفظ فوري في الملف */
  assert.equal(fileDevice(w).outboxPending, 7);
  assert.equal(fileDevice(w).outboxReportedAt, device.outboxReportedAt);

  /* نفس القيمة تاني: وقت الإبلاغ يتحدث في الذاكرة، والملف ما يتكتبش */
  const fileBefore = fs.readFileSync(w.mainFile);
  fakeNow += 60 * 1000;
  await rawApi(w, { type: 'ping', ts: fakeNow, outboxPending: 7 });
  device = deviceOf(w);
  assert.equal(device.outboxPending, 7);
  assert.equal(device.outboxReportedAt, new Date(fakeNow).toISOString());
  assert.deepEqual(fs.readFileSync(w.mainFile), fileBefore);

  /* قيم فاسدة: تُتجاهل، آخر قيمة ووقتها زي ما هما */
  for (const bad of [-1, 2.5, '9', null, true, { n: 9 }]) {
    fakeNow += 1000;
    const res = await rawApi(w, { type: 'ping', ts: fakeNow,
      outboxPending: bad });
    assert.equal(res.ok, true);
    device = deviceOf(w);
    assert.equal(device.outboxPending, 7, JSON.stringify(bad));
    assert.notEqual(device.outboxReportedAt,
      new Date(fakeNow).toISOString(), JSON.stringify(bad));
  }
  /* من غير الحقل أصلًا (عميل قديم): لا تغيير */
  fakeNow += 1000;
  await rawApi(w, { type: 'ping', ts: fakeNow });
  assert.equal(deviceOf(w).outboxPending, 7);

  /* قيمة جديدة صالحة بعد الفاسد: تتسجل وتُحفظ فورًا */
  fakeNow += 60 * 1000;
  await rawApi(w, { type: 'ping', ts: fakeNow, outboxPending: 3 });
  assert.equal(deviceOf(w).outboxPending, 3);
  assert.equal(fileDevice(w).outboxPending, 3);
  assert.equal(fileDevice(w).outboxReportedAt,
    new Date(fakeNow).toISOString());
});

test('ج1: صادر أوفلاين يبلّغ عدده عند login/sync ثم يصفّر', async (t) => {
  const w = await makeWorld(t);
  await pair(w);
  await w.main.shutdown();
  await w.client.intercept('logout', {});
  const offline = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(offline.ok, true, offline.error);
  for (const amount of [1500, 2500]) {
    const queued = await w.client.intercept('saveVoucher',
      { tx: { amount, kind: 'payment' } });
    assert.equal(queued.queued, true);
  }
  assert.equal(w.client.status({}).outboxPending, 2);

  const main2 = w.track(createNetwork({
    db: w.db, userDataDir: w.mainDir, appVersion: VERSION,
    port: w.mainPort, discoveryPort: 0, monitorMs: 60000
  }));
  await main2.init();
  w.main = main2;
  /* أثناء دمج أول عنصر: الرئيسي شايف العدد المُبلَّغ 2 */
  const seenDuringSync = [];
  w.db.hook = () => seenDuringSync.push(deviceOf(w).outboxPending);
  const login = await w.client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(login.ok, true, login.error);
  assert.equal(w.db.transactions.length, 2);
  assert.equal(seenDuringSync[0], 2);
  /* بعد المزامنة وسحب الحالة: العدد صفر ووقت الإبلاغ موجود */
  const device = deviceOf(w);
  assert.equal(device.outboxPending, 0);
  assert.ok(device.outboxReportedAt);
  assert.equal(fileDevice(w).outboxPending, 0);
});

test('ج1: ping المراقبة الدوري يبلّغ العدد الحالي', async (t) => {
  const w = await makeWorld(t, { monitorMs: 40 });
  await pair(w);
  await rawApi(w, { type: 'ping', outboxPending: 9 });
  assert.equal(deviceOf(w).outboxPending, 9);
  /* ping المراقبة من العميل الحقيقي يرجّع العدد الفعلي (0) */
  await waitFor(() => deviceOf(w).outboxPending === 0,
    'monitor ping يبلّغ 0');
  assert.ok(deviceOf(w).outboxReportedAt);
});

/* ---------- ج3: الحفظ المجمّع ---------- */

test('ج3: touchDevice المتكرر لا يكتب كل مرة، والإيقاف يحفظ', async (t) => {
  let fakeNow = Date.now();
  const w = await makeWorld(t, { now: () => fakeNow });
  await pair(w);
  const fileBefore = fs.readFileSync(w.mainFile);
  const seenBefore = deviceOf(w).lastSeenAt;

  fakeNow += 3 * 60 * 1000;
  for (let i = 0; i < 5; i++) {
    const res = await w.client.intercept('getState', {});
    assert.equal(res.ok, true);
  }
  /* الذاكرة وstatus محدّثان فورًا، والملف ما اتكتبش ولا مرة */
  assert.equal(deviceOf(w).lastSeenAt, new Date(fakeNow).toISOString());
  assert.notEqual(deviceOf(w).lastSeenAt, seenBefore);
  assert.equal(deviceOf(w).outboxReportedAt,
    new Date(fakeNow).toISOString());
  assert.deepEqual(fs.readFileSync(w.mainFile), fileBefore);

  /* إيقاف الخادم: flush فوري، لا فقدان */
  await w.main.shutdown();
  assert.equal(fileDevice(w).lastSeenAt, new Date(fakeNow).toISOString());
  assert.equal(fileDevice(w).outboxReportedAt,
    new Date(fakeNow).toISOString());
});

test('ج3: إلغاء الجهاز يحفظ فورًا مع آخر ظهور المعلّق', async (t) => {
  let fakeNow = Date.now();
  const w = await makeWorld(t, { now: () => fakeNow });
  await pair(w);
  const fileBefore = fs.readFileSync(w.mainFile);

  fakeNow += 2 * 60 * 1000;
  const res = await w.client.intercept('getState', {});
  assert.equal(res.ok, true);
  assert.deepEqual(fs.readFileSync(w.mainFile), fileBefore);

  const revoked = await w.main.localAction('networkRevokeDevice',
    { deviceId: deviceOf(w).id }, ADMIN_CTX);
  assert.equal(revoked.ok, true, revoked.error);
  assert.equal(fileDevice(w).revoked, true);
  assert.equal(fileDevice(w).lastSeenAt, new Date(fakeNow).toISOString());
});

test('ج3: المؤقّت الدوري يحفظ المعلّق من غير إيقاف', async (t) => {
  let fakeNow = Date.now();
  const w = await makeWorld(t, { now: () => fakeNow, deviceSaveMs: 30 });
  await pair(w);

  fakeNow += 2 * 60 * 1000;
  const res = await w.client.intercept('getState', {});
  assert.equal(res.ok, true);
  assert.equal(deviceOf(w).lastSeenAt, new Date(fakeNow).toISOString());
  await waitFor(
    () => fileDevice(w).lastSeenAt === new Date(fakeNow).toISOString(),
    'الحفظ الدوري يكتب آخر ظهور');
});
