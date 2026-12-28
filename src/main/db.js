'use strict';
/*
 * db.js — Construction ERP 26.2.4
 * قاعدة البيانات المحلية SQLite (node:sqlite المدمجة في Node/Electron، بلا أي حزمة native أو تجميع)
 * - ملف واحد construction-erp.db في مجلد بيانات المستخدم.
 * - كل كيان في جدول مستقل، والبيانات التفصيلية JSON داخل عمود data
 *   لتسهيل التوسع، مع أعمدة مفهرسة للبحث السريع.
 * - القيود المحاسبية تُولّد تلقائيًا من كل عملية وتُحفظ في journal.
 * - الباسوردات مجزأة بـ scrypt مع ملح، ولا تُحفظ كنص صريح أبدًا.
 * - getState ترجع الحالة كاملة كما هي (عقد الواجهة الحالي)،
 *   وgetStatePage (26.1.1) مسار نقل جزئي اختياري: صفحة واحدة من
 *   جدول واحد بنفس فلترة الصلاحيات، للشاشات الثقيلة مستقبلًا.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const Logic = require('../shared/logic');
const DataTransfer = require('../shared/data-transfer');

const TABLES = {
  accounts: 'accounts', parties: 'parties', projects: 'projects',
  transactions: 'transactions', checks: 'checks', billings: 'billings',
  budgets: 'budgets', advances: 'advances', guarantees: 'guarantees',
  recurring: 'recurring', labor: 'labor', cashCounts: 'cash_counts',
  boqItems: 'boq_items', changeOrders: 'change_orders',
  retentionReleases: 'retention_releases',
  attachments: 'attachments', auditLog: 'audit_log',
  openingEntries: 'opening_entries', chartAccounts: 'chart_accounts',
  manualEntries: 'manual_entries',
  materials: 'materials', stockMoves: 'stock_moves',
  purchaseRequests: 'purchase_requests', quotations: 'quotations',
  purchaseOrders: 'purchase_orders', goodsReceipts: 'goods_receipts'
};

const APP_VERSION = Logic.APP_VERSION;
let db = null;
let dbPath = null;
/* كاش حالة داخل العملية (26.0.4): نسخة مقروءة من الجداول والقيود،
 * لا تخرج مرجعيًا أبدًا — كل قراءة خارجية نسخة عميقة، وكل حفظ يحدّث
 * الكاش بنسخة من السجل المحفوظ، والحذف الخام والاسترجاع والمسح
 * والـrollback يبطلونه أو يحدّثونه. PRAGMA data_version يكشف أي
 * تعديل من اتصال آخر فيبطل الكاش قبل القراءة التالية. */
let stateCache = null; // { tables: {key: [items]|null}, journal: [entries]|null, dataVersion }
/* 26.1.3: رقم مراجعة لأي كتابة مؤثرة في اشتقاق القيود؛ كاش
 * accountantJournal في getStatePage مربوط به وبالمستخدم، فلا
 * يعيش بعد حفظ/حذف/إعدادات/تدقيق ولا يخلط صلاحيات مستخدمين. */
let dataRevision = 0;
let derivedJournalCache = null;
function bumpDataRevision() { dataRevision += 1; derivedJournalCache = null; }
function todayKeyForJournalCache() {
  try { return Logic.localDate(); } catch (e) { return new Date().toISOString().slice(0, 10); }
}
let preparedCache = new Map();
const SQL_TABLE_TO_KEY = {};
for (const [key, table] of Object.entries(TABLES)) SQL_TABLE_TO_KEY[table] = key;
function prepareCached(sql) {
  let stmt = preparedCache.get(sql);
  if (!stmt) { stmt = db.prepare(sql); preparedCache.set(sql, stmt); }
  return stmt;
}
function invalidateStateCache() { stateCache = null; bumpDataRevision(); }
function invalidateCacheTable(sqlTable) {
  bumpDataRevision();
  if (!stateCache) return;
  const key = SQL_TABLE_TO_KEY[sqlTable];
  if (key) stateCache.tables[key] = null;
  if (sqlTable === 'journal') stateCache.journal = null;
}
function cacheDataVersion() {
  try { return prepareCached('PRAGMA data_version').get().data_version; }
  catch (e) { return null; }
}
function ensureStateCache() {
  const dv = cacheDataVersion();
  if (stateCache && dv !== null && stateCache.dataVersion !== null &&
      dv !== stateCache.dataVersion) { stateCache = null; bumpDataRevision(); }
  if (!stateCache) {
    stateCache = { tables: {}, journal: null, dataVersion: dv };
    for (const key of Object.keys(TABLES)) stateCache.tables[key] = null;
  } else if (stateCache.dataVersion === null) stateCache.dataVersion = dv;
  return stateCache;
}
function loadCacheTable(key) {
  const cache = ensureStateCache();
  if (cache.tables[key] === null) {
    cache.tables[key] = db.prepare(`SELECT data FROM ${TABLES[key]}`)
      .all().map(r => JSON.parse(r.data));
  }
  return cache.tables[key];
}
function loadCacheJournal() {
  const cache = ensureStateCache();
  if (cache.journal === null) {
    cache.journal = db.prepare('SELECT data FROM journal ORDER BY date, voucher_no')
      .all().map(r => JSON.parse(r.data));
  }
  return cache.journal;
}
const cloneDeep = (v) => v == null ? v
  : (typeof structuredClone === 'function' ? structuredClone(v)
    : JSON.parse(JSON.stringify(v)));
/* حذف خام مع تحديث الكاش: بالمعرف يزيل السجل من الكاش، وبغيره يبطل
 * شريحة الجدول فقط فتُعاد قراءتها عند الحاجة. */
function deleteRaw(sqlTable, whereSql, params, deletedId) {
  const sql = `DELETE FROM ${sqlTable}` + (whereSql ? ' WHERE ' + whereSql : '');
  const result = db.prepare(sql).run(...(params || []));
  bumpDataRevision();
  if (stateCache) {
    if (!whereSql) {
      const key = SQL_TABLE_TO_KEY[sqlTable];
      if (key) stateCache.tables[key] = [];
      if (sqlTable === 'journal') stateCache.journal = [];
    } else if (deletedId !== undefined && deletedId !== null) {
      const key = SQL_TABLE_TO_KEY[sqlTable];
      if (key && Array.isArray(stateCache.tables[key]))
        stateCache.tables[key] = stateCache.tables[key]
          .filter(x => x.id !== deletedId);
      if (sqlTable === 'journal' && Array.isArray(stateCache.journal))
        stateCache.journal = stateCache.journal.filter(x => x.id !== deletedId);
    } else invalidateCacheTable(sqlTable);
  }
  return result;
}
function journalInsert(entry) {
  prepareCached('INSERT INTO journal(id,date,voucher_no,tx_id,data) VALUES(?,?,?,?,?)')
    .run(entry.id, entry.date, entry.voucherNo, entry.txId || null,
      JSON.stringify(entry));
  bumpDataRevision();
  if (stateCache && Array.isArray(stateCache.journal)) {
    /* إدراج مرتب بالتاريخ/رقم السند كما ترجع القراءة من SQLite */
    const arr = stateCache.journal;
    let i = arr.length;
    while (i > 0) {
      const prev = arr[i - 1];
      const cmp = String(prev.date || '').localeCompare(String(entry.date || '')) ||
        String(prev.voucherNo || '').localeCompare(String(entry.voucherNo || ''));
      if (cmp <= 0) break;
      i--;
    }
    arr.splice(i, 0, cloneDeep(entry));
  }
}
function journalDeleteForTx(txId, keepReversal) {
  if (keepReversal) {
    db.prepare("DELETE FROM journal WHERE tx_id = ? AND " +
      "COALESCE(json_extract(data,'$.type'),'') != 'reversal'").run(txId);
    if (stateCache && Array.isArray(stateCache.journal))
      stateCache.journal = stateCache.journal
        .filter(e => !(e.txId === txId && e.type !== 'reversal'));
  } else {
    db.prepare('DELETE FROM journal WHERE tx_id = ?').run(txId);
    bumpDataRevision();
    if (stateCache && Array.isArray(stateCache.journal))
      stateCache.journal = stateCache.journal.filter(e => e.txId !== txId);
  }
}
/* قراءة سجل واحد مباشرة من SQLite (لا نسخ جدول كامل) */
function readItemById(sqlTable, id) {
  if (!id) return null;
  const row = prepareCached(`SELECT data FROM ${sqlTable} WHERE id = ?`).get(id);
  return row ? JSON.parse(row.data) : null;
}
function rowExistsById(sqlTable, id) {
  if (!id) return false;
  return !!prepareCached(`SELECT 1 AS x FROM ${sqlTable} WHERE id = ?`).get(id);
}
const sessionSecret = crypto.randomBytes(32).toString('hex');
function getSessionToken() { return sessionSecret; }
const PUBLIC_ACTIONS = new Set(['getState', 'login', 'logout']); // أكشنز القراءة والفتح بس من غير توكن
let currentUserId = null; // admin أو id مستخدم إضافي، في ذاكرة العملية بس
let sessionBackupPassword = ''; // باسورد فتح المدير في الذاكرة فقط لتشفير النسخ التلقائية، لا يُحفظ ولا يُصدّر
/* 26.2.2: منع تكرار دائم. نتيجة كل حفظ ناجح بمعرف إرسال العميل
 * تُحفظ في جدول completed_submissions داخل نفس معاملة الحفظ،
 * فإعادة الإرسال بعد إعادة تشغيل البرنامج أو انقطاع الرد ترجع
 * النتيجة ولا تنشئ حركة ثانية. لا تُصدّر في النسخ الاحتياطية،
 * وتُمسح عند المسح/الاسترجاع، وبحد احتفاظ آمن أدناه. */
const COMPLETED_SUBMISSION_KEEP = 10000;
const COMPLETED_SUBMISSION_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const activeSubmissions = new Set();

/* معاملة صريحة مع تراجع كامل عند أي خطأ */
let txDepth = 0;
function transaction(fn) {
  if (txDepth > 0) return fn(); // معاملة داخلية: تنضم للخارجية
  db.exec('BEGIN');
  txDepth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (e) { /* تجاهل */ }
    invalidateStateCache(); // أي تحديث كاش داخل المعاملة الملغاة لا يبقى
    pendingAttachmentFiles = [];
    throw err;
  } finally {
    txDepth--;
  }
}

function init(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  dbPath = path.join(userDataDir, 'construction-erp.db');
  invalidateStateCache();
  preparedCache = new Map();
  currentUserId = null;
  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA busy_timeout = 5000');
  const quick = db.prepare('PRAGMA quick_check').get();
  const quickVal = quick ? Object.values(quick)[0] : '';
  if (quickVal !== 'ok') throw new Error('فحص سلامة قاعدة البيانات فشل: ' + quickVal);
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS journal (
      id TEXT PRIMARY KEY, date TEXT, voucher_no TEXT, tx_id TEXT, data TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_journal_date ON journal(date);
    CREATE INDEX IF NOT EXISTS idx_journal_date_voucher
      ON journal(date, voucher_no);
  `);
  for (const table of Object.values(TABLES)) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
      id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT
    )`);
  }
  /* 26.1.0 شبكة ومزامنة: سجل عناصر الصادر المدمجة/المتعارضة وخريطة
   * المعرفات المؤقتة داخل نفس قاعدة الرئيسي، حتى يكون الدمج
   * وتسجيل نتيجته في معاملة واحدة — انقطاع في النص لا يكرر ولا يفقد. */
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_items (
      key TEXT PRIMARY KEY, device_id TEXT, user_id TEXT, status TEXT,
      data TEXT NOT NULL, received_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sync_status ON sync_items(status);
    CREATE TABLE IF NOT EXISTS sync_id_map (
      device_id TEXT, temp_id TEXT, real_id TEXT,
      PRIMARY KEY (device_id, temp_id)
    );
    CREATE TABLE IF NOT EXISTS completed_submissions (
      key TEXT PRIMARY KEY, user_id TEXT, action TEXT,
      submission_id TEXT, fingerprint TEXT NOT NULL,
      result TEXT NOT NULL, created_at TEXT NOT NULL,
      created_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_completed_submissions_created
      ON completed_submissions(created_ms);
  `);
  pruneCompletedSubmissions();
  /* فهارس تعبيرية على حقول JSON الأكثر بحثًا (26.0.4): سندات
   * بالنوع/التاريخ/الرقم، مستخلصات بالجهة/المشروع/الحالة، جهات
   * بالنوع/الكود، شيكات بالجهة/المشروع/الحالة/الاستحقاق، سلف
   * بالجهة/المشروع، وقيود برقم السند الأصلي. */
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_tx_kind_date ON transactions(
      json_extract(data,'$.kind'), json_extract(data,'$.date'));
    CREATE INDEX IF NOT EXISTS idx_tx_kind_voucher ON transactions(
      json_extract(data,'$.kind'), json_extract(data,'$.voucherNo'));
    CREATE INDEX IF NOT EXISTS idx_tx_voucher ON transactions(
      json_extract(data,'$.voucherNo'));
    CREATE INDEX IF NOT EXISTS idx_billings_party_project_status ON billings(
      json_extract(data,'$.partyId'), json_extract(data,'$.projectId'),
      json_extract(data,'$.status'));
    CREATE INDEX IF NOT EXISTS idx_billings_project_status ON billings(
      json_extract(data,'$.projectId'), json_extract(data,'$.status'));
    CREATE INDEX IF NOT EXISTS idx_parties_kind_code ON parties(
      json_extract(data,'$.kind'), json_extract(data,'$.code'));
    CREATE INDEX IF NOT EXISTS idx_parties_code ON parties(
      json_extract(data,'$.code'));
    CREATE INDEX IF NOT EXISTS idx_checks_party_project_status_due ON checks(
      json_extract(data,'$.partyId'), json_extract(data,'$.projectId'),
      json_extract(data,'$.status'), json_extract(data,'$.dueDate'));
    CREATE INDEX IF NOT EXISTS idx_checks_status_due ON checks(
      json_extract(data,'$.status'), json_extract(data,'$.dueDate'));
    CREATE INDEX IF NOT EXISTS idx_advances_party_project ON advances(
      json_extract(data,'$.partyId'), json_extract(data,'$.projectId'));
    CREATE INDEX IF NOT EXISTS idx_journal_tx ON journal(tx_id);
    CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(
      json_extract(data,'$.at'));
    CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments(
      json_extract(data,'$.entityType'), json_extract(data,'$.entityId'));
  `);
  if (!getSetting('companyName')) {
    setSetting('companyName', 'شركتي للمقاولات');
    setSetting('taxRates', JSON.stringify({ vat: 14, schedule: 8, withholding: 1 }));
    setSetting('idleLockMinutes', '0');
    seedDemo();
    setSetting('dataSchemaVersion', String(V26_SCHEMA_VERSION));
    /* أول تثبيت فقط: شاشة اختيار فلاشة/مجلد وتفعيل نسخ يومي
     * مشفر بعد تعيين الباسوردات. التثبيت القائم بلا علامة لا
     * يُفاجأ بشاشة جديدة عند التحديث فوق القديم. */
    setSetting('backupSetupState', 'pending');
    setSetting('uiModeNoticeSeen', '1'); /* تثبيت جديد: لا تنبيه تغيير قائمة */
  } else {
    /* ترحيل v25 آمن: نسخة أمان قبل أي تحويل فعلي، ولو فشلت النسخة
     * لا نلمس البيانات ونفتح بالقديم مع تحذير واضح في الإعدادات. */
    try { migrateDbV26IfNeeded(); }
    catch (e) {
      try { setSetting('lastMigrationError', String(e && e.message || e)); } catch (e2) {}
    }
  }
  currentUserId = (!getSetting('openPasswordHash') && !appUsers().length) ? 'admin' : null;
  /* 26.1.4: لا نسخة مجدولة قبل تسجيل دخول المدير وتوفر مفتاح
   * التشفير. الواجهة تعيد الفحص فور الدخول وكل ساعة، والمحاولة
   * المؤجلة لا تُسجل كنسخة منجزة ولا تستهلك استحقاق اليوم. */
  return dbPath;
}

/* ---------- إعدادات وباسوردات ---------- */
function getSetting(key) {
  const row = prepareCached('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setSetting(key, value) {
  prepareCached('INSERT INTO settings(key,value) VALUES(?,?) ' +
    'ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
  bumpDataRevision();
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(password, stored) {
  if (!stored) return false;
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length &&
    crypto.timingSafeEqual(candidate, expected);
}
/* قفل خمول افتراضي (26.0.6): عند أول تعيين باسورد فتح فقط
 * يبقى 15 دقيقة، ما لم يكن المستخدم ظبط المدة بنفسه قبلها
 * (حتى لو اختار صفرًا صراحة). أي قيمة قائمة لا تتغير أبدًا
 * عند تغيير الباسورد أو التثبيت فوق القديم. */
function applyDefaultIdleLockOnFirstPassword(hadOpenPassword) {
  if (hadOpenPassword) return false;
  if (getSetting('idleLockConfigured') === '1') return false;
  setSetting('idleLockMinutes', String(Logic.DEFAULT_IDLE_LOCK_MINUTES));
  setSetting('idleLockConfigured', '1');
  return true;
}
/* سياسة باسورد موحدة (26.0.4): حد أدنى 6 لأي باسورد جديد — فتح،
 * مسح، مستخدم، نسخة مشفرة صريحة. الباسوردات القديمة الأقصر تفضل
 * شغالة للدخول وفك النسخ القديمة ونسخ الأمان الداخلية فقط. */
const PASSWORD_MIN_LENGTH = Number(Logic.PASSWORD_MIN_LENGTH) > 0
  ? Number(Logic.PASSWORD_MIN_LENGTH) : 6;
function passwordPolicyError(password, label) {
  const what = label || 'الباسورد';
  if (typeof Logic.passwordPolicyError === 'function') {
    try {
      const r = Logic.passwordPolicyError(String(password || ''), what);
      if (typeof r === 'string' && r) return r;
      if (r && typeof r === 'object' && (r.error || r.message))
        return String(r.error || r.message);
      if (r === false)
        return what + ' لازم يكون ' + PASSWORD_MIN_LENGTH +
          ' حروف أو أرقام على الأقل';
      if (r === null || r === undefined || r === true || r === '') {
        /* المنطق المشترك قال سليم — لكن لا ننزل عن حدنا الموحد أبدًا */
        if (String(password || '').length >= PASSWORD_MIN_LENGTH) return null;
      }
    } catch (e) { /* fallback محلي تحت */ }
  }
  return String(password || '').length >= PASSWORD_MIN_LENGTH ? null
    : what + ' لازم يكون ' + PASSWORD_MIN_LENGTH +
      ' حروف أو أرقام على الأقل — وخليه في مكان آمن';
}
/* منع تطابق باسورد الفتح والمسح حتى لو اتغير واحد بس: الجديد
 * يتقارن بالآخر الحالي عبر verify على الـhash المخزن. */
function openWipeEqualityError(newOpen, newWipe) {
  const sameMsg = 'باسورد الفتح وباسورد المسح ما ينفعش يكونوا زي بعض — ' +
    'المسح لازم باسورد مختلف عشان ما يتمسحش كل حاجة بباسورد الدخول اليومي';
  if (newOpen && newWipe && String(newOpen) === String(newWipe)) return sameMsg;
  if (newOpen && !newWipe) {
    const wipeHash = getSetting('wipePasswordHash');
    if (wipeHash && verifyPassword(newOpen, wipeHash)) return sameMsg;
  }
  if (newWipe && !newOpen) {
    const openHash = getSetting('openPasswordHash');
    if (openHash && verifyPassword(newWipe, openHash)) return sameMsg;
  }
  return null;
}

/* حماية محاولات الدخول (26.0.4): عداد فشل لكل مستخدم/سياق محفوظ
 * في settings (لا يخرج في النسخة الاحتياطية ولا للواجهة)، وقفل
 * مؤقت متصاعد بعد 5 محاولات — بلا قفل نهائي أبدًا، والنجاح يصفّر. */
const LOGIN_ATTEMPTS_KEY = 'loginAttempts';
function loginAttemptsAll() {
  const v = parseSettingJson(LOGIN_ATTEMPTS_KEY, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
function saveLoginAttempts(all) {
  /* سقف لحجم الخريطة حتى لا تمتلئ بمفاتيح عشوائية */
  const keys = Object.keys(all);
  if (keys.length > 200) {
    keys.sort((a, b) => String((all[a] || {}).lastFailureAt || '')
      .localeCompare(String((all[b] || {}).lastFailureAt || '')));
    for (const k of keys.slice(0, keys.length - 200)) delete all[k];
  }
  setSetting(LOGIN_ATTEMPTS_KEY, JSON.stringify(all));
}
function loginLockDelaySeconds(failures) {
  if (typeof Logic.loginLockDelaySeconds === 'function') {
    try {
      const n = Number(Logic.loginLockDelaySeconds(failures));
      if (Number.isFinite(n) && n >= 0) return Math.ceil(n);
    } catch (e) { /* fallback */ }
  }
  if (failures < 5) return 0;
  return Math.min(900, 15 * Math.pow(2, failures - 5));
}
function loginLockRemainingSeconds(key) {
  const rec = loginAttemptsAll()[key];
  if (!rec || !rec.lockedUntil) return 0;
  const left = Math.ceil((Number(rec.lockedUntil) - Date.now()) / 1000);
  return left > 0 ? left : 0;
}
function loginLockError(key, label) {
  const left = loginLockRemainingSeconds(key);
  if (!left) return null;
  return 'محاولات غلط كتير على ' + (label || 'الحساب ده') +
    ' — استنى ' + left + ' ثانية وجرّب تاني (القفل مؤقت ومش نهائي)';
}
function recordLoginFailure(key, label) {
  const all = loginAttemptsAll();
  const rec = all[key] && typeof all[key] === 'object' ? all[key] : {};
  rec.failures = (Number(rec.failures) || 0) + 1;
  rec.lastFailureAt = new Date().toISOString();
  const delay = loginLockDelaySeconds(rec.failures);
  const locked = delay > 0;
  if (locked) rec.lockedUntil = Date.now() + delay * 1000;
  all[key] = rec;
  saveLoginAttempts(all);
  audit(locked ? 'login_locked' : 'login_failed', 'settings',
    key.startsWith('user:') ? key.slice(5) : null,
    (locked ? 'قفل مؤقت بعد محاولات دخول غلط: ' : 'محاولة دخول غلط: ') +
      (label || key),
    'محاولة رقم ' + rec.failures +
      (locked ? ' — قفل مؤقت ' + delay + ' ثانية' : ''));
  return { failures: rec.failures, delay, locked };
}
function clearLoginFailures(key) {
  const all = loginAttemptsAll();
  if (all[key]) { delete all[key]; saveLoginAttempts(all); }
}
/* تحقق باسورد محمي بالقفل المؤقت لسياقات غير الدخول (فترة/مسح/
 * تغيير باسورد): يرجع null لو سليم أو رسالة خطأ جاهزة للعرض. */
function guardedPasswordError(key, label, password, storedHash, wrongMsg) {
  const lockErr = loginLockError(key, label);
  if (lockErr) return lockErr;
  if (!storedHash) return null;
  if (verifyPassword(password || '', storedHash)) {
    clearLoginFailures(key);
    return null;
  }
  const r = recordLoginFailure(key, label);
  if (r.locked)
    return (wrongMsg || 'الباسورد غلط') + ' — محاولات غلط كتير، استنى ' +
      r.delay + ' ثانية وجرّب تاني (القفل مؤقت ومش نهائي)';
  return wrongMsg || 'الباسورد غلط';
}
function parseSettingJson(key, fallback) {
  try { const v = JSON.parse(getSetting(key) || 'null'); return v == null ? fallback : v; }
  catch (e) { return fallback; }
}
function settingsState() {
  return {
    appVersion: APP_VERSION,
    companyName: getSetting('companyName') || '',
    hasOpenPassword: !!getSetting('openPasswordHash'),
    hasWipePassword: !!getSetting('wipePasswordHash'),
    taxRates: parseSettingJson('taxRates', { vat: 14, schedule: 8, withholding: 1 }),
    idleLockMinutes: Number(getSetting('idleLockMinutes') || 0),
    dataRecovered: false,
    corruptBackupKey: '',
    persistFailed: false,
    storageBlocked: false,
    persistErrorAt: '',
    browserStorage: false,
    attachmentMaxBytes: Logic.ATTACHMENT_MAX_BYTES,
    actorName: getSetting('actorName') || '',
    closedThrough: getSetting('closedThrough') || '',
    backupSchedule: parseSettingJson('backupSchedule', { mode: 'off', folder: '' }),
    backupSetupState: getSetting('backupSetupState') || '',
    lastBackupAt: getSetting('lastBackupAt') || '',
    lastScheduledBackupAt: getSetting('lastScheduledBackupAt') || '',
    lastScheduledBackupPath: getSetting('lastScheduledBackupPath') || '',
    lastScheduledBackupError: getSetting('lastScheduledBackupError') || '',
    lastExternalBackupAt: getSetting('lastExternalBackupAt') || '',
    lastExternalBackupEncrypted: getSetting('lastExternalBackupEncrypted') === '1',
    lastScheduledBackupEncrypted:
      getSetting('lastScheduledBackupEncrypted') === '1' ? true
        : getSetting('lastScheduledBackupEncrypted') === '0' ? false : null,
    lastIntegrityCheck: parseSettingJson('lastIntegrityCheck', null),
    fxRates: parseSettingJson('fxRates', {}),
    fxRatesUpdatedAt: parseSettingJson('fxRatesUpdatedAt', {}),
    uiZoom: Logic.normalizeUiZoom(getSetting('uiZoom')),
    uiFont: Logic.normalizeUiFont(getSetting('uiFont')),
    uiLang: Logic.normalizeUiLang(getSetting('uiLang')),
    uiMode: Logic.normalizeUiMode(getSetting('uiMode')),
    uiModeChosen: getSetting('uiMode') != null,
    uiModeNoticeSeen: Logic.normalizeUiModeNoticeSeen(getSetting('uiModeNoticeSeen')),
    networkUiEnabled: Logic.normalizeNetworkUiEnabled(getSetting('networkUiEnabled')),
    deliveryAlertDays: Logic.normalizeDeliveryAlertDays(getSetting('deliveryAlertDays')),
    dataSchemaVersion: Number(getSetting('dataSchemaVersion') || 25),
    autoBackupEncrypted: Logic.backupScheduleOf(parseSettingJson('backupSchedule', { mode: 'off', folder: '' })).encrypt && !!sessionBackupPassword,
    scheduledBackupEncrypted: Logic.scheduledBackupEncrypted({
      backupSchedule: parseSettingJson('backupSchedule', { mode: 'off', folder: '' }),
      hasOpenPassword: !!getSetting('openPasswordHash') }),
    autoBackupWarning: PLAIN_BACKUP_WARNING,
    lastMigrationError: getSetting('lastMigrationError') || '',
    users: sanitizedUsers(),
    currentUser: publicCurrentUser()
  };
}
/* مستخدمون إضافيون (v18): باسورد كل واحد مجزأ scrypt في الإعدادات،
 * ولا يخرج للواجهة ولا للنسخة الاحتياطية أبدًا. */
function appUsers() {
  const users = parseSettingJson('appUsers', []);
  return Array.isArray(users) ? users.filter(u => u && u.id && u.name) : [];
}
function saveAppUsers(users) { setSetting('appUsers', JSON.stringify(users)); }
function sanitizedUsers() {
  return appUsers().map(u => ({ id: u.id, name: u.name,
    username: u.username || u.name, active: u.active !== false,
    permissions: Logic.normalizePermissions(u.permissions) }));
}
function currentUser() {
  if (currentUserId === 'admin')
    return { id: 'admin', name: (getSetting('actorName') || '').trim() || 'المدير الرئيسي', role: 'admin', active: true };
  const u = appUsers().find(x => x.id === currentUserId);
  return u ? { id: u.id, name: u.name, username: u.username || u.name,
    role: 'user', active: u.active !== false,
    permissions: Logic.normalizePermissions(u.permissions) } : null;
}
function publicCurrentUser() { return currentUser(); }
const actorName = () => {
  const u = currentUser();
  return u ? u.name : ((getSetting('actorName') || '').trim() || 'المستخدم');
};
/* سجل التدقيق (v13): يُكتب من البرنامج فقط، ومفيش أي أكشن في
 * الواجهة يعدّله أو يحذفه — يظهر في «وضع المحاسب» للقراءة بس */
let suppressAudit = false;
function audit(action, entityType, entityId, label, details, extra) {
  if (suppressAudit) return null;
  const entry = Logic.makeAuditEntry({
    id: crypto.randomUUID(), actor: actorName(),
    action, entityType, entityId, label, details, ...(extra || {})
  });
  saveItem('audit_log', entry);
  const n = prepareCached('SELECT COUNT(*) AS n FROM audit_log').get().n;
  if (n > Logic.AUDIT_LOG_LIMIT) {
    /* تقليم آمن معلن (26.0.6): الحد 20,000 سجل. نحذف الأقدم
     * دفعة واحدة حتى ~19,000، ونسجل حدث تقليم يبقى في السجل
     * نفسه بعدد المحذوف ومداه الزمني فقط — بلا أي تفاصيل من
     * السجلات المحذوفة. الحدث يُكتب مباشرة لا عبر audit() حتى
     * لا يعيد تشغيل التقليم. */
    const excess = n - Logic.AUDIT_LOG_KEEP;
    const doomed = db.prepare('SELECT json_extract(data,\'$.at\') AS at ' +
      'FROM audit_log ORDER BY json_extract(data,\'$.at\') ASC LIMIT ?')
      .all(excess);
    bumpDataRevision();
    db.prepare('DELETE FROM audit_log WHERE id IN ' +
      '(SELECT id FROM audit_log ORDER BY json_extract(data,\'$.at\') ASC LIMIT ?)')
      .run(excess);
    const pruneEntry = Logic.makeAuditEntry({
      id: crypto.randomUUID(), actor: 'البرنامج', action: 'audit_prune',
      entityType: 'auditLog', entityId: null,
      label: 'تقليم سجل التدقيق عند حد ' +
        Logic.AUDIT_LOG_LIMIT.toLocaleString('en-US') + ' سجل',
      details: 'اتحذف أقدم ' + doomed.length + ' سجل عشان السجل ما يكبرش ' +
        'بلا حد؛ الباقي الأحدث محفوظ، وحدث التقليم ده نفسه باقي في السجل',
      prunedCount: doomed.length, auditLimit: Logic.AUDIT_LOG_LIMIT,
      prunedFrom: doomed.length ? String(doomed[0].at || '') : '',
      prunedTo: doomed.length ? String(doomed[doomed.length - 1].at || '') : ''
    });
    saveItem('audit_log', pruneEntry);
    invalidateCacheTable('audit_log');
    entry._prunedAuditLog = true;
  }
  return entry;
}
/* إقفال الفترة: رسالة بسيطة لغير المحاسب من المنطق المشترك */
function periodError(date, what) {
  return Logic.periodCloseError(
    { settings: { closedThrough: getSetting('closedThrough') || '' } }, date, what);
}

/* ============================================================
 * v26: أمان الأرقام والصلاحيات والمرفقات والترحيل الآمن
 * - السلف الجديدة تحرك نقدية فعلًا (cashPosted) وتسوياتها مصفوفة
 *   مستقلة؛ السلف القديمة legacy ولا تُخصم رجعيًا من الخزينة.
 * - مدفوع المستخلص = baseline قديم ثابت + تخصيصات سندات، فلا
 *   يختفي المدفوع القديم ولا يتكرر مع أول سند جديد.
 * - الحالة الراجعة للمستخدم المقيد مفلترة في طبقة الحفظ نفسها،
 *   والحسابات الداخلية تستخدم الحالة الخام حتى لا تفسد الأرقام.
 * ============================================================ */
const V26_SCHEMA_VERSION = Logic.SCHEMA_VERSION;
const PLAIN_BACKUP_WARNING =
  'تحذير: النسخة الاحتياطية دي غير مشفرة وفيها كل بيانات الشركة — احفظها في مكان آمن أو اعمل نسخة مشفرة بباسورد من الإعدادات';
const ATTACHMENT_ENTITY_TABLE = {
  project: 'projects', billing: 'billings', transaction: 'transactions',
  party: 'parties', check: 'checks', advance: 'advances',
  guarantee: 'guarantees', goodsReceipt: 'goodsReceipts',
  purchaseOrder: 'purchaseOrders'
};
const cloneJson = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
const piastresOf = (n) => Logic.toPiasters ? Logic.toPiasters(n)
  : Math.round((Number(n) || 0) * 100);
const money2 = (n) => Logic.money ? Logic.money(n)
  : Math.round((Number(n) || 0) * 100) / 100;
const moneyOf = money2;
const byIdLocal = (arr, id) => (arr || []).find(x => x && x.id === id) || null;
const isArchivedLocal = (x) => !!(x && x.archived === true);
const partySectionOf = (kind) => ({ client: 'clients', supplier: 'suppliers',
  contractor: 'contractors', employee: 'employees', worker: 'workers' })[kind] || 'clients';
function userCanLocal(user, section, action) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (typeof Logic.userCan === 'function') return Logic.userCan(user, section, action || 'view');
  const p = Logic.normalizePermissions(user.permissions)[section];
  return !!(p && p[action || 'view']);
}
function permissionErrorLocal(user, section, action) {
  if (userCanLocal(user, section, action)) return null;
  if (typeof Logic.permissionError === 'function')
    return Logic.permissionError(user, section, action);
  return 'صلاحيتك لا تسمح بـ«' + action + '» في قسم «' + section + '» — اطلب من المدير يفعّلها لك من الإعدادات';
}
function closedThroughValue() { return getSetting('closedThrough') || ''; }
function dateIsClosed(date) {
  const closed = closedThroughValue();
  const d = String(date || '').slice(0, 10);
  return !!(closed && Logic.isDateStr(d) && d <= closed);
}
function projectHasClosedActivity(state, projectId) {
  if (!closedThroughValue() || !projectId) return false;
  const inClosed = (d) => dateIsClosed(d);
  return (state.transactions || []).some(t => !t.cancelled && inClosed(t.date) &&
      (t.allocations || []).some(a => a && a.projectId === projectId)) ||
    (state.billings || []).some(b => b.projectId === projectId && inClosed(b.date)) ||
    (state.advances || []).some(a => a.projectId === projectId && inClosed(a.date)) ||
    (state.checks || []).some(c => c.projectId === projectId && inClosed(c.issueDate)) ||
    (state.labor || []).some(l => l.projectId === projectId && inClosed(l.date)) ||
    (state.stockMoves || []).some(m => m.projectId === projectId && inClosed(m.date)) ||
    (state.retentionReleases || []).some(r => r.projectId === projectId && inClosed(r.date));
}
function retroactiveProjectError(state, projectId, what) {
  if (!projectHasClosedActivity(state, projectId)) return null;
  return 'الفترة لحد ' + closedThroughValue() + ' مقفلة وفيها حركات على المشروع ده، فمش هينفع ' +
    (what || 'تغيير رقم بأثر رجعي') + ' دلوقتي. المحاسب يفتح الفترة الأول لو التعديل لازم.';
}
function refError(state, table, id, label, opts) {
  opts = opts || {};
  if (!id) return opts.required ? 'اختار ' + label + ' الأول' : null;
  const item = byIdLocal(state[table], id);
  if (!item) return label + ' المختار مش موجود — اختار سجل حقيقي من القائمة';
  if (isArchivedLocal(item) && !opts.allowArchived && opts.existingId !== id)
    return label + ' المختار مؤرشف — فك أرشفته الأول أو اختار سجل شغال';
  if (table === 'accounts' && item.active === false && !opts.allowInactive &&
      opts.existingId !== id)
    return 'الحساب المختار موقوف — اختار خزينة / بنك شغال';
  return null;
}
const METHOD_ALIASES = {
  cash: 'كاش', 'كاش': 'كاش', bank_transfer: 'تحويل بنكي',
  'تحويل بنكي': 'تحويل بنكي', transfer: 'تحويل بنكي',
  instapay: 'InstaPay', 'InstaPay': 'InstaPay', 'إنستاباي': 'InstaPay',
  check: 'شيك', cheque: 'شيك', 'شيك': 'شيك',
  vodafone_cash: 'فودافون كاش', orange_cash: 'أورانج كاش',
  etisalat_cash: 'اتصالات كاش', we_pay: 'WE Pay'
};
function normalizeMethod(method) {
  const raw = String(method || '').trim();
  return METHOD_ALIASES[raw] || METHOD_ALIASES[raw.toLowerCase()] || raw;
}
function methodErrorForAccount(state, accountId, method, label) {
  const raw = String(method || '').trim();
  if (!raw) return 'اختار طريقة الدفع الأول';
  const acc = byIdLocal(state.accounts, accountId);
  if (!acc) return 'الحساب المختار مش موجود — اختار خزينة / بنك شغال';
  if (typeof Logic.methodsForPlace === 'function' &&
      typeof Logic.accountPlace === 'function') {
    const allowed = Logic.methodsForPlace(Logic.accountPlace(acc));
    if (allowed.length && !allowed.includes(normalizeMethod(raw)))
      return (label || 'طريقة الدفع') + ' «' + raw + '» مش مناسبة لحساب «' +
        (acc.name || '') + '» — اختار: ' + allowed.join('، ');
  }
  return null;
}
function billingAllocationsTotal(state, billingId, excludeTxId) {
  let total = 0;
  for (const tx of state.transactions || []) {
    if (tx.cancelled || (excludeTxId && tx.id === excludeTxId)) continue;
    for (const a of tx.allocations || [])
      if (a && a.billingId === billingId) total += piastresOf(a.amount);
  }
  return total / 100;
}
function billingBaselineOf(billing) {
  if (!billing) return 0;
  const v = billing.legacyPaidBaseline != null ? billing.legacyPaidBaseline
    : billing.paidBaseline != null ? billing.paidBaseline
    : billing.legacyPaid != null ? billing.legacyPaid : null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? moneyOf(n) : 0;
}
function billingPaidTotal(state, billing, excludeTxId) {
  if (!billing) return 0;
  if (typeof Logic.billingPaidPiasters === 'function')
    return Logic.billingPaidPiasters(state, billing, excludeTxId) / 100;
  let deductions = 0;
  for (const adv of state.advances || [])
    for (const st of adv.settlements || [])
      if (st && st.type === 'deduction' && !st.legacySettlement &&
          st.billingId === billing.id) deductions += piastresOf(st.amount);
  return moneyOf(billingBaselineOf(billing) +
    billingAllocationsTotal(state, billing.id, excludeTxId) + deductions / 100);
}
function openChecksCommitted(state, billingId, excludeCheckId) {
  let total = 0;
  for (const c of state.checks || []) {
    if (c.billingId !== billingId || c.id === excludeCheckId) continue;
    if (['cancelled', 'bounced', 'cleared', 'paid', 'cashed'].includes(c.status)) continue;
    total += piastresOf(c.amount);
  }
  return total / 100;
}
function syncBillingPaidFields(ids, stateHint) {
  const state = stateHint || getStateInternal();
  const seen = new Set();
  for (const id of ids || []) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const b = (state.billings || []).find(x => x.id === id) ||
      readItemById('billings', id);
    if (!b) continue;
    b.paidBaseline = billingBaselineOf(b);
    b.legacyPaidBaseline = b.paidBaseline;
    b.paid = billingPaidTotal(state, b);
    saveItem('billings', b);
    const ix = (state.billings || []).findIndex(x => x.id === id);
    if (ix >= 0) state.billings[ix] = cloneDeep(b);
  }
}
function settlementTypeOf(s) {
  return String((s && (s.type || s.kind)) || '').trim();
}
function settlementsTotal(settlements) {
  return moneyOf((settlements || []).reduce((sum, s) => sum + piastresOf(s && s.amount), 0) / 100);
}
function normalizeSettlement(raw, existing) {
  const s = Object.assign({}, existing || {}, raw || {});
  const type = settlementTypeOf(s) || 'expense';
  s.type = type; s.kind = type;
  s.amount = moneyOf(s.amount);
  s.date = String(s.date || '').slice(0, 10);
  s.method = s.method || s.paymentMethod || null;
  s.paymentMethod = s.paymentMethod || s.method || null;
  if (type !== 'cash_return') { s.accountId = null; s.method = null; s.paymentMethod = null; }
  s.note = String(s.note || s.notes || s.description || '').trim();
  s.notes = s.note;
  s.category = String(s.category || '').trim() ||
    (type === 'cash_return' ? 'رد نقدي من عهدة'
      : type === 'deduction' ? 'خصم من مستحق' : 'مصروفات من عهدة');
  s.projectId = type === 'cash_return' ? null : (s.projectId || null);
  s.budgetItemId = type === 'expense' ? (s.budgetItemId || null) : null;
  s.billingId = type === 'deduction' ? (s.billingId || null) : null;
  s.legacySettlement = !!(s.legacySettlement || s.legacy || type === 'legacy' ||
    (existing && (existing.legacySettlement || existing.legacy)));
  s.legacy = s.legacySettlement;
  return s;
}
function syncAdvanceSettled(adv) {
  adv.settlements = Array.isArray(adv.settlements) ? adv.settlements : [];
  const total = Math.min(piastresOf(adv.amount), piastresOf(settlementsTotal(adv.settlements)));
  adv.settled = total / 100;
  const dates = adv.settlements.map(s => String(s.date || '')).filter(Boolean).sort();
  adv.settledDate = dates.length ? dates[dates.length - 1] : '';
  return adv;
}
/* إصلاح baseline مدفوع المستخلصات (26.0.4): paid القديم هو إجمالي
 * المدفوع قبل التطبيع، فلا يُصفّر ولا يُتجاهل قبل Logic.normalize.
 * نستدعي إصلاح المنطق المشترك إن وجد، وfallback محلي محافظ: لا
 * يقلل إجمالي مدفوع معقول أبدًا — يرفع baseline لو paid أكبر من
 * المشتق، ويقصّه عند الصافي لو baseline+سندات عدّى الصافي. */
function repairBillingPaidBaselines(state) {
  const warnings = [];
  if (!state || typeof state !== 'object' || !Array.isArray(state.billings))
    return { warnings, changed: false };
  const before = JSON.stringify(state.billings);
  if (typeof Logic.repairBillingPaidBaselines === 'function') {
    try {
      const r = Logic.repairBillingPaidBaselines(state);
      if (Array.isArray(r)) warnings.push(...r.map(String));
      else if (r && Array.isArray(r.warnings))
        warnings.push(...r.warnings.map(w =>
          String((w && (w.message || w.warning)) || w)));
      else if (r && typeof r === 'object' && r.warning)
        warnings.push(String(r.warning));
    } catch (e) {
      warnings.push('إصلاح مدفوع المستخلصات ما كملش (' +
        String(e && e.message || e) + ') — الأرقام فضلت زي ما هي');
    }
    for (const b of state.billings || []) {
      if (b && typeof b === 'object' && b.legacyPaidBaseline != null)
        b.paidBaseline = b.legacyPaidBaseline;
    }
    return { warnings, changed: JSON.stringify(state.billings) !== before };
  }
  for (const billing of state.billings) {
    if (!billing || typeof billing !== 'object') continue;
    const paidP = piastresOf(billing.paid);
    const netP = Math.max(0, piastresOf(
      Logic.billingNetOf ? Logic.billingNetOf(billing)
        : billing.net != null ? billing.net : billing.gross));
    let linkedP = piastresOf(billingAllocationsTotal(state, billing.id));
    for (const adv of state.advances || [])
      for (const st of (adv && adv.settlements) || [])
        if (st && st.type === 'deduction' && !st.legacySettlement &&
            st.billingId === billing.id) linkedP += piastresOf(st.amount);
    const hasBaseline = billing.legacyPaidBaseline != null ||
      billing.paidBaseline != null || billing.legacyPaid != null;
    let baselineP = piastresOf(billingBaselineOf(billing));
    if (!hasBaseline && paidP > 0) {
      baselineP = typeof Logic.billingLegacyBaseline === 'function'
        ? piastresOf(Logic.billingLegacyBaseline(state, billing))
        : Math.max(0, paidP - linkedP);
    } else if (paidP > baselineP + linkedP) {
      baselineP = paidP - linkedP;
      warnings.push('مستخلص «' + (billing.number || billing.id) +
        '»: المدفوع السابق اتظبط عشان إجمالي المدفوع يفضل ' +
        Logic.fmt(paidP / 100) + ' جنيه زي ما كان مسجل');
    } else if (netP > 0 && baselineP + linkedP > netP && baselineP > 0) {
      baselineP = Math.max(0, netP - linkedP);
      warnings.push('مستخلص «' + (billing.number || billing.id) +
        '»: المدفوع السابق كان هيعدّي صافي المستخلص مع سندات الدفع، ' +
        'فاتظبط عشان الإجمالي ما يعدّيش الصافي ولا يتحسب مرتين');
    }
    billing.legacyPaidBaseline = baselineP / 100;
    billing.paidBaseline = baselineP / 100;
  }
  return { warnings, changed: JSON.stringify(state.billings) !== before };
}
/* ترحيل v25 -> v26 على حالة كاملة (قاعدة/متصفح/نسخة مستوردة).
 * لا ينشئ سندات ولا يخصم نقدية رجعيًا: القديم legacy/cashPosted=false،
 * وتسويته القديمة تتحول لصف expense/legacy بنفس المبلغ والتاريخ. */
function migrateStateV26(state) {
  if (!state || typeof state !== 'object')
    return { changed: false, state, warnings: [] };
  let changed = false;
  /* إصلاح baseline قبل أي تطبيع يمس paid، وتحذيراته تطلع للنتيجة */
  const repair = repairBillingPaidBaselines(state);
  const warnings = repair.warnings || [];
  if (repair.changed) changed = true;
  const mark = (before, after) => {
    if (JSON.stringify(before) !== JSON.stringify(after)) changed = true;
  };
  for (const adv of state.advances || []) {
    if (!adv || typeof adv !== 'object') continue;
    const before = cloneJson(adv);
    const hadCashFields = adv.legacyAdvance !== undefined || adv.cashPosted !== undefined;
    if (!hadCashFields) {
      const looksNew = !!(adv.accountId && (adv.method || adv.paymentMethod));
      adv.legacyAdvance = !looksNew;
      adv.cashPosted = looksNew;
    } else if (adv.legacyAdvance === true) adv.cashPosted = false;
    else if (adv.cashPosted === true) adv.legacyAdvance = false;
    else { adv.legacyAdvance = !!adv.legacyAdvance; adv.cashPosted = !!adv.cashPosted; }
    if (adv.method && !adv.paymentMethod) adv.paymentMethod = adv.method;
    if (adv.paymentMethod && !adv.method) adv.method = adv.paymentMethod;
    if (!Array.isArray(adv.settlements)) {
      const settled = typeof Logic.settledValue === 'function'
        ? Logic.settledValue(adv)
        : (adv.settled === true ? moneyOf(adv.amount) : moneyOf(adv.settled));
      adv.settlements = settled > 0 ? [{
        id: 'legacy-' + String(adv.id || 'advance'),
        type: 'expense', kind: 'expense', legacy: true, legacySettlement: true,
        amount: settled,
        date: String(adv.settledDate || adv.date || '').slice(0, 10),
        accountId: null, method: null, paymentMethod: null,
        note: 'تسوية قديمة مرحّلة من v25'
      }] : [];
    } else {
      adv.settlements = adv.settlements.map(s => normalizeSettlement(s, s));
    }
    syncAdvanceSettled(adv);
    mark(before, adv);
  }
  for (const billing of state.billings || []) {
    if (!billing || typeof billing !== 'object') continue;
    const before = cloneJson(billing);
    if (billing.legacyPaidBaseline == null && billing.paidBaseline == null &&
        billing.legacyPaid == null) {
      const oldPaid = Number(billing.paid);
      /* نموذج Logic v26: paid القديم المجمّد هو baseline، ومدفوع
       * المستخلص بعده baseline + تخصيصات السندات + خصومات سلف. */
      billing.legacyPaidBaseline = typeof Logic.billingLegacyBaseline === 'function'
        ? Logic.billingLegacyBaseline(state, billing)
        : moneyOf(Number.isFinite(oldPaid) && oldPaid > 0 ? oldPaid : 0);
    }
    const baseline = billingBaselineOf(billing);
    billing.legacyPaidBaseline = baseline;
    billing.paidBaseline = baseline;
    billing.paid = billingPaidTotal(state, billing);
    mark(before, billing);
  }
  for (const check of state.checks || []) {
    if (!check || typeof check !== 'object') continue;
    const before = cloneJson(check);
    if (check.billingId === undefined) check.billingId = null;
    mark(before, check);
  }
  if (typeof Logic.normalizeStateV26 === 'function') {
    const beforeAll = cloneJson({ advances: state.advances, billings: state.billings,
      checks: state.checks });
    try { Logic.normalizeStateV26(state); } catch (e) { /* fallback المحلي فوق */ }
    for (const adv of state.advances || []) {
      if (adv.paymentMethod && !adv.method) adv.method = adv.paymentMethod;
      for (const st of adv.settlements || []) {
        st.kind = st.type;
        st.legacy = !!st.legacySettlement;
        st.note = st.notes || st.note || '';
        if (!st.method && st.paymentMethod) st.method = st.paymentMethod;
      }
    }
    for (const billing of state.billings || [])
      billing.paidBaseline = billing.legacyPaidBaseline;
    mark(beforeAll, { advances: state.advances, billings: state.billings,
      checks: state.checks });
  }
  for (const att of state.attachments || []) {
    if (!att || typeof att !== 'object') continue;
    const before = cloneJson(att);
    const table = ATTACHMENT_ENTITY_TABLE[att.entityType];
    const exists = !!(table && byIdLocal(state[table], att.entityId));
    if (exists) delete att.orphaned;
    else att.orphaned = true;
    mark(before, att);
  }
  if (state.settings && typeof state.settings === 'object' &&
      state.settings.dataSchemaVersion !== V26_SCHEMA_VERSION) {
    /* لا نعتبر مجرد وسم الإصدار سببًا لنسخة أمان لو البيانات نفسها
     * مرحّلة أصلًا؛ الوسم يُحفظ مع أي تحويل فعلي أو أول حفظ لاحق. */
    state.settings.dataSchemaVersion = V26_SCHEMA_VERSION;
  }
  return { changed, state, warnings };
}
function attachmentEntityExists(state, att) {
  const table = att && ATTACHMENT_ENTITY_TABLE[att.entityType];
  return !!(table && byIdLocal(state[table], att.entityId));
}
function sanitizeSettingsForUser(settings, user) {
  const s = Object.assign({}, settings || {});
  s.autoBackupEncrypted = Logic.backupScheduleOf(s.backupSchedule || {}).encrypt && !!sessionBackupPassword;
  /* م6: حالة تشفير المجدولة من طبقة البيانات — boolean فقط،
   * بلا مجلد/مسار/موعد/خطأ، وتصل للمحدود كما هي. */
  s.scheduledBackupEncrypted = Logic.scheduledBackupEncrypted(s);
  s.autoBackupWarning = PLAIN_BACKUP_WARNING;
  if (!user) {
    s.scheduledBackupEncrypted = false;
    /* شاشة الدخول تحتاج أسماء المستخدمين فقط، لا صلاحياتهم ولا النسخ. */
    s.users = (s.users || []).map(u => ({ id: u.id, name: u.name,
      username: u.username || u.name, active: u.active !== false }));
    s.currentUser = null;
    s.backupSchedule = { mode: 'off', folder: '', keep: 0 };
    s.backupSetupState = '';
    s.lastBackupAt = ''; s.lastScheduledBackupAt = '';
    s.lastScheduledBackupPath = ''; s.lastScheduledBackupError = '';
    s.lastExternalBackupAt = ''; s.lastExternalBackupEncrypted = false;
    s.lastScheduledBackupEncrypted = null; s.lastIntegrityCheck = null;
    s.fxRates = {}; s.fxRatesUpdatedAt = {};
    s.lastMigrationError = '';
    s.actorName = '';
    return s;
  }
  if (user.role === 'admin') return s;
  const canSettings = userCanLocal(user, 'settings', 'view');
  if (!canSettings) {
    s.users = (s.users || []).filter(u => u.id === user.id);
    s.backupSchedule = { mode: 'off', folder: '', keep: 0 };
    s.backupSetupState = '';
    s.lastBackupAt = ''; s.lastScheduledBackupAt = '';
    s.lastScheduledBackupPath = ''; s.lastScheduledBackupError = '';
    s.lastExternalBackupAt = ''; s.lastExternalBackupEncrypted = false;
    s.lastScheduledBackupEncrypted = null;
    s.lastMigrationError = '';
    s.hasWipePassword = false;
    s.actorName = user.name || '';
  }
  if (!userCanLocal(user, 'accountant', 'view') &&
      !userCanLocal(user, 'reports', 'view') && !canSettings) {
    s.taxRates = { vat: 14, schedule: 8, withholding: 1 };
    s.fxRates = {}; s.fxRatesUpdatedAt = {};
  }
  /* حالة الفحص العامة (وقت/سليم/ملحوظات) بلا أي تفاصيل محاسبية */
  s.lastIntegrityCheck = s.lastIntegrityCheck
    ? Logic.integrityStatusForUser(s.lastIntegrityCheck, false) : null;
  return s;
}
function filterStateForCurrentUser(rawState, opts) {
  opts = opts || {};
  const user = currentUser();
  /* rawState القادمة من getStateInternal نسخة عميقة أصلًا من الكاش،
   * فالفلترة منها آمنة بلا نسخ ثانٍ؛ غيرها يُنسخ هنا احتياطًا. */
  const raw = opts.alreadyCloned ? rawState : cloneJson(rawState);
  raw.settings = sanitizeSettingsForUser(raw.settings, user);
  if (user && user.role === 'admin') return raw;
  if (!user) {
    for (const key of Object.keys(TABLES)) raw[key] = [];
    raw.journal = [];
    return raw;
  }
  /* لو المنطق المشترك وفّر فلترًا رسميًا نستخدمه، ثم نطبق حدودًا
   * صلبة لا يجوز تجاوزها: مستخدمون/تدقيق/نسخ/صاحب الشركة. */
  if (typeof Logic.filterStateForUser === 'function') {
    try {
      const filtered = Logic.filterStateForUser(cloneJson(rawState), cloneJson(user));
      if (filtered && typeof filtered === 'object') {
        filtered.settings = sanitizeSettingsForUser(
          Object.assign({}, rawState.settings, filtered.settings || {}), user);
        if (!userCanLocal(user, 'accountant', 'view')) {
          filtered.auditLog = [];
          filtered.journal = [];
          filtered.openingEntries = [];
          filtered.manualEntries = [];
          filtered.chartAccounts = [];
        }
        if (!userCanLocal(user, 'owner', 'view'))
          filtered.transactions = (filtered.transactions || [])
            .filter(t => t.kind !== 'owner_in' && t.kind !== 'owner_out');
        filtered.attachments = (filtered.attachments || []).filter(a =>
          userCanLocal(user,
            Logic.attachmentSection(a.entityType,
              a.entityType === 'party'
                ? (byIdLocal(rawState.parties, a.entityId) || {}).kind : undefined),
            'view'));
        return filtered;
      }
    } catch (e) { /* fallback محلي تحت */ }
  }
  const can = (section) => userCanLocal(user, section, 'view');
  const out = raw;
  const relevantRef = can('vouchers') || can('movements') || can('billings') ||
    can('checks') || can('advances') || can('labor') || can('guarantees') ||
    can('recurring') || can('warehouse') || can('purchasing') || can('dues');
  out.accounts = can('accounts') ? raw.accounts
    : relevantRef || can('treasury')
      ? (raw.accounts || []).map(a => ({ id: a.id, name: a.name, type: a.type,
          bankName: a.bankName || '', currency: a.currency || 'EGP',
          active: a.active !== false, openingBalance: 0, responsible: '' }))
      : [];
  out.parties = (raw.parties || []).filter(p =>
    can(partySectionOf(p.kind)) || relevantRef || can('projects'))
    .map(p => can(partySectionOf(p.kind)) ? p
      : { id: p.id, name: p.name, kind: p.kind, code: p.code || '',
          archived: !!p.archived, openingBalance: 0, creditDays: 0 });
  out.projects = can('projects') ? raw.projects
    : relevantRef
      ? (raw.projects || []).map(p => ({ id: p.id, name: p.name,
          clientId: p.clientId || null, status: p.status || '',
          archived: !!p.archived, contractValue: 0, retentionPct: 0 }))
      : [];
  out.transactions = (can('vouchers') || can('movements') || can('owner') || can('treasury'))
    ? (raw.transactions || []).filter(t =>
        (t.kind === 'owner_in' || t.kind === 'owner_out')
          ? can('owner')
          : (can('vouchers') || can('movements') || can('treasury')))
    : [];
  const tableSection = {
    billings: 'billings', checks: 'checks', advances: 'advances',
    guarantees: 'guarantees', retentionReleases: 'guarantees',
    recurring: 'recurring', labor: 'labor', cashCounts: 'treasury',
    budgets: 'projects', boqItems: 'projects', changeOrders: 'projects',
    materials: 'warehouse', stockMoves: 'warehouse',
    purchaseRequests: 'purchasing', quotations: 'purchasing',
    purchaseOrders: 'purchasing', goodsReceipts: 'purchasing',
    openingEntries: 'accountant', chartAccounts: 'accountant',
    manualEntries: 'accountant', auditLog: 'accountant'
  };
  for (const [table, section] of Object.entries(tableSection))
    if (!can(section)) out[table] = [];
  out.journal = can('accountant') ? raw.journal : [];
  out.attachments = (raw.attachments || []).filter(a => {
    const party = a.entityType === 'party' ? byIdLocal(rawState.parties, a.entityId) : null;
    const section = typeof Logic.attachmentSection === 'function'
      ? Logic.attachmentSection(a.entityType, party && party.kind) : 'reports';
    return can(section);
  });
  return out;
}
function validateVoucherRefs(tx, state, existing, opts) {
  opts = opts || {};
  if (typeof Logic.validateVoucher === 'function') {
    /* تعديل المصدر نفسه (استرداد احتجاز) يحدّث سنده المرحّل؛
     * نتحقق من السند الجديد من غير نسخته القديمة حتى لا يمنعه
     * حارس «لا تعديل مباشر»، وفترة التاريخين مفحوصة في الحفظ. */
    const validationState = opts.internalSource && existing
      ? Object.assign({}, state, {
          transactions: (state.transactions || []).filter(t => t.id !== existing.id)
        }) : state;
    const err = Logic.validateVoucher(tx, validationState,
      { existingTxId: opts.internalSource && existing ? null : existing && existing.id });
    if (err) return err;
  }
  const existingAccountIds = new Set(((existing && existing.lines) || []).map(l => l.accountId));
  for (const line of tx.lines || []) {
    const err = refError(state, 'accounts', line.accountId, 'الحساب',
      { required: true, existingId: existingAccountIds.has(line.accountId) ? line.accountId : null });
    if (err) return err;
    if (line.method) {
      const merr = methodErrorForAccount(state, line.accountId, line.method);
      /* سندات قديمة بطرق حرة لا تُحبس عند تعديل غير مرتبط؛ الجديد صارم. */
      if (merr && !existing) return merr;
    }
  }
  const existingAllocKeys = new Set(((existing && existing.allocations) || [])
    .map(a => [a.partyId || '', a.projectId || '', a.billingId || ''].join('|')));
  const billingTotals = {};
  for (const a of tx.allocations || []) {
    const key = [a.partyId || '', a.projectId || '', a.billingId || ''].join('|');
    const grandfather = existingAllocKeys.has(key);
    if (tx.kind === 'owner_in' || tx.kind === 'owner_out') {
      if (a.partyId || a.projectId || a.billingId)
        return 'فلوس صاحب الشركة ما تتربطش بجهة أو مشروع أو مستخلص عشان ما تتحسبش مرتين في كشوفهم';
      continue;
    }
    let err = refError(state, 'parties', a.partyId, 'الجهة',
      { existingId: grandfather ? a.partyId : null });
    if (err) return err;
    err = refError(state, 'projects', a.projectId, 'المشروع',
      { existingId: grandfather ? a.projectId : null });
    if (err) return err;
    if (a.billingId) {
      err = refError(state, 'billings', a.billingId, 'المستخلص / الفاتورة',
        { existingId: grandfather ? a.billingId : null });
      if (err) return err;
      const billing = byIdLocal(state.billings, a.billingId);
      if (billing.partyId && a.partyId && billing.partyId !== a.partyId)
        return 'المستخلص المربوط بتاع جهة تانية — اختار نفس الجهة عشان كشفها يتصفّى صح';
      if (billing.projectId && a.projectId && billing.projectId !== a.projectId)
        return 'المستخلص المربوط بتاع مشروع تاني — اختار نفس المشروع عشان أرقامه ما تتلخبطش';
      if (billing.kind === 'client_cert' && tx.kind !== 'receipt')
        return 'مستخلص العميل بيتحصّل بسند قبض، مش سند صرف';
      if (billing.kind !== 'client_cert' && tx.kind !== 'payment')
        return 'فاتورة / مستخلص المورد أو المقاول بيتدفع بسند صرف، مش سند قبض';
      if (billing.status === 'rejected')
        return 'المستخلص ده مرفوض — ما ينفعش يتربط بسند قبض أو صرف';
      billingTotals[a.billingId] = (billingTotals[a.billingId] || 0) + piastresOf(a.amount);
    }
  }
  for (const [billingId, amountP] of Object.entries(billingTotals)) {
    const billing = byIdLocal(state.billings, billingId);
    const netP = piastresOf(Logic.billingNetOf ? Logic.billingNetOf(billing) : billing.net || billing.gross);
    const otherP = piastresOf(billingPaidTotal(state, billing, existing && existing.id));
    const oldThisP = ((existing && existing.allocations) || [])
      .filter(a => a.billingId === billingId)
      .reduce((s, a) => s + piastresOf(a.amount), 0);
    if (otherP + amountP > netP && amountP > oldThisP)
      return 'المبلغ المربوط بالمستخلص «' + (billing.number || '') +
        '» هيعدّي صافي المستخلص بعد المدفوع القديم والسندات السابقة — راجع المتبقي قبل الحفظ';
  }
  return null;
}
function validateBillingRefs(item, state, existing) {
  let err = refError(state, 'parties', item.partyId, 'الجهة',
    { required: true, existingId: existing && existing.partyId === item.partyId ? item.partyId : null });
  if (err) return err;
  err = refError(state, 'projects', item.projectId, 'المشروع',
    { existingId: existing && existing.projectId === item.projectId ? item.projectId : null });
  if (err) return err;
  const party = byIdLocal(state.parties, item.partyId);
  const expectedKind = { client_cert: 'client', supplier_invoice: 'supplier',
    contractor_cert: 'contractor' }[item.kind];
  if (party && expectedKind && party.kind && party.kind !== 'other' &&
      party.kind !== expectedKind && !(existing && existing.partyId === item.partyId))
    return 'الجهة المختارة نوعها مش مناسب لنوع المستخلص / الفاتورة — اختار الجهة الصح';
  if (item.dueDate && !Logic.isDateStr(String(item.dueDate).slice(0, 10)))
    return 'تاريخ الاستحقاق مش صحيح';
  const paidP = piastresOf(billingPaidTotal(state,
    Object.assign({}, item, { id: existing ? existing.id : item.id,
      legacyPaidBaseline: existing ? billingBaselineOf(existing) : 0 })));
  if (existing && paidP > piastresOf(item.net) &&
      piastresOf(item.net) < piastresOf(existing.net != null ? existing.net : existing.gross))
    return 'صافي المستخلص الجديد أقل من اللي اتدفع فعلًا (مدفوع قديم + سندات) — إلغِ سند الدفع الأول أو راجع الصافي';
  return null;
}
function validateCheckItem(item, state, existing) {
  if (!['in', 'out'].includes(item.direction)) return 'اتجاه الشيك مش معروف';
  if (!(Number(item.amount) > 0) || !Number.isFinite(Number(item.amount)))
    return 'مبلغ الشيك لازم يكون أكبر من صفر';
  if (!Logic.isDateStr(String(item.issueDate || item.date || '').slice(0, 10)))
    return 'اكتب تاريخ إصدار صحيح للشيك';
  if (item.dueDate && !Logic.isDateStr(String(item.dueDate).slice(0, 10)))
    return 'تاريخ استحقاق الشيك مش صحيح';
  let err = refError(state, 'parties', item.partyId, 'الجهة',
    { existingId: existing && existing.partyId === item.partyId ? item.partyId : null });
  if (err) return err;
  err = refError(state, 'projects', item.projectId, 'المشروع',
    { existingId: existing && existing.projectId === item.projectId ? item.projectId : null });
  if (err) return err;
  err = refError(state, 'accounts', item.accountId, 'حساب الشيك',
    { existingId: existing && existing.accountId === item.accountId ? item.accountId : null });
  if (err) return err;
  const allowedStatus = ['pending', 'under_collection', 'cleared', 'bounced',
    'cancelled', 'paid', 'cashed'];
  if (item.status && !allowedStatus.includes(item.status))
    return 'حالة الشيك مش معروفة';
  const posted = typeof Logic.isPosted === 'function' && existing
    ? Logic.isPosted(state, 'check', existing.id) : false;
  if (item.status === 'cleared' && !posted)
    return 'تحصيل / صرف الشيك بيتم بزر «ترحيل» عشان الفلوس تتحرك فعلًا في الخزينة / البنك';
  if (posted && item.status && item.status !== 'cleared')
    return 'الشيك ده اترحّل خلاص — إلغِ سند الترحيل الأول لو عايز ترجّع حالته';
  if (item.billingId) {
    err = refError(state, 'billings', item.billingId, 'المستخلص / الفاتورة',
      { existingId: existing && existing.billingId === item.billingId ? item.billingId : null });
    if (err) return err;
    const billing = byIdLocal(state.billings, item.billingId);
    if (billing.partyId && item.partyId && billing.partyId !== item.partyId)
      return 'الشيك مربوط بمستخلص بتاع جهة تانية — اختار نفس الجهة';
    if (billing.projectId && item.projectId && billing.projectId !== item.projectId)
      return 'الشيك مربوط بمستخلص بتاع مشروع تاني — اختار نفس المشروع';
    if ((item.direction === 'in') !== (billing.kind === 'client_cert'))
      return 'اتجاه الشيك مش مناسب لنوع المستخلص المربوط بيه';
    if (!['cancelled', 'bounced'].includes(item.status || 'pending')) {
      const netP = piastresOf(Logic.billingNetOf ? Logic.billingNetOf(billing) : billing.net || billing.gross);
      const committedP = piastresOf(billingPaidTotal(state, billing)) +
        piastresOf(openChecksCommitted(state, billing.id, existing && existing.id));
      const oldAmountP = existing && existing.billingId === item.billingId
        ? piastresOf(existing.amount) : 0;
      if (committedP + piastresOf(item.amount) > netP &&
          piastresOf(item.amount) > oldAmountP)
        return 'الشيك مربوط بمستخلص ومبلغه هيعدّي المتبقي بعد المدفوع والشيكات المفتوحة — راجع المتبقي عشان الالتزام ما يتكررش';
    }
  }
  if (typeof Logic.validateCheck === 'function') {
    const logicErr = Logic.validateCheck(state, item, { existing });
    if (logicErr) return logicErr;
  }
  return null;
}
function prepareAdvanceItem(rawItem, state, existing, data) {
  const item = Object.assign({}, existing || {}, rawItem || {});
  const isNew = !existing;
  if (existing) {
    item.id = existing.id;
    item.voucherNo = existing.voucherNo;
    item.legacyAdvance = !!existing.legacyAdvance;
    item.cashPosted = !!existing.cashPosted;
  } else {
    item.legacyAdvance = false;
    item.cashPosted = true;
    if (!item.id) item.id = crypto.randomUUID();
  }
  item.amount = moneyOf(item.amount);
  if (!(item.amount > 0)) return { error: 'مبلغ السلفة لازم يكون أكبر من صفر' };
  item.date = String(item.date || '').slice(0, 10);
  if (!Logic.isDateStr(item.date)) return { error: 'اكتب تاريخ صحيح للسلفة / العهدة' };
  if (item.dueDate && !Logic.isDateStr(String(item.dueDate).slice(0, 10)))
    return { error: 'تاريخ استحقاق التسوية مش صحيح' };
  let err = refError(state, 'parties', item.partyId, 'الشخص اللي أخد السلفة',
    { required: !(existing && !existing.partyId),
      existingId: existing && existing.partyId === item.partyId ? item.partyId : null });
  if (err) return { error: err };
  err = refError(state, 'projects', item.projectId, 'مشروع السلفة',
    { required: isNew || !!(existing && existing.projectId),
      existingId: existing && existing.projectId === item.projectId ? item.projectId : null });
  if (err) return { error: err };
  if (isNew || item.cashPosted) {
    err = refError(state, 'accounts', item.accountId, 'حساب صرف السلفة',
      { required: true,
        existingId: existing && existing.accountId === item.accountId ? item.accountId : null });
    if (err) return { error: err };
    const method = item.method || item.paymentMethod;
    err = methodErrorForAccount(state, item.accountId, method, 'طريقة صرف السلفة');
    if (err && (isNew || method !== (existing.method || existing.paymentMethod) ||
        item.accountId !== existing.accountId)) return { error: err };
    item.method = String(method || '').trim();
    item.paymentMethod = item.method;
  } else {
    /* سلفة قديمة: لا حساب ولا خصم رجعي، حتى لو الواجهة بعتت حسابًا. */
    if (!existing.accountId) item.accountId = null;
    item.method = existing.method || existing.paymentMethod || null;
    item.paymentMethod = item.method;
  }
  const existingSettlements = existing && Array.isArray(existing.settlements)
    ? existing.settlements : [];
  let settlements;
  const supplied = rawItem && Array.isArray(rawItem.settlements) ? rawItem.settlements
    : data && Array.isArray(data.settlements) ? data.settlements : null;
  const single = (rawItem && rawItem.settlement) || (data && data.settlement) || null;
  if (supplied) settlements = supplied.slice();
  else if (single) settlements = existingSettlements.concat([single]);
  else if (rawItem && rawItem.settled !== undefined) {
    const target = rawItem.settled === true ? item.amount : moneyOf(rawItem.settled);
    if (!Number.isFinite(Number(rawItem.settled)) && rawItem.settled !== true)
      return { error: 'المبلغ المُسوّى مش صحيح' };
    if (target < 0 || piastresOf(target) > piastresOf(item.amount))
      return { error: 'المبلغ المُسوّى أكبر من مبلغ السلفة نفسها' };
    const current = settlementsTotal(existingSettlements);
    settlements = existingSettlements.map(s => Object.assign({}, s));
    if (piastresOf(target) > piastresOf(current)) {
      settlements.push({ type: 'expense', amount: moneyOf(target - current),
        date: String(rawItem.settledDate || Logic.localDate()).slice(0, 10),
        note: 'تسوية مسجلة من شاشة السلف / العهد' });
    } else if (piastresOf(target) < piastresOf(current)) {
      let excess = piastresOf(current) - piastresOf(target);
      for (let i = settlements.length - 1; i >= 0 && excess > 0; i--) {
        const amtP = piastresOf(settlements[i].amount);
        if (amtP <= excess) { excess -= amtP; settlements.splice(i, 1); }
        else { settlements[i].amount = (amtP - excess) / 100; excess = 0; }
      }
    }
  } else settlements = existingSettlements.slice();
  const seenIds = new Set();
  const normalized = [];
  for (const rawSettlement of settlements) {
    if (!rawSettlement || typeof rawSettlement !== 'object')
      return { error: 'في تسوية سلفة بياناتها مش صحيحة' };
    const old = rawSettlement.id
      ? existingSettlements.find(s => s.id === rawSettlement.id) : null;
    if (rawSettlement.txId && !(old && old.txId === rawSettlement.txId))
      return { error: 'تسوية السلفة ما تتربطش بسند قبض / صرف جاهز عشان الفلوس ما تتحسبش مرتين — سجّل التسوية من السلفة نفسها' };
    const s = normalizeSettlement(rawSettlement, old);
    if (!s.id) s.id = crypto.randomUUID();
    if (seenIds.has(s.id)) return { error: 'في تسوية سلفة مكررة بنفس الرقم — راجع التسويات' };
    seenIds.add(s.id);
    if (!['expense', 'deduction', 'cash_return'].includes(s.type) &&
        !(old && old.legacy && s.type === 'legacy'))
      return { error: 'نوع تسوية السلفة مش معروف — اختار مصروف أو خصم أو رجوع نقدي' };
    if (s.legacy && !old)
      return { error: 'التسوية القديمة المرحّلة ما تتزودش يدويًا — اختار نوع تسوية حقيقي' };
    if (!(s.amount > 0)) return { error: 'مبلغ تسوية السلفة لازم يكون أكبر من صفر' };
    if (!Logic.isDateStr(s.date)) return { error: 'اكتب تاريخ صحيح لتسوية السلفة' };
    const changedSettlement = !old || JSON.stringify(normalizeSettlement(old, old)) !==
      JSON.stringify(s);
    if (changedSettlement) {
      const perr = periodError(s.date, 'تسجيل / تعديل تسوية سلفة') ||
        (old ? periodError(old.date, 'تعديل تسوية سلفة') : null);
      if (perr) return { error: perr };
    }
    if (s.type === 'cash_return') {
      err = refError(state, 'accounts', s.accountId, 'حساب رجوع النقدية',
        { required: true, existingId: old && old.accountId === s.accountId ? s.accountId : null });
      if (err) return { error: err };
      if (!s.method && typeof Logic.defaultMethodForPlace === 'function') {
        const acc = byIdLocal(state.accounts, s.accountId);
        s.method = Logic.defaultMethodForPlace(Logic.accountPlace(acc), '');
        s.paymentMethod = s.method;
      }
      err = methodErrorForAccount(state, s.accountId, s.method, 'طريقة رجوع النقدية');
      if (err && changedSettlement) return { error: err };
      s.paymentMethod = s.method;
    } else {
      if (!s.projectId) s.projectId = item.projectId || null;
      err = refError(state, 'projects', s.projectId, 'مشروع تسوية السلفة',
        { existingId: old && old.projectId === s.projectId ? s.projectId : null });
      if (err) return { error: err };
      if (s.budgetItemId) {
        const budget = byIdLocal(state.budgets, s.budgetItemId);
        if (!budget) return { error: 'بند الخطة المربوط بتسوية السلفة مش موجود' };
        if (budget.projectId && s.projectId && budget.projectId !== s.projectId)
          return { error: 'بند الخطة المربوط بتسوية السلفة بتاع مشروع تاني' };
      }
      if (s.billingId) {
        err = refError(state, 'billings', s.billingId, 'مستخلص خصم السلفة',
          { existingId: old && old.billingId === s.billingId ? s.billingId : null });
        if (err) return { error: err };
        const billing = byIdLocal(state.billings, s.billingId);
        if (billing.partyId && item.partyId && billing.partyId !== item.partyId)
          return { error: 'خصم السلفة مربوط بمستخلص بتاع جهة تانية — اختار مستخلص نفس الشخص' };
        if (billing.projectId && s.projectId && billing.projectId !== s.projectId)
          return { error: 'خصم السلفة مربوط بمستخلص بتاع مشروع تاني' };
        const netP = piastresOf(Logic.billingNetOf ? Logic.billingNetOf(billing) : billing.net || billing.gross);
        let paidP = piastresOf(billingPaidTotal(state, billing));
        if (old && old.billingId === s.billingId && !old.legacySettlement)
          paidP -= piastresOf(old.amount);
        if (paidP + piastresOf(s.amount) > netP &&
            (!old || piastresOf(s.amount) > piastresOf(old.amount)))
          return { error: 'خصم السلفة هيعدّي متبقي المستخلص المربوط — راجع المتبقي عشان المدفوع ما يتكررش' };
      }
    }
    normalized.push(s);
  }
  for (const old of existingSettlements) {
    if (!normalized.some(s => s.id === old.id)) {
      const perr = periodError(old.date, 'حذف تسوية سلفة');
      if (perr) return { error: perr };
    }
  }
  if (piastresOf(settlementsTotal(normalized)) > piastresOf(item.amount))
    return { error: 'مجموع تسويات السلفة أكبر من مبلغ السلفة نفسها' };
  item.settlements = normalized;
  syncAdvanceSettled(item);
  item.purpose = String(item.purpose || '').trim();
  if (typeof Logic.validateAdvance === 'function') {
    try {
      const checked = Logic.validateAdvance(state, cloneJson(item), existing || null);
      if (typeof checked === 'string' && checked) return { error: checked };
      if (checked && checked.error) return { error: checked.error };
      if (checked && checked.item) {
        const protectedFields = { id: item.id, voucherNo: item.voucherNo,
          legacyAdvance: item.legacyAdvance, cashPosted: item.cashPosted,
          settlements: item.settlements, settled: item.settled,
          settledDate: item.settledDate };
        Object.assign(item, checked.item, protectedFields);
      }
    } catch (e) { /* التحقق المحلي فوق هو الأساس */ }
  }
  return { item };
}
let pendingAttachmentFiles = [];
function safeAttachmentPath(storedName) {
  const base = path.basename(String(storedName || ''));
  if (!base || base === '.' || base === '..') return null;
  const dir = attachmentsDir();
  const file = path.resolve(dir, base);
  return path.dirname(file) === path.resolve(dir) ? file : null;
}
function cleanupAttachmentsFor(entityType, entityId) {
  const rows = readTable('attachments')
    .filter(a => a.entityType === entityType && a.entityId === entityId);
  for (const att of rows) {
    const file = att.storedName ? safeAttachmentPath(att.storedName) : null;
    if (file) pendingAttachmentFiles.push(file);
    deleteRaw('attachments', 'id = ?', [att.id], att.id);
  }
  if (txDepth === 0) flushPendingAttachmentFiles();
  return rows.length;
}
function flushPendingAttachmentFiles() {
  const files = pendingAttachmentFiles;
  pendingAttachmentFiles = [];
  for (const file of files) {
    try { fs.unlinkSync(file); } catch (e) { /* الملف مش موجود أصلًا */ }
  }
}
function sanitizeImportedAttachments(state) {
  const warnings = [];
  const seen = new Set();
  const cleaned = [];
  for (const raw of state.attachments || []) {
    if (!raw || typeof raw !== 'object') { warnings.push('مرفق تالف اتشال من النسخة'); continue; }
    const att = Object.assign({}, raw);
    if (!attachmentEntityExists(state, att)) {
      warnings.push('مرفق يتيم «' + (att.name || att.id || '') + '» اتستبعد عشان سجله مش موجود في النسخة');
      continue;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(String(att.id || '')) ||
        String(att.id).includes('..') || seen.has(att.id)) {
      att.originalId = att.id || null;
      att.id = crypto.randomUUID();
      warnings.push('رقم مرفق غير آمن أو مكرر اتبدل برقم جديد قبل الاسترجاع');
    }
    seen.add(att.id);
    att.mime = String(att.mime || '').toLowerCase();
    const ext = Logic.ATTACHMENT_MIMES && Logic.ATTACHMENT_MIMES[att.mime];
    if (att.dataBase64) {
      const b64 = String(att.dataBase64).replace(/\s/g, '');
      const validB64 = /^[A-Za-z0-9+/]+={0,2}$/.test(b64) && b64.length % 4 === 0;
      const size = validB64 ? Buffer.from(b64, 'base64').length : 0;
      if (!ext || !validB64 || !size || size > Logic.ATTACHMENT_MAX_BYTES) {
        delete att.dataBase64;
        att.missing = true;
        att.storedName = null;
        warnings.push('ملف مرفق «' + (att.name || '') + '» غير صالح أو أكبر من الحد — اتحفظت بياناته بس من غير الملف');
      } else {
        att.dataBase64 = b64;
        att.size = size;
        att.storedName = att.id + '.' + ext;
        delete att.missing;
      }
    } else {
      att.missing = true;
      att.storedName = ext ? att.id + '.' + ext : null;
    }
    delete att.orphaned;
    cleaned.push(att);
  }
  state.attachments = cleaned;
  return warnings;
}
function syncSourceAfterCancel(tx) {
  const ref = tx && tx.sourceRef;
  if (!ref || !ref.type || !ref.id) return;
  const today = Logic.localDate();
  if (ref.type === 'check') {
    const check = readItemById('checks', ref.id);
    if (check) {
      check.status = check.direction === 'in' ? 'under_collection' : 'pending';
      check.postedTxId = null; check.postedAt = null;
      check.statusHistory = (check.statusHistory || [])
        .concat([{ status: check.status, date: today, note: 'إلغاء سند الترحيل' }]);
      saveItem('checks', check);
    }
  } else if (ref.type === 'labor') {
    const item = readItemById('labor', ref.id);
    if (item) {
      item.status = 'pending'; item.postedTxId = null; item.postedAt = null;
      saveItem('labor', item);
    }
  } else if (ref.type === 'recurring') {
    const item = readItemById('recurring', ref.id);
    if (item) {
      item.postedPeriods = (item.postedPeriods || [])
        .filter(p => p !== ref.periodKey);
      if (item.postedTxId === tx.id) { item.postedTxId = null; item.postedAt = null; }
      saveItem('recurring', item);
    }
  } else if (ref.type === 'retentionRelease') {
    deleteRaw('retention_releases', 'id = ?', [ref.id], ref.id);
  } else if (ref.type === 'advance' || ref.type === 'advanceSettlement' ||
             ref.type === 'advance_cash_return') {
    const adv = readItemById('advances', ref.id);
    if (adv) {
      if (ref.settlementId)
        adv.settlements = (adv.settlements || []).filter(s => s.id !== ref.settlementId);
      else if (ref.type !== 'advance')
        adv.settlements = (adv.settlements || []).filter(s => s.txId !== tx.id);
      if (ref.type === 'advance') { adv.cashPosted = false; adv.legacyAdvance = true; }
      syncAdvanceSettled(adv);
      saveItem('advances', adv);
    }
  }
}


/* ---------- قراءة الحالة كاملة للواجهة ---------- */
/* قراءة جدول: نسخة عميقة من الكاش (أو من SQLite أول مرة)، فأي
 * تعديل غير محفوظ على الراجع لا يلوث الكاش ولا القاعدة. */
function readTable(table) {
  const key = SQL_TABLE_TO_KEY[table];
  if (!key) return db.prepare(`SELECT data FROM ${table}`).all()
    .map(r => JSON.parse(r.data));
  return cloneDeep(loadCacheTable(key));
}
/* ترقية v10: الجهات القديمة بلا كود تأخذ كودها الثابت أول فتح،
 * وتتحفظ في القاعدة — من غير ما يضيع أو يتغير أي بيانات تانية. */
function ensurePartyCodesPersist() {
  const cached = loadCacheTable('parties');
  if (cached.every(party => party && party.code)) return;
  const parties = cloneDeep(cached);
  const changed = Logic.ensurePartyCodes(parties);
  for (const party of changed) saveItem('parties', party);
}
function getStateInternal(opts) {
  opts = opts || {};
  if (!opts.skipPartyCodes) ensurePartyCodesPersist();
  const state = { settings: settingsState() };
  for (const key of Object.keys(TABLES)) state[key] = cloneDeep(loadCacheTable(key));
  state.attachments = state.attachments.map(a => {
    const copy = Object.assign({}, a); delete copy.dataBase64; return copy;
  });
  state.journal = cloneDeep(loadCacheJournal());
  return state;
}
function migrateDbV26IfNeeded() {
  const plan = Logic.migrationPlan(
    Number(getSetting('dataSchemaVersion') || 25));
  if (!plan.ok) {
    /* مخطط أحدث: لا ترحيل للخلف ولا إعادة ختم برقم أقدم */
    setSetting('lastMigrationError', plan.error);
    return { ok: false, changed: false, error: plan.error };
  }
  /* 26.1.4: بيانات موسومة بمخطط 26 أصلًا (ومنها تجريبية أول
   * تثبيت) لا تدخل ترحيلًا ولا نسخة أمان غير مشفرة بلا لزوم.
   * الترحيل الحقيقي يبقى للمخطط الأقدم فقط، كما في المتصفح. */
  if (Number(getSetting('dataSchemaVersion') || 25) === V26_SCHEMA_VERSION) {
    setSetting('lastMigrationError', '');
    return { ok: true, changed: false, warnings: [] };
  }
  const raw = getStateInternal({ skipPartyCodes: true });
  const result = migrateStateV26(raw);
  if (!result.changed) {
    if (getSetting('dataSchemaVersion') !== String(V26_SCHEMA_VERSION))
      setSetting('dataSchemaVersion', String(V26_SCHEMA_VERSION));
    setSetting('lastMigrationError', '');
    return { ok: true, changed: false, warnings: result.warnings || [] };
  }
  const bak = autoBackup('pre-v26-migration', { skipPartyCodes: true });
  if (!bak.ok) {
    setSetting('lastMigrationError', bak.error);
    return { ok: false, changed: false, error: bak.error };
  }
  transaction(() => {
    for (const item of raw.advances || []) saveItem('advances', item);
    for (const item of raw.billings || []) saveItem('billings', item);
    for (const item of raw.checks || []) saveItem('checks', item);
    for (const item of raw.attachments || []) {
      const meta = Object.assign({}, item); delete meta.dataBase64;
      saveItem('attachments', meta);
    }
    setSetting('dataSchemaVersion', String(V26_SCHEMA_VERSION));
    setSetting('lastMigrationError', '');
  });
  audit('settings', 'settings', null, 'ترحيل البيانات إلى v26',
    'نسخة أمان قبل الترحيل: ' + (bak.name || '') +
    ' — السلف القديمة legacy بلا خصم رجعي، ومدفوع المستخلصات بقى baseline ثابت' +
    ((result.warnings || []).length
      ? ' — ' + result.warnings.join('؛ ') : ''));
  return { ok: true, changed: true, backupPath: bak.path, backupName: bak.name,
    warnings: result.warnings || [],
    warning: bak.warning || PLAIN_BACKUP_WARNING };
}
function getStateFromRaw(rawClone) {
  const authConfigured = appUsers().length || getSetting('openPasswordHash');
  if (!currentUser() && !authConfigured) return rawClone;
  return filterStateForCurrentUser(rawClone, { alreadyCloned: true });
}
function getState() {
  /* قبل الدخول: بيانات شاشة الدخول بس. وبعد دخول مستخدم مقيد:
   * فلترة فعلية في طبقة الحفظ، لا إخفاء شاشات فقط. الفلترة دائمًا
   * من نسخة عميقة، فالكاش لا يتلوث ولا تتسرب بيانات مقيدة. */
  return getStateFromRaw(getStateInternal());
}

/* ---------- نقل جزئي: صفحة واحدة من جدول حالة واحد (26.1.1) ----------
 * getState الافتراضية لم تتغير إطلاقًا: الحالة كاملة ما زالت عقد
 * كل الشاشات الحالية وكل ردود الحفظ، لأن الأرصدة والترابط تُحسب
 * منها. getStatePage مسار إضافي اختياري لجدول ثقيل بعينه
 * (transactions/journal/auditLog...) يرجع:
 *   { ok, table, rows, page, pages, pageSize, total, from, to,
 *     hasPrev, hasNext }
 * بنفس قواعد ترقيم Logic.paginateRows (حجم 10..200، افتراضي 50،
 * صفحة محصورة)، وصفوفه هي بالضبط شريحة getState()[table]
 * للمستخدم نفسه — نفس الفلترة والحجب، لا باب خلفي:
 * - قبل الدخول مع باسوردات معيّنة: صفحة فارغة بلا تحميل أي جدول،
 *   كما ترجع getState جداول فارغة لشاشة الدخول.
 * - مدير (أو بلا باسوردات أصلًا): ترقيم SQL حقيقي COUNT +
 *   LIMIT/OFFSET، فلا يُقرأ ولا يُنسخ إلا صفوف الصفحة. الترتيب
 *   rowid (ترتيب الإدراج، وهو ترتيب قراءة الجدول الكامل)،
 *   وللقيود date ثم voucher_no ثم rowid كاسر تعادل حتمي.
 * - مستخدم مقيد: الفلترة قد تحذف صفوفًا (قسم ممنوع، سندات صاحب
 *   الشركة، مرفقات قسم آخر) فالترقيم قبلها يفسد الإجمالي؛ لذلك
 *   يُحمَّل الجدول المطلوب وحده (+ parties للمرفقات فقط لأن قسم
 *   مرفق الجهة يتوقف على نوعها) ويمر بنفس
 *   filterStateForCurrentUser ثم يُرقَّم. التوفير هنا: جدول واحد
 *   بدل 27 جدولًا والقيود، لا صفحة SQL — حدّ موثق لا مخفي.
 * المرفقات بلا dataBase64 كما في getState. جدول غير معروف خطأ
 * صريح، وsettings/sync_* ليست جداول صفوف فلا تُقبل.
 *
 * استعلام اختياري (26.1.2، ج2/م2) لهجرة شاشتي القيود والتدقيق:
 * data.query = {search, from, to, action, entityType}. بدونه —
 * أو بقيمة ليست كائنًا — السلوك أعلاه حرفيًا، وللجداول غير
 * journal/auditLog يُتجاهل query تمامًا (أبسط عقد، لا بحث عام
 * مخترع). معه:
 * - journal: الصفوف Logic.accountantJournal على الحالة المفلترة
 *   بصلاحيات المستخدم (يدوي وافتتاحي وعكسي ومشتق كما الشاشة)
 *   عبر Logic.filterJournalEntries: بحث normAr كالواجهة،
 *   from/to على date، الأحدث أولًا بكسر تعادل حتمي، والرد يزيد
 *   totals:{debit,credit} على كل المفلتر لا الصفحة. القيود
 *   مشتقة من جداول كثيرة فلا SQL لها: تُبنى من getState()
 *   المفلترة نفسها ثم تُرقَّم — التوفير في حجم الرد لا في
 *   البناء، حدّ موثق. مقيد بلا صلاحية محاسب: صفحة فارغة
 *   وإجمالي صفر صراحة، لأن accountantJournal على حالته قد
 *   يشتق قيودًا من سندات ظاهرة له رغم حجب جدول journal عنه.
 * - auditLog: نفس Logic.filterAuditLog(log,{from,to,action,
 *   entityType,q:search}) والأحدث أولًا كما ترجعها. للمدير
 *   تُصفّى أولًا بـSQL json_extract (تاريخ/نوع/كيان) على جدول
 *   التدقيق وحده ثم تُطبق الدالة نفسها للبحث العربي المطبّع
 *   والترتيب، فلا ينحرف البحث عن الشاشة؛ للمقيد يُحمَّل جدول
 *   التدقيق وحده ويمر بـfilterStateForCurrentUser كالمسار
 *   الحالي ثم الدالة نفسها.
 * - قبل الدخول: فارغة كما الآن (وللقيود totals صفرية لثبات
 *   شكل الرد). */
const STATE_PAGE_TABLE_SET = new Set(
  (Logic.STATE_PAGE_TABLES || Object.keys(TABLES).concat(['journal'])));
function getStatePage(data) {
  data = data || {};
  const table = String(data.table || '');
  if (!STATE_PAGE_TABLE_SET.has(table) ||
      (table !== 'journal' && !TABLES[table]))
    return { ok: false,
      error: 'جدول الحالة المطلوب مش معروف — اطلب صفحة من جدول حالة معروف' };
  const query = typeof Logic.normalizeStatePageQuery === 'function'
    ? Logic.normalizeStatePageQuery(data.query) : null;
  const queryMode = !!query && (table === 'journal' || table === 'auditLog');
  const user = currentUser();
  const authConfigured = appUsers().length || getSetting('openPasswordHash');
  if (!user && authConfigured)
    return Object.assign({ ok: true, table, rows: [] },
      Logic.pageMeta(0, data.page, data.pageSize),
      queryMode && table === 'journal'
        ? { totals: { debit: 0, credit: 0 } } : {});
  if (table === 'parties') ensurePartyCodesPersist();
  if (queryMode && table === 'journal') {
    if (user && user.role !== 'admin' &&
        !userCanLocal(user, 'accountant', 'view'))
      return Object.assign({ ok: true, table, rows: [] },
        Logic.pageMeta(0, data.page, data.pageSize),
        { totals: { debit: 0, credit: 0 } });
    const cacheKey = dataRevision + '|' + (user ? user.id : 'admin') +
      '|' + String(todayKeyForJournalCache());
    let derived;
    if (derivedJournalCache && derivedJournalCache.key === cacheKey) {
      derived = derivedJournalCache.entries;
    } else {
      derived = Logic.accountantJournal(getState());
      derivedJournalCache = { key: cacheKey, entries: derived };
    }
    const filtered = Logic.filterJournalEntries(derived, query);
    return Object.assign({ ok: true, table },
      Logic.paginateRows(filtered.rows, data.page, data.pageSize),
      { totals: filtered.totals });
  }
  if (queryMode && table === 'auditLog') {
    const filters = { from: query.from, to: query.to,
      action: query.action, entityType: query.entityType,
      q: query.search };
    let log;
    if (!user || user.role === 'admin') {
      const clauses = [], params = [];
      if (query.from) {
        clauses.push("COALESCE(substr(json_extract(data,'$.at'),1,10),'') >= ?");
        params.push(query.from);
      }
      if (query.to) {
        clauses.push("COALESCE(substr(json_extract(data,'$.at'),1,10),'') <= ?");
        params.push(query.to);
      }
      if (query.action) {
        clauses.push("json_extract(data,'$.action') = ?");
        params.push(query.action);
      }
      if (query.entityType) {
        clauses.push("json_extract(data,'$.entityType') = ?");
        params.push(query.entityType);
      }
      /* rowid = ترتيب قراءة getState، فيبقى كسر تعادل الوقت
       * الواحد في filterAuditLog كما هو على السجل الكامل */
      log = db.prepare('SELECT data FROM audit_log' +
        (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '') +
        ' ORDER BY rowid').all(...params)
        .map(r => JSON.parse(r.data));
    } else {
      const raw = { settings: settingsState(), journal: [] };
      for (const key of Object.keys(TABLES)) raw[key] = [];
      raw.auditLog = cloneDeep(loadCacheTable('auditLog'));
      const filteredState = filterStateForCurrentUser(raw,
        { alreadyCloned: true });
      log = Array.isArray(filteredState.auditLog)
        ? filteredState.auditLog : [];
    }
    return Object.assign({ ok: true, table },
      Logic.paginateRows(Logic.filterAuditLog(log, filters),
        data.page, data.pageSize));
  }
  if (!user || user.role === 'admin') {
    const sqlTable = table === 'journal' ? 'journal' : TABLES[table];
    const total = prepareCached(
      `SELECT COUNT(*) AS n FROM ${sqlTable}`).get().n;
    const meta = Logic.pageMeta(total, data.page, data.pageSize);
    const order = table === 'journal'
      ? 'date, voucher_no, rowid' : 'rowid';
    const rows = db.prepare(
      `SELECT data FROM ${sqlTable} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(meta.pageSize, (meta.page - 1) * meta.pageSize)
      .map(r => {
        const item = JSON.parse(r.data);
        if (table === 'attachments') delete item.dataBase64;
        return item;
      });
    return Object.assign({ ok: true, table, rows }, meta);
  }
  const raw = { settings: settingsState(), journal: [] };
  for (const key of Object.keys(TABLES)) raw[key] = [];
  if (table === 'journal') raw.journal = cloneDeep(loadCacheJournal());
  else {
    raw[table] = cloneDeep(loadCacheTable(table));
    if (table === 'attachments') {
      raw.attachments = raw.attachments.map(a => {
        const copy = Object.assign({}, a); delete copy.dataBase64;
        return copy;
      });
      raw.parties = cloneDeep(loadCacheTable('parties'));
    }
  }
  const filtered = filterStateForCurrentUser(raw, { alreadyCloned: true });
  const page = Logic.paginateRows(
    Array.isArray(filtered[table]) ? filtered[table] : [],
    data.page, data.pageSize);
  return Object.assign({ ok: true, table }, page);
}

/* ---------- حفظ عام ---------- */
function saveItem(table, item) {
  if (!item.id) item.id = crypto.randomUUID();
  prepareCached(`INSERT INTO ${table}(id,data,updated_at) VALUES(?,?,?) ` +
    'ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
    .run(item.id, JSON.stringify(item), new Date().toISOString());
  bumpDataRevision();
  /* تحديث الكاش بنسخة من المحفوظ: تعديل item بعد الحفظ بلا حفظ
   * جديد لا يظهر في القراءات ولا يلوث الكاش. */
  if (stateCache) {
    const key = SQL_TABLE_TO_KEY[table];
    if (key && Array.isArray(stateCache.tables[key])) {
      const arr = stateCache.tables[key];
      const ix = arr.findIndex(x => x.id === item.id);
      if (ix >= 0) arr[ix] = cloneDeep(item);
      else arr.push(cloneDeep(item));
    }
  }
  return item;
}

function voucherPrefix(kind) {
  return kind === 'receipt' ? 'قبض' : kind === 'payment' ? 'صرف'
    : kind === 'owner_in' ? 'صاحب-داخل' : kind === 'owner_out' ? 'صاحب-خارج' : 'تحويل';
}
function nextVoucherNo(kind) {
  const prefix = voucherPrefix(kind);
  /* أكبر رقم لنفس النوع باستعلام مباشر على الفهرس التعبيري */
  const row = prepareCached(
    "SELECT MAX(CAST(substr(json_extract(data,'$.voucherNo'), ?) AS INTEGER)) AS m " +
    "FROM transactions WHERE json_extract(data,'$.kind') = ? " +
    "AND json_extract(data,'$.voucherNo') LIKE ?").get(
      prefix.length + 2, kind, prefix + '-%');
  const max = row && Number.isFinite(Number(row.m)) ? Number(row.m) : 0;
  return prefix + '-' + String(max + 1).padStart(4, '0');
}
function voucherNoTaken(voucherNo, excludeId) {
  if (!voucherNo) return false;
  return !!prepareCached(
    "SELECT 1 AS x FROM transactions " +
    "WHERE json_extract(data,'$.voucherNo') = ? AND id != ? LIMIT 1")
    .get(voucherNo, excludeId || '');
}

/* حفظ سند + توليد قيده المحاسبي في نفس الـtransaction.
 * v13: إقفال الفترة يمنع إنشاء/تعديل سند بتاريخ مقفل، والسند
 * الملغي ما يتعدلش (قيده الأصلي + العكسي محفوظين للتدقيق). */
function saveVoucher(tx, opts) {
  opts = opts || {};
  tx = tx || {};
  const existing = tx.id
    ? readItemById('transactions', tx.id) : null;
  if (existing && existing.cancelled)
    return { ok: false, error: 'السند ده ملغي وقيده العكسي متسجل — ما ينفعش يتعدل. اعمل سند جديد لو محتاج تصحيح' };
  if (tx.cancelled && !opts.fromCancel)
    return { ok: false, error: 'إلغاء السند بيتم من زر الإلغاء عشان يتسجل سببه وقيده العكسي' };
  /* sourceRef يكتبه البرنامج وحده عند الترحيل من المصدر. العميل
   * لا يزوّره، وسند الترحيل لا يُعدّل مباشرة حتى لا يختلف عن
   * الشيك/اليومية/المتكرر/الاحتجاز الذي أنشأه. */
  if (!opts.internalSource) {
    if (existing && existing.sourceRef)
      return { ok: false, error: 'ده سند ترحيل مربوط بمصدره — ما يتعدلش مباشرة عشان الأرقام ما تختلفش. عدّل المصدر نفسه، أو إلغِ السند وسيتزامن المصدر تلقائيًا' };
    if (tx.sourceRef)
      return { ok: false, error: 'ربط السند بمصدر ترحيل بيتم من البرنامج بس — احفظ السند العادي من غير ربط مصدر' };
    delete tx.sourceRef;
  } else if (existing && existing.sourceRef) {
    tx.sourceRef = existing.sourceRef;
  }
  if (existing && tx.kind !== existing.kind)
    return { ok: false, error: 'نوع السند ما يتغيرش بعد تسجيله — إلغِ السند واعمل سند جديد بالنوع الصح' };
  if (existing) {
    tx.voucherNo = existing.voucherNo;
    delete tx.cancelledAt; delete tx.cancelReason; delete tx.cancelledBy;
  }
  /* حالة واحدة (نسخة عميقة من الكاش) للتحقق والقيد والرد، بدل
   * قراءة ونسخ كل الجداول خمس مرات في الحفظ الواحد. */
  const state = getStateInternal();
  const err = validateVoucherRefs(tx, state, existing, opts);
  if (err) return { ok: false, error: err };
  if (!opts.internalSource && tx.confirmOverdraft !== true) {
    const warnings = Logic.overdraftWarnings(state, tx, existing);
    if (warnings.length)
      return { ok: false, requiresConfirmation: true, warnings,
        error: 'تنبيه: السند ده هيخلي ' + warnings.map(w =>
          '«' + w.accountName + '» رصيده ' + Logic.fmt(w.after) + ' ' + w.currency)
          .join(' و') + ' بالسالب. لو ده سحب على المكشوف مقصود، أكّد الحفظ' };
  }
  delete tx.confirmOverdraft;
  delete tx.confirmFarDates;
  const perr = periodError(tx.date, existing ? 'تعديل سند' : 'تسجيل سند') ||
    (existing ? periodError(existing.date, 'تعديل سند') : null);
  if (perr) return { ok: false, error: perr };
  if (!tx.id) tx.id = crypto.randomUUID();
  if (!tx.voucherNo || voucherNoTaken(tx.voucherNo, tx.id))
    tx.voucherNo = nextVoucherNo(tx.kind);
  tx.cancelled = false;
  const beforeTx = existing ? cloneDeep(existing) : null;
  const beforeJournal = existing ? cloneDeep(state.journal.filter(e => e.txId === tx.id && e.type !== 'reversal')) : [];
  let journalEntry = null;
  transaction(() => {
    saveItem('transactions', tx);
    journalDeleteForTx(tx.id, true);
    /* تحديث نسخة الحالة المحلية بالسند المحفوظ قبل بناء القيد */
    const ix = state.transactions.findIndex(x => x.id === tx.id);
    if (ix >= 0) state.transactions[ix] = cloneDeep(tx);
    else state.transactions.push(cloneDeep(tx));
    state.journal = state.journal
      .filter(e => !(e.txId === tx.id && e.type !== 'reversal'));
    const entry = Logic.buildJournal(state, tx);
    if (!Logic.journalBalanced(entry)) throw new Error('القيد المحاسبي غير متوازن');
    entry.id = crypto.randomUUID();
    entry.txId = tx.id;
    journalInsert(entry);
    journalEntry = entry;
    syncBillingPaidFields(((beforeTx && beforeTx.allocations) || [])
      .concat(tx.allocations || []).map(a => a && a.billingId), state);
  });
  if (journalEntry) state.journal.push(cloneDeep(journalEntry));
  if (!opts.skipAudit) {
    const changeSummary = existing
      ? Logic.voucherChangeSummary(state, beforeTx, tx) : '';
    const auditEntry = audit(existing ? 'update' : 'create', 'transaction', tx.id,
      'سند ' + (tx.voucherNo || '') + ' — ' + Logic.fmt(Logic.txEgpTotal(state, tx)) + ' جنيه',
      (tx.description || '') + ' بتاريخ ' + tx.date +
        (changeSummary ? ' — التعديل: ' + changeSummary : ''),
      existing ? { changeSummary, before: beforeTx,
        after: cloneDeep(tx), beforeJournal,
        afterJournal: journalEntry ? [cloneDeep(journalEntry)] : [] } : null);
    if (auditEntry && auditEntry._prunedAuditLog) return { ok: true, state: getState() };
    if (auditEntry) state.auditLog.push(cloneDeep(auditEntry));
  }
  state.journal.sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')) ||
    String(a.voucherNo || '').localeCompare(String(b.voucherNo || '')));
  state.settings = settingsState();
  return { ok: true, state: getStateFromRaw(state) };
}

/* إلغاء سند بقيد عكسي مدقق (v13): القيد الأصلي يفضل، ويتولد
 * قيد عكسي بتاريخ الإلغاء وسببه ومن عمله — يظهر في وضع
 * المحاسب بس، والوضع العادي يشوف السند «ملغي» ببساطة. */
function cancelVoucher(id, opts) {
  opts = opts || {};
  const row = db.prepare('SELECT data FROM transactions WHERE id = ?').get(id);
  if (!row) return { ok: false, error: 'العملية غير موجودة' };
  const tx = JSON.parse(row.data);
  if (tx.cancelled) return { ok: false, error: 'السند ده ملغي أصلًا' };
  if (typeof Logic.postedTxCancelError === 'function') {
    const srcErr = Logic.postedTxCancelError(getStateInternal(), tx);
    if (srcErr) return { ok: false, error: srcErr };
  }
  const today = Logic.localDate();
  const perr = periodError(tx.date, 'إلغاء سند') || periodError(today, 'إلغاء سند');
  if (perr) return { ok: false, error: perr };
  const reason = String(opts.reason || '').trim();
  const state = getStateInternal();
  let original = state.journal.find(e => e.txId === tx.id && e.type !== 'reversal');
  transaction(() => {
    if (!original) {
      original = Logic.buildJournal(state, tx);
      original.id = crypto.randomUUID();
      original.txId = tx.id;
      journalInsert(original);
    }
    const reversal = Logic.buildReversalEntry(original, {
      date: today, reason, actor: actorName(), txId: tx.id
    });
    if (!reversal || !Logic.journalBalanced(reversal))
      throw new Error('القيد العكسي غير متوازن');
    reversal.id = crypto.randomUUID();
    journalInsert(reversal);
    tx.cancelled = true;
    tx.cancelledAt = today;
    tx.cancelReason = reason;
    tx.cancelledBy = actorName();
    saveItem('transactions', tx);
    /* إلغاء مشروع لسند ترحيل: المصدر يرجع لحالته قبل الترحيل في
     * نفس المعاملة (شيك/يومية/متكرر/احتجاز/سلفة). */
    syncSourceAfterCancel(tx);
    syncBillingPaidFields((tx.allocations || []).map(a => a && a.billingId));
  });
  audit('cancel', 'transaction', tx.id,
    'سند ' + (tx.voucherNo || '') + ' — ' + Logic.fmt(Logic.txEgpTotal(getStateInternal(), tx)) + ' جنيه',
    reason ? 'سبب الإلغاء: ' + reason : 'إلغاء من غير سبب مكتوب');
  return { ok: true, state: getState() };
}

/* ---------- المرحلة 1 (v11): أرشفة وحذف مقيد وترحيل فعلي ---------- */
function archiveItem(table, id, archived) {
  if (!Logic.ARCHIVE_TABLES.includes(table)) return { ok: false, error: 'النوع ده ما بيتأرشفش' };
  const sqlTable = TABLES[table];
  const row = db.prepare(`SELECT data FROM ${sqlTable} WHERE id = ?`).get(id);
  if (!row) return { ok: false, error: 'السجل مش موجود' };
  const item = JSON.parse(row.data);
  if (table === 'billings') {
    const perr = periodError(item.date, archived ? 'أرشفة مستخلص' : 'فك أرشفة مستخلص');
    if (perr) return { ok: false, error: perr };
    if (archived && item.status !== 'rejected') {
      const st = getStateInternal();
      const rem = Logic.billingRemaining(st, item);
      const ret = Logic.retentionRemainingForBilling(st, item);
      if (rem > 0.005 || ret > 0.005)
        return { ok: false, error: 'المستخلص ده لسه مفتوح: متبقي ' +
          Logic.fmt(rem) + ' جنيه واحتجاز باقي ' + Logic.fmt(ret) +
          ' جنيه — الأرشفة دلوقتي هتخفيه من الشاشات وهو لسه فلوس حقيقية. سوّيه الأول أو سيبه ظاهر' };
    }
  }
  Logic.setArchived(item, !!archived, Logic.localDate());
  saveItem(sqlTable, item);
  audit(archived ? 'archive' : 'restore',
    table === 'parties' ? 'party' : table === 'projects' ? 'project'
    : table === 'materials' ? 'material' : 'billing',
    id, item.name || item.number || id, '');
  return { ok: true, state: getState() };
}
function deleteItem(table, id) {
  if (!Logic.ARCHIVE_TABLES.includes(table)) return { ok: false, error: 'الحذف الفعلي مش متاح للنوع ده — الأرشفة هي الطريق' };
  const state = getStateInternal();
  const item = (state[table] || []).find(x => x.id === id);
  if (!item) return { ok: false, error: 'السجل مش موجود' };
  const refs = Logic.movementRefs(state, table, id);
  if (refs.has) return { ok: false, error: 'ما ينفعش يتحذف نهائيًا عشان ' + refs.reasons.join(' و') + ' — أرشفه بدل الحذف وهيتخفى من الشاشات' };
  if (table === 'billings') {
    const perr = periodError(item.date, 'حذف مستخلص');
    if (perr) return { ok: false, error: perr };
  }
  transaction(() => {
    const entityType = { parties: 'party', projects: 'project', billings: 'billing' }[table];
    if (entityType) cleanupAttachmentsFor(entityType, id);
    deleteRaw(TABLES[table], 'id = ?', [id], id);
  });
  flushPendingAttachmentFiles();
  audit('delete',
    table === 'parties' ? 'party' : table === 'projects' ? 'project'
    : table === 'materials' ? 'material' : 'billing',
    id, item.name || item.number || id, 'حذف نهائي (بلا حركات مرتبطة)');
  return { ok: true, state: getState() };
}
/* ترحيل فعلي: سند حقيقي + تحديث المصدر في نفس الـtransaction */
function postSource(build, applySource, meta) {
  const built = build(getStateInternal());
  if (built.error) return { ok: false, error: built.error };
  const tx = built.tx;
  tx.id = crypto.randomUUID();
  tx.voucherNo = nextVoucherNo(tx.kind);
  let result;
  try {
    transaction(() => {
      result = saveVoucher(tx, { skipAudit: true, internalSource: true });
      if (result.ok === false) throw new Error(result.error || 'ما اترحّلش');
      applySource(tx, built);
    });
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'ما اترحّلش' };
  }
  audit('post', (meta && meta.entityType) || 'transaction',
    (meta && meta.entityId) || tx.id,
    ((meta && meta.label) || 'ترحيل') + ' — سند ' + tx.voucherNo,
    Logic.fmt(Logic.txEgpTotal(getStateInternal(), tx)) + ' جنيه بتاريخ ' + tx.date);
  return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
}
function postCheck(data) {
  const row = db.prepare('SELECT data FROM checks WHERE id = ?').get(data.id);
  if (!row) return { ok: false, error: 'الشيك مش موجود' };
  const check = JSON.parse(row.data);
  const checkErr = validateCheckItem(check, getStateInternal(), check);
  if (checkErr && check.status !== 'cleared') return { ok: false, error: checkErr };
  return postSource(
    (state) => {
      const built = Logic.buildCheckPosting(state, check, data);
      if (built && built.tx && check.billingId && built.tx.allocations &&
          built.tx.allocations[0])
        built.tx.allocations[0].billingId = check.billingId;
      return built;
    },
    (tx) => {
      check.status = 'cleared';
      check.accountId = tx.lines[0].accountId;
      check.postedTxId = tx.id;
      check.postedAt = tx.date;
      check.statusHistory = (check.statusHistory || []).concat([{ status: 'cleared', date: tx.date }]);
      saveItem('checks', check);
    }, { entityType: 'check', entityId: check.id, label: 'ترحيل شيك ' + (check.checkNo || '') });
}
function postLabor(data) {
  const row = db.prepare('SELECT data FROM labor WHERE id = ?').get(data.id);
  if (!row) return { ok: false, error: 'اليومية مش موجودة' };
  const item = JSON.parse(row.data);
  return postSource(
    (state) => Logic.buildLaborPosting(state, item, data),
    (tx) => {
      item.status = 'paid';
      item.postedTxId = tx.id;
      item.postedAt = tx.date;
      saveItem('labor', item);
    }, { entityType: 'labor', entityId: item.id, label: 'ترحيل يومية عمال ' + (item.date || '') });
}
function postRecurring(data) {
  const row = db.prepare('SELECT data FROM recurring WHERE id = ?').get(data.id);
  if (!row) return { ok: false, error: 'المصروف المتكرر مش موجود' };
  const item = JSON.parse(row.data);
  return postSource(
    (state) => Logic.buildRecurringPosting(state, item, data),
    (tx, built) => {
      item.postedPeriods = [...new Set((item.postedPeriods || []).concat([built.periodKey]))];
      item.postedTxId = tx.id;
      item.postedAt = tx.date;
      saveItem('recurring', item);
    }, { entityType: 'recurring', entityId: item.id, label: 'ترحيل مصروف متكرر ' + (item.name || '') });
}

/* ---------- المرحلة 2 (v12): مقايسة وأوامر تغيير واحتجاز ---------- */
/* قيمة المشروع المخزنة بتتزامن مع المقايسة الفعلية (بنود + أوامر
 * تغيير معتمدة) عشان كل الشاشات والبيانات القديمة تشوف نفس الرقم */
function syncProjectValue(projectId) {
  if (!projectId) return;
  const row = db.prepare('SELECT data FROM projects WHERE id = ?').get(projectId);
  if (!row) return;
  const project = JSON.parse(row.data);
  const state = getStateInternal();
  if (Logic.hasBoq(state, projectId)) {
    if (project.manualContractValue == null)
      project.manualContractValue = Number(project.contractValue || 0);
    project.contractValue = Logic.boqTotal(state, projectId);
    saveItem('projects', project);
  } else if (project.manualContractValue != null) {
    project.contractValue = Number(project.manualContractValue || 0);
    saveItem('projects', project);
  }
}
function saveBoqItem(item) {
  item = item || {};
  const existing = readItemById('boq_items', item.id);
  const state = getStateInternal();
  let err = refError(state, 'projects', item.projectId, 'مشروع المقايسة',
    { required: true, existingId: existing && existing.projectId === item.projectId ? item.projectId : null });
  if (err) return { ok: false, error: err };
  err = retroactiveProjectError(state, item.projectId, 'تغيير المقايسة وقيمة العقد') ||
    (existing && existing.projectId !== item.projectId
      ? retroactiveProjectError(state, existing.projectId, 'نقل بند مقايسة من مشروع له حركات مقفلة') : null);
  if (err) return { ok: false, error: err };
  err = Logic.validateBoqItem(state, item, existing);
  if (err) return { ok: false, error: err };
  item.quantity = Logic.qtyRound(item.quantity);
  item.unitPrice = Logic.money(item.unitPrice);
  item.description = String(item.description).trim();
  transaction(() => { saveItem('boq_items', item); syncProjectValue(item.projectId);
    if (existing && existing.projectId !== item.projectId) syncProjectValue(existing.projectId); });
  audit(existing ? 'update' : 'create', 'boqItem', item.id,
    'بند مقايسة: ' + item.description, '');
  return { ok: true, state: getState() };
}
function deleteBoqItem(id) {
  const item = readItemById('boq_items', id);
  const state = getStateInternal();
  let err = item ? retroactiveProjectError(state, item.projectId,
    'حذف بند مقايسة وتغيير قيمة العقد') : null;
  if (err) return { ok: false, error: err };
  err = Logic.boqItemDeleteError(state, item);
  if (err) return { ok: false, error: err };
  transaction(() => {
    deleteRaw('boq_items', 'id = ?', [id], id);
    syncProjectValue(item.projectId);
  });
  audit('delete', 'boqItem', id, 'بند مقايسة: ' + (item.description || ''), '');
  return { ok: true, state: getState() };
}
function deleteBudget(id) {
  const item = readItemById('budgets', id);
  const state = getStateInternal();
  let err = item ? retroactiveProjectError(state, item.projectId,
    'حذف بند خطة من فترة مقفلة') : null;
  if (err) return { ok: false, error: err };
  err = Logic.budgetDeleteError(state, id);
  if (err) return { ok: false, error: err };
  deleteRaw('budgets', 'id = ?', [id], id);
  audit('delete', 'budget', id,
    'بند خطة: ' + (item.category || '') + ' — ' + Logic.fmt(item.planned) + ' جنيه', '');
  return { ok: true, state: getState() };
}
function saveChangeOrder(item) {
  item = item || {};
  item.status = item.status || 'draft';
  const state = getStateInternal();
  const existingCo = readItemById('change_orders', item.id);
  let err = refError(state, 'projects', item.projectId, 'مشروع أمر التغيير',
    { required: true, existingId: existingCo && existingCo.projectId === item.projectId ? item.projectId : null });
  if (err) return { ok: false, error: err };
  err = periodError(item.date, existingCo ? 'تعديل أمر تغيير' : 'تسجيل أمر تغيير') ||
    (existingCo ? periodError(existingCo.date, 'تعديل أمر تغيير') : null) ||
    retroactiveProjectError(state, item.projectId, 'تغيير أمر تغيير وقيمة العقد');
  if (err) return { ok: false, error: err };
  err = Logic.validateChangeOrder(state, item);
  if (err) return { ok: false, error: err };
  if (!item.number) {
    const max = readTable('change_orders').reduce((m, c) => {
      const n = parseInt(String(c.number || '').split('-').pop(), 10);
      return Number.isFinite(n) ? Math.max(m, n) : m;
    }, 0);
    item.number = 'أمر تغيير-' + String(max + 1).padStart(3, '0');
  }
  item.total = Logic.changeOrderTotal(item);
  const coExisting = readItemById('change_orders', item.id);
  transaction(() => { saveItem('change_orders', item); syncProjectValue(item.projectId);
    if (coExisting && coExisting.projectId !== item.projectId) syncProjectValue(coExisting.projectId); });
  audit(coExisting ? 'update' : 'create', 'changeOrder', item.id,
    (item.number || 'أمر تغيير') + ' — ' + Logic.fmt(item.total) + ' جنيه',
    'الحالة: ' + item.status + (item.approvedBy ? ' — اعتماد: ' + item.approvedBy : ''));
  return { ok: true, state: getState() };
}
function deleteChangeOrder(id) {
  const item = readItemById('change_orders', id);
  if (!item) return { ok: false, error: 'أمر التغيير مش موجود' };
  if (item.status === 'approved')
    return { ok: false, error: 'أمر التغيير المعتمد ما يتحذفش — غيّر حالته لمرفوض لو الاعتماد اتلغى، والسجل يفضل موجود' };
  const perr = periodError(item.date, 'حذف أمر تغيير') ||
    retroactiveProjectError(getStateInternal(), item.projectId, 'حذف أمر تغيير وتغيير قيمة العقد');
  if (perr) return { ok: false, error: perr };
  transaction(() => {
    deleteRaw('change_orders', 'id = ?', [id], id);
    syncProjectValue(item.projectId);
  });
  audit('delete', 'changeOrder', id, item.number || 'أمر تغيير', '');
  return { ok: true, state: getState() };
}
/* استرداد احتجاز: سند قبض/صرف فعلي + سجل استرداد في نفس الـtransaction */
function releaseRetention(data) {
  data = data || {};
  const perr = periodError(data.date, 'تسجيل استرداد احتجاز');
  if (perr) return { ok: false, error: perr };
  const state = getStateInternal();
  const rerr = refError(state, 'parties', data.partyId, 'جهة استرداد الاحتجاز', { required: true }) ||
    refError(state, 'projects', data.projectId, 'مشروع استرداد الاحتجاز', { required: true }) ||
    refError(state, 'accounts', data.accountId, 'حساب استرداد الاحتجاز', { required: true }) ||
    (data.billingId ? refError(state, 'billings', data.billingId, 'مستخلص الاحتجاز') : null);
  if (rerr) return { ok: false, error: rerr };
  const releaseId = crypto.randomUUID();
  const built = Logic.buildRetentionRelease(getStateInternal(), Object.assign({}, data, { id: releaseId }));
  if (built.error) return { ok: false, error: built.error };
  const tx = built.tx;
  tx.id = crypto.randomUUID();
  tx.voucherNo = nextVoucherNo(tx.kind);
  built.release.txId = tx.id;
  built.release.voucherNo = tx.voucherNo;
  transaction(() => {
    saveItem('retention_releases', built.release);
    const r = saveVoucher(tx, { skipAudit: true, internalSource: true });
    if (r.ok === false) throw new Error(r.error || 'ما اتسجلش الاسترداد');
  });
  audit('create', 'retentionRelease', built.release.id,
    'استرداد احتجاز — ' + Logic.fmt(built.release.amount) + ' جنيه — سند ' + tx.voucherNo,
    'بتاريخ ' + tx.date);
  return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
}

/* ---------- المرحلة 4 (v14): مخازن ومشتريات ---------- */
function saveMaterial(item) {
  item = item || {};
  const existing = readItemById('materials', item.id);
  Logic.mergeProtectedFields(existing, item);
  const err = Logic.validateMaterial(getStateInternal(), item, existing);
  if (err) return { ok: false, error: err };
  item.name = String(item.name).trim();
  item.unit = String(item.unit).trim();
  item.minQty = Number(item.minQty) > 0 ? Logic.qtyRound(item.minQty) : 0;
  if (!item.id) item.id = crypto.randomUUID();
  if (existing && existing.code) item.code = existing.code;
  else if (!item.code) item.code = Logic.nextMaterialCode(getStateInternal());
  saveItem('materials', item);
  audit(existing ? 'update' : 'create', 'material', item.id,
    item.code + ' — ' + item.name + ' (' + item.unit + ')', '');
  return { ok: true, state: getState(), id: item.id };
}
/* حركة مخزن: وارد بمورد ينشئ مستحق المورد معها في نفس الـtransaction */
function saveStockMove(data) {
  data = data || {};
  const state = getStateInternal();
  const existing = data.id ? readItemById('stock_moves', data.id) : null;
  if (existing && existing.receiptId)
    return { ok: false, error: 'الحركة دي جزء من إذن استلام مواد — عدّل إذن الاستلام نفسه من «كل الحركات» عشان المخزن ومستحق المورد يفضلوا مترابطين' };
  if (existing) {
    const chronology = Logic.stockMoveChangeError(state, existing, null);
    if (chronology) return { ok: false, error: chronology };
  }
  if (existing && existing.billingId) {
    const bil = Logic.byId(state.billings, existing.billingId);
    if (bil && Logic.billingPaid(state, bil) > 0.005)
      return { ok: false, error: 'وارد المخزن ده اتدفع منه للمورد — إلغِ سند الدفع الأول وبعدين عدّل الوارد' };
  }
  const sperr = periodError(data.date || (existing && existing.date),
      existing ? 'تعديل حركة مخزن' : 'تسجيل حركة مخزن') ||
    (existing ? periodError(existing.date, 'تعديل حركة مخزن') : null);
  if (sperr) return { ok: false, error: sperr };
  const raw = Object.assign({}, existing || {}, data);
  const rerr = refError(state, 'materials', raw.materialId, 'صنف المخزن',
      { required: true, existingId: existing && existing.materialId === raw.materialId ? raw.materialId : null }) ||
    refError(state, 'parties', raw.supplierId, 'مورد حركة المخزن',
      { existingId: existing && existing.supplierId === raw.supplierId ? raw.supplierId : null }) ||
    refError(state, 'projects', raw.projectId, 'مشروع حركة المخزن',
      { existingId: existing && existing.projectId === raw.projectId ? raw.projectId : null }) ||
    refError(state, 'projects',
      raw.toLocationId && raw.toLocationId !== 'main' ? raw.toLocationId : null,
      'مخزن وجهة حركة المخزن',
      { existingId: existing && existing.toLocationId === raw.toLocationId ? raw.toLocationId : null }) ||
    refError(state, 'billings', raw.kind === 'supplier_return' ? raw.billingId : null,
      'فاتورة مرتجع المورد',
      { existingId: existing && existing.billingId === raw.billingId ? raw.billingId : null });
  if (rerr) return { ok: false, error: rerr };
  if (!raw.id) raw.id = crypto.randomUUID();
  if (existing) {
    raw.number = existing.number;
    raw.billingId = existing.billingId || raw.billingId || null;
    raw.receiptId = existing.receiptId || null;
    raw.orderId = existing.orderId || null;
  }
  if (raw.kind === 'in' && raw.supplierId && !raw.billingId)
    raw.billingId = crypto.randomUUID();
  if (!raw.number) {
    const prefix = raw.kind === 'in' ? 'وارد مخزن'
      : raw.kind === 'issue' ? 'صرف مخزن'
      : raw.kind === 'transfer' ? 'تحويل مخزن'
      : raw.kind === 'supplier_return' ? 'مرتجع مورد' : 'مرتجع مخزن';
    raw.number = Logic.nextDocNo(state, 'stockMoves', prefix);
  }
  const stateWithout = existing ? Object.assign({}, state, {
    stockMoves: state.stockMoves.filter(x => x.id !== existing.id),
    billings: state.billings.filter(x => x.id !== existing.billingId)
  }) : state;
  const prepared = Logic.prepareStockMove(stateWithout, raw);
  if (prepared.error) return { ok: false, error: prepared.error };
  const mv = prepared.move;
  if (prepared.billing) {
    const oldBilling = existing && existing.billingId
      ? byIdLocal(state.billings, existing.billingId) : null;
    prepared.billing.legacyPaidBaseline = oldBilling ? billingBaselineOf(oldBilling) : 0;
    prepared.billing.paidBaseline = prepared.billing.legacyPaidBaseline;
    prepared.billing.paid = billingPaidTotal(state, prepared.billing);
  }
  transaction(() => {
    saveItem('stock_moves', mv);
    if (prepared.billing) {
      prepared.billing.number = mv.number;
      saveItem('billings', prepared.billing);
    } else if (existing && existing.billingId) {
      cleanupAttachmentsFor('billing', existing.billingId);
      deleteRaw('billings', 'id = ?', [existing.billingId], existing.billingId);
    }
  });
  flushPendingAttachmentFiles();
  const mat = Logic.byId(getStateInternal().materials, mv.materialId);
  audit(existing ? 'update' : 'create', 'stockMove', mv.id,
    (Logic.STOCK_KIND[mv.kind] || mv.kind) + ' ' + mv.number + ' — ' +
    ((mat && mat.name) || '') + ' ' + mv.qty + ' ' + ((mat && mat.unit) || '') +
    ' — ' + Logic.fmt(mv.amount) + ' جنيه',
    Logic.locationLabel(getStateInternal(), mv.locationId) + ' بتاريخ ' + mv.date);
  return { ok: true, state: getState(), id: mv.id, number: mv.number };
}
function savePurchaseRequest(item) {
  item = item || {};
  const existing = readItemById('purchase_requests', item.id);
  if (existing) {
    const editErr = Logic.purchaseRequestEditError(getStateInternal(), existing, item);
    if (editErr) return { ok: false, error: editErr };
  }
  const perr = periodError(item.date, existing ? 'تعديل طلب شراء' : 'تسجيل طلب شراء') ||
    (existing ? periodError(existing.date, 'تعديل طلب شراء') : null);
  if (perr) return { ok: false, error: perr };
  const prepared = Logic.validatePurchaseRequest(getStateInternal(), item);
  if (prepared.error) return { ok: false, error: prepared.error };
  const doc = prepared.item;
  /* الحالة لا تُفرض من نموذج الحفظ: جديد مسودة، وموجود يحتفظ
   * بحالته؛ الاعتماد/الرفض من أكشن الحالة بصلاحياته فقط.
   * نقص الرصيد أو تجاوز المقايسة تنبيه لا يمنع هنا. */
  doc.status = existing ? existing.status : 'draft';
  if (!doc.id) doc.id = crypto.randomUUID();
  if (!doc.number) doc.number = Logic.nextDocNo(getStateInternal(), 'purchaseRequests', 'طلب شراء');
  saveItem('purchase_requests', doc);
  audit(existing ? 'update' : 'create', 'purchaseRequest', doc.id,
    doc.number + ' — ' + (Logic.PR_STATUS[doc.status] || doc.status),
    doc.lines.map(l => l.description + ' ' + l.qty + ' ' + (l.unit || '')).join('، '));
  return { ok: true, state: getState(), id: doc.id, number: doc.number };
}
function purchaseRequestStatus(data) {
  data = data || {};
  const req = readItemById('purchase_requests', data.id);
  if (!req) return { ok: false, error: 'طلب الشراء مش موجود' };
  if (!['approved', 'rejected', 'draft'].includes(data.status))
    return { ok: false, error: 'حالة طلب الشراء مش معروفة' };
  if (data.status === 'rejected' &&
      readTable('purchase_orders').some(o => o.requestId === req.id && o.status !== 'cancelled'))
    return { ok: false, error: 'في أمر توريد معمول من الطلب ده — ما ينفعش يترفض بعد ما اتورّد منه' };
  if (data.status === 'draft' && req.status === 'approved' &&
      readTable('quotations').some(q => q.requestId === req.id))
    return { ok: false, error: 'طلب الشراء ده عليه عروض أسعار — ما ينفعش يرجع مسودة وتتغير بنوده. اعمل طلب جديد بالتعديل' };
  req.status = data.status;
  req.decidedBy = String(data.decidedBy || '').trim();
  req.decidedAt = Logic.localDate();
  saveItem('purchase_requests', req);
  audit('update', 'purchaseRequest', req.id,
    req.number + ' — بقى ' + (Logic.PR_STATUS[req.status] || req.status),
    req.decidedBy ? 'قرار: ' + req.decidedBy : '');
  return { ok: true, state: getState() };
}
function saveQuotation(item) {
  item = item || {};
  const existing = readItemById('quotations', item.id);
  if (existing && readTable('purchase_orders')
      .some(o => o.quotationId === existing.id && o.status !== 'cancelled'))
    return { ok: false, error: 'العرض ده اتعمل منه أمر توريد أصلًا — ما ينفعش تعدّل أسعاره' };
  const perr = periodError(item.date, existing ? 'تعديل عرض سعر' : 'تسجيل عرض سعر') ||
    (existing ? periodError(existing.date, 'تعديل عرض سعر') : null);
  if (perr) return { ok: false, error: perr };
  const prepared = Logic.validateQuotation(getStateInternal(), item);
  if (prepared.error) return { ok: false, error: prepared.error };
  const doc = prepared.item;
  if (!doc.id) doc.id = crypto.randomUUID();
  if (!doc.number) doc.number = Logic.nextDocNo(getStateInternal(), 'quotations', 'عرض سعر');
  saveItem('quotations', doc);
  const sup = Logic.byId(getStateInternal().parties, doc.supplierId);
  audit(existing ? 'update' : 'create', 'quotation', doc.id,
    doc.number + ' — ' + ((sup && sup.name) || '') + ' — ' +
    Logic.fmt(doc.total) + ' جنيه', '');
  return { ok: true, state: getState(), id: doc.id, number: doc.number };
}
/* اختيار عرض: المعتمد واحد بس لكل طلب، والباقي يفضل مسجل للمقارنة */
function selectQuotation(data) {
  data = data || {};
  const quote = readItemById('quotations', data.id);
  if (!quote) return { ok: false, error: 'عرض السعر مش موجود' };
  const req = readItemById('purchase_requests', quote.requestId);
  if (!req || req.status !== 'approved')
    return { ok: false, error: 'طلب الشراء المرتبط بالعرض مش معتمد — اعتمده الأول' };
  if (readTable('purchase_orders').some(o =>
      o.requestId === req.id && o.status !== 'cancelled' && o.quotationId !== quote.id))
    return { ok: false, error: 'في أمر توريد معمول من عرض تاني لنفس الطلب — ما ينفعش تغيّر العرض المعتمد بعد التوريد' };
  transaction(() => {
    for (const q of readTable('quotations')) {
      if (q.requestId !== req.id) continue;
      q.status = q.id === quote.id ? 'selected' : 'received';
      saveItem('quotations', q);
    }
  });
  const sup = Logic.byId(getStateInternal().parties, quote.supplierId);
  audit('update', 'quotation', quote.id,
    'اعتماد عرض ' + (quote.number || '') + ' — ' + ((sup && sup.name) || '') +
    ' — ' + Logic.fmt(Logic.quotationTotal(quote)) + ' جنيه',
    'لطلب ' + (req.number || ''));
  return { ok: true, state: getState() };
}
function createPurchaseOrder(data) {
  data = data || {};
  const perr = periodError(data.date, 'تسجيل أمر توريد');
  if (perr) return { ok: false, error: perr };
  const prepared = Logic.buildPurchaseOrder(getStateInternal(),
    Object.assign({}, data, { id: crypto.randomUUID() }));
  if (prepared.error) return { ok: false, error: prepared.error };
  const doc = prepared.item;
  doc.number = Logic.nextDocNo(getStateInternal(), 'purchaseOrders', 'أمر توريد');
  saveItem('purchase_orders', doc);
  const sup = Logic.byId(getStateInternal().parties, doc.supplierId);
  audit('create', 'purchaseOrder', doc.id,
    doc.number + ' — ' + ((sup && sup.name) || '') + ' — ' +
    Logic.fmt(doc.total) + ' جنيه',
    doc.expectedDate ? 'توريد متوقع ' + doc.expectedDate : '');
  return { ok: true, state: getState(), id: doc.id, number: doc.number };
}
function cancelPurchaseOrder(data) {
  data = data || {};
  const order = readItemById('purchase_orders', data.id);
  if (!order) return { ok: false, error: 'أمر التوريد مش موجود' };
  if (readTable('goods_receipts').some(g => g.orderId === order.id))
    return { ok: false, error: 'أمر التوريد ده استلم منه مواد أصلًا — ما ينفعش يتلغي، والاستلام والمستحق مسجلين' };
  order.status = 'cancelled';
  saveItem('purchase_orders', order);
  audit('cancel', 'purchaseOrder', order.id,
    'إلغاء ' + (order.number || 'أمر توريد'), '');
  return { ok: true, state: getState() };
}
/* إذن استلام: وارد مخزن + مستحق مورد في نفس الـtransaction */
function saveGoodsReceipt(data) {
  data = data || {};
  const existing = data.id
    ? readItemById('goods_receipts', data.id) : null;
  if (data.id && !existing) return { ok: false, error: 'إذن الاستلام مش موجود' };
  const state = getStateInternal();
  if (existing) {
    const guard = Logic.movementDeleteError(state, 'goodsReceipt', existing.id);
    if (guard) return { ok: false, error: guard.replace('احذف', 'عدّل') };
  }
  const gperr = periodError(data.date || (existing && existing.date),
      existing ? 'تعديل إذن استلام' : 'تسجيل إذن استلام') ||
    (existing ? periodError(existing.date, 'تعديل إذن استلام') : null);
  if (gperr) return { ok: false, error: gperr };
  const grOrder = data.orderId ? byIdLocal(state.purchaseOrders, data.orderId) : null;
  if (!data.supplierId && grOrder) data = Object.assign({}, data, { supplierId: grOrder.supplierId });
  if (!data.projectId && grOrder && grOrder.projectId)
    data = Object.assign({}, data, { projectId: grOrder.projectId });
  const grerr = refError(state, 'parties', data.supplierId || (existing && existing.supplierId),
      'مورد إذن الاستلام', { required: true,
        existingId: existing && existing.supplierId === data.supplierId ? data.supplierId : null }) ||
    refError(state, 'projects', data.projectId || (existing && existing.projectId),
      'مشروع إذن الاستلام',
      { existingId: existing && existing.projectId === data.projectId ? data.projectId : null }) ||
    (data.orderId ? refError(state, 'purchaseOrders', data.orderId, 'أمر التوريد') : null);
  if (grerr) return { ok: false, error: grerr };
  const receiptId = existing ? existing.id : crypto.randomUUID();
  const billingId = existing ? existing.billingId : crypto.randomUUID();
  const number = existing ? existing.number
    : Logic.nextDocNo(state, 'goodsReceipts', 'إذن استلام');
  const oldMoves = existing
    ? state.stockMoves.filter(m => m.receiptId === existing.id) : [];
  const stateWithout = existing ? Object.assign({}, state, {
    goodsReceipts: state.goodsReceipts.filter(x => x.id !== existing.id),
    stockMoves: state.stockMoves.filter(m => m.receiptId !== existing.id),
    billings: state.billings.filter(x => x.id !== existing.billingId)
  }) : state;
  const prepared = Logic.prepareGoodsReceipt(stateWithout, Object.assign({}, data, {
    id: receiptId, billingId, number,
    moveIds: (data.lines || []).map((l, i) =>
      (oldMoves[i] && oldMoves[i].id) || crypto.randomUUID())
  }));
  if (prepared.error) return { ok: false, error: prepared.error };
  prepared.receipt.number = number;
  prepared.billing.number = number;
  const oldBilling = existing && existing.billingId
    ? byIdLocal(state.billings, existing.billingId) : null;
  prepared.billing.legacyPaidBaseline = oldBilling ? billingBaselineOf(oldBilling) : 0;
  prepared.billing.paidBaseline = prepared.billing.legacyPaidBaseline;
  prepared.billing.paid = billingPaidTotal(state, prepared.billing);
  transaction(() => {
    if (existing)
      deleteRaw('stock_moves', "json_extract(data,'$.receiptId') = ?", [existing.id]);
    saveItem('goods_receipts', prepared.receipt);
    for (const mv of prepared.moves) saveItem('stock_moves', mv);
    saveItem('billings', prepared.billing);
  });
  const sup = Logic.byId(getStateInternal().parties, prepared.receipt.supplierId);
  audit(existing ? 'update' : 'create', 'goodsReceipt', receiptId,
    number + ' — ' + ((sup && sup.name) || '') + ' — ' +
    Logic.fmt(prepared.receipt.total) + ' جنيه',
    Logic.locationLabel(getStateInternal(), prepared.receipt.locationId) +
    ' بتاريخ ' + prepared.receipt.date);
  return { ok: true, state: getState(), id: receiptId, number };
}


/* ---------- v24: حذف/إلغاء موحد من «كل الحركات» ---------- */
function deleteMovement(data) {
  data = data || {};
  const type = data.type, id = data.id;
  const state0 = getStateInternal();
  let section = Logic.movementSectionOf(type);
  if (type === 'transaction') {
    const tx0 = (state0.transactions || []).find(x => x.id === id);
    if (tx0 && (tx0.kind === 'owner_in' || tx0.kind === 'owner_out')) section = 'owner';
  }
  const user = currentUser();
  let perr = permissionErrorLocal(user, section, 'delete');
  if (!perr && type === 'retentionRelease')
    perr = permissionErrorLocal(user, 'vouchers', 'delete');
  if (perr) return { ok: false, error: perr };
  const err = Logic.movementDeleteError(state0, type, id);
  if (err) return { ok: false, error: err };
  /* فحص فترة محلي إضافي لكل نوع، حتى لو المنطق المشترك اتغير. */
  const tableByType = {
    advance: 'advances', labor: 'labor', guarantee: 'guarantees',
    recurring: 'recurring', check: 'checks', billing: 'billings',
    stockMove: 'stockMoves', purchaseRequest: 'purchaseRequests',
    quotation: 'quotations', goodsReceipt: 'goodsReceipts',
    cashCount: 'cashCounts', retentionRelease: 'retentionReleases'
  };
  const entityByType = {
    advance: 'advance', labor: 'labor', guarantee: 'guarantee',
    recurring: 'recurring', check: 'check', billing: 'billing',
    stockMove: 'stockMove', purchaseRequest: 'purchaseRequest',
    quotation: 'quotation', goodsReceipt: 'goodsReceipt',
    cashCount: 'cashCount', retentionRelease: 'retentionRelease'
  };
  const attachmentTypeByType = {
    advance: 'advance', guarantee: 'guarantee', check: 'check',
    billing: 'billing', goodsReceipt: 'goodsReceipt'
  };
  const targetTable = tableByType[type];
  const target = targetTable ? byIdLocal(state0[targetTable], id) : null;
  if (type === 'advance' && target) {
    const settlements = Array.isArray(target.settlements) ? target.settlements : [];
    if (settlements.length)
      return { ok: false, error: 'السلفة دي عليها تسويات مسجلة — إلغِ التسويات الأول من «كل الحركات» وبعدين احذف السلفة، عشان النقدية والتكلفة ما يختفوش فجأة' };
    const aerr = periodError(target.date, 'حذف سلفة / عهدة');
    if (aerr) return { ok: false, error: aerr };
  }
  if (type === 'advanceSettlement') {
    const adv = byIdLocal(state0.advances, id);
    if (!adv) return { ok: false, error: 'السلفة مش موجودة' };
    const settlements = Array.isArray(adv.settlements) ? adv.settlements : [];
    const removing = data.settlementId
      ? settlements.filter(s => s.id === data.settlementId) : settlements;
    if (!removing.length) return { ok: false, error: 'تسوية السلفة دي مش موجودة' };
    for (const s of removing) {
      const serr = periodError(s.date, 'إلغاء تسوية سلفة');
      if (serr) return { ok: false, error: serr };
    }
  }
  if (target && type !== 'advance') {
    const dateField = type === 'check' ? target.issueDate
      : type === 'guarantee' ? target.issueDate : target.date;
    const derr = periodError(dateField, 'حذف / إلغاء حركة');
    if (derr) return { ok: false, error: derr };
    if (type === 'recurring') {
      const posted = (state0.transactions || []).filter(t => !t.cancelled &&
        t.sourceRef && t.sourceRef.type === 'recurring' && t.sourceRef.id === id);
      if (posted.length)
        return { ok: false, error: 'المصروف المتكرر ده اترحّل بسندات — إلغِ سندات الترحيل الأول أو وقّفه بدل حذفه' };
    }
  }
  if (type === 'transaction')
    return cancelVoucher(id, { reason: data.reason || 'حذف من كل الحركات' });
  if (type === 'budget') return deleteBudget(id);
  if (type === 'boqItem') return deleteBoqItem(id);
  if (type === 'changeOrder') return deleteChangeOrder(id);
  if (type === 'openingEntry') return deleteOpeningEntry(id);
  if (type === 'manualEntry') return deleteManualEntry(id);
  if (type === 'purchaseOrder') return cancelPurchaseOrder({ id });
  let label = 'حركة';
  transaction(() => {
    if (type === 'advanceSettlement') {
      const item = readItemById('advances', id);
      label = 'تسوية سلفة ' + (item.voucherNo || '');
      item.settlements = data.settlementId
        ? (item.settlements || []).filter(s => s.id !== data.settlementId)
        : [];
      syncAdvanceSettled(item);
      saveItem('advances', item);
      return;
    }
    if (type === 'retentionRelease') {
      const rel = readItemById('retention_releases', id);
      label = 'استرداد احتجاز ' + (rel.voucherNo || '');
      const tx = rel.txId
        ? readItemById('transactions', rel.txId) : null;
      if (tx && !tx.cancelled) {
        const r = cancelVoucher(tx.id,
          { reason: data.reason || 'إلغاء استرداد احتجاز من كل الحركات' });
        if (r.ok === false) throw new Error(r.error);
      }
      deleteRaw('retention_releases', 'id = ?', [id], id);
      return;
    }
    const table = tableByType[type];
    const sqlTable = TABLES[table];
    const item = (state0[table] || []).find(x => x.id === id) || {};
    label = item.name || item.number || item.voucherNo || item.description ||
      item.purpose || item.checkNo || type;
    if (type === 'stockMove' && item.billingId) {
      cleanupAttachmentsFor('billing', item.billingId);
      deleteRaw('billings', 'id = ?', [item.billingId], item.billingId);
    }
    if (type === 'goodsReceipt') {
      deleteRaw('stock_moves', "json_extract(data,'$.receiptId') = ?", [id]);
      if (item.billingId) {
        cleanupAttachmentsFor('billing', item.billingId);
        deleteRaw('billings', 'id = ?', [item.billingId], item.billingId);
      }
    }
    if (attachmentTypeByType[type])
      cleanupAttachmentsFor(attachmentTypeByType[type], id);
    deleteRaw(sqlTable, 'id = ?', [id], id);
  });
  flushPendingAttachmentFiles();
  audit(type === 'advanceSettlement' ? 'cancel' : 'delete',
    entityByType[type] || (type === 'advanceSettlement' ? 'advance' : 'transaction'),
    id, label, data.reason ? 'سبب الحذف: ' + data.reason : 'حذف من كل الحركات');
  return { ok: true, state: getState() };
}
function updateRetentionRelease(data) {
  data = data || {};
  const existing = readItemById('retention_releases', data.id);
  if (!existing) return { ok: false, error: 'استرداد الاحتجاز مش موجود' };
  const tx = existing.txId
    ? readItemById('transactions', existing.txId) : null;
  if (!tx || tx.cancelled)
    return { ok: false, error: 'سند الاسترداد ملغي أو مش موجود — سجّل استردادًا جديدًا بدل تعديل الملغي' };
  const perr = periodError(data.date, 'تعديل استرداد احتجاز') ||
    periodError(existing.date, 'تعديل استرداد احتجاز') ||
    periodError(tx.date, 'تعديل استرداد احتجاز');
  if (perr) return { ok: false, error: perr };
  const state = getStateInternal();
  const rerr = refError(state, 'parties', data.partyId || existing.partyId,
      'جهة استرداد الاحتجاز', { required: true,
        existingId: existing.partyId === data.partyId ? data.partyId : null }) ||
    refError(state, 'projects', data.projectId || existing.projectId,
      'مشروع استرداد الاحتجاز', { required: true,
        existingId: existing.projectId === data.projectId ? data.projectId : null }) ||
    refError(state, 'accounts', data.accountId || existing.accountId,
      'حساب استرداد الاحتجاز', { required: true,
        existingId: existing.accountId === data.accountId ? data.accountId : null });
  if (rerr) return { ok: false, error: rerr };
  const stateWithout = Object.assign({}, state, {
    retentionReleases: state.retentionReleases.filter(x => x.id !== existing.id),
    transactions: state.transactions.map(x =>
      x.id === tx.id ? Object.assign({}, x, { cancelled: true }) : x)
  });
  const built = Logic.buildRetentionRelease(stateWithout,
    Object.assign({}, data, { id: existing.id }));
  if (built.error) return { ok: false, error: built.error };
  built.tx.id = tx.id;
  built.tx.voucherNo = tx.voucherNo;
  built.release.txId = tx.id;
  built.release.voucherNo = tx.voucherNo;
  transaction(() => {
    const r = saveVoucher(built.tx, { skipAudit: true, internalSource: true });
    if (r.ok === false) throw new Error(r.error || 'ما اتعدلش الاسترداد');
    saveItem('retention_releases', built.release);
  });
  audit('update', 'retentionRelease', existing.id,
    'استرداد احتجاز — ' + Logic.fmt(built.release.amount) +
    ' جنيه — سند ' + tx.voucherNo, 'بتاريخ ' + built.release.date);
  return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
}
function savePurchaseOrder(data) {
  data = data || {};
  const existing = readItemById('purchase_orders', data.id);
  if (!existing) return { ok: false, error: 'أمر التوريد مش موجود' };
  if (!Logic.isDateStr(String(data.date || '').slice(0, 10)))
    return { ok: false, error: 'اكتب تاريخ صحيح لأمر التوريد' };
  if (data.expectedDate &&
      !Logic.isDateStr(String(data.expectedDate).slice(0, 10)))
    return { ok: false, error: 'تاريخ التوريد المتوقع مش صحيح' };
  const perr = periodError(data.date, 'تعديل أمر توريد') ||
    periodError(existing.date, 'تعديل أمر توريد');
  if (perr) return { ok: false, error: perr };
  const item = Object.assign({}, existing, {
    date: String(data.date).slice(0, 10),
    expectedDate: data.expectedDate ? String(data.expectedDate).slice(0, 10) : null,
    note: String(data.note || '').trim()
  });
  saveItem('purchase_orders', item);
  audit('update', 'purchaseOrder', item.id,
    (item.number || 'أمر توريد') + ' — ' + Logic.fmt(item.total) + ' جنيه',
    'تعديل تاريخ/ملحوظة من كل الحركات');
  return { ok: true, state: getState(), id: item.id, number: item.number };
}

/* ---------- المرحلة 3 (v13): مرفقات وإقفال وقيود افتتاحية ---------- */
function attachmentsDir() {
  const dir = path.join(path.dirname(dbPath), 'attachments');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
const attachmentLabel = (a) => 'مرفق «' + (a.name || '') + '»';
function addAttachment(data) {
  data = data || {};
  if (!Logic.ATTACHMENT_ENTITY_TYPES.includes(data.entityType))
    return { ok: false, error: 'المرفق لازم يتربط بسجل معروف في البرنامج' };
  const table = ({ project:'projects', billing:'billings', transaction:'transactions',
    party:'parties', check:'checks', advance:'advances', guarantee:'guarantees',
    goodsReceipt:'goods_receipts', purchaseOrder:'purchase_orders' })[data.entityType];
  if (!rowExistsById(table, data.entityId))
    return { ok: false, error: 'السجل اللي هترفق عليه الملف مش موجود' };
  const b64 = String(data.dataBase64 || '').replace(/\s/g, '');
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0)
    return { ok: false, error: 'الملف وصل تالف أو ناقص — جرّب ترفعه تاني' };
  const buf = Buffer.from(b64, 'base64');
  const meta = {
    id: crypto.randomUUID(), entityType: data.entityType, entityId: data.entityId,
    name: String(data.name || '').trim(), mime: String(data.mime || '').toLowerCase(),
    size: buf.length, createdAt: new Date().toISOString(), createdBy: actorName()
  };
  const err = Logic.validateAttachmentMeta(meta, Logic.ATTACHMENT_MAX_BYTES);
  if (err) return { ok: false, error: err };
  if (Number(data.size) && Number(data.size) !== buf.length)
    return { ok: false, error: 'الملف وصل ناقص — جرّب ترفعه تاني' };
  meta.storedName = meta.id + '.' + Logic.ATTACHMENT_MIMES[meta.mime];
  const file = safeAttachmentPath(meta.storedName);
  if (!file) return { ok: false, error: 'اسم تخزين المرفق مش آمن — المرفق ما اتحفظش' };
  fs.writeFileSync(file, buf);
  try { saveItem('attachments', meta); }
  catch (e) {
    try { fs.unlinkSync(file); } catch (e2) {}
    throw e;
  }
  audit('attachment_add', 'attachment', meta.id, attachmentLabel(meta),
    'على ' + (Logic.AUDIT_ENTITY_LABELS[data.entityType] || data.entityType));
  return { ok: true, state: getState(), attachmentId: meta.id };
}
function openAttachment(id) {
  const meta = readItemById('attachments', id);
  if (!meta) return { ok: false, error: 'المرفق مش موجود' };
  if (!attachmentEntityExists(getStateInternal(), meta))
    return { ok: false, error: 'المرفق ده سجله الأصلي اتحذف — مش هيتفتح ولا هيتصدّر في النسخ الاحتياطية' };
  const file = meta.storedName ? safeAttachmentPath(meta.storedName) : null;
  if (!file || !fs.existsSync(file))
    return { ok: false, error: 'ملف المرفق نفسه مش موجود على الجهاز (يمكن النسخة الاحتياطية اللي اترجعت ما كانش فيها الملفات) — ارفعه تاني' };
  return { ok: true, name: meta.name, mime: meta.mime,
    dataBase64: fs.readFileSync(file).toString('base64') };
}
function deleteAttachment(id) {
  const meta = readItemById('attachments', id);
  if (!meta) return { ok: false, error: 'المرفق مش موجود' };
  const file = meta.storedName ? safeAttachmentPath(meta.storedName) : null;
  deleteRaw('attachments', 'id = ?', [id], id);
  if (file) {
    try { fs.unlinkSync(file); } catch (e) { /* الملف مش موجود أصلًا */ }
  }
  audit('attachment_delete', 'attachment', id, attachmentLabel(meta), '');
  return { ok: true, state: getState() };
}

/* إقفال/فتح الفترة (وضع المحاسب): لو في باسورد فتح متعيّن لازم
 * يتكتب، وكل قفل وفتح بيتسجل في سجل التدقيق */
function verifyOpenPasswordIfSet(password) {
  const stored = getSetting('openPasswordHash');
  if (!stored) return true;
  return verifyPassword(password || '', stored);
}
/* تحقق باسورد الفتح للفترة مع قفل مؤقت عند التكرار الغلط */
function periodPasswordError(password, wrongMsg) {
  return guardedPasswordError('period-open', 'باسورد الفتح (الفترة)',
    password, getSetting('openPasswordHash'), wrongMsg);
}
function closePeriod(data) {
  data = data || {};
  if (!Logic.isDateStr(String(data.date || '')))
    return { ok: false, error: 'اختار تاريخ إقفال صحيح' };
  const pwErr = periodPasswordError(data.password,
    'باسورد الفتح غلط — الفترة ما اتقفلتش');
  if (pwErr) return { ok: false, error: pwErr };
  const prev = getSetting('closedThrough') || '';
  if (prev && data.date < prev)
    return { ok: false, error: 'الفترة مقفلة أصلًا لحد ' + prev + ' — الإقفال ما يرجعش لورا. افتح الفترة الأول بباسورد الفتح لو لازم' };
  setSetting('closedThrough', data.date);
  audit('period_close', 'period', null,
    'إقفال الفترة لحد ' + data.date, prev ? 'كان مقفل لحد ' + prev : '');
  return { ok: true, state: getState(), closedThrough: data.date,
    previousClosedThrough: prev };
}
/* فتح الفترة (26.0.4): افتراضيًا فتح الكل للتوافق، أو فتح شهر/
 * شهور أخيرة بس (data.months=1)، أو الرجوع بالإقفال لتاريخ أقدم
 * (data.openThrough = آخر تاريخ يفضل مقفل)، أو فتح من تاريخ
 * (data.openFrom = أول تاريخ مفتوح) — من غير مسح الإقفال كله. */
function monthEndBefore(closedThrough, months) {
  const [y, m] = closedThrough.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - months + 1, 0)); // آخر يوم قبل شهر الإقفال بـmonths
  return d.toISOString().slice(0, 10);
}
function openPeriod(data) {
  data = data || {};
  const pwErr = periodPasswordError(data.password,
    'باسورد الفتح غلط — الفترة لسه مقفلة');
  if (pwErr) return { ok: false, error: pwErr };
  const prev = getSetting('closedThrough') || '';
  if (!prev) return { ok: false, error: 'مفيش فترة مقفلة أصلًا' };
  let next = '';
  let mode = 'all';
  let detail = 'فتح كامل';
  const target = data.openThrough || data.newClosedThrough ||
    data.closedThrough || '';
  if (data.openFrom) {
    if (!Logic.isDateStr(String(data.openFrom)))
      return { ok: false, error: 'اختار تاريخ بداية فتح صحيح' };
    const d = new Date(String(data.openFrom) + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    next = d.toISOString().slice(0, 10);
    mode = 'openFrom';
    detail = 'فتح من ' + data.openFrom;
    if (next >= prev)
      return { ok: false, error: 'تاريخ بداية الفتح لازم يكون جوه الفترة المقفلة لحد ' + prev + ' أو قبلها — اختار تاريخ أقدم' };
  } else if (target) {
    if (!Logic.isDateStr(String(target)))
      return { ok: false, error: 'اختار تاريخ صحيح يفضل الإقفال لحد عنده' };
    if (String(target) >= prev)
      return { ok: false, error: 'الإقفال مقفل أصلًا لحد ' + prev + ' — اختار تاريخ أقدم منه عشان تفتح اللي بعده بس، أو افتح الكل' };
    next = String(target);
    mode = 'openThrough';
    detail = 'الإقفال رجع لحد ' + next + ' واللي بعده اتفتح';
  } else if (data.months !== undefined && data.months !== null &&
             data.months !== '') {
    const months = Number(data.months);
    if (!Number.isInteger(months) || months < 1 || months > 120)
      return { ok: false, error: 'عدد الشهور المطلوب فتحها لازم يكون من 1 ل120' };
    next = monthEndBefore(prev, months);
    mode = 'months';
    detail = 'فتح آخر ' + months + (months === 1 ? ' شهر مقفل' : ' شهور مقفلة');
  }
  setSetting('closedThrough', next);
  audit('period_open', 'period', null,
    'فتح الفترة اللي كانت مقفلة لحد ' + prev,
    detail + (next ? ' — الإقفال بقى لحد ' + next : ' — مفيش إقفال دلوقتي'));
  return { ok: true, state: getState(), closedThrough: next,
    previousClosedThrough: prev, mode };
}

/* قيود افتتاحية (وضع المحاسب): متوازنة إجباريًا وتدخل الميزان */
function saveOpeningEntry(item) {
  item = item || {};
  const existing = item.id
    ? readItemById('opening_entries', item.id) : null;
  const err = Logic.validateOpeningEntry(item, getStateInternal());
  if (err) return { ok: false, error: err };
  const perr = periodError(item.date, 'تسجيل قيد افتتاحي') ||
    (existing ? periodError(existing.date, 'تعديل قيد افتتاحي') : null);
  if (perr) return { ok: false, error: perr };
  if (!item.id) item.id = crypto.randomUUID();
  if (!item.voucherNo) {
    const max = readTable('opening_entries').reduce((m, e) => {
      const n = parseInt(String(e.voucherNo || '').split('-').pop(), 10);
      return Number.isFinite(n) ? Math.max(m, n) : m;
    }, 0);
    item.voucherNo = 'افتتاحي-' + String(max + 1).padStart(3, '0');
  }
  item.lines = item.lines.map(l => ({
    code: String(l.code), debit: Logic.money(l.debit), credit: Logic.money(l.credit)
  }));
  saveItem('opening_entries', item);
  audit('opening_save', 'openingEntry', item.id,
    'قيد افتتاحي ' + item.voucherNo + ' بتاريخ ' + item.date,
    item.description || '');
  return { ok: true, state: getState() };
}
function deleteOpeningEntry(id) {
  const item = readItemById('opening_entries', id);
  if (!item) return { ok: false, error: 'القيد الافتتاحي مش موجود' };
  const perr = periodError(item.date, 'حذف قيد افتتاحي');
  if (perr) return { ok: false, error: perr };
  deleteRaw('opening_entries', 'id = ?', [id], id);
  audit('opening_delete', 'openingEntry', id,
    'قيد افتتاحي ' + (item.voucherNo || '') + ' بتاريخ ' + item.date, '');
  return { ok: true, state: getState() };
}

/* دليل حسابات قابل للتحرير + قيود يدوية (v23، وضع المحاسب) */
function saveChartAccount(item) {
  item = item || {};
  const rows = readTable('chart_accounts');
  const existing = rows.find(x => x.id === item.id) ||
    rows.find(x => String(x.code) === String(item.code || '').trim()) ||
    (item.system ? { code: String(item.code).trim() } : null);
  const err = Logic.validateChartAccount(getStateInternal(), item, existing);
  if (err) return { ok: false, error: err };
  if (closedThroughValue() && existing && existing.id &&
      (String(existing.name || '') !== String(item.name || '').trim() ||
       String(existing.type || '') !== String(item.type || '') ||
       (existing.active !== false) !== (item.active !== false)))
    return { ok: false, error: 'الفترة لحد ' + closedThroughValue() + ' مقفلة — تغيير اسم / نوع / حالة حساب في الدليل هيغيّر تقارير الفترة المقفلة. المحاسب يفتح الفترة الأول لو لازم' };
  const rec = { id: existing ? existing.id : (item.id || crypto.randomUUID()),
    code: String(item.code).trim(), name: String(item.name).trim(),
    type: item.type, parentCode: String(item.parentCode || '').trim(),
    notes: String(item.notes || '').trim(), active: item.active !== false };
  saveItem('chart_accounts', rec);
  audit('chart_save', 'chartAccount', rec.id,
    'حساب دليل ' + rec.code + ' — ' + rec.name,
    (existing ? 'تعديل' : 'إضافة') + (rec.active ? '' : ' — معطّل'));
  return { ok: true, state: getState() };
}
function deleteChartAccount(code) {
  if (closedThroughValue())
    return { ok: false, error: 'الفترة لحد ' + closedThroughValue() + ' مقفلة — حذف حساب من الدليل هيغيّر تقاريرها. المحاسب يفتح الفترة الأول لو لازم' };
  const err = Logic.chartAccountDeleteError(getStateInternal(), code);
  if (err) return { ok: false, error: err };
  const item = readTable('chart_accounts').find(x => String(x.code) === String(code));
  if (item) deleteRaw('chart_accounts', 'id = ?', [item.id], item.id);
  audit('chart_delete', 'chartAccount', item ? item.id : null,
    'حذف حساب دليل ' + code + (item ? ' — ' + item.name : ''), '');
  return { ok: true, state: getState() };
}
function saveManualEntry(item) {
  item = item || {};
  const existing = item.id
    ? readItemById('manual_entries', item.id) : null;
  const err = Logic.validateManualEntry(item, getStateInternal());
  if (err) return { ok: false, error: err };
  const perr = periodError(item.date, existing ? 'تعديل قيد يدوي' : 'تسجيل قيد يدوي') ||
    (existing ? periodError(existing.date, 'تعديل قيد يدوي') : null);
  if (perr) return { ok: false, error: perr };
  if (!item.id) item.id = crypto.randomUUID();
  if (!item.voucherNo) {
    const max = readTable('manual_entries').reduce((m, e) => {
      const n = parseInt(String(e.voucherNo || '').split('-').pop(), 10);
      return Number.isFinite(n) ? Math.max(m, n) : m;
    }, 0);
    item.voucherNo = 'يدوي-' + String(max + 1).padStart(3, '0');
  }
  item.description = String(item.description || '').trim();
  item.lines = item.lines.map(l => ({
    code: String(l.code), debit: Logic.money(l.debit), credit: Logic.money(l.credit)
  }));
  saveItem('manual_entries', item);
  audit('manual_save', 'manualEntry', item.id,
    'قيد يدوي ' + item.voucherNo + ' بتاريخ ' + item.date, item.description || '');
  return { ok: true, state: getState() };
}
function deleteManualEntry(id) {
  const item = readItemById('manual_entries', id);
  if (!item) return { ok: false, error: 'القيد اليدوي مش موجود' };
  const perr = periodError(item.date, 'حذف قيد يدوي');
  if (perr) return { ok: false, error: perr };
  deleteRaw('manual_entries', 'id = ?', [id], id);
  audit('manual_delete', 'manualEntry', id,
    'قيد يدوي ' + (item.voucherNo || '') + ' بتاريخ ' + item.date, '');
  return { ok: true, state: getState() };
}

/* ---------- نسخة مشفرة بباسورد (v13) ----------
 * AES-256-GCM بمفتاح PBKDF2-SHA256 (210 ألف تكرار، ملح 16 بايت،
 * IV ‏12 بايت) — نفس صيغة نسخة المتصفح بالظبط. الباسورد الغلط
 * يفشل في فك التشفير (GCM authentication) وما بيترجعش أي بيانات. */
function deriveBackupKey(password, salt) {
  return crypto.pbkdf2Sync(String(password), salt,
    Logic.ENCRYPTED_BACKUP.iterations, 32, 'sha256');
}
function encryptBackupJson(plainJson, password, opts) {
  opts = opts || {};
  /* نسخة مشفرة صريحة جديدة: حد أدنى موحد 6. نسخ الأمان الداخلية
   * (قبل مسح/استرجاع) بباسورد قديم قصير تفضل تتشفر بيه حتى لا
   * تبقى صريحة — opts.allowLegacyPassword للاستدعاءات الداخلية بس. */
  if (!opts.allowLegacyPassword) {
    const perr = passwordPolicyError(password, 'باسورد النسخة المشفرة');
    if (perr) return { ok: false, error: perr +
      ' — وخليه في مكان آمن، من غيره النسخة ما تتفتحش' };
  } else if (!password) {
    return { ok: false, error: 'باسورد النسخة المشفرة ناقص' };
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveBackupKey(password, salt), iv);
  const enc = Buffer.concat([cipher.update(plainJson, 'utf8'), cipher.final()]);
  const data = Buffer.concat([enc, cipher.getAuthTag()]);
  return { ok: true, json: JSON.stringify({
    app: 'construction-erp', encrypted: true, version: Logic.BACKUP_VERSION,
    kdf: Logic.ENCRYPTED_BACKUP.kdf, iterations: Logic.ENCRYPTED_BACKUP.iterations,
    cipher: Logic.ENCRYPTED_BACKUP.cipher,
    salt: salt.toString('base64'), iv: iv.toString('base64'),
    data: data.toString('base64'), exportedAt: new Date().toISOString()
  }, null, 2) };
}
function decryptBackupJson(parsed, password) {
  const werr = Logic.validateEncryptedWrapper(parsed);
  if (werr) return { ok: false, error: werr };
  if (!password)
    return { ok: false, error: 'النسخة دي مشفرة بباسورد — اكتب باسوردها عشان تتفتح' };
  try {
    const salt = Buffer.from(parsed.salt, 'base64');
    const iv = Buffer.from(parsed.iv, 'base64');
    const raw = Buffer.from(parsed.data, 'base64');
    const tag = raw.subarray(raw.length - 16);
    const enc = raw.subarray(0, raw.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm',
      deriveBackupKey(password, salt), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    return { ok: true, json: plain };
  } catch (e) {
    return { ok: false, error: 'باسورد النسخة المشفرة غلط (أو الملف تالف) — ما اترجعش أي بيانات' };
  }
}

/* ---------- مسح ونسخ احتياطي ---------- */
function wipeAll(wipePassword) {
  const stored = getSetting('wipePasswordHash');
  const pwErr = guardedPasswordError('wipe', 'باسورد المسح',
    wipePassword, stored, 'باسورد المسح غلط، ما اتمسحش حاجة');
  if (pwErr) return { ok: false, error: pwErr };
  /* نسخة ما قبل المسح تتشفر بباسورد المسح نفسه لو متعيّن، فلا
   * تبقى نسخة صريحة كاملة بعد مسح البيانات. من غير باسورد مسح
   * ترجع النسخة موسومة بتحذير صريح في النتيجة والملف. */
  const bak = autoBackup('pre-wipe',
    stored && wipePassword
      ? { password: wipePassword, allowLegacyPassword: true } : {});
  if (!bak.ok) return { ok: false, error: bak.error };
  transaction(() => {
    for (const table of Object.values(TABLES)) deleteRaw(table);
    deleteRaw('journal');
    clearCompletedSubmissions();
  });
  try {
    const dir = attachmentsDir();
    for (const f of fs.readdirSync(dir)) {
      const file = safeAttachmentPath(f);
      if (file && fs.statSync(file).isFile()) fs.unlinkSync(file);
    }
  } catch (e) { /* مجلد المرفقات مش موجود */ }
  setSetting('closedThrough', '');
  setSetting('lastBackupAt', '');
  setSetting('lastScheduledBackupAt', '');
  setSetting('lastScheduledBackupPath', '');
  setSetting('lastScheduledBackupError', '');
  setSetting('lastScheduledBackupEncrypted', '');
  setSetting('backupSetupState', 'pending');
  setSetting('uiModeNoticeSeen', '1');
  setSetting('lastExternalBackupAt', '');
  setSetting('lastExternalBackupEncrypted', '0');
  sessionBackupPassword = '';
  setSetting(LOGIN_ATTEMPTS_KEY, '{}');
  invalidateStateCache();
  saveAppUsers([]);
  currentUserId = 'admin';
  audit('wipe', 'data', null, 'مسح كل البيانات',
    'نسخة أمان قبل المسح: ' + (bak.name || '') +
    (bak.encrypted ? ' (مشفرة بباسورد المسح)' : ' — ' + PLAIN_BACKUP_WARNING));
  return { ok: true, state: getState(), backupPath: bak.path,
    backupName: bak.name, encrypted: !!bak.encrypted,
    warning: bak.warning || (bak.encrypted ? '' : PLAIN_BACKUP_WARNING) };
}

/* ---------- نسخ أمان تلقائية ---------- */
const BACKUP_KEEP = 10;
const IMPORTANT_BACKUP_KEEP = 10;
const IMPORTANT_BACKUP_RE =
  /^backup-\d{8}-\d{6}-(pre-wipe|pre-import|pre-v26-migration|pre-[a-z-]*import)(-\d+)?\.json$/;
function backupsDir() {
  const dir = path.join(path.dirname(dbPath), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function backupStamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  const x = d || new Date();
  return x.getFullYear() + p(x.getMonth() + 1) + p(x.getDate()) + '-' +
    p(x.getHours()) + p(x.getMinutes()) + p(x.getSeconds());
}
/* كتابة ذرية: ملف مؤقت في نفس المجلد + fsync + rename + fsync
 * للمجلد، فانقطاع الكهرباء لا يترك نسخة ناقصة باسم نسخة سليمة. */
function writeFileAtomic(file, content) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, '.tmp-' + process.pid + '-' +
    crypto.randomUUID() + '.json');
  let fd = null;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = null;
    fs.renameSync(tmp, file);
    try {
      const dfd = fs.openSync(dir, 'r');
      try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); }
    } catch (e) { /* بعض الأنظمة لا تدعم fsync للمجلد */ }
  } catch (err) {
    if (fd !== null) { try { fs.closeSync(fd); } catch (e) {} }
    try { fs.unlinkSync(tmp); } catch (e) {}
    throw err;
  }
}
function uniqueBackupName(dir, reason) {
  const base = 'backup-' + backupStamp() + '-' + (reason || 'manual');
  let name = base + '.json';
  for (let i = 2; fs.existsSync(path.join(dir, name)); i++)
    name = base + '-' + i + '.json';
  return name;
}
/* تدوير منفصل: 10 نسخ عادية + 10 مهمة (قبل مسح/استرجاع/ترحيل)،
 * فالنسخ اليومية لا تطرد نسخة ما قبل المسح بسرعة أبدًا. */
function rotateBackups(dir) {
  const files = fs.readdirSync(dir)
    .filter(f => /^backup-\d{8}-\d{6}-.+\.json$/.test(f)).sort();
  const important = files.filter(f => IMPORTANT_BACKUP_RE.test(f));
  const normal = files.filter(f => !IMPORTANT_BACKUP_RE.test(f));
  for (const [list, keep] of [[normal, BACKUP_KEEP],
                              [important, IMPORTANT_BACKUP_KEEP]]) {
    while (list.length > keep) {
      try { fs.unlinkSync(path.join(dir, list.shift())); }
      catch (e) { break; }
    }
  }
}
function autoBackup(reason, opts) {
  opts = opts || {};
  try {
    const dir = backupsDir();
    const name = uniqueBackupName(dir, reason || 'manual');
    const file = path.join(dir, name);
    const exported = exportBackup(opts);
    let json = exported.json;
    let encrypted = false;
    const backupPassword = opts.password ||
      (!opts.plain && Logic.backupScheduleOf(settingsState()).encrypt &&
       sessionBackupPassword ? sessionBackupPassword : '');
    if (backupPassword) {
      const enc = encryptBackupJson(json, backupPassword,
        { allowLegacyPassword: !!opts.allowLegacyPassword || !opts.password });
      if (!enc.ok) return enc;
      json = enc.json;
      encrypted = true;
    }
    writeFileAtomic(file, json);
    setSetting('lastBackupAt', new Date().toISOString());
    rotateBackups(dir);
    return { ok: true, path: file, name: name, encrypted,
      warning: encrypted ? 'النسخة مشفرة بباسورد فتح المدير الحالي — لو غيّرته احتفظ بالقديم لفتح النسخ القديمة' : PLAIN_BACKUP_WARNING,
      orphanedAttachments: exported.orphanedAttachments || 0 };
  } catch (err) {
    return { ok: false, error: 'ما قدرتش أعمل نسخة الأمان التلقائية (' + String(err && err.message || err) + '). العملية وقفت عشان بياناتك ما تضيعش.' };
  }
}

/* نسخة مجدولة (v13): يومي/أسبوعي من الإعدادات، في مجلد يختاره
 * المستخدم أو الافتراضي backups/scheduled جنب بيانات البرنامج.
 * بتتعمل عند فتح البرنامج لو مستحقة، وآخر نسخة بتتسجل عشان
 * تنبيه الرئيسية. */
function runScheduledBackupIfDue(forceOrOpts) {
  const opts = forceOrOpts && typeof forceOrOpts === 'object' ? forceOrOpts : {};
  const force = !!(opts.force || forceOrOpts === true);
  const user = currentUser();
  if (force && user && user.role !== 'admin' &&
      !userCanLocal(user, 'settings', 'export'))
    return { ok: false, error: permissionErrorLocal(user, 'settings', 'export') };
  if (opts.password) {
    const pwErr = passwordPolicyError(opts.password, 'باسورد النسخة المشفرة');
    if (pwErr) return { ok: false, error: pwErr };
  }
  const settings = settingsState();
  const schedule = Logic.backupScheduleOf(settings);
  if (!force && schedule.mode === 'off') return { ok: true, due: false };
  if (!force && !Logic.scheduledBackupDue(settings, Logic.localDate()))
    return { ok: true, due: false };
  /* 26.1.4: التشفير المفعّل لا يتحول صامتًا لنسخة عادية. قبل
   * دخول المدير أو من غير باسورد فتحه في الجلسة تتأجل النسخة
   * وتبقى مستحقة، ولا يتغير lastScheduledBackupAt. الفرض اليدوي
   * بباسورد صريح مسموح، والاختيار الصريح encrypt=false يبقى كما
   * اختاره المدير مع تحذيره، لكن بعد دخوله هو لا قبل الدخول. */
  const hasOpenPassword = !!getSetting('openPasswordHash');
  /* 26.1.5: غياب باسورد الفتح أصلًا لا يوقف النسخ المجدولة للأبد.
   * تتعمل غير مشفرة مع تحذير ثابت يطلب تعيين باسورد، بدل تأجيل
   * صامت يضيّع الحماية كلها. أما وجود باسورد فالتشفير المفعّل
   * ينتظر دخول المدير ولا يخرج عاديًا أبدًا. */
  const plainBecauseNoPassword = schedule.encrypt && !hasOpenPassword &&
    !opts.password;
  const noPasswordWarning = 'النسخة المجدولة اتعملت غير مشفرة لأن باسورد فتح المدير مش متعيّن أصلًا — عيّن باسورد فتح من الإعدادات عشان النسخ الجاية تتشفر';
  if (!user || user.role !== 'admin') {
    if (force) return { ok: false,
      error: 'النسخة المجدولة للمدير الرئيسي بس — سجّل دخولك كمدير الأول',
      due: true, deferred: true, deferredReason: 'waiting-admin-login',
      state: getState() };
    if (!plainBecauseNoPassword)
      return { ok: true, due: true, deferred: true,
        deferredReason: 'waiting-admin-login', state: getState() };
  }
  if (schedule.encrypt && hasOpenPassword && !opts.password &&
      !sessionBackupPassword) {
    const msg = 'النسخة المجدولة مستحقة لكنها مؤجلة: التشفير مفعّل وباسورد فتح المدير مش متاح في الجلسة دي. سجّل دخولك بباسورد المدير أو عيّنه من الإعدادات، ومش هتتعمل نسخة غير مشفرة بدلها';
    try { setSetting('lastScheduledBackupError', msg); } catch (e) {}
    return force
      ? { ok: false, due: true, deferred: true,
          deferredReason: 'waiting-encryption-password', error: msg,
          state: getState() }
      : { ok: true, due: true, deferred: true,
          deferredReason: 'waiting-encryption-password',
          warning: msg, state: getState() };
  }
  try {
    const dir = schedule.folder
      ? schedule.folder
      : path.join(backupsDir(), 'scheduled');
    fs.mkdirSync(dir, { recursive: true });
    const name = uniqueBackupName(dir, 'scheduled');
    const file = path.join(dir, name);
    const exported = exportBackup();
    let json = exported.json;
    let encrypted = false;
    const backupPassword = opts.password ||
      (schedule.encrypt && sessionBackupPassword ? sessionBackupPassword : '');
    if (backupPassword) {
      const enc = encryptBackupJson(json, backupPassword,
        { allowLegacyPassword: !opts.password });
      if (!enc.ok) return enc;
      json = enc.json;
      encrypted = true;
    }
    writeFileAtomic(file, json);
    const keep = Logic.normalizeBackupKeep(schedule.keep);
    const scheduledFiles = fs.readdirSync(dir)
      .filter(f => /^backup-\d{8}-\d{6}-scheduled(-\d+)?\.json$/.test(f)).sort();
    while (scheduledFiles.length > keep) {
      try { fs.unlinkSync(path.join(dir, scheduledFiles.shift())); } catch (e) { break; }
    }
    const nowIso = new Date().toISOString();
    setSetting('lastBackupAt', nowIso);
    setSetting('lastScheduledBackupAt', nowIso);
    setSetting('lastScheduledBackupPath', file);
    setSetting('lastScheduledBackupError', '');
    setSetting('lastScheduledBackupEncrypted', encrypted ? '1' : '0');
    if (schedule.folder) {
      setSetting('lastExternalBackupAt', nowIso);
      setSetting('lastExternalBackupEncrypted', encrypted ? '1' : '0');
    }
    audit('backup', 'backup', null, 'نسخة احتياطية مجدولة (' +
      (schedule.mode === 'weekly' ? 'أسبوعية' : 'يومية') + ')',
      file + (encrypted ? ' — مشفرة بباسورد'
        : ' — ' + (plainBecauseNoPassword ? noPasswordWarning
          : PLAIN_BACKUP_WARNING)));
    const canSeeBackup = !user || user.role === 'admin' ||
      userCanLocal(user, 'settings', 'export');
    return { ok: true, due: true,
      backupPath: canSeeBackup ? file : undefined,
      backupName: canSeeBackup ? name : undefined,
      encrypted, plainBecauseNoPassword,
      warning: encrypted ? 'النسخة المجدولة مشفرة بباسورد فتح المدير الحالي'
        : (plainBecauseNoPassword ? noPasswordWarning
          : PLAIN_BACKUP_WARNING),
      state: getState() };
  } catch (err) {
    const msg = 'ما قدرتش أعمل النسخة المجدولة (' +
      String(err && err.message || err) + ') — راجع مجلد النسخ في الإعدادات';
    try { setSetting('lastScheduledBackupError', msg); } catch (e) {}
    return { ok: false, error: msg };
  }
}

/* النسخة الاحتياطية تشمل: كل الجداول (بما فيها المرفقات بملفاتها
 * base64 وسجل التدقيق والقيود الافتتاحية) والقيود المحفوظة
 * والإعدادات غير الحساسة (إقفال الفترة/الجدولة/أسعار العملات).
 * ما تشملش: باسوردات الفتح/المسح (لا hashes ولا نص) — بعد
 * الاسترجاع باسوردات الجهاز الحالي تفضل زي ما هي. */
function exportBackup(opts) {
  opts = opts || {};
  const state = getStateInternal(opts);
  delete state.settings.hasOpenPassword;
  delete state.settings.hasWipePassword;
  delete state.settings.users;
  delete state.settings.currentUser;
  delete state.settings.autoBackupWarning;
  delete state.settings.persistFailed;
  delete state.settings.persistErrorAt;
  delete state.settings.storageBlocked;
  delete state.settings.browserStorage;
  delete state.settings.attachmentMaxBytes;
  delete state.settings.lastMigrationError;
  delete state.settings.loginAttempts; // عدادات القفل لا تُصدّر أبدًا
  delete state.settings.backupSchedule;
  delete state.settings.backupSetupState;
  delete state.settings.lastBackupAt;
  delete state.settings.lastScheduledBackupAt;
  delete state.settings.lastScheduledBackupPath;
  delete state.settings.lastScheduledBackupError;
  delete state.settings.lastExternalBackupAt;
  delete state.settings.lastExternalBackupEncrypted;
  delete state.settings.scheduledBackupEncrypted;
  delete state.settings.autoBackupEncrypted;
  delete state.settings.lastScheduledBackupEncrypted;
  delete state.settings.lastIntegrityCheck;
  for (const b of state.billings || []) {
    b.paidBaseline = billingBaselineOf(b);
    b.legacyPaidBaseline = b.paidBaseline;
    b.paid = billingPaidTotal(state, b);
  }
  let orphanedAttachments = 0;
  let missingAttachments = 0;
  state.attachments = readTable('attachments').filter(a => {
    if (attachmentEntityExists(state, a)) return true;
    orphanedAttachments++;
    return false;
  }).map(a => {
    const copy = Object.assign({}, a);
    delete copy.orphaned;
    const file = a.storedName ? safeAttachmentPath(a.storedName) : null;
    copy.storedName = file ? path.basename(file) : null;
    if (file && fs.existsSync(file)) {
      copy.dataBase64 = fs.readFileSync(file).toString('base64');
      delete copy.missing;
    } else {
      copy.missing = true;
      missingAttachments++;
    }
    return copy;
  });
  const warnings = [PLAIN_BACKUP_WARNING];
  if (orphanedAttachments)
    warnings.push('اتستبعد ' + orphanedAttachments +
      ' مرفق يتيم سجله الأصلي محذوف، عشان النسخة تترجع سليمة');
  if (missingAttachments)
    warnings.push(missingAttachments + ' مرفق ملفه مش موجود على الجهاز واتحفظت بياناته بس');
  return { ok: true, encrypted: false, warning: PLAIN_BACKUP_WARNING,
    warnings, orphanedAttachments, missingAttachments,
    json: JSON.stringify({
      app: 'construction-erp', version: Logic.BACKUP_VERSION,
      schema: Logic.BACKUP_VERSION, dataSchemaVersion: V26_SCHEMA_VERSION,
      encrypted: false,
      security: { encrypted: false, warning: PLAIN_BACKUP_WARNING },
      warnings,
      exportedAt: new Date().toISOString(), state }, null, 2) };
}
function importBackup(json, password) {
  let parsed;
  try { parsed = JSON.parse(json); } catch (e) { return { ok: false, error: 'ملف النسخة الاحتياطية مش JSON صالح (الملف تالف أو مش نسخة من البرنامج)' }; }
  if (Logic.isEncryptedBackup(parsed)) {
    const dec = decryptBackupJson(parsed, password);
    if (!dec.ok) return dec;
    try { parsed = JSON.parse(dec.json); }
    catch (e) { return { ok: false, error: 'النسخة المشفرة اتفتحت بس محتواها مش صالح' }; }
  }
  /* مرفقات يتيمة/غير آمنة في نسخ قديمة تُنظّف قبل التحقق، حتى لا
   * تفسد استرجاع نسخة سليمة في باقي بياناتها. */
  const parsedState = parsed && typeof parsed === 'object'
    ? (parsed.state && typeof parsed.state === 'object' ? parsed.state : parsed) : null;
  const importWarnings = parsedState && Array.isArray(parsedState.attachments)
    ? sanitizeImportedAttachments(parsedState) : [];
  /* إصلاح baseline من paid الأصلي قبل validateImportBackup الذي
   * يطبّع الحالة (Logic.normalize) — لا يُصفّر paid قبلها أبدًا. */
  if (parsedState) {
    const repair = repairBillingPaidBaselines(parsedState);
    for (const w of repair.warnings || [])
      if (!importWarnings.includes(w)) importWarnings.push(w);
  }
  // تحقق كامل قبل أي مسح — نفس المدقق المشترك للنسختين (shared/logic.js)
  const check = Logic.validateImportBackup(parsed);
  if (!check.ok) {
    const extra = check.errors && check.errors.length > 1
      ? ' (+' + (check.errors.length - 1) + ' مشاكل تانية في الملف)' : '';
    return { ok: false, error: check.event + extra, errors: check.errors };
  }
  const state = check.state;
  Logic.ensurePartyCodes(state.parties || []); // نسخ v9 والأقدم بلا أكواد: تتولد هنا
  const migrated = migrateStateV26(state); // نسخ v25 والأقدم: legacy/baseline/billingId بلا خصم رجعي
  for (const w of migrated.warnings || [])
    if (!importWarnings.includes(w)) importWarnings.push(w);
  for (const w of check.warnings || [])
    if (!importWarnings.includes(w)) importWarnings.push(w);
  importWarnings.push(...sanitizeImportedAttachments(state));
  if (state.settings && typeof state.settings === 'object') {
    delete state.settings.users;
    delete state.settings.currentUser;
    delete state.settings.appUsers;
    delete state.settings.openPasswordHash;
    delete state.settings.wipePasswordHash;
    delete state.settings.hasOpenPassword;
    delete state.settings.hasWipePassword;
    delete state.settings.loginAttempts;
  }
  const closedRestoreErr = Logic.closedPeriodRestoreError(
    getStateInternal(), state, closedThroughValue());
  if (closedRestoreErr) return { ok: false, error: closedRestoreErr };
  /* تجهيز ملفات المرفقات في مجلد مؤقت داخل attachments قبل لمس
   * القاعدة: أي فشل هنا يوقف الاسترجاع والبيانات الحالية سليمة،
   * ولا يُكتب أي ملف خارج مجلد المرفقات. */
  const stagingDir = path.join(attachmentsDir(),
    '.restore-' + crypto.randomUUID());
  const stagedFiles = [];
  try {
    fs.mkdirSync(stagingDir, { recursive: true });
    for (const att of state.attachments || []) {
      if (!att.dataBase64) continue;
      const finalFile = safeAttachmentPath(att.storedName);
      if (!finalFile) throw new Error('اسم تخزين مرفق غير آمن في النسخة');
      const stagedFile = path.join(stagingDir, path.basename(finalFile));
      fs.writeFileSync(stagedFile, Buffer.from(att.dataBase64, 'base64'));
      stagedFiles.push({ stagedFile, finalFile });
    }
  } catch (e) {
    try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (e2) {}
    return { ok: false, error: 'ما قدرتش أجهّز ملفات المرفقات للاسترجاع (' +
      String(e && e.message || e) + ') — ما اتغيرش أي بيانات' };
  }
  const oldAttachmentFiles = readTable('attachments')
    .map(a => a.storedName ? safeAttachmentPath(a.storedName) : null)
    .filter(Boolean);
  const previousClosedThrough = closedThroughValue();
  // نسخة أمان من البيانات الحالية قبل ما تتبدل — لو فشلت العملية تقف.
  // لو الاسترجاع بباسورد نسخة مشفرة، نسخة الأمان تتشفر بنفسه.
  const bak = autoBackup('pre-import',
    password ? { password, allowLegacyPassword: true } : {});
  if (!bak.ok) {
    try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (e) {}
    return { ok: false, error: bak.error };
  }
  transaction(() => {
    clearCompletedSubmissions();
    for (const [key, table] of Object.entries(TABLES)) {
      deleteRaw(table);
      for (const item of state[key] || []) {
        if (key === 'attachments') {
          const meta = Object.assign({}, item);
          const data = meta.dataBase64;
          delete meta.dataBase64;
          if (data) delete meta.missing;
          else meta.missing = true;
          saveItem(table, meta);
        } else saveItem(table, item);
      }
    }
    deleteRaw('journal');
    const journal = state.journal || [];
    if (journal.length) {
      const seenJournalIds = new Set();
      for (const entry of journal) {
        if (!entry.id || seenJournalIds.has(entry.id)) entry.id = crypto.randomUUID();
        seenJournalIds.add(entry.id);
        journalInsert(entry);
      }
    } else {
      // النسخة من غير قيود محفوظة: نولّد القيود من العمليات بدل بيانات فاضية
      for (const tx of state.transactions || []) {
        if (tx.cancelled && !tx.cancelledAt) continue; // ملغي قديم بلا عكسي
        const entry = Logic.buildJournal(state, tx);
        entry.id = crypto.randomUUID();
        entry.txId = tx.id;
        journalInsert(entry);
        if (tx.cancelled && tx.cancelledAt) {
          const reversal = Logic.buildReversalEntry(entry, {
            date: tx.cancelledAt, reason: tx.cancelReason || '',
            actor: tx.cancelledBy || '', txId: tx.id
          });
          if (reversal) {
            reversal.id = crypto.randomUUID();
            journalInsert(reversal);
          }
        }
      }
    }
    if (state.settings && typeof state.settings === 'object') {
      const st = state.settings;
      if (st.companyName) setSetting('companyName', st.companyName);
      if (st.taxRates) setSetting('taxRates', JSON.stringify(st.taxRates));
      if (st.idleLockMinutes != null) { setSetting('idleLockMinutes', String(st.idleLockMinutes));
        setSetting('idleLockConfigured', '1'); }
      setSetting('actorName', st.actorName || '');
      /* الاسترجاع لا يفتح فترة مقفلة حاليًا من وراء المحاسب. */
      const importedClosed = Logic.isDateStr(String(st.closedThrough || ''))
        ? st.closedThrough : '';
      setSetting('closedThrough',
        [previousClosedThrough, importedClosed].filter(Boolean).sort().pop() || '');
      /* جدولة/مسار/تواريخ النسخ حالة جهاز محلي — لا تُستورد */
      setSetting('dataSchemaVersion', String(V26_SCHEMA_VERSION));
      setSetting('fxRates', JSON.stringify(st.fxRates || {}));
      setSetting('fxRatesUpdatedAt', JSON.stringify(
        Object.fromEntries(Object.entries(
          st.fxRatesUpdatedAt && typeof st.fxRatesUpdatedAt === 'object'
            ? st.fxRatesUpdatedAt : {})
          .filter(([k, v]) => st.fxRates && st.fxRates[k] &&
            Logic.isDateStr(String(v || '').slice(0, 10)))
          .map(([k, v]) => [k, String(v).slice(0, 10)]))));
      if (st.uiZoom != null) setSetting('uiZoom', String(Logic.normalizeUiZoom(st.uiZoom)));
      if (st.uiFont != null) setSetting('uiFont', Logic.normalizeUiFont(st.uiFont));
      if (st.uiLang != null) setSetting('uiLang', Logic.normalizeUiLang(st.uiLang));
      if (st.uiMode != null) { setSetting('uiMode', Logic.normalizeUiMode(st.uiMode)); setSetting('uiModeNoticeSeen', '1'); }
      else setSetting('uiModeNoticeSeen', Logic.normalizeUiModeNoticeSeen(st.uiModeNoticeSeen) ? '1' : '0');
      if (st.deliveryAlertDays != null) setSetting('deliveryAlertDays', String(Logic.normalizeDeliveryAlertDays(st.deliveryAlertDays)));
    }
  });
  invalidateStateCache(); // الاسترجاع بدّل كل الجداول
  /* نقل ملفات المرفقات بعد نجاح معاملة القاعدة، ثم تنظيف ملفات
   * النسخة السابقة التي لم تعد موجودة في البيانات المسترجعة. */
  const finalFiles = new Set();
  for (const f of stagedFiles) {
    try { fs.renameSync(f.stagedFile, f.finalFile); finalFiles.add(f.finalFile); }
    catch (e) {
      importWarnings.push('ملف مرفق ما اتنقلش لمكانه النهائي — بياناته محفوظة وملفه في مجلد مؤقت');
    }
  }
  try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (e) {}
  for (const file of oldAttachmentFiles) {
    if (finalFiles.has(file)) continue;
    try { fs.unlinkSync(file); } catch (e) {}
  }
  if (previousClosedThrough &&
      (!state.settings || String(state.settings.closedThrough || '') < previousClosedThrough))
    importWarnings.push('الفترة المقفلة الحالية لحد ' + previousClosedThrough +
      ' فضلت مقفلة بعد الاسترجاع — افتحها بباسورد الفتح لو لازم');
  audit('import', 'backup', null, 'استرجاع نسخة احتياطية',
    'نسخة أمان قبل الاسترجاع: ' + (bak.name || '') +
    (bak.encrypted ? ' (مشفرة)' : ' — ' + PLAIN_BACKUP_WARNING) +
    (importWarnings.length ? ' — ' + importWarnings.join('؛ ') : ''));
  return { ok: true, state: getState(), backupPath: bak.path,
    backupName: bak.name, encrypted: !!bak.encrypted,
    warning: bak.warning || '', warnings: importWarnings };
}

/* ---------- بيانات تجريبية مصرية ---------- */
function seedDemo() {
  suppressAudit = true;
  try { return seedDemoInner(); } finally { suppressAudit = false; }
}
function seedDemoInner() {
  const hasData = Object.values(TABLES)
    .filter(t => t !== 'audit_log')
    .some(t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n > 0);
  if (hasData) return { ok: false, error: 'البيانات التجريبية ما تنفعش فوق بيانات موجودة فعلًا — ما اتغيرش حاجة' };
  const id = () => crypto.randomUUID();
  const accounts = [
    { id: id(), name: 'خزينة المكتب', type: 'cash', bankName: '', accountNo: '', currency: 'EGP', openingBalance: 250000, responsible: 'أمين الخزينة', active: true },
    { id: id(), name: 'بنك مصر', type: 'bank', bankName: 'بنك مصر', accountNo: '1150001000006750', currency: 'EGP', openingBalance: 1200000, responsible: 'المدير المالي', active: true },
    { id: id(), name: 'البنك التجاري الدولي', type: 'bank', bankName: 'CIB', accountNo: '', currency: 'EGP', openingBalance: 300000, responsible: 'المدير المالي', active: true },
    { id: id(), name: 'InstaPay الشركة', type: 'wallet', bankName: 'InstaPay', accountNo: '', currency: 'EGP', openingBalance: 45000, responsible: 'المحاسب', active: true },
    { id: id(), name: 'فودافون كاش', type: 'wallet', bankName: 'Vodafone Cash', accountNo: '', currency: 'EGP', openingBalance: 18000, responsible: 'المحاسب', active: true }
  ];
  const parties = [
    { id: id(), name: 'شركة النيل للتطوير العقاري', kind: 'client', phone: '', taxNo: '', activity: 'تطوير عقاري', openingBalance: 0, creditDays: 30, notes: '' },
    { id: id(), name: 'مجموعة الأهرام للإسكان', kind: 'client', phone: '', taxNo: '', activity: 'إسكان', openingBalance: 0, creditDays: 45, notes: '' },
    { id: id(), name: 'مصنع النور للأسمنت', kind: 'supplier', phone: '', taxNo: '', activity: 'أسمنت', openingBalance: 0, creditDays: 30, notes: '' },
    { id: id(), name: 'الحديد والصلب للتوزيع', kind: 'supplier', phone: '', taxNo: '', activity: 'حديد تسليح', openingBalance: 0, creditDays: 15, notes: '' },
    { id: id(), name: 'الحاج محمود - مقاول خرسانات', kind: 'contractor', phone: '', taxNo: '', activity: 'خرسانات', openingBalance: 0, creditDays: 0, notes: '' },
    { id: id(), name: 'ورشة السلام للتشطيبات', kind: 'contractor', phone: '', taxNo: '', activity: 'تشطيبات', openingBalance: 0, creditDays: 0, notes: '' },
    { id: id(), code: 'EMP-0001', name: 'م. أحمد سامي', kind: 'employee', jobTitle: 'مهندس موقع', phone: '01000000001', taxNo: '', activity: 'مهندس موقع', openingBalance: 0, creditDays: 0, notes: '' },
    { id: id(), code: 'EMP-0002', name: 'عم سيد عبد الرحمن', kind: 'employee', jobTitle: 'مشرف عمال', phone: '01000000002', taxNo: '', activity: 'مشرف عمال', openingBalance: 0, creditDays: 0, notes: '' }
  ];
  const projects = [
    { id: id(), name: 'عمارة التجمع الخامس', clientId: parties[0].id, location: 'التجمع الخامس', contractValue: 8500000, retentionPct: 5, status: 'جاري', startDate: '2026-01-15', endDate: '2027-06-30', manager: 'م. أحمد سامي' },
    { id: id(), name: 'فيلا زايد', clientId: parties[1].id, location: 'الشيخ زايد', contractValue: 4200000, status: 'جاري', startDate: '2026-03-01', endDate: '2026-12-31', manager: 'م. كريم عادل' },
    { id: id(), name: 'مخزن العاشر من رمضان', clientId: parties[0].id, location: 'العاشر من رمضان', contractValue: 2600000, status: 'متعاقد', startDate: '2026-11-01', endDate: '2027-05-31', manager: 'م. أحمد سامي' }
  ];
  const budgets = [];
  for (const [pi, cats] of [[0, [['مواد', 3200000], ['أجور', 900000], ['مقاولو باطن', 1800000], ['معدات ونقل', 600000], ['إدارية وتشغيل', 400000]]],
                             [1, [['مواد', 1600000], ['أجور', 500000], ['مقاولو باطن', 800000], ['معدات ونقل', 250000]]]]) {
    for (const [category, planned] of cats) {
      budgets.push({ id: id(), projectId: projects[pi].id, category, planned, notes: '' });
    }
  }
  const billings = [
    { id: id(), kind: 'client_cert', partyId: parties[0].id, projectId: projects[0].id, number: 'مستخلص-1', date: '2026-10-01', dueDate: '2026-10-31', gross: 2400000, retention: 120000, taxWithheld: 24000, vat: 0, net: 2256000, paid: 2227500, legacyPaidBaseline: 0, paidBaseline: 0, status: 'approved', description: 'مستخلص أعمال خرسانات ومباني' },
    { id: id(), kind: 'supplier_invoice', partyId: parties[2].id, projectId: projects[0].id, number: 'فاتورة-118', date: '2026-11-05', dueDate: '2026-12-05', gross: 480000, retention: 0, taxWithheld: 4800, vat: 0, net: 475200, paid: 200000, legacyPaidBaseline: 0, paidBaseline: 0, status: 'approved', description: 'توريد أسمنت' },
    { id: id(), kind: 'contractor_cert', partyId: parties[4].id, projectId: projects[0].id, number: 'مستخلص مقاول-3', date: '2026-11-20', dueDate: '2026-12-10', gross: 650000, retention: 32500, taxWithheld: 6500, vat: 0, net: 611000, paid: 505200, legacyPaidBaseline: 0, paidBaseline: 0, status: 'approved', description: 'أعمال خرسانات الدور الثالث' }
  ];
  const txs = [
    { kind: 'receipt', date: '2026-10-15', description: 'دفعة من مستخلص عمارة التجمع', responsible: 'المدير المالي',
      lines: [{ accountId: accounts[1].id, method: 'bank_transfer', amount: 2000000, ref: '' },
              { accountId: accounts[0].id, method: 'cash', amount: 227500, ref: '' }],
      allocations: [{ partyId: parties[0].id, projectId: projects[0].id, billingId: billings[0].id, category: 'مستخلصات', amount: 2227500 }] },
    { kind: 'payment', date: '2026-11-10', description: 'دفعة لمصنع الأسمنت', responsible: 'أمين الخزينة',
      lines: [{ accountId: accounts[1].id, method: 'bank_transfer', amount: 200000, ref: '' }],
      allocations: [{ partyId: parties[2].id, projectId: projects[0].id, billingId: billings[1].id, category: 'مواد', amount: 200000 }] },
    { kind: 'payment', date: '2026-11-25', description: 'دفعة مقاول الخرسانات', responsible: 'م. أحمد سامي',
      /* البنك لا InstaPay: رصيد المحفظة التجريبي 45 ألفًا بس، فالسند
       * كان بيقف عند تحذير السحب على المكشوف وما يتحفظش أصلًا،
       * ويفضل مدفوع المستخلص بلا سند يمثله. */
      lines: [{ accountId: accounts[0].id, method: 'cash', amount: 300000, ref: '' },
              { accountId: accounts[1].id, method: 'bank_transfer', amount: 205200, ref: '' }],
      allocations: [{ partyId: parties[4].id, projectId: projects[0].id, billingId: billings[2].id, category: 'مقاولو باطن', amount: 505200 }] },
    { kind: 'payment', date: '2026-12-01', description: 'أجور عمال أسبوعية', responsible: 'م. أحمد سامي',
      lines: [{ accountId: accounts[0].id, method: 'cash', amount: 145000, ref: '' }],
      allocations: [{ partyId: null, projectId: projects[0].id, category: 'أجور', amount: 145000 }] },
    { kind: 'payment', date: '2026-12-03', description: 'حديد تسليح فيلا زايد', responsible: 'أمين الخزينة',
      lines: [{ accountId: accounts[1].id, method: 'bank_transfer', amount: 380000, ref: '' }],
      allocations: [{ partyId: parties[3].id, projectId: projects[1].id, category: 'مواد', amount: 380000 }] },
    { kind: 'receipt', date: '2026-12-05', description: 'دفعة مقدمة فيلا زايد', responsible: 'المدير المالي',
      lines: [{ accountId: accounts[1].id, method: 'bank_transfer', amount: 840000, ref: '' }],
      allocations: [{ partyId: parties[1].id, projectId: projects[1].id, category: 'دفعة مقدمة', amount: 840000 }] }
  ];
  transaction(() => {
    accounts.forEach(a => saveItem('accounts', a));
    parties.forEach(p => saveItem('parties', p));
    projects.forEach(p => saveItem('projects', p));
    budgets.forEach(b => saveItem('budgets', b));
    billings.forEach(b => saveItem('billings', b));
    saveItem('checks', { id: id(), direction: 'in', checkNo: 'CHK-501', bankName: 'بنك مصر', partyId: parties[0].id, projectId: projects[0].id, amount: 28500, issueDate: '2026-12-01', dueDate: '2026-12-28', status: 'under_collection', accountId: accounts[1].id, billingId: null });
    saveItem('advances', { id: id(), voucherNo: 'عهدة-0001', partyId: parties[4].id, projectId: projects[0].id, amount: 100000, date: '2026-11-01', purpose: 'سلفة أعمال خرسانات', settled: 60000, settledDate: '2026-11-20', dueDate: '2026-12-20', accountId: null, paymentMethod: '', method: null, legacyAdvance: true, cashPosted: false, settlements: [{ id: 'seed-advance-1-legacy', type: 'expense', kind: 'expense', legacy: true, legacySettlement: true, amount: 60000, date: '2026-11-20', accountId: null, projectId: projects[0].id, category: 'تسوية سابقة', notes: '' }] });
    saveItem('advances', { id: id(), voucherNo: 'عهدة-0002', partyId: parties[6].id, projectId: projects[0].id, amount: 30000, date: '2026-12-02', purpose: 'عهدة مشتريات موقع', settled: 12000, settledDate: '2026-12-09', dueDate: '2026-12-25', accountId: null, paymentMethod: '', method: null, legacyAdvance: true, cashPosted: false, settlements: [{ id: 'seed-advance-2-legacy', type: 'expense', kind: 'expense', legacy: true, legacySettlement: true, amount: 12000, date: '2026-12-09', accountId: null, projectId: projects[0].id, category: 'تسوية سابقة', notes: '' }] });
    saveItem('advances', { id: id(), voucherNo: 'عهدة-0003', partyId: parties[7].id, projectId: projects[1].id, amount: 8000, date: '2026-12-06', purpose: 'سلفة على المرتب', settled: 0, dueDate: '2027-01-05', accountId: null, paymentMethod: '', method: null, legacyAdvance: true, cashPosted: false, settlements: [] });
    saveItem('checks', { id: id(), direction: 'out', checkNo: 'CHK-902', bankName: 'بنك مصر', partyId: parties[2].id, projectId: projects[0].id, amount: 180000, issueDate: '2026-12-05', dueDate: '2026-12-22', status: 'pending', accountId: accounts[1].id, billingId: null });
    saveItem('labor', { id: id(), projectId: projects[0].id, date: '2026-12-17', workers: 25, dailyWage: 400, advances: 1000, notes: 'أعمال حدادة ونجارة' });
    saveItem('guarantees', { id: id(), kind: 'نهائي', projectId: projects[0].id, bankName: 'بنك مصر', amount: 425000, cover: 106250, commission: 8500, expiryDate: '2027-07-31' });
    saveItem('guarantees', { id: id(), kind: 'ابتدائي', projectId: projects[2].id, bankName: 'البنك التجاري الدولي', amount: 130000, cover: 32500, commission: 2600, expiryDate: '2027-01-10' });
    saveItem('recurring', { id: id(), name: 'إيجار مكتب الشركة', amount: 25000, category: 'إدارية', projectId: null, dayOfMonth: 1, active: true });
    // مقايسة تجريبية لعمارة التجمع = قيمة العقد 8,500,000 بالظبط
    saveItem('boq_items', { id: id(), projectId: projects[0].id, description: 'خرسانة مسلحة للأساسات والهيكل', unit: 'م3', quantity: 2000, unitPrice: 1500 });
    saveItem('boq_items', { id: id(), projectId: projects[0].id, description: 'مباني طوب', unit: 'م2', quantity: 8000, unitPrice: 250 });
    saveItem('boq_items', { id: id(), projectId: projects[0].id, description: 'تشطيبات داخلية وخارجية', unit: 'مقطوعية', quantity: 1, unitPrice: 3500000 });
  });
  for (const tx of txs) saveVoucher(tx);
  /* مدفوع المستخلصات التجريبية ممثل بالكامل بسنداتها المربوطة،
   * فـbaseline هو الجزء غير الممثل بسندات (= paid - التخصيصات =
   * صفر هنا) لا paid نفسه، وإلا اتحسب المدفوع مرتين. نزامن paid
   * المشتق وbaseline صراحة بعد حفظ السندات. */
  {
    const seedState = getStateInternal({ skipPartyCodes: true });
    repairBillingPaidBaselines(seedState);
    for (const billing of seedState.billings || []) {
      billing.paid = billingPaidTotal(seedState, billing);
      saveItem('billings', billing);
    }
  }
}

/* حفظ عام مع تسجيل تدقيق (إنشاء/تعديل) — v13 */
function auditSave(table, entityType, item, label) {
  const existing = item && item.id ? readItemById(table, item.id) : null;
  saveItem(table, item);
  audit(existing ? 'update' : 'create', entityType, item.id,
    label || item.name || item.number || item.id, '');
  return item;
}


/* منع فعلي بالصلاحيات في طبقة الحفظ (v18) */
function actionRecordExists(action, data) {
  const item = (data && (data.item || data.tx)) || {};
  const id = item.id || (data && data.id);
  if (!id) return false;
  const tableByAction = {
    saveVoucher: 'transactions', saveTransfer: 'transactions',
    saveAccount: 'accounts', saveParty: 'parties', saveProject: 'projects',
    saveBilling: 'billings', billingApprovalStatus: 'billings',
    saveBoqItem: 'boq_items', saveChangeOrder: 'change_orders',
    saveCheck: 'checks', saveAdvance: 'advances', saveBudget: 'budgets',
    saveGuarantee: 'guarantees', saveRecurring: 'recurring',
    saveLabor: 'labor', saveMaterial: 'materials',
    saveStockMove: 'stock_moves', savePurchaseRequest: 'purchase_requests',
    saveQuotation: 'quotations', createPurchaseOrder: 'purchase_orders',
    saveGoodsReceipt: 'goods_receipts', saveOpeningEntry: 'opening_entries',
    saveChartAccount: 'chart_accounts', saveManualEntry: 'manual_entries',
    saveCashCount: 'cash_counts', savePurchaseOrder: 'purchase_orders'
  };
  const table = tableByAction[action];
  if (!table) return false;
  try {
    if (action === 'saveChartAccount' && item.code)
      return rowExistsById(table, id) || !!prepareCached(
        "SELECT 1 AS x FROM chart_accounts " +
        "WHERE CAST(json_extract(data,'$.code') AS TEXT) = ? LIMIT 1")
        .get(String(item.code).trim());
    return rowExistsById(table, id);
  } catch (e) { return false; }
}
function permissionGuard(action, data) {
  data = data || {};
  /* getStatePage قراءة مفلترة كـgetState: قبل الدخول فارغة،
   * وللمقيد بحدود صلاحياته — المنع في الصفوف لا في الأكشن. */
  if (action === 'getState' || action === 'getStatePage' ||
      action === 'login' || action === 'logout') return null;
  const user = currentUser();
  if (!user) {
    if (action === 'setupPasswords' && !appUsers().length &&
        !getSetting('openPasswordHash')) return null;
    /* 26.2.1: تجهيز جهاز موظف من أول تشغيل قبل أي باسورد/مستخدمين:
     * إظهار الشبكة فقط تفضيل واجهة، لا بيانات ولا صلاحيات. */
    if (action === 'saveSettings' && !appUsers().length &&
        !getSetting('openPasswordHash')) {
      const keys = Object.keys(data.settings || {});
      if (keys.length && keys.every(k => ['networkUiEnabled', 'uiLang'].includes(k)))
        return null;
    }
    /* 26.1.4: فحص الاستحقاق التلقائي قبل الدخول مسموح ليرد
     * «مؤجلة» فقط؛ لا ملف ولا حالة غير محجوبة، والفرض اليدوي
     * يبقى بعد دخول المدير. */
    if (action === 'runScheduledBackup') return null; /* الدالة تفرض المدير عند الفرض وتؤجل بأمان */
    return 'لازم تسجل دخول الأول';
  }
  if (user.role === 'admin') return null;
  const exists = actionRecordExists(action, data);
  const op = exists ? 'edit' : 'create';
  if (action === 'saveSettings') {
    const keys = Object.keys(data.settings || {});
    const personal = ['uiZoom', 'uiFont', 'uiLang', 'uiMode', 'uiModeNoticeSeen', 'networkUiEnabled'];
    if (keys.length && keys.every(k => personal.includes(k))) return null;
    const err = permissionErrorLocal(user, 'settings', 'edit');
    if (err) return err;
    if (data.settings && data.settings.backupSchedule) {
      const before = settingsState().backupSchedule || {};
      if (JSON.stringify(data.settings.backupSchedule) !== JSON.stringify(before))
        return 'العملية دي للمدير الرئيسي بس';
    }
    if (data.settings && data.settings.backupSetupState != null &&
        String(data.settings.backupSetupState) !==
          String(settingsState().backupSetupState || ''))
      return 'العملية دي للمدير الرئيسي بس';
    return null;
  }
  if (action === 'runScheduledBackup') {
    /* الاستحقاق التلقائي عند الفتح نظامي، لكن الفرض اليدوي نسخة
     * كاملة من البيانات ويحتاج صلاحية تصدير الإعدادات. */
    return data.force ? 'العملية دي للمدير الرئيسي بس' : null;
  }
  if (['exportBackup', 'exportEncryptedBackup', 'manualBackup',
       'chooseBackupFolder'].includes(action))
    return 'العملية دي للمدير الرئيسي بس';
  if (action === 'recordExport' || action === 'recordPrint') {
    const entitySection = { transaction: 'vouchers', billing: 'billings',
      project: 'projects', party: 'clients', account: 'accounts',
      check: 'checks', advance: 'advances', guarantee: 'guarantees',
      labor: 'labor', recurring: 'recurring', material: 'warehouse',
      stockMove: 'warehouse', purchaseRequest: 'purchasing',
      quotation: 'purchasing', purchaseOrder: 'purchasing',
      goodsReceipt: 'purchasing', budget: 'projects', boqItem: 'projects',
      changeOrder: 'projects', retentionRelease: 'guarantees',
      openingEntry: 'accountant', manualEntry: 'accountant',
      chartAccount: 'accountant', cashCount: 'treasury' };
    let section = String(data.section || '');
    if (data.entityType === 'transaction' && data.entityId) {
      const tx = readItemById('transactions', data.entityId);
      if (tx && (tx.kind === 'owner_in' || tx.kind === 'owner_out')) section = 'owner';
    }
    if (!section) section = entitySection[data.entityType] || '';
    const known = (Logic.PERMISSION_SECTIONS || []).map(x => x.id);
    if (!known.includes(section))
      return 'صلاحيتك لا تسمح بـ«' + (action === 'recordExport' ? 'تصدير' : 'طباعة') +
        '» من غير قسم معروف — اطلب من المدير يفعّلها لك من الإعدادات';
    return permissionErrorLocal(user, section,
      action === 'recordExport' ? 'export' : 'print');
  }
  if (action === 'openAttachment' || action === 'deleteAttachment' ||
      action === 'addAttachment') {
    let entityType = data.entityType;
    let entityId = data.entityId;
    if (action !== 'addAttachment') {
      const meta = readItemById('attachments', data.id);
      if (!meta) return null; /* الدالة نفسها ترجع «مش موجود» بلا تسريب */
      entityType = meta.entityType;
      entityId = meta.entityId;
      data.entityType = entityType;
    }
    let entityKind = data.entityKind;
    if (entityType === 'party') {
      const party = readItemById('parties', entityId);
      entityKind = party && party.kind;
      data.entityKind = entityKind;
    }
    const section = typeof Logic.attachmentSection === 'function'
      ? Logic.attachmentSection(entityType, entityKind) : 'reports';
    return permissionErrorLocal(user, section,
      action === 'openAttachment' ? 'view'
        : action === 'deleteAttachment' ? 'delete' : 'create');
  }
  if (action === 'archiveItem' || action === 'deleteItem') {
    let section = typeof Logic.tablePermissionSection === 'function'
      ? Logic.tablePermissionSection(data.table) : 'settings';
    if (data.table === 'parties') {
      const party = readItemById('parties', data.id);
      if (party) section = partySectionOf(party.kind);
    }
    return permissionErrorLocal(user, section,
      action === 'archiveItem' ? 'edit' : 'delete');
  }
  /* فلوس صاحب الشركة قسم مستقل: لا تكفي صلاحية السندات العامة. */
  const txKind = (data.tx && data.tx.kind) || null;
  const existingTx = (action === 'saveVoucher' || action === 'saveTransfer') &&
      data.tx && data.tx.id
    ? readItemById('transactions', data.tx.id)
    : action === 'cancelVoucher'
      ? readItemById('transactions', data.id) : null;
  if ((txKind === 'owner_in' || txKind === 'owner_out' ||
       (existingTx && (existingTx.kind === 'owner_in' ||
         existingTx.kind === 'owner_out'))) &&
      ['saveVoucher', 'saveTransfer', 'cancelVoucher'].includes(action)) {
    return permissionErrorLocal(user, 'owner',
      action === 'cancelVoucher' ? 'delete' : op);
  }
  if (action === 'saveParty' && data.item && data.item.id) {
    const existingParty = readItemById('parties', data.item.id);
    if (existingParty && existingParty.kind !== data.item.kind) {
      return permissionErrorLocal(user, partySectionOf(existingParty.kind), 'edit') ||
        permissionErrorLocal(user, partySectionOf(data.item.kind), 'edit');
    }
  }
  if (action === 'saveBilling' && data.item &&
      ['approved', 'paid'].includes(data.item.status)) {
    const existingBilling = data.item.id
      ? readItemById('billings', data.item.id) : null;
    if (!existingBilling || existingBilling.status !== data.item.status) {
      const err = permissionErrorLocal(user, 'billings', 'approve');
      if (err) return err;
    }
  }
  if (action === 'billingApprovalStatus') {
    const existingBilling = data.id ? readItemById('billings', data.id) : null;
    data.fromStatus = existingBilling
      ? Logic.billingApprovalStatusOf(existingBilling) : 'legacy';
  }
  const req = typeof Logic.actionPermissions === 'function'
    ? Logic.actionPermissions(action, data, exists) : null;
  if (!req) {
    const knownActions = ['saveVoucher', 'saveTransfer', 'cancelVoucher',
      'deleteMovement', 'updateRetentionRelease', 'savePurchaseOrder',
      'saveAccount', 'saveParty', 'saveProject', 'saveBilling',
      'billingApprovalStatus', 'saveBoqItem',
      'deleteBoqItem', 'saveChangeOrder', 'deleteChangeOrder',
      'releaseRetention', 'saveMaterial', 'saveStockMove',
      'savePurchaseRequest', 'purchaseRequestStatus', 'saveQuotation',
      'selectQuotation', 'createPurchaseOrder', 'cancelPurchaseOrder',
      'saveGoodsReceipt', 'saveCheck', 'checkStatus', 'saveAdvance',
      'saveBudget', 'deleteBudget', 'saveGuarantee', 'saveRecurring',
      'saveLabor', 'saveCashCount', 'saveSettings', 'archiveItem',
      'deleteItem', 'postCheck', 'postLabor', 'postRecurring',
      'addAttachment', 'openAttachment', 'deleteAttachment', 'closePeriod',
      'openPeriod', 'saveOpeningEntry', 'deleteOpeningEntry',
      'saveChartAccount', 'deleteChartAccount', 'saveManualEntry',
      'deleteManualEntry', 'runScheduledBackup', 'wipeAll', 'exportBackup',
      'exportEncryptedBackup', 'importBackup', 'importParties', 'runIntegrityCheck', 'checkForUpdates', 'openExternal',
      'importBudgets', 'importChartAccounts', 'recordPrint', 'recordExport',
      'manualBackup', 'seedDemo', 'saveUser', 'deleteUser', 'setupPasswords',
      'changePasswords', 'chooseBackupFolder'];
    return knownActions.includes(action) ? null
      : 'العملية دي مش معروفة أو مش مسموحة لصلاحيتك';
  }
  if (req.adminOnly) return 'العملية دي للمدير الرئيسي بس';
  for (const [section, operation] of req) {
    const err = permissionErrorLocal(user, section, operation);
    if (err) return err;
  }
  return null;
}
function saveUser(data) {
  const item = (data && data.item) || {};
  const users = appUsers();
  const existing = users.find(u => u.id === item.id);
  const name = String(item.name || '').trim();
  const username = String(item.username || name).trim();
  if (!name) return { ok: false, error: 'اكتب اسم المستخدم' };
  if (users.some(u => u.id !== item.id &&
      String(u.username || u.name).trim().toLowerCase() === username.toLowerCase()))
    return { ok: false, error: 'اسم الدخول ده مستخدم قبل كده — اختار اسم تاني' };
  const password = String((data && data.password) || '');
  if (!existing || password) {
    const perr = passwordPolicyError(password, 'باسورد المستخدم');
    if (perr) return { ok: false, error: perr };
  }
  const user = existing || { id: item.id || crypto.randomUUID() };
  user.name = name; user.username = username;
  user.active = item.active !== false;
  user.permissions = Logic.normalizePermissions(item.permissions);
  if (password) user.passwordHash = hashPassword(password);
  if (!existing) users.push(user);
  saveAppUsers(users);
  audit(existing ? 'update' : 'create', 'settings', user.id,
    (existing ? 'تعديل مستخدم وصلاحياته: ' : 'إضافة مستخدم: ') + name,
    password ? 'اتعيّن/اتغير باسورده' : '');
  return { ok: true, state: getState() };
}
/* 26.1.3: تغيير ذاتي حقيقي لحساب موظف على الرئيسي. لا يغيّر
 * صلاحيات ولا اسمًا؛ يتحقق من الحالية بقفل المحاولات، ويفرض
 * سياسة الجديدة واختلافها، ثم يحفظ hash فقط ويدقّق بلا كلمات. */
function changeOwnPassword(userId, currentPassword, newPassword) {
  if (!userId || userId === 'admin')
    return { ok: false, error: 'تغيير كلمة مرور الحساب على الرئيسي للموظفين بحساباتهم بس' };
  const users = appUsers();
  const user = users.find(u => u.id === userId);
  if (!user || user.active === false)
    return { ok: false, error: 'الحساب ده مش موجود أو متوقف — كلم المدير' };
  const current = String(currentPassword || '');
  const next = String(newPassword || '');
  const pwErr = guardedPasswordError('user:' + user.id,
    user.name || user.username, current, user.passwordHash,
    'كلمة مرور الحساب الحالية غلط');
  if (pwErr) return { ok: false, error: pwErr,
    retryAfterSeconds: loginLockRemainingSeconds('user:' + user.id) || undefined };
  const policyErr = passwordPolicyError(next, 'كلمة مرور الحساب الجديدة');
  if (policyErr) return { ok: false, error: policyErr };
  if (current === next)
    return { ok: false, error: 'كلمة مرور الحساب الجديدة لازم تختلف عن الحالية' };
  user.passwordHash = hashPassword(next);
  saveAppUsers(users);
  auditAs(user.id, 'settings', 'settings', user.id,
    'الموظف غيّر كلمة مرور حسابه على الرئيسي: ' + (user.name || user.username),
    'تغيير ذاتي مصادق عليه من جهاز الموظف');
  return { ok: true, user: { id: user.id, name: user.name,
    username: user.username || user.name, role: 'user',
    permissions: Logic.normalizePermissions(user.permissions) } };
}
function deleteUser(id) {
  const users = appUsers();
  const user = users.find(u => u.id === id);
  if (!user) return { ok: false, error: 'المستخدم مش موجود' };
  saveAppUsers(users.filter(u => u.id !== id));
  if (currentUserId === id) currentUserId = null;
  audit('delete', 'settings', id, 'حذف مستخدم: ' + user.name, '');
  return { ok: true, state: getState() };
}


/* ---------- استيراد جهات من Excel/CSV (v21) ----------
 * الواجهة تعاين أولًا، وهنا نعيد التخطيط على البيانات الحالية
 * نفسها قبل الحفظ، ونأخذ نسخة أمان تلقائية، ونحفظ الكل في
 * معاملة واحدة. الصفوف الخاطئة لا توقف الصحيحة ولا تفسدها. */
function importParties(data) {
  data = data || {};
  const kind = String(data.kind || '');
  if (!['client', 'supplier', 'contractor', 'employee', 'worker'].includes(kind))
    return { ok: false, error: 'نوع الجهات المطلوب استيراده مش معروف' };
  if (!Array.isArray(data.rows) || !data.rows.length)
    return { ok: false, error: 'الملف مفيهوش صفوف للاستيراد' };
  if (data.rows.length > 10001)
    return { ok: false, error: 'الملف كبير قوي — الحد الأقصى 10,000 صف في المرة الواحدة' };
  const duplicateMode = data.duplicateMode === 'update' ? 'update' : 'skip';
  const plan = DataTransfer.planPartyImport({
    kind, rows: data.rows, existingParties: readTable('parties'),
    projects: readTable('projects'), duplicateMode,
    idFactory: () => crypto.randomUUID()
  });
  const items = plan.itemsToSave || [];
  if (!items.length) {
    return { ok: true, state: getState(), report: plan, imported: 0,
      backupName: '', message: 'مفيش صفوف جديدة اتحفظت — راجع المعاينة والأخطاء والتكرار' };
  }
  if (closedThroughValue()) {
    const partiesBefore = readTable('parties');
    const retro = items.some(item => {
      const existing = partiesBefore.find(x => x.id === item.id);
      return existing
        ? money2(existing.openingBalance) !== money2(item.openingBalance)
        : money2(item.openingBalance) !== 0;
    });
    if (retro) return { ok: false, error: 'في فترة مقفلة لحد ' + closedThroughValue() +
      ' — الاستيراد ده بيغيّر رصيد أول مدة بأثر رجعي. افتح الفترة الأول أو استورد من غير أرصدة أول مدة' };
  }
  const bak = autoBackup('pre-party-import');
  if (!bak.ok) return bak;
  transaction(() => {
    const partiesNow = readTable('parties');
    for (const raw of items) {
      const item = Object.assign({}, raw, { kind });
      Logic.mergeProtectedFields(partiesNow.find(x => x.id === item.id), item);
      Logic.assignPartyCode(partiesNow, item);
      saveItem('parties', item);
      const ix = partiesNow.findIndex(x => x.id === item.id);
      if (ix >= 0) partiesNow[ix] = item; else partiesNow.push(item);
    }
    const sum = plan.summary || {};
    audit('import', 'party', null,
      'استيراد ' + kind + ' من ملف' + (data.fileName ? ': ' + data.fileName : ''),
      'جديد ' + (sum.new || 0) + '، تحديث ' + (sum.updates || 0) +
      '، تكرار متخطى ' + (sum.skipped || 0) + '، أخطاء ' + (sum.errors || 0) +
      ' — نسخة أمان قبل الاستيراد: ' + (bak.name || ''));
  });
  return { ok: true, state: getState(), report: plan,
    imported: items.length, backupPath: bak.path, backupName: bak.name,
    encrypted: !!bak.encrypted, warning: bak.warning || '' };
}

function importBudgets(data) {
  data = data || {};
  if (!Array.isArray(data.rows) || !data.rows.length)
    return { ok:false, error:'الملف مفيهوش صفوف للاستيراد' };
  if (data.rows.length > 10001)
    return { ok:false, error:'الملف كبير قوي — الحد الأقصى 10,000 صف في المرة الواحدة' };
  const duplicateMode = data.duplicateMode === 'update' ? 'update' : 'skip';
  const plan = DataTransfer.planBudgetImport({ rows:data.rows,
    projects:readTable('projects'), existingBudgets:readTable('budgets'),
    duplicateMode, idFactory:()=>crypto.randomUUID() });
  const items = plan.itemsToSave || [];
  if (!items.length) return { ok:true, state:getState(), report:plan, imported:0,
    backupName:'', message:'مفيش صفوف جديدة اتحفظت — راجع المعاينة والأخطاء والتكرار' };
  {
    const stateNow = getStateInternal();
    const budgetsBefore = readTable('budgets');
    const retro = items.some(item => {
      const existing = budgetsBefore.find(x => x.id === item.id);
      const changed = !existing ||
        money2(existing.planned) !== money2(item.planned) ||
        existing.projectId !== item.projectId ||
        existing.category !== item.category;
      return changed && (projectHasClosedActivity(stateNow, item.projectId) ||
        (existing && projectHasClosedActivity(stateNow, existing.projectId)));
    });
    if (retro) return { ok:false, error:'في فترة مقفلة ونشاط مشروع جواها — ' +
      'استيراد الخطة ده بيغيّر أرقام بأثر رجعي. افتح الفترة الأول' };
  }
  const bak = autoBackup('pre-budget-import');
  if (!bak.ok) return bak;
  transaction(() => {
    for (const item of items) {
      const err = Logic.validateBudgetItem(getStateInternal(), item);
      if (err) throw new Error(err);
      saveItem('budgets', item);
    }
    const sum = plan.summary || {};
    audit('import','budget',null,
      'استيراد بنود خطة من ملف' + (data.fileName ? ': ' + data.fileName : ''),
      'جديد '+(sum.new||0)+'، تحديث '+(sum.updates||0)+'، تكرار متخطى '+
      (sum.skipped||0)+'، أخطاء '+(sum.errors||0)+' — نسخة أمان: '+(bak.name||''));
  });
  return { ok:true, state:getState(), report:plan, imported:items.length,
    backupPath:bak.path, backupName:bak.name,
    encrypted:!!bak.encrypted, warning:bak.warning || '' };
}
function importChartAccounts(data) {
  data = data || {};
  if (!Array.isArray(data.rows) || !data.rows.length)
    return { ok:false, error:'الملف مفيهوش صفوف للاستيراد' };
  if (data.rows.length > 10001)
    return { ok:false, error:'الملف كبير قوي — الحد الأقصى 10,000 صف في المرة الواحدة' };
  const duplicateMode = data.duplicateMode === 'update' ? 'update' : 'skip';
  const plan = DataTransfer.planChartImport({ rows:data.rows,
    existingChartAccounts:readTable('chart_accounts'),
    systemCodes:Logic.CHART.map(c=>c.code), duplicateMode });
  const items = plan.itemsToSave || [];
  if (!items.length) return { ok:true, state:getState(), report:plan, imported:0,
    backupName:'', message:'مفيش صفوف جديدة اتحفظت — راجع المعاينة والأخطاء والتكرار' };
  if (closedThroughValue()) {
    const chartBefore = readTable('chart_accounts');
    const retro = items.some(raw => {
      const existing = chartBefore.find(x => x.code === String(raw.code));
      return existing && (existing.name !== raw.name || existing.type !== raw.type ||
        (existing.active !== false) !== (raw.active !== false));
    });
    if (retro) return { ok:false, error:'في فترة مقفلة لحد ' + closedThroughValue() +
      ' — الاستيراد ده بيعدّل حسابات دليل موجودة بأثر رجعي. افتح الفترة الأول' };
  }
  const bak = autoBackup('pre-chart-import');
  if (!bak.ok) return bak;
  transaction(() => {
    for (const raw of items) {
      const item = Object.assign({}, raw, {
        system: Logic.CHART.some(c=>c.code===String(raw.code)) });
      const r = saveChartAccount(item);
      if (r.ok === false) throw new Error(r.error || 'حساب الدليل ما اتحفظش');
    }
    const sum = plan.summary || {};
    audit('import','chartAccount',null,
      'استيراد دليل حسابات من ملف' + (data.fileName ? ': ' + data.fileName : ''),
      'جديد '+(sum.new||0)+'، تحديث '+(sum.updates||0)+'، تكرار متخطى '+
      (sum.skipped||0)+'، أخطاء '+(sum.errors||0)+' — نسخة أمان: '+(bak.name||''));
  });
  return { ok:true, state:getState(), report:plan, imported:items.length,
    backupPath:bak.path, backupName:bak.name,
    encrypted:!!bak.encrypted, warning:bak.warning || '' };
}
function recordPrint(data) {
  data = data || {};
  audit('print', data.entityType || 'transaction', data.entityId || null,
    'طباعة: ' + String(data.title || 'سند'), String(data.details || ''));
  return { ok:true, state:getState() };
}
function recordExport(data) {
  data = data || {};
  audit('export', 'data', null,
    'تصدير بيانات: ' + String(data.title || data.dataset || 'بيانات'),
    'الصيغة: ' + String(data.format || '') +
    (data.rows != null ? ' — صفوف: ' + data.rows : ''));
  return { ok: true, state: getState() };
}


/* ---------- حدود إدخال وتواريخ بعيدة (26.0.4) ----------
 * قبل أكشنز الحفظ التفاعلية بس: حدود مبالغ/نصوص من المنطق
 * المشترك، وتاريخ بعيد يرجع طلب تأكيد صريح والواجهة تعيد
 * الإرسال بـconfirmFarDates. لا يطبق على importBackup/seed/
 * getState/login، ولا يزعج تاريخًا قديمًا لم يتغير في سجل موجود. */
const INTERACTIVE_SAVE_ACTIONS = new Set([
  'saveVoucher', 'saveTransfer', 'cancelVoucher', 'deleteMovement',
  'updateRetentionRelease', 'savePurchaseOrder', 'saveAccount',
  'saveParty', 'saveProject', 'saveBilling', 'billingApprovalStatus',
  'saveBoqItem',
  'deleteBoqItem', 'saveChangeOrder', 'deleteChangeOrder',
  'releaseRetention', 'saveMaterial', 'saveStockMove',
  'savePurchaseRequest', 'purchaseRequestStatus', 'saveQuotation',
  'selectQuotation', 'createPurchaseOrder', 'cancelPurchaseOrder',
  'saveGoodsReceipt', 'saveCheck', 'checkStatus', 'saveAdvance',
  'saveBudget', 'deleteBudget', 'saveGuarantee', 'saveRecurring',
  'saveLabor', 'saveCashCount', 'archiveItem', 'deleteItem',
  'postCheck', 'postLabor', 'postRecurring', 'saveOpeningEntry',
  'deleteOpeningEntry', 'saveChartAccount', 'deleteChartAccount',
  'saveManualEntry', 'deleteManualEntry', 'importParties',
  'importBudgets', 'importChartAccounts', 'saveSettings', 'saveUser',
  'addAttachment', 'closePeriod'
]);
const ACTION_TABLE = {
  saveVoucher: 'transactions', saveTransfer: 'transactions',
  cancelVoucher: 'transactions', saveAccount: 'accounts',
  saveParty: 'parties', saveProject: 'projects', saveBilling: 'billings',
  billingApprovalStatus: 'billings', saveBoqItem: 'boq_items', deleteBoqItem: 'boq_items',
  saveChangeOrder: 'change_orders', deleteChangeOrder: 'change_orders',
  saveMaterial: 'materials', saveStockMove: 'stock_moves',
  savePurchaseRequest: 'purchase_requests',
  purchaseRequestStatus: 'purchase_requests', saveQuotation: 'quotations',
  selectQuotation: 'quotations', createPurchaseOrder: 'purchase_orders',
  cancelPurchaseOrder: 'purchase_orders', savePurchaseOrder: 'purchase_orders',
  saveGoodsReceipt: 'goods_receipts', saveCheck: 'checks',
  checkStatus: 'checks', postCheck: 'checks', saveAdvance: 'advances',
  saveBudget: 'budgets', deleteBudget: 'budgets',
  saveGuarantee: 'guarantees', saveRecurring: 'recurring',
  postRecurring: 'recurring', saveLabor: 'labor', postLabor: 'labor',
  saveCashCount: 'cash_counts', saveOpeningEntry: 'opening_entries',
  deleteOpeningEntry: 'opening_entries',
  saveChartAccount: 'chart_accounts', deleteChartAccount: 'chart_accounts',
  saveManualEntry: 'manual_entries', deleteManualEntry: 'manual_entries',
  updateRetentionRelease: 'retention_releases'
};
function existingRecordForAction(action, data) {
  let table = ACTION_TABLE[action];
  if ((action === 'archiveItem' || action === 'deleteItem') && data.table)
    table = TABLES[data.table] || data.table;
  if (!table) return null;
  const item = data.item || data.tx || {};
  const id = item.id || data.id;
  if (id) {
    const found = readItemById(table, id);
    if (found) return found;
  }
  if (action === 'saveChartAccount' && item.code) {
    const row = prepareCached(
      "SELECT data FROM chart_accounts " +
      "WHERE CAST(json_extract(data,'$.code') AS TEXT) = ? LIMIT 1")
      .get(String(item.code).trim());
    if (row) return JSON.parse(row.data);
  }
  if (action === 'deleteChartAccount' && data.code) {
    const row = prepareCached(
      "SELECT data FROM chart_accounts " +
      "WHERE CAST(json_extract(data,'$.code') AS TEXT) = ? LIMIT 1")
      .get(String(data.code).trim());
    if (row) return JSON.parse(row.data);
  }
  return null;
}
const DATE_VALUE_RE = /^\d{4}-\d{2}-\d{2}/;
function stripUnchangedDates(value, existing) {
  if (!value || typeof value !== 'object' || !existing ||
      typeof existing !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((el, i) => {
      if (!el || typeof el !== 'object') return;
      const match = Array.isArray(existing)
        ? (el.id ? existing.find(x => x && x.id === el.id) : existing[i])
        : null;
      stripUnchangedDates(el, match);
    });
    return;
  }
  for (const key of Object.keys(value)) {
    const v = value[key];
    if (typeof v === 'string' && DATE_VALUE_RE.test(v) &&
        existing[key] === v) { delete value[key]; continue; }
    if (v && typeof v === 'object') stripUnchangedDates(v, existing[key]);
  }
}
function cleanedActionData(data) {
  const clone = cloneDeep(data || {});
  for (const key of Object.keys(clone)) {
    if (key === 'sessionToken' || key === 'dataBase64' || key === 'json' ||
        key === 'clientSubmissionId' || key === 'confirmDuplicate' ||
        /password/i.test(key)) delete clone[key];
  }
  if (clone.item && typeof clone.item === 'object') {
    delete clone.item.dataBase64;
    delete clone.item.confirmFarDates;
    delete clone.item.confirmDuplicate;
  }
  if (clone.tx && typeof clone.tx === 'object') {
    delete clone.tx.confirmFarDates;
    delete clone.tx.confirmDuplicate;
  }
  return clone;
}
function inputLimitsError(data, existing) {
  if (typeof Logic.validateInputLimits === 'function') {
    try {
      const r = Logic.validateInputLimits(data, { existing: existing || null });
      if (typeof r === 'string' && r) return r;
      if (Array.isArray(r) && r.length)
        return r.map(x => String((x && (x.message || x.error)) || x)).join('؛ ');
      if (r && typeof r === 'object' && (r.error || r.message))
        return String(r.error || r.message);
      if (r === false) return 'في قيمة بره الحدود المسموحة — راجع المبالغ والنصوص';
      return null;
    } catch (e) { /* fallback محلي تحت */ }
  }
  const maxMoney = Number(Logic.MAX_MONEY_AMOUNT) > 0
    ? Number(Logic.MAX_MONEY_AMOUNT) : 999999999999;
  const maxText = Number(Logic.MAX_TEXT_LENGTH) > 0
    ? Number(Logic.MAX_TEXT_LENGTH) : 10000;
  const moneyKey = /(amount|balance|value|price|total|planned|gross|net|paid|cover|commission|wage|retention|tax|vat|debit|credit|quantity|unitPrice)/i;
  let nodes = 0;
  const walk = (value, key) => {
    if (++nodes > 200000) return 'البيانات المرسلة كبيرة قوي — قسّمها على مرات';
    if (typeof value === 'string' && value.length > maxText)
      return 'في نص أطول من الحد المسموح (' + maxText + ' حرف) — اختصره قبل الحفظ';
    if (typeof value === 'number' && key && moneyKey.test(key) &&
        (!Number.isFinite(value) || Math.abs(value) > maxMoney))
      return 'في مبلغ بره الحد المسموح — راجع الأرقام قبل الحفظ';
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        const err = walk(v, k);
        if (err) return err;
      }
    }
    return null;
  };
  return walk(data, '');
}
function farDateWarnings(data) {
  const today = Logic.localDate();
  if (typeof Logic.collectDateRangeWarnings === 'function') {
    try {
      const r = Logic.collectDateRangeWarnings(data, today);
      const list = Array.isArray(r) ? r
        : r && Array.isArray(r.warnings) ? r.warnings : [];
      return list.filter(Boolean);
    } catch (e) { /* fallback محلي تحت */ }
  }
  const warnings = [];
  const todayMs = Date.parse(today + 'T00:00:00Z');
  const walk = (value, key) => {
    if (typeof value === 'string' && DATE_VALUE_RE.test(value) &&
        /(date|due|expiry|start|end)/i.test(key || '')) {
      const ms = Date.parse(value.slice(0, 10) + 'T00:00:00Z');
      if (Number.isFinite(ms) &&
          (ms > todayMs + 5 * 366 * 86400000 ||
           ms < todayMs - 20 * 366 * 86400000))
        warnings.push('التاريخ ' + value.slice(0, 10) +
          ' بعيد قوي عن النهارده (' + today + ') — اتأكد إنه مش غلطة كتابة');
      return;
    }
    if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  walk(data, '');
  return warnings;
}
function interactiveSaveGuard(action, data) {
  if (!INTERACTIVE_SAVE_ACTIONS.has(action)) return null;
  const cleaned = cleanedActionData(data);
  const existing = existingRecordForAction(action, data);
  const limitTarget = cleaned.item || cleaned.tx || cleaned;
  const topLevel = Object.assign({}, cleaned);
  delete topLevel.item; delete topLevel.tx;
  const limitErr = inputLimitsError(limitTarget, existing) ||
    inputLimitsError(topLevel, null);
  if (limitErr) return { ok: false, error: limitErr };
  if (data.confirmFarDates === true ||
      (data.tx && data.tx.confirmFarDates === true)) return null;
  if (existing) {
    const target = cleaned.item || cleaned.tx || cleaned;
    stripUnchangedDates(target, existing);
  }
  const warnings = farDateWarnings(cleaned);
  if (!warnings.length) return null;
  const texts = warnings.map(w =>
    String((w && (w.message || w.warning || w.text)) || w));
  return { ok: false, requiresConfirmation: true,
    confirmationType: 'farDates', warnings,
    error: 'تنبيه تاريخ بعيد: ' + texts.join('؛ ') +
      ' — لو التاريخ مقصود أكّد الحفظ' };
}

/* 26.1.4: تنبيه تكرار من طبقة البيانات نفسها، لا الواجهة فقط.
 * يرجع requiresConfirmation ولا يحفظ شيئًا؛ التأكيد الصريح
 * confirmDuplicate يعيد الإرسال نفسه فيمر. */
function duplicateSaveGuard(action, data) {
  if (!['saveParty', 'saveBilling', 'saveVoucher', 'saveTransfer']
      .includes(action)) return null;
  const warning = Logic.duplicateWarning(getStateInternal(), action, data);
  if (!warning) return null;
  return { ok: false, requiresConfirmation: true,
    confirmationType: 'duplicate', duplicate: warning,
    warnings: [warning.message], error: warning.message };
}
function submissionFingerprint(action, data) {
  const clean = (value, key) => {
    if (Array.isArray(value)) return value.map(v => clean(v, key));
    if (value && typeof value === 'object') {
      const out = {};
      Object.keys(value).sort().forEach(k => {
        if (['sessionToken', 'clientSubmissionId', 'confirmDuplicate',
             'confirmFarDates', 'confirmOverdraft', 'password',
             'currentPassword', 'newPassword', 'openPassword',
             'wipePassword', 'voucherNo', 'cancelled', 'createdAt',
             'updatedAt', 'createdBy', 'updatedBy'].includes(k)) return;
        out[k] = clean(value[k], k);
      });
      return out;
    }
    return value === undefined ? null : value;
  };
  return crypto.createHash('sha256')
    .update(JSON.stringify({ action, data: clean(data || {}) }))
    .digest('hex');
}
const IDEMPOTENT_SAVE_ACTIONS = new Set([
  ...INTERACTIVE_SAVE_ACTIONS, 'saveSettings', 'saveUser'
]);

/* ---------- موجّه الأكشنز من الواجهة ---------- */
function handleInternal(action, data) {
  data = data || {};
  if (!PUBLIC_ACTIONS.has(action) && data.sessionToken !== sessionSecret) {
    return { ok: false, error: 'جلسة غير موثقة: قفل البرنامج وافتحه تاني من الأيقونة بتاعته' };
  }
  const permErr = permissionGuard(action, data);
  if (permErr) return { ok: false, error: permErr };
  const saveGuard = interactiveSaveGuard(action, data);
  if (saveGuard) return saveGuard;
  const duplicateGuard = duplicateSaveGuard(action, data);
  if (duplicateGuard) return duplicateGuard;
  switch (action) {
    case 'getState': return { ok: true, state: getState() };
    case 'getStatePage': return getStatePage(data);
    case 'login': {
      const userId = data.userId || 'admin';
      if (userId === 'admin') {
        const stored = getSetting('openPasswordHash');
        if (stored) {
          const pwErr = guardedPasswordError('admin', 'المدير الرئيسي',
            data.password, stored, 'باسورد المدير الرئيسي غلط');
          if (pwErr) return { ok: false, error: pwErr,
            retryAfterSeconds: loginLockRemainingSeconds('admin') || undefined };
        } else clearLoginFailures('admin');
        currentUserId = 'admin';
        sessionBackupPassword = stored ? String(data.password || '') : '';
      } else {
        const user = appUsers().find(u => u.id === userId);
        if (!user || user.active === false) {
          const key = 'user:' + String(userId).slice(0, 80);
          const lockErr = loginLockError(key, 'المستخدم ده');
          if (lockErr) return { ok: false, error: lockErr,
            retryAfterSeconds: loginLockRemainingSeconds(key) || undefined };
          recordLoginFailure(key, 'مستخدم غير معروف/متوقف');
          return { ok: false, error: 'المستخدم ده مش موجود أو متوقف' };
        }
        const key = 'user:' + user.id;
        const pwErr = guardedPasswordError(key, user.name || user.username,
          data.password, user.passwordHash, 'باسورد المستخدم غلط');
        if (pwErr) return { ok: false, error: pwErr,
          retryAfterSeconds: loginLockRemainingSeconds(key) || undefined };
        currentUserId = user.id;
        sessionBackupPassword = '';
      }
      audit('login', 'settings', currentUserId,
        'دخول المستخدم: ' + actorName(), '');
      return { ok: true, state: getState() };
    }
    case 'logout': {
      const who = actorName();
      currentUserId = null;
      sessionBackupPassword = '';
      if (appUsers().length || getSetting('openPasswordHash'))
        audit('logout', 'settings', null, 'خروج المستخدم: ' + who, '');
      return { ok: true, state: getState() };
    }
    case 'saveUser': return saveUser(data);
    case 'deleteUser': return deleteUser(data.id);
    case 'setupPasswords': {
      const openPw = data.openPassword || '';
      const wipePw = data.wipePassword || '';
      if (!openPw && !wipePw)
        return { ok: false, error: 'اكتب باسورد فتح أو باسورد مسح الأول' };
      if (openPw) {
        const perr = passwordPolicyError(openPw, 'باسورد الفتح');
        if (perr) return { ok: false, error: perr };
      }
      if (wipePw) {
        const perr = passwordPolicyError(wipePw, 'باسورد المسح');
        if (perr) return { ok: false, error: perr };
      }
      const eqErr = openWipeEqualityError(openPw, wipePw);
      if (eqErr) return { ok: false, error: eqErr };
      /* تعيين فوق باسورد موجود يطلب الحالي، حتى لا يُستبدل من جلسة مفتوحة */
      if (openPw && getSetting('openPasswordHash')) {
        const pwErr = guardedPasswordError('change-open', 'باسورد الفتح',
          data.currentOpen || data.currentOpenPassword,
          getSetting('openPasswordHash'), 'باسورد الفتح الحالي غلط');
        if (pwErr) return { ok: false, error: pwErr };
      }
      if (wipePw && getSetting('wipePasswordHash')) {
        const pwErr = guardedPasswordError('change-wipe', 'باسورد المسح',
          data.currentWipe || data.currentWipePassword,
          getSetting('wipePasswordHash'), 'باسورد المسح الحالي غلط');
        if (pwErr) return { ok: false, error: pwErr };
      }
      const hadOpenPassword = !!getSetting('openPasswordHash');
      if (openPw) { setSetting('openPasswordHash', hashPassword(openPw)); sessionBackupPassword = openPw;
        applyDefaultIdleLockOnFirstPassword(hadOpenPassword); }
      if (wipePw) setSetting('wipePasswordHash', hashPassword(wipePw));
      audit('settings', 'settings', null, 'تعيين باسوردات البرنامج',
        [openPw ? 'باسورد الفتح' : '', wipePw ? 'باسورد المسح' : '']
          .filter(Boolean).join(' و'));
      return { ok: true, state: getState() };
    }
    case 'changePasswords': {
      /* حدّ شبكي موثق (26.1.1، ن1): هذا الأكشن يغيّر باسورد فتح/
       * مسح المدير فقط — باسوردات حسابات الموظفين لا تتغير به،
       * فدخولهم عبر الشبكة لا يتأثر. طبقة البيانات لا تعرف حالة
       * الشبكة الحية: الجلسات والأجهزة المقترنة في network.js،
       * وصندوق الصادر المشفر على جهاز كل موظف وباسورده هو، فلا
       * تستطيع التحذير بصدق عن جلسة قائمة أو صادر منتظر، ولا
       * تخترع تحذيرًا بلا مصدر. التحذير/إبطال الجلسات عند تغيير
       * باسورد موظف (saveUser) أو باسورد الفتح مسؤولية مسار
       * الشبكة/الواجهة حيث توجد تلك المعرفة فعلًا. */
      const newOpen = data.newOpen || '';
      const newWipe = data.newWipe || '';
      if (!newOpen && !newWipe)
        return { ok: false, error: 'اكتب الباسورد الجديد الأول' };
      if (newOpen) {
        const perr = passwordPolicyError(newOpen, 'باسورد الفتح الجديد');
        if (perr) return { ok: false, error: perr };
      }
      if (newWipe) {
        const perr = passwordPolicyError(newWipe, 'باسورد المسح الجديد');
        if (perr) return { ok: false, error: perr };
      }
      const eqErr = openWipeEqualityError(newOpen, newWipe);
      if (eqErr) return { ok: false, error: eqErr };
      /* تغيير الفتح يطلب الحالي، وتغيير المسح يطلب currentWipe
       * إن وجد باسورد مسح أصلًا — مع قفل مؤقت عند التكرار الغلط. */
      if (newOpen && getSetting('openPasswordHash')) {
        const pwErr = guardedPasswordError('change-open', 'باسورد الفتح',
          data.currentOpen || data.currentOpenPassword,
          getSetting('openPasswordHash'), 'باسورد الفتح الحالي غلط');
        if (pwErr) return { ok: false, error: pwErr };
      }
      if (newWipe && getSetting('wipePasswordHash')) {
        const pwErr = guardedPasswordError('change-wipe', 'باسورد المسح',
          data.currentWipe || data.currentWipePassword,
          getSetting('wipePasswordHash'), 'باسورد المسح الحالي غلط');
        if (pwErr) return { ok: false, error: pwErr };
      }
      const hadOpenPassword = !!getSetting('openPasswordHash');
      if (newOpen) { setSetting('openPasswordHash', hashPassword(newOpen)); sessionBackupPassword = newOpen;
        applyDefaultIdleLockOnFirstPassword(hadOpenPassword); }
      if (newWipe) setSetting('wipePasswordHash', hashPassword(newWipe));
      audit('settings', 'settings', null, 'تغيير باسوردات البرنامج',
        [newOpen ? 'باسورد الفتح' : '', newWipe ? 'باسورد المسح' : '']
          .filter(Boolean).join(' و'));
      return { ok: true, state: getState() };
    }
    case 'saveVoucher': case 'saveTransfer': return saveVoucher(data.tx);
    case 'cancelVoucher': return cancelVoucher(data.id, { reason: data.reason });
    case 'deleteMovement': return deleteMovement(data);
    case 'updateRetentionRelease': return updateRetentionRelease(data);
    case 'savePurchaseOrder': return savePurchaseOrder(data);
    case 'saveAccount': {
      /* v22: مكان الفلوس المختار يحدد نوع الحساب — البنك يفضل
       * بنكًا ومش بيظهر خزينة كاش */
      const accItem = Logic.normalizeAccount(data.item || {}, data.placeHint);
      if (!String(accItem.name || '').trim()) return { ok: false, error: 'اكتب اسم الحساب' };
      const existingAcc = readItemById('accounts', accItem.id);
      if (existingAcc) {
        accItem.id = existingAcc.id;
        if (accItem.archived === undefined) accItem.archived = existingAcc.archived;
      }
      accItem.openingBalance = Number(accItem.openingBalance || 0);
      if (!Number.isFinite(accItem.openingBalance))
        return { ok: false, error: 'رصيد أول مدة للحساب لازم يكون رقم صحيح' };
      if (closedThroughValue() &&
          money2(existingAcc && existingAcc.openingBalance) !==
            money2(accItem.openingBalance))
        return { ok: false, error: 'في فترة مقفلة لحد ' + closedThroughValue() +
          ' — رصيد أول مدة ما يتغيرش بأثر رجعي. افتح الفترة الأول' };
      if (!['cash', 'bank', 'wallet', 'check'].includes(accItem.type))
        return { ok: false, error: 'مكان الحساب مش معروف — اختار خزينة أو بنك أو محفظة أو شيكات تحت التحصيل' };
      if (existingAcc) {
        const stAcc = getStateInternal();
        const used = (stAcc.transactions || []).some(t =>
            (t.lines || []).some(l => l.accountId === existingAcc.id)) ||
          (stAcc.advances || []).some(a => a.accountId === existingAcc.id ||
            (a.settlements || []).some(x => x.accountId === existingAcc.id)) ||
          (stAcc.checks || []).some(c => c.accountId === existingAcc.id) ||
          (stAcc.guarantees || []).some(g => g.accountId === existingAcc.id) ||
          (stAcc.cashCounts || []).some(c => c.accountId === existingAcc.id);
        if ((Logic.currencyCodeOf(existingAcc) !== Logic.currencyCodeOf(accItem) ||
             existingAcc.type !== accItem.type) &&
            (used || money2(existingAcc.openingBalance) !== 0))
          return { ok: false, error: 'الحساب ده مستخدم أو له رصيد افتتاحي — تغيير عملته أو نوعه هيبوّظ القيود والسيولة بأثر رجعي. اعمل حساب جديد بالنوع والعملة الصح وسيب القديم زي ما هو' };
        if (accItem.active === false && existingAcc.active !== false &&
            Math.abs(Logic.accountBalance(stAcc, existingAcc.id)) > 0.005)
          return { ok: false, error: 'الحساب ده رصيده ' +
            Logic.fmt(Logic.accountBalance(stAcc, existingAcc.id)) +
            ' — ما ينفعش يتعطل وهو فيه فلوس عشان ما تختفيش من «معايا كام». صفّي رصيده الأول' };
      }
      auditSave('accounts', 'account', accItem,
        accItem.name + ' (' + Logic.currencyLabel(Logic.currencyCodeOf(accItem)) + ')');
      break;
    }
    case 'saveParty': {
      const item = Object.assign({}, data.item || {});
      const existingParty = readItemById('parties', item.id);
      Logic.mergeProtectedFields(existingParty, item);
      if (!String(item.name || '').trim()) return { ok: false, error: 'اكتب الاسم الأول' };
      if (!['client', 'supplier', 'contractor', 'employee', 'worker', 'other']
          .includes(item.kind))
        return { ok: false, error: 'نوع الجهة مش معروف' };
      item.openingBalance = Number(item.openingBalance || 0);
      if (!Number.isFinite(item.openingBalance))
        return { ok: false, error: 'رصيد أول مدة للجهة لازم يكون رقم صحيح' };
      if (closedThroughValue() &&
          money2(existingParty && existingParty.openingBalance) !==
            money2(item.openingBalance))
        return { ok: false, error: 'في فترة مقفلة لحد ' + closedThroughValue() +
          ' — رصيد أول مدة ما يتغيرش بأثر رجعي. افتح الفترة الأول' };
      if (existingParty && item.archived === undefined)
        item.archived = existingParty.archived;
      if (existingParty && existingParty.kind !== item.kind) {
        const stP = getStateInternal();
        const used = money2(existingParty.openingBalance) !== 0 ||
          (stP.billings || []).some(b => b.partyId === item.id) ||
          (stP.transactions || []).some(t =>
            (t.allocations || []).some(a => a.partyId === item.id)) ||
          (stP.advances || []).some(a => a.partyId === item.id) ||
          (stP.checks || []).some(c => c.partyId === item.id) ||
          (stP.guarantees || []).some(g => g.partyId === item.id) ||
          (stP.labor || []).some(r => r.workerId === item.id) ||
          (stP.projects || []).some(p => p.clientId === item.id);
        if (used)
          return { ok: false, error: 'الجهة دي مستخدمة أو لها رصيد افتتاحي — تغيير نوعها هيقلب رصيدها وقيودها بأثر رجعي. اعمل جهة جديدة بالنوع الصح وسيب القديمة زي ما هي' };
      }
      Logic.assignPartyCode(readTable('parties'), item); // كود ثابت فريد (EMP-0001…)
      auditSave('parties', 'party', item, (item.code ? item.code + ' — ' : '') + item.name);
      break;
    }
    case 'saveProject': {
      const item = Object.assign({}, data.item || {});
      const existingProject = readItemById('projects', item.id);
      Logic.mergeProtectedFields(existingProject, item);
      if (!String(item.name || '').trim())
        return { ok: false, error: 'اكتب اسم المشروع' };
      const rp = Number(item.retentionPct || 0);
      if (!Number.isFinite(rp) || rp < 0 || rp > 100)
        return { ok: false, error: 'نسبة احتجاز المشروع لازم تكون بين صفر و100%' };
      item.retentionPct = rp;
      item.contractValue = Number(item.contractValue || 0);
      if (!Number.isFinite(item.contractValue) || item.contractValue < 0)
        return { ok: false, error: 'قيمة تعاقد المشروع لازم تكون رقمًا صفرًا أو أكبر' };
      for (const d of [item.startDate, item.endDate])
        if (d && !Logic.isDateStr(d))
          return { ok: false, error: 'تاريخ المشروع مش صحيح' };
      if (item.clientId) {
        const clientErr = refError(getStateInternal(), 'parties', item.clientId,
          'عميل المشروع', { existingId: existingProject && existingProject.clientId });
        if (clientErr) return { ok: false, error: clientErr };
      }
      if (existingProject && projectHasClosedActivity(getStateInternal(), item.id)) {
        const hasBoq = readTable('boq_items').some(x => x.projectId === item.id);
        if ((!hasBoq && money2(existingProject.contractValue) !== money2(item.contractValue)) ||
            money2(existingProject.retentionPct) !== money2(item.retentionPct) ||
            (existingProject.clientId || null) !== (item.clientId || null) ||
            (existingProject.startDate || '') !== (item.startDate || ''))
          return { ok: false, error: 'المشروع ده له نشاط في فترة مقفلة — قيمة التعاقد والاحتجاز والعميل وتاريخ البداية ما يتغيروش بأثر رجعي. افتح الفترة الأول' };
      }
      if (existingProject && item.archived === undefined)
        item.archived = existingProject.archived;
      if (existingProject &&
          readTable('boq_items').some(x => x.projectId === item.id) &&
          money2(item.contractValue) !==
            money2(Logic.boqTotal(getStateInternal(), item.id)))
        return { ok: false, error: 'قيمة عقد المشروع ده جاية من المقايسة وأوامر التغيير المعتمدة (' +
          Logic.fmt(Logic.boqTotal(getStateInternal(), item.id)) +
          ' جنيه) — عدّل بنود المقايسة أو اعمل أمر تغيير بدل ما تكتب قيمة يدوية هتتلغي' };
      if (!readTable('boq_items').some(x => x.projectId === item.id))
        item.manualContractValue = item.contractValue;
      else if (existingProject && existingProject.manualContractValue != null)
        item.manualContractValue = existingProject.manualContractValue;
      auditSave('projects', 'project', item, item.name);
      syncProjectValue(item.id); // المقايسة هي اللي تحدد القيمة لو موجودة
      break;
    }
    case 'saveBilling': {
      const raw = Object.assign({}, data.item || {});
      const existingBeforeMerge = readItemById('billings', raw.id);
      Logic.mergeProtectedFields(existingBeforeMerge, raw);
      /* paid مشتقة: العميل لا يفرضها ولا يفرض baseline جديدًا. */
      raw.legacyPaidBaseline = existingBeforeMerge
        ? billingBaselineOf(existingBeforeMerge) : 0;
      raw.paidBaseline = raw.legacyPaidBaseline;
      delete raw.paid;
      // الحساب والتحقق في المنطق المشترك: بنود منفذة/نسبة إنجاز/
      // احتجاز وخصومات باطن — ومنع تجاوز كمية المقايسة بلا أمر معتمد
      const existingBil = readItemById('billings', raw.id);
      if ((existingBil && existingBil.source === 'goods_receipt') ||
          raw.source === 'goods_receipt')
        return { ok: false, error: 'ده مستحق استلام مواد مربوط بالمخزن — ما يتعدلش من هنا عشان ما يختلفش عن إذن الاستلام ورصيد المخزن. الدفع عليه بسند صرف على المورد مربوط بالاستلام' };
      const bperr = periodError(raw.date, existingBil ? 'تعديل مستخلص' : 'تسجيل مستخلص') ||
        (existingBil ? periodError(existingBil.date, 'تعديل مستخلص') : null);
      if (bperr) return { ok: false, error: bperr };
      if (data.item && data.item.retentionPct !== undefined &&
          Number(data.item.retentionPct || 0) === 0 &&
          data.item.retention === undefined) raw.retention = 0;
      const prepared = Logic.prepareBilling(getStateInternal(), raw);
      if (prepared.error) return { ok: false, error: prepared.error };
      const billingRefErr = validateBillingRefs(prepared.item,
        getStateInternal(), existingBil);
      if (billingRefErr) return { ok: false, error: billingRefErr };
      prepared.item.legacyPaidBaseline = raw.legacyPaidBaseline;
      prepared.item.paidBaseline = raw.legacyPaidBaseline;
      prepared.item.paid = billingPaidTotal(getStateInternal(), prepared.item);
      if (prepared.item.status !== 'rejected')
        prepared.item.status = Logic.billingStatusOf(getStateInternal(), prepared.item);
      if (existingBil)
        Logic.resetBillingApprovalOnFinancialEdit(existingBil,
          prepared.item, actorName(), new Date().toISOString());
      if (!existingBil) {
        prepared.item.approvalStatus = 'draft';
        prepared.item.approvalHistory = [{ from: null, to: 'draft',
          by: actorName(), at: new Date().toISOString(), note: '' }];
      }
      auditSave('billings', 'billing', prepared.item,
        (prepared.item.number || 'مستخلص') + ' — صافي ' +
        Logic.fmt(prepared.item.net) + ' جنيه');
      break;
    }
    case 'billingApprovalStatus': {
      const existingApproval = readItemById('billings', data.id);
      const applied = Logic.applyBillingApproval(existingApproval,
        data.status, actorName(), new Date().toISOString(), data.note);
      if (applied.error) return { ok: false, error: applied.error };
      saveItem('billings', applied.item);
      audit('billing_approval', 'billing', applied.item.id,
        (applied.item.number || 'مستخلص') + ' — اعتماد: ' +
          Logic.BILLING_APPROVAL_STATUS[applied.from] + ' ← ' +
          Logic.BILLING_APPROVAL_STATUS[applied.to],
        data.note ? String(data.note).trim() : '');
      return { ok: true, state: getState() };
    }
    case 'saveBoqItem': return saveBoqItem(data.item);
    case 'deleteBoqItem': return deleteBoqItem(data.id);
    case 'saveChangeOrder': return saveChangeOrder(data.item);
    case 'deleteChangeOrder': return deleteChangeOrder(data.id);
    case 'releaseRetention': return releaseRetention(data);
    case 'saveMaterial': return saveMaterial(data.item);
    case 'saveStockMove': return saveStockMove(data.item);
    case 'savePurchaseRequest': return savePurchaseRequest(data.item);
    case 'purchaseRequestStatus': return purchaseRequestStatus(data);
    case 'saveQuotation': return saveQuotation(data.item);
    case 'selectQuotation': return selectQuotation(data);
    case 'createPurchaseOrder': return createPurchaseOrder(data);
    case 'cancelPurchaseOrder': return cancelPurchaseOrder(data);
    case 'saveGoodsReceipt': return saveGoodsReceipt(data.item);
    case 'saveCheck': {
      const item = Object.assign({}, data.item || {});
      const existing = readItemById('checks', item.id);
      Logic.mergeProtectedFields(existing, item);
      if (existing) {
        item.statusHistory = existing.statusHistory || [];
        item.postedTxId = existing.postedTxId || null;
        item.postedDate = existing.postedDate || null;
        if (item.status === undefined) item.status = existing.status;
      }
      item.billingId = item.billingId || null;
      const perr = Logic.postedEditError(getStateInternal(), 'checks', existing, item);
      if (perr) return { ok: false, error: perr };
      const cperr = periodError(item.issueDate || item.date, existing ? 'تعديل شيك' : 'تسجيل شيك') ||
        (existing ? periodError(existing.issueDate || existing.date, 'تعديل شيك') : null);
      if (cperr) return { ok: false, error: cperr };
      const checkErr = validateCheckItem(item, getStateInternal(), existing);
      if (checkErr) return { ok: false, error: checkErr };
      auditSave('checks', 'check', item, 'شيك ' + (item.checkNo || ''));
      break;
    }
    case 'checkStatus': {
      const row = db.prepare('SELECT data FROM checks WHERE id = ?').get(data.id);
      if (!row) return { ok: false, error: 'الشيك غير موجود' };
      const check = JSON.parse(row.data);
      if (data.status === 'cleared' && check.status !== 'cleared' &&
          !Logic.isPosted(getStateInternal(), 'check', check.id)) {
        return { ok: false, error: 'تحصيل/صرف الشيك بيتم بزر «ترحيل» عشان الفلوس تتحرك فعلًا في الخزينة/البنك' };
      }
      if (check.status === 'cleared' && data.status !== 'cleared' &&
          Logic.isPosted(getStateInternal(), 'check', check.id)) {
        return { ok: false, error: 'الشيك ده اترحّل خلاص — إلغِ سند الترحيل الأول لو عايز ترجّع حالته' };
      }
      if (!['pending', 'under_collection', 'cleared', 'bounced', 'cancelled']
          .includes(data.status))
        return { ok: false, error: 'حالة الشيك مش معروفة' };
      const checkStatusPeriodErr = periodError(check.issueDate, 'تغيير حالة شيك');
      if (checkStatusPeriodErr) return { ok: false, error: checkStatusPeriodErr };
      check.status = data.status;
      check.statusHistory = (check.statusHistory || []).concat([{ status: data.status, date: Logic.localDate() }]);
      saveItem('checks', check);
      audit('update', 'check', check.id, 'شيك ' + (check.checkNo || ''),
        'الحالة بقت: ' + data.status);
      break;
    }
    case 'saveAdvance': {
      const rawAdvance = data.item || {};
      const existingAdv = rawAdvance.id
        ? readItemById('advances', rawAdvance.id) : null;
      const preparedAdvance = prepareAdvanceItem(rawAdvance,
        getStateInternal(), existingAdv, data);
      if (preparedAdvance.error) return { ok: false, error: preparedAdvance.error };
      const item = preparedAdvance.item;
      const aperr = periodError(item.date, existingAdv ? 'تعديل سلفة / عهدة' : 'تسجيل سلفة / عهدة') ||
        (existingAdv ? periodError(existingAdv.date, 'تعديل سلفة / عهدة') : null);
      if (aperr) return { ok: false, error: aperr };
      if (!item.voucherNo || readTable('advances').some(x =>
          x.id !== item.id && x.voucherNo === item.voucherNo))
        item.voucherNo = Logic.nextAdvanceNo(readTable('advances'));
      auditSave('advances', 'advance', item,
        'سلفة / عهدة ' + item.voucherNo + ' — ' + Logic.fmt(item.amount) + ' جنيه');
      break;
    }
    case 'saveBudget': {
      const item = data.item || {};
      const berr = Logic.validateBudgetItem(getStateInternal(), item);
      if (berr) return { ok: false, error: berr };
      item.category = String(item.category).trim();
      item.planned = Number(item.planned);
      item.notes = String(item.notes || '').trim();
      const existingBud = readItemById('budgets', item.id);
      const budgetRefErr = refError(getStateInternal(), 'projects', item.projectId,
        'مشروع بند الخطة', { existingId: existingBud && existingBud.projectId });
      if (budgetRefErr) return { ok: false, error: budgetRefErr };
      if ((!existingBud || money2(existingBud.planned) !== money2(item.planned) ||
           existingBud.projectId !== item.projectId ||
           existingBud.category !== item.category) &&
          (projectHasClosedActivity(getStateInternal(), item.projectId) ||
           (existingBud && projectHasClosedActivity(getStateInternal(), existingBud.projectId))))
        return { ok: false, error: 'المشروع ده له نشاط في فترة مقفلة — بند الخطة ما يتغيرش بأثر رجعي. افتح الفترة الأول' };
      auditSave('budgets', 'budget', item,
        'خطة تكلفة: ' + item.category + ' — ' + Logic.fmt(item.planned) + ' جنيه'
        + (existingBud ? ' (كانت ' + Logic.fmt(existingBud.planned) + ')' : ''));
      break;
    }
    case 'deleteBudget': return deleteBudget(data.id);
    case 'saveGuarantee': {
      const item = Object.assign({}, data.item || {});
      const existing = readItemById('guarantees', item.id);
      Logic.mergeProtectedFields(existing, item);
      item.amount = Number(item.amount);
      item.coverAmount = Number(item.coverAmount != null && Number(item.coverAmount) !== 0
        ? item.coverAmount : (item.cover || 0));
      item.cover = item.coverAmount;
      item.commission = Number(item.commission || 0);
      item.guaranteeCashPosted = item.guaranteeCashPosted === true;
      item.status = String(item.status || 'ساري').trim() || 'ساري';
      if (item.guaranteeCashPosted && !item.accountId)
        return { ok: false, error: 'اختار البنك / الخزينة اللي اتخصم منها غطاء وعمولة خطاب الضمان، أو شيل علامة «الغطاء اتخصم فعلًا» لو ده تسجيل متابعة بس' };
      if (item.coverAmount > item.amount)
        return { ok: false, error: 'غطاء خطاب الضمان أكبر من مبلغ الضمان نفسه — راجع الأرقام' };
      if (!Number.isFinite(item.amount) || item.amount <= 0)
        return { ok: false, error: 'مبلغ خطاب الضمان لازم يكون أكبر من صفر' };
      if (!Number.isFinite(item.coverAmount) || item.coverAmount < 0 ||
          !Number.isFinite(item.commission) || item.commission < 0)
        return { ok: false, error: 'غطاء وعمولة خطاب الضمان لازم يكونوا أرقامًا صفرًا أو أكبر' };
      for (const d of [item.issueDate, item.expiryDate])
        if (d && !Logic.isDateStr(d))
          return { ok: false, error: 'تاريخ خطاب الضمان مش صحيح' };
      if (item.issueDate && item.expiryDate && item.expiryDate < item.issueDate)
        return { ok: false, error: 'تاريخ انتهاء خطاب الضمان قبل تاريخ إصداره' };
      const gperr = periodError(item.issueDate || Logic.localDate(),
          existing ? 'تعديل خطاب ضمان' : 'تسجيل خطاب ضمان') ||
        (existing && existing.issueDate
          ? periodError(existing.issueDate, 'تعديل خطاب ضمان') : null);
      if (gperr) return { ok: false, error: gperr };
      const stateNow = getStateInternal();
      for (const [table, id, label, oldId] of [
        ['projects', item.projectId, 'مشروع خطاب الضمان', existing && existing.projectId],
        ['parties', item.partyId, 'جهة خطاب الضمان', existing && existing.partyId],
        ['accounts', item.accountId, 'حساب خطاب الضمان', existing && existing.accountId]
      ]) {
        if (!id) continue;
        const err = refError(stateNow, table, id, label,
          { existingId: oldId, activeAccount: table === 'accounts' });
        if (err) return { ok: false, error: err };
      }
      if (existing && item.projectId &&
          projectHasClosedActivity(stateNow, item.projectId) &&
          (money2(existing.amount) !== money2(item.amount) ||
           money2(existing.coverAmount) !== money2(item.coverAmount) ||
           money2(existing.commission) !== money2(item.commission) ||
           (existing.issueDate || '') !== (item.issueDate || '') ||
           (existing.expiryDate || '') !== (item.expiryDate || '')))
        return { ok: false, error: 'المشروع ده له نشاط في فترة مقفلة — مبلغ وغطاء وعمولة وتواريخ خطاب الضمان ما يتغيروش بأثر رجعي. افتح الفترة الأول' };
      auditSave('guarantees', 'guarantee', item,
        'خطاب ضمان ' + (item.kind || ''));
      break;
    }
    case 'saveRecurring': {
      const item = Object.assign({}, data.item || {});
      const existing = readItemById('recurring', item.id);
      Logic.mergeProtectedFields(existing, item);
      if (existing) {
        item.postedPeriods = existing.postedPeriods || [];
        item.postedTxId = existing.postedTxId || null;
        item.postedDate = existing.postedDate || null;
        item.lastPosted = existing.lastPosted || null;
      }
      item.amount = Number(item.amount);
      item.day = Number(item.dayOfMonth || item.day || 1);
      item.dayOfMonth = item.day;
      if (item.startDate && !Logic.isDateStr(item.startDate))
        return { ok: false, error: 'تاريخ بداية المصروف المتكرر مش صحيح' };
      if (item.startDate) item.startPeriod = String(item.startDate).slice(0, 7);
      else if (item.startPeriod && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(item.startPeriod)))
        return { ok: false, error: 'شهر بداية المصروف المتكرر مش صحيح' };
      const recPostedErr = Logic.postedEditError(getStateInternal(), 'recurring', existing, item);
      if (recPostedErr) return { ok: false, error: recPostedErr };
      if (item.partyId) {
        const partyErr = refError(getStateInternal(), 'parties', item.partyId,
          'جهة المصروف المتكرر', { existingId: existing && existing.partyId });
        if (partyErr) return { ok: false, error: partyErr };
      }
      if (!String(item.name || '').trim())
        return { ok: false, error: 'اكتب اسم المصروف المتكرر' };
      if (!Number.isFinite(item.amount) || item.amount <= 0)
        return { ok: false, error: 'مبلغ المصروف المتكرر لازم يكون أكبر من صفر' };
      if (!Number.isInteger(item.day) || item.day < 1 || item.day > 31)
        return { ok: false, error: 'يوم المصروف المتكرر لازم يكون من 1 ل31' };
      if (item.projectId) {
        const err = refError(getStateInternal(), 'projects', item.projectId,
          'مشروع المصروف المتكرر', { existingId: existing && existing.projectId });
        if (err) return { ok: false, error: err };
      }
      if (existing && (existing.postedPeriods || []).length &&
          closedThroughValue() &&
          (money2(existing.amount) !== money2(item.amount) ||
           (existing.category || '') !== (item.category || '') ||
           (existing.projectId || null) !== (item.projectId || null) ||
           Number(existing.day || 1) !== item.day) &&
          (existing.postedPeriods || []).some(p =>
            String(p) <= String(closedThroughValue()).slice(0, 7)))
        return { ok: false, error: 'المصروف المتكرر ده اترحّل في فترة مقفلة — مبلغه وبنده ومشروعه ويومه ما يتغيروش بأثر رجعي' };
      auditSave('recurring', 'recurring', item, 'مصروف متكرر: ' + (item.name || ''));
      break;
    }
    case 'saveLabor': {
      const item = Object.assign({}, data.item || {});
      const existing = readItemById('labor', item.id);
      Logic.mergeProtectedFields(existing, item);
      const perr = Logic.postedEditError(getStateInternal(), 'labor', existing, item);
      if (perr) return { ok: false, error: perr };
      if (existing) {
        item.status = existing.status;
        item.postedTxId = existing.postedTxId || null;
        item.postedDate = existing.postedDate || null;
      } else if (item.status === 'paid') {
        return { ok: false, error: 'يومية العمال بتتسجل مستحقة الأول، والدفع بترحيلها لسند صرف' };
      }
      const lperr = periodError(item.date, existing ? 'تعديل يومية عمال' : 'تسجيل يومية عمال') ||
        (existing ? periodError(existing.date, 'تعديل يومية عمال') : null);
      if (lperr) return { ok: false, error: lperr };
      if (!Logic.isDateStr(item.date || ''))
        return { ok: false, error: 'تاريخ يومية العمال مش صحيح' };
      const projectErr = refError(getStateInternal(), 'projects', item.projectId,
        'مشروع يومية العمال', { existingId: existing && existing.projectId });
      if (projectErr) return { ok: false, error: projectErr };
      item.workers = Number(item.workers || 0);
      item.dailyWage = Number(item.dailyWage || 0);
      item.advances = Number(item.advances || 0);
      if (!Number.isFinite(item.workers) || item.workers < 0 ||
          !Number.isFinite(item.dailyWage) || item.dailyWage < 0 ||
          !Number.isFinite(item.advances) || item.advances < 0)
        return { ok: false, error: 'عدد العمال والأجر والسلف لازم يكونوا أرقامًا صفرًا أو أكبر' };
      if (item.workers * item.dailyWage <= 0)
        return { ok: false, error: 'إجمالي يومية العمال لازم يكون أكبر من صفر' };
      if (item.advances > item.workers * item.dailyWage)
        return { ok: false, error: 'سلف يومية العمال أكبر من إجمالي اليومية' };
      item.boqItemId = item.boqItemId || null;
      const laborBoqErr = Logic.boqItemRefError(getStateInternal(),
        item.projectId, item.boqItemId, 'بند مقايسة اليومية');
      if (laborBoqErr) return { ok: false, error: laborBoqErr };
      if (item.workerId) {
        const workerErr = refError(getStateInternal(), 'parties', item.workerId,
          'عامل اليومية', { existingId: existing && existing.workerId });
        if (workerErr) return { ok: false, error: workerErr };
      }
      if (!item.id) item.id = 'lab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      const laborSync = Logic.planLaborAdvanceSync(getStateInternal(), item, existing);
      if (laborSync.error) return { ok: false, error: laborSync.error };
      Object.assign(item, laborSync.item);
      transaction(() => {
        for (const adv of laborSync.advances) saveItem('advances', adv);
        auditSave('labor', 'labor', item, 'يومية عمال ' + (item.date || ''));
      });
      break;
    }
    case 'saveCashCount': {
      const item = Object.assign({}, data.item || {});
      const existing = readItemById('cash_counts', item.id);
      if (!Logic.isDateStr(item.date || ''))
        return { ok: false, error: 'تاريخ جرد الخزينة مش صحيح' };
      const cperr = periodError(item.date, existing ? 'تعديل جرد خزينة' : 'تسجيل جرد خزينة') ||
        (existing ? periodError(existing.date, 'تعديل جرد خزينة') : null);
      if (cperr) return { ok: false, error: cperr };
      const accountErr = refError(getStateInternal(), 'accounts', item.accountId,
        'حساب جرد الخزينة', { existingId: existing && existing.accountId });
      if (accountErr) return { ok: false, error: accountErr };
      const denominations = item.denominations && typeof item.denominations === 'object'
        ? item.denominations : {};
      for (const [denom, count] of Object.entries(denominations)) {
        const c = Number(count);
        if (!(denom === 'coins' || Logic.DENOMINATIONS.includes(Number(denom))) ||
            !Number.isFinite(c) || c < 0)
          return { ok: false, error: 'فئات جرد الخزينة لازم تكون أرقامًا صحيحة' };
      }
      item.counted = Logic.countCash(denominations);
      item.total = item.counted;
      item.bookBalance = Logic.accountStatement(getStateInternal(),
        item.accountId, { to: item.date }).closing;
      item.diff = money2(item.counted - item.bookBalance);
      auditSave('cash_counts', 'cashCount', item, 'جرد خزينة');
      break;
    }
    case 'saveSettings': {
      const s = data.settings || {};
      const before = settingsState();
      if (s.taxRates) {
        for (const [key, value] of Object.entries(s.taxRates)) {
          const rate = Number(value);
          if (!Number.isFinite(rate) || rate < 0 || rate > 100)
            return { ok: false, error: 'نسبة الضريبة «' + key + '» لازم تكون بين صفر و100' };
        }
      }
      if (s.fxRates) {
        for (const [key, value] of Object.entries(s.fxRates)) {
          const rate = Number(value);
          if (!Number.isFinite(rate) || rate <= 0)
            return { ok: false, error: 'سعر تحويل «' + key + '» لازم يكون أكبر من صفر' };
        }
      }
      if (s.idleLockMinutes != null &&
          (!Number.isFinite(Number(s.idleLockMinutes)) || Number(s.idleLockMinutes) < 0))
        return { ok: false, error: 'مدة القفل التلقائي لازم تكون صفرًا أو أكبر' };
      if (s.backupSchedule && s.backupSchedule.mode &&
          !Logic.BACKUP_SCHEDULE_MODES.includes(s.backupSchedule.mode))
        return { ok: false, error: 'وضع جدولة النسخ الاحتياطي مش معروف' };
      if (s.backupSetupState != null &&
          !['pending', 'configured', 'skipped'].includes(String(s.backupSetupState)))
        return { ok: false, error: 'حالة إعداد النسخ الاحتياطي مش معروفة' };
      if (s.companyName != null) setSetting('companyName', s.companyName);
      if (s.taxRates) setSetting('taxRates', JSON.stringify(s.taxRates));
      if (s.idleLockMinutes != null) { setSetting('idleLockMinutes', String(s.idleLockMinutes));
        /* فورم الإعدادات بيبعت القيمة دايمًا؛ العلامة بس لو اتغيرت فعلًا */
        if (Number(s.idleLockMinutes) !== Number(before.idleLockMinutes || 0))
          setSetting('idleLockConfigured', '1'); }
      if (s.actorName != null) setSetting('actorName', String(s.actorName).trim());
      if (s.backupSchedule) setSetting('backupSchedule', JSON.stringify({
        mode: Logic.BACKUP_SCHEDULE_MODES.includes(s.backupSchedule.mode)
          ? s.backupSchedule.mode : 'off',
        folder: String(s.backupSchedule.folder || ''),
        keep: Logic.normalizeBackupKeep(s.backupSchedule.keep),
        encrypt: s.backupSchedule.encrypt !== false
      }));
      if (s.backupSetupState != null)
        setSetting('backupSetupState', String(s.backupSetupState));
      if (s.fxRates) {
        setSetting('fxRates', JSON.stringify(s.fxRates));
        const prevStamps = before.fxRatesUpdatedAt || {};
        const stamps = {};
        for (const [key, value] of Object.entries(s.fxRates))
          stamps[key] = Number((before.fxRates || {})[key]) === Number(value) &&
              prevStamps[key] ? prevStamps[key] : Logic.localDate();
        setSetting('fxRatesUpdatedAt', JSON.stringify(stamps));
      }
      if (s.uiZoom != null) setSetting('uiZoom', String(Logic.normalizeUiZoom(s.uiZoom)));
      if (s.uiFont != null) setSetting('uiFont', Logic.normalizeUiFont(s.uiFont));
      if (s.uiLang != null) setSetting('uiLang', Logic.normalizeUiLang(s.uiLang));
      if (s.uiMode != null) { setSetting('uiMode', Logic.normalizeUiMode(s.uiMode)); setSetting('uiModeNoticeSeen', '1'); }
      if (s.uiModeNoticeSeen != null) setSetting('uiModeNoticeSeen', Logic.normalizeUiModeNoticeSeen(s.uiModeNoticeSeen) ? '1' : '0');
      if (s.networkUiEnabled != null) setSetting('networkUiEnabled', Logic.normalizeNetworkUiEnabled(s.networkUiEnabled) ? '1' : '0');
      if (s.deliveryAlertDays != null) setSetting('deliveryAlertDays', String(Logic.normalizeDeliveryAlertDays(s.deliveryAlertDays)));
      const changed = [];
      if (s.taxRates && JSON.stringify(s.taxRates) !== JSON.stringify(before.taxRates))
        changed.push('نسب الضرائب');
      if (s.backupSchedule &&
          JSON.stringify(s.backupSchedule) !== JSON.stringify(before.backupSchedule))
        changed.push('جدولة النسخ الاحتياطي');
      if (s.fxRates && JSON.stringify(s.fxRates) !== JSON.stringify(before.fxRates))
        changed.push('أسعار تحويل العملات المعلنة');
      if (s.actorName != null && String(s.actorName).trim() !== before.actorName)
        changed.push('اسم المستخدم');
      if (changed.length)
        audit('settings', 'settings', null, 'تعديل إعدادات حساسة', changed.join('، '));
      break;
    }
    case 'archiveItem': return archiveItem(data.table, data.id, data.archived);
    case 'deleteItem': return deleteItem(data.table, data.id);
    case 'postCheck': return postCheck(data);
    case 'postLabor': return postLabor(data);
    case 'postRecurring': return postRecurring(data);
    case 'addAttachment': return addAttachment(data);
    case 'openAttachment': return openAttachment(data.id);
    case 'deleteAttachment': return deleteAttachment(data.id);
    case 'closePeriod': return closePeriod(data);
    case 'openPeriod': return openPeriod(data);
    case 'saveOpeningEntry': return saveOpeningEntry(data.item);
    case 'deleteOpeningEntry': return deleteOpeningEntry(data.id);
    case 'saveChartAccount': return saveChartAccount(data.item);
    case 'deleteChartAccount': return deleteChartAccount(data.code);
    case 'saveManualEntry': return saveManualEntry(data.item);
    case 'deleteManualEntry': return deleteManualEntry(data.id);
    case 'runScheduledBackup': return runScheduledBackupIfDue({ force: !!data.force, password: data.password });
    case 'wipeAll': return wipeAll(data.wipePassword);
    case 'exportBackup': {
      const r = exportBackup();
      setSetting('lastBackupAt', new Date().toISOString());
      setSetting('lastExternalBackupAt', new Date().toISOString());
      setSetting('lastExternalBackupEncrypted', '0');
      audit('backup', 'backup', null, 'تنزيل نسخة احتياطية',
        PLAIN_BACKUP_WARNING);
      r.state = getState();
      return r;
    }
    case 'exportEncryptedBackup': {
      const enc = encryptBackupJson(exportBackup().json, data.password);
      if (!enc.ok) return enc;
      setSetting('lastBackupAt', new Date().toISOString());
      setSetting('lastExternalBackupAt', new Date().toISOString());
      setSetting('lastExternalBackupEncrypted', '1');
      audit('backup', 'backup', null, 'تنزيل نسخة احتياطية مشفرة بباسورد', '');
      enc.state = getState();
      return enc;
    }
    case 'importBackup': return importBackup(data.json, data.password);
    case 'importParties': return importParties(data);
    case 'importBudgets': return importBudgets(data);
    case 'importChartAccounts': return importChartAccounts(data);
    case 'openExternal': {
      let url;
      try { url = new URL(String(data.url || '')); }
      catch (e) { return { ok: false, error: 'الرابط الخارجي المسموح هو GitHub بس' }; }
      if (url.protocol !== 'https:' || url.hostname !== 'github.com')
        return { ok: false, error: 'الرابط الخارجي المسموح هو GitHub بس' };
      return { ok: true };
    }
    case 'runIntegrityCheck': {
      const full = Logic.dataIntegrityCheck(getStateInternal());
      setSetting('lastIntegrityCheck', JSON.stringify(
        Logic.integrityStatusForUser(full, false)));
      const user = currentUser();
      const canDetails = !user || user.role === 'admin' ||
        userCanLocal(user, 'accountant', 'view');
      return { ok: true,
        integrity: Logic.integrityStatusForUser(full, canDetails),
        state: getState() };
    }
    case 'recordPrint': return recordPrint(data);
    case 'recordExport': return recordExport(data);
    case 'manualBackup': {
      /* باسورد صريح لنسخة يدوية: حد أدنى 6 أو خطأ واضح، لا صريحة صامتة */
      const b = autoBackup('manual',
        data.password ? { password: data.password } : {});
      if (b.ok) audit('backup', 'backup', null, 'نسخة أمان يدوية',
        b.path + (b.encrypted ? ' — مشفرة بباسورد' : ' — ' + PLAIN_BACKUP_WARNING));
      return b.ok ? { ok: true, backupPath: b.path, backupName: b.name,
        encrypted: !!b.encrypted, warning: b.warning || '',
        orphanedAttachments: b.orphanedAttachments || 0,
        state: getState() } : b;
    }
    case 'seedDemo': {
      const r = seedDemo();
      return r && r.ok === false ? r : { ok: true, state: getState() };
    }
    default: return { ok: false, error: 'أكشن غير معروف: ' + action };
  }
  return { ok: true, state: getState() };
}


function enrichSubmissionResult(result, action, data) {
  if (!result || result.ok === false || !result.state) return result;
  if (action === 'saveVoucher' && data && data.tx && data.tx.id) {
    const tx = (result.state.transactions || [])
      .find(t => t.id === data.tx.id);
    if (tx) {
      result.txId = tx.id;
      if (tx.voucherNo) result.voucherNo = tx.voucherNo;
    }
  }
  return result;
}
function durableSubmissionResult(result) {
  const clean = (value, key) => {
    if (key === 'state') return undefined;
    if (['password', 'currentPassword', 'newPassword', 'openPassword',
         'wipePassword', 'sessionToken', 'dataBase64', 'json']
        .includes(key)) return undefined;
    if (Array.isArray(value)) return value.map(v => clean(v, ''));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        const c = clean(v, k);
        if (c !== undefined) out[k] = c;
      }
      return out;
    }
    return value === undefined ? null : value;
  };
  const stored = clean(cloneDeep(result || { ok: true }), '');
  if (result && result.state) stored.__hasState = true;
  let json = JSON.stringify(stored);
  if (json.length > 262144) {
    const summary = { ok: stored.ok !== false,
      __hasState: !!stored.__hasState, resultSummaryOnly: true };
    for (const k of ['id', 'txId', 'voucherNo', 'number',
      'attachmentId', 'closedThrough', 'imported', 'message',
      'backupName', 'encrypted', 'warning'])
      if (stored[k] !== undefined) summary[k] = stored[k];
    json = JSON.stringify(summary);
  }
  return json;
}
function pruneCompletedSubmissions(nowMs) {
  if (!db) return;
  const now = Number(nowMs) || Date.now();
  db.prepare('DELETE FROM completed_submissions WHERE created_ms < ?')
    .run(now - COMPLETED_SUBMISSION_MAX_AGE_MS);
  db.prepare(`DELETE FROM completed_submissions WHERE key IN (
    SELECT key FROM completed_submissions
    ORDER BY created_ms DESC, rowid DESC LIMIT -1 OFFSET ?)`)
    .run(COMPLETED_SUBMISSION_KEEP);
}
function completedSubmission(key) {
  if (!db) return null;
  const row = prepareCached(
    'SELECT fingerprint, result FROM completed_submissions WHERE key = ?')
    .get(key);
  if (!row) return null;
  try {
    return { fingerprint: row.fingerprint, result: JSON.parse(row.result) };
  } catch (e) { return null; }
}
function rememberCompletedSubmission(key, action, submissionId,
    fingerprint, result) {
  const now = Date.now();
  db.prepare(`INSERT INTO completed_submissions
    (key,user_id,action,submission_id,fingerprint,result,created_at,created_ms)
    VALUES(?,?,?,?,?,?,?,?)`)
    .run(key, String(currentUserId || 'none'), action, submissionId,
      fingerprint, durableSubmissionResult(result),
      new Date(now).toISOString(), now);
  pruneCompletedSubmissions(now);
}
function clearCompletedSubmissions() {
  if (db) db.exec('DELETE FROM completed_submissions');
}

/* 26.1.4/26.2.2: منع الحفظ المزدوج الدائم في طبقة البيانات. الواجهة تولّد
 * clientSubmissionId واحدًا لكل ضغطة حفظ وتعيد استعماله عند
 * تأكيد التاريخ/المكشوف/التكرار. نفس المعرف بعد نجاح يرجع
 * النتيجة السابقة بحالة محدثة، ولا ينفذ العملية مرة تانية؛
 * ونفس المعرف بحمولة مختلفة خطأ صريح لا حفظ صامت. */
function handle(action, data) {
  data = data || {};
  const submissionId = String(data.clientSubmissionId || '').trim();
  if (!submissionId || !IDEMPOTENT_SAVE_ACTIONS.has(action))
    return handleInternal(action, data);
  if (submissionId.length > 128)
    return { ok: false, error: 'معرف عملية الحفظ غير صالح — حدّث الشاشة وحاول تاني' };
  const key = String(currentUserId || 'none') + '|' + action + '|' + submissionId;
  const fingerprint = submissionFingerprint(action, data);
  const completed = completedSubmission(key);
  if (completed) {
    if (completed.fingerprint !== fingerprint)
      return { ok: false,
        error: 'معرف عملية الحفظ ده اتستخدم قبل كده لبيانات مختلفة — حدّث الشاشة وحاول تاني' };
    const replay = cloneDeep(completed.result);
    const hadState = !!replay.__hasState;
    delete replay.__hasState;
    replay.duplicateSubmission = true;
    if (hadState) replay.state = getState();
    return replay;
  }
  if (activeSubmissions.has(key))
    return { ok: false, duplicateSubmission: true,
      error: 'الحفظ شغال دلوقتي — استنى لحظة وما تدوسش حفظ تاني' };
  activeSubmissions.add(key);
  try {
    /* الحفظ وسجل منع تكراره في معاملة SQLite واحدة: انقطاع بعد
     * نجاح الحفظ وقبل وصول الرد لا يترك حركة بلا مفتاح دائم. */
    return transaction(() => {
      const result = enrichSubmissionResult(
        handleInternal(action, data), action, data);
      if (result && result.ok !== false && !result.requiresConfirmation)
        rememberCompletedSubmission(key, action, submissionId,
          fingerprint, result);
      return result;
    });
  } finally {
    activeSubmissions.delete(key);
  }
}

/* ============================================================
 * 26.1.0: واجهة الشبكة والمزامنة (network.js)
 * الخادم على جهاز الرئيسي ينفذ نفس handle() بصلاحيات الموظف
 * صاحب الجلسة، ثم يعيد مستخدم الجهاز المحلي كما كان — فالمدير
 * الجالس على الرئيسي لا يتأثر، وكل حركة تتسجل باسم صاحبها
 * الحقيقي من جلسة الخادم لا من كلام العميل. كل التنفيذ متزامن
 * في عملية واحدة، فلا تداخل بين طلبين.
 * ============================================================ */
function withUserContext(userId, fn) {
  const prevUser = currentUserId;
  const prevBackupPw = sessionBackupPassword;
  currentUserId = userId || null;
  try { return fn(); }
  finally {
    currentUserId = prevUser;
    sessionBackupPassword = prevBackupPw;
  }
}
function handleAs(userId, action, data) {
  return withUserContext(userId, () => handle(action,
    Object.assign({}, data || {}, { sessionToken: sessionSecret })));
}
function getStateAs(userId) {
  return withUserContext(userId, () => getState());
}
function getStatePageAs(userId, data) {
  return withUserContext(userId, () => getStatePage(data));
}
function findUserIdByUsername(username) {
  const wanted = String(username || '').trim().toLowerCase();
  if (!wanted) return null;
  const user = appUsers().find(u =>
    String(u.username || u.name || '').trim().toLowerCase() === wanted ||
    String(u.name || '').trim().toLowerCase() === wanted);
  return user ? user.id : null;
}
function verifyLogin(userId, password) {
  if (!userId || userId === 'admin')
    return { ok: false,
      error: 'الدخول عبر الشبكة للموظفين بحساباتهم بس — المدير يدخل من الجهاز الرئيسي نفسه' };
  const user = appUsers().find(u => u.id === userId);
  if (!user || user.active === false)
    return { ok: false, error: 'المستخدم ده مش موجود أو متوقف — كلم المدير' };
  const pwErr = guardedPasswordError('user:' + user.id,
    user.name || user.username, password, user.passwordHash,
    'باسورد المستخدم غلط');
  if (pwErr) return { ok: false, error: pwErr,
    retryAfterSeconds: loginLockRemainingSeconds('user:' + user.id) || undefined };
  return { ok: true, user: { id: user.id, name: user.name,
    username: user.username || user.name, role: 'user',
    permissions: Logic.normalizePermissions(user.permissions) } };
}
function auditAs(userId, action, entityType, entityId, label, details) {
  return withUserContext(userId,
    () => audit(action, entityType, entityId, label, details));
}
function syncGet(key) {
  const row = prepareCached('SELECT data FROM sync_items WHERE key = ?')
    .get(String(key || ''));
  return row ? JSON.parse(row.data) : null;
}
function syncPut(record) {
  prepareCached('INSERT INTO sync_items(key,device_id,user_id,status,data,received_at) ' +
    'VALUES(?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET ' +
    'device_id = excluded.device_id, user_id = excluded.user_id, ' +
    'status = excluded.status, data = excluded.data, ' +
    'received_at = excluded.received_at')
    .run(record.key, record.deviceId || null, record.userId || null,
      record.status || 'pending', JSON.stringify(record),
      record.receivedAt || new Date().toISOString());
  return record;
}
function syncList(status) {
  const rows = status
    ? db.prepare('SELECT data FROM sync_items WHERE status = ? ' +
        'ORDER BY received_at').all(status)
    : db.prepare('SELECT data FROM sync_items ORDER BY received_at').all();
  return rows.map(r => JSON.parse(r.data));
}
function syncIdMapGet(deviceId, tempId) {
  const row = prepareCached(
    'SELECT real_id FROM sync_id_map WHERE device_id = ? AND temp_id = ?')
    .get(String(deviceId || ''), String(tempId || ''));
  return row ? row.real_id : null;
}
function syncIdMapPut(deviceId, tempId, realId) {
  prepareCached('INSERT INTO sync_id_map(device_id,temp_id,real_id) VALUES(?,?,?) ' +
    'ON CONFLICT(device_id,temp_id) DO UPDATE SET real_id = excluded.real_id')
    .run(String(deviceId || ''), String(tempId || ''), String(realId || ''));
}
function currentLocalUser() {
  const u = currentUser();
  return u ? { id: u.id, role: u.role, name: u.name } : null;
}

module.exports = { init, handle, getState, getStatePage, getSessionToken,
  handleAs, getStateAs, getStatePageAs, findUserIdByUsername, verifyLogin, changeOwnPassword, auditAs,
  recordExists: actionRecordExists, withTransaction: transaction,
  syncGet, syncPut, syncList, syncIdMapGet, syncIdMapPut,
  currentLocalUser, _dbPath: () => dbPath };
