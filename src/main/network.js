'use strict';
/*
 * network.js — الشبكة المحلية (LAN) لبرنامج إدارة شركات المقاولات.
 *
 * نموذج حامد المحسوم:
 * - جهاز المدير رئيسي على شبكة المكتب مع 3 موظفين، لكل موظف حساب وصلاحيات،
 *   والحركة باسمه من جلسة الخادم (لا من كلام العميل).
 * - المدير يأخذ الجهاز للبيت ويفتحه محليًا عادي (وضع رئيسي لا يعطّل المحلي).
 * - عند غياب الرئيسي الموظفون إدخال جديد فقط في صندوق صادر محلي مشفر،
 *   وممنوع تعديل/حذف/إلغاء/اعتماد/ترحيل/إعدادات/مرفقات/قيود محاسبية.
 * - عند العودة دمج تلقائي idempotent بأرقام نهائية من الرئيسي، والتعارض
 *   لقائمة مراجعة المدير — لا يضيع ولا يندمج صامتًا.
 * - لا إنترنت: الخادم يرفض أي عنوان بعيد غير خاص (loopback/RFC1918/link-local).
 *
 * الأمان باختصار:
 * - اقتران برمز 10 أحرف صالح 10 دقائق، استعمال واحد، وحد محاولات؛ حمولة
 *   الاقتران مشفرة AES-256-GCM بمفتاح PBKDF2 (210000 دورة على الأقل)
 *   مشتق من الرمز، والرمز نفسه يتولد بـrejection sampling بلا انحياز،
 *   ودخول المدير (admin) عبر الشبكة ممنوع — موظفون فقط بحساباتهم.
 * - خادم الرئيسي مربوط افتراضيًا بعنوان LAN خاص واحد محدد (أول عنوان
 *   خاص تلقائيًا أو المحفوظ في الإعدادات) + loopback للعمل المحلي،
 *   و0.0.0.0 (كل الواجهات) خيار متقدم صريح فقط لا افتراضي أبدًا.
 * - اكتشاف UDP صامت تمامًا لأي مرسل: الرد (الاسم/الإصدار/المنفذ) فقط
 *   لطلب يحمل إثبات HMAC بمفتاح الاقتران النشط (الموظف يكتب رمز
 *   الاقتران الأول) أو بمفتاح جهاز مقترن أصلًا، مع timestamp وnonce
 *   ضد إعادة الإرسال. الإدخال اليدوي للعنوان يفضل متاحًا دائمًا.
 * - تغيير كلمة مرور حساب الموظف على الرئيسي (26.1.3) مسار ذاتي
 *   مصادق عليه بجلسة الشبكة والحالية، ثم إعادة تشفير الصادر واللقطة
 *   محليًا ذريًا؛ فشل المحلي يحاول رجوع المركزي، ومسار إعادة تشفير
 *   ملفات الجهاز/الاسترداد منفصل التسمية ولا يدّعي تغيير الحساب.
 * - كل طلبات /api مغلفة AES-256-GCM بمفتاح HKDF من device token، مع nonce
 *   وtimestamp (نافذة ±5 دقائق وكاش nonce ضد إعادة الإرسال)، وجلسة خادم بعد
 *   الدخول (خمول 60 دقيقة ومطلق 8 ساعات)، وحدود حجم ومعدل.
 * - كلمات المرور لا تُحفظ على القرص ولا تُسجل في اللوج أبدًا؛ باسورد الموظف
 *   في الذاكرة فقط بعد الدخول (لمفتاح الصادر المشفر وإعادة الدخول الصامتة).
 * - توكن الجهاز على العميل محفوظ في network.json داخل userData (مجلد
 *   مستخدم ويندوز المحمي بصلاحيات حسابه) لأن العميل يحتاجه بعد إعادة
 *   التشغيل؛ الخادم لا يحفظ إلا بصمته SHA-256، والمدير يقدر يلغي الجهاز
 *   في أي وقت من قائمة الأجهزة فيبطل التوكن فورًا.
 * - صندوق الصادر ولقطة الحالة مشفران AES-GCM بمفتاح scrypt من باسورد
 *   الموظف، فلا يظهر مبلغ ولا اسم على قرص جهاز الموظف.
 * - الموظف يُبلّغ الرئيسي بعدد عناصر الصادر المعلقة فقط (outboxPending،
 *   بلا أي محتوى) مع كل طلب موثّق، فيظهر للمدير في قائمة الأجهزة مع
 *   وقت الإبلاغ؛ وملف الأجهزة يُحفظ مجمّعًا (آخر ظهور لا يكتب مع كل
 *   طلب) مع حفظ فوري عند الإيقاف/الإلغاء/الاقتران/تغيّر العدد.
 *
 * واجهة db adapter المعتمدة حرفيًا (يوفرها db.js):
 *   handleAs(userId, action, data), getStateAs(userId),
 *   verifyLogin(userId, password), findUserIdByUsername(username),
 *   recordExists(action, data), withTransaction(fn),
 *   syncGet(key), syncPut(record), syncList(status?),
 *   syncIdMapGet(deviceId, tempId), syncIdMapPut(deviceId, tempId, realId),
 *   auditAs(userId, action, entityType, entityId, label, details),
 *   currentLocalUser()
 */
const http = require('http');
const dgram = require('dgram');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Rules = require('../shared/network-rules');
const Logic = require('../shared/logic');
/* ج4: دوال نقية وثوابت في ملف مستقل — نفس الأسماء والسلوك */
const {
  PAIRING_PBKDF2_ITERATIONS, PAIRING_CODE_LENGTH, PAIRING_CODE_ALPHABET,
  DEVICE_SAVE_INTERVAL_MS,
  stableStringify, isPrivateAddress, resolveBindAddress,
  normalizePairingCode, pairingKey, generatePairingCode,
  validOutboxPending
} = require('./network-helpers');

const DEFAULT_PORT = 48123;
const DEFAULT_DISCOVERY_PORT = 48124;
const PAIRING_TTL_MS = 10 * 60 * 1000;
const PAIRING_MAX_ATTEMPTS = 5;
const SESSION_IDLE_MS = 60 * 60 * 1000;
const SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000;
const TIMESTAMP_WINDOW_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const MAX_SYNC_ITEM_BYTES = 1 * 1024 * 1024;
const RATE_LIMIT_PER_MINUTE = 120;
const LOGIN_RATE_PER_MINUTE = 10;
const MONITOR_MS = 20 * 1000;
const DISCOVER_MS = 1200;
const APP_TAG = 'construction-erp-network';

const VERSION_MISMATCH_ERROR =
  'إصدار البرنامج على الجهاز ده مختلف عن إصدار جهاز المدير الرئيسي — ' +
  'حدّث الجهازين لنفس الإصدار الأول عشان الكتابة والمزامنة يشتغلوا.';
const OFFLINE_ERROR =
  'جهاز المدير الرئيسي مش متاح على الشبكة دلوقتي. تقدر تدخّل جديد بس ' +
  'وهيتحفظ في صندوق الصادر لحد ما الرئيسي يرجع ويندمج تلقائيًا.';
const NOT_PAIRED_ERROR =
  'الجهاز ده لسه مش مربوط بجهاز المدير الرئيسي — اربطه الأول برمز ' +
  'الاقتران اللي المدير يطلّعه من جهازه.';
const REVOKED_ERROR =
  'المدير لغى ربط الجهاز ده من جهاز الرئيسي — لو ده غلط، اطلب منه ' +
  'رمز اقتران جديد واربط الجهاز من الأول.';

/* أكشنز ممنوعة عبر الشبكة حتى لو متصل (دفاع إضافي فوق صلاحيات db):
 * إعدادات الباسورد والحسابات والمسح والاستيراد شغل المدير محليًا فقط. */
const NETWORK_FORBIDDEN_ACTIONS = new Set([
  'login', 'logout', 'setupPasswords', 'changePasswords', 'saveUser',
  'deleteUser', 'wipeAll', 'importBackup', 'seedDemo'
]);

/* ---------------- أدوات عامة ---------------- */

const nowIso = (ms) => new Date(ms).toISOString();
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

const sha256Hex = (input) =>
  crypto.createHash('sha256').update(input).digest('hex');
const payloadHashOf = (action, data) =>
  sha256Hex(stableStringify({ action, data }));

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family === 'IPv4' && !info.internal &&
          isPrivateAddress(info.address) && !out.includes(info.address))
        out.push(info.address);
    }
  }
  return out;
}

/* ---------------- تشفير ---------------- */

function encryptJson(key, obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(obj), 'utf8')), cipher.final()
  ]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}
function decryptJson(key, enc) {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm', key, Buffer.from(enc.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(enc.tag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(enc.data, 'base64')), decipher.final()
  ]);
  return JSON.parse(plain.toString('utf8'));
}

/*
 * ن4: إثبات اكتشاف UDP. الإثبات HMAC بمفتاح مشتق أصلًا ببطء
 * (مفتاح الاقتران PBKDF2 أو مفتاح جهاز مقترن HKDF من توكنه) على
 * timestamp+nonce، فاللي يتنصت على الشبكة ما يقدرش يرجع منه لرمز
 * الاقتران أسرع من كسر PBKDF2 نفسه، وإعادة إرسال نفس الإثبات
 * تترفض بالـnonce ونافذة الوقت. السر نفسه ما بيتبعتش أبدًا.
 */
function discoveryProof(key, ts, nonce) {
  return crypto.createHmac('sha256', key)
    .update('construction-erp-discovery-v1:' + ts + ':' + nonce)
    .digest('hex');
}
function verifyDiscoveryProof(key, ts, nonce, proof) {
  if (!key || !nonce || !proof) return false;
  return timingSafeEqualStr(
    discoveryProof(key, ts, nonce), String(proof).toLowerCase());
}

/*
 * قرار الرد على طلب اكتشاف — دالة نقية للاختبار من غير UDP:
 * context = { now, pairingKey, pairingExpiresAt,
 *             device: {tokenHash, revoked} | null }
 * أي نقص/غلط/انتهاء/إلغاء = false (صمت كامل على الشبكة).
 * فحص إعادة الإرسال (nonce) مسؤولية المعالج لأنه حالة ذاكرة.
 */
function checkDiscoveryRequest(req, context) {
  context = context || {};
  if (!req || req.app !== APP_TAG || req.type !== 'discover') return false;
  const ts = Number(req.ts || 0);
  const nonce = String(req.nonce || '');
  if (!ts || Math.abs(context.now - ts) > TIMESTAMP_WINDOW_MS) return false;
  if (!nonce || nonce.length > 64) return false;
  let key = null;
  if (req.proofType === 'device') {
    if (!context.device || context.device.revoked) return false;
    key = apiKeyFromTokenHash(context.device.tokenHash);
  } else {
    if (!context.pairingKey ||
        context.pairingExpiresAt < context.now) return false;
    key = context.pairingKey;
  }
  return verifyDiscoveryProof(key, ts, nonce, req.proof);
}

/* مفتاح /api: HKDF من بصمة التوكن (الخادم عنده البصمة بس، والعميل يحسبها). */
function apiKeyFromTokenHash(tokenHashHex) {
  return Buffer.from(crypto.hkdfSync('sha256',
    Buffer.from(tokenHashHex, 'hex'),
    Buffer.from('construction-erp-net-v1'),
    Buffer.from('api-envelope'), 32));
}
const apiKeyFromToken = (token) => apiKeyFromTokenHash(sha256Hex(token));

/* ملف مشفر بمفتاح scrypt من باسورد الموظف (الصادر واللقطة). */
function encryptFileJson(password, obj, extraMeta) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, 32);
  return Object.assign({
    v: 1, kdf: 'scrypt', salt: salt.toString('base64')
  }, extraMeta || {}, { enc: encryptJson(key, obj) });
}
function decryptFileJson(password, envelope) {
  const key = crypto.scryptSync(
    String(password), Buffer.from(envelope.salt, 'base64'), 32);
  return decryptJson(key, envelope.enc);
}

/* محقق دخول أوفلاين PBKDF2: يثبت الباسورد من غير ما يخزّنه. */
function makeOfflineVerifier(userId, password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(String(password), salt, 120000, 32, 'sha256');
  return { userId, salt: salt.toString('base64'),
    hash: hash.toString('base64'), iterations: 120000 };
}
function checkOfflineVerifier(verifier, userId, password) {
  if (!verifier || verifier.userId !== userId) return false;
  const hash = crypto.pbkdf2Sync(String(password || ''),
    Buffer.from(verifier.salt, 'base64'),
    verifier.iterations || 120000, 32, 'sha256');
  return timingSafeEqualStr(hash.toString('base64'), verifier.hash);
}

function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function readJsonFile(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return null; }
}

/* ---------------- إنشاء الشبكة ---------------- */
/*
 * opts الأساسية: { db, userDataDir, appVersion, log }
 * opts اختيارية (للاختبارات أساسًا): { port, discoveryPort, monitorMs,
 *   pairingTtlMs, requestTimeoutMs, deviceSaveMs, now }
 */
function createNetwork(opts) {
  opts = opts || {};
  const db = opts.db;
  const userDataDir = opts.userDataDir;
  const appVersion = String(opts.appVersion || '');
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  const nowMs = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const configFile = path.join(userDataDir, 'network.json');
  const mainFile = path.join(userDataDir, 'network-main.json');
  const outboxFile = path.join(userDataDir, 'network-outbox.enc.json');
  const snapshotFile = path.join(userDataDir, 'network-snapshot.enc.json');

  /* إعدادات محفوظة: mode + بيانات الاقتران للعميل.
   * توكن الجهاز هنا بنصه الصريح داخل userData (انظر التعليق أعلى الملف) —
   * الخادم يحفظ بصمته فقط والمدير يقدر يلغيه في أي وقت. */
  let config = Object.assign({
    mode: 'single', deviceName: '', host: '', port: DEFAULT_PORT,
    deviceId: '', token: '', user: null, offlineVerifier: null,
    mainDeviceName: '', lastSyncAt: '',
    /* ن2: عنوان ربط خادم الرئيسي المحفوظ — فاضي = تلقائي أول LAN خاص */
    bindAddress: ''
  }, readJsonFile(configFile) || {});
  let mainData = Object.assign({ deviceName: '', devices: [] },
    readJsonFile(mainFile) || {});
  if (!Array.isArray(mainData.devices)) mainData.devices = [];

  /* حالة ذاكرة فقط — لا تُحفظ: الباسورد والجلسات والمفاتيح.
   * servers: خادم على عنوان الربط المحدد + خادم loopback بنفس المنفذ
   * (نفس المعالج) عشان العمل المحلي والاختبارات ما يتكسروش. */
  let servers = [], serverPort = 0, udp = null, udpPort = 0;
  let boundPrimary = '', boundAddresses = [], bindSource = '',
    bindFallback = false;
  let pairing = null; /* {code, key, expiresAt, attempts} — key ذاكرة فقط */
  const sessions = new Map(); /* sessionToken -> {userId,user,deviceId,createdAt,lastSeenAt} */
  const nonceCache = new Map(); /* deviceId -> Map(nonce -> expiryMs) */
  const rateBuckets = new Map(); /* key -> [timestamps] */
  let sessionToken = '', sessionUser = null, employeePassword = '';
  let connected = false, lastError = '', autoLoginBlocked = false;
  let snapshot = null, outbox = null; /* null = لسه ما اتفكش تشفيره */
  /* ن1/ن5: هل حاولنا فك الملفات المحلية في الجلسة دي؟ بيفرّق بين
   * «لسه ما دخلش» و«دخل والملف مقفول بالباسورد القديم» في status. */
  let localFilesUnlockAttempted = false, offlineRecoveredOpenOnly = false;
  let monitorTimer = null, monitorBusy = false, syncBusy = false;

  const saveConfig = () => writeJsonAtomic(configFile, config);
  const saveMain = () => writeJsonAtomic(mainFile, mainData);

  /*
   * ج3: حفظ مجمّع لملف الأجهزة. آخر ظهور (lastSeenAt) وإبلاغ عدد
   * الصادر يتحدثوا في الذاكرة فورًا ويظهروا في status على طول، لكن
   * كتابة الملف ما تحصلش مع كل طلب: نعلّم mainDirty ونحفظ كل
   * DEVICE_SAVE_INTERVAL_MS (60 ثانية) بمؤقّت unref. الحفظ الفوري
   * عند: إيقاف الخادم (stopServer)، إلغاء/فك ربط جهاز، اقتران جديد،
   * تغيّر قيمة outboxPending المُبلَّغة، وتغيير اسم الجهاز — وكلها
   * عبر saveMainNow/flushMainSave، فلا فقدان عند الإغلاق النظيف،
   * وأقصى ما يضيع عند قتل مفاجئ آخر ظهور/وقت إبلاغ بنفس القيمة.
   */
  let mainDirty = false, mainSaveTimer = null;
  const deviceSaveMs = opts.deviceSaveMs != null
    ? opts.deviceSaveMs : DEVICE_SAVE_INTERVAL_MS;
  function scheduleMainSave() {
    if (mainSaveTimer) return;
    mainSaveTimer = setTimeout(() => {
      mainSaveTimer = null;
      flushMainSave();
    }, deviceSaveMs);
    if (typeof mainSaveTimer.unref === 'function') mainSaveTimer.unref();
  }
  function markMainDirty() {
    mainDirty = true;
    scheduleMainSave();
  }
  /* حفظ فوري لو في تغييرات معلقة؛ الفشل يعلّم dirty ويعيد الجدولة
   * بدل ما يوقع الطلب (آخر ظهور مش حرج)، ويسجل في اللوج. */
  function flushMainSave() {
    if (mainSaveTimer) { clearTimeout(mainSaveTimer); mainSaveTimer = null; }
    if (!mainDirty) return;
    try {
      saveMain();
      mainDirty = false;
    } catch (err) {
      log('network: device file save failed: ' + (err && err.message));
      scheduleMainSave();
    }
  }
  /* حفظ فوري إجباري للأحداث المهمة (اقتران/إلغاء/اسم جهاز): يكتب
   * حتى لو مفيش dirty معلّق، والفشل يرمي زي سلوك saveMain الأصلي
   * مع بقاء dirty معلّمًا ومجدولًا لإعادة المحاولة. */
  function saveMainNow() {
    if (mainSaveTimer) { clearTimeout(mainSaveTimer); mainSaveTimer = null; }
    try {
      saveMain();
      mainDirty = false;
    } catch (err) {
      mainDirty = true;
      scheduleMainSave();
      throw err;
    }
  }
  const deviceName = () =>
    config.deviceName || mainData.deviceName || os.hostname() || 'جهاز';
  const isMain = () => config.mode === 'main';
  const isEmployee = () => config.mode === 'employee';
  const isPaired = () => !!(config.deviceId && config.token && config.host);

  function safeAudit(userId, action, entityType, entityId, label, details) {
    try { db.auditAs(userId, action, entityType, entityId, label, details || ''); }
    catch (err) { log('network audit failed: ' + (err && err.message)); }
  }

  function rateLimited(key, limit) {
    const t = nowMs();
    const arr = (rateBuckets.get(key) || []).filter(x => t - x < 60000);
    arr.push(t);
    rateBuckets.set(key, arr);
    return arr.length > limit;
  }
  function nonceSeen(deviceId, nonce) {
    const t = nowMs();
    let per = nonceCache.get(deviceId);
    if (!per) { per = new Map(); nonceCache.set(deviceId, per); }
    for (const [n, exp] of per) if (exp < t) per.delete(n);
    if (per.has(nonce)) return true;
    per.set(nonce, t + TIMESTAMP_WINDOW_MS * 2);
    return false;
  }

  /* ================= جهة الرئيسي: دمج الصادر ================= */

  function resultLabelFor(action, result, realId) {
    if (result && result.resultLabel) return String(result.resultLabel);
    const state = result && result.state;
    if (state && realId) {
      for (const key of Object.keys(state)) {
        const arr = state[key];
        if (!Array.isArray(arr)) continue;
        const found = arr.find(x => x && String(x.id) === String(realId));
        if (!found) continue;
        const bits = [found.voucherNo || found.number || found.checkNo || '',
          found.code && found.name ? found.code + ' — ' + found.name
            : (found.name || found.title || '')].filter(Boolean);
        if (bits.length) return bits.join(' — ');
      }
    }
    return (Rules.ACTION_LABELS[action] || action) +
      (realId ? ' (' + realId + ')' : '');
  }

  /* استبدال مراجع tmp- المعروفة من idmap؛ يرجع اسم مرجع مجهول أو null.
   * معرّف السجل نفسه يُستثنى (يتحول لUUID حقيقي جديد في خطوة تالية). */
  function substituteTmpRefs(deviceId, action, data) {
    const ownId = Rules.payloadRecordId(action, data);
    let unknown = null;
    const walk = (value) => {
      if (typeof value === 'string') {
        if (Rules.isTempId(value) && value !== ownId) {
          const real = db.syncIdMapGet(deviceId, value);
          if (real) return real;
          unknown = unknown || value;
        }
        return value;
      }
      if (Array.isArray(value)) return value.map(walk);
      if (value && typeof value === 'object') {
        const out = {};
        for (const k of Object.keys(value)) out[k] = walk(value[k]);
        return out;
      }
      return value;
    };
    return { data: walk(data), unknown };
  }

  /*
   * دمج عنصر صادر واحد في معاملة واحدة على الرئيسي.
   * idempotent: نفس المفتاح merged يرجع النتيجة المخزنة دون تنفيذ،
   * واختلاف payloadHash لنفس المفتاح رفض أمني لا يمس السجل الأصلي.
   * أي فشل/تأكيد مطلوب/سجل موجود/أكشن غير create-only = conflict بالسبب
   * والحمولة الأصلية لقائمة مراجعة المدير.
   */
  function processSyncItem(device, user, item, processOpts) {
    processOpts = processOpts || {};
    const key = String((item && item.key) || '');
    const action = String((item && item.action) || '');
    const originalData = clone((item && item.data) || {});
    const label = Rules.ACTION_LABELS[action] || action;
    if (!key || !action)
      return { key, status: 'rejected', reason: 'عنصر مزامنة ناقص المفتاح أو نوع العملية' };
    if (Buffer.byteLength(JSON.stringify(item), 'utf8') > MAX_SYNC_ITEM_BYTES)
      return { key, status: 'rejected',
        reason: 'عنصر المزامنة أكبر من الحد المسموح (1 ميجا) — قسّمه أو سجّله وانت متصل' };

    return db.withTransaction(() => {
      const existing = db.syncGet(key);
      const hash = payloadHashOf(action, originalData);
      if (existing) {
        if (existing.payloadHash !== hash) {
          safeAudit(user.id, 'network_sync_rejected', 'sync', key,
            'رفض أمني: نفس مفتاح المزامنة بحمولة مختلفة (' + label + ')',
            'جهاز: ' + device.name);
          return { key, status: 'rejected',
            reason: 'رفض أمني: وصل نفس مفتاح المزامنة بحمولة مختلفة، فاترفض من غير ما يمس الأصلي' };
        }
        if (existing.status === 'merged')
          return { key, status: 'merged', resultId: existing.resultId,
            resultLabel: existing.resultLabel };
        if (existing.status === 'rejected')
          return { key, status: 'rejected', reason: existing.reason };
        if (!processOpts.retryConflict)
          return { key, status: 'conflict', reason: existing.reason };
        /* retryConflict: المدير وافق على إعادة المحاولة من قائمة المراجعة */
      }

      const baseRecord = {
        key, deviceId: device.id, userId: user.id,
        userName: user.name || user.username || '',
        action, payloadJson: JSON.stringify(originalData), payloadHash: hash,
        status: 'conflict', reason: '', resultId: null, resultLabel: '',
        createdAt: (item && item.createdAt) || nowIso(nowMs()),
        receivedAt: existing ? existing.receivedAt : nowIso(nowMs()),
        resolvedAt: null, resolvedBy: null
      };
      const toConflict = (reason) => {
        const rec = Object.assign({}, baseRecord,
          { status: 'conflict', reason: String(reason || 'تعارض غير معروف') });
        db.syncPut(rec);
        safeAudit(user.id, 'network_conflict', 'sync', key,
          'تعارض مزامنة يحتاج مراجعة المدير: ' + label, rec.reason);
        return { key, status: 'conflict', reason: rec.reason };
      };

      if (item.payloadHash && item.payloadHash !== hash)
        return toConflict('بصمة الحمولة مش مطابقة لمحتواها — العنصر اتحط في المراجعة احتياطيًا');
      if (!Rules.isCreateOnly(action, originalData))
        return toConflict(Rules.offlineForbiddenReason(action, originalData) ||
          'العملية دي مش إنشاء جديد، فما تندمجش من صندوق الصادر');

      const substituted = substituteTmpRefs(device.id, action, originalData);
      if (substituted.unknown)
        return toConflict('العملية مربوطة بسجل لسه ما اتزامنش على الرئيسي (' +
          substituted.unknown + ') — زامِن السجل الأصلي الأول أو راجع المدير');
      const data = substituted.data;
      delete data.sessionToken;
      /* 26.1.5: قبول المدير من قائمة المراجعة هو التأكيد الصريح
       * على التكرار، بعد مطابقة بصمة الحمولة أعلاه. التأكيد لا
       * يتجاوز الصلاحيات أو الفترة المقفلة؛ handleAs يفحصهما. */
      if (processOpts.confirmDuplicate === true)
        data.confirmDuplicate = true;

      /* المعرّف المؤقت نفسه يتحول لUUID حقيقي جديد ويتحفظ الربط،
       * ورقم السند المؤقت يتشال حتى يأخذ الرقم النهائي من الرئيسي. */
      let realId = Rules.payloadRecordId(action, data);
      const tempId = (item && item.tempId) ||
        (Rules.isTempId(realId) ? realId : null);
      if (Rules.isTempId(realId)) {
        const mapped = db.syncIdMapGet(device.id, realId);
        if (mapped)
          return toConflict('السجل ده اتزامن قبل كده برقم نهائي (' + mapped +
            ') — راجع المدير قبل أي إعادة');
        realId = crypto.randomUUID();
        Rules.setPayloadRecordId(action, data, realId);
      }
      if (action === 'saveVoucher' || action === 'saveTransfer') {
        if (data.tx) delete data.tx.voucherNo;
        delete data.voucherNo;
      }

      let exists = false;
      try { exists = !!db.recordExists(action, clone(data)); }
      catch (err) { return toConflict('تعذّر التحقق من وجود السجل: ' + err.message); }
      /* قبول المدير يتجاوز وجودًا دلاليًا (نفس الاسم/الرقم) لسجل
       * جديد مؤقت، لكنه لا يحوّل معرّفًا قائمًا صريحًا إلى تعديل. */
      const managerConfirmedNewDuplicate =
        processOpts.confirmDuplicate === true &&
        (!!tempId || !Rules.payloadRecordId(action, originalData));
      if (exists && !managerConfirmedNewDuplicate)
        return toConflict('في سجل موجود أصلًا على الرئيسي بنفس البيانات — ' +
          'راجع المدير عشان ما يتكررش');

      let result;
      try { result = db.handleAs(user.id, action, data); }
      catch (err) { return toConflict('فشل تنفيذ العملية على الرئيسي: ' + err.message); }
      if (!result || result.ok === false)
        return toConflict((result && result.error) ||
          'الرئيسي رفض العملية من غير سبب واضح');
      if (result.requiresConfirmation)
        return toConflict('العملية محتاجة تأكيد المدير على الرئيسي قبل ما تتسجل');

      const resultId = (result.resultId != null ? String(result.resultId)
        : (realId || Rules.payloadRecordId(action, data) || null));
      if (tempId && resultId) db.syncIdMapPut(device.id, tempId, resultId);
      const resultLabel = resultLabelFor(action, result, resultId);
      db.syncPut(Object.assign({}, baseRecord, {
        status: 'merged', reason: '', resultId, resultLabel,
        resolvedAt: nowIso(nowMs()),
        resolvedBy: processOpts.resolvedBy || null
      }));
      safeAudit(user.id, 'network_merge', 'sync', key,
        'اندمج من صندوق صادر ' + (user.name || '') + ': ' + resultLabel,
        'جهاز: ' + device.name);
      return { key, status: 'merged', resultId, resultLabel };
    });
  }

  /* ================= جهة الرئيسي: الخادم ================= */

  function dropDeviceSessions(deviceId) {
    for (const [token, s] of sessions)
      if (s.deviceId === deviceId) sessions.delete(token);
  }
  function findDevice(deviceId) {
    return mainData.devices.find(d => d.id === deviceId) || null;
  }
  function touchDevice(device) {
    device.lastSeenAt = nowIso(nowMs());
    markMainDirty(); /* ج3: كتابة مجمّعة، والذاكرة/status محدّثان فورًا */
  }
  /*
   * ج1: إبلاغ عدد عناصر الصادر المعلقة من جهاز الموظف — عدد فقط،
   * بلا أي محتوى (لا أسماء ولا مبالغ ولا عمليات). قيمة صالحة
   * (صحيح >= 0) تتخزن مع وقت الاستلام وتظهر في status.devices؛
   * قيمة فاسدة تُتجاهل تمامًا. تغيّر القيمة = حفظ فوري، ونفس
   * القيمة = تحديث وقت الإبلاغ في الذاكرة وحفظ مجمّع (ج3).
   */
  function recordOutboxReport(device, value) {
    const pending = validOutboxPending(value);
    if (pending === null) return;
    const changed = device.outboxPending !== pending;
    device.outboxPending = pending;
    device.outboxReportedAt = nowIso(nowMs());
    if (changed) {
      mainDirty = true;
      flushMainSave();
    } else {
      markMainDirty();
    }
  }

  function sendJson(res, statusCode, obj) {
    const body = Buffer.from(JSON.stringify(obj), 'utf8');
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length
    });
    res.end(body);
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          const err = new Error('حجم الطلب أكبر من الحد المسموح');
          err.statusCode = 413;
          reject(err);
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  function handlePair(req, res, body, remote) {
    const fail = (statusCode, error) => sendJson(res, statusCode, { ok: false, error });
    if (rateLimited('pair:' + remote, 20))
      return fail(429, 'محاولات اقتران كتير في وقت قصير — استنى دقيقة وحاول تاني');
    if (!pairing || pairing.expiresAt < nowMs()) {
      pairing = null;
      return fail(403, 'رمز الاقتران منتهي أو مش موجود — اطلب من المدير رمز جديد من جهازه');
    }
    /* المفتاح محسوب مرة واحدة وقت توليد الرمز ومحفوظ في الذاكرة بس */
    const key = pairing.key || pairingKey(pairing.code);
    let payload;
    try { payload = decryptJson(key, body.enc || {}); }
    catch {
      pairing.attempts += 1;
      if (pairing.attempts >= PAIRING_MAX_ATTEMPTS) pairing = null;
      return fail(403, 'رمز الاقتران غلط — اتأكد من الرمز اللي على شاشة المدير وحاول تاني');
    }
    const failEnc = (error, code) => sendJson(res, 200,
      { ok: false, enc: encryptJson(key, { ok: false, error, code: code || '' }) });
    const username = String(payload.username || '').trim();
    const password = String(payload.password || '');
    const clientVersion = String(payload.version || '');
    if (clientVersion !== appVersion) {
      pairing.attempts += 1;
      if (pairing.attempts >= PAIRING_MAX_ATTEMPTS) pairing = null;
      return failEnc(VERSION_MISMATCH_ERROR, 'VERSION_MISMATCH');
    }
    const userId = username ? db.findUserIdByUsername(username) : null;
    if (!userId || userId === 'admin') {
      pairing.attempts += 1;
      if (pairing.attempts >= PAIRING_MAX_ATTEMPTS) pairing = null;
      return failEnc(userId === 'admin'
        ? 'دخول المدير عبر الشبكة ممنوع — الاقتران بحساب موظف بس، والمدير يدخل على جهازه محليًا'
        : 'اسم المستخدم ده مش موجود على جهاز الرئيسي — اتأكد من الاسم اللي المدير عملهولك');
    }
    const verified = db.verifyLogin(userId, password);
    if (!verified || !verified.ok) {
      pairing.attempts += 1;
      if (pairing.attempts >= PAIRING_MAX_ATTEMPTS) pairing = null;
      return failEnc((verified && verified.error) || 'الباسورد غلط');
    }
    const user = verified.user;
    if (!user || user.role === 'admin')
      return failEnc('دخول المدير عبر الشبكة ممنوع — الاقتران بحساب موظف بس');
    /* نجاح: الرمز استعمال واحد ويتلغي فورًا */
    pairing = null;
    const token = crypto.randomBytes(32).toString('base64url');
    const device = {
      id: crypto.randomUUID(),
      name: String(payload.deviceName || 'جهاز موظف').slice(0, 80),
      userId: user.id, userName: user.name || username,
      tokenHash: sha256Hex(token),
      createdAt: nowIso(nowMs()), lastSeenAt: nowIso(nowMs()), revoked: false
    };
    mainData.devices.push(device);
    saveMainNow(); /* اقتران جديد: حفظ فوري (ج3) */
    safeAudit(user.id, 'network_pair', 'device', device.id,
      'اقتران جهاز جديد: ' + device.name + ' بحساب ' + (user.name || username),
      'من عنوان ' + remote);
    log('network: paired device ' + device.name);
    return sendJson(res, 200, { ok: true, enc: encryptJson(key, {
      ok: true, deviceId: device.id, token, user,
      state: db.getStateAs(user.id), serverVersion: appVersion,
      deviceName: deviceName()
    }) });
  }

  function handleApi(req, res, body, remote) {
    const device = findDevice(String(body.deviceId || ''));
    if (!device)
      return sendJson(res, 401, { ok: false, code: 'UNKNOWN_DEVICE',
        error: 'الجهاز ده مش مربوط بالرئيسي — اربطه برمز اقتران من المدير' });
    if (rateLimited('api:' + remote + '|' + device.id, RATE_LIMIT_PER_MINUTE))
      return sendJson(res, 429, { ok: false,
        error: 'طلبات كتير في وقت قصير — استنى دقيقة وحاول تاني' });
    const key = apiKeyFromTokenHash(device.tokenHash);
    const reply = (obj) => sendJson(res, 200, { ok: obj.ok !== false, enc: encryptJson(key, obj) });
    if (device.revoked)
      return reply({ ok: false, code: 'DEVICE_REVOKED', error: REVOKED_ERROR });
    let payload;
    try { payload = decryptJson(key, body.enc || {}); }
    catch {
      return sendJson(res, 401, { ok: false,
        error: 'تعذّر فك تشفير الطلب — ممكن ربط الجهاز اتلغى أو اتغيّر، اربطه من الأول' });
    }
    const ts = Number(payload.ts || 0);
    if (!ts || Math.abs(nowMs() - ts) > TIMESTAMP_WINDOW_MS)
      return reply({ ok: false, code: 'CLOCK_SKEW',
        error: 'ساعة الجهاز ده مختلفة عن ساعة الرئيسي بأكتر من 5 دقائق — ظبّط التاريخ والوقت على الجهازين' });
    if (!payload.nonce || nonceSeen(device.id, String(payload.nonce)))
      return reply({ ok: false, code: 'REPLAY',
        error: 'الطلب ده وصل قبل كده واترفض احتياطيًا — حدّث البيانات وحاول تاني' });
    touchDevice(device);
    /* ج1: طلب موثّق بتوكن الجهاز (فك التشفير + nonce + وقت) —
     * سجّل عدد الصادر المُبلَّغ إن وُجد وصالح، أيًا كان نوع الطلب
     * (ping/login/sync/action/...)، عدد فقط بلا محتوى. */
    recordOutboxReport(device, payload.outboxPending);

    const type = String(payload.type || '');
    const clientVersion = String(payload.version || '');
    const versionOk = clientVersion === appVersion;

    if (type === 'ping')
      return reply({ ok: true, serverVersion: appVersion,
        deviceName: deviceName(), versionOk });

    if (type === 'login') {
      if (rateLimited('login:' + remote + '|' + device.id, LOGIN_RATE_PER_MINUTE))
        return reply({ ok: false, error: 'محاولات دخول كتير في وقت قصير — استنى دقيقة وحاول تاني' });
      const username = String(payload.username || '').trim();
      const userId = username ? db.findUserIdByUsername(username) : null;
      if (!userId || userId === 'admin')
        return reply({ ok: false, error: userId === 'admin'
          ? 'دخول المدير عبر الشبكة ممنوع — المدير يدخل على جهازه محليًا'
          : 'اسم المستخدم ده مش موجود على جهاز الرئيسي' });
      if (userId !== device.userId)
        return reply({ ok: false,
          error: 'الجهاز ده مربوط بحساب تاني — ادخل بالحساب اللي اتربط بيه أو اطلب من المدير ربط جديد' });
      const verified = db.verifyLogin(userId, String(payload.password || ''));
      if (!verified || !verified.ok)
        return reply({ ok: false, error: (verified && verified.error) || 'الباسورد غلط' });
      const user = verified.user;
      if (!user || user.role === 'admin')
        return reply({ ok: false, error: 'دخول المدير عبر الشبكة ممنوع' });
      const token = crypto.randomBytes(32).toString('base64url');
      sessions.set(token, { userId: user.id, user, deviceId: device.id,
        createdAt: nowMs(), lastSeenAt: nowMs() });
      safeAudit(user.id, 'network_login', 'device', device.id,
        'دخول عبر الشبكة: ' + (user.name || username) + ' من ' + device.name, '');
      return reply({ ok: true, sessionToken: token, user,
        state: db.getStateAs(user.id), serverVersion: appVersion,
        deviceName: deviceName(), versionOk });
    }

    /* باقي الأنواع محتاجة جلسة خادم صالحة */
    const session = sessions.get(String(payload.sessionToken || ''));
    if (!session || session.deviceId !== device.id)
      return reply({ ok: false, code: 'SESSION_EXPIRED',
        error: 'جلسة الشبكة انتهت — سجّل دخولك تاني' });
    if (nowMs() - session.lastSeenAt > SESSION_IDLE_MS ||
        nowMs() - session.createdAt > SESSION_ABSOLUTE_MS) {
      sessions.delete(String(payload.sessionToken));
      return reply({ ok: false, code: 'SESSION_EXPIRED',
        error: 'جلسة الشبكة انتهت لطول الوقت — سجّل دخولك تاني' });
    }
    session.lastSeenAt = nowMs();
    const user = session.user;

    if (type === 'logout') {
      sessions.delete(String(payload.sessionToken));
      return reply({ ok: true });
    }
    if (type === 'disconnect') {
      device.revoked = true;
      saveMainNow(); /* فك ربط: حفظ فوري (ج3) */
      dropDeviceSessions(device.id);
      safeAudit(user.id, 'network_revoke', 'device', device.id,
        'الموظف فك ربط جهازه بنفسه: ' + device.name, '');
      return reply({ ok: true });
    }
    if (type === 'getState')
      return reply({ ok: true, state: db.getStateAs(user.id),
        serverVersion: appVersion, versionOk });

    /* الكتابة والمزامنة بإصدار مطابق فقط */
    if (!versionOk)
      return reply({ ok: false, code: 'VERSION_MISMATCH', error: VERSION_MISMATCH_ERROR });

    if (type === 'changeOwnPassword') {
      if (rateLimited('change-password:' + remote + '|' + device.id,
          LOGIN_RATE_PER_MINUTE))
        return reply({ ok: false,
          error: 'محاولات تغيير كلمة مرور كتير في وقت قصير — استنى دقيقة وحاول تاني' });
      if (typeof db.changeOwnPassword !== 'function')
        return reply({ ok: false,
          error: 'تغيير كلمة مرور الحساب على الرئيسي مش متاح في إصدار الرئيسي ده — حدّث الجهازين لنفس الإصدار' });
      let result;
      try {
        result = db.changeOwnPassword(user.id,
          String(payload.currentPassword || ''),
          String(payload.newPassword || ''));
      } catch (err) {
        result = { ok: false,
          error: 'حصلت مشكلة على الرئيسي أثناء تغيير كلمة مرور الحساب: ' +
            err.message };
      }
      if (result && result.ok) {
        /* جلسة الجهاز الحالي تفضل، وباقي جلسات نفس الحساب تتلغي */
        for (const [token, other] of sessions) {
          if (other.userId === user.id &&
              token !== String(payload.sessionToken || ''))
            sessions.delete(token);
        }
        session.user = clone(result.user || user);
        safeAudit(user.id, 'network_password_change', 'device', device.id,
          'تغيير ذاتي لكلمة مرور الحساب على الرئيسي من ' + device.name, '');
      }
      return reply(Object.assign({}, result || { ok: false },
        { serverVersion: appVersion }));
    }
    if (type === 'action') {
      const action = String(payload.action || '');
      if (!action || Rules.isLocalAction(action) ||
          NETWORK_FORBIDDEN_ACTIONS.has(action))
        return reply({ ok: false,
          error: 'العملية دي ما بتتعملش عبر الشبكة — تتعمل على جهاز الرئيسي محليًا' });
      const data = clone(payload.data || {});
      delete data.sessionToken;
      let result;
      try { result = db.handleAs(user.id, action, data); }
      catch (err) { result = { ok: false, error: 'حصلت مشكلة على الرئيسي: ' + err.message }; }
      return reply(Object.assign({}, result, { serverVersion: appVersion }));
    }
    if (type === 'syncPush') {
      const items = Array.isArray(payload.items) ? payload.items : [];
      const results = items.map(item => processSyncItem(device, user, item));
      return reply({ ok: true, results, serverVersion: appVersion });
    }
    if (type === 'syncStatus') {
      const keys = Array.isArray(payload.keys) ? payload.keys.slice(0, 500) : [];
      const results = keys.map(k => {
        const rec = db.syncGet(String(k));
        return rec
          ? { key: rec.key, status: rec.status, reason: rec.reason,
              resultId: rec.resultId, resultLabel: rec.resultLabel }
          : { key: String(k), status: 'unknown' };
      });
      return reply({ ok: true, results });
    }
    return reply({ ok: false, error: 'نوع طلب شبكة مش معروف' });
  }

  /* ن2: خطة الربط الحالية — opts.bindAddress (اختبارات/تشغيل) يغلب
   * المحفوظ في الإعدادات، والفاضي تلقائي. error لو المحفوظ تالف/عام. */
  function plannedBind() {
    const configured = opts.bindAddress != null
      ? opts.bindAddress : (config.bindAddress || '');
    const valid = Rules.validateBindAddress(configured);
    if (!valid.ok) return { error: valid.error, configuredAddress: '',
      address: '', source: 'invalid', fallback: false, advanced: false };
    const resolved = resolveBindAddress(valid.address, lanAddresses());
    return Object.assign({}, resolved, {
      advanced: valid.address === '0.0.0.0',
      fromOptions: opts.bindAddress != null
    });
  }
  /* العناوين الفعلية: عنوان الربط المحدد + loopback دائمًا (عمل محلي
   * واقتران واختبارات على نفس الجهاز)، إلا لو هو نفسه loopback/الكل. */
  const bindListFor = (primary) =>
    (primary === '0.0.0.0' || primary === '127.0.0.1')
      ? [primary] : [primary, '127.0.0.1'];

  function httpHandler(req, res) {
    const remote = (req.socket && req.socket.remoteAddress) || '';
    if (!isPrivateAddress(remote)) {
      sendJson(res, 403, { ok: false,
        error: 'الاتصال من خارج الشبكة المحلية مرفوض' });
      return;
    }
    if (req.method !== 'POST' ||
        (req.url !== '/pair' && req.url !== '/api')) {
      sendJson(res, 404, { ok: false, error: 'مش موجود' });
      return;
    }
    readBody(req).then((buf) => {
      let body;
      try { body = JSON.parse(buf.toString('utf8')); }
      catch { return sendJson(res, 400, { ok: false, error: 'طلب مش مفهوم' }); }
      try {
        if (req.url === '/pair') handlePair(req, res, body, remote);
        else handleApi(req, res, body, remote);
      } catch (err) {
        log('network server error: ' + (err && err.message));
        if (!res.headersSent)
          sendJson(res, 500, { ok: false, error: 'حصلت مشكلة على جهاز الرئيسي' });
      }
    }).catch((err) => {
      if (!res.headersSent)
        sendJson(res, err.statusCode || 400,
          { ok: false, error: err.message || 'طلب مش مفهوم' });
    });
  }

  function listenOn(srv, port, address) {
    return new Promise((resolve, reject) => {
      const onError = (err) => reject(err);
      srv.once('error', onError);
      srv.listen(port, address, () => {
        srv.removeListener('error', onError);
        srv.on('error', (err) =>
          log('network server error: ' + (err && err.message)));
        resolve(srv.address().port);
      });
    });
  }
  function closeServer(srv) {
    return new Promise((resolve) => {
      try { srv.close(() => resolve()); } catch { resolve(); }
      if (typeof srv.closeAllConnections === 'function')
        srv.closeAllConnections();
    });
  }

  async function startServerAttempt(plan) {
    const wantedPort = opts.port != null ? opts.port : DEFAULT_PORT;
    const opened = [];
    try {
      let port = wantedPort;
      for (const address of bindListFor(plan.address)) {
        const srv = http.createServer(httpHandler);
        port = await listenOn(srv, port, address);
        opened.push(srv);
      }
      servers = opened;
      serverPort = port;
      boundPrimary = plan.address;
      boundAddresses = bindListFor(plan.address);
      bindSource = plan.source;
      bindFallback = !!plan.fallback;
      log('network: main server listening on ' +
        boundAddresses.join(', ') + ' port ' + serverPort);
      return serverPort;
    } catch (err) {
      for (const srv of opened) await closeServer(srv);
      servers = [];
      serverPort = 0;
      boundPrimary = '';
      boundAddresses = [];
      bindSource = '';
      bindFallback = false;
      throw err;
    }
  }

  async function startServer() {
    if (servers.length) return serverPort;
    const plan = plannedBind();
    if (plan.error) throw new Error(plan.error);
    try {
      return await startServerAttempt(plan);
    } catch (err) {
      /* العنوان المحفوظ اختفى بين التخطيط والربط: جرّب التلقائي مرة
       * واحدة بدل ما وضع الرئيسي يقع كله. */
      if (err && err.code === 'EADDRNOTAVAIL' &&
          plan.source === 'configured') {
        const fallback = resolveBindAddress('', lanAddresses());
        return startServerAttempt(Object.assign({}, fallback, {
          fallback: true, configuredAddress: plan.configuredAddress,
          advanced: false, fromOptions: plan.fromOptions
        }));
      }
      throw err;
    }
  }
  async function stopServer() {
    flushMainSave(); /* ج3: لا فقدان لآخر ظهور/إبلاغ عند الإيقاف */
    pairing = null;
    sessions.clear();
    const opened = servers;
    servers = [];
    serverPort = 0;
    boundPrimary = '';
    boundAddresses = [];
    bindSource = '';
    bindFallback = false;
    for (const srv of opened) await closeServer(srv);
  }

  /*
   * ن4: اكتشاف UDP صامت. المقبس مربوط 0.0.0.0 عشان يستقبل broadcast
   * الشبكة (الربط بعنوان واحد يفوّت البث على ويندوز)، لكنه ما بيردش
   * أبدًا — لا اسم ولا إصدار ولا منفذ — إلا لطلب من عنوان خاص يحمل
   * إثبات HMAC صحيح: بمفتاح اقتران نشط (الموظف كتب رمز الاقتران)
   * أو بمفتاح جهاز مقترن غير ملغي. timestamp ±5 دقائق وnonce مرة
   * واحدة ضد إعادة الإرسال، والغلط صمت كامل.
   */
  function startDiscovery() {
    if (udp) return Promise.resolve(udpPort);
    const wanted = opts.discoveryPort != null
      ? opts.discoveryPort : DEFAULT_DISCOVERY_PORT;
    return new Promise((resolve) => {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('message', (msg, rinfo) => {
        if (!isMain() || !isPrivateAddress(rinfo.address)) return;
        let req;
        try { req = JSON.parse(msg.toString('utf8')); } catch { return; }
        const device = req && req.proofType === 'device'
          ? findDevice(String(req.deviceId || '')) : null;
        const allowed = checkDiscoveryRequest(req, {
          now: nowMs(),
          pairingKey: pairing
            ? (pairing.key || pairingKey(pairing.code)) : null,
          pairingExpiresAt: pairing ? pairing.expiresAt : 0,
          device
        });
        if (!allowed) return; /* صمت كامل: لا اسم ولا إصدار ولا منفذ */
        if (nonceSeen('discover:' + (device ? device.id : 'pairing'),
            String(req.nonce || '')))
          return; /* إعادة إرسال نفس الإثبات: صمت */
        if (device) touchDevice(device); /* طلب موثق: حدّث آخر ظهور */
        const reply = Buffer.from(JSON.stringify({
          app: APP_TAG, type: 'here', deviceName: deviceName(),
          name: deviceName(), version: appVersion,
          port: serverPort || DEFAULT_PORT
        }));
        sock.send(reply, rinfo.port, rinfo.address, () => {});
      });
      sock.on('error', (err) => {
        log('network discovery error: ' + err.message);
        resolve(0);
      });
      sock.bind(wanted, '0.0.0.0', () => {
        try { sock.setBroadcast(true); } catch { /* اختياري */ }
        udp = sock;
        udpPort = sock.address().port;
        resolve(udpPort);
      });
    });
  }
  function stopDiscovery() {
    if (!udp) return;
    try { udp.close(); } catch { /* مقفول أصلًا */ }
    udp = null;
    udpPort = 0;
  }

  /*
   * اكتشاف من جهة الموظف: لازم إثبات — رمز اقتران نشط كتبه الموظف
   * (data.code) أو جهاز مقترن أصلًا (توكنه المحفوظ). من غير إثبات
   * ما بنبعتش أصلًا وبنرجع رسالة تطلب الرمز أو الإدخال اليدوي.
   * النتيجة servers وfound نفس القائمة (found اسم الواجهة الحالي)،
   * وكل عنصر فيه deviceName وname معًا.
   */
  function discoverServers(data) {
    data = data || {};
    const code = normalizePairingCode(data.code || data.pairingCode || '');
    let proofType = '', key = null, deviceId = '';
    if (code) {
      proofType = 'pairing';
      key = pairingKey(code);
    } else if (isPaired()) {
      proofType = 'device';
      deviceId = config.deviceId;
      key = apiKeyFromToken(config.token);
    } else {
      return Promise.resolve({ ok: false, code: 'DISCOVERY_CODE_REQUIRED',
        error: 'اكتب رمز الاقتران اللي ظهر على جهاز المدير الأول، ' +
          'وبعدين دوس اكتشاف — أو اكتب عنوان الجهاز الرئيسي يدويًا ' +
          'من شاشة المدير',
        servers: [], found: [] });
    }
    const timeoutMs = Math.min(Math.max(Number(data.timeoutMs) || DISCOVER_MS, 100), 5000);
    const targetPort = Number(data.port) ||
      (opts.discoveryPort != null && opts.discoveryPort !== 0
        ? opts.discoveryPort : DEFAULT_DISCOVERY_PORT);
    const targets = data.host ? [String(data.host)]
      : ['255.255.255.255'].concat(lanAddresses().map(a =>
          a.split('.').slice(0, 3).join('.') + '.255'));
    const ts = nowMs();
    const nonce = crypto.randomBytes(16).toString('base64url');
    const request = { app: APP_TAG, type: 'discover', proofType,
      ts, nonce, proof: discoveryProof(key, ts, nonce) };
    if (deviceId) request.deviceId = deviceId;
    return new Promise((resolve) => {
      const found = new Map();
      const sock = dgram.createSocket('udp4');
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        try { sock.close(); } catch { /* مقفول */ }
        const servers = Array.from(found.values());
        resolve({ ok: true, servers, found: servers,
          hint: servers.length ? '' :
            'ما ظهرش جهاز رئيسي — اتأكد إن رمز الاقتران صح ولسه صالح ' +
            'وإن الجهازين على نفس شبكة المكتب، أو اكتب عنوان الرئيسي يدويًا' });
      };
      sock.on('message', (msg, rinfo) => {
        let reply;
        try { reply = JSON.parse(msg.toString('utf8')); } catch { return; }
        if (!reply || reply.app !== APP_TAG || reply.type !== 'here') return;
        const host = rinfo.address;
        const port = Number(reply.port) || DEFAULT_PORT;
        const name = String(reply.deviceName || reply.name || '');
        found.set(host + ':' + port, {
          host, port, deviceName: name, name,
          version: String(reply.version || '')
        });
      });
      sock.on('error', finish);
      sock.bind(0, () => {
        try { sock.setBroadcast(true); } catch { /* اختياري */ }
        const msg = Buffer.from(JSON.stringify(request));
        for (const target of targets)
          sock.send(msg, targetPort, target, () => {});
        setTimeout(finish, timeoutMs);
      });
    });
  }

  /* ================= جهة الموظف: العميل ================= */

  const UNREACHABLE_CODES = new Set([
    'ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH',
    'EAI_AGAIN', 'ETIMEDOUT_CONNECT'
  ]);
  function postJson(host, port, urlPath, body) {
    return new Promise((resolve, reject) => {
      const data = Buffer.from(JSON.stringify(body), 'utf8');
      const req = http.request({
        host, port, path: urlPath, method: 'POST',
        headers: { 'Content-Type': 'application/json',
          'Content-Length': data.length },
        timeout: opts.requestTimeoutMs || 8000
      }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
          catch { /* رد مش JSON */ }
          resolve({ statusCode: res.statusCode, json });
        });
      });
      req.on('timeout', () => {
        const err = new Error('انتهت مهلة الاتصال بجهاز الرئيسي');
        err.code = 'ETIMEDOUT';
        req.destroy(err);
      });
      req.on('error', (err) => {
        /* unreachable = الطلب ما وصلش أصلًا (رفض اتصال/لا طريق)،
         * فآمن يروح صندوق الصادر. غير كده النتيجة غير مؤكدة وممنوع
         * إعادة الإدخال حتى لا يتكرر على الرئيسي. */
        err.unreachable = UNREACHABLE_CODES.has(err.code);
        reject(err);
      });
      req.end(data);
    });
  }

  /* طلب /api مغلف: يرجع الحمولة المفكوكة، أو يرمي خطأ شبكة. */
  async function apiRequest(payload) {
    if (!isPaired()) {
      const err = new Error(NOT_PAIRED_ERROR);
      err.unreachable = true;
      throw err;
    }
    const key = apiKeyFromToken(config.token);
    /* ج1: أرفق عدد عناصر الصادر المعلقة (عدد فقط، بلا أي محتوى)
     * في كل طلب للرئيسي — ping وlogin وsyncPush وaction وغيرها —
     * عشان المدير يشوف على جهازه مين عنده عمليات مستنية الدمج.
     * العدد من الصادر المفكوك أو من غلاف الملف المشفر لو لسه مقفول. */
    const envelope = Object.assign({}, payload, {
      outboxPending: outboxCounts().pending,
      version: appVersion, ts: nowMs(), nonce: crypto.randomUUID()
    });
    const { json } = await postJson(config.host, config.port || DEFAULT_PORT,
      '/api', { deviceId: config.deviceId, enc: encryptJson(key, envelope) });
    if (!json) throw new Error('رد جهاز الرئيسي مش مفهوم');
    if (json.enc) return decryptJson(key, json.enc);
    return json; /* خطأ قبل فك التشفير (جهاز مجهول/معدل/حجم) */
  }

  /* ----- الصادر واللقطة المشفران ----- */
  function outboxCounts() {
    if (outbox) return {
      pending: outbox.filter(i => i.status === 'pending').length,
      conflicts: outbox.filter(i => i.status === 'conflict').length
    };
    const envelope = readJsonFile(outboxFile);
    return {
      pending: (envelope && envelope.pendingCount) || 0,
      conflicts: (envelope && envelope.conflictCount) || 0
    };
  }
  function persistOutbox() {
    if (!employeePassword || !outbox) return;
    const counts = outboxCounts();
    writeJsonAtomic(outboxFile, encryptFileJson(employeePassword, outbox, {
      pendingCount: counts.pending, conflictCount: counts.conflicts
    }));
  }
  function persistSnapshot() {
    if (!employeePassword || !snapshot) return;
    writeJsonAtomic(snapshotFile, encryptFileJson(employeePassword, snapshot));
  }
  /* فك الصادر واللقطة بالباسورد بعد الدخول. فشل الفك (باسورد اتغير على
   * الرئيسي مثلًا) لا يمنع الدخول، لكنه يوقف المزامنة برسالة واضحة
   * والصادر القديم يفضل محفوظًا مشفرًا لا يُمسح. */
  function unlockLocalFiles() {
    outbox = [];
    snapshot = null;
    localFilesUnlockAttempted = true;
    offlineRecoveredOpenOnly = false;
    let unlockError = '';
    const outEnvelope = readJsonFile(outboxFile);
    if (outEnvelope) {
      try { outbox = decryptFileJson(employeePassword, outEnvelope) || []; }
      catch {
        outbox = null;
        const pending = Number(outEnvelope.pendingCount) || 0;
        const conflicts = Number(outEnvelope.conflictCount) || 0;
        unlockError = 'صندوق الصادر المحلي مش بيفتح بالباسورد الحالي — ' +
          'ممكن الباسورد اتغيّر على الرئيسي. الصادر محفوظ زي ما هو ' +
          'وما اتمسحش' +
          (pending || conflicts
            ? ' (فيه ' + pending + ' عملية مستنية الدمج' +
              (conflicts ? ' و' + conflicts + ' متعارضة' : '') + ')'
            : '') +
          '. افتح «الشبكة والمزامنة» واكتب الباسورد القديم في ' +
          'استرداد صندوق الصادر عشان يتعاد تشفيره بالباسورد الجديد، ' +
          'وما تدخّلش جديد أوفلاين قبل ما يفتح.';
      }
    }
    const snapEnvelope = readJsonFile(snapshotFile);
    if (snapEnvelope) {
      try { snapshot = decryptFileJson(employeePassword, snapEnvelope); }
      catch { snapshot = null; }
    }
    if (unlockError) lastError = unlockError;
    return unlockError;
  }

  /* ن1/ن5: حالة الملفات المحلية المشفرة وعدد المعلّق — متاحة حتى
   * والملف مقفول (العدد من بيانات الغلاف غير المشفرة). */
  function localFilesStatus() {
    const counts = outboxCounts();
    const outboxExists = fs.existsSync(outboxFile);
    const snapshotExists = fs.existsSync(snapshotFile);
    const outboxLocked = outboxExists && localFilesUnlockAttempted && !outbox;
    return {
      outboxExists, snapshotExists,
      outboxPending: counts.pending,
      outboxConflicts: counts.conflicts,
      outboxLocked,
      snapshotLocked: snapshotExists && localFilesUnlockAttempted && !snapshot,
      recoveryNeeded: outboxLocked,
      recoveredOpenOnly: offlineRecoveredOpenOnly
    };
  }

  function writeRawAtomic(file, raw) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, raw, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  /*
   * إعادة تشفير الصادر واللقطة من باسورد قديم لجديد — ذريًا بقدر ما
   * يسمح نظام الملفات لملفين: نفك بالقديم، نشفر بالجديد، نتحقق
   * بالفك الراجع، نكتب ملفات مؤقتة، وبعدين rename واحد ورا التاني.
   * أي فشل في النص = rollback من النسخ الأصلية في الذاكرة، فالملفات
   * ترجع زي ما كانت بالحرف وما فيش ملف يفضل نصه قديم ونصه جديد.
   * اللقطة لو ما فتحتش بالقديم (تالفة/باسورد تالت) ما توقفش إنقاذ
   * الصادر: تفضل زي ما هي على القرص (snapshotSkipped) وتتغطى بأول
   * لقطة جديدة بعد الدخول. الصادر نفسه لو ما فتحش = إيقاف كامل
   * من غير لمس أي ملف. hooks للاختبار فقط (حقن فشل).
   */
  function reencryptLocalFiles(oldPassword, newPassword, hooks) {
    hooks = hooks || {};
    const files = [
      { kind: 'outbox', file: outboxFile },
      { kind: 'snapshot', file: snapshotFile }
    ].map(entry => Object.assign({}, entry, {
      raw: fs.existsSync(entry.file) ? fs.readFileSync(entry.file) : null
    }));
    const countsBefore = outboxCounts();
    const base = { outboxPending: countsBefore.pending,
      outboxConflicts: countsBefore.conflicts };
    if (files.every(f => f.raw === null))
      return Object.assign({ ok: true, reencrypted: false,
        filesReencrypted: 0, snapshotReencrypted: false,
        snapshotSkipped: false, snapshotAlreadyCurrent: false }, base);

    let outboxData = null, snapshotData = null, snapshotSkipped = false;
    let snapshotAlreadyCurrent = false;
    for (const entry of files) {
      if (entry.raw === null) continue;
      let envelope = null;
      try { envelope = JSON.parse(entry.raw.toString('utf8')); }
      catch { envelope = null; }
      let data = null, opened = false;
      if (envelope) {
        try { data = decryptFileJson(oldPassword, envelope); opened = true; }
        catch { opened = false; }
      }
      if (entry.kind === 'outbox') {
        if (!opened || !Array.isArray(data))
          return Object.assign({ ok: false,
            code: 'OUTBOX_OLD_PASSWORD_MISMATCH',
            error: 'الباسورد القديم ده مش بيفتح صندوق الصادر (أو ' +
              'الملف تالف) — الملف زي ما هو ما اتلمسش وما اتمسحش. ' +
              'اتأكد من الباسورد القديم وحاول تاني، ولو نسيته خالص ' +
              'راجع المدير قبل أي حاجة.' }, base);
        outboxData = data;
      } else if (opened) {
        snapshotData = data;
      } else {
        /* ممكن اللقطة تكون اتحدثت أصلًا بالجديد (دخول متصل بالباسورد
         * الجديد حفظ لقطة جديدة قبل الاسترداد) — دي مش تخطي ولا مشكلة */
        let current = null;
        if (envelope) {
          try { current = decryptFileJson(newPassword, envelope); }
          catch { current = null; }
        }
        if (current) {
          snapshotAlreadyCurrent = true;
          snapshotData = current;
        } else {
          snapshotSkipped = true; /* اللقطة كاش: ما توقفش إنقاذ الصادر */
        }
      }
    }

    /* تجهيز الأغلفة الجديدة والتحقق بالفك الراجع قبل لمس القرص */
    const prepared = [];
    for (const entry of files) {
      if (entry.raw === null) continue;
      if (entry.kind === 'snapshot' &&
          (snapshotSkipped || snapshotAlreadyCurrent)) continue;
      const data = entry.kind === 'outbox' ? outboxData : snapshotData;
      const meta = entry.kind === 'outbox' ? {
        pendingCount: outboxData.filter(i => i.status === 'pending').length,
        conflictCount: outboxData.filter(i => i.status === 'conflict').length
      } : null;
      const envelope = encryptFileJson(newPassword, data, meta);
      let roundTrip = null;
      try { roundTrip = decryptFileJson(newPassword, envelope); }
      catch { roundTrip = null; }
      if (JSON.stringify(roundTrip) !== JSON.stringify(data))
        return Object.assign({ ok: false, code: 'REENCRYPT_VERIFY_FAILED',
          error: 'التحقق من إعادة التشفير فشل قبل الكتابة — ' +
            'الملفات زي ما هي ما اتلمستش' }, base);
      prepared.push(Object.assign({}, entry,
        { content: Buffer.from(JSON.stringify(envelope), 'utf8') }));
    }

    const tmpFiles = [];
    try {
      for (const entry of prepared) {
        entry.tmp = entry.file + '.tmp-reencrypt-' + process.pid;
        fs.writeFileSync(entry.tmp, entry.content, { mode: 0o600 });
        tmpFiles.push(entry.tmp);
      }
      if (typeof hooks.afterTempWrite === 'function') hooks.afterTempWrite();
      let renamed = 0;
      for (const entry of prepared) {
        fs.renameSync(entry.tmp, entry.file);
        renamed += 1;
        if (typeof hooks.afterRename === 'function')
          hooks.afterRename(entry.kind, renamed);
      }
    } catch (err) {
      /* rollback: رجّع كل ملف أصلي زي ما كان بالحرف */
      let rollbackOk = true;
      for (const entry of files) {
        try {
          if (entry.raw === null) {
            try { fs.unlinkSync(entry.file); } catch { /* ما اتكتبش */ }
          } else writeRawAtomic(entry.file, entry.raw);
        } catch { rollbackOk = false; }
      }
      for (const tmp of tmpFiles) {
        try { fs.unlinkSync(tmp); } catch { /* اتنقل خلاص */ }
      }
      log('network reencrypt rollback: ' + (err && err.message));
      return Object.assign({ ok: false, code: 'REENCRYPT_ROLLBACK',
        rolledBack: rollbackOk,
        error: rollbackOk
          ? 'حصلت مشكلة في نص إعادة التشفير، فرجعنا الملفات زي ما ' +
            'كانت بالباسورد القديم — ما ضاعتش حاجة، حاول تاني'
          : 'حصلت مشكلة في إعادة التشفير والرجوع ما كملش — ما ' +
            'تمسحش أي ملف وراجع المدير فورًا' }, base);
    }

    if (outboxData) outbox = outboxData;
    if (snapshotData && !snapshot) snapshot = snapshotData;
    else if (snapshotData && !snapshotAlreadyCurrent)
      snapshot = snapshotData;
    else if (snapshotSkipped) snapshot = null;
    localFilesUnlockAttempted = true;
    offlineRecoveredOpenOnly = false;
    const counts = outboxCounts();
    return { ok: true, reencrypted: prepared.length > 0,
      filesReencrypted: prepared.length,
      snapshotReencrypted: prepared.some(e => e.kind === 'snapshot'),
      snapshotSkipped, snapshotAlreadyCurrent,
      outboxPending: counts.pending, outboxConflicts: counts.conflicts };
  }

  /*
   * تغيير باسورد الموظف محليًا: إعادة تشفير الصادر واللقطة من القديم
   * للجديد + تحديث محقق الدخول الأوفلاين والباسورد في الذاكرة.
   * يشتغل داخل جلسة (الموظف داخل بالجديد والصادر مقفول) أو من غير
   * جلسة (عارف القديم والجديد قبل الدخول). ما بيغيّرش باسورد الرئيسي
   * نفسه — ده شغل المدير/الحساب على الرئيسي.
   */
  function changeOfflinePassword(data, hooks) {
    data = data || {};
    const oldPassword = String(
      data.oldPassword != null ? data.oldPassword
        : (data.currentPassword || ''));
    const newPassword = String(data.newPassword || '');
    const counts = outboxCounts();
    if (isMain())
      return { ok: false,
        error: 'إعادة تشفير صندوق الصادر على جهاز الموظف بس' };
    if (!oldPassword || !newPassword)
      return { ok: false, outboxPending: counts.pending,
        error: 'اكتب الباسورد القديم والباسورد الجديد' };
    if (data.userId && config.user && data.userId !== config.user.id)
      return { ok: false, outboxPending: counts.pending,
        error: 'الجهاز ده مربوط بحساب تاني — الاسترداد بحساب الجهاز نفسه بس' };
    if (oldPassword === newPassword) {
      const opened = recoverOfflineOpenOnly(oldPassword);
      return Object.assign({}, opened, { reencrypted: false,
        message: opened.ok
          ? 'الباسورد القديم هو الجديد نفسه، فالصادر اتفتح زي ما هو'
          : opened.error });
    }
    const result = reencryptLocalFiles(oldPassword, newPassword, hooks);
    if (!result.ok) return result;
    /* تحديث المحقق والذاكرة بعد نجاح الملفات؛ فشله يرجّع الملفات */
    try {
      if (config.user) {
        config.offlineVerifier =
          makeOfflineVerifier(config.user.id, newPassword);
        saveConfig();
      }
    } catch (err) {
      const back = reencryptLocalFiles(newPassword, oldPassword);
      log('network verifier save failed: ' + (err && err.message));
      return { ok: false, code: 'REENCRYPT_ROLLBACK',
        rolledBack: !!back.ok, outboxPending: result.outboxPending,
        outboxConflicts: result.outboxConflicts,
        error: 'تعذّر حفظ إعدادات الدخول الأوفلاين، فرجعنا الملفات ' +
          'للباسورد القديم زي ما كانت — حاول تاني' };
    }
    if (sessionUser) employeePassword = newPassword;
    autoLoginBlocked = false;
    if (lastError && lastError.includes('صندوق الصادر المحلي'))
      lastError = '';
    return Object.assign({}, result, {
      message: 'اتعاد تشفير صندوق الصادر' +
        (result.snapshotReencrypted ? ' واللقطة المحلية' : '') +
        ' بالباسورد الجديد' +
        (result.snapshotSkipped
          ? ' (اللقطة القديمة ما فتحتش بالقديم ففضلت زي ما هي ' +
            'وهتتحدث مع أول دخول)' : '') +
        (result.outboxPending
          ? ' — فيه ' + result.outboxPending +
            ' عملية مستنية الدمج أول ما الرئيسي يرجع' : '')
    });
  }

  /* فتح فقط بالباسورد القديم: فك في الذاكرة للعرض/المراجعة من غير
   * تغيير أي ملف ولا حذف. الإدخال الجديد بعد الفتح وانت داخل
   * بالجديد بيحفظ الصادر كله بالجديد تلقائيًا (persistOutbox). */
  function recoverOfflineOpenOnly(oldPassword) {
    const counts = outboxCounts();
    if (!oldPassword)
      return { ok: false, outboxPending: counts.pending,
        error: 'اكتب الباسورد القديم' };
    const outEnvelope = readJsonFile(outboxFile);
    let openedOutbox = [];
    if (outEnvelope) {
      try { openedOutbox = decryptFileJson(oldPassword, outEnvelope); }
      catch {
        return { ok: false, code: 'OUTBOX_OLD_PASSWORD_MISMATCH',
          outboxPending: counts.pending,
          outboxConflicts: counts.conflicts,
          error: 'الباسورد القديم ده مش بيفتح صندوق الصادر (أو ' +
            'الملف تالف) — الملف زي ما هو ما اتلمسش وما اتمسحش' };
      }
      if (!Array.isArray(openedOutbox))
        return { ok: false, code: 'OUTBOX_OLD_PASSWORD_MISMATCH',
          outboxPending: counts.pending,
          error: 'صندوق الصادر المحلي شكله تالف — ما اتمسحش، راجع المدير' };
    }
    const snapEnvelope = readJsonFile(snapshotFile);
    let openedSnapshot = null;
    if (snapEnvelope) {
      try { openedSnapshot = decryptFileJson(oldPassword, snapEnvelope); }
      catch { openedSnapshot = null; }
    }
    outbox = openedOutbox;
    if (openedSnapshot) snapshot = openedSnapshot;
    localFilesUnlockAttempted = true;
    offlineRecoveredOpenOnly = true;
    const after = outboxCounts();
    return { ok: true, recovered: true, openOnly: true,
      reencrypted: false,
      outboxPending: after.pending, outboxConflicts: after.conflicts,
      items: outbox.map(item => ({
        key: item.key, action: item.action,
        label: Rules.ACTION_LABELS[item.action] || item.action,
        tempId: item.tempId, createdAt: item.createdAt,
        status: item.status, conflictReason: item.conflictReason || ''
      })),
      message: 'اتفتح صندوق الصادر بالباسورد القديم من غير ما أي ' +
        'ملف يتغير أو يتمسح — الأأمن تعيد تشفيره بالباسورد الجديد' };
  }

  /*
   * استرداد بالباسورد القديم (ن5):
   * - مع newPassword: إعادة تشفير للجديد.
   * - من غيره وانت داخل بالباسورد الجديد أصلًا: إعادة تشفير لباسورد
   *   الجلسة الحالي (الموظف يكتب القديم بس).
   * - من غيره ومفيش جلسة: فتح فقط في الذاكرة.
   */
  function recoverOffline(data, hooks) {
    data = data || {};
    const oldPassword = String(
      data.oldPassword != null ? data.oldPassword
        : (data.currentPassword || ''));
    if (isMain())
      return { ok: false,
        error: 'استرداد صندوق الصادر على جهاز الموظف بس' };
    if (!oldPassword)
      return { ok: false, outboxPending: outboxCounts().pending,
        error: 'اكتب الباسورد القديم' };
    if (data.userId && config.user && data.userId !== config.user.id)
      return { ok: false, outboxPending: outboxCounts().pending,
        error: 'الجهاز ده مربوط بحساب تاني — الاسترداد بحساب الجهاز نفسه بس' };
    if (data.newPassword)
      return Object.assign(
        changeOfflinePassword(
          { oldPassword, newPassword: data.newPassword,
            userId: data.userId }, hooks),
        { recovered: true });
    if (sessionUser && employeePassword &&
        employeePassword !== oldPassword)
      return Object.assign(
        changeOfflinePassword(
          { oldPassword, newPassword: employeePassword,
            userId: data.userId }, hooks),
        { recovered: true });
    return recoverOfflineOpenOnly(oldPassword);
  }

  function minimalState(currentUser) {
    const user = config.user || null;
    const state = {
      settings: {
        users: user ? [clone(user)] : [],
        currentUser: currentUser ? clone(currentUser) : null,
        hasOpenPassword: true
      },
      users: user ? [clone(user)] : [],
      currentUser: currentUser ? clone(currentUser) : null,
      hasOpenPassword: true
    };
    for (const coll of Object.values(Rules.ACTION_COLLECTIONS))
      if (!state[coll]) state[coll] = [];
    return state;
  }
  function stateForUi(serverState) {
    const state = clone(serverState || snapshot) || minimalState(sessionUser);
    if (!state.settings) state.settings = {};
    if (sessionUser) {
      state.settings.currentUser = clone(sessionUser);
      state.currentUser = clone(sessionUser);
    }
    if (!Array.isArray(state.settings.users) && config.user)
      state.settings.users = [clone(config.user)];
    state.settings.hasOpenPassword = true;
    return state;
  }
  function rememberState(state) {
    if (!state) return;
    snapshot = clone(state);
    persistSnapshot();
  }

  /* عرض متفائل: السجل الجديد يظهر في اللقطة بمعرّفه المؤقت حتى يقدر
   * الموظف يربط بيه سندات تانية أوفلاين، ويستبدل بالحقيقي بعد الدمج. */
  function optimisticInsert(action, data) {
    const coll = Rules.ACTION_COLLECTIONS[action];
    const record = Rules.payloadRecord(action, data);
    if (!coll || !record) return;
    if (!snapshot) snapshot = minimalState(sessionUser);
    if (!Array.isArray(snapshot[coll])) snapshot[coll] = [];
    const idx = snapshot[coll].findIndex(x => x && x.id === record.id);
    if (idx >= 0) snapshot[coll][idx] = clone(record);
    else snapshot[coll].push(clone(record));
    persistSnapshot();
  }

  function queueOffline(action, data) {
    if (!outbox) return { ok: false, error: lastError ||
      'صندوق الصادر المحلي مقفول — سجّل دخولك الأول' };
    const payload = clone(data || {});
    delete payload.sessionToken;
    /* 26.1.4: نفس ضغطة الحفظ لا تدخل الصادر مرتين. */
    const submissionId = String(payload.clientSubmissionId || '').trim();
    if (submissionId) {
      const already = outbox.find(item => item && item.action === action &&
        String((item.data || {}).clientSubmissionId || '') === submissionId);
      if (already)
        return { ok: true, queued: true, duplicateSubmission: true,
          tempId: already.tempId, key: already.key,
          state: stateForUi(), outboxPending: outboxCounts().pending,
          message: 'العملية دي في صندوق الصادر أصلًا ومش هتتكرر' };
    }
    /* تنبيه التكرار قبل الصادر من اللقطة وعناصر الصادر نفسها.
     * لو اللقطة قديمة وظهر التكرار على الرئيسي عند الدمج، يروح
     * لقائمة مراجعة المدير بدل ما يندمج صامتًا. */
    if (['saveParty', 'saveBilling', 'saveVoucher', 'saveTransfer']
        .includes(action) && payload.confirmDuplicate !== true) {
      const state = clone(snapshot) || minimalState(sessionUser);
      for (const coll of ['parties', 'billings', 'transactions'])
        if (!Array.isArray(state[coll])) state[coll] = [];
      for (const item of outbox) {
        const coll = Rules.ACTION_COLLECTIONS[item.action];
        const record = Rules.payloadRecord(item.action, item.data || {});
        if (coll && record && state[coll] &&
            !state[coll].some(x => x && x.id === record.id))
          state[coll].push(clone(record));
      }
      const warning = Logic.duplicateWarning(state, action, payload);
      if (warning)
        return { ok: false, requiresConfirmation: true,
          confirmationType: 'duplicate', duplicate: warning,
          warnings: [warning.message], error: warning.message };
    }
    let tempId = Rules.payloadRecordId(action, payload);
    if (!tempId) {
      tempId = 'tmp-' + crypto.randomUUID();
      Rules.setPayloadRecordId(action, payload, tempId);
    }
    const item = {
      key: crypto.randomUUID(), action, data: payload, tempId,
      userId: sessionUser.id, userName: sessionUser.name || '',
      createdAt: nowIso(nowMs()),
      payloadHash: payloadHashOf(action, payload),
      status: 'pending', conflictReason: ''
    };
    if (Buffer.byteLength(JSON.stringify(item), 'utf8') > MAX_SYNC_ITEM_BYTES)
      return { ok: false,
        error: 'العملية دي أكبر من حد المزامنة (1 ميجا) — سجّلها وانت متصل بالرئيسي' };
    outbox.push(item);
    persistOutbox();
    optimisticInsert(action, payload);
    return { ok: true, queued: true, tempId, key: item.key,
      state: stateForUi(), outboxPending: outboxCounts().pending,
      message: 'اتحفظت في صندوق الصادر وهتندمج تلقائيًا لما جهاز الرئيسي يرجع' };
  }

  /* ----- دخول الموظف ----- */
  async function serverLogin(username, password) {
    return apiRequest({ type: 'login', username, password });
  }
  function finishLogin(user, password, state, isConnected) {
    sessionUser = clone(user);
    employeePassword = String(password || '');
    connected = !!isConnected;
    autoLoginBlocked = false;
    config.user = clone(user);
    config.offlineVerifier = makeOfflineVerifier(user.id, employeePassword);
    saveConfig();
    const unlockError = unlockLocalFiles();
    if (state) rememberState(state);
    startMonitor();
    return unlockError;
  }

  async function employeeLogin(data) {
    data = data || {};
    const password = String(data.password || '');
    if (!isPaired()) return { ok: false, error: NOT_PAIRED_ERROR };
    if (data.userId === 'admin')
      return { ok: false,
        error: 'الجهاز ده جهاز موظف — دخول المدير على جهازه الرئيسي محليًا بس' };
    if (data.userId && config.user && data.userId !== config.user.id)
      return { ok: false,
        error: 'الجهاز ده مربوط بحساب ' + (config.user.name || '') +
          ' بس — ادخل بيه أو اطلب من المدير ربط الجهاز بحسابك' };
    const username = (config.user && (config.user.username || config.user.name)) || '';
    let response = null, networkErr = null;
    try { response = await serverLogin(username, password); }
    catch (err) { networkErr = err; }
    if (response) {
      if (!response.ok) {
        lastError = response.error || '';
        return { ok: false, error: response.error || 'الدخول اترفض من الرئيسي',
          code: response.code || '' };
      }
      sessionToken = response.sessionToken || '';
      const unlockError = finishLogin(response.user, password,
        response.state, true);
      lastError = unlockError || '';
      /* مزامنة تلقائية عند الدخول المتصل لو في صادر مستني */
      let sync = null;
      if (outbox && outboxCounts().pending > 0)
        sync = await syncNow().catch(() => null);
      return Object.assign({ ok: true, connected: true,
        state: stateForUi(sync && sync.state ? sync.state : response.state),
        message: unlockError || undefined }, localFilesStatus());
    }
    /* الرئيسي مش متاح: تحقق محلي بالمحقق وافتح أوفلاين */
    if (networkErr && !networkErr.unreachable && networkErr.code !== 'ETIMEDOUT')
      lastError = OFFLINE_ERROR;
    const userId = config.user && config.user.id;
    if (!userId || !checkOfflineVerifier(config.offlineVerifier, userId, password))
      return { ok: false,
        error: 'جهاز الرئيسي مش متاح والباسورد مش مطابق لآخر دخول ناجح على الجهاز ده — اتأكد من الباسورد أو استنى الرئيسي يرجع' };
    sessionToken = '';
    const unlockError = finishLogin(config.user, password, null, false);
    lastError = unlockError || OFFLINE_ERROR;
    return Object.assign({ ok: true, connected: false, offline: true,
      state: stateForUi(),
      message: unlockError || OFFLINE_ERROR }, localFilesStatus());
  }

  function employeeLogout() {
    const token = sessionToken;
    sessionToken = '';
    sessionUser = null;
    employeePassword = '';
    connected = false;
    snapshot = null;
    outbox = null;
    localFilesUnlockAttempted = false;
    offlineRecoveredOpenOnly = false;
    stopMonitor();
    if (token && isPaired())
      apiRequest({ type: 'logout', sessionToken: token }).catch(() => {});
    return { ok: true, state: minimalState(null) };
  }

  /* ----- مزامنة العميل ----- */
  async function ensureSession() {
    if (sessionToken && connected) return true;
    if (!sessionUser || !employeePassword) return false;
    if (autoLoginBlocked) return false;
    try {
      const username = (config.user &&
        (config.user.username || config.user.name)) || '';
      const response = await serverLogin(username, employeePassword);
      if (!response.ok) {
        /* باسورد اتغير/جهاز اتلغى: ما نكررش المحاولة عشان ما نقفلش الحساب */
        autoLoginBlocked = true;
        connected = false;
        lastError = response.error || '';
        return false;
      }
      sessionToken = response.sessionToken || '';
      sessionUser = clone(response.user);
      connected = true;
      config.user = clone(response.user);
      config.offlineVerifier =
        makeOfflineVerifier(response.user.id, employeePassword);
      saveConfig();
      if (response.state) rememberState(response.state);
      return true;
    } catch (err) {
      connected = false;
      if (err && err.unreachable) lastError = OFFLINE_ERROR;
      return false;
    }
  }

  /*
   * دفع الصادر بالترتيب، عنصر عنصر: كل عنصر معاملة واحدة على الرئيسي
   * ومفتاحه ثابت، فالانقطاع في النص لا يكرر (المدمج يرجع نتيجته المخزنة)
   * ولا يفقد (اللي ما وصلش يفضل pending). بعد الدفع نسحب الحالة ونحدّث
   * اللقطة ونحذف المدمج ونعلّم التعارضات.
   */
  async function syncNow() {
    if (!isEmployee())
      return { ok: false, error: 'المزامنة لجهاز الموظف بس' };
    if (!sessionUser || !employeePassword)
      return { ok: false, error: 'سجّل دخولك الأول عشان المزامنة تشتغل' };
    if (!outbox)
      return { ok: false, error: lastError || 'صندوق الصادر المحلي مقفول' };
    if (syncBusy) return { ok: false, error: 'المزامنة شغالة دلوقتي — استنى تخلص' };
    syncBusy = true;
    try {
      if (!(await ensureSession()))
        return { ok: false, error: lastError || OFFLINE_ERROR,
          outboxPending: outboxCounts().pending };
      let merged = 0, conflicts = 0;

      /* حالة تعارضات قديمة: المدير ممكن يكون قبلها/رفضها على الرئيسي */
      const conflictKeys = outbox.filter(i => i.status === 'conflict')
        .map(i => i.key);
      if (conflictKeys.length) {
        try {
          const statusRes = await apiRequest({ type: 'syncStatus',
            sessionToken, keys: conflictKeys });
          if (statusRes && statusRes.ok) {
            for (const r of statusRes.results || []) {
              const idx = outbox.findIndex(i => i.key === r.key);
              if (idx < 0) continue;
              if (r.status === 'merged' || r.status === 'rejected')
                outbox.splice(idx, 1);
              else if (r.status === 'conflict')
                outbox[idx].conflictReason = r.reason || outbox[idx].conflictReason;
            }
            persistOutbox();
          }
        } catch { /* هنكمل الدفع ونحاول تاني المرة الجاية */ }
      }

      const pending = outbox.filter(i => i.status === 'pending');
      for (const item of pending) {
        let response;
        try {
          response = await apiRequest({ type: 'syncPush', sessionToken,
            items: [{ key: item.key, action: item.action, data: item.data,
              tempId: item.tempId, createdAt: item.createdAt,
              payloadHash: item.payloadHash }] });
        } catch (err) {
          connected = false;
          lastError = OFFLINE_ERROR;
          persistOutbox();
          return { ok: false, error: OFFLINE_ERROR, merged, conflicts,
            outboxPending: outboxCounts().pending,
            outboxConflicts: outboxCounts().conflicts };
        }
        if (!response || !response.ok) {
          if (response && response.code === 'SESSION_EXPIRED') {
            sessionToken = '';
            connected = false;
          }
          lastError = (response && response.error) || 'المزامنة اترفضت من الرئيسي';
          persistOutbox();
          return { ok: false, error: lastError, merged, conflicts,
            outboxPending: outboxCounts().pending,
            outboxConflicts: outboxCounts().conflicts };
        }
        const result = (response.results || [])[0] || {};
        const idx = outbox.findIndex(i => i.key === item.key);
        if (result.status === 'merged') {
          if (idx >= 0) outbox.splice(idx, 1);
          merged += 1;
        } else {
          if (idx >= 0) {
            outbox[idx].status = 'conflict';
            outbox[idx].conflictReason = result.reason ||
              'تعارض يحتاج مراجعة المدير على الرئيسي';
          }
          conflicts += 1;
        }
        persistOutbox();
      }

      /* سحب الحالة النهائية من الرئيسي وتحديث اللقطة */
      let state = null;
      try {
        const pull = await apiRequest({ type: 'getState', sessionToken });
        if (pull && pull.ok && pull.state) {
          state = pull.state;
          rememberState(state);
        }
      } catch { connected = false; }
      config.lastSyncAt = nowIso(nowMs());
      saveConfig();
      lastError = conflicts
        ? 'في ' + conflicts + ' عملية في قائمة مراجعة المدير على الرئيسي'
        : '';
      return { ok: true, merged, conflicts,
        outboxPending: outboxCounts().pending,
        outboxConflicts: outboxCounts().conflicts,
        lastSyncAt: config.lastSyncAt,
        state: state ? stateForUi(state) : stateForUi() };
    } finally {
      syncBusy = false;
    }
  }

  /* مراقبة الاتصال: عند عودة الرئيسي دخول صامت بالباسورد في الذاكرة
   * ثم مزامنة تلقائية. المؤقت unref عشان ما يعلّقش إغلاق البرنامج. */
  function startMonitor() {
    if (monitorTimer || !isEmployee()) return;
    monitorTimer = setInterval(async () => {
      if (monitorBusy || !sessionUser || !employeePassword) return;
      monitorBusy = true;
      try {
        if (!connected) {
          if (await ensureSession()) await syncNow().catch(() => {});
        } else {
          try {
            const pong = await apiRequest({ type: 'ping' });
            if (!pong || !pong.ok) {
              connected = false;
              if (pong && pong.code === 'DEVICE_REVOKED') {
                autoLoginBlocked = true;
                lastError = REVOKED_ERROR;
              }
            }
          } catch (err) {
            if (err && err.unreachable) {
              connected = false;
              lastError = OFFLINE_ERROR;
            }
          }
        }
      } finally { monitorBusy = false; }
    }, opts.monitorMs || MONITOR_MS);
    if (typeof monitorTimer.unref === 'function') monitorTimer.unref();
  }
  function stopMonitor() {
    if (monitorTimer) clearInterval(monitorTimer);
    monitorTimer = null;
  }

  /* ================= الواجهة العامة ================= */

  function status(ctx) {
    ctx = ctx || {};
    const counts = outboxCounts();
    const addresses = isMain() ? lanAddresses() : [];
    const plan = isMain() ? plannedBind() : null;
    const localFiles = localFilesStatus();
    let conflicts = [];
    if (isMain() && ctx.isAdmin) {
      try {
        conflicts = (db.syncList('conflict') || []).map(rec => {
          let payload = null;
          try { payload = JSON.parse(rec.payloadJson || 'null'); } catch { /* تالف */ }
          return Object.assign({}, rec, {
            payload, label: Rules.ACTION_LABELS[rec.action] || rec.action
          });
        });
      } catch (err) { log('network conflicts list failed: ' + err.message); }
    }
    return {
      mode: config.mode,
      connected: isEmployee() ? connected
        : (isMain() ? servers.length > 0 : false),
      serverRunning: servers.length > 0,
      host: isEmployee() ? (config.host || '')
        : (boundPrimary && boundPrimary !== '0.0.0.0'
            ? boundPrimary : (addresses[0] || boundPrimary || '')),
      port: isMain() ? (serverPort || DEFAULT_PORT)
        : (config.port || DEFAULT_PORT),
      discoveryPort: udpPort || DEFAULT_DISCOVERY_PORT,
      addresses,
      /* ن2: عناوين الجهاز المتاحة للاختيار + عنوان الربط الفعلي/المخطط.
       * bindAddress فاضي بره وضع الرئيسي؛ configuredBindAddress فاضي
       * يعني تلقائي؛ bindAddressFallback يعني المحفوظ مش متاح دلوقتي
       * فشغالين على بديل؛ bindAddressAdvanced يعني 0.0.0.0 صريح. */
      availableAddresses: addresses,
      bindAddress: isMain()
        ? (boundPrimary || (plan && plan.address) || '') : '',
      configuredBindAddress: isMain() && plan
        ? (plan.configuredAddress || '') : '',
      bindAddresses: isMain() ? boundAddresses.slice() : [],
      bindAddressSource: isMain()
        ? (boundPrimary ? bindSource : (plan && plan.source) || '') : '',
      bindAddressFallback: isMain()
        ? (boundPrimary ? bindFallback : !!(plan && plan.fallback)) : false,
      bindAddressAdvanced: isMain() && !!plan && !!plan.advanced,
      bindAddressError: isMain() && plan ? (plan.error || '') : '',
      deviceName: deviceName(),
      mainDeviceName: config.mainDeviceName || '',
      paired: isEmployee() ? isPaired() : false,
      user: isEmployee()
        ? clone(sessionUser || config.user || null)
        : clone((db.currentLocalUser && db.currentLocalUser()) || null),
      outboxPending: counts.pending,
      outboxConflicts: counts.conflicts,
      /* ن1/ن5: الصادر مقفول بالقديم وعدد المعلّق معلوم حتى وهو مقفول */
      outboxLocked: localFiles.outboxLocked,
      snapshotLocked: localFiles.snapshotLocked,
      recoveryNeeded: localFiles.recoveryNeeded,
      recoveredOpenOnly: localFiles.recoveredOpenOnly,
      lastSyncAt: config.lastSyncAt || '',
      lastError,
      pairing: (isMain() && ctx.isAdmin && pairing &&
          pairing.expiresAt >= nowMs())
        ? { code: pairing.code, expiresAt: nowIso(pairing.expiresAt),
            /* ن4: الاكتشاف بيحتاج الموظف يكتب الرمز ده الأول */
            discoveryRequiresCode: true }
        : null,
      devices: isMain() ? mainData.devices.map(d => ({
        id: d.id, name: d.name, userId: d.userId,
        userName: d.userName || '', createdAt: d.createdAt,
        lastSeenAt: d.lastSeenAt, revoked: !!d.revoked,
        /* ج1: آخر عدد صادر مُبلَّغ من الجهاز ووقت إبلاغه —
         * null لو لسه ما بلّغش (جهاز قديم/جديد)، عدد فقط بلا محتوى */
        outboxPending: validOutboxPending(d.outboxPending),
        outboxReportedAt: d.outboxReportedAt || null
      })) : [],
      conflicts,
      version: appVersion
    };
  }

  const adminOnly = (ctx) => !!(ctx && ctx.isAdmin);
  const adminError = () => ({ ok: false,
    error: 'العملية دي للمدير بس وهو داخل على جهاز الرئيسي محليًا' });

  /*
   * 26.1.3 ج1: تغيير حقيقي لكلمة مرور الحساب على الرئيسي.
   * الترتيب مقصود: تحقق محلي أن الحالية تفتح الصادر (لو موجود)،
   * ثم تغيير مركزي بجلسة مصادق عليها، ثم إعادة تشفير الملفات
   * والمحقق محليًا. فشل المحلي بعد نجاح المركزي يحاول رجوع
   * المركزي للحالية؛ ولو الرجوع فشل، الحساب نفسه بالجديدة
   * والصادر محفوظ بالقديمة لمسار الاسترداد، بلا ادعاء نجاح كامل.
   * hooks للاختبار فقط لحقن فشل منتصف العملية.
   */
  async function changeAccountPassword(data, hooks) {
    data = data || {};
    hooks = hooks || opts.passwordChangeHooks || {};
    const currentPassword = String(data.currentPassword || '');
    const newPassword = String(data.newPassword || '');
    const counts = outboxCounts();
    if (!isEmployee())
      return { ok: false,
        error: 'تغيير كلمة مرور الحساب على الرئيسي من جهاز الموظف بس' };
    if (!sessionUser)
      return { ok: false,
        error: 'سجّل دخولك الأول، وبعدين غيّر كلمة مرور حسابك على الرئيسي وانت متصل بيه' };
    if (!currentPassword || !newPassword)
      return { ok: false, outboxPending: counts.pending,
        error: 'اكتب كلمة مرور الحساب الحالية والجديدة' };
    if (newPassword.length < 6)
      return { ok: false, outboxPending: counts.pending,
        error: 'كلمة مرور الحساب الجديدة لازم 6 حروف أو أرقام على الأقل' };
    if (currentPassword === newPassword)
      return { ok: false, outboxPending: counts.pending,
        error: 'كلمة مرور الحساب الجديدة لازم تختلف عن الحالية' };
    if (!(await ensureSession()) || !connected || !sessionToken)
      return { ok: false, offline: true, centralChanged: false,
        outboxPending: counts.pending,
        error: 'جهاز الرئيسي مش متاح، فكلمة مرور حسابك على الرئيسي ما اتغيّرتش. ' +
          'استنى الاتصال بيه؛ إعادة تشفير ملفات الجهاز أو الاسترداد مسار محلي منفصل ومش تغيير للحساب.' };

    /* فحص محلي قبل لمس المركزي: لو الصادر موجود والحالية لا تفتحه،
     * نوقف هنا حتى لا نخلق فجوة جديدة بين الحساب والملفات. */
    if (fs.existsSync(outboxFile)) {
      const opened = recoverOfflineOpenOnly(currentPassword);
      if (!opened.ok)
        return Object.assign({}, opened, { centralChanged: false,
          error: 'كلمة مرور الحساب على الرئيسي ما اتغيّرتش: ' + opened.error +
            ' استخدم مسار «إعادة تشفير ملفات الجهاز / الاسترداد» بالباسورد القديم الأول.' });
    }

    let response;
    try {
      response = await apiRequest({ type: 'changeOwnPassword', sessionToken,
        currentPassword, newPassword });
    } catch (err) {
      connected = false;
      return { ok: false, centralChanged: false,
        uncertain: !!(err && !err.unreachable),
        outboxPending: outboxCounts().pending,
        error: err && err.unreachable
          ? 'جهاز الرئيسي مش متاح، فكلمة مرور حسابك على الرئيسي ما اتغيّرتش'
          : 'الاتصال اتقطع أثناء تغيير كلمة مرور الحساب ومش متأكدين وصل الرئيسي ولا لأ — جرّب تسجيل الدخول بالجديدة الأول، ولو ما نفعش بالحالية، قبل أي محاولة تانية' };
    }
    if (!response || !response.ok)
      return { ok: false, centralChanged: false,
        code: (response && response.code) || '',
        outboxPending: outboxCounts().pending,
        error: (response && response.error) ||
          'الرئيسي رفض تغيير كلمة مرور الحساب — ما اتغيّرش حاجة' };

    try {
      if (typeof hooks.afterServerChange === 'function')
        hooks.afterServerChange();
      if (typeof hooks.beforeLocalReencrypt === 'function')
        hooks.beforeLocalReencrypt();
    } catch (err) {
      return rollbackCentralPassword(currentPassword, newPassword,
        'حصلت مشكلة بعد تغيير كلمة مرور الحساب على الرئيسي وقبل إعادة تشفير ملفات الجهاز');
    }

    const local = changeOfflinePassword(
      { oldPassword: currentPassword, newPassword });
    if (!local.ok)
      return rollbackCentralPassword(currentPassword, newPassword,
        'كلمة مرور الحساب اتغيّرت على الرئيسي لكن إعادة تشفير ملفات الجهاز ما كملتش: ' +
        (local.error || 'خطأ محلي'));

    sessionUser = clone(response.user || sessionUser);
    config.user = clone(sessionUser);
    saveConfig();
    autoLoginBlocked = false;
    lastError = '';
    return Object.assign({}, local, { ok: true, centralChanged: true,
      localReencrypted: true, user: clone(sessionUser),
      message: 'اتغيّرت كلمة مرور حسابك على الرئيسي ✓ واتعاد تشفير صندوق الصادر' +
        (local.snapshotReencrypted ? ' واللقطة المحلية' : '') +
        ' ومحقق الدخول الأوفلاين بالجديدة' +
        (local.outboxPending
          ? ' — فيه ' + local.outboxPending + ' عملية مستنية الدمج' : '') });
  }

  async function rollbackCentralPassword(oldPassword, newPassword, prefix) {
    let rollback = null, rollbackErr = null;
    try {
      rollback = await apiRequest({ type: 'changeOwnPassword', sessionToken,
        currentPassword: newPassword, newPassword: oldPassword });
    } catch (err) { rollbackErr = err; }
    if (rollback && rollback.ok) {
      employeePassword = oldPassword;
      autoLoginBlocked = false;
      return { ok: false, centralChanged: false, rolledBack: true,
        outboxPending: outboxCounts().pending,
        outboxConflicts: outboxCounts().conflicts,
        error: prefix + '، فرجعنا كلمة مرور الحساب على الرئيسي للقديمة زي ما كانت. ' +
          'الحساب وصندوق الصادر ما ضاعوش — حاول تاني وانت متصل.' };
    }
    /* الرجوع فشل: المركزي بالجديدة فعلًا، والمحلي بالقديمة محفوظ.
     * نخلي باسورد الجلسة الجديدة عشان الاتصال ما يقفلش، ونوجّه
     * صراحة لمسار الاسترداد بالقديمة لإعادة تشفير الملفات. */
    employeePassword = newPassword;
    autoLoginBlocked = false;
    lastError = 'صندوق الصادر المحلي لسه متشفر بالباسورد القديم بعد تغيير كلمة مرور الحساب على الرئيسي';
    return { ok: false, centralChanged: true, rolledBack: false,
      recoveryNeeded: true,
      outboxPending: outboxCounts().pending,
      outboxConflicts: outboxCounts().conflicts,
      error: prefix + '، ومحاولة رجوع الرئيسي للقديمة ما نجحتش' +
        (rollbackErr ? ' لانقطاع الاتصال' : '') +
        '. كلمة مرور حسابك على الرئيسي دلوقتي هي الجديدة، وصندوق الصادر محفوظ بالقديمة وما اتمسحش — ' +
        'افتح «إعادة تشفير ملفات الجهاز / الاسترداد» واكتب الباسورد القديم عشان يتعاد تشفيره بالجديدة.' };
  }


  async function localAction(action, data, ctx) {
    data = data || {};
    ctx = ctx || {};
    switch (action) {
      case 'networkStatus': {
        const s = status(ctx);
        return Object.assign({ ok: true, status: s }, s);
      }
      case 'networkSetMode': {
        const mode = String(data.mode || '');
        if (!['single', 'main', 'employee'].includes(mode))
          return { ok: false, error: 'وضع شبكة مش معروف' };
        /* ن2: bindAddress اختياري مع تغيير الوضع — فاضي = تلقائي،
         * و0.0.0.0 ما يتقبلش إلا صريحًا زي ما هو مكتوب هنا. */
        let bindChanged = false;
        if (data.bindAddress !== undefined) {
          if (opts.bindAddress != null)
            return { ok: false,
              error: 'عنوان الربط مثبّت من إعدادات تشغيل البرنامج' };
          const valid = Rules.validateBindAddress(data.bindAddress);
          if (!valid.ok) return { ok: false, error: valid.error };
          bindChanged = (config.bindAddress || '') !== valid.address;
          config.bindAddress = valid.address;
        }
        if (data.deviceName) {
          config.deviceName = String(data.deviceName).slice(0, 80);
          mainData.deviceName = config.deviceName;
          saveMainNow();
        }
        config.mode = mode;
        saveConfig();
        if (mode === 'main') {
          try {
            if (bindChanged && servers.length) await stopServer();
            await startServer();
            await startDiscovery();
            lastError = '';
          } catch (err) {
            lastError = 'تعذّر تشغيل خادم الشبكة على المنفذ ' +
              (opts.port != null ? opts.port : DEFAULT_PORT) +
              ' — ممكن برنامج تاني واخده على الجهاز ده' +
              (err && err.message ? ' (' + err.message + ')' : '');
            return { ok: false, error: lastError, status: status(ctx) };
          }
        } else {
          await stopServer();
          stopDiscovery();
          if (mode === 'single') {
            sessionToken = '';
            sessionUser = null;
            employeePassword = '';
            connected = false;
            stopMonitor();
          }
        }
        const s = status(ctx);
        return Object.assign({ ok: true, status: s }, s);
      }
      case 'networkPairingCode': {
        if (!isMain())
          return { ok: false,
            error: 'رمز الاقتران يطلع من جهاز المدير الرئيسي بس' };
        if (!adminOnly(ctx)) return adminError();
        const code = generatePairingCode();
        pairing = {
          code,
          /* المفتاح يتحسب مرة واحدة ويعيش في الذاكرة بس: للاقتران
           * ولإثبات اكتشاف UDP طول ما الرمز صالح. */
          key: pairingKey(code),
          expiresAt: nowMs() + (opts.pairingTtlMs || PAIRING_TTL_MS),
          attempts: 0
        };
        const s = status(ctx);
        return { ok: true, code: pairing.code,
          expiresAt: nowIso(pairing.expiresAt),
          host: s.host, addresses: lanAddresses(),
          availableAddresses: lanAddresses(),
          bindAddress: s.bindAddress,
          /* ن4: الموظف يكتب الرمز الأول وبعدين يدوس اكتشاف */
          discoveryRequiresCode: true,
          port: serverPort || DEFAULT_PORT, status: s };
      }
      case 'networkSetBindAddress': {
        /* ن2: تغيير عنوان ربط الرئيسي من الإعدادات — للمدير محليًا.
         * {bindAddress: ''} تلقائي، عنوان LAN خاص محدد، أو '0.0.0.0'
         * خيار متقدم صريح. لو الخادم شغال يتعاد تشغيله على العنوان
         * الجديد، وفشل التشغيل يرجّع الإعداد والخادم زي ما كانوا. */
        if (!adminOnly(ctx)) return adminError();
        if (opts.bindAddress != null)
          return { ok: false,
            error: 'عنوان الربط مثبّت من إعدادات تشغيل البرنامج' };
        const valid = Rules.validateBindAddress(data.bindAddress);
        if (!valid.ok) return { ok: false, error: valid.error };
        const previous = config.bindAddress || '';
        config.bindAddress = valid.address;
        saveConfig();
        if (isMain()) {
          try {
            await stopServer();
            await startServer();
            lastError = '';
          } catch (err) {
            config.bindAddress = previous;
            saveConfig();
            try { await startServer(); } catch { /* يفضل واقف برسالة */ }
            lastError = 'تعذّر تشغيل خادم الشبكة على العنوان ده — ' +
              'رجعنا لعنوان الربط اللي قبله' +
              (err && err.message ? ' (' + err.message + ')' : '');
            return { ok: false, error: lastError, status: status(ctx) };
          }
        }
        const s = status(ctx);
        return Object.assign({ ok: true, status: s }, s);
      }
      case 'networkChangeAccountPassword': {
        const result = await changeAccountPassword(data);
        return Object.assign({}, result,
          { status: status(ctx) }, localFilesStatus());
      }
      case 'networkChangeOfflinePassword': {
        /* ن1: {oldPassword, newPassword, userId?} على جهاز الموظف */
        const result = changeOfflinePassword(data);
        return Object.assign({}, result,
          { status: status(ctx) }, localFilesStatus());
      }
      case 'networkRecoverOffline':
      case 'networkRecoverOfflineFiles': {
        /* ن5: {oldPassword, newPassword?, userId?} — من غير جديد
         * وانت داخل بالجديد يتعاد التشفير لباسورد الجلسة، ومن غير
         * جلسة فتح فقط. الملف ما بيتمسحش في أي مسار. */
        const result = recoverOffline(data);
        return Object.assign({}, result,
          { status: status(ctx) }, localFilesStatus());
      }
      case 'networkRevokeDevice': {
        if (!isMain())
          return { ok: false, error: 'إلغاء الأجهزة من جهاز الرئيسي بس' };
        if (!adminOnly(ctx)) return adminError();
        const device = findDevice(String(data.deviceId || ''));
        if (!device) return { ok: false, error: 'الجهاز ده مش موجود في القائمة' };
        device.revoked = true;
        saveMainNow(); /* إلغاء جهاز: حفظ فوري (ج3) */
        dropDeviceSessions(device.id);
        const admin = db.currentLocalUser && db.currentLocalUser();
        safeAudit((admin && admin.id) || ctx.userId || 'admin',
          'network_revoke', 'device', device.id,
          'المدير لغى ربط جهاز: ' + device.name, '');
        const s = status(ctx);
        return Object.assign({ ok: true, status: s }, s);
      }
      case 'networkPair': {
        const host = String(data.host || '').trim();
        const port = Number(data.port) || DEFAULT_PORT;
        const code = normalizePairingCode(data.code);
        const username = String(data.username || '').trim();
        const password = String(data.password || '');
        if (!host || !code || !username || !password)
          return { ok: false,
            error: 'اكتب عنوان جهاز الرئيسي ورمز الاقتران واسم المستخدم والباسورد' };
        if (!isPrivateAddress(host) && host !== 'localhost')
          return { ok: false,
            error: 'العنوان ده مش على الشبكة المحلية — البرنامج بيشتغل على شبكة المكتب بس، من غير إنترنت' };
        const key = pairingKey(code);
        let response;
        try {
          response = await postJson(host, port, '/pair', {
            enc: encryptJson(key, {
              username, password, version: appVersion,
              deviceName: String(data.deviceName || deviceName()).slice(0, 80)
            })
          });
        } catch (err) {
          return { ok: false, error: err && err.unreachable
            ? 'مش قادر أوصل لجهاز الرئيسي على العنوان ده — اتأكد إنه شغال وعلى نفس شبكة المكتب والعنوان صح'
            : 'حصلت مشكلة في الاتصال بجهاز الرئيسي — حاول تاني' };
        }
        const json = response.json || {};
        if (!json.enc)
          return { ok: false, error: json.error ||
            'رمز الاقتران غلط أو منتهي — اطلب من المدير رمز جديد' };
        let payload;
        try { payload = decryptJson(key, json.enc); }
        catch {
          return { ok: false,
            error: 'رمز الاقتران غلط — اتأكد من الرمز اللي على شاشة المدير' };
        }
        if (!payload.ok)
          return { ok: false, error: payload.error || 'الاقتران اترفض',
            code: payload.code || '' };
        await stopServer();
        stopDiscovery();
        config.mode = 'employee';
        config.host = host;
        config.port = port;
        config.deviceId = payload.deviceId;
        config.token = payload.token;
        config.user = clone(payload.user);
        config.mainDeviceName = payload.deviceName || '';
        if (data.deviceName)
          config.deviceName = String(data.deviceName).slice(0, 80);
        config.offlineVerifier =
          makeOfflineVerifier(payload.user.id, password);
        saveConfig();
        /* دخول فوري بعد الاقتران: جلسة + لقطة + صادر فاضي */
        sessionUser = clone(payload.user);
        employeePassword = password;
        outbox = [];
        persistOutbox();
        rememberState(payload.state);
        const login = await employeeLogin(
          { userId: payload.user.id, password });
        const s = status(ctx);
        return { ok: true, user: clone(payload.user),
          state: login.state || stateForUi(payload.state),
          connected: !!login.connected, status: s };
      }
      case 'networkDiscover': {
        return discoverServers(data);
      }
      case 'networkSyncNow': {
        if (!isEmployee())
          return { ok: false, error: 'المزامنة لجهاز الموظف بس' };
        return syncNow();
      }
      case 'networkOutboxList': {
        if (!isEmployee())
          return { ok: false, error: 'صندوق الصادر على جهاز الموظف بس' };
        const counts = outboxCounts();
        return { ok: true,
          items: (outbox || []).map(item => ({
            key: item.key, action: item.action,
            label: Rules.ACTION_LABELS[item.action] || item.action,
            tempId: item.tempId, userId: item.userId,
            userName: item.userName, createdAt: item.createdAt,
            status: item.status, conflictReason: item.conflictReason || '',
            data: clone(item.data)
          })),
          outboxPending: counts.pending,
          outboxConflicts: counts.conflicts,
          locked: !outbox,
          outboxLocked: localFilesStatus().outboxLocked,
          recoveryNeeded: localFilesStatus().recoveryNeeded };
      }
      case 'networkConflictResolve': {
        if (!isMain())
          return { ok: false,
            error: 'مراجعة التعارضات على جهاز المدير الرئيسي بس' };
        if (!adminOnly(ctx)) return adminError();
        const key = String(data.key || '');
        const decision = String(data.decision || '');
        const record = db.syncGet(key);
        if (!record || record.status !== 'conflict')
          return { ok: false, error: 'التعارض ده مش موجود أو اتحسم خلاص' };
        const admin = db.currentLocalUser && db.currentLocalUser();
        const adminId = (admin && admin.id) || ctx.userId || 'admin';
        if (decision === 'reject') {
          db.withTransaction(() => {
            db.syncPut(Object.assign({}, record, {
              status: 'rejected',
              reason: String(data.note || '').trim() || record.reason,
              resolvedAt: nowIso(nowMs()), resolvedBy: adminId
            }));
            safeAudit(adminId, 'network_conflict_reject', 'sync', key,
              'المدير رفض تعارض مزامنة: ' +
                (Rules.ACTION_LABELS[record.action] || record.action),
              String(data.note || record.reason || ''));
          });
          const s = status(ctx);
          return Object.assign({ ok: true, status: s }, s);
        }
        if (decision === 'accept') {
          const device = findDevice(record.deviceId) ||
            { id: record.deviceId, name: 'جهاز موظف' };
          let payload;
          try { payload = JSON.parse(record.payloadJson || '{}'); }
          catch { return { ok: false, error: 'حمولة التعارض تالفة ومش قابلة لإعادة المحاولة' }; }
          if (payloadHashOf(record.action, payload) !== record.payloadHash)
            return { ok: false,
              error: 'بصمة بيانات التعارض اتغيرت — ما اتقبلتش، راجع العملية من أصلها قبل أي دمج' };
          const result = processSyncItem(device,
            { id: record.userId, name: record.userName },
            { key: record.key, action: record.action, data: payload,
              tempId: Rules.payloadRecordId(record.action, payload),
              createdAt: record.createdAt, payloadHash: record.payloadHash },
            { retryConflict: true, confirmDuplicate: true, resolvedBy: adminId });
          safeAudit(adminId, 'network_conflict_accept', 'sync', key,
            'المدير قبل تعارض مزامنة وأعاد المحاولة: ' +
              (Rules.ACTION_LABELS[record.action] || record.action),
            result.status === 'merged'
              ? 'اندمج: ' + (result.resultLabel || '')
              : 'لسه تعارض: ' + (result.reason || ''));
          const s = status(ctx);
          return Object.assign({ ok: result.status === 'merged',
            result, status: s,
            error: result.status === 'merged' ? undefined
              : 'لسه ما اندمجش: ' + (result.reason || '') }, s);
        }
        return { ok: false, error: 'قرار المراجعة مش معروف (قبول أو رفض)' };
      }
      case 'networkDisconnect': {
        if (!isEmployee())
          return { ok: false,
            error: 'فك الربط من جهاز الموظف، أو غيّر وضع الشبكة لجهاز واحد' };
        const counts = outboxCounts();
        if (counts.pending > 0 || counts.conflicts > 0)
          return { ok: false,
            error: 'في عمليات لسه في صندوق الصادر ما اندمجتش — زامِن الأول ' +
              'أو راجع المدير، عشان ما تضيعش بفك الربط' };
        if (sessionToken && connected) {
          try {
            await apiRequest({ type: 'disconnect', sessionToken });
          } catch { /* الرئيسي مش متاح: نفك محليًا والمدير يلغي من عنده */ }
        }
        employeeLogout();
        config.mode = 'single';
        config.host = '';
        config.deviceId = '';
        config.token = '';
        config.user = null;
        config.offlineVerifier = null;
        config.mainDeviceName = '';
        saveConfig();
        try { fs.unlinkSync(outboxFile); } catch { /* مش موجود */ }
        try { fs.unlinkSync(snapshotFile); } catch { /* مش موجود */ }
        const s = status(ctx);
        return Object.assign({ ok: true, status: s }, s);
      }
      default:
        if (typeof action === 'string' && action.startsWith('network'))
          return { ok: false, error: 'عملية شبكة مش معروفة' };
        return null;
    }
  }

  /*
   * اعتراض أكشنز البيانات في وضع الموظف فقط؛ null يعني نفّذ محليًا.
   * متصل: يمرر للرئيسي والحركة باسم الموظف من جلسة الخادم.
   * غائب: إنشاء جديد يروح صندوق الصادر، وغيره خطأ عربي واضح.
   */
  async function intercept(action, data) {
    if (!isEmployee()) return null;
    if (Rules.isLocalAction(action)) return null;
    data = data || {};
    if (action === 'login') return employeeLogin(data);
    if (action === 'logout') return employeeLogout();
    if (action === 'getState') {
      if (!sessionUser)
        return { ok: true, state: minimalState(null),
          connected: false, outboxPending: outboxCounts().pending };
      if (connected && sessionToken) {
        try {
          const response = await apiRequest(
            { type: 'getState', sessionToken });
          if (response && response.ok && response.state) {
            rememberState(response.state);
            return { ok: true, state: stateForUi(response.state),
              connected: true, outboxPending: outboxCounts().pending };
          }
          if (response && response.code === 'SESSION_EXPIRED') {
            sessionToken = '';
            connected = false;
            if (await ensureSession()) return intercept('getState', {});
          }
          if (response && response.code === 'DEVICE_REVOKED') {
            connected = false;
            autoLoginBlocked = true;
            lastError = REVOKED_ERROR;
          }
        } catch (err) {
          if (err && err.unreachable) {
            connected = false;
            lastError = OFFLINE_ERROR;
          }
        }
      }
      return { ok: true, state: stateForUi(), connected,
        outboxPending: outboxCounts().pending,
        outboxConflicts: outboxCounts().conflicts };
    }

    if (!sessionUser)
      return { ok: false, error: 'سجّل دخولك الأول بحسابك' };

    if (connected && sessionToken) {
      try {
        const response = await apiRequest(
          { type: 'action', sessionToken, action, data: clone(data) });
        if (response && response.code === 'SESSION_EXPIRED') {
          sessionToken = '';
          connected = false;
          if (await ensureSession()) return intercept(action, data);
          return { ok: false, error: 'جلسة الشبكة انتهت — سجّل دخولك تاني' };
        }
        if (response && response.code === 'DEVICE_REVOKED') {
          connected = false;
          autoLoginBlocked = true;
          lastError = REVOKED_ERROR;
          return { ok: false, error: REVOKED_ERROR, code: 'DEVICE_REVOKED' };
        }
        if (response && response.state) rememberState(response.state);
        return response;
      } catch (err) {
        if (!err || !err.unreachable) {
          /* النتيجة غير مؤكدة: ممكن وصلت الرئيسي واتنفذت، فممنوع
           * نحطها في الصادر ونكررها — نطلب تحديث ومراجعة. */
          connected = false;
          return { ok: false,
            error: 'الاتصال اتقطع في نص العملية ومش متأكدين وصلت الرئيسي ولا لأ — حدّث البيانات وراجع قبل ما تعيد الإدخال عشان ما تتكررش' };
        }
        connected = false;
        lastError = OFFLINE_ERROR;
        /* الطلب ما وصلش أصلًا: نكمل بمعالجة الغياب تحت */
      }
    }

    /* غائب عن الرئيسي: إنشاء جديد فقط لصندوق الصادر */
    if (Rules.isCreateOnly(action, data)) return queueOffline(action, data);
    return { ok: false, error: Rules.offlineForbiddenReason(action, data),
      offline: true, outboxPending: outboxCounts().pending };
  }

  async function init() {
    fs.mkdirSync(userDataDir, { recursive: true });
    if (isMain()) {
      try {
        await startServer();
        await startDiscovery();
      } catch (err) {
        lastError = 'تعذّر تشغيل خادم الشبكة — ممكن المنفذ ' +
          (opts.port != null ? opts.port : DEFAULT_PORT) +
          ' مستخدم من برنامج تاني على الجهاز ده' +
          (err && err.message ? ' (' + err.message + ')' : '');
        log('network init server failed: ' + err.message);
      }
    }
    return status({});
  }

  async function shutdown() {
    stopMonitor();
    sessionToken = '';
    sessionUser = null;
    employeePassword = '';
    connected = false;
    snapshot = null;
    outbox = null;
    localFilesUnlockAttempted = false;
    offlineRecoveredOpenOnly = false;
    stopDiscovery();
    await stopServer();
  }

  return {
    init, shutdown, status, localAction, intercept,
    /* للاختبارات والتشخيص فقط — مش جزء من عقد الواجهة مع main.js */
    _internals: {
      processSyncItem, syncNow, apiRequest, ensureSession,
      changeOfflinePassword, changeAccountPassword, recoverOffline, localFilesStatus, plannedBind,
      config: () => clone(config),
      devices: () => clone(mainData.devices)
    }
  };
}

module.exports = {
  createNetwork,
  /* helpers للاختبار */
  isPrivateAddress, stableStringify, payloadHashOf, encryptJson, decryptJson,
  pairingKey, normalizePairingCode, generatePairingCode, apiKeyFromToken,
  apiKeyFromTokenHash, encryptFileJson, decryptFileJson,
  makeOfflineVerifier, checkOfflineVerifier,
  DEFAULT_PORT, DEFAULT_DISCOVERY_PORT, MAX_SYNC_ITEM_BYTES,
  /* ن2/ن3/ن4: ثوابت ودوال نقية للاختبار — مش جزء من عقد الواجهة */
  _test: {
    PAIRING_PBKDF2_ITERATIONS, PAIRING_CODE_LENGTH, PAIRING_CODE_ALPHABET,
    pairingKey, generatePairingCode, normalizePairingCode,
    discoveryProof, verifyDiscoveryProof, checkDiscoveryRequest,
    resolveBindAddress, lanAddresses, isPrivateAddress,
    validOutboxPending, DEVICE_SAVE_INTERVAL_MS
  }
};
