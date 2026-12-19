'use strict';
/*
 * logic.js — منطق الأعمال النقي (بدون قاعدة بيانات وبدون واجهة)
 * يعمل في Node (للاختبارات والـmain process) وفي المتصفح (window.Logic).
 * كل المبالغ بالجنيه برقمين عشريين، والحساب داخليًا بالقروش الصحيحة
 * لتجنب أخطاء الفاصلة العائمة.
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

  /* مبلغ تسوية السلفة بالقروش.
   * توافق v7: settled كان boolean — true = السلفة كلها اتسوّت، false = صفر.
   * من v8: settled رقم = المبلغ المُسوّى بالجنيه (وبيُختصر عند مبلغ السلفة). */
  function settledPiasters(adv) {
    if (!adv) return 0;
    const amt = toPiasters(adv.amount);
    if (adv.settled === true) return amt;
    const n = Number(adv.settled);
    return Number.isFinite(n) && n > 0 ? Math.min(toPiasters(n), amt) : 0;
  }
  const settledValue = (adv) => fromPiasters(settledPiasters(adv));
  const isSettledAdvance = (adv) =>
    !!adv && toPiasters(adv.amount) > 0 && settledPiasters(adv) >= toPiasters(adv.amount);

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
  /* ملخص سلف وعهد شخص واحد — من نفس أرقام الكشف والرصيد */
  function advanceSummary(state, partyId) {
    let total = 0, settled = 0, openCount = 0, count = 0;
    for (const adv of (state && state.advances) || []) {
      if (adv.partyId !== partyId) continue;
      count++;
      total += toPiasters(adv.amount);
      settled += settledPiasters(adv);
      if (!isSettledAdvance(adv)) openCount++;
    }
    return {
      count, openCount,
      total: fromPiasters(total), settled: fromPiasters(settled),
      open: fromPiasters(total - settled)
    };
  }

  /* صافي المستخلص/الفاتورة: net لو موجود وإلا gross */
  const billingNetOf = (b) => money(b && b.net != null ? b.net : (b && b.gross) || 0);

  /* المدفوع من المستخلص/الفاتورة — في v8 مشتق من سندات القبض/الصرف:
   * مجموع تخصيصات السندات المرتبطة (billingId) بهذا المستخلص.
   * لو مفيش أي تخصيص مرتبط، بنستخدم القيمة القديمة المخزنة paid كـfallback
   * لبيانات v7 (قرار توافق موثق في README) — القيمة القديمة ما تتمسحش. */
  function billingPaid(state, billing) {
    if (!billing) return 0;
    let total = 0;
    for (const tx of activeTx(state)) {
      for (const al of tx.allocations || []) {
        if (al.billingId && al.billingId === billing.id) total += toPiasters(al.amount);
      }
    }
    if (total > 0) return fromPiasters(total);
    const legacy = Number(billing.paid);
    return Number.isFinite(legacy) && legacy > 0 ? money(legacy) : 0;
  }
  const billingRemaining = (state, billing) =>
    money(billingNetOf(billing) - billingPaid(state, billing));

  /* ---------- أرصدة الحسابات المالية (خزينة/بنك/محفظة) ---------- */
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
      if (a.active === false || a.type === 'check') continue;
      const code = currencyCodeOf(a);
      map[code] = map[code] || { code, label: currencyLabel(code), total: 0, accounts: [] };
      const bal = accountBalance(state, a.id);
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
      .filter(a => a.active !== false && a.type !== 'check' && isEgpAccount(a))
      .reduce((s, a) => s + accountBalance(state, a.id), 0));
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

  /* ---------- أرصدة الجهات ----------
   * partyBalance موجب = لينا عنده (عميل مديون لنا)
   * سالب = علينا له (مورد/مقاول له مستحق)
   * openingBalance: للعميل موجب يعني لينا عنده، وللمورد/المقاول موجب يعني علينا له.
   */
  function partyBalance(state, partyId) {
    const party = byId(state.parties, partyId);
    if (!party) return 0;
    let bal = 0;
    const opening = toPiasters(party.openingBalance || 0);
    // العميل والموظف/المهندس: رصيد أول المدة = اللي لينا عنده (للموظف: سلفة/عهدة قديمة عليه)
    bal += (party.kind === 'client' || party.kind === 'employee' || party.kind === 'worker') ? opening : -opening;

    // مستخلصات/فواتير: مستخلص عميل يزود اللي لينا، فاتورة مورد/مستخلص مقاول يزود اللي علينا
    for (const b of state.billings || []) {
      if (b.partyId !== partyId || b.status === 'rejected') continue;
      const net = toPiasters(b.net != null ? b.net : (b.gross || 0));
      // الاحتجاز مستحق مؤجل: لينا عند العميل / علينا للمقاول والمورد،
      // واسترداده بسند قبض/صرف بينقّص الرصيد لحد ما يتصفّر (v12)
      const ret = toPiasters(b.retention || 0);
      bal += b.kind === 'client_cert' ? (net + ret) : -(net + ret);
    }
    // حركات نقدية: قبض من عميل ينقص اللي لينا، صرف لمورد ينقص اللي علينا (يزود الرصيد نحو الصفر)
    for (const tx of activeTx(state)) {
      for (const al of tx.allocations || []) {
        if (al.partyId !== partyId) continue;
        const amt = toPiasters(al.amount);
        if (tx.kind === 'receipt') bal -= amt;
        else if (tx.kind === 'payment') bal += amt;
      }
    }
    // سلف: سلفة لمقاول/موظف = لينا عنده لحد ما تتسوى
    for (const adv of state.advances || []) {
      if (adv.partyId !== partyId) continue;
      bal += toPiasters(adv.amount) - settledPiasters(adv);
    }
    return fromPiasters(bal);
  }

  /* ---------- ملخص مشروع ---------- */
  function projectSummary(state, projectId) {
    const project = byId(state.projects, projectId) || {};
    let received = 0, paid = 0;
    for (const tx of activeTx(state)) {
      for (const al of tx.allocations || []) {
        if (al.projectId !== projectId) continue;
        if (tx.kind === 'receipt') received += toPiasters(al.amount);
        else if (tx.kind === 'payment') paid += toPiasters(al.amount);
      }
    }
    // علينا في المشروع: فواتير ومستخلصات موردين/مقاولين ناقص المدفوع الفعلي لكل واحد
    // (المشتق من تخصيصات السندات، أو قيمة paid القديمة كـfallback — شوف billingPaid)
    let owed = 0, certIn = 0;
    for (const b of state.billings || []) {
      if (b.projectId !== projectId || b.status === 'rejected') continue;
      if (b.kind === 'client_cert') certIn += toPiasters(billingNetOf(b));
      else owed += toPiasters(Math.max(0, billingRemaining(state, b)));
    }
    const plannedCost = (state.budgets || [])
      .filter(b => b.projectId === projectId)
      .reduce((s, b) => s + toPiasters(b.planned), 0);
    /* تكلفة المواد المصروفة من المخزن على المشروع (v14) — نموذج
     * التكلفة: الشراء على المخزن (مستحق مورد) والصرف على المشروع،
     * فتكلفة المشروع = منصرف نقدي على المشروع + مواد مصروفة صافية،
     * ودفع المورد لمواد المخزن لا يُخصّص على مشروع (validateVoucher
     * يمنعه) عشان التكلفة ما تتحسبش مرتين. */
    const materialsCost = toPiasters(projectMaterialsCost(state, projectId));
    const actualCost = paid + materialsCost;
    // قيمة المشروع من المقايسة + أوامر التغيير المعتمدة لو فيه مقايسة (v12)،
    // وإلا قيمة العقد المكتوبة زي ما هي (بيانات قديمة)
    const contractValue = toPiasters(projectContractValue(state, project));
    const retSum = retentionSummary(state, { projectId });
    return {
      contractValue: fromPiasters(contractValue),
      received: fromPiasters(received),
      paid: fromPiasters(paid),
      owed: fromPiasters(owed),
      remaining: fromPiasters(Math.max(0, contractValue - received)),
      certified: fromPiasters(certIn),
      plannedCost: fromPiasters(plannedCost),
      materialsCost: fromPiasters(materialsCost),
      actualCost: fromPiasters(actualCost),
      expectedProfit: fromPiasters(contractValue - Math.max(plannedCost, actualCost)),
      net: fromPiasters(received - paid),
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
        for (const al of tx.allocations || []) {
          let inn = 0, out = 0;
          if (sel.type === 'party') {
            if (al.partyId !== sel.id) continue;
            // قبض من الجهة ينقص اللي لينا، صرف لها ينقص اللي علينا (نفس اتجاهات partyBalance)
            if (tx.kind === 'receipt') out = toPiasters(al.amount);
            else if (tx.kind === 'payment') inn = toPiasters(al.amount);
            else continue;
          } else { // مشروع
            if (al.projectId !== sel.id) continue;
            if (tx.kind === 'receipt') out = toPiasters(al.amount);
            else if (tx.kind === 'payment' && al.partyId) inn = toPiasters(al.amount);
            else continue;
          }
          const key = sel.type === 'party' ? (al.projectId || '') : (al.partyId || '');
          if (!groups.has(key)) groups.set(key, {
            inn: 0, out: 0, categories: new Set(),
            projectId: sel.type === 'party' ? (al.projectId || null) : sel.id,
            partyId: sel.type === 'party' ? sel.id : (al.partyId || null)
          });
          const g = groups.get(key);
          g.inn += inn; g.out += out;
          if (al.category) g.categories.add(al.category);
        }
        for (const g of groups.values()) {
          rows.push(Object.assign({
            date: tx.date, voucherNo: tx.voucherNo, kind: tx.kind,
            description: tx.description || '', responsible: tx.responsible || '',
            category: [...g.categories].join('، ') || tx.category || '',
            in: fromPiasters(g.inn), out: fromPiasters(g.out)
          }, projectRef(state, g.projectId), partyRef(state, g.partyId)));
        }
      }
    }
    if (sel.type !== 'account') {
      for (const b of state.billings || []) {
        const match = sel.type === 'project' ? b.projectId === sel.id : b.partyId === sel.id;
        if (!match || b.status === 'rejected') continue;
        const net = billingNetOf(b);
        rows.push({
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
      if (sel.type === 'party') {
        // السلفة/العهدة سطر وارد بمبلغها كله، وتسويتها سطر منصرف
        // بمبلغ التسوية (جزئية أو كاملة) — الصافي هو الباقي عليه،
        // ورصيد آخر صف يفضل مساويًا partyBalance دائمًا.
        for (const adv of state.advances || []) {
          if (adv.partyId !== sel.id) continue;
          const purpose = adv.purpose ? (' — ' + adv.purpose) : '';
          rows.push({
            date: adv.date, voucherNo: adv.voucherNo || '', kind: 'advance',
            description: 'سلفة / عهدة أخدها' + purpose,
            responsible: '', category: 'سلف وعهد',
            in: money(adv.amount), out: 0, dueDate: adv.dueDate || null,
            ...projectRef(state, adv.projectId || null),
            ...partyRef(state, adv.partyId || null)
          });
          const settled = settledValue(adv);
          if (settled > 0) rows.push({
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
    return {
      opening: money(opening), rows,
      totalIn: fromPiasters(totIn), totalOut: fromPiasters(totOut),
      net: fromPiasters(totIn - totOut), closing: fromPiasters(bal),
      projectTotals: statementProjectTotals(rows),
      partyTotals: statementPartyTotals(rows)
    };
  }

  /* الرصيد الرسمي للمشروع في كشف المستحقات (نفس معادلة كشف حساب المشروع) */
  function projectBalance(state, projectId) {
    let bal = 0;
    for (const b of state.billings || []) {
      if (b.projectId !== projectId || b.status === 'rejected') continue;
      const net = toPiasters(billingNetOf(b)) + toPiasters(b.retention || 0);
      bal += b.kind === 'client_cert' ? net : -net;
    }
    for (const tx of activeTx(state)) {
      for (const al of tx.allocations || []) {
        if (al.projectId !== projectId) continue;
        if (tx.kind === 'receipt') bal -= toPiasters(al.amount);
        else if (tx.kind === 'payment' && al.partyId) bal += toPiasters(al.amount);
      }
    }
    // مواد مصروفة من المخزن صافية (صرف − مرتجع) تكلفة على المشروع (v14)
    bal -= toPiasters(projectMaterialsCost(state, projectId));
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
    const openingAccount = toPiasters(acc ? acc.openingBalance : 0);
    let bal = openingAccount;
    let opening = null;
    let totIn = 0, totOut = 0, hiddenIn = 0, hiddenOut = 0;
    const rows = [];
    const txs = activeTx(state).slice().sort((a, b) =>
      String(a.date).localeCompare(String(b.date)) ||
      String(a.voucherNo).localeCompare(String(b.voucherNo)) ||
      String(a.id).localeCompare(String(b.id)));
    for (const tx of txs) {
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
      const date = String(tx.date || '').slice(0, 10);
      if (from && date < from) { bal += inn - out; continue; }
      if (opening === null) opening = bal;
      if (to && date > to) break;
      bal += inn - out;
      const allocs = tx.allocations || [];
      const partyIds = [...new Set(allocs.map(a => a.partyId).filter(Boolean))];
      const projectIds = [...new Set(allocs.map(a => a.projectId).filter(Boolean))];
      const kindOk = !kind || tx.kind === kind ||
        (kind === 'in' && inn > 0) || (kind === 'out' && out > 0) ||
        (kind === 'owner' && (tx.kind === 'owner_in' || tx.kind === 'owner_out'));
      const show = kindOk &&
        (!projectId || projectIds.includes(projectId)) &&
        (!partyId || partyIds.includes(partyId));
      if (!show) { hiddenIn += inn; hiddenOut += out; continue; }
      totIn += inn; totOut += out;
      rows.push({
        id: tx.id, date: tx.date, voucherNo: tx.voucherNo || '', kind: tx.kind,
        description: tx.description || '', responsible: tx.responsible || '',
        category: tx.category || '', methods,
        partyIds, projectIds,
        partyNames: partyIds.map(id => (byId(state.parties, id) || {}).name || '').filter(Boolean),
        projectNames: projectIds.map(id => (byId(state.projects, id) || {}).name || '').filter(Boolean),
        in: fromPiasters(inn), out: fromPiasters(out), balance: fromPiasters(bal)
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
    for (const tx of activeTx(state)) {
      if (periodKey(tx.date, period) !== key) continue;
      if (tx.kind !== 'receipt' && tx.kind !== 'payment') continue;
      for (const line of tx.lines || []) {
        /* الداخل/الخارج دايمًا بالجنيه: سطر العملة الأجنبية بسعره اليدوي */
        const amt = toPiasters(lineEgpAmount(state, line));
        const m = line.method || 'cash';
        byMethod[m] = byMethod[m] || { in: 0, out: 0 };
        if (tx.kind === 'receipt') { inn += amt; byMethod[m].in += amt; }
        else { out += amt; byMethod[m].out += amt; }
      }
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
      if (b.kind !== 'client_cert' || b.status === 'rejected' || b.status === 'paid' || b.archived) continue;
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

  function obligations(state, today) {
    today = today || todayStr();
    const out = [];
    for (const b of state.billings || []) {
      if (b.kind === 'client_cert' || b.status === 'rejected' || b.status === 'paid' || b.archived) continue;
      const remaining = billingRemaining(state, b);
      if (remaining <= 0) continue;
      out.push({
        label: b.kind === 'contractor_cert' ? 'مستخلص مقاول'
          : b.source === 'goods_receipt' ? 'استلام مواد من مورد' : 'فاتورة مورد',
        party: byId(state.parties, b.partyId), project: byId(state.projects, b.projectId),
        amount: remaining, dueDate: b.dueDate,
        daysLate: b.dueDate ? Math.max(0, daysBetween(b.dueDate, today)) : 0
      });
    }
    for (const c of state.checks || []) {
      if (c.direction !== 'out' || ['paid', 'cancelled', 'cashed', 'cleared', 'bounced'].includes(c.status)) continue;
      out.push({
        label: 'شيك صادر ' + (c.checkNo || ''), party: byId(state.parties, c.partyId),
        project: byId(state.projects, c.projectId), amount: money(c.amount),
        dueDate: c.dueDate, daysLate: c.dueDate ? Math.max(0, daysBetween(c.dueDate, today)) : 0
      });
    }
    return out.sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
  }

  function aging(state, today) {
    today = today || todayStr();
    const buckets = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 };
    for (const b of state.billings || []) {
      if (b.kind !== 'client_cert' || b.status === 'rejected' || b.status === 'paid' || b.archived) continue;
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
    { code: '2010', name: 'الموردون', type: 'liability' },
    { code: '2020', name: 'مقاولو الباطن', type: 'liability' },
    { code: '2030', name: 'شيكات صادرة مستحقة', type: 'liability' },
    { code: '2040', name: 'احتجازات لمقاولي الباطن والموردين', type: 'liability' },
    { code: '2050', name: 'ضرائب مستحقة', type: 'liability' },
    { code: '3010', name: 'رأس المال وتمويل المالك', type: 'equity' },
    { code: '3020', name: 'مسحوبات المالك', type: 'equity' },
    { code: '4010', name: 'إيرادات مستخلصات المشاريع', type: 'revenue' },
    { code: '4020', name: 'خصومات وغرامات مقاولين', type: 'revenue' },
    { code: '4030', name: 'أرباح فروق عملة', type: 'revenue' },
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
    return '5020';
  }
  const chartName = (code) => (CHART.find(c => c.code === code) || {}).name || code;

  /* بناء قيد متوازن من عملية. يرجع {date, voucherNo, description, lines:[{code,account,debit,credit}]} */
  function buildJournal(state, tx) {
    const lines = [];
    const add = (code, debit, credit) => {
      if (toPiasters(debit) === 0 && toPiasters(credit) === 0) return;
      lines.push({ code, account: chartName(code), debit: money(debit), credit: money(credit) });
    };
    const isRetentionRelease = tx.sourceRef && tx.sourceRef.type === 'retentionRelease';
    const allocCode = (al, isReceipt) => isRetentionRelease
      ? (isReceipt ? '1130' : '2040')
      : al.partyId ? partyCodeFor(state, al.partyId)
      : (al.projectId ? (isReceipt ? '4010' : '5010') : '5020');
    /* القيد بالجنيه دائمًا: سطر حساب بعملة غير الجنيه يدخل بقيمته
     * المحولة بسعر التحويل اليدوي المكتوب على السطر (v13) */
    const egp = (l) => lineEgpAmount(state, l);
    if (tx.kind === 'receipt') {
      for (const l of tx.lines || []) add(accountCodeFor(state, l.accountId), egp(l), 0);
      for (const al of tx.allocations || []) add(allocCode(al, true), 0, al.amount);
    } else if (tx.kind === 'payment') {
      for (const al of tx.allocations || []) add(allocCode(al, false), al.amount, 0);
      for (const l of tx.lines || []) add(accountCodeFor(state, l.accountId), 0, egp(l));
    } else if (tx.kind === 'transfer') {
      let inEgp = 0, outEgp = 0;
      for (const l of tx.lines || []) {
        if (l.dir === 'in') { add(accountCodeFor(state, l.accountId), egp(l), 0); inEgp += toPiasters(egp(l)); }
        else { add(accountCodeFor(state, l.accountId), 0, egp(l)); outEgp += toPiasters(egp(l)); }
      }
      const srcLine = (tx.lines || []).find(l => l.dir !== 'in');
      const feeEgp = tx.fee ? lineEgpAmount(state,
        { accountId: srcLine && srcLine.accountId, amount: tx.fee, fxRate: srcLine && srcLine.fxRate }) : 0;
      if (tx.fee) add('5030', feeEgp, 0);
      /* فرق التحويل بين عملتين = فروق عملة (ربح/خسارة) عشان القيد يتوازن */
      const diff = inEgp + toPiasters(feeEgp) - outEgp;
      if (diff > 0) add('4030', 0, fromPiasters(diff));
      else if (diff < 0) add('5040', fromPiasters(-diff), 0);
    } else if (tx.kind === 'owner_in') {
      for (const l of tx.lines || []) add(accountCodeFor(state, l.accountId), egp(l), 0);
      const total = (tx.lines || []).reduce((s2, l) => s2 + egp(l), 0);
      add('3010', 0, total);
    } else if (tx.kind === 'owner_out') {
      const total = (tx.lines || []).reduce((s2, l) => s2 + egp(l), 0);
      add('3020', total, 0);
      for (const l of tx.lines || []) add(accountCodeFor(state, l.accountId), 0, egp(l));
    }
    // دمج الأسطر لنفس الحساب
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

  /* تحقق شامل من سند قبل الحفظ (يُستخدم في النسختين):
   * النوع والتاريخ، كل سطر بمبلغ موجب وحساب موجود في السطر، عدم تكرار
   * الحساب في أسطر الدفع، كل توزيعة بمبلغ موجب وجهة أو مشروع، عدم تكرار
   * نفس التوزيعة (جهة+مشروع+تصنيف)، وتساوي الطرفين. */
  function validateVoucher(tx, state) {
    if (!tx || typeof tx !== 'object') return 'بيانات السند مش صحيحة';
    if (!['receipt', 'payment', 'transfer', 'owner_in', 'owner_out'].includes(tx.kind))
      return 'نوع العملية مش معروف';
    if (!isDateStr(tx.date)) return 'اكتب تاريخ صحيح للسند';
    const lines = Array.isArray(tx.lines) ? tx.lines : [];
    const seenAccounts = new Set();
    for (const l of lines) {
      if (!l || !l.accountId) return 'في سطر دفع من غير حساب';
      const amt = Number(l.amount);
      if (!Number.isFinite(amt) || amt <= 0) return 'في سطر دفع بمبلغ غير صحيح (لازم أكبر من صفر)';
      if (tx.kind !== 'transfer') {
        if (seenAccounts.has(l.accountId))
          return 'الحساب نفسه مكرر في طرق الدفع — اجمع المبلغ في سطر واحد';
        seenAccounts.add(l.accountId);
      }
    }
    const fee = Number(tx.fee || 0);
    if (!Number.isFinite(fee) || fee < 0) return 'رسوم التحويل مش صحيحة';
    /* فصل العملات (v13): سطر حساب بعملة غير الجنيه لازم سعر تحويل يدوي */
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
    const allocs = Array.isArray(tx.allocations) ? tx.allocations : [];
    const allocTotal = allocs.reduce((s, a) => s + toPiasters(a && a.amount), 0);
    if (tx.kind === 'receipt' || tx.kind === 'payment') {
      if (allocTotal <= 0) return 'حدد الجهة أو المشروع';
      const seenAlloc = new Set();
      for (const a of allocs) {
        if (!a) return 'في توزيعة ناقصة في السند';
        const amt = Number(a.amount);
        if (!Number.isFinite(amt) || amt <= 0) return 'في توزيعة بمبلغ غير صحيح (لازم أكبر من صفر)';
        if (!a.partyId && !a.projectId && a.general !== true) return 'في توزيعة من غير جهة ولا مشروع';
        if (a.billingId != null && a.billingId !== '' && typeof a.billingId !== 'string')
          return 'ربط التوزيعة بالمستخلص مش صحيح';
        /* دفع مواد المخزن (v14): المستحق اتسجل عند الاستلام على
         * المورد، وتكلفة المشروع بتتسجل عند الصرف من المخزن —
         * تخصيص الدفع على مشروع كمان يحسب التكلفة مرتين، فممنوع
         * بشرح واضح. الدفع على المورد وربطه بإذن الاستلام بس. */
        if (state && a.billingId) {
          const linked = byId(state.billings, a.billingId);
          if (linked && linked.source === 'goods_receipt') {
            if (a.projectId)
              return 'الدفعة دي مربوطة باستلام مواد للمخزن: ادفعها على المورد بس من غير مشروع، لأن تكلفة المشروع بتتسجل لما المواد تتصرف من المخزن على المشروع — كده التكلفة ما تتحسبش مرتين';
            if (a.partyId && linked.partyId && a.partyId !== linked.partyId) {
              const sup = byId(state.parties, linked.partyId);
              return 'استلام المواد ده مستحق لمورد «' + ((sup && sup.name) || '') +
                '» — الدفع لازم يكون لنفس المورد عشان كشفه يتصفّى صح';
            }
          }
        }
        const key = String(a.partyId || '') + '|' + String(a.projectId || '') + '|' + String(a.category || '');
        if (seenAlloc.has(key))
          return 'نفس التوزيعة متكررة (نفس الجهة والمشروع والبند) — اجمعها في سطر واحد';
        seenAlloc.add(key);
      }
      if (linesTotal !== allocTotal) return 'مجموع طرق الدفع مش قد مجموع التوزيع على الجهات';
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
    'attachments', 'auditLog', 'openingEntries',
    'materials', 'stockMoves', 'purchaseRequests', 'quotations',
    'purchaseOrders', 'goodsReceipts'];
  const IMPORT_CORE_TABLES = ['accounts', 'parties', 'projects', 'transactions'];
  const IMPORT_MAX_AMOUNT = 1e12;
  const IMPORT_MAX_RECORDS = 200000;
  const IMPORT_MONEY_FIELDS = ['amount', 'gross', 'net', 'paid', 'planned', 'openingBalance',
    'contractValue', 'retention', 'taxWithheld', 'vat', 'cover', 'commission', 'fee',
    'unitPrice', 'penalty', 'materialsDeduction', 'subContractValue'];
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
    for (const t of IMPORT_CORE_TABLES)
      if (!Array.isArray(state[t])) fail('جدول «' + t + '» مفقود أو مش مصفوفة في النسخة');
    for (const t of IMPORT_TABLES)
      if (state[t] !== undefined && !Array.isArray(state[t])) fail('جدول «' + t + '» مش مصفوفة في النسخة');
    if (state.journal !== undefined && !Array.isArray(state.journal))
      fail('جدول القيود (journal) مش مصفوفة في النسخة');
    if (errors.length) return { ok: false, event: errors[0], errors: errors };
    // المعرفات: موجودة كنص وفريدة داخل كل جدول، وعدد السجلات ضمن الحد
    const ids = {};
    for (const t of IMPORT_TABLES) {
      ids[t] = new Set();
      const rows = state[t] || [];
      if (rows.length > IMPORT_MAX_RECORDS) fail('جدول «' + t + '» أكبر من الحد المسموح في النسخة');
      for (const item of rows) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) { fail('في سجل مش صحيح في جدول «' + t + '»'); continue; }
        if (!item.id || typeof item.id !== 'string') { fail('في سجل من غير معرف (id) في جدول «' + t + '»'); continue; }
        if (ids[t].has(item.id)) fail('معرف مكرر في جدول «' + t + '»');
        ids[t].add(item.id);
      }
    }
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
    });
    (state.checks || []).forEach(c => {
      ref('parties', c.partyId, 'جهة الشيك «' + (c.checkNo || c.id) + '»');
      ref('projects', c.projectId, 'مشروع الشيك «' + (c.checkNo || c.id) + '»');
      ref('accounts', c.accountId, 'حساب الشيك «' + (c.checkNo || c.id) + '»');
    });
    (state.advances || []).forEach(a => {
      ref('parties', a.partyId, 'جهة السلفة');
      ref('projects', a.projectId, 'مشروع السلفة');
      if (typeof a.settled === 'number') {
        const amt = Number(a.amount) || 0;
        if (a.settled < 0 || a.settled > amt) fail('مبلغ تسوية سلفة خارج نطاق مبلغ السلفة نفسها');
      }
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
      (tx.lines || []).forEach(l => ref('accounts', l && l.accountId, 'حساب سطر سند «' + (tx.voucherNo || '') + '»'));
      (tx.allocations || []).forEach(al => {
        if (!al) return;
        ref('parties', al.partyId, 'جهة توزيعة سند «' + (tx.voucherNo || '') + '»');
        ref('projects', al.projectId, 'مشروع توزيعة سند «' + (tx.voucherNo || '') + '»');
        ref('billings', al.billingId, 'مستخلص/فاتورة توزيعة سند «' + (tx.voucherNo || '') + '»');
      });
    });
    // جداول المرحلة 3 (v13) اختيارية وإضافية: غيابها في نسخ v12 مقبول
    (state.attachments || []).forEach(a => {
      if (!ATTACHMENT_ENTITY_TYPES.includes(a.entityType))
        fail('مرفق مربوط بنوع سجل غير معروف في النسخة');
      else ref(a.entityType === 'project' ? 'projects'
        : a.entityType === 'billing' ? 'billings' : 'transactions',
        a.entityId, 'سجل المرفق «' + (a.name || a.id) + '»');
      const aerr = validateAttachmentMeta(a, ATTACHMENT_MAX_BYTES);
      if (aerr) fail('مرفق «' + (a.name || a.id) + '» غير صالح: ' + aerr);
      if (a.dataBase64 !== undefined && a.dataBase64 !== null &&
          (typeof a.dataBase64 !== 'string' || a.dataBase64.length > ATTACHMENT_MAX_B64))
        fail('بيانات مرفق «' + (a.name || a.id) + '» أكبر من الحد المسموح في النسخة');
    });
    (state.auditLog || []).forEach(a => {
      if (!a || typeof a.at !== 'string' || !a.at ||
          typeof a.action !== 'string' || !a.action)
        fail('في سجل تدقيق ناقص (وقت/نوع) في النسخة');
    });
    (state.openingEntries || []).forEach(e => {
      const oerr = validateOpeningEntry(e);
      if (oerr) fail('قيد افتتاحي غير صالح في النسخة: ' + oerr);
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
      if (mv.supplierId) ref('parties', mv.supplierId, 'مورد وارد مخزن');
      if (mv.billingId) ref('billings', mv.billingId, 'مستحق وارد مخزن');
      if (mv.receiptId) ref('goodsReceipts', mv.receiptId, 'إذن استلام حركة مخزن');
      if (!['in', 'issue', 'return'].includes(mv.kind))
        fail('نوع حركة مخزن غير معروف في النسخة');
      if (!(Number(mv.qty) > 0)) fail('كمية حركة مخزن مش صحيحة في النسخة');
      if (!(Number(mv.amount) >= 0)) fail('قيمة حركة مخزن مش صحيحة في النسخة');
    });
    const docLinesCheck = (doc, label) => {
      if (!Array.isArray(doc.lines) || !doc.lines.length) {
        fail(label + ' من غير بنود في النسخة'); return;
      }
      doc.lines.forEach(l => {
        if (!l || typeof l !== 'object') { fail('بند ' + label + ' مش صحيح في النسخة'); return; }
        if (l.materialId) ref('materials', l.materialId, 'صنف بند ' + label);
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
    if (errors.length) return { ok: false, event: errors[0], errors: errors };
    return { ok: true, state: state };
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
      if (b && Number(b.paid) > 0) reasons.push('مسجل عليه مدفوع قديم');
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
    'postedPeriods', 'statusHistory', 'code'];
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
        projectId: a.projectId || null, accountId: null, matched, score });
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
    const prefix = kind === 'receipt' ? 'قبض' : kind === 'payment' ? 'صرف' : 'تحويل';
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
    const existing = activePostingTx(state, 'check', check.id);
    if (existing) return { error: 'الشيك ده اترحّل خلاص بسند ' + (existing.voucherNo || '') +
      ' — لو عايز ترحّله تاني إلغِ السند الأول', tx: existing };
    const accountId = opts.accountId || check.accountId;
    const accErr = postingAccountError(state, accountId);
    if (accErr) return { error: accErr };
    const isIn = check.direction === 'in';
    const party = byId(state.parties, check.partyId);
    /* ترابط: الشيك المرحّل بيقلل متبقي أقدم مستحق مفتوح لنفس الجهة
     * (ونفس المشروع لو الشيك مربوط بمشروع) عشان «علينا في المشروع»
     * والالتزامات والتنبيهات ما يفضلوا شايفين الفاتورة كاملة بعد دفعها */
    const openBilling = (state.billings || [])
      .filter(b => b.partyId === check.partyId && b.status !== 'rejected' &&
        b.status !== 'paid' && !b.archived &&
        (isIn ? b.kind === 'client_cert' : b.kind !== 'client_cert') &&
        (!check.projectId || b.projectId === check.projectId) &&
        billingRemaining(state, b) > 0)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0];
    const tx = {
      date: postingDate(opts), kind: isIn ? 'receipt' : 'payment',
      description: (isIn ? 'تحصيل شيك رقم ' : 'صرف شيك رقم ') + (check.checkNo || '') +
        (party ? (isIn ? ' من ' : ' لـ') + party.name : '') +
        (check.bankName ? ' — ' + check.bankName : ''),
      responsible: opts.responsible || '', category: 'شيكات',
      lines: [{ accountId, method: 'شيك', amount: money(check.amount), ref: check.checkNo || '' }],
      allocations: [{ partyId: check.partyId || null, projectId: check.projectId || null,
        billingId: openBilling ? openBilling.id : null, category: 'شيكات', amount: money(check.amount),
        general: !(check.partyId || check.projectId) }],
      sourceRef: { type: 'check', id: check.id }, cancelled: false
    };
    const verr = validateVoucher(tx);
    if (verr) return { error: verr };
    return { tx };
  }

  const laborGross = (row) => money((Number(row && row.workers) || 0) * (Number(row && row.dailyWage) || 0));
  const laborNet = (row) => money(toPiasters(laborGross(row)) / 100 - (Number(row && row.advances) || 0));
  function buildLaborPosting(state, row, opts) {
    opts = opts || {};
    if (!row) return { error: 'اليومية مش موجودة' };
    const existing = activePostingTx(state, 'labor', row.id);
    if (existing) return { error: 'اليومية دي اترحّلت خلاص بسند ' + (existing.voucherNo || '') +
      ' — لو عايز ترحّلها تاني إلغِ السند الأول', tx: existing };
    const net = laborNet(row);
    if (!(net > 0)) return { error: 'صافي اليومية صفر أو بالسالب (الأجور قد السلف أو أقل) — مفيش حاجة تتصرف' };
    const accErr = postingAccountError(state, opts.accountId);
    if (accErr) return { error: accErr };
    const project = byId(state.projects, row.projectId);
    const tx = {
      date: postingDate(opts), kind: 'payment',
      description: 'يومية عمال' + (project ? ' — مشروع ' + project.name : '') +
        ' بتاريخ ' + (row.date || '') + ' (' + (row.workers || 0) + ' عامل' +
        (Number(row.advances) > 0 ? '، بعد خصم سلف ' + fmt(row.advances) + ' جنيه' : '') + ')' +
        (row.notes ? ' — ' + row.notes : ''),
      responsible: opts.responsible || '', category: 'أجور عمال',
      lines: [{ accountId: opts.accountId, method: opts.method || 'كاش', amount: net, ref: '' }],
      allocations: [{ partyId: null, projectId: row.projectId || null, billingId: null,
        category: 'أجور عمال', amount: net, general: !row.projectId }],
      sourceRef: { type: 'labor', id: row.id }, cancelled: false
    };
    const verr = validateVoucher(tx);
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
  function recurringDueInfo(state, rec, today) {
    today = today || todayStr();
    const periodKey = recurringPeriodKey(today);
    const dueDate = recurringDueDate(rec, periodKey);
    const postedTx = activePostingTx(state, 'recurring', rec && rec.id, periodKey);
    const active = !!rec && rec.active !== false;
    return { periodKey, dueDate, posted: !!postedTx, postedTx,
      isDue: active && !postedTx && !!dueDate && dueDate <= today,
      overdueDays: dueDate && dueDate < today ? daysBetween(dueDate, today) : 0 };
  }
  function buildRecurringPosting(state, rec, opts) {
    opts = opts || {};
    if (!rec) return { error: 'المصروف المتكرر مش موجود' };
    if (rec.active === false) return { error: 'المصروف ده موقوف — شغّله الأول لو عايز ترحّله' };
    if (!(Number(rec.amount) > 0)) return { error: 'مبلغ المصروف مش صحيح' };
    const date = postingDate(opts);
    const periodKey = opts.periodKey || recurringPeriodKey(date);
    const existing = activePostingTx(state, 'recurring', rec.id, periodKey);
    if (existing) return { error: 'مصروف «' + (rec.name || '') + '» اترحّل خلاص لشهر ' + periodKey +
      ' بسند ' + (existing.voucherNo || '') + ' — الترحيل المكرر ممنوع', tx: existing };
    const accErr = postingAccountError(state, opts.accountId);
    if (accErr) return { error: accErr };
    const tx = {
      date, kind: 'payment',
      description: 'مصروف متكرر: ' + (rec.name || '') + ' — شهر ' + periodKey,
      responsible: opts.responsible || '', category: rec.category || 'مصروفات إدارية',
      lines: [{ accountId: opts.accountId, method: opts.method || 'كاش',
        amount: money(rec.amount), ref: '' }],
      allocations: [{ partyId: null, projectId: rec.projectId || null, billingId: null,
        category: rec.category || 'مصروفات إدارية', amount: money(rec.amount),
        general: !rec.projectId }],
      sourceRef: { type: 'recurring', id: rec.id, periodKey }, cancelled: false
    };
    const verr = validateVoucher(tx);
    if (verr) return { error: verr };
    return { tx, periodKey };
  }

  /* تعديل سجل اترحّل خلاص: الحقول اللي بني عليها السند ما تتغيرش
   * عشان الأرصدة ما تختلفش عن السند — إلغِ السند الأول لو لازم. */
  function postedEditError(state, table, existing, item) {
    if (!existing || !item) return null;
    const changed = (f) => String(existing[f] == null ? '' : existing[f]) !==
      String(item[f] == null ? '' : item[f]);
    const amountChanged = (f) => toPiasters(existing[f] || 0) !== toPiasters(item[f] || 0);
    if (table === 'checks' && isPosted(state, 'check', existing.id)) {
      if (amountChanged('amount') || changed('direction') || changed('partyId') || changed('projectId'))
        return 'الشيك ده اترحّل خلاص وحرّك الفلوس — ما ينفعش تغيّر مبلغه أو جهته. إلغِ سند الترحيل الأول لو لازم تعدّل';
      if (item.status && item.status !== 'cleared')
        return 'الشيك ده اترحّل خلاص — ما ينفعش ترجّع حالته. إلغِ سند الترحيل الأول';
    }
    if (table === 'labor' && isPosted(state, 'labor', existing.id)) {
      if (amountChanged('workers') || amountChanged('dailyWage') ||
          amountChanged('advances') || changed('projectId'))
        return 'اليومية دي اترحّلت واتصرفت خلاص — ما ينفعش تغيّر أرقامها. إلغِ سند الترحيل الأول لو لازم تعدّل';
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
      r.date && r.date <= today && laborNet(r) > 0 && !isPosted(state, 'labor', r.id));
    if (dueLabor.length) alerts.push({ type: 'labor_due', severity: 'amber',
      count: dueLabor.length,
      amount: fromPiasters(dueLabor.reduce((s, r) => s + toPiasters(laborNet(r)), 0)),
      dueDate: dueLabor.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))[0].date,
      view: 'labor' });

    const dueRecurring = (state.recurring || [])
      .map(r => ({ rec: r, info: recurringDueInfo(state, r, today) }))
      .filter(x => x.info.isDue);
    if (dueRecurring.length) alerts.push({ type: 'recurring_due', severity: 'amber',
      count: dueRecurring.length,
      amount: fromPiasters(dueRecurring.reduce((s, x) => s + toPiasters(x.rec.amount), 0)),
      dueDate: dueRecurring.map(x => x.info.dueDate).sort()[0],
      view: 'recurring' });

    const expiredG = (state.guarantees || []).filter(g => g.expiryDate && g.expiryDate < today);
    const soonG = (state.guarantees || []).filter(g =>
      g.expiryDate && g.expiryDate >= today && g.expiryDate <= gSoon);
    if (expiredG.length) alerts.push({ type: 'guarantee_expired', severity: 'red',
      count: expiredG.length, amount: sumAmt(expiredG),
      dueDate: expiredG.slice().sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)))[0].expiryDate,
      view: 'guarantees' });
    if (soonG.length) alerts.push({ type: 'guarantee_soon', severity: 'amber',
      count: soonG.length, amount: sumAmt(soonG),
      dueDate: soonG.slice().sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)))[0].expiryDate,
      view: 'guarantees' });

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
      unitPrice: money(b.unitPrice), fromChangeOrder: false, changeQty: 0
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
          if (Number(l.unitPrice) > 0 && dq !== 0 && Number(l.unitPrice) !== r.unitPrice)
            r.changeValue = money((r.changeValue || 0) + dq * Number(l.unitPrice));
        } else if (!l.boqItemId) {
          rows.push({
            id: 'co:' + co.id + ':' + i, projectId,
            description: l.description || 'بند من أمر تغيير', unit: l.unit || '',
            baseQuantity: 0, quantity: dq, unitPrice: money(l.unitPrice),
            fromChangeOrder: true, changeOrderId: co.id, changeQty: dq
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
      const exValue = money(ex * r.unitPrice);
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
      lines: [{ accountId: data.accountId, method: data.method || 'كاش', amount, ref: '' }],
      allocations: [{ partyId: data.partyId, projectId: data.projectId || null,
        billingId: null, category: 'استرداد احتجاز', amount }],
      sourceRef: { type: 'retentionRelease', id: data.id || null },
      cancelled: false
    };
    const verr = validateVoucher(tx);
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

  /* ---------- حساب وتحقق المستخلص كله (عميل/باطن/مورد) ----------
   * بيرجع {item} بعد حساب الإجمالي والاحتجاز والصافي من البنود
   * والخصومات، أو {error} بلغة بسيطة. المستخلص القديم بمبلغ
   * إجمالي من غير بنود يفضل شغال زي ما هو. */
  function prepareBilling(state, raw) {
    const item = Object.assign({}, raw || {});
    if (!['client_cert', 'contractor_cert', 'supplier_invoice'].includes(item.kind))
      return { error: 'نوع المستخلص / الفاتورة مش معروف' };
    if (!item.partyId || !byId(state.parties, item.partyId)) return { error: 'اختار الجهة الأول' };
    if (item.projectId && !byId(state.projects, item.projectId)) return { error: 'المشروع المختار مش موجود' };
    if (!isDateStr(String(item.date || '').slice(0, 10))) return { error: 'اكتب تاريخ صحيح للمستخلص' };
    for (const f of ['taxWithheld', 'vat', 'penalty', 'materialsDeduction']) {
      const n = Number(item[f] || 0);
      if (!Number.isFinite(n) || n < 0) return { error: 'في خصم أو ضريبة برقم مش صحيح — راجع الأرقام' };
      item[f] = money(n);
    }
    const pct = Number(item.retentionPct || 0);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100)
      return { error: 'نسبة الاحتجاز لازم تكون بين صفر و100%' };
    item.retentionPct = pct;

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
        l.unitPrice = row.unitPrice; l.currentQty = cur;
        l.previousQty = row.executedQty;
        l.cumulativeQty = qtyRound(row.executedQty + cur);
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
    // الاحتجاز: نسبة المستخلص، وإلا نسبة المشروع، وإلا المبلغ المكتوب
    const project = item.projectId ? byId(state.projects, item.projectId) : null;
    const effPct = pct > 0 ? pct : Number(project && project.retentionPct || 0);
    if (effPct > 0) {
      item.retentionPct = effPct;
      item.retention = retentionAmountOf(item.gross, effPct, 0);
    } else {
      const ret = Number(item.retention || 0);
      if (!Number.isFinite(ret) || ret < 0) return { error: 'مبلغ الاحتجاز مش صحيح' };
      item.retention = money(ret);
    }
    item.net = money(item.gross - item.retention - item.taxWithheld -
      item.penalty - item.materialsDeduction + item.vat);
    if (item.net < 0)
      return { error: 'الصافي المستحق طالع بالسالب — الخصومات والاحتجاز أكبر من قيمة المستخلص. راجع الأرقام' };
    if (item.paid != null && (!Number.isFinite(Number(item.paid)) || Number(item.paid) < 0))
      return { error: 'المدفوع المخزّن للمستخلص مش صحيح' };
    return { item };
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
      lines.push({ code, account: chartName(code), debit: money(debit), credit: money(credit) });
    };
    const gross = money(b.gross), net = billingNetOf(b);
    if (b.kind === 'client_cert') {
      add('1110', net, 0);
      add('1130', b.retention || 0, 0);
      add('1140', b.taxWithheld || 0, 0);
      add('4010', 0, gross);
      add('2050', 0, b.vat || 0);
    } else {
      /* استلام مواد للمخزن (v14): مدين مخزون لا تكلفة مشروع —
       * التكلفة تدخل 5010 عند الصرف من المخزن (قيد حركة المخزن) */
      add(b.source === 'goods_receipt' ? '1160' : '5010', gross, 0);
      add('1150', b.vat || 0, 0);
      add(b.kind === 'contractor_cert' ? '2020' : '2010', 0, net);
      add('2040', 0, b.retention || 0);
      add('2050', 0, b.taxWithheld || 0);
      add('4020', 0, money((b.penalty || 0) + (b.materialsDeduction || 0)));
    }
    // مستخلص قديم أرقامه مش متسقة (صافي لا يساوي الإجمالي ناقص
    // الخصومات): الفرق يروح «خصومات أخرى» عشان القيد يفضل متوازن
    const totD = lines.reduce((x, l) => x + toPiasters(l.debit), 0);
    const totC = lines.reduce((x, l) => x + toPiasters(l.credit), 0);
    if (totD > totC) add('4020', 0, fromPiasters(totD - totC));
    else if (totC > totD) add('5020', fromPiasters(totC - totD), 0);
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
  /* كل قيود وضع المحاسب: قيود السندات المحفوظة + قيود المستخلصات */
  function accountantJournal(state) {
    const entries = (state.journal || []).slice()
      .concat(openingJournalEntries(state));
    for (const b of state.billings || []) {
      const e = buildBillingJournal(state, b);
      if (e) entries.push(e);
    }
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
  const ATTACHMENT_ENTITY_TYPES = ['project', 'billing', 'transaction'];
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

  /* ---------- 2) سجل التدقيق (وضع المحاسب) ---------- */
  const AUDIT_ACTION_LABELS = {
    create: 'إنشاء', update: 'تعديل', cancel: 'إلغاء', archive: 'أرشفة',
    restore: 'استعادة من الأرشيف', delete: 'حذف نهائي', post: 'ترحيل',
    period_close: 'إقفال فترة', period_open: 'فتح فترة',
    settings: 'تعديل إعدادات حساسة', import: 'استرجاع نسخة احتياطية',
    wipe: 'مسح كل البيانات', attachment_add: 'إرفاق ملف',
    attachment_delete: 'حذف مرفق', opening_save: 'قيد افتتاحي',
    opening_delete: 'حذف قيد افتتاحي', backup: 'نسخة احتياطية'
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
    backup: 'نسخة احتياطية', data: 'البيانات'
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
      details: String(f.details || '')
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
  function validateOpeningEntry(entry) {
    if (!entry || typeof entry !== 'object') return 'بيانات القيد الافتتاحي مش صحيحة';
    if (!isDateStr(String(entry.date || '').slice(0, 10)))
      return 'اكتب تاريخ بداية صحيح للقيد الافتتاحي';
    const lines = Array.isArray(entry.lines) ? entry.lines : [];
    if (lines.length < 2) return 'القيد الافتتاحي محتاج سطرين على الأقل (مدين ودائن)';
    let d = 0, c = 0;
    for (const l of lines) {
      if (!l || !CHART.some(x => x.code === String(l.code || '')))
        return 'في سطر قيد افتتاحي بحساب مش موجود في دليل الحسابات';
      const debit = Number(l.debit || 0), credit = Number(l.credit || 0);
      if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0)
        return 'في مبلغ مش صحيح في سطر قيد افتتاحي';
      if ((debit > 0) === (credit > 0))
        return 'كل سطر في القيد الافتتاحي يا مدين يا دائن، مش الاتنين ومش صفر';
      d += toPiasters(debit); c += toPiasters(credit);
    }
    if (d === 0 || d !== c)
      return 'القيد الافتتاحي مش متوازن: إجمالي المدين لازم يساوي إجمالي الدائن بالظبط';
    return null;
  }
  function openingJournalEntries(state) {
    return ((state && state.openingEntries) || [])
      .filter(e => !validateOpeningEntry(e))
      .map(e => ({
        id: e.id, date: e.date, voucherNo: e.voucherNo || 'افتتاحي',
        description: 'قيد افتتاحي' + (e.description ? ' — ' + e.description : ''),
        lines: e.lines.map(l => ({
          code: String(l.code), account: chartName(String(l.code)),
          debit: money(l.debit), credit: money(l.credit)
        })),
        type: 'opening', openingEntryId: e.id
      }));
  }
  /* كشف حساب محاسبي لحساب من دليل الحسابات (وضع المحاسب) */
  function accountLedger(state, code) {
    const rows = [];
    let balance = 0;
    for (const e of accountantJournal(state)) {
      for (const l of e.lines || []) {
        if (String(l.code) !== String(code)) continue;
        balance += toPiasters(l.debit) - toPiasters(l.credit);
        rows.push({
          date: e.date, voucherNo: e.voucherNo || '',
          description: e.description || '', type: e.type || '',
          debit: money(l.debit), credit: money(l.credit),
          balance: fromPiasters(balance)
        });
      }
    }
    return { code: String(code), account: chartName(String(code)),
      rows, balance: fromPiasters(balance) };
  }

  /* ---------- 5) النسخ الاحتياطي المجدول والمشفر ---------- */
  const BACKUP_SCHEDULE_MODES = ['off', 'daily', 'weekly'];
  function backupScheduleOf(settings) {
    const s = (settings && settings.backupSchedule) || {};
    return {
      mode: BACKUP_SCHEDULE_MODES.includes(s.mode) ? s.mode : 'off',
      folder: String(s.folder || '')
    };
  }
  function scheduledBackupDue(settings, today) {
    const mode = backupScheduleOf(settings).mode;
    if (mode === 'off') return false;
    const last = String((settings && settings.lastBackupAt) || '').slice(0, 10);
    const day = today || todayStr();
    if (!isDateStr(last)) return true;
    return daysBetween(last, day) >= (mode === 'daily' ? 1 : 7);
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
  const STOCK_KIND = { in: 'وارد مخزن', issue: 'صرف على مشروع', return: 'مرتجع من مشروع' };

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
      if (locationId && (mv.locationId || 'main') !== locationId) continue;
      const q = qtyRound(mv.qty), amt = toPiasters(mv.amount);
      if (mv.kind === 'in') {
        qty += q; value += amt; inQty += q; inValue += amt;
        if (String(mv.date || '') >= lastDate && Number(mv.unitPrice) > 0) {
          lastDate = String(mv.date || ''); lastPrice = money(mv.unitPrice);
        }
      } else if (mv.kind === 'issue') { qty -= q; value -= amt; }
      else if (mv.kind === 'return') { qty += q; value += amt; }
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
      const key = mv.materialId + '|' + (mv.locationId || 'main');
      if (seen.has(key)) continue;
      seen.add(key);
      const mat = byId(state.materials, mv.materialId);
      const bal = stockBalance(state, mv.materialId, mv.locationId || 'main');
      rows.push({
        materialId: mv.materialId, material: mat,
        locationId: mv.locationId || 'main',
        locationLabel: locationLabel(state, mv.locationId),
        qty: bal.qty, value: bal.value, avgCost: bal.avgCost
      });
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
    if (!['in', 'issue', 'return'].includes(mv.kind)) return { error: 'نوع حركة المخزن مش معروف' };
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
        billing = {
          id: mv.billingId || null, kind: 'supplier_invoice',
          partyId: mv.supplierId, projectId: null, date: mv.date,
          dueDate: mv.dueDate || null, gross: mv.amount, net: mv.amount,
          retention: 0, retentionPct: 0, taxWithheld: 0, vat: 0,
          penalty: 0, materialsDeduction: 0, certLines: [],
          source: 'goods_receipt', goodsReceiptId: mv.receiptId || null,
          number: mv.number || '',
          description: 'وارد مخزن: ' + mat.name + ' — ' + mv.qty + ' ' + mat.unit +
            ' في ' + locationLabel(state, mv.locationId)
        };
      } else {
        mv.supplierId = null; mv.billingId = null;
      }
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
        const overall = stockBalance(state, mv.materialId);
        mv.unitPrice = overall.avgCost;
        mv.amount = money(mv.qty * overall.avgCost);
      }
    }
    mv.note = String(mv.note || '').trim();
    mv.responsible = String(mv.responsible || '').trim();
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
      lines.push({ code, account: chartName(code), debit: money(debit), credit: money(credit) });
    };
    let description = '';
    if (mv.kind === 'issue') {
      add('5010', mv.amount, 0); add('1160', 0, mv.amount);
      description = 'صرف مواد على مشروع' + (pr ? ' «' + pr.name + '»' : '');
    } else if (mv.kind === 'return') {
      add('1160', mv.amount, 0); add('5010', 0, mv.amount);
      description = 'مرتجع مواد من مشروع' + (pr ? ' «' + pr.name + '»' : '');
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
        qty
      };
      if (opts.priced) {
        const price = Number(l.unitPrice);
        if (!Number.isFinite(price) || price < 0)
          return { error: 'سعر وحدة بند «' + line.description + '» مش صحيح' };
        line.unitPrice = money(price);
        line.total = money(qty * line.unitPrice);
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
    item.note = String(item.note || '').trim();
    item.requestedBy = String(item.requestedBy || '').trim();
    return { item };
  }

  function validateQuotation(state, raw) {
    const item = Object.assign({}, raw || {});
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
    item.total = docLinesTotal(item.lines);
    item.deliveryDays = Math.max(0, Math.round(Number(item.deliveryDays) || 0));
    item.note = String(item.note || '').trim();
    return { item };
  }
  const quotationTotal = (q) => money(q && q.total != null ? q.total : docLinesTotal(q && q.lines));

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
    const lines = (order.lines || []).map(l => {
      const key = l.materialId || normSearch(l.description);
      const receivedQty = Math.min(qtyRound(receivedByKey[key] || 0), qtyRound(l.qty));
      return Object.assign({}, l, {
        receivedQty, remainingQty: qtyRound(qtyRound(l.qty) - receivedQty)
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
      remainingValue: money(Math.max(0, orderedValue - fromPiasters(receivedValue)))
    };
  }

  /* إذن استلام: يرحّل وارد المخزن فعليًا وينشئ مستحق المورد في
   * خطوة واحدة مترابطة. الكمية المستلمة تراكميًا لا تعدّي أمر
   * التوريد. يرجع {receipt, moves, billing} أو {error}. */
  function prepareGoodsReceipt(state, raw) {
    const data = raw || {};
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
    for (const ol of status.lines) {
      const key = ol.materialId || normSearch(ol.description);
      const want = wantByKey[ol.materialId] || 0;
      if (want > ol.remainingQty + 0.0005)
        return { error: 'استلام «' + ol.description + '» ' + want + ' ' + (ol.unit || '') +
          ' أكبر من الباقي في أمر التوريد (' + ol.remainingQty + ' ' + (ol.unit || '') +
          ' من أصل ' + ol.qty + ' واستلم ' + ol.receivedQty + ') — راجع الكمية' };
      delete wantByKey[ol.materialId];
    }
    const extra = Object.keys(wantByKey).filter(k => wantByKey[k] > 0);
    if (extra.length) {
      const mat = byId(state.materials, extra[0]);
      return { error: 'صنف «' + ((mat && mat.name) || '') + '» مش موجود في أمر التوريد ده — الاستلام لازم يكون من بنود الأمر بس' };
    }
    const total = docLinesTotal(cleaned.lines);
    if (!(total > 0)) return { error: 'قيمة الاستلام صفر — اكتب أسعار البنود عشان مستحق المورد يتسجل صح' };
    const sup = byId(state.parties, order.supplierId);
    const receipt = {
      id: data.id || null, date, orderId: order.id,
      supplierId: order.supplierId, projectId: order.projectId || null,
      locationId, lines: cleaned.lines, total,
      dueDate: data.dueDate && isDateStr(String(data.dueDate).slice(0, 10))
        ? String(data.dueDate).slice(0, 10) : null,
      billingId: data.billingId || null,
      note: String(data.note || '').trim(),
      receivedBy: String(data.receivedBy || '').trim()
    };
    const billing = {
      id: receipt.billingId, kind: 'supplier_invoice',
      partyId: order.supplierId, projectId: null, date,
      dueDate: receipt.dueDate, gross: total, net: total,
      retention: 0, retentionPct: 0, taxWithheld: 0, vat: 0,
      penalty: 0, materialsDeduction: 0, certLines: [],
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
      if (b.kind !== 'client_cert' || b.status === 'rejected' || b.archived) continue;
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
      if (b.kind === 'client_cert' || b.status === 'rejected' || b.archived) continue;
      const rem = billingRemaining(state, b);
      if (!(rem > 0)) continue;
      addOut(rem, b.dueDate || null);
      owedByParty[b.partyId] = (owedByParty[b.partyId] || 0) + toPiasters(rem);
    }
    const openChecks = (state.checks || []).filter(c =>
      !['cleared', 'bounced', 'cancelled', 'paid', 'cashed'].includes(c.status || 'pending') &&
      !isPosted(state, 'check', c.id));
    for (const c of openChecks) {
      const amt = toPiasters(c.amount);
      if (!(amt > 0)) continue;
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
        materialsCost: s.materialsCost, cashPaid: s.paid,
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


  /* ---------- v16: بنود الخطة والموازنة قابلة للتعديل ----------
   * البند يتعدل مبلغه/اسمه/ملحوظاته أي وقت (يزوّد أو يقلل)، وكل
   * الأرقام المرتبطة (إجمالي الخطة، الفرق، نسبة الصرف، الربح
   * المتوقع، لوحة المتابعة) بتتحسب من نفس مصدر budgets فتتحدث
   * فورًا. الحذف مسموح بس لو مفيش صرف فعلي على بند المشروع ده. */
  function budgetActualByCategory(state, projectId) {
    const out = {};
    for (const tx of activeTx(state)) {
      if (tx.kind !== 'payment') continue;
      for (const al of tx.allocations || []) {
        if (al.projectId !== projectId) continue;
        const c = al.category || tx.category || 'أخرى';
        out[c] = (out[c] || 0) + toPiasters(al.amount);
      }
    }
    for (const k of Object.keys(out)) out[k] = fromPiasters(out[k]);
    return out;
  }
  function validateBudgetItem(state, item) {
    item = item || {};
    if (!item.projectId || !byId(state.projects, item.projectId))
      return 'اختار المشروع اللي البند ده تبعه الأول';
    if (!String(item.category || '').trim())
      return 'اختار بند الخطة (مواد بناء، أجور عمال، ...)';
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
    let totPlan = 0, totAct = 0;
    const lines = cats.map(c => {
      const plan = rows.filter(r => r.category === c)
        .reduce((s, r) => s + toPiasters(r.planned), 0);
      const act = toPiasters(actualByCat[c] || 0);
      totPlan += plan; totAct += act;
      return { category: c, planned: fromPiasters(plan), actual: fromPiasters(act),
        diff: fromPiasters(plan - act),
        pct: plan ? Math.min(100, Math.round(act / plan * 100)) : 0 };
    });
    return { lines, totalPlanned: fromPiasters(totPlan),
      totalActual: fromPiasters(totAct), totalDiff: fromPiasters(totPlan - totAct) };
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
    let wages = 0, laborAdvances = 0;
    for (const r of rows) {
      wages += toPiasters(laborGross(r));
      laborAdvances += toPiasters(r.advances || 0);
    }
    return { days: rows.length, wages: fromPiasters(wages),
      laborAdvances: fromPiasters(laborAdvances),
      netWages: fromPiasters(wages - laborAdvances),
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
    { id: 'edit', label: 'تعديل' }, { id: 'delete', label: 'مسح' }
  ];
  function normalizePermissions(input, defaults) {
    const src = input && typeof input === 'object' ? input : {};
    const out = {};
    for (const sec of PERMISSION_SECTIONS) {
      const raw = src[sec.id];
      const dflt = defaults && defaults[sec.id] ? defaults[sec.id] : null;
      let p;
      if (raw === 'stopped' || raw === false) p = { view: false, create: false, edit: false, delete: false };
      else if (raw && typeof raw === 'object') p = {
        view: !!raw.view, create: !!raw.create, edit: !!raw.edit, delete: !!raw.delete
      };
      else if (dflt) p = { view: !!dflt.view, create: !!dflt.create, edit: !!dflt.edit, delete: !!dflt.delete };
      else p = { view: true, create: false, edit: false, delete: false };
      if (p.create || p.edit || p.delete) p.view = true;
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
   * {adminOnly:true} أو null لأكشن مش محتاج صلاحية قسم. */
  function actionPermissions(action, data, exists) {
    data = data || {};
    const item = data.item || data.tx || {};
    const op = exists ? 'edit' : 'create';
    const partySection = { client: 'clients', supplier: 'suppliers',
      contractor: 'contractors', employee: 'employees', worker: 'workers' };
    switch (action) {
      case 'saveVoucher': case 'saveTransfer': return [['vouchers', op]];
      case 'cancelVoucher': return [['vouchers', 'delete']];
      case 'saveAccount': return [['accounts', op]];
      case 'saveParty': return [[partySection[item.kind] || 'clients', op]];
      case 'saveProject': case 'saveBudget': case 'saveBoqItem':
      case 'saveChangeOrder': return [['projects', op]];
      case 'deleteBudget': case 'deleteBoqItem': case 'deleteChangeOrder':
        return [['projects', 'delete']];
      case 'saveBilling': return [['billings', op]];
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
      case 'saveCashCount': return [['treasury', 'create']];
      case 'saveMaterial': case 'saveStockMove': return [['warehouse', op]];
      case 'savePurchaseRequest': case 'saveQuotation':
      case 'createPurchaseOrder': case 'saveGoodsReceipt':
        return [['purchasing', op]];
      case 'purchaseRequestStatus': case 'selectQuotation':
        return [['purchasing', 'edit']];
      case 'cancelPurchaseOrder': return [['purchasing', 'delete']];
      case 'addAttachment': return [['reports', 'create']];
      case 'deleteAttachment': return [['reports', 'delete']];
      case 'closePeriod': case 'openPeriod': return [['accountant', 'edit']];
      case 'saveOpeningEntry': return [['accountant', op]];
      case 'deleteOpeningEntry': return [['accountant', 'delete']];
      case 'archiveItem': return [[tablePermissionSection(data.table), 'edit']];
      case 'deleteItem': return [[tablePermissionSection(data.table), 'delete']];
      case 'importParties': {
        const section = partySection[data.kind] || 'clients';
        return data.duplicateMode === 'update'
          ? [[section, 'create'], [section, 'edit']]
          : [[section, 'create']];
      }
      case 'recordExport': {
        const section = String(data.section || 'settings');
        return section === 'settings'
          ? [['settings', 'create']]
          : [[section, 'view']];
      }
      case 'exportBackup': case 'exportEncryptedBackup': case 'manualBackup':
        return [['settings', 'create']];
      case 'saveSettings': return [['settings', 'edit']];
      case 'setupPasswords': case 'changePasswords': case 'wipeAll':
      case 'importBackup': case 'seedDemo': case 'saveUser': case 'deleteUser':
        return { adminOnly: true };
      default: return null;
    }
  }
  function tablePermissionSection(table) {
    return ({ parties: 'clients', projects: 'projects', billings: 'billings',
      materials: 'warehouse', accounts: 'accounts', checks: 'checks',
      advances: 'advances', labor: 'labor', guarantees: 'guarantees',
      recurring: 'recurring', budgets: 'projects' })[table] || 'settings';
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

  return {
    fmt, money, toPiasters, fromPiasters, byId,
    accountBalance, accountMovements, totalLiquidity,
    partyBalance, projectSummary, statementFor, projectCodeOf,
    statementProjectTotals, statementPartyTotals,
    filterStatementByProject, filterStatementByParty,
    STATEMENT_PRESETS, statementPeriodRange, accountStatement,
    totalsByPeriod, bankMovement, periodKey,
    overdueClients, obligations, aging, canSpend,
    DENOMINATIONS, countCash,
    CHART, buildJournal, journalBalanced, trialBalance, validateVoucher,
    BACKUP_VERSION, localDate, addDays, isDateStr,
    settledValue, isSettledAdvance, billingNetOf, billingPaid, billingRemaining,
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
    retentionAmountOf, retentionSummary, buildRetentionRelease,
    subcontractorGross, subcontractorStatement, prepareBilling,
    buildBillingJournal, accountantJournal,
    CURRENCIES, currencyCodeOf, currencyLabel, isEgpAccount,
    liquidityByCurrency, lineEgpAmount, txEgpTotal, convertedLiquidity,
    ATTACHMENT_ENTITY_TYPES, ATTACHMENT_MAX_BYTES, ATTACHMENT_MAX_BYTES_BROWSER,
    ATTACHMENT_MIMES, validateAttachmentMeta, attachmentsFor,
    AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS, makeAuditEntry, filterAuditLog,
    closedThroughOf, isDateClosed, periodCloseError,
    buildReversalEntry, validateOpeningEntry, openingJournalEntries, accountLedger,
    BACKUP_SCHEDULE_MODES, backupScheduleOf, scheduledBackupDue, backupStaleAlert,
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
    budgetActualByCategory, validateBudgetItem, budgetDeleteError, budgetPlanSummary,
    partyRelatedProjectIds, projectsForParty, billingsForParty,
    PLACE_TYPES, WALLET_METHODS, isInstaAccount, accountPlace,
    methodsForPlace, accountsForPlace, defaultMethodForPlace,
    projectRelatedPartyIds, partiesForProject, txMatchesScope,
    scopedTxTotals, billingsInScope, workerSummary, workersForProject,
    UI_ZOOM_LEVELS, normalizeUiZoom, stepUiZoom,
    PERMISSION_SECTIONS, PERMISSION_ACTIONS, normalizePermissions,
    defaultUserPermissions, userCan, permissionError, actionPermissions,
    tablePermissionSection, sectionLabel, permissionActionLabel,
    UI_FONTS, normalizeUiFont, normalizeUiLang,
    DEFAULT_DELIVERY_ALERT_DAYS, normalizeDeliveryAlertDays,
    deliveryAlertDaysOf, projectDeliveryInfo, projectDeliveryAlerts
  };
});
