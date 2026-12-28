'use strict';
/* 26.2.3: مراجعة 26.2.2 — نسخة المتصفح كانت تكتب العملية ثم
 * سجل منع التكرار في كتابة ثانية، فلو امتلأ التخزين بينهما
 * قالت «العملية اتلغت» وهي مسجلة وظهرت بعد إعادة الفتح.
 * الإصلاح: كتابة واحدة للعملية والسجل معًا، وتراجع صادق عند
 * فشلها. وزر جهاز الموظف مخفي في المتصفح (الشبكة ويندوز فقط). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Logic = require('../src/shared/logic');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const STORAGE_KEY = 'construction-erp-v1';

/* متصفح وهمي بتخزين قابل للتحكم: عدّ الكتابات وإفشالها
 * لمحاكاة امتلاء localStorage في منتصف الحفظ. */
function freshBrowser(sharedData, control) {
  const data = sharedData || {};
  const ctl = control || { writes: 0, failFromWrite: Infinity };
  const sandbox = {
    console, setTimeout, clearTimeout, TextEncoder, TextDecoder,
    btoa, atob,
    Blob: class Blob { constructor(parts) { this.parts = parts; } },
    URL: Object.assign(function (u) { return new URL(u); }, {
      createObjectURL: () => 'blob:test', revokeObjectURL: () => {}
    }),
    crypto: require('crypto').webcrypto,
    localStorage: {
      getItem: k => (k in data ? data[k] : null),
      setItem: (k, v) => {
        if (k === STORAGE_KEY) {
          ctl.writes += 1;
          if (ctl.writes >= ctl.failFromWrite) {
            const e = new Error('QuotaExceededError');
            e.name = 'QuotaExceededError';
            throw e;
          }
        }
        data[k] = String(v);
      },
      removeItem: k => { delete data[k]; }
    },
    document: {
      createElement: () => ({ click() {}, remove() {}, style: {} }),
      body: { appendChild() {} }
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  for (const file of ['src/shared/logic.js', 'src/shared/data-transfer.js',
    'src/browser/browser-api.js'])
    vm.runInContext(read(file), sandbox, { filename: file });
  const call = (action, d) => sandbox.window.api.call(action, d || {});
  const ok = async (action, d) => {
    const r = await call(action, d);
    assert.equal(r.ok, true, action + ': ' + r.error);
    return r;
  };
  return { call, ok, data, ctl };
}

function voucherPayload(state, submissionId, description, amount) {
  const supplier = state.parties.find(p => p.kind === 'supplier');
  const project = state.projects[0];
  const account = state.accounts.find(a => a.currency === 'EGP') ||
    state.accounts[0];
  return {
    clientSubmissionId: submissionId,
    tx: {
      id: 'tx-' + submissionId, kind: 'payment', date: '2026-12-22',
      description, responsible: 'حامد', confirmOverdraft: true,
      lines: [{ accountId: account.id, method: 'كاش', amount }],
      allocations: [{ partyId: supplier.id, projectId: project.id,
        amount, category: 'شاي وقهوة', nature: 'direct' }]
    }
  };
}

test('26.2.3 متصفح: العملية وسجل منع التكرار في كتابة تخزين واحدة', async () => {
  const h = freshBrowser();
  const initial = (await h.ok('getState')).state;

  h.ctl.writes = 0;
  const party = await h.ok('saveParty', {
    clientSubmissionId: 'one-write-party-2623',
    item: { id: 'party-2623', name: 'مورد الكتابة الواحدة',
      kind: 'supplier', openingBalance: 0 }
  });
  assert.equal(h.ctl.writes, 1,
    'حفظ المورد كتابة تخزين واحدة لا كتابتين');
  let raw = JSON.parse(h.data[STORAGE_KEY]);
  assert.ok(raw.parties.some(p => p.id === 'party-2623'));
  assert.equal(Object.keys(raw.completedSubmissions).length, 1,
    'سجل منع التكرار على القرص مع العملية نفسها');
  assert.ok(party.state.parties.some(p => p.id === 'party-2623'));

  h.ctl.writes = 0;
  const payload = voucherPayload(initial, 'one-write-voucher-2623',
    'سند الكتابة الواحدة', 432);
  const saved = await h.ok('saveVoucher', payload);
  assert.equal(h.ctl.writes, 1,
    'حفظ السند كتابة تخزين واحدة لا كتابتين');
  raw = JSON.parse(h.data[STORAGE_KEY]);
  assert.ok(raw.transactions.some(t => t.id === payload.tx.id));
  assert.equal(Object.keys(raw.completedSubmissions).length, 2);
  assert.ok(saved.state.transactions.some(t => t.id === payload.tx.id));
});

test('26.2.3 متصفح: إفشال الكتابة الثانية كما في المراجعة لا يلغي عملية مسجلة', async () => {
  const h = freshBrowser();
  await h.ok('getState');
  /* تجربة المراجع حرفيًا: الكتابة الثانية أثناء الحفظ تفشل.
   * بعد الإصلاح لا توجد كتابة ثانية، فالحفظ ينجح كاملًا. */
  h.ctl.writes = 0;
  h.ctl.failFromWrite = 2;
  const payload = {
    clientSubmissionId: 'second-write-party-2623',
    item: { id: 'party-second-2623', name: 'مورد الكتابة الثانية',
      kind: 'supplier', openingBalance: 0 }
  };
  const r = await h.ok('saveParty', payload);
  assert.equal(h.ctl.writes, 1, 'لا كتابة ثانية أصلًا لتفشل');
  assert.ok(r.state.parties.some(p => p.id === 'party-second-2623'));

  const reopened = freshBrowser(h.data);
  const replay = await reopened.ok('saveParty', payload);
  assert.equal(replay.duplicateSubmission, true,
    'إعادة الإرسال بعد إعادة الفتح لا تكرر المورد');
  assert.equal(replay.state.parties.filter(
    p => p.id === 'party-second-2623').length, 1);
});

test('26.2.3 متصفح: امتلاء التخزين أثناء حفظ مورد — إلغاء صادق بلا ظهور بعد الفتح', async () => {
  const h = freshBrowser();
  await h.ok('getState');
  const diskBefore = h.data[STORAGE_KEY];
  const payload = {
    clientSubmissionId: 'full-party-2623',
    item: { id: 'party-full-2623', name: 'مورد امتلاء التخزين',
      kind: 'supplier', openingBalance: 0 }
  };
  h.ctl.writes = 0;
  h.ctl.failFromWrite = 1; /* كل كتابة تفشل: التخزين ممتلئ */
  const r = await h.call('saveParty', payload);
  assert.equal(r.ok, false);
  assert.match(r.error, /اتلغت فعلًا وما اتسجلتش/,
    'رسالة الإلغاء صادقة هذه المرة');
  assert.ok(!r.state.parties.some(p => p.id === 'party-full-2623'),
    'المورد غير ظاهر في الشاشة');
  assert.equal(h.data[STORAGE_KEY], diskBefore,
    'القرص لم يتغير: لا مورد مختفي سيظهر بعد إعادة الفتح');

  /* إعادة الفتح والمساحة ما زالت ممتلئة في نفس البيانات */
  const reopened = freshBrowser(h.data);
  const state = (await reopened.ok('getState')).state;
  assert.ok(!state.parties.some(p => p.id === 'party-full-2623'),
    'المورد لا يظهر بعد إعادة الفتح');

  /* فضّينا مساحة وأعدنا نفس الإرسال بنفس المعرف: مرة واحدة */
  const saved = await reopened.ok('saveParty', payload);
  assert.ok(saved.state.parties.some(p => p.id === 'party-full-2623'));
  const replay = await reopened.ok('saveParty', payload);
  assert.equal(replay.duplicateSubmission, true);
  assert.equal(replay.state.parties.filter(
    p => p.id === 'party-full-2623').length, 1,
    'لا تكرار عند إعادة الإرسال');
});

test('26.2.3 متصفح: امتلاء التخزين أثناء سند مالي — لا سند شبح ولا تكرار', async () => {
  const h = freshBrowser();
  const initial = (await h.ok('getState')).state;
  const diskBefore = h.data[STORAGE_KEY];
  const payload = voucherPayload(initial, 'full-voucher-2623',
    'سند امتلاء التخزين', 654);
  const txCount = initial.transactions.length;
  const journalCount = initial.journal.length;

  h.ctl.writes = 0;
  h.ctl.failFromWrite = 1;
  const r = await h.call('saveVoucher', payload);
  assert.equal(r.ok, false);
  assert.match(r.error, /اتلغت فعلًا وما اتسجلتش/);
  assert.ok(!r.state.transactions.some(t => t.id === payload.tx.id),
    'السند غير ظاهر في الشاشة');
  assert.equal(h.data[STORAGE_KEY], diskBefore,
    'القرص لم يتغير أثناء السند الملغي');

  const reopened = freshBrowser(h.data);
  let state = (await reopened.ok('getState')).state;
  assert.ok(!state.transactions.some(t => t.id === payload.tx.id),
    'السند لا يظهر بعد إعادة الفتح');
  assert.equal(state.transactions.length, txCount);
  assert.equal(state.journal.length, journalCount);

  const saved = await reopened.ok('saveVoucher', payload);
  const tx = saved.state.transactions.find(t => t.id === payload.tx.id);
  assert.ok(tx && tx.voucherNo, 'نفس الإرسال ينجح مرة بعد تفريغ مساحة');
  const counts = {
    tx: saved.state.transactions.length,
    journal: saved.state.journal.length,
    audit: saved.state.auditLog.length
  };
  const replay = await reopened.ok('saveVoucher', payload);
  assert.equal(replay.duplicateSubmission, true);
  assert.equal(replay.voucherNo, tx.voucherNo);
  assert.equal(replay.state.transactions.length, counts.tx);
  assert.equal(replay.state.journal.length, counts.journal);
  assert.equal(replay.state.auditLog.length, counts.audit,
    'لا سند ولا قيد ولا تدقيق ثانٍ');
});

test('26.2.3 واجهة: زر جهاز الموظف مخفي في المتصفح وباقٍ لويندوز', () => {
  const app = read('src/renderer/app.js');
  assert.ok(app.includes('الجهاز ده هيتوصل بجهاز المدير'),
    'الزر باقٍ لنسخة الويندوز أول تشغيل');
  assert.ok(app.includes('(returnToBackupSetup||isBrowserUi())'),
    'الزر مخفي في المتصفح وعند الرجوع من إعداد النسخ');
  const single = read('construction-erp-program.html');
  assert.ok(single.includes('(returnToBackupSetup||isBrowserUi())'),
    'نسخة الملف الواحد تحمل الإخفاء نفسه');
});

test('26.2.3 إصدار وتوثيق حد منع التكرار وبطاقة تواصل وaudit بلا force', () => {
  assert.equal(Logic.APP_VERSION, '26.2.4');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.version, '26.2.4');
  assert.equal(lock.version, '26.2.4');
  assert.equal(lock.packages[''].version, '26.2.4');
  const changelog = read('CHANGELOG-v26.2.3.md');
  assert.ok(changelog.includes('كتابة واحدة'));
  assert.ok(changelog.includes('بنفس المعرف فقط'),
    'حد منع التكرار موثق بلا ادعاء زائد');
  assert.ok(changelog.includes('معرفًا جديدًا'));
  assert.ok(changelog.includes('تحذير التكرار'));
  assert.ok(read('README_AR.txt').includes('جديد 26.2.3'));
  assert.equal(pkg.overrides.plist, '5.2.2');
  assert.equal(lock.packages['node_modules/plist'].version, '5.2.2');
  const app = read('src/renderer/app.js');
  assert.ok(app.includes('01113210087'));
  assert.ok(app.includes('أحمد المنزلاوي'));
});
