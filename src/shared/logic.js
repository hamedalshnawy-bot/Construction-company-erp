'use strict';
/*
 * logic.js — منطق الأعمال النقي (بدون قاعدة بيانات وبدون واجهة)
 * يعمل في Node (للاختبارات والـmain process) وفي المتصفح (window.Logic).
 * كل المبالغ بالجنيه برقمين عشريين، والحساب داخليًا بالقروش الصحيحة
 * لتجنب أخطاء الفاصلة العائمة.
 *
 * فهرس الأقسام (ابحث عن عنوان القسم نفسه «---------- العنوان»):
 *   نقود وتواريخ وحدود إدخال وحماية دخول ← سلف وعهد ← تكويد جهات
 *   ← طبيعة تخصيص السند ← مدفوع المستخلص من مصدر واحد ← أرصدة
 *   وملخص مشروع ← فصل عملات ← كشوف حساب (جهة/مشروع/خزينة بفترة)
 *   ← تقارير فترات ← متأخرات والتزامات ← عدّاد نقدية ← قيود
 *   محاسبية تلقائية ← مراجع وفترة ومصدر ترحيل ← تحقق نسخة
 *   احتياطية ← أرشفة وبحث حركات ← ترحيل فعلي (شيك/يومية/متكرر)
 *   ← تنبيهات رئيسية وتسليم ← مقايسة ومستخلصات وأوامر تغيير
 *   واحتجازات وضمانات ← تحقق سلفة وشيك ومستخلص ← مرفقات ←
 *   ثوابت إصدار وهجرات ← تدقيق وإقفال فترة وقيد عكسي وافتتاحية
 *   ← نسخ مجدول/مشفر ← ترقيم صفحات وحالات عامة (pageMeta/
 *   paginateRows/STATE_PAGE_TABLES) ← مخزن ومشتريات ← لوحات
 *   وتدفق نقدي وتنبيهات استحقاق ← خطة وموازنة ← فلترة مترابطة
 *   وعمال ← كل الحركات ← مستخدمون وصلاحيات (actionPermissions)
 *   ← فلترة الحالة حسب الصلاحيات ← خطوط ولغة واجهة.
 *
 * لماذا لا يُقسَّم هذا الملف الآن (26.1.1، م8): أي ملف shared جديد
 * يجب أن يُحمَّل قبل logic.js في ثلاث بيئات معًا — Node (require)،
 * واجهة Electron (وسم script في src/renderer/index.html)، ونسخة
 * الملف الواحد (قائمة SCRIPT_FILES الثابتة في
 * scripts/build-single.js). آخر موضعين خارج نطاق تعديل طبقة
 * البيانات، وlogic.js في المتصفح UMD بلا require فلا يستطيع
 * جلب الملف بنفسه؛ تقسيم بلا تحديث مواضع التحميل يكسر المتصفح
 * والملف الواحد، ونسخ الثوابت احتياطيًا داخل logic.js يخلق
 * مصدرين ينحرفان. البديل الآمن المنفذ: هذا الفهرس + إبقاء
 * الدوال النقية الجديدة (pageMeta) بجانب أخواتها. التقسيم
 * الحقيقي خطوة مركزية واحدة تضيف الملف لمواضع التحميل الثلاثة
 * وتتحقق ببناء الملف الواحد واختبارات العقد قبل التسليم.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  const toPiasters = (n) => Math.round((Number(n) || 0) * 100);
  const fromPiasters = (p) => Math.round(p) / 100;
  const money = (n) => fromPiasters(toPiasters(n));

  function fmt(n) {
    const v = money(n);
    const neg = v < 0;
    const s = Math.abs(v).toLocaleString('en-US', {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
    return (neg ? '-' : '') + s;
  }

  /* عدّاد بلا كسور .00 (عدد حركات/أيام/سجلات) مع فواصل آلاف */
  function fmtCount(n) {
    const v = Number(n) || 0;
    if (Number.isInteger(v))
      return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
    return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  const activeTx = (state) => (state.transactions || []).filter(t => !t.cancelled);
  const byId = (arr, id) => (arr || []).find(x => x.id === id) || null;

  /* إصدار مخطط النسخة الاحتياطية: 1 = تنسيق v7، 2 = تنسيق v8 (مع exportedAt) */
  const BACKUP_VERSION = 2;

  /* تاريخ اليوم المحلي (وقت جهاز المستخدم) بصيغة YYYY-MM-DD — مش UTC */
  function localDate(d) {
    const x = d ? new Date(d) : new Date();
    if (isNaN(x.getTime())) return '';
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  }
  function addDays(dateStr, days) {
    const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return localDate();
    return localDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (Number(days) || 0)));
  }
  const isDateStr = (s) => {
    if (typeof s !== 'string') return false;
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    return localDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) === s;
  };

  /* ---------- حدود الإدخال وحماية الدخول (26.0.4) ----------
   * حدود سخية جدًا لأي شركة حقيقية، هدفها بس منع الغلطة الكارثية
   * (مبلغ 1e15 أو وصف ميجا) اللي بتعلّق الحفظ وتلخبط الأرقام.
   * النصوص المعروفة بس اللي تتقاس: المعرفات (id و*Id) وبيانات
   * المرفقات (base64) وكلمات السر المشفرة بره الحساب تمامًا.
   * التاريخ البعيد مش مرفوض هنا: تحذير بس، والتأكيد في طبقة
   * الحفظ، عشان سجل قديم أو ضمان طويل ما يتقفلش في وش صاحبه. */
  const PASSWORD_MIN_LENGTH = 6;
  const MAX_MONEY_AMOUNT = 999999999999.99;
  const MAX_TEXT_LENGTH = 500;
  function passwordPolicyError(password, label) {
    const what = String(label || '').trim() || 'كلمة السر';
    if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH)
      return what + ' لازم تكون ' + PASSWORD_MIN_LENGTH +
        ' حروف أو أرقام على الأقل عشان تحمي بياناتك';
    return null;
  }
  /* تأخير متدرج بعد محاولات دخول غلط: أول 4 محاولات بلا تأخير
   * (غلطة كتابة عادية)، وبعدها 5 ثم 15 ثم 30 ثم 60 ثم 120 ثانية
   * كحد أقصى، فالتخمين الآلي يقف والمستخدم الحقيقي ما يتحبسش. */
  function loginLockDelaySeconds(failures) {
    const n = Math.floor(Number(failures));
    if (!Number.isFinite(n) || n <= 4) return 0;
    if (n === 5) return 5;
    if (n === 6) return 15;
    if (n === 7) return 30;
    if (n === 8) return 60;
    return 120;
  }
  function validateMoneyValue(value, label, opts) {
    opts = opts || {};
    const what = String(label || '').trim() || 'المبلغ';
    if (value === undefined || value === null || value === '')
      return opts.required ? 'اكتب ' + what + ' الأول' : null;
    if (typeof value === 'boolean' ||
        (typeof value !== 'number' && typeof value !== 'string'))
      return what + ' مش صحيح — اكتبه رقمًا';
    const n = Number(value);
    if (!Number.isFinite(n))
      return what + ' مش صحيح — اكتبه رقمًا';
    if (n < 0 && !opts.allowNegative)
      return what + ' ما ينفعش يكون بالسالب — راجع الرقم';
    if (n === 0 && (opts.positive || opts.allowZero === false))
      return what + ' لازم يكون أكبر من صفر';
    const max = Number.isFinite(Number(opts.max)) && Number(opts.max) > 0
      ? Number(opts.max) : MAX_MONEY_AMOUNT;
    if (Math.abs(n) > max)
      return what + ' أكبر من الحد الأقصى المسموح (' + fmt(max) +
        ' جنيه) — راجع الرقم، شكله اتكتب بأصفار زيادة';
    return null;
  }
  const INPUT_MONEY_FIELDS = new Set([
    'amount', 'gross', 'net', 'paid', 'planned', 'openingBalance',
    'contractValue', 'retention', 'taxWithheld', 'vat', 'cover',
    'coverAmount', 'commission', 'fee', 'unitPrice', 'penalty',
    'materialsDeduction', 'subContractValue', 'legacyPaidBaseline',
    'paidBaseline', 'legacyPaid', 'total', 'settled', 'dailyWage',
    'advances', 'debit', 'credit', 'layerValue', 'value', 'price',
    'cost', 'balance', 'subtotal', 'discount', 'tax', 'fxRate',
    'executedValue', 'remainingValue', 'orderedValue', 'receivedValue',
    'amountDue', 'salary', 'wage', 'rent', 'bonus', 'insurance'
  ]);
  const INPUT_TEXT_FIELDS = new Set([
    'name', 'description', 'notes', 'note', 'category', 'number',
    'checkNo', 'voucherNo', 'code', 'title', 'responsible',
    'requestedBy', 'receivedBy', 'approvedBy', 'unit', 'method',
    'paymentMethod', 'address', 'phone', 'email', 'boqDescription',
    'supplierName', 'partyName', 'projectName', 'accountName',
    'bankName', 'branch', 'reference', 'ref', 'reason', 'label',
    'text', 'message', 'details', 'comment', 'remarks', 'location'
  ]);
  const INPUT_FIELD_LABELS = {
    amount: 'المبلغ', gross: 'الإجمالي', net: 'الصافي', paid: 'المدفوع',
    planned: 'المبلغ المخطط', openingBalance: 'رصيد أول المدة',
    contractValue: 'قيمة العقد', retention: 'الاحتجاز',
    taxWithheld: 'الضريبة المخصومة', vat: 'ضريبة القيمة المضافة',
    cover: 'غطاء الضمان', coverAmount: 'غطاء الضمان',
    commission: 'العمولة', fee: 'الرسوم', unitPrice: 'سعر الوحدة',
    penalty: 'الغرامة', materialsDeduction: 'خصم المواد',
    subContractValue: 'قيمة التعاقد', legacyPaidBaseline: 'المدفوع السابق',
    paidBaseline: 'المدفوع السابق', legacyPaid: 'المدفوع السابق',
    total: 'الإجمالي', settled: 'مبلغ التسوية', dailyWage: 'الأجر اليومي',
    advances: 'مبلغ السلف', debit: 'المدين', credit: 'الدائن',
    layerValue: 'قيمة البند', value: 'القيمة', price: 'السعر',
    cost: 'التكلفة', balance: 'الرصيد', fxRate: 'سعر التحويل',
    name: 'الاسم', description: 'الوصف', notes: 'الملاحظات',
    note: 'الملاحظة', category: 'البند', number: 'الرقم',
    checkNo: 'رقم الشيك', voucherNo: 'رقم السند', code: 'الكود',
    title: 'العنوان', responsible: 'المسؤول', requestedBy: 'طالب الشراء',
    receivedBy: 'المستلم', approvedBy: 'المعتمد', unit: 'الوحدة',
    method: 'طريقة الدفع', paymentMethod: 'طريقة الدفع',
    address: 'العنوان', phone: 'رقم التليفون', email: 'البريد الإلكتروني',
    boqDescription: 'وصف البند', reference: 'المرجع', ref: 'المرجع',
    reason: 'السبب', label: 'الاسم', text: 'النص', message: 'الرسالة',
    details: 'التفاصيل', comment: 'التعليق', remarks: 'الملاحظات',
    location: 'المكان'
  };
  const inputFieldLabel = (key) => INPUT_FIELD_LABELS[key] || 'الحقل';
  const isSkippedInputField = (key) =>
    key === 'id' || /Ids?$/.test(key) || key === 'dataBase64' ||
    key === 'storedName' || key === 'mime' ||
    /password|hash|secret|token/i.test(key);
  /* فحص حدود سجل واحد (وبنوده المتداخلة: أسطر/توزيعات/تسويات).
   * opts.existing: السجل الحالي قبل التعديل — أي قيمة قديمة زي ما
   * هي بالظبط ما تمنعش حفظ تعديل تاني، فالبيانات القديمة ما
   * تتكسرش، والجديد بس هو اللي يلتزم بالحد. */
  function validateInputLimits(data, opts) {
    opts = opts || {};
    if (!data || typeof data !== 'object') return null;
    const maxMoney = Number.isFinite(Number(opts.maxMoneyAmount)) &&
        Number(opts.maxMoneyAmount) > 0
      ? Number(opts.maxMoneyAmount) : MAX_MONEY_AMOUNT;
    const maxText = Number.isFinite(Number(opts.maxTextLength)) &&
        Number(opts.maxTextLength) > 0
      ? Math.floor(Number(opts.maxTextLength)) : MAX_TEXT_LENGTH;
    const seen = new Set();
    const stack = [{ value: data, existing: opts.existing || null, depth: 0 }];
    while (stack.length) {
      const frame = stack.pop();
      const obj = frame.value;
      if (!obj || typeof obj !== 'object' || seen.has(obj)) continue;
      seen.add(obj);
      const existing = frame.existing && typeof frame.existing === 'object'
        ? frame.existing : null;
      for (const key of Object.keys(obj)) {
        if (isSkippedInputField(key)) continue;
        const value = obj[key];
        const oldValue = existing ? existing[key] : undefined;
        if (INPUT_MONEY_FIELDS.has(key) &&
            (typeof value === 'number' ||
             (typeof value === 'string' && value.trim() !== '' &&
              Number.isFinite(Number(value))))) {
          if (value !== oldValue) {
            const n = Number(value);
            if (!Number.isFinite(n))
              return inputFieldLabel(key) + ' مش صحيح — اكتبه رقمًا';
            if (Math.abs(n) > maxMoney)
              return inputFieldLabel(key) + ' أكبر من الحد الأقصى المسموح (' +
                fmt(maxMoney) + ' جنيه) — راجع الرقم، شكله اتكتب بأصفار زيادة';
          }
        } else if (INPUT_TEXT_FIELDS.has(key) && typeof value === 'string' &&
            value.length > maxText && value !== oldValue) {
          return inputFieldLabel(key) + ' طويل زيادة (' + value.length +
            ' حرف) — الحد الأقصى ' + maxText +
            ' حرف، اختصره شوية عشان الحفظ ما يعلّقش';
        }
        if (value && typeof value === 'object' && frame.depth < 12)
          stack.push({ value, depth: frame.depth + 1,
            existing: oldValue && typeof oldValue === 'object' ? oldValue : null });
      }
    }
    return null;
  }
  const INPUT_DATE_FIELDS = {
    date: 'التاريخ', dueDate: 'تاريخ الاستحقاق',
    issueDate: 'تاريخ الإصدار', expiryDate: 'تاريخ الانتهاء',
    startDate: 'تاريخ البداية', endDate: 'تاريخ النهاية',
    settledDate: 'تاريخ التسوية', neededDate: 'تاريخ الاحتياج',
    validUntil: 'تاريخ انتهاء الصلاحية', expectedDate: 'التاريخ المتوقع',
    releaseDate: 'تاريخ الإفراج', confiscationDate: 'تاريخ المصادرة',
    statusDate: 'تاريخ الحالة', deliveryDate: 'تاريخ التسليم',
    paymentDate: 'تاريخ الدفع'
  };
  function shiftYears(dateStr, years) {
    const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return dateStr;
    const y = Number(m[1]) + years, mo = Number(m[2]), d = Number(m[3]);
    const lastDay = new Date(y, mo, 0).getDate();
    return y + '-' + String(mo).padStart(2, '0') + '-' +
      String(Math.min(d, lastDay)).padStart(2, '0');
  }
  /* تحذيرات تواريخ بعيدة (أقدم من سنتين أو أبعد من سنة لقدام):
   * غالبًا غلطة كتابة (1900 أو 2099)، لكنها مش رفض — طبقة الحفظ
   * تسأل المستخدم «متأكد؟» والسجل القديم أو الضمان الطويل يعدي. */
  function collectDateRangeWarnings(data, today) {
    const warnings = [];
    if (!data || typeof data !== 'object') return warnings;
    const todayStrValue = today instanceof Date ? localDate(today)
      : isDateStr(String(today || '').slice(0, 10))
        ? String(today).slice(0, 10) : localDate();
    const minDate = shiftYears(todayStrValue, -2);
    const maxDate = shiftYears(todayStrValue, 1);
    const seen = new Set();
    const stack = [{ value: data, depth: 0 }];
    while (stack.length && warnings.length < 100) {
      const frame = stack.pop();
      const obj = frame.value;
      if (!obj || typeof obj !== 'object' || seen.has(obj)) continue;
      seen.add(obj);
      for (const key of Object.keys(obj)) {
        if (isSkippedInputField(key)) continue;
        const value = obj[key];
        let dateStr = null, label = null;
        if (INPUT_DATE_FIELDS[key] && typeof value === 'string' &&
            isDateStr(value.slice(0, 10))) {
          dateStr = value.slice(0, 10);
          label = INPUT_DATE_FIELDS[key];
        } else if (key === 'startPeriod' && typeof value === 'string' &&
            /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
          dateStr = value + '-01';
          label = 'شهر بداية المصروف المتكرر';
        }
        if (dateStr && dateStr < minDate)
          warnings.push(label + ' (' + dateStr +
            ') أقدم من سنتين من النهاردة (' + todayStrValue +
            ') — راجعه، شكله اتكتب غلط');
        else if (dateStr && dateStr > maxDate)
          warnings.push(label + ' (' + dateStr +
            ') أبعد من سنة لقدام من النهاردة (' + todayStrValue +
            ') — راجعه، شكله اتكتب غلط');
        if (warnings.length >= 100) break;
        if (value && typeof value === 'object' && frame.depth < 12)
          stack.push({ value, depth: frame.depth + 1 });
      }
    }
    return warnings;
  }

  /* ---------- السلف والعهد (v26) ----------
   * نموذج معتمد: advance.accountId/paymentMethod/cashPosted/
   * legacyAdvance/settlements[]، وكل تسوية
   * {id,date,amount,type,accountId,projectId,budgetItemId,category,notes}
   * وtype واحدة من expense|cash_return|deduction (وbillingId اختياري
   * في الخصم لربطه بمستخلص بعينه). settled رقم متزامن دائمًا مع
   * مجموع التسويات بعد التطبيع.
   * - سلفة جديدة cashPosted=true: تنقص حسابها مرة واحدة وتزيد عهدة
   *   الشخص (partyBalance) لحد ما تتسوى.
   * - سلفة قديمة legacyAdvance=true وcashPosted=false: لا تنقص
   *   الخزينة رجعيًا حتى لا تتكسر أرصدة v25، وتسويتها القديمة
   *   المخزنة في settled تتحول عند التطبيع لتسوية legacySettlement
   *   لا تحرك نقدية ولا تكلفة ولا مستحقًا مرة تانية.
   * - cash_return يزيد حساب التسوية نقديًا، وexpense تكلفة/مدفوع
   *   مشروع بلا نقدية، وdeduction يخصم من مستحق الشخص بلا نقدية
   *   وبلا تكلفة مكررة (ولو مربوط بمستخلص يدخل مدفوعه ومتبقيه). */
  const ADVANCE_SETTLEMENT_TYPES = ['expense', 'cash_return', 'deduction'];
  const advanceSettlementsRaw = (adv) =>
    (adv && Array.isArray(adv.settlements) ? adv.settlements : [])
      .filter(x => x && typeof x === 'object');
  function settlementPiasters(adv, type, opts) {
    opts = opts || {};
    let total = 0;
    for (const st of advanceSettlementsRaw(adv)) {
      if (type && st.type !== type) continue;
      if (opts.nonLegacy && st.legacySettlement) continue;
      if (opts.projectId !== undefined &&
          (st.projectId || (adv && adv.projectId) || null) !== opts.projectId) continue;
      if (opts.billingId !== undefined && (st.billingId || null) !== opts.billingId) continue;
      if (opts.excludeSettlementId && st.id === opts.excludeSettlementId) continue;
      const n = Number(st.amount);
      if (Number.isFinite(n) && n > 0) total += toPiasters(n);
    }
    return total;
  }
  /* مبلغ تسوية السلفة بالقروش: settled boolean قديم (v7) أو رقم
   * (v8)، ومن v26 التسويات هي المصدر. لو الرقم القديم أكبر من
   * مجموع التسويات (بيانات لسه ما اتطبعتش) يفضل الأكبر حتى لا
   * تقفز العهدة المفتوحة، والتطبيع بيحوّل الفرق لتسوية قديمة. */
  function settledPiasters(adv) {
    if (!adv) return 0;
    const amt = toPiasters(adv.amount);
    if (amt <= 0) return 0;
    const fromSettlements = settlementPiasters(adv);
    let legacy = 0;
    if (adv.settled === true) legacy = amt;
    else {
      const n = Number(adv.settled);
      if (Number.isFinite(n) && n > 0) legacy = toPiasters(n);
    }
    return Math.min(amt, Math.max(fromSettlements, legacy));
  }
  const settledValue = (adv) => fromPiasters(settledPiasters(adv));
  const advanceOpenPiasters = (adv) =>
    Math.max(0, toPiasters(adv && adv.amount) - settledPiasters(adv));
  const advanceOpen = (adv) => fromPiasters(advanceOpenPiasters(adv));
  const isSettledAdvance = (adv) =>
    !!adv && toPiasters(adv.amount) > 0 && settledPiasters(adv) >= toPiasters(adv.amount);
  const advanceCashPosted = (adv) => !!(adv && adv.cashPosted === true && adv.accountId);
  const isLegacyAdvance = (adv) =>
    !!adv && !advanceCashPosted(adv) &&
    (adv.legacyAdvance === true || adv.cashPosted === undefined);
  function advanceSettlementTotals(adv) {
    const out = { expense: 0, cash_return: 0, deduction: 0, legacy: 0, total: 0 };
    for (const st of advanceSettlementsRaw(adv)) {
      const amt = toPiasters(st.amount);
      if (!(amt > 0)) continue;
      if (st.legacySettlement) out.legacy += amt;
      else if (out[st.type] !== undefined) out[st.type] += amt;
      out.total += amt;
    }
    const cap = toPiasters(adv && adv.amount);
    for (const k of Object.keys(out)) out[k] = fromPiasters(Math.min(out[k], cap));
    out.settled = settledValue(adv);
    out.open = advanceOpen(adv);
    return out;
  }
  /* تطبيع سلفة في مكانها (ترحيل/استيراد/حفظ): مزامنة settled
   * وsettledDate، وتحويل التسوية القديمة الرقمية لتسوية صريحة
   * legacySettlement، وتثبيت أن القديمة لا تحرك الخزينة رجعيًا.
   * لا يتحقق من المراجع ولا الفترة — ده شغل validateAdvance. */
  function normalizeAdvance(adv) {
    if (!adv || typeof adv !== 'object') return adv;
    adv.amount = money(adv.amount);
    adv.accountId = adv.accountId || null;
    adv.projectId = adv.projectId || null;
    adv.paymentMethod = String(adv.paymentMethod || '').trim() ||
      (adv.cashPosted === true ? 'كاش' : '');
    const wasUndefinedCash = adv.cashPosted === undefined;
    if (adv.cashPosted === true && adv.accountId) {
      adv.cashPosted = true;
      if (adv.legacyAdvance === undefined) adv.legacyAdvance = false;
    } else {
      adv.cashPosted = false;
      adv.legacyAdvance = adv.legacyAdvance === true || wasUndefinedCash ||
        adv.legacyAdvance === undefined;
    }
    const legacySettled = adv.settled === true ? toPiasters(adv.amount)
      : (Number.isFinite(Number(adv.settled)) && Number(adv.settled) > 0
        ? toPiasters(adv.settled) : 0);
    const settlements = advanceSettlementsRaw(adv).map((st, i) => {
      const type = st.type;
      const out = Object.assign({}, st, {
        id: st.id || ((adv.id || 'advance') + ':settlement-' + (i + 1)),
        date: String(st.date || adv.settledDate || adv.date || '').slice(0, 10),
        amount: money(st.amount), type,
        accountId: type === 'cash_return' ? (st.accountId || adv.accountId || null) : null,
        projectId: st.projectId || (type === 'cash_return' ? null : adv.projectId || null),
        budgetItemId: type === 'expense' ? (st.budgetItemId || null) : null,
        billingId: type === 'deduction' ? (st.billingId || null) : null,
        category: String(st.category || '').trim() ||
          (type === 'cash_return' ? 'رد نقدي من عهدة'
            : type === 'deduction' ? 'خصم من مستحق' : 'مصروفات من عهدة'),
        notes: String(st.notes || '')
      });
      if (st.legacySettlement) out.legacySettlement = true;
      else delete out.legacySettlement;
      return out;
    });
    const sum = settlements.reduce((x, st) => x + toPiasters(st.amount), 0);
    if (legacySettled > sum && toPiasters(adv.amount) > sum) {
      settlements.push({
        id: (adv.id || 'advance') + ':legacy-settlement',
        date: String(adv.settledDate || adv.date || '').slice(0, 10),
        amount: fromPiasters(Math.min(legacySettled, toPiasters(adv.amount)) - sum),
        type: 'deduction', accountId: null,
        projectId: adv.projectId || null, budgetItemId: null, billingId: null,
        category: 'تسوية سابقة', notes: '', legacySettlement: true
      });
    }
    adv.settlements = settlements;
    const total = settlements.reduce((x, st) => x + toPiasters(st.amount), 0);
    adv.settled = fromPiasters(Math.min(total, toPiasters(adv.amount)));
    const dates = settlements.map(st => st.date).filter(d => isDateStr(d)).sort();
    adv.settledDate = adv.settled > 0
      ? (dates[dates.length - 1] || adv.settledDate || '') : '';
    return adv;
  }

  /* ---------- تكويد الجهات (v10) ----------
   * كل جهة لها كود ثابت لا يتغير ولا يتكرر: عميل CLI-0001، مورد
   * SUP-0001، مقاول CON-0001، موظف/مهندس EMP-0001 (نفس نمط أكواد
   * المشاريع P-… وأرقام السندات المتسلسلة في البرنامج). الجهات
   * القديمة بلا كود تأخذ كودها تلقائيًا أول فتح/استيراد في v10. */
  const PARTY_CODE_PREFIX = { client: 'CLI', supplier: 'SUP', contractor: 'CON', employee: 'EMP', worker: 'WRK', other: 'OTH' };
  const partyCodePrefix = (kind) => PARTY_CODE_PREFIX[kind] || 'OTH';
  function nextPartyCode(parties, kind) {
    const prefix = partyCodePrefix(kind);
    const used = new Set((parties || []).map(x => String((x && x.code) || '').trim().toUpperCase()));
    let max = 0;
    for (const code of used) {
      const m = code.match(new RegExp('^' + prefix + '-(\\d+)$'));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    let n = max + 1;
    while (used.has(prefix + '-' + String(n).padStart(4, '0'))) n++;
    return prefix + '-' + String(n).padStart(4, '0');
  }
  /* يثبّت كود الجهة عند الحفظ: كودها الحالي يفضل كما هو عند التعديل،
   * ولو الكود مفقود أو مكرر مع جهة تانية يتولد كود جديد فريد. */
  function assignPartyCode(parties, item) {
    if (!item || typeof item !== 'object') return item;
    const existing = byId(parties, item.id);
    if (existing && existing.code) { item.code = existing.code; return item; }
    const code = typeof item.code === 'string' ? item.code.trim() : '';
    const clash = code && (parties || []).some(x => x.id !== item.id &&
      String(x.code || '').trim().toUpperCase() === code.toUpperCase());
    item.code = (code && !clash) ? code : nextPartyCode(parties, item.kind);
    return item;
  }
  /* ترقية بيانات قديمة: أي جهة بلا كود (أو كود مكرر) تأخذ كودًا فريدًا.
   * يرجع قائمة الجهات اللي اتغيرت عشان المستدعي يحفظها. */
  function ensurePartyCodes(parties) {
    const changed = [];
    const seen = new Set();
    for (const party of parties || []) {
      if (!party || typeof party !== 'object') continue;
      const code = typeof party.code === 'string' ? party.code.trim() : '';
      if (code && !seen.has(code.toUpperCase())) { party.code = code; seen.add(code.toUpperCase()); continue; }
      party.code = nextPartyCode(parties, party.kind);
      seen.add(party.code.toUpperCase());
      changed.push(party);
    }
    return changed;
  }
  /* رقم إذن السلفة/العهدة التالي (عهدة-0001) — نفس نمط أرقام السندات */
  function nextAdvanceNo(advances) {
    const max = (advances || []).reduce((m, a) => {
      const n = parseInt(String((a && a.voucherNo) || '').split('-').pop(), 10);
      return Number.isFinite(n) ? Math.max(m, n) : m;
    }, 0);
    return 'عهدة-' + String(max + 1).padStart(4, '0');
  }
  /* ملخص سلف وعهد شخص واحد — من نفس أرقام الكشف والرصيد،
   * مع تفصيل التسويات بالنوع والنقدي الفعلي مقابل القديم. */
  function advanceSummary(state, partyId) {
    let total = 0, settled = 0, openCount = 0, count = 0;
    let expense = 0, cashReturn = 0, deduction = 0, legacySettled = 0;
    let cashPosted = 0, legacyOpen = 0;
    for (const adv of (state && state.advances) || []) {
      if (adv.partyId !== partyId) continue;
      count++;
      total += toPiasters(adv.amount);
      settled += settledPiasters(adv);
      if (!isSettledAdvance(adv)) openCount++;
      expense += settlementPiasters(adv, 'expense', { nonLegacy: true });
      cashReturn += settlementPiasters(adv, 'cash_return', { nonLegacy: true });
      deduction += settlementPiasters(adv, 'deduction', { nonLegacy: true });
      legacySettled += advanceSettlementsRaw(adv)
        .filter(st => st.legacySettlement)
        .reduce((x, st) => x + toPiasters(st.amount), 0);
      if (advanceCashPosted(adv)) cashPosted += toPiasters(adv.amount);
      if (isLegacyAdvance(adv)) legacyOpen += advanceOpenPiasters(adv);
    }
    return {
      count, openCount,
      total: fromPiasters(total), settled: fromPiasters(settled),
      open: fromPiasters(total - settled),
      expenseSettled: fromPiasters(expense),
      cashReturned: fromPiasters(cashReturn),
      deductionSettled: fromPiasters(deduction),
      legacySettled: fromPiasters(legacySettled),
      cashPostedTotal: fromPiasters(cashPosted),
      legacyOpen: fromPiasters(legacyOpen)
    };
  }

  /* ---------- طبيعة تخصيص السند (26.0.1) ----------
   * account = دفعة تحت الحساب/سداد مستحق: تغيّر رصيد الجهة
   * وتسوّي مستخلصًا/فاتورة. direct = مصروف أو إيراد مباشر خلص:
   * يحرّك النقدية وتكلفة/إيراد المشروع، لكنه لا يترك للجهة رصيدًا
   * وهميًا (إيجار لمالك، شاي وقهوة، مرتب). التخصيصات القديمة بلا
   * nature تُستنتج بحذر من البند: بنود المصروف/الإيراد المباشر
   * direct، والدفعة المقدمة وسداد المستخلصات account، والغامض
   * يبقى account حتى لا تتغير أرصدة قديمة بصمت. */
  const DIRECT_ALLOCATION_CATEGORIES = new Set([
    'إيجارات', 'إيجار مقر', 'مصروفات إدارية', 'ضرائب ورسوم', 'مرتبات وأجور',
    'أجور عمال', 'بيع مواد', 'إيرادات أخرى', 'مصروفات أخرى',
    'ضيافة', 'شاي وقهوة', 'بوفيه'
  ]);
  const ACCOUNT_ALLOCATION_CATEGORIES = new Set([
    'دفعة مقدمة', 'دفعة تحت الحساب', 'سداد مستخلصات / فواتير',
    'تحصيل مستخلصات', 'مواد ومشتريات', 'مقاولو باطن', 'شيكات'
  ]);
  function allocationNature(state, tx, al) {
    if (!al) return 'account';
    if (al.taxSettlement === true || al.nature === 'tax' ||
        String(al.category || (tx && tx.category) || '').trim() === 'سداد ضرائب مستحقة')
      return 'tax';
    if (al.nature === 'direct' || al.nature === 'account') return al.nature;
    if (al.billingId) return 'account';
    if (!al.partyId) return 'direct';
    const category = String(al.category || (tx && tx.category) || '').trim();
    if (DIRECT_ALLOCATION_CATEGORIES.has(category)) return 'direct';
    if (ACCOUNT_ALLOCATION_CATEGORIES.has(category)) return 'account';
    if (tx && tx.sourceRef) return 'account';
    return 'account';
  }
  const allocationIsDirect = (state, tx, al) =>
    allocationNature(state, tx, al) === 'direct';
  const isRetentionReleaseTx = (tx) => !!tx && !!tx.sourceRef &&
    tx.sourceRef.type === 'retentionRelease';
  const isTaxSettlementAllocation = (tx, al) => !!al &&
    (al.taxSettlement === true || al.nature === 'tax' ||
     String(al.category || (tx && tx.category) || '').trim() === 'سداد ضرائب مستحقة');
  const guaranteeCoverOf = (g) => money(g && g.coverAmount != null && Number(g.coverAmount) !== 0
    ? g.coverAmount : (g && g.cover) || 0);
  const guaranteeStatusOf = (g) => String((g && g.status) || 'ساري').trim();
  const guaranteeIsActive = (g) => !!g &&
    !/منتهي|ملغي|مسترد|مفرج|مصادر|expired|cancelled|canceled|released|confiscated/i
      .test(guaranteeStatusOf(g));
  const guaranteeIsReleased = (g) =>
    /منتهي|مسترد|مفرج|expired|released/i.test(guaranteeStatusOf(g));
  const guaranteeIsConfiscated = (g) =>
    /مصادر|confiscated/i.test(guaranteeStatusOf(g));
  const guaranteeIsCancelled = (g) =>
    /ملغي|cancelled|canceled/i.test(guaranteeStatusOf(g));
  /* تحقق خطاب ضمان قبل الحفظ (26.0.4): حدود مبلغ/نص وتواريخ
   * وحساب الغطاء النقدي بس، من غير ما يفرض حقول جديدة على سجلات
   * قديمة — القيمة القديمة زي ما هي ما تمنعش تعديل تاني. */
  function validateGuarantee(state, item, arg) {
    if (!item || typeof item !== 'object') return 'بيانات خطاب الضمان مش صحيحة';
    const existing = arg && typeof arg === 'object'
      ? (arg.existing || (arg.id ? arg : null))
      : (item.id && state ? byId(state.guarantees, item.id) : null);
    const limitErr = validateInputLimits(item, { existing });
    if (limitErr) return limitErr;
    const coverErr = validateMoneyValue(guaranteeCoverOf(item), 'غطاء خطاب الضمان');
    if (coverErr) return coverErr;
    const commissionErr = validateMoneyValue(
      item.commission == null || item.commission === '' ? 0 : item.commission,
      'عمولة خطاب الضمان');
    if (commissionErr) return commissionErr;
    for (const f of ['issueDate', 'expiryDate', 'releaseDate',
        'confiscationDate', 'statusDate', 'date']) {
      if (item[f] && !isDateStr(String(item[f]).slice(0, 10)))
        return 'تاريخ خطاب الضمان مش صحيح';
    }
    if (item.guaranteeCashPosted === true && !item.accountId)
      return 'اختار حساب البنك / الخزينة اللي غطاء الضمان طلع منه الأول';
    if (item.accountId && state && !byId(state.accounts, item.accountId))
      return 'حساب خطاب الضمان المختار مش موجود';
    if (item.projectId && state && !byId(state.projects, item.projectId))
      return 'مشروع خطاب الضمان المختار مش موجود';
    return null;
  }
  /* حركة غطاء/عمولة خطاب الضمان النقدية لا تُفترض رجعيًا على
   * سجلات قديمة: لا تتحرك الخزينة إلا لو السجل معلّم صراحة
   * guaranteeCashPosted وله حساب. الإصدار يخرج الغطاء والعمولة،
   * والإفراج/الانتهاء/الإلغاء يرجع الغطاء فقط، والمصادرة لا ترجعه. */
  function guaranteeCashMovements(state, accountId) {
    const out = [];
    for (const g of (state && state.guarantees) || []) {
      if (!g || g.guaranteeCashPosted !== true || !g.accountId) continue;
      if (accountId && g.accountId !== accountId) continue;
      const cover = toPiasters(guaranteeCoverOf(g));
      const commission = toPiasters(g.commission || 0);
      const issueDate = String(g.issueDate || g.date || '').slice(0, 10);
      if (issueDate && (cover > 0 || commission > 0)) out.push({
        guarantee: g, accountId: g.accountId, date: issueDate,
        kind: 'guarantee_issue', inn: 0, out: cover + commission,
        cover, commission
      });
      const closeDate = String(g.releaseDate || g.confiscationDate ||
        g.statusDate || g.expiryDate || '').slice(0, 10);
      if (cover > 0 && closeDate &&
          (guaranteeIsReleased(g) || guaranteeIsCancelled(g))) out.push({
        guarantee: g, accountId: g.accountId, date: closeDate,
        kind: 'guarantee_release', inn: cover, out: 0,
        cover, commission: 0
      });
    }
    return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }
  /* خصم سلفة من مستحق فاتورة/مستخلص مورد أو مقاول له مقابل في
   * رصيد الجهة، أما خصمها من مرتب موظف/مهندس أو يومية عامل فهو
   * تسوية أجر: ينقص العهدة فقط ولا يبقي رصيدًا وهميًا. */
  function deductionIsBillingSettlement(state, adv, st) {
    if (!adv || !st || st.type !== 'deduction' || st.legacySettlement) return false;
    if (st.billingId) return true;
    const party = byId(state && state.parties, adv.partyId);
    return !!party && (party.kind === 'supplier' || party.kind === 'contractor');
  }
  function deductionAddBackPiasters(state, partyId) {
    let total = 0;
    for (const adv of (state && state.advances) || []) {
      if (adv.partyId !== partyId) continue;
      for (const st of advanceSettlementsRaw(adv))
        if (deductionIsBillingSettlement(state, adv, st))
          total += toPiasters(st.amount);
    }
    return total;
  }

  /* صافي المستخلص/الفاتورة: net لو موجود وإلا gross */
  const billingNetOf = (b) => money(b && b.net != null ? b.net : (b && b.gross) || 0);

  /* ---------- مدفوع المستخلص من مصدر واحد (v26) ----------
   * paid = legacyPaidBaseline + تخصيصات السندات + تسويات خصم
   * سلف مربوطة بالمستخلص، مقصوصًا عند الصافي. baseline هو
   * المدفوع القديم قبل السندات (حقل paid في v25 كان مجمّدًا
   * ولا يتحدث مع السندات، فأول سند كان بيخفيه ويقفز الرقم).
   * عند الترحيل/التطبيع يتحول paid القديم إلى legacyPaidBaseline
   * وpaid نفسه يبقى الرقم المشتق المتزامن، فلا قفزة ولا ازدواج.
   * قبل التطبيع، paid القديم نفسه يعامل كـbaseline. */
  function billingRelatedCashPiasters(state, billing) {
    if (!billing) return 0;
    const wantKind = billing.kind === 'client_cert' ? 'receipt' : 'payment';
    let total = 0;
    for (const tx of activeTx(state || {})) {
      if (tx.kind !== wantKind || isRetentionReleaseTx(tx)) continue;
      for (const al of tx.allocations || []) {
        if (al.billingId || al.partyId !== billing.partyId) continue;
        if (allocationIsDirect(state, tx, al) || isTaxSettlementAllocation(tx, al)) continue;
        if (billing.projectId && al.projectId && al.projectId !== billing.projectId) continue;
        total += toPiasters(al.amount);
      }
    }
    return total;
  }
  /* baseline المخزن صراحة بأي اسم من أسمائه (legacyPaidBaseline
   * هو الأصل، وpaidBaseline/legacyPaid أسماء قديمة لنفس الرقم في
   * طبقات الحفظ): الأكبر بين الموجود منها هو المعتمد حتى لا يضيع
   * مدفوع لو اسم اتحدث والتاني فضل قديم، والتطبيع بيزامنهم كلهم.
   * null يعني مفيش baseline مخزن أصلًا (بيانات قبل v26). */
  function billingStoredBaselinePiasters(billing) {
    if (!billing) return null;
    let found = null;
    for (const f of ['legacyPaidBaseline', 'paidBaseline', 'legacyPaid']) {
      const v = billing[f];
      if (v === undefined || v === null || v === '') continue;
      const n = Number(v);
      if (!Number.isFinite(n)) continue;
      const p = Math.max(0, toPiasters(n));
      found = found === null ? p : Math.max(found, p);
    }
    return found;
  }
  function billingBaselinePiasters(state, billing) {
    if (!billing) return 0;
    const stored = billingStoredBaselinePiasters(billing);
    if (stored !== null) return stored;
    const legacy = Number(billing.paid);
    if (!(Number.isFinite(legacy) && legacy > 0)) return 0;
    /* قبل ترحيل v26 كان paid قد يمثل نفس تخصيصات السندات الموجودة
     * أو مدفوعًا سابقًا بلا سندات. الأساس الآمن هو الجزء الزائد عن
     * التخصيصات/الخصومات الحالية فقط، فلا ازدواج ولا قفزة لأسفل. */
    let already = billingAllocationsPiasters(state, billing.id) +
      billingDeductionPiasters(state, billing.id);
    /* سندات قديمة غير مربوطة بالمستخلص لكن لنفس الجهة/المشروع
     * غالبًا هي نفس المدفوع المخزن، فتخصم من الأساس حتى لا يعد
     * المبلغ مرتين. الترحيل الكامل يوزع هذه السندات على
     * المستخلصات بالترتيب ويخزن baseline صريحًا لكل واحد. */
    already += billingRelatedCashPiasters(state, billing);
    return Math.max(0, toPiasters(legacy) - already);
  }
  const billingLegacyBaseline = (state, billing) =>
    fromPiasters(billingBaselinePiasters(state, billing));
  function billingAllocationsPiasters(state, billingId, excludeTxId) {
    let total = 0;
    for (const tx of activeTx(state || {})) {
      if (excludeTxId && tx.id === excludeTxId) continue;
      for (const al of tx.allocations || [])
        if (al.billingId && al.billingId === billingId) total += toPiasters(al.amount);
    }
    return total;
  }
  function billingSupplierReturnPiasters(state, billingId) {
    let total = 0;
    for (const mv of (state && state.stockMoves) || [])
      if (mv.kind === 'supplier_return' && mv.billingId === billingId)
        total += toPiasters(mv.amount);
    return total;
  }
  function billingDeductionPiasters(state, billingId, excludeSettlementId) {
    let total = 0;
    for (const adv of (state && state.advances) || [])
      total += settlementPiasters(adv, 'deduction',
        { nonLegacy: true, billingId, excludeSettlementId });
    return total;
  }
  /* تجميع الدفعات تحت الحساب (26.0.1): دفعة مقدمة/تحت الحساب
   * غير مربوطة بمستخلص بعينه لا تختفي؛ تتوزع بالترتيب الزمني
   * على أقدم مستخلص/فاتورة مفتوح لنفس الجهة والمشروع، ولو لسه
   * مفيش مستخلص تفضل محفوظة في رصيد الجهة وتسوّي أول مستخلص
   * ييجي بعدها. كل جنيه يتوزع مرة واحدة فقط، والمصروف المباشر
   * لا يدخل التجميع. خصم سلفة مورد/مقاول غير المربوط يعامل
   * بنفس الطريقة. */
  function billingPoolAllocationDetails(state, opts) {
    opts = opts || {};
    const billings = [...((state && state.billings) || [])]
      .filter(b => b && b.status !== 'rejected')
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) ||
        String(a.id || '').localeCompare(String(b.id || '')));
    const capacity = new Map();
    for (const b of billings) {
      const baseline = opts.ignoreBaseline ? 0 : billingBaselinePiasters(state, b);
      const linked = billingAllocationsPiasters(state, b.id, opts.excludeTxId) +
        billingDeductionPiasters(state, b.id, opts.excludeSettlementId) +
        billingSupplierReturnPiasters(state, b.id);
      capacity.set(b.id, Math.max(0,
        Math.max(0, toPiasters(billingNetOf(b))) - baseline - linked));
    }
    const sources = [];
    for (const tx of activeTx(state || {})) {
      if (opts.excludeTxId && tx.id === opts.excludeTxId) continue;
      if (tx.kind !== 'receipt' && tx.kind !== 'payment') continue;
      if (isRetentionReleaseTx(tx)) continue;
      (tx.allocations || []).forEach((al, allocationIndex) => {
        if (al.billingId || !al.partyId) return;
        if (allocationIsDirect(state, tx, al) || isTaxSettlementAllocation(tx, al)) return;
        const amt = toPiasters(al.amount);
        if (!(amt > 0)) return;
        sources.push({ date: tx.date || '', id: tx.id || '',
          sourceKey: 'tx:' + (tx.id || '') + ':' + allocationIndex,
          txId: tx.id || null, allocationIndex,
          kind: tx.kind, partyId: al.partyId,
          projectId: al.projectId || null, amount: amt });
      });
    }
    for (const adv of (state && state.advances) || []) {
      for (const st of advanceSettlementsRaw(adv)) {
        if (opts.excludeSettlementId && st.id === opts.excludeSettlementId) continue;
        if (Array.isArray(opts.excludeSettlementIds) &&
            opts.excludeSettlementIds.includes(st.id)) continue;
        if (st.billingId || !deductionIsBillingSettlement(state, adv, st)) continue;
        const amt = toPiasters(st.amount);
        if (!(amt > 0)) continue;
        sources.push({ date: st.date || adv.date || '', id: st.id || adv.id || '',
          sourceKey: 'settlement:' + (st.id || adv.id || ''),
          advanceId: adv.id || null, settlementId: st.id || null,
          kind: 'payment', partyId: adv.partyId,
          projectId: st.projectId || adv.projectId || null, amount: amt });
      }
    }
    sources.sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
      String(a.id).localeCompare(String(b.id)));
    const allocated = new Map();
    const details = [];
    for (const src of sources) {
      let left = src.amount;
      for (const b of billings) {
        if (left <= 0) break;
        const wantKind = b.kind === 'client_cert' ? 'receipt' : 'payment';
        if (src.kind !== wantKind || src.partyId !== b.partyId) continue;
        if (src.projectId && b.projectId && src.projectId !== b.projectId) continue;
        const room = capacity.get(b.id) || 0;
        if (!(room > 0)) continue;
        const take = Math.min(left, room);
        allocated.set(b.id, (allocated.get(b.id) || 0) + take);
        capacity.set(b.id, room - take);
        details.push(Object.assign({}, src, {
          billingId: b.id, billingKind: b.kind, billingSource: b.source || null,
          amount: take
        }));
        left -= take;
      }
    }
    return { allocated, details };
  }
  function billingPoolAllocations(state, opts) {
    return billingPoolAllocationDetails(state, opts).allocated;
  }
  function poolAmountForSource(state, sourceKey, predicate) {
    return billingPoolAllocationDetails(state).details
      .filter(d => d.sourceKey === sourceKey && (!predicate || predicate(d)))
      .reduce((sum, d) => sum + d.amount, 0);
  }
  const isGoodsReceiptBilling = (billing) => !!billing &&
    billing.source === 'goods_receipt';
  function billingPoolPiasters(state, billing, excludeTxId) {
    if (!billing) return 0;
    return billingPoolAllocations(state, { excludeTxId }).get(billing.id) || 0;
  }
  function billingPaidPiasters(state, billing, excludeTxId) {
    if (!billing) return 0;
    const net = Math.max(0, toPiasters(billingNetOf(billing)));
    const linked = billingAllocationsPiasters(state, billing.id, excludeTxId) +
      billingDeductionPiasters(state, billing.id) +
      billingSupplierReturnPiasters(state, billing.id);
    const pool = billingPoolPiasters(state, billing, excludeTxId);
    let total;
    if (billingStoredBaselinePiasters(billing) !== null) {
      /* التشغيل العادي: المدفوع من مصادره بس (baseline + سندات +
       * خصومات + مرتجع + دفعات تحت الحساب)، وحقل paid الخام مجرد
       * رقم متزامن للعرض — فإلغاء سند ينقص المدفوع فعلًا ومش
       * بيفضل الرقم القديم عايش في paid. استرجاع مدفوع مخزن بلا
       * سندات شغل repairBillingPaidBaselines عند التطبيع/الاستيراد. */
      total = billingBaselinePiasters(state, billing) + linked + pool;
    } else {
      const legacy = Math.max(0, toPiasters(billing.paid));
      total = Math.max(legacy, linked + pool);
    }
    return Math.min(net, Math.max(0, total));
  }
  const billingPaid = (state, billing) => fromPiasters(billingPaidPiasters(state, billing));
  const billingRemaining = (state, billing) =>
    fromPiasters(Math.max(0, toPiasters(billingNetOf(billing)) -
      billingPaidPiasters(state, billing)));
  /* حالة مشتقة لا تخفي متبقيًا: paid اليدوية مع متبقٍ ترجع
   * partial/open، والمكتمل فعلًا يبقى paid. المرفوض/المؤرشف كما هو. */
  function billingStatusOf(state, billing) {
    if (!billing) return 'open';
    if (billing.status === 'rejected') return 'rejected';
    if (billing.archived) return billing.status || 'open';
    const net = toPiasters(billingNetOf(billing));
    const paid = billingPaidPiasters(state, billing);
    if (net > 0 && paid >= net) return 'paid';
    if (billing.status === 'paid' || billing.status === 'partial')
      return paid > 0 ? 'partial' : 'open';
    return billing.status || (paid > 0 ? 'partial' : 'open');
  }
  /* اعتماد مستخلصات خفيف (26.0.7): متابعة وتدقيق فقط.
   * approvalStatus منفصلة تمامًا عن status المالية/السداد،
   * فلا توقف صرفًا ولا تغيّر مدفوعًا أو متبقيًا أو قيدًا.
   * القديم بلا الحقل يظهر legacy ولا يُخترع له اعتماد. */
  const BILLING_APPROVAL_STATUS = {
    draft: 'مسودة', review: 'مراجعة',
    manager_approved: 'اعتماد مدير', legacy: 'قبل نظام الاعتماد'
  };
  const BILLING_APPROVAL_TRANSITIONS = {
    legacy: ['review'], draft: ['review'],
    review: ['draft', 'manager_approved'],
    manager_approved: ['review']
  };
  function billingApprovalStatusOf(billing) {
    const v = billing && billing.approvalStatus;
    return ['draft', 'review', 'manager_approved'].includes(v) ? v : 'legacy';
  }
  function billingApprovalTransitionError(billing, nextStatus) {
    if (!billing) return 'المستخلص مش موجود';
    if (!['draft', 'review', 'manager_approved'].includes(nextStatus))
      return 'مرحلة اعتماد المستخلص مش معروفة';
    if (billing.status === 'rejected')
      return 'المستخلص مرفوض ماليًا — مرحلة الاعتماد للمتابعة ما تتغيرش عليه';
    const from = billingApprovalStatusOf(billing);
    if (from === nextStatus)
      return 'المستخلص أصلًا في مرحلة «' +
        BILLING_APPROVAL_STATUS[nextStatus] + '»';
    if (!(BILLING_APPROVAL_TRANSITIONS[from] || []).includes(nextStatus))
      return 'ما ينفعش تنقل المستخلص من «' +
        BILLING_APPROVAL_STATUS[from] + '» إلى «' +
        BILLING_APPROVAL_STATUS[nextStatus] +
        '» مباشرة — المراحل: مسودة ← مراجعة ← اعتماد مدير';
    return null;
  }
  function applyBillingApproval(billing, nextStatus, actor, at, note) {
    const err = billingApprovalTransitionError(billing, nextStatus);
    if (err) return { error: err };
    const from = billingApprovalStatusOf(billing);
    const item = Object.assign({}, billing, {
      approvalStatus: nextStatus,
      approvalHistory: (Array.isArray(billing.approvalHistory)
        ? billing.approvalHistory : []).concat([{
          from, to: nextStatus,
          by: String(actor || 'المستخدم'),
          at: String(at || new Date().toISOString()),
          note: String(note || '').trim()
        }])
    });
    return { item, from, to: nextStatus };
  }
  /* تعديل مالي بعد مراجعة/اعتماد يرجع المستخلص مسودة، حتى لا
   * يبقى اعتماد مدير على أرقام تغيرت. التعديل نفسه والصرف لا
   * يتوقفان؛ دي إعادة متابعة فقط ومسجلة في السجل. */
  function resetBillingApprovalOnFinancialEdit(existing, item, actor, at) {
    if (!existing || !item) return false;
    const from = billingApprovalStatusOf(existing);
    if (from !== 'review' && from !== 'manager_approved') return false;
    const changed =
      toPiasters(billingNetOf(existing)) !== toPiasters(billingNetOf(item)) ||
      toPiasters(existing.gross || 0) !== toPiasters(item.gross || 0) ||
      toPiasters(existing.retention || 0) !== toPiasters(item.retention || 0) ||
      toPiasters(existing.penalty || 0) !== toPiasters(item.penalty || 0) ||
      toPiasters(existing.materialsDeduction || 0) !==
        toPiasters(item.materialsDeduction || 0) ||
      toPiasters(existing.taxWithheld || 0) !==
        toPiasters(item.taxWithheld || 0) ||
      toPiasters(existing.vat || 0) !== toPiasters(item.vat || 0) ||
      (existing.partyId || null) !== (item.partyId || null) ||
      (existing.projectId || null) !== (item.projectId || null) ||
      (existing.boqItemId || null) !== (item.boqItemId || null) ||
      existing.kind !== item.kind ||
      String(existing.date || '') !== String(item.date || '') ||
      JSON.stringify(existing.certLines || []) !==
        JSON.stringify(item.certLines || []);
    if (!changed) return false;
    item.approvalStatus = 'draft';
    item.approvalHistory = (Array.isArray(existing.approvalHistory)
      ? existing.approvalHistory : []).concat([{
        from, to: 'draft', by: String(actor || 'المستخدم'),
        at: String(at || new Date().toISOString()),
        note: 'رجع مسودة تلقائيًا عشان أرقام المستخلص اتعدلت بعد المراجعة/الاعتماد'
      }]);
    return true;
  }
  /* بند مقايسة اختياري لمصروف: لازم يكون من مقايسة نفس المشروع.
   * effectiveBoqItems معرفة لاحقًا في نفس النطاق وتعمل وقت الاستدعاء. */
  function boqItemRefError(state, projectId, boqItemId, label) {
    if (!boqItemId) return null;
    if (!projectId)
      return 'اختار المشروع الأول عشان بند المقايسة يتربط بمقايسته';
    const boq = effectiveBoqItems(state, projectId)
      .find(b => b.id === boqItemId);
    if (!boq)
      return (label || 'بند المقايسة') +
        ' المختار مش موجود في مقايسة المشروع ده — اختار بند من مقايسته أو سيبه فاضي';
    return null;
  }
  /* تطبيع مستخلص في مكانه: baseline ثابت، وpaid وحالته متزامنان
   * مع المصدر الواحد. لا يمس أرقام المستخلص نفسه. */
  function normalizeBilling(state, billing) {
    if (!billing || typeof billing !== 'object') return billing;
    billing.legacyPaidBaseline = billingLegacyBaseline(state, billing);
    billing.paidBaseline = billing.legacyPaidBaseline;
    billing.paid = billingPaid(state, billing);
    billing.status = billingStatusOf(state, billing);
    return billing;
  }
  /* إصلاح مدفوع مخزن ضايع (26.0.4): مستخلص اتسجل مدفوعه في paid
   * وbaseline صفر وبلا سندات (زي بيانات أول تشغيل/نسخة مسترجعة)
   * كان بيتصفّر أول تطبيع. هنا الزيادة عن كل المصادر المعروفة
   * (baseline + سندات مربوطة + خصومات سلف + مرتجع مورد + دفعات
   * تحت الحساب المتوزعة عليه) تتحول baseline صريح بنفس الفرق،
   * مقصوصة عند الصافي، ويتزامن paidBaseline وpaid والحالة.
   * ده بيحصل عند التطبيع/الاستيراد بس، مش في billingPaid نفسه،
   * فإلغاء سند في التشغيل العادي ينقص المدفوع ولا يرجع. تشغيلها
   * تاني على نفس الحالة لا يغير حاجة ولا يكرر التحذير. */
  function repairBillingPaidBaselines(state) {
    const warnings = [];
    if (!state || typeof state !== 'object' ||
        !Array.isArray(state.billings)) return warnings;
    const poolAllocations = billingPoolAllocations(state);
    for (const b of state.billings) {
      if (!b || typeof b !== 'object') continue;
      const storedPaid = Number(b.paid);
      if (!Number.isFinite(storedPaid) || storedPaid <= 0) continue;
      const net = Math.max(0, toPiasters(billingNetOf(b)));
      if (!(net > 0)) continue;
      const baseline = billingStoredBaselinePiasters(b) || 0;
      const components = billingAllocationsPiasters(state, b.id) +
        billingDeductionPiasters(state, b.id) +
        billingSupplierReturnPiasters(state, b.id) +
        (poolAllocations.get(b.id) || 0);
      const excess = toPiasters(storedPaid) - baseline - components;
      if (!(excess > 0)) continue;
      const room = net - components;
      const newBaseline = Math.min(baseline + excess, Math.max(baseline, room));
      if (!(newBaseline > baseline)) continue;
      const repaired = newBaseline - baseline;
      b.legacyPaidBaseline = fromPiasters(newBaseline);
      b.paidBaseline = b.legacyPaidBaseline;
      const paidPiasters = Math.min(net, newBaseline + components);
      b.paid = fromPiasters(paidPiasters);
      if (b.status !== 'rejected' && !b.archived) {
        if (paidPiasters >= net) b.status = 'paid';
        else if (b.status === 'paid' || b.status === 'partial')
          b.status = paidPiasters > 0 ? 'partial' : 'open';
        else if (!b.status) b.status = paidPiasters > 0 ? 'partial' : 'open';
      }
      const label = b.number || b.description || b.id || 'بدون رقم';
      warnings.push('اتصلح مدفوع المستخلص / الفاتورة «' + label +
        '»: كان متسجل مدفوع ' + fmt(storedPaid) +
        ' جنيه من غير سندات تثبته، فاتثبت منه ' +
        fmt(fromPiasters(repaired)) +
        ' جنيه كمدفوع سابق عشان ما يضيعش من الأرقام');
    }
    return warnings;
  }
  /* تطبيع شيك: ربطه بالمستخلص يملأ الجهة/المشروع الناقصين منه */
  function normalizeCheck(state, check) {
    if (!check || typeof check !== 'object') return check;
    check.billingId = check.billingId || null;
    check.direction = check.direction === 'in' ? 'in' : 'out';
    check.status = check.status || 'pending';
    const billing = check.billingId && state ? byId(state.billings, check.billingId) : null;
    if (billing) {
      if (!check.partyId) check.partyId = billing.partyId || null;
      if (!check.projectId) check.projectId = billing.projectId || null;
    }
    check.partyId = check.partyId || null;
    check.projectId = check.projectId || null;
    check.accountId = check.accountId || null;
    return check;
  }
  /* ترحيل v26 للحالة كلها في مكانها (أول فتح/استيراد): سلف قديمة
   * بلا حركة خزينة رجعية، وbaseline للمستخلصات، وربط الشيكات.
   * idempotent: تشغيله مرتين لا يغير الأرقام. */
  function normalizeStateV26(state) {
    if (!state || typeof state !== 'object') return state;
    for (const adv of state.advances || []) normalizeAdvance(adv);
    /* قبل ما normalizeBilling يزامن paid من مصادره: أي مدفوع مخزن
     * زيادة عن المصادر يتحول baseline حتى لا يضيع في الاسترجاع.
     * التحذيرات نفسها تطلع من repairBillingPaidBaselines مباشرة
     * أو من validateImportBackup، وهنا الإصلاح صامت وidempotent. */
    repairBillingPaidBaselines(state);
    /* baseline القديم هو الجزء الذي لا تمثله سندات مربوطة ولا
     * دفعات تحت الحساب ستتوزع على المستخلص نفسه، حتى لا يعد
     * نفس الجنيه مرتين بعد تفعيل تجميع الدفعات في 26.0.1. */
    const poolAllocations = billingPoolAllocations(state, { ignoreBaseline: true });
    const orderedBillings = [...(state.billings || [])].sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.id || '').localeCompare(String(b.id || '')));
    for (const b of orderedBillings) {
      if (billingStoredBaselinePiasters(b) === null) {
        const legacy = Math.max(0, toPiasters(b.paid));
        const linked = billingAllocationsPiasters(state, b.id) +
          billingDeductionPiasters(state, b.id) +
          billingSupplierReturnPiasters(state, b.id);
        const pool = poolAllocations.get(b.id) || 0;
        b.legacyPaidBaseline = fromPiasters(Math.max(0, legacy - linked - pool));
      }
      normalizeBilling(state, b);
    }
    for (const c of state.checks || []) normalizeCheck(state, c);
    return state;
  }

  function accountMovements(state, accountId) {
    let inn = 0, out = 0;
    for (const tx of activeTx(state)) {
      for (const line of tx.lines || []) {
        if (line.accountId !== accountId) continue;
        const amt = toPiasters(line.amount);
        if (tx.kind === 'receipt' || tx.kind === 'owner_in') inn += amt;
        else if (tx.kind === 'payment' || tx.kind === 'owner_out') out += amt;
        else if (tx.kind === 'transfer') {
          if (line.dir === 'in') inn += amt; else out += amt;
        }
      }
    }
    /* سلف v26: الجديدة cashPosted تنقص حسابها مرة، ورد النقدي
     * من عهدة يزيد حساب التسوية. القديمة والتسويات غير النقدية
     * (مصروف/خصم) لا تحرك الخزينة. */
    for (const adv of (state && state.advances) || []) {
      if (advanceCashPosted(adv) && adv.accountId === accountId)
        out += toPiasters(adv.amount);
      for (const st of advanceSettlementsRaw(adv)) {
        if (st.type !== 'cash_return' || st.legacySettlement) continue;
        if ((st.accountId || adv.accountId) === accountId)
          inn += toPiasters(st.amount);
      }
    }
    for (const ev of guaranteeCashMovements(state, accountId)) {
      inn += ev.inn; out += ev.out;
    }
    return { in: fromPiasters(inn), out: fromPiasters(out) };
  }

  function accountBalance(state, accountId) {
    const acc = byId(state.accounts, accountId);
    if (!acc) return 0;
    const mv = accountMovements(state, accountId);
    return money((acc.openingBalance || 0) + mv.in - mv.out);
  }

  /* ---------- فصل العملات (v13) ----------
   * كل حساب خزينة/بنك له عملة (الافتراضي جنيه مصري EGP). رصيد
   * الحساب بعملته هو، والإجماليات بالجنيه لا تخلط عملات تانية:
   * totalLiquidity بالجنيه فقط، وباقي العملات أرصدتها منفصلة في
   * liquidityByCurrency. التحويل بين عملتين بسعر تحويل يدوي
   * (fxRate على السند/السطر) والقيد المحاسبي بالجنيه دائمًا. */
  const CURRENCIES = [
    { code: 'EGP', label: 'جنيه مصري' }, { code: 'USD', label: 'دولار أمريكي' },
    { code: 'EUR', label: 'يورو' }, { code: 'SAR', label: 'ريال سعودي' },
    { code: 'AED', label: 'درهم إماراتي' }, { code: 'GBP', label: 'جنيه إسترليني' },
    { code: 'KWD', label: 'دينار كويتي' }
  ];
  function currencyCodeOf(account) {
    const raw = String((account && account.currency) || '').trim();
    if (!raw) return 'EGP';
    const up = raw.toUpperCase();
    if (CURRENCIES.some(c => c.code === up)) return up;
    if (/جنيه مصري|EGP/i.test(raw)) return 'EGP';
    if (/دولار/.test(raw)) return 'USD';
    if (/يورو/.test(raw)) return 'EUR';
    if (/ريال/.test(raw)) return 'SAR';
    if (/درهم/.test(raw)) return 'AED';
    if (/إسترليني|استرليني/.test(raw)) return 'GBP';
    if (/دينار/.test(raw)) return 'KWD';
    if (/جنيه/.test(raw)) return 'EGP';
    return up;
  }
  const currencyLabel = (code) =>
    (CURRENCIES.find(c => c.code === code) || {}).label || code;
  const isEgpAccount = (account) => currencyCodeOf(account) === 'EGP';
  function liquidityByCurrency(state) {
    const map = {};
    for (const a of state.accounts || []) {
      if (a.type === 'check') continue;
      const bal = accountBalance(state, a.id);
      if (a.active === false && toPiasters(bal) === 0) continue;
      const code = currencyCodeOf(a);
      map[code] = map[code] || { code, label: currencyLabel(code), total: 0, accounts: [] };
      map[code].total = money(map[code].total + bal);
      map[code].accounts.push({ id: a.id, name: a.name, balance: bal });
    }
    return Object.values(map).sort((x, y) =>
      (x.code === 'EGP' ? -1 : y.code === 'EGP' ? 1 : x.code.localeCompare(y.code)));
  }
  /* إجمالي الجنيه فقط — حسابات العملات التانية ما تدخلش فيه (v13) */
  function totalLiquidity(state) {
    /* نفس تعريف كارت «معايا كام» بالظبط: جنيه بس، من غير حسابات
     * الشيكات تحت التحصيل — مصدر واحد للرقم في كل الشاشات */
    return money((state.accounts || [])
      .filter(a => a.type !== 'check' && isEgpAccount(a))
      .reduce((s, a) => {
        const bal = accountBalance(state, a.id);
        return s + (a.active === false && toPiasters(bal) === 0 ? 0 : bal);
      }, 0));
  }
  /* قيمة سطر سند بالجنيه: مبلغه × سعر التحويل اليدوي لو حسابه
   * بعملة غير الجنيه (fxRate = جنيه لكل وحدة من عملة الحساب). */
  function lineEgpAmount(state, line) {
    const acc = state ? byId(state.accounts, line && line.accountId) : null;
    if (!acc || isEgpAccount(acc)) return money(line && line.amount);
    const rate = Number(line && line.fxRate);
    return money((Number(line && line.amount) || 0) * (rate > 0 ? rate : 0));
  }
  const txEgpTotal = (state, tx) => money(((tx && tx.lines) || [])
    .filter(l => !tx || tx.kind !== 'transfer' || l.dir !== 'in')
    .reduce((sum, l) => sum + lineEgpAmount(state, l), 0));

  function partyBalance(state, partyId) {
    const party = byId(state.parties, partyId);
    if (!party) return 0;
    let bal = 0;
    const opening = toPiasters(party.openingBalance || 0);
    // العميل والموظف/المهندس: رصيد أول المدة = اللي لينا عنده (للموظف: سلفة/عهدة قديمة عليه)
    bal += (party.kind === 'client' || party.kind === 'employee' || party.kind === 'worker') ? opening : -opening;

    // مستخلصات/فواتير: مستخلص عميل يزود اللي لينا، فاتورة مورد/مستخلص مقاول يزود اللي علينا.
    // المدفوع القديم baseline يدخل بنفس اتجاه سندات السداد حتى يبقى
    // صافي المستخلص = الاحتجاز + المتبقي من billingRemaining نفسه.
    for (const b of state.billings || []) {
      if (b.partyId !== partyId || b.status === 'rejected') continue;
      const net = toPiasters(b.net != null ? b.net : (b.gross || 0));
      const ret = toPiasters(b.retention || 0);
      const baseline = billingBaselinePiasters(state, b);
      bal += b.kind === 'client_cert' ? (net + ret - baseline) : -(net + ret) + baseline;
    }
    // حركات نقدية: قبض من عميل ينقص اللي لينا، صرف لمورد ينقص اللي علينا
    for (const tx of activeTx(state)) {
      for (const al of tx.allocations || []) {
        if (al.partyId !== partyId) continue;
        if (allocationIsDirect(state, tx, al) ||
            isTaxSettlementAllocation(tx, al)) continue;
        const amt = toPiasters(al.amount);
        if (tx.kind === 'receipt') bal -= amt;
        else if (tx.kind === 'payment') bal += amt;
      }
    }
    /* سلف: العهدة المفتوحة لينا عند الشخص. تسوية المصروف أو الرد
     * النقدي تنقصها، أما الخصم من مستحقه فينقص العهدة والمستحق
     * معًا فصافي رصيده لا يقفز لحظة الخصم (إضافة الخصم مرة تانية
     * هنا هي مقابل نقص المستحق، لا ازدواج). التسوية القديمة
     * legacySettlement لا تضيف شيئًا حتى لا يتغير رصيد v25. */
    for (const adv of state.advances || []) {
      if (adv.partyId !== partyId) continue;
      bal += advanceOpenPiasters(adv);
    }
    bal += deductionAddBackPiasters(state, partyId);
    /* مرتجع مواد للمورد ينقص مستحقه بنفس قيمة المخزون الخارج،
     * سواء ارتبط بفاتورة استلام بعينها أو بسجل المورد العام. */
    for (const mv of state.stockMoves || [])
      if (mv.kind === 'supplier_return' && mv.supplierId === partyId)
        bal += toPiasters(mv.amount);
    return fromPiasters(bal);
  }

  /* مصروف مباشر فعلي لكل توزيعة سند صرف، بنفس استبعاد دفع
   * مواد المخزن المفتوحة. مصدر واحد لملخص المشروع ولربط
   * المصروف ببند مقايسة، فلا يختلف الموزع عن التكلفة. */
  function directCostAllocationRows(state, projectId) {
    const goodsRemainingByParty = new Map();
    for (const b of state.billings || []) {
      if (!isGoodsReceiptBilling(b) || b.status === 'rejected') continue;
      if (b.projectId && b.projectId !== projectId) continue;
      goodsRemainingByParty.set(b.partyId,
        (goodsRemainingByParty.get(b.partyId) || 0) +
        toPiasters(billingRemaining(state, b)));
    }
    const rows = [];
    for (const tx of activeTx(state)) {
      if (tx.kind !== 'payment' || isRetentionReleaseTx(tx)) continue;
      (tx.allocations || []).forEach((al, allocationIndex) => {
        if (al.projectId !== projectId) return;
        if (!allocationIsDirect(state, tx, al) ||
            isTaxSettlementAllocation(tx, al)) return;
        let amt = toPiasters(al.amount);
        const party = al.partyId ? byId(state.parties, al.partyId) : null;
        const cat = String(al.category || tx.category || '');
        if (party && party.kind === 'supplier' &&
            /مواد|مشتريات/.test(cat)) {
          const room = goodsRemainingByParty.get(al.partyId) || 0;
          const excluded = Math.min(amt, room);
          goodsRemainingByParty.set(al.partyId, room - excluded);
          amt -= excluded;
        }
        rows.push({ tx, allocation: al, allocationIndex,
          amountPiasters: Math.max(0, amt) });
      });
    }
    return rows;
  }

  /* ---------- ملخص مشروع ---------- */
  function projectSummary(state, projectId) {
    const project = byId(state.projects, projectId) || {};
    let received = 0, paid = 0, cashReceived = 0, cashPaid = 0;
    for (const tx of activeTx(state)) {
      for (const al of tx.allocations || []) {
        if (al.projectId !== projectId) continue;
        if (tx.kind === 'receipt') { received += toPiasters(al.amount); cashReceived += toPiasters(al.amount); }
        else if (tx.kind === 'payment') { paid += toPiasters(al.amount); cashPaid += toPiasters(al.amount); }
      }
    }
    /* مدفوع/مقبوض قديم baseline وتسويات سلف غير نقدية على المشروع
     * من نفس مصادر billingPaid والعهد: المصروف تكلفة/مدفوع،
     * والخصم سداد مستحق بلا نقدية (يدخل المدفوع مرة واحدة حتى
     * لا تنقص التكلفة ولا تتكرر). الرد النقدي والقديم لا يدخلان. */
    let legacyReceived = 0, legacyPaid = 0, advanceExpense = 0, advanceDeduction = 0;
    for (const b of state.billings || []) {
      if (b.projectId !== projectId || b.status === 'rejected') continue;
      if (b.kind === 'client_cert') legacyReceived += billingBaselinePiasters(state, b);
      else legacyPaid += billingBaselinePiasters(state, b);
    }
    for (const adv of state.advances || []) {
      advanceExpense += settlementPiasters(adv, 'expense',
        { nonLegacy: true, projectId });
      advanceDeduction += settlementPiasters(adv, 'deduction',
        { nonLegacy: true, projectId });
    }
    received += legacyReceived;
    paid += legacyPaid + advanceExpense + advanceDeduction;
    /* 26.0.2: التكلفة الفعلية استحقاقية من مصدر واحد، لا «كل
     * المدفوع + مواد المخزن». دفع مورد مواد المخزن (مقدمًا أو
     * تحت الحساب أو بشيك أو خصم عهدة) يسوّي مستحق الاستلام،
     * والتكلفة تدخل مرة واحدة عند صرف المادة للمشروع. استرداد
     * الاحتجاز حركة نقدية/رصيد، وليس تكلفة أو تحصيلًا جديدًا. */
    const poolDetails = billingPoolAllocationDetails(state).details;
    const goodsPoolBySource = new Map();
    const billingPoolBySource = new Map();
    for (const d of poolDetails) {
      billingPoolBySource.set(d.sourceKey,
        (billingPoolBySource.get(d.sourceKey) || 0) + d.amount);
      if (d.billingSource === 'goods_receipt')
        goodsPoolBySource.set(d.sourceKey,
          (goodsPoolBySource.get(d.sourceKey) || 0) + d.amount);
    }
    let billingCost = 0;
    for (const b of state.billings || []) {
      if (b.projectId !== projectId || b.status === 'rejected' ||
          b.kind === 'client_cert' || isGoodsReceiptBilling(b)) continue;
      billingCost += Math.max(0, toPiasters(b.gross) -
        toPiasters(b.penalty) - toPiasters(b.materialsDeduction));
    }
    const directCost = directCostAllocationRows(state, projectId)
      .reduce((sum, r) => sum + r.amountPiasters, 0);
    let deductionCost = 0;
    for (const adv of state.advances || []) {
      for (const st of advanceSettlementsRaw(adv)) {
        if (st.type !== 'deduction' || st.legacySettlement) continue;
        if ((st.projectId || adv.projectId || null) !== projectId) continue;
        const linkedBilling = st.billingId ? byId(state.billings, st.billingId) : null;
        if (linkedBilling && linkedBilling.kind !== 'client_cert') continue;
        const pooled = billingPoolBySource.get('settlement:' + (st.id || adv.id || '')) || 0;
        deductionCost += Math.max(0, toPiasters(st.amount) - pooled);
      }
    }
    let postedLaborAdvances = 0;
    for (const row of state.labor || []) {
      if (row.projectId !== projectId || !row.postedTxId) continue;
      const matched = laborDeductionPiasters(state, row);
      postedLaborAdvances += Math.max(0,
        Math.min(toPiasters(row.advances), laborGrossPiasters(row)) - matched);
    }
    // علينا في المشروع: فواتير ومستخلصات موردين/مقاولين ناقص المدفوع الفعلي لكل واحد
    // (المشتق من تخصيصات السندات، أو قيمة paid القديمة كـfallback — شوف billingPaid)
    let owed = 0, certIn = 0;
    for (const b of state.billings || []) {
      if (b.projectId !== projectId || b.status === 'rejected') continue;
      if (b.kind === 'client_cert') certIn += toPiasters(billingNetOf(b));
      else owed += toPiasters(Math.max(0, billingRemaining(state, b)));
    }
    owed += extraPayablePiasters(state, todayStr(), projectId);
    owed += openCheckCommitmentPiasters(state, { direction: 'out', projectId });
    owed += toPiasters(retentionSummary(state, { projectId }).contractor.remaining);
    const plannedCost = (state.budgets || [])
      .filter(b => b.projectId === projectId)
      .reduce((s, b) => s + toPiasters(b.planned), 0);
    /* تكلفة المواد المصروفة من المخزن على المشروع (v14) — نموذج
     * التكلفة: الشراء على المخزن (مستحق مورد) والصرف على المشروع،
     * فتكلفة المشروع = منصرف نقدي على المشروع + مواد مصروفة صافية،
     * ودفع المورد لمواد المخزن لا يُخصّص على مشروع (validateVoucher
     * يمنعه) عشان التكلفة ما تتحسبش مرتين. */
    const materialsCost = toPiasters(projectMaterialsCost(state, projectId));
    const accrued = accruedProjectCostPiasters(state, projectId, todayStr());
    const actualCost = billingCost + directCost + advanceExpense +
      deductionCost + materialsCost + accrued.total + postedLaborAdvances;
    // قيمة المشروع من المقايسة + أوامر التغيير المعتمدة لو فيه مقايسة (v12)،
    // وإلا قيمة العقد المكتوبة زي ما هي (بيانات قديمة)
    const contractValue = toPiasters(projectContractValue(state, project));
    const retSum = retentionSummary(state, { projectId });
    return {
      contractValue: fromPiasters(contractValue),
      received: fromPiasters(received),
      paid: fromPiasters(paid),
      cashReceived: fromPiasters(cashReceived),
      cashPaid: fromPiasters(cashPaid),
      legacyReceived: fromPiasters(legacyReceived),
      legacyPaid: fromPiasters(legacyPaid),
      advanceExpenseSettlements: fromPiasters(advanceExpense),
      advanceDeductionSettlements: fromPiasters(advanceDeduction),
      owed: fromPiasters(owed),
      remaining: fromPiasters(Math.max(0, contractValue - received)),
      certified: fromPiasters(certIn),
      plannedCost: fromPiasters(plannedCost),
      materialsCost: fromPiasters(materialsCost),
      accruedLaborCost: fromPiasters(accrued.labor),
      accruedRecurringCost: fromPiasters(accrued.recurring),
      actualCost: fromPiasters(actualCost),
      expectedProfit: fromPiasters(contractValue - Math.max(plannedCost, actualCost)),
      net: fromPiasters(received - paid),
      cashNet: fromPiasters(cashReceived - cashPaid),
      boqTotal: boqTotal(state, projectId),
      executedValue: boqProgress(state, projectId).executedValue,
      remainingBoqValue: boqProgress(state, projectId).remainingValue,
      retentionHeldForUs: retSum.client.remaining,
      retentionHeldByUs: retSum.contractor.remaining,
      approvedChangeOrders: approvedChangeTotal(state, projectId)
    };
  }

  /* ---------- كشف حساب (مشروع/جهة/حساب مالي) ----------
   * مصدر واحد للحركات والاتجاهات (v8): رصيد آخر صف يساوي الرصيد الرسمي
   * لنفس الجهة/المشروع/الحساب دائمًا:
   * - حساب مالي: الرصيد الافتتاحي + أسطر السندات (closing = accountBalance)
   * - جهة: الافتتاحي (لعميل +/لغيره −) + مستخلصات العميل وارد − فواتير
   *   ومستخلصات الموردين والمقاولين منصرف − قبض منه + صرف له + السلف
   *   غير المُسوّاة وارد (closing = partyBalance)
   * - مشروع: مستخلصات العميل وارد − مستحقات الغير منصرف − قبض على
   *   المشروع + صرف لجهات على المشروع (closing = projectBalance).
   *   مصروفات المشروع العامة بدون جهة (أجور ونحوه) تظهر في projectSummary
   *   كمنصرف نقدي، ولا تدخل كشف المستحقات ده.
   */

  /* مرجع مشروع/جهة داخل سطر كشف (v20): الاسم والكود من نفس
   * بيانات المشروع/الجهة، وكود المشروع بنفس اشتقاق الواجهة
   * P-… لو المشروع مالوش كود مخزن. */
  function projectCodeOf(state, project) {
    if (!project) return '';
    if (project.code) return String(project.code);
    const m = String(project.id || '').match(/(\d{3,})/);
    if (m) return 'P-' + m[1];
    const idx = (state.projects || []).findIndex(x => x.id === project.id);
    return 'P-' + (1024 + Math.max(0, idx));
  }
  function projectRef(state, projectId) {
    const pr = projectId ? byId(state.projects, projectId) : null;
    return {
      projectId: pr ? pr.id : (projectId || null),
      projectName: pr ? (pr.name || '') : '',
      projectCode: pr ? projectCodeOf(state, pr) : ''
    };
  }
  function partyRef(state, partyId) {
    const party = partyId ? byId(state.parties, partyId) : null;
    return {
      partyId: party ? party.id : (partyId || null),
      partyName: party ? (party.name || '') : '',
      partyCode: party ? (party.code || '') : '',
      partyKind: party ? (party.kind || '') : ''
    };
  }
  /* إجماليات سطور كشف مجمعة على مشروع أو جهة (v20) — من نفس
   * سطور الكشف، فمجموعها يساوي إجمالي وارد/منصرف الكشف كله. */
  function statementTotalsBy(rows, key) {
    const map = new Map();
    for (const r of rows || []) {
      const isProject = key !== 'party';
      const id = isProject ? (r.projectId || '__none') : (r.partyId || '__none');
      if (!map.has(id)) map.set(id, {
        id,
        projectId: isProject ? (r.projectId || null) : undefined,
        projectName: isProject ? (r.projectName || '') : undefined,
        projectCode: isProject ? (r.projectCode || '') : undefined,
        partyId: !isProject ? (r.partyId || null) : undefined,
        partyName: !isProject ? (r.partyName || '') : undefined,
        partyCode: !isProject ? (r.partyCode || '') : undefined,
        count: 0, totalInP: 0, totalOutP: 0
      });
      const g = map.get(id);
      g.count++;
      g.totalInP += toPiasters(r.in);
      g.totalOutP += toPiasters(r.out);
    }
    return [...map.values()].map(g => {
      const out = Object.assign({}, g, {
        totalIn: fromPiasters(g.totalInP),
        totalOut: fromPiasters(g.totalOutP),
        net: fromPiasters(g.totalInP - g.totalOutP)
      });
      delete out.totalInP; delete out.totalOutP;
      return out;
    }).sort((a, b) =>
      (a.id === '__none') - (b.id === '__none') ||
      String(a.projectName || a.partyName || '').localeCompare(
        String(b.projectName || b.partyName || ''), 'ar'));
  }
  const statementProjectTotals = (rows) => statementTotalsBy(rows, 'project');
  const statementPartyTotals = (rows) => statementTotalsBy(rows, 'party');
  /* فلترة كشف جهة على مشروع بعينه (v20): '' = الكل،
   * '__none' = حركات من غير مشروع، غير كده مشروع محدد.
   * الرصيد الجاري في السطور يفضل رصيد الكشف الرسمي،
   * والإجماليات الراجعة للحركات المعروضة بس. */
  function filterStatementByProject(statement, projectId) {
    const rows = (statement && statement.rows) || [];
    const wanted = projectId || '';
    const shown = !wanted ? rows.slice()
      : rows.filter(r => wanted === '__none' ? !r.projectId : r.projectId === wanted);
    let totIn = 0, totOut = 0;
    for (const r of shown) { totIn += toPiasters(r.in); totOut += toPiasters(r.out); }
    return {
      rows: shown, filtered: !!wanted, projectId: wanted,
      totalIn: fromPiasters(totIn), totalOut: fromPiasters(totOut),
      net: fromPiasters(totIn - totOut),
      projectTotals: statementProjectTotals(rows)
    };
  }
  function filterStatementByParty(statement, partyId) {
    const rows = (statement && statement.rows) || [];
    const wanted = partyId || '';
    const shown = !wanted ? rows.slice()
      : rows.filter(r => wanted === '__none' ? !r.partyId : r.partyId === wanted);
    let totIn = 0, totOut = 0;
    for (const r of shown) { totIn += toPiasters(r.in); totOut += toPiasters(r.out); }
    return {
      rows: shown, filtered: !!wanted, partyId: wanted,
      totalIn: fromPiasters(totIn), totalOut: fromPiasters(totOut),
      net: fromPiasters(totIn - totOut),
      partyTotals: statementPartyTotals(rows)
    };
  }

  /* 26.2.4: كل سطر كشف يحمل sourceType/sourceId لمصدره الحقيقي
   * (سند/مستخلص/مخزن/سلفة/ضمان) حتى يفتح «فتح وتعديل» السجل
   * الصحيح؛ السطور المشتقة كالاحتجاز والمدفوع السابق وخصم العهدة
   * تفتح مصدرها (المستخلص/السلفة) لا معرفًا وهميًا. */
  function statementFor(state, sel) {
    const rows = [];
    let opening = 0;
    if (sel.type === 'account') {
      const acc = byId(state.accounts, sel.id);
      opening = acc ? (acc.openingBalance || 0) : 0;
    } else if (sel.type === 'party') {
      const p = byId(state.parties, sel.id);
      if (p) opening = (p.kind === 'client' || p.kind === 'employee' || p.kind === 'worker') ? (p.openingBalance || 0) : -(p.openingBalance || 0);
    }
    const txs = activeTx(state).slice().sort((a, b) =>
      String(a.date).localeCompare(String(b.date)) || String(a.voucherNo).localeCompare(String(b.voucherNo)));
    const goodsPoolBySource = new Map();
    for (const d of billingPoolAllocationDetails(state).details) {
      if (d.billingSource !== 'goods_receipt') continue;
      goodsPoolBySource.set(d.sourceKey,
        (goodsPoolBySource.get(d.sourceKey) || 0) + d.amount);
    }
    for (const tx of txs) {
      if (sel.type === 'account') {
        let inn = 0, out = 0, hit = false;
        for (const line of tx.lines || []) {
          if (line.accountId !== sel.id) continue;
          hit = true;
          if (tx.kind === 'receipt' || tx.kind === 'owner_in' || (tx.kind === 'transfer' && line.dir === 'in')) inn += toPiasters(line.amount);
          else out += toPiasters(line.amount);
        }
        if (!hit) continue;
        const allocs = tx.allocations || [];
        const projectIds = [...new Set(allocs.map(a => a.projectId).filter(Boolean))];
        const partyIds = [...new Set(allocs.map(a => a.partyId).filter(Boolean))];
        rows.push(Object.assign({
          id: tx.id, sourceType: 'transaction', sourceId: tx.id,
          date: tx.date, voucherNo: tx.voucherNo, kind: tx.kind,
          description: tx.description || '', responsible: tx.responsible || '',
          category: tx.category || '',
          in: fromPiasters(inn), out: fromPiasters(out),
          projectIds, partyIds,
          projectNames: projectIds.map(id => projectRef(state, id).projectName).filter(Boolean),
          projectCodes: projectIds.map(id => projectRef(state, id).projectCode).filter(Boolean),
          partyNames: partyIds.map(id => partyRef(state, id).partyName).filter(Boolean),
          partyCodes: partyIds.map(id => partyRef(state, id).partyCode).filter(Boolean)
        }, projectIds.length === 1 ? projectRef(state, projectIds[0]) : projectRef(state, null),
           partyIds.length === 1 ? partyRef(state, partyIds[0]) : partyRef(state, null)));
      } else {
        /* سطر لكل مشروع في كشف الجهة، وسطر لكل جهة في كشف
         * المشروع (v20): سند متقسم على مشروعين يظهر سطرين
         * بمبلغ كل مشروع، ومجموعهما مبلغ السند من غير ازدواج. */
        const groups = new Map();
        (tx.allocations || []).forEach((al, allocationIndex) => {
          let inn = 0, out = 0;
          const nature = allocationNature(state, tx, al);
          if (sel.type === 'party') {
            if (al.partyId !== sel.id) return;
            if (nature === 'direct' || nature === 'tax') { inn = 0; out = 0; }
            else if (tx.kind === 'receipt') out = toPiasters(al.amount);
            else if (tx.kind === 'payment') inn = toPiasters(al.amount);
            else return;
          } else {
            if (al.projectId !== sel.id) return;
            if (nature === 'tax') { inn = 0; out = 0; }
            else if (nature === 'direct') {
              if (tx.kind === 'receipt') inn = toPiasters(al.amount);
              else if (tx.kind === 'payment') out = toPiasters(al.amount);
              else return;
            } else if (tx.kind === 'receipt') out = toPiasters(al.amount);
            else if (tx.kind === 'payment') {
              const goodsPool = goodsPoolBySource.get(
                'tx:' + tx.id + ':' + allocationIndex) || 0;
              inn = Math.max(0, toPiasters(al.amount) - goodsPool);
            } else return;
          }
          const key = (sel.type === 'party' ? (al.projectId || '') : (al.partyId || '')) +
            '|' + nature;
          if (!groups.has(key)) groups.set(key, {
            inn: 0, out: 0, categories: new Set(), nature,
            projectId: sel.type === 'party' ? (al.projectId || null) : sel.id,
            partyId: sel.type === 'party' ? sel.id : (al.partyId || null)
          });
          const g = groups.get(key);
          g.inn += inn; g.out += out;
          if (al.category) g.categories.add(al.category);
        });
        for (const g of groups.values()) {
          rows.push(Object.assign({
            id: tx.id, sourceType: 'transaction', sourceId: tx.id,
            date: tx.date, voucherNo: tx.voucherNo, kind: tx.kind,
            description: tx.description || '', responsible: tx.responsible || '',
            category: [...g.categories].join('، ') || tx.category || '',
            nature: g.nature,
            in: fromPiasters(g.inn), out: fromPiasters(g.out)
          }, projectRef(state, g.projectId), partyRef(state, g.partyId)));
        }
      }
    }
    if (sel.type === 'account') {
      /* سلف v26 النقدية في كشف الحساب من نفس مصدر accountBalance:
       * صرف العهدة منصرف، والرد النقدي وارد، والقديمة بلا سطر. */
      for (const adv of state.advances || []) {
        const party = byId(state.parties, adv.partyId);
        if (advanceCashPosted(adv) && adv.accountId === sel.id) rows.push(Object.assign({
          id: adv.id, sourceType: 'advance', sourceId: adv.id,
          date: adv.date, voucherNo: adv.voucherNo || '', kind: 'advance',
          description: 'سلفة / عهدة لـ' + ((party && party.name) || '') +
            (adv.purpose ? ' — ' + adv.purpose : ''),
          responsible: '', category: 'سلف وعهد',
          in: 0, out: money(adv.amount)
        }, projectRef(state, adv.projectId || null), partyRef(state, adv.partyId || null)));
        for (const st of advanceSettlementsRaw(adv)) {
          if (st.type !== 'cash_return' || st.legacySettlement) continue;
          if ((st.accountId || adv.accountId) !== sel.id) continue;
          rows.push(Object.assign({
            id: adv.id, sourceType: 'advanceSettlement', sourceId: adv.id, settlementId: st.id || null,
            date: st.date || adv.date, voucherNo: adv.voucherNo || '',
            kind: 'advance_settlement',
            description: 'رد نقدي من عهدة ' + ((party && party.name) || '') +
              (st.notes ? ' — ' + st.notes : ''),
            responsible: '', category: st.category || 'سلف وعهد',
            in: money(st.amount), out: 0
          }, projectRef(state, st.projectId || adv.projectId || null),
             partyRef(state, adv.partyId || null)));
        }
      }
      for (const ev of guaranteeCashMovements(state, sel.id)) {
        rows.push(Object.assign({
          id: ev.guarantee.id, sourceType: 'guarantee', sourceId: ev.guarantee.id,
          date: ev.date, voucherNo: '', kind: ev.kind,
          description: ev.kind === 'guarantee_issue'
            ? 'غطاء وعمولة خطاب ضمان اتخصموا من الحساب'
            : 'غطاء خطاب ضمان رجع للحساب',
          responsible: '', category: 'خطابات ضمان',
          in: fromPiasters(ev.inn), out: fromPiasters(ev.out)
        }, projectRef(state, ev.guarantee.projectId || null),
           partyRef(state, ev.guarantee.partyId || null)));
      }
      rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
        String(a.voucherNo).localeCompare(String(b.voucherNo)));
    }
    if (sel.type !== 'account') {
      for (const b of state.billings || []) {
        const match = sel.type === 'project' ? b.projectId === sel.id : b.partyId === sel.id;
        if (!match || b.status === 'rejected') continue;
        const net = billingNetOf(b);
        rows.push({
          id: b.id, sourceType: 'billing', sourceId: b.id,
          date: b.date, voucherNo: b.number || '', kind: b.kind,
          description: b.description || (b.kind === 'client_cert' ? 'مستخلص عميل' : b.kind === 'contractor_cert' ? 'مستخلص مقاول' : 'فاتورة مورد'),
          responsible: '', category: '',
          in: b.kind === 'client_cert' ? net : 0,
          out: b.kind === 'client_cert' ? 0 : net,
          dueDate: b.dueDate || null,
          ...projectRef(state, b.projectId || null),
          ...partyRef(state, b.partyId || null)
        });
        const ret = money(b.retention || 0);
        if (ret > 0) rows.push({
          id: b.id, sourceType: 'billing', sourceId: b.id,
          date: b.date, voucherNo: b.number || '', kind: 'retention',
          description: b.kind === 'client_cert'
            ? 'احتجاز ضمان محتجَز عند العميل (مستحق لينا عند الاسترداد)'
            : 'احتجاز ضمان محتجزينه (مستحق عليا عند الاسترداد)',
          responsible: '', category: 'احتجازات',
          in: b.kind === 'client_cert' ? ret : 0,
          out: b.kind === 'client_cert' ? 0 : ret,
          dueDate: null,
          ...projectRef(state, b.projectId || null),
          ...partyRef(state, b.partyId || null)
        });
        const baseline = billingLegacyBaseline(state, b);
        if (baseline > 0) rows.push({
          id: b.id, sourceType: 'billing', sourceId: b.id,
          date: b.date, voucherNo: b.number || '', kind: 'legacy_paid',
          description: b.kind === 'client_cert'
            ? 'مقبوض سابق من المستخلص (قبل سندات البرنامج)'
            : 'مدفوع سابق من المستخلص / الفاتورة (قبل سندات البرنامج)',
          responsible: '', category: 'مدفوع سابق',
          in: b.kind === 'client_cert' ? 0 : baseline,
          out: b.kind === 'client_cert' ? baseline : 0,
          dueDate: null,
          ...projectRef(state, b.projectId || null),
          ...partyRef(state, b.partyId || null)
        });
      }
      if (sel.type === 'project') {
        // صرف المواد من المخزن تكلفة على المشروع (منصرف) ومرتجعها
        // وارد يخفّض التكلفة — نفس أرقام projectSummary ولوحة
        // المتابعة، ورصيد آخر صف يفضل مساويًا projectBalance (v14)
        for (const mv of state.stockMoves || []) {
          if (mv.projectId !== sel.id) continue;
          if (mv.kind !== 'issue' && mv.kind !== 'return') continue;
          const mat = byId(state.materials, mv.materialId);
          const amt = money(mv.amount);
          rows.push({
            id: mv.id, sourceType: 'stockMove', sourceId: mv.id,
            date: mv.date, voucherNo: mv.number || '', kind: 'stock_' + mv.kind,
            description: (mv.kind === 'issue' ? 'صرف مواد من المخزن: ' : 'مرتجع مواد للمخزن: ') +
              ((mat && mat.name) || 'مواد') + ' — ' + mv.qty + ' ' + ((mat && mat.unit) || '') +
              (mv.boqDescription ? ' على بند «' + mv.boqDescription + '»' : ''),
            responsible: mv.responsible || '', category: 'مواد من المخزن',
            in: mv.kind === 'return' ? amt : 0,
            out: mv.kind === 'issue' ? amt : 0, dueDate: null,
            ...projectRef(state, mv.projectId || null),
            ...partyRef(state, mv.supplierId || null)
          });
        }
      }
      if (sel.type === 'project') {
        /* تسويات سلف على المشروع: المصروف تكلفة منصرفة، والخصم
         * سداد مستحق وارد في كشف المستحقات — نفس معادلة
         * projectBalance حتى يفضل آخر صف مساويًا له. */
        for (const adv of state.advances || []) {
          for (const st of advanceSettlementsRaw(adv)) {
            if (st.legacySettlement) continue;
            if ((st.projectId || adv.projectId || null) !== sel.id) continue;
            if (st.type !== 'expense' && st.type !== 'deduction') continue;
            const party = byId(state.parties, adv.partyId);
            const linkedBilling = st.billingId ? byId(state.billings, st.billingId) : null;
            const goodsPool = goodsPoolBySource.get('settlement:' + (st.id || adv.id || '')) || 0;
            const goodsSettled = st.type === 'deduction' &&
              (isGoodsReceiptBilling(linkedBilling) || goodsPool > 0);
            const deductionIn = st.type === 'deduction' &&
              deductionIsBillingSettlement(state, adv, st)
              ? Math.max(0, toPiasters(st.amount) - goodsPool) : 0;
            rows.push({
              id: adv.id, sourceType: 'advanceSettlement', sourceId: adv.id, settlementId: st.id || null,
              date: st.date || adv.date, voucherNo: adv.voucherNo || '',
              kind: 'advance_settlement',
              description: (st.type === 'expense'
                ? 'مصروف من عهدة ' : 'خصم من مستحق ') +
                ((party && party.name) || '') +
                (st.notes ? ' — ' + st.notes : ''),
              responsible: '', category: st.category || 'سلف وعهد',
              in: fromPiasters(deductionIn),
              out: st.type === 'expense' || (st.type === 'deduction' &&
                !deductionIsBillingSettlement(state, adv, st)) ? money(st.amount) : 0,
              dueDate: null,
              ...projectRef(state, sel.id),
              ...partyRef(state, adv.partyId || null)
            });
          }
        }
      }
      if (sel.type === 'party') {
        // السلفة/العهدة سطر وارد بمبلغها كله، وكل تسوية بسطرها
        // بمبلغ التسوية (جزئية أو كاملة) — الصافي هو الباقي عليه،
        // ورصيد آخر صف يفضل مساويًا partyBalance دائمًا.
        for (const adv of state.advances || []) {
          if (adv.partyId !== sel.id) continue;
          const purpose = adv.purpose ? (' — ' + adv.purpose) : '';
          rows.push({
            id: adv.id, sourceType: 'advance', sourceId: adv.id,
            date: adv.date, voucherNo: adv.voucherNo || '', kind: 'advance',
            description: 'سلفة / عهدة أخدها' + purpose,
            responsible: '', category: 'سلف وعهد',
            in: money(adv.amount), out: 0, dueDate: adv.dueDate || null,
            ...projectRef(state, adv.projectId || null),
            ...partyRef(state, adv.partyId || null)
          });
          const settlements = advanceSettlementsRaw(adv);
          if (settlements.length) {
            for (const st of settlements) {
              const label = st.legacySettlement ? 'تسوية سابقة لسلفة / عهدة'
                : st.type === 'cash_return' ? 'رد نقدي من عهدة'
                : st.type === 'deduction' ? 'تسوية عهدة بالخصم من المستحق'
                : 'تسوية عهدة بمصروف';
              rows.push({
                id: adv.id, sourceType: 'advanceSettlement', sourceId: adv.id, settlementId: st.id || null,
                date: st.date || adv.settledDate || adv.date,
                voucherNo: adv.voucherNo || '', kind: 'advance_settlement',
                description: label + purpose + (st.notes ? ' — ' + st.notes : ''),
                responsible: '', category: st.category || 'سلف وعهد',
                in: 0, out: money(st.amount), dueDate: null,
                ...projectRef(state, st.projectId || adv.projectId || null),
                ...partyRef(state, adv.partyId || null)
              });
              /* الخصم ينقص المستحق كمان: سطر وارد مقابل حتى يفضل
               * آخر صف مساويًا partyBalance ولا يقفز الرصيد. */
              if (st.type === 'deduction' && !st.legacySettlement &&
                  deductionIsBillingSettlement(state, adv, st)) rows.push({
                id: adv.id, sourceType: 'advanceSettlement', sourceId: adv.id, settlementId: st.id || null,
                date: st.date || adv.settledDate || adv.date,
                voucherNo: adv.voucherNo || '', kind: 'advance_deduction',
                description: 'خصم من مستحق مقابل عهدة' + purpose,
                responsible: '', category: st.category || 'سلف وعهد',
                in: money(st.amount), out: 0, dueDate: null,
                ...projectRef(state, st.projectId || adv.projectId || null),
                ...partyRef(state, adv.partyId || null)
              });
            }
          } else {
            const settled = settledValue(adv);
            if (settled > 0) rows.push({
              id: adv.id, sourceType: 'advanceSettlement', sourceId: adv.id,
              date: adv.settledDate || adv.date, voucherNo: adv.voucherNo || '',
              kind: 'advance_settlement',
              description: (isSettledAdvance(adv) ? 'تسوية كاملة' : 'تسوية جزئية') +
                ' لسلفة / عهدة' + purpose,
              responsible: '', category: 'سلف وعهد',
              in: 0, out: settled, dueDate: null,
              ...projectRef(state, adv.projectId || null),
              ...partyRef(state, adv.partyId || null)
            });
          }
        }
      }
      for (const mv of state.stockMoves || []) {
        if (mv.kind !== 'supplier_return') continue;
        const match = sel.type === 'party'
          ? mv.supplierId === sel.id : mv.projectId === sel.id;
        if (!match) continue;
        const mat = byId(state.materials, mv.materialId);
        rows.push({
          id: mv.id, sourceType: 'stockMove', sourceId: mv.id,
          date: mv.date, voucherNo: mv.number || '', kind: 'supplier_return',
          description: 'مرتجع مواد للمورد' + (mat ? ': ' + mat.name : ''),
          responsible: mv.responsible || '', category: 'مرتجع مواد',
          in: money(mv.amount), out: 0, dueDate: null,
          ...projectRef(state, mv.projectId || null),
          ...partyRef(state, mv.supplierId || null)
        });
      }
      rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
        String(a.voucherNo).localeCompare(String(b.voucherNo)));
    }
    let bal = toPiasters(opening);
    let totIn = 0, totOut = 0;
    for (const r of rows) {
      bal += toPiasters(r.in) - toPiasters(r.out);
      totIn += toPiasters(r.in); totOut += toPiasters(r.out);
      r.balance = fromPiasters(bal);
    }
    const accruals = [];
    if (sel.type === 'project' || sel.type === 'party') {
      for (const row of state.labor || []) {
        if (activePostingTx(state, 'labor', row.id)) continue;
        if (row.date && String(row.date).slice(0, 10) > todayStr()) continue;
        if (sel.type === 'project' && row.projectId !== sel.id) continue;
        if (sel.type === 'party' && row.workerId !== sel.id) continue;
        const net = laborNet(row, state);
        if (net > 0) accruals.push({ type: 'labor', id: row.id,
          label: 'يومية عمال مستحقة لسه ما اتدفعتش', date: row.date,
          amount: net, direction: 'out' });
      }
      if (sel.type === 'project') {
        for (const rec of state.recurring || []) {
          if ((rec.projectId || null) !== sel.id) continue;
          const info = recurringDueInfo(state, rec, todayStr());
          if (info.isDue && info.amountDue > 0) accruals.push({
            type: 'recurring', id: rec.id,
            label: 'مصروف دوري مستحق: ' + (rec.name || ''),
            date: info.dueDate, amount: info.amountDue, direction: 'out',
            periods: info.periods });
        }
      }
      for (const direction of ['in', 'out']) {
        const amount = openCheckCommitmentPiasters(state, {
          direction,
          partyId: sel.type === 'party' ? sel.id : undefined,
          projectId: sel.type === 'project' ? sel.id : undefined
        });
        if (amount > 0) accruals.push({ type: 'openCheck',
          label: direction === 'in'
            ? 'شيكات واردة مفتوحة زائدة عن المستخلصات'
            : 'شيكات صادرة مفتوحة زائدة عن المستحقات',
          amount: fromPiasters(amount), direction });
      }
    }
    const accrualNet = accruals.reduce((sum, r) =>
      sum + (r.direction === 'in' ? toPiasters(r.amount) : -toPiasters(r.amount)), 0);
    return {
      opening: money(opening), rows,
      totalIn: fromPiasters(totIn), totalOut: fromPiasters(totOut),
      net: fromPiasters(totIn - totOut), closing: fromPiasters(bal),
      accruals, closingWithAccruals: fromPiasters(bal + accrualNet),
      projectTotals: statementProjectTotals(rows),
      partyTotals: statementPartyTotals(rows)
    };
  }

  /* الرصيد الرسمي للمشروع في كشف المستحقات (نفس معادلة كشف حساب
   * المشروع): مستخلصات واحتجاز ومدفوع سابق baseline وسندات ومواد
   * مخزن وتسويات سلف (مصروف تكلفة وخصم سداد مستحق). */
  function projectBalance(state, projectId) {
    let bal = 0;
    for (const b of state.billings || []) {
      if (b.projectId !== projectId || b.status === 'rejected') continue;
      const net = toPiasters(billingNetOf(b)) + toPiasters(b.retention || 0);
      const baseline = billingBaselinePiasters(state, b);
      bal += b.kind === 'client_cert' ? (net - baseline) : -(net) + baseline;
    }
    const goodsPoolBySource = new Map();
    for (const d of billingPoolAllocationDetails(state).details) {
      if (d.billingSource !== 'goods_receipt') continue;
      goodsPoolBySource.set(d.sourceKey,
        (goodsPoolBySource.get(d.sourceKey) || 0) + d.amount);
    }
    for (const tx of activeTx(state)) {
      (tx.allocations || []).forEach((al, allocationIndex) => {
        if (al.projectId !== projectId) return;
        if (isTaxSettlementAllocation(tx, al)) return;
        const amt = toPiasters(al.amount);
        if (allocationIsDirect(state, tx, al)) {
          if (tx.kind === 'receipt') bal += amt;
          else if (tx.kind === 'payment') bal -= amt;
        } else if (tx.kind === 'receipt') bal -= amt;
        else if (tx.kind === 'payment') {
          const goodsPool = goodsPoolBySource.get(
            'tx:' + tx.id + ':' + allocationIndex) || 0;
          bal += Math.max(0, amt - goodsPool);
        }
      });
    }
    bal -= toPiasters(projectMaterialsCost(state, projectId));
    for (const adv of state.advances || []) {
      bal -= settlementPiasters(adv, 'expense', { nonLegacy: true, projectId });
      for (const st of advanceSettlementsRaw(adv)) {
        if (st.type !== 'deduction' || st.legacySettlement) continue;
        if ((st.projectId || adv.projectId || null) !== projectId) continue;
        if (!deductionIsBillingSettlement(state, adv, st)) {
          bal -= toPiasters(st.amount);
        } else {
          const goodsPool = goodsPoolBySource.get(
            'settlement:' + (st.id || adv.id || '')) || 0;
          bal += Math.max(0, toPiasters(st.amount) - goodsPool);
        }
      }
    }
    for (const mv of state.stockMoves || [])
      if (mv.kind === 'supplier_return' && mv.projectId === projectId)
        bal += toPiasters(mv.amount);
    return fromPiasters(bal);
  }

  /* ---------- كشف حساب خزينة/بنك/محفظة بفترة (v17) ----------
   * مصدر واحد مع accountBalance: رصيد أول الفترة = الافتتاحي +
   * صافي كل الحركات قبل «من»، ورصيد آخر الفترة = أول الفترة +
   * صافي كل حركات الفترة (المعروضة والمفلترة بره العرض)، فلو
   * الفترة لحد النهاردة ومن غير فلتر، آخر صف = الرصيد الرسمي.
   * مع فلتر مشروع/جهة/نوع، الإجماليات للمعروض فقط، والرصيد
   * الجاري وآخر الفترة يفضلوا أرصدة الحساب الفعلية، وصافي
   * الحركات غير المعروضة راجع في hiddenNet للمطابقة:
   * opening + (totalIn-totalOut) + hiddenNet = closing. */
  const STATEMENT_PRESETS = [
    { id: 'today', label: 'النهاردة' },
    { id: 'week', label: 'الأسبوع ده' },
    { id: 'month', label: 'الشهر ده' },
    { id: 'lastMonth', label: 'الشهر اللي فات' },
    { id: 'year', label: 'السنة دي' },
    { id: 'all', label: 'الكل' },
    { id: 'custom', label: 'فترة مخصوصة' }
  ];
  function statementPeriodRange(preset, today) {
    const t = isDateStr(today) ? today : todayStr();
    const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
    if (preset === 'today') return { preset, from: t, to: t };
    if (preset === 'week') {
      /* الأسبوع في مصر يبدأ السبت */
      const dow = new Date(y, m - 1, Number(t.slice(8, 10))).getDay();
      const sinceSaturday = (dow + 1) % 7;
      return { preset, from: addDays(t, -sinceSaturday), to: t };
    }
    if (preset === 'month')
      return { preset, from: t.slice(0, 7) + '-01', to: t };
    if (preset === 'lastMonth') {
      const firstThis = t.slice(0, 7) + '-01';
      const lastPrev = addDays(firstThis, -1);
      return { preset, from: lastPrev.slice(0, 7) + '-01', to: lastPrev };
    }
    if (preset === 'year') return { preset, from: y + '-01-01', to: t };
    if (preset === 'all') return { preset, from: '', to: '' };
    return { preset: 'custom', from: t.slice(0, 7) + '-01', to: t };
  }
  function accountStatement(state, accountId, opts) {
    opts = opts || {};
    const acc = byId(state.accounts, accountId);
    let from = isDateStr(opts.from) ? opts.from : '';
    let to = isDateStr(opts.to) ? opts.to : '';
    if (from && to && from > to) { const x = from; from = to; to = x; }
    const projectId = opts.projectId || '';
    const partyId = opts.partyId || '';
    const kind = opts.kind || '';
    const filtered = !!(projectId || partyId || kind);
    /* أحداث الحساب من مصدر واحد: أسطر السندات + سلف نقدية وردها.
     * opening + (totalIn-totalOut) + hiddenNet = closing دائمًا. */
    const events = [];
    for (const tx of activeTx(state)) {
      let inn = 0, out = 0; const methods = [];
      for (const line of tx.lines || []) {
        if (line.accountId !== accountId) continue;
        const amt = toPiasters(line.amount);
        if (tx.kind === 'receipt' || tx.kind === 'owner_in' ||
            (tx.kind === 'transfer' && line.dir === 'in')) inn += amt;
        else out += amt;
        if (line.method && !methods.includes(line.method)) methods.push(line.method);
      }
      if (!inn && !out) continue;
      const allocs = tx.allocations || [];
      events.push({
        id: tx.id, sourceType: 'transaction', sourceId: tx.id, date: tx.date, voucherNo: tx.voucherNo || '', kind: tx.kind,
        description: tx.description || '', responsible: tx.responsible || '',
        category: tx.category || '', methods,
        partyIds: [...new Set(allocs.map(a => a.partyId).filter(Boolean))],
        projectIds: [...new Set(allocs.map(a => a.projectId).filter(Boolean))],
        inn, out
      });
    }
    for (const adv of state.advances || []) {
      const party = byId(state.parties, adv.partyId);
      if (advanceCashPosted(adv) && adv.accountId === accountId) events.push({
        id: adv.id, sourceType: 'advance', sourceId: adv.id, date: adv.date, voucherNo: adv.voucherNo || '', kind: 'advance',
        description: 'سلفة / عهدة لـ' + ((party && party.name) || '') +
          (adv.purpose ? ' — ' + adv.purpose : ''),
        responsible: '', category: 'سلف وعهد',
        methods: adv.paymentMethod ? [adv.paymentMethod] : [],
        partyIds: adv.partyId ? [adv.partyId] : [],
        projectIds: adv.projectId ? [adv.projectId] : [],
        inn: 0, out: toPiasters(adv.amount)
      });
      for (const st of advanceSettlementsRaw(adv)) {
        if (st.type !== 'cash_return' || st.legacySettlement) continue;
        if ((st.accountId || adv.accountId) !== accountId) continue;
        events.push({
          id: adv.id, sourceType: 'advanceSettlement', sourceId: adv.id, settlementId: st.id || null, advanceId: adv.id,
          date: st.date || adv.date, voucherNo: adv.voucherNo || '',
          kind: 'advance_settlement',
          description: 'رد نقدي من عهدة ' + ((party && party.name) || '') +
            (st.notes ? ' — ' + st.notes : ''),
          responsible: '', category: st.category || 'سلف وعهد',
          methods: st.paymentMethod ? [st.paymentMethod] : [],
          partyIds: adv.partyId ? [adv.partyId] : [],
          projectIds: (st.projectId || adv.projectId) ? [st.projectId || adv.projectId] : [],
          inn: toPiasters(st.amount), out: 0
        });
      }
    }
    for (const ev of guaranteeCashMovements(state, accountId)) {
      events.push({
        id: ev.guarantee.id, sourceType: 'guarantee', sourceId: ev.guarantee.id, date: ev.date, voucherNo: '',
        kind: ev.kind,
        description: ev.kind === 'guarantee_issue'
          ? 'غطاء وعمولة خطاب ضمان اتخصموا من الحساب'
          : 'غطاء خطاب ضمان رجع للحساب',
        responsible: '', category: 'خطابات ضمان', methods: [],
        partyIds: ev.guarantee.partyId ? [ev.guarantee.partyId] : [],
        projectIds: ev.guarantee.projectId ? [ev.guarantee.projectId] : [],
        inn: ev.inn, out: ev.out
      });
    }
    events.sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
      String(a.voucherNo).localeCompare(String(b.voucherNo)) ||
      String(a.id).localeCompare(String(b.id)));
    let bal = toPiasters(acc ? acc.openingBalance : 0);
    let opening = null;
    let totIn = 0, totOut = 0, hiddenIn = 0, hiddenOut = 0;
    const rows = [];
    for (const ev of events) {
      const date = String(ev.date || '').slice(0, 10);
      if (from && date < from) { bal += ev.inn - ev.out; continue; }
      if (opening === null) opening = bal;
      if (to && date > to) break;
      bal += ev.inn - ev.out;
      const kindOk = !kind || ev.kind === kind ||
        (kind === 'in' && ev.inn > 0) || (kind === 'out' && ev.out > 0) ||
        (kind === 'owner' && (ev.kind === 'owner_in' || ev.kind === 'owner_out')) ||
        (kind === 'advance' && (ev.kind === 'advance' || ev.kind === 'advance_settlement'));
      const show = kindOk &&
        (!projectId || ev.projectIds.includes(projectId)) &&
        (!partyId || ev.partyIds.includes(partyId));
      if (!show) { hiddenIn += ev.inn; hiddenOut += ev.out; continue; }
      totIn += ev.inn; totOut += ev.out;
      rows.push({
        id: ev.id, sourceType: ev.sourceType, sourceId: ev.sourceId, settlementId: ev.settlementId || null, advanceId: ev.advanceId || null, date: ev.date,
        voucherNo: ev.voucherNo, kind: ev.kind,
        description: ev.description, responsible: ev.responsible,
        category: ev.category, methods: ev.methods,
        partyIds: ev.partyIds, projectIds: ev.projectIds,
        partyNames: ev.partyIds.map(id => (byId(state.parties, id) || {}).name || '').filter(Boolean),
        projectNames: ev.projectIds.map(id => (byId(state.projects, id) || {}).name || '').filter(Boolean),
        in: fromPiasters(ev.inn), out: fromPiasters(ev.out),
        balance: fromPiasters(bal)
      });
    }
    if (opening === null) opening = bal;
    return {
      accountId, from, to, projectId, partyId, kind, filtered,
      opening: fromPiasters(opening), rows,
      totalIn: fromPiasters(totIn), totalOut: fromPiasters(totOut),
      net: fromPiasters(totIn - totOut),
      hiddenIn: fromPiasters(hiddenIn), hiddenOut: fromPiasters(hiddenOut),
      hiddenNet: fromPiasters(hiddenIn - hiddenOut),
      closing: fromPiasters(bal),
      currentBalance: accountBalance(state, accountId)
    };
  }

  /* ---------- تقارير فترات ---------- */
  function periodKey(dateStr, period) {
    const d = String(dateStr || '');
    if (period === 'day') return d.slice(0, 10);
    if (period === 'month') return d.slice(0, 7);
    return d.slice(0, 4);
  }

  function totalsByPeriod(state, period, key) {
    let inn = 0, out = 0;
    const byMethod = {};
    const add = (date, amt, method, isIn) => {
      if (periodKey(date, period) !== key || !(amt > 0)) return;
      const m = method || 'cash';
      byMethod[m] = byMethod[m] || { in: 0, out: 0 };
      if (isIn) { inn += amt; byMethod[m].in += amt; }
      else { out += amt; byMethod[m].out += amt; }
    };
    for (const tx of activeTx(state)) {
      for (const line of tx.lines || []) {
        const acc = byId(state.accounts, line.accountId);
        if (!acc || !isEgpAccount(acc) || acc.type === 'check') continue;
        if (tx.kind === 'transfer') continue;
        const amt = toPiasters(line.amount);
        const isIn = tx.kind === 'receipt' || tx.kind === 'owner_in';
        add(tx.date, amt, line.method, isIn);
      }
      if (tx.kind === 'transfer' && Number(tx.fee) > 0) {
        const src = (tx.lines || []).find(l => l.dir !== 'in');
        const acc = src ? byId(state.accounts, src.accountId) : null;
        if (acc && isEgpAccount(acc) && acc.type !== 'check')
          add(tx.date, toPiasters(tx.fee), src.method, false);
      }
    }
    for (const adv of state.advances || []) {
      const acc = byId(state.accounts, adv.accountId);
      if (advanceCashPosted(adv) && acc && isEgpAccount(acc) && acc.type !== 'check')
        add(adv.date, toPiasters(adv.amount), adv.paymentMethod, false);
      for (const st of advanceSettlementsRaw(adv)) {
        if (st.type !== 'cash_return' || st.legacySettlement) continue;
        const retAcc = byId(state.accounts, st.accountId || adv.accountId);
        if (retAcc && isEgpAccount(retAcc) && retAcc.type !== 'check')
          add(st.date || adv.date, toPiasters(st.amount),
            st.paymentMethod || adv.paymentMethod, true);
      }
    }
    for (const ev of guaranteeCashMovements(state)) {
      const acc = byId(state.accounts, ev.accountId);
      if (!acc || !isEgpAccount(acc) || acc.type === 'check') continue;
      if (ev.inn > 0) add(ev.date, ev.inn, 'خطابات ضمان', true);
      if (ev.out > 0) add(ev.date, ev.out, 'خطابات ضمان', false);
    }
    for (const m of Object.keys(byMethod)) {
      byMethod[m] = { in: fromPiasters(byMethod[m].in), out: fromPiasters(byMethod[m].out) };
    }
    return { in: fromPiasters(inn), out: fromPiasters(out), net: fromPiasters(inn - out), byMethod };
  }

  /* حركة البنوك اليومية/الشهرية: لكل حساب داخل وخارج ورصيد */
  function bankMovement(state, period, key) {
    return (state.accounts || []).map(acc => {
      let inn = 0, out = 0;
      for (const tx of activeTx(state)) {
        if (periodKey(tx.date, period) !== key) continue;
        for (const line of tx.lines || []) {
          if (line.accountId !== acc.id) continue;
          const amt = toPiasters(line.amount);
          if (tx.kind === 'receipt' || tx.kind === 'owner_in' || (tx.kind === 'transfer' && line.dir === 'in')) inn += amt;
          else out += amt;
        }
      }
      for (const adv of state.advances || []) {
        if (advanceCashPosted(adv) && adv.accountId === acc.id &&
            periodKey(adv.date, period) === key) out += toPiasters(adv.amount);
        for (const st of advanceSettlementsRaw(adv)) {
          if (st.type !== 'cash_return' || st.legacySettlement) continue;
          if ((st.accountId || adv.accountId) !== acc.id) continue;
          if (periodKey(st.date || adv.date, period) === key)
            inn += toPiasters(st.amount);
        }
      }
      for (const ev of guaranteeCashMovements(state, acc.id)) {
        if (periodKey(ev.date, period) !== key) continue;
        inn += ev.inn; out += ev.out;
      }
      return {
        account: acc, in: fromPiasters(inn), out: fromPiasters(out),
        balance: accountBalance(state, acc.id)
      };
    });
  }

  /* ---------- متأخرات والتزامات ---------- */
  function daysBetween(a, b) {
    const ms = new Date(b) - new Date(a);
    return Math.floor(ms / 86400000);
  }
  const todayStr = () => localDate(); // تاريخ اليوم المحلي مش UTC

  function overdueClients(state, today) {
    today = today || todayStr();
    const out = [];
    for (const b of state.billings || []) {
      if (b.kind !== 'client_cert' || b.status === 'rejected') continue;
      const remaining = billingRemaining(state, b);
      if (remaining <= 0) continue;
      if (!b.dueDate || b.dueDate >= today) continue; // لسه ما استحقش — مش متأخر
      const late = daysBetween(b.dueDate, today);
      out.push({
        billing: b, party: byId(state.parties, b.partyId),
        project: byId(state.projects, b.projectId),
        amount: remaining, dueDate: b.dueDate, daysLate: Math.max(0, late)
      });
    }
    return out.sort((a, b) => b.daysLate - a.daysLate || b.amount - a.amount);
  }

  /* شيك مفتوح؟ المرحّل بسند لم يعد التزامًا مستقبليًا، والمغلق
   * (اتصرف/رجع/اتلغى) كذلك. */
  const CHECK_CLOSED_STATUS = ['paid', 'cancelled', 'cashed', 'cleared', 'bounced'];
  const isOpenCheck = (state, c) => !!c &&
    !CHECK_CLOSED_STATUS.includes(c.status || 'pending') &&
    !(state && isPosted(state, 'check', c.id));
  /* الجزء الزائد من شيكات مرتبطة بمستخلصات عن متبقيها: المستخلص
   * نفسه التزام بمتبقيه، والشيك المرتبط به وسيلة سداده فلا يُعد
   * مرتين. الزائد فقط (شيك أكبر من المتبقي) التزام إضافي، ويوزع
   * متبقي المستخلص على شيكاته المرتبطة بترتيب الاستحقاق حتى لا
   * يغطي شيكان نفس المتبقي مرتين. يرجع Map checkId -> excess. */
  function openCheckCommitments(state, direction) {
    const billings = [...((state && state.billings) || [])]
      .filter(b => b && b.status !== 'rejected' &&
        (direction === 'in' ? b.kind === 'client_cert' : b.kind !== 'client_cert'))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) ||
        String(a.id || '').localeCompare(String(b.id || '')));
    const pool = new Map(billings.map(b => [b.id,
      Math.max(0, toPiasters(billingRemaining(state, b)))]));
    const checks = ((state && state.checks) || [])
      .filter(c => c.direction === direction && isOpenCheck(state, c))
      .slice().sort((a, b) =>
        (!!b.billingId) - (!!a.billingId) ||
        String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')) ||
        String(a.id || '').localeCompare(String(b.id || '')));
    const out = new Map();
    for (const c of checks) {
      let left = Math.max(0, toPiasters(c.amount));
      let covered = 0;
      const takeFrom = (billing) => {
        if (!(left > 0) || !billing) return;
        const room = pool.get(billing.id) || 0;
        const take = Math.min(left, room);
        if (!(take > 0)) return;
        pool.set(billing.id, room - take);
        covered += take; left -= take;
      };
      if (c.billingId) takeFrom(billings.find(b => b.id === c.billingId));
      if (left > 0 && c.partyId) {
        for (const b of billings) {
          if (!(left > 0)) break;
          if (b.partyId !== c.partyId) continue;
          if (c.projectId && b.projectId && c.projectId !== b.projectId) continue;
          takeFrom(b);
        }
      }
      out.set(c.id, { check: c, amount: toPiasters(c.amount),
        covered, excess: left });
    }
    return out;
  }
  function openCheckCommitmentPiasters(state, opts) {
    opts = opts || {};
    const direction = opts.direction === 'in' ? 'in' : 'out';
    let total = 0;
    for (const row of openCheckCommitments(state, direction).values()) {
      const c = row.check;
      if (opts.partyId && c.partyId !== opts.partyId) continue;
      if (opts.projectId && c.projectId !== opts.projectId) continue;
      total += row.excess;
    }
    return total;
  }
  function linkedCheckExcess(state, direction) {
    const excess = new Map();
    for (const row of openCheckCommitments(state, direction).values())
      if (row.check.billingId) excess.set(row.check.id, row.excess);
    return excess;
  }
  /* تكلفة مستحقة لسه ما اترحّلتش: يومية عمال بإجماليها ناقص
   * خصومات سلف اتسجلت عليها فعلًا، ومصروف دوري جه ميعاده.
   * عند الترحيل تخرج من هنا وتدخل المدفوع مرة واحدة. */
  function accruedProjectCostPiasters(state, projectId, today) {
    today = today || todayStr();
    let labor = 0, recurring = 0;
    const rows = [...((state && state.labor) || [])]
      .filter(r => (r.projectId || null) === projectId &&
        !activePostingTx(state, 'labor', r.id) &&
        (!r.date || String(r.date).slice(0, 10) <= today));
    for (const row of rows) {
      labor += Math.max(0, laborGrossPiasters(row) -
        laborDeductionPiasters(state, row));
    }
    for (const rec of (state && state.recurring) || []) {
      if ((rec.projectId || null) !== projectId) continue;
      const info = recurringDueInfo(state, rec, today);
      if (info.isDue) recurring += toPiasters(info.amountDue);
    }
    return { labor, recurring, total: labor + recurring };
  }
  function obligations(state, today) {
    today = today || todayStr();
    const out = [];
    for (const b of state.billings || []) {
      if (b.kind === 'client_cert' || b.status === 'rejected') continue;
      const remaining = billingRemaining(state, b);
      if (remaining <= 0) continue;
      out.push({
        label: b.kind === 'contractor_cert' ? 'مستخلص مقاول'
          : b.source === 'goods_receipt' ? 'استلام مواد من مورد' : 'فاتورة مورد',
        party: byId(state.parties, b.partyId), project: byId(state.projects, b.projectId),
        amount: remaining, dueDate: b.dueDate, billingId: b.id,
        daysLate: b.dueDate ? Math.max(0, daysBetween(b.dueDate, today)) : 0
      });
    }
    for (const row of openCheckCommitments(state, 'out').values()) {
      const c = row.check;
      const amount = fromPiasters(row.excess);
      if (!(amount > 0)) continue;
      out.push({
        label: 'شيك صادر ' + (c.checkNo || ''), party: byId(state.parties, c.partyId),
        project: byId(state.projects, c.projectId), amount,
        dueDate: c.dueDate, checkId: c.id, billingId: c.billingId || null,
        daysLate: c.dueDate ? Math.max(0, daysBetween(c.dueDate, today)) : 0
      });
    }
    /* يومية عمال لسه ما اترحّلتش ومصروف دوري جه ميعاده ولسه
     * ما اترحّلش: التزام حقيقي عليا، يدخل الالتزامات و«عليا
     * كام» و«أقدر أصرف» حتى لا يختفي لحد الترحيل. عند الترحيل
     * يخرج من هنا ويدخل سند الصرف مرة واحدة. */
    for (const row of state.labor || []) {
      if (activePostingTx(state, 'labor', row.id)) continue;
      if (row.date && String(row.date).slice(0, 10) > today) continue;
      const net = laborNet(row, state);
      if (!(net > 0)) continue;
      out.push({
        label: 'يومية عمال لسه ما اترحّلتش',
        party: null, project: byId(state.projects, row.projectId),
        amount: net, dueDate: row.date || null, laborId: row.id,
        daysLate: row.date ? Math.max(0, daysBetween(row.date, today)) : 0
      });
    }
    for (const rec of state.recurring || []) {
      const info = recurringDueInfo(state, rec, today);
      if (!info.isDue || !(info.amountDue > 0)) continue;
      out.push({
        label: 'مصروف دوري مستحق: ' + (rec.name || '') +
          (info.periods.length > 1 ? ' (' + info.periods.length + ' شهور)' : ''),
        party: null, project: byId(state.projects, rec.projectId),
        amount: info.amountDue, dueDate: info.dueDate,
        recurringId: rec.id, periods: info.periods,
        daysLate: Math.max(0, daysBetween(info.dueDate, today))
      });
    }
    const retentionPayable = retentionSummary(state, {}).contractor.remaining;
    if (retentionPayable > 0) out.push({
      label: 'احتجاز ضمان علينا للمقاولين والموردين', party: null,
      project: null, amount: retentionPayable, dueDate: null,
      retentionPayable: true, daysLate: 0
    });
    for (const tax of taxPayableDetails(state)) {
      if (!(tax.amount > 0)) continue;
      out.push({ label: tax.label, party: null, project: null,
        amount: tax.amount, dueDate: null, taxCode: tax.code, daysLate: 0 });
    }
    for (const g of state.guarantees || []) {
      if (!guaranteeIsActive(g) || g.guaranteeCashPosted === true) continue;
      const amount = money(guaranteeCoverOf(g) + money(g.commission || 0));
      if (!(amount > 0)) continue;
      out.push({ label: 'غطاء وعمولة خطاب ضمان لسه ما اتخصموش من حساب',
        party: byId(state.parties, g.partyId),
        project: byId(state.projects, g.projectId), amount,
        dueDate: g.issueDate || null, guaranteeId: g.id, daysLate: 0 });
    }
    return out.sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
  }
  function extraPayablePiasters(state, today, projectId) {
    today = today || todayStr();
    let total = 0;
    for (const row of (state && state.labor) || []) {
      if (projectId !== undefined && (row.projectId || null) !== projectId) continue;
      if (activePostingTx(state, 'labor', row.id)) continue;
      if (row.date && String(row.date).slice(0, 10) > today) continue;
      const net = laborNet(row, state);
      if (net > 0) total += toPiasters(net);
    }
    for (const rec of (state && state.recurring) || []) {
      if (projectId !== undefined && (rec.projectId || null) !== projectId) continue;
      const info = recurringDueInfo(state, rec, today);
      if (info.isDue) total += toPiasters(info.amountDue);
    }
    return total;
  }
  /* كروت الرئيسية من مصدر واحد: معايا = سيولة، ليا = أرصدة
   * موجبة، عليا = أرصدة سالبة + يوميات/دوري مستحق لسه ما
   * اترحّلش (مش ممثل في رصيد جهة). */
  function homeTotals(state, today) {
    today = today || todayStr();
    let toMe = 0, iOwe = 0;
    for (const party of (state && state.parties) || []) {
      const bal = toPiasters(partyBalance(state, party.id));
      if (bal > 0) toMe += bal;
      else if (bal < 0) iOwe += -bal;
    }
    const extra = extraPayablePiasters(state, today);
    const checkIn = openCheckCommitmentPiasters(state, { direction: 'in' });
    const checkOut = openCheckCommitmentPiasters(state, { direction: 'out' });
    const tax = taxPayablePiasters(state);
    let guaranteeUnposted = 0;
    for (const g of (state && state.guarantees) || []) {
      if (!guaranteeIsActive(g) || g.guaranteeCashPosted === true) continue;
      guaranteeUnposted += toPiasters(guaranteeCoverOf(g)) +
        toPiasters(g.commission || 0);
    }
    return {
      liquidity: totalLiquidity(state),
      owedToMe: fromPiasters(toMe + checkIn),
      iOwe: fromPiasters(iOwe + extra + checkOut + tax + guaranteeUnposted),
      partyPayable: fromPiasters(iOwe),
      extraPayable: fromPiasters(extra),
      openCheckIn: fromPiasters(checkIn),
      openCheckOut: fromPiasters(checkOut),
      taxPayable: fromPiasters(tax),
      guaranteeUnposted: fromPiasters(guaranteeUnposted)
    };
  }

  function aging(state, today) {
    today = today || todayStr();
    const buckets = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 };
    for (const b of state.billings || []) {
      if (b.kind !== 'client_cert' || b.status === 'rejected') continue;
      const rem = billingRemaining(state, b);
      if (!(rem > 0)) continue;
      const late = b.dueDate && b.dueDate 
< today ? daysBetween(b.dueDate, today) : 0;
      const amt = toPiasters(rem);
      if (late <= 0) buckets.current += amt;
      else if (late <= 30) buckets.d30 += amt;
      else if (late <= 60) buckets.d60 += amt;
      else if (late <= 90) buckets.d90 += amt;
      else buckets.over90 += amt;
    }
    for (const row of openCheckCommitments(state, 'in').values()) {
      if (!(row.excess > 0)) continue;
      const dueDate = row.check.dueDate;
      const late = dueDate && dueDate < today ? daysBetween(dueDate, today) : 0;
      if (late <= 0) buckets.current += row.excess;
      else if (late <= 30) buckets.d30 += row.excess;
      else if (late <= 60) buckets.d60 += row.excess;
      else if (late <= 90) buckets.d90 += row.excess;
      else buckets.over90 += row.excess;
    }
    for (const k of Object.keys(buckets)) buckets[k] = fromPiasters(buckets[k]);
    return buckets;
  }

  /* أقدر أصرف كام بأمان خلال عدد أيام */
  function canSpend(state, days, today) {
    today = today || todayStr();
    const horizon = addDays(today, days || 30);
    const due = obligations(state, today)
      .filter(o => !o.dueDate || o.dueDate <= horizon)
      .reduce((s, o) => s + toPiasters(o.amount), 0);
    return money(totalLiquidity(state) - fromPiasters(due));
  }

  /* ---------- عدّاد فئات النقدية ---------- */
  const DENOMINATIONS = [200, 100, 50, 20, 10, 5];
  function countCash(denominations) {
    let total = 0;
    for (const d of DENOMINATIONS) total += d * (Number((denominations || {})[String(d)]) || 0) * 100;
    total += toPiasters((denominations || {}).coins || 0);
    return fromPiasters(total);
  }

  /* ---------- القيود المحاسبية التلقائية ----------
   * دليل حسابات مبسط بأكواد ثابتة، والقيود متوازنة دائمًا.
   */
  const CHART = [
    { code: '1010', name: 'الخزينة النقدية', type: 'asset' },
    { code: '1020', name: 'البنوك', type: 'asset' },
    { code: '1030', name: 'المحافظ الإلكترونية', type: 'asset' },
    { code: '1040', name: 'شيكات تحت التحصيل', type: 'asset' },
    { code: '1110', name: 'العملاء', type: 'asset' },
    { code: '1120', name: 'سلف وعهد', type: 'asset' },
    { code: '1130', name: 'احتجازات لدى العملاء', type: 'asset' },
    { code: '1140', name: 'ضرائب مخصومة مقدمًا', type: 'asset' },
    { code: '1150', name: 'ضريبة قيمة مضافة (مدخلات)', type: 'asset' },
    { code: '1160', name: 'مخزون مواد بالمخازن والمواقع', type: 'asset' },
    { code: '1170', name: 'غطاء خطابات ضمان لدى البنوك', type: 'asset' },
    { code: '1180', name: 'أرصدة مدينة / دائنة أخرى', type: 'asset' },
    { code: '2010', name: 'الموردون', type: 'liability' },
    { code: '2020', name: 'مقاولو الباطن', type: 'liability' },
    { code: '2030', name: 'شيكات صادرة مستحقة', type: 'liability' },
    { code: '2040', name: 'احتجازات لمقاولي الباطن والموردين', type: 'liability' },
    { code: '2050', name: 'ضريبة قيمة مضافة مستحقة', type: 'liability' },
    { code: '2051', name: 'ضريبة جدول مستحقة', type: 'liability' },
    { code: '2052', name: 'خصم أرباح تجارية وصناعية مستحق', type: 'liability' },
    { code: '2060', name: 'أجور مستحقة', type: 'liability' },
    { code: '2070', name: 'مصروفات مستحقة', type: 'liability' },
    { code: '3010', name: 'رأس المال وتمويل المالك', type: 'equity' },
    { code: '3020', name: 'مسحوبات المالك', type: 'equity' },
    { code: '4010', name: 'إيرادات مستخلصات المشاريع', type: 'revenue' },
    { code: '4020', name: 'خصومات وغرامات مقاولين', type: 'revenue' },
    { code: '4030', name: 'أرباح فروق عملة', type: 'revenue' },
    { code: '4040', name: 'إيرادات أخرى', type: 'revenue' },
    { code: '5010', name: 'تكلفة المشاريع (مواد وأجور ومقاولين)', type: 'expense' },
    { code: '5020', name: 'مصروفات إدارية وتشغيلية', type: 'expense' },
    { code: '5030', name: 'رسوم بنكية ومحافظ', type: 'expense' },
    { code: '5040', name: 'خسائر فروق عملة', type: 'expense' }
  ];

  function accountCodeFor(state, accountId) {
    const acc = byId(state.accounts, accountId);
    if (!acc) return '1010';
    if (acc.type === 'bank') return '1020';
    if (acc.type === 'wallet') return '1030';
    if (acc.type === 'check') return '1040';
    return '1010';
  }
  function partyCodeFor(state, partyId) {
    const p = byId(state.parties, partyId);
    if (!p) return '5020';
    if (p.kind === 'client') return '1110';
    if (p.kind === 'supplier') return '2010';
    if (p.kind === 'contractor') return '2020';
    if (p.kind === 'employee' || p.kind === 'worker') return '1120';
    return '1180';
  }
  function taxPayableDetails(state) {
    const trial = trialBalance(accountantJournal(state || {}));
    const bal = (code) => {
      const row = trial.find(r => String(r.code) === code);
      return row ? toPiasters(row.balance) : 0;
    };
    const vat = Math.max(0, -bal('2050') - Math.max(0, bal('1150')));
    const rows = [
      { code: '2050', label: 'ضريبة قيمة مضافة مستحقة بعد خصم المدخلات',
        amount: fromPiasters(vat) },
      { code: '2051', label: 'ضريبة جدول مستحقة',
        amount: fromPiasters(Math.max(0, -bal('2051'))) },
      { code: '2052', label: 'خصم أرباح تجارية وصناعية مستحق',
        amount: fromPiasters(Math.max(0, -bal('2052'))) }
    ];
    rows.vat = rows[0].amount;
    rows.schedule = rows[1].amount;
    rows.withholding = rows[2].amount;
    rows.total = fromPiasters(rows.reduce((sum, r) => sum + toPiasters(r.amount), 0));
    return rows;
  }
  const taxPayablePiasters = (state) =>
    taxPayableDetails(state).reduce((sum, r) => sum + toPiasters(r.amount), 0);
  const CHART_TYPES = { asset: 'أصول', liability: 'خصوم', equity: 'حقوق ملكية',
    revenue: 'إيرادات', expense: 'مصروفات' };
  /* دليل الحسابات الفعّال (v23): الحسابات النظامية ثابتة الكود
   * (القيود التلقائية مربوطة بيها) وقابلة لإعادة التسمية، وفوقها
   * حسابات المحاسب المخصصة المحفوظة في state.chartAccounts —
   * إضافة وتعديل وتعطيل وحذف (لو مش مستخدمة) من وضع المحاسب. */
  function effectiveChart(state) {
    const custom = ((state && state.chartAccounts) || []).filter(a => a && a.code);
    const byCode = new Map();
    for (const c of CHART) byCode.set(c.code, Object.assign({}, c, { system: true, active: true }));
    for (const a of custom) {
      const code = String(a.code).trim();
      const base = byCode.get(code);
      if (base) { /* تعديل حساب نظامي: الاسم والملاحظات بس */
        if (String(a.name || '').trim()) base.name = String(a.name).trim();
        base.notes = String(a.notes || '');
        base.customized = true;
      } else {
        byCode.set(code, { id: a.id || null, code, name: String(a.name || '').trim(),
          type: CHART_TYPES[a.type] ? a.type : 'expense',
          parentCode: String(a.parentCode || '').trim(),
          notes: String(a.notes || ''), system: false,
          active: a.active !== false });
      }
    }
    return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  }
  const chartNameOf = (state, code) => {
    const wanted = String(code);
    const custom = ((state && state.chartAccounts) || [])
      .find(a => a && String(a.code).trim() === wanted &&
        String(a.name || '').trim());
    if (custom) return String(custom.name).trim();
    return (CHART.find(c => c.code === wanted) || {}).name || wanted;
  };
  const chartName = (code) => (CHART.find(c => c.code === code) || {}).name || code;
  function validateChartAccount(state, item, existing) {
    item = item || {};
    const code = String(item.code || '').trim();
    const name = String(item.name || '').trim();
    if (!code) return 'اكتب كود الحساب (مثال: 5050)';
    if (!/^[0-9][0-9A-Za-z-]{0,19}$/.test(code))
      return 'كود الحساب لازم يبدأ برقم ويكون أرقام وحروف وشرطة بس (مثال: 5050 أو 5050-1)';
    if (!name) return 'اكتب اسم الحساب';
    if (!CHART_TYPES[item.type]) return 'اختار تصنيف الحساب (أصول / خصوم / حقوق ملكية / إيرادات / مصروفات)';
    const chart = effectiveChart(state);
    const dup = chart.find(c => c.code === code &&
      !(existing && String(existing.code) === code));
    if (dup)
      return 'الكود ' + code + ' مستخدم أصلًا لحساب «' + dup.name + '» — اختار كود تاني';
    if (existing && CHART.some(c => c.code === String(existing.code)) &&
        code !== String(existing.code))
      return 'كود الحساب النظامي ما بيتغيرش عشان القيود التلقائية مربوطة بيه — عدّل الاسم بس';
    if (item.parentCode && String(item.parentCode).trim() === code)
      return 'الحساب ما ينفعش يكون تابع لنفسه';
    if (item.parentCode && !chart.some(c => c.code === String(item.parentCode).trim()))
      return 'الحساب الرئيسي اللي اخترته مش موجود في الدليل';
    if (existing && existing.id && chartAccountUsed(state, existing.code)) {
      if (code !== String(existing.code))
        return 'الحساب ده مستخدم في قيود فعلًا — كوده ما يتغيرش عشان القيود القديمة ما تختفيش. اعمل حساب جديد للاستخدام الجاي';
      if (existing.type && item.type !== existing.type)
        return 'الحساب ده مستخدم في قيود فعلًا — تصنيفه ما يتغيرش بأثر رجعي عشان قائمة الدخل والمركز المالي ما يتلخبطوش. اعمل حساب جديد بالتصنيف الصح';
    }
    return null;
  }
  function chartAccountUsed(state, code) {
    code = String(code);
    const inLines = (entries) => (entries || []).some(e =>
      (e.lines || []).some(l => String(l.code) === code));
    return inLines(state && state.journal) || inLines(state && state.openingEntries) ||
      inLines(state && state.manualEntries) ||
      accountantJournal(state || {}).some(e => (e.lines || []).some(l => String(l.code) === code));
  }
  function chartAccountDeleteError(state, code) {
    code = String(code || '');
    if (CHART.some(c => c.code === code))
      return 'ده حساب نظامي مربوط بالقيود التلقائية — ما بيتحذفش، عدّل اسمه لو عايز';
    if (!effectiveChart(state).some(c => c.code === code))
      return 'الحساب ده مش موجود في الدليل';
    if (chartAccountUsed(state, code))
      return 'الحساب ده مستخدم في قيود فعلًا فما ينفعش يتحذف عشان الترابط ما يتكسرش — عطّله بدل الحذف';
    return null;
  }
  /* قوائم مالية من ميزان المراجعة (v23، وضع المحاسب) */
  function financialStatements(state, opts) {
    opts = opts || {};
    const chart = effectiveChart(state);
    const typeOf = (code) => (chart.find(c => c.code === String(code)) || {}).type || 'expense';
    const allJournal = accountantJournal(state || {});
    const to = isDateStr(String(opts.to || '').slice(0, 10)) ? String(opts.to).slice(0, 10) : '';
    const from = isDateStr(String(opts.from || '').slice(0, 10)) ? String(opts.from).slice(0, 10) : '';
    const cumulativeJournal = to
      ? allJournal.filter(e => String(e.date || '').slice(0, 10) <= to) : allJournal;
    const periodJournal = allJournal.filter(e => {
      const d = String(e.date || '').slice(0, 10);
      return (!from || d >= from) && (!to || d <= to);
    });
    const trial = trialBalance(cumulativeJournal);
    const periodTrial = trialBalance(periodJournal);
    const groups = { asset: [], liability: [], equity: [], revenue: [], expense: [] };
    for (const r of trial) {
      const originalType = typeOf(r.code);
      let presentationType = originalType;
      if (originalType === 'asset' && toPiasters(r.balance) < 0)
        presentationType = 'liability';
      else if (originalType === 'liability' && toPiasters(r.balance) > 0)
        presentationType = 'asset';
      groups[presentationType].push(Object.assign({}, r, {
        originalType, presentationType,
        presentationBalance: presentationType === 'liability' ||
          presentationType === 'equity' || presentationType === 'revenue'
          ? fromPiasters(-toPiasters(r.balance)) : r.balance
      }));
    }
    const periodGroups = { revenue: [], expense: [] };
    for (const r of periodTrial) {
      const t = typeOf(r.code);
      if (t === 'revenue' || t === 'expense') periodGroups[t].push(r);
    }
    if (from || to) {
      groups.revenue = periodGroups.revenue;
      groups.expense = periodGroups.expense;
    }
    const sumBal = (rows) => fromPiasters(rows.reduce((s2, r) => s2 + toPiasters(r.balance), 0));
    const revenue = fromPiasters(-periodGroups.revenue.reduce((s2, r) => s2 + toPiasters(r.balance), 0));
    const expenses = sumBal(periodGroups.expense);
    const netProfit = money(revenue - expenses);
    const cumulativeRevenue = fromPiasters(-trial
      .filter(r => typeOf(r.code) === 'revenue')
      .reduce((s2, r) => s2 + toPiasters(r.balance), 0));
    const cumulativeExpenses = sumBal(trial.filter(r => typeOf(r.code) === 'expense'));
    const cumulativeNetProfit = money(cumulativeRevenue - cumulativeExpenses);
    const assets = fromPiasters(groups.asset.reduce((s2, r) =>
      s2 + Math.abs(toPiasters(r.balance)), 0));
    const liabilities = fromPiasters(groups.liability.reduce((s2, r) =>
      s2 + Math.abs(toPiasters(r.balance)), 0));
    const equity = fromPiasters(-trial
      .filter(r => typeOf(r.code) === 'equity')
      .reduce((s2, r) => s2 + toPiasters(r.balance), 0));
    const parentAggregates = [];
    for (const parent of chart) {
      const children = chart.filter(c => String(c.parentCode || '') === String(parent.code));
      if (!children.length) continue;
      const childRows = trial.filter(r =>
        children.some(c => String(c.code) === String(r.code)));
      const own = trial.find(r => String(r.code) === String(parent.code));
      parentAggregates.push({
        code: parent.code, account: parent.name, type: parent.type,
        ownBalance: own ? own.balance : 0,
        childrenBalance: sumBal(childRows),
        balance: fromPiasters(toPiasters(own ? own.balance : 0) +
          childRows.reduce((s2, r) => s2 + toPiasters(r.balance), 0)),
        children: childRows
      });
    }
    return { trial, periodTrial, groups, revenue, expenses, netProfit,
      cumulativeRevenue, cumulativeExpenses, cumulativeNetProfit,
      assets, liabilities, equity,
      equityWithProfit: money(equity + cumulativeNetProfit),
      parentAggregates, from, to,
      balanced: Math.abs(assets - (liabilities + equity + cumulativeNetProfit)) < 0.005 };
  }

  /* بناء قيد متوازن من عملية. يرجع {date, voucherNo, description, lines:[{code,account,debit,credit}]} */
  function fxBookAdjustments(state) {
    const adjustments = new Map();
    const books = new Map();
    const rates = (state && state.settings && state.settings.fxRates) || {};
    for (const acc of (state && state.accounts) || []) {
      if (isEgpAccount(acc)) continue;
      const qty = toPiasters(acc.openingBalance || 0);
      const rate = Number(rates[currencyCodeOf(acc)]) || 0;
      books.set(acc.id, { qty, egp: Math.round(qty * rate) });
    }
    const bookFor = (accountId) => {
      if (!books.has(accountId)) books.set(accountId, { qty: 0, egp: 0 });
      return books.get(accountId);
    };
    const outflowBook = (accountId, qty, actualEgp, apply) => {
      const book = bookFor(accountId);
      let value;
      if (book.qty > 0 && qty >= book.qty) value = book.egp;
      else if (book.qty > 0) value = Math.round(book.egp * qty / book.qty);
      else value = actualEgp;
      if (apply) { book.qty -= qty; book.egp -= value; }
      return value;
    };
    const events = [];
    for (const tx of (state && state.transactions) || [])
      events.push({ date: tx.date || '', sort: tx.voucherNo || '', id: tx.id || '', tx });
    for (const adv of (state && state.advances) || []) {
      if (advanceCashPosted(adv) && adv.accountId)
        events.push({ date: adv.date || '', sort: adv.voucherNo || '', id: adv.id || '',
          advance: adv, settlement: null });
      for (const st of advanceSettlementsRaw(adv))
        if (st.type === 'cash_return' && !st.legacySettlement)
          events.push({ date: st.date || adv.date || '', sort: adv.voucherNo || '',
            id: (adv.id || '') + ':' + (st.id || ''), advance: adv, settlement: st });
    }
    events.sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
      String(a.sort).localeCompare(String(b.sort)) ||
      String(a.id).localeCompare(String(b.id)));
    for (const ev of events) {
      if (ev.advance) {
        const accountId = ev.settlement
          ? (ev.settlement.accountId || ev.advance.accountId) : ev.advance.accountId;
        const acc = byId(state.accounts, accountId);
        if (!acc || isEgpAccount(acc)) continue;
        const amount = ev.settlement ? ev.settlement.amount : ev.advance.amount;
        const qty = toPiasters(amount);
        const book = bookFor(accountId);
        if (ev.settlement) { book.qty += qty; book.egp += qty; }
        else outflowBook(accountId, qty, qty, true);
        continue;
      }
      const tx = ev.tx;
      const apply = !tx.cancelled;
      const adj = { lineBook: new Map(), gain: 0, loss: 0 };
      (tx.lines || []).forEach((line, index) => {
        const acc = byId(state.accounts, line.accountId);
        if (!acc || isEgpAccount(acc)) return;
        const qty = toPiasters(line.amount);
        const actual = toPiasters(lineEgpAmount(state, line));
        const isIn = tx.kind === 'receipt' || tx.kind === 'owner_in' ||
          (tx.kind === 'transfer' && line.dir === 'in');
        if (isIn) {
          if (apply) {
            const book = bookFor(line.accountId);
            book.qty += qty; book.egp += actual;
          }
        } else {
          const value = outflowBook(line.accountId, qty, actual, apply);
          adj.lineBook.set(index, value);
          if (tx.kind !== 'transfer') {
            if (actual > value) adj.loss += actual - value;
            else if (value > actual) adj.gain += value - actual;
          }
        }
      });
      adjustments.set(tx.id, adj);
    }
    return adjustments;
  }
  function buildJournal(state, tx) {
    const lines = [];
    const add = (code, debit, credit) => {
      if (toPiasters(debit) === 0 && toPiasters(credit) === 0) return;
      lines.push({ code, account: chartNameOf(state, code), debit: money(debit), credit: money(credit) });
    };
    const isRetentionRelease = tx.sourceRef && tx.sourceRef.type === 'retentionRelease';
    const taxCodeOf = (al) => {
      if (['2050', '2051', '2052', '1140'].includes(String(al.taxAccountCode || '')))
        return String(al.taxAccountCode);
      if (al.taxType === 'schedule') return '2051';
      if (al.taxType === 'withholding') return '2052';
      if (al.taxType === 'prepaid') return '1140';
      return '2050';
    };
    const allocCode = (al, isReceipt) => {
      if (isTaxSettlementAllocation(tx, al)) return taxCodeOf(al);
      if (isRetentionRelease) return isReceipt ? '1130' : '2040';
      if (allocationIsDirect(state, tx, al)) {
        if (isReceipt) return '4040';
        return al.projectId ? '5010' : '5020';
      }
      return al.partyId ? partyCodeFor(state, al.partyId)
        : (al.projectId ? (isReceipt ? '4010' : '5010') : '5020');
    };
    const egp = (l) => lineEgpAmount(state, l);
    const hasForeign = (tx.lines || []).some(l => {
      const acc = byId(state.accounts, l.accountId);
      return acc && !isEgpAccount(acc);
    });
    const fx = hasForeign ? fxBookAdjustments(state).get(tx.id) : null;
    const cashOutEgp = (line, index) => fx && fx.lineBook.has(index)
      ? fromPiasters(fx.lineBook.get(index)) : egp(line);
    if (tx.kind === 'receipt') {
      for (const l of tx.lines || []) add(accountCodeFor(state, l.accountId), egp(l), 0);
      for (const al of tx.allocations || []) add(allocCode(al, true), 0, al.amount);
    } else if (tx.kind === 'payment') {
      for (const al of tx.allocations || []) add(allocCode(al, false), al.amount, 0);
      (tx.lines || []).forEach((l, i) =>
        add(accountCodeFor(state, l.accountId), 0, cashOutEgp(l, i)));
      if (fx && fx.loss > 0) add('5040', fromPiasters(fx.loss), 0);
      if (fx && fx.gain > 0) add('4030', 0, fromPiasters(fx.gain));
    } else if (tx.kind === 'transfer') {
      let inEgp = 0, outBook = 0;
      (tx.lines || []).forEach((l, i) => {
        if (l.dir === 'in') {
          add(accountCodeFor(state, l.accountId), egp(l), 0);
          inEgp += toPiasters(egp(l));
        } else {
          const value = cashOutEgp(l, i);
          add(accountCodeFor(state, l.accountId), 0, value);
          outBook += toPiasters(value);
        }
      });
      const srcLine = (tx.lines || []).find(l => l.dir !== 'in');
      const feeEgp = tx.fee ? lineEgpAmount(state,
        { accountId: srcLine && srcLine.accountId, amount: tx.fee, fxRate: srcLine && srcLine.fxRate }) : 0;
      if (tx.fee) add('5030', feeEgp, 0);
      const diff = inEgp + toPiasters(feeEgp) - outBook;
      if (diff > 0) add('4030', 0, fromPiasters(diff));
      else if (diff < 0) add('5040', fromPiasters(-diff), 0);
    } else if (tx.kind === 'owner_in') {
      for (const l of tx.lines || []) add(accountCodeFor(state, l.accountId), egp(l), 0);
      const total = (tx.lines || []).reduce((s2, l) => s2 + egp(l), 0);
      add('3010', 0, total);
    } else if (tx.kind === 'owner_out') {
      const total = (tx.lines || []).reduce((s2, l) => s2 + egp(l), 0);
      add('3020', total, 0);
      (tx.lines || []).forEach((l, i) =>
        add(accountCodeFor(state, l.accountId), 0, cashOutEgp(l, i)));
      if (fx && fx.loss > 0) add('5040', fromPiasters(fx.loss), 0);
      if (fx && fx.gain > 0) add('4030', 0, fromPiasters(fx.gain));
    }
    const merged = {};
    for (const l of lines) {
      merged[l.code] = merged[l.code] || { code: l.code, account: l.account, debit: 0, credit: 0 };
      merged[l.code].debit = money(merged[l.code].debit + l.debit);
      merged[l.code].credit = money(merged[l.code].credit + l.credit);
    }
    return {
      date: tx.date, voucherNo: tx.voucherNo,
      description: tx.description || '', lines: Object.values(merged)
    };
  }

  function journalBalanced(entry) {
    if (!entry || !Array.isArray(entry.lines) || !entry.lines.length) return false;
    const d = entry.lines.reduce((s, l) => s + toPiasters(l.debit), 0);
    const c = entry.lines.reduce((s, l) => s + toPiasters(l.credit), 0);
    return d === c;
  }

  function trialBalance(journal) {
    const map = {};
    for (const e of journal || []) {
      for (const l of e.lines || []) {
        map[l.code] = map[l.code] || { code: l.code, account: l.account, debit: 0, credit: 0 };
        map[l.code].debit += toPiasters(l.debit);
        map[l.code].credit += toPiasters(l.credit);
      }
    }
    return Object.values(map)
      .sort((a, b) => a.code.localeCompare(b.code))
      .map(r => ({
        code: r.code, account: r.account,
        debit: fromPiasters(r.debit), credit: fromPiasters(r.credit),
        balance: fromPiasters(r.debit - r.credit)
      }));
  }

  /* ---------- مراجع وفترة ومصدر ترحيل (v26) ---------- */
  const SOURCE_REF_TABLES = {
    check: 'checks', labor: 'labor', recurring: 'recurring',
    retentionRelease: 'retentionReleases', advance: 'advances',
    billing: 'billings', stockMove: 'stockMoves',
    goodsReceipt: 'goodsReceipts', purchaseOrder: 'purchaseOrders'
  };
  function sourceRefTarget(state, ref) {
    if (!ref || !SOURCE_REF_TABLES[ref.type] || !ref.id) return null;
    return byId(state && state[SOURCE_REF_TABLES[ref.type]], ref.id);
  }
  /* تحقق مرجع مصدر سند مرحّل: نوع معروف ومعرف نصي وسجل موجود.
   * استرداد احتجاز قديم بلا معرف مقبول للتوافق، وأي مصدر آخر
   * بلا معرف أو يتيم مرفوض حتى لا يتحرر الترحيل المكرر. */
  function validateSourceRef(state, tx, options) {
    options = options || {};
    const ref = tx && tx.sourceRef;
    if (ref === undefined || ref === null) return null;
    if (!ref || typeof ref !== 'object' || Array.isArray(ref))
      return 'مرجع مصدر السند مش صحيح';
    if (!SOURCE_REF_TABLES[ref.type])
      return 'نوع مصدر السند المرحّل مش معروف (' + String(ref.type || '') + ')';
    if (ref.periodKey !== undefined && ref.periodKey !== null &&
        !/^\d{4}-\d{2}$/.test(String(ref.periodKey)))
      return 'شهر مصدر السند المرحّل مش صحيح';
    if (!ref.id) {
      if (ref.type === 'retentionRelease' && options.allowLegacyRetention !== false)
        return null;
      return 'سند مرحّل من غير معرف مصدره — ما ينفعش يتحفظ حتى لا يتكرر الترحيل';
    }
    if (typeof ref.id !== 'string') return 'معرف مصدر السند المرحّل مش صحيح';
    if (state && !options.allowOrphanSourceRef && !sourceRefTarget(state, ref))
      return 'مصدر السند المرحّل مش موجود في البيانات — السند ده يتيم وما ينفعش يتعدل أو يتلغي لحد ما مصدره يرجع';
    return null;
  }
  /* فحص فترة لتعديل: التاريخ القديم والجديد معًا، فلا نقل حركة
   * من فترة مقفلة ولا إدخالها فيها بالتعديل. */
  function periodChangeError(state, oldDate, newDate, what) {
    const label = what || 'تعديل الحركة';
    if (oldDate && isDateClosed(state, oldDate))
      return periodCloseError(state, oldDate, label);
    if (newDate && isDateClosed(state, newDate))
      return periodCloseError(state, newDate, label);
    return null;
  }
  const txFinancialFingerprint = (tx) => JSON.stringify({
    kind: tx && tx.kind, date: tx && tx.date, fee: money(tx && tx.fee),
    lines: ((tx && tx.lines) || []).map(l => ({
      accountId: l.accountId || null, amount: money(l.amount),
      dir: l.dir || null, method: l.method || '', fxRate: Number(l.fxRate) || null
    })),
    allocations: ((tx && tx.allocations) || []).map(a => ({
      partyId: a.partyId || null, projectId: a.projectId || null,
      billingId: a.billingId || null, boqItemId: a.boqItemId || null,
      category: a.category || '', nature: a.nature || null,
      amount: money(a.amount), general: a.general === true
    })),
    sourceRef: (tx && tx.sourceRef) || null
  });
  /* سند مرحّل من مصدر (شيك/يومية/متكرر...): تعديل أرقامه ممنوع،
   * التعديل يكون من مصدره بعد إلغاء سند الترحيل. البيان والمسؤول
   * بس اللي يتعدلوا. */
  function postedTxEditError(state, existing, item) {
    if (!existing || !item) return null;
    const refErr = validateSourceRef(state, existing);
    if (existing.sourceRef && refErr) return refErr;
    const oldRef = existing.sourceRef || null;
    const newRef = item.sourceRef || null;
    if (JSON.stringify(oldRef) !== JSON.stringify(newRef))
      return 'مرجع مصدر السند ما بيتغيرش بالتعديل — إلغِ السند واعمله من مصدره الصح';
    if (oldRef && txFinancialFingerprint(existing) !== txFinancialFingerprint(item))
      return 'السند ده مرحّل من مصدره وحرّك الفلوس — ما ينفعش تغيّر مبلغه أو تاريخه أو حساباته أو توزيعاته. إلغِ سند الترحيل الأول وبعدين عدّل المصدر ورحّله تاني';
    return null;
  }
  /* إلغاء سند مرحّل مسموح وهو طريق فك الترحيل، بشرط مصدره موجود
   * ومعروف حتى ترجع حالة المصدر صح. اليتيم/بلا مصدر ممنوع. */
  function postedTxCancelError(state, tx) {
    if (!tx) return 'السند مش موجود';
    if (tx.cancelled) return 'السند ده ملغي أصلًا وقيده العكسي متسجل';
    if (!tx.sourceRef) return null;
    return validateSourceRef(state, tx);
  }
  const txCancelError = postedTxCancelError;
  function txEditError(state, existing, item) {
    if (!existing || !item) return null;
    const posted = postedTxEditError(state, existing, item);
    if (posted) return posted;
    if (txFinancialFingerprint(existing) !== txFinancialFingerprint(item))
      return periodChangeError(state, existing.date, item.date, 'تعديل السند');
    return null;
  }

  /* تحقق شامل من سند قبل الحفظ (يُستخدم في النسختين):
   * النوع والتاريخ والفترة، حسابات موجودة وشغالة وغير مؤرشفة،
   * جهات ومشاريع ومستخلصات موجودة وغير مؤرشفة ومتطابقة مع
   * المستخلص واتجاهه، عدم تجاوز صافي المستخلص (مع استثناء
   * تعديل نفس السند بنفس مبلغه القديم)، مرجع مصدر سليم بلا
   * ترحيل مكرر، وتساوي الطرفين. من غير state يبقى الفحص
   * الأساسي بس لتوافق الاستدعاءات القديمة. */
  function validateVoucher(tx, state, options) {
    options = options || {};
    if (!tx || typeof tx !== 'object') return 'بيانات السند مش صحيحة';
    if (!['receipt', 'payment', 'transfer', 'owner_in', 'owner_out'].includes(tx.kind))
      return 'نوع العملية مش معروف';
    if (!isDateStr(tx.date)) return 'اكتب تاريخ صحيح للسند';
    const existingTx = state
      ? byId(state.transactions, options.existingTxId || tx.id) : null;
    /* حدود مبلغ/نص (26.0.4): قيمة قديمة زي ما هي ما تمنعش تعديل
     * السند، وأي مبلغ أو وصف جديد فوق الحد يترفض بلغة بسيطة. */
    const limitErr = validateInputLimits(tx, { existing: existingTx });
    if (limitErr) return limitErr;
    if (state && existingTx) {
      const editErr = postedTxEditError(state, existingTx, tx);
      if (editErr) return editErr;
    }
    if (state && !options.allowClosedPeriod) {
      const sameFinancial = existingTx &&
        txFinancialFingerprint(existingTx) === txFinancialFingerprint(tx);
      if (!sameFinancial) {
        const perr = existingTx
          ? periodChangeError(state, existingTx.date, tx.date,
              'تعديل سند')
          : periodCloseError(state, tx.date, 'تسجيل سند');
        if (perr) return perr;
      }
    }
    const srcErr = validateSourceRef(state, tx, options);
    if (srcErr) return srcErr;
    if (state && tx.sourceRef && tx.sourceRef.id && !tx.cancelled) {
      const dup = activePostingTx(state, tx.sourceRef.type, tx.sourceRef.id,
        tx.sourceRef.periodKey == null ? null : tx.sourceRef.periodKey);
      if (dup && dup.id !== (existingTx && existingTx.id) && dup.id !== tx.id)
        return 'المصدر ده اترحّل خلاص بسند ' + (dup.voucherNo || '') +
          ' — الترحيل المكرر ممنوع، إلغِ السند الأول لو لازم ترحّله تاني';
    }
    const lines = Array.isArray(tx.lines) ? tx.lines : [];
    const seenAccounts = new Set();
    const existingAccountIds = new Set(((existingTx && existingTx.lines) || [])
      .map(l => l.accountId));
    for (const l of lines) {
      if (!l || !l.accountId) return 'في سطر دفع من غير حساب';
      const amt = Number(l.amount);
      if (!Number.isFinite(amt) || amt <= 0) return 'في سطر دفع بمبلغ غير صحيح (لازم أكبر من صفر)';
      if (state) {
        const acc = byId(state.accounts, l.accountId);
        if (!acc) return 'في سطر دفع بحساب مش موجود — اختار خزينة / بنك موجود';
        if (!options.allowArchivedRefs && !existingAccountIds.has(l.accountId)) {
          if (acc.active === false)
            return 'حساب «' + (acc.name || '') + '» موقوف — اختار حساب شغال';
          if (isArchived(acc))
            return 'حساب «' + (acc.name || '') + '» مؤرشف — استعده الأول أو اختار حساب تاني';
        }
      }
      if (tx.kind !== 'transfer') {
        if (seenAccounts.has(l.accountId))
          return 'الحساب نفسه مكرر في طرق الدفع — اجمع المبلغ في سطر واحد';
        seenAccounts.add(l.accountId);
      }
    }
    const fee = Number(tx.fee || 0);
    if (!Number.isFinite(fee) || fee < 0) return 'رسوم التحويل مش صحيحة';
    if (state) {
      for (const l of lines) {
        const acc = byId(state.accounts, l.accountId);
        if (acc && !isEgpAccount(acc) && !(Number(l.fxRate) > 0))
          return 'حساب «' + acc.name + '» بعملة ' + currencyLabel(currencyCodeOf(acc)) +
            ' — اكتب سعر التحويل اليدوي (كام جنيه للوحدة الواحدة) عشان السند يتحسب صح';
        if (l.fxRate !== undefined && l.fxRate !== null && l.fxRate !== '' &&
            !(Number(l.fxRate) > 0)) return 'سعر التحويل المكتوب في سطر دفع مش صحيح';
      }
    }
    if (tx.kind === 'transfer') {
      const inn = lines.filter(l => l.dir === 'in').reduce((s, l) => s + toPiasters(l.amount), 0);
      const out = lines.filter(l => l.dir !== 'in').reduce((s, l) => s + toPiasters(l.amount), 0);
      const existingTransferTotal = existingTx
        ? Math.max(
            (existingTx.lines || []).filter(l => l.dir === 'in')
              .reduce((s, l) => s + toPiasters(l.amount), 0),
            (existingTx.lines || []).filter(l => l.dir !== 'in')
              .reduce((s, l) => s + toPiasters(l.amount), 0)) : null;
      if (Math.max(inn, out) !== existingTransferTotal) {
        const transferLimitErr = validateMoneyValue(
          fromPiasters(Math.max(inn, out)), 'مبلغ التحويل');
        if (transferLimitErr) return transferLimitErr;
      }
      if (inn <= 0 || out <= 0) return 'التحويل محتاج حساب مصدر وحساب وجهة';
      const fromAcc = lines.filter(l => l.dir !== 'in').map(l => l.accountId);
      const toAcc = lines.filter(l => l.dir === 'in').map(l => l.accountId);
      if (fromAcc.some(a => toAcc.includes(a)))
        return 'حساب المصدر والوجهة في التحويل لازم يكونوا مختلفين';
      const fromCcy = state && fromAcc[0] ? currencyCodeOf(byId(state.accounts, fromAcc[0])) : 'EGP';
      const toCcy = state && toAcc[0] ? currencyCodeOf(byId(state.accounts, toAcc[0])) : 'EGP';
      if (fromCcy !== toCcy) {
        if (!(Number(tx.fxRate) > 0))
          return 'التحويل بين عملتين مختلفتين محتاج سعر تحويل يدوي — اكتب سعر الوحدة الواحدة من عملة المصدر بعملة الوجهة';
        const expected = (fromPiasters(out) - fee) * Number(tx.fxRate);
        if (Math.abs(expected - fromPiasters(inn)) > Math.max(0.02, fromPiasters(inn) * 0.001))
          return 'المبلغ اللي داخل مش قد (المبلغ اللي خارج ناقص الرسوم) × سعر التحويل — راجع السعر والمبالغ';
        return null;
      }
      if (inn + toPiasters(tx.fee || 0) !== out) return 'مبلغ التحويل مش متساوي بين المصدر والوجهة والرسوم';
      return null;
    }
    const linesTotal = state
      ? lines.reduce((s, l) => s + toPiasters(lineEgpAmount(state, l)), 0)
      : lines.reduce((s, l) => s + toPiasters(l.amount), 0);
    if (linesTotal <= 0) return 'اكتب مبلغ أكبر من صفر';
    const existingLinesTotal = existingTx
      ? (state
          ? (existingTx.lines || []).reduce(
              (s, l) => s + toPiasters(lineEgpAmount(state, l)), 0)
          : (existingTx.lines || []).reduce(
              (s, l) => s + toPiasters(l.amount), 0)) : null;
    if (linesTotal !== existingLinesTotal) {
      const totalLimitErr = validateMoneyValue(
        fromPiasters(linesTotal), 'إجمالي مبلغ السند');
      if (totalLimitErr) return totalLimitErr;
    }
    const allocs = Array.isArray(tx.allocations) ? tx.allocations : [];
    const allocTotal = allocs.reduce((s, a) => s + toPiasters(a && a.amount), 0);
    const existingAllocTotal = existingTx
      ? (existingTx.allocations || []).reduce(
          (s, a) => s + toPiasters(a && a.amount), 0) : null;
    if (allocTotal !== existingAllocTotal) {
      const allocLimitErr = validateMoneyValue(
        fromPiasters(allocTotal), 'إجمالي توزيع السند');
      if (allocLimitErr) return allocLimitErr;
    }
    if (tx.kind === 'receipt' || tx.kind === 'payment' || allocs.length) {
      if ((tx.kind === 'receipt' || tx.kind === 'payment') && allocTotal <= 0)
        return 'حدد الجهة أو المشروع';
      const seenAlloc = new Set();
      const existingPartyIds = new Set(((existingTx && existingTx.allocations) || [])
        .map(a => a.partyId).filter(Boolean));
      const existingProjectIds = new Set(((existingTx && existingTx.allocations) || [])
        .map(a => a.projectId).filter(Boolean));
      const existingBillingIds = new Set(((existingTx && existingTx.allocations) || [])
        .map(a => a.billingId).filter(Boolean));
      const billingAllocInTx = {};
      for (const a of allocs) {
        if (!a) return 'في توزيعة ناقصة في السند';
        const amt = Number(a.amount);
        if (!Number.isFinite(amt) || amt <= 0) return 'في توزيعة بمبلغ غير صحيح (لازم أكبر من صفر)';
        if (!a.partyId && !a.projectId && a.general !== true &&
            (tx.kind === 'receipt' || tx.kind === 'payment'))
          return 'في توزيعة من غير جهة ولا مشروع';
        if (tx.requirePartyProject === true && !isTaxSettlementAllocation(tx, a)) {
          const linkedGr = state && a.billingId ? byId(state.billings, a.billingId) : null;
          const goodsReceipt = !!(linkedGr && linkedGr.source === 'goods_receipt');
          if (!a.partyId)
            return 'اختار الجهة الأول — السند ما يتحفظش من غير جهة ومشروع عشان الفلوس ما تضيعش';
          if (!a.projectId && !goodsReceipt)
            return 'اختار المشروع الأول — السند ما يتحفظش من غير مشروع وجهة عشان تعرف الفلوس راحت فين';
        }
        if (a.billingId != null && a.billingId !== '' && typeof a.billingId !== 'string')
          return 'ربط التوزيعة بالمستخلص مش صحيح';
        if (a.nature !== undefined && a.nature !== null &&
            !['account', 'direct', 'tax'].includes(a.nature))
          return 'طبيعة التوزيعة مش صحيحة — اختار دفعة تحت الحساب أو مصروف/إيراد مباشر خلص أو سداد ضرائب مستحقة';
        if ((a.nature === 'direct' || isTaxSettlementAllocation(tx, a)) && a.billingId)
          return 'التوزيعة المباشرة / سداد الضرائب ما يتسددش على مستخلص / فاتورة — اختار دفعة تحت الحساب أو شيل ربط المستخلص';
        if (isTaxSettlementAllocation(tx, a) && tx.kind !== 'payment' && tx.kind !== 'receipt')
          return 'سداد الضرائب يكون بسند صرف، واستردادها بسند قبض';
        if (state) {
          if (a.partyId) {
            const party = byId(state.parties, a.partyId);
            if (!party) return 'في توزيعة بجهة مش موجودة — اختار جهة موجودة';
            if (!options.allowArchivedRefs && isArchived(party) &&
                !existingPartyIds.has(a.partyId))
              return 'جهة «' + (party.name || '') + '» مؤرشفة — استعدها الأول أو اختار جهة تانية';
            if (tx.kind === 'payment' && allocationIsDirect(state, tx, a) &&
                party.kind === 'supplier' &&
                /مواد|مشتريات/.test(String(a.category || tx.category || ''))) {
              const goodsOpen = (state.billings || []).some(b =>
                isGoodsReceiptBilling(b) && b.partyId === a.partyId &&
                b.status !== 'rejected' && billingRemaining(state, b) > 0.005);
              if (goodsOpen)
                return 'المورد ده عليه استلام مواد مخزن لسه مفتوح — الدفعة دي لازم تكون «دفعة تحت الحساب» وتتربط باستلام المواد، مش مصروف مباشر، عشان تكلفة المواد ما تتحسبش مرتين ومستحق المورد ما يفضلش مفتوح';
            }
          }
          if (a.projectId) {
            const project = byId(state.projects, a.projectId);
            if (!project) return 'في توزيعة بمشروع مش موجود — اختار مشروع موجود';
            if (!options.allowArchivedRefs && isArchived(project) &&
                !existingProjectIds.has(a.projectId))
              return 'مشروع «' + (project.name || '') + '» مؤرشف — استعده الأول أو اختار مشروع تاني';
          }
          if (a.budgetItemId) {
            const budget = byId(state.budgets, a.budgetItemId);
            if (!budget) return 'في توزيعة ببند خطة مش موجود';
            if (a.projectId && budget.projectId !== a.projectId)
              return 'بند الخطة المختار مش تبع مشروع التوزيعة';
          }
          if (a.boqItemId) {
            if (tx.kind !== 'payment')
              return 'ربط بند المقايسة للمصروف في سند الصرف بس';
            if (a.billingId || allocationNature(state, tx, a) !== 'direct')
              return 'بند المقايسة في سند الصرف للمصروف المباشر بس — سداد مستخلص أو دفعة تحت الحساب أو ضرائب تكلفتها من مصدرها، فشيل بند المقايسة من السطر ده أو خليه مصروفًا مباشرًا';
            const boqErr = boqItemRefError(state, a.projectId,
              a.boqItemId, 'بند مقايسة المصروف');
            if (boqErr) return boqErr;
          }
          if (a.billingId) {
            const linked = byId(state.billings, a.billingId);
            if (!linked) return 'في توزيعة مربوطة بمستخلص / فاتورة مش موجودة';
            if (!options.allowArchivedRefs && !existingBillingIds.has(a.billingId)) {
              if (linked.status === 'rejected')
                return 'المستخلص / الفاتورة المرتبطة مرفوضة — ما ينفعش تسدد عليها';
              if (isArchived(linked))
                return 'المستخلص / الفاتورة المرتبطة مؤرشفة — استعدها الأول';
            }
            if (tx.kind === 'receipt' && linked.kind !== 'client_cert')
              return 'سند القبض ما يتسددش على فاتورة مورد / مستخلص مقاول — اختار مستخلص عميل';
            if (tx.kind === 'payment' && linked.kind === 'client_cert')
              return 'سند الصرف ما يتسددش على مستخلص عميل — اختار فاتورة مورد أو مستخلص مقاول';
            if (a.partyId && linked.partyId && a.partyId !== linked.partyId) {
              const bp = byId(state.parties, linked.partyId);
              return 'المستخلص / الفاتورة دي تبع «' + ((bp && bp.name) || '') +
                '» — السداد لازم يكون لنفس المورد / نفس الجهة عشان كشفها يتصفّى صح';
            }
            if (!a.partyId && linked.partyId && tx.requirePartyProject === true)
              return 'اختار جهة المستخلص الأول';
            if (linked.source === 'goods_receipt') {
              if (a.projectId)
                return 'الدفعة دي مربوطة باستلام مواد للمخزن: ادفعها على المورد بس من غير مشروع، لأن تكلفة المشروع بتتسجل لما المواد تتصرف من المخزن على المشروع — كده التكلفة ما تتحسبش مرتين';
            } else if (linked.projectId) {
              if (a.projectId && a.projectId !== linked.projectId) {
                const bp = byId(state.projects, linked.projectId);
                return 'المستخلص / الفاتورة دي على مشروع «' + ((bp && bp.name) || '') +
                  '» — السداد لازم يكون على نفس المشروع عشان أرقامه تفضل مترابطة';
              }
              if (!a.projectId && tx.requirePartyProject === true)
                return 'اختار مشروع المستخلص الأول';
            }
            billingAllocInTx[a.billingId] =
              (billingAllocInTx[a.billingId] || 0) + toPiasters(a.amount);
          }
        }
        const key = String(a.partyId || '') + '|' + String(a.projectId || '') + '|' +
          String(a.category || '') + '|' + String(a.billingId || '') + '|' +
          String(a.boqItemId || '') + '|' +
          allocationNature(state, tx, a);
        if (seenAlloc.has(key))
          return 'نفس التوزيعة متكررة (نفس الجهة والمشروع والبند والمستخلص) — اجمعها في سطر واحد';
        seenAlloc.add(key);
      }
      if (state) {
        for (const billingId of Object.keys(billingAllocInTx)) {
          const linked = byId(state.billings, billingId);
          if (!linked) continue;
          const net = Math.max(0, toPiasters(billingNetOf(linked)));
          const paidElsewhere = billingBaselinePiasters(state, linked) +
            billingAllocationsPiasters(state, billingId,
              existingTx ? existingTx.id : tx.id) +
            billingDeductionPiasters(state, billingId) +
            billingSupplierReturnPiasters(state, billingId) +
            billingPoolPiasters(state, linked, existingTx ? existingTx.id : tx.id);
          const thisAlloc = billingAllocInTx[billingId];
          const existingAlloc = existingTx
            ? (existingTx.allocations || [])
                .filter(a => a.billingId === billingId)
                .reduce((x, a) => x + toPiasters(a.amount), 0) : 0;
          if (paidElsewhere + thisAlloc > net && thisAlloc > existingAlloc) {
            const remaining = Math.max(0, net - paidElsewhere);
            return 'مبلغ السداد أكبر من متبقي المستخلص / الفاتورة (' +
              fmt(fromPiasters(remaining)) + ' جنيه) — راجع الرقم أو شيل الربط بالمستخلص لو دي دفعة مقدمة';
          }
        }
      }
      if ((tx.kind === 'receipt' || tx.kind === 'payment') &&
          linesTotal !== allocTotal)
        return 'مجموع طرق الدفع مش قد مجموع التوزيع على الجهات';
    }
    return null;
  }


  /* ---------- التحقق من ملف نسخة احتياطية قبل الاستيراد (v8) ----------
   * دالة واحدة مشتركة بين نسخة Electron (db.js) ونسخة المتصفح
   * (browser-api.js) حتى لا تختلف النسختان. ترجع {ok:true, state} أو
   * {ok:false,event,errors} وأول خطأ هو الرسالة الأساسية للواجهة.
   * يقبل تنسيق v8 (version 2) وتنسيق v7 (version 1) وحالة خام (bare state)
   * لتوافق البيانات القديمة، ويرفض أي شيء آخر أو أي مرجع مكسور أو قيد
   * غير متوازن أو مبلغ خارج النطاق أو معرف مكرر أو رقم سند مكرر.
   * ملحوظة توافق: فحص السندات هنا أخف من validateVoucher (الحفظ الجديد)
   * عمدًا — يتحقق من التوازن والمراجع والأرقام، حتى لا تُرفض نسخ v7
   * الاحتياطية القديمة بسبب قواعد إدخال دخلت في v8. */
  const IMPORT_TABLES = ['accounts', 'parties', 'projects', 'transactions', 'checks',
    'billings', 'budgets', 'advances', 'guarantees', 'recurring', 'labor', 'cashCounts',
    'boqItems', 'changeOrders', 'retentionReleases',
    'attachments', 'auditLog', 'openingEntries', 'chartAccounts', 'manualEntries',
    'materials', 'stockMoves', 'purchaseRequests', 'quotations',
    'purchaseOrders', 'goodsReceipts'];
  const IMPORT_CORE_TABLES = ['accounts', 'parties', 'projects', 'transactions'];
  const IMPORT_MAX_AMOUNT = 1e12;
  const IMPORT_MAX_RECORDS = 200000;
  const IMPORT_MONEY_FIELDS = ['amount', 'gross', 'net', 'paid', 'planned', 'openingBalance',
    'contractValue', 'retention', 'taxWithheld', 'vat', 'cover', 'coverAmount',
    'commission', 'fee', 'unitPrice', 'penalty', 'materialsDeduction',
    'subContractValue', 'legacyPaidBaseline', 'paidBaseline', 'legacyPaid',
    'dailyWage', 'advances', 'total'];
  const IMPORT_DATE_FIELDS = ['date', 'dueDate', 'issueDate', 'expiryDate', 'startDate', 'endDate', 'settledDate',
    'neededDate', 'validUntil', 'expectedDate'];

  function importVoucherCheck(tx, state) {
    if (!tx || typeof tx !== 'object' || Array.isArray(tx)) return 'سجل عملية مش صحيح';
    if (!['receipt', 'payment', 'transfer', 'owner_in', 'owner_out'].includes(tx.kind))
      return 'نوع عملية غير معروف';
    if (!isDateStr(String(tx.date || '').slice(0, 10))) return 'تاريخ سند غير صحيح';
    const lines = Array.isArray(tx.lines) ? tx.lines : [];
    for (const l of lines) {
      if (!l || !l.accountId) return 'في سطر سند من غير حساب';
      const amt = Number(l.amount);
      if (!Number.isFinite(amt) || amt <= 0) return 'في سطر سند بمبلغ غير صحيح';
    }
    for (const l of lines) {
      if (l.fxRate !== undefined && l.fxRate !== null && !(Number(l.fxRate) > 0))
        return 'سعر تحويل عملة غير صحيح في سطر سند';
    }
    const lt = state
      ? lines.reduce((s, l) => s + toPiasters(lineEgpAmount(state, l)), 0)
      : lines.reduce((s, l) => s + toPiasters(l.amount), 0);
    if (tx.kind === 'transfer') {
      const inn = lines.filter(l => l.dir === 'in').reduce((s, l) => s + toPiasters(l.amount), 0);
      const out = lines.filter(l => l.dir !== 'in').reduce((s, l) => s + toPiasters(l.amount), 0);
      const fee = Number(tx.fee || 0);
      if (!Number.isFinite(fee) || fee < 0) return 'رسوم تحويل غير صحيحة';
      if (inn <= 0 || out <= 0) return 'تحويل ناقص الأطراف';
      const fromAcc = state ? byId(state.accounts, (lines.find(l => l.dir !== 'in') || {}).accountId) : null;
      const toAcc = state ? byId(state.accounts, (lines.find(l => l.dir === 'in') || {}).accountId) : null;
      if (fromAcc && toAcc && currencyCodeOf(fromAcc) !== currencyCodeOf(toAcc)) {
        if (!(Number(tx.fxRate) > 0)) return 'تحويل بين عملتين من غير سعر تحويل في النسخة';
        const expected = (fromPiasters(out) - fee) * Number(tx.fxRate);
        if (Math.abs(expected - fromPiasters(inn)) > Math.max(0.02, fromPiasters(inn) * 0.001))
          return 'تحويل بين عملتين مبالغه مش ماشية مع سعر التحويل في النسخة';
        return null;
      }
      if (inn + toPiasters(fee) !== out) return 'تحويل غير متساوي الطرفين';
      return null;
    }
    if (lt <= 0) return 'سند بمبلغ صفر أو في طرق دفع ناقصة';
    const allocs = Array.isArray(tx.allocations) ? tx.allocations : [];
    for (const a of allocs) {
      if (!a || typeof a !== 'object') return 'في توزيعة مش صحيحة في سند';
      const amt = Number(a.amount);
      if (!Number.isFinite(amt) || amt <= 0) return 'في توزيعة بمبلغ غير صحيح في سند';
    }
    if (tx.kind === 'receipt' || tx.kind === 'payment') {
      const at = allocs.reduce((s, a) => s + toPiasters(a.amount), 0);
      if (at <= 0) return 'سند قبض/صرف من غير توزيعات';
      if (at !== lt) return 'مجموع طرق الدفع لا يساوي مجموع التوزيعات في سند';
    }
    return null;
  }

  function validateImportBackup(parsed) {
    const errors = [];
    const warnings = [];
    const fail = (m) => errors.push(m);
    const bad = (event, err) => ({ ok: false, event: event, errors: [err || event] });
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return bad('الملف مش نسخة احتياطية صالحة للبرنامج');
    let state = null;
    if (parsed.app !== undefined) {
      if (parsed.app !== 'construction-erp')
        return bad('الملف ده مش نسخة احتياطية من برنامج إدارة شركات المقاولات', 'تطبيق الملف غير معروف (app)');
      if (parsed.version !== undefined && ![1, 2].includes(Number(parsed.version)))
        return bad('إصدار النسخة الاحتياطية (' + parsed.version + ') مش مدعوم في الإصدار الحالي من البرنامج', 'إصدار نسخة احتياطية غير مدعوم');
      state = parsed.state;
    } else {
      state = parsed; // حالة خام من نسخ قديمة جدًا — تُقبل للتوافق
    }
    if (!state || typeof state !== 'object' || Array.isArray(state))
      return bad('النسخة الاحتياطية ناقصة: مفيش بيانات جواها', 'حقل البيانات (state) مفقود أو غير صحيح');
    const schemaOf = Number(parsed.dataSchemaVersion ||
      (state.settings && state.settings.dataSchemaVersion) || 0);
    const plan = migrationPlan(schemaOf || SCHEMA_VERSION);
    if (!plan.ok) return bad(plan.error, 'مخطط بيانات أحدث من البرنامج');
    for (const t of IMPORT_CORE_TABLES)
      if (!Array.isArray(state[t])) fail('جدول «' + t + '» مفقود أو مش مصفوفة في النسخة');
    for (const t of IMPORT_TABLES)
      if (state[t] !== undefined && !Array.isArray(state[t])) fail('جدول «' + t + '» مش مصفوفة في النسخة');
    if (state.journal !== undefined && !Array.isArray(state.journal))
      fail('جدول القيود (journal) مش مصفوفة في النسخة');
    if (errors.length) return { ok: false, event: errors[0], errors: errors };
    // المعرفات: موجودة كنص وفريدة داخل كل جدول، وعدد السجلات ضمن الحد
    const ids = {};
    let totalRecords = 0;
    for (const t of IMPORT_TABLES) {
      ids[t] = new Set();
      const rows = state[t] || [];
      totalRecords += rows.length;
      if (rows.length > IMPORT_MAX_RECORDS) fail('جدول «' + t + '» أكبر من الحد المسموح في النسخة');
      if (t === 'attachments' && rows.length > 10000)
        fail('عدد المرفقات في النسخة أكبر من الحد المسموح');
      for (const item of rows) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) { fail('في سجل مش صحيح في جدول «' + t + '»'); continue; }
        if (!item.id || typeof item.id !== 'string') { fail('في سجل من غير معرف (id) في جدول «' + t + '»'); continue; }
        if (ids[t].has(item.id)) fail('معرف مكرر في جدول «' + t + '»');
        ids[t].add(item.id);
      }
    }
    if (totalRecords > 500000)
      fail('عدد سجلات النسخة كلها أكبر من الحد المسموح');
    // قيم رقمية وتواريخ ضمن نطاقات معقولة (settled الـboolean القديم مستثنى لأنه مش رقم)
    for (const t of IMPORT_TABLES) {
      for (const item of state[t] || []) {
        if (!item || typeof item !== 'object') continue;
        for (const f of IMPORT_MONEY_FIELDS) {
          if (item[f] === undefined || item[f] === null) continue;
          const n = Number(item[f]);
          if (!Number.isFinite(n) || Math.abs(n) > IMPORT_MAX_AMOUNT)
            fail('قيمة رقمية غير منطقية في حقل «' + f + '» بجدول «' + t + '»');
        }
        for (const f of IMPORT_DATE_FIELDS) {
          if (item[f] === undefined || item[f] === null || item[f] === '') continue;
          if (!isDateStr(String(item[f]).slice(0, 10)))
            fail('تاريخ غير صحيح في حقل «' + f + '» بجدول «' + t + '»');
        }
      }
    }
    // حقول المرحلة 1 (v11) اختيارية وإضافية: الأرشفة والترحيل.
    // غيابها في نسخ v10 والأقدم طبيعي ومقبول، ووجودها بشكل غلط مرفوض.
    for (const t of ARCHIVE_TABLES) {
      for (const item of state[t] || []) {
        if (!item || typeof item !== 'object') continue;
        if (item.archived !== undefined && typeof item.archived !== 'boolean')
          fail('علامة أرشفة غير صحيحة في جدول «' + t + '»');
      }
    }
    for (const t of ['checks', 'labor', 'recurring']) {
      for (const item of state[t] || []) {
        if (!item || typeof item !== 'object') continue;
        if (item.postedTxId !== undefined && item.postedTxId !== null &&
            typeof item.postedTxId !== 'string')
          fail('مرجع سند ترحيل غير صحيح في جدول «' + t + '»');
        if (item.postedPeriods !== undefined &&
            (!Array.isArray(item.postedPeriods) ||
             item.postedPeriods.some(x => typeof x !== 'string')))
          fail('شهور ترحيل غير صحيحة في جدول «' + t + '»');
      }
    }
    // أكواد الجهات (v10): لو موجودة لازم تكون نصًا فريدًا — الكود
    // المفقود في نسخ v9 والأقدم مقبول ويتولد تلقائيًا بعد الاستيراد
    const partyCodes = new Set();
    for (const party of state.parties || []) {
      if (!party || party.code === undefined || party.code === null || party.code === '') continue;
      if (typeof party.code !== 'string' || !party.code.trim())
        fail('كود جهة «' + (party.name || party.id) + '» مش صحيح في النسخة');
      else if (partyCodes.has(party.code.trim().toUpperCase()))
        fail('كود جهة مكرر («' + party.code + '») في النسخة');
      else partyCodes.add(party.code.trim().toUpperCase());
    }
    // المراجع: كل مفتاح أجنبي لازم يشير لسجل موجود فعليًا
    const ref = (setName, val, where) => {
      if (val === undefined || val === null || val === '') return;
      if (!ids[setName].has(val)) fail('مرجع مكسور: ' + where + ' يشير لسجل غير موجود في النسخة');
    };
    (state.projects || []).forEach(p => ref('parties', p.clientId, 'عميل المشروع «' + (p.name || p.id) + '»'));
    (state.budgets || []).forEach(b => ref('projects', b.projectId, 'مشروع الميزانية'));
    (state.billings || []).forEach(b => {
      ref('parties', b.partyId, 'جهة المستخلص/الفاتورة «' + (b.number || b.id) + '»');
      ref('projects', b.projectId, 'مشروع المستخلص/الفاتورة «' + (b.number || b.id) + '»');
      if (!['client_cert', 'contractor_cert', 'supplier_invoice'].includes(b.kind))
        fail('نوع مستخلص / فاتورة غير معروف في النسخة');
      if (b.status !== undefined && b.status !== null &&
          !['open', 'partial', 'paid', 'approved', 'rejected'].includes(b.status))
        fail('حالة مستخلص / فاتورة غير معروفة في النسخة');
      for (const f of ['gross', 'net', 'paid', 'legacyPaidBaseline',
          'paidBaseline', 'legacyPaid', 'retention']) {
        if (b[f] === undefined || b[f] === null) continue;
        if (!(Number(b[f]) >= 0))
          fail('قيمة سالبة في حقل «' + f + '» بمستخلص في النسخة');
      }
    });
    (state.checks || []).forEach(c => {
      ref('parties', c.partyId, 'جهة الشيك «' + (c.checkNo || c.id) + '»');
      ref('projects', c.projectId, 'مشروع الشيك «' + (c.checkNo || c.id) + '»');
      ref('accounts', c.accountId, 'حساب الشيك «' + (c.checkNo || c.id) + '»');
      ref('billings', c.billingId, 'مستخلص الشيك «' + (c.checkNo || c.id) + '»');
      if (!['in', 'out'].includes(c.direction))
        fail('اتجاه شيك غير معروف في النسخة');
      if (!(Number(c.amount) > 0)) fail('مبلغ شيك مش صحيح في النسخة');
      if (c.status !== undefined && c.status !== null &&
          !CHECK_STATUS.includes(c.status))
        fail('حالة شيك غير معروفة في النسخة');
      if (c.billingId && ids.billings.has(c.billingId)) {
        const billing = byId(state.billings, c.billingId);
        if (c.direction === 'in' && billing.kind !== 'client_cert')
          fail('شيك وارد مربوط بفاتورة مورد / مستخلص مقاول في النسخة');
        if (c.direction === 'out' && billing.kind === 'client_cert')
          fail('شيك صادر مربوط بمستخلص عميل في النسخة');
        if (c.partyId && billing.partyId && c.partyId !== billing.partyId)
          fail('جهة شيك لا تطابق جهة مستخلصه في النسخة');
        if (c.projectId && billing.projectId && c.projectId !== billing.projectId)
          fail('مشروع شيك لا يطابق مشروع مستخلصه في النسخة');
      }
    });
    (state.advances || []).forEach(a => {
      if (!a.partyId) fail('سلفة من غير جهة في النسخة');
      ref('parties', a.partyId, 'جهة السلفة');
      ref('projects', a.projectId, 'مشروع السلفة');
      ref('accounts', a.accountId, 'حساب السلفة');
      if (!(Number(a.amount) > 0)) fail('مبلغ سلفة مش صحيح في النسخة');
      if (a.date && !isDateStr(String(a.date).slice(0, 10)))
        fail('تاريخ سلفة مش صحيح في النسخة');
      if (!a.date && a.cashPosted === true)
        fail('سلفة نقدية جديدة من غير تاريخ في النسخة');
      for (const f of ['cashPosted', 'legacyAdvance']) {
        if (a[f] !== undefined && typeof a[f] !== 'boolean')
          fail('علامة «' + f + '» في سلفة مش صحيحة في النسخة');
      }
      if (a.cashPosted === true && a.legacyAdvance === true)
        fail('سلفة معلّمة جديدة وقديمة معًا في النسخة');
      if (a.cashPosted === true && !a.accountId)
        fail('سلفة نقدية من غير حساب في النسخة');
      if (typeof a.settled === 'number') {
        const amt = Number(a.amount) || 0;
        if (a.settled < 0 || a.settled > amt) fail('مبلغ تسوية سلفة خارج نطاق مبلغ السلفة نفسها');
      }
      if (a.settlements !== undefined && !Array.isArray(a.settlements))
        fail('تسويات سلفة مش مصفوفة في النسخة');
      const settlementIds = new Set();
      let settlementTotal = 0;
      for (const st of a.settlements || []) {
        if (!st || typeof st !== 'object' || Array.isArray(st)) {
          fail('تسوية سلفة مش صحيحة في النسخة'); continue;
        }
        if (!st.id || typeof st.id !== 'string' || settlementIds.has(st.id))
          fail('معرف تسوية سلفة مفقود أو مكرر في النسخة');
        settlementIds.add(st.id);
        if (!ADVANCE_SETTLEMENT_TYPES.includes(st.type))
          fail('نوع تسوية سلفة غير معروف في النسخة');
        if (st.date && !isDateStr(String(st.date).slice(0, 10)))
          fail('تاريخ تسوية سلفة مش صحيح في النسخة');
        if (!st.date && !st.legacySettlement)
          fail('تسوية سلفة جديدة من غير تاريخ في النسخة');
        if (!(Number(st.amount) > 0))
          fail('مبلغ تسوية سلفة مش صحيح في النسخة');
        settlementTotal += toPiasters(st.amount);
        ref('accounts', st.accountId, 'حساب تسوية سلفة');
        ref('projects', st.projectId, 'مشروع تسوية سلفة');
        ref('budgets', st.budgetItemId, 'بند خطة تسوية سلفة');
        ref('billings', st.billingId, 'مستخلص تسوية خصم سلفة');
        if (st.type === 'cash_return' && !st.legacySettlement &&
            !(st.accountId || a.accountId))
          fail('تسوية رد نقدي من غير حساب في النسخة');
        if (st.billingId && st.type !== 'deduction')
          fail('تسوية سلفة مربوطة بمستخلص وهي مش خصم في النسخة');
      }
      if (settlementTotal > toPiasters(a.amount))
        fail('مجموع تسويات سلفة أكبر من مبلغها في النسخة');
    });
    (state.guarantees || []).forEach(g => ref('projects', g.projectId, 'مشروع خطاب الضمان'));
    (state.labor || []).forEach(l => { ref('projects', l.projectId, 'مشروع اليومية');
      if (l.workerId) ref('parties', l.workerId, 'عامل اليومية'); });
    (state.recurring || []).forEach(r => ref('projects', r.projectId, 'مشروع المصروف المتكرر'));
    // جداول وحقول المرحلة 2 (v12) اختيارية وإضافية: غيابها في نسخ
    // v11 والأقدم مقبول، ووجودها بمراجع مكسورة أو أرقام غلط مرفوض
    (state.boqItems || []).forEach(b => {
      ref('projects', b.projectId, 'مشروع بند المقايسة «' + (b.description || b.id) + '»');
      if (!(Number(b.quantity) > 0)) fail('كمية بند مقايسة مش صحيحة في النسخة');
      if (!(Number(b.unitPrice) >= 0)) fail('سعر وحدة بند مقايسة مش صحيح في النسخة');
    });
    (state.changeOrders || []).forEach(co => {
      ref('projects', co.projectId, 'مشروع أمر التغيير');
      if (co.status !== undefined && !['draft', 'approved', 'rejected'].includes(co.status))
        fail('حالة أمر تغيير غير معروفة في النسخة');
      if (!Array.isArray(co.lines)) { fail('أمر تغيير من غير أسطر في النسخة'); return; }
      co.lines.forEach(l => {
        if (!l || typeof l !== 'object') { fail('سطر أمر تغيير مش صحيح في النسخة'); return; }
        if (l.boqItemId) ref('boqItems', l.boqItemId, 'بند مقايسة في أمر تغيير');
        if (!Number.isFinite(Number(l.deltaQty)) || Number(l.deltaQty) === 0)
          fail('كمية سطر أمر تغيير مش صحيحة في النسخة');
        if (!(Number(l.unitPrice) >= 0)) fail('سعر سطر أمر تغيير مش صحيح في النسخة');
      });
    });
    (state.retentionReleases || []).forEach(r => {
      ref('parties', r.partyId, 'جهة استرداد الاحتجاز');
      ref('projects', r.projectId, 'مشروع استرداد الاحتجاز');
      ref('billings', r.billingId, 'مستخلص استرداد الاحتجاز');
      ref('accounts', r.accountId, 'حساب استرداد الاحتجاز');
      if (r.direction !== undefined && !['client', 'contractor'].includes(r.direction))
        fail('اتجاه استرداد احتجاز غير معروف في النسخة');
      if (!(Number(r.amount) > 0)) fail('مبلغ استرداد احتجاز مش صحيح في النسخة');
    });
    (state.billings || []).forEach(b => {
      for (const f of ['retentionPct', 'progressPct']) {
        if (b[f] === undefined || b[f] === null) continue;
        const n = Number(b[f]);
        if (!Number.isFinite(n) || n < 0 || n > 100)
          fail('نسبة «' + f + '» خارج نطاق صفر ل100 في مستخلص بالنسخة');
      }
      if (b.certLines === undefined) return;
      if (!Array.isArray(b.certLines)) { fail('أسطر مستخلص مش مصفوفة في النسخة'); return; }
      b.certLines.forEach(l => {
        if (!l || typeof l !== 'object') { fail('سطر مستخلص مش صحيح في النسخة'); return; }
        // بند من أمر تغيير معتمد معرفه co:... مش في جدول المقايسة
        if (l.boqItemId && !String(l.boqItemId).startsWith('co:'))
          ref('boqItems', l.boqItemId, 'بند مقايسة في مستخلص «' + (b.number || b.id) + '»');
        if (!(Number(l.currentQty) > 0)) fail('كمية تنفيذ في سطر مستخلص مش صحيحة في النسخة');
        if (!(Number(l.unitPrice) >= 0)) fail('سعر وحدة في سطر مستخلص مش صحيح في النسخة');
      });
    });
    (state.projects || []).forEach(pr => {
      if (pr.retentionPct === undefined || pr.retentionPct === null) return;
      const n = Number(pr.retentionPct);
      if (!Number.isFinite(n) || n < 0 || n > 100)
        fail('نسبة احتجاز مشروع خارج نطاق صفر ل100 في النسخة');
    });
    const voucherNos = new Set();
    (state.transactions || []).forEach(tx => {
      if (!tx || typeof tx !== 'object') return;
      if (tx.voucherNo && !tx.cancelled) {
        const key = tx.kind + '|' + tx.voucherNo;
        if (voucherNos.has(key)) fail('رقم سند مكرر («' + tx.voucherNo + '») من نفس النوع في النسخة');
        voucherNos.add(key);
      }
      const verr = importVoucherCheck(tx, state);
      if (verr) fail('سند «' + (tx.voucherNo || tx.id || 'بدون رقم') + '» غير صالح: ' + verr);
      const srcErr = validateSourceRef(state, tx);
      if (srcErr) fail('سند «' + (tx.voucherNo || tx.id || 'بدون رقم') + '»: ' + srcErr);
      (tx.lines || []).forEach(l => ref('accounts', l && l.accountId, 'حساب سطر سند «' + (tx.voucherNo || '') + '»'));
      (tx.allocations || []).forEach(al => {
        if (!al) return;
        ref('parties', al.partyId, 'جهة توزيعة سند «' + (tx.voucherNo || '') + '»');
        ref('projects', al.projectId, 'مشروع توزيعة سند «' + (tx.voucherNo || '') + '»');
        ref('billings', al.billingId, 'مستخلص/فاتورة توزيعة سند «' + (tx.voucherNo || '') + '»');
      });
    });
    // جداول المرحلة 3 (v13) اختيارية وإضافية: غيابها في نسخ v12 مقبول
    /* مرفقات: معرف واسم تخزين آمنان من عبور المسارات، والمرفق
     * اليتيم (سجله مش موجود) يتنظف مع تحذير بدل رفض النسخة
     * كلها، أما النوع المجهول أو الاسم الخطر فيرفض بأمان. */
    const attachmentTable = { project:'projects', billing:'billings',
      transaction:'transactions', party:'parties', check:'checks',
      advance:'advances', guarantee:'guarantees',
      goodsReceipt:'goodsReceipts', purchaseOrder:'purchaseOrders' };
    const keptAttachments = [];
    for (const a of state.attachments || []) {
      if (!ATTACHMENT_ENTITY_TYPES.includes(a.entityType)) {
        fail('مرفق مربوط بنوع سجل غير معروف في النسخة');
        continue;
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(String(a.id || ''))) {
        fail('معرف مرفق غير آمن في النسخة');
        continue;
      }
      if (String(a.name || '').length > 255)
        fail('اسم مرفق أطول من الحد المسموح في النسخة');
      if (a.storedName !== undefined && a.storedName !== null && a.storedName !== '') {
        const stored = String(a.storedName);
        const ext = ATTACHMENT_MIMES[String(a.mime || '').toLowerCase()];
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}\.(png|jpg|webp|gif|pdf)$/.test(stored) ||
            stored.includes('..') || (ext && !stored.endsWith('.' + ext)))
          fail('اسم تخزين مرفق غير آمن أو لا يطابق نوعه في النسخة');
      }
      const targetTable = attachmentTable[a.entityType];
      if (!a.entityId || !ids[targetTable].has(a.entityId)) {
        warnings.push('اتشال مرفق يتيم «' + (a.name || a.id) +
          '» لأن سجله مش موجود في النسخة');
        continue;
      }
      /* مرفق بياناته بس (missing وبلا ملف) يفضل محفوظًا للسجل حتى
       * لو نوعه الأصلي غير مدعوم — التطهير قبل الاستيراد شال ملفه. */
      const aerr = a.missing && !a.dataBase64 ? null
        : validateAttachmentMeta(a, ATTACHMENT_MAX_BYTES);
      if (aerr) fail('مرفق «' + (a.name || a.id) + '» غير صالح: ' + aerr);
      if (a.dataBase64 !== undefined && a.dataBase64 !== null) {
        if (typeof a.dataBase64 !== 'string' ||
            a.dataBase64.length > ATTACHMENT_MAX_B64 ||
            !/^[A-Za-z0-9+/=\s]*$/.test(a.dataBase64))
          fail('بيانات مرفق «' + (a.name || a.id) + '» مش صحيحة أو أكبر من الحد المسموح في النسخة');
      }
      keptAttachments.push(a);
    }
    if (Array.isArray(state.attachments)) state.attachments = keptAttachments;
    (state.auditLog || []).forEach(a => {
      if (!a || typeof a.at !== 'string' || !a.at ||
          typeof a.action !== 'string' || !a.action)
        fail('في سجل تدقيق ناقص (وقت/نوع) في النسخة');
    });
    (state.chartAccounts || []).forEach(a => {
      const cerr = validateChartAccount(state, a, a);
      if (cerr) fail('حساب دليل غير صالح في النسخة: ' + cerr);
    });
    (state.openingEntries || []).forEach(e => {
      const oerr = validateOpeningEntry(e, state, { allowDisabled: true });
      if (oerr) fail('قيد افتتاحي غير صالح في النسخة: ' + oerr);
    });
    (state.manualEntries || []).forEach(e => {
      const merr = validateManualEntry(e, state, { allowDisabled: true });
      if (merr) fail('قيد يدوي غير صالح في النسخة: ' + merr);
    });
    if (state.settings && state.settings.closedThrough &&
        !isDateStr(String(state.settings.closedThrough).slice(0, 10)))
      fail('تاريخ إقفال الفترة في إعدادات النسخة مش صحيح');
    (state.accounts || []).forEach(a => {
      if (a.currency !== undefined && a.currency !== null && typeof a.currency !== 'string')
        fail('عملة حساب «' + (a.name || a.id) + '» مش صحيحة في النسخة');
    });
    // جداول المرحلة 4 (v14) اختيارية وإضافية: غيابها في نسخ v13 مقبول
    const matCodes = new Set();
    (state.materials || []).forEach(m => {
      if (!String(m.name || '').trim()) fail('صنف مواد من غير اسم في النسخة');
      if (m.code) {
        if (matCodes.has(String(m.code).toUpperCase()))
          fail('كود صنف مكرر («' + m.code + '») في النسخة');
        matCodes.add(String(m.code).toUpperCase());
      }
      if (m.minQty !== undefined && m.minQty !== null && !(Number(m.minQty) >= 0))
        fail('حد تنبيه صنف مش صحيح في النسخة');
    });
    (state.stockMoves || []).forEach(mv => {
      ref('materials', mv.materialId, 'صنف حركة مخزن');
      if (mv.projectId) ref('projects', mv.projectId, 'مشروع حركة مخزن');
      if (mv.locationId && mv.locationId !== 'main')
        ref('projects', mv.locationId, 'مخزن موقع حركة مخزن');
      if (mv.toLocationId && mv.toLocationId !== 'main')
        ref('projects', mv.toLocationId, 'مخزن وجهة حركة مخزن');
      if (mv.supplierId) ref('parties', mv.supplierId, 'مورد وارد مخزن');
      if (mv.billingId) ref('billings', mv.billingId, 'مستحق وارد مخزن');
      if (mv.receiptId) ref('goodsReceipts', mv.receiptId, 'إذن استلام حركة مخزن');
      if (!['in', 'issue', 'return', 'transfer', 'supplier_return'].includes(mv.kind))
        fail('نوع حركة مخزن غير معروف في النسخة');
      if (mv.kind === 'transfer' && !mv.toLocationId)
        fail('حركة تحويل مخزن في النسخة من غير مخزن وجهة');
      if (mv.kind === 'supplier_return' && !mv.supplierId)
        fail('مرتجع مواد للمورد في النسخة من غير مورد');
      if (!(Number(mv.qty) > 0)) fail('كمية حركة مخزن مش صحيحة في النسخة');
      if (!(Number(mv.amount) >= 0)) fail('قيمة حركة مخزن مش صحيحة في النسخة');
    });
    (state.guarantees || []).forEach(g => {
      if (guaranteeCoverOf(g) < 0 || money(g.commission || 0) < 0)
        fail('غطاء أو عمولة خطاب ضمان في النسخة برقم سالب');
      if (g.guaranteeCashPosted === true && !g.accountId)
        fail('خطاب ضمان مرحل نقديًا في النسخة من غير حساب بنك / خزينة');
      if (g.accountId) ref('accounts', g.accountId, 'حساب خطاب ضمان');
    });
    (state.recurring || []).forEach(rec => {
      if (rec.startPeriod && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(rec.startPeriod)))
        fail('شهر بداية مصروف متكرر في النسخة مش صحيح');
    });
    const docLinesCheck = (doc, label) => {
      if (!Array.isArray(doc.lines) || !doc.lines.length) {
        fail(label + ' من غير بنود في النسخة'); return;
      }
      doc.lines.forEach(l => {
        if (!l || typeof l !== 'object') { fail('بند ' + label + ' مش صحيح في النسخة'); return; }
        if (l.materialId) ref('materials', l.materialId, 'صنف بند ' + label);
        if (l.boqItemId && !String(l.boqItemId).startsWith('co:'))
          ref('boqItems', l.boqItemId, 'بند مقايسة بند ' + label);
        if (!(Number(l.qty) > 0)) fail('كمية بند ' + label + ' مش صحيحة في النسخة');
        if (l.unitPrice !== undefined && l.unitPrice !== null && !(Number(l.unitPrice) >= 0))
          fail('سعر بند ' + label + ' مش صحيح في النسخة');
      });
    };
    (state.purchaseRequests || []).forEach(r => {
      if (r.projectId) ref('projects', r.projectId, 'مشروع طلب شراء');
      if (r.status !== undefined && !['draft', 'approved', 'rejected'].includes(r.status))
        fail('حالة طلب شراء غير معروفة في النسخة');
      docLinesCheck(r, 'طلب شراء');
    });
    (state.quotations || []).forEach(q => {
      ref('purchaseRequests', q.requestId, 'طلب شراء عرض السعر');
      ref('parties', q.supplierId, 'مورد عرض السعر');
      if (q.status !== undefined && !['received', 'selected', 'rejected'].includes(q.status))
        fail('حالة عرض سعر غير معروفة في النسخة');
      docLinesCheck(q, 'عرض سعر');
    });
    (state.purchaseOrders || []).forEach(o => {
      if (o.requestId) ref('purchaseRequests', o.requestId, 'طلب شراء أمر التوريد');
      if (o.quotationId) ref('quotations', o.quotationId, 'عرض سعر أمر التوريد');
      ref('parties', o.supplierId, 'مورد أمر التوريد');
      if (o.projectId) ref('projects', o.projectId, 'مشروع أمر التوريد');
      if (o.status !== undefined && !['open', 'cancelled'].includes(o.status))
        fail('حالة أمر توريد غير معروفة في النسخة');
      docLinesCheck(o, 'أمر توريد');
    });
    (state.goodsReceipts || []).forEach(g => {
      if (g.orderId) ref('purchaseOrders', g.orderId, 'أمر توريد إذن الاستلام');
      ref('parties', g.supplierId, 'مورد إذن الاستلام');
      if (g.projectId) ref('projects', g.projectId, 'مشروع إذن الاستلام');
      if (g.locationId && g.locationId !== 'main')
        ref('projects', g.locationId, 'مخزن موقع إذن الاستلام');
      if (g.billingId) ref('billings', g.billingId, 'مستحق إذن الاستلام');
      docLinesCheck(g, 'إذن استلام');
    });
    (state.journal || []).forEach(e => {
      if (!e || typeof e !== 'object' || !Array.isArray(e.lines))
        fail('في قيد محاسبي من غير أسطر في النسخة');
      else if (!journalBalanced(e))
        fail('في قيد محاسبي غير متوازن بتاريخ «' + (e.date || '') + '» رقم «' + (e.voucherNo || '') + '»');
    });
    if (errors.length) return { ok: false, event: errors[0], errors: errors, warnings };
    /* إعدادات حساسة لا تستورد من نسخة: مستخدمون وكلمات سر لا
     * تنتقل بين الأجهزة، وباقي الإعدادات كما هي. */
    if (state.settings && typeof state.settings === 'object') {
      let stripped = false;
      for (const k of ['users', 'appUsers', 'openPasswordHash',
          'wipePasswordHash', 'password', 'currentUser']) {
        if (state.settings[k] !== undefined) {
          delete state.settings[k];
          stripped = true;
        }
      }
      if (stripped)
        warnings.push('اتشالت بيانات مستخدمين / كلمات سر من النسخة المستوردة لأمانك');
    }
    /* تطبيع v26 بعد نجاح الفحص: baseline وربط شيكات وسلف قديمة
     * بلا حركة خزينة رجعية، وsettled متزامن مع التسويات. إصلاح
     * المدفوع المخزن بلا سندات قبل التطبيع، وتحذيره يوصل للمستخدم
     * مع نتيجة الاستيراد بدل ما الرقم يضيع أو يتصلح في صمت. */
    for (const w of repairBillingPaidBaselines(state)) warnings.push(w);
    normalizeStateV26(state);
    return { ok: true, state: state, warnings };
  }


  /* ============================================================
   * المرحلة 1 (v11): أرشفة بدل الحذف + بحث داخل الحركات +
   * تنبيهات استحقاق + ترحيل فعلي (شيكات/يومية عمال/متكررات)
   * كل ده بلغة بسيطة في الواجهة العادية، وأي قيد محاسبي ناتج
   * يظهر في «وضع المحاسب» فقط زي باقي القيود التلقائية.
   * الحقول الجديدة اختيارية وإضافية (archived/postedTxId/
   * postedPeriods/sourceRef) فبيانات v10 تفتح وتستورد بلا فقد،
   * وصيغة النسخة الاحتياطية فضلت version 2.
   * ============================================================ */

  /* ---------- 1) الأرشفة بدل الحذف ---------- */
  const ARCHIVE_TABLES = ['parties', 'projects', 'billings', 'materials'];
  const isArchived = (item) => !!(item && item.archived === true);
  const visibleItems = (list, showArchived) =>
    (list || []).filter(x => showArchived || !isArchived(x));
  function setArchived(item, archived, dateStr) {
    if (!item || typeof item !== 'object') return item;
    if (archived) { item.archived = true; item.archivedAt = dateStr || todayStr(); }
    else { delete item.archived; delete item.archivedAt; }
    return item;
  }

  /* هل للسجل حركات/ارتباطات تمنع حذفه فعليًا؟ الحذف الفعلي مسموح
   * بس لمن لا حركات له، وغير كده الأرشفة هي الطريق. */
  function movementRefs(state, table, id) {
    const reasons = [];
    const txs = state.transactions || [];
    const allocHit = (key) => txs.some(t => (t.allocations || []).some(a => a && a[key] === id));
    if (table === 'parties') {
      const p = byId(state.parties, id);
      if (allocHit('partyId')) reasons.push('له سندات قبض/صرف');
      if ((state.billings || []).some(b => b.partyId === id)) reasons.push('له مستخلصات/فواتير');
      if ((state.checks || []).some(c => c.partyId === id)) reasons.push('له شيكات');
      if ((state.advances || []).some(a => a.partyId === id)) reasons.push('له سلف/عهد');
      if ((state.projects || []).some(pr => pr.clientId === id)) reasons.push('عميل لمشروع موجود');
      if ((state.retentionReleases || []).some(r => r.partyId === id)) reasons.push('له استردادات احتجاز');
      if ((state.quotations || []).some(q => q.supplierId === id)) reasons.push('له عروض أسعار');
      if ((state.purchaseOrders || []).some(o => o.supplierId === id)) reasons.push('له أوامر توريد');
      if ((state.goodsReceipts || []).some(g => g.supplierId === id)) reasons.push('له استلامات مواد');
      if ((state.stockMoves || []).some(m => m.supplierId === id)) reasons.push('له وارد مخزن');
      if (p && toPiasters(p.openingBalance || 0) !== 0) reasons.push('له رصيد أول مدة');
    } else if (table === 'projects') {
      if (allocHit('projectId')) reasons.push('له سندات قبض/صرف');
      if ((state.billings || []).some(b => b.projectId === id)) reasons.push('له مستخلصات/فواتير');
      if ((state.checks || []).some(c => c.projectId === id)) reasons.push('له شيكات');
      if ((state.advances || []).some(a => a.projectId === id)) reasons.push('له سلف/عهد');
      if ((state.budgets || []).some(b => b.projectId === id)) reasons.push('له خطة تكلفة');
      if ((state.guarantees || []).some(g => g.projectId === id)) reasons.push('له خطابات ضمان');
      if ((state.labor || []).some(l => l.projectId === id)) reasons.push('له يوميات عمال');
      if ((state.recurring || []).some(r => r.projectId === id)) reasons.push('له مصروفات متكررة');
      if ((state.boqItems || []).some(b => b.projectId === id)) reasons.push('له مقايسة بنود');
      if ((state.changeOrders || []).some(c => c.projectId === id)) reasons.push('له أوامر تغيير');
      if ((state.retentionReleases || []).some(r => r.projectId === id)) reasons.push('له استردادات احتجاز');
      if ((state.stockMoves || []).some(m => m.projectId === id || m.locationId === id)) reasons.push('له حركات مخزن موقع');
      if ((state.purchaseRequests || []).some(r => r.projectId === id)) reasons.push('له طلبات شراء');
      if ((state.purchaseOrders || []).some(o => o.projectId === id)) reasons.push('له أوامر توريد');
      if ((state.goodsReceipts || []).some(g => g.projectId === id || g.locationId === id)) reasons.push('له استلامات مواد');
    } else if (table === 'materials') {
      if ((state.stockMoves || []).some(m => m.materialId === id)) reasons.push('له حركات مخزن');
      if ((state.purchaseRequests || []).some(r => (r.lines || []).some(l => l.materialId === id))) reasons.push('موجود في طلبات شراء');
      if ((state.purchaseOrders || []).some(o => (o.lines || []).some(l => l.materialId === id))) reasons.push('موجود في أوامر توريد');
    } else if (table === 'billings') {
      const b = byId(state.billings, id);
      if (allocHit('billingId')) reasons.push('مرتبط بسندات قبض/صرف');
      if ((state.checks || []).some(c => c.billingId === id)) reasons.push('مرتبط بشيكات');
      if ((state.advances || []).some(a => advanceSettlementsRaw(a)
          .some(st => st.billingId === id))) reasons.push('مرتبط بتسوية خصم عهدة');
      if (b && billingPaid(state, b) > 0) reasons.push('مسجل عليه مدفوع سابق');
      if ((state.retentionReleases || []).some(r => r.billingId === id)) reasons.push('مرتبط باسترداد احتجاز');
      if (b && b.source === 'goods_receipt') reasons.push('مستحق استلام مواد مربوط بالمخزن');
      if ((state.goodsReceipts || []).some(g => g.billingId === id)) reasons.push('مرتبط بإذن استلام مواد');
    }
    return { has: reasons.length > 0, reasons };
  }
  const canHardDelete = (state, table, id) =>
    ARCHIVE_TABLES.includes(table) && !movementRefs(state, table, id).has;

  /* حقول محمية: نماذج التعديل ما تمسحهاش ولا تغيّرها — الأرشفة
   * والترحيل ليهم أكشنز مخصوصة، والتعديل العادي يحافظ عليها. */
  const PROTECTED_FIELDS = ['archived', 'archivedAt', 'postedTxId', 'postedAt',
    'postedPeriods', 'statusHistory', 'code', 'legacyPaidBaseline',
    'approvalStatus', 'approvalHistory'];
  function mergeProtectedFields(existing, item) {
    if (!existing || !item || typeof item !== 'object') return item;
    for (const f of PROTECTED_FIELDS) {
      if (existing[f] !== undefined) item[f] = existing[f];
      else delete item[f];
    }
    return item;
  }

  /* ---------- 2) بحث داخل الحركات نفسها ---------- */
  function normSearch(x) {
    return String(x == null ? '' : x).toLowerCase()
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .replace(/[ً-ْ]/g, '').replace(/\s+/g, ' ').trim();
  }
  function searchAmountOf(q) {
    const cleaned = normSearch(q).replace(/,/g, '').replace(/جنيه/g, '').trim();
    if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  /* بحث برقم إذن/مبلغ/رقم شيك/بيان/اسم جهة أو مشروع في السندات
   * والشيكات والمستخلصات والسلف. كل نتيجة فيها نوعها ومراجعها
   * عشان الواجهة تفتح الحركة أو كشفها، و«matched» بيقول لقيناها بإيه. */
  function searchMovements(state, query, opts) {
    const q = normSearch(query);
    if (!q) return [];
    const amountQ = searchAmountOf(query);
    const limit = (opts && opts.limit) || 60;
    const partyOf = (id) => byId(state.parties, id);
    const projectOf = (id) => byId(state.projects, id);
    const results = [];
    const push = (r) => results.push(r);

    for (const tx of state.transactions || []) {
      const total = (tx.lines || []).reduce((s, l) => s + toPiasters(l.amount), 0);
      const partiesHit = [...new Set((tx.allocations || []).map(a => a.partyId).filter(Boolean))];
      const projectsHit = [...new Set((tx.allocations || []).map(a => a.projectId).filter(Boolean))];
      let score = 0, matched = '';
      const hit = (cond, sc, label) => { if (cond && sc > score) { score = sc; matched = label; } };
      hit(normSearch(tx.voucherNo) === q, 100, 'رقم الإذن');
      hit(normSearch(tx.voucherNo).includes(q), 90, 'رقم الإذن');
      hit((tx.lines || []).some(l => l.ref && normSearch(l.ref) === q), 95, 'رقم الشيك / المرجع');
      hit((tx.lines || []).some(l => l.ref && normSearch(l.ref).includes(q)), 85, 'رقم الشيك / المرجع');
      if (amountQ != null) {
        const target = toPiasters(amountQ);
        hit(total === target, 88, 'المبلغ');
        hit((tx.lines || []).some(l => toPiasters(l.amount) === target) ||
            (tx.allocations || []).some(a => toPiasters(a.amount) === target), 80, 'المبلغ');
      }
      hit(partiesHit.some(id => { const p = partyOf(id);
        return p && (normSearch(p.name).includes(q) || normSearch(p.code).includes(q)); }), 70, 'اسم الجهة');
      hit(projectsHit.some(id => { const p = projectOf(id);
        return p && normSearch(p.name).includes(q); }), 70, 'اسم المشروع');
      hit(normSearch(tx.description).includes(q), 60, 'البيان');
      hit(normSearch(tx.responsible).includes(q), 50, 'المسؤول عن الصرف');
      hit(normSearch(tx.category).includes(q) ||
          (tx.allocations || []).some(a => normSearch(a.category).includes(q)), 45, 'البند');
      hit((tx.lines || []).some(l => { const a = byId(state.accounts, l.accountId);
        return a && normSearch(a.name).includes(q); }), 40, 'الخزينة / البنك');
      if (!score) continue;
      push({ type: 'transaction', id: tx.id, date: tx.date, kind: tx.kind,
        voucherNo: tx.voucherNo || '', amount: fromPiasters(total),
        description: tx.description || '', cancelled: !!tx.cancelled,
        partyId: partiesHit[0] || null, projectId: projectsHit[0] || null,
        accountId: ((tx.lines || [])[0] || {}).accountId || null,
        matched, score });
    }
    for (const c of state.checks || []) {
      let score = 0, matched = '';
      const hit = (cond, sc, label) => { if (cond && sc > score) { score = sc; matched = label; } };
      hit(normSearch(c.checkNo) === q, 96, 'رقم الشيك');
      hit(normSearch(c.checkNo).includes(q), 86, 'رقم الشيك');
      if (amountQ != null) hit(toPiasters(c.amount) === toPiasters(amountQ), 82, 'المبلغ');
      const p = partyOf(c.partyId), pr = projectOf(c.projectId);
      hit(p && (normSearch(p.name).includes(q) || normSearch(p.code).includes(q)), 68, 'اسم الجهة');
      hit(pr && normSearch(pr.name).includes(q), 68, 'اسم المشروع');
      hit(normSearch(c.bankName).includes(q), 45, 'البنك');
      if (!score) continue;
      push({ type: 'check', id: c.id, date: c.dueDate || c.issueDate || '',
        kind: c.direction, voucherNo: c.checkNo || '', amount: money(c.amount),
        description: (c.direction === 'in' ? 'شيك وارد' : 'شيك صادر') +
          (c.bankName ? ' — ' + c.bankName : ''),
        status: c.status || '', partyId: c.partyId || null,
        projectId: c.projectId || null, accountId: c.accountId || null,
        matched, score });
    }
    for (const b of state.billings || []) {
      let score = 0, matched = '';
      const hit = (cond, sc, label) => { if (cond && sc > score) { score = sc; matched = label; } };
      hit(normSearch(b.number) === q, 92, 'رقم المستخلص / الفاتورة');
      hit(normSearch(b.number).includes(q), 84, 'رقم المستخلص / الفاتورة');
      if (amountQ != null) hit(toPiasters(billingNetOf(b)) === toPiasters(amountQ) ||
        toPiasters(b.gross || 0) === toPiasters(amountQ), 78, 'المبلغ');
      const p = partyOf(b.partyId), pr = projectOf(b.projectId);
      hit(p && (normSearch(p.name).includes(q) || normSearch(p.code).includes(q)), 66, 'اسم الجهة');
      hit(pr && normSearch(pr.name).includes(q), 66, 'اسم المشروع');
      hit(normSearch(b.description).includes(q), 58, 'البيان');
      if (!score) continue;
      push({ type: 'billing', id: b.id, date: b.date, kind: b.kind,
        voucherNo: b.number || '', amount: billingNetOf(b),
        description: b.description || '', archived: isArchived(b),
        partyId: b.partyId || null, projectId: b.projectId || null,
        accountId: null, matched, score });
    }
    for (const a of state.advances || []) {
      let score = 0, matched = '';
      const hit = (cond, sc, label) => { if (cond && sc > score) { score = sc; matched = label; } };
      hit(normSearch(a.voucherNo) === q, 94, 'رقم إذن العهدة');
      hit(normSearch(a.voucherNo).includes(q), 84, 'رقم إذن العهدة');
      if (amountQ != null) hit(toPiasters(a.amount) === toPiasters(amountQ), 76, 'المبلغ');
      const p = partyOf(a.partyId), pr = projectOf(a.projectId);
      hit(p && (normSearch(p.name).includes(q) || normSearch(p.code).includes(q)), 64, 'اسم الجهة');
      hit(pr && normSearch(pr.name).includes(q), 64, 'اسم المشروع');
      hit(normSearch(a.purpose).includes(q), 56, 'البيان');
      if (!score) continue;
      push({ type: 'advance', id: a.id, date: a.date, kind: 'advance',
        voucherNo: a.voucherNo || '', amount: money(a.amount),
        description: a.purpose || '', partyId: a.partyId || null,
        projectId: a.projectId || null, accountId: a.accountId || null, matched, score });
    }
    for (const a of state.advances || []) {
      for (const st of advanceSettlementsRaw(a)) {
        let score = 0, matched = '';
        const hit = (cond, sc, label) => { if (cond && sc > score) { score = sc; matched = label; } };
        hit(normSearch(a.voucherNo).includes(q), 83, 'رقم إذن العهدة');
        if (amountQ != null) hit(toPiasters(st.amount) === toPiasters(amountQ), 75, 'المبلغ');
        hit(normSearch(st.category).includes(q) || normSearch(st.notes).includes(q), 55, 'البيان');
        if (!score) continue;
        push({ type: 'advanceSettlement', id: st.id, advanceId: a.id,
          date: st.date || a.date, kind: st.type,
          voucherNo: a.voucherNo || '', amount: money(st.amount),
          description: ({ expense: 'تسوية عهدة بمصروف',
            cash_return: 'رد نقدي من عهدة',
            deduction: 'تسوية عهدة بالخصم' }[st.type] || 'تسوية عهدة') +
            (st.notes ? ' — ' + st.notes : ''),
          partyId: a.partyId || null,
          projectId: st.projectId || a.projectId || null,
          accountId: st.accountId || null, matched, score });
      }
    }
    /* مخزن ومشتريات (v14): بحث برقم إذن/صنف/مورد/مشروع/مبلغ */
    for (const mv of state.stockMoves || []) {
      let score = 0, matched = '';
      const hit = (cond, sc, label) => { if (cond && sc > score) { score = sc; matched = label; } };
      const mat = byId(state.materials, mv.materialId);
      hit(normSearch(mv.number) === q, 93, 'رقم إذن المخزن');
      hit(normSearch(mv.number).includes(q), 83, 'رقم إذن المخزن');
      hit(mat && (normSearch(mat.name).includes(q) || normSearch(mat.code).includes(q)), 72, 'اسم الصنف');
      if (amountQ != null) hit(toPiasters(mv.amount) === toPiasters(amountQ), 77, 'المبلغ');
      const pr = projectOf(mv.projectId), sup = partyOf(mv.supplierId);
      hit(pr && normSearch(pr.name).includes(q), 64, 'اسم المشروع');
      hit(sup && normSearch(sup.name).includes(q), 64, 'اسم المورد');
      if (!score) continue;
      push({ type: 'stockMove', id: mv.id, date: mv.date, kind: mv.kind,
        voucherNo: mv.number || '', amount: money(mv.amount),
        description: (STOCK_KIND[mv.kind] || mv.kind) + ': ' +
          ((mat && mat.name) || '') + ' — ' + mv.qty + ' ' + ((mat && mat.unit) || ''),
        partyId: mv.supplierId || null, projectId: mv.projectId || null,
        accountId: null, matched, score });
    }
    const docSearch = (docs, type, label) => {
      for (const d of docs || []) {
        let score = 0, matched = '';
        const hit = (cond, sc, lb) => { if (cond && sc > score) { score = sc; matched = lb; } };
        hit(normSearch(d.number) === q, 91, 'رقم ' + label);
        hit(normSearch(d.number).includes(q), 81, 'رقم ' + label);
        const total = d.total != null ? d.total : docLinesTotal(d.lines);
        if (amountQ != null) hit(toPiasters(total) === toPiasters(amountQ), 75, 'المبلغ');
        const sup = partyOf(d.supplierId), pr = projectOf(d.projectId);
        hit(sup && normSearch(sup.name).includes(q), 63, 'اسم المورد');
        hit(pr && normSearch(pr.name).includes(q), 63, 'اسم المشروع');
        hit((d.lines || []).some(l => normSearch(l.description).includes(q)), 55, 'بند');
        if (!score) continue;
        push({ type, id: d.id, date: d.date || '', kind: type,
          voucherNo: d.number || '', amount: money(total),
          description: label + (sup ? ' — ' + sup.name : '') +
            (pr ? ' — ' + pr.name : ''),
          partyId: d.supplierId || null, projectId: d.projectId || null,
          accountId: null, matched, score });
      }
    };
    docSearch(state.purchaseRequests, 'purchaseRequest', 'طلب شراء');
    docSearch(state.purchaseOrders, 'purchaseOrder', 'أمر توريد');
    docSearch(state.goodsReceipts, 'goodsReceipt', 'إذن استلام');
    return results
      .sort((x, y) => y.score - x.score || String(y.date).localeCompare(String(x.date)))
      .slice(0, limit);
  }

  /* ---------- 4) الترحيل الفعلي ----------
   * الشيك/اليومية/المصروف المتكرر بيولّد سند قبض/صرف حقيقي يحرّك
   * الخزينة/البنك وكشوف الجهات والمشاريع، وقيده المحاسبي بيظهر
   * في وضع المحاسب بس. منع التكرار: كل سند مرحّل شايل sourceRef
   * لمصدره، وأي ترحيل تاني لنفس المصدر (أو نفس شهر المتكرر)
   * بيترفض طول ما السند الأول ساري. لو السند اتلغى، الترحيل
   * يبقى مسموح تاني. */
  function nextVoucherNo(state, kind) {
    const prefix = kind === 'receipt' ? 'قبض' : kind === 'payment' ? 'صرف'
      : kind === 'owner_in' ? 'صاحب-داخل' : kind === 'owner_out' ? 'صاحب-خارج' : 'تحويل';
    const max = (state.transactions || []).filter(t => t.kind === kind)
      .reduce((m, t) => {
        const n = parseInt(String(t.voucherNo || '').split('-').pop(), 10);
        return Number.isFinite(n) ? Math.max(m, n) : m;
      }, 0);
    return prefix + '-' + String(max + 1).padStart(4, '0');
  }
  function activePostingTx(state, sourceType, sourceId, periodKey) {
    return (state.transactions || []).find(t => !t.cancelled && t.sourceRef &&
      t.sourceRef.type === sourceType && t.sourceRef.id === sourceId &&
      (periodKey == null || t.sourceRef.periodKey === periodKey)) || null;
  }
  const isPosted = (state, sourceType, sourceId, periodKey) =>
    !!activePostingTx(state, sourceType, sourceId, periodKey);
  function postingAccountError(state, accountId) {
    if (!accountId) return 'اختار الخزينة / البنك اللي الفلوس هتتحرك عليه الأول';
    const acc = byId(state.accounts, accountId);
    if (!acc) return 'الحساب المختار مش موجود — اختار خزينة / بنك تاني';
    if (acc.active === false) return 'الحساب ده موقوف — اختار حساب شغال';
    return null;
  }
  const postingDate = (opts) => {
    const d = opts && opts.date;
    return isDateStr(String(d || '').slice(0, 10)) ? String(d).slice(0, 10) : todayStr();
  };

  function buildCheckPosting(state, check, opts) {
    opts = opts || {};
    if (!check) return { error: 'الشيك مش موجود' };
    if (check.status === 'bounced') return { error: 'الشيك ده رجع بدون رصيد — ما ينفعش يترحّل' };
    if (check.status === 'cancelled') return { error: 'الشيك ده ملغي — ما ينفعش يترحّل' };
    if (!(Number(check.amount) > 0)) return { error: 'مبلغ الشيك مش صحيح' };
    const checkErr = validateCheck(state, check, { existing: check, allowSettledStatus: true });
    if (checkErr) return { error: checkErr };
    const existing = activePostingTx(state, 'check', check.id);
    if (existing) return { error: 'الشيك ده اترحّل خلاص بسند ' + (existing.voucherNo || '') +
      ' — لو عايز ترحّله تاني إلغِ السند الأول', tx: existing };
    const accountId = opts.accountId || check.accountId;
    const accErr = postingAccountError(state, accountId);
    if (accErr) return { error: accErr };
    const isIn = check.direction === 'in';
    const party = byId(state.parties, check.partyId);
    /* الربط الصريح بالمستخلص أولًا، وإلا أقدم مستحق مفتوح لنفس
     * الجهة/المشروع. التخصيص على المستخلص بمتبقيه بس، والزائد
     * توزيعة جهة/مشروع بلا مستخلص حتى لا يتجاوز المدفوع الصافي
     * ولا تضيع نقدية الشيك. */
    let linked = check.billingId ? byId(state.billings, check.billingId) : null;
    if (!linked) {
      linked = (state.billings || [])
        .filter(b => b.partyId === check.partyId && b.status !== 'rejected' &&
          (isIn ? b.kind === 'client_cert' : b.kind !== 'client_cert') &&
          (!check.projectId || !b.projectId || b.projectId === check.projectId) &&
          billingRemaining(state, b) > 0)
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0] || null;
    }
    const amount = money(check.amount);
    const allocations = [];
    const partyId = (linked && linked.partyId) || check.partyId || null;
    const projectId = linked && linked.source === 'goods_receipt' ? null
      : (linked && linked.projectId) || check.projectId || null;
    if (linked) {
      const onBilling = Math.min(toPiasters(amount),
        toPiasters(billingRemaining(state, linked)));
      if (onBilling > 0) allocations.push({
        partyId, projectId, billingId: linked.id, category: 'شيكات',
        amount: fromPiasters(onBilling)
      });
      const rest = toPiasters(amount) - onBilling;
      if (rest > 0) allocations.push({
        partyId, projectId, billingId: null, category: 'شيكات',
        amount: fromPiasters(rest), general: !(partyId || projectId)
      });
    } else {
      allocations.push({ partyId, projectId, billingId: null,
        category: 'شيكات', amount, general: !(partyId || projectId) });
    }
    const tx = {
      date: postingDate(opts), kind: isIn ? 'receipt' : 'payment',
      description: (isIn ? 'تحصيل شيك رقم ' : 'صرف شيك رقم ') + (check.checkNo || '') +
        (party ? (isIn ? ' من ' : ' لـ') + party.name : '') +
        (check.bankName ? ' — ' + check.bankName : ''),
      responsible: opts.responsible || '', category: 'شيكات',
      lines: [{ accountId, method: defaultMethodForPlace(accountPlace(byId(state.accounts, accountId)), 'شيك'), amount, ref: check.checkNo || '' }],
      allocations,
      sourceRef: { type: 'check', id: check.id }, cancelled: false
    };
    const verr = validateVoucher(tx, state, { allowOrphanSourceRef: true, allowArchivedRefs: true });
    if (verr) return { error: verr };
    return { tx };
  }

  const laborGross = (row) => money((Number(row && row.workers) || 0) * (Number(row && row.dailyWage) || 0));
  const laborGrossPiasters = (row) => toPiasters(laborGross(row));
  function laborDeductionAllocations(state, opts) {
    opts = opts || {};
    const rows = [...((state && state.labor) || [])]
      .filter(r => !opts.unpostedOnly || !activePostingTx(state, 'labor', r.id))
      .sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.id || '').localeCompare(String(b.id || '')));
    const capacity = new Map(rows.map(r => [r.id, laborGrossPiasters(r)]));
    const byRow = new Map(rows.map(r => [r.id, 0]));
    const bySettlement = new Map();
    const settlements = [];
    for (const adv of (state && state.advances) || []) {
      for (const st of advanceSettlementsRaw(adv)) {
        if (st.type !== 'deduction' || st.legacySettlement) continue;
        if (deductionIsBillingSettlement(state, adv, st)) continue;
        settlements.push({ adv, st, left: toPiasters(st.amount), matched: 0 });
      }
    }
    settlements.sort((a, b) =>
      String(a.st.date || a.adv.date || '').localeCompare(String(b.st.date || b.adv.date || '')) ||
      String(a.st.id || '').localeCompare(String(b.st.id || '')));
    const allocate = (item, row) => {
      if (!row || !(item.left > 0)) return;
      const room = capacity.get(row.id) || 0;
      const take = Math.min(item.left, room);
      if (!(take > 0)) return;
      capacity.set(row.id, room - take);
      byRow.set(row.id, (byRow.get(row.id) || 0) + take);
      item.left -= take; item.matched += take;
    };
    for (const item of settlements)
      if (item.st.laborId) allocate(item, rows.find(r => r.id === item.st.laborId));
    for (const item of settlements) {
      if (!(item.left > 0)) continue;
      const projectId = item.st.projectId || item.adv.projectId || null;
      const settleDate = String(item.st.date || item.adv.date || '').slice(0, 10);
      const candidates = rows.filter(r =>
        (r.projectId || null) === projectId &&
        (!r.workerId || r.workerId === item.adv.partyId) &&
        (capacity.get(r.id) || 0) > 0);
      const ordered = candidates.slice().sort((a, b) => {
        const aFuture = settleDate && a.date && String(a.date).slice(0, 10) > settleDate ? 1 : 0;
        const bFuture = settleDate && b.date && String(b.date).slice(0, 10) > settleDate ? 1 : 0;
        return aFuture - bFuture ||
          String(a.date || '').localeCompare(String(b.date || '')) ||
          String(a.id || '').localeCompare(String(b.id || ''));
      });
      for (const row of ordered) {
        allocate(item, row);
        if (!(item.left > 0)) break;
      }
    }
    for (const item of settlements)
      bySettlement.set(item.adv.id + ':' + (item.st.id || ''), item.matched);
    return { byRow, bySettlement };
  }
  function laborDeductionPiasters(state, row) {
    if (!state || !row) return 0;
    return laborDeductionAllocations(state).byRow.get(row.id) || 0;
  }
  function laborNet(row, state) {
    const gross = laborGrossPiasters(row);
    const field = Math.min(gross, Math.max(0, toPiasters(row && row.advances)));
    const matched = state ? laborDeductionPiasters(state, row) : 0;
    return fromPiasters(Math.max(0, gross - Math.max(field, matched)));
  }
  function closedPeriodRestoreError(current, imported, closedThrough) {
    if (!closedThrough) return null;
    const dateFields = {
      transactions: 'date', billings: 'date', advances: 'date',
      checks: 'issueDate', labor: 'date', stockMoves: 'date',
      goodsReceipts: 'date', retentionReleases: 'date',
      openingEntries: 'date', manualEntries: 'date',
      guarantees: 'issueDate', cashCounts: 'date',
      purchaseRequests: 'date', quotations: 'date',
      purchaseOrders: 'date', changeOrders: 'date'
    };
    const canon = (value) => {
      if (Array.isArray(value)) return value.map(canon);
      if (value && typeof value === 'object') {
        const out = {};
        for (const k of Object.keys(value).sort()) {
          if (k === 'updated_at' || k === 'dataBase64') continue;
          out[k] = canon(value[k]);
        }
        return out;
      }
      return value;
    };
    const closedRows = (state, table) => {
      const field = dateFields[table];
      return new Map((state[table] || [])
        .filter(r => String(r[field] || r.date || '').slice(0, 10) <= closedThrough)
        .map(r => [r.id, JSON.stringify(canon(r))]));
    };
    let changed = 0;
    for (const table of Object.keys(dateFields)) {
      const cur = closedRows(current || {}, table);
      const imp = closedRows(imported || {}, table);
      for (const [id, json] of cur)
        if (imp.get(id) !== json) changed++;
      for (const id of imp.keys())
        if (!cur.has(id)) changed++;
    }
    const master = (state, table, fields) => new Map((state[table] || [])
      .map(r => [r.id, fields.map(f => String(r[f] == null ? '' : r[f])).join('|')]));
    for (const [table, fields] of [
      ['accounts', ['openingBalance', 'currency', 'type']],
      ['parties', ['openingBalance', 'kind']],
      ['projects', ['contractValue', 'retentionPct', 'clientId', 'startDate']],
      ['chartAccounts', ['code', 'name', 'type', 'active']]
    ]) {
      const cur = master(current || {}, table, fields);
      const imp = master(imported || {}, table, fields);
      for (const [id, value] of cur)
        if (imp.has(id) && imp.get(id) !== value) changed++;
    }
    if (!changed) return null;
    return 'النسخة دي هتغيّر ' + changed +
      ' سجل/رصيد داخل الفترة المقفلة لحد ' + closedThrough +
      ' — الاسترجاع اتوقف عشان الفترة المقفلة ما تتكتبش من ورا المحاسب. افتح الفترة بباسورد الفتح الأول لو الاسترجاع مقصود فعلًا، وبعدين ارجع اقفلها';
  }
  function overdraftWarnings(state, tx, existing) {
    if (!tx || !['payment', 'transfer', 'owner_out'].includes(tx.kind)) return [];
    const before = Object.assign({}, state, {
      transactions: (state.transactions || []).filter(t => !existing || t.id !== existing.id)
    });
    const after = Object.assign({}, before, {
      transactions: (before.transactions || []).concat([
        Object.assign({}, tx, { id: tx.id || '__new__', cancelled: false })])
    });
    const ids = [...new Set((tx.lines || []).map(l => l.accountId).filter(Boolean))];
    const out = [];
    for (const id of ids) {
      const acc = byId(state.accounts, id);
      if (!acc || acc.type === 'check') continue;
      const balBefore = accountBalance(before, id);
      const balAfter = accountBalance(after, id);
      if (balAfter < -0.005 && balAfter < balBefore - 0.005)
        out.push({ accountId: id, accountName: acc.name || id,
          before: balBefore, after: balAfter,
          currency: currencyCodeOf(acc) });
    }
    return out;
  }
  function planLaborAdvanceSync(state, item, existing) {
    const row = Object.assign({}, existing || {}, item || {});
    const limitErr = validateInputLimits(row, { existing: existing || null });
    if (limitErr) return { error: limitErr };
    const grossLimitErr = validateMoneyValue(laborGross(row), 'إجمالي اليومية');
    if (grossLimitErr) return { error: grossLimitErr };
    if (!row.workerId) return { item: row, advances: [] };
    const gross = laborGrossPiasters(row);
    let desired = Math.min(gross, Math.max(0, toPiasters(row.advances)));
    const stateWithRow = Object.assign({}, state, {
      labor: (state.labor || []).filter(r => r.id !== row.id).concat([row])
    });
    const matched = laborDeductionPiasters(stateWithRow, row);
    if (desired < matched) desired = matched;
    row.advances = fromPiasters(desired);
    if (desired === matched) return { item: row, advances: [] };
    let need = desired - matched;
    const updated = [];
    const candidates = (state.advances || [])
      .filter(a => a.partyId === row.workerId && advanceOpenPiasters(a) > 0)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    for (const adv of candidates) {
      if (!(need > 0)) break;
      const take = Math.min(need, advanceOpenPiasters(adv));
      const copy = JSON.parse(JSON.stringify(adv));
      copy.settlements = advanceSettlementsRaw(copy).filter(st => !st.legacySettlement);
      copy.settlements.push({
        id: 'labor-sync-' + row.id + '-' + adv.id + '-' + copy.settlements.length,
        date: row.date, amount: fromPiasters(take), type: 'deduction',
        projectId: row.projectId || adv.projectId || null,
        category: 'أجور عمال', laborId: row.id,
        notes: 'خصم سلفة عامل من يومية ' + (row.date || '')
      });
      copy.settled = settledValue(copy);
      updated.push(copy);
      need -= take;
    }
    if (need > 0) {
      const worker = byId(state.parties, row.workerId);
      return { error: 'سلف يومية العامل «' + ((worker && worker.name) || '') +
        '» المكتوبة ' + fmt(fromPiasters(desired)) +
        ' جنيه أكبر من عهدته المفتوحة المسجلة — سجّل السلفة نفسها الأول من «السلف والعهد» أو قلّل مبلغ السلف في اليومية عشان العهدة واليومية يفضلوا مربوطين' };
    }
    return { item: row, advances: updated };
  }
  function buildLaborPosting(state, row, opts) {
    opts = opts || {};
    if (!row) return { error: 'اليومية مش موجودة' };
    const limitErr = validateInputLimits(row);
    if (limitErr) return { error: limitErr };
    const grossLimitErr = validateMoneyValue(laborGross(row), 'إجمالي اليومية');
    if (grossLimitErr) return { error: grossLimitErr };
    const existing = activePostingTx(state, 'labor', row.id);
    if (existing) return { error: 'اليومية دي اترحّلت خلاص بسند ' + (existing.voucherNo || '') +
      ' — لو عايز ترحّلها تاني إلغِ السند الأول', tx: existing };
    const net = laborNet(row, state);
    if (!(net > 0)) return { error: 'صافي اليومية صفر أو بالسالب (الأجور قد السلف أو أقل) — مفيش حاجة تتصرف' };
    const accErr = postingAccountError(state, opts.accountId);
    if (accErr) return { error: accErr };
    const project = byId(state.projects, row.projectId);
    const tx = {
      date: postingDate(opts), kind: 'payment',
      description: 'يومية عمال' + (project ? ' — مشروع ' + project.name : '') +
        ' بتاريخ ' + (row.date || '') + ' (' + (row.workers || 0) + ' عامل' +
        (laborGross(row) - net > 0 ? '، بعد خصم سلف ' + fmt(laborGross(row) - net) + ' جنيه' : '') + ')' +
        (row.notes ? ' — ' + row.notes : ''),
      responsible: opts.responsible || '', category: 'أجور عمال',
      lines: [{ accountId: opts.accountId, method: defaultMethodForPlace(accountPlace(byId(state.accounts, opts.accountId)), opts.method), amount: net, ref: '' }],
      allocations: [{ partyId: null, projectId: row.projectId || null, billingId: null,
        category: 'أجور عمال', nature: 'direct', amount: net,
        boqItemId: row.boqItemId || null, general: !row.projectId }],
      sourceRef: { type: 'labor', id: row.id }, cancelled: false
    };
    const verr = validateVoucher(tx, state, { allowOrphanSourceRef: true, allowArchivedRefs: true });
    if (verr) return { error: verr };
    return { tx };
  }

  const recurringPeriodKey = (dateStr) => String(dateStr || todayStr()).slice(0, 7);
  function recurringDueDate(rec, periodKey) {
    const m = String(periodKey || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return '';
    const lastDay = new Date(Number(m[1]), Number(m[2]), 0).getDate();
    const day = Math.min(Math.max(1, Number(rec && rec.dayOfMonth) || 1), lastDay);
    return m[1] + '-' + m[2] + '-' + String(day).padStart(2, '0');
  }
  function recurringPostedPeriods(state, rec) {
    const periods = new Set(((rec && rec.postedPeriods) || [])
      .filter(p => /^\d{4}-\d{2}$/.test(String(p || ''))));
    for (const tx of (state && state.transactions) || [])
      if (!tx.cancelled && tx.sourceRef && tx.sourceRef.type === 'recurring' &&
          tx.sourceRef.id === (rec && rec.id)) {
        if (tx.sourceRef.periodKey) periods.add(tx.sourceRef.periodKey);
        for (const key of tx.sourceRef.periodKeys || [])
          if (/^\d{4}-\d{2}$/.test(String(key || ''))) periods.add(key);
      }
    return periods;
  }
  function recurringDueInfo(state, rec, today) {
    today = today || todayStr();
    const currentPeriodKey = recurringPeriodKey(today);
    const postedPeriods = recurringPostedPeriods(state, rec);
    let startPeriod = String((rec && (rec.startPeriod ||
      (rec.startDate ? String(rec.startDate).slice(0, 7) : ''))) || '');
    if (!/^\d{4}-\d{2}$/.test(startPeriod)) {
      const posted = [...postedPeriods].sort();
      startPeriod = posted.length ? posted[0] : currentPeriodKey;
    }
    const periods = [];
    let cursor = startPeriod;
    for (let guard = 0; guard < 600 && cursor <= currentPeriodKey; guard++) {
      const dueDate = recurringDueDate(rec, cursor);
      if (dueDate && dueDate <= today && !postedPeriods.has(cursor))
        periods.push(cursor);
      const y = Number(cursor.slice(0, 4)), m = Number(cursor.slice(5, 7));
      const next = m === 12 ? (y + 1) + '-01'
        : y + '-' + String(m + 1).padStart(2, '0');
      if (next === cursor) break;
      cursor = next;
    }
    const active = !!rec && rec.active !== false;
    const duePeriods = active ? periods : [];
    const periodKey = duePeriods[0] || currentPeriodKey;
    const dueDate = recurringDueDate(rec, periodKey);
    const postedTx = activePostingTx(state, 'recurring', rec && rec.id, periodKey);
    return { periodKey, currentPeriodKey, dueDate,
      currentDueDate: recurringDueDate(rec, currentPeriodKey),
      posted: postedPeriods.has(currentPeriodKey), postedTx,
      periods: duePeriods, periodKeys: duePeriods,
      count: duePeriods.length,
      amountDue: money((Number(rec && rec.amount) || 0) * duePeriods.length),
      isDue: active && duePeriods.length > 0,
      overdueDays: dueDate && dueDate < today ? daysBetween(dueDate, today) : 0 };
  }
  function buildRecurringPosting(state, rec, opts) {
    opts = opts || {};
    if (!rec) return { error: 'المصروف المتكرر مش موجود' };
    const limitErr = validateInputLimits(rec);
    if (limitErr) return { error: limitErr };
    if (rec.active === false) return { error: 'المصروف ده موقوف — شغّله الأول لو عايز ترحّله' };
    if (!(Number(rec.amount) > 0)) return { error: 'مبلغ المصروف مش صحيح' };
    const date = postingDate(opts);
    const dueInfo = recurringDueInfo(state, rec, date);
    const periodKeys = opts.periodKey ? [opts.periodKey]
      : (dueInfo.periodKeys && dueInfo.periodKeys.length ? dueInfo.periodKeys : [dueInfo.periodKey]);
    const periodKey = periodKeys[0];
    if (!/^\d{4}-\d{2}$/.test(String(periodKey || '')))
      return { error: 'شهر المصروف المتكرر مش صحيح' };
    if (recurringDueDate(rec, periodKey) > date && !opts.allowFuturePeriod)
      return { error: 'مصروف «' + (rec.name || '') + '» لشهر ' + periodKey +
        ' لسه ما جاش ميعاده — ما ينفعش يترحّل قبل الاستحقاق' };
    for (const key of periodKeys) {
      const existing = activePostingTx(state, 'recurring', rec.id, key);
      if (existing) return { error: 'مصروف «' + (rec.name || '') + '» اترحّل خلاص لشهر ' + key +
        ' بسند ' + (existing.voucherNo || '') + ' — الترحيل المكرر ممنوع', tx: existing };
    }
    const accErr = postingAccountError(state, opts.accountId);
    if (accErr) return { error: accErr };
    const tx = {
      date, kind: 'payment',
      description: 'مصروف متكرر: ' + (rec.name || '') +
        (periodKeys.length > 1 ? ' — شهور ' + periodKeys.join('، ') : ' — شهر ' + periodKey),
      responsible: opts.responsible || '', category: rec.category || 'مصروفات إدارية',
      lines: [{ accountId: opts.accountId, method: defaultMethodForPlace(accountPlace(byId(state.accounts, opts.accountId)), opts.method),
        amount: money(Number(rec.amount) * periodKeys.length), ref: '' }],
      allocations: [{ partyId: rec.partyId || null, projectId: rec.projectId || null, billingId: null,
        category: rec.category || 'مصروفات إدارية', nature: 'direct',
        amount: money(Number(rec.amount) * periodKeys.length), general: !rec.projectId }],
      sourceRef: { type: 'recurring', id: rec.id, periodKey, periodKeys }, cancelled: false
    };
    const verr = validateVoucher(tx, state, { allowOrphanSourceRef: true, allowArchivedRefs: true });
    if (verr) return { error: verr };
    return { tx, periodKey, periodKeys };
  }

  /* تعديل سجل اترحّل خلاص: الحقول اللي بني عليها السند ما تتغيرش
   * عشان الأرصدة ما تختلفش عن السند — إلغِ السند الأول لو لازم.
   * يشمل ربط الشيك بمستخلصه وحسابه، والمصروف المتكرر، والسند
   * المرحّل نفسه. */
  function postedEditError(state, table, existing, item) {
    if (!existing || !item) return null;
    const changed = (f) => String(existing[f] == null ? '' : existing[f]) !==
      String(item[f] == null ? '' : item[f]);
    const amountChanged = (f) => toPiasters(existing[f] || 0) !== toPiasters(item[f] || 0);
    if (table === 'transactions') return postedTxEditError(state, existing, item);
    if (table === 'checks' && isPosted(state, 'check', existing.id)) {
      if (amountChanged('amount') || changed('direction') || changed('partyId') ||
          changed('projectId') || changed('billingId') || changed('accountId'))
        return 'الشيك ده اترحّل خلاص وحرّك الفلوس — ما ينفعش تغيّر مبلغه أو جهته أو مشروعه أو مستخلصه أو حسابه. إلغِ سند الترحيل الأول لو لازم تعدّل';
      if (item.status && item.status !== 'cleared')
        return 'الشيك ده اترحّل خلاص — ما ينفعش ترجّع حالته. إلغِ سند الترحيل الأول';
    }
    if (table === 'labor' && isPosted(state, 'labor', existing.id)) {
      if (amountChanged('workers') || amountChanged('dailyWage') ||
          amountChanged('advances') || changed('projectId'))
        return 'اليومية دي اترحّلت واتصرفت خلاص — ما ينفعش تغيّر أرقامها. إلغِ سند الترحيل الأول لو لازم تعدّل';
    }
    if (table === 'recurring') {
      const posted = recurringPostedPeriods(state, existing);
      const newStart = String(item.startPeriod ||
        (item.startDate ? String(item.startDate).slice(0, 7) : '') || '');
      if (posted.size && newStart && [...posted].some(p => p < newStart))
        return 'المصروف المتكرر ده اترحّل لشهور قبل تاريخ البداية الجديد — ما ينفعش تنقل بدايته بعدها عشان الشهور المستحقة ما تختفيش';
    }
    return null;
  }

  /* ---------- تنبيه قرب تسليم المشروع (v19) ----------
   * تاريخ الانتهاء المتوقع (endDate) موجود في بيانات المشروع.
   * فترة التنبيه: خاصة بالمشروع (deliveryAlertDays) لو مكتوبة،
   * وإلا الإعداد العام settings.deliveryAlertDays، وإلا 30 يوم.
   * المشروع المنتهي أو المؤرشف ما بيتنبهش عليه. */
  const DEFAULT_DELIVERY_ALERT_DAYS = 30;
  function normalizeDeliveryAlertDays(v, fallback) {
    const fb = fallback == null ? DEFAULT_DELIVERY_ALERT_DAYS : fallback;
    if (v === '' || v == null) return fb;
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    return Math.min(365, Math.max(0, Math.round(n)));
  }
  function deliveryAlertDaysOf(state, project) {
    if (project && project.deliveryAlertDays !== '' &&
        project.deliveryAlertDays != null &&
        Number.isFinite(Number(project.deliveryAlertDays)))
      return normalizeDeliveryAlertDays(project.deliveryAlertDays);
    const st = (state && state.settings) || {};
    return normalizeDeliveryAlertDays(st.deliveryAlertDays);
  }
  function projectDeliveryInfo(state, project, today) {
    today = today || todayStr();
    if (!project || isArchived(project)) return null;
    if (['done', 'finished', 'منتهي'].includes(String(project.status || ''))) return null;
    const endDate = String(project.endDate || '').slice(0, 10);
    if (!isDateStr(endDate)) return null;
    const daysLeft = daysBetween(today, endDate);
    const alertDays = deliveryAlertDaysOf(state, project);
    const status = daysLeft < 0 ? 'overdue'
      : daysLeft === 0 ? 'today'
      : daysLeft <= alertDays ? 'soon' : 'ok';
    return { projectId: project.id, projectName: project.name || '',
      endDate: endDate, daysLeft: daysLeft,
      daysLate: daysLeft < 0 ? -daysLeft : 0,
      alertDays: alertDays, status: status,
      severity: status === 'overdue' || status === 'today' ? 'red'
        : status === 'soon' ? 'amber' : 'green',
      due: status !== 'ok' };
  }
  function projectDeliveryAlerts(state, today) {
    today = today || todayStr();
    return (state.projects || [])
      .map(p => projectDeliveryInfo(state, p, today))
      .filter(x => x && x.due)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }

  /* ---------- 3) تنبيهات الصفحة الرئيسية ---------- */
  function homeAlerts(state, today) {
    today = today || todayStr();
    const soon = addDays(today, 7);
    const gSoon = addDays(today, 30);
    const alerts = [];
    const sumAmt = (rows) => fromPiasters(rows.reduce((s, r) => s + toPiasters(r.amount), 0));

    const od = overdueClients(state, today);
    if (od.length) alerts.push({ type: 'client_overdue', severity: 'red',
      count: od.length, amount: fromPiasters(od.reduce((s, o) => s + toPiasters(o.amount), 0)),
      view: 'dues' });

    // أي حالة غير مغلقة تعتبر شيك مفتوح (منها حالات قديمة زي under_collection/issued)
    const openChecks = (state.checks || []).filter(c =>
      !['cleared', 'bounced', 'cancelled', 'paid', 'cashed'].includes(c.status || 'pending') &&
      c.dueDate && !isPosted(state, 'check', c.id));
    const lateChecks = openChecks.filter(c => c.dueDate < today);
    const soonChecks = openChecks.filter(c => c.dueDate >= today && c.dueDate <= soon);
    if (lateChecks.length) alerts.push({ type: 'check_overdue', severity: 'red',
      count: lateChecks.length, amount: sumAmt(lateChecks),
      dueDate: lateChecks.slice().sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0].dueDate,
      view: 'checks' });
    if (soonChecks.length) alerts.push({ type: 'check_soon', severity: 'amber',
      count: soonChecks.length, amount: sumAmt(soonChecks),
      dueDate: soonChecks.slice().sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0].dueDate,
      view: 'checks' });

    const dueLabor = (state.labor || []).filter(r =>
      r.date && r.date <= today && laborNet(r, state) > 0 && !isPosted(state, 'labor', r.id));
    if (dueLabor.length) alerts.push({ type: 'labor_due', severity: 'amber',
      count: dueLabor.length,
      amount: fromPiasters(dueLabor.reduce((s, r) => s + toPiasters(laborNet(r, state)), 0)),
      dueDate: dueLabor.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))[0].date,
      view: 'labor' });

    const dueRecurring = (state.recurring || [])
      .map(r => ({ rec: r, info: recurringDueInfo(state, r, today) }))
      .filter(x => x.info.isDue);
    if (dueRecurring.length) alerts.push({ type: 'recurring_due', severity: 'amber',
      count: dueRecurring.length,
      amount: fromPiasters(dueRecurring.reduce((s, x) => s + toPiasters(x.info.amountDue), 0)),
      dueDate: dueRecurring.map(x => x.info.dueDate).sort()[0],
      view: 'recurring' });

    const expiredG = (state.guarantees || []).filter(g =>
      guaranteeIsActive(g) && g.expiryDate && g.expiryDate < today);
    const soonG = (state.guarantees || []).filter(g =>
      guaranteeIsActive(g) && g.expiryDate && g.expiryDate >= today && g.expiryDate <= gSoon);
    if (expiredG.length) alerts.push({ type: 'guarantee_expired', severity: 'red',
      count: expiredG.length, amount: sumAmt(expiredG),
      dueDate: expiredG.slice().sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)))[0].expiryDate,
      view: 'guarantees' });
    if (soonG.length) alerts.push({ type: 'guarantee_soon', severity: 'amber',
      count: soonG.length, amount: sumAmt(soonG),
      dueDate: soonG.slice().sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)))[0].expiryDate,
      view: 'guarantees' });

    const dueAdvances = (state.advances || []).filter(a =>
      advanceOpen(a) > 0.005 && a.dueDate && a.dueDate <= soon);
    if (dueAdvances.length) alerts.push({
      type: 'advance_due',
      severity: dueAdvances.some(a => a.dueDate < today) ? 'red' : 'amber',
      count: dueAdvances.length,
      amount: fromPiasters(dueAdvances.reduce(
        (x, a) => x + advanceOpenPiasters(a), 0)),
      dueDate: dueAdvances.map(a => a.dueDate).sort()[0],
      view: 'advances' });

    const dueSoonObs = obligations(state, today).filter(o =>
      o.dueDate && o.dueDate >= today && o.dueDate <= soon &&
      !String(o.label || '').startsWith('شيك صادر'));
    if (dueSoonObs.length) alerts.push({ type: 'obligation_soon', severity: 'amber',
      count: dueSoonObs.length,
      amount: fromPiasters(dueSoonObs.reduce((s, o) => s + toPiasters(o.amount), 0)),
      view: 'dues' });

    /* تنبيهات المخازن والمشتريات (v14) من نفس مصادر الشاشات:
     * أمر توريد متأخر عن ميعاده ولسه ما استلمش كله، عرض سعر
     * قرب يخلص ولسه ما بقاش أمر توريد، وصنف نزل عن حد التنبيه */
    const lateOrders = (state.purchaseOrders || []).filter(o =>
      o.status !== 'cancelled' && o.expectedDate && o.expectedDate < today &&
      purchaseOrderStatus(state, o).status !== 'received');
    if (lateOrders.length) alerts.push({ type: 'po_overdue', severity: 'red',
      count: lateOrders.length,
      amount: fromPiasters(lateOrders.reduce((s, o) =>
        s + toPiasters(purchaseOrderStatus(state, o).remainingValue), 0)),
      dueDate: lateOrders.map(o => o.expectedDate).sort()[0], view: 'purchasing' });
    const expiringQuotes = (state.quotations || []).filter(q =>
      q.status !== 'rejected' && q.validUntil &&
      q.validUntil >= today && q.validUntil <= soon &&
      !(state.purchaseOrders || []).some(o => o.quotationId === q.id && o.status !== 'cancelled'));
    if (expiringQuotes.length) alerts.push({ type: 'quote_expiring', severity: 'amber',
      count: expiringQuotes.length,
      amount: fromPiasters(expiringQuotes.reduce((s, q) => s + toPiasters(quotationTotal(q)), 0)),
      dueDate: expiringQuotes.map(q => q.validUntil).sort()[0], view: 'purchasing' });
    const lowStock = (state.materials || []).filter(m =>
      !isArchived(m) && Number(m.minQty) > 0 &&
      stockBalance(state, m.id).qty < Number(m.minQty));
    if (lowStock.length) alerts.push({ type: 'low_stock', severity: 'amber',
      count: lowStock.length, amount: 0, view: 'warehouse' });

    const delivery = projectDeliveryAlerts(state, today);
    const deliveryLate = delivery.filter(d => d.status === 'overdue' || d.status === 'today');
    const deliverySoon = delivery.filter(d => d.status === 'soon');
    if (deliveryLate.length) alerts.push({ type: 'project_delivery_overdue', severity: 'red',
      count: deliveryLate.length, amount: 0,
      projectId: deliveryLate[0].projectId, projectName: deliveryLate[0].projectName,
      dueDate: deliveryLate[0].endDate, daysLeft: deliveryLate[0].daysLeft,
      daysLate: deliveryLate[0].daysLate, view: 'project' });
    if (deliverySoon.length) alerts.push({ type: 'project_delivery_soon', severity: 'amber',
      count: deliverySoon.length, amount: 0,
      projectId: deliverySoon[0].projectId, projectName: deliverySoon[0].projectName,
      dueDate: deliverySoon[0].endDate, daysLeft: deliverySoon[0].daysLeft,
      daysLate: 0, view: 'project' });

    const order = { red: 0, amber: 1 };
    return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
  }

  /* ============================================================
   * المرحلة 2 (v12): مقايسة بنود + مستخلصات بالبنود المنفذة +
   * أوامر تغيير + احتجازات واستردادها + مستخلصات مقاولين باطن
   * بلغة بسيطة في الواجهة العادية؛ أي قيد محاسبي ناتج (قيود
   * المستخلصات واسترداد الاحتجاز) يظهر في «وضع المحاسب» فقط.
   * جداول جديدة اختيارية (boqItems/changeOrders/retentionReleases)
   * وحقول إضافية على المستخلص (certLines/retentionPct/penalty/
   * materialsDeduction/progressPct) — بيانات v11 تفتح وتستورد
   * بلا فقد، والمستخلص القديم بمبلغ إجمالي يفضل شغال زي ما هو.
   * ============================================================ */

  const qtyRound = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
  const BOQ_UNITS = ['م3', 'م2', 'م.ط', 'طن', 'كجم', 'عدد', 'مقطوعية', 'يومية', 'شهر'];
  const CHANGE_ORDER_STATUS = { draft: 'مسودة', approved: 'معتمد', rejected: 'مرفوض' };

  /* ---------- 1) مقايسة البنود ---------- */
  const boqItemTotal = (item) =>
    money(qtyRound(item && item.quantity) * (Number(item && item.unitPrice) || 0));
  const baseBoqItems = (state, projectId) =>
    (state.boqItems || []).filter(b => b.projectId === projectId);

  /* قيمة أمر التغيير: زيادة موجبة ونقص سالبة (بنود جديدة أو كميات) */
  function changeOrderTotal(co) {
    let total = 0;
    for (const l of (co && co.lines) || [])
      total += qtyRound(l.deltaQty) * (Number(l.unitPrice) || 0);
    return money(total);
  }
  const approvedChangeOrders = (state, projectId) =>
    (state.changeOrders || []).filter(c => c.projectId === projectId && c.status === 'approved');
  const approvedChangeTotal = (state, projectId) =>
    fromPiasters(approvedChangeOrders(state, projectId)
      .reduce((s, c) => s + toPiasters(changeOrderTotal(c)), 0));

  /* المقايسة الفعلية = البنود الأصلية + تعديلات أوامر التغيير
   * المعتمدة بس (المسودة والمرفوض ما يغيّروش حاجة). البند الجديد
   * من أمر معتمد بيظهر كبند مقايسة بمعرف co:<أمر>:<سطر>. */
  function effectiveBoqItems(state, projectId) {
    const rows = baseBoqItems(state, projectId).map(b => ({
      id: b.id, projectId, description: b.description || '', unit: b.unit || '',
      baseQuantity: qtyRound(b.quantity), quantity: qtyRound(b.quantity),
      unitPrice: money(b.unitPrice), fromChangeOrder: false, changeQty: 0,
      layers: [{ qty: qtyRound(b.quantity), unitPrice: money(b.unitPrice),
        source: 'base' }]
    }));
    const byBoqId = {};
    rows.forEach(r => { byBoqId[r.id] = r; });
    for (const co of approvedChangeOrders(state, projectId)) {
      (co.lines || []).forEach((l, i) => {
        const dq = qtyRound(l.deltaQty);
        if (l.boqItemId && byBoqId[l.boqItemId]) {
          const r = byBoqId[l.boqItemId];
          r.quantity = qtyRound(r.quantity + dq);
          r.changeQty = qtyRound(r.changeQty + dq);
          r.changeValue = money((r.changeValue || 0) + dq * Number(l.unitPrice || 0));
          r.layers.push({ qty: dq, unitPrice: money(l.unitPrice),
            source: 'changeOrder', changeOrderId: co.id });
        } else if (!l.boqItemId) {
          rows.push({
            id: 'co:' + co.id + ':' + i, projectId,
            description: l.description || 'بند من أمر تغيير', unit: l.unit || '',
            baseQuantity: 0, quantity: dq, unitPrice: money(l.unitPrice),
            fromChangeOrder: true, changeOrderId: co.id, changeQty: dq,
            layers: [{ qty: dq, unitPrice: money(l.unitPrice),
              source: 'changeOrder', changeOrderId: co.id }]
          });
        }
      });
    }
    for (const r of rows) {
      // إجمالي البند: الكمية الأصلية بسعرها + قيمة التغيير المعتمد
      // (لو سعر التغيير مختلف بيتحسب بسعره هو)
      r.total = r.fromChangeOrder
        ? money(r.quantity * r.unitPrice)
        : money(r.baseQuantity * r.unitPrice + (r.changeValue != null
            ? r.changeValue : r.changeQty * r.unitPrice));
    }
    return rows;
  }
  function boqExecutedValue(row, executedQty) {
    const qty = Math.max(0, qtyRound(executedQty));
    if (!(qty > 0)) return 0;
    const layers = row.layers || [{ qty: row.quantity, unitPrice: row.unitPrice }];
    if (layers.some(l => qtyRound(l.qty) < 0)) {
      if (!(row.quantity > 0)) return 0;
      return money(toPiasters(row.total) * qty / row.quantity / 100);
    }
    let left = qty, total = 0;
    for (const layer of layers) {
      if (!(left > 0)) break;
      const take = Math.min(left, Math.max(0, qtyRound(layer.qty)));
      total += toPiasters(money(take * Number(layer.unitPrice || 0)));
      left = qtyRound(left - take);
    }
    return fromPiasters(total);
  }
  const boqTotal = (state, projectId) =>
    fromPiasters(effectiveBoqItems(state, projectId).reduce((s, r) => s + toPiasters(r.total), 0));
  const hasBoq = (state, projectId) =>
    baseBoqItems(state, projectId).length > 0 || approvedChangeOrders(state, projectId).length > 0;
  /* قيمة المشروع: المقايسة الفعلية لو موجودة، وإلا قيمة العقد المكتوبة */
  function projectContractValue(state, project) {
    if (!project) return 0;
    return hasBoq(state, project.id) ? boqTotal(state, project.id)
      : money(project.contractValue || 0);
  }

  function validateBoqItem(state, item, existing) {
    if (!item || typeof item !== 'object') return 'بيانات البند مش صحيحة';
    const limitErr = validateInputLimits(item, { existing: existing || null });
    if (limitErr) return limitErr;
    if (!item.projectId || !byId(state.projects, item.projectId)) return 'اختار المشروع الأول';
    if (!String(item.description || '').trim()) return 'اكتب وصف البند (مثال: خرسانة مسلحة للأساسات)';
    const q = Number(item.quantity), p = Number(item.unitPrice);
    if (!Number.isFinite(q) || q <= 0) return 'كمية البند لازم تكون أكبر من صفر';
    if (!Number.isFinite(p) || p < 0) return 'سعر الوحدة مش صحيح';
    if (existing) {
      const executed = executedQtyByItem(state, item.projectId, null)[item.id] || 0;
      if (executed > 0 && (qtyRound(q) < executed - 0.0005))
        return 'البند ده اتنفذ منه ' + executed + ' خلاص — ما ينفعش تنقّص كميته عن المنفذ. اعمل أمر تغيير بالنقص لو لازم';
      if (executed > 0 && toPiasters(p) !== toPiasters(existing.unitPrice || 0))
        return 'البند ده بدأ تنفيذه واتعمل بيه مستخلصات — ما ينفعش تغيّر سعر وحدته. اعمل أمر تغيير لو لازم';
    }
    return null;
  }
  function boqItemDeleteError(state, item) {
    if (!item) return 'البند مش موجود';
    const executed = executedQtyByItem(state, item.projectId, null)[item.id] || 0;
    if (executed > 0)
      return 'البند ده اتنفذ منه ' + executed + ' ومرتبط بمستخلصات — ما ينفعش يتحذف. اعمل أمر تغيير بالنقص لو عايز تقلّله';
    const inCo = (state.changeOrders || []).some(c =>
      (c.lines || []).some(l => l.boqItemId === item.id));
    if (inCo) return 'البند ده مذكور في أمر تغيير — ما ينفعش يتحذف عشان السجل يفضل سليم';
    const expenseRef =
      (state.transactions || []).some(t => !t.cancelled &&
        (t.allocations || []).some(a => a.boqItemId === item.id)) ||
      (state.billings || []).some(b => b.boqItemId === item.id) ||
      (state.labor || []).some(r => r.boqItemId === item.id) ||
      (state.stockMoves || []).some(m => m.boqItemId === item.id) ||
      (state.purchaseRequests || []).some(r =>
        (r.lines || []).some(l => l.boqItemId === item.id));
    if (expenseRef)
      return 'البند ده مربوط بمصروف أو مستخلص أو يومية أو حركة مخزن أو طلب شراء — ما ينفعش يتحذف عشان تكلفته ما تتحولش لغير موزعة بصمت. شيل الربط من مصدره الأول لو لازم';
    return null;
  }

  /* ---------- 2) مستخلص العميل بالبنود المنفذة ---------- */
  /* الكمية المنفذة تراكميًا لكل بند من كل مستخلصات العميل
   * (غير المرفوضة)، مع استثناء مستخلص بعينه عند تعديله */
  function executedQtyByItem(state, projectId, excludeBillingId) {
    const map = {};
    for (const b of state.billings || []) {
      if (b.kind !== 'client_cert' || b.projectId !== projectId) continue;
      if (b.status === 'rejected' || b.id === excludeBillingId) continue;
      for (const l of b.certLines || []) {
        if (!l.boqItemId) continue;
        map[l.boqItemId] = qtyRound((map[l.boqItemId] || 0) + qtyRound(l.currentQty));
      }
    }
    return map;
  }
  /* تقدم المقايسة: منفذ ومتبقي كمية وقيمة لكل بند وللمقايسة كلها */
  function boqProgress(state, projectId, excludeBillingId) {
    const executed = executedQtyByItem(state, projectId, excludeBillingId || null);
    let totValue = 0, execValue = 0;
    const rows = effectiveBoqItems(state, projectId).map(r => {
      const ex = qtyRound(executed[r.id] || 0);
      const exValue = boqExecutedValue(r, ex);
      const remQty = qtyRound(r.quantity - ex);
      const remValue = money(r.total - exValue);
      totValue += toPiasters(r.total); execValue += toPiasters(exValue);
      return Object.assign({}, r, {
        executedQty: ex, executedValue: exValue,
        remainingQty: remQty, remainingValue: remValue,
        pct: r.quantity > 0 ? Math.round(ex / r.quantity * 1000) / 10 : 0
      });
    });
    return {
      rows, totalValue: fromPiasters(totValue),
      executedValue: fromPiasters(execValue),
      remainingValue: fromPiasters(totValue - execValue),
      pct: totValue > 0 ? Math.round(execValue / totValue * 1000) / 10 : 0
    };
  }
  /* حساب مستخلص من بنوده: قيمة حالية لكل بند وإجمالي المستخلص */
  function certLinesValue(lines) {
    let total = 0;
    const rows = (lines || []).map(l => {
      const value = money(qtyRound(l.currentQty) * (Number(l.unitPrice) || 0));
      total += toPiasters(value);
      return Object.assign({}, l, { value });
    });
    return { rows, total: fromPiasters(total) };
  }

  /* ---------- 3) أوامر التغيير ---------- */
  function validateChangeOrder(state, co) {
    if (!co || typeof co !== 'object') return 'بيانات أمر التغيير مش صحيحة';
    const limitErr = validateInputLimits(co);
    if (limitErr) return limitErr;
    if (!co.projectId || !byId(state.projects, co.projectId)) return 'اختار المشروع الأول';
    if (!['draft', 'approved', 'rejected'].includes(co.status || 'draft'))
      return 'حالة أمر التغيير مش صحيحة (مسودة / معتمد / مرفوض)';
    if (co.date && !isDateStr(String(co.date).slice(0, 10))) return 'اكتب تاريخ صحيح لأمر التغيير';
    if (!Array.isArray(co.lines) || !co.lines.length)
      return 'أمر التغيير محتاج سطر واحد على الأقل (بند زيادة أو نقص)';
    const eff = {};
    effectiveBoqItems(state, co.projectId).forEach(r => { eff[r.id] = r; });
    // عند اعتماد أمر موجود، كمياته الحالية مش داخلة في الفعلية لو كان مسودة،
    // ولو كان معتمد أصلًا فهي داخلة — بنحسب الحد الأدنى من غيره
    for (const l of co.lines) {
      const dq = Number(l.deltaQty);
      if (!Number.isFinite(dq) || dq === 0) return 'في سطر في أمر التغيير كميته صفر — اكتب كمية الزيادة أو النقص';
      const price = Number(l.unitPrice);
      if (!Number.isFinite(price) || price < 0) return 'في سطر في أمر التغيير سعر وحدته مش صحيح';
      if (l.boqItemId) {
        const base = baseBoqItems(state, co.projectId).find(b => b.id === l.boqItemId);
        if (!base) return 'في سطر في أمر التغيير بيشير لبند مقايسة مش موجود في المشروع ده';
      } else if (!String(l.description || '').trim()) {
        return 'البند الجديد في أمر التغيير محتاج وصف';
      } else if (dq < 0) {
        return 'البند الجديد ما ينفعش يكون بالنقص — النقص بيكون من بند موجود في المقايسة';
      }
    }
    const existingCo = co.id
      ? (state.changeOrders || []).find(c => c.id === co.id) : null;
    if (existingCo && existingCo.status === 'approved' &&
        co.status !== 'approved') {
      const coBoqIds = new Set((existingCo.lines || [])
        .map((l, i) => l.boqItemId ? null : 'co:' + existingCo.id + ':' + i)
        .filter(Boolean));
      const linkedExpense = coBoqIds.size && (
        (state.transactions || []).some(t => !t.cancelled &&
          (t.allocations || []).some(a => coBoqIds.has(a.boqItemId))) ||
        (state.billings || []).some(b => coBoqIds.has(b.boqItemId)) ||
        (state.labor || []).some(r => coBoqIds.has(r.boqItemId)) ||
        (state.stockMoves || []).some(m => coBoqIds.has(m.boqItemId)) ||
        (state.purchaseRequests || []).some(r =>
          (r.lines || []).some(l => coBoqIds.has(l.boqItemId))));
      if (linkedExpense)
        return 'أمر التغيير ده بنوده مربوطة بمصروف أو مستخلص أو يومية أو مخزن أو طلب شراء — ما ينفعش تلغي اعتماده عشان التكلفة الموزعة ما تختفيش. شيل الربط من مصدره الأول لو لازم';
    }
    if (co.status === 'approved') {
      if (!String(co.approvedBy || '').trim())
        return 'أمر التغيير المعتمد محتاج اسم مين اعتمده (اعتماد من)';
      // بعد الاعتماد كمية أي بند ما تنزلش عن المنفذ فعليًا ولا عن صفر
      const stateAfter = Object.assign({}, state, {
        changeOrders: (state.changeOrders || []).filter(c => c.id !== co.id).concat([co])
      });
      const executed = executedQtyByItem(state, co.projectId, null);
      for (const r of effectiveBoqItems(stateAfter, co.projectId)) {
        if (r.quantity < -0.0005)
          return 'اعتماد الأمر ده هيخلي كمية بند «' + r.description + '» بالسالب — راجع كمية النقص';
        if (r.quantity < (executed[r.id] || 0) - 0.0005)
          return 'اعتماد الأمر ده هيقلّل بند «' + r.description + '» عن اللي اتنفذ فعليًا (' +
            (executed[r.id] || 0) + ') — ما ينفعش';
      }
    }
    return null;
  }

  /* ---------- 4) الاحتجازات واستردادها والضمانات ---------- */
  /* الاحتجاز من نسبة على المشروع/المستخلص أو مبلغ مكتوب */
  function retentionAmountOf(gross, pct, amount) {
    const p = Number(pct);
    if (Number.isFinite(p) && p > 0) return money(toPiasters(gross) * p / 10000);
    return money(amount || 0);
  }
  /* كشف الاحتجاز: محتجَز ومسترد وباقي — للعميل (لينا) وللمقاول (علينا) */
  function retentionSummary(state, sel) {
    sel = sel || {};
    const out = {
      client: { held: 0, released: 0, remaining: 0 },
      contractor: { held: 0, released: 0, remaining: 0 }
    };
    for (const b of state.billings || []) {
      if (b.status === 'rejected') continue;
      if (sel.projectId && b.projectId !== sel.projectId) continue;
      if (sel.partyId && b.partyId !== sel.partyId) continue;
      const ret = toPiasters(b.retention || 0);
      if (!ret) continue;
      out[b.kind === 'client_cert' ? 'client' : 'contractor'].held += ret;
    }
    for (const r of state.retentionReleases || []) {
      if (sel.projectId && r.projectId !== sel.projectId) continue;
      if (sel.partyId && r.partyId !== sel.partyId) continue;
      // الاسترداد الملغي بسنده ما يتحسبش
      if (r.txId && !(state.transactions || []).some(t => t.id === r.txId && !t.cancelled)) continue;
      out[r.direction === 'client' ? 'client' : 'contractor'].released += toPiasters(r.amount);
    }
    for (const k of Object.keys(out)) {
      const held = out[k].held, released = out[k].released;
      out[k] = {
        held: fromPiasters(held), released: fromPiasters(released),
        remaining: fromPiasters(held - released)
      };
    }
    return out;
  }
  /* الاحتجاز المتبقي لمستخلص بعينه: الاستردادات على نفس الجهة
   * والمشروع (أو بلا مشروع) تتوزع على المستخلصات الأقدم أولًا،
   * فلا يُحسب استرداد واحد على مستخلصين. */
  function retentionRemainingForBilling(state, billing) {
    if (!billing || billing.status === 'rejected') return 0;
    const held = toPiasters(billing.retention || 0);
    if (!held) return 0;
    const direction = billing.kind === 'client_cert' ? 'client' : 'contractor';
    let released = 0;
    for (const r of state.retentionReleases || []) {
      if ((r.direction === 'client' ? 'client' : 'contractor') !== direction)
        continue;
      if (r.partyId !== billing.partyId) continue;
      if (r.projectId && billing.projectId &&
          r.projectId !== billing.projectId) continue;
      if (r.txId && !(state.transactions || [])
          .some(t => t.id === r.txId && !t.cancelled)) continue;
      released += toPiasters(r.amount);
    }
    const peers = (state.billings || [])
      .filter(b => b.status !== 'rejected' &&
        (b.kind === 'client_cert' ? 'client' : 'contractor') === direction &&
        b.partyId === billing.partyId &&
        (!b.projectId || !billing.projectId ||
          b.projectId === billing.projectId) &&
        toPiasters(b.retention || 0) > 0)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) ||
        String(a.id || '').localeCompare(String(b.id || '')));
    for (const b of peers) {
      const bHeld = toPiasters(b.retention || 0);
      const applied = Math.min(bHeld, Math.max(0, released));
      if (b.id === billing.id) return fromPiasters(bHeld - applied);
      released -= applied;
    }
    return fromPiasters(held);
  }
  /* استرداد احتجاز بحركة فعلية: سند قبض من العميل / صرف للمقاول.
   * التوزيعة من غير billingId عشان «المدفوع من المستخلص» ما يتلخبطش
   * (الصافي أصلًا من غير الاحتجاز)، والربط بـsourceRef. */
  function buildRetentionRelease(state, data) {
    data = data || {};
    const direction = data.direction === 'contractor' ? 'contractor' : 'client';
    const amount = money(data.amount);
    if (!(amount > 0)) return { error: 'اكتب مبلغ الاسترداد (أكبر من صفر)' };
    if (!data.partyId || !byId(state.parties, data.partyId))
      return { error: direction === 'client' ? 'اختار العميل اللي هنسترد منه' : 'اختار المقاول اللي هنرد له الاحتجاز' };
    if (data.projectId && !byId(state.projects, data.projectId)) return { error: 'المشروع المختار مش موجود' };
    const accErr = postingAccountError(state, data.accountId);
    if (accErr) return { error: accErr };
    const sum = retentionSummary(state, { projectId: data.projectId || null, partyId: data.partyId });
    const remaining = sum[direction].remaining;
    if (toPiasters(amount) > toPiasters(remaining))
      return { error: 'مبلغ الاسترداد أكبر من الاحتجاز الباقي (' + fmt(remaining) + ' جنيه) — راجع الرقم' };
    const date = postingDate(data);
    const party = byId(state.parties, data.partyId);
    const tx = {
      date, kind: direction === 'client' ? 'receipt' : 'payment',
      description: (direction === 'client' ? 'استرداد احتجاز ضمان من ' : 'رد احتجاز ضمان لـ') +
        (party ? party.name : '') + (data.notes ? ' — ' + data.notes : ''),
      responsible: data.responsible || '', category: 'احتجازات',
      lines: [{ accountId: data.accountId, method: defaultMethodForPlace(accountPlace(byId(state.accounts, data.accountId)), data.method), amount, ref: '' }],
      allocations: [{ partyId: data.partyId, projectId: data.projectId || null,
        billingId: null, category: 'استرداد احتجاز', amount }],
      sourceRef: { type: 'retentionRelease', id: data.id || null },
      cancelled: false
    };
    const verr = validateVoucher(tx, state, { allowOrphanSourceRef: true, allowArchivedRefs: true });
    if (verr) return { error: verr };
    const release = {
      id: data.id || null, direction, partyId: data.partyId,
      projectId: data.projectId || null, billingId: data.billingId || null,
      amount, date, accountId: data.accountId, notes: data.notes || '',
      kind: data.kind || 'partial' // partial = دفعة، final = عند التسليم
    };
    return { tx, release };
  }

  /* ---------- 5) مستخلصات مقاولين الباطن ---------- */
  /* قيمة مستخلص الباطن: بنود، أو نسبة إنجاز تراكمية من قيمة
   * تعاقد الباطن ناقص اللي اتعمل قبل كده، أو مبلغ إجمالي مباشر */
  function subcontractorGross(state, item) {
    if (Array.isArray(item.certLines) && item.certLines.length)
      return certLinesValue(item.certLines).total;
    const pct = Number(item.progressPct);
    const contract = Number(item.subContractValue);
    if (Number.isFinite(pct) && pct > 0 && Number.isFinite(contract) && contract > 0) {
      const cumulative = money(toPiasters(contract) * pct / 10000);
      let previous = 0;
      for (const b of state.billings || []) {
        if (b.id === item.id || b.kind !== 'contractor_cert') continue;
        if (b.partyId !== item.partyId || b.projectId !== item.projectId) continue;
        if (b.status === 'rejected') continue;
        previous += toPiasters(b.gross || 0);
      }
      return money(cumulative - fromPiasters(previous));
    }
    return money(item.gross || 0);
  }
  /* كشف مقاول باطن: مستخلصاته وخصوماته ومدفوعه (من السندات) واحتجازه */
  function subcontractorStatement(state, partyId, projectId) {
    const rows = (state.billings || [])
      .filter(b => b.kind === 'contractor_cert' && b.partyId === partyId &&
        (!projectId || b.projectId === projectId) && b.status !== 'rejected')
      .slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map(b => ({
        billing: b, gross: money(b.gross), retention: money(b.retention),
        penalty: money(b.penalty), materialsDeduction: money(b.materialsDeduction),
        taxWithheld: money(b.taxWithheld), vat: money(b.vat),
        net: billingNetOf(b), paid: billingPaid(state, b),
        remaining: billingRemaining(state, b),
        progressPct: b.progressPct != null ? Number(b.progressPct) : null
      }));
    const sum = (f) => fromPiasters(rows.reduce((s, r) => s + toPiasters(r[f]), 0));
    const ret = retentionSummary(state, { partyId, projectId: projectId || null }).contractor;
    return {
      rows, gross: sum('gross'), net: sum('net'), paid: sum('paid'),
      remaining: sum('remaining'), penalty: sum('penalty'),
      materialsDeduction: sum('materialsDeduction'),
      retentionHeld: ret.held, retentionReleased: ret.released,
      retentionRemaining: ret.remaining,
      balance: partyBalance(state, partyId)
    };
  }

  /* ---------- تحقق وتجهيز السلفة والشيك (v26) ---------- */
  const asOptions = (state, item, arg, table) => {
    let options = {};
    if (arg && typeof arg === 'object') {
      if (arg.existing || arg.allowLegacy !== undefined ||
          arg.allowClosedPeriod !== undefined || arg.allowArchivedRefs !== undefined ||
          arg.allowSettledStatus !== undefined)
        options = arg;
      else options = { existing: arg };
    }
    if (!options.existing && item && item.id && state && table)
      options.existing = byId(state[table], item.id);
    return options;
  };
  function refActiveError(state, table, id, label, existingId, options) {
    if (!id) return null;
    const rec = byId(state && state[table], id);
    if (!rec) return label + ' المختار مش موجود';
    if (options && options.allowArchivedRefs) return null;
    if (existingId && existingId === id) return null;
    if (table === 'accounts' && rec.active === false)
      return 'حساب «' + (rec.name || '') + '» موقوف — اختار حساب شغال';
    if (isArchived(rec))
      return label + ' «' + (rec.name || rec.number || '') +
        '» مؤرشف — استعده الأول أو اختار غيره';
    return null;
  }
  function validateAdvance(state, item, arg) {
    if (!item || typeof item !== 'object') return 'بيانات السلفة مش صحيحة';
    const options = asOptions(state, item, arg, 'advances');
    const existing = options.existing || null;
    const limitErr = validateInputLimits(item, { existing });
    if (limitErr) return limitErr;
    if (!item.partyId) return 'اختار الشخص اللي أخد السلفة / العهدة الأول';
    let err = refActiveError(state, 'parties', item.partyId, 'الشخص',
      existing && existing.partyId, options);
    if (err) return err;
    err = refActiveError(state, 'projects', item.projectId, 'المشروع',
      existing && existing.projectId, options);
    if (err) return err;
    if (!isDateStr(String(item.date || '').slice(0, 10)))
      return 'اكتب تاريخ صحيح للسلفة';
    if (item.dueDate && !isDateStr(String(item.dueDate).slice(0, 10)))
      return 'تاريخ تسوية السلفة مش صحيح';
    const amount = Number(item.amount);
    if (!Number.isFinite(amount) || amount <= 0)
      return 'مبلغ السلفة لازم يكون أكبر من صفر';
    const cashPosted = item.cashPosted === true;
    const legacy = item.legacyAdvance === true;
    if (cashPosted && legacy)
      return 'السلفة يا جديدة من حساب يا قديمة افتتاحية — ما ينفعش الاتنين';
    if (!existing && !cashPosted && !legacy && !options.allowLegacy)
      return 'اختار الخزينة / البنك اللي السلفة طلعت منه، أو علّمها سلفة قديمة لو دي عهدة من قبل البرنامج';
    if (cashPosted) {
      if (!item.accountId)
        return 'اختار الخزينة / البنك اللي السلفة طلعت منه الأول';
      err = refActiveError(state, 'accounts', item.accountId, 'الحساب',
        existing && existing.accountId, options);
      if (err) return err;
      const acc = byId(state.accounts, item.accountId);
      if (acc && acc.type === 'check')
        return 'السلفة ما تطلعش من حساب شيكات تحت التحصيل — اختار خزينة / بنك / محفظة';
    } else if (item.accountId) {
      err = refActiveError(state, 'accounts', item.accountId, 'الحساب',
        existing && existing.accountId, options);
      if (err) return err;
    }
    if (existing && advanceCashPosted(existing) && !cashPosted && !options.allowLegacy)
      return 'السلفة دي طلعت من حسابها فعلًا — ما ينفعش تتحول لقديمة وترجع الفلوس للخزينة على الورق. عدّل تسوياتها أو احذفها واعملها من الأول';
    const settlements = item.settlements === undefined ? []
      : item.settlements;
    if (!Array.isArray(settlements)) return 'تسويات السلفة مش صحيحة';
    const seenIds = new Set();
    let settledTotal = 0;
    const deductionByBilling = {};
    for (const st of settlements) {
      if (!st || typeof st !== 'object') return 'في تسوية سلفة مش صحيحة';
      if (!st.id || typeof st.id !== 'string')
        return 'في تسوية سلفة من غير معرف — احفظها من شاشة التسويات';
      if (seenIds.has(st.id)) return 'في تسوية سلفة مكررة بنفس المعرف';
      seenIds.add(st.id);
      if (!ADVANCE_SETTLEMENT_TYPES.includes(st.type))
        return 'نوع تسوية السلفة مش معروف (مصروف / رد نقدي / خصم من مستحق)';
      if (!isDateStr(String(st.date || '').slice(0, 10)))
        return 'اكتب تاريخ صحيح لكل تسوية سلفة';
      const samt = Number(st.amount);
      if (!Number.isFinite(samt) || samt <= 0)
        return 'مبلغ تسوية السلفة لازم يكون أكبر من صفر';
      if (!st.legacySettlement && String(st.date).slice(0, 10) <
          String(item.date || '').slice(0, 10))
        return 'تاريخ تسوية السلفة قبل تاريخ صرف السلفة نفسها — راجع التاريخ عشان العهدة ما تتسواش قبل ما تتاخد';
      if (st.laborId) {
        const labor = byId(state.labor, st.laborId);
        if (!labor) return 'يومية العمال المرتبطة بتسوية السلفة مش موجودة';
        if (labor.workerId && labor.workerId !== item.partyId)
          return 'يومية العمال المرتبطة بالتسوية تبع عامل تاني';
        if (st.type !== 'deduction')
          return 'ربط التسوية بيومية عمال يكون في الخصم من المستحق بس';
      }
      settledTotal += toPiasters(samt);
      const existingSt = existing
        ? advanceSettlementsRaw(existing).find(x => x.id === st.id) : null;
      if (st.type === 'cash_return' && !st.legacySettlement) {
        const accId = st.accountId || item.accountId;
        if (!accId) return 'اختار الحساب اللي الرد النقدي رجع له';
        err = refActiveError(state, 'accounts', accId, 'حساب الرد النقدي',
          existingSt && (existingSt.accountId || existing.accountId), options);
        if (err) return err;
      }
      const projectId = st.projectId || item.projectId;
      if (st.type === 'expense' && !projectId && !st.category)
        return 'تسوية المصروف محتاجة مشروع أو بند مصروف عشان التكلفة ما تضيعش';
      err = refActiveError(state, 'projects', st.projectId, 'مشروع التسوية',
        existingSt && existingSt.projectId, options);
      if (err) return err;
      if (st.budgetItemId) {
        const budget = byId(state.budgets, st.budgetItemId);
        if (!budget) return 'بند الخطة في تسوية السلفة مش موجود';
        if (projectId && budget.projectId !== projectId)
          return 'بند الخطة في التسوية مش تبع مشروعها';
      }
      if (st.billingId) {
        if (st.type !== 'deduction')
          return 'ربط التسوية بمستخلص يكون في الخصم من المستحق بس';
        const billing = byId(state.billings, st.billingId);
        if (!billing) return 'المستخلص المرتبط بتسوية الخصم مش موجود';
        if (billing.status === 'rejected' || isArchived(billing))
          return 'المستخلص المرتبط بتسوية الخصم مرفوض أو مؤرشف';
        if (billing.kind === 'client_cert')
          return 'خصم العهدة يكون من مستحق مقاول / مورد، مش من مستخلص عميل';
        if (billing.partyId && billing.partyId !== item.partyId)
          return 'المستخلص المرتبط بالخصم تبع جهة تانية غير صاحب العهدة';
        if (billing.projectId && projectId && billing.projectId !== projectId)
          return 'المستخلص المرتبط بالخصم على مشروع تاني غير مشروع التسوية';
        deductionByBilling[st.billingId] =
          (deductionByBilling[st.billingId] || 0) + toPiasters(samt);
      }
    }
    if (settledTotal > toPiasters(amount))
      return 'مجموع تسويات السلفة (' + fmt(fromPiasters(settledTotal)) +
        ' جنيه) أكبر من مبلغ السلفة نفسها (' + fmt(amount) + ' جنيه)';
    if (item.settled !== undefined && item.settled !== true &&
        Number.isFinite(Number(item.settled)) &&
        toPiasters(item.settled) !== settledTotal && settlements.length)
      return 'رقم التسوية مش قد مجموع التسويات — احفظ من شاشة التسويات عشان الأرقام تفضل مترابطة';
    for (const billingId of Object.keys(deductionByBilling)) {
      const billing = byId(state.billings, billingId);
      const net = Math.max(0, toPiasters(billingNetOf(billing)));
      let otherDeduction = 0;
      for (const adv of state.advances || []) {
        if (existing && adv.id === existing.id) continue;
        if (item.id && adv.id === item.id) continue;
        otherDeduction += settlementPiasters(adv, 'deduction',
          { nonLegacy: true, billingId });
      }
      const pool = billingPoolAllocationDetails(state, {
        excludeSettlementIds: settlements.map(st => st.id).filter(Boolean)
      }).allocated.get(billingId) || 0;
      const paidElsewhere = billingBaselinePiasters(state, billing) +
        billingAllocationsPiasters(state, billingId) + otherDeduction +
        billingSupplierReturnPiasters(state, billingId) + pool;
      if (paidElsewhere + deductionByBilling[billingId] > net)
        return 'خصم العهدة أكبر من متبقي المستخلص المرتبط (' +
          fmt(fromPiasters(Math.max(0, net - paidElsewhere))) + ' جنيه)';
    }
    if (!options.allowClosedPeriod) {
      if (!existing) {
        err = periodCloseError(state, item.date, 'تسجيل سلفة');
        if (err) return err;
        for (const st of settlements) {
          if (st.legacySettlement) continue;
          err = periodCloseError(state, st.date, 'تسجيل تسوية سلفة');
          if (err) return err;
        }
      } else {
        const financialChanged =
          toPiasters(existing.amount) !== toPiasters(amount) ||
          advanceCashPosted(existing) !== cashPosted ||
          (existing.accountId || null) !== (item.accountId || null) ||
          String(existing.date || '') !== String(item.date || '');
        if (financialChanged) {
          err = periodChangeError(state, existing.date, item.date, 'تعديل سلفة');
          if (err) return err;
        }
        const oldById = {};
        for (const st of advanceSettlementsRaw(existing)) oldById[st.id] = st;
        for (const st of settlements) {
          const old = oldById[st.id];
          const changedSt = !old || toPiasters(old.amount) !== toPiasters(st.amount) ||
            old.type !== st.type || String(old.date || '') !== String(st.date || '') ||
            (old.accountId || null) !== (st.accountId || null) ||
            (old.billingId || null) !== (st.billingId || null);
          if (changedSt && !st.legacySettlement) {
            err = periodChangeError(state, old && old.date, st.date,
              'تعديل تسوية سلفة');
            if (err) return err;
          }
          delete oldById[st.id];
        }
        for (const old of Object.values(oldById)) {
          if (old.legacySettlement) continue;
          err = periodCloseError(state, old.date, 'حذف تسوية سلفة');
          if (err) return err;
        }
      }
    }
    return null;
  }
  /* تجهيز سلفة للحفظ: افتراضات النموذج الجديد وتطبيع التسويات
   * ومزامنة settled، أو {error} بلغة بسيطة. */
  function prepareAdvance(state, raw, arg) {
    const item = Object.assign({}, raw || {});
    const options = asOptions(state, item, arg, 'advances');
    const existing = options.existing || null;
    if (existing) {
      if (item.cashPosted === undefined) item.cashPosted = existing.cashPosted;
      if (item.legacyAdvance === undefined) item.legacyAdvance = existing.legacyAdvance;
      if (item.accountId === undefined) item.accountId = existing.accountId;
      if (item.paymentMethod === undefined) item.paymentMethod = existing.paymentMethod;
      if (item.settlements === undefined &&
          advanceSettlementsRaw(existing).length) {
        if (item.settled !== undefined && Number(item.settled) <
            settledValue(existing) - 0.004)
          return { error: 'تقليل تسوية السلفة يكون من شاشة التسويات عشان نوع كل تسوية يفضل معروف' };
        item.settlements = advanceSettlementsRaw(existing)
          .map(st => Object.assign({}, st));
      }
    } else {
      if (item.cashPosted === undefined && item.accountId) {
        item.cashPosted = true;
        if (item.legacyAdvance === undefined) item.legacyAdvance = false;
      }
      if (options.allowLegacy && item.cashPosted === undefined) {
        item.cashPosted = false;
        item.legacyAdvance = true;
      }
      /* النية قبل التطبيع: سلفة جديدة بلا حساب وبلا تعليم صريح
       * أنها قديمة لا تتحول لقديمة بصمت. */
      if (!item.accountId && item.cashPosted !== true &&
          item.legacyAdvance !== true && !options.allowLegacy)
        return { error: 'اختار الخزينة / البنك اللي السلفة طلعت منه، أو علّمها سلفة قديمة لو دي عهدة من قبل البرنامج' };
    }
    item.date = String(item.date || '').slice(0, 10);
    item.dueDate = item.dueDate ? String(item.dueDate).slice(0, 10) : null;
    if (Array.isArray(item.settlements)) {
      item.settlements = item.settlements.map((st, i) => {
        const out = Object.assign({}, st);
        if (!out.id) out.id = (item.id || 'advance') + ':settlement-' + (i + 1) +
          '-' + String(out.date || item.date || '').replace(/-/g, '');
        if (out.type === 'expense' && out.budgetItemId && !out.category) {
          const budget = byId(state.budgets, out.budgetItemId);
          if (budget) out.category = budget.category;
        }
        return out;
      });
    }
    normalizeAdvance(item);
    const err = validateAdvance(state, item, options);
    if (err) return { error: err };
    return { item };
  }
  /* إضافة تسوية واحدة لسلفة موجودة مع كل التحققات */
  function addAdvanceSettlement(state, advance, settlement, arg) {
    if (!advance) return { error: 'السلفة مش موجودة' };
    const raw = Object.assign({}, advance, {
      settlements: advanceSettlementsRaw(advance)
        .map(st => Object.assign({}, st)).concat([Object.assign({}, settlement || {})]),
      settled: undefined
    });
    delete raw.settled;
    return prepareAdvance(state, raw, arg || { existing: advance });
  }

  const CHECK_STATUS = ['pending', 'issued', 'deposited', 'under_collection',
    'cleared', 'paid', 'cashed', 'bounced', 'cancelled'];
  function validateCheck(state, item, arg) {
    if (!item || typeof item !== 'object') return 'بيانات الشيك مش صحيحة';
    const options = asOptions(state, item, arg, 'checks');
    const existing = options.existing || null;
    const limitErr = validateInputLimits(item, { existing });
    if (limitErr) return limitErr;
    if (!['in', 'out'].includes(item.direction))
      return 'اتجاه الشيك مش معروف (وارد / صادر)';
    if (!(Number(item.amount) > 0) || !Number.isFinite(Number(item.amount)))
      return 'مبلغ الشيك لازم يكون أكبر من صفر';
    if (item.status && !CHECK_STATUS.includes(item.status))
      return 'حالة الشيك مش معروفة';
    for (const f of ['issueDate', 'dueDate']) {
      if (item[f] && !isDateStr(String(item[f]).slice(0, 10)))
        return 'تاريخ الشيك مش صحيح';
    }
    let err = refActiveError(state, 'parties', item.partyId, 'جهة الشيك',
      existing && existing.partyId, options);
    if (err) return err;
    err = refActiveError(state, 'projects', item.projectId, 'مشروع الشيك',
      existing && existing.projectId, options);
    if (err) return err;
    err = refActiveError(state, 'accounts', item.accountId, 'حساب الشيك',
      existing && existing.accountId, options);
    if (err) return err;
    if (item.billingId) {
      const billing = byId(state.billings, item.billingId);
      if (!billing) return 'المستخلص / الفاتورة المرتبطة بالشيك مش موجودة';
      const sameBilling = existing && existing.billingId === item.billingId;
      if (!sameBilling && (billing.status === 'rejected' || isArchived(billing)))
        return 'المستخلص / الفاتورة المرتبطة بالشيك مرفوضة أو مؤرشفة';
      if (item.direction === 'in' && billing.kind !== 'client_cert')
        return 'الشيك الوارد يتربط بمستخلص عميل بس';
      if (item.direction === 'out' && billing.kind === 'client_cert')
        return 'الشيك الصادر يتربط بفاتورة مورد أو مستخلص مقاول بس';
      if (item.partyId && billing.partyId && item.partyId !== billing.partyId) {
        const bp = byId(state.parties, billing.partyId);
        return 'المستخلص المرتبط بالشيك تبع «' + ((bp && bp.name) || '') +
          '» — جهة الشيك لازم تكون نفس الجهة';
      }
      if (item.projectId && billing.projectId &&
          item.projectId !== billing.projectId) {
        const bp = byId(state.projects, billing.projectId);
        return 'المستخلص المرتبط بالشيك على مشروع «' + ((bp && bp.name) || '') +
          '» — مشروع الشيك لازم يكون نفس المشروع';
      }
    }
    if (existing && isPosted(state, 'check', existing.id)) {
      const perr = postedEditError(state, 'checks', existing, item);
      if (perr) return perr;
    }
    if (!options.allowSettledStatus &&
        ['cleared', 'paid', 'cashed'].includes(item.status) &&
        !isPosted(state, 'check', item.id))
      return 'الشيك ما يبقاش «اتصرف» من الحالة بس — رحّله بزر الترحيل عشان الفلوس تتحرك فعلًا في الخزينة / البنك وكشف الجهة';
    return null;
  }
  function prepareCheck(state, raw, arg) {
    const item = Object.assign({}, raw || {});
    const options = asOptions(state, item, arg, 'checks');
    item.amount = money(item.amount);
    item.issueDate = item.issueDate ? String(item.issueDate).slice(0, 10) : null;
    item.dueDate = item.dueDate ? String(item.dueDate).slice(0, 10) : null;
    normalizeCheck(state, item);
    const err = validateCheck(state, item, options);
    if (err) return { error: err };
    return { item };
  }

  /* ---------- حساب وتحقق المستخلص كله (عميل/باطن/مورد) ----------
   * بيرجع {item} بعد حساب الإجمالي والاحتجاز والصافي من البنود
   * والخصومات، أو {error} بلغة بسيطة. المستخلص القديم بمبلغ
   * إجمالي من غير بنود يفضل شغال زي ما هو. */
  function prepareBilling(state, raw, arg) {
    const item = Object.assign({}, raw || {});
    const options = asOptions(state, item, arg, 'billings');
    const existing = options.existing || null;
    if (!['client_cert', 'contractor_cert', 'supplier_invoice'].includes(item.kind))
      return { error: 'نوع المستخلص / الفاتورة مش معروف' };
    if (item.status !== undefined && item.status !== null && item.status !== '' &&
        !['open', 'partial', 'paid', 'approved', 'rejected'].includes(item.status))
      return { error: 'حالة المستخلص / الفاتورة مش معروفة' };
    const limitErr = validateInputLimits(item, { existing });
    if (limitErr) return { error: limitErr };
    if (!item.partyId || !byId(state.parties, item.partyId)) return { error: 'اختار الجهة الأول' };
    let refErr = refActiveError(state, 'parties', item.partyId, 'الجهة',
      existing && existing.partyId, options);
    if (refErr) return { error: refErr };
    if (item.projectId && !byId(state.projects, item.projectId)) return { error: 'المشروع المختار مش موجود' };
    refErr = refActiveError(state, 'projects', item.projectId, 'المشروع',
      existing && existing.projectId, options);
    if (refErr) return { error: refErr };
    if (item.boqItemId) {
      if (item.kind !== 'contractor_cert')
        return { error: 'ربط المصروف ببند مقايسة من مستخلص مقاول الباطن بس' };
      const boqErr = boqItemRefError(state, item.projectId,
        item.boqItemId, 'بند مقايسة مستخلص المقاول');
      if (boqErr) return { error: boqErr };
    } else item.boqItemId = null;
    if (!isDateStr(String(item.date || '').slice(0, 10))) return { error: 'اكتب تاريخ صحيح للمستخلص' };
    item.date = String(item.date).slice(0, 10);
    if (item.dueDate && !isDateStr(String(item.dueDate).slice(0, 10)))
      return { error: 'تاريخ استحقاق المستخلص مش صحيح' };
    item.dueDate = item.dueDate ? String(item.dueDate).slice(0, 10) : null;
    /* baseline ثابت لا يضيع بتعديل النموذج: من السجل الحالي أولًا،
     * ومعاه أي مدفوع مخزن زيادة عن مصادره (إصلاح 26.0.4) حتى لو
     * التطبيع لسه ما وصلش للسجل ده. */
    if (item.legacyPaidBaseline === undefined || item.legacyPaidBaseline === null) {
      if (existing) {
        let baseline = billingBaselinePiasters(state, existing);
        const storedPaid = Number(existing.paid);
        if (Number.isFinite(storedPaid) && storedPaid > 0) {
          const components = billingAllocationsPiasters(state, existing.id) +
            billingDeductionPiasters(state, existing.id) +
            billingSupplierReturnPiasters(state, existing.id) +
            billingPoolPiasters(state, existing);
          const excess = toPiasters(storedPaid) - baseline - components;
          if (excess > 0) baseline += excess;
        }
        item.legacyPaidBaseline = fromPiasters(baseline);
      } else {
        item.legacyPaidBaseline = Number(item.paid) > 0 ? money(item.paid) : 0;
      }
    }
    /* اسم baseline التاني يتزامن مع الأصل قبل التطبيع، فتصحيح
     * صريح في النموذج ما يرجعش برقم قديم من paidBaseline. */
    item.paidBaseline = item.legacyPaidBaseline;
    if (!(Number(item.legacyPaidBaseline) >= 0) ||
        !Number.isFinite(Number(item.legacyPaidBaseline)))
      return { error: 'المدفوع السابق للمستخلص مش صحيح' };
    item.legacyPaidBaseline = money(item.legacyPaidBaseline);
    for (const f of ['taxWithheld', 'vat', 'penalty', 'materialsDeduction']) {
      const n = Number(item[f] || 0);
      if (!Number.isFinite(n) || n < 0) return { error: 'في خصم أو ضريبة برقم مش صحيح — راجع الأرقام' };
      item[f] = money(n);
    }
    const retentionPctProvided = raw && raw.retentionPct !== undefined &&
      raw.retentionPct !== null && String(raw.retentionPct).trim() !== '';
    const pct = retentionPctProvided ? Number(raw.retentionPct) : 0;
    if (!Number.isFinite(pct) || pct < 0 || pct > 100)
      return { error: 'نسبة الاحتجاز لازم تكون بين صفر و100%' };
    item.retentionPct = pct;
    if (item.taxType !== undefined && item.taxType !== null && item.taxType !== '' &&
        !['vat', 'schedule', 'withholding', 'prepaid'].includes(item.taxType))
      return { error: 'نوع الضريبة مش معروف — اختار قيمة مضافة أو ضريبة جدول أو خصم أرباح تجارية وصناعية' };
    item.taxType = item.taxType || null;

    const lines = Array.isArray(item.certLines) ? item.certLines.filter(l => l &&
      (qtyRound(l.currentQty) !== 0 || String(l.description || '').trim())) : [];
    if (item.kind === 'client_cert' && lines.length) {
      if (!item.projectId) return { error: 'مستخلص العميل بالبنود محتاج مشروع عشان نجيب مقايسته' };
      const progress = boqProgress(state, item.projectId, item.id || null);
      const byBoq = {};
      progress.rows.forEach(r => { byBoq[r.id] = r; });
      for (const l of lines) {
        const row = byBoq[l.boqItemId];
        if (!row) return { error: 'في سطر في المستخلص بيشير لبند مش موجود في مقايسة المشروع' };
        const cur = qtyRound(l.currentQty);
        if (!(cur > 0)) return { error: 'كمية التنفيذ الحالية لبند «' + row.description + '» لازم تكون أكبر من صفر' };
        l.description = row.description; l.unit = row.unit;
        l.currentQty = cur;
        l.previousQty = row.executedQty;
        l.cumulativeQty = qtyRound(row.executedQty + cur);
        const layerValue = money(boqExecutedValue(row, l.cumulativeQty) -
          boqExecutedValue(row, row.executedQty));
        l.unitPrice = cur > 0 ? layerValue / cur : row.unitPrice;
        l.layerValue = layerValue;
        if (l.cumulativeQty > row.quantity + 0.0005)
          return { error: 'كمية بند «' + row.description + '» هتعدّي كمية المقايسة: المنفذ قبل كده ' +
            row.executedQty + ' + الحالي ' + cur + ' = ' + l.cumulativeQty +
            ' والمقايسة ' + row.quantity + ' ' + (row.unit || '') +
            ' بس. اعمل أمر تغيير معتمد بالزيادة الأول وبعدين اعمل المستخلص' };
      }
      item.certLines = certLinesValue(lines).rows;
      item.gross = certLinesValue(lines).total;
    } else if (item.kind === 'contractor_cert' && lines.length) {
      for (const l of lines) {
        if (!String(l.description || '').trim()) return { error: 'في بند في مستخلص المقاول من غير وصف' };
        if (!(qtyRound(l.currentQty) > 0)) return { error: 'كمية بند «' + l.description + '» لازم تكون أكبر من صفر' };
        if (!(Number(l.unitPrice) >= 0)) return { error: 'سعر وحدة بند «' + l.description + '» مش صحيح' };
        l.currentQty = qtyRound(l.currentQty); l.unitPrice = money(l.unitPrice);
      }
      item.certLines = certLinesValue(lines).rows;
      item.gross = certLinesValue(lines).total;
    } else {
      item.certLines = [];
      if (item.kind === 'contractor_cert' && Number(item.progressPct) > 0) {
        const pp = Number(item.progressPct);
        if (!(pp > 0) || pp > 100) return { error: 'نسبة الإنجاز لازم تكون بين صفر و100%' };
        if (!(Number(item.subContractValue) > 0))
          return { error: 'اكتب قيمة تعاقد مقاول الباطن عشان نحسب قيمة المستخلص من نسبة الإنجاز' };
        item.gross = subcontractorGross(state, item);
        if (item.gross < 0)
          return { error: 'نسبة الإنجاز دي أقل من اللي اتعمل في مستخلصات قبل كده — راجع النسبة' };
      } else {
        item.gross = money(item.gross || 0);
      }
    }
    if (!(item.gross >= 0)) return { error: 'قيمة المستخلص مش صحيحة' };
    /* الاحتجاز: النسبة المكتوبة صراحة تُحترم حتى لو صفر. لو
     * الخانة فاضية، مستخلص العميل/المقاول ياخد نسبة المشروع،
     * وفاتورة المورد ما تاخدهاش تلقائيًا. مبلغ احتجاز مكتوب
     * من غير نسبة يفضل مبلغًا ثابتًا. */
    const project = item.projectId ? byId(state.projects, item.projectId) : null;
    if (retentionPctProvided && pct > 0) {
      item.retentionPct = pct;
      item.retention = retentionAmountOf(item.gross, pct, 0);
    } else if (Number(item.retention || 0) > 0) {
      const ret = Number(item.retention || 0);
      if (!Number.isFinite(ret) || ret < 0) return { error: 'مبلغ الاحتجاز مش صحيح' };
      item.retentionPct = 0;
      item.retention = money(ret);
    } else if (item.kind !== 'supplier_invoice' &&
        Number(project && project.retentionPct || 0) > 0) {
      const effPct = Number(project.retentionPct);
      item.retentionPct = effPct;
      item.retention = retentionAmountOf(item.gross, effPct, 0);
    } else {
      item.retentionPct = 0;
      item.retention = 0;
    }
    item.net = money(item.gross - item.retention - item.taxWithheld -
      item.penalty - item.materialsDeduction + item.vat);
    const grossLimitErr = validateMoneyValue(item.gross, 'قيمة المستخلص');
    if (grossLimitErr) return { error: grossLimitErr };
    const netLimitErr = validateMoneyValue(item.net, 'صافي المستخلص',
      { allowNegative: true });
    if (netLimitErr) return { error: netLimitErr };
    if (item.net < 0)
      return { error: 'الصافي المستحق طالع بالسالب — الخصومات والاحتجاز أكبر من قيمة المستخلص. راجع الأرقام' };
    if (item.paid != null && (!Number.isFinite(Number(item.paid)) || Number(item.paid) < 0))
      return { error: 'المدفوع المخزّن للمستخلص مش صحيح' };
    /* لا تصغير للصافي تحت المدفوع الفعلي من كل مصادره، ولا رفض
     * مستخلص اتدفع منه، ولا حالة paid يدوية تخفي متبقيًا. */
    const paidUncapped = billingBaselinePiasters(state, item) +
      billingAllocationsPiasters(state, item.id) +
      billingDeductionPiasters(state, item.id) +
      billingSupplierReturnPiasters(state, item.id) +
      billingPoolPiasters(state, existing || item);
    if (toPiasters(item.net) < paidUncapped &&
        (!existing || toPiasters(item.net) < toPiasters(billingNetOf(existing))))
      return { error: 'صافي المستخلص (' + fmt(item.net) +
        ' جنيه) أقل من اللي اتدفع منه فعلًا (' +
        fmt(fromPiasters(paidUncapped)) +
        ' جنيه) — ما ينفعش تصغّره تحت المدفوع، إلغِ سندات السداد الأول لو الرقم غلط' };
    if (item.status === 'rejected' && paidUncapped > 0 &&
        (!existing || existing.status !== 'rejected'))
      return { error: 'المستخلص ده اتدفع منه فعلًا — ما ينفعش يترفض ويختفي من المستحقات. إلغِ سندات السداد الأول' };
    if (!options.allowClosedPeriod) {
      const financialChanged = !existing ||
        toPiasters(billingNetOf(existing)) !== toPiasters(item.net) ||
        toPiasters(existing.gross || 0) !== toPiasters(item.gross || 0) ||
        (existing.partyId || null) !== (item.partyId || null) ||
        (existing.projectId || null) !== (item.projectId || null) ||
        existing.kind !== item.kind ||
        String(existing.date || '') !== String(item.date || '');
      if (financialChanged) {
        const perr = existing
          ? periodChangeError(state, existing.date, item.date,
              'تعديل مستخلص / فاتورة')
          : periodCloseError(state, item.date, 'تسجيل مستخلص / فاتورة');
        if (perr) return { error: perr };
      }
    }
    normalizeBilling(state, item);
    return { item };
  }

  /* قيود السلفة في وضع المحاسب (مشتقة، متوازنة دائمًا):
   * صرف عهدة جديدة مدين سلف وعهد دائن الخزينة/البنك؛ رد نقدي
   * عكسه؛ مصروف مدين تكلفة مشروع/مصروفات إدارية دائن عهد؛ خصم
   * مدين حساب الجهة (مقاولين/موردين/عملاء) دائن عهد. السلفة
   * القديمة وتسويتها القديمة بلا قيد رجعي حتى لا يتغير ميزان
   * v25، وتسوياتها الجديدة بعد v26 لها قيودها. */
  /* جزء خصم السلفة الذي يقابل يومية عمال مستحقة لسه ما اترحّلتش:
   * يقفل الأجور المستحقة 2060 بدل ما يعد التكلفة مرتين. بعد
   * ترحيل اليومية يرجع الخصم لتكلفة المشروع مع صافي السند. */
  function deductionAccrualMatchedPiasters(state, targetAdv, targetSt) {
    if (!targetAdv || !targetSt) return 0;
    return laborDeductionAllocations(state, { unpostedOnly: true })
      .bySettlement.get(targetAdv.id + ':' + (targetSt.id || '')) || 0;
  }
  function buildAdvanceJournals(state, adv) {
    if (!adv) return [];
    const entries = [];
    const party = byId(state.parties, adv.partyId);
    const mk = (date, description, pairs, settlementId) => {
      const lines = [];
      for (const [code, debit, credit] of pairs) {
        if (toPiasters(debit) === 0 && toPiasters(credit) === 0) continue;
        lines.push({ code, account: chartNameOf(state, code),
          debit: money(debit), credit: money(credit) });
      }
      const merged = {};
      for (const l of lines) {
        merged[l.code] = merged[l.code] ||
          { code: l.code, account: l.account, debit: 0, credit: 0 };
        merged[l.code].debit = money(merged[l.code].debit + l.debit);
        merged[l.code].credit = money(merged[l.code].credit + l.credit);
      }
      const outLines = Object.values(merged)
        .filter(l => toPiasters(l.debit) !== toPiasters(l.credit))
        .map(l => toPiasters(l.debit) > toPiasters(l.credit)
          ? { code: l.code, account: l.account,
              debit: fromPiasters(toPiasters(l.debit) - toPiasters(l.credit)), credit: 0 }
          : { code: l.code, account: l.account, debit: 0,
              credit: fromPiasters(toPiasters(l.credit) - toPiasters(l.debit)) });
      if (!outLines.length) return;
      entries.push({
        date, voucherNo: adv.voucherNo || '', description,
        lines: outLines, advanceId: adv.id,
        settlementId: settlementId || null, derived: true
      });
    };
    if (advanceCashPosted(adv) && toPiasters(adv.amount) > 0) {
      mk(adv.date, 'سلفة / عهدة لـ' + ((party && party.name) || '') +
        (adv.purpose ? ' — ' + adv.purpose : ''),
        [['1120', adv.amount, 0],
         [accountCodeFor(state, adv.accountId), 0, adv.amount]], null);
    }
    for (const st of advanceSettlementsRaw(adv)) {
      if (st.legacySettlement || !(toPiasters(st.amount) > 0)) continue;
      const date = st.date || adv.date;
      if (st.type === 'cash_return') {
        mk(date, 'رد نقدي من عهدة ' + ((party && party.name) || ''),
          [[accountCodeFor(state, st.accountId || adv.accountId), st.amount, 0],
           ['1120', 0, st.amount]], st.id);
      } else if (st.type === 'expense') {
        mk(date, 'مصروف من عهدة ' + ((party && party.name) || '') +
          (st.category ? ' — ' + st.category : ''),
          [[(st.projectId || adv.projectId) ? '5010' : '5020', st.amount, 0],
           ['1120', 0, st.amount]], st.id);
      } else if (st.type === 'deduction') {
        /* خصم من فاتورة/مستخلص مورد أو مقاول يقفل مستحقه، أما
         * خصم مرتب/يومية فيقفل العهدة مقابل تكلفة الأجر نفسها
         * (5010 للمشروع و5020 لغيره) ولا يختفي في حساب 1120. */
        if (deductionIsBillingSettlement(state, adv, st)) {
          mk(date, 'خصم عهدة من مستحق ' + ((party && party.name) || ''),
            [[partyCodeFor(state, adv.partyId), st.amount, 0],
             ['1120', 0, st.amount]], st.id);
        } else {
          const matched = deductionAccrualMatchedPiasters(state, adv, st);
          const rest = Math.max(0, toPiasters(st.amount) - matched);
          mk(date, 'خصم عهدة من مستحق ' + ((party && party.name) || ''),
            [['2060', fromPiasters(matched), 0],
             [(st.projectId || adv.projectId) ? '5010' : '5020',
              fromPiasters(rest), 0],
             ['1120', 0, st.amount]], st.id);
        }
      }
    }
    return entries;
  }
  /* قيد المدفوع السابق baseline: مقابل تمويل مالك/افتتاحي حتى
   * يبقى حساب الجهة في الميزان مساويًا متبقيه الفعلي. يظهر فقط
   * بعد التطبيع (baseline صريح) حتى لا يتغير ميزان بيانات خام. */
  function buildBillingBaselineJournal(state, b) {
    if (!b || b.status === 'rejected') return null;
    if (b.legacyPaidBaseline === undefined || b.legacyPaidBaseline === null) return null;
    const baseline = billingLegacyBaseline(state, b);
    if (!(baseline > 0)) return null;
    const partyCode = b.kind === 'client_cert' ? '1110'
      : b.kind === 'contractor_cert' ? '2020' : '2010';
    const lines = b.kind === 'client_cert'
      ? [{ code: '3010', account: chartNameOf(state, '3010'), debit: baseline, credit: 0 },
         { code: partyCode, account: chartNameOf(state, partyCode), debit: 0, credit: baseline }]
      : [{ code: partyCode, account: chartNameOf(state, partyCode), debit: baseline, credit: 0 },
         { code: '3010', account: chartNameOf(state, '3010'), debit: 0, credit: baseline }];
    const party = byId(state.parties, b.partyId);
    return {
      date: b.date, voucherNo: b.number || '',
      description: 'مدفوع سابق قبل سندات البرنامج' +
        (party ? ' — ' + party.name : ''),
      lines, billingId: b.id, derived: true, type: 'legacy_paid'
    };
  }

  /* قيد المستخلص المحاسبي (وضع المحاسب فقط، متوازن دائمًا):
   * عميل: مدين عملاء بالصافي + احتجازات لدى العملاء + ضرائب
   * مخصومة مقدمًا، دائن إيرادات بالإجمالي + قيمة مضافة مستحقة.
   * باطن/مورد: مدين تكلفة مشاريع بالإجمالي + قيمة مضافة مدخلات،
   * دائن مقاولين/موردين بالصافي + احتجازات + ضرائب مستحقة +
   * خصومات وغرامات. */
  function buildBillingJournal(state, b) {
    if (!b || b.status === 'rejected') return null;
    const lines = [];
    const add = (code, debit, credit) => {
      if (toPiasters(debit) === 0 && toPiasters(credit) === 0) return;
      lines.push({ code, account: chartNameOf(state, code), debit: money(debit), credit: money(credit) });
    };
    const gross = money(b.gross), net = billingNetOf(b);
    if (b.kind === 'client_cert') {
      add('1110', net, 0);
      add('1130', b.retention || 0, 0);
      add('1140', b.taxWithheld || 0, 0);
      add('4020', money((b.penalty || 0) + (b.materialsDeduction || 0)), 0);
      add('4010', 0, gross);
      add('2050', 0, b.vat || 0);
    } else {
      /* استلام مواد للمخزن (v14): مدين مخزون لا تكلفة مشروع —
       * التكلفة تدخل 5010 عند الصرف من المخزن (قيد حركة المخزن) */
      add(b.source === 'goods_receipt' ? '1160' : '5010', gross, 0);
      add('1150', b.vat || 0, 0);
      add(b.kind === 'contractor_cert' ? '2020' : '2010', 0, net);
      add('2040', 0, b.retention || 0);
      add(b.taxType === 'schedule' ? '2051'
        : b.taxType === 'withholding' ? '2052' : '2050', 0, b.taxWithheld || 0);
      add('4020', 0, money((b.penalty || 0) + (b.materialsDeduction || 0)));
    }
    // مستخلص قديم أرقامه مش متسقة (صافي لا يساوي الإجمالي ناقص
    // الخصومات): الفرق يروح «خصومات أخرى» عشان القيد يفضل متوازن
    const totD = lines.reduce((x, l) => x + toPiasters(l.debit), 0);
    const totC = lines.reduce((x, l) => x + toPiasters(l.credit), 0);
    if (totD > totC) add('4020', 0, fromPiasters(totD - totC));
    else if (totC > totD) add(b.kind === 'client_cert' ? '4020' : '5020',
      fromPiasters(totC - totD), 0);
    if (!lines.length) return null;
    const party = byId(state.parties, b.partyId);
    return {
      date: b.date, voucherNo: b.number || '',
      description: (b.kind === 'client_cert' ? 'مستخلص عميل' :
        b.kind === 'contractor_cert' ? 'مستخلص مقاول باطن'
        : b.source === 'goods_receipt' ? 'استلام مواد للمخزن' : 'فاتورة مورد') +
        (party ? ' — ' + party.name : '') + (b.description ? ' — ' + b.description : ''),
      lines, billingId: b.id, derived: true
    };
  }
  function openingBalanceReconciliation(state) {
    state = state || {};
    const expected = new Map();
    const warnings = [];
    const addExpected = (code, piasters) => {
      if (!piasters) return;
      expected.set(code, (expected.get(code) || 0) + piasters);
    };
    const rates = (state.settings && state.settings.fxRates) || {};
    for (const acc of state.accounts || []) {
      const opening = toPiasters(acc.openingBalance || 0);
      if (!opening) continue;
      if (isEgpAccount(acc)) addExpected(accountCodeFor(state, acc.id), opening);
      else {
        const rate = Number(rates[currencyCodeOf(acc)]) || 0;
        if (!(rate > 0)) warnings.push('رصيد أول مدة حساب «' + (acc.name || '') +
          '» بعملة ' + currencyLabel(currencyCodeOf(acc)) +
          ' ومفيش سعر تحويل معلن له، فما دخلش القيد الافتتاحي المشتق');
        else addExpected(accountCodeFor(state, acc.id), Math.round(opening * rate));
      }
    }
    for (const party of state.parties || []) {
      const opening = toPiasters(party.openingBalance || 0);
      if (!opening) continue;
      const debitBalance = (party.kind === 'client' ||
        party.kind === 'employee' || party.kind === 'worker') ? opening : -opening;
      addExpected(partyCodeFor(state, party.id), debitBalance);
    }
    for (const adv of state.advances || []) {
      if (!isLegacyAdvance(adv)) continue;
      const settlements = advanceSettlementsRaw(adv);
      let legacySettled = settlements
        .filter(st => st.legacySettlement)
        .reduce((sum, st) => sum + toPiasters(st.amount), 0);
      if (!settlements.length && toPiasters(adv.settled) > 0)
        legacySettled = toPiasters(adv.settled);
      addExpected('1120', Math.max(0, toPiasters(adv.amount) - legacySettled));
    }
    const manual = new Map();
    for (const e of state.openingEntries || []) {
      for (const l of e.lines || []) {
        const code = String(l.code || '');
        manual.set(code, (manual.get(code) || 0) +
          toPiasters(l.debit) - toPiasters(l.credit));
      }
    }
    const codes = [...new Set([...expected.keys(), ...manual.keys()])].sort();
    const rows = codes.map(code => ({
      code, account: chartNameOf(state, code),
      expected: fromPiasters(expected.get(code) || 0),
      manual: fromPiasters(manual.get(code) || 0),
      recorded: fromPiasters(manual.get(code) || 0),
      difference: fromPiasters((expected.get(code) || 0) - (manual.get(code) || 0))
    }));
    const hasManual = (state.openingEntries || []).length > 0;
    const mismatch = rows.some(r => toPiasters(r.difference) !== 0);
    if (hasManual && mismatch)
      warnings.push('القيد الافتتاحي اليدوي مش مطابق لأرصدة أول مدة الحسابات والجهات والسلف القديمة — راجع فروق مطابقة الأرصدة الافتتاحية في وضع المحاسب');
    const derivedUsed = !hasManual && [...expected.values()].some(v => v !== 0);
    return { rows, warnings, hasManual, mismatch, derivedUsed, derived: derivedUsed };
  }
  function derivedOpeningJournalEntry(state) {
    const rec = openingBalanceReconciliation(state);
    if (rec.hasManual || !rec.derivedUsed) return null;
    const lines = [];
    let total = 0;
    for (const row of rec.rows) {
      const bal = toPiasters(row.expected);
      if (!bal) continue;
      total += bal;
      lines.push({ code: row.code, account: row.account,
        debit: bal > 0 ? fromPiasters(bal) : 0,
        credit: bal < 0 ? fromPiasters(-bal) : 0 });
    }
    if (!lines.length) return null;
    if (total !== 0) lines.push({ code: '3010',
      account: chartNameOf(state, '3010'),
      debit: total < 0 ? fromPiasters(-total) : 0,
      credit: total > 0 ? fromPiasters(total) : 0 });
    const dates = [];
    for (const table of ['transactions', 'billings', 'advances', 'labor',
        'stockMoves', 'goodsReceipts', 'checks', 'guarantees'])
      for (const item of (state && state[table]) || []) {
        const d = String(item.date || item.issueDate || '').slice(0, 10);
        if (isDateStr(d)) dates.push(d);
      }
    dates.sort();
    const openingDate = state && state.settings &&
      isDateStr(String(state.settings.openingDate || '').slice(0, 10))
      ? String(state.settings.openingDate).slice(0, 10)
      : (dates[0] || todayStr());
    return { date: openingDate, voucherNo: 'افتتاحي-مشتق',
      description: 'أرصدة افتتاحية مشتقة من حسابات وجهات وسلف قديمة البرنامج',
      lines, derived: true, type: 'opening_derived' };
  }
  function buildGuaranteeJournals(state, g) {
    if (!g || g.guaranteeCashPosted !== true || !g.accountId) return [];
    const entries = [];
    const cover = guaranteeCoverOf(g);
    const commission = money(g.commission || 0);
    const accountCode = accountCodeFor(state, g.accountId);
    const mk = (date, description, pairs, suffix) => {
      const lines = [];
      for (const [code, debit, credit] of pairs) {
        if (toPiasters(debit) === 0 && toPiasters(credit) === 0) continue;
        lines.push({ code, account: chartNameOf(state, code),
          debit: money(debit), credit: money(credit) });
      }
      if (lines.length) entries.push({ date, voucherNo: '',
        description, lines, guaranteeId: g.id, derived: true,
        type: 'guarantee_' + suffix });
    };
    mk(String(g.issueDate || g.date || todayStr()).slice(0, 10),
      'إصدار خطاب ضمان — غطاء وعمولة',
      [['1170', cover, 0], ['5030', commission, 0],
       [accountCode, 0, money(cover + commission)]], 'issue');
    const closeDate = String(g.releaseDate || g.confiscationDate ||
      g.statusDate || g.expiryDate || '').slice(0, 10);
    if (closeDate && cover > 0 && (guaranteeIsReleased(g) || guaranteeIsCancelled(g)))
      mk(closeDate, 'إفراج عن غطاء خطاب ضمان',
        [[accountCode, cover, 0], ['1170', 0, cover]], 'release');
    else if (closeDate && cover > 0 && guaranteeIsConfiscated(g))
      mk(closeDate, 'مصادرة غطاء خطاب ضمان',
        [[g.projectId ? '5010' : '5020', cover, 0], ['1170', 0, cover]],
        'confiscated');
    return entries;
  }
  function buildOpenCheckJournal(state, check) {
    if (!check || !isOpenCheck(state, check) || !(Number(check.amount) > 0))
      return null;
    const amount = money(check.amount);
    const partyCode = check.partyId ? partyCodeFor(state, check.partyId) : null;
    let lines;
    if (check.direction === 'in') {
      lines = [
        { code: '1040', account: chartNameOf(state, '1040'), debit: amount, credit: 0 },
        { code: partyCode || '4040', account: chartNameOf(state, partyCode || '4040'),
          debit: 0, credit: amount }
      ];
    } else {
      const debitCode = partyCode || (check.projectId ? '5010' : '5020');
      lines = [
        { code: debitCode, account: chartNameOf(state, debitCode), debit: amount, credit: 0 },
        { code: '2030', account: chartNameOf(state, '2030'), debit: 0, credit: amount }
      ];
    }
    return { date: String(check.issueDate || check.dueDate || todayStr()).slice(0, 10),
      voucherNo: check.checkNo || '',
      description: (check.direction === 'in'
        ? 'شيك وارد تحت التحصيل ' : 'شيك صادر مستحق ') + (check.checkNo || ''),
      lines, checkId: check.id, derived: true, type: 'open_check' };
  }

  /* كل قيود وضع المحاسب: قيود السندات المحفوظة + قيود المستخلصات */
  function accountantJournal(state) {
    /* قيود السندات تُشتق من السندات الحالية نفسها حتى تعكس أي
     * تصحيح في طبيعة التخصيص أو جهته، ولا يبقى قيد محفوظ قديم
     * برقم مختلف عن كشف الجهة والمشروع. القيود العكسية واليتيمة
     * المحفوظة تفضل كما هي حتى لا يضيع أثر الإلغاء. */
    const txIds = new Set(((state && state.transactions) || []).map(t => t.id));
    const reversalTxIds = new Set(((state && state.journal) || [])
      .filter(e => e.type === 'reversal' && e.txId).map(e => e.txId));
    const entries = [];
    for (const tx of (state && state.transactions) || []) {
      if (tx.cancelled && !reversalTxIds.has(tx.id)) continue;
      const e = buildJournal(state, tx);
      if (e && e.lines && e.lines.length)
        entries.push(Object.assign({}, e, { txId: tx.id, derived: true }));
    }
    for (const e of (state && state.journal) || []) {
      if (e.type === 'reversal' || (e.txId && !txIds.has(e.txId)) ||
          (!e.txId && !txIds.size)) entries.push(e);
    }
    entries.push(...openingJournalEntries(state), ...manualJournalEntries(state));
    const derivedOpening = derivedOpeningJournalEntry(state);
    if (derivedOpening) entries.push(derivedOpening);
    for (const b of state.billings || []) {
      const e = buildBillingJournal(state, b);
      if (e) entries.push(e);
      const be = buildBillingBaselineJournal(state, b);
      if (be) entries.push(be);
    }
    for (const adv of state.advances || [])
      for (const e of buildAdvanceJournals(state, adv)) entries.push(e);
    /* استحقاق يوميات العمال والمصروفات الدورية المستحقة قبل
     * الترحيل: تكلفة مقابل أجور/مصروفات مستحقة، وتختفي عند
     * الترحيل لتحل محلها سندات الصرف بلا ازدواج. */
    for (const row of state.labor || []) {
      if (activePostingTx(state, 'labor', row.id)) continue;
      if (row.date && String(row.date).slice(0, 10) > todayStr()) continue;
      const gross = laborGross(row);
      if (!(gross > 0)) continue;
      entries.push({ date: row.date || todayStr(), voucherNo: '',
        description: 'استحقاق يومية عمال لسه ما اترحّلتش',
        lines: [
          { code: '5010', account: chartNameOf(state, '5010'), debit: gross, credit: 0 },
          { code: '2060', account: chartNameOf(state, '2060'), debit: 0, credit: gross }
        ], laborId: row.id, derived: true, type: 'labor_accrual' });
    }
    for (const rec of state.recurring || []) {
      const info = recurringDueInfo(state, rec, todayStr());
      if (!info.isDue || !(info.amountDue > 0)) continue;
      const debitCode = rec.projectId ? '5010' : '5020';
      entries.push({ date: info.dueDate, voucherNo: '',
        description: 'استحقاق مصروف دوري: ' + (rec.name || '') +
          (info.periods.length > 1 ? ' — ' + info.periods.length + ' شهور مستحقة' : ''),
        lines: [
          { code: debitCode, account: chartNameOf(state, debitCode),
            debit: info.amountDue, credit: 0 },
          { code: '2070', account: chartNameOf(state, '2070'),
            debit: 0, credit: info.amountDue }
        ], recurringId: rec.id, derived: true, type: 'recurring_accrual' });
    }
    for (const check of state.checks || []) {
      const e = buildOpenCheckJournal(state, check);
      if (e) entries.push(e);
    }
    for (const g of state.guarantees || [])
      for (const e of buildGuaranteeJournals(state, g)) entries.push(e);
    /* قيود حركات المخزن (v14، وضع المحاسب فقط): صرف مدين تكلفة
     * مشروع دائن مخزون، مرتجع العكس، وارد بلا مورد (افتتاحي)
     * مدين مخزون دائن تمويل مالك. وارد بمورد قيده في فاتورة
     * الاستلام نفسها فلا يتكرر. */
    for (const mv of state.stockMoves || []) {
      const e = buildStockJournal(state, mv);
      if (e) entries.push(e);
    }
    return entries.sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
      String(a.voucherNo).localeCompare(String(b.voucherNo)));
  }

  /* ============================================================
   * المرحلة 3 (v13): مرفقات + سجل تدقيق + إقفال فترة + قيد
   * عكسي + نسخ مجدول/مشفر + قيود افتتاحية + فصل عملات.
   * القاعدة الحاكمة: كل ما يرتبط بالمحاسبة يظهر في «وضع
   * المحاسب» فقط؛ الوضع العادي سهل لغير المحاسب. الحقول
   * والجداول الجديدة اختيارية وإضافية فبيانات v12 تفتح
   * وتستورد بلا فقد، وصيغة النسخة الاحتياطية فضلت version 2
   * (المشفرة غلاف حول نفس الصيغة).
   * ============================================================ */

  /* ---------- 1) المرفقات ---------- */
  const ATTACHMENT_ENTITY_TYPES = ['project', 'billing', 'transaction', 'party', 'check', 'advance', 'guarantee', 'goodsReceipt', 'purchaseOrder'];
  const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
  const ATTACHMENT_MAX_BYTES_BROWSER = 1536 * 1024;
  const ATTACHMENT_MAX_B64 = Math.ceil(ATTACHMENT_MAX_BYTES * 4 / 3) + 1024;
  const ATTACHMENT_MIMES = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
    'image/gif': 'gif', 'application/pdf': 'pdf'
  };
  function validateAttachmentMeta(meta, maxBytes) {
    if (!meta || typeof meta !== 'object') return 'بيانات المرفق مش صحيحة';
    const name = String(meta.name || '').trim();
    if (!name) return 'المرفق من غير اسم';
    if (!ATTACHMENT_MIMES[String(meta.mime || '').toLowerCase()])
      return 'نوع الملف مش مدعوم — المرفقات صورة (PNG/JPG/WebP/GIF) أو PDF بس';
    const size = Number(meta.size);
    if (!Number.isFinite(size) || size <= 0) return 'حجم المرفق مش صحيح';
    const limit = maxBytes || ATTACHMENT_MAX_BYTES;
    if (size > limit)
      return 'الملف أكبر من الحد المسموح (' +
        (limit >= 1024 * 1024 ? (limit / 1024 / 1024) + ' ميجابايت'
          : Math.round(limit / 1024) + ' كيلوبايت') +
        ') — صغّر الصورة أو قسّم الـPDF';
    return null;
  }
  const attachmentsFor = (state, entityType, entityId) =>
    ((state && state.attachments) || [])
      .filter(a => a.entityType === entityType && a.entityId === entityId)
      .slice().sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

  /* ---------- ثوابت الإصدار والحدود المعلنة (26.0.6) ---------- */
  const APP_VERSION = '26.2.4';
  const AUDIT_LOG_LIMIT = 20000;
  const AUDIT_LOG_KEEP = 19000;
  const DEFAULT_IDLE_LOCK_MINUTES = 15;
  const UPDATE_RESPONSE_MAX_BYTES = 1024 * 1024; // 1MB لرد GitHub
  const updateResponseTooLarge = (bytes) =>
    Number(bytes) > UPDATE_RESPONSE_MAX_BYTES;
  /* حالة تشفير النسخ المجدولة فقط (بلا مجلد/مسار/موعد/خطأ):
   * تصل للمستخدم المحدود من طبقة البيانات حتى لا تعرض الواجهة
   * «غير مشفرة» بينما الإعداد الفعلي مشفر. التشفير الفعلي يحتاج
   * باسورد فتح مدير معيّنًا؛ من غيره لا مفتاح آمن فالحالة false. */
  /* إطار هجرات مرقم (26.0.6): كل ترحيل مخطط له رقم هدف واسم
   * ووصف، والخطة تُحسب من رقم البيانات الحالي إلى الحالي.
   * بيانات من مخطط أحدث لا تُرجع للخلف ولا يُعاد ختمها برقم
   * أقدم — تُرفض/يُحذر بوضوح حتى يُحدّث البرنامج. إضافة هجرة
   * مستقبلية = سطر في السجل + تنفيذها في طبقة البيانات. */
  const SCHEMA_VERSION = 26;
  const MIGRATIONS = [
    { to: 26, name: 'v26-legacy-baseline',
      description: 'سلف قديمة legacy بلا خصم رجعي، ومدفوع مستخلص baseline ثابت، وربط billingId' }
  ];
  function migrationPlan(fromVersion, toVersion) {
    const to = toVersion == null ? SCHEMA_VERSION : Number(toVersion);
    let from = Number(fromVersion);
    if (!Number.isFinite(from) || from < 0) from = 0;
    from = Math.floor(from);
    if (from > to)
      return { ok: false, from, to, steps: [],
        error: 'البيانات دي من إصدار أحدث (مخطط ' + from +
          ') من البرنامج الحالي (مخطط ' + to +
          ') — حدّث البرنامج الأول، ومش هنرجّع البيانات للخلف' };
    const steps = MIGRATIONS.filter(m => m.to > from && m.to <= to);
    if (from < to && (!steps.length || steps[steps.length - 1].to !== to))
      return { ok: false, from, to, steps,
        error: 'مفيش مسار ترحيل مسجل من مخطط ' + from + ' إلى ' + to };
    return { ok: true, from, to, steps };
  }
  function scheduledBackupEncrypted(settings) {
    const s = settings || {};
    /* بعد تجريد تفاصيل الجدولة للمحدود يختفي مفتاح encrypt؛
     * عندها نحتفظ بالحالة التي حسبتها طبقة البيانات بدل
     * افتراض التشفير من غياب المفتاح. */
    if (s.backupSchedule && s.backupSchedule.encrypt === undefined &&
        typeof s.scheduledBackupEncrypted === 'boolean')
      return s.scheduledBackupEncrypted;
    return backupScheduleOf(s).encrypt && !!s.hasOpenPassword;
  }

  /* ---------- 2) سجل التدقيق (وضع المحاسب) ---------- */
  const AUDIT_ACTION_LABELS = {
    create: 'إنشاء', update: 'تعديل', cancel: 'إلغاء', archive: 'أرشفة',
    restore: 'استعادة من الأرشيف', delete: 'حذف نهائي', post: 'ترحيل',
    period_close: 'إقفال فترة', period_open: 'فتح فترة',
    settings: 'تعديل إعدادات حساسة', import: 'استرجاع نسخة احتياطية',
    wipe: 'مسح كل البيانات', attachment_add: 'إرفاق ملف',
    attachment_delete: 'حذف مرفق', opening_save: 'قيد افتتاحي',
    opening_delete: 'حذف قيد افتتاحي', backup: 'نسخة احتياطية',
    chart_save: 'حساب في الدليل', chart_delete: 'حذف حساب من الدليل',
    manual_save: 'قيد يدوي', manual_delete: 'حذف قيد يدوي',
    print: 'طباعة', export: 'تصدير', approve: 'اعتماد',
    billing_approval: 'مرحلة اعتماد مستخلص',
    audit_prune: 'تقليم سجل التدقيق',
    login: 'دخول', logout: 'خروج',
    login_failed: 'محاولة دخول غلط', login_locked: 'قفل دخول مؤقت'
  };
  const AUDIT_ENTITY_LABELS = {
    transaction: 'سند', billing: 'مستخلص / فاتورة', project: 'مشروع',
    party: 'جهة', account: 'خزينة / بنك', check: 'شيك', advance: 'سلفة / عهدة',
    boqItem: 'بند مقايسة', changeOrder: 'أمر تغيير', retentionRelease: 'استرداد احتجاز',
    budget: 'خطة تكلفة', guarantee: 'خطاب ضمان', recurring: 'مصروف متكرر',
    labor: 'يومية عمال', cashCount: 'جرد خزينة', settings: 'إعدادات',
    attachment: 'مرفق', openingEntry: 'قيد افتتاحي', period: 'فترة محاسبية',
    material: 'صنف مواد', stockMove: 'حركة مخزن', purchaseRequest: 'طلب شراء',
    quotation: 'عرض سعر', purchaseOrder: 'أمر توريد', goodsReceipt: 'إذن استلام مواد',
    backup: 'نسخة احتياطية', data: 'البيانات',
    chartAccount: 'حساب دليل', manualEntry: 'قيد يدوي',
    auditLog: 'سجل التدقيق'
  };
  function makeAuditEntry(fields) {
    const f = fields || {};
    return {
      id: f.id || null,
      at: f.at || new Date().toISOString(),
      actor: String(f.actor || '').trim() || 'المستخدم',
      action: f.action || 'update',
      entityType: f.entityType || 'data',
      entityId: f.entityId || null,
      label: String(f.label || ''),
      details: String(f.details || ''),
      ...(f.changeSummary ? { changeSummary: String(f.changeSummary) } : {}),
      ...(f.before !== undefined ? { before: f.before } : {}),
      ...(f.after !== undefined ? { after: f.after } : {}),
      ...(f.beforeJournal !== undefined ? { beforeJournal: f.beforeJournal } : {}),
      ...(f.afterJournal !== undefined ? { afterJournal: f.afterJournal } : {}),
      ...(f.prunedCount !== undefined ? { prunedCount: Number(f.prunedCount) || 0 } : {}),
      ...(f.auditLimit !== undefined ? { auditLimit: Number(f.auditLimit) || 0 } : {}),
      ...(f.prunedFrom ? { prunedFrom: String(f.prunedFrom) } : {}),
      ...(f.prunedTo ? { prunedTo: String(f.prunedTo) } : {})
    };
  }
  function filterAuditLog(log, filters) {
    const f = filters || {};
    const q = normSearch(f.q || '');
    return (log || []).filter(a => {
      const day = String(a.at || '').slice(0, 10);
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
      if (f.action && a.action !== f.action) return false;
      if (f.entityType && a.entityType !== f.entityType) return false;
      if (q && !normSearch([a.label, a.details, a.actor,
        AUDIT_ACTION_LABELS[a.action] || a.action,
        AUDIT_ENTITY_LABELS[a.entityType] || a.entityType].join(' ')).includes(q)) return false;
      return true;
    }).slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }

  /* ---------- 3) إقفال الفترة المحاسبية (وضع المحاسب) ---------- */
  const closedThroughOf = (state) =>
    (state && state.settings && isDateStr(String(state.settings.closedThrough || '')))
      ? state.settings.closedThrough : '';
  const isDateClosed = (state, date) => {
    const closed = closedThroughOf(state);
    return !!(closed && isDateStr(String(date || '').slice(0, 10)) &&
      String(date).slice(0, 10) <= closed);
  };
  function periodCloseError(state, date, what) {
    if (!isDateClosed(state, date)) return null;
    return 'الفترة لحد ' + closedThroughOf(state) + ' مقفلة محاسبيًا، فمش هينفع ' +
      (what || 'تسجيل أو تعديل حركة') + ' بتاريخ ' + String(date).slice(0, 10) +
      ' جواها. لو لازم تتعدل، المحاسب يفتح الفترة من «وضع المحاسب» الأول، أو سجّل الحركة بتاريخ بعد ' +
      closedThroughOf(state) + '.';
  }

  /* ---------- 4) القيد العكسي المدقق (وضع المحاسب) ----------
   * عند إلغاء سند يفضل قيده الأصلي زي ما هو ويتولد قيد عكسي
   * بتاريخ الإلغاء يعكس المدين والدائن، فيفضل ميزان المراجعة
   * متوازنًا والأثر الصافي صفر. الوضع العادي يشوف السند ملغيًا
   * ببساطة من غير أي قيود. */
  function buildReversalEntry(original, opts) {
    const o = opts || {};
    if (!original || !Array.isArray(original.lines) || !original.lines.length) return null;
    return {
      date: o.date || todayStr(),
      voucherNo: original.voucherNo || '',
      description: 'قيد عكسي لإلغاء سند ' + (original.voucherNo || '') +
        (o.reason ? ' — سبب الإلغاء: ' + o.reason : '') +
        (o.actor ? ' — بواسطة ' + o.actor : ''),
      lines: original.lines.map(l => ({
        code: l.code, account: l.account,
        debit: money(l.credit), credit: money(l.debit)
      })),
      txId: original.txId || o.txId || null,
      type: 'reversal',
      reversalOf: original.id || null,
      cancelReason: o.reason || '',
      cancelledBy: o.actor || ''
    };
  }

  /* ---------- 6) القيود الافتتاحية (وضع المحاسب) ---------- */
  function validateJournalEntry(state, entry, label, opts) {
    opts = opts || {};
    const what = label || 'القيد';
    if (!entry || typeof entry !== 'object') return 'بيانات ' + what + ' مش صحيحة';
    if (!opts.skipLimits) {
      const limitErr = validateInputLimits(entry);
      if (limitErr) return limitErr;
    }
    if (!isDateStr(String(entry.date || '').slice(0, 10)))
      return 'اكتب تاريخ صحيح لـ' + what;
    const lines = Array.isArray(entry.lines) ? entry.lines : [];
    if (lines.length < 2) return what + ' محتاج سطرين على الأقل (مدين ودائن)';
    const chart = effectiveChart(state);
    let d = 0, c = 0;
    for (const l of lines) {
      const acc = chart.find(x => x.code === String((l && l.code) || ''));
      if (!acc) return 'في سطر في ' + what + ' بحساب مش موجود في دليل الحسابات';
      if (acc.active === false && !opts.allowDisabled)
        return 'الحساب «' + acc.name + '» معطّل في الدليل — فعّله الأول أو اختار حساب تاني';
      const debit = Number(l.debit || 0), credit = Number(l.credit || 0);
      if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0)
        return 'في مبلغ مش صحيح في سطر من ' + what;
      if ((debit > 0) === (credit > 0))
        return 'كل سطر في ' + what + ' يا مدين يا دائن، مش الاتنين ومش صفر';
      d += toPiasters(debit); c += toPiasters(credit);
    }
    if (d === 0 || d !== c)
      return what + ' مش متوازن: إجمالي المدين لازم يساوي إجمالي الدائن بالظبط';
    if (!opts.skipLimits) {
      const totalLimitErr = validateMoneyValue(
        fromPiasters(d), 'إجمالي ' + what);
      if (totalLimitErr) return totalLimitErr;
    }
    return null;
  }
  function validateOpeningEntry(entry, state, opts) {
    return validateJournalEntry(state, entry, 'القيد الافتتاحي', opts);
  }
  function validateManualEntry(entry, state, opts) {
    return validateJournalEntry(state, entry, 'القيد اليدوي', opts);
  }
  function manualJournalEntries(state) {
    return ((state && state.manualEntries) || [])
      .filter(e => !validateManualEntry(e, state, { allowDisabled: true, skipLimits: true }))
      .map(e => ({
        id: e.id, date: e.date, voucherNo: e.voucherNo || 'يدوي',
        description: 'قيد يدوي' + (e.description ? ' — ' + e.description : ''),
        lines: e.lines.map(l => ({
          code: String(l.code), account: chartNameOf(state, String(l.code)),
          debit: money(l.debit), credit: money(l.credit)
        })),
        type: 'manual', manualEntryId: e.id
      }));
  }
  function openingJournalEntries(state) {
    return ((state && state.openingEntries) || [])
      .filter(e => !validateOpeningEntry(e, state, { allowDisabled: true, skipLimits: true }))
      .map(e => ({
        id: e.id, date: e.date, voucherNo: e.voucherNo || 'افتتاحي',
        description: 'قيد افتتاحي' + (e.description ? ' — ' + e.description : ''),
        lines: e.lines.map(l => ({
          code: String(l.code), account: chartNameOf(state, String(l.code)),
          debit: money(l.debit), credit: money(l.credit)
        })),
        type: 'opening', openingEntryId: e.id
      }));
  }
  /* كشف حساب محاسبي لحساب من دليل الحسابات (وضع المحاسب) */
  function accountLedger(state, code, opts) {
    opts = opts || {};
    const from = isDateStr(String(opts.from || '').slice(0, 10)) ? String(opts.from).slice(0, 10) : '';
    const to = isDateStr(String(opts.to || '').slice(0, 10)) ? String(opts.to).slice(0, 10) : '';
    const rows = [];
    let balance = 0;
    let current = 0;
    let opening = null;
    for (const e of accountantJournal(state)) {
      const date = String(e.date || '').slice(0, 10);
      for (const l of e.lines || []) {
        if (String(l.code) !== String(code)) continue;
        current += toPiasters(l.debit) - toPiasters(l.credit);
        if (from && date < from) {
          balance += toPiasters(l.debit) - toPiasters(l.credit);
          continue;
        }
        if (opening === null) opening = balance;
        if (to && date > to) continue;
        balance += toPiasters(l.debit) - toPiasters(l.credit);
        rows.push({
          date: e.date, voucherNo: e.voucherNo || '',
          description: e.description || '', type: e.type || '',
          debit: money(l.debit), credit: money(l.credit),
          balance: fromPiasters(balance)
        });
      }
    }
    if (opening === null) opening = balance;
    return { code: String(code), account: chartNameOf(state, String(code)),
      rows, opening: fromPiasters(opening), openingBalance: fromPiasters(opening),
      closing: fromPiasters(balance), closingBalance: fromPiasters(balance),
      balance: fromPiasters(balance), currentBalance: fromPiasters(current), from, to };
  }

  /* ---------- 5) النسخ الاحتياطي المجدول والمشفر ---------- */
  const BACKUP_SCHEDULE_MODES = ['off', 'daily', 'weekly'];
  const normalizeBackupKeep = (v) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(1, Math.min(365, n)) : 30;
  };
  function backupScheduleOf(settings) {
    /* يقبل الإعدادات كلها أو كائن الجدولة نفسه: مستدعون قدامى
     * مرروا الشكلين، وقراءة الشكل الخاطئ كانت تخفي encrypt=false
     * فتظهر النسخ مشفرة وهي ليست كذلك. */
    const s = settings && typeof settings === 'object'
      ? (settings.backupSchedule && typeof settings.backupSchedule === 'object'
          ? settings.backupSchedule : settings)
      : {};
    return {
      mode: BACKUP_SCHEDULE_MODES.includes(s.mode) ? s.mode : 'off',
      folder: String(s.folder || ''),
      keep: normalizeBackupKeep(s.keep == null ? 30 : s.keep),
      encrypt: s.encrypt !== false
    };
  }
  function scheduledBackupDue(settings, today) {
    const mode = backupScheduleOf(settings).mode;
    if (mode === 'off') return false;
    /* 26.1.4: نسخة الأمان الداخلية (lastBackupAt) ليست بديلًا عن
     * النسخة المجدولة الخارجية ولا تؤخر أول نسخة منها؛ الاستحقاق
     * يُحسب من آخر نسخة مجدولة فعلية فقط. */
    const last = String((settings && settings.lastScheduledBackupAt) || '')
      .slice(0, 10);
    const day = today || todayStr();
    if (!isDateStr(last)) return true;
    return daysBetween(last, day) >= (mode === 'daily' ? 1 : 7);
  }
  /* ---------- 26.1.4: تنبيه تكرار قبل الحفظ ----------
   * تحذير قابل للتأكيد، لا منع: فاتورة مورد بنفس الرقم لنفس
   * المورد، جهة بنفس الاسم والنوع، أو سند مطابق فعلًا في النوع
   * والتاريخ والبيان والمسؤول والأسطر والتخصيصات. التعديل
   * المشروع الذي لم يغيّر مفتاح التكرار لا يُزعج صاحبه حتى لو
   * كان عنده تكرار قديم؛ أما تغيير الاسم/الرقم/السند إلى نسخة
   * من سجل آخر فيُحذّر. طبقة البيانات تستدعي هذا قبل الحفظ،
   * والواجهة تعيد الإرسال بـconfirmDuplicate بعد موافقة صريحة. */
  function duplicateTextKey(value) {
    return normSearch(value).replace(/[ـ]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  function duplicateNumberKey(value) {
    return normSearch(value).replace(/[^\p{L}\p{N}]+/gu, '');
  }
  function duplicateMoneyKey(value) {
    const n = Number(value);
    return Number.isFinite(n) ? toPiasters(n) : String(value == null ? '' : value);
  }
  function duplicateStableValue(value, key) {
    if (Array.isArray(value))
      return value.map(v => duplicateStableValue(v, key));
    if (value && typeof value === 'object') {
      const out = {};
      Object.keys(value).sort().forEach(k => {
        if (['id', 'voucherNo', 'cancelled', 'cancelledAt', 'cancelReason',
             'cancelledBy', 'sourceRef', 'confirmOverdraft',
             'confirmFarDates', 'confirmDuplicate',
             'clientSubmissionId'].includes(k)) return;
        out[k] = duplicateStableValue(value[k], k);
      });
      return out;
    }
    if (typeof value === 'string' &&
        ['description', 'responsible', 'category', 'ref', 'method',
         'paymentMethod', 'note', 'notes', 'purpose'].includes(key || ''))
      return duplicateTextKey(value);
    if (typeof value === 'number' || /amount|total|value|price|tax|vat|retention/i.test(key || ''))
      return duplicateMoneyKey(value);
    if (value === undefined) return null;
    return value;
  }
  function voucherDuplicateFingerprint(tx) {
    const t = tx || {};
    const lines = (Array.isArray(t.lines) ? t.lines : [])
      .map(line => duplicateStableValue(line || {}))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const allocations = (Array.isArray(t.allocations) ? t.allocations : [])
      .map(allocation => duplicateStableValue(allocation || {}))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return JSON.stringify({
      kind: String(t.kind || ''),
      date: String(t.date || '').slice(0, 10),
      description: duplicateTextKey(t.description),
      responsible: duplicateTextKey(t.responsible),
      category: duplicateTextKey(t.category),
      lines, allocations
    });
  }
  function duplicateWarning(state, action, data) {
    const st = state || {};
    const payload = data || {};
    if (payload.confirmDuplicate === true ||
        (payload.tx && payload.tx.confirmDuplicate === true) ||
        (payload.item && payload.item.confirmDuplicate === true))
      return null;
    if (action === 'saveParty') {
      const item = payload.item || {};
      const nameKey = duplicateTextKey(item.name);
      if (!nameKey || !item.kind) return null;
      const existing = item.id ? byId(st.parties, item.id) : null;
      if (existing && existing.kind === item.kind &&
          duplicateTextKey(existing.name) === nameKey) return null;
      const duplicate = (st.parties || []).find(party => party &&
        party.id !== item.id && party.kind === item.kind &&
        duplicateTextKey(party.name) === nameKey);
      if (!duplicate) return null;
      return { type: 'party', duplicateId: duplicate.id,
        message: 'في جهة بنفس الاسم «' + String(duplicate.name || item.name || '') +
          '» متسجلة قبل كده' + (duplicate.code ? ' بكود ' + duplicate.code : '') +
          (duplicate.archived ? ' وهي مؤرشفة' : '') +
          '. ده اتسجل قبل كده، متأكد إنك عايز تسجّل جهة تانية بنفس الاسم؟' };
    }
    if (action === 'saveBilling') {
      const item = payload.item || {};
      if (item.kind !== 'supplier_invoice' || !item.partyId) return null;
      const numberKey = duplicateNumberKey(item.number);
      if (!numberKey) return null;
      const existing = item.id ? byId(st.billings, item.id) : null;
      if (existing && existing.kind === item.kind &&
          existing.partyId === item.partyId &&
          duplicateNumberKey(existing.number) === numberKey) return null;
      const duplicate = (st.billings || []).find(billing => billing &&
        billing.id !== item.id && billing.kind === 'supplier_invoice' &&
        billing.partyId === item.partyId &&
        duplicateNumberKey(billing.number) === numberKey);
      if (!duplicate) return null;
      const supplier = byId(st.parties, item.partyId);
      return { type: 'supplierInvoice', duplicateId: duplicate.id,
        message: 'فاتورة رقم «' + String(item.number || duplicate.number || '') +
          '» متسجلة قبل كده لنفس المورد' +
          (supplier && supplier.name ? ' «' + supplier.name + '»' : '') +
          (duplicate.date ? ' بتاريخ ' + String(duplicate.date).slice(0, 10) : '') +
          '. ده اتسجل قبل كده، متأكد إن دي فاتورة تانية فعلًا؟' };
    }
    if (action === 'saveVoucher' || action === 'saveTransfer') {
      const tx = payload.tx || {};
      if (!tx.kind || !tx.date) return null;
      const fingerprint = voucherDuplicateFingerprint(tx);
      const existing = tx.id ? byId(st.transactions, tx.id) : null;
      if (existing && voucherDuplicateFingerprint(existing) === fingerprint)
        return null;
      const duplicate = (st.transactions || []).find(other => other &&
        other.id !== tx.id && !other.cancelled &&
        voucherDuplicateFingerprint(other) === fingerprint);
      if (!duplicate) return null;
      return { type: 'voucher', duplicateId: duplicate.id,
        message: 'في سند مطابق تمامًا متسجل قبل كده' +
          (duplicate.voucherNo ? ' برقم ' + duplicate.voucherNo : '') +
          ' بتاريخ ' + String(duplicate.date || tx.date).slice(0, 10) +
          '. ده اتسجل قبل كده، متأكد إنك عايز تسجّله مرة تانية؟' };
    }
    return null;
  }
  function backupStaleAlert(settings, today) {
    const mode = backupScheduleOf(settings).mode;
    const last = String((settings && settings.lastBackupAt) || '').slice(0, 10);
    const day = today || todayStr();
    if (!isDateStr(last))
      return mode !== 'off'
        ? { stale: true, never: true, days: null,
            message: 'لسه ما اتعملتش أي نسخة احتياطية والنسخ المجدول شغال — اعمل نسخة من الإعدادات' }
        : null;
    const days = daysBetween(last, day);
    const limit = mode === 'daily' ? 2 : mode === 'weekly' ? 8 : 14;
    if (days <= limit) return null;
    return { stale: true, never: false, days, lastBackupAt: last,
      message: 'آخر نسخة احتياطية من ' + days + ' يوم (' + last + ') — اعمل نسخة جديدة من الإعدادات عشان بياناتك تفضل في أمان' };
  }

  /* تنبيه نسخة خارج الجهاز (26.0.5): النسخة الداخلية وحدها لا
   * تحمي من تلف القرص أو سرقة الجهاز. الخارجية هي تنزيل يدوي
   * أو مجلد/فلاشة اختارها المستخدم، وتُسجل منفصلة عن الداخلية. */
  function externalBackupStaleAlert(settings, today) {
    const last = String((settings && settings.lastExternalBackupAt) || '').slice(0, 10);
    const day = today || todayStr();
    if (!isDateStr(last))
      return { stale: true, never: true, days: null,
        message: 'لسه ما فيش نسخة احتياطية خارج الجهاز مسجلة — اعمل نسخة مشفرة وحطها على فلاشة أو مكان آمن برا الجهاز' };
    const days = daysBetween(last, day);
    if (days <= 7) return null;
    return { stale: true, never: false, days, lastExternalBackupAt: last,
      message: 'آخر نسخة احتياطية خارج الجهاز من ' + days + ' يوم (' + last + ') — اعمل نسخة مشفرة جديدة وحطها برا الجهاز' };
  }

  /* ---------- 26.0.6-C: صفحات الشاشات الثقيلة وحالات عامة ---------- */
  /* تقسيم عرض فقط: الفلاتر والإجماليات تُحسب على كل النتائج قبل
   * النداء هنا، والصفحة ترسم شريحة واحدة حتى لا تتجمد الواجهة
   * مع 10,000 سند. pageSize محصور 10..200 (الافتراضي 50). */
  /* بيانات صفحة واحدة من إجمالي معروف، بنفس حصر paginateRows
   * بالضبط (حجم 10..200 افتراضي 50، وصفحة محصورة داخل المدى).
   * طبقة البيانات (db.js getStatePage) تستخدمها مع COUNT + LIMIT/
   * OFFSET فلا تحتاج تحميل الجدول كله لمعرفة الصفحة، والواجهة
   * تفضل على paginateRows للصفوف المحملة أصلًا — مصدر واحد
   * لقواعد الترقيم فلا تنحرف الصفحتان عن بعضهما. */
  function pageMeta(total, page, pageSize) {
    let count = Math.round(Number(total));
    if (!Number.isFinite(count) || count < 0) count = 0;
    let size = Math.round(Number(pageSize));
    if (!Number.isFinite(size) || size <= 0) size = 50;
    size = Math.max(10, Math.min(200, size));
    const pages = Math.max(1, Math.ceil(count / size));
    let current = Math.round(Number(page));
    if (!Number.isFinite(current) || current < 1) current = 1;
    current = Math.min(current, pages);
    const start = (current - 1) * size;
    const shown = Math.max(0, Math.min(size, count - start));
    return { page: current, pages, pageSize: size, total: count,
      from: count ? start + 1 : 0, to: start + shown,
      hasPrev: current > 1, hasNext: current < pages };
  }
  function paginateRows(rows, page, pageSize) {
    const all = Array.isArray(rows) ? rows : [];
    const meta = pageMeta(all.length, page, pageSize);
    const start = (meta.page - 1) * meta.pageSize;
    return Object.assign({ rows: all.slice(start, start + meta.pageSize) },
      meta);
  }
  /* جداول الحالة التي يقبلها مسار النقل الجزئي getStatePage:
   * كل جداول الحالة + journal. settings ليست جدول صفوف فلا
   * تُرقَّم، وsync_items/sync_id_map داخلية للشبكة لا تخرج هنا. */
  const STATE_PAGE_TABLES = IMPORT_TABLES.concat(['journal']);
  /* استعلام getStatePage (26.1.2، ج2/م2): data.query اختياري
   * {search, from, to, action, entityType} لشاشتي القيود وسجل
   * التدقيق فقط؛ بدونه (أو بقيمة ليست كائنًا) يبقى سلوك الشريحة
   * القديم حرفيًا، وللجداول الأخرى يُتجاهل query تمامًا.
   * normAr نسخة حرفية من تطبيع بحث الواجهة (app.js): إأآ←ا،
   * ة←ه، ى←ي، حذف التشكيل، تصغير وضم المسافات. هي أضيق من
   * normSearch (لا تحوّل الأرقام العربية) عمدًا حتى تطابق فلترة
   * طبقة البيانات ما تعرضه شاشة القيود اليوم بالضبط. */
  function normAr(x) {
    return String(x == null ? '' : x).toLowerCase()
      .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .replace(/[ً-ْ]/g, '').replace(/\s+/g, ' ').trim();
  }
  function normalizeStatePageQuery(query) {
    if (!query || typeof query !== 'object' || Array.isArray(query))
      return null;
    const str = (v) => String(v == null ? '' : v).trim();
    return { search: str(query.search), from: str(query.from),
      to: str(query.to), action: str(query.action),
      entityType: str(query.entityType) };
  }
  /* فلترة قيود شاشة المحاسب كما تعرضها الواجهة: بحث normAr على
   * voucherNo/description/date وأسماء/أكواد أسطر القيد، وfrom/to
   * على date (شاملين)، مرتبة الأحدث أولًا. كسر التعادل حتمي
   * ويطابق الشاشة: accountantJournal ترجع تصاعديًا بالتاريخ ثم
   * voucherNo والواجهة تقلب بالتاريخ فقط (فرز مستقر)، فداخل
   * اليوم الواحد voucherNo تصاعدي ثم ترتيب الإدخال الأصلي.
   * totals مدين/دائن كل النتائج المفلترة (لا الصفحة) بالقرش
   * حتى لا تنحرف كسور الجمع العائم عن إجمالي الشاشة. */
  function filterJournalEntries(entries, query) {
    const q = normalizeStatePageQuery(query) || {};
    const needle = normAr(q.search || '');
    const rows = (Array.isArray(entries) ? entries : [])
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => {
        const day = String((entry && entry.date) || '').slice(0, 10);
        if (q.from && day < q.from) return false;
        if (q.to && day > q.to) return false;
        if (!needle) return true;
        const hay = normAr([entry.voucherNo, entry.description,
          entry.date, (entry.lines || [])
            .map(l => ((l && l.account) || '') + ' ' +
              ((l && l.code) || '')).join(' ')].join(' '));
        return hay.includes(needle);
      })
      .sort((a, b) =>
        String(b.entry.date || '').localeCompare(
          String(a.entry.date || '')) ||
        String(a.entry.voucherNo || '').localeCompare(
          String(b.entry.voucherNo || '')) ||
        a.index - b.index)
      .map(({ entry }) => entry);
    let debitP = 0, creditP = 0;
    for (const entry of rows)
      for (const line of entry.lines || []) {
        debitP += toPiasters(line && line.debit);
        creditP += toPiasters(line && line.credit);
      }
    return { rows, totals: { debit: fromPiasters(debitP),
      credit: fromPiasters(creditP) } };
  }
  /* حالة فحص السلامة كما تصل للمستخدم المحدود: وقت ونتيجة عامة
   * فقط، بلا ملحوظات ولا أرقام محاسبية ولا معرفات سندات. صاحب
   * صلاحية المحاسب/المدير وحده يرى التفاصيل الكاملة. */
  function integrityStatusForUser(result, canViewDetails) {
    const r = result && typeof result === 'object' ? result : null;
    if (!r) return { ok: null, checkedAt: '', issuesCount: 0,
      message: 'لسه ما اتعملش فحص سلامة للبيانات' };
    const issues = Array.isArray(r.issues) ? r.issues : [];
    const count = Number.isFinite(Number(r.issuesCount))
      ? Math.max(0, Math.round(Number(r.issuesCount))) : issues.length;
    const base = { ok: !!r.ok, checkedAt: String(r.checkedAt || ''),
      issuesCount: count };
    if (canViewDetails)
      return Object.assign({}, r, base, { detailsVisible: true });
    return Object.assign(base, { detailsVisible: false,
      message: base.ok
        ? 'آخر فحص سلامة للبيانات سليم'
        : 'آخر فحص سلامة لقى ملحوظات محتاجة مراجعة المحاسب أو المدير' });
  }
  /* حالة تشفير النسخ المجدولة كما هي فعلًا: الإعداد + توفر مفتاح
   * الجلسة (autoBackupEncrypted) + آخر نسخة مجدولة اتعملت مشفرة
   * ولا لأ (null = قديمة قبل تسجيل الحالة، لا نخمن). */
  function scheduledBackupEncryptionStatus(settings) {
    const st = settings && typeof settings === 'object' ? settings : {};
    const sched = backupScheduleOf(st);
    const lastEncrypted = st.lastScheduledBackupEncrypted === true ? true
      : st.lastScheduledBackupEncrypted === false ? false : null;
    const base = { mode: sched.mode, encrypt: !!sched.encrypt,
      lastAt: String(st.lastScheduledBackupAt || ''),
      lastEncrypted };
    if (sched.mode === 'off')
      return Object.assign(base, { state: 'off', severity: 'gray',
        message: 'النسخ المجدولة مش شغالة — فعّلها من الإعدادات عشان تتعمل لوحدها' });
    if (!sched.encrypt)
      return Object.assign(base, { state: 'plain', severity: 'red',
        message: 'النسخ المجدولة شغالة لكن غير مشفرة — أي حد يوصل لمجلدها يقدر يقرأ بيانات الشركة' });
    if (st.hasOpenPassword === false)
      return Object.assign(base, { state: 'plain-no-password',
        severity: 'red',
        message: 'النسخ المجدولة شغالة لكن غير مشفرة لأن باسورد فتح المدير مش متعيّن أصلًا — عيّن باسورد فتح من الإعدادات عشان تتشفر، ولحد ما تعيّنه هتفضل تتعمل غير مشفرة بدل ما تقف' });
    if (!st.autoBackupEncrypted)
      return Object.assign(base, { state: 'no-key', severity: 'amber',
        message: 'تشفير النسخ المجدولة مفعّل، لكن مفتاحه (باسورد فتح المدير) مش متاح في الجلسة دي — ادخل بباسورد المدير عشان تتشفر فعلًا' });
    return Object.assign(base, { state: 'encrypted',
      severity: lastEncrypted === false ? 'amber' : 'green',
      message: 'النسخ المجدولة مشفرة بباسورد فتح المدير الحالي' +
        (lastEncrypted === true ? '، وآخر نسخة مجدولة اتعملت مشفرة'
          : lastEncrypted === false
            ? '، لكن آخر نسخة مجدولة مسجلة كانت غير مشفرة — اعمل واحدة جديدة'
            : '') });
  }
  /* سعر الصرف المعلن وتاريخه: سعر بلا تاريخ تحديث (بيانات قديمة)
   * يُعامل كقديم يحتاج تأكيدًا، وأكثر من أسبوع قديم. العرض فقط؛
   * الأرصدة الأصلية بعملتها لا تتغير بالسعر المعلن. */
  const FX_RATE_MAX_AGE_DAYS = 7;
  function fxRateInfo(settings, code, today, maxAgeDays) {
    const st = settings && typeof settings === 'object' ? settings : {};
    const ccy = String(code || '').trim().toUpperCase() || 'EGP';
    const limit = Number.isFinite(Number(maxAgeDays)) && Number(maxAgeDays) >= 0
      ? Number(maxAgeDays) : FX_RATE_MAX_AGE_DAYS;
    if (ccy === 'EGP')
      return { code: ccy, label: currencyLabel(ccy), rate: 1,
        updatedAt: '', ageDays: 0, stale: false, missing: false,
        message: '' };
    const rates = st.fxRates && typeof st.fxRates === 'object' ? st.fxRates : {};
    const rate = Number(rates[ccy]);
    const stamps = st.fxRatesUpdatedAt;
    const rawStamp = stamps && typeof stamps === 'object'
      ? stamps[ccy] : (typeof stamps === 'string' ? stamps : '');
    const updatedAt = isDateStr(String(rawStamp || '').slice(0, 10))
      ? String(rawStamp).slice(0, 10) : '';
    const day = isDateStr(String(today || '').slice(0, 10))
      ? String(today).slice(0, 10) : todayStr();
    const ageDays = updatedAt ? daysBetween(updatedAt, day) : null;
    const missing = !(Number.isFinite(rate) && rate > 0);
    const stale = missing || !updatedAt || ageDays > limit || ageDays < 0;
    const label = currencyLabel(ccy);
    return { code: ccy, label, rate: missing ? 0 : rate,
      updatedAt, ageDays, stale, missing,
      message: missing
        ? 'مفيش سعر تحويل معلن لـ' + label + ' — اكتبه من وضع المحاسب / العملات عشان يظهر المقابل بالجنيه'
        : !updatedAt
          ? 'سعر ' + label + ' المعلن من غير تاريخ تحديث مسجل — راجعه وحدّثه من وضع المحاسب / العملات قبل الاعتماد على المقابل بالجنيه'
          : ageDays > limit
            ? 'سعر ' + label + ' المعلن قديم: آخر تحديث ' + updatedAt +
              ' من ' + ageDays + ' يوم — حدّثه قبل الاعتماد على المقابل بالجنيه'
            : '' };
  }
  /* فحص مرفق قبل قراءة الملف أصلًا: نسخة المتصفح حدها أصغر لأن
   * المرفق يعيش في التخزين المحلي، فلا نقرأ ملفًا ضخمًا في الذاكرة
   * ثم نرفضه بعد التحويل لBase64. */
  function attachmentPreflight(meta, isBrowser) {
    const limit = isBrowser ? ATTACHMENT_MAX_BYTES_BROWSER
      : ATTACHMENT_MAX_BYTES;
    const error = validateAttachmentMeta(meta, limit);
    return { ok: !error, error: error || '', limit,
      isBrowser: !!isBrowser };
  }

  const DEFAULT_TAX_RATES = { vat: 14, schedule: 8, withholding: 1 };
  const TAX_RATES_NOTE = 'النسب الافتراضية قابلة للتعديل من الإعدادات، ومراجعتها وتطبيقها على كل نشاط مسؤولية المحاسب حسب القانون والتعليمات السارية وقت العملية';
  function compareVersions(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
    }
    return 0;
  }
  function updateInfoFromRelease(release, currentVersion) {
    const tag = String((release && (release.tag_name || release.name)) || '').trim();
    const version = tag.replace(/^v/i, '');
    if (!/^\d+\.\d+\.\d+$/.test(version))
      return { ok: false, error: 'ما قدرتش أقرأ رقم أحدث إصدار من GitHub' };
    const asset = ((release && release.assets) || []).find(a =>
      /\.exe$/i.test(String(a && a.name || ''))) || null;
    return { ok: true, currentVersion: String(currentVersion || ''),
      latestVersion: version, updateAvailable: compareVersions(version, currentVersion) > 0,
      releaseUrl: String((release && release.html_url) || ''),
      assetName: asset ? String(asset.name || '') : '',
      downloadUrl: asset ? String(asset.browser_download_url || '') : '',
      publishedAt: String((release && release.published_at) || '') };
  }
  /* فحص سلامة عند الفتح (26.0.5): كشف فقط، لا إصلاح صامت.
   * يطابق ميزان المراجعة، قيود كل سند، ومدفوع كل مستخلص مع
   * الأساس والسندات والخصومات والدفعات تحت الحساب. */
  function dataIntegrityCheck(state) {
    const st = state || {};
    const issues = [];
    const add = (type, severity, message, details) =>
      issues.push({ type, severity, message, details: details || '' });
    let journal = [];
    try { journal = accountantJournal(st); }
    catch (e) { add('journal_build', 'red', 'ما قدرناش نبني قيود المحاسب للفحص', String(e && e.message || e)); }
    let debit = 0, credit = 0;
    for (const e of journal) {
      const d = (e.lines || []).reduce((sum, l) => sum + toPiasters(l.debit), 0);
      const c = (e.lines || []).reduce((sum, l) => sum + toPiasters(l.credit), 0);
      debit += d; credit += c;
      if (!e.lines || !e.lines.length || d !== c)
        add('unbalanced_journal', 'red',
          'قيد غير متوازن: ' + (e.voucherNo || e.description || e.date || 'بدون رقم'),
          'مدين ' + fmt(fromPiasters(d)) + ' ودائن ' + fmt(fromPiasters(c)));
    }
    const trial = trialBalance(journal);
    const trialDiff = trial.reduce((sum, r) => sum + toPiasters(r.balance), 0);
    if (trialDiff !== 0)
      add('trial_balance', 'red', 'ميزان المراجعة مش متوازن',
        'الفرق ' + fmt(fromPiasters(Math.abs(trialDiff))) + ' جنيه');
    const derivedByTx = new Map();
    for (const e of journal) if (e.txId && e.type !== 'reversal') {
      if (!derivedByTx.has(e.txId)) derivedByTx.set(e.txId, []);
      derivedByTx.get(e.txId).push(e);
    }
    const reversalTx = new Set((st.journal || [])
      .filter(e => e.type === 'reversal' && e.txId).map(e => e.txId));
    const savedByTx = new Map();
    for (const e of st.journal || []) if (e.txId && e.type !== 'reversal') {
      if (!savedByTx.has(e.txId)) savedByTx.set(e.txId, []);
      savedByTx.get(e.txId).push(e);
    }
    for (const tx of st.transactions || []) {
      if (!tx.cancelled && !(savedByTx.get(tx.id) || []).length)
        add('missing_saved_voucher_journal', 'red',
          'سند من غير قيد محفوظ: ' + (tx.voucherNo || tx.id),
          'القيد المشتق موجود للعرض، لكن سجل القيد المحفوظ ناقص');
      if (tx.cancelled) {
        if (!reversalTx.has(tx.id))
          add('missing_reversal', 'amber',
            'سند ملغي من غير قيد عكسي محفوظ: ' + (tx.voucherNo || tx.id),
            'راجع السند في وضع المحاسب قبل الاعتماد على تقارير الفترة');
        continue;
      }
      const entries = derivedByTx.get(tx.id) || [];
      if (!entries.length)
        add('missing_voucher_journal', 'red',
          'سند من غير قيد محاسبي: ' + (tx.voucherNo || tx.id), '');
      else if (!entries.every(journalBalanced))
        add('unbalanced_voucher_journal', 'red',
          'قيد سند غير متوازن: ' + (tx.voucherNo || tx.id), '');
    }
    for (const b of st.billings || []) {
      const computed = billingPaidPiasters(st, b);
      const stored = Math.max(0, toPiasters(b.paid));
      const net = Math.max(0, toPiasters(billingNetOf(b)));
      if (stored !== computed)
        add('billing_paid_mismatch', 'amber',
          'مدفوع مستخلص مختلف عن مصادره: ' + (b.number || b.id),
          'المخزن ' + fmt(fromPiasters(stored)) + ' والمحسوب من الأساس والسندات ' +
          fmt(fromPiasters(computed)));
      if (computed > net)
        add('billing_overpaid', 'red',
          'مدفوع مستخلص أكبر من صافيه: ' + (b.number || b.id), '');
    }
    const seen = new Set();
    for (const table of ['transactions', 'billings', 'parties', 'projects', 'accounts']) {
      for (const item of st[table] || []) {
        if (!item || !item.id) continue;
        const key = table + ':' + item.id;
        if (seen.has(key)) add('duplicate_id', 'red', 'معرف مكرر في ' + table + ': ' + item.id, '');
        seen.add(key);
      }
    }
    return { ok: issues.length === 0,
      hasErrors: issues.some(i => i.severity === 'red'),
      checkedAt: new Date().toISOString(), issues,
      summary: { journalEntries: journal.length,
        transactions: (st.transactions || []).length,
        billings: (st.billings || []).length,
        trialDebit: fromPiasters(debit), trialCredit: fromPiasters(credit),
        trialDifference: fromPiasters(trialDiff) },
      message: issues.length
        ? 'فحص سلامة البيانات لقى ' + issues.length + ' ملحوظة — راجعها في وضع المحاسب، والبرنامج ما صلّحش حاجة لوحده'
        : 'فحص سلامة البيانات سليم: القيود وميزان المراجعة ومدفوع المستخلصات مترابطة' };
  }
  function voucherChangeSummary(state, before, after) {
    if (!before || !after) return '';
    const changes = [];
    const label = { date: 'التاريخ', description: 'الوصف', kind: 'النوع',
      fee: 'الرسوم', cancelReason: 'سبب الإلغاء' };
    for (const key of Object.keys(label)) {
      if (String(before[key] || '') !== String(after[key] || ''))
        changes.push(label[key] + ': «' + (before[key] || '—') + '» ← «' + (after[key] || '—') + '»');
    }
    const totalBefore = txEgpTotal(state, before), totalAfter = txEgpTotal(state, after);
    if (toPiasters(totalBefore) !== toPiasters(totalAfter))
      changes.push('الإجمالي: ' + fmt(totalBefore) + ' ← ' + fmt(totalAfter) + ' جنيه');
    if (JSON.stringify(before.lines || []) !== JSON.stringify(after.lines || []))
      changes.push('طرق الدفع/الحسابات اتغيرت (' + (before.lines || []).length +
        ' سطر ← ' + (after.lines || []).length + ' سطر)');
    if (JSON.stringify(before.allocations || []) !== JSON.stringify(after.allocations || []))
      changes.push('التوزيع على الجهات/المشاريع اتغير (' +
        (before.allocations || []).length + ' سطر ← ' +
        (after.allocations || []).length + ' سطر)');
    return changes.length ? changes.join('؛ ') : 'تعديل بلا تغيير في الحقول الأساسية';
  }
  /* غلاف النسخة المشفرة: AES-256-GCM بمفتاح مشتق من الباسورد
   * بـ PBKDF2-SHA256 (210 ألف تكرار) — نفس الصيغة في نسخة
   * الويندوز والمتصفح فالنسخة المشفرة تتفتح في أي واحدة. */
  const ENCRYPTED_BACKUP = {
    kdf: 'PBKDF2-SHA256', iterations: 210000, cipher: 'AES-256-GCM', keyBits: 256
  };
  const isEncryptedBackup = (parsed) => !!(parsed && typeof parsed === 'object' &&
    parsed.app === 'construction-erp' && parsed.encrypted === true);
  function validateEncryptedWrapper(parsed) {
    if (!isEncryptedBackup(parsed)) return 'الملف ده مش نسخة احتياطية مشفرة من البرنامج';
    if (parsed.cipher !== ENCRYPTED_BACKUP.cipher || parsed.kdf !== ENCRYPTED_BACKUP.kdf)
      return 'خوارزمية تشفير النسخة دي مش مدعومة في الإصدار الحالي';
    if (parsed.iterations !== undefined &&
        Number(parsed.iterations) !== ENCRYPTED_BACKUP.iterations)
      return 'عدد تكرار اشتقاق مفتاح النسخة دي (' + parsed.iterations +
        ') مش مدعوم في الإصدار الحالي — حدّث البرنامج وجرّب تاني';
    for (const f of ['salt', 'iv', 'data'])
      if (typeof parsed[f] !== 'string' || !parsed[f])
        return 'النسخة المشفرة ناقصة (حقل ' + f + ') — الملف تالف أو مش كامل';
    return null;
  }
  /* أرصدة العملات منفصلة، والمحوّل للجنيه بأسعار يدوية معلنة */
  function convertedLiquidity(state, rates) {
    const r = rates || (state.settings && state.settings.fxRates) || {};
    const rows = liquidityByCurrency(state).map(row => {
      const rate = row.code === 'EGP' ? 1 : Number(r[row.code]) || 0;
      return Object.assign({}, row, {
        rate, converted: rate > 0 ? money(row.total * rate) : null
      });
    });
    return {
      rows,
      totalEgp: money(rows.reduce((s2, x) => s2 + (x.converted || 0), 0)),
      missingRates: rows.filter(x => x.code !== 'EGP' && !(x.rate > 0)).map(x => x.code)
    };
  }

  /* ============================================================
   * المرحلة 4 (v14): مخازن موقع + طلب شراء وعروض وأمر توريد
   * واستلام + لوحة متابعة وتدفق نقدي متوقع.
   * نموذج التكلفة (موثق وملزم): الشراء على المخزن والصرف على
   * المشروع. الاستلام/الوارد بمورد ينشئ مستحق مورد (فاتورة مواد
   * source=goods_receipt) من غير أي نقدية، والصرف من المخزن
   * بسعر متوسط التكلفة هو اللي يرحّل التكلفة على المشروع
   * (ملخصه وكشفه ولوحة المتابعة من نفس الرقم). دفع المورد
   * يكون على المورد مربوطًا بالاستلام ومن غير تخصيص مشروع
   * (validateVoucher يمنع العكس) فالتكلفة لا تُحسب مرتين أبدًا.
   * الوارد من غير مورد = رصيد افتتاحي/تحويل بلا مستحق.
   * الجداول الجديدة اختيارية وإضافية فبيانات v13 تفتح وتستورد
   * بلا فقد، وصيغة النسخة الاحتياطية فضلت version 2.
   * ============================================================ */

  const MATERIAL_UNITS = ['طن', 'كجم', 'م3', 'م2', 'م.ط', 'عدد', 'شيكارة', 'لتر', 'لفة', 'مقطوعية'];
  const PR_STATUS = { draft: 'مسودة', approved: 'معتمد', rejected: 'مرفوض' };
  const QUOTE_STATUS = { received: 'وصل', selected: 'المعتمد', rejected: 'مرفوض' };
  const STOCK_KIND = { in: 'وارد مخزن', issue: 'صرف على مشروع', return: 'مرتجع من مشروع', transfer: 'تحويل بين مخازن', supplier_return: 'مرتجع مواد للمورد' };

  function nextDocNo(state, table, prefix) {
    const max = (state[table] || []).reduce((m, x) => {
      const n = parseInt(String((x && (x.number || x.code)) || '').split('-').pop(), 10);
      return Number.isFinite(n) ? Math.max(m, n) : m;
    }, 0);
    return prefix + '-' + String(max + 1).padStart(4, '0');
  }
  const nextMaterialCode = (state) => nextDocNo(state, 'materials', 'MAT');

  function validateMaterial(state, item, existing) {
    if (!item || !String(item.name || '').trim()) return 'اكتب اسم الصنف الأول';
    const limitErr = validateInputLimits(item, { existing: existing || null });
    if (limitErr) return limitErr;
    if (!String(item.unit || '').trim()) return 'اختار وحدة الصنف (طن، عدد، م3…)';
    const name = normSearch(item.name);
    const dup = (state.materials || []).some(m => m.id !== (existing && existing.id) &&
      m.id !== item.id && normSearch(m.name) === name && !isArchived(m));
    if (dup) return 'في صنف بنفس الاسم موجود أصلًا — استخدمه بدل ما تعمل صنفين لنفس الحاجة ويتشتت الرصيد';
    if (item.minQty !== undefined && item.minQty !== null && item.minQty !== '' &&
        !(Number(item.minQty) >= 0)) return 'حد تنبيه نقص الصنف مش صحيح';
    return null;
  }

  /* مخزن الموقع: 'main' = المخزن الرئيسي، أو معرف مشروع = مخزن
   * موقعه. الاسم من المشروع نفسه فلا رقم ولا اسم يتيم. */
  function locationLabel(state, locationId) {
    if (!locationId || locationId === 'main') return 'المخزن الرئيسي';
    const pr = byId(state.projects, locationId);
    return pr ? 'مخزن موقع «' + pr.name + '»' : 'مخزن موقع';
  }

  /* رصيد صنف (في موقع معين أو إجمالي): الكمية والقيمة ومتوسط
   * التكلفة من حركات المخزن نفسها — مصدر واحد لكل الشاشات.
   * القيمة = وارد − صرف + مرتجع بالمبالغ المسجلة على الحركات. */
  function stockBalance(state, materialId, locationId) {
    let qty = 0, value = 0, inQty = 0, inValue = 0, lastPrice = 0, lastDate = '';
    for (const mv of state.stockMoves || []) {
      if (mv.materialId !== materialId) continue;
      const q = qtyRound(mv.qty), amt = toPiasters(mv.amount);
      const fromLoc = mv.locationId || 'main';
      const toLoc = mv.toLocationId || null;
      if (mv.kind === 'transfer') {
        if (!locationId) continue;
        if (fromLoc === locationId) { qty -= q; value -= amt; }
        if (toLoc === locationId) { qty += q; value += amt; }
        continue;
      }
      if (locationId && fromLoc !== locationId) continue;
      if (mv.kind === 'in') {
        qty += q; value += amt; inQty += q; inValue += amt;
        if (String(mv.date || '') >= lastDate && Number(mv.unitPrice) > 0) {
          lastDate = String(mv.date || ''); lastPrice = money(mv.unitPrice);
        }
      } else if (mv.kind === 'issue' || mv.kind === 'supplier_return') {
        qty -= q; value -= amt;
      } else if (mv.kind === 'return') { qty += q; value += amt; }
    }
    qty = qtyRound(qty);
    const avg = qty > 0 ? money(fromPiasters(value) / qty)
      : inQty > 0 ? money(fromPiasters(inValue) / inQty) : lastPrice;
    return { qty, value: fromPiasters(value), avgCost: avg, lastPrice };
  }
  /* كل أرصدة المخزون: صف لكل صنف×موقع فيه حركة، + إجمالي الصنف */
  function stockSummary(state) {
    const rows = [];
    const seen = new Set();
    for (const mv of state.stockMoves || []) {
      const locations = [mv.locationId || 'main'];
      if (mv.kind === 'transfer' && mv.toLocationId) locations.push(mv.toLocationId);
      for (const loc of locations) {
        const key = mv.materialId + '|' + loc;
        if (seen.has(key)) continue;
        seen.add(key);
        const mat = byId(state.materials, mv.materialId);
        const bal = stockBalance(state, mv.materialId, loc);
        rows.push({
          materialId: mv.materialId, material: mat,
          locationId: loc,
          locationLabel: locationLabel(state, loc),
          qty: bal.qty, value: bal.value, avgCost: bal.avgCost
        });
      }
    }
    return rows.sort((a, b) =>
      String((a.material && a.material.name) || '').localeCompare(String((b.material && b.material.name) || ''), 'ar') ||
      a.locationLabel.localeCompare(b.locationLabel, 'ar'));
  }
  const inventoryValue = (state) =>
    fromPiasters(stockSummary(state).reduce((s, r) => s + toPiasters(r.value), 0));

  /* تكلفة المواد على مشروع: صرف − مرتجع (نفس رقم الملخص والكشف
   * ولوحة المتابعة وقيد وضع المحاسب) */
  function projectMaterialsCost(state, projectId) {
    let total = 0;
    for (const mv of state.stockMoves || []) {
      if (mv.projectId !== projectId) continue;
      if (mv.kind === 'issue') total += toPiasters(mv.amount);
      else if (mv.kind === 'return') total -= toPiasters(mv.amount);
    }
    return fromPiasters(total);
  }
  /* صافي المصروف لصنف على مشروع (لمنع مرتجع أكبر من المصروف) */
  function projectMaterialNetQty(state, projectId, materialId) {
    let q = 0;
    for (const mv of state.stockMoves || []) {
      if (mv.projectId !== projectId || mv.materialId !== materialId) continue;
      if (mv.kind === 'issue') q += qtyRound(mv.qty);
      else if (mv.kind === 'return') q -= qtyRound(mv.qty);
    }
    return qtyRound(q);
  }

  /* تجهيز حركة مخزن والتحقق منها وحساب قيمتها:
   * - وارد: كمية×سعر؛ بمورد ينشئ مستحق مورد مربوطًا بها.
   * - صرف: ممنوع أكبر من رصيد الموقع، وبمتوسط تكلفة الموقع
   *   (صرف الرصيد كله يأخذ القيمة كلها فلا يفضل كسر قرش).
   * - مرتجع: ممنوع أكبر من صافي المصروف على المشروع، وبمتوسط
   *   تكلفة الصنف. يرجع {move, billing|null} أو {error}. */
  function prepareStockMove(state, raw) {
    const mv = Object.assign({}, raw || {});
    const limitErr = validateInputLimits(mv);
    if (limitErr) return { error: limitErr };
    if (!['in', 'issue', 'return', 'transfer', 'supplier_return'].includes(mv.kind)) return { error: 'نوع حركة المخزن مش معروف' };
    const mat = byId(state.materials, mv.materialId);
    if (!mat) return { error: 'اختار الصنف الأول' };
    if (isArchived(mat)) return { error: 'الصنف «' + mat.name + '» مؤرشف — استعده من الأرشيف الأول لو لسه بيتحرك' };
    if (!isDateStr(String(mv.date || '').slice(0, 10))) return { error: 'اكتب تاريخ صحيح لحركة المخزن' };
    mv.date = String(mv.date).slice(0, 10);
    const perr = periodCloseError(state, mv.date, 'تسجيل حركة مخزن');
    if (perr) return { error: perr };
    mv.qty = qtyRound(mv.qty);
    if (!(mv.qty > 0)) return { error: 'اكتب كمية أكبر من صفر' };
    mv.locationId = mv.locationId || 'main';
    if (mv.locationId !== 'main' && !byId(state.projects, mv.locationId))
      return { error: 'مخزن الموقع المختار مش موجود' };
    const latestSameMaterial = (state.stockMoves || [])
      .filter(x => x.materialId === mv.materialId && x.id !== mv.id)
      .map(x => String(x.date || '').slice(0, 10)).sort().pop();
    if (latestSameMaterial && mv.date < latestSameMaterial)
      return { error: 'في حركات مخزن أحدث لنفس الصنف بتاريخ ' + latestSameMaterial +
        ' مبنية على رصيده ومتوسط تكلفته — ما ينفعش تسجل حركة بتاريخ أقدم منها عشان المتوسط والرصيد ما يتلخبطوش. سجلها بتاريخ النهاردة أو احذف الأحدث الأول بالترتيب' };
    let billing = null;
    if (mv.kind === 'in') {
      mv.unitPrice = money(mv.unitPrice);
      if (!(mv.unitPrice >= 0)) return { error: 'سعر الوحدة مش صحيح' };
      mv.amount = money(mv.qty * mv.unitPrice);
      mv.projectId = mv.locationId !== 'main' ? mv.locationId : (mv.projectId || null);
      if (mv.supplierId) {
        const sup = byId(state.parties, mv.supplierId);
        if (!sup) return { error: 'المورد المختار مش موجود' };
        if (mv.amount <= 0)
          return { error: 'الوارد بمورد لازم يكون له سعر عشان يتسجل مستحق المورد صح — اكتب سعر الوحدة، أو شيل المورد لو ده رصيد افتتاحي' };
        const vat = money(mv.vat || 0);
        const taxWithheld = money(mv.taxWithheld || 0);
        const penalty = money(mv.penalty || 0);
        const materialsDeduction = money(mv.materialsDeduction || 0);
        const retentionPctProvided = mv.retentionPct !== undefined &&
          mv.retentionPct !== null && String(mv.retentionPct).trim() !== '';
        const retention = retentionPctProvided
          ? (Number(mv.retentionPct) > 0
            ? retentionAmountOf(mv.amount, Number(mv.retentionPct), 0) : 0)
          : money(mv.retention || 0);
        if ([vat, taxWithheld, penalty, materialsDeduction, retention]
            .some(v => !(v >= 0)))
          return { error: 'ضريبة أو احتجاز أو خصم وارد المخزن برقم مش صحيح' };
        const net = money(mv.amount - retention - taxWithheld -
          penalty - materialsDeduction + vat);
        if (net < 0)
          return { error: 'صافي مستحق مورد وارد المخزن طالع بالسالب — راجع الضريبة والاحتجاز والخصومات' };
        billing = {
          id: mv.billingId || null, kind: 'supplier_invoice',
          partyId: mv.supplierId, projectId: null, date: mv.date,
          dueDate: mv.dueDate || null, gross: mv.amount, net,
          retention, retentionPct: retentionPctProvided ? Number(mv.retentionPct) : 0,
          taxWithheld, vat, taxType: mv.taxType || null,
          penalty, materialsDeduction, certLines: [],
          source: 'goods_receipt', goodsReceiptId: mv.receiptId || null,
          number: mv.number || '',
          description: 'وارد مخزن: ' + mat.name + ' — ' + mv.qty + ' ' + mat.unit +
            ' في ' + locationLabel(state, mv.locationId)
        };
      } else {
        mv.supplierId = null; mv.billingId = null;
      }
    } else if (mv.kind === 'transfer') {
      mv.toLocationId = mv.toLocationId || null;
      if (!mv.toLocationId)
        return { error: 'اختار المخزن اللي المواد هتتحول له' };
      if (mv.toLocationId === mv.locationId)
        return { error: 'مخزن المصدر والوجهة لازم يكونوا مختلفين' };
      if (mv.toLocationId !== 'main' && !byId(state.projects, mv.toLocationId))
        return { error: 'مخزن الوجهة المختار مش موجود' };
      const bal = stockBalance(state, mv.materialId, mv.locationId);
      if (mv.qty > bal.qty + 0.0005)
        return { error: 'مش هينفع تحوّل ' + mv.qty + ' ' + mat.unit + ' من «' + mat.name +
          '» لأن رصيد ' + locationLabel(state, mv.locationId) + ' ' + bal.qty + ' ' + mat.unit + ' بس' };
      mv.unitPrice = bal.avgCost;
      mv.amount = mv.qty >= bal.qty - 0.0005 ? bal.value : money(mv.qty * bal.avgCost);
      mv.projectId = null; mv.supplierId = null; mv.billingId = null;
      mv.boqItemId = null; mv.boqDescription = '';
    } else if (mv.kind === 'supplier_return') {
      if (!mv.supplierId || !byId(state.parties, mv.supplierId))
        return { error: 'اختار المورد اللي المواد راجعة له' };
      if (mv.projectId && !byId(state.projects, mv.projectId))
        return { error: 'المشروع المختار مش موجود' };
      const bal = stockBalance(state, mv.materialId, mv.locationId);
      if (mv.qty > bal.qty + 0.0005)
        return { error: 'مرتجع المورد ' + mv.qty + ' ' + mat.unit + ' أكبر من رصيد ' +
          locationLabel(state, mv.locationId) + ' (' + bal.qty + ' ' + mat.unit + ')' };
      mv.unitPrice = bal.avgCost;
      mv.amount = mv.qty >= bal.qty - 0.0005 ? bal.value : money(mv.qty * bal.avgCost);
      if (mv.billingId) {
        const linked = byId(state.billings, mv.billingId);
        if (!linked) return { error: 'فاتورة / استلام المورد المرتبط بالمرتجع مش موجود' };
        if (linked.partyId !== mv.supplierId)
          return { error: 'مرتجع المواد مربوط بفاتورة مورد تاني — اختار فاتورة نفس المورد' };
        if (linked.kind === 'client_cert' || linked.status === 'rejected')
          return { error: 'مرتجع المواد يتربط بفاتورة مورد / استلام مواد بس' };
        if (toPiasters(mv.amount) > toPiasters(billingRemaining(state, linked)))
          return { error: 'قيمة مرتجع المواد (' + fmt(mv.amount) +
            ' جنيه) أكبر من متبقي فاتورة المورد (' +
            fmt(billingRemaining(state, linked)) + ' جنيه) — راجع الكمية أو الفاتورة' };
      }
      mv.boqItemId = null; mv.boqDescription = '';
    } else {
      if (!mv.projectId || !byId(state.projects, mv.projectId))
        return { error: mv.kind === 'issue' ? 'اختار المشروع اللي المواد هتتصرف عليه' : 'اختار المشروع اللي المواد راجعة منه' };
      if (mv.boqItemId) {
        const boq = effectiveBoqItems(state, mv.projectId)
          .find(b => b.id === mv.boqItemId);
        if (!boq) return { error: 'بند المقايسة المختار مش موجود في مقايسة المشروع ده' };
        mv.boqDescription = boq.description;
      } else { mv.boqItemId = null; mv.boqDescription = ''; }
      mv.supplierId = null; mv.billingId = null;
      if (mv.kind === 'issue') {
        const bal = stockBalance(state, mv.materialId, mv.locationId);
        if (mv.qty > bal.qty + 0.0005)
          return { error: 'مش هينفع تصرف ' + mv.qty + ' ' + mat.unit + ' من «' + mat.name +
            '» لأن رصيد ' + locationLabel(state, mv.locationId) + ' ' + bal.qty + ' ' + mat.unit +
            ' بس. سجّل وارد الأول أو اصرف من مخزن موقع تاني فيه رصيد' };
        mv.unitPrice = bal.avgCost;
        mv.amount = mv.qty >= bal.qty - 0.0005 ? bal.value : money(mv.qty * bal.avgCost);
      } else {
        const net = projectMaterialNetQty(state, mv.projectId, mv.materialId);
        if (mv.qty > net + 0.0005)
          return { error: 'المرتجع ' + mv.qty + ' ' + mat.unit + ' أكبر من صافي اللي اتصرف من «' +
            mat.name + '» على المشروع ده (' + net + ' ' + mat.unit + ') — راجع الكمية' };
        let netQtyLoc = 0, netCostLoc = 0, netCostAll = 0;
        for (const x of state.stockMoves || []) {
          if (x.projectId !== mv.projectId || x.materialId !== mv.materialId) continue;
          if (x.kind === 'issue') {
            netCostAll += toPiasters(x.amount);
            if ((x.locationId || 'main') === mv.locationId) {
              netQtyLoc += qtyRound(x.qty); netCostLoc += toPiasters(x.amount);
            }
          } else if (x.kind === 'return') {
            netCostAll -= toPiasters(x.amount);
            if ((x.locationId || 'main') === mv.locationId) {
              netQtyLoc -= qtyRound(x.qty); netCostLoc -= toPiasters(x.amount);
            }
          }
        }
        netQtyLoc = qtyRound(netQtyLoc);
        if (mv.qty >= net - 0.0005) {
          mv.amount = fromPiasters(Math.max(0, netCostAll));
        } else if (netQtyLoc >= mv.qty - 0.0005 && netQtyLoc > 0) {
          mv.amount = mv.qty >= netQtyLoc - 0.0005
            ? fromPiasters(Math.max(0, netCostLoc))
            : money(fromPiasters(Math.max(0, netCostLoc)) / netQtyLoc * mv.qty);
        } else {
          mv.amount = money(fromPiasters(Math.max(0, netCostAll)) / net * mv.qty);
        }
        mv.unitPrice = mv.qty > 0 ? money(mv.amount / mv.qty) : 0;
      }
    }
    mv.note = String(mv.note || '').trim();
    mv.responsible = String(mv.responsible || '').trim();
    const amountLimitErr = validateMoneyValue(mv.amount, 'قيمة حركة المخزن');
    if (amountLimitErr) return { error: amountLimitErr };
    if (billing) {
      const billingLimitErr = validateMoneyValue(billing.gross, 'قيمة وارد المخزن') ||
        validateMoneyValue(billing.net, 'صافي مستحق وارد المخزن');
      if (billingLimitErr) return { error: billingLimitErr };
    }
    return { move: mv, billing };
  }

  /* قيد حركة المخزن (وضع المحاسب فقط، متوازن دائمًا) */
  function buildStockJournal(state, mv) {
    if (!mv || !(Number(mv.amount) > 0)) return null;
    const mat = byId(state.materials, mv.materialId);
    const pr = byId(state.projects, mv.projectId);
    const lines = [];
    const add = (code, debit, credit) => {
      if (toPiasters(debit) === 0 && toPiasters(credit) === 0) return;
      lines.push({ code, account: chartNameOf(state, code), debit: money(debit), credit: money(credit) });
    };
    let description = '';
    if (mv.kind === 'issue') {
      add('5010', mv.amount, 0); add('1160', 0, mv.amount);
      description = 'صرف مواد على مشروع' + (pr ? ' «' + pr.name + '»' : '');
    } else if (mv.kind === 'return') {
      add('1160', mv.amount, 0); add('5010', 0, mv.amount);
      description = 'مرتجع مواد من مشروع' + (pr ? ' «' + pr.name + '»' : '');
    } else if (mv.kind === 'supplier_return') {
      add('2010', mv.amount, 0); add('1160', 0, mv.amount);
      description = 'مرتجع مواد للمورد';
    } else if (mv.kind === 'transfer') {
      return null;
    } else if (mv.kind === 'in' && !mv.supplierId) {
      add('1160', mv.amount, 0); add('3010', 0, mv.amount);
      description = 'وارد مخزن بلا مورد (رصيد افتتاحي / تحويل)';
    } else return null; // وارد بمورد: قيده في مستحق الاستلام
    return {
      date: mv.date, voucherNo: mv.number || '',
      description: description + (mat ? ' — ' + mat.name + ' ' + mv.qty + ' ' + mat.unit : ''),
      lines, stockMoveId: mv.id, derived: true
    };
  }

  function stockMoveChangeError(state, existing, candidate) {
    if (!existing) return null;
    const moves = (state.stockMoves || []).map((mv, index) =>
      Object.assign({}, mv, { _seq: Number(mv.seq) || index + 1 }));
    const existingSeq = Number(existing.seq) ||
      ((state.stockMoves || []).findIndex(x => x.id === existing.id) + 1);
    const later = moves.some(x => x.id !== existing.id &&
      x.materialId === existing.materialId &&
      (String(x.date || '') > String(existing.date || '') ||
       (String(x.date || '') === String(existing.date || '') && x._seq > existingSeq)));
    if (later)
      return 'في حركات مخزن أحدث لنفس الصنف مبنية على رصيده ومتوسط تكلفته — عدّل أو احذف الأحدث الأول بالترتيب عشان الرصيد ما يبقاش بالسالب أو المتوسط يتلخبط';
    const simulated = moves.filter(x => x.id !== existing.id);
    if (candidate) simulated.push(Object.assign({}, candidate, { _seq: existingSeq }));
    simulated.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) ||
      a._seq - b._seq);
    const balances = new Map();
    const projectNet = new Map();
    for (const mv of simulated) {
      const q = qtyRound(mv.qty), amt = toPiasters(mv.amount);
      const apply = (loc, dq, dv) => {
        const key = mv.materialId + '|' + (loc || 'main');
        const cur = balances.get(key) || { qty: 0, value: 0 };
        cur.qty = qtyRound(cur.qty + dq); cur.value += dv;
        balances.set(key, cur);
        return cur;
      };
      let cur = null;
      if (mv.kind === 'in' || mv.kind === 'return')
        cur = apply(mv.locationId, q, amt);
      else if (mv.kind === 'issue' || mv.kind === 'supplier_return')
        cur = apply(mv.locationId, -q, -amt);
      else if (mv.kind === 'transfer') {
        cur = apply(mv.locationId, -q, -amt);
        apply(mv.toLocationId, q, amt);
      }
      if (cur && (cur.qty < -0.0005 || cur.value < 0))
        return 'التعديل ده هيخلي رصيد المخزن بالسالب في تاريخ ' + (mv.date || '') +
          ' — راجع ترتيب الحركات والكميات';
      if (mv.projectId && (mv.kind === 'issue' || mv.kind === 'return')) {
        const key = mv.projectId + '|' + mv.materialId;
        const net = qtyRound((projectNet.get(key) || 0) +
          (mv.kind === 'issue' ? q : -q));
        projectNet.set(key, net);
        if (net < -0.0005)
          return 'التعديل ده هيخلي مرتجع المشروع أكبر من اللي اتصرف عليه — راجع الحركات بالترتيب';
      }
    }
    return null;
  }

  /* ---------- طلب شراء وعروض أسعار وأمر توريد واستلام ---------- */
  function cleanDocLines(state, lines, opts) {
    opts = opts || {};
    const out = [];
    for (const l of lines || []) {
      if (!l || typeof l !== 'object') continue;
      const qty = qtyRound(l.qty);
      const description = String(l.description || '').trim();
      if (!description && !l.materialId && !(qty > 0)) continue;
      const mat = l.materialId ? byId(state.materials, l.materialId) : null;
      if (l.materialId && !mat) return { error: 'في بند بيشير لصنف مش موجود في المخزن' };
      if (!description && !mat) return { error: 'في بند من غير وصف ولا صنف' };
      if (!(qty > 0)) return { error: 'كمية بند «' + (description || mat.name) + '» لازم تكون أكبر من صفر' };
      const line = {
        materialId: mat ? mat.id : null,
        description: description || mat.name,
        unit: String(l.unit || (mat && mat.unit) || '').trim(),
        qty,
        /* ربط اختياري ببند مقايسة (فكرة 5): بيتنقل مع البند من
         * طلب الشراء للعرض لأمر التوريد للاستلام بلا تغيير سير */
        boqItemId: l.boqItemId ? String(l.boqItemId) : null,
        boqDescription: String(l.boqDescription || '').trim()
      };
      if (description.length > MAX_TEXT_LENGTH)
        return { error: 'وصف بند «' + description.slice(0, 40) +
          '…» طويل زيادة — الحد الأقصى ' + MAX_TEXT_LENGTH + ' حرف' };
      if (opts.priced) {
        const price = Number(l.unitPrice);
        if (!Number.isFinite(price) || price < 0)
          return { error: 'سعر وحدة بند «' + line.description + '» مش صحيح' };
        const priceLimitErr = validateMoneyValue(price,
          'سعر وحدة بند «' + line.description + '»');
        if (priceLimitErr) return { error: priceLimitErr };
        line.unitPrice = money(price);
        line.total = money(qty * line.unitPrice);
        const lineLimitErr = validateMoneyValue(line.total,
          'قيمة بند «' + line.description + '»');
        if (lineLimitErr) return { error: lineLimitErr };
      }
      out.push(line);
    }
    if (!out.length) return { error: 'اكتب بند واحد على الأقل' };
    return { lines: out };
  }
  const docLinesTotal = (lines) =>
    fromPiasters((lines || []).reduce((s, l) =>
      s + toPiasters(l.total != null ? l.total : money((Number(l.qty) || 0) * (Number(l.unitPrice) || 0))), 0));

  function validatePurchaseRequest(state, raw) {
    const item = Object.assign({}, raw || {});
    const limitErr = validateInputLimits(item);
    if (limitErr) return { error: limitErr };
    if (!isDateStr(String(item.date || '').slice(0, 10))) return { error: 'اكتب تاريخ صحيح لطلب الشراء' };
    item.date = String(item.date).slice(0, 10);
    if (item.projectId && !byId(state.projects, item.projectId))
      return { error: 'المشروع المختار مش موجود' };
    item.projectId = item.projectId || null;
    if (item.neededDate && !isDateStr(String(item.neededDate).slice(0, 10)))
      return { error: 'تاريخ الاحتياج مش صحيح' };
    item.neededDate = item.neededDate ? String(item.neededDate).slice(0, 10) : null;
    item.status = item.status || 'draft';
    if (!PR_STATUS[item.status]) return { error: 'حالة طلب الشراء مش معروفة' };
    const cleaned = cleanDocLines(state, item.lines);
    if (cleaned.error) return cleaned;
    item.lines = cleaned.lines;
    for (const l of item.lines) {
      if (!l.boqItemId) continue;
      if (!item.projectId)
        return { error: 'بند «' + l.description + '» مربوط ببند مقايسة — اختار مشروع الطلب الأول عشان الربط يبقى على مقايسته' };
      const boq = effectiveBoqItems(state, item.projectId)
        .find(b => b.id === l.boqItemId);
      if (!boq)
        return { error: 'بند المقايسة المربوط ببند «' + l.description + '» مش موجود في مقايسة المشروع ده — اختار بند من مقايسته أو شيل الربط' };
      l.boqDescription = boq.description;
    }
    item.note = String(item.note || '').trim();
    item.requestedBy = String(item.requestedBy || '').trim();
    return { item };
  }

  function validateQuotation(state, raw) {
    const item = Object.assign({}, raw || {});
    const limitErr = validateInputLimits(item);
    if (limitErr) return { error: limitErr };
    const req = byId(state.purchaseRequests, item.requestId);
    if (!req) return { error: 'اختار طلب الشراء الأول' };
    if (req.status !== 'approved')
      return { error: 'طلب الشراء «' + (req.number || '') + '» لسه ' +
        (PR_STATUS[req.status] || req.status) + ' — اعتمده الأول وبعدين اطلب عروض أسعار' };
    const sup = byId(state.parties, item.supplierId);
    if (!sup) return { error: 'اختار المورد صاحب العرض' };
    if (!isDateStr(String(item.date || '').slice(0, 10))) return { error: 'اكتب تاريخ صحيح لعرض السعر' };
    item.date = String(item.date).slice(0, 10);
    if (item.validUntil && !isDateStr(String(item.validUntil).slice(0, 10)))
      return { error: 'تاريخ انتهاء العرض مش صحيح' };
    item.validUntil = item.validUntil ? String(item.validUntil).slice(0, 10) : null;
    item.status = item.status || 'received';
    if (!QUOTE_STATUS[item.status]) return { error: 'حالة عرض السعر مش معروفة' };
    const cleaned = cleanDocLines(state, item.lines, { priced: true });
    if (cleaned.error) return cleaned;
    item.lines = cleaned.lines;
    item.partialQuote = item.partialQuote === true || item.allowPartial === true;
    if (!item.partialQuote) {
      const keyOf = (l) => l.materialId || normSearch(l.description);
      const quoted = new Map();
      for (const l of item.lines)
        quoted.set(keyOf(l), qtyRound((quoted.get(keyOf(l)) || 0) + qtyRound(l.qty)));
      for (const reqLine of req.lines || []) {
        const have = quoted.get(keyOf(reqLine)) || 0;
        if (have + 0.0005 < qtyRound(reqLine.qty))
          return { error: 'عرض السعر مش مغطي طلب الشراء: بند «' +
            (reqLine.description || '') + '» مطلوب ' + qtyRound(reqLine.qty) +
            ' ' + (reqLine.unit || '') + ' والعرض فيه ' + have +
            ' بس. كمّل العرض أو علّمه «عرض جزئي» لو ده قصدك فعلًا' };
      }
    }
    item.total = docLinesTotal(item.lines);
    const totalLimitErr = validateMoneyValue(item.total, 'إجمالي عرض السعر');
    if (totalLimitErr) return { error: totalLimitErr };
    item.deliveryDays = Math.max(0, Math.round(Number(item.deliveryDays) || 0));
    item.note = String(item.note || '').trim();
    return { item };
  }
  const quotationTotal = (q) => money(q && q.total != null ? q.total : docLinesTotal(q && q.lines));
  function purchaseRequestEditError(state, existing, item) {
    if (!existing || !item) return null;
    const hasQuotes = (state.quotations || []).some(q => q.requestId === existing.id);
    const hasOrders = (state.purchaseOrders || []).some(o => o.requestId === existing.id);
    if (!hasQuotes && !hasOrders) return null;
    const normLines = (lines) => JSON.stringify((lines || []).map(l => ({
      materialId: l.materialId || null,
      description: String(l.description || '').trim(),
      unit: String(l.unit || '').trim(), qty: qtyRound(l.qty),
      boqItemId: l.boqItemId || null
    })));
    if (normLines(existing.lines) !== normLines(item.lines) ||
        (existing.projectId || null) !== (item.projectId || null) ||
        String(existing.date || '') !== String(item.date || '') ||
        (existing.status === 'approved' && item.status !== 'approved'))
      return 'طلب الشراء ده عليه عروض أسعار' + (hasOrders ? ' وأمر توريد' : '') +
        ' أصلًا — ما ينفعش تعدّل بنوده أو ترجّعه مسودة، اعمل طلب جديد بالتعديل عشان العروض ما تبقاش على طلب مختلف';
    return null;
  }

  /* مقارنة عروض طلب شراء: الأرخص أولًا، وفرق كل عرض عن الأرخص */
  function compareQuotations(state, requestId) {
    const rows = (state.quotations || [])
      .filter(q => q.requestId === requestId)
      .map(q => ({
        quotation: q, supplier: byId(state.parties, q.supplierId),
        total: quotationTotal(q), status: q.status || 'received',
        hasOrder: (state.purchaseOrders || []).some(o =>
          o.quotationId === q.id && o.status !== 'cancelled')
      }))
      .sort((a, b) => a.total - b.total);
    const cheapest = rows.length ? rows[0].total : 0;
    rows.forEach((r, i) => {
      r.rank = i + 1;
      r.isCheapest = i === 0;
      r.diffFromCheapest = money(r.total - cheapest);
    });
    return rows;
  }

  /* أمر توريد من العرض المعتمد فقط — بنوده وأسعاره من العرض نفسه
   * فلا رقم يتكتب مرتين ولا يختلف عن العرض. */
  function buildPurchaseOrder(state, raw) {
    const data = raw || {};
    const limitErr = validateInputLimits(data);
    if (limitErr) return { error: limitErr };
    const quote = byId(state.quotations, data.quotationId);
    if (!quote) return { error: 'اختار عرض السعر المعتمد الأول' };
    if (quote.status !== 'selected')
      return { error: 'عرض السعر ده مش هو المعتمد — اختاره من مقارنة العروض الأول وبعدين اعمل أمر التوريد' };
    const req = byId(state.purchaseRequests, quote.requestId);
    if (!req || req.status !== 'approved')
      return { error: 'طلب الشراء المرتبط بالعرض مش معتمد — اعتمده الأول' };
    if ((state.purchaseOrders || []).some(o =>
        o.quotationId === quote.id && o.status !== 'cancelled'))
      return { error: 'في أمر توريد معمول من العرض ده أصلًا — افتحه بدل ما تعمل أمرين لنفس العرض' };
    if (!isDateStr(String(data.date || '').slice(0, 10))) return { error: 'اكتب تاريخ صحيح لأمر التوريد' };
    if (data.expectedDate && !isDateStr(String(data.expectedDate).slice(0, 10)))
      return { error: 'تاريخ التوريد المتوقع مش صحيح' };
    const item = {
      id: data.id || null, date: String(data.date).slice(0, 10),
      requestId: req.id, quotationId: quote.id, supplierId: quote.supplierId,
      projectId: req.projectId || null,
      expectedDate: data.expectedDate ? String(data.expectedDate).slice(0, 10)
        : (quote.deliveryDays ? addDays(String(data.date).slice(0, 10), quote.deliveryDays) : null),
      lines: (quote.lines || []).map(l => Object.assign({}, l)),
      total: quotationTotal(quote), status: 'open',
      note: String(data.note || '').trim()
    };
    const totalLimitErr = validateMoneyValue(item.total, 'إجمالي أمر التوريد');
    if (totalLimitErr) return { error: totalLimitErr };
    return { item };
  }

  /* حالة أمر التوريد مشتقة من الاستلامات الفعلية: مستلم جزئيًا/
   * كاملًا وقيمة الباقي — من نفس إذون الاستلام، بلا حالة مخزنة
   * ممكن تختلف عن الواقع (المخزن بس open/cancelled). */
  function purchaseOrderStatus(state, order) {
    if (!order) return { status: 'open', lines: [], orderedValue: 0, receivedValue: 0, remainingValue: 0 };
    const receivedByKey = {};
    let receivedValue = 0;
    for (const g of state.goodsReceipts || []) {
      if (g.orderId !== order.id) continue;
      for (const l of g.lines || []) {
        const key = l.materialId || normSearch(l.description);
        receivedByKey[key] = qtyRound((receivedByKey[key] || 0) + qtyRound(l.qty));
        receivedValue += toPiasters(l.total != null ? l.total
          : money((Number(l.qty) || 0) * (Number(l.unitPrice) || 0)));
      }
    }
    const leftByKey = Object.assign({}, receivedByKey);
    const lines = (order.lines || []).map(l => {
      const key = l.materialId || normSearch(l.description);
      const receivedQty = Math.min(qtyRound(leftByKey[key] || 0), qtyRound(l.qty));
      leftByKey[key] = qtyRound((leftByKey[key] || 0) - receivedQty);
      const remainingQty = qtyRound(qtyRound(l.qty) - receivedQty);
      return Object.assign({}, l, {
        receivedQty, remainingQty,
        remainingValue: money(remainingQty * Number(l.unitPrice || 0))
      });
    });
    const orderedValue = docLinesTotal(order.lines);
    const allReceived = lines.length > 0 && lines.every(l => l.remainingQty <= 0.0005);
    const anyReceived = lines.some(l => l.receivedQty > 0);
    return {
      status: order.status === 'cancelled' ? 'cancelled'
        : allReceived ? 'received' : anyReceived ? 'partial' : 'open',
      statusLabel: order.status === 'cancelled' ? 'ملغي'
        : allReceived ? 'استلم كله' : anyReceived ? 'استلم جزء' : 'لسه ما استلمش',
      lines, orderedValue,
      receivedValue: fromPiasters(receivedValue),
      remainingValue: fromPiasters(lines.reduce((sum, l) =>
        sum + toPiasters(l.remainingValue), 0))
    };
  }

  /* إذن استلام: يرحّل وارد المخزن فعليًا وينشئ مستحق المورد في
   * خطوة واحدة مترابطة. الكمية المستلمة تراكميًا لا تعدّي أمر
   * التوريد. يرجع {receipt, moves, billing} أو {error}. */
  function prepareGoodsReceipt(state, raw) {
    const data = raw || {};
    const limitErr = validateInputLimits(data);
    if (limitErr) return { error: limitErr };
    const order = byId(state.purchaseOrders, data.orderId);
    if (!order) return { error: 'اختار أمر التوريد اللي الاستلام عليه' };
    if (order.status === 'cancelled') return { error: 'أمر التوريد ده ملغي — ما ينفعش تستلم عليه' };
    if (!isDateStr(String(data.date || '').slice(0, 10))) return { error: 'اكتب تاريخ صحيح لإذن الاستلام' };
    const date = String(data.date).slice(0, 10);
    const perr = periodCloseError(state, date, 'تسجيل إذن استلام');
    if (perr) return { error: perr };
    const locationId = data.locationId || 'main';
    if (locationId !== 'main' && !byId(state.projects, locationId))
      return { error: 'مخزن الموقع المختار مش موجود' };
    const cleaned = cleanDocLines(state, data.lines, { priced: true });
    if (cleaned.error) return cleaned;
    const status = purchaseOrderStatus(state, order);
    if (status.status === 'received')
      return { error: 'أمر التوريد «' + (order.number || '') + '» استلم كله أصلًا — مفيش باقي يستلم' };
    const wantByKey = {};
    for (const l of cleaned.lines) {
      if (!l.materialId)
        return { error: 'بند «' + l.description + '» مش مربوط بصنف مخزن — اربطه بصنف عشان يدخل رصيد المخزن' };
      wantByKey[l.materialId] = qtyRound((wantByKey[l.materialId] || 0) + l.qty);
    }
    const remainingByMaterial = {};
    const orderedByMaterial = {};
    const receivedByMaterial = {};
    const lineByMaterial = {};
    for (const ol of status.lines) {
      if (!ol.materialId) continue;
      remainingByMaterial[ol.materialId] = qtyRound(
        (remainingByMaterial[ol.materialId] || 0) + ol.remainingQty);
      orderedByMaterial[ol.materialId] = qtyRound(
        (orderedByMaterial[ol.materialId] || 0) + qtyRound(ol.qty));
      receivedByMaterial[ol.materialId] = qtyRound(
        (receivedByMaterial[ol.materialId] || 0) + ol.receivedQty);
      lineByMaterial[ol.materialId] = ol;
    }
    for (const materialId of Object.keys(wantByKey)) {
      if (!(materialId in remainingByMaterial)) continue;
      const want = wantByKey[materialId];
      const ol = lineByMaterial[materialId];
      if (want > remainingByMaterial[materialId] + 0.0005)
        return { error: 'استلام «' + ol.description + '» ' + want + ' ' + (ol.unit || '') +
          ' أكبر من الباقي في أمر التوريد (' + remainingByMaterial[materialId] + ' ' +
          (ol.unit || '') + ' من أصل ' + orderedByMaterial[materialId] +
          ' واستلم ' + receivedByMaterial[materialId] + ') — راجع الكمية' };
      delete wantByKey[materialId];
    }
    const extra = Object.keys(wantByKey).filter(k => wantByKey[k] > 0);
    if (extra.length) {
      const mat = byId(state.materials, extra[0]);
      return { error: 'صنف «' + ((mat && mat.name) || '') + '» مش موجود في أمر التوريد ده — الاستلام لازم يكون من بنود الأمر بس' };
    }
    const total = docLinesTotal(cleaned.lines);
    if (!(total > 0)) return { error: 'قيمة الاستلام صفر — اكتب أسعار البنود عشان مستحق المورد يتسجل صح' };
    const totalLimitErr = validateMoneyValue(total, 'قيمة إذن الاستلام');
    if (totalLimitErr) return { error: totalLimitErr };
    const sup = byId(state.parties, order.supplierId);
    const vat = money(data.vat || 0);
    const taxWithheld = money(data.taxWithheld || 0);
    const penalty = money(data.penalty || 0);
    const materialsDeduction = money(data.materialsDeduction || 0);
    const retentionPctProvided = data.retentionPct !== undefined &&
      data.retentionPct !== null && String(data.retentionPct).trim() !== '';
    const retention = retentionPctProvided
      ? (Number(data.retentionPct) > 0
        ? retentionAmountOf(total, Number(data.retentionPct), 0) : 0)
      : money(data.retention || 0);
    if ([vat, taxWithheld, penalty, materialsDeduction, retention]
        .some(v => !(v >= 0)))
      return { error: 'ضريبة أو احتجاز أو خصم إذن الاستلام برقم مش صحيح' };
    const net = money(total - retention - taxWithheld - penalty -
      materialsDeduction + vat);
    if (net < 0)
      return { error: 'صافي مستحق مورد إذن الاستلام طالع بالسالب — راجع الضريبة والاحتجاز والخصومات' };
    const receipt = {
      id: data.id || null, date, orderId: order.id,
      supplierId: order.supplierId, projectId: order.projectId || null,
      locationId, lines: cleaned.lines, total, net, vat, taxWithheld,
      taxType: data.taxType || null, penalty, materialsDeduction,
      retention, retentionPct: retentionPctProvided ? Number(data.retentionPct) : 0,
      dueDate: data.dueDate && isDateStr(String(data.dueDate).slice(0, 10))
        ? String(data.dueDate).slice(0, 10) : null,
      billingId: data.billingId || null,
      note: String(data.note || '').trim(),
      receivedBy: String(data.receivedBy || '').trim()
    };
    const billing = {
      id: receipt.billingId, kind: 'supplier_invoice',
      partyId: order.supplierId, projectId: null, date,
      dueDate: receipt.dueDate, gross: total, net,
      retention, retentionPct: receipt.retentionPct,
      taxWithheld, vat, taxType: receipt.taxType,
      penalty, materialsDeduction, certLines: [],
      source: 'goods_receipt', goodsReceiptId: receipt.id,
      number: data.number || '',
      description: 'استلام مواد — أمر توريد ' + (order.number || '') +
        ' في ' + locationLabel(state, locationId) +
        (sup ? ' من ' + sup.name : '')
    };
    const moves = cleaned.lines.map((l, i) => ({
      id: (data.moveIds && data.moveIds[i]) || null,
      kind: 'in', date, materialId: l.materialId, qty: l.qty,
      unitPrice: l.unitPrice, amount: l.total, locationId,
      projectId: locationId !== 'main' ? locationId : (order.projectId || null),
      supplierId: order.supplierId, billingId: receipt.billingId,
      receiptId: receipt.id, orderId: order.id,
      number: data.number || '', note: receipt.note,
      responsible: receipt.receivedBy
    }));
    return { receipt, moves, billing };
  }

  /* مستحق مورد من الاستلامات: المستحق الكلي والمدفوع والباقي —
   * من فواتير الاستلام وسندات الدفع المربوطة بها، نفس أرقام
   * كشف المورد والالتزامات. */
  function supplierReceiptsSummary(state, supplierId) {
    let total = 0, paid = 0, count = 0;
    for (const b of state.billings || []) {
      if (b.source !== 'goods_receipt' || b.partyId !== supplierId ||
          b.status === 'rejected') continue;
      count++;
      total += toPiasters(billingNetOf(b));
      paid += toPiasters(billingPaid(state, b));
    }
    return {
      count, total: fromPiasters(total), paid: fromPiasters(paid),
      remaining: fromPiasters(Math.max(0, total - paid))
    };
  }

  /* ---------- لوحة المتابعة والتدفق النقدي المتوقع ---------- */
  /* كل رقم فيها من نفس مصدر شاشته: ملخص المشروع والمقايسة
   * والمستخلصات والخزينة والالتزامات والمخزون — لا حساب موازي. */
  function cashflowForecast(state, today) {
    today = today || todayStr();
    const bucketsDef = [
      { key: 'overdue', label: 'متأخر أصلًا', until: null },
      { key: 'd7', label: 'خلال أسبوع', until: addDays(today, 7) },
      { key: 'd30', label: 'خلال شهر', until: addDays(today, 30) },
      { key: 'd60', label: 'خلال شهرين', until: addDays(today, 60) },
      { key: 'd90', label: 'خلال 3 شهور', until: addDays(today, 90) },
      { key: 'later', label: 'بعد 3 شهور', until: '9999-12-31' },
      { key: 'unspecified', label: 'من غير تاريخ استحقاق', until: null }
    ];
    const buckets = {};
    bucketsDef.forEach(b => { buckets[b.key] = { key: b.key, label: b.label, in: 0, out: 0 }; });
    const bucketOf = (dueDate) => {
      if (!dueDate) return 'unspecified';
      if (dueDate < today) return 'overdue';
      for (const b of bucketsDef) {
        if (b.until && dueDate <= b.until) return b.key;
      }
      return 'later';
    };
    const addIn = (amount, dueDate) => { buckets[bucketOf(dueDate)].in += toPiasters(amount); };
    const addOut = (amount, dueDate) => { buckets[bucketOf(dueDate)].out += toPiasters(amount); };

    /* داخل متوقع: باقي مستخلصات العملاء + شيكات واردة مفتوحة،
     * مع خصم الشيك من باقي مستخلصات نفس العميل عشان نفس الفلوس
     * ما تتحسبش مرتين (الشيك غالبًا سداد للمستخلص). */
    const clientRemainingByParty = {};
    for (const b of state.billings || []) {
      if (b.kind !== 'client_cert' || b.status === 'rejected') continue;
      const rem = billingRemaining(state, b);
      if (!(rem > 0)) continue;
      addIn(rem, b.dueDate || null);
      clientRemainingByParty[b.partyId] =
        (clientRemainingByParty[b.partyId] || 0) + toPiasters(rem);
    }
    /* خارج متوقع: باقي فواتير الموردين ومستخلصات المقاولين
     * (منها مستحقات استلام المواد) + شيكات صادرة مفتوحة بنفس
     * منطق عدم الازدواج مع فواتير نفس الجهة. */
    const owedByParty = {};
    for (const b of state.billings || []) {
      if (b.kind === 'client_cert' || b.status === 'rejected') continue;
      const rem = billingRemaining(state, b);
      if (!(rem > 0)) continue;
      addOut(rem, b.dueDate || null);
      owedByParty[b.partyId] = (owedByParty[b.partyId] || 0) + toPiasters(rem);
    }
    const openChecks = (state.checks || []).filter(c => isOpenCheck(state, c));
    /* شيك مرتبط بمستخلص: متبقي مستخلصه نفسه هو الغطاء أولًا،
     * ثم باقي مستحقات نفس الجهة، والزائد فقط تدفق إضافي. */
    const billingPool = {};
    for (const b of state.billings || []) {
      if (b.status === 'rejected') continue;
      billingPool[b.id] = toPiasters(billingRemaining(state, b));
    }
    for (const c of openChecks) {
      let amt = toPiasters(c.amount);
      if (!(amt > 0)) continue;
      if (c.billingId && billingPool[c.billingId] !== undefined) {
        const coveredByBilling = Math.min(amt,
          Math.max(0, billingPool[c.billingId]));
        billingPool[c.billingId] -= coveredByBilling;
        amt -= coveredByBilling;
        const partyPool = c.direction === 'in'
          ? clientRemainingByParty : owedByParty;
        if (partyPool[c.partyId] !== undefined)
          partyPool[c.partyId] = Math.max(0,
            partyPool[c.partyId] - coveredByBilling);
        if (!(amt > 0)) continue;
      }
      if (c.direction === 'in') {
        const covered = Math.min(amt, clientRemainingByParty[c.partyId] || 0);
        clientRemainingByParty[c.partyId] = (clientRemainingByParty[c.partyId] || 0) - covered;
        if (amt - covered > 0) addIn(fromPiasters(amt - covered), c.dueDate || null);
      } else if (c.direction === 'out') {
        const covered = Math.min(amt, owedByParty[c.partyId] || 0);
        owedByParty[c.partyId] = (owedByParty[c.partyId] || 0) - covered;
        if (amt - covered > 0) addOut(fromPiasters(amt - covered), c.dueDate || null);
      }
    }
    /* احتجازات لينا عند العملاء: داخل متوقع من غير تاريخ محدد
     * لحد ما تتسترد فعليًا بسند قبض. */
    const ret = retentionSummary(state, {});
    if (ret.client.remaining > 0) addIn(ret.client.remaining, null);
    if (ret.contractor.remaining > 0) addOut(ret.contractor.remaining, null);
    for (const row of state.labor || []) {
      if (activePostingTx(state, 'labor', row.id)) continue;
      const net = laborNet(row, state);
      if (net > 0) addOut(net, row.date || null);
    }
    for (const rec of state.recurring || []) {
      const info = recurringDueInfo(state, rec, today);
      if (info.isDue && info.amountDue > 0) addOut(info.amountDue, info.dueDate);
    }
    const tax = taxPayablePiasters(state);
    if (tax > 0) addOut(fromPiasters(tax), null);
    for (const g of state.guarantees || []) {
      if (!guaranteeIsActive(g) || g.guaranteeCashPosted === true) continue;
      const amount = money(guaranteeCoverOf(g) + money(g.commission || 0));
      if (amount > 0) addOut(amount, g.issueDate || null);
    }

    const liquidity = totalLiquidity(state);
    let cumulative = toPiasters(liquidity);
    const rows = bucketsDef.map(b => {
      const row = buckets[b.key];
      const net = row.in - row.out;
      cumulative += net;
      return {
        key: b.key, label: b.label,
        in: fromPiasters(row.in), out: fromPiasters(row.out),
        net: fromPiasters(net), cumulative: fromPiasters(cumulative)
      };
    });
    return {
      today, liquidity, rows,
      totalIn: fromPiasters(rows.reduce((s, r) => s + toPiasters(r.in), 0)),
      totalOut: fromPiasters(rows.reduce((s, r) => s + toPiasters(r.out), 0))
    };
  }

  function dashboardSummary(state, today) {
    today = today || todayStr();
    const projects = visibleItems(state.projects, false).map(pr => {
      const s = projectSummary(state, pr.id);
      const progress = boqProgress(state, pr.id);
      const pct = (part, whole) => whole > 0
        ? Math.round((part / whole) * 1000) / 10 : 0;
      return {
        project: pr, summary: s,
        contractValue: s.contractValue,
        plannedCost: s.plannedCost, actualCost: s.actualCost,
        materialsCost: s.materialsCost, cashPaid: s.cashPaid,
        costPctOfContract: pct(s.actualCost, s.contractValue),
        executedValue: progress.executedValue,
        boqTotal: progress.totalValue,
        executedPct: progress.pct,
        certified: s.certified, received: s.received, owed: s.owed,
        expectedProfit: s.expectedProfit,
        remainingToCollect: money(Math.max(0, s.certified - s.received)),
        retentionHeldForUs: s.retentionHeldForUs,
        retentionHeldByUs: s.retentionHeldByUs
      };
    });
    const sum = (f) => fromPiasters(projects.reduce((x, r) => x + toPiasters(f(r)), 0));
    const forecast = cashflowForecast(state, today);
    const openOrders = (state.purchaseOrders || [])
      .filter(o => o.status !== 'cancelled')
      .map(o => ({ order: o, status: purchaseOrderStatus(state, o) }))
      .filter(x => x.status.status !== 'received');
    return {
      today, projects,
      totals: {
        contractValue: sum(r => r.contractValue),
        plannedCost: sum(r => r.plannedCost),
        actualCost: sum(r => r.actualCost),
        materialsCost: sum(r => r.materialsCost),
        executedValue: sum(r => r.executedValue),
        certified: sum(r => r.certified),
        received: sum(r => r.received),
        owed: sum(r => r.owed),
        expectedProfit: sum(r => r.expectedProfit),
        liquidity: totalLiquidity(state),
        inventoryValue: inventoryValue(state),
        obligationsTotal: fromPiasters(obligations(state, today)
          .reduce((x, o) => x + toPiasters(o.amount), 0)),
        overdueClientsTotal: fromPiasters(overdueClients(state, today)
          .reduce((x, o) => x + toPiasters(o.amount), 0))
      },
      forecast,
      openOrders: {
        count: openOrders.length,
        remainingValue: fromPiasters(openOrders.reduce(
          (x, o) => x + toPiasters(o.status.remainingValue), 0))
      },
      alerts: homeAlerts(state, today)
    };
  }


  /* ---------- v25: تنبيهات استحقاق موحدة ومقارنة ولوحة مدير ---------- */
  function dueAlerts(state, today, horizonDays) {
    today = today || todayStr();
    const horizon = Math.max(0, Math.min(365, Number(horizonDays == null ? 30 : horizonDays) || 0));
    const until = addDays(today, horizon);
    const rows = [];
    const push = (r) => {
      if (!r.dueDate || !isDateStr(String(r.dueDate).slice(0, 10))) return;
      r.dueDate = String(r.dueDate).slice(0, 10);
      if (r.dueDate > until) return;
      r.daysLeft = daysBetween(today, r.dueDate);
      r.daysLate = Math.max(0, -r.daysLeft);
      r.status = r.daysLeft < 0 ? 'overdue' : r.daysLeft <= 7 ? 'soon' : 'upcoming';
      r.amount = money(r.amount || 0);
      r.partyName = r.partyId ? ((byId(state.parties, r.partyId) || {}).name || '') : '';
      r.projectName = r.projectId ? ((byId(state.projects, r.projectId) || {}).name || '') : '';
      rows.push(r);
    };
    /* شيك مرتبط بمستخلص له تنبيه بمتبقيه: التنبيه للزائد بس
     * حتى لا يتضاعف الإجمالي، ولو المستخلص بلا تاريخ تنبيه
     * يظهر الشيك كاملًا بتاريخه. */
    const billingAlertPool = {};
    for (const b of state.billings || []) {
      if (b.status === 'rejected') continue;
      if (!b.dueDate || String(b.dueDate).slice(0, 10) > until) continue;
      billingAlertPool[b.id] = toPiasters(billingRemaining(state, b));
    }
    for (const c of state.checks || []) {
      if (!isOpenCheck(state, c)) continue;
      let amount = money(c.amount);
      if (c.billingId && billingAlertPool[c.billingId] !== undefined) {
        const covered = Math.min(toPiasters(amount),
          Math.max(0, billingAlertPool[c.billingId]));
        billingAlertPool[c.billingId] -= covered;
        amount = fromPiasters(toPiasters(amount) - covered);
        if (!(amount > 0.005)) continue;
      }
      push({ type:'check', id:c.id, view:'checks',
        label:(c.direction === 'in' ? 'شيك وارد' : 'شيك صادر') + (c.checkNo ? ' رقم ' + c.checkNo : ''),
        amount, dueDate:c.dueDate, partyId:c.partyId, projectId:c.projectId,
        direction:c.direction === 'in' ? 'in' : 'out',
        billingId:c.billingId || null });
    }
    for (const b of state.billings || []) {
      if (b.status === 'rejected') continue;
      const rem = billingRemaining(state, b);
      if (!(rem > 0.005)) continue;
      push({ type:'billing', id:b.id, view:'billings',
        label:({client_cert:'مستخلص عميل مستحق',contractor_cert:'مستخلص مقاول مستحق',
          supplier_invoice:'فاتورة مورد مستحقة'}[b.kind] || 'مستخلص مستحق') +
          (b.number ? ' رقم ' + b.number : ''),
        amount:rem, dueDate:b.dueDate, partyId:b.partyId, projectId:b.projectId,
        direction:b.kind === 'client_cert' ? 'in' : 'out' });
    }
    for (const a of state.advances || []) {
      const open = money((Number(a.amount)||0) - settledValue(a));
      if (!(open > 0.005)) continue;
      push({ type:'advance', id:a.id, view:'advances',
        label:'تسوية سلفة / عهدة' + (a.voucherNo ? ' رقم ' + a.voucherNo : ''),
        amount:open, dueDate:a.dueDate, partyId:a.partyId, projectId:a.projectId,
        direction:'in' });
    }
    for (const g of state.guarantees || []) {
      if (!guaranteeIsActive(g)) continue;
      push({ type:'guarantee', id:g.id, view:'guarantees',
        label:'انتهاء خطاب ضمان' + (g.kind ? ' ' + g.kind : '') +
          (g.bankName ? ' — ' + g.bankName : ''),
        amount:g.amount, dueDate:g.expiryDate, partyId:g.partyId,
        projectId:g.projectId, direction:'none' });
    }
    for (const r of state.labor || []) {
      if (!(laborNet(r, state) > 0.005) || isPosted(state, 'labor', r.id)) continue;
      push({ type:'labor', id:r.id, view:'labor', label:'يومية عمال مستحقة',
        amount:laborNet(r, state), dueDate:r.date, partyId:r.workerId,
        projectId:r.projectId, direction:'out' });
    }
    for (const rec of state.recurring || []) {
      const info = recurringDueInfo(state, rec, today);
      if (rec.active === false || info.posted) continue;
      if (!info.isDue && !(info.dueDate && info.dueDate <= until)) continue;
      push({ type:'recurring', id:rec.id, view:'recurring',
        label:'مصروف متكرر: ' + (rec.name || '') +
          (info.periods.length > 1 ? ' (' + info.periods.length + ' شهور)' : ''),
        amount:info.isDue ? info.amountDue : rec.amount,
        dueDate:info.dueDate, projectId:rec.projectId, direction:'out',
        periods:info.periods });
    }
    for (const d of projectDeliveryAlerts(state, today)) {
      push({ type:'projectDelivery', id:d.projectId, view:'project',
        label:'تسليم مشروع ' + (d.projectName || ''), amount:0,
        dueDate:d.endDate, projectId:d.projectId, direction:'none' });
    }
    rows.sort((a,b) => a.daysLeft - b.daysLeft || b.amount - a.amount ||
      a.label.localeCompare(b.label,'ar'));
    const sum = (list) => fromPiasters(list.reduce((x,r)=>x+toPiasters(r.amount),0));
    return { today, horizonDays:horizon, until, rows,
      overdue: rows.filter(r=>r.status==='overdue'),
      soon: rows.filter(r=>r.status==='soon'),
      totals:{ count:rows.length,
        overdueCount:rows.filter(r=>r.status==='overdue').length,
        soonCount:rows.filter(r=>r.status==='soon').length,
        overdueIn:sum(rows.filter(r=>r.status==='overdue'&&r.direction==='in')),
        overdueOut:sum(rows.filter(r=>r.status==='overdue'&&r.direction==='out')),
        soonIn:sum(rows.filter(r=>r.status==='soon'&&r.direction==='in')),
        soonOut:sum(rows.filter(r=>r.status==='soon'&&r.direction==='out')) } };
  }

  function projectComparison(state, opts) {
    opts = opts || {};
    const includeArchived = opts.includeArchived !== false;
    const rows = (state.projects || [])
      .filter(p => includeArchived || !isArchived(p))
      .map(pr => {
        const s = projectSummary(state, pr.id);
        const progress = boqProgress(state, pr.id);
        const pct = (part, whole) => whole > 0 ? Math.round(part / whole * 1000) / 10 : 0;
        return { project:pr, archived:isArchived(pr), status:pr.status || '',
          contractValue:s.contractValue, plannedCost:s.plannedCost,
          actualCost:s.actualCost, materialsCost:s.materialsCost,
          certified:s.certified, received:s.received, paid:s.paid, owed:s.owed,
          remainingToCollect:money(Math.max(0,s.certified-s.received)),
          expectedProfit:s.expectedProfit,
          profitMarginPct:pct(s.expectedProfit,s.contractValue),
          costPctOfContract:pct(s.actualCost,s.contractValue),
          collectionPct:pct(s.received,s.certified),
          executedValue:progress.executedValue, executedPct:progress.pct,
          retentionHeldForUs:s.retentionHeldForUs,
          retentionHeldByUs:s.retentionHeldByUs };
      })
      .sort((a,b)=>b.expectedProfit-a.expectedProfit ||
        String(a.project.name||'').localeCompare(String(b.project.name||''),'ar'));
    rows.forEach((r,i)=>{ r.rank = i + 1; });
    const sum = (f) => fromPiasters(rows.reduce((x,r)=>x+toPiasters(f(r)),0));
    return { rows, totals:{
      contractValue:sum(r=>r.contractValue), plannedCost:sum(r=>r.plannedCost),
      actualCost:sum(r=>r.actualCost), certified:sum(r=>r.certified),
      received:sum(r=>r.received), owed:sum(r=>r.owed),
      expectedProfit:sum(r=>r.expectedProfit),
      remainingToCollect:sum(r=>r.remainingToCollect),
      archivedCount:rows.filter(r=>r.archived).length,
      profitableCount:rows.filter(r=>r.expectedProfit>=0).length,
      losingCount:rows.filter(r=>r.expectedProfit<0).length } };
  }

  function managerDashboard(state, today) {
    today = today || todayStr();
    const dash = dashboardSummary(state, today);
    const dues = dueAlerts(state, today, 30);
    const forecastByKey = {};
    for (const r of dash.forecast.rows) forecastByKey[r.key] = r;
    const from30 = addDays(today, -29);
    const expenseByCategory = {}, expenseByProject = {}, expenseByParty = {};
    const addExpense = (map, key, label, amount) => {
      if (!key) return;
      if (!map[key]) map[key] = { id:key, label:label || key, amount:0 };
      map[key].amount += toPiasters(amount);
    };
    for (const tx of activeTx(state)) {
      if (tx.kind !== 'payment' || isRetentionReleaseTx(tx) ||
          !tx.date || tx.date < from30 || tx.date > today) continue;
      for (const al of tx.allocations || []) {
        if (isTaxSettlementAllocation(tx, al)) continue;
        const category = al.category || tx.category || 'مصروفات أخرى';
        addExpense(expenseByCategory, category, category, al.amount);
        if (al.projectId) addExpense(expenseByProject, al.projectId,
          (byId(state.projects, al.projectId)||{}).name || 'مشروع', al.amount);
        if (al.partyId) addExpense(expenseByParty, al.partyId,
          (byId(state.parties, al.partyId)||{}).name || 'جهة', al.amount);
      }
    }
    for (const adv of state.advances || []) {
      for (const st of advanceSettlementsRaw(adv)) {
        if (st.legacySettlement) continue;
        if (st.type !== 'expense' && st.type !== 'deduction') continue;
        if (st.type === 'deduction' && st.billingId) continue;
        const date = String(st.date || adv.date || '').slice(0, 10);
        if (!date || date < from30 || date > today) continue;
        const party = byId(state.parties, adv.partyId);
        const category = st.category || (st.type === 'deduction' &&
          party && party.kind === 'worker' ? 'أجور عمال' : 'تسويات عهد');
        addExpense(expenseByCategory, category, category, st.amount);
        const projectId = st.projectId || adv.projectId;
        if (projectId) addExpense(expenseByProject, projectId,
          (byId(state.projects, projectId) || {}).name || 'مشروع', st.amount);
        if (adv.partyId) addExpense(expenseByParty, adv.partyId,
          (byId(state.parties, adv.partyId) || {}).name || 'جهة', st.amount);
      }
    }
    const top = (map) => Object.values(map)
      .map(r=>({id:r.id,label:r.label,amount:fromPiasters(r.amount)}))
      .sort((a,b)=>b.amount-a.amount).slice(0,5);
    const overdue = overdueClients(state, today);
    return { today, liquidity:dash.totals.liquidity,
      forecast:dash.forecast,
      cumulative7:forecastByKey.d7 ? forecastByKey.d7.cumulative : dash.totals.liquidity,
      cumulative30:forecastByKey.d30 ? forecastByKey.d30.cumulative : dash.totals.liquidity,
      cumulative90:forecastByKey.d90 ? forecastByKey.d90.cumulative : dash.totals.liquidity,
      canSpend7:canSpend(state,7,today), canSpend30:canSpend(state,30,today),
      overdueClients:{ count:overdue.length,
        total:fromPiasters(overdue.reduce((s,o)=>s+toPiasters(o.amount),0)), rows:overdue },
      obligationsTotal:dash.totals.obligationsTotal,
      dues, alerts:dash.alerts, comparison:projectComparison(state,{includeArchived:true}),
      topExpenseCategories:top(expenseByCategory),
      topExpenseProjects:top(expenseByProject),
      topExpenseParties:top(expenseByParty),
      expensePeriod:{ from:from30, to:today } };
  }


  /* ============================================================
   * أفكار تطوير 26.0.5 (حزمة E) — دوال قراءة فقط من نفس مصادر
   * الشاشات، بلا أي تغيير في سير العمل أو الأرقام المحاسبية:
   * 1) لوحة الموقع النهاردة، 2) تكلفة فعلية مقابل مقايسة وخطة
   *    بندًا بندًا ونسبة إنجاز مالي، 3) ملخص تنبيهات الأسبوع،
   * 5) رصيد المخزن وربط بند المقايسة في طلب الشراء.
   * ============================================================ */
  const pctOf = (part, whole) => whole > 0
    ? Math.round(part / whole * 1000) / 10 : null;

  /* 1) لوحة الموقع النهاردة: لكل مشروع جارٍ (أو عليه حركة
   * النهاردة) عمالة اليوم ونقديته ومواده ومستخلصاته وشيكاته
   * وطلبات شرائه وأوامر توريده المستحقة — كل رقم من سجله
   * الأصلي، والنقدي منفصل عن التكلفة حتى لا يتضاعف شيء. */
  function siteToday(state, today) {
    today = today || todayStr();
    const rowsById = new Map();
    const blank = (project) => ({
      project: project || null,
      projectId: project ? project.id : null,
      projectName: project ? (project.name || '') : 'من غير مشروع',
      archived: isArchived(project),
      workersToday: 0, laborRowsToday: 0,
      laborGrossToday: 0, laborNetDueToday: 0,
      cashInToday: 0, cashOutToday: 0,
      stockIssueToday: 0, stockReturnToday: 0, stockInToday: 0,
      billingsToday: 0, certifiedInToday: 0, billedOutToday: 0,
      checksDueTodayIn: 0, checksDueTodayOut: 0, checksDueTodayCount: 0,
      prNeededCount: 0, poDueCount: 0, poDueRemaining: 0,
      delivery: project ? projectDeliveryInfo(state, project, today) : null,
      _p: {}
    });
    const rowFor = (projectId) => {
      const key = projectId || '';
      if (!rowsById.has(key))
        rowsById.set(key, blank(projectId ? byId(state.projects, projectId) : null));
      return rowsById.get(key);
    };
    const addP = (row, field, piasters) => {
      row._p[field] = (row._p[field] || 0) + piasters;
    };
    for (const pr of state.projects || [])
      if (!isArchived(pr)) rowFor(pr.id);
    for (const tx of activeTx(state)) {
      if (String(tx.date || '').slice(0, 10) !== today) continue;
      if (tx.kind !== 'receipt' && tx.kind !== 'payment') continue;
      for (const al of tx.allocations || [])
        addP(rowFor(al.projectId || null),
          tx.kind === 'receipt' ? 'cashInToday' : 'cashOutToday',
          toPiasters(al.amount));
    }
    for (const r of state.labor || []) {
      if (String(r.date || '').slice(0, 10) !== today) continue;
      const row = rowFor(r.projectId || null);
      row.workersToday += Number(r.workers) || 0;
      row.laborRowsToday++;
      addP(row, 'laborGrossToday', laborGrossPiasters(r));
      if (!isPosted(state, 'labor', r.id))
        addP(row, 'laborNetDueToday', toPiasters(laborNet(r, state)));
    }
    for (const mv of state.stockMoves || []) {
      if (String(mv.date || '').slice(0, 10) !== today) continue;
      if (mv.kind === 'issue')
        addP(rowFor(mv.projectId || null), 'stockIssueToday', toPiasters(mv.amount));
      else if (mv.kind === 'return')
        addP(rowFor(mv.projectId || null), 'stockReturnToday', toPiasters(mv.amount));
      else if (mv.kind === 'in')
        addP(rowFor(mv.locationId && mv.locationId !== 'main'
          ? mv.locationId : (mv.projectId || null)),
          'stockInToday', toPiasters(mv.amount));
    }
    for (const b of state.billings || []) {
      if (b.status === 'rejected' ||
          String(b.date || '').slice(0, 10) !== today) continue;
      const row = rowFor(b.projectId || null);
      row.billingsToday++;
      addP(row, b.kind === 'client_cert' ? 'certifiedInToday' : 'billedOutToday',
        toPiasters(billingNetOf(b)));
    }
    for (const c of state.checks || []) {
      if (!isOpenCheck(state, c) ||
          String(c.dueDate || '').slice(0, 10) !== today) continue;
      const row = rowFor(c.projectId || null);
      row.checksDueTodayCount++;
      addP(row, c.direction === 'in' ? 'checksDueTodayIn' : 'checksDueTodayOut',
        toPiasters(c.amount));
    }
    for (const r of state.purchaseRequests || []) {
      if (r.status === 'rejected' || !r.neededDate ||
          String(r.neededDate).slice(0, 10) > today) continue;
      if ((state.purchaseOrders || []).some(o =>
          o.requestId === r.id && o.status !== 'cancelled')) continue;
      rowFor(r.projectId || null).prNeededCount++;
    }
    for (const o of state.purchaseOrders || []) {
      if (o.status === 'cancelled' || !o.expectedDate ||
          String(o.expectedDate).slice(0, 10) > today) continue;
      const st = purchaseOrderStatus(state, o);
      if (st.status === 'received') continue;
      const row = rowFor(o.projectId || null);
      row.poDueCount++;
      addP(row, 'poDueRemaining', toPiasters(st.remainingValue));
    }
    const moneyFields = ['laborGrossToday', 'laborNetDueToday', 'cashInToday',
      'cashOutToday', 'stockIssueToday', 'stockReturnToday', 'stockInToday',
      'certifiedInToday', 'billedOutToday', 'checksDueTodayIn',
      'checksDueTodayOut', 'poDueRemaining'];
    const rows = [...rowsById.values()].map(row => {
      for (const f of moneyFields) row[f] = fromPiasters(row._p[f] || 0);
      delete row._p;
      row.netCashToday = money(row.cashInToday - row.cashOutToday);
      row.netMaterialsToday = money(row.stockIssueToday - row.stockReturnToday);
      row.hasActivityToday = row.laborRowsToday > 0 || row.billingsToday > 0 ||
        row.checksDueTodayCount > 0 || row.prNeededCount > 0 ||
        row.poDueCount > 0 ||
        moneyFields.some(f => Math.abs(row[f]) > 0.005);
      return row;
    }).sort((a, b) =>
      (b.hasActivityToday - a.hasActivityToday) ||
      String(a.projectName).localeCompare(String(b.projectName), 'ar'));
    const sumF = (f) => fromPiasters(rows.reduce((x, r) => x + toPiasters(r[f]), 0));
    const lowStock = (state.materials || []).filter(m =>
      !isArchived(m) && Number(m.minQty) > 0 &&
      stockBalance(state, m.id).qty < Number(m.minQty));
    return { today, rows,
      totals: {
        projects: rows.filter(r => r.projectId).length,
        activeProjectsToday: rows.filter(r => r.projectId && r.hasActivityToday).length,
        workersToday: rows.reduce((x, r) => x + r.workersToday, 0),
        laborGrossToday: sumF('laborGrossToday'),
        laborNetDueToday: sumF('laborNetDueToday'),
        cashInToday: sumF('cashInToday'), cashOutToday: sumF('cashOutToday'),
        netCashToday: money(sumF('cashInToday') - sumF('cashOutToday')),
        stockIssueToday: sumF('stockIssueToday'),
        stockReturnToday: sumF('stockReturnToday'),
        stockInToday: sumF('stockInToday'),
        billingsToday: rows.reduce((x, r) => x + r.billingsToday, 0),
        checksDueTodayCount: rows.reduce((x, r) => x + r.checksDueTodayCount, 0),
        checksDueTodayIn: sumF('checksDueTodayIn'),
        checksDueTodayOut: sumF('checksDueTodayOut'),
        prNeededCount: rows.reduce((x, r) => x + r.prNeededCount, 0),
        poDueCount: rows.reduce((x, r) => x + r.poDueCount, 0),
        poDueRemaining: sumF('poDueRemaining'),
        lowStockCount: lowStock.length
      } };
  }

  /* 3) ملخص تنبيهات الأسبوع: المتأخر لوحده، واللي جاي خلال
   * 7 أيام من النهاردة مجمع باليوم والنوع. المبالغ من
   * dueAlerts بس (مصدر واحد بلا ازدواج)، وباقي البنود
   * (مخزن/طلبات/توريد/عروض) عدّادات متابعة من غير مبالغ
   * مكررة. ده ملخص داخل البرنامج — الإرسال الخارجي قرار. */
  function weeklyAlertsDigest(state, today) {
    today = today || todayStr();
    const until = addDays(today, 7);
    const dues = dueAlerts(state, today, 7);
    const overdue = dues.rows.filter(r => r.daysLeft < 0);
    const week = dues.rows.filter(r => r.daysLeft >= 0);
    const byDay = [];
    for (let d = 0; d <= 7; d++) {
      const date = addDays(today, d);
      const dayRows = week.filter(r => r.dueDate === date);
      const sumDir = (dir) => fromPiasters(dayRows
        .filter(r => r.direction === dir)
        .reduce((x, r) => x + toPiasters(r.amount), 0));
      byDay.push({ date, daysLeft: d, count: dayRows.length,
        amountIn: sumDir('in'), amountOut: sumDir('out'), rows: dayRows });
    }
    const typeLabels = { check: 'شيكات', billing: 'مستخلصات وفواتير',
      advance: 'سلف وعهد', guarantee: 'خطابات ضمان', labor: 'يومية عمال',
      recurring: 'مصروفات متكررة', projectDelivery: 'تسليم مشاريع' };
    const byTypeMap = new Map();
    for (const r of dues.rows) {
      if (!byTypeMap.has(r.type))
        byTypeMap.set(r.type, { type: r.type,
          label: typeLabels[r.type] || r.type, count: 0,
          overdueCount: 0, amountIn: 0, amountOut: 0 });
      const t = byTypeMap.get(r.type);
      t.count++;
      if (r.daysLeft < 0) t.overdueCount++;
      if (r.direction === 'in') t.amountIn += toPiasters(r.amount);
      if (r.direction === 'out') t.amountOut += toPiasters(r.amount);
    }
    const byType = [...byTypeMap.values()].map(t => Object.assign(t, {
      amountIn: fromPiasters(t.amountIn), amountOut: fromPiasters(t.amountOut)
    })).sort((a, b) => b.overdueCount - a.overdueCount || b.count - a.count);
    const sumRows = (list, dir) => fromPiasters(list
      .filter(r => r.direction === dir)
      .reduce((x, r) => x + toPiasters(r.amount), 0));
    const lowStock = (state.materials || []).filter(m =>
      !isArchived(m) && Number(m.minQty) > 0 &&
      stockBalance(state, m.id).qty < Number(m.minQty));
    const prNeeded = (state.purchaseRequests || []).filter(r =>
      r.status !== 'rejected' && r.neededDate &&
      String(r.neededDate).slice(0, 10) <= until &&
      !(state.purchaseOrders || []).some(o =>
        o.requestId === r.id && o.status !== 'cancelled'));
    const poDue = (state.purchaseOrders || []).filter(o =>
      o.status !== 'cancelled' && o.expectedDate &&
      String(o.expectedDate).slice(0, 10) <= until &&
      purchaseOrderStatus(state, o).status !== 'received');
    const quotesExpiring = (state.quotations || []).filter(q =>
      q.status !== 'rejected' && q.validUntil &&
      String(q.validUntil).slice(0, 10) >= today &&
      String(q.validUntil).slice(0, 10) <= until &&
      !(state.purchaseOrders || []).some(o =>
        o.quotationId === q.id && o.status !== 'cancelled'));
    return { today, until, internalOnly: true, externalSend: false,
      overdue, week, byDay, byType,
      totals: {
        overdueCount: overdue.length, weekCount: week.length,
        overdueIn: sumRows(overdue, 'in'), overdueOut: sumRows(overdue, 'out'),
        weekIn: sumRows(week, 'in'), weekOut: sumRows(week, 'out')
      },
      extras: {
        lowStockCount: lowStock.length,
        lowStockNames: lowStock.map(m => m.name),
        prNeededCount: prNeeded.length,
        prOverdueCount: prNeeded.filter(r =>
          String(r.neededDate).slice(0, 10) < today).length,
        poDueCount: poDue.length,
        poOverdueCount: poDue.filter(o =>
          String(o.expectedDate).slice(0, 10) < today).length,
        quotesExpiringCount: quotesExpiring.length
      } };
  }

  /* 2) التكلفة الفعلية مقابل المقايسة والخطة بندًا بندًا (26.0.7):
   * التكلفة الموزعة على بند تأتي من نفس مكونات actualCost:
   * مواد مخزن مربوطة + مستخلص مقاول مربوط + مصروف مباشر
   * مربوط بسند صرف + يومية مربوطة بإجماليها المستحق/المرحل.
   * سداد مستخلص لا يُحسب مرة ثانية؛ تكلفته من المستخلص نفسه.
   * الباقي يظهر «غير موزع» برقمه ولا يتوزع بالتخمين. */
  function projectCostVsBoq(state, projectId) {
    const prog = boqProgress(state, projectId);
    const sum = projectSummary(state, projectId);
    const plan = budgetPlanSummary(state, projectId);
    const validBoq = new Set(prog.rows.map(r => r.id));
    const linkedByBoq = new Map();
    const materialsByBoq = new Map();
    const addLinked = (id, amountP, materials) => {
      if (!id || !validBoq.has(id) || !amountP) return;
      linkedByBoq.set(id, (linkedByBoq.get(id) || 0) + amountP);
      if (materials)
        materialsByBoq.set(id, (materialsByBoq.get(id) || 0) + amountP);
    };
    for (const mv of state.stockMoves || []) {
      if (mv.projectId !== projectId || !mv.boqItemId) continue;
      if (mv.kind === 'issue') addLinked(mv.boqItemId, toPiasters(mv.amount), true);
      else if (mv.kind === 'return')
        addLinked(mv.boqItemId, -toPiasters(mv.amount), true);
    }
    for (const b of state.billings || []) {
      if (b.projectId !== projectId || b.status === 'rejected' ||
          b.kind !== 'contractor_cert' || !b.boqItemId) continue;
      addLinked(b.boqItemId, Math.max(0, toPiasters(b.gross) -
        toPiasters(b.penalty) - toPiasters(b.materialsDeduction)));
    }
    for (const row of directCostAllocationRows(state, projectId)) {
      const al = row.allocation;
      if (!al.boqItemId || al.billingId) continue;
      /* سند ترحيل يومية مربوطة: اليومية نفسها تُحسب بإجماليها
       * تحت، فلا نضيف صافي السند فوقها. */
      if (row.tx.sourceRef && row.tx.sourceRef.type === 'labor') {
        const labor = byId(state.labor, row.tx.sourceRef.id);
        if (labor && labor.boqItemId) continue;
      }
      addLinked(al.boqItemId, row.amountPiasters);
    }
    const today = todayStr();
    for (const row of state.labor || []) {
      if (row.projectId !== projectId || !row.boqItemId) continue;
      const posted = !!activePostingTx(state, 'labor', row.id);
      if (!posted && row.date && String(row.date).slice(0, 10) > today)
        continue;
      /* إجمالي اليومية هو مجموع مكوناتها في actualCost:
       * مستحق غير مرحل + خصم عهدة، أو صافي مرحل + سلف غير
       * مطابقة + خصم عهدة. */
      addLinked(row.boqItemId, laborGrossPiasters(row));
    }
    let linkedTotal = 0, linkedMaterialsTotal = 0;
    const rows = prog.rows.map(r => {
      const linked = linkedByBoq.get(r.id) || 0;
      const linkedMaterials = materialsByBoq.get(r.id) || 0;
      linkedTotal += linked;
      linkedMaterialsTotal += linkedMaterials;
      return Object.assign({}, r, {
        linkedCost: fromPiasters(linked),
        linkedCostPctOfExecuted: pctOf(linked, toPiasters(r.executedValue)),
        executedMinusLinkedCost:
          fromPiasters(toPiasters(r.executedValue) - linked),
        linkedMaterialsCost: fromPiasters(linkedMaterials),
        linkedMaterialsPctOfExecuted:
          pctOf(linkedMaterials, toPiasters(r.executedValue)),
        executedMinusLinkedMaterials:
          fromPiasters(toPiasters(r.executedValue) - linkedMaterials)
      });
    });
    const boqTotalP = toPiasters(prog.totalValue);
    const executedP = toPiasters(prog.executedValue);
    const actualP = toPiasters(sum.actualCost);
    return { projectId, rows, plan,
      hasBoq: prog.rows.length > 0,
      hasPlan: plan.lines.length > 0,
      totals: {
        boqTotal: prog.totalValue, executedValue: prog.executedValue,
        remainingBoqValue: prog.remainingValue,
        financialProgressPct: prog.pct,
        certified: sum.certified,
        certifiedPctOfBoq: pctOf(toPiasters(sum.certified), boqTotalP),
        received: sum.received,
        collectionPctOfCertified:
          pctOf(toPiasters(sum.received), toPiasters(sum.certified)),
        contractValue: sum.contractValue,
        plannedCost: plan.totalPlanned, planActual: plan.totalActual,
        planPctRaw: plan.totalPctRaw, planOverrun: plan.totalOverrun,
        planOverCount: plan.overCount,
        actualCost: sum.actualCost,
        costPctOfBoq: pctOf(actualP, boqTotalP),
        costPctOfExecuted: pctOf(actualP, executedP),
        marginOnExecuted: fromPiasters(executedP - actualP),
        linkedCost: fromPiasters(linkedTotal),
        linkedMaterialsCost: fromPiasters(linkedMaterialsTotal),
        unlinkedActualCost: fromPiasters(actualP - linkedTotal),
        materialsCost: sum.materialsCost
      } };
  }

  /* 5) رصيد المخزن لبنود طلب شراء: الرصيد الكلي ورصيد مخزن
   * موقع المشروع وحد التنبيه والعجز عن الكمية المطلوبة،
   * وبند المقايسة المربوط — تنبيه قراءة فقط لا يمنع الحفظ. */
  function purchaseRequestStockInfo(state, requestOrId) {
    const req = requestOrId && typeof requestOrId === 'object'
      ? requestOrId : byId(state.purchaseRequests, requestOrId);
    if (!req) return null;
    const boqById = {};
    if (req.projectId)
      effectiveBoqItems(state, req.projectId).forEach(b => { boqById[b.id] = b; });
    const qtyByMaterial = new Map(), qtyByBoq = new Map();
    for (const l of req.lines || []) {
      if (l.materialId)
        qtyByMaterial.set(l.materialId,
          qtyRound((qtyByMaterial.get(l.materialId) || 0) + qtyRound(l.qty)));
      if (l.boqItemId)
        qtyByBoq.set(l.boqItemId,
          qtyRound((qtyByBoq.get(l.boqItemId) || 0) + qtyRound(l.qty)));
    }
    const progressRows = req.projectId
      ? boqProgress(state, req.projectId).rows : [];
    const lines = (req.lines || []).map(l => {
      const mat = l.materialId ? byId(state.materials, l.materialId) : null;
      const balanceQty = mat ? stockBalance(state, mat.id).qty : null;
      const siteQty = mat && req.projectId
        ? stockBalance(state, mat.id, req.projectId).qty : null;
      const requestedQty = qtyRound(l.qty);
      const aggregateRequestedQty = l.materialId
        ? qtyByMaterial.get(l.materialId) : requestedQty;
      const shortageQty = balanceQty === null ? null
        : qtyRound(Math.max(0, aggregateRequestedQty - balanceQty));
      const boq = l.boqItemId ? boqById[l.boqItemId] : null;
      const boqProgressRow = boq
        ? progressRows.find(r => r.id === boq.id) : null;
      const boqRemainingQty = boqProgressRow
        ? qtyRound(boqProgressRow.remainingQty) : null;
      const aggregateBoqQty = l.boqItemId
        ? qtyByBoq.get(l.boqItemId) : requestedQty;
      const unit = l.unit || (mat && mat.unit) || '';
      const materialUnitMismatch = !!(mat && l.unit && mat.unit &&
        String(l.unit).trim() !== String(mat.unit).trim());
      const boqUnitMismatch = !!(boq && unit && boq.unit &&
        String(unit).trim() !== String(boq.unit).trim());
      const boqExcessQty = boqRemainingQty === null || boqUnitMismatch
        ? null : qtyRound(Math.max(0, aggregateBoqQty - boqRemainingQty));
      const warnings = [];
      if (shortageQty > 0.0005)
        warnings.push('الرصيد ناقص ' + shortageQty + ' ' + unit +
          ' عن إجمالي بنود الطلب — تنبيه فقط');
      if (boqExcessQty > 0.0005)
        warnings.push('الكمية فوق متبقي بند المقايسة بـ' +
          boqExcessQty + ' ' + unit + ' — تنبيه فقط');
      if (materialUnitMismatch)
        warnings.push('وحدة البند مختلفة عن وحدة الصنف في المخزن — راجع الوحدة');
      if (boqUnitMismatch)
        warnings.push('وحدة البند مختلفة عن وحدة بند المقايسة — المتبقي معلومة فقط');
      return { line: l, material: mat,
        description: l.description || (mat && mat.name) || '',
        unit,
        requestedQty, aggregateRequestedQty, balanceQty, siteQty,
        minQty: mat ? Number(mat.minQty) || 0 : 0,
        shortageQty,
        lowStock: !!(mat && Number(mat.minQty) > 0 &&
          balanceQty < Number(mat.minQty)),
        status: !mat ? 'no-material'
          : balanceQty >= aggregateRequestedQty - 0.0005 ? 'enough'
          : balanceQty > 0.0005 ? 'partial' : 'none',
        boqItemId: l.boqItemId || null,
        boqDescription: (boq && boq.description) || l.boqDescription || '',
        boqQuantity: boq ? qtyRound(boq.quantity) : null,
        boqRemainingQty, boqExcessQty,
        boqWarning: !!(boqExcessQty > 0.0005),
        materialUnitMismatch, boqUnitMismatch, warnings,
        warningOnly: true };
    });
    return { request: req, lines,
      summary: {
        lines: lines.length,
        enoughCount: lines.filter(x => x.status === 'enough').length,
        partialCount: lines.filter(x => x.status === 'partial').length,
        noneCount: lines.filter(x => x.status === 'none').length,
        noMaterialCount: lines.filter(x => x.status === 'no-material').length,
        lowStockCount: lines.filter(x => x.lowStock).length,
        boqLinkedCount: lines.filter(x => x.boqItemId).length,
        boqWarningCount: lines.filter(x => x.boqWarning).length,
        warningOnly: true, externalSend: false
      } };
  }

  const MOVEMENT_AUDIT_ENTITY = {
    transaction:'transaction', advance:'advance', advanceSettlement:'advance',
    labor:'labor', guarantee:'guarantee', retentionHeld:'billing',
    retentionRelease:'retentionRelease', recurring:'recurring', check:'check',
    billing:'billing', stockMove:'stockMove', purchaseRequest:'purchaseRequest',
    quotation:'quotation', purchaseOrder:'purchaseOrder',
    goodsReceipt:'goodsReceipt', budget:'budget', boqItem:'boqItem',
    changeOrder:'changeOrder', cashCount:'cashCount',
    openingEntry:'openingEntry', manualEntry:'manualEntry',
    project:'project', party:'party', account:'account'
  };
  function auditTrailFor(state, type, id) {
    const entityType = MOVEMENT_AUDIT_ENTITY[type] || type;
    return (state.auditLog || [])
      .filter(a => a.entityType === entityType && String(a.entityId || '') === String(id || ''))
      .slice().sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')));
  }
  function lastAuditFor(state, type, id) {
    return auditTrailFor(state, type, id)[0] || null;
  }


  /* ---------- v16: بنود الخطة والموازنة قابلة للتعديل ----------
   * البند يتعدل مبلغه/اسمه/ملحوظاته أي وقت (يزوّد أو يقلل)، وكل
   * الأرقام المرتبطة (إجمالي الخطة، الفرق، نسبة الصرف، الربح
   * المتوقع، لوحة المتابعة) بتتحسب من نفس مصدر budgets فتتحدث
   * فورًا. الحذف مسموح بس لو مفيش صرف فعلي على بند المشروع ده. */
  function budgetActualByCategory(state, projectId) {
    const out = {};
    const add = (category, piasters) => {
      if (!(piasters > 0)) return;
      const cat = String(category || '').trim() || 'غير مخطط';
      out[cat] = (out[cat] || 0) + piasters;
    };
    for (const b of state.billings || []) {
      if (b.projectId !== projectId || b.kind === 'client_cert' ||
          b.status === 'rejected' || isGoodsReceiptBilling(b)) continue;
      add(b.category || (b.kind === 'contractor_cert'
        ? 'مقاولو باطن' : 'مواد ومشتريات'),
        Math.max(0, toPiasters(b.gross) - toPiasters(b.penalty) -
          toPiasters(b.materialsDeduction)));
    }
    for (const tx of activeTx(state)) {
      if (tx.kind !== 'payment' || isRetentionReleaseTx(tx)) continue;
      for (const a of tx.allocations || []) {
        if (a.projectId !== projectId || isTaxSettlementAllocation(tx, a) ||
            !allocationIsDirect(state, tx, a)) continue;
        const party = a.partyId ? byId(state.parties, a.partyId) : null;
        if (party && party.kind === 'supplier' &&
            /مواد|مشتريات/.test(String(a.category || tx.category || '')) &&
            (state.billings || []).some(b => isGoodsReceiptBilling(b) &&
              b.partyId === a.partyId && b.status !== 'rejected' &&
              billingRemaining(state, b) > 0.005)) continue;
        add(a.budgetItem || a.category || tx.category || 'غير مخطط',
          toPiasters(a.amount));
      }
    }
    for (const adv of state.advances || []) {
      for (const st of advanceSettlementsRaw(adv)) {
        if (st.legacySettlement) continue;
        if ((st.projectId || adv.projectId || null) !== projectId) continue;
        let category = st.budgetItem || st.category || null;
        if (st.budgetItemId) {
          const budget = byId(state.budgets, st.budgetItemId);
          if (budget) category = budget.category;
        }
        if (st.type === 'expense')
          add(category || 'غير مخطط', toPiasters(st.amount));
        else if (st.type === 'deduction' && !st.billingId) {
          const party = byId(state.parties, adv.partyId);
          add(category || (party && party.kind === 'worker'
            ? 'أجور عمال' : 'غير مخطط'), toPiasters(st.amount));
        }
      }
    }
    add('مواد ومشتريات', toPiasters(projectMaterialsCost(state, projectId)));
    const accrued = accruedProjectCostPiasters(state, projectId);
    add('أجور عمال', accrued.labor); /* كان laborGross غير موجود فاليومية غير المرحلة ما كانتش تدخل فعلي الخطة */
    for (const rec of state.recurring || []) {
      if (rec.projectId !== projectId) continue;
      const info = recurringDueInfo(state, rec);
      if (info.isDue)
        add(rec.budgetItem || rec.category || 'غير مخطط',
          toPiasters(info.amountDue));
    }
    for (const row of state.labor || []) {
      if (row.projectId !== projectId || !activePostingTx(state, 'labor', row.id))
        continue;
      const matched = laborDeductionPiasters(state, row);
      const field = Math.min(laborGrossPiasters(row), toPiasters(row.advances));
      add('أجور عمال', Math.max(0, field - matched));
    }
    for (const k of Object.keys(out)) out[k] = fromPiasters(out[k]);
    return out;
  }

  function validateBudgetItem(state, item) {
    item = item || {};
    const plannedRaw = Number(item.planned);
    if (!isFinite(plannedRaw) || plannedRaw <= 0)
      return 'التكلفة المخططة لازم تكون أكبر من صفر — اكتب المبلغ اللي متوقع تصرفه على البند، ولو البند مش مطلوب احذفه بدل ما تخليه صفر';
    const limitErr = validateInputLimits(item);
    if (limitErr) return limitErr;
    if (!item.projectId || !byId(state.projects, item.projectId))
      return 'اختار المشروع اللي البند ده تبعه الأول';
    if (!String(item.category || '').trim())
      return 'اكتب اسم بند الخطة (مثال: مواد بناء، أجور عمال، أو أي بند من عندك)';
    const planned = Number(item.planned);
    if (!isFinite(planned) || planned <= 0)
      return 'التكلفة المخططة لازم تكون أكبر من صفر — اكتب المبلغ اللي متوقع تصرفه على البند، ولو البند مش مطلوب احذفه بدل ما تخليه صفر';
    return null;
  }
  function budgetDeleteError(state, id) {
    const item = byId(state.budgets, id);
    if (!item) return 'بند الخطة ده مش موجود';
    const actual = budgetActualByCategory(state, item.projectId)[item.category] || 0;
    if (actual > 0.005)
      return 'ما ينفعش تحذف بند «' + item.category + '» عشان اتصرف عليه فعلًا '
        + fmt(actual) + ' جنيه في المشروع ده — عدّل مبلغه المخطط بدل الحذف، '
        + 'أو ألغي سندات الصرف بتاعته الأول لو كانت غلط';
    return null;
  }
  function budgetPlanSummary(state, projectId) {
    const rows = (state.budgets || []).filter(b => b.projectId === projectId);
    const actualByCat = budgetActualByCategory(state, projectId);
    const cats = [...new Set(rows.map(r => r.category).concat(Object.keys(actualByCat)))];
    let totPlan = 0, totAct = 0, totOver = 0, overCount = 0;
    const lines = cats.map(c => {
      const plan = rows.filter(r => r.category === c)
        .reduce((s, r) => s + toPiasters(r.planned), 0);
      const act = toPiasters(actualByCat[c] || 0);
      totPlan += plan; totAct += act;
      const over = Math.max(0, act - plan);
      if (over > 0) { totOver += over; overCount++; }
      /* pct القديمة مقصوصة عند 100 لشريط التقدم، وpctRaw هي
       * النسبة الحقيقية بلا قص عشان التجاوز يبان برقمه (فكرة 2) */
      const pctRaw = plan > 0 ? Math.round(act / plan * 1000) / 10
        : (act > 0 ? null : 0);
      return { category: c, planned: fromPiasters(plan), actual: fromPiasters(act),
        diff: fromPiasters(plan - act), overrun: fromPiasters(over),
        pct: plan ? Math.min(100, Math.round(act / plan * 100)) : 0,
        pctRaw,
        status: over > 0 ? (plan > 0 ? 'over' : 'unplanned')
          : (pctRaw !== null && pctRaw >= 90 ? 'near' : 'ok') };
    });
    return { lines, totalPlanned: fromPiasters(totPlan),
      totalActual: fromPiasters(totAct), totalDiff: fromPiasters(totPlan - totAct),
      totalOverrun: fromPiasters(totOver), overCount,
      totalPctRaw: totPlan > 0 ? Math.round(totAct / totPlan * 1000) / 10
        : (totAct > 0 ? null : 0) };
  }

  /* ---------- v16: فلتر مشاريع/مستخلصات الجهة في السند ----------
   * بعد اختيار العميل في سند القبض تظهر مشاريعه هو بس (clientId)
   * ومستخلصاته هو بس؛ وفي سند الصرف مشاريع المورد/المقاول هي اللي
   * له عليها مستخلصات/سلف/سندات سابقة. showAll يرجّع كل المشاريع
   * عشان المستخدم ما يتقيدش، والمشروع المختار حاليًا يفضل ظاهر. */
  function partyRelatedProjectIds(state, partyId) {
    const ids = new Set();
    if (!partyId) return ids;
    for (const pr of state.projects || [])
      if (pr.clientId === partyId) ids.add(pr.id);
    for (const b of state.billings || [])
      if (b.partyId === partyId && b.projectId) ids.add(b.projectId);
    for (const a of state.advances || [])
      if (a.partyId === partyId && a.projectId) ids.add(a.projectId);
    for (const tx of activeTx(state))
      for (const al of tx.allocations || [])
        if (al.partyId === partyId && al.projectId) ids.add(al.projectId);
    return ids;
  }
  function projectsForParty(state, partyId, selectedId, showAll) {
    const all = (state.projects || [])
      .filter(p => !isArchived(p) || p.id === selectedId);
    if (!partyId || showAll) return all;
    const related = partyRelatedProjectIds(state, partyId);
    if (!related.size) return all; // مفيش علاقة معروفة — ما نقيّدش المستخدم
    return all.filter(p => related.has(p.id) || p.id === selectedId);
  }
  function billingsForParty(state, partyId, projectId, selectedId) {
    return (state.billings || []).filter(b =>
      (!partyId || b.partyId === partyId) &&
      (!projectId || b.projectId === projectId || b.id === selectedId) &&
      billingRemaining(state, b) > 0.005 &&
      (!isArchived(b) || b.id === selectedId));
  }

  /* ---------- v16: مكان الفلوس وطريقة الدفع على مستويين ----------
   * الأول المكان: خزينة / بنك / إنستا / محافظ، وبعده الحسابات
   * وطريقة الدفع تتفلتر حسب المكان. حسابات إنستا باي القديمة
   * (محفظة بمزود InstaPay) بتظهر تحت «إنستا»، والمحافظ التانية
   * (فودافون/أورانج/اتصالات/WE) تحت «محافظ». أرصدة كل حساب
   * زي ما هي — ده فلتر اختيار بس، مش تغيير في البيانات. */
  const PLACE_TYPES = [
    { id: 'treasury', name: 'خزينة' },
    { id: 'bank', name: 'بنك' },
    { id: 'insta', name: 'إنستا' },
    { id: 'wallet', name: 'محافظ' }
  ];
  const WALLET_METHODS = ['فودافون كاش', 'أورانج كاش', 'اتصالات كاش', 'WE Pay'];
  function isInstaAccount(acc) {
    if (!acc || acc.type !== 'wallet') return false;
    return /insta|إنستا|انستا/i.test(String(acc.bankName || '') + ' ' + String(acc.name || ''));
  }
  function accountPlace(acc) {
    if (!acc) return 'treasury';
    if (acc.type === 'bank' || acc.type === 'check') return 'bank';
    if (acc.type === 'wallet') return isInstaAccount(acc) ? 'insta' : 'wallet';
    return 'treasury';
  }
  function methodsForPlace(place) {
    if (place === 'bank') return ['تحويل بنكي', 'InstaPay', 'شيك'];
    if (place === 'insta') return ['InstaPay'];
    if (place === 'wallet') return WALLET_METHODS.slice();
    return ['كاش'];
  }
  function accountsForPlace(state, place, selectedId) {
    return (state.accounts || []).filter(a =>
      (a.active !== false || a.id === selectedId) &&
      (accountPlace(a) === place || a.id === selectedId));
  }
  function defaultMethodForPlace(place, current) {
    const methods = methodsForPlace(place);
    return methods.includes(current) ? current : methods[0];
  }

  /* v22: تطبيع تصنيف الحساب عند التكويد. المشكلة اللي بلغها حامد:
   * يكوّد بنك من شاشة السند فيظهر «خزينة كاش» لأن الإضافة السريعة
   * كانت بتثبّت النوع كاش. هنا مكان الفلوس المختار (خزينة/بنك/
   * إنستا/محافظ) هو اللي يحدد النوع، واسم البنك المكتوب مع نوع
   * كاش يتصلّح لبنك. المحفظة اسمها المعروض في السند «محافظ»
   * وطريقة الدفع هي اللي تحدد الشركة (فودافون/اتصالات/أورانج). */
  const WALLET_PROVIDER_NAMES = ['InstaPay', 'فودافون كاش', 'أورانج كاش',
    'اتصالات كاش', 'WE Pay'];
  function normalizeAccount(item, placeHint) {
    const acc = Object.assign({}, item || {});
    const place = ['treasury', 'bank', 'insta', 'wallet'].includes(placeHint)
      ? placeHint : '';
    if (acc.type === 'check') acc.type = 'check';
    else if (place === 'bank') acc.type = 'bank';
    else if (place === 'wallet') {
      acc.type = 'wallet';
      if (!WALLET_METHODS.includes(acc.bankName)) acc.bankName = WALLET_METHODS[0];
      if (!String(acc.name || '').trim()) acc.name = 'محافظ';
    } else if (place === 'insta') {
      acc.type = 'wallet'; acc.bankName = 'InstaPay';
      if (!String(acc.name || '').trim()) acc.name = 'InstaPay';
    } else if (place === 'treasury') acc.type = 'cash';
    if (!['cash', 'bank', 'wallet', 'check'].includes(acc.type)) acc.type = 'cash';
    if (acc.type === 'cash' && String(acc.bankName || '').trim() &&
        !WALLET_PROVIDER_NAMES.includes(String(acc.bankName).trim()))
      acc.type = 'bank';
    if (acc.type === 'bank' && !String(acc.bankName || '').trim() &&
        /بنك|bank/i.test(String(acc.name || '')))
      acc.bankName = String(acc.name).trim();
    if (acc.type === 'wallet' && !String(acc.bankName || '').trim())
      acc.bankName = WALLET_METHODS[0];
    return acc;
  }
  function accountVoucherLabel(acc) {
    if (!acc) return 'محافظ';
    if (accountPlace(acc) === 'wallet') {
      const name = String(acc.name || '').trim();
      return (!name || WALLET_PROVIDER_NAMES.includes(name) || name === 'محافظ')
        ? 'محافظ' : 'محافظ — ' + name;
    }
    return String(acc.name || '');
  }

  /* v22: واجهة كل السدادات — كل سندات القبض والصرف المدخلة في
   * مكان واحد، بالأحدث أولًا، مع علم «غير مصنف» لأي سند قديم
   * توزيعته ناقصة جهة أو مشروع عشان يتصلّح بالتعديل. الفلاتر
   * عرض بس والأرقام من نفس السندات مصدرًا واحدًا. */
  function voucherList(state, opts) {
    opts = opts || {};
    const kind = opts.kind || '';
    const projectId = opts.projectId || '';
    const partyId = opts.partyId || '';
    const unclassifiedOnly = !!opts.unclassifiedOnly;
    const includeCancelled = opts.includeCancelled !== false;
    const rows = (state.transactions || [])
      .filter(tx => tx.kind === 'receipt' || tx.kind === 'payment')
      .filter(tx => includeCancelled || !tx.cancelled)
      .filter(tx => !kind || tx.kind === kind)
      .map(tx => {
        const allocs = tx.allocations || [];
        const partyIds = [...new Set(allocs.map(a => a.partyId).filter(Boolean))];
        const projectIds = [...new Set(allocs.map(a => a.projectId).filter(Boolean))];
        const unclassified = !tx.cancelled && allocs.some(a => {
          const linked = a.billingId ? byId(state.billings, a.billingId) : null;
          const goodsReceipt = !!(linked && linked.source === 'goods_receipt');
          return !a.partyId || (!a.projectId && !goodsReceipt);
        });
        return {
          id: tx.id, date: tx.date, voucherNo: tx.voucherNo || '',
          kind: tx.kind, description: tx.description || '',
          responsible: tx.responsible || '', category: tx.category || '',
          amount: txEgpTotal(state, tx), cancelled: !!tx.cancelled,
          partyIds, projectIds, unclassified,
          partyNames: partyIds.map(id => (byId(state.parties, id) || {}).name || '').filter(Boolean),
          projectNames: projectIds.map(id => (byId(state.projects, id) || {}).name || '').filter(Boolean),
          accountNames: [...new Set((tx.lines || []).map(l =>
            (byId(state.accounts, l.accountId) || {}).name || '').filter(Boolean))],
          methods: [...new Set((tx.lines || []).map(l => l.method).filter(Boolean))]
        };
      })
      .filter(r => (!projectId || r.projectIds.includes(projectId)) &&
        (!partyId || r.partyIds.includes(partyId)) &&
        (!unclassifiedOnly || r.unclassified))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) ||
        String(b.voucherNo).localeCompare(String(a.voucherNo)));
    const active = rows.filter(r => !r.cancelled);
    return {
      rows,
      totalIn: fromPiasters(active.filter(r => r.kind === 'receipt')
        .reduce((s, r) => s + toPiasters(r.amount), 0)),
      totalOut: fromPiasters(active.filter(r => r.kind === 'payment')
        .reduce((s, r) => s + toPiasters(r.amount), 0)),
      unclassifiedCount: rows.filter(r => r.unclassified).length
    };
  }


  /* ---------- v24: كل الحركات في مكان واحد ----------
   * سجل موحد لكل حركة مالية في البرنامج من نفس مصادرها الأصلية:
   * سندات (قبض/صرف/مصروف/تحويل/صاحب شركة وسندات الترحيل)،
   * سلف وتسوياتها، يومية، ضمانات، احتجاز محتجَز ومسترد،
   * مصروفات متكررة، شيكات، مستخلصات، مخزن ومشتريات، خطة
   * ومقايسة وأوامر تغيير، عدّ خزينة، وقيود المحاسب اليدوية
   * والافتتاحية. الفلاتر عرض فقط؛ الإجمالي النقدي من السندات
   * الفعلية وحدها حتى لا تُحسب الحركة ومصدرها مرتين. */
  const MOVEMENT_GROUPS = [
    { id: 'receipt', label: 'قبض — استلمت فلوس' },
    { id: 'payment', label: 'صرف ومصروفات — دفعت فلوس' },
    { id: 'owner', label: 'فلوس صاحب الشركة' },
    { id: 'transfer', label: 'تحويلات بين الخزن والبنوك' },
    { id: 'advance', label: 'سلف وعهد وتسوياتها' },
    { id: 'labor', label: 'يومية العمال وسندات دفعها' },
    { id: 'guarantee', label: 'خطابات الضمان' },
    { id: 'retention', label: 'احتجاز واسترداده' },
    { id: 'recurring', label: 'مصروفات متكررة وسنداتها' },
    { id: 'check', label: 'شيكات وسندات ترحيلها' },
    { id: 'billing', label: 'مستخلصات وفواتير' },
    { id: 'stock', label: 'حركات المخزن' },
    { id: 'purchasing', label: 'طلبات وعروض وأوامر واستلامات شراء' },
    { id: 'plan', label: 'خطة ومقايسة وأوامر تغيير' },
    { id: 'cashCount', label: 'عدّ فئات الخزينة' },
    { id: 'accountant', label: 'قيود وضع المحاسب' }
  ];
  const MOVEMENT_SECTION = {
    receipt: 'vouchers', payment: 'vouchers', transfer: 'vouchers',
    owner: 'owner', advance: 'advances', labor: 'labor',
    guarantee: 'guarantees', retention: 'guarantees',
    recurring: 'recurring', check: 'checks', billing: 'billings',
    stock: 'warehouse', purchasing: 'purchasing', plan: 'projects',
    cashCount: 'treasury', accountant: 'accountant'
  };
  function movementList(state, opts) {
    state = state || {};
    opts = opts || {};
    const partyNameOf = (id) => (byId(state.parties, id) || {}).name || '';
    const projectNameOf = (id) => (byId(state.projects, id) || {}).name || '';
    const accountNameOf = (id) => (byId(state.accounts, id) || {}).name || '';
    const rows = [];
    const push = (r) => {
      r.key = r.type + ':' + r.id;
      r.section = MOVEMENT_SECTION[r.group] || 'home';
      r.partyIds = [...new Set((r.partyIds || []).filter(Boolean))];
      r.projectIds = [...new Set((r.projectIds || []).filter(Boolean))];
      r.partyNames = r.partyIds.map(partyNameOf).filter(Boolean);
      r.projectNames = r.projectIds.map(projectNameOf).filter(Boolean);
      r.accountNames = [...new Set((r.accountNames || []).filter(Boolean))];
      r.amount = money(r.amount || 0);
      r.date = r.date ? String(r.date).slice(0, 10) : '';
      r.searchText = normSearch([r.typeLabel, r.number, r.description,
        r.statusLabel, r.responsible, r.partyNames.join(' '),
        r.projectNames.join(' '), r.accountNames.join(' '), r.amount].join(' '));
      rows.push(r);
    };
    const txGroup = (tx) => {
      const src = tx.sourceRef && tx.sourceRef.type;
      if (src === 'labor') return 'labor';
      if (src === 'recurring') return 'recurring';
      if (src === 'check') return 'check';
      if (src === 'retentionRelease') return 'retention';
      if (tx.kind === 'owner_in' || tx.kind === 'owner_out') return 'owner';
      if (tx.kind === 'transfer') return 'transfer';
      return tx.kind === 'receipt' ? 'receipt' : 'payment';
    };
    const txLabel = (tx) => {
      const src = tx.sourceRef && tx.sourceRef.type;
      if (src === 'labor') return 'سند دفع يومية عمال';
      if (src === 'recurring') return 'سند مصروف متكرر مرحّل';
      if (src === 'check') return tx.kind === 'receipt' ? 'سند تحصيل شيك' : 'سند صرف شيك';
      if (src === 'retentionRelease') return tx.kind === 'receipt'
        ? 'سند استرداد احتجاز' : 'سند رد احتجاز';
      return { receipt: 'سند قبض', payment: 'سند صرف / مصروف',
        transfer: 'تحويل بين الخزن', owner_in: 'صاحب الشركة حط فلوس',
        owner_out: 'صاحب الشركة أخد فلوس' }[tx.kind] || 'سند';
    };
    for (const tx of state.transactions || []) {
      const allocs = tx.allocations || [];
      push({
        type: 'transaction', group: txGroup(tx), id: tx.id,
        typeLabel: txLabel(tx), date: tx.date, number: tx.voucherNo || '',
        description: tx.description || tx.category || '',
        amount: txEgpTotal(state, tx),
        direction: tx.kind === 'receipt' || tx.kind === 'owner_in' ? 'in'
          : tx.kind === 'transfer' ? 'transfer' : 'out',
        partyIds: allocs.map(a => a.partyId),
        projectIds: allocs.map(a => a.projectId),
        accountNames: (tx.lines || []).map(l => accountNameOf(l.accountId)),
        responsible: tx.responsible || '', cancelled: !!tx.cancelled,
        statusLabel: tx.cancelled ? 'ملغي بقيد عكسي' : 'ساري',
        cash: !tx.cancelled, sourceRef: tx.sourceRef || null,
        cashInAmount: tx.cancelled ? 0 : fromPiasters((tx.lines || []).reduce((sum, l) => {
          const acc = byId(state.accounts, l.accountId);
          if (!acc || !isEgpAccount(acc) || acc.type === 'check') return sum;
          const isIn = tx.kind === 'receipt' || tx.kind === 'owner_in' ||
            (tx.kind === 'transfer' && l.dir === 'in');
          return sum + (isIn ? toPiasters(l.amount) : 0);
        }, 0)),
        cashOutAmount: tx.cancelled ? 0 : fromPiasters((tx.lines || []).reduce((sum, l) => {
          const acc = byId(state.accounts, l.accountId);
          if (!acc || !isEgpAccount(acc) || acc.type === 'check') return sum;
          const isIn = tx.kind === 'receipt' || tx.kind === 'owner_in' ||
            (tx.kind === 'transfer' && l.dir === 'in');
          return sum + (!isIn ? toPiasters(l.amount) : 0);
        }, 0) + (tx.kind === 'transfer' ? toPiasters(tx.fee) : 0))
      });
    }
    for (const a of state.advances || []) {
      const settled = settledValue(a);
      push({
        type: 'advance', group: 'advance', id: a.id,
        typeLabel: 'سلفة / عهدة', date: a.date, number: a.voucherNo || '',
        description: a.purpose || 'سلفة / عهدة', amount: a.amount,
        direction: 'out', partyIds: [a.partyId], projectIds: [a.projectId],
        accountNames: [accountNameOf(a.accountId)],
        cash: advanceCashPosted(a),
        cashInAmount: 0,
        cashOutAmount: (() => { const acc = byId(state.accounts, a.accountId);
          return advanceCashPosted(a) && acc && isEgpAccount(acc) &&
            acc.type !== 'check' ? money(a.amount) : 0; })(),
        statusLabel: (isLegacyAdvance(a) ? 'قديمة / افتتاحية — ' : '') +
          (isSettledAdvance(a) ? 'اتسوّت بالكامل'
          : settled > 0 ? 'اتسوّى جزء وباقي ' + fmt(advanceOpen(a))
          : 'لسه مفتوحة')
      });
      const settlements = advanceSettlementsRaw(a);
      if (settlements.length) {
        for (const st of settlements) push({
          type: 'advanceSettlement', group: 'advance', id: st.id,
          advanceId: a.id, settlementId: st.id,
          typeLabel: st.legacySettlement ? 'تسوية سابقة لسلفة / عهدة'
            : ({ expense: 'تسوية عهدة بمصروف',
                cash_return: 'رد نقدي من عهدة',
                deduction: 'تسوية عهدة بالخصم من المستحق' }[st.type] ||
              'تسوية سلفة / عهدة'),
          date: st.date || a.settledDate || a.date,
          number: a.voucherNo || '',
          description: (st.category || '') +
            (st.notes ? ' — ' + st.notes : '') +
            (a.purpose ? ' — من عهدة: ' + a.purpose : ''),
          amount: st.amount,
          direction: st.type === 'expense' ? 'out' : 'in',
          partyIds: [a.partyId],
          projectIds: [st.projectId || a.projectId],
          accountNames: [accountNameOf(st.accountId || a.accountId)],
          cash: st.type === 'cash_return' && !st.legacySettlement,
          cashInAmount: (() => { const acc = byId(state.accounts,
            st.accountId || a.accountId);
            return st.type === 'cash_return' && !st.legacySettlement && acc &&
              isEgpAccount(acc) && acc.type !== 'check' ? money(st.amount) : 0; })(),
          cashOutAmount: 0,
          statusLabel: st.legacySettlement ? 'تسوية قبل v26'
            : st.type === 'cash_return' ? 'رجعت نقدًا للحساب'
            : st.type === 'deduction' ? 'اتخصمت من المستحق بلا نقدية'
            : 'اتصرفت على المشروع بلا نقدية'
        });
      } else if (settled > 0) push({
        type: 'advanceSettlement', group: 'advance', id: a.id,
        advanceId: a.id,
        typeLabel: 'تسوية سلفة / عهدة', date: a.settledDate || a.date,
        number: a.voucherNo || '',
        description: 'تسوية من سلفة ' + (a.voucherNo || '') +
          (a.purpose ? ' — ' + a.purpose : ''),
        amount: settled, direction: 'in', partyIds: [a.partyId],
        projectIds: [a.projectId],
        statusLabel: isSettledAdvance(a) ? 'تسوية كاملة' : 'تسوية جزئية'
      });
    }
    for (const r of state.labor || []) {
      const posted = activePostingTx(state, 'labor', r.id);
      const worker = r.workerId ? partyNameOf(r.workerId) : '';
      push({
        type: 'labor', group: 'labor', id: r.id,
        typeLabel: 'يومية عمال', date: r.date, number: '',
        description: (worker || ((r.workers || 0) + ' عامل')) +
          (r.notes ? ' — ' + r.notes : ''),
        amount: laborNet(r, state), direction: 'out',
        partyIds: [r.workerId], projectIds: [r.projectId],
        statusLabel: posted ? 'اتدفعت بسند ' + (posted.voucherNo || '')
          : laborNet(r, state) > 0 ? 'مستحقة — لسه ما اتدفعتش' : 'صافيها صفر'
      });
    }
    for (const g of state.guarantees || []) {
      const guaranteeEvents = guaranteeCashMovements(state)
        .filter(ev => ev.guaranteeId === g.id);
      push({
      type: 'guarantee', group: 'guarantee', id: g.id,
      typeLabel: 'خطاب ضمان ' + (g.kind || ''), date: g.issueDate || g.expiryDate,
      number: '', description: (g.bankName || 'بنك') +
        (guaranteeCoverOf(g) ? ' — غطاء محجوز ' + fmt(guaranteeCoverOf(g)) : '') +
        (Number(g.commission) ? ' — عمولة ' + fmt(g.commission) : '') +
        (g.notes ? ' — ' + g.notes : ''),
      amount: g.amount, direction: 'none', partyIds: [g.partyId],
      cashInAmount: fromPiasters(guaranteeEvents.reduce((sum, ev) => sum + ev.inn, 0)),
      cashOutAmount: fromPiasters(guaranteeEvents.reduce((sum, ev) => sum + ev.out, 0)),
      projectIds: [g.projectId],
      statusLabel: (g.status || 'ساري') +
        (g.expiryDate ? ' — ينتهي ' + g.expiryDate : '')
      });
    }
    for (const b of state.billings || []) {
      if (Number(b.retention) > 0 && b.status !== 'rejected') push({
        type: 'retentionHeld', group: 'retention', id: b.id,
        typeLabel: b.kind === 'client_cert'
          ? 'احتجاز لينا عند العميل' : 'احتجاز علينا للمقاول / المورد',
        date: b.date, number: b.number || '',
        description: 'احتجاز من ' +
          ({ client_cert: 'مستخلص عميل', contractor_cert: 'مستخلص مقاول باطن',
            supplier_invoice: 'فاتورة مورد' }[b.kind] || 'مستخلص') +
          (b.description ? ' — ' + b.description : ''),
        amount: b.retention, direction: b.kind === 'client_cert' ? 'in' : 'out',
        partyIds: [b.partyId], projectIds: [b.projectId],
        statusLabel: 'محتجَز من المستخلص'
      });
    }
    for (const r of state.retentionReleases || []) {
      const tx = (state.transactions || []).find(t => t.id === r.txId);
      push({
        type: 'retentionRelease', group: 'retention', id: r.id,
        typeLabel: r.direction === 'client'
          ? 'استرداد احتجاز من العميل' : 'رد احتجاز لمقاول / مورد',
        date: r.date, number: r.voucherNo || (tx && tx.voucherNo) || '',
        description: (r.kind === 'final' ? 'استرداد نهائي عند التسليم' : 'دفعة استرداد') +
          (r.notes ? ' — ' + r.notes : ''),
        amount: r.amount, direction: r.direction === 'client' ? 'in' : 'out',
        partyIds: [r.partyId], projectIds: [r.projectId],
        accountNames: [accountNameOf(r.accountId)],
        cancelled: !!(tx && tx.cancelled),
        statusLabel: tx && tx.cancelled ? 'سنده ملغي'
          : 'مسجل بسند ' + ((tx && tx.voucherNo) || r.voucherNo || '')
      });
    }
    for (const r of state.recurring || []) {
      const posted = (state.transactions || []).filter(t => !t.cancelled &&
        t.sourceRef && t.sourceRef.type === 'recurring' && t.sourceRef.id === r.id);
      const info = recurringDueInfo(state, r);
      push({
        type: 'recurring', group: 'recurring', id: r.id,
        typeLabel: 'مصروف متكرر',
        date: info.isDue ? info.dueDate : (r.startDate || ''),
        number: '',
        description: r.name + (r.category ? ' — ' + r.category : '') +
          ' — يستحق يوم ' + (r.dayOfMonth || r.day || 1) + ' كل شهر',
        amount: info.isDue ? info.amountDue : r.amount,
        direction: 'out', partyIds: [r.partyId],
        projectIds: [r.projectId],
        statusLabel: r.active === false ? 'موقوف'
          : info.isDue
            ? (info.periods.length > 1
              ? 'مستحق ' + info.periods.length + ' شهور ولسه ما اترحلش'
              : 'مستحق ولسه ما اترحلش')
            : posted.length ? 'شغال — اترحّل ' + posted.length + ' مرة' : 'شغال'
      });
    }
    for (const c of state.checks || []) {
      const posted = activePostingTx(state, 'check', c.id);
      push({
        type: 'check', group: 'check', id: c.id,
        typeLabel: c.direction === 'in' ? 'شيك وارد' : 'شيك صادر',
        date: c.issueDate || c.dueDate, number: c.checkNo || '',
        description: (c.bankName || 'شيك') +
          (c.dueDate ? ' — استحقاق ' + c.dueDate : ''),
        amount: c.amount, direction: c.direction === 'in' ? 'in' : 'out',
        partyIds: [c.partyId], projectIds: [c.projectId],
        accountNames: [accountNameOf(c.accountId)],
        cancelled: c.status === 'cancelled',
        statusLabel: posted ? 'اترحّل بسند ' + (posted.voucherNo || '')
          : ({ pending: 'لسه ما اتصرفش', issued: 'لسه ما اتصرفش',
              deposited: 'اتودع في البنك', under_collection: 'تحت التحصيل',
              cleared: 'اتصرف', paid: 'اتصرف', cashed: 'اتصرف',
              bounced: 'رجع بدون رصيد', cancelled: 'ملغي' }[c.status] || c.status || '')
      });
    }
    for (const b of state.billings || []) push({
      type: 'billing', group: 'billing', id: b.id,
      typeLabel: { client_cert: 'مستخلص عميل',
        contractor_cert: 'مستخلص مقاول باطن',
        supplier_invoice: 'فاتورة مورد' }[b.kind] || 'مستخلص / فاتورة',
      date: b.date, number: b.number || '',
      description: b.description || '', amount: billingNetOf(b),
      direction: b.kind === 'client_cert' ? 'in' : 'out',
      partyIds: [b.partyId], projectIds: [b.projectId],
      cancelled: !!b.archived,
      statusLabel: b.archived ? 'مؤرشف'
        : billingRemaining(state, b) <= 0.005 ? 'اتدفع كله'
        : billingPaid(state, b) > 0
          ? 'اتدفع جزء وباقي ' + fmt(billingRemaining(state, b))
          : 'لسه مفتوح'
    });
    for (const mv of state.stockMoves || []) {
      const mat = byId(state.materials, mv.materialId) || {};
      push({
        type: 'stockMove', group: 'stock', id: mv.id,
        typeLabel: STOCK_KIND[mv.kind] || 'حركة مخزن', date: mv.date,
        number: mv.number || '',
        description: (mat.name || 'صنف') + ' — ' + qtyRound(mv.qty) +
          ' ' + (mat.unit || '') + ' في ' + locationLabel(state, mv.locationId) +
          (mv.kind === 'transfer'
            ? ' ← ' + locationLabel(state, mv.toLocationId) : '') +
          (mv.note ? ' — ' + mv.note : ''),
        amount: mv.amount,
        direction: mv.kind === 'transfer' ? 'transfer'
          : mv.kind === 'issue' || mv.kind === 'supplier_return' ? 'out' : 'in',
        partyIds: [mv.supplierId],
        projectIds: [mv.projectId,
          mv.locationId && mv.locationId !== 'main' ? mv.locationId : null,
          mv.toLocationId && mv.toLocationId !== 'main' ? mv.toLocationId : null],
        responsible: mv.responsible || '',
        statusLabel: mv.receiptId ? 'من إذن استلام مواد'
          : mv.billingId ? 'مربوط بمستحق مورد' : 'حركة مخزن مسجلة'
      });
    }
    for (const r of state.purchaseRequests || []) push({
      type: 'purchaseRequest', group: 'purchasing', id: r.id,
      typeLabel: 'طلب شراء', date: r.date, number: r.number || '',
      description: (r.lines || []).map(l => l.description + ' ' +
        qtyRound(l.qty) + ' ' + (l.unit || '')).join('، '),
      amount: 0, direction: 'none', partyIds: [], projectIds: [r.projectId],
      responsible: r.requestedBy || '',
      statusLabel: PR_STATUS[r.status] || r.status || ''
    });
    for (const q of state.quotations || []) {
      const req = byId(state.purchaseRequests, q.requestId) || {};
      push({
        type: 'quotation', group: 'purchasing', id: q.id,
        typeLabel: 'عرض سعر مورد', date: q.date, number: q.number || '',
        description: 'على طلب ' + (req.number || '') +
          (q.validUntil ? ' — صالح لحد ' + q.validUntil : ''),
        amount: quotationTotal(q), direction: 'out',
        partyIds: [q.supplierId], projectIds: [req.projectId],
        statusLabel: QUOTE_STATUS[q.status] || q.status || ''
      });
    }
    for (const o of state.purchaseOrders || []) {
      const st = purchaseOrderStatus(state, o);
      push({
        type: 'purchaseOrder', group: 'purchasing', id: o.id,
        typeLabel: 'أمر توريد', date: o.date, number: o.number || '',
        description: 'استلم ' + fmt(st.receivedValue) +
          ' وباقي ' + fmt(st.remainingValue) +
          (o.expectedDate ? ' — توريد متوقع ' + o.expectedDate : ''),
        amount: o.total != null ? o.total : st.orderedValue,
        direction: 'out', partyIds: [o.supplierId],
        projectIds: [o.projectId], cancelled: o.status === 'cancelled',
        statusLabel: st.statusLabel
      });
    }
    for (const g of state.goodsReceipts || []) {
      const bil = byId(state.billings, g.billingId);
      push({
        type: 'goodsReceipt', group: 'purchasing', id: g.id,
        typeLabel: 'إذن استلام مواد', date: g.date, number: g.number || '',
        description: 'دخل ' + locationLabel(state, g.locationId) +
          (bil ? ' — اتدفع ' + fmt(billingPaid(state, bil)) +
            ' وباقي للمورد ' + fmt(billingRemaining(state, bil)) : ''),
        amount: g.total, direction: 'in', partyIds: [g.supplierId],
        projectIds: [g.projectId,
          g.locationId && g.locationId !== 'main' ? g.locationId : null],
        responsible: g.receivedBy || '', statusLabel: 'مواد دخلت المخزن ومستحق مورد مسجل'
      });
    }
    for (const b of state.budgets || []) push({
      type: 'budget', group: 'plan', id: b.id,
      typeLabel: 'بند خطة / موازنة', date: '', number: '',
      description: b.category + (b.notes ? ' — ' + b.notes : ''),
      amount: b.planned, direction: 'out', partyIds: [],
      projectIds: [b.projectId], statusLabel: 'مبلغ مخطط'
    });
    for (const b of state.boqItems || []) push({
      type: 'boqItem', group: 'plan', id: b.id,
      typeLabel: 'بند مقايسة', date: '', number: '',
      description: b.description + ' — ' + qtyRound(b.quantity) +
        ' ' + (b.unit || '') + ' × ' + fmt(b.unitPrice),
      amount: boqItemTotal(b), direction: 'in', partyIds: [],
      projectIds: [b.projectId], statusLabel: 'من قيمة العقد'
    });
    for (const c of state.changeOrders || []) push({
      type: 'changeOrder', group: 'plan', id: c.id,
      typeLabel: 'أمر تغيير', date: c.date, number: c.number || '',
      description: c.reason || 'زيادة / نقص بنود مقايسة',
      amount: changeOrderTotal(c),
      direction: changeOrderTotal(c) >= 0 ? 'in' : 'out',
      partyIds: [], projectIds: [c.projectId],
      cancelled: c.status === 'rejected',
      statusLabel: (CHANGE_ORDER_STATUS[c.status] || [c.status])[0]
    });
    for (const c of state.cashCounts || []) push({
      type: 'cashCount', group: 'cashCount', id: c.id,
      typeLabel: 'عدّ فئات خزينة', date: c.date, number: '',
      description: 'رصيد البرنامج ' + fmt(c.bookBalance) +
        ' واللي اتعدّ ' + fmt(c.counted) +
        (c.note ? ' — ' + c.note : ''),
      amount: c.counted, direction: 'none', partyIds: [], projectIds: [],
      accountNames: [accountNameOf(c.accountId)],
      statusLabel: Math.abs(Number(c.diff) || 0) < 0.005 ? 'مطابق'
        : Number(c.diff) < 0 ? 'عجز ' + fmt(-Number(c.diff))
        : 'زيادة ' + fmt(c.diff)
    });
    const entryAmount = (e) => fromPiasters((e.lines || [])
      .reduce((s, l) => s + toPiasters(l.debit || 0), 0));
    for (const e of state.openingEntries || []) push({
      type: 'openingEntry', group: 'accountant', id: e.id,
      typeLabel: 'قيد افتتاحي (وضع المحاسب)', date: e.date,
      number: e.voucherNo || '', description: e.description || '',
      amount: entryAmount(e), direction: 'none', partyIds: [],
      projectIds: [], statusLabel: 'في وضع المحاسب بس'
    });
    for (const e of state.manualEntries || []) push({
      type: 'manualEntry', group: 'accountant', id: e.id,
      typeLabel: 'قيد يدوي (وضع المحاسب)', date: e.date,
      number: e.voucherNo || '', description: e.description || '',
      amount: entryAmount(e), direction: 'none', partyIds: [],
      projectIds: [], statusLabel: 'في وضع المحاسب بس'
    });

    const group = opts.group || opts.type || '';
    const q = normSearch(opts.q || '');
    const filtered = rows.filter(r =>
      (!group || r.group === group || r.type === group) &&
      (!opts.projectId || r.projectIds.includes(opts.projectId)) &&
      (!opts.partyId || r.partyIds.includes(opts.partyId)) &&
      (!opts.from || (r.date && r.date >= opts.from)) &&
      (!opts.to || (r.date && r.date <= opts.to)) &&
      (!q || r.searchText.includes(q) || String(r.amount).includes(q)))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) ||
        String(b.number).localeCompare(String(a.number)) ||
        a.typeLabel.localeCompare(b.typeLabel, 'ar'));
    let cashIn = 0, cashOut = 0;
    for (const r of filtered) {
      if (r.cashInAmount != null || r.cashOutAmount != null) {
        cashIn += toPiasters(r.cashInAmount);
        cashOut += toPiasters(r.cashOutAmount);
      } else if (r.cash) {
        if (r.direction === 'in') cashIn += toPiasters(r.amount);
        else if (r.direction === 'out') cashOut += toPiasters(r.amount);
      }
    }
    const byGroup = {};
    for (const r of filtered) byGroup[r.group] = (byGroup[r.group] || 0) + 1;
    return {
      rows: filtered, totalCount: rows.length, byGroup,
      cashIn: fromPiasters(cashIn), cashOut: fromPiasters(cashOut),
      cashNet: fromPiasters(cashIn - cashOut)
    };
  }

  /* حذف/إلغاء آمن من «كل الحركات»: السندات تتلغي بقيد عكسي،
   * والسجل المرتبط بحركة تانية ما يتحذفش لحد ما الرابط يتشال،
   * مع شرح بسيط يقول يعمل إيه بدل ما يبوّظ الترابط. */
  function movementDeleteError(state, type, id) {
    state = state || {};
    const find = (table) => (state[table] || []).find(x => x.id === id);
    const period = (date, what) => periodCloseError(state, date, what);
    if (type === 'transaction') {
      const tx = find('transactions');
      if (!tx) return 'الحركة مش موجودة';
      return postedTxCancelError(state, tx);
    }
    if (type === 'advance') {
      const a = find('advances');
      if (!a) return 'السلفة مش موجودة';
      let err = period(a.date, 'حذف سلفة / عهدة');
      if (err) return err;
      for (const st of advanceSettlementsRaw(a)) {
        if (st.legacySettlement) continue;
        err = period(st.date || a.settledDate, 'حذف سلفة مسوّاة');
        if (err) return err;
      }
      return settledValue(a) > 0 && !advanceSettlementsRaw(a).length
        ? period(a.settledDate, 'حذف سلفة مسوّاة') : null;
    }
    if (type === 'advanceSettlement') {
      /* المعرف قد يكون معرف التسوية نفسها (v26) أو معرف السلفة
       * في الحركات القديمة بلا تسويات مفصلة. */
      let a = find('advances');
      let st = null;
      if (!a) {
        a = (state.advances || []).find(x =>
          advanceSettlementsRaw(x).some(y => y.id === id));
        if (a) st = advanceSettlementsRaw(a).find(y => y.id === id);
      } else {
        st = advanceSettlementsRaw(a).find(y => y.id === id) || null;
      }
      if (!a) return 'السلفة مش موجودة';
      if (!st && !(settledValue(a) > 0)) return 'مفيش تسوية مسجلة على السلفة دي';
      if (st && st.legacySettlement)
        return 'دي تسوية سابقة من قبل v26 — تعديلها يكون من السلفة نفسها';
      return period((st && st.date) || a.settledDate || a.date,
        'إلغاء تسوية سلفة');
    }
    if (type === 'labor') {
      const r = find('labor');
      if (!r) return 'اليومية مش موجودة';
      const posted = activePostingTx(state, 'labor', id);
      if (posted) return 'اليومية دي اتدفعت بسند ' + (posted.voucherNo || '') +
        ' — إلغِ سند الدفع الأول من «كل الحركات» وبعدين احذف اليومية';
      return period(r.date, 'حذف يومية عمال');
    }
    if (type === 'guarantee') {
      const g = find('guarantees');
      if (!g) return 'خطاب الضمان مش موجود';
      return period(g.issueDate, 'حذف خطاب ضمان');
    }
    if (type === 'retentionHeld')
      return 'الاحتجاز ده جزء من مستخلصه — عدّل نسبة أو مبلغ الاحتجاز من المستخلص نفسه، أو احذف المستخلص لو لسه مالوش سندات مرتبطة';
    if (type === 'retentionRelease') {
      const r = find('retentionReleases');
      if (!r) return 'استرداد الاحتجاز مش موجود';
      return period(r.date, 'إلغاء استرداد احتجاز');
    }
    if (type === 'recurring') {
      const r = find('recurring');
      if (!r) return 'المصروف المتكرر مش موجود';
      const posted = (state.transactions || []).filter(t => !t.cancelled &&
        t.sourceRef && t.sourceRef.type === 'recurring' && t.sourceRef.id === id);
      if (posted.length) return 'المصروف ده اترحّل ' + posted.length +
        ' مرة بسندات صرف — إلغِ سندات الترحيل الأول، أو وقّف المصروف من تعديله بدل حذفه';
      return null;
    }
    if (type === 'check') {
      const c = find('checks');
      if (!c) return 'الشيك مش موجود';
      const posted = activePostingTx(state, 'check', id);
      if (posted) return 'الشيك ده اترحّل بسند ' + (posted.voucherNo || '') +
        ' وحرّك الفلوس — إلغِ سند الترحيل الأول وبعدين احذف الشيك';
      return period(c.issueDate, 'حذف شيك');
    }
    if (type === 'billing') {
      const b = find('billings');
      if (!b) return 'المستخلص / الفاتورة مش موجودة';
      const refs = movementRefs(state, 'billings', id);
      if (refs.has) return 'ما ينفعش يتحذف عشان ' + refs.reasons.join(' و') +
        ' — إلغِ أو عدّل الحركات المرتبطة الأول، أو أرشفه من شاشة المستخلصات';
      return period(b.date, 'حذف مستخلص / فاتورة');
    }
    if (type === 'stockMove') {
      const mv = find('stockMoves');
      if (!mv) return 'حركة المخزن مش موجودة';
      if (mv.receiptId) return 'الحركة دي جزء من إذن استلام مواد — احذف أو عدّل إذن الاستلام نفسه من «كل الحركات» عشان المخزن ومستحق المورد يفضلوا مترابطين';
      if (mv.billingId) {
        const bil = byId(state.billings, mv.billingId);
        if (bil && billingPaid(state, bil) > 0.005)
          return 'وارد المخزن ده اتدفع منه للمورد ' + fmt(billingPaid(state, bil)) +
            ' جنيه — إلغِ سند الدفع الأول وبعدين احذف الوارد';
      }
      const chronology = stockMoveChangeError(state, mv, null);
      if (chronology) return chronology;
      return period(mv.date, 'حذف حركة مخزن');
    }
    if (type === 'purchaseRequest') {
      if (!find('purchaseRequests')) return 'طلب الشراء مش موجود';
      if ((state.quotations || []).some(q => q.requestId === id))
        return 'طلب الشراء ده عليه عروض أسعار — احذف العروض الأول أو ارفض الطلب بدل حذفه';
      if ((state.purchaseOrders || []).some(o => o.requestId === id))
        return 'طلب الشراء ده اتعمل منه أمر توريد — ما ينفعش يتحذف';
      return null;
    }
    if (type === 'quotation') {
      if (!find('quotations')) return 'عرض السعر مش موجود';
      if ((state.purchaseOrders || []).some(o => o.quotationId === id &&
          o.status !== 'cancelled'))
        return 'العرض ده اتعمل منه أمر توريد — إلغِ أمر التوريد الأول لو لسه ما استلمش منه حاجة';
      return null;
    }
    if (type === 'purchaseOrder') {
      const o = find('purchaseOrders');
      if (!o) return 'أمر التوريد مش موجود';
      if (o.status === 'cancelled') return 'أمر التوريد ده ملغي أصلًا';
      if ((state.goodsReceipts || []).some(g => g.orderId === id))
        return 'أمر التوريد ده استلم منه مواد والمستحق اتسجل — ما ينفعش يتلغي، عدّل إذن الاستلام لو فيه غلط';
      return null;
    }
    if (type === 'goodsReceipt') {
      const g = find('goodsReceipts');
      if (!g) return 'إذن الاستلام مش موجود';
      const bil = byId(state.billings, g.billingId);
      if (bil && billingPaid(state, bil) > 0.005)
        return 'إذن الاستلام ده اتدفع منه للمورد ' + fmt(billingPaid(state, bil)) +
          ' جنيه — إلغِ سند الدفع الأول وبعدين احذف الاستلام';
      const receiptMoveIds = new Set((state.stockMoves || [])
        .filter(m => m.receiptId === id).map(m => m.id));
      const consumed = (state.stockMoves || []).some(m =>
        !receiptMoveIds.has(m.id) && m.kind !== 'in' &&
        String(m.date || '') >= String(g.date || '') &&
        (g.lines || []).some(l => l.materialId === m.materialId) &&
        ((m.locationId || 'main') === (g.locationId || 'main') ||
         (m.toLocationId || null) === (g.locationId || 'main')));
      if (consumed)
        return 'مواد من الاستلام ده اتصرفت أو رجعت من المخزن بعد كده — احذف حركات الصرف الأحدث الأول عشان رصيد المخزن ما يبقاش بالسالب';
      return period(g.date, 'حذف إذن استلام');
    }
    if (type === 'budget') return budgetDeleteError(state, id);
    if (type === 'boqItem') return boqItemDeleteError(state, find('boqItems'));
    if (type === 'changeOrder') {
      const c = find('changeOrders');
      if (!c) return 'أمر التغيير مش موجود';
      if (c.status === 'approved')
        return 'أمر التغيير المعتمد ما يتحذفش — غيّر حالته لمرفوض من تعديله لو الاعتماد اتلغى';
      return null;
    }
    if (type === 'cashCount') {
      const c = find('cashCounts');
      if (!c) return 'عدّ الخزينة مش موجود';
      return period(c.date, 'حذف عدّ خزينة');
    }
    if (type === 'openingEntry') {
      const e = find('openingEntries');
      if (!e) return 'القيد الافتتاحي مش موجود';
      return period(e.date, 'حذف قيد افتتاحي');
    }
    if (type === 'manualEntry') {
      const e = find('manualEntries');
      if (!e) return 'القيد اليدوي مش موجود';
      return period(e.date, 'حذف قيد يدوي');
    }
    return 'نوع الحركة ده مش معروف';
  }
  const movementSectionOf = (type) => ({
    transaction: 'vouchers', advance: 'advances',
    advanceSettlement: 'advances', labor: 'labor', guarantee: 'guarantees',
    retentionHeld: 'guarantees', retentionRelease: 'guarantees',
    recurring: 'recurring', check: 'checks', billing: 'billings',
    stockMove: 'warehouse', purchaseRequest: 'purchasing',
    quotation: 'purchasing', purchaseOrder: 'purchasing',
    goodsReceipt: 'purchasing', budget: 'projects', boqItem: 'projects',
    changeOrder: 'projects', cashCount: 'treasury',
    openingEntry: 'accountant', manualEntry: 'accountant'
  }[type] || 'home');

  /* ---------- v16: فلترة مترابطة في كل الشاشات ----------
   * كل حاجة تتفلتر على حسب المشروع والعميل والمورد والمقاول:
   * اختيار مشروع يجيب جهاته (عميله ومورديه ومقاوليه من مستخلصاته
   * وسنداته وسلفه وشيكاته)، واختيار جهة يجيب مشاريعها. الفلتر
   * عرض بس — الأرقام الرسمية والأرصدة ما بتتغيرش، و«الكل» بيرجع
   * كل حاجة. لو مفيش علاقة معروفة ما بنقيّدش المستخدم. */
  function projectRelatedPartyIds(state, projectId) {
    const ids = new Set();
    if (!projectId) return ids;
    const pr = byId(state.projects, projectId);
    if (pr && pr.clientId) ids.add(pr.clientId);
    for (const b of state.billings || [])
      if (b.projectId === projectId && b.partyId) ids.add(b.partyId);
    for (const a of state.advances || [])
      if (a.projectId === projectId && a.partyId) ids.add(a.partyId);
    for (const c of state.checks || [])
      if (c.projectId === projectId && c.partyId) ids.add(c.partyId);
    for (const g of state.guarantees || [])
      if (g.projectId === projectId && g.partyId) ids.add(g.partyId);
    for (const tx of activeTx(state))
      for (const al of tx.allocations || [])
        if (al.projectId === projectId && al.partyId) ids.add(al.partyId);
    return ids;
  }
  function partiesForProject(state, projectId, selectedId, showAll) {
    const all = (state.parties || [])
      .filter(p => !isArchived(p) || p.id === selectedId);
    if (!projectId || showAll) return all;
    const related = projectRelatedPartyIds(state, projectId);
    if (!related.size) return all;
    return all.filter(p => related.has(p.id) || p.id === selectedId);
  }
  function txMatchesScope(tx, scope) {
    scope = scope || {};
    if (!scope.projectId && !scope.partyId) return true;
    return (tx.allocations || []).some(al =>
      (!scope.projectId || al.projectId === scope.projectId) &&
      (!scope.partyId || al.partyId === scope.partyId));
  }
  function scopedTxTotals(state, scope) {
    scope = scope || {};
    let inn = 0, out = 0;
    for (const tx of activeTx(state)) {
      if (scope.periodKey && !String(tx.date || '').startsWith(scope.periodKey)) continue;
      if (tx.kind !== 'receipt' && tx.kind !== 'payment') continue;
      for (const al of tx.allocations || []) {
        if (scope.projectId && al.projectId !== scope.projectId) continue;
        if (scope.partyId && al.partyId !== scope.partyId) continue;
        if (tx.kind === 'receipt') inn += toPiasters(al.amount);
        else out += toPiasters(al.amount);
      }
    }
    return { in: fromPiasters(inn), out: fromPiasters(out),
      net: fromPiasters(inn - out) };
  }
  function billingsInScope(state, scope) {
    scope = scope || {};
    return (state.billings || []).filter(b =>
      (!scope.projectId || b.projectId === scope.projectId) &&
      (!scope.partyId || b.partyId === scope.partyId));
  }

  /* ---------- v16: العمال أفراد مكوّدين ----------
   * كل عامل لوحده بكود WRK ثابت، لأن عامل معين ممكن ياخد سلفة
   * وفيه عمال بياخدوا أكثر من عمال. اليومية ممكن تتربط بعامل فرد
   * (workerId) أو تفضل جماعية زي القديم من غير ما تضيع بيانات. */
  function workerSummary(state, workerId) {
    const adv = advanceSummary(state, workerId);
    const rows = (state.labor || []).filter(r => r.workerId === workerId);
    let wages = 0, laborAdvances = 0, netWages = 0;
    for (const r of rows) {
      wages += laborGrossPiasters(r);
      laborAdvances += Math.max(
        Math.min(laborGrossPiasters(r), toPiasters(r.advances)),
        laborDeductionPiasters(state, r));
      netWages += toPiasters(laborNet(r, state));
    }
    return { days: rows.length, wages: fromPiasters(wages),
      laborAdvances: fromPiasters(laborAdvances),
      netWages: fromPiasters(netWages),
      advancesTotal: adv.total, advancesSettled: adv.settled,
      advancesOpen: adv.open, advancesCount: adv.count,
      openCount: adv.openCount };
  }
  function workersForProject(state, projectId, selectedId) {
    return (state.parties || []).filter(p => p.kind === 'worker' &&
      (!isArchived(p) || p.id === selectedId) &&
      (!projectId || !p.projectId || p.projectId === projectId || p.id === selectedId));
  }

  /* حجم واجهة البرنامج (v15): نسب جاهزة زي تكبير الشاشة في الكمبيوتر.
     القيمة المحفوظة نسبة مئوية، وأي قيمة غريبة ترجع لأقرب نسبة جاهزة. */
  const UI_ZOOM_LEVELS = [50, 70, 80, 90, 100, 110, 125, 150, 200];
  function normalizeUiZoom(v) {
    const n = Number(v);
    if (!isFinite(n) || n <= 0) return 100;
    let best = UI_ZOOM_LEVELS[0];
    for (const lvl of UI_ZOOM_LEVELS)
      if (Math.abs(lvl - n) < Math.abs(best - n)) best = lvl;
    return best;
  }
  function stepUiZoom(v, dir) {
    const cur = normalizeUiZoom(v);
    const i = UI_ZOOM_LEVELS.indexOf(cur);
    const j = Math.min(UI_ZOOM_LEVELS.length - 1, Math.max(0, i + (dir > 0 ? 1 : -1)));
    return UI_ZOOM_LEVELS[j];
  }



  /* ---------- مستخدمون وصلاحيات (v18) ----------
   * المدير الرئيسي بباسورد الفتح الحالي وله كل حاجة. المستخدم
   * الإضافي له باسورد خاص ومصفوفة صلاحيات لكل قسم: عرض، تسجيل،
   * تعديل، مسح. «متوقف» يعني لا عرض ولا أي عملية، والقسم يختفي
   * من القائمة. المنع الفعلي في طبقة الحفظ (db/browser) بنفس
   * الدوال دي، مش إخفاء شاشة بس. */
  const PERMISSION_SECTIONS = [
    { id: 'home', label: 'الرئيسية ولوحة المتابعة' },
    { id: 'projects', label: 'المشاريع والخطة والمقايسة' },
    { id: 'accounts', label: 'الخزن والبنوك والمحافظ' },
    { id: 'vouchers', label: 'سندات القبض والصرف والتحويل' },
    { id: 'movements', label: 'كل الحركات' },
    { id: 'clients', label: 'العملاء' },
    { id: 'suppliers', label: 'الموردين' },
    { id: 'contractors', label: 'المقاولين' },
    { id: 'employees', label: 'الموظفين والمهندسين' },
    { id: 'workers', label: 'العمال' },
    { id: 'billings', label: 'المستخلصات والفواتير' },
    { id: 'checks', label: 'الشيكات' },
    { id: 'dues', label: 'مواعيد ومتأخرات' },
    { id: 'advances', label: 'سلف وعهد' },
    { id: 'labor', label: 'يومية العمال' },
    { id: 'guarantees', label: 'خطابات ضمان واحتجازات' },
    { id: 'recurring', label: 'مصروفات متكررة' },
    { id: 'owner', label: 'فلوس صاحب الشركة' },
    { id: 'warehouse', label: 'مخازن الموقع' },
    { id: 'purchasing', label: 'طلبات شراء وتوريد' },
    { id: 'reports', label: 'التقارير' },
    { id: 'treasury', label: 'شيتات الخزينة والبنوك' },
    { id: 'accountant', label: 'وضع المحاسب' },
    { id: 'settings', label: 'الإعدادات والنسخ الاحتياطي' }
  ];
  const PERMISSION_ACTIONS = [
    { id: 'view', label: 'عرض' }, { id: 'create', label: 'تسجيل' },
    { id: 'edit', label: 'تعديل' }, { id: 'delete', label: 'مسح' },
    { id: 'export', label: 'تصدير' }, { id: 'import', label: 'استيراد' },
    { id: 'print', label: 'طباعة' }, { id: 'approve', label: 'اعتماد' }
  ];
  function normalizePermissions(input, defaults) {
    const src = input && typeof input === 'object' ? input : {};
    const out = {};
    for (const sec of PERMISSION_SECTIONS) {
      const raw = src[sec.id];
      const dflt = defaults && defaults[sec.id] ? defaults[sec.id] : null;
      let p;
      if (raw === 'stopped' || raw === false) p = { view:false, create:false, edit:false,
        delete:false, export:false, import:false, print:false, approve:false };
      else if (raw && typeof raw === 'object') p = {
        view: !!raw.view, create: !!raw.create, edit: !!raw.edit, delete: !!raw.delete,
        /* ترحيل v25: المستخدم القديم يحتفظ بسلوكه — التصدير والطباعة
         * كانا مع العرض، والاستيراد مع التسجيل، والاعتماد مع التعديل. */
        export: raw.export == null ? !!raw.view : !!raw.export,
        import: raw.import == null ? !!raw.create : !!raw.import,
        print: raw.print == null ? !!raw.view : !!raw.print,
        approve: raw.approve == null ? !!raw.edit : !!raw.approve
      };
      else if (dflt) p = { view:!!dflt.view, create:!!dflt.create, edit:!!dflt.edit,
        delete:!!dflt.delete, export:!!dflt.export, import:!!dflt.import,
        print:!!dflt.print, approve:!!dflt.approve };
      else p = { view:true, create:false, edit:false, delete:false,
        export:true, import:false, print:true, approve:false };
      if (p.create || p.edit || p.delete || p.export || p.import || p.print || p.approve)
        p.view = true;
      out[sec.id] = p;
    }
    return out;
  }
  const defaultUserPermissions = () => normalizePermissions(null);
  function userCan(user, section, action) {
    if (!user || user.role === 'admin') return true;
    if (user.active === false) return false;
    const perms = normalizePermissions(user.permissions);
    const p = perms[section];
    return !!(p && p[action || 'view']);
  }
  const sectionLabel = (id) =>
    (PERMISSION_SECTIONS.find(x => x.id === id) || {}).label || id;
  const permissionActionLabel = (id) =>
    (PERMISSION_ACTIONS.find(x => x.id === id) || {}).label || id;
  function permissionError(user, section, action) {
    if (userCan(user, section, action)) return null;
    return 'صلاحيتك لا تسمح بـ«' + permissionActionLabel(action) + '» في قسم «' +
      sectionLabel(section) + '» — اطلب من المدير يفعّلها لك من الإعدادات';
  }
  /* ربط أكشن الحفظ بقسمه وعمليته. exists = السجل موجود أصلًا
   * (تعديل) ولا جديد (تسجيل). يرجع قائمة [قسم، عملية] أو
   * {adminOnly:true} أو null لأكشن قراءة/دخول.
   * قواعد v26: فلوس صاحب الشركة قسمها owner لا السندات؛ أرشفة
   * جهة قسمها حسب نوعها؛ النسخة الاحتياطية الكاملة (يدوية/
   * مشفرة/مجدولة واختيار مجلدها) للمدير فقط لأنها تحمل كل
   * البيانات، بينما تصدير/طباعة قسم بعينه بصلاحية القسم نفسه؛
   * وحذف حركة يحتاج قسم كل الحركات وقسمها الأصلي معًا. */
  function actionPermissions(action, data, exists) {
    data = data || {};
    const item = data.item || data.tx || {};
    const op = exists ? 'edit' : 'create';
    const partySection = { client: 'clients', supplier: 'suppliers',
      contractor: 'contractors', employee: 'employees', worker: 'workers' };
    const txKind = item.kind || data.kind || data.txKind || data.existingKind || '';
    const isOwnerTx = txKind === 'owner_in' || txKind === 'owner_out';
    const knownSection = (sec, fallback) =>
      PERMISSION_SECTIONS.some(x => x.id === sec) ? sec : fallback;
    switch (action) {
      /* getStatePage قراءة جزئية: الصلاحية تُنفذ بفلترة الصفوف
       * نفسها في طبقة البيانات كما في getState، لا بمنع الأكشن. */
      case 'getState': case 'getStatePage':
      case 'login': case 'logout': return null;
      case 'saveVoucher':
        return isOwnerTx ? [['owner', op]] : [['vouchers', op]];
      case 'saveTransfer': return [['vouchers', op]];
      case 'cancelVoucher':
        return isOwnerTx ? [['owner', 'delete']] : [['vouchers', 'delete']];
      case 'deleteMovement': {
        let section = movementSectionOf(data.type);
        if (data.type === 'transaction' && isOwnerTx) section = 'owner';
        const out = [['movements', 'delete']];
        if (section && section !== 'movements') out.push([section, 'delete']);
        return out;
      }
      case 'updateRetentionRelease':
        return [['guarantees', 'edit'], ['vouchers', 'edit']];
      case 'savePurchaseOrder': return [['purchasing', 'edit']];
      case 'saveAccount': return [['accounts', op]];
      case 'saveParty': return [[partySection[item.kind] || 'clients', op]];
      case 'saveProject': case 'saveBudget': case 'saveBoqItem':
        return [['projects', op]];
      case 'saveChangeOrder':
        return item.status === 'approved'
          ? [['projects', op], ['projects', 'approve']] : [['projects', op]];
      case 'deleteBudget': case 'deleteBoqItem': case 'deleteChangeOrder':
        return [['projects', 'delete']];
      case 'saveBilling': return [['billings', op]];
      case 'billingApprovalStatus':
        return data.status === 'manager_approved' ||
            data.fromStatus === 'manager_approved'
          ? [['billings', 'edit'], ['billings', 'approve']]
          : [['billings', 'edit']];
      case 'releaseRetention': return [['guarantees', 'create'], ['vouchers', 'create']];
      case 'saveCheck': return [['checks', op]];
      case 'checkStatus': return [['checks', 'edit']];
      case 'postCheck': return [['checks', 'edit'], ['vouchers', 'create']];
      case 'saveAdvance': return [['advances', op]];
      case 'saveGuarantee': return [['guarantees', op]];
      case 'saveRecurring': return [['recurring', op]];
      case 'postRecurring': return [['recurring', 'edit'], ['vouchers', 'create']];
      case 'saveLabor': return [['labor', op]];
      case 'postLabor': return [['labor', 'edit'], ['vouchers', 'create']];
      case 'saveCashCount': return [['treasury', op]];
      case 'saveMaterial': case 'saveStockMove': return [['warehouse', op]];
      case 'savePurchaseRequest': case 'saveQuotation':
      case 'createPurchaseOrder': case 'saveGoodsReceipt':
        return [['purchasing', op]];
      case 'purchaseRequestStatus':
        return data.status === 'approved'
          ? [['purchasing', 'edit'], ['purchasing', 'approve']]
          : [['purchasing', 'edit']];
      case 'selectQuotation': return [['purchasing', 'edit'], ['purchasing', 'approve']];
      case 'cancelPurchaseOrder': return [['purchasing', 'delete']];
      case 'addAttachment':
        return [[attachmentSection(data.entityType, data.entityKind), 'create']];
      case 'deleteAttachment':
        return [[attachmentSection(data.entityType, data.entityKind), 'delete']];
      case 'openAttachment':
        return [[attachmentSection(data.entityType, data.entityKind), 'view']];
      case 'closePeriod': case 'openPeriod': return [['accountant', 'edit']];
      case 'saveOpeningEntry': return [['accountant', op]];
      case 'deleteOpeningEntry': return [['accountant', 'delete']];
      case 'saveChartAccount': return [['accountant', op]];
      case 'deleteChartAccount': return [['accountant', 'delete']];
      case 'saveManualEntry': return [['accountant', op]];
      case 'deleteManualEntry': return [['accountant', 'delete']];
      case 'archiveItem': case 'deleteItem': {
        const kind = data.kind || data.entityKind || item.kind ||
          data.existingKind || '';
        return [[tablePermissionSection(data.table, kind),
          action === 'archiveItem' ? 'edit' : 'delete']];
      }
      case 'importParties': {
        const section = partySection[data.kind] || 'clients';
        return data.duplicateMode === 'update'
          ? [[section, 'import'], [section, 'edit']]
          : [[section, 'import']];
      }
      case 'importBudgets':
        return data.duplicateMode === 'update'
          ? [['projects', 'import'], ['projects', 'edit']] : [['projects', 'import']];
      case 'importChartAccounts':
        return data.duplicateMode === 'update'
          ? [['accountant', 'import'], ['accountant', 'edit']] : [['accountant', 'import']];
      /* أي مستخدم داخل يقدر يشغّل الفحص الدوري، لكن التفاصيل
       * المحاسبية لا تخرج إلا للمدير/صاحب عرض المحاسب (تُجرّد
       * في db/browser عبر integrityStatusForUser). */
      case 'runIntegrityCheck': return null;
      case 'checkForUpdates': return [['settings', 'view']];
      case 'recordExport':
        return [[knownSection(String(data.section || ''), 'settings'), 'export']];
      case 'recordPrint':
        return [[knownSection(String(data.section || ''), 'vouchers'), 'print']];
      case 'exportBackup': case 'exportEncryptedBackup': case 'manualBackup':
      case 'runScheduledBackup': case 'chooseBackupFolder':
        return { adminOnly: true };
      case 'saveSettings': {
        const changed = Array.isArray(data.changedKeys) ? data.changedKeys : [];
        const sensitive = ['users', 'appUsers', 'backupSchedule',
          'openPasswordHash', 'wipePasswordHash', 'closedThrough'];
        if (data.sensitive === true ||
            changed.some(k => sensitive.includes(k)))
          return { adminOnly: true };
        return [['settings', 'edit']];
      }
      case 'setupPasswords': case 'changePasswords': case 'wipeAll':
      case 'importBackup': case 'seedDemo': case 'saveUser': case 'deleteUser':
        return { adminOnly: true };
      default: return null;
    }
  }
  function attachmentSection(entityType, entityKind) {
    if (entityType === 'party')
      return ({ client:'clients', supplier:'suppliers', contractor:'contractors',
        employee:'employees', worker:'workers' })[entityKind] || 'clients';
    return ({ project:'projects', billing:'billings', transaction:'vouchers',
      check:'checks', advance:'advances', guarantee:'guarantees',
      goodsReceipt:'purchasing', purchaseOrder:'purchasing' })[entityType] || 'reports';
  }
  function tablePermissionSection(table, kind) {
    if (table === 'parties')
      return ({ client: 'clients', supplier: 'suppliers',
        contractor: 'contractors', employee: 'employees',
        worker: 'workers' })[kind] || 'clients';
    return ({ projects: 'projects', billings: 'billings',
      materials: 'warehouse', accounts: 'accounts', checks: 'checks',
      advances: 'advances', labor: 'labor', guarantees: 'guarantees',
      retentionReleases: 'guarantees', recurring: 'recurring',
      budgets: 'projects', boqItems: 'projects', changeOrders: 'projects',
      transactions: 'vouchers', stockMoves: 'warehouse',
      purchaseRequests: 'purchasing', quotations: 'purchasing',
      purchaseOrders: 'purchasing', goodsReceipts: 'purchasing',
      cashCounts: 'treasury', attachments: 'reports',
      auditLog: 'accountant', openingEntries: 'accountant',
      manualEntries: 'accountant', chartAccounts: 'accountant',
      journal: 'accountant' })[table] || 'settings';
  }

  /* ---------- فلترة الحالة حسب صلاحيات المستخدم (v26) ----------
   * المنع في البيانات نفسها لا إخفاء الشاشة: جدول بلا صلاحية
   * عرض يرجع فاضيًا، والجهات تتفلتر بنوعها، وسندات صاحب الشركة
   * بقسم owner وحده، والمرفقات بقسم سجلها وبلا بيانات ملف أو
   * مسار، وسجل التدقيق لوضع المحاسب فقط، والمستخدمون والنسخ
   * الاحتياطي وكلمات السر لا تخرج لغير المدير أبدًا. الإعدادات
   * الأساسية والهوية والإهداء والتواصل تفضل ظاهرة. قسم
   * movements/reports/dues/home وحده لا يمنح جداول تحته. */
  const STATE_TABLE_SECTIONS = {
    accounts: 'accounts', projects: 'projects', budgets: 'projects',
    boqItems: 'projects', changeOrders: 'projects',
    billings: 'billings', checks: 'checks', advances: 'advances',
    labor: 'labor', guarantees: 'guarantees',
    retentionReleases: 'guarantees', recurring: 'recurring',
    materials: 'warehouse', stockMoves: 'warehouse',
    purchaseRequests: 'purchasing', quotations: 'purchasing',
    purchaseOrders: 'purchasing', goodsReceipts: 'purchasing',
    cashCounts: 'treasury', journal: 'accountant',
    openingEntries: 'accountant', manualEntries: 'accountant',
    chartAccounts: 'accountant', auditLog: 'accountant'
  };
  const PARTY_KIND_SECTIONS = { client: 'clients', supplier: 'suppliers',
    contractor: 'contractors', employee: 'employees', worker: 'workers' };
  function scrubSensitive(value, isAdmin) {
    if (Array.isArray(value)) return value.map(v => scrubSensitive(v, isAdmin));
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/password|passwd|secret|token|salt/i.test(k)) continue;
      if (/hash$/i.test(k) && typeof v === 'string') continue;
      if (!isAdmin && (k === 'dataBase64' || k === 'storedName' ||
          k === 'filePath' || k === 'path')) continue;
      out[k] = scrubSensitive(v, isAdmin);
    }
    return out;
  }
  function filterStateForUser(state, user) {
    const src = state && typeof state === 'object' ? state : {};
    const isAdmin = !!user && user.role === 'admin' && user.active !== false;
    const loggedIn = !!user && user.active !== false;
    const canView = (section) => isAdmin || (loggedIn && userCan(user, section, 'view'));
    const settings = (src.settings && typeof src.settings === 'object')
      ? src.settings : {};
    const basicSettings = {};
    for (const k of ['companyName', 'appName', 'developerName', 'contactName',
        'contactPhone', 'dedication', 'about', 'hasOpenPassword',
        'hasWipePassword', 'idleLockMinutes', 'uiZoom', 'uiFont', 'uiLang',
        'uiMode', 'uiModeChosen', 'uiModeNoticeSeen', 'networkUiEnabled',
        'deliveryAlertDays', 'actorName', 'taxRates']) {
      if (settings[k] !== undefined) basicSettings[k] = settings[k];
    }
    if (loggedIn) {
      basicSettings.closedThrough = settings.closedThrough || '';
      /* م6: حالة التشفير فقط للمحدود — بلا مجلد أو مسار أو موعد */
      basicSettings.scheduledBackupEncrypted =
        scheduledBackupEncrypted(settings);
      basicSettings.currentUser = {
        id: user.id || null, name: user.name || '',
        username: user.username || user.name || '',
        role: user.role || 'user', active: user.active !== false,
        permissions: isAdmin ? undefined : normalizePermissions(user.permissions)
      };
      if (basicSettings.currentUser.permissions === undefined)
        delete basicSettings.currentUser.permissions;
    }
    if (isAdmin) {
      const full = scrubSensitive(JSON.parse(JSON.stringify(src)), true);
      full.settings = Object.assign({}, full.settings || {}, basicSettings,
        { users: scrubSensitive((settings.users || []).map(u => ({
            id: u.id, name: u.name, username: u.username || u.name,
            active: u.active !== false,
            permissions: normalizePermissions(u.permissions)
          })), true),
          backupSchedule: settings.backupSchedule,
          lastBackupAt: settings.lastBackupAt,
          lastScheduledBackupAt: settings.lastScheduledBackupAt,
          lastScheduledBackupPath: settings.lastScheduledBackupPath,
          lastScheduledBackupError: settings.lastScheduledBackupError,
          lastScheduledBackupEncrypted:
            settings.lastScheduledBackupEncrypted,
          lastIntegrityCheck: settings.lastIntegrityCheck,
          fxRates: settings.fxRates,
          fxRatesUpdatedAt: settings.fxRatesUpdatedAt });
      for (const k of Object.keys(full.settings))
        if (full.settings[k] === undefined) delete full.settings[k];
      return full;
    }
    const out = { settings: basicSettings };
    if (canView('accounts') || canView('reports')) {
      out.settings.fxRates = settings.fxRates || {};
      out.settings.fxRatesUpdatedAt = settings.fxRatesUpdatedAt || {};
    }
    if (loggedIn && settings.lastIntegrityCheck)
      out.settings.lastIntegrityCheck =
        integrityStatusForUser(settings.lastIntegrityCheck, false);
    for (const table of IMPORT_TABLES.concat(['journal'])) {
      if (table === 'parties' || table === 'transactions' ||
          table === 'attachments') continue;
      const section = STATE_TABLE_SECTIONS[table];
      out[table] = section && canView(section) && Array.isArray(src[table])
        ? scrubSensitive(JSON.parse(JSON.stringify(src[table])), false) : [];
    }
    const anyPartySection = Object.values(PARTY_KIND_SECTIONS)
      .some(sec => canView(sec));
    out.parties = Array.isArray(src.parties) ? src.parties
      .filter(p => {
        const sec = PARTY_KIND_SECTIONS[p && p.kind];
        return sec ? canView(sec) : anyPartySection;
      })
      .map(p => scrubSensitive(JSON.parse(JSON.stringify(p)), false)) : [];
    out.transactions = Array.isArray(src.transactions) ? src.transactions
      .filter(tx => (tx.kind === 'owner_in' || tx.kind === 'owner_out')
        ? canView('owner') : canView('vouchers'))
      .map(tx => scrubSensitive(JSON.parse(JSON.stringify(tx)), false)) : [];
    out.attachments = Array.isArray(src.attachments) ? src.attachments
      .filter(a => {
        let kind = a.entityKind;
        if (a.entityType === 'party' && !kind) {
          const party = byId(src.parties, a.entityId);
          kind = party && party.kind;
        }
        return canView(attachmentSection(a.entityType, kind));
      })
      .map(a => scrubSensitive(JSON.parse(JSON.stringify(a)), false)) : [];
    return out;
  }

  /* ---------- مكتبة خطوط ولغة واجهة (v18) ----------
   * خطوط عربية/إنجليزية مضمّنة محليًا في src/renderer/fonts
   * (Noto وLiberation برخصة OFL) تعمل دون إنترنت، واختيار
   * المستخدم يتحفظ في الإعدادات. اللغة الافتراضية عربي،
   * والإنجليزي لواجهة البرنامج مع اتجاه LTR. */
  const UI_FONTS = [
    { id: 'system', label: 'خط الجهاز الافتراضي',
      family: '"Segoe UI",Tahoma,"Binaa Kufi",Arial,sans-serif',
      note: 'خط ويندوز المعتاد مع بديل عربي مضمّن' },
    { id: 'kufi', label: 'Noto Kufi Arabic — كوفي واضح',
      family: '"Binaa Kufi","Segoe UI",Tahoma,Arial,sans-serif',
      note: 'عربي وإنجليزي وأرقام واضحة، مناسب للعناوين والجداول' },
    { id: 'sansArabic', label: 'Noto Sans Arabic — عربي بسيط',
      family: '"Binaa Sans Arabic","Segoe UI",Tahoma,Arial,sans-serif',
      note: 'شكل بسيط ومريح في النصوص الطويلة' },
    { id: 'naskh', label: 'Noto Naskh Arabic — نسخ كلاسيكي',
      family: '"Binaa Naskh","Segoe UI",Tahoma,Arial,sans-serif',
      note: 'نسخ تقليدي أنيق للقراءة' },
    { id: 'liberation', label: 'Liberation Sans — إنجليزي واضح',
      family: '"Binaa Liberation","Binaa Sans Arabic",Arial,sans-serif',
      note: 'إنجليزي واضح مع بديل عربي مضمّن' }
  ];
  const normalizeUiFont = (v) =>
    UI_FONTS.some(f => f.id === v) ? v : 'system';
  const normalizeUiLang = (v) => v === 'en' ? 'en' : 'ar';
  /* 26.2.0: الوضع المبسط افتراضي لصاحب الشركة غير المحاسب،
   * والشبكة إضافة اختيارية مخفية حتى تُفعّل أو يوجد إعداد قائم. */
  const normalizeUiMode = (v) => v === 'full' ? 'full' : 'simple';
  const normalizeNetworkUiEnabled = (v) => v === true || v === '1' || v === 1;
  const normalizeUiModeNoticeSeen = (v) => v === true || v === '1' || v === 1;
  /* 26.2.1: تنبيه مرة واحدة للمستخدم القديم اللي القائمة اتغيرت
   * عنده للوضع المبسط من غير ما يختاره بنفسه. التثبيت الجديد
   * بيبدأ بعلامة «شافه» فلا يظهر، ومن اختار وضعًا صراحة لا يظهر. */
  const shouldShowUiModeNotice = (settings) => {
    const st = settings && typeof settings === 'object' ? settings : {};
    return normalizeUiMode(st.uiMode) === 'simple' &&
      st.uiModeChosen !== true &&
      !normalizeUiModeNoticeSeen(st.uiModeNoticeSeen);
  };

  return {
    fmt, fmtCount, money, toPiasters, fromPiasters, byId,
    PASSWORD_MIN_LENGTH, passwordPolicyError, loginLockDelaySeconds,
    MAX_MONEY_AMOUNT, MAX_TEXT_LENGTH, validateMoneyValue,
    validateInputLimits, collectDateRangeWarnings,
    repairBillingPaidBaselines, validateGuarantee,
    accountBalance, accountMovements, totalLiquidity,
    partyBalance, projectSummary, statementFor, projectCodeOf,
    allocationNature, allocationIsDirect, deductionIsBillingSettlement,
    homeTotals, extraPayablePiasters,
    statementProjectTotals, statementPartyTotals,
    filterStatementByProject, filterStatementByParty,
    STATEMENT_PRESETS, statementPeriodRange, accountStatement,
    totalsByPeriod, bankMovement, periodKey,
    overdueClients, obligations, aging, canSpend, isOpenCheck,
    linkedCheckExcess, CHECK_CLOSED_STATUS,
    DENOMINATIONS, countCash,
    CHART, buildJournal, journalBalanced, trialBalance, validateVoucher,
    BACKUP_VERSION, localDate, addDays, isDateStr,
    settledValue, isSettledAdvance, advanceOpen, advanceCashPosted,
    isLegacyAdvance, advanceSettlementTotals, normalizeAdvance,
    validateAdvance, prepareAdvance, addAdvanceSettlement,
    ADVANCE_SETTLEMENT_TYPES, advanceSettlementsRaw, settlementPiasters,
    validateCheck, prepareCheck, CHECK_STATUS,
    normalizeCheck, normalizeBilling, normalizeStateV26,
    billingNetOf, billingPaid, billingRemaining, billingLegacyBaseline,
    billingStatusOf, BILLING_APPROVAL_STATUS,
    BILLING_APPROVAL_TRANSITIONS, billingApprovalStatusOf,
    billingApprovalTransitionError, applyBillingApproval, resetBillingApprovalOnFinancialEdit, boqItemRefError,
    billingPaidPiasters, billingAllocationsPiasters,
    billingDeductionPiasters, billingBaselinePiasters,
    billingPoolAllocations, billingPoolPiasters,
    PARTY_CODE_PREFIX, nextPartyCode, assignPartyCode, ensurePartyCodes,
    nextAdvanceNo, advanceSummary,
    projectBalance, validateImportBackup, IMPORT_TABLES,
    ARCHIVE_TABLES, isArchived, visibleItems, setArchived,
    movementRefs, canHardDelete, PROTECTED_FIELDS, mergeProtectedFields,
    normSearch, searchMovements, homeAlerts,
    nextVoucherNo, activePostingTx, isPosted,
    buildCheckPosting, laborGross, laborNet, buildLaborPosting,
    recurringPeriodKey, recurringDueDate, recurringDueInfo, buildRecurringPosting,
    postedEditError,
    BOQ_UNITS, CHANGE_ORDER_STATUS, qtyRound,
    boqItemTotal, baseBoqItems, effectiveBoqItems, boqTotal, hasBoq,
    projectContractValue, validateBoqItem, boqItemDeleteError,
    executedQtyByItem, boqProgress, certLinesValue,
    changeOrderTotal, approvedChangeOrders, approvedChangeTotal, validateChangeOrder,
    retentionAmountOf, retentionSummary, retentionRemainingForBilling,
    buildRetentionRelease,
    subcontractorGross, subcontractorStatement, prepareBilling,
    buildBillingJournal, buildAdvanceJournals, buildBillingBaselineJournal,
    accountantJournal,
    CURRENCIES, currencyCodeOf, currencyLabel, isEgpAccount,
    liquidityByCurrency, lineEgpAmount, txEgpTotal, convertedLiquidity,
    ATTACHMENT_ENTITY_TYPES, ATTACHMENT_MAX_BYTES, ATTACHMENT_MAX_BYTES_BROWSER,
    ATTACHMENT_MIMES, validateAttachmentMeta, attachmentsFor,
    APP_VERSION, SCHEMA_VERSION, MIGRATIONS, migrationPlan,
    AUDIT_LOG_LIMIT, AUDIT_LOG_KEEP,
    DEFAULT_IDLE_LOCK_MINUTES, UPDATE_RESPONSE_MAX_BYTES,
    updateResponseTooLarge, scheduledBackupEncrypted,
    AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS, makeAuditEntry, filterAuditLog,
    closedThroughOf, isDateClosed, periodCloseError, periodChangeError,
    validateSourceRef, sourceRefTarget, postedTxEditError,
    postedTxCancelError, txCancelError, txEditError,
    buildReversalEntry, validateOpeningEntry, openingJournalEntries, accountLedger,
    CHART_TYPES, effectiveChart, chartNameOf, validateChartAccount,
    chartAccountUsed, chartAccountDeleteError, financialStatements,
    validateJournalEntry, validateManualEntry, manualJournalEntries,
    BACKUP_SCHEDULE_MODES, normalizeBackupKeep, backupScheduleOf, scheduledBackupDue, duplicateWarning,
    voucherDuplicateFingerprint, backupStaleAlert,
    externalBackupStaleAlert, DEFAULT_TAX_RATES, TAX_RATES_NOTE, compareVersions,
    updateInfoFromRelease, dataIntegrityCheck, voucherChangeSummary,
    paginateRows, pageMeta, STATE_PAGE_TABLES,
    normAr, normalizeStatePageQuery, filterJournalEntries,
    integrityStatusForUser,
    scheduledBackupEncryptionStatus, FX_RATE_MAX_AGE_DAYS, fxRateInfo,
    attachmentPreflight,
    ENCRYPTED_BACKUP, isEncryptedBackup, validateEncryptedWrapper,
    MATERIAL_UNITS, PR_STATUS, QUOTE_STATUS, STOCK_KIND,
    nextDocNo, nextMaterialCode, validateMaterial, locationLabel,
    stockBalance, stockSummary, inventoryValue,
    projectMaterialsCost, projectMaterialNetQty,
    prepareStockMove, buildStockJournal,
    cleanDocLines, docLinesTotal,
    validatePurchaseRequest, validateQuotation, quotationTotal,
    compareQuotations, buildPurchaseOrder, purchaseOrderStatus,
    prepareGoodsReceipt, supplierReceiptsSummary,
    cashflowForecast, dashboardSummary,
    dueAlerts, projectComparison, managerDashboard,
    siteToday, weeklyAlertsDigest, projectCostVsBoq, purchaseRequestStockInfo,
    directCostAllocationRows,
    MOVEMENT_AUDIT_ENTITY, auditTrailFor, lastAuditFor,
    budgetActualByCategory, validateBudgetItem, budgetDeleteError, budgetPlanSummary,
    partyRelatedProjectIds, projectsForParty, billingsForParty,
    PLACE_TYPES, WALLET_METHODS, isInstaAccount, accountPlace,
    methodsForPlace, accountsForPlace, defaultMethodForPlace,
    normalizeAccount, accountVoucherLabel, voucherList,
    MOVEMENT_GROUPS, movementList, movementDeleteError, movementSectionOf,
    laborGrossPiasters, laborDeductionAllocations, laborDeductionPiasters,
    openCheckCommitments, openCheckCommitmentPiasters,
    taxPayableDetails, taxPayablePiasters,
    openingBalanceReconciliation, derivedOpeningJournalEntry,
    guaranteeCoverOf, guaranteeIsActive, guaranteeCashMovements,
    buildGuaranteeJournals, buildOpenCheckJournal,
    billingSupplierReturnPiasters, billingPoolAllocationDetails,
    poolAmountForSource, isGoodsReceiptBilling, isRetentionReleaseTx,
    isTaxSettlementAllocation, fxBookAdjustments, recurringPostedPeriods,
    stockMoveChangeError, purchaseRequestEditError, boqExecutedValue,
    planLaborAdvanceSync, closedPeriodRestoreError, overdraftWarnings,
    projectRelatedPartyIds, partiesForProject, txMatchesScope,
    scopedTxTotals, billingsInScope, workerSummary, workersForProject,
    UI_ZOOM_LEVELS, normalizeUiZoom, stepUiZoom,
    PERMISSION_SECTIONS, PERMISSION_ACTIONS, normalizePermissions, attachmentSection,
    defaultUserPermissions, userCan, permissionError, actionPermissions,
    filterStateForUser, STATE_TABLE_SECTIONS, SOURCE_REF_TABLES,
    tablePermissionSection, sectionLabel, permissionActionLabel,
    UI_FONTS, normalizeUiFont, normalizeUiLang, normalizeUiMode,
    normalizeNetworkUiEnabled, normalizeUiModeNoticeSeen,
    shouldShowUiModeNotice,
    DEFAULT_DELIVERY_ALERT_DAYS, normalizeDeliveryAlertDays,
    deliveryAlertDaysOf, projectDeliveryInfo, projectDeliveryAlerts
  };
});
