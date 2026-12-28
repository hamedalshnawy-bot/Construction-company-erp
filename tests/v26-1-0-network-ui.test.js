const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
const browserApi = fs.readFileSync(path.join(root, 'src/browser/browser-api.js'), 'utf8');

test('26.1.0 ملفات الواجهة سليمة نحويًا', () => {
  assert.doesNotThrow(() => new vm.Script(app));
  assert.doesNotThrow(() => new vm.Script(browserApi));
});

test('26.1.0 بطاقة الشبكة والمزامنة دايمًا في الإعدادات حتى للموظف', () => {
  assert.match(app, /function networkSettingsCard\(\)\{[\s\S]*?<h2>الشبكة والمزامنة<\/h2>/);
  /* البطاقة أول حاجة في الإعدادات ومش مربوطة بصلاحية تعديل */
  assert.match(app, /VIEWS\.settings=function\(\)\{[\s\S]*?let h=displayModeCard\(\)\+networkSettingsCard\(\);/);
  assert.match(app, /AFTER\.settings=function\(\)\{\s*refreshNetworkStatus\(\{panel:true\}\);/);
});

test('26.1.0 كل أكشنز عقد الشبكة مستخدمة في الواجهة', () => {
  for (const action of ['networkStatus', 'networkSetMode', 'networkPairingCode',
    'networkRevokeDevice', 'networkPair', 'networkDiscover', 'networkSyncNow',
    'networkOutboxList', 'networkConflictResolve', 'networkDisconnect']) {
    assert.match(app, new RegExp("apiCall\\('" + action + "'|netCall\\('" + action + "'"),
      'أكشن ناقص في الواجهة: ' + action);
  }
  assert.match(app, /netCall\('networkSetMode',\{mode:'main'\}/);
  assert.match(app, /netCall\('networkSetMode',\{mode:'single'\}/);
  assert.match(app, /decision:accept\?'accept':'reject'/);
  assert.match(app, /\{deviceId:el\.getAttribute\('data-id'\)/);
});

test('26.1.0 وضع الجهاز الواحد: شرح وزرا الرئيسي والموظف', () => {
  assert.match(app, /أنا الجهاز الرئيسي \(المدير\)/);
  assert.match(app, /أنا كمبيوتر موظف/);
  assert.match(app, /data-net-act="set-main"/);
  assert.match(app, /data-net-act="show-pair"/);
});

test('26.1.0 وضع الرئيسي: عناوين ورمز كبير وأجهزة وتعارضات وإيقاف بتأكيد', () => {
  assert.match(app, /network-addresses/);
  assert.match(app, /class="network-pair-code num" dir="ltr"/);
  assert.match(app, /الرمز صالح لحد/);
  assert.match(app, /data-net-act="pairing-code"/);
  assert.match(app, /أجهزة الموظفين المقترنة/);
  assert.match(app, /data-net-act="revoke-device"/);
  assert.match(app, /تعارضات محتاجة مراجعتك/);
  assert.match(app, /سبب التعارض/);
  assert.match(app, /ملخص الإدخال/);
  assert.match(app, /data-net-act="conflict-accept"[\s\S]*?قبول ودمج/);
  assert.match(app, /data-net-act="conflict-reject"[\s\S]*?>رفض</);
  assert.match(app, /إيقاف وضع الرئيسي \(رجوع لجهاز واحد\)/);
  assert.match(app, /netConfirm\('إيقاف وضع الرئيسي'/);
  assert.match(app, /netConfirm\('إلغاء اقتران جهاز'/);
});

test('26.1.0 وضع الموظف: تنبيه الغياب والصادر والمزامنة وفك الاقتران', () => {
  assert.match(app, /الرئيسي مش متاح — تقدر تدخّل بيانات جديدة بس، والتعديل والحذف والاعتماد/);
  assert.match(app, /والإدخال هيتدمج تلقائيًا بأرقام نهائية/);
  assert.match(app, /في صندوق الصادر مستني الدمج/);
  assert.match(app, /متعارض مستني مراجعة المدير/);
  assert.match(app, /data-net-act="sync-now"[\s\S]*?مزامنة دلوقتي/);
  assert.match(app, /عناصر صندوق الصادر/);
  assert.match(app, /صندوق الصادر فاضي/);
  assert.match(app, /فك الاقتران \(رجوع لجهاز واحد\)/);
  assert.match(app, /netConfirm\('فك الاقتران'/);
});

test('26.1.0 نموذج اقتران الموظف: اكتشاف وخانات form-grid ومنفذ افتراضي', () => {
  assert.match(app, /id="network-pair-form"/);
  assert.match(app, /اكتشاف الجهاز الرئيسي/);
  assert.match(app, /<div class="form-grid">[\s\S]*?field\('عنوان الجهاز الرئيسي'/);
  for (const name of ['host', 'port', 'code', 'username', 'password', 'deviceName']) {
    assert.match(app, new RegExp("inp\\('" + name + "'"), 'خانة ناقصة: ' + name);
  }
  assert.match(app, /port:'48123'/);
  assert.match(app, /field\('رمز الاقتران'/);
  assert.match(app, /field\('اسم الدخول'/);
  assert.match(app, /field\('اسم الجهاز ده'/);
  /* نموذج الاقتران مش نموذج بيانات: الإغلاق ما يحفظوش تلقائيًا */
  assert.match(app, /NON_DATA_FORM_IDS[\s\S]*?'network-pair-form'/);
});

test('26.1.0 زر إعداد الشبكة في شاشتي الدخول وأول تشغيل', () => {
  /* الزر في authShell المشتركة بين renderLogin وrenderSetup */
  assert.match(app, /function authShell\(inner\)\{[\s\S]*?id="auth-network"[\s\S]*?إعداد الشبكة والمزامنة/);
  assert.match(app, /netBtn\.addEventListener\('click',\(\)=>openNetworkModal\(\)\)/);
  assert.match(app, /function openNetworkModal\(opts\)/);
  assert.match(app, /data-network-context="modal"/);
});

test('26.1.0 شارة الشريط العلوي واستطلاع 15 ثانية ومزامنة الصادر', () => {
  assert.match(app, /id="network-badge-slot"/);
  assert.match(app, /متصل بالجهاز الرئيسي/);
  assert.match(app, /الرئيسي غير متاح — إدخال جديد فقط/);
  assert.match(app, /بالصادر/);
  assert.match(app, /رئيسي: الخادم شغال/);
  /* مفيش شارة في وضع الجهاز الواحد/المتصفح */
  assert.match(app, /return ''; \/\* جهاز واحد \/ متصفح/);
  assert.match(app, /setInterval\(\(\)=>\{ refreshNetworkStatus\(\{poll:true\}\); \},15000\)/);
  /* الصادر صفر بعد عناصر: توست + getState + إعادة رسم من غير مودال/نموذج */
  assert.match(app, /prevPending>0&&nowPending===0/);
  assert.match(app, /اتزامن صندوق الصادر مع الجهاز الرئيسي/);
  assert.match(app, /await apiCall\('getState',\{\}\);[\s\S]*?!networkModalOpenAny\(\)&&!hasUnsavedInputs\(\)\) render\(\)/);
  /* الاستطلاع ما يزعجش نموذج اقتران مفتوح */
  assert.match(app, /function networkPanelSafeToRefresh\(\)\{[\s\S]*?if\(NET_PAIR_CONTEXT\) return false;/);
});

test('26.1.0 save: رسالة صندوق الصادر بدل النجاح العادي عند queued', () => {
  assert.match(app, /if\(r&&r\.queued\)\{[\s\S]*?اتحفظ في صندوق الصادر — هيتدمج تلقائيًا لما الجهاز الرئيسي يرجع وياخد رقمه النهائي/);
  assert.match(app, /else if\(successMsg\) toast\(successMsg,'success'\);/);
});

test('26.1.0 وضع المتصفح في الواجهة: شرح إن الشبكة في الويندوز فقط', () => {
  assert.match(app, /mode==='browser'[\s\S]*?الشبكة والمزامنة في نسخة الويندوز فقط/);
});

test('26.1.0 CSS الشارة والبطاقة والرمز الكبير ومن غير تمرير أفقي ضيق', () => {
  assert.match(css, /\.network-badge\{/);
  assert.match(css, /\.network-badge\.ok/);
  assert.match(css, /\.network-badge\.warn/);
  assert.match(css, /\.network-pair-code\{font-size:clamp\(34px,9vw,54px\)/);
  assert.match(css, /\.network-card \.btn,\.network-modal \.btn\{min-height:52px/);
  assert.match(css, /\.network-pair-form \.form-grid\{grid-template-columns:repeat\(auto-fit,minmax\(min\(240px,100%\),1fr\)\)\}/);
  assert.match(css, /@media \(max-width:560px\)\{[\s\S]*?\.network-badge\{width:100%/);
  assert.match(css, /\.network-row-main\{flex:1 1 240px;min-width:0;overflow-wrap:anywhere\}/);
});

test('26.1.0 بطاقة التواصل والإهداء زي ما هي', () => {
  assert.match(app, /محاسب حامد الشناوي/);
  assert.match(app, /صدقة جارية ورحمة على روح والدي/);
  assert.match(app, /أحمد المنزلاوي/);
});

test('26.1.0 browser-api: networkStatus يرجع browser وباقي network* خطأ عربي', async () => {
  const store = { settings: { companyName: 'شركتي', dataSchemaVersion: 26,
    paidBaselineRepairV2604: true }, journal: [] };
  const data = new Map([['construction-erp-v1', JSON.stringify(store)]]);
  const sandbox = {
    console,
    setTimeout, clearTimeout, TextEncoder, TextDecoder, Blob, URL,
    crypto: require('node:crypto').webcrypto,
    localStorage: {
      getItem: k => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: k => data.delete(k),
    },
    document: {
      createElement: () => ({ click() {}, remove() {}, style: {} }),
      body: { appendChild() {} },
    },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'src/shared/logic.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'src/shared/data-transfer.js'), 'utf8'), sandbox);
  vm.runInContext(browserApi, sandbox);
  const call = sandbox.window.api.call;
  assert.equal(typeof call, 'function');

  const status = await call('networkStatus', {});
  assert.equal(status.ok, true);
  assert.equal(status.network.mode, 'browser');
  assert.equal(status.network.port, 48123);
  assert.equal(status.network.devices.length, 0);
  assert.equal(status.network.conflicts.length, 0);
  assert.equal(status.network.outboxPending, 0);

  for (const action of ['networkSetMode', 'networkPairingCode', 'networkRevokeDevice',
    'networkPair', 'networkDiscover', 'networkSyncNow', 'networkOutboxList',
    'networkConflictResolve', 'networkDisconnect']) {
    const r = await call(action, {});
    assert.equal(r.ok, false, action);
    assert.match(r.error, /الشبكة والمزامنة متاحة في نسخة الويندوز فقط/, action);
  }
});
