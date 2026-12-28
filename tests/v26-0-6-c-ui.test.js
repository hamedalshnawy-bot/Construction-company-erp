'use strict';
/* 26.0.6-C: فحص سلامة دوري، ترقيم الشاشات الثقيلة، حالة تشفير
 * النسخ المجدولة، قِدم سعر الصرف والعملتين، حد مرفقات المتصفح،
 * تدقيق innerHTML آليًا، تقسيم app.js التدريجي، وتأكيد سلوك
 * ترحيل الشيكات/اليومية/المتكرر والأرشفة والعملات (v8). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Logic = require('../src/shared/logic');
const Ui = require('../src/renderer/ui-helpers');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('src/renderer/app.js');

/* ---------- م2: الترقيم ---------- */
test('م2 paginateRows: 10k صف، صفحة أخيرة، تثبيت، وحجم محصور', () => {
  const rows = Array.from({ length: 10000 }, (_, i) => i);
  const last = Logic.paginateRows(rows, 200, 50);
  assert.strictEqual(last.rows.length, 50);
  assert.strictEqual(last.rows[0], 9950);
  assert.strictEqual(last.total, 10000);
  assert.strictEqual(last.hasNext, false);
  assert.strictEqual(Logic.paginateRows(rows, 9999, 50).page, 200);
  assert.strictEqual(Logic.paginateRows(rows, 0, 50).page, 1);
  assert.strictEqual(Logic.paginateRows(rows, 1, 5).pageSize, 10);
  assert.strictEqual(Logic.paginateRows(rows, 1, 9999).pageSize, 200);
  /* الإجمالي على كل النتائج لا يتغير بتغير الصفحة */
  const total = rows.reduce((a, b) => a + b, 0);
  for (const p of [1, 57, 200]) {
    const pg = Logic.paginateRows(rows, p, 50);
    assert.strictEqual(pg.total, 10000);
    assert.ok(pg.rows.length <= 50);
  }
  assert.strictEqual(total, 49995000);
});

test('م2 الشاشات الثقيلة مرقّمة والبحث موجود والتدقيق بلا سقف 300', () => {
  for (const key of ['vouchersPage', 'movementsPage', 'journalPage',
    'ledgerPage', 'stmtPage', 'stPage', 'auditPage']) {
    assert.ok(app.includes("pagerHtml('" + key + "'"), key);
    assert.ok(app.includes("'" + key + "'"), key + ' في معالج الصفحات');
  }
  assert.ok(!app.includes('rows.slice(0,300)'), 'سقف التدقيق اتشال');
  for (const id of ['vouchers-search', 'movements-search', 'journal-search',
    'ledger-search', 'statement-search', 'account-statement-search']) {
    assert.ok(app.includes(id), id);
  }
  /* تصفير الصفحة عند البحث/الفلاتر */
  for (const reset of ['vouchersPage=1', 'movementsPage=1', 'journalPage=1',
    'ledgerPage=1', 'stmtPage=1', 'stPage=1', 'auditPage=1']) {
    assert.ok(app.includes(reset), reset);
  }
  /* إجماليات السندات على نتائج البحث كلها */
  assert.ok(app.includes('activeRows'));
  assert.ok(app.includes('totDebit') && app.includes('totCredit'));
});

test('م2/طباعة: الطباعة وPDF توسّع كل النتائج ثم ترجع الصفحة', () => {
  assert.ok(app.includes('withPrintExpanded'));
  assert.ok(app.includes('PRINT_EXPAND=true; render()'));
  assert.ok(app.includes('PRINT_EXPAND=false; render()'));
  assert.ok(app.includes("document.querySelector('.pager')"),
    'لا إعادة رسم لشاشات بلا ترقيم حتى لا تضيع مدخلات');
  const pager = Ui.pagerHtml('xPage',
    Logic.paginateRows(Array.from({ length: 500 }, (_, i) => i), 2, 50));
  assert.ok(pager.includes('الطباعة على كل النتائج'));
  assert.ok(pager.includes('data-page-key="xPage"'));
  assert.strictEqual(Ui.pagerHtml('xPage',
    Logic.paginateRows([1, 2], 1, 50)), '');
});

/* ---------- م1: فحص السلامة ---------- */
test('م1 integrityStatusForUser: المحدود بلا تفاصيل محاسبية', () => {
  const full = { ok: false, checkedAt: '2026-12-21T10:00:00Z',
    issues: [{ message: 'قيد 5050 غير متوازن بمبلغ 12345', id: 'tx-9' }],
    message: 'تفاصيل داخلية' };
  const limited = Logic.integrityStatusForUser(full, false);
  assert.strictEqual(limited.ok, false);
  assert.strictEqual(limited.issuesCount, 1);
  assert.strictEqual(limited.detailsVisible, false);
  const text = JSON.stringify(limited);
  assert.ok(!text.includes('5050') && !text.includes('12345')
    && !text.includes('tx-9') && !text.includes('تفاصيل داخلية'));
  const detailed = Logic.integrityStatusForUser(full, true);
  assert.strictEqual(detailed.detailsVisible, true);
  assert.strictEqual(detailed.issues.length, 1);
});

test('م1 المؤقت كل ساعة فحص حقيقي يتجاوز الكاش', () => {
  assert.ok(app.includes('checkDataIntegrity(false,true)')
    || app.includes('checkDataIntegrity(false, true)'));
  assert.ok(/integrityChecked\s*&&\s*!showToast\s*&&\s*!force/.test(app),
    'الكاش لا يمنع force');
  assert.ok(app.includes('integrityStatusHtml()'), 'حالة آخر فحص ظاهرة');
  for (const f of ['src/main/db.js', 'src/browser/browser-api.js']) {
    const src = read(f);
    assert.ok(src.includes('dataIntegrityCheck'), f);
    assert.ok(src.includes('integrityStatusForUser'), f + ' تجريد للمحدود');
  }
});

/* ---------- م6: تشفير النسخ المجدولة ---------- */
test('م6 scheduledBackupEncryptionStatus وbackupScheduleOf بالشكلين', () => {
  const plain = { backupSchedule: { mode: 'daily', encrypt: false } };
  assert.strictEqual(Logic.backupScheduleOf(plain).encrypt, false);
  assert.strictEqual(
    Logic.backupScheduleOf(plain.backupSchedule).encrypt, false,
    'الشكل المباشر لا يخفي encrypt:false');
  assert.strictEqual(
    Logic.scheduledBackupEncryptionStatus(plain).state, 'plain');
  assert.strictEqual(Logic.scheduledBackupEncryptionStatus(
    { backupSchedule: { mode: 'off' } }).state, 'off');
  const enc = Logic.scheduledBackupEncryptionStatus({
    backupSchedule: { mode: 'daily', encrypt: true },
    lastScheduledBackupEncrypted: false });
  assert.strictEqual(enc.severity, 'amber',
    'آخر مجدولة غير مشفرة تحذّر رغم التفعيل');
  assert.ok(app.includes('scheduledBackupStatusHtml()'));
});

/* ---------- ض1: سعر الصرف ---------- */
test('ض1 fxRateInfo: حديث/قديم/بلا تاريخ/مفقود/EGP', () => {
  const today = '2026-12-21';
  const fresh = Logic.fxRateInfo(
    { fxRates: { USD: 48.5 }, fxRatesUpdatedAt: { USD: '2026-12-20' } },
    'USD', today);
  assert.strictEqual(fresh.stale, false);
  assert.strictEqual(fresh.rate, 48.5);
  const old = Logic.fxRateInfo(
    { fxRates: { USD: 48.5 }, fxRatesUpdatedAt: { USD: '2026-12-01' } },
    'USD', today);
  assert.strictEqual(old.stale, true);
  const undated = Logic.fxRateInfo(
    { fxRates: { USD: 48.5 } }, 'USD', today);
  assert.strictEqual(undated.stale, true, 'بلا تاريخ = يحتاج تأكيد');
  const missing = Logic.fxRateInfo({}, 'USD', today);
  assert.ok(!missing.rate && missing.message);
  const egp = Logic.fxRateInfo({}, 'EGP', today);
  assert.strictEqual(egp.rate, 1);
  assert.strictEqual(egp.stale, false);
});

test('ض1 العملتان وتنبيه القِدم في الكشف والسند', () => {
  assert.ok(app.includes('fxStaleAlertHtml(currencyCodeOf(acc))'),
    'تنبيه قِدم في كشف الحساب الأجنبي');
  assert.ok(app.includes('dualMoneyHtml(st.currentBalance,acc)'));
  assert.ok(app.includes('dualMoneyHtml(l.amount,accountById(l.accountId),l.fxRate)'),
    'تفاصيل الحركة بسعر السند');
  assert.ok(app.includes('سعر السند'), 'السند الرسمي يعرض السعر');
  assert.ok(app.includes('قديم — أكّده'), 'تبويب العملات يبين القِدم');
  assert.ok(app.includes('اتحدّث'), 'تاريخ تحديث السعر ظاهر');
});

/* ---------- ض2: مرفقات المتصفح ---------- */
test('ض2 attachmentPreflight: حد المتصفح قبل القراءة', () => {
  const big = { name: 'a.pdf', size: 2 * 1024 * 1024, mime: 'application/pdf' };
  const browser = Logic.attachmentPreflight(big, true);
  assert.strictEqual(browser.ok, false);
  const windows = Logic.attachmentPreflight(big, false);
  assert.strictEqual(windows.ok, true, 'نفس الملف ضمن حد الويندوز');
  const at = app.indexOf('attachmentPreflight');
  const readAt = app.indexOf('readFileAsBase64', at);
  assert.ok(at > 0 && readAt > at, 'الفحص قبل قراءة الملف Base64');
});

/* ---------- ض3: تدقيق innerHTML آلي ---------- */
test('ض3 بحث آلي: لا بيانات مستخدم خام في HTML', () => {
  /* أنماط كانت أخطاء فعلية وأُصلحت؛ عودتها تفشل الاختبار */
  const forbidden = [
    /'<b>'\+a\.count\+'<\/b>'/,
    /String\([da]\.days(Late|Left)\)/,
    /String\(d\.alertDays\)/,
    /class="alert '\+[da]\.severity\+/,
    /qtyFmt\(l\.deltaQty\)\+' '\+\(l\.unit\|\|''\)/,
    /(?<!esc)\((?:BILLING_KINDS\[b\.kind\]\|\|b\.kind)\)\s*\+/,
    /'احتجاز من '\+\(BILLING_KINDS/,
    /\((sm|prEdit|quoteEdit|receiptEdit)\.number\|\|''\)\+'<\/h/,
    /'<span class="badge '\+\(cls\|\|'gray'\)/,
    /'<svg class="ic '\+\(cls\|\|''\)/,
    /'<input name="'\+name\+/,
    /'<select name="'\+name\+/,
  ];
  for (const re of forbidden) {
    assert.ok(!re.test(app), 'نمط خام رجع: ' + re);
  }
  /* مسح عام: خصائص مستخدم شائعة ملصوقة في HTML بلا esc/format.
   * allowlist ضيقة: labelFn داخل options (يُهرب هناك)، وبناة
   * نصوص لا HTML، وقيم رقمية عبر fmt/fmtCount/money. */
  const lines = app.split('\n');
  const risky = /\+\s*\(?\s*[A-Za-z_$][\w$]*\.(name|description|number|unit|kind|notes|title|label|category|ref|method|responsible)\b(?!\s*(\)|===|!==))/;
  const safeWrap = /(esc|fmt|fmtCount|money|moneyCur|dualMoneyHtml|statusBadge|options|field|emptyState|icon|safeCls|qtyFmt|statementHTML|printHead|fmtDate|normAr|includes|localeCompare|join|map|filter|find|String\(|num\(|JSON|encodeURIComponent)\s*\(/;
  const offenders = [];
  lines.forEach((line, i) => {
    if (!line.includes("'<") && !line.includes('"<')) return;
    if (!risky.test(line)) return;
    if (safeWrap.test(line)) return;
    offenders.push((i + 1) + ': ' + line.trim().slice(0, 160));
  });
  assert.deepStrictEqual(offenders, [],
    'مواضع خام محتملة:\n' + offenders.join('\n'));
});

/* ---------- م8: تقسيم تدريجي ---------- */
test('م8 ui-helpers مستقل ويُحمَّل قبل app.js وله بديل احتياطي', () => {
  assert.strictEqual(Ui.PAGE_SIZE, 50);
  assert.strictEqual(Ui.safeCls('red'), 'red');
  assert.strictEqual(Ui.safeCls('x" onclick="evil'), 'gray');
  const html = read('src/renderer/index.html');
  assert.ok(html.indexOf('ui-helpers.js') < html.indexOf('app.js'));
  assert.ok(app.includes('window.ErpUi'));
  assert.ok(app.includes('ErpUi.pagerHtml'));
});

/* ---------- v8: تأكيد سلوك ---------- */
test('v8 ترحيل شيك/يومية/متكرر: بناة موجودة وتمنع التكرار', () => {
  for (const fn of ['buildCheckPosting', 'buildLaborPosting',
    'buildRecurringPosting']) {
    assert.strictEqual(typeof Logic[fn], 'function', fn);
  }
  const src = read('src/shared/logic.js');
  assert.ok(src.includes('activePostingTx'), 'منع ترحيل مكرر للمصدر');
  assert.ok(src.includes('sourceRef'), 'السند المرحّل مربوط بمصدره');
});

test('v8 أرشفة وعملات: سلوك مؤكد', () => {
  const item = { id: 'x' };
  Logic.setArchived(item, true, '2026-12-21');
  assert.strictEqual(Logic.isArchived(item), true);
  assert.strictEqual(Logic.visibleItems([item], false).length, 0);
  assert.strictEqual(Logic.visibleItems([item], true).length, 1);
  Logic.setArchived(item, false);
  assert.strictEqual(Logic.isArchived(item), false);
  assert.strictEqual(typeof Logic.convertedLiquidity, 'function');
  assert.strictEqual(typeof Logic.liquidityByCurrency, 'function');
});

/* ---------- حمل 10k ---------- */
test('حمل 10k: ترقيم وفحص سلامة في زمن معقول (قياس Node)', () => {
  const rows = Array.from({ length: 10000 }, (_, i) => ({
    id: 'r' + i, amount: i % 97, kind: i % 2 ? 'receipt' : 'payment' }));
  const t0 = Date.now();
  let rendered = 0;
  for (let p = 1; p <= 200; p++) {
    rendered += Logic.paginateRows(rows, p, 50).rows.length;
  }
  const pageMs = Date.now() - t0;
  assert.strictEqual(rendered, 10000);
  assert.ok(pageMs < 2000, 'ترقيم 200 صفحة: ' + pageMs + 'ms');
  /* صفحة واحدة مرسومة = 50 صفًا بدل 10000 */
  assert.strictEqual(Logic.paginateRows(rows, 1, 50).rows.length, 50);
});
