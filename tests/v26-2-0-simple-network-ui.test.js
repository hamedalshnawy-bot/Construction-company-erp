'use strict';
const test=require('node:test'); const assert=require('node:assert');
const fs=require('node:fs'); const path=require('node:path');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const Logic=require(path.join(root,'src/shared/logic.js'));

test('26.2.0 منطق: مبسط افتراضي وشبكة مخفية افتراضيًا',()=>{
  assert.strictEqual(Logic.APP_VERSION,'26.2.4');
  assert.strictEqual(Logic.normalizeUiMode(undefined),'simple');
  assert.strictEqual(Logic.normalizeUiMode('full'),'full');
  assert.strictEqual(Logic.normalizeUiMode('x'),'simple');
  assert.strictEqual(Logic.normalizeNetworkUiEnabled(undefined),false);
  assert.strictEqual(Logic.normalizeNetworkUiEnabled(true),true);
  assert.strictEqual(Logic.normalizeNetworkUiEnabled('1'),true);
  const st=Logic.filterStateForUser({settings:{uiMode:'full',networkUiEnabled:true}},
    {id:'u',role:'user',active:true,permissions:{}});
  assert.strictEqual(st.settings.uiMode,'full');
  assert.strictEqual(st.settings.networkUiEnabled,true);
});

test('26.2.0 واجهة: قائمة أساسية ومزيد وصلاحيات وموبايل',()=>{
  const app=read('src/renderer/app.js'), css=read('src/renderer/styles.css');
  for(const label of ['الرئيسية','المشاريع','قبض','صرف','الناس','التقارير','المزيد'])
    assert.ok(app.includes(label),label);
  assert.ok(app.includes("uiMode()==='simple'"));
  assert.ok(app.includes('data-act="nav-more"'));
  assert.ok(app.includes('aria-expanded'));
  assert.ok(app.includes('canView(item.view,item.params||{})'));
  assert.ok(app.includes("view:'accountant'"),'وضع المحاسب باقٍ في القائمة الكاملة/المزيد');
  assert.ok(css.includes('.nav-more-items.open'));
  assert.ok(css.includes('@media (max-width:900px)'));
  assert.ok(css.includes('bottom:92px'),'المزيد فوق شريط الموبايل');
  assert.ok(app.includes('محاسب حامد الشناوي')&&app.includes('01113210087'));
  assert.ok(app.includes('أحمد المنزلاوي'));
});

test('26.2.0 شبكة اختيارية: مخفية بلا إعداد وظاهرة مع قائم/تحذير',()=>{
  const app=read('src/renderer/app.js');
  assert.ok(app.includes('function networkExistingSetup()'));
  assert.ok(app.includes("net.mode==='main'||net.mode==='employee'"));
  assert.ok(app.includes('net.outboxPending')&&app.includes('net.outboxConflicts'));
  assert.ok(app.includes('function networkUiVisible()'));
  assert.ok(app.includes('if(!networkUiVisible()) return \'\';'),'الشارة مخفية');
  assert.ok(app.includes('الشبكة والمزامنة (اختياري)'));
  assert.ok(app.includes('إظهار إعدادات الشبكة والمزامنة'));
  assert.ok(app.includes('ما بيمسحش بيانات ولا بيفك اقتران'));
  assert.ok(app.includes('networkUiVisible()'),'زر الدخول مشروط');
});

test('26.2.0 حفظ الاختيار في ويندوز ومتصفح بلا كسر صلاحيات',()=>{
  for(const p of ['src/main/db.js','src/browser/browser-api.js']){
    const s=read(p);
    assert.ok(s.includes('uiMode')&&s.includes('networkUiEnabled'),p);
    assert.ok(s.includes("'uiMode', 'uiModeNoticeSeen', 'networkUiEnabled'"),p+' personal');
  }
  const pkg=JSON.parse(read('package.json'));
  assert.strictEqual(pkg.version,'26.2.4');
  assert.ok(read('CHANGELOG-v26.2.0.md').includes('plist'));
  assert.ok(!read('CHANGELOG-v26.2.0.md').includes('audit fix --force` ونفذ'));
});
