'use strict';
/* 26.2.1: اختصار تجهيز جهاز الموظف من أول تشغيل، وتنبيه
 * مرة واحدة للمستخدم القديم عن الوضع المبسط. */
const test=require('node:test'); const assert=require('node:assert/strict');
const fs=require('node:fs'); const os=require('node:os');
const path=require('node:path'); const vm=require('node:vm');
const nodeCrypto=require('node:crypto');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const Logic=require(path.join(root,'src/shared/logic.js'));
const TABLES=['accounts','parties','projects','transactions','checks',
  'billings','budgets','advances','guarantees','recurring','labor',
  'cashCounts','boqItems','changeOrders','retentionReleases',
  'attachments','auditLog','openingEntries','chartAccounts',
  'manualEntries','materials','stockMoves','purchaseRequests',
  'quotations','purchaseOrders','goodsReceipts'];

test('26.2.1 منطق التنبيه: قديم بلا اختيار فقط، مرة واحدة',()=>{
  assert.strictEqual(Logic.APP_VERSION,'26.2.4');
  assert.strictEqual(Logic.shouldShowUiModeNotice({uiMode:'simple'}),true);
  assert.strictEqual(Logic.shouldShowUiModeNotice(
    {uiMode:'simple',uiModeChosen:true}),false,'اختار بنفسه');
  assert.strictEqual(Logic.shouldShowUiModeNotice(
    {uiMode:'simple',uiModeNoticeSeen:true}),false,'شافه واتقفل');
  assert.strictEqual(Logic.shouldShowUiModeNotice({uiMode:'full'}),false);
  const st=Logic.filterStateForUser(
    {settings:{uiMode:'simple',uiModeChosen:false,uiModeNoticeSeen:false}},
    {id:'u',role:'user',active:true,permissions:{}});
  assert.strictEqual(st.settings.uiModeChosen,false);
  assert.strictEqual(st.settings.uiModeNoticeSeen,false);
});

test('26.2.1 واجهة: رابط موظف أول تشغيل وتنبيه بأزراره',()=>{
  const app=read('src/renderer/app.js'), css=read('src/renderer/styles.css');
  assert.ok(app.includes('الجهاز ده هيتوصل بجهاز المدير'));
  assert.ok(app.includes('id="setup-employee-device"'));
  assert.ok(app.includes("(returnToBackupSetup||isBrowserUi())"),'لا يكسر رجوع إعداد النسخ');
  assert.ok(app.includes("S.settings.networkUiEnabled=true"));
  assert.ok(app.includes("saveSettings',{settings:{networkUiEnabled:true}}"));
  assert.ok(app.includes("NET_PAIR_CONTEXT='modal'"),'يفتح الاقتران مباشرة');
  assert.ok(app.includes('openNetworkModal();'));
  assert.ok(app.includes('القائمة بقت في الوضع المبسط'));
  assert.ok(app.includes('الوضع الكامل» موجود في الإعدادات'));
  for(const act of ['ui-mode-notice-full','ui-mode-notice-settings',
      'ui-mode-notice-dismiss'])
    assert.ok(app.includes('data-act="'+act+'"'),act);
  assert.ok(app.includes('persistBannerHtml()+uiModeNoticeHtml()+contentHtml'));
  assert.ok(css.includes('.auth-employee-link')&&css.includes('.ui-mode-notice'));
  assert.ok(app.includes('محاسب حامد الشناوي')&&app.includes('01113210087'));
  assert.ok(app.includes('أحمد المنزلاوي'));
});

test('26.2.1 ويندوز: جديد لا يرى التنبيه، قديم يراه، الإغلاق/الاختيار يحفظ',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'erp-2621-'));
  delete require.cache[require.resolve('../src/main/db')];
  const db=require('../src/main/db'); db.init(dir);
  const token=db.getSessionToken();
  const call=(a,d)=>db.handle(a,Object.assign({},d||{},{sessionToken:token}));
  const ok=(a,d)=>{ const r=call(a,d); assert.equal(r.ok,true,a+': '+r.error); return r; };
  try{
    let st=ok('getState').state.settings;
    assert.strictEqual(st.uiModeNoticeSeen,true,'تثبيت جديد');
    assert.strictEqual(Logic.shouldShowUiModeNotice(st),false);
    /* إظهار الشبكة من أول تشغيل قبل باسورد/مستخدمين */
    st=ok('saveSettings',{settings:{networkUiEnabled:true}}).state.settings;
    assert.strictEqual(st.networkUiEnabled,true);
    /* استرجاع نسخة قديمة بلا اختيار وضع: التنبيه يظهر مرة */
    const exported=JSON.parse(ok('exportBackup').json);
    delete exported.state.settings.uiMode;
    delete exported.state.settings.uiModeChosen;
    delete exported.state.settings.uiModeNoticeSeen;
    st=ok('importBackup',{json:JSON.stringify(exported)}).state.settings;
    assert.strictEqual(st.uiModeChosen,false);
    assert.strictEqual(Logic.shouldShowUiModeNotice(st),true,'مستخدم قديم');
    st=ok('saveSettings',{settings:{uiModeNoticeSeen:true}}).state.settings;
    assert.strictEqual(Logic.shouldShowUiModeNotice(st),false,'اتقفل فلا يتكرر');
    /* اختيار صريح للوضع يعلّم العلامة أيضًا */
    st=ok('saveSettings',{settings:{uiMode:'simple'}}).state.settings;
    assert.strictEqual(st.uiModeChosen,true);
    assert.strictEqual(st.uiModeNoticeSeen,true);
  }finally{ fs.rmSync(dir,{recursive:true,force:true}); }
});

function browserEnv(seed){
  const data=new Map();
  if(seed) data.set('construction-erp-v1',JSON.stringify(seed));
  const localStorage={getItem:k=>data.has(k)?data.get(k):null,
    setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
  const sandbox={console,setTimeout,clearTimeout,TextEncoder,TextDecoder,
    Blob,URL,localStorage,crypto:nodeCrypto.webcrypto,
    document:{createElement:()=>({click(){},remove(){},style:{}}),
      body:{appendChild(){}}}};
  sandbox.window=sandbox; sandbox.self=sandbox; vm.createContext(sandbox);
  vm.runInContext(read('src/shared/logic.js'),sandbox);
  vm.runInContext(read('src/shared/data-transfer.js'),sandbox);
  vm.runInContext(read('src/browser/browser-api.js'),sandbox);
  return {api:(a,d)=>sandbox.window.api.call(a,d),
    stored:()=>JSON.parse(data.get('construction-erp-v1'))};
}
function seedStore(settings){
  const store={settings:Object.assign({companyName:'شركة اختبار',
    taxRates:{vat:14,schedule:8,withholding:1},idleLockMinutes:0,
    dataSchemaVersion:26,paidBaselineRepairV2604:true},settings||{}),
    journal:[]};
  TABLES.forEach(t=>{store[t]=[];});
  return store;
}

test('26.2.1 متصفح: جديد/قديم/اختيار صريح بنفس العقد',async()=>{
  let env=browserEnv(null);
  let r=await env.api('getState',{});
  assert.strictEqual(r.state.settings.uiModeNoticeSeen,true,'تثبيت جديد');
  assert.strictEqual(Logic.shouldShowUiModeNotice(r.state.settings),false);
  r=await env.api('saveSettings',{settings:{networkUiEnabled:true}});
  assert.strictEqual(r.ok,true,r.error);
  assert.strictEqual(r.state.settings.networkUiEnabled,true);

  env=browserEnv(seedStore());
  r=await env.api('getState',{});
  assert.strictEqual(r.state.settings.uiModeChosen,false);
  assert.strictEqual(Logic.shouldShowUiModeNotice(r.state.settings),true,'قديم');
  r=await env.api('saveSettings',{settings:{uiModeNoticeSeen:true}});
  assert.strictEqual(Logic.shouldShowUiModeNotice(r.state.settings),false);
  assert.strictEqual(env.stored().settings.uiModeNoticeSeen,true,'محفوظة');
  r=await env.api('saveSettings',{settings:{uiMode:'full'}});
  assert.strictEqual(r.state.settings.uiModeChosen,true);
  assert.strictEqual(r.state.settings.uiModeNoticeSeen,true);
});

test('26.2.1 توثيق وإصدار وaudit بلا force',()=>{
  const pkg=JSON.parse(read('package.json'));
  assert.strictEqual(pkg.version,'26.2.4');
  const lock=JSON.parse(read('package-lock.json'));
  assert.strictEqual(lock.version,'26.2.4');
  assert.strictEqual(lock.packages[''].version,'26.2.4');
  assert.ok(read('CHANGELOG-v26.2.1.md').includes('الجهاز ده هيتوصل بجهاز المدير'));
  assert.ok(read('CHANGELOG-v26.2.1.md').includes('plist'));
  assert.ok(read('README_AR.txt').includes('جديد 26.2.1'));
  assert.ok(read('دليل-الشبكة-والمزامنة.txt')
    .includes('الجهاز ده\n   هيتوصل بجهاز المدير'));
  for(const p of ['src/main/db.js','src/browser/browser-api.js']){
    const s=read(p);
    assert.ok(s.includes("'uiMode', 'uiModeNoticeSeen', 'networkUiEnabled'"),p);
    assert.ok(s.includes('uiModeChosen'),p);
  }
});
