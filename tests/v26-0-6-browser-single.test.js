'use strict';
/* 26.0.6 (حزمة A): باسوردات متصفح PBKDF2 + ترحيل SHA-256 القديم،
 * حماية فشل localStorage، تجميع ملف واحد، وحد مرفقات ظاهر.
 * سلوكيًا: browser-api يشتغل في vm بمحاكاة متصفح حقيقية
 * (WebCrypto من Node + localStorage قابل للكسر). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
  'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
  'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
  'attachments', 'auditLog', 'openingEntries', 'chartAccounts',
  'manualEntries', 'materials', 'stockMoves', 'purchaseRequests',
  'quotations', 'purchaseOrders', 'goodsReceipts'];

function legacyHash(password, salt) {
  salt = salt || '0123456789abcdef0123456789abcdef';
  const hash = nodeCrypto.createHash('sha256')
    .update(salt + ':' + password).digest('hex');
  return salt + ':' + hash;
}
function seedStore(settings, extra) {
  const store = { settings: Object.assign({
    companyName: 'شركة اختبار',
    taxRates: { vat: 14, schedule: 8, withholding: 1 },
    idleLockMinutes: 0, dataSchemaVersion: 26,
    paidBaselineRepairV2604: true
  }, settings || {}), journal: [] };
  TABLES.forEach(t => { store[t] = []; });
  return Object.assign(store, extra || {});
}

/* بيئة متصفح: localStorage بذاكرة، وكسر الحفظ قابل للتبديل. */
function browserEnv(seed) {
  const data = new Map();
  if (seed) data.set('construction-erp-v1', JSON.stringify(seed));
  const env = { failWrites: false, failAfter: Infinity, writes: 0, data };
  const localStorage = {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => {
      env.writes++;
      if (env.failWrites || env.writes > env.failAfter) {
        const e = new Error('quota'); e.name = 'QuotaExceededError';
        throw e;
      }
      data.set(k, String(v));
    },
    removeItem: k => data.delete(k)
  };
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    Blob, URL, localStorage,
    crypto: nodeCrypto.webcrypto,
    document: {
      createElement: () => ({ click() {}, remove() {}, style: {} }),
      body: { appendChild() {} }
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('src/shared/logic.js'), sandbox);
  vm.runInContext(read('src/shared/data-transfer.js'), sandbox);
  vm.runInContext(read('src/browser/browser-api.js'), sandbox);
  env.api = sandbox.window.api;
  env.stored = () => JSON.parse(data.get('construction-erp-v1'));
  env.raw = () => data.get('construction-erp-v1');
  return env;
}
const PBKDF2_RE = /^pbkdf2-sha256\$210000\$[0-9a-f]{32}\$[0-9a-f]{64}$/;

test('ع1 دخول مدير بهاش SHA-256 قديم ينجح ويترحّل PBKDF2 210k', async () => {
  const legacy = legacyHash('open123');
  const env = browserEnv(seedStore({ openPasswordHash: legacy }));
  const wrong = await env.api.call('login',
    { userId: 'admin', password: 'wrong123' });
  assert.strictEqual(wrong.ok, false);
  assert.strictEqual(env.stored().settings.openPasswordHash, legacy,
    'الدخول الغلط ما يرحّلش ولا يبوّظ الهاش');

  const ok = await env.api.call('login',
    { userId: 'admin', password: 'open123' });
  assert.strictEqual(ok.ok, true, ok.error);
  assert.match(env.stored().settings.openPasswordHash, PBKDF2_RE,
    'الهاش اترحّل PBKDF2 بعد أول دخول ناجح');
  assert.ok(!env.raw().includes(legacy), 'الهاش القديم ما عادش مخزن');

  /* دخول تاني من التخزين المرحّل نفسه (بيئة جديدة = إعادة فتح) */
  const env2 = browserEnv(env.stored());
  const ok2 = await env2.api.call('login',
    { userId: 'admin', password: 'open123' });
  assert.strictEqual(ok2.ok, true, ok2.error);
  const bad2 = await env2.api.call('login',
    { userId: 'admin', password: 'open124' });
  assert.strictEqual(bad2.ok, false);
});

test('ع1 دخول مستخدم بهاش قديم يترحّل، والجديد من الأول PBKDF2', async () => {
  const env = browserEnv(seedStore({
    openPasswordHash: legacyHash('admin123'),
    appUsers: [{ id: 'u1', name: 'محاسب', username: 'acc', active: true,
      permissions: {}, passwordHash: legacyHash('user123') }]
  }));
  const ok = await env.api.call('login',
    { userId: 'u1', password: 'user123' });
  assert.strictEqual(ok.ok, true, ok.error);
  assert.match(env.stored().settings.appUsers[0].passwordHash, PBKDF2_RE);

  const fresh = browserEnv(null); /* أول تشغيل: بيانات تجريبية */
  const setup = await fresh.api.call('setupPasswords',
    { openPassword: 'open123', wipePassword: 'wipe123' });
  assert.strictEqual(setup.ok, true, setup.error);
  assert.match(fresh.stored().settings.openPasswordHash, PBKDF2_RE);
  assert.match(fresh.stored().settings.wipePasswordHash, PBKDF2_RE);
  assert.notStrictEqual(fresh.stored().settings.openPasswordHash,
    fresh.stored().settings.wipePasswordHash, 'ملح مختلف لكل باسورد');
});

test('ع1 هاش متلاعب فيه (دورات ضخمة/صيغة تالفة) يترفض من غير تعليق', async () => {
  const huge = 'pbkdf2-sha256$999999999$' +
    '0123456789abcdef0123456789abcdef$' + 'a'.repeat(64);
  const env = browserEnv(seedStore({ openPasswordHash: huge }));
  const r = await env.api.call('login',
    { userId: 'admin', password: 'open123' });
  assert.strictEqual(r.ok, false);

  const env2 = browserEnv(seedStore({ openPasswordHash: 'مش-هاش' }));
  const r2 = await env2.api.call('login',
    { userId: 'admin', password: 'open123' });
  assert.strictEqual(r2.ok, false);
});

test('ع3 فشل الحفظ: منع مسح/استيراد/تعديل، وسماح تنزيل وحذف مرفق وإعادة محاولة', async () => {
  const env = browserEnv(seedStore({}, {
    attachments: [{ id: 'a1', entityType: 'project', entityId: 'p1',
      name: 'صورة.jpg', mime: 'image/jpeg', size: 10,
      dataBase64: 'AAAA' }],
    projects: [{ id: 'p1', name: 'مشروع', clientId: null,
      contractValue: 1000, status: 'جاري' }]
  }));
  env.failWrites = true;

  const st = await env.api.call('getState', {});
  assert.strictEqual(st.ok, true);
  assert.strictEqual(st.state.settings.persistFailed, true,
    'الكشف المبكر يعلّم الحالة من أول فتح');
  assert.strictEqual(st.state.settings.storageBlocked, true);
  assert.strictEqual(st.state.settings.appVersion, '26.2.4');
  assert.strictEqual(st.state.settings.attachmentMaxBytes, 1536 * 1024,
    'ض2: حد مرفقات المتصفح واصل للواجهة في الحالة');

  for (const [action, data] of [
    ['wipeAll', { wipePassword: 'wipe123' }],
    ['importBackup', { json: '{"app":"construction-erp"}' }],
    ['importParties', { kind: 'client', rows: [{ name: 'x' }] }],
    ['saveSettings', { settings: { companyName: 'جديد' } }],
    ['setupPasswords', { openPassword: 'open123', wipePassword: 'wipe123' }],
    ['deleteItem', { table: 'projects', id: 'p1' }],
    ['addAttachment', { entityType: 'project', entityId: 'p1',
      name: 'x.jpg', mime: 'image/jpeg', size: 3, dataBase64: 'AAAA' }]
  ]) {
    const r = await env.api.call(action, data);
    assert.strictEqual(r.ok, false, action + ' لازم يتمنع');
    assert.strictEqual(r.persistFailed, true, action);
    assert.ok(r.state && r.state.settings.persistFailed,
      action + ' يرجع حالة التنبيه للواجهة');
  }
  assert.strictEqual(env.stored().projects.length, 1,
    'المشروع ما اتمسحش على القرص');

  const exp = await env.api.call('exportBackup', {});
  assert.strictEqual(exp.ok, true, 'تنزيل نسخة مسموح طول الحفظ واقف');
  assert.ok(!exp.json.includes('persistFailed'),
    'حالة الجهاز ما بتتصدرش في النسخة');

  const del = await env.api.call('deleteAttachment', { id: 'a1' });
  assert.strictEqual(del.ok, true, 'حذف مرفق مسموح كطريق استرداد');

  const retryFail = await env.api.call('retryPersist', {});
  assert.strictEqual(retryFail.ok, false);
  assert.strictEqual(retryFail.persistFailed, true);

  env.failWrites = false;
  const retryOk = await env.api.call('retryPersist', {});
  assert.strictEqual(retryOk.ok, true, retryOk.error);
  assert.strictEqual(retryOk.state.settings.persistFailed, false);
  const save = await env.api.call('saveSettings',
    { settings: { companyName: 'بعد الإصلاح' } });
  assert.strictEqual(save.ok, true, 'التعديل يرجع بعد نجاح الحفظ');
  assert.strictEqual(env.stored().settings.companyName, 'بعد الإصلاح');
  assert.ok(!('__persistFailed' in env.stored()),
    'مفاتيح داخلية ما بتتسربش للتخزين');
});

test('ع3/ض2 الواجهة: تنبيه ثابت بأزرار وحد مرفق قبل الرفع', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /persistBannerHtml/);
  assert.match(app, /data-act="persist-download"/);
  assert.match(app, /data-act="persist-retry"/);
  assert.match(app, /persistBannerHtml\(\)\+uiModeNoticeHtml\(\)\+contentHtml/,
    'التنبيه في هيكل كل الشاشات مش الرئيسية بس');
  assert.match(app, /attachmentLimitText\(\)/,
    'حد المرفق ظاهر قبل الرفع');
  assert.ok((app.match(/attachmentLimitText\(\)/g) || []).length >= 4,
    'الحد ظاهر في المرفقات والسند والمستخلص');
  assert.match(app, /file\.size\)>attachmentLimitBytes\(\)/,
    'رفض قبل قراءة/رفع الملف الأكبر من الحد');
  const css = read('src/renderer/styles.css');
  assert.match(css, /\.persist-banner\{position:sticky/);
});

test('26.1.1 getStatePage في المتصفح: شريحة getState نفسها وجدول مجهول مرفوض', async () => {
  const txs = Array.from({ length: 25 }, (_, i) => ({ id: 'tx' + i,
    kind: 'payment', date: '2026-12-01', amount: i + 1,
    description: 'سند ' + i, lines: [], allocations: [] }));
  const env = browserEnv(seedStore({}, { transactions: txs,
    attachments: [{ id: 'a1', entityType: 'project', entityId: 'p1',
      name: 'صورة.jpg', mime: 'image/jpeg', size: 10,
      dataBase64: 'AAAA' }] }));
  const full = await env.api.call('getState', {});
  const page = await env.api.call('getStatePage',
    { table: 'transactions', page: 2, pageSize: 10 });
  assert.strictEqual(page.ok, true, page.error);
  assert.strictEqual(page.total, full.state.transactions.length);
  assert.deepStrictEqual(page.rows,
    full.state.transactions.slice(10, 20));
  const att = await env.api.call('getStatePage', { table: 'attachments' });
  assert.strictEqual(att.ok, true, att.error);
  assert.strictEqual(att.rows[0].dataBase64, undefined,
    'المرفقات بلا بيانات ملف كـgetState');
  const bad = await env.api.call('getStatePage', { table: 'settings' });
  assert.strictEqual(bad.ok, false);
});

test('ع2 build-single: ملف واحد 26.1.1 بخطوط مضمّنة وترتيب ثابت وحتمي', () => {
  const { buildSingle } = require('../scripts/build-single');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-single-'));
  const out1 = path.join(dir, 'construction-erp-program.html');
  const out2 = path.join(dir, 'again.html');
  const r1 = buildSingle({ out: out1 });
  const r2 = buildSingle({ out: out2 });
  assert.strictEqual(r1.version, '26.2.4');
  assert.strictEqual(r1.fonts.length, 8, 'الخطوط الثمانية مضمّنة');
  const html = fs.readFileSync(out1, 'utf8');
  assert.strictEqual(html, fs.readFileSync(out2, 'utf8'),
    'إعادة البناء من نفس السورس تطلع نفس الملف');
  assert.match(html, /name="app-version" content="26\.2\.4"/);
  assert.ok(!/<script[^>]+src=/i.test(html), 'مفيش سكربت خارجي');
  assert.ok(!/<link[^>]+href="(?!data:)/i.test(html), 'مفيش رابط خارجي');
  assert.strictEqual((html.match(/data:font\/ttf;base64,/g) || []).length, 8);
  assert.match(html, /Content-Security-Policy/);
  const order = ['src/shared/logic.js', 'src/shared/data-transfer.js',
    'src/shared/network-rules.js',
    'src/browser/browser-api.js', 'src/renderer/i18n.js',
    'src/renderer/app.js'].map(rel => html.indexOf('===== ' + rel + ' ====='));
  assert.ok(order.every(i => i >= 0), 'كل الأجزاء موجودة');
  assert.deepStrictEqual(order, order.slice().sort((a, b) => a - b),
    'ترتيب السكربتات ثابت: shared ثم browser-api ثم renderer');
  assert.ok(r1.bytes > 1024 * 1024, 'الملف كامل الحجم مش هيكل فاضي');
});

test('ع2 سكربتات الملف الواحد تشتغل فعلًا (محاكاة file://)', async () => {
  const { buildSingle } = require('../scripts/build-single');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-single-run-'));
  const out = path.join(dir, 'construction-erp-program.html');
  buildSingle({ out });
  const html = fs.readFileSync(out, 'utf8');
  const scripts = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)]
    .map(m => m[1]);
  assert.strictEqual(scripts.length, 7);

  const data = new Map();
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    Blob, URL, crypto: nodeCrypto.webcrypto,
    localStorage: {
      getItem: k => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: k => data.delete(k)
    },
    document: {
      createElement: () => ({ click() {}, remove() {}, style: {} }),
      body: { appendChild() {} },
      addEventListener() {}, querySelector: () => null,
      querySelectorAll: () => []
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  /* الواجهة (app.js) محتاجة DOM كامل؛ نشغّل الأربعة اللي قبلها
   * ونتأكد إن عقد window.api شغال من الملف المجمّع نفسه. */
  scripts.slice(0, 4).forEach(code => vm.runInContext(code, sandbox));
  assert.strictEqual(typeof sandbox.window.api.call, 'function');
  const st = await sandbox.window.api.call('getState', {});
  assert.strictEqual(st.ok, true);
  assert.strictEqual(st.state.settings.appVersion, '26.2.4');
  assert.ok(st.state.projects.length > 0, 'البيانات التجريبية اتزرعت');
  const setup = await sandbox.window.api.call('setupPasswords',
    { openPassword: 'open123', wipePassword: 'wipe123' });
  assert.strictEqual(setup.ok, true, setup.error);
  assert.match(JSON.parse(data.get('construction-erp-v1'))
    .settings.openPasswordHash, PBKDF2_RE);
});

test('ع3 استيراد يفشل حفظه بعد التنفيذ يتراجع وبياناتك تفضل زي ما هي', async () => {
  const seed = seedStore({}, {
    projects: [{ id: 'p1', name: 'مشروع أصلي', clientId: null,
      contractValue: 1000, status: 'جاري' }]
  });
  const env = browserEnv(seed);
  const exp = await env.api.call('exportBackup', {});
  assert.strictEqual(exp.ok, true);
  const changed = JSON.parse(exp.json);
  changed.state.projects[0].name = 'مشروع مستورد';
  /* الحفظ شغال لحد دلوقتي، ويفشل من أول كتابة جاية:
   * الاستيراد هيتنفذ في الذاكرة وبعدين حفظه يفشل. */
  env.failAfter = env.writes;
  const r = await env.api.call('importBackup',
    { json: JSON.stringify(changed) });
  assert.strictEqual(r.ok, false, 'الاستيراد اللي ما اتحفظش ما ينجحش');
  assert.strictEqual(r.persistFailed, true);
  assert.strictEqual(r.state.projects[0].name, 'مشروع أصلي',
    'الحالة في الذاكرة رجعت للأصلية (rollback)');
  assert.strictEqual(env.stored().projects[0].name, 'مشروع أصلي',
    'اللي على القرص ما اتبدلش');
  env.failAfter = Infinity;
  const retry = await env.api.call('retryPersist', {});
  assert.strictEqual(retry.ok, true);
  assert.strictEqual(env.stored().projects[0].name, 'مشروع أصلي');
});

test('XSS رابط خارجي: GitHub https بس، وjavascript يترفض', async () => {
  const env = browserEnv(seedStore({}));
  await env.api.call('getState', {});
  const bad = await env.api.call('openExternal',
    { url: 'javascript:alert(1)' });
  assert.strictEqual(bad.ok, false);
  const bad2 = await env.api.call('openExternal',
    { url: 'https://evil.example.com/x' });
  assert.strictEqual(bad2.ok, false);
  const good = await env.api.call('openExternal',
    { url: 'https://github.com/hamedalshnawy-bot/Construction-company-erp/releases' });
  assert.strictEqual(good.ok, true);
  const app = read('src/renderer/app.js');
  assert.match(app, /\^https:/, 'الواجهة ما تفتحش غير https في الاحتياطي');
  assert.match(read('src/renderer/styles.css'),
    /\.persist-banner[^{]*\{display:none !important\}|\.no-print,\.persist-banner/,
    'تنبيه الحفظ ما يطبعش');
});
