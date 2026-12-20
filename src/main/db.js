'use strict';
/*
 * db.js — قاعدة البيانات المحلية SQLite (node:sqlite المدمجة في Node/Electron، بلا أي حزمة native أو تجميع)
 * - ملف واحد construction-erp.db في مجلد بيانات المستخدم.
 * - كل كيان في جدول مستقل، والبيانات التفصيلية JSON داخل عمود data
 *   لتسهيل التوسع، مع أعمدة مفهرسة للبحث السريع.
 * - القيود المحاسبية تُولّد تلقائيًا من كل عملية وتُحفظ في journal.
 * - الباسوردات مجزأة بـ scrypt مع ملح، ولا تُحفظ كنص صريح أبدًا.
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

let db = null;
let dbPath = null;
const sessionSecret = crypto.randomBytes(32).toString('hex');
function getSessionToken() { return sessionSecret; }
const PUBLIC_ACTIONS = new Set(['getState', 'login', 'logout']); // أكشنز القراءة والفتح بس من غير توكن
let currentUserId = null; // admin أو id مستخدم إضافي، في ذاكرة العملية بس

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
    throw err;
  } finally {
    txDepth--;
  }
}

function init(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  dbPath = path.join(userDataDir, 'construction-erp.db');
  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS journal (
      id TEXT PRIMARY KEY, date TEXT, voucher_no TEXT, tx_id TEXT, data TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_journal_date ON journal(date);
  `);
  for (const table of Object.values(TABLES)) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
      id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT
    )`);
  }
  if (!getSetting('companyName')) {
    setSetting('companyName', 'شركتي للمقاولات');
    setSetting('taxRates', JSON.stringify({ vat: 14, schedule: 8, withholding: 1 }));
    setSetting('idleLockMinutes', '0');
    seedDemo();
  }
  currentUserId = (!getSetting('openPasswordHash') && !appUsers().length) ? 'admin' : null;
  /* نسخة مجدولة مستحقة؟ تتعمل عند فتح البرنامج (v13) */
  try { runScheduledBackupIfDue(); } catch (e) { /* لا نعطّل الفتح بسبب النسخ */ }
  return dbPath;
}

/* ---------- إعدادات وباسوردات ---------- */
function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ' +
    'ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(password, stored) {
  if (!stored) return false;
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(String(password), salt, 64);
  return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

function parseSettingJson(key, fallback) {
  try { const v = JSON.parse(getSetting(key) || 'null'); return v == null ? fallback : v; }
  catch (e) { return fallback; }
}
function settingsState() {
  return {
    companyName: getSetting('companyName') || '',
    hasOpenPassword: !!getSetting('openPasswordHash'),
    hasWipePassword: !!getSetting('wipePasswordHash'),
    taxRates: parseSettingJson('taxRates', { vat: 14, schedule: 8, withholding: 1 }),
    idleLockMinutes: Number(getSetting('idleLockMinutes') || 0),
    actorName: getSetting('actorName') || '',
    closedThrough: getSetting('closedThrough') || '',
    backupSchedule: parseSettingJson('backupSchedule', { mode: 'off', folder: '' }),
    lastBackupAt: getSetting('lastBackupAt') || '',
    lastScheduledBackupAt: getSetting('lastScheduledBackupAt') || '',
    lastScheduledBackupPath: getSetting('lastScheduledBackupPath') || '',
    lastScheduledBackupError: getSetting('lastScheduledBackupError') || '',
    fxRates: parseSettingJson('fxRates', {}),
    uiZoom: Logic.normalizeUiZoom(getSetting('uiZoom')),
    uiFont: Logic.normalizeUiFont(getSetting('uiFont')),
    uiLang: Logic.normalizeUiLang(getSetting('uiLang')),
    deliveryAlertDays: Logic.normalizeDeliveryAlertDays(getSetting('deliveryAlertDays')),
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
function audit(action, entityType, entityId, label, details) {
  if (suppressAudit) return;
  const entry = Logic.makeAuditEntry({
    id: crypto.randomUUID(), actor: actorName(),
    action, entityType, entityId, label, details
  });
  saveItem('audit_log', entry);
  const n = db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n;
  if (n > 20000) {
    db.prepare('DELETE FROM audit_log WHERE id IN ' +
      '(SELECT id FROM audit_log ORDER BY json_extract(data,\'$.at\') ASC LIMIT 1000)').run();
  }
}
/* إقفال الفترة: رسالة بسيطة لغير المحاسب من المنطق المشترك */
function periodError(date, what) {
  return Logic.periodCloseError(
    { settings: { closedThrough: getSetting('closedThrough') || '' } }, date, what);
}

/* ---------- قراءة الحالة كاملة للواجهة ---------- */
function readTable(table) {
  return db.prepare(`SELECT data FROM ${table}`).all().map(r => JSON.parse(r.data));
}
/* ترقية v10: الجهات القديمة بلا كود تأخذ كودها الثابت أول فتح،
 * وتتحفظ في القاعدة — من غير ما يضيع أو يتغير أي بيانات تانية. */
function ensurePartyCodesPersist() {
  const parties = readTable('parties');
  const changed = Logic.ensurePartyCodes(parties);
  for (const party of changed) saveItem('parties', party);
}
function getStateInternal() {
  ensurePartyCodesPersist();
  const state = { settings: settingsState() };
  for (const [key, table] of Object.entries(TABLES)) state[key] = readTable(table);
  state.attachments = state.attachments.map(a => {
    const copy = Object.assign({}, a); delete copy.dataBase64; return copy;
  });
  state.journal = db.prepare('SELECT data FROM journal ORDER BY date, voucher_no')
    .all().map(r => JSON.parse(r.data));
  return state;
}
function getState() {
  /* لو فيه مستخدمون إضافيون أو باسورد فتح ولسه ما حصلش دخول،
   * الواجهة تشوف بيانات شاشة الدخول بس — لا فلوس ولا مشاريع. */
  if (!currentUser() && (appUsers().length || getSetting('openPasswordHash'))) {
    const state = { settings: settingsState(), journal: [] };
    for (const key of Object.keys(TABLES)) state[key] = [];
    return state;
  }
  return getStateInternal();
}

/* ---------- حفظ عام ---------- */
function saveItem(table, item) {
  if (!item.id) item.id = crypto.randomUUID();
  db.prepare(`INSERT INTO ${table}(id,data,updated_at) VALUES(?,?,?) ` +
    'ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
    .run(item.id, JSON.stringify(item), new Date().toISOString());
  return item;
}

function nextVoucherNo(kind) {
  const prefix = kind === 'receipt' ? 'قبض' : kind === 'payment' ? 'صرف' : 'تحويل';
  const rows = readTable('transactions').filter(t => t.kind === kind);
  const max = rows.reduce((m, t) => {
    const n = parseInt(String(t.voucherNo || '').split('-').pop(), 10);
    return Number.isFinite(n) ? Math.max(m, n) : m;
  }, 0);
  return prefix + '-' + String(max + 1).padStart(4, '0');
}

/* حفظ سند + توليد قيده المحاسبي في نفس الـtransaction.
 * v13: إقفال الفترة يمنع إنشاء/تعديل سند بتاريخ مقفل، والسند
 * الملغي ما يتعدلش (قيده الأصلي + العكسي محفوظين للتدقيق). */
function saveVoucher(tx, opts) {
  opts = opts || {};
  tx = tx || {};
  const existing = tx.id
    ? readTable('transactions').find(x => x.id === tx.id) : null;
  if (existing && existing.cancelled)
    return { ok: false, error: 'السند ده ملغي وقيده العكسي متسجل — ما ينفعش يتعدل. اعمل سند جديد لو محتاج تصحيح' };
  if (tx.cancelled && !opts.fromCancel)
    return { ok: false, error: 'إلغاء السند بيتم من زر الإلغاء عشان يتسجل سببه وقيده العكسي' };
  const err = Logic.validateVoucher(tx, getState());
  if (err) return { ok: false, error: err };
  const perr = periodError(tx.date, existing ? 'تعديل سند' : 'تسجيل سند') ||
    (existing ? periodError(existing.date, 'تعديل سند') : null);
  if (perr) return { ok: false, error: perr };
  if (!tx.id) tx.id = crypto.randomUUID();
  if (!tx.voucherNo) tx.voucherNo = nextVoucherNo(tx.kind);
  tx.cancelled = !!tx.cancelled;
  transaction(() => {
    saveItem('transactions', tx);
    db.prepare("DELETE FROM journal WHERE tx_id = ? AND " +
      "COALESCE(json_extract(data,'$.type'),'') != 'reversal'").run(tx.id);
    const entry = Logic.buildJournal(getState(), tx);
    if (!Logic.journalBalanced(entry)) throw new Error('القيد المحاسبي غير متوازن');
    entry.id = crypto.randomUUID();
    entry.txId = tx.id;
    db.prepare('INSERT INTO journal(id,date,voucher_no,tx_id,data) VALUES(?,?,?,?,?)')
      .run(entry.id, entry.date, entry.voucherNo, tx.id, JSON.stringify(entry));
  });
  if (!opts.skipAudit)
    audit(existing ? 'update' : 'create', 'transaction', tx.id,
      'سند ' + (tx.voucherNo || '') + ' — ' + Logic.fmt(Logic.txEgpTotal(getState(), tx)) + ' جنيه',
      (tx.description || '') + ' بتاريخ ' + tx.date);
  return { ok: true, state: getState() };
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
  const today = Logic.localDate();
  const perr = periodError(tx.date, 'إلغاء سند') || periodError(today, 'إلغاء سند');
  if (perr) return { ok: false, error: perr };
  const reason = String(opts.reason || '').trim();
  const state = getState();
  let original = state.journal.find(e => e.txId === tx.id && e.type !== 'reversal');
  transaction(() => {
    if (!original) {
      original = Logic.buildJournal(state, tx);
      original.id = crypto.randomUUID();
      original.txId = tx.id;
      db.prepare('INSERT INTO journal(id,date,voucher_no,tx_id,data) VALUES(?,?,?,?,?)')
        .run(original.id, original.date, original.voucherNo, tx.id, JSON.stringify(original));
    }
    const reversal = Logic.buildReversalEntry(original, {
      date: today, reason, actor: actorName(), txId: tx.id
    });
    if (!reversal || !Logic.journalBalanced(reversal))
      throw new Error('القيد العكسي غير متوازن');
    reversal.id = crypto.randomUUID();
    db.prepare('INSERT INTO journal(id,date,voucher_no,tx_id,data) VALUES(?,?,?,?,?)')
      .run(reversal.id, reversal.date, reversal.voucherNo, tx.id, JSON.stringify(reversal));
    tx.cancelled = true;
    tx.cancelledAt = today;
    tx.cancelReason = reason;
    tx.cancelledBy = actorName();
    saveItem('transactions', tx);
  });
  audit('cancel', 'transaction', tx.id,
    'سند ' + (tx.voucherNo || '') + ' — ' + Logic.fmt(Logic.txEgpTotal(getState(), tx)) + ' جنيه',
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
  const state = getState();
  const item = (state[table] || []).find(x => x.id === id);
  if (!item) return { ok: false, error: 'السجل مش موجود' };
  const refs = Logic.movementRefs(state, table, id);
  if (refs.has) return { ok: false, error: 'ما ينفعش يتحذف نهائيًا عشان ' + refs.reasons.join(' و') + ' — أرشفه بدل الحذف وهيتخفى من الشاشات' };
  if (table === 'billings') {
    const perr = periodError(item.date, 'حذف مستخلص');
    if (perr) return { ok: false, error: perr };
  }
  db.prepare(`DELETE FROM ${TABLES[table]} WHERE id = ?`).run(id);
  audit('delete',
    table === 'parties' ? 'party' : table === 'projects' ? 'project'
    : table === 'materials' ? 'material' : 'billing',
    id, item.name || item.number || id, 'حذف نهائي (بلا حركات مرتبطة)');
  return { ok: true, state: getState() };
}
/* ترحيل فعلي: سند حقيقي + تحديث المصدر في نفس الـtransaction */
function postSource(build, applySource, meta) {
  const built = build(getState());
  if (built.error) return { ok: false, error: built.error };
  const tx = built.tx;
  tx.id = crypto.randomUUID();
  tx.voucherNo = Logic.nextVoucherNo(getState(), tx.kind);
  let result;
  transaction(() => {
    result = saveVoucher(tx, { skipAudit: true });
    if (result.ok === false) throw new Error(result.error || 'ما اترحّلش');
    applySource(tx, built);
  });
  audit('post', (meta && meta.entityType) || 'transaction',
    (meta && meta.entityId) || tx.id,
    ((meta && meta.label) || 'ترحيل') + ' — سند ' + tx.voucherNo,
    Logic.fmt(Logic.txEgpTotal(getState(), tx)) + ' جنيه بتاريخ ' + tx.date);
  return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
}
function postCheck(data) {
  const row = db.prepare('SELECT data FROM checks WHERE id = ?').get(data.id);
  if (!row) return { ok: false, error: 'الشيك مش موجود' };
  const check = JSON.parse(row.data);
  return postSource(
    (state) => Logic.buildCheckPosting(state, check, data),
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
  const state = getState();
  if (Logic.hasBoq(state, projectId)) {
    project.contractValue = Logic.boqTotal(state, projectId);
    saveItem('projects', project);
  }
}
function saveBoqItem(item) {
  item = item || {};
  const existing = readTable('boq_items').find(x => x.id === item.id);
  const err = Logic.validateBoqItem(getState(), item, existing);
  if (err) return { ok: false, error: err };
  item.quantity = Logic.qtyRound(item.quantity);
  item.unitPrice = Logic.money(item.unitPrice);
  item.description = String(item.description).trim();
  transaction(() => { saveItem('boq_items', item); syncProjectValue(item.projectId); });
  audit(existing ? 'update' : 'create', 'boqItem', item.id,
    'بند مقايسة: ' + item.description, '');
  return { ok: true, state: getState() };
}
function deleteBoqItem(id) {
  const item = readTable('boq_items').find(x => x.id === id);
  const err = Logic.boqItemDeleteError(getState(), item);
  if (err) return { ok: false, error: err };
  transaction(() => {
    db.prepare('DELETE FROM boq_items WHERE id = ?').run(id);
    syncProjectValue(item.projectId);
  });
  audit('delete', 'boqItem', id, 'بند مقايسة: ' + (item.description || ''), '');
  return { ok: true, state: getState() };
}
function deleteBudget(id) {
  const item = readTable('budgets').find(x => x.id === id);
  const err = Logic.budgetDeleteError(getState(), id);
  if (err) return { ok: false, error: err };
  db.prepare('DELETE FROM budgets WHERE id = ?').run(id);
  audit('delete', 'budget', id,
    'بند خطة: ' + (item.category || '') + ' — ' + Logic.fmt(item.planned) + ' جنيه', '');
  return { ok: true, state: getState() };
}
function saveChangeOrder(item) {
  item = item || {};
  item.status = item.status || 'draft';
  const err = Logic.validateChangeOrder(getState(), item);
  if (err) return { ok: false, error: err };
  if (!item.number) {
    const max = readTable('change_orders').reduce((m, c) => {
      const n = parseInt(String(c.number || '').split('-').pop(), 10);
      return Number.isFinite(n) ? Math.max(m, n) : m;
    }, 0);
    item.number = 'أمر تغيير-' + String(max + 1).padStart(3, '0');
  }
  item.total = Logic.changeOrderTotal(item);
  const coExisting = readTable('change_orders').find(x => x.id === item.id);
  transaction(() => { saveItem('change_orders', item); syncProjectValue(item.projectId); });
  audit(coExisting ? 'update' : 'create', 'changeOrder', item.id,
    (item.number || 'أمر تغيير') + ' — ' + Logic.fmt(item.total) + ' جنيه',
    'الحالة: ' + item.status + (item.approvedBy ? ' — اعتماد: ' + item.approvedBy : ''));
  return { ok: true, state: getState() };
}
function deleteChangeOrder(id) {
  const item = readTable('change_orders').find(x => x.id === id);
  if (!item) return { ok: false, error: 'أمر التغيير مش موجود' };
  if (item.status === 'approved')
    return { ok: false, error: 'أمر التغيير المعتمد ما يتحذفش — غيّر حالته لمرفوض لو الاعتماد اتلغى، والسجل يفضل موجود' };
  transaction(() => {
    db.prepare('DELETE FROM change_orders WHERE id = ?').run(id);
    syncProjectValue(item.projectId);
  });
  audit('delete', 'changeOrder', id, item.number || 'أمر تغيير', '');
  return { ok: true, state: getState() };
}
/* استرداد احتجاز: سند قبض/صرف فعلي + سجل استرداد في نفس الـtransaction */
function releaseRetention(data) {
  const perr = periodError(data && data.date, 'تسجيل استرداد احتجاز');
  if (perr) return { ok: false, error: perr };
  const releaseId = crypto.randomUUID();
  const built = Logic.buildRetentionRelease(getState(), Object.assign({}, data, { id: releaseId }));
  if (built.error) return { ok: false, error: built.error };
  const tx = built.tx;
  tx.id = crypto.randomUUID();
  tx.voucherNo = Logic.nextVoucherNo(getState(), tx.kind);
  built.release.txId = tx.id;
  built.release.voucherNo = tx.voucherNo;
  transaction(() => {
    const r = saveVoucher(tx, { skipAudit: true });
    if (r.ok === false) throw new Error(r.error || 'ما اتسجلش الاسترداد');
    saveItem('retention_releases', built.release);
  });
  audit('create', 'retentionRelease', built.release.id,
    'استرداد احتجاز — ' + Logic.fmt(built.release.amount) + ' جنيه — سند ' + tx.voucherNo,
    'بتاريخ ' + tx.date);
  return { ok: true, state: getState(), voucherNo: tx.voucherNo, txId: tx.id };
}

/* ---------- المرحلة 4 (v14): مخازن ومشتريات ---------- */
function saveMaterial(item) {
  item = item || {};
  const existing = readTable('materials').find(x => x.id === item.id);
  Logic.mergeProtectedFields(existing, item);
  const err = Logic.validateMaterial(getState(), item, existing);
  if (err) return { ok: false, error: err };
  item.name = String(item.name).trim();
  item.unit = String(item.unit).trim();
  item.minQty = Number(item.minQty) > 0 ? Logic.qtyRound(item.minQty) : 0;
  if (!item.id) item.id = crypto.randomUUID();
  if (existing && existing.code) item.code = existing.code;
  else if (!item.code) item.code = Logic.nextMaterialCode(getState());
  saveItem('materials', item);
  audit(existing ? 'update' : 'create', 'material', item.id,
    item.code + ' — ' + item.name + ' (' + item.unit + ')', '');
  return { ok: true, state: getState(), id: item.id };
}
/* حركة مخزن: وارد بمورد ينشئ مستحق المورد معها في نفس الـtransaction */
function saveStockMove(data) {
  data = data || {};
  const state = getState();
  const existing = data.id ? readTable('stock_moves').find(x => x.id === data.id) : null;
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
  transaction(() => {
    saveItem('stock_moves', mv);
    if (prepared.billing) {
      prepared.billing.number = mv.number;
      saveItem('billings', prepared.billing);
    } else if (existing && existing.billingId) {
      db.prepare('DELETE FROM billings WHERE id = ?').run(existing.billingId);
    }
  });
  const mat = Logic.byId(getState().materials, mv.materialId);
  audit(existing ? 'update' : 'create', 'stockMove', mv.id,
    (Logic.STOCK_KIND[mv.kind] || mv.kind) + ' ' + mv.number + ' — ' +
    ((mat && mat.name) || '') + ' ' + mv.qty + ' ' + ((mat && mat.unit) || '') +
    ' — ' + Logic.fmt(mv.amount) + ' جنيه',
    Logic.locationLabel(getState(), mv.locationId) + ' بتاريخ ' + mv.date);
  return { ok: true, state: getState(), id: mv.id, number: mv.number };
}
function savePurchaseRequest(item) {
  item = item || {};
  const existing = readTable('purchase_requests').find(x => x.id === item.id);
  if (existing && existing.status !== 'draft' &&
      (state => (state.quotations || []).some(q => q.requestId === existing.id))(getState()))
    return { ok: false, error: 'طلب الشراء ده عليه عروض أسعار أصلًا — ما ينفعش تعدّل بنوده، اعمل طلب جديد بالتعديل' };
  const prepared = Logic.validatePurchaseRequest(getState(), item);
  if (prepared.error) return { ok: false, error: prepared.error };
  const doc = prepared.item;
  if (!doc.id) doc.id = crypto.randomUUID();
  if (!doc.number) doc.number = Logic.nextDocNo(getState(), 'purchaseRequests', 'طلب شراء');
  saveItem('purchase_requests', doc);
  audit(existing ? 'update' : 'create', 'purchaseRequest', doc.id,
    doc.number + ' — ' + (Logic.PR_STATUS[doc.status] || doc.status),
    doc.lines.map(l => l.description + ' ' + l.qty + ' ' + (l.unit || '')).join('، '));
  return { ok: true, state: getState(), id: doc.id, number: doc.number };
}
function purchaseRequestStatus(data) {
  data = data || {};
  const req = readTable('purchase_requests').find(x => x.id === data.id);
  if (!req) return { ok: false, error: 'طلب الشراء مش موجود' };
  if (!['approved', 'rejected', 'draft'].includes(data.status))
    return { ok: false, error: 'حالة طلب الشراء مش معروفة' };
  if (data.status === 'rejected' &&
      readTable('purchase_orders').some(o => o.requestId === req.id && o.status !== 'cancelled'))
    return { ok: false, error: 'في أمر توريد معمول من الطلب ده — ما ينفعش يترفض بعد ما اتورّد منه' };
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
  const existing = readTable('quotations').find(x => x.id === item.id);
  if (existing && readTable('purchase_orders')
      .some(o => o.quotationId === existing.id && o.status !== 'cancelled'))
    return { ok: false, error: 'العرض ده اتعمل منه أمر توريد أصلًا — ما ينفعش تعدّل أسعاره' };
  const prepared = Logic.validateQuotation(getState(), item);
  if (prepared.error) return { ok: false, error: prepared.error };
  const doc = prepared.item;
  if (!doc.id) doc.id = crypto.randomUUID();
  if (!doc.number) doc.number = Logic.nextDocNo(getState(), 'quotations', 'عرض سعر');
  saveItem('quotations', doc);
  const sup = Logic.byId(getState().parties, doc.supplierId);
  audit(existing ? 'update' : 'create', 'quotation', doc.id,
    doc.number + ' — ' + ((sup && sup.name) || '') + ' — ' +
    Logic.fmt(doc.total) + ' جنيه', '');
  return { ok: true, state: getState(), id: doc.id, number: doc.number };
}
/* اختيار عرض: المعتمد واحد بس لكل طلب، والباقي يفضل مسجل للمقارنة */
function selectQuotation(data) {
  data = data || {};
  const quote = readTable('quotations').find(x => x.id === data.id);
  if (!quote) return { ok: false, error: 'عرض السعر مش موجود' };
  const req = readTable('purchase_requests').find(x => x.id === quote.requestId);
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
  const sup = Logic.byId(getState().parties, quote.supplierId);
  audit('update', 'quotation', quote.id,
    'اعتماد عرض ' + (quote.number || '') + ' — ' + ((sup && sup.name) || '') +
    ' — ' + Logic.fmt(Logic.quotationTotal(quote)) + ' جنيه',
    'لطلب ' + (req.number || ''));
  return { ok: true, state: getState() };
}
function createPurchaseOrder(data) {
  data = data || {};
  const prepared = Logic.buildPurchaseOrder(getState(),
    Object.assign({}, data, { id: crypto.randomUUID() }));
  if (prepared.error) return { ok: false, error: prepared.error };
  const doc = prepared.item;
  doc.number = Logic.nextDocNo(getState(), 'purchaseOrders', 'أمر توريد');
  saveItem('purchase_orders', doc);
  const sup = Logic.byId(getState().parties, doc.supplierId);
  audit('create', 'purchaseOrder', doc.id,
    doc.number + ' — ' + ((sup && sup.name) || '') + ' — ' +
    Logic.fmt(doc.total) + ' جنيه',
    doc.expectedDate ? 'توريد متوقع ' + doc.expectedDate : '');
  return { ok: true, state: getState(), id: doc.id, number: doc.number };
}
function cancelPurchaseOrder(data) {
  data = data || {};
  const order = readTable('purchase_orders').find(x => x.id === data.id);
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
    ? readTable('goods_receipts').find(x => x.id === data.id) : null;
  if (data.id && !existing) return { ok: false, error: 'إذن الاستلام مش موجود' };
  const state = getState();
  if (existing) {
    const guard = Logic.movementDeleteError(state, 'goodsReceipt', existing.id);
    if (guard) return { ok: false, error: guard.replace('احذف', 'عدّل') };
  }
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
  transaction(() => {
    if (existing)
      db.prepare("DELETE FROM stock_moves WHERE json_extract(data,'$.receiptId') = ?")
        .run(existing.id);
    saveItem('goods_receipts', prepared.receipt);
    for (const mv of prepared.moves) saveItem('stock_moves', mv);
    saveItem('billings', prepared.billing);
  });
  const sup = Logic.byId(getState().parties, prepared.receipt.supplierId);
  audit(existing ? 'update' : 'create', 'goodsReceipt', receiptId,
    number + ' — ' + ((sup && sup.name) || '') + ' — ' +
    Logic.fmt(prepared.receipt.total) + ' جنيه',
    Logic.locationLabel(getState(), prepared.receipt.locationId) +
    ' بتاريخ ' + prepared.receipt.date);
  return { ok: true, state: getState(), id: receiptId, number };
}


/* ---------- v24: حذف/إلغاء موحد من «كل الحركات» ---------- */
function deleteMovement(data) {
  data = data || {};
  const type = data.type, id = data.id;
  const state0 = getState();
  let section = Logic.movementSectionOf(type);
  if (type === 'transaction') {
    const tx0 = (state0.transactions || []).find(x => x.id === id);
    if (tx0 && (tx0.kind === 'owner_in' || tx0.kind === 'owner_out')) section = 'owner';
  }
  const perr = Logic.permissionError(
    state0.settings && state0.settings.currentUser, section, 'delete');
  if (perr) return { ok: false, error: perr };
  const err = Logic.movementDeleteError(state0, type, id);
  if (err) return { ok: false, error: err };
  if (type === 'transaction')
    return cancelVoucher(id, { reason: data.reason || 'حذف من كل الحركات' });
  if (type === 'budget') return deleteBudget(id);
  if (type === 'boqItem') return deleteBoqItem(id);
  if (type === 'changeOrder') return deleteChangeOrder(id);
  if (type === 'openingEntry') return deleteOpeningEntry(id);
  if (type === 'manualEntry') return deleteManualEntry(id);
  if (type === 'purchaseOrder') return cancelPurchaseOrder({ id });
  const state = getState();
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
  let label = 'حركة';
  transaction(() => {
    if (type === 'advanceSettlement') {
      const item = readTable('advances').find(x => x.id === id);
      label = 'تسوية سلفة ' + (item.voucherNo || '');
      item.settled = 0;
      item.settledDate = '';
      saveItem('advances', item);
      return;
    }
    if (type === 'retentionRelease') {
      const rel = readTable('retention_releases').find(x => x.id === id);
      label = 'استرداد احتجاز ' + (rel.voucherNo || '');
      const tx = rel.txId
        ? readTable('transactions').find(x => x.id === rel.txId) : null;
      if (tx && !tx.cancelled) {
        const r = cancelVoucher(tx.id,
          { reason: data.reason || 'إلغاء استرداد احتجاز من كل الحركات' });
        if (r.ok === false) throw new Error(r.error);
      }
      db.prepare('DELETE FROM retention_releases WHERE id = ?').run(id);
      return;
    }
    const table = tableByType[type];
    const sqlTable = TABLES[table];
    const item = (state[table] || []).find(x => x.id === id) || {};
    label = item.name || item.number || item.voucherNo || item.description ||
      item.purpose || item.checkNo || type;
    if (type === 'stockMove' && item.billingId)
      db.prepare('DELETE FROM billings WHERE id = ?').run(item.billingId);
    if (type === 'goodsReceipt') {
      db.prepare("DELETE FROM stock_moves WHERE json_extract(data,'$.receiptId') = ?")
        .run(id);
      if (item.billingId)
        db.prepare('DELETE FROM billings WHERE id = ?').run(item.billingId);
    }
    db.prepare(`DELETE FROM ${sqlTable} WHERE id = ?`).run(id);
    if (type === 'boqItem' || type === 'changeOrder') syncProjectValue(item.projectId);
  });
  audit(type === 'advanceSettlement' ? 'cancel' : 'delete',
    entityByType[type] || (type === 'advanceSettlement' ? 'advance' : 'transaction'),
    id, label, data.reason ? 'سبب الحذف: ' + data.reason : 'حذف من كل الحركات');
  return { ok: true, state: getState() };
}
function updateRetentionRelease(data) {
  data = data || {};
  const existing = readTable('retention_releases').find(x => x.id === data.id);
  if (!existing) return { ok: false, error: 'استرداد الاحتجاز مش موجود' };
  const tx = existing.txId
    ? readTable('transactions').find(x => x.id === existing.txId) : null;
  if (!tx || tx.cancelled)
    return { ok: false, error: 'سند الاسترداد ملغي أو مش موجود — سجّل استردادًا جديدًا بدل تعديل الملغي' };
  const perr = periodError(data.date, 'تعديل استرداد احتجاز') ||
    periodError(existing.date, 'تعديل استرداد احتجاز');
  if (perr) return { ok: false, error: perr };
  const state = getState();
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
    const r = saveVoucher(built.tx, { skipAudit: true });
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
  const existing = readTable('purchase_orders').find(x => x.id === data.id);
  if (!existing) return { ok: false, error: 'أمر التوريد مش موجود' };
  if (!Logic.isDateStr(String(data.date || '').slice(0, 10)))
    return { ok: false, error: 'اكتب تاريخ صحيح لأمر التوريد' };
  if (data.expectedDate &&
      !Logic.isDateStr(String(data.expectedDate).slice(0, 10)))
    return { ok: false, error: 'تاريخ التوريد المتوقع مش صحيح' };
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
  if (!readTable(table).some(x => x.id === data.entityId))
    return { ok: false, error: 'السجل اللي هترفق عليه الملف مش موجود' };
  const buf = Buffer.from(String(data.dataBase64 || ''), 'base64');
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
  fs.writeFileSync(path.join(attachmentsDir(), meta.storedName), buf);
  saveItem('attachments', meta);
  audit('attachment_add', 'attachment', meta.id, attachmentLabel(meta),
    'على ' + (Logic.AUDIT_ENTITY_LABELS[data.entityType] || data.entityType));
  return { ok: true, state: getState(), attachmentId: meta.id };
}
function openAttachment(id) {
  const meta = readTable('attachments').find(x => x.id === id);
  if (!meta) return { ok: false, error: 'المرفق مش موجود' };
  const file = path.join(attachmentsDir(), path.basename(meta.storedName || ''));
  if (!meta.storedName || !fs.existsSync(file))
    return { ok: false, error: 'ملف المرفق نفسه مش موجود على الجهاز (يمكن النسخة الاحتياطية اللي اترجعت ما كانش فيها الملفات) — ارفعه تاني' };
  return { ok: true, name: meta.name, mime: meta.mime,
    dataBase64: fs.readFileSync(file).toString('base64') };
}
function deleteAttachment(id) {
  const meta = readTable('attachments').find(x => x.id === id);
  if (!meta) return { ok: false, error: 'المرفق مش موجود' };
  if (meta.storedName) {
    try { fs.unlinkSync(path.join(attachmentsDir(), path.basename(meta.storedName))); }
    catch (e) { /* الملف مش موجود أصلًا */ }
  }
  db.prepare('DELETE FROM attachments WHERE id = ?').run(id);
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
function closePeriod(data) {
  data = data || {};
  if (!Logic.isDateStr(String(data.date || '')))
    return { ok: false, error: 'اختار تاريخ إقفال صحيح' };
  if (!verifyOpenPasswordIfSet(data.password))
    return { ok: false, error: 'باسورد الفتح غلط — الفترة ما اتقفلتش' };
  const prev = getSetting('closedThrough') || '';
  setSetting('closedThrough', data.date);
  audit('period_close', 'period', null,
    'إقفال الفترة لحد ' + data.date, prev ? 'كان مقفل لحد ' + prev : '');
  return { ok: true, state: getState() };
}
function openPeriod(data) {
  data = data || {};
  if (!verifyOpenPasswordIfSet(data.password))
    return { ok: false, error: 'باسورد الفتح غلط — الفترة لسه مقفلة' };
  const prev = getSetting('closedThrough') || '';
  if (!prev) return { ok: false, error: 'مفيش فترة مقفلة أصلًا' };
  setSetting('closedThrough', '');
  audit('period_open', 'period', null, 'فتح الفترة اللي كانت مقفلة لحد ' + prev, '');
  return { ok: true, state: getState() };
}

/* قيود افتتاحية (وضع المحاسب): متوازنة إجباريًا وتدخل الميزان */
function saveOpeningEntry(item) {
  item = item || {};
  const existing = item.id
    ? readTable('opening_entries').find(x => x.id === item.id) : null;
  const err = Logic.validateOpeningEntry(item, getState());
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
  const item = readTable('opening_entries').find(x => x.id === id);
  if (!item) return { ok: false, error: 'القيد الافتتاحي مش موجود' };
  const perr = periodError(item.date, 'حذف قيد افتتاحي');
  if (perr) return { ok: false, error: perr };
  db.prepare('DELETE FROM opening_entries WHERE id = ?').run(id);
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
  const err = Logic.validateChartAccount(getState(), item, existing);
  if (err) return { ok: false, error: err };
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
  const err = Logic.chartAccountDeleteError(getState(), code);
  if (err) return { ok: false, error: err };
  const item = readTable('chart_accounts').find(x => String(x.code) === String(code));
  if (item) db.prepare('DELETE FROM chart_accounts WHERE id = ?').run(item.id);
  audit('chart_delete', 'chartAccount', item ? item.id : null,
    'حذف حساب دليل ' + code + (item ? ' — ' + item.name : ''), '');
  return { ok: true, state: getState() };
}
function saveManualEntry(item) {
  item = item || {};
  const existing = item.id
    ? readTable('manual_entries').find(x => x.id === item.id) : null;
  const err = Logic.validateManualEntry(item, getState());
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
  const item = readTable('manual_entries').find(x => x.id === id);
  if (!item) return { ok: false, error: 'القيد اليدوي مش موجود' };
  const perr = periodError(item.date, 'حذف قيد يدوي');
  if (perr) return { ok: false, error: perr };
  db.prepare('DELETE FROM manual_entries WHERE id = ?').run(id);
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
function encryptBackupJson(plainJson, password) {
  if (!password || String(password).length < 4)
    return { ok: false, error: 'باسورد النسخة المشفرة لازم يكون 4 حروف أو أرقام على الأقل — وخليه في مكان آمن، من غيره النسخة ما تتفتحش' };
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
  if (stored && !verifyPassword(wipePassword || '', stored)) {
    return { ok: false, error: 'باسورد المسح غلط، ما اتمسحش حاجة' };
  }
  const bak = autoBackup('pre-wipe');
  if (!bak.ok) return { ok: false, error: bak.error };
  transaction(() => {
    for (const table of Object.values(TABLES)) db.exec(`DELETE FROM ${table}`);
    db.exec('DELETE FROM journal');
  });
  try {
    const dir = attachmentsDir();
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
  } catch (e) { /* مجلد المرفقات مش موجود */ }
  setSetting('closedThrough', '');
  setSetting('lastBackupAt', '');
  saveAppUsers([]);
  currentUserId = 'admin';
  audit('wipe', 'data', null, 'مسح كل البيانات',
    'نسخة أمان قبل المسح: ' + (bak.name || ''));
  return { ok: true, state: getState(), backupPath: bak.path };
}

/* ---------- نسخ أمان تلقائية ---------- */
const BACKUP_KEEP = 10;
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
function autoBackup(reason) {
  try {
    const dir = backupsDir();
    const name = 'backup-' + backupStamp() + '-' + (reason || 'manual') + '.json';
    const file = path.join(dir, name);
    fs.writeFileSync(file, exportBackup().json, 'utf8');
    setSetting('lastBackupAt', new Date().toISOString());
    const files = fs.readdirSync(dir)
      .filter(f => /^backup-\d{8}-\d{6}-.+\.json$/.test(f))
      .sort();
    while (files.length > BACKUP_KEEP) {
      try { fs.unlinkSync(path.join(dir, files.shift())); } catch (e) { break; }
    }
    return { ok: true, path: file, name: name };
  } catch (err) {
    return { ok: false, error: 'ما قدرتش أعمل نسخة الأمان التلقائية (' + String(err && err.message || err) + '). العملية وقفت عشان بياناتك ما تضيعش.' };
  }
}

/* نسخة مجدولة (v13): يومي/أسبوعي من الإعدادات، في مجلد يختاره
 * المستخدم أو الافتراضي backups/scheduled جنب بيانات البرنامج.
 * بتتعمل عند فتح البرنامج لو مستحقة، وآخر نسخة بتتسجل عشان
 * تنبيه الرئيسية. */
function runScheduledBackupIfDue(force) {
  const settings = settingsState();
  if (!force && !Logic.scheduledBackupDue(settings, Logic.localDate()))
    return { ok: true, due: false };
  const schedule = Logic.backupScheduleOf(settings);
  if (!force && schedule.mode === 'off') return { ok: true, due: false };
  try {
    const dir = schedule.folder
      ? schedule.folder
      : path.join(backupsDir(), 'scheduled');
    fs.mkdirSync(dir, { recursive: true });
    const name = 'backup-' + backupStamp() + '-scheduled.json';
    const file = path.join(dir, name);
    fs.writeFileSync(file, exportBackup().json, 'utf8');
    const keep = Logic.normalizeBackupKeep(schedule.keep);
    const scheduledFiles = fs.readdirSync(dir)
      .filter(f => /^backup-\d{8}-\d{6}-scheduled\.json$/.test(f)).sort();
    while (scheduledFiles.length > keep) {
      try { fs.unlinkSync(path.join(dir, scheduledFiles.shift())); } catch (e) { break; }
    }
    const nowIso = new Date().toISOString();
    setSetting('lastBackupAt', nowIso);
    setSetting('lastScheduledBackupAt', nowIso);
    setSetting('lastScheduledBackupPath', file);
    setSetting('lastScheduledBackupError', '');
    audit('backup', 'backup', null, 'نسخة احتياطية مجدولة (' +
      (schedule.mode === 'weekly' ? 'أسبوعية' : 'يومية') + ')', file);
    return { ok: true, due: true, backupPath: file, backupName: name, state: getState() };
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
function exportBackup() {
  const state = getStateInternal();
  delete state.settings.hasOpenPassword;
  delete state.settings.hasWipePassword;
  delete state.settings.users;
  delete state.settings.currentUser;
  state.attachments = readTable('attachments').map(a => {
    const copy = Object.assign({}, a);
    const file = a.storedName
      ? path.join(attachmentsDir(), path.basename(a.storedName)) : null;
    if (file && fs.existsSync(file))
      copy.dataBase64 = fs.readFileSync(file).toString('base64');
    else copy.missing = true;
    return copy;
  });
  return { ok: true, json: JSON.stringify({
    app: 'construction-erp', version: Logic.BACKUP_VERSION, schema: Logic.BACKUP_VERSION,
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
  // تحقق كامل قبل أي مسح — نفس المدقق المشترك للنسختين (shared/logic.js)
  const check = Logic.validateImportBackup(parsed);
  if (!check.ok) {
    const extra = check.errors && check.errors.length > 1
      ? ' (+' + (check.errors.length - 1) + ' مشاكل تانية في الملف)' : '';
    return { ok: false, error: check.event + extra, errors: check.errors };
  }
  const state = check.state;
  Logic.ensurePartyCodes(state.parties || []); // نسخ v9 والأقدم بلا أكواد: تتولد هنا
  // نسخة أمان من البيانات الحالية قبل ما تتبدل — لو فشلت العملية تقف
  const bak = autoBackup('pre-import');
  if (!bak.ok) return { ok: false, error: bak.error };
  transaction(() => {
    for (const [key, table] of Object.entries(TABLES)) {
      db.exec(`DELETE FROM ${table}`);
      for (const item of state[key] || []) {
        if (key === 'attachments') {
          const meta = Object.assign({}, item);
          const data = meta.dataBase64;
          delete meta.dataBase64;
          if (data) {
            meta.storedName = meta.id + '.' +
              (Logic.ATTACHMENT_MIMES[meta.mime] || 'bin');
            fs.writeFileSync(path.join(attachmentsDir(), meta.storedName),
              Buffer.from(data, 'base64'));
            delete meta.missing;
          } else {
            meta.missing = true;
          }
          saveItem(table, meta);
        } else saveItem(table, item);
      }
    }
    db.exec('DELETE FROM journal');
    const journal = state.journal || [];
    if (journal.length) {
      for (const entry of journal) {
        db.prepare('INSERT INTO journal(id,date,voucher_no,tx_id,data) VALUES(?,?,?,?,?)')
          .run(entry.id || crypto.randomUUID(), entry.date, entry.voucherNo, entry.txId || null, JSON.stringify(entry));
      }
    } else {
      // النسخة من غير قيود محفوظة: نولّد القيود من العمليات بدل بيانات فاضية
      for (const tx of state.transactions || []) {
        if (tx.cancelled && !tx.cancelledAt) continue; // ملغي قديم بلا عكسي
        const entry = Logic.buildJournal(state, tx);
        entry.id = crypto.randomUUID();
        entry.txId = tx.id;
        db.prepare('INSERT INTO journal(id,date,voucher_no,tx_id,data) VALUES(?,?,?,?,?)')
          .run(entry.id, entry.date, entry.voucherNo, tx.id, JSON.stringify(entry));
        if (tx.cancelled && tx.cancelledAt) {
          const reversal = Logic.buildReversalEntry(entry, {
            date: tx.cancelledAt, reason: tx.cancelReason || '',
            actor: tx.cancelledBy || '', txId: tx.id
          });
          if (reversal) {
            reversal.id = crypto.randomUUID();
            db.prepare('INSERT INTO journal(id,date,voucher_no,tx_id,data) VALUES(?,?,?,?,?)')
              .run(reversal.id, reversal.date, reversal.voucherNo, tx.id, JSON.stringify(reversal));
          }
        }
      }
    }
    if (state.settings && typeof state.settings === 'object') {
      const st = state.settings;
      if (st.companyName) setSetting('companyName', st.companyName);
      if (st.taxRates) setSetting('taxRates', JSON.stringify(st.taxRates));
      if (st.idleLockMinutes != null) setSetting('idleLockMinutes', String(st.idleLockMinutes));
      setSetting('actorName', st.actorName || '');
      setSetting('closedThrough', st.closedThrough || '');
      setSetting('backupSchedule', JSON.stringify(st.backupSchedule || { mode: 'off', folder: '' }));
      setSetting('fxRates', JSON.stringify(st.fxRates || {}));
      if (st.uiZoom != null) setSetting('uiZoom', String(Logic.normalizeUiZoom(st.uiZoom)));
      if (st.uiFont != null) setSetting('uiFont', Logic.normalizeUiFont(st.uiFont));
      if (st.uiLang != null) setSetting('uiLang', Logic.normalizeUiLang(st.uiLang));
      if (st.deliveryAlertDays != null) setSetting('deliveryAlertDays', String(Logic.normalizeDeliveryAlertDays(st.deliveryAlertDays)));
      setSetting('lastBackupAt', st.lastBackupAt || '');
      setSetting('lastScheduledBackupAt', st.lastScheduledBackupAt || '');
      setSetting('lastScheduledBackupPath', st.lastScheduledBackupPath || '');
      setSetting('lastScheduledBackupError', st.lastScheduledBackupError || '');
    }
  });
  audit('import', 'backup', null, 'استرجاع نسخة احتياطية',
    'نسخة أمان قبل الاسترجاع: ' + (bak.name || ''));
  return { ok: true, state: getState(), backupPath: bak.path };
}

/* ---------- بيانات تجريبية مصرية ---------- */
function seedDemo() {
  suppressAudit = true;
  try { return seedDemoInner(); } finally { suppressAudit = false; }
}
function seedDemoInner() {
  const hasData = Object.values(TABLES)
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
    { id: id(), kind: 'client_cert', partyId: parties[0].id, projectId: projects[0].id, number: 'مستخلص-1', date: '2026-10-01', dueDate: '2026-10-31', gross: 2400000, retention: 120000, taxWithheld: 24000, vat: 0, net: 2256000, paid: 2227500, status: 'approved', description: 'مستخلص أعمال خرسانات ومباني' },
    { id: id(), kind: 'supplier_invoice', partyId: parties[2].id, projectId: projects[0].id, number: 'فاتورة-118', date: '2026-11-05', dueDate: '2026-12-05', gross: 480000, retention: 0, taxWithheld: 4800, vat: 0, net: 475200, paid: 200000, status: 'approved', description: 'توريد أسمنت' },
    { id: id(), kind: 'contractor_cert', partyId: parties[4].id, projectId: projects[0].id, number: 'مستخلص مقاول-3', date: '2026-11-20', dueDate: '2026-12-10', gross: 650000, retention: 32500, taxWithheld: 6500, vat: 0, net: 611000, paid: 505200, status: 'approved', description: 'أعمال خرسانات الدور الثالث' }
  ];
  const txs = [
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
  transaction(() => {
    accounts.forEach(a => saveItem('accounts', a));
    parties.forEach(p => saveItem('parties', p));
    projects.forEach(p => saveItem('projects', p));
    budgets.forEach(b => saveItem('budgets', b));
    billings.forEach(b => saveItem('billings', b));
    saveItem('checks', { id: id(), direction: 'in', checkNo: 'CHK-501', bankName: 'بنك مصر', partyId: parties[0].id, projectId: projects[0].id, amount: 28500, issueDate: '2026-12-01', dueDate: '2026-12-28', status: 'under_collection', accountId: accounts[1].id });
    saveItem('advances', { id: id(), voucherNo: 'عهدة-0001', partyId: parties[4].id, projectId: projects[0].id, amount: 100000, date: '2026-11-01', purpose: 'سلفة أعمال خرسانات', settled: 60000, settledDate: '2026-11-20', dueDate: '2026-12-20' });
    saveItem('advances', { id: id(), voucherNo: 'عهدة-0002', partyId: parties[6].id, projectId: projects[0].id, amount: 30000, date: '2026-12-02', purpose: 'عهدة مشتريات موقع', settled: 12000, settledDate: '2026-12-09', dueDate: '2026-12-25' });
    saveItem('advances', { id: id(), voucherNo: 'عهدة-0003', partyId: parties[7].id, projectId: projects[1].id, amount: 8000, date: '2026-12-06', purpose: 'سلفة على المرتب', settled: 0, dueDate: '2027-01-05' });
    saveItem('checks', { id: id(), direction: 'out', checkNo: 'CHK-902', bankName: 'بنك مصر', partyId: parties[2].id, projectId: projects[0].id, amount: 180000, issueDate: '2026-12-05', dueDate: '2026-12-22', status: 'pending', accountId: accounts[1].id });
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
}

/* حفظ عام مع تسجيل تدقيق (إنشاء/تعديل) — v13 */
function auditSave(table, entityType, item, label) {
  const existing = item && item.id
    ? readTable(table).find(x => x.id === item.id) : null;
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
    saveBilling: 'billings', saveBoqItem: 'boq_items',
    saveChangeOrder: 'change_orders', saveCheck: 'checks',
    saveAdvance: 'advances', saveBudget: 'budgets',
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
  try { return readTable(table).some(x => x.id === id); } catch (e) { return false; }
}
function permissionGuard(action, data) {
  if (action === 'getState' || action === 'login' || action === 'logout') return null;
  const user = currentUser();
  if (!user) {
    if (action === 'setupPasswords' && !appUsers().length &&
        !getSetting('openPasswordHash')) return null;
    return 'لازم تسجل دخول الأول';
  }
  if (user.role === 'admin') return null;
  if (action === 'saveSettings') {
    const keys = Object.keys((data && data.settings) || {});
    const personal = ['uiZoom', 'uiFont', 'uiLang'];
    if (keys.length && keys.every(k => personal.includes(k))) return null;
  }
  if (action === 'runScheduledBackup') return null;
  if (action === 'openAttachment' || action === 'deleteAttachment') {
    const meta = readTable('attachments').find(x => x.id === (data && data.id));
    if (meta) {
      data.entityType = meta.entityType;
      if (meta.entityType === 'party') {
        const party = readTable('parties').find(x => x.id === meta.entityId);
        data.entityKind = party && party.kind;
      }
      if (action === 'openAttachment')
        return Logic.permissionError(user,
          Logic.attachmentSection(meta.entityType, data.entityKind), 'view');
    }
  }
  if (action === 'addAttachment' && data && data.entityType === 'party' &&
      !data.entityKind) {
    const party = readTable('parties').find(x => x.id === data.entityId);
    data.entityKind = party && party.kind;
  }
  const req = Logic.actionPermissions(action, data, actionRecordExists(action, data));
  if (!req) return null;
  if (req.adminOnly) return 'العملية دي للمدير الرئيسي بس';
  for (const [section, op] of req) {
    const err = Logic.permissionError(user, section, op);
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
  if (!existing && password.length < 4)
    return { ok: false, error: 'باسورد المستخدم لازم يكون 4 حروف أو أرقام على الأقل' };
  if (password && password.length < 4)
    return { ok: false, error: 'باسورد المستخدم لازم يكون 4 حروف أو أرقام على الأقل' };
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
    imported: items.length, backupPath: bak.path, backupName: bak.name };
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
  const bak = autoBackup('pre-budget-import');
  if (!bak.ok) return bak;
  transaction(() => {
    for (const item of items) {
      const err = Logic.validateBudgetItem(getState(), item);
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
    backupPath:bak.path, backupName:bak.name };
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
    backupPath:bak.path, backupName:bak.name };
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

/* ---------- موجّه الأكشنز من الواجهة ---------- */
function handle(action, data) {
  data = data || {};
  if (!PUBLIC_ACTIONS.has(action) && data.sessionToken !== sessionSecret) {
    return { ok: false, error: 'جلسة غير موثقة: قفل البرنامج وافتحه تاني من الأيقونة بتاعته' };
  }
  const permErr = permissionGuard(action, data);
  if (permErr) return { ok: false, error: permErr };
  switch (action) {
    case 'getState': return { ok: true, state: getState() };
    case 'login': {
      const userId = data.userId || 'admin';
      if (userId === 'admin') {
        const stored = getSetting('openPasswordHash');
        if (stored && !verifyPassword(data.password || '', stored))
          return { ok: false, error: 'باسورد المدير الرئيسي غلط' };
        currentUserId = 'admin';
      } else {
        const user = appUsers().find(u => u.id === userId);
        if (!user || user.active === false)
          return { ok: false, error: 'المستخدم ده مش موجود أو متوقف' };
        if (!verifyPassword(data.password || '', user.passwordHash))
          return { ok: false, error: 'باسورد المستخدم غلط' };
        currentUserId = user.id;
      }
      audit('login', 'settings', currentUserId,
        'دخول المستخدم: ' + actorName(), '');
      return { ok: true, state: getState() };
    }
    case 'logout': {
      const who = actorName();
      currentUserId = null;
      if (appUsers().length || getSetting('openPasswordHash'))
        audit('logout', 'settings', null, 'خروج المستخدم: ' + who, '');
      return { ok: true, state: getState() };
    }
    case 'saveUser': return saveUser(data);
    case 'deleteUser': return deleteUser(data.id);
    case 'setupPasswords': {
      if (data.openPassword) setSetting('openPasswordHash', hashPassword(data.openPassword));
      if (data.wipePassword) setSetting('wipePasswordHash', hashPassword(data.wipePassword));
      audit('settings', 'settings', null, 'تعيين باسوردات البرنامج', '');
      return { ok: true, state: getState() };
    }
    case 'changePasswords': {
      const stored = getSetting('openPasswordHash');
      if (stored && !verifyPassword(data.currentOpen || '', stored)) {
        return { ok: false, error: 'باسورد الفتح الحالي غلط' };
      }
      if (data.newOpen) setSetting('openPasswordHash', hashPassword(data.newOpen));
      if (data.newWipe) setSetting('wipePasswordHash', hashPassword(data.newWipe));
      audit('settings', 'settings', null, 'تغيير باسوردات البرنامج',
        [data.newOpen ? 'باسورد الفتح' : '', data.newWipe ? 'باسورد المسح' : '']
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
      auditSave('accounts', 'account', accItem,
        accItem.name + ' (' + Logic.currencyLabel(Logic.currencyCodeOf(accItem)) + ')');
      break;
    }
    case 'saveParty': {
      const item = data.item || {};
      Logic.mergeProtectedFields(readTable('parties').find(x => x.id === item.id), item);
      if (!String(item.name || '').trim()) return { ok: false, error: 'اكتب الاسم الأول' };
      Logic.assignPartyCode(readTable('parties'), item); // كود ثابت فريد (EMP-0001…)
      auditSave('parties', 'party', item, (item.code ? item.code + ' — ' : '') + item.name);
      break;
    }
    case 'saveProject': {
      const item = data.item || {};
      Logic.mergeProtectedFields(readTable('projects').find(x => x.id === item.id), item);
      const rp = Number(item.retentionPct || 0);
      if (!Number.isFinite(rp) || rp < 0 || rp > 100)
        return { ok: false, error: 'نسبة احتجاز المشروع لازم تكون بين صفر و100%' };
      item.retentionPct = rp;
      auditSave('projects', 'project', item, item.name);
      syncProjectValue(item.id); // المقايسة هي اللي تحدد القيمة لو موجودة
      break;
    }
    case 'saveBilling': {
      const raw = data.item || {};
      Logic.mergeProtectedFields(readTable('billings').find(x => x.id === raw.id), raw);
      // الحساب والتحقق في المنطق المشترك: بنود منفذة/نسبة إنجاز/
      // احتجاز وخصومات باطن — ومنع تجاوز كمية المقايسة بلا أمر معتمد
      const existingBil = readTable('billings').find(x => x.id === raw.id);
      if ((existingBil && existingBil.source === 'goods_receipt') ||
          raw.source === 'goods_receipt')
        return { ok: false, error: 'ده مستحق استلام مواد مربوط بالمخزن — ما يتعدلش من هنا عشان ما يختلفش عن إذن الاستلام ورصيد المخزن. الدفع عليه بسند صرف على المورد مربوط بالاستلام' };
      const bperr = periodError(raw.date, existingBil ? 'تعديل مستخلص' : 'تسجيل مستخلص') ||
        (existingBil ? periodError(existingBil.date, 'تعديل مستخلص') : null);
      if (bperr) return { ok: false, error: bperr };
      const prepared = Logic.prepareBilling(getState(), raw);
      if (prepared.error) return { ok: false, error: prepared.error };
      auditSave('billings', 'billing', prepared.item,
        (prepared.item.number || 'مستخلص') + ' — صافي ' +
        Logic.fmt(prepared.item.net) + ' جنيه');
      break;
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
      const item = data.item || {};
      const existing = readTable('checks').find(x => x.id === item.id);
      Logic.mergeProtectedFields(existing, item);
      const perr = Logic.postedEditError(getState(), 'checks', existing, item);
      if (perr) return { ok: false, error: perr };
      const cperr = periodError(item.issueDate, existing ? 'تعديل شيك' : 'تسجيل شيك');
      if (cperr) return { ok: false, error: cperr };
      auditSave('checks', 'check', item, 'شيك ' + (item.checkNo || ''));
      break;
    }
    case 'checkStatus': {
      const row = db.prepare('SELECT data FROM checks WHERE id = ?').get(data.id);
      if (!row) return { ok: false, error: 'الشيك غير موجود' };
      const check = JSON.parse(row.data);
      if (data.status === 'cleared' && check.status !== 'cleared' &&
          !Logic.isPosted(getState(), 'check', check.id)) {
        return { ok: false, error: 'تحصيل/صرف الشيك بيتم بزر «ترحيل» عشان الفلوس تتحرك فعلًا في الخزينة/البنك' };
      }
      if (check.status === 'cleared' && data.status !== 'cleared' &&
          Logic.isPosted(getState(), 'check', check.id)) {
        return { ok: false, error: 'الشيك ده اترحّل خلاص — إلغِ سند الترحيل الأول لو عايز ترجّع حالته' };
      }
      check.status = data.status;
      check.statusHistory = (check.statusHistory || []).concat([{ status: data.status, date: new Date().toISOString().slice(0, 10) }]);
      saveItem('checks', check);
      audit('update', 'check', check.id, 'شيك ' + (check.checkNo || ''),
        'الحالة بقت: ' + data.status);
      break;
    }
    case 'saveAdvance': {
      const item = data.item || {};
      const amt = Number(item.amount);
      if (!Number.isFinite(amt) || amt <= 0)
        return { ok: false, error: 'مبلغ السلفة لازم يكون أكبر من صفر' };
      if (typeof item.settled === 'number' && item.settled > amt)
        return { ok: false, error: 'المبلغ المُسوّى أكبر من مبلغ السلفة نفسها' };
      // تطبيع: boolean القديم (true=كامل/ false=صفر) بيتحول لرقم عند الحفظ (توافق v7)
      if (item.settled !== undefined) item.settled = Logic.settledValue(item);
      // الشخص لازم يكون جهة مكوّدة موجودة فعلًا — إلا سلفة قديمة
      // مسجلة باسم حر/جهة اتمسحت: تعديلها يفضل شغال بنفس مرجعها
      const partiesNow = readTable('parties');
      const existingAdv = readTable('advances').find(x => x.id === item.id);
      if (!item.partyId && !(existingAdv && !existingAdv.partyId))
        return { ok: false, error: 'اختار مين اللي أخد السلفة / العهدة' };
      if (item.partyId && !partiesNow.some(x => x.id === item.partyId) &&
          !(existingAdv && existingAdv.partyId === item.partyId))
        return { ok: false, error: 'الشخص المختار للسلفة مش موجود في الجهات — اختاره من قائمة الموظفين والمهندسين' };
      const aperr = periodError(item.date, existingAdv ? 'تعديل سلفة / عهدة' : 'تسجيل سلفة / عهدة') ||
        (existingAdv ? periodError(existingAdv.date, 'تعديل سلفة / عهدة') : null);
      if (aperr) return { ok: false, error: aperr };
      if (!item.voucherNo) item.voucherNo = (existingAdv && existingAdv.voucherNo) ||
        Logic.nextAdvanceNo(readTable('advances'));
      auditSave('advances', 'advance', item,
        'سلفة / عهدة ' + item.voucherNo + ' — ' + Logic.fmt(item.amount) + ' جنيه');
      break;
    }
    case 'saveBudget': {
      const item = data.item || {};
      const berr = Logic.validateBudgetItem(getState(), item);
      if (berr) return { ok: false, error: berr };
      item.category = String(item.category).trim();
      item.planned = Number(item.planned);
      item.notes = String(item.notes || '').trim();
      const existingBud = readTable('budgets').find(x => x.id === item.id);
      auditSave('budgets', 'budget', item,
        'خطة تكلفة: ' + item.category + ' — ' + Logic.fmt(item.planned) + ' جنيه'
        + (existingBud ? ' (كانت ' + Logic.fmt(existingBud.planned) + ')' : ''));
      break;
    }
    case 'deleteBudget': return deleteBudget(data.id);
    case 'saveGuarantee': auditSave('guarantees', 'guarantee', data.item || {},
      'خطاب ضمان ' + ((data.item && data.item.kind) || '')); break;
    case 'saveRecurring': {
      const item = data.item || {};
      Logic.mergeProtectedFields(readTable('recurring').find(x => x.id === item.id), item);
      auditSave('recurring', 'recurring', item, 'مصروف متكرر: ' + (item.name || ''));
      break;
    }
    case 'saveLabor': {
      const item = data.item || {};
      const existing = readTable('labor').find(x => x.id === item.id);
      Logic.mergeProtectedFields(existing, item);
      const perr = Logic.postedEditError(getState(), 'labor', existing, item);
      if (perr) return { ok: false, error: perr };
      if (existing && item.status === undefined) item.status = existing.status;
      const lperr = periodError(item.date, existing ? 'تعديل يومية عمال' : 'تسجيل يومية عمال');
      if (lperr) return { ok: false, error: lperr };
      auditSave('labor', 'labor', item, 'يومية عمال ' + (item.date || ''));
      break;
    }
    case 'saveCashCount': auditSave('cash_counts', 'cashCount', data.item || {}, 'جرد خزينة'); break;
    case 'saveSettings': {
      const s = data.settings || {};
      const before = settingsState();
      if (s.companyName != null) setSetting('companyName', s.companyName);
      if (s.taxRates) setSetting('taxRates', JSON.stringify(s.taxRates));
      if (s.idleLockMinutes != null) setSetting('idleLockMinutes', String(s.idleLockMinutes));
      if (s.actorName != null) setSetting('actorName', String(s.actorName).trim());
      if (s.backupSchedule) setSetting('backupSchedule', JSON.stringify({
        mode: Logic.BACKUP_SCHEDULE_MODES.includes(s.backupSchedule.mode)
          ? s.backupSchedule.mode : 'off',
        folder: String(s.backupSchedule.folder || ''),
        keep: Logic.normalizeBackupKeep(s.backupSchedule.keep)
      }));
      if (s.fxRates) setSetting('fxRates', JSON.stringify(s.fxRates));
      if (s.uiZoom != null) setSetting('uiZoom', String(Logic.normalizeUiZoom(s.uiZoom)));
      if (s.uiFont != null) setSetting('uiFont', Logic.normalizeUiFont(s.uiFont));
      if (s.uiLang != null) setSetting('uiLang', Logic.normalizeUiLang(s.uiLang));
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
    case 'runScheduledBackup': return runScheduledBackupIfDue(!!data.force);
    case 'wipeAll': return wipeAll(data.wipePassword);
    case 'exportBackup': {
      const r = exportBackup();
      setSetting('lastBackupAt', new Date().toISOString());
      audit('backup', 'backup', null, 'تنزيل نسخة احتياطية', '');
      r.state = getState();
      return r;
    }
    case 'exportEncryptedBackup': {
      const enc = encryptBackupJson(exportBackup().json, data.password);
      if (!enc.ok) return enc;
      setSetting('lastBackupAt', new Date().toISOString());
      audit('backup', 'backup', null, 'تنزيل نسخة احتياطية مشفرة بباسورد', '');
      enc.state = getState();
      return enc;
    }
    case 'importBackup': return importBackup(data.json, data.password);
    case 'importParties': return importParties(data);
    case 'importBudgets': return importBudgets(data);
    case 'importChartAccounts': return importChartAccounts(data);
    case 'recordPrint': return recordPrint(data);
    case 'recordExport': return recordExport(data);
    case 'manualBackup': {
      const b = autoBackup('manual');
      if (b.ok) audit('backup', 'backup', null, 'نسخة أمان يدوية', b.path);
      return b.ok ? { ok: true, backupPath: b.path, backupName: b.name, state: getState() } : b;
    }
    case 'seedDemo': {
      const r = seedDemo();
      return r && r.ok === false ? r : { ok: true, state: getState() };
    }
    default: return { ok: false, error: 'أكشن غير معروف: ' + action };
  }
  return { ok: true, state: getState() };
}

module.exports = { init, handle, getState, getSessionToken, _dbPath: () => dbPath };
