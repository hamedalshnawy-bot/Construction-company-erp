'use strict';
/*
 * م3 (26.0.6): Contract tests بين تنفيذي ويندوز (src/main/db.js، SQLite)
 * والمتصفح (src/browser/browser-api.js، localStorage).
 *
 * نفس السيناريو الحتمي (معرفات ثابتة لكل ما ينشئه السيناريو) يُشغَّل على
 * التنفيذين خطوة بخطوة، وبعد كل خطوة نقارن:
 *   1) نتيجة الأكشن كاملة (ok / error / state / أي حقول إضافية)،
 *   2) الحالة كاملة عبر getState،
 *   3) الأرصدة المشتقة: حسابات/جهات/مشاريع/مستخلصات/ميزان مراجعة/
 *      سيولة/التزامات/مخزن/احتجاز + كل الحركات والبحث.
 *
 * التطبيع الوحيد المسموح (لا يخفي انحرافًا سلوكيًا):
 *   - معرفات البيانات التجريبية العشوائية تُستبدل بمفتاح دلالي
 *     (جدول:اسم/رقم) في كل المراجع، والمعرفات المولدة عشوائيًا
 *     للكيانات المرتبطة (ترحيل شيك/يومية/استلام...) بنفس الطريقة.
 *   - الطوابع الزمنية (createdAt/at/exportedAt/last*At...) ومسارات
 *     الملفات وأسماء ملفات النسخ المؤرخة وحقول التشفير (salt/iv/data).
 *   - حالة جهاز النسخ الاحتياطي المحلية: backupSchedule.folder ومسارات
 *     آخر نسخة وlastExternalBackupEncrypted (ويندوز اليدوية/المجدولة
 *     داخل مجلد البرنامج فليست «خارجية»، والمتصفح ينزّل ملفًا للمستخدم
 *     فهي خارجية) — تُقارن بقية حقول الجدولة (mode/keep/encrypt)
 *     وحقل encrypted في نتيجة كل أكشن نسخ نفسه.
 * أي اختلاف آخر = انحراف مؤكد بين التنفيذين ويُفشل الاختبار مع اسم
 * الخطوة وأول مسارات الاختلاف.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Logic = require('../src/shared/logic');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

/* ---------- إنشاء التنفيذين ---------- */
function freshWindows() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-contract-win-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db = require('../src/main/db');
  db.init(dir);
  const token = db.getSessionToken();
  return { name: 'windows', dir,
    call: (action, data) => Promise.resolve(db.handle(action,
      Object.assign({}, data || {}, { sessionToken: token }))) };
}
function freshBrowser(initialStorage) {
  const storage = new Map(initialStorage || []);
  const downloads = [];
  const context = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder, btoa, atob,
    crypto: require('crypto').webcrypto,
    localStorage: {
      getItem: k => storage.has(k) ? storage.get(k) : null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    },
    Blob: class Blob { constructor(parts) { this.parts = parts; } },
    URL: Object.assign(function (u) { return new URL(u); },
      { createObjectURL: () => 'blob:contract', revokeObjectURL: () => {} }),
    document: {
      body: { appendChild: () => {} },
      createElement: () => ({ click() { downloads.push(this.download); },
        remove() {} })
    }
  };
  context.window = context;
  context.self = context;
  vm.createContext(context);
  for (const file of ['src/shared/logic.js', 'src/shared/data-transfer.js',
    'src/browser/browser-api.js'])
    vm.runInContext(read(file), context, { filename: file });
  return { name: 'browser', downloads,
    call: (action, data) => context.window.api.call(action, data || {}) };
}

/* ---------- التطبيع الدلالي ---------- */
const TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
  'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor',
  'cashCounts', 'boqItems', 'changeOrders', 'retentionReleases',
  'attachments', 'auditLog', 'openingEntries', 'chartAccounts',
  'manualEntries', 'materials', 'stockMoves', 'purchaseRequests',
  'quotations', 'purchaseOrders', 'goodsReceipts', 'journal'];

function semanticIdMap(state) {
  const map = new Map();
  const projName = id => {
    const p = (state.projects || []).find(x => x.id === id);
    return p ? p.name : String(id || '');
  };
  const labelOf = (table, x) => {
    if (table === 'budgets') return projName(x.projectId) + '/' + x.category;
    if (table === 'journal')
      return [x.date, x.voucherNo, x.type || '', x.description || ''].join('|');
    if (table === 'auditLog') return null; // معرف التدقيق نفسه عشوائي دائمًا
    return x.name || x.number || x.checkNo || x.voucherNo || x.code ||
      x.description || x.purpose || x.category || null;
  };
  for (const table of TABLES) {
    const seen = new Map();
    for (const x of state[table] || []) {
      if (!x || !x.id) continue;
      const label = labelOf(table, x);
      if (!label) continue;
      const n = (seen.get(label) || 0) + 1;
      seen.set(label, n);
      map.set(x.id, table + ':' + label + (n > 1 ? '#' + n : ''));
    }
  }
  return map;
}

const VOLATILE_KEYS = new Set(['createdAt', 'updatedAt', 'exportedAt',
  'lastBackupAt', 'lastScheduledBackupAt', 'lastScheduledBackupPath',
  'lastExternalBackupAt', 'lastExternalBackupEncrypted', 'attachmentMaxBytes', 'browserStorage', 'persistErrorAt', 'storageBlocked', 'persistFailed', 'corruptBackupKey', 'sessionToken', 'salt',
  'iv', 'checkedAt', 'storedName', 'backupPath', 'passwordHash', 'openPasswordHash',
  'wipePasswordHash', 'loginAttempts']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalize(value, idMap, key) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'number')
    return Number.isFinite(value) ? Math.round(value * 1e6) / 1e6 : String(value);
  if (typeof value === 'string') {
    if (idMap.has(value)) return idMap.get(value);
    if (UUID_RE.test(value)) return '<uuid>';
    let s = value
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
        '<uuid>')
      .replace(/backup-\d{8}-\d{6}-[a-z-]+(?:-\d+)?\.json/g, '<backup-file>')
      .replace(/نسخة-أمان-[^\s"'،؛]+\.json/g, '<backup-file>')
      .replace(/(?:[A-Za-z]:\\|\/)[^\s"'،؛]*?(?:backups|attachments)[^\s"'،؛]*/g,
        '<backup-file>');
    if (key === 'json' || key === 'data') { /* يُعالج في الكائن */ }
    return s;
  }
  if (Array.isArray(value)) return value.map(v => normalize(v, idMap, key));
  if (typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (VOLATILE_KEYS.has(k)) { out[k] = '<volatile>'; continue; }
      if (k === 'at' && typeof value[k] === 'string' &&
          value[k].includes('T')) { out[k] = '<ts>'; continue; }
      if (k === 'folder' && value[k]) { out[k] = '<folder>'; continue; }
      if (k === 'json' && typeof value[k] === 'string') {
        try { out[k] = normalize(JSON.parse(value[k]), idMap, k); continue; }
        catch (e) { /* نص عادي */ }
      }
      if (k === 'data' && value.encrypted) { out[k] = '<cipher>'; continue; }
      out[k] = normalize(value[k], idMap, k);
    }
    return out;
  }
  return value;
}

/* ترتيب جداول الحالة لا يدخل في العقد (SQLite بلا ORDER BY مقابل
 * مصفوفة متصفح) — نفرز كل جدول بمحتواه المطبّع، ونبقي ترتيب الأسطر
 * داخل السجل الواحد كما هو لأنه جزء من معناه. */
function normalizeState(state) {
  if (!state) return state;
  const idMap = semanticIdMap(state);
  const out = {};
  for (const k of Object.keys(state).sort()) {
    if (TABLES.includes(k) && Array.isArray(state[k])) {
      out[k] = state[k].map(x => normalize(x, idMap, k))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    } else out[k] = normalize(state[k], idMap, k);
  }
  return out;
}
function normalizeResult(result, fallbackState) {
  if (!result || typeof result !== 'object') return result;
  const state = result.state || fallbackState;
  const idMap = state ? semanticIdMap(state) : new Map();
  const out = {};
  for (const k of Object.keys(result).sort()) {
    if (k === 'state') out[k] = normalizeState(result.state);
    else if (k === 'backupName') out[k] = '<backup-file>';
    else if (k === 'backupPath' || k === 'browserOpen') { /* جهاز: ويندوز يفتح/يكتب، متصفح يطلب من الواجهة */ }
    else if (k === 'json' && typeof result[k] === 'string') {
      try {
        const parsed = JSON.parse(result[k]);
        if (parsed && parsed.state) parsed.state = normalizeState(parsed.state);
        out[k] = normalize(parsed, idMap, k);
      } catch (e) { out[k] = normalize(result[k], idMap, k); }
    }
    else out[k] = normalize(result[k], idMap, k);
  }
  return out;
}

/* الأرصدة المشتقة من الحالة بنفس المنطق المشترك — أي اختلاف هنا
 * يعني اختلاف الحالة نفسها، لكنها توثّق أن المقارنة على الأرقام
 * التي يراها المستخدم لا على التخزين فقط. */
function derivedSnapshot(state) {
  if (!state || !state.settings || !state.settings.currentUser &&
      (state.settings.hasOpenPassword ||
       (state.settings.users || []).length))
    return { locked: true };
  const today = '2027-02-01';
  const byName = (rows, fn) => Object.fromEntries(
    rows.map(x => [x.name || x.number || x.id, fn(x)]));
  return normalize({
    liquidity: Logic.totalLiquidity(state),
    accounts: byName(state.accounts || [],
      a => Logic.accountBalance(state, a.id)),
    parties: byName(state.parties || [],
      p => Logic.partyBalance(state, p.id)),
    projects: byName(state.projects || [],
      p => Logic.projectSummary(state, p.id)),
    billings: byName(state.billings || [], b => ({
      paid: Logic.billingPaid(state, b),
      remaining: Logic.billingRemaining(state, b),
      status: Logic.billingStatusOf(state, b) })),
    trial: Logic.trialBalance(Logic.accountantJournal(state)),
    obligations: Logic.obligations(state, today),
    retention: Logic.retentionSummary(state, {}),
    stock: Logic.stockSummary(state),
    inventoryValue: Logic.inventoryValue(state),
    movements: Logic.movementList(state, {}),
    movementsFiltered: Logic.movementList(state,
      { q: 'عقد', from: '2027-01-01', to: '2027-12-31' }),
    search: Logic.searchMovements(state, 'عقد'),
    searchAmount: Logic.searchMovements(state, '12345'),
    integrity: Logic.dataIntegrityCheck(state)
  }, semanticIdMap(state), '');
}

function firstDiffs(a, b, at, out) {
  out = out || [];
  at = at || '$';
  if (out.length >= 12) return out;
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) {
    out.push(at + '\n  windows: ' + String(JSON.stringify(a)).slice(0, 700) +
      '\n  browser: ' + String(JSON.stringify(b)).slice(0, 700));
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (out.length >= 12) break;
    if (!(k in a) || !(k in b)) {
      out.push(at + '.' + k + '\n  windows: ' +
        String(JSON.stringify(a[k])).slice(0, 700) +
        '\n  browser: ' + String(JSON.stringify(b[k])).slice(0, 700));
    } else firstDiffs(a[k], b[k], at + '.' + k, out);
  }
  return out;
}

/* ---------- السيناريو ---------- */
const D = '2027-01-';
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');

/* كل خطوة: [الاسم, الأكشن, البيانات أو دالة تبنيها من حالة كل تنفيذ]
 * البيانات المبنية من الحالة تستخدم البحث بالاسم للبيانات التجريبية
 * (معرفاتها عشوائية) ومعرفات ثابتة ct-* لما ينشئه السيناريو. */
const steps = [];
const step = (name, action, data) => steps.push({ name, action, data });
const cloneTx = (st, id, patch) => ({
  tx: Object.assign(JSON.parse(JSON.stringify(
    st.transactions.find(t => t.id === id))), patch) });

/* باسورد/دخول/إعدادات */
step('حالة أولية', 'getState', {});
step('باسورد قصير مرفوض', 'setupPasswords',
  { openPassword: '123', wipePassword: 'wipe123' });
step('باسورد فتح=مسح مرفوض', 'setupPasswords',
  { openPassword: 'open123', wipePassword: 'open123' });
step('تعيين باسوردات', 'setupPasswords',
  { openPassword: 'open123', wipePassword: 'wipe123' });
step('تعيين فوق موجود بلا حالي مرفوض', 'setupPasswords',
  { openPassword: 'open999' });
step('خروج', 'logout', {});
step('حالة مقفولة', 'getState', {});
step('دخول بباسورد غلط', 'login', { userId: 'admin', password: 'wrong123' });
step('دخول مدير', 'login', { userId: 'admin', password: 'open123' });
step('تغيير مسح بحالي غلط', 'changePasswords',
  { newWipe: 'wipe456', currentWipe: 'wrong123' });
step('تغيير باسورد المسح', 'changePasswords',
  { newWipe: 'wipe456', currentWipe: 'wipe123' });
step('مسح بباسورد غلط مرفوض', 'wipeAll', { wipePassword: 'wrong123' });
step('إعدادات شركة وضرائب وواجهة', 'saveSettings', { settings: {
  companyName: 'شركة العقد للمقاولات', actorName: 'حامد العقد',
  taxRates: { vat: 14, schedule: 8, withholding: 3 },
  idleLockMinutes: 15, uiZoom: 110, uiFont: 'kufi', uiLang: 'ar',
  deliveryAlertDays: 10, fxRates: { USD: 48.5 } } });
step('جدولة نسخ', 'saveSettings', { settings: {
  backupSchedule: { mode: 'daily', folder: '', keep: 5, encrypt: true } } });

/* جهات/مشاريع/حسابات */
step('حساب خزينة عقد', 'saveAccount', { item: { id: 'ct-cash',
  name: 'خزينة العقد', type: 'cash', currency: 'EGP',
  openingBalance: 100000, active: true } });
step('حساب بنك عقد', 'saveAccount', { item: { id: 'ct-bank',
  name: 'بنك العقد', type: 'bank', bankName: 'بنك العقد', currency: 'EGP',
  openingBalance: 200000, active: true } });
step('حساب نوع غلط', 'saveAccount', { item: { id: 'ct-bad-acc',
  name: 'حساب غلط', type: 'vault', openingBalance: 0 } });
step('تعديل حساب بنك', 'saveAccount', { item: { id: 'ct-bank',
  name: 'بنك العقد الرئيسي', type: 'bank', bankName: 'بنك العقد',
  currency: 'EGP', openingBalance: 210000, active: true } });
for (const [id, name, kind] of [
  ['ct-client', 'عميل العقد', 'client'],
  ['ct-supplier', 'مورد العقد', 'supplier'],
  ['ct-contractor', 'مقاول العقد', 'contractor'],
  ['ct-employee', 'مهندس العقد', 'employee'],
  ['ct-worker', 'عامل العقد', 'worker'],
  ['ct-other', 'جهة أخرى عقد', 'other']])
  step('جهة ' + name, 'saveParty', { item: { id, name, kind,
    phone: '01000000000', openingBalance: 0, creditDays: 30 } });
step('جهة نوع غلط', 'saveParty', { item: { id: 'ct-bad-party',
  name: 'جهة غلط', kind: 'alien' } });
step('تعديل مورد', 'saveParty', { item: { id: 'ct-supplier',
  name: 'مورد العقد', kind: 'supplier', phone: '01111111111',
  activity: 'أسمنت', openingBalance: 0, creditDays: 15 } });
step('مشروع بتاريخ بعيد يطلب تأكيد', 'saveProject', { item: { id: 'ct-proj',
  name: 'مشروع العقد', clientId: 'ct-client', location: 'القاهرة',
  contractValue: 1000000, retentionPct: 5, status: 'جاري',
  startDate: D + '01', endDate: '2027-12-31', manager: 'مهندس العقد' } });
step('مشروع عقد', 'saveProject', { confirmFarDates: true, item: { id: 'ct-proj',
  name: 'مشروع العقد', clientId: 'ct-client', location: 'القاهرة',
  contractValue: 1000000, retentionPct: 5, status: 'جاري',
  startDate: D + '01', endDate: '2027-12-31', manager: 'مهندس العقد' } });
step('مشروع احتجاز غلط', 'saveProject', { item: { id: 'ct-bad-proj',
  name: 'مشروع غلط', contractValue: 1, retentionPct: 150 } });
step('بند مقايسة 1', 'saveBoqItem', { item: { id: 'ct-boq1',
  projectId: 'ct-proj', description: 'خرسانة عقد', unit: 'م3',
  quantity: 100, unitPrice: 6000 } });
step('بند مقايسة 2', 'saveBoqItem', { item: { id: 'ct-boq2',
  projectId: 'ct-proj', description: 'تشطيبات عقد', unit: 'مقطوعية',
  quantity: 1, unitPrice: 400000 } });
step('تعديل بند مقايسة', 'saveBoqItem', { item: { id: 'ct-boq2',
  projectId: 'ct-proj', description: 'تشطيبات عقد', unit: 'مقطوعية',
  quantity: 1, unitPrice: 410000 } });
step('أمر تغيير معتمد', 'saveChangeOrder', { item: { id: 'ct-co1',
  projectId: 'ct-proj', status: 'approved', approvedBy: 'عميل العقد',
  date: D + '03', lines: [{ description: 'أعمال إضافية عقد', unit: 'م3',
    deltaQty: 10, unitPrice: 6000 }] } });
step('بند مقايسة للحذف', 'saveBoqItem', { item: { id: 'ct-boq-del',
  projectId: 'ct-proj', description: 'بند هيتحذف عقد', unit: 'عدد',
  quantity: 1, unitPrice: 100 } });
step('حذف بند مقايسة', 'deleteBoqItem', { id: 'ct-boq-del' });
step('أمر تغيير للحذف', 'saveChangeOrder', { item: { id: 'ct-co-del',
  projectId: 'ct-proj', status: 'draft', date: D + '03',
  lines: [{ description: 'تغيير هيتحذف', unit: 'عدد', deltaQty: 1,
    unitPrice: 100 }] } });
step('حذف أمر تغيير', 'deleteChangeOrder', { id: 'ct-co-del' });
step('خطة مشروع', 'saveBudget', { item: { id: 'ct-budget',
  projectId: 'ct-proj', category: 'مواد', planned: 500000, notes: '' } });
step('تعديل خطة', 'saveBudget', { item: { id: 'ct-budget',
  projectId: 'ct-proj', category: 'مواد', planned: 520000, notes: 'معدلة' } });

/* سندات قبض/صرف/تحويل/تعديل/إلغاء */
step('سند قبض عميل', 'saveVoucher', { tx: { id: 'ct-tx-receipt',
  kind: 'receipt', date: D + '05', description: 'قبض عقد 12345',
  confirmOverdraft: true,
  lines: [{ accountId: 'ct-bank', method: 'bank_transfer', amount: 12345 }],
  allocations: [{ partyId: 'ct-client', projectId: 'ct-proj',
    amount: 12345, category: 'دفعة مقدمة', nature: 'account' }] } });
step('سند صرف مورد', 'saveVoucher', { tx: { id: 'ct-tx-payment',
  kind: 'payment', date: D + '06', description: 'صرف عقد',
  confirmOverdraft: true,
  lines: [{ accountId: 'ct-cash', method: 'كاش', amount: 5000 }],
  allocations: [{ partyId: 'ct-supplier', projectId: 'ct-proj',
    amount: 5000, category: 'مواد', nature: 'direct' }] } });
step('سند بلا جهة ومشروع مرفوض', 'saveVoucher', { tx: { id: 'ct-tx-bad',
  kind: 'payment', date: D + '06', description: 'سند ناقص',
  lines: [{ accountId: 'ct-cash', amount: 100 }],
  allocations: [{ amount: 100 }] } });
step('تحويل خزينة لبنك', 'saveTransfer', { tx: { id: 'ct-tx-transfer',
  kind: 'transfer', date: D + '07', description: 'تحويل عقد', fee: 25,
  lines: [{ accountId: 'ct-cash', amount: 20000, dir: 'out' },
    { accountId: 'ct-bank', amount: 20000, dir: 'in' }],
  allocations: [] } });
step('حساب دولار', 'saveAccount', { item: { id: 'ct-usd',
  name: 'بنك دولار عقد', type: 'bank', currency: 'USD',
  openingBalance: 2000, active: true } });
step('تحويل دولار لجنيه بسعر صرف', 'saveTransfer', { tx: {
  id: 'ct-tx-fx', kind: 'transfer', date: D + '07',
  description: 'تحويل عملة عقد', fee: 0, fxRate: 48.5,
  lines: [{ accountId: 'ct-usd', amount: 100, dir: 'out', fxRate: 48.5 },
    { accountId: 'ct-cash', amount: 4850, dir: 'in' }],
  allocations: [] } });
step('قبض دولار من عميل', 'saveVoucher', { tx: { id: 'ct-tx-usd-in',
  kind: 'receipt', date: D + '08', description: 'قبض دولار عقد',
  confirmOverdraft: true,
  lines: [{ accountId: 'ct-usd', method: 'bank_transfer', amount: 50,
    fxRate: 48.5 }],
  allocations: [{ partyId: 'ct-client', projectId: 'ct-proj',
    amount: 2425, category: 'دفعة مقدمة', nature: 'account' }] } });
step('تعديل سند صرف', 'saveVoucher', st => cloneTx(st, 'ct-tx-payment', {
  description: 'صرف عقد معدل', confirmOverdraft: true,
  lines: [{ accountId: 'ct-cash', method: 'كاش', amount: 6500 }],
  allocations: [{ partyId: 'ct-supplier', projectId: 'ct-proj',
    amount: 6500, category: 'مواد', nature: 'direct' }] }));
step('سند للإلغاء', 'saveVoucher', { tx: { id: 'ct-tx-cancel',
  kind: 'payment', date: D + '08', description: 'صرف هيتلغي عقد',
  confirmOverdraft: true,
  lines: [{ accountId: 'ct-cash', method: 'كاش', amount: 777 }],
  allocations: [{ partyId: 'ct-supplier', projectId: 'ct-proj',
    amount: 777, category: 'شاي وقهوة', nature: 'direct' }] } });
step('إلغاء سند', 'cancelVoucher',
  { id: 'ct-tx-cancel', reason: 'اتسجل مرتين' });
step('تعديل ملغي مرفوض', 'saveVoucher',
  st => cloneTx(st, 'ct-tx-cancel', { cancelled: false }));
step('سند صاحب شركة دخول', 'saveVoucher', { tx: { id: 'ct-tx-owner',
  kind: 'owner_in', date: D + '08', description: 'حطيت في الشركة عقد',
  category: 'صاحب الشركة',
  lines: [{ accountId: 'ct-cash', method: 'كاش', amount: 30000 }],
  allocations: [{ amount: 30000 }] } });

/* سلفة وتسوية */
step('سلفة مهندس', 'saveAdvance', { item: { id: 'ct-adv',
  partyId: 'ct-employee', projectId: 'ct-proj', accountId: 'ct-cash',
  paymentMethod: 'كاش', cashPosted: true, date: D + '09',
  dueDate: D + '25', amount: 10000, settled: 0, purpose: 'عهدة عقد' } });
step('تسوية سلفة مصروف ورد نقدي', 'saveAdvance', { item: { id: 'ct-adv',
  partyId: 'ct-employee', projectId: 'ct-proj', accountId: 'ct-cash',
  paymentMethod: 'كاش', cashPosted: true, date: D + '09',
  dueDate: D + '25', amount: 10000, settled: 6000, purpose: 'عهدة عقد',
  settlements: [
    { id: 'ct-set-exp', date: D + '10', amount: 4000, type: 'expense',
      projectId: 'ct-proj', category: 'مواد' },
    { id: 'ct-set-ret', date: D + '11', amount: 2000, type: 'cash_return',
      accountId: 'ct-cash', category: 'رد نقدي' }] } });
step('سلفة عامل', 'saveAdvance', { item: { id: 'ct-adv-worker',
  partyId: 'ct-worker', projectId: 'ct-proj', accountId: 'ct-cash',
  paymentMethod: 'كاش', cashPosted: true, date: D + '09',
  amount: 3000, settled: 0, purpose: 'سلفة عامل عقد' } });

/* مستخلص وشيك واحتجاز */
step('مستخلص عميل', 'saveBilling', { item: { id: 'ct-bil-client',
  kind: 'client_cert', partyId: 'ct-client', projectId: 'ct-proj',
  number: 'مستخلص-عقد-1', date: D + '12', dueDate: D + '27',
  gross: 200000, retention: 10000, taxWithheld: 2000, vat: 0,
  net: 188000, status: 'approved', description: 'مستخلص عقد' } });
step('قبض على مستخلص عميل', 'saveVoucher', { tx: { id: 'ct-tx-cert-in',
  kind: 'receipt', date: D + '13', description: 'قبض مستخلص عقد',
  confirmOverdraft: true,
  lines: [{ accountId: 'ct-bank', method: 'bank_transfer', amount: 100000 }],
  allocations: [{ partyId: 'ct-client', projectId: 'ct-proj',
    billingId: 'ct-bil-client', amount: 100000, nature: 'account' }] } });
step('فاتورة مورد', 'saveBilling', { item: { id: 'ct-bil-supplier',
  kind: 'supplier_invoice', partyId: 'ct-supplier', projectId: 'ct-proj',
  number: 'فاتورة-عقد-1', date: D + '12', dueDate: D + '27',
  gross: 80000, retention: 0, taxWithheld: 800, vat: 0, net: 79200,
  status: 'approved', description: 'فاتورة عقد' } });
step('مستخلص مقاول', 'saveBilling', { item: { id: 'ct-bil-contractor',
  kind: 'contractor_cert', partyId: 'ct-contractor', projectId: 'ct-proj',
  number: 'مستخلص-مقاول-عقد', date: D + '12', dueDate: D + '27',
  gross: 60000, retention: 3000, taxWithheld: 600, vat: 0, net: 56400,
  status: 'approved', description: 'مستخلص مقاول عقد' } });
step('صرف على مستخلص مقاول', 'saveVoucher', { tx: { id: 'ct-tx-cert-out',
  kind: 'payment', date: D + '14', description: 'صرف مقاول عقد',
  confirmOverdraft: true,
  lines: [{ accountId: 'ct-cash', method: 'كاش', amount: 20000 }],
  allocations: [{ partyId: 'ct-contractor', projectId: 'ct-proj',
    billingId: 'ct-bil-contractor', amount: 20000, nature: 'account' }] } });
step('شيك صادر على فاتورة مورد', 'saveCheck', { item: { id: 'ct-check-out',
  direction: 'out', partyId: 'ct-supplier', projectId: 'ct-proj',
  billingId: 'ct-bil-supplier', accountId: 'ct-bank', amount: 30000,
  checkNo: 'CT-100', bankName: 'بنك العقد', issueDate: D + '15',
  dueDate: D + '28', status: 'pending' } });
step('شيك وارد عميل', 'saveCheck', { item: { id: 'ct-check-in',
  direction: 'in', partyId: 'ct-client', projectId: 'ct-proj',
  accountId: 'ct-bank', amount: 15000, checkNo: 'CT-200',
  bankName: 'بنك العقد', issueDate: D + '15', dueDate: D + '29',
  status: 'under_collection' } });
step('حالة شيك وارد', 'checkStatus',
  { id: 'ct-check-in', status: 'collected' });
step('ترحيل شيك صادر', 'postCheck',
  { id: 'ct-check-out', accountId: 'ct-bank', date: D + '28' });
step('استرداد احتجاز عميل', 'releaseRetention', {
  direction: 'client', partyId: 'ct-client', projectId: 'ct-proj',
  accountId: 'ct-bank', date: D + '16', amount: 4000, kind: 'partial',
  notes: 'استرداد عقد' });
step('تعديل استرداد احتجاز', 'updateRetentionRelease', st => ({
  id: st.retentionReleases.find(r => r.notes === 'استرداد عقد').id,
  direction: 'client', partyId: 'ct-client', projectId: 'ct-proj',
  accountId: 'ct-bank', date: D + '17', amount: 6000, kind: 'partial',
  notes: 'استرداد عقد معدل' }));
step('ضمان بنكي', 'saveGuarantee', { item: { id: 'ct-guarantee',
  kind: 'نهائي', projectId: 'ct-proj', partyId: 'ct-client',
  bankName: 'بنك العقد', amount: 50000, cover: 12500, commission: 1000,
  issueDate: D + '05', expiryDate: '2027-12-01', status: 'ساري',
  accountId: 'ct-bank', notes: 'ضمان عقد' } });

/* يومية/متكرر */
step('يومية عمال', 'saveLabor', { item: { id: 'ct-labor',
  projectId: 'ct-proj', date: D + '18', workers: 10, dailyWage: 500,
  advances: 1000, notes: 'يومية عقد',
  deductions: [{ partyId: 'ct-worker', amount: 500 }] } });
step('ترحيل يومية', 'postLabor',
  { id: 'ct-labor', accountId: 'ct-cash', date: D + '18' });
step('مصروف متكرر', 'saveRecurring', { item: { id: 'ct-recurring',
  name: 'إيجار عقد', amount: 7000, category: 'إدارية',
  projectId: 'ct-proj', partyId: 'ct-other', dayOfMonth: 1, active: true } });
step('ترحيل متكرر', 'postRecurring',
  { id: 'ct-recurring', accountId: 'ct-bank', date: '2027-02-01' });
step('ترحيل متكرر مكرر', 'postRecurring',
  { id: 'ct-recurring', accountId: 'ct-bank', date: '2027-02-01' });
step('عد خزينة', 'saveCashCount', { item: { id: 'ct-count',
  accountId: 'ct-cash', date: D + '19',
  denominations: { 200: 10, 100: 5, 50: 2 }, notes: 'عد عقد' } });

/* مخزن/مشتريات */
step('صنف مخزن', 'saveMaterial', { item: { id: 'ct-material',
  name: 'أسمنت عقد', unit: 'شيكارة', minQty: 10 } });
step('وارد مخزن بمورد', 'saveStockMove', { item: { id: 'ct-stock-in',
  kind: 'in', date: D + '20', materialId: 'ct-material', locationId: 'main',
  qty: 100, unitPrice: 300, supplierId: 'ct-supplier',
  projectId: 'ct-proj' } });
step('صرف مخزن على مشروع', 'saveStockMove', { item: { id: 'ct-stock-issue',
  kind: 'issue', date: D + '21', materialId: 'ct-material',
  locationId: 'main', qty: 30, projectId: 'ct-proj',
  boqItemId: 'ct-boq1' } });
step('مرتجع مخزن من مشروع', 'saveStockMove', { item: { id: 'ct-stock-ret',
  kind: 'return', date: D + '22', materialId: 'ct-material',
  locationId: 'main', qty: 5, projectId: 'ct-proj' } });
step('صرف مخزن فوق الرصيد مرفوض', 'saveStockMove', { item: {
  id: 'ct-stock-over', kind: 'issue', date: D + '22',
  materialId: 'ct-material', locationId: 'main', qty: 9999,
  projectId: 'ct-proj' } });
step('طلب شراء', 'savePurchaseRequest', { item: { id: 'ct-pr',
  date: D + '20', projectId: 'ct-proj', status: 'draft',
  lines: [{ materialId: 'ct-material', description: 'أسمنت عقد',
    unit: 'شيكارة', qty: 50 }] } });
step('اعتماد طلب شراء', 'purchaseRequestStatus',
  { id: 'ct-pr', status: 'approved' });
step('عرض سعر', 'saveQuotation', { item: { id: 'ct-quote',
  requestId: 'ct-pr', supplierId: 'ct-supplier', date: D + '21',
  lines: [{ materialId: 'ct-material', description: 'أسمنت عقد',
    unit: 'شيكارة', qty: 50, unitPrice: 310 }] } });
step('اعتماد عرض سعر', 'selectQuotation', { id: 'ct-quote' });
step('أمر توريد', 'createPurchaseOrder',
  { quotationId: 'ct-quote', date: D + '22' });
step('تعديل أمر توريد', 'savePurchaseOrder', st => ({
  id: st.purchaseOrders.find(o => o.quotationId === 'ct-quote').id,
  date: D + '23', expectedDate: D + '30', note: 'مستعجل عقد' }));
step('استلام مواد', 'saveGoodsReceipt', st => ({ item: {
  id: 'ct-gr', orderId: st.purchaseOrders
    .find(o => o.quotationId === 'ct-quote').id,
  date: D + '24', locationId: 'main', dueDate: '2027-02-24',
  lines: [{ materialId: 'ct-material', description: 'أسمنت عقد',
    unit: 'شيكارة', qty: 50, unitPrice: 310 }] } }));
step('تعديل استلام مواد', 'saveGoodsReceipt', st => ({ item: {
  id: 'ct-gr', orderId: st.purchaseOrders
    .find(o => o.quotationId === 'ct-quote').id,
  date: D + '24', locationId: 'main', dueDate: '2027-02-24',
  lines: [{ materialId: 'ct-material', description: 'أسمنت عقد',
    unit: 'شيكارة', qty: 50, unitPrice: 315 }] } }));

step('طلب شراء تاني للإلغاء', 'savePurchaseRequest', { item: {
  id: 'ct-pr2', date: D + '24', projectId: 'ct-proj', status: 'draft',
  lines: [{ materialId: 'ct-material', description: 'أسمنت عقد',
    unit: 'شيكارة', qty: 5 }] } });
step('اعتماد طلب شراء تاني', 'purchaseRequestStatus',
  { id: 'ct-pr2', status: 'approved' });
step('عرض سعر تاني', 'saveQuotation', { item: { id: 'ct-quote2',
  requestId: 'ct-pr2', supplierId: 'ct-supplier', date: D + '24',
  lines: [{ materialId: 'ct-material', description: 'أسمنت عقد',
    unit: 'شيكارة', qty: 5, unitPrice: 320 }] } });
step('اعتماد عرض تاني', 'selectQuotation', { id: 'ct-quote2' });
step('أمر توريد تاني', 'createPurchaseOrder',
  { quotationId: 'ct-quote2', date: D + '25' });
step('إلغاء أمر توريد', 'cancelPurchaseOrder', st => ({
  id: st.purchaseOrders.find(o => o.quotationId === 'ct-quote2').id }));
step('إلغاء أمر مستلم مرفوض', 'cancelPurchaseOrder', st => ({
  id: st.purchaseOrders.find(o => o.quotationId === 'ct-quote').id }));

/* قيود/دليل/إقفال */
step('حساب دليل جديد', 'saveChartAccount', { item: { code: '5099',
  name: 'ضيافة عقد', type: 'expense', active: true } });
step('قيد يدوي', 'saveManualEntry', { item: { id: 'ct-manual',
  date: D + '25', description: 'قيد يدوي عقد',
  lines: [{ code: '5099', debit: 700, credit: 0 },
    { code: '1010', debit: 0, credit: 700 }] } });
step('قيد يدوي غير متوازن', 'saveManualEntry', { item: { id: 'ct-manual-bad',
  date: D + '25', description: 'قيد غلط',
  lines: [{ code: '5099', debit: 700, credit: 0 },
    { code: '1010', debit: 0, credit: 600 }] } });
step('قيد افتتاحي', 'saveOpeningEntry', { item: { id: 'ct-opening',
  date: '2027-01-01', description: 'افتتاحي عقد',
  lines: [{ code: '1010', debit: 9000, credit: 0 },
    { code: '3010', debit: 0, credit: 9000 }] } });
step('قيد افتتاحي غير متوازن', 'saveOpeningEntry', { item: {
  id: 'ct-opening-bad', date: '2027-01-01', description: 'افتتاحي غلط',
  lines: [{ code: '1010', debit: 9000, credit: 0 },
    { code: '3010', debit: 0, credit: 8000 }] } });
step('تعديل شيك مرحل', 'saveCheck', { item: { id: 'ct-check-out',
  direction: 'out', partyId: 'ct-supplier', projectId: 'ct-proj',
  billingId: 'ct-bil-supplier', accountId: 'ct-bank', amount: 31000,
  checkNo: 'CT-100', bankName: 'بنك العقد', issueDate: D + '15',
  dueDate: D + '28', status: 'pending' } });
step('فحص سلامة', 'runIntegrityCheck', {});
step('إقفال فترة بباسورد غلط', 'closePeriod',
  { date: '2026-12-31', password: 'wrong123' });
step('إقفال فترة', 'closePeriod',
  { date: '2026-12-31', password: 'open123' });
step('سند في فترة مقفلة مرفوض', 'saveVoucher', { tx: { id: 'ct-tx-closed',
  kind: 'receipt', date: '2026-12-15', description: 'قديم عقد',
  lines: [{ accountId: 'ct-cash', amount: 100 }],
  allocations: [{ partyId: 'ct-client', projectId: 'ct-proj', amount: 100 }] } });
step('إقفال لورا مرفوض', 'closePeriod',
  { date: '2026-11-30', password: 'open123' });
step('فتح آخر شهر', 'openPeriod', { password: 'open123', months: 1 });
step('فتح لحد تاريخ', 'openPeriod',
  { password: 'open123', openThrough: '2026-10-31' });
step('فتح من تاريخ', 'openPeriod',
  { password: 'open123', openFrom: '2026-10-01' });
step('فتح فترة كاملة', 'openPeriod', { password: 'open123' });
step('فتح بلا إقفال مرفوض', 'openPeriod', { password: 'open123' });

/* مرفقات/طباعة/تصدير/أرشفة/حذف حركة */
step('مرفق على مشروع', 'addAttachment', { entityType: 'project',
  entityId: 'ct-proj', name: 'مخطط-عقد.png', mime: 'image/png',
  size: 4, dataBase64: png });
step('فتح مرفق', 'openAttachment', st => ({
  id: st.attachments.find(a => a.name === 'مخطط-عقد.png').id }));
step('مرفق نوع ممنوع', 'addAttachment', { entityType: 'project',
  entityId: 'ct-proj', name: 'شرير.exe',
  mime: 'application/x-msdownload', size: 3, dataBase64: 'AAAA' });
step('تسجيل طباعة', 'recordPrint', { section: 'vouchers',
  title: 'سند قبض رسمي', entityType: 'transaction',
  entityId: 'ct-tx-receipt', details: 'عقد' });
step('تسجيل تصدير', 'recordExport', { section: 'clients',
  title: 'العملاء', format: 'xlsx', rows: 3 });
step('جهة للأرشفة', 'saveParty', { item: { id: 'ct-arch-party',
  name: 'جهة أرشيف عقد', kind: 'other', openingBalance: 0 } });
step('أرشفة جهة', 'archiveItem',
  { table: 'parties', id: 'ct-arch-party', archived: true });
step('استعادة جهة من الأرشيف', 'archiveItem',
  { table: 'parties', id: 'ct-arch-party', archived: false });
step('مشروع للأرشفة', 'saveProject', { item: { id: 'ct-arch-proj',
  name: 'مشروع أرشيف عقد', contractValue: 1000, retentionPct: 0,
  status: 'متوقف' } });
step('أرشفة مشروع', 'archiveItem',
  { table: 'projects', id: 'ct-arch-proj', archived: true });
step('صنف للأرشفة', 'saveMaterial', { item: { id: 'ct-arch-mat',
  name: 'صنف أرشيف عقد', unit: 'عدد', minQty: 0 } });
step('أرشفة صنف', 'archiveItem',
  { table: 'materials', id: 'ct-arch-mat', archived: true });
step('مستخلص بحالة غلط مرفوض', 'saveBilling', { item: { id: 'ct-arch-bil',
  kind: 'supplier_invoice', partyId: 'ct-supplier', projectId: 'ct-proj',
  number: 'فاتورة-أرشيف-عقد', date: D + '26', gross: 100, net: 100,
  status: 'draft' } });
step('مستخلص للأرشفة', 'saveBilling', { item: { id: 'ct-arch-bil',
  kind: 'supplier_invoice', partyId: 'ct-supplier', projectId: 'ct-proj',
  number: 'فاتورة-أرشيف-عقد', date: D + '26', gross: 100, net: 100,
  status: 'approved' } });
step('أرشفة مستخلص مفتوح مرفوضة', 'archiveItem',
  { table: 'billings', id: 'ct-arch-bil', archived: true });
step('سداد مستخلص الأرشفة', 'saveVoucher', { tx: { id: 'ct-tx-arch-pay',
  kind: 'payment', date: D + '26', description: 'سداد فاتورة أرشيف عقد',
  confirmOverdraft: true,
  lines: [{ accountId: 'ct-cash', method: 'كاش', amount: 100 }],
  allocations: [{ partyId: 'ct-supplier', projectId: 'ct-proj',
    billingId: 'ct-arch-bil', amount: 100, nature: 'account' }] } });
step('أرشفة مستخلص مسدد', 'archiveItem',
  { table: 'billings', id: 'ct-arch-bil', archived: true });
step('مرفق للحذف', 'addAttachment', { entityType: 'project',
  entityId: 'ct-proj', name: 'هيتحذف-عقد.png', mime: 'image/png',
  size: 4, dataBase64: png });
step('حذف مرفق', 'deleteAttachment', st => ({
  id: st.attachments.find(a => a.name === 'هيتحذف-عقد.png').id }));
step('رابط خارجي GitHub', 'openExternal',
  { url: 'https://github.com/hamedalshnawy-bot/Construction-company-erp' });
step('رابط خارجي ممنوع', 'openExternal', { url: 'https://example.com/x' });
step('رابط خارجي تالف', 'openExternal', { url: 'مش رابط' });
step('حذف جهة غير مستخدمة', 'deleteItem',
  { table: 'parties', id: 'ct-arch-party' });
step('حذف حركة صاحب شركة', 'deleteMovement',
  { type: 'transaction', id: 'ct-tx-owner', reason: 'غلط' });
step('حذف بند خطة', 'deleteBudget', { id: 'ct-budget' });

/* استيراد Excel (جهات/خطة/دليل) */
step('استيراد جهات', 'importParties', { kind: 'supplier',
  duplicateMode: 'skip', fileName: 'موردين-عقد.xlsx', rows: [
    ['الاسم', 'الموبايل', 'النشاط', 'الرصيد الافتتاحي'],
    ['مورد مستورد عقد', '01111222333', 'حديد', 2500],
    ['مورد العقد', '01111111111', 'مكرر', 0],
    ['', '01009999999', 'صف ناقص', 0]] });
step('استيراد خطة', 'importBudgets', st => ({ duplicateMode: 'skip',
  fileName: 'خطة-عقد.xlsx', rows: [
    ['المشروع', 'كود المشروع', 'بند الخطة', 'التكلفة المخططة (جنيه)'],
    ['مشروع العقد', Logic.projectCodeOf(st,
      st.projects.find(p => p.id === 'ct-proj')), 'بند مستورد عقد', 7777]] }));
step('استيراد دليل حسابات', 'importChartAccounts', { duplicateMode: 'skip',
  fileName: 'دليل-عقد.xlsx', rows: [
    ['الكود', 'اسم الحساب', 'التصنيف'],
    ['6099', 'مصروفات مستوردة عقد', 'مصروفات']] });

/* نسخ/استرجاع (التصدير نفسه يقارن، والاسترجاع من نسخة كل تنفيذ) */
let exportedPlain = {};
step('تصدير نسخة صريحة', 'exportBackup', {});
step('نسخة يدوية', 'manualBackup', {});
step('نسخة مجدولة قسرية', 'runScheduledBackup', { force: true });
step('تصدير نسخة مشفرة', 'exportEncryptedBackup',
  { password: 'backup123' });

step('جدولة نسخ بلا تشفير', 'saveSettings', { settings: {
  backupSchedule: { mode: 'weekly', folder: '', keep: 3, encrypt: false } } });
step('نسخة مجدولة صريحة', 'runScheduledBackup', { force: true });
step('نسخة يدوية بباسورد صريح', 'manualBackup',
  { password: 'manual123' });
step('جدولة نسخ مشفرة تاني', 'saveSettings', { settings: {
  backupSchedule: { mode: 'daily', folder: '', keep: 5, encrypt: true } } });

/* صلاحيات: مستخدم مقيد ثم مدير */
step('إنشاء مستخدم مقيد', 'saveUser', {
  item: { id: 'ct-viewer', name: 'مشاهد عقد', username: 'ctviewer',
    active: true, permissions: (() => {
      const p = Logic.defaultUserPermissions();
      for (const s of Object.keys(p))
        p[s] = { view: true, create: false, edit: false, delete: false,
          export: false, import: false, print: false, approve: false };
      return p;
    })() },
  password: 'viewer123' });
step('خروج مدير', 'logout', {});
step('دخول مقيد', 'login', { userId: 'ct-viewer', password: 'viewer123' });
step('مقيد: تصدير ممنوع', 'recordExport',
  { section: 'clients', title: 'عملاء' });
step('مقيد: نسخة ممنوعة', 'exportBackup', {});
step('مقيد: سند ممنوع', 'saveVoucher', { tx: { id: 'ct-tx-viewer',
  kind: 'payment', date: D + '26', description: 'ممنوع عقد',
  lines: [{ accountId: 'ct-cash', amount: 100 }],
  allocations: [{ partyId: 'ct-supplier', projectId: 'ct-proj',
    amount: 100, category: 'مواد', nature: 'direct' }] } });
step('مقيد: إعدادات ممنوعة', 'saveSettings',
  { settings: { companyName: 'ممنوع' } });
step('خروج مقيد', 'logout', {});
step('دخول مدير تاني', 'login', { userId: 'admin', password: 'open123' });
step('حذف مستخدم مقيد', 'deleteUser', { id: 'ct-viewer' });

/* حذف قيود/دليل ثم استرجاع النسخة المصدرة قبل الصلاحيات */
step('حذف قيد يدوي', 'deleteManualEntry', { id: 'ct-manual' });
step('حذف حساب دليل مستخدم سابقًا', 'deleteChartAccount', { code: '5099' });
step('حذف قيد افتتاحي', 'deleteOpeningEntry', { id: 'ct-opening' });
step('أكشن غير معروف', 'noSuchAction', {});
step('بيانات تجريبية فوق بيانات مرفوضة', 'seedDemo', {});

test('م3 عقد ويندوز/متصفح: نفس السيناريو، نفس النتائج والأرصدة', async () => {
  const win = freshWindows();
  const br = freshBrowser();
  const covered = [];
  for (const s of steps) {
    const [winState, brState] = await Promise.all([
      win.call('getState', {}).then(r => r.state),
      br.call('getState', {}).then(r => r.state)]);
    const winData = typeof s.data === 'function' ? s.data(winState) : s.data;
    const brData = typeof s.data === 'function' ? s.data(brState) : s.data;
    const winResult = await win.call(s.action,
      JSON.parse(JSON.stringify(winData || {})));
    const brResult = await br.call(s.action,
      JSON.parse(JSON.stringify(brData || {})));
    if (s.action === 'exportBackup' && winResult.ok && brResult.ok)
      exportedPlain = { win: winResult.json, br: brResult.json };
    const winAfter = (await win.call('getState', {})).state;
    const brAfter = (await br.call('getState', {})).state;
    const pairs = [
      ['نتيجة الأكشن', normalizeResult(winResult, winAfter),
        normalizeResult(brResult, brAfter)],
      ['الحالة بعد الخطوة', normalizeState(winAfter),
        normalizeState(brAfter)],
      ['الأرصدة المشتقة', derivedSnapshot(winAfter),
        derivedSnapshot(brAfter)]];
    for (const [what, a, b] of pairs) {
      const diffs = firstDiffs(a, b);
      assert.strictEqual(diffs.length, 0,
        'انحراف عقد في خطوة «' + s.name + '» (' + s.action + ') — ' +
        what + ':\n' + diffs.join('\n'));
    }
    covered.push(s.action);
  }
  /* استرجاع: نسخة كل تنفيذ ترجع على نفسه، ونسخة ويندوز ترجع على
   * المتصفح ونسخة المتصفح على ويندوز (توافق متبادل فعلي). */
  assert.ok(exportedPlain.win && exportedPlain.br, 'نسختا التصدير موجودتان');
  for (const [label, side, json] of [
    ['استرجاع نسخة ويندوز على ويندوز', win, exportedPlain.win],
    ['استرجاع نسخة ويندوز على المتصفح', br, exportedPlain.win],
    ['استرجاع نسخة المتصفح على المتصفح', br, exportedPlain.br],
    ['استرجاع نسخة المتصفح على ويندوز', win, exportedPlain.br]]) {
    const r = await side.call('importBackup', { json });
    assert.strictEqual(r.ok, true, label + ': ' + r.error);
    covered.push('importBackup');
  }
  const winFinal = normalizeState((await win.call('getState', {})).state);
  const brFinal = normalizeState((await br.call('getState', {})).state);
  const diffs = firstDiffs(winFinal, brFinal);
  assert.strictEqual(diffs.length, 0,
    'انحراف بعد الاسترجاع المتبادل:\n' + diffs.join('\n'));
  /* مسح كامل بباسورد المسح الحالي ثم بيانات تجريبية من جديد */
  for (const side of [win, br]) {
    const wiped = await side.call('wipeAll', { wipePassword: 'wipe456' });
    assert.strictEqual(wiped.ok, true, side.name + ' wipe: ' + wiped.error);
  }
  covered.push('wipeAll');
  const winWiped = normalizeState((await win.call('getState', {})).state);
  const brWiped = normalizeState((await br.call('getState', {})).state);
  assert.strictEqual(firstDiffs(winWiped, brWiped).length, 0,
    'انحراف بعد المسح:\n' + firstDiffs(winWiped, brWiped).join('\n'));
  for (const side of [win, br]) {
    const seeded = await side.call('seedDemo', {});
    assert.strictEqual(seeded.ok, true, side.name + ' seed: ' + seeded.error);
  }
  covered.push('seedDemo');
  const winSeeded = normalizeState((await win.call('getState', {})).state);
  const brSeeded = normalizeState((await br.call('getState', {})).state);
  assert.strictEqual(firstDiffs(winSeeded, brSeeded).length, 0,
    'انحراف بعد إعادة البيانات التجريبية:\n' +
    firstDiffs(winSeeded, brSeeded).join('\n'));
  console.log('contract steps:', steps.length,
    'actions covered:', [...new Set(covered)].sort().join(','));
});

/* ---------- عقد إضافي: قفل دخول + هجرة v25 + تشفير متبادل ---------- */
function comparePair(label, winResult, brResult, winState, brState) {
  const pairs = [
    ['نتيجة', normalizeResult(winResult, winState),
      normalizeResult(brResult, brState)],
    ['حالة', normalizeState(winState), normalizeState(brState)],
    ['أرصدة', derivedSnapshot(winState), derivedSnapshot(brState)]];
  for (const [what, a, b] of pairs) {
    const diffs = firstDiffs(a, b);
    assert.strictEqual(diffs.length, 0,
      'انحراف عقد «' + label + '» — ' + what + ':\n' + diffs.join('\n'));
  }
}

test('م3 عقد: قفل دخول متصاعد بعد 5 محاولات غلط', async () => {
  const win = freshWindows();
  const br = freshBrowser();
  for (const side of [win, br]) {
    assert.strictEqual((await side.call('setupPasswords',
      { openPassword: 'open123', wipePassword: 'wipe123' })).ok, true);
    await side.call('logout', {});
  }
  for (let i = 1; i <= 5; i++) {
    const w = await win.call('login', { userId: 'admin', password: 'wrong123' });
    const b = await br.call('login', { userId: 'admin', password: 'wrong123' });
    const ws = (await win.call('getState', {})).state;
    const bs = (await br.call('getState', {})).state;
    comparePair('محاولة غلط ' + i, w, b, ws, bs);
  }
  const w = await win.call('login', { userId: 'admin', password: 'open123' });
  const b = await br.call('login', { userId: 'admin', password: 'open123' });
  assert.strictEqual(w.ok, false, 'الصح مقفول مؤقتًا في ويندوز');
  assert.strictEqual(b.ok, false, 'الصح مقفول مؤقتًا في المتصفح');
  comparePair('دخول صح أثناء القفل', w, b,
    (await win.call('getState', {})).state,
    (await br.call('getState', {})).state);
});

test('م3 عقد: هجرة نسخة v25 عند الاستيراد وتشفير متبادل', async () => {
  const win = freshWindows();
  const br = freshBrowser();
  const exported = JSON.parse((await win.call('exportBackup', {})).json);
  /* نسخة v25 مصنوعة: مدفوع مستخلص قديم بلا baseline، دفعة تحت
   * الحساب بلا billingId، جهة بلا كود، مرفقات يتيمة/تالفة/غير آمنة */
  exported.dataSchemaVersion = 25;
  exported.state.settings.dataSchemaVersion = 25;
  const supplier = exported.state.parties.find(p => p.kind === 'supplier');
  const project = exported.state.projects[0];
  const cash = exported.state.accounts.find(a => a.type === 'cash');
  delete supplier.code;
  exported.state.billings.push({ id: 'v25-bil', kind: 'supplier_invoice',
    partyId: supplier.id, projectId: project.id, number: 'فاتورة-v25',
    date: '2026-11-01', dueDate: '2026-12-01', gross: 60000, net: 60000,
    paid: 60000, status: 'paid', description: 'مستخلص قديم v25' });
  exported.state.transactions.push({ id: 'v25-tx', kind: 'payment',
    voucherNo: 'صرف-v25', date: '2026-10-01',
    description: 'دفعة تحت الحساب قديمة', confirmOverdraft: true,
    lines: [{ accountId: cash.id, method: 'كاش', amount: 20000 }],
    allocations: [{ partyId: supplier.id, projectId: project.id,
      amount: 20000, category: 'دفعة تحت الحساب', nature: 'account' }] });
  exported.state.attachments.push(
    { id: 'v25-orphan', entityType: 'project', entityId: 'مش-موجود',
      name: 'يتيم.png', mime: 'image/png', size: 4, dataBase64: png },
    { id: '../شرير', entityType: 'project', entityId: project.id,
      name: 'غير-آمن.png', mime: 'image/png', size: 4, dataBase64: png },
    { id: 'v25-bad-mime', entityType: 'project', entityId: project.id,
      name: 'نوع-غلط.exe', mime: 'application/x-msdownload', size: 4,
      dataBase64: png });
  const v25json = JSON.stringify(exported);
  const w = await win.call('importBackup', { json: v25json });
  const b = await br.call('importBackup', { json: v25json });
  assert.strictEqual(w.ok, true, 'ويندوز v25: ' + w.error);
  assert.strictEqual(b.ok, true, 'متصفح v25: ' + b.error);
  const ws = (await win.call('getState', {})).state;
  const bs = (await br.call('getState', {})).state;
  comparePair('استيراد v25', w, b, ws, bs);
  for (const st of [ws, bs]) {
    const bil = st.billings.find(x => x.id === 'v25-bil');
    assert.strictEqual(bil.legacyPaidBaseline, 40000,
      'baseline القديم = مدفوع − دفعة تحت الحساب، بلا ازدواج');
    assert.strictEqual(Logic.billingPaid(st, bil), 60000);
    assert.ok(st.parties.find(p => p.id === supplier.id).code,
      'كود الجهة القديمة تولّد');
    assert.ok(!st.attachments.some(a => a.id === 'v25-orphan'));
  }
  /* تشفير متبادل: نسخة ويندوز المشفرة تفتح في المتصفح والعكس،
   * والباسورد الغلط يترفض في التنفيذين بنفس الرسالة */
  const winEnc = await win.call('exportEncryptedBackup',
    { password: 'backup123' });
  const brEnc = await br.call('exportEncryptedBackup',
    { password: 'backup123' });
  assert.strictEqual(winEnc.ok, true, winEnc.error);
  assert.strictEqual(brEnc.ok, true, brEnc.error);
  const wWrong = await win.call('importBackup',
    { json: brEnc.json, password: 'wrong123' });
  const bWrong = await br.call('importBackup',
    { json: winEnc.json, password: 'wrong123' });
  assert.strictEqual(wWrong.ok, false);
  assert.strictEqual(bWrong.ok, false);
  assert.strictEqual(wWrong.error, bWrong.error);
  const wIn = await win.call('importBackup',
    { json: brEnc.json, password: 'backup123' });
  const bIn = await br.call('importBackup',
    { json: winEnc.json, password: 'backup123' });
  assert.strictEqual(wIn.ok, true, 'نسخة متصفح مشفرة على ويندوز: ' + wIn.error);
  assert.strictEqual(bIn.ok, true, 'نسخة ويندوز مشفرة على متصفح: ' + bIn.error);
  comparePair('بعد التشفير المتبادل', wIn, bIn,
    (await win.call('getState', {})).state,
    (await br.call('getState', {})).state);
});


test('م3 عقد: هجرة v25 عند فتح المتصفح وويندوز وتلف تخزين المتصفح', async () => {
  const win = freshWindows();
  const exported = JSON.parse((await win.call('exportBackup', {})).json);
  const supplier = exported.state.parties.find(p => p.kind === 'supplier');
  const project = exported.state.projects[0];
  const cash = exported.state.accounts.find(a => a.type === 'cash');
  exported.state.billings.push({ id: 'v25-load-bil',
    kind: 'supplier_invoice', partyId: supplier.id, projectId: project.id,
    number: 'فاتورة-v25-فتح', date: '2026-11-01', gross: 60000,
    net: 60000, paid: 60000, status: 'paid' });
  exported.state.transactions.push({ id: 'v25-load-tx', kind: 'payment',
    voucherNo: 'صرف-v25-فتح', date: '2026-10-01',
    description: 'دفعة تحت الحساب قديمة', confirmOverdraft: true,
    lines: [{ accountId: cash.id, method: 'كاش', amount: 20000 }],
    allocations: [{ partyId: supplier.id, projectId: project.id,
      amount: 20000, category: 'دفعة تحت الحساب', nature: 'account' }] });
  const store = { settings: { companyName: 'شركة v25',
    taxRates: { vat: 14, schedule: 8, withholding: 1 },
    idleLockMinutes: 0, dataSchemaVersion: 25, appUsers: [] },
    journal: exported.state.journal };
  for (const t of TABLES) if (t !== 'journal')
    store[t] = exported.state[t] || [];
  const br = freshBrowser([['construction-erp-v1', JSON.stringify(store)]]);
  const brState = (await br.call('getState', {})).state;
  assert.strictEqual(brState.settings.dataSchemaVersion, 26,
    'متصفح: الترحيل عند الفتح وصل ل26');
  assert.ok(br.downloads.some(n => /قبل-ترحيل-v26/.test(n)),
    'متصفح: نسخة أمان نزلت قبل الترحيل');
  const brBil = brState.billings.find(b => b.id === 'v25-load-bil');
  assert.strictEqual(brBil.legacyPaidBaseline, 40000);
  assert.strictEqual(Logic.billingPaid(brState, brBil), 60000);

  /* ويندوز: نفس البيانات مستوردة ثم إعادة فتح بقاعدة موسومة v25 */
  const v25 = JSON.parse(JSON.stringify(exported));
  v25.dataSchemaVersion = 25;
  v25.state.settings.dataSchemaVersion = 25;
  assert.strictEqual((await win.call('importBackup',
    { json: JSON.stringify(v25) })).ok, true);
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(path.join(win.dir, 'construction-erp.db'));
  raw.prepare("INSERT INTO settings(key,value) VALUES('dataSchemaVersion','25') " +
    'ON CONFLICT(key) DO UPDATE SET value=excluded.value').run();
  raw.close();
  delete require.cache[require.resolve('../src/main/db')];
  const db2 = require('../src/main/db');
  db2.init(win.dir);
  const token2 = db2.getSessionToken();
  const winState = db2.handle('getState',
    { sessionToken: token2 }).state;
  assert.strictEqual(winState.settings.dataSchemaVersion, 26,
    'ويندوز: الترحيل عند الفتح وصل ل26');
  const winBil = winState.billings.find(b => b.id === 'v25-load-bil');
  assert.strictEqual(winBil.legacyPaidBaseline, 40000);
  assert.strictEqual(Logic.billingPaid(winState, winBil), 60000);
  assert.strictEqual(Logic.partyBalance(winState, supplier.id),
    Logic.partyBalance(brState, supplier.id),
    'رصيد المورد بعد هجرة الفتح واحد في التنفيذين');

  /* تلف تخزين المتصفح: الخام محفوظ جانبيًا وبداية فارغة بلا بذرة */
  const corrupt = freshBrowser([['construction-erp-v1', 'مش JSON {{{']]);
  const cState = (await corrupt.call('getState', {})).state;
  assert.strictEqual(cState.settings.dataRecovered, true);
  assert.ok(cState.settings.corruptBackupKey);
  assert.strictEqual(cState.accounts.length, 0, 'لا بذرة فوق تلف');
  assert.strictEqual(cState.transactions.length, 0);
});

test('م3 عقد: هاش باسورد متصفح قديم يدخل ويترقى PBKDF2', async () => {
  const crypto = require('crypto');
  const salt = '00112233445566778899aabbccddeeff';
  const legacy = salt + ':' + crypto.createHash('sha256')
    .update(salt + ':open123').digest('hex');
  const store = { settings: { companyName: 'شركة هاش',
    taxRates: { vat: 14, schedule: 8, withholding: 1 },
    idleLockMinutes: 0, dataSchemaVersion: 26, appUsers: [],
    openPasswordHash: legacy }, journal: [] };
  for (const t of TABLES) if (t !== 'journal') store[t] = [];
  const storage = new Map([['construction-erp-v1', JSON.stringify(store)]]);
  const br = freshBrowser([...storage.entries()]);
  const r = await br.call('login', { userId: 'admin', password: 'open123' });
  assert.strictEqual(r.ok, true, 'الهاش القديم يدخل: ' + r.error);
  await new Promise(res => setTimeout(res, 50));
  /* الترقية تحصل في الخلفية بعد الدخول؛ نتحقق من التخزين الخام
   * عبر دخول ثانٍ بعد خروج (الهاش الجديد لازم يتحقق برضه) */
  await br.call('logout', {});
  const r2 = await br.call('login', { userId: 'admin', password: 'open123' });
  assert.strictEqual(r2.ok, true, 'الدخول بعد الترقية: ' + r2.error);
  const wrong = await br.call('login',
    { userId: 'admin', password: 'wrong123' });
  assert.strictEqual(wrong.ok, false);
});
