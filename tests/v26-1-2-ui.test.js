'use strict';
/* 26.1.2 واجهة — ج1 تغيير باسورد الموظف الذاتي، تصحيح نصوص
 * تحذير الصادر وعدد المعلّق الحقيقي من الأجهزة، ج2 هجرة
 * القيود/التدقيق إلى getStatePage، ج4 تقسيم ui-helpers،
 * ن6 توثيق CSP. تحليل ثابت على نمط v26-1-1-ui-audit. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('src/renderer/app.js');
const helpers = read('src/renderer/ui-helpers.js');
const readme = read('README_AR.txt');
const netGuide = read('دليل-الشبكة-والمزامنة.txt');
const Ui = require('../src/renderer/ui-helpers');

/* شريحة من app.js بين علامتين (لإثبات مكان الكود مش وجوده بس) */
function sliceBetween(startMark, endMark) {
  const a = app.indexOf(startMark);
  assert.ok(a >= 0, 'علامة بداية ناقصة: ' + startMark);
  const b = app.indexOf(endMark, a);
  assert.ok(b > a, 'علامة نهاية ناقصة: ' + endMark);
  return app.slice(a, b);
}

test('ج1: نموذج تغيير كلمة مرور الحساب بثلاث خانات في form-grid واحدة', () => {
  assert.match(app, /function networkChangePasswordFormHtml\(\)\{/);
  const form = sliceBetween('function networkChangePasswordFormHtml()',
    'function networkPanelHtml(ctx)');
  assert.match(form, /id="network-change-account-password-form"/);
  assert.match(form, /<h3>تغيير كلمة مرور الحساب على الرئيسي<\/h3>/);
  assert.match(form, /<div class="form-grid">/);
  for (const name of ['currentPassword', 'newPassword', 'confirmPassword']) {
    assert.match(form, new RegExp("inp\\('" + name + "','','password'"),
      'خانة ناقصة: ' + name);
  }
  assert.match(form, /field\('كلمة مرور الحساب الحالية'/);
  assert.match(form, /field\('كلمة مرور الحساب الجديدة'/);
  assert.match(form, /field\('تأكيد كلمة مرور الحساب الجديدة'/);
  /* يعيد تشفير الصادر واللقطة — النص يقول كده صراحة */
  assert.match(form, /يتعاد تشفير صندوق الصادر واللقطة المحلية ومحقق الدخول الأوفلاين/);
  /* رسالة نجاح/خطأ تفضل ظاهرة بعد إعادة رسم اللوحة */
  assert.match(form, /NET_PW_MSG/);
  assert.match(form, /esc\(NET_PW_MSG\.text\)/);
  /* مش نموذج بيانات: الإغلاق ما يحفظوش تلقائيًا */
  assert.match(app, /NON_DATA_FORM_IDS[\s\S]*?'network-change-account-password-form'/);
});

test('ج1: النموذج للموظف فقط لا للمدير/جهاز واحد/متصفح', () => {
  const panel = sliceBetween('function networkPanelHtml(ctx)',
    'function networkSettingsCard()');
  const employeeAt = panel.indexOf("if(mode==='employee')");
  assert.ok(employeeAt > 0, 'فرع الموظف موجود');
  const callAt = panel.indexOf('networkChangePasswordFormHtml()');
  assert.ok(callAt > employeeAt,
    'نداء النموذج جوه فرع employee بعد بدايته');
  /* نداء واحد بس في اللوحة كلها (غير تعريف الدالة بره اللوحة) */
  assert.strictEqual(
    (panel.match(/networkChangePasswordFormHtml\(\)/g) || []).length, 1);
  for (const branch of ["mode==='browser'", "mode==='single'",
      "mode==='main'"]) {
    const at = panel.indexOf(branch);
    assert.ok(at >= 0 && at < employeeAt, branch + ' قبل فرع الموظف');
  }
});

test('ج1: الإرسال يستدعي networkChangeOfflinePassword بتحقق ومسح ونجاح/خطأ', () => {
  const handler = sliceBetween(
    "form.id==='network-change-password-form'",
    "form.id!=='network-pair-form'");
  assert.match(handler,
    /apiCall\('networkChangeOfflinePassword',\s*\{oldPassword:oldPassword,newPassword:newPassword\}\)/);
  /* تحقق عربي: الحالي مطلوب، الجديد 6+، التأكيد مطابق */
  assert.match(handler, /حقل «الباسورد الحالي» فاضي/);
  assert.match(handler, /newPassword\.length<6/);
  assert.match(handler, /حقل «الباسورد الجديد» لازم 6 حروف أو أرقام على الأقل/);
  assert.match(handler, /newPassword!==confirmPassword/);
  assert.match(handler, /حقل «تأكيد الباسورد الجديد» مش زي الباسورد الجديد/);
  /* مسح الخانات الثلاث قبل الإرسال */
  for (const el of ['curEl', 'newEl', 'confEl']) {
    assert.match(handler, new RegExp(el + "\\.value=''"), el);
  }
  const clearAt = handler.indexOf("curEl.value=''");
  const callAt = handler.indexOf("apiCall('networkChangeOfflinePassword'");
  assert.ok(clearAt >= 0 && clearAt < callAt, 'المسح قبل الإرسال');
  /* نجاح/خطأ + تحديث حالة الشبكة */
  assert.match(handler, /NET_PW_MSG=\{ok:false/);
  assert.match(handler, /NET_PW_MSG=\{ok:true/);
  assert.match(handler, /toast\(NET_PW_MSG\.text,'error'\)/);
  assert.match(handler, /toast\(NET_PW_MSG\.text,'success'\)/);
  assert.match(handler, /refreshNetworkPanels\(true\)/);
  assert.match(handler, /await refreshNetworkStatus\(\{panel:true\}\)/);
});

test('تصحيح النص: وعد «تغيير الباسورد هنا هيعيد تشفير» القديم غاب', () => {
  assert.ok(!app.includes('تغيير الباسورد هنا على الجهاز ده'),
    'الوعد القديم غير المطابق لسه موجود');
  const warn = sliceBetween('function passwordsOutboxWarningHtml()',
    'function userPasswordWarningHtml()');
  /* النص الصادق: نموذج المدير لا يلمس صادر الموظف، والتغيير
   * الذاتي على جهاز الموظف هو اللي يعيد التشفير، وتغيير
   * المدير من الرئيسي يحتاج مزامنة/احتفاظ بالقديم */
  assert.match(warn, /ما يعيدش تشفير صادر الموظف/);
  assert.match(warn, /نموذج «تغيير كلمة مرور الحساب على الرئيسي» في بطاقة «الشبكة والمزامنة»/);
  assert.match(warn, /هيعيد تشفير عناصر الصادر المعلقة تلقائيًا بالباسورد الجديد/);
  assert.match(warn, /تغيير المدير لباسورد الموظف من الجهاز الرئيسي/);
  assert.match(warn, /يحتفظ بالباسورد القديم للاسترداد/);
});

test('عدد المعلّق الحقيقي: تحذير باسورد الموظف وقائمة الأجهزة', () => {
  /* قراءة دفاعية للحقلين من NET.devices */
  assert.match(app, /function deviceOutboxInfo\(dv\)\{/);
  assert.match(app, /dv\.outboxPending/);
  assert.match(app, /dv\.outboxReportedAt/);
  const warn = sliceBetween('function userPasswordWarningHtml()',
    'function updatePasswordWarnings()');
  assert.match(warn, /deviceOutboxInfo\(dv\)/);
  assert.match(warn, /حسب آخر إبلاغ من أجهزة الموظفين/);
  assert.match(warn, /fmtCount\(totalPending\)/);
  assert.match(warn, /آخر تحديث: /);
  assert.match(warn, /آخر إبلاغ /);
  /* غياب الإبلاغ معلن بدل رقم مخترع */
  assert.match(warn, /لسه مفيش إبلاغ بعدد المعلّق/);
  assert.match(warn, /متشفرة بباسورده القديم وممكن/);
  /* قائمة أجهزة الموظفين في لوحة الرئيسي */
  const panel = sliceBetween('function networkPanelHtml(ctx)',
    'function networkSettingsCard()');
  assert.match(panel, /const outboxInfo=deviceOutboxInfo\(dv\)/);
  assert.match(panel, /صندوق الصادر: /);
  assert.match(panel, /عنصر معلّق<\/b> مستني الدمج/);
  assert.match(panel, /آخر إبلاغ: /);
  assert.match(panel, /بالصادر','amber'\)/);
});

test('ج2: getStatePage للقيود والتدقيق بالعقد الكامل', () => {
  assert.match(app, /function ensureStatePage\(table,params\)\{/);
  assert.match(app,
    /apiCall\('getStatePage',\{table:table,page:req\.page,pageSize:50,\s*query:req\.query\}\)/);
  /* استعلام القيود: بحث، والتدقيق: بحث+تواريخ+نوع+جهة */
  const req = sliceBetween('function statePageRequest(table,params)',
    'function statePageKey(table,req)');
  assert.match(req, /table==='journal'/);
  assert.match(req, /search:String\(params\.journalQ\|\|''\)\.trim\(\)/);
  assert.match(req, /search:String\(f\.q\|\|''\)\.trim\(\)/);
  assert.match(req, /from:f\.from\|\|'',to:f\.to\|\|''/);
  assert.match(req, /action:f\.action\|\|'',entityType:f\.entityType\|\|''/);
  /* التبويبان بينادوا الجلب بجدوليهم */
  const journalTab = sliceBetween("if(tab==='journal'){", "if(tab==='trial'){");
  assert.match(journalTab, /ensureStatePage\('journal',params\)/);
  const auditTab = sliceBetween("if(tab==='audit'){", "if(tab==='currencies'){");
  assert.match(auditTab, /ensureStatePage\('auditLog',params\)/);
});

test('ج2: كاش بمفتاح ومنع حلقات وسباق ودخول تبويب يعيد الجلب', () => {
  const ensure = sliceBetween('function ensureStatePage(table,params)',
    'function rerenderPreservingFocus()');
  /* نفس المفتاح = كاش بلا إعادة جلب (لا حلقة رسم/جلب) */
  assert.match(ensure, /if\(cache&&cache\.key===key\) return cache;/);
  /* رقم تسلسلي يرمي الردود القديمة */
  assert.match(ensure, /const seq=\+\+STATE_PAGE_SEQ\[table\];/);
  assert.match(ensure, /if\(STATE_PAGE_SEQ\[table\]!==seq\) return;/);
  /* إعادة رسم عند الوصول لو لسه على نفس التبويب، بلا طباعة/مودال */
  assert.match(ensure, /rerenderPreservingFocus\(\)/);
  assert.match(ensure, /PRINT_EXPAND\|\|networkModalOpenAny\(\)/);
  /* فشل = كاش failed بلا إعادة محاولة لنفس المفتاح */
  assert.match(ensure, /failed:true/);
  /* الطباعة محلية: لا جلب وقت PRINT_EXPAND */
  assert.match(ensure, /if\(PRINT_EXPAND\) return null;/);
  /* دخول التبويب يبطل الكاش، والخروج من المحاسب ينسّي التبويب */
  assert.match(app, /STATE_PAGE_COMBO!==statePageCombo/);
  assert.match(app, /if\(tab==='journal'\) STATE_PAGE_CACHE\.journal=null;/);
  assert.match(app, /if\(tab==='audit'\) STATE_PAGE_CACHE\.auditLog=null;/);
  assert.match(app, /if\(view\.name!=='accountant'\) STATE_PAGE_COMBO='';/);
  /* أكشن قراءة فقط في عقد apiCall */
  assert.match(app, /API_READ_ONLY_ACTIONS[\s\S]*?'getStatePage'/);
});

test('ج2: إجماليات وعدد من الرد ورجوع محلي ومؤشر تحميل وبحث فوري باقٍ', () => {
  const journalTab = sliceBetween("if(tab==='journal'){", "if(tab==='trial'){");
  assert.match(journalTab, /totalCount=Math\.max\(0,Math\.round\(num\(sp\.result\.total\)\)\)/);
  assert.match(journalTab, /totDebit=num\(sp\.result\.totals&&sp\.result\.totals\.debit\)/);
  assert.match(journalTab, /totCredit=num\(sp\.result\.totals&&sp\.result\.totals\.credit\)/);
  assert.match(journalTab, /pg=statePagePager\(sp\.result,params\.journalPage\)/);
  /* رجوع محلي كامل من S أثناء التحميل/الفشل/الطباعة */
  assert.match(journalTab, /accountantJournalUi\(\)\.slice\(\)/);
  assert.match(journalTab, /pg=pageOf\(filtered,params,'journalPage'\)/);
  assert.match(journalTab, /جاري التحميل…/);
  assert.match(journalTab, /تعذّر الجلب الصفحي — العرض الحالي من البيانات المحلية/);
  /* البحث الفوري شكله وسلوكه زي ما هو */
  assert.match(journalTab, /id="journal-search"/);
  assert.match(app, /js\.addEventListener\('input'/);
  assert.match(app, /view\.params\.journalQ=val; view\.params\.journalPage=1; render\(\);/);

  const auditTab = sliceBetween("if(tab==='audit'){", "if(tab==='currencies'){");
  assert.match(auditTab, /totalCount=Math\.max\(0,Math\.round\(num\(sp\.result\.total\)\)\)/);
  assert.match(auditTab, /auditPg=statePagePager\(sp\.result,params\.auditPage\)/);
  assert.match(auditTab, /L\(\)\.filterAuditLog\(auditLog\(\),f\)/);
  assert.match(auditTab, /auditPg=pageOf\(filtered,params,'auditPage'\)/);
  assert.match(auditTab, /جاري التحميل…/);
  assert.match(auditTab, /fmtCount\(totalCount\)\+' سجل مطابق للفلتر/);
  /* فلتر التدقيق الحالي شكله وسلوكه زي ما هو */
  assert.match(auditTab, /id="audit-filter"/);
  assert.match(app, /view\.params\.audit=\{from:fd\.get\('from'\)/);
  /* التصدير من datasets الحالية والطباعة الموسعة محلية */
  assert.match(app, /journal:\['journalEntries'\]/);
  assert.match(app, /audit:\['auditLog'\]/);
  assert.match(app, /PRINT_EXPAND=true; render\(\);/);
});

test('ج4: دوال نقية إضافية في ui-helpers باحتياطي مطابق وسلوك سليم', () => {
  for (const name of ['normAr', 'csvCell', 'allocationNatureLabel',
      'netOutboxStatusText']) {
    assert.strictEqual(typeof Ui[name], 'function', name);
    assert.ok(app.includes('ErpUi.' + name), 'app.js بياخد ' + name);
    assert.ok(helpers.includes('function ' + name), 'helpers فيه ' + name);
  }
  assert.doesNotThrow(() => new vm.Script(app));
  assert.doesNotThrow(() => new vm.Script(helpers));
  assert.strictEqual(Ui.normAr('إيجارُ المدرسةِ على'), 'ايجار المدرسه علي');
  assert.strictEqual(Ui.normAr(null), '');
  assert.strictEqual(Ui.csvCell('=2+2'), '"\'=2+2"');
  assert.strictEqual(Ui.csvCell('-50'), '"-50"');
  assert.strictEqual(Ui.csvCell('قال "تمام"'), '"قال ""تمام"""');
  assert.strictEqual(Ui.allocationNatureLabel('receipt', 'tax'),
    'استرداد / تسوية ضرائب مستحقة');
  assert.strictEqual(Ui.allocationNatureLabel('payment', 'direct'),
    'مصروف مباشر خلص');
  assert.strictEqual(Ui.allocationNatureLabel('payment', 'account'),
    'دفعة تحت الحساب / سداد مستحق');
  assert.strictEqual(Ui.netOutboxStatusText('conflict'),
    'متعارض — مستني مراجعة المدير');
  assert.strictEqual(Ui.netOutboxStatusText(''), 'مستني الدمج');
});

test('ن6: توثيق CSP في README ودليل الشبكة محدّث', () => {
  assert.match(readme, /الأمان وسياسة المحتوى \(CSP\)/);
  assert.match(readme, /unsafe-inline للسكريبت والتنسيق/);
  assert.match(readme, /default-src 'none'/);
  assert.match(readme, /https:\/\/api\.github\.com/);
  assert.match(readme, /فحص التحديث/);
  assert.match(readme, /بياناتك محلية بالكامل/);
  assert.match(readme, /script-src 'self'/);
  assert.match(readme, /نسخة الويندوز \(Setup المسطبة\) أشد/);
  assert.match(readme, /الشغل اليومي والبيانات الحقيقية على نسخة الويندوز/);
  assert.match(netGuide, /تغيير كلمة مرور\s*\n?\s*الحساب على الرئيسي/);
  assert.match(netGuide, /(يتعاد|يعيد) تشفير صندوق الصادر/);
  assert.match(netGuide, /آخر عدد عناصر صادر مُبلَّغ/);
  assert.match(netGuide, /آخر وقت بلّغ/);
});

test('بطاقة التواصل والإهداء والمحاسبة في وضع المحاسب بس محفوظة', () => {
  assert.ok(app.includes('محاسب حامد الشناوي'));
  assert.ok(app.includes('01113210087'));
  assert.ok(app.includes('صدقة جارية ورحمة على روح والدي'));
  assert.ok(app.includes('أحمد المنزلاوي'));
  assert.match(app, /دي شاشة المحاسب/);
});
