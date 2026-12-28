'use strict';
/*
 * browser-api.js — محول تخزين محلي لنسخة الملف الواحد (المتصفح)
 * يطابق عقد window.api.call(action, data) => Promise المستخدم في الواجهة،
 * وينفذ نفس منطق src/main/db.js لكن بحفظ الحالة في localStorage
 * على جهاز المستخدم (بدون إنترنت وبدون تنصيب).
 * الباسوردات مجزأة بـ PBKDF2-HMAC-SHA256 (210 ألف دورة، WebCrypto)
 * مع ملح عشوائي، ولا تُحفظ كنص صريح أبدًا. الهاشات القديمة
 * SHA-256 بملح (salt:hash) تفضل شغالة وتترحّل لـ PBKDF2 عند
 * أول دخول ناجح، من غير ما تقفل البيانات على صاحبها.
 */
(function () {
  var APP_VERSION = '26.2.4';
  var STORAGE_KEY = 'construction-erp-v1';
  var TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
    'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor', 'cashCounts',
    'boqItems', 'changeOrders', 'retentionReleases',
    'attachments', 'auditLog', 'openingEntries', 'chartAccounts', 'manualEntries',
    'materials', 'stockMoves', 'purchaseRequests', 'quotations',
    'purchaseOrders', 'goodsReceipts'];

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function emptyStore() {
    var store = { settings: {}, journal: [], completedSubmissions: {} };
    TABLES.forEach(function (t) { store[t] = []; });
    return store;
  }

  var store = null;
  var currentUserId = null;
  var sessionBackupPassword = '';
  /* 26.2.2: منع تكرار دائم داخل store نفسه، فيُحفظ مع البيانات
   * في localStorage ولا يضيع بإعادة فتح الصفحة. لا يخرج في
   * getState أو النسخة الاحتياطية، ويُمسح عند المسح/الاسترجاع. */
  var COMPLETED_SUBMISSION_KEEP = 2000;
  var COMPLETED_SUBMISSION_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
  var activeSubmissions = new Map();
  /* 26.1.3: كاش اشتقاق قيود مربوط بمراجعة الحفظ والمستخدم */
  var dataRevision = 0;
  var derivedJournalCache = null;
  function load() {
    if (store) return store;
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }
    if (raw) {
      try { store = JSON.parse(raw); } catch (e) { store = null; }
      if (!store || typeof store !== 'object' || !store.settings) {
        // البيانات المخزنة تالفة: نحفظ الخام في مفتاح جانبي ونبدأ فاضيًا
        // بدل استبداله في صمت ببيانات تجريبية (كان ممكن يضيّع شغل المستخدم)
        var corruptKey = STORAGE_KEY + '-corrupt-' + Date.now();
        try { localStorage.setItem(corruptKey, raw); } catch (e) { /* تجاهل */ }
        store = emptyStore();
        store.settings.companyName = 'شركتي للمقاولات';
        store.settings.taxRates = { vat: 14, schedule: 8, withholding: 1 };
        store.settings.idleLockMinutes = 0;
        store.settings.dataSchemaVersion = 26;
        store.settings.dataRecovered = true;
        store.settings.corruptBackupKey = corruptKey;
        TABLES.forEach(function (t) { if (!Array.isArray(store[t])) store[t] = []; });
        persist();
        return store;
      }
    }
    if (!store || !store.settings) {
      // أول تشغيل على جهاز جديد بس: بنزّل بيانات تجريبية
      store = emptyStore();
      store.settings.companyName = 'شركتي للمقاولات';
      store.settings.taxRates = { vat: 14, schedule: 8, withholding: 1 };
      store.settings.idleLockMinutes = 0;
      store.settings.dataSchemaVersion = 26;
      store.settings.backupSetupState = 'pending';
      store.settings.uiModeNoticeSeen = true; /* تثبيت جديد: لا تنبيه تغيير قائمة */
      seedDemo();
      persist();
    }
    TABLES.forEach(function (t) { if (!Array.isArray(store[t])) store[t] = []; });
    if (!Array.isArray(store.journal)) store.journal = [];
    if (!store.completedSubmissions ||
        typeof store.completedSubmissions !== 'object' ||
        Array.isArray(store.completedSubmissions))
      store.completedSubmissions = {};
    pruneCompletedSubmissions();
    /* v26.0.4: إصلاح مدفوع المستخلصات القديمة مرة واحدة على
     * البيانات المرحّلة أصلًا (schema 26). الترحيل الأقدم من كده
     * بيعدي على migrateStateV26 اللي فيه نفس الإصلاح بعد نسخة الأمان. */
    if (Number(store.settings.dataSchemaVersion || 0) === 26)
      repairPaidBaselinesOnce();
    /* ترحيل v25 -> v26 لا ينزّل نسخة الأمان إلا للمدير أو عند
     * غياب أي باسورد/مستخدمين، حتى لا تصل نسخة كاملة لغير مخوّل. */
    if (!store.settings.openPasswordHash &&
        !(store.settings.appUsers || []).length) {
      currentUserId = 'admin';
      migrateBrowserV26IfNeeded();
    }
    // ترقية v10: الجهات القديمة بلا كود تأخذ كودها الثابت أول فتح
    if (typeof Logic !== 'undefined' && Logic.ensurePartyCodes &&
        Logic.ensurePartyCodes(store.parties).length) persist();
    if (currentUserId === null && !store.settings.openPasswordHash &&
        !(store.settings.appUsers || []).length) currentUserId = 'admin';
    return store;
  }
  function migrateBrowserV26IfNeeded() {
    if (typeof Logic === 'undefined') return false;
    var plan = Logic.migrationPlan(
      Number(store.settings.dataSchemaVersion || 0) || V26_SCHEMA_VERSION);
    if (!plan.ok) {
      store.settings.lastMigrationError = plan.error;
      persist();
      return false;
    }
    if (Number(store.settings.dataSchemaVersion || 0) === V26_SCHEMA_VERSION) return false;
    {
      var migrationState = { settings: Object.assign({}, store.settings),
        journal: store.journal };
      TABLES.forEach(function (t) { migrationState[t] = store[t]; });
      var migration = migrateStateV26(cloneJson(migrationState));
      if (!migration.changed) {
        store.settings.dataSchemaVersion = V26_SCHEMA_VERSION;
        store.settings.paidBaselineRepairV2604 = true;
        store.settings.lastMigrationError = '';
        persist();
      } else if (safetyDownload('قبل-ترحيل-v26').ok) {
        TABLES.forEach(function (t) { store[t] = migration.state[t] || []; });
        store.journal = migration.state.journal || [];
        store.settings.dataSchemaVersion = V26_SCHEMA_VERSION;
        store.settings.paidBaselineRepairV2604 = true;
        store.settings.lastMigrationError = '';
        audit('update', 'data', null, 'ترحيل البيانات إلى v26',
          'اتنزّلت نسخة أمان قبل الترحيل — ' + PLAIN_BACKUP_WARNING +
          ((migration.warnings || []).length
            ? ' — ' + migration.warnings.join('؛ ') : ''));
        persist();
      } else {
        store.settings.lastMigrationError =
          'ما قدرتش أنزّل نسخة أمان قبل ترحيل v26، فالبيانات فضلت زي ما هي — اعمل نسخة احتياطية يدوي وافتح البرنامج تاني';
        persist();
      }
    }
    return Number(store.settings.dataSchemaVersion || 0) === V26_SCHEMA_VERSION;
  }
  /* قرار IndexedDB (26.0.6): اتقيّم وما اتنفذش في الإصدار ده.
   * load() متزامن في كل المسارات، والتحويل لـ IndexedDB محتاج
   * إقلاع async وترحيل بيانات localStorage الحالية ومسار رجوع
   * آمن لو الترحيل فشل في النص — أي غلطة فيه ممكن تقفل بيانات
   * المستخدم برا البرنامج. الاكتفاء هنا بحماية صريحة: كشف فشل
   * الحفظ بدري، منع العمليات الخطرة طول ما الحفظ فاشل، تنبيه
   * ثابت في الواجهة مع زر تنزيل نسخة وزر إعادة محاولة. ترحيل
   * IndexedDB يتعمل لوحده بإصدار مستقل واختبارات ترحيل حقيقية. */
  function serializeStore() {
    var snapshot = Object.assign({}, store);
    Object.keys(snapshot).forEach(function (k) {
      if (k.indexOf('__') === 0) delete snapshot[k];
    });
    return JSON.stringify(snapshot);
  }
  /* لقطة قبل عملية كبيرة (استيراد/مسح): لو الحفظ فشل بعد
   * التنفيذ نرجع بالحالة اللي في الذاكرة للي كانت على القرص،
   * بدل ما البرنامج يكمل على بيانات مش محفوظة ومختلفة. */
  function snapshotStore() { return serializeStore(); }
  function restoreStore(json) {
    var prev = JSON.parse(json);
    Object.keys(store).forEach(function (k) {
      if (k.indexOf('__') !== 0) delete store[k];
    });
    Object.assign(store, prev);
    persist();
  }
  /* 26.2.3: تأجيل الكتابة أثناء حفظ بمعرف إرسال. العملية كانت
   * تُكتب أولًا ثم سجل منع التكرار في كتابة ثانية، فلو امتلأ
   * التخزين بينهما قال البرنامج «اتلغت» وهي مسجلة فعلًا وظهرت
   * بعد إعادة الفتح. دلوقتي persist() أثناء التأجيل تعلّم
   * «في تغيير» بس، والكتابة الحقيقية واحدة في نهاية handle()
   * بعد إضافة سجل منع التكرار، فإما العملية والسجل معًا على
   * القرص أو لا شيء منهما، والتراجع عند الفشل حقيقي لأن
   * القرص لم يتغير أصلًا أثناء العملية. */
  var persistDeferDepth = 0;
  var persistDeferredDirty = false;
  function persist() {
    dataRevision += 1;
    derivedJournalCache = null;
    if (persistDeferDepth > 0) {
      persistDeferredDirty = true;
      /* لو الحفظ كان واقفًا أصلًا، لا ندّعي نجاحًا: persistGuard
       * يمنع العملية برسالة التخزين بدل تنفيذها على وهم. */
      return !store.__persistFailed;
    }
    try {
      localStorage.setItem(STORAGE_KEY, serializeStore());
      store.__persistFailed = false;
      store.__persistErrorAt = '';
      store.__persistErrorName = '';
      return true;
    } catch (e) {
      // مساحة ممتلئة أو التخزين مقفول: نعلّم الحالة والواجهة تحذّر المستخدم
      store.__persistFailed = true;
      store.__persistErrorAt = new Date().toISOString();
      store.__persistErrorName = String((e && e.name) || 'StorageError');
      return false;
    }
  }

  function pruneCompletedSubmissions(nowMs) {
    if (!store || !store.completedSubmissions) return;
    var now = Number(nowMs) || Date.now();
    var entries = Object.entries(store.completedSubmissions)
      .filter(function (e) {
        return e[1] && typeof e[1] === 'object' &&
          Number(e[1].at || 0) >= now - COMPLETED_SUBMISSION_MAX_AGE_MS;
      })
      .sort(function (a, b) {
        return Number(b[1].at || 0) - Number(a[1].at || 0);
      })
      .slice(0, COMPLETED_SUBMISSION_KEEP);
    store.completedSubmissions = Object.fromEntries(entries);
  }
  function enrichSubmissionResult(result, action, data) {
    if (!result || result.ok === false || !result.state) return result;
    if (action === 'saveVoucher' && data && data.tx && data.tx.id) {
      var tx = (result.state.transactions || []).find(function (t) {
        return t.id === data.tx.id;
      });
      if (tx) {
        result.txId = tx.id;
        if (tx.voucherNo) result.voucherNo = tx.voucherNo;
      }
    }
    return result;
  }
  function durableSubmissionResult(result) {
    function clean(value, key) {
      if (key === 'state') return undefined;
      if (['password', 'currentPassword', 'newPassword', 'openPassword',
           'wipePassword', 'sessionToken', 'dataBase64', 'json']
          .indexOf(key) >= 0) return undefined;
      if (Array.isArray(value))
        return value.map(function (v) { return clean(v, ''); });
      if (value && typeof value === 'object') {
        var out = {};
        Object.keys(value).forEach(function (k) {
          var c = clean(value[k], k);
          if (c !== undefined) out[k] = c;
        });
        return out;
      }
      return value === undefined ? null : value;
    }
    var stored = clean(cloneJson(result || { ok: true }), '');
    if (result && result.state) stored.__hasState = true;
    if (JSON.stringify(stored).length > 65536) {
      var summary = { ok: stored.ok !== false,
        __hasState: !!stored.__hasState, resultSummaryOnly: true };
      ['id', 'txId', 'voucherNo', 'number', 'attachmentId',
       'closedThrough', 'imported', 'message', 'backupName',
       'encrypted', 'warning'].forEach(function (k) {
        if (stored[k] !== undefined) summary[k] = stored[k];
      });
      return summary;
    }
    return stored;
  }
  /* طول ما الحفظ في localStorage فاشل، الحالة اللي في الذاكرة
   * مش مضمونة على القرص: نمنع أي تعديل (مسح/استيراد/حذف/حفظ/
   * باسوردات/إقفال) عشان المستخدم ما يشتغلش على بيانات هتختفي
   * أو تتبدل عند إعادة الفتح. المسموح بس: القراءة والدخول
   * والخروج وتنزيل نسخة احتياطية وحذف مرفق (بيفضّي مساحة
   * وطريق استرداد) وإعادة محاولة الحفظ. قبل المنع بنجرّب
   * الحفظ مرة تانية — لو المساحة اتفضّت برا البرنامج،
   * العملية تكمل عادي والمنع يتشال لوحده. */
  var PERSIST_ALLOWED_ACTIONS = ['getState', 'login', 'logout',
    'retryPersist', 'exportBackup', 'exportEncryptedBackup',
    'manualBackup', 'runScheduledBackup', 'openAttachment',
    'deleteAttachment', 'runIntegrityCheck', 'checkForUpdates',
    'openExternal', 'recordPrint', 'recordExport',
    'chooseBackupFolder'];
  function persistGuard(action) {
    if (!store || !store.__persistFailed) return null;
    if (PERSIST_ALLOWED_ACTIONS.indexOf(action) >= 0) return null;
    if (persist()) return null;
    return { ok: false, persistFailed: true, storageBlocked: true,
      error: 'الحفظ في متصفحك واقف (المساحة ممتلئة أو التخزين مقفول) — ' +
        'العملية دي اتمنعت عشان بياناتك ما تضيعش. نزّل نسخة احتياطية ' +
        'من التنبيه اللي فوق، فضّي مساحة أو احذف مرفقات كبيرة، ' +
        'وبعدين دوس «حاول الحفظ تاني»',
      state: getState() };
  }

  /* ---------- باسوردات: PBKDF2-HMAC-SHA256 (WebCrypto) ----------
   * الصيغة الجديدة: pbkdf2-sha256$210000$<ملح hex>$<هاش hex>
   * الصيغة القديمة: <ملح hex>:<SHA-256 hex> — تتحقق وتترحّل
   * للجديدة عند أول دخول ناجح (upgradePasswordHash تحت).
   * المقارنة ثابتة الزمن، وعدد الدورات المخزن له سقف عشان
   * هاش متلاعب فيه ما يعلّقش الدخول. */
  var PBKDF2_ITERATIONS = 210000;
  var PBKDF2_MAX_ITERATIONS = 2000000;
  function bytesToHex(bytes) {
    return Array.from(bytes).map(function (b) {
      return b.toString(16).padStart(2, '0');
    }).join('');
  }
  function hexToBytes(hex) {
    var text = String(hex || '');
    if (!/^[0-9a-fA-F]+$/.test(text) || text.length % 2) return null;
    var out = new Uint8Array(text.length / 2);
    for (var i = 0; i < out.length; i++)
      out[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function randomSalt() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return bytesToHex(a);
  }
  function timingSafeEqualHex(a, b) {
    var x = String(a || ''), y = String(b || '');
    var diff = x.length ^ y.length;
    var len = Math.max(x.length, y.length);
    for (var i = 0; i < len; i++)
      diff |= (x.charCodeAt(i % (x.length || 1)) || 0) ^
        (y.charCodeAt(i % (y.length || 1)) || 0);
    return diff === 0;
  }
  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return bytesToHex(new Uint8Array(buf));
    });
  }
  function pbkdf2Hex(password, saltBytes, iterations) {
    return crypto.subtle.importKey('raw',
      new TextEncoder().encode(String(password)), 'PBKDF2', false,
      ['deriveBits']).then(function (key) {
        return crypto.subtle.deriveBits(
          { name: 'PBKDF2', salt: saltBytes, iterations: iterations,
            hash: 'SHA-256' }, key, 256);
      }).then(function (bits) { return bytesToHex(new Uint8Array(bits)); });
  }
  function hashPassword(password) {
    var salt = randomSalt();
    return pbkdf2Hex(password, hexToBytes(salt), PBKDF2_ITERATIONS)
      .then(function (hash) {
        return 'pbkdf2-sha256$' + PBKDF2_ITERATIONS + '$' + salt + '$' + hash;
      });
  }
  /* يرجع { ok, needsUpgrade } — needsUpgrade لما الهاش قديم
   * SHA-256 أو دوراته أقل من المعيار الحالي. */
  function verifyPasswordDetailed(password, stored) {
    var fail = { ok: false, needsUpgrade: false };
    if (!stored) return Promise.resolve(fail);
    var text = String(stored);
    if (text.indexOf('pbkdf2-sha256$') === 0) {
      var parts = text.split('$');
      var iterations = Number(parts[1]);
      var saltBytes = hexToBytes(parts[2]);
      if (parts.length !== 4 || !Number.isInteger(iterations) ||
          iterations < 1 || iterations > PBKDF2_MAX_ITERATIONS ||
          !saltBytes || saltBytes.length < 8 || !hexToBytes(parts[3]))
        return Promise.resolve(fail);
      return pbkdf2Hex(password, saltBytes, iterations).then(function (hash) {
        var ok = timingSafeEqualHex(hash, parts[3].toLowerCase());
        return { ok: ok,
          needsUpgrade: ok && iterations < PBKDF2_ITERATIONS };
      }).catch(function () { return fail; });
    }
    var legacy = text.split(':');
    if (legacy.length !== 2 || !hexToBytes(legacy[0]) ||
        !hexToBytes(legacy[1]))
      return Promise.resolve(fail);
    return sha256(legacy[0] + ':' + String(password)).then(function (hash) {
      var ok = timingSafeEqualHex(hash, legacy[1].toLowerCase());
      return { ok: ok, needsUpgrade: ok };
    }).catch(function () { return fail; });
  }
  function verifyPassword(password, stored) {
    return verifyPasswordDetailed(password, stored)
      .then(function (r) { return r.ok; });
  }
  /* ترحيل هاش قديم بعد دخول ناجح: أي فشل (WebCrypto أو حفظ)
   * يسيب الهاش القديم شغال زي ما هو — الدخول ما يفشلش
   * والبيانات ما تتقفلش بسبب الترحيل. */
  function upgradePasswordHash(password, apply) {
    return hashPassword(password).then(function (hash) {
      apply(hash);
      persist();
    }).catch(function () { /* الهاش القديم يفضل شغال */ });
  }

  /* قفل خمول افتراضي 15 عند أول تعيين باسورد فتح فقط (26.0.6)،
   * دون تغيير أي مدة ظبطها المستخدم بنفسه قبلها. */
  function applyDefaultIdleLockOnFirstPassword(hadOpenPassword) {
    if (hadOpenPassword || store.settings.idleLockConfigured) return false;
    store.settings.idleLockMinutes = Logic.DEFAULT_IDLE_LOCK_MINUTES;
    store.settings.idleLockConfigured = true;
    return true;
  }

  /* ---------- الحالة كما تتوقعها الواجهة ---------- */
  function getStateInternal() {
    load();
    var state = { settings: {
      companyName: store.settings.companyName || '',
      appVersion: Logic.APP_VERSION,
      hasOpenPassword: !!store.settings.openPasswordHash,
      hasWipePassword: !!store.settings.wipePasswordHash,
      taxRates: store.settings.taxRates || { vat: 14, schedule: 8, withholding: 1 },
      idleLockMinutes: Number(store.settings.idleLockMinutes || 0),
      dataRecovered: !!store.settings.dataRecovered,
      corruptBackupKey: store.settings.corruptBackupKey || '',
      persistFailed: !!store.__persistFailed,
      persistErrorAt: store.__persistErrorAt || '',
      storageBlocked: !!store.__persistFailed,
      browserStorage: true,
      attachmentMaxBytes: (typeof Logic !== 'undefined' &&
        Logic.ATTACHMENT_MAX_BYTES_BROWSER) || 1536 * 1024,
      actorName: store.settings.actorName || '',
      closedThrough: store.settings.closedThrough || '',
      backupSchedule: store.settings.backupSchedule || { mode: 'off', folder: '' },
      backupSetupState: store.settings.backupSetupState || '',
      lastBackupAt: store.settings.lastBackupAt || '',
      lastScheduledBackupAt: store.settings.lastScheduledBackupAt || '',
      lastScheduledBackupPath: store.settings.lastScheduledBackupPath || '',
      lastScheduledBackupError: store.settings.lastScheduledBackupError || '',
      lastExternalBackupAt: store.settings.lastExternalBackupAt || '',
      lastExternalBackupEncrypted: !!store.settings.lastExternalBackupEncrypted,
      lastScheduledBackupEncrypted:
        store.settings.lastScheduledBackupEncrypted === true ? true
          : store.settings.lastScheduledBackupEncrypted === false ? false : null,
      lastIntegrityCheck: store.settings.lastIntegrityCheck || null,
      fxRates: store.settings.fxRates || {},
      fxRatesUpdatedAt: store.settings.fxRatesUpdatedAt || {},
      uiZoom: Logic.normalizeUiZoom(store.settings.uiZoom),
      uiFont: Logic.normalizeUiFont(store.settings.uiFont),
      uiLang: Logic.normalizeUiLang(store.settings.uiLang),
      uiMode: Logic.normalizeUiMode(store.settings.uiMode),
      uiModeChosen: store.settings.uiMode != null,
      uiModeNoticeSeen: Logic.normalizeUiModeNoticeSeen(store.settings.uiModeNoticeSeen),
      networkUiEnabled: Logic.normalizeNetworkUiEnabled(store.settings.networkUiEnabled),
      deliveryAlertDays: Logic.normalizeDeliveryAlertDays(store.settings.deliveryAlertDays),
      dataSchemaVersion: Number(store.settings.dataSchemaVersion || V26_SCHEMA_VERSION),
      autoBackupEncrypted: Logic.backupScheduleOf(store.settings.backupSchedule || {}).encrypt && !!sessionBackupPassword,
      scheduledBackupEncrypted: Logic.scheduledBackupEncrypted({
        backupSchedule: store.settings.backupSchedule || {},
        hasOpenPassword: !!store.settings.openPasswordHash }),
      autoBackupWarning: PLAIN_BACKUP_WARNING,
      lastMigrationError: store.settings.lastMigrationError || '',
      users: sanitizedUsers(),
      currentUser: currentUser()
    }};
    TABLES.forEach(function (t) { state[t] = store[t]; });
    state.attachments = (store.attachments || []).map(function (a) {
      var copy = Object.assign({}, a); delete copy.dataBase64; return copy;
    });
    state.journal = store.journal.slice().sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date)) ||
        String(a.voucherNo).localeCompare(String(b.voucherNo));
    });
    return state;
  }

  function getState() {
    load();
    if (!currentUser() && !((store.settings.appUsers || []).length ||
        store.settings.openPasswordHash))
      return getStateInternal();
    return filterStateForCurrentUser(getStateInternal());
  }
  /* 26.1.1 تكافؤ getStatePage مع الويندوز: صفحة واحدة من جدول
   * حالة واحد، وهي بالضبط شريحة getState()[table] للمستخدم نفسه
   * بنفس فلترة الصلاحيات والحجب وقواعد Logic.paginateRows. نسخة
   * المتصفح حالتها كلها في الذاكرة أصلًا، فالتوفير هنا في حجم
   * الرد للواجهة لا في القراءة — حد موثق لا ادعاء SQL.
   * 26.1.2 (ج2/م2): data.query اختياري {search, from, to, action,
   * entityType} بنفس عقد db.js حرفيًا: بدونه الشريحة القديمة،
   * وللجداول غير journal/auditLog يُتجاهل. journal = قيود
   * Logic.accountantJournal على الحالة المفلترة عبر
   * Logic.filterJournalEntries (بحث normAr كالواجهة، from/to،
   * الأحدث أولًا) + totals على كل المفلتر؛ مقيد بلا صلاحية
   * محاسب فارغ بإجمالي صفر حتى لا تُشتق قيود من سندات ظاهرة له.
   * auditLog = Logic.filterAuditLog نفسها بـq:search. قبل
   * الدخول فارغة كما db.js. */
  function getStatePage(data) {
    data = data || {};
    var table = String(data.table || '');
    var allowed = (typeof Logic !== 'undefined' && Logic.STATE_PAGE_TABLES) ||
      TABLES.concat(['journal']);
    if (allowed.indexOf(table) < 0)
      return { ok: false,
        error: 'جدول الحالة المطلوب مش معروف — اطلب صفحة من جدول حالة معروف' };
    var query = (typeof Logic !== 'undefined' &&
        typeof Logic.normalizeStatePageQuery === 'function')
      ? Logic.normalizeStatePageQuery(data.query) : null;
    var queryMode = !!query &&
      (table === 'journal' || table === 'auditLog');
    if (queryMode && table === 'journal') {
      var user = currentUser();
      var authConfigured = ((store.settings.appUsers || []).length ||
        store.settings.openPasswordHash);
      if ((!user && authConfigured) ||
          (user && user.role !== 'admin' &&
            !userCanLocal(user, 'accountant', 'view')))
        return Object.assign({ ok: true, table: table, rows: [] },
          Logic.pageMeta(0, data.page, data.pageSize),
          { totals: { debit: 0, credit: 0 } });
      var cacheKey = dataRevision + '|' +
        (user ? user.id : 'admin') + '|' +
        (typeof Logic.localDate === 'function' ? Logic.localDate() : '');
      var derived;
      if (derivedJournalCache && derivedJournalCache.key === cacheKey) {
        derived = derivedJournalCache.entries;
      } else {
        derived = Logic.accountantJournal(getState());
        derivedJournalCache = { key: cacheKey, entries: derived };
      }
      var filtered = Logic.filterJournalEntries(derived, query);
      var journalPage = Logic.paginateRows(filtered.rows,
        data.page, data.pageSize);
      journalPage.rows = JSON.parse(JSON.stringify(journalPage.rows));
      return Object.assign({ ok: true, table: table }, journalPage,
        { totals: filtered.totals });
    }
    if (queryMode && table === 'auditLog') {
      var auditState = getState();
      var auditRows = Logic.filterAuditLog(
        Array.isArray(auditState.auditLog) ? auditState.auditLog : [],
        { from: query.from, to: query.to, action: query.action,
          entityType: query.entityType, q: query.search });
      var auditPage = Logic.paginateRows(auditRows,
        data.page, data.pageSize);
      auditPage.rows = JSON.parse(JSON.stringify(auditPage.rows));
      return Object.assign({ ok: true, table: table }, auditPage);
    }
    var state = getState();
    var rows = Array.isArray(state[table]) ? state[table] : [];
    var page = Logic.paginateRows(rows, data.page, data.pageSize);
    page.rows = JSON.parse(JSON.stringify(page.rows));
    return Object.assign({ ok: true, table: table }, page);
  }
  function appUsers() {
    load();
    return (store.settings.appUsers || []).filter(function (u) { return u && u.id && u.name; });
  }
  function sanitizedUsers() {
    return appUsers().map(function (u) { return { id: u.id, name: u.name,
      username: u.username || u.name, active: u.active !== false,
      permissions: Logic.normalizePermissions(u.permissions) }; });
  }
  function currentUser() {
    load();
    if (currentUserId === 'admin') return { id: 'admin',
      name: String(store.settings.actorName || '').trim() || 'المدير الرئيسي',
      role: 'admin', active: true };
    var u = appUsers().find(function (x) { return x.id === currentUserId; });
    return u ? { id: u.id, name: u.name, username: u.username || u.name,
      role: 'user', active: u.active !== false,
      permissions: Logic.normalizePermissions(u.permissions) } : null;
  }
  function actorName() {
    var u = currentUser();
    return u ? u.name : (String(store.settings.actorName || '').trim() || 'المستخدم');
  }
  function actionRecordExists(action, data) {
    var item = (data && (data.item || data.tx)) || {};
    var id = item.id || (data && data.id);
    if (!id && !(action === 'saveChartAccount' && item.code)) return false;
    var map = { saveVoucher:'transactions', saveTransfer:'transactions',
      saveAccount:'accounts', saveParty:'parties', saveProject:'projects',
      saveBilling:'billings', billingApprovalStatus:'billings',
      saveBoqItem:'boqItems',
      saveChangeOrder:'changeOrders', saveCheck:'checks',
      saveAdvance:'advances', saveBudget:'budgets',
      saveGuarantee:'guarantees', saveRecurring:'recurring',
      saveLabor:'labor', saveMaterial:'materials',
      saveStockMove:'stockMoves', savePurchaseRequest:'purchaseRequests',
      saveQuotation:'quotations', createPurchaseOrder:'purchaseOrders',
      saveGoodsReceipt:'goodsReceipts', saveOpeningEntry:'openingEntries',
      saveChartAccount:'chartAccounts', saveManualEntry:'manualEntries',
      saveCashCount:'cashCounts', savePurchaseOrder:'purchaseOrders' };
    var table = map[action];
    if (!table || !store[table]) return false;
    if (action === 'saveChartAccount' && item.code)
      return store[table].some(function (x) {
        return x.id === id || String(x.code) === String(item.code).trim();
      });
    return store[table].some(function (x) { return x.id === id; });
  }
  function permissionGuard(action, data) {
    data = data || {};
    /* getStatePage قراءة مفلترة كـgetState كـdb.js: قبل الدخول
     * فارغة، وللمقيد بحدود صلاحياته — المنع في الصفوف لا الأكشن. */
    if (action === 'getState' || action === 'getStatePage' ||
        action === 'login' || action === 'logout') return null;
    const user = currentUser();
    if (!user) {
      if (action === 'setupPasswords' && !appUsers().length &&
          !store.settings.openPasswordHash) return null;
      if (action === 'saveSettings' && !appUsers().length &&
          !store.settings.openPasswordHash) {
        const keys = Object.keys(data.settings || {});
        if (keys.length && keys.every(k => ['networkUiEnabled', 'uiLang'].includes(k)))
          return null;
      }
      /* 26.1.4: فحص الاستحقاق قبل الدخول يرد «مؤجلة» فقط؛
       * لا تنزيل ولا فرض يدوي قبل دخول المدير. */
      if (action === 'runScheduledBackup') return null; /* الدالة تفرض المدير عند الفرض وتؤجل بأمان */
      return 'لازم تسجل دخول الأول';
    }
    if (user.role === 'admin') return null;
    if (action === 'retryPersist') return null;
    const exists = actionRecordExists(action, data);
    const op = exists ? 'edit' : 'create';
    if (action === 'saveSettings') {
      const keys = Object.keys(data.settings || {});
      const personal = ['uiZoom', 'uiFont', 'uiLang', 'uiMode', 'uiModeNoticeSeen', 'networkUiEnabled'];
      if (keys.length && keys.every(k => personal.includes(k))) return null;
      const err = permissionErrorLocal(user, 'settings', 'edit');
      if (err) return err;
      if (data.settings && data.settings.backupSchedule) {
        const before = store.settings.backupSchedule || {};
        if (JSON.stringify(data.settings.backupSchedule) !== JSON.stringify(before))
          return 'العملية دي للمدير الرئيسي بس';
      }
      if (data.settings && data.settings.backupSetupState != null &&
          String(data.settings.backupSetupState) !==
            String(store.settings.backupSetupState || ''))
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
        const tx = readTable('transactions').find(x => x.id === data.entityId);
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
        const meta = readTable('attachments').find(x => x.id === data.id);
        if (!meta) return null; /* الدالة نفسها ترجع «مش موجود» بلا تسريب */
        entityType = meta.entityType;
        entityId = meta.entityId;
        data.entityType = entityType;
      }
      let entityKind = data.entityKind;
      if (entityType === 'party') {
        const party = readTable('parties').find(x => x.id === entityId);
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
        const party = readTable('parties').find(x => x.id === data.id);
        if (party) section = partySectionOf(party.kind);
      }
      return permissionErrorLocal(user, section,
        action === 'archiveItem' ? 'edit' : 'delete');
    }
    /* فلوس صاحب الشركة قسم مستقل: لا تكفي صلاحية السندات العامة. */
    const txKind = (data.tx && data.tx.kind) || null;
    const existingTx = (action === 'saveVoucher' || action === 'saveTransfer') &&
        data.tx && data.tx.id
      ? readTable('transactions').find(x => x.id === data.tx.id)
      : action === 'cancelVoucher'
        ? readTable('transactions').find(x => x.id === data.id) : null;
    if ((txKind === 'owner_in' || txKind === 'owner_out' ||
         (existingTx && (existingTx.kind === 'owner_in' ||
           existingTx.kind === 'owner_out'))) &&
        ['saveVoucher', 'saveTransfer', 'cancelVoucher'].includes(action)) {
      return permissionErrorLocal(user, 'owner',
        action === 'cancelVoucher' ? 'delete' : op);
    }
    if (action === 'saveParty' && data.item && data.item.id) {
      const existingParty = readTable('parties').find(x => x.id === data.item.id);
      if (existingParty && existingParty.kind !== data.item.kind) {
        return permissionErrorLocal(user, partySectionOf(existingParty.kind), 'edit') ||
          permissionErrorLocal(user, partySectionOf(data.item.kind), 'edit');
      }
    }
    if (action === 'saveBilling' && data.item &&
        ['approved', 'paid'].includes(data.item.status)) {
      const existingBilling = data.item.id
        ? readTable('billings').find(x => x.id === data.item.id) : null;
      if (!existingBilling || existingBilling.status !== data.item.status) {
        const err = permissionErrorLocal(user, 'billings', 'approve');
        if (err) return err;
      }
    }
    if (action === 'billingApprovalStatus') {
      const existingBilling = data.id
        ? readTable('billings').find(x => x.id === data.id) : null;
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
        'changePasswords', 'chooseBackupFolder', 'retryPersist'];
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
  var suppressAudit = false;
  function audit(action, entityType, entityId, label, details, extra) {
    if (suppressAudit || typeof Logic === 'undefined') return null;
    store.auditLog = store.auditLog || [];
    var entry = Logic.makeAuditEntry({
      id: uid(), actor: actorName(), action: action,
      entityType: entityType, entityId: entityId, label: label, details: details,
      ...(extra || {})
    });
    store.auditLog.push(entry);
    if (store.auditLog.length > Logic.AUDIT_LOG_LIMIT) {
      /* تقليم آمن معلن (26.0.6) زي نسخة الويندوز: حد 20,000،
       * حذف الأقدم حتى ~19,000، وحدث تقليم باقٍ بالعدد والمدى
       * الزمني فقط بلا تفاصيل من المحذوف. */
      var excess = store.auditLog.length - Logic.AUDIT_LOG_KEEP;
      var doomed = store.auditLog.slice(0, excess);
      store.auditLog = store.auditLog.slice(excess);
      store.auditLog.push(Logic.makeAuditEntry({
        id: uid(), actor: 'البرنامج', action: 'audit_prune',
        entityType: 'auditLog', entityId: null,
        label: 'تقليم سجل التدقيق عند حد ' +
          Logic.AUDIT_LOG_LIMIT.toLocaleString('en-US') + ' سجل',
        details: 'اتحذف أقدم ' + doomed.length + ' سجل عشان السجل ما يكبرش ' +
          'بلا حد؛ الباقي الأحدث محفوظ، وحدث التقليم ده نفسه باقي في السجل',
        prunedCount: doomed.length, auditLimit: Logic.AUDIT_LOG_LIMIT,
        prunedFrom: doomed.length ? String(doomed[0].at || '') : '',
        prunedTo: doomed.length ? String(doomed[doomed.length - 1].at || '') : ''
      }));
      entry._prunedAuditLog = true;
    }
    return entry;
  }
  function periodError(date, what) {
    if (typeof Logic === 'undefined') return null;
    return Logic.periodCloseError(
      { settings: { closedThrough: store.settings.closedThrough || '' } }, date, what);
  }
  function auditSave(table, entityType, item, label) {
    var existing = item && item.id
      ? store[table].find(function (x) { return x.id === item.id; }) : null;
    saveItem(table, item);
    audit(existing ? 'update' : 'create', entityType, item.id,
      label || item.name || item.number || item.id, '');
    return item;
  }

  function readTable(table) { load(); return store[table] || []; }
  function deleteItemRow(table, id) {
    store[table] = (store[table] || []).filter(function (x) { return x.id !== id; });
  }

  /* ============================================================
   * v26.0.4: حماية دخول وباسوردات وحدود إدخال (نفس db.js)
   * - قفل دخول مؤقت متصاعد محفوظ في settings.loginGuard على
   *   الجهاز بس؛ ما بيتصدرش في النسخة الاحتياطية (getStateInternal
   *   بيبني settings بقائمة بيضاء) ولا بيترجع من نسخة مستوردة.
   * - باسوردات جديدة حدها الأدنى 6 ومنع تطابق الفتح والمسح،
   *   والقديم القصير يفضل شغال للدخول وفك النسخ القديمة.
   * ============================================================ */
  function passwordMinLength() {
    return (typeof Logic !== 'undefined' &&
      Number(Logic.PASSWORD_MIN_LENGTH)) || 6;
  }
  function passwordPolicyErrorLocal(password, label) {
    if (typeof Logic !== 'undefined' &&
        typeof Logic.passwordPolicyError === 'function') {
      var e = Logic.passwordPolicyError(String(password || ''), label);
      if (!e) return null;
      return typeof e === 'string' ? e : (e.error || e.message || String(e));
    }
    if (String(password || '').length < passwordMinLength())
      return label + ' لازم يكون ' + passwordMinLength() +
        ' حروف أو أرقام على الأقل';
    return null;
  }
  function normalizeGuardError(e) {
    if (!e) return null;
    if (typeof e === 'string') return e;
    if (Array.isArray(e)) return e.map(normalizeGuardError).filter(Boolean).join('؛ ') || null;
    return e.error || e.message || null;
  }
  function inputLimitsError(data, existing) {
    if (typeof Logic !== 'undefined' &&
        typeof Logic.validateInputLimits === 'function') {
      try { return normalizeGuardError(Logic.validateInputLimits(data,
          { existing: existing || null })); }
      catch (e) { /* fallback محلي تحت */ }
    }
    var moneyKey = /amount|balance|contractValue|gross|net|paid|planned|price|total|debit|credit|dailyWage|cover|commission|retention|openingBalance/i;
    var found = null;
    (function walk(v, key, depth) {
      if (found || depth > 8 || v == null) return;
      if (typeof v === 'string') {
        if (v.length > 10000)
          found = 'النص في «' + (key || 'البيان') + '» طويل قوي — اختصره وحاول تاني';
        return;
      }
      if (typeof v === 'number') {
        if (moneyKey.test(String(key || '')) && Math.abs(v) > 1e12)
          found = 'المبلغ في «' + key + '» كبير قوي وبرا الحد المنطقي — راجع الرقم والأصفار';
        return;
      }
      if (Array.isArray(v)) { v.forEach(function (x) { walk(x, key, depth + 1); }); return; }
      if (typeof v === 'object')
        Object.keys(v).forEach(function (k) { walk(v[k], k, depth + 1); });
    })(data, '', 0);
    return found;
  }
  function farDateWarnings(data) {
    if (typeof Logic !== 'undefined' &&
        typeof Logic.collectDateRangeWarnings === 'function') {
      try {
        var today = typeof Logic.localDate === 'function'
          ? Logic.localDate() : new Date().toISOString().slice(0, 10);
        var w = Logic.collectDateRangeWarnings(data, today);
        if (Array.isArray(w))
          return w.map(function (x) {
            return typeof x === 'string' ? x : (x.message || x.error || String(x));
          }).filter(Boolean);
        return w ? [String(w)] : [];
      } catch (e) { /* fallback محلي تحت */ }
    }
    var out = [];
    var thisYear = new Date().getFullYear();
    (function walk(v, key, depth) {
      if (depth > 8 || v == null) return;
      if (typeof v === 'string') {
        if (/date/i.test(String(key || '')) && /^\d{4}-\d{2}-\d{2}/.test(v)) {
          var y = Number(v.slice(0, 4));
          if (y < thisYear - 10 || y > thisYear + 10)
            out.push('التاريخ ' + v.slice(0, 10) + ' بعيد قوي عن النهاردة');
        }
        return;
      }
      if (Array.isArray(v)) { v.forEach(function (x) { walk(x, key, depth + 1); }); return; }
      if (typeof v === 'object')
        Object.keys(v).forEach(function (k) { walk(v[k], k, depth + 1); });
    })(data, '', 0);
    return out;
  }
  /* نفس قائمة db.js: أكشنز الحفظ التفاعلية بس، لا استيراد نسخة
   * كاملة ولا seed ولا دخول. سجل موجود قيمه القديمة زي ما هي
   * ما تمنعش تعديل تاني، وتاريخه القديم اللي ما اتغيرش ما
   * يطلبش تأكيد كل مرة. */
  var LIMIT_GUARD_ACTIONS = ['saveVoucher', 'saveTransfer',
    'cancelVoucher', 'deleteMovement', 'updateRetentionRelease',
    'savePurchaseOrder', 'saveAccount', 'saveParty', 'saveProject',
    'saveBilling', 'billingApprovalStatus', 'saveBoqItem',
    'deleteBoqItem', 'saveChangeOrder',
    'deleteChangeOrder', 'releaseRetention', 'saveMaterial',
    'saveStockMove', 'savePurchaseRequest', 'purchaseRequestStatus',
    'saveQuotation', 'selectQuotation', 'createPurchaseOrder',
    'cancelPurchaseOrder', 'saveGoodsReceipt', 'saveCheck',
    'checkStatus', 'saveAdvance', 'saveBudget', 'deleteBudget',
    'saveGuarantee', 'saveRecurring', 'saveLabor', 'saveCashCount',
    'archiveItem', 'deleteItem', 'postCheck', 'postLabor',
    'postRecurring', 'saveOpeningEntry', 'deleteOpeningEntry',
    'saveChartAccount', 'deleteChartAccount', 'saveManualEntry',
    'deleteManualEntry', 'importParties', 'importBudgets',
    'importChartAccounts'];
  var ACTION_TABLE_LOCAL = {
    saveVoucher: 'transactions', saveTransfer: 'transactions',
    cancelVoucher: 'transactions', saveAccount: 'accounts',
    saveParty: 'parties', saveProject: 'projects',
    saveBilling: 'billings', billingApprovalStatus: 'billings',
    saveBoqItem: 'boqItems',
    deleteBoqItem: 'boqItems', saveChangeOrder: 'changeOrders',
    deleteChangeOrder: 'changeOrders', saveMaterial: 'materials',
    saveStockMove: 'stockMoves', savePurchaseRequest: 'purchaseRequests',
    purchaseRequestStatus: 'purchaseRequests', saveQuotation: 'quotations',
    selectQuotation: 'quotations', createPurchaseOrder: 'purchaseOrders',
    cancelPurchaseOrder: 'purchaseOrders',
    savePurchaseOrder: 'purchaseOrders',
    saveGoodsReceipt: 'goodsReceipts', saveCheck: 'checks',
    checkStatus: 'checks', postCheck: 'checks', saveAdvance: 'advances',
    saveBudget: 'budgets', deleteBudget: 'budgets',
    saveGuarantee: 'guarantees', saveRecurring: 'recurring',
    postRecurring: 'recurring', saveLabor: 'labor', postLabor: 'labor',
    saveCashCount: 'cashCounts', saveOpeningEntry: 'openingEntries',
    deleteOpeningEntry: 'openingEntries',
    saveChartAccount: 'chartAccounts',
    deleteChartAccount: 'chartAccounts',
    saveManualEntry: 'manualEntries',
    deleteManualEntry: 'manualEntries',
    updateRetentionRelease: 'retentionReleases'
  };
  function existingRecordForActionLocal(action, data) {
    var table = ACTION_TABLE_LOCAL[action];
    if ((action === 'archiveItem' || action === 'deleteItem') && data.table)
      table = data.table;
    if (!table || !Array.isArray(store[table])) return null;
    var item = data.item || data.tx || {};
    var id = item.id || data.id;
    if (id) {
      var found = store[table].find(function (x) { return x && x.id === id; });
      if (found) return found;
    }
    if ((action === 'saveChartAccount' && item.code) ||
        (action === 'deleteChartAccount' && data.code)) {
      var code = String(item.code || data.code).trim();
      return store.chartAccounts.find(function (x) {
        return String(x.code) === code; }) || null;
    }
    return null;
  }
  function stripUnchangedDatesLocal(value, existing) {
    if (!value || typeof value !== 'object' || !existing ||
        typeof existing !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(function (el, i) {
        if (!el || typeof el !== 'object') return;
        var match = Array.isArray(existing)
          ? (el.id ? existing.find(function (x) { return x && x.id === el.id; })
              : existing[i])
          : null;
        stripUnchangedDatesLocal(el, match);
      });
      return;
    }
    Object.keys(value).forEach(function (key) {
      var v = value[key];
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) &&
          existing[key] === v) { delete value[key]; return; }
      if (v && typeof v === 'object')
        stripUnchangedDatesLocal(v, existing[key]);
    });
  }
  function guardSaveInput(action, data) {
    data = data || {};
    if (LIMIT_GUARD_ACTIONS.indexOf(action) < 0) return null;
    var cleaned = cloneJson(data);
    Object.keys(cleaned).forEach(function (key) {
      if (key === 'dataBase64' || key === 'json' ||
          key === 'clientSubmissionId' || key === 'confirmDuplicate' ||
          /password/i.test(key))
        delete cleaned[key];
    });
    if (cleaned.item && typeof cleaned.item === 'object') {
      delete cleaned.item.dataBase64;
      delete cleaned.item.confirmFarDates;
      delete cleaned.item.confirmDuplicate;
    }
    if (cleaned.tx && typeof cleaned.tx === 'object') {
      delete cleaned.tx.confirmFarDates;
      delete cleaned.tx.confirmDuplicate;
    }
    var existing = existingRecordForActionLocal(action, data);
    var limitTarget = cleaned.item || cleaned.tx || cleaned;
    var topLevel = Object.assign({}, cleaned);
    delete topLevel.item; delete topLevel.tx;
    var err = inputLimitsError(limitTarget, existing) ||
      inputLimitsError(topLevel, null);
    if (err) return { ok: false, error: err };
    if (data.confirmFarDates === true ||
        (data.tx && data.tx.confirmFarDates === true)) return null;
    if (existing) stripUnchangedDatesLocal(limitTarget, existing);
    var warnings = farDateWarnings(cleaned);
    if (!warnings.length) return null;
    return { ok: false, requiresConfirmation: true,
      confirmationType: 'farDates', warnings: warnings,
      error: 'تنبيه تاريخ بعيد: ' + warnings.join('؛ ') +
        ' — لو التاريخ مقصود أكّد الحفظ' };
  }
  function loginGuardEntry(userId) {
    if (!store.settings.loginGuard ||
        typeof store.settings.loginGuard !== 'object')
      store.settings.loginGuard = {};
    var e = store.settings.loginGuard[userId];
    if (!e || typeof e !== 'object')
      e = store.settings.loginGuard[userId] = { failures: 0, lockedUntil: 0 };
    return e;
  }
  function loginLockedResult(userId, label) {
    var e = loginGuardEntry(userId);
    var remain = Math.ceil(((Number(e.lockedUntil) || 0) - Date.now()) / 1000);
    if (remain <= 0) return null;
    return { ok: false, retryAfterSeconds: remain,
      error: 'محاولات غلط كتير على ' + (label || 'الحساب ده') +
        ' — استنى ' + remain +
        ' ثانية وجرّب تاني (القفل مؤقت ومش نهائي)' };
  }
  function loginFailureResult(wrongMsg, delay) {
    return delay > 0
      ? { ok: false, retryAfterSeconds: delay,
          error: wrongMsg + ' — محاولات غلط كتير، استنى ' + delay +
            ' ثانية وجرّب تاني (القفل مؤقت ومش نهائي)' }
      : { ok: false, error: wrongMsg };
  }
  function recordLoginFailure(userId, label) {
    var e = loginGuardEntry(userId);
    e.failures = (Number(e.failures) || 0) + 1;
    e.lastFailureAt = new Date().toISOString();
    var delay = 0;
    if (typeof Logic !== 'undefined' &&
        typeof Logic.loginLockDelaySeconds === 'function') {
      try { delay = Number(Logic.loginLockDelaySeconds(e.failures)) || 0; }
      catch (err) { delay = 0; }
    } else if (e.failures >= 5) {
      delay = Math.min(900, 30 * Math.pow(2, e.failures - 5));
    }
    if (delay > 0) e.lockedUntil = Date.now() + delay * 1000;
    var guardKeys = Object.keys(store.settings.loginGuard);
    if (guardKeys.length > 200) {
      guardKeys.sort(function (a, b) {
        return String((store.settings.loginGuard[a] || {}).lastFailureAt || '')
          .localeCompare(
            String((store.settings.loginGuard[b] || {}).lastFailureAt || ''));
      });
      guardKeys.slice(0, guardKeys.length - 200).forEach(function (k) {
        delete store.settings.loginGuard[k];
      });
    }
    audit(delay > 0 ? 'login_locked' : 'login_failed', 'settings',
      String(userId).indexOf('user:') === 0 ? String(userId).slice(5) : null,
      (delay > 0 ? 'قفل مؤقت بعد محاولات دخول غلط: '
        : 'محاولة دخول غلط: ') + label,
      'محاولة رقم ' + e.failures +
      (delay > 0 ? ' — قفل مؤقت ' + delay + ' ثانية' : ''));
    persist();
    return delay;
  }
  function clearLoginGuard(userId) {
    if (store.settings.loginGuard) delete store.settings.loginGuard[userId];
  }
  /* تحقق باسورد محمي بنفس القفل لسياقات غير الدخول (فترة/مسح/
   * تغيير باسورد) — نفس db.js. يرجع رسالة خطأ أو null لو سليم. */
  function guardedPasswordError(key, label, password, storedHash, wrongMsg) {
    var locked = loginLockedResult(key, label);
    if (locked) return Promise.resolve(locked.error);
    if (!storedHash) return Promise.resolve(null);
    return verifyPassword(password || '', storedHash).then(function (ok) {
      if (ok) { clearLoginGuard(key); persist(); return null; }
      var delay = recordLoginFailure(key, label);
      return delay > 0
        ? (wrongMsg || 'الباسورد غلط') +
          ' — محاولات غلط كتير، استنى ' + delay +
          ' ثانية وجرّب تاني (القفل مؤقت ومش نهائي)'
        : (wrongMsg || 'الباسورد غلط');
    });
  }
  /* إصلاح أساس مدفوع المستخلص: paid القديم اللي مش متغطي بسندات
   * يتحول لbaseline ثابت بدل ما يضيع، واللي متغطي بسندات يفضل
   * baseline صفر عشان ما يتحسبش مرتين. */
  function repairPaidBaselinesInState(state) {
    var warnings = [];
    if (!state || !Array.isArray(state.billings)) return warnings;
    if (typeof Logic !== 'undefined' &&
        typeof Logic.repairBillingPaidBaselines === 'function') {
      try {
        var w = Logic.repairBillingPaidBaselines(state);
        if (Array.isArray(w)) warnings = w.map(String);
      } catch (e) { /* fallback محلي تحت لو المنطق المشترك وقع */ }
    }
    if (!warnings.length) {
      (state.billings || []).forEach(function (b) {
        if (!b || typeof b !== 'object') return;
        var paid = Number(b.paid);
        if (!Number.isFinite(paid) || paid <= 0) return;
        var current = billingPaidTotal(state, b);
        if (paid > current + 0.005) {
          var base = moneyOf(billingBaselineOf(b) + (paid - current));
          b.legacyPaidBaseline = base;
          b.paidBaseline = base;
          warnings.push('اتصحح مدفوع المستخلص «' + (b.number || b.id || '') +
            '»: المدفوع القديم ' + paid +
            ' بقى أساس ثابت (baseline) عشان ما يضيعش');
        }
      });
    }
    (state.billings || []).forEach(function (b) {
      if (!b || typeof b !== 'object') return;
      b.paidBaseline = billingBaselineOf(b);
      b.legacyPaidBaseline = b.paidBaseline;
      b.paid = billingPaidTotal(state, b);
    });
    return warnings;
  }
  function repairPaidBaselinesOnce() {
    if (!store || !store.settings ||
        store.settings.paidBaselineRepairV2604) return [];
    var warnings = repairPaidBaselinesInState({
      settings: store.settings, billings: store.billings,
      transactions: store.transactions, advances: store.advances });
    store.settings.paidBaselineRepairV2604 = true;
    if (warnings.length)
      audit('update', 'data', null,
        'تصحيح مدفوع مستخلصات قديمة (26.0.4)', warnings.join('؛ '));
    persist();
    return warnings;
  }
  function syncBillingPaidFields(ids) {
    var seen = {};
    (ids || []).forEach(function (id) {
      if (!id || seen[id]) return;
      seen[id] = true;
      var b = (store.billings || []).find(function (x) { return x.id === id; });
      if (!b) return;
      b.paidBaseline = billingBaselineOf(b);
      b.legacyPaidBaseline = b.paidBaseline;
      b.paid = billingPaidTotal(getStateInternal(), b);
    });
  }
  function monthEndBeforeLocal(closedThrough, months) {
    var p = String(closedThrough).split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1 - months + 1, 0));
    return d.toISOString().slice(0, 10);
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
function closedThroughValue() { return (store.settings && store.settings.closedThrough) || ''; }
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
/* ترحيل v25 -> v26 على حالة كاملة (قاعدة/متصفح/نسخة مستوردة).
 * لا ينشئ سندات ولا يخصم نقدية رجعيًا: القديم legacy/cashPosted=false،
 * وتسويته القديمة تتحول لصف expense/legacy بنفس المبلغ والتاريخ. */
function migrateStateV26(state) {
  if (!state || typeof state !== 'object')
    return { changed: false, state, warnings: [] };
  let changed = false;
  /* v26.0.4: إصلاح paid قبل حلقة المستخلصات، عشان المدفوع القديم
   * اللي baseline بتاعه صفر ومفيش سندات تغطيه ما يتصفرش. */
  const repairWarnings = repairPaidBaselinesInState(state);
  if (repairWarnings.length) changed = true;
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
  return { changed, state, warnings: repairWarnings };
}
function attachmentEntityExists(state, att) {
  const table = att && ATTACHMENT_ENTITY_TABLE[att.entityType];
  return !!(table && byIdLocal(state[table], att.entityId));
}
function sanitizeSettingsForUser(settings, user) {
  const s = Object.assign({}, settings || {});
  s.autoBackupEncrypted = Logic.backupScheduleOf(s.backupSchedule || {}).encrypt && !!sessionBackupPassword;
  /* م6: boolean حالة التشفير فقط للمحدود، بلا أي تفاصيل جدولة */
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
  s.lastIntegrityCheck = s.lastIntegrityCheck
    ? Logic.integrityStatusForUser(s.lastIntegrityCheck, false) : null;
  return s;
}
function filterStateForCurrentUser(rawState) {
  const user = currentUser();
  const raw = cloneJson(rawState);
  raw.settings = sanitizeSettingsForUser(raw.settings, user);
  if (user && user.role === 'admin') return raw;
  if (!user) {
    for (const key of TABLES) raw[key] = [];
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
    if (!item.id) item.id = uid();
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
    if (!s.id) s.id = uid();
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
function cleanupAttachmentsFor(entityType, entityId) {
  const before = (store.attachments || []).length;
  store.attachments = (store.attachments || []).filter(a =>
    !(a.entityType === entityType && a.entityId === entityId));
  return before - store.attachments.length;
}
function flushPendingAttachmentFiles() { /* المتصفح: الحذف من store نفسه */ }
function sanitizeImportedAttachments(state) {
  const warnings = [];
  if (!Array.isArray(state.attachments)) { state.attachments = []; return warnings; }
  const seen = new Set();
  const cleaned = [];
  for (const raw of state.attachments) {
    if (!raw || typeof raw !== 'object') { warnings.push('مرفق تالف اتشال من النسخة'); continue; }
    const att = Object.assign({}, raw);
    if (!attachmentEntityExists(state, att)) {
      warnings.push('مرفق يتيم «' + (att.name || att.id || '') + '» اتستبعد عشان سجله مش موجود في النسخة');
      continue;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(String(att.id || '')) ||
        String(att.id).includes('..') || seen.has(att.id)) {
      att.originalId = att.id || null;
      att.id = uid();
      warnings.push('رقم مرفق غير آمن أو مكرر اتبدل برقم جديد قبل الاسترجاع');
    }
    seen.add(att.id);
    att.mime = String(att.mime || '').toLowerCase();
    const ext = Logic.ATTACHMENT_MIMES && Logic.ATTACHMENT_MIMES[att.mime];
    if (att.dataBase64) {
      const b64 = String(att.dataBase64).replace(/\s/g, '');
      const validB64 = /^[A-Za-z0-9+/]+={0,2}$/.test(b64) && b64.length % 4 === 0;
      const padding = validB64 ? (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0) : 0;
      const size = validB64 ? Math.floor(b64.length * 3 / 4) - padding : 0;
      if (!ext || !validB64 || !size || size > (Logic.ATTACHMENT_MAX_BYTES_BROWSER ||
          Logic.ATTACHMENT_MAX_BYTES)) {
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
    const check = readTable('checks').find(x => x.id === ref.id);
    if (check) {
      check.status = check.direction === 'in' ? 'under_collection' : 'pending';
      check.postedTxId = null; check.postedAt = null;
      check.statusHistory = (check.statusHistory || [])
        .concat([{ status: check.status, date: today, note: 'إلغاء سند الترحيل' }]);
      saveItem('checks', check);
    }
  } else if (ref.type === 'labor') {
    const item = readTable('labor').find(x => x.id === ref.id);
    if (item) {
      item.status = 'pending'; item.postedTxId = null; item.postedAt = null;
      saveItem('labor', item);
    }
  } else if (ref.type === 'recurring') {
    const item = readTable('recurring').find(x => x.id === ref.id);
    if (item) {
      item.postedPeriods = (item.postedPeriods || [])
        .filter(p => p !== ref.periodKey);
      if (item.postedTxId === tx.id) { item.postedTxId = null; item.postedAt = null; }
      saveItem('recurring', item);
    }
  } else if (ref.type === 'retentionRelease') {
    db.prepare('DELETE FROM retention_releases WHERE id = ?').run(ref.id);
  } else if (ref.type === 'advance' || ref.type === 'advanceSettlement' ||
             ref.type === 'advance_cash_return') {
    const adv = readTable('advances').find(x => x.id === ref.id);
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

  function saveItem(table, item) {
    if (!item.id) item.id = uid();
    var arr = store[table];
    var i = arr.findIndex(function (x) { return x.id === item.id; });
    if (i >= 0) arr[i] = item; else arr.push(item);
    return item;
  }

  function nextVoucherNo(kind) {
    var prefix = kind === 'receipt' ? 'قبض' : kind === 'payment' ? 'صرف'
      : kind === 'owner_in' ? 'صاحب-داخل' : kind === 'owner_out' ? 'صاحب-خارج' : 'تحويل';
    var max = store.transactions.filter(function (t) { return t.kind === kind; })
      .reduce(function (m, t) {
        var n = parseInt(String(t.voucherNo || '').split('-').pop(), 10);
        return Number.isFinite(n) ? Math.max(m, n) : m;
      }, 0);
    return prefix + '-' + String(max + 1).padStart(4, '0');
  }

  /* حفظ سند + توليد قيده المحاسبي (v13: إقفال فترة + عملات) */
  function saveVoucher(rawTx, opts) {
    opts = opts || {};
    var tx = cloneJson(rawTx || {});
    var existing = tx.id
      ? store.transactions.find(function (x) { return x.id === tx.id; }) : null;
    if (existing && existing.cancelled)
      return { ok: false, error: 'السند ده ملغي وقيده العكسي متسجل — ما ينفعش يتعدل. اعمل سند جديد لو محتاج تصحيح' };
    if (tx.cancelled && !opts.fromCancel)
      return { ok: false, error: 'إلغاء السند بيتم من زر الإلغاء عشان يتسجل سببه وقيده العكسي' };
    if (!opts.internalSource) {
      if (tx.sourceRef && !(existing && existing.sourceRef &&
          JSON.stringify(tx.sourceRef) === JSON.stringify(existing.sourceRef)))
        return { ok: false, error: 'السند ده مربوط بمصدر ترحيل — ما ينفعش يتسجل أو يتعدل يدويًا. عدّل مصدره نفسه عشان الأرقام تفضل مترابطة' };
      if (existing && existing.sourceRef)
        return { ok: false, error: 'ده سند ترحيل من مصدره — ما يتعدلش مباشرة عشان حالة مصدره ما تختلفش عنه. عدّل المصدر، أو إلغِ السند وهتتزامن حالة المصدر' };
      delete tx.sourceRef;
    } else if (existing && existing.sourceRef) tx.sourceRef = existing.sourceRef;
    if (existing && tx.kind !== existing.kind)
      return { ok: false, error: 'نوع السند ما يتغيرش بعد تسجيله — إلغِ السند واعمل سند جديد بالنوع الصح' };
    if (existing) {
      tx.kind = existing.kind;
      tx.voucherNo = existing.voucherNo;
      delete tx.cancelledAt; delete tx.cancelReason; delete tx.cancelledBy;
    }
    var err = validateVoucherRefs(tx, getStateInternal(), existing, opts);
    if (err) return { ok: false, error: err };
    if (!opts.internalSource && tx.confirmOverdraft !== true) {
      var warnings = Logic.overdraftWarnings(getStateInternal(), tx, existing);
      if (warnings.length)
        return { ok: false, requiresConfirmation: true, warnings: warnings,
          error: 'تنبيه: السند ده هيخلي ' + warnings.map(function (w) {
            return '«' + w.accountName + '» رصيده ' + Logic.fmt(w.after) + ' ' + w.currency;
          }).join(' و') + ' بالسالب. لو ده سحب على المكشوف مقصود، أكّد الحفظ' };
    }
    delete tx.confirmOverdraft;
    delete tx.confirmFarDates;
    var perr = periodError(tx.date, existing ? 'تعديل سند' : 'تسجيل سند') ||
      (existing ? periodError(existing.date, 'تعديل سند') : null);
    if (perr) return { ok: false, error: perr };
    if (!tx.id) tx.id = uid();
    if (!tx.voucherNo || store.transactions.some(function (x) {
        return x.id !== tx.id && x.voucherNo === tx.voucherNo; }))
      tx.voucherNo = nextVoucherNo(tx.kind);
    tx.cancelled = false;
    var beforeTx = existing ? cloneJson(existing) : null;
    var beforeJournal = existing ? cloneJson(store.journal.filter(function (e) { return e.txId === tx.id && e.type !== 'reversal'; })) : [];
    var entry = Logic.buildJournal(getStateInternal(), tx);
    if (!Logic.journalBalanced(entry))
      return { ok: false, error: 'القيد المحاسبي غير متوازن — ما اتحفظش حاجة' };
    entry.txId = tx.id;
    entry.id = uid();
    saveItem('transactions', tx);
    syncBillingPaidFields(
      ((existing && existing.allocations) || []).concat(tx.allocations || [])
        .map(function (a) { return a && a.billingId; }));
    store.journal = store.journal.filter(function (e) {
      return !(e.txId === tx.id && e.type !== 'reversal');
    });
    store.journal.push(entry);
    if (!opts.skipAudit) {
      var changeSummary = existing
        ? Logic.voucherChangeSummary(getStateInternal(), beforeTx, tx) : '';
      audit(existing ? 'update' : 'create', 'transaction', tx.id,
        'سند ' + (tx.voucherNo || '') + ' — ' +
          Logic.fmt(Logic.txEgpTotal(getStateInternal(), tx)) + ' جنيه',
        (tx.description || '') + ' بتاريخ ' + tx.date +
          (changeSummary ? ' — التعديل: ' + changeSummary : ''),
        existing ? { changeSummary: changeSummary, before: beforeTx,
          after: cloneJson(tx), beforeJournal: beforeJournal,
          afterJournal: [cloneJson(entry)] } : null);
    }
    persist();
    return { ok: true, state: getState() };
  }

  /* إلغاء بقيد عكسي مدقق (v13) — نفس db.js */
  function cancelVoucher(id, opts) {
    opts = opts || {};
    var tx = store.transactions.find(function (t) { return t.id === id; });
    if (!tx) return { ok: false, error: 'العملية غير موجودة' };
    if (tx.cancelled) return { ok: false, error: 'السند ده ملغي أصلًا' };
    if (typeof Logic.postedTxCancelError === 'function') {
      var srcErr = Logic.postedTxCancelError(getStateInternal(), tx);
      if (srcErr) return { ok: false, error: srcErr };
    }
    var today = Logic.localDate();
    var perr = periodError(tx.date, 'إلغاء سند') || periodError(today, 'إلغاء سند');
    if (perr) return { ok: false, error: perr };
    var reason = String(opts.reason || '').trim();
    var original = store.journal.find(function (e) {
      return e.txId === tx.id && e.type !== 'reversal';
    });
    if (!original) {
      original = Logic.buildJournal(getStateInternal(), tx);
      original.id = uid();
      original.txId = tx.id;
      store.journal.push(original);
    }
    var reversal = Logic.buildReversalEntry(original, {
      date: today, reason: reason, actor: actorName(), txId: tx.id
    });
    if (!reversal || !Logic.journalBalanced(reversal))
      return { ok: false, error: 'القيد العكسي غير متوازن — ما اتلغاش حاجة' };
    reversal.id = uid();
    store.journal.push(reversal);
    tx.cancelled = true;
    tx.cancelledAt = today;
    tx.cancelReason = reason;
    tx.cancelledBy = actorName();
    saveItem('transactions', tx);
    syncSourceAfterCancel(tx);
    syncBillingPaidFields((tx.allocations || [])
      .map(function (a) { return a && a.billingId; }));
    audit('cancel', 'transaction', tx.id,
      'سند ' + (tx.voucherNo || '') + ' — ' +
        Logic.fmt(Logic.txEgpTotal(getStateInternal(), tx)) + ' جنيه',
      reason ? 'سبب الإلغاء: ' + reason : 'إلغاء من غير سبب مكتوب');
    persist();
    return { ok: true, state: getState() };
  }

  /* ---------- المرحلة 1 (v11): أرشفة وحذف مقيد وترحيل فعلي (نفس db.js) ---------- */
  function archiveItem(table, id, archived) {
    if (typeof Logic === 'undefined' || !Logic.ARCHIVE_TABLES.includes(table))
      return { ok: false, error: 'النوع ده ما بيتأرشفش' };
    var item = store[table].find(function (x) { return x.id === id; });
    if (!item) return { ok: false, error: 'السجل مش موجود' };
    if (table === 'billings') {
      var archPerr = periodError(item.date, archived ? 'أرشفة مستخلص' : 'فك أرشفة مستخلص');
      if (archPerr) return { ok: false, error: archPerr };
      if (archived && item.status !== 'rejected') {
        var archState = getStateInternal();
        var archRem = Logic.billingRemaining(archState, item);
        var archRet = Logic.retentionRemainingForBilling(archState, item);
        if (archRem > 0.005 || archRet > 0.005)
          return { ok: false, error: 'المستخلص ده لسه مفتوح: متبقي ' +
            Logic.fmt(archRem) + ' جنيه واحتجاز باقي ' + Logic.fmt(archRet) +
            ' جنيه — الأرشفة دلوقتي هتخفيه من الشاشات وهو لسه فلوس حقيقية. سوّيه الأول أو سيبه ظاهر' };
      }
    }
    Logic.setArchived(item, !!archived, Logic.localDate());
    audit(archived ? 'archive' : 'restore',
      table === 'parties' ? 'party' : table === 'projects' ? 'project'
        : table === 'materials' ? 'material' : 'billing',
      id, item.name || item.number || id, '');
    persist();
    return { ok: true, state: getState() };
  }
  function deleteItem(table, id) {
    if (typeof Logic === 'undefined' || !Logic.ARCHIVE_TABLES.includes(table))
      return { ok: false, error: 'الحذف الفعلي مش متاح للنوع ده — الأرشفة هي الطريق' };
    var item = store[table].find(function (x) { return x.id === id; });
    if (!item) return { ok: false, error: 'السجل مش موجود' };
    var refs = Logic.movementRefs(getStateInternal(), table, id);
    if (refs.has) return { ok: false, error: 'ما ينفعش يتحذف نهائيًا عشان ' +
      refs.reasons.join(' و') + ' — أرشفه بدل الحذف وهيتخفى من الشاشات' };
    if (table === 'billings') {
      var perr = periodError(item.date, 'حذف مستخلص');
      if (perr) return { ok: false, error: perr };
    }
    store[table] = store[table].filter(function (x) { return x.id !== id; });
    var entityType = table === 'parties' ? 'party'
      : table === 'projects' ? 'project' : table === 'billings' ? 'billing' : null;
    if (entityType) cleanupAttachmentsFor(entityType, id);
    audit('delete',
      table === 'parties' ? 'party' : table === 'projects' ? 'project'
        : table === 'materials' ? 'material' : 'billing',
      id, item.name || item.number || id, 'حذف نهائي (بلا حركات مرتبطة)');
    persist();
    return { ok: true, state: getState() };
  }
  function postSource(build, applySource, meta) {
    var built = build(getStateInternal());
    if (built.error) return { ok: false, error: built.error };
    var tx = built.tx;
    tx.id = uid();
    tx.voucherNo = Logic.nextVoucherNo(getStateInternal(), tx.kind);
    var r = saveVoucher(tx, { skipAudit: true, internalSource: true });
    if (r.ok === false) return r;
    applySource(tx, built);
    audit('post', (meta && meta.entityType) || 'transaction',
      (meta && meta.entityId) || tx.id,
      ((meta && meta.label) || 'ترحيل') + ' — سند ' + tx.voucherNo,
      Logic.fmt(Logic.txEgpTotal(getStateInternal(), tx)) + ' جنيه بتاريخ ' + tx.date);
    persist();
    return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
  }
  function postCheck(data) {
    var check = store.checks.find(function (c) { return c.id === data.id; });
    if (!check) return { ok: false, error: 'الشيك مش موجود' };
    if (check.status !== 'cleared') {
      var checkErr = validateCheckItem(check, getStateInternal(), check);
      if (checkErr) return { ok: false, error: checkErr };
    }
    return postSource(
      function (state) {
        var built = Logic.buildCheckPosting(state, check, data);
        if (!built.error && check.billingId && built.tx &&
            built.tx.allocations && built.tx.allocations[0])
          built.tx.allocations[0].billingId = check.billingId;
        return built;
      },
      function (tx) {
        check.status = 'cleared';
        check.accountId = tx.lines[0].accountId;
        check.postedTxId = tx.id;
        check.postedAt = tx.date;
        check.statusHistory = (check.statusHistory || []).concat([{ status: 'cleared', date: tx.date }]);
        saveItem('checks', check);
      }, { entityType: 'check', entityId: check.id,
        label: 'ترحيل شيك ' + (check.checkNo || '') });
  }
  function postLabor(data) {
    var item = store.labor.find(function (x) { return x.id === data.id; });
    if (!item) return { ok: false, error: 'اليومية مش موجودة' };
    return postSource(
      function (state) { return Logic.buildLaborPosting(state, item, data); },
      function (tx) {
        item.status = 'paid';
        item.postedTxId = tx.id;
        item.postedAt = tx.date;
        saveItem('labor', item);
      }, { entityType: 'labor', entityId: item.id,
        label: 'ترحيل يومية عمال ' + (item.date || '') });
  }
  function postRecurring(data) {
    var item = store.recurring.find(function (x) { return x.id === data.id; });
    if (!item) return { ok: false, error: 'المصروف المتكرر مش موجود' };
    return postSource(
      function (state) { return Logic.buildRecurringPosting(state, item, data); },
      function (tx, built) {
        item.postedPeriods = Array.from(new Set((item.postedPeriods || []).concat([built.periodKey])));
        item.postedTxId = tx.id;
        item.postedAt = tx.date;
        saveItem('recurring', item);
      }, { entityType: 'recurring', entityId: item.id,
        label: 'ترحيل مصروف متكرر ' + (item.name || '') });
  }

  /* ---------- المرحلة 2 (v12): مقايسة وأوامر تغيير واحتجاز (نفس db.js) ---------- */
  function syncProjectValue(projectId) {
    if (!projectId || typeof Logic === 'undefined') return;
    var project = store.projects.find(function (x) { return x.id === projectId; });
    if (!project) return;
    if (Logic.hasBoq(getStateInternal(), projectId)) {
      if (project.manualContractValue == null)
        project.manualContractValue = Number(project.contractValue || 0);
      project.contractValue = Logic.boqTotal(getStateInternal(), projectId);
    } else if (project.manualContractValue != null) {
      project.contractValue = Number(project.manualContractValue || 0);
    }
  }
  function saveBoqItem(rawItem) {
    var item = Object.assign({}, rawItem || {});
    var existing = store.boqItems.find(function (x) { return x.id === item.id; });
    var refErr = refError(getStateInternal(), 'projects', item.projectId,
      'مشروع بند المقايسة', { required: true,
        existingId: existing && existing.projectId === item.projectId ? item.projectId : null });
    if (refErr) return { ok: false, error: refErr };
    var retroErr = retroactiveProjectError(getStateInternal(), item.projectId,
      'بند المقايسة وقيمة التعاقد') ||
      (existing && existing.projectId !== item.projectId
        ? retroactiveProjectError(getStateInternal(), existing.projectId,
            'نقل بند المقايسة من مشروعه') : null);
    if (retroErr) return { ok: false, error: retroErr };
    var err = Logic.validateBoqItem(getStateInternal(), item, existing);
    if (err) return { ok: false, error: err };
    item.quantity = Logic.qtyRound(item.quantity);
    item.unitPrice = Logic.money(item.unitPrice);
    item.description = String(item.description).trim();
    saveItem('boqItems', item);
    syncProjectValue(item.projectId);
    if (existing && existing.projectId !== item.projectId)
      syncProjectValue(existing.projectId);
    audit(existing ? 'update' : 'create', 'boqItem', item.id,
      'بند مقايسة: ' + item.description, '');
    persist();
    return { ok: true, state: getState() };
  }
  function deleteBoqItem(id) {
    var item = store.boqItems.find(function (x) { return x.id === id; });
    var retroErr = item ? retroactiveProjectError(getStateInternal(), item.projectId,
      'حذف بند المقايسة وقيمة التعاقد') : null;
    if (retroErr) return { ok: false, error: retroErr };
    var err = Logic.boqItemDeleteError(getStateInternal(), item);
    if (err) return { ok: false, error: err };
    store.boqItems = store.boqItems.filter(function (x) { return x.id !== id; });
    syncProjectValue(item.projectId);
    audit('delete', 'boqItem', id, 'بند مقايسة: ' + (item.description || ''), '');
    persist();
    return { ok: true, state: getState() };
  }
  function deleteBudget(id) {
    var item = store.budgets.find(function (x) { return x.id === id; });
    var retroErr = item ? retroactiveProjectError(getStateInternal(), item.projectId,
      'حذف بند الخطة') : null;
    if (retroErr) return { ok: false, error: retroErr };
    var err = Logic.budgetDeleteError(getStateInternal(), id);
    if (err) return { ok: false, error: err };
    store.budgets = store.budgets.filter(function (x) { return x.id !== id; });
    audit('delete', 'budget', id,
      'بند خطة: ' + (item.category || '') + ' — ' + Logic.fmt(item.planned) + ' جنيه', '');
    persist();
    return { ok: true, state: getState() };
  }
  function saveChangeOrder(rawItem) {
    var item = Object.assign({}, rawItem || {});
    item.status = item.status || 'draft';
    var existingCo = store.changeOrders.find(function (x) { return x.id === item.id; });
    var refErr = refError(getStateInternal(), 'projects', item.projectId,
      'مشروع أمر التغيير', { required: true,
        existingId: existingCo && existingCo.projectId === item.projectId ? item.projectId : null });
    if (refErr) return { ok: false, error: refErr };
    var coPerr = periodError(item.date, existingCo ? 'تعديل أمر تغيير' : 'تسجيل أمر تغيير') ||
      (existingCo ? periodError(existingCo.date, 'تعديل أمر تغيير') : null) ||
      retroactiveProjectError(getStateInternal(), item.projectId, 'أمر التغيير وقيمة التعاقد');
    if (coPerr) return { ok: false, error: coPerr };
    var err = Logic.validateChangeOrder(getStateInternal(), item);
    if (err) return { ok: false, error: err };
    if (!item.number) {
      var max = store.changeOrders.reduce(function (m, c) {
        var n = parseInt(String(c.number || '').split('-').pop(), 10);
        return Number.isFinite(n) ? Math.max(m, n) : m;
      }, 0);
      item.number = 'أمر تغيير-' + String(max + 1).padStart(3, '0');
    }
    item.total = Logic.changeOrderTotal(item);
    var coExisting = store.changeOrders.find(function (x) { return x.id === item.id; });
    saveItem('changeOrders', item);
    syncProjectValue(item.projectId);
    if (coExisting && coExisting.projectId !== item.projectId)
      syncProjectValue(coExisting.projectId);
    audit(coExisting ? 'update' : 'create', 'changeOrder', item.id,
      (item.number || 'أمر تغيير') + ' — ' + Logic.fmt(item.total) + ' جنيه',
      'الحالة: ' + item.status + (item.approvedBy ? ' — اعتماد: ' + item.approvedBy : ''));
    persist();
    return { ok: true, state: getState() };
  }
  function deleteChangeOrder(id) {
    var item = store.changeOrders.find(function (x) { return x.id === id; });
    if (!item) return { ok: false, error: 'أمر التغيير مش موجود' };
    if (item.status === 'approved')
      return { ok: false, error: 'أمر التغيير المعتمد ما يتحذفش — غيّر حالته لمرفوض لو الاعتماد اتلغى، والسجل يفضل موجود' };
    var coDelPerr = periodError(item.date, 'حذف أمر تغيير') ||
      retroactiveProjectError(getStateInternal(), item.projectId, 'حذف أمر التغيير');
    if (coDelPerr) return { ok: false, error: coDelPerr };
    store.changeOrders = store.changeOrders.filter(function (x) { return x.id !== id; });
    syncProjectValue(item.projectId);
    audit('delete', 'changeOrder', id, item.number || 'أمر تغيير', '');
    persist();
    return { ok: true, state: getState() };
  }
  function releaseRetention(data) {
    data = data || {};
    var perr = periodError(data.date, 'تسجيل استرداد احتجاز');
    if (perr) return { ok: false, error: perr };
    var stateNow = getStateInternal();
    var refErr = refError(stateNow, 'parties', data.partyId, 'جهة استرداد الاحتجاز', { required: true }) ||
      refError(stateNow, 'projects', data.projectId, 'مشروع استرداد الاحتجاز', { required: true }) ||
      refError(stateNow, 'accounts', data.accountId, 'حساب استرداد الاحتجاز',
        { required: true, activeAccount: true }) ||
      (data.billingId ? refError(stateNow, 'billings', data.billingId,
        'مستخلص استرداد الاحتجاز') : null);
    if (refErr) return { ok: false, error: refErr };
    var built = Logic.buildRetentionRelease(getStateInternal(),
      Object.assign({}, data, { id: uid() }));
    if (built.error) return { ok: false, error: built.error };
    var tx = built.tx;
    tx.id = uid();
    tx.voucherNo = Logic.nextVoucherNo(getStateInternal(), tx.kind);
    built.release.txId = tx.id;
    built.release.voucherNo = tx.voucherNo;
    saveItem('retentionReleases', built.release);
    var r = saveVoucher(tx, { skipAudit: true, internalSource: true });
    if (r.ok === false) {
      store.retentionReleases = store.retentionReleases
        .filter(function (x) { return x.id !== built.release.id; });
      return r;
    }
    audit('create', 'retentionRelease', built.release.id,
      'استرداد احتجاز — ' + Logic.fmt(built.release.amount) +
        ' جنيه — سند ' + tx.voucherNo, 'بتاريخ ' + tx.date);
    persist();
    return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
  }

  /* ---------- المرحلة 4 (v14): مخازن ومشتريات (نفس db.js) ---------- */
  function saveMaterial(item) {
    item = item || {};
    const existing = store.materials.find(x => x.id === item.id);
    Logic.mergeProtectedFields(existing, item);
    const err = Logic.validateMaterial(getStateInternal(), item, existing);
    if (err) return { ok: false, error: err };
    item.name = String(item.name).trim();
    item.unit = String(item.unit).trim();
    item.minQty = Number(item.minQty) > 0 ? Logic.qtyRound(item.minQty) : 0;
    if (!item.id) item.id = uid();
    if (existing && existing.code) item.code = existing.code;
    else if (!item.code) item.code = Logic.nextMaterialCode(getStateInternal());
    saveItem('materials', item);
    audit(existing ? 'update' : 'create', 'material', item.id,
      item.code + ' — ' + item.name + ' (' + item.unit + ')', '');
    persist();
    return { ok: true, state: getState(), id: item.id };
  }
  /* حركة مخزن: وارد بمورد ينشئ مستحق المورد معها في نفس الـtransaction */
  function saveStockMove(data) {
    data = data || {};
    const state = getStateInternal();
    const existing = data.id ? store.stockMoves.find(x => x.id === data.id) : null;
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
    const raw = Object.assign({}, existing || {}, data);
    const stockPerr = periodError(raw.date, existing ? 'تعديل حركة مخزن' : 'تسجيل حركة مخزن') ||
      (existing ? periodError(existing.date, 'تعديل حركة مخزن') : null);
    if (stockPerr) return { ok: false, error: stockPerr };
    const stockRefErr = refError(state, 'materials', raw.materialId, 'صنف حركة المخزن',
        { required: true, existingId: existing && existing.materialId === raw.materialId ? raw.materialId : null }) ||
      (raw.supplierId ? refError(state, 'parties', raw.supplierId, 'مورد حركة المخزن',
        { existingId: existing && existing.supplierId === raw.supplierId ? raw.supplierId : null }) : null) ||
      (raw.projectId ? refError(state, 'projects', raw.projectId, 'مشروع حركة المخزن',
        { existingId: existing && existing.projectId === raw.projectId ? raw.projectId : null }) : null) ||
      (raw.toLocationId && raw.toLocationId !== 'main'
        ? refError(state, 'projects', raw.toLocationId, 'مخزن وجهة حركة المخزن',
          { existingId: existing && existing.toLocationId === raw.toLocationId ? raw.toLocationId : null }) : null) ||
      (raw.kind === 'supplier_return' && raw.billingId
        ? refError(state, 'billings', raw.billingId, 'فاتورة مرتجع المورد',
          { existingId: existing && existing.billingId === raw.billingId ? raw.billingId : null }) : null);
    if (stockRefErr) return { ok: false, error: stockRefErr };
    if (!raw.id) raw.id = uid();
    if (existing) {
      raw.number = existing.number;
      raw.billingId = existing.billingId || raw.billingId || null;
      raw.receiptId = existing.receiptId || null;
      raw.orderId = existing.orderId || null;
    }
    if (raw.kind === 'in' && raw.supplierId && !raw.billingId)
      raw.billingId = uid();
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
    saveItem('stockMoves', mv);
    if (prepared.billing) {
      prepared.billing.number = mv.number;
      const oldBilling = existing && existing.billingId
        ? store.billings.find(x => x.id === existing.billingId) : null;
      prepared.billing.legacyPaidBaseline = oldBilling ? billingBaselineOf(oldBilling) : 0;
      prepared.billing.paidBaseline = prepared.billing.legacyPaidBaseline;
      prepared.billing.paid = billingPaidTotal(getStateInternal(), prepared.billing);
      saveItem('billings', prepared.billing);
    } else if (existing && existing.billingId) {
      cleanupAttachmentsFor('billing', existing.billingId);
      store.billings = store.billings.filter(x => x.id !== existing.billingId);
    }
    const mat = Logic.byId(getStateInternal().materials, mv.materialId);
    audit(existing ? 'update' : 'create', 'stockMove', mv.id,
      (Logic.STOCK_KIND[mv.kind] || mv.kind) + ' ' + mv.number + ' — ' +
      ((mat && mat.name) || '') + ' ' + mv.qty + ' ' + ((mat && mat.unit) || '') +
      ' — ' + Logic.fmt(mv.amount) + ' جنيه',
      Logic.locationLabel(getStateInternal(), mv.locationId) + ' بتاريخ ' + mv.date);
    persist();
    return { ok: true, state: getState(), id: mv.id, number: mv.number };
  }
  function savePurchaseRequest(item) {
    item = item || {};
    const existing = store.purchaseRequests.find(x => x.id === item.id);
    if (existing) {
      const editErr = Logic.purchaseRequestEditError(getStateInternal(), existing, item);
      if (editErr) return { ok: false, error: editErr };
    }
    const prPerr = periodError(item.date, existing ? 'تعديل طلب شراء' : 'تسجيل طلب شراء') ||
      (existing ? periodError(existing.date, 'تعديل طلب شراء') : null);
    if (prPerr) return { ok: false, error: prPerr };
    const prepared = Logic.validatePurchaseRequest(getStateInternal(), item);
    if (prepared.error) return { ok: false, error: prepared.error };
    const doc = prepared.item;
    doc.status = existing ? existing.status : 'draft';
    if (!doc.id) doc.id = uid();
    if (!doc.number) doc.number = Logic.nextDocNo(getStateInternal(), 'purchaseRequests', 'طلب شراء');
    saveItem('purchaseRequests', doc);
    audit(existing ? 'update' : 'create', 'purchaseRequest', doc.id,
      doc.number + ' — ' + (Logic.PR_STATUS[doc.status] || doc.status),
      doc.lines.map(l => l.description + ' ' + l.qty + ' ' + (l.unit || '')).join('، '));
    persist();
    return { ok: true, state: getState(), id: doc.id, number: doc.number };
  }
  function purchaseRequestStatus(data) {
    data = data || {};
    const req = store.purchaseRequests.find(x => x.id === data.id);
    if (!req) return { ok: false, error: 'طلب الشراء مش موجود' };
    if (!['approved', 'rejected', 'draft'].includes(data.status))
      return { ok: false, error: 'حالة طلب الشراء مش معروفة' };
    if (data.status === 'rejected' &&
        store.purchaseOrders.some(o => o.requestId === req.id && o.status !== 'cancelled'))
      return { ok: false, error: 'في أمر توريد معمول من الطلب ده — ما ينفعش يترفض بعد ما اتورّد منه' };
    if (data.status === 'draft' && req.status === 'approved' &&
        store.quotations.some(q => q.requestId === req.id))
      return { ok: false, error: 'طلب الشراء ده عليه عروض أسعار — ما ينفعش يرجع مسودة وتتغير بنوده. اعمل طلب جديد بالتعديل' };
    req.status = data.status;
    req.decidedBy = String(data.decidedBy || '').trim();
    req.decidedAt = Logic.localDate();
    saveItem('purchaseRequests', req);
    audit('update', 'purchaseRequest', req.id,
      req.number + ' — بقى ' + (Logic.PR_STATUS[req.status] || req.status),
      req.decidedBy ? 'قرار: ' + req.decidedBy : '');
    persist();
    return { ok: true, state: getState() };
  }
  function saveQuotation(item) {
    item = item || {};
    const existing = store.quotations.find(x => x.id === item.id);
    if (existing && store.purchaseOrders
        .some(o => o.quotationId === existing.id && o.status !== 'cancelled'))
      return { ok: false, error: 'العرض ده اتعمل منه أمر توريد أصلًا — ما ينفعش تعدّل أسعاره' };
    const qPerr = periodError(item.date, existing ? 'تعديل عرض سعر' : 'تسجيل عرض سعر') ||
      (existing ? periodError(existing.date, 'تعديل عرض سعر') : null);
    if (qPerr) return { ok: false, error: qPerr };
    const prepared = Logic.validateQuotation(getStateInternal(), item);
    if (prepared.error) return { ok: false, error: prepared.error };
    const doc = prepared.item;
    if (!doc.id) doc.id = uid();
    if (!doc.number) doc.number = Logic.nextDocNo(getStateInternal(), 'quotations', 'عرض سعر');
    saveItem('quotations', doc);
    const sup = Logic.byId(getStateInternal().parties, doc.supplierId);
    audit(existing ? 'update' : 'create', 'quotation', doc.id,
      doc.number + ' — ' + ((sup && sup.name) || '') + ' — ' +
      Logic.fmt(doc.total) + ' جنيه', '');
    persist();
    return { ok: true, state: getState(), id: doc.id, number: doc.number };
  }
  /* اختيار عرض: المعتمد واحد بس لكل طلب، والباقي يفضل مسجل للمقارنة */
  function selectQuotation(data) {
    data = data || {};
    const quote = store.quotations.find(x => x.id === data.id);
    if (!quote) return { ok: false, error: 'عرض السعر مش موجود' };
    const req = store.purchaseRequests.find(x => x.id === quote.requestId);
    if (!req || req.status !== 'approved')
      return { ok: false, error: 'طلب الشراء المرتبط بالعرض مش معتمد — اعتمده الأول' };
    if (store.purchaseOrders.some(o =>
        o.requestId === req.id && o.status !== 'cancelled' && o.quotationId !== quote.id))
      return { ok: false, error: 'في أمر توريد معمول من عرض تاني لنفس الطلب — ما ينفعش تغيّر العرض المعتمد بعد التوريد' };
        for (const q of store.quotations) {
        if (q.requestId !== req.id) continue;
        q.status = q.id === quote.id ? 'selected' : 'received';
        saveItem('quotations', q);
      }
    const sup = Logic.byId(getStateInternal().parties, quote.supplierId);
    audit('update', 'quotation', quote.id,
      'اعتماد عرض ' + (quote.number || '') + ' — ' + ((sup && sup.name) || '') +
      ' — ' + Logic.fmt(Logic.quotationTotal(quote)) + ' جنيه',
      'لطلب ' + (req.number || ''));
    persist();
    return { ok: true, state: getState() };
  }
  function createPurchaseOrder(data) {
    data = data || {};
    const poPerr = periodError(data.date, 'إنشاء أمر توريد');
    if (poPerr) return { ok: false, error: poPerr };
    const prepared = Logic.buildPurchaseOrder(getStateInternal(),
      Object.assign({}, data, { id: uid() }));
    if (prepared.error) return { ok: false, error: prepared.error };
    const doc = prepared.item;
    doc.number = Logic.nextDocNo(getStateInternal(), 'purchaseOrders', 'أمر توريد');
    saveItem('purchaseOrders', doc);
    const sup = Logic.byId(getStateInternal().parties, doc.supplierId);
    audit('create', 'purchaseOrder', doc.id,
      doc.number + ' — ' + ((sup && sup.name) || '') + ' — ' +
      Logic.fmt(doc.total) + ' جنيه',
      doc.expectedDate ? 'توريد متوقع ' + doc.expectedDate : '');
    persist();
    return { ok: true, state: getState(), id: doc.id, number: doc.number };
  }
  function cancelPurchaseOrder(data) {
    data = data || {};
    const order = store.purchaseOrders.find(x => x.id === data.id);
    if (!order) return { ok: false, error: 'أمر التوريد مش موجود' };
    if (store.goodsReceipts.some(g => g.orderId === order.id))
      return { ok: false, error: 'أمر التوريد ده استلم منه مواد أصلًا — ما ينفعش يتلغي، والاستلام والمستحق مسجلين' };
    order.status = 'cancelled';
    saveItem('purchaseOrders', order);
    audit('cancel', 'purchaseOrder', order.id,
      'إلغاء ' + (order.number || 'أمر توريد'), '');
    persist();
    return { ok: true, state: getState() };
  }
  /* إذن استلام: وارد مخزن + مستحق مورد في نفس الـtransaction */
  function saveGoodsReceipt(data) {
    data = data || {};
    const existing = data.id
      ? store.goodsReceipts.find(x => x.id === data.id) : null;
    if (data.id && !existing) return { ok: false, error: 'إذن الاستلام مش موجود' };
    const state = getStateInternal();
    if (existing) {
      const guard = Logic.movementDeleteError(state, 'goodsReceipt', existing.id);
      if (guard) return { ok: false, error: guard.replace('احذف', 'عدّل') };
    }
    const grPerr = periodError(data.date, existing ? 'تعديل إذن استلام' : 'تسجيل إذن استلام') ||
      (existing ? periodError(existing.date, 'تعديل إذن استلام') : null);
    if (grPerr) return { ok: false, error: grPerr };
    const grOrder = data.orderId ? byIdLocal(state.purchaseOrders, data.orderId) : null;
    if (!data.supplierId && grOrder) data = Object.assign({}, data, { supplierId: grOrder.supplierId });
    if (!data.projectId && grOrder && grOrder.projectId)
      data = Object.assign({}, data, { projectId: grOrder.projectId });
    const grRefErr = refError(state, 'parties', data.supplierId || (existing && existing.supplierId), 'مورد إذن الاستلام',
        { required: true, existingId: existing && existing.supplierId === data.supplierId ? data.supplierId : null }) ||
      (data.projectId ? refError(state, 'projects', data.projectId, 'مشروع إذن الاستلام',
        { existingId: existing && existing.projectId === data.projectId ? data.projectId : null }) : null) ||
      (data.orderId ? refError(state, 'purchaseOrders', data.orderId, 'أمر توريد إذن الاستلام',
        { existingId: existing && existing.orderId === data.orderId ? data.orderId : null }) : null);
    if (grRefErr) return { ok: false, error: grRefErr };
    const receiptId = existing ? existing.id : uid();
    const billingId = existing ? existing.billingId : uid();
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
        (oldMoves[i] && oldMoves[i].id) || uid())
    }));
    if (prepared.error) return { ok: false, error: prepared.error };
    prepared.receipt.number = number;
    prepared.billing.number = number;
    const oldGrBilling = existing && existing.billingId
      ? store.billings.find(x => x.id === existing.billingId) : null;
    prepared.billing.legacyPaidBaseline = oldGrBilling ? billingBaselineOf(oldGrBilling) : 0;
    prepared.billing.paidBaseline = prepared.billing.legacyPaidBaseline;
    prepared.billing.paid = billingPaidTotal(getStateInternal(), prepared.billing);
    if (existing)
      store.stockMoves = store.stockMoves.filter(m => m.receiptId !== existing.id);
    saveItem('goodsReceipts', prepared.receipt);
    for (const mv of prepared.moves) saveItem('stockMoves', mv);
    saveItem('billings', prepared.billing);
    const sup = Logic.byId(getStateInternal().parties, prepared.receipt.supplierId);
    audit(existing ? 'update' : 'create', 'goodsReceipt', receiptId,
      number + ' — ' + ((sup && sup.name) || '') + ' — ' +
      Logic.fmt(prepared.receipt.total) + ' جنيه',
      Logic.locationLabel(getStateInternal(), prepared.receipt.locationId) +
      ' بتاريخ ' + prepared.receipt.date);
    persist();
    return { ok: true, state: getState(), id: receiptId, number };
  }


  /* ---------- v24: حذف/إلغاء موحد من «كل الحركات» (نفس db.js) ---------- */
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
    {
      if (type === 'advanceSettlement') {
        const item = readTable('advances').find(x => x.id === id);
        label = 'تسوية سلفة ' + (item.voucherNo || '');
        item.settlements = data.settlementId
          ? (item.settlements || []).filter(s => s.id !== data.settlementId)
          : [];
        syncAdvanceSettled(item);
        saveItem('advances', item);
      } else if (type === 'retentionRelease') {
        const rel = readTable('retentionReleases').find(x => x.id === id);
        label = 'استرداد احتجاز ' + (rel.voucherNo || '');
        const tx = rel.txId
          ? readTable('transactions').find(x => x.id === rel.txId) : null;
        if (tx && !tx.cancelled) {
          const r = cancelVoucher(tx.id,
            { reason: data.reason || 'إلغاء استرداد احتجاز من كل الحركات' });
          if (r.ok === false) return r;
        }
        deleteItemRow('retentionReleases', id);
      } else {
      const table = tableByType[type];
      const item = (state0[table] || []).find(x => x.id === id) || {};
      label = item.name || item.number || item.voucherNo || item.description ||
        item.purpose || item.checkNo || type;
      if (type === 'stockMove' && item.billingId) {
        cleanupAttachmentsFor('billing', item.billingId);
        deleteItemRow('billings', item.billingId);
      }
      if (type === 'goodsReceipt') {
        store.stockMoves = store.stockMoves.filter(x => x.receiptId !== id);
        if (item.billingId) {
          cleanupAttachmentsFor('billing', item.billingId);
          deleteItemRow('billings', item.billingId);
        }
      }
      if (attachmentTypeByType[type])
        cleanupAttachmentsFor(attachmentTypeByType[type], id);
      deleteItemRow(table, id);
      }
    }
    audit(type === 'advanceSettlement' ? 'cancel' : 'delete',
      entityByType[type] || (type === 'advanceSettlement' ? 'advance' : 'transaction'),
      id, label, data.reason ? 'سبب الحذف: ' + data.reason : 'حذف من كل الحركات');
    persist();
    return { ok: true, state: getState() };
  }
  function updateRetentionRelease(data) {
    data = data || {};
    var existing = store.retentionReleases
      .find(function (x) { return x.id === data.id; });
    if (!existing) return { ok: false, error: 'استرداد الاحتجاز مش موجود' };
    var tx = existing.txId
      ? store.transactions.find(function (x) { return x.id === existing.txId; }) : null;
    if (!tx || tx.cancelled)
      return { ok: false, error: 'سند الاسترداد ملغي أو مش موجود — سجّل استردادًا جديدًا بدل تعديل الملغي' };
    var perr = periodError(data.date, 'تعديل استرداد احتجاز') ||
      periodError(existing.date, 'تعديل استرداد احتجاز') ||
      periodError(tx.date, 'تعديل استرداد احتجاز');
    if (perr) return { ok: false, error: perr };
    var state = getStateInternal();
    var refErr = refError(state, 'parties', data.partyId, 'جهة استرداد الاحتجاز',
        { required: true, existingId: existing.partyId === data.partyId ? data.partyId : null }) ||
      refError(state, 'projects', data.projectId, 'مشروع استرداد الاحتجاز',
        { required: true, existingId: existing.projectId === data.projectId ? data.projectId : null }) ||
      refError(state, 'accounts', data.accountId, 'حساب استرداد الاحتجاز',
        { required: true, activeAccount: true,
          existingId: existing.accountId === data.accountId ? data.accountId : null });
    if (refErr) return { ok: false, error: refErr };
    var stateWithout = Object.assign({}, state, {
      retentionReleases: state.retentionReleases
        .filter(function (x) { return x.id !== existing.id; }),
      transactions: state.transactions.map(function (x) {
        return x.id === tx.id ? Object.assign({}, x, { cancelled: true }) : x;
      })
    });
    var built = Logic.buildRetentionRelease(stateWithout,
      Object.assign({}, data, { id: existing.id }));
    if (built.error) return { ok: false, error: built.error };
    built.tx.id = tx.id;
    built.tx.voucherNo = tx.voucherNo;
    built.release.txId = tx.id;
    built.release.voucherNo = tx.voucherNo;
    var r = saveVoucher(built.tx, { skipAudit: true, internalSource: true });
    if (r.ok === false) return r;
    saveItem('retentionReleases', built.release);
    audit('update', 'retentionRelease', existing.id,
      'استرداد احتجاز — ' + Logic.fmt(built.release.amount) +
      ' جنيه — سند ' + tx.voucherNo, 'بتاريخ ' + built.release.date);
    persist();
    return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
  }
  function savePurchaseOrder(data) {
    data = data || {};
    var existing = store.purchaseOrders
      .find(function (x) { return x.id === data.id; });
    if (!existing) return { ok: false, error: 'أمر التوريد مش موجود' };
    if (!Logic.isDateStr(String(data.date || '').slice(0, 10)))
      return { ok: false, error: 'اكتب تاريخ صحيح لأمر التوريد' };
    if (data.expectedDate &&
        !Logic.isDateStr(String(data.expectedDate).slice(0, 10)))
      return { ok: false, error: 'تاريخ التوريد المتوقع مش صحيح' };
    var poPerr = periodError(data.date, 'تعديل أمر توريد') ||
      periodError(existing.date, 'تعديل أمر توريد');
    if (poPerr) return { ok: false, error: poPerr };
    var item = Object.assign({}, existing, {
      date: String(data.date).slice(0, 10),
      expectedDate: data.expectedDate ? String(data.expectedDate).slice(0, 10) : null,
      note: String(data.note || '').trim()
    });
    saveItem('purchaseOrders', item);
    audit('update', 'purchaseOrder', item.id,
      (item.number || 'أمر توريد') + ' — ' + Logic.fmt(item.total) + ' جنيه',
      'تعديل تاريخ/ملحوظة من كل الحركات');
    persist();
    return { ok: true, state: getState(), id: item.id, number: item.number };
  }

  /* ---------- المرحلة 3 (v13): مرفقات وإقفال وقيود افتتاحية ---------- */
  function addAttachment(data) {
    data = data || {};
    if (!Logic.ATTACHMENT_ENTITY_TYPES.includes(data.entityType))
      return { ok: false, error: 'المرفق لازم يتربط بسجل معروف في البرنامج' };
    var table = ({ project:'projects', billing:'billings', transaction:'transactions',
      party:'parties', check:'checks', advance:'advances', guarantee:'guarantees',
      goodsReceipt:'goodsReceipts', purchaseOrder:'purchaseOrders' })[data.entityType];
    if (!store[table].some(function (x) { return x.id === data.entityId; }))
      return { ok: false, error: 'السجل اللي هترفق عليه الملف مش موجود' };
    var b64 = String(data.dataBase64 || '').replace(/\s/g, '');
    if (b64 && (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0))
      return { ok: false, error: 'بيانات الملف المرفق تالفة — ارفعه تاني' };
    var size = Math.floor(b64.length * 3 / 4);
    var meta = {
      id: uid(), entityType: data.entityType, entityId: data.entityId,
      name: String(data.name || '').trim(),
      mime: String(data.mime || '').toLowerCase(),
      size: Number(data.size) || size,
      createdAt: new Date().toISOString(), createdBy: actorName(),
      dataBase64: b64, storedName: null
    };
    meta.storedName = meta.id + '.' + (Logic.ATTACHMENT_MIMES[meta.mime] || 'bin');
    /* حد المتصفح أصغر لأن المرفق بيتحفظ في التخزين المحلي نفسه */
    var err = Logic.validateAttachmentMeta(meta, Logic.ATTACHMENT_MAX_BYTES_BROWSER);
    if (err) return { ok: false, error: err +
      (err.indexOf('أكبر من الحد') >= 0
        ? ' (حد نسخة المتصفح أصغر من نسخة الويندوز)' : '') };
    if (!b64) return { ok: false, error: 'الملف وصل فاضي — جرّب ترفعه تاني' };
    saveItem('attachments', meta);
    audit('attachment_add', 'attachment', meta.id, 'مرفق «' + meta.name + '»',
      'على ' + (Logic.AUDIT_ENTITY_LABELS[data.entityType] || data.entityType));
    persist();
    if (store.__persistFailed) {
      store.attachments = store.attachments.filter(function (x) { return x.id !== meta.id; });
      persist();
      return { ok: false, error: 'التخزين المحلي في المتصفح ممتلئ — المرفق ما اتحفظش. نزّل نسخة احتياطية وقلّل المرفقات، أو استخدم نسخة الويندوز للمرفقات الكبيرة' };
    }
    return { ok: true, state: getState(), attachmentId: meta.id };
  }
  function openAttachment(id) {
    var meta = (store.attachments || []).find(function (x) { return x.id === id; });
    if (!meta) return { ok: false, error: 'المرفق مش موجود' };
    if (!attachmentEntityExists(getStateInternal(), meta))
      return { ok: false, error: 'السجل الأصلي للمرفق ده محذوف — المرفق يتيم ومش هيتفتح' };
    if (!meta.dataBase64)
      return { ok: false, error: 'ملف المرفق نفسه مش موجود في التخزين المحلي (يمكن النسخة اللي اترجعت ما كانش فيها الملفات) — ارفعه تاني' };
    return { ok: true, name: meta.name, mime: meta.mime, dataBase64: meta.dataBase64 };
  }
  function deleteAttachment(id) {
    var meta = (store.attachments || []).find(function (x) { return x.id === id; });
    if (!meta) return { ok: false, error: 'المرفق مش موجود' };
    store.attachments = store.attachments.filter(function (x) { return x.id !== id; });
    audit('attachment_delete', 'attachment', id, 'مرفق «' + (meta.name || '') + '»', '');
    persist();
    return { ok: true, state: getState() };
  }
  function verifyOpenPasswordIfSet(password) {
    var stored = store.settings.openPasswordHash;
    if (!stored) return Promise.resolve(true);
    return verifyPassword(password || '', stored);
  }
  function periodPasswordError(password, wrongMsg) {
    return guardedPasswordError('period-open', 'باسورد الفتح (الفترة)',
      password, store.settings.openPasswordHash, wrongMsg);
  }
  function closePeriod(data) {
    data = data || {};
    if (!Logic.isDateStr(String(data.date || '')))
      return Promise.resolve({ ok: false, error: 'اختار تاريخ إقفال صحيح' });
    return periodPasswordError(data.password,
        'باسورد الفتح غلط — الفترة ما اتقفلتش').then(function (pwErr) {
      if (pwErr) return { ok: false, error: pwErr };
      var prev = store.settings.closedThrough || '';
      if (prev && data.date < prev)
        return { ok: false, error: 'الفترة مقفلة أصلًا لحد ' + prev +
          ' — الإقفال ما يرجعش لورا. افتح الفترة الأول بباسورد الفتح لو لازم' };
      store.settings.closedThrough = data.date;
      audit('period_close', 'period', null, 'إقفال الفترة لحد ' + data.date,
        prev ? 'كان مقفل لحد ' + prev : '');
      persist();
      return { ok: true, state: getState(), closedThrough: data.date,
        previousClosedThrough: prev };
    });
  }
  function openPeriod(data) {
    data = data || {};
    return periodPasswordError(data.password,
        'باسورد الفتح غلط — الفترة لسه مقفلة').then(function (pwErr) {
      if (pwErr) return { ok: false, error: pwErr };
      var prev = store.settings.closedThrough || '';
      if (!prev) return { ok: false, error: 'مفيش فترة مقفلة أصلًا' };
      var next = '';
      var mode = 'all';
      var detail = 'فتح كامل';
      var target = data.openThrough || data.newClosedThrough ||
        data.closedThrough || '';
      if (data.openFrom) {
        if (!Logic.isDateStr(String(data.openFrom)))
          return { ok: false, error: 'اختار تاريخ بداية فتح صحيح' };
        var d = new Date(String(data.openFrom) + 'T00:00:00Z');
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
        var months = Number(data.months);
        if (!Number.isInteger(months) || months < 1 || months > 120)
          return { ok: false, error: 'عدد الشهور المطلوب فتحها لازم يكون من 1 ل120' };
        next = monthEndBeforeLocal(prev, months);
        mode = 'months';
        detail = 'فتح آخر ' + months +
          (months === 1 ? ' شهر مقفل' : ' شهور مقفلة');
      }
      store.settings.closedThrough = next;
      audit('period_open', 'period', null,
        'فتح الفترة اللي كانت مقفلة لحد ' + prev,
        detail + (next ? ' — الإقفال بقى لحد ' + next
          : ' — مفيش إقفال دلوقتي'));
      persist();
      return { ok: true, state: getState(), closedThrough: next,
        previousClosedThrough: prev, mode: mode };
    });
  }
  function saveOpeningEntry(item) {
    item = item || {};
    var existing = item.id
      ? store.openingEntries.find(function (x) { return x.id === item.id; }) : null;
    var err = Logic.validateOpeningEntry(item, getStateInternal());
    if (err) return { ok: false, error: err };
    var perr = periodError(item.date, 'تسجيل قيد افتتاحي') ||
      (existing ? periodError(existing.date, 'تعديل قيد افتتاحي') : null);
    if (perr) return { ok: false, error: perr };
    if (!item.id) item.id = uid();
    if (!item.voucherNo) {
      var max = store.openingEntries.reduce(function (m, e) {
        var n = parseInt(String(e.voucherNo || '').split('-').pop(), 10);
        return Number.isFinite(n) ? Math.max(m, n) : m;
      }, 0);
      item.voucherNo = 'افتتاحي-' + String(max + 1).padStart(3, '0');
    }
    item.lines = item.lines.map(function (l) {
      return { code: String(l.code), debit: Logic.money(l.debit), credit: Logic.money(l.credit) };
    });
    saveItem('openingEntries', item);
    audit('opening_save', 'openingEntry', item.id,
      'قيد افتتاحي ' + item.voucherNo + ' بتاريخ ' + item.date, item.description || '');
    persist();
    return { ok: true, state: getState() };
  }
  function deleteOpeningEntry(id) {
    var item = store.openingEntries.find(function (x) { return x.id === id; });
    if (!item) return { ok: false, error: 'القيد الافتتاحي مش موجود' };
    var perr = periodError(item.date, 'حذف قيد افتتاحي');
    if (perr) return { ok: false, error: perr };
    store.openingEntries = store.openingEntries.filter(function (x) { return x.id !== id; });
    audit('opening_delete', 'openingEntry', id,
      'قيد افتتاحي ' + (item.voucherNo || '') + ' بتاريخ ' + item.date, '');
    persist();
    return { ok: true, state: getState() };
  }

  /* دليل حسابات قابل للتحرير + قيود يدوية (v23) */
  function saveChartAccount(item) {
    item = item || {};
    var existing = store.chartAccounts.find(function (x) { return x.id === item.id; }) ||
      store.chartAccounts.find(function (x) {
        return String(x.code) === String(item.code || '').trim(); }) ||
      (item.system ? { code: String(item.code).trim() } : null);
    var err = Logic.validateChartAccount(getStateInternal(), item, existing);
    if (err) return { ok: false, error: err };
    var storedChart = store.chartAccounts.find(function (x) {
      return String(x.code) === String(item.code || '').trim(); });
    if (closedThroughValue() && storedChart &&
        (storedChart.name !== String(item.name).trim() ||
         storedChart.type !== item.type ||
         (storedChart.active !== false) !== (item.active !== false)))
      return { ok: false, error: 'في فترة مقفلة لحد ' + closedThroughValue() +
        ' — حساب الدليل الموجود ما يتعدلش بأثر رجعي. افتح الفترة الأول' };
    var rec = { id: existing ? existing.id : (item.id || uid()),
      code: String(item.code).trim(), name: String(item.name).trim(),
      type: item.type, parentCode: String(item.parentCode || '').trim(),
      notes: String(item.notes || '').trim(), active: item.active !== false };
    saveItem('chartAccounts', rec);
    audit('chart_save', 'chartAccount', rec.id,
      'حساب دليل ' + rec.code + ' — ' + rec.name,
      (existing ? 'تعديل' : 'إضافة') + (rec.active ? '' : ' — معطّل'));
    persist();
    return { ok: true, state: getState() };
  }
  function deleteChartAccount(code) {
    if (closedThroughValue())
      return { ok: false, error: 'في فترة مقفلة لحد ' + closedThroughValue() +
        ' — حساب الدليل ما يتحذفش بأثر رجعي. افتح الفترة الأول' };
    var err = Logic.chartAccountDeleteError(getStateInternal(), code);
    if (err) return { ok: false, error: err };
    var item = store.chartAccounts.find(function (x) { return String(x.code) === String(code); });
    store.chartAccounts = store.chartAccounts.filter(function (x) {
      return String(x.code) !== String(code); });
    audit('chart_delete', 'chartAccount', item ? item.id : null,
      'حذف حساب دليل ' + code + (item ? ' — ' + item.name : ''), '');
    persist();
    return { ok: true, state: getState() };
  }
  function saveManualEntry(item) {
    item = item || {};
    var existing = item.id
      ? store.manualEntries.find(function (x) { return x.id === item.id; }) : null;
    var err = Logic.validateManualEntry(item, getStateInternal());
    if (err) return { ok: false, error: err };
    var perr = periodError(item.date, existing ? 'تعديل قيد يدوي' : 'تسجيل قيد يدوي') ||
      (existing ? periodError(existing.date, 'تعديل قيد يدوي') : null);
    if (perr) return { ok: false, error: perr };
    if (!item.id) item.id = uid();
    if (!item.voucherNo) {
      var max = store.manualEntries.reduce(function (m, e) {
        var n = parseInt(String(e.voucherNo || '').split('-').pop(), 10);
        return Number.isFinite(n) ? Math.max(m, n) : m;
      }, 0);
      item.voucherNo = 'يدوي-' + String(max + 1).padStart(3, '0');
    }
    item.description = String(item.description || '').trim();
    item.lines = item.lines.map(function (l) {
      return { code: String(l.code), debit: Logic.money(l.debit), credit: Logic.money(l.credit) };
    });
    saveItem('manualEntries', item);
    audit('manual_save', 'manualEntry', item.id,
      'قيد يدوي ' + item.voucherNo + ' بتاريخ ' + item.date, item.description || '');
    persist();
    return { ok: true, state: getState() };
  }
  function deleteManualEntry(id) {
    var item = store.manualEntries.find(function (x) { return x.id === id; });
    if (!item) return { ok: false, error: 'القيد اليدوي مش موجود' };
    var perr = periodError(item.date, 'حذف قيد يدوي');
    if (perr) return { ok: false, error: perr };
    store.manualEntries = store.manualEntries.filter(function (x) { return x.id !== id; });
    audit('manual_delete', 'manualEntry', id,
      'قيد يدوي ' + (item.voucherNo || '') + ' بتاريخ ' + item.date, '');
    persist();
    return { ok: true, state: getState() };
  }

  /* نسخة مشفرة بباسورد (v13): AES-256-GCM + PBKDF2-SHA256 —
   * نفس صيغة نسخة الويندوز بالظبط عبر WebCrypto */
  function bytesToB64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 0x8000)
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(out);
  }
  function b64ToBytes(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function deriveBackupKey(password, salt) {
    return crypto.subtle.importKey('raw',
      new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveKey'])
      .then(function (base) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: salt, iterations: Logic.ENCRYPTED_BACKUP.iterations, hash: 'SHA-256' },
          base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      });
  }
  function encryptBackupJson(plainJson, password, allowLegacyPassword) {
    /* باسورد تشفير جديد حده 6؛ نسخة الأمان الداخلية بباسورد مسح/
     * استيراد قديم قصير تفضل شغالة (allowLegacyPassword) عشان
     * المسح والاسترجاع ما يتعطلوش على باسوردات قبل 26.0.4. */
    var pwErr = allowLegacyPassword
      ? (!password || String(password).length < 4
          ? 'باسورد النسخة المشفرة قصير قوي' : null)
      : passwordPolicyErrorLocal(password, 'باسورد النسخة المشفرة');
    if (pwErr)
      return Promise.resolve({ ok: false,
        error: pwErr + ' — وخليه في مكان آمن، من غيره النسخة ما تتفتحش' });
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return deriveBackupKey(password, salt).then(function (key) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key,
        new TextEncoder().encode(plainJson));
    }).then(function (enc) {
      return { ok: true, json: JSON.stringify({
        app: 'construction-erp', encrypted: true, version: Logic.BACKUP_VERSION,
        kdf: Logic.ENCRYPTED_BACKUP.kdf, iterations: Logic.ENCRYPTED_BACKUP.iterations,
        cipher: Logic.ENCRYPTED_BACKUP.cipher,
        salt: bytesToB64(salt), iv: bytesToB64(iv),
        data: bytesToB64(new Uint8Array(enc)),
        exportedAt: new Date().toISOString()
      }, null, 2) };
    });
  }
  function decryptBackupJson(parsed, password) {
    var werr = Logic.validateEncryptedWrapper(parsed);
    if (werr) return Promise.resolve({ ok: false, error: werr });
    if (!password)
      return Promise.resolve({ ok: false, error: 'النسخة دي مشفرة بباسورد — اكتب باسوردها عشان تتفتح' });
    return deriveBackupKey(password, b64ToBytes(parsed.salt)).then(function (key) {
      return crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64ToBytes(parsed.iv) }, key, b64ToBytes(parsed.data));
    }).then(function (plain) {
      return { ok: true, json: new TextDecoder().decode(plain) };
    }).catch(function () {
      return { ok: false, error: 'باسورد النسخة المشفرة غلط (أو الملف تالف) — ما اترجعش أي بيانات' };
    });
  }
  /* نسخة مجدولة في المتصفح: ما يقدرش يكتب في مجلد، فبينزّل ملف
   * النسخة عند فتح البرنامج لو مستحقة. التنزيل نفسه تسليم نسخة
   * كاملة، فلا يحدث إلا للمدير؛ المستخدم المقيد لا يفرضه ولا
   * يستلم الملف، وتبقى مستحقة لحد ما المدير يفتح. */
  function runScheduledBackupIfDue(forceOrOpts) {
    var opts = forceOrOpts && typeof forceOrOpts === 'object' ? forceOrOpts : {};
    var force = !!(opts.force || forceOrOpts === true);
    var user = currentUser();
    if (force && (!user || user.role !== 'admin'))
      return { ok: false, due: true, deferred: true,
        deferredReason: 'waiting-admin-login',
        error: 'العملية دي للمدير الرئيسي بس', state: getState() };
    if (opts.password) {
      var schedPwErr = passwordPolicyErrorLocal(opts.password,
        'باسورد النسخة المشفرة');
      if (schedPwErr) return { ok: false, error: schedPwErr };
    }
    var settings = getStateInternal().settings;
    var sched = Logic.backupScheduleOf(settings);
    if (!force && sched.mode === 'off')
      return { ok: true, due: false, state: getState() };
    if (!force && !Logic.scheduledBackupDue(settings, Logic.localDate()))
      return { ok: true, due: false, state: getState() };
    var hasOpenPassword = !!store.settings.openPasswordHash;
    /* 26.1.5: بلا باسورد فتح أصلًا لا تتأجل المجدولة للأبد؛
     * تنزّل غير مشفرة مع تحذير ثابت يطلب تعيين باسورد. وبوجود
     * باسورد يبقى التشفير المفعّل منتظرًا دخول المدير. */
    var plainBecauseNoPassword = sched.encrypt && !hasOpenPassword &&
      !opts.password;
    var noPasswordWarning = 'النسخة المجدولة اتنزّلت غير مشفرة لأن باسورد فتح المدير مش متعيّن أصلًا — عيّن باسورد فتح من الإعدادات عشان النسخ الجاية تتشفر';
    if ((!user || user.role !== 'admin') && !plainBecauseNoPassword)
      return { ok: true, due: true, skipped: true, deferred: true,
        deferredReason: 'waiting-admin-login', state: getState() };
    if (sched.encrypt && hasOpenPassword && !opts.password &&
        !sessionBackupPassword) {
      var deferMsg = 'النسخة المجدولة مستحقة لكنها مؤجلة: التشفير مفعّل وباسورد فتح المدير مش متاح في الجلسة دي. سجّل دخولك بباسورد المدير أو عيّنه من الإعدادات، ومش هتتنزّل نسخة غير مشفرة بدلها';
      store.settings.lastScheduledBackupError = deferMsg;
      persist();
      return force
        ? { ok: false, due: true, deferred: true,
            deferredReason: 'waiting-encryption-password',
            error: deferMsg, state: getState() }
        : { ok: true, due: true, deferred: true,
            deferredReason: 'waiting-encryption-password',
            warning: deferMsg, state: getState() };
    }
    var finish = function (done) {
      if (!done || !done.ok) {
        store.settings.lastScheduledBackupError =
          'ما قدرتش أنزّل النسخة المجدولة — اعمل نسخة يدوي من الإعدادات';
        persist();
        return { ok: false, error: store.settings.lastScheduledBackupError };
      }
      store.settings.lastBackupAt = new Date().toISOString();
      store.settings.lastScheduledBackupAt = store.settings.lastBackupAt;
      store.settings.lastScheduledBackupPath = 'ملف متنزّل في مجلد التنزيلات';
      store.settings.lastScheduledBackupError = '';
      store.settings.lastExternalBackupAt = store.settings.lastBackupAt;
      store.settings.lastExternalBackupEncrypted = !!done.encrypted;
      store.settings.lastScheduledBackupEncrypted = !!done.encrypted;
      audit('backup', 'backup', null, 'نسخة احتياطية مجدولة (' + (Logic.backupScheduleOf(store.settings).mode === 'weekly' ? 'أسبوعية' : 'يومية') + ')',
        done.name + (done.encrypted ? ' — مشفرة بباسورد' : ' — ' + PLAIN_BACKUP_WARNING));
      persist();
      return { ok: true, due: true, backupName: done.name,
        encrypted: !!done.encrypted, plainBecauseNoPassword,
        warning: done.encrypted
          ? 'النسخة المجدولة مشفرة بباسورد فتح المدير الحالي'
          : (plainBecauseNoPassword ? noPasswordWarning
            : PLAIN_BACKUP_WARNING),
        state: getState() };
    };
    var result = safetyDownload('مجدولة', opts.password ||
      (sched.encrypt && sessionBackupPassword ? sessionBackupPassword : null));
    return result && typeof result.then === 'function'
      ? result.then(finish) : finish(result);
  }

  function wipeAll(wipePassword) {
    var stored = store.settings.wipePasswordHash;
    return guardedPasswordError('wipe', 'باسورد المسح', wipePassword,
        stored, 'باسورد المسح غلط، ما اتمسحش حاجة').then(function (pwErr) {
      if (pwErr) return { ok: false, error: pwErr };
      var safety = safetyDownload('قبل-المسح',
        stored && String(wipePassword || '').length >= 4 ? wipePassword : null);
      var finish = function (done) {
        if (!done || !done.ok)
          return { ok: false, error: 'ما قدرتش أنزّل نسخة أمان قبل المسح — ما اتمسحش حاجة' };
        var beforeWipe = snapshotStore();
        var beforeUser = currentUserId;
        TABLES.forEach(function (t) { store[t] = []; });
        store.journal = [];
        store.completedSubmissions = {};
        store.settings.closedThrough = '';
        store.settings.lastBackupAt = '';
        store.settings.lastScheduledBackupAt = '';
        store.settings.lastScheduledBackupPath = '';
        store.settings.lastScheduledBackupError = '';
        store.settings.lastScheduledBackupEncrypted = null;
        store.settings.lastExternalBackupAt = '';
        store.settings.lastExternalBackupEncrypted = false;
        store.settings.backupSetupState = 'pending';
        store.settings.uiModeNoticeSeen = true;
        store.settings.dataSchemaVersion = V26_SCHEMA_VERSION;
        store.settings.lastMigrationError = '';
        store.settings.appUsers = [];
        store.settings.loginGuard = {};
        sessionBackupPassword = '';
        store.settings.paidBaselineRepairV2604 = true;
        currentUserId = 'admin';
        audit('wipe', 'data', null, 'مسح كل البيانات',
          'نسخة أمان قبل المسح: ' + (done.name || '') +
          (done.encrypted ? ' (مشفرة بباسورد المسح)'
            : ' — ' + PLAIN_BACKUP_WARNING));
        persist();
        if (store.__persistFailed) {
          restoreStore(beforeWipe);
          currentUserId = beforeUser;
          return { ok: false, persistFailed: true, storageBlocked: true,
            error: 'الحفظ واقف فالمسح اتلغى وبياناتك زي ما هي — نزّل نسخة احتياطية وفضّي مساحة الأول',
            state: getState() };
        }
        return { ok: true, state: getState(), backupName: done.name,
          encrypted: !!done.encrypted, warning: done.warning || '' };
      };
      return safety && typeof safety.then === 'function'
        ? safety.then(finish) : finish(safety);
    });
  }

  function downloadBackupJson(json, reason, encrypted) {
    try {
      var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      var a = document.createElement('a');
      var d = new Date();
      var p = function (n) { return String(n).padStart(2, '0'); };
      a.href = URL.createObjectURL(blob);
      a.download = 'نسخة-أمان-' + (reason || 'يدوي') +
        (encrypted ? '-مشفرة' : '-غير-مشفرة') + '-' + d.getFullYear() +
        p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) +
        p(d.getMinutes()) + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
      return { ok: true, name: a.download, encrypted: !!encrypted,
        warning: encrypted ? 'النسخة مشفرة بباسورد فتح المدير الحالي — لو غيّرته احتفظ بالقديم لفتح النسخ القديمة' : PLAIN_BACKUP_WARNING };
    } catch (e) {
      return { ok: false, encrypted: !!encrypted,
        warning: encrypted ? 'النسخة مشفرة بباسورد فتح المدير الحالي — لو غيّرته احتفظ بالقديم لفتح النسخ القديمة' : PLAIN_BACKUP_WARNING };
    }
  }
  function autoSafetyPassword() {
    return Logic.backupScheduleOf(store.settings).encrypt &&
      sessionBackupPassword ? sessionBackupPassword : null;
  }
  function safetyDownload(reason, password) {
    var exported = exportBackup();
    var finish = function (done) {
      done.orphanedAttachments = exported.orphanedAttachments || 0;
      done.missingAttachments = exported.missingAttachments || 0;
      return done;
    };
    if (password && String(password).length >= 4) {
      return encryptBackupJson(exported.json, password, true).then(function (enc) {
        if (!enc.ok) return { ok: false, encrypted: false, warning: PLAIN_BACKUP_WARNING };
        return finish(downloadBackupJson(enc.json, reason, true));
      });
    }
    return finish(downloadBackupJson(exported.json, reason, false));
  }

  /* النسخة تشمل المرفقات بملفاتها وسجل التدقيق والقيود الافتتاحية
   * وإعدادات الإقفال/الجدولة/العملات — وما تشملش الباسوردات.
   * المرفقات اليتيمة تُستبعد حتى لا تفسد الاسترجاع. */
  function exportBackup() {
    var state = getStateInternal();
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
    (state.billings || []).forEach(function (b) {
      b.paidBaseline = billingBaselineOf(b);
      b.legacyPaidBaseline = b.paidBaseline;
      b.paid = billingPaidTotal(state, b);
    });
    var orphanedAttachments = 0;
    var missingAttachments = 0;
    state.attachments = (store.attachments || []).filter(function (a) {
      if (attachmentEntityExists(state, a)) return true;
      orphanedAttachments++;
      return false;
    }).map(function (a) {
      var copy = Object.assign({}, a);
      delete copy.orphaned;
      var base = String(copy.storedName || '').split(/[\\/]/).pop();
      copy.storedName = base && !/[\\/]/.test(base) ? base : null;
      if (!copy.dataBase64) { copy.missing = true; missingAttachments++; }
      else delete copy.missing;
      return copy;
    });
    var warnings = [PLAIN_BACKUP_WARNING];
    if (orphanedAttachments) warnings.push('اتستبعد ' + orphanedAttachments +
      ' مرفق يتيم سجله الأصلي محذوف، عشان النسخة تترجع سليمة');
    if (missingAttachments) warnings.push(missingAttachments +
      ' مرفق ملفه مش موجود واتحفظت بياناته بس');
    var ver = (typeof Logic !== 'undefined' && Logic.BACKUP_VERSION) || 2;
    return { ok: true, encrypted: false, warning: PLAIN_BACKUP_WARNING,
      warnings: warnings, orphanedAttachments: orphanedAttachments,
      missingAttachments: missingAttachments,
      json: JSON.stringify({ app: 'construction-erp', version: ver, schema: ver,
        dataSchemaVersion: V26_SCHEMA_VERSION, encrypted: false,
        security: { encrypted: false, warning: PLAIN_BACKUP_WARNING },
        warnings: warnings,
        exportedAt: new Date().toISOString(), state: state }, null, 2) };
  }
  function importBackup(json, password) {
    var parsed;
    try { parsed = JSON.parse(json); } catch (e) { return { ok: false, error: 'ملف النسخة الاحتياطية مش JSON صالح (الملف تالف أو مش نسخة من البرنامج)' }; }
    if (typeof Logic !== 'undefined' && Logic.isEncryptedBackup(parsed)) {
      return decryptBackupJson(parsed, password).then(function (dec) {
        if (!dec.ok) return dec;
        return importBackup(dec.json, password);
      });
    }
    var parsedState = parsed && typeof parsed === 'object'
      ? (parsed.state && typeof parsed.state === 'object' ? parsed.state : parsed) : null;
    var importWarnings = parsedState && Array.isArray(parsedState.attachments)
      ? sanitizeImportedAttachments(parsedState) : [];
    // تحقق كامل قبل أي مسح — نفس المدقق المشترك مع نسخة Electron
    var check = (typeof Logic !== 'undefined' && Logic.validateImportBackup)
      ? Logic.validateImportBackup(parsed)
      : { ok: false, event: 'منطق التحقق من الاستيراد مش متاح في الصفحة دي' };
    if (!check.ok) {
      var extra = check.errors && check.errors.length > 1 ? ' (+' + (check.errors.length - 1) + ' مشاكل تانية في الملف)' : '';
      return { ok: false, error: check.event + extra, errors: check.errors };
    }
    var state = check.state;
    if (Array.isArray(check.warnings))
      importWarnings = importWarnings.concat(check.warnings.map(String));
    if (typeof Logic !== 'undefined' && Logic.ensurePartyCodes)
      Logic.ensurePartyCodes(state.parties || []); // نسخ v9 والأقدم بلا أكواد
    var importMigration = migrateStateV26(state);
    if (importMigration.warnings && importMigration.warnings.length)
      importWarnings = importWarnings.concat(importMigration.warnings);
    importWarnings = importWarnings.concat(sanitizeImportedAttachments(state));
    if (state.settings && typeof state.settings === 'object') {
      delete state.settings.users;
      delete state.settings.currentUser;
      delete state.settings.appUsers;
      delete state.settings.openPasswordHash;
      delete state.settings.wipePasswordHash;
    }
    var previousClosedThrough = closedThroughValue();
    var closedRestoreErr = Logic.closedPeriodRestoreError(
      getStateInternal(), state, previousClosedThrough);
    if (closedRestoreErr) return { ok: false, error: closedRestoreErr };
    var safety = safetyDownload('قبل-الاستيراد',
      password && String(password).length >= 4 ? password
        : autoSafetyPassword());
    var finish = function (done) {
      if (!done || !done.ok)
        return { ok: false, error: 'ما قدرتش أنزّل نسخة أمان قبل الاسترجاع — ما اتغيرش أي بيانات' };
      var beforeImport = snapshotStore();
      TABLES.forEach(function (t) { store[t] = Array.isArray(state[t]) ? state[t] : []; });
      store.journal = Array.isArray(state.journal) ? state.journal : [];
      store.completedSubmissions = {};
      var seenJournalIds = new Set();
      store.journal.forEach(function (entry) {
        if (!entry.id || seenJournalIds.has(entry.id)) entry.id = uid();
        seenJournalIds.add(entry.id);
      });
      if (!store.journal.length) {
        (state.transactions || []).forEach(function (tx) {
          if (tx.cancelled && !tx.cancelledAt) return;
          var entry = Logic.buildJournal(state, tx);
          entry.id = uid();
          entry.txId = tx.id;
          store.journal.push(entry);
          if (tx.cancelled && tx.cancelledAt) {
            var reversal = Logic.buildReversalEntry(entry, {
              date: tx.cancelledAt, reason: tx.cancelReason || '',
              actor: tx.cancelledBy || '', txId: tx.id
            });
            if (reversal) { reversal.id = uid(); store.journal.push(reversal); }
          }
        });
      }
      if (state.settings && typeof state.settings === 'object') {
        var st = state.settings;
        if (st.companyName) store.settings.companyName = st.companyName;
        if (st.taxRates) store.settings.taxRates = st.taxRates;
        if (st.idleLockMinutes != null) { store.settings.idleLockMinutes = Number(st.idleLockMinutes);
          store.settings.idleLockConfigured = true; }
        store.settings.actorName = st.actorName || '';
        var importedClosed = Logic.isDateStr(String(st.closedThrough || ''))
          ? st.closedThrough : '';
        store.settings.closedThrough =
          [previousClosedThrough, importedClosed].filter(Boolean).sort().pop() || '';
        /* جدولة/مسار/تواريخ النسخ حالة جهاز محلي — لا تُستورد */
        store.settings.fxRates = st.fxRates || {};
        store.settings.fxRatesUpdatedAt = Object.fromEntries(
          Object.entries(st.fxRatesUpdatedAt &&
              typeof st.fxRatesUpdatedAt === 'object'
            ? st.fxRatesUpdatedAt : {})
            .filter(function (e) { return st.fxRates && st.fxRates[e[0]] &&
              Logic.isDateStr(String(e[1] || '').slice(0, 10)); })
            .map(function (e) { return [e[0], String(e[1]).slice(0, 10)]; }));
        if (st.uiZoom != null) store.settings.uiZoom = Logic.normalizeUiZoom(st.uiZoom);
        if (st.uiFont != null) store.settings.uiFont = Logic.normalizeUiFont(st.uiFont);
        if (st.uiLang != null) store.settings.uiLang = Logic.normalizeUiLang(st.uiLang);
        if (st.uiMode != null) { store.settings.uiMode = Logic.normalizeUiMode(st.uiMode); store.settings.uiModeNoticeSeen = true; }
        else store.settings.uiModeNoticeSeen = Logic.normalizeUiModeNoticeSeen(st.uiModeNoticeSeen);
        if (st.deliveryAlertDays != null) store.settings.deliveryAlertDays = Logic.normalizeDeliveryAlertDays(st.deliveryAlertDays);
      }
      store.settings.dataSchemaVersion = V26_SCHEMA_VERSION;
      store.settings.paidBaselineRepairV2604 = true;
      store.settings.lastMigrationError = '';
      if (previousClosedThrough &&
          (!state.settings || String(state.settings.closedThrough || '') < previousClosedThrough))
        importWarnings.push('الفترة المقفلة الحالية لحد ' + previousClosedThrough +
          ' فضلت مقفلة بعد الاسترجاع — افتحها بباسورد الفتح لو لازم');
      audit('import', 'backup', null, 'استرجاع نسخة احتياطية',
        'نسخة أمان قبل الاسترجاع: ' + (done.name || '') +
        (done.encrypted ? ' (مشفرة)' : ' — ' + PLAIN_BACKUP_WARNING) +
        (importWarnings.length ? ' — ' + importWarnings.join('؛ ') : ''));
      persist();
      if (store.__persistFailed) {
        restoreStore(beforeImport);
        return { ok: false, persistFailed: true, storageBlocked: true,
          error: 'النسخة أكبر من مساحة التخزين المحلي فالاسترجاع اتلغى وبياناتك الحالية زي ما هي — قلّل المرفقات في النسخة أو استخدم نسخة الويندوز',
          state: getState() };
      }
      return { ok: true, state: getState(), backupName: done.name,
        encrypted: !!done.encrypted, warning: done.warning || '',
        warnings: importWarnings };
    };
    return safety && typeof safety.then === 'function'
      ? safety.then(finish) : finish(safety);
  }

  /* ---------- بيانات تجريبية مصرية (نفس نسخة الويندوز) ---------- */
  function seedDemo() {
    suppressAudit = true;
    try { seedDemoInner(); } finally { suppressAudit = false; }
  }
  function seedDemoInner() {
    var accounts = [
      { id: uid(), name: 'خزينة المكتب', type: 'cash', bankName: '', accountNo: '', currency: 'EGP', openingBalance: 250000, responsible: 'أمين الخزينة', active: true },
      { id: uid(), name: 'بنك مصر', type: 'bank', bankName: 'بنك مصر', accountNo: '1150001000006750', currency: 'EGP', openingBalance: 1200000, responsible: 'المدير المالي', active: true },
      { id: uid(), name: 'البنك التجاري الدولي', type: 'bank', bankName: 'CIB', accountNo: '', currency: 'EGP', openingBalance: 300000, responsible: 'المدير المالي', active: true },
      { id: uid(), name: 'InstaPay الشركة', type: 'wallet', bankName: 'InstaPay', accountNo: '', currency: 'EGP', openingBalance: 45000, responsible: 'المحاسب', active: true },
      { id: uid(), name: 'فودافون كاش', type: 'wallet', bankName: 'Vodafone Cash', accountNo: '', currency: 'EGP', openingBalance: 18000, responsible: 'المحاسب', active: true }
    ];
    var parties = [
      { id: uid(), name: 'شركة النيل للتطوير العقاري', kind: 'client', phone: '', taxNo: '', activity: 'تطوير عقاري', openingBalance: 0, creditDays: 30, notes: '' },
      { id: uid(), name: 'مجموعة الأهرام للإسكان', kind: 'client', phone: '', taxNo: '', activity: 'إسكان', openingBalance: 0, creditDays: 45, notes: '' },
      { id: uid(), name: 'مصنع النور للأسمنت', kind: 'supplier', phone: '', taxNo: '', activity: 'أسمنت', openingBalance: 0, creditDays: 30, notes: '' },
      { id: uid(), name: 'الحديد والصلب للتوزيع', kind: 'supplier', phone: '', taxNo: '', activity: 'حديد تسليح', openingBalance: 0, creditDays: 15, notes: '' },
      { id: uid(), name: 'الحاج محمود - مقاول خرسانات', kind: 'contractor', phone: '', taxNo: '', activity: 'خرسانات', openingBalance: 0, creditDays: 0, notes: '' },
      { id: uid(), name: 'ورشة السلام للتشطيبات', kind: 'contractor', phone: '', taxNo: '', activity: 'تشطيبات', openingBalance: 0, creditDays: 0, notes: '' },
      { id: uid(), code: 'EMP-0001', name: 'م. أحمد سامي', kind: 'employee', jobTitle: 'مهندس موقع', phone: '01000000001', taxNo: '', activity: 'مهندس موقع', openingBalance: 0, creditDays: 0, notes: '' },
      { id: uid(), code: 'EMP-0002', name: 'عم سيد عبد الرحمن', kind: 'employee', jobTitle: 'مشرف عمال', phone: '01000000002', taxNo: '', activity: 'مشرف عمال', openingBalance: 0, creditDays: 0, notes: '' }
    ];
    var projects = [
      { id: uid(), name: 'عمارة التجمع الخامس', clientId: parties[0].id, location: 'التجمع الخامس', contractValue: 8500000, retentionPct: 5, status: 'جاري', startDate: '2026-01-15', endDate: '2027-06-30', manager: 'م. أحمد سامي' },
      { id: uid(), name: 'فيلا زايد', clientId: parties[1].id, location: 'الشيخ زايد', contractValue: 4200000, status: 'جاري', startDate: '2026-03-01', endDate: '2026-12-31', manager: 'م. كريم عادل' },
      { id: uid(), name: 'مخزن العاشر من رمضان', clientId: parties[0].id, location: 'العاشر من رمضان', contractValue: 2600000, status: 'متعاقد', startDate: '2026-11-01', endDate: '2027-05-31', manager: 'م. أحمد سامي' }
    ];
    var budgets = [];
    [[0, [['مواد', 3200000], ['أجور', 900000], ['مقاولو باطن', 1800000], ['معدات ونقل', 600000], ['إدارية وتشغيل', 400000]]],
     [1, [['مواد', 1600000], ['أجور', 500000], ['مقاولو باطن', 800000], ['معدات ونقل', 250000]]]
    ].forEach(function (pair) {
      pair[1].forEach(function (c) {
        budgets.push({ id: uid(), projectId: projects[pair[0]].id, category: c[0], planned: c[1], notes: '' });
      });
    });
    var billings = [
      { id: uid(), kind: 'client_cert', partyId: parties[0].id, projectId: projects[0].id, number: 'مستخلص-1', date: '2026-10-01', dueDate: '2026-10-31', gross: 2400000, retention: 120000, taxWithheld: 24000, vat: 0, net: 2256000, paid: 2227500, legacyPaidBaseline: 0, paidBaseline: 0, status: 'approved', description: 'مستخلص أعمال خرسانات ومباني' },
      { id: uid(), kind: 'supplier_invoice', partyId: parties[2].id, projectId: projects[0].id, number: 'فاتورة-118', date: '2026-11-05', dueDate: '2026-12-05', gross: 480000, retention: 0, taxWithheld: 4800, vat: 0, net: 475200, paid: 200000, legacyPaidBaseline: 0, paidBaseline: 0, status: 'approved', description: 'توريد أسمنت' },
      { id: uid(), kind: 'contractor_cert', partyId: parties[4].id, projectId: projects[0].id, number: 'مستخلص مقاول-3', date: '2026-11-20', dueDate: '2026-12-10', gross: 650000, retention: 32500, taxWithheld: 6500, vat: 0, net: 611000, paid: 505200, legacyPaidBaseline: 0, paidBaseline: 0, status: 'approved', description: 'أعمال خرسانات الدور الثالث' }
    ];
    var txs = [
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
    accounts.forEach(function (a) { saveItem('accounts', a); });
    parties.forEach(function (p) { saveItem('parties', p); });
    projects.forEach(function (p) { saveItem('projects', p); });
    budgets.forEach(function (b) { saveItem('budgets', b); });
    billings.forEach(function (b) { saveItem('billings', b); });
    saveItem('checks', { id: uid(), direction: 'in', checkNo: 'CHK-501', bankName: 'بنك مصر', partyId: parties[0].id, projectId: projects[0].id, amount: 28500, issueDate: '2026-12-01', dueDate: '2026-12-28', status: 'under_collection', accountId: accounts[1].id, billingId: null });
    saveItem('advances', { id: uid(), voucherNo: 'عهدة-0001', partyId: parties[4].id, projectId: projects[0].id, amount: 100000, date: '2026-11-01', purpose: 'سلفة أعمال خرسانات', settled: 60000, settledDate: '2026-11-20', dueDate: '2026-12-20', accountId: null, paymentMethod: '', method: null, legacyAdvance: true, cashPosted: false, settlements: [{ id: 'seed-advance-1-legacy', type: 'expense', kind: 'expense', legacy: true, legacySettlement: true, amount: 60000, date: '2026-11-20', accountId: null, projectId: projects[0].id, category: 'تسوية سابقة', notes: '' }] });
    saveItem('advances', { id: uid(), voucherNo: 'عهدة-0002', partyId: parties[6].id, projectId: projects[0].id, amount: 30000, date: '2026-12-02', purpose: 'عهدة مشتريات موقع', settled: 12000, settledDate: '2026-12-09', dueDate: '2026-12-25', accountId: null, paymentMethod: '', method: null, legacyAdvance: true, cashPosted: false, settlements: [{ id: 'seed-advance-2-legacy', type: 'expense', kind: 'expense', legacy: true, legacySettlement: true, amount: 12000, date: '2026-12-09', accountId: null, projectId: projects[0].id, category: 'تسوية سابقة', notes: '' }] });
    saveItem('advances', { id: uid(), voucherNo: 'عهدة-0003', partyId: parties[7].id, projectId: projects[1].id, amount: 8000, date: '2026-12-06', purpose: 'سلفة على المرتب', settled: 0, dueDate: '2027-01-05', accountId: null, paymentMethod: '', method: null, legacyAdvance: true, cashPosted: false, settlements: [] });
    saveItem('checks', { id: uid(), direction: 'out', checkNo: 'CHK-902', bankName: 'بنك مصر', partyId: parties[2].id, projectId: projects[0].id, amount: 180000, issueDate: '2026-12-05', dueDate: '2026-12-22', status: 'pending', accountId: accounts[1].id, billingId: null });
    saveItem('labor', { id: uid(), projectId: projects[0].id, date: '2026-12-17', workers: 25, dailyWage: 400, advances: 1000, notes: 'أعمال حدادة ونجارة' });
    saveItem('guarantees', { id: uid(), kind: 'نهائي', projectId: projects[0].id, bankName: 'بنك مصر', amount: 425000, cover: 106250, commission: 8500, expiryDate: '2027-07-31' });
    saveItem('guarantees', { id: uid(), kind: 'ابتدائي', projectId: projects[2].id, bankName: 'البنك التجاري الدولي', amount: 130000, cover: 32500, commission: 2600, expiryDate: '2027-01-10' });
    saveItem('recurring', { id: uid(), name: 'إيجار مكتب الشركة', amount: 25000, category: 'إدارية', projectId: null, dayOfMonth: 1, active: true });
    // مقايسة تجريبية لعمارة التجمع = قيمة العقد 8,500,000 بالظبط (زي ويندوز)
    saveItem('boqItems', { id: uid(), projectId: projects[0].id, description: 'خرسانة مسلحة للأساسات والهيكل', unit: 'م3', quantity: 2000, unitPrice: 1500 });
    saveItem('boqItems', { id: uid(), projectId: projects[0].id, description: 'مباني طوب', unit: 'م2', quantity: 8000, unitPrice: 250 });
    saveItem('boqItems', { id: uid(), projectId: projects[0].id, description: 'تشطيبات داخلية وخارجية', unit: 'مقطوعية', quantity: 1, unitPrice: 3500000 });
    txs.forEach(function (tx) { saveVoucher(tx); });
    /* مدفوع المستخلصات التجريبية متغطي بسنداتها نفسها، فالأساس
     * (baseline) صفر والمدفوع = تخصيصات السندات — الإصلاح هنا
     * بيأكد الرقم من غير ما يضاعفه. */
    repairPaidBaselinesInState({ billings: store.billings,
      transactions: store.transactions, advances: store.advances });
    store.settings.paidBaselineRepairV2604 = true;
  }


  /* استيراد جهات من Excel/CSV (v21): إعادة تخطيط على البيانات
   * الحالية، نسخة أمان بتنزيل ملف قبل الحفظ، ثم حفظ دفعة واحدة. */
  function importParties(data) {
    data = data || {};
    var kind = String(data.kind || '');
    if (['client','supplier','contractor','employee','worker'].indexOf(kind) < 0)
      return { ok: false, error: 'نوع الجهات المطلوب استيراده مش معروف' };
    if (!Array.isArray(data.rows) || !data.rows.length)
      return { ok: false, error: 'الملف مفيهوش صفوف للاستيراد' };
    if (data.rows.length > 10001)
      return { ok: false, error: 'الملف كبير قوي — الحد الأقصى 10,000 صف في المرة الواحدة' };
    if (typeof DataTransfer === 'undefined' || !DataTransfer.planPartyImport)
      return { ok: false, error: 'وحدة الاستيراد مش متاحة في الصفحة دي' };
    var duplicateMode = data.duplicateMode === 'update' ? 'update' : 'skip';
    var plan = DataTransfer.planPartyImport({
      kind: kind, rows: data.rows, existingParties: store.parties,
      projects: store.projects, duplicateMode: duplicateMode,
      idFactory: uid
    });
    var items = plan.itemsToSave || [];
    if (!items.length) {
      return { ok: true, state: getState(), report: plan, imported: 0,
        backupName: '', message: 'مفيش صفوف جديدة اتحفظت — راجع المعاينة والأخطاء والتكرار' };
    }
    if (closedThroughValue() && items.some(function (item) {
        var existing = store.parties.find(function (x) { return x.id === item.id; });
        return existing ? money2(existing.openingBalance) !== money2(item.openingBalance)
          : money2(item.openingBalance) !== 0;
      }))
      return { ok: false, error: 'في فترة مقفلة لحد ' + closedThroughValue() +
        ' — الاستيراد ده بيغيّر رصيد أول مدة بأثر رجعي. افتح الفترة الأول أو استورد من غير أرصدة أول مدة' };
    return Promise.resolve(
      safetyDownload('قبل-استيراد-الجهات', autoSafetyPassword()))
      .then(function (partySafety) {
    if (!partySafety.ok)
      return { ok: false, error: 'ما قدرتش أنزّل نسخة الأمان قبل الاستيراد — العملية وقفت عشان بياناتك ما تضيعش' };
    var beforeParties = snapshotStore();
    items.forEach(function (raw) {
      var item = Object.assign({}, raw, { kind: kind });
      if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
        Logic.mergeProtectedFields(store.parties.find(function (x) { return x.id === item.id; }), item);
      if (typeof Logic !== 'undefined' && Logic.assignPartyCode)
        Logic.assignPartyCode(store.parties, item);
      saveItem('parties', item);
    });
    var sum = plan.summary || {};
    audit('import', 'party', null,
      'استيراد ' + kind + ' من ملف' + (data.fileName ? ': ' + data.fileName : ''),
      'جديد ' + (sum.new || 0) + '، تحديث ' + (sum.updates || 0) +
      '، تكرار متخطى ' + (sum.skipped || 0) + '، أخطاء ' + (sum.errors || 0) +
      ' — نسخة أمان قبل الاستيراد: ' + (partySafety.name || ''));
    persist();
    if (store.__persistFailed) {
      restoreStore(beforeParties);
      return { ok: false, persistFailed: true, storageBlocked: true,
        error: 'التخزين المحلي في المتصفح ممتلئ — الاستيراد اتلغى وبياناتك زي ما هي. نزّل نسخة احتياطية وقلّل المرفقات أو استخدم نسخة الويندوز',
        state: getState() };
    }
    return { ok: true, state: getState(), report: plan,
      imported: items.length, backupName: partySafety.name,
      encrypted: !!partySafety.encrypted,
      warning: partySafety.warning || '' };
      });
  }

  function importBudgets(data) {
    data = data || {};
    if (!Array.isArray(data.rows) || !data.rows.length)
      return { ok:false, error:'الملف مفيهوش صفوف للاستيراد' };
    if (data.rows.length > 10001)
      return { ok:false, error:'الملف كبير قوي — الحد الأقصى 10,000 صف في المرة الواحدة' };
    if (typeof DataTransfer === 'undefined' || !DataTransfer.planBudgetImport)
      return { ok:false, error:'وحدة الاستيراد مش متاحة في الصفحة دي' };
    var duplicateMode = data.duplicateMode === 'update' ? 'update' : 'skip';
    var plan = DataTransfer.planBudgetImport({ rows:data.rows, projects:store.projects,
      existingBudgets:store.budgets, duplicateMode:duplicateMode, idFactory:uid });
    var items = plan.itemsToSave || [];
    if (!items.length) return { ok:true, state:getState(), report:plan, imported:0,
      backupName:'', message:'مفيش صفوف جديدة اتحفظت — راجع المعاينة والأخطاء والتكرار' };
    var budgetRetro = items.some(function (item) {
      var existing = store.budgets.find(function (x) { return x.id === item.id; });
      var changed = !existing || money2(existing.planned) !== money2(item.planned) ||
        existing.projectId !== item.projectId || existing.category !== item.category;
      return changed && (projectHasClosedActivity(getStateInternal(), item.projectId) ||
        (existing && projectHasClosedActivity(getStateInternal(), existing.projectId)));
    });
    if (budgetRetro)
      return { ok:false, error:'في فترة مقفلة ونشاط مشروع جواها — استيراد الخطة ده بيغيّر أرقام بأثر رجعي. افتح الفترة الأول' };
    for (var vi=0;vi<items.length;vi++) {
      var verr = Logic.validateBudgetItem(getStateInternal(), items[vi]);
      if (verr) return { ok:false, error:verr };
    }
    return Promise.resolve(
      safetyDownload('قبل-استيراد-بنود-الخطة', autoSafetyPassword()))
      .then(function (budgetSafety) {
    if (!budgetSafety.ok)
      return { ok:false, error:'ما قدرتش أنزّل نسخة الأمان قبل الاستيراد — العملية وقفت عشان بياناتك ما تضيعش' };
    var beforeBudgets = snapshotStore();
    for (var i=0;i<items.length;i++) {
      var err = Logic.validateBudgetItem(getStateInternal(), items[i]);
      if (err) { restoreStore(beforeBudgets);
        return { ok:false, error:err + ' — الاستيراد اتلغى كله وما اتحفظش جزئي' }; }
      saveItem('budgets', items[i]);
    }
    var sum = plan.summary || {};
    audit('import','budget',null,
      'استيراد بنود خطة من ملف' + (data.fileName ? ': ' + data.fileName : ''),
      'جديد '+(sum.new||0)+'، تحديث '+(sum.updates||0)+'، تكرار متخطى '+
      (sum.skipped||0)+'، أخطاء '+(sum.errors||0)+' — نسخة أمان: '+(budgetSafety.name||''));
    persist();
    if (store.__persistFailed) { restoreStore(beforeBudgets);
      return { ok:false, persistFailed:true, storageBlocked:true,
        error:'التخزين المحلي ممتلئ — استيراد الخطة اتلغى وبياناتك زي ما هي',
        state:getState() }; }
    return { ok:true, state:getState(), report:plan, imported:items.length,
      backupName:budgetSafety.name, encrypted:!!budgetSafety.encrypted,
      warning:budgetSafety.warning || '' };
      });
  }
  function importChartAccounts(data) {
    data = data || {};
    if (!Array.isArray(data.rows) || !data.rows.length)
      return { ok:false, error:'الملف مفيهوش صفوف للاستيراد' };
    if (data.rows.length > 10001)
      return { ok:false, error:'الملف كبير قوي — الحد الأقصى 10,000 صف في المرة الواحدة' };
    if (typeof DataTransfer === 'undefined' || !DataTransfer.planChartImport)
      return { ok:false, error:'وحدة الاستيراد مش متاحة في الصفحة دي' };
    var duplicateMode = data.duplicateMode === 'update' ? 'update' : 'skip';
    var plan = DataTransfer.planChartImport({ rows:data.rows,
      existingChartAccounts:store.chartAccounts,
      systemCodes:Logic.CHART.map(function(c){return c.code;}), duplicateMode:duplicateMode });
    var items = plan.itemsToSave || [];
    if (!items.length) return { ok:true, state:getState(), report:plan, imported:0,
      backupName:'', message:'مفيش صفوف جديدة اتحفظت — راجع المعاينة والأخطاء والتكرار' };
    if (closedThroughValue() && items.some(function (raw) {
        var existing = store.chartAccounts.find(function (x) {
          return String(x.code) === String(raw.code); });
        return existing && (existing.name !== raw.name || existing.type !== raw.type ||
          (existing.active !== false) !== (raw.active !== false));
      }))
      return { ok:false, error:'في فترة مقفلة لحد ' + closedThroughValue() +
        ' — الاستيراد ده بيعدّل حسابات دليل موجودة بأثر رجعي. افتح الفترة الأول' };
    return Promise.resolve(
      safetyDownload('قبل-استيراد-دليل-الحسابات', autoSafetyPassword()))
      .then(function (chartSafety) {
    if (!chartSafety.ok)
      return { ok:false, error:'ما قدرتش أنزّل نسخة الأمان قبل الاستيراد — العملية وقفت عشان بياناتك ما تضيعش' };
    var beforeChart = snapshotStore();
    for (var i=0;i<items.length;i++) {
      var item = Object.assign({}, items[i], {
        system: Logic.CHART.some(function(c){return c.code===String(items[i].code);}) });
      var r = saveChartAccount(item);
      if (r.ok === false) { restoreStore(beforeChart);
        return { ok:false, error:(r.error || 'حساب غير صالح') +
          ' — الاستيراد اتلغى كله وما اتحفظش جزئي' }; }
    }
    var sum = plan.summary || {};
    audit('import','chartAccount',null,
      'استيراد دليل حسابات من ملف' + (data.fileName ? ': ' + data.fileName : ''),
      'جديد '+(sum.new||0)+'، تحديث '+(sum.updates||0)+'، تكرار متخطى '+
      (sum.skipped||0)+'، أخطاء '+(sum.errors||0)+' — نسخة أمان: '+(chartSafety.name||''));
    persist();
    if (store.__persistFailed) { restoreStore(beforeChart);
      return { ok:false, persistFailed:true, storageBlocked:true,
        error:'التخزين المحلي ممتلئ — استيراد الدليل اتلغى وبياناتك زي ما هي',
        state:getState() }; }
    return { ok:true, state:getState(), report:plan, imported:items.length,
      backupName:chartSafety.name, encrypted:!!chartSafety.encrypted,
      warning:chartSafety.warning || '' };
      });
  }
  function recordPrint(data) {
    data = data || {};
    audit('print', data.entityType || 'transaction', data.entityId || null,
      'طباعة: ' + String(data.title || 'سند'), String(data.details || ''));
    persist();
    return { ok:true, state:getState() };
  }
  function recordExport(data) {
    data = data || {};
    audit('export', 'data', null,
      'تصدير بيانات: ' + String(data.title || data.dataset || 'بيانات'),
      'الصيغة: ' + String(data.format || '') +
      (data.rows != null ? ' — صفوف: ' + data.rows : ''));
    persist();
    return { ok: true, state: getState() };
  }

  function checkForUpdates() {
    if (typeof fetch !== 'function')
      return Promise.resolve({ ok: false, error: 'فحص التحديث مش متاح في المتصفح ده' });
    /* حد حجم صلب 1MB لرد GitHub (26.0.6) زي نسخة الويندوز:
     * إجهاض فوري عند تجاوزه بدل تحميله كله في الذاكرة. */
    var controller = typeof AbortController === 'function'
      ? new AbortController() : null;
    var tooLargeError = function () {
      return new Error('رد GitHub أكبر من الحد المسموح (1MB) فأجهضنا الفحص');
    };
    return fetch('https://api.github.com/repos/hamedalshnawy-bot/Construction-company-erp/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller ? controller.signal : undefined
    }).then(function (r) {
      if (!r.ok) throw new Error('GitHub رد بـ' + r.status);
      var declared = Number(r.headers && r.headers.get
        ? r.headers.get('content-length') : 0);
      if (Logic.updateResponseTooLarge(declared)) {
        if (controller) controller.abort();
        throw tooLargeError();
      }
      if (!r.body || typeof r.body.getReader !== 'function')
        return r.text().then(function (text) {
          if (Logic.updateResponseTooLarge(
              new TextEncoder().encode(text).length)) throw tooLargeError();
          return JSON.parse(text);
        });
      var reader = r.body.getReader();
      var chunks = []; var received = 0;
      var pump = function () {
        return reader.read().then(function (part) {
          if (part.done) {
            var all = new Uint8Array(received); var offset = 0;
            chunks.forEach(function (c) { all.set(c, offset); offset += c.length; });
            return JSON.parse(new TextDecoder().decode(all));
          }
          received += part.value.length;
          if (Logic.updateResponseTooLarge(received)) {
            if (controller) controller.abort();
            if (reader.cancel) reader.cancel();
            throw tooLargeError();
          }
          chunks.push(part.value);
          return pump();
        });
      };
      return pump();
    }).then(function (release) {
      var info = Logic.updateInfoFromRelease(release, Logic.APP_VERSION);
      return Object.assign(info, { state: getState() });
    }).catch(function (e) {
      return { ok: false, error: 'ما قدرتش أفحص التحديث — راجع الإنترنت وجرّب تاني (' + String(e && e.message || e) + ')' };
    });
  }
  /* 26.1.4: نفس حارس التكرار في db.js. */
  function duplicateSaveGuard(action, data) {
    if (['saveParty', 'saveBilling', 'saveVoucher', 'saveTransfer']
        .indexOf(action) < 0) return null;
    var warning = Logic.duplicateWarning(getStateInternal(), action, data);
    if (!warning) return null;
    return { ok: false, requiresConfirmation: true,
      confirmationType: 'duplicate', duplicate: warning,
      warnings: [warning.message], error: warning.message };
  }
  function submissionFingerprint(action, data) {
    function clean(value) {
      if (Array.isArray(value)) return value.map(clean);
      if (value && typeof value === 'object') {
        var out = {};
        Object.keys(value).sort().forEach(function (k) {
          if (['sessionToken', 'clientSubmissionId', 'confirmDuplicate',
               'confirmFarDates', 'confirmOverdraft'].indexOf(k) >= 0) return;
          out[k] = clean(value[k]);
        });
        return out;
      }
      return value === undefined ? null : value;
    }
    return sha256(JSON.stringify({ action: action, data: clean(data || {}) }));
  }
  var IDEMPOTENT_SAVE_ACTIONS = LIMIT_GUARD_ACTIONS.concat(
    ['saveSettings', 'saveUser', 'addAttachment', 'closePeriod']);

  /* ---------- موجّه الأكشنز (نفس db.js) ---------- */
  var persistProbed = false;
  function handleInternal(action, data) {
    load();
    data = data || {};
    /* كشف مبكر مرة واحدة: لو التخزين مقفول/ممتلئ من أول فتح،
     * التنبيه يظهر قبل ما المستخدم يدخل شغل جديد ما يتحفظش. */
    if (!persistProbed) {
      persistProbed = true;
      if (!store.__persistFailed) persist();
    }
    /* v26.1.0: الشبكة والمزامنة في نسخة الويندوز فقط. الحالة ترجع
     * mode:'browser' عشان الواجهة تعرض الشرح، وباقي أكشنز network*
     * ترجع خطأ عربي واضح — قبل حراس الصلاحيات عشان زر الشبكة في
     * شاشة الدخول يشتغل قبل تسجيل الدخول أصلًا. */
    if (typeof action === 'string' && action.indexOf('network') === 0) {
      if (action === 'networkStatus') {
        return Promise.resolve({ ok: true, network: {
          mode: 'browser', connected: false, serverRunning: false,
          host: '', port: 48123, addresses: [], deviceName: '',
          user: null, outboxPending: 0, outboxConflicts: 0,
          lastSyncAt: null, lastError: '', pairing: null,
          devices: [], conflicts: [], version: APP_VERSION } });
      }
      return Promise.resolve({ ok: false,
        error: 'الشبكة والمزامنة متاحة في نسخة الويندوز فقط — نسخة المتصفح بتشتغل على جهاز واحد بس. افتح البرنامج من نسخة الويندوز المسطبة عشان توصل كمبيوتر المدير بأجهزة الموظفين' });
    }
    var permErr = permissionGuard(action, data);
    if (permErr) return Promise.resolve({ ok: false, error: permErr });
    var persistErr = persistGuard(action);
    if (persistErr) return Promise.resolve(persistErr);
    var guardErr = guardSaveInput(action, data);
    if (guardErr) return Promise.resolve(guardErr);
    var duplicateGuard = duplicateSaveGuard(action, data);
    if (duplicateGuard) return Promise.resolve(duplicateGuard);
    switch (action) {
      case 'getState': return Promise.resolve({ ok: true, state: getState() });
      case 'getStatePage': return Promise.resolve(getStatePage(data));
      case 'retryPersist': {
        var savedNow = persist();
        return Promise.resolve(savedNow
          ? { ok: true, persistFailed: false, state: getState() }
          : { ok: false, persistFailed: true, storageBlocked: true,
              error: 'الحفظ لسه واقف — فضّي مساحة في المتصفح أو احذف مرفقات كبيرة وجرّب تاني، ونزّل نسخة احتياطية دلوقتي احتياطيًا',
              state: getState() });
      }
      case 'login': {
        var userId = data.userId || 'admin';
        /* v26.0.4: قفل مؤقت متصاعد بعد محاولات غلط متكررة،
         * وحتى الباسورد الصح يستنى لحد ما القفل يخلص. الباسورد
         * القديم القصير يفضل يدخل عادي — الحد الجديد للجديد بس. */
        var lockUser = userId === 'admin' ? null
          : appUsers().find(function (u) { return u.id === userId; });
        var locked = loginLockedResult(
          userId === 'admin' ? 'admin' : 'user:' + String(userId).slice(0, 80),
          userId === 'admin' ? 'المدير الرئيسي'
            : lockUser && lockUser.active !== false
              ? (lockUser.name || lockUser.username) : 'المستخدم ده');
        if (locked) return Promise.resolve(locked);
        if (userId === 'admin') {
          var stored = store.settings.openPasswordHash;
          var verifyAdmin = stored
            ? verifyPasswordDetailed(data.password || '', stored)
            : Promise.resolve({ ok: true, needsUpgrade: false });
          return verifyAdmin.then(function (verified) {
            if (!verified.ok) {
              var delay = recordLoginFailure('admin', 'المدير الرئيسي');
              return loginFailureResult('باسورد المدير الرئيسي غلط', delay);
            }
            clearLoginGuard('admin');
            currentUserId = 'admin';
            sessionBackupPassword = stored ? String(data.password || '') : '';
            migrateBrowserV26IfNeeded();
            repairPaidBaselinesOnce();
            audit('login', 'settings', 'admin', 'دخول المستخدم: ' + actorName(), '');
            var finishAdminLogin = function () {
              persist();
              return { ok: true, state: getState() };
            };
            if (verified.needsUpgrade && stored)
              return upgradePasswordHash(data.password || '', function (h) {
                store.settings.openPasswordHash = h;
              }).then(finishAdminLogin);
            return finishAdminLogin();
          });
        }
        var loginUser = appUsers().find(function (u) { return u.id === userId; });
        if (!loginUser || loginUser.active === false) {
          var unknownKey = 'user:' + String(userId).slice(0, 80);
          recordLoginFailure(unknownKey, 'مستخدم غير معروف/متوقف');
          return Promise.resolve(
            { ok: false, error: 'المستخدم ده مش موجود أو متوقف' });
        }
        return verifyPasswordDetailed(data.password || '', loginUser.passwordHash).then(function (verified) {
          if (!verified.ok) {
            var delay2 = recordLoginFailure('user:' + loginUser.id, loginUser.name || loginUser.username);
            return loginFailureResult('باسورد المستخدم غلط', delay2);
          }
          clearLoginGuard('user:' + loginUser.id);
          currentUserId = loginUser.id;
          sessionBackupPassword = '';
          audit('login', 'settings', loginUser.id, 'دخول المستخدم: ' + actorName(), '');
          var finishUserLogin = function () {
            persist();
            return { ok: true, state: getState() };
          };
          if (verified.needsUpgrade)
            return upgradePasswordHash(data.password || '', function (h) {
              loginUser.passwordHash = h;
            }).then(finishUserLogin);
          return finishUserLogin();
        });
      }
      case 'logout': {
        var who = actorName();
        currentUserId = null;
        sessionBackupPassword = '';
        if (appUsers().length || store.settings.openPasswordHash)
          audit('logout', 'settings', null, 'خروج المستخدم: ' + who, '');
        persist();
        return Promise.resolve({ ok: true, state: getState() });
      }
      case 'saveUser': {
        var uitem = data.item || {};
        var users = appUsers();
        var existingUser = users.find(function (u) { return u.id === uitem.id; });
        var uname = String(uitem.name || '').trim();
        var username = String(uitem.username || uname).trim();
        if (!uname) return Promise.resolve({ ok: false, error: 'اكتب اسم المستخدم' });
        if (users.some(function (u) { return u.id !== uitem.id &&
            String(u.username || u.name).trim().toLowerCase() === username.toLowerCase(); }))
          return Promise.resolve({ ok: false, error: 'اسم الدخول ده مستخدم قبل كده — اختار اسم تاني' });
        var upassword = String(data.password || '');
        if (!existingUser || upassword) {
          var upwErr = passwordPolicyErrorLocal(upassword, 'باسورد المستخدم');
          if (upwErr) return Promise.resolve({ ok: false, error: upwErr });
        }
        var applyUser = function (hash) {
          var user = existingUser || { id: uitem.id || uid() };
          user.name = uname; user.username = username;
          user.active = uitem.active !== false;
          user.permissions = Logic.normalizePermissions(uitem.permissions);
          if (hash) user.passwordHash = hash;
          if (!existingUser) users.push(user);
          store.settings.appUsers = users;
          audit(existingUser ? 'update' : 'create', 'settings', user.id,
            (existingUser ? 'تعديل مستخدم وصلاحياته: ' : 'إضافة مستخدم: ') + uname,
            upassword ? 'اتعيّن/اتغير باسورده' : '');
          persist();
          return { ok: true, state: getState() };
        };
        return upassword ? hashPassword(upassword).then(applyUser)
          : Promise.resolve(applyUser(null));
      }
      case 'deleteUser': {
        var delUsers = appUsers();
        var delUser = delUsers.find(function (u) { return u.id === data.id; });
        if (!delUser) return Promise.resolve({ ok: false, error: 'المستخدم مش موجود' });
        store.settings.appUsers = delUsers.filter(function (u) { return u.id !== data.id; });
        if (currentUserId === data.id) currentUserId = null;
        audit('delete', 'settings', data.id, 'حذف مستخدم: ' + delUser.name, '');
        persist();
        return Promise.resolve({ ok: true, state: getState() });
      }
      case 'setupPasswords': {
        var openPw = data.openPassword || '';
        var wipePw = data.wipePassword || '';
        if (!openPw && !wipePw)
          return Promise.resolve({ ok: false,
            error: 'اكتب باسورد فتح أو باسورد مسح الأول' });
        var setupErr = (openPw
            ? passwordPolicyErrorLocal(openPw, 'باسورد الفتح') : null) ||
          (wipePw
            ? passwordPolicyErrorLocal(wipePw, 'باسورد المسح') : null);
        if (setupErr) return Promise.resolve({ ok: false, error: setupErr });
        if (openPw && wipePw && String(openPw) === String(wipePw))
          return Promise.resolve({ ok: false,
            error: 'باسورد الفتح وباسورد المسح ما ينفعش يكونوا زي بعض — المسح لازم باسورد مختلف عشان ما يتمسحش كل حاجة بباسورد الدخول اليومي' });
        /* تعيين فوق باسورد موجود يطلب الحالي، ومنع التطابق مع
         * الباسورد التاني الثابت عبر التحقق من الـhash المخزن. */
        var setupChecks = [];
        if (openPw && store.settings.wipePasswordHash && !wipePw)
          setupChecks.push(verifyPassword(openPw,
            store.settings.wipePasswordHash).then(function (same) {
              return same ? 'باسورد الفتح وباسورد المسح ما ينفعش يكونوا زي بعض' : null;
            }));
        if (wipePw && store.settings.openPasswordHash && !openPw)
          setupChecks.push(verifyPassword(wipePw,
            store.settings.openPasswordHash).then(function (same) {
              return same ? 'باسورد الفتح وباسورد المسح ما ينفعش يكونوا زي بعض' : null;
            }));
        if (openPw && store.settings.openPasswordHash)
          setupChecks.push(guardedPasswordError('change-open',
            'باسورد الفتح', data.currentOpen || data.currentOpenPassword,
            store.settings.openPasswordHash, 'باسورد الفتح الحالي غلط'));
        if (wipePw && store.settings.wipePasswordHash)
          setupChecks.push(guardedPasswordError('change-wipe',
            'باسورد المسح', data.currentWipe || data.currentWipePassword,
            store.settings.wipePasswordHash, 'باسورد المسح الحالي غلط'));
        var hadOpenPassword = !!store.settings.openPasswordHash;
        return Promise.all(setupChecks).then(function (errs) {
          var firstErr = errs.filter(Boolean)[0];
          if (firstErr) return { ok: false, error: firstErr };
          var jobs = [];
          if (openPw) jobs.push(hashPassword(openPw).then(function (h) { store.settings.openPasswordHash = h; sessionBackupPassword = openPw;
            applyDefaultIdleLockOnFirstPassword(hadOpenPassword); }));
          if (wipePw) jobs.push(hashPassword(wipePw).then(function (h) { store.settings.wipePasswordHash = h; }));
          return Promise.all(jobs).then(function () {
            clearLoginGuard('admin');
            audit('settings', 'settings', null, 'تعيين باسوردات البرنامج',
              [openPw ? 'باسورد الفتح' : '', wipePw ? 'باسورد المسح' : '']
                .filter(Boolean).join(' و'));
            persist(); return { ok: true, state: getState() };
          });
        });
      }
      case 'changePasswords': {
        var newOpenPw = data.newOpen || '';
        var newWipePw = data.newWipe || '';
        if (!newOpenPw && !newWipePw)
          return Promise.resolve({ ok: false,
            error: 'اكتب الباسورد الجديد الأول' });
        var changeErr = (newOpenPw
            ? passwordPolicyErrorLocal(newOpenPw, 'باسورد الفتح الجديد') : null) ||
          (newWipePw
            ? passwordPolicyErrorLocal(newWipePw, 'باسورد المسح الجديد') : null);
        if (changeErr) return Promise.resolve({ ok: false, error: changeErr });
        if (newOpenPw && newWipePw && String(newOpenPw) === String(newWipePw))
          return Promise.resolve({ ok: false,
            error: 'باسورد الفتح وباسورد المسح ما ينفعش يكونوا زي بعض — المسح لازم باسورد مختلف عشان ما يتمسحش كل حاجة بباسورد الدخول اليومي' });
        /* تغيير الفتح يطلب الحالي، وتغيير المسح يطلب currentWipe
         * إن وجد باسورد مسح أصلًا — مع قفل مؤقت عند التكرار الغلط،
         * ومنع التطابق مع الباسورد التاني الثابت. */
        var changeChecks = [];
        if (newOpenPw && store.settings.wipePasswordHash && !newWipePw)
          changeChecks.push(verifyPassword(newOpenPw,
            store.settings.wipePasswordHash).then(function (same) {
              return same ? 'باسورد الفتح وباسورد المسح ما ينفعش يكونوا زي بعض' : null;
            }));
        if (newWipePw && store.settings.openPasswordHash && !newOpenPw)
          changeChecks.push(verifyPassword(newWipePw,
            store.settings.openPasswordHash).then(function (same) {
              return same ? 'باسورد الفتح وباسورد المسح ما ينفعش يكونوا زي بعض' : null;
            }));
        if (newOpenPw && store.settings.openPasswordHash)
          changeChecks.push(guardedPasswordError('change-open',
            'باسورد الفتح', data.currentOpen || data.currentOpenPassword,
            store.settings.openPasswordHash, 'باسورد الفتح الحالي غلط'));
        if (newWipePw && store.settings.wipePasswordHash)
          changeChecks.push(guardedPasswordError('change-wipe',
            'باسورد المسح', data.currentWipe || data.currentWipePassword,
            store.settings.wipePasswordHash, 'باسورد المسح الحالي غلط'));
        var hadOpenPassword = !!store.settings.openPasswordHash;
        return Promise.all(changeChecks).then(function (errs) {
          var firstErr = errs.filter(Boolean)[0];
          if (firstErr) return { ok: false, error: firstErr };
          var jobs = [];
          if (newOpenPw) jobs.push(hashPassword(newOpenPw).then(function (h) { store.settings.openPasswordHash = h; sessionBackupPassword = newOpenPw;
            applyDefaultIdleLockOnFirstPassword(hadOpenPassword); }));
          if (newWipePw) jobs.push(hashPassword(newWipePw).then(function (h) { store.settings.wipePasswordHash = h; }));
          return Promise.all(jobs).then(function () {
            clearLoginGuard('admin');
            audit('settings', 'settings', null, 'تغيير باسوردات البرنامج',
              [newOpenPw ? 'باسورد الفتح' : '', newWipePw ? 'باسورد المسح' : '']
                .filter(Boolean).join(' و'));
            persist(); return { ok: true, state: getState() };
          });
        });
      }
      case 'saveVoucher': case 'saveTransfer': return Promise.resolve(saveVoucher(data.tx));
      case 'cancelVoucher': return Promise.resolve(cancelVoucher(data.id, { reason: data.reason }));
      case 'deleteMovement': return Promise.resolve(deleteMovement(data));
      case 'updateRetentionRelease': return Promise.resolve(updateRetentionRelease(data));
      case 'savePurchaseOrder': return Promise.resolve(savePurchaseOrder(data));
      case 'saveAccount': {
        var accItem = Logic.normalizeAccount(data.item || {}, data.placeHint);
        if (!String(accItem.name || '').trim())
          return Promise.resolve({ ok: false, error: 'اكتب اسم الحساب' });
        var existingAcc = store.accounts.find(function (x) { return x.id === accItem.id; });
        if (existingAcc && accItem.archived === undefined)
          accItem.archived = existingAcc.archived;
        accItem.openingBalance = Number(accItem.openingBalance || 0);
        if (!Number.isFinite(accItem.openingBalance))
          return Promise.resolve({ ok: false, error: 'رصيد أول مدة للحساب لازم يكون رقم صحيح' });
        if (closedThroughValue() &&
            money2(existingAcc && existingAcc.openingBalance) !== money2(accItem.openingBalance))
          return Promise.resolve({ ok: false, error: 'في فترة مقفلة لحد ' + closedThroughValue() +
            ' — رصيد أول مدة ما يتغيرش بأثر رجعي. افتح الفترة الأول' });
        if (!['cash', 'bank', 'wallet', 'check'].includes(accItem.type))
          return Promise.resolve({ ok: false, error: 'مكان الحساب مش معروف — اختار خزينة أو بنك أو محفظة أو شيكات تحت التحصيل' });
        if (existingAcc) {
          var accState = getStateInternal();
          var accUsed = (accState.transactions || []).some(function (t) {
              return (t.lines || []).some(function (l) { return l.accountId === existingAcc.id; }); }) ||
            (accState.advances || []).some(function (a) {
              return a.accountId === existingAcc.id ||
                (a.settlements || []).some(function (x) { return x.accountId === existingAcc.id; }); }) ||
            (accState.checks || []).some(function (c) { return c.accountId === existingAcc.id; }) ||
            (accState.guarantees || []).some(function (g) { return g.accountId === existingAcc.id; }) ||
            (accState.cashCounts || []).some(function (c) { return c.accountId === existingAcc.id; });
          if ((Logic.currencyCodeOf(existingAcc) !== Logic.currencyCodeOf(accItem) ||
               existingAcc.type !== accItem.type) &&
              (accUsed || money2(existingAcc.openingBalance) !== 0))
            return Promise.resolve({ ok: false, error: 'الحساب ده مستخدم أو له رصيد افتتاحي — تغيير عملته أو نوعه هيبوّظ القيود والسيولة بأثر رجعي. اعمل حساب جديد بالنوع والعملة الصح وسيب القديم زي ما هو' });
          if (accItem.active === false && existingAcc.active !== false &&
              Math.abs(Logic.accountBalance(accState, existingAcc.id)) > 0.005)
            return Promise.resolve({ ok: false, error: 'الحساب ده رصيده ' +
              Logic.fmt(Logic.accountBalance(accState, existingAcc.id)) +
              ' — ما ينفعش يتعطل وهو فيه فلوس عشان ما تختفيش من «معايا كام». صفّي رصيده الأول' });
        }
        auditSave('accounts', 'account', accItem,
          accItem.name + ' (' + Logic.currencyLabel(Logic.currencyCodeOf(accItem)) + ')');
        break;
      }
      case 'saveParty': {
        var pty = Object.assign({}, data.item || {});
        var existingParty = store.parties.find(function (x) { return x.id === pty.id; });
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
          Logic.mergeProtectedFields(existingParty, pty);
        if (!String(pty.name || '').trim())
          return Promise.resolve({ ok: false, error: 'اكتب الاسم الأول' });
        if (!['client', 'supplier', 'contractor', 'employee', 'worker', 'other'].includes(pty.kind))
          return Promise.resolve({ ok: false, error: 'نوع الجهة مش معروف' });
        pty.openingBalance = Number(pty.openingBalance || 0);
        if (!Number.isFinite(pty.openingBalance))
          return Promise.resolve({ ok: false, error: 'رصيد أول مدة للجهة لازم يكون رقم صحيح' });
        if (closedThroughValue() &&
            money2(existingParty && existingParty.openingBalance) !== money2(pty.openingBalance))
          return Promise.resolve({ ok: false, error: 'في فترة مقفلة لحد ' + closedThroughValue() +
            ' — رصيد أول مدة ما يتغيرش بأثر رجعي. افتح الفترة الأول' });
        if (existingParty && pty.archived === undefined) pty.archived = existingParty.archived;
        if (existingParty && existingParty.kind !== pty.kind) {
          var partyState = getStateInternal();
          var partyUsed = money2(existingParty.openingBalance) !== 0 ||
            (partyState.billings || []).some(function (b) { return b.partyId === pty.id; }) ||
            (partyState.transactions || []).some(function (t) {
              return (t.allocations || []).some(function (a) { return a.partyId === pty.id; }); }) ||
            (partyState.advances || []).some(function (a) { return a.partyId === pty.id; }) ||
            (partyState.checks || []).some(function (c) { return c.partyId === pty.id; }) ||
            (partyState.guarantees || []).some(function (g) { return g.partyId === pty.id; }) ||
            (partyState.labor || []).some(function (r) { return r.workerId === pty.id; }) ||
            (partyState.projects || []).some(function (pr) { return pr.clientId === pty.id; });
          if (partyUsed)
            return Promise.resolve({ ok: false, error: 'الجهة دي مستخدمة أو لها رصيد افتتاحي — تغيير نوعها هيقلب رصيدها وقيودها بأثر رجعي. اعمل جهة جديدة بالنوع الصح وسيب القديمة زي ما هي' });
        }
        if (typeof Logic !== 'undefined' && Logic.assignPartyCode)
          Logic.assignPartyCode(store.parties, pty); // كود ثابت فريد (EMP-0001…)
        auditSave('parties', 'party', pty, (pty.code ? pty.code + ' — ' : '') + pty.name);
        break;
      }
      case 'saveProject': {
        var prj = Object.assign({}, data.item || {});
        var existingProject = store.projects.find(function (x) { return x.id === prj.id; });
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
          Logic.mergeProtectedFields(existingProject, prj);
        if (!String(prj.name || '').trim())
          return Promise.resolve({ ok: false, error: 'اكتب اسم المشروع' });
        var rp = Number(prj.retentionPct || 0);
        if (!Number.isFinite(rp) || rp < 0 || rp > 100)
          return Promise.resolve({ ok: false, error: 'نسبة احتجاز المشروع لازم تكون بين صفر و100%' });
        prj.retentionPct = rp;
        prj.contractValue = Number(prj.contractValue || 0);
        if (!Number.isFinite(prj.contractValue) || prj.contractValue < 0)
          return Promise.resolve({ ok: false, error: 'قيمة تعاقد المشروع لازم تكون رقمًا صفرًا أو أكبر' });
        if ((prj.startDate && !Logic.isDateStr(prj.startDate)) ||
            (prj.endDate && !Logic.isDateStr(prj.endDate)))
          return Promise.resolve({ ok: false, error: 'تاريخ المشروع مش صحيح' });
        if (prj.clientId) {
          var clientErr = refError(getStateInternal(), 'parties', prj.clientId,
            'عميل المشروع', { existingId: existingProject && existingProject.clientId });
          if (clientErr) return Promise.resolve({ ok: false, error: clientErr });
        }
        if (existingProject && projectHasClosedActivity(getStateInternal(), prj.id)) {
          var hasBoq = store.boqItems.some(function (x) { return x.projectId === prj.id; });
          if ((!hasBoq && money2(existingProject.contractValue) !== money2(prj.contractValue)) ||
              money2(existingProject.retentionPct) !== money2(prj.retentionPct) ||
              (existingProject.clientId || null) !== (prj.clientId || null) ||
              (existingProject.startDate || '') !== (prj.startDate || ''))
            return Promise.resolve({ ok: false, error: 'المشروع ده له نشاط في فترة مقفلة — قيمة التعاقد والاحتجاز والعميل وتاريخ البداية ما يتغيروش بأثر رجعي. افتح الفترة الأول' });
        }
        if (existingProject && prj.archived === undefined) prj.archived = existingProject.archived;
        if (existingProject &&
            store.boqItems.some(function (x) { return x.projectId === prj.id; }) &&
            money2(prj.contractValue) !== money2(Logic.boqTotal(getStateInternal(), prj.id)))
          return Promise.resolve({ ok: false, error: 'قيمة عقد المشروع ده جاية من المقايسة وأوامر التغيير المعتمدة (' +
            Logic.fmt(Logic.boqTotal(getStateInternal(), prj.id)) +
            ' جنيه) — عدّل بنود المقايسة أو اعمل أمر تغيير بدل ما تكتب قيمة يدوية هتتلغي' });
        if (!store.boqItems.some(function (x) { return x.projectId === prj.id; }))
          prj.manualContractValue = prj.contractValue;
        else if (existingProject && existingProject.manualContractValue != null)
          prj.manualContractValue = existingProject.manualContractValue;
        auditSave('projects', 'project', prj, prj.name);
        syncProjectValue(prj.id);
        break;
      }
      case 'saveBilling': {
        var bil = Object.assign({}, data.item || {});
        var existingBil = store.billings.find(function (x) { return x.id === bil.id; });
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
          Logic.mergeProtectedFields(existingBil, bil);
        bil.legacyPaidBaseline = existingBil ? billingBaselineOf(existingBil) : 0;
        bil.paidBaseline = bil.legacyPaidBaseline;
        delete bil.paid;
        if ((existingBil && existingBil.source === 'goods_receipt') ||
            bil.source === 'goods_receipt')
          return Promise.resolve({ ok: false, error: 'ده مستحق استلام مواد مربوط بالمخزن — ما يتعدلش من هنا عشان ما يختلفش عن إذن الاستلام ورصيد المخزن. الدفع عليه بسند صرف على المورد مربوط بالاستلام' });
        var bperr = periodError(bil.date, existingBil ? 'تعديل مستخلص' : 'تسجيل مستخلص') ||
          (existingBil ? periodError(existingBil.date, 'تعديل مستخلص') : null);
        if (bperr) return Promise.resolve({ ok: false, error: bperr });
        if (data.item && data.item.retentionPct !== undefined &&
            Number(data.item.retentionPct || 0) === 0 &&
            data.item.retention === undefined) bil.retention = 0;
        var prepared = Logic.prepareBilling(getStateInternal(), bil);
        if (prepared.error) return Promise.resolve({ ok: false, error: prepared.error });
        var billingRefErr = validateBillingRefs(prepared.item, getStateInternal(), existingBil);
        if (billingRefErr) return Promise.resolve({ ok: false, error: billingRefErr });
        prepared.item.legacyPaidBaseline = bil.legacyPaidBaseline;
        prepared.item.paidBaseline = bil.legacyPaidBaseline;
        prepared.item.paid = billingPaidTotal(getStateInternal(), prepared.item);
        if (prepared.item.status !== 'rejected')
          prepared.item.status = Logic.billingStatusOf(getStateInternal(), prepared.item);
        if (existingBil && Logic.resetBillingApprovalOnFinancialEdit)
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
        var existingApproval = store.billings.find(function (x) {
          return x.id === data.id; });
        var applied = Logic.applyBillingApproval(existingApproval,
          data.status, actorName(), new Date().toISOString(), data.note);
        if (applied.error)
          return Promise.resolve({ ok: false, error: applied.error });
        saveItem('billings', applied.item);
        audit('billing_approval', 'billing', applied.item.id,
          (applied.item.number || 'مستخلص') + ' — اعتماد: ' +
            Logic.BILLING_APPROVAL_STATUS[applied.from] + ' ← ' +
            Logic.BILLING_APPROVAL_STATUS[applied.to],
          data.note ? String(data.note).trim() : '');
        return Promise.resolve({ ok: true, state: getState() });
      }
      case 'saveBoqItem': return Promise.resolve(saveBoqItem(data.item));
      case 'deleteBoqItem': return Promise.resolve(deleteBoqItem(data.id));
      case 'saveChangeOrder': return Promise.resolve(saveChangeOrder(data.item));
      case 'deleteChangeOrder': return Promise.resolve(deleteChangeOrder(data.id));
      case 'releaseRetention': return Promise.resolve(releaseRetention(data));
      case 'saveMaterial': return Promise.resolve(saveMaterial(data.item));
      case 'saveStockMove': return Promise.resolve(saveStockMove(data.item));
      case 'savePurchaseRequest': return Promise.resolve(savePurchaseRequest(data.item));
      case 'purchaseRequestStatus': return Promise.resolve(purchaseRequestStatus(data));
      case 'saveQuotation': return Promise.resolve(saveQuotation(data.item));
      case 'selectQuotation': return Promise.resolve(selectQuotation(data));
      case 'createPurchaseOrder': return Promise.resolve(createPurchaseOrder(data));
      case 'cancelPurchaseOrder': return Promise.resolve(cancelPurchaseOrder(data));
      case 'saveGoodsReceipt': return Promise.resolve(saveGoodsReceipt(data.item));
      case 'saveCheck': {
        var chk = Object.assign({}, data.item || {});
        var existingChk = store.checks.find(function (x) { return x.id === chk.id; });
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
          Logic.mergeProtectedFields(existingChk, chk);
        if (existingChk) {
          chk.statusHistory = existingChk.statusHistory || [];
          chk.postedTxId = existingChk.postedTxId || null;
          chk.postedDate = existingChk.postedDate || null;
          if (chk.status === undefined) chk.status = existingChk.status;
        }
        chk.billingId = chk.billingId || null;
        var perrChk = Logic.postedEditError(getStateInternal(), 'checks', existingChk, chk);
        if (perrChk) return Promise.resolve({ ok: false, error: perrChk });
        var cperr = periodError(chk.issueDate, existingChk ? 'تعديل شيك' : 'تسجيل شيك') ||
          (existingChk ? periodError(existingChk.issueDate, 'تعديل شيك') : null);
        if (cperr) return Promise.resolve({ ok: false, error: cperr });
        var checkErr = validateCheckItem(chk, getStateInternal(), existingChk);
        if (checkErr) return Promise.resolve({ ok: false, error: checkErr });
        auditSave('checks', 'check', chk, 'شيك ' + (chk.checkNo || ''));
        break;
      }
      case 'checkStatus': {
        var check = store.checks.find(function (c) { return c.id === data.id; });
        if (!check) return Promise.resolve({ ok: false, error: 'الشيك غير موجود' });
        if (typeof Logic !== 'undefined' && Logic.isPosted) {
          if (data.status === 'cleared' && check.status !== 'cleared' &&
              !Logic.isPosted(getStateInternal(), 'check', check.id))
            return Promise.resolve({ ok: false, error: 'تحصيل/صرف الشيك بيتم بزر «ترحيل» عشان الفلوس تتحرك فعلًا في الخزينة/البنك' });
          if (check.status === 'cleared' && data.status !== 'cleared' &&
              Logic.isPosted(getStateInternal(), 'check', check.id))
            return Promise.resolve({ ok: false, error: 'الشيك ده اترحّل خلاص — إلغِ سند الترحيل الأول لو عايز ترجّع حالته' });
        }
        if (!['pending', 'under_collection', 'cleared', 'bounced', 'cancelled'].includes(data.status))
          return Promise.resolve({ ok: false, error: 'حالة الشيك مش معروفة' });
        var checkStatusPerr = periodError(check.issueDate, 'تغيير حالة شيك');
        if (checkStatusPerr) return Promise.resolve({ ok: false, error: checkStatusPerr });
        check.status = data.status;
        check.statusHistory = (check.statusHistory || []).concat([{ status: data.status, date: Logic.localDate() }]);
        saveItem('checks', check);
        audit('update', 'check', check.id, 'شيك ' + (check.checkNo || ''),
          'الحالة بقت: ' + data.status);
        break;
      }
      case 'saveAdvance': {
        var rawAdv = data.item || {};
        var existingAdv = rawAdv.id
          ? store.advances.find(function (x) { return x.id === rawAdv.id; }) : null;
        var preparedAdv = prepareAdvanceItem(rawAdv, getStateInternal(), existingAdv, data);
        if (preparedAdv.error) return Promise.resolve({ ok: false, error: preparedAdv.error });
        var adv = preparedAdv.item;
        var aperr = periodError(adv.date, existingAdv ? 'تعديل سلفة / عهدة' : 'تسجيل سلفة / عهدة') ||
          (existingAdv ? periodError(existingAdv.date, 'تعديل سلفة / عهدة') : null);
        if (aperr) return Promise.resolve({ ok: false, error: aperr });
        if (!adv.voucherNo || store.advances.some(function (x) {
            return x.id !== adv.id && x.voucherNo === adv.voucherNo; }))
          adv.voucherNo = Logic.nextAdvanceNo(store.advances);
        auditSave('advances', 'advance', adv,
          'سلفة / عهدة ' + adv.voucherNo + ' — ' + Logic.fmt(adv.amount) + ' جنيه');
        syncBillingPaidFields(((existingAdv && existingAdv.settlements) || [])
          .concat(adv.settlements || [])
          .map(function (x) { return x && x.billingId; }));
        break;
      }
      case 'saveBudget': {
        var bud = data.item || {};
        var budErr = Logic.validateBudgetItem(getStateInternal(), bud);
        if (budErr) return Promise.resolve({ ok: false, error: budErr });
        bud.category = String(bud.category).trim();
        bud.planned = Number(bud.planned);
        bud.notes = String(bud.notes || '').trim();
        var existingBud = store.budgets.find(function (x) { return x.id === bud.id; });
        var budgetRefErr = refError(getStateInternal(), 'projects', bud.projectId,
          'مشروع بند الخطة', { existingId: existingBud && existingBud.projectId });
        if (budgetRefErr) return Promise.resolve({ ok: false, error: budgetRefErr });
        if ((!existingBud || money2(existingBud.planned) !== money2(bud.planned) ||
             existingBud.projectId !== bud.projectId || existingBud.category !== bud.category) &&
            (projectHasClosedActivity(getStateInternal(), bud.projectId) ||
             (existingBud && projectHasClosedActivity(getStateInternal(), existingBud.projectId))))
          return Promise.resolve({ ok: false, error: 'المشروع ده له نشاط في فترة مقفلة — بند الخطة ما يتغيرش بأثر رجعي. افتح الفترة الأول' });
        auditSave('budgets', 'budget', bud,
          'خطة تكلفة: ' + bud.category + ' — ' + Logic.fmt(bud.planned) + ' جنيه'
          + (existingBud ? ' (كانت ' + Logic.fmt(existingBud.planned) + ')' : ''));
        break;
      }
      case 'deleteBudget': return Promise.resolve(deleteBudget(data.id));
      case 'saveGuarantee': {
        var gua = Object.assign({}, data.item || {});
        var existingGua = store.guarantees.find(function (x) { return x.id === gua.id; });
        Logic.mergeProtectedFields(existingGua, gua);
        gua.amount = Number(gua.amount);
        gua.coverAmount = Number(gua.coverAmount != null ? gua.coverAmount : gua.cover || 0);
        gua.cover = gua.coverAmount;
        gua.commission = Number(gua.commission || 0);
        gua.guaranteeCashPosted = gua.guaranteeCashPosted === true;
        gua.status = String(gua.status || 'ساري').trim() || 'ساري';
        if (gua.guaranteeCashPosted && !gua.accountId)
          return Promise.resolve({ ok: false, error: 'اختار البنك / الخزينة اللي اتخصم منها غطاء وعمولة خطاب الضمان، أو شيل علامة «الغطاء اتخصم فعلًا» لو ده تسجيل متابعة بس' });
        if (gua.coverAmount > gua.amount)
          return Promise.resolve({ ok: false, error: 'غطاء خطاب الضمان أكبر من مبلغ الضمان نفسه — راجع الأرقام' });
        if (!Number.isFinite(gua.amount) || gua.amount <= 0)
          return Promise.resolve({ ok: false, error: 'مبلغ خطاب الضمان لازم يكون أكبر من صفر' });
        if (!Number.isFinite(gua.coverAmount) || gua.coverAmount < 0 ||
            !Number.isFinite(gua.commission) || gua.commission < 0)
          return Promise.resolve({ ok: false, error: 'غطاء وعمولة خطاب الضمان لازم يكونوا أرقامًا صفرًا أو أكبر' });
        if ((gua.issueDate && !Logic.isDateStr(gua.issueDate)) ||
            (gua.expiryDate && !Logic.isDateStr(gua.expiryDate)))
          return Promise.resolve({ ok: false, error: 'تاريخ خطاب الضمان مش صحيح' });
        if (gua.issueDate && gua.expiryDate && gua.expiryDate < gua.issueDate)
          return Promise.resolve({ ok: false, error: 'تاريخ انتهاء خطاب الضمان قبل تاريخ إصداره' });
        var gperr = periodError(gua.issueDate || Logic.localDate(),
            existingGua ? 'تعديل خطاب ضمان' : 'تسجيل خطاب ضمان') ||
          (existingGua && existingGua.issueDate
            ? periodError(existingGua.issueDate, 'تعديل خطاب ضمان') : null);
        if (gperr) return Promise.resolve({ ok: false, error: gperr });
        var guaState = getStateInternal();
        var guaRefErr =
          (gua.projectId ? refError(guaState, 'projects', gua.projectId,
            'مشروع خطاب الضمان', { existingId: existingGua && existingGua.projectId }) : null) ||
          (gua.partyId ? refError(guaState, 'parties', gua.partyId,
            'جهة خطاب الضمان', { existingId: existingGua && existingGua.partyId }) : null) ||
          (gua.accountId ? refError(guaState, 'accounts', gua.accountId,
            'حساب خطاب الضمان', { existingId: existingGua && existingGua.accountId,
              activeAccount: true }) : null);
        if (guaRefErr) return Promise.resolve({ ok: false, error: guaRefErr });
        if (existingGua && gua.projectId &&
            projectHasClosedActivity(guaState, gua.projectId) &&
            (money2(existingGua.amount) !== money2(gua.amount) ||
             money2(existingGua.coverAmount != null ? existingGua.coverAmount : existingGua.cover) !== money2(gua.coverAmount) ||
             money2(existingGua.commission) !== money2(gua.commission) ||
             (existingGua.issueDate || '') !== (gua.issueDate || '') ||
             (existingGua.expiryDate || '') !== (gua.expiryDate || '')))
          return Promise.resolve({ ok: false, error: 'المشروع ده له نشاط في فترة مقفلة — مبلغ وغطاء وعمولة وتواريخ خطاب الضمان ما يتغيروش بأثر رجعي. افتح الفترة الأول' });
        auditSave('guarantees', 'guarantee', gua, 'خطاب ضمان ' + (gua.kind || ''));
        break;
      }
      case 'saveRecurring': {
        var rec = Object.assign({}, data.item || {});
        var existingRec = store.recurring.find(function (x) { return x.id === rec.id; });
        Logic.mergeProtectedFields(existingRec, rec);
        if (existingRec) {
          rec.postedPeriods = existingRec.postedPeriods || [];
          rec.postedTxId = existingRec.postedTxId || null;
          rec.postedDate = existingRec.postedDate || null;
          rec.lastPosted = existingRec.lastPosted || null;
        }
        rec.amount = Number(rec.amount);
        rec.day = Number(rec.dayOfMonth || rec.day || 1);
        rec.dayOfMonth = rec.day;
        if (rec.startDate && !Logic.isDateStr(rec.startDate))
          return Promise.resolve({ ok: false, error: 'تاريخ بداية المصروف المتكرر مش صحيح' });
        if (rec.startDate) rec.startPeriod = String(rec.startDate).slice(0, 7);
        else if (rec.startPeriod && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(rec.startPeriod)))
          return Promise.resolve({ ok: false, error: 'شهر بداية المصروف المتكرر مش صحيح' });
        var recPostedErr = Logic.postedEditError(getStateInternal(), 'recurring', existingRec, rec);
        if (recPostedErr) return Promise.resolve({ ok: false, error: recPostedErr });
        if (rec.partyId) {
          var recPartyErr = refError(getStateInternal(), 'parties', rec.partyId,
            'جهة المصروف المتكرر', { existingId: existingRec && existingRec.partyId });
          if (recPartyErr) return Promise.resolve({ ok: false, error: recPartyErr });
        }
        if (!String(rec.name || '').trim())
          return Promise.resolve({ ok: false, error: 'اكتب اسم المصروف المتكرر' });
        if (!Number.isFinite(rec.amount) || rec.amount <= 0)
          return Promise.resolve({ ok: false, error: 'مبلغ المصروف المتكرر لازم يكون أكبر من صفر' });
        if (!Number.isInteger(rec.day) || rec.day < 1 || rec.day > 31)
          return Promise.resolve({ ok: false, error: 'يوم المصروف المتكرر لازم يكون من 1 ل31' });
        if (rec.projectId) {
          var recRefErr = refError(getStateInternal(), 'projects', rec.projectId,
            'مشروع المصروف المتكرر', { existingId: existingRec && existingRec.projectId });
          if (recRefErr) return Promise.resolve({ ok: false, error: recRefErr });
        }
        if (existingRec && (existingRec.postedPeriods || []).length &&
            closedThroughValue() &&
            (money2(existingRec.amount) !== money2(rec.amount) ||
             (existingRec.category || '') !== (rec.category || '') ||
             (existingRec.projectId || null) !== (rec.projectId || null) ||
             Number(existingRec.day || existingRec.dayOfMonth || 1) !== rec.day) &&
            (existingRec.postedPeriods || []).some(function (p) {
              return String(p) <= String(closedThroughValue()).slice(0, 7); }))
          return Promise.resolve({ ok: false, error: 'المصروف المتكرر ده اترحّل في فترة مقفلة — مبلغه وبنده ومشروعه ويومه ما يتغيروش بأثر رجعي' });
        auditSave('recurring', 'recurring', rec, 'مصروف متكرر: ' + (rec.name || ''));
        break;
      }
      case 'saveLabor': {
        var lab = Object.assign({}, data.item || {});
        var existingLab = store.labor.find(function (x) { return x.id === lab.id; });
        Logic.mergeProtectedFields(existingLab, lab);
        var perrLab = Logic.postedEditError(getStateInternal(), 'labor', existingLab, lab);
        if (perrLab) return Promise.resolve({ ok: false, error: perrLab });
        if (existingLab) {
          lab.status = existingLab.status;
          lab.postedTxId = existingLab.postedTxId || null;
          lab.postedDate = existingLab.postedDate || null;
        } else if (lab.status === 'paid') {
          return Promise.resolve({ ok: false, error: 'يومية العمال بتتسجل مستحقة الأول، والدفع بترحيلها لسند صرف' });
        }
        var lperr = periodError(lab.date, existingLab ? 'تعديل يومية عمال' : 'تسجيل يومية عمال') ||
          (existingLab ? periodError(existingLab.date, 'تعديل يومية عمال') : null);
        if (lperr) return Promise.resolve({ ok: false, error: lperr });
        if (!Logic.isDateStr(lab.date || ''))
          return Promise.resolve({ ok: false, error: 'تاريخ يومية العمال مش صحيح' });
        var labProjectErr = refError(getStateInternal(), 'projects', lab.projectId,
          'مشروع يومية العمال', { existingId: existingLab && existingLab.projectId });
        if (labProjectErr) return Promise.resolve({ ok: false, error: labProjectErr });
        lab.workers = Number(lab.workers || 0);
        lab.dailyWage = Number(lab.dailyWage || 0);
        lab.advances = Number(lab.advances || 0);
        if (!Number.isFinite(lab.workers) || lab.workers < 0 ||
            !Number.isFinite(lab.dailyWage) || lab.dailyWage < 0 ||
            !Number.isFinite(lab.advances) || lab.advances < 0)
          return Promise.resolve({ ok: false, error: 'عدد العمال والأجر والسلف لازم يكونوا أرقامًا صفرًا أو أكبر' });
        if (lab.workers * lab.dailyWage <= 0)
          return Promise.resolve({ ok: false, error: 'إجمالي يومية العمال لازم يكون أكبر من صفر' });
        if (lab.advances > lab.workers * lab.dailyWage)
          return Promise.resolve({ ok: false, error: 'سلف يومية العمال أكبر من إجمالي اليومية' });
        lab.boqItemId = lab.boqItemId || null;
        var laborBoqErr = Logic.boqItemRefError(getStateInternal(),
          lab.projectId, lab.boqItemId, 'بند مقايسة اليومية');
        if (laborBoqErr)
          return Promise.resolve({ ok: false, error: laborBoqErr });
        if (lab.workerId) {
          var labWorkerErr = refError(getStateInternal(), 'parties', lab.workerId,
            'عامل اليومية', { existingId: existingLab && existingLab.workerId });
          if (labWorkerErr) return Promise.resolve({ ok: false, error: labWorkerErr });
        }
        if (!lab.id) lab.id = uid('lab');
        var laborSync = Logic.planLaborAdvanceSync(getStateInternal(), lab, existingLab);
        if (laborSync.error) return Promise.resolve({ ok: false, error: laborSync.error });
        Object.assign(lab, laborSync.item);
        laborSync.advances.forEach(function (adv) { saveItem('advances', adv); });
        auditSave('labor', 'labor', lab, 'يومية عمال ' + (lab.date || ''));
        break;
      }
      case 'saveCashCount': {
        var cash = Object.assign({}, data.item || {});
        var existingCash = store.cashCounts.find(function (x) { return x.id === cash.id; });
        if (!Logic.isDateStr(cash.date || ''))
          return Promise.resolve({ ok: false, error: 'تاريخ جرد الخزينة مش صحيح' });
        var cashPerr = periodError(cash.date, existingCash ? 'تعديل جرد خزينة' : 'تسجيل جرد خزينة') ||
          (existingCash ? periodError(existingCash.date, 'تعديل جرد خزينة') : null);
        if (cashPerr) return Promise.resolve({ ok: false, error: cashPerr });
        var cashAccountErr = refError(getStateInternal(), 'accounts', cash.accountId,
          'حساب جرد الخزينة', { existingId: existingCash && existingCash.accountId });
        if (cashAccountErr) return Promise.resolve({ ok: false, error: cashAccountErr });
        var denominations = cash.denominations && typeof cash.denominations === 'object'
          ? cash.denominations : {};
        for (var denom of Object.keys(denominations)) {
          var c = Number(denominations[denom]);
          if (!(denom === 'coins' || Logic.DENOMINATIONS.includes(Number(denom))) ||
              !Number.isFinite(c) || c < 0)
            return Promise.resolve({ ok: false, error: 'فئات جرد الخزينة لازم تكون أرقامًا صحيحة' });
        }
        cash.counted = Logic.countCash(denominations);
        cash.total = cash.counted;
        cash.bookBalance = Logic.accountStatement(getStateInternal(),
          cash.accountId, { to: cash.date }).closing;
        cash.diff = money2(cash.counted - cash.bookBalance);
        auditSave('cashCounts', 'cashCount', cash, 'جرد خزينة');
        break;
      }
      case 'saveSettings': {
        var s = data.settings || {};
        var before = getStateInternal().settings;
        if (s.taxRates) {
          for (var taxKey of Object.keys(s.taxRates)) {
            var taxRate = Number(s.taxRates[taxKey]);
            if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100)
              return Promise.resolve({ ok: false, error: 'نسبة الضريبة «' + taxKey + '» لازم تكون بين صفر و100' });
          }
        }
        if (s.fxRates) {
          for (var fxKey of Object.keys(s.fxRates)) {
            var fxRate = Number(s.fxRates[fxKey]);
            if (!Number.isFinite(fxRate) || fxRate <= 0)
              return Promise.resolve({ ok: false, error: 'سعر تحويل «' + fxKey + '» لازم يكون أكبر من صفر' });
          }
        }
        if (s.idleLockMinutes != null &&
            (!Number.isFinite(Number(s.idleLockMinutes)) || Number(s.idleLockMinutes) < 0))
          return Promise.resolve({ ok: false, error: 'مدة القفل التلقائي لازم تكون صفرًا أو أكبر' });
        if (s.backupSchedule && s.backupSchedule.mode &&
            !Logic.BACKUP_SCHEDULE_MODES.includes(s.backupSchedule.mode))
          return Promise.resolve({ ok: false, error: 'وضع جدولة النسخ الاحتياطي مش معروف' });
        if (s.backupSetupState != null &&
            ['pending', 'configured', 'skipped']
              .indexOf(String(s.backupSetupState)) < 0)
          return Promise.resolve({ ok: false, error: 'حالة إعداد النسخ الاحتياطي مش معروفة' });
        if (s.companyName != null) store.settings.companyName = s.companyName;
        if (s.taxRates) store.settings.taxRates = s.taxRates;
        if (s.idleLockMinutes != null) {
          if (Number(s.idleLockMinutes) !== Number(before.idleLockMinutes || 0))
            store.settings.idleLockConfigured = true;
          store.settings.idleLockMinutes = Number(s.idleLockMinutes);
        }
        if (s.actorName != null) store.settings.actorName = String(s.actorName).trim();
        if (s.backupSchedule) store.settings.backupSchedule = {
          mode: Logic.BACKUP_SCHEDULE_MODES.includes(s.backupSchedule.mode)
            ? s.backupSchedule.mode : 'off',
          folder: String(s.backupSchedule.folder || ''),
          keep: Logic.normalizeBackupKeep(s.backupSchedule.keep),
          encrypt: s.backupSchedule.encrypt !== false
        };
        if (s.backupSetupState != null)
          store.settings.backupSetupState = String(s.backupSetupState);
        if (s.fxRates) {
          store.settings.fxRates = s.fxRates;
          var prevStamps = before.fxRatesUpdatedAt || {};
          var stamps = {};
          Object.keys(s.fxRates).forEach(function (key) {
            stamps[key] = Number((before.fxRates || {})[key]) ===
                Number(s.fxRates[key]) && prevStamps[key]
              ? prevStamps[key] : Logic.localDate();
          });
          store.settings.fxRatesUpdatedAt = stamps;
        }
        if (s.uiZoom != null) store.settings.uiZoom = Logic.normalizeUiZoom(s.uiZoom);
        if (s.uiFont != null) store.settings.uiFont = Logic.normalizeUiFont(s.uiFont);
        if (s.uiLang != null) store.settings.uiLang = Logic.normalizeUiLang(s.uiLang);
        if (s.uiMode != null) { store.settings.uiMode = Logic.normalizeUiMode(s.uiMode); store.settings.uiModeNoticeSeen = true; }
        if (s.uiModeNoticeSeen != null) store.settings.uiModeNoticeSeen = Logic.normalizeUiModeNoticeSeen(s.uiModeNoticeSeen);
        if (s.networkUiEnabled != null) store.settings.networkUiEnabled = Logic.normalizeNetworkUiEnabled(s.networkUiEnabled);
        if (s.deliveryAlertDays != null) store.settings.deliveryAlertDays = Logic.normalizeDeliveryAlertDays(s.deliveryAlertDays);
        var changed = [];
        if (s.taxRates && JSON.stringify(s.taxRates) !== JSON.stringify(before.taxRates))
          changed.push('نسب الضرائب');
        if (s.backupSchedule &&
            JSON.stringify(s.backupSchedule) !== JSON.stringify(before.backupSchedule))
          changed.push('جدولة النسخ الاحتياطي');
        if (s.fxRates && JSON.stringify(s.fxRates) !== JSON.stringify(before.fxRates))
          changed.push('أسعار تحويل العملات المعلنة');
        if (s.actorName != null && String(s.actorName).trim() !== (before.actorName || ''))
          changed.push('اسم المستخدم');
        if (changed.length)
          audit('settings', 'settings', null, 'تعديل إعدادات حساسة', changed.join('، '));
        break;
      }
      case 'archiveItem': return Promise.resolve(archiveItem(data.table, data.id, data.archived));
      case 'deleteItem': return Promise.resolve(deleteItem(data.table, data.id));
      case 'postCheck': return Promise.resolve(postCheck(data));
      case 'postLabor': return Promise.resolve(postLabor(data));
      case 'postRecurring': return Promise.resolve(postRecurring(data));
      case 'addAttachment': return Promise.resolve(addAttachment(data));
      case 'openAttachment': return Promise.resolve(openAttachment(data.id));
      case 'deleteAttachment': return Promise.resolve(deleteAttachment(data.id));
      case 'closePeriod': return closePeriod(data);
      case 'openPeriod': return openPeriod(data);
      case 'saveOpeningEntry': return Promise.resolve(saveOpeningEntry(data.item));
      case 'deleteOpeningEntry': return Promise.resolve(deleteOpeningEntry(data.id));
      case 'saveChartAccount': return Promise.resolve(saveChartAccount(data.item));
      case 'deleteChartAccount': return Promise.resolve(deleteChartAccount(data.code));
      case 'saveManualEntry': return Promise.resolve(saveManualEntry(data.item));
      case 'deleteManualEntry': return Promise.resolve(deleteManualEntry(data.id));
      case 'runScheduledBackup': return Promise.resolve(runScheduledBackupIfDue({ force: !!data.force, password: data.password }));
      case 'chooseBackupFolder': return Promise.resolve({ ok: false,
        error: 'نسخة المتصفح ما تقدرش تختار مجلد — النسخة المجدولة بتنزل كملف في مجلد التنزيلات' });
      case 'wipeAll': return wipeAll(data.wipePassword);
      case 'exportBackup': {
        var exp = exportBackup();
        store.settings.lastBackupAt = new Date().toISOString();
        store.settings.lastExternalBackupAt = store.settings.lastBackupAt;
        store.settings.lastExternalBackupEncrypted = false;
        audit('backup', 'backup', null, 'تنزيل نسخة احتياطية', PLAIN_BACKUP_WARNING);
        persist();
        exp.state = getState();
        return Promise.resolve(exp);
      }
      case 'exportEncryptedBackup':
        return encryptBackupJson(exportBackup().json, data.password).then(function (enc) {
          if (!enc.ok) return enc;
          store.settings.lastBackupAt = new Date().toISOString();
          store.settings.lastExternalBackupAt = store.settings.lastBackupAt;
          store.settings.lastExternalBackupEncrypted = true;
          audit('backup', 'backup', null, 'تنزيل نسخة احتياطية مشفرة بباسورد', '');
          persist();
          enc.state = getState();
          return enc;
        });
      case 'importBackup': return Promise.resolve(importBackup(data.json, data.password));
      case 'importParties': return Promise.resolve(importParties(data));
      case 'importBudgets': return Promise.resolve(importBudgets(data));
      case 'importChartAccounts': return Promise.resolve(importChartAccounts(data));
      case 'runIntegrityCheck': {
        var fullIntegrity = Logic.dataIntegrityCheck(getStateInternal());
        store.settings.lastIntegrityCheck =
          Logic.integrityStatusForUser(fullIntegrity, false);
        persist();
        var integrityUser = currentUser();
        var canIntegrityDetails = !integrityUser ||
          integrityUser.role === 'admin' ||
          userCanLocal(integrityUser, 'accountant', 'view');
        return Promise.resolve({ ok: true,
          integrity: Logic.integrityStatusForUser(fullIntegrity,
            canIntegrityDetails),
          state: getState() });
      }
      case 'checkForUpdates': return checkForUpdates();
      case 'openExternal': {
        var extUrl = String(data.url || '');
        var extOk = false;
        try {
          var parsedUrl = new URL(extUrl);
          extOk = parsedUrl.protocol === 'https:' &&
            (parsedUrl.hostname === 'github.com' ||
             parsedUrl.hostname.endsWith('.github.com'));
        } catch (e) { extOk = false; }
        if (!extOk)
          return Promise.resolve({ ok: false,
            error: 'الرابط الخارجي المسموح هو GitHub بس' });
        if (typeof window !== 'undefined' && window.open)
          window.open(extUrl, '_blank', 'noopener');
        return Promise.resolve({ ok: true });
      }
      case 'recordPrint': return Promise.resolve(recordPrint(data));
      case 'recordExport': return Promise.resolve(recordExport(data));
      case 'manualBackup': {
        if (data.password) {
          var manualPwErr = passwordPolicyErrorLocal(data.password,
            'باسورد النسخة المشفرة');
          if (manualPwErr)
            return Promise.resolve({ ok: false, error: manualPwErr });
        }
        var manualPassword = data.password ||
          (Logic.backupScheduleOf(store.settings).encrypt &&
           sessionBackupPassword ? sessionBackupPassword : '');
        var manualExported = exportBackup();
        var manualResult = manualPassword
          ? encryptBackupJson(manualExported.json, manualPassword, !data.password)
              .then(function (enc) {
                if (!enc.ok) return enc;
                var doneEnc = downloadBackupJson(enc.json, 'يدوي', true);
                doneEnc.orphanedAttachments =
                  manualExported.orphanedAttachments || 0;
                return doneEnc;
              })
          : safetyDownload('يدوي', null);
        var finishManual = function (done) {
          if (!done || !done.ok)
            return { ok: false, error: 'ما قدرتش أنزّل ملف النسخة الاحتياطية' };
          store.settings.lastBackupAt = new Date().toISOString();
          store.settings.lastExternalBackupAt = store.settings.lastBackupAt;
          store.settings.lastExternalBackupEncrypted = !!done.encrypted;
          audit('backup', 'backup', null, 'نسخة أمان يدوية',
            done.name + (done.encrypted ? ' — مشفرة بباسورد'
              : ' — ' + PLAIN_BACKUP_WARNING));
          persist();
          return { ok: true, backupName: done.name,
            encrypted: !!done.encrypted, warning: done.warning || '',
            orphanedAttachments: done.orphanedAttachments || 0,
            state: getState() };
        };
        return manualResult && typeof manualResult.then === 'function'
          ? manualResult.then(finishManual)
          : Promise.resolve(finishManual(manualResult));
      }
      case 'seedDemo': {
        var hasData = TABLES.some(function (t) {
          return t !== 'auditLog' && store[t].length; }) || store.journal.length > 0;
        if (hasData) return Promise.resolve({ ok: false, error: 'البيانات التجريبية ما تنفعش فوق بيانات موجودة فعلًا — ما اتغيرش حاجة' });
        seedDemo();
        if (typeof Logic !== 'undefined' && Logic.ensurePartyCodes)
          Logic.ensurePartyCodes(store.parties);
        break;
      }
      default: return Promise.resolve({ ok: false, error: 'أكشن غير معروف: ' + action });
    }
    persist();
    return Promise.resolve({ ok: true, state: getState() });
  }

  /* 26.2.2/26.2.3: نفس معرف الإرسال لا ينفذ الحفظ مرتين، حتى
   * بعد إعادة فتح الصفحة. كتابة التخزين مؤجلة طول تنفيذ
   * العملية، ثم تُكتب العملية وسجل منع التكرار في persist()
   * واحدة فعلًا؛ فشلها يعني أن القرص لم يتغير، فيرجع بالذاكرة
   * لما قبل العملية وتكون رسالة الإلغاء صادقة. الحفظات
   * المعرّفة متسلسلة في طابور حتى لا تتداخل كتاباتها المؤجلة.
   * حدّ صريح: الحماية بنفس المعرف فقط؛ كتابة السند من جديد
   * بعد إعادة الفتح تأخذ معرفًا جديدًا، وحمايتها تحذير
   * التكرار (نفس الرقم/المورد أو سند مطابق) لا هذا السجل. */
  var submissionQueue = Promise.resolve();
  async function handle(action, data) {
    data = data || {};
    load();
    var submissionId = String(data.clientSubmissionId || '').trim();
    if (!submissionId || IDEMPOTENT_SAVE_ACTIONS.indexOf(action) < 0)
      return handleInternal(action, data);
    if (submissionId.length > 128)
      return { ok: false,
        error: 'معرف عملية الحفظ غير صالح — حدّث الشاشة وحاول تاني' };
    var key = String(currentUserId || 'none') + '|' + action + '|' + submissionId;
    var fingerprint = await submissionFingerprint(action, data);
    pruneCompletedSubmissions();
    var completed = store.completedSubmissions[key];
    if (completed) {
      if (completed.fingerprint !== fingerprint)
        return { ok: false,
          error: 'معرف عملية الحفظ ده اتستخدم قبل كده لبيانات مختلفة — حدّث الشاشة وحاول تاني' };
      var replay = cloneJson(completed.result);
      var hadState = !!replay.__hasState;
      delete replay.__hasState;
      replay.duplicateSubmission = true;
      if (hadState) replay.state = getState();
      return replay;
    }
    var active = activeSubmissions.get(key);
    if (active) {
      if (active.fingerprint !== fingerprint)
        return { ok: false,
          error: 'معرف عملية الحفظ ده اتستخدم قبل كده لبيانات مختلفة — حدّث الشاشة وحاول تاني' };
      return active.promise.then(function (result) {
        var copy = cloneJson(result || { ok: true });
        copy.duplicateSubmission = true;
        if (copy.state) copy.state = getState();
        return copy;
      });
    }
    var execute = function () {
      /* لو الحفظ كان واقفًا والمساحة اتفضّت برا البرنامج،
       * المحاولة الحقيقية دي ترفع المنع قبل ما نبدأ التأجيل. */
      if (store.__persistFailed) persist();
      var before = snapshotStore();
      persistDeferDepth += 1;
      persistDeferredDirty = false;
      var settle = function (rawResult) {
        persistDeferDepth -= 1;
        var result = enrichSubmissionResult(rawResult, action, data);
        activeSubmissions.delete(key);
        var success = result && result.ok !== false &&
          !result.requiresConfirmation;
        if (success) {
          store.completedSubmissions[key] = {
            fingerprint: fingerprint,
            result: durableSubmissionResult(result),
            at: Date.now()
          };
          pruneCompletedSubmissions();
        }
        /* الكتابة الحقيقية الوحيدة: العملية وسجل منع التكرار
         * معًا عند النجاح، أو ما علّمه التنفيذ عند غير النجاح. */
        if (success || persistDeferredDirty) {
          if (!persist()) {
            /* القرص لم يتغير أثناء العملية (الكتابة كانت
             * مؤجلة)، فالتراجع بالذاكرة يطابق القرص فعلًا:
             * لا عملية مختفية تظهر بعد إعادة الفتح. */
            restoreStore(before);
            if (result && result.storageBlocked) {
              result.state = getState();
              return result;
            }
            return { ok: false, persistFailed: true, storageBlocked: true,
              error: 'الحفظ ما اتثبتش في تخزين المتصفح، فالعملية اتلغت فعلًا وما اتسجلتش — نزّل نسخة احتياطية وفضّي مساحة وحاول تاني',
              state: getState() };
          }
        }
        if (result && result.state) result.state = getState();
        return result;
      };
      var fail = function (err) {
        persistDeferDepth -= 1;
        activeSubmissions.delete(key);
        /* خطأ غير متوقع بعد تعديلات مؤجلة الكتابة: نرجع بالذاكرة
         * لما قبل العملية حتى لا تعيش تعديلات غير مكتوبة. */
        restoreStore(before);
        throw err;
      };
      try {
        return Promise.resolve(handleInternal(action, data))
          .then(settle, fail);
      } catch (err) {
        return fail(err);
      }
    };
    var promise = submissionQueue.then(execute);
    submissionQueue = promise.then(function () {}, function () {});
    activeSubmissions.set(key, { fingerprint: fingerprint, promise: promise });
    return promise;
  }

  window.api = { call: handle };
})();
