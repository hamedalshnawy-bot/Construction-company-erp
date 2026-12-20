'use strict';
/*
 * browser-api.js — محول تخزين محلي لنسخة الملف الواحد (المتصفح)
 * يطابق عقد window.api.call(action, data) => Promise المستخدم في الواجهة،
 * وينفذ نفس منطق src/main/db.js لكن بحفظ الحالة في localStorage
 * على جهاز المستخدم (بدون إنترنت وبدون تنصيب).
 * الباسوردات مجزأة بـ SHA-256 مع ملح، ولا تُحفظ كنص صريح أبدًا.
 */
(function () {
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
    var store = { settings: {}, journal: [] };
    TABLES.forEach(function (t) { store[t] = []; });
    return store;
  }

  var store = null;
  var currentUserId = null;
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
      seedDemo();
      persist();
    }
    TABLES.forEach(function (t) { if (!Array.isArray(store[t])) store[t] = []; });
    if (!Array.isArray(store.journal)) store.journal = [];
    // ترقية v10: الجهات القديمة بلا كود تأخذ كودها الثابت أول فتح
    if (typeof Logic !== 'undefined' && Logic.ensurePartyCodes &&
        Logic.ensurePartyCodes(store.parties).length) persist();
    if (currentUserId === null && !store.settings.openPasswordHash &&
        !(store.settings.appUsers || []).length) currentUserId = 'admin';
    return store;
  }
  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      store.__persistFailed = false;
    } catch (e) {
      // مساحة ممتلئة أو التخزين مقفول: نعلّم الحالة والواجهة تحذّر المستخدم
      store.__persistFailed = true;
    }
  }

  /* ---------- باسوردات: تجزئة SHA-256 بملح ---------- */
  function randomSalt() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.from(new Uint8Array(buf)).map(function (b) {
        return b.toString(16).padStart(2, '0');
      }).join('');
    });
  }
  function hashPassword(password) {
    var salt = randomSalt();
    return sha256(salt + ':' + String(password)).then(function (hash) { return salt + ':' + hash; });
  }
  function verifyPassword(password, stored) {
    if (!stored) return Promise.resolve(false);
    var parts = String(stored).split(':');
    return sha256(parts[0] + ':' + String(password)).then(function (hash) { return hash === parts[1]; });
  }

  /* ---------- الحالة كما تتوقعها الواجهة ---------- */
  function getStateInternal() {
    load();
    var state = { settings: {
      companyName: store.settings.companyName || '',
      hasOpenPassword: !!store.settings.openPasswordHash,
      hasWipePassword: !!store.settings.wipePasswordHash,
      taxRates: store.settings.taxRates || { vat: 14, schedule: 8, withholding: 1 },
      idleLockMinutes: Number(store.settings.idleLockMinutes || 0),
      dataRecovered: !!store.settings.dataRecovered,
      corruptBackupKey: store.settings.corruptBackupKey || '',
      persistFailed: !!store.__persistFailed,
      actorName: store.settings.actorName || '',
      closedThrough: store.settings.closedThrough || '',
      backupSchedule: store.settings.backupSchedule || { mode: 'off', folder: '' },
      lastBackupAt: store.settings.lastBackupAt || '',
      lastScheduledBackupAt: store.settings.lastScheduledBackupAt || '',
      lastScheduledBackupPath: store.settings.lastScheduledBackupPath || '',
      lastScheduledBackupError: store.settings.lastScheduledBackupError || '',
      fxRates: store.settings.fxRates || {},
      uiZoom: Logic.normalizeUiZoom(store.settings.uiZoom),
      uiFont: Logic.normalizeUiFont(store.settings.uiFont),
      uiLang: Logic.normalizeUiLang(store.settings.uiLang),
      deliveryAlertDays: Logic.normalizeDeliveryAlertDays(store.settings.deliveryAlertDays),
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
    if (!currentUser() && ((store.settings.appUsers || []).length ||
        store.settings.openPasswordHash)) {
      var state = { settings: getStateInternal().settings, journal: [] };
      TABLES.forEach(function (t) { state[t] = []; });
      return state;
    }
    return getStateInternal();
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
    if (!id) return false;
    var map = { saveVoucher:'transactions', saveTransfer:'transactions',
      saveAccount:'accounts', saveParty:'parties', saveProject:'projects',
      saveBilling:'billings', saveBoqItem:'boqItems',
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
    return !!(table && store[table] && store[table].some(function (x) { return x.id === id; }));
  }
  function permissionGuard(action, data) {
    if (action === 'getState' || action === 'login' || action === 'logout') return null;
    var user = currentUser();
    if (!user) {
      if (action === 'setupPasswords' && !appUsers().length &&
          !store.settings.openPasswordHash) return null;
      return 'لازم تسجل دخول الأول';
    }
    if (user.role === 'admin') return null;
    if (action === 'saveSettings') {
      var keys = Object.keys((data && data.settings) || {});
      var personal = ['uiZoom', 'uiFont', 'uiLang'];
      if (keys.length && keys.every(function (k) { return personal.includes(k); })) return null;
    }
    if (action === 'runScheduledBackup') return null;
    if (action === 'openAttachment' || action === 'deleteAttachment') {
      var meta = (store.attachments || []).find(function (x) {
        return x.id === (data && data.id); });
      if (meta) {
        data.entityType = meta.entityType;
        if (meta.entityType === 'party') {
          var party = store.parties.find(function (x) { return x.id === meta.entityId; });
          data.entityKind = party && party.kind;
        }
        if (action === 'openAttachment')
          return Logic.permissionError(user,
            Logic.attachmentSection(meta.entityType, data.entityKind), 'view');
      }
    }
    if (action === 'addAttachment' && data && data.entityType === 'party' &&
        !data.entityKind) {
      var party2 = store.parties.find(function (x) { return x.id === data.entityId; });
      data.entityKind = party2 && party2.kind;
    }
    var req = Logic.actionPermissions(action, data, actionRecordExists(action, data));
    if (!req) return null;
    if (req.adminOnly) return 'العملية دي للمدير الرئيسي بس';
    for (var i = 0; i < req.length; i++) {
      var err = Logic.permissionError(user, req[i][0], req[i][1]);
      if (err) return err;
    }
    return null;
  }
  var suppressAudit = false;
  function audit(action, entityType, entityId, label, details) {
    if (suppressAudit || typeof Logic === 'undefined') return;
    store.auditLog = store.auditLog || [];
    store.auditLog.push(Logic.makeAuditEntry({
      id: uid(), actor: actorName(), action: action,
      entityType: entityType, entityId: entityId, label: label, details: details
    }));
    if (store.auditLog.length > 20000)
      store.auditLog = store.auditLog.slice(-19000);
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

  function saveItem(table, item) {
    if (!item.id) item.id = uid();
    var arr = store[table];
    var i = arr.findIndex(function (x) { return x.id === item.id; });
    if (i >= 0) arr[i] = item; else arr.push(item);
    return item;
  }

  function nextVoucherNo(kind) {
    var prefix = kind === 'receipt' ? 'قبض' : kind === 'payment' ? 'صرف' : 'تحويل';
    var max = store.transactions.filter(function (t) { return t.kind === kind; })
      .reduce(function (m, t) {
        var n = parseInt(String(t.voucherNo || '').split('-').pop(), 10);
        return Number.isFinite(n) ? Math.max(m, n) : m;
      }, 0);
    return prefix + '-' + String(max + 1).padStart(4, '0');
  }

  /* حفظ سند + توليد قيده المحاسبي (v13: إقفال فترة + عملات) */
  function saveVoucher(tx, opts) {
    opts = opts || {};
    tx = tx || {};
    var existing = tx.id
      ? store.transactions.find(function (x) { return x.id === tx.id; }) : null;
    if (existing && existing.cancelled)
      return { ok: false, error: 'السند ده ملغي وقيده العكسي متسجل — ما ينفعش يتعدل. اعمل سند جديد لو محتاج تصحيح' };
    if (tx.cancelled && !opts.fromCancel)
      return { ok: false, error: 'إلغاء السند بيتم من زر الإلغاء عشان يتسجل سببه وقيده العكسي' };
    var err = Logic.validateVoucher(tx, getState());
    if (err) return { ok: false, error: err };
    var perr = periodError(tx.date, existing ? 'تعديل سند' : 'تسجيل سند') ||
      (existing ? periodError(existing.date, 'تعديل سند') : null);
    if (perr) return { ok: false, error: perr };
    if (!tx.id) tx.id = uid();
    if (!tx.voucherNo) tx.voucherNo = nextVoucherNo(tx.kind);
    tx.cancelled = !!tx.cancelled;
    var entry = Logic.buildJournal(getState(), tx);
    if (!Logic.journalBalanced(entry))
      return { ok: false, error: 'القيد المحاسبي غير متوازن — ما اتحفظش حاجة' };
    entry.txId = tx.id;
    entry.id = uid();
    saveItem('transactions', tx);
    store.journal = store.journal.filter(function (e) {
      return !(e.txId === tx.id && e.type !== 'reversal');
    });
    store.journal.push(entry);
    if (!opts.skipAudit)
      audit(existing ? 'update' : 'create', 'transaction', tx.id,
        'سند ' + (tx.voucherNo || '') + ' — ' +
          Logic.fmt(Logic.txEgpTotal(getState(), tx)) + ' جنيه',
        (tx.description || '') + ' بتاريخ ' + tx.date);
    persist();
    return { ok: true, state: getState() };
  }

  /* إلغاء بقيد عكسي مدقق (v13) — نفس db.js */
  function cancelVoucher(id, opts) {
    opts = opts || {};
    var tx = store.transactions.find(function (t) { return t.id === id; });
    if (!tx) return { ok: false, error: 'العملية غير موجودة' };
    if (tx.cancelled) return { ok: false, error: 'السند ده ملغي أصلًا' };
    var today = Logic.localDate();
    var perr = periodError(tx.date, 'إلغاء سند') || periodError(today, 'إلغاء سند');
    if (perr) return { ok: false, error: perr };
    var reason = String(opts.reason || '').trim();
    var original = store.journal.find(function (e) {
      return e.txId === tx.id && e.type !== 'reversal';
    });
    if (!original) {
      original = Logic.buildJournal(getState(), tx);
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
    audit('cancel', 'transaction', tx.id,
      'سند ' + (tx.voucherNo || '') + ' — ' +
        Logic.fmt(Logic.txEgpTotal(getState(), tx)) + ' جنيه',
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
    var refs = Logic.movementRefs(getState(), table, id);
    if (refs.has) return { ok: false, error: 'ما ينفعش يتحذف نهائيًا عشان ' +
      refs.reasons.join(' و') + ' — أرشفه بدل الحذف وهيتخفى من الشاشات' };
    if (table === 'billings') {
      var perr = periodError(item.date, 'حذف مستخلص');
      if (perr) return { ok: false, error: perr };
    }
    store[table] = store[table].filter(function (x) { return x.id !== id; });
    audit('delete',
      table === 'parties' ? 'party' : table === 'projects' ? 'project'
        : table === 'materials' ? 'material' : 'billing',
      id, item.name || item.number || id, 'حذف نهائي (بلا حركات مرتبطة)');
    persist();
    return { ok: true, state: getState() };
  }
  function postSource(build, applySource, meta) {
    var built = build(getState());
    if (built.error) return { ok: false, error: built.error };
    var tx = built.tx;
    tx.id = uid();
    tx.voucherNo = Logic.nextVoucherNo(getState(), tx.kind);
    var r = saveVoucher(tx, { skipAudit: true });
    if (r.ok === false) return r;
    applySource(tx, built);
    audit('post', (meta && meta.entityType) || 'transaction',
      (meta && meta.entityId) || tx.id,
      ((meta && meta.label) || 'ترحيل') + ' — سند ' + tx.voucherNo,
      Logic.fmt(Logic.txEgpTotal(getState(), tx)) + ' جنيه بتاريخ ' + tx.date);
    persist();
    return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
  }
  function postCheck(data) {
    var check = store.checks.find(function (c) { return c.id === data.id; });
    if (!check) return { ok: false, error: 'الشيك مش موجود' };
    return postSource(
      function (state) { return Logic.buildCheckPosting(state, check, data); },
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
    if (project && Logic.hasBoq(getState(), projectId))
      project.contractValue = Logic.boqTotal(getState(), projectId);
  }
  function saveBoqItem(item) {
    item = item || {};
    var existing = store.boqItems.find(function (x) { return x.id === item.id; });
    var err = Logic.validateBoqItem(getState(), item, existing);
    if (err) return { ok: false, error: err };
    item.quantity = Logic.qtyRound(item.quantity);
    item.unitPrice = Logic.money(item.unitPrice);
    item.description = String(item.description).trim();
    saveItem('boqItems', item);
    syncProjectValue(item.projectId);
    audit(existing ? 'update' : 'create', 'boqItem', item.id,
      'بند مقايسة: ' + item.description, '');
    persist();
    return { ok: true, state: getState() };
  }
  function deleteBoqItem(id) {
    var item = store.boqItems.find(function (x) { return x.id === id; });
    var err = Logic.boqItemDeleteError(getState(), item);
    if (err) return { ok: false, error: err };
    store.boqItems = store.boqItems.filter(function (x) { return x.id !== id; });
    syncProjectValue(item.projectId);
    audit('delete', 'boqItem', id, 'بند مقايسة: ' + (item.description || ''), '');
    persist();
    return { ok: true, state: getState() };
  }
  function deleteBudget(id) {
    var item = store.budgets.find(function (x) { return x.id === id; });
    var err = Logic.budgetDeleteError(getState(), id);
    if (err) return { ok: false, error: err };
    store.budgets = store.budgets.filter(function (x) { return x.id !== id; });
    audit('delete', 'budget', id,
      'بند خطة: ' + (item.category || '') + ' — ' + Logic.fmt(item.planned) + ' جنيه', '');
    persist();
    return { ok: true, state: getState() };
  }
  function saveChangeOrder(item) {
    item = item || {};
    item.status = item.status || 'draft';
    var err = Logic.validateChangeOrder(getState(), item);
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
    store.changeOrders = store.changeOrders.filter(function (x) { return x.id !== id; });
    syncProjectValue(item.projectId);
    audit('delete', 'changeOrder', id, item.number || 'أمر تغيير', '');
    persist();
    return { ok: true, state: getState() };
  }
  function releaseRetention(data) {
    var perr = periodError(data && data.date, 'تسجيل استرداد احتجاز');
    if (perr) return { ok: false, error: perr };
    var built = Logic.buildRetentionRelease(getState(),
      Object.assign({}, data, { id: uid() }));
    if (built.error) return { ok: false, error: built.error };
    var tx = built.tx;
    tx.id = uid();
    tx.voucherNo = Logic.nextVoucherNo(getState(), tx.kind);
    built.release.txId = tx.id;
    built.release.voucherNo = tx.voucherNo;
    var r = saveVoucher(tx, { skipAudit: true });
    if (r.ok === false) return r;
    saveItem('retentionReleases', built.release);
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
    const err = Logic.validateMaterial(getState(), item, existing);
    if (err) return { ok: false, error: err };
    item.name = String(item.name).trim();
    item.unit = String(item.unit).trim();
    item.minQty = Number(item.minQty) > 0 ? Logic.qtyRound(item.minQty) : 0;
    if (!item.id) item.id = uid();
    if (existing && existing.code) item.code = existing.code;
    else if (!item.code) item.code = Logic.nextMaterialCode(getState());
    saveItem('materials', item);
    audit(existing ? 'update' : 'create', 'material', item.id,
      item.code + ' — ' + item.name + ' (' + item.unit + ')', '');
    persist();
    return { ok: true, state: getState(), id: item.id };
  }
  /* حركة مخزن: وارد بمورد ينشئ مستحق المورد معها في نفس الـtransaction */
  function saveStockMove(data) {
    data = data || {};
    const state = getState();
    const existing = data.id ? store.stockMoves.find(x => x.id === data.id) : null;
    if (existing && existing.receiptId)
      return { ok: false, error: 'الحركة دي جزء من إذن استلام مواد — عدّل إذن الاستلام نفسه من «كل الحركات» عشان المخزن ومستحق المورد يفضلوا مترابطين' };
    if (existing && state.stockMoves.some(x => x.id !== existing.id &&
        x.materialId === existing.materialId &&
        String(x.date || '') > String(existing.date || '')))
      return { ok: false, error: 'في حركات مخزن أحدث لنفس الصنف مبنية على رصيده ومتوسط تكلفته — عدّل أو احذف الأحدث الأول بالترتيب' };
    if (existing && existing.billingId) {
      const bil = Logic.byId(state.billings, existing.billingId);
      if (bil && Logic.billingPaid(state, bil) > 0.005)
        return { ok: false, error: 'وارد المخزن ده اتدفع منه للمورد — إلغِ سند الدفع الأول وبعدين عدّل الوارد' };
    }
    const raw = Object.assign({}, existing || {}, data);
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
        : raw.kind === 'issue' ? 'صرف مخزن' : 'مرتجع مخزن';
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
      saveItem('billings', prepared.billing);
    } else if (existing && existing.billingId) {
      store.billings = store.billings.filter(x => x.id !== existing.billingId);
    }
    const mat = Logic.byId(getState().materials, mv.materialId);
    audit(existing ? 'update' : 'create', 'stockMove', mv.id,
      (Logic.STOCK_KIND[mv.kind] || mv.kind) + ' ' + mv.number + ' — ' +
      ((mat && mat.name) || '') + ' ' + mv.qty + ' ' + ((mat && mat.unit) || '') +
      ' — ' + Logic.fmt(mv.amount) + ' جنيه',
      Logic.locationLabel(getState(), mv.locationId) + ' بتاريخ ' + mv.date);
    persist();
    return { ok: true, state: getState(), id: mv.id, number: mv.number };
  }
  function savePurchaseRequest(item) {
    item = item || {};
    const existing = store.purchaseRequests.find(x => x.id === item.id);
    if (existing && existing.status !== 'draft' &&
        (state => (state.quotations || []).some(q => q.requestId === existing.id))(getState()))
      return { ok: false, error: 'طلب الشراء ده عليه عروض أسعار أصلًا — ما ينفعش تعدّل بنوده، اعمل طلب جديد بالتعديل' };
    const prepared = Logic.validatePurchaseRequest(getState(), item);
    if (prepared.error) return { ok: false, error: prepared.error };
    const doc = prepared.item;
    if (!doc.id) doc.id = uid();
    if (!doc.number) doc.number = Logic.nextDocNo(getState(), 'purchaseRequests', 'طلب شراء');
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
    const prepared = Logic.validateQuotation(getState(), item);
    if (prepared.error) return { ok: false, error: prepared.error };
    const doc = prepared.item;
    if (!doc.id) doc.id = uid();
    if (!doc.number) doc.number = Logic.nextDocNo(getState(), 'quotations', 'عرض سعر');
    saveItem('quotations', doc);
    const sup = Logic.byId(getState().parties, doc.supplierId);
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
    const sup = Logic.byId(getState().parties, quote.supplierId);
    audit('update', 'quotation', quote.id,
      'اعتماد عرض ' + (quote.number || '') + ' — ' + ((sup && sup.name) || '') +
      ' — ' + Logic.fmt(Logic.quotationTotal(quote)) + ' جنيه',
      'لطلب ' + (req.number || ''));
    persist();
    return { ok: true, state: getState() };
  }
  function createPurchaseOrder(data) {
    data = data || {};
    const prepared = Logic.buildPurchaseOrder(getState(),
      Object.assign({}, data, { id: uid() }));
    if (prepared.error) return { ok: false, error: prepared.error };
    const doc = prepared.item;
    doc.number = Logic.nextDocNo(getState(), 'purchaseOrders', 'أمر توريد');
    saveItem('purchaseOrders', doc);
    const sup = Logic.byId(getState().parties, doc.supplierId);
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
    const state = getState();
    if (existing) {
      const guard = Logic.movementDeleteError(state, 'goodsReceipt', existing.id);
      if (guard) return { ok: false, error: guard.replace('احذف', 'عدّل') };
    }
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
    if (existing)
      store.stockMoves = store.stockMoves.filter(m => m.receiptId !== existing.id);
    saveItem('goodsReceipts', prepared.receipt);
    for (const mv of prepared.moves) saveItem('stockMoves', mv);
    saveItem('billings', prepared.billing);
    const sup = Logic.byId(getState().parties, prepared.receipt.supplierId);
    audit(existing ? 'update' : 'create', 'goodsReceipt', receiptId,
      number + ' — ' + ((sup && sup.name) || '') + ' — ' +
      Logic.fmt(prepared.receipt.total) + ' جنيه',
      Logic.locationLabel(getState(), prepared.receipt.locationId) +
      ' بتاريخ ' + prepared.receipt.date);
    persist();
    return { ok: true, state: getState(), id: receiptId, number };
  }


  /* ---------- v24: حذف/إلغاء موحد من «كل الحركات» (نفس db.js) ---------- */
  function deleteMovement(data) {
    data = data || {};
    var type = data.type, id = data.id;
    var state0 = getState();
    var section = Logic.movementSectionOf(type);
    if (type === 'transaction') {
      var tx0 = (state0.transactions || []).find(function (x) { return x.id === id; });
      if (tx0 && (tx0.kind === 'owner_in' || tx0.kind === 'owner_out')) section = 'owner';
    }
    var perr = Logic.permissionError(
      state0.settings && state0.settings.currentUser, section, 'delete');
    if (perr) return { ok: false, error: perr };
    var err = Logic.movementDeleteError(state0, type, id);
    if (err) return { ok: false, error: err };
    if (type === 'transaction')
      return cancelVoucher(id, { reason: data.reason || 'حذف من كل الحركات' });
    if (type === 'budget') return deleteBudget(id);
    if (type === 'boqItem') return deleteBoqItem(id);
    if (type === 'changeOrder') return deleteChangeOrder(id);
    if (type === 'openingEntry') return deleteOpeningEntry(id);
    if (type === 'manualEntry') return deleteManualEntry(id);
    if (type === 'purchaseOrder') return cancelPurchaseOrder({ id: id });
    var tableByType = {
      advance: 'advances', labor: 'labor', guarantee: 'guarantees',
      recurring: 'recurring', check: 'checks', billing: 'billings',
      stockMove: 'stockMoves', purchaseRequest: 'purchaseRequests',
      quotation: 'quotations', goodsReceipt: 'goodsReceipts',
      cashCount: 'cashCounts', retentionRelease: 'retentionReleases'
    };
    var entityByType = {
      advance: 'advance', labor: 'labor', guarantee: 'guarantee',
      recurring: 'recurring', check: 'check', billing: 'billing',
      stockMove: 'stockMove', purchaseRequest: 'purchaseRequest',
      quotation: 'quotation', goodsReceipt: 'goodsReceipt',
      cashCount: 'cashCount', retentionRelease: 'retentionRelease'
    };
    var label = 'حركة';
    if (type === 'advanceSettlement') {
      var adv = store.advances.find(function (x) { return x.id === id; });
      label = 'تسوية سلفة ' + (adv.voucherNo || '');
      adv.settled = 0;
      adv.settledDate = '';
      saveItem('advances', adv);
    } else if (type === 'retentionRelease') {
      var rel = store.retentionReleases.find(function (x) { return x.id === id; });
      label = 'استرداد احتجاز ' + (rel.voucherNo || '');
      var tx = rel.txId
        ? store.transactions.find(function (x) { return x.id === rel.txId; }) : null;
      if (tx && !tx.cancelled) {
        var r = cancelVoucher(tx.id,
          { reason: data.reason || 'إلغاء استرداد احتجاز من كل الحركات' });
        if (r.ok === false) return r;
      }
      store.retentionReleases = store.retentionReleases
        .filter(function (x) { return x.id !== id; });
    } else {
      var table = tableByType[type];
      var item = (store[table] || []).find(function (x) { return x.id === id; }) || {};
      label = item.name || item.number || item.voucherNo || item.description ||
        item.purpose || item.checkNo || type;
      if (type === 'stockMove' && item.billingId)
        store.billings = store.billings.filter(function (x) { return x.id !== item.billingId; });
      if (type === 'goodsReceipt') {
        store.stockMoves = store.stockMoves
          .filter(function (x) { return x.receiptId !== id; });
        if (item.billingId)
          store.billings = store.billings
            .filter(function (x) { return x.id !== item.billingId; });
      }
      store[table] = store[table].filter(function (x) { return x.id !== id; });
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
      periodError(existing.date, 'تعديل استرداد احتجاز');
    if (perr) return { ok: false, error: perr };
    var state = getState();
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
    var r = saveVoucher(built.tx, { skipAudit: true });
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
    var b64 = String(data.dataBase64 || '');
    var size = Math.floor(b64.length * 3 / 4);
    var meta = {
      id: uid(), entityType: data.entityType, entityId: data.entityId,
      name: String(data.name || '').trim(),
      mime: String(data.mime || '').toLowerCase(),
      size: Number(data.size) || size,
      createdAt: new Date().toISOString(), createdBy: actorName(),
      dataBase64: b64
    };
    /* حد المتصفح أصغر لأن المرفق بيتحفظ في التخزين المحلي نفسه */
    var err = Logic.validateAttachmentMeta(meta, Logic.ATTACHMENT_MAX_BYTES_BROWSER);
    if (err) return { ok: false, error: err + ' (حد نسخة المتصفح أصغر من نسخة الويندوز)' };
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
  function closePeriod(data) {
    data = data || {};
    if (!Logic.isDateStr(String(data.date || '')))
      return Promise.resolve({ ok: false, error: 'اختار تاريخ إقفال صحيح' });
    return verifyOpenPasswordIfSet(data.password).then(function (ok) {
      if (!ok) return { ok: false, error: 'باسورد الفتح غلط — الفترة ما اتقفلتش' };
      var prev = store.settings.closedThrough || '';
      store.settings.closedThrough = data.date;
      audit('period_close', 'period', null, 'إقفال الفترة لحد ' + data.date,
        prev ? 'كان مقفل لحد ' + prev : '');
      persist();
      return { ok: true, state: getState() };
    });
  }
  function openPeriod(data) {
    data = data || {};
    return verifyOpenPasswordIfSet(data.password).then(function (ok) {
      if (!ok) return { ok: false, error: 'باسورد الفتح غلط — الفترة لسه مقفلة' };
      var prev = store.settings.closedThrough || '';
      if (!prev) return { ok: false, error: 'مفيش فترة مقفلة أصلًا' };
      store.settings.closedThrough = '';
      audit('period_open', 'period', null,
        'فتح الفترة اللي كانت مقفلة لحد ' + prev, '');
      persist();
      return { ok: true, state: getState() };
    });
  }
  function saveOpeningEntry(item) {
    item = item || {};
    var existing = item.id
      ? store.openingEntries.find(function (x) { return x.id === item.id; }) : null;
    var err = Logic.validateOpeningEntry(item, getState());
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
    var err = Logic.validateChartAccount(getState(), item, existing);
    if (err) return { ok: false, error: err };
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
    var err = Logic.chartAccountDeleteError(getState(), code);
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
    var err = Logic.validateManualEntry(item, getState());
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
  function encryptBackupJson(plainJson, password) {
    if (!password || String(password).length < 4)
      return Promise.resolve({ ok: false, error: 'باسورد النسخة المشفرة لازم يكون 4 حروف أو أرقام على الأقل — وخليه في مكان آمن، من غيره النسخة ما تتفتحش' });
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
   * النسخة عند فتح البرنامج لو مستحقة (المتصفح ممكن يمنع التنزيل
   * التلقائي — ساعتها التنبيه في الرئيسية يفكّرك تعملها يدوي) */
  function runScheduledBackupIfDue(force) {
    var settings = getState().settings;
    if (!force && !Logic.scheduledBackupDue(settings, Logic.localDate()))
      return { ok: true, due: false };
    var done = safetyDownload('مجدولة');
    if (!done) { store.settings.lastScheduledBackupError =
      'ما قدرتش أنزّل النسخة المجدولة — اعمل نسخة يدوي من الإعدادات'; persist();
      return { ok: false, error: store.settings.lastScheduledBackupError }; }
    store.settings.lastBackupAt = new Date().toISOString();
    store.settings.lastScheduledBackupAt = store.settings.lastBackupAt;
    store.settings.lastScheduledBackupPath = 'ملف متنزّل في مجلد التنزيلات';
    store.settings.lastScheduledBackupError = '';
    audit('backup', 'backup', null, 'نسخة احتياطية مجدولة (تنزيل ملف)', '');
    persist();
    return { ok: true, due: true, state: getState() };
  }

  function wipeAll(wipePassword) {
    var stored = store.settings.wipePasswordHash;
    var check = stored ? verifyPassword(wipePassword || '', stored) : Promise.resolve(true);
    return check.then(function (ok) {
      if (!ok) return { ok: false, error: 'باسورد المسح غلط، ما اتمسحش حاجة' };
      safetyDownload('قبل-المسح'); // نسخة أمان من البيانات الحالية قبل التصغير النهائي
      TABLES.forEach(function (t) { store[t] = []; });
      store.journal = [];
      store.settings.closedThrough = '';
      store.settings.lastBackupAt = '';
      store.settings.appUsers = [];
      currentUserId = 'admin';
      audit('wipe', 'data', null, 'مسح كل البيانات', 'اتنزّلت نسخة أمان قبل المسح');
      persist();
      return { ok: true, state: getState() };
    });
  }

  function safetyDownload(reason) {
    try {
      var json = exportBackup().json;
      var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      var a = document.createElement('a');
      var d = new Date();
      var p = function (n) { return String(n).padStart(2, '0'); };
      a.href = URL.createObjectURL(blob);
      a.download = 'نسخة-أمان-' + (reason || 'يدوي') + '-' + d.getFullYear() +
        p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
      return true;
    } catch (e) { return false; }
  }

  /* النسخة تشمل المرفقات بملفاتها وسجل التدقيق والقيود الافتتاحية
   * وإعدادات الإقفال/الجدولة/العملات — وما تشملش الباسوردات */
  function exportBackup() {
    var state = getStateInternal();
    delete state.settings.hasOpenPassword;
    delete state.settings.hasWipePassword;
    delete state.settings.users;
    delete state.settings.currentUser;
    state.attachments = (store.attachments || []).map(function (a) {
      var copy = Object.assign({}, a);
      if (!copy.dataBase64) copy.missing = true;
      return copy;
    });
    var ver = (typeof Logic !== 'undefined' && Logic.BACKUP_VERSION) || 2;
    return { ok: true, json: JSON.stringify({ app: 'construction-erp', version: ver, schema: ver,
      exportedAt: new Date().toISOString(), state: state }, null, 2) };
  }
  function importBackup(json, password) {
    var parsed;
    try { parsed = JSON.parse(json); } catch (e) { return { ok: false, error: 'ملف النسخة الاحتياطية مش JSON صالح (الملف تالف أو مش نسخة من البرنامج)' }; }
    if (typeof Logic !== 'undefined' && Logic.isEncryptedBackup(parsed)) {
      return decryptBackupJson(parsed, password).then(function (dec) {
        if (!dec.ok) return dec;
        return importBackup(dec.json);
      });
    }
    // تحقق كامل قبل أي مسح — نفس المدقق المشترك مع نسخة Electron
    var check = (typeof Logic !== 'undefined' && Logic.validateImportBackup)
      ? Logic.validateImportBackup(parsed)
      : { ok: false, event: 'منطق التحقق من الاستيراد مش متاح في الصفحة دي' };
    if (!check.ok) {
      var extra = check.errors && check.errors.length > 1 ? ' (+' + (check.errors.length - 1) + ' مشاكل تانية في الملف)' : '';
      return { ok: false, error: check.event + extra, errors: check.errors };
    }
    var state = check.state;
    if (typeof Logic !== 'undefined' && Logic.ensurePartyCodes)
      Logic.ensurePartyCodes(state.parties || []); // نسخ v9 والأقدم بلا أكواد
    safetyDownload('قبل-الاستيراد'); // نسخة أمان من البيانات الحالية بتنزل كملف قبل ما تتبدل
    TABLES.forEach(function (t) { store[t] = Array.isArray(state[t]) ? state[t] : []; });
    store.journal = Array.isArray(state.journal) ? state.journal : [];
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
      if (st.idleLockMinutes != null) store.settings.idleLockMinutes = Number(st.idleLockMinutes);
      store.settings.actorName = st.actorName || '';
      store.settings.closedThrough = st.closedThrough || '';
      store.settings.backupSchedule = st.backupSchedule || { mode: 'off', folder: '' };
      store.settings.fxRates = st.fxRates || {};
      if (st.uiZoom != null) store.settings.uiZoom = Logic.normalizeUiZoom(st.uiZoom);
      if (st.uiFont != null) store.settings.uiFont = Logic.normalizeUiFont(st.uiFont);
      if (st.uiLang != null) store.settings.uiLang = Logic.normalizeUiLang(st.uiLang);
      if (st.deliveryAlertDays != null) store.settings.deliveryAlertDays = Logic.normalizeDeliveryAlertDays(st.deliveryAlertDays);
      store.settings.lastBackupAt = st.lastBackupAt || '';
      store.settings.lastScheduledBackupAt = st.lastScheduledBackupAt || '';
      store.settings.lastScheduledBackupPath = st.lastScheduledBackupPath || '';
      store.settings.lastScheduledBackupError = st.lastScheduledBackupError || '';
    }
    audit('import', 'backup', null, 'استرجاع نسخة احتياطية',
      'اتنزّلت نسخة أمان قبل الاسترجاع');
    persist();
    return { ok: true, state: getState() };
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
      { id: uid(), kind: 'client_cert', partyId: parties[0].id, projectId: projects[0].id, number: 'مستخلص-1', date: '2026-10-01', dueDate: '2026-10-31', gross: 2400000, retention: 120000, taxWithheld: 24000, vat: 0, net: 2256000, paid: 2227500, status: 'approved', description: 'مستخلص أعمال خرسانات ومباني' },
      { id: uid(), kind: 'supplier_invoice', partyId: parties[2].id, projectId: projects[0].id, number: 'فاتورة-118', date: '2026-11-05', dueDate: '2026-12-05', gross: 480000, retention: 0, taxWithheld: 4800, vat: 0, net: 475200, paid: 200000, status: 'approved', description: 'توريد أسمنت' },
      { id: uid(), kind: 'contractor_cert', partyId: parties[4].id, projectId: projects[0].id, number: 'مستخلص مقاول-3', date: '2026-11-20', dueDate: '2026-12-10', gross: 650000, retention: 32500, taxWithheld: 6500, vat: 0, net: 611000, paid: 505200, status: 'approved', description: 'أعمال خرسانات الدور الثالث' }
    ];
    var txs = [
      { kind: 'receipt', date: '2026-10-15', description: 'دفعة من مستخلص عمارة التجمع', responsible: 'المدير المالي',
        lines: [{ accountId: accounts[1].id, method: 'bank_transfer', amount: 2000000, ref: '' },
                { accountId: accounts[0].id, method: 'cash', amount: 227500, ref: '' }],
        allocations: [{ partyId: parties[0].id, projectId: projects[0].id, category: 'مستخلصات', amount: 2227500 }] },
      { kind: 'payment', date: '2026-11-10', description: 'دفعة لمصنع الأسمنت', responsible: 'أمين الخزينة',
        lines: [{ accountId: accounts[1].id, method: 'bank_transfer', amount: 200000, ref: '' }],
        allocations: [{ partyId: parties[2].id, projectId: projects[0].id, category: 'مواد', amount: 200000 }] },
      { kind: 'payment', date: '2026-11-25', description: 'دفعة مقاول الخرسانات', responsible: 'م. أحمد سامي',
        lines: [{ accountId: accounts[0].id, method: 'cash', amount: 300000, ref: '' },
                { accountId: accounts[3].id, method: 'instapay', amount: 205200, ref: '' }],
        allocations: [{ partyId: parties[4].id, projectId: projects[0].id, category: 'مقاولو باطن', amount: 505200 }] },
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
    saveItem('checks', { id: uid(), direction: 'in', checkNo: 'CHK-501', bankName: 'بنك مصر', partyId: parties[0].id, projectId: projects[0].id, amount: 28500, issueDate: '2026-12-01', dueDate: '2026-12-28', status: 'under_collection', accountId: accounts[1].id });
    saveItem('advances', { id: uid(), voucherNo: 'عهدة-0001', partyId: parties[4].id, projectId: projects[0].id, amount: 100000, date: '2026-11-01', purpose: 'سلفة أعمال خرسانات', settled: 60000, settledDate: '2026-11-20', dueDate: '2026-12-20' });
    saveItem('advances', { id: uid(), voucherNo: 'عهدة-0002', partyId: parties[6].id, projectId: projects[0].id, amount: 30000, date: '2026-12-02', purpose: 'عهدة مشتريات موقع', settled: 12000, settledDate: '2026-12-09', dueDate: '2026-12-25' });
    saveItem('advances', { id: uid(), voucherNo: 'عهدة-0003', partyId: parties[7].id, projectId: projects[1].id, amount: 8000, date: '2026-12-06', purpose: 'سلفة على المرتب', settled: 0, dueDate: '2027-01-05' });
    saveItem('checks', { id: uid(), direction: 'out', checkNo: 'CHK-902', bankName: 'بنك مصر', partyId: parties[2].id, projectId: projects[0].id, amount: 180000, issueDate: '2026-12-05', dueDate: '2026-12-22', status: 'pending', accountId: accounts[1].id });
    saveItem('labor', { id: uid(), projectId: projects[0].id, date: '2026-12-17', workers: 25, dailyWage: 400, advances: 1000, notes: 'أعمال حدادة ونجارة' });
    saveItem('guarantees', { id: uid(), kind: 'نهائي', projectId: projects[0].id, bankName: 'بنك مصر', amount: 425000, cover: 106250, commission: 8500, expiryDate: '2027-07-31' });
    saveItem('guarantees', { id: uid(), kind: 'ابتدائي', projectId: projects[2].id, bankName: 'البنك التجاري الدولي', amount: 130000, cover: 32500, commission: 2600, expiryDate: '2027-01-10' });
    saveItem('recurring', { id: uid(), name: 'إيجار مكتب الشركة', amount: 25000, category: 'إدارية', projectId: null, dayOfMonth: 1, active: true });
    txs.forEach(function (tx) { saveVoucher(tx); });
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
    if (!safetyDownload('قبل-استيراد-الجهات'))
      return { ok: false, error: 'ما قدرتش أنزّل نسخة الأمان قبل الاستيراد — العملية وقفت عشان بياناتك ما تضيعش' };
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
      ' — اتنزّلت نسخة أمان قبل الاستيراد');
    persist();
    if (store.__persistFailed)
      return { ok: false, error: 'التخزين المحلي في المتصفح ممتلئ — الاستيراد ما اتحفظش كله. نزّل نسخة احتياطية وقلّل المرفقات أو استخدم نسخة الويندوز' };
    return { ok: true, state: getState(), report: plan,
      imported: items.length, backupName: 'نسخة أمان قبل الاستيراد (ملف متنزّل)' };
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
    if (!safetyDownload('قبل-استيراد-بنود-الخطة'))
      return { ok:false, error:'ما قدرتش أنزّل نسخة الأمان قبل الاستيراد — العملية وقفت عشان بياناتك ما تضيعش' };
    for (var i=0;i<items.length;i++) {
      var err = Logic.validateBudgetItem(getState(), items[i]);
      if (err) return { ok:false, error:err };
      saveItem('budgets', items[i]);
    }
    var sum = plan.summary || {};
    audit('import','budget',null,
      'استيراد بنود خطة من ملف' + (data.fileName ? ': ' + data.fileName : ''),
      'جديد '+(sum.new||0)+'، تحديث '+(sum.updates||0)+'، تكرار متخطى '+
      (sum.skipped||0)+'، أخطاء '+(sum.errors||0)+' — اتنزّلت نسخة أمان قبل الاستيراد');
    persist();
    return { ok:true, state:getState(), report:plan, imported:items.length,
      backupName:'نسخة أمان قبل الاستيراد (ملف متنزّل)' };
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
    if (!safetyDownload('قبل-استيراد-دليل-الحسابات'))
      return { ok:false, error:'ما قدرتش أنزّل نسخة الأمان قبل الاستيراد — العملية وقفت عشان بياناتك ما تضيعش' };
    for (var i=0;i<items.length;i++) {
      var item = Object.assign({}, items[i], {
        system: Logic.CHART.some(function(c){return c.code===String(items[i].code);}) });
      var r = saveChartAccount(item);
      if (r.ok === false) return r;
    }
    var sum = plan.summary || {};
    audit('import','chartAccount',null,
      'استيراد دليل حسابات من ملف' + (data.fileName ? ': ' + data.fileName : ''),
      'جديد '+(sum.new||0)+'، تحديث '+(sum.updates||0)+'، تكرار متخطى '+
      (sum.skipped||0)+'، أخطاء '+(sum.errors||0)+' — اتنزّلت نسخة أمان قبل الاستيراد');
    persist();
    return { ok:true, state:getState(), report:plan, imported:items.length,
      backupName:'نسخة أمان قبل الاستيراد (ملف متنزّل)' };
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

  /* ---------- موجّه الأكشنز (نفس db.js) ---------- */
  function handle(action, data) {
    load();
    data = data || {};
    var permErr = permissionGuard(action, data);
    if (permErr) return Promise.resolve({ ok: false, error: permErr });
    switch (action) {
      case 'getState': return Promise.resolve({ ok: true, state: getState() });
      case 'login': {
        var userId = data.userId || 'admin';
        if (userId === 'admin') {
          var stored = store.settings.openPasswordHash;
          var verifyAdmin = stored ? verifyPassword(data.password || '', stored)
            : Promise.resolve(true);
          return verifyAdmin.then(function (ok) {
            if (!ok) return { ok: false, error: 'باسورد المدير الرئيسي غلط' };
            currentUserId = 'admin';
            audit('login', 'settings', 'admin', 'دخول المستخدم: ' + actorName(), '');
            persist();
            return { ok: true, state: getState() };
          });
        }
        var loginUser = appUsers().find(function (u) { return u.id === userId; });
        if (!loginUser || loginUser.active === false)
          return Promise.resolve({ ok: false, error: 'المستخدم ده مش موجود أو متوقف' });
        return verifyPassword(data.password || '', loginUser.passwordHash).then(function (ok) {
          if (!ok) return { ok: false, error: 'باسورد المستخدم غلط' };
          currentUserId = loginUser.id;
          audit('login', 'settings', loginUser.id, 'دخول المستخدم: ' + actorName(), '');
          persist();
          return { ok: true, state: getState() };
        });
      }
      case 'logout': {
        var who = actorName();
        currentUserId = null;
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
        if ((!existingUser || upassword) && upassword.length < 4)
          return Promise.resolve({ ok: false, error: 'باسورد المستخدم لازم يكون 4 حروف أو أرقام على الأقل' });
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
        var jobs = [];
        if (data.openPassword) jobs.push(hashPassword(data.openPassword).then(function (h) { store.settings.openPasswordHash = h; }));
        if (data.wipePassword) jobs.push(hashPassword(data.wipePassword).then(function (h) { store.settings.wipePasswordHash = h; }));
        return Promise.all(jobs).then(function () {
          audit('settings', 'settings', null, 'تعيين باسوردات البرنامج', '');
          persist(); return { ok: true, state: getState() };
        });
      }
      case 'changePasswords': {
        var cur = store.settings.openPasswordHash;
        var verify = cur ? verifyPassword(data.currentOpen || '', cur) : Promise.resolve(true);
        return verify.then(function (ok) {
          if (!ok) return { ok: false, error: 'باسورد الفتح الحالي غلط' };
          var jobs = [];
          if (data.newOpen) jobs.push(hashPassword(data.newOpen).then(function (h) { store.settings.openPasswordHash = h; }));
          if (data.newWipe) jobs.push(hashPassword(data.newWipe).then(function (h) { store.settings.wipePasswordHash = h; }));
          return Promise.all(jobs).then(function () {
            audit('settings', 'settings', null, 'تغيير باسوردات البرنامج', '');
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
        auditSave('accounts', 'account', accItem,
          accItem.name + ' (' + Logic.currencyLabel(Logic.currencyCodeOf(accItem)) + ')');
        break;
      }
      case 'saveParty': {
        var pty = data.item || {};
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
          Logic.mergeProtectedFields(store.parties.find(function (x) { return x.id === pty.id; }), pty);
        if (!String(pty.name || '').trim())
          return Promise.resolve({ ok: false, error: 'اكتب الاسم الأول' });
        if (typeof Logic !== 'undefined' && Logic.assignPartyCode)
          Logic.assignPartyCode(store.parties, pty); // كود ثابت فريد (EMP-0001…)
        auditSave('parties', 'party', pty, (pty.code ? pty.code + ' — ' : '') + pty.name);
        break;
      }
      case 'saveProject': {
        var prj = data.item || {};
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
          Logic.mergeProtectedFields(store.projects.find(function (x) { return x.id === prj.id; }), prj);
        var rp = Number(prj.retentionPct || 0);
        if (!Number.isFinite(rp) || rp < 0 || rp > 100)
          return Promise.resolve({ ok: false, error: 'نسبة احتجاز المشروع لازم تكون بين صفر و100%' });
        prj.retentionPct = rp;
        auditSave('projects', 'project', prj, prj.name);
        syncProjectValue(prj.id);
        break;
      }
      case 'saveBilling': {
        var bil = data.item || {};
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
          Logic.mergeProtectedFields(store.billings.find(function (x) { return x.id === bil.id; }), bil);
        var existingBil = store.billings.find(function (x) { return x.id === bil.id; });
        if ((existingBil && existingBil.source === 'goods_receipt') ||
            bil.source === 'goods_receipt')
          return Promise.resolve({ ok: false, error: 'ده مستحق استلام مواد مربوط بالمخزن — ما يتعدلش من هنا عشان ما يختلفش عن إذن الاستلام ورصيد المخزن. الدفع عليه بسند صرف على المورد مربوط بالاستلام' });
        var bperr = periodError(bil.date, existingBil ? 'تعديل مستخلص' : 'تسجيل مستخلص') ||
          (existingBil ? periodError(existingBil.date, 'تعديل مستخلص') : null);
        if (bperr) return Promise.resolve({ ok: false, error: bperr });
        var prepared = Logic.prepareBilling(getState(), bil);
        if (prepared.error) return Promise.resolve({ ok: false, error: prepared.error });
        auditSave('billings', 'billing', prepared.item,
          (prepared.item.number || 'مستخلص') + ' — صافي ' +
            Logic.fmt(prepared.item.net) + ' جنيه');
        break;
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
        var chk = data.item || {};
        var existingChk = store.checks.find(function (x) { return x.id === chk.id; });
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields) {
          Logic.mergeProtectedFields(existingChk, chk);
          var perrChk = Logic.postedEditError(getState(), 'checks', existingChk, chk);
          if (perrChk) return Promise.resolve({ ok: false, error: perrChk });
        }
        var cperr = periodError(chk.issueDate, existingChk ? 'تعديل شيك' : 'تسجيل شيك');
        if (cperr) return Promise.resolve({ ok: false, error: cperr });
        auditSave('checks', 'check', chk, 'شيك ' + (chk.checkNo || ''));
        break;
      }
      case 'checkStatus': {
        var check = store.checks.find(function (c) { return c.id === data.id; });
        if (!check) return Promise.resolve({ ok: false, error: 'الشيك غير موجود' });
        if (typeof Logic !== 'undefined' && Logic.isPosted) {
          if (data.status === 'cleared' && check.status !== 'cleared' &&
              !Logic.isPosted(getState(), 'check', check.id))
            return Promise.resolve({ ok: false, error: 'تحصيل/صرف الشيك بيتم بزر «ترحيل» عشان الفلوس تتحرك فعلًا في الخزينة/البنك' });
          if (check.status === 'cleared' && data.status !== 'cleared' &&
              Logic.isPosted(getState(), 'check', check.id))
            return Promise.resolve({ ok: false, error: 'الشيك ده اترحّل خلاص — إلغِ سند الترحيل الأول لو عايز ترجّع حالته' });
        }
        check.status = data.status;
        check.statusHistory = (check.statusHistory || []).concat([{ status: data.status, date: new Date().toISOString().slice(0, 10) }]);
        saveItem('checks', check);
        audit('update', 'check', check.id, 'شيك ' + (check.checkNo || ''),
          'الحالة بقت: ' + data.status);
        break;
      }
      case 'saveAdvance': {
        var adv = data.item || {};
        var aamt = Number(adv.amount);
        if (!Number.isFinite(aamt) || aamt <= 0) return Promise.resolve({ ok: false, error: 'مبلغ السلفة لازم يكون أكبر من صفر' });
        if (typeof adv.settled === 'number' && adv.settled > aamt)
          return Promise.resolve({ ok: false, error: 'المبلغ المُسوّى أكبر من مبلغ السلفة نفسها' });
        if (adv.settled !== undefined && typeof Logic !== 'undefined') adv.settled = Logic.settledValue(adv);
        // الشخص لازم يكون جهة مكوّدة موجودة — إلا سلفة قديمة باسم حر
        var existingAdv = store.advances.find(function (x) { return x.id === adv.id; });
        if (!adv.partyId && !(existingAdv && !existingAdv.partyId))
          return Promise.resolve({ ok: false, error: 'اختار مين اللي أخد السلفة / العهدة' });
        if (adv.partyId && !store.parties.some(function (x) { return x.id === adv.partyId; }) &&
            !(existingAdv && existingAdv.partyId === adv.partyId))
          return Promise.resolve({ ok: false, error: 'الشخص المختار للسلفة مش موجود في الجهات — اختاره من قائمة الموظفين والمهندسين' });
        var aperr = periodError(adv.date, existingAdv ? 'تعديل سلفة / عهدة' : 'تسجيل سلفة / عهدة') ||
          (existingAdv ? periodError(existingAdv.date, 'تعديل سلفة / عهدة') : null);
        if (aperr) return Promise.resolve({ ok: false, error: aperr });
        if (!adv.voucherNo) adv.voucherNo = (existingAdv && existingAdv.voucherNo) ||
          ((typeof Logic !== 'undefined' && Logic.nextAdvanceNo) ? Logic.nextAdvanceNo(store.advances) : '');
        auditSave('advances', 'advance', adv,
          'سلفة / عهدة ' + adv.voucherNo + ' — ' + Logic.fmt(adv.amount) + ' جنيه');
        break;
      }
      case 'saveBudget': {
        var bud = data.item || {};
        var budErr = Logic.validateBudgetItem(getState(), bud);
        if (budErr) return Promise.resolve({ ok: false, error: budErr });
        bud.category = String(bud.category).trim();
        bud.planned = Number(bud.planned);
        bud.notes = String(bud.notes || '').trim();
        var existingBud = store.budgets.find(function (x) { return x.id === bud.id; });
        auditSave('budgets', 'budget', bud,
          'خطة تكلفة: ' + bud.category + ' — ' + Logic.fmt(bud.planned) + ' جنيه'
          + (existingBud ? ' (كانت ' + Logic.fmt(existingBud.planned) + ')' : ''));
        break;
      }
      case 'deleteBudget': return Promise.resolve(deleteBudget(data.id));
      case 'saveGuarantee': auditSave('guarantees', 'guarantee', data.item || {},
        'خطاب ضمان ' + ((data.item && data.item.kind) || '')); break;
      case 'saveRecurring': {
        var rec = data.item || {};
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields)
          Logic.mergeProtectedFields(store.recurring.find(function (x) { return x.id === rec.id; }), rec);
        auditSave('recurring', 'recurring', rec, 'مصروف متكرر: ' + (rec.name || ''));
        break;
      }
      case 'saveLabor': {
        var lab = data.item || {};
        var existingLab = store.labor.find(function (x) { return x.id === lab.id; });
        if (typeof Logic !== 'undefined' && Logic.mergeProtectedFields) {
          Logic.mergeProtectedFields(existingLab, lab);
          var perrLab = Logic.postedEditError(getState(), 'labor', existingLab, lab);
          if (perrLab) return Promise.resolve({ ok: false, error: perrLab });
        }
        if (existingLab && lab.status === undefined) lab.status = existingLab.status;
        var lperr = periodError(lab.date, existingLab ? 'تعديل يومية عمال' : 'تسجيل يومية عمال');
        if (lperr) return Promise.resolve({ ok: false, error: lperr });
        auditSave('labor', 'labor', lab, 'يومية عمال ' + (lab.date || ''));
        break;
      }
      case 'saveCashCount': auditSave('cashCounts', 'cashCount', data.item || {}, 'جرد خزينة'); break;
      case 'saveSettings': {
        var s = data.settings || {};
        var before = getState().settings;
        if (s.companyName != null) store.settings.companyName = s.companyName;
        if (s.taxRates) store.settings.taxRates = s.taxRates;
        if (s.idleLockMinutes != null) store.settings.idleLockMinutes = Number(s.idleLockMinutes);
        if (s.actorName != null) store.settings.actorName = String(s.actorName).trim();
        if (s.backupSchedule) store.settings.backupSchedule = {
          mode: Logic.BACKUP_SCHEDULE_MODES.includes(s.backupSchedule.mode)
            ? s.backupSchedule.mode : 'off',
          folder: String(s.backupSchedule.folder || ''),
          keep: Logic.normalizeBackupKeep(s.backupSchedule.keep)
        };
        if (s.fxRates) store.settings.fxRates = s.fxRates;
        if (s.uiZoom != null) store.settings.uiZoom = Logic.normalizeUiZoom(s.uiZoom);
        if (s.uiFont != null) store.settings.uiFont = Logic.normalizeUiFont(s.uiFont);
        if (s.uiLang != null) store.settings.uiLang = Logic.normalizeUiLang(s.uiLang);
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
      case 'runScheduledBackup': return Promise.resolve(runScheduledBackupIfDue(!!data.force));
      case 'chooseBackupFolder': return Promise.resolve({ ok: false,
        error: 'نسخة المتصفح ما تقدرش تختار مجلد — النسخة المجدولة بتنزل كملف في مجلد التنزيلات' });
      case 'wipeAll': return wipeAll(data.wipePassword);
      case 'exportBackup': {
        var exp = exportBackup();
        store.settings.lastBackupAt = new Date().toISOString();
        audit('backup', 'backup', null, 'تنزيل نسخة احتياطية', '');
        persist();
        exp.state = getState();
        return Promise.resolve(exp);
      }
      case 'exportEncryptedBackup':
        return encryptBackupJson(exportBackup().json, data.password).then(function (enc) {
          if (!enc.ok) return enc;
          store.settings.lastBackupAt = new Date().toISOString();
          audit('backup', 'backup', null, 'تنزيل نسخة احتياطية مشفرة بباسورد', '');
          persist();
          enc.state = getState();
          return enc;
        });
      case 'importBackup': return Promise.resolve(importBackup(data.json, data.password));
      case 'importParties': return Promise.resolve(importParties(data));
      case 'importBudgets': return Promise.resolve(importBudgets(data));
      case 'importChartAccounts': return Promise.resolve(importChartAccounts(data));
      case 'recordPrint': return Promise.resolve(recordPrint(data));
      case 'recordExport': return Promise.resolve(recordExport(data));
      case 'manualBackup': {
        var done = safetyDownload('يدوي');
        if (done) {
          store.settings.lastBackupAt = new Date().toISOString();
          audit('backup', 'backup', null, 'نسخة أمان يدوية (تنزيل ملف)', '');
          persist();
        }
        return Promise.resolve(done ? { ok: true, state: getState() }
          : { ok: false, error: 'ما قدرتش أنزّل ملف النسخة الاحتياطية' });
      }
      case 'seedDemo': {
        var hasData = TABLES.some(function (t) { return store[t].length; }) || store.journal.length > 0;
        if (hasData) return Promise.resolve({ ok: false, error: 'البيانات التجريبية ما تنفعش فوق بيانات موجودة فعلًا — ما اتغيرش حاجة' });
        seedDemo();
        break;
      }
      default: return Promise.resolve({ ok: false, error: 'أكشن غير معروف: ' + action });
    }
    persist();
    return Promise.resolve({ ok: true, state: getState() });
  }

  window.api = { call: handle };
})();
