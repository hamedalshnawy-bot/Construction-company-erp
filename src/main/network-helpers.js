'use strict';
/*
 * network-helpers.js — دوال نقية وثوابت مستخرجة من network.js
 * (خطوة تقسيم آمنة، بند ج4 من مراجعة 26.1.1): فحص العناوين الخاصة،
 * اختيار عنوان الربط، رمز الاقتران (تطبيع/توليد/مفتاح)، ترتيب JSON
 * ثابت للبصمات، والتحقق من عدد الصادر المُبلَّغ. لا حالة ولا ملفات
 * ولا شبكة هنا — نفس السلوك بالحرف كما كان داخل network.js،
 * وnetwork.js يعيد تصديرها بنفس الأسماء.
 */
const crypto = require('crypto');

/* ن3: PBKDF2 الاقتران 210000 دورة على الأقل (OWASP لـPBKDF2-HMAC-SHA256).
 * تغيير الرقم يكسر اقترانًا جاريًا بين إصدارين مختلفين، وهو مقصود:
 * الاقتران أصلًا يشترط تطابق إصدار الجهازين. */
const PAIRING_PBKDF2_ITERATIONS = 210000;
const PAIRING_CODE_LENGTH = 10;
/* أبجدية رمز الاقتران بلا أحرف ملتبسة (لا I/L/O/0/1) — 31 حرفًا. */
const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/* ج3: فترة الحفظ المجمّع لملف الأجهزة (آخر ظهور/إبلاغ الصادر) —
 * touchDevice يعلّم dirty بس، والكتابة الفعلية كل الفترة دي بمؤقّت
 * unref، أو فورًا عند الإيقاف/الإلغاء/الاقتران/تغيّر عدد الصادر. */
const DEVICE_SAVE_INTERVAL_MS = 60 * 1000;

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value))
    return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort()
    .map(k => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

/* عنوان خاص/محلي فقط: loopback وRFC1918 وlink-local وULA — لا إنترنت. */
function isPrivateAddress(address) {
  if (!address) return false;
  let a = String(address).trim().toLowerCase();
  if (a.startsWith('::ffff:')) a = a.slice(7);
  if (a === '::1') return true;
  if (a.includes(':')) { /* IPv6: link-local fe80::/10 وULA fc00::/7 */
    const first = parseInt(a.split(':')[0] || '0', 16);
    return (first & 0xffc0) === 0xfe80 || (first & 0xfe00) === 0xfc00;
  }
  const parts = a.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255))
    return false;
  const [x, y] = parts;
  return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) ||
    (x === 192 && y === 168) || (x === 169 && y === 254);
}

/*
 * ن2: اختيار عنوان ربط خادم الرئيسي. configured هو المحفوظ في
 * الإعدادات (أو opts.bindAddress للاختبارات) بعد validateBindAddress،
 * وavailable عناوين LAN الخاصة الحالية على الجهاز:
 * - فاضي = تلقائي: أول عنوان خاص، أو loopback لو مفيش شبكة (المدير
 *   في البيت من غير شبكة مكتب: المحلي يشتغل والخادم لا يكشف نفسه).
 * - 0.0.0.0/127.0.0.1 كما هي (الأول خيار متقدم صريح فقط).
 * - عنوان محفوظ لسه موجود على الجهاز = هو.
 * - عنوان محفوظ اختفى (DHCP غيّره/الجهاز اتنقل) = fallback لأول عنوان
 *   خاص حالي أو loopback بدل ما الخادم يفشل في التشغيل، وfallback:true
 *   عشان الحالة تنبّه المدير إن العنوان المحفوظ مش متاح دلوقتي.
 */
function resolveBindAddress(configured, available) {
  const list = Array.isArray(available) ? available : [];
  const auto = list[0] || '127.0.0.1';
  if (!configured)
    return { address: auto, source: 'auto', fallback: false,
      configuredAddress: '' };
  if (configured === '0.0.0.0' || configured === '127.0.0.1')
    return { address: configured, source: 'configured', fallback: false,
      configuredAddress: configured };
  if (list.includes(configured))
    return { address: configured, source: 'configured', fallback: false,
      configuredAddress: configured };
  return { address: auto, source: 'fallback', fallback: true,
    configuredAddress: configured };
}

/* مفتاح الاقتران: PBKDF2 من الرمز (الرمز نفسه هو السر المشترك الوحيد). */
const normalizePairingCode = (code) =>
  String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function pairingKey(code) {
  return crypto.pbkdf2Sync(normalizePairingCode(code),
    'construction-erp-pairing-v1', PAIRING_PBKDF2_ITERATIONS, 32, 'sha256');
}
/*
 * توليد رمز الاقتران بـrejection sampling: البايتات اللي فوق أكبر
 * مضاعف لطول الأبجدية (248 = 31×8) تترفض وتتعاد، فكل حرف احتماله
 * متساوي تمامًا — modulo مباشر كان هيزوّد احتمال أول 8 حروف.
 * byteSource قابل للحقن للاختبار الحتمي فقط.
 */
function generatePairingCode(byteSource) {
  const alphabet = PAIRING_CODE_ALPHABET;
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  const nextBytes = typeof byteSource === 'function'
    ? byteSource : (n) => crypto.randomBytes(n);
  let code = '';
  while (code.length < PAIRING_CODE_LENGTH) {
    const bytes = nextBytes(PAIRING_CODE_LENGTH - code.length);
    if (!bytes || !bytes.length)
      throw new Error('تعذّر توليد رمز اقتران عشوائي');
    for (const b of bytes) {
      if (b >= limit) continue; /* مرفوض: كان هيعمل انحياز modulo */
      code += alphabet[b % alphabet.length];
      if (code.length >= PAIRING_CODE_LENGTH) break;
    }
  }
  return code;
}

/*
 * ج1: عدد عناصر الصادر المعلقة المُبلَّغ من جهاز الموظف — عدد فقط،
 * بلا أي محتوى. صالح فقط لو رقم صحيح >= 0؛ أي قيمة تانية (نص/كسر/
 * سالب/null/غياب) ترجع null وتُتجاهل على الرئيسي من غير ما تمس
 * آخر قيمة معروفة ولا وقت إبلاغها.
 */
function validOutboxPending(value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
    return null;
  return value === 0 ? 0 : value; /* تطبيع -0 */
}

module.exports = {
  PAIRING_PBKDF2_ITERATIONS, PAIRING_CODE_LENGTH, PAIRING_CODE_ALPHABET,
  DEVICE_SAVE_INTERVAL_MS,
  stableStringify, isPrivateAddress, resolveBindAddress,
  normalizePairingCode, pairingKey, generatePairingCode,
  validOutboxPending
};
