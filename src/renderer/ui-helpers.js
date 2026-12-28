/* ui-helpers.js — تقسيم app.js التدريجي (م8).
 * مساعدات واجهة نقية بلا حالة ولا اعتماد على app.js، تُحمَّل قبله
 * في index.html وتُعرَّف على window.ErpUi. app.js يأخذها من هنا
 * وله بديل احتياطي مطابق لو الملف ما اتحمّلش، فمفيش كسر مفاجئ.
 * الخطوة الأولى: PAGE_SIZE/safeCls/pagerHtml.
 * خطوة 26.1.1: esc/num/fmtCount/fmtPct/تواريخ اليوم/daysBetween
 * وsafeClassToken وrelativeTimeText (آخر ظهور) — كلها نقية.
 * خطوة 26.1.2: normAr (تطبيع بحث عربي) وcsvCell (خلية CSV آمنة
 * من الصيغ) وallocationNatureLabel وnetOutboxStatusText — نقية
 * برضه، بنفس نمط الاحتياطي المطابق في app.js.
 * خطوة 26.1.3: createDebouncedScheduler لبحث القيود/التدقيق —
 * مهلة 300ms وإلغاء السابق وتجاهل ردود أقدم برقم تسلسلي.
 * الخطوات الجاية المقترحة بنفس النمط: بناة الحقول (inp/sel/field)،
 * ثم شاشة شاشة — كل خطوة لوحدها باختبارها، من غير إعادة هيكلة شاملة. */
(function(){
  'use strict';
  /* تهريب أي نص جاي من بيانات/مستخدم قبل دخوله HTML أو attribute */
  function esc(v){
    return String(v==null?'':v)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function num(v){
    const n=parseFloat(v);
    return isNaN(n)?0:n;
  }
  /* العدّادات أعداد صحيحة دائمًا: 3 مش 3.00 */
  function fmtCount(v){
    const n=Math.round(num(v));
    return n.toLocaleString('en-US',{maximumFractionDigits:0});
  }
  /* النسب للعرض بس: رقم معقول بحد أقصى رقم عشري واحد، من غير .00 */
  function fmtPct(v){
    const n=num(v);
    if(!isFinite(n)) return '0';
    const rounded=Math.round(n*10)/10;
    return rounded.toLocaleString('en-US',
      {minimumFractionDigits:0,maximumFractionDigits:1});
  }
  function todayISO(now){
    const d=now instanceof Date?now:new Date();
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')
      +'-'+String(d.getDate()).padStart(2,'0');
  }
  function thisMonth(now){ return todayISO(now).slice(0,7); }
  function thisYear(now){ return todayISO(now).slice(0,4); }
  function daysBetween(a,b){
    return Math.round((new Date(b+'T00:00:00')
      -new Date(a+'T00:00:00'))/86400000);
  }
  const PAGE_SIZE=50;
  /* قائمة classes آمنة: أي قيمة جاية من بيانات ما تدخلش class خام */
  const safeCls=c=>['green','red','amber','blue','gray'].includes(c)?c:'gray';
  /* class token واحد من حروف صغيرة وأرقام وشرطة بس؛ غير كده فاضي.
   * للحالات اللي ألوانها بره safeCls (in/out/tr...) من غير ما قيمة
   * جاية من بيانات تكسر الـattribute أو تزود classes. */
  function safeClassToken(c){
    const s=String(c==null?'':c);
    return /^[a-z][a-z0-9-]*$/.test(s)?s:'';
  }
  /* «منذ كذا» لآخر ظهور جهاز: نص نقي، nowMs للحقن في الاختبار.
   * قيمة مش مفهومة ترجع '' فالمستدعي يعرض التاريخ نفسه. */
  function relativeTimeText(v,nowMs,lang){
    if(v==null||v==='') return '';
    const t=(typeof v==='number')?v:new Date(String(v)).getTime();
    if(!isFinite(t)) return '';
    const now=(typeof nowMs==='number'&&isFinite(nowMs))?nowMs:Date.now();
    const diffSec=Math.round((now-t)/1000);
    const en=lang==='en';
    if(diffSec<60) return en?'just now':'من لحظات';
    const mins=Math.round(diffSec/60);
    if(mins<60) return en?mins+' min ago':'من '+fmtCount(mins)+' دقيقة';
    const hours=Math.round(mins/60);
    if(hours<24) return en?hours+' h ago':'من '+fmtCount(hours)+' ساعة';
    const days=Math.round(hours/24);
    if(days<30) return en?days+' d ago':'من '+fmtCount(days)+' يوم';
    return '';
  }
  function pagerHtml(key,pg){
    if(!pg||pg.total<=pg.pageSize) return '';
    const btn=(page,label,disabled)=>'<button type="button" class="btn white small-btn" data-act="page" data-page-key="'+esc(key)
      +'" data-page="'+fmtCount(page)+'"'+(disabled?' disabled':'')+'>'+esc(label)+'</button>';
    return '<div class="filter-bar no-print pager" style="align-items:center">'
      +btn(1,'الأولى',!pg.hasPrev)+btn(pg.page-1,'السابق',!pg.hasPrev)
      +'<span class="muted">صفحة <b>'+fmtCount(pg.page)+'</b> من <b>'+fmtCount(pg.pages)
      +'</b> — عارض '+fmtCount(pg.from)+'–'+fmtCount(pg.to)+' من '+fmtCount(pg.total)
      +' نتيجة. الإجماليات والفلاتر والتصدير والطباعة على كل النتائج، والصفحة لتخفيف الشاشة بس.</span>'
      +btn(pg.page+1,'التالي',!pg.hasNext)+btn(pg.pages,'الأخيرة',!pg.hasNext)
      +'</div>';
  }
  /* تطبيع نص عربي للبحث: همزات وتاء مربوطة وألف مقصورة وتشكيل،
   * عشان «إيجار» تلاقي «ايجار» و«مدرسة» تلاقي «مدرسه». */
  function normAr(x){
    return String(x==null?'':x).toLowerCase()
      .replace(/[إأآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي')
      .replace(/[\u064B-\u0652]/g,'').replace(/\s+/g,' ').trim();
  }
  /* خلية CSV: نص يبدأ بـ = + - @ (بعد مسافات) ممكن Excel ينفذه
   * كصيغة — بنعطله بعلامة '. الأرقام البحتة (منها السالب)
   * بتتساب زي ما هي عشان تفضل قابلة للجمع. */
  function csvCell(c){
    let s=String(c==null?'':c);
    const t=s.replace(/^\s+/,'');
    const isNum=/^-?\d[\d,]*(\.\d+)?$/.test(t);
    if(!isNum&&/^[=+\-@\t\r]/.test(t)) s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  }
  /* تسمية طبيعة التوزيع في السند حسب نوعه (قبض/صرف) */
  function allocationNatureLabel(kind,nature){
    if(nature==='tax') return kind==='receipt'?'استرداد / تسوية ضرائب مستحقة':'سداد ضرائب مستحقة';
    if(nature==='direct') return kind==='receipt'?'إيراد مباشر خلص':'مصروف مباشر خلص';
    return 'دفعة تحت الحساب / سداد مستحق';
  }
  /* حالة عنصر صندوق الصادر بلغة بسيطة */
  function netOutboxStatusText(status){
    return ({pending:'مستني الدمج',queued:'مستني الدمج',conflict:'متعارض — مستني مراجعة المدير',
      synced:'اتدمج',done:'اتدمج',rejected:'اترفض من المدير',failed:'فشل الدمج'})[status]
      ||String(status||'مستني الدمج');
  }
  /* مجدول بحث مؤجل نقي: schedule يستبدل السابق، cancel يلغيه،
   * وكل تنفيذ له seq متزايد ليتجاهل المستدعي أي رد أقدم. */
  function createDebouncedScheduler(delayMs,timers){
    const delay=Math.max(0,Math.round(Number(delayMs)||0));
    const setT=(timers&&timers.setTimeout)||setTimeout;
    const clearT=(timers&&timers.clearTimeout)||clearTimeout;
    let timer=null,seq=0;
    return {
      schedule:function(fn){
        seq+=1;
        const mySeq=seq;
        if(timer!=null) clearT(timer);
        timer=setT(function(){
          timer=null;
          if(mySeq===seq&&typeof fn==='function') fn(mySeq);
        },delay);
        return mySeq;
      },
      cancel:function(){
        seq+=1;
        if(timer!=null) clearT(timer);
        timer=null;
        return seq;
      },
      currentSeq:function(){ return seq; },
      pending:function(){ return timer!=null; }
    };
  }
  const api={PAGE_SIZE:PAGE_SIZE,createDebouncedScheduler:createDebouncedScheduler,esc:esc,num:num,fmtCount:fmtCount,
    fmtPct:fmtPct,todayISO:todayISO,thisMonth:thisMonth,thisYear:thisYear,
    daysBetween:daysBetween,safeCls:safeCls,safeClassToken:safeClassToken,
    relativeTimeText:relativeTimeText,pagerHtml:pagerHtml,
    normAr:normAr,csvCell:csvCell,
    allocationNatureLabel:allocationNatureLabel,
    netOutboxStatusText:netOutboxStatusText};
  if(typeof window!=='undefined') window.ErpUi=api;
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
})();
