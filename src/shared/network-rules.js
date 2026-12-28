'use strict';
/*
 * network-rules.js — قواعد الشبكة المحلية النقية (بدون قاعدة بيانات وبدون واجهة)
 * يعمل في Node (للاختبارات والـmain process) وفي المتصفح (window.NetworkRules).
 *
 * نموذج حامد المحسوم: جهاز المدير رئيسي على شبكة المكتب، والموظفون يدخلون
 * بحساباتهم وصلاحياتهم والحركة باسمهم من جلسة الخادم. عند غياب الرئيسي
 * الموظف يُدخل جديدًا فقط في صندوق صادر محلي مشفر، وممنوع التعديل والحذف
 * والإلغاء والاعتماد والترحيل والإعدادات والمرفقات والقيود المحاسبية.
 * عند عودة الرئيسي يندمج الصادر تلقائيًا بأرقام نهائية من الرئيسي،
 * والتعارض يروح لقائمة مراجعة المدير — لا يضيع ولا يندمج صامتًا.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NetworkRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  /* الأكشنز المسموحة أوفلاين: إنشاء سجل جديد فقط، لا تعديل لموجود.
   * ملحوظة: saveVoucher/saveTransfer حمولتهما data.tx وباقي الأكشنز data.item. */
  const CREATE_ONLY_ACTIONS = [
    'saveVoucher', 'saveTransfer', 'saveParty', 'saveProject', 'saveAccount',
    'saveBilling', 'saveBoqItem', 'saveCheck', 'saveAdvance', 'saveBudget',
    'saveGuarantee', 'saveRecurring', 'saveLabor', 'saveMaterial',
    'saveStockMove', 'savePurchaseRequest', 'saveQuotation',
    'saveGoodsReceipt', 'saveCashCount'
  ];
  const CREATE_ONLY_SET = new Set(CREATE_ONLY_ACTIONS);

  /* أكشنز محلية على جهاز الموظف نفسه: لا تمر على الشبكة ولا تدخل الصادر. */
  const LOCAL_ACTIONS = [
    'setUiZoom', 'savePdf', 'chooseBackupFolder', 'confirmClose',
    'openExternal', 'checkForUpdates'
  ];

  const ACTION_LABELS = {
    saveVoucher: 'سند قبض/صرف',
    saveTransfer: 'تحويل بين الحسابات',
    saveParty: 'جهة (عميل/مورد/موظف)',
    saveProject: 'مشروع',
    saveAccount: 'حساب خزينة/بنك',
    saveBilling: 'مستخلص',
    saveBoqItem: 'بند مقايسة',
    saveCheck: 'شيك',
    saveAdvance: 'سلفة/عهدة',
    saveBudget: 'بند موازنة',
    saveGuarantee: 'خطاب ضمان',
    saveRecurring: 'مصروف متكرر',
    saveLabor: 'يومية عمالة',
    saveMaterial: 'صنف مخزن',
    saveStockMove: 'حركة مخزن',
    savePurchaseRequest: 'طلب شراء',
    saveQuotation: 'عرض سعر',
    saveGoodsReceipt: 'إذن استلام مواد',
    saveCashCount: 'جرد خزينة',
    cancelVoucher: 'إلغاء سند',
    deleteMovement: 'حذف حركة',
    billingApprovalStatus: 'اعتماد مستخلص',
    purchaseRequestStatus: 'حالة طلب شراء',
    selectQuotation: 'اختيار عرض سعر',
    createPurchaseOrder: 'إنشاء أمر شراء',
    cancelPurchaseOrder: 'إلغاء أمر شراء',
    checkStatus: 'تغيير حالة شيك',
    postCheck: 'ترحيل شيك',
    postLabor: 'ترحيل يومية عمالة',
    postRecurring: 'ترحيل مصروف متكرر',
    releaseRetention: 'صرف احتجاز',
    updateRetentionRelease: 'تعديل صرف احتجاز',
    addAttachment: 'إضافة مرفق',
    deleteAttachment: 'حذف مرفق',
    openAttachment: 'فتح مرفق',
    saveManualEntry: 'قيد محاسبي يدوي',
    deleteManualEntry: 'حذف قيد محاسبي',
    saveOpeningEntry: 'قيد افتتاحي',
    deleteOpeningEntry: 'حذف قيد افتتاحي',
    saveChartAccount: 'حساب شجرة محاسبية',
    deleteChartAccount: 'حذف حساب شجرة محاسبية',
    saveSettings: 'إعدادات البرنامج',
    saveUser: 'حساب مستخدم',
    deleteUser: 'حذف حساب مستخدم',
    setupPasswords: 'تعيين باسوردات',
    changePasswords: 'تغيير باسوردات',
    closePeriod: 'إقفال فترة',
    openPeriod: 'فتح فترة',
    importBackup: 'استيراد نسخة احتياطية',
    exportBackup: 'تصدير نسخة احتياطية',
    exportEncryptedBackup: 'تصدير نسخة احتياطية مشفرة',
    manualBackup: 'نسخة احتياطية يدوية',
    wipeAll: 'مسح كل البيانات',
    seedDemo: 'بيانات تجريبية',
    login: 'تسجيل دخول',
    logout: 'تسجيل خروج',
    getState: 'تحديث البيانات',
    networkChangeAccountPassword: 'تغيير كلمة مرور الحساب على الرئيسي',
    networkChangeOfflinePassword: 'إعادة تشفير ملفات الجهاز / الاسترداد',
    networkRecoverOffline: 'استرداد صندوق الصادر بالباسورد القديم',
    networkSetBindAddress: 'عنوان ربط خادم الرئيسي'
  };

  /* مجموعة الحالة (state) التي يسكنها السجل المنشأ، للعرض المتفائل أوفلاين. */
  const ACTION_COLLECTIONS = {
    saveVoucher: 'transactions', saveTransfer: 'transactions',
    saveParty: 'parties', saveProject: 'projects', saveAccount: 'accounts',
    saveBilling: 'billings', saveBoqItem: 'boqItems', saveCheck: 'checks',
    saveAdvance: 'advances', saveBudget: 'budgets',
    saveGuarantee: 'guarantees', saveRecurring: 'recurring',
    saveLabor: 'labor', saveMaterial: 'materials',
    saveStockMove: 'stockMoves', savePurchaseRequest: 'purchaseRequests',
    saveQuotation: 'quotations', saveGoodsReceipt: 'goodsReceipts',
    saveCashCount: 'cashCounts'
  };

  const isTempId = (id) => typeof id === 'string' && id.startsWith('tmp-');
  const isLocalAction = (action) =>
    typeof action === 'string' &&
    (LOCAL_ACTIONS.includes(action) || action.startsWith('closePrompt') ||
     action.startsWith('network'));

  /* السجل نفسه داخل الحمولة: data.tx للسندات وdata.item لغيرها. */
  function payloadRecord(action, data) {
    if (!data || typeof data !== 'object') return null;
    if (action === 'saveVoucher' || action === 'saveTransfer')
      return (data.tx && typeof data.tx === 'object') ? data.tx : null;
    if (data.item && typeof data.item === 'object') return data.item;
    if (data.tx && typeof data.tx === 'object') return data.tx;
    return null;
  }

  function payloadRecordId(action, data) {
    const rec = payloadRecord(action, data);
    if (rec && rec.id != null && rec.id !== '') return String(rec.id);
    if (data && data.id != null && data.id !== '') return String(data.id);
    return null;
  }

  function setPayloadRecordId(action, data, id) {
    const rec = payloadRecord(action, data);
    if (rec) { rec.id = id; return true; }
    if (data && typeof data === 'object') { data.id = id; return true; }
    return false;
  }

  /* إنشاء جديد فقط: أكشن مسموح، ولا id حقيقي موجود (tmp- يعني جديد لسه). */
  function isCreateOnly(action, data) {
    if (!CREATE_ONLY_SET.has(action)) return false;
    const id = payloadRecordId(action, data);
    return !id || isTempId(id);
  }

  const APPROVAL_ACTIONS = new Set([
    'billingApprovalStatus', 'purchaseRequestStatus', 'selectQuotation',
    'createPurchaseOrder', 'cancelPurchaseOrder', 'checkStatus',
    'postCheck', 'postLabor', 'postRecurring', 'releaseRetention',
    'updateRetentionRelease', 'closePeriod', 'openPeriod'
  ]);
  const SETTINGS_ACTIONS = new Set([
    'saveSettings', 'saveUser', 'deleteUser', 'setupPasswords',
    'changePasswords', 'importBackup', 'exportBackup',
    'exportEncryptedBackup', 'manualBackup', 'runScheduledBackup',
    'wipeAll', 'seedDemo', 'importParties', 'importChartAccounts',
    'importBudgets', 'recordExport', 'recordPrint', 'runIntegrityCheck'
  ]);
  const ATTACHMENT_ACTIONS = new Set([
    'addAttachment', 'deleteAttachment', 'openAttachment'
  ]);
  const JOURNAL_ACTIONS = new Set([
    'saveManualEntry', 'deleteManualEntry', 'saveOpeningEntry',
    'deleteOpeningEntry', 'saveChartAccount', 'deleteChartAccount'
  ]);

  /*
   * سبب المنع أوفلاين برسالة عربية واضحة لغير المحاسب، أو null لو مسموح
   * (إنشاء جديد من القائمة). لا مرفقات ولا قيود محاسبية ولا اعتماد
   * ولا إعدادات أوفلاين — دي كلها تستنى عودة جهاز المدير الرئيسي.
   */
  function offlineForbiddenReason(action, data) {
    if (isCreateOnly(action, data)) return null;
    const label = ACTION_LABELS[action] || 'العملية دي';
    const wait = 'استنى لما جهاز المدير الرئيسي يرجع على الشبكة واعملها وانت متصل.';
    if (CREATE_ONLY_SET.has(action))
      return 'جهاز المدير الرئيسي مش متاح دلوقتي، فمسموح تدخّل جديد بس — ' +
        'تعديل ' + label + ' موجود أصلًا ممنوع أوفلاين عشان الأرقام ما تتلخبطش. ' + wait;
    if (typeof action === 'string' &&
        (action.startsWith('delete') || action.startsWith('cancel') ||
         action === 'archiveItem'))
      return 'الحذف والإلغاء ممنوعين وجهاز المدير الرئيسي مش متاح — ' +
        label + ' يستنى الاتصال. ' + wait;
    if (APPROVAL_ACTIONS.has(action))
      return 'الاعتماد والترحيل ممنوعين وجهاز المدير الرئيسي مش متاح — ' +
        label + ' يستنى الاتصال. ' + wait;
    if (ATTACHMENT_ACTIONS.has(action))
      return 'المرفقات ما بتتسجلش أوفلاين — ' + label + ' يستنى الاتصال ' +
        'بجهاز المدير الرئيسي. ' + wait;
    if (JOURNAL_ACTIONS.has(action))
      return 'القيود المحاسبية ما بتتسجلش أوفلاين — ' + label +
        ' يستنى الاتصال بجهاز المدير الرئيسي. ' + wait;
    if (SETTINGS_ACTIONS.has(action))
      return 'الإعدادات والحسابات والنسخ الاحتياطي ممنوعة وجهاز المدير ' +
        'الرئيسي مش متاح — ' + label + ' يستنى الاتصال. ' + wait;
    return 'جهاز المدير الرئيسي مش متاح دلوقتي، فمسموح تدخّل جديد بس ' +
      '(سندات وجهات ومشاريع وحسابات ومستخلصات وشيكات وسلف...). ' +
      label + ' مش متاح أوفلاين. ' + wait;
  }

  /* عنوان IPv4 خاص/محلي فقط (loopback وRFC1918 وlink-local) — لا إنترنت. */
  function isPrivateIpv4(address) {
    const parts = String(address || '').trim().split('.').map(Number);
    if (parts.length !== 4 ||
        parts.some(n => !Number.isInteger(n) || n < 0 || n > 255))
      return false;
    const x = parts[0], y = parts[1];
    return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) ||
      (x === 192 && y === 168) || (x === 169 && y === 254);
  }

  /*
   * التحقق من عنوان ربط خادم الرئيسي (bindAddress) — قاعدة نقية للواجهة
   * والخادم معًا:
   * - فاضي/null = تلقائي: أول عنوان LAN خاص على الجهاز (أو loopback لو
   *   مفيش شبكة)، وهو الافتراضي الآمن.
   * - عنوان LAN خاص محدد أو 127.0.0.1 = ربط محدد بهذا العنوان فقط
   *   (الخادم يضيف loopback دائمًا للعمل المحلي/الاختبارات).
   * - 0.0.0.0 = كل الواجهات، خيار متقدم صريح فقط (advanced:true) لأن
   *   الجهاز ممكن يكون على شبكات تانية (VPN/واي فاي عام).
   * - أي عنوان عام أو اسم مضيف = مرفوض.
   */
  function validateBindAddress(value) {
    if (value == null || String(value).trim() === '')
      return { ok: true, address: '', auto: true, advanced: false,
        loopback: false };
    let address = String(value).trim().toLowerCase();
    if (address === 'localhost') address = '127.0.0.1';
    if (address === '0.0.0.0')
      return { ok: true, address, auto: false, advanced: true,
        loopback: false };
    if (address === '127.0.0.1')
      return { ok: true, address, auto: false, advanced: false,
        loopback: true };
    if (isPrivateIpv4(address))
      return { ok: true, address, auto: false, advanced: false,
        loopback: false };
    return { ok: false, address: '', auto: false, advanced: false,
      loopback: false,
      error: 'عنوان الربط لازم يكون فاضي (تلقائي) أو عنوان شبكة محلية خاص ' +
        'من عناوين الجهاز ده (مثال: 192.168.1.10) — العناوين العامة ' +
        'وأسماء المضيفين مرفوضة، والبرنامج على شبكة المكتب بس' };
  }

  return {
    CREATE_ONLY_ACTIONS, CREATE_ONLY_SET, LOCAL_ACTIONS, ACTION_LABELS,
    ACTION_COLLECTIONS, isTempId, isLocalAction, payloadRecord,
    payloadRecordId, setPayloadRecordId, isCreateOnly, offlineForbiddenReason,
    isPrivateIpv4, validateBindAddress
  };
});
