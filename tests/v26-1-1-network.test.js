'use strict';
/*
 * اختبارات شبكة 26.1.1 — بنود ن1–ن5:
 * ن3 PBKDF2 اقتران ≥210000 وتوليد رمز بـrejection sampling.
 * ن4 اكتشاف UDP صامت من غير إثبات (رمز اقتران نشط أو جهاز مقترن).
 * ن2 ربط خادم الرئيسي بعنوان LAN محدد افتراضيًا + loopback،
 *    و0.0.0.0 خيار متقدم صريح، وlastSeenAt يتحدث بطلبات موثقة.
 * ن1/ن5 إعادة تشفير الصادر واللقطة عند تغيير باسورد الموظف ذريًا
 *    مع rollback، واسترداد بالباسورد القديم من غير حذف ملف.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const dgram = require('dgram');
const networkModule = require('../src/main/network');
const { createNetwork, decryptFileJson, encryptFileJson } = networkModule;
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
    audit: [], sync: new Map(), idmap: new Map(), voucherSeq: 0,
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
      if (action === 'saveParty') {
        const item = Object.assign({}, data.item || {});
        if (!String(item.name || '').trim())
          return { ok: false, error: 'اكتب الاسم الأول' };
        if (!item.id) item.id = crypto.randomUUID();
        const idx = db.parties.findIndex(p => p.id === item.id);
        if (idx >= 0) db.parties[idx] = item; else db.parties.push(item);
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-net-2611-'));
  const mainDir = path.join(root, 'main');
  const clientDir = path.join(root, 'client');
  const db = makeFakeDb();
  const instances = [];
  const track = (net) => { instances.push(net); return net; };
  const main = track(createNetwork({
    db, userDataDir: mainDir, appVersion: VERSION,
    port: 0, discoveryPort: 0, monitorMs: 60000,
    bindAddress: extra.mainBindAddress, now: extra.now
  }));
  const client = track(createNetwork({
    db: makeFakeDb(), userDataDir: clientDir, appVersion: VERSION,
    port: 0, discoveryPort: 0, monitorMs: 60000, now: extra.now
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

async function pair(world, client) {
  const codeRes = await world.main.localAction(
    'networkPairingCode', {}, ADMIN_CTX);
  assert.equal(codeRes.ok, true, codeRes.error);
  assert.equal(codeRes.discoveryRequiresCode, true);
  /* مفتاح الاقتران ذاكرة خادم بس — ما يظهرش في أي رد للواجهة */
  assert.equal(codeRes.status.pairing.key, undefined);
  assert.ok(!JSON.stringify(codeRes).includes('"key"'));
  const res = await (client || world.client).localAction('networkPair', {
    host: '127.0.0.1', port: world.mainPort, code: codeRes.code,
    username: 'sara', password: 'sara123', deviceName: 'جهاز سارة'
  }, {});
  assert.equal(res.ok, true, res.error);
  return { code: codeRes.code, res };
}

async function queueOffline(world, amounts) {
  await world.main.shutdown();
  await world.client.intercept('logout', {});
  const login = await world.client.intercept('login',
    { userId: 'emp1', password: 'sara123' });
  assert.equal(login.ok, true, login.error);
  assert.equal(login.connected, false);
  for (const amount of amounts) {
    const r = await world.client.intercept('saveVoucher',
      { tx: { amount, kind: 'payment' } });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.queued, true);
  }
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

async function udpWorks() {
  return new Promise((resolve) => {
    const probe = dgram.createSocket('udp4');
    probe.on('error', () => resolve(false));
    probe.bind(0, '127.0.0.1', () => {
      probe.send(Buffer.from('x'), probe.address().port, '127.0.0.1',
        (err) => { probe.close(); resolve(!err); });
    });
  });
}

/* ---------- ن3: PBKDF2 + rejection sampling ---------- */

test('ن3: PBKDF2 الاقتران 210000 على الأقل ومفتاحه مطابق للاشتقاق', () => {
  const T = networkModule._test;
  assert.ok(T, 'module.exports._test موجود');
  assert.ok(T.PAIRING_PBKDF2_ITERATIONS >= 210000,
    'الدورات ' + T.PAIRING_PBKDF2_ITERATIONS);
  const expected = crypto.pbkdf2Sync('ABCD2345EF',
    'construction-erp-pairing-v1', T.PAIRING_PBKDF2_ITERATIONS, 32, 'sha256');
  assert.deepEqual(T.pairingKey('abcd-2345-ef'), expected);
  assert.equal(T.PAIRING_CODE_LENGTH, 10);
  assert.equal(T.PAIRING_CODE_ALPHABET.length, 31);
});

test('ن3: توليد الرمز rejection sampling بلا انحياز modulo', () => {
  const T = networkModule._test;
  /* بايتات >= 248 (31×8) تترفض: 255 و248 و250 ما يطلعوش حروف */
  const stream = [255, 248, 250, 0, 1, 30, 31, 62, 247, 5, 6, 7, 8, 9];
  let offset = 0;
  const code = T.generatePairingCode((n) => {
    const chunk = stream.slice(offset, offset + n);
    offset += chunk.length;
    return Buffer.from(chunk);
  });
  const alphabet = T.PAIRING_CODE_ALPHABET;
  /* المتوقع من البايتات المقبولة بس: 0,1,30,31,62,247,5,6,7,8 */
  const expected = [0, 1, 30, 0, 0, 30, 5, 6, 7, 8]
    .map(i => alphabet[i]).join('');
  assert.equal(code, expected);
  for (let i = 0; i < 200; i++) {
    const c = T.generatePairingCode();
    assert.match(c, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/);
  }
});

/* ---------- ن4: إثبات الاكتشاف (وحدة) ---------- */

test('ن4: إثبات الاكتشاف HMAC يتحقق ويرفض الغلط', () => {
  const T = networkModule._test;
  const key = crypto.randomBytes(32);
  const proof = T.discoveryProof(key, 123456, 'nonce-1');
  assert.equal(T.verifyDiscoveryProof(key, 123456, 'nonce-1', proof), true);
  assert.equal(T.verifyDiscoveryProof(key, 123457, 'nonce-1', proof), false);
  assert.equal(T.verifyDiscoveryProof(key, 123456, 'nonce-2', proof), false);
  assert.equal(T.verifyDiscoveryProof(
    crypto.randomBytes(32), 123456, 'nonce-1', proof), false);
  assert.equal(T.verifyDiscoveryProof(key, 123456, 'nonce-1', ''), false);
});

test('ن4: قرار الرد على الاكتشاف — كل فروع الصمت والسماح', () => {
  /* بيئة الاختبار تمنع UDP فعليًا (EPERM)، فقرار المعالج نفسه
   * مختبر هنا نقيًا، واختبار UDP الحي تحت يشتغل حيث يُسمح به. */
  const T = networkModule._test;
  const now = 1700000000000;
  const pKey = T.pairingKey('ABCD2345EF');
  const mkReq = (key, extra) => Object.assign({
    app: 'construction-erp-network', type: 'discover',
    proofType: 'pairing', ts: now, nonce: 'n-1',
    proof: T.discoveryProof(key, now, 'n-1')
  }, extra || {});
  const ctx = { now, pairingKey: pKey, pairingExpiresAt: now + 60000,
    device: null };
  assert.equal(T.checkDiscoveryRequest(mkReq(pKey), ctx), true);
  /* من غير إثبات/إثبات غلط/رمز منتهي/مفيش اقتران نشط = صمت */
  assert.equal(T.checkDiscoveryRequest(
    { app: 'construction-erp-network', type: 'discover' }, ctx), false);
  assert.equal(T.checkDiscoveryRequest(
    mkReq(T.pairingKey('ZZZZZZZZZZ')), ctx), false);
  assert.equal(T.checkDiscoveryRequest(mkReq(pKey),
    Object.assign({}, ctx, { pairingExpiresAt: now - 1 })), false);
  assert.equal(T.checkDiscoveryRequest(mkReq(pKey),
    Object.assign({}, ctx, { pairingKey: null })), false);
  /* وقت بره النافذة ±5 دقائق = صمت */
  const oldTs = now - 6 * 60 * 1000;
  assert.equal(T.checkDiscoveryRequest(mkReq(pKey, {
    ts: oldTs, proof: T.discoveryProof(pKey, oldTs, 'n-1') }), ctx), false);
  /* جهاز مقترن: إثبات بمفتاح التوكن، والملغي صمت */
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const deviceKey = networkModule.apiKeyFromToken(token);
  const devReq = mkReq(deviceKey, { proofType: 'device', deviceId: 'd1' });
  assert.equal(T.checkDiscoveryRequest(devReq,
    { now, pairingKey: null, pairingExpiresAt: 0,
      device: { tokenHash, revoked: false } }), true);
  assert.equal(T.checkDiscoveryRequest(devReq,
    { now, pairingKey: null, pairingExpiresAt: 0,
      device: { tokenHash, revoked: true } }), false);
  assert.equal(T.checkDiscoveryRequest(devReq,
    { now, pairingKey: null, pairingExpiresAt: 0, device: null }), false);
});

/* ---------- ن2: قواعد الربط النقية ---------- */

test('ن2: validateBindAddress وresolveBindAddress', () => {
  assert.deepEqual(Rules.validateBindAddress(''),
    { ok: true, address: '', auto: true, advanced: false, loopback: false });
  assert.equal(Rules.validateBindAddress(null).auto, true);
  assert.equal(Rules.validateBindAddress('192.168.1.10').ok, true);
  assert.equal(Rules.validateBindAddress('127.0.0.1').loopback, true);
  assert.equal(Rules.validateBindAddress('localhost').address, '127.0.0.1');
  const all = Rules.validateBindAddress('0.0.0.0');
  assert.equal(all.ok, true);
  assert.equal(all.advanced, true); /* متقدم صريح فقط */
  assert.equal(Rules.validateBindAddress('8.8.8.8').ok, false);
  assert.equal(Rules.validateBindAddress('example.com').ok, false);
  assert.equal(Rules.validateBindAddress('172.32.0.1').ok, false);

  const T = networkModule._test;
  /* تلقائي: أول عنوان خاص، أو loopback لو مفيش شبكة */
  assert.equal(T.resolveBindAddress('', ['192.168.1.10', '10.0.0.5']).address,
    '192.168.1.10');
  assert.equal(T.resolveBindAddress('', []).address, '127.0.0.1');
  /* محفوظ موجود = هو، محفوظ اختفى = fallback معلّم */
  assert.equal(T.resolveBindAddress('10.0.0.5',
    ['192.168.1.10', '10.0.0.5']).source, 'configured');
  const fb = T.resolveBindAddress('192.168.99.99', ['192.168.1.10']);
  assert.equal(fb.address, '192.168.1.10');
  assert.equal(fb.fallback, true);
  assert.equal(fb.configuredAddress, '192.168.99.99');
  assert.equal(T.resolveBindAddress('0.0.0.0', []).address, '0.0.0.0');
});

/* ---------- ن2: ربط فعلي وحالة ---------- */

test('ن2: ربط محدد + loopback، و0.0.0.0 صريح، وحفظ واسترجاع', async (t) => {
  const w = await makeWorld(t, { mainBindAddress: '127.0.0.1' });
  let st = w.main.status(ADMIN_CTX);
  assert.equal(st.serverRunning, true);
  assert.equal(st.bindAddress, '127.0.0.1');
  assert.deepEqual(st.bindAddresses, ['127.0.0.1']);
  assert.equal(st.configuredBindAddress, '127.0.0.1');
  assert.equal(st.bindAddressAdvanced, false);
  assert.ok(Array.isArray(st.availableAddresses));
  assert.deepEqual(st.availableAddresses, st.addresses);
  /* الاقتران على loopback شغال والربط محدد */
  await pair(w);

  /* عنوان عام يترفض وما يغيرش حاجة */
  const w2 = await makeWorld(t);
  const bad = await w2.main.localAction('networkSetBindAddress',
    { bindAddress: '8.8.8.8' }, ADMIN_CTX);
  assert.equal(bad.ok, false);
  /* غير المدير ما يغيرش الربط */
  const notAdmin = await w2.main.localAction('networkSetBindAddress',
    { bindAddress: '127.0.0.1' }, { isAdmin: false });
  assert.equal(notAdmin.ok, false);
  /* 0.0.0.0 صريح: متقدم، والخادم يعاد تشغيله ويرد على loopback */
  const all = await w2.main.localAction('networkSetBindAddress',
    { bindAddress: '0.0.0.0' }, ADMIN_CTX);
  assert.equal(all.ok, true, all.error);
  st = w2.main.status(ADMIN_CTX);
  assert.equal(st.bindAddress, '0.0.0.0');
  assert.equal(st.bindAddressAdvanced, true);
  assert.deepEqual(st.bindAddresses, ['0.0.0.0']);
  w2.mainPort = st.port;
  await pair(w2);
  /* عنوان محفوظ مش موجود على الجهاز: fallback تلقائي معلّم، لا فشل */
  const fb = await w2.main.localAction('networkSetBindAddress',
    { bindAddress: '192.168.99.99' }, ADMIN_CTX);
  assert.equal(fb.ok, true, fb.error);
  st = w2.main.status(ADMIN_CTX);
  assert.equal(st.configuredBindAddress, '192.168.99.99');
  assert.equal(st.bindAddressFallback, true);
  assert.notEqual(st.bindAddress, '192.168.99.99');
  assert.equal(st.serverRunning, true);
  /* loopback دايمًا ضمن الربط الفعلي لو الأساسي LAN */
  if (st.bindAddress !== '127.0.0.1')
    assert.ok(st.bindAddresses.includes('127.0.0.1'));
  /* الحفظ: instance جديد على نفس المجلد يقرأ المحفوظ */
  const portBefore = st.port;
  await w2.main.shutdown();
  const main2 = w2.track(createNetwork({
    db: w2.db, userDataDir: w2.mainDir, appVersion: VERSION,
    port: portBefore, discoveryPort: 0, monitorMs: 60000
  }));
  await main2.init();
  const st2 = main2.status(ADMIN_CTX);
  assert.equal(st2.serverRunning, true);
  assert.equal(st2.configuredBindAddress, '192.168.99.99');
  assert.equal(st2.bindAddressFallback, true);
  /* تلقائي من جديد بفاضي */
  const auto = await main2.localAction('networkSetBindAddress',
    { bindAddress: '' }, ADMIN_CTX);
  assert.equal(auto.ok, true, auto.error);
  assert.equal(main2.status(ADMIN_CTX).configuredBindAddress, '');
  assert.equal(main2.status(ADMIN_CTX).bindAddressFallback, false);
});

test('ن2: lastSeenAt يظهر ويتحدث عند طلب موثق', async (t) => {
  let fakeNow = Date.now();
  const w = await makeWorld(t, { now: () => fakeNow });
  await pair(w);
  const created = w.main.status(ADMIN_CTX).devices[0];
  assert.ok(created.lastSeenAt);
  fakeNow += 2 * 60 * 1000;
  const res = await w.client.intercept('getState', {});
  assert.equal(res.ok, true);
  const after = w.main.status(ADMIN_CTX).devices[0];
  assert.equal(after.lastSeenAt, new Date(fakeNow).toISOString());
  assert.notEqual(after.lastSeenAt, created.lastSeenAt);
});

/* ---------- ن4: اكتشاف UDP فعلي ---------- */

test('ن4: اكتشاف صامت من غير إثبات، ويرد لرمز نشط وجهاز مقترن', async (t) => {
  if (!(await udpWorks())) return t.skip('UDP ممنوع في بيئة الاختبار دي');
  const w = await makeWorld(t);
  const discoveryPort = w.main.status(ADMIN_CTX).discoveryPort;
  assert.ok(discoveryPort > 0);
  const discover = (data) => w.client.localAction('networkDiscover',
    Object.assign({ host: '127.0.0.1', port: discoveryPort,
      timeoutMs: 500 }, data || {}), {});

  /* من غير رمز ومش مقترن: ما بنبعتش أصلًا ورسالة واضحة */
  const noCode = await discover({});
  assert.equal(noCode.ok, false);
  assert.equal(noCode.code, 'DISCOVERY_CODE_REQUIRED');
  assert.deepEqual(noCode.servers, []);
  assert.match(noCode.error, /رمز الاقتران|يدويًا/);

  /* رمز غلط: صمت من الرئيسي (لا اسم ولا إصدار ولا منفذ) */
  const codeRes = await w.main.localAction('networkPairingCode', {}, ADMIN_CTX);
  const wrong = await discover({ code: 'ZZZZZZZZZZ' });
  assert.equal(wrong.ok, true);
  assert.deepEqual(wrong.servers, []);

  /* طلب خام من غير إثبات: لا رد أصلًا */
  const rawReply = await new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const timer = setTimeout(() => { sock.close(); resolve(null); }, 450);
    sock.on('message', (msg) => {
      clearTimeout(timer); sock.close(); resolve(msg.toString('utf8'));
    });
    sock.bind(0, '127.0.0.1', () => {
      sock.send(Buffer.from(JSON.stringify(
        { app: 'construction-erp-network', type: 'discover' })),
        discoveryPort, '127.0.0.1', () => {});
    });
  });
  assert.equal(rawReply, null);

  /* الرمز الصح: رد كامل + found alias للواجهة */
  const found = await discover({ code: codeRes.code });
  assert.equal(found.ok, true);
  assert.equal(found.servers.length, 1);
  assert.equal(found.servers[0].deviceName, 'جهاز المدير');
  assert.equal(found.servers[0].name, 'جهاز المدير');
  assert.equal(found.servers[0].version, VERSION);
  assert.equal(found.servers[0].port, w.mainPort);
  assert.deepEqual(found.found, found.servers);

  /* إعادة إرسال نفس الإثبات الخام تترفض (nonce مرة واحدة) */
  const T = networkModule._test;
  const ts = Date.now();
  const nonce = 'replay-test-nonce';
  const proof = T.discoveryProof(T.pairingKey(codeRes.code), ts, nonce);
  const sendRaw = () => new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const timer = setTimeout(() => { sock.close(); resolve(null); }, 450);
    sock.on('message', (msg) => {
      clearTimeout(timer); sock.close();
      resolve(JSON.parse(msg.toString('utf8')));
    });
    sock.bind(0, '127.0.0.1', () => {
      sock.send(Buffer.from(JSON.stringify({
        app: 'construction-erp-network', type: 'discover',
        proofType: 'pairing', ts, nonce, proof
      })), discoveryPort, '127.0.0.1', () => {});
    });
  });
  assert.ok(await sendRaw(), 'أول إثبات يرد');
  assert.equal(await sendRaw(), null, 'إعادة الإرسال صمت');

  /* بعد الاقتران: الجهاز المقترن يكتشف بتوكنه من غير رمز */
  await pair(w);
  const pairedFound = await discover({});
  assert.equal(pairedFound.servers.length, 1);
  /* وبعد إلغاء الجهاز: صمت تاني */
  const deviceId = w.main.status(ADMIN_CTX).devices[0].id;
  await w.main.localAction('networkRevokeDevice', { deviceId }, ADMIN_CTX);
  const revokedFound = await discover({});
  assert.deepEqual(revokedFound.servers, []);
});

/* ---------- ن1/ن5: تغيير باسورد واسترداد ---------- */

test('ن1/ن5: باسورد اتغير على الرئيسي — استرداد بالقديم وإعادة تشفير ومزامنة', async (t) => {
  const w = await makeWorld(t);
  await pair(w);
  await queueOffline(w, [1500, 2500]);
  const outboxFile = path.join(w.clientDir, 'network-outbox.enc.json');
  const snapshotFile = path.join(w.clientDir, 'network-snapshot.enc.json');
  const outboxBefore = fs.readFileSync(outboxFile);

  /* المدير غيّر باسورد سارة على الرئيسي وهي غايبة */
  w.db.users[0].password = 'newpass123';
  await restartMain(w);
  const login = await w.client.intercept('login',
    { userId: 'emp1', password: 'newpass123' });
  assert.equal(login.ok, true, login.error);
  assert.equal(login.connected, true);
  /* العدد المعلّق معلوم والصادر مقفول ومحتاج استرداد */
  assert.equal(login.outboxPending, 2);
  assert.equal(login.outboxLocked, true);
  assert.equal(login.recoveryNeeded, true);
  assert.match(login.message, /استرداد صندوق الصادر/);
  const st = w.client.status({});
  assert.equal(st.outboxPending, 2);
  assert.equal(st.outboxLocked, true);
  assert.equal(st.recoveryNeeded, true);

  /* قديم غلط: رفض والملف زي ما هو بالحرف */
  const wrong = await w.client.localAction('networkRecoverOffline',
    { oldPassword: 'غلط123' }, {});
  assert.equal(wrong.ok, false);
  assert.equal(wrong.outboxPending, 2);
  assert.deepEqual(fs.readFileSync(outboxFile), outboxBefore);

  /* القديم الصح من غير جديد: يتعاد تشفيره لباسورد الجلسة الحالي */
  const recovered = await w.client.localAction('networkRecoverOffline',
    { oldPassword: 'sara123' }, {});
  assert.equal(recovered.ok, true, recovered.error);
  assert.equal(recovered.reencrypted, true);
  /* اللقطة اتحدثت بالجديد وقت الدخول المتصل، فهي على الجديد أصلًا */
  assert.equal(recovered.snapshotSkipped, false);
  assert.ok(recovered.snapshotReencrypted ||
    recovered.snapshotAlreadyCurrent);
  assert.equal(recovered.outboxPending, 2);
  assert.equal(recovered.outboxLocked, false);
  /* الملفات دلوقتي بالجديد بس */
  const outEnv = JSON.parse(fs.readFileSync(outboxFile, 'utf8'));
  assert.equal(decryptFileJson('newpass123', outEnv).length, 2);
  assert.throws(() => decryptFileJson('sara123', outEnv));
  const snapEnv = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
  assert.ok(decryptFileJson('newpass123', snapEnv));
  assert.throws(() => decryptFileJson('sara123', snapEnv));

  /* المزامنة تكمل والعمليتين يندمجوا */
  const sync = await w.client.localAction('networkSyncNow', {}, {});
  assert.equal(sync.ok, true, sync.error);
  assert.equal(sync.merged, 2);
  assert.equal(w.db.transactions.length, 2);

  /* محقق الأوفلاين اتحدث: دخول أوفلاين بالجديد يشتغل */
  await w.main.shutdown();
  await w.client.intercept('logout', {});
  const offline = await w.client.intercept('login',
    { userId: 'emp1', password: 'newpass123' });
  assert.equal(offline.ok, true, offline.error);
  assert.equal(offline.connected, false);
});

test('ن5: فتح فقط بالقديم من غير جلسة، وتغيير صريح قديم→جديد', async (t) => {
  const w = await makeWorld(t);
  await pair(w);
  await queueOffline(w, [777]);
  const outboxFile = path.join(w.clientDir, 'network-outbox.enc.json');
  const before = fs.readFileSync(outboxFile);
  await w.client.shutdown();

  const client2 = w.track(createNetwork({
    db: makeFakeDb(), userDataDir: w.clientDir, appVersion: VERSION,
    port: 0, discoveryPort: 0, monitorMs: 60000
  }));
  await client2.init();
  assert.equal(client2.status({}).outboxPending, 1);
  assert.equal(client2.status({}).outboxLocked, false); /* لسه ما حاولش */

  /* فتح فقط: عرض من غير لمس الملف */
  const opened = await client2.localAction('networkRecoverOffline',
    { oldPassword: 'sara123' }, {});
  assert.equal(opened.ok, true, opened.error);
  assert.equal(opened.openOnly, true);
  assert.equal(opened.reencrypted, false);
  assert.equal(opened.items.length, 1);
  assert.deepEqual(fs.readFileSync(outboxFile), before);

  /* تغيير صريح بقديم غلط يفشل والملف سليم */
  const wrong = await client2.localAction('networkChangeOfflinePassword',
    { oldPassword: 'غلط', newPassword: 'brandnew1' }, {});
  assert.equal(wrong.ok, false);
  assert.deepEqual(fs.readFileSync(outboxFile), before);

  /* تغيير صريح صح: إعادة تشفير + محقق جديد */
  const changed = await client2.localAction('networkChangeOfflinePassword',
    { oldPassword: 'sara123', newPassword: 'brandnew1' }, {});
  assert.equal(changed.ok, true, changed.error);
  assert.equal(changed.reencrypted, true);
  assert.equal(changed.snapshotReencrypted, true);
  assert.equal(changed.filesReencrypted, 2);
  assert.equal(changed.outboxPending, 1);
  const env = JSON.parse(fs.readFileSync(outboxFile, 'utf8'));
  assert.equal(decryptFileJson('brandnew1', env).length, 1);
  assert.throws(() => decryptFileJson('sara123', env));
  /* دخول أوفلاين بالجديد (الرئيسي غايب) يفتح الصادر */
  const login = await client2.intercept('login',
    { userId: 'emp1', password: 'brandnew1' });
  assert.equal(login.ok, true, login.error);
  assert.equal(login.outboxPending, 1);
  assert.equal(login.outboxLocked, false);
});

test('ن1: فشل في نص إعادة التشفير = rollback كامل للملفين', async (t) => {
  const w = await makeWorld(t);
  await pair(w);
  await queueOffline(w, [100, 200]);
  const outboxFile = path.join(w.clientDir, 'network-outbox.enc.json');
  const snapshotFile = path.join(w.clientDir, 'network-snapshot.enc.json');
  const outboxBefore = fs.readFileSync(outboxFile);
  const snapshotBefore = fs.readFileSync(snapshotFile);

  /* حقن فشل بعد أول rename (الصادر اتكتب بالجديد خلاص) */
  const failed = w.client._internals.changeOfflinePassword(
    { oldPassword: 'sara123', newPassword: 'newpass123' },
    { afterRename: (kind, n) => {
        if (n === 1) throw new Error('فشل محقون للاختبار');
      } });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'REENCRYPT_ROLLBACK');
  assert.equal(failed.rolledBack, true);
  assert.equal(failed.outboxPending, 2);
  /* الملفان رجعوا زي ما كانوا بالحرف وبيفتحوا بالقديم بس */
  assert.deepEqual(fs.readFileSync(outboxFile), outboxBefore);
  assert.deepEqual(fs.readFileSync(snapshotFile), snapshotBefore);
  assert.equal(decryptFileJson('sara123',
    JSON.parse(outboxBefore.toString('utf8'))).length, 2);
  /* والمحاولة الصح بعدها تنجح عادي */
  const ok = await w.client.localAction('networkChangeOfflinePassword',
    { oldPassword: 'sara123', newPassword: 'newpass123' }, {});
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.outboxPending, 2);
});

test('ن1: لقطة ما تفتحش بالقديم ما توقفش إنقاذ الصادر ولا تتمسح', async (t) => {
  const w = await makeWorld(t);
  await pair(w);
  await queueOffline(w, [555]);
  const snapshotFile = path.join(w.clientDir, 'network-snapshot.enc.json');
  /* لقطة مشفرة بباسورد تالت (تالفة عمليًا بالنسبة للقديم) */
  fs.writeFileSync(snapshotFile,
    JSON.stringify(encryptFileJson('third-password', { parties: [] })));
  const snapshotBefore = fs.readFileSync(snapshotFile);
  const changed = await w.client.localAction('networkChangeOfflinePassword',
    { oldPassword: 'sara123', newPassword: 'newpass123' }, {});
  assert.equal(changed.ok, true, changed.error);
  assert.equal(changed.snapshotSkipped, true);
  assert.equal(changed.snapshotReencrypted, false);
  assert.equal(changed.outboxPending, 1);
  assert.deepEqual(fs.readFileSync(snapshotFile), snapshotBefore);
});

test('الدليل موثق فيه الاكتشاف بالرمز والربط والاسترداد', () => {
  const guide = fs.readFileSync(
    path.join(__dirname, '..', 'دليل-الشبكة-والمزامنة.txt'), 'utf8');
  assert.match(guide, /اكتب رمز الاقتران/);
  assert.match(guide, /الاكتشاف\s*\n?\s*من غير رمز ما بيشتغلش/);
  assert.match(guide, /يدويًا/);
  assert.match(guide, /عنوان الربط/);
  assert.match(guide, /الباسورد القديم/);
  assert.match(guide, /ما يتمسحش|مش هيتمسح|لا يتمسح/);
});
