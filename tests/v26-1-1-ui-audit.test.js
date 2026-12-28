'use strict';
/* 26.1.1 — ض3/ن6 تدقيق innerHTML وHTML شامل مانع للرجوع،
 * م6 حذف الكود الميت، ن5 تحذيرات الباسورد/الصادر،
 * ن2 اختيار عنوان LAN وآخر ظهور، م8 تقسيم ui-helpers.
 *
 * المدقق: يمسح app.js كله، يلاقي كل literal شبه HTML، ويفحص
 * كل operand ملصوق بيه بـ + من الناحيتين. الـoperand آمن بس لو:
 * literal، أو ternary/||/&& فروعها آمنة، أو نداء دالة تهريب/
 * تنسيق رقمي/بانية HTML (بناة *Html نفسهم ممسوحين من جوه بنفس
 * القاعدة)، أو متغير HTML/رقمي في قائمة صريحة تحت. أي حقل
 * مستخدم خام (user.name, item.id, url...) يفشل الاختبار. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('src/renderer/app.js');
const helpers = read('src/renderer/ui-helpers.js');
const indexHtml = read('src/renderer/index.html');
const Ui = require('../src/renderer/ui-helpers');

/* ---------- تجهيز: إخفاء التعليقات والريجكس (بنفس الطول) ---------- */
function maskCommentsAndRegex(src) {
  const out = src.split('');
  const blank = (a, b) => {
    for (let i = a; i < b; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  let i = 0, prev = ''; /* آخر حرف دال بره النصوص */
  while (i < src.length) {
    const c = src[i], n = src[i + 1] || '';
    if (c === "'" || c === '"') {
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\') i++;
        i++;
      }
      i++; prev = c; continue;
    }
    if (c === '/' && n === '/') {
      const start = i;
      while (i < src.length && src[i] !== '\n') i++;
      blank(start, i); continue;
    }
    if (c === '/' && n === '*') {
      const start = i; i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2; blank(start, i); continue;
    }
    if (c === '/' && (prev === '' || '(=(:,!&|?{};+-*%<>~^'.includes(prev)
        || /(?:return|typeof|case|in|of)$/.test(src.slice(Math.max(0, i - 7), i).trimEnd()))) {
      const start = i; i++;
      let inClass = false;
      while (i < src.length && src[i] !== '\n') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '[') inClass = true;
        if (src[i] === ']') inClass = false;
        if (src[i] === '/' && !inClass) { i++; break; }
        i++;
      }
      while (i < src.length && /[a-z]/.test(src[i])) i++;
      blank(start, i); prev = '/'; continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out.join('');
}
const masked = maskCommentsAndRegex(app);

/* كل النصوص الحرفية ومواضعها */
function stringLiterals(src) {
  const list = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"') {
      const start = i; i++;
      let value = '';
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\') { value += src[i + 1] || ''; i += 2; continue; }
        value += src[i]; i++;
      }
      i++;
      list.push({ start, end: i, value, quote: c });
      continue;
    }
    i++;
  }
  return list;
}
const literals = stringLiterals(masked);
const literalAt = new Map(literals.map(l => [l.start, l]));
const literalByEnd = new Map(literals.map(l => [l.end, l]));
const lineStarts = [0];
for (let i = 0; i < masked.length; i++) {
  if (masked[i] === '\n') lineStarts.push(i + 1);
}
function lineOf(pos) {
  let lo = 0, hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

/* ---------- تصنيف operand ---------- */
/* دوال تهريب/تنسيق رقمي/بناة HTML آمنة بالاسم. بناة *Html آمنين
 * لأن أجسامهم نفسها ممسوحة بنفس المدقق. */
const SAFE_CALLS = new Set([
  'esc', 'fmt', 'fmtCount', 'fmtPct', 'money', 'moneyCur', 'moneyPlain',
  'icon', 'statusBadge', 'options', 'inp', 'sel', 'field', 'emptyState',
  'balanceWords', 'fmtDate', 'fmtDateShort', 'safeCls', 'safeClassToken',
  'qtyFmt', 'pctText', 'fileSizeWords', 'pagerHtml', 'printHead',
  'craneArt', 'projectArt', 'sparkline', 'cashflowChart', 'listAddButton',
  'archiveButtons', 'recentMoves', 'projectCard', 'projectForm',
  'partyForm', 'billingsTable', 'retentionReleaseForm',
  'boqOptionsForProject', 'billingOptionsFor', 'checkBillingOptions',
  'advanceMethodOptions', 'homeAlerts', 'num', 'uiZoom', 'todayISO',
  'relativeTimeText', 'X', 'Y' /* إحداثيات رسم رقمية */
]);
/* متغيرات HTML مبنية محليًا من أجزاء ممسوحة، أو باراميترات HTML
 * بالعقد (modal/confirmBox/field/sel/inp) — أي اسم جديد لازم
 * يضاف هنا بوعي أو يتلقب *Html. */
const HTML_IDENTS = new Set([
  'h', 'nav', 'inner', 'html', 'bodyHtml', 'contentHtml', 'formHtml',
  'fieldsHtml', 'optsHtml', 'htmlValue', 'attrs', 'opts', 'bld',
  'badge', 'dual', 'openBtn', 'codeField', 'legacyRow', 'tableHtml'
]);
/* متغيرات رقمية بحتة (عدّادات/إحداثيات/نسب محسوبة) */
const NUMERIC_IDENTS = new Set([
  'i', 'z', 'n', 'w', 'h', 'x', 'y', 'pct', 'page', 'cols', 'padL',
  'padR', 'padT', 'padB', 'idx', 'rowIdx', 'badLineIdx'
]);

function splitTopLevel(expr, seps) {
  const parts = [];
  let depth = 0, start = 0, i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === "'" || c === '"') {
      i++;
      while (i < expr.length && expr[i] !== c) {
        if (expr[i] === '\\') i++;
        i++;
      }
      i++; continue;
    }
    if ('([{'.includes(c)) { depth++; i++; continue; }
    if (')]}'.includes(c)) { depth--; i++; continue; }
    if (depth === 0) {
      const sep = seps.find(s2 => expr.startsWith(s2, i)
        && !(s2 === '+' && expr[i + 1] === '+')
        && !(s2 === '?' && expr[i + 1] === '.'));
      if (sep) {
        parts.push(expr.slice(start, i));
        i += sep.length;
        start = i;
        continue;
      }
    }
    i++;
  }
  parts.push(expr.slice(start));
  return parts;
}
function stripOuterParens(e) {
  e = e.trim();
  while (e.startsWith('(') && e.endsWith(')')) {
    let depth = 0, wraps = true;
    for (let i = 0; i < e.length; i++) {
      const c = e[i];
      if (c === "'" || c === '"') {
        i++;
        while (i < e.length && e[i] !== c) { if (e[i] === '\\') i++; i++; }
        continue;
      }
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
      if (depth === 0 && i < e.length - 1) { wraps = false; break; }
    }
    if (!wraps) break;
    e = e.slice(1, -1).trim();
  }
  return e;
}
function isSafeExpr(raw) {
  let e = stripOuterParens(String(raw == null ? '' : raw));
  if (!e) return true;
  if (/^'(?:[^'\\]|\\.)*'$/.test(e) || /^"(?:[^"\\]|\\.)*"$/.test(e)) return true;
  if (/^-?\d+(?:\.\d+)?$/.test(e)) return true;
  /* IIFE: جسمها ممسوح لوحده */
  if (/^\(\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(e)
      || /^\(?function\b/.test(e)) return true;
  /* ternary: الشرط مش بيترسم، الفرعان لازم يكونوا آمنين */
  const qParts = splitTopLevel(e, ['?']);
  if (qParts.length > 1) {
    const rest = qParts.slice(1).join('?');
    const cParts = splitTopLevel(rest, [':']);
    if (cParts.length > 1) {
      /* فرع whitelist: [..].includes(x) ? x : '' آمن بقائمة ثابتة */
      const wl = qParts[0].match(/\.includes\(\s*([A-Za-z_$][\w$]*)\s*\)/);
      const branchSafe = b => isSafeExpr(b)
        || (wl && b.trim() === wl[1]);
      return branchSafe(cParts[0])
        && branchSafe(cParts.slice(1).join(':'));
    }
  }
  const orParts = splitTopLevel(e, ['||', '&&']);
  if (orParts.length > 1) {
    return orParts.every(part => {
      const p = part.trim();
      if (isSafeExpr(p)) return true;
      /* شرط منطقي بحت: مقارنة/نفي/نداء فحص — قيمته boolean */
      return /===|!==|==|!=|>=|<=/.test(p) || p.startsWith('!')
        || /^[A-Za-z_$][\w$.]*\([^)]*\)$/.test(p);
    });
  }
  const plusParts = splitTopLevel(e, ['+']);
  if (plusParts.length > 1) return plusParts.every(isSafeExpr);
  const call = e.match(/^([A-Za-z_$][\w$]*)\s*\(/);
  if (call) {
    const name = call[1];
    if (SAFE_CALLS.has(name) || /Html$/.test(name) || /HTML$/.test(name)
        || /Badge$/.test(name) || /Buttons$/.test(name) || /Card$/.test(name)
        || /Options$/.test(name) || /^fmt/.test(name) || /^money/.test(name)) {
      return true;
    }
    /* نداء بيانات بينتهي بـ map/filter join: عناصرها ممسوحة */
    if (!/\.join\s*\(/.test(e)) return false;
  }
  /* سلسلة join على map/filter أو متغير *Html */
  if (/\.join\s*\(/.test(e)) {
    return /\.map\s*\(/.test(e) || /\.filter\s*\(/.test(e)
      || /^[A-Za-z_$][\w$]*Html\.join\s*\(/.test(e);
  }
  /* خريطة بناة مفهرسة: alertTextHtml[a.type](a) */
  if (/^[A-Za-z_$][\w$]*Html\[[^\]]+\]\s*\(/.test(e)) return true;
  if (/^Math\./.test(e) || /\.toFixed\s*\(/.test(e)) return true;
  if (/^[A-Za-z_$][\w$]*$/.test(e)) {
    return HTML_IDENTS.has(e) || NUMERIC_IDENTS.has(e)
      || /Html$/.test(e) || /Opts$/.test(e) || /Options$/.test(e)
      || /Cards$/.test(e);
  }
  /* حساب رقمي بحت: أرقام ومتغيرات رقمية معروفة وعوامل */
  if (/^[\w$.()+\-*/% ]+$/.test(e) && /[+\-*/%]/.test(e)) {
    const idents = e.match(/[A-Za-z_$][\w$]*/g) || [];
    return idents.every(id => NUMERIC_IDENTS.has(id)
      || id === 'Math' || id === 'num');
  }
  return false;
}

/* ---------- استخراج operands الملصوقة بـ HTML ---------- */
function skipWs(pos, dir) {
  while (pos >= 0 && pos < masked.length && /\s/.test(masked[pos])) pos += dir;
  return pos;
}
/* operand بعد + عند pos: لحد فاصل علوي */
function operandAfter(pos, full) {
  let i = skipWs(pos, 1);
  const start = i;
  let depth = 0;
  while (i < masked.length) {
    const c = masked[i];
    if (c === "'" || c === '"') {
      const lit = literalAt.get(i);
      i = lit ? lit.end : i + 1;
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (c === ';' || c === ','
        || (!full && (c === '+' || c === ':' || c === '?')))) break;
    i++;
  }
  return { text: masked.slice(start, i), end: i };
}
/* operand قبل + اللي عند pos (pos موضع الـ +) */
function operandBefore(pos) {
  let i = skipWs(pos - 1, -1);
  const end = i + 1;
  let depth = 0;
  while (i >= 0) {
    const c = masked[i];
    if (c === "'" || c === '"') {
      /* اقفز فوق النص الحرفي كله */
      const lit = literalByEnd.get(i + 1);
      if (lit) { i = lit.start - 1; continue; }
    }
    if (')]}'.includes(c)) depth++;
    else if ('([{'.includes(c)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (c === '+' || c === ';' || c === ','
        || c === '=' || c === '?' || c === ':'
        || (c === '>' && masked[i - 1] === '='))) break;
    i--;
  }
  let text = masked.slice(i + 1, end).trim();
  if (/^(?:if|else)\b/.test(text)) {
    /* operand بعد block/if/return: خد آخر جزء بس */
    const seg = text.split(/[{};]/).pop().trim();
    text = seg.replace(/^else\s+/, '')
      .replace(/^if\s*\([^)]*\)\s*/, '')
      .replace(/^(?:return|await|case)\s+/, '');
  } else {
    text = text.replace(/^(?:return|await|case)\s+/, '');
  }
  return { text, start: i + 1 };
}
function isHtmlLiteral(value) {
  if (/^\s*\[/.test(value) || value.includes('[data-')
      || value.includes(':not(')) return false; /* selector */
  return value.includes('<')
    || /(?:class|data-[\w-]+|value|href|src|name|id|title|alt|style|type|placeholder|aria-label|dir|colspan|rowspan|max|min|step|fill|stroke|points|cx|cy)="/.test(value)
    || value.startsWith('">') || value.includes('">');
}
function auditHtmlConcatenations() {
  const offenders = [];
  let checked = 0;
  for (const lit of literals) {
    if (!isHtmlLiteral(lit.value)) continue;
    /* يمين: literal + operand (+ operand ...)* */
    let pos = skipWs(lit.end, 1);
    while (masked[pos] === '+' && masked[pos + 1] !== '+') {
      const op = operandAfter(pos + 1);
      checked++;
      if (!isSafeExpr(op.text)) {
        offenders.push('سطر ' + lineOf(lit.start) + ': +' + op.text.trim().slice(0, 120));
      }
      pos = skipWs(op.end, 1);
      /* كمل السلسلة بس لو اللي جاي مش literal (هيتفحص من شماله) */
      const afterPlus = skipWs(pos + 1, 1);
      if (masked[pos] !== '+' || literalAt.has(afterPlus)) break;
    }
    /* شمال: operand + literal */
    pos = skipWs(lit.start - 1, -1);
    if (masked[pos] === '+' && masked[pos - 1] !== '+') {
      const beforePlus = skipWs(pos - 1, -1);
      const prevLit = literalByEnd.get(beforePlus + 1);
      if (!prevLit) {
        const op = operandBefore(pos);
        checked++;
        if (!isSafeExpr(op.text)) {
          offenders.push('سطر ' + lineOf(lit.start) + ': ' + op.text.slice(0, 120) + '+');
        }
      }
    }
  }
  return { offenders, checked };
}

test('ض3/ن6: كل إدخال في HTML مهرب أو آمن — بلا خام', () => {
  const { offenders, checked } = auditHtmlConcatenations();
  assert.ok(checked > 800, 'المدقق فحص operands كفاية: ' + checked);
  assert.deepStrictEqual(offenders, [],
    'مواضع HTML خام:\n' + offenders.join('\n'));
});

test('ض3/ن6: كل مواضع innerHTML مصنفة آمنة ولا مصارف بديلة', () => {
  const occurrences = [...masked.matchAll(/\.innerHTML\b/g)];
  assert.ok(occurrences.length >= 65,
    'عدد مواضع innerHTML: ' + occurrences.length);
  const offenders = [];
  let assignments = 0, reads = 0;
  for (const m of occurrences) {
    const after = skipWs(m.index + m[0].length, 1);
    if (masked.startsWith('.trim()', after)
        || masked.startsWith('&&', after) || masked.startsWith('||', after)
        || masked[after] === ')') { reads++; continue; }
    if (masked[after] === '=' && masked[after + 1] !== '=') {
      assignments++;
      /* RHS كامل لحد ; (سلسلة + وternary) */
      const full = operandAfter(after + 1, true).text;
      if (!isSafeExpr(full)) {
        offenders.push('سطر ' + lineOf(m.index) + ': innerHTML='
          + full.trim().slice(0, 140));
      }
      continue;
    }
    offenders.push('سطر ' + lineOf(m.index) + ': innerHTML بشكل غير مصنف');
  }
  assert.ok(assignments >= 58, 'تعيينات innerHTML: ' + assignments);
  assert.ok(reads >= 5, 'قراءات innerHTML: ' + reads);
  assert.deepStrictEqual(offenders, [], offenders.join('\n'));
  for (const sink of ['insertAdjacentHTML', 'outerHTML',
      'document.write', 'eval(', 'new Function']) {
    assert.ok(!masked.includes(sink), 'مصرف ممنوع: ' + sink);
  }
  assert.ok(!app.includes('`'), 'لا template literals — كل HTML بسلاسل ممسوحة');
});

test('ض3: inp attrs ثابتة أو فروع ثابتة بس (لا بيانات في attrs)', () => {
  const offenders = [];
  for (const m of masked.matchAll(/\binp\s*\(/g)) {
    const open = masked.indexOf('(', m.index);
    let depth = 0, i = open, args = [], start = open + 1;
    while (i < masked.length) {
      const c = masked[i];
      if (c === "'" || c === '"') {
        const lit = literalAt.get(i);
        i = lit ? lit.end : i + 1;
        continue;
      }
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) {
        depth--;
        if (depth === 0) { args.push(masked.slice(start, i)); break; }
      } else if (c === ',' && depth === 1) {
        args.push(masked.slice(start, i)); start = i + 1;
      }
      i++;
    }
    if (args.length >= 4 && !isSafeExpr(args[3])) {
      offenders.push('سطر ' + lineOf(m.index) + ': inp attrs='
        + args[3].trim().slice(0, 100));
    }
  }
  assert.deepStrictEqual(offenders, [], offenders.join('\n'));
});

test('ض3: أنماط خام أُصلحت في 26.1.1 لا ترجع', () => {
  const forbidden = [
    /'<img src="'\+url\+/,
    /href="'\+url\+/,
    /data-table="'\+table\+/,
    /data-type="'\+type\+/,
    /data-view="'\+(?:item|a)\.view\+/,
    /data-kind="'\+(?:k|kind)\+/,
    /<b>'\+a\.count\+<\/b>/,
    /btn '+\(yesClass\|\|''\)/,
    /type="'\+(inputType\|\|'text')/,
    /max="'\+open\+" value="'\+open/,
    /name="perm_'\+sec\.id/,
    /toast[^;]*className='toast '\+\(type\|\|''\)/
  ];
  for (const re of forbidden) {
    assert.ok(!re.test(app), 'نمط خام رجع: ' + re);
  }
});

test('م6 بقايا: الكود الميت scheduledBackupEncrypted/void اتشال من app.js', () => {
  assert.ok(!app.includes('scheduledBackupEncrypted'));
  assert.ok(!/\bvoid\s+scheduled/.test(app));
  assert.ok(app.includes('function scheduledBackupStatusHtml(){'));
});

test('ن5: تحذير الصادر في نموذج الباسوردات وتحذير باسورد الموظف من الرئيسي', () => {
  assert.match(app, /function passwordsOutboxWarningHtml\(\)\{[\s\S]*?netPending\(\)/);
  assert.match(app, /هيعيد تشفير عناصر الصادر المعلقة تلقائيًا بالباسورد الجديد/);
  assert.match(app, /id="passwords-outbox-warning"/);
  assert.match(app, /function userPasswordWarningHtml\(\)\{[\s\S]*?netMode\(\)!=='main'/);
  assert.match(app, /متشفرة بباسورده القديم وممكن/);
  assert.match(app, /id="user-password-warning"/);
  assert.match(app, /function updatePasswordWarnings\(\)/);
  /* التحذير بيتحدث مع حالة الشبكة من غير ما يمس خانات الباسورد */
  assert.match(app, /refreshNetworkPanels[\s\S]*?updatePasswordWarnings\(\)/);
});

test('ن2 واجهة: اختيار عنوان LAN دفاعي و0.0.0.0 بتحذير وآخر ظهور', () => {
  assert.match(app, /function netBindInfo\(\)/);
  assert.match(app, /NET\.addresses/);
  assert.match(app, /data-net-bind-select/);
  assert.match(app, /0\.0\.0\.0 — كل عناوين الجهاز \(متقدم\)/);
  assert.match(app, /تحذير متقدم:<\/b> 0\.0\.0\.0 معناها الخادم مفتوح على/);
  /* دعم backend اختياري: bindAddress في status + أكشن واحد موثق */
  assert.match(app, /NET\.bindAddress/);
  assert.match(app, /apiCall\('networkSetBindAddress',\{bindAddress:value\}\)/);
  /* من غير دعم: النص صريح إن الاختيار للعرض/النسخ */
  assert.match(app, /تقييد استماع الخادم فعليًا على عنوان واحد لسه محتاج دعم/);
  /* آخر ظهور: lastSeenAt وأسماء بديلة + نسبي */
  assert.match(app, /dv\.lastSeenAt/);
  assert.match(app, /dv\.lastSeen\b/);
  assert.match(app, /relativeTimeText\(seenRaw,Date\.now\(\),uiLang\(\)\)/);
  assert.match(app, /آخر ظهور: /);
});

test('م8: دوال نقية منقولة لـ ui-helpers مع احتياطي وتوافق', () => {
  for (const name of ['esc', 'num', 'fmtCount', 'fmtPct', 'todayISO',
      'thisMonth', 'thisYear', 'daysBetween', 'safeCls',
      'safeClassToken', 'relativeTimeText', 'pagerHtml']) {
    assert.strictEqual(typeof Ui[name], 'function', name);
    assert.ok(app.includes('ErpUi.' + name), 'app.js بياخد ' + name);
  }
  assert.strictEqual(Ui.PAGE_SIZE, 50);
  assert.ok(indexHtml.indexOf('ui-helpers.js') < indexHtml.indexOf('app.js'));
  assert.doesNotThrow(() => new vm.Script(app));
  assert.doesNotThrow(() => new vm.Script(helpers));
});

test('م8: سلوك الدوال المنقولة مطابق للأصل', () => {
  assert.strictEqual(Ui.esc('<a href="x">\'&'),
    '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  assert.strictEqual(Ui.esc(null), '');
  assert.strictEqual(Ui.num('12.5'), 12.5);
  assert.strictEqual(Ui.num('مش رقم'), 0);
  assert.strictEqual(Ui.fmtCount(1234.6), '1,235');
  assert.strictEqual(Ui.fmtCount('x'), '0');
  assert.strictEqual(Ui.fmtPct(12.34), '12.3');
  assert.strictEqual(Ui.fmtPct(Infinity), '0');
  assert.strictEqual(Ui.daysBetween('2026-12-01', '2026-12-21'), 20);
  assert.strictEqual(Ui.todayISO(new Date(2026, 11, 21)), '2026-12-21');
  assert.strictEqual(Ui.thisMonth(new Date(2026, 11, 21)), '2026-12');
  assert.strictEqual(Ui.thisYear(new Date(2026, 11, 21)), '2026');
  assert.strictEqual(Ui.safeCls('red'), 'red');
  assert.strictEqual(Ui.safeCls('x" onclick="evil'), 'gray');
  assert.strictEqual(Ui.safeClassToken('in'), 'in');
  assert.strictEqual(Ui.safeClassToken('x" onclick='), '');
  assert.strictEqual(Ui.safeClassToken('a b'), '');
  const now = Date.parse('2026-12-21T12:00:00Z');
  assert.strictEqual(Ui.relativeTimeText(now - 30e3, now), 'من لحظات');
  assert.strictEqual(Ui.relativeTimeText(now - 5 * 60e3, now), 'من 5 دقيقة');
  assert.strictEqual(Ui.relativeTimeText(now - 2 * 3600e3, now), 'من 2 ساعة');
  assert.strictEqual(Ui.relativeTimeText(now - 3 * 86400e3, now), 'من 3 يوم');
  assert.strictEqual(Ui.relativeTimeText('مش تاريخ', now), '');
  assert.strictEqual(Ui.relativeTimeText('', now), '');
  const pager = Ui.pagerHtml('k', { total: 120, pageSize: 50, page: 2,
    pages: 3, from: 51, to: 100, hasPrev: true, hasNext: true });
  assert.ok(pager.includes('data-page-key="k"'));
  assert.ok(pager.includes('صفحة <b>2</b> من <b>3</b>'));
});

test('العربية والمحاذاة وبطاقة التواصل والإهداء محفوظة', () => {
  assert.match(indexHtml, /<html lang="ar" dir="rtl">/);
  assert.ok(app.includes('محاسب حامد الشناوي'));
  assert.ok(app.includes('01113210087'));
  assert.ok(app.includes('صدقة جارية ورحمة على روح والدي'));
  assert.ok(app.includes('أحمد المنزلاوي'));
});
