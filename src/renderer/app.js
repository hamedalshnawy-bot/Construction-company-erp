'use strict';
/* ============================================================
   «بناء» — واجهة إدارة شركات المقاولات (Electron renderer)
   عربي RTL، سهلة لغير المحاسب. Vanilla JS بدون مكتبات.
   العقد: window.api.call(action, data) => Promise
   المنطق المشترك: window.Logic من ../shared/logic.js
   ============================================================ */

/* م8: مساعدات نقية من ui-helpers.js (بيتحمّل قبل app.js)؛ كل دالة
 * ليها بديل احتياطي مطابق تحت لو الملف غاب، فمفيش كسر مفاجئ. */
const ErpUi=(typeof window!=='undefined'&&window.ErpUi)||null;

/* ---------- أيقونات خطية SVG (نفس أسلوب الصورة المرجعية) ---------- */
const P = {
  home:'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M9.5 20v-5h5v5',
  building:'M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M15 9h3a2 2 0 0 1 2 2v10M3 21h18M8 7h2m-2 4h2m-2 4h2m4-8h0m0 4h0m0 4h0',
  vault:'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM12 15a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 8.5V10m0 3v1.5M8.5 12H10m4 0h1.5',
  users:'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5M16.5 4.6a3.5 3.5 0 0 1 0 6.3M18.6 15.4c1.6.7 2.6 2.2 3 4.6',
  truck:'M2.5 6h11v10h-11zM13.5 10h4l3.5 3.5V16h-7.5M6 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17.5h7',
  helmet:'M4 16a8 8 0 0 1 6-7.8V6a2 2 0 0 1 4 0v2.2A8 8 0 0 1 20 16M2.5 16h19v2.5h-19z',
  chart:'M4 20V10m6 10V4m6 16v-8m4 8H2',
  gear:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z',
  wallet:'M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2M3 7v11a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zM16.5 14.5h.01',
  handUp:'M3 15.5 8 13l3 2 4.5-4.5M15.5 7v3.5H12M4 20h16M7 17.5c1.5 1.8 4 2.7 6.5 2.2 2-.4 3.6-1.6 4.5-3.2',
  handDown:'M21 8.5 16 11l-3-2-4.5 4.5M8.5 17v-3.5H12M4 4h16M17 6.5C15.5 4.7 13 3.8 10.5 4.3 8.5 4.7 6.9 5.9 6 7.5',
  down:'M12 3v12m0 0 5-5m-5 5-5-5M4 19h16',
  up:'M12 15V3m0 0 5 5m-5-5L7 8M4 21h16',
  swap:'M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7',
  doc:'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5m-5 4h5',
  check:'M3 7h18v10H3zM3 10h18M7 14.5h4',
  clock:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
  sheet:'M5 3h14v18H5zM5 8h14M5 13h14M5 18h14M12 8v13',
  calc:'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 15.5h.01M12 15.5h.01M15 15.5h.01M9 19h.01M12 19h.01M15 19h.01',
  bank:'M3 9.5 12 4l9 5.5M5 10v8m4.5-8v8m5-8v8M19 10v8M3 20.5h18M3 17.5h18',
  phone:'M7 2.5h10v19H7zM11 18.5h2',
  cash:'M2.5 7h19v10h-19zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM5.5 10h.01M18.5 14h.01',
  pin:'M12 21s-6.5-5.4-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21zM12 13a2.6 2.6 0 1 0 0-5.2A2.6 2.6 0 0 0 12 13z',
  search:'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  bell:'M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15zM10 21a2.2 2.2 0 0 0 4 0',
  lock:'M6 11V8a6 6 0 0 1 12 0v3M5 11h14v10H5zM12 15.5v2',
  cal:'M4 6h16v15H4zM4 10.5h16M8 3v4m8-4v4',
  print:'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z',
  download:'M12 3v11m0 0 4.5-4.5M12 14 7.5 9.5M4 19h16',
  plus:'M12 5v14M5 12h14',
  alert:'M12 3 2.5 20h19zM12 10v4.5m0 3h.01',
  shield:'M12 3l7 2.5V11c0 4.8-3 8.4-7 10-4-1.6-7-5.2-7-10V5.5zM9 11.5l2.2 2.2L15.5 9',
  repeat:'M17 3.5 20.5 7 17 10.5M20.5 7H8a4.5 4.5 0 0 0-4.5 4.5M7 20.5 3.5 17 7 13.5M3.5 17H16a4.5 4.5 0 0 0 4.5-4.5',
  users2:'M8 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-2a4 4 0 0 1 3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  brief:'M3 8h18v12H3zM9 8V5a3 3 0 0 1 3-3h0a3 3 0 0 1 3 3v3M3 13h18',
  scale:'M12 3v18M6 21h12M12 6H5m7 0h7M5 6l-2.5 6a3.5 3.5 0 0 0 5 0zM19 6l-2.5 6a3.5 3.5 0 0 0 5 0z',
  crane:'M6 21V5M6 5h13M6 8.5 12 5m-6 3.5h4M17 5v5m0 0h3v3h-3zM3 21h7M6 12l3 3m-3 0 3-3m-3 6 3 3m-3 0 3-3',
  logo:'M4 21V10l5-3v14M9 21V4l6 3v14M15 21V9l5 2.5V21M2.5 21h19M11.5 8h.01M11.5 12h.01M11.5 16h.01M6.5 12h.01M6.5 16h.01',
  owner:'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM4 21c1-4 4.2-6 8-6s7 2 8 6',
  labor:'M5 21v-6a7 7 0 0 1 14 0v6M2.5 21h19M12 8V4.5M8.5 5.5h7',
  advance:'M12 3v18M16.5 6.5c-.8-1.2-2.4-2-4.5-2-2.8 0-4.5 1.6-4.5 3.7 0 5 9.5 2.6 9.5 7.1 0 2.1-2 3.7-5 3.7-2.3 0-4-1-4.8-2.4',
  box:'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8',
  cart:'M3 4h2l2.5 12h11L21 8H6M9 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM18 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  gauge:'M4 14a8 8 0 1 1 16 0M12 14l4-5M4 18h16'
};
function icon(name, cls){
  return '<svg class="ic '+safeCls(cls)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+esc(P[name]||P.doc)+'"/></svg>';
}
function craneArt(){
  return '<svg viewBox="0 0 260 128" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">'
    +'<path d="M70 124V22M70 22h150M70 40 128 22M70 40h44M196 22v34m0 0h16v14h-16zM40 124h64"/>'
    +'<path d="M70 52l16 16m-16 0 16-16m-16 34 16 16m-16 0 16-16M128 22v18M220 22l-24 18"/>'
    +'<path d="M150 124V74h56v50M150 90h56M150 107h56M168 74v50M188 74v50" opacity=".65"/></svg>';
}
/* رسم رأس كارت المشروع: مبنى تحت الإنشاء ورافعة بتدرجات سماوية (SVG محلي) */
let _svgSeq = 0;
function projectArt(seed){
  const n = ++_svgSeq, v = Math.abs(seed||0) % 3;
  const skies = [['#a9d8f5','#e6f4fd'],['#bfe3f7','#f2f9fe'],['#9fd0f2','#e2f1fc']][v];
  const bld = v===1
    ? '<rect x="150" y="86" width="170" height="94" fill="#eef3f8"/><rect x="150" y="86" width="170" height="14" fill="#c9d8e8"/>'
      +'<rect x="168" y="112" width="34" height="40" fill="#7fb6dd"/><rect x="216" y="112" width="34" height="40" fill="#9ccbe9"/><rect x="264" y="112" width="34" height="40" fill="#7fb6dd"/>'
      +'<path d="M140 86 235 52l95 34z" fill="#8aa5bd"/>'
    : '<rect x="170" y="70" width="150" height="110" fill="#dfe9f2"/>'
      +[0,1,2,3].map(i=>'<rect x="170" y="'+(70+i*27)+'" width="150" height="7" fill="#a9bfd4"/>').join('')
      +[0,1,2,3].map(i=>'<rect x="'+(186+i*36)+'" y="70" width="7" height="110" fill="#b8cadd"/>').join('')
      +'<rect x="170" y="52" width="150" height="8" fill="#93aec9"/><rect x="196" y="34" width="7" height="26" fill="#93aec9"/><rect x="286" y="34" width="7" height="26" fill="#93aec9"/>';
  return '<svg viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">'
    +'<defs><linearGradient id="sky'+n+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+esc(skies[0])+'"/><stop offset="1" stop-color="'+esc(skies[1])+'"/></linearGradient></defs>'
    +'<rect width="400" height="180" fill="url(#sky'+n+')"/>'
    +'<ellipse cx="70" cy="38" rx="42" ry="13" fill="#ffffff" opacity=".85"/><ellipse cx="330" cy="26" rx="52" ry="14" fill="#ffffff" opacity=".7"/>'
    +'<rect x="0" y="158" width="400" height="22" fill="#cfe0ee"/>'
    +'<g stroke="#e8930c" stroke-width="4" stroke-linecap="round"><path d="M96 164V30M96 30h190M96 52l74-22M96 52h52M258 30v42" fill="none"/>'
    +'<path d="M96 66l18 18m-18 0 18-18m-18 38 18 18m-18 0 18-18m-18 38 18 18" fill="none" stroke-width="3"/></g>'
    +'<rect x="246" y="72" width="24" height="18" fill="#b45309"/>'
    + bld
    +'<rect x="30" y="112" width="74" height="52" fill="#e8eff6"/><rect x="30" y="112" width="74" height="8" fill="#b8cadd"/>'
    +'<rect x="42" y="128" width="18" height="22" fill="#9ccbe9"/><rect x="70" y="128" width="18" height="22" fill="#7fb6dd"/>'
    +'</svg>';
}

/* ---------- حالة التطبيق ---------- */
let S = null;                 // state من الـmain process
let view = { name:'home', params:{} };
let navStack = [];
let loggedIn = false;
let idleTimer = null;
let editingUserId = null;
let PENDING_API_CALLS = 0;
let LAST_API_RESULT = null;
let CURRENT_SUBMIT_FORM = null;
const SAVED_FORM_KEYS = new Set();
const SUBMIT_LOCKS = new WeakMap();
const ACTIVE_SAVE_CALLS = new Map();
const LIST_FORM_OPEN = new Set(); /* v26: القوائم أولًا، وفورم الإضافة يفتح بزر واضح */
let CLOSE_SAVE_ACTIVE = false;
let CLOSE_PROMPT_OPEN = false;
const L = () => window.Logic || {};

const $  = (sel, el) => (el||document).querySelector(sel);
const $$ = (sel, el) => Array.from((el||document).querySelectorAll(sel));
const esc = (ErpUi&&ErpUi.esc)
  || (s => String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
const num = (ErpUi&&ErpUi.num)
  || (v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; });
const uid = p => (p||'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2,8);
const todayISO = (ErpUi&&ErpUi.todayISO)
  || (() => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); });
const thisMonth = (ErpUi&&ErpUi.thisMonth) || (() => todayISO().slice(0,7));
const thisYear  = (ErpUi&&ErpUi.thisYear) || (() => todayISO().slice(0,4));

function fmt(n){
  n = num(n);
  if (typeof L().fmt === 'function'){ try { return String(L().fmt(n)); } catch(e){} }
  const neg = n < 0; n = Math.abs(n);
  const s = n.toLocaleString('en-US',{minimumFractionDigits:(n%1?2:0),maximumFractionDigits:2});
  return (neg?'-':'') + s;
}
const money = n => '<span class="num">'+fmt(n)+'</span> '+(typeof uiLang==='function'&&uiLang()==='en'?'EGP':'جنيه');
/* العدّادات أعداد صحيحة دائمًا: 3 مش 3.00 — في ui-helpers (م8) */
const fmtCount=(ErpUi&&ErpUi.fmtCount)||function(n){
  const v=Math.round(num(n));
  return v.toLocaleString('en-US',{maximumFractionDigits:0});
};
/* النسب للعرض بس: رقم معقول بحد أقصى رقم عشري واحد، من غير .00 */
const fmtPct=(ErpUi&&ErpUi.fmtPct)||function(n){
  const v=num(n);
  if(!isFinite(v)) return '0';
  const rounded=Math.round(v*10)/10;
  return rounded.toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:1});
};
const moneyPlain = n => fmt(n)+' '+(typeof uiLang==='function'&&uiLang()==='en'?'EGP':'جنيه');
function fmtDate(iso){
  if(!iso) return '—';
  const d = new Date(iso+'T00:00:00');
  if(isNaN(d)) return esc(iso);
  return d.toLocaleDateString((typeof uiLang==='function'&&uiLang()==='en')?'en-GB':'ar-EG-u-nu-latn',{day:'numeric',month:'long',year:'numeric'});
}
function fmtDateShort(iso){
  if(!iso) return '—';
  const p = String(iso).slice(0,10).split('-');
  return p.length===3 ? p[2]+' / '+p[1]+' / '+p[0] : esc(iso);
}
const daysBetween=(ErpUi&&ErpUi.daysBetween)
  ||function(a,b){ return Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000); };

/* ---------- ثوابت عربية ---------- */
const PARTY_KINDS = { client:'عميل', supplier:'مورد', contractor:'مقاول', employee:'موظف', worker:'عامل', other:'جهة أخرى' };
const ACCOUNT_TYPES = { cash:'خزينة كاش', bank:'حساب بنك', wallet:'محفظة موبايل', check:'شيكات' };
const WALLET_PROVIDERS = ['InstaPay','فودافون كاش','أورانج كاش','اتصالات كاش','WE Pay'];
const METHODS = ['كاش','تحويل بنكي','InstaPay','فودافون كاش','أورانج كاش','اتصالات كاش','WE Pay','شيك'];
const PAY_CATEGORIES = ['دفعة تحت الحساب','مواد بناء','أجور عمال','مرتبات وأجور','مقاولين باطن','معدات وإيجارات معدات','نقل ومحروقات','إيجارات','إيجار مقر','شاي وقهوة','ضرائب ورسوم','سداد ضرائب مستحقة','مصروفات إدارية','صيانة','مصروفات أخرى','أخرى'];
const REC_CATEGORIES = ['مستخلص','دفعة مقدمة','دفعة تحت الحساب','بيع مواد','إيرادات أخرى','أخرى'];
const BILLING_KINDS = { client_cert:'مستخلص عميل', contractor_cert:'مستخلص مقاول باطن', supplier_invoice:'فاتورة مورد' };
const CHECK_STATUS = { pending:'لسه ما اتصرفش', issued:'لسه ما اتصرفش', deposited:'اتودع في البنك', under_collection:'تحت التحصيل', cleared:'اتصرف خلاص', paid:'اتصرف خلاص', cashed:'اتصرف خلاص', bounced:'رجع (بدون رصيد)', cancelled:'ملغي' };
const checkIsOpen = c => !['cleared','bounced','cancelled','paid','cashed'].includes(c.status||'pending');
const BILLING_STATUS = { open:'لسه مفتوح', partial:'اتدفع جزء', paid:'اتدفع كله' };
const PROJECT_STATUS = { active:'قيد التنفيذ', running:'قيد التنفيذ', finishing:'في مرحلة التشطيب',
  paused:'متوقف مؤقتًا', stopped:'متوقف مؤقتًا', done:'منتهي', finished:'منتهي', new:'لسه بيبدأ' };

/* ---------- بحث في البيانات ---------- */
const accounts  = () => (S && S.accounts)  || [];
const parties   = () => (S && S.parties)   || [];
const projects  = () => (S && S.projects)  || [];
const txs       = () => ((S && S.transactions) || []).filter(t=>!t.cancelled);
const allTxs    = () => (S && S.transactions) || [];
const checks    = () => (S && S.checks)    || [];
const billings  = () => (S && S.billings)  || [];
const budgets   = () => (S && S.budgets)   || [];
const advances  = () => (S && S.advances)  || [];
const guarantees= () => (S && S.guarantees)|| [];
const recurring = () => (S && S.recurring) || [];
const laborRows = () => (S && S.labor)     || [];
const cashCounts= () => (S && S.cashCounts)|| [];
const boqItems  = () => (S && S.boqItems)  || [];
const changeOrders = () => (S && S.changeOrders) || [];
const retentionReleases = () => (S && S.retentionReleases) || [];
const journal   = () => (S && S.journal)   || [];
const attachments = () => (S && S.attachments) || [];
const auditLog  = () => (S && S.auditLog)  || [];
const openingEntries = () => (S && S.openingEntries) || [];
const chartAccounts = () => (S && S.chartAccounts) || [];
const manualEntries = () => (S && S.manualEntries) || [];
/* بنود مصروفات حرة (v23): الجاهزة + أي بند ضافه حامد في خطة أو سند */
function payCategories(){
  const set=new Set(PAY_CATEGORIES);
  budgets().forEach(b=>{ if(b.category) set.add(String(b.category).trim()); });
  allTxs().forEach(t=>{ if(t.category) set.add(String(t.category).trim());
    (t.allocations||[]).forEach(al=>{ if(al.category) set.add(String(al.category).trim()); }); });
  recurring().forEach(r=>{ if(r.category) set.add(String(r.category).trim()); });
  return [...set].filter(Boolean);
}
function effectiveChartUi(){
  return (typeof L().effectiveChart==='function')?L().effectiveChart(S):(L().CHART||[]);
}
const settings  = () => (S && S.settings)  || {};
const taxRates  = () => settings().taxRates || { vat:14, schedule:8, withholding:1 };

/* ---------- مستخدمون وصلاحيات وخط ولغة (v18) ---------- */
const currentUser = () => settings().currentUser || null;
const isAdmin = () => { const u=currentUser(); return !u || u.role==='admin'; };
function can(section,op){
  const u=currentUser();
  if(!u||u.role==='admin') return true;
  if(typeof L().userCan==='function') return L().userCan(u,section,op||'view');
  const p=(u.permissions||{})[section];
  return !!(p&&p[op||'view']);
}
const canExport = section => can(section,'export');
const canPrint = section => can(section,'print');
function printButtonHtml(section,label,cls){
  if(!canPrint(section)) return '';
  return '<button class="btn blue '+safeClassToken(cls||'small-btn')+' no-print" data-act="print">'+icon('print')+' '+esc(label||'طباعة')+'</button>';
}
function printVoucherButtonHtml(t,cls,label){
  const section=(t&&(t.kind==='owner_in'||t.kind==='owner_out'))?'owner':'vouchers';
  if(!canPrint(section)) return '';
  return '<button class="btn navy '+safeClassToken(cls||'small-btn')+' no-print" data-act="print-voucher" data-id="'+esc(t.id)+'">'
    +icon('print')+' '+esc(label||'طباعة سند رسمي')+'</button>';
}
function viewSection(name,params){
  params=params||{};
  const map={home:'home',dashboard:'home',projects:'projects',project:'projects',
    accounts:'accounts',account:'accounts',voucher:'vouchers',vouchers:'vouchers',transfer:'vouchers',
    billings:'billings',checks:'checks',dues:'dues',advances:'advances',
    labor:'labor',guarantees:'guarantees',recurring:'recurring',owner:'owner',
    warehouse:'warehouse',purchasing:'purchasing',reports:'reports',movements:'movements',
    treasury:'treasury',accountant:'accountant',settings:'settings',search:'home'};
  if(name==='parties'||name==='party'){
    return ({client:'clients',supplier:'suppliers',contractor:'contractors',
      employee:'employees',worker:'workers'}[params.kind]||'clients');
  }
  return map[name]||'home';
}
function canView(name,params){
  if(name==='settings') return true; /* الخط واللغة وحجم الشاشة تفضيلات شخصية */
  return can(viewSection(name,params),'view');
}
function firstAllowedView(){
  const candidates=[['home',{}],['projects',{}],['accounts',{}],
    ['parties',{kind:'client'}],['billings',{}],['reports',{}],['settings',{}]];
  const found=candidates.find(c=>canView(c[0],c[1]));
  return found?{name:found[0],params:found[1]}:{name:'settings',params:{}};
}
const uiFont = () => (typeof L().normalizeUiFont==='function')
  ? L().normalizeUiFont(settings().uiFont) : (settings().uiFont||'system');
const uiLang = () => (typeof L().normalizeUiLang==='function')
  ? L().normalizeUiLang(settings().uiLang) : (settings().uiLang==='en'?'en':'ar');
/* 26.2.0: وضع مبسط افتراضي + شبكة اختيارية مخفية. NET يُعرّف لاحقًا
 * في قسم الشبكة، فالفحص هنا دفاعي حتى لا يكسر أول رسم. */
const uiMode = () => (typeof L().normalizeUiMode==='function')
  ? L().normalizeUiMode(settings().uiMode)
  : (settings().uiMode==='full'?'full':'simple');
const networkUiEnabled = () => (typeof L().normalizeNetworkUiEnabled==='function')
  ? L().normalizeNetworkUiEnabled(settings().networkUiEnabled)
  : settings().networkUiEnabled===true;
let MORE_NAV_OPEN=false;
function networkExistingSetup(){
  const net=(typeof NET!=='undefined')?NET:null;
  if(!net) return false;
  if(net.mode==='main'||net.mode==='employee') return true;
  if(Math.max(0,Math.round(num(net.outboxPending)))>0) return true;
  if(Math.max(0,Math.round(num(net.outboxConflicts)))>0) return true;
  if(Array.isArray(net.conflicts)&&net.conflicts.length) return true;
  if(Array.isArray(net.devices)&&net.devices.length) return true;
  return false;
}
function networkUiVisible(){ return networkUiEnabled()||networkExistingSetup(); }
function applyUiPrefs(){
  const font=((typeof L().UI_FONTS!=='undefined'?L().UI_FONTS:[]).find(f=>f.id===uiFont())||{});
  if(font.family) document.documentElement.style.setProperty('--app-font',font.family);
  const lang=uiLang();
  document.documentElement.lang=lang;
  document.documentElement.dir=lang==='en'?'ltr':'rtl';
  document.title=lang==='en'?'Binaa — Construction Company Management':'إدارة شركات المقاولات';
  try{
    localStorage.setItem('binaa_ui_font',uiFont());
    localStorage.setItem('binaa_ui_lang',lang);
  }catch(e){}
}
async function setUiPreference(key,value,successMsg){
  const prev=settings()[key];
  if(S){ S.settings=S.settings||{}; S.settings[key]=value; }
  applyUiPrefs();
  const payload={}; payload[key]=value;
  const r=await apiCall('saveSettings',{settings:payload});
  if(r&&r.ok===false){
    if(S&&S.settings) S.settings[key]=prev;
    applyUiPrefs(); render();
    toast(r.error||'ما اتحفظش الاختيار','error');
    return false;
  }
  applyUiPrefs(); render();
  if(successMsg) toast(successMsg,'success');
  return true;
}
function trText(text){
  if(uiLang()!=='en'||typeof text!=='string') return text;
  const dict=window.BinaaI18n||{};
  const exact=dict.exact||{};
  const trimmed=text.trim();
  if(exact[trimmed]) return text.replace(trimmed,exact[trimmed]);
  let out=text;
  (dict.patterns||[]).forEach(pair=>{
    try{ out=out.replace(pair[0],pair[1]); }catch(e){}
  });
  return out;
}
function translateDom(root){
  if(uiLang()!=='en') return;
  const scope=root||document.body;
  if(!scope) return;
  const walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(node=>{
    if(node.parentElement&&/SCRIPT|STYLE|TEXTAREA/.test(node.parentElement.tagName)) return;
    const next=trText(node.nodeValue);
    if(next!==node.nodeValue) node.nodeValue=next;
  });
  $$('[placeholder],[title],[aria-label]',scope).forEach(el=>{
    ['placeholder','title','aria-label'].forEach(attr=>{
      const v=el.getAttribute(attr);
      if(v) el.setAttribute(attr,trText(v));
    });
  });
}

/* ---------- حجم الشاشة (v15): تصغير/تكبير الواجهة كلها زي الكمبيوتر ----------
   النسبة بتتطبق على الأيقونات والكلام والكروت والقوائم فورًا، وبتتحفظ في
   الإعدادات فتفضل بعد الإغلاق والفتح. الطباعة دايمًا 100% (في styles.css). */
const UI_ZOOM_LEVELS = [50,70,80,90,100,110,125,150,200];
function normalizeUiZoom(v){
  if(typeof L().normalizeUiZoom==='function') return L().normalizeUiZoom(v);
  const n=num(v); if(!n) return 100;
  return UI_ZOOM_LEVELS.reduce((b,l)=>Math.abs(l-n)<Math.abs(b-n)?l:b,100);
}
const uiZoom = () => normalizeUiZoom(settings().uiZoom);
let nativeZoomOk=null; /* نسخة الويندوز: تكبير حقيقي من Electron */
function applyUiZoom(pct){
  const z=normalizeUiZoom(pct);
  try{ localStorage.setItem('binaa_ui_zoom',String(z)); }catch(e){}
  $$('.zoom-pct').forEach(el=>{ el.textContent=z+'%'; });
  $$('[data-act="zoom-set"]').forEach(el=>{
    el.classList.toggle('active',num(el.getAttribute('data-zoom'))===z);
  });
  const cssZoom=()=>{
    /* نسخة المتصفح: zoom على الصفحة مع تعويض العرض عشان التخطيط
       يفضل جوه الشاشة من غير تمرير أفقي عند أي نسبة */
    document.documentElement.style.zoom = z===100 ? '' : String(z/100);
    document.documentElement.style.width = z===100 ? '' : (10000/z)+'%';
    if(typeof fitBigNumbers==='function')
      requestAnimationFrame(()=>fitBigNumbers());
  };
  if(nativeZoomOk===false){ cssZoom(); return z; }
  apiCall('setUiZoom',{zoom:z}).then(r=>{
    if(r&&r.ok&&r.nativeZoom){
      nativeZoomOk=true;
      document.documentElement.style.zoom='';
      document.documentElement.style.width='';
    }else{ nativeZoomOk=false; cssZoom(); }
    if(typeof fitBigNumbers==='function')
      requestAnimationFrame(()=>fitBigNumbers());
  }).catch(()=>{ nativeZoomOk=false; cssZoom(); });
  return z;
}
async function setUiZoom(pct){
  const z=normalizeUiZoom(pct);
  if(z===uiZoom()){ applyUiZoom(z); return; }
  const prev=uiZoom();
  if(S){ S.settings=S.settings||{}; S.settings.uiZoom=z; }
  applyUiZoom(z);
  const r=await apiCall('saveSettings',
    {settings:{uiZoom:z}});
  if(r&&r.ok===false){
    if(S&&S.settings) S.settings.uiZoom=prev;
    applyUiZoom(prev);
    toast(r.error||'ما اتحفظش حجم الشاشة','error');
  }else if(S&&S.settings&&num(S.settings.uiZoom)!==z){
    /* الحالة الراجعة من الحفظ هي مصدر الحقيقة */
    applyUiZoom(S.settings.uiZoom);
  }
}
function stepUiZoom(dir){
  const cur=uiZoom();
  const next=(typeof L().stepUiZoom==='function')
    ? L().stepUiZoom(cur,dir)
    : UI_ZOOM_LEVELS[Math.min(UI_ZOOM_LEVELS.length-1,
        Math.max(0,UI_ZOOM_LEVELS.indexOf(cur)+(dir>0?1:-1)))];
  if(next===cur) toast(dir>0?'ده أكبر حجم للشاشة (200%)':'ده أصغر حجم للشاشة (50%)');
  else setUiZoom(next);
}
/* قبل ما البيانات توصل: طبّق آخر حجم محفوظ على الجهاز عشان شاشة الدخول
   نفسها تفتح بالحجم اللي اختاره، وبعدين الإعدادات تأكده في boot */
try{
  const savedZoom=localStorage.getItem('binaa_ui_zoom');
  if(savedZoom) document.documentElement.style.zoom =
    normalizeUiZoom(savedZoom)===100 ? '' : String(normalizeUiZoom(savedZoom)/100);
}catch(e){}
document.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||!loggedIn) return;
  if(e.key==='+'||e.key==='='){ e.preventDefault(); stepUiZoom(1); }
  else if(e.key==='-'||e.key==='_'){ e.preventDefault(); stepUiZoom(-1); }
  else if(e.key==='0'){ e.preventDefault(); setUiZoom(100); }
});

const accountById = id => accounts().find(a=>a.id===id);
const partyById   = id => parties().find(p=>p.id===id);
const projectById = id => projects().find(p=>p.id===id);
const accountName = id => { const a=accountById(id); return a ? a.name : '—'; };
const partyName   = id => { const p=partyById(id); return p ? p.name : '—'; };
/* تكويد الجهات (v10): الكود ثابت لكل جهة (موظف EMP-0001، عميل CLI-0001…) */
const partyCode = p => (p && p.code) ? String(p.code) : '';
const partyJob  = p => (p && (p.jobTitle || ((p.kind==='employee'||p.kind==='worker') ? p.activity : ''))) || '';
/* الأرشفة (v11): المؤرشف يتخفى من الشاشات والقوائم المنسدلة افتراضيًا،
   وبياناته وحركاته وأرصدته محفوظة وتتحسب زي ما هي */
const isArchived = x => !!(x && x.archived===true);
const visibleParties  = show => parties().filter(p=>show||!isArchived(p));
const visibleProjects = show => projects().filter(p=>show||!isArchived(p));
const visibleBillings = show => billings().filter(b=>show||!isArchived(b));
const dropdownParties  = selId => parties().filter(p=>!isArchived(p)||p.id===selId);
const dropdownProjects = selId => projects().filter(p=>!isArchived(p)||p.id===selId);
const archivedCount = list => list.filter(isArchived).length;
function archiveToggleHtml(show,count){
  if(!count && !show) return '';
  return '<button class="tab'+(show?' active':'')+'" data-act="toggle-archived">'
    +(show?'إخفاء المؤرشف':'إظهار المؤرشف ('+fmtCount(count)+')')+'</button>';
}
function canDelete(table,id){
  try{ return typeof L().canHardDelete==='function' && L().canHardDelete(S,table,id); }
  catch(e){ return false; }
}
function tableSection(table,item){
  if(table==='parties') return ({client:'clients',supplier:'suppliers',contractor:'contractors',
    employee:'employees',worker:'workers'}[(item&&item.kind)||'client']||'clients');
  return ({projects:'projects',billings:'billings',materials:'warehouse',
    accounts:'accounts',checks:'checks',advances:'advances',labor:'labor',
    guarantees:'guarantees',recurring:'recurring',budgets:'projects'}[table]||'settings');
}
function archiveButtons(table,item){
  const section=tableSection(table,item);
  let h='';
  if(can(section,'edit')){
    if(isArchived(item))
      h+='<button class="btn white small-btn" data-act="restore-item" data-table="'+esc(table)+'" data-id="'+esc(item.id)+'">استعادة من الأرشيف</button>';
    else
      h+='<button class="btn white small-btn" data-act="archive-item" data-table="'+esc(table)+'" data-id="'+esc(item.id)+'">أرشفة</button>';
  }
  if(can(section,'delete')&&canDelete(table,item.id))
    h+='<button class="btn white small-btn" style="color:var(--red-dark)" data-act="delete-item" data-table="'+esc(table)+'" data-id="'+esc(item.id)+'">حذف نهائي</button>';
  return h;
}
/* فصل العملات (v13): رصيد كل حساب بعملته، وإجمالي الجنيه لوحده */
const CURRENCY_OPTIONS=[['EGP','جنيه مصري'],['USD','دولار أمريكي'],['EUR','يورو'],
  ['SAR','ريال سعودي'],['AED','درهم إماراتي'],['GBP','جنيه إسترليني'],['KWD','دينار كويتي']];
function currencyCodeOf(acc){
  if(typeof L().currencyCodeOf==='function'){ try{ return L().currencyCodeOf(acc); }catch(e){} }
  return (acc&&acc.currency)||'EGP';
}
function currencyLabelOf(code){
  const hit=CURRENCY_OPTIONS.find(c=>c[0]===code);
  return hit?hit[1]:code;
}
const accountCurrencyLabel = acc => currencyLabelOf(currencyCodeOf(acc));
const isEgpAcc = acc => currencyCodeOf(acc)==='EGP';
function moneyCur(amount,acc){
  return '<span class="num">'+fmt(amount)+'</span> '+esc(accountCurrencyLabel(acc));
}
function foreignBalances(){
  if(typeof L().liquidityByCurrency==='function'){
    try{ return L().liquidityByCurrency(S).filter(r=>r.code!=='EGP'); }catch(e){}
  }
  return [];
}
/* ---------- 26.0.6-C: صفحات وحالات وسعر صرف ---------- */
/* م8: PAGE_SIZE/pagerHtml/safeCls في ui-helpers.js (بيتحمّل قبل
 * app.js وErpUi معرّف فوق)؛ البديل الاحتياطي هنا مطابق لو غاب. */
const PAGE_SIZE=(ErpUi&&ErpUi.PAGE_SIZE)||50;
const safeCls=(ErpUi&&ErpUi.safeCls)
  ||(c=>['green','red','amber','blue','gray'].includes(c)?c:'gray');
const safeClassToken=(ErpUi&&ErpUi.safeClassToken)
  ||(c=>{ const s=String(c==null?'':c);
      return /^[a-z][a-z0-9-]*$/.test(s)?s:''; });
const relativeTimeText=(ErpUi&&ErpUi.relativeTimeText)||function(){ return ''; };
let PRINT_EXPAND=false; /* وقت الطباعة/PDF: كل النتائج لا الصفحة */
function pageOf(rows,params,key){
  if(PRINT_EXPAND){
    const all=rows||[];
    return {rows:all,page:1,pages:1,pageSize:Math.max(all.length,1),
      total:all.length,from:all.length?1:0,to:all.length,
      hasPrev:false,hasNext:false};
  }
  const page=params?params[key]:1;
  if(typeof L().paginateRows==='function'){
    try{ return L().paginateRows(rows||[],page,PAGE_SIZE); }catch(e){}
  }
  const all=rows||[], pages=Math.max(1,Math.ceil(all.length/PAGE_SIZE));
  const cur=Math.min(pages,Math.max(1,Math.round(num(page))||1));
  const slice=all.slice((cur-1)*PAGE_SIZE,cur*PAGE_SIZE);
  return {rows:slice,page:cur,pages:pages,pageSize:PAGE_SIZE,
    total:all.length,from:all.length?(cur-1)*PAGE_SIZE+1:0,
    to:(cur-1)*PAGE_SIZE+slice.length,hasPrev:cur>1,hasNext:cur<pages};
}
function pagerHtml(key,pg){
  if(ErpUi&&ErpUi.pagerHtml) return ErpUi.pagerHtml(key,pg);
  if(!pg||pg.total<=pg.pageSize) return '';
  const btnHtml=(page,label,disabled)=>'<button type="button" class="btn white small-btn" data-act="page" data-page-key="'+esc(key)
    +'" data-page="'+fmtCount(page)+'"'+(disabled?' disabled':'')+'>'+esc(label)+'</button>';
  return '<div class="filter-bar no-print pager" style="align-items:center">'
    +btnHtml(1,'الأولى',!pg.hasPrev)+btnHtml(pg.page-1,'السابق',!pg.hasPrev)
    +'<span class="muted">صفحة <b>'+fmtCount(pg.page)+'</b> من <b>'+fmtCount(pg.pages)
    +'</b> — عارض '+fmtCount(pg.from)+'–'+fmtCount(pg.to)+' من '+fmtCount(pg.total)
    +' نتيجة. الإجماليات والفلاتر والتصدير والطباعة على كل النتائج، والصفحة لتخفيف الشاشة بس.</span>'
    +btnHtml(pg.page+1,'التالي',!pg.hasNext)+btnHtml(pg.pages,'الأخيرة',!pg.hasNext)
    +'</div>';
}
/* ---------- ج2 (26.1.2): جلب صفحي getStatePage لشاشتين ثقيلتين ----------
 * تبويبا «القيود التلقائية» و«سجل التدقيق» في وضع المحاسب بس.
 * render() متزامنة: الشاشة ترسم فورًا من الكاش أو من البيانات
 * المحلية S، والجلب غير المتزامن لما يوصل يعيد الرسم مرة واحدة.
 * كاش وحدة لكل جدول: آخر نتيجة + مفتاح الاستعلام (جدول+صفحة+
 * بحث/فلاتر+رقم مراجعة الحالة+طول الجدول المحلي). نفس المفتاح = لا
 * إعادة جلب، فمفيش حلقة رسم/جلب لا نهائية. رقم تسلسلي لكل جدول
 * يرمي أي رد قديم وصل بعد طلب أحدث (سباق بحث سريع). دخول التبويب
 * من تبويب/شاشة تانية يبطل الكاش فيتجاب من جديد. فشل الجلب =
 * رجوع هادئ للعرض المحلي الحالي من S (أوفلاين موظف) بلا كسر،
 * ولا إعادة محاولة إلا بتغيّر المفتاح أو إعادة دخول التبويب.
 * الطباعة (PRINT_EXPAND) محلية دايمًا: كل نتائج الفلتر من S،
 * والتصدير من datasets الحالية كما هو — الصفحة للشاشة بس. */
const STATE_PAGE_CACHE={journal:null,auditLog:null};
const STATE_PAGE_SEQ={journal:0,auditLog:0};
/* 26.2.2: رقم مراجعة حالة الواجهة. أي رد يحمل حالة جديدة، أو
 * كتابة ناجحة، أو تحديث لقطة/مزامنة شبكة يزوّده ويبطل صفحتي
 * القيود والتدقيق حتى لو عدد الصفوف ثابتًا بعد تعديل قيد قائم. */
let STATE_REVISION=0;
function invalidateStatePageCache(){
  STATE_REVISION+=1;
  STATE_PAGE_CACHE.journal=null;
  STATE_PAGE_CACHE.auditLog=null;
  STATE_PAGE_SEQ.journal+=1;
  STATE_PAGE_SEQ.auditLog+=1;
  if(typeof STATE_PAGE_SCHEDULERS!=='undefined'){
    STATE_PAGE_SCHEDULERS.journal.cancel();
    STATE_PAGE_SCHEDULERS.auditLog.cancel();
  }
  return STATE_REVISION;
}
function noteStateUpdated(){ return invalidateStatePageCache(); }
const STATE_PAGE_SEARCH_DEBOUNCE_MS=300;
/* م8 26.1.3: مجدول البحث في ui-helpers، واحتياطي مطابق هنا */
const createDebouncedScheduler=(ErpUi&&ErpUi.createDebouncedScheduler)
  ||function(delayMs){
    let timer=null,seq=0;
    return {
      schedule:function(fn){
        seq+=1; const mySeq=seq;
        if(timer!=null) clearTimeout(timer);
        timer=setTimeout(function(){
          timer=null;
          if(mySeq===seq&&typeof fn==='function') fn(mySeq);
        },Math.max(0,Math.round(Number(delayMs)||0)));
        return mySeq;
      },
      cancel:function(){
        seq+=1;
        if(timer!=null) clearTimeout(timer);
        timer=null;
        return seq;
      },
      currentSeq:function(){ return seq; },
      pending:function(){ return timer!=null; }
    };
  };
const STATE_PAGE_SCHEDULERS={
  journal:createDebouncedScheduler(STATE_PAGE_SEARCH_DEBOUNCE_MS),
  auditLog:createDebouncedScheduler(STATE_PAGE_SEARCH_DEBOUNCE_MS)
};
let STATE_PAGE_COMBO=''; /* آخر تبويب محاسب اترسم، لكشف الدخول */
function statePageRequest(table,params){
  params=params||{};
  if(table==='journal'){
    return {page:Math.max(1,Math.round(num(params.journalPage))||1),
      query:{search:String(params.journalQ||'').trim(),
        from:'',to:'',action:'',entityType:''}};
  }
  const f=params.audit||{};
  return {page:Math.max(1,Math.round(num(params.auditPage))||1),
    query:{search:String(f.q||'').trim(),from:f.from||'',to:f.to||'',
      action:f.action||'',entityType:f.entityType||''}};
}
function statePageKey(table,req){
  const localLen=table==='journal'?journal().length:auditLog().length;
  return JSON.stringify([table,req.page,req.query,STATE_REVISION,localLen]);
}
/* يرجع كاش الجدول الحالي {key,loading?,result?,failed?} أو null
 * وقت الطباعة. بيبدأ الجلب لو المفتاح جديد، ومش بيكرره لنفسه. */
function ensureStatePage(table,params){
  if(PRINT_EXPAND) return null;
  const req=statePageRequest(table,params);
  const key=statePageKey(table,req);
  const cache=STATE_PAGE_CACHE[table];
  if(cache&&cache.key===key) return cache;
  const searchChanged=!!cache&&cache.req&&
    String(cache.req.query.search||'')!==String(req.query.search||'');
  const seq=++STATE_PAGE_SEQ[table];
  /* أثناء مهلة البحث نحتفظ بآخر نتيجة ظاهرة مع loading، ولا
   * نطلق طلبًا لكل حرف؛ أي كتابة أحدث تلغي المؤقت وتزيد seq
   * فيُتجاهل أي رد أقدم حتى لو كان طلبًا بدأ فعلًا. */
  STATE_PAGE_CACHE[table]={key:key,req:req,loading:true,
    result:searchChanged&&cache?cache.result:undefined,
    debouncing:searchChanged};
  const fetchNow=()=>{
    if(STATE_PAGE_SEQ[table]!==seq) return;
    if(STATE_PAGE_CACHE[table])
      STATE_PAGE_CACHE[table].debouncing=false;
    apiCall('getStatePage',{table:table,page:req.page,pageSize:50,
      query:req.query}).then(r=>{
      if(STATE_PAGE_SEQ[table]!==seq) return; /* رد قديم: ارميه */
      if(r&&r.ok!==false&&Array.isArray(r.rows))
        STATE_PAGE_CACHE[table]={key:key,req:req,result:r};
      else
        STATE_PAGE_CACHE[table]={key:key,req:req,failed:true,
          error:(r&&r.error)||''};
      const tabNow=(view.params&&view.params.tab)||'chart';
      const wantTab=table==='journal'?'journal':'audit';
      if(!loggedIn||view.name!=='accountant'||tabNow!==wantTab
          ||PRINT_EXPAND||networkModalOpenAny()) return;
      rerenderPreservingFocus();
    }).catch(()=>{
      if(STATE_PAGE_SEQ[table]!==seq) return;
      STATE_PAGE_CACHE[table]={key:key,req:req,failed:true,error:''};
      const tabNow=(view.params&&view.params.tab)||'chart';
      const wantTab=table==='journal'?'journal':'audit';
      if(loggedIn&&view.name==='accountant'&&tabNow===wantTab
          &&!PRINT_EXPAND&&!networkModalOpenAny())
        rerenderPreservingFocus();
    });
  };
  if(searchChanged) STATE_PAGE_SCHEDULERS[table].schedule(fetchNow);
  else {
    STATE_PAGE_SCHEDULERS[table].cancel();
    fetchNow();
  }
  return STATE_PAGE_CACHE[table];
}
/* إعادة رسم بعد وصول صفحة، من غير ما البحث الفوري يفقد التركيز
 * أو موضع المؤشر أو نص لسه ما اتبعتش في فلتر التدقيق. */
function rerenderPreservingFocus(){
  const a=document.activeElement;
  const id=a&&a.id?a.id:'';
  const name=a&&a.name?a.name:'';
  const val=a&&typeof a.value==='string'?a.value:null;
  const pos=a&&typeof a.selectionStart==='number'?a.selectionStart:null;
  render();
  let el=id?document.getElementById(id):null;
  if(!el&&name){
    const af=$('#audit-filter');
    if(af&&af.elements&&af.elements[name]) el=af.elements[name];
  }
  if(el){
    if(val!=null&&typeof el.value==='string'&&el.value!==val)
      el.value=val;
    try{ el.focus({preventScroll:true}); }catch(e){ try{el.focus();}catch(_){} }
    if(pos!=null&&typeof el.setSelectionRange==='function'){
      try{ el.setSelectionRange(pos,pos); }catch(e){}
    }
  }
}
/* شكل pagerHtml من رد getStatePage، دفاعي لو حقل ناقص */
function statePagePager(result,reqPage){
  const total=Math.max(0,Math.round(num(result&&result.total)));
  const pageSize=Math.max(1,Math.round(num(result&&result.pageSize))||50);
  const pages=Math.max(1,Math.round(num(result&&result.pages))
    ||Math.ceil(total/pageSize));
  const page=Math.min(pages,Math.max(1,
    Math.round(num(result&&result.page))||reqPage||1));
  const rowsLen=(result&&Array.isArray(result.rows))?result.rows.length:0;
  const from=result&&result.from!=null?Math.round(num(result.from))
    :(total?(page-1)*pageSize+1:0);
  const to=result&&result.to!=null?Math.round(num(result.to))
    :(total?from+rowsLen-1:0);
  return {rows:(result&&result.rows)||[],page:page,pages:pages,
    pageSize:pageSize,total:total,from:from,to:to,
    hasPrev:result&&result.hasPrev!=null?!!result.hasPrev:page>1,
    hasNext:result&&result.hasNext!=null?!!result.hasNext:page<pages};
}
function scheduledBackupStatus(){
  if(typeof L().scheduledBackupEncryptionStatus==='function'){
    try{ return L().scheduledBackupEncryptionStatus(settings()); }catch(e){}
  }
  return null;
}
function scheduledBackupStatusHtml(){
  const st=scheduledBackupStatus();
  if(!st) return '';
  return '<div class="alert '+safeCls(st.severity)+'">'+icon('shield')
    +'<span><b>حالة تشفير النسخ المجدولة:</b> '+esc(st.message)
    +(st.lastAt?'<br>آخر نسخة مجدولة: '+fmtDateShort(String(st.lastAt).slice(0,10))
      +' '+(st.lastEncrypted===true?'— مشفرة':st.lastEncrypted===false
        ?'— غير مشفرة':'— حالة تشفيرها مش مسجلة (نسخة قديمة)'):'')
    +'</span></div>';
}
function integrityStatus(){
  const raw=integrityResult||settings().lastIntegrityCheck||null;
  if(!raw) return null;
  if(typeof L().integrityStatusForUser==='function'){
    try{ return L().integrityStatusForUser(raw,
      isAdmin()||can('accountant','view')); }catch(e){}
  }
  return raw;
}
function integrityStatusHtml(){
  const st=integrityStatus();
  if(!st||!st.checkedAt) return '';
  const when=new Date(st.checkedAt);
  const whenText=isNaN(when)?fmtDateShort(String(st.checkedAt).slice(0,10))
    :when.toLocaleString('ar-EG',{dateStyle:'short',timeStyle:'short'});
  return '<div class="alert '+(st.ok?'green':'red')+'">'+icon('shield')
    +'<span><b>آخر فحص سلامة للبيانات:</b> '+esc(whenText)+' — '
    +esc(st.ok?'سليم':(st.detailsVisible?st.message
      :'فيه ملحوظات محتاجة مراجعة المحاسب أو المدير'))
    +'</span>'
    +((isAdmin()||can('accountant','view'))
      ?'<span class="spacer"></span><button class="btn white small-btn" data-act="integrity-check">افحص دلوقتي</button>':'')
    +'</div>';
}
function fxInfo(code){
  if(typeof L().fxRateInfo==='function'){
    try{ return L().fxRateInfo(settings(),code,todayISO()); }catch(e){}
  }
  const rate=num((settings().fxRates||{})[code]);
  return {code:code,rate:rate,updatedAt:'',ageDays:null,
    stale:!(rate>0),missing:!(rate>0),message:''};
}
function fxStaleAlertHtml(code){
  const info=fxInfo(code);
  if(!info||code==='EGP'||!info.stale||!info.message) return '';
  return '<div class="alert amber">'+icon('alert')+'<span><b>تنبيه سعر صرف:</b> '
    +esc(info.message)+'</span></div>';
}
/* مبلغ بعملته ومقابله بالجنيه بسعر معلن/سعر السند نفسه */
function dualMoneyHtml(amount,acc,rateOverride){
  const code=currencyCodeOf(acc);
  if(code==='EGP') return money(amount);
  const rate=num(rateOverride)>0?num(rateOverride):fxInfo(code).rate;
  return moneyCur(amount,acc)
    +(rate>0?'<br><span class="muted small">≈ '+money(num(amount)*rate)
      +' بسعر '+fmt(rate)+' جنيه/'+esc(currencyLabelOf(code))+'</span>'
      :'<br><span class="muted small">المقابل بالجنيه محتاج سعر تحويل معلن</span>');
}
function isBrowserUi(){
  return !(window.api&&typeof window.api.onCloseRequest==='function');
}

/* المرفقات (v13): صورة أو PDF على مشروع/مستخلص/سند */
function attachmentsFor(entityType,entityId){
  return attachments().filter(a=>a.entityType===entityType&&a.entityId===entityId);
}
/* حد حجم المرفق الواحد في النسخة الشغالة دلوقتي: نسخة المتصفح
 * بتبعته في الحالة (1.5 ميجا عشان التخزين المحلي)، ونسخة
 * الويندوز حدها الافتراضي من المنطق المشترك (10 ميجا). */
function attachmentLimitBytes(){
  const fromState=num(settings().attachmentMaxBytes);
  if(fromState>0) return fromState;
  return num(L().ATTACHMENT_MAX_BYTES)||10*1024*1024;
}
function attachmentLimitText(){
  return 'الحد الأقصى للمرفق الواحد هنا '+fileSizeWords(attachmentLimitBytes())
    +(settings().browserStorage
      ? ' في نسخة المتصفح دي (عشان بيتحفظ في التخزين المحلي) — صورة أو PDF'
      : ' — صورة أو PDF');
}
function fileSizeWords(bytes){
  const n=num(bytes);
  if(n>=1024*1024) return fmt(n/1024/1024)+' ميجابايت';
  if(n>=1024) return fmt(Math.round(n/1024))+' كيلوبايت';
  return fmt(n)+' بايت';
}
function attachmentSectionUi(entityType,entityId){
  const party=entityType==='party'?partyById(entityId):null;
  return (typeof L().attachmentSection==='function')
    ?L().attachmentSection(entityType,party&&party.kind):'reports';
}
function attachmentsHtml(entityType,entityId,title){
  const section=attachmentSectionUi(entityType,entityId);
  if(!can(section,'view')) return '';
  const rows=attachmentsFor(entityType,entityId);
  let h='<div class="attachments-box"><h3 style="margin:14px 0 8px">'+icon('doc')+' '
    +esc(title||'المرفقات (صور / PDF)')+'</h3>';
  if(!rows.length) h+='<p class="muted small">لسه مفيش مرفقات هنا.</p>';
  else h+=rows.map(a=>'<div class="move-row"><div class="move-ico tr">'+icon('doc')+'</div>'
    +'<div class="what"><div class="t">'+esc(a.name)
    +(a.missing?' '+statusBadge('الملف مش موجود على الجهاز','red'):'')+'</div>'
    +'<div class="s">'+fileSizeWords(a.size)
    +(a.createdAt?' · '+fmtDateShort(String(a.createdAt).slice(0,10)):'')
    +(a.createdBy?' · '+esc(a.createdBy):'')+'</div></div>'
    + '<button type="button" class="btn blue small-btn no-print" data-act="open-attachment" data-id="'+esc(a.id)+'">فتح</button>'
    +(can(section,'delete')? '<button type="button" class="btn white small-btn no-print" style="color:var(--red-dark)" data-act="delete-attachment" data-id="'+esc(a.id)+'">حذف</button>':'')
    +'</div>').join('');
  if(can(section,'create'))
    h+='<div class="actions no-print" style="margin-top:10px">'
      +'<label class="btn white small-btn" style="cursor:pointer">'+icon('plus')
      +' إرفاق صورة أو PDF'
      +'<input type="file" data-attach-input data-entity-type="'+esc(entityType)
      +'" data-entity-id="'+esc(entityId)+'" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" style="display:none"></label>'
      +'<span class="muted small">'+esc(attachmentLimitText())+'</span></div>';
  h+='</div>';
  return h;
}
function readFileAsBase64(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>{
      const s2=String(reader.result||'');
      resolve(s2.indexOf(',')>=0?s2.slice(s2.indexOf(',')+1):s2);
    };
    reader.onerror=()=>reject(new Error('مش قادر أقرأ الملف'));
    reader.readAsDataURL(file);
  });
}
async function uploadAttachmentFile(file,entityType,entityId){
  if(!file) return false;
  /* حد المتصفح/الويندوز قبل قراءة الملف في الذاكرة أصلًا */
  const pre=(typeof L().attachmentPreflight==='function')
    ?L().attachmentPreflight({name:file.name,mime:file.type,size:file.size},
      isBrowserUi())
    :{ok:true};
  if(!pre.ok||num(file.size)>attachmentLimitBytes()){ toast(pre.error||'الملف أكبر من الحد المسموح هنا','error'); return false; }
  const dataBase64=await readFileAsBase64(file);
  const r=await save('addAttachment',{entityType:entityType,entityId:entityId,
    name:file.name,mime:file.type,size:file.size,dataBase64:dataBase64},
    'اترفق الملف ✓');
  return !!r;
}

/* ---------- v25: سجل تعديل كل حركة ---------- */
function auditActionLabel(action){
  const labels=(typeof L().AUDIT_ACTION_LABELS!=='undefined')?L().AUDIT_ACTION_LABELS:{};
  return labels[action]||action||'تعديل';
}
function auditTimeText(a){
  if(!a||!a.at) return '—';
  const d=new Date(a.at);
  if(isNaN(d)) return fmtDateShort(String(a.at).slice(0,10))+' '+String(a.at).slice(11,16);
  return d.toLocaleString('ar-EG',{dateStyle:'short',timeStyle:'short'});
}
function lastAuditText(type,id){
  const a=(typeof L().lastAuditFor==='function')?L().lastAuditFor(S,type,id):null;
  if(!a) return 'لسه مفيش سجل تعديل للحركة دي';
  return auditActionLabel(a.action)+' بواسطة '+(a.actor||'المستخدم')+' — '+auditTimeText(a);
}
function auditTrailHtml(type,id,title){
  const rows=(typeof L().auditTrailFor==='function')?L().auditTrailFor(S,type,id):[];
  let h='<h3 style="margin-top:20px">'+icon('clock')+' '+esc(title||'مين عدّل إيه وامتى؟')+'</h3>';
  if(!rows.length)
    return h+'<p class="muted small">لسه مفيش سجل تعديل للحركة دي — السجل بيبدأ من أول إنشاء أو تعديل يتعمل في البرنامج.</p>';
  return h+'<div class="table-wrap"><table><thead><tr><th>الوقت</th><th>مين</th>'
    +'<th>عمل إيه</th><th>التفاصيل</th></tr></thead><tbody>'
    +rows.slice(0,50).map(a=>'<tr><td>'+esc(auditTimeText(a))+'</td>'
      +'<td><b>'+esc(a.actor||'المستخدم')+'</b></td>'
      +'<td>'+statusBadge(auditActionLabel(a.action),
        a.action==='cancel'||a.action==='delete'?'red'
        :a.action==='create'||a.action==='post'?'green':'blue')+'</td>'
      +'<td>'+esc([a.label,a.details].filter(Boolean).join(' — ')||'—')+'</td></tr>').join('')
    +'</tbody></table></div>';
}
async function showAuditTrail(type,id,label){
  await modal('<h2>سجل تعديل الحركة</h2>'
    +(label?'<p class="muted"><b>'+esc(label)+'</b></p>':'')
    +auditTrailHtml(type,id)
    +'<div class="actions" style="margin-top:22px"><button class="btn gray" data-modal="cancel">قفل</button></div>');
}

/* ---------- v25: تنبيهات استحقاق موحدة ---------- */
function dueAlertSection(type){
  return ({check:'checks',billing:'billings',advance:'advances',
    guarantee:'guarantees',labor:'labor',recurring:'recurring',
    projectDelivery:'projects'})[type]||'dues';
}
function dueAlertsHtml(scope){
  scope=scope||{};
  if(typeof L().dueAlerts!=='function') return '';
  const data=L().dueAlerts(S,todayISO(),30);
  const rows=data.rows.filter(r=>can(dueAlertSection(r.type),'view')
    &&(!scope.projectId||r.projectId===scope.projectId)
    &&(!scope.partyId||r.partyId===scope.partyId));
  const sum=(status,dir)=>rows.filter(r=>r.status===status&&r.direction===dir)
    .reduce((x,r)=>x+num(r.amount),0);
  const statusHtml=r=>r.status==='overdue'
    ?statusBadge('متأخر '+fmtCount(r.daysLate)+' يوم','red')
    :r.status==='soon'
      ?statusBadge(r.daysLeft===0?'النهاردة':'قرب — باقي '+fmtCount(r.daysLeft)+' يوم','amber')
      :statusBadge('باقي '+fmtCount(r.daysLeft)+' يوم','green');
  let h='<div class="card" style="margin-top:22px"><h2>تنبيهات الاستحقاق — كله في شاشة واحدة</h2>'
    +'<p class="muted">شيكات ومستخلصات وفواتير وسلف وعهد وخطابات ضمان قرب تنتهي ويومية عمال ومصروفات متكررة وتسليم مشاريع، '
    +'المتأخر والقريب خلال 30 يوم. المبالغ هنا للتنبيه والمتابعة، وكل رقم جاي من سجله الأصلي عشان ما يتحسبش مرتين.</p>'
    +'<div class="grid grid-4">'
    +'<div class="stat-mini red"><div class="label">متأخر لينا تحصيله</div><div class="value">'+money(sum('overdue','in'))+'</div></div>'
    +'<div class="stat-mini red"><div class="label">متأخر علينا سداده</div><div class="value">'+money(sum('overdue','out'))+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">قرب يستحق لينا (7 أيام)</div><div class="value">'+money(sum('soon','in'))+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">قرب يستحق علينا (7 أيام)</div><div class="value">'+money(sum('soon','out'))+'</div></div></div>';
  if(!rows.length)
    return h+'<div class="alert green" style="margin-top:16px">'+icon('check')
      +'<span>مفيش استحقاقات متأخرة أو قريبة خلال 30 يوم 🎉</span></div></div>';
  h+='<div class="table-wrap" style="margin-top:16px"><table><thead><tr><th>الاستحقاق</th>'
    +'<th>الجهة / المشروع</th><th class="amt">المبلغ</th><th>ميعاده</th><th>الحالة</th><th class="no-print"></th></tr></thead><tbody>'
    +rows.map(r=>'<tr><td><b>'+esc(r.label)+'</b>'
      +'<br><span class="muted">'+esc(r.direction==='in'?'داخل لينا':r.direction==='out'?'خارج علينا':'متابعة / انتهاء')+'</span></td>'
      +'<td>'+esc([r.partyName,r.projectName].filter(Boolean).join(' · ')||'—')+'</td>'
      +'<td class="amt '+(r.direction==='in'?'in':r.direction==='out'?'out':'')+'"><b>'
      +(num(r.amount)?fmt(r.amount):'—')+'</b></td>'
      +'<td>'+fmtDate(r.dueDate)+'</td><td>'+statusHtml(r)+'</td>'
      +'<td class="no-print"><button class="btn blue small-btn" data-act="nav" data-view="'
      +esc(r.view)+'"'+(r.view==='project'?' data-id="'+esc(r.id)+'"':'')+'>افتح الشاشة</button></td></tr>').join('')
    +'</tbody></table></div></div>';
  return h;
}

/* ---------- v25: مقارنة المشاريع ولوحة المدير ---------- */
function projectComparisonHtml(){
  if(typeof L().projectComparison!=='function'||!can('projects','view')) return '';
  const data=L().projectComparison(S,{includeArchived:true});
  let h='<div class="card" style="margin-top:22px"><h2>مقارنة المشاريع — ربح وخسارة</h2>'
    +'<p class="muted">كل المشاريع الجارية والمنتهية والمؤرشفة مرتبة من الأعلى ربحًا متوقعًا للأقل. '
    +'الأرشفة بتخفي المشروع المنتهي من القوائم اليومية بس، وأرقامه تفضل هنا وفي كشوفه وتقاريره.</p>'
    +'<div class="grid grid-4">'
    +'<div class="stat-mini blue"><div class="label">مشاريع في المقارنة</div><div class="value"><span class="num">'+fmtCount(data.rows.length)+'</span></div>'
    +'<div class="hint">منها مؤرشف: '+fmtCount(data.totals.archivedCount)+'</div></div>'
    +'<div class="stat-mini green"><div class="label">مشاريع رابحة متوقعًا</div><div class="value"><span class="num">'+fmtCount(data.totals.profitableCount)+'</span></div></div>'
    +'<div class="stat-mini red"><div class="label">مشاريع خاسرة متوقعًا</div><div class="value"><span class="num">'+fmtCount(data.totals.losingCount)+'</span></div></div>'
    +'<div class="stat-mini amber"><div class="label">إجمالي الربح المتوقع</div><div class="value">'+money(data.totals.expectedProfit)+'</div></div></div>';
  if(!data.rows.length) return h+emptyState('لسه مفيش مشاريع للمقارنة')+'</div>';
  h+='<div class="table-wrap" style="margin-top:16px"><table><thead><tr><th>الترتيب</th><th>المشروع</th>'
    +'<th class="amt">قيمة العقد</th><th class="amt">التكلفة الفعلية</th><th class="amt">المستخلصات</th>'
    +'<th class="amt">استلمنا</th><th class="amt">باقي تحصيل</th><th class="amt">علينا</th>'
    +'<th class="amt">الربح / الخسارة المتوقعة</th><th>هامش الربح</th><th>تكلفة / عقد</th><th>تحصيل</th><th class="no-print"></th></tr></thead><tbody>'
    +data.rows.map(r=>'<tr><td><b class="num">'+fmtCount(r.rank)+'</b></td>'
      +'<td><b>'+esc(r.project.name)+'</b>'
      +(r.archived?' '+statusBadge('مؤرشف','gray'):'')
      +'<br><span class="muted">'+esc(projectStatusInfo(r.project).label)+'</span></td>'
      +'<td class="amt">'+fmt(r.contractValue)+'</td>'
      +'<td class="amt out">'+fmt(r.actualCost)+'</td>'
      +'<td class="amt">'+fmt(r.certified)+'</td>'
      +'<td class="amt in">'+fmt(r.received)+'</td>'
      +'<td class="amt">'+fmt(r.remainingToCollect)+'</td>'
      +'<td class="amt out">'+fmt(r.owed)+'</td>'
      +'<td class="amt '+(r.expectedProfit>=0?'in':'out')+'"><b>'+fmt(r.expectedProfit)+'</b></td>'
      +'<td class="num">'+fmtPct(r.profitMarginPct)+'%</td>'
      +'<td class="num">'+fmtPct(r.costPctOfContract)+'%</td>'
      +'<td class="num">'+fmtPct(r.collectionPct)+'%</td>'
      +'<td class="no-print"><button class="btn blue small-btn" data-act="nav" data-view="project" data-id="'
      +esc(r.project.id)+'">فتح</button></td></tr>').join('')
    +'<tr class="total"><td colspan="2">الإجمالي</td><td class="amt">'+fmt(data.totals.contractValue)+'</td>'
    +'<td class="amt">'+fmt(data.totals.actualCost)+'</td><td class="amt">'+fmt(data.totals.certified)+'</td>'
    +'<td class="amt">'+fmt(data.totals.received)+'</td><td class="amt">'+fmt(data.totals.remainingToCollect)+'</td>'
    +'<td class="amt">'+fmt(data.totals.owed)+'</td><td class="amt">'+fmt(data.totals.expectedProfit)+'</td>'
    +'<td colspan="4"></td></tr></tbody></table></div></div>';
  return h;
}
function topExpenseHtml(title,rows){
  let h='<div class="card"><h2>'+esc(title)+'</h2>';
  if(!rows||!rows.length) return h+emptyState('مفيش مصروفات في آخر 30 يوم')+'</div>';
  const max=Math.max.apply(null,rows.map(r=>num(r.amount)).concat([1]));
  return h+rows.map(r=>'<div class="progress-line" style="margin-bottom:12px">'
    +'<span style="min-width:190px"><b>'+esc(r.label)+'</b></span>'
    +'<div class="progress red"><div style="width:'+Math.round(num(r.amount)/max*100)+'%"></div></div>'
    +'<b>'+money(r.amount)+'</b></div>').join('')+'</div>';
}
function managerDashboardHtml(){
  if(typeof L().managerDashboard!=='function') return '';
  const m=L().managerDashboard(S,todayISO());
  return '<div class="card" style="margin-top:22px"><h2>لوحة متابعة المدير</h2>'
    +'<p class="muted">السيولة دلوقتي والمتوقعة، ومتأخرات التحصيل، والالتزامات — من نفس أرقام الخزن والمستخلصات والشيكات وكشوف الحساب.</p>'
    +'<div class="grid grid-4">'
    +'<div class="stat-mini green"><div class="label">السيولة دلوقتي</div><div class="value">'+money(m.liquidity)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">الرصيد المتوقع بعد 7 أيام</div><div class="value">'+money(m.cumulative7)+'</div>'
    +'<div class="hint">أقدر أصرف بأمان: '+money(m.canSpend7)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">الرصيد المتوقع بعد 30 يوم</div><div class="value">'+money(m.cumulative30)+'</div>'
    +'<div class="hint">أقدر أصرف بأمان: '+money(m.canSpend30)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">الرصيد المتوقع بعد 90 يوم</div><div class="value">'+money(m.cumulative90)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">متأخرات تحصيل من العملاء</div><div class="value">'+money(m.overdueClients.total)+'</div>'
    +'<div class="hint">'+fmtCount(m.overdueClients.count)+' عميل / مستخلص متأخر</div></div>'
    +'<div class="stat-mini red"><div class="label">إجمالي الالتزامات علينا</div><div class="value">'+money(m.obligationsTotal)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">استحقاقات متأخرة</div><div class="value"><span class="num">'+fmtCount(m.dues.totals.overdueCount)+'</span></div>'
    +'<div class="hint">وقريبة خلال 7 أيام: '+fmtCount(m.dues.totals.soonCount)+'</div></div>'
    +'<div class="stat-mini green"><div class="label">أعلى بند مصروف آخر 30 يوم</div><div class="value">'
    +(m.topExpenseCategories[0]?money(m.topExpenseCategories[0].amount):money(0))+'</div>'
    +'<div class="hint">'+esc(m.topExpenseCategories[0]?m.topExpenseCategories[0].label:'مفيش مصروفات')+'</div></div>'
    +'</div></div>'
    +'<div class="grid grid-3" style="margin-top:22px">'
    +topExpenseHtml('أعلى بنود المصروفات — آخر 30 يوم',m.topExpenseCategories)
    +topExpenseHtml('أعلى المشاريع مصروفًا — آخر 30 يوم',m.topExpenseProjects)
    +topExpenseHtml('أعلى الجهات مصروفًا — آخر 30 يوم',m.topExpenseParties)
    +'</div>';
}


/* ---------- أفكار تطوير 26.0.6 (حزمة E): موقع النهاردة وأسبوع وتكلفة/مقايسة ---------- */
function siteTodayHtml(){
  if(typeof L().siteToday!=='function'||!can('projects','view')) return '';
  const d=L().siteToday(S,todayISO()), t=d.totals;
  let h='<div class="card" style="margin-top:22px"><h2>الموقع النهاردة — '+fmtDate(d.today)+'</h2>'
    +'<p class="muted">عمالة ونقدية ومواد ومستخلصات وشيكات وطلبات كل مشروع النهاردة من سجلاتها الأصلية. '
    +'النقدي الداخل والخارج من السندات، والمواد من صرف المخزن — دول رقمين مختلفين ومش بيتحسبوا مرتين.</p>'
    +'<div class="grid grid-4">'
    +'<div class="stat-mini blue"><div class="label">عمالة النهاردة</div><div class="value"><span class="num">'
    +fmtCount(t.workersToday)+'</span> عامل</div><div class="hint">إجمالي يومياتها '+money(t.laborGrossToday)
    +' — لسه مستحق منها '+money(t.laborNetDueToday)+'</div></div>'
    +'<div class="stat-mini green"><div class="label">دخل نقدي النهاردة</div><div class="value">'+money(t.cashInToday)+'</div>'
    +'<div class="hint">وخرج '+money(t.cashOutToday)+' — الصافي '+money(t.netCashToday)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">مواد اتصرفت على المواقع</div><div class="value">'+money(t.stockIssueToday)+'</div>'
    +'<div class="hint">مرتجع '+money(t.stockReturnToday)+' · وارد مخزن '+money(t.stockInToday)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">محتاج متابعة النهاردة</div><div class="value"><span class="num">'
    +fmtCount(t.checksDueTodayCount+t.prNeededCount+t.poDueCount)+'</span></div>'
    +'<div class="hint">شيكات مستحقة '+fmtCount(t.checksDueTodayCount)
    +' · طلبات شراء محتاجينها '+fmtCount(t.prNeededCount)
    +' · أوامر توريد مستحقة '+fmtCount(t.poDueCount)
    +(t.lowStockCount?' · أصناف قربت تخلص '+fmtCount(t.lowStockCount):'')+'</div></div></div>';
  const rows=d.rows.filter(r=>r.projectId||r.hasActivityToday);
  if(!rows.length) return h+emptyState('لسه مفيش مشاريع جارية')+'</div>';
  h+='<div class="table-wrap" style="margin-top:16px"><table><thead><tr><th>المشروع</th>'
    +'<th class="amt">عمالة النهاردة</th><th class="amt">دخل / خرج نقدي</th>'
    +'<th class="amt">مواد مصروفة</th><th class="amt">مستخلصات النهاردة</th>'
    +'<th>متابعة</th><th class="no-print"></th></tr></thead><tbody>'
    +rows.map(r=>{
      const followHtml=[];
      if(r.checksDueTodayCount) followHtml.push('شيكات مستحقة '+fmtCount(r.checksDueTodayCount)
        +' (لينا '+fmt(r.checksDueTodayIn)+' / علينا '+fmt(r.checksDueTodayOut)+')');
      if(r.prNeededCount) followHtml.push('طلبات شراء محتاجينها '+fmtCount(r.prNeededCount));
      if(r.poDueCount) followHtml.push('توريد مستحق '+fmtCount(r.poDueCount)
        +' باقي '+fmt(r.poDueRemaining));
      if(r.delivery&&r.delivery.due) followHtml.push(esc(deliveryText(r.delivery)));
      return '<tr><td><b>'+esc(r.projectName)+'</b>'
        +(r.archived?' '+statusBadge('مؤرشف','gray'):'')
        +(r.hasActivityToday?'':'<br><span class="muted">مفيش حركة مسجلة النهاردة</span>')+'</td>'
        +'<td class="amt">'+(r.workersToday?fmtCount(r.workersToday)+' عامل<br><span class="muted">'
          +fmt(r.laborGrossToday)+' جنيه</span>':'—')+'</td>'
        +'<td class="amt"><span class="in">'+fmt(r.cashInToday)+'</span> / <span class="out">'
          +fmt(r.cashOutToday)+'</span></td>'
        +'<td class="amt">'+fmt(r.stockIssueToday)
          +(r.stockReturnToday?'<br><span class="muted">مرتجع '+fmt(r.stockReturnToday)+'</span>':'')+'</td>'
        +'<td class="amt">'+(r.billingsToday?fmtCount(r.billingsToday)+' — لينا '+fmt(r.certifiedInToday)
          +' / علينا '+fmt(r.billedOutToday):'—')+'</td>'
        +'<td>'+(followHtml.length?followHtml.join('<br>'):'<span class="muted">—</span>')+'</td>'
        +'<td class="no-print">'+(r.projectId
          ?'<button class="btn blue small-btn" data-act="nav" data-view="project" data-id="'
            +esc(r.projectId)+'">فتح المشروع</button>':'')+'</td></tr>';
    }).join('')
    +'</tbody></table></div></div>';
  return h;
}
function weeklyDigestHtml(){
  if(typeof L().weeklyAlertsDigest!=='function') return '';
  const d=L().weeklyAlertsDigest(S,todayISO()), t=d.totals, x=d.extras;
  let h='<div class="card" style="margin-top:22px"><h2>ملخص تنبيهات الأسبوع — من النهاردة لحد '+fmtDate(d.until)+'</h2>'
    +'<p class="muted">المتأخر لوحده واللي جاي خلال 7 أيام مجمع باليوم والنوع، والمبالغ من تنبيهات الاستحقاق نفسها عشان ما تتكررش. '
    +'ده ملخص جوه البرنامج فقط، ومفيش أي إرسال خارجي أو أرقام بتخرج.</p>'
    +'<div class="grid grid-4">'
    +'<div class="stat-mini red"><div class="label">متأخر لينا تحصيله</div><div class="value">'+money(t.overdueIn)+'</div>'
    +'<div class="hint">'+fmtCount(t.overdueCount)+' بند متأخر إجمالًا</div></div>'
    +'<div class="stat-mini red"><div class="label">متأخر علينا سداده</div><div class="value">'+money(t.overdueOut)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">جاي لينا خلال الأسبوع</div><div class="value">'+money(t.weekIn)+'</div>'
    +'<div class="hint">'+fmtCount(t.weekCount)+' بند خلال 7 أيام</div></div>'
    +'<div class="stat-mini amber"><div class="label">جاي علينا خلال الأسبوع</div><div class="value">'+money(t.weekOut)+'</div></div></div>';
  if(d.byType.length)
    h+='<div style="margin-top:14px">'+d.byType.map(r=>statusBadge(
      r.label+': '+fmtCount(r.count)+(r.overdueCount?' (متأخر '+fmtCount(r.overdueCount)+')':''),
      r.overdueCount?'red':'amber')).join(' ')+'</div>';
  const extrasHtml=[];
  if(x.lowStockCount) extrasHtml.push('أصناف قربت تخلص: <b>'+fmtCount(x.lowStockCount)+'</b> ('+esc(x.lowStockNames.join('، '))+')');
  if(x.prNeededCount) extrasHtml.push('طلبات شراء محتاجينها خلال الأسبوع: <b>'+fmtCount(x.prNeededCount)+'</b>'
    +(x.prOverdueCount?' منها متأخرة '+fmtCount(x.prOverdueCount):''));
  if(x.poDueCount) extrasHtml.push('أوامر توريد مستحقة: <b>'+fmtCount(x.poDueCount)+'</b>'
    +(x.poOverdueCount?' منها متأخرة '+fmtCount(x.poOverdueCount):''));
  if(x.quotesExpiringCount) extrasHtml.push('عروض أسعار قربت تخلص: <b>'+fmtCount(x.quotesExpiringCount)+'</b>');
  if(extrasHtml.length)
    h+='<div class="alert amber" style="margin-top:14px">'+icon('alert')+'<span>'+extrasHtml.join(' · ')+'</span></div>';
  const days=d.byDay.filter(r=>r.count);
  if(days.length)
    h+='<div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>اليوم</th>'
      +'<th class="amt">بنود</th><th class="amt">داخل لينا</th><th class="amt">خارج علينا</th></tr></thead><tbody>'
      +days.map(r=>'<tr><td><b>'+(r.daysLeft===0?'النهاردة':r.daysLeft===1?'بكرة':'بعد '+fmtCount(r.daysLeft)+' يوم')
        +'</b> <span class="muted">'+fmtDate(r.date)+'</span></td>'
        +'<td class="amt">'+fmtCount(r.count)+'</td>'
        +'<td class="amt in">'+fmt(r.amountIn)+'</td>'
        +'<td class="amt out">'+fmt(r.amountOut)+'</td></tr>').join('')
      +'</tbody></table></div>';
  else if(!t.overdueCount)
    h+='<div class="alert green" style="margin-top:14px">'+icon('check')
      +'<span>مفيش استحقاقات متأخرة ولا جاية خلال الأسبوع 🎉</span></div>';
  return h+'</div>';
}
function costVsBoqHtml(pr){
  if(typeof L().projectCostVsBoq!=='function') return '';
  const d=L().projectCostVsBoq(S,pr.id), t=d.totals;
  const pctText=v=>v===null||v===undefined?'—':fmtPct(v)+'%';
  let h='<div class="card" style="margin-top:22px"><h2>التكلفة الفعلية مقابل المقايسة — ونسبة الإنجاز المالي</h2>'
    +'<p class="muted">نسبة الإنجاز المالي = قيمة المنفذ من بنود المقايسة ÷ إجمالي المقايسة. '
    +'التكلفة الموزعة على بند من مواد المخزن ومستخلص مقاول ومصروف مباشر ويومية، '
    +'لو اخترت لها بند مقايسة اختياريًا. اللي من غير بند يظهر «غير موزع» برقمه ومش بيتوزع بالتخمين.</p>'
    +'<div class="grid grid-4">'
    +'<div class="stat-mini blue"><div class="label">نسبة الإنجاز المالي</div><div class="value"><span class="num">'
    +pctText(t.financialProgressPct)+'</span></div><div class="hint">منفذ '+money(t.executedValue)
    +' من مقايسة '+money(t.boqTotal)+'</div></div>'
    +'<div class="stat-mini green"><div class="label">مستخلصات لينا / اتحصل</div><div class="value">'+money(t.certified)+'</div>'
    +'<div class="hint">اتحصل '+money(t.received)+' ('+pctText(t.collectionPctOfCertified)+' من المستخلصات)</div></div>'
    +'<div class="stat-mini red"><div class="label">التكلفة الفعلية حتى الآن</div><div class="value">'+money(t.actualCost)+'</div>'
    +'<div class="hint">'+pctText(t.costPctOfExecuted)+' من قيمة المنفذ · '+pctText(t.costPctOfBoq)+' من المقايسة</div></div>'
    +'<div class="stat-mini '+(t.marginOnExecuted>=0?'green':'red')+'"><div class="label">المنفذ ناقص التكلفة الفعلية</div>'
    +'<div class="value">'+money(t.marginOnExecuted)+'</div>'
    +'<div class="hint">مؤشر متابعة بس — التكلفة ممكن تكون لشغل لسه ما اتعملش بيه مستخلص</div></div></div>';
  if(d.hasBoq){
    h+='<div class="table-wrap" style="margin-top:16px"><table><thead><tr><th>بند المقايسة</th>'
      +'<th class="amt">قيمة البند</th><th class="amt">المنفذ قيمة</th><th>إنجاز البند</th>'
      +'<th class="amt">المتبقي قيمة</th><th class="amt">تكلفة موزعة على البند</th></tr></thead><tbody>'
      +d.rows.map(r=>'<tr><td><b>'+esc(r.description)+'</b>'
        +(r.fromChangeOrder?' '+statusBadge('من أمر تغيير معتمد','blue'):'')
        +'<br><span class="muted">'+qtyFmt(r.executedQty)+' من '+qtyFmt(r.quantity)+' '+esc(r.unit||'')+'</span></td>'
        +'<td class="amt">'+fmt(r.total)+'</td>'
        +'<td class="amt in">'+fmt(r.executedValue)+'</td>'
        +'<td style="min-width:150px"><div class="progress-line"><div class="progress"><div style="width:'
        +Math.min(100,Math.max(0,num(r.pct)))+'%"></div></div><b class="num">'+fmtPct(r.pct)+'%</b></div></td>'
        +'<td class="amt">'+fmt(r.remainingValue)+'</td>'
        +'<td class="amt">'+fmt(r.linkedCost)
        +(r.linkedCostPctOfExecuted!==null&&r.linkedCostPctOfExecuted!==undefined
          ?'<br><span class="muted">'+fmtPct(r.linkedCostPctOfExecuted)+'% من المنفذ</span>':'')
        +(num(r.linkedMaterialsCost)?'<br><span class="muted">منها مواد '+fmt(r.linkedMaterialsCost)+'</span>':'')
        +'</td></tr>').join('')
      +'<tr class="total"><td>الإجمالي</td><td class="amt">'+fmt(t.boqTotal)+'</td>'
      +'<td class="amt">'+fmt(t.executedValue)+'</td><td class="num">'+pctText(t.financialProgressPct)+'</td>'
      +'<td class="amt">'+fmt(t.remainingBoqValue)+'</td>'
      +'<td class="amt">'+fmt(t.linkedCost)+'</td></tr>'
      +'</tbody></table></div>'
      +'<p class="muted" style="margin-top:10px">تكلفة موزعة على بنود المقايسة: <b>'+money(t.linkedCost)
      +'</b> · تكلفة فعلية غير موزعة: <b>'+money(t.unlinkedActualCost)
      +'</b> — المصروف العام زي الإيجار والشاي يفضل غير موزع لو ما اخترتش له بند.</p>';
  }else{
    h+='<div class="alert amber" style="margin-top:14px">'+icon('alert')
      +'<span>المشروع ده لسه من غير مقايسة بنود — ضيفها من تبويب «المقايسة» عشان نسبة الإنجاز المالي والمقارنة بندًا بندًا تظهر. التكلفة الفعلية غير الموزعة دلوقتي: <b>'+money(t.unlinkedActualCost)+'</b>.</span></div>';
  }
  return h+'</div>';
}

/* ---------- v25: طباعة رسمية وصلاحية الطباعة ---------- */
async function recordPrintOrToast(section,title,entityType,entityId,details){
  if(!can(section,'print')){
    toast('صلاحيتك لا تسمح بالطباعة في القسم ده — اطلب من المدير يفعّل «طباعة» لك','error');
    return false;
  }
  const r=await apiCall('recordPrint',{section:section,title:title,
    entityType:entityType||'transaction',entityId:entityId||null,details:details||''});
  if(r&&r.ok===false){ toast(r.error||'مش قادر أسجل الطباعة','error'); return false; }
  return true;
}
async function withPrintExpanded(fn){
  /* الشاشات المرقّمة: الطباعة/PDF على كل نتائج الفلتر والبحث،
   * وبعدها ترجع الصفحة زي ما كانت. الشاشات بلا ترقيم ما بتتلمسش
   * عشان مدخلات غير محفوظة ما تضيعش بإعادة الرسم. */
  if(!document.querySelector('.pager')) return fn();
  PRINT_EXPAND=true; render();
  try{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return await fn();
  }finally{
    PRINT_EXPAND=false; render();
  }
}
async function printCurrentView(){
  const section=viewSection(view.name,view.params||{});
  const title=(view.params&&view.params.title)||(TITLES[view.name]||[])[0]||'طباعة';
  if(await recordPrintOrToast(section,title,'report',null,'طباعة شاشة '+title))
    await withPrintExpanded(()=>window.print());
}
function formalVoucherHtml(t){
  const kindLabel={receipt:'سند قبض',payment:'سند صرف',transfer:'سند تحويل',
    owner_in:'سند قبض — فلوس صاحب الشركة',owner_out:'سند صرف — فلوس صاحب الشركة'}[t.kind]||'سند';
  const allocs=t.allocations||[], lines=t.lines||[];
  return '<section class="formal-voucher">'
    +'<div class="formal-voucher-head"><div><div class="formal-company">'+esc(companyName())+'</div>'
    +'<div>إدارة شركات المقاولات</div></div>'
    +'<div class="formal-voucher-title">'+esc(kindLabel)+'</div>'
    +'<div class="formal-voucher-meta"><div>رقم السند: <b>'+esc(t.voucherNo||'—')+'</b></div>'
    +'<div>التاريخ: <b>'+fmtDate(t.date)+'</b></div>'
    +'<div>تاريخ الطباعة: '+fmtDate(todayISO())+'</div></div></div>'
    +(t.cancelled?'<div class="formal-cancelled">سند ملغي'+(t.cancelReason?' — '+esc(t.cancelReason):'')+'</div>':'')
    +'<div class="formal-amount"><span>المبلغ</span><b>'+money(txTotal(t))+'</b></div>'
    +'<table><thead><tr><th>الجهة</th><th>المشروع</th><th>البند</th><th class="amt">المبلغ</th></tr></thead><tbody>'
    +(allocs.length?allocs.map(a=>'<tr><td>'+esc(a.partyId?partyName(a.partyId):'—')+'</td>'
      +'<td>'+esc(a.projectId?projectName(a.projectId):'—')+'</td>'
      +'<td>'+esc(a.category||t.category||'—')+'</td>'
      +'<td class="amt"><b>'+fmt(a.amount)+'</b></td></tr>').join('')
      :'<tr><td colspan="3">—</td><td class="amt"><b>'+fmt(txTotal(t))+'</b></td></tr>')
    +'</tbody></table>'
    +'<h3>'+(t.kind==='receipt'||t.kind==='owner_in'?'الفلوس دخلت فين؟':'الفلوس اتحركت منين؟')+'</h3>'
    +'<table><thead><tr><th>الخزينة / البنك / المحفظة</th><th>طريقة الدفع</th><th>مرجع</th><th class="amt">المبلغ</th></tr></thead><tbody>'
    +lines.map(l=>{
      const acc=accountById(l.accountId);
      const code=acc?currencyCodeOf(acc):'EGP';
      const rate=num(l.fxRate)||(code==='EGP'?1:0);
      const dual=code!=='EGP'
        ?'<div class="muted small">'+esc(currencyLabel(code))+' × سعر السند '+fmt(rate)
          +' = '+money(num(l.amount)*rate)+'</div>':'';
      return '<tr><td>'+esc(accountName(l.accountId))+'</td>'
        +'<td>'+esc(l.method||'—')+'</td><td>'+esc(l.ref||'—')+'</td>'
        +'<td class="amt"><b>'+(acc?moneyCur(l.amount,acc):fmt(l.amount))+'</b>'+dual+'</td></tr>';
    }).join('')
    +'</tbody></table>'
    +'<div class="formal-notes"><div><b>البيان:</b> '+esc(t.description||'—')+'</div>'
    +'<div><b>المسؤول عن الصرف / الاستلام:</b> '+esc(t.responsible||'—')+'</div></div>'
    +'<div class="formal-signatures">'
    +'<div>المستلم<br><br>__________________</div>'
    +'<div>المسلّم<br><br>__________________</div>'
    +'<div>المحاسب<br><br>__________________</div>'
    +'<div>المدير<br><br>__________________</div></div></section>';
}
async function printFormalVoucher(id){
  const t=allTxs().find(x=>x.id===id);
  if(!t) return toast('السند مش موجود','error');
  const title=({receipt:'سند قبض',payment:'سند صرف',transfer:'سند تحويل',
    owner_in:'سند قبض صاحب الشركة',owner_out:'سند صرف صاحب الشركة'}[t.kind]||'سند')
    +' '+(t.voucherNo||'');
  if(!await recordPrintOrToast(t.kind==='owner_in'||t.kind==='owner_out'?'owner':'vouchers',
      title,'transaction',t.id,'طباعة سند رسمي برقم '+(t.voucherNo||''))) return;
  let root=$('#print-export-root');
  if(!root){ root=document.createElement('div'); root.id='print-export-root';
    document.body.appendChild(root); }
  root.innerHTML=formalVoucherHtml(t);
  document.body.classList.add('printing-dataset');
  try{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const r=await apiCall('savePdf',{filename:exportFilename(title,'pdf'),landscape:false});
    if(r&&r.ok&&!r.canceled){ toast('اتحفظ السند الرسمي PDF ✓','success'); return; }
    if(r&&r.canceled) return;
    window.print();
  }finally{
    setTimeout(()=>{ document.body.classList.remove('printing-dataset'); root.innerHTML=''; },800);
  }
}

const employees = (showArchived) => parties().filter(p=>p.kind==='employee'&&(showArchived||!isArchived(p)))
  .slice().sort((a,b)=>partyCode(a).localeCompare(partyCode(b))||String(a.name).localeCompare(String(b.name),'ar'));
const workersList = (showArchived) => parties().filter(p=>p.kind==='worker'&&(showArchived||!isArchived(p)))
  .slice().sort((a,b)=>partyCode(a).localeCompare(partyCode(b))||String(a.name).localeCompare(String(b.name),'ar'));
function partyOptionLabel(p){
  return (partyCode(p)?partyCode(p)+' — ':'')+p.name
    +((p.kind==='employee'||p.kind==='worker')&&partyJob(p)?' ('+partyJob(p)+')':' ('+(PARTY_KINDS[p.kind]||'')+')');
}
/* اسم صاحب السلفة: الجهة المكوّدة، أو الاسم الحر القديم لو السلفة
 * اتسجلت قبل التكويد باسم مكتوب يدويًا (تفضل باينة زي ما هي) */
function advancePersonName(r){
  const p=partyById(r&&r.partyId);
  if(p) return (partyCode(p)?partyCode(p)+' — ':'')+p.name;
  return (r&&(r.name||r.personName||r.partyName))||'—';
}
function advSummary(id){
  if(typeof L().advanceSummary==='function'){ try{ return L().advanceSummary(S,id); }catch(e){} }
  const rows=advances().filter(r=>r.partyId===id);
  return { count:rows.length, openCount:rows.filter(r=>!advDone(r)).length,
    total:rows.reduce((x,r)=>x+num(r.amount),0),
    settled:rows.reduce((x,r)=>x+advSettled(r),0),
    open:rows.reduce((x,r)=>x+advOpen(r),0) };
}
const projectName = id => { const p=projectById(id); return p ? p.name : '—'; };
const companyName = () => settings().companyName || 'شركتي';

/* ---------- غلاف Logic مع بدائل آمنة ---------- */
function txTotal(t){
  /* إجمالي السند بالجنيه دايمًا (سطر العملة الأجنبية × سعره اليدوي)
   * عشان آخر الحركات والتقارير والرسم البياني يطابقوا الخزينة */
  if(typeof L().txEgpTotal==='function'){ try{ return L().txEgpTotal(S,t); }catch(e){} }
  return (t.lines||[]).reduce((s,l)=>s+num(l.amount),0);
}
function accountBalance(id){
  if (typeof L().accountBalance==='function'){ try{ return num(L().accountBalance(S,id)); }catch(e){} }
  const a = accountById(id); let bal = a ? num(a.openingBalance) : 0;
  txs().forEach(t=>{ (t.lines||[]).forEach(l=>{
    if(l.accountId!==id) return;
    if(t.kind==='transfer') bal += (l.dir==='in'?1:-1)*num(l.amount);
    else if(t.kind==='receipt'||t.kind==='owner_in') bal += num(l.amount);
    else bal -= num(l.amount);
  });});
  return bal;
}
function partyBalance(id){
  if (typeof L().partyBalance==='function'){ try{ return num(L().partyBalance(S,id)); }catch(e){} }
  const p = partyById(id); if(!p) return 0;
  let bal = (p.kind==='client'||p.kind==='employee'||p.kind==='worker') ? num(p.openingBalance) : -num(p.openingBalance);
  txs().forEach(t=>{ (t.allocations||[]).forEach(al=>{
    if(al.partyId!==id) return;
    if(t.kind==='receipt') bal -= num(al.amount);
    else if(t.kind==='payment') bal += num(al.amount);
  });});
  billings().forEach(b=>{
    if(b.partyId!==id) return;
    const rem = billingRemaining(b);
    bal += (b.kind==='client_cert' ? rem : -rem);
  });
  return bal;
}
function projectSummary(id){
  if (typeof L().projectSummary==='function'){
    try{ const r=L().projectSummary(S,id); if(r) return r; }catch(e){}
  }
  const pr = projectById(id)||{};
  let paid=0, received=0;
  txs().forEach(t=>{ (t.allocations||[]).forEach(al=>{
    if(al.projectId!==id) return;
    if(t.kind==='payment') paid+=num(al.amount);
    if(t.kind==='receipt') received+=num(al.amount);
  });});
  let owed=0;
  billings().forEach(b=>{ if(b.projectId===id && b.kind!=='client_cert') owed += billingRemaining(b); });
  const plannedCost = budgets().filter(b=>b.projectId===id).reduce((s,b)=>s+num(b.planned),0);
  const contractValue = num(pr.contractValue);
  return { paid, owed, received, remaining:contractValue-received, contractValue,
           plannedCost, actualCost:paid, expectedProfit:contractValue-Math.max(plannedCost,paid) };
}
function statementFor(type,id){
  // كشف Logic الرسمي كائن فيه rows/opening/closing — رصيد آخر صف فيه
  // يساوي الرصيد الرسمي للجهة/المشروع/الحساب نفسه (شوف partyBalance/projectBalance في logic.js)
  if (typeof L().statementFor==='function'){
    try{ const r=L().statementFor(S,{type:type,id:id});
      if(r&&Array.isArray(r.rows)) return r; }catch(e){}
  }
  return { opening:0, rows:[], totalIn:0, totalOut:0, net:0, closing:0 };
}
function totalsByPeriod(period,key){
  if (typeof L().totalsByPeriod==='function'){
    try{ const r=L().totalsByPeriod(S,period,key); if(r) return normalizeTotals(r); }catch(e){}
  }
  let inn=0,out=0; const byMethod={};
  txs().filter(t=>String(t.date||'').startsWith(key)).forEach(t=>{
    (t.lines||[]).forEach(l=>{
      const m=l.method||'كاش'; byMethod[m]=byMethod[m]||{in:0,out:0};
      if(t.kind==='receipt'||t.kind==='owner_in'){ inn+=num(l.amount); byMethod[m].in+=num(l.amount); }
      else if(t.kind==='payment'||t.kind==='owner_out'){ out+=num(l.amount); byMethod[m].out+=num(l.amount); }
    });
  });
  return { in:inn, out:out, net:inn-out, byMethod:byMethod };
}
function normalizeTotals(r){
  const inn=num(r.in!=null?r.in:(r.totalIn!=null?r.totalIn:r.received));
  const out=num(r.out!=null?r.out:(r.totalOut!=null?r.totalOut:r.paid));
  let byMethod=r.byMethod||r.methods||null;
  if(Array.isArray(byMethod)){ const o={}; byMethod.forEach(m=>{ o[m.method||m.name||'—']={in:num(m.in),out:num(m.out)}; }); byMethod=o; }
  return { in:inn, out:out, net:(r.net!=null?num(r.net):inn-out), byMethod:byMethod };
}
function bankMovement(mode,key){
  if (typeof L().bankMovement==='function'){
    try{ const r=L().bankMovement(S,mode,key); if(Array.isArray(r)) return r.map(normalizeBankRow); }catch(e){}
  }
  return accounts().filter(a=>a.active!==false).map(a=>{
    let inn=0,out=0;
    txs().filter(t=>String(t.date||'').startsWith(key)).forEach(t=>{
      (t.lines||[]).forEach(l=>{ if(l.accountId!==a.id)return;
        if(t.kind==='transfer'){ if(l.dir==='in')inn+=num(l.amount); else out+=num(l.amount); }
        else if(t.kind==='receipt'||t.kind==='owner_in') inn+=num(l.amount); else out+=num(l.amount); });
    });
    return { account:a, in:inn, out:out, balance:accountBalance(a.id) };
  });
}
function normalizeBankRow(r){
  let acc=r.account;
  if(typeof acc==='string') acc=accountById(acc)||{name:acc};
  if(!acc && r.accountId) acc=accountById(r.accountId);
  return { account:acc||{}, in:num(r.in), out:num(r.out),
           balance:num(r.balance!=null?r.balance:(acc&&acc.id?accountBalance(acc.id):0)) };
}
function overdueClients(){
  if (typeof L().overdueClients==='function'){
    try{ const r=L().overdueClients(S); if(Array.isArray(r)) return r.map(normalizeDue); }catch(e){}
  }
  const out=[];
  billings().filter(b=>b.kind==='client_cert'&&billingRemaining(b)>0&&b.dueDate&&b.dueDate<todayISO())
    .forEach(b=>out.push({party:partyName(b.partyId),partyId:b.partyId,amount:billingRemaining(b),
      dueDate:b.dueDate,daysLate:daysBetween(b.dueDate,todayISO())}));
  return out;
}
function obligations(){
  if (typeof L().obligations==='function'){
    try{ const r=L().obligations(S); if(Array.isArray(r)) return r.map(normalizeDue); }catch(e){}
  }
  const out=[];
  billings().filter(b=>b.kind!=='client_cert'&&billingRemaining(b)>0)
    .forEach(b=>out.push({label:BILLING_KINDS[b.kind]||'مستحق',party:partyName(b.partyId),
      amount:billingRemaining(b),dueDate:b.dueDate||'',
      daysLate:b.dueDate?Math.max(0,daysBetween(b.dueDate,todayISO())):0}));
  checks().filter(c=>c.direction==='out'&&c.status==='pending')
    .forEach(c=>out.push({label:'شيك صادر رقم '+(c.checkNo||''),party:partyName(c.partyId),
      amount:num(c.amount),dueDate:c.dueDate||'',
      daysLate:c.dueDate?Math.max(0,daysBetween(c.dueDate,todayISO())):0}));
  return out.sort((a,b)=>String(a.dueDate).localeCompare(String(b.dueDate)));
}
function normalizeDue(r){
  return { label:r.label||'مستحق',
    party:(typeof r.party==='object'&&r.party)?r.party.name:(r.party||(r.partyId?partyName(r.partyId):(r.name||'—'))),
    partyId:r.partyId||(r.party&&r.party.id)||'',
    projectId:r.projectId||(r.project&&r.project.id)||'',
    amount:num(r.amount!=null?r.amount:r.balance),
    dueDate:r.dueDate||'',
    daysLate:num(r.daysLate!=null?r.daysLate:(r.dueDate?Math.max(0,daysBetween(r.dueDate,todayISO())):0)) };
}
function canSpend(days){
  if (typeof L().canSpend==='function'){
    try{ const r=L().canSpend(S,days);
      if(typeof r==='number') return r;
      if(r&&typeof r==='object') return num(r.amount!=null?r.amount:(r.available!=null?r.available:r.canSpend));
    }catch(e){}
  }
  const limit=new Date(); limit.setDate(limit.getDate()+days);
  const limISO=limit.getFullYear()+'-'+String(limit.getMonth()+1).padStart(2,'0')+'-'+String(limit.getDate()).padStart(2,'0');
  const due=obligations().filter(o=>!o.dueDate||o.dueDate<=limISO).reduce((s,o)=>s+num(o.amount),0);
  return totalCash()-due;
}
function aging(){
  if (typeof L().aging==='function'){
    try{ const r=L().aging(S);
      if(Array.isArray(r)) return r.map(b=>({label:b.label||b.bucket||'—',amount:num(b.amount!=null?b.amount:b.total),count:num(b.count)}));
      if(r&&typeof r==='object'){
        const src=r.buckets||r;
        if(Array.isArray(src)) return src.map(b=>({label:b.label||b.bucket||'—',amount:num(b.amount!=null?b.amount:b.total),count:num(b.count)}));
        return Object.keys(src).map(k=>({label:({current:'لسه ما استحقش',d30:'متأخر 1 - 30 يوم',d60:'متأخر 31 - 60 يوم',d90:'متأخر 61 - 90 يوم',over90:'متأخر أكتر من 90 يوم'}[k]||k),amount:num(src[k]&&src[k].amount!=null?src[k].amount:src[k]),count:num(src[k]&&src[k].count)}));
      }
    }catch(e){}
  }
  const buckets=[{label:'لسه ما استحقش',amount:0,count:0},{label:'متأخر 1 - 30 يوم',amount:0,count:0},
    {label:'متأخر 31 - 60 يوم',amount:0,count:0},{label:'متأخر 61 - 90 يوم',amount:0,count:0},
    {label:'متأخر أكثر من 90 يوم',amount:0,count:0}];
  billings().filter(b=>b.kind==='client_cert'&&billingRemaining(b)>0).forEach(b=>{
    const late=b.dueDate?daysBetween(b.dueDate,todayISO()):0;
    const i=late<=0?0:late<=30?1:late<=60?2:late<=90?3:4;
    buckets[i].amount+=billingRemaining(b); buckets[i].count++;
  });
  return buckets;
}
function totalCash(){
  /* مصدر واحد: Logic.totalLiquidity (جنيه بس، من غير شيكات تحت
   * التحصيل) — نفس رقم كارت «معايا كام» و«أقدر أصرف» والتقارير */
  if(typeof L().totalLiquidity==='function'){ try{ return L().totalLiquidity(S); }catch(e){} }
  return accounts().filter(a=>a.active!==false&&a.type!=='check'&&isEgpAcc(a))
    .reduce((s,a)=>s+accountBalance(a.id),0);
}
function homeTotalsUi(){
  if(typeof L().homeTotals==='function'){
    try{ return L().homeTotals(S,todayISO()); }catch(e){}
  }
  return { owedToMe:parties().reduce((s,p)=>{const b=partyBalance(p.id);return s+(b>0?b:0);},0),
    iOwe:parties().reduce((s,p)=>{const b=partyBalance(p.id);return s+(b<0?-b:0);},0) };
}
function totalOwedToMe(){ return homeTotalsUi().owedToMe; }
function totalIOwe(){ return homeTotalsUi().iOwe; }
function allocationNatureUi(kind,al){
  if(al&&al.billingId) return 'account';
  if(al&&(al.nature==='direct'||al.nature==='account'||al.nature==='tax'||al.taxSettlement)) return al.taxSettlement?'tax':al.nature;
  if(typeof L().allocationNature==='function'){
    try{ return L().allocationNature(S,{kind:kind,category:(al&&al.category)||''},al||{}); }catch(e){}
  }
  return 'account';
}
/* م8 خطوة 26.1.2: allocationNatureLabel في ui-helpers،
 * والبديل الاحتياطي هنا مطابق لو الملف غاب. */
const allocationNatureLabel=(ErpUi&&ErpUi.allocationNatureLabel)
  ||function(kind,nature){
    if(nature==='tax') return kind==='receipt'?'استرداد / تسوية ضرائب مستحقة':'سداد ضرائب مستحقة';
    if(nature==='direct') return kind==='receipt'?'إيراد مباشر خلص':'مصروف مباشر خلص';
    return 'دفعة تحت الحساب / سداد مستحق';
  };

/* ---------- التواصل مع الـmain process ---------- */
const API_READ_ONLY_ACTIONS = new Set(['getState','getStatePage','login','logout','setUiZoom',
  'networkStatus','networkDiscover','networkOutboxList',
  'chooseBackupFolder','savePdf','exportBackup','exportEncryptedBackup',
  'recordExport','recordPrint','runScheduledBackup','closePromptShown','retryPersist',
  'closePromptCancel','confirmClose']);
async function apiCall(action,data){
  if(!window.api||typeof window.api.call!=='function')
    return { ok:false, error:'الاتصال بالبرنامج مش متاح' };
  PENDING_API_CALLS++;
  if(CURRENT_SUBMIT_FORM){
    CURRENT_SUBMIT_FORM.lastActivity=Date.now();
    touchSubmitLock(CURRENT_SUBMIT_FORM.form);
  }
  try{
    const r=await window.api.call(action,data||{});
    if(r&&r.state){ S=r.state; noteStateUpdated(); }
    else if(r&&r.ok!==false&&!API_READ_ONLY_ACTIONS.has(action))
      noteStateUpdated();
    if(r&&r.network&&typeof applyNetwork==='function') applyNetwork(r.network);
    const out=r||{ok:true};
    LAST_API_RESULT={action:action,ok:out.ok!==false,at:Date.now(),result:out};
    if(out.ok!==false&&CURRENT_SUBMIT_FORM&&!API_READ_ONLY_ACTIONS.has(action))
      SAVED_FORM_KEYS.add(CURRENT_SUBMIT_FORM.key);
    return out;
  }catch(e){
    const out={ ok:false, error:String(e&&e.message||e) };
    LAST_API_RESULT={action:action,ok:false,at:Date.now(),result:out};
    return out;
  }finally{
    PENDING_API_CALLS=Math.max(0,PENDING_API_CALLS-1);
    if(CURRENT_SUBMIT_FORM){
      CURRENT_SUBMIT_FORM.lastActivity=Date.now();
      touchSubmitLock(CURRENT_SUBMIT_FORM.form);
    }
  }
}
function saveCallFingerprint(action,data){
  const clean=value=>{
    if(Array.isArray(value)) return value.map(clean);
    if(value&&typeof value==='object'){
      const out={};
      Object.keys(value).sort().forEach(k=>{
        if(['clientSubmissionId','confirmDuplicate','confirmFarDates',
            'confirmOverdraft'].includes(k)) return;
        out[k]=clean(value[k]);
      });
      return out;
    }
    return value===undefined?null:value;
  };
  try{ return action+'|'+JSON.stringify(clean(data||{})); }
  catch(e){ return action+'|'+Date.now()+'|'+Math.random(); }
}
async function save(action,data,successMsg){
  /* 26.1.4: ضغطة مزدوجة على نفس الحفظ ترجع الوعد الجاري نفسه،
   * ومعرف الإرسال يفضل ثابتًا عبر تأكيدات التكرار/التاريخ/
   * المكشوف عشان طبقة البيانات ما تنفذش العملية مرتين. */
  const fingerprint=saveCallFingerprint(action,data);
  if(ACTIVE_SAVE_CALLS.has(fingerprint))
    return ACTIVE_SAVE_CALLS.get(fingerprint);
  const promise=saveOnce(action,data,successMsg);
  ACTIVE_SAVE_CALLS.set(fingerprint,promise);
  try{ return await promise; }
  finally{
    if(ACTIVE_SAVE_CALLS.get(fingerprint)===promise)
      ACTIVE_SAVE_CALLS.delete(fingerprint);
  }
}
async function saveOnce(action,data,successMsg){
  data=Object.assign({},data||{});
  if(!data.clientSubmissionId)
    data.clientSubmissionId=(window.crypto&&crypto.randomUUID)
      ?crypto.randomUUID():uid('submit');
  let r=await apiCall(action,data);
  /* v26.0.4: تأكيدان ممكن ييجوا ورا بعض — تاريخ بعيد قوي
   * (farDates) وسحب على المكشوف — وكل إعادة إرسال تحافظ على
   * تأكيد التاني بدل ما يضيع ويرجع يسأل من الأول. */
  for(let guard=0;guard<6&&r&&r.ok===false&&r.requiresConfirmation;guard++){
    const warningTextHtml=(r.warnings||[]).map(w=>esc(
      typeof w==='string'?w:(w.message||w.error||
        ((w.accountName||'الحساب')+' رصيده هيبقى '+fmt(w.after)+' '+(w.currency||'')))))
      .join('<br>');
    if(r.confirmationType==='duplicate'&&!data.confirmDuplicate){
      const ok=await confirmBox('خلي بالك: ده اتسجل قبل كده، متأكد؟',
        '<div class="confirm-sentence">'+(warningTextHtml||esc(r.error||''))
        +'<br>لو دي عملية تانية فعلًا كمّل الحفظ، ولو دوست بالغلط ارجع وما تسجّلهاش تاني.</div>',
        'أيوه، دي عملية تانية — احفظ','amber');
      if(!ok) return null;
      data=Object.assign({},data,{confirmDuplicate:true});
      r=await apiCall(action,data);
      continue;
    }
    if((r.confirmationType==='farDates'||r.confirmationType==='far-dates')&&
        !(data&&data.confirmFarDates)){
      const ok=await confirmBox('خلي بالك: تاريخ بعيد قوي',
        '<div class="confirm-sentence">'+(warningTextHtml||esc(r.error||''))
        +'<br>التاريخ ده بعيد قوي عن النهاردة، وغالبًا بيكون غلطة في السنة.'
        +'<br>لو التاريخ مقصود فعلًا كمّل الحفظ، ولو غلطة ارجع صححه الأول.</div>',
        'أيوه، التاريخ مقصود — احفظ','amber');
      if(!ok) return null;
      data=Object.assign({},data,{confirmFarDates:true});
      r=await apiCall(action,data);
      continue;
    }
    if(data&&data.tx&&!data.tx.confirmOverdraft){
      const ok=await confirmBox('تنبيه: الحساب هيبقى بالسالب',
        '<div class="confirm-sentence">'+(warningTextHtml||esc(r.error||''))
        +'<br>لو ده سحب على المكشوف مقصود كمّل، ولو غلطة ارجع عدّل الحساب أو المبلغ.</div>',
        'أيوه، ده مقصود — احفظ','red');
      if(!ok) return null;
      data=Object.assign({},data,
        {tx:Object.assign({},data.tx,{confirmOverdraft:true})});
      r=await apiCall(action,data);
      continue;
    }
    break;
  }
  if(r&&r.ok===false){ const scope=CURRENT_SUBMIT_FORM&&CURRENT_SUBMIT_FORM.form&&CURRENT_SUBMIT_FORM.form.isConnected?CURRENT_SUBMIT_FORM.form:null; if(!focusValidationError(r.error,scope)) toast(r.error||'حصلت مشكلة، حاول تاني','error'); return null; }
  /* v26.1.0 شبكة: الحفظ الأوفلاين على جهاز موظف بيروح صندوق الصادر
   * وبيتدمج تلقائيًا برقم نهائي لما الرئيسي يرجع — الرسالة لازم
   * تقول كده صراحة بدل نجاح عادي يوهم إن الرقم نهائي. */
  if(r&&r.queued){
    if(typeof noteNetworkQueued==='function') noteNetworkQueued(r);
    toast('اتحفظ في صندوق الصادر — هيتدمج تلقائيًا لما الجهاز الرئيسي يرجع وياخد رقمه النهائي','success');
  }
  else if(successMsg) toast(successMsg,'success');
  if(['saveProject','saveParty','saveAccount','saveBilling','saveCheck','saveAdvance',
      'saveLabor','saveGuarantee','saveRecurring','saveMaterial'].includes(action))
    LIST_FORM_OPEN.clear();
  return r;
}

/* ---------- توست ومودال ---------- */
function toast(msg,type){
  const root=$('#toast-root'); if(!root) return;
  const el=document.createElement('div');
  el.className='toast '+(['success','error'].includes(type)?type:'');
  el.textContent=trText(msg);
  root.appendChild(el);
  setTimeout(()=>{ el.remove(); }, 4200);
}
/* ---------- v26: أخطاء إدخال واضحة بالحقل ----------
 * كل خطأ يميّز الحقل نفسه (إطار أحمر + رسالة تحته + aria-invalid)
 * ويمرّر له ويركّز عليه، بدل توست عام يسيب المستخدم يدور. */
function fieldLabelOf(el){
  if(!el) return '';
  const wrap=el.closest?el.closest('.field'):null;
  const lab=wrap?wrap.querySelector('label'):null;
  const text=lab?String(lab.textContent||'').replace(/\s+/g,' ').trim():'';
  return text||el.getAttribute('aria-label')||el.getAttribute('placeholder')||el.name||el.id||'الحقل ده';
}
function clearFieldError(el){
  if(!el||!el.classList) return;
  el.classList.remove('field-invalid');
  el.removeAttribute('aria-invalid');
  const wrap=el.closest?el.closest('.field'):null;
  if(wrap){
    wrap.classList.remove('has-field-error');
    const note=wrap.querySelector('.field-error-note');
    if(note) note.remove();
  }
}
function markFieldError(el,message,opts){
  opts=opts||{};
  if(!el) return false;
  clearFieldError(el);
  el.classList.add('field-invalid');
  el.setAttribute('aria-invalid','true');
  const wrap=el.closest?el.closest('.field'):null;
  if(wrap){
    wrap.classList.add('has-field-error');
    const note=document.createElement('div');
    note.className='field-error-note';
    note.setAttribute('role','alert');
    note.textContent=message;
    wrap.appendChild(note);
  }
  if(opts.toast!==false) toast(message,'error');
  if(opts.focus!==false){
    try{ el.scrollIntoView({behavior:'smooth',block:'center'}); }catch(e){}
    setTimeout(()=>{ try{ el.focus({preventScroll:true}); }catch(e){ try{el.focus();}catch(_){} } },60);
  }
  return false;
}
function fieldError(root,selectorOrEl,message){
  const el=typeof selectorOrEl==='string'
    ? (root?root.querySelector(selectorOrEl):$(selectorOrEl)) : selectorOrEl;
  if(el) return markFieldError(el,message);
  toast(message,'error');
  return false;
}
function firstInvalidRequired(root){
  if(!root) return null;
  return $$('input[required],select[required],textarea[required]',root)
    .find(el=>!el.disabled&&el.type!=='hidden'&&!String(el.value||'').trim())||null;
}
function validateRequiredFields(root){
  const el=firstInvalidRequired(root);
  if(!el) return true;
  return markFieldError(el,'حقل «'+fieldLabelOf(el)+'» مطلوب — املاه الأول عشان الحفظ يكمل');
}
/* يربط رسالة الحفظ الراجعة من db بالحقل الأقرب في الفورم المفتوح */
function focusValidationError(message,root){
  const msg=String(message||'');
  if(!msg||/صلاحيتك|مش موجود|مش متاح|الاتصال/.test(msg)) return false;
  const scope=root||$('#modal-root form')||document.querySelector('main form')||document;
  const rules=[
    [/رقم الشيك|الشيك/,['checkNo']],
    [/حساب خروج|خروج الفلوس|الحساب اللي.*طلعت|اختر الحساب|اختار الحساب|الخزينة|البنك/,['accountId','sourceAccountId','returnAccountId']],
    [/طريقة الدفع|طريقة.*تسوية/,['paymentMethod','method']],
    [/مين اللي أخد|الجهة|العميل|المورد|المقاول|الموظف|العامل/,['partyId']],
    [/المشروع/,['projectId']],
    [/المستخلص|الفاتورة/,['billingId','linkedBillingId']],
    [/تسوية|المُسوّى|المسوى/,['settlementAmount','settledAmt','amount']],
    [/المبلغ|القيمة|الإجمالي|الصافي/,['amount','gross','net','planned']],
    [/الاسم/,['name']],
    [/الكود/,['code']],
    [/التاريخ|الاستحقاق|ميعاد/,['dueDate','date','issueDate','expiryDate']],
    [/البند|الغرض|البيان|الوصف/,['category','purpose','description']],
    [/باسورد|كلمة المرور/,['password','newOpen','newWipe','currentOpen','currentWipe','wipePassword']],
    [/الكمية|عدد العمال/,['quantity','qty','workers']],
    [/سعر/,['unitPrice','dailyWage']],
    [/النسبة/,['retentionPct','progressPct']]
  ];
  for(const [re,names] of rules){
    if(!re.test(msg)) continue;
    for(const name of names){
      const el=scope.querySelector('[name="'+name+'"],[data-v="'+name+'"],#'+name);
      if(el&&el.type!=='hidden') return markFieldError(el,msg);
    }
  }
  const req=firstInvalidRequired(scope===document?document.body:scope);
  if(req) return markFieldError(req,msg);
  return false;
}
document.addEventListener('input',e=>{
  if(e.target&&e.target.classList&&e.target.classList.contains('field-invalid'))
    clearFieldError(e.target);
},true);
document.addEventListener('change',e=>{
  if(e.target&&e.target.classList&&e.target.classList.contains('field-invalid'))
    clearFieldError(e.target);
},true);
function modal(html){
  return new Promise(resolve=>{
    const root=$('#modal-root');
    root.innerHTML='<div class="modal-back"><div class="modal">'+html+'</div></div>'; translateDom(root);
    snapshotForms(false);
    const close=v=>{ root.innerHTML=''; resolve(v); };
    $$('[data-modal]',root).forEach(b=>b.addEventListener('click',()=>close(b.getAttribute('data-modal'))));
    $('.modal-back',root).addEventListener('click',e=>{ if(e.target.classList.contains('modal-back')) close('cancel'); });
    const first=$('input,button',root); if(first) first.focus();
  });
}
async function confirmBox(title,bodyHtml,yesLabel,yesClass){
  const v=await modal('<h2>'+esc(title)+'</h2><div>'+bodyHtml+'</div>'
    +'<div class="actions" style="margin-top:22px">'
    +'<button class="btn '+(['red','amber','gray','blue','navy','white'].includes(yesClass)?yesClass:'')+'" data-modal="yes">'+esc(yesLabel||'أيوه، تمام')+'</button>'
    +'<button class="btn gray" data-modal="cancel">لأ، ارجع</button></div>');
  return v==='yes';
}
function promptBox(title,label,placeholder,inputType){
  return new Promise(resolve=>{
    const root=$('#modal-root');
    root.innerHTML='<div class="modal-back"><div class="modal"><h2>'+esc(trText(title))+'</h2>'
      +'<div class="field"><label>'+esc(label)+'</label>'
      +'<input id="prompt-input" type="'+(['text','password','number','tel','email','date'].includes(inputType)?inputType:'text')+'" placeholder="'+esc(placeholder||'')+'"></div>'
      +'<div class="actions" style="margin-top:22px">'
      +'<button class="btn" id="prompt-yes">حفظ</button>'
      +'<button class="btn gray" id="prompt-no">إلغاء</button></div></div></div>';
    translateDom(root);
    const input=$('#prompt-input',root); input.focus();
    const done=v=>{ root.innerHTML=''; resolve(v); };
    $('#prompt-yes',root).addEventListener('click',()=>done(input.value.trim()||null));
    $('#prompt-no',root).addEventListener('click',()=>done(null));
    input.addEventListener('keydown',e=>{ if(e.key==='Enter') done(input.value.trim()||null); });
  });
}


/* ---------- v25: حماية الإغلاق والمدخلات غير المحفوظة ----------
 * زر X العلوي في نسخة الويندوز لا يقفل فورًا: main يبعت طلب إغلاق،
 * والواجهة تعرض «هل تريد الحفظ؟» بثلاثة اختيارات. «حفظ وإغلاق»
 * يحفظ النماذج المعدلة فعلًا واحدًا واحدًا، ولو أي حفظ فشل أو
 * ناقص بيانات يفضل البرنامج مفتوحًا على نفس الشاشة. */
const NON_DATA_FORM_IDS = new Set(['top-search-form','login-form',
  'ledger-form','audit-filter','chart-search','network-pair-form',
  'network-recover-form','network-change-password-form',
  'network-change-account-password-form','network-reencrypt-local-form']);
const FORM_BASELINES = new Map();
function isTrackedForm(form){
  return !!form&&form.tagName==='FORM'&&!NON_DATA_FORM_IDS.has(form.id||'');
}
function formContextKey(form){
  if(form.closest&&form.closest('#modal-root')) return 'modal';
  const params=(typeof view!=='undefined'&&view.params)||{};
  return [typeof view!=='undefined'?view.name:'',params.id||'',params.tab||'',
    params.kind||'',params.filter||'',params.prId||'',params.orderId||'',
    params.receiptId||'',params.moveKind||'',params.editId||''].join('|');
}
function formKey(form){
  const base=form.id||((form.className||'form')+'|'+
    (form.getAttribute('data-kind')||'')+'|'+
    (form.getAttribute('data-edit-id')||''));
  return formContextKey(form)+'::'+base;
}
function formLabel(form){
  const head=form.querySelector('h2,h3');
  const text=head?String(head.textContent||'').replace(/\s+/g,' ').trim():'';
  if(text) return text;
  return ({'setup-form':'باسوردات أول تشغيل','settings-form':'بيانات الشركة والضرائب',
    'passwords-form':'الباسوردات','backup-schedule-form':'جدولة النسخ الاحتياطي',
    'user-form':'المستخدم والصلاحيات','wipe-form':'مسح كل البيانات',
    'backup-setup-form':'إعداد النسخ الاحتياطي اليومي',
    'voucher-form':'سند القبض / الصرف','billing-form':'المستخلص / الفاتورة',
    'import':'ملف الاستيراد'}[form.id]||'نموذج إدخال');
}
function serializeForm(form){
  const controls=$$('input,select,textarea',form)
    .filter(el=>!['button','submit','reset','image'].includes(
      String(el.type||'').toLowerCase()));
  return JSON.stringify(controls.map((el,i)=>{
    const type=String(el.type||el.tagName||'').toLowerCase();
    let value='';
    if(type==='file')
      value=Array.from(el.files||[]).map(f=>f.name+':'+f.size+':'+f.lastModified).join('|');
    else if(el.tagName==='SELECT'&&el.multiple)
      value=Array.from(el.selectedOptions||[]).map(o=>o.value).join('|');
    else value=el.value==null?'':String(el.value);
    return [i,el.name||'',el.id||'',el.getAttribute('data-v')||'',
      el.getAttribute('data-alloc')||'',el.getAttribute('data-line')||'',
      type,value,!!el.checked];
  }));
}
function snapshotForms(prune){
  const forms=$$('form').filter(isTrackedForm);
  const present=new Set();
  forms.forEach(form=>{
    const key=formKey(form); present.add(key);
    if(SAVED_FORM_KEYS.has(key)){
      FORM_BASELINES.set(key,serializeForm(form));
      SAVED_FORM_KEYS.delete(key);
    }else if(!FORM_BASELINES.has(key)){
      FORM_BASELINES.set(key,serializeForm(form));
    }
  });
  if(prune){
    Array.from(FORM_BASELINES.keys()).forEach(key=>{
      if(!present.has(key)) FORM_BASELINES.delete(key);
    });
  }
  return forms;
}
function dirtyForms(){
  snapshotForms(false);
  return $$('form').filter(isTrackedForm).map(form=>{
    const key=formKey(form);
    return {form:form,key:key,label:formLabel(form),
      dirty:FORM_BASELINES.get(key)!==serializeForm(form)};
  }).filter(x=>x.dirty)
    .sort((a,b)=>{
      const am=a.form.closest('#modal-root')?0:1;
      const bm=b.form.closest('#modal-root')?0:1;
      return am-bm;
    });
}
function importDraftUnsaved(){
  return !!(typeof IMPORT_DRAFT!=='undefined'&&IMPORT_DRAFT&&IMPORT_DRAFT.rows&&
    IMPORT_DRAFT.rows.length&&$('#party-import-confirm'));
}
function unsavedLabels(){
  const labels=dirtyForms().map(x=>x.label);
  if(importDraftUnsaved()) labels.unshift('ملف استيراد لسه ما اتحفظش');
  return labels;
}
function hasUnsavedInputs(){ return unsavedLabels().length>0; }
/* 26.1.4: قفل أزرار الحفظ/الإرسال في كل فورم من لحظة الإرسال
 * حتى تستقر العملية. الإرسال التاني أثناء القفل يقف في مرحلة
 * الالتقاط قبل ما يوصل لمعالج الفورم أصلًا. الفك بعد انتهاء
 * طلبات API وإغلاق أي تأكيد، وبحد أدنى قصير يمنع الدوسة
 * المزدوجة في الفورمات اللي تحققها محلي بس. */
function submitButtonsOf(form){
  return $$('button,input',form).filter(el=>{
    const type=String(el.type||'').toLowerCase();
    return type==='submit'||(el.tagName==='BUTTON'&&!type);
  });
}
function touchSubmitLock(form){
  const lock=form&&SUBMIT_LOCKS.get(form);
  if(lock){ lock.lastActivity=Date.now(); lock.apiSeen=true; }
}
function unlockSubmitForm(form){
  const lock=SUBMIT_LOCKS.get(form);
  if(!lock) return;
  if(lock.timer) clearTimeout(lock.timer);
  lock.buttons.forEach(item=>{
    item.el.disabled=item.disabled;
    item.el.removeAttribute('aria-disabled');
    item.el.classList.remove('is-submitting');
    if(item.el.dataset) delete item.el.dataset.submitting;
  });
  if(form.dataset) delete form.dataset.submitting;
  form.removeAttribute('aria-busy');
  SUBMIT_LOCKS.delete(form);
}
function scheduleSubmitUnlock(form){
  const lock=SUBMIT_LOCKS.get(form);
  if(!lock) return;
  if(lock.timer) clearTimeout(lock.timer);
  lock.timer=setTimeout(()=>{
    const current=SUBMIT_LOCKS.get(form);
    if(!current) return;
    if(!form.isConnected){ unlockSubmitForm(form); return; }
    const modalOpen=!!($('#modal-root')&&$('#modal-root').innerHTML.trim());
    const waitingConfirm=modalOpen&&!current.inModal;
    const idleFor=Date.now()-current.lastActivity;
    const age=Date.now()-current.startedAt;
    if(PENDING_API_CALLS>0||waitingConfirm||age<650||idleFor<650){
      scheduleSubmitUnlock(form);
      return;
    }
    unlockSubmitForm(form);
  },180);
}
function lockSubmitForm(form){
  if(SUBMIT_LOCKS.has(form)) return false;
  const buttons=submitButtonsOf(form).map(el=>({el:el,disabled:!!el.disabled}));
  buttons.forEach(item=>{
    item.el.disabled=true;
    item.el.setAttribute('aria-disabled','true');
    item.el.classList.add('is-submitting');
    if(item.el.dataset) item.el.dataset.submitting='1';
  });
  if(form.dataset) form.dataset.submitting='1';
  form.setAttribute('aria-busy','true');
  SUBMIT_LOCKS.set(form,{buttons:buttons,startedAt:Date.now(),
    lastActivity:Date.now(),apiSeen:false,timer:null,
    inModal:!!(form.closest&&form.closest('#modal-root'))});
  scheduleSubmitUnlock(form);
  return true;
}
document.addEventListener('click',e=>{
  const btn=e.target&&e.target.closest
    ?e.target.closest('button,input[type="submit"]'):null;
  const form=btn&&btn.form;
  if(form&&SUBMIT_LOCKS.has(form)){
    e.preventDefault();
    e.stopImmediatePropagation();
  }
},true);
document.addEventListener('submit',e=>{
  const form=e.target;
  if(!form||form.tagName!=='FORM') return;
  if(SUBMIT_LOCKS.has(form)){
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  lockSubmitForm(form);
  if(!isTrackedForm(form)) return;
  snapshotForms(false);
  CURRENT_SUBMIT_FORM={key:formKey(form),form:form,startedAt:Date.now(),lastActivity:Date.now()};
},true);
const sleepMs = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function waitForWorkToSettle(opts){
  opts=opts||{};
  const started=Date.now();
  let stable=0;
  while(true){
    const modalOpen=!!($('#modal-root')&&$('#modal-root').innerHTML.trim());
    const submitRecent=!!(CURRENT_SUBMIT_FORM&&
      Date.now()-CURRENT_SUBMIT_FORM.lastActivity<700);
    const busy=PENDING_API_CALLS>0||submitRecent||(opts.waitModal&&modalOpen);
    if(!busy){
      stable++;
      if(stable>=3) return true;
    }else stable=0;
    if(opts.timeoutMs&&Date.now()-started>opts.timeoutMs) return false;
    await sleepMs(120);
  }
}
async function saveUnsavedInputsBeforeClose(){
  await waitForWorkToSettle({waitModal:false});
  for(let round=0;round<12;round++){
    const modalRoot=$('#modal-root');
    const modalOpen=!!(modalRoot&&modalRoot.innerHTML.trim());
    const dirty=dirtyForms();
    const importUnsaved=importDraftUnsaved();
    if(modalOpen&&!importUnsaved&&!dirty.some(x=>x.form.closest('#modal-root'))){
      return {ok:false,error:'فيه رسالة أو شاشة مفتوحة دلوقتي — خلّصها أو اقفلها الأول، وبعدين اقفل البرنامج'};
    }
    if(importUnsaved){
      const plan=(typeof importPlan==='function')?importPlan():null;
      const valid=plan?(plan.itemsToSave||[]).length:0;
      const errors=plan&&plan.summary?num(plan.summary.errors):0;
      if(!valid)
        return {ok:false,error:'ملف الاستيراد مفيهوش صفوف صالحة للحفظ — راجع الأخطاء والتكرار الأول'};
      const btn=$('#party-import-confirm');
      if(!btn||btn.disabled)
        return {ok:false,error:'مش قادر أكد الاستيراد دلوقتي — راجع شاشة الاستيراد الأول'};
      btn.click();
      await waitForWorkToSettle({waitModal:false});
      if($('#party-import-confirm'))
        return {ok:false,error:'الاستيراد ما تمش — راجع الرسالة اللي ظهرت وصحح الملف الأول'};
      if(errors>0)
        return {ok:false,error:'اتحفظت الصفوف الصحيحة، بس فيه '+fmt(errors)+
          ' صف فيهم أخطاء — البرنامج هيفضل مفتوح عشان تشوف تقرير الاستيراد وتصلحهم'};
      continue;
    }
    if(!dirty.length) return {ok:true};
    const next=dirty[0];
    if(next.form.id==='wipe-form'){
      return {ok:false,error:'خانة مسح كل البيانات مكتوب فيها باسورد — الحفظ التلقائي مش هيمسح البيانات. امسح الباسورد أو نفّذ المسح بنفسك لو ده قصدك'};
    }
    const beforeKey=next.key;
    const beforeSerialized=serializeForm(next.form);
    if(typeof next.form.requestSubmit==='function') next.form.requestSubmit();
    else next.form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await waitForWorkToSettle({waitModal:true});
    snapshotForms(false);
    const still=dirtyForms().find(x=>x.key===beforeKey);
    if(still&&serializeForm(still.form)===beforeSerialized&&
        !SAVED_FORM_KEYS.has(beforeKey)){
      try{ still.form.scrollIntoView({behavior:'smooth',block:'center'}); }catch(e){}
      const first=still.form.querySelector('input:not([type="hidden"]),select,textarea');
      if(first) first.focus();
      return {ok:false,error:'لسه فيه بيانات في «'+next.label+
        '» ما اتحفظتش — راجع الرسالة اللي ظهرت وكمّل الناقص، والبرنامج هيفضل مفتوح'};
    }
  }
  return {ok:false,error:'لسه فيه مدخلات غير محفوظة — البرنامج هيفضل مفتوح عشان ما تضيعش'};
}
async function confirmProgramClose(){
  const r=await apiCall('confirmClose',{});
  if(r&&r.ok===false) toast(r.error||'مش قادر أقفل البرنامج دلوقتي','error');
  return !(r&&r.ok===false);
}
async function handleCloseChoice(choice){
  if(choice==='cancel'){
    await apiCall('closePromptCancel',{});
    return;
  }
  if(choice==='discard'){
    /* عملية حفظ بدأت فعلًا قبل اختيار الإغلاق لازم تخلص الأول
     * عشان ما نقفلش في نص كتابة قاعدة البيانات. */
    await waitForWorkToSettle({waitModal:false});
    await confirmProgramClose();
    return;
  }
  CLOSE_SAVE_ACTIVE=true;
  try{
    const r=await saveUnsavedInputsBeforeClose();
    if(!r.ok){
      toast(r.error||'ما اتحفظتش كل المدخلات — البرنامج هيفضل مفتوح','error');
      await apiCall('closePromptCancel',{});
      return;
    }
    await confirmProgramClose();
  }finally{ CLOSE_SAVE_ACTIVE=false; }
}
function showClosePrompt(){
  if(CLOSE_PROMPT_OPEN||CLOSE_SAVE_ACTIVE) return;
  CLOSE_PROMPT_OPEN=true;
  apiCall('closePromptShown',{}).catch(()=>{});
  const labels=unsavedLabels();
  let root=$('#close-prompt-root');
  if(!root){ root=document.createElement('div'); root.id='close-prompt-root';
    document.body.appendChild(root); }
  root.innerHTML='<div class="modal-back close-prompt-back"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="close-prompt-title">'
    +'<h2 id="close-prompt-title">هل تريد الحفظ؟</h2>'
    +(labels.length
      ? '<p class="muted">فيه مدخلات لسه ما اتحفظتش في: <b>'+esc(labels.join('، '))+'</b>. '
        +'لو اخترت «حفظ وإغلاق» هحفظها الأول، ولو الحفظ ناقص أو فشل البرنامج هيفضل مفتوح.</p>'
      : '<p class="muted">مفيش مدخلات غير محفوظة دلوقتي.</p>')
    +'<div class="actions" style="margin-top:22px;flex-wrap:wrap">'
    +'<button type="button" class="btn" data-close-choice="save">حفظ وإغلاق</button>'
    +'<button type="button" class="btn red" data-close-choice="discard">إغلاق بدون حفظ</button>'
    +'<button type="button" class="btn gray" data-close-choice="cancel">إلغاء</button>'
    +'</div></div></div>';
  translateDom(root);
  const done=choice=>{
    root.innerHTML=''; CLOSE_PROMPT_OPEN=false;
    handleCloseChoice(choice);
  };
  $$('[data-close-choice]',root).forEach(btn=>
    btn.addEventListener('click',()=>done(btn.getAttribute('data-close-choice'))));
  $('.close-prompt-back',root).addEventListener('click',e=>{
    if(e.target.classList.contains('close-prompt-back')) done('cancel');
  });
  root.addEventListener('keydown',e=>{
    if(e.key==='Escape') done('cancel');
  });
  const first=$('[data-close-choice="save"]',root);
  if(first) first.focus();
}
if(window.api&&typeof window.api.onCloseRequest==='function')
  window.api.onCloseRequest(showClosePrompt);
window.addEventListener('beforeunload',e=>{
  /* نسخة المتصفح لا تسمح برسالة مخصصة بثلاثة اختيارات؛
   * نطلب تأكيد المتصفح القياسي عند وجود مدخلات غير محفوظة فقط. */
  if(hasUnsavedInputs()){
    e.preventDefault();
    e.returnValue='';
  }
});
let formSnapshotTimer=null;
function scheduleFormSnapshot(){
  clearTimeout(formSnapshotTimer);
  formSnapshotTimer=setTimeout(()=>snapshotForms(false),0);
}
if(window.MutationObserver){
  const formObserver=new MutationObserver(scheduleFormSnapshot);
  const observeForms=()=>{
    ['app','modal-root'].forEach(id=>{
      const el=document.getElementById(id);
      if(el) formObserver.observe(el,{childList:true,subtree:true});
    });
  };
  if(document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',observeForms);
  else observeForms();
}

/* ---------- عناصر واجهة مشتركة ---------- */
function options(list,value,labelFn,emptyLabel){
  let h=emptyLabel!=null?'<option value="">'+esc(emptyLabel)+'</option>':'';
  list.forEach(it=>{
    const v=typeof it==='object'?it.id:it;
    const t=labelFn?labelFn(it):(typeof it==='object'?it.name:it);
    h+='<option value="'+esc(v)+'"'+(String(v)===String(value||'')?' selected':'')+'>'+esc(t)+'</option>';
  });
  return h;
}
function field(label,inner,hint){
  /* v26.0.3: التلميح تحت الخانة لا داخل التسمية، حتى لا تطول
   * تسمية عن جارتها وتنزل خانة وتطلع اللي جنبها. */
  return '<div class="field"><label>'+esc(label)+'</label>'+inner
    +(hint?'<div class="hint field-hint">'+esc(hint)+'</div>':'')+'</div>';
}
const inp=(name,val,type,attrs)=>{
  /* v26.0.4: حد طول للبيان/الملاحظات الرئيسية من الواجهة نفسها،
   * بنفس ارتفاع ومحاذاة الخانات زي ما هي. */
  const extra=(['description','notes','note'].includes(name)&&
    !/maxlength/.test(attrs||''))?' maxlength="500"':'';
  return '<input name="'+esc(name)+'" type="'+esc(type||'text')+'" value="'+esc(val==null?'':val)+'" '+(attrs||'')+extra+'>';
};
const sel=(name,opts)=>'<select name="'+esc(name)+'">'+opts+'</select>';
/* ---------- v26: القائمة قبل فورم الإضافة ---------- */
function isListFormOpen(key,forceOpen){
  return !!forceOpen||LIST_FORM_OPEN.has(key);
}
function listAddButton(key,label,section,formId,forceOpen){
  const open=isListFormOpen(key,forceOpen);
  if(!open&&section&&!can(section,'create')) return '';
  if(forceOpen){
    return '<div class="actions no-print list-add-bar">'
      +'<button type="button" class="btn gray" data-act="scroll-list-form"'
      +(formId?' data-form-id="'+esc(formId)+'"':'')+'>'
      +icon('doc')+' النموذج مفتوح تحت القائمة</button>'
      +'<span class="muted">القائمة قدامك الأول، ونموذج الإضافة / التعديل تحتها</span></div>';
  }
  return '<div class="actions no-print list-add-bar">'
    +'<button type="button" class="btn '+(open?'gray':'')+'" data-act="toggle-list-form" data-key="'+esc(key)+'"'
    +(formId?' data-form-id="'+esc(formId)+'"':'')+' aria-expanded="'+(open?'true':'false')+'">'
    +icon(open?'doc':'plus')+' '+(open?'إخفاء نموذج الإضافة':esc(label))+'</button>'
    +(open?'':'<span class="muted">القائمة قدامك الأول — دوس الزر لما تحب تضيف</span>')
    +'</div>';
}
function focusFormById(formId){
  const f=formId?document.getElementById(formId):null;
  if(!f) return;
  try{ f.scrollIntoView({behavior:'smooth',block:'start'}); }catch(e){}
  const first=f.querySelector('input:not([type="hidden"]):not([readonly]),select,textarea');
  if(first) setTimeout(()=>{ try{first.focus({preventScroll:true});}catch(e){} },80);
}
function emptyState(msg){
  return '<div class="empty"><span class="ic-big">'+icon('doc')+'</span>'+esc(msg)+'</div>';
}
function balanceWords(bal,kind){
  if(Math.abs(bal)<0.005) return '<span class="badge gray">خالص — مفيش حاجة</span>';
  if(bal>0) return '<span class="in">ليا عنده '+money(bal)+'</span>';
  return '<span class="out">عليا له '+money(-bal)+'</span>';
}
function statusBadge(text,cls){ return '<span class="badge '+safeCls(cls||'gray')+'">'+esc(text)+'</span>'; }
function projectStatusInfo(pr){
  const raw=String(pr.status||'active');
  const label=PROJECT_STATUS[raw]||raw;
  let cls='green';
  if(/تشطيب|finishing/.test(raw+label)) cls='blue';
  else if(/متوقف|paused|stopped/.test(raw+label)) cls='amber';
  else if(/منتهي|done|finished/.test(raw+label)) cls='gray';
  return { label:label, cls:cls };
}
function projectCode(pr,idx){
  const m=String(pr.id||'').match(/(\d{3,})/);
  return 'P-'+(m?m[1]:(1024+idx));
}
function printHead(title){
  return '<div class="print-head"><div class="co">'+esc(companyName())+'</div>'
    +'<div class="ti">'+esc(title)+'</div><div>تاريخ الطباعة: '+fmtDate(todayISO())+'</div></div>';
}
function downloadFile(filename,content,mime){
  const blob=new Blob(['\ufeff'+content],{type:mime||'text/plain;charset=utf-8'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=filename;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },400);
}
/* م8 خطوة 26.1.2: csvCell في ui-helpers، والبديل هنا مطابق.
 * خلية كنص تبدأ بـ = + - @ (بعد مسافات) ممكن Excel ينفذها
 * كصيغة — بنعطلها بعلامة '. الأرقام البحتة (منها السالب)
 * بتتساب زي ما هي عشان تفضل قابلة للجمع. */
const csvCell=(ErpUi&&ErpUi.csvCell)||function(c){
  let s=String(c==null?'':c);
  const t=s.replace(/^\s+/,'');
  const isNum=/^-?\d[\d,]*(\.\d+)?$/.test(t);
  if(!isNum&&/^[=+\-@\t\r]/.test(t)) s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
};
const csvLine = arr => arr.map(csvCell).join(',');

/* ---------- تصدير واستيراد شامل Excel / CSV / PDF (v21) ---------- */
const DT = () => window.DataTransfer || {};
const PARTY_DATASET = { client:'clients', supplier:'suppliers',
  contractor:'contractors', employee:'employees', worker:'workers' };
const DATASET_SECTION = { clients:'clients', suppliers:'suppliers',
  contractors:'contractors', employees:'employees', workers:'workers',
  projects:'projects', billings:'billings', checks:'checks',
  accounts:'accounts', accountMovements:'accounts', transactions:'vouchers',
  advances:'advances', warehouseMaterials:'warehouse', stockMoves:'warehouse',
  budgets:'projects', chartAccounts:'accountant', journalEntries:'accountant',
  trialBalance:'accountant', accountLedgers:'accountant',
  openingEntries:'accountant', manualEntries:'accountant',
  periodClosing:'accountant', auditLog:'accountant', currencies:'accountant',
  incomeStatement:'accountant', balanceSheet:'accountant' };
let IMPORT_DRAFT = null;
function downloadBytes(filename,bytes,mime){
  const blob=new Blob([bytes],{type:mime||'application/octet-stream'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=filename;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },600);
}
function exportStamp(){
  const d=new Date(), p=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes());
}
function exportFilename(title,ext){
  const clean=String(title||'بيانات').replace(/[\\/:*?"<>|]/g,'-').trim()||'بيانات';
  return clean+'-'+exportStamp()+'.'+ext;
}
function datasetSection(ds){
  return DATASET_SECTION[ds&&ds.id]||(ds&&ds.section)||'settings';
}
function allExportDatasets(){
  if(typeof DT().exportDatasets!=='function') return [];
  let list=[];
  try{ list=DT().exportDatasets(S,L())||[]; }catch(e){ list=[]; }
  return list.filter(ds=>ds&&can(datasetSection(ds),'export'));
}
function exportDatasetById(id){
  return allExportDatasets().find(ds=>ds.id===id)||null;
}
function datasetRows(ds){
  const cols=(ds&&ds.columns)||[];
  const rows=((ds&&ds.rows)||[]).map(r=>Array.isArray(r)?r:cols.map(c=>r?r[c]:''));
  if(cols.length&&rows.length&&rows[0].length===cols.length&&
     rows[0].every((v,i)=>String(v)==String(cols[i]))) return rows;
  return cols.length?[cols].concat(rows):rows;
}
async function auditExport(title,section,format,rows){
  try{ await apiCall('recordExport',{title:title,section:section,format:format,rows:rows}); }
  catch(e){}
}
function exportToolbarHtml(datasetIds,opts){
  opts=opts||{};
  const ids=(Array.isArray(datasetIds)?datasetIds:[datasetIds]).filter(Boolean);
  const available=ids.map(id=>({id:id,section:DATASET_SECTION[id]||opts.section||'settings'}))
    .filter(x=>can(x.section,'export'));
  const kind=opts.kind||'';
  const section=opts.section||(available[0]&&available[0].section)||'settings';
  const canImport=kind&&['client','supplier','contractor','employee','worker','budgets','chartAccounts'].includes(kind)&&can(section,'import');
  if(!available.length&&!canImport) return '';
  let h='<div class="card no-print" style="padding:16px 20px;margin-bottom:18px">'
    +'<div class="actions" style="margin:0;align-items:center">'
    +'<b>'+icon('download')+' تصدير واستيراد</b>';
  available.forEach(x=>{
    const ds=exportDatasetById(x.id);
    const title=ds?ds.title:x.id;
    h+='<span class="muted">'+esc(title)+':</span>'
      +'<button type="button" class="btn blue small-btn" data-act="export-dataset" data-id="'+esc(x.id)+'" data-format="xlsx">Excel</button>'
      +'<button type="button" class="btn white small-btn" data-act="export-dataset" data-id="'+esc(x.id)+'" data-format="csv">CSV</button>'
      +(canPrint(x.section)?'<button type="button" class="btn navy small-btn" data-act="export-dataset" data-id="'+esc(x.id)+'" data-format="pdf">PDF</button>':'');
  });
  if(canImport){
    h+='<button type="button" class="btn amber small-btn" data-act="import-generic" data-kind="'+esc(kind)+'">'
      +icon('up')+' استيراد من Excel / CSV</button>'
      +'<button type="button" class="btn white small-btn" data-act="import-template" data-kind="'+esc(kind)+'" data-format="xlsx">قالب Excel</button>'
      +'<button type="button" class="btn white small-btn" data-act="import-template" data-kind="'+esc(kind)+'" data-format="csv">قالب CSV</button>';
  }
  return h+'</div></div>';
}
async function exportOneDataset(ds,format){
  if(!ds) return toast('البيانات دي مش متاحة لصلاحيتك أو لسه فاضية','error');
  if(!can(datasetSection(ds),'export'))
    return toast('صلاحيتك لا تسمح بتصدير البيانات دي — اطلب من المدير يفعّل «تصدير» لك','error');
  const rows=datasetRows(ds);
  const title=ds.title||ds.sheetName||ds.id;
  try{
    if(format==='pdf'&&!canPrint(datasetSection(ds)))
    return toast('صلاحيتك لا تسمح بطباعة البيانات دي — اطلب من المدير يفعّل «طباعة» لك','error');
  if(format==='xlsx'){
      if(typeof DT().makeXlsx!=='function') throw new Error('وحدة Excel مش متاحة');
      const bytes=DT().makeXlsx([{name:ds.sheetName||title,rows:rows,rtl:uiLang()!=='en'}]);
      downloadBytes(exportFilename(title,'xlsx'),bytes,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }else if(format==='csv'){
      const text=typeof DT().makeCsv==='function'?DT().makeCsv(rows):rows.map(csvLine).join('\r\n');
      downloadFile(exportFilename(title,'csv'),text,'text/csv;charset=utf-8');
    }else if(format==='pdf'){
      await printDatasets([ds],title,exportFilename(title,'pdf'));
    }else return;
    await auditExport(title,datasetSection(ds),format,Math.max(0,rows.length-1));
    toast('اتصدّر '+title+' ✓','success');
  }catch(e){ toast('مش قادر أصدّر الملف: '+(e&&e.message||e),'error'); }
}
async function exportAllData(format){
  if(format==='pdf'&&!canPrint('settings'))
    return toast('صلاحيتك لا تسمح بطباعة كل البيانات — اطلب من المدير يفعّل «طباعة» لك','error');
  const datasets=allExportDatasets();
  if(!datasets.length) return toast('مفيش بيانات متاحة لصلاحيتك للتصدير','error');
  const title='كل بيانات البرنامج';
  try{
    if(format==='xlsx'){
      const bytes=DT().makeXlsx(datasets.map(ds=>({
        name:ds.sheetName||ds.title||ds.id,rows:datasetRows(ds),rtl:uiLang()!=='en'})));
      downloadBytes(exportFilename(title,'xlsx'),bytes,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }else if(format==='csv'){
      const files=datasets.map(ds=>({name:exportFilename(ds.title||ds.id,'csv'),
        data:'\ufeff'+(typeof DT().makeCsv==='function'?DT().makeCsv(datasetRows(ds))
          :datasetRows(ds).map(csvLine).join('\r\n'))}));
      downloadBytes(exportFilename(title+'-CSV','zip'),DT().zipStore(files),'application/zip');
    }else if(format==='pdf'){
      await printDatasets(datasets,title,exportFilename(title,'pdf'));
    }else return;
    await auditExport(title,'settings',format,
      datasets.reduce((s,ds)=>s+Math.max(0,datasetRows(ds).length-1),0));
    toast('اتصدّرت كل البيانات المتاحة لصلاحيتك ✓','success');
  }catch(e){ toast('مش قادر أصدّر كل البيانات: '+(e&&e.message||e),'error'); }
}
function printDatasetTable(ds){
  const rows=datasetRows(ds);
  if(!rows.length) return '<h2>'+esc(ds.title||ds.id)+'</h2><p>مفيش بيانات</p>';
  const head=rows[0], body=rows.slice(1);
  return '<section class="print-dataset"><h2>'+esc(ds.title||ds.sheetName||ds.id)+'</h2>'
    +'<div class="table-wrap"><table><thead><tr>'
    +head.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'
    +body.map(r=>'<tr>'+head.map((c,i)=>{
      const v=r[i];
      const isNum=typeof v==='number'&&isFinite(v);
      return '<td'+(isNum?' class="amt"':'')+'>'+esc(isNum?fmt(v):(v==null?'':v))+'</td>';
    }).join('')+'</tr>').join('')
    +'</tbody></table></div></section>';
}
async function printDatasets(datasets,title,filename){
  let root=$('#print-export-root');
  if(!root){ root=document.createElement('div'); root.id='print-export-root'; document.body.appendChild(root); }
  root.innerHTML=printHead(title)+datasets.map(printDatasetTable).join('');
  document.body.classList.add('printing-dataset');
  try{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const landscape=datasets.some(ds=>(ds.columns||[]).length>7);
    const r=await apiCall('savePdf',{filename:filename||exportFilename(title,'pdf'),landscape:landscape});
    if(r&&r.ok&&!r.canceled){ toast('اتحفظ ملف PDF ✓','success'); return r; }
    if(r&&r.canceled) return r;
    /* نسخة المتصفح: نافذة الطباعة وفيها حفظ PDF */
    window.print();
    return {ok:true,browserPrint:true};
  }finally{
    setTimeout(()=>{ document.body.classList.remove('printing-dataset'); root.innerHTML=''; },800);
  }
}
async function printCurrentStatementPdf(title){
  await withPrintExpanded(async()=>{
    const r=await apiCall('savePdf',{filename:exportFilename(title||'كشف حساب','pdf'),landscape:true});
    if(r&&r.ok&&!r.canceled){ toast('اتحفظ كشف الحساب PDF ✓','success'); return; }
    if(r&&r.canceled) return;
    window.print();
  });
}
function statementExportDataset(type,id,title){
  if(typeof DT().statementDataset==='function'){
    try{
      const ds=DT().statementDataset(S,L(),{type:type,id:id,title:title,
        projectFilter:view.params.stmtProject||'',partyFilter:view.params.stmtParty||''});
      if(ds) return ds;
    }catch(e){}
  }
  const d=statementViewData(type,id), st=d.st, shown=d.shown;
  const columns=['التاريخ','رقم الإذن','البيان','المشروع','كود المشروع','الجهة','كود الجهة',
    'المسؤول عن الصرف','وارد','منصرف','الرصيد'];
  const rows=[['','','رصيد أول المدة','','','','','','','',num(st.opening)]];
  (shown.rows||[]).forEach(r=>rows.push([r.date||'',r.voucherNo||'',r.description||'',
    statementProjectLabel(r),r.projectCode||(r.projectCodes||[]).join('، '),
    statementPartyLabel(r),r.partyCode||(r.partyCodes||[]).join('، '),r.responsible||'',
    num(r.in),num(r.out),num(r.balance)]));
  rows.push(['','','إجمالي الحركات المعروضة','','','','','',num(shown.totalIn),num(shown.totalOut),'']);
  rows.push(['','','الرصيد الحالي الرسمي','','','','','','','',num(st.closing)]);
  return {id:'statement',title:(title||'كشف حساب')+(shown.filtered?' — '+d.filterLabel:''),
    sheetName:'كشف حساب',section:type==='project'?'projects':'reports',columns:columns,rows:rows};
}
function accountExportDataset(acc){
  if(typeof DT().statementDataset==='function'){
    try{
      const st=accountStatementState(view.params);
      const ds=st.kind?null:DT().statementDataset(S,L(),Object.assign({type:'account',id:acc.id,
        title:'كشف حساب '+acc.name,projectFilter:st.projectId||'',
        partyFilter:st.partyId||''},st));
      if(ds) return ds;
    }catch(e){}
  }
  const st=accountStatementData(acc,view.params);
  const columns=['التاريخ','رقم الإذن','نوع الحركة','البيان','الجهة','المشروع',
    'طريقة الدفع','المسؤول','داخل','خارج','الرصيد الجاري'];
  const rows=[['','','','رصيد أول الفترة','','','','','','',num(st.opening)]];
  (st.rows||[]).forEach(r=>rows.push([r.date||'',r.voucherNo||'',
    TX_KIND_LABELS[r.kind]||r.kind||'',r.description||'',
    (r.partyNames||[]).join('، '),(r.projectNames||[]).join('، '),
    (r.methods||[]).join('، '),r.responsible||'',num(r.in),num(r.out),num(r.balance)]));
  rows.push(['','','','إجمالي داخل الفترة','','','','',num(st.totalIn),num(st.totalOut),'']);
  rows.push(['','','','رصيد آخر الفترة','','','','','','',num(st.closing)]);
  return {id:'accountStatement',title:'كشف حساب '+acc.name+' — '+accountStatementPeriodLabel(st),
    sheetName:'كشف حساب',section:'accounts',columns:columns,rows:rows};
}
function partyKindLabel(kind){
  return {client:'العملاء',supplier:'الموردين',contractor:'المقاولين',
    employee:'الموظفين والمهندسين',worker:'العمال',
    budgets:'بنود الخطة والموازنة',chartAccounts:'دليل الحسابات'}[kind]||'الجهات';
}
function partyKindSection(kind){
  return {client:'clients',supplier:'suppliers',contractor:'contractors',
    employee:'employees',worker:'workers',budgets:'projects',
    chartAccounts:'accountant'}[kind]||'clients';
}
function downloadImportTemplate(kind,format){
  const rows=(kind==='budgets'||kind==='chartAccounts')
    ?(typeof DT().genericTemplateRows==='function'?DT().genericTemplateRows(kind):[['الاسم']])
    :(typeof DT().templateRows==='function'?DT().templateRows(kind):[['الاسم','الموبايل']]);
  const title='قالب استيراد '+partyKindLabel(kind);
  if(format==='csv'){
    downloadFile(exportFilename(title,'csv'),
      typeof DT().makeCsv==='function'?DT().makeCsv(rows):rows.map(csvLine).join('\r\n'),
      'text/csv;charset=utf-8');
  }else{
    downloadBytes(exportFilename(title,'xlsx'),
      DT().makeXlsx([{name:partyKindLabel(kind),rows:rows,rtl:uiLang()!=='en'}]),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
  toast('اتنزّل قالب الاستيراد — املاه وارفعه من زرار الاستيراد','success');
}
function importPlan(){
  if(!IMPORT_DRAFT||!IMPORT_DRAFT.rows) return null;
  try{
    if(IMPORT_DRAFT.kind==='budgets')
      return DT().planBudgetImport({rows:IMPORT_DRAFT.rows,projects:projects(),
        existingBudgets:budgets(),duplicateMode:IMPORT_DRAFT.duplicateMode,
        idFactory:()=>uid('bud')});
    if(IMPORT_DRAFT.kind==='chartAccounts')
      return DT().planChartImport({rows:IMPORT_DRAFT.rows,
        existingChartAccounts:(S&&S.chartAccounts)||[],
        systemCodes:((L().CHART)||[]).map(c=>c.code),
        duplicateMode:IMPORT_DRAFT.duplicateMode});
    return DT().planPartyImport({kind:IMPORT_DRAFT.kind,rows:IMPORT_DRAFT.rows,
      existingParties:parties(),projects:projects(),
      duplicateMode:IMPORT_DRAFT.duplicateMode,idFactory:()=>uid('pty')});
  }catch(e){ return {ok:false,preview:[],summary:{},errors:[String(e&&e.message||e)]}; }
}
function openImportParties(kind){
  if(!can(partyKindSection(kind),'import'))
    return toast('صلاحيتك لا تسمح باستيراد '+partyKindLabel(kind),'error');
  IMPORT_DRAFT={kind:kind,fileName:'',sheets:[],sheetIndex:0,rows:null,duplicateMode:'skip'};
  renderImportModal();
}
function renderImportModal(){
  const root=$('#modal-root'); if(!root||!IMPORT_DRAFT) return;
  const kind=IMPORT_DRAFT.kind, plan=importPlan();
  const sum=(plan&&plan.summary)||{};
  const canUpdate=can(partyKindSection(kind),'edit');
  let h='<div class="modal-back"><div class="modal modal-wide"><h2>استيراد '+esc(partyKindLabel(kind))+' من Excel / CSV</h2>'
    +'<p class="muted">اختار ملف من جهازك، راجع المعاينة والأخطاء والتكرار، وبعدين أكّد الحفظ. '
    +'قبل الحفظ هتتاخد نسخة أمان تلقائيًا، والصفوف الغلط مش هتفسد الصح.</p>'
    +'<div class="actions">'
    +'<label class="btn blue" style="cursor:pointer">'+icon('up')+' اختيار ملف Excel / CSV'
    +'<input type="file" id="party-import-file" accept=".xlsx,.csv,.tsv,.txt" style="display:none"></label>'
    +'<button type="button" class="btn white" data-import-template="xlsx">قالب Excel</button>'
    +'<button type="button" class="btn white" data-import-template="csv">قالب CSV</button>'
    +(IMPORT_DRAFT.fileName?'<span class="muted">الملف: <b>'+esc(IMPORT_DRAFT.fileName)+'</b></span>':'')
    +'</div>';
  if(IMPORT_DRAFT.sheets.length>1){
    h+='<div class="field"><label>الشيت اللي هنستورد منه</label><select id="party-import-sheet">'
      +IMPORT_DRAFT.sheets.map((sh,i)=>'<option value="'+i+'"'
        +(i===IMPORT_DRAFT.sheetIndex?' selected':'')+'>'+esc(sh.name||('شيت '+(i+1)))+'</option>').join('')
      +'</select></div>';
  }
  h+='<div class="field"><label>لو السجل موجود قبل كده (بالاسم أو الكود أو الموبايل)</label>'
    +'<label class="check-line"><input type="radio" name="dup-mode" value="skip"'
    +(IMPORT_DRAFT.duplicateMode==='skip'?' checked':'')+'><span>تخطي المكرر وسيب القديم زي ما هو</span></label>'
    +'<label class="check-line"><input type="radio" name="dup-mode" value="update"'
    +(IMPORT_DRAFT.duplicateMode==='update'?' checked':'')+(canUpdate?'':' disabled')
    +'><span>تحديث القديم ببيانات الملف'+(canUpdate?'':' — محتاج صلاحية تعديل')+'</span></label></div>';
  if(plan&&IMPORT_DRAFT.rows){
    h+='<div class="grid grid-4" style="margin:16px 0">'
      +'<div class="stat-mini blue"><div class="label">كل الصفوف</div><div class="value">'+fmtCount(sum.total)+'</div></div>'
      +'<div class="stat-mini green"><div class="label">جديد هيتحفظ</div><div class="value">'+fmtCount(sum.new)+'</div></div>'
      +'<div class="stat-mini amber"><div class="label">مكرر</div><div class="value">'+fmtCount(sum.duplicates)+'</div></div>'
      +'<div class="stat-mini red"><div class="label">أخطاء</div><div class="value">'+fmtCount(sum.errors)+'</div></div></div>';
    if((plan.errors||[]).length)
      h+='<div class="alert red">'+icon('alert')+'<span>'+esc(plan.errors.join(' — '))+'</span></div>';
    const preview=(plan.preview||[]).slice(0,100);
    if(preview.length){
      h+='<div class="table-wrap" style="max-height:42vh;overflow:auto"><table><thead><tr>'
        +'<th>الصف</th><th>الحالة</th><th>الكود</th><th>الاسم</th><th>الموبايل</th><th>ملحوظة</th></tr></thead><tbody>'
        +preview.map(r=>{
          const label={new:'جديد',duplicate:'مكرر — هيتخطى',update:'تحديث',error:'خطأ'}[r.status]||r.status;
          const cls=r.status==='error'?'red':r.status==='new'?'green':r.status==='update'?'blue':'amber';
          const notes=[].concat(r.errors||[],r.warnings||[],
            r.matchReason?['مطابق: '+r.matchReason]:[]).join(' — ');
          return '<tr><td>'+fmtCount(r.rowNumber)+'</td><td>'+statusBadge(label,cls)+'</td>'
            +'<td class="num">'+esc(r.code||'—')+'</td><td><b>'+esc(r.name||'—')+'</b></td>'
            +'<td class="num">'+esc(r.phone||'—')+'</td><td>'+esc(notes||'—')+'</td></tr>';
        }).join('')+'</tbody></table></div>';
      if((plan.preview||[]).length>100)
        h+='<p class="muted">المعاينة عارضة أول 100 صف بس، والحفظ هيشمل كل الصفوف الصحيحة.</p>';
    }
  }else{
    h+='<div class="alert amber">'+icon('alert')+'<span>لسه ما اخترتش ملف. نزّل القالب لو عايز الأعمدة جاهزة بالعربي.</span></div>';
  }
  const valid=plan?(plan.itemsToSave||[]).length:0;
  h+='<div class="actions" style="margin-top:22px">'
    +'<button type="button" class="btn" id="party-import-confirm"'+(valid?'':' disabled')+'>'
    +'تأكيد الاستيراد وحفظ '+fmtCount(valid)+' صف</button>'
    +'<button type="button" class="btn gray" id="party-import-cancel">إلغاء</button></div>'
    +'</div></div>';
  root.innerHTML=h; translateDom(root); snapshotForms(false);
  const file=$('#party-import-file',root);
  if(file) file.addEventListener('change',async()=>{
    const f=file.files&&file.files[0]; if(!f) return;
    try{
      IMPORT_DRAFT.fileName=f.name;
      const buf=await f.arrayBuffer();
      if(/\.xlsx$/i.test(f.name)){
        IMPORT_DRAFT.sheets=await DT().parseXlsx(new Uint8Array(buf));
      }else{
        const text=new TextDecoder('utf-8').decode(buf);
        IMPORT_DRAFT.sheets=[{name:'CSV',rows:DT().parseCsv(text)}];
      }
      if(!IMPORT_DRAFT.sheets.length) throw new Error('الملف مفيهوش شيتات أو صفوف');
      IMPORT_DRAFT.sheetIndex=0;
      IMPORT_DRAFT.rows=IMPORT_DRAFT.sheets[0].rows||[];
    }catch(e){
      IMPORT_DRAFT.sheets=[]; IMPORT_DRAFT.rows=null;
      toast('مش قادر أقرأ الملف: '+(e&&e.message||e),'error');
    }
    renderImportModal();
  });
  const sheet=$('#party-import-sheet',root);
  if(sheet) sheet.addEventListener('change',()=>{
    IMPORT_DRAFT.sheetIndex=num(sheet.value);
    IMPORT_DRAFT.rows=(IMPORT_DRAFT.sheets[IMPORT_DRAFT.sheetIndex]||{}).rows||[];
    renderImportModal();
  });
  $$('input[name="dup-mode"]',root).forEach(r=>r.addEventListener('change',()=>{
    IMPORT_DRAFT.duplicateMode=r.value; renderImportModal();
  }));
  $$('[data-import-template]',root).forEach(b=>b.addEventListener('click',()=>
    downloadImportTemplate(kind,b.getAttribute('data-import-template'))));
  const cancel=$('#party-import-cancel',root);
  if(cancel) cancel.addEventListener('click',()=>{ root.innerHTML=''; IMPORT_DRAFT=null; });
  const confirm=$('#party-import-confirm',root);
  if(confirm) confirm.addEventListener('click',async()=>{
    confirm.disabled=true; confirm.textContent='جاري الاستيراد…';
    const action=kind==='budgets'?'importBudgets'
      :kind==='chartAccounts'?'importChartAccounts':'importParties';
    const r=await apiCall(action,{kind:kind,rows:IMPORT_DRAFT.rows,
      duplicateMode:IMPORT_DRAFT.duplicateMode,fileName:IMPORT_DRAFT.fileName});
    if(!r||r.ok===false){
      toast((r&&r.error)||'الاستيراد ما تمش','error');
      renderImportModal(); return;
    }
    const report=r.report||{}, s=report.summary||{};
    const errs=(report.preview||[]).filter(x=>x.status==='error').slice(0,30);
    root.innerHTML='<div class="modal-back"><div class="modal modal-wide"><h2>نتيجة الاستيراد</h2>'
      +'<div class="alert green">'+icon('check')+'<span>اتحفظ <b>'+fmtCount(r.imported)+'</b> صف. '
      +'جديد: '+fmtCount(s.new)+' — تحديث: '+fmtCount(s.updates)
      +' — تكرار متخطى: '+fmtCount(s.skipped)+' — أخطاء: '+fmtCount(s.errors)+'.</span></div>'
      +(r.backupName?'<p class="muted">نسخة الأمان قبل الاستيراد: <b>'+esc(r.backupName)+'</b></p>':'')
      +(errs.length?'<h3>الصفوف اللي فيها أخطاء</h3><div class="table-wrap"><table><thead><tr><th>الصف</th><th>الاسم</th><th>الخطأ</th></tr></thead><tbody>'
        +errs.map(x=>'<tr><td>'+fmtCount(x.rowNumber)+'</td><td>'+esc(x.name||'—')+'</td><td>'
          +esc((x.errors||[]).join(' — '))+'</td></tr>').join('')+'</tbody></table></div>':'')
      +'<div class="actions" style="margin-top:22px"><button type="button" class="btn" id="party-import-done">تمام</button></div>'
      +'</div></div>';
    translateDom(root);
    $('#party-import-done',root).addEventListener('click',()=>{
      root.innerHTML=''; IMPORT_DRAFT=null; render();
    });
    toast('تم الاستيراد ✓','success');
  });
}
function dataTransferSettingsCard(){
  const canAll=allExportDatasets().length>0;
  const kinds=['client','supplier','contractor','employee','worker','budgets','chartAccounts']
    .filter(k=>can(partyKindSection(k),'import'));
  if(!canAll&&!kinds.length) return '';
  let h='<div class="card no-print"><h2>تصدير واستيراد البيانات</h2>'
    +'<p class="muted">صدّر كل البيانات المتاحة لصلاحيتك في Excel بشيتات منفصلة، أو CSV مضغوط، أو PDF للطباعة. '
    +'واستورد العملاء والموردين والمقاولين والموظفين والعمال وبنود الخطة ودليل الحسابات من Excel أو CSV بعد معاينة وكشف تكرار وأخطاء، '
    +'مع نسخة أمان تلقائية قبل الحفظ.</p>';
  if(canAll){
    h+='<div class="actions"><b>تصدير شامل:</b>'
      +'<button type="button" class="btn blue" data-act="export-all" data-format="xlsx">Excel كل البيانات</button>'
      +'<button type="button" class="btn white" data-act="export-all" data-format="csv">CSV كل البيانات</button>'
      +(canPrint('settings')?'<button type="button" class="btn navy" data-act="export-all" data-format="pdf">PDF كل البيانات</button>':'')+'</div>';
  }
  if(kinds.length){
    h+='<div class="actions"><b>استيراد:</b>'
      +kinds.map(k=>'<button type="button" class="btn amber" data-act="import-generic" data-kind="'+esc(k)+'">'
        +'استيراد '+esc(partyKindLabel(k))+'</button>').join('')+'</div>';
  }
  return h+'</div>';
}

/* كشف جهة/مشروع مع إظهار المشروع والجهة المقابلة (v20):
 * فلتر المشروع داخل كشف العميل وكل جهة قائمته من مشاريع
 * حركات الجهة نفسها بس، واختيار مشروع يعرض حركاته عليه
 * فقط بإجمالياتها، و«الكل» يرجع للكشف كله. نفس الفلتر
 * ينعكس في الطباعة وCSV، والرصيد الجاري يفضل الرسمي. */
function statementProjectLabel(r){
  if(r&&r.projectName) return r.projectName+(r.projectCode?' ('+r.projectCode+')':'');
  if(r&&r.projectNames&&r.projectNames.length)
    return r.projectNames.map((n,i)=>n+(r.projectCodes&&r.projectCodes[i]?' ('+r.projectCodes[i]+')':'')).join('، ');
  return 'من غير مشروع';
}
function statementPartyLabel(r){
  if(r&&r.partyName) return r.partyName+(r.partyCode?' ('+r.partyCode+')':'');
  if(r&&r.partyNames&&r.partyNames.length)
    return r.partyNames.map((n,i)=>n+(r.partyCodes&&r.partyCodes[i]?' ('+r.partyCodes[i]+')':'')).join('، ');
  return 'من غير جهة';
}
function statementViewData(type,id){
  const st=statementFor(type,id);
  const params=(view&&view.params)||{};
  let shown={rows:st.rows||[],filtered:false,totalIn:num(st.totalIn),
    totalOut:num(st.totalOut),net:num(st.net),
    projectTotals:st.projectTotals||[],partyTotals:st.partyTotals||[]};
  let filterValue='', filterLabel='';
  if(type==='party'){
    filterValue=params.stmtProject||'';
    if(typeof L().filterStatementByProject==='function'){
      try{ shown=L().filterStatementByProject(st,filterValue); }catch(e){}
    }
    const g=(shown.projectTotals||[]).find(x=>x.id===filterValue);
    filterLabel=!filterValue?'كل المشاريع'
      :(filterValue==='__none'?'من غير مشروع'
        :((g&&g.projectName)||projectName(filterValue))
          +((g&&g.projectCode)?' ('+g.projectCode+')':''));
  }else if(type==='project'){
    filterValue=params.stmtParty||'';
    if(typeof L().filterStatementByParty==='function'){
      try{ shown=L().filterStatementByParty(st,filterValue); }catch(e){}
    }
    const g=(shown.partyTotals||st.partyTotals||[]).find(x=>x.id===filterValue);
    filterLabel=!filterValue?'كل الجهات'
      :(filterValue==='__none'?'من غير جهة'
        :((g&&g.partyName)||partyName(filterValue))
          +((g&&g.partyCode)?' ('+g.partyCode+')':''));
  }
  return {st:st,shown:shown,filterValue:filterValue,filterLabel:filterLabel};
}
function statementCSV(type,id,title){
  const d=statementViewData(type,id), st=d.st, shown=d.shown;
  const lines=[[title||'كشف حساب']];
  if(type==='party') lines.push(['المشروع المعروض',d.filterLabel]);
  if(type==='project') lines.push(['الجهة المعروضة',d.filterLabel]);
  lines.push(['التاريخ','رقم الإذن','البيان','المشروع','كود المشروع',
    'الجهة','كود الجهة','المسؤول عن الصرف','وارد','منصرف','الرصيد']);
  lines.push(['','','رصيد أول المدة','','','','','','','',num(st.opening).toFixed(2)]);
  (shown.rows||[]).forEach(r=>lines.push([r.date||'',r.voucherNo||'',r.description||'',
    statementProjectLabel(r),r.projectCode||(r.projectCodes||[]).join('، '),
    statementPartyLabel(r),r.partyCode||(r.partyCodes||[]).join('، '),
    r.responsible||'',num(r.in).toFixed(2),num(r.out).toFixed(2),num(r.balance).toFixed(2)]));
  lines.push(['','','إجمالي الحركات المعروضة','','','','','',
    num(shown.totalIn).toFixed(2),num(shown.totalOut).toFixed(2),'']);
  if(type==='party'&&(shown.projectTotals||[]).length){
    lines.push([],['إجماليات كل مشروع','كود المشروع','عدد الحركات','وارد','منصرف','الصافي']);
    shown.projectTotals.forEach(g=>lines.push([
      g.id==='__none'?'من غير مشروع':(g.projectName||''),g.projectCode||'',
      g.count,num(g.totalIn).toFixed(2),num(g.totalOut).toFixed(2),num(g.net).toFixed(2)]));
  }
  if(type==='project'&&(st.partyTotals||[]).length){
    lines.push([],['إجماليات كل جهة','كود الجهة','عدد الحركات','وارد','منصرف','الصافي']);
    st.partyTotals.forEach(g=>lines.push([
      g.id==='__none'?'من غير جهة':(g.partyName||''),g.partyCode||'',
      g.count,num(g.totalIn).toFixed(2),num(g.totalOut).toFixed(2),num(g.net).toFixed(2)]));
  }
  lines.push(['','','الرصيد الحالي الرسمي (آخر المدة)','','','','','','','',num(st.closing).toFixed(2)]);
  downloadFile((title||'كشف-حساب')+'.csv',lines.map(csvLine).join('\r\n'),'text/csv;charset=utf-8');
  toast('اتنزّل ملف كشف الحساب','success');
}
function statementTotalsTable(type,d){
  const isParty=type==='party';
  const totals=isParty?(d.shown.projectTotals||[]):(d.st.partyTotals||[]);
  if(!totals.length) return '';
  let h='<h3>'+(isParty?'إجماليات كل مشروع':'إجماليات كل جهة')+'</h3>'
    +'<div class="table-wrap" style="margin-bottom:18px"><table><thead><tr><th>'
    +(isParty?'المشروع':'الجهة')+'</th><th>عدد الحركات</th>'
    +'<th class="amt">وارد</th><th class="amt">منصرف</th><th class="amt">الصافي</th></tr></thead><tbody>';
  totals.forEach(g=>{
    const label=g.id==='__none'?(isParty?'من غير مشروع':'من غير جهة')
      :((isParty?g.projectName:g.partyName)||'—')
        +(((isParty?g.projectCode:g.partyCode))?' ('+(isParty?g.projectCode:g.partyCode)+')':'');
    h+='<tr'+(d.filterValue&&d.filterValue===g.id?' class="total"':'')+'><td><b>'+esc(label)+'</b></td>'
      +'<td>'+fmtCount(g.count)+'</td><td class="amt in">'+fmt(g.totalIn)+'</td>'
      +'<td class="amt out">'+fmt(g.totalOut)+'</td><td class="amt"><b>'+fmt(g.net)+'</b></td></tr>';
  });
  return h+'</tbody></table></div>';
}
/* 26.2.4: زر كشف الحساب يفتح مصدر السطر الحقيقي بنوعه ومعرفه
 * (سند/مستخلص/حركة مخزن/سلفة/تسوية/ضمان)، لا يفترض أن كل سطر
 * سند مالي. السطور المشتقة تفتح مصدرها من logic مباشرة. */
function statementEditButtonHtml(r){
  const type=r&&r.sourceType, id=r&&(r.sourceId||r.id);
  if(!type||!id) return '<span class="muted">للعرض</span>';
  return '<button class="btn blue small-btn" data-act="movement-open" data-type="'+esc(type)+'" data-id="'+esc(id)+'">فتح وتعديل</button>';
}
function statementHTML(type,id,title){
  const d=statementViewData(type,id), st=d.st, shown=d.shown;
  const params=(view&&view.params)||{};
  const q=String(params.stmtQ||'').trim();
  const allRows=shown.rows||[];
  const rows=q?allRows.filter(r=>normAr([r.voucherNo,r.description,
      r.responsible,statementProjectLabel(r),statementPartyLabel(r),
      r.date].join(' ')).includes(normAr(q))
      ||String(num(r.in)||num(r.out)).includes(q)):allRows;
  const totIn=q?rows.reduce((sum,r)=>sum+num(r.in),0):num(shown.totalIn);
  const totOut=q?rows.reduce((sum,r)=>sum+num(r.out),0):num(shown.totalOut);
  const pg=pageOf(rows,params,'stmtPage');
  const last=num(st.closing);
  let filterHtml='';
  if(type==='party'){
    const totals=shown.projectTotals||[];
    filterHtml='<div class="filter-bar no-print"><div class="field">'
      +'<label>فلترة كشف الحساب على مشروع معين</label>'
      +'<select data-statement-project-filter>'
      +'<option value=""'+(!d.filterValue?' selected':'')+'>الكل — كل مشاريع الجهة</option>'
      +totals.map(g=>'<option value="'+esc(g.id)+'"'
        +(d.filterValue===g.id?' selected':'')+'>'
        +esc(g.id==='__none'?'من غير مشروع':((g.projectName||'—')+(g.projectCode?' ('+g.projectCode+')':'')))
        +'</option>').join('')
      +'</select></div>'
      +(d.filterValue
        ? '<button type="button" class="btn gray" data-act="statement-filter-clear">عرض كل المشاريع</button>'
        : '')
      +'<span class="muted">اختار مشروع بعينه عشان تشوف الحركات اللي تمت عليه بس وإجمالياتها.</span></div>';
  }else if(type==='project'){
    const totals=st.partyTotals||[];
    filterHtml='<div class="filter-bar no-print"><div class="field">'
      +'<label>فلترة كشف المشروع على جهة معينة</label>'
      +'<select data-statement-party-filter>'
      +'<option value=""'+(!d.filterValue?' selected':'')+'>الكل — كل الجهات</option>'
      +totals.map(g=>'<option value="'+esc(g.id)+'"'
        +(d.filterValue===g.id?' selected':'')+'>'
        +esc(g.id==='__none'?'من غير جهة':((g.partyName||'—')+(g.partyCode?' ('+g.partyCode+')':'')))
        +'</option>').join('')
      +'</select></div>'
      +(d.filterValue
        ? '<button type="button" class="btn gray" data-act="statement-filter-clear">عرض كل الجهات</button>'
        : '')
      +'</div>';
  }
  const stmtSection=type==='project'?'projects'
    :partyKindSection((partyById(id)||{}).kind||'client');
  let h=printHead(title+(shown.filtered?' — '+d.filterLabel:''))
    +filterHtml
    +'<div class="actions no-print">'
    +printButtonHtml(stmtSection,'طباعة')
    +(canExport(stmtSection)
      ? '<button class="btn white small-btn" data-act="csv" data-type="'+esc(type)+'" data-id="'+esc(id)+'" data-title="'+esc(title)+'">'+icon('download')+' تنزيل CSV</button>'
        +'<button class="btn blue small-btn" data-act="statement-export" data-type="'+esc(type)+'" data-id="'+esc(id)+'" data-title="'+esc(title)+'" data-format="xlsx">'+icon('download')+' Excel</button>'
        +(canPrint(stmtSection)?'<button class="btn navy small-btn" data-act="statement-export" data-type="'+esc(type)+'" data-id="'+esc(id)+'" data-title="'+esc(title)+'" data-format="pdf">'+icon('print')+' PDF</button>':'')
      : '')
    +(shown.filtered?'<span class="muted">المعروض دلوقتي: <b>'+esc(d.filterLabel)+'</b></span>':'')
    +'<div class="search-box no-print" style="flex:1;min-width:220px">'
    +'<input id="statement-search" type="text" placeholder="دوّر في الكشف برقم إذن أو بيان أو مبلغ..." value="'+esc(q)+'"></div>'
    +'</div>'
    +'<div class="grid grid-4" style="margin-bottom:18px">'
    +'<div class="stat-mini blue"><div class="label">رصيد أول المدة</div><div class="value">'+money(st.opening)+'</div></div>'
    +'<div class="stat-mini green"><div class="label">'+(shown.filtered?'وارد الحركات المعروضة':'إجمالي الوارد')+'</div><div class="value">'+money(totIn)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">'+(shown.filtered?'منصرف الحركات المعروضة':'إجمالي المنصرف')+'</div><div class="value">'+money(totOut)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">الصافي / الرصيد الحالي</div><div class="value">'+money(last)+'</div></div></div>';
  if(shown.filtered)
    h+='<div class="alert amber">'+icon('alert')+'<span>الكشف مفلتر على <b>'+esc(d.filterLabel)+'</b>، '
      +'فالوارد والمنصرف اللي فوق للحركات المعروضة بس، والرصيد الجاري والرصيد الحالي أرصدة الكشف الرسمية كلها.</span></div>';
  let official=null;
  if(type==='party') official=partyBalance(id);
  else if(type==='project'&&typeof L().projectBalance==='function') official=num(L().projectBalance(S,id));
  else if(type==='account') official=accountBalance(id);
  if(st.accruals&&st.accruals.length)
    h+='<div class="alert amber">'+icon('alert')+'<span><b>مستحقات لسه ما اترحلتش بسند:</b> '
      +st.accruals.map(a=>esc(a.label)+' <b>'+money(a.amount)+'</b>').join('، ')
      +'<br>الرصيد بعد المستحقات دي: <b>'+money(st.closingWithAccruals)+'</b> — الرصيد الرسمي فوق من غيرها لحد ما تترحل.</span></div>';
  if(official!=null&&Math.abs(num(official)-last)>=0.005)
    h+='<div class="alert amber">'+icon('alert')+'<span>تنبيه: رصيد الكشف ده (<b>'+money(last)+'</b>) لا يساوي الرصيد الرسمي (<b>'+money(official)+'</b>) — غالبًا فيه بيانات قديمة محتاجة مراجعة.</span></div>';
  if(!(st.rows||[]).length) return h+emptyState('لسه مفيش حركات هنا');
  h+=statementTotalsTable(type,d);
  if(!rows.length) return h+emptyState(q?'مفيش حركات مطابقة للبحث ده':'مفيش حركات على الاختيار ده');
  const showProject=type!=='project', showParty=type!=='party';
  const cols=5+(showProject?1:0)+(showParty?1:0)+2;
  h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>البيان</th>'
    +(showProject?'<th>المشروع</th>':'')
    +(showParty?'<th>الجهة</th>':'')
    +'<th>المسؤول عن الصرف</th><th class="amt">وارد</th><th class="amt">منصرف</th><th class="amt">الرصيد</th><th class="no-print"></th></tr></thead><tbody>';
  h+='<tr><td colspan="'+(cols-3)+'"><b>رصيد أول المدة</b></td><td class="amt">—</td><td class="amt">—</td>'
    +'<td class="amt"><b>'+fmt(st.opening)+'</b></td></tr>';
  pg.rows.forEach(r=>{
    h+='<tr><td>'+fmtDateShort(r.date)+'</td><td>'+esc(r.voucherNo||'—')+'</td><td>'+esc(r.description||'—')+'</td>'
      +(showProject?'<td><b>'+esc(statementProjectLabel(r))+'</b></td>':'')
      +(showParty?'<td><b>'+esc(statementPartyLabel(r))+'</b></td>':'')
      +'<td>'+esc(r.responsible||'—')+'</td>'
      +'<td class="amt in">'+(num(r.in)?fmt(r.in):'—')+'</td>'
      +'<td class="amt out">'+(num(r.out)?fmt(r.out):'—')+'</td>'
      +'<td class="amt"><b>'+fmt(r.balance)+'</b></td>'
      +'<td class="no-print">'+statementEditButtonHtml(r)+'</td></tr>';
  });
  h+='<tr class="total"><td colspan="'+(cols-3)+'">'+(shown.filtered?'إجمالي الحركات المعروضة':'الإجمالي')+'</td>'
    +'<td class="amt in">'+fmt(totIn)+'</td>'
    +'<td class="amt out">'+fmt(totOut)+'</td><td class="amt">'+fmt(last)+'</td></tr></tbody></table></div>'
    +pagerHtml('stmtPage',pg);
  return h;
}
function bindStatementFilter(){
  const ps=$('[data-statement-project-filter]');
  if(ps) ps.addEventListener('change',()=>{ view.params.stmtProject=ps.value; view.params.stmtPage=1; render(); });
  const pt=$('[data-statement-party-filter]');
  if(pt) pt.addEventListener('change',()=>{ view.params.stmtParty=pt.value; view.params.stmtPage=1; render(); });
  const sq=$('#statement-search');
  if(sq) sq.addEventListener('input',()=>{
    const val=sq.value,pos=sq.selectionStart;
    view.params.stmtQ=val; view.params.stmtPage=1; render();
    const s2=$('#statement-search'); if(s2){ s2.focus(); s2.setSelectionRange(pos,pos); }
  });
}


/* ---------- كشف حساب خزينة/بنك/محفظة بفترة (v17) ---------- */
const ACCOUNT_STATEMENT_PRESETS=[
  ['today','النهاردة'],['week','الأسبوع ده'],['month','الشهر ده'],
  ['lastMonth','الشهر اللي فات'],['year','السنة دي'],['all','الكل'],
  ['custom','فترة مخصوصة']
];
const TX_KIND_LABELS={receipt:'قبض',payment:'صرف',transfer:'تحويل',
  owner_in:'صاحب الشركة حط',owner_out:'صاحب الشركة أخد'};
function accountStatementState(params){
  params=params||{};
  const preset=ACCOUNT_STATEMENT_PRESETS.some(x=>x[0]===params.stPreset)
    ? params.stPreset : 'month';
  let range={from:'',to:''};
  if(typeof L().statementPeriodRange==='function'){
    try{ range=L().statementPeriodRange(preset,todayISO()); }catch(e){}
  }
  if(preset==='custom'){
    range={from:params.stFrom||range.from||todayISO().slice(0,7)+'-01',
           to:params.stTo||range.to||todayISO()};
  }
  return { preset:preset, from:range.from||'', to:range.to||'',
    projectId:params.stProject||'', partyId:params.stParty||'',
    kind:params.stKind||'' };
}
function accountStatementData(acc,params){
  const st=accountStatementState(params);
  if(typeof L().accountStatement==='function'){
    try{ return Object.assign({},st,L().accountStatement(S,acc.id,st)); }catch(e){}
  }
  return Object.assign({},st,{opening:num(acc.openingBalance),rows:[],
    totalIn:0,totalOut:0,net:0,hiddenNet:0,closing:accountBalance(acc.id),
    currentBalance:accountBalance(acc.id),filtered:false});
}
function accountStatementPeriodLabel(st){
  if(!st.from&&!st.to) return 'كل الفترات';
  return 'من '+fmtDateShort(st.from||'—')+' إلى '+fmtDateShort(st.to||'النهاردة');
}
function accountStatementCSV(acc,params){
  const st=accountStatementData(acc,params);
  const title='كشف حساب '+acc.name;
  const lines=[[title],['الفترة',accountStatementPeriodLabel(st)],
    ['العملة',accountCurrencyLabel(acc)],[],
    ['التاريخ','رقم الإذن','نوع الحركة','البيان','الجهة','المشروع',
     'طريقة الدفع','المسؤول','داخل','خارج','الرصيد الجاري']];
  lines.push(['','','','رصيد أول الفترة','','','','','','',num(st.opening).toFixed(2)]);
  (st.rows||[]).forEach(r=>lines.push([r.date||'',r.voucherNo||'',
    TX_KIND_LABELS[r.kind]||r.kind||'',r.description||'',
    (r.partyNames||[]).join('، '),(r.projectNames||[]).join('، '),
    (r.methods||[]).join('، '),r.responsible||'',
    num(r.in).toFixed(2),num(r.out).toFixed(2),num(r.balance).toFixed(2)]));
  lines.push(['','','','إجمالي داخل الفترة','','','','',
    num(st.totalIn).toFixed(2),num(st.totalOut).toFixed(2),'']);
  if(st.filtered) lines.push(['','','','صافي حركات الفترة غير المعروضة بسبب الفلتر',
    '','','','',num(st.hiddenNet).toFixed(2),'','']);
  lines.push(['','','','رصيد آخر الفترة','','','','','','',num(st.closing).toFixed(2)]);
  downloadFile(title+'-'+(st.from||'الكل')+'-'+(st.to||'')+'.csv',
    lines.map(csvLine).join('\r\n'),'text/csv;charset=utf-8');
  toast('اتنزّل كشف الحساب للفترة المختارة','success');
}
function accountStatementHTML(acc,params){
  params=params||{};
  const st=accountStatementData(acc,params);
  const q=String(params.stQ||'').trim();
  const allRows=st.rows||[];
  const rows=q?allRows.filter(r=>normAr([r.voucherNo,r.description,
      r.responsible,(r.partyNames||[]).join(' '),
      (r.projectNames||[]).join(' '),(r.methods||[]).join(' '),r.date]
      .join(' ')).includes(normAr(q))
      ||String(num(r.in)||num(r.out)).includes(q)):allRows;
  const totIn=q?rows.reduce((sum,r)=>sum+num(r.in),0):num(st.totalIn);
  const totOut=q?rows.reduce((sum,r)=>sum+num(r.out),0):num(st.totalOut);
  const pg=pageOf(rows,params,'stPage');
  const fx=fxInfo(currencyCodeOf(acc));
  const title='كشف حساب '+acc.name;
  const projOpts=options(projectsForAlloc(st.partyId,st.projectId,false),
    st.projectId,null,'— كل المشاريع —');
  const partyOpts=options(partiesForProjectUi(st.projectId,st.partyId,false),
    st.partyId,p=>partyOptionLabel(p),'— كل العملاء والموردين والمقاولين —');
  const kindOpts=options([
    {id:'',name:'— كل أنواع الحركات —'},{id:'receipt',name:'قبض — استلمت فلوس'},
    {id:'payment',name:'صرف — دفعت فلوس'},{id:'transfer',name:'تحويل بين الخزن'},
    {id:'owner',name:'صاحب الشركة حط / أخد'}],st.kind);
  let h=printHead(title+' — '+accountStatementPeriodLabel(st))
    +'<div class="tabs no-print">'+ACCOUNT_STATEMENT_PRESETS.map(x=>
      '<button type="button" class="tab'+(st.preset===x[0]?' active':'')
      +'" data-act="account-period-preset" data-preset="'+esc(x[0])+'">'+esc(x[1])+'</button>').join('')
    +'</div>'
    +'<div class="filter-bar no-print">'
    +'<div class="field"><label>من تاريخ</label>'
    +'<input type="date" id="account-st-from" value="'+esc(st.from)+'"></div>'
    +'<div class="field"><label>إلى تاريخ</label>'
    +'<input type="date" id="account-st-to" value="'+esc(st.to)+'"></div>'
    +'<button type="button" class="btn" data-act="account-period-apply">اعرض الفترة</button>'
    +'<div class="field"><label>فلترة على حسب المشروع</label>'
    +'<select data-account-st-filter="projectId">'+projOpts+'</select></div>'
    +'<div class="field"><label>فلترة على حسب العميل / المورد / المقاول</label>'
    +'<select data-account-st-filter="partyId">'+partyOpts+'</select></div>'
    +'<div class="field"><label>نوع الحركة</label>'
    +'<select data-account-st-filter="kind">'+kindOpts+'</select></div>'
    +((st.projectId||st.partyId||st.kind)
      ? '<button type="button" class="btn gray" data-act="account-period-clear">إلغاء الفلتر — عرض الكل</button>'
      : '')
    +'</div>'
    +'<div class="actions no-print">'
    +printButtonHtml('accounts','طباعة الكشف')
    +(canExport('accounts')
      ? '<button class="btn white small-btn" data-act="account-period-csv" data-id="'+esc(acc.id)+'">'
        +icon('download')+' تنزيل CSV للفترة</button>'
        +'<button class="btn blue small-btn" data-act="account-export" data-id="'+esc(acc.id)+'" data-format="xlsx">'+icon('download')+' Excel للفترة</button>'
        +(canPrint('accounts')?'<button class="btn navy small-btn" data-act="account-export" data-id="'+esc(acc.id)+'" data-format="pdf">'+icon('print')+' PDF للفترة</button>':'')
      : '')
    +'<span class="muted">الفترة: <b>'+esc(accountStatementPeriodLabel(st))+'</b>'
    +' · الرصيد الحالي الرسمي: <b>'+dualMoneyHtml(st.currentBalance,acc)+'</b></span>'
    +'<div class="search-box no-print" style="flex:1;min-width:220px">'
    +'<input id="account-statement-search" type="text" placeholder="دوّر في الكشف برقم إذن أو جهة أو مبلغ..." value="'+esc(q)+'"></div></div>'
    +fxStaleAlertHtml(currencyCodeOf(acc))
    +'<div class="grid grid-4" style="margin-bottom:18px">'
    +'<div class="stat-mini blue"><div class="label">رصيد أول الفترة</div><div class="value">'+moneyCur(st.opening,acc)+'</div></div>'
    +'<div class="stat-mini green"><div class="label">'+(q?'داخل نتائج البحث':'داخل الفترة')+'</div><div class="value">'+dualMoneyHtml(totIn,acc)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">'+(q?'خارج نتائج البحث':'خارج الفترة')+'</div><div class="value">'+dualMoneyHtml(totOut,acc)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">رصيد آخر الفترة</div><div class="value">'+dualMoneyHtml(st.closing,acc)+'</div></div></div>';
  if(st.filtered)
    h+='<div class="alert amber">'+icon('alert')+'<span>الكشف مفلتر، فإجمالي الداخل والخارج للحركات المعروضة بس. '
      +'الرصيد الجاري ورصيد آخر الفترة أرصدة الحساب الفعلية، وصافي حركات الفترة غير المعروضة بسبب الفلتر '
      +'<b>'+moneyCur(st.hiddenNet,acc)+'</b>، وبكده: أول الفترة + صافي المعروض + صافي غير المعروض = آخر الفترة.</span></div>';
  if(!rows.length)
    return h+emptyState(q?'مفيش حركات مطابقة للبحث ده'
      :'مفيش حركات على الحساب ده في الفترة والفلتر المختارين');
  h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>رقم الإذن</th>'
    +'<th>نوع الحركة</th><th>البيان</th><th>الجهة</th><th>المشروع</th>'
    +'<th>طريقة الدفع</th><th>المسؤول</th><th class="amt">داخل</th>'
    +'<th class="amt">خارج</th><th class="amt">الرصيد الجاري</th><th class="no-print"></th></tr></thead><tbody>'
    +'<tr><td colspan="8"><b>رصيد أول الفترة</b></td><td class="amt">—</td>'
    +'<td class="amt">—</td><td class="amt"><b>'+fmt(st.opening)+'</b></td></tr>';
  pg.rows.forEach(r=>{
    h+='<tr><td>'+fmtDateShort(r.date)+'</td><td>'+esc(r.voucherNo||'—')+'</td>'
      +'<td>'+esc(TX_KIND_LABELS[r.kind]||r.kind||'—')+'</td>'
      +'<td>'+esc(r.description||'—')+'</td>'
      +'<td>'+esc((r.partyNames||[]).join('، ')||'—')+'</td>'
      +'<td>'+esc((r.projectNames||[]).join('، ')||'—')+'</td>'
      +'<td>'+esc((r.methods||[]).join('، ')||'—')+'</td>'
      +'<td>'+esc(r.responsible||'—')+'</td>'
      +'<td class="amt in">'+(num(r.in)?dualMoneyHtml(r.in,acc):'—')+'</td>'
      +'<td class="amt out">'+(num(r.out)?dualMoneyHtml(r.out,acc):'—')+'</td>'
      +'<td class="amt"><b>'+dualMoneyHtml(r.balance,acc)+'</b></td>'
      +'<td class="no-print">'+statementEditButtonHtml(r)+'</td></tr>';
  });
  h+='<tr class="total"><td colspan="8">'+(q?'إجمالي نتائج البحث كلها':'إجمالي الفترة المعروضة')+'</td>'
    +'<td class="amt in">'+dualMoneyHtml(totIn,acc)+'</td>'
    +'<td class="amt out">'+dualMoneyHtml(totOut,acc)+'</td>'
    +'<td class="amt">'+dualMoneyHtml(st.closing,acc)+'</td></tr></tbody></table></div>'
    +pagerHtml('stPage',pg);
  return h;
}
function bindAccountStatement(){
  $$('[data-account-st-filter]').forEach(selEl=>selEl.addEventListener('change',()=>{
    const key=selEl.getAttribute('data-account-st-filter');
    if(key==='projectId') view.params.stProject=selEl.value;
    else if(key==='partyId') view.params.stParty=selEl.value;
    else view.params.stKind=selEl.value;
    view.params.stPage=1;
    render();
  }));
  const sq=$('#account-statement-search');
  if(sq) sq.addEventListener('input',()=>{
    const val=sq.value,pos=sq.selectionStart;
    view.params.stQ=val; view.params.stPage=1; render();
    const s2=$('#account-statement-search');
    if(s2){ s2.focus(); s2.setSelectionRange(pos,pos); }
  });
}

/* ---------- التنقل والهيكل ---------- */
const NAV=[
  {group:'الرئيسية'},
  {view:'home',label:'الرئيسية',icon:'home'},
  {view:'projects',label:'المشاريع',icon:'building'},
  {view:'accounts',label:'الخزن والبنوك',icon:'vault'},
  {group:'الناس'},
  {view:'parties',params:{kind:'client'},label:'العملاء',icon:'users'},
  {view:'parties',params:{kind:'supplier'},label:'الموردين',icon:'truck'},
  {view:'parties',params:{kind:'contractor'},label:'المقاولين',icon:'helmet'},
  {view:'parties',params:{kind:'employee'},label:'الموظفين والمهندسين',icon:'brief'},
  {view:'parties',params:{kind:'worker'},label:'العمال',icon:'labor'},
  {group:'الشغل اليومي'},
  {view:'movements',label:'كل الحركات',icon:'sheet'},
  {view:'vouchers',label:'كل السدادات',icon:'doc'},
  {view:'billings',label:'المستخلصات والفواتير',icon:'doc'},
  {view:'checks',label:'الشيكات',icon:'check'},
  {view:'dues',label:'مواعيد ومتأخرات',icon:'clock'},
  {view:'advances',label:'سلف وعهد',icon:'advance'},
  {view:'labor',label:'يومية العمال',icon:'labor'},
  {view:'guarantees',label:'خطابات ضمان واحتجازات',icon:'shield'},
  {view:'recurring',label:'مصروفات متكررة',icon:'repeat'},
  {view:'owner',label:'فلوس صاحب الشركة',icon:'owner'},
  {group:'مواد ومشتريات'},
  {view:'warehouse',label:'مخازن الموقع',icon:'box'},
  {view:'purchasing',label:'طلبات شراء وتوريد',icon:'cart'},
  {view:'dashboard',label:'لوحة متابعة المدير',icon:'gauge'},
  {group:'تقارير وشيتات'},
  {view:'reports',label:'التقارير',icon:'chart'},
  {view:'treasury',label:'شيتات الخزينة والبنوك',icon:'sheet'},
  {view:'accountant',label:'وضع المحاسب',icon:'calc'},
  {group:'النظام'},
  {view:'settings',label:'الإعدادات',icon:'gear'}
];
const TITLES={
  home:['الرئيسية','نظرة سريعة على فلوسك ومشاريعك'],
  projects:['المشاريع','كل مشاريعك الجارية والمنتهية'],
  project:['ملخص المشروع',''],
  accounts:['الخزن والبنوك','فلوسك موجودة فين بالظبط'],
  account:['كشف حساب',''],
  parties:['العملاء والموردين والمقاولين والموظفين','مين ليا عنده ومين عليا له'],
  party:['ملخص وكشف حساب',''],
  voucher:['تسجيل عملية',''],
  movements:['كل الحركات','كل حركة مالية في البرنامج — شوف وعدّل واحذف الغلط من مكان واحد'],
  vouchers:['كل السدادات','كل سندات القبض والصرف — شوف وعدّل واحذف الغلط'],
  transfer:['حوّلت بين الخزن','نقل فلوس من مكان لمكان'],
  owner:['فلوس صاحب الشركة','أخدت من الشركة ولا حطيت فيها'],
  billings:['المستخلصات والفواتير','مستخلصات العملاء والمقاولين وفواتير الموردين'],
  checks:['الشيكات','الشيكات الواردة والصادرة ومواعيدها'],
  dues:['مواعيد ومتأخرات','مين متأخر عليك، وإيه اللي عليك وميعاده إمتى'],
  advances:['سلف وعهد','فلوس طلعت ولسه ما اتسوّتش'],
  labor:['يومية العمال','عمالة كل مشروع يوم بيوم'],
  guarantees:['خطابات ضمان واحتجازات','ضمانات البنوك والفلوس المحتجزة'],
  recurring:['مصروفات متكررة','إيجارات ومرتبات ومصروفات ثابتة كل شهر'],
  reports:['التقارير','داخل وخارج باليوم والشهر والسنة'],
  treasury:['شيتات الخزينة والبنوك','أرصدة وحركة ويومية وعدّ فئات'],
  accountant:['وضع المحاسب','دليل الحسابات والقيود وميزان المراجعة'],
  settings:['الإعدادات','اسم الشركة والضرائب والباسوردات والنسخ الاحتياطي'],
  warehouse:['مخازن الموقع','أصناف المواد والوارد والصرف والمرتجع'],
  purchasing:['طلبات شراء وتوريد','طلب وعروض أسعار وأمر توريد وإذن استلام'],
  dashboard:['لوحة متابعة المدير','سيولة متوقعة ومتأخرات تحصيل وأعلى مصروفات ومقارنة مشاريع'],
  search:['نتائج البحث','']
};
function alertCount(){
  if(typeof L().homeAlerts==='function'){ try{ return L().homeAlerts(S,todayISO()).length; }catch(e){} }
  return overdueClients().length;
}
/* بطاقة تواصل صاحب البرنامج والإهداء (v17) */
function showContact(){
  const phone='01113210087';
  const done=modal('<div style="text-align:center;padding:8px 4px 2px">'
    +'<div style="font-size:42px;line-height:1">🤲</div>'
    +'<h2 style="margin:12px 0 6px">تواصل معنا</h2>'
    +'<div style="font-size:24px;font-weight:900;color:var(--navy-ink)">محاسب حامد الشناوي</div>'
    +'<div class="num" dir="ltr" style="font-size:30px;font-weight:900;letter-spacing:1px;margin:10px 0">'
    +esc(phone)+'</div>'
    +'<button type="button" class="btn blue" id="contact-copy">نسخ رقم التليفون</button>'
    +'<p style="margin:22px auto 4px;max-width:520px;line-height:1.9;color:var(--muted)">'
    +'هذا البرنامج مجاني بالكامل، صدقة جارية ورحمة على روح والدي '
    +'<b style="color:var(--navy-ink)">أحمد المنزلاوي</b>، أسكنه الله الفردوس الأعلى.</p>'
    +'<div class="actions" style="justify-content:center;margin-top:18px">'
    +'<button class="btn gray" data-modal="cancel">إغلاق</button></div></div>');
  const copyBtn=$('#contact-copy');
  if(copyBtn) copyBtn.addEventListener('click',async ()=>{
    let ok=false;
    try{ await navigator.clipboard.writeText(phone); ok=true; }catch(e){}
    if(!ok){
      const ta=document.createElement('textarea');
      ta.value=phone; ta.style.position='fixed'; ta.style.opacity='0';
      document.body.appendChild(ta); ta.select();
      try{ ok=document.execCommand('copy'); }catch(e){}
      ta.remove();
    }
    toast(ok?'اتنسخ رقم التليفون ✓':'الرقم: '+phone,ok?'success':'');
  });
  return done;
}
/* تنبيه فشل الحفظ المحلي: ثابت في كل الشاشات وما بيختفيش
 * طول ما الحفظ واقف، ومعاه تنزيل نسخة وإعادة محاولة. */
function persistBannerHtml(){
  const st=settings();
  if(!st.persistFailed&&!st.storageBlocked) return '';
  return '<div class="alert red persist-banner" role="alert">'+icon('alert')
    +'<span><b>الحفظ في متصفحك واقف</b> — المساحة ممتلئة أو التخزين مقفول، '
    +'فأي تعديل جديد مش هيتحفظ وممنوع مؤقتًا عشان بياناتك ما تضيعش. '
    +'نزّل نسخة احتياطية دلوقتي، فضّي مساحة أو احذف مرفقات كبيرة، '
    +'وبعدين حاول الحفظ تاني.</span>'
    +'<span class="spacer"></span>'
    +'<button class="btn red small-btn" data-act="persist-download">'
    +icon('download')+' نزّل نسخة احتياطية دلوقتي</button>'
    +'<button class="btn white small-btn" data-act="persist-retry">حاول الحفظ تاني</button></div>';
}
/* 26.2.1: تنبيه مرة واحدة للمستخدم القديم بعد ما القائمة بقت
 * مبسطة افتراضيًا. الإغلاق أو التبديل أو فتح الإعدادات يحفظ
 * العلامة فلا يتكرر، ومن اختار الوضع بنفسه لا يراه أصلًا. */
function uiModeNoticeHtml(){
  const st=settings();
  const show=(typeof L().shouldShowUiModeNotice==='function')
    ? L().shouldShowUiModeNotice(st)
    : (uiMode()==='simple'&&st.uiModeChosen!==true&&st.uiModeNoticeSeen!==true);
  if(!show) return '';
  return '<div class="alert blue ui-mode-notice" role="status">'+icon('alert')
    +'<span><b>القائمة بقت في الوضع المبسط:</b> الأساسي ظاهر، وباقي الشاشات تحت «المزيد». '
    +'لو عايز كل الشاشات ظاهرة، «الوضع الكامل» موجود في الإعدادات ← شكل القائمة.</span>'
    +'<span class="spacer"></span>'
    +'<button type="button" class="btn blue small-btn" data-act="ui-mode-notice-full">فعّل الوضع الكامل</button>'
    +'<button type="button" class="btn white small-btn" data-act="ui-mode-notice-settings">افتح الإعدادات</button>'
    +'<button type="button" class="btn white small-btn" data-act="ui-mode-notice-dismiss" aria-label="إغلاق التنبيه">تمام، فهمت</button></div>';
}
async function saveUiModeNoticeSeen(extraSettings){
  const payload=Object.assign({},extraSettings||{},{uiModeNoticeSeen:true});
  if(S){ S.settings=S.settings||{}; Object.assign(S.settings,payload); }
  const r=await apiCall('saveSettings',{settings:payload});
  return !(r&&r.ok===false);
}
function renderShell(contentHtml){
  const t=TITLES[view.name]||['بناء',''];
  const title=view.params&&view.params.title?view.params.title:t[0];
  const sub=view.params&&view.params.subtitle?view.params.subtitle:t[1];
  const now=new Date();
  const dateStr=now.toLocaleDateString(uiLang()==='en'?'en-GB':'ar-EG-u-nu-latn',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const initials=((currentUser()&&currentUser().name)||companyName()||'ب').trim().charAt(0);
  const alerts=can('dues','view')?alertCount():0;
  let nav='';
  const navButton=(item,labelOverride)=>{
    const active=view.name===item.view
      &&(!item.params||String((view.params||{}).kind||'')===String(item.params.kind||''))
      &&(!item.params||!item.params.kind||view.name!=='voucher'
        ||String((view.params||{}).kind||'')===String(item.params.kind||''));
    return '<button class="nav-btn'+(active?' active':'')+'" data-act="nav" data-view="'+esc(item.view)+'"'
      +(item.params&&item.params.kind?' data-kind="'+esc(item.params.kind)+'"':'')
      +'>'+icon(item.icon)+'<span>'+esc(labelOverride||item.label)+'</span></button>';
  };
  if(uiMode()==='simple'){
    const peopleKind=['client','supplier','contractor','employee','worker']
      .find(k=>canView('parties',{kind:k}));
    const primary=[
      {view:'home',label:'الرئيسية',icon:'home'},
      {view:'projects',label:'المشاريع',icon:'building'},
      {view:'voucher',params:{kind:'receipt'},label:'قبض',icon:'down'},
      {view:'voucher',params:{kind:'payment'},label:'صرف',icon:'up'},
      peopleKind?{view:'parties',params:{kind:peopleKind},label:'الناس',icon:'users'}:null,
      {view:'reports',label:'التقارير',icon:'chart'}
    ].filter(Boolean).filter(item=>canView(item.view,item.params||{}));
    nav+=primary.map(item=>navButton(item)).join('');
    const primaryKeys=new Set(primary.map(item=>item.view+'|'+((item.params||{}).kind||'')));
    let moreHtml=''; let pendingGroup=''; const moreItems=[];
    NAV.forEach(item=>{
      if(item.group){ pendingGroup=item.group; return; }
      if(primaryKeys.has(item.view+'|'+((item.params||{}).kind||''))) return;
      if(item.view==='parties'&&peopleKind) { /* أنواع الناس كلها في المزيد */ }
      if(!canView(item.view,item.params||{})) return;
      if(pendingGroup){ moreHtml+='<div class="nav-group">'+esc(pendingGroup)+'</div>'; pendingGroup=''; }
      moreItems.push(item); moreHtml+=navButton(item);
    });
    const inMore=moreItems.some(item=>item.view===view.name)
      &&!primary.some(item=>item.view===view.name
        &&String((item.params||{}).kind||'')===String((view.params||{}).kind||''));
    const moreOpen=MORE_NAV_OPEN||inMore;
    if(moreHtml) nav+='<button type="button" class="nav-btn nav-more-btn'+(inMore?' active':'')
      +'" data-act="nav-more" aria-expanded="'+(moreOpen?'true':'false')+'">'
      +icon('sheet')+'<span>المزيد</span><span class="nav-more-arrow" aria-hidden="true">'
      +(moreOpen?'▾':'▸')+'</span></button>'
      +'<div class="nav-more-items'+(moreOpen?' open':'')+'">'+moreHtml+'</div>';
  }else{
    let pendingGroup='';
    NAV.forEach(item=>{
      if(item.group){ pendingGroup=item.group; return; }
      if(!canView(item.view,item.params||{})) return;
      if(pendingGroup){ nav+='<div class="nav-group">'+esc(pendingGroup)+'</div>'; pendingGroup=''; }
      nav+=navButton(item);
    });
  }
  $('#app').innerHTML=
    '<aside class="sidebar">'
    +'<div class="brand"><span class="mark">'+icon('logo')+'</span>'
    +'<div><div class="name">بنــاء<span class="dot">.</span></div><div class="sub">لإدارة شركات المقاولات</div></div></div>'
    +'<nav class="nav">'+nav+'</nav>'
    +'<div class="help-card"><div class="crane">'+craneArt()+'</div>'
    +'<h3>تحتاج مساعدة؟</h3><p>أي شاشة مش واضحة، ارجع للرئيسية وابدأ من الأزرار الكبيرة</p>'
    +'<button data-act="contact">تواصل معنا</button></div>'
    +'<div class="user-card"><div class="avatar">'+esc(initials)+'</div>'
    +'<div class="who"><div class="n">'+esc((currentUser()&&currentUser().name)||companyName())+'</div><div class="r">'+esc(isAdmin()?'المدير الرئيسي':'مستخدم بصلاحيات محددة')+'</div></div>'
    +'<div class="dots">•••</div></div>'
    +'</aside>'
    +'<header class="topbar">'
    +'<button class="btn-back" data-act="back"'+(navStack.length?'':' disabled')+'>'+(uiLang()==='en'?'← Back':'→ رجوع')+'</button>'
    +'<div class="top-title"><div class="t">'+esc(title)+'</div>'
    +'<div class="s">أهلاً بعودتك 👋 &nbsp;|&nbsp; '+esc(dateStr)+(sub?' &nbsp;—&nbsp; '+esc(sub):'')+'</div></div>'
    +'<form class="top-search" id="top-search-form"><span class="mag">'+icon('search')+'</span>'
    +'<input name="q" type="text" placeholder="ابحث عن مشروع، عميل، رقم إذن، رقم شيك، مبلغ..." value="'+esc(view.name==='search'?(view.params.q||''):'')+'"></form>'
    +'<div class="top-left">'
    +'<span id="network-badge-slot">'+networkBadgeHtml()+'</span>'
    +'<div class="date-chip">'+icon('cal')+'<span class="num">'+fmtDateShort(todayISO())+'</span></div>'
    +(can('home','view')?'<button class="icon-btn top-home" data-act="nav" data-view="home" title="الرئيسية">'+icon('home')+'</button>':'')
    +(can('dues','view')?'<button class="icon-btn" data-act="nav" data-view="dues" title="تنبيهات ومتأخرات">'+icon('bell')
    +(alerts?'<span class="ping"></span>':'')+'</button>':'')
    +'<button class="btn white small-btn lang-toggle" data-act="toggle-lang" title="Language / اللغة">'+(uiLang()==='en'?'العربية':'English')+'</button>'
    +'<div class="zoom-ctl" title="حجم الشاشة: كبّر أو صغّر الأيقونات والكلام">'
    +'<button class="zoom-btn" data-act="zoom-out" title="تصغير الشاشة">−</button>'
    +'<button class="zoom-pct" data-act="zoom-reset" title="رجوع لحجم 100%">'+uiZoom()+'%</button>'
    +'<button class="zoom-btn" data-act="zoom-in" title="تكبير الشاشة">+</button></div>'
    +'<button class="icon-btn" data-act="lock" title="قفل البرنامج">'+icon('lock')+'</button>'
    +'<div class="top-avatar" title="'+esc(companyName())+'">'+esc(initials)+'</div>'
    +'</div></header>'
    +'<main class="main" id="main">'+persistBannerHtml()+uiModeNoticeHtml()+contentHtml+'</main>';
  translateDom($('#app'));
  const sf=$('#top-search-form');
  if(sf) sf.addEventListener('submit',e=>{
    e.preventDefault();
    const q=new FormData(sf).get('q').toString().trim();
    if(q) go('search',{q:q});
  });
  window.scrollTo(0,0);
  resetIdle();
}
function go(name,params){
  navStack.push({name:view.name,params:view.params});
  if(navStack.length>40) navStack.shift();
  view={name:name,params:params||{}};
  render();
}
function replaceView(name,params){ view={name:name,params:params||{}}; render(); }
function goBack(){
  const prev=navStack.pop();
  if(prev){ view=prev; render(); }
  else { view={name:'home',params:{}}; render(); }
}
function render(){
  if(!loggedIn) return;
  /* ج2: الخروج من شاشة المحاسب ينسّي آخر تبويب، فالرجوع لتبويب
   * القيود/التدقيق يعتبر دخولًا جديدًا ويعيد الجلب الصفحي. */
  if(view.name!=='accountant') STATE_PAGE_COMBO='';
  applyUiPrefs();
  if(!canView(view.name,view.params||{})){
    renderShell('<div class="card center"><h2>القسم ده متوقف لحسابك</h2>'
      +'<p class="muted">المدير الرئيسي قافل القسم ده عن المستخدم الحالي. لو محتاجه، اطلب منه يفعّله من إعدادات المستخدمين والصلاحيات.</p></div>');
    fitBigNumbers();
    return;
  }
  const fn=VIEWS[view.name]||VIEWS.home;
  renderShell(fn(view.params||{}));
  if(AFTER[view.name]) AFTER[view.name](view.params||{});
  snapshotForms(true);
  fitBigNumbers();
}

/* ---------- تصغير الأرقام الكبيرة على قد مكانها (v9: أوتوفيت) ----------
   الكروت فيها overflow:hidden، فأي مبلغ أطول من الكارت كان بيتقص من الطرف
   (أول رقم بيختفي). الـCSS بيصغّر الرقم مع عرض الكارت، والدالة دي ضمان أخير:
   لو الرقم لسه أعرض من مكانه (مبالغ ضخمة زي 123,456,789.00) بتصغّر الخط
   بالقدر اللازم بس لحد ما الرقم كله يبان. كلمة «جنيه» بتنزل سطر لوحدها
   عند اللزوم بدل ما تزحم الرقم. */
const FIT_SELECTORS='.kpi .value,.stat-mini .value,.spend-strip .value,'
  +'.proj-nums .v,.proj-mini .v,.kv .v,.move-row .amt';
function fitBigNumbers(){
  $$(FIT_SELECTORS).forEach(el=>{
    /* ارجع لحجم الـCSS الأصلي الأول (أو الحجم المكتوب inline في الـHTML)
       عشان القياس يبقى من الصفر كل مرة، خصوصًا بعد تغيير حجم النافذة */
    if(el.dataset.fitInline===undefined)
      el.dataset.fitInline=el.style.fontSize||'';
    el.style.fontSize=el.dataset.fitInline;
    const avail=el.clientWidth;
    if(!avail) return;
    const numEl=el.querySelector('.num');
    let size=parseFloat(getComputedStyle(el).fontSize)||16;
    for(let i=0;i<5;i++){
      /* مع zoom المتصفح عرض المستطيل مضروب في النسبة، فنقسمه عليها
         عشان المقارنة تبقى بنفس وحدات clientWidth */
      const cssZ=parseFloat(document.documentElement.style.zoom)||1;
      const w=(numEl?numEl.getBoundingClientRect().width:el.scrollWidth)/cssZ;
      if(w<=avail+1||size<=13) break;
      size=Math.max(13,Math.floor(size*(avail/w)*0.99*10)/10);
      el.style.fontSize=size+'px';
    }
  });
}
let fitTimer=null;
window.addEventListener('resize',()=>{
  clearTimeout(fitTimer);
  fitTimer=setTimeout(fitBigNumbers,120);
});
window.addEventListener('beforeprint',fitBigNumbers);
window.addEventListener('afterprint',fitBigNumbers);
if(document.fonts&&document.fonts.ready)
  document.fonts.ready.then(()=>fitBigNumbers());


/* ---------- قفل تلقائي عند الخمول ---------- */
function resetIdle(){
  if(idleTimer) clearTimeout(idleTimer);
  const mins=num(settings().idleLockMinutes);
  if(loggedIn&&mins>0&&(settings().hasOpenPassword||(settings().users||[]).length))
    idleTimer=setTimeout(()=>lockApp('اتقفل البرنامج عشان مفيش نشاط من '+fmtCount(mins)+' دقيقة'),mins*60000);
}
['click','keydown','mousemove'].forEach(ev=>
  document.addEventListener(ev,()=>{ if(loggedIn) resetIdle(); },{passive:true}));
async function lockApp(msg){
  if(!settings().hasOpenPassword&&!(settings().users||[]).length){
    toast('مفيش باسورد فتح متعيّن أصلاً — عيّنه من الإعدادات'); return;
  }
  await apiCall('logout',{});
  loggedIn=false; navStack=[]; view={name:'home',params:{}};
  renderLogin(msg);
}

/* ---------- شاشات الدخول وأول تشغيل ---------- */
function authShell(inner){
  applyUiPrefs();
  if(settings().persistFailed||settings().storageBlocked)
    inner='<div class="auth-error" role="alert">الحفظ في متصفحك واقف '
      +'(المساحة ممتلئة أو التخزين مقفول) — ادخل ونزّل نسخة احتياطية '
      +'من التنبيه اللي هيظهر، والتعديلات ممنوعة لحد ما الحفظ يرجع.</div>'+inner;
  $('#app').innerHTML='<div class="auth-wrap"><div class="auth-card">'
    +'<div class="logo">'+icon('logo')+'</div><h1>بنــاء.</h1>'
    +'<div class="tag">لإدارة شركات المقاولات — '+esc(companyName())+'</div>'+inner
    +'<div class="actions auth-actions" style="justify-content:center;margin-top:18px">'
    +(networkUiVisible()
      ?'<button type="button" class="btn white small-btn" id="auth-network">'
        +icon('swap')+' إعداد الشبكة والمزامنة</button>':'')
    +'<button type="button" class="btn white small-btn" id="auth-lang">'
    +(uiLang()==='en'?'العربية':'English')+'</button></div></div></div>';
  translateDom($('#app'));
  const netBtn=$('#auth-network');
  if(netBtn) netBtn.addEventListener('click',()=>openNetworkModal());
  const langBtn=$('#auth-lang');
  if(langBtn) langBtn.addEventListener('click',()=>{
    const next=uiLang()==='en'?'ar':'en';
    if(S){ S.settings=S.settings||{}; S.settings.uiLang=next; }
    applyUiPrefs();
    apiCall('saveSettings',{settings:{uiLang:next}}).catch(()=>{});
    renderLogin();
  });
}
let BACKUP_SETUP_RETURN_TO_SETTINGS=false;
function needsBackupSetup(){
  return isAdmin()&&settings().backupSetupState==='pending';
}
function enterAppAfterAuth(){
  loggedIn=true;
  const first=firstAllowedView();
  view={name:first.name,params:first.params};
  navStack=[];
  if(needsBackupSetup()){ renderBackupSetup(); return; }
  render();
  checkScheduledBackup(true); checkDataIntegrity(false);
}
function renderBackupSetup(fromSettings){
  BACKUP_SETUP_RETURN_TO_SETTINGS=!!fromSettings;
  const st=settings();
  const sched=st.backupSchedule||{};
  const browser=!!st.browserStorage;
  const hasPassword=!!st.hasOpenPassword;
  authShell(
    '<p><b>خطوة مهمة قبل ما تبدأ: النسخة الاحتياطية اليومية</b><br>'
    +(browser
      ? 'اختار تفعيل نسخة يومية مشفرة. نسخة المتصفح ما تقدرش تكتب في فلاشة أو مجلد تختاره، فالنسخة هتنزّل كملف في مجلد التنزيلات وانت تنقله لفلاشة أو مكان آمن برا الجهاز.'
      : 'وصّل فلاشة أو اختار مجلدًا خارجيًا آمنًا، والبرنامج هيعمل نسخة يومية مشفرة لوحده عند فتحه بعد تسجيل دخول المدير.')
    +'</p>'
    +'<div class="auth-warn">النسخة اليومية هتكون <b>مشفرة بباسورد فتح المدير</b>. '
    +'لو غيّرت الباسورد بعدين احتفظ بالقديم لفتح النسخ القديمة. '
    +'من غير نسخة برا الجهاز، تلف القرص أو سرقة الجهاز ممكن يضيّع بيانات الشركة.</div>'
    +(hasPassword?''
      :'<div class="auth-error">لسه مفيش باسورد فتح للمدير، فمفيش مفتاح آمن لتشفير النسخة اليومية. عيّن الباسوردات الأول، أو تخطى الخطوة وانت عارف إن النسخ اليومي مش هيشتغل.</div>')
    +'<form id="backup-setup-form">'
    +(browser?''
      :'<label>الفلاشة أو المجلد الخارجي</label>'
       +'<input name="folder" type="text" readonly placeholder="دوس اختيار مجلد / فلاشة" value="'+esc(sched.folder||'')+'">'
       +'<button type="button" class="btn white" id="backup-setup-choose" style="width:100%;margin-top:10px">اختيار مجلد / فلاشة…</button>')
    +'<div id="backup-setup-error"></div>'
    +'<div class="actions" style="margin-top:24px"><button class="btn big-btn" type="submit"'
    +(hasPassword?'':' disabled')+'>تفعيل نسخ يومي مشفر وابدأ</button></div>'
    +(hasPassword?''
      :'<button type="button" class="btn navy" id="backup-setup-passwords" style="width:100%">تعيين باسوردات المدير الأول</button>')
    +'<button type="button" class="btn gray" id="backup-setup-skip" style="width:100%">تخطي إعداد النسخ دلوقتي</button>'
    +(fromSettings?'<button type="button" class="btn white" id="backup-setup-back" style="width:100%">رجوع للإعدادات</button>':'')
    +'</form>');
  const err=m=>{ const box=$('#backup-setup-error');
    if(box) box.innerHTML='<div class="auth-error">'+esc(m)+'</div>'; };
  const choose=$('#backup-setup-choose');
  if(choose) choose.addEventListener('click',async ()=>{
    const r=await apiCall('chooseBackupFolder',{});
    if(r&&r.ok===false) return err(r.error||'مش قادر أفتح اختيار المجلد');
    if(r&&r.folder){
      const input=$('#backup-setup-form input[name="folder"]');
      if(input) input.value=r.folder;
    }
  });
  const passwords=$('#backup-setup-passwords');
  if(passwords) passwords.addEventListener('click',()=>renderSetup(true));
  const back=$('#backup-setup-back');
  if(back) back.addEventListener('click',()=>{
    loggedIn=true; view={name:'settings',params:{}}; render();
  });
  $('#backup-setup-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!settings().hasOpenPassword)
      return err('عيّن باسورد فتح المدير الأول عشان النسخة اليومية تتشفر فعلًا');
    const fd=new FormData(e.target);
    const folder=browser?'':(fd.get('folder')||'').toString().trim();
    if(!browser&&!folder)
      return err('اختار فلاشة أو مجلدًا خارجيًا الأول، أو دوس تخطي لو مش عايز تفعّل النسخ اليومي دلوقتي');
    const saved=await save('saveSettings',{settings:{
      backupSchedule:{mode:'daily',folder:folder,keep:30,encrypt:true},
      backupSetupState:'pending'}},'اتحفظ إعداد النسخ اليومي المشفر ✓');
    if(!saved) return;
    const first=await apiCall('runScheduledBackup',{force:true});
    if(!first||first.ok===false)
      return err((first&&first.error)||'اتحفظت الجدولة لكن أول نسخة ما اتعملتش — راجع الفلاشة أو المجلد وحاول تاني');
    const done=await save('saveSettings',
      {settings:{backupSetupState:'configured'}},'اتعملت أول نسخة يومية مشفرة ✓');
    if(!done) return;
    if(BACKUP_SETUP_RETURN_TO_SETTINGS){
      loggedIn=true; view={name:'settings',params:{}}; render();
    }else enterAppAfterAuth();
  });
  $('#backup-setup-skip').addEventListener('click',async ()=>{
    const ok=await confirmBox('متأكد إنك هتخطي النسخ اليومي؟',
      '<div class="confirm-sentence">من غير نسخة يومية مشفرة برا الجهاز، تلف القرص أو سرقة الجهاز ممكن يضيّع بيانات الشركة كلها.<br>تقدر تفعّلها بعدين من الإعدادات ← نسخة احتياطية مجدولة.</div>',
      'أيوه، تخطي دلوقتي','amber');
    if(!ok) return;
    const r=await save('saveSettings',
      {settings:{backupSetupState:'skipped'}},'اتخطى إعداد النسخ — تقدر تفعّله من الإعدادات');
    if(!r) return;
    if(BACKUP_SETUP_RETURN_TO_SETTINGS){
      loggedIn=true; view={name:'settings',params:{}}; render();
    }else enterAppAfterAuth();
  });
}
function renderLogin(msg){
  const users=(settings().users||[]).filter(u=>u.active!==false);
  const userOptions='<option value="admin">المدير الرئيسي</option>'
    +users.map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name)+'</option>').join('');
  authShell(
    (msg?'<div class="auth-warn">'+esc(msg)+'</div>':'')
    +'<form id="login-form">'
    +(users.length?'<label>مين اللي داخل؟</label><select name="userId" class="auth-select">'+userOptions+'</select>':'')
    +'<label>باسورد فتح البرنامج</label>'
    +'<input name="password" type="password" autocomplete="current-password" placeholder="••••••••" autofocus>'
    +'<div id="login-error"></div>'
    +'<div class="actions" style="margin-top:24px"><button class="btn big-btn" type="submit">'+icon('lock')+' افتح البرنامج</button></div></form>');
  $('#login-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(e.target);
    const r=await apiCall('login',{userId:(fd.get('userId')||'admin').toString(),
      password:fd.get('password').toString()});
    if(r&&r.ok){
      enterAppAfterAuth();
    }else $('#login-error').innerHTML='<div class="auth-error">'+esc((r&&r.error)||'الباسورد غلط، جرّب تاني')+'</div>';
    translateDom($('#app'));
  });
}
function renderSetup(returnToBackupSetup){
  authShell(
    '<p>أهلاً بيك في أول تشغيل 👋<br>عيّن باسوردين عشان تحمي بياناتك:</p>'
    +'<form id="setup-form">'
    +'<label>باسورد فتح البرنامج</label><input name="openPassword" type="password" autocomplete="new-password" placeholder="6 حروف أو أرقام على الأقل — هتكتبه كل مرة تفتح">'
    +'<label>باسورد مسح البيانات (مختلف عن اللي فوق)</label><input name="wipePassword" type="password" autocomplete="new-password" placeholder="6 على الأقل، ولمسح كل البيانات بس — خليه سرّي">'
    +'<div id="setup-error"></div>'
    +'<div class="actions" style="margin-top:24px"><button class="btn big-btn" type="submit">حفظ الباسوردات وابدأ</button></div>'
    +'<button type="button" class="btn gray" id="setup-skip" style="width:100%">تخطي دلوقتي من غير باسورد</button>'
    +'</form>'
    /* 26.2.3: الشبكة ويندوز فقط، فزر جهاز الموظف لا يظهر في
     * نسخة المتصفح أصلًا بدل ما يدوسه المستخدم ويسمع الرفض. */
    +((returnToBackupSetup||isBrowserUi())?''
      :'<div class="auth-employee-link"><button type="button" class="btn white small-btn" '
        +'id="setup-employee-device">'+icon('users')
        +' الجهاز ده هيتوصل بجهاز المدير</button>'
        +'<div class="muted small">لو ده كمبيوتر موظف، دوس هنا واكتب رمز الاقتران من جهاز المدير على طول.</div></div>'));
  $('#setup-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(e.target);
    const open=fd.get('openPassword').toString(), wipe=fd.get('wipePassword').toString();
    const err=m=>{ $('#setup-error').innerHTML='<div class="auth-error">'+esc(m)+'</div>'; };
    if(open.length<6) return err('باسورد الفتح لازم يكون 6 حروف أو أرقام على الأقل');
    if(wipe.length<6) return err('باسورد المسح لازم يكون 6 حروف أو أرقام على الأقل');
    if(open===wipe) return err('باسورد المسح لازم يكون مختلف عن باسورد الفتح');
    const r=await save('setupPasswords',{openPassword:open,wipePassword:wipe},'اتعيّنت الباسوردات، أهلاً بيك');
    if(r){
      if(returnToBackupSetup){ loggedIn=true; renderBackupSetup(BACKUP_SETUP_RETURN_TO_SETTINGS); }
      else enterAppAfterAuth();
    }
  });
  const employeeBtn=$('#setup-employee-device');
  if(employeeBtn) employeeBtn.addEventListener('click',async ()=>{
    /* إظهار الشبكة صراحة وفتح الاقتران مباشرة، من غير ما نلغي
     * إعداد الباسوردات/النسخ لجهاز واحد ولا نظهرها افتراضيًا. */
    if(S){ S.settings=S.settings||{}; S.settings.networkUiEnabled=true; }
    await apiCall('saveSettings',{settings:{networkUiEnabled:true}}).catch(()=>null);
    NET_PAIR_CONTEXT='modal'; NET_PAIR_ERROR=''; NET_DISCOVER_MSG='';
    openNetworkModal();
  });
  $('#setup-skip').addEventListener('click',async ()=>{
    const ok=await confirmBox('متأكد إنك هتخطي؟',
      '<div class="confirm-sentence">من غير باسورد، أي حد يفتح الجهاز يقدر يشوف فلوسك ومشاريعك ويعدّل عليها.<br>تقدر تعيّن الباسوردات بعدين من الإعدادات.</div>',
      'أيوه، تخطي دلوقتي','amber');
    if(ok){ try{ localStorage.setItem('binaa_setup_skipped','1'); }catch(e){}
      if(returnToBackupSetup){ loggedIn=true; renderBackupSetup(BACKUP_SETUP_RETURN_TO_SETTINGS); }
      else enterAppAfterAuth(); }
  });
}

/* ============================================================
   الشاشات
   ============================================================ */
const VIEWS={}, AFTER={};
let editItem={};   // عنصر بيتم تعديله في الشاشة الحالية

/* ---------- رسوم بيانية SVG من بيانات حقيقية ---------- */
function lastMonths(n){
  const out=[], d=new Date();
  for(let i=n-1;i>=0;i--){
    const dt=new Date(d.getFullYear(),d.getMonth()-i,1);
    out.push({ key:dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0'),
      label:dt.toLocaleDateString('ar-EG',{month:'long'}) });
  }
  return out;
}
function monthFlow(key){
  let inn=0,out=0;
  txs().filter(t=>String(t.date||'').startsWith(key)).forEach(t=>{
    const tot=txTotal(t);
    if(t.kind==='receipt'||t.kind==='owner_in') inn+=tot;
    else if(t.kind==='payment'||t.kind==='owner_out') out+=tot;
  });
  return {inn:inn,out:out};
}
function sparkline(values,color,fill){
  const w=300,h=56,max=Math.max.apply(null,values.concat([1])),min=Math.min.apply(null,values.concat([0]));
  const pts=values.map((v,i)=>{
    const x=values.length===1?w/2:i*(w/(values.length-1));
    const y=h-6-((v-min)/((max-min)||1))*(h-16);
    return x.toFixed(1)+','+y.toFixed(1);
  });
  return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none">'
    +'<polygon points="0,'+h+' '+esc(pts.join(' '))+' '+w+','+h+'" fill="'+esc(fill)+'" opacity=".55"/>'
    +'<polyline points="'+esc(pts.join(' '))+'" fill="none" stroke="'+esc(color)+'" stroke-width="2.6" stroke-linecap="round"/></svg>';
}
function pctChipHtml(curr,prev,clsGoodUp){
  curr=num(curr); prev=num(prev);
  if(!prev||Math.abs(prev)<100)
    return '<span class="chip gray">'+(curr?'حركة جديدة هذا الشهر':'هذا الشهر')+'</span>';
  const pct=((curr-prev)/Math.abs(prev))*100;
  if(!isFinite(pct)) return '<span class="chip gray">هذا الشهر</span>';
  const up=pct>=0;
  const cls=(up===clsGoodUp)?(clsGoodUp?'green':'red'):'gray';
  /* نسبة ضخمة بسبب أساس صغير عبثية بصريًا: نوصفها بدل رقم آلاف % */
  const label=Math.abs(pct)>300
    ? (up?'زيادة كبيرة':'نقص كبير')+' هذا الشهر'
    : (up?'▲':'▼')+' '+fmtPct(Math.abs(pct))+'% هذا الشهر';
  return '<span class="chip '+safeClassToken(cls)+'">'+esc(label)+'</span>';
}
function cashflowChart(){
  const months=lastMonths(6);
  const flows=months.map(m=>monthFlow(m.key));
  const w=560,h=250,padL=8,padR=52,padT=18,padB=36;
  const max=Math.max.apply(null,flows.map(f=>Math.max(f.inn,f.out)).concat([1]));
  const X=i=>padL+i*((w-padL-padR)/(months.length-1));
  const Y=v=>h-padB-(v/max)*(h-padT-padB);
  const lineHtml=key=>flows.map((f,i)=>X(i).toFixed(1)+','+Y(f[key]).toFixed(1)).join(' ');
  const areaHtml=key=>'M'+X(0)+','+(h-padB)+' L'+flows.map((f,i)=>X(i).toFixed(1)+','+Y(f[key]).toFixed(1)).join(' L')+' L'+X(months.length-1)+','+(h-padB)+' Z';
  let gridHtml='';
  [0,.5,1].forEach(f=>{
    const y=Y(max*f);
    gridHtml+='<line x1="'+padL+'" y1="'+y+'" x2="'+(w-padR)+'" y2="'+y+'" stroke="#e3eaf3" stroke-width="1"/>'
      +'<text x="'+(w-padR+8)+'" y="'+(y+5)+'" font-size="13" fill="#7186a3">'+fmt(max*f)+'</text>';
  });
  let labelsHtml='';
  months.forEach((m,i)=>{ labelsHtml+='<text x="'+X(i)+'" y="'+(h-12)+'" font-size="14" fill="#7186a3" text-anchor="middle">'+esc(m.label)+'</text>'; });
  const dotsHtml=(key,color)=>flows.map((f,i)=>'<circle cx="'+X(i)+'" cy="'+Y(f[key])+'" r="4" fill="'+esc(color)+'"/>').join('');
  return '<div class="legend"><span><span class="dot" style="background:#12b76a"></span>قبض</span>'
    +'<span><span class="dot" style="background:#e5484d"></span>صرف</span></div>'
    +'<div class="chart-box"><svg viewBox="0 0 '+w+' '+h+'">'+gridHtml
    +'<path d="'+areaHtml('inn')+'" fill="#12b76a" opacity=".13"/>'
    +'<path d="'+areaHtml('out')+'" fill="#e5484d" opacity=".10"/>'
    +'<polyline points="'+lineHtml('inn')+'" fill="none" stroke="#12b76a" stroke-width="3" stroke-linecap="round"/>'
    +'<polyline points="'+lineHtml('out')+'" fill="none" stroke="#e5484d" stroke-width="3" stroke-linecap="round"/>'
    +dotsHtml('inn','#12b76a')+dotsHtml('out','#e5484d')+labelsHtml+'</svg></div>';
}
function txWhat(t){
  const names=[...new Set((t.allocations||[]).map(a=>a.partyId?partyName(a.partyId):'').filter(Boolean))];
  const projs=[...new Set((t.allocations||[]).map(a=>a.projectId?projectName(a.projectId):'').filter(Boolean))];
  const kindWord={receipt:'قبض',payment:'صرف',transfer:'تحويل',owner_in:'صاحب الشركة حط فلوس',owner_out:'صاحب الشركة أخد فلوس'}[t.kind]||'عملية';
  let t1=kindWord;
  if(names.length) t1+=' '+(t.kind==='receipt'?'من ':'لـ')+names.join('، ');
  if(projs.length) t1+=' — '+projs.join('، ');
  if(!names.length&&!projs.length&&t.description) t1+=' — '+t.description;
  const accNames=[...new Set((t.lines||[]).map(l=>accountName(l.accountId)))].join('، ');
  return { title:t1, sub:fmtDateShort(t.date)+(accNames?' · '+accNames:'')+(t.voucherNo?' · إذن '+t.voucherNo:'') };
}
function recentMoves(limit){
  const rows=allTxs().slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,limit||6);
  if(!rows.length) return emptyState('لسه مفيش حركات — سجّل أول قبض أو صرف من الأزرار الكبيرة فوق');
  return rows.map(t=>{
    const w=txWhat(t);
    const isIn=t.kind==='receipt'||t.kind==='owner_in';
    const isTr=t.kind==='transfer';
    return '<div class="move-row'+(t.cancelled?' cancelled':'')+'">'
      +'<div class="move-ico '+(isTr?'tr':isIn?'in':'out')+'">'+icon(isTr?'swap':isIn?'down':'up')+'</div>'
      +'<div class="what"><div class="t">'+esc(w.title)+(t.cancelled?' (ملغية)':'')+'</div><div class="s">'+esc(w.sub)+'</div></div>'
      +'<div class="amt '+(isTr?'':isIn?'in':'out')+'">'+(isTr?'':isIn?'+':'−')+' '+money(txTotal(t))+'</div>'
      +'<button class="btn blue small-btn no-print" data-act="'+(t.cancelled?'open-movement':'edit-movement')+'" data-id="'+esc(t.id)+'">'+(t.cancelled?'فتح':'فتح وتعديل')
      +(attachmentsFor('transaction',t.id).length?' 📎'+fmtCount(attachmentsFor('transaction',t.id).length):'')+'</button>'
      +(!t.cancelled?'<button class="btn white small-btn no-print" data-act="cancel-tx" data-id="'+esc(t.id)+'">إلغاء</button>':'')
      +'</div>';
  }).join('');
}
function projectCard(pr,idx,opts){
  opts=opts||{};
  const sum=projectSummary(pr.id);
  const st=projectStatusInfo(pr);
  const planned=num(sum.plannedCost)||num(sum.contractValue);
  const spent=num(sum.actualCost)||num(sum.paid);
  let pct=0;
  if(num(sum.contractValue)>0) pct=Math.min(100,Math.round(num(sum.received)/num(sum.contractValue)*100));
  else if(planned>0) pct=Math.min(100,Math.round(spent/planned*100));
  const barCls=st.cls==='amber'?'amber':st.cls==='gray'?'gray':(planned&&spent>planned?'red':'');
  const client=pr.clientId?partyName(pr.clientId):'';
  return '<div class="proj-card"><div class="proj-media">'+projectArt(idx*7+String(pr.name||'').length)
    +'<span class="status '+safeClassToken(st.cls)+'">'+esc(st.label)+(isArchived(pr)?' · مؤرشف':'')+'</span>'
    +'<span class="code">'+esc(projectCode(pr,idx))+'</span></div>'
    +'<div class="proj-body"><h3>'+esc(pr.name)+'</h3>'
    +'<div class="loc">'+icon('pin')+esc(pr.location||'الموقع مش مكتوب')+(client?' · العميل: '+esc(client):'')+'</div>'
    +(()=>{ const d=deliveryInfoOf(pr);
        return d&&d.due?'<div class="alert '+safeCls(d.severity)+'" style="margin:10px 0 0;padding:10px 14px">'
          +icon('clock')+'<span>'+esc(deliveryText(d))+'</span></div>':''; })()
    +'<div class="progress-line"><span>نسبة الإنجاز</span><div class="progress '+safeClassToken(barCls)+'"><div style="width:'+pct+'%"></div></div><b class="num">'+pct+'%</b></div>'
    +'<div class="proj-nums"><div class="cell"><div class="k">الميزانية</div><div class="v">'+money(planned)+'</div></div>'
    +'<div class="cell"><div class="k">المنصرف حتى الآن</div><div class="v">'+money(spent)+'</div></div></div>'
    +'<div class="proj-mini">'
    +'<span class="k">دافعين</span><span class="v out">'+money(sum.paid)+'</span>'
    +'<span class="k">علينا</span><span class="v out">'+money(sum.owed)+'</span>'
    +'<span class="k">استلمنا</span><span class="v in">'+money(sum.received)+'</span>'
    +'<span class="k">المتبقي لنا</span><span class="v in">'+money(sum.remaining)+'</span></div>'
    +'<div class="proj-foot">'
    +'<button class="btn blue small-btn" data-act="nav" data-view="project" data-id="'+esc(pr.id)+'">ملخص المشروع</button>'
    +'<button class="btn white small-btn" data-act="nav" data-view="project" data-id="'+esc(pr.id)+'" data-tab="statement">'+icon('doc')+' كشف حساب</button>'
    +'<button class="btn white small-btn" data-act="edit-project" data-id="'+esc(pr.id)+'">✏️ تعديل</button>'
    +'</div>'
    +(opts.manage?'<div class="actions" style="margin:12px 0 0">'+archiveButtons('projects',pr)+'</div>':'')
    +'</div></div>';
}
/* تنبيه قرب تسليم المشروع (v19): من المنطق المشترك، مصدر واحد */
function deliveryInfoOf(pr){
  if(typeof L().projectDeliveryInfo!=='function') return null;
  try{ return L().projectDeliveryInfo(S,pr,todayISO()); }catch(e){ return null; }
}
function deliveryText(d){
  if(!d) return '';
  if(d.status==='overdue') return 'ميعاد تسليم المشروع فات من '+fmtCount(d.daysLate)+' يوم (كان '+fmtDateShort(d.endDate)+')';
  if(d.status==='today') return 'تسليم المشروع النهاردة ('+fmtDateShort(d.endDate)+')';
  if(d.status==='soon') return 'ميعاد تسليم المشروع قرب — باقي '+fmtCount(d.daysLeft)+' يوم ('+fmtDateShort(d.endDate)+')';
  return 'تسليم المشروع بعد '+fmtCount(d.daysLeft)+' يوم ('+fmtDateShort(d.endDate)+')';
}
function deliveryBannerHtml(pr){
  const d=deliveryInfoOf(pr);
  if(!d||!d.due) return '';
  return '<div class="alert '+safeCls(d.severity)+'" style="margin-top:22px">'+icon('clock')
    +'<span><b>'+esc(deliveryText(d))+'</b> — فترة التنبيه للمشروع ده '+fmtCount(d.alertDays)+' يوم قبل التسليم.</span>'
    +'<span class="spacer"></span><button class="btn '+(d.severity==='red'?'red':'amber')
    +' small-btn" data-act="edit-project" data-id="'+esc(pr.id)+'">عدّل ميعاد التسليم</button></div>';
}
function homeAlerts(){
  let h='';
  const list=(typeof L().homeAlerts==='function')?L().homeAlerts(S,todayISO()):[];
  const alertTextHtml={
    client_overdue:a=>'فيه <b>'+fmtCount(a.count)+'</b> عميل متأخر عليك بإجمالي <b>'+money(a.amount)+'</b>',
    check_overdue:a=>'فيه <b>'+fmtCount(a.count)+'</b> شيك فات ميعاده ولسه ما اترحّلش بإجمالي <b>'+money(a.amount)+'</b> (أقدمهم '+fmtDateShort(a.dueDate)+')',
    check_soon:a=>'فيه <b>'+fmtCount(a.count)+'</b> شيك ميعاده قرب خلال أسبوع بإجمالي <b>'+money(a.amount)+'</b> (أقربهم '+fmtDateShort(a.dueDate)+')',
    labor_due:a=>'فيه <b>'+fmtCount(a.count)+'</b> يومية عمال مستحقة لسه ما اتدفعتش بإجمالي <b>'+money(a.amount)+'</b>',
    recurring_due:a=>'فيه <b>'+fmtCount(a.count)+'</b> مصروف متكرر مستحق الشهر ده لسه ما اترحّلش بإجمالي <b>'+money(a.amount)+'</b>',
    guarantee_expired:a=>'فيه <b>'+fmtCount(a.count)+'</b> خطاب ضمان انتهى فعلاً بإجمالي <b>'+money(a.amount)+'</b> — راجع البنك والمشروع',
    guarantee_soon:a=>'فيه <b>'+fmtCount(a.count)+'</b> خطاب ضمان هينتهي خلال 30 يوم بإجمالي <b>'+money(a.amount)+'</b> (أقربهم '+fmtDateShort(a.dueDate)+')',
    obligation_soon:a=>'عليك <b>'+money(a.amount)+'</b> لازم تتدفع خلال أسبوع',
    po_overdue:a=>'فيه <b>'+fmtCount(a.count)+'</b> أمر توريد فات ميعاده ولسه ما استلمش كله (باقي '+money(a.amount)+')',
    quote_expiring:a=>'فيه <b>'+fmtCount(a.count)+'</b> عرض سعر هيخلص خلال أسبوع ولسه ما بقاش أمر توريد',
    low_stock:a=>'فيه <b>'+fmtCount(a.count)+'</b> صنف مواد نزل عن حد التنبيه في المخزن',
    project_delivery_overdue:a=>'فيه <b>'+fmtCount(a.count)+'</b> مشروع ميعاد تسليمه فات أو النهاردة — أقربهم <b>'+esc(a.projectName||'')+'</b> '+(a.daysLate>0?'متأخر '+fmtCount(a.daysLate)+' يوم':'تسليمه النهاردة')+' ('+fmtDateShort(a.dueDate)+')',
    project_delivery_soon:a=>'فيه <b>'+fmtCount(a.count)+'</b> مشروع ميعاد تسليمه قرب — أقربهم <b>'+esc(a.projectName||'')+'</b> باقي له '+fmtCount(a.daysLeft)+' يوم ('+fmtDateShort(a.dueDate)+')'
  };
  const btn={client_overdue:'شوف المتأخرات',check_overdue:'شوف الشيكات ورحّلها',
    check_soon:'شوف الشيكات',labor_due:'شوف اليوميات وادفعها',
    recurring_due:'شوف المتكررات ورحّلها',guarantee_expired:'شوف الضمانات',
    guarantee_soon:'شوف الضمانات',obligation_soon:'شوف المواعيد',po_overdue:'شوف أوامر التوريد',quote_expiring:'شوف العروض',low_stock:'شوف المخزن',project_delivery_overdue:'افتح المشروع',project_delivery_soon:'افتح المشروع'};
  const ico={client_overdue:'alert',check_overdue:'check',check_soon:'check',
    labor_due:'labor',recurring_due:'repeat',guarantee_expired:'shield',
    guarantee_soon:'shield',obligation_soon:'clock',po_overdue:'cart',quote_expiring:'doc',low_stock:'box',project_delivery_overdue:'clock',project_delivery_soon:'clock'};
  list.forEach(a=>{
    if(!alertTextHtml[a.type]) return;
    if((a.type==='project_delivery_overdue'||a.type==='project_delivery_soon')
        &&!can('projects','view')) return;
    h+='<div class="alert '+safeCls(a.severity)+'">'+icon(ico[a.type]||'bell')+'<span>'+alertTextHtml[a.type](a)+'</span>'
      +'<span class="spacer"></span><button class="btn '+(a.severity==='red'?'red':'amber')
      +' small-btn" data-act="nav" data-view="'+esc(a.view)+'"'
      +(a.projectId?' data-id="'+esc(a.projectId)+'"':'')+'>'+esc(btn[a.type])+'</button></div>';
  });
  const uncl=(typeof L().voucherList==='function')
    ? L().voucherList(S,{unclassifiedOnly:true}).unclassifiedCount : 0;
  if(uncl>0){
    h+='<div class="alert amber">'+icon('alert')+'<span>فيه <b>'+fmt(uncl)
      +'</b> سند قبض / صرف غير مصنف (ناقصه جهة أو مشروع) — عدّله من «كل السدادات» عشان تعرف فلوسه راحت فين.</span>'
      +'<span class="spacer"></span><button class="btn amber small-btn" data-act="nav" data-view="vouchers" data-unclassified="1">شوف غير المصنفة</button></div>';
  }
  if(totalCash()<0){
    h+='<div class="alert red">'+icon('alert')+'<span>تنبيه: إجمالي النقدية بالسالب <b>'+money(totalCash())+'</b> — راجع الخزن والحسابات</span>'
      +'<span class="spacer"></span><button class="btn red small-btn" data-act="nav" data-view="treasury">شوف الخزينة</button></div>';
  }
  const stNow=settings();
  const stale=(typeof L().backupStaleAlert==='function')
    ?L().backupStaleAlert(stNow,todayISO()):null;
  if(stale){
    h+='<div class="alert amber">'+icon('shield')+'<span>'+esc(stale.message)+'</span>'
      +'<span class="spacer"></span><button class="btn amber small-btn" data-act="nav" data-view="settings">اعمل نسخة دلوقتي</button></div>';
  }
  const externalStale=(typeof L().externalBackupStaleAlert==='function')
    ?L().externalBackupStaleAlert(stNow,todayISO()):null;
  if(externalStale&&isAdmin()){
    h+='<div class="alert amber">'+icon('shield')+'<span>'+esc(externalStale.message)+'</span>'
      +'<span class="spacer"></span><button class="btn amber small-btn" data-act="nav" data-view="settings">اعمل نسخة خارجية</button></div>';
  }
  h+=integrityStatusHtml();
  if(isAdmin()||can('settings','view')) h+=scheduledBackupStatusHtml();
  const foreign=foreignBalances().filter(r=>Math.abs(num(r.total))>0.005);
  if(foreign.length){
    h+='<div class="alert blue">'+icon('vault')+'<span>عندك كمان '
      +foreign.map(r=>'<b>'+fmt(r.total)+' '+esc(r.label)+'</b>').join(' و')
      +' في حسابات بعملات تانية — دي مش داخلة في إجمالي «معايا كام» بالجنيه، وأرصدتها منفصلة في الخزن والبنوك.</span>'
      +'<span class="spacer"></span><button class="btn blue small-btn" data-act="nav" data-view="accounts">شوف الحسابات</button></div>';
  }
  if(stNow.dataRecovered){
    h+='<div class="alert amber">'+icon('alert')+'<span>تم استرداد البيانات بعد تلف التخزين المحلي — البيانات الحالية بدأت فارغة لحمايتك، والنسخة التالفة محفوظة تحت مفتاح <b>'+esc(stNow.corruptBackupKey||'')+'</b>. راجع نسختك الاحتياطية واسترجعها لو لزم.</span>'
      +'<span class="spacer"></span><button class="btn amber small-btn" data-act="nav" data-view="settings">شوف الإعدادات</button></div>';
  }
  return h;
}

/* ---------- 2) الرئيسية ---------- */
VIEWS.home=function(){
  const months=lastMonths(6);
  const flows=months.map(m=>monthFlow(m.key));
  let cum=totalCash()-flows.reduce((s,f)=>s+f.inn-f.out,0);
  const cashSeries=flows.map(f=>{ cum+=f.inn-f.out; return cum; });
  const inSeries=flows.map(f=>f.inn), outSeries=flows.map(f=>f.out);
  const last=flows[flows.length-1], prev=flows[flows.length-2]||{inn:0,out:0};
  const spend30=canSpend(30), spend7=canSpend(7);
  const prs=visibleProjects(false);
  let h='<div class="kpi-row">'
    +'<div class="kpi"><div class="head"><div><div class="label">معايا كام</div>'
    +'<div class="desc">إجمالي النقد المتاح (خزن + بنوك)</div></div>'
    +'<div class="ico green">'+icon('wallet')+'</div></div>'
    +'<div class="value"><span class="num">'+fmt(totalCash())+'</span> <span class="cur">جنيه</span></div>'
    +pctChipHtml(last.inn-last.out,prev.inn-prev.out,true)
    +'<div class="spark">'+sparkline(cashSeries,'#12b76a','#b9f0d2')+'</div></div>'
    +'<div class="kpi"><div class="head"><div><div class="label">ليا كام</div>'
    +'<div class="desc">مستحقات على العملاء</div></div>'
    +'<div class="ico blue">'+icon('handUp')+'</div></div>'
    +'<div class="value"><span class="num">'+fmt(totalOwedToMe())+'</span> <span class="cur">جنيه</span></div>'
    +pctChipHtml(last.inn,prev.inn,true)
    +'<div class="spark">'+sparkline(inSeries,'#2f9be8','#c7e4fa')+'</div></div>'
    +'<div class="kpi"><div class="head"><div><div class="label">عليا كام</div>'
    +'<div class="desc">مستحقات للموردين والمقاولين</div></div>'
    +'<div class="ico rose">'+icon('handDown')+'</div></div>'
    +'<div class="value"><span class="num">'+fmt(totalIOwe())+'</span> <span class="cur">جنيه</span></div>'
    +pctChipHtml(last.out,prev.out,false)
    +'<div class="spark">'+sparkline(outSeries,'#e5484d','#ffd3d3')+'</div></div>'
    +'<div class="big-actions">'
    +'<button class="big-action receive" data-act="nav" data-view="voucher" data-kind="receipt">'
    +'<span class="txt"><span class="t">استلمت فلوس</span><br><span class="s">تسجيل قبض</span></span>'+icon('down')+'</button>'
    +'<button class="big-action pay" data-act="nav" data-view="voucher" data-kind="payment">'
    +'<span class="txt"><span class="t">دفعت فلوس</span><br><span class="s">تسجيل صرف</span></span>'+icon('up')+'</button>'
    +'</div></div>'
    +'<div class="spend-strip"><span class="label">أقدر أصرف كام بأمان؟</span>'
    +'<span class="value">'+money(spend30)+'</span>'
    +'<span class="hint">بعد ما نخصم اللي عليك في الـ30 يوم الجايين<br>وخلال أسبوع: '+money(spend7)+'</span>'
    +'<span class="spacer"></span>'
    +'<button class="btn white" data-act="nav" data-view="transfer">'+icon('swap')+' حوّلت بين الخزن</button>'
    +'<button class="btn white" data-act="nav" data-view="dues">'+icon('clock')+' المواعيد والمتأخرات</button></div>'
    +homeAlerts()
    +siteTodayHtml()
    +'<div class="sec-head"><div class="grow"><h2>المشاريع</h2>'
    +'<div class="sub">نظرة سريعة على مشاريعك الجارية</div></div>'
    +'<button class="link-arrow" data-act="nav" data-view="projects">عرض الكل ←</button>'
    +'<button class="btn white" data-act="nav" data-view="projects">'+icon('doc')+' كشف حساب</button></div>';
  if(!prs.length)
    h+='<div class="card">'+emptyState('لسه مفيش مشاريع — ضيف أول مشروع من زر «المشاريع» في القائمة')
      +'<div class="center"><button class="btn" data-act="nav" data-view="projects">'+icon('plus')+' إضافة مشروع</button></div></div>';
  else
    h+='<div class="proj-grid" style="margin-bottom:26px">'+prs.slice(0,8).map((p,i)=>projectCard(p,i)).join('')+'</div>';
  h+='<div class="home-cols">'
    +'<div class="card"><div class="sec-head"><div class="grow"><h2 style="font-size:25px">آخر الحركات المالية</h2>'
    +'<div class="sub">أحدث عمليات القبض والصرف</div></div>'
    +'<button class="link-arrow" data-act="nav" data-view="vouchers">كل السدادات ←</button></div>'
    +recentMoves(6)+'</div>'
    +'<div class="card"><h2 style="font-size:25px">التدفق النقدي</h2>'
    +'<div class="sub muted">آخر 6 شهور (جنيه)</div>'+cashflowChart()+'</div>'
    +'</div>';
  return h;
};

/* ---------- المشاريع: قائمة + إضافة ---------- */
function projectForm(pr){
  pr=pr||{};
  return '<form id="project-form" class="card"><h2>'+(pr.id?'تعديل المشروع':'إضافة مشروع جديد')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(pr.id||'')+'"><div class="form-grid">'
    +field('اسم المشروع',inp('name',pr.name,'text','required placeholder="مثال: برج النرجس السكني"'))
    +field('العميل',sel('clientId',options(parties().filter(p=>p.kind==='client'&&(!isArchived(p)||p.id===pr.clientId)),pr.clientId,null,'— اختار العميل —')))
    +field('الموقع',inp('location',pr.location,'text','placeholder="مثال: التجمع الخامس، القاهرة"'))
    +field('قيمة العقد (جنيه)',inp('contractValue',pr.contractValue,'number','step="0.01" min="0"'),
        pr.id&&boqItems().some(b=>b.projectId===pr.id)?'فيه مقايسة للمشروع — القيمة بتتحسب منها ومن أوامر التغيير المعتمدة':'لو عملت مقايسة بنود للمشروع، القيمة هتتحسب منها لوحدها')
    +field('نسبة احتجاز الضمان %',inp('retentionPct',pr.retentionPct||0,'number','step="0.01" min="0" max="100"'),
        'بتتخصم من كل مستخلص عميل وتفضل مستحقة لينا لحد الاسترداد')
    +field('حالة المشروع',sel('status',options(
        [{id:'active',name:'قيد التنفيذ'},{id:'finishing',name:'في مرحلة التشطيب'},
         {id:'paused',name:'متوقف مؤقتًا'},{id:'done',name:'منتهي'}],pr.status||'active')))
    +field('مدير المشروع',inp('manager',pr.manager))
    +field('تاريخ البدء',inp('startDate',pr.startDate,'date'))
    +field('تاريخ الانتهاء / التسليم المتوقع',inp('endDate',pr.endDate,'date'))
    +field('نبّهني قبل التسليم بـ (يوم)',inp('deliveryAlertDays',pr.deliveryAlertDays==null?'':pr.deliveryAlertDays,'number','min="0" max="365" step="1" placeholder="مثال: 7 أو 15 أو 30"'),
        'سيبها فاضية عشان يمشي على الإعداد العام في الإعدادات')
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ المشروع</button>'
    +(pr.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
}
VIEWS.projects=function(params){
  params=params||{};
  const show=!!params.showArchived;
  const prs=visibleProjects(show);
  const editingProject=!!(editItem.project&&editItem.project.id);
  const formOpen=isListFormOpen('projects',editingProject);
  let h=exportToolbarHtml(['projects'],{section:'projects'})
    +listAddButton('projects','إضافة مشروع جديد','projects','project-form',editingProject)
    +'<div class="filter-bar">'+archiveToggleHtml(show,archivedCount(projects()))
    +(archivedCount(projects())&&!show?'<span class="muted">المشاريع المؤرشفة متخفية من هنا ومن الرئيسية</span>':'')
    +'</div>';
  if(!prs.length) h+='<div class="card">'+emptyState(show?'مفيش مشاريع':'لسه مفيش مشاريع ظاهرة — ضيف مشروع أو أظهر المؤرشف')+'</div>';
  else h+='<div class="proj-grid">'+prs.map((p,i)=>projectCard(p,i,{manage:true})).join('')+'</div>'
    +'<div class="card" style="margin-top:24px"><h2>تعديل مشروع</h2><div class="actions">'
    +prs.map(p=>'<button class="btn white small-btn" data-act="edit" data-what="project" data-id="'+esc(p.id)+'">✏️ '+esc(p.name)+'</button>').join('')
    +'</div><p class="muted">المشروع المنتهي أرشفه من كارت المشروع أو شاشته: هيتخفى من القوائم اليومية، '
    +'بس هيفضل في مقارنة الربح والخسارة وكشوفه وتقاريره، وتقدر ترجّعه من «إظهار المؤرشف».</p></div>';
  if(formOpen) h+='<div style="margin-top:24px">'+projectForm(editItem.project)+'</div>';
  h+=projectComparisonHtml();
  return h;
};
AFTER.projects=function(){
  const f=$('#project-form'); if(!f) return;
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const item={ id:fd.get('id')||uid('prj'), name:fd.get('name').toString().trim(),
      clientId:fd.get('clientId'), location:fd.get('location').toString().trim(),
      contractValue:num(fd.get('contractValue')), retentionPct:num(fd.get('retentionPct')),
      status:fd.get('status'),
      manager:fd.get('manager').toString().trim(),
      startDate:fd.get('startDate'), endDate:fd.get('endDate'),
      deliveryAlertDays:(fd.get('deliveryAlertDays')===''||fd.get('deliveryAlertDays')==null)
        ?null:num(fd.get('deliveryAlertDays')),
      deliveryAlertDays:(fd.get('deliveryAlertDays')===''||fd.get('deliveryAlertDays')==null)
        ?null:num(fd.get('deliveryAlertDays')) };
    if(!item.name) return fieldError(f,'[name="name"]','حقل «اسم المشروع» مطلوب — اكتبه الأول');
    if(await save('saveProject',{item:item},'اتحفظ المشروع')){ editItem={}; render(); }
  });
};

/* ---------- تبويبات المشروع: المقايسة / أوامر التغيير / الاحتجاز ---------- */
function boqTabHtml(pr){
  const prog=boqProgressOf(pr.id);
  const b=editItem.boq||{};
  let h='<div class="grid grid-4">' /* v22: إصلاح فتح المقايسة */
    +'<div class="stat-mini blue"><div class="label">إجمالي المقايسة</div><div class="value">'+money(prog.totalValue)+'</div>'
    +'<div class="hint">دي قيمة المشروع الحالية (شاملة أوامر التغيير المعتمدة)</div></div>'
    +'<div class="stat-mini green"><div class="label">المنفذ فعليًا</div><div class="value">'+money(prog.executedValue)+'</div>'
    +'<div class="hint">نسبة التنفيذ '+fmtPct(prog.pct)+'%</div></div>'
    +'<div class="stat-mini amber"><div class="label">المتبقي من المقايسة</div><div class="value">'+money(prog.remainingValue)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">عدد البنود</div><div class="value">'+fmtCount(prog.rows.length)+'</div></div></div>'
    +'<div class="card" style="margin-top:22px"><h2>بنود المقايسة</h2>';
  if(!prog.rows.length)
    h+=emptyState('لسه مفيش مقايسة للمشروع ده — ضيف البنود تحت (وصف وكمية وسعر وحدة) وإجماليها هيبقى قيمة المشروع');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>البند</th><th>الوحدة</th>'
      +'<th class="amt">كمية المقايسة</th><th class="amt">سعر الوحدة</th><th class="amt">إجمالي البند</th>'
      +'<th class="amt">المنفذ</th><th class="amt">المتبقي كمية</th><th class="amt">المتبقي قيمة</th><th></th></tr></thead><tbody>'
      +prog.rows.map(r=>'<tr><td><b>'+esc(r.description)+'</b>'
        +(r.fromChangeOrder?' '+statusBadge('من أمر تغيير معتمد','blue')
          :r.changeQty?' '+statusBadge('تغيير معتمد '+(r.changeQty>0?'+':'')+qtyFmt(r.changeQty),'amber'):'')
        +'</td><td>'+esc(r.unit||'—')+'</td>'
        +'<td class="amt">'+qtyFmt(r.quantity)+'</td><td class="amt">'+fmt(r.unitPrice)+'</td>'
        +'<td class="amt"><b>'+fmt(r.total)+'</b></td>'
        +'<td class="amt in">'+qtyFmt(r.executedQty)+' ('+fmtPct(r.pct)+'%)</td>'
        +'<td class="amt '+(r.remainingQty>0?'out':'in')+'">'+qtyFmt(r.remainingQty)+'</td>'
        +'<td class="amt">'+fmt(r.remainingValue)+'</td>'
        +'<td><div class="actions" style="margin:0">'
        +(r.fromChangeOrder?'':'<button class="btn gray small-btn" data-act="edit" data-what="boq" data-id="'+esc(r.id)+'">تعديل</button>'
          +'<button class="btn white small-btn" style="color:var(--red-dark)" data-act="delete-boq" data-id="'+esc(r.id)+'">حذف</button>')
        +'</div></td></tr>').join('')
      +'<tr class="total"><td colspan="4">إجمالي المقايسة</td><td class="amt">'+fmt(prog.totalValue)+'</td>'
      +'<td class="amt">'+fmt(prog.executedValue)+'</td><td></td><td class="amt">'+fmt(prog.remainingValue)+'</td><td></td></tr>'
      +'</tbody></table></div>'
      +'<p class="muted">المنفذ بيتحسب من مستخلصات العميل بالبنود. أي زيادة عن كمية المقايسة محتاجة أمر تغيير معتمد الأول.</p>';
  }
  h+='</div><form id="boq-form" class="card"><h2>'+(b.id?'تعديل بند مقايسة':'إضافة بند للمقايسة')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(b.id||'')+'"><div class="form-grid">'
    +field('وصف البند',inp('description',b.description,'text','required placeholder="مثال: خرسانة مسلحة للأساسات"'))
    +field('وحدة القياس',sel('unit',options(BOQ_UNITS,b.unit||'م3')))
    +field('الكمية',inp('quantity',b.quantity,'number','step="0.001" min="0" required'))
    +field('سعر الوحدة (جنيه)',inp('unitPrice',b.unitPrice,'number','step="0.01" min="0" required'))
    +'</div><div id="boq-total"></div><div class="actions">'
    +'<button class="btn" type="submit">'+icon('plus')+' '+(b.id?'حفظ التعديل':'إضافة البند')+'</button>'
    +(b.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
  return h;
}
function coLineRow(l,i,pr){
  const base=boqItems().filter(x=>x.projectId===pr.id);
  return '<div class="form-grid co-line" style="margin-bottom:12px">'
    +field('البند',sel('coBoq_'+i,options(base,l.boqItemId||'',
        x=>x.description+' ('+qtyFmt(x.quantity)+' '+(x.unit||'')+')','— بند جديد —')))
    +field('وصف البند الجديد',inp('coDesc_'+i,l.description,'text','placeholder="لو بند جديد اكتب وصفه"'))
    +field('الوحدة',sel('coUnit_'+i,options(BOQ_UNITS,l.unit||'م3')))
    +field('كمية الزيادة / النقص',inp('coQty_'+i,l.deltaQty,'number','step="0.001" required'),
        'النقص برقم سالب، مثال: ‎-50')
    +field('سعر الوحدة (جنيه)',inp('coPrice_'+i,l.unitPrice,'number','step="0.01" min="0" required'))
    +'<div class="field"><label>&nbsp;</label><button class="btn white small-btn" type="button" data-act="co-del-line" data-row="'+i+'">شيل السطر</button></div>'
    +'</div>';
}
function changeOrdersTabHtml(pr){
  const rows=changeOrders().filter(c=>c.projectId===pr.id)
    .slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const c=editItem.changeOrder||{};
  if(!CO_DRAFT||CO_DRAFT.projectId!==pr.id||CO_DRAFT.editId!==(c.id||''))
    CO_DRAFT={projectId:pr.id,editId:c.id||'',
      lines:(c.lines&&c.lines.length?JSON.parse(JSON.stringify(c.lines))
        :[{boqItemId:'',description:'',unit:'م3',deltaQty:'',unitPrice:''}])};
  let h='<div class="card"><h2>سجل أوامر التغيير</h2>'
    +'<p class="muted">أمر التغيير المعتمد بس هو اللي يغيّر قيمة المشروع والمقايسة. المسودة والمرفوض للسجل فقط.</p>';
  if(!rows.length) h+=emptyState('لسه مفيش أوامر تغيير للمشروع ده');
  else h+='<div class="table-wrap"><table><thead><tr><th>الرقم</th><th>التاريخ</th><th>السبب</th>'
    +'<th class="amt">قيمة التغيير</th><th>الحالة</th><th>اعتماد من</th><th>البنود</th><th></th></tr></thead><tbody>'
    +rows.map(co=>{
      const st=CO_STATUS[co.status]||[co.status,'gray'];
      const total=typeof L().changeOrderTotal==='function'?num(L().changeOrderTotal(co)):num(co.total);
      return '<tr><td><b>'+esc(co.number||'—')+'</b></td><td>'+fmtDateShort(co.date)+'</td>'
        +'<td>'+esc(co.reason||'—')+'</td>'
        +'<td class="amt '+(total>=0?'in':'out')+'"><b>'+fmt(total)+'</b></td>'
        +'<td>'+statusBadge(st[0],st[1])+'</td><td>'+esc(co.approvedBy||'—')+'</td>'
        +'<td>'+(co.lines||[]).map(l=>esc((l.description||(boqItems().find(x=>x.id===l.boqItemId)||{}).description||'بند'))
            +' '+(num(l.deltaQty)>0?'+':'')+qtyFmt(l.deltaQty)+' '+esc(l.unit||'')).join('<br>')+'</td>'
        +'<td><div class="actions" style="margin:0">'
        +'<button class="btn gray small-btn" data-act="edit" data-what="changeOrder" data-id="'+esc(co.id)+'">تعديل</button>'
        +(co.status!=='approved'?'<button class="btn white small-btn" style="color:var(--red-dark)" data-act="delete-co" data-id="'+esc(co.id)+'">حذف</button>':'')
        +'</div></td></tr>';
    }).join('')+'</tbody></table></div>';
  h+='</div><form id="co-form" class="card"><h2>'+(c.id?'تعديل أمر تغيير':'أمر تغيير جديد')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(c.id||'')+'"><div class="form-grid">'
    +field('التاريخ',inp('date',c.date||todayISO(),'date','required'))
    +field('الحالة',sel('status',options(Object.keys(CO_STATUS).map(id=>({id:id,name:CO_STATUS[id][0]})),c.status||'draft')))
    +field('اعتماد من',inp('approvedBy',c.approvedBy,'text','placeholder="اسم اللي اعتمد — لازم لو الحالة معتمد"'))
    +field('سبب التغيير',inp('reason',c.reason,'text','placeholder="مثال: تعديل مخططات بطلب العميل"'))
    +'</div><h3 style="margin:18px 0 10px">بنود الزيادة / النقص</h3>'
    +CO_DRAFT.lines.map((l,i)=>coLineRow(l,i,pr)).join('')
    +'<div class="actions"><button class="btn white" type="button" data-act="co-add-line">'+icon('plus')+' سطر كمان</button>'
    +'<button class="btn" type="submit">'+icon('check')+' حفظ أمر التغيير</button>'
    +(c.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
  return h;
}
function retentionReleaseForm(projectId){
  const ed=editItem.retentionRelease||{};
  const accs=accounts().filter(a=>a.active!==false||a.id===ed.accountId);
  return '<form id="retention-release-form" class="card"><h2>'
    +(ed.id?'تعديل استرداد / رد احتجاز':'استرداد / رد احتجاز بحركة فعلية')+'</h2>'
    +'<p class="muted">هيتسجل سند قبض أو صرف حقيقي يحرّك الخزينة / البنك وينقّص الاحتجاز الباقي — على دفعات أو كله عند التسليم.'
    +(ed.id?' التعديل هيحفظ نفس السجل ونفس رقم السند.':'')+'</p>'
    +'<input type="hidden" name="id" value="'+esc(ed.id||'')+'"><div class="form-grid">'
    +field('الاتجاه',sel('direction',options([
        {id:'client',name:'استرداد من العميل (احتجاز لينا عنده)'},
        {id:'contractor',name:'رد لمقاول باطن / مورد (احتجاز علينا له)'}],ed.direction||'client')))
    +field('الجهة',sel('partyId',options(dropdownParties(ed.partyId||null),ed.partyId||null,p=>partyOptionLabel(p),'— اختار الجهة —')))
    +((projectId||ed.projectId)?'<input type="hidden" name="projectId" value="'+esc(ed.projectId||projectId)+'">'
      :field('المشروع',sel('projectId',options(dropdownProjects(null),null,null,'— كل المشاريع —'))))
    +field('المبلغ (جنيه)',inp('amount',ed.amount||'','number','step="0.01" min="0" required'))
    +field('الخزينة / البنك',sel('accountId',options(accs,ed.accountId||(accs[0]&&accs[0].id),
        a=>a.name+' — معاك فيه '+moneyPlain(accountBalance(a.id)),'— اختار الحساب —')))
    +field('التاريخ',inp('date',ed.date||todayISO(),'date','required'))
    +field('نوع الاسترداد',sel('kind',options([
        {id:'partial',name:'دفعة من الاحتجاز'},{id:'final',name:'استرداد نهائي عند التسليم'}],ed.kind||'partial')))
    +field('ملحوظات',inp('notes',ed.notes||''))
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' '
    +(ed.id?'حفظ تعديل الاسترداد':'تسجيل الاسترداد')+'</button>'
    +(ed.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
}
function retentionTabHtml(pr){
  const sum=retentionSummaryOf({projectId:pr.id});
  const releases=retentionReleases().filter(r=>r.projectId===pr.id)
    .slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const grns=guarantees().filter(g=>g.projectId===pr.id);
  const cardHtml=(title,x,cls)=>'<div class="stat-mini '+safeCls(cls)+'"><div class="label">'+esc(title)+'</div>'
    +'<div class="value">'+money(x.remaining)+'</div>'
    +'<div class="hint">المحتجَز كله '+money(x.held)+' — المسترد '+money(x.released)+'</div></div>';
  let h='<div class="grid grid-3">'
    +cardHtml('احتجاز باقي لينا عند العميل',sum.client,'green')
    +cardHtml('احتجاز باقي علينا للمقاولين',sum.contractor,'amber')
    +'<div class="stat-mini blue"><div class="label">نسبة احتجاز المشروع</div><div class="value">'
    +fmtPct(pr.retentionPct||0)+'%</div><div class="hint">بتتخصم من كل مستخلص عميل</div></div></div>'
    +'<div class="card" style="margin-top:22px"><h2>كشف الاحتجاز والاستردادات</h2>';
  const held=billings().filter(b=>b.projectId===pr.id&&num(b.retention)>0&&b.status!=='rejected');
  if(!held.length&&!releases.length) h+=emptyState('لسه مفيش احتجازات على المشروع ده');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>البيان</th><th>الجهة</th>'
      +'<th class="amt">محتجَز</th><th class="amt">مسترد</th></tr></thead><tbody>'
      +held.map(b=>'<tr><td>'+fmtDateShort(b.date)+'</td><td>احتجاز من '+esc(BILLING_KINDS[b.kind]||b.kind)
        +' '+esc(b.number||'')+'</td><td>'+esc(partyName(b.partyId))+'</td>'
        +'<td class="amt">'+fmt(b.retention)+'</td><td class="amt">—</td></tr>').join('')
      +releases.map(r=>'<tr><td>'+fmtDateShort(r.date)+'</td><td>'
        +(r.direction==='client'?'استرداد احتجاز من العميل':'رد احتجاز لمقاول')
        +(r.kind==='final'?' (نهائي عند التسليم)':' (دفعة)')+' '+esc(r.voucherNo||'')
        +(r.notes?' — '+esc(r.notes):'')+'</td><td>'+esc(partyName(r.partyId))+'</td>'
        +'<td class="amt">—</td><td class="amt in">'+fmt(r.amount)+'</td></tr>').join('')
      +'</tbody></table></div>';
  }
  h+='</div>'+retentionReleaseForm(pr.id)
    +'<div class="card"><h2>ضمانات وتأمينات المشروع</h2>';
  if(!grns.length) h+=emptyState('لسه مفيش خطابات ضمان على المشروع ده')
    +'<div class="actions"><button class="btn white" data-act="nav" data-view="guarantees">إضافة خطاب ضمان</button></div>';
  else h+='<div class="table-wrap"><table><thead><tr><th>النوع</th><th>البنك</th>'
    +'<th class="amt">القيمة</th><th class="amt">الغطاء</th><th>الانتهاء</th><th>الحالة</th></tr></thead><tbody>'
    +grns.map(g=>'<tr><td>'+statusBadge(g.kind||'ضمان','blue')+'</td><td>'+esc(g.bankName||'—')+'</td>'
      +'<td class="amt">'+fmt(g.amount)+'</td><td class="amt">'+fmt(g.cover)+'</td>'
      +'<td>'+fmtDateShort(g.expiryDate)+'</td><td>'+esc(g.status||'ساري')+'</td></tr>').join('')
    +'</tbody></table></div>'
    +'<div class="actions"><button class="btn white" data-act="nav" data-view="guarantees">إدارة خطابات الضمان</button></div>';
  return h+'</div>';
}
function bindRetentionReleaseForm(){
  const f=$('#retention-release-form'); if(!f) return;
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const data={id:fd.get('id')||undefined,direction:fd.get('direction'),partyId:fd.get('partyId'),
      projectId:fd.get('projectId')||null,amount:num(fd.get('amount')),
      accountId:fd.get('accountId'),date:fd.get('date'),kind:fd.get('kind'),
      notes:(fd.get('notes')||'').toString().trim()};
    if(!data.partyId) return fieldError(f,'[name="partyId"]','حقل «الجهة» مطلوب — اختار الجهة الأول');
    if(!data.accountId) return fieldError(f,'[name="accountId"]','حقل «الخزينة / البنك» مطلوب — اختار الحساب الأول');
    if(!(data.amount>0)) return fieldError(f,'[name="amount"]','حقل «المبلغ» لازم يكون أكبر من صفر');
    if(data.id){
      if(await save('updateRetentionRelease',data,'اتحفظ تعديل استرداد الاحتجاز ✓')){
        editItem={}; render();
      }
    }else if(await save('releaseRetention',data,'اتسجل استرداد الاحتجاز ✓')) render();
  });
}
function syncCoDraft(){
  const f=$('#co-form'); if(!f||!CO_DRAFT) return;
  const fd=new FormData(f);
  CO_DRAFT.lines=CO_DRAFT.lines.map((l,i)=>({
    boqItemId:fd.get('coBoq_'+i)||'',description:(fd.get('coDesc_'+i)||'').toString().trim(),
    unit:fd.get('coUnit_'+i),deltaQty:fd.get('coQty_'+i),unitPrice:fd.get('coPrice_'+i)}));
}

/* ---------- 3) ملخص مشروع + كشف حساب + خطة/موازنة ---------- */
/* تعديل المشروع من شاشته نفسها (طلب حامد أثناء التجربة):
 * كل البيانات قابلة للتعديل ومنها قيمة العقد. لو فيه مقايسة
 * بنود فقيمة العقد بتتحسب منها ومن أوامر التغيير المعتمدة
 * والخانة مقفولة مع شرح — ولو مفيش مقايسة فالقيمة اليدوية
 * هي المعتمدة والربح المتوقع والمتبقي يتحدثوا فور الحفظ. */
async function showEditProjectModal(id){
  const pr=projectById(id);
  if(!pr) return toast('المشروع ده مش موجود','error');
  const hasBoq=boqItems().some(b=>b.projectId===pr.id);
  const sum=projectSummary(pr.id);
  const root=$('#modal-root');
  root.innerHTML='<div class="modal-back"><div class="modal" style="max-width:760px">'
    +'<h2>تعديل المشروع</h2>'
    +'<form id="edit-project-form"><div class="form-grid">'
    +field('اسم المشروع',inp('name',pr.name,'text','required'))
    +field('العميل',sel('clientId',options(
        parties().filter(x=>x.kind==='client'&&(!isArchived(x)||x.id===pr.clientId)),
        pr.clientId,null,'— اختار العميل —')))
    +field('الموقع',inp('location',pr.location))
    +field('مدير المشروع',inp('manager',pr.manager))
    +field('حالة المشروع',sel('status',options(
        [{id:'active',name:'قيد التنفيذ'},{id:'finishing',name:'في مرحلة التشطيب'},
         {id:'paused',name:'متوقف مؤقتًا'},{id:'done',name:'منتهي'}],pr.status||'active')))
    +field('نسبة احتجاز الضمان %',inp('retentionPct',pr.retentionPct||0,'number','step="0.01" min="0" max="100"'))
    +field('تاريخ البدء',inp('startDate',pr.startDate,'date'))
    +field('تاريخ الانتهاء / التسليم المتوقع',inp('endDate',pr.endDate,'date'))
    +field('نبّهني قبل التسليم بـ (يوم)',inp('deliveryAlertDays',pr.deliveryAlertDays==null?'':pr.deliveryAlertDays,'number','min="0" max="365" step="1" placeholder="مثال: 7 أو 15 أو 30"'),
        'سيبها فاضية عشان يمشي على الإعداد العام في الإعدادات')
    +(hasBoq
      ? field('قيمة العقد (جنيه)',inp('contractValue',sum.contractValue,'number','step="0.01" min="0" readonly'),
          'المشروع ده له مقايسة بنود، فقيمة العقد بتتحسب لوحدها من إجمالي المقايسة'
          +(num(sum.approvedChangeOrders)?' + أوامر التغيير المعتمدة ('+moneyPlain(sum.approvedChangeOrders)+' جنيه)':'')
          +' = '+moneyPlain(sum.contractValue)+' جنيه. عشان تغيّرها عدّل بنود المقايسة أو اعمل أمر تغيير من تبويبات المشروع.')
      : field('قيمة العقد (جنيه)',inp('contractValue',pr.contractValue,'number','step="0.01" min="0"'),
          'المشروع ده لسه مفيش له مقايسة، فقيمة العقد اللي تكتبها هنا هي المعتمدة والربح المتوقع والمتبقي هيتحسبوا منها على طول'))
    +'</div>'
    +(num(sum.contractValue)===0&&!hasBoq
      ? '<div class="alert amber" style="margin-top:14px">'+icon('alert')
        +'<span>قيمة العقد صفر دلوقتي، عشان كده الربح المتوقع طالع بالسالب. اكتب قيمة العقد الحقيقية واحفظ وهيتظبط فورًا.</span></div>'
      : '')
    +'<div class="actions" style="margin-top:22px">'
    +'<button class="btn" type="submit">'+icon('check')+' حفظ تعديل المشروع</button>'
    +'<button class="btn gray" type="button" id="edit-project-cancel">إلغاء</button>'
    +'</div></form></div></div>';
  snapshotForms(false);
  const close=()=>{ root.innerHTML=''; };
  $('#edit-project-cancel',root).addEventListener('click',close);
  $('.modal-back',root).addEventListener('click',e=>{
    if(e.target.classList.contains('modal-back')) close();
  });
  $('#edit-project-form',root).addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(e.target);
    const item=Object.assign({},pr,{
      name:fd.get('name').toString().trim(),
      clientId:fd.get('clientId')||null,
      location:fd.get('location').toString().trim(),
      manager:fd.get('manager').toString().trim(),
      status:fd.get('status'),
      retentionPct:num(fd.get('retentionPct')),
      startDate:fd.get('startDate'), endDate:fd.get('endDate'),
      contractValue:hasBoq?pr.contractValue:num(fd.get('contractValue'))
    });
    if(!item.name) return fieldError(e.target,'[name="name"]','حقل «اسم المشروع» مطلوب — اكتبه الأول');
    if(!hasBoq&&num(item.contractValue)<0)
      return fieldError(e.target,'[name="contractValue"]','حقل «قيمة العقد» ما ينفعش يكون بالسالب');
    if(await save('saveProject',{item:item},null)){
      close();
      const after=projectSummary(pr.id);
      toast('اتعدل المشروع ✓ قيمة العقد '+moneyPlain(after.contractValue)
        +' جنيه — الربح المتوقع بقى '+moneyPlain(after.expectedProfit)+' جنيه','success');
      render();
    }
  });
}
VIEWS.project=function(params){
  const pr=projectById(params.id);
  if(!pr) return '<div class="card">'+emptyState('المشروع ده مش موجود')+'</div>';
  params.title='مشروع: '+pr.name;
  params.subtitle=(pr.location||'')+(pr.clientId?' · العميل: '+partyName(pr.clientId):'');
  const sum=projectSummary(pr.id);
  const tab=params.tab||'summary';
  const archBannerHtml=isArchived(pr)
    ? '<div class="alert amber">'+icon('alert')+'<span>المشروع ده <b>مؤرشف</b> — متخفي من القوائم، بس بياناته وحركاته وأرصدته محفوظة.</span>'
      +'<span class="spacer"></span>'+archiveButtons('projects',pr)+'</div>' : '';
  const tabs=[['summary','الملخص'],['boq','المقايسة'],['changes','أوامر التغيير'],
    ['statement','كشف الحساب'],['budget','الخطة والموازنة'],['billings','المستخلصات'],
    ['retention','الاحتجاز والضمانات']];
  let h=archBannerHtml+'<div class="tabs no-print">'+tabs.map(t=>
    '<button class="tab'+(tab===t[0]?' active':'')+'" data-act="tab" data-tab="'+esc(t[0])+'">'+esc(t[1])+'</button>').join('')+'</div>';
  if(tab==='boq') return h+boqTabHtml(pr);
  if(tab==='changes') return h+changeOrdersTabHtml(pr);
  if(tab==='retention') return h+retentionTabHtml(pr);
  if(tab==='statement'){
    h+='<div class="card"><h2>كشف حساب المشروع</h2>'
      +'<p style="margin:4px 0 12px;color:var(--muted);font-size:16px;line-height:1.7">الكشف ده كشف مستحقات المشروع (اللي ليك واللي عليك مع العملاء والموردين والمقاولين). '
      +'المصروفات العامة اللي من غير جهة بتظهر في «ملخص المشروع» ومش بتدخل الكشف، فممكن رقم الملخص يختلف عن رقم الكشف وده طبيعي. المواد المصروفة من المخزن على المشروع ومرتجعها بيظهروا هنا بتكلفتهم.</p>'
      +statementHTML('project',pr.id,'كشف حساب مشروع '+pr.name)+'</div>';
    return h;
  }
  if(tab==='budget'){
    const rows=budgets().filter(b=>b.projectId===pr.id);
    /* الفعلي من مصدر المنطق الواحد (مستخلصات وسندات وعهد ومواد
     * ويوميات ومتكررات) بدل حساب واجهة منفصل كان بيعد السندات بس */
    const planSum=(typeof L().budgetPlanSummary==='function')
      ?L().budgetPlanSummary(S,pr.id):{lines:[],totalPlanned:0,totalActual:0,totalDiff:0};
    const actualByCat={};
    planSum.lines.forEach(l=>{ actualByCat[l.category]=l.actual; });
    h+=exportToolbarHtml(['budgets'],{section:'projects',kind:'budgets'})
      +'<div class="card"><h2>خطة تكلفة المشروع مقابل اللي اتصرف فعلاً — بندًا بندًا</h2>'
      +'<p class="muted">الفعلي هنا هو نفس تكلفة المشروع الفعلية موزعة على بنود الخطة، ونسبة الصرف بتظهر برقمها الحقيقي حتى لو عدت 100%.</p>';
    if(planSum.overCount)
      h+='<div class="alert red">'+icon('alert')+'<span>فيه <b>'+fmtCount(planSum.overCount)
        +'</b> بند عدّى المخطط بإجمالي تجاوز <b>'+money(planSum.totalOverrun)+'</b> — راجع البنود الحمرا تحت.</span></div>';
    if(!planSum.lines.length) h+=emptyState('لسه مفيش خطة — ضيف بنود التكلفة المتوقعة تحت');
    else{
      h+='<div class="table-wrap"><table><thead><tr><th>البند</th><th class="amt">المخطط</th>'
        +'<th class="amt">اللي اتصرف فعلاً</th><th class="amt">الفرق</th><th>نسبة الصرف</th><th>الحالة</th></tr></thead><tbody>';
      planSum.lines.forEach(l=>{
        const badge=l.status==='over'?statusBadge('عدّى المخطط بـ'+fmt(l.overrun),'red')
          :l.status==='unplanned'?statusBadge('صرف من غير خطة','red')
          :l.status==='near'?statusBadge('قرب يخلص المخطط','amber')
          :statusBadge('في حدود الخطة','green');
        h+='<tr><td><b>'+esc(l.category)+'</b></td><td class="amt">'+fmt(l.planned)+'</td>'
          +'<td class="amt out">'+fmt(l.actual)+'</td>'
          +'<td class="amt '+(l.diff>=0?'in':'out')+'">'+fmt(l.diff)+'</td>'
          +'<td style="min-width:170px"><div class="progress-line"><div class="progress '
          +(l.status==='over'||l.status==='unplanned'?'red':l.status==='near'?'amber':'')
          +'"><div style="width:'+esc(l.pct)+'%"></div></div><b class="num">'
          +(l.pctRaw===null||l.pctRaw===undefined?'—':fmtPct(l.pctRaw)+'%')+'</b></div></td>'
          +'<td>'+badge+'</td></tr>';
      });
      h+='<tr class="total"><td>الإجمالي</td><td class="amt">'+fmt(planSum.totalPlanned)+'</td>'
        +'<td class="amt">'+fmt(planSum.totalActual)+'</td>'
        +'<td class="amt">'+fmt(planSum.totalDiff)+'</td>'
        +'<td class="num">'+(planSum.totalPctRaw===null||planSum.totalPctRaw===undefined
          ?'—':fmtPct(planSum.totalPctRaw)+'%')+'</td><td></td></tr></tbody></table></div>';
    }
    h+=costVsBoqHtml(pr);
    if(rows.length){
      h+='<h3 style="margin-top:22px">بنود الخطة — عدّل أي بند لو زوّدت أو قلّلت</h3>'
        +'<div class="table-wrap"><table><thead><tr><th>البند</th><th class="amt">التكلفة المخططة</th>'
        +'<th>ملحوظات</th><th></th></tr></thead><tbody>';
      rows.forEach(r=>{
        const act=actualByCat[r.category]||0;
        h+='<tr><td><b>'+esc(r.category)+'</b></td><td class="amt">'+fmt(r.planned)+'</td>'
          +'<td>'+esc(r.notes||'—')+'</td>'
          +'<td style="white-space:nowrap"><button type="button" class="btn white small-btn" data-act="edit-budget" data-id="'+esc(r.id)+'">✏️ تعديل</button> '
          +(act>0.005
            ? '<span class="hint" title="اتصرف على البند ده فعلًا فما ينفعش يتحذف">اتصرف عليه '+fmt(act)+'</span>'
            : '<button type="button" class="btn white small-btn" style="color:var(--red-dark)" data-act="delete-budget" data-id="'+esc(r.id)+'">حذف</button>')
          +'</td></tr>';
      });
      h+='</tbody></table></div>';
    }
    const eb=editItem.budget||{};
    h+='<form id="budget-form" style="margin-top:20px"><h3>'
      +(eb.id?'✏️ تعديل بند الخطة — زوّد أو قلّل براحتك':'➕ إضافة بند للخطة')+'</h3>'
      +'<p class="muted">اكتب اسم أي بند من عندك (مثال: أعمال محارة، سباكة، كهرباء) أو اختار من الاقتراحات — البند الجديد هيظهر بعدها في سندات الصرف عشان الصرف الفعلي يتربط بيه.</p>'
      +'<div class="form-grid">'
      +'<input type="hidden" name="id" value="'+esc(eb.id||'')+'">'
      +field('اسم البند','<input name="category" type="text" list="pay-categories" required value="'
        +esc(eb.category||'')+'" placeholder="اكتب اسم البند">'
        +'<datalist id="pay-categories">'
        +payCategories().map(c=>'<option value="'+esc(c)+'">').join('')+'</datalist>')
      +field('التكلفة المخططة (جنيه)',inp('planned',eb.planned,'number','step="0.01" min="0.01" required'))
      +field('ملحوظات',inp('notes',eb.notes||''))
      +'</div><div class="actions"><button class="btn" type="submit">'
      +(eb.id?'حفظ التعديل':icon('plus')+' إضافة للخطة')+'</button>'
      +(eb.id?'<button class="btn gray" type="button" data-act="cancel-edit-budget">إلغاء التعديل</button>':'')
      +'</div></form></div>';
    return h;
  }
  if(tab==='billings'){
    const rows=visibleBillings(false).filter(b=>b.projectId===pr.id);
    h+='<div class="card"><h2>مستخلصات وفواتير المشروع</h2>'+billingsTable(rows)
      +'<div class="actions"><button class="btn" data-act="nav" data-view="billings">'+icon('plus')+' إضافة مستخلص</button></div></div>';
    return h;
  }
  const st=projectStatusInfo(pr);
  h+=deliveryBannerHtml(pr);
  h+='<div class="grid grid-4" style="margin-top:22px">'
    +'<div class="stat-mini blue"><div class="label">قيمة العقد</div><div class="value">'+money(sum.contractValue)+'</div></div>'
    +'<div class="stat-mini green"><div class="label">استلمنا من العميل</div><div class="value">'+money(sum.received)+'</div>'
    +'<div class="hint">المتبقي لنا: '+money(sum.remaining)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">دافعين على المشروع</div><div class="value">'+money(sum.paid)+'</div>'
    +'<div class="hint">وعلينا لسه: '+money(sum.owed)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">الربح المتوقع</div><div class="value">'+money(sum.expectedProfit)+'</div>'
    +'<div class="hint">التكلفة المخططة: '+money(sum.plannedCost)+'</div></div></div>'
    +((sum.boqTotal>0||sum.retentionHeldForUs>0||sum.retentionHeldByUs>0||num(sum.materialsCost)>0)
      ? '<div class="grid grid-4" style="margin-top:22px">'
        +'<div class="stat-mini blue"><div class="label">قيمة المقايسة (بالمعتمد)</div><div class="value">'+money(sum.boqTotal)+'</div>'
        +(sum.approvedChangeOrders?'<div class="hint">منها أوامر تغيير معتمدة: '+money(sum.approvedChangeOrders)+'</div>':'')+'</div>'
        +'<div class="stat-mini green"><div class="label">المنفذ فعليًا من المقايسة</div><div class="value">'+money(sum.executedValue)+'</div></div>'
        +'<div class="stat-mini amber"><div class="label">المتبقي من المقايسة</div><div class="value">'+money(sum.remainingBoqValue)+'</div></div>'
        +'<div class="stat-mini blue"><div class="label">احتجاز لينا عند العميل</div><div class="value">'+money(sum.retentionHeldForUs)+'</div>'
        +'<div class="hint">واحتجاز علينا للمقاولين: '+money(sum.retentionHeldByUs)+'</div></div>'
        +'<div class="stat-mini amber"><div class="label">مواد مصروفة من المخزن</div><div class="value">'+money(sum.materialsCost||0)+'</div>'
        +'<div class="hint">التكلفة الكلية حتى الآن: '+money(sum.actualCost)+'</div></div></div>'
      : '')
    +(num(sum.contractValue)===0
      ? '<div class="alert amber" style="margin-top:22px">'+icon('alert')
        +'<span>قيمة العقد لسه <b>صفر</b>، عشان كده الربح المتوقع طالع بالسالب. دوس «تعديل المشروع» وحط قيمة العقد الحقيقية وهيتظبط فورًا'
        +(boqItems().some(b=>b.projectId===pr.id)
          ? ' — أو راجع مقايسة البنود لأن قيمتها هي اللي بتغذي قيمة العقد.'
          : '.')
        +'</span><span class="spacer"></span>'
        +'<button class="btn amber small-btn" data-act="edit-project" data-id="'+esc(pr.id)+'">تعديل المشروع</button></div>'
      : '')
    +'<div class="card" style="margin-top:22px"><h2>بيانات المشروع</h2>'
    +'<div class="kv"><span class="k">الحالة</span><span class="v">'+statusBadge(st.label,st.cls)+'</span></div>'
    +'<div class="kv"><span class="k">العميل</span><span class="v">'+esc(pr.clientId?partyName(pr.clientId):'—')+'</span></div>'
    +'<div class="kv"><span class="k">الموقع</span><span class="v">'+esc(pr.location||'—')+'</span></div>'
    +'<div class="kv"><span class="k">مدير المشروع</span><span class="v">'+esc(pr.manager||'—')+'</span></div>'
    +'<div class="kv"><span class="k">من</span><span class="v">'+fmtDate(pr.startDate)+'</span></div>'
    +'<div class="kv"><span class="k">تاريخ التسليم المتوقع</span><span class="v">'+fmtDate(pr.endDate)
    +(()=>{ const d=deliveryInfoOf(pr); return d?' — '+esc(deliveryText(d)):''; })()+'</span></div>'
    +'<div class="kv"><span class="k">تنبيه قبل التسليم</span><span class="v">'
    +fmtCount(typeof L().deliveryAlertDaysOf==='function'?L().deliveryAlertDaysOf(S,pr):30)+' يوم'
    +(pr.deliveryAlertDays==null?' (الإعداد العام)':' (خاص بالمشروع)')+'</span></div>'
    +'<div class="actions no-print">'
    +'<button class="btn navy" data-act="edit-project" data-id="'+esc(pr.id)+'">✏️ تعديل المشروع</button>'
    +'<button class="btn" data-act="nav" data-view="voucher" data-kind="receipt" data-project="'+esc(pr.id)+'">'+icon('down')+' استلمت فلوس للمشروع</button>'
    +'<button class="btn red" data-act="nav" data-view="voucher" data-kind="payment" data-project="'+esc(pr.id)+'">'+icon('up')+' دفعت فلوس للمشروع</button>'
    +'<button class="btn white" data-act="tab" data-tab="statement">'+icon('doc')+' كشف حساب المشروع</button>'
    +archiveButtons('projects',pr)
    +'</div></div>'
    +(()=>{ const rel=partiesForProjectUi(pr.id,'',false)
        .filter(x=>{ try{ return L().projectRelatedPartyIds(S,pr.id).has(x.id); }catch(e){ return false; } });
      if(!rel.length) return '';
      return '<div class="card" style="margin-top:22px"><h2>جهات المشروع</h2>'
        +'<p class="muted">عميل المشروع ومورديه ومقاوليه المرتبطين بيه بس.</p>'
        +rel.map(x=>'<div class="move-row"><div class="what"><div class="t">'+esc(x.name)+'</div>'
          +'<div class="s">'+esc(PARTY_KINDS[x.kind]||x.kind||'')+'</div></div>'
          +'<div>'+balanceWords(partyBalance(x.id),x.kind)+'</div>'
          +'<button class="btn blue small-btn" data-act="nav" data-view="party" data-id="'+esc(x.id)+'">فتح</button>'
          +'<button class="btn white small-btn" data-act="nav" data-view="reports" data-fparty="'+esc(x.id)+'" data-fproject="'+esc(pr.id)+'">حركاته في المشروع</button>'
          +'</div>').join('')+'</div>'; })()
    +'<div class="card" style="margin-top:22px"><h2>مرفقات المشروع</h2>'
    +'<p class="muted">صور العقد والمخططات ومحاضر الاستلام وأي PDF يخص المشروع — محفوظة على جهازك مع بيانات البرنامج.</p>'
    +attachmentsHtml('project',pr.id,'ملفات المشروع')+'</div>';
  return h;
};
AFTER.project=function(params){
  bindStatementFilter();
  bindRetentionReleaseForm();
  const bf=$('#boq-form');
  if(bf){
    const paint=()=>{
      const fd=new FormData(bf);
      const tot=num(fd.get('quantity'))*num(fd.get('unitPrice'));
      $('#boq-total').innerHTML='<div class="totals-bar"><span>إجمالي البند: <span class="num">'
        +fmt(tot)+'</span> جنيه</span></div>';
    };
    bf.addEventListener('input',paint); paint();
    bf.addEventListener('submit',async e=>{
      e.preventDefault();
      const fd=new FormData(bf);
      const item={id:fd.get('id')||uid('boq'),projectId:params.id,
        description:fd.get('description').toString().trim(),unit:fd.get('unit'),
        quantity:num(fd.get('quantity')),unitPrice:num(fd.get('unitPrice'))};
      if(await save('saveBoqItem',{item:item},'اتحفظ بند المقايسة ✓')){ editItem={}; render(); }
    });
  }
  const cf=$('#co-form');
  if(cf) cf.addEventListener('submit',async e=>{
    e.preventDefault();
    syncCoDraft();
    const fd=new FormData(cf);
    const item={id:fd.get('id')||uid('co'),projectId:params.id,
      number:(editItem.changeOrder&&editItem.changeOrder.number)||'',
      date:fd.get('date'),status:fd.get('status'),
      approvedBy:fd.get('approvedBy').toString().trim(),
      reason:fd.get('reason').toString().trim(),
      lines:CO_DRAFT.lines.map(l=>({boqItemId:l.boqItemId||null,
        description:l.description,unit:l.unit,
        deltaQty:num(l.deltaQty),unitPrice:num(l.unitPrice)}))};
    if(await save('saveChangeOrder',{item:item},
        item.status==='approved'?'اتعتمد أمر التغيير واتحدثت قيمة المشروع ✓':'اتحفظ أمر التغيير ✓')){
      editItem={}; CO_DRAFT=null; render();
    }
  });
  const f=$('#budget-form'); if(!f) return;
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const item={ id:fd.get('id')||uid('bud'), projectId:params.id, category:fd.get('category'),
      planned:num(fd.get('planned')), notes:fd.get('notes').toString().trim() };
    item.category=String(item.category||'').trim();
    if(!item.category) return fieldError(f,'[name="category"]','حقل «بند الخطة» مطلوب — اكتب اسم البند الأول');
    if(!(item.planned>0)) return fieldError(f,'[name="planned"]','حقل «التكلفة المخططة» لازم يكون أكبر من صفر — ولو البند مش مطلوب احذفه بدل ما تخليه صفر');
    if(await save('saveBudget',{item:item},
        fd.get('id')?'اتعدّل بند الخطة واتحدثت كل الأرقام ✓':'اتضاف البند للخطة')){
      editItem={}; render();
    }
  });
};

/* ---------- 6) العملاء / الموردين / المقاولين ---------- */
function partyForm(kind,party){
  party=party||{};
  const k=party.kind||kind||'client';
  const isEmp=k==='employee'||k==='worker';
  const isWorker=k==='worker';
  const openHint=isEmp
    ? 'لو عليه سلفة أو عهدة قديمة لسه ما اتسوّتش من قبل البرنامج اكتبها هنا'
    : (k==='client')
      ? 'لو ليك فلوس عنده من قبل ما تبدأ البرنامج اكتبها هنا'
      : 'لو عليك فلوس له من قبل ما تبدأ البرنامج اكتبها هنا';
  const codeField=field('الكود',inp('code',party.code||'هيتولد تلقائيًا عند الحفظ','text','readonly'),
    isWorker?'كود العامل ثابت وما بيتكررش — كل عامل لوحده':isEmp?'كود الموظف/المهندس ثابت وما بيتكررش':'');
  const head=party.id?'تعديل بيانات '+(isWorker?'العامل':isEmp?'الموظف / المهندس':(PARTY_KINDS[k]||'الجهة'))
    :(isWorker?'إضافة عامل جديد':isEmp?'إضافة موظف / مهندس جديد':'إضافة '+(PARTY_KINDS[k]||'جهة')+' جديد');
  let fieldsHtml=field('الاسم',inp('name',party.name,'text','required placeholder="الاسم بالكامل"'))
    +codeField;
  if(isEmp){
    fieldsHtml+=field('الوظيفة / المسمى',
        inp('jobTitle',partyJob(party),'text','list="job-titles" placeholder="مثال: مهندس موقع"')
        +'<datalist id="job-titles"><option value="مهندس موقع"></option><option value="مهندس مكتب فني"></option>'
        +'<option value="مشرف"></option><option value="عامل"></option><option value="محاسب"></option>'
        +'<option value="أمين مخزن"></option><option value="سائق"></option>'
        +'<option value="حداد"></option><option value="نجار"></option><option value="بنا"></option>'
        +'<option value="مبيض محارة"></option><option value="سباك"></option><option value="كهربائي"></option></datalist>')
      +(isWorker
        ? field('اليومية (جنيه)',inp('dailyWage',party.dailyWage,'number','step="0.01" min="0" placeholder="أجرة اليوم"'))
          +field('المشروع المرتبط',sel('projectId',options(dropdownProjects(party.projectId),party.projectId,null,'— من غير مشروع محدد —')))
        : '')
      +field('رقم الموبايل',inp('phone',party.phone,'tel','placeholder="اختياري"'))
      +field('عليه سلف / عهد قديمة (جنيه)',inp('openingBalance',party.openingBalance,'number','step="0.01" min="0"'),openHint)
      +field('ملاحظات',inp('notes',party.notes,'text','placeholder="اختياري"'));
  }else{
    fieldsHtml+=field('النوع',sel('kind',options(Object.keys(PARTY_KINDS).map(id=>({id:id,name:PARTY_KINDS[id]})),k)))
      +field('رقم التليفون',inp('phone',party.phone,'tel'))
      +field('الرقم الضريبي',inp('taxNo',party.taxNo))
      +field('النشاط',inp('activity',party.activity,'text','placeholder="مثال: توريد حديد تسليح"'))
      +field('رصيد أول المدة (جنيه)',inp('openingBalance',party.openingBalance,'number','step="0.01" min="0"'),openHint)
      +field('مهلة السداد (يوم)',inp('creditDays',party.creditDays,'number','min="0" placeholder="مثال: 30"'))
      +field('ملحوظات',inp('notes',party.notes));
  }
  return '<form id="party-form" class="card"><h2>'+esc(head)+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(party.id||'')+'">'
    +(isEmp?'<input type="hidden" name="kind" value="'+esc(k)+'">':'')
    +'<div class="form-grid">'+fieldsHtml
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ</button>'
    +(party.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
}
VIEWS.parties=function(params){
  const kind=params.kind||'client';
  const label={client:'العملاء',supplier:'الموردين',contractor:'المقاولين',employee:'الموظفين والمهندسين',worker:'العمال',other:'جهات أخرى'}[kind]||'الجهات';
  params.title=label;
  const show=!!params.showArchived;
  const fProject=params.fProject||'';
  const list=(kind==='employee'?employees(show):kind==='worker'?workersList(show)
      :parties().filter(p=>p.kind===kind&&(show||!isArchived(p))))
    .filter(p=>kind!=='worker'||!fProject||!p.projectId||p.projectId===fProject);
  const archN=parties().filter(p=>p.kind===kind&&isArchived(p)).length;
  const q=(params.q||'').trim();
  const shown=q?list.filter(p=>normAr(p.name).includes(normAr(q))
    ||normAr(partyCode(p)).includes(normAr(q))||normAr(partyJob(p)).includes(normAr(q))
    ||String(p.phone||'').includes(q)):list;
  let h='<div class="tabs">'
    +['client','supplier','contractor','employee','worker','other'].map(k=>
      '<button class="tab'+(k===kind?' active':'')+'" data-act="party-tab" data-kind="'+esc(k)+'">'
      +esc({client:'العملاء',supplier:'الموردين',contractor:'المقاولين',employee:'الموظفين والمهندسين',worker:'العمال',other:'أخرى'}[k]||'')+'</button>').join('')
    +'</div>'
    +'<div class="filter-bar"><div class="search-box"><input id="party-search" type="text" placeholder="'
    +((kind==='employee'||kind==='worker')?'دوّر بالاسم أو الكود أو الوظيفة...':'دوّر بالاسم أو الكود...')+'" value="'+esc(q)+'"></div>'
    +(kind==='worker'
      ? '<div class="field"><label>فلترة العمال على حسب المشروع</label>'
        +'<select id="worker-project-filter">'+options(dropdownProjects(fProject),fProject,null,'— كل المشاريع —')+'</select></div>'
        +(fProject?'<button type="button" class="btn gray" data-act="clear-worker-filter">إلغاء الفلتر — كل العمال</button>':'')
      : '')
    +archiveToggleHtml(show,archN)+'</div>'
    +exportToolbarHtml(PARTY_DATASET[kind]?[PARTY_DATASET[kind]]:[],{section:partyKindSection(kind),kind:kind})
    +listAddButton('parties:'+kind,'إضافة '+(PARTY_KINDS[kind]||'جهة')+' جديد',
      partyKindSection(kind),'party-form',!!(editItem.party&&editItem.party.id));
  if(!shown.length) h+='<div class="card">'+emptyState('لسه مفيش '+label+' — ضيف أول واحد من زر الإضافة اللي فوق')+'</div>';
  else h+='<div class="grid grid-3">'+shown.map(p=>{
    const bal=partyBalance(p.id);
    const sum=(kind==='employee'||kind==='worker')?advSummary(p.id):null;
    return '<div class="item-card"><div class="head-ico '+(kind==='client'?'blue':kind==='supplier'?'amber':kind==='employee'?'rose':'green')+'">'
      +icon(kind==='client'?'users':kind==='supplier'?'truck':kind==='contractor'?'helmet':kind==='employee'?'brief':'owner')+'</div>'
      +'<h3>'+esc(p.name)+(isArchived(p)?' '+statusBadge('مؤرشف','gray'):'')+'</h3>'
      +(partyCode(p)?'<div style="margin-bottom:8px"><span class="badge blue num">'+esc(partyCode(p))+'</span></div>':'')
      +'<div class="meta">'+esc(((kind==='employee'||kind==='worker')?partyJob(p):p.activity)||PARTY_KINDS[p.kind]||'')
      +(kind==='worker'&&num(p.dailyWage)?' · يومية '+moneyPlain(p.dailyWage):'')
      +(kind==='worker'&&p.projectId?' · '+esc(projectName(p.projectId)):'')
      +(p.phone?' · <span class="num">'+esc(p.phone)+'</span>':'')+'</div>'
      +(sum?'<div class="big" style="margin-bottom:14px">'
          +(sum.open>0.005?'<span class="out">عليه سلف وعهد لسه مفتوحة '+money(sum.open)+'</span>'
            +'<div class="meta" style="margin:4px 0 0">'+fmtCount(sum.openCount)+' سلفة / عهدة مفتوحة</div>'
            :'<span class="badge gray">مفيش عليه سلف ولا عهد مفتوحة</span>')
          +'</div>'
        :'<div class="big" style="margin-bottom:14px">'+balanceWords(bal,p.kind)+'</div>')
      +'<div class="actions" style="margin:0">'
      +((kind==='employee'||kind==='worker')?'<button class="btn small-btn" data-act="nav" data-view="advances" data-party="'+esc(p.id)+'">'+icon('advance')+' سلفة</button>':'')
      +'<button class="btn blue small-btn" data-act="nav" data-view="party" data-id="'+esc(p.id)+'">الملخص</button>'
      +'<button class="btn white small-btn" data-act="nav" data-view="party" data-id="'+esc(p.id)+'" data-tab="statement">'+icon('doc')+' كشف حساب</button>'
      +'<button class="btn gray small-btn" data-act="edit" data-what="party" data-id="'+esc(p.id)+'">تعديل</button>'
      +archiveButtons('parties',p)
      +'</div></div>';
  }).join('')+'</div>';
  if(isListFormOpen('parties:'+kind,!!(editItem.party&&editItem.party.id)))
    h+='<div style="margin-top:24px">'+partyForm(kind,editItem.party)+'</div>';
  return h;
};
AFTER.parties=function(params){
  bindPartyForm();
  const wf=$('#worker-project-filter');
  if(wf) wf.addEventListener('change',()=>{ view.params.fProject=wf.value; render(); });
  const s=$('#party-search');
  if(s) s.addEventListener('input',()=>{
    const val=s.value, pos=s.selectionStart;
    view.params.q=val; render();
    const s2=$('#party-search'); if(s2){ s2.focus(); s2.setSelectionRange(pos,pos); }
  });
};
function bindPartyForm(){
  const f=$('#party-form'); if(!f) return;
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const prev=partyById(fd.get('id'))||{};
    const kind=fd.get('kind')||prev.kind||'client';
    const jobTitle=fd.get('jobTitle')?fd.get('jobTitle').toString().trim():(prev.jobTitle||'');
    const item=Object.assign({},prev,{ id:fd.get('id')||uid('pty'),
      name:fd.get('name').toString().trim(), kind:kind,
      code:prev.code||'', jobTitle:jobTitle,
      phone:fd.get('phone').toString().trim(),
      taxNo:fd.get('taxNo')?fd.get('taxNo').toString().trim():(prev.taxNo||''),
      dailyWage:fd.get('dailyWage')?num(fd.get('dailyWage')):(prev.dailyWage||0),
      projectId:fd.get('projectId')?fd.get('projectId'):(prev.projectId||null),
      activity:(kind==='employee'||kind==='worker')?jobTitle
        :(fd.get('activity')?fd.get('activity').toString().trim():(prev.activity||'')),
      openingBalance:num(fd.get('openingBalance')),
      creditDays:fd.get('creditDays')?num(fd.get('creditDays')):(prev.creditDays||0),
      notes:fd.get('notes').toString().trim() });
    if(!item.name) return fieldError(f,'[name="name"]','حقل «الاسم» مطلوب — اكتبه الأول');
    if(await save('saveParty',{item:item},'اتحفظت البيانات')){
      editItem={}; view.params.kind=item.kind; render();
    }
  });
}
function workersForProjectUi(projectId,selectedId){
  if(typeof L().workersForProject==='function'){
    try{ return L().workersForProject(S,projectId||'',selectedId||''); }catch(e){}
  }
  return workersList().filter(p=>!projectId||!p.projectId||p.projectId===projectId||p.id===selectedId);
}
function workerStatementHtml(p){
  let ws=null;
  if(typeof L().workerSummary==='function'){ try{ ws=L().workerSummary(S,p.id); }catch(e){} }
  if(!ws) return '';
  const rows=laborRows().filter(r=>r.workerId===p.id)
    .sort((x,y)=>String(y.date).localeCompare(String(x.date)));
  let h='<div class="grid grid-4" style="margin-bottom:18px">'
    +'<div class="stat-mini blue"><div class="label">أيام شغل مسجلة</div><div class="value">'+fmtCount(ws.days)+'</div></div>'
    +'<div class="stat-mini green"><div class="label">إجمالي أجوره</div><div class="value">'+money(ws.wages)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">سلف لسه عليه</div><div class="value">'+money(ws.advancesOpen)+'</div>'
    +'<div class="hint">'+fmtCount(ws.openCount)+' سلفة مفتوحة من أصل '+fmtCount(ws.advancesCount)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">صافي أجوره بعد سلف اليومية</div><div class="value">'+money(ws.netWages)+'</div></div></div>';
  if(rows.length){
    h+='<h3>يومياته</h3><div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>المشروع</th>'
      +'<th class="amt">أجرة اليوم</th><th class="amt">سلفة اليومية</th><th class="amt">الصافي</th></tr></thead><tbody>'
      +rows.map(r=>'<tr><td>'+fmtDateShort(r.date)+'</td><td>'+esc(projectName(r.projectId))+'</td>'
        +'<td class="amt">'+fmt(num(r.workers)*num(r.dailyWage))+'</td>'
        +'<td class="amt">'+fmt(r.advances)+'</td>'
        +'<td class="amt"><b>'+fmt(num(r.workers)*num(r.dailyWage)-num(r.advances))+'</b></td></tr>').join('')
      +'</tbody></table></div>';
  }else h+='<p class="muted">لسه مفيش يوميات مربوطة بالعامل ده — اربطه من شاشة يومية العمال.</p>';
  return h;
}
VIEWS.party=function(params){
  const p=partyById(params.id);
  if(!p) return '<div class="card">'+emptyState('الجهة دي مش موجودة')+'</div>';
  const isEmp=p.kind==='employee'||p.kind==='worker';
  const isWorker=p.kind==='worker';
  params.title=isEmp?p.name+(partyCode(p)?' ('+partyCode(p)+')':'')
    :(PARTY_KINDS[p.kind]||'')+': '+p.name;
  params.subtitle=(isEmp?partyJob(p):p.activity)||'';
  const bal=partyBalance(p.id);
  const tab=params.tab||'summary';
  let h=(isArchived(p)
      ? '<div class="alert amber">'+icon('alert')+'<span>الجهة دي <b>مؤرشفة</b> — متخفية من القوائم، بس بياناتها وحركاتها ورصيدها محفوظين وبيتحسبوا.</span>'
        +'<span class="spacer"></span>'+archiveButtons('parties',p)+'</div>' : '')
    +'<div class="tabs no-print">'
    +'<button class="tab'+(tab==='summary'?' active':'')+'" data-act="tab" data-tab="summary">الملخص</button>'
    +'<button class="tab'+(tab==='statement'?' active':'')+'" data-act="tab" data-tab="statement">كشف الحساب</button></div>';
  if(tab==='statement')
    return h+'<div class="card"><h2>كشف حساب '+esc(p.name)
      +(partyCode(p)?' <span class="badge blue num">'+esc(partyCode(p))+'</span>':'')+'</h2>'
      +(isEmp?'<p class="muted">سلفه وعهدته وتصفياتها والباقي عليه — الوارد هو اللي أخده، والمنصرف هو اللي اتسوّى.</p>':'')
      +(isWorker?workerStatementHtml(p):'')
      +statementHTML('party',p.id,'كشف حساب '+p.name+(partyCode(p)?' '+partyCode(p):''))+'</div>';
  const myBillings=visibleBillings(false).filter(b=>b.partyId===p.id);
  const myChecks=checks().filter(c=>c.partyId===p.id&&checkIsOpen(c));
  const sum=isEmp?advSummary(p.id):null;
  if(isEmp){
    h+='<div class="grid grid-3">'
      +'<div class="stat-mini '+(sum.open>0.005?'amber':'green')+'"><div class="label">عليه سلف وعهد لسه مفتوحة</div>'
      +'<div class="value">'+money(sum.open)+'</div>'
      +'<div class="hint">'+fmtCount(sum.openCount)+' سلفة / عهدة مفتوحة من أصل '+fmtCount(sum.count)+'</div></div>'
      +'<div class="stat-mini green"><div class="label">اتسوّى خلاص</div><div class="value">'+money(sum.settled)+'</div></div>'
      +'<div class="stat-mini blue"><div class="label">الرصيد الحالي كله</div>'
      +'<div class="value" style="font-size:27px">'+balanceWords(bal,p.kind)+'</div>'
      +'<div class="hint">نفس رصيد كشف الحساب بالظبط</div></div></div>';
  }else{
    h+='<div class="grid grid-3">'
      +'<div class="stat-mini '+(bal>0?'green':bal<0?'red':'blue')+'"><div class="label">الرصيد الحالي</div>'
      +'<div class="value" style="font-size:27px">'+balanceWords(bal,p.kind)+'</div></div>'
      +'<div class="stat-mini blue"><div class="label">مستخلصات وفواتير مفتوحة</div><div class="value">'
      +fmtCount(myBillings.filter(b=>billingRemaining(b)>0).length)+'</div>'
      +'<div class="hint">بإجمالي متبقي '+money(myBillings.reduce((s,b)=>s+Math.max(0,billingRemaining(b)),0))+'</div></div>'
      +'<div class="stat-mini amber"><div class="label">شيكات لسه ما اتصرفتش</div><div class="value">'+fmtCount(myChecks.length)+'</div>'
      +'<div class="hint">بإجمالي '+money(myChecks.reduce((s,c)=>s+num(c.amount),0))+'</div></div></div>';
  }
  const myProjects=projectsForAlloc(p.id,'',false)
    .filter(pr=>partyHasRelatedProjects(p.id));
  if(myProjects.length){
    h+='<div class="card" style="margin-top:22px"><h2>مشاريع '+esc(p.name)+'</h2>'
      +'<p class="muted">المشاريع المرتبطة بالجهة دي بس — دوس أي مشروع لفتحه، أو افتح التقارير مفلترة عليها.</p>'
      +myProjects.map(pr=>'<div class="move-row"><div class="what"><div class="t">'+esc(pr.name)+'</div>'
        +'<div class="s">'+esc(pr.location||'')+'</div></div>'
        +'<button class="btn blue small-btn" data-act="nav" data-view="project" data-id="'+esc(pr.id)+'">فتح المشروع</button>'
        +'<button class="btn white small-btn" data-act="nav" data-view="reports" data-fparty="'+esc(p.id)+'" data-fproject="'+esc(pr.id)+'">حركاته مع الجهة</button>'
        +'</div>').join('')+'</div>';
  }
  h+='<div class="card" style="margin-top:22px"><h2>البيانات</h2>'
    +'<div class="kv"><span class="k">الكود</span><span class="v num">'+esc(partyCode(p)||'—')+'</span></div>'
    +'<div class="kv"><span class="k">النوع</span><span class="v">'+esc(isEmp?'موظف / مهندس':(PARTY_KINDS[p.kind]||p.kind))+'</span></div>';
  if(isEmp){
    h+='<div class="kv"><span class="k">الوظيفة / المسمى</span><span class="v">'+esc(partyJob(p)||'—')+'</span></div>'
      +'<div class="kv"><span class="k">رقم الموبايل</span><span class="v num">'+esc(p.phone||'—')+'</span></div>'
      +(isWorker?'<div class="kv"><span class="k">اليومية</span><span class="v">'+(num(p.dailyWage)?money(p.dailyWage):'—')+'</span></div>'
        +'<div class="kv"><span class="k">المشروع المرتبط</span><span class="v">'+esc(p.projectId?projectName(p.projectId):'—')+'</span></div>':'')
      +'<div class="kv"><span class="k">ملاحظات</span><span class="v">'+esc(p.notes||'—')+'</span></div>';
  }else{
    h+='<div class="kv"><span class="k">التليفون</span><span class="v num">'+esc(p.phone||'—')+'</span></div>'
      +'<div class="kv"><span class="k">الرقم الضريبي</span><span class="v num">'+esc(p.taxNo||'—')+'</span></div>'
      +'<div class="kv"><span class="k">النشاط</span><span class="v">'+esc(p.activity||'—')+'</span></div>'
      +'<div class="kv"><span class="k">مهلة السداد</span><span class="v">'+(p.creditDays?fmt(p.creditDays)+' يوم':'—')+'</span></div>'
      +'<div class="kv"><span class="k">ملحوظات</span><span class="v">'+esc(p.notes||'—')+'</span></div>';
  }
  h+='<div class="actions no-print">'
    +(isEmp?'<button class="btn" data-act="nav" data-view="advances" data-party="'+esc(p.id)+'">'+icon('advance')+' سلفة جديدة له</button>':'')
    +'<button class="btn" data-act="nav" data-view="voucher" data-kind="receipt" data-party="'+esc(p.id)+'">'+icon('down')+' استلمت منه فلوس</button>'
    +'<button class="btn red" data-act="nav" data-view="voucher" data-kind="payment" data-party="'+esc(p.id)+'">'+icon('up')+' دفعت له فلوس</button>'
    +'<button class="btn white" data-act="tab" data-tab="statement">'+icon('doc')+' كشف الحساب</button>'
    +archiveButtons('parties',p)
    +'</div></div>';
  if(p.kind==='contractor'&&typeof L().subcontractorStatement==='function'){
    const st=L().subcontractorStatement(S,p.id,null);
    if(st.rows.length){
      h+='<div class="card"><h2>كشف مقاول الباطن</h2>'
        +'<div class="grid grid-4" style="margin-bottom:16px">'
        +'<div class="stat-mini blue"><div class="label">إجمالي مستخلصاته</div><div class="value">'+money(st.gross)+'</div></div>'
        +'<div class="stat-mini green"><div class="label">المدفوع له (من السندات)</div><div class="value">'+money(st.paid)+'</div></div>'
        +'<div class="stat-mini red"><div class="label">الصافي المتبقي له</div><div class="value">'+money(st.remaining)+'</div></div>'
        +'<div class="stat-mini amber"><div class="label">احتجاز باقي علينا له</div><div class="value">'+money(st.retentionRemaining)+'</div>'
        +'<div class="hint">المحتجَز '+money(st.retentionHeld)+' — المردود '+money(st.retentionReleased)+'</div></div></div>'
        +'<div class="table-wrap"><table><thead><tr><th>المستخلص</th><th>المشروع</th><th>التاريخ</th>'
        +'<th class="amt">الإجمالي</th><th class="amt">احتجاز</th><th class="amt">غرامة</th>'
        +'<th class="amt">حجز خامات</th><th class="amt">الصافي</th><th class="amt">اتدفع</th><th class="amt">المتبقي</th></tr></thead><tbody>'
        +st.rows.map(r=>'<tr><td><b>'+esc(r.billing.number||'—')+'</b>'
          +(r.progressPct?' <span class="badge blue">إنجاز '+fmtPct(r.progressPct)+'%</span>':'')+'</td>'
          +'<td>'+esc(r.billing.projectId?projectName(r.billing.projectId):'—')+'</td>'
          +'<td>'+fmtDateShort(r.billing.date)+'</td>'
          +'<td class="amt">'+fmt(r.gross)+'</td><td class="amt">'+fmt(r.retention)+'</td>'
          +'<td class="amt">'+fmt(r.penalty)+'</td><td class="amt">'+fmt(r.materialsDeduction)+'</td>'
          +'<td class="amt"><b>'+fmt(r.net)+'</b></td><td class="amt in">'+fmt(r.paid)+'</td>'
          +'<td class="amt '+(r.remaining>0?'out':'in')+'"><b>'+fmt(r.remaining)+'</b></td></tr>').join('')
        +'</tbody></table></div></div>';
    }
  }
  if(p.kind==='client'||p.kind==='contractor'||p.kind==='supplier'){
    const rs=retentionSummaryOf({partyId:p.id});
    const x=p.kind==='client'?rs.client:rs.contractor;
    if(x.held>0) h+='<div class="card"><h2>الاحتجاز</h2><div class="grid grid-3">'
      +'<div class="stat-mini blue"><div class="label">المحتجَز كله</div><div class="value">'+money(x.held)+'</div></div>'
      +'<div class="stat-mini green"><div class="label">المسترد / المردود</div><div class="value">'+money(x.released)+'</div></div>'
      +'<div class="stat-mini amber"><div class="label">الباقي '+(p.kind==='client'?'لينا عنده':'علينا له')+'</div><div class="value">'+money(x.remaining)+'</div></div>'
      +'</div></div>';
  }
  if(p.kind==='supplier'&&typeof L().supplierReceiptsSummary==='function'){
    const sr=L().supplierReceiptsSummary(S,p.id);
    if(sr.count) h+='<div class="card"><h2>استلامات مواد للمخزن من المورد ده</h2>'
      +'<div class="grid grid-3">'
      +'<div class="stat-mini blue"><div class="label">إجمالي الاستلامات ('+fmtCount(sr.count)+' إذن)</div><div class="value">'+money(sr.total)+'</div></div>'
      +'<div class="stat-mini green"><div class="label">المدفوع منها (من السندات)</div><div class="value">'+money(sr.paid)+'</div></div>'
      +'<div class="stat-mini red"><div class="label">المتبقي له من الاستلامات</div><div class="value">'+money(sr.remaining)+'</div>'
      +'<div class="hint">داخل في رصيده وكشفه فوق — نفس الأرقام</div></div></div></div>';
  }
  if(myBillings.length) h+='<div class="card"><h2>المستخلصات والفواتير</h2>'+billingsTable(myBillings)+'</div>';
  h+='<div class="card" style="margin-top:22px">'
    +attachmentsHtml('party',p.id,'مرفقات الجهة (صور فواتير / عقود / مستندات)')+'</div>';
  return h;
};

/* ---------- 5) الخزن والبنوك والمحافظ ---------- */
function accountKindLabel(a){
  if(a.type==='wallet') return a.bankName||'محفظة موبايل';
  if(a.type==='bank') return 'حساب بنك'+(a.bankName?' — '+a.bankName:'');
  return ACCOUNT_TYPES[a.type]||a.type;
}
function accountIcon(a){
  return a.type==='bank'?'bank':a.type==='wallet'?'phone':a.type==='check'?'check':'cash';
}
VIEWS.accounts=function(){
  const list=accounts();
  const a=editItem.account||{};
  const formOpen=isListFormOpen('accounts',!!a.id);
  const accountFormHtml='<form id="account-form" class="card"><h2>'+(a.id?'تعديل الحساب':'إضافة خزينة / بنك / محفظة')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(a.id||'')+'"><div class="form-grid">'
    +field('اسم الحساب',inp('name',a.name,'text','required placeholder="مثال: خزينة رئيسية / بنك CIB / فودافون كاش الشركة"'))
    +field('النوع',sel('kind',options(
        [{id:'cash',name:'خزينة كاش'},{id:'bank',name:'حساب بنك'}]
        .concat(WALLET_PROVIDERS.map(w=>({id:'wallet:'+w,name:w})))
        .concat([{id:'check',name:'شيكات تحت التحصيل'}]),
        a.type==='wallet'?'wallet:'+(a.bankName||'InstaPay'):(a.type||'cash'))))
    +field('اسم البنك (لو حساب بنك)',inp('bankName',a.type==='bank'?a.bankName:''))
    +field('رقم الحساب',inp('accountNo',a.accountNo))
    +field('العملة',sel('currency',options(
        CURRENCY_OPTIONS.map(c=>({id:c[0],name:c[1]+' ('+c[0]+')'}))
          .concat(CURRENCY_OPTIONS.some(c=>c[0]===currencyCodeOf(a))?[]
            :[{id:currencyCodeOf(a),name:currencyCodeOf(a)}]),
        currencyCodeOf(a))),
        'حساب بعملة غير الجنيه رصيده منفصل ومش بيتلخبط مع إجمالي الجنيه')
    +field('الرصيد الافتتاحي (بعملة الحساب)',inp('openingBalance',a.openingBalance,'number','step="0.01"'),'الفلوس اللي كانت موجودة قبل ما تبدأ البرنامج')
    +field('المسؤول عن الحساب',inp('responsible',a.responsible))
    +'<div class="check-line"><input type="checkbox" name="active" '+(a.active===false?'':'checked')+'><span>الحساب شغال</span></div>'
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ الحساب</button>'
    +(a.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
  let h=exportToolbarHtml(['accounts','accountMovements'],{section:'accounts'})
    +listAddButton('accounts','إضافة خزينة / بنك / محفظة','accounts','account-form',!!a.id);
  if(!list.length) h+='<div class="card">'+emptyState('لسه مفيش خزن ولا بنوك — ضيف أول حساب من زر الإضافة اللي فوق')+'</div>';
  else h+='<div class="grid grid-3">'+list.map(acc=>{
    const bal=accountBalance(acc.id);
    return '<div class="item-card"><div class="head-ico '+(acc.type==='bank'?'blue':acc.type==='wallet'?'amber':'green')+'">'
      +icon(accountIcon(acc))+'</div><h3>'+esc(acc.name)+'</h3>'
      +'<div class="meta">'+esc(accountKindLabel(acc))+' · '+esc(accountCurrencyLabel(acc))
      +(acc.accountNo?' · حساب رقم <span class="num">'+esc(acc.accountNo)+'</span>':'')
      +(acc.active===false?' · '+statusBadge('موقوف','gray'):'')+'</div>'
      +'<div class="big '+(bal<0?'out':'in')+'" style="margin-bottom:14px">'+moneyCur(bal,acc)+'</div>'
      +'<div class="actions" style="margin:0">'
      +'<button class="btn blue small-btn" data-act="nav" data-view="account" data-id="'+esc(acc.id)+'">'+icon('doc')+' كشف حساب</button>'
      +'<button class="btn gray small-btn" data-act="edit" data-what="account" data-id="'+esc(acc.id)+'">تعديل</button>'
      +'</div></div>';
  }).join('')+'</div>'
  +'<div class="spend-strip" style="margin-top:24px"><span class="label">إجمالي اللي معاك بالجنيه</span>'
  +'<span class="value">'+money(totalCash())+'</span><span class="hint">خزن + بنوك + محافظ بالجنيه بس</span></div>'
  +(foreignBalances().length
    ? '<div class="card" style="margin-top:22px"><h2>أرصدة عملات تانية (منفصلة)</h2>'
      +foreignBalances().map(r=>'<div class="kv"><span class="k">'+esc(r.label)+' ('+esc(r.code)+')</span>'
        +'<span class="v"><span class="num">'+fmt(r.total)+'</span> '+esc(r.label)+'</span></div>').join('')
      +'<p class="muted">دي مش داخلة في إجمالي الجنيه فوق. التحويل بين العملات بسعر يدوي من شاشة «حوّلت بين الخزن»، والتقارير المحولة بسعر معلن في وضع المحاسب.</p></div>'
    : '');
  if(formOpen) h+='<div style="margin-top:24px">'+accountFormHtml+'</div>';
  return h;
};
AFTER.party=function(){ bindStatementFilter(); };
AFTER.accounts=function(){
  const f=$('#account-form'); if(!f) return;
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const kind=fd.get('kind').toString();
    const isWallet=kind.indexOf('wallet:')===0;
    const item={ id:fd.get('id')||uid('acc'), name:fd.get('name').toString().trim(),
      type:isWallet?'wallet':kind,
      bankName:isWallet?kind.slice(7):fd.get('bankName').toString().trim(),
      accountNo:fd.get('accountNo').toString().trim(),
      currency:fd.get('currency').toString().trim()||'EGP',
      openingBalance:num(fd.get('openingBalance')),
      responsible:fd.get('responsible').toString().trim(),
      active:!!fd.get('active') };
    if(!item.name) return fieldError(f,'[name="name"]','حقل «اسم الحساب» مطلوب — اكتبه الأول');
    if(item.type==='bank'&&!item.bankName) item.bankName=item.name;
    const placeHint=item.type==='bank'?'bank'
      :item.type==='wallet'?(item.bankName==='InstaPay'?'insta':'wallet'):'treasury';
    if(await save('saveAccount',{item:item,placeHint:placeHint},'اتحفظ الحساب')){ editItem={}; render(); }
  });
};
VIEWS.account=function(params){
  const a=accountById(params.id);
  if(!a) return '<div class="card">'+emptyState('الحساب ده مش موجود')+'</div>';
  params.title='كشف حساب: '+a.name;
  params.subtitle=accountKindLabel(a)+(a.accountNo?' · رقم الحساب '+a.accountNo:'');
  return '<div class="card"><h2>'+esc(a.name)+' — الرصيد الحالي: <span class="'+(accountBalance(a.id)<0?'out':'in')+'">'
    +moneyCur(accountBalance(a.id),a)+'</span></h2>'
    +(isEgpAcc(a)?'':'<p class="muted">الحساب ده بعملة '+esc(accountCurrencyLabel(a))
      +' — أرقام الكشف بعملة الحساب نفسها، ومش داخلة في إجماليات الجنيه.</p>')
    +accountStatementHTML(a,params)+'</div>';
};
AFTER.account=function(){ bindAccountStatement(); };

/* ---------- البحث ---------- */
/* م8 خطوة 26.1.2: normAr في ui-helpers، والبديل هنا مطابق. */
const normAr=(ErpUi&&ErpUi.normAr)||function(x){
  return String(x==null?'':x).toLowerCase()
    .replace(/[إأآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي')
    .replace(/[\u064B-\u0652]/g,'').replace(/\s+/g,' ').trim();
};
function movementRowHtml(r){
  const t=allTxs().find(x=>x.id===r.id);
  let title='',sub='',ico='doc',cls='tr',sign='';
  if(r.type==='transaction'&&t){
    const w=txWhat(t); title=w.title; sub=w.sub;
    const isIn=t.kind==='receipt'||t.kind==='owner_in';
    ico=t.kind==='transfer'?'swap':isIn?'down':'up';
    cls=t.kind==='transfer'?'tr':isIn?'in':'out';
    sign=t.kind==='transfer'?'':isIn?'+':'−';
  }else if(r.type==='check'){
    title=r.description+' رقم '+r.voucherNo
      +(r.partyId?' — '+partyName(r.partyId):'')
      +(r.projectId?' · '+projectName(r.projectId):'');
    sub='الاستحقاق '+fmtDateShort(r.date)+' · '+(CHECK_STATUS[r.status]||r.status||'');
    ico='check'; cls=r.kind==='in'?'in':'out'; sign=r.kind==='in'?'+':'−';
  }else if(r.type==='billing'){
    title=(BILLING_KINDS[r.kind]||'مستخلص')+' رقم '+(r.voucherNo||'—')
      +(r.partyId?' — '+partyName(r.partyId):'')
      +(r.projectId?' · '+projectName(r.projectId):'');
    sub=fmtDateShort(r.date)+(r.description?' · '+r.description:'');
    ico='doc'; cls=r.kind==='client_cert'?'in':'out'; sign='';
  }else if(r.type==='stockMove'||r.type==='purchaseRequest'||r.type==='purchaseOrder'||r.type==='goodsReceipt'){
    title=r.description+' '+(r.voucherNo||'')
      +(r.partyId?' — '+partyName(r.partyId):'')
      +(r.projectId?' · '+projectName(r.projectId):'');
    sub=fmtDateShort(r.date);
    ico=r.type==='stockMove'?'box':'cart'; cls='tr'; sign='';
  }else{
    title='سلفة / عهدة '+(r.voucherNo||'')+(r.partyId?' — '+partyName(r.partyId):'');
    sub=fmtDateShort(r.date)+(r.description?' · '+r.description:'');
    ico='advance'; cls='out'; sign='';
  }
  const openBtn=r.type==='transaction'
    ? '<button class="btn blue small-btn" data-act="open-movement" data-id="'+esc(r.id)+'">فتح الحركة</button>'
    : '<button class="btn blue small-btn" data-act="nav" data-view="'
      +(r.type==='check'?'checks':r.type==='billing'?'billings':r.type==='stockMove'?'warehouse':(r.type==='purchaseRequest'||r.type==='purchaseOrder'||r.type==='goodsReceipt')?'purchasing':'advances')+'">فتح الشاشة</button>';
  return '<div class="move-row'+(r.cancelled?' cancelled':'')+'">'
    +'<div class="move-ico '+safeClassToken(cls)+'">'+icon(ico)+'</div>'
    +'<div class="what"><div class="t">'+esc(title)+(r.cancelled?' (ملغية)':'')
    +(r.archived?' '+statusBadge('مؤرشف','gray'):'')+'</div>'
    +'<div class="s">'+esc(sub)+' · لقيناها بـ: '+esc(r.matched)+'</div></div>'
    +'<div class="amt '+safeClassToken(cls)+'">'+esc(sign)+' '+money(r.amount)+'</div>'
    +openBtn
    +(r.partyId&&partyById(r.partyId)?'<button class="btn white small-btn" data-act="nav" data-view="party" data-id="'+esc(r.partyId)+'" data-tab="statement">'+icon('doc')+' كشف الجهة</button>':'')
    +(r.projectId&&projectById(r.projectId)?'<button class="btn white small-btn" data-act="nav" data-view="project" data-id="'+esc(r.projectId)+'" data-tab="statement">'+icon('doc')+' كشف المشروع</button>':'')
    +'</div>';
}
async function showMovement(id){
  const t=allTxs().find(x=>x.id===id);
  if(!t) return toast('الحركة مش موجودة','error');
  const w=txWhat(t);
  const kindLabel={receipt:'قبض — استلمت فلوس',payment:'صرف — دفعت فلوس',transfer:'تحويل بين الخزن',
    owner_in:'صاحب الشركة حط فلوس',owner_out:'صاحب الشركة أخد فلوس'}[t.kind]||t.kind;
  let h='<h2>'+esc(kindLabel)+(t.cancelled?' (ملغية)':'')+'</h2>'
    +'<div class="kv"><span class="k">رقم الإذن</span><span class="v">'+esc(t.voucherNo||'—')+'</span></div>'
    +'<div class="kv"><span class="k">التاريخ</span><span class="v">'+fmtDate(t.date)+'</span></div>'
    +'<div class="kv"><span class="k">المبلغ</span><span class="v">'+money(txTotal(t))+'</span></div>'
    +(t.description?'<div class="kv"><span class="k">البيان</span><span class="v">'+esc(t.description)+'</span></div>':'')
    +(t.responsible?'<div class="kv"><span class="k">المسؤول عن الصرف</span><span class="v">'+esc(t.responsible)+'</span></div>':'')
    +'<h3 style="margin-top:18px">'+(t.kind==='receipt'?'الفلوس دخلت فين؟':'الفلوس اتحركت منين؟')+'</h3>'
    +(t.lines||[]).map(l=>'<div class="kv"><span class="k">'+esc(accountName(l.accountId))
      +(l.method?' · '+esc(l.method):'')+(l.ref?' · مرجع '+esc(l.ref):'')
      +(t.kind==='transfer'?(l.dir==='in'?' · داخل':' · خارج'):'')
      +'</span><span class="v">'+dualMoneyHtml(l.amount,accountById(l.accountId),l.fxRate)+'</span></div>').join('');
  if((t.allocations||[]).length)
    h+='<h3 style="margin-top:18px">على مين / على إيه؟</h3>'
      +(t.allocations||[]).map(a=>'<div class="kv"><span class="k">'
        +esc([a.partyId?partyName(a.partyId):'',a.projectId?projectName(a.projectId):'',a.category||'',
            allocationNatureLabel(t.kind,allocationNatureUi(t.kind,a))]
          .filter(Boolean).join(' · ')||'مصروف عام')
        +'</span><span class="v">'+money(a.amount)+'</span></div>').join('');
  if(t.cancelled&&(t.cancelReason||t.cancelledAt))
    h+='<div class="kv"><span class="k">الإلغاء</span><span class="v">'
      +esc([t.cancelledAt?fmtDate(t.cancelledAt):'',t.cancelledBy||'',t.cancelReason||'']
        .filter(Boolean).join(' · '))+'</span></div>';
  h+=attachmentsHtml('transaction',t.id,'مرفقات السند');
  h+=auditTrailHtml('transaction',t.id);
  const partyId=((t.allocations||[]).find(a=>a.partyId)||{}).partyId;
  const projectId=((t.allocations||[]).find(a=>a.projectId)||{}).projectId;
  h+='<div class="actions" style="margin-top:22px">'
    +printVoucherButtonHtml(t,'','طباعة سند رسمي')
    +(!t.cancelled?'<button class="btn" data-act="edit-movement" data-id="'+esc(t.id)+'">✏️ فتح وتعديل الحركة</button>':'')
    +(partyId?'<button class="btn blue" data-act="nav" data-view="party" data-id="'+esc(partyId)+'" data-tab="statement">'+icon('doc')+' كشف الجهة</button>':'')
    +(projectId?'<button class="btn white" data-act="nav" data-view="project" data-id="'+esc(projectId)+'" data-tab="statement">'+icon('doc')+' كشف المشروع</button>':'')
    +'<button class="btn gray" data-modal="cancel">قفل</button></div>';
  await modal(h);
}
VIEWS.search=function(params){
  const q=(params.q||'').trim(); const nq=normAr(q);
  params.title='نتائج البحث عن: '+q;
  const scope={projectId:params.fProject||'',partyId:params.fParty||''};
  const relatedParties=scope.projectId&&typeof L().projectRelatedPartyIds==='function'
    ? L().projectRelatedPartyIds(S,scope.projectId) : null;
  const relatedProjects=scope.partyId&&typeof L().partyRelatedProjectIds==='function'
    ? L().partyRelatedProjectIds(S,scope.partyId) : null;
  const prs=(can('projects','view')?projects():[]).filter(p=>(normAr(p.name).includes(nq)||normAr(p.location||'').includes(nq))
    &&(!scope.projectId||p.id===scope.projectId)
    &&(!relatedProjects||!relatedProjects.size||relatedProjects.has(p.id)));
  const pts=parties().filter(p=>can(tableSection('parties',p),'view')).filter(p=>(normAr(p.name).includes(nq)||normAr(partyCode(p)).includes(nq)
    ||normAr(partyJob(p)).includes(nq)||String(p.phone||'').includes(q))
    &&(!scope.partyId||p.id===scope.partyId)
    &&(!relatedParties||!relatedParties.size||relatedParties.has(p.id)));
  const acs=(scope.projectId||scope.partyId)?[]
    :(can('accounts','view')?accounts():[]).filter(a=>normAr(a.name).includes(nq));
  const moves=((typeof L().searchMovements==='function')?L().searchMovements(S,q):[])
    .filter(m=>{
      const sec=m.section||({check:'checks',billing:'billings',advance:'advances',
        stockMove:'warehouse',purchaseRequest:'purchasing',purchaseOrder:'purchasing',
        goodsReceipt:'purchasing'}[m.type]
        ||(m.type==='transaction'
          ? (((allTxs().find(x=>x.id===m.id)||{}).kind||'').startsWith('owner')?'owner':'vouchers')
          :'home'));
      return can(sec,'view')
        &&(!scope.projectId||m.projectId===scope.projectId)
        &&(!scope.partyId||m.partyId===scope.partyId);
    });
  let h=scopeFilterHtml(params);
  if(moves.length) h+='<div class="card"><h2>الحركات ('+fmtCount(moves.length)+')</h2>'
    +'<p class="muted">سندات وشيكات ومستخلصات وسلف وحركات مخزن ومستندات شراء مطابقة لبحثك — دوس «فتح الحركة» أو كشفها.</p>'
    +moves.map(movementRowHtml).join('')+'</div>';
  if(prs.length) h+='<div class="sec-head"><h2>مشاريع</h2></div><div class="proj-grid" style="margin-bottom:26px">'
    +prs.map((p,i)=>projectCard(p,i)).join('')+'</div>';
  if(pts.length) h+='<div class="card"><h2>عملاء وموردين ومقاولين وموظفين</h2>'
    +pts.map(p=>'<div class="move-row"><div class="move-ico tr">'+icon(p.kind==='employee'?'brief':'users')+'</div>'
      +'<div class="what"><div class="t">'+esc(p.name)+(isArchived(p)?' '+statusBadge('مؤرشف','gray'):'')+'</div><div class="s">'
      +esc((partyCode(p)?partyCode(p)+' · ':'')+(p.kind==='employee'?(partyJob(p)||'موظف / مهندس'):(PARTY_KINDS[p.kind]||'')))+'</div></div>'
      +'<div>'+balanceWords(partyBalance(p.id),p.kind)+'</div>'
      +'<button class="btn blue small-btn" data-act="nav" data-view="party" data-id="'+esc(p.id)+'">فتح</button>'
      +(isArchived(p)?archiveButtons('parties',p):'')+'</div>').join('')
    +'</div>';
  if(acs.length) h+='<div class="card"><h2>خزن وبنوك</h2>'
    +acs.map(a=>'<div class="move-row"><div class="move-ico in">'+icon(accountIcon(a))+'</div>'
      +'<div class="what"><div class="t">'+esc(a.name)+'</div><div class="s">'+esc(accountKindLabel(a))+'</div></div>'
      +'<div class="amt in">'+money(accountBalance(a.id))+'</div>'
      +'<button class="btn blue small-btn" data-act="nav" data-view="account" data-id="'+esc(a.id)+'">كشف حساب</button></div>').join('')
    +'</div>';
  if(!moves.length&&!prs.length&&!pts.length&&!acs.length) h+='<div class="card">'+emptyState('مفيش نتائج لـ «'+q+'» — جرّب رقم إذن أو رقم شيك أو مبلغ أو اسم جهة')+'</div>';
  return h;
};

AFTER.search=function(){ bindScopeFilter(); };

/* ---------- فلترة مترابطة مشروع/جهة (v16) ----------
   اختيار مشروع يفلتر الجهات، واختيار جهة يفلتر المشاريع،
   و«الكل» + زرار إلغاء الفلتر بضغطة. الفلتر عرض بس. */
function partiesForProjectUi(projectId,selectedId,showAll){
  if(typeof L().partiesForProject==='function'){
    try{ return L().partiesForProject(S,projectId||'',selectedId||'',!!showAll); }catch(e){}
  }
  return dropdownParties(selectedId);
}
function scopeFilterHtml(params){
  const projectId=params.fProject||'', partyId=params.fParty||'';
  const projOpts=options(projectsForAlloc(partyId,projectId,false),projectId,null,'— كل المشاريع —');
  const partyOpts=options(partiesForProjectUi(projectId,partyId,false),partyId,
    p=>partyOptionLabel(p),'— كل العملاء والموردين والمقاولين —');
  return '<div class="filter-bar no-print scope-filter">'
    +'<div class="field"><label>فلترة على حسب المشروع</label>'
    +'<select data-scope="projectId">'+projOpts+'</select></div>'
    +'<div class="field"><label>فلترة على حسب العميل / المورد / المقاول</label>'
    +'<select data-scope="partyId">'+partyOpts+'</select></div>'
    +((projectId||partyId)
      ? '<button type="button" class="btn gray" data-act="clear-scope">إلغاء الفلتر — عرض الكل</button>'
        +'<span class="muted">المعروض مفلتر'
        +(projectId?' على مشروع <b>'+esc(projectName(projectId))+'</b>':'')
        +(partyId?' وعلى <b>'+esc(partyName(partyId))+'</b>':'')
        +' — الأرصدة الرسمية ما اتغيرتش</span>'
      : '<span class="muted">اختار مشروع أو جهة وكل اللي تحت هيتفلتر على حسبه</span>')
    +'</div>';
}
function bindScopeFilter(){
  $$('[data-scope]').forEach(selEl=>selEl.addEventListener('change',()=>{
    if(selEl.getAttribute('data-scope')==='projectId') view.params.fProject=selEl.value;
    else view.params.fParty=selEl.value;
    view.params.vouchersPage=1; view.params.movementsPage=1;
    render();
  }));
}
/* ربط متبادل جهة↔مشروع في أي نموذج فيه القائمتين:
   اختيار جهة يفلتر المشاريع، واختيار مشروع يفلتر الجهات،
   ومسح الاختيار يرجّع الكل فمفيش تقييد. */
function bindPartyProjectFilter(form){
  if(!form) return;
  const pSel=form.querySelector('select[name="partyId"]');
  const prSel=form.querySelector('select[name="projectId"]');
  if(!pSel||!prSel) return;
  const refillProjects=()=>{
    const cur=prSel.value;
    const list=projectsForAlloc(pSel.value,cur,false);
    prSel.innerHTML=options(list,cur,null,'— من غير مشروع —');
    prSel.value=list.some(p=>p.id===cur)?cur:'';
  };
  const refillParties=()=>{
    const cur=pSel.value;
    const list=partiesForProjectUi(prSel.value,cur,false);
    pSel.innerHTML=options(list,cur,p=>partyOptionLabel(p),'— اختار الجهة —');
    pSel.value=list.some(p=>p.id===cur)?cur:'';
  };
  pSel.addEventListener('change',refillProjects);
  prSel.addEventListener('change',refillParties);
}

/* ---------- 4) نموذج استلمت / دفعت (جهات وطرق دفع متعددة) ---------- */
let VD=null; // مسودة السند الحالية
function newVoucherDraft(params){
  const kind=params.kind==='payment'?'payment':'receipt';
  VD={ kind:kind, date:todayISO(), responsible:'', description:'',
    paymentManual:false,paymentSplit:false,
    category:kind==='receipt'?'مستخلص':'مواد بناء',
    allocations:[{partyId:params.party||'',projectId:params.project||'',category:'',nature:'account',boqItemId:'',amount:''}],
    lines:[(()=>{const first=accounts().find(a=>a.active!==false)||{};
      const place=placeOfAccount(first.id?first:null);
      return {place:place,accountId:first.id||'',
        method:methodsForPlaceUi(place)[0],amount:'',ref:''};})()] };
  return VD;
}
/* v22: فتح أي حركة في شاشة إدخالها للتعديل (من آخر الحركات،
 * أو كشف الخزنة/البنك، أو واجهة كل السدادات) */
let TD=null; // مسودة تعديل تحويل
function voucherDraftFromTx(t){
  VD={ kind:t.kind, editId:t.id, voucherNo:t.voucherNo||'',
    paymentManual:!!(t.lines&&t.lines.length>1),
    paymentSplit:!!(t.lines&&t.lines.length>1),
    sourceRef:t.sourceRef||null, date:t.date||todayISO(),
    responsible:t.responsible||'', description:t.description||'',
    category:t.category||(t.kind==='receipt'?'مستخلص':'مواد بناء'),
    allocations:(t.allocations&&t.allocations.length?t.allocations:[{}]).map(a=>({
      partyId:a.partyId||'',projectId:a.projectId||'',billingId:a.billingId||'',
      category:a.category||'',nature:allocationNatureUi(t.kind,a),taxType:a.taxType||'',taxAccountCode:a.taxAccountCode||'',boqItemId:a.boqItemId||'',
      amount:a.amount==null?'':a.amount,
      showAllProjects:true,showAllParties:true})),
    lines:(t.lines&&t.lines.length?t.lines:[{}]).map(l=>{
      const acc=accountById(l.accountId);
      return {place:placeOfAccount(acc),accountId:l.accountId||'',
        method:l.method||methodsForPlaceUi(placeOfAccount(acc))[0],
        amount:l.amount==null?'':l.amount,fxRate:l.fxRate||'',ref:l.ref||''};
    }) };
  return VD;
}
function editMovement(id){
  const t=allTxs().find(x=>x.id===id);
  if(!t) return toast('الحركة مش موجودة','error');
  if(t.cancelled) return showMovement(id);
  const mr=$('#modal-root'); if(mr) mr.innerHTML='';
  if(t.kind==='receipt'||t.kind==='payment'){
    voucherDraftFromTx(t);
    go('voucher',{kind:t.kind,editId:t.id});
  }else if(t.kind==='transfer'){
    TD=JSON.parse(JSON.stringify(t));
    go('transfer',{editId:t.id});
  }else if(t.kind==='owner_in'||t.kind==='owner_out'){
    go('owner',{editId:t.id});
  }else showMovement(id);
}
function billingOptionsFor(partyId,selectedId,projectId){
  let rows;
  if(typeof L().billingsForParty==='function'){
    try{ rows=L().billingsForParty(S,partyId||'',projectId||'',selectedId||''); }catch(e){}
  }
  if(!rows) rows=billings().filter(b=>(!partyId||b.partyId===partyId)
    &&(!projectId||b.projectId===projectId||b.id===selectedId)
    &&billingRemaining(b)>0.005&&(!isArchived(b)||b.id===selectedId));
  return options(rows,selectedId,
    b=>((b.number||'بدون رقم')+(b.projectId?' · '+projectName(b.projectId):'')
      +' — متبقي '+moneyPlain(billingRemaining(b))),
    '— من غير مستخلص / فاتورة —');
}
function projectsForAlloc(partyId,selectedId,showAll){
  if(typeof L().projectsForParty==='function'){
    try{ return L().projectsForParty(S,partyId||'',selectedId||'',!!showAll); }catch(e){}
  }
  return dropdownProjects(selectedId);
}
function partyHasRelatedProjects(partyId){
  if(!partyId||typeof L().partyRelatedProjectIds!=='function') return false;
  try{ return L().partyRelatedProjectIds(S,partyId).size>0; }catch(e){ return false; }
}
/* تغيير العميل/المورد يفلتر المشاريع والمستخلصات في نفس السطر فورًا
   من غير ما يضيع المبلغ المدخل ولا باقي السند */
function refreshAllocRow(row){
  const pSel=$('[data-v="partyId"]',row), prSel=$('[data-v="projectId"]',row),
    bSel=$('[data-v="billingId"]',row), boqSel=$('[data-v="boqItemId"]',row);
  if(!pSel||!prSel||!bSel) return;
  const showAll=row.getAttribute('data-show-all-projects')==='1';
  const showAllParties=row.getAttribute('data-show-all-parties')==='1';
  const curParty=pSel.value;
  const curProject=prSel.value, curBilling=bSel.value;
  if(!showAllParties){
    const plist=partiesForProjectUi(curProject,curParty,false);
    pSel.innerHTML=options(plist,curParty,p=>partyOptionLabel(p),'— اختار الجهة (لازم) —');
    pSel.value=plist.some(p=>p.id===curParty)?curParty:'';
  }
  prSel.innerHTML=options(projectsForAlloc(pSel.value,curProject,showAll),
    curProject,null,'— اختار المشروع (لازم) —');
  if(curProject&&$$('option',prSel).some(o=>o.value===curProject)) prSel.value=curProject;
  else prSel.value='';
  bSel.innerHTML=billingOptionsFor(pSel.value,'',prSel.value);
  if(curBilling&&$$('option',bSel).some(o=>o.value===curBilling)) bSel.value=curBilling;
  if(boqSel){
    const curBoq=bSel.value?'':boqSel.value;
    boqSel.innerHTML=boqOptionsForProject(prSel.value,curBoq);
    boqSel.value=$$('option',boqSel).some(o=>o.value===curBoq)?curBoq:'';
    boqSel.disabled=!!bSel.value;
  }
  const toggle=$('[data-act="toggle-all-projects"]',row);
  if(toggle){
    const filtered=!!pSel.value&&!showAll&&partyHasRelatedProjects(pSel.value);
    toggle.style.display=(pSel.value&&partyHasRelatedProjects(pSel.value))?'':'none';
    toggle.textContent=filtered?'عرض كل المشاريع':'مشاريع الجهة دي بس';
  }
  const hint=$('.alloc-filter-hint',row);
  if(hint) hint.textContent=(pSel.value&&!showAll&&partyHasRelatedProjects(pSel.value))
    ? 'المشاريع والمستخلصات المعروضة بتاعة الجهة المختارة بس' : '';
}
function allocRow(al,i,isReceipt){
  const partyOpts=options(al.showAllParties?dropdownParties(al.partyId)
      :partiesForProjectUi(al.projectId,al.partyId,false),
    al.partyId,p=>partyOptionLabel(p),'— اختار الجهة (لازم) —');
  const showAll=!!al.showAllProjects;
  const projOpts=options(projectsForAlloc(al.partyId,al.projectId,showAll),al.projectId,null,'— اختار المشروع (لازم) —');
  const billingOpts=billingOptionsFor(al.partyId,al.billingId,al.projectId);
  const canFilter=!!al.partyId&&partyHasRelatedProjects(al.partyId);
  return '<div class="dyn-row alloc" data-alloc-row="'+i+'" data-show-all-projects="'+(showAll?'1':'0')+'" data-show-all-parties="'+(al.showAllParties?'1':'0')+'">'
    +'<div class="field"><label>'+(isReceipt?'استلمت من مين؟ *':'دفعت لمين؟ *')+'</label>'
    +'<select data-v="partyId">'+partyOpts+'</select>'
    +'<button type="button" class="btn-quick" data-act="quick-party" data-row="'+i+'">+ '+(isReceipt?'عميل':'مورد / مقاول')+' جديد</button>'
    +(al.projectId?'<button type="button" class="btn-quick" data-act="toggle-all-parties" data-row="'+i+'">'
      +(al.showAllParties?'جهات المشروع ده بس':'عرض كل الجهات')+'</button>':'')
    +'</div>'
    +'<div class="field"><label>على مشروع إيه؟ *</label><select data-v="projectId">'+projOpts+'</select>'
    +'<button type="button" class="btn-quick" data-act="quick-project" data-row="'+i+'">+ مشروع جديد</button>'
    +'<button type="button" class="btn-quick" data-act="toggle-all-projects" data-row="'+i+'"'
    +(canFilter?'':' style="display:none"')+'>'+(showAll?'مشاريع الجهة دي بس':'عرض كل المشاريع')+'</button>'
    +'<div class="hint alloc-filter-hint">'
    +(canFilter&&!showAll?'المشاريع والمستخلصات المعروضة بتاعة الجهة المختارة بس':'')+'</div></div>'
    +'<div class="field"><label>مستخلص / فاتورة (اختياري)</label><select data-v="billingId">'+billingOpts+'</select></div>'
    +'<div class="field"><label>البند</label><select data-v="category">'
    +options(isReceipt?REC_CATEGORIES:payCategories(),al.category||VD.category)+'</select></div>'
    +(!isReceipt?'<div class="field"><label>بند مقايسة للمصروف (اختياري)</label>'
      +'<select data-v="boqItemId">'+boqOptionsForProject(al.projectId,al.boqItemId)+'</select>'
      +'<div class="hint">للمصروف المباشر؛ سداد مستخلص تكلفته من مستخلصه</div></div>':'')
    +'<div class="field"><label>دي طبيعتها إيه؟</label><select data-v="nature">'
    +'<option value="account"'+(allocationNatureUi(isReceipt?'receipt':'payment',al)==='account'?' selected':'')+'>دفعة تحت الحساب / سداد مستحق</option>'
    +'<option value="direct"'+(allocationNatureUi(isReceipt?'receipt':'payment',al)==='direct'?' selected':'')+'>'
    +(isReceipt?'إيراد مباشر خلص':'مصروف مباشر خلص')+'</option>'
    +'<option value="tax"'+(allocationNatureUi(isReceipt?'receipt':'payment',al)==='tax'?' selected':'')+'>'
    +(isReceipt?'استرداد / تسوية ضرائب مستحقة':'سداد ضرائب مستحقة')+'</option></select>'
    +'<div class="hint">المباشر لا يسيب رصيد على الجهة؛ تحت الحساب يتخصم من مستخلص/فاتورة بعدين؛ سداد الضرائب بيقفل المستحق الضريبي ومش محتاج جهة أو مشروع</div></div>'
    +'<div class="field"><label>نوع الضريبة</label><select data-v="taxType">'
    +options([{id:'vat',name:'قيمة مضافة'},{id:'schedule',name:'ضريبة جدول'},{id:'withholding',name:'خصم أرباح تجارية وصناعية'},{id:'prepaid',name:'مخصومة مقدمًا / تحت حساب الضريبة'}],al.taxType||'vat')
    +'</select><div class="hint field-hint">لو طبيعة السطر سداد ضرائب</div></div>'
    +'<div class="field"><label>المبلغ (جنيه)</label>'
    +'<input data-v="amount" type="number" step="0.01" min="0" value="'+esc(al.amount)+'" placeholder="0"></div>'
    +'<button type="button" class="btn-remove" data-act="del-alloc" data-row="'+i+'" title="حذف السطر">✕</button></div>';
}
const PLACE_OPTIONS=[{id:'treasury',name:'خزينة'},{id:'bank',name:'بنك'},
  {id:'insta',name:'إنستا'},{id:'wallet',name:'محافظ'}];
function placeOfAccount(acc){
  if(typeof L().accountPlace==='function'){ try{ return L().accountPlace(acc); }catch(e){} }
  if(!acc) return 'treasury';
  if(acc.type==='bank'||acc.type==='check') return 'bank';
  if(acc.type==='wallet') return /insta|إنستا|انستا/i.test((acc.bankName||'')+' '+(acc.name||''))?'insta':'wallet';
  return 'treasury';
}
function methodsForPlaceUi(place){
  if(typeof L().methodsForPlace==='function'){ try{ return L().methodsForPlace(place); }catch(e){} }
  return place==='bank'?['تحويل بنكي','InstaPay','شيك']
    :place==='insta'?['InstaPay']
    :place==='wallet'?['فودافون كاش','أورانج كاش','اتصالات كاش','WE Pay']:['كاش'];
}
function accountsForPlaceUi(place,selectedId){
  if(typeof L().accountsForPlace==='function'){
    try{ return L().accountsForPlace(S,place,selectedId||''); }catch(e){}
  }
  return accounts().filter(a=>(a.active!==false||a.id===selectedId)
    &&(placeOfAccount(a)===place||a.id===selectedId));
}
function lineRow(l,i,isReceipt){
  const acc=accountById(l.accountId);
  const place=l.place||placeOfAccount(acc);
  const placeAccounts=accountsForPlaceUi(place,l.accountId);
  const accOpts=options(placeAccounts,l.accountId,
    a=>(place==='wallet'
      ? ((typeof L().accountVoucherLabel==='function'?L().accountVoucherLabel(a):'محافظ')
        +' ('+accountCurrencyLabel(a)+' — معاك فيه '+fmt(accountBalance(a.id))+')')
      : a.name+' ('+accountKindLabel(a)+' · '+accountCurrencyLabel(a)+')'),
    placeAccounts.length?'— اختار الحساب —':'— مفيش حساب هنا، ضيف واحد —');
  const methods=methodsForPlaceUi(place);
  const method=methods.includes(l.method)?l.method:methods[0];
  const foreign=acc&&!isEgpAcc(acc);
  return '<div class="dyn-row line" data-line-row="'+i+'">'
    +'<div class="field"><label>'+(isReceipt?'الفلوس دخلت فين؟':'الفلوس طلعت منين؟')+'</label>'
    +'<select data-v="place">'+options(PLACE_OPTIONS,place)+'</select></div>'
    +'<div class="field"><label>الحساب</label>'
    +'<select data-v="accountId">'+accOpts+'</select>'
    +'<button type="button" class="btn-quick" data-act="quick-account" data-row="'+i+'">+ '
    +(place==='bank'?'حساب بنك جديد':place==='wallet'?'حساب محافظ جديد':place==='insta'?'حساب InstaPay جديد':'خزينة جديدة')
    +'</button></div>'
    +'<div class="field"><label>طريقة الدفع</label><select data-v="method">'+options(methods,method)+'</select></div>'
    +'<div class="field"><label>المبلغ ('+esc(foreign?accountCurrencyLabel(acc):'جنيه')+')</label>'
    +'<input data-v="amount" type="number" step="0.01" min="0" value="'+esc(l.amount)+'" placeholder="0"></div>'
    +(foreign
      ? '<div class="field"><label>سعر التحويل</label>'
        +'<input data-v="fxRate" type="number" step="0.0001" min="0" value="'+esc(l.fxRate||'')+'" placeholder="مثال: 48.50">'
        +'<div class="hint field-hint">جنيه لكل '+esc(accountCurrencyLabel(acc))
        +(function(){
          const info=fxInfo(currencyCodeOf(acc));
          if(!info.rate) return ' — مفيش سعر معلن محفوظ، اكتب سعر السند بنفسك';
          return ' — السعر المعلن '+fmt(info.rate)
            +(info.updatedAt?' (اتحدّث '+fmtDate(info.updatedAt)+')':' (من غير تاريخ تحديث)')
            +(info.stale?' ⚠️ قديم، أكّد سعر السند قبل الحفظ':'')
            +'، وسعر السند ده هو اللي هيتسجل';
        })()
        +'</div></div>'
      : '<input data-v="fxRate" type="hidden" value="">')
    +'<div class="field"><label>مرجع (رقم شيك / تحويل)</label>'
    +'<input data-v="ref" type="text" value="'+esc(l.ref||'')+'"></div>'
    +'<button type="button" class="btn-remove" data-act="del-line" data-row="'+i+'" title="حذف السطر">✕</button></div>';
}
VIEWS.voucher=function(params){
  if(!VD||VD.kind!==(params.kind==='payment'?'payment':'receipt')||params.fresh){
    newVoucherDraft(params);
    delete params.fresh; // عشان أي render بعد كده ما يصفّرش المسودة والمبالغ المدخلة
  }
  const isReceipt=VD.kind==='receipt';
  params.title=(VD.editId?'تعديل سند '+(VD.voucherNo||'')+' — ':'')+(isReceipt?'استلمت فلوس':'دفعت فلوس');
  params.subtitle=isReceipt?'تسجيل قبض — الفلوس جت من مين ودخلت فين':'تسجيل صرف — الفلوس راحت لمين وطلعت منين';
  if(!accounts().length)
    return '<div class="card">'+emptyState('لازم تضيف خزينة أو حساب بنك الأول عشان تسجّل فلوس')
      +'<div class="center"><button class="btn" data-act="nav" data-view="accounts">'+icon('plus')+' إضافة خزينة / بنك</button></div></div>';
  return '<form id="voucher-form" class="card">'
    +(VD.editId?'<h2>✏️ تعديل سند '+esc(VD.voucherNo||'')+'</h2>'
      +'<p class="muted">عدّل اللي غلط واحفظ — كل الأرصدة وكشوف الحساب هتتحدث من نفس السند.</p>':'')
    +(settings().closedThrough
      ? '<div class="alert amber">'+icon('lock')+'<span>الفترة لحد <b>'
        +fmtDateShort(settings().closedThrough)
        +'</b> مقفلة محاسبيًا — السندات بتاريخ جواها مش هتتسجل. سجّل بتاريخ بعدها، أو المحاسب يفتح الفترة من وضع المحاسب.</span></div>'
      : '')
    +'<div class="form-grid">'
    +field('التاريخ','<input name="date" type="date" value="'+esc(VD.date)+'" required>')
    +field('المسؤول عن '+(isReceipt?'الاستلام':'الصرف'),inp('responsible',VD.responsible,'text','placeholder="اسم اللي استلم / صرف"'))
    +field('البند العام',sel('category',options(isReceipt?REC_CATEGORIES:payCategories(),VD.category)))
    +field('البيان / ملحوظات',inp('description',VD.description,'text','placeholder="مثال: مستخلص رقم 3 عن أعمال الخرسانة"'))
    +'</div>'
    +'<h3 style="margin-top:26px">'+(isReceipt?'💰 الفلوس جت من مين؟':'🧾 الفلوس راحت لمين؟')+'</h3>'
    +'<p class="muted small">لازم تختار <b>الجهة والمشروع</b> في كل سطر، والسند مش هيتحفظ من غيرهم عشان الفلوس ما تضيعش. تقدر تقسّم السند على أكتر من جهة وأكتر من مشروع — دوس «إضافة سطر». ولو اخترت مستخلص / فاتورة في السطر، المبلغ هيتخصم من متبقيه لوحده. الدفعة تحت الحساب من غير مستخلص هتتخصم لوحدها من أول مستخلص/فاتورة لنفس الجهة والمشروع، أما الإيجار والمرتب والشاي والقهوة فاختار «مصروف مباشر خلص» عشان ما يفضلش رصيد وهمي على الجهة</p>'
    +'<div id="alloc-rows">'+VD.allocations.map((al,i)=>allocRow(al,i,isReceipt)).join('')+'</div>'
    +'<button type="button" class="btn-add-row" data-act="add-alloc">+ إضافة جهة / مشروع تاني</button>'
    +'<h3 style="margin-top:28px">'+(isReceipt?'🏦 الفلوس دخلت فين؟':'🏦 الفلوس طلعت منين؟')+'</h3>'
    +'<p class="muted small voucher-sync-note">'
    +(VD.paymentManual
      ? 'إنت بتظبط طريقة الدفع يدويًا دلوقتي، فمبلغ الجهة مش هيتنسخ لوحده. لو عايز ترجع للنسخ التلقائي دوس الزر اللي تحت الإجماليات.'
      : 'اكتب مبلغ الجهة فوق وهيتنسخ لوحده هنا في طريقة الدفع الأولى. لو عدّلت مبلغ طريقة الدفع بنفسك أو قسّمتها، النسخ التلقائي هيقف عشان ما يبوّظش تقسيمك.')
    +'</p>'
    +'<div id="line-rows">'+VD.lines.map((l,i)=>lineRow(l,i,isReceipt)).join('')+'</div>'
    +'<button type="button" class="btn-add-row" data-act="add-line">+ تقسيم الدفع على طريقة تانية</button>'
    +'<div id="voucher-totals"></div>'
    +'<div class="field" style="margin-top:16px"><label>مرفق للسند (صورة إيصال / PDF — اختياري)</label>'
    +'<input type="file" id="voucher-attachment" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf">'
    +'<div class="hint">'+esc(attachmentLimitText())+'</div></div>'
    +'<div class="actions"><button class="btn big-btn '+(isReceipt?'':'red')+'" type="submit">'
    +icon(isReceipt?'down':'up')+' '+(VD.editId?'حفظ التعديل':isReceipt?'حفظ — استلمت الفلوس':'حفظ — دفعت الفلوس')+'</button>'
    +(VD.editId?'<button class="btn gray" type="button" data-act="cancel-voucher-edit">إلغاء التعديل والرجوع</button>':'')
    +'</div>'
    +'</form>';
};
function syncVoucherDraft(){
  const f=$('#voucher-form'); if(!f||!VD) return;
  const fd=new FormData(f);
  VD.date=fd.get('date')||todayISO();
  VD.responsible=fd.get('responsible').toString();
  VD.category=fd.get('category');
  VD.description=fd.get('description').toString();
  VD.allocations=$$('[data-alloc-row]').map(row=>({
    showAllProjects:row.getAttribute('data-show-all-projects')==='1',
    showAllParties:row.getAttribute('data-show-all-parties')==='1',
    partyId:$('[data-v="partyId"]',row).value,
    projectId:$('[data-v="projectId"]',row).value,
    billingId:(($('[data-v="billingId"]',row)||{}).value||''),
    category:$('[data-v="category"]',row).value,
    nature:(($('[data-v="nature"]',row)||{}).value||'account'),taxType:(($('[data-v="taxType"]',row)||{}).value||''),
    boqItemId:(($('[data-v="boqItemId"]',row)||{}).value||''),
    amount:$('[data-v="amount"]',row).value }));
  VD.lines=$$('[data-line-row]').map(row=>({
    place:(($('[data-v="place"]',row)||{}).value||''),
    accountId:$('[data-v="accountId"]',row).value,
    method:$('[data-v="method"]',row).value,
    amount:$('[data-v="amount"]',row).value,
    fxRate:($('[data-v="fxRate"]',row)||{}).value||'',
    ref:$('[data-v="ref"]',row).value }));
}
function lineEgpUi(l){
  const acc=accountById(l.accountId);
  if(!acc||isEgpAcc(acc)) return num(l.amount);
  return num(l.amount)*num(l.fxRate);
}
function voucherTotals(){
  const a=VD.allocations.reduce((s,x)=>s+num(x.amount),0);
  const l=VD.lines.reduce((s,x)=>s+lineEgpUi(x),0);
  return {alloc:a,lines:l,diff:a-l};
}
function copyAllocTotalToFirstPayment(){
  if(!VD||VD.paymentManual||VD.lines.length!==1) return false;
  const total=VD.allocations.reduce((sum,x)=>sum+num(x.amount),0);
  const line=VD.lines[0], acc=accountById(line.accountId);
  if(acc&&!isEgpAcc(acc)){
    if(!(num(line.fxRate)>0)) return false;
    line.amount=total>0?Number((total/num(line.fxRate)).toFixed(2)):'';
  }else line.amount=total>0?total:'';
  const input=$('[data-line-row="0"] [data-v="amount"]');
  if(input) input.value=line.amount;
  return true;
}
function paintVoucherTotals(){
  const box=$('#voucher-totals'); if(!box||!VD) return;
  const t=voucherTotals();
  const zero=t.alloc<0.005&&t.lines<0.005;
  const ok=Math.abs(t.diff)<0.005&&t.alloc>0;
  box.innerHTML='<div class="totals-bar'+(ok?' good':zero?' neutral':' bad')+'">'
    +'<span>إجمالي الجهات: <span class="num">'+fmt(t.alloc)+'</span> جنيه</span>'
    +'<span>إجمالي طرق الدفع: <span class="num">'+fmt(t.lines)+'</span> جنيه</span>'
    +(zero?'<span>اكتب مبلغ الجهة وهيتنسخ لطريقة الدفع تلقائيًا</span>'
      :ok?'<span class="in">✓ الطرفين قد بعض</span>'
      :'<span>الفرق: <span class="num">'+fmt(Math.abs(t.diff))+'</span> جنيه — لازم الطرفين يبقوا قد بعض</span>'
        +'<button type="button" class="btn white small-btn" data-act="balance-voucher">خليهم قد بعض</button>')
    +(VD.paymentManual&&VD.lines.length===1
      ?'<button type="button" class="btn white small-btn" data-act="resume-voucher-sync">رجّع النسخ التلقائي من مبلغ الجهة</button>'
      :'')
    +'</div>'
    +(VD.lines||[]).filter(l=>{
        const a=accountById(l.accountId);
        return a&&!isEgpAcc(a)&&num(l.amount)>0;
      }).map(l=>{
        const a=accountById(l.accountId);
        return '<div class="hint">سطر '+esc(accountName(l.accountId))+': '
          +dualMoneyHtml(l.amount,a,l.fxRate)+'</div>';
      }).join('');
}
AFTER.voucher=function(){
  const f=$('#voucher-form'); if(!f) return;
  paintVoucherTotals();
  f.addEventListener('input',e=>{
    const target=e.target;
    const dv=target&&target.getAttribute?target.getAttribute('data-v'):'';
    const inLine=!!(target&&target.closest&&target.closest('[data-line-row]'));
    const inAlloc=!!(target&&target.closest&&target.closest('[data-alloc-row]'));
    syncVoucherDraft();
    if(inLine&&dv==='amount') VD.paymentManual=true;
    else if(inAlloc&&dv==='amount') copyAllocTotalToFirstPayment();
    paintVoucherTotals();
  });
  f.addEventListener('change',e=>{
    const row=e.target&&e.target.closest?e.target.closest('[data-alloc-row]'):null;
    if(row&&e.target.getAttribute&&['partyId','projectId'].includes(e.target.getAttribute('data-v')))
      refreshAllocRow(row);
    if(row&&e.target.getAttribute&&['category','billingId','nature'].includes(e.target.getAttribute('data-v'))){
      const natureSel=$('[data-v="nature"]',row);
      const catSel=$('[data-v="category"]',row);
      const billSel=$('[data-v="billingId"]',row);
      const boqSel=$('[data-v="boqItemId"]',row);
      if(natureSel&&e.target.getAttribute('data-v')!=='nature')
        natureSel.value=allocationNatureUi(VD.kind,
          {category:catSel?catSel.value:'',billingId:billSel?billSel.value:''});
      if(boqSel){
        const direct=!billSel||!billSel.value;
        const nature=natureSel?natureSel.value:'account';
        boqSel.disabled=!(direct&&nature==='direct');
        if(boqSel.disabled) boqSel.value='';
      }
    }
    syncVoucherDraft(); paintVoucherTotals();
    const dv=e.target.getAttribute&&e.target.getAttribute('data-v');
    if(dv==='place'){
      const lineRowEl=e.target.closest?e.target.closest('[data-line-row]'):null;
      const idx=lineRowEl?num(lineRowEl.getAttribute('data-line-row')):-1;
      const line=VD.lines[idx];
      if(line){
        const accs=accountsForPlaceUi(line.place,'');
        if(!accs.some(a=>a.id===line.accountId))
          line.accountId=accs.length?accs[0].id:'';
        const ms=methodsForPlaceUi(line.place);
        if(!ms.includes(line.method)) line.method=ms[0];
      }
      render();
    }
    else if(dv==='accountId'){
      const lineRowEl=e.target.closest?e.target.closest('[data-line-row]'):null;
      const idx=lineRowEl?num(lineRowEl.getAttribute('data-line-row')):-1;
      const line=VD.lines[idx];
      if(line){
        line.place=placeOfAccount(accountById(line.accountId));
        const ms=methodsForPlaceUi(line.place);
        if(!ms.includes(line.method)) line.method=ms[0];
      }
      render();
    }
  });
  f.addEventListener('submit',async e=>{
    e.preventDefault(); syncVoucherDraft();
    const isReceipt=VD.kind==='receipt';
    const t=voucherTotals();
    if(!VD.date) return fieldError(f,'[name="date"]','حقل «التاريخ» مطلوب — اختار تاريخ السند');
    if(t.alloc<=0) return fieldError(f,'[data-alloc-row="0"] [data-v="amount"]',
      'حقل «المبلغ» عند الجهة مطلوب — اكتبه وهيتنسخ لطريقة الدفع تلقائيًا');
    const allocs=VD.allocations.filter(a=>num(a.amount)>0);
    /* v22/v26: منع الحفظ من غير جهة ومشروع مع تمييز الحقل نفسه */
    if(!VD.sourceRef){
      for(const a of allocs){
        const rowIdx=VD.allocations.indexOf(a);
        const linked=a.billingId?billings().find(b=>b.id===a.billingId):null;
        const goodsReceipt=!!(linked&&linked.source==='goods_receipt');
        if(a.nature==='tax') continue;
        if(!a.partyId) return fieldError(f,'[data-alloc-row="'+rowIdx+'"] [data-v="partyId"]',
          'حقل «'+(isReceipt?'استلمت من مين؟':'دفعت لمين؟')+'» في السطر '+(rowIdx+1)+' مطلوب — اختار الجهة');
        if(!a.projectId&&!goodsReceipt) return fieldError(f,'[data-alloc-row="'+rowIdx+'"] [data-v="projectId"]',
          'حقل «على مشروع إيه؟» في السطر '+(rowIdx+1)+' مطلوب — اختار المشروع');
      }
    }
    const badLineIdx=VD.lines.findIndex(l=>num(l.amount)>0&&!l.accountId);
    if(badLineIdx>=0) return fieldError(f,'[data-line-row="'+badLineIdx+'"] [data-v="accountId"]',
      'حقل «الحساب» في طريقة الدفع '+(badLineIdx+1)+' مطلوب — اختار الحساب اللي '
      +(isReceipt?'دخلت فيه':'طلعت منه')+' الفلوس');
    if(Math.abs(t.diff)>=0.005) return fieldError(f,'[data-line-row="0"] [data-v="amount"]',
      'حقل «المبلغ» في طريقة الدفع محتاج يتظبط — إجمالي الجهات '+moneyPlain(t.alloc)
      +' وإجمالي طرق الدفع '+moneyPlain(t.lines)+'، والفرق '+moneyPlain(Math.abs(t.diff)));
    const lines=VD.lines.filter(l=>num(l.amount)>0);
    const who=allocs.map(a=>(a.partyId?partyName(a.partyId):'جهة مش محددة')
      +(a.projectId?' (مشروع '+projectName(a.projectId)+')':'')+' — '+moneyPlain(a.amount)).join('، ');
    const where=lines.map(l=>accountName(l.accountId)+' '+l.method+' — '+moneyPlain(l.amount)).join('، ');
    const sentenceHtml=isReceipt
      ? 'هتستلم <b>'+money(t.alloc)+'</b> من '+esc(who)+'<br>والفلوس هتدخل: '+esc(where)+'<br>بتاريخ '+fmtDate(VD.date)
      : 'هتدفع <b>'+money(t.alloc)+'</b> لـ '+esc(who)+'<br>والفلوس هتطلع من: '+esc(where)+'<br>بتاريخ '+fmtDate(VD.date);
    const ok=CLOSE_SAVE_ACTIVE||await confirmBox('راجع قبل الحفظ',
      '<div class="confirm-sentence">'+sentenceHtml+'</div>',
      isReceipt?'أيوه، احفظ القبض':'أيوه، احفظ الصرف',isReceipt?'':'red');
    if(!ok) return;
    const tx={ id:VD.editId||uid('tx'), voucherNo:VD.voucherNo||undefined,
      sourceRef:VD.sourceRef||undefined,
      requirePartyProject:!VD.sourceRef,
      date:VD.date, kind:VD.kind,
      description:VD.description.trim(), responsible:VD.responsible.trim(),
      category:VD.category,
      lines:lines.map(l=>({accountId:l.accountId,method:l.method,amount:num(l.amount),
        fxRate:num(l.fxRate)>0?num(l.fxRate):undefined,ref:l.ref.trim()})),
      allocations:allocs.map(a=>({partyId:a.nature==='tax'?null:(a.partyId||null),
        projectId:a.nature==='tax'?(a.projectId||null):(a.projectId||null),
        billingId:a.nature==='tax'?null:(a.billingId||null),
        category:a.nature==='tax'?'سداد ضرائب مستحقة':(a.category||VD.category),
        nature:a.billingId&&a.nature!=='tax'?'account':(a.nature==='direct'||a.nature==='tax'?a.nature:'account'),
        taxType:a.nature==='tax'?(a.taxType||'vat'):undefined,
        taxSettlement:a.nature==='tax'?true:undefined,
        boqItemId:VD.kind==='payment'&&a.nature==='direct'&&!a.billingId?(a.boqItemId||null):null,
        amount:num(a.amount)})),
      cancelled:false };
    const attInput=$('#voucher-attachment');
    const attFile=attInput&&attInput.files&&attInput.files[0];
    const wasEdit=!!VD.editId;
    if(await save('saveVoucher',{tx:tx},wasEdit?'اتحفظ تعديل السند واتحدثت كل الأرقام ✓':isReceipt?'اتسجّل القبض ✓':'اتسجّل الصرف ✓')){
      if(attFile) await uploadAttachmentFile(attFile,'transaction',tx.id);
      VD=null;
      if(wasEdit&&navStack.length) goBack();
      else { navStack=[]; replaceView('home',{}); }
    }
  });
};


/* ---------- v22: واجهة كل السدادات ----------
 * كل سندات القبض والصرف المدخلة في مكان واحد: شوف، عدّل من
 * شاشة إدخالها، واحذف الغلط (إلغاء بقيد عكسي عشان الأرقام
 * تفضل مترابطة). السندات القديمة الناقصة جهة أو مشروع باينة
 * بعلامة «غير مصنف» عشان تتصلّح بالتعديل. */
VIEWS.vouchers=function(params){
  params=params||{};
  const kind=params.kind||'';
  const q=(params.q||'').trim();
  const uncl=!!params.unclassified;
  const data=(typeof L().voucherList==='function')
    ? L().voucherList(S,{kind:kind,projectId:params.fProject||'',
        partyId:params.fParty||'',unclassifiedOnly:uncl})
    : {rows:[],totalIn:0,totalOut:0,unclassifiedCount:0};
  const rows=q?data.rows.filter(r=>normAr(
      [r.voucherNo,r.description,r.responsible,(r.partyNames||[]).join(' '),
       (r.projectNames||[]).join(' '),(r.accountNames||[]).join(' ')].join(' '))
      .includes(normAr(q))||String(r.amount).includes(q)):data.rows;
  /* الإجماليات على كل نتائج الفلاتر والبحث، لا على الصفحة */
  const activeRows=rows.filter(r=>!r.cancelled);
  const totalIn=activeRows.filter(r=>r.kind==='receipt')
    .reduce((sum,r)=>sum+num(r.amount),0);
  const totalOut=activeRows.filter(r=>r.kind==='payment')
    .reduce((sum,r)=>sum+num(r.amount),0);
  const pg=pageOf(rows,params,'vouchersPage');
  let h='<div class="grid grid-3">'
    +'<div class="stat-mini green"><div class="label">إجمالي القبض المعروض</div><div class="value">'+money(totalIn)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">إجمالي الصرف المعروض</div><div class="value">'+money(totalOut)+'</div></div>'
    +'<div class="stat-mini '+(data.unclassifiedCount?'amber':'blue')+'"><div class="label">سندات غير مصنفة</div><div class="value">'+fmtCount(data.unclassifiedCount)+'</div>'
    +'<div class="hint">ناقصها جهة أو مشروع — عدّلها عشان تعرف فلوسها راحت فين</div></div></div>'
    +'<div class="actions" style="margin-top:18px">'
    +'<button class="btn" data-act="nav" data-view="voucher" data-kind="receipt">'+icon('down')+' استلمت فلوس</button>'
    +'<button class="btn red" data-act="nav" data-view="voucher" data-kind="payment">'+icon('up')+' دفعت فلوس</button></div>'
    +'<div class="tabs no-print" style="margin-top:18px">'
    +[['','الكل'],['receipt','قبض — استلمت'],['payment','صرف — دفعت']].map(t=>
      '<button class="tab'+(kind===t[0]?' active':'')+'" data-act="vouchers-kind" data-kind="'+esc(t[0])+'">'+esc(t[1])+'</button>').join('')
    +'<button class="tab'+(uncl?' active':'')+'" data-act="vouchers-unclassified">غير المصنفة بس</button></div>'
    +scopeFilterHtml(params)
    +'<div class="filter-bar no-print"><div class="search-box">'
    +'<input id="vouchers-search" type="text" placeholder="دوّر برقم الإذن أو الجهة أو المشروع أو المبلغ..." value="'+esc(q)+'"></div></div>'
    +'<div class="card"><h2>كل السدادات ('+fmtCount(rows.length)+')</h2>'
    +'<p class="muted">دوس «فتح وتعديل» عشان تدخل شاشة إدخال السند وتعدّل عليه، و«حذف» بيلغي السند الغلط ويشيله من كل الأرصدة (بيفضل باين ملغي للمراجعة).</p>';
  if(!rows.length) h+=emptyState(uncl?'مفيش سندات غير مصنفة — كل سنداتك بجهة ومشروع ✓':'لسه مفيش سندات قبض أو صرف بالفلتر ده');
  else h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>النوع</th>'
    +'<th>الجهة</th><th>المشروع</th><th>الحساب / طريقة الدفع</th><th>البيان</th>'
    +'<th class="amt">المبلغ</th><th class="no-print"></th></tr></thead><tbody>'
    +pg.rows.map(r=>'<tr'+(r.cancelled?' class="cancelled"':'')+'><td>'+fmtDateShort(r.date)+'</td>'
      +'<td><b>'+esc(r.voucherNo||'—')+'</b>'+(r.unclassified?' '+statusBadge('غير مصنف','amber'):'')
      +(r.cancelled?' '+statusBadge('ملغي','gray'):'')+'</td>'
      +'<td>'+statusBadge(r.kind==='receipt'?'قبض':'صرف',r.kind==='receipt'?'green':'red')+'</td>'
      +'<td>'+esc((r.partyNames||[]).join('، ')||'— من غير جهة —')+'</td>'
      +'<td>'+esc((r.projectNames||[]).join('، ')||'— من غير مشروع —')+'</td>'
      +'<td>'+esc((r.accountNames||[]).join('، ')||'—')
      +((r.methods||[]).length?' · '+esc(r.methods.join('، ')):'')+'</td>'
      +'<td>'+esc(r.description||'—')+(r.responsible?' — '+esc(r.responsible):'')+'</td>'
      +'<td class="amt '+(r.kind==='receipt'?'in':'out')+'"><b>'+fmt(r.amount)+'</b></td>'
      +'<td class="no-print" style="white-space:nowrap">'
      +(r.cancelled
        ? '<button class="btn white small-btn" data-act="open-movement" data-id="'+esc(r.id)+'">فتح</button>'
        : '<button class="btn blue small-btn" data-act="edit-movement" data-id="'+esc(r.id)+'">✏️ فتح وتعديل</button> '
          +'<button class="btn white small-btn" style="color:var(--red-dark)" data-act="cancel-tx" data-id="'+esc(r.id)+'">حذف</button>')
      +' '+printVoucherButtonHtml(allTxs().find(x=>x.id===r.id)||{id:r.id,kind:r.kind})
      +'</td></tr>').join('')
    +'</tbody></table></div>'+pagerHtml('vouchersPage',pg);
  return h+'</div>';
};
AFTER.vouchers=function(){
  bindScopeFilter();
  const sEl=$('#vouchers-search');
  if(sEl) sEl.addEventListener('input',()=>{
    const val=sEl.value, pos=sEl.selectionStart;
    view.params.q=val; view.params.vouchersPage=1; render();
    const s2=$('#vouchers-search'); if(s2){ s2.focus(); s2.setSelectionRange(pos,pos); }
  });
};


/* ---------- v24: كل الحركات في مكان واحد ----------
 * كل حركة مالية في البرنامج: سندات ومصروفات وفلوس صاحب الشركة
 * ويومية وضمانات واحتجاز وسلف وتسويات ومتكررة وشيكات ومستخلصات
 * ومخزن ومشتريات وخطة ومقايسة وعدّ خزينة وقيود المحاسب.
 * «فتح وتعديل» يودي لشاشة إدخال الحركة نفسها ويحفظ نفس السجل،
 * و«حذف / إلغاء» آمن: السند بقيد عكسي وغير المرحّل بحذف محروس. */
function movementRowVisible(r){
  return can('movements','view')&&can(r.section,'view');
}
function openMovementRecord(type,id){
  const findIn=list=>(list||[]).find(x=>x.id===id);
  const setEdit=(what,item)=>{ editItem={}; editItem[what]=JSON.parse(JSON.stringify(item)); };
  if(type==='transaction'){ editMovement(id); return; }
  if(type==='advance'||type==='advanceSettlement'){
    const item=findIn(advances()); if(!item) return toast('السلفة مش موجودة','error');
    setEdit('advance',item); go('advances',{}); return;
  }
  if(type==='labor'){
    const item=findIn(laborRows()); if(!item) return toast('اليومية مش موجودة','error');
    setEdit('labor',item); go('labor',{}); return;
  }
  if(type==='guarantee'){
    const item=findIn(guarantees()); if(!item) return toast('خطاب الضمان مش موجود','error');
    setEdit('guarantee',item); go('guarantees',{}); return;
  }
  if(type==='retentionHeld'){
    const item=findIn(billings()); if(!item) return toast('المستخلص مش موجود','error');
    if(item.source==='goods_receipt') return toast('احتجاز الاستلام بيتعدل من إذن الاستلام نفسه','error');
    setEdit('billing',item); go('billings',{}); return;
  }
  if(type==='retentionRelease'){
    const item=findIn(retentionReleases());
    if(!item) return toast('استرداد الاحتجاز مش موجود','error');
    setEdit('retentionRelease',item);
    if(item.projectId) go('project',{id:item.projectId,tab:'retention'});
    else go('guarantees',{});
    return;
  }
  if(type==='recurring'){
    const item=findIn(recurring()); if(!item) return toast('المصروف المتكرر مش موجود','error');
    setEdit('recurring',item); go('recurring',{}); return;
  }
  if(type==='check'){
    const item=findIn(checks()); if(!item) return toast('الشيك مش موجود','error');
    setEdit('check',item); go('checks',{}); return;
  }
  if(type==='billing'){
    const item=findIn(billings()); if(!item) return toast('المستخلص مش موجود','error');
    if(item.source==='goods_receipt'&&item.receiptId){
      const g=findIn((S&&S.goodsReceipts)||[])||goodsReceipts().find(x=>x.id===item.receiptId);
      if(g){ setEdit('goodsReceipt',g); go('purchasing',{receiptId:g.id}); return; }
    }
    if(item.source==='stock_in'&&item.stockMoveId){
      const mv=stockMoves().find(x=>x.id===item.stockMoveId);
      if(mv){ setEdit('stockMove',mv); go('warehouse',{moveKind:mv.kind}); return; }
    }
    setEdit('billing',item); go('billings',{}); return;
  }
  if(type==='stockMove'){
    const item=findIn(stockMoves()); if(!item) return toast('حركة المخزن مش موجودة','error');
    if(item.receiptId){
      const g=goodsReceipts().find(x=>x.id===item.receiptId);
      if(g){ setEdit('goodsReceipt',g); go('purchasing',{receiptId:g.id}); return; }
    }
    setEdit('stockMove',item); go('warehouse',{moveKind:item.kind}); return;
  }
  if(type==='purchaseRequest'){
    const item=findIn(purchaseRequests()); if(!item) return toast('طلب الشراء مش موجود','error');
    setEdit('purchaseRequest',item);
    PR_LINES=JSON.parse(JSON.stringify(item.lines||[]));
    go('purchasing',{prId:item.id}); return;
  }
  if(type==='quotation'){
    const item=findIn(quotations()); if(!item) return toast('عرض السعر مش موجود','error');
    setEdit('quotation',item); go('purchasing',{prId:item.requestId}); return;
  }
  if(type==='purchaseOrder'){
    const item=findIn(purchaseOrders()); if(!item) return toast('أمر التوريد مش موجود','error');
    setEdit('purchaseOrder',item); go('purchasing',{orderId:item.id}); return;
  }
  if(type==='goodsReceipt'){
    const item=findIn(goodsReceipts()); if(!item) return toast('إذن الاستلام مش موجود','error');
    setEdit('goodsReceipt',item); go('purchasing',{receiptId:item.id}); return;
  }
  if(type==='budget'||type==='boqItem'||type==='changeOrder'){
    const item=type==='budget'?findIn(budgets())
      :type==='boqItem'?findIn(boqItems()):findIn(changeOrders());
    if(!item) return toast('البند مش موجود','error');
    setEdit(type==='budget'?'budget':type==='boqItem'?'boq':'changeOrder',item);
    CO_DRAFT=null;
    go('project',{id:item.projectId,
      tab:type==='budget'?'budget':type==='boqItem'?'boq':'changes'});
    return;
  }
  if(type==='cashCount'){
    const item=findIn(cashCounts()); if(!item) return toast('عدّ الخزينة مش موجود','error');
    setEdit('cashCount',item); go('treasury',{tab:'count',accountId:item.accountId}); return;
  }
  if(type==='openingEntry'||type==='manualEntry'){
    const item=type==='openingEntry'?findIn(openingEntries()):findIn(manualEntries());
    if(!item) return toast('القيد مش موجود','error');
    setEdit(type==='openingEntry'?'opening':'manual',item);
    OPEN_LINES=null; MAN_LINES=null;
    go('accountant',{tab:type==='openingEntry'?'opening':'manual'}); return;
  }
  toast('نوع الحركة ده مش معروف','error');
}
async function deleteMovementRecord(type,id,label,amount){
  const guard=(typeof L().movementDeleteError==='function')
    ?L().movementDeleteError(S,type,id):null;
  if(guard){ await confirmBox('ما ينفعش يتحذف دلوقتي',
    '<div class="confirm-sentence">'+esc(guard)+'</div>','فهمت','amber'); return; }
  const isTx=type==='transaction'||type==='retentionRelease';
  const ok=await confirmBox(isTx?'إلغاء حركة':'حذف حركة',
    '<div class="confirm-sentence">ه'+(isTx?'تلغي':'تحذف')+' <b>'+esc(label||'الحركة دي')+'</b>'
    +(amount?' بمبلغ <b>'+money(amount)+'</b>':'')+'؟<br>'
    +(type==='transaction'
      ?'السند هيتلغي بقيد عكسي ويتشال من كل الأرصدة، ويفضل باين ملغي للمراجعة.'
      :type==='retentionRelease'
      ?'سند الاسترداد هيتلغي بقيد عكسي والاحتجاز الباقي هيرجع زي ما كان.'
      :type==='advanceSettlement'
      ?'التسوية بس هتتشال والسلفة هترجع مفتوحة بمبلغها.'
      :type==='purchaseOrder'
      ?'أمر التوريد هيتلغي ويفضل باين في السجل.'
      :'السجل هيتحذف وأثره هيتشال من كل الأرقام المرتبطة بيه.')
    +'</div>','أيوه، '+(isTx?'إلغيها':'احذفها'),'red');
  if(!ok) return;
  const reason=await promptBox('سبب الحذف / الإلغاء','ليه بتحذف أو بتلغي الحركة دي؟ (اختياري)',
    'مثال: اتسجلت بالغلط / مبلغ غلط');
  if(await save('deleteMovement',{type:type,id:id,reason:reason||''},
      isTx?'اتلغت الحركة واتشالت من الأرصدة':'اتحذفت الحركة')){
    editItem={}; render();
  }
}
VIEWS.movements=function(params){
  params=params||{};
  const data=(typeof L().movementList==='function')
    ?L().movementList(S,{group:params.group||'',projectId:params.fProject||'',
        partyId:params.fParty||'',from:params.from||'',to:params.to||'',
        q:params.q||''})
    :{rows:[],totalCount:0,byGroup:{},cashIn:0,cashOut:0,cashNet:0};
  const rows=data.rows.filter(movementRowVisible);
  const pg=pageOf(rows,params,'movementsPage');
  const groups=(L().MOVEMENT_GROUPS||[]).filter(g=>can(
    ({receipt:'vouchers',payment:'vouchers',transfer:'vouchers',owner:'owner',
      advance:'advances',labor:'labor',guarantee:'guarantees',retention:'guarantees',
      recurring:'recurring',check:'checks',billing:'billings',stock:'warehouse',
      purchasing:'purchasing',plan:'projects',cashCount:'treasury',
      accountant:'accountant'}[g.id]||'home'),'view'));
  const groupLabel=id=>((L().MOVEMENT_GROUPS||[]).find(g=>g.id===id)||{}).label||id;
  let h='<div class="grid grid-4">'
    +'<div class="stat-mini blue"><div class="label">حركات معروضة</div><div class="value"><span class="num">'
    +fmtCount(rows.length)+'</span></div><div class="hint">من أصل '+fmtCount(data.totalCount)+' حركة وسجل في البرنامج</div></div>'
    +'<div class="stat-mini green"><div class="label">فلوس دخلت فعلًا (سندات سارية)</div><div class="value">'+money(data.cashIn)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">فلوس طلعت فعلًا (سندات سارية)</div><div class="value">'+money(data.cashOut)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">الصافي النقدي للمعروض</div><div class="value">'+money(data.cashNet)+'</div></div></div>'
    +'<div class="alert blue" style="margin-top:18px">'+icon('doc')
    +'<span>دي كل الحركات في مكان واحد. السجلات المصدر (زي يومية العمال أو المصروف المتكرر) باينة جنب سندات ترحيلها عشان تديرها، بس <b>الإجمالي النقدي بيتحسب من السندات الفعلية بس</b> عشان الحركة ما تتحسبش مرتين.</span></div>'
    +'<div class="tabs no-print" style="margin-top:18px">'
    +'<button class="tab'+(!params.group?' active':'')+'" data-act="movements-group" data-group="">الكل</button>'
    +groups.map(g=>'<button class="tab'+(params.group===g.id?' active':'')
      +'" data-act="movements-group" data-group="'+esc(g.id)+'">'+esc(g.label)
      +(data.byGroup[g.id]?' ('+fmtCount(data.byGroup[g.id])+')':'')+'</button>').join('')
    +'</div>'
    +scopeFilterHtml(params)
    +'<div class="filter-bar no-print">'
    +'<div class="field"><label>من تاريخ</label><input type="date" id="movements-from" value="'+esc(params.from||'')+'"></div>'
    +'<div class="field"><label>لحد تاريخ</label><input type="date" id="movements-to" value="'+esc(params.to||'')+'"></div>'
    +'<button type="button" class="btn" data-act="movements-period">اعرض الفترة</button>'
    +((params.from||params.to)?'<button type="button" class="btn gray" data-act="movements-period-clear">كل الفترات</button>':'')
    +'<div class="search-box" style="flex:1;min-width:240px"><input id="movements-search" type="text" placeholder="دوّر برقم أو جهة أو مشروع أو بيان أو مبلغ..." value="'+esc(params.q||'')+'"></div></div>'
    +'<div class="card"><h2>كل الحركات ('+fmtCount(rows.length)+')</h2>'
    +'<p class="muted">دوس «فتح وتعديل» عشان تدخل شاشة إدخال الحركة نفسها وتعدّلها وتحفظ نفس السجل. «حذف / إلغاء» آمن: السندات بتتلغي بقيد عكسي، والسجل المرتبط بحركة تانية البرنامج هيرفض حذفه ويشرح السبب.</p>';
  if(!rows.length) h+=emptyState('لسه مفيش حركات بالفلتر ده');
  else h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>النوع</th><th>الرقم</th>'
    +'<th>الجهة</th><th>المشروع</th><th>الحساب</th><th>البيان والحالة</th>'
    +'<th>آخر تعديل</th><th class="amt">المبلغ</th><th class="no-print"></th></tr></thead><tbody>'
    +pg.rows.map(r=>{
      const canEdit=can('movements','edit')&&can(r.section,'edit')&&!r.cancelled;
      const canDelete=can('movements','delete')&&can(r.section,'delete')&&!r.cancelled;
      const dirCls=r.direction==='in'?'in':r.direction==='out'?'out':'';
      const dirWord=r.direction==='in'?'داخل':r.direction==='out'?'خارج'
        :r.direction==='transfer'?'تحويل':'';
      return '<tr'+(r.cancelled?' class="cancelled"':'')+'><td>'+fmtDateShort(r.date)+'</td>'
        +'<td>'+statusBadge(r.typeLabel,r.group==='receipt'||r.group==='owner'?'green'
          :r.group==='payment'?'red':r.group==='accountant'?'amber':'blue')
          +'<br><span class="muted">'+esc(groupLabel(r.group))+'</span></td>'
        +'<td><b>'+esc(r.number||'—')+'</b></td>'
        +'<td>'+esc((r.partyNames||[]).join('، ')||'—')+'</td>'
        +'<td>'+esc((r.projectNames||[]).join('، ')||'—')+'</td>'
        +'<td>'+esc((r.accountNames||[]).join('، ')||'—')+'</td>'
        +'<td>'+esc(r.description||'—')
          +(r.responsible?'<br><span class="muted">المسؤول: '+esc(r.responsible)+'</span>':'')
          +(r.statusLabel?'<br>'+statusBadge(r.statusLabel,r.cancelled?'gray':'blue'):'')+'</td>'
        +'<td>'+esc(lastAuditText(r.type,r.id))+'</td>'
        +'<td class="amt '+safeClassToken(dirCls)+'"><b>'+fmt(r.amount)+'</b>'
          +(dirWord?'<br><span class="muted">'+esc(dirWord)+'</span>':'')+'</td>'
        +'<td class="no-print" style="white-space:nowrap">'
          +(canEdit?'<button class="btn blue small-btn" data-act="movement-open" data-type="'+esc(r.type)
            +'" data-id="'+esc(r.id)+'">✏️ فتح وتعديل</button> ':'')
          +(canDelete?'<button class="btn white small-btn" style="color:var(--red-dark)" data-act="movement-delete" data-type="'
            +esc(r.type)+'" data-id="'+esc(r.id)+'" data-label="'+esc(r.typeLabel+' '+(r.number||''))
            +'" data-amount="'+esc(r.amount)+'">حذف / إلغاء</button>':'')
          +'<button class="btn white small-btn" data-act="movement-audit" data-type="'+esc(r.type)
            +'" data-id="'+esc(r.id)+'" data-label="'+esc(r.typeLabel+' '+(r.number||''))+'">مين عدّل؟</button> '
          +(r.type==='transaction'
            ?printVoucherButtonHtml(allTxs().find(x=>x.id===r.id)||{id:r.id},'small-btn','سند رسمي')+' ':'')
          +(!canEdit&&!canDelete?'<span class="muted">للعرض بس</span>':'')
        +'</td></tr>';
    }).join('')
    +'</tbody></table></div>'+pagerHtml('movementsPage',pg);
  return h+'</div>';
};
AFTER.movements=function(){
  bindScopeFilter();
  const sEl=$('#movements-search');
  if(sEl) sEl.addEventListener('input',()=>{
    const val=sEl.value, pos=sEl.selectionStart;
    view.params.q=val; view.params.movementsPage=1; render();
    const s2=$('#movements-search'); if(s2){ s2.focus(); s2.setSelectionRange(pos,pos); }
  });
};

/* ---------- v22: تكويد كامل من شاشة السند ----------
 * عميل جديد / مشروع جديد / حساب جديد يفتحوا صفحة التكويد
 * الكاملة (مش اسم بس) ويرجعوا للسند من غير ما يضيع اللي اتكتب. */
function codingModal(html){
  const root=$('#modal-root');
  root.innerHTML='<div class="modal-back"><div class="modal" style="max-width:820px;max-height:92vh;overflow:auto">'+html+'</div></div>';
  translateDom(root); snapshotForms(false);
  return root;
}
function showPartyCodingModal(kind){
  return new Promise(resolve=>{
    const root=codingModal(partyForm(kind,{})
      +'<div class="actions"><button class="btn gray" type="button" id="coding-cancel">إلغاء والرجوع للسند</button></div>');
    const done=v=>{ root.innerHTML=''; resolve(v); };
    $('#coding-cancel',root).addEventListener('click',()=>done(null));
    const f=$('#party-form',root);
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      const fd=new FormData(f);
      const k=fd.get('kind')||kind;
      const item={id:uid('pty'),name:fd.get('name').toString().trim(),kind:k,code:'',
        phone:(fd.get('phone')||'').toString().trim(),
        taxNo:(fd.get('taxNo')||'').toString().trim(),
        activity:(fd.get('activity')||'').toString().trim(),
        openingBalance:num(fd.get('openingBalance')),
        creditDays:num(fd.get('creditDays')),
        notes:(fd.get('notes')||'').toString().trim()};
      if(!item.name) return fieldError(f,'[name="name"]','حقل «الاسم» مطلوب — اكتبه الأول');
      if(await save('saveParty',{item:item},'اتكوّدت الجهة ✓ '+item.name)) done(item);
    });
  });
}
function showProjectCodingModal(clientId){
  return new Promise(resolve=>{
    const root=codingModal(projectForm(clientId?{clientId:clientId}:{})
      +'<div class="actions"><button class="btn gray" type="button" id="coding-cancel">إلغاء والرجوع للسند</button></div>');
    const done=v=>{ root.innerHTML=''; resolve(v); };
    $('#coding-cancel',root).addEventListener('click',()=>done(null));
    const f=$('#project-form',root);
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      const fd=new FormData(f);
      const item={id:uid('prj'),name:fd.get('name').toString().trim(),
        clientId:fd.get('clientId')||null,
        location:(fd.get('location')||'').toString().trim(),
        contractValue:num(fd.get('contractValue')),
        retentionPct:num(fd.get('retentionPct')),
        status:fd.get('status'),manager:(fd.get('manager')||'').toString().trim(),
        startDate:fd.get('startDate'),endDate:fd.get('endDate'),
        deliveryAlertDays:(fd.get('deliveryAlertDays')===''||fd.get('deliveryAlertDays')==null)
          ?null:num(fd.get('deliveryAlertDays'))};
      if(!item.name) return fieldError(f,'[name="name"]','حقل «اسم المشروع» مطلوب — اكتبه الأول');
      if(await save('saveProject',{item:item},'اتكوّد المشروع ✓ '+item.name)) done(item);
    });
  });
}
function showAccountCodingModal(place,method){
  return new Promise(resolve=>{
    const isBank=place==='bank', isWallet=place==='wallet', isInsta=place==='insta';
    const title=isBank?'تكويد حساب بنك كامل':isWallet?'تكويد حساب محافظ كامل'
      :isInsta?'تكويد حساب InstaPay كامل':'تكويد خزينة كاملة';
    const kindVal=isBank?'bank':isWallet?'wallet:'+(method||'فودافون كاش')
      :isInsta?'wallet:InstaPay':'cash';
    const root=codingModal('<form id="account-coding-form" class="card"><h2>'+esc(title)+'</h2>'
      +'<div class="form-grid">'
      +field('اسم الحساب',inp('name',isWallet?'محافظ':isInsta?'InstaPay':'','text',
          'required placeholder="'+(isBank?'مثال: بنك CIB — حساب الشركة':isWallet?'محافظ':'مثال: خزينة المكتب')+'"'))
      +field('النوع',sel('kind',options(
          [{id:'cash',name:'خزينة كاش'},{id:'bank',name:'حساب بنك'}]
          .concat(WALLET_PROVIDERS.map(w=>({id:'wallet:'+w,name:w==='InstaPay'?'InstaPay':'محافظ — '+w})))
          .concat([{id:'check',name:'شيكات تحت التحصيل'}]),kindVal)),
          isBank?'الحساب ده هيظهر بنك في كل الشاشات، مش خزينة كاش':'')
      +field('اسم البنك (لو حساب بنك)',inp('bankName','','text',
          'placeholder="'+(isBank?'مثال: CIB / الأهلي / مصر':'')+'"'))
      +field('رقم الحساب',inp('accountNo','','text','placeholder="اختياري"'))
      +field('العملة',sel('currency',options(
          CURRENCY_OPTIONS.map(c=>({id:c[0],name:c[1]+' ('+c[0]+')'})),'EGP')))
      +field('الرصيد الافتتاحي',inp('openingBalance','','number','step="0.01"'),
          'الفلوس اللي كانت موجودة قبل ما تبدأ البرنامج')
      +field('المسؤول عن الحساب',inp('responsible','','text','placeholder="اختياري"'))
      +'<div class="check-line"><input type="checkbox" name="active" checked><span>الحساب شغال</span></div>'
      +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ التكويد</button>'
      +'<button class="btn gray" type="button" id="coding-cancel">إلغاء والرجوع للسند</button></div></form>');
    const done=v=>{ root.innerHTML=''; resolve(v); };
    $('#coding-cancel',root).addEventListener('click',()=>done(null));
    const f=$('#account-coding-form',root);
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      const fd=new FormData(f);
      const kind=fd.get('kind').toString();
      const wallet=kind.indexOf('wallet:')===0;
      const item={id:uid('acc'),name:fd.get('name').toString().trim(),
        type:wallet?'wallet':kind,
        bankName:wallet?kind.slice(7):fd.get('bankName').toString().trim(),
        accountNo:fd.get('accountNo').toString().trim(),
        currency:fd.get('currency').toString().trim()||'EGP',
        openingBalance:num(fd.get('openingBalance')),
        responsible:fd.get('responsible').toString().trim(),
        active:!!fd.get('active')};
      if(!item.name) return fieldError(f,'[name="name"]','حقل «اسم الحساب» مطلوب — اكتبه الأول');
      if(item.type==='bank'&&!item.bankName) item.bankName=item.name;
      const placeHint=item.type==='bank'?'bank'
        :item.type==='wallet'?(item.bankName==='InstaPay'?'insta':'wallet'):'treasury';
      if(await save('saveAccount',{item:item,placeHint:placeHint},
          'اتكوّد الحساب ✓ '+item.name)) done(item);
    });
  });
}

/* ---------- تحويل بين الخزن ---------- */
VIEWS.transfer=function(params){
  params=params||{};
  if(!params.editId) TD=null;
  const accs=accounts().filter(a=>a.active!==false||(TD&&(TD.lines||[]).some(l=>l.accountId===a.id)));
  if(accs.length<2)
    return '<div class="card">'+emptyState('لازم يكون عندك حسابين على الأقل عشان تحوّل بينهم')
      +'<div class="center"><button class="btn" data-act="nav" data-view="accounts">'+icon('plus')+' إضافة حساب</button></div></div>';
  const opts=(sel2,place)=>options(accountsForPlaceUi(place,sel2),sel2,
    a=>a.name+' ('+accountCurrencyLabel(a)+') — معاك فيه '+fmt(accountBalance(a.id)),
    '— مفيش حساب هنا —');
  const tdOut=TD?(TD.lines||[]).find(l=>l.dir!=='in')||{}:{};
  const tdIn=TD?(TD.lines||[]).find(l=>l.dir==='in')||{}:{};
  const fromId=tdOut.accountId||accs[0].id, toId=tdIn.accountId||accs[1].id;
  const fromPlace=placeOfAccount(accountById(fromId)), toPlace=placeOfAccount(accountById(toId));
  if(TD) params.title='تعديل تحويل '+(TD.voucherNo||'');
  return '<form id="transfer-form" class="card"><h2>'+(TD?'تعديل التحويل':'حوّلت فلوس من مكان لمكان')+'</h2>'
    +'<p class="muted">دي مش مصروفات ولا إيراد — دي فلوسك بتنقلها من خزينة لبنك أو العكس. '
    +'لو الحسابين بعملتين مختلفتين اكتب سعر التحويل اليدوي والمبلغ اللي هيوصل هيتحسب لوحده.</p>'
    +'<div class="form-grid">'
    +field('من مكان',sel('fromPlace',options(PLACE_OPTIONS,fromPlace)))
    +field('من حساب',sel('fromId',opts(fromId,fromPlace)))
    +field('إلى مكان',sel('toPlace',options(PLACE_OPTIONS,toPlace)))
    +field('إلى حساب',sel('toId',opts(toId,toPlace)))
    +field('المبلغ اللي خارج (بعملة حساب المصدر)',inp('amount','','number','step="0.01" min="0" required'))
    +field('سعر التحويل (وحدات الوجهة لكل وحدة مصدر)',inp('fxRate',(TD&&TD.fxRate)||'','number','step="0.0001" min="0" placeholder="لو العملتين زي بعض سيبه فاضي"'),
      'مثال: من دولار لجنيه والسعر 48.50 اكتب 48.50')
    +field('المبلغ اللي هيوصل (بعملة حساب الوجهة)',inp('destAmount',tdIn.amount||'','number','step="0.01" min="0"'),
      'بيتحسب من السعر، وتقدر تعدّله يدويًا')
    +field('رسوم التحويل (بعملة المصدر)',inp('fee',(TD&&TD.fee)||0,'number','step="0.01" min="0"'))
    +field('سعر جنيه الوحدة من عملة المصدر (للقيد المحاسبي)',inp('srcEgpRate',tdOut.fxRate||'','number','step="0.0001" min="0" placeholder="لو المصدر جنيه سيبه فاضي"'),
      'لو المصدر دولار مثلًا اكتب كام جنيه للدولار')
    +field('سعر جنيه الوحدة من عملة الوجهة (للقيد المحاسبي)',inp('dstEgpRate',tdIn.fxRate||'','number','step="0.0001" min="0" placeholder="لو الوجهة جنيه سيبه فاضي"'))
    +field('التاريخ',inp('date',(TD&&TD.date)||todayISO(),'date','required'))
    +field('المسؤول',inp('responsible',(TD&&TD.responsible)||''))
    +field('البيان',inp('description',(TD&&TD.description)||'','text','placeholder="مثال: توريد كاش للبنك"'))
    +'</div><div id="transfer-note"></div><div class="actions"><button class="btn blue big-btn" type="submit">'+icon('swap')+' '+(TD?'حفظ تعديل التحويل':'حفظ التحويل')+'</button>'
    +(TD?'<button class="btn gray" type="button" data-act="cancel-transfer-edit">إلغاء التعديل والرجوع</button>':'')
    +'</div></form>';
};
AFTER.transfer=function(){
  const f=$('#transfer-form'); if(!f) return;
  const refill=(placeSel,accSel)=>{
    const cur=accSel.value;
    const list=accountsForPlaceUi(placeSel.value,'');
    accSel.innerHTML=options(list,cur,
      a=>a.name+' ('+accountCurrencyLabel(a)+') — معاك فيه '+fmt(accountBalance(a.id)),
      '— مفيش حساب هنا —');
    if(cur&&list.some(a=>a.id===cur)) accSel.value=cur;
    else accSel.value=list.length?list[0].id:'';
  };
  if(f.fromPlace) f.fromPlace.addEventListener('change',()=>{ refill(f.fromPlace,f.fromId); paint(); });
  if(f.toPlace) f.toPlace.addEventListener('change',()=>{ refill(f.toPlace,f.toId); paint(); });
  const paint=()=>{
    const from=accountById(f.fromId.value), to=accountById(f.toId.value);
    const note=$('#transfer-note');
    if(!from||!to||!note) return;
    const same=currencyCodeOf(from)===currencyCodeOf(to);
    note.innerHTML='<div class="totals-bar"><span>من <b>'+esc(from.name)+'</b> ('+esc(accountCurrencyLabel(from))
      +') إلى <b>'+esc(to.name)+'</b> ('+esc(accountCurrencyLabel(to))+')'
      +(same?' — نفس العملة، المبلغ اللي هيوصل = اللي خارج ناقص الرسوم'
        :' — عملتين مختلفتين، لازم سعر تحويل يدوي')+'</span></div>';
  };
  const calcDest=()=>{
    const amount=num(f.amount.value), fee=num(f.fee.value), rate=num(f.fxRate.value);
    const from=accountById(f.fromId.value), to=accountById(f.toId.value);
    if(from&&to&&currencyCodeOf(from)===currencyCodeOf(to))
      f.destAmount.value=Math.max(0,amount-fee).toFixed(2);
    else if(rate>0) f.destAmount.value=Math.max(0,(amount-fee)*rate).toFixed(2);
    paint();
  };
  f.addEventListener('input',e=>{
    if(e.target.name!=='destAmount') calcDest(); else paint();
  });
  f.addEventListener('change',calcDest);
  paint();
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const from=fd.get('fromId'),to=fd.get('toId'),amount=num(fd.get('amount'));
    const fee=num(fd.get('fee')), fxRate=num(fd.get('fxRate'));
    const fromAcc=accountById(from), toAcc=accountById(to);
    const same=fromAcc&&toAcc&&currencyCodeOf(fromAcc)===currencyCodeOf(toAcc);
    let dest=num(fd.get('destAmount'));
    if(from===to) return fieldError(f,'[name="toId"]','حقل «الحساب اللي رايح له» لازم يكون مختلف عن حساب الخروج');
    if(amount<=0) return fieldError(f,'[name="amount"]','حقل «المبلغ» لازم يكون أكبر من صفر');
    if(same) dest=amount-fee;
    else{
      if(!(fxRate>0)) return fieldError(f,'[name="fxRate"]','حقل «سعر التحويل» مطلوب — اكتب السعر اليدوي بين العملتين');
      if(!(dest>0)) dest=(amount-fee)*fxRate;
    }
    const srcEgpRate=num(fd.get('srcEgpRate')), dstEgpRate=num(fd.get('dstEgpRate'));
    if(fromAcc&&!isEgpAcc(fromAcc)&&!(srcEgpRate>0))
      return fieldError(f,'[name="srcEgpRate"]','حقل «سعر جنيه الوحدة من عملة المصدر» مطلوب عشان القيد المحاسبي يتحسب صح');
    if(toAcc&&!isEgpAcc(toAcc)&&!(dstEgpRate>0))
      return fieldError(f,'[name="dstEgpRate"]','حقل «سعر جنيه الوحدة من عملة الوجهة» مطلوب عشان القيد المحاسبي يتحسب صح');
    const ok=CLOSE_SAVE_ACTIVE||await confirmBox('راجع قبل الحفظ',
      '<div class="confirm-sentence">هتحوّل <b>'+fmt(amount)+' '+esc(accountCurrencyLabel(fromAcc))+'</b> من '+esc(accountName(from))
      +' إلى '+esc(accountName(to))+' وهيوصل <b>'+fmt(dest)+' '+esc(accountCurrencyLabel(toAcc))+'</b>'
      +(fee?' (رسوم '+fmt(fee)+')':'')
      +'<br>بتاريخ '+fmtDate(fd.get('date'))+'</div>',
      'أيوه، حوّل','blue');
    if(!ok) return;
    const tx={ id:(TD&&TD.id)||uid('tx'), voucherNo:(TD&&TD.voucherNo)||undefined,
      date:fd.get('date'), kind:'transfer',
      description:fd.get('description').toString().trim()||'تحويل بين الخزن',
      responsible:fd.get('responsible').toString().trim(), category:'تحويل',
      fee:fee, fxRate:same?undefined:fxRate,
      lines:[{accountId:from,amount:amount,dir:'out',method:'تحويل',
              fxRate:srcEgpRate>0?srcEgpRate:undefined},
             {accountId:to,amount:dest,dir:'in',method:'تحويل',
              fxRate:dstEgpRate>0?dstEgpRate:undefined}],
      allocations:[], cancelled:false };
    const wasEdit=!!TD;
    if(await save('saveTransfer',{tx:tx},wasEdit?'اتحفظ تعديل التحويل ✓':'اتسجّل التحويل ✓')){
      TD=null;
      if(wasEdit&&navStack.length) goBack();
      else { navStack=[]; replaceView('home',{}); }
    }
  });
};

/* ---------- 12) فلوس صاحب الشركة ---------- */
VIEWS.owner=function(params){
  params=params||{};
  const editTx=params.editId?allTxs().find(t=>t.id===params.editId):null;
  const accs=accounts().filter(a=>a.active!==false||(editTx&&(editTx.lines||[]).some(l=>l.accountId===a.id)));
  let inTot=0,outTot=0;
  txs().forEach(t=>{ if(t.kind==='owner_in')inTot+=txTotal(t); if(t.kind==='owner_out')outTot+=txTotal(t); });
  const ownerFormHtml=(kind,title,cls,ic)=>{
    const ed=editTx&&editTx.kind===kind?editTx:null;
    const edLine=ed?(ed.lines||[])[0]||{}:{};
    return '<form class="card owner-form" data-kind="'+esc(kind)+'" data-edit-id="'+esc(ed?ed.id:'')+'"><h2>'+(ed?'تعديل: ':'')+esc(title)+'</h2>'
    +'<div class="form-grid">'
    +field(kind==='owner_in'?'حطيت الفلوس فين؟':'أخدت الفلوس منين؟',
        sel('accountId',options(accs,edLine.accountId||'',a=>a.name+' — '+moneyPlain(accountBalance(a.id)))))
    +field('المبلغ (جنيه)',inp('amount',edLine.amount||'','number','step="0.01" min="0" required'))
    +field('التاريخ',inp('date',(ed&&ed.date)||todayISO(),'date','required'))
    +field('البيان',inp('description',(ed&&ed.description)||'','text','placeholder="ملحوظة لنفسك"'))
    +'</div><div class="actions"><button class="btn '+safeClassToken(cls)+' big-btn" type="submit">'+icon(ic)+' '+(ed?'حفظ التعديل':'حفظ')+'</button></div></form>';
  };
  const canOwnerWrite=can('owner',editTx?'edit':'create');
  return '<div class="grid grid-3">'
    +'<div class="stat-mini green"><div class="label">حطيت في الشركة</div><div class="value">'+money(inTot)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">أخدت من الشركة</div><div class="value">'+money(outTot)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">الصافي (ليك عند الشركة)</div><div class="value">'+money(inTot-outTot)+'</div></div></div>'
    +(canOwnerWrite?'<div class="grid grid-2" style="margin-top:22px">'
      +ownerFormHtml('owner_in','حطيت فلوس في الشركة','','down')
      +ownerFormHtml('owner_out','أخدت فلوس من الشركة','red','up')
      +'</div>'
      :'<div class="alert amber" style="margin-top:18px">'+icon('lock')+'<span>صلاحيتك للعرض بس في فلوس صاحب الشركة — التسجيل والتعديل متوقفين لحسابك.</span></div>')
    +(()=>{ const rows=allTxs().filter(t=>t.kind==='owner_in'||t.kind==='owner_out')
        .slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
      let hhHtml='<div class="card" style="margin-top:22px"><h2>حركات صاحب الشركة ('+fmtCount(rows.length)+')</h2>'
        +'<p class="muted">كل اللي حطيته وأخدته من الشركة — عدّل أي حركة من نموذجها فوق، أو إلغي الغلط بقيد عكسي.</p>';
      if(!rows.length) hhHtml+=emptyState('لسه مفيش حركات صاحب شركة');
      else hhHtml+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الحركة</th><th>رقم الإذن</th>'
        +'<th>الحساب</th><th>البيان</th><th class="amt">المبلغ</th><th class="no-print"></th></tr></thead><tbody>'
        +rows.map(t=>'<tr'+(t.cancelled?' class="cancelled"':'')+'><td>'+fmtDateShort(t.date)+'</td>'
          +'<td>'+statusBadge(t.kind==='owner_in'?'حطيت في الشركة':'أخدت من الشركة',
              t.kind==='owner_in'?'green':'red')
            +(t.cancelled?' '+statusBadge('ملغي','gray'):'')+'</td>'
          +'<td><b>'+esc(t.voucherNo||'—')+'</b></td>'
          +'<td>'+esc((t.lines||[]).map(l=>accountName(l.accountId)).join('، ')||'—')+'</td>'
          +'<td>'+esc(t.description||'—')+'</td>'
          +'<td class="amt '+(t.kind==='owner_in'?'in':'out')+'"><b>'+fmt(txTotal(t))+'</b></td>'
          +'<td class="no-print" style="white-space:nowrap">'
          +(t.cancelled?'<button class="btn white small-btn" data-act="open-movement" data-id="'+esc(t.id)+'">فتح</button>'
            :(can('owner','edit')?'<button class="btn blue small-btn" data-act="edit-movement" data-id="'+esc(t.id)+'">✏️ فتح وتعديل</button> ':'')
             +(can('owner','delete')?'<button class="btn white small-btn" style="color:var(--red-dark)" data-act="movement-delete" data-type="transaction" data-id="'+esc(t.id)+'" data-label="'+esc(t.kind==='owner_in'?'صاحب الشركة حط فلوس':'صاحب الشركة أخد فلوس')+'" data-amount="'+esc(txTotal(t))+'">إلغاء</button>':''))
          +'</td></tr>').join('')
        +'</tbody></table></div>';
      return hhHtml+'</div>'; })();
};
AFTER.owner=function(){
  $$('.owner-form').forEach(f=>f.addEventListener('submit',async e=>{
    e.preventDefault();
    const kind=f.getAttribute('data-kind');
    const fd=new FormData(f);
    const amount=num(fd.get('amount')), acc=fd.get('accountId');
    if(amount<=0) return fieldError(f,'[name="amount"]','حقل «المبلغ» لازم يكون أكبر من صفر');
    if(!acc) return fieldError(f,'[name="accountId"]','حقل «الحساب» مطلوب — اختار الحساب');
    const ok=CLOSE_SAVE_ACTIVE||await confirmBox('راجع قبل الحفظ',
      '<div class="confirm-sentence">'+(kind==='owner_in'
        ?'هتحط <b>'+money(amount)+'</b> من جيبك في '+esc(accountName(acc))
        :'هتاخد <b>'+money(amount)+'</b> من '+esc(accountName(acc))+' لجيبك')
      +'<br>بتاريخ '+fmtDate(fd.get('date'))+'</div>','أيوه، احفظ',kind==='owner_in'?'':'red');
    if(!ok) return;
    const editId=f.getAttribute('data-edit-id')||'';
    const prevTx=editId?allTxs().find(t=>t.id===editId):null;
    const tx={ id:editId||uid('tx'), voucherNo:(prevTx&&prevTx.voucherNo)||undefined,
      date:fd.get('date'), kind:kind,
      description:fd.get('description').toString().trim()
        ||(kind==='owner_in'?'صاحب الشركة حط فلوس':'صاحب الشركة أخد فلوس'),
      responsible:'صاحب الشركة', category:'صاحب الشركة',
      lines:[{accountId:acc,method:'كاش',amount:amount,ref:''}],
      allocations:[{partyId:null,projectId:null,category:'صاحب الشركة',amount:amount}],
      cancelled:false };
    if(await save('saveVoucher',{tx:tx},editId?'اتحفظ التعديل ✓':'اتسجّلت ✓')){
      if(editId&&navStack.length) goBack(); else render();
    }
  }));
};

/* ---------- 7) المستخلصات والفواتير ---------- */
/* v26: المدفوع/المتبقي من Logic فقط — مفيش قراءة paid الخام في الواجهة */
function billingPaid(b){
  if(!b||!b.id) return 0;
  if (typeof L().billingPaid==='function'){ try{ return num(L().billingPaid(S,b)); }catch(e){} }
  return 0;
}
function billingRemaining(b){
  if(!b) return 0;
  if (typeof L().billingRemaining==='function'){ try{ return num(L().billingRemaining(S,b)); }catch(e){} }
  return num(b.net!=null?b.net:b.gross) - billingPaid(b);
}
function advSettled(r){
  if(!r) return 0;
  if (typeof L().settledValue==='function'){ try{ return num(L().settledValue(r)); }catch(e){} }
  const fromSettlements=Array.isArray(r.settlements)
    ? r.settlements.reduce((sum,st)=>sum+num(st&&st.amount),0) : 0;
  const legacy=r.settled===true?num(r.amount):num(r.settled);
  return Math.min(num(r.amount),Math.max(fromSettlements,legacy));
}
function advDone(r){
  if (typeof L().isSettledAdvance==='function'){ try{ return !!L().isSettledAdvance(r); }catch(e){} }
  return num(r&&r.amount)>0&&advSettled(r)>=num(r&&r.amount);
}
function advOpen(r){ return Math.max(0,num(r&&r.amount)-advSettled(r)); }
/* ---------- المرحلة 2 (v12): مقايسة وأوامر تغيير واحتجاز وباطن ---------- */
const BOQ_UNITS=['م3','م2','م.ط','طن','كجم','عدد','مقطوعية','يومية','شهر'];
const CO_STATUS={draft:['مسودة','gray'],approved:['معتمد','green'],rejected:['مرفوض','red']};
function boqProgressOf(projectId,excludeId){
  if(typeof L().boqProgress==='function'){ try{ return L().boqProgress(S,projectId,excludeId||null); }catch(e){} }
  return {rows:[],totalValue:0,executedValue:0,remainingValue:0,pct:0};
}
function retentionSummaryOf(sel){
  if(typeof L().retentionSummary==='function'){ try{ return L().retentionSummary(S,sel||{}); }catch(e){} }
  return {client:{held:0,released:0,remaining:0},contractor:{held:0,released:0,remaining:0}};
}
function qtyFmt(n){ return fmt(Math.round(num(n)*1000)/1000); }
let CO_DRAFT=null;   // مسودة أسطر أمر التغيير أثناء التحرير
let SUB_LINES=null;  // أسطر بنود مستخلص مقاول الباطن أثناء التحرير
function boqOptionsForProject(projectId,selectedId){
  const rows=projectId&&typeof L().effectiveBoqItems==='function'
    ?L().effectiveBoqItems(S,projectId)
    :boqItems().filter(b=>b.projectId===projectId);
  return options(rows,selectedId||'',b=>b.description+
    (b.unit?' ('+b.unit+')':''),'— من غير بند مقايسة (اختياري) —');
}
function boqItemName(id,projectId){
  const direct=boqItems().find(x=>x.id===id);
  if(direct) return direct.description;
  if(typeof L().effectiveBoqItems==='function'){
    const projectIds=projectId?[projectId]:projects().map(p=>p.id);
    for(const pid of projectIds){
      const row=L().effectiveBoqItems(S,pid).find(x=>x.id===id);
      if(row) return row.description;
    }
  }
  return '';
}
function billingApprovalInfo(b){
  const st=typeof L().billingApprovalStatusOf==='function'
    ?L().billingApprovalStatusOf(b):(b.approvalStatus||'legacy');
  const labels=(L().BILLING_APPROVAL_STATUS)||{};
  return {status:st,label:labels[st]||st};
}
function billingApprovalBadge(b){
  const a=billingApprovalInfo(b);
  return statusBadge('اعتماد: '+a.label,
    a.status==='manager_approved'?'green':a.status==='review'?'amber':'gray');
}
function billingApprovalButtons(b){
  if(!b||b.status==='rejected'||isArchived(b)) return '';
  const st=billingApprovalInfo(b).status;
  const btnHtml=(next,label,cls)=>'<button class="btn '+safeClassToken(cls||'white')+
    ' small-btn no-print" data-act="billing-approval" data-id="'+esc(b.id)+
    '" data-status="'+esc(next)+'">'+esc(label)+'</button>';
  if((st==='draft'||st==='legacy')&&can('billings','edit'))
    return btnHtml('review','إرسال للمراجعة');
  if(st==='review')
    return (can('billings','edit')?btnHtml('draft','رجوع مسودة'):'')+
      (can('billings','edit')&&can('billings','approve')
        ?btnHtml('manager_approved','اعتماد مدير',''):'');
  if(st==='manager_approved'&&can('billings','edit')&&can('billings','approve'))
    return btnHtml('review','رجوع للمراجعة');
  return '';
}
function billingStatusBadge(b){
  if(billingRemaining(b)<=0.005) return statusBadge('اتدفع كله','green');
  if(b.dueDate&&b.dueDate<todayISO()) return statusBadge('متأخر '+fmtCount(daysBetween(b.dueDate,todayISO()))+' يوم','red');
  if(billingPaid(b)>0) return statusBadge('اتدفع جزء','amber');
  return statusBadge('لسه مفتوح','blue');
}
function billingsTable(rows){
  if(!rows.length) return emptyState('لسه مفيش مستخلصات ولا فواتير');
  let h='<div class="table-wrap"><table><thead><tr><th>النوع</th><th>الجهة</th><th>المشروع</th>'
    +'<th>رقم</th><th>التاريخ</th><th>الاستحقاق</th><th class="amt">الإجمالي</th>'
    +'<th class="amt">احتجاز</th><th class="amt">ضرائب</th><th class="amt">الصافي</th>'
    +'<th class="amt">اتدفع</th><th class="amt">المتبقي</th><th>الحالة</th><th></th></tr></thead><tbody>';
  rows.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).forEach(b=>{
    h+='<tr><td>'+statusBadge(b.source==='goods_receipt'?'استلام مواد':(BILLING_KINDS[b.kind]||b.kind),b.kind==='client_cert'?'blue':'amber')+'</td>'
      +'<td><b>'+esc(partyName(b.partyId))+'</b></td><td>'+esc(b.projectId?projectName(b.projectId):'—')+'</td>'
      +'<td>'+esc(b.number||'—')+'</td><td>'+fmtDateShort(b.date)+'</td><td>'+fmtDateShort(b.dueDate)+'</td>'
      +'<td class="amt">'+fmt(b.gross)+'</td><td class="amt">'+fmt(b.retention)+'</td>'
      +'<td class="amt">'+fmt(num(b.taxWithheld)-num(b.vat))+'</td>'
      +'<td class="amt"><b>'+fmt(b.net)+'</b></td><td class="amt in">'+fmt(billingPaid(b))+'</td>'
      +'<td class="amt '+(billingRemaining(b)>0?'out':'in')+'"><b>'+fmt(billingRemaining(b))+'</b></td>'
      +'<td>'+billingStatusBadge(b)+'<br>'+billingApprovalBadge(b)+(isArchived(b)?' '+statusBadge('مؤرشف','gray'):'')+'</td>'
      +'<td><div class="actions" style="margin:0"><button class="btn white small-btn no-print" data-act="billing-detail" data-id="'+esc(b.id)+'">التفاصيل</button>'
      +billingApprovalButtons(b)
      +(b.source==='goods_receipt'
        ?'<button class="btn white small-btn no-print" data-act="nav" data-view="warehouse">المخزن</button>'
        :'<button class="btn gray small-btn no-print" data-act="edit" data-what="billing" data-id="'+esc(b.id)+'">تعديل</button>')
      +archiveButtons('billings',b)+'</div></td></tr>';
  });
  return h+'</tbody></table></div>';
}
VIEWS.billings=function(params){
  const b=editItem.billing||{};
  const filter=params.filter||'all';
  const show=!!params.showArchived;
  const scope={projectId:params.fProject||'',partyId:params.fParty||''};
  const rows=visibleBillings(show).filter(x=>(filter==='all'||x.kind===filter)
    &&(!scope.projectId||x.projectId===scope.projectId)
    &&(!scope.partyId||x.partyId===scope.partyId));
  const rates=taxRates();
  const kind=b.kind||'client_cert';
  const proj=b.projectId?projectById(b.projectId):null;
  const prog=(kind==='client_cert'&&b.projectId)?boqProgressOf(b.projectId,b.id||null):null;
  const hasBoq=!!(prog&&prog.rows.length);
  const certQty={};
  (b.certLines||[]).forEach(l=>{ certQty[l.boqItemId]=l.currentQty; });
  if(kind==='contractor_cert'&&!SUB_LINES)
    SUB_LINES=(b.certLines&&b.certLines.length)
      ?JSON.parse(JSON.stringify(b.certLines))
      :[{description:'',unit:'م3',currentQty:'',unitPrice:''}];
  if(kind!=='contractor_cert') SUB_LINES=null;
  const formOpen=isListFormOpen('billings',!!editItem.billing);
  const listHeadHtml='<div class="tabs">'
    +[['all','الكل'],['client_cert','مستخلصات عملاء'],['contractor_cert','مستخلصات مقاولين باطن'],['supplier_invoice','فواتير موردين']]
      .map(t=>'<button class="tab'+(filter===t[0]?' active':'')+'" data-act="billing-tab" data-filter="'+esc(t[0])+'">'+esc(t[1])+'</button>').join('')
    +'</div>'+scopeFilterHtml(params)+'<div class="filter-bar">'+archiveToggleHtml(show,archivedCount(billings()))
    +(archivedCount(billings())&&!show?'<span class="muted">المستخلصات المؤرشفة متخفية ومش داخلة في المتأخرات والتنبيهات</span>':'')
    +'</div>'
    +exportToolbarHtml(['billings'],{section:'billings'})
    +listAddButton('billings','إضافة مستخلص / فاتورة','billings','billing-form',!!editItem.billing);
  let formHtml='<form id="billing-form" class="card"><h2>'+(b.id?'تعديل مستخلص / فاتورة':'إضافة مستخلص / فاتورة')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(b.id||'')+'"><div class="form-grid">'
    +field('النوع',sel('kind',options(Object.keys(BILLING_KINDS).map(id=>({id:id,name:BILLING_KINDS[id]})),kind)))
    +field('الجهة',sel('partyId',options(partiesForProjectUi(b.projectId,b.partyId,false),b.partyId,p=>partyOptionLabel(p),'— اختار الجهة —')))
    +field('المشروع',sel('projectId',options(projectsForAlloc(b.partyId,b.projectId,false),b.projectId,null,'— من غير مشروع —')))
    +field('رقم المستخلص / الفاتورة',inp('number',b.number))
    +field('التاريخ',inp('date',b.date||todayISO(),'date','required'))
    +field('تاريخ الاستحقاق',inp('dueDate',b.dueDate,'date'),'الميعاد اللي المفروض يتدفع فيه')
    +'</div>';
  if(kind==='client_cert'&&hasBoq){
    formHtml+='<h3 style="margin:20px 0 8px">المنفذ فعليًا من بنود المقايسة في المستخلص ده</h3>'
      +'<p class="muted">اكتب الكمية المنفذة المرة دي بس — التراكمي والمتبقي وقيمة المستخلص بيتحسبوا لوحدهم. '
      +'الكمية ما تعدّيش كمية المقايسة إلا بأمر تغيير معتمد.</p>'
      +'<div class="table-wrap"><table><thead><tr><th>البند</th><th>الوحدة</th>'
      +'<th class="amt">كمية المقايسة</th><th class="amt">منفذ قبل كده</th>'
      +'<th class="amt">منفذ المرة دي</th><th class="amt">التراكمي</th>'
      +'<th class="amt">المتبقي</th><th class="amt">سعر الوحدة</th><th class="amt">قيمة الحالي</th></tr></thead><tbody>'
      +prog.rows.map(r=>'<tr><td><b>'+esc(r.description)+'</b></td><td>'+esc(r.unit||'—')+'</td>'
        +'<td class="amt">'+qtyFmt(r.quantity)+'</td><td class="amt">'+qtyFmt(r.executedQty)+'</td>'
        +'<td class="amt"><input name="certQty_'+esc(r.id)+'" type="number" step="0.001" min="0" '
        +'style="width:110px;text-align:center" value="'+esc(certQty[r.id]!=null?certQty[r.id]:'')+'" placeholder="0"></td>'
        +'<td class="amt" data-cert-cum="'+esc(r.id)+'">'+qtyFmt(r.executedQty+num(certQty[r.id]))+'</td>'
        +'<td class="amt" data-cert-rem="'+esc(r.id)+'">'+qtyFmt(r.remainingQty-num(certQty[r.id]))+'</td>'
        +'<td class="amt">'+fmt(r.unitPrice)+'</td>'
        +'<td class="amt" data-cert-val="'+esc(r.id)+'">'+fmt(num(certQty[r.id])*r.unitPrice)+'</td></tr>').join('')
      +'</tbody></table></div>';
  }else if(kind==='client_cert'&&b.projectId){
    formHtml+='<div class="alert amber" style="margin-top:18px">'+icon('alert')
      +'<span>المشروع ده لسه مفيش له مقايسة — المستخلص هيتسجل بمبلغ إجمالي زي ما هو. '
      +'لو عايز مستخلصات بالبنود المنفذة، اعمل المقايسة من صفحة المشروع الأول.</span></div>';
  }
  if(kind==='contractor_cert'){
    formHtml+='<h3 style="margin:20px 0 8px">مستخلص مقاول الباطن</h3>'
      +'<p class="muted">احسبه ببنود منفذة، أو بنسبة إنجاز من قيمة تعاقد الباطن، أو اكتب المبلغ الإجمالي مباشرة — اللي تملاه هو اللي يتحسب.</p>'
      +'<div class="table-wrap"><table><thead><tr><th>البند المنفذ</th><th>الوحدة</th>'
      +'<th class="amt">الكمية</th><th class="amt">سعر الوحدة</th><th></th></tr></thead><tbody>'
      +SUB_LINES.map((l,i)=>'<tr><td><input name="subDesc_'+i+'" type="text" value="'+esc(l.description||'')+'" placeholder="مثال: خرسانة أعمدة الدور الثاني"></td>'
        +'<td><select name="subUnit_'+i+'">'+options(BOQ_UNITS,l.unit||'م3')+'</select></td>'
        +'<td class="amt"><input name="subQty_'+i+'" type="number" step="0.001" min="0" style="width:110px" value="'+esc(l.currentQty==null?'':l.currentQty)+'"></td>'
        +'<td class="amt"><input name="subPrice_'+i+'" type="number" step="0.01" min="0" style="width:130px" value="'+esc(l.unitPrice==null?'':l.unitPrice)+'"></td>'
        +'<td><button class="btn white small-btn" type="button" data-act="sub-del-line" data-row="'+i+'">شيل</button></td></tr>').join('')
      +'</tbody></table></div>'
      +'<div class="actions"><button class="btn white small-btn" type="button" data-act="sub-add-line">'+icon('plus')+' بند كمان</button></div>'
      +'<div class="form-grid">'
      +field('بند مقايسة للمصروف (اختياري)',
          sel('boqItemId',boqOptionsForProject(b.projectId,b.boqItemId)),
          'لو اخترته، تكلفة المستخلص كله تظهر على البند ده في مقارنة التكلفة بالمقايسة')
      +field('قيمة تعاقد الباطن (جنيه)',inp('subContractValue',b.subContractValue,'number','step="0.01" min="0" data-calc="1"'))
      +field('نسبة الإنجاز التراكمية %',inp('progressPct',b.progressPct,'number','step="0.01" min="0" max="100" data-calc="1"'),
          'قيمة المستخلص = النسبة × التعاقد − اللي اتعمل قبل كده')
      +field('غرامة تأخير (جنيه)',inp('penalty',b.penalty||0,'number','step="0.01" min="0" data-calc="1"'))
      +field('حجز مقابل توريدات / خامات (جنيه)',inp('materialsDeduction',b.materialsDeduction||0,'number','step="0.01" min="0" data-calc="1"'),
          'خامات سلّمناها للمقاول وبتتخصم من مستحقه')
      +'</div>';
  }
  const effRetPct=b.retentionPct!=null&&b.retentionPct!==''?b.retentionPct:(kind==='supplier_invoice'?'':(proj&&proj.retentionPct!=null?proj.retentionPct:''));
  formHtml+='<div class="form-grid" style="margin-top:18px">'
    +field('القيمة الإجمالية (جنيه)',inp('gross',b.gross,'number','step="0.01" min="0" data-calc="1"'),
        hasBoq?'بتتحسب من البنود المنفذة فوق':kind==='contractor_cert'?'من البنود أو نسبة الإنجاز أو اكتبها مباشرة':'')
    +field('نسبة احتجاز الضمان %',inp('retentionPct',effRetPct||'','number','step="0.01" min="0" max="100" data-calc="1"'),
        kind==='supplier_invoice'?'فاتورة المورد من غير احتجاز إلا لو كتبت نسبة بنفسك — صفر يعني صفر':(proj&&num(proj.retentionPct)?'سيبها فاضية عشان تاخد نسبة المشروع '+fmtPct(proj.retentionPct)+'%، واكتب صفر لو مفيش احتجاز':'اكتب صفر لو مفيش احتجاز'))
    +field('احتجاز ضمان (جنيه)',inp('retention',b.retention||0,'number','step="0.01" min="0" data-calc="1"'),
        'بيتحسب من النسبة، ويفضل مستحق لحد الاسترداد')
    +field('ضرائب مخصومة (جنيه)',inp('taxWithheld',b.taxWithheld||0,'number','step="0.01" min="0" data-calc="1"'),
        'خصم أرباح تجارية '+fmtPct(rates.withholding)+'% / جدول '+fmtPct(rates.schedule)+'%')
    +field('ضريبة قيمة مضافة (جنيه)',inp('vat',b.vat||0,'number','step="0.01" min="0" data-calc="1"'),'النسبة الحالية '+fmtPct(rates.vat)+'%')
    +field('نوع الضريبة المخصومة',sel('taxType',options([
        {id:'withholding',name:'خصم أرباح تجارية وصناعية'},
        {id:'schedule',name:'ضريبة جدول'},
        {id:'vat',name:'قيمة مضافة مخصومة'},
        {id:'prepaid',name:'مخصومة مقدمًا / تحت حساب الضريبة'}],b.taxType||'withholding')),
        'بيحدد حساب الضريبة المستحقة اللي هيتقفل لما تسددها')
    +field('الصافي المستحق (جنيه)',inp('net',b.net,'number','step="0.01" data-calc="net" readonly'),
        'إجمالي − احتجاز − خصومات − ضرائب + قيمة مضافة')
    +'<div class="field"><label>اللي اتدفع منه</label><div class="hint">بيتحسب لوحده من السندات المرتبطة بالمستخلص. المدفوع الحالي: <b>'+money(billingPaid(b))+'</b> — المتبقي: <b>'+money(billingRemaining(b))+'</b></div></div>'
    +field('الحالة',sel('status',options(Object.keys(BILLING_STATUS).map(id=>({id:id,name:BILLING_STATUS[id]})),b.status||'open')))
    +field('البيان',inp('description',b.description))
    +'</div>'
    +'<div class="field" style="margin-top:14px"><label>مرفق للمستخلص (صورة / PDF — اختياري)</label>'
    +'<input type="file" id="billing-attachment" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf">'
    +'<div class="hint">'+esc(attachmentLimitText())+'</div></div>'
    +(b.id?attachmentsHtml('billing',b.id,'مرفقات المستخلص الحالي'):'')
    +'<div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ</button>'
    +(b.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
  return listHeadHtml+'<div class="card"><h2>المستخلصات والفواتير</h2>'+billingsTable(rows)+'</div>'
    +(formOpen?'<div style="margin-top:24px">'+formHtml+'</div>':'');
};
function captureBillingDraft(){
  const f=$('#billing-form'); if(!f) return editItem.billing||{};
  const fd=new FormData(f);
  const draft=Object.assign({},editItem.billing||{});
  ['kind','partyId','projectId','number','date','dueDate','status','description','taxType','boqItemId'].forEach(k=>{
    draft[k]=fd.get(k); });
  ['gross','retention','taxWithheld','vat','net','penalty',
   'materialsDeduction','subContractValue','progressPct'].forEach(k=>{
    if(fd.get(k)!=null&&fd.get(k)!=='') draft[k]=num(fd.get(k)); });
  draft.retentionPct=(fd.get('retentionPct')==null||fd.get('retentionPct')==='')?undefined:num(fd.get('retentionPct'));
  draft.projectId=draft.projectId||null;
  draft.boqItemId=draft.kind==='contractor_cert'?(draft.boqItemId||null):null;
  // أسطر بنود العميل
  const lines=[];
  $$('input[name^="certQty_"]',f).forEach(inpEl=>{
    const q=num(inpEl.value);
    if(q>0) lines.push({boqItemId:inpEl.name.slice(8),currentQty:q});
  });
  if(lines.length) draft.certLines=lines;
  syncSubLines();
  if(draft.kind==='contractor_cert'&&SUB_LINES&&
     SUB_LINES.some(l=>String(l.description||'').trim()&&num(l.currentQty)>0))
    draft.certLines=SUB_LINES.filter(l=>String(l.description||'').trim());
  return draft;
}
function syncSubLines(){
  const f=$('#billing-form'); if(!f||!SUB_LINES) return;
  const fd=new FormData(f);
  SUB_LINES=SUB_LINES.map((l,i)=>({
    description:(fd.get('subDesc_'+i)||'').toString(),
    unit:fd.get('subUnit_'+i)||'م3',
    currentQty:fd.get('subQty_'+i),unitPrice:fd.get('subPrice_'+i)}));
}
AFTER.billings=function(){
  bindScopeFilter(); bindPartyProjectFilter($('#billing-form'));
  const f=$('#billing-form'); if(!f) return;
  const b=editItem.billing||{};
  const kind=f.kind.value;
  const prog=(kind==='client_cert'&&f.projectId.value)
    ?boqProgressOf(f.projectId.value,b.id||null):null;
  const calc=()=>{
    let gross=num(f.gross.value);
    if(prog&&prog.rows.length){
      gross=0;
      prog.rows.forEach(r=>{
        const inpEl=f['certQty_'+r.id];
        const q=inpEl?num(inpEl.value):0;
        gross+=(typeof L().boqExecutedValue==='function')
          ?Math.max(0,L().boqExecutedValue(r,num(r.executedQty)+q)-L().boqExecutedValue(r,num(r.executedQty)))
          :q*r.unitPrice;
        const cum=$('[data-cert-cum="'+r.id+'"]',f);
        const rem=$('[data-cert-rem="'+r.id+'"]',f);
        const val=$('[data-cert-val="'+r.id+'"]',f);
        if(cum) cum.textContent=qtyFmt(r.executedQty+q);
        if(rem){ rem.textContent=qtyFmt(r.remainingQty-q);
          rem.style.color=(r.remainingQty-q)<-0.0005?'var(--red-dark)':''; }
        if(val) val.textContent=fmt((typeof L().boqExecutedValue==='function')
          ?Math.max(0,L().boqExecutedValue(r,num(r.executedQty)+q)-L().boqExecutedValue(r,num(r.executedQty)))
          :q*r.unitPrice);
      });
      f.gross.value=gross.toFixed(2);
    }else if(kind==='contractor_cert'){
      syncSubLines();
      const lineTotal=(SUB_LINES||[]).reduce((s,l)=>s+num(l.currentQty)*num(l.unitPrice),0);
      if(lineTotal>0){ gross=lineTotal; f.gross.value=gross.toFixed(2); }
      else if(num(f.progressPct&&f.progressPct.value)>0&&num(f.subContractValue&&f.subContractValue.value)>0
          &&typeof L().subcontractorGross==='function'){
        gross=num(L().subcontractorGross(S,{id:b.id||'',kind:'contractor_cert',
          partyId:f.partyId.value,projectId:f.projectId.value||null,
          progressPct:num(f.progressPct.value),subContractValue:num(f.subContractValue.value)}));
        f.gross.value=gross.toFixed(2);
      }
    }
    const pct=num(f.retentionPct.value);
    if(pct>0) f.retention.value=(gross*pct/100).toFixed(2);
    const net=gross-num(f.retention.value)-num(f.taxWithheld.value)
      -num(f.penalty?f.penalty.value:0)-num(f.materialsDeduction?f.materialsDeduction.value:0)
      +num(f.vat.value);
    f.net.value=net.toFixed(2);
  };
  f.addEventListener('input',calc);
  // تغيير النوع أو المشروع يعيد رسم النموذج (بنود المقايسة / الباطن)
  ['kind','projectId'].forEach(name=>{
    f[name].addEventListener('change',()=>{
      const draft=captureBillingDraft();
      if(name==='kind'&&draft.kind!==b.kind){ draft.certLines=[]; SUB_LINES=null; }
      editItem={billing:draft}; render();
    });
  });
  calc();
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const draft=captureBillingDraft();
    const item=Object.assign({},draft,{
      id:draft.id||uid('bil'),
      paid:(b.id?billingPaid(b):0), /* حفظ مشتق من Logic، مش عرض paid خام */
      penalty:num(draft.penalty),materialsDeduction:num(draft.materialsDeduction),
      subContractValue:num(draft.subContractValue),progressPct:num(draft.progressPct),
      retentionPct:draft.retentionPct,retention:draft.retentionPct===0?0:num(draft.retention),taxType:draft.taxType||'withholding'});
    if(!item.partyId) return fieldError(f,'[name="partyId"]','حقل «الجهة» مطلوب — اختار الجهة الأول');
    if(!item.date) return fieldError(f,'[name="date"]','حقل «التاريخ» مطلوب — اختار تاريخ المستخلص / الفاتورة');
    if(!(num(item.gross)>0)) return fieldError(f,'[name="gross"]','حقل «القيمة الإجمالية» لازم يكون أكبر من صفر');
    const derivedPaid=b.id?billingPaid(b):0;
    if(derivedPaid>=num(item.net)&&num(item.net)>0) item.status='paid';
    else if(derivedPaid>0) item.status='partial';
    else if(item.status==='paid'||item.status==='partial') item.status='open';
    const attInput=$('#billing-attachment');
    const attFile=attInput&&attInput.files&&attInput.files[0];
    if(await save('saveBilling',{item:item},'اتحفظ المستخلص / الفاتورة ✓')){
      if(attFile) await uploadAttachmentFile(attFile,'billing',item.id);
      editItem={}; SUB_LINES=null; render();
    }
  });
};


/* تفاصيل مستخلص: بنوده وخصوماته واحتجازه ومدفوعه */
function showBillingDetail(id){
  const b=billings().find(x=>x.id===id); if(!b) return;
  let h='<div class="confirm-sentence" style="text-align:right">'
    +'<b>'+esc(BILLING_KINDS[b.kind]||b.kind)+' '+esc(b.number||'')+'</b> — '+esc(partyName(b.partyId))
    +(b.projectId?' · مشروع '+esc(projectName(b.projectId)):'')+'<br>'+fmtDate(b.date)
    +(b.progressPct?' · نسبة إنجاز تراكمية '+fmtPct(b.progressPct)+'%':'')+'</div>';
  if(b.certLines&&b.certLines.length){
    h+='<div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>البند</th><th>الوحدة</th>'
      +'<th class="amt">قبل كده</th><th class="amt">المرة دي</th><th class="amt">التراكمي</th>'
      +'<th class="amt">سعر الوحدة</th><th class="amt">القيمة</th></tr></thead><tbody>'
      +b.certLines.map(l=>'<tr><td><b>'+esc(l.description||'—')+'</b></td><td>'+esc(l.unit||'—')+'</td>'
        +'<td class="amt">'+(l.previousQty!=null?qtyFmt(l.previousQty):'—')+'</td>'
        +'<td class="amt">'+qtyFmt(l.currentQty)+'</td>'
        +'<td class="amt">'+(l.cumulativeQty!=null?qtyFmt(l.cumulativeQty):'—')+'</td>'
        +'<td class="amt">'+fmt(l.unitPrice)+'</td><td class="amt"><b>'+fmt(l.value)+'</b></td></tr>').join('')
      +'</tbody></table></div>';
  }
  const kvHtml=(k,htmlValue)=>'<div class="kv"><span class="k">'+esc(k)+'</span><span class="v">'+htmlValue+'</span></div>';
  h+='<div style="margin-top:14px">'
    +kvHtml('القيمة الإجمالية',money(b.gross))
    +(num(b.retention)?kvHtml('احتجاز ضمان'+(num(b.retentionPct)?' ('+fmtPct(b.retentionPct)+'%)':''),'− '+money(b.retention)):'')
    +(num(b.penalty)?kvHtml('غرامة تأخير','− '+money(b.penalty)):'')
    +(num(b.materialsDeduction)?kvHtml('حجز توريدات / خامات','− '+money(b.materialsDeduction)):'')
    +(num(b.taxWithheld)?kvHtml('ضرائب مخصومة','− '+money(b.taxWithheld)):'')
    +(num(b.vat)?kvHtml('ضريبة قيمة مضافة','+ '+money(b.vat)):'')
    +kvHtml('الصافي المستحق','<b>'+money(b.net)+'</b>')
    +kvHtml('المدفوع من السندات',money(billingPaid(b)))
    +kvHtml('المتبقي','<b>'+money(billingRemaining(b))+'</b>')
    +'</div>';
  h+='<div style="margin-top:14px">'+kvHtml('مرحلة الاعتماد (متابعة فقط)',
      billingApprovalBadge(b))
    +(b.boqItemId?kvHtml('بند المقايسة للمصروف',esc(boqItemName(b.boqItemId,b.projectId))):'')
    +'</div>';
  if(Array.isArray(b.approvalHistory)&&b.approvalHistory.length)
    h+='<h3 style="margin:16px 0 8px">سجل مراحل الاعتماد</h3>'
      +b.approvalHistory.slice().reverse().map(x=>'<div class="hint">'
        +esc(((L().BILLING_APPROVAL_STATUS)||{})[x.to]||x.to)+' — '
        +esc(x.by||'')+' · '+esc(String(x.at||'').slice(0,16).replace('T',' '))
        +(x.note?' · '+esc(x.note):'')+'</div>').join('');
  h+=attachmentsHtml('billing',b.id,'مرفقات المستخلص');
  modal('<h2>تفاصيل المستخلص</h2>'+h
    +'<div class="actions" style="margin-top:20px"><button class="btn gray" data-act="close-modal">اقفل</button></div>');
}

/* ---------- ترحيل فعلي (v11): اختيار الحساب ثم سند حقيقي ----------
   بلغة بسيطة لغير المحاسب؛ القيد المحاسبي بيظهر في وضع المحاسب بس. */
function postedTxFor(type,id,periodKey){
  if(typeof L().activePostingTx!=='function') return null;
  try{ return L().activePostingTx(S,type,id,periodKey); }catch(e){ return null; }
}
function pickAccountModal(title,bodyHtml,defaultAccountId){
  return new Promise(resolve=>{
    const root=$('#modal-root');
    const accs=accounts().filter(a=>a.active!==false);
    root.innerHTML='<div class="modal-back"><div class="modal"><h2>'+esc(title)+'</h2>'
      +'<div class="confirm-sentence">'+bodyHtml+'</div>'
      +'<div class="field" style="margin-top:16px"><label>الفلوس هتتحرك على حساب إيه؟</label>'
      +'<select id="post-account">'
      +options(accs,defaultAccountId||(accs[0]&&accs[0].id),
        a=>a.name+' — معاك فيه '+moneyPlain(accountBalance(a.id)),'— اختار الحساب —')
      +'</select></div>'
      +'<div class="field"><label>تاريخ الترحيل</label>'
      +'<input id="post-date" type="date" value="'+todayISO()+'"></div>'
      +'<div class="actions" style="margin-top:22px">'
      +'<button class="btn" id="post-yes">أيوه، رحّل دلوقتي</button>'
      +'<button class="btn gray" id="post-no">لأ، ارجع</button></div></div></div>';
    const done=v=>{ root.innerHTML=''; resolve(v); };
    $('#post-yes',root).addEventListener('click',()=>{
      const accountId=$('#post-account',root).value;
      if(!accountId){ toast('اختار الخزينة / البنك الأول','error'); return; }
      done({accountId:accountId,date:$('#post-date',root).value||todayISO()});
    });
    $('#post-no',root).addEventListener('click',()=>done(null));
    $('.modal-back',root).addEventListener('click',e=>{
      if(e.target.classList.contains('modal-back')) done(null);
    });
  });
}
async function postCheckFlow(id){
  const x=checks().find(c=>c.id===id);
  if(!x) return;
  const isIn=x.direction==='in';
  const pick=await pickAccountModal(isIn?'تحصيل وترحيل الشيك':'صرف وترحيل الشيك',
    (isIn?'هتستلم <b>':'هتدفع <b>')+money(x.amount)+'</b> قيمة شيك رقم <b>'+esc(x.checkNo||'')+'</b>'
    +(x.partyId?(isIn?' من ':' لـ')+esc(partyName(x.partyId)):'')
    +'<br>الفلوس هتتحرك فعلًا في الحساب اللي تختاره، ورصيد الجهة وكشفها هيتحدثوا على طول.',
    x.accountId);
  if(!pick) return;
  const r=await save('postCheck',{id:id,accountId:pick.accountId,date:pick.date},
    'اترحّل الشيك ✓ سند '+(isIn?'قبض':'صرف'));
  if(r) render();
}
async function postLaborFlow(id){
  const r0=laborRows().find(x=>x.id===id);
  if(!r0) return;
  const net=(typeof L().laborNet==='function')?num(L().laborNet(r0,S))
    :num(r0.workers)*num(r0.dailyWage)-num(r0.advances);
  const pick=await pickAccountModal('اعتماد ودفع يومية العمال',
    'هتدفع <b>'+money(net)+'</b> صافي يومية '+fmtDateShort(r0.date)
    +(r0.projectId?' لمشروع <b>'+esc(projectName(r0.projectId))+'</b>':'')
    +' ('+fmtCount(r0.workers)+' عامل × '+moneyPlain(r0.dailyWage)
    +((Math.max(num(r0.advances),typeof L().laborDeductionPiasters==='function'?L().laborDeductionPiasters(S,r0)/100:0)>0)?' − سلف / خصم عهدة '+moneyPlain(Math.max(num(r0.advances),typeof L().laborDeductionPiasters==='function'?L().laborDeductionPiasters(S,r0)/100:0)):'')+')'
    +'<br>هيتخصم من الحساب اللي تختاره ويتسجل مصروف أجور على المشروع.');
  if(!pick) return;
  const r=await save('postLabor',{id:id,accountId:pick.accountId,date:pick.date},
    'اترحّلت اليومية واتدفعت ✓');
  if(r) render();
}
async function postRecurringFlow(id){
  const x=recurring().find(r=>r.id===id);
  if(!x) return;
  const info=(typeof L().recurringDueInfo==='function')?L().recurringDueInfo(S,x,todayISO()):null;
  const dueAmount=info&&info.amountDue!=null?num(info.amountDue):num(x.amount);
  const pick=await pickAccountModal('ترحيل المصروف المتكرر',
    'هتدفع <b>'+money(dueAmount)+'</b> قيمة «'+esc(x.name)+'»'
    +(info&&info.count>1?' عن '+fmtCount(info.count)+' شهور مستحقة ('+esc((info.periodKeys||[]).join('، '))+')'
      :' عن شهر '+((info&&info.periodKey)||thisMonth()))
    +(x.projectId?' على مشروع <b>'+esc(projectName(x.projectId))+'</b>':' (مصروف عام)')
    +'<br>هيتسجل سند صرف فعلي، ومش هيتكرر لنفس الشهر تاني.');
  if(!pick) return;
  const r=await save('postRecurring',{id:id,accountId:pick.accountId,date:pick.date},
    'اترحّل المصروف ✓');
  if(r) render();
}

/* ---------- 8) الشيكات ---------- */
function checkBillingOptions(direction,partyId,projectId,selectedId){
  const rows=billings().filter(b=>{
    if(b.id===selectedId) return true;
    if(!partyId||b.partyId!==partyId) return false;
    if(direction==='in'&&b.kind!=='client_cert') return false;
    if(direction!=='in'&&b.kind==='client_cert') return false;
    if(projectId&&b.projectId&&b.projectId!==projectId) return false;
    return !isArchived(b)&&b.status!=='rejected'&&billingRemaining(b)>0.005;
  }).sort((a,b)=>String(a.dueDate||a.date||'').localeCompare(String(b.dueDate||b.date||'')));
  return options(rows,selectedId||'',b=>
    (BILLING_KINDS[b.kind]||'مستحق')+' '+(b.number||'بدون رقم')
    +(b.projectId?' · '+projectName(b.projectId):'')
    +' — متبقي '+moneyPlain(billingRemaining(b)),
    partyId?'— من غير ربط بمستخلص / فاتورة —':'— اختار الجهة الأول عشان تظهر مستحقاتها —');
}
function checkLinkedBilling(x){
  const id=x&&(x.billingId||x.linkedBillingId);
  return id?billings().find(b=>b.id===id)||null:null;
}
function checkBillingLabel(b){
  return b?((BILLING_KINDS[b.kind]||'مستحق')+' '+(b.number||'بدون رقم')):'';
}
VIEWS.checks=function(params){
  const c=editItem.check||{};
  const filter=params.filter||'all';
  const rows=checks().filter(x=>filter==='all'||x.direction===filter)
    .slice().sort((a,b)=>String(a.dueDate).localeCompare(String(b.dueDate)));
  const formOpen=isListFormOpen('checks',!!c.id);
  const linkedBilling=checkLinkedBilling(c);
  const listHeadHtml='<div class="tabs">'
    +[['all','كل الشيكات'],['in','شيكات واردة (ليا)'],['out','شيكات صادرة (عليا)']]
      .map(t=>'<button class="tab'+(filter===t[0]?' active':'')+'" data-act="check-tab" data-filter="'+esc(t[0])+'">'+esc(t[1])+'</button>').join('')
    +'</div>'
    +exportToolbarHtml(['checks'],{section:'checks'})
    +listAddButton('checks','إضافة شيك جديد','checks','check-form',!!c.id);
  const formHtml='<form id="check-form" class="card"><h2>'+(c.id?'تعديل شيك':'إضافة شيك')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(c.id||'')+'"><div class="form-grid">'
    +field('الشيك ده',sel('direction',options(
        [{id:'in',name:'وارد — هستلم فلوسه'},{id:'out',name:'صادر — هدفع فلوسه'}],c.direction||'in')))
    +field('رقم الشيك',inp('checkNo',c.checkNo,'text','required'))
    +field('البنك',inp('bankName',c.bankName))
    +field('الجهة',sel('partyId',options(partiesForProjectUi(c.projectId,c.partyId,false),c.partyId,p=>partyOptionLabel(p),'— اختار الجهة —')))
    +field('المشروع',sel('projectId',options(projectsForAlloc(c.partyId,c.projectId,false),c.projectId,null,'— من غير مشروع —')))
    +field('المبلغ (جنيه)',inp('amount',c.amount,'number','step="0.01" min="0" required'))
    +field('تاريخ الإصدار',inp('issueDate',c.issueDate||todayISO(),'date'))
    +field('تاريخ الاستحقاق',inp('dueDate',c.dueDate,'date','required'),'اليوم اللي يتصرف فيه')
    +field('الحالة',sel('status',options(['pending','deposited','under_collection','bounced','cancelled'].concat(c.status==='cleared'?['cleared']:[]).map(id=>({id:id,name:CHECK_STATUS[id]})),c.status||'pending')),'التحصيل / الصرف الفعلي من زر «تحصيل وترحيل» أو «صرف وترحيل» عشان الفلوس تتحرك')
    +field('حساب الإيداع / الصرف',sel('accountId',options(accounts(),c.accountId,null,'— لسه ما اتحددش —')))
    +field('مرتبط بمستخلص / فاتورة؟ (اختياري)',
      sel('billingId',checkBillingOptions(c.direction||'in',c.partyId,c.projectId,
        c.billingId||c.linkedBillingId||'')),
      'القائمة بتاعة الجهة المختارة بس. الربط بيخلي الالتزام يتحسب مرة واحدة: المستخلص / الفاتورة والشيك المرتبط بيه مش بيتجمعوا مرتين في الالتزامات')
    +'</div>'
    +'<div id="check-link-note" class="alert '+(linkedBilling?'green':'amber')+'" style="margin-top:16px">'
    +icon(linkedBilling?'check':'alert')+'<span>'
    +(linkedBilling
      ? 'الشيك ده مرتبط بـ<b>'+esc(checkBillingLabel(linkedBilling))+'</b> — الالتزام هيتحسب مرة واحدة، ومش هيتجمع المستحق والشيك المرتبط بيه مرتين في الالتزامات.'
      : 'لو الشيك ده سداد لمستخلص أو فاتورة موجودة، اربطه بيها من القائمة عشان الالتزام ما يتحسبش مرتين.')
    +'</span></div>'
    +'<div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ الشيك</button>'
    +(c.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>'
    +(c.id?'<div class="card">'+attachmentsHtml('check',c.id,'مرفقات الشيك (صورة الشيك / إشعار البنك)')+'</div>':'');
  let h=listHeadHtml+'<div class="card"><h2>الشيكات</h2>';
  if(!rows.length) h+=emptyState('لسه مفيش شيكات');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>النوع</th><th>رقم الشيك</th><th>البنك</th>'
      +'<th>الجهة</th><th>المشروع</th><th>المستحق المرتبط</th><th class="amt">المبلغ</th><th>الاستحقاق</th><th>الحالة</th><th>تغيير الحالة</th><th></th></tr></thead><tbody>';
    rows.forEach(x=>{
      const late=checkIsOpen(x)&&x.dueDate&&x.dueDate<todayISO();
      const posted=postedTxFor('check',x.id);
      const canPost=!posted&&x.status!=='bounced'&&x.status!=='cancelled';
      const linked=checkLinkedBilling(x);
      h+='<tr><td>'+statusBadge(x.direction==='in'?'وارد':'صادر',x.direction==='in'?'green':'red')+'</td>'
        +'<td class="num">'+esc(x.checkNo||'—')+'</td><td>'+esc(x.bankName||'—')+'</td>'
        +'<td><b>'+esc(partyName(x.partyId))+'</b></td><td>'+esc(x.projectId?projectName(x.projectId):'—')+'</td>'
        +'<td>'+(linked?'<b>'+esc(checkBillingLabel(linked))+'</b><div class="meta">الالتزام يتحسب مرة واحدة — مش مرتين</div>'
          :'<span class="muted">مش مرتبط</span>')+'</td>'
        +'<td class="amt '+(x.direction==='in'?'in':'out')+'">'+fmt(x.amount)+'</td>'
        +'<td>'+fmtDateShort(x.dueDate)+(late?' '+statusBadge('فات ميعاده','red'):'')+'</td>'
        +'<td>'+statusBadge(CHECK_STATUS[x.status]||x.status,
            x.status==='cleared'?'green':x.status==='bounced'?'red':x.status==='deposited'?'blue':'amber')
        +(posted?' '+statusBadge('اترحّل ✓ '+(posted.voucherNo||''),'green')
          :x.status==='cleared'?' '+statusBadge('اتصرف من غير ترحيل','amber'):'')+'</td>'
        +'<td><select data-check-status="'+esc(x.id)+'" style="padding:8px;border:2px solid var(--line);border-radius:10px">'
        +options(['pending','deposited','under_collection','cleared','bounced','cancelled'].map(id=>({id:id,name:CHECK_STATUS[id]})),x.status)+'</select></td>'
        +'<td><div class="actions" style="margin:0">'
        +(canPost?'<button class="btn small-btn" data-act="post-check" data-id="'+esc(x.id)+'">'
          +(x.direction==='in'?'تحصيل وترحيل':'صرف وترحيل')+'</button>':'')
        +'<button class="btn gray small-btn" data-act="edit" data-what="check" data-id="'+esc(x.id)+'">تعديل</button>'
        +'</div></td></tr>';
    });
    h+='</tbody></table></div>';
  }
  return h+'</div>'+(formOpen?'<div style="margin-top:24px">'+formHtml+'</div>':'');
};
AFTER.checks=function(){
  bindScopeFilter(); bindPartyProjectFilter($('#check-form'));
  const f=$('#check-form');
  if(f){
    const refreshLinked=()=>{
      const bSel=f.querySelector('select[name="billingId"]');
      if(!bSel) return;
      const cur=bSel.value;
      bSel.innerHTML=checkBillingOptions(f.direction.value,f.partyId.value,
        f.projectId.value,cur);
      bSel.value=$$('option',bSel).some(o=>o.value===cur)?cur:'';
      const note=$('#check-link-note',f);
      const linked=bSel.value?billings().find(b=>b.id===bSel.value):null;
      if(note){
        note.className='alert '+(linked?'green':'amber');
        note.innerHTML=icon(linked?'check':'alert')+'<span>'
          +(linked?'الشيك ده مرتبط بـ<b>'+esc(checkBillingLabel(linked))
            +'</b> — الالتزام هيتحسب مرة واحدة، ومش هيتجمع المستحق والشيك المرتبط بيه مرتين في الالتزامات.'
            :'لو الشيك ده سداد لمستخلص أو فاتورة موجودة، اربطه بيها من القائمة عشان الالتزام ما يتحسبش مرتين.')
          +'</span>';
      }
    };
    ['direction','partyId','projectId','billingId'].forEach(name=>{
      if(f[name]) f[name].addEventListener('change',refreshLinked);
    });
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      const fd=new FormData(f);
      const prev=checks().find(x=>x.id===fd.get('id'))||{};
      const billingId=fd.get('billingId')||null;
      const item=Object.assign({},prev,{ id:fd.get('id')||uid('chk'), direction:fd.get('direction'),
        checkNo:fd.get('checkNo').toString().trim(), bankName:fd.get('bankName').toString().trim(),
        partyId:fd.get('partyId')||null, projectId:fd.get('projectId')||null,
        billingId:billingId, linkedBillingId:billingId,
        amount:num(fd.get('amount')), issueDate:fd.get('issueDate'), dueDate:fd.get('dueDate'),
        status:fd.get('status'), accountId:fd.get('accountId')||null });
      if(!item.checkNo) return fieldError(f,'[name="checkNo"]','حقل «رقم الشيك» مطلوب — اكتبه الأول');
      if(!(item.amount>0)) return fieldError(f,'[name="amount"]','حقل «المبلغ» لازم يكون أكبر من صفر');
      if(!item.issueDate) return fieldError(f,'[name="issueDate"]','حقل «تاريخ الإصدار» مطلوب — اختاره');
      if(!item.dueDate) return fieldError(f,'[name="dueDate"]','حقل «تاريخ الاستحقاق» مطلوب — اختار اليوم اللي يتصرف فيه');
      if(item.billingId&&!item.partyId)
        return fieldError(f,'[name="partyId"]','حقل «الجهة» مطلوب عشان الشيك مرتبط بمستخلص / فاتورة');
      if(await save('saveCheck',{item:item},'اتحفظ الشيك')){ editItem={}; render(); }
    });
  }
  $$('[data-check-status]').forEach(selEl=>selEl.addEventListener('change',async ()=>{
    const id=selEl.getAttribute('data-check-status');
    if(selEl.value==='cleared'){ await postCheckFlow(id); render(); return; }
    const r=await save('checkStatus',{id:id,status:selEl.value},'اتغيّرت حالة الشيك');
    if(r) render(); else render();
  }));
};

/* ---------- 9) مواعيد ومتأخرات ---------- */
VIEWS.dues=function(params){
  params=params||{};
  const scope={projectId:params.fProject||'',partyId:params.fParty||''};
  const inScope=o=>(!scope.projectId||o.projectId===scope.projectId)
    &&(!scope.partyId||o.partyId===scope.partyId);
  const od=overdueClients().filter(inScope);
  const obs=obligations().filter(inScope);
  const ag=aging();
  const maxAg=Math.max.apply(null,ag.map(b=>num(b.amount)).concat([1]));
  let h='<div class="grid grid-4">'
    +'<div class="stat-mini green"><div class="label">أقدر أصرف خلال أسبوع</div><div class="value">'+money(canSpend(7))+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">أقدر أصرف خلال 30 يوم</div><div class="value">'+money(canSpend(30))+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">أقدر أصرف خلال 90 يوم</div><div class="value">'+money(canSpend(90))+'</div></div>'
    +'<div class="stat-mini red"><div class="label">إجمالي اللي عليا</div><div class="value">'+money(totalIOwe())+'</div></div></div>'
    +weeklyDigestHtml()
    +dueAlertsHtml(scope)
    +'<div class="card" style="margin-top:22px"><h2>عملاء متأخرين عليك</h2>';
  if(!od.length) h+='<div class="alert green">'+icon('check')+'<span>مفيش عملاء متأخرين — كله ماشي في ميعاده 🎉</span></div>';
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>العميل</th><th class="amt">المبلغ المتأخر</th>'
      +'<th>كان المفروض يدفع</th><th>متأخر من</th><th></th></tr></thead><tbody>';
    od.forEach(o=>{
      h+='<tr><td><b>'+esc(o.party)+'</b></td><td class="amt out">'+fmt(o.amount)+'</td>'
        +'<td>'+fmtDate(o.dueDate)+'</td><td>'+statusBadge(fmtCount(o.daysLate)+' يوم','red')+'</td>'
        +'<td>'+(o.partyId?'<button class="btn blue small-btn" data-act="nav" data-view="party" data-id="'+esc(o.partyId)+'">كشف حسابه</button>':'')+'</td></tr>';
    });
    h+='<tr class="total"><td>الإجمالي المتأخر</td><td class="amt out">'
      +fmt(od.reduce((s,o)=>s+num(o.amount),0))+'</td><td colspan="3"></td></tr></tbody></table></div>';
  }
  h+='</div><div class="card"><h2>أعمار الديون — فلوسك عند العملاء بقالها قد إيه</h2>';
  ag.forEach(b=>{
    const pct=Math.round(num(b.amount)/maxAg*100);
    h+='<div class="progress-line" style="margin-bottom:12px"><span style="min-width:210px">'+esc(b.label)
      +(b.count?' ('+fmtCount(b.count)+')':'')+'</span>'
      +'<div class="progress '+(num(b.amount)>0&&/90|61/.test(b.label)?'red':/31/.test(b.label)?'amber':'')+'">'
      +'<div style="width:'+pct+'%"></div></div><b>'+money(b.amount)+'</b></div>';
  });
  h+='</div><div class="card"><h2>اللي عليك ومواعيد سداده</h2>';
  if(!obs.length) h+='<div class="alert green">'+icon('check')+'<span>مفيش حاجة عليك دلوقتي 🎉</span></div>';
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>إيه ده؟</th><th>لـ مين؟</th>'
      +'<th class="amt">المبلغ</th><th>ميعاد السداد</th><th>الحالة</th></tr></thead><tbody>';
    obs.forEach(o=>{
      const late=o.dueDate&&o.dueDate<todayISO();
      const soon=o.dueDate&&!late&&daysBetween(todayISO(),o.dueDate)<=7;
      h+='<tr><td>'+esc(o.label)+'</td><td><b>'+esc(o.party)+'</b></td>'
        +'<td class="amt out">'+fmt(o.amount)+'</td><td>'+fmtDate(o.dueDate)+'</td>'
        +'<td>'+(late?statusBadge('متأخر '+fmtCount(o.daysLate)+' يوم','red')
                 :soon?statusBadge('قرب — خلال أسبوع','amber'):statusBadge('لسه بدري','green'))+'</td></tr>';
    });
    h+='<tr class="total"><td colspan="2">الإجمالي</td><td class="amt out">'
      +fmt(obs.reduce((s,o)=>s+num(o.amount),0))+'</td><td colspan="2"></td></tr></tbody></table></div>';
  }
  const deliveryRows=(typeof L().projectDeliveryAlerts==='function'&&can('projects','view'))
    ? L().projectDeliveryAlerts(S,todayISO()).filter(d=>!scope.projectId||d.projectId===scope.projectId)
    : [];
  h+='<div class="card"><h2>مواعيد تسليم المشاريع</h2>';
  if(!deliveryRows.length)
    h+='<div class="alert green">'+icon('check')+'<span>مفيش مشروع ميعاد تسليمه قرب أو فات في فترة التنبيه 🎉</span></div>';
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>المشروع</th><th>ميعاد التسليم</th>'
      +'<th>الحالة</th><th></th></tr></thead><tbody>';
    deliveryRows.forEach(d=>{
      h+='<tr><td><b>'+esc(d.projectName)+'</b></td><td>'+fmtDate(d.endDate)+'</td>'
        +'<td>'+(d.status==='overdue'?statusBadge('فات من '+fmtCount(d.daysLate)+' يوم','red')
          :d.status==='today'?statusBadge('التسليم النهاردة','red')
          :statusBadge('باقي '+fmtCount(d.daysLeft)+' يوم','amber'))+'</td>'
        +'<td><button class="btn blue small-btn" data-act="nav" data-view="project" data-id="'
        +esc(d.projectId)+'">افتح المشروع</button></td></tr>';
    });
    h+='</tbody></table></div>';
  }
  h+='</div>';
  const rec=recurring().filter(r=>r.active!==false);
  if(rec.length){
    h+='<div class="card"><h2>مصروفات ثابتة كل شهر</h2><div class="table-wrap"><table>'
      +'<thead><tr><th>البند</th><th class="amt">المبلغ</th><th>يوم الاستحقاق</th></tr></thead><tbody>'
      +rec.map(r=>'<tr><td><b>'+esc(r.name)+'</b></td><td class="amt out">'+fmt(r.amount)+'</td>'
        +'<td>يوم '+fmtCount(r.dayOfMonth)+' من كل شهر</td></tr>').join('')
      +'<tr class="total"><td>الإجمالي الشهري</td><td class="amt out">'
      +fmt(rec.reduce((s,r)=>s+num(r.amount),0))+'</td><td></td></tr></tbody></table></div></div>';
  }
  return h+'</div>';
};

AFTER.dues=function(){ bindScopeFilter(); };

/* ---------- 10) تقارير ---------- */
VIEWS.reports=function(params){
  const period=params.period||'month';
  const key=params.key||(period==='day'?todayISO():period==='month'?thisMonth():thisYear());
  const scope={projectId:params.fProject||'',partyId:params.fParty||''};
  const scoped=!!(scope.projectId||scope.partyId);
  const t=scoped&&typeof L().scopedTxTotals==='function'
    ? L().scopedTxTotals(S,Object.assign({periodKey:key},scope))
    : totalsByPeriod(period,key);
  const today=totalsByPeriod('day',todayISO());
  const byMethod=t.byMethod||totalsByPeriod(period,key).byMethod||{};
  const periodLabel={day:'اليوم',month:'الشهر',year:'السنة'}[period];
  let h='<div class="card"><h2>ملخص اليوم — '+fmtDate(todayISO())+'</h2>'
    +'<div class="grid grid-3">'
    +'<div class="stat-mini green"><div class="label">دخل النهاردة</div><div class="value">'+money(today.in)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">طلع النهاردة</div><div class="value">'+money(today.out)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">الصافي</div><div class="value">'+money(today.net)+'</div></div></div></div>'
    +'<div class="card">'+printHead('تقرير '+periodLabel+' — '+key)
    +'<div class="sec-head"><div class="grow"><h2>تقرير داخل وخارج</h2>'
    +'<div class="sub">اختار الفترة وشوف الفلوس اللي دخلت وطلعت</div></div>'
    +printButtonHtml('reports','طباعة التقرير','')
    +(canExport('reports')?'<button class="btn white no-print" data-act="report-csv" data-period="'+esc(period)+'" data-key="'+esc(key)+'">'+icon('download')+' تنزيل CSV</button>':'')+'</div>'
    +'<div class="tabs no-print">'
    +[['day','يومي'],['month','شهري'],['year','سنوي']].map(p=>
      '<button class="tab'+(period===p[0]?' active':'')+'" data-act="report-period" data-period="'+esc(p[0])+'">'+esc(p[1])+'</button>').join('')
    +'</div><div class="filter-bar no-print"><div class="field"><label>'
    +(period==='day'?'اليوم':period==='month'?'الشهر':'السنة')+'</label>'
    +(period==='day'?'<input type="date" id="report-key" value="'+esc(key)+'">'
      :period==='month'?'<input type="month" id="report-key" value="'+esc(key)+'">'
      :'<input type="number" id="report-key" value="'+esc(key)+'" min="2000" max="2100">')
    +'</div><button class="btn" data-act="report-go">اعرض</button></div>'
    +scopeFilterHtml(params)
    +'<div class="grid grid-3">'
    +'<div class="stat-mini green"><div class="label">إجمالي الداخل</div><div class="value">'+money(t.in)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">إجمالي الخارج</div><div class="value">'+money(t.out)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">الصافي</div><div class="value">'+money(t.net)+'</div></div></div>';
  const methods=scoped?[]:Object.keys(byMethod);
  if(methods.length){
    h+='<h3 style="margin-top:24px">حسب طريقة الدفع</h3><div class="table-wrap"><table>'
      +'<thead><tr><th>طريقة الدفع</th><th class="amt">داخل</th><th class="amt">خارج</th><th class="amt">الصافي</th></tr></thead><tbody>'
      +methods.map(m=>'<tr><td><b>'+esc(m)+'</b></td><td class="amt in">'+fmt(byMethod[m].in)+'</td>'
        +'<td class="amt out">'+fmt(byMethod[m].out)+'</td>'
        +'<td class="amt"><b>'+fmt(num(byMethod[m].in)-num(byMethod[m].out))+'</b></td></tr>').join('')
      +'</tbody></table></div>';
  }
  const rows=allTxs().filter(x=>String(x.date||'').startsWith(key)
      &&(!scoped||(typeof L().txMatchesScope==='function'
        ? L().txMatchesScope(x,scope) : true)))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  h+='<h3 style="margin-top:24px">حركات الفترة ('+fmtCount(rows.length)+')</h3>';
  if(!rows.length) h+=emptyState('مفيش حركات في الفترة دي');
  else h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>النوع</th>'
    +'<th>البيان</th><th>المسؤول</th><th class="amt">المبلغ</th><th></th></tr></thead><tbody>'
    +rows.map(x=>{
      const isIn=x.kind==='receipt'||x.kind==='owner_in';
      const kindLabel={receipt:'قبض',payment:'صرف',transfer:'تحويل',owner_in:'صاحب الشركة حط',owner_out:'صاحب الشركة أخد'}[x.kind]||x.kind;
      return '<tr'+(x.cancelled?' class="cancelled"':'')+'><td>'+fmtDateShort(x.date)+'</td>'
        +'<td>'+esc(x.voucherNo||'—')+'</td>'
        +'<td>'+statusBadge(kindLabel,x.kind==='transfer'?'blue':isIn?'green':'red')+'</td>'
        +'<td>'+esc(txWhat(x).title)+(x.description?' — '+esc(x.description):'')+'</td>'
        +'<td>'+esc(x.responsible||'—')+'</td>'
        +'<td class="amt '+(isIn?'in':'out')+'">'+fmt(txTotal(x))+'</td>'
        +'<td style="white-space:nowrap">'+(!x.cancelled
          ? '<button class="btn blue small-btn no-print" data-act="edit-movement" data-id="'+esc(x.id)+'">فتح وتعديل</button> '
            +'<button class="btn white small-btn no-print" data-act="cancel-tx" data-id="'+esc(x.id)+'">إلغاء العملية</button>'
          : 'ملغية')+'</td></tr>';
    }).join('')+'</tbody></table></div>';
  return h+'</div>';
};

AFTER.reports=function(){ bindScopeFilter(); };

/* ---------- 11) شيتات الخزينة والبنوك ---------- */
const DENOMS=[['200','200 جنيه'],['100','100 جنيه'],['50','50 جنيه'],['20','20 جنيه'],['10','10 جنيه'],['5','5 جنيه'],['coins','فكة (المبلغ كله)']];
VIEWS.treasury=function(params){
  const tab=params.tab||'balances';
  const tabs=[['balances','أرصدة الشركة'],['movement','حركة البنوك'],['bankstatement','كشف حساب بنك / خزينة / محفظة'],
              ['journal','يومية الخزينة'],['count','عدّ فئات الخزينة']];
  let h='<div class="tabs no-print">'+tabs.map(t=>
    '<button class="tab'+(tab===t[0]?' active':'')+'" data-act="tab" data-tab="'+esc(t[0])+'">'+esc(t[1])+'</button>').join('')+'</div>';

  if(tab==='balances'){
    const list=accounts();
    h+='<div class="card">'+printHead('أرصدة الشركة')+'<h2>أرصدة الشركة — فلوسك فين؟</h2>';
    if(!list.length) h+=emptyState('لسه مفيش حسابات');
    else h+='<div class="table-wrap"><table><thead><tr><th>الحساب</th><th>النوع</th><th>رقم الحساب</th>'
      +'<th>المسؤول</th><th class="amt">الرصيد</th><th></th></tr></thead><tbody>'
      +list.map(a=>'<tr><td><b>'+esc(a.name)+'</b>'+(a.active===false?' '+statusBadge('موقوف','gray'):'')+'</td>'
        +'<td>'+esc(accountKindLabel(a))+'</td><td class="num">'+esc(a.accountNo||'—')+'</td>'
        +'<td>'+esc(a.responsible||'—')+'</td>'
        +'<td class="amt '+(accountBalance(a.id)<0?'out':'in')+'"><b>'+fmt(accountBalance(a.id))+'</b></td>'
        +'<td><button class="btn blue small-btn no-print" data-act="nav" data-view="account" data-id="'+esc(a.id)+'">كشف حساب</button></td></tr>').join('')
      +'<tr class="total"><td colspan="4">إجمالي اللي معاك (خزن + بنوك + محافظ)</td><td class="amt">'+fmt(totalCash())+'</td><td></td></tr>'
      +'</tbody></table></div>'
      +'<div class="actions no-print">'+printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</div>';
    return h+'</div>';
  }

  if(tab==='movement'){
    const mode=params.mode||'day';
    const key=params.key||(mode==='day'?todayISO():thisMonth());
    const rows=bankMovement(mode,key);
    h+='<div class="card">'+printHead('حركة البنوك والخزن — '+key)
      +'<h2>حركة البنوك والخزن '+(mode==='day'?'اليومية':'الشهرية')+'</h2>'
      +'<div class="tabs no-print">'
      +'<button class="tab'+(mode==='day'?' active':'')+'" data-act="movement-mode" data-mode="day">بالاليوم</button>'
      +'<button class="tab'+(mode==='month'?' active':'')+'" data-act="movement-mode" data-mode="month">بالشهر</button></div>'
      +'<div class="filter-bar no-print"><div class="field"><label>'+(mode==='day'?'اليوم':'الشهر')+'</label>'
      +(mode==='day'?'<input type="date" id="movement-key" value="'+esc(key)+'">'
                    :'<input type="month" id="movement-key" value="'+esc(key)+'">')
      +'</div><button class="btn" data-act="movement-go">اعرض</button>'
      +printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</div>';
    if(!rows.length) h+=emptyState('لسه مفيش حسابات');
    else h+='<div class="table-wrap"><table><thead><tr><th>الحساب</th><th>رقم الحساب</th>'
      +'<th class="amt">داخل</th><th class="amt">خارج</th><th class="amt">الرصيد الحالي</th></tr></thead><tbody>'
      +rows.map(r=>'<tr><td><b>'+esc(r.account.name||'—')+'</b>'+(isEgpAcc(r.account)?'':' <span class="badge gray">'+esc(accCur(r.account))+'</span>')+'</td>'
        +'<td class="num">'+esc(r.account.accountNo||'—')+'</td>'
        +'<td class="amt in">'+fmt(r.in)+'</td><td class="amt out">'+fmt(r.out)+'</td>'
        +'<td class="amt"><b>'+fmt(r.balance)+'</b></td></tr>').join('')
      +'<tr class="total"><td colspan="2">إجمالي حسابات الجنيه بس</td>'
      +'<td class="amt in">'+fmt(rows.filter(r=>isEgpAcc(r.account)).reduce((s,r)=>s+num(r.in),0))+'</td>'
      +'<td class="amt out">'+fmt(rows.filter(r=>isEgpAcc(r.account)).reduce((s,r)=>s+num(r.out),0))+'</td>'
      +'<td class="amt">'+fmt(rows.filter(r=>isEgpAcc(r.account)&&r.account.type!=='check').reduce((s,r)=>s+num(r.balance),0))+'</td></tr>'
      +'</tbody></table></div>';
    return h+'</div>';
  }

  if(tab==='bankstatement'){
    const banks=accounts();
    const accId=params.accountId||(banks[0]&&banks[0].id)||'';
    const acc=accountById(accId);
    h+='<div class="card"><h2>كشف حساب بنك / خزينة</h2>'
      +'<div class="filter-bar no-print"><div class="field" style="min-width:320px"><label>اختار الحساب</label>'
      +'<select id="bank-statement-account">'
      +options(banks,accId,a=>a.name+(a.accountNo?' — حساب رقم '+a.accountNo:''),'— اختار حساب —')
      +'</select></div></div>';
    if(acc) h+='<div class="kv"><span class="k">الحساب</span><span class="v">'+esc(acc.name)+'</span></div>'
      +'<div class="kv"><span class="k">رقم الحساب</span><span class="v num">'+esc(acc.accountNo||'—')+'</span></div>'
      +'<div class="kv"><span class="k">البنك / النوع</span><span class="v">'+esc(accountKindLabel(acc))+'</span></div>'
      +'<div style="height:14px"></div>'+accountStatementHTML(acc,params);
    else h+=emptyState('اختار حساب الأول');
    return h+'</div>';
  }

  if(tab==='journal'){
    const date=params.date||todayISO();
    const cashAccs=accounts().filter(a=>a.type==='cash');
    const accId=params.accountId||(cashAccs[0]&&cashAccs[0].id)||(accounts()[0]&&accounts()[0].id)||'';
    const acc=accountById(accId);
    h+='<div class="card">'+printHead('يومية خزينة — '+(acc?acc.name:'')+' — '+date)
      +'<h2>يومية الخزينة</h2>'
      +'<div class="filter-bar no-print">'
      +'<div class="field" style="min-width:280px"><label>الخزينة</label><select id="journal-account">'
      +options(accounts(),accId,a=>a.name,'— اختار —')+'</select></div>'
      +'<div class="field"><label>اليوم</label><input type="date" id="journal-date" value="'+esc(date)+'"></div>'
      +'<button class="btn" data-act="journal-go">اعرض</button>'
      +printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</div>';
    if(!acc) return h+emptyState('لسه مفيش حسابات')+'</div>';
    const rows=(statementFor('account',acc.id).rows)||[];
    const before=rows.filter(r=>String(r.date)<date);
    const opening=before.length?num(before[before.length-1].balance):num(acc.openingBalance);
    const dayRows=rows.filter(r=>String(r.date)===date);
    const totIn=dayRows.reduce((s,r)=>s+num(r.in),0);
    const totOut=dayRows.reduce((s,r)=>s+num(r.out),0);
    const closing=opening+totIn-totOut;
    h+='<div class="grid grid-4">'
      +'<div class="stat-mini blue"><div class="label">رصيد أول اليوم</div><div class="value">'+money(opening)+'</div></div>'
      +'<div class="stat-mini green"><div class="label">توريد (داخل)</div><div class="value">'+money(totIn)+'</div></div>'
      +'<div class="stat-mini red"><div class="label">مصاريف (خارج)</div><div class="value">'+money(totOut)+'</div></div>'
      +'<div class="stat-mini amber"><div class="label">رصيد آخر اليوم</div><div class="value">'+money(closing)+'</div></div></div>'
      +'<div style="height:18px"></div>';
    if(!dayRows.length) h+=emptyState('مفيش حركة في اليوم ده');
    else h+='<div class="table-wrap"><table><thead><tr><th>رقم الإذن</th><th>البيان</th><th>المسؤول</th>'
      +'<th class="amt">داخل (DR)</th><th class="amt">خارج (CR)</th><th class="amt">الرصيد (Balance)</th></tr></thead><tbody>'
      +'<tr><td colspan="3"><b>رصيد أول اليوم</b></td><td class="amt">—</td><td class="amt">—</td>'
      +'<td class="amt"><b>'+fmt(opening)+'</b></td></tr>'
      +dayRows.map(r=>'<tr><td>'+esc(r.voucherNo||'—')+'</td><td>'+esc(r.description||'—')+'</td>'
        +'<td>'+esc(r.responsible||'—')+'</td>'
        +'<td class="amt in">'+(num(r.in)?fmt(r.in):'—')+'</td>'
        +'<td class="amt out">'+(num(r.out)?fmt(r.out):'—')+'</td>'
        +'<td class="amt"><b>'+fmt(r.balance)+'</b></td></tr>').join('')
      +'<tr class="total"><td colspan="3">رصيد آخر اليوم</td><td class="amt in">'+fmt(totIn)+'</td>'
      +'<td class="amt out">'+fmt(totOut)+'</td><td class="amt">'+fmt(closing)+'</td></tr>'
      +'</tbody></table></div>';
    return h+'</div>';
  }

  /* عدّ فئات الخزينة */
  const cc=editItem.cashCount||{};
  const cashAccs=accounts().filter(a=>a.active!==false||a.id===cc.accountId);
  const accId=params.accountId||cc.accountId||(cashAccs.find(a=>a.type==='cash')||cashAccs[0]||{}).id||'';
  const acc=accountById(accId);
  const book=acc?accountBalance(acc.id):0;
  h+='<form id="cash-count-form" class="card"><h2>'
    +(cc.id?'تعديل عدّ فئات الخزينة':'عدّ فئات الخزينة والمصروفات')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(cc.id||'')+'">'
    +'<p class="muted">عدّ الفلوس اللي في الخزينة فعلاً فئة فئة، والبرنامج هيقارنها برصيده في تاريخ العدّ ويقولك مطابق ولا عجز ولا زيادة. حفظ العدّ بيسجل الفرق للمقارنة بس ومش بيعمل سند تسوية لوحده.</p>'
    +'<div class="form-grid">'
    +field('الخزينة / الحساب','<select name="accountId" id="count-account">'
        +options(cashAccs,accId,a=>a.name+' — رصيد البرنامج '+moneyPlain(accountBalance(a.id)))+'</select>')
    +field('تاريخ العدّ',inp('date',cc.date||todayISO(),'date','required'))
    +'</div><div style="height:16px"></div><div class="denom-grid">'
    +DENOMS.map(d=>'<div class="denom"><div class="face">'+esc(d[1])+'</div>'
      +'<input type="number" min="0" step="'+(d[0]==='coins'?'0.01':'1')+'" name="den_'+esc(d[0])+'" data-denom="'+esc(d[0])+'" placeholder="0" value="'+esc((cc.denominations||{})[d[0]]||'')+'">'
      +'<div class="sub" data-denom-sub="'+esc(d[0])+'">'+(d[0]==='coins'?'اكتب مبلغ الفكة كله':'عدد الورق')+'</div></div>').join('')
    +'</div><div id="count-verdict"></div>'
    +'<div class="form-grid">'+field('ملحوظة',inp('note',cc.note||'','text','placeholder="مثال: عدّ نهاية اليوم — أمين الخزينة: ..."'))+'</div>'
    +'<div class="actions"><button class="btn big-btn" type="submit">'+icon('check')+' '
    +(cc.id?'حفظ تعديل العدّ':'حفظ العدّ والمقارنة')+'</button>'
    +(cc.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div>'
    +'</form>';
  const hist=cashCounts().slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  h+='<div class="card"><h2>عدّات سابقة</h2>';
  if(!hist.length) h+=emptyState('لسه ما عدّيتش الخزينة قبل كده');
  else h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الخزينة</th>'
    +'<th class="amt">رصيد البرنامج</th><th class="amt">اللي اتعدّ فعلاً</th><th class="amt">الفرق</th><th>النتيجة</th><th>ملحوظة</th></tr></thead><tbody>'
    +hist.map(c=>{
      const diff=num(c.diff);
      return '<tr><td>'+fmtDateShort(c.date)+'</td><td><b>'+esc(accountName(c.accountId))+'</b></td>'
        +'<td class="amt">'+fmt(c.bookBalance)+'</td><td class="amt">'+fmt(c.counted)+'</td>'
        +'<td class="amt '+(diff<0?'out':diff>0?'in':'')+'">'+fmt(diff)+'</td>'
        +'<td>'+(Math.abs(diff)<0.005?statusBadge('مطابق ✓','green')
                :diff<0?statusBadge('عجز','red'):statusBadge('زيادة','amber'))+'</td>'
        +'<td>'+esc(c.note||'—')+'</td></tr>';
    }).join('')+'</tbody></table></div>';
  return h+'</div>';
};
function countedTotal(form){
  let total=0; const denoms={};
  DENOMS.forEach(d=>{
    const el=form.querySelector('[name="den_'+d[0]+'"]');
    const v=num(el?el.value:0);
    denoms[d[0]]=v;
    total+= d[0]==='coins' ? v : v*num(d[0]);
    const sub=form.querySelector('[data-denom-sub="'+d[0]+'"]');
    if(sub&&d[0]!=='coins') sub.textContent=v?('= '+moneyPlain(v*num(d[0]))):'عدد الورق';
  });
  return { total:total, denominations:denoms };
}
AFTER.treasury=function(params){
  bindAccountStatement();
  const bankSel=$('#bank-statement-account');
  if(bankSel) bankSel.addEventListener('change',()=>{
    view.params.accountId=bankSel.value; render();
  });
  const f=$('#cash-count-form');
  if(f){
    const paint=()=>{
      const accId=f.accountId.value;
      const book=(typeof L().accountStatement==='function')
        ?num(L().accountStatement(S,accId,{to:f.date.value||todayISO()}).closing)
        :accountBalance(accId);
      const counted=countedTotal(f).total;
      const diff=counted-book;
      const box=$('#count-verdict');
      const verdictHtml=Math.abs(diff)<0.005
        ? '<div class="verdict ok">✓ مطابق — اللي في الخزينة قد رصيد البرنامج بالظبط</div>'
        : diff<0
          ? '<div class="verdict short">⚠️ عجز '+money(-diff)+' — اللي في الخزينة أقل من رصيد البرنامج</div>'
          : '<div class="verdict over">⚠️ زيادة '+money(diff)+' — اللي في الخزينة أكتر من رصيد البرنامج</div>';
      box.innerHTML='<div class="totals-bar"><span>رصيد البرنامج: <span class="num">'+fmt(book)+'</span> جنيه</span>'
        +'<span>اللي اتعدّ: <span class="num">'+fmt(counted)+'</span> جنيه</span></div>'+verdictHtml;
    };
    f.addEventListener('input',paint);
    f.accountId.addEventListener('change',paint);
    paint();
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      const accId=f.accountId.value;
      const book=(typeof L().accountStatement==='function')
        ?num(L().accountStatement(S,accId,{to:f.date.value||todayISO()}).closing)
        :accountBalance(accId);
      const c=countedTotal(f);
      const item={ id:f.id.value||uid('cnt'), date:f.date.value, accountId:accId,
        denominations:c.denominations, bookBalance:book, counted:c.total,
        diff:c.total-book, note:f.note.value.trim() };
      if(await save('saveCashCount',{item:item},f.id.value?'اتحفظ تعديل العدّ ✓':'اتحفظ العدّ — الفرق متسجل للمقارنة ومش بيتحرك من الخزينة لوحده ✓')){ editItem={}; render(); }
    });
  }
};

/* ---------- 12) سلف وعهد / عمال / ضمانات / متكررة ---------- */

/* ---------- سلف/عهد v26 ---------- */
function isLegacyAdvanceUi(r){
  if(!r||!r.id) return false;
  if(typeof L().isLegacyAdvance==='function'){
    try{ return !!L().isLegacyAdvance(r); }catch(e){}
  }
  return r.legacyAdvance===true||r.cashPosted!==true;
}
function advanceCashAccounts(selectedId){
  return accounts().filter(a=>a.id===selectedId
    ||(a.active!==false&&a.type!=='check'&&isEgpAcc(a)));
}
function advanceMethodOptions(accountId,selected){
  const acc=accountById(accountId);
  let methods=acc?methodsForPlaceUi(placeOfAccount(acc)).slice():['كاش'];
  if(selected&&!methods.includes(selected)) methods.push(selected);
  return options(methods,selected||methods[0]);
}
function settlementTypeLabel(st){
  if(!st) return 'تسوية';
  if(st.legacySettlement||st.legacy||st.type==='legacy') return 'تسوية سابقة';
  return {expense:'مصروف فعلي',cash_return:'رد نقدي',
    deduction:'خصم من مستحق / مرتب'}[st.type||st.kind]||'تسوية';
}
function settlementsHtml(r){
  const rows=(r&&Array.isArray(r.settlements))?r.settlements:[];
  if(!rows.length){
    return advSettled(r)>0.005
      ? '<div class="settlements-mini"><span class="badge amber">تسوية سابقة</span> '
        +moneyPlain(advSettled(r))+'</div>'
      : '<span class="muted">لسه مفيش تسويات</span>';
  }
  return '<div class="settlements-mini">'+rows.map(st=>{
    const linked=st.billingId?billings().find(b=>b.id===st.billingId):null;
    const details=[
      st.accountId?'رجع لحساب '+accountName(st.accountId):'',
      st.projectId?'مشروع '+projectName(st.projectId):'',
      st.category||'',
      linked?'مرتبط بـ'+checkBillingLabel(linked):'',
      st.notes||st.note||''
    ].filter(Boolean).join(' · ');
    return '<div class="settlement-line"><span class="badge '
      +(st.type==='cash_return'?'green':st.type==='expense'?'blue':'amber')+'">'
      +esc(settlementTypeLabel(st))+'</span> <b>'+moneyPlain(st.amount)+'</b>'
      +(st.date?' <span class="muted">'+fmtDateShort(st.date)+'</span>':'')
      +(details?'<div class="meta">'+esc(details)+'</div>':'')+'</div>';
  }).join('')+'</div>';
}
function showAdvanceSettlementModal(item){
  return new Promise(resolve=>{
    const root=$('#modal-root');
    const open=advOpen(item);
    const cashAccounts=advanceCashAccounts(item.accountId||'');
    const defaultAccount=(cashAccounts.find(a=>a.id===item.accountId)||cashAccounts[0]||{}).id||'';
    const categories=[...new Set(payCategories().concat(['مواد بناء','أجور عمال','مصروفات موقع']))];
    const deductionBillings=billings().filter(b=>b.partyId===item.partyId
      &&b.kind!=='client_cert'&&!isArchived(b)&&b.status!=='rejected'
      &&billingRemaining(b)>0.005);
    root.innerHTML='<div class="modal-back"><div class="modal"><h2>تسوية سلفة / عهدة</h2>'
      +'<div class="confirm-sentence" style="text-align:right">'
      +'<b>'+esc(advancePersonName(item))+'</b> — مبلغ السلفة '+money(item.amount)
      +'<br>اتسوّى قبل كده '+money(advSettled(item))+'، والباقي المفتوح <b>'+money(open)+'</b>'
      +(isLegacyAdvanceUi(item)
        ? '<br><span class="badge amber">سلفة قديمة</span> دي سلفة قبل ربط الخزينة، وتسويتها مش هتنقص الخزينة رجعيًا.'
        : '')
      +'</div><div class="form-grid" style="margin-top:18px">'
      +field('نوع التسوية','<select id="settlement-type">'
        +options([{id:'expense',name:'مصروف فعلي — اشترى / دفع من العهدة'},
          {id:'cash_return',name:'رد نقدي — رجّع فلوس للخزينة / الحساب'},
          {id:'deduction',name:'خصم من مستحق / مرتب — من غير حركة خزينة'}],'expense')+'</select>')
      +field('مبلغ التسوية (جنيه)','<input id="settlement-amount" type="number" step="0.01" min="0" max="'+esc(open)+'" value="'+esc(open)+'">',
        'أقصى مبلغ مفتوح '+moneyPlain(open))
      +field('تاريخ التسوية','<input id="settlement-date" type="date" value="'+todayISO()+'">')
      +'</div>'
      +'<div id="settlement-expense-fields"><div class="form-grid">'
      +field('المشروع','<select id="settlement-project">'
        +options(dropdownProjects(item.projectId),item.projectId,null,'— اختار المشروع —')+'</select>')
      +field('البند','<select id="settlement-category">'
        +options(categories,'مواد بناء',null,'— اختار البند —')+'</select>')
      +'</div><p class="muted small">المصروف هيتحسب على المشروع والبند، ومش هينقص الخزينة تاني لأن الفلوس خرجت أصلًا يوم السلفة.</p></div>'
      +'<div id="settlement-cash-fields" style="display:none"><div class="form-grid">'
      +field('الفلوس رجعت على حساب إيه؟','<select id="settlement-account">'
        +options(cashAccounts,defaultAccount,
          a=>a.name+' — معاك فيه '+moneyPlain(accountBalance(a.id)),'— اختار الحساب —')+'</select>')
      +field('طريقة الرجوع','<select id="settlement-method">'
        +advanceMethodOptions(defaultAccount,'')+'</select>')
      +'</div><p class="muted small">الرد النقدي هيزود الحساب اللي تختاره مرة واحدة. ما تعملش سند قبض منفصل لنفس الرجوع عشان الفلوس ما تتحسبش مرتين.</p></div>'
      +'<div id="settlement-deduction-fields" style="display:none"><div class="form-grid">'
      +field('مستخلص / فاتورة مرتبطة (اختياري)','<select id="settlement-billing">'
        +options(deductionBillings,'',b=>checkBillingLabel(b)
          +' — متبقي '+moneyPlain(billingRemaining(b)),'— خصم من مستحق / مرتب من غير مستخلص —')
        +'</select>')
      +'</div><p class="muted small">الخصم بيقلل اللي على الشخص من مستحقه أو مرتبه، ومفيش حركة خزينة ولا سند صرف منفصل.</p></div>'
      +field('ملحوظات (اختياري)','<input id="settlement-notes" type="text" placeholder="مثال: فواتير خامات / رجع الباقي كاش">')
      +'<div class="actions" style="margin-top:22px">'
      +'<button class="btn" id="settlement-save">'+icon('check')+' حفظ التسوية</button>'
      +'<button class="btn gray" id="settlement-cancel">إلغاء</button></div>'
      +'</div></div>';
    const done=v=>{ root.innerHTML=''; resolve(v); };
    const typeEl=$('#settlement-type',root);
    const syncType=()=>{
      $('#settlement-expense-fields',root).style.display=typeEl.value==='expense'?'':'none';
      $('#settlement-cash-fields',root).style.display=typeEl.value==='cash_return'?'':'none';
      $('#settlement-deduction-fields',root).style.display=typeEl.value==='deduction'?'':'none';
    };
    typeEl.addEventListener('change',syncType); syncType();
    const accEl=$('#settlement-account',root);
    if(accEl) accEl.addEventListener('change',()=>{
      $('#settlement-method',root).innerHTML=advanceMethodOptions(accEl.value,'');
    });
    $('#settlement-cancel',root).addEventListener('click',()=>done(null));
    $('.modal-back',root).addEventListener('click',e=>{
      if(e.target.classList.contains('modal-back')) done(null);
    });
    $('#settlement-save',root).addEventListener('click',()=>{
      const type=typeEl.value;
      const amount=num($('#settlement-amount',root).value);
      const date=$('#settlement-date',root).value;
      if(!(amount>0)) return fieldError(root,'#settlement-amount',
        'حقل «مبلغ التسوية» لازم يكون أكبر من صفر');
      if(amount>open+0.005) return fieldError(root,'#settlement-amount',
        'حقل «مبلغ التسوية» أكبر من الباقي المفتوح '+moneyPlain(open));
      if(!date) return fieldError(root,'#settlement-date',
        'حقل «تاريخ التسوية» مطلوب — اختار التاريخ');
      const settlement={ id:uid('set'), type:type, settlementType:type, kind:type,
        amount:amount, date:date,
        notes:$('#settlement-notes',root).value.trim(),
        note:$('#settlement-notes',root).value.trim(),
        accountId:null,returnAccountId:null,paymentMethod:null,method:null,
        projectId:null,category:'',billingId:null,budgetItemId:null };
      if(type==='expense'){
        settlement.projectId=$('#settlement-project',root).value||null;
        settlement.category=$('#settlement-category',root).value||'';
        if(!settlement.projectId) return fieldError(root,'#settlement-project',
          'حقل «المشروع» مطلوب في تسوية المصروف — اختار المشروع');
        if(!settlement.category) return fieldError(root,'#settlement-category',
          'حقل «البند» مطلوب في تسوية المصروف — اختار البند');
      }else if(type==='cash_return'){
        settlement.accountId=$('#settlement-account',root).value||null;
        settlement.returnAccountId=settlement.accountId;
        settlement.paymentMethod=$('#settlement-method',root).value||'';
        settlement.method=settlement.paymentMethod;
        settlement.category='رد نقدي من عهدة';
        if(!settlement.accountId) return fieldError(root,'#settlement-account',
          'حقل «الفلوس رجعت على حساب إيه؟» مطلوب — اختار الحساب');
        if(!settlement.paymentMethod) return fieldError(root,'#settlement-method',
          'حقل «طريقة الرجوع» مطلوب — اختار الطريقة');
      }else{
        settlement.billingId=$('#settlement-billing',root).value||null;
        settlement.projectId=item.projectId||null;
        settlement.category='خصم من مستحق';
      }
      done(settlement);
    });
    setTimeout(()=>{ const el=$('#settlement-amount',root);
      if(el){ el.focus(); el.select(); } },60);
  });
}
VIEWS.advances=function(params){
  params=params||{};
  const a=editItem.advance||(params.party?{partyId:params.party}:{}) ;
  const rows=advances().slice().sort((x,y)=>String(y.date).localeCompare(String(x.date)));
  const open=rows.filter(r=>!advDone(r));
  const emps=employees();
  const wrks=workersList();
  const others=parties().filter(x=>x.kind!=='employee'&&x.kind!=='worker'&&(!isArchived(x)||x.id===a.partyId));
  const opt=p=>'<option value="'+esc(p.id)+'"'+(String(p.id)===String(a.partyId||'')?' selected':'')+'>'
    +esc(partyOptionLabel(p))+'</option>';
  let personOpts='<option value="">— اختار الموظف / المهندس —</option>';
  if(emps.length) personOpts+='<optgroup label="الموظفين والمهندسين">'+emps.map(opt).join('')+'</optgroup>';
  if(wrks.length) personOpts+='<optgroup label="العمال">'+wrks.map(opt).join('')+'</optgroup>';
  if(others.length) personOpts+='<optgroup label="جهات تانية (مقاولين وغيرهم)">'+others.map(opt).join('')+'</optgroup>';
  if(a.partyId&&!partyById(a.partyId))
    personOpts+='<option value="'+esc(a.partyId)+'" selected>'+esc(advancePersonName(a))+' (مسجلة قبل التكويد)</option>';
  else if(!a.partyId&&(a.name||a.personName||a.partyName))
    personOpts+='<option value="" selected>'+esc(advancePersonName(a))+' (اسم حر قديم — اختار الشخص المكوّد عشان تتربط بيه)</option>';
  const legacy=isLegacyAdvanceUi(a);
  const cashAccounts=advanceCashAccounts(a.accountId||a.sourceAccountId||'');
  const selectedAccount=a.accountId||a.sourceAccountId
    ||((cashAccounts[0]||{}).id||'');
  const selectedMethod=a.paymentMethod||a.method||'';
  const formOpen=isListFormOpen('advances',!!editItem.advance||!!params.party);
  const formHtml='<form id="advance-form" class="card"><h2>'+(a.id?'تعديل سلفة / عهدة':'سلفة / عهدة جديدة')+'</h2>'
    +(legacy
      ? '<div class="alert amber">'+icon('alert')+'<span><b>سلفة قديمة قبل ربط الخزينة.</b> '
        +'تعديلها أو تسويتها مش هينقص الخزينة رجعيًا، عشان أرصدة قبل v26 ما تتكسرش. '
        +'السلف الجديدة بس هي اللي بتطلب حساب خروج وبتنقصه مرة واحدة.</span></div>'
      : '<div class="alert blue">'+icon('cash')+'<span><b>حفظ السلفة هينقص حساب الخروج مرة واحدة بمبلغها.</b> '
        +'مش محتاج تعمل سند صرف منفصل؛ سند الصرف المنفصل هيعد الفلوس مرتين.</span></div>')
    +'<input type="hidden" name="id" value="'+esc(a.id||'')+'"><div class="form-grid">'
    +field('مين اللي أخدها؟ *','<select name="partyId">'+personOpts+'</select>'
      +'<button type="button" class="btn-quick" data-act="quick-employee">+ موظف / مهندس جديد</button>'
      +'<button type="button" class="btn-quick" data-act="quick-worker">+ عامل جديد</button>',
      'اختاره من الموظفين والمهندسين والعمال المكوّدين — كل عامل لوحده')
    +field('على مشروع'+(!a.id||a.projectId?' *':''),
      sel('projectId',options(dropdownProjects(a.projectId),a.projectId,null,
        (!a.id||a.projectId)?'— اختار المشروع —':'— من غير مشروع (سلفة قديمة) —')))
    +field('المبلغ (جنيه) *',inp('amount',a.amount,'number','step="0.01" min="0" required'))
    +field('التاريخ *',inp('date',a.date||todayISO(),'date','required'))
    +field('ميعاد التسوية',inp('dueDate',a.dueDate,'date'))
    +field('الغرض',inp('purpose',a.purpose,'text','placeholder="مثال: عهدة مشتريات موقع"'))
    +(legacy?''
      : field('الفلوس هتطلع من حساب إيه؟ *',
          sel('accountId',options(cashAccounts,selectedAccount,
            acc=>acc.name+' — معاك فيه '+moneyPlain(accountBalance(acc.id)),
            '— اختار حساب خروج الفلوس —')),
          'الحساب ده هينقص مرة واحدة بمبلغ السلفة عند الحفظ')
        +field('طريقة الدفع *',
          sel('paymentMethod',advanceMethodOptions(selectedAccount,selectedMethod)),
          'كاش / تحويل / محفظة حسب الحساب المختار'))
    +'</div>'
    +(a.id
      ? '<div class="card" style="margin-top:18px"><h3>التسويات المسجلة</h3>'
        +'<p class="muted">اتسوّى '+money(advSettled(a))+' من '+money(a.amount)
        +' — الباقي المفتوح <b>'+money(advOpen(a))+'</b>. التسوية بتتسجل من زر «تسوية» في القائمة بأنواعها، مش برقم يدوي هنا.</p>'
        +settlementsHtml(a)+'</div>'
        +(a.id?attachmentsHtml('advance',a.id,'مرفقات السلفة / العهدة'):'')
      : '')
    +'<div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ</button>'
    +(a.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
  let h='<div class="grid grid-2">'
    +'<div class="stat-mini amber"><div class="label">سلف وعهد لسه ما اتسوّتش</div><div class="value">'
    +money(open.reduce((sum,r)=>sum+advOpen(r),0))+'</div><div class="hint">'+fmtCount(open.length)+' سلفة مفتوحة</div></div>'
    +'<div class="stat-mini green"><div class="label">اتسوّى خلاص</div><div class="value">'
    +money(rows.reduce((sum,r)=>sum+advSettled(r),0))+'</div></div></div>'
    +exportToolbarHtml(['advances'],{section:'advances'})
    +listAddButton('advances','إضافة سلفة / عهدة جديدة','advances','advance-form',
      !!editItem.advance||!!params.party)
    +'<div class="card"><h2>كل السلف والعهد</h2>';
  if(!rows.length) h+=emptyState('لسه مفيش سلف ولا عهد — ضيف أول واحدة من زر الإضافة اللي فوق');
  else h+='<div class="table-wrap"><table><thead><tr><th>مين</th><th>رقمها</th><th>المشروع</th>'
    +'<th>خروج الفلوس</th><th class="amt">المبلغ</th>'
    +'<th class="amt">اتسوّى</th><th class="amt">الباقي عليه</th>'
    +'<th>التاريخ</th><th>ميعاد التسوية</th><th>الغرض</th><th>التسويات</th><th>الحالة</th><th></th></tr></thead><tbody>'
    +rows.map(r=>{
      const legacyRow=isLegacyAdvanceUi(r);
      return '<tr><td><b>'+esc(advancePersonName(r))+'</b>'
      +(legacyRow?' '+statusBadge('قديمة','amber'):'')+'</td>'
      +'<td class="num">'+esc(r.voucherNo||'—')+'</td>'
      +'<td>'+esc(r.projectId?projectName(r.projectId):'—')+'</td>'
      +'<td>'+(legacyRow
          ? '<span class="muted">سلفة قديمة — لا تنقص الخزينة رجعيًا</span>'
          : esc(accountName(r.accountId||r.sourceAccountId))
            +((r.paymentMethod||r.method)?'<div class="meta">'+esc(r.paymentMethod||r.method)+'</div>':''))
      +'</td>'
      +'<td class="amt out">'+fmt(r.amount)+'</td>'
      +'<td class="amt in">'+(advSettled(r)?fmt(advSettled(r)):'—')+'</td>'
      +'<td class="amt"><b>'+fmt(advOpen(r))+'</b></td>'
      +'<td>'+fmtDateShort(r.date)+'</td>'
      +'<td>'+fmtDateShort(r.dueDate)+'</td><td>'+esc(r.purpose||'—')+'</td>'
      +'<td>'+settlementsHtml(r)+'</td>'
      +'<td>'+(advDone(r)?statusBadge('اتسوّت ✓','green')
              :(advSettled(r)>0?statusBadge('اتسوّى جزء — باقي '+moneyPlain(advOpen(r)),'blue')
              :(r.dueDate&&r.dueDate<todayISO()?statusBadge('متأخرة التسوية','red'):statusBadge('لسه مفتوحة','amber'))))+'</td>'
      +'<td><div class="actions" style="margin:0">'
      +(!advDone(r)&&can('advances','edit')?'<button class="btn small-btn" data-act="settle-advance" data-id="'+esc(r.id)+'">تسوية</button>':'')
      +(partyById(r.partyId)?'<button class="btn white small-btn" data-act="nav" data-view="party" data-id="'+esc(r.partyId)+'" data-tab="statement">'+icon('doc')+' كشفه</button>':'')
      +(can('advances','edit')?'<button class="btn gray small-btn" data-act="edit" data-what="advance" data-id="'+esc(r.id)+'">تعديل</button>':'')
      +'</div></td></tr>';
    }).join('')+'</tbody></table></div>';
  h+='</div>';
  if(formOpen) h+='<div style="margin-top:24px">'+formHtml+'</div>';
  return h;
};
AFTER.advances=function(params){
  const f=$('#advance-form'); if(!f) return;
  const accSel=f.querySelector('select[name="accountId"]');
  const methodSel=f.querySelector('select[name="paymentMethod"]');
  if(accSel&&methodSel) accSel.addEventListener('change',()=>{
    methodSel.innerHTML=advanceMethodOptions(accSel.value,'');
  });
  if(params&&params.party&&!editItem.advance){
    const amount=f.querySelector('[name="amount"]');
    if(amount) setTimeout(()=>{try{amount.focus();}catch(e){}},60);
  }
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const prev=advances().find(x=>x.id===fd.get('id'))||{};
    const isNew=!prev.id;
    const legacy=!isNew&&isLegacyAdvanceUi(prev);
    const settlements=Array.isArray(prev.settlements)
      ? JSON.parse(JSON.stringify(prev.settlements)) : [];
    const settled=settlements.length
      ? Math.min(num(fd.get('amount')),
          settlements.reduce((sum,st)=>sum+num(st.amount),0))
      : advSettled(prev);
    const accountId=legacy?(prev.accountId||null):(fd.get('accountId')||null);
    const paymentMethod=legacy?(prev.paymentMethod||prev.method||null)
      :(fd.get('paymentMethod')||'');
    const item=Object.assign({},prev,{
      id:fd.get('id')||uid('adv'), partyId:fd.get('partyId')||null,
      projectId:fd.get('projectId')||null, amount:num(fd.get('amount')),
      date:fd.get('date'), dueDate:fd.get('dueDate')||'',
      purpose:fd.get('purpose').toString().trim(),
      accountId:accountId, sourceAccountId:accountId,
      paymentMethod:paymentMethod, method:paymentMethod,
      cashPosted:isNew?true:!!prev.cashPosted,
      legacyAdvance:isNew?false:!!prev.legacyAdvance,
      settlements:settlements, settled:settled,
      settledDate:settled>0?(prev.settledDate||todayISO()):'' });
    if(!item.partyId) return fieldError(f,'[name="partyId"]',
      'حقل «مين اللي أخدها؟» مطلوب — اختار الشخص');
    if((isNew||prev.projectId)&&!item.projectId) return fieldError(f,'[name="projectId"]',
      'حقل «على مشروع» مطلوب — اختار المشروع');
    if(!(item.amount>0)) return fieldError(f,'[name="amount"]',
      'حقل «المبلغ» لازم يكون أكبر من صفر');
    if(!item.date) return fieldError(f,'[name="date"]',
      'حقل «التاريخ» مطلوب — اختار تاريخ السلفة');
    if(!legacy&&!item.accountId) return fieldError(f,'[name="accountId"]',
      'حقل «الفلوس هتطلع من حساب إيه؟» مطلوب — اختار حساب خروج الفلوس');
    if(!legacy&&!item.paymentMethod) return fieldError(f,'[name="paymentMethod"]',
      'حقل «طريقة الدفع» مطلوب — اختار طريقة دفع السلفة');
    if(settled>item.amount+0.005) return fieldError(f,'[name="amount"]',
      'حقل «المبلغ» أقل من التسويات المسجلة '+moneyPlain(settled)+' — راجع مبلغ السلفة');
    if(await save('saveAdvance',{item:item},
      isNew?'اتحفظت السلفة ونقص حساب الخروج مرة واحدة ✓':'اتحفظت السلفة')){
      editItem={}; view.params={}; render();
    }
  });
};

VIEWS.labor=function(params){
  params=params||{};
  const l=editItem.labor||{};
  const fProject=params.fProject||'', fWorker=params.fWorker||'';
  const allRows=laborRows().slice().sort((x,y)=>String(y.date).localeCompare(String(x.date)));
  const rows=allRows.filter(r=>(!fProject||r.projectId===fProject)
    &&(!fWorker||r.workerId===fWorker));
  const monthRows=rows.filter(r=>String(r.date).startsWith(thisMonth()));
  const rowTotal=r=>num(r.workers)*num(r.dailyWage);
  const dueRows=rows.filter(r=>r.date&&r.date<=todayISO()
    &&(rowTotal(r)-num(r.advances))>0.005&&!postedTxFor('labor',r.id));
  let h=(dueRows.length
      ? '<div class="alert amber">'+icon('labor')+'<span>فيه <b>'+fmtCount(dueRows.length)+'</b> يومية مستحقة لسه ما اتدفعتش بإجمالي <b>'
        +money(dueRows.reduce((s,r)=>s+rowTotal(r)-num(r.advances),0))
        +'</b> — دوس «اعتماد ودفع» جنب كل يومية عشان تترحّل وتتصرف فعلًا.</span></div>' : '')
    +'<div class="grid grid-3">'
    +'<div class="stat-mini blue"><div class="label">أجور الشهر ده</div><div class="value">'
    +money(monthRows.reduce((s,r)=>s+rowTotal(r),0))+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">سلف عمال الشهر ده</div><div class="value">'
    +money(monthRows.reduce((s,r)=>s+num(r.advances),0))+'</div></div>'
    +'<div class="stat-mini green"><div class="label">الصافي المستحق للعمال</div><div class="value">'
    +money(monthRows.reduce((s,r)=>s+rowTotal(r)-num(r.advances),0))+'</div></div></div>'
    +'<form id="labor-form" class="card" style="margin-top:22px"><h2>'+(l.id?'تعديل يومية':'يومية عمال جديدة')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(l.id||'')+'"><div class="form-grid">'
    +field('المشروع',sel('projectId',options(dropdownProjects(l.projectId),l.projectId,null,'— اختار المشروع —')))
    +field('بند مقايسة لليومية (اختياري)',
        sel('boqItemId',boqOptionsForProject(l.projectId,l.boqItemId)),
        'لو اخترته، إجمالي اليومية يظهر في تكلفة البند ده')
    +field('العامل (لو يومية عامل معين)',sel('workerId',
        options(workersForProjectUi(l.projectId,l.workerId),l.workerId,
          p=>partyOptionLabel(p)+(num(p.dailyWage)?' · يومية '+moneyPlain(p.dailyWage):''),
          '— يومية جماعية (عدد عمال) —'))
      +'<button type="button" class="btn-quick" data-act="nav" data-view="parties" data-kind="worker">+ عامل جديد مكوّد</button>',
      'اختار عامل معين لو أخد سلفة أو أجرته مختلفة — أو سيبها جماعية زي القديم')
    +field('التاريخ',inp('date',l.date||todayISO(),'date','required'))
    +field('عدد العمال',inp('workers',l.workers,'number','min="0" step="1" required'))
    +field('أجرة العامل في اليوم (جنيه)',inp('dailyWage',l.dailyWage,'number','step="0.01" min="0" required'))
    +field('سلف اتدفعت (جنيه)',inp('advances',l.advances||0,'number','step="0.01" min="0"'))
    +field('ملحوظات',inp('notes',l.notes,'text','placeholder="مثال: أعمال حدادة ونجارة"'))
    +'</div><div id="labor-total"></div>'
    +'<div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ اليومية</button>'
    +(l.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form><div class="card"><h2>يوميات العمال</h2>'
    +'<div class="filter-bar no-print">'
    +'<div class="field"><label>فلترة على حسب المشروع</label>'
    +'<select id="labor-project-filter">'+options(dropdownProjects(fProject),fProject,null,'— كل المشاريع —')+'</select></div>'
    +'<div class="field"><label>فلترة على حسب العامل</label>'
    +'<select id="labor-worker-filter">'+options(workersForProjectUi(fProject,fWorker),fWorker,
        p=>partyOptionLabel(p),'— كل العمال واليوميات الجماعية —')+'</select></div>'
    +((fProject||fWorker)?'<button type="button" class="btn gray" data-act="clear-labor-filter">إلغاء الفلتر — عرض الكل</button>':'')
    +'</div>';
  if(!rows.length) h+=emptyState('لسه مفيش يوميات عمال');
  else h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>المشروع</th><th>بند المقايسة</th><th>العمال</th>'
    +'<th class="amt">أجرة اليوم</th><th class="amt">إجمالي الأجور</th><th class="amt">سلف</th>'
    +'<th class="amt">الصافي</th><th>الحالة</th><th>ملحوظات</th><th></th></tr></thead><tbody>'
    +rows.map(r=>{
      const posted=postedTxFor('labor',r.id);
      const net=rowTotal(r)-num(r.advances);
      return '<tr><td>'+fmtDateShort(r.date)+'</td><td><b>'+esc(projectName(r.projectId))+'</b></td>'
      +'<td>'+esc(r.boqItemId?boqItemName(r.boqItemId,r.projectId):'غير موزعة')+'</td>'
      +'<td>'+(r.workerId&&partyById(r.workerId)
          ? '<b>'+esc(advancePersonName({partyId:r.workerId}))+'</b>'
          : fmtCount(r.workers)+' عامل (جماعية)')+'</td><td class="amt">'+fmt(r.dailyWage)+'</td>'
      +'<td class="amt out">'+fmt(rowTotal(r))+'</td><td class="amt">'+fmt(r.advances)+'</td>'
      +'<td class="amt"><b>'+fmt(net)+'</b></td>'
      +'<td>'+(posted?statusBadge('اتدفعت واترحّلت ✓ '+(posted.voucherNo||''),'green')
              :net>0.005?statusBadge('مستحقة — لسه ما اتدفعتش','amber')
              :statusBadge('صافيها صفر','gray'))+'</td>'
      +'<td>'+esc(r.notes||'—')+'</td>'
      +'<td><div class="actions" style="margin:0">'
      +(!posted&&net>0.005?'<button class="btn small-btn" data-act="post-labor" data-id="'+esc(r.id)+'">اعتماد ودفع</button>':'')
      +'<button class="btn gray small-btn" data-act="edit" data-what="labor" data-id="'+esc(r.id)+'">تعديل</button>'
      +'</div></td></tr>';
    }).join('')
    +'</tbody></table></div>';
  return h+'</div>';
};
AFTER.labor=function(){
  const pf=$('#labor-project-filter'), wf=$('#labor-worker-filter');
  if(pf) pf.addEventListener('change',()=>{ view.params.fProject=pf.value; render(); });
  if(wf) wf.addEventListener('change',()=>{ view.params.fWorker=wf.value; render(); });
  const f=$('#labor-form'); if(!f) return;
  if(f.workerId) f.workerId.addEventListener('change',()=>{
    const w=partyById(f.workerId.value);
    if(w){ f.workers.value=1; if(num(w.dailyWage)) f.dailyWage.value=w.dailyWage;
      if(w.projectId&&!f.projectId.value){
        f.projectId.value=w.projectId;
        if(f.boqItemId){
          const curBoq=f.boqItemId.value;
          f.boqItemId.innerHTML=boqOptionsForProject(f.projectId.value,curBoq);
          f.boqItemId.value=$$('option',f.boqItemId)
            .some(o=>o.value===curBoq)?curBoq:'';
        }
      } }
    paint();
  });
  if(f.projectId) f.projectId.addEventListener('change',()=>{
    if(f.boqItemId){
      const curBoq=f.boqItemId.value;
      f.boqItemId.innerHTML=boqOptionsForProject(f.projectId.value,curBoq);
      f.boqItemId.value=$$('option',f.boqItemId)
        .some(o=>o.value===curBoq)?curBoq:'';
    }
    if(!f.workerId) return;
    const cur=f.workerId.value;
    const list=workersForProjectUi(f.projectId.value,cur);
    f.workerId.innerHTML=options(list,cur,
      p=>partyOptionLabel(p)+(num(p.dailyWage)?' · يومية '+moneyPlain(p.dailyWage):''),
      '— يومية جماعية (عدد عمال) —');
    f.workerId.value=list.some(p=>p.id===cur)?cur:'';
  });
  const paint=()=>{
    const tot=num(f.workers.value)*num(f.dailyWage.value);
    $('#labor-total').innerHTML='<div class="totals-bar"><span>إجمالي أجور اليوم: <span class="num">'
      +fmt(tot)+'</span> جنيه</span><span>الصافي بعد السلف: <span class="num">'
      +fmt(tot-num(f.advances.value))+'</span> جنيه</span></div>';
  };
  f.addEventListener('input',paint); paint();
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const item={ id:fd.get('id')||uid('lab'), projectId:fd.get('projectId'),
      boqItemId:fd.get('boqItemId')||null,
      workerId:fd.get('workerId')||null,
      date:fd.get('date'), workers:num(fd.get('workers')), dailyWage:num(fd.get('dailyWage')),
      advances:num(fd.get('advances')), notes:fd.get('notes').toString().trim() };
    if(!item.projectId) return fieldError(f,'[name="projectId"]','حقل «المشروع» مطلوب — اختار المشروع');
    if(await save('saveLabor',{item:item},'اتحفظت اليومية')){ editItem={}; render(); }
  });
};

VIEWS.guarantees=function(){
  const g=editItem.guarantee||{};
  const rows=guarantees().slice().sort((x,y)=>String(x.expiryDate).localeCompare(String(y.expiryDate)));
  const retentions=billings().filter(b=>num(b.retention)>0&&b.status!=='rejected');
  const retSum=retentionSummaryOf({});
  let h='<div class="grid grid-3">'
    +'<div class="stat-mini blue"><div class="label">إجمالي خطابات الضمان</div><div class="value">'
    +money(rows.filter(r=>typeof L().isGuaranteeActive!=='function'||L().isGuaranteeActive(r)).reduce((s,r)=>s+num(r.amount),0))+'</div><div class="hint">السارية بس</div></div>'
    +'<div class="stat-mini amber"><div class="label">غطاء محجوز في البنوك</div><div class="value">'
    +money(rows.filter(r=>typeof L().isGuaranteeActive!=='function'||L().isGuaranteeActive(r)).reduce((s,r)=>s+num(typeof L().guaranteeCoverOf==='function'?L().guaranteeCoverOf(r):r.cover),0))+'</div><div class="hint">السارية بس</div></div>'
    +'<div class="stat-mini green"><div class="label">احتجاز باقي لينا عند العملاء</div><div class="value">'
    +money(retSum.client.remaining)+'</div><div class="hint">المحتجَز '+money(retSum.client.held)
    +' — المسترد '+money(retSum.client.released)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">احتجاز باقي علينا للمقاولين</div><div class="value">'
    +money(retSum.contractor.remaining)+'</div><div class="hint">المحتجَز '+money(retSum.contractor.held)
    +' — المردود '+money(retSum.contractor.released)+'</div></div></div>'
    +'<form id="guarantee-form" class="card" style="margin-top:22px"><h2>'+(g.id?'تعديل خطاب ضمان':'خطاب ضمان جديد')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(g.id||'')+'"><div class="form-grid">'
    +field('نوع الضمان',sel('kind',options(['ابتدائي','نهائي','دفعة مقدمة','حسن تنفيذ'],g.kind||'ابتدائي')))
    +field('المشروع',sel('projectId',options(dropdownProjects(g.projectId),g.projectId,null,'— اختار المشروع —')))
    +field('البنك',inp('bankName',g.bankName))
    +field('قيمة الخطاب (جنيه)',inp('amount',g.amount,'number','step="0.01" min="0" required'))
    +field('الغطاء النقدي (جنيه)',inp('cover',(typeof L().guaranteeCoverOf==='function'?L().guaranteeCoverOf(g):g.cover)||0,'number','step="0.01" min="0"'),'الفلوس المحجوزة في البنك قصاد الخطاب')
    +field('المصاريف والعمولة (جنيه)',inp('commission',g.commission||0,'number','step="0.01" min="0"'))
    +field('تاريخ الإصدار',inp('issueDate',g.issueDate,'date'))
    +field('تاريخ الانتهاء',inp('expiryDate',g.expiryDate,'date','required'))
    +field('لصالح / جهة مرتبطة',sel('partyId',options(dropdownParties(g.partyId),g.partyId,p=>partyOptionLabel(p),'— من غير جهة —')))
    +field('الحالة',sel('status',options(['ساري','منتهي','مفرج عنه','مصادر','ملغي'],g.status||'ساري')))
    +field('حساب خصم الغطاء والعمولة',sel('accountId',options(accounts().filter(a=>a.active!==false||a.id===g.accountId),g.accountId,null,'— لسه ما اتخصمش —')),
        'اختاره بس لو الغطاء والعمولة اتخصموا فعلًا من الحساب ده')
    +'<div class="check-line"><input type="checkbox" name="guaranteeCashPosted" '+(g.guaranteeCashPosted?'checked':'')+'><span>الغطاء والعمولة اتخصموا فعلًا من الحساب المختار</span></div>'
    +field('تاريخ الإفراج / المصادرة / الإلغاء',inp('releaseDate',g.releaseDate||g.statusDate||'','date'),
        'لو الحالة مفرج عنه أو ملغي، الغطاء بيرجع للحساب في التاريخ ده')
    +field('ملحوظات',inp('notes',g.notes))
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ</button>'
    +(g.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>'
    +(g.id?'<div class="card">'+attachmentsHtml('guarantee',g.id,'مرفقات خطاب الضمان')+'</div>':'')
    +'<div class="card"><h2>خطابات الضمان</h2>';
  if(!rows.length) h+=emptyState('لسه مفيش خطابات ضمان');
  else h+='<div class="table-wrap"><table><thead><tr><th>النوع</th><th>المشروع</th><th>البنك</th>'
    +'<th class="amt">القيمة</th><th class="amt">الغطاء</th><th class="amt">العمولة</th><th>الانتهاء</th><th>الحالة</th><th></th></tr></thead><tbody>'
    +rows.map(r=>{
      const days=r.expiryDate?daysBetween(todayISO(),r.expiryDate):999;
      return '<tr><td>'+statusBadge(r.kind||'ضمان','blue')+'</td>'
        +'<td><b>'+esc(projectName(r.projectId))+'</b></td><td>'+esc(r.bankName||'—')+'</td>'
        +'<td class="amt">'+fmt(r.amount)+'</td><td class="amt">'+fmt(typeof L().guaranteeCoverOf==='function'?L().guaranteeCoverOf(r):r.cover)+'</td>'
        +'<td class="amt">'+fmt(r.commission)+'</td><td>'+fmtDateShort(r.expiryDate)+'</td>'
        +'<td>'+statusBadge(r.status||'ساري',r.status==='مصادر'?'red':(r.status==='مفرج عنه'||r.status==='ملغي'||r.status==='منتهي')?'gray':'green')
        +(r.guaranteeCashPosted?' '+statusBadge('الغطاء مخصوم من '+(r.accountId?accountName(r.accountId):'حساب'),'blue')
          :' '+statusBadge('الغطاء لسه ما اتخصمش','amber'))
        +((typeof L().isGuaranteeActive!=='function'||L().isGuaranteeActive(r))&&days<0?' '+statusBadge('انتهى','gray')
          :(typeof L().isGuaranteeActive!=='function'||L().isGuaranteeActive(r))&&days<=30?' '+statusBadge('هينتهي خلال '+fmtCount(days)+' يوم','red'):'')+'</td>'
        +'<td><button class="btn gray small-btn" data-act="edit" data-what="guarantee" data-id="'+esc(r.id)+'">تعديل</button></td></tr>';
    }).join('')+'</tbody></table></div>';
  h+='</div>'+retentionReleaseForm(null)
    +'<div class="card"><h2>الاحتجازات (من المستخلصات)</h2>';
  if(!retentions.length) h+=emptyState('مفيش احتجازات مسجلة في المستخلصات');
  else h+='<div class="table-wrap"><table><thead><tr><th>الجهة</th><th>المشروع</th><th>رقم المستخلص</th>'
    +'<th class="amt">الاحتجاز</th><th>الاتجاه</th></tr></thead><tbody>'
    +retentions.map(b=>'<tr><td><b>'+esc(partyName(b.partyId))+'</b></td>'
      +'<td>'+esc(b.projectId?projectName(b.projectId):'—')+'</td><td>'+esc(b.number||'—')+'</td>'
      +'<td class="amt">'+fmt(b.retention)+'</td>'
      +'<td>'+(b.kind==='client_cert'?statusBadge('لينا عند العميل','green'):statusBadge('محتجزينه من المقاول / المورد','amber'))+'</td></tr>').join('')
    +'</tbody></table></div>';
  return h+'</div>';
};
AFTER.guarantees=function(){
  bindScopeFilter(); bindPartyProjectFilter($('#guarantee-form'));
  bindRetentionReleaseForm();
  const f=$('#guarantee-form'); if(!f) return;
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const item={ id:fd.get('id')||uid('grn'), kind:fd.get('kind'), projectId:fd.get('projectId'),
      bankName:fd.get('bankName').toString().trim(), amount:num(fd.get('amount')),
      cover:num(fd.get('cover')), commission:num(fd.get('commission')),
      issueDate:fd.get('issueDate'), expiryDate:fd.get('expiryDate'),
      partyId:fd.get('partyId')||null, status:fd.get('status'),
      accountId:fd.get('accountId')||null,
      guaranteeCashPosted:!!fd.get('guaranteeCashPosted'),
      releaseDate:fd.get('releaseDate')||null,statusDate:fd.get('releaseDate')||null,
      notes:(fd.get('notes')||'').toString().trim() };
    if(await save('saveGuarantee',{item:item},'اتحفظ خطاب الضمان')){ editItem={}; render(); }
  });
};

VIEWS.recurring=function(){
  const r=editItem.recurring||{};
  const rows=recurring();
  const dueList=rows.map(x=>({x:x,info:(typeof L().recurringDueInfo==='function')
      ?L().recurringDueInfo(S,x,todayISO()):null})).filter(o=>o.info&&o.info.isDue);
  let h=(dueList.length
      ? '<div class="alert amber">'+icon('repeat')+'<span>فيه <b>'+fmtCount(dueList.length)+'</b> مصروف متكرر مستحق لسه ما اترحّلش (شامل الشهور اللي فاتت) بإجمالي <b>'
        +money(dueList.reduce((s,o)=>s+num(o.info.amountDue!=null?o.info.amountDue:o.x.amount),0))
        +'</b> — دوس «رحّل مصروف الشهر» عشان يتسجل سند صرف فعلي.</span></div>' : '')
    +'<div class="stat-mini red" style="margin-bottom:22px"><div class="label">إجمالي المصروفات الثابتة كل شهر</div>'
    +'<div class="value">'+money(rows.filter(x=>x.active!==false).reduce((s,x)=>s+num(x.amount),0))+'</div></div>'
    +'<form id="recurring-form" class="card"><h2>'+(r.id?'تعديل مصروف متكرر':'مصروف متكرر جديد')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(r.id||'')+'"><div class="form-grid">'
    +field('اسم المصروف',inp('name',r.name,'text','required placeholder="مثال: إيجار المقر / مرتبات"'))
    +field('المبلغ كل شهر (جنيه)',inp('amount',r.amount,'number','step="0.01" min="0" required'))
    +field('البند',sel('category',options(payCategories(),r.category||'مصروفات إدارية')))
    +field('على مشروع',sel('projectId',options(dropdownProjects(r.projectId),r.projectId,null,'— مصروف عام —')))
    +field('يوم الاستحقاق في الشهر',inp('dayOfMonth',r.dayOfMonth||r.day||1,'number','min="1" max="31" required'))
    +field('يبدأ من تاريخ',inp('startDate',r.startDate||(r.startPeriod?r.startPeriod+'-01':''),'date'),
        'منه البرنامج يحسب الشهور اللي فاتت ولسه ما اتدفعتش')
    +field('الجهة المستحقة (اختياري)',sel('partyId',options(dropdownParties(r.partyId),r.partyId,p=>partyOptionLabel(p),'— من غير جهة —')))
    +'<div class="check-line"><input type="checkbox" name="active" '+(r.active===false?'':'checked')+'><span>شغال</span></div>'
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ</button>'
    +(r.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form><div class="card"><h2>المصروفات المتكررة</h2>';
  if(!rows.length) h+=emptyState('لسه مفيش مصروفات متكررة');
  else h+='<div class="table-wrap"><table><thead><tr><th>المصروف</th><th>البند</th><th>المشروع</th>'
    +'<th class="amt">المبلغ الشهري</th><th>يوم الاستحقاق</th><th>الحالة</th><th></th></tr></thead><tbody>'
    +rows.map(x=>'<tr><td><b>'+esc(x.name)+'</b></td><td>'+esc(x.category||'—')+'</td>'
      +'<td>'+esc(x.projectId?projectName(x.projectId):'عام')+'</td>'
      +'<td class="amt out">'+fmt(x.amount)+'</td><td>يوم '+fmtCount(x.dayOfMonth)+'</td>'
      +'<td>'+(x.active===false?statusBadge('موقوف','gray')
          :(()=>{ const info=(typeof L().recurringDueInfo==='function')
              ?L().recurringDueInfo(S,x,todayISO()):null;
            if(!info) return statusBadge('شغال','green');
            if(info.posted) return statusBadge('اترحّل لشهر '+info.periodKey+' ✓','green');
            if(info.isDue) return statusBadge('مستحق '+moneyPlain(info.amountDue!=null?info.amountDue:x.amount)
              +(info.count>1?' عن '+fmtCount(info.count)+' شهور':'')+' من '+fmtDateShort(info.dueDate),'amber');
            return statusBadge('شغال — يستحق '+fmtDateShort(info.dueDate),'green'); })())+'</td>'
      +'<td><div class="actions" style="margin:0">'
      +(()=>{ const info=(typeof L().recurringDueInfo==='function')
          ?L().recurringDueInfo(S,x,todayISO()):null;
        return (info&&info.posted)
          ? '<button class="btn gray small-btn" disabled>اترحّل الشهر ده ✓</button>'
          : '<button class="btn small-btn" data-act="post-recurring" data-id="'+esc(x.id)+'">رحّل مصروف الشهر</button>'; })()
      +'<button class="btn white small-btn" data-act="pay-recurring" data-id="'+esc(x.id)+'">دفع يدوي بسند</button>'
      +'<button class="btn gray small-btn" data-act="edit" data-what="recurring" data-id="'+esc(x.id)+'">تعديل</button>'
      +'</div></td></tr>').join('')+'</tbody></table></div>';
  return h+'</div>';
};
AFTER.recurring=function(){
  const f=$('#recurring-form'); if(!f) return;
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(f);
    const item={ id:fd.get('id')||uid('rec'), name:fd.get('name').toString().trim(),
      amount:num(fd.get('amount')), category:fd.get('category'),
      projectId:fd.get('projectId')||null, dayOfMonth:num(fd.get('dayOfMonth')),
      day:num(fd.get('dayOfMonth')), startDate:fd.get('startDate')||null,
      startPeriod:fd.get('startDate')?String(fd.get('startDate')).slice(0,7):null,
      partyId:fd.get('partyId')||null,
      active:!!fd.get('active') };
    if(!item.name) return fieldError(f,'[name="name"]','حقل «اسم المصروف» مطلوب — اكتبه الأول');
    if(await save('saveRecurring',{item:item},'اتحفظ المصروف المتكرر')){ editItem={}; render(); }
  });
};

/* ---------- 13) وضع المحاسب ----------
 * كل ما يرتبط بالمحاسبة هنا بس: دليل، قيود (منها العكسي
 * والافتتاحي)، ميزان، كشف حساب محاسبي، إقفال فترة، سجل
 * تدقيق، وعملات بأسعار معلنة. الوضع العادي ما يشوفش ده. */
let OPEN_LINES=null;
let MAN_LINES=null;
let ACCOUNTANT_JOURNAL_UI_CACHE=null;
function accountantJournalUi(){
  if(typeof L().accountantJournal!=='function') return journal();
  const day=todayISO();
  if(ACCOUNTANT_JOURNAL_UI_CACHE&&
      ACCOUNTANT_JOURNAL_UI_CACHE.state===S&&
      ACCOUNTANT_JOURNAL_UI_CACHE.day===day)
    return ACCOUNTANT_JOURNAL_UI_CACHE.entries;
  const entries=L().accountantJournal(S);
  ACCOUNTANT_JOURNAL_UI_CACHE={state:S,day:day,entries:entries};
  return entries;
}
/* ---------- المرحلة 4 (v14): مخازن ومشتريات ولوحة متابعة ----------
 * بلغة بسيطة لغير المحاسب: الشراء على المخزن والصرف على المشروع،
 * وكل رقم من نفس مصدر شاشته (Logic) فلا ازدواج ولا رقم يتيم.
 * القيود المحاسبية الناتجة في «وضع المحاسب» بس. */
const materials = () => (S && S.materials) || [];
const stockMoves = () => (S && S.stockMoves) || [];
const purchaseRequests = () => (S && S.purchaseRequests) || [];
const quotations = () => (S && S.quotations) || [];
const purchaseOrders = () => (S && S.purchaseOrders) || [];
const goodsReceipts = () => (S && S.goodsReceipts) || [];
const materialById = id => materials().find(m=>m.id===id);
const visibleMaterials = show => materials().filter(m=>show||!isArchived(m));
const suppliersList = () => parties().filter(p=>p.kind==='supplier'&&!isArchived(p));
function locLabel(locationId){
  if(typeof L().locationLabel==='function'){ try{ return L().locationLabel(S,locationId); }catch(e){} }
  return !locationId||locationId==='main'?'المخزن الرئيسي':'مخزن موقع '+projectName(locationId);
}
function locationOptions(selected){
  return options([{id:'main',name:'المخزن الرئيسي'}]
    .concat(dropdownProjects(selected).map(p=>({id:p.id,name:'مخزن موقع «'+p.name+'»'}))),
    selected||'main');
}
function materialOptions(selected){
  return options(materials().filter(m=>!isArchived(m)||m.id===selected),selected,
    m=>(m.code?m.code+' — ':'')+m.name+' ('+m.unit+')','— اختار الصنف —');
}
let PR_LINES=null;
function syncPrLines(){
  const rows=$$('[data-pr-line]');
  if(!rows.length) return;
  PR_LINES=rows.map(row=>({
    materialId:($('[data-v="materialId"]',row)||{}).value||'',
    description:(($('[data-v="description"]',row)||{}).value||'').trim(),
    unit:(($('[data-v="unit"]',row)||{}).value||'').trim(),
    qty:($('[data-v="qty"]',row)||{}).value||'',
    boqItemId:($('[data-v="boqItemId"]',row)||{}).value||''
  }));
}

VIEWS.warehouse=function(params){
  params=params||{};
  const sm=editItem.stockMove||{};
  const kind=params.moveKind||sm.kind||'in';
  const show=!!params.showArchived;
  const mat=editItem.material||{};
  const summary=(typeof L().stockSummary==='function')?L().stockSummary(S):[];
  const invValue=(typeof L().inventoryValue==='function')?L().inventoryValue(S):0;
  const low=materials().filter(m=>!isArchived(m)&&num(m.minQty)>0&&
    typeof L().stockBalance==='function'&&L().stockBalance(S,m.id).qty<num(m.minQty));
  let h='<div class="grid grid-4">'
    +'<div class="stat-mini blue"><div class="label">قيمة المخزون كله</div><div class="value">'+money(invValue)+'</div>'
    +'<div class="hint">بمتوسط تكلفة الشراء</div></div>'
    +'<div class="stat-mini green"><div class="label">أصناف المواد</div><div class="value"><span class="num">'+qtyFmt(visibleMaterials(false).length)+'</span> صنف</div></div>'
    +'<div class="stat-mini amber"><div class="label">أصناف قربت تخلص</div><div class="value"><span class="num">'+qtyFmt(low.length)+'</span> صنف</div>'
    +(low.length?'<div class="hint">'+esc(low.map(m=>m.name).join('، '))+'</div>':'')+'</div>'
    +'<div class="stat-mini blue"><div class="label">حركات المخزن</div><div class="value"><span class="num">'+qtyFmt(stockMoves().length)+'</span> حركة</div></div></div>'
    +'<div class="alert blue" style="margin-top:18px">'+icon('box')
    +'<span>المواد بتتشري على <b>المخزن</b> ويتسجل مستحق المورد عند الاستلام، وتكلفة المشروع بتتسجل لما المواد <b>تتصرف من المخزن على المشروع</b> — كده التكلفة بتتحسب مرة واحدة بس، ودفع المورد بيكون على المورد من غير مشروع.</span></div>';

  h+=exportToolbarHtml(['warehouseMaterials','stockMoves'],{section:'warehouse'})
    +'<form id="material-form" class="card" style="margin-top:22px"><h2>'
    +(mat.id?'تعديل صنف':'إضافة صنف مواد جديد')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(mat.id||'')+'"><div class="form-grid">'
    +field('اسم الصنف',inp('name',mat.name,'text','required placeholder="مثال: أسمنت بورتلاندي"'))
    +field('الوحدة',sel('unit',options((L().MATERIAL_UNITS||['عدد','طن','م3']),mat.unit||'عدد')))
    +field('الكود',inp('code',mat.code||'هيتولد تلقائيًا عند الحفظ','text','readonly'))
    +field('تنبيه لو الرصيد نزل عن',inp('minQty',mat.minQty||'','number','step="0.001" min="0" placeholder="اختياري"'),
      'هيظهر تنبيه في الرئيسية ولوحة المتابعة')
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('plus')+' حفظ الصنف</button>'
    +(mat.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';

  const kindTabs=[['in','وارد مخزن'],['issue','صرف على مشروع'],['return','مرتجع من مشروع'],['transfer','تحويل بين مخازن'],['supplier_return','مرتجع للمورد']];
  h+='<div class="card" style="margin-top:22px"><h2>'
    +(sm.id?'تعديل حركة مخزن '+esc(sm.number||''):'حركة مخزن')+'</h2>'
    +(sm.id?'<p class="muted">التعديل هيحفظ نفس الحركة ونفس رقم الإذن، ومستحق المورد المرتبط هيتحدث معاها.</p>':'')
    +'<div class="tabs">'+kindTabs.map(t=>'<button type="button" class="tab'+(kind===t[0]?' active':'')
      +'" data-act="stock-kind" data-kind="'+esc(t[0])+'">'+esc(t[1])+'</button>').join('')+'</div>'
    +'<form id="stock-form"><input type="hidden" name="id" value="'+esc(sm.id||'')+'">'
    +'<input type="hidden" name="kind" value="'+esc(kind)+'"><div class="form-grid">'
    +field('الصنف',sel('materialId',materialOptions(sm.materialId||'')))
    +field(kind==='in'?'داخل مخزن إيه؟':'من مخزن إيه؟',sel('locationId',locationOptions(sm.locationId||'main')))
    +field('الكمية',inp('qty',sm.qty||'','number','step="0.001" min="0" required placeholder="0"'))
    +field('التاريخ',inp('date',sm.date||todayISO(),'date','required'));
  if(kind==='in'){
    h+=field('سعر الوحدة (جنيه)',inp('unitPrice',sm.unitPrice||'','number','step="0.01" min="0" required placeholder="0"'))
      +field('المورد',sel('supplierId',options(suppliersList(),sm.supplierId||'',p=>partyOptionLabel(p),
        '— من غير مورد (رصيد افتتاحي) —')),
        'لو اخترت مورد هيتسجل مستحقه تلقائيًا بقيمة الوارد')
      +field('استحقاق دفع المورد',inp('dueDate',sm.dueDate||'','date'))
      +field('ضريبة قيمة مضافة (جنيه)',inp('vat',sm.vat||0,'number','step="0.01" min="0"'))
      +field('ضرائب مخصومة (جنيه)',inp('taxWithheld',sm.taxWithheld||0,'number','step="0.01" min="0"'))
      +field('نوع الضريبة المخصومة',sel('taxType',options([
          {id:'withholding',name:'خصم أرباح تجارية وصناعية'},{id:'schedule',name:'ضريبة جدول'},
          {id:'vat',name:'قيمة مضافة مخصومة'},{id:'prepaid',name:'مخصومة مقدمًا'}],sm.taxType||'withholding')))
      +field('نسبة احتجاز %',inp('retentionPct',sm.retentionPct==null?'':sm.retentionPct,'number','step="0.01" min="0" max="100"'),'سيبها فاضية أو صفر لو مفيش احتجاز')
      +field('احتجاز (جنيه)',inp('retention',sm.retention||0,'number','step="0.01" min="0"'))
      +field('غرامة / خصم (جنيه)',inp('penalty',sm.penalty||0,'number','step="0.01" min="0"'));
  }else if(kind==='transfer'){
    h+=field('هيتحول لمخزن إيه؟',sel('toLocationId',locationOptions(sm.toLocationId||'main')),
        'التحويل بينقل الرصيد بس ومش بيحمل تكلفة على مشروع');
  }else if(kind==='supplier_return'){
    const supplierBillings=billings().filter(b=>b.kind!=='client_cert'&&b.status!=='rejected'
      &&(!sm.supplierId||b.partyId===sm.supplierId));
    h+=field('المورد',sel('supplierId',options(suppliersList(),sm.supplierId||'',p=>partyOptionLabel(p),'— اختار المورد —')))
      +field('مرتبط بفاتورة / استلام (اختياري)',sel('billingId',
        options(supplierBillings,sm.billingId||'',b=>(BILLING_KINDS[b.kind]||'مستحق')+' '+(b.number||'')+' — '+partyName(b.partyId),
          '— من غير ربط —')),
        'المرتجع بينقص المخزون ومستحق المورد معًا');
  }else{
    const boqOpts=boqItems().map(b=>({id:b.id,
      name:projectName(b.projectId)+' — '+b.description}));
    h+=field(kind==='issue'?'هيتصرف على مشروع إيه؟':'راجع من مشروع إيه؟',
        sel('projectId',options(dropdownProjects(sm.projectId||''),sm.projectId||'',null,'— اختار المشروع —')))
      +field('على بند مقايسة (اختياري)',sel('boqItemId',
        options(boqOpts,sm.boqItemId||'',null,'— من غير بند —')),
        'البند لازم يكون من مقايسة نفس المشروع');
  }
  h+=field('المسؤول',inp('responsible',sm.responsible||'','text','placeholder="أمين المخزن / مهندس الموقع"'))
    +field('ملحوظة',inp('note',sm.note||''))
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' '
    +(sm.id?'حفظ تعديل الحركة':'تسجيل الحركة')+'</button>'
    +(sm.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form></div>';

  h+='<div class="card" style="margin-top:22px"><h2>أرصدة المخزون</h2>'
    +'<div class="filter-bar">'+archiveToggleHtml(show,archivedCount(materials()))+'</div>';
  if(!summary.length) h+=emptyState('لسه مفيش أرصدة — سجّل أول وارد مخزن');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>الصنف</th><th>المخزن</th>'
      +'<th class="amt">الرصيد</th><th class="amt">متوسط التكلفة</th><th class="amt">قيمة الرصيد</th><th></th></tr></thead><tbody>';
    summary.forEach(r=>{
      const m=r.material||{};
      const isLow=num(m.minQty)>0&&typeof L().stockBalance==='function'&&
        L().stockBalance(S,r.materialId).qty<num(m.minQty);
      h+='<tr><td><b>'+esc(m.name||'—')+'</b> <span class="muted">'+esc(m.code||'')+'</span>'
        +(isLow?' '+statusBadge('قرب يخلص','amber'):'')+'</td>'
        +'<td>'+esc(r.locationLabel)+'</td>'
        +'<td class="amt"><b>'+qtyFmt(r.qty)+'</b> '+esc(m.unit||'')+'</td>'
        +'<td class="amt">'+fmt(r.avgCost)+'</td>'
        +'<td class="amt"><b>'+fmt(r.value)+'</b></td>'
        +'<td><div class="actions" style="margin:0">'
        +'<button class="btn gray small-btn" data-act="edit" data-what="material" data-id="'+esc(r.materialId)+'">تعديل الصنف</button>'
        +archiveButtons('materials',m)+'</div></td></tr>';
    });
    h+='<tr class="total"><td colspan="4">إجمالي قيمة المخزون</td><td class="amt">'+fmt(invValue)+'</td><td></td></tr>'
      +'</tbody></table></div>';
  }
  const noMoves=visibleMaterials(show).filter(m=>!summary.some(r=>r.materialId===m.id));
  if(noMoves.length)
    h+='<p class="muted" style="margin-top:12px">أصناف لسه من غير رصيد: '
      +noMoves.map(m=>esc(m.name)+(isArchived(m)?' (مؤرشف)':'')
        +' <button class="btn gray small-btn" data-act="edit" data-what="material" data-id="'+esc(m.id)+'">تعديل</button>'
        +archiveButtons('materials',m)).join(' · ')+'</p>';
  h+='</div>';

  const moves=stockMoves().slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,50);
  h+='<div class="card" style="margin-top:22px"><h2>آخر حركات المخزن</h2>';
  if(!moves.length) h+=emptyState('لسه مفيش حركات مخزن');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>الحركة</th>'
      +'<th>الصنف</th><th class="amt">الكمية</th><th class="amt">القيمة</th><th>المخزن / المشروع</th></tr></thead><tbody>';
    moves.forEach(mv=>{
      const m=materialById(mv.materialId)||{};
      h+='<tr><td>'+fmtDateShort(mv.date)+'</td><td>'+esc(mv.number||'—')+'</td>'
        +'<td>'+statusBadge((L().STOCK_KIND||{})[mv.kind]||mv.kind,
          mv.kind==='in'?'green':mv.kind==='issue'?'amber':'blue')+'</td>'
        +'<td><b>'+esc(m.name||'—')+'</b></td>'
        +'<td class="amt">'+qtyFmt(mv.qty)+' '+esc(m.unit||'')+'</td>'
        +'<td class="amt">'+fmt(mv.amount)+'</td>'
        +'<td>'+esc(locLabel(mv.locationId))
        +(mv.toLocationId?' ← '+esc(locLabel(mv.toLocationId)):'')
        +(mv.projectId&&mv.kind!=='in'?' · '+esc(projectName(mv.projectId)):'')
        +(mv.supplierId?' · '+esc(partyName(mv.supplierId)):'')+'</td></tr>';
    });
    h+='</tbody></table></div>';
  }
  return h+'</div>';
};
AFTER.warehouse=function(){
  const mf=$('#material-form');
  if(mf) mf.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(mf);
    const item={id:fd.get('id')||undefined,name:fd.get('name').toString().trim(),
      unit:fd.get('unit'),minQty:num(fd.get('minQty'))};
    if(await save('saveMaterial',{item:item},'اتحفظ الصنف ✓')){ editItem={}; render(); }
  });
  const sf=$('#stock-form');
  if(sf) sf.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(sf);
    const item={id:fd.get('id')||undefined,kind:fd.get('kind'),materialId:fd.get('materialId'),
      locationId:fd.get('locationId'),qty:num(fd.get('qty')),date:fd.get('date'),
      unitPrice:num(fd.get('unitPrice')),supplierId:fd.get('supplierId')||null,
      dueDate:fd.get('dueDate')||null,projectId:fd.get('projectId')||null,
      boqItemId:fd.get('boqItemId')||null,
      toLocationId:fd.get('toLocationId')||null,billingId:fd.get('billingId')||null,
      vat:num(fd.get('vat')),taxWithheld:num(fd.get('taxWithheld')),
      taxType:fd.get('taxType')||undefined,
      retentionPct:(fd.get('retentionPct')==null||fd.get('retentionPct')==='')?undefined:num(fd.get('retentionPct')),
      retention:num(fd.get('retention')),penalty:num(fd.get('penalty')),
      responsible:(fd.get('responsible')||'').toString().trim(),
      note:(fd.get('note')||'').toString().trim()};
    const msg=item.kind==='in'?(item.supplierId
      ?'اتسجل الوارد ومستحق المورد ✓':'اتسجل وارد المخزن ✓')
      :item.kind==='issue'?'اتصرفت المواد واترحلت تكلفتها على المشروع ✓'
      :item.kind==='transfer'?'اتحولت المواد بين المخازن من غير تكلفة مشروع ✓'
      :item.kind==='supplier_return'?'اتسجل مرتجع المورد ونقص المخزون والمستحق معًا ✓'
      :'اتسجل مرتجع المواد ✓';
    if(await save('saveStockMove',{item:item},item.id?'اتحفظ تعديل حركة المخزن ✓':msg)){ editItem={}; render(); }
  });
};

VIEWS.purchasing=function(params){
  params=params||{};
  if(!PR_LINES) PR_LINES=[{materialId:'',description:'',unit:'عدد',qty:''}];
  const reqs=purchaseRequests().slice()
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const prEdit=editItem.purchaseRequest||{};
  const quoteEdit=editItem.quotation||{};
  const poEdit=editItem.purchaseOrder||{};
  const receiptEdit=editItem.goodsReceipt||{};
  const selReq=purchaseRequests().find(r=>r.id===(quoteEdit.requestId||params.prId))||
    reqs.find(r=>r.status==='approved')||null;
  const orders=purchaseOrders().slice()
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const selOrder=purchaseOrders().find(o=>o.id===(receiptEdit.orderId||params.orderId))||null;
  const receipts=goodsReceipts().slice()
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const openOrders=orders.filter(o=>o.status!=='cancelled'&&
    typeof L().purchaseOrderStatus==='function'&&
    L().purchaseOrderStatus(S,o).status!=='received');
  let h='<div class="grid grid-4">'
    +'<div class="stat-mini blue"><div class="label">طلبات شراء</div><div class="value"><span class="num">'+qtyFmt(reqs.length)+'</span> طلب</div>'
    +'<div class="hint">المعتمد منها: '+qtyFmt(reqs.filter(r=>r.status==='approved').length)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">أوامر توريد لسه ما كملتش</div><div class="value"><span class="num">'+qtyFmt(openOrders.length)+'</span> أمر</div></div>'
    +'<div class="stat-mini green"><div class="label">إذون استلام</div><div class="value"><span class="num">'+qtyFmt(receipts.length)+'</span> إذن</div></div>'
    +'<div class="stat-mini blue"><div class="label">قيمة المخزون</div><div class="value">'
    +money(typeof L().inventoryValue==='function'?L().inventoryValue(S):0)+'</div></div></div>'
    +'<div class="alert blue" style="margin-top:18px">'+icon('cart')
    +'<span>المشوار: <b>طلب شراء</b> ← اعتماد ← <b>عروض أسعار</b> ومقارنة واختيار ← <b>أمر توريد</b> ← <b>إذن استلام</b> يدخل المواد المخزن ويسجل مستحق المورد، والدفع بعدها بسند صرف على المورد مربوط بالاستلام.</span></div>';

  /* طلب شراء جديد */
  h+='<form id="pr-form" class="card" style="margin-top:22px"><h2>'
    +(prEdit.id?'تعديل طلب شراء '+esc(prEdit.number||''):'طلب شراء جديد')+'</h2>'
    +'<input type="hidden" name="id" value="'+esc(prEdit.id||'')+'">'
    +'<input type="hidden" name="status" value="'+esc(prEdit.status||'draft')+'">'
    +'<div class="form-grid">'
    +field('المشروع',sel('projectId',options(dropdownProjects(prEdit.projectId||''),prEdit.projectId||'',null,'— من غير مشروع محدد —')))
    +field('التاريخ',inp('date',prEdit.date||todayISO(),'date','required'))
    +field('محتاجينه إمتى؟',inp('neededDate',prEdit.neededDate||'','date'))
    +field('طلب بواسطة',inp('requestedBy',prEdit.requestedBy||'','text','placeholder="مهندس الموقع"'))
    +'</div><h3 style="margin:16px 0 8px">بنود الطلب</h3>'
    +PR_LINES.map((l,i)=>{
      const mat=l.materialId?materialById(l.materialId):null;
      const bal=mat&&typeof L().stockBalance==='function'?L().stockBalance(S,mat.id).qty:null;
      const boqOpts=(prEdit.projectId&&typeof L().effectiveBoqItems==='function'
        ?L().effectiveBoqItems(S,prEdit.projectId):[])
        .map(b=>({id:b.id,name:b.description}));
      return '<div class="dyn-row alloc" data-pr-line="'+i+'">'
      +'<div class="field"><label>صنف من المخزن</label><select data-v="materialId">'
      +materialOptions(l.materialId)+'</select>'
      +(mat?'<div class="hint">رصيد المخزن دلوقتي: <b>'+qtyFmt(bal)+' '+esc(mat.unit||'')+'</b>'
        +(num(mat.minQty)>0&&bal<num(mat.minQty)?' — '+statusBadge('قرب يخلص','amber'):'')+'</div>':'')
      +'</div>'
      +'<div class="field"><label>أو وصف البند</label><input data-v="description" type="text" value="'+esc(l.description)+'" placeholder="مثال: حديد تسليح 12مم"></div>'
      +'<div class="field"><label>الوحدة</label><select data-v="unit">'
      +options((L().MATERIAL_UNITS||['عدد']),l.unit||'عدد')+'</select></div>'
      +'<div class="field"><label>الكمية</label><input data-v="qty" type="number" step="0.001" min="0" value="'+esc(l.qty)+'" placeholder="0"></div>'
      +'<div class="field"><label>على بند مقايسة (اختياري)</label><select data-v="boqItemId">'
      +options(boqOpts,l.boqItemId||'',null,'— من غير بند —')+'</select>'
      +'<div class="hint">من مقايسة مشروع الطلب — تجاوزه تنبيه فقط ومش هيمنع الحفظ أو الاعتماد</div></div>'
      +'<button type="button" class="btn-remove" data-act="pr-del-line" data-row="'+i+'" title="حذف البند">✕</button></div>';
    }).join('')
    +'<div class="actions"><button type="button" class="btn white" data-act="pr-add-line">'+icon('plus')+' بند تاني</button>'
    +'<button class="btn" type="submit">'+icon('check')+' '
    +(prEdit.id?'حفظ تعديل طلب الشراء':'حفظ طلب الشراء (مسودة)')+'</button>'
    +(prEdit.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';

  /* قائمة الطلبات */
  h+='<div class="card" style="margin-top:22px"><h2>طلبات الشراء</h2>';
  if(!reqs.length) h+=emptyState('لسه مفيش طلبات شراء');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>الطلب</th><th>المشروع</th><th>البنود</th>'
      +'<th>الحالة</th><th></th></tr></thead><tbody>';
    reqs.forEach(r=>{
      const st=(L().PR_STATUS||{})[r.status]||r.status;
      h+='<tr><td><b>'+esc(r.number||'—')+'</b><br><span class="muted">'+fmtDateShort(r.date)
        +(r.neededDate?' · محتاجينه '+fmtDateShort(r.neededDate):'')+'</span></td>'
        +'<td>'+esc(r.projectId?projectName(r.projectId):'—')+'</td>'
        +'<td>'+(r.lines||[]).map(l=>esc(l.description)+' '+qtyFmt(l.qty)+' '+esc(l.unit||'')).join('<br>')
        +(()=>{ if(typeof L().purchaseRequestStockInfo!=='function') return '';
          const info=L().purchaseRequestStockInfo(S,r);
          if(!info) return '';
          return info.lines.map(x=>{
            const bitsHtml=[];
            if(x.status==='enough') bitsHtml.push(statusBadge('الرصيد يكفي ('+qtyFmt(x.balanceQty)+' '+esc(x.unit)+')','green'));
            else if(x.status==='partial') bitsHtml.push(statusBadge('الرصيد جزئي — ناقص '+qtyFmt(x.shortageQty)+' '+esc(x.unit),'amber'));
            else if(x.status==='none') bitsHtml.push(statusBadge('مفيش رصيد في المخزن','red'));
            else bitsHtml.push(statusBadge('مش مربوط بصنف مخزن','gray'));
            if(x.lowStock) bitsHtml.push(statusBadge('قرب يخلص','amber'));
            if(x.siteQty!==null&&x.material) bitsHtml.push('<span class="muted">في مخزن الموقع '+qtyFmt(x.siteQty)+'</span>');
            if(x.boqDescription) bitsHtml.push('<span class="muted">بند مقايسة: '+esc(x.boqDescription)
              +(x.boqRemainingQty!==null?' · متبقي '+qtyFmt(x.boqRemainingQty)+' '+esc(x.unit):'')+'</span>');
            (x.warnings||[]).forEach(w=>bitsHtml.push(statusBadge(w,'amber')));
            return '<br>'+bitsHtml.join(' ');
          }).join(''); })()
        +'</td>'
        +'<td>'+statusBadge(st,r.status==='approved'?'green':r.status==='rejected'?'red':'amber')+'</td>'
        +'<td><div class="actions" style="margin:0">'
        +(r.status!=='approved'&&can('purchasing','edit')&&can('purchasing','approve')?'<button class="btn small-btn" data-act="pr-status" data-id="'+esc(r.id)+'" data-status="approved">اعتماد</button>':'')
        +(r.status!=='rejected'&&can('purchasing','edit')?'<button class="btn white small-btn" data-act="pr-status" data-id="'+esc(r.id)+'" data-status="rejected">رفض</button>':'')
        +(r.status==='approved'?'<button class="btn blue small-btn" data-act="nav" data-view="purchasing" data-pr="'+esc(r.id)+'">عروض الأسعار</button>':'')
        +'</div></td></tr>';
    });
    h+='</tbody></table></div>';
  }
  h+='</div>';

  /* عروض الأسعار للطلب المختار */
  if(selReq&&(selReq.status==='approved'||quoteEdit.id)){
    const cmp=(typeof L().compareQuotations==='function')
      ?L().compareQuotations(S,selReq.id):[];
    h+='<div class="card" style="margin-top:22px"><h2>عروض أسعار '+esc(selReq.number||'')+'</h2>'
      +'<p class="muted">مقارنة العروض على نفس بنود الطلب — الأرخص أولًا. اختار عرض واعمل منه أمر توريد.</p>';
    if(!cmp.length) h+=emptyState('لسه مفيش عروض على الطلب ده — ضيف أول عرض تحت');
    else{
      h+='<div class="table-wrap"><table><thead><tr><th>المورد</th><th class="amt">إجمالي العرض</th>'
        +'<th class="amt">الفرق عن الأرخص</th><th>مدة التوريد</th><th>صالح لحد</th><th>الحالة</th><th></th></tr></thead><tbody>';
      cmp.forEach(r=>{
        const q=r.quotation;
        h+='<tr><td><b>'+esc(r.supplier?r.supplier.name:partyName(q.supplierId))+'</b>'
          +(r.isCheapest?' '+statusBadge('الأرخص','green'):'')
          +'<br><span class="muted">'+esc(q.number||'')+'</span></td>'
          +'<td class="amt"><b>'+fmt(r.total)+'</b></td>'
          +'<td class="amt">'+(r.diffFromCheapest?fmt(r.diffFromCheapest):'—')+'</td>'
          +'<td>'+(q.deliveryDays?fmt(q.deliveryDays)+' يوم':'—')+'</td>'
          +'<td>'+fmtDateShort(q.validUntil)+'</td>'
          +'<td>'+statusBadge((L().QUOTE_STATUS||{})[r.status]||r.status,
            r.status==='selected'?'green':'gray')
            +(r.hasOrder?' '+statusBadge('اتعمل أمر توريد','blue'):'')+'</td>'
          +'<td><div class="actions" style="margin:0">'
          +(r.status!=='selected'&&!r.hasOrder
            ?(can('purchasing','approve')?'<button class="btn small-btn" data-act="quote-select" data-id="'+esc(q.id)+'">اختيار العرض ده</button>':''):'')
          +'</div></td></tr>';
      });
      h+='</tbody></table></div>';
    }
    const selected=cmp.find(r=>r.status==='selected'&&!r.hasOrder);
    if(selected){
      h+='<form id="po-form" style="margin-top:18px"><h3>أمر توريد من العرض المعتمد — '
        +esc(selected.supplier?selected.supplier.name:'')+' بإجمالي '+money(selected.total)+'</h3>'
        +'<input type="hidden" name="quotationId" value="'+esc(selected.quotation.id)+'">'
        +'<div class="form-grid">'
        +field('تاريخ الأمر',inp('date',todayISO(),'date','required'))
        +field('التوريد المتوقع',inp('expectedDate',
          selected.quotation.deliveryDays&&typeof L().addDays==='function'
            ?L().addDays(todayISO(),selected.quotation.deliveryDays):'','date'))
        +'</div><div class="actions"><button class="btn" type="submit">'
        +icon('check')+' إصدار أمر التوريد</button></div></form>';
    }
    const quoteLines=quoteEdit.id?(quoteEdit.lines||[]):(selReq.lines||[]);
    h+='<form id="quote-form" style="margin-top:18px"><h3>'
      +(quoteEdit.id?'تعديل عرض سعر '+esc(quoteEdit.number||''):'إضافة عرض سعر')+'</h3>'
      +'<input type="hidden" name="id" value="'+esc(quoteEdit.id||'')+'">'
      +'<input type="hidden" name="status" value="'+esc(quoteEdit.status||'received')+'">'
      +'<input type="hidden" name="requestId" value="'+esc(selReq.id)+'">'
      +'<div class="form-grid">'
      +field('المورد',sel('supplierId',options(suppliersList(),quoteEdit.supplierId||'',p=>partyOptionLabel(p),'— اختار المورد —')))
      +field('تاريخ العرض',inp('date',quoteEdit.date||todayISO(),'date','required'))
      +field('صالح لحد',inp('validUntil',quoteEdit.validUntil||'','date'))
      +field('مدة التوريد (يوم)',inp('deliveryDays',quoteEdit.deliveryDays||'','number','min="0" placeholder="مثال: 7"'))
      +'</div>'
      +quoteLines.map((l,i)=>'<div class="dyn-row alloc" data-quote-line="'+i+'">'
        +'<input type="hidden" data-v="materialId" value="'+esc(l.materialId||'')+'">'
        +'<input type="hidden" data-v="boqItemId" value="'+esc(l.boqItemId||'')+'">'
        +(l.boqDescription?'<div class="hint">بند مقايسة: '+esc(l.boqDescription)+'</div>':'')
        +'<div class="field"><label>البند</label><input data-v="description" type="text" value="'+esc(l.description)+'"></div>'
        +'<div class="field"><label>الوحدة</label><input data-v="unit" type="text" value="'+esc(l.unit||'')+'"></div>'
        +'<div class="field"><label>الكمية</label><input data-v="qty" type="number" step="0.001" min="0" value="'+esc(l.qty)+'"></div>'
        +'<div class="field"><label>سعر الوحدة (جنيه)</label><input data-v="unitPrice" type="number" step="0.01" min="0" placeholder="0" value="'+esc(l.unitPrice||'')+'"></div>'
        +'</div>').join('')
      +'<div class="check-line"><input type="checkbox" name="partialQuote" '+(quoteEdit.partialQuote?'checked':'')+'><span>ده عرض جزئي — المورد مسعّر جزء بس من بنود الطلب</span></div>'
      +'<div class="actions"><button class="btn" type="submit">'+icon('plus')+' '
      +(quoteEdit.id?'حفظ تعديل عرض السعر':'حفظ عرض السعر')+'</button>'
      +(quoteEdit.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
      +'</div></form></div>';
  }

  /* أوامر التوريد والاستلام */
  h+='<div class="card" style="margin-top:22px"><h2>أوامر التوريد</h2>';
  if(!orders.length) h+=emptyState('لسه مفيش أوامر توريد — اعتمد طلب واختار عرض سعر');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>الأمر</th><th>المورد</th><th>المشروع</th>'
      +'<th class="amt">قيمة الأمر</th><th class="amt">استلم</th><th class="amt">الباقي</th>'
      +'<th>التوريد المتوقع</th><th>الحالة</th><th></th></tr></thead><tbody>';
    orders.forEach(o=>{
      const st=(typeof L().purchaseOrderStatus==='function')
        ?L().purchaseOrderStatus(S,o):{statusLabel:'',receivedValue:0,remainingValue:0};
      const late=o.status!=='cancelled'&&st.status!=='received'&&
        o.expectedDate&&o.expectedDate<todayISO();
      h+='<tr><td><b>'+esc(o.number||'—')+'</b><br><span class="muted">'+fmtDateShort(o.date)+'</span></td>'
        +'<td>'+esc(partyName(o.supplierId))+'</td>'
        +'<td>'+esc(o.projectId?projectName(o.projectId):'—')+'</td>'
        +'<td class="amt"><b>'+fmt(o.total)+'</b></td>'
        +'<td class="amt in">'+fmt(st.receivedValue)+'</td>'
        +'<td class="amt '+(st.remainingValue>0?'out':'in')+'">'+fmt(st.remainingValue)+'</td>'
        +'<td>'+fmtDateShort(o.expectedDate)+(late?' '+statusBadge('متأخر','red'):'')+'</td>'
        +'<td>'+statusBadge(st.statusLabel,st.status==='received'?'green':st.status==='cancelled'?'red':'amber')+'</td>'
        +'<td><div class="actions" style="margin:0">'
        +(o.status!=='cancelled'&&st.status!=='received'
          ?'<button class="btn small-btn" data-act="nav" data-view="purchasing" data-order="'+esc(o.id)+'">إذن استلام</button>':'')
        +(o.status!=='cancelled'&&st.status==='open'
          ?'<button class="btn white small-btn" data-act="po-cancel" data-id="'+esc(o.id)+'">إلغاء الأمر</button>':'')
        +'</div></td></tr>';
    });
    h+='</tbody></table></div>';
  }
  if(poEdit.id){
    h+='<form id="po-edit-form" style="margin-top:18px"><h3>تعديل أمر توريد '
      +esc(poEdit.number||'')+'</h3>'
      +'<p class="muted">بنود الأمر وأسعاره جاية من عرض السعر المعتمد فمش بتتغير من هنا — عدّل التاريخ والتوريد المتوقع والملحوظة، ولو البنود غلط إلغِ الأمر واعمل واحد جديد من عرض مصحح.</p>'
      +'<input type="hidden" name="id" value="'+esc(poEdit.id)+'"><div class="form-grid">'
      +field('تاريخ الأمر',inp('date',poEdit.date||todayISO(),'date','required'))
      +field('التوريد المتوقع',inp('expectedDate',poEdit.expectedDate||'','date'))
      +field('ملحوظة',inp('note',poEdit.note||''))
      +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')
      +' حفظ تعديل أمر التوريد</button>'
      +'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button></div></form>'
      +attachmentsHtml('purchaseOrder',poEdit.id,'مرفقات أمر التوريد');
  }
  if(selOrder&&selOrder.status!=='cancelled'){
    const st=L().purchaseOrderStatus(S,selOrder);
    if(st.status!=='received'||receiptEdit.id){
      const receiptLines=receiptEdit.id?(receiptEdit.lines||[])
        :st.lines.filter(l=>l.remainingQty>0).map(l=>Object.assign({},l,{qty:l.remainingQty}));
      h+='<form id="receipt-form" style="margin-top:18px"><h3>'
        +(receiptEdit.id?'تعديل إذن استلام '+esc(receiptEdit.number||''):'إذن استلام على '
        +esc(selOrder.number||''))+' من '+esc(partyName(selOrder.supplierId))+'</h3>'
        +'<p class="muted">الاستلام يدخل المواد المخزن ويسجل مستحق المورد في نفس الخطوة. '
        +(receiptEdit.id?'التعديل هيحفظ نفس الإذن ونفس رقم المستحق ويحدّث المخزن والمورد معًا.'
          :'الكميات اللي تحت هي الباقي من الأمر — عدّلها لو الاستلام جزئي.')+'</p>'
        +'<input type="hidden" name="id" value="'+esc(receiptEdit.id||'')+'">'
        +'<input type="hidden" name="orderId" value="'+esc(selOrder.id)+'">'
        +'<div class="form-grid">'
        +field('تاريخ الاستلام',inp('date',receiptEdit.date||todayISO(),'date','required'))
        +field('يدخل مخزن إيه؟',sel('locationId',
          locationOptions(receiptEdit.locationId||selOrder.projectId||'main')))
        +field('استحقاق دفع المورد',inp('dueDate',receiptEdit.dueDate||'','date'))
        +field('استلم بواسطة',inp('receivedBy',receiptEdit.receivedBy||'','text','placeholder="أمين المخزن"'))
        +field('ضريبة قيمة مضافة (جنيه)',inp('vat',receiptEdit.vat||0,'number','step="0.01" min="0"'))
        +field('ضرائب مخصومة (جنيه)',inp('taxWithheld',receiptEdit.taxWithheld||0,'number','step="0.01" min="0"'))
        +field('نوع الضريبة المخصومة',sel('taxType',options([
            {id:'withholding',name:'خصم أرباح تجارية وصناعية'},{id:'schedule',name:'ضريبة جدول'},
            {id:'vat',name:'قيمة مضافة مخصومة'},{id:'prepaid',name:'مخصومة مقدمًا'}],receiptEdit.taxType||'withholding')))
        +field('نسبة احتجاز %',inp('retentionPct',receiptEdit.retentionPct==null?'':receiptEdit.retentionPct,'number','step="0.01" min="0" max="100"'),'سيبها فاضية أو صفر لو مفيش احتجاز')
        +field('احتجاز (جنيه)',inp('retention',receiptEdit.retention||0,'number','step="0.01" min="0"'))
        +field('غرامة / خصم (جنيه)',inp('penalty',receiptEdit.penalty||0,'number','step="0.01" min="0"'))
        +'</div>'
        +receiptLines.map(l=>'<div class="dyn-row alloc" data-receipt-line>'
          +'<input type="hidden" data-v="materialId" value="'+esc(l.materialId||'')+'">'
          +'<input type="hidden" data-v="boqItemId" value="'+esc(l.boqItemId||'')+'">'
          +'<div class="field"><label>البند'+(l.remainingQty!=null&&!receiptEdit.id?' (باقي '+qtyFmt(l.remainingQty)+' '+esc(l.unit||'')+')':'')+'</label>'
          +'<input data-v="description" type="text" value="'+esc(l.description)+'"></div>'
          +'<div class="field"><label>الوحدة</label><input data-v="unit" type="text" value="'+esc(l.unit||'')+'"></div>'
          +'<div class="field"><label>الكمية المستلمة</label><input data-v="qty" type="number" step="0.001" min="0" value="'+esc(l.qty)+'"></div>'
          +'<div class="field"><label>سعر الوحدة (جنيه)</label><input data-v="unitPrice" type="number" step="0.01" min="0" value="'+esc(l.unitPrice)+'"></div>'
          +'</div>').join('')
        +'<div class="actions"><button class="btn" type="submit">'+icon('check')
        +(receiptEdit.id?' حفظ تعديل الاستلام':' تسجيل الاستلام (مخزن + مستحق مورد)')+'</button>'
        +(receiptEdit.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
        +'</div></form>'
        +(receiptEdit.id?attachmentsHtml('goodsReceipt',receiptEdit.id,
          'مرفقات إذن الاستلام (صورة الفاتورة / إذن التسليم)'):'');
    }
  }
  h+='</div>';

  /* إذون الاستلام */
  h+='<div class="card" style="margin-top:22px"><h2>إذون الاستلام ومستحقات الموردين منها</h2>';
  if(!receipts.length) h+=emptyState('لسه مفيش استلامات مواد');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>الإذن</th><th>المورد</th><th>المخزن</th>'
      +'<th class="amt">القيمة</th><th class="amt">اتدفع</th><th class="amt">المتبقي للمورد</th><th></th></tr></thead><tbody>';
    receipts.forEach(g=>{
      const bil=billings().find(b=>b.id===g.billingId);
      const paid=bil&&typeof L().billingPaid==='function'?L().billingPaid(S,bil):0;
      const rem=bil&&typeof L().billingRemaining==='function'?L().billingRemaining(S,bil):num(g.total);
      h+='<tr><td><b>'+esc(g.number||'—')+'</b><br><span class="muted">'+fmtDateShort(g.date)+'</span></td>'
        +'<td>'+esc(partyName(g.supplierId))+'</td>'
        +'<td>'+esc(locLabel(g.locationId))+'</td>'
        +'<td class="amt"><b>'+fmt(g.total)+'</b></td>'
        +'<td class="amt in">'+fmt(paid)+'</td>'
        +'<td class="amt '+(rem>0?'out':'in')+'"><b>'+fmt(rem)+'</b></td>'
        +'<td><div class="actions" style="margin:0">'
        +(rem>0?'<button class="btn red small-btn" data-act="nav" data-view="voucher" data-kind="payment" data-party="'+esc(g.supplierId)+'">دفع للمورد</button>':'')
        +'<button class="btn white small-btn" data-act="nav" data-view="party" data-id="'+esc(g.supplierId)+'" data-tab="statement">'+icon('doc')+' كشف المورد</button>'
        +'</div></td></tr>';
    });
    h+='</tbody></table></div>'
      +'<p class="muted" style="margin-top:10px">عند الدفع اختار المورد واربط الدفعة بإذن الاستلام من خانة «على مستخلص / فاتورة إيه؟» ومن غير مشروع — تكلفة المشروع بتتسجل عند صرف المواد من المخزن.</p>';
  }
  return h+'</div>';
};
AFTER.purchasing=function(){
  const prf=$('#pr-form');
  if(prf&&prf.projectId) prf.projectId.addEventListener('change',()=>{
    syncPrLines();
    editItem={purchaseRequest:{id:prf.id.value||undefined,
      projectId:prf.projectId.value||null,date:prf.date.value,
      neededDate:prf.neededDate.value||null,
      requestedBy:prf.requestedBy.value,status:prf.status.value}};
    PR_LINES=(PR_LINES||[]).map(l=>Object.assign({},l,{boqItemId:''}));
    render();
  });
  if(prf) prf.addEventListener('submit',async e=>{
    e.preventDefault(); syncPrLines();
    const fd=new FormData(prf);
    const item={id:fd.get('id')||undefined,projectId:fd.get('projectId')||null,date:fd.get('date'),
      neededDate:fd.get('neededDate')||null,
      requestedBy:fd.get('requestedBy').toString().trim(),
      status:fd.get('status')||'draft',
      lines:(PR_LINES||[]).map(l=>({materialId:l.materialId||null,
        description:l.description,unit:l.unit,qty:num(l.qty),
        boqItemId:l.boqItemId||null}))};
    if(await save('savePurchaseRequest',{item:item},
        item.id?'اتحفظ تعديل طلب الشراء ✓':'اتحفظ طلب الشراء مسودة ✓ — اعتمده من القائمة تحت')){
      PR_LINES=null; editItem={}; render();
    }
  });
  const qf=$('#quote-form');
  if(qf) qf.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(qf);
    const lines=$$('[data-quote-line]',qf).map(row=>({
      materialId:($('[data-v="materialId"]',row)||{}).value||null,
      boqItemId:($('[data-v="boqItemId"]',row)||{}).value||null,
      description:(($('[data-v="description"]',row)||{}).value||'').trim(),
      unit:(($('[data-v="unit"]',row)||{}).value||'').trim(),
      qty:num(($('[data-v="qty"]',row)||{}).value),
      unitPrice:num(($('[data-v="unitPrice"]',row)||{}).value)}));
    const item={id:fd.get('id')||undefined,requestId:fd.get('requestId'),supplierId:fd.get('supplierId'),
      date:fd.get('date'),validUntil:fd.get('validUntil')||null,
      deliveryDays:num(fd.get('deliveryDays')),status:fd.get('status')||'received',partialQuote:!!fd.get('partialQuote'),lines:lines};
    if(await save('saveQuotation',{item:item},
        item.id?'اتحفظ تعديل عرض السعر ✓':'اتحفظ عرض السعر ✓')){ editItem={}; render(); }
  });
  const pof=$('#po-form');
  if(pof) pof.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(pof);
    const r=await save('createPurchaseOrder',{quotationId:fd.get('quotationId'),
      date:fd.get('date'),expectedDate:fd.get('expectedDate')||null},
      'اتصدر أمر التوريد ✓');
    if(r) render();
  });
  const poef=$('#po-edit-form');
  if(poef) poef.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(poef);
    if(await save('savePurchaseOrder',{id:fd.get('id'),date:fd.get('date'),
        expectedDate:fd.get('expectedDate')||null,
        note:(fd.get('note')||'').toString().trim()},
        'اتحفظ تعديل أمر التوريد ✓')){ editItem={}; render(); }
  });
  const rf=$('#receipt-form');
  if(rf) rf.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(rf);
    const lines=$$('[data-receipt-line]',rf).map(row=>({
      materialId:($('[data-v="materialId"]',row)||{}).value||null,
      boqItemId:($('[data-v="boqItemId"]',row)||{}).value||null,
      description:(($('[data-v="description"]',row)||{}).value||'').trim(),
      unit:(($('[data-v="unit"]',row)||{}).value||'').trim(),
      qty:num(($('[data-v="qty"]',row)||{}).value),
      unitPrice:num(($('[data-v="unitPrice"]',row)||{}).value)}))
      .filter(l=>l.qty>0);
    const item={id:fd.get('id')||undefined,orderId:fd.get('orderId'),date:fd.get('date'),
      locationId:fd.get('locationId'),dueDate:fd.get('dueDate')||null,
      receivedBy:fd.get('receivedBy').toString().trim(),lines:lines,
      vat:num(fd.get('vat')),taxWithheld:num(fd.get('taxWithheld')),
      taxType:fd.get('taxType')||undefined,
      retentionPct:(fd.get('retentionPct')==null||fd.get('retentionPct')==='')?undefined:num(fd.get('retentionPct')),
      retention:num(fd.get('retention')),penalty:num(fd.get('penalty'))};
    if(await save('saveGoodsReceipt',{item:item},
      item.id?'اتحفظ تعديل الاستلام: المخزن ومستحق المورد اتحدثوا ✓'
        :'اتسجل الاستلام: المواد دخلت المخزن ومستحق المورد اتسجل ✓')){
      view.params.orderId=''; editItem={}; render();
    }
  });
};

VIEWS.dashboard=function(){
  const d=(typeof L().dashboardSummary==='function')
    ?L().dashboardSummary(S,todayISO()):null;
  if(!d) return '<div class="card">'+emptyState('لوحة المتابعة مش متاحة')+'</div>';
  const t=d.totals;
  let h='<div class="grid grid-4">'
    +'<div class="stat-mini green"><div class="label">معايا كام (خزن وبنوك)</div><div class="value">'+money(t.liquidity)+'</div></div>'
    +'<div class="stat-mini blue"><div class="label">قيمة المخزون</div><div class="value">'+money(t.inventoryValue)+'</div>'
    +'<div class="hint">أوامر توريد لسه باقي منها: '+money(d.openOrders.remainingValue)+'</div></div>'
    +'<div class="stat-mini amber"><div class="label">الربح المتوقع لكل المشاريع</div><div class="value">'+money(t.expectedProfit)+'</div>'
    +'<div class="hint">تكلفة حتى الآن: '+money(t.actualCost)+' من عقود '+money(t.contractValue)+'</div></div>'
    +'<div class="stat-mini red"><div class="label">علينا التزامات</div><div class="value">'+money(t.obligationsTotal)+'</div>'
    +'<div class="hint">ومتأخر لينا عند العملاء: '+money(t.overdueClientsTotal)+'</div></div></div>'
    +homeAlerts()
    +siteTodayHtml()
    +managerDashboardHtml()
    +weeklyDigestHtml()
    +dueAlertsHtml({});

  h+='<div class="card" style="margin-top:22px"><h2>المشاريع: التكلفة والتنفيذ والربح المتوقع</h2>'
    +'<p class="muted">كل رقم هنا هو نفس رقم شاشة المشروع وكشفه: التكلفة = منصرف نقدي + مواد مصروفة من المخزن، '
    +'والمنفذ من بنود المقايسة والمستخلصات.</p>';
  if(!d.projects.length) h+=emptyState('لسه مفيش مشاريع');
  else{
    h+='<div class="table-wrap"><table><thead><tr><th>المشروع</th>'
      +'<th class="amt">قيمة العقد / المقايسة</th><th class="amt">التكلفة حتى الآن</th>'
      +'<th>المنفذ من المقايسة</th><th class="amt">مستخلصات لينا</th>'
      +'<th class="amt">استلمنا</th><th class="amt">علينا</th>'
      +'<th class="amt">الربح المتوقع</th><th></th></tr></thead><tbody>';
    d.projects.forEach(r=>{
      const pct=Math.min(100,Math.max(0,num(r.executedPct)));
      h+='<tr><td><b>'+esc(r.project.name)+'</b>'
        +(r.materialsCost?'<br><span class="muted">من التكلفة مواد مخزن: '+fmt(r.materialsCost)+'</span>':'')
        +'</td>'
        +'<td class="amt">'+fmt(r.contractValue)+'</td>'
        +'<td class="amt out"><b>'+fmt(r.actualCost)+'</b>'
        +'<br><span class="muted">'+fmtPct(r.costPctOfContract)+'% من العقد</span></td>'
        +'<td style="min-width:170px"><div class="progress-line"><div class="progress"><div style="width:'
        +pct+'%"></div></div><b class="num">'+fmtPct(r.executedPct)+'%</b></div>'
        +'<span class="muted">'+fmt(r.executedValue)+' من '+fmt(r.boqTotal)+'</span></td>'
        +'<td class="amt">'+fmt(r.certified)+'</td>'
        +'<td class="amt in">'+fmt(r.received)+'</td>'
        +'<td class="amt out">'+fmt(r.owed)+'</td>'
        +'<td class="amt '+(r.expectedProfit>=0?'in':'out')+'"><b>'+fmt(r.expectedProfit)+'</b></td>'
        +'<td><button class="btn blue small-btn" data-act="nav" data-view="project" data-id="'
        +esc(r.project.id)+'">ملخص المشروع</button></td></tr>';
    });
    h+='<tr class="total"><td>الإجمالي</td><td class="amt">'+fmt(t.contractValue)+'</td>'
      +'<td class="amt">'+fmt(t.actualCost)+'</td><td>'+fmt(t.executedValue)+'</td>'
      +'<td class="amt">'+fmt(t.certified)+'</td><td class="amt">'+fmt(t.received)+'</td>'
      +'<td class="amt">'+fmt(t.owed)+'</td><td class="amt">'+fmt(t.expectedProfit)+'</td><td></td></tr>'
      +'</tbody></table></div>';
  }
  h+='</div>';

  h+=projectComparisonHtml();
  const f=d.forecast;
  h+='<div class="card" style="margin-top:22px"><h2>التدفق النقدي المتوقع</h2>'
    +'<p class="muted">داخل متوقع من مستخلصات العملاء والشيكات الواردة والاحتجازات، وخارج متوقع '
    +'للموردين والمقاولين والشيكات الصادرة — الشيك المربوط بفاتورة أو مستخلص لنفس الجهة ما بيتحسبش مرتين. '
    +'الرصيد التراكمي بيبدأ من اللي معاك دلوقتي ('+money(f.liquidity)+').</p>'
    +'<div class="table-wrap"><table><thead><tr><th>الفترة</th><th class="amt">داخل متوقع</th>'
    +'<th class="amt">خارج متوقع</th><th class="amt">الصافي</th>'
    +'<th class="amt">الرصيد التراكمي المتوقع</th></tr></thead><tbody>';
  f.rows.forEach(r=>{
    h+='<tr><td><b>'+esc(r.label)+'</b></td>'
      +'<td class="amt in">'+fmt(r.in)+'</td>'
      +'<td class="amt out">'+fmt(r.out)+'</td>'
      +'<td class="amt '+(r.net>=0?'in':'out')+'"><b>'+fmt(r.net)+'</b></td>'
      +'<td class="amt '+(r.cumulative>=0?'':'out')+'"><b>'+fmt(r.cumulative)+'</b></td></tr>';
  });
  h+='<tr class="total"><td>الإجمالي</td><td class="amt">'+fmt(f.totalIn)+'</td>'
    +'<td class="amt">'+fmt(f.totalOut)+'</td><td class="amt">'+fmt(f.totalIn-f.totalOut)+'</td><td></td></tr>'
    +'</tbody></table></div></div>';
  return h;
};

VIEWS.accountant=function(params){
  const tab=params.tab||'chart';
  /* ج2: دخول تبويب القيود/التدقيق من تبويب أو شاشة تانية يبطل
   * كاشه الصفحي فيتجاب من جديد؛ إعادة الرسم جوه نفس التبويب
   * (بحث/صفحة/وصول رد) ما تبطلش حاجة. */
  const statePageCombo='accountant:'+tab;
  if(STATE_PAGE_COMBO!==statePageCombo){
    STATE_PAGE_COMBO=statePageCombo;
    if(tab==='journal') STATE_PAGE_CACHE.journal=null;
    if(tab==='audit') STATE_PAGE_CACHE.auditLog=null;
  }
  const tabs=[['chart','دليل الحسابات'],['journal','القيود التلقائية'],
    ['manual','القيود اليدوية'],['trial','ميزان المراجعة'],
    ['ledger','كشف حساب محاسبي'],['statements','قائمة الدخل والمركز المالي'],
    ['opening','القيود الافتتاحية'],['period','إقفال الفترة'],
    ['audit','سجل التدقيق'],['currencies','العملات']];
  const tabDatasets={chart:['chartAccounts'],journal:['journalEntries'],
    manual:['manualEntries'],trial:['trialBalance'],ledger:['accountLedgers'],
    statements:['incomeStatement','balanceSheet'],opening:['openingEntries'],
    period:['periodClosing'],audit:['auditLog'],currencies:['currencies']};
  let h='<div class="alert amber">'+icon('calc')
    +'<span>دي شاشة المحاسب — هنا بس هتلاقي مصطلحات مدين ودائن وسجل التدقيق وإقفال الفترة والقيود الافتتاحية. باقي البرنامج بلغة بسيطة.</span></div>'
    +(settings().closedThrough
      ? '<div class="alert red">'+icon('lock')+'<span>الفترة مقفلة لحد <b>'
        +fmtDateShort(settings().closedThrough)
        +'</b> — مفيش إنشاء أو تعديل أو إلغاء لحركات بتاريخ جواها.</span></div>'
      : '')
    +'<div class="tabs no-print">'+tabs.map(t=>
      '<button class="tab'+(tab===t[0]?' active':'')+'" data-act="tab" data-tab="'+esc(t[0])+'">'+esc(t[1])+'</button>').join('')+'</div>'
    +exportToolbarHtml(tabDatasets[tab]||[],{section:'accountant',
      kind:tab==='chart'?'chartAccounts':''});

  if(tab==='journal'){
    const jq=String(params.journalQ||'').trim();
    /* ج2: صفحة من getStatePage (بحث+صفحة) لو وصلت، وإلا العرض
     * المحلي الحالي من S أثناء التحميل/عند الفشل/وقت الطباعة.
     * الإجماليات وعدد النتائج من الرد على كل المفلتر لما يوصل. */
    const sp=ensureStatePage('journal',params);
    let rows,totalCount,totDebit,totCredit,pg;
    if(sp&&sp.result){
      rows=sp.result.rows;
      totalCount=Math.max(0,Math.round(num(sp.result.total)));
      totDebit=num(sp.result.totals&&sp.result.totals.debit);
      totCredit=num(sp.result.totals&&sp.result.totals.credit);
      pg=statePagePager(sp.result,params.journalPage);
    }else{
      const allRows=accountantJournalUi().slice()
        .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
      const filtered=jq?allRows.filter(j=>normAr([j.voucherNo,j.description,j.date,
          (j.lines||[]).map(l=>l.account+' '+l.code).join(' ')].join(' '))
          .includes(normAr(jq))):allRows;
      totalCount=filtered.length;
      totDebit=filtered.reduce((sum,j)=>sum+(j.lines||[])
        .reduce((x,l)=>x+num(l.debit),0),0);
      totCredit=filtered.reduce((sum,j)=>sum+(j.lines||[])
        .reduce((x,l)=>x+num(l.credit),0),0);
      pg=pageOf(filtered,params,'journalPage');
      rows=pg.rows;
    }
    h+='<div class="card">'+printHead('القيود اليومية التلقائية')+'<h2>القيود التلقائية ('+fmtCount(totalCount)+')</h2>'
      +'<p class="muted">كل عملية قبض أو صرف بتولّد قيدها لوحدها — بما فيها ترحيل الشيكات ويومية العمال والمصروفات المتكررة واسترداد الاحتجاز — وكل مستخلص له قيده. إلغاء سند ما بيحذفش قيده: بيظهر قيد عكسي بتاريخ الإلغاء وسببه، والقيود الافتتاحية باينة بعلامتها. كل القيود متوازنة وبالجنيه.</p>'
      +'<div class="filter-bar no-print"><div class="search-box" style="flex:1;min-width:240px">'
      +'<input id="journal-search" type="text" placeholder="دوّر برقم إذن أو حساب أو بيان..." value="'+esc(jq)+'"></div>'
      +'<span class="muted">إجمالي كل النتائج: مدين <b>'+money(totDebit)+'</b> — دائن <b>'+money(totCredit)+'</b></span>'
      +(sp&&sp.loading?'<span class="muted" role="status">جاري التحميل…</span>':'')
      +(sp&&sp.failed?'<span class="muted" role="status">تعذّر الجلب الصفحي — العرض الحالي من البيانات المحلية</span>':'')
      +'</div>'
      +'<div class="actions no-print">'+printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</div>';
    if(!totalCount) h+=emptyState(jq?'مفيش قيود مطابقة للبحث ده':'لسه مفيش قيود — سجّل عملية قبض أو صرف وهتلاقي قيدها هنا');
    else h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>الحساب</th>'
      +'<th>البيان</th><th class="amt">مدين</th><th class="amt">دائن</th></tr></thead><tbody>'
      +rows.map(j=>(j.lines||[]).map((l,i)=>'<tr>'
        +'<td>'+(i===0?fmtDateShort(j.date):'')+'</td>'
        +'<td>'+(i===0?esc(j.voucherNo||'—')
          +(j.type==='reversal'?' '+statusBadge('قيد عكسي','red'):'')
          +(j.type==='opening'?' '+statusBadge('افتتاحي','blue'):'')
          +(j.type==='manual'?' '+statusBadge('يدوي','amber'):''):'')+'</td>'
        +'<td>'+(num(l.credit)>0?'&nbsp;&nbsp;&nbsp;&nbsp;':'')+'<b>'+esc(l.account)+'</b>'
        +' <span class="muted num">'+esc(l.code||'')+'</span></td>'
        +'<td>'+(i===0?esc(j.description||'—'):'')+'</td>'
        +'<td class="amt">'+(num(l.debit)?fmt(l.debit):'—')+'</td>'
        +'<td class="amt">'+(num(l.credit)?fmt(l.credit):'—')+'</td></tr>').join('')).join('')
      +'<tr class="total"><td colspan="4">إجمالي كل نتائج البحث/الفلتر</td>'
      +'<td class="amt">'+fmt(totDebit)+'</td><td class="amt">'+fmt(totCredit)+'</td></tr>'
      +'</tbody></table></div>'+pagerHtml('journalPage',pg);
    return h+'</div>';
  }

  if(tab==='trial'){
    const rows=(typeof L().trialBalance==='function')
      ?L().trialBalance(accountantJournalUi()):[];
    let totD=0,totC=0;
    h+='<div class="card">'+printHead('ميزان المراجعة')+'<h2>ميزان المراجعة (بالجنيه)</h2>'
      +'<p class="muted">شامل القيود الافتتاحية والقيود العكسية لإلغاء السندات. حسابات العملات التانية أرصدتها منفصلة في تبويب «العملات» ومش مخلوطة هنا.</p>'
      +'<div class="actions no-print">'+printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</div>';
    if(!rows.length) h+=emptyState('لسه مفيش قيود عشان يطلع ميزان مراجعة');
    else{
      h+='<div class="table-wrap"><table><thead><tr><th>الكود</th><th>الحساب</th><th class="amt">إجمالي مدين</th>'
        +'<th class="amt">إجمالي دائن</th><th class="amt">رصيد مدين</th><th class="amt">رصيد دائن</th></tr></thead><tbody>';
      rows.forEach(r=>{
        totD+=num(r.debit); totC+=num(r.credit);
        const bal=num(r.balance);
        h+='<tr><td class="num">'+esc(r.code)+'</td><td><b>'+esc(r.account)+'</b></td>'
          +'<td class="amt">'+fmt(r.debit)+'</td><td class="amt">'+fmt(r.credit)+'</td>'
          +'<td class="amt">'+(bal>0?fmt(bal):'—')+'</td>'
          +'<td class="amt">'+(bal<0?fmt(-bal):'—')+'</td></tr>';
      });
      h+='<tr class="total"><td colspan="2">الإجمالي</td><td class="amt">'+fmt(totD)+'</td>'
        +'<td class="amt">'+fmt(totC)+'</td><td colspan="2">'
        +(Math.abs(totD-totC)<0.005?statusBadge('الميزان متوازن ✓','green'):statusBadge('فيه فرق '+moneyPlain(Math.abs(totD-totC)),'red'))
        +'</td></tr></tbody></table></div>';
    }
    return h+'</div>';
  }

  if(tab==='ledger'){
    const chart=effectiveChartUi();
    const code=params.ledgerCode||'1010';
    const led=(typeof L().accountLedger==='function')
      ?L().accountLedger(S,code,{from:params.ledgerFrom||'',to:params.ledgerTo||''}):{rows:[],balance:0,account:code};
    h+='<div class="card">'+printHead('كشف حساب محاسبي')+'<h2>كشف حساب محاسبي</h2>'
      +'<p class="muted">كل قيود حساب من دليل الحسابات بالرصيد الجاري — شامل الافتتاحي والعكسي.</p>'
      +'<form id="ledger-form" class="filter-bar"><div class="field" style="min-width:280px"><label>الحساب</label>'
      +'<select name="code">'+options(chart.map(c=>({id:c.code,name:c.code+' — '+c.name})),code)+'</select></div>'
      +'<div class="field"><label>من تاريخ</label><input name="from" type="date" value="'+esc(params.ledgerFrom||'')+'"></div>'
      +'<div class="field"><label>لحد تاريخ</label><input name="to" type="date" value="'+esc(params.ledgerTo||'')+'"></div>'
      +'<button class="btn" type="submit">اعرض</button>'
      +printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</form>';
    const lq=String(params.ledgerQ||'').trim();
    const ledAllRows=led.rows||[];
    const ledRows=lq?ledAllRows.filter(r=>normAr([r.voucherNo,r.description,r.date]
        .join(' ')).includes(normAr(lq))
        ||String(num(r.debit)||num(r.credit)).includes(lq)):ledAllRows;
    const ledPg=pageOf(ledRows,params,'ledgerPage');
    h+='<div class="filter-bar no-print"><div class="search-box" style="flex:1;min-width:240px">'
      +'<input id="ledger-search" type="text" placeholder="دوّر في الكشف برقم إذن أو بيان أو مبلغ..." value="'+esc(lq)+'"></div>'
      +'<span class="muted">'+fmtCount(ledRows.length)+' حركة مطابقة — الرصيد الختامي الرسمي على كل الفترة</span></div>';
    if(!ledRows.length) h+=emptyState(lq?'مفيش قيود مطابقة للبحث ده':'لسه مفيش قيود على الحساب ده في الفترة دي');
    else h+='<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>البيان</th>'
      +'<th class="amt">مدين</th><th class="amt">دائن</th><th class="amt">الرصيد</th></tr></thead><tbody>'
      +ledPg.rows.map(r=>'<tr><td>'+fmtDateShort(r.date)+'</td><td>'+esc(r.voucherNo||'—')
        +(r.type==='reversal'?' '+statusBadge('عكسي','red'):'')
        +(r.type==='opening'?' '+statusBadge('افتتاحي','blue'):'')
        +(r.type==='manual'?' '+statusBadge('يدوي','amber'):'')+'</td>'
        +'<td>'+esc(r.description||'—')+'</td>'
        +'<td class="amt">'+(num(r.debit)?fmt(r.debit):'—')+'</td>'
        +'<td class="amt">'+(num(r.credit)?fmt(r.credit):'—')+'</td>'
        +'<td class="amt"><b>'+fmt(r.balance)+'</b></td></tr>').join('')
      +'<tr class="total"><td colspan="5">رصيد آخر الفترة — '+esc(led.account)+'</td>'
      +'<td class="amt">'+fmt(led.closingBalance!=null?led.closingBalance:led.balance)+'</td></tr>'
      +'<tr class="total"><td colspan="5">الرصيد الحالي الكلي</td>'
      +'<td class="amt">'+fmt(led.currentBalance!=null?led.currentBalance:led.balance)+'</td></tr></tbody></table></div>'
      +pagerHtml('ledgerPage',ledPg);
    return h+'</div>';
  }


  if(tab==='manual'){
    const chart=effectiveChartUi().filter(c=>c.active!==false);
    const edit=editItem.manual||{};
    if(!MAN_LINES||MAN_LINES.editId!==(edit.id||''))
      MAN_LINES={editId:edit.id||'',
        lines:(edit.lines&&edit.lines.length?JSON.parse(JSON.stringify(edit.lines))
          :[{code:'5020',debit:'',credit:''},{code:'1010',debit:'',credit:''}])};
    const rows=manualEntries().slice()
      .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    h+='<div class="card"><h2>القيود اليدوية</h2>'
      +'<p class="muted">قيود تسوية أو أي قيد مش طالع من سند — على حسابات الدليل بما فيها حساباتك المضافة. لازم يكون متوازن، وبيدخل ميزان المراجعة وكشوف الحسابات وقائمة الدخل على طول، وإقفال الفترة بيحكمه زي أي حركة.</p>';
    if(!rows.length) h+=emptyState('لسه مفيش قيود يدوية');
    else h+='<div class="table-wrap"><table><thead><tr><th>الرقم</th><th>التاريخ</th><th>البيان</th>'
      +'<th>الأسطر</th><th class="amt">الإجمالي</th><th></th></tr></thead><tbody>'
      +rows.map(e=>'<tr><td><b>'+esc(e.voucherNo||'يدوي')+'</b></td>'
        +'<td>'+fmtDateShort(e.date)+'</td><td>'+esc(e.description||'—')+'</td>'
        +'<td>'+(e.lines||[]).map(l=>{
            const c=effectiveChartUi().find(x=>x.code===String(l.code));
            return esc(c?c.name:l.code)+' — '+(num(l.debit)>0?'مدين '+fmt(l.debit):'دائن '+fmt(l.credit));
          }).join('<br>')+'</td>'
        +'<td class="amt"><b>'+fmt((e.lines||[]).reduce((s2,l)=>s2+num(l.debit),0))+'</b></td>'
        +'<td><div class="actions" style="margin:0">'
        +'<button class="btn gray small-btn" data-act="edit" data-what="manual" data-id="'+esc(e.id)+'">تعديل</button>'
        +'<button class="btn white small-btn" style="color:var(--red-dark)" data-act="delete-manual" data-id="'+esc(e.id)+'">حذف</button>'
        +'</div></td></tr>').join('')
      +'</tbody></table></div>';
    h+='</div><form id="manual-form" class="card"><h2>'
      +(edit.id?'تعديل قيد يدوي':'قيد يدوي جديد')+'</h2>'
      +'<input type="hidden" name="id" value="'+esc(edit.id||'')+'"><div class="form-grid">'
      +field('التاريخ',inp('date',edit.date||todayISO(),'date','required'))
      +field('البيان',inp('description',edit.description,'text','placeholder="مثال: تسوية مصروفات مستحقة"'))
      +'</div><h3 style="margin:18px 0 10px">أسطر القيد</h3>'
      +MAN_LINES.lines.map((l,i)=>'<div class="form-grid journal-line" style="margin-bottom:12px">'
        +field('الحساب',sel('manCode_'+i,options(chart.map(c=>({id:c.code,name:c.code+' — '+c.name})),String(l.code))))
        +field('مدين (جنيه)',inp('manDebit_'+i,l.debit,'number','step="0.01" min="0"'))
        +field('دائن (جنيه)',inp('manCredit_'+i,l.credit,'number','step="0.01" min="0"'))
        +'<div class="field"><label>&nbsp;</label><button class="btn white small-btn" type="button" data-act="man-del-line" data-row="'+i+'">شيل السطر</button></div>'
        +'</div>').join('')
      +'<div id="manual-totals"></div>'
      +'<div class="actions"><button class="btn white" type="button" data-act="man-add-line">'+icon('plus')+' سطر كمان</button>'
      +'<button class="btn" type="submit">'+icon('check')+' حفظ القيد اليدوي</button>'
      +(edit.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
      +'</div></form>';
    return h;
  }

  if(tab==='statements'){
    const fin=(typeof L().financialStatements==='function')
      ?L().financialStatements(S,{from:params.finFrom||'',to:params.finTo||''}):null;
    h+='<form id="fin-period-form" class="card filter-bar"><div class="field"><label>قائمة الدخل من تاريخ</label>'
      +'<input name="from" type="date" value="'+esc(params.finFrom||'')+'"></div>'
      +'<div class="field"><label>لحد تاريخ</label><input name="to" type="date" value="'+esc(params.finTo||'')+'"></div>'
      +'<button class="btn" type="submit">اعرض الفترة</button>'
      +'<span class="muted">سيبهم فاضيين للتراكمي من البداية. المركز المالي بيطلع لحد تاريخ النهاية.</span></form>';
    if(!fin) return h+'<div class="card">'+emptyState('القوائم المالية مش متاحة')+'</div>';
    const stmtTableHtml=(title,groups,totalLabel,total)=>{
      let t='<div class="card">'+printHead(title)+'<h2>'+esc(title)+'</h2>'
        +'<div class="actions no-print">'+printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</div>'
        +'<div class="table-wrap"><table><thead><tr><th>الكود</th><th>الحساب</th><th class="amt">المبلغ (جنيه)</th></tr></thead><tbody>';
      groups.forEach(g=>{
        t+='<tr class="total"><td colspan="3">'+esc(g[0])+'</td></tr>'
          +(g[1].length?g[1].map(r=>'<tr><td class="num">'+esc(r.code)+'</td><td><b>'
            +esc(r.account)+'</b></td><td class="amt">'+fmt(g[2]*num(r.balance))+'</td></tr>').join('')
            :'<tr><td colspan="3" class="muted">مفيش أرصدة</td></tr>')
          +'<tr class="total"><td colspan="2">إجمالي '+esc(g[0])+'</td><td class="amt">'+fmt(g[3])+'</td></tr>';
      });
      t+='<tr class="total"><td colspan="2">'+esc(totalLabel)+'</td><td class="amt"><b>'+fmt(total)+'</b></td></tr>'
        +'</tbody></table></div></div>';
      return t;
    };
    const taxDue=(typeof L().taxPayableDetails==='function')?L().taxPayableDetails(S):null;
    if(taxDue) h+='<div class="alert '+(taxDue.total>0.005?'amber':'green')+'">'+icon('calc')
      +'<span><b>ضرائب مستحقة لسه ما اتسددتش:</b> قيمة مضافة صافي '+money(taxDue.vat)
      +' — ضريبة جدول '+money(taxDue.schedule)
      +' — خصم أرباح '+money(taxDue.withholding)
      +' — الإجمالي <b>'+money(taxDue.total)+'</b>. السداد من سند صرف وطبيعته «سداد ضرائب مستحقة».</span></div>';
    h+=stmtTableHtml('قائمة الدخل (بالجنيه)',
        [['الإيرادات',fin.groups.revenue,-1,fin.revenue],
         ['المصروفات',fin.groups.expense,1,fin.expenses]],
        fin.netProfit>=0?'صافي الربح':'صافي الخسارة',fin.netProfit)
      +stmtTableHtml('المركز المالي (بالجنيه)',
        [['الأصول',fin.groups.asset,1,fin.assets],
         ['الخصوم',fin.groups.liability,-1,fin.liabilities],
         ['حقوق الملكية',fin.groups.equity,-1,fin.equity]],
        'الخصوم + حقوق الملكية + صافي الربح/الخسارة',
        fin.liabilities+fin.equityWithProfit)
      +'<div class="alert '+(fin.balanced?'green':'red')+'">'
      +(fin.balanced?'✓ المركز المالي متوازن: الأصول = الخصوم + حقوق الملكية + صافي الربح/الخسارة'
        :'فيه فرق في المركز المالي — راجع القيود وميزان المراجعة')+'</div>';
    return h;
  }

  if(tab==='opening'){
    const chart=effectiveChartUi().filter(c=>c.active!==false);
    const edit=editItem.opening||{};
    if(!OPEN_LINES||OPEN_LINES.editId!==(edit.id||''))
      OPEN_LINES={editId:edit.id||'',
        lines:(edit.lines&&edit.lines.length?JSON.parse(JSON.stringify(edit.lines))
          :[{code:'1010',debit:'',credit:''},{code:'3010',debit:'',credit:''}])};
    const rows=openingEntries().slice()
      .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    h+='<div class="card"><h2>القيود الافتتاحية (أرصدة أول المدة)</h2>'
      +'<p class="muted">أرصدة الحسابات في تاريخ بداية الشغل على البرنامج. القيد لازم يكون متوازن (مدين = دائن) ويدخل ميزان المراجعة وكشوف الحسابات المحاسبية على طول.</p>';
    const openingRec=(typeof L().openingBalanceReconciliation==='function')
      ?L().openingBalanceReconciliation(S):null;
    if(openingRec){
      if(openingRec.derived)
        h+='<div class="alert green">'+icon('check')+'<span>مفيش قيد افتتاحي يدوي، فالبرنامج مولّد قيد افتتاحي تلقائي من أرصدة الحسابات والجهات والعهد القديمة قصاد رأس المال — كده المركز المالي بيبدأ من نفس أرصدة الشاشات.</span></div>';
      (openingRec.warnings||[]).forEach(w=>{
        h+='<div class="alert amber">'+icon('alert')+'<span>'+esc(w)+'</span></div>';
      });
      const diffs=(openingRec.rows||[]).filter(r=>Math.abs(num(r.difference))>=0.005);
      if(diffs.length) h+='<div class="table-wrap"><table><thead><tr><th>الكود</th><th>الحساب</th>'
        +'<th class="amt">المتوقع من الأرصدة الافتتاحية</th><th class="amt">المسجل في القيود الافتتاحية</th><th class="amt">الفرق</th></tr></thead><tbody>'
        +diffs.map(r=>'<tr><td class="num">'+esc(r.code)+'</td><td><b>'+esc(r.account)+'</b></td>'
          +'<td class="amt">'+fmt(r.expected)+'</td><td class="amt">'+fmt(r.recorded)+'</td>'
          +'<td class="amt out">'+fmt(r.difference)+'</td></tr>').join('')
        +'</tbody></table></div>';
    }
    if(!rows.length) h+=emptyState('لسه مفيش قيود افتتاحية');
    else h+='<div class="table-wrap"><table><thead><tr><th>الرقم</th><th>التاريخ</th><th>البيان</th>'
      +'<th>الأسطر</th><th class="amt">الإجمالي</th><th></th></tr></thead><tbody>'
      +rows.map(e=>'<tr><td><b>'+esc(e.voucherNo||'افتتاحي')+'</b></td>'
        +'<td>'+fmtDateShort(e.date)+'</td><td>'+esc(e.description||'—')+'</td>'
        +'<td>'+(e.lines||[]).map(l=>{
            const c=chart.find(x=>x.code===String(l.code));
            return esc((c?c.name:l.code))+' — '+(num(l.debit)>0?'مدين '+fmt(l.debit):'دائن '+fmt(l.credit));
          }).join('<br>')+'</td>'
        +'<td class="amt"><b>'+fmt((e.lines||[]).reduce((s2,l)=>s2+num(l.debit),0))+'</b></td>'
        +'<td><div class="actions" style="margin:0">'
        +'<button class="btn gray small-btn" data-act="edit" data-what="opening" data-id="'+esc(e.id)+'">تعديل</button>'
        +'<button class="btn white small-btn" style="color:var(--red-dark)" data-act="delete-opening" data-id="'+esc(e.id)+'">حذف</button>'
        +'</div></td></tr>').join('')
      +'</tbody></table></div>';
    h+='</div><form id="opening-form" class="card"><h2>'
      +(edit.id?'تعديل قيد افتتاحي':'قيد افتتاحي جديد')+'</h2>'
      +'<input type="hidden" name="id" value="'+esc(edit.id||'')+'"><div class="form-grid">'
      +field('تاريخ البداية',inp('date',edit.date||todayISO(),'date','required'))
      +field('البيان',inp('description',edit.description,'text','placeholder="مثال: أرصدة أول مدة 2026"'))
      +'</div><h3 style="margin:18px 0 10px">أسطر القيد</h3>'
      +OPEN_LINES.lines.map((l,i)=>'<div class="form-grid journal-line" style="margin-bottom:12px">'
        +field('الحساب',sel('openCode_'+i,options(chart.map(c=>({id:c.code,name:c.code+' — '+c.name})),String(l.code))))
        +field('مدين (جنيه)',inp('openDebit_'+i,l.debit,'number','step="0.01" min="0"'))
        +field('دائن (جنيه)',inp('openCredit_'+i,l.credit,'number','step="0.01" min="0"'))
        +'<div class="field"><label>&nbsp;</label><button class="btn white small-btn" type="button" data-act="open-del-line" data-row="'+i+'">شيل السطر</button></div>'
        +'</div>').join('')
      +'<div id="opening-totals"></div>'
      +'<div class="actions"><button class="btn white" type="button" data-act="open-add-line">'+icon('plus')+' سطر كمان</button>'
      +'<button class="btn" type="submit">'+icon('check')+' حفظ القيد الافتتاحي</button>'
      +(edit.id?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
      +'</div></form>';
    return h;
  }

  if(tab==='period'){
    const closed=settings().closedThrough||'';
    h+='<div class="card"><h2>إقفال الفترة المحاسبية</h2>'
      +'<p class="muted">لما تقفل لحد تاريخ معين، مفيش حد يقدر ينشئ أو يعدّل أو يلغي سند أو مستخلص أو حركة بتاريخ داخل الفترة المقفلة — والرسالة اللي بتظهر لغير المحاسب بلغة بسيطة. فتح الفترة من هنا بس'
      +(settings().hasOpenPassword?' وبباسورد فتح البرنامج':'')+'، وكل قفل وفتح بيتسجل في سجل التدقيق.</p>'
      +(closed
        ? '<div class="alert red">'+icon('lock')+'<span>الفترة مقفلة لحد <b>'+fmtDateShort(closed)+'</b></span></div>'
        : '<div class="alert green">'+icon('check')+'<span>مفيش فترة مقفلة دلوقتي — كل التواريخ مفتوحة للتسجيل والتعديل.</span></div>')
      +'<form id="close-period-form"><div class="form-grid">'
      +field('اقفل لحد تاريخ',inp('date',closed||todayISO(),'date','required'))
      +(settings().hasOpenPassword
        ? field('باسورد فتح البرنامج',inp('password','','password','autocomplete="current-password"'))
        : '')
      +'</div><div class="actions"><button class="btn amber" type="submit">'+icon('lock')+' إقفال الفترة</button></div></form>'
      +(closed
        ? '<form id="open-period-form" style="margin-top:22px"><div class="form-grid">'
          +field('تفتح قد إيه؟',sel('openMode',options([
              {id:'month',name:'فتح آخر شهر بس (الأأمن)'},
              {id:'all',name:'فتح الفترة كلها'}],'month')),
            'آخر شهر يفتح الشهر الأخير المقفل بس، والباقي يفضل مقفل')
          +(settings().hasOpenPassword
            ? field('باسورد فتح البرنامج',inp('password','','password','autocomplete="current-password"'))
            : '')
          +'</div><div class="actions"><button class="btn red" type="submit">فتح الفترة</button></div></form>'
        : '')
      +'</div>';
    return h;
  }

  if(tab==='audit'){
    const f=params.audit||{};
    /* ج2: صفحة من getStatePage (بحث+تواريخ+نوع+جهة+صفحة) لو
     * وصلت، وإلا الفلترة المحلية الحالية من S أثناء التحميل/
     * عند الفشل/وقت الطباعة. عدد النتائج من الرد على كل المفلتر. */
    const sp=ensureStatePage('auditLog',params);
    let rows,totalCount,auditPg;
    if(sp&&sp.result){
      rows=sp.result.rows;
      totalCount=Math.max(0,Math.round(num(sp.result.total)));
      auditPg=statePagePager(sp.result,params.auditPage);
    }else{
      const filtered=(typeof L().filterAuditLog==='function')
        ?L().filterAuditLog(auditLog(),f):auditLog();
      totalCount=filtered.length;
      auditPg=pageOf(filtered,params,'auditPage');
      rows=auditPg.rows;
    }
    const actionLabels=(typeof L().AUDIT_ACTION_LABELS!=='undefined')?L().AUDIT_ACTION_LABELS:{};
    const entityLabels=(typeof L().AUDIT_ENTITY_LABELS!=='undefined')?L().AUDIT_ENTITY_LABELS:{};
    h+='<div class="card">'+printHead('سجل التدقيق')+'<h2>سجل التدقيق</h2>'
      +'<p class="muted">مين عمل إيه ومتى: إنشاء وتعديل وإلغاء وأرشفة وترحيل على السندات والمستخلصات والمشاريع والجهات والإعدادات الحساسة وإقفال الفترة والمرفقات. السجل للقراءة بس — مفيش أي زرار في البرنامج يعدّله أو يحذف منه. الاحتفاظ بآخر '+fmtCount((L().AUDIT_LOG_LIMIT||20000))+' سجل تقريبًا؛ عند تجاوز الحد يُقلم الأقدم تلقائيًا ويتسجل حدث تقليم هنا بالعدد والمدى الزمني.</p>'
      +'<form id="audit-filter" class="filter-bar">'
      +'<div class="field"><label>من تاريخ</label><input name="from" type="date" value="'+esc(f.from||'')+'"></div>'
      +'<div class="field"><label>لحد تاريخ</label><input name="to" type="date" value="'+esc(f.to||'')+'"></div>'
      +'<div class="field"><label>النوع</label><select name="action">'
      +options(Object.keys(actionLabels).map(k=>({id:k,name:actionLabels[k]})),f.action,null,'— الكل —')+'</select></div>'
      +'<div class="field"><label>على إيه</label><select name="entityType">'
      +options(Object.keys(entityLabels).map(k=>({id:k,name:entityLabels[k]})),f.entityType,null,'— الكل —')+'</select></div>'
      +'<div class="field"><label>بحث</label><input name="q" type="text" value="'+esc(f.q||'')+'" placeholder="اسم / رقم إذن / سبب"></div>'
      +'<button class="btn" type="submit">فلترة</button>'
      +'<button class="btn white" type="button" data-act="audit-clear">الكل</button>'
      +printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</form>';
    if(sp&&sp.loading)
      h+='<p class="muted small no-print" role="status">جاري التحميل…</p>';
    if(sp&&sp.failed)
      h+='<p class="muted small no-print" role="status">تعذّر الجلب الصفحي — العرض الحالي من البيانات المحلية</p>';
    if(!totalCount) h+=emptyState('مفيش سجلات تدقيق مطابقة — السجل بيبدأ من أول حركة تتعمل في الإصدار ده');
    else h+='<p class="muted small">'+fmtCount(totalCount)+' سجل مطابق للفلتر (الأحدث الأول) — البحث والفلترة على السجل كله</p>'
      +'<div class="table-wrap"><table><thead><tr><th>الوقت</th><th>مين</th><th>عمل إيه</th>'
      +'<th>على إيه</th><th>التفاصيل</th></tr></thead><tbody>'
      +rows.map(a=>'<tr><td>'+fmtDateShort(String(a.at||'').slice(0,10))
        +'<br><span class="muted num">'+esc(String(a.at||'').slice(11,16))+'</span></td>'
        +'<td><b>'+esc(a.actor||'المستخدم')+'</b></td>'
        +'<td>'+statusBadge(actionLabels[a.action]||a.action,
            a.action==='cancel'||a.action==='delete'||a.action==='wipe'?'red'
            :a.action==='create'||a.action==='post'?'green'
            :a.action==='period_close'||a.action==='period_open'?'amber':'blue')+'</td>'
        +'<td>'+esc(entityLabels[a.entityType]||a.entityType||'')
        +(a.label?'<br><b>'+esc(a.label)+'</b>':'')+'</td>'
        +'<td>'+esc(a.details||'—')+'</td></tr>').join('')
      +'</tbody></table></div>'+pagerHtml('auditPage',auditPg);
    return h+'</div>';
  }

  if(tab==='currencies'){
    const conv=(typeof L().convertedLiquidity==='function')
      ?L().convertedLiquidity(S,settings().fxRates||{}):{rows:[],totalEgp:0,missingRates:[]};
    h+='<div class="card"><h2>العملات — أرصدة منفصلة وتحويل بسعر معلن</h2>'
      +'<p class="muted">كل عملة رصيدها لوحدها ومش بتتلخبط في إجماليات الجنيه. اكتب سعر التحويل المعلن (كام جنيه للوحدة) عشان يطلع إجمالي محوّل للعرض بس — الأرصدة الأصلية ما بتتغيرش.</p>'
      +'<div class="table-wrap"><table><thead><tr><th>العملة</th><th class="amt">الرصيد بعملتها</th>'
      +'<th class="amt">السعر المعلن (جنيه/وحدة)</th><th class="amt">المحوّل بالجنيه</th></tr></thead><tbody>'
      +conv.rows.map(r=>'<tr><td><b>'+esc(r.label)+' ('+esc(r.code)+')</b>'
        +'<br><span class="muted small">'+r.accounts.map(a=>esc(a.name)+' '+fmt(a.balance)).join(' · ')+'</span></td>'
        +'<td class="amt"><b>'+fmt(r.total)+'</b></td>'
        +'<td class="amt">'+(r.code==='EGP'?'1':fmt(r.rate||0))
        +(r.code==='EGP'?'':(function(){
          const info=fxInfo(r.code);
          if(!info.rate) return '<br><span class="badge amber">من غير سعر</span>';
          return '<br><span class="muted small">'
            +(info.updatedAt?'اتحدّث '+fmtDate(info.updatedAt):'من غير تاريخ تحديث')
            +'</span>'+(info.stale?' <span class="badge amber">قديم — أكّده</span>':'');
        })())+'</td>'
        +'<td class="amt">'+(r.converted==null?'— اكتب السعر تحت':fmt(r.converted))+'</td></tr>').join('')
      +'<tr class="total"><td>الإجمالي المحوّل بالجنيه (للعرض)</td><td></td><td></td>'
      +'<td class="amt">'+fmt(conv.totalEgp)+'</td></tr></tbody></table></div>'
      +(conv.missingRates.length
        ? '<div class="alert amber" style="margin-top:16px">'+icon('alert')
          +'<span>في عملات من غير سعر معلن ('+esc(conv.missingRates.join('، '))
          +') — مش داخلة في الإجمالي المحوّل لحد ما تكتب سعرها.</span></div>'
        : '')
      +'<form id="fx-rates-form" style="margin-top:20px"><h3>الأسعار المعلنة</h3><div class="form-grid">'
      +CURRENCY_OPTIONS.filter(c=>c[0]!=='EGP').map(c=>
        field(c[1]+' ('+c[0]+') — جنيه للوحدة',
          inp('fx_'+c[0],(settings().fxRates||{})[c[0]]||'','number','step="0.0001" min="0" placeholder="مثال: 48.50"'))).join('')
      +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ الأسعار المعلنة</button></div></form></div>';
    return h;
  }

  /* دليل الحسابات القابل للتحرير (v23) */
  const chart=effectiveChartUi();
  const typeLabels=(L().CHART_TYPES)||{asset:'أصول',liability:'خصوم',
    equity:'حقوق ملكية',revenue:'إيرادات',expense:'مصروفات'};
  const trial=(typeof L().trialBalance==='function')
    ?L().trialBalance(accountantJournalUi()):[];
  const trialByCode={}; trial.forEach(r=>{ trialByCode[String(r.code)]=r; });
  const ec=editItem.chartAccount||{};
  const q=String(params.chartQ||'').trim();
  const shown=q?chart.filter(c=>(c.code+' '+c.name).includes(q)):chart;
  h+='<div class="card">'+printHead('دليل الحسابات')+'<h2>دليل الحسابات</h2>'
    +'<p class="muted">ضيف حساباتك وعدّلها وعطّلها من هنا. الحسابات النظامية كودها ثابت عشان القيود التلقائية مربوطة بيها، بس تقدر تعيد تسميتها. الحساب المستخدم في قيود ما بيتحذفش — بيتعطّل بس عشان الترابط ما يتكسرش. أرصدة الحسابات من ميزان المراجعة نفسه.</p>'
    +'<form id="chart-search" class="filter-bar"><div class="field" style="min-width:260px"><label>بحث بالكود أو الاسم</label>'
    +'<input name="q" type="text" value="'+esc(q)+'" placeholder="مثال: 5050 أو دعاية"></div>'
    +'<button class="btn" type="submit">ابحث</button>'
    +(q?'<button class="btn white" type="button" data-act="chart-search-clear">الكل</button>':'')
    +printButtonHtml(viewSection(view.name,view.params||{}),'طباعة','')+'</form>';
  Object.keys(typeLabels).forEach(type=>{
    const rows=shown.filter(c=>c.type===type);
    if(!rows.length) return;
    h+='<h3 style="margin-top:20px">'+esc(typeLabels[type])+'</h3>'
      +'<div class="table-wrap"><table><thead><tr><th>الكود</th><th>الحساب</th>'
      +'<th>تابع لـ</th><th class="amt">إجمالي مدين</th><th class="amt">إجمالي دائن</th>'
      +'<th class="amt">الرصيد</th><th>الحالة</th><th></th></tr></thead><tbody>'
      +rows.map(c=>{
        const t=trialByCode[c.code]||{};
        return '<tr><td class="num"><b>'+esc(c.code)+'</b></td>'
          +'<td><b>'+esc(c.name)+'</b>'+(c.system?' <span class="muted small">نظامي</span>':'')
          +(c.notes?'<br><span class="muted small">'+esc(c.notes)+'</span>':'')+'</td>'
          +'<td class="num">'+esc(c.parentCode||'—')+'</td>'
          +'<td class="amt">'+fmt(t.debit||0)+'</td><td class="amt">'+fmt(t.credit||0)+'</td>'
          +'<td class="amt"><b>'+fmt(t.balance||0)+'</b></td>'
          +'<td>'+(c.active===false?statusBadge('معطّل','red'):statusBadge('نشط','green'))+'</td>'
          +'<td><div class="actions" style="margin:0">'
          +'<button class="btn gray small-btn" data-act="edit-chart" data-code="'+esc(c.code)+'">✏️ تعديل</button>'
          +(c.system?'':'<button class="btn white small-btn" style="color:var(--red-dark)" data-act="delete-chart" data-code="'+esc(c.code)+'">حذف</button>')
          +'</div></td></tr>';
      }).join('')
      +'</tbody></table></div>';
  });
  if(!shown.length) h+=emptyState('مفيش حسابات مطابقة للبحث');
  /* مجموعات تفصيلية للقراءة: جهات وخزن وبنود */
  const detailGroups=[
    {title:'تفاصيل الخزن والبنوك والمحافظ',items:accounts().map(a=>({name:a.name+' ('+accountCurrencyLabel(a)+')',bal:accountBalance(a.id)}))},
    {title:'تفاصيل العملاء',items:parties().filter(x=>x.kind==='client').map(x=>({name:x.name,code:partyCode(x),bal:partyBalance(x.id)}))},
    {title:'تفاصيل الموردين',items:parties().filter(x=>x.kind==='supplier').map(x=>({name:x.name,code:partyCode(x),bal:partyBalance(x.id)}))},
    {title:'تفاصيل المقاولين',items:parties().filter(x=>x.kind==='contractor').map(x=>({name:x.name,code:partyCode(x),bal:partyBalance(x.id)}))},
    {title:'تفاصيل الموظفين والمهندسين (سلف وعهد)',items:employees().map(x=>({name:x.name,code:partyCode(x),bal:partyBalance(x.id)}))},
    {title:'بنود المصروفات (منها بنود خطتك)',items:payCategories().map(c=>({name:c,bal:null}))},
    {title:'بنود الإيرادات',items:REC_CATEGORIES.map(c=>({name:c,bal:null}))}
  ];
  detailGroups.forEach(g=>{
    if(!g.items.length) return;
    h+='<h3 style="margin-top:20px">'+esc(g.title)+'</h3>'
      +'<div class="table-wrap"><table><thead><tr><th>الكود</th><th>الاسم</th><th class="amt">الرصيد</th></tr></thead><tbody>'
      +g.items.map(it=>'<tr><td class="num">'+esc(it.code||'—')+'</td><td><b>'+esc(it.name)
        +'</b></td><td class="amt">'+(it.bal==null?'—':fmt(it.bal))+'</td></tr>').join('')
      +'</tbody></table></div>';
  });
  h+='</div><form id="chart-form" class="card"><h2>'
    +(ec.code?'✏️ تعديل حساب '+esc(ec.code):'➕ إضافة حساب للدليل')+'</h2>'
    +'<div class="form-grid">'
    +field('كود الحساب',inp('code',ec.code,'text','required placeholder="مثال: 5050"'+(ec.system?' readonly':'')),'يبدأ برقم وما يتكررش')
    +field('اسم الحساب',inp('name',ec.name,'text','required placeholder="مثال: مصروفات دعاية وإعلان"'))
    +field('التصنيف',sel('type',options(Object.keys(typeLabels).map(k=>({id:k,name:typeLabels[k]})),ec.type||'expense')))
    +field('حساب رئيسي تابع له (اختياري)',sel('parentCode',
      options(chart.filter(c=>c.code!==ec.code).map(c=>({id:c.code,name:c.code+' — '+c.name})),
        ec.parentCode||'',null,'— حساب رئيسي —')))
    +field('الحالة',sel('active',options([{id:'1',name:'نشط'},{id:'0',name:'معطّل'}],
      ec.active===false?'0':'1')),'المعطّل ما يظهرش في قيود جديدة')
    +field('ملاحظات',inp('notes',ec.notes||''))
    +'</div><div class="actions"><button class="btn" type="submit">'+icon('check')
    +(ec.code?' حفظ التعديل':' إضافة الحساب')+'</button>'
    +(ec.code?'<button class="btn gray" type="button" data-act="cancel-edit">إلغاء التعديل</button>':'')
    +'</div></form>';
  return h;
};
function syncManLines(){
  const f=$('#manual-form'); if(!f||!MAN_LINES) return;
  const fd=new FormData(f);
  MAN_LINES.lines=MAN_LINES.lines.map((l,i)=>({
    code:fd.get('manCode_'+i)||l.code,
    debit:fd.get('manDebit_'+i), credit:fd.get('manCredit_'+i)
  }));
}
function syncOpenLines(){
  const f=$('#opening-form'); if(!f||!OPEN_LINES) return;
  const fd=new FormData(f);
  OPEN_LINES.lines=OPEN_LINES.lines.map((l,i)=>({
    code:fd.get('openCode_'+i)||l.code,
    debit:fd.get('openDebit_'+i), credit:fd.get('openCredit_'+i)
  }));
}
AFTER.accountant=function(params){
  const js=$('#journal-search');
  if(js) js.addEventListener('input',()=>{
    const val=js.value,pos=js.selectionStart;
    view.params.journalQ=val; view.params.journalPage=1; render();
    const s2=$('#journal-search'); if(s2){ s2.focus(); s2.setSelectionRange(pos,pos); }
  });
  const ls=$('#ledger-search');
  if(ls) ls.addEventListener('input',()=>{
    const val=ls.value,pos=ls.selectionStart;
    view.params.ledgerQ=val; view.params.ledgerPage=1; render();
    const s2=$('#ledger-search'); if(s2){ s2.focus(); s2.setSelectionRange(pos,pos); }
  });
  const lf=$('#ledger-form');
  if(lf) lf.addEventListener('submit',e=>{
    e.preventDefault();
    const fd=new FormData(lf);
    view.params.ledgerCode=fd.get('code');
    view.params.ledgerFrom=fd.get('from')||'';
    view.params.ledgerTo=fd.get('to')||'';
    view.params.ledgerPage=1;
    render();
  });
  const ff=$('#fin-period-form');
  if(ff) ff.addEventListener('submit',e=>{ e.preventDefault();
    const fd=new FormData(ff);
    view.params.finFrom=fd.get('from')||''; view.params.finTo=fd.get('to')||'';
    render(); });

  const cs=$('#chart-search');
  if(cs) cs.addEventListener('submit',e=>{
    e.preventDefault();
    view.params.chartQ=(new FormData(cs).get('q')||'').toString().trim();
    render();
  });
  const chf=$('#chart-form');
  if(chf) chf.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(chf);
    const item={code:(fd.get('code')||'').toString().trim(),
      name:(fd.get('name')||'').toString().trim(),type:fd.get('type'),
      parentCode:fd.get('parentCode')||'',notes:(fd.get('notes')||'').toString().trim(),
      active:fd.get('active')!=='0',
      system:!!(editItem.chartAccount&&editItem.chartAccount.system)};
    if(await save('saveChartAccount',{item:item},
        editItem.chartAccount?'اتعدّل الحساب في الدليل ✓':'اتضاف الحساب للدليل ✓')){
      editItem={}; render();
    }
  });
  const mf=$('#manual-form');
  if(mf){
    const paint=()=>{
      syncManLines();
      const d=MAN_LINES.lines.reduce((s2,l)=>s2+num(l.debit),0);
      const c=MAN_LINES.lines.reduce((s2,l)=>s2+num(l.credit),0);
      const box=$('#manual-totals');
      if(box) box.innerHTML='<div class="totals-bar'+(Math.abs(d-c)<0.005&&d>0?'':' bad')+'">'
        +'<span>إجمالي المدين: <span class="num">'+fmt(d)+'</span> جنيه</span>'
        +'<span>إجمالي الدائن: <span class="num">'+fmt(c)+'</span> جنيه</span>'
        +(Math.abs(d-c)<0.005&&d>0?'<span class="in">✓ القيد متوازن</span>'
          :'<span>الفرق: <span class="num">'+fmt(Math.abs(d-c))+'</span> — لازم المدين يساوي الدائن</span>')
        +'</div>';
    };
    mf.addEventListener('input',paint); paint();
    mf.addEventListener('submit',async e=>{
      e.preventDefault(); syncManLines();
      const fd=new FormData(mf);
      const item={id:fd.get('id')||uid('man'),
        voucherNo:(editItem.manual&&editItem.manual.voucherNo)||'',
        date:fd.get('date'),description:fd.get('description').toString().trim(),
        lines:MAN_LINES.lines
          .filter(l=>num(l.debit)>0||num(l.credit)>0)
          .map(l=>({code:l.code,debit:num(l.debit),credit:num(l.credit)}))};
      if(await save('saveManualEntry',{item:item},'اتحفظ القيد اليدوي ✓')){
        editItem={}; MAN_LINES=null; render();
      }
    });
  }
  const of=$('#opening-form');
  if(of){
    const paint=()=>{
      syncOpenLines();
      const d=OPEN_LINES.lines.reduce((s2,l)=>s2+num(l.debit),0);
      const c=OPEN_LINES.lines.reduce((s2,l)=>s2+num(l.credit),0);
      const box=$('#opening-totals');
      if(box) box.innerHTML='<div class="totals-bar'+(Math.abs(d-c)<0.005&&d>0?'':' bad')+'">'
        +'<span>إجمالي المدين: <span class="num">'+fmt(d)+'</span> جنيه</span>'
        +'<span>إجمالي الدائن: <span class="num">'+fmt(c)+'</span> جنيه</span>'
        +(Math.abs(d-c)<0.005&&d>0?'<span class="in">✓ القيد متوازن</span>'
          :'<span>الفرق: <span class="num">'+fmt(Math.abs(d-c))+'</span> — لازم المدين يساوي الدائن</span>')
        +'</div>';
    };
    of.addEventListener('input',paint); paint();
    of.addEventListener('submit',async e=>{
      e.preventDefault(); syncOpenLines();
      const fd=new FormData(of);
      const item={id:fd.get('id')||uid('open'),
        voucherNo:(editItem.opening&&editItem.opening.voucherNo)||'',
        date:fd.get('date'),description:fd.get('description').toString().trim(),
        lines:OPEN_LINES.lines
          .filter(l=>num(l.debit)>0||num(l.credit)>0)
          .map(l=>({code:l.code,debit:num(l.debit),credit:num(l.credit)}))};
      if(await save('saveOpeningEntry',{item:item},'اتحفظ القيد الافتتاحي ✓')){
        editItem={}; OPEN_LINES=null; render();
      }
    });
  }
  const cf=$('#close-period-form');
  if(cf) cf.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(cf);
    const ok=await confirmBox('إقفال الفترة',
      '<div class="confirm-sentence">هتقفل الفترة لحد <b>'+fmtDate(fd.get('date'))
      +'</b>؟<br>بعدها مفيش إنشاء أو تعديل أو إلغاء لحركات بتاريخ جواها لحد ما تفتحها من هنا.</div>',
      'أيوه، اقفل الفترة','amber');
    if(!ok) return;
    if(await save('closePeriod',{date:fd.get('date'),
      password:(fd.get('password')||'').toString()},'اتقفلت الفترة ✓')) render();
  });
  const pf=$('#open-period-form');
  if(pf) pf.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(pf);
    const lastMonthOnly=(fd.get('openMode')||'month').toString()!=='all';
    const ok=await confirmBox('فتح الفترة',
      '<div class="confirm-sentence">'+(lastMonthOnly
        ? 'هتفتح <b>آخر شهر مقفل بس</b>؟ حركات الشهر ده هترجع قابلة للتعديل والإلغاء، والشهور اللي قبله تفضل مقفلة، والفتح هيتسجل في سجل التدقيق.'
        : 'هتفتح <b>الفترة المقفلة كلها</b>؟ كل الحركات القديمة هترجع قابلة للتعديل والإلغاء، والفتح هيتسجل في سجل التدقيق.')
      +'</div>',
      lastMonthOnly?'أيوه، افتح آخر شهر بس':'أيوه، افتح الكل','red');
    if(!ok) return;
    const payload={password:(fd.get('password')||'').toString()};
    if(lastMonthOnly) payload.months=1;
    if(await save('openPeriod',payload,
      lastMonthOnly?'اتفتح آخر شهر ✓':'اتفتحت الفترة كلها ✓')) render();
  });
  const af=$('#audit-filter');
  if(af) af.addEventListener('submit',e=>{
    e.preventDefault();
    const fd=new FormData(af);
    view.params.audit={from:fd.get('from')||'',to:fd.get('to')||'',
      action:fd.get('action')||'',entityType:fd.get('entityType')||'',
      q:(fd.get('q')||'').toString().trim()};
    view.params.auditPage=1;
    render();
  });
  const xf=$('#fx-rates-form');
  if(xf) xf.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(xf);
    const rates={};
    CURRENCY_OPTIONS.filter(c=>c[0]!=='EGP').forEach(c=>{
      const v=num(fd.get('fx_'+c[0]));
      if(v>0) rates[c[0]]=v;
    });
    const newSettings={fxRates:rates};
    if(await save('saveSettings',{settings:newSettings},'اتحفظت الأسعار المعلنة ✓')) render();
  });
};


/* ---------- 14) إعدادات ---------- */
/* ============================================================
   v26.1.0 — الشبكة والمزامنة (واجهة)
   جهاز رئيسي (المدير) + أجهزة موظفين على نفس شبكة المكتب.
   عند غياب الرئيسي: إدخال جديد بس في صندوق الصادر، ودمج
   تلقائي بأرقام نهائية عند العودة، والتعارضات لمراجعة المدير.
   كل النداءات apiCall بأكشنز network* (العقد مع العملية الرئيسية).
   window.NetworkRules اختياري من سكربت network-rules — الواجهة
   ما تعتمدش عليه في أي قرار، بس بتقرأ تسمية الأكشن منه لو متاحة.
   ============================================================ */
let NET=null;                 /* آخر كائن network من networkStatus */
let NET_ERROR='';             /* آخر خطأ حالة (للعرض في البطاقة) */
let NET_OUTBOX=null;          /* عناصر الصادر، null = لسه ما اتجابتش */
let NET_OUTBOX_ERROR='';
let NET_PAIR_CONTEXT=null;    /* 'settings' | 'modal' | null: نموذج الاقتران مفتوح فين */
let NET_PAIR_DRAFT={host:'',port:'48123',code:'',username:'',password:'',deviceName:''};
let NET_PAIR_ERROR='';
let NET_DISCOVERED=[];        /* نتائج networkDiscover */
let NET_DISCOVER_MSG='';
let NET_BUSY=false;           /* نداء حالة شغال (منع تداخل الاستطلاع) */
let NET_OUTBOX_BUSY=false;
let NET_AUTH_DIRTY=false;     /* اقتران/مزامنة/فك قبل الدخول: شاشة الدخول تتحدث عند القفل */
let NET_BIND_CHOICE='';       /* ن2: عنوان LAN المختار في الواجهة (لحد ما status يعرض bindAddress) */
let NET_PW_MSG=null;          /* ج1: رسالة نجاح/خطأ تغيير باسورد الموظف الذاتي {ok,text} */

function netMode(){ return (NET&&NET.mode)||''; }
function netPending(){ return Math.max(0,Math.round(num(NET&&NET.outboxPending))); }
/* ن5 + ج1 (26.1.2): تحذيرات صندوق الصادر عند تغيير الباسوردات،
 * بنص صادق عن مين يعيد التشفير فعلًا:
 * - نموذج باسوردات الفتح/المسح هنا ما يلمسش صادر أي موظف.
 * - على جهاز الموظف نفسه، نموذج «تغيير كلمة مرور الحساب على الرئيسي» في بطاقة
 *   الشبكة (networkChangeOfflinePassword) يعيد تشفير الصادر
 *   واللقطة بالجديد.
 * - تغيير المدير لباسورد موظف من الرئيسي: المعلّق عند الموظف
 *   متشفر بالقديم، فالأأمن مزامنة أولًا أو الاحتفاظ بالقديم
 *   للاسترداد. عدد المعلّق لكل جهاز (outboxPending) وآخر إبلاغ
 *   (outboxReportedAt) ييجوا من backend في NET.devices؛ التعامل
 *   دفاعي لو الحقلين غابوا (إصدار أقدم/لسه ما بلّغش). */
function deviceOutboxInfo(dv){
  if(!dv||dv.outboxPending==null||dv.outboxPending==='')
    return {pending:null,reportedAt:null};
  const n=parseFloat(dv.outboxPending);
  if(!isFinite(n)) return {pending:null,reportedAt:null};
  return {pending:Math.max(0,Math.round(n)),
    reportedAt:dv.outboxReportedAt||null};
}
function passwordsOutboxWarningHtml(){
  const p=netPending();
  if(!p) return '';
  return '<div class="alert amber" role="alert">'+icon('alert')
    +'<span><b>خلي بالك:</b> فيه <b>'+fmtCount(p)+'</b> عنصر في صندوق الصادر '
    +'معلّق لسه ما اتدمجش على الجهاز الرئيسي. تغيير باسوردات الفتح/المسح '
    +'من النموذج ده ما يعيدش تشفير صادر الموظف. على جهاز الموظف نفسه، '
    +'التغيير من نموذج «تغيير كلمة مرور الحساب على الرئيسي» في بطاقة «الشبكة والمزامنة» '
    +'هيعيد تشفير عناصر الصادر المعلقة تلقائيًا بالباسورد الجديد فمش هتضيع. '
    +'أما تغيير المدير لباسورد الموظف من الجهاز الرئيسي فالأأمن يزامن '
    +'الأول والرئيسي متاح، أو يحتفظ بالباسورد القديم للاسترداد قبل '
    +'اعتماد الجديد.</span></div>';
}
function userPasswordWarningHtml(){
  const devices=(NET&&Array.isArray(NET.devices))?NET.devices:[];
  if(netMode()!=='main'&&!devices.length) return '';
  const reported=devices.map(dv=>({dv:dv,info:deviceOutboxInfo(dv)}))
    .filter(x=>x.info.pending!=null);
  const totalPending=reported.reduce((s,x)=>s+x.info.pending,0);
  const withPending=reported.filter(x=>x.info.pending>0);
  let detailHtml='';
  if(reported.length){
    const lastReport=reported.map(x=>x.info.reportedAt).filter(Boolean)
      .sort((a,b)=>((typeof a==='number'?a:new Date(String(a)).getTime())||0)
        -((typeof b==='number'?b:new Date(String(b)).getTime())||0)).pop();
    detailHtml=' حسب آخر إبلاغ من أجهزة الموظفين: فيه <b>'
      +fmtCount(totalPending)+'</b> عنصر معلّق في صناديق الصادر'
      +(lastReport?' (آخر تحديث: '+esc(netTimeText(lastReport))+')':'')
      +'.'
      +(withPending.length
        ? ' المعلّق عند: '+withPending.map(x=>'<b>'
          +esc(x.dv.name||x.dv.userName||'جهاز موظف')+'</b> ('
          +fmtCount(x.info.pending)
          +(x.info.reportedAt?'، آخر إبلاغ '
            +esc(netTimeText(x.info.reportedAt)):'')+')').join('، ')+'.'
        : '');
  }else{
    detailHtml=' لسه مفيش إبلاغ بعدد المعلّق من أجهزة الموظفين، '
      +'فالعدد الحقيقي مش معروف هنا دلوقتي.';
  }
  return '<div class="alert amber" role="alert">'+icon('alert')
    +'<span><b>تحذير تغيير باسورد موظف من الرئيسي:</b>'+detailHtml
    +' لو الموظف عنده عناصر معلقة في صندوق الصادر على جهازه، '
    +'العناصر دي متشفرة بباسورده القديم وممكن ما تفتحش بالباسورد الجديد. '
    +'الأأمن: خلّيه يزامن الأول والرئيسي متاح، أو احتفظ بالباسورد '
    +'القديم عشان يسترد أو يزامن بيه المعلّق قبل اعتماد الجديد — '
    +'أو خلّيه يغيّر كلمة مرور حسابه بنفسه من نموذج «تغيير كلمة مرور الحساب على الرئيسي» على جهازه وهو متصل '
    +'فيعيد تشفير صادره تلقائيًا.</span></div>';
}
function updatePasswordWarnings(){
  const a=$('#passwords-outbox-warning');
  if(a) a.innerHTML=passwordsOutboxWarningHtml();
  const b=$('#user-password-warning');
  if(b) b.innerHTML=(editingUserId&&editingUserId!=='new')
    ?userPasswordWarningHtml():'';
}
function netConflictsCount(){
  if(NET&&NET.outboxConflicts!=null) return Math.max(0,Math.round(num(NET.outboxConflicts)));
  return ((NET&&NET.conflicts)||[]).length;
}
function netTimeText(v){
  if(v==null||v==='') return '—';
  const d=(typeof v==='number')?new Date(v):new Date(String(v));
  if(isNaN(d)) return String(v);
  return d.toLocaleString(uiLang()==='en'?'en-GB':'ar-EG-u-nu-latn',
    {day:'numeric',month:'long',hour:'numeric',minute:'2-digit'});
}
function netSummaryText(v){
  if(v==null||v==='') return '';
  if(typeof v==='string') return v;
  if(Array.isArray(v)) return v.map(netSummaryText).filter(Boolean).join(' — ');
  if(typeof v==='object'){
    const parts=Object.keys(v).slice(0,8).map(k=>{
      const val=v[k];
      if(val==null||typeof val==='object') return '';
      return k+': '+String(val);
    }).filter(Boolean);
    return parts.join(' — ');
  }
  return String(v);
}
function netActionLabel(item){
  if(item&&item.actionLabel) return String(item.actionLabel);
  const rules=window.NetworkRules;
  if(rules&&typeof rules.actionLabel==='function'&&item&&item.action){
    try{ const t=rules.actionLabel(item.action); if(t) return String(t); }catch(e){}
  }
  return (item&&item.action)?String(item.action):'إدخال';
}
/* م8 خطوة 26.1.2: netOutboxStatusText في ui-helpers،
 * والبديل الاحتياطي هنا مطابق لو الملف غاب. */
const netOutboxStatusText=(ErpUi&&ErpUi.netOutboxStatusText)
  ||function(status){
    return ({pending:'مستني الدمج',queued:'مستني الدمج',conflict:'متعارض — مستني مراجعة المدير',
      synced:'اتدمج',done:'اتدمج',rejected:'اترفض من المدير',failed:'فشل الدمج'})[status]
      ||String(status||'مستني الدمج');
  };
function isNetworkModalOpen(){
  const mr=$('#modal-root');
  return !!(mr&&mr.querySelector('[data-network-context="modal"]'));
}
function networkModalOpenAny(){
  const mr=$('#modal-root');
  return !!(mr&&mr.innerHTML.trim());
}
/* تأكيد من جوه مودال الشبكة: confirmBox بيستعمل نفس modal-root،
 * فبنرجّع لوحة الشبكة بعد التأكيد سواء وافق أو لغى. */
async function netConfirm(title,bodyHtml,yesLabel,yesClass){
  const wasModal=isNetworkModalOpen();
  const ok=await confirmBox(title,bodyHtml,yesLabel,yesClass);
  if(wasModal) openNetworkModal({keepPair:true,skipFetch:true});
  return ok;
}
let LAST_NETWORK_SNAPSHOT_SIGNATURE='';
function applyNetwork(network){
  if(network&&typeof network==='object'){
    const signature=JSON.stringify([
      network.mode||'',!!network.connected,
      network.outboxPending==null?'':network.outboxPending,
      network.outboxConflicts==null?'':network.outboxConflicts,
      network.lastSyncAt||'',!!network.snapshotLocked,
      !!network.recoveryNeeded]);
    const snapshotChanged=!!LAST_NETWORK_SNAPSHOT_SIGNATURE&&
      signature!==LAST_NETWORK_SNAPSHOT_SIGNATURE;
    LAST_NETWORK_SNAPSHOT_SIGNATURE=signature;
    NET=network; NET_ERROR='';
    if(NET.mode!=='employee') NET_PW_MSG=null;
    if(snapshotChanged) noteStateUpdated();
  }
  updateNetworkBadge();
}
function noteNetworkQueued(r){
  if(NET&&r&&r.outboxPending!=null) NET.outboxPending=r.outboxPending;
  NET_OUTBOX=null; /* القائمة تتجاب من جديد لما البطاقة تفتح */
  updateNetworkBadge();
}

/* ---------- شارة الشريط العلوي ---------- */
function networkBadgeHtml(){
  if(!networkUiVisible()) return '';
  const mode=netMode();
  if(mode==='employee'){
    if(NET.connected){
      const p=netPending();
      return '<button type="button" class="network-badge ok" data-net-act="open-settings" '
        +'title="الشبكة والمزامنة"><span class="network-dot"></span>'
        +(p?'متصل بالرئيسي — '+fmtCount(p)+' بالصادر':'متصل بالجهاز الرئيسي')+'</button>';
    }
    const p=netPending();
    return '<button type="button" class="network-badge warn" data-net-act="open-settings" '
      +'title="الشبكة والمزامنة"><span class="network-dot"></span>'
      +'الرئيسي غير متاح — إدخال جديد فقط'+(p?' ('+fmtCount(p)+' بالصادر)':'')+'</button>';
  }
  if(mode==='main'){
    return '<button type="button" class="network-badge '+(NET.serverRunning?'ok':'warn')
      +'" data-net-act="open-settings" title="الشبكة والمزامنة">'
      +'<span class="network-dot"></span>'
      +(NET.serverRunning?'رئيسي: الخادم شغال':'رئيسي: الخادم واقف')+'</button>';
  }
  return ''; /* جهاز واحد / متصفح / لسه بنعرف: مفيش شارة */
}
function updateNetworkBadge(){
  const slot=$('#network-badge-slot');
  if(!slot) return;
  slot.innerHTML=networkBadgeHtml();
  translateDom(slot);
}

/* ---------- جلب الحالة والصادر ---------- */
function networkPanelSafeToRefresh(){
  /* ما نزعجش نموذج مفتوح: نموذج اقتران بيتملى، أو تركيز جوه البطاقة */
  if(NET_PAIR_CONTEXT) return false;
  const active=document.activeElement;
  if(active&&active.closest&&active.closest('[data-network-panel]')
      &&/INPUT|SELECT|TEXTAREA/.test(active.tagName)) return false;
  return true;
}
function refreshNetworkPanels(force){
  if(!force&&!networkPanelSafeToRefresh()) return;
  $$('[data-network-panel]').forEach(el=>{
    const ctx=el.getAttribute('data-network-context')||'settings';
    el.innerHTML=networkPanelHtml(ctx);
    translateDom(el);
  });
  updateNetworkBadge();
  updatePasswordWarnings();
}
async function fetchNetworkOutbox(forcePanel){
  if(netMode()!=='employee'||NET_OUTBOX_BUSY) return;
  NET_OUTBOX_BUSY=true;
  try{
    const r=await apiCall('networkOutboxList',{});
    if(r&&r.ok!==false){ NET_OUTBOX=Array.isArray(r.items)?r.items:[]; NET_OUTBOX_ERROR=''; }
    else NET_OUTBOX_ERROR=(r&&r.error)||'ما قدرتش أجيب عناصر صندوق الصادر';
  }finally{ NET_OUTBOX_BUSY=false; }
  refreshNetworkPanels(!!forcePanel);
}
async function refreshNetworkStatus(opts){
  opts=opts||{};
  if(NET_BUSY) return NET;
  NET_BUSY=true;
  const prevPending=NET?netPending():null;
  const prevMode=netMode();
  try{
    const r=await apiCall('networkStatus',{});
    if(r&&r.ok!==false&&r.network){
      applyNetwork(r.network);
      const nowPending=netPending();
      /* الصادر وصل صفر بعد ما كان فيه عناصر: المزامنة خلصت */
      if(opts.poll&&prevMode==='employee'&&prevPending>0&&nowPending===0
          &&netMode()==='employee'){
        toast('اتزامن صندوق الصادر مع الجهاز الرئيسي ✓ — كل الإدخال خد رقمه النهائي','success');
        NET_OUTBOX=null;
        await apiCall('getState',{});
        if(loggedIn&&!networkModalOpenAny()&&!hasUnsavedInputs()) render();
        else refreshNetworkPanels(false);
      }else if(opts.panel){
        refreshNetworkPanels(true);
        if(netMode()==='employee') fetchNetworkOutbox(true);
      }else if(opts.poll&&$('[data-network-panel]')&&!networkModalOpenAny()){
        if(netMode()==='employee'&&prevPending!==null&&prevPending!==nowPending){
          NET_OUTBOX=null; refreshNetworkPanels(false); fetchNetworkOutbox(false);
        }else refreshNetworkPanels(false);
      }else if(opts.poll&&isNetworkModalOpen()){
        if(netMode()==='employee'&&prevPending!==null&&prevPending!==nowPending){
          NET_OUTBOX=null; refreshNetworkPanels(false); fetchNetworkOutbox(false);
        }else refreshNetworkPanels(false);
      }
    }else{
      NET_ERROR=(r&&r.error)||'مش قادر أعرف حالة الشبكة دلوقتي';
      if(opts.panel) refreshNetworkPanels(true);
    }
  }finally{ NET_BUSY=false; }
  return NET;
}
/* استطلاع كل 15 ثانية: تحديث الشارة والبطاقة من غير إزعاج نموذج مفتوح */
setInterval(()=>{ refreshNetworkStatus({poll:true}); },15000);

/* ---------- نموذج اقتران الموظف ---------- */
function networkPairFormHtml(ctx){
  const d=NET_PAIR_DRAFT;
  let h='<form id="network-pair-form" class="network-pair-form" novalidate>'
    +'<h3>اقتران كمبيوتر موظف</h3>'
    +'<p class="muted">على كمبيوتر المدير (الجهاز الرئيسي) افتح الإعدادات ← الشبكة والمزامنة '
    +'ودوس «توليد رمز اقتران»، وبعدين اكتب الرمز هنا الأول ودوس «اكتشاف الجهاز الرئيسي» عشان يملا العنوان، أو اكتب العنوان بنفسك. '
    +'لازم الجهازين يكونوا على نفس شبكة المكتب.</p>'
    +'<div class="actions network-actions">'
    +'<button type="button" class="btn blue" data-net-act="discover">'+icon('search')
    +' اكتشاف الجهاز الرئيسي</button></div>';
  if(NET_DISCOVERED.length>1){
    h+='<p class="muted">لقينا أكتر من جهاز رئيسي — اختار بتاعك:</p>'
      +'<div class="actions network-actions">'
      +NET_DISCOVERED.map((f,i)=>'<button type="button" class="btn white" '
        +'data-net-act="discover-pick" data-index="'+i+'">'
        +esc(f.name||'جهاز رئيسي')+' — <span class="num" dir="ltr">'
        +esc(f.host||'')+':'+esc(f.port||48123)+'</span></button>').join('')
      +'</div>';
  }
  if(NET_DISCOVER_MSG)
    h+='<div class="alert amber">'+icon('alert')+'<span>'+esc(NET_DISCOVER_MSG)+'</span></div>';
  h+='<div class="form-grid">'
    +field('عنوان الجهاز الرئيسي',
      inp('host',d.host,'text','dir="ltr" autocomplete="off" placeholder="مثال: 192.168.1.10" required'),
      'اكتشاف الجهاز الرئيسي بيملاه لوحده، أو اكتبه من شاشة المدير')
    +field('المنفذ',
      inp('port',d.port||'48123','number','dir="ltr" min="1" max="65535" step="1" required'))
    +field('رمز الاقتران',
      inp('code',d.code,'text','dir="ltr" autocomplete="one-time-code" placeholder="الرمز اللي ظهر على جهاز المدير" required'))
    +field('اسم الدخول',
      inp('username',d.username,'text','autocomplete="username" placeholder="اسم دخولك على الجهاز الرئيسي" required'))
    +field('الباسورد',
      inp('password',d.password,'password','autocomplete="current-password" placeholder="باسورد دخولك على الرئيسي" required'))
    +field('اسم الجهاز ده',
      inp('deviceName',d.deviceName,'text','placeholder="مثال: كمبيوتر أحمد — المحاسبة"'),
      'الاسم اللي هيظهر للمدير في قائمة الأجهزة')
    +'</div>';
  if(NET_PAIR_ERROR)
    h+='<div class="alert red" role="alert">'+icon('alert')+'<span>'+esc(NET_PAIR_ERROR)+'</span></div>';
  h+='<div class="actions network-actions">'
    +'<button type="submit" class="btn">'+icon('check')+' اقتران وتوصيل بالجهاز الرئيسي</button>'
    +'<button type="button" class="btn gray" data-net-act="hide-pair">إلغاء</button>'
    +'</div></form>';
  return h;
}
function capturePairDraft(form){
  if(!form) return;
  const get=n=>{ const el=form.querySelector('[name="'+n+'"]'); return el?el.value:NET_PAIR_DRAFT[n]; };
  NET_PAIR_DRAFT={host:get('host'),port:get('port')||'48123',code:get('code'),
    username:get('username'),password:get('password'),deviceName:get('deviceName')};
}
document.addEventListener('input',e=>{
  const form=e.target&&e.target.closest?e.target.closest('#network-pair-form'):null;
  if(form) capturePairDraft(form);
});
document.addEventListener('submit',async e=>{
  const form=e.target;
  if(form&&form.id==='network-recover-form'){
    e.preventDefault();
    const el=form.querySelector('[name="oldPassword"]');
    const oldPassword=el?el.value:'';
    if(!oldPassword){ toast('اكتب الباسورد القديم الأول','error'); return; }
    const r=await apiCall('networkRecoverOffline',{oldPassword});
    if(el) el.value='';
    if(!r||r.ok===false){
      toast((r&&r.error)||'الاسترداد ما تمش — اتأكد من الباسورد القديم','error');
    }else{
      if(r.network) applyNetwork(r.network);
      toast(r.message||'اتسترد صندوق الصادر واتعاد تشفيره بباسوردك الحالي ✓','success');
      NET_OUTBOX=null;
      await refreshNetworkStatus({panel:true});
    }
    return;
  }
  if(form&&(form.id==='network-change-account-password-form'||
      form.id==='network-reencrypt-local-form'||
      form.id==='network-change-password-form')){
    e.preventDefault();
    const curEl=form.querySelector('[name="currentPassword"]');
    const newEl=form.querySelector('[name="newPassword"]');
    const confEl=form.querySelector('[name="confirmPassword"]');
    const oldPassword=curEl?curEl.value:'';
    const newPassword=newEl?newEl.value:'';
    const confirmPassword=confEl?confEl.value:'';
    if(!oldPassword) return fieldError(form,'[name="currentPassword"]',
      'حقل «الباسورد الحالي» فاضي — اكتب باسوردك الحالي الأول');
    if(newPassword.length<6){
      if(newEl) newEl.value='';
      if(confEl) confEl.value='';
      return fieldError(form,'[name="newPassword"]',
        'حقل «الباسورد الجديد» لازم 6 حروف أو أرقام على الأقل');
    }
    if(newPassword!==confirmPassword){
      if(newEl) newEl.value='';
      if(confEl) confEl.value='';
      return fieldError(form,'[name="confirmPassword"]',
        'حقل «تأكيد الباسورد الجديد» مش زي الباسورد الجديد — اكتبهما زي بعض بالظبط');
    }
    /* امسح الخانات كلها قبل الإرسال فالباسوردات ما تفضلش على الشاشة */
    if(curEl) curEl.value='';
    if(newEl) newEl.value='';
    if(confEl) confEl.value='';
    const submitBtn=form.querySelector('button[type="submit"]');
    if(submitBtn) submitBtn.disabled=true;
    const accountChange=form.id==='network-change-account-password-form';
    const r=accountChange
      ? await apiCall('networkChangeAccountPassword',
          {currentPassword:oldPassword,newPassword:newPassword})
      : await apiCall('networkChangeOfflinePassword',
          {oldPassword:oldPassword,newPassword:newPassword});
    if(submitBtn&&submitBtn.isConnected) submitBtn.disabled=false;
    if(!r||r.ok===false){
      NET_PW_MSG={ok:false,
        text:(r&&r.error)||(accountChange
          ?'تغيير كلمة مرور الحساب على الرئيسي ما تمش — اتأكد من الحالية والاتصال وحاول تاني'
          :'إعادة تشفير ملفات الجهاز ما تمتش — اتأكد من الباسورد القديم وحاول تاني')};
      toast(NET_PW_MSG.text,'error');
    }else{
      if(r.network) applyNetwork(r.network);
      NET_PW_MSG={ok:true,
        text:r.message||(accountChange
          ?'اتغيّرت كلمة مرور حسابك على الرئيسي ✓ واتعاد تشفير ملفات جهازك بالجديدة'
          :'اتعاد تشفير ملفات الجهاز بالباسورد الجديد ✓ — كلمة مرور الحساب على الرئيسي ما اتغيّرتش من المسار المحلي ده')};
      toast(NET_PW_MSG.text,'success');
      NET_OUTBOX=null;
    }
    refreshNetworkPanels(true);
    await refreshNetworkStatus({panel:true});
    return;
  }
  if(!form||form.id!=='network-pair-form') return;
  e.preventDefault();
  capturePairDraft(form);
  const d=NET_PAIR_DRAFT;
  const host=String(d.host||'').trim();
  const port=Math.round(num(d.port))||48123;
  const code=String(d.code||'').trim();
  const username=String(d.username||'').trim();
  const password=String(d.password||'');
  if(!host) return fieldError(form,'[name="host"]',
    'حقل «عنوان الجهاز الرئيسي» فاضي — دوس «اكتشاف الجهاز الرئيسي» أو اكتب العنوان من شاشة المدير');
  if(port<1||port>65535) return fieldError(form,'[name="port"]',
    'حقل «المنفذ» لازم رقم بين 1 و65535 — الافتراضي 48123');
  if(!code) return fieldError(form,'[name="code"]',
    'حقل «رمز الاقتران» فاضي — ولّد رمز من جهاز المدير واكتبه هنا');
  if(!username) return fieldError(form,'[name="username"]',
    'حقل «اسم الدخول» فاضي — اكتب اسم دخولك على الجهاز الرئيسي');
  if(!password) return fieldError(form,'[name="password"]',
    'حقل «الباسورد» فاضي — اكتب باسورد دخولك على الجهاز الرئيسي');
  NET_PAIR_ERROR='';
  const submitBtn=form.querySelector('button[type="submit"]');
  if(submitBtn) submitBtn.disabled=true;
  const r=await apiCall('networkPair',{host:host,port:port,code:code,
    username:username,password:password,
    deviceName:String(d.deviceName||'').trim()});
  if(submitBtn&&submitBtn.isConnected) submitBtn.disabled=false;
  if(!r||r.ok===false){
    NET_PAIR_ERROR=(r&&r.error)||'الاقتران ما تمش — راجع العنوان والرمز واسم الدخول والباسورد وحاول تاني';
    toast(NET_PAIR_ERROR,'error');
    refreshNetworkPanels(true);
    return;
  }
  applyNetwork(r.network);
  NET_PAIR_CONTEXT=null; NET_DISCOVERED=[]; NET_DISCOVER_MSG='';
  NET_PAIR_DRAFT={host:host,port:String(port),code:'',username:username,password:'',
    deviceName:String(d.deviceName||'').trim()};
  NET_OUTBOX=null;
  toast('تم الاقتران بالجهاز الرئيسي ✓','success');
  if(!loggedIn){
    /* اقترن قبل الدخول: حدّث الحالة وروح لشاشة الدخول الصح */
    await apiCall('getState',{});
    closeNetworkModal(true);
    showAuthScreenForState();
  }else{
    NET_AUTH_DIRTY=true;
    await apiCall('getState',{});
    refreshNetworkPanels(true);
    if(netMode()==='employee') fetchNetworkOutbox(true);
    if(!networkModalOpenAny()&&!hasUnsavedInputs()){ NET_AUTH_DIRTY=false; render(); }
  }
});
function showAuthScreenForState(){
  const st=settings();
  if(st.hasOpenPassword||(st.users||[]).length) renderLogin();
  else if(!st.hasWipePassword&&!localStorage.getItem('binaa_setup_skipped')) renderSetup();
  else{
    loggedIn=true;
    const first=firstAllowedView();
    view={name:first.name,params:first.params}; navStack=[];
    render();
  }
}

/* ---------- لوحة الشبكة (بطاقة إعدادات + مودال الدخول) ---------- */
function networkStatusLineHtml(){
  const mode=netMode();
  let badge='';
  if(mode==='single') badge=statusBadge('جهاز واحد','gray');
  else if(mode==='browser') badge=statusBadge('نسخة المتصفح','gray');
  else if(mode==='main') badge=statusBadge(NET.serverRunning?'رئيسي — الخادم شغال':'رئيسي — الخادم واقف',
    NET.serverRunning?'green':'red');
  else if(mode==='employee') badge=statusBadge(NET.connected?'موظف — متصل بالرئيسي':'موظف — الرئيسي مش متاح',
    NET.connected?'green':'amber');
  let extraHtml='';
  if(NET&&NET.deviceName) extraHtml+=' الجهاز ده: <b>'+esc(NET.deviceName)+'</b>.';
  if(NET&&NET.user&&NET.user.name) extraHtml+=' داخل باسم: <b>'+esc(NET.user.name)+'</b>.';
  if(NET&&NET.lastSyncAt) extraHtml+=' آخر مزامنة: <b>'+esc(netTimeText(NET.lastSyncAt))+'</b>.';
  return '<p class="network-status-line">'+badge+'<span class="muted">'+extraHtml+'</span></p>';
}
/* ن2: اختيار عنوان LAN للرئيسي — دفاعي بالكامل.
 * status الحالي يعرض addresses (عناوين الجهاز) بس، ومفيش حقل
 * bind ولا أكشن لتقييد الاستماع. فالاختيار هنا بيحدد العنوان
 * المفضّل المعروض/المنسوخ للموظفين، والنص بيقول كده صراحة.
 * لو status عرض bindAddress (أو bindHost/listenAddress/
 * selectedAddress) الواجهة تعتبر التقييد مدعومًا وتبعت الاختيار
 * بأكشن networkSetBindAddress {bindAddress} — العقد المطلوب من
 * الـbackend موثق في تقرير التسليم، ولو الأكشن مش موجود الخطأ
 * يظهر للمستخدم وما تتكسرش الواجهة. */
function netBindInfo(){
  const rawList=(NET&&(NET.availableAddresses||NET.lanAddresses||NET.bindAddresses
    ||NET.addresses))||[];
  const addresses=(Array.isArray(rawList)?rawList:[]).map(a=>{
    if(typeof a==='string') return a?{address:a,label:a}:null;
    if(a&&typeof a==='object'){
      const addr=String(a.address||a.host||a.ip||'');
      return addr?{address:addr,
        label:String(a.label||a.name||a.interface||addr)}:null;
    }
    return null;
  }).filter(Boolean);
  const bindRaw=!NET?null
    :NET.bindAddress!=null?NET.bindAddress
    :NET.bindHost!=null?NET.bindHost
    :NET.listenAddress!=null?NET.listenAddress
    :NET.selectedAddress!=null?NET.selectedAddress:null;
  const supported=bindRaw!=null&&String(bindRaw)!=='';
  const current=supported?String(bindRaw)
    :(NET_BIND_CHOICE||(addresses[0]?addresses[0].address:''));
  return {addresses:addresses,current:current,supported:supported};
}
function networkBindHtml(){
  const info=netBindInfo();
  if(!info.addresses.length&&!info.supported) return '';
  const optsHtml=info.addresses.map(a=>'<option value="'+esc(a.address)+'"'
      +(a.address===info.current?' selected':'')+'>'+esc(a.label)
      +(a.label!==a.address?' — '+esc(a.address):'')+'</option>').join('')
    +'<option value="0.0.0.0"'+(info.current==='0.0.0.0'?' selected':'')
    +'>0.0.0.0 — كل عناوين الجهاز (متقدم)</option>';
  let h='<div class="field" style="margin:12px 0"><label>'
    +(info.supported?'عنوان استماع الخادم على شبكة المكتب (LAN)'
      :'عنوان الشبكة المفضّل اللي تديه للموظفين')
    +'</label><select data-net-bind-select dir="ltr">'+optsHtml+'</select>'
    +'<div class="hint field-hint">'
    +(info.supported
      ? 'الخادم بيستمع على العنوان المختار بس. تغييره ممكن يحتاج إعادة تشغيل الخادم أو البرنامج عشان يطبق فعليًا.'
      : 'اختيارك هنا بيحدد العنوان المفضّل اللي تنسخه للموظفين. تقييد استماع الخادم فعليًا على عنوان واحد لسه محتاج دعم من نسخة الويندوز؛ لحد ما يتوفر، الخادم شغال على شبكة المكتب زي ما هو.')
    +'</div></div>';
  if(info.current==='0.0.0.0')
    h+='<div class="alert red" role="alert">'+icon('alert')
      +'<span><b>تحذير متقدم:</b> 0.0.0.0 معناها الخادم مفتوح على <b>كل</b> '
      +'عناوين وشبكات الجهاز (واي فاي وكابل وأي شبكة تانية متوصل بيها)، '
      +'مش شبكة المكتب بس. ما تختارهاش إلا لو فاهم ومتأكد إن مفيش شبكة '
      +'غريبة واصلة للجهاز ده.</span></div>';
  return h;
}
document.addEventListener('change',async e=>{
  const selEl=e.target&&e.target.closest
    ?e.target.closest('[data-net-bind-select]'):null;
  if(!selEl) return;
  const value=String(selEl.value||'');
  NET_BIND_CHOICE=value;
  if(netBindInfo().supported){
    selEl.disabled=true;
    const r=await apiCall('networkSetBindAddress',{bindAddress:value});
    if(!r||r.ok===false){
      toast((r&&r.error)||'ما قدرتش أغيّر عنوان استماع الخادم','error');
      NET_BIND_CHOICE='';
    }else{
      if(r.network) applyNetwork(r.network);
      toast('اتغيّر عنوان استماع الخادم ✓','success');
    }
    await refreshNetworkStatus({panel:true});
    return;
  }
  refreshNetworkPanels(true);
  toast(value==='0.0.0.0'
    ?'خلي بالك: 0.0.0.0 بيفتح على كل شبكات الجهاز'
    :'اتحدد العنوان المفضّل للموظفين ✓',
    value==='0.0.0.0'?'error':'success');
});
/* ج1 (26.1.3): نموذجان منفصلان صراحة للموظف: تغيير كلمة مرور
 * الحساب على الرئيسي (networkChangeAccountPassword) ثم إعادة
 * تشفير المحلي، ومسار محلي مستقل لإعادة تشفير ملفات الجهاز /
 * الاسترداد (networkChangeOfflinePassword) لا يغيّر الحساب. */
function networkChangePasswordFormHtml(){
  const connected=!!(NET&&NET.connected);
  let h='<form id="network-change-account-password-form" class="network-pair-form" novalidate>'
    +'<h3>تغيير كلمة مرور الحساب على الرئيسي</h3>'
    +'<p class="muted">ده التغيير الحقيقي لكلمة مرور حسابك على جهاز المدير الرئيسي، '
    +'وبعده على طول يتعاد تشفير صندوق الصادر واللقطة المحلية ومحقق الدخول الأوفلاين '
    +'بالجديدة عشان إدخالك المعلّق ما يضيعش. لازم تكون متصل بالرئيسي؛ '
    +'لو غايب، كلمة مرور الحساب مش هتتغيّر من هنا.</p>'
    +(connected?'':'<div class="alert amber" role="alert">'+icon('alert')
      +'<span>الرئيسي مش متاح دلوقتي — استنى الاتصال بيه لتغيير كلمة مرور الحساب.</span></div>')
    +'<div class="form-grid">'
    +field('كلمة مرور الحساب الحالية',
      inp('currentPassword','','password','autocomplete="current-password" placeholder="كلمة مرور حسابك الحالية" required'))
    +field('كلمة مرور الحساب الجديدة',
      inp('newPassword','','password','autocomplete="new-password" placeholder="6 حروف أو أرقام على الأقل" required'),
      '6 على الأقل، ولازم تختلف عن الحالية')
    +field('تأكيد كلمة مرور الحساب الجديدة',
      inp('confirmPassword','','password','autocomplete="new-password" placeholder="اكتب الجديدة تاني للتأكيد" required'))
    +'</div>';
  if(NET_PW_MSG)
    h+='<div class="alert '+(NET_PW_MSG.ok?'green':'red')+'" role="alert">'
      +icon(NET_PW_MSG.ok?'check':'alert')
      +'<span>'+esc(NET_PW_MSG.text)+'</span></div>';
  h+='<div class="actions network-actions">'
    +'<button type="submit" class="btn">'+icon('lock')
    +' تغيير كلمة مرور الحساب على الرئيسي</button>'
    +'</div></form>'
    +'<details class="network-pair-form"><summary><b>إعادة تشفير ملفات الجهاز / الاسترداد</b></summary>'
    +'<p class="muted">المسار المحلي ده يعيد تشفير صندوق الصادر واللقطة على جهازك بس، '
    +'وما يغيّرش كلمة مرور حسابك على الرئيسي. استخدمه لو المدير غيّر كلمة المرور من الرئيسي '
    +'والصادر لسه متشفر بالقديمة: اكتب القديمة والجديدة الحالية للحساب.</p>'
    +'<form id="network-reencrypt-local-form" novalidate><div class="form-grid">'
    +field('الباسورد القديم لملفات الجهاز',
      inp('currentPassword','','password','autocomplete="current-password" placeholder="الباسورد اللي الصادر متشفر بيه" required'))
    +field('الباسورد الجديد لملفات الجهاز',
      inp('newPassword','','password','autocomplete="new-password" placeholder="كلمة مرور الحساب الحالية على الرئيسي" required'),
      '6 على الأقل')
    +field('تأكيد الباسورد الجديد لملفات الجهاز',
      inp('confirmPassword','','password','autocomplete="new-password" placeholder="اكتب الجديد تاني للتأكيد" required'))
    +'</div><div class="actions network-actions">'
    +'<button type="submit" class="btn white">'+icon('lock')
    +' إعادة تشفير ملفات الجهاز / الاسترداد</button>'
    +'</div></form></details>';
  return h;
}
function networkPanelHtml(ctx){
  ctx=ctx||'settings';
  if(!NET){
    return '<p class="muted">جاري معرفة حالة الشبكة…</p>'
      +(NET_ERROR?'<div class="alert red">'+icon('alert')+'<span>'+esc(NET_ERROR)+'</span></div>':'')
      +'<div class="actions network-actions"><button type="button" class="btn white" '
      +'data-net-act="refresh">تحديث الحالة</button></div>';
  }
  const mode=netMode();
  let h=networkStatusLineHtml();
  if(NET_ERROR)
    h+='<div class="alert amber">'+icon('alert')+'<span>'+esc(NET_ERROR)+'</span></div>';
  if(NET.lastError)
    h+='<div class="alert amber">'+icon('alert')+'<span>آخر مشكلة شبكة: '
      +esc(NET.lastError)+'</span></div>';

  if(mode==='browser'){
    h+='<div class="alert blue">'+icon('alert')+'<span><b>الشبكة والمزامنة في نسخة الويندوز فقط.</b> '
      +'نسخة المتصفح بتشتغل على جهاز واحد وبياناتها محفوظة في المتصفح ده بس. '
      +'عشان توصل كمبيوتر المدير بأجهزة الموظفين على شبكة المكتب، افتح البرنامج من نسخة الويندوز '
      +'المسطبة على كل جهاز.</span></div>';
    return h;
  }

  if(mode==='single'||!mode){
    h+='<p class="muted">البرنامج شغال دلوقتي على <b>جهاز واحد بس</b> وبياناته على الجهاز ده. '
      +'لو عندك كمبيوتر مدير وأجهزة موظفين على نفس شبكة المكتب، تقدر تخلي جهاز المدير هو '
      +'<b>الجهاز الرئيسي</b> اللي عليه البيانات، وكل موظف يشتغل من جهازه. '
      +'ولو الرئيسي غاب أو اتقفل، الموظف يقدر يدخّل بيانات جديدة بس في صندوق صادر، '
      +'وتتدمج تلقائيًا بأرقام نهائية لما الرئيسي يرجع.</p>'
      +'<div class="actions network-actions">'
      +'<button type="button" class="btn" data-net-act="set-main">'+icon('building')
      +' أنا الجهاز الرئيسي (المدير)</button>'
      +'<button type="button" class="btn blue" data-net-act="show-pair">'+icon('users')
      +' أنا كمبيوتر موظف</button>'
      +'<button type="button" class="btn white" data-net-act="refresh">تحديث الحالة</button>'
      +'</div>';
    if(NET_PAIR_CONTEXT===ctx) h+=networkPairFormHtml(ctx);
    return h;
  }

  if(mode==='main'){
    const addresses=Array.isArray(NET.addresses)?NET.addresses:[];
    const port=NET.port||48123;
    h+=NET.serverRunning
      ? '<div class="alert green">'+icon('check')+'<span>الخادم شغال — أجهزة الموظفين تقدر تتصل '
        +'وتزامن على شبكة المكتب.</span></div>'
      : '<div class="alert red">'+icon('alert')+'<span>الخادم واقف دلوقتي — الموظفون مش هيقدروا '
        +'يتصلوا أو يزامنوا لحد ما يشتغل. جرّب «تحديث الحالة»، ولو فضل واقف اقفل البرنامج وافتحه تاني.</span></div>';
    h+='<h3>عنوان الجهاز الرئيسي على الشبكة</h3>';
    h+=networkBindHtml();
    if(addresses.length){
      const bindCurrent=netBindInfo().current;
      h+='<div class="network-addresses">'+addresses.map(a=>
        '<div class="network-address"><span class="num" dir="ltr">'+esc(a)+':'+esc(port)+'</span>'
        +(String(a)===bindCurrent?' '+statusBadge('المفضّل','green'):'')
        +'<button type="button" class="btn white small-btn" data-net-act="copy-address" '
        +'data-address="'+esc(a)+'">نسخ العنوان</button></div>').join('')+'</div>'
        +'<p class="muted">الموظف يدوس «اكتشاف الجهاز الرئيسي» من جهازه فالعنوان بيتملى لوحده، '
        +'أو يكتب العنوان ده بنفسه. المنفذ: <b class="num" dir="ltr">'+esc(port)+'</b></p>';
    }else{
      h+='<p class="muted">مش لاقي عنوان شبكة للجهاز ده دلوقتي — اتأكد إنه متوصل بشبكة المكتب '
        +'(كابل أو واي فاي) ودوس «تحديث الحالة». المنفذ: <b class="num" dir="ltr">'+esc(port)+'</b></p>';
    }
    h+='<h3>اقتران جهاز موظف جديد</h3>';
    if(NET.pairing&&NET.pairing.code){
      h+='<div class="network-pair-box"><div class="muted">رمز الاقتران — اديه للموظف يكتبه على جهازه:</div>'
        +'<div class="network-pair-code num" dir="ltr">'+esc(NET.pairing.code)+'</div>'
        +(NET.pairing.expiresAt
          ? '<div class="muted">الرمز صالح لحد: <b>'+esc(netTimeText(NET.pairing.expiresAt))+'</b></div>':'')
        +'</div>';
    }else{
      h+='<p class="muted">ولّد رمز اقتران واديه للموظف، وهو يكتبه على جهازه مع اسم الدخول والباسورد بتوعه.</p>';
    }
    h+='<div class="actions network-actions">'
      +'<button type="button" class="btn blue" data-net-act="pairing-code">'+icon('lock')
      +(NET.pairing&&NET.pairing.code?' توليد رمز اقتران جديد':' توليد رمز اقتران')+'</button>'
      +'<button type="button" class="btn white" data-net-act="refresh">تحديث الحالة</button></div>';

    const devices=Array.isArray(NET.devices)?NET.devices:[];
    h+='<h3>أجهزة الموظفين المقترنة ('+fmtCount(devices.length)+')</h3>';
    if(devices.length){
      h+='<div class="network-list">'+devices.map(dv=>{
        const seenRaw=dv.lastSeenAt!=null?dv.lastSeenAt
          :dv.lastSeen!=null?dv.lastSeen
          :dv.lastSeen_at!=null?dv.lastSeen_at:dv.lastActivityAt;
        const seenRel=seenRaw
          ?relativeTimeText(seenRaw,Date.now(),uiLang()):'';
        const outboxInfo=deviceOutboxInfo(dv);
        return '<div class="network-row"><div class="network-row-main">'
        +'<b>'+esc(dv.name||'جهاز موظف')+'</b>'
        +(dv.revoked?' '+statusBadge('ملغي','red'):statusBadge('مقترن','green'))
        +(outboxInfo.pending>0
          ?' '+statusBadge(fmtCount(outboxInfo.pending)+' بالصادر','amber'):'')
        +'<div class="muted small">'
        +(dv.userName?'المستخدم: '+esc(dv.userName)+' — ':'')
        +(dv.createdAt?'اقترن: '+esc(netTimeText(dv.createdAt))+' — ':'')
        +(seenRaw?'آخر ظهور: '+esc(netTimeText(seenRaw))
          +(seenRel?' ('+esc(seenRel)+')':''):'لسه ما ظهرش')
        +(outboxInfo.pending!=null
          ?'<br>صندوق الصادر: '+(outboxInfo.pending>0
            ?'<b>'+fmtCount(outboxInfo.pending)+' عنصر معلّق</b> مستني الدمج'
            :'فاضي — مفيش معلّق')
            +(outboxInfo.reportedAt
              ?' (آخر إبلاغ: '+esc(netTimeText(outboxInfo.reportedAt))+')':'')
          :'')
        +'</div></div>'
        +(dv.revoked?'':'<button type="button" class="btn red small-btn" '
          +'data-net-act="revoke-device" data-id="'+esc(dv.id||'')+'" '
          +'data-name="'+esc(dv.name||'جهاز الموظف')+'">إلغاء اقتران الجهاز</button>')
        +'</div>';
      }).join('')+'</div>';
    }else h+='<p class="muted">لسه مفيش أجهزة موظفين مقترنة.</p>';

    const conflicts=Array.isArray(NET.conflicts)?NET.conflicts:[];
    h+='<h3>تعارضات محتاجة مراجعتك ('+fmtCount(conflicts.length)+')</h3>';
    if(conflicts.length){
      h+='<p class="muted">دي إدخالات وصلت من أجهزة الموظفين واتعارضت مع البيانات اللي على الرئيسي، '
        +'فما اتدمجتش لوحدها. راجع كل واحدة: «قبول ودمج» يدخّلها في البيانات، '
        +'و«رفض» يرميها ومش هتدخل.</p>'
        +'<div class="network-list">'+conflicts.map(c=>{
          const summary=netSummaryText(c.payloadSummary);
          return '<div class="network-row network-conflict"><div class="network-row-main">'
            +'<b>'+esc(netActionLabel(c))+'</b> '+statusBadge('متعارض','amber')
            +'<div class="muted small">'
            +(c.userName?'الموظف: '+esc(c.userName)+' — ':'')
            +(c.createdAt?'الوقت: '+esc(netTimeText(c.createdAt)):'')
            +'</div>'
            +(c.reason?'<div>سبب التعارض: <b>'+esc(c.reason)+'</b></div>':'')
            +(summary?'<div class="muted">ملخص الإدخال: '+esc(summary)+'</div>':'')
            +'</div><div class="actions network-actions network-row-actions">'
            +'<button type="button" class="btn small-btn" data-net-act="conflict-accept" '
            +'data-key="'+esc(c.key||'')+'">قبول ودمج</button>'
            +'<button type="button" class="btn red small-btn" data-net-act="conflict-reject" '
            +'data-key="'+esc(c.key||'')+'">رفض</button>'
            +'</div></div>';
        }).join('')+'</div>';
    }else h+='<p class="muted">مفيش تعارضات مستنية مراجعة ✓</p>';

    h+='<div class="actions network-actions" style="margin-top:22px">'
      +'<button type="button" class="btn white" data-net-act="stop-main">'
      +'إيقاف وضع الرئيسي (رجوع لجهاز واحد)</button></div>';
    return h;
  }

  if(mode==='employee'){
    if(NET.connected){
      h+='<div class="alert green">'+icon('check')+'<span>متصل بالجهاز الرئيسي'
        +(NET.host?' (<span class="num" dir="ltr">'+esc(NET.host)+':'+esc(NET.port||48123)+'</span>)':'')
        +' — شغلك بيتحفظ ويتزامن على الرئيسي على طول.</span></div>';
    }else{
      h+='<div class="alert amber" role="alert">'+icon('alert')
        +'<span><b>الرئيسي مش متاح — تقدر تدخّل بيانات جديدة بس، والتعديل والحذف والاعتماد '
        +'لما يرجع، والإدخال هيتدمج تلقائيًا بأرقام نهائية</b></span></div>';
    }
    if(NET.recoveryNeeded||NET.outboxLocked){
      h+='<div class="alert red" role="alert">'+icon('alert')
        +'<span><b>صندوق الصادر مقفول:</b> فيه '+fmtCount(netPending())
        +' إدخال معلّق متشفر بالباسورد القديم (الباسورد اتغيّر على الرئيسي على الأغلب). '
        +'اكتب الباسورد القديم هنا عشان يتعاد تشفير الصادر واللقطة بباسوردك الحالي وتقدر تزامن — '
        +'ما تمسحش أي ملف وما تفكش الاقتران.</span></div>'
        +'<form id="network-recover-form" class="network-pair-form" novalidate>'
        +'<div class="form-grid">'
        +field('الباسورد القديم',
          inp('oldPassword','','password','autocomplete="current-password" placeholder="الباسورد قبل ما يتغيّر" required'),
          'بيُستخدم هنا على جهازك بس لفك الصادر وإعادة تشفيره بالجديد')
        +'</div>'
        +'<div class="actions network-actions">'
        +'<button type="submit" class="btn">'+icon('lock')+' استرداد صندوق الصادر بالباسورد القديم</button>'
        +'</div></form>';
    }
    h+='<div class="network-counts">'
      +'<div class="network-count"><div class="v">'+fmtCount(netPending())+'</div>'
      +'<div class="k">في صندوق الصادر مستني الدمج</div></div>'
      +'<div class="network-count"><div class="v">'+fmtCount(netConflictsCount())+'</div>'
      +'<div class="k">متعارض مستني مراجعة المدير</div></div>'
      +'</div>';
    if(netConflictsCount()>0)
      h+='<p class="muted">العناصر المتعارضة مستنية المدير يراجعها على الجهاز الرئيسي ويقبلها أو يرفضها.</p>';
    h+='<div class="actions network-actions">'
      +'<button type="button" class="btn blue" data-net-act="sync-now">'+icon('repeat')
      +' مزامنة دلوقتي</button>'
      +'<button type="button" class="btn white" data-net-act="refresh">تحديث الحالة</button>'
      +'</div>'
      +'<h3>عناصر صندوق الصادر</h3>';
    if(NET_OUTBOX_ERROR)
      h+='<div class="alert red">'+icon('alert')+'<span>'+esc(NET_OUTBOX_ERROR)+'</span></div>';
    if(NET_OUTBOX===null){
      h+='<p class="muted">جاري تحميل عناصر الصادر…</p>';
    }else if(!NET_OUTBOX.length){
      h+='<p class="muted">صندوق الصادر فاضي — كل إدخالك اتدمج على الرئيسي ✓</p>';
    }else{
      h+='<div class="network-list">'+NET_OUTBOX.map(it=>{
        const summary=netSummaryText(it.summary);
        const conflict=it.status==='conflict'||!!it.conflictReason;
        return '<div class="network-row"><div class="network-row-main">'
          +'<b>'+esc(netActionLabel(it))+'</b> '
          +statusBadge(netOutboxStatusText(it.status),conflict?'amber':'blue')
          +'<div class="muted small">'
          +(it.createdAt?'اتسجل: '+esc(netTimeText(it.createdAt)):'')+'</div>'
          +(it.conflictReason?'<div>سبب التعارض: <b>'+esc(it.conflictReason)+'</b></div>':'')
          +(summary?'<div class="muted">ملخص الإدخال: '+esc(summary)+'</div>':'')
          +'</div></div>';
      }).join('')+'</div>';
    }
    h+=networkChangePasswordFormHtml();
    h+='<div class="actions network-actions" style="margin-top:22px">'
      +'<button type="button" class="btn white" data-net-act="disconnect">'
      +'فك الاقتران (رجوع لجهاز واحد)</button></div>';
    return h;
  }

  h+='<p class="muted">وضع شبكة غير معروف: '+esc(mode)+'</p>'
    +'<div class="actions network-actions"><button type="button" class="btn white" '
    +'data-net-act="refresh">تحديث الحالة</button></div>';
  return h;
}
function displayModeCard(){
  const mode=uiMode();
  return '<div class="card"><h2>شكل القائمة</h2>'
    +'<p class="muted"><b>الوضع المبسط</b> يخلي الأساسي ظاهر: الرئيسية والمشاريع وقبض وصرف والناس والتقارير، وباقي الشاشات تحت «المزيد». '
    +'الوضع الكامل يظهر كل الشاشات في القائمة. وضع المحاسب والشاشات المحاسبية موجودة في الحالتين، واختيارك بيتحفظ.</p>'
    +'<div class="actions">'
    +'<button type="button" class="btn '+(mode==='simple'?'':'white')+'" data-act="ui-mode-set" data-mode="simple">الوضع المبسط</button>'
    +'<button type="button" class="btn '+(mode==='full'?'':'white')+'" data-act="ui-mode-set" data-mode="full">الوضع الكامل</button>'
    +'</div></div>';
}
function networkSettingsCard(){
  const existing=networkExistingSetup();
  if(!networkUiVisible()){
    return '<div class="card network-card"><h2>الشبكة والمزامنة (اختياري)</h2>'
      +'<p class="muted">لو شغال على جهاز واحد، سيبها مخفية ومش هتشوف بطاقتها ولا شارتها. '
      +'فعّل ظهورها بس لو هتوصل كمبيوتر المدير بأجهزة موظفين على شبكة المكتب.</p>'
      +'<div class="actions"><button type="button" class="btn blue" data-act="network-ui-toggle" data-enabled="1">'
      +icon('swap')+' إظهار إعدادات الشبكة والمزامنة</button></div></div>';
  }
  return '<div class="card network-card"><h2>الشبكة والمزامنة</h2>'
    +(existing
      ?'<div class="alert blue">'+icon('alert')+'<span>فيه إعداد شبكة قائم أو عناصر مستنية، فبطاقة الشبكة ظاهرة دايمًا عشان التحذيرات ما تختفيش.</span></div>'
      :'<p class="muted">إيقاف ظهور الشبكة بيخفي البطاقة والشارة بس؛ ما بيمسحش بيانات ولا بيفك اقتران.</p>'
        +'<div class="actions"><button type="button" class="btn white" data-act="network-ui-toggle" data-enabled="0">إخفاء الشبكة والمزامنة</button></div>')
    +'<div data-network-panel data-network-context="settings">'
    +networkPanelHtml('settings')+'</div></div>';
}
function openNetworkModal(opts){
  opts=opts||{};
  const root=$('#modal-root');
  if(!root) return;
  root.innerHTML='<div class="modal-back"><div class="modal network-modal" role="dialog" '
    +'aria-modal="true" aria-label="الشبكة والمزامنة"><h2>الشبكة والمزامنة</h2>'
    +'<div data-network-panel data-network-context="modal">'+networkPanelHtml('modal')+'</div>'
    +'<div class="actions" style="justify-content:center;margin-top:22px">'
    +'<button type="button" class="btn gray" data-net-act="close-modal">إغلاق</button>'
    +'</div></div></div>';
  translateDom(root);
  const back=$('.modal-back',root);
  if(back) back.addEventListener('click',e=>{
    if(e.target.classList.contains('modal-back')) closeNetworkModal();
  });
  if(!opts.skipFetch) refreshNetworkStatus({panel:true});
  else if(netMode()==='employee'&&NET_OUTBOX===null) fetchNetworkOutbox(true);
}
function closeNetworkModal(skipAuthRefresh){
  const root=$('#modal-root');
  if(root) root.innerHTML='';
  if(NET_PAIR_CONTEXT==='modal') NET_PAIR_CONTEXT=null;
  if(!skipAuthRefresh&&NET_AUTH_DIRTY){
    NET_AUTH_DIRTY=false;
    if(!loggedIn) apiCall('getState',{}).then(()=>showAuthScreenForState());
    else if(!hasUnsavedInputs()) render();
  }
}

/* ---------- أفعال الشبكة ---------- */
async function netCall(action,data,successMsg){
  const r=await apiCall(action,data||{});
  if(!r||r.ok===false){
    toast((r&&r.error)||'حصلت مشكلة في الشبكة، حاول تاني','error');
    return null;
  }
  if(r.network) applyNetwork(r.network);
  if(successMsg) toast(successMsg,'success');
  return r;
}
document.addEventListener('click',async e=>{
  const el=e.target.closest?e.target.closest('[data-net-act]'):null;
  if(!el) return;
  const act=el.getAttribute('data-net-act');
  if(act==='open-settings'){
    if(loggedIn&&view.name!=='settings'){ editItem={}; go('settings',{}); }
    return;
  }
  if(act==='close-modal'){ closeNetworkModal(); return; }
  if(el.disabled) return;
  el.disabled=true;
  try{
    if(act==='refresh'){
      await refreshNetworkStatus({panel:true});
      if(netMode()==='employee') await fetchNetworkOutbox(true);
    }
    else if(act==='show-pair'){
      const panel=el.closest('[data-network-panel]');
      NET_PAIR_CONTEXT=panel?(panel.getAttribute('data-network-context')||'settings'):'settings';
      NET_PAIR_ERROR=''; NET_DISCOVER_MSG='';
      if(!NET_PAIR_DRAFT.deviceName&&NET&&NET.deviceName)
        NET_PAIR_DRAFT.deviceName=NET.deviceName;
      refreshNetworkPanels(true);
      const form=$('#network-pair-form');
      if(form){
        try{ form.scrollIntoView({behavior:'smooth',block:'start'}); }catch(err){}
        const first=form.querySelector('input[name="host"]');
        if(first) setTimeout(()=>{ try{first.focus({preventScroll:true});}catch(err){} },80);
      }
    }
    else if(act==='hide-pair'){
      NET_PAIR_CONTEXT=null; NET_PAIR_ERROR=''; NET_DISCOVERED=[]; NET_DISCOVER_MSG='';
      NET_PAIR_DRAFT.password=''; NET_PAIR_DRAFT.code='';
      refreshNetworkPanels(true);
    }
    else if(act==='discover'||act==='discover-pick'){
      const form=el.closest('#network-pair-form');
      if(form) capturePairDraft(form);
      if(act==='discover-pick'){
        const found=NET_DISCOVERED[Math.round(num(el.getAttribute('data-index')))];
        if(found){
          NET_PAIR_DRAFT.host=String(found.host||'');
          NET_PAIR_DRAFT.port=String(found.port||48123);
          NET_DISCOVER_MSG='';
          refreshNetworkPanels(true);
          toast('اتملى عنوان الجهاز الرئيسي ✓ — اكتب رمز الاقتران واسم الدخول والباسورد','success');
        }
      }else{
        const r=await apiCall('networkDiscover',{code:NET_PAIR_DRAFT.code||''});
        if(!r||r.ok===false){
          NET_DISCOVER_MSG=(r&&r.error)
            ||'ما قدرتش أكتشف الجهاز الرئيسي — اكتب عنوانه بنفسك من شاشة المدير';
          toast(NET_DISCOVER_MSG,'error');
        }else{
          NET_DISCOVERED=Array.isArray(r.found)?r.found:[];
          if(NET_DISCOVERED.length){
            NET_PAIR_DRAFT.host=String(NET_DISCOVERED[0].host||'');
            NET_PAIR_DRAFT.port=String(NET_DISCOVERED[0].port||48123);
            NET_DISCOVER_MSG=NET_DISCOVERED.length>1
              ? 'لقينا أكتر من جهاز رئيسي وملينا أول واحد — اختار بتاعك من الأزرار اللي فوق لو مش هو.'
              : '';
            toast('لقينا الجهاز الرئيسي وملينا عنوانه ✓ — اكتب رمز الاقتران واسم الدخول والباسورد','success');
          }else{
            NET_DISCOVER_MSG='مش لاقي جهاز رئيسي على الشبكة دلوقتي — اتأكد إن كمبيوتر المدير شغال '
              +'والبرنامج مفتوح عليه ووضع الرئيسي مفعّل، وإن الجهازين على نفس شبكة المكتب، '
              +'أو اكتب عنوان الرئيسي بنفسك.';
            toast(NET_DISCOVER_MSG,'error');
          }
        }
        refreshNetworkPanels(true);
      }
    }
    else if(act==='set-main'){
      const r=await netCall('networkSetMode',{mode:'main'},
        'الجهاز ده بقى الجهاز الرئيسي ✓ — ولّد رمز اقتران لكل موظف');
      if(r) refreshNetworkPanels(true);
    }
    else if(act==='stop-main'){
      const ok=await netConfirm('إيقاف وضع الرئيسي',
        '<div class="confirm-sentence">الجهاز ده هيرجع <b>جهاز واحد</b> والخادم هيقف، '
        +'فأجهزة الموظفين مش هتقدر تتصل أو تزامن. بياناتك على الجهاز ده زي ما هي ومش هتتمسح.<br>تكمل؟</div>',
        'أيوه، أوقف وضع الرئيسي','amber');
      if(ok){
        const r=await netCall('networkSetMode',{mode:'single'},
          'رجع الجهاز ده جهاز واحد ✓');
        if(r) refreshNetworkPanels(true);
      }
    }
    else if(act==='pairing-code'){
      const r=await netCall('networkPairingCode',{},
        'اتولّد رمز اقتران جديد — اديه للموظف قبل ما يخلص وقته');
      if(r) refreshNetworkPanels(true);
    }
    else if(act==='copy-address'){
      const address=el.getAttribute('data-address')||'';
      let copied=false;
      try{ await navigator.clipboard.writeText(address); copied=true; }catch(err){}
      if(!copied){
        const ta=document.createElement('textarea');
        ta.value=address; ta.style.position='fixed'; ta.style.opacity='0';
        document.body.appendChild(ta); ta.select();
        try{ copied=document.execCommand('copy'); }catch(err){}
        ta.remove();
      }
      toast(copied?'اتنسخ عنوان الجهاز الرئيسي ✓':'العنوان: '+address,copied?'success':'');
    }
    else if(act==='revoke-device'){
      const name=el.getAttribute('data-name')||'جهاز الموظف';
      const ok=await netConfirm('إلغاء اقتران جهاز',
        '<div class="confirm-sentence">هيتلغي اقتران <b>'+esc(name)+'</b> ومش هيقدر يتصل '
        +'بالجهاز الرئيسي أو يزامن بعد كده. بيانات الشغل اللي اتدمجت قبل كده زي ما هي.<br>تكمل؟</div>',
        'أيوه، الغي اقتران الجهاز','red');
      if(ok){
        const r=await netCall('networkRevokeDevice',
          {deviceId:el.getAttribute('data-id')||''},'اتلغى اقتران الجهاز ✓');
        if(r) refreshNetworkPanels(true);
      }
    }
    else if(act==='conflict-accept'||act==='conflict-reject'){
      const accept=act==='conflict-accept';
      const ok=await netConfirm(accept?'قبول التعارض ودمجه':'رفض التعارض',
        '<div class="confirm-sentence">'
        +(accept?'الإدخال المتعارض ده هيدخل في البيانات على الجهاز الرئيسي وياخد رقمه النهائي.'
                :'الإدخال المتعارض ده هيترفض ومش هيدخل في البيانات، ومفيش رجوع بعد الرفض.')
        +'<br>تكمل؟</div>',
        accept?'أيوه، اقبل وادمج':'أيوه، ارفض الإدخال',accept?'':'red');
      if(ok){
        const r=await netCall('networkConflictResolve',
          {key:el.getAttribute('data-key')||'',decision:accept?'accept':'reject'},
          accept?'اتقبل التعارض واتدمج ✓':'اترفض الإدخال المتعارض');
        if(r){
          await apiCall('getState',{});
          refreshNetworkPanels(true);
          if(loggedIn&&view.name!=='settings'&&!networkModalOpenAny()&&!hasUnsavedInputs()) render();
        }
      }
    }
    else if(act==='sync-now'){
      const r=await apiCall('networkSyncNow',{});
      if(!r||r.ok===false){
        toast((r&&r.error)||'المزامنة ما تمتش — الرئيسي لسه مش متاح؟','error');
      }else{
        if(r.network) applyNetwork(r.network);
        NET_AUTH_DIRTY=true;
        if(!r.state) await apiCall('getState',{});
        const p=netPending();
        toast(p?('لسه فيه '+fmtCount(p)+' في صندوق الصادر مستني الدمج')
               :'المزامنة خلصت — صندوق الصادر فاضي ✓',p?'':'success');
        NET_OUTBOX=null;
        refreshNetworkPanels(true);
        await fetchNetworkOutbox(true);
        if(loggedIn&&view.name!=='settings'&&!networkModalOpenAny()&&!hasUnsavedInputs()) render();
      }
    }
    else if(act==='disconnect'){
      const p=netPending();
      const ok=await netConfirm('فك الاقتران',
        '<div class="confirm-sentence">الجهاز ده هيفك اقترانه بالجهاز الرئيسي ويرجع <b>جهاز واحد</b>.'
        +(p?'<br><b>خلي بالك:</b> لسه فيه '+fmtCount(p)+' إدخال في صندوق الصادر ما اتدمجش على الرئيسي — '
            +'الأأمن تستنى الرئيسي يرجع وتزامن الأول عشان ما يضيعش شغل.':'')
        +'<br>تكمل؟</div>',
        'أيوه، فك الاقتران','amber');
      if(ok){
        const r=await netCall('networkDisconnect',{},
          'اتفك الاقتران ورجع الجهاز ده جهاز واحد');
        if(r){
          NET_OUTBOX=null;
          NET_AUTH_DIRTY=true;
          if(!r.state) await apiCall('getState',{});
          refreshNetworkPanels(true);
          if(loggedIn&&view.name!=='settings'&&!networkModalOpenAny()&&!hasUnsavedInputs()) render();
        }
      }
    }
  }finally{
    if(el.isConnected) el.disabled=false;
  }
});

function usersSettingsCard(){
  if(!isAdmin()) return '';
  const users=settings().users||[];
  const editing=editingUserId==='new'
    ? {id:'',name:'',username:'',active:true,
       permissions:(typeof L().defaultUserPermissions==='function'
         ? L().defaultUserPermissions() : {})}
    : users.find(u=>u.id===editingUserId);
  let h='<div class="card"><h2>المستخدمون والصلاحيات</h2>'
    +'<p class="muted">زود مستخدم أو اتنين يشتغلوا على نفس البرنامج، وعلّم لكل قسم: عرض، تسجيل، تعديل، مسح، تصدير، استيراد، طباعة، اعتماد — أو متوقف فيختفي القسم عنه ويتمنع الحفظ فيه فعليًا. باسورد المسح الكلي واسترجاع النسخ وإدارة المستخدمين للمدير الرئيسي بس.</p>';
  if(users.length){
    h+='<div class="table-wrap"><table><thead><tr><th>المستخدم</th><th>اسم الدخول</th><th>الحالة</th><th></th></tr></thead><tbody>'
      +users.map(u=>'<tr><td><b>'+esc(u.name)+'</b></td><td>'+esc(u.username||u.name)+'</td>'
        +'<td>'+statusBadge(u.active===false?'متوقف':'شغال',u.active===false?'red':'green')+'</td>'
        +'<td><button type="button" class="btn white small-btn" data-act="user-edit" data-id="'+esc(u.id)+'">تعديل الصلاحيات</button> '
        +'<button type="button" class="btn red small-btn" data-act="user-delete" data-id="'+esc(u.id)+'">حذف</button></td></tr>').join('')
      +'</tbody></table></div>';
  }else h+='<p class="muted">لسه مفيش مستخدمين إضافيين.</p>';
  h+='<div class="actions"><button type="button" class="btn blue" data-act="user-new">+ إضافة مستخدم</button></div>';
  if(editing){
    const sections=(typeof L().PERMISSION_SECTIONS!=='undefined')
      ? L().PERMISSION_SECTIONS : [];
    const perms=(typeof L().normalizePermissions==='function')
      ? L().normalizePermissions(editing.permissions) : (editing.permissions||{});
    h+='<form id="user-form" style="margin-top:22px"><h3>'
      +(editing.id?'تعديل مستخدم وصلاحياته':'مستخدم جديد')+'</h3>'
      +'<input type="hidden" name="id" value="'+esc(editing.id||'')+'">'
      +'<div class="form-grid">'
      +field('اسم المستخدم',inp('name',editing.name,'text','placeholder="مثال: أحمد المحاسب" required'))
      +field('اسم الدخول',inp('username',editing.username||editing.name,'text','placeholder="الاسم اللي هيختاره في شاشة الدخول" required'))
      +field(editing.id?'باسورد جديد (سيبه فاضي لو مش هتغيره)':'باسورد المستخدم',
        inp('password','','password','autocomplete="new-password" placeholder="6 حروف أو أرقام على الأقل"'+(editing.id?'':' required')))
      +field('الحالة',sel('active',options([
          {id:'1',name:'شغال'},{id:'0',name:'متوقف'}],
          editing.active===false?'0':'1')))
      +'</div>'
      +(editing.id?'<div id="user-password-warning">'+userPasswordWarningHtml()+'</div>':'')
      +'<div class="actions" style="margin:12px 0">'
      +'<button type="button" class="btn white small-btn" data-act="perm-preset" data-preset="view">عرض وتصدير وطباعة بس</button>'
      +'<button type="button" class="btn white small-btn" data-act="perm-preset" data-preset="work">شغل يومي من غير مسح أو اعتماد</button>'
      +'<button type="button" class="btn white small-btn" data-act="perm-preset" data-preset="stop">توقيف الكل</button></div>'
      +'<div class="table-wrap perm-wrap"><table class="perm-table"><thead><tr><th>القسم</th>'
      +((typeof L().PERMISSION_ACTIONS!=='undefined')?L().PERMISSION_ACTIONS:
        [{id:'view',label:'عرض'},{id:'create',label:'تسجيل'},{id:'edit',label:'تعديل'},
         {id:'delete',label:'مسح'},{id:'export',label:'تصدير'},{id:'import',label:'استيراد'},
         {id:'print',label:'طباعة'},{id:'approve',label:'اعتماد'}])
        .map(a=>'<th>'+esc(a.label)+'</th>').join('')
      +'<th>متوقف</th></tr></thead><tbody>'
      +sections.map(sec=>{
          const p=perms[sec.id]||{};
          const actions=(typeof L().PERMISSION_ACTIONS!=='undefined')?L().PERMISSION_ACTIONS:
            [{id:'view',label:'عرض'},{id:'create',label:'تسجيل'},{id:'edit',label:'تعديل'},
             {id:'delete',label:'مسح'},{id:'export',label:'تصدير'},{id:'import',label:'استيراد'},
             {id:'print',label:'طباعة'},{id:'approve',label:'اعتماد'}];
          const stopped=!actions.some(a=>p[a.id]);
          const box=a=>'<td><input type="checkbox" aria-label="'+esc(sec.label+' '+a.label)
            +'" name="perm_'+esc(sec.id)+'_'+esc(a.id)+'"'+(p[a.id]?' checked':'')+'></td>';
          return '<tr><td>'+esc(sec.label)+'</td>'+actions.map(box).join('')
            +'<td><input type="checkbox" aria-label="'+esc(sec.label+' متوقف')
            +'" name="stopped_'+esc(sec.id)+'"'+(stopped?' checked':'')+'></td></tr>';
        }).join('')
      +'</tbody></table></div>'
      +'<p class="muted small">التصدير والاستيراد والطباعة والاعتماد صلاحيات منفصلة: اللي يعرض بس مش لازم يصدّر، '
      +'واللي يسجل مش لازم يعتمد أمر تغيير أو عرض سعر.</p>'
      +'<div class="actions" style="margin-top:18px">'
      +'<button class="btn" type="submit">'+icon('check')+' حفظ المستخدم والصلاحيات</button>'
      +'<button class="btn gray" type="button" data-act="user-cancel">إلغاء</button>'
      +'</div></form>';
  }
  return h+'</div>';
}
function fontLanguageCard(){
  const fonts=(typeof L().UI_FONTS!=='undefined')?L().UI_FONTS:[];
  const fontCards=fonts.map(f=>{
    return '<button type="button" class="font-card'+(uiFont()===f.id?' active':'')
      +'" data-act="font-set" data-font="'+esc(f.id)+'" style="font-family:'+esc(f.family)+'">'
      +'<div><b>'+esc(f.label)+'</b></div>'
      +'<div class="sample">بناء للمقاولات 123<br>Binaa Construction 123</div>'
      +'<div class="muted small">'+esc(f.note||'')+'</div></button>';
  }).join('');
  return '<div class="card"><h2>مكتبة الخطوط ولغة البرنامج</h2>'
    +'<p class="muted">اختار خط الواجهة وهتشوفه فورًا في البرنامج كله. الخطوط مضمّنة جوه البرنامج وتشتغل من غير إنترنت. ولغة البرنامج عربي أو إنجليزي، والاتجاه بيتبدل معاها.</p>'
    +'<h3>لغة البرنامج</h3><div class="actions">'
    +'<button type="button" class="btn '+(uiLang()==='ar'?'':'white')+'" data-act="lang-set" data-lang="ar">العربية</button>'
    +'<button type="button" class="btn '+(uiLang()==='en'?'':'white')+'" data-act="lang-set" data-lang="en">English</button>'
    +'</div><h3 style="margin-top:22px">خط الواجهة</h3>'
    +'<div class="font-grid">'+fontCards+'</div></div>';
}
VIEWS.settings=function(){
  const st=settings(), rates=taxRates();
  const sched=st.backupSchedule||{mode:'off',folder:''};
  const canSettingsEdit=can('settings','edit');
  const canBackup=can('settings','create');
  /* بطاقة الشبكة دايمًا ظاهرة حتى للموظف اللي مالوش صلاحية تعديل إعدادات */
  let h=displayModeCard()+networkSettingsCard();
  if(canSettingsEdit){
    h+='<form id="settings-form" class="card"><h2>بيانات الشركة والضرائب</h2><div class="form-grid">'
      +field('اسم الشركة',inp('companyName',st.companyName,'text','placeholder="اسم شركتك اللي هيظهر في البرنامج والمطبوعات"'))
      +(isAdmin()?field('اسمك (المدير الرئيسي)',inp('actorName',st.actorName,'text','placeholder="مثال: حامد"'),
        'بيظهر في سجل التدقيق: مين عمل إيه'):'')
      +field('ضريبة القيمة المضافة %',inp('vat',rates.vat,'number','step="0.01" min="0"'))
      +field('ضريبة الجدول %',inp('schedule',rates.schedule,'number','step="0.01" min="0"'))
      +field('خصم أرباح تجارية وصناعية %',inp('withholding',rates.withholding,'number','step="0.01" min="0"'),'1% / 3% / 5% حسب النشاط')
      +field('قفل تلقائي بعد خمول (دقيقة)',inp('idleLockMinutes',st.idleLockMinutes||0,'number','min="0" step="1"'),'الافتراضي 15 دقيقة من أول تعيين باسورد فتح — و0 يعني مفيش قفل تلقائي')
      +field('تنبيه تسليم المشاريع قبلها بـ (يوم)',inp('deliveryAlertDays',st.deliveryAlertDays==null?30:st.deliveryAlertDays,'number','min="0" max="365" step="1"'),
        'إعداد عام لكل المشاريع، وكل مشروع يقدر يبقى له فترة خاصة من تعديل المشروع')
      +'</div><p class="muted">النسب الافتراضية: قيمة مضافة 14%، ضريبة جدول 8%، خصم أرباح 1% (و3%/5% حسب النشاط). كلها قابلة للتعديل هنا، ومراجعتها وتطبيقها حسب النشاط والقانون والتعليمات الحالية مسؤولية المحاسب.</p><div class="actions"><button class="btn" type="submit">'+icon('check')+' حفظ الإعدادات</button></div></form>';
  }
  h+=usersSettingsCard()+fontLanguageCard()
    +'<div class="card"><h2>حجم الشاشة</h2>'
    +'<p class="muted">كبّر أو صغّر الأيقونات والكلام وكل الشاشات زي تكبير الشاشة في الكمبيوتر. '
    +'الحجم الحالي <b class="zoom-pct" dir="ltr">'+uiZoom()+'%</b> — دوس أي نسبة وهتتطبق على طول وتتحفظ. '
    +'وتقدر كمان من زراري التكبير والتصغير اللي فوق في الشريط، أو من لوحة المفاتيح. الطباعة مش بتتأثر.</p>'
    +'<div class="zoom-levels">'
    +UI_ZOOM_LEVELS.map(z=>'<button type="button" class="zoom-level'+(z===uiZoom()?' active':'')
        +'" data-act="zoom-set" data-zoom="'+z+'">'+z+'%</button>').join('')
    +'</div></div>';
  if(isAdmin()){
    h+='<form id="passwords-form" class="card"><h2>الباسوردات</h2>'
      +'<p class="muted">باسورد فتح المدير: '+(st.hasOpenPassword?statusBadge('متعيّن ✓','green'):statusBadge('مش متعيّن','red'))
      +' &nbsp; باسورد المسح: '+(st.hasWipePassword?statusBadge('متعيّن ✓','green'):statusBadge('مش متعيّن','red'))+'</p>'
      +'<div id="passwords-outbox-warning">'+passwordsOutboxWarningHtml()+'</div>'
      +'<div class="form-grid">'
      +(st.hasOpenPassword?field('باسورد الفتح الحالي',inp('currentOpen','','password','autocomplete="current-password"')):'')
      +(st.hasWipePassword?field('باسورد المسح الحالي',inp('currentWipe','','password','autocomplete="current-password" placeholder="لازم لو هتغيّر باسورد المسح"'),
        'تغيير باسورد المسح يطلب الحالي نفسه'):'')
      +field('باسورد فتح جديد',inp('newOpen','','password','autocomplete="new-password" placeholder="6 على الأقل — سيبه فاضي لو مش عايز تغيّره"'))
      +field('باسورد مسح جديد (مختلف عن الفتح)',inp('newWipe','','password','autocomplete="new-password" placeholder="6 على الأقل — سيبه فاضي لو مش عايز تغيّره"'))
      +'</div><div class="actions"><button class="btn navy" type="submit">'+icon('lock')+' حفظ الباسوردات</button></div></form>';
  }
  h+=dataTransferSettingsCard();
  if(canBackup){
    h+='<div class="card"><h2>النسخة الاحتياطية</h2><p class="muted">إصدار البرنامج: <b>'+esc(st.appVersion||(L().APP_VERSION||''))+'</b></p>'
      +'<div class="alert amber">'+icon('shield')+'<span><b>الأأمن: النسخة المشفرة بباسورد.</b> '
      +'النسخة العادية <b>غير مشفرة</b> وأي حد يوصل للملف يقدر يقرأ بيانات الشركة، '
      +'فما تحطهاش في مجلد مشترك أو شبكة أو فلاشة بتتنقل بين الناس. '
      +'المشفرة سهلة: باسورد تكتبه مرتين، واحفظه في مكان آمن لأنه لو ضاع النسخة مش هتتفتح.</span></div>'
      +'<p class="muted">نزّل نسخة من كل بياناتك واحفظها في مكان آمن. البرنامج بياخد نسخة أمان تلقائيًا قبل أي استرجاع أو مسح. النسخة ما تشملش باسوردات الفتح والمسح ولا باسوردات المستخدمين وصلاحياتهم — دول يفضلوا زي ما هم على الجهاز الحالي بعد الاسترجاع.</p>'
      +'<p class="muted">آخر نسخة احتياطية: <b>'
      +(st.lastBackupAt?fmtDate(String(st.lastBackupAt).slice(0,10)):'لسه ما اتعملتش نسخة')
      +'</b><br>آخر نسخة خارج الجهاز: <b>'
      +(st.lastExternalBackupAt?fmtDate(String(st.lastExternalBackupAt).slice(0,10))+(st.lastExternalBackupEncrypted?' — مشفرة':' — غير مشفرة'):'لسه ما اتعملتش')
      +'</b></p>'
      +'<div class="alert '+(st.autoBackupEncrypted?'green':'amber')+'">'+icon('shield')+'<span>'
      +(st.autoBackupEncrypted
        ? 'النسخ التلقائية والمجدولة <b>مشفرة افتراضيًا</b> بباسورد فتح المدير الحالي (في الذاكرة بس، مش محفوظ في ملف). لو غيّرت باسورد الفتح، احتفظ بالقديم لفتح النسخ القديمة.'
        : 'النسخ التلقائية هتتشفر بباسورد فتح المدير لما تدخل بيه. من غير باسورد فتح، مفيش مفتاح آمن للتشفير التلقائي — عيّن باسورد فتح من فوق.')
      +'</span></div>'
      +scheduledBackupStatusHtml()+integrityStatusHtml()
      +'<div class="actions">'
      +'<button class="btn white" data-act="integrity-check">'+icon('shield')+' فحص سلامة البيانات</button>'
      +'<button class="btn white" data-act="check-updates">'+icon('download')+' فحص تحديث جديد</button>'
      +'<button class="btn navy" data-act="export-encrypted">'+icon('lock')+' تنزيل نسخة مشفرة بباسورد (الأأمن)</button>'
      +'<button class="btn white" data-act="export-backup">'+icon('download')+' تنزيل نسخة عادية غير مشفرة</button>'
      +'<button class="btn white" data-act="manual-backup">'+icon('shield')+' نسخة أمان دلوقتي على الجهاز</button>'
      +(isAdmin()?'<label class="btn white" style="cursor:pointer">'+icon('up')+' استرجاع نسخة احتياطية'
        +'<input type="file" id="import-file" accept=".json,application/json" style="display:none"></label>':'')
      +'</div></div>';
  }
  if(canSettingsEdit&&canBackup){
    const sharedFolder=/^(\\\\|\/\/)|shared|network|onedrive|google drive|dropbox|مجلد مشترك|شبكة/i.test(String(sched.folder||''));
    const schedStatus=scheduledBackupStatus();
    if((sched.mode||'off')==='off')
      h+='<div class="card"><h2>فعّل النسخ اليومي المشفر</h2>'
        +'<p class="muted">لسه النسخ اليومي الخارجي مش مفعّل. اختار فلاشة أو مجلدًا خارجيًا مرة واحدة، والبرنامج يعمل نسخة مشفرة كل يوم بعد دخول المدير.</p>'
        +'<div class="actions"><button type="button" class="btn navy" data-act="backup-setup-open">إعداد النسخ اليومي المشفر</button></div></div>';
    h+='<form id="backup-schedule-form" class="card"><h2>نسخة احتياطية مجدولة</h2>'
      +scheduledBackupStatusHtml()
      +(sharedFolder
        ? '<div class="alert red">'+icon('alert')+'<span><b>خلي بالك:</b> المجلد المختار شكله مشترك/شبكة/سحابة'
          +(schedStatus&&schedStatus.state==='encrypted'
            ? ' — النسخ مشفرة، بس الأأمن برضه مجلد خاص أو فلاشة عندك.'
            : ' والنسخ المجدولة مش مشفرة فعلًا دلوقتي — أي حد له وصول للمجلد ممكن يقرأها. اختار مجلد خاص أو فعّل التشفير وادخل بباسورد المدير.')
          +'</span></div>'
        : '')
      +'<p class="muted">البرنامج يعمل نسخة لوحده عند فتحه لو جه ميعادها، ويراجع كل ساعة وهو مفتوح. '
      +'في نسخة الويندوز اختار فولدر أو فلاشة، والنسخ القديمة المجدولة بتتمسح تلقائيًا بعد العدد اللي تختاره. '
      +'في نسخة المتصفح النسخة بتنزل كملف في مجلد التنزيلات لأن المتصفح ما يقدرش يكتب في فولدر تختاره.</p>'
      +'<div class="form-grid">'
      +field('الجدولة',sel('mode',options([
          {id:'off',name:'مش شغالة'},{id:'daily',name:'كل يوم'},
          {id:'weekly',name:'كل أسبوع'}],sched.mode||'off')))
      +field('مجلد النسخ أو الفلاشة (نسخة الويندوز)',inp('folder',sched.folder,'text','placeholder="سيبه فاضي للمجلد الافتراضي"'))
      +field('تشفير النسخ المجدولة',sel('encrypt',options([
          {id:'1',name:'مشفرة بباسورد فتح المدير (الأأمن)'},
          {id:'0',name:'غير مشفرة (مش مستحسن)'}],sched.encrypt===false?'0':'1')),
        'لو غيّرت باسورد الفتح احتفظ بالقديم لفتح النسخ القديمة')
      +field('احتفظ بكام نسخة مجدولة؟',inp('keep',sched.keep==null?30:sched.keep,'number','min="1" max="365" step="1"'),
        'الأقدم من كده بيتمسح من نفس مجلد النسخ المجدولة بس')
      +'</div>'
      +'<p class="muted">آخر نسخة مجدولة: <b>'
      +(st.lastScheduledBackupAt?fmtDate(String(st.lastScheduledBackupAt).slice(0,10))+' '+esc(String(st.lastScheduledBackupAt).slice(11,16)):'لسه ما اتعملتش')
      +'</b>'+(st.lastScheduledBackupAt
          ? (st.lastScheduledBackupEncrypted===true?' — مشفرة'
            :st.lastScheduledBackupEncrypted===false?' — غير مشفرة'
            :' — حالة تشفيرها مش مسجلة (نسخة قديمة)'):'')
      +(st.lastScheduledBackupPath?'<br>مكانها: <b>'+esc(st.lastScheduledBackupPath)+'</b>':'')+'</p>'
      +(st.lastScheduledBackupError?'<div class="alert red">'+icon('alert')+'<span>'+esc(st.lastScheduledBackupError)+'</span></div>':'')
      +'<div class="actions">'
      +'<button class="btn white" type="button" data-act="choose-backup-folder">اختيار مجلد / فلاشة…</button>'
      +'<button class="btn" type="submit">'+icon('check')+' حفظ الجدولة</button>'
      +'<button class="btn blue" type="button" data-act="run-scheduled-backup">اعمل نسخة مجدولة دلوقتي</button>'
      +'</div></form>';
  }
  if(isAdmin()){
    h+='<div class="card"><h2>بيانات تجريبية</h2>'
      +'<p class="muted">عايز تجرّب البرنامج الأول؟ نزّل بيانات تجريبية وشوف الشاشات شغالة إزاي.</p>'
      +'<div class="actions"><button class="btn amber" data-act="seed-demo">تنزيل بيانات تجريبية</button></div></div>'
      +'<div class="card" style="border:2px solid #ffc9c9"><h2 style="color:var(--red-dark)">مسح كل البيانات</h2>'
      +'<p class="muted">ده هيمسح كل المشاريع والفلوس والجهات والمستخدمين الإضافيين نهائيًا ومفيش رجوع. للمدير الرئيسي بس ولازم باسورد المسح المنفصل.</p>'
      +'<form id="wipe-form"><div class="form-grid">'
      +field('باسورد المسح',inp('wipePassword','','password','autocomplete="off" placeholder="باسورد المسح مش باسورد الفتح"'))
      +'</div><div class="actions"><button class="btn red" type="submit">مسح كل البيانات نهائيًا</button></div></form></div>';
  }
  return h;
};
AFTER.settings=function(){
  refreshNetworkStatus({panel:true});
  const userForm=$('#user-form');
  if(userForm){
    const syncPermRow=box=>{
      const row=box.closest('tr'); if(!row) return;
      const stopped=row.querySelector('input[name^="stopped_"]');
      const ops=Array.from(row.querySelectorAll('input[name^="perm_"]'));
      if(box===stopped&&stopped.checked) ops.forEach(x=>{ x.checked=false; });
      else if(box!==stopped&&box.checked&&stopped) stopped.checked=false;
      else if(box!==stopped&&stopped&&!ops.some(x=>x.checked)) stopped.checked=true;
    };
    $$('input[type="checkbox"]',userForm).forEach(box=>
      box.addEventListener('change',()=>syncPermRow(box)));
    userForm.addEventListener('submit',async e=>{
      e.preventDefault();
      const fd=new FormData(userForm);
      const permissions={};
      ((typeof L().PERMISSION_SECTIONS!=='undefined')?L().PERMISSION_SECTIONS:[])
        .forEach(sec=>{
          permissions[sec.id]=fd.get('stopped_'+sec.id) ? false : {
            view:!!fd.get('perm_'+sec.id+'_view'),
            create:!!fd.get('perm_'+sec.id+'_create'),
            edit:!!fd.get('perm_'+sec.id+'_edit'),
            delete:!!fd.get('perm_'+sec.id+'_delete'),
            export:!!fd.get('perm_'+sec.id+'_export'),
            import:!!fd.get('perm_'+sec.id+'_import'),
            print:!!fd.get('perm_'+sec.id+'_print'),
            approve:!!fd.get('perm_'+sec.id+'_approve')
          };
        });
      const item={id:fd.get('id')||uid('user'),
        name:(fd.get('name')||'').toString().trim(),
        username:(fd.get('username')||'').toString().trim(),
        active:fd.get('active')==='1',permissions:permissions};
      const r=await save('saveUser',
        {item:item,password:(fd.get('password')||'').toString()},
        'اتحفظ المستخدم وصلاحياته ✓');
      if(r){ editingUserId=null; render(); }
    });
  }
  const settingsForm=$('#settings-form');
  if(settingsForm) settingsForm.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(e.target);
    const newSettings={
      companyName:fd.get('companyName').toString().trim(),
      actorName:fd.get('actorName')==null?settings().actorName:(fd.get('actorName')||'').toString().trim(),
      taxRates:{ vat:num(fd.get('vat')), schedule:num(fd.get('schedule')),
                 withholding:num(fd.get('withholding')) },
      idleLockMinutes:num(fd.get('idleLockMinutes')),
      deliveryAlertDays:num(fd.get('deliveryAlertDays')) };
    if(await save('saveSettings',{settings:newSettings},'اتحفظت الإعدادات ✓')) render();
  });
  const passwordsForm=$('#passwords-form');
  if(passwordsForm) passwordsForm.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(e.target);
    const newOpen=(fd.get('newOpen')||'').toString();
    const newWipe=(fd.get('newWipe')||'').toString();
    if(!newOpen&&!newWipe) return fieldError(e.target,'[name="newOpen"]',
      'حقل «باسورد فتح جديد» فاضي — اكتب باسورد جديد الأول أو املأ باسورد المسح');
    if(newOpen&&newOpen.length<6) return fieldError(e.target,'[name="newOpen"]',
      'حقل «باسورد فتح جديد» لازم 6 حروف أو أرقام على الأقل');
    if(newWipe&&newWipe.length<6) return fieldError(e.target,'[name="newWipe"]',
      'حقل «باسورد مسح جديد» لازم 6 حروف أو أرقام على الأقل');
    const currentWipe=(fd.get('currentWipe')||'').toString();
    if(newWipe&&settings().hasWipePassword&&!currentWipe)
      return fieldError(e.target,'[name="currentWipe"]',
        'حقل «باسورد المسح الحالي» مطلوب عشان تغيّر باسورد المسح');
    if(newOpen&&newWipe&&newOpen===newWipe)
      return fieldError(e.target,'[name="newWipe"]',
        'حقل «باسورد مسح جديد» لازم يكون مختلف عن باسورد الفتح');
    let r;
    if(!settings().hasOpenPassword&&!settings().hasWipePassword){
      if(!newOpen) return fieldError(e.target,'[name="newOpen"]',
        'حقل «باسورد فتح جديد» مطلوب — عيّن الباسوردين مع بعض أول مرة');
      if(!newWipe) return fieldError(e.target,'[name="newWipe"]',
        'حقل «باسورد مسح جديد» مطلوب — عيّن الباسوردين مع بعض أول مرة');
      r=await save('setupPasswords',{openPassword:newOpen,wipePassword:newWipe},'اتعيّنت الباسوردات ✓');
    }else{
      r=await save('changePasswords',{
        currentOpen:(fd.get('currentOpen')||'').toString(),
        currentWipe:currentWipe||null,
        newOpen:newOpen||null, newWipe:newWipe||null },'اتغيّرت الباسوردات ✓');
    }
    if(r) render();
  });
  const schedForm=$('#backup-schedule-form');
  if(schedForm) schedForm.addEventListener('submit',async e=>{
    e.preventDefault();
    const fd=new FormData(schedForm);
    const folder=(fd.get('folder')||'').toString().trim();
    const mode=fd.get('mode');
    const shared=/^(\\\\|\/\/)|shared|network|onedrive|google drive|dropbox|مجلد مشترك|شبكة/i.test(folder);
    if(mode!=='off'&&shared&&fd.get('encrypt')==='0'){
      const ok=await confirmBox('مجلد مشترك ونسخة غير مشفرة',
        '<div class="confirm-sentence">المجلد ده شكله مشترك / شبكة / سحابة، والنسخ المجدولة <b>غير مشفرة</b>.<br>'
        +'أي حد له وصول للمجلد ممكن يقرأ بيانات الشركة. الأأمن مجلد خاص أو نسخة مشفرة يدويًا.<br>تكمل بالجدولة هنا؟</div>',
        'أيوه، احفظ الجدولة هنا','amber');
      if(!ok) return fieldError(schedForm,'[name="folder"]',
        'حقل «مجلد النسخ» شكله مشترك — اختار مجلد خاص أو فلاشة عندك');
    }
    const newSettings={backupSchedule:{
      mode:mode,folder:folder,keep:num(fd.get('keep'))||30,encrypt:fd.get('encrypt')!=='0'}};
    if(await save('saveSettings',{settings:newSettings},'اتحفظت جدولة النسخ ✓')) render();
  });
  const imp=$('#import-file');
  if(imp) imp.addEventListener('change',()=>{
    const file=imp.files&&imp.files[0]; if(!file) return;
    if(file.size>100*1024*1024){ imp.value=''; return toast('الملف أكبر من الحد المسموح (100 ميجابايت)','error'); }
    const reader=new FileReader();
    reader.onload=async ()=>{
      const text=String(reader.result);
      let password='';
      let parsed=null;
      try{ parsed=JSON.parse(text); }catch(e){}
      if(parsed&&parsed.encrypted===true){
        password=await promptBox('نسخة مشفرة','اكتب باسورد النسخة المشفرة',
          'الباسورد اللي عملت بيه النسخة','password');
        if(!password){ imp.value=''; return; }
      }
      const ok=await confirmBox('استرجاع نسخة احتياطية',
        '<div class="confirm-sentence">البيانات اللي في النسخة هتحل محل بياناتك الحالية كلها (بما فيها المرفقات وسجل التدقيق وإقفال الفترة).<br>هيتاخد نسخة أمان من بياناتك الحالية قبل الاسترجاع. متأكد؟</div>',
        'أيوه، استرجع','amber');
      if(!ok){ imp.value=''; return; }
      const r=await save('importBackup',{json:text,password:password},
        'اترجعت النسخة الاحتياطية ✓');
      if(r){ navStack=[]; replaceView('home',{}); }
    };
    reader.readAsText(file);
  });
  const wipeForm=$('#wipe-form');
  if(wipeForm) wipeForm.addEventListener('submit',async e=>{
    e.preventDefault();
    const pw=new FormData(e.target).get('wipePassword').toString();
    if(!pw) return fieldError(e.target,'[name="wipePassword"]',
      'حقل «باسورد المسح» مطلوب — اكتبه الأول');
    const ok=await confirmBox('⚠️ مسح كل البيانات',
      '<div class="confirm-sentence">كل المشاريع والفلوس والجهات والمستخلصات هتتمسح نهائيًا ومفيش أي رجوع.<br>متأكد تمامًا؟</div>',
      'أيوه، امسح كل حاجة','red');
    if(!ok) return;
    const r=await apiCall('wipeAll',{wipePassword:pw});
    if(r&&r.ok===false) return toast(r.error||'باسورد المسح غلط','error');
    toast('اتمسحت كل البيانات','success');
    loggedIn=false; navStack=[]; VD=null;
    try{ localStorage.removeItem('binaa_setup_skipped'); }catch(err){}
    boot();
  });
};

/* ---------- أحداث عامة (تفويض) ---------- */
const EDIT_SOURCES={
  project:()=>projects(), party:()=>parties(), account:()=>accounts(),
  billing:()=>billings(), check:()=>checks(), advance:()=>advances(),
  labor:()=>laborRows(), guarantee:()=>guarantees(), recurring:()=>recurring(),
  boq:()=>boqItems(), changeOrder:()=>changeOrders(), opening:()=>openingEntries(),
  manual:()=>manualEntries(),
  material:()=>materials()
};
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-act]');
  if(!el) return;
  const act=el.getAttribute('data-act');

  if(act==='nav'){
    const mr=$('#modal-root'); if(mr) mr.innerHTML='';
    const params={};
    if(el.getAttribute('data-kind')) params.kind=el.getAttribute('data-kind');
    if(el.getAttribute('data-id')) params.id=el.getAttribute('data-id');
    if(el.getAttribute('data-tab')) params.tab=el.getAttribute('data-tab');
    if(el.getAttribute('data-party')) params.party=el.getAttribute('data-party');
    if(el.getAttribute('data-project')) params.project=el.getAttribute('data-project');
    if(el.getAttribute('data-pr')) params.prId=el.getAttribute('data-pr');
    if(el.getAttribute('data-order')) params.orderId=el.getAttribute('data-order');
    const target=el.getAttribute('data-view');
    if(target==='voucher'){ VD=null; params.fresh=true; }
    if(el.getAttribute('data-unclassified')) params.unclassified=true;
    if(el.getAttribute('data-fparty')) params.fParty=el.getAttribute('data-fparty');
    if(el.getAttribute('data-fproject')) params.fProject=el.getAttribute('data-fproject');
    editItem={};
    if(target==='home'){ navStack=[]; replaceView('home',{}); }
    else go(target,params);
  }
  else if(act==='back'){ editItem={}; goBack(); }
  else if(act==='lock'){ lockApp(); }
  else if(act==='zoom-in'){ stepUiZoom(1); }
  else if(act==='zoom-out'){ stepUiZoom(-1); }
  else if(act==='zoom-reset'){ setUiZoom(100); }
  else if(act==='zoom-set'){ setUiZoom(num(el.getAttribute('data-zoom'))); }
  else if(act==='tab'){ view.params.tab=el.getAttribute('data-tab'); render(); }
  else if(act==='party-tab'){ editItem={}; view.params={kind:el.getAttribute('data-kind')}; render(); }
  else if(act==='billing-tab'){ view.params.filter=el.getAttribute('data-filter'); render(); }
  else if(act==='check-tab'){ view.params.filter=el.getAttribute('data-filter'); render(); }
  else if(act==='contact'){ showContact(); }
  else if(act==='toggle-lang'){
    setUiPreference('uiLang',uiLang()==='en'?'ar':'en');
  }
  else if(act==='lang-set'){
    setUiPreference('uiLang',el.getAttribute('data-lang')==='en'?'en':'ar',
      el.getAttribute('data-lang')==='en'?'Language changed to English ✓':'اتغيرت اللغة للعربية ✓');
  }
  else if(act==='font-set'){
    setUiPreference('uiFont',el.getAttribute('data-font'),'اتغير خط الواجهة ✓');
  }
  else if(act==='nav-more'){ MORE_NAV_OPEN=!MORE_NAV_OPEN; render(); }
  else if(act==='ui-mode-set'){
    MORE_NAV_OPEN=false;
    const mode=el.getAttribute('data-mode')==='full'?'full':'simple';
    if(await saveUiModeNoticeSeen({uiMode:mode})){
      render();
      toast(mode==='full'?'اتفعّل الوضع الكامل ✓':'اتفعّل الوضع المبسط ✓','success');
    }else toast('ما اتحفظش الاختيار','error');
  }
  else if(act==='ui-mode-notice-dismiss'){
    if(await saveUiModeNoticeSeen()) render();
  }
  else if(act==='ui-mode-notice-full'){
    MORE_NAV_OPEN=false;
    if(await saveUiModeNoticeSeen({uiMode:'full'})){
      render(); toast('اتفعّل الوضع الكامل ✓','success');
    }else toast('ما اتحفظش الاختيار','error');
  }
  else if(act==='ui-mode-notice-settings'){
    await saveUiModeNoticeSeen();
    editItem={}; go('settings',{});
  }
  else if(act==='network-ui-toggle'){
    const enabled=el.getAttribute('data-enabled')==='1';
    if(await setUiPreference('networkUiEnabled',enabled,
      enabled?'ظهرت إعدادات الشبكة والمزامنة ✓':'اتخفت الشبكة والمزامنة — البيانات والاقتران زي ما هما ✓')
      &&enabled) refreshNetworkStatus({panel:true});
  }
  else if(act==='user-new'){ editingUserId='new'; render(); }
  else if(act==='user-edit'){ editingUserId=el.getAttribute('data-id'); render(); }
  else if(act==='user-cancel'){ editingUserId=null; render(); }
  else if(act==='user-delete'){
    const user=(settings().users||[]).find(u=>u.id===el.getAttribute('data-id'));
    const ok=await confirmBox('حذف مستخدم',
      '<div class="confirm-sentence">هيتم حذف حساب <b>'+esc(user?user.name:'المستخدم')
      +'</b> وصلاحياته، ومش هيقدر يدخل البرنامج بعد كده. بيانات الشغل نفسها مش هتتمسح.</div>',
      'أيوه، احذف المستخدم','red');
    if(ok&&await save('deleteUser',{id:el.getAttribute('data-id')},'اتحذف المستخدم ✓')){
      editingUserId=null; render();
    }
  }
  else if(act==='perm-preset'){
    const form=$('#user-form'); if(!form) return;
    const preset=el.getAttribute('data-preset');
    $$('input[name^="perm_"]',form).forEach(box=>{
      const op=box.name.split('_').pop();
      box.checked=preset==='view'?['view','export','print'].includes(op)
        :(preset==='work'?['view','create','edit','export','import','print'].includes(op):false);
    });
    $$('input[name^="stopped_"]',form).forEach(box=>{
      box.checked=preset==='stop';
    });
  }
  else if(act==='page'){
    const key=el.getAttribute('data-page-key');
    const allowed=['vouchersPage','movementsPage','journalPage','ledgerPage',
      'stmtPage','stPage','auditPage'];
    if(allowed.includes(key)){
      view.params[key]=Math.max(1,Math.round(num(el.getAttribute('data-page')))||1);
      render();
    }
  }
  else if(act==='print'){ await printCurrentView(); }
  else if(act==='csv'){
    statementCSV(el.getAttribute('data-type'),el.getAttribute('data-id'),el.getAttribute('data-title'));
  }
  else if(act==='export-dataset'){
    await exportOneDataset(exportDatasetById(el.getAttribute('data-id')),
      el.getAttribute('data-format'));
  }
  else if(act==='export-all'){
    await exportAllData(el.getAttribute('data-format'));
  }
  else if(act==='import-parties'||act==='import-generic'){
    openImportParties(el.getAttribute('data-kind'));
  }
  else if(act==='import-template'){
    downloadImportTemplate(el.getAttribute('data-kind'),el.getAttribute('data-format'));
  }
  else if(act==='statement-export'){
    const ds=statementExportDataset(el.getAttribute('data-type'),
      el.getAttribute('data-id'),el.getAttribute('data-title'));
    ds.section=el.getAttribute('data-type')==='project'?'projects':
      partyKindSection((partyById(el.getAttribute('data-id'))||{}).kind||'client');
    if(el.getAttribute('data-format')==='pdf'){
      if(!can(ds.section,'export'))
        return toast('صلاحيتك لا تسمح بتصدير الكشف ده — اطلب من المدير يفعّل «تصدير» لك','error');
      await printCurrentStatementPdf(el.getAttribute('data-title'));
      await auditExport(ds.title,ds.section,'pdf',Math.max(0,datasetRows(ds).length-1));
    }else await exportOneDataset(ds,el.getAttribute('data-format'));
  }
  else if(act==='account-export'){
    const acc=accountById(el.getAttribute('data-id'));
    if(acc) await exportOneDataset(accountExportDataset(acc),el.getAttribute('data-format'));
  }
  else if(act==='account-period-preset'){
    view.params.stPreset=el.getAttribute('data-preset'); view.params.stPage=1;
    if(view.params.stPreset!=='custom'){ delete view.params.stFrom; delete view.params.stTo; }
    render();
  }
  else if(act==='account-period-apply'){
    const fromEl=$('#account-st-from'), toEl=$('#account-st-to');
    const from=fromEl?fromEl.value:'', to=toEl?toEl.value:'';
    if(from&&to&&from>to){ fieldError(document,'#account-st-to','حقل «إلى تاريخ» قبل تاريخ البداية — بدّلهم أو صححهم'); return; }
    view.params.stPreset='custom'; view.params.stFrom=from; view.params.stTo=to; view.params.stPage=1;
    render();
  }
  else if(act==='statement-filter-clear'){
    view.params.stmtProject=''; view.params.stmtParty=''; view.params.stmtPage=1; render();
  }
  else if(act==='account-period-clear'){
    view.params.stProject=''; view.params.stParty=''; view.params.stKind=''; view.params.stPage=1;
    render();
  }
  else if(act==='account-period-csv'){
    const acc=accountById(el.getAttribute('data-id'));
    if(acc) accountStatementCSV(acc,view.params);
  }
  else if(act==='edit'){
    const what=el.getAttribute('data-what'), id=el.getAttribute('data-id');
    const src=(EDIT_SOURCES[what]||(()=>[]))().find(x=>x.id===id);
    if(src){ editItem={}; editItem[what]=JSON.parse(JSON.stringify(src));
      CO_DRAFT=null; SUB_LINES=null; OPEN_LINES=null; MAN_LINES=null; render();
      const form=$$('form').find(fm=>{
        const hid=fm.querySelector('input[name="id"]');
        return hid&&String(hid.value)===String(id);
      });
      if(form){ try{form.scrollIntoView({behavior:'smooth',block:'start'});}catch(e){}
        const first=form.querySelector('input:not([type="hidden"]):not([readonly]),select,textarea');
        if(first) setTimeout(()=>{try{first.focus({preventScroll:true});}catch(e){}},80);
      }else window.scrollTo(0,0); }
  }
  else if(act==='scroll-list-form'){ focusFormById(el.getAttribute('data-form-id')); }
  else if(act==='toggle-list-form'){
    const key=el.getAttribute('data-key');
    if(LIST_FORM_OPEN.has(key)) LIST_FORM_OPEN.delete(key);
    else LIST_FORM_OPEN.add(key);
    render();
    if(LIST_FORM_OPEN.has(key)) focusFormById(el.getAttribute('data-form-id'));
  }
  else if(act==='cancel-edit'){ editItem={}; LIST_FORM_OPEN.clear(); render(); }
  else if(act==='toggle-archived'){
    view.params.showArchived=!view.params.showArchived; render();
  }
  else if(act==='archive-item'||act==='restore-item'||act==='delete-item'){
    const table=el.getAttribute('data-table'), id=el.getAttribute('data-id');
    const src={parties:parties(),projects:projects(),billings:billings(),materials:materials()}[table]||[];
    const item=src.find(x=>x.id===id);
    const name=item?(item.name||item.number||'السجل ده'):'السجل ده';
    if(act==='restore-item'){
      if(await save('archiveItem',{table:table,id:id,archived:false},'رجع من الأرشيف ✓')) render();
    }else if(act==='archive-item'){
      let warnHtml='';
      if(table==='parties'&&item){ const bal=partyBalance(id);
        if(Math.abs(bal)>0.005) warnHtml='<br>خلي بالك: رصيده الحالي <b>'+money(Math.abs(bal))+'</b> '
          +(bal>0?'ليك عنده':'عليك له')+' — هيفضل يتحسب في إجمالياتك حتى وهو مؤرشف.'; }
      if(table==='billings'&&item){ const rem=billingRemaining(item);
        if(rem>0.005) warnHtml='<br>خلي بالك: لسه عليه متبقي <b>'+money(rem)+'</b> — هيتخفى من المتأخرات والتنبيهات.'; }
      const ok=await confirmBox('أرشفة',
        '<div class="confirm-sentence">هتأرشف <b>'+esc(name)+'</b>؟<br>'
        +'هيتخفى من الشاشات والقوائم المنسدلة، بس بياناته وحركاته محفوظة زي ما هي، '
        +'وتقدر ترجّعه أي وقت من «إظهار المؤرشف».'+warnHtml+'</div>',
        'أيوه، أرشفه','amber');
      if(ok&&await save('archiveItem',{table:table,id:id,archived:true},'اتأرشف ✓')) render();
    }else{
      const ok=await confirmBox('حذف نهائي',
        '<div class="confirm-sentence">هتحذف <b>'+esc(name)+'</b> نهائيًا ومفيش رجوع؟<br>'
        +'الحذف ده متاح بس عشان مفيش أي حركات مرتبطة بيه.</div>',
        'أيوه، احذفه نهائيًا','red');
      if(ok&&await save('deleteItem',{table:table,id:id},'اتحذف نهائيًا')){ editItem={}; render(); }
    }
  }
  else if(act==='stock-kind'){ view.params.moveKind=el.getAttribute('data-kind'); render(); }
  else if(act==='pr-add-line'){ syncPrLines();
    PR_LINES.push({materialId:'',description:'',unit:'عدد',qty:''}); render(); }
  else if(act==='pr-del-line'){ syncPrLines();
    PR_LINES.splice(num(el.getAttribute('data-row')),1);
    if(!PR_LINES.length) PR_LINES.push({materialId:'',description:'',unit:'عدد',qty:''});
    render(); }
  else if(act==='pr-status'){
    const st=el.getAttribute('data-status');
    if(await save('purchaseRequestStatus',{id:el.getAttribute('data-id'),status:st},
      st==='approved'?'اتعتمد طلب الشراء ✓ — اطلب عروض أسعار':'اترفض طلب الشراء')) render();
  }
  else if(act==='quote-select'){
    if(await save('selectQuotation',{id:el.getAttribute('data-id')},
      'اتعتمد العرض ✓ — اعمل أمر التوريد منه')) render();
  }
  else if(act==='po-cancel'){
    const ok=await confirmBox('إلغاء أمر توريد',
      '<div class="confirm-sentence">هتلغي أمر التوريد ده؟ ما استلمش منه حاجة لسه.</div>',
      'أيوه، الغيه','red');
    if(ok&&await save('cancelPurchaseOrder',{id:el.getAttribute('data-id')},'اتلغى أمر التوريد')) render();
  }
  else if(act==='clear-worker-filter'){ view.params.fProject=''; render(); }
  else if(act==='clear-labor-filter'){ view.params.fProject=''; view.params.fWorker=''; render(); }
  else if(act==='clear-scope'){
    view.params.fProject=''; view.params.fParty=''; view.params.vouchersPage=1; view.params.movementsPage=1; render();
  }
  else if(act==='toggle-all-parties'){
    syncVoucherDraft();
    const i=num(el.getAttribute('data-row'));
    if(VD&&VD.allocations[i]){
      VD.allocations[i].showAllParties=!VD.allocations[i].showAllParties;
      render();
    }
  }
  else if(act==='toggle-all-projects'){
    syncVoucherDraft();
    const i=num(el.getAttribute('data-row'));
    if(VD&&VD.allocations[i]){
      VD.allocations[i].showAllProjects=!VD.allocations[i].showAllProjects;
      render();
    }
  }
  else if(act==='delete-boq'){
    const item=boqItems().find(x=>x.id===el.getAttribute('data-id'));
    const ok=await confirmBox('حذف بند مقايسة',
      '<div class="confirm-sentence">هتحذف بند <b>'+esc(item?item.description:'')+'</b> من المقايسة؟<br>'
      +'إجمالي المقايسة وقيمة المشروع هيقلّوا بقيمة البند.</div>','أيوه، احذفه','red');
    if(ok&&await save('deleteBoqItem',{id:el.getAttribute('data-id')},'اتحذف البند')){ editItem={}; render(); }
  }
  else if(act==='delete-co'){
    const item=changeOrders().find(x=>x.id===el.getAttribute('data-id'));
    const ok=await confirmBox('حذف أمر تغيير',
      '<div class="confirm-sentence">هتحذف <b>'+esc(item?item.number||'أمر التغيير':'')+'</b>؟</div>','أيوه، احذفه','red');
    if(ok&&await save('deleteChangeOrder',{id:el.getAttribute('data-id')},'اتحذف أمر التغيير')){ editItem={}; CO_DRAFT=null; render(); }
  }
  else if(act==='co-add-line'){ syncCoDraft();
    CO_DRAFT.lines.push({boqItemId:'',description:'',unit:'م3',deltaQty:'',unitPrice:''}); render(); }
  else if(act==='co-del-line'){ syncCoDraft();
    CO_DRAFT.lines.splice(num(el.getAttribute('data-row')),1);
    if(!CO_DRAFT.lines.length) CO_DRAFT.lines.push({boqItemId:'',description:'',unit:'م3',deltaQty:'',unitPrice:''});
    render(); }
  else if(act==='sub-add-line'){ syncSubLines();
    SUB_LINES.push({description:'',unit:'م3',currentQty:'',unitPrice:''});
    editItem={billing:captureBillingDraft()}; render(); }
  else if(act==='sub-del-line'){ syncSubLines();
    SUB_LINES.splice(num(el.getAttribute('data-row')),1);
    if(!SUB_LINES.length) SUB_LINES.push({description:'',unit:'م3',currentQty:'',unitPrice:''});
    editItem={billing:captureBillingDraft()}; render(); }
  else if(act==='billing-detail'){ showBillingDetail(el.getAttribute('data-id')); }
  else if(act==='billing-approval'){
    const next=el.getAttribute('data-status');
    const labels={draft:'مسودة',review:'مراجعة',manager_approved:'اعتماد مدير'};
    if(await save('billingApprovalStatus',
        {id:el.getAttribute('data-id'),status:next},
        'بقت مرحلة الاعتماد: '+labels[next]+' ✓ — الصرف والأرقام زي ما هي'))
      render();
  }
  else if(act==='edit-budget'){
    const item=budgets().find(x=>x.id===el.getAttribute('data-id'));
    if(item){ editItem={budget:Object.assign({},item)}; render();
      const bf=$('#budget-form'); if(bf) bf.scrollIntoView({behavior:'smooth',block:'center'}); }
  }
  else if(act==='cancel-edit-budget'){ editItem={}; render(); }
  else if(act==='delete-budget'){
    const item=budgets().find(x=>x.id===el.getAttribute('data-id'));
    const ok=await confirmBox('حذف بند خطة',
      '<div class="confirm-sentence">هتحذف بند <b>'+esc(item?item.category:'')+'</b> ('
      +money(item?item.planned:0)+') من خطة المشروع؟<br>إجمالي الخطة والربح المتوقع هيتحدثوا على طول.</div>',
      'أيوه، احذفه','red');
    if(ok&&await save('deleteBudget',{id:el.getAttribute('data-id')},'اتحذف بند الخطة')){ editItem={}; render(); }
  }
  else if(act==='edit-project'){ await showEditProjectModal(el.getAttribute('data-id')); }
  else if(act==='open-attachment'){
    const r=await apiCall('openAttachment',{id:el.getAttribute('data-id')});
    if(!r||r.ok===false) return toast((r&&r.error)||'مش قادر أفتح المرفق','error');
    try{
      const bin=atob(r.dataBase64);
      const bytes=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
      const url=URL.createObjectURL(new Blob([bytes],{type:r.mime}));
      if(String(r.mime).indexOf('image/')===0){
        await modal('<h2>'+esc(r.name)+'</h2>'
          +'<img src="'+esc(url)+'" alt="'+esc(r.name)+'" style="max-width:100%;border-radius:12px">'
          +'<div class="actions" style="margin-top:18px">'
          +'<a class="btn blue" href="'+esc(url)+'" download="'+esc(r.name)+'">تنزيل نسخة</a>'
          +'<button class="btn gray" data-modal="cancel">قفل</button></div>');
      }else{
        window.open(url,'_blank');
      }
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){ toast('مش قادر أعرض المرفق','error'); }
  }
  else if(act==='delete-attachment'){
    const a=attachments().find(x=>x.id===el.getAttribute('data-id'));
    const ok=await confirmBox('حذف مرفق',
      '<div class="confirm-sentence">هتحذف مرفق <b>'+esc(a?a.name:'')+'</b> نهائيًا من الجهاز؟</div>',
      'أيوه، احذفه','red');
    if(!ok) return;
    if(await save('deleteAttachment',{id:el.getAttribute('data-id')},'اتحذف المرفق')){
      const mr=$('#modal-root');
      if(mr&&mr.innerHTML&&a){
        if(a.entityType==='billing') showBillingDetail(a.entityId);
        else if(a.entityType==='transaction') showMovement(a.entityId);
        else { mr.innerHTML=''; render(); }
      }else render();
    }
  }
  else if(act==='open-add-line'){ syncOpenLines();
    OPEN_LINES.lines.push({code:'1010',debit:'',credit:''}); render(); }
  else if(act==='open-del-line'){ syncOpenLines();
    OPEN_LINES.lines.splice(num(el.getAttribute('data-row')),1);
    if(OPEN_LINES.lines.length<2)
      OPEN_LINES.lines.push({code:'3010',debit:'',credit:''});
    render(); }
  else if(act==='delete-opening'){
    const ok=await confirmBox('حذف قيد افتتاحي',
      '<div class="confirm-sentence">هتحذف القيد الافتتاحي ده؟ أرصدته هتتشال من ميزان المراجعة وكشوف الحسابات المحاسبية.</div>',
      'أيوه، احذفه','red');
    if(ok&&await save('deleteOpeningEntry',{id:el.getAttribute('data-id')},
      'اتحذف القيد الافتتاحي')){ editItem={}; OPEN_LINES=null; render(); }
  }
  else if(act==='man-add-line'){ syncManLines();
    MAN_LINES.lines.push({code:'1010',debit:'',credit:''}); render(); }
  else if(act==='man-del-line'){ syncManLines();
    MAN_LINES.lines.splice(num(el.getAttribute('data-row')),1);
    if(MAN_LINES.lines.length<2)
      MAN_LINES.lines.push({code:'3010',debit:'',credit:''});
    render(); }
  else if(act==='delete-manual'){
    const ok=await confirmBox('حذف قيد يدوي',
      '<div class="confirm-sentence">هتحذف القيد اليدوي ده؟ أثره هيتشال من ميزان المراجعة وكشوف الحسابات وقائمة الدخل.</div>',
      'أيوه، احذفه','red');
    if(ok&&await save('deleteManualEntry',{id:el.getAttribute('data-id')},
      'اتحذف القيد اليدوي')){ editItem={}; MAN_LINES=null; render(); }
  }
  else if(act==='edit-chart'){
    const c=effectiveChartUi().find(x=>x.code===el.getAttribute('data-code'));
    if(c){ editItem={chartAccount:JSON.parse(JSON.stringify(c))}; render();
      const f=$('#chart-form'); if(f) f.scrollIntoView({behavior:'smooth',block:'center'}); }
  }
  else if(act==='delete-chart'){
    const code=el.getAttribute('data-code');
    const ok=await confirmBox('حذف حساب من الدليل',
      '<div class="confirm-sentence">هتحذف الحساب <b>'+esc(code)+'</b> من الدليل؟ لو مستخدم في قيود البرنامج هيرفض ويقولك عطّله بدل الحذف.</div>',
      'أيوه، احذفه','red');
    if(ok&&await save('deleteChartAccount',{code:code},'اتحذف الحساب من الدليل')){
      editItem={}; render(); }
  }
  else if(act==='chart-search-clear'){ view.params.chartQ=''; render(); }
  else if(act==='audit-clear'){ view.params.audit={}; view.params.auditPage=1; render(); }
  else if(act==='export-encrypted'){
    const pw=await promptBox('نسخة مشفرة بباسورد','اكتب باسورد النسخة المشفرة',
      '6 حروف أو أرقام على الأقل — احفظه في مكان آمن','password');
    if(!pw) return;
    const pw2=await promptBox('تأكيد الباسورد','اكتبه تاني للتأكيد','','password');
    if(pw!==pw2) return toast('الباسوردين مش زي بعض — ما اتعملتش نسخة','error');
    const r=await apiCall('exportEncryptedBackup',{password:pw});
    if(r&&r.ok===false) return toast(r.error||'مش قادر أعمل النسخة المشفرة','error');
    downloadFile('نسخة-احتياطية-مشفرة-بناء-'+todayISO()+'.json',
      typeof r.json==='string'?r.json:JSON.stringify(r.json,null,2),
      'application/json;charset=utf-8');
    toast('اتنزّلت النسخة المشفرة ✓ — احفظ باسوردها في مكان آمن','success');
    render();
  }
  else if(act==='backup-setup-open'){
    renderBackupSetup(true);
  }
  else if(act==='choose-backup-folder'){
    const r=await apiCall('chooseBackupFolder',{});
    if(r&&r.ok===false) return toast(r.error||'مش قادر أفتح اختيار المجلد','error');
    if(r&&r.folder){
      const input=$('#backup-schedule-form input[name="folder"]');
      if(input) input.value=r.folder;
      toast('اتختار المجلد — دوس «حفظ الجدولة» عشان يثبت','success');
    }
  }
  else if(act==='run-scheduled-backup'){
    const r=await apiCall('runScheduledBackup',{force:true});
    if(r&&r.ok===false) return toast(r.error||'ما قدرتش أعمل النسخة المجدولة','error');
    if(r&&r.deferred) return toast(r.warning||'النسخة المجدولة مؤجلة لحد دخول المدير بباسورد التشفير','error');
    toast(r&&r.backupPath?('اتعملت النسخة المجدولة: '+r.backupPath)
      :'اتعملت النسخة المجدولة ✓','success');
    render();
  }
  else if(act==='close-modal'){ const mr=$('#modal-root'); if(mr) mr.innerHTML=''; }
  else if(act==='post-check'){ await postCheckFlow(el.getAttribute('data-id')); }
  else if(act==='post-labor'){ await postLaborFlow(el.getAttribute('data-id')); }
  else if(act==='post-recurring'){ await postRecurringFlow(el.getAttribute('data-id')); }
  else if(act==='open-movement'){ await showMovement(el.getAttribute('data-id')); }
  else if(act==='edit-movement'){ editMovement(el.getAttribute('data-id')); }
  else if(act==='cancel-voucher-edit'){ VD=null; if(navStack.length) goBack(); else replaceView('vouchers',{}); }
  else if(act==='cancel-transfer-edit'){ TD=null; if(navStack.length) goBack(); else replaceView('home',{}); }
  else if(act==='movements-group'){ view.params.group=el.getAttribute('data-group'); view.params.movementsPage=1; render(); }
  else if(act==='movements-period'){
    const from=($('#movements-from')||{}).value||'', to=($('#movements-to')||{}).value||'';
    if(from&&to&&from>to){ fieldError(document,'#movements-to',
      'حقل «إلى تاريخ» قبل تاريخ البداية — بدّلهم أو صححهم'); return; }
    view.params.from=from; view.params.to=to; view.params.movementsPage=1; render();
  }
  else if(act==='movements-period-clear'){ view.params.from=''; view.params.to=''; view.params.movementsPage=1; render(); }
  else if(act==='movement-open'){ openMovementRecord(el.getAttribute('data-type'),el.getAttribute('data-id')); }
  else if(act==='movement-audit'){
    await showAuditTrail(el.getAttribute('data-type'),el.getAttribute('data-id'),
      el.getAttribute('data-label'));
  }
  else if(act==='print-voucher'){ await printFormalVoucher(el.getAttribute('data-id')); }
  else if(act==='movement-delete'){
    await deleteMovementRecord(el.getAttribute('data-type'),el.getAttribute('data-id'),
      el.getAttribute('data-label'),num(el.getAttribute('data-amount')));
  }
  else if(act==='vouchers-kind'){ view.params.kind=el.getAttribute('data-kind'); view.params.vouchersPage=1; render(); }
  else if(act==='vouchers-unclassified'){ view.params.unclassified=!view.params.unclassified; view.params.vouchersPage=1; render(); }
  else if(act==='cancel-tx'){
    const id=el.getAttribute('data-id');
    const t=allTxs().find(x=>x.id===id);
    const ok=await confirmBox('إلغاء عملية',
      '<div class="confirm-sentence">هتلغي عملية بمبلغ <b>'+money(t?txTotal(t):0)+'</b>'
      +(t?' بتاريخ '+fmtDate(t.date):'')+'<br>العملية هتفضل باينة في التقارير بس مش هتتحسب في الأرصدة.</div>',
      'أيوه، إلغي العملية','red');
    if(!ok) return;
    const reason=await promptBox('سبب الإلغاء','ليه بتلغي العملية دي؟ (اختياري)',
      'مثال: اتسجلت بالغلط / مبلغ غلط');
    if(await save('cancelVoucher',{id:id,reason:reason||''},'اتلغت العملية')) render();
  }
  /* أسطر السند الديناميكية */
  else if(act==='add-alloc'){ syncVoucherDraft();
    VD.allocations.push({partyId:'',projectId:'',category:VD.category,nature:allocationNatureUi(VD.kind,{category:VD.category}),amount:''}); render(); }
  else if(act==='del-alloc'){ syncVoucherDraft();
    VD.allocations.splice(num(el.getAttribute('data-row')),1);
    if(!VD.allocations.length) VD.allocations.push({partyId:'',projectId:'',category:VD.category,nature:allocationNatureUi(VD.kind,{category:VD.category}),amount:''});
    copyAllocTotalToFirstPayment();
    render(); }
  else if(act==='add-line'){ syncVoucherDraft();
    VD.paymentManual=true; VD.paymentSplit=true;
    const totals=voucherTotals();
    const firstAcc=accounts().find(a=>a.active!==false)||{};
    const firstPlace=placeOfAccount(firstAcc.id?firstAcc:null);
    VD.lines.push({place:firstPlace,accountId:firstAcc.id||'',
      method:methodsForPlaceUi(firstPlace)[0],
      amount:totals.diff>0.005?Number(totals.diff.toFixed(2)):'',ref:''});
    render();
    const newRow=$('[data-line-row="'+(VD.lines.length-1)+'"] [data-v="amount"]');
    if(newRow){ try{newRow.scrollIntoView({behavior:'smooth',block:'center'});}catch(e){}
      setTimeout(()=>{try{newRow.focus();newRow.select();}catch(e){}},80); } }
  else if(act==='del-line'){ syncVoucherDraft();
    VD.lines.splice(num(el.getAttribute('data-row')),1);
    if(!VD.lines.length){ const fa=accounts().find(a=>a.active!==false)||{};
      const fp=placeOfAccount(fa.id?fa:null);
      VD.lines.push({place:fp,accountId:fa.id||'',method:methodsForPlaceUi(fp)[0],amount:'',ref:''}); }
    if(VD.lines.length>1){ VD.paymentManual=true; VD.paymentSplit=true; }
    render(); }
  else if(act==='resume-voucher-sync'){
    syncVoucherDraft();
    if(VD.lines.length===1){ VD.paymentManual=false; VD.paymentSplit=false;
      copyAllocTotalToFirstPayment(); }
    render(); }
  else if(act==='balance-voucher'){
    syncVoucherDraft();
    const t=voucherTotals();
    if(t.alloc>0&&VD.lines.length===1){
      VD.paymentManual=false; VD.paymentSplit=false;
      copyAllocTotalToFirstPayment();
      if(Math.abs(voucherTotals().diff)>=0.005) VD.lines[0].amount=t.alloc;
    }
    else if(t.lines>0&&VD.allocations.length===1) VD.allocations[0].amount=t.lines;
    else if(VD.lines.length){
      const lastLine=VD.lines[VD.lines.length-1];
      lastLine.amount=Math.max(0,num(lastLine.amount)+t.diff);
    }
    render();
  }
  else if(act==='quick-party'){
    syncVoucherDraft();
    const isReceipt=VD.kind==='receipt';
    const item=await showPartyCodingModal(isReceipt?'client':'supplier');
    if(item){ VD.allocations[num(el.getAttribute('data-row'))].partyId=item.id; render(); }
  }
  else if(act==='quick-employee'){
    // إضافة موظف/مهندس من نفس شاشة السلفة، مع حفظ اللي اتكتب في النموذج
    const f=$('#advance-form');
    const draft={};
    if(f){ const fd=new FormData(f);
      draft.id=fd.get('id')||undefined; draft.partyId=fd.get('partyId');
      draft.projectId=fd.get('projectId')||null; draft.amount=fd.get('amount');
      draft.date=fd.get('date'); draft.dueDate=fd.get('dueDate');
      draft.purpose=fd.get('purpose');
      draft.accountId=fd.get('accountId')||undefined;
      draft.sourceAccountId=draft.accountId;
      draft.paymentMethod=fd.get('paymentMethod')||undefined;
      draft.method=draft.paymentMethod;
      const prevDraft=advances().find(x=>x.id===draft.id)||{};
      Object.assign(draft,{cashPosted:prevDraft.cashPosted,
        legacyAdvance:prevDraft.legacyAdvance,
        settlements:prevDraft.settlements,settled:advSettled(prevDraft),
        settledDate:prevDraft.settledDate}); }
    const name=await promptBox('موظف / مهندس جديد','الاسم','اكتب الاسم بالكامل');
    if(!name){ editItem={advance:draft}; render(); return; }
    const job=await promptBox('موظف / مهندس جديد','الوظيفة / المسمى','مثال: مهندس موقع — أو سيبها فاضية');
    const item={id:uid('pty'),name:name,kind:'employee',jobTitle:job||'',activity:job||'',
      phone:'',taxNo:'',openingBalance:0,creditDays:0,notes:''};
    if(await save('saveParty',{item:item},'اتضاف '+name)){
      draft.partyId=item.id; editItem={advance:draft}; render();
      const added=partyById(item.id);
      if(added&&partyCode(added)) toast('كوده '+partyCode(added),'success');
    }else{ editItem={advance:draft}; render(); }
  }
  else if(act==='quick-project'){
    syncVoucherDraft();
    const row=VD.allocations[num(el.getAttribute('data-row'))];
    const item=await showProjectCodingModal(row&&row.partyId?row.partyId:'');
    if(item){ row.projectId=item.id; render(); }
  }
  else if(act==='quick-account'){
    syncVoucherDraft();
    const ql=VD.lines[num(el.getAttribute('data-row'))];
    const item=await showAccountCodingModal(ql.place||'treasury',ql.method);
    if(item){
      ql.accountId=item.id;
      ql.place=placeOfAccount(accountById(item.id)||item);
      const ms=methodsForPlaceUi(ql.place);
      if(item.type==='wallet'&&ms.includes(item.bankName)) ql.method=item.bankName;
      else if(!ms.includes(ql.method)) ql.method=ms[0];
      render();
    }
  }
  else if(act==='quick-worker'){
    // إضافة موظف/مهندس من نفس شاشة السلفة، مع حفظ اللي اتكتب في النموذج
    const f=$('#advance-form');
    const draft={};
    if(f){ const fd=new FormData(f);
      draft.id=fd.get('id')||undefined; draft.partyId=fd.get('partyId');
      draft.projectId=fd.get('projectId')||null; draft.amount=fd.get('amount');
      draft.date=fd.get('date'); draft.dueDate=fd.get('dueDate');
      draft.purpose=fd.get('purpose');
      draft.accountId=fd.get('accountId')||undefined;
      draft.sourceAccountId=draft.accountId;
      draft.paymentMethod=fd.get('paymentMethod')||undefined;
      draft.method=draft.paymentMethod;
      const prevDraft=advances().find(x=>x.id===draft.id)||{};
      Object.assign(draft,{cashPosted:prevDraft.cashPosted,
        legacyAdvance:prevDraft.legacyAdvance,
        settlements:prevDraft.settlements,settled:advSettled(prevDraft),
        settledDate:prevDraft.settledDate}); }
    const name=await promptBox('عامل جديد','الاسم','اكتب الاسم بالكامل');
    if(!name){ editItem={advance:draft}; render(); return; }
    const job=await promptBox('عامل جديد','المهنة','مثال: حداد — أو سيبها فاضية');
    const item={id:uid('pty'),name:name,kind:'worker',jobTitle:job||'',activity:job||'',
      phone:'',taxNo:'',openingBalance:0,creditDays:0,notes:''};
    if(await save('saveParty',{item:item},'اتضاف '+name)){
      draft.partyId=item.id; editItem={advance:draft}; render();
      const added=partyById(item.id);
      if(added&&partyCode(added)) toast('كوده '+partyCode(added),'success');
    }else{ editItem={advance:draft}; render(); }
  }
  /* تقارير وشيتات */
  else if(act==='report-period'){
    const p=el.getAttribute('data-period');
    view.params={period:p,key:p==='day'?todayISO():p==='month'?thisMonth():thisYear()};
    render();
  }
  else if(act==='report-go'){
    const input=$('#report-key');
    if(input&&input.value){ view.params.key=input.value; render(); }
  }
  else if(act==='report-csv'){
    const period=el.getAttribute('data-period'), key=el.getAttribute('data-key');
    const rows=allTxs().filter(x=>String(x.date||'').startsWith(key));
    const lines=[['التاريخ','رقم الإذن','النوع','البيان','المسؤول','المبلغ','الحالة']];
    rows.forEach(x=>lines.push([x.date||'',x.voucherNo||'',
      {receipt:'قبض',payment:'صرف',transfer:'تحويل',owner_in:'صاحب الشركة حط',owner_out:'صاحب الشركة أخد'}[x.kind]||x.kind,
      (x.description||''),x.responsible||'',txTotal(x).toFixed(2),x.cancelled?'ملغية':'سارية']));
    downloadFile('تقرير-'+key+'.csv',
      lines.map(csvLine).join('\r\n'),
      'text/csv;charset=utf-8');
    toast('اتنزّل التقرير','success');
  }
  else if(act==='movement-mode'){
    const mode=el.getAttribute('data-mode');
    view.params.tab='movement'; view.params.mode=mode;
    view.params.key=mode==='day'?todayISO():thisMonth();
    render();
  }
  else if(act==='movement-go'){
    const input=$('#movement-key');
    if(input&&input.value){ view.params.key=input.value; render(); }
  }
  else if(act==='journal-go'){
    const accSel=$('#journal-account'), dateInput=$('#journal-date');
    if(accSel) view.params.accountId=accSel.value;
    if(dateInput&&dateInput.value) view.params.date=dateInput.value;
    render();
  }
  else if(act==='settle-advance'){
    const item=advances().find(x=>x.id===el.getAttribute('data-id'));
    if(item&&advOpen(item)>0.005){
      const settlement=await showAdvanceSettlementModal(item);
      if(!settlement) return;
      const settlements=(Array.isArray(item.settlements)
        ? JSON.parse(JSON.stringify(item.settlements)) : []);
      const settledBefore=advSettled(item);
      const settlementsSum=settlements.reduce((sum,st)=>sum+num(st.amount),0);
      if(settledBefore>settlementsSum+0.005){
        settlements.push({ id:item.id+':legacy-settlement', type:'deduction',
          settlementType:'deduction', kind:'deduction',
          amount:Number((settledBefore-settlementsSum).toFixed(2)),
          date:item.settledDate||item.date||todayISO(),
          category:'تسوية سابقة', notes:'', note:'',
          accountId:null,projectId:item.projectId||null,billingId:null,
          legacySettlement:true,legacy:true });
      }
      settlements.push(settlement);
      const settled=Math.min(num(item.amount),
        settlements.reduce((sum,st)=>sum+num(st.amount),0));
      const updated=Object.assign({},item,{ settlements:settlements,
        settled:settled, settledDate:settlement.date });
      if(await save('saveAdvance',{item:updated,settlement:settlement},
        'اتسجلت التسوية ✓')) render();
    }
  }
  else if(act==='pay-recurring'){
    await postRecurringFlow(el.getAttribute('data-id'));
  }
  /* إعدادات */
  else if(act==='integrity-check'){
    const result=await checkDataIntegrity(true,true);
    if(result&&result.detailsVisible){
      await modal('<h2>فحص سلامة البيانات</h2><p>'+esc(result.message)+'</p>'
        +(result.issues&&result.issues.length
          ? '<div class="table-wrap"><table><thead><tr><th>النوع</th><th>التفاصيل</th></tr></thead><tbody>'
            +result.issues.map(i=>'<tr><td>'+esc(i.type)+'</td><td>'+esc(i.message)+'</td></tr>').join('')
            +'</tbody></table></div>'
          : '<p class="muted">ميزان المراجعة متوازن، وكل سند له قيد متوازن، ومدفوع المستخلصات مطابق لمصادره.</p>')
        +'<div class="actions" style="margin-top:22px"><button class="btn gray" data-modal="cancel">قفل</button></div>');
    }
  }
  else if(act==='check-updates'){
    toast('بفحص آخر إصدار على GitHub…');
    const r=await apiCall('checkForUpdates',{});
    if(!r||r.ok===false) return toast((r&&r.error)||'ما قدرتش أفحص التحديث','error');
    if(r.updateAvailable){
      await modal('<h2>فيه إصدار جديد: '+esc(r.latestVersion)+'</h2>'
        +'<p>إصدارك الحالي '+esc(r.currentVersion)+'. نزّل Setup الجديد من صفحة الإصدار وسطّبه فوق القديم — بياناتك محفوظة. البرنامج مش هيحدّث نفسه لوحده.</p>'
        +'<div class="actions"><button class="btn" data-act="open-url" data-url="'+esc(r.downloadUrl||r.releaseUrl)+'">افتح صفحة التنزيل</button>'
        +'<button class="btn gray" data-modal="cancel">بعدين</button></div>');
    }else toast('إصدارك '+r.currentVersion+' هو الأحدث على GitHub ✓','success');
  }
  else if(act==='open-url'){
    const url=el.getAttribute('data-url');
    if(url&&/^https:\/\/github\.com\//i.test(url)){ const r=await apiCall('openExternal',{url:url}); if(r&&r.browserOpen&&/^https:\/\//i.test(r.browserOpen)) window.open(r.browserOpen,'_blank','noopener'); }
  }
  else if(act==='export-backup'){
    const ok=await confirmBox('نسخة غير مشفرة',
      '<div class="confirm-sentence">النسخة العادية <b>غير مشفرة</b> وأي حد يوصل للملف يقدر يقرأ بيانات الشركة.<br>'
      +'ما تحفظهاش في مجلد مشترك أو شبكة. الأأمن ترجع وتختار «نسخة مشفرة بباسورد».<br>تكمل بالعادية؟</div>',
      'أيوه، نزّل غير المشفرة','amber');
    if(!ok) return;
    const r=await apiCall('exportBackup',{});
    if(r&&r.ok===false) return toast(r.error||'مش قادر أعمل نسخة احتياطية','error');
    const json=typeof (r&&r.json)==='string'?r.json:JSON.stringify((r&&r.json)||S,null,2);
    downloadFile('نسخة-احتياطية-بناء-'+todayISO()+'.json',json,'application/json;charset=utf-8');
    toast('اتنزّلت النسخة العادية غير المشفرة ✓ — احفظها في مكان خاص','success');
  }
  else if(act==='persist-download'){
    const r=await apiCall('manualBackup',{});
    if(r&&r.ok===false) return toast(r.error||'ما قدرتش أنزّل النسخة الاحتياطية','error');
    toast('اتنزّلت نسخة احتياطية ✓ — احفظها برا المتصفح لحد ما الحفظ يرجع يشتغل','success');
    render();
  }
  else if(act==='persist-retry'){
    const r=await apiCall('retryPersist',{});
    if(r&&r.ok===false){ toast(r.error||'الحفظ لسه واقف','error'); render(); return; }
    toast('رجع الحفظ يشتغل ✓ — تقدر تكمل شغلك عادي','success');
    render();
  }
  else if(act==='manual-backup'){
    const r=await apiCall('manualBackup',{});
    if(r&&r.ok===false) return toast(r.error||'ما قدرتش أعمل نسخة الأمان','error');
    toast(r&&r.backupPath?('اتعملت نسخة الأمان: '+r.backupPath):'اتعملت نسخة الأمان ✓','success');
  }
  else if(act==='seed-demo'){
    const ok=await confirmBox('بيانات تجريبية',
      '<div class="confirm-sentence">هنزّل مشاريع وعملاء وحركات تجريبية عشان تجرّب البرنامج.</div>',
      'أيوه، نزّلها','amber');
    if(ok&&await save('seedDemo',{},'اتنزّلت البيانات التجريبية ✓')){
      navStack=[]; replaceView('home',{});
    }
  }
});

document.addEventListener('change',async e=>{
  const input=e.target&&e.target.closest?e.target.closest('[data-attach-input]'):null;
  if(!input) return;
  const file=input.files&&input.files[0];
  const entityType=input.getAttribute('data-entity-type');
  const entityId=input.getAttribute('data-entity-id');
  input.value='';
  if(!file) return;
  if(await uploadAttachmentFile(file,entityType,entityId)){
    const mr=$('#modal-root');
    if(mr&&mr.innerHTML){
      if(entityType==='billing') showBillingDetail(entityId);
      else if(entityType==='transaction') showMovement(entityId);
      else render();
    }else render();
  }
});

/* ---------- الإقلاع ---------- */
let integrityResult=null, integrityChecked=false, integrityRunning=false;
/* فحص حقيقي كل ساعة: force يتجاوز كاش الجلسة دائمًا، والمحدود
 * يستلم حالة عامة فقط من الخادم (بلا تفاصيل محاسبية). */
async function checkDataIntegrity(showToast,force){
  if(!loggedIn||integrityRunning) return integrityResult;
  if(integrityChecked&&!showToast&&!force) return integrityResult;
  integrityRunning=true;
  try{
    const r=await apiCall('runIntegrityCheck',{});
    if(r&&r.ok&&r.integrity){ integrityResult=r.integrity; integrityChecked=true;
      if(!integrityResult.ok)
        toast(integrityResult.detailsVisible?integrityResult.message
          :'فحص سلامة البيانات لقى ملحوظات — راجع المحاسب أو المدير','error');
      else if(showToast) toast('فحص سلامة البيانات: كله متوازن ✓','success');
      if(!hasUnsavedInputs()&&!($('#modal-root')&&$('#modal-root').innerHTML.trim()))
        render();
    }
  }finally{ integrityRunning=false; }
  return integrityResult;
}
let LAST_DEFERRED_BACKUP_TOAST_AT=0;
async function checkScheduledBackup(showToast){
  if(!loggedIn||!isAdmin()||CLOSE_PROMPT_OPEN||CLOSE_SAVE_ACTIVE) return;
  const r=await apiCall('runScheduledBackup',{});
  if(r&&r.deferred){
    if(showToast&&Date.now()-LAST_DEFERRED_BACKUP_TOAST_AT>6*60*60*1000){
      LAST_DEFERRED_BACKUP_TOAST_AT=Date.now();
      toast(r.warning||'النسخة المجدولة مستحقة ومؤجلة لحد دخول المدير بباسورد التشفير','error');
    }
    return;
  }
  if(r&&r.due){
    if(showToast!==false) toast('اتعملت النسخة الاحتياطية المجدولة ✓','success');
    if(!hasUnsavedInputs()&&!($('#modal-root')&&$('#modal-root').innerHTML.trim()))
      render();
  }else if(r&&r.ok===false&&showToast){
    toast(r.error||'النسخة المجدولة ما اتعملتش','error');
  }
}
setInterval(()=>{ checkScheduledBackup(true); checkDataIntegrity(false,true); },60*60*1000);
function bootError(msg){
  const app=$('#app'); if(!app) return;
  app.innerHTML='<div class="boot"><div class="boot-logo">'+icon('alert')+'</div>'
    +'<div class="boot-title">حصلت مشكلة في تشغيل البرنامج</div>'
    +'<div class="boot-sub">'+esc(msg||'مش قادر أوصل لبيانات البرنامج')+'</div>'
    +'<div class="boot-sub" style="font-size:14px;opacity:.85">اقفل البرنامج وافتحه تاني، ولو المشكلة فضلت موجودة ابعت صورة الشاشة دي لفريق الدعم أو لمسؤول صيانة البرنامج</div>'
    +'<button class="btn big-btn" id="boot-retry" style="margin-top:18px">حاول تاني</button></div>';
  const b=$('#boot-retry'); if(b) b.addEventListener('click',()=>location.reload());
}
window.addEventListener('error',e=>{
  const app=$('#app');
  if(app&&app.querySelector('.boot')) bootError('خطأ في الواجهة: '+String(e.message||'غير معروف'));
});
async function boot(){
  let r;
  try{
    r=await Promise.race([
      apiCall('getState',{}),
      new Promise(res=>setTimeout(()=>res({ok:false,error:'البرنامج أخد وقت طويل في التحميل'}),15000))
    ]);
  }catch(e){ bootError(String(e&&e.message||e)); return; }
  if(r&&r.ok===false&&!S){ bootError(r.error); return; }
  if(r&&!r.state&&r.settings){ S=r; noteStateUpdated(); } /* احتياط: لو getState رجّع الحالة مباشرة */
  if(!S) S={settings:{},accounts:[],parties:[],projects:[],transactions:[],checks:[],
    billings:[],budgets:[],advances:[],guarantees:[],recurring:[],labor:[],cashCounts:[],
    chartAccounts:[],manualEntries:[],
    boqItems:[],changeOrders:[],retentionReleases:[],journal:[],
    attachments:[],auditLog:[],openingEntries:[]};
  refreshNetworkStatus({poll:true});
  try{
    const st=settings();
    applyUiPrefs();
    applyUiZoom(st.uiZoom); /* حجم الشاشة المحفوظ في الإعدادات */
    if(st.hasOpenPassword||(st.users||[]).length){ loggedIn=false; renderLogin(); }
    else if(!st.hasWipePassword&&!localStorage.getItem('binaa_setup_skipped')){
      loggedIn=false; renderSetup();
    }else{
      /* النسخة المجدولة بعد دخول المدير وتوفر مفتاح التشفير،
       * لا قبل الدخول ولا غير مشفرة صامتًا. */
      enterAppAfterAuth();
    }
  }catch(e){ bootError('خطأ أثناء فتح الشاشة الأولى: '+String(e&&e.message||e)); }
}
document.addEventListener('DOMContentLoaded',boot);
