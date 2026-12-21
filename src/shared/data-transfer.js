'use strict';
/*
 * data-transfer.js — استيراد/تصدير Excel وCSV لبرنامج إدارة شركات المقاولات
 * =========================================================================
 * وحدة مستقلة تمامًا: بدون مكتبات خارجية وبدون إنترنت.
 * تعمل في المتصفح (window.DataTransfer) وفي Node (module.exports) بصيغة UMD،
 * بنفس أسلوب logic.js، ومتوافقة مع متصفح حديث وNode >= 22.
 *
 * ما توفره:
 *  - ZIP: crc32 / zipStore (stored) / unzipStore (متزامن) / unzip (async،
 *    يفك deflate بـ zlib في Node أو DecompressionStream في المتصفح).
 *  - XLSX حقيقي (OOXML): makeXlsx للكتابة وparseXlsx (async) للقراءة،
 *    بما فيه ملفات Excel المضغوطة deflate وsharedStrings والصيغ المخزنة.
 *  - CSV: makeCsv / parseCsv (فواصل , و; وtab تُكتشف تلقائيًا).
 *  - قوالب وخطة استيراد جهات (عملاء/موردين/مقاولين/موظفين/عمال) وسلف
 *    (planAdvanceImport بحقول accountId/paymentMethod/cashPosted/
 *    legacyAdvance/settlements) مع معاينة وكشف تكرار قبل أي حفظ.
 *  - حدود استيراد صارمة (IMPORT_LIMITS): حجم ملف وأجزاء ZIP وأحجام
 *    معلنة قبل inflate وصفوف/أعمدة/خلايا وطول نص — رفض zip bomb.
 *  - مجموعات بيانات تصدير جاهزة من حالة البرنامج: exportDatasets و
 *    statementDataset (كشف حساب جهة/مشروع/حساب مالي بفلاتر وفترة).
 *
 * الوحدة لا تحفظ شيئًا بنفسها ولا تعدّل البيانات الممررة لها؛ الحفظ
 * مسؤولية المستدعي (الواجهة) بعد مراجعة المعاينة.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DataTransfer = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  /* ================= أدوات عامة ================= */

  const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

  function encodeText(s) {
    const str = String(s == null ? '' : s);
    if (textEncoder) return textEncoder.encode(str);
    const out = [];
    const esc = unescape(encodeURIComponent(str)); // fallback قديم
    for (let i = 0; i < esc.length; i++) out.push(esc.charCodeAt(i));
    return new Uint8Array(out);
  }
  function decodeText(bytes) {
    if (textDecoder) return textDecoder.decode(bytes);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(s));
  }
  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (typeof data === 'string') return encodeText(data);
    if (Array.isArray(data)) return new Uint8Array(data);
    throw new Error('البيانات لازم تكون Uint8Array أو ArrayBuffer أو نص');
  }
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
  const arr = (v) => (Array.isArray(v) ? v : []);
  const str = (v) => (v == null ? '' : String(v));
  const trim = (v) => str(v).trim();
  const numOr = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : (fallback || 0);
  };
  const money2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const dateOnly = (v) => trim(v).slice(0, 10);
  function byIdMap(list) {
    const m = new Map();
    for (const x of arr(list)) if (x && x.id != null) m.set(x.id, x);
    return m;
  }
  function localDateStr(d) {
    const x = d instanceof Date ? d : (d ? new Date(d) : new Date());
    if (isNaN(x.getTime())) return '';
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') +
      '-' + String(x.getDate()).padStart(2, '0');
  }

  /* ================= حدود الاستيراد (v26) =================
   * حدود سخية لملفات الشغل الحقيقية، لكنها تمنع zip bomb وصفًا/خلية
   * عملاقة من استهلاك الذاكرة قبل اكتشاف المشكلة. تُفحص أحجام ZIP
   * المعلنة في الـcentral directory قبل أي inflate، ويُفحص عدد
   * الصفوف/الأعمدة/الخلايا وطول النص أثناء التحليل وقبل بناء خطط
   * الاستيراد. يمكن للمستدعي تمرير options.limits لتضييقها/توسيعها
   * صراحة، والافتراضي هو IMPORT_LIMITS. */
  const IMPORT_LIMITS = Object.freeze({
    maxFileBytes: 10 * 1024 * 1024,       // 10MB للملف المضغوط/CSV
    maxZipEntries: 512,
    maxZipEntryBytes: 32 * 1024 * 1024,   // أكبر جزء واحد بعد الفك
    maxZipTotalBytes: 64 * 1024 * 1024,   // مجموع كل الأجزاء بعد الفك
    maxZipCompressionRatio: 100,          // فوق 1MB: نسبة ضغط مشبوهة
    maxSheets: 32,
    maxRows: 50000,                       // لكل شيت/ملف CSV
    maxColumns: 128,
    maxCellsPerSheet: 500000,
    maxTotalCells: 1000000,               // كل شيتات المصنف
    maxCellTextLength: 32767,             // حد Excel نفسه للنص في خلية
    maxSharedStrings: 200000,
    maxImportRows: 50000,                 // صفوف خطة استيراد واحدة
    maxSettlementsPerAdvance: 1000
  });
  function resolveLimits(options) {
    const given = (options && (options.limits || options)) || {};
    const out = Object.assign({}, IMPORT_LIMITS);
    for (const key of Object.keys(IMPORT_LIMITS)) {
      const v = Number(given[key]);
      if (Number.isFinite(v) && v > 0) out[key] = Math.floor(v);
    }
    return out;
  }
  const mbLabel = (bytes) => {
    const mb = bytes / (1024 * 1024);
    return (Number.isInteger(mb) ? mb : Math.round(mb * 10) / 10) + ' ميجا';
  };
  function importLimitError(message) {
    const e = new Error(message);
    e.code = 'IMPORT_LIMIT_EXCEEDED';
    return e;
  }
  function assertFileByteLimit(byteLength, limits, label) {
    if (byteLength > limits.maxFileBytes) {
      throw importLimitError('الملف كبير جدًا للاستيراد (' + mbLabel(byteLength) +
        ') — الحد الأقصى ' + mbLabel(limits.maxFileBytes) +
        '. قسّم ' + (label || 'الملف') + ' على دفعات أصغر وحاول تاني');
    }
  }
  /* طول UTF-8 التقريبي الدقيق مع توقف مبكر عند تجاوز الحد */
  function utf8LengthUpTo(text, limit) {
    let total = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      total += c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
      if (c >= 0xD800 && c <= 0xDBFF) { total++; i++; } // زوج بديل = 4 بايت
      if (total > limit) return total;
    }
    return total;
  }
  const shortText = (v, max) => {
    const t = trim(v);
    const lim = max || 80;
    return t.length > lim ? t.slice(0, lim) + '…' : t;
  };
  /* إزالة حماية حقن الصيغ عند إعادة الاستيراد فقط ('=... ترجع =...) */
  function unguardFormulaText(v) {
    return typeof v === 'string' && /^'[\s\t]*[=+\-@]/.test(v) ? v.slice(1) : v;
  }
  /**
   * فحص صفوف استيراد قبل بناء أي كائنات خطة: عدد الصفوف والأعمدة
   * والخلايا وطول النص. يرجع رسالة خطأ عربية أو null لو سليم.
   */
  function validateImportRows(rows, limits, label) {
    const lim = limits || IMPORT_LIMITS;
    const what = label || 'بيانات الاستيراد';
    if (!Array.isArray(rows)) return what + ' لازم تكون صفوفًا من ملف Excel أو CSV';
    if (rows.length > lim.maxImportRows) {
      return what + ' فيها ' + rows.length + ' صف — الحد الأقصى للاستيراد الواحد ' +
        lim.maxImportRows + ' صف. قسّم الملف على دفعات أصغر';
    }
    let cells = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const values = Array.isArray(row) ? row : isObj(row) ? Object.values(row) : null;
      if (!values) continue;
      if (values.length > lim.maxColumns) {
        return 'الصف ' + (i + 1) + ' في ' + what + ' فيه ' + values.length +
          ' عمود — الحد الأقصى ' + lim.maxColumns + ' عمود. احذف الأعمدة الزيادة وحاول تاني';
      }
      cells += values.length;
      if (cells > lim.maxCellsPerSheet) {
        return what + ' فيها خلايا أكتر من الحد الأقصى (' + lim.maxCellsPerSheet +
          ' خلية) — قسّم الملف على دفعات أصغر';
      }
      for (const v of values) {
        if (typeof v === 'string' && v.length > lim.maxCellTextLength) {
          return 'فيه نص طويل جدًا في الصف ' + (i + 1) + ' من ' + what + ' (' + v.length +
            ' حرف) — الحد الأقصى للنص في خلية واحدة ' + lim.maxCellTextLength + ' حرف';
        }
        if (Array.isArray(v) && v.length > lim.maxSettlementsPerAdvance) {
          return 'فيه قائمة طويلة جدًا في الصف ' + (i + 1) + ' من ' + what +
            ' — الحد الأقصى ' + lim.maxSettlementsPerAdvance + ' عنصر';
        }
      }
    }
    return null;
  }
  function isValidDateStr(v) {
    const m = str(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 &&
      d.getUTCDate() === +m[3];
  }

  /* ================= CRC32 ================= */

  const CRC_TABLE = (() => {
    const table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c;
    }
    return table;
  })();

  /** crc32(bytes|Uint8Array|string) -> رقم غير موقّع 32-bit */
  function crc32(data) {
    const bytes = toBytes(data);
    let crc = -1;
    for (let i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
    }
    return (crc ^ -1) >>> 0;
  }

  /* ================= ZIP (stored) ================= */

  function dosDateTime(date) {
    const d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date(2020, 0, 1, 0, 0, 0);
    const year = Math.min(2107, Math.max(1980, d.getFullYear()));
    const dosDate = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
    return { dosDate, dosTime };
  }

  function cleanZipName(name) {
    const n = str(name).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!n || n.split('/').includes('..')) throw new Error('اسم ملف غير صالح داخل ZIP: ' + name);
    return n;
  }

  /**
   * zipStore(files, options?) -> Uint8Array
   * files: [{ name, data: Uint8Array|string }]
   * options.date: تاريخ ثابت للملفات (الافتراضي 2020-01-01 لثبات الناتج).
   * يكتب ZIP بطريقة stored (بدون ضغط) مع UTF-8 flag لأسماء الملفات.
   */
  function zipStore(files, options) {
    const opts = options || {};
    const { dosDate, dosTime } = dosDateTime(opts.date);
    const locals = [];
    const centrals = [];
    const seen = new Set();
    let offset = 0;

    for (const file of arr(files)) {
      const name = cleanZipName(file && file.name);
      if (seen.has(name)) throw new Error('اسم مكرر داخل ZIP: ' + name);
      seen.add(name);
      const data = toBytes(file.data == null ? '' : file.data);
      const nameBytes = encodeText(name);
      const crc = crc32(data);

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);          // version needed
      local.setUint16(6, 0x0800, true);      // flags: UTF-8
      local.setUint16(8, 0, true);           // method: stored
      local.setUint16(10, dosTime, true);
      local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);          // extra length
      locals.push(new Uint8Array(local.buffer), nameBytes, data);

      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);         // version made by
      central.setUint16(6, 20, true);         // version needed
      central.setUint16(8, 0x0800, true);
      central.setUint16(10, 0, true);
      central.setUint16(12, dosTime, true);
      central.setUint16(14, dosDate, true);
      central.setUint32(16, crc, true);
      central.setUint32(20, data.length, true);
      central.setUint32(24, data.length, true);
      central.setUint16(28, nameBytes.length, true);
      // extra/comment/disk/attrs = 0
      central.setUint32(42, offset, true);
      centrals.push(new Uint8Array(central.buffer), nameBytes);

      offset += 30 + nameBytes.length + data.length;
    }

    const cdSize = centrals.reduce((s, c) => s + c.length, 0);
    const eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(8, seen.size, true);
    eocd.setUint16(10, seen.size, true);
    eocd.setUint32(12, cdSize, true);
    eocd.setUint32(16, offset, true);

    const out = new Uint8Array(offset + cdSize + 22);
    let pos = 0;
    for (const part of locals.concat(centrals, [new Uint8Array(eocd.buffer)])) {
      out.set(part, pos);
      pos += part.length;
    }
    return out;
  }

  /* قراءة بنية ZIP من الـcentral directory (يدعم تعليق EOCD، ويرفض
   * Zip64 والتشفير وتعدد الأقراص برسائل واضحة بدل نتائج غلط). */
  function readZipEntries(input, options) {
    const limits = resolveLimits(options);
    const bytes = toBytes(input);
    assertFileByteLimit(bytes.length, limits, 'ملف Excel');
    if (bytes.length < 22) throw new Error('الملف مش ZIP صالح (قصير جدًا)');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    const scanFrom = Math.max(0, bytes.length - 22 - 65535);
    for (let i = bytes.length - 22; i >= scanFrom; i--) {
      if (view.getUint32(i, true) === 0x06054b50 &&
          i + 22 + view.getUint16(i + 20, true) === bytes.length) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('الملف مش ZIP صالح (مش لاقي نهاية الأرشيف)');
    const disk = view.getUint16(eocd + 4, true);
    const cdDisk = view.getUint16(eocd + 6, true);
    const count = view.getUint16(eocd + 10, true);
    const cdSize = view.getUint32(eocd + 12, true);
    const cdOffset = view.getUint32(eocd + 16, true);
    if (disk !== 0 || cdDisk !== 0) throw new Error('ملفات ZIP متعددة الأقراص مش مدعومة');
    if (count === 0xFFFF || cdSize === 0xFFFFFFFF || cdOffset === 0xFFFFFFFF) {
      throw new Error('ملفات Zip64 مش مدعومة — احفظ الملف من Excel بصيغة XLSX عادية');
    }
    /* حدود قبل قراءة أي جزء أو فك ضغطه: عدد الأجزاء ومكان الدليل */
    if (count > limits.maxZipEntries) {
      throw importLimitError('الملف فيه أجزاء داخلية كتير جدًا (' + count +
        ') — الحد الأقصى ' + limits.maxZipEntries +
        '. ده مش ملف Excel عادي؛ احفظ البيانات من Excel بصيغة XLSX وحاول تاني');
    }
    if (cdOffset > eocd || cdSize > eocd - cdOffset) {
      throw new Error('بنية ZIP تالفة (central directory بره حدود الملف)');
    }
    const entries = [];
    let totalUncompressed = 0;
    let p = cdOffset;
    for (let i = 0; i < count; i++) {
      if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) {
        throw new Error('بنية ZIP تالفة (central directory)');
      }
      const flags = view.getUint16(p + 8, true);
      const method = view.getUint16(p + 10, true);
      const crc = view.getUint32(p + 16, true);
      const compSize = view.getUint32(p + 20, true);
      const size = view.getUint32(p + 24, true);
      const nameLen = view.getUint16(p + 28, true);
      const extraLen = view.getUint16(p + 30, true);
      const commentLen = view.getUint16(p + 32, true);
      const localOffset = view.getUint32(p + 42, true);
      if (compSize === 0xFFFFFFFF || size === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) {
        throw new Error('ملفات Zip64 مش مدعومة — احفظ الملف من Excel بصيغة XLSX عادية');
      }
      if (flags & 0x0001) throw new Error('الملف محمي بكلمة سر — شيل الحماية واحفظه من جديد');
      if (nameLen > 1024 || p + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
        throw new Error('بنية ZIP تالفة (central directory)');
      }
      const name = decodeText(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
      /* أحجام معلنة قبل inflate: رفض zip bomb من غير فك أي بايت */
      if (size > limits.maxZipEntryBytes) {
        throw importLimitError('جزء «' + shortText(name) + '» داخل الملف حجمه بعد فك الضغط ' +
          mbLabel(size) + ' — الحد الأقصى ' + mbLabel(limits.maxZipEntryBytes) +
          '. الملف مرفوض حمايةً من ملفات مضغوطة ضارة أو تالفة (zip bomb)');
      }
      totalUncompressed += size;
      if (totalUncompressed > limits.maxZipTotalBytes) {
        throw importLimitError('حجم الملف الكلي بعد فك الضغط أكبر من الحد الأقصى (' +
          mbLabel(limits.maxZipTotalBytes) +
          ') — الملف مرفوض حمايةً من ملفات مضغوطة ضارة أو تالفة (zip bomb). قسّم البيانات على ملفات أصغر');
      }
      if (size > 1024 * 1024 && size > Math.max(1, compSize) * limits.maxZipCompressionRatio) {
        throw importLimitError('نسبة ضغط جزء «' + shortText(name) +
          '» داخل الملف مش طبيعية لملف Excel — الملف مرفوض حمايةً من ملفات مضغوطة ضارة أو تالفة (zip bomb)');
      }
      if (method === 0 && compSize !== size) {
        throw new Error('بنية ZIP تالفة (حجم جزء غير مضغوط مش مطابق): ' + shortText(name));
      }
      // موضع البيانات من الـlocal header (أطوال الاسم/الإضافي قد تختلف)
      if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
        throw new Error('بنية ZIP تالفة (local header): ' + name);
      }
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > bytes.length) throw new Error('بنية ZIP تالفة (بيانات ناقصة): ' + shortText(name));
      /* لو الـlocal header معلن أحجامًا (مش data descriptor) لازم تطابق الدليل */
      if (!(flags & 0x0008)) {
        const lComp = view.getUint32(localOffset + 18, true);
        const lSize = view.getUint32(localOffset + 22, true);
        if ((lComp && lComp !== compSize) || (lSize && lSize !== size)) {
          throw new Error('بنية ZIP تالفة (أحجام معلنة متعارضة): ' + shortText(name));
        }
      }
      entries.push({
        name, method, crc, size,
        compressed: bytes.subarray(dataStart, dataStart + compSize)
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  function nodeZlib() {
    try {
      if (typeof require === 'function') return require('zlib');
    } catch (e) { /* مش Node */ }
    return null;
  }

  function verifyEntry(entry, data) {
    if (data.length !== entry.size) throw new Error('حجم الملف بعد فك الضغط مش مطابق: ' + entry.name);
    if (crc32(data) !== entry.crc) throw new Error('الملف تالف (CRC مش مطابق): ' + entry.name);
    return data;
  }

  /**
   * unzipStore(bytes) -> [{ name, data: Uint8Array }]  (متزامن)
   * يفك stored دائمًا، وdeflate في Node عبر zlib إن توفر.
   * في متصفح بدون zlib يرمي خطأ واضح لملفات deflate — استخدم unzip/parseXlsx.
   */
  function unzipStore(input, options) {
    const zlib = nodeZlib();
    return readZipEntries(input, options)
      .filter(e => !e.name.endsWith('/'))
      .map((entry) => {
        if (entry.method === 0) return { name: entry.name, data: verifyEntry(entry, new Uint8Array(entry.compressed)) };
        if (entry.method === 8) {
          if (!zlib || typeof zlib.inflateRawSync !== 'function') {
            throw new Error('الملف مضغوط (deflate) وفك الضغط المتزامن مش متاح هنا — استخدم unzip أو parseXlsx');
          }
          return { name: entry.name, data: verifyEntry(entry, inflateRawSyncCapped(zlib, entry)) };
        }
        throw new Error('طريقة ضغط ZIP مش مدعومة (' + entry.method + '): ' + entry.name);
      });
  }

  /* فك deflate بسقف صارم = الحجم المعلن + 1، فلو الحجم المعلن كاذب
   * والبيانات بتتمدد أكتر، الفك يقف عند السقف بدل ما يملأ الذاكرة. */
  function inflateRawSyncCapped(zlib, entry) {
    try {
      return new Uint8Array(zlib.inflateRawSync(entry.compressed,
        { maxOutputLength: entry.size + 1 }));
    } catch (e) {
      if (e && (e.code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength|too large/i.test(str(e.message)))) {
        throw importLimitError('جزء «' + shortText(entry.name) +
          '» بيتمدد بعد فك الضغط أكتر من حجمه المعلن — الملف مرفوض حمايةً من ملفات مضغوطة ضارة أو تالفة (zip bomb)');
      }
      throw new Error('فك ضغط جزء «' + shortText(entry.name) + '» فشل — الملف تالف');
    }
  }
  async function inflateRawAsync(entry) {
    const compressed = entry.compressed;
    const zlib = nodeZlib();
    if (zlib && typeof zlib.inflateRawSync === 'function') {
      return inflateRawSyncCapped(zlib, entry);
    }
    if (typeof DecompressionStream !== 'undefined' && typeof Blob !== 'undefined' &&
        typeof Response !== 'undefined') {
      const stream = new Blob([compressed]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      const cap = entry.size + 1;
      if (stream && typeof stream.getReader === 'function') {
        const reader = stream.getReader();
        const chunks = [];
        let total = 0;
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          total += part.value.length;
          if (total > cap) {
            try { await reader.cancel(); } catch (e) { /* تجاهل */ }
            throw importLimitError('جزء «' + shortText(entry.name) +
              '» بيتمدد بعد فك الضغط أكتر من حجمه المعلن — الملف مرفوض حمايةً من ملفات مضغوطة ضارة أو تالفة (zip bomb)');
          }
          chunks.push(part.value);
        }
        const out = new Uint8Array(total);
        let pos = 0;
        for (const c of chunks) { out.set(c, pos); pos += c.length; }
        return out;
      }
      const buf = new Uint8Array(await new Response(stream).arrayBuffer());
      if (buf.length > cap) {
        throw importLimitError('جزء «' + shortText(entry.name) +
          '» بيتمدد بعد فك الضغط أكتر من حجمه المعلن — الملف مرفوض (zip bomb)');
      }
      return buf;
    }
    throw new Error('المتصفح ده مش بيدعم فك ضغط deflate — جرّب متصفح أحدث أو احفظ الملف CSV');
  }

  /** unzip(bytes) -> Promise<[{ name, data }]> — يدعم stored وdeflate. */
  async function unzip(input, options) {
    const out = [];
    for (const entry of readZipEntries(input, options)) {
      if (entry.name.endsWith('/')) continue;
      if (entry.method === 0) {
        out.push({ name: entry.name, data: verifyEntry(entry, new Uint8Array(entry.compressed)) });
      } else if (entry.method === 8) {
        out.push({ name: entry.name, data: verifyEntry(entry, await inflateRawAsync(entry)) });
      } else {
        throw new Error('طريقة ضغط ZIP مش مدعومة (' + entry.method + '): ' + entry.name);
      }
    }
    return out;
  }

  /* ================= XLSX: كتابة ================= */

  const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function xmlEscape(s) {
    return str(s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }
  function xmlUnescape(s) {
    return str(s)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
        const n = parseInt(h, 16);
        return n <= 0x10FFFF ? String.fromCodePoint(n) : '\uFFFD';
      })
      .replace(/&#(\d+);/g, (_, d) => {
        const n = parseInt(d, 10);
        return n <= 0x10FFFF ? String.fromCodePoint(n) : '\uFFFD';
      })
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  }

  /** تنظيف اسم شيت Excel: حذف []:*?/\ وقص 31 حرفًا. */
  function sanitizeSheetName(name, fallback) {
    let n = str(name).replace(/[\[\]:*?\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
    n = n.replace(/^'+|'+$/g, '').trim();
    if (!n) n = fallback || 'Sheet';
    if (n.length > 31) n = n.slice(0, 31).trim();
    return n || 'Sheet';
  }
  function uniqueSheetNames(sheets) {
    const used = new Set();
    return sheets.map((sheet, i) => {
      let name = sanitizeSheetName(sheet && sheet.name, 'Sheet' + (i + 1));
      if (used.has(name.toLowerCase())) {
        let k = 2;
        let candidate;
        do {
          const suffix = ' (' + k + ')';
          candidate = name.slice(0, 31 - suffix.length).trim() + suffix;
          k++;
        } while (used.has(candidate.toLowerCase()));
        name = candidate;
      }
      used.add(name.toLowerCase());
      return name;
    });
  }

  function colLetters(colIndex) { // 0-based
    let n = colIndex + 1;
    let s = '';
    while (n > 0) {
      const r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }
  function colIndexFromLetters(letters) {
    let n = 0;
    for (const ch of str(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  /* حماية حقن الصيغ: نص يبدأ بـ = + - @ (بعد مسافات) يسبقه ' فيبقى نصًا.
   * الأرقام الحقيقية (ومنها السالبة) لا تتأثر لأنها خلايا رقمية. */
  function guardFormulaText(s) {
    return /^[\s\t]*[=+\-@]/.test(s) ? "'" + s : s;
  }

  /* تاريخ Excel التسلسلي من مكونات التاريخ المحلية (بدون إزاحة منطقة زمنية) */
  function dateToExcelSerial(d) {
    const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(),
      d.getHours(), d.getMinutes(), d.getSeconds());
    return (utc - Date.UTC(1899, 11, 30)) / 86400000;
  }
  function excelSerialToIso(serial) {
    const ms = Date.UTC(1899, 11, 30) + Math.round(serial * 86400000);
    const d = new Date(ms);
    const date = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') +
      '-' + String(d.getUTCDate()).padStart(2, '0');
    const frac = Math.abs(serial - Math.round(serial));
    if (frac < 1e-9) return date;
    return date + 'T' + String(d.getUTCHours()).padStart(2, '0') + ':' +
      String(d.getUTCMinutes()).padStart(2, '0') + ':' +
      String(d.getUTCSeconds()).padStart(2, '0');
  }

  // فهارس أنماط styles.xml أدناه
  const XF = { DEFAULT: 0, HEADER: 1, INT: 2, DECIMAL: 3, DATE: 4, BOLD: 5, BOLD_DECIMAL: 6, BOLD_INT: 7 };

  function stylesXml() {
    return XML_DECL +
      '<styleSheet xmlns="' + NS_MAIN + '">' +
      '<numFmts count="3">' +
      '<numFmt numFmtId="164" formatCode="#,##0"/>' +
      '<numFmt numFmtId="165" formatCode="#,##0.00"/>' +
      '<numFmt numFmtId="166" formatCode="yyyy-mm-dd"/>' +
      '</numFmts>' +
      '<fonts count="3">' +
      '<font><sz val="11"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
      '</fonts>' +
      '<fills count="3">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/><bgColor rgb="FF1F3864"/></patternFill></fill>' +
      '</fills>' +
      '<borders count="2">' +
      '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left style="thin"><color rgb="FFB4C6E7"/></left>' +
      '<right style="thin"><color rgb="FFB4C6E7"/></right>' +
      '<top style="thin"><color rgb="FFB4C6E7"/></top>' +
      '<bottom style="thin"><color rgb="FFB4C6E7"/></bottom><diagonal/></border>' +
      '</borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="8">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">' +
      '<alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>' +
      '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>' +
      '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>' +
      '<xf numFmtId="0" fontId="2" fillId="0" borderId="1" applyFont="1" applyBorder="1"/>' +
      '<xf numFmtId="165" fontId="2" fillId="0" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
      '<xf numFmtId="164" fontId="2" fillId="0" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
      '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';
  }

  /* خلية قد تكون قيمة بسيطة أو غلاف { value, format?, style? }
   * format: 'int' | 'money'/'decimal' | 'date' | 'text'
   * style: 'header' | 'bold' | 'total' */
  function unwrapCell(cell) {
    if (isObj(cell) && ('value' in cell || 'v' in cell) &&
        ('format' in cell || 'style' in cell || 'type' in cell || 'value' in cell)) {
      return {
        value: 'value' in cell ? cell.value : cell.v,
        format: cell.format || cell.type || '',
        style: cell.style || ''
      };
    }
    return { value: cell, format: '', style: '' };
  }

  function cellXml(cell, ref, isHeader) {
    const { value, format, style } = unwrapCell(cell);
    let xf = XF.DEFAULT;
    if (isHeader || style === 'header') xf = XF.HEADER;
    else if (style === 'bold' || style === 'total') xf = XF.BOLD;

    if (value == null || value === '') {
      return xf !== XF.DEFAULT ? '<c r="' + ref + '" s="' + xf + '"/>' : '';
    }
    if (value instanceof Date) {
      if (isNaN(value.getTime())) return '';
      return '<c r="' + ref + '" s="' + XF.DATE + '"><v>' + dateToExcelSerial(value) + '</v></c>';
    }
    if (typeof value === 'boolean') {
      return '<c r="' + ref + '" s="' + xf + '" t="b"><v>' + (value ? 1 : 0) + '</v></c>';
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return '';
      if (!isHeader && style !== 'header') {
        if (format === 'int') xf = (style === 'bold' || style === 'total') ? XF.BOLD_INT : XF.INT;
        else if (format === 'money' || format === 'decimal') xf = (style === 'bold' || style === 'total') ? XF.BOLD_DECIMAL : XF.DECIMAL;
        else if (format === 'date') xf = XF.DATE;
        else if (style === 'bold' || style === 'total') xf = Number.isInteger(value) ? XF.BOLD_INT : XF.BOLD_DECIMAL;
        else xf = Number.isInteger(value) ? XF.INT : XF.DECIMAL;
      }
      return '<c r="' + ref + '" s="' + xf + '"><v>' + value + '</v></c>';
    }
    const text = guardFormulaText(str(value));
    const preserve = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : '';
    return '<c r="' + ref + '" s="' + xf + '" t="inlineStr"><is><t' + preserve + '>' +
      xmlEscape(text) + '</t></is></c>';
  }

  function estimateWidths(rows, maxCols, given) {
    const widths = [];
    for (let c = 0; c < maxCols; c++) {
      if (given && Number(given[c]) > 0) {
        widths.push(Math.min(80, Math.max(2, Number(given[c]))));
        continue;
      }
      let max = 10;
      const scan = Math.min(rows.length, 300);
      for (let r = 0; r < scan; r++) {
        const { value } = unwrapCell(arr(rows[r])[c]);
        if (value == null) continue;
        const len = value instanceof Date ? 12 : str(value).length;
        if (len > max) max = len;
      }
      widths.push(Math.min(44, Math.max(11, max + 2)));
    }
    return widths;
  }

  function sheetXml(sheet) {
    const rows = arr(sheet.rows).map(r => arr(r));
    const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const rtl = sheet.rtl !== false; // العربي افتراضيًا
    const freeze = sheet.freezeTopRow !== false && rows.length > 1;
    const autoFilter = sheet.autoFilter !== false && rows.length > 0 && maxCols > 0;
    const headerRow = sheet.headerRow !== false;

    let xml = XML_DECL + '<worksheet xmlns="' + NS_MAIN + '" xmlns:r="' + NS_R + '">';
    if (maxCols > 0 && rows.length > 0) {
      xml += '<dimension ref="A1:' + colLetters(maxCols - 1) + rows.length + '"/>';
    }
    xml += '<sheetViews><sheetView workbookViewId="0"' + (rtl ? ' rightToLeft="1"' : '') + '>';
    if (freeze) {
      xml += '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
        '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>';
    }
    xml += '</sheetView></sheetViews>';
    xml += '<sheetFormatPr defaultRowHeight="15"/>';
    if (maxCols > 0) {
      const widths = estimateWidths(rows, maxCols, sheet.widths);
      xml += '<cols>' + widths.map((w, i) =>
        '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'
      ).join('') + '</cols>';
    }
    xml += '<sheetData>';
    rows.forEach((row, r) => {
      const ht = r === 0 && headerRow ? ' ht="22" customHeight="1"' : '';
      let cells = '';
      for (let c = 0; c < row.length; c++) {
        cells += cellXml(row[c], colLetters(c) + (r + 1), r === 0 && headerRow);
      }
      xml += '<row r="' + (r + 1) + '"' + ht + '>' + cells + '</row>';
    });
    xml += '</sheetData>';
    if (autoFilter) {
      xml += '<autoFilter ref="A1:' + colLetters(maxCols - 1) + rows.length + '"/>';
    }
    xml += '</worksheet>';
    return xml;
  }

  /**
   * makeXlsx(sheets, options?) -> Uint8Array (XLSX/OOXML حقيقي)
   * sheets: [{ name, rows: [[cell,...]], widths?, rtl? (افتراضي true),
   *            freezeTopRow?, autoFilter?, headerRow? }]
   * الخلية: رقم (يبقى رقميًا) | نص (inlineStr مع حماية صيغ) | Date |
   * boolean | null | { value, format, style }.
   * الصف الأول عنوان: bold بخلفية كحلية، تجميد، وفلتر تلقائي.
   * options: { creator?, title?, date? } لبيانات المستند وتاريخ ZIP.
   */
  function makeXlsx(sheets, options) {
    const opts = options || {};
    const list = arr(sheets).length ? arr(sheets) : [{ name: 'Sheet1', rows: [] }];
    const names = uniqueSheetNames(list);
    const nowIso = new Date().toISOString();

    const contentTypes = XML_DECL +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      list.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) +
        '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>';

    const rootRels = XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="' + NS_R + '/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="' + NS_R + '/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>';

    const workbook = XML_DECL +
      '<workbook xmlns="' + NS_MAIN + '" xmlns:r="' + NS_R + '">' +
      '<workbookPr/><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="16000" windowHeight="9000"/></bookViews>' +
      '<sheets>' + names.map((name, i) =>
        '<sheet name="' + xmlEscape(name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'
      ).join('') + '</sheets></workbook>';

    const workbookRels = XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      list.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + NS_R +
        '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
      '<Relationship Id="rId' + (list.length + 1) + '" Type="' + NS_R + '/styles" Target="styles.xml"/>' +
      '</Relationships>';

    const core = XML_DECL +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + xmlEscape(opts.title || 'تصدير برنامج المقاولات') + '</dc:title>' +
      '<dc:creator>' + xmlEscape(opts.creator || 'Construction ERP') + '</dc:creator>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + nowIso + '</dcterms:created>' +
      '<dcterms:modified xsi:type="dcterms:W3CDTF">' + nowIso + '</dcterms:modified>' +
      '</cp:coreProperties>';

    const app = XML_DECL +
      '<Properties xmlns="' + NS_R.replace('/relationships', '') +
      '/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      '<Application>Construction ERP</Application></Properties>';

    const files = [
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'docProps/core.xml', data: core },
      { name: 'docProps/app.xml', data: app },
      { name: 'xl/workbook.xml', data: workbook },
      { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
      { name: 'xl/styles.xml', data: stylesXml() }
    ];
    list.forEach((sheet, i) => {
      files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: sheetXml(sheet || {}) });
    });
    return zipStore(files, { date: opts.date });
  }

  /* ================= XLSX: قراءة ================= */

  function xmlAttrs(tagAttrs) {
    const attrs = {};
    const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(tagAttrs))) attrs[m[1]] = xmlUnescape(m[2] != null ? m[2] : m[3]);
    return attrs;
  }
  function allTextNodes(xml) {
    // كل <t>...</t> بالترتيب (نصوص غنية rich text في sharedStrings/inlineStr)
    const parts = [];
    const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g;
    let m;
    while ((m = re.exec(xml))) parts.push(xmlUnescape(m[1] || ''));
    return parts.join('');
  }

  const BUILTIN_DATE_FORMATS = new Set(
    [14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
     45, 46, 47, 50, 57]);
  function isDateFormatCode(code) {
    if (!code) return false;
    const cleaned = str(code).replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '')
      .replace(/\\(.)/g, '$1').toLowerCase();
    const hasY = /y{2,4}/.test(cleaned);
    const hasD = /d{1,4}/.test(cleaned);
    const hasM = /m{1,5}/.test(cleaned);
    const hasH = /h{1,2}/.test(cleaned);
    return (hasY && (hasM || hasD)) || (hasD && hasM) || (hasH && hasM);
  }
  /* مجموعة فهارس cellXfs التي تنسيقها تاريخ — لتحويل الرقم التسلسلي لنص ISO */
  function dateStyleIndexes(stylesXmlText) {
    const dateXfs = new Set();
    if (!stylesXmlText) return dateXfs;
    const custom = {};
    let m;
    const numFmtRe = /<numFmt\b([^>]*?)\/>/g;
    while ((m = numFmtRe.exec(stylesXmlText))) {
      const a = xmlAttrs(m[1]);
      if (a.numFmtId != null) custom[a.numFmtId] = a.formatCode || '';
    }
    const xfsMatch = stylesXmlText.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
    if (!xfsMatch) return dateXfs;
    const xfRe = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
    let idx = 0;
    while ((m = xfRe.exec(xfsMatch[1]))) {
      const a = xmlAttrs(m[1]);
      const fmtId = parseInt(a.numFmtId, 10);
      if (BUILTIN_DATE_FORMATS.has(fmtId) || isDateFormatCode(custom[fmtId])) dateXfs.add(idx);
      idx++;
    }
    return dateXfs;
  }

  function parseSheetXml(xml, sharedStrings, dateXfs, limits, cellBudget) {
    const lim = limits || IMPORT_LIMITS;
    const budget = cellBudget || { total: 0 };
    let sheetCells = 0;
    const rowsByNumber = new Map();
    let maxRow = 0;
    let nextRowNumber = 1;
    const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
    let rm;
    while ((rm = rowRe.exec(xml))) {
      const rowAttrs = xmlAttrs(rm[1]);
      const rowNumber = parseInt(rowAttrs.r, 10) || nextRowNumber;
      /* صف برقم عملاق (r=1048576) يُرفض قبل تخصيص مصفوفة صفوف له */
      if (!Number.isInteger(rowNumber) || rowNumber < 1 || rowNumber > lim.maxRows) {
        throw importLimitError('الشيت فيه صف برقم ' + rowAttrs.r +
          ' — الحد الأقصى للاستيراد ' + lim.maxRows +
          ' صف. احذف الصفوف الفارغة/البعيدة في آخر الشيت أو قسّم الملف');
      }
      if (rowsByNumber.size >= lim.maxRows) {
        throw importLimitError('الشيت فيه أكتر من ' + lim.maxRows +
          ' صف — قسّم الملف على دفعات أصغر');
      }
      nextRowNumber = rowNumber + 1;
      const cells = [];
      let nextCol = 0;
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      while ((cm = cellRe.exec(rm[2] || ''))) {
        const a = xmlAttrs(cm[1]);
        const inner = cm[2] || '';
        const refMatch = str(a.r).match(/^([A-Za-z]{1,4})(\d{1,7})$/);
        const col = refMatch ? colIndexFromLetters(refMatch[1]) : nextCol;
        /* عمود عملاق يُرفض قبل ملء مصفوفة الصف بخلايا فارغة لحد عنده */
        if (!Number.isInteger(col) || col < 0 || col >= lim.maxColumns) {
          throw importLimitError('الشيت فيه عمود بعيد جدًا (' + shortText(a.r) +
            ') — الحد الأقصى للاستيراد ' + lim.maxColumns +
            ' عمود. احذف الأعمدة الفارغة/البعيدة أو قسّم الملف');
        }
        sheetCells++;
        budget.total++;
        if (sheetCells > lim.maxCellsPerSheet || budget.total > lim.maxTotalCells) {
          throw importLimitError('الشيت فيه خلايا أكتر من الحد الأقصى للاستيراد (' +
            lim.maxCellsPerSheet + ' خلية للشيت) — قسّم الملف على دفعات أصغر');
        }
        nextCol = col + 1;
        let value = null;
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        const vText = vMatch ? xmlUnescape(vMatch[1]) : null;
        const t = a.t || 'n';
        if (t === 'inlineStr') {
          value = allTextNodes(inner);
        } else if (t === 's') {
          const idx = parseInt(vText, 10);
          value = Number.isInteger(idx) && sharedStrings[idx] != null ? sharedStrings[idx] : '';
        } else if (t === 'str') {
          value = vText == null ? '' : vText; // قيمة صيغة نصية مخزنة
        } else if (t === 'b') {
          value = vText === '1' || /^true$/i.test(trim(vText));
        } else if (t === 'e') {
          value = vText == null ? null : vText; // خطأ Excel مثل #DIV/0! كنص
        } else if (vText != null && trim(vText) !== '') {
          const n = Number(vText);
          value = Number.isFinite(n) ? n : vText;
          // خلية رقمية بتنسيق تاريخ -> نص ISO (الصيغة لا تُنفذ، قيمتها المخزنة فقط)
          const styleIdx = parseInt(a.s, 10);
          if (typeof value === 'number' && Number.isInteger(styleIdx) && dateXfs.has(styleIdx)) {
            value = excelSerialToIso(value);
          }
        }
        if (typeof value === 'string' && value.length > lim.maxCellTextLength) {
          throw importLimitError('فيه نص طويل جدًا في خلية ' + shortText(a.r) + ' (' +
            value.length + ' حرف) — الحد الأقصى للنص في خلية واحدة ' +
            lim.maxCellTextLength + ' حرف');
        }
        // صيغة بدون قيمة مخزنة (<f> فقط) تبقى null — لا ننفذ صيغًا أبدًا
        while (cells.length < col) cells.push(null);
        cells[col] = value;
      }
      rowsByNumber.set(rowNumber, cells);
      if (rowNumber > maxRow) maxRow = rowNumber;
    }
    const rows = [];
    for (let r = 1; r <= maxRow; r++) rows.push(rowsByNumber.get(r) || []);
    while (rows.length && rows[rows.length - 1].every(v => v == null || v === '')) rows.pop();
    return rows;
  }

  function normalizeZipPath(path) {
    const parts = [];
    for (const part of str(path).replace(/\\/g, '/').split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') parts.pop();
      else parts.push(part);
    }
    return parts.join('/');
  }

  /**
   * parseXlsx(bytes) -> Promise<[{ name, rows }]>
   * كل الشيتات بترتيب المصنف. القيم: رقم | نص | boolean | null (فارغ).
   * يدعم inlineStr وsharedStrings والقيمة المخزنة للصيغ (بدون تنفيذها)
   * والخلايا الفارغة/المتناثرة ومراجع الأعمدة، وخلايا التاريخ ترجع
   * نص ISO (YYYY-MM-DD). الصفوف الفارغة في المنتصف تبقى [] حفاظًا على
   * أرقام الصفوف الأصلية. يدعم stored وdeflate (ملفات Excel الحقيقية).
   */
  async function parseXlsx(input, options) {
    const limits = resolveLimits(options);
    const files = await unzip(input, { limits });
    const byName = new Map(files.map(f => [normalizeZipPath(f.name), f]));
    const textOf = (path) => {
      const f = byName.get(normalizeZipPath(path));
      return f ? decodeText(f.data) : null;
    };
    const workbookXml = textOf('xl/workbook.xml');
    if (!workbookXml) throw new Error('الملف مش XLSX صالح (مش لاقي xl/workbook.xml)');

    let sharedStrings = [];
    const ssXml = textOf('xl/sharedStrings.xml');
    if (ssXml) {
      const siRe = /<si>([\s\S]*?)<\/si>|<si\/>/g;
      let m;
      while ((m = siRe.exec(ssXml))) {
        if (sharedStrings.length >= limits.maxSharedStrings) {
          throw importLimitError('الملف فيه نصوص مشتركة أكتر من الحد الأقصى (' +
            limits.maxSharedStrings + ') — قسّم الملف على دفعات أصغر');
        }
        const text = allTextNodes(m[1] || '');
        if (text.length > limits.maxCellTextLength) {
          throw importLimitError('فيه نص طويل جدًا داخل الملف (' + text.length +
            ' حرف) — الحد الأقصى للنص في خلية واحدة ' + limits.maxCellTextLength + ' حرف');
        }
        sharedStrings.push(text);
      }
    }
    const dateXfs = dateStyleIndexes(textOf('xl/styles.xml'));

    const relTargets = {};
    const relsXml = textOf('xl/_rels/workbook.xml.rels');
    if (relsXml) {
      const relRe = /<Relationship\b([^>]*?)\/>/g;
      let m;
      while ((m = relRe.exec(relsXml))) {
        const a = xmlAttrs(m[1]);
        if (a.Id && a.Target) relTargets[a.Id] = a.Target;
      }
    }

    const sheetDefs = [];
    const sheetRe = /<sheet\b([^>]*?)\/>/g;
    let sm;
    while ((sm = sheetRe.exec(workbookXml))) {
      const a = xmlAttrs(sm[1]);
      const rid = a['r:id'] || a['r:Id'] || '';
      let target = relTargets[rid] || '';
      if (target.startsWith('/')) target = target.slice(1);
      else if (target) target = 'xl/' + target;
      sheetDefs.push({ name: a.name || ('Sheet' + (sheetDefs.length + 1)), path: normalizeZipPath(target) });
    }
    if (!sheetDefs.length) {
      // بديل: أي ملفات شيتات موجودة فعليًا
      [...byName.keys()].filter(p => /^xl\/worksheets\/[^/]+\.xml$/.test(p)).sort()
        .forEach((p, i) => sheetDefs.push({ name: 'Sheet' + (i + 1), path: p }));
    }
    if (!sheetDefs.length) throw new Error('الملف مش XLSX صالح (مفيش شيتات)');
    if (sheetDefs.length > limits.maxSheets) {
      throw importLimitError('المصنف فيه ' + sheetDefs.length + ' شيت — الحد الأقصى للاستيراد ' +
        limits.maxSheets + ' شيت. احذف الشيتات الزيادة أو قسّم الملف');
    }

    const cellBudget = { total: 0 };
    return sheetDefs.map((def) => {
      const xml = textOf(def.path);
      if (xml == null) throw new Error('شيت «' + shortText(def.name) + '» مش موجود داخل الملف');
      return { name: def.name, rows: parseSheetXml(xml, sharedStrings, dateXfs, limits, cellBudget) };
    });
  }

  /* ================= CSV ================= */

  /**
   * makeCsv(rows, options?) -> نص CSV
   * options: { delimiter=',' , bom=false, eol='\r\n', guardFormulas=true }
   * بدون BOM افتراضيًا (داخليًا أنضف)؛ مرّر bom:true لملف يفتحه Excel
   * بالعربي صح. النصوص التي تبدأ = + - @ تُحمى بـ' ضد حقن الصيغ.
   */
  function makeCsv(rows, options) {
    const opts = options || {};
    const delimiter = opts.delimiter || ',';
    const eol = opts.eol || '\r\n';
    const guard = opts.guardFormulas !== false;
    const lines = arr(rows).map((row) => arr(row).map((cell) => {
      const { value } = unwrapCell(cell);
      let text;
      if (value == null) text = '';
      else if (value instanceof Date) text = isNaN(value.getTime()) ? '' : localDateStr(value);
      else if (typeof value === 'boolean') text = value ? 'true' : 'false';
      else if (typeof value === 'number') text = Number.isFinite(value) ? String(value) : '';
      else text = guard ? guardFormulaText(str(value)) : str(value);
      const needsQuote = text.includes(delimiter) || text.includes('"') ||
        text.includes('\n') || text.includes('\r') || /^\s|\s$/.test(text);
      return needsQuote ? '"' + text.replace(/"/g, '""') + '"' : text;
    }).join(delimiter));
    return (opts.bom ? '\uFEFF' : '') + lines.join(eol) + (lines.length ? eol : '');
  }

  function detectCsvDelimiter(text) {
    const firstLine = str(text).split(/\r\n|\r|\n/).find(l => l.trim() !== '') || '';
    let best = ',';
    let bestCount = -1;
    for (const d of [',', ';', '\t']) {
      let count = 0;
      let inQuotes = false;
      for (let i = 0; i < firstLine.length; i++) {
        const ch = firstLine[i];
        if (ch === '"') {
          if (inQuotes && firstLine[i + 1] === '"') i++;
          else inQuotes = !inQuotes;
        } else if (ch === d && !inQuotes) count++;
      }
      if (count > bestCount) { bestCount = count; best = d; }
    }
    return best;
  }

  /**
   * parseCsv(text, options?) -> [[string,...]]
   * يدعم BOM والاقتباس ("" للهروب) وأسطر CRLF/LF/CR وأسطر داخل الاقتباس،
   * ويكتشف الفاصل , أو ; أو tab من أول سطر (options.delimiter لتثبيته).
   * كل القيم نصوص — التحويل الرقمي مسؤولية المستدعي/خطة الاستيراد.
   */
  function parseCsv(text, options) {
    const opts = options || {};
    const limits = resolveLimits(opts);
    let s;
    if (text instanceof Uint8Array || text instanceof ArrayBuffer || ArrayBuffer.isView(text)) {
      const bytes = toBytes(text);
      assertFileByteLimit(bytes.length, limits, 'ملف CSV');
      s = decodeText(bytes);
    } else {
      s = str(text);
      /* حد الحجم قبل أي تحليل (طول UTF-8 بتوقف مبكر) */
      assertFileByteLimit(utf8LengthUpTo(s, limits.maxFileBytes), limits, 'ملف CSV');
    }
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    const delimiter = opts.delimiter || detectCsvDelimiter(s);
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    let fieldQuoted = false;
    let totalCells = 0;
    let i = 0;
    const pushChar = (ch) => {
      if (field.length >= limits.maxCellTextLength) {
        throw importLimitError('فيه نص طويل جدًا في الصف ' + (rows.length + 1) +
          ' من ملف CSV — الحد الأقصى للنص في خلية واحدة ' +
          limits.maxCellTextLength + ' حرف');
      }
      field += ch;
    };
    const endField = () => {
      if (row.length >= limits.maxColumns) {
        throw importLimitError('الصف ' + (rows.length + 1) + ' في ملف CSV فيه أعمدة أكتر من الحد الأقصى (' +
          limits.maxColumns + ' عمود) — احذف الأعمدة الزيادة أو قسّم الملف');
      }
      totalCells++;
      if (totalCells > limits.maxCellsPerSheet) {
        throw importLimitError('ملف CSV فيه خلايا أكتر من الحد الأقصى (' +
          limits.maxCellsPerSheet + ' خلية) — قسّم الملف على دفعات أصغر');
      }
      row.push(field); field = ''; fieldQuoted = false;
    };
    const endRow = () => {
      endField();
      if (rows.length >= limits.maxRows) {
        throw importLimitError('ملف CSV فيه أكتر من ' + limits.maxRows +
          ' صف — قسّم الملف على دفعات أصغر');
      }
      rows.push(row); row = [];
    };
    while (i < s.length) {
      const ch = s[i];
      if (inQuotes) {
        if (ch === '"') {
          if (s[i + 1] === '"') { pushChar('"'); i += 2; }
          else { inQuotes = false; i++; }
        } else { pushChar(ch); i++; }
        continue;
      }
      if (ch === '"' && field === '' && !fieldQuoted) { inQuotes = true; fieldQuoted = true; i++; }
      else if (ch === delimiter) { endField(); i++; }
      else if (ch === '\r') { endRow(); i += s[i + 1] === '\n' ? 2 : 1; }
      else if (ch === '\n') { endRow(); i++; }
      else { pushChar(ch); i++; }
    }
    if (inQuotes) throw new Error('ملف CSV تالف: علامة اقتباس مش مقفولة');
    if (field !== '' || row.length || fieldQuoted) endRow();
    // سطر أخير فارغ من نهاية الملف لا يتحول لصف بيانات
    while (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
    return rows;
  }

  /* ================= تطبيع عربي/إنجليزي وأرقام ================= */

  const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  const EASTERN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
  function latinDigits(s) {
    return str(s)
      .replace(/[٠-٩]/g, d => String(ARABIC_DIGITS.indexOf(d)))
      .replace(/[۰-۹]/g, d => String(EASTERN_DIGITS.indexOf(d)));
  }

  /**
   * normalizeHeader(s): توحيد للمطابقة — همزات (إأآ->ا، ؤ->و، ئ->ي)،
   * ة->ه، ى->ي، حذف تشكيل وتطويل، أرقام عربية للاتينية، إنجليزي lower،
   * والرموز/المسافات المتعددة تتوحد لمسافة واحدة.
   */
  function normalizeHeader(s) {
    return latinDigits(str(s).slice(0, 1000)).toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')       // تشكيل + تطويل
      .replace(/[إأآٱ]/g, 'ا')
      .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  const normalizeName = normalizeHeader;

  /** normalizePhone(s): صيغة موحدة للمطابقة (+20/0020 -> 0...). */
  function normalizePhone(s) {
    let p = latinDigits(s).replace(/[\s\-().]/g, '');
    if (!p) return '';
    if (p.startsWith('+')) p = '+' + p.slice(1).replace(/\D/g, '');
    else p = p.replace(/\D/g, '');
    if (p.startsWith('0020')) p = '0' + p.slice(4);
    else if (p.startsWith('+20')) p = '0' + p.slice(3);
    else if (/^20\d{10}$/.test(p)) p = '0' + p.slice(2);
    else if (/^1[0125]\d{8}$/.test(p)) p = '0' + p; // موبايل مصري بدون صفر
    return p;
  }

  /**
   * parseNumber(value) -> number|null
   * يقبل أرقامًا عربية، فواصل آلاف (, أو ٬ أو مسافات)، فاصلة عشرية
   * (. أو ٫ أو ,)، عملة (جنيه/EGP/ج.م/$...)، %، وسالب بين قوسين.
   * «14%» ترجع 14 كما هي مكتوبة (بدون قسمة على 100).
   */
  function parseNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'boolean' || value == null) return null;
    if (typeof value === 'string' && value.length > 200) return null;
    let s = latinDigits(value).trim();
    if (!s) return null;
    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }
    s = s.replace(/جنيه|ج\.?\s?م\.?|EGP|LE|USD|EUR|SAR|AED|دولار|ريال|درهم|يورو|[$€£¥]/gi, '')
      .replace(/[%٪]/g, '')
      .replace(/[\s\u00A0\u202F']/g, '')
      .replace(/٬/g, ',').replace(/٫/g, '.')
      .replace(/−/g, '-');
    if (/^[+-]/.test(s)) { if (s[0] === '-') negative = true; s = s.slice(1); }
    if (!s || !/^[\d.,]+$/.test(s)) return null;
    const hasDot = s.includes('.');
    const hasComma = s.includes(',');
    if (hasDot && hasComma) {
      // آخر فاصل هو العشري والباقي آلاف: 1,234.56 أو 1.234,56
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (hasComma) {
      // 1,234 / 12,345,678 آلاف — غير كده فاصلة عشرية: 12,5
      s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
    } else if (hasDot && (s.match(/\./g) || []).length > 1) {
      s = s.replace(/\./g, ''); // 1.234.567 آلاف
    }
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? (negative ? -n : n) : null;
  }

  /** parseBoolean(value) -> true|false|null (نعم/لا، مؤرشف/نشط، 1/0...) */
  function parseBoolean(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : null;
    const s = normalizeHeader(value);
    if (!s) return null;
    // القيم هنا بعد normalizeHeader (ؤ->و، ة->ه...) فـ«مؤرشف» تصبح «مورشف»
    if (['نعم', 'ايوه', 'اه', 'yes', 'true', '1', 'x', 'مورشف', 'ارشيف',
      'archived', 'archive', 'غير نشط', 'موقوف'].includes(s)) return true;
    if (['لا', 'no', 'false', '0', 'نشط', 'active', 'شغال'].includes(s)) return false;
    return null;
  }

  /* ================= مخططات استيراد الجهات ================= */

  const FIELD_DEFS = {
    code: {
      key: 'code', label: 'الكود', labelEn: 'Code', type: 'text',
      aliases: ['كود', 'كود الجهة', 'code', 'id code']
    },
    name: {
      key: 'name', label: 'الاسم', labelEn: 'Name', type: 'text', required: true,
      aliases: ['الاسم', 'الاسم بالكامل', 'اسم الجهة', 'الجهة', 'الشركة',
        'name', 'full name', 'party']
    },
    phone: {
      key: 'phone', label: 'رقم الموبايل', labelEn: 'Phone', type: 'phone',
      aliases: ['الموبايل', 'رقم الموبايل', 'رقم التليفون', 'التليفون', 'الهاتف',
        'رقم الهاتف', 'الجوال', 'رقم الجوال', 'واتساب', 'رقم الواتساب',
        'phone', 'mobile', 'telephone', 'tel', 'whatsapp']
    },
    taxNo: {
      key: 'taxNo', label: 'الرقم الضريبي', labelEn: 'Tax No', type: 'text',
      aliases: ['البطاقة الضريبية', 'رقم البطاقة الضريبية', 'السجل الضريبي', 'tax number',
        'tax no', 'vat number', 'vat']
    },
    activity: {
      key: 'activity', label: 'النشاط', labelEn: 'Activity', type: 'text',
      aliases: ['مجال العمل', 'طبيعة العمل', 'التخصص', 'activity', 'business', 'trade']
    },
    jobTitle: {
      key: 'jobTitle', label: 'الوظيفة / المسمى', labelEn: 'Job Title', type: 'text',
      aliases: ['الوظيفة', 'المسمى الوظيفي', 'المسمى', 'المهنة', 'job', 'job title', 'title', 'position']
    },
    dailyWage: {
      key: 'dailyWage', label: 'اليومية (جنيه)', labelEn: 'Daily Wage', type: 'number',
      aliases: ['اليومية', 'الأجر اليومي', 'اجرة اليوم', 'أجرة اليوم', 'يومية العامل',
        'daily wage', 'wage', 'day rate']
    },
    openingBalance: {
      key: 'openingBalance', label: 'رصيد أول المدة (جنيه)', labelEn: 'Opening Balance', type: 'number',
      aliases: ['رصيد أول المدة', 'الرصيد الافتتاحي', 'رصيد افتتاحي', 'أول المدة',
        'سلف قديمة', 'عليه سلف قديمة', 'الرصيد', 'opening balance', 'opening', 'balance']
    },
    creditDays: {
      key: 'creditDays', label: 'مهلة السداد (يوم)', labelEn: 'Credit Days', type: 'number',
      aliases: ['مهلة السداد', 'أيام الائتمان', 'مدة الائتمان', 'مهلة الدفع',
        'credit days', 'payment terms days', 'terms']
    },
    projectCode: {
      key: 'projectCode', label: 'كود المشروع', labelEn: 'Project Code', type: 'text',
      aliases: ['كود المشروع المرتبط', 'project code']
    },
    projectName: {
      key: 'projectName', label: 'اسم المشروع', labelEn: 'Project Name', type: 'text',
      aliases: ['المشروع', 'المشروع المرتبط', 'project', 'project name', 'site']
    },
    notes: {
      key: 'notes', label: 'ملاحظات', labelEn: 'Notes', type: 'text',
      aliases: ['ملحوظات', 'بيان', 'وصف', 'notes', 'note', 'remarks', 'comment']
    },
    archived: {
      key: 'archived', label: 'مؤرشف؟', labelEn: 'Archived', type: 'boolean',
      aliases: ['مؤرشف', 'الأرشفة', 'الحالة', 'archived', 'archive', 'status', 'active']
    }
  };

  const PARTY_KIND_INFO = {
    client: { label: 'العملاء', singular: 'عميل', labelEn: 'Clients', codePrefix: 'CLI' },
    supplier: { label: 'الموردين', singular: 'مورد', labelEn: 'Suppliers', codePrefix: 'SUP' },
    contractor: { label: 'المقاولين', singular: 'مقاول', labelEn: 'Contractors', codePrefix: 'CON' },
    employee: { label: 'الموظفين والمهندسين', singular: 'موظف / مهندس', labelEn: 'Employees', codePrefix: 'EMP' },
    worker: { label: 'العمال', singular: 'عامل', labelEn: 'Workers', codePrefix: 'WRK' }
  };

  const KIND_FIELDS = {
    client: ['code', 'name', 'phone', 'taxNo', 'activity', 'openingBalance', 'creditDays', 'notes', 'archived'],
    supplier: ['code', 'name', 'phone', 'taxNo', 'activity', 'openingBalance', 'creditDays', 'notes', 'archived'],
    contractor: ['code', 'name', 'phone', 'taxNo', 'activity', 'openingBalance', 'creditDays', 'notes', 'archived'],
    employee: ['code', 'name', 'jobTitle', 'phone', 'openingBalance', 'projectCode', 'projectName', 'notes', 'archived'],
    worker: ['code', 'name', 'jobTitle', 'dailyWage', 'phone', 'openingBalance', 'projectCode', 'projectName', 'notes', 'archived']
  };

  function fieldsForKind(kind) {
    const info = PARTY_KIND_INFO[kind];
    return KIND_FIELDS[kind].map((key) => {
      const def = FIELD_DEFS[key];
      const field = Object.assign({}, def, { aliases: def.aliases.slice() });
      if (key === 'name') {
        field.label = 'اسم ال' + info.singular.replace(' / ', ' / ال');
        field.aliases = field.aliases.concat([
          'اسم ال' + info.singular, info.singular, info.label,
          kind === 'employee' ? 'اسم الموظف' : '', kind === 'employee' ? 'اسم المهندس' : ''
        ].filter(Boolean));
      }
      if (key === 'code') field.aliases = field.aliases.concat(['كود ال' + info.singular]);
      if (key === 'openingBalance' && (kind === 'employee' || kind === 'worker')) {
        field.label = 'عليه سلف / عهد قديمة (جنيه)';
      }
      return field;
    });
  }

  /**
   * IMPORT_TYPES: مخطط كل نوع جهة قابل للاستيراد.
   * { kind, label, singular, labelEn, sheetName, codePrefix,
   *   fields: [{ key, label, labelEn, type, required?, aliases }] }
   * الاسم وحده إجباري؛ الباقي اختياري. خطة الاستيراد تقبل أيضًا أي عمود
   * معروف آخر (مثل الرقم الضريبي للموظف) حتى لو مش في قالب النوع.
   */
  const IMPORT_TYPES = {};
  for (const kind of Object.keys(PARTY_KIND_INFO)) {
    const info = PARTY_KIND_INFO[kind];
    IMPORT_TYPES[kind] = {
      kind,
      label: info.label,
      singular: info.singular,
      labelEn: info.labelEn,
      sheetName: sanitizeSheetName('قالب ' + info.label),
      codePrefix: info.codePrefix,
      fields: fieldsForKind(kind)
    };
  }

  const TEMPLATE_EXAMPLES = {
    client: { code: '', name: 'مثال: شركة النور للتطوير (احذف هذا الصف قبل الاستيراد)', phone: '01012345678', taxNo: '123-456-789', activity: 'تطوير عقاري', openingBalance: 0, creditDays: 30, notes: '', archived: 'لا' },
    supplier: { code: '', name: 'مثال: مورد حديد التسليح (احذف هذا الصف قبل الاستيراد)', phone: '01112345678', taxNo: '123-456-789', activity: 'توريد حديد تسليح', openingBalance: 0, creditDays: 45, notes: '', archived: 'لا' },
    contractor: { code: '', name: 'مثال: مقاول أعمال الخرسانات (احذف هذا الصف قبل الاستيراد)', phone: '01212345678', taxNo: '', activity: 'خرسانات', openingBalance: 0, creditDays: 15, notes: '', archived: 'لا' },
    employee: { code: '', name: 'مثال: مهندس موقع (احذف هذا الصف قبل الاستيراد)', jobTitle: 'مهندس موقع', phone: '01012345678', openingBalance: 0, projectCode: '', projectName: '', notes: '', archived: 'لا' },
    worker: { code: '', name: 'مثال: عامل بناء (احذف هذا الصف قبل الاستيراد)', jobTitle: 'بنا', dailyWage: 350, phone: '01112345678', openingBalance: 0, projectCode: '', projectName: '', notes: '', archived: 'لا' }
  };

  /**
   * templateRows(kind, options?) -> صفوف قالب الاستيراد:
   * الصف الأول عناوين عربية، والثاني مثال توضيحي (options.example=false لحذفه).
   * الكود يترك فارغًا فيتولد تلقائيًا عند الاستيراد/الحفظ.
   */
  function templateRows(kind, options) {
    const type = IMPORT_TYPES[kind];
    if (!type) throw new Error('نوع جهة غير معروف: ' + kind);
    const rows = [type.fields.map(f => f.label)];
    if (!options || options.example !== false) {
      const example = TEMPLATE_EXAMPLES[kind] || {};
      rows.push(type.fields.map(f => (example[f.key] != null ? example[f.key] : '')));
    }
    return rows;
  }

  /** شيت قالب جاهز لـmakeXlsx */
  function templateSheet(kind, options) {
    const type = IMPORT_TYPES[kind];
    if (!type) throw new Error('نوع جهة غير معروف: ' + kind);
    return { name: type.sheetName, rows: templateRows(kind, options), rtl: true };
  }

  /* ================= خطة استيراد الجهات ================= */

  let importIdCounter = 0;
  function defaultImportId(kind) {
    importIdCounter++;
    return 'pty-import-' + Date.now().toString(36) + '-' + importIdCounter.toString(36) +
      '-' + Math.random().toString(36).slice(2, 8);
  }

  /* خريطة عنوان منظم -> مفتاح حقل، لكل الحقول المعروفة (مش قالب النوع بس) */
  function headerFieldMap(kind) {
    const map = new Map();
    const defs = [];
    // حقول النوع أولًا حتى تكسب أسماؤها الخاصة عند أي تعارض
    for (const f of IMPORT_TYPES[kind].fields) defs.push(f);
    for (const key of Object.keys(FIELD_DEFS)) {
      if (!defs.some(f => f.key === key)) defs.push(FIELD_DEFS[key]);
    }
    for (const def of defs) {
      const base = FIELD_DEFS[def.key] || {};
      const labels = [def.label, def.labelEn, def.key, base.label, base.labelEn]
        .concat(def.aliases || [], base.aliases || []);
      for (const label of labels) {
        const norm = normalizeHeader(label);
        if (norm && !map.has(norm)) map.set(norm, def.key);
      }
    }
    return map;
  }

  function isEmptyCell(v) {
    return v == null || (typeof v === 'string' && v.trim() === '');
  }
  function isEmptyRow(row) {
    if (Array.isArray(row)) return row.every(isEmptyCell);
    if (isObj(row)) return Object.values(row).every(isEmptyCell);
    return true;
  }
  function clonePlain(v) {
    return v == null ? v : JSON.parse(JSON.stringify(v));
  }

  /**
   * planPartyImport({ kind, rows, existingParties, projects,
   *                   duplicateMode, idFactory, hasHeader })
   * ------------------------------------------------------------------
   * يبني خطة استيراد ومعاينة بدون حفظ وبدون تعديل existingParties.
   * rows: مصفوفة صفوف (أول صف عناوين عربي/إنجليزي) كما ترجع من
   * parseXlsx/parseCsv، أو مصفوفة كائنات بمفاتيح عربية/إنجليزية.
   * hasHeader=false: الأعمدة بترتيب قالب النوع.
   * duplicateMode: 'skip' (افتراضي) يتجاهل المكرر، 'update' يدمج فوق
   * الموجود محافظًا على id/code/kind وبدون مسح حقول فارغة من الملف.
   * المطابقة داخل نفس النوع فقط: بالكود ثم الموبايل المنظف ثم الاسم
   * المنظف. التكرار داخل الملف نفسه يُكشف ويُتخطى دائمًا.
   * يرجع { ok, itemsToSave, preview, summary, errors, warnings }:
   *  ok تعني أن الخطة قابلة للتنفيذ (العناوين/النوع سليمة) حتى لو في
   *  صفوف خاطئة — راجع summary.errors. itemsToSave هي ما يُحفظ فعلًا.
   *  preview[i]: { rowNumber, status, name, code, phone, matchId,
   *    matchReason, errors, warnings, item }
   *    status: 'new'|'duplicate'|'update'|'error'
   *    matchReason: 'code'|'phone'|'name'|'file-code'|'file-phone'|'file-name'|null
   *  summary: { total, new, duplicates, updates, errors, skipped, emptyRows }
   */
  function planPartyImport(input) {
    const opts = input || {};
    const kind = opts.kind;
    const duplicateMode = opts.duplicateMode === 'update' ? 'update' : 'skip';
    const summary = { total: 0, new: 0, duplicates: 0, updates: 0, errors: 0, skipped: 0, emptyRows: 0 };
    const result = { ok: false, itemsToSave: [], preview: [], summary, errors: [], warnings: [] };

    if (!IMPORT_TYPES[kind]) {
      result.errors.push('نوع جهة غير معروف: ' + kind);
      return result;
    }
    const rows = arr(opts.rows);
    const limitError = validateImportRows(rows, resolveLimits(opts), 'بيانات استيراد الجهات');
    if (limitError) { result.errors.push(limitError); return result; }
    const existingParties = arr(opts.existingParties);
    const projects = arr(opts.projects);
    const idFactory = typeof opts.idFactory === 'function'
      ? opts.idFactory : () => defaultImportId(kind);

    /* --- تحديد الأعمدة --- */
    const fieldMap = headerFieldMap(kind);
    const objectRows = rows.length > 0 && rows.every(r => isObj(r));
    let columnFields = null; // مصفوفة مفتاح حقل/null لكل عمود
    let dataStart = 0;

    if (objectRows) {
      // كائنات: كل صف يترجم بمفاتيحه مباشرة
    } else if (opts.hasHeader === false) {
      columnFields = IMPORT_TYPES[kind].fields.map(f => f.key);
    } else {
      const headerRow = arr(rows[0]);
      columnFields = headerRow.map((h) => {
        if (isEmptyCell(h)) return null;
        const key = fieldMap.get(normalizeHeader(h));
        if (!key) result.warnings.push('عمود غير معروف هيتم تجاهله: «' + shortText(h) + '»');
        return key || null;
      });
      const seenFields = new Set();
      columnFields = columnFields.map((key, i) => {
        if (key && seenFields.has(key)) {
          result.warnings.push('عمود مكرر لنفس الحقل هيتم تجاهله: «' + shortText(headerRow[i]) + '»');
          return null;
        }
        if (key) seenFields.add(key);
        return key;
      });
      dataStart = 1;
      if (!columnFields.includes('name')) {
        result.errors.push('مش لاقي عمود الاسم في أول صف — نزّل القالب واكتب العناوين زي ما هي');
        return result;
      }
    }

    function rowValues(row) {
      const values = {};
      if (objectRows) {
        for (const [rawKey, v] of Object.entries(row)) {
          const key = fieldMap.get(normalizeHeader(rawKey));
          if (key && !(key in values)) values[key] = unguardFormulaText(v);
        }
      } else {
        arr(row).forEach((v, i) => {
          const key = columnFields[i];
          if (key && !(key in values)) values[key] = unguardFormulaText(v);
        });
      }
      return values;
    }

    /* --- فهارس المطابقة (نفس النوع فقط) --- */
    const sameKind = existingParties.filter(p => p && p.kind === kind);
    const indexBy = (fn) => {
      const map = new Map();
      for (const p of sameKind) {
        const key = fn(p);
        if (key && !map.has(key)) map.set(key, p);
      }
      return map;
    };
    const byCode = indexBy(p => trim(p.code).toUpperCase());
    const byPhone = indexBy(p => normalizePhone(p.phone));
    const byName = indexBy(p => normalizeName(p.name));

    /* أكواد مستخدمة عالميًا لتوليد كود جديد بلا تصادم */
    const usedCodes = new Set(existingParties.map(p => trim(p && p.code).toUpperCase()).filter(Boolean));
    const prefix = IMPORT_TYPES[kind].codePrefix;
    let codeSeq = 0;
    for (const code of usedCodes) {
      const m = code.match(new RegExp('^' + prefix + '-(\\d+)$'));
      if (m) codeSeq = Math.max(codeSeq, parseInt(m[1], 10));
    }
    function nextCode() {
      let code;
      do {
        codeSeq++;
        code = prefix + '-' + String(codeSeq).padStart(4, '0');
      } while (usedCodes.has(code));
      usedCodes.add(code);
      return code;
    }

    /* مشروع بالكود ثم بالاسم المنظف */
    function findProject(codeValue, nameValue) {
      let byCodeHit = null;
      let byNameHit = null;
      if (!isEmptyCell(codeValue)) {
        const wanted = trim(codeValue).toUpperCase();
        byCodeHit = projects.find(p => p &&
          (trim(p.code).toUpperCase() === wanted || trim(p.id).toUpperCase() === wanted)) || null;
      }
      if (!isEmptyCell(nameValue)) {
        const wanted = normalizeName(nameValue);
        byNameHit = projects.find(p => p && normalizeName(p.name) === wanted) || null;
      }
      return { byCodeHit, byNameHit };
    }

    const seenInFile = { code: new Map(), phone: new Map(), name: new Map() };

    for (let i = dataStart; i < rows.length; i++) {
      const row = rows[i];
      const rowNumber = i + 1; // رقم الصف في الشيت (العناوين صف 1)
      if (isEmptyRow(row)) { summary.emptyRows++; continue; }
      summary.total++;
      const values = rowValues(row);
      const present = (key) => key in values && !isEmptyCell(values[key]);
      const errors = [];
      const warnings = [];

      const name = trim(values.name).replace(/\s+/g, ' ');
      if (!name) errors.push('الاسم فارغ');
      const fileCode = present('code') ? trim(values.code) : '';
      const phone = present('phone') ? normalizePhone(values.phone) : '';
      if (present('phone')) {
        if (!/^\+?\d+$/.test(phone) || phone.replace(/\D/g, '').length < 7 ||
            phone.replace(/\D/g, '').length > 15) {
          errors.push('رقم الموبايل غير صالح: «' + trim(values.phone) + '»');
        } else if (/^01/.test(phone) && phone.length !== 11) {
          errors.push('رقم الموبايل المصري لازم يكون 11 رقم: «' + trim(values.phone) + '»');
        } else if (/^0/.test(phone) && phone.length < 9) {
          errors.push('رقم التليفون قصير: «' + trim(values.phone) + '»');
        }
      }

      const numbers = {};
      for (const key of ['dailyWage', 'openingBalance', 'creditDays']) {
        if (!present(key)) continue;
        const n = parseNumber(values[key]);
        if (n == null) errors.push('قيمة رقمية غير صالحة في «' + FIELD_DEFS[key].label + '»: «' + trim(values[key]) + '»');
        else numbers[key] = n;
      }
      if (numbers.dailyWage != null && numbers.dailyWage < 0) errors.push('اليومية ما ينفعش تكون بالسالب');
      if (numbers.creditDays != null) {
        if (numbers.creditDays < 0) errors.push('مهلة السداد ما ينفعش تكون بالسالب');
        else if (!Number.isInteger(numbers.creditDays)) {
          warnings.push('مهلة السداد اتقربت لعدد أيام صحيح');
          numbers.creditDays = Math.round(numbers.creditDays);
        }
      }
      if (numbers.openingBalance != null && numbers.openingBalance < 0) {
        warnings.push('رصيد أول المدة بالسالب — اتأكد إنه مقصود');
      }

      let archivedValue;
      if (present('archived')) {
        archivedValue = parseBoolean(values.archived);
        if (archivedValue == null) warnings.push('قيمة «مؤرشف؟» مش مفهومة وهيتم تجاهلها: «' + trim(values.archived) + '»');
      }

      /* المشروع المرتبط (عامل/موظف) */
      let projectId = null;
      let projectResolved = false;
      if (present('projectCode') || present('projectName')) {
        const { byCodeHit, byNameHit } = findProject(values.projectCode, values.projectName);
        const applies = kind === 'employee' || kind === 'worker';
        if (byCodeHit && byNameHit && byCodeHit.id !== byNameHit.id) {
          errors.push('كود المشروع واسم المشروع مش لنفس المشروع');
        } else if (byCodeHit || byNameHit) {
          projectId = (byCodeHit || byNameHit).id;
          projectResolved = true;
          if (!applies) warnings.push('ربط المشروع للعمال والموظفين بس — هيتم تجاهله هنا');
        } else if (applies) {
          errors.push('المشروع مش موجود: «' + trim(values.projectCode || values.projectName) + '»');
        } else {
          warnings.push('المشروع المذكور مش موجود وهيتم تجاهله: «' + trim(values.projectCode || values.projectName) + '»');
        }
      }

      const previewEntry = {
        rowNumber, status: 'error', name, code: fileCode, phone,
        matchId: null, matchReason: null, errors, warnings, item: null
      };
      result.preview.push(previewEntry);
      if (errors.length) { summary.errors++; continue; }

      /* --- المطابقة مع الموجود --- */
      let match = null;
      let matchReason = null;
      const codeHit = fileCode ? byCode.get(fileCode.toUpperCase()) : null;
      const phoneHit = phone ? byPhone.get(phone) : null;
      const nameHit = byName.get(normalizeName(name));
      if (codeHit) { match = codeHit; matchReason = 'code'; }
      else if (phoneHit) { match = phoneHit; matchReason = 'phone'; }
      else if (nameHit) { match = nameHit; matchReason = 'name'; }
      if (match) {
        const others = [codeHit, phoneHit, nameHit].filter(p => p && p.id !== match.id);
        if (others.length) warnings.push('في تعارض مطابقة: بيانات الصف بتشير لأكتر من جهة موجودة — اعتمدنا المطابقة بال' +
          (matchReason === 'code' ? 'كود' : matchReason === 'phone' ? 'موبايل' : 'اسم'));
        if (fileCode && match.code && fileCode.toUpperCase() !== trim(match.code).toUpperCase()) {
          warnings.push('الكود في الملف مختلف عن كود الجهة الموجودة — الكود الموجود هيفضل زي ما هو');
        }
      }

      /* --- تكرار داخل الملف نفسه --- */
      const fileKeys = {
        code: fileCode ? fileCode.toUpperCase() : '',
        phone,
        name: normalizeName(name)
      };
      let fileDup = null;
      let fileDupReason = null;
      for (const key of ['code', 'phone', 'name']) {
        if (fileKeys[key] && seenInFile[key].has(fileKeys[key])) {
          fileDup = seenInFile[key].get(fileKeys[key]);
          fileDupReason = 'file-' + key;
          break;
        }
      }
      // صف يطابق نفس الجهة الموجودة اللي طابقها صف سابق = تكرار داخل الملف برضه
      if (!fileDup && match && seenInFile.matchIds && seenInFile.matchIds.has(match.id)) {
        fileDup = seenInFile.matchIds.get(match.id);
        fileDupReason = 'file-' + matchReason;
      }

      /* --- بناء العنصر --- */
      const textField = (key) => (present(key) ? trim(values[key]) : '');
      function overlay(item, onlyPresent) {
        item.name = name;
        const setText = (key, target) => {
          if (present(key)) item[target || key] = textField(key);
          else if (!onlyPresent && !(target || key in item)) item[target || key] = '';
        };
        setText('phone'); if (present('phone')) item.phone = phone;
        setText('taxNo'); setText('notes');
        if (kind === 'employee' || kind === 'worker') {
          const job = textField('jobTitle') || textField('activity');
          if (job) { item.jobTitle = job; item.activity = job; }
          else if (!onlyPresent) { item.jobTitle = item.jobTitle || ''; item.activity = item.activity || ''; }
        } else {
          setText('activity');
          if (!onlyPresent) item.jobTitle = item.jobTitle || '';
        }
        for (const key of ['dailyWage', 'openingBalance', 'creditDays']) {
          if (key in numbers) item[key] = money2(numbers[key]);
          else if (!onlyPresent && !(key in item)) item[key] = 0;
        }
        if (projectResolved && (kind === 'employee' || kind === 'worker')) item.projectId = projectId;
        else if (!onlyPresent && !('projectId' in item)) item.projectId = null;
        if (archivedValue != null) {
          if (archivedValue) item.archived = true;
          else { delete item.archived; delete item.archivedAt; }
        }
        return item;
      }

      if (fileDup) {
        previewEntry.status = 'duplicate';
        previewEntry.matchId = fileDup.id;
        previewEntry.matchReason = fileDupReason;
        previewEntry.code = fileCode || fileDup.code || '';
        warnings.push('مكرر داخل الملف نفسه (صف ' + fileDup.rowNumber + ') — هيتم تخطيه');
        summary.duplicates++;
        summary.skipped++;
        continue;
      }

      let item;
      if (match && duplicateMode === 'update') {
        item = overlay(clonePlain(match), true);
        item.id = match.id;
        item.kind = kind;
        item.code = match.code || fileCode || nextCode();
        previewEntry.status = 'update';
        previewEntry.matchId = match.id;
        previewEntry.matchReason = matchReason;
        previewEntry.code = item.code;
        previewEntry.item = item;
        result.itemsToSave.push(item);
        summary.updates++;
      } else if (match) {
        item = overlay({
          id: match.id, kind, code: match.code || fileCode,
          phone: '', taxNo: '', activity: '', jobTitle: '',
          dailyWage: 0, openingBalance: 0, creditDays: 0, notes: '', projectId: null
        }, false);
        previewEntry.status = 'duplicate';
        previewEntry.matchId = match.id;
        previewEntry.matchReason = matchReason;
        previewEntry.code = item.code;
        previewEntry.item = item; // مرشح للعرض فقط — مش هيتحفظ
        summary.duplicates++;
        summary.skipped++;
      } else {
        const code = fileCode || nextCode();
        if (fileCode) usedCodes.add(fileCode.toUpperCase());
        item = overlay({
          id: idFactory(kind, rowNumber), kind, code,
          phone: '', taxNo: '', activity: '', jobTitle: '',
          dailyWage: 0, openingBalance: 0, creditDays: 0, notes: '', projectId: null
        }, false);
        previewEntry.status = 'new';
        previewEntry.code = code;
        previewEntry.item = item;
        result.itemsToSave.push(item);
        summary.new++;
      }

      /* تسجيل الصف المقبول لكشف تكرار اللي بعده */
      const record = { id: item.id, code: item.code, rowNumber };
      for (const key of ['code', 'phone', 'name']) {
        const k = key === 'code' ? trim(item.code).toUpperCase()
          : key === 'phone' ? phone : normalizeName(name);
        if (k && !seenInFile[key].has(k)) seenInFile[key].set(k, record);
      }
      if (match) {
        if (!seenInFile.matchIds) seenInFile.matchIds = new Map();
        if (!seenInFile.matchIds.has(match.id)) seenInFile.matchIds.set(match.id, record);
      }
    }

    result.ok = result.errors.length === 0;
    return result;
  }

  /* ================= تصدير مجموعات البيانات ================= */

  const PARTY_KIND_LABELS = {
    client: 'عميل', supplier: 'مورد', contractor: 'مقاول',
    employee: 'موظف / مهندس', worker: 'عامل', other: 'جهة أخرى'
  };
  const TX_KIND_LABELS = {
    receipt: 'قبض', payment: 'صرف', transfer: 'تحويل',
    owner_in: 'صاحب الشركة حط فلوس', owner_out: 'صاحب الشركة أخد فلوس'
  };
  const BILLING_KIND_LABELS = {
    client_cert: 'مستخلص عميل', contractor_cert: 'مستخلص مقاول',
    supplier_invoice: 'فاتورة مورد'
  };
  const STOCK_KIND_LABELS = { in: 'وارد مخزن', issue: 'صرف على مشروع', return: 'مرتجع من مشروع' };
  const ACCOUNT_TYPE_LABELS = {
    cash: 'خزينة', bank: 'بنك', wallet: 'محفظة', check: 'شيكات تحت التحصيل'
  };
  const STATUS_LABELS = {
    approved: 'معتمد', draft: 'مسودة', rejected: 'مرفوض', pending: 'قيد الانتظار',
    issued: 'صادر', received: 'وارد', collected: 'اتحصّل', paid: 'اتدفع',
    bounced: 'رجع بدون رصيد', cancelled: 'ملغي', open: 'مفتوح', closed: 'مقفول',
    active: 'نشط', inactive: 'موقوف'
  };
  const labelOf = (map, key) => map[key] || str(key);
  const archivedLabel = (item) => (item && item.archived === true ? 'مؤرشف' : 'نشط');

  function tryLogic(fn, fallback) {
    try {
      const v = fn();
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  /* بدائل آمنة لو Logic مش متاح — نفس اتجاهات logic.js الأساسية */
  function fallbackPartyBalance(state, party) {
    if (!party) return 0;
    const opening = numOr(party.openingBalance);
    let bal = (party.kind === 'client' || party.kind === 'employee' || party.kind === 'worker')
      ? opening : -opening;
    for (const b of arr(state.billings)) {
      if (b.partyId !== party.id || b.status === 'rejected') continue;
      const net = numOr(b.net != null ? b.net : b.gross) + numOr(b.retention);
      const baseline = billingBaseline(b);
      bal += b.kind === 'client_cert' ? net - baseline : -net + baseline;
    }
    for (const tx of arr(state.transactions)) {
      if (tx.cancelled) continue;
      for (const al of arr(tx.allocations)) {
        if (al.partyId !== party.id) continue;
        if (tx.kind === 'receipt') bal -= numOr(al.amount);
        else if (tx.kind === 'payment') bal += numOr(al.amount);
      }
    }
    for (const adv of arr(state.advances)) {
      if (adv.partyId !== party.id) continue;
      const deduction = settlementsOf(adv)
        .filter(st => st.type === 'deduction' && !st.legacySettlement)
        .reduce((t, st) => t + Math.max(0, numOr(st.amount)), 0);
      bal += numOr(adv.amount) - settledAmount(adv) + deduction;
    }
    return money2(bal);
  }
  /* تسويات سلفة (v26): settlements مصفوفة {id?,date,amount,accountId?,
   * paymentMethod?,cashPosted?,cash?,kind?,voucherNo?,notes?}.
   * البيانات القديمة فيها settled رقم/true وsettledDate بس — تفضل شغالة. */
  const SETTLEMENT_FIELDS = ['id', 'date', 'amount', 'type', 'accountId',
    'projectId', 'budgetItemId', 'billingId', 'category', 'paymentMethod',
    'method', 'cashPosted', 'cash', 'kind', 'voucherNo', 'notes',
    'purpose', 'legacy', 'legacySettlement'];
  function settlementsOf(adv) {
    return arr(adv && adv.settlements).filter(x => isObj(x));
  }
  function cleanSettlement(x) {
    const out = {};
    for (const key of SETTLEMENT_FIELDS) {
      if (x && x[key] != null && x[key] !== '') out[key] = x[key];
    }
    out.date = dateOnly(out.date);
    out.amount = money2(out.amount);
    return out;
  }
  function settledAmount(adv) {
    if (!adv) return 0;
    const list = settlementsOf(adv);
    const fromSettlements = list.reduce((t, x) => t + Math.max(0, numOr(x.amount)), 0);
    let legacy = 0;
    if (adv.settled === true) legacy = numOr(adv.amount);
    else {
      const n = Number(adv.settled);
      if (Number.isFinite(n) && n > 0) legacy = n;
    }
    /* نفس Logic: الأكبر من التسويات والرقم القديم، مقصوصًا بالمبلغ */
    return Math.min(money2(Math.max(fromSettlements, legacy)), numOr(adv.amount));
  }
  function advanceSettledDate(adv) {
    if (!adv) return '';
    if (adv.settledDate) return dateOnly(adv.settledDate);
    const dates = settlementsOf(adv).map(x => dateOnly(x.date)).filter(Boolean).sort();
    return dates.length ? dates[dates.length - 1] : '';
  }
  const boolLabel = (v) => (v === true ? 'نعم' : 'لا');
  /* سلفة قديمة/افتتاحية بنموذج Logic — لا تحرك الخزينة رجعيًا. */
  function isLegacyAdvance(adv) {
    if (!adv) return false;
    /* نفس Logic.isLegacyAdvance: مرحّلة نقديًا بحساب ليست قديمة،
     * والقديمة صريحة أو بلا cashPosted أصلًا (بيانات قبل v26) */
    if (adv.cashPosted === true && adv.accountId) return false;
    return adv.legacyAdvance === true || adv.cashPosted === undefined;
  }
  function normalizeAdvanceCashMovement(m, fallbackKind) {
    if (!isObj(m) || !m.accountId) return null;
    let inn = numOr(m.in);
    let out = numOr(m.out);
    if (!inn && !out && numOr(m.amount)) {
      const dir = str(m.dir || m.direction).toLowerCase();
      if (dir === 'in' || dir === 'receipt' || m.kind === 'advance_settlement') inn = numOr(m.amount);
      else out = numOr(m.amount);
    }
    if (!inn && !out) return null;
    return {
      accountId: m.accountId, date: dateOnly(m.date),
      voucherNo: str(m.voucherNo), kind: str(m.kind || fallbackKind || 'advance'),
      description: str(m.description), method: str(m.method || m.paymentMethod),
      paymentMethod: str(m.paymentMethod || m.method),
      partyId: m.partyId || null, projectId: m.projectId || null,
      advanceId: m.advanceId || m.id || null,
      responsible: str(m.responsible), category: str(m.category || 'سلف وعهد'),
      in: money2(inn), out: money2(out)
    };
  }
  /**
   * حركات السلف النقدية (v26) — مصدر واحد للتقارير والكشوف:
   * Logic.advanceCashMovements لو موجود، وإلا اشتقاق بنفس نموذج
   * Logic بالظبط: سلفة cashPosted=true بحساب صرف تنقص حسابها مرة
   * واحدة، والقديمة legacyAdvance/cashPosted=false بلا حركة خزينة.
   * تسوية cash_return (غير legacySettlement) تزيد حسابها، وتسوية
   * expense/deduction بلا نقدية.
   */
  function advanceCashMovements(state, Logic) {
    const s = state || {};
    if (Logic && typeof Logic.advanceCashMovements === 'function') {
      const fromLogic = tryLogic(() => Logic.advanceCashMovements(s), null);
      if (Array.isArray(fromLogic)) {
        return fromLogic.map(m => normalizeAdvanceCashMovement(m)).filter(Boolean);
      }
    }
    const out = [];
    for (const adv of arr(s.advances)) {
      if (!adv || adv.cancelled) continue;
      if (adv.accountId && adv.cashPosted === true && numOr(adv.amount) > 0) {
        out.push(normalizeAdvanceCashMovement({
          accountId: adv.accountId, date: adv.date, voucherNo: adv.voucherNo,
          kind: 'advance',
          description: 'سلفة / عهدة' + (adv.purpose ? ' — ' + adv.purpose : ''),
          paymentMethod: adv.paymentMethod, partyId: adv.partyId,
          projectId: adv.projectId, advanceId: adv.id, out: numOr(adv.amount)
        }));
      }
      for (const st of settlementsOf(adv)) {
        const kindText = normalizeHeader(st.kind || '');
        const explicitCash = st.type === 'cash_return' || st.cash === true ||
          ['cash', 'repayment', 'refund', 'رد نقدي', 'نقدي', 'استرداد نقدي'].includes(kindText);
        const accountId = st.accountId || adv.accountId;
        if (!explicitCash || st.legacySettlement || !accountId ||
            !(numOr(st.amount) > 0)) continue;
        out.push(normalizeAdvanceCashMovement({
          accountId, date: st.date || adv.date,
          voucherNo: st.voucherNo || adv.voucherNo, kind: 'advance_settlement',
          description: 'رد نقدي من تسوية سلفة / عهدة' +
            (adv.purpose ? ' — ' + adv.purpose : ''),
          paymentMethod: st.paymentMethod || st.method, partyId: adv.partyId,
          projectId: st.projectId || adv.projectId, advanceId: adv.id, in: numOr(st.amount)
        }));
      }
    }
    return out.filter(Boolean).sort((a, b) =>
      str(a.date).localeCompare(str(b.date)) || str(a.voucherNo).localeCompare(str(b.voucherNo)));
  }
  /* التزامات للتقارير: Logic.obligations لو شكلها حديث أو مفيش شيك
   * مرتبط بمستخلص؛ غير كده اشتقاق يمنع عدّ الشيك المرتبط مرتين
   * (مرة متبقي مستخلص ومرة شيك) — الالتزام هو متبقي المستخلص. */
  function obligationsForReport(state, Logic, today) {
    const s = state || {};
    const linkedOutChecks = arr(s.checks).filter(c => c && c.billingId &&
      c.direction === 'out' &&
      !['paid', 'cancelled', 'cashed', 'cleared', 'bounced'].includes(c.status));
    if (Logic && typeof Logic.obligations === 'function') {
      const items = tryLogic(() => Logic.obligations(s, today), null);
      if (Array.isArray(items) &&
          (!linkedOutChecks.length || items.some(o => o && (o.checkId || o.billingId || o.kind)))) {
        return { items, total: money2(items.reduce((t, o) => t + numOr(o.amount), 0)), source: 'logic' };
      }
    }
    const items = [];
    for (const b of arr(s.billings)) {
      if (!b || b.kind === 'client_cert' || b.status === 'rejected' || b.archived) continue;
      const paid = Logic && typeof Logic.billingPaid === 'function'
        ? tryLogic(() => Logic.billingPaid(s, b), fallbackBillingPaid(s, b))
        : fallbackBillingPaid(s, b);
      const remaining = Logic && typeof Logic.billingRemaining === 'function'
        ? tryLogic(() => Logic.billingRemaining(s, b),
            money2(numOr(b.net != null ? b.net : b.gross) - paid))
        : money2(numOr(b.net != null ? b.net : b.gross) - paid);
      if (remaining > 0) items.push({ kind: 'billing', billingId: b.id, amount: money2(remaining), dueDate: b.dueDate || '' });
    }
    /* شيك مرتبط: المتبقي يغطيه أولًا بترتيب الاستحقاق، والزائد
     * عن المتبقي بس التزام إضافي — نفس Logic.linkedCheckExcess.
     * الشيك المرحّل بسند (sourceRef) أو المغلق مش التزام مستقبلي. */
    const postedCheckIds = new Set(arr(s.transactions)
      .filter(t => t && !t.cancelled && t.sourceRef && t.sourceRef.type === 'check')
      .map(t => t.sourceRef.id));
    const openCheck = (c) => c && c.direction === 'out' &&
      !['paid', 'cancelled', 'cashed', 'cleared', 'bounced'].includes(c.status || 'pending') &&
      !postedCheckIds.has(c.id);
    const pool = new Map();
    for (const b of arr(s.billings)) {
      if (!b || b.kind === 'client_cert' || b.status === 'rejected' || b.archived) continue;
      const paid = Logic && typeof Logic.billingPaid === 'function'
        ? tryLogic(() => Logic.billingPaid(s, b), fallbackBillingPaid(s, b))
        : fallbackBillingPaid(s, b);
      const remaining = Logic && typeof Logic.billingRemaining === 'function'
        ? tryLogic(() => Logic.billingRemaining(s, b),
            money2(numOr(b.net != null ? b.net : b.gross) - paid))
        : money2(numOr(b.net != null ? b.net : b.gross) - paid);
      pool.set(b.id, Math.max(0, remaining));
    }
    const linked = arr(s.checks).filter(c => openCheck(c) && c.billingId).slice()
      .sort((a, b) => str(a.dueDate || '9999').localeCompare(str(b.dueDate || '9999')) ||
        str(a.id).localeCompare(str(b.id)));
    const excessByCheck = new Map();
    for (const c of linked) {
      const amt = Math.max(0, numOr(c.amount));
      const covered = Math.min(amt, pool.get(c.billingId) || 0);
      pool.set(c.billingId, Math.max(0, (pool.get(c.billingId) || 0) - covered));
      excessByCheck.set(c.id, money2(amt - covered));
    }
    for (const c of arr(s.checks)) {
      if (!openCheck(c)) continue;
      const amount = c.billingId ? (excessByCheck.get(c.id) || 0) : money2(c.amount);
      if (!(amount > 0)) continue;
      items.push({ kind: 'check', checkId: c.id, billingId: c.billingId || null,
        amount, dueDate: c.dueDate || '' });
    }
    return { items, total: money2(items.reduce((t, o) => t + numOr(o.amount), 0)), source: 'fallback' };
  }
  /* بديل billingPaid بنفس نموذج Logic v26: baseline قديم
   * (legacyPaidBaseline أو paid قبل التطبيع) + تخصيصات سندات +
   * تسويات خصم سلف مربوطة بالمستخلص، مقصوصًا عند الصافي */
  function billingBaseline(billing) {
    if (!billing) return 0;
    if (billing.legacyPaidBaseline != null &&
        Number.isFinite(Number(billing.legacyPaidBaseline))) {
      return Math.max(0, money2(billing.legacyPaidBaseline));
    }
    return numOr(billing.paid) > 0 ? money2(billing.paid) : 0;
  }
  function fallbackBillingPaid(state, billing) {
    if (!billing) return 0;
    let total = billingBaseline(billing);
    for (const tx of arr(state.transactions)) {
      if (tx.cancelled) continue;
      for (const al of arr(tx.allocations)) {
        if (al.billingId === billing.id) total += numOr(al.amount);
      }
    }
    for (const adv of arr(state.advances)) {
      for (const st of settlementsOf(adv)) {
        if (st.type === 'deduction' && !st.legacySettlement &&
            st.billingId === billing.id) total += Math.max(0, numOr(st.amount));
      }
    }
    const net = Math.max(0, numOr(billing.net != null ? billing.net : billing.gross));
    return money2(Math.min(net, Math.max(0, total)));
  }
  function accountLineDirection(tx, line) {
    if (tx.kind === 'receipt' || tx.kind === 'owner_in') return 'in';
    if (tx.kind === 'transfer') return line && line.dir === 'in' ? 'in' : 'out';
    return 'out';
  }
  function fallbackAccountMovements(state, accountId) {
    let inn = 0;
    let out = 0;
    for (const tx of arr(state.transactions)) {
      if (tx.cancelled) continue;
      for (const line of arr(tx.lines)) {
        if (line.accountId !== accountId) continue;
        if (accountLineDirection(tx, line) === 'in') inn += numOr(line.amount);
        else out += numOr(line.amount);
      }
    }
    return { in: money2(inn), out: money2(out) };
  }
  function projectCodeFallback(state, project) {
    if (!project) return '';
    if (project.code) return str(project.code);
    const m = str(project.id).match(/(\d{3,})/);
    if (m) return 'P-' + m[1];
    const idx = arr(state.projects).findIndex(x => x.id === project.id);
    return 'P-' + (1024 + Math.max(0, idx));
  }


  /* ================= v25: استيراد راجع للخطة ودليل الحسابات =================
   * نفس أعمدة التصدير ترجع للبرنامج بعد تعديلها في Excel، بمعاينة
   * وكشف تكرار وأخطاء قبل الحفظ. الحفظ ونسخة الأمان في طبقة البيانات. */
  const GENERIC_IMPORT_TYPES = {
    budgets: { label:'بنود الخطة والموازنة', singular:'بند خطة', section:'projects',
      fields:[
        {key:'project',label:'المشروع',aliases:['اسم المشروع','project','project name']},
        {key:'projectCode',label:'كود المشروع',aliases:['project code']},
        {key:'category',label:'بند الخطة',aliases:['البند','اسم البند','category','budget item']},
        {key:'planned',label:'التكلفة المخططة (جنيه)',aliases:['التكلفة المخططة','المبلغ المخطط','المخطط','planned','planned cost','amount']},
        {key:'notes',label:'ملاحظات',aliases:['ملحوظات','notes','note']}]},
    chartAccounts: { label:'دليل الحسابات', singular:'حساب', section:'accountant',
      fields:[
        {key:'code',label:'الكود',aliases:['كود الحساب','code','account code']},
        {key:'name',label:'اسم الحساب',aliases:['الحساب','name','account','account name']},
        {key:'type',label:'التصنيف',aliases:['نوع الحساب','type','classification']},
        {key:'parentCode',label:'الحساب الرئيسي',aliases:['الكود الرئيسي','parent','parent code']},
        {key:'active',label:'الحالة',aliases:['نشط','active','status']},
        {key:'notes',label:'ملاحظات',aliases:['ملحوظات','notes','note']}]},
    advances: { label:'السلف والعهد', singular:'سلفة / عهدة', section:'advances',
      fields:[
        {key:'id',label:'معرف السلفة (id)',aliases:['id','advance id','معرف السلفة']},
        {key:'voucherNo',label:'رقم الإذن',aliases:['رقم اذن السلفة','voucher no','voucher']},
        {key:'date',label:'التاريخ',aliases:['تاريخ السلفة','date']},
        {key:'party',label:'الجهة',aliases:['اسم الجهة','party','party name','الاسم']},
        {key:'partyCode',label:'كود الجهة',aliases:['party code']},
        {key:'partyId',label:'معرف الجهة (partyId)',aliases:['partyId','party id','معرف الجهة']},
        {key:'partyKind',label:'نوع الجهة',aliases:['party kind']},
        {key:'project',label:'المشروع',aliases:['اسم المشروع','project','project name']},
        {key:'projectCode',label:'كود المشروع',aliases:['project code']},
        {key:'projectId',label:'معرف المشروع (projectId)',aliases:['projectId','project id','معرف المشروع']},
        {key:'amount',label:'المبلغ (جنيه)',aliases:['المبلغ','amount']},
        {key:'settled',label:'المسوّى (جنيه)',aliases:['المسوى','settled','settled amount']},
        {key:'remaining',label:'المتبقي عليه (جنيه)',aliases:['المتبقي','remaining']},
        {key:'settledDate',label:'تاريخ التسوية',aliases:['settled date']},
        {key:'dueDate',label:'تاريخ الاستحقاق',aliases:['due date']},
        {key:'purpose',label:'الغرض',aliases:['purpose','البيان']},
        {key:'status',label:'الحالة',aliases:['status']},
        {key:'account',label:'حساب الصرف',aliases:['الحساب','account','account name','الخزينة','البنك']},
        {key:'accountId',label:'معرف حساب الصرف (accountId)',aliases:['accountId','account id','معرف حساب الصرف']},
        {key:'paymentMethod',label:'طريقة الدفع (paymentMethod)',aliases:['paymentMethod','payment method','طريقة الدفع','طريقه الدفع']},
        {key:'cashPosted',label:'اترحلت نقديًا؟ (cashPosted)',aliases:['cashPosted','cash posted','اترحلت نقديا','مترحلة نقديا','مرحلة نقديا']},
        {key:'legacyAdvance',label:'سلفة قديمة؟ (legacyAdvance)',aliases:['legacyAdvance','legacy advance','legacy','سلفة قديمة','سلفيه قديمه','افتتاحية']},
        {key:'settlements',label:'التسويات (settlements)',aliases:['settlements','settlements json','التسويات']},
        {key:'notes',label:'ملاحظات',aliases:['ملحوظات','notes','note']}]}
  };
  function genericTemplateRows(kind) {
    const type = GENERIC_IMPORT_TYPES[kind];
    if (!type) throw new Error('نوع استيراد غير معروف: ' + kind);
    const example = kind === 'budgets'
      ? ['مثال: مشروع النيل (احذف الصف قبل الاستيراد)','P-1024','محارة',500000,'']
      : kind === 'advances'
        ? ['','عهدة-0001','2026-01-01','مثال: مقاول خرسانات (احذف الصف قبل الاستيراد)','','','مقاول','','','',50000,0,50000,'','','خامات','مفتوحة','خزينة المكتب','','كاش','نعم','لا','','']
        : ['5990','مثال: مصروفات متنوعة (احذف الصف قبل الاستيراد)','مصروفات','','نشط',''];
    return [type.fields.map(f=>f.label), example];
  }
  function genericRowsToObjects(kind, rows, options) {
    const type = GENERIC_IMPORT_TYPES[kind];
    const list = arr(rows);
    const limitError = validateImportRows(list, resolveLimits(options),
      'بيانات استيراد ' + (type ? type.label : kind));
    if (limitError) return { objects: [], errors: [limitError], warnings: [] };
    if (list.length && list.every(r=>isObj(r))) {
      const map = new Map();
      for (const f of type.fields) for (const label of [f.key,f.label].concat(f.aliases||[])) {
        const n = normalizeHeader(label); if (n && !map.has(n)) map.set(n,f.key);
      }
      return { objects:list.map((row,i)=>{
        const values={}; for (const [k,v] of Object.entries(row)) {
          const key=map.get(normalizeHeader(k)); if (key && !(key in values)) values[key]=unguardFormulaText(v);
        } return {rowNumber:i+1,values,empty:isEmptyRow(row)};
      }), errors:[], warnings:[] };
    }
    if (!list.length) return {objects:[],errors:['الملف فاضي'],warnings:[]};
    const map = new Map();
    for (const f of type.fields) for (const label of [f.key,f.label].concat(f.aliases||[])) {
      const n = normalizeHeader(label); if (n && !map.has(n)) map.set(n,f.key);
    }
    const warnings=[]; const seen=new Set();
    const columns=arr(list[0]).map(h=>{
      if (isEmptyCell(h)) return null;
      const key=map.get(normalizeHeader(h));
      if (!key) warnings.push('عمود غير معروف هيتم تجاهله: «'+shortText(h)+'»');
      if (key && seen.has(key)) { warnings.push('عمود مكرر هيتم تجاهله: «'+shortText(h)+'»'); return null; }
      if (key) seen.add(key); return key || null;
    });
    const required = kind==='budgets' ? ['category','planned']
      : kind==='advances' ? ['date','amount'] : ['code','name','type'];
    const missing = required.filter(k=>!columns.includes(k));
    if (missing.length) return {objects:[],warnings,
      errors:['مش لاقي أعمدة لازمة: '+missing.map(k=>
        (type.fields.find(f=>f.key===k)||{}).label||k).join('، ')+' — نزّل القالب أو صدّر من البرنامج وعدّل عليه']};
    return { warnings, errors:[], objects:list.slice(1).map((row,i)=>{
      const values={}; arr(row).forEach((v,j)=>{ const k=columns[j];
        if (k && !(k in values)) values[k]=unguardFormulaText(v); });
      return {rowNumber:i+2,values,empty:isEmptyRow(row)};
    })};
  }
  function genericPlanBase(kind, parsed) {
    return { ok:!parsed.errors.length, kind, itemsToSave:[], preview:[],
      summary:{total:0,new:0,duplicates:0,updates:0,errors:0,skipped:0,emptyRows:0},
      errors:parsed.errors.slice(), warnings:parsed.warnings.slice() };
  }
  function planBudgetImport(input) {
    const opts=input||{}; const parsed=genericRowsToObjects('budgets',opts.rows,opts);
    const result=genericPlanBase('budgets',parsed); if (!result.ok) return result;
    const projects=arr(opts.projects), existing=arr(opts.existingBudgets);
    const duplicateMode=opts.duplicateMode==='update'?'update':'skip';
    const idFactory=typeof opts.idFactory==='function'?opts.idFactory:()=>defaultImportId('budget');
    const findProject=(code,name)=>{
      let byCode=null,byName=null;
      if (!isEmptyCell(code)) byCode=projects.find(p=>p &&
        (trim(p.code).toUpperCase()===trim(code).toUpperCase() ||
         trim(p.id).toUpperCase()===trim(code).toUpperCase() ||
         projectCodeFallback({projects},p).toUpperCase()===trim(code).toUpperCase()))||null;
      if (!isEmptyCell(name)) byName=projects.find(p=>p &&
        normalizeName(p.name)===normalizeName(name))||null;
      return {byCode,byName};
    };
    const seen=new Map();
    for (const row of parsed.objects) {
      if (row.empty) { result.summary.emptyRows++; continue; }
      result.summary.total++;
      const v=row.values, errors=[], warnings=[];
      const category=trim(v.category).replace(/\s+/g,' ');
      if (!category) errors.push('اسم بند الخطة فارغ');
      const planned=parseNumber(v.planned);
      if (planned==null || planned<=0) errors.push('التكلفة المخططة لازم تكون رقم أكبر من صفر');
      const {byCode,byName}=findProject(v.projectCode,v.project);
      let project=null;
      if (byCode && byName && byCode.id!==byName.id) errors.push('كود المشروع واسمه مش لنفس المشروع');
      else project=byCode||byName;
      if (!project) errors.push('المشروع مش موجود: «'+trim(v.projectCode||v.project||'—')+'»');
      const entry={rowNumber:row.rowNumber,status:'error',name:category,
        code:project?projectCodeFallback({projects},project):trim(v.projectCode),
        phone:'',matchId:null,matchReason:null,errors,warnings,item:null};
      result.preview.push(entry);
      if (errors.length) { result.summary.errors++; continue; }
      const key=project.id+'|'+normalizeName(category);
      const match=existing.find(b=>b.projectId===project.id &&
        normalizeName(b.category)===normalizeName(category))||null;
      if (seen.has(key)) {
        entry.status='duplicate'; entry.matchReason='file-name';
        entry.warnings.push('نفس بند المشروع مكرر في الملف (صف '+seen.get(key)+')');
        result.summary.duplicates++; result.summary.skipped++; continue;
      }
      seen.set(key,row.rowNumber);
      if (match && duplicateMode==='skip') {
        entry.status='duplicate'; entry.matchId=match.id; entry.matchReason='name';
        result.summary.duplicates++; result.summary.skipped++; continue;
      }
      const item=match ? Object.assign({},match) : {id:idFactory()};
      item.projectId=project.id; item.category=category; item.planned=money2(planned);
      if (!isEmptyCell(v.notes) || !match) item.notes=trim(v.notes);
      entry.item=item; entry.matchId=match?match.id:null;
      entry.matchReason=match?'name':null;
      entry.status=match?'update':'new';
      if (match) result.summary.updates++; else result.summary.new++;
      result.itemsToSave.push(item);
    }
    return result;
  }
  const CHART_TYPE_ALIASES = {
    asset:'asset', assets:'asset', 'اصول':'asset', 'أصول':'asset',
    liability:'liability', liabilities:'liability', 'خصوم':'liability',
    equity:'equity', 'حقوق ملكيه':'equity', 'حقوق الملكيه':'equity',
    revenue:'revenue', income:'revenue', 'ايرادات':'revenue', 'إيرادات':'revenue',
    expense:'expense', expenses:'expense', 'مصروفات':'expense'
  };
  function planChartImport(input) {
    const opts=input||{}; const parsed=genericRowsToObjects('chartAccounts',opts.rows,opts);
    const result=genericPlanBase('chartAccounts',parsed); if (!result.ok) return result;
    const existing=arr(opts.existingChartAccounts);
    const systemCodes=new Set(arr(opts.systemCodes).map(c=>trim(c)));
    const duplicateMode=opts.duplicateMode==='update'?'update':'skip';
    const seen=new Map();
    const knownCodes=new Set(existing.map(a=>trim(a.code)).concat([...systemCodes]));
    // أكواد الملف نفسه صالحة كحساب رئيسي حتى لو لسه هتتحفظ
    for (const row of parsed.objects) if (!row.empty && !isEmptyCell(row.values.code))
      knownCodes.add(trim(row.values.code));
    for (const row of parsed.objects) {
      if (row.empty) { result.summary.emptyRows++; continue; }
      result.summary.total++;
      const v=row.values, errors=[], warnings=[];
      const code=trim(v.code), name=trim(v.name).replace(/\s+/g,' ');
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(code)) errors.push('كود الحساب لازم حروف أو أرقام من غير مسافات');
      if (!name) errors.push('اسم الحساب فارغ');
      const type=CHART_TYPE_ALIASES[normalizeHeader(v.type)] || CHART_TYPE_ALIASES[trim(v.type).toLowerCase()];
      if (!type) errors.push('التصنيف مش معروف — اكتب أصول أو خصوم أو حقوق ملكية أو إيرادات أو مصروفات');
      const parentCode=trim(v.parentCode);
      if (parentCode && parentCode===code) errors.push('الحساب ما ينفعش يكون رئيسي لنفسه');
      else if (parentCode && !knownCodes.has(parentCode))
        errors.push('الحساب الرئيسي «'+parentCode+'» مش موجود في الدليل ولا في الملف');
      let active=true;
      if (!isEmptyCell(v.active)) {
        const b=parseBoolean(v.active);
        // parseBoolean: «نشط»=false بمعنى مش مؤرشف؛ هنا الحالة نشط/معطل
        const norm=normalizeHeader(v.active);
        if (['نشط','active','شغال','1','نعم','yes','true'].includes(norm)) active=true;
        else if (['معطل','معطّل','غير نشط','موقوف','inactive','disabled','0','لا','no','false'].includes(norm)) active=false;
        else if (b==null) warnings.push('حالة الحساب مش مفهومة واعتبرناه نشط: «'+trim(v.active)+'»');
      }
      const entry={rowNumber:row.rowNumber,status:'error',name,code,phone:'',
        matchId:null,matchReason:null,errors,warnings,item:null};
      result.preview.push(entry);
      if (errors.length) { result.summary.errors++; continue; }
      if (seen.has(code)) {
        entry.status='duplicate'; entry.matchReason='file-code';
        entry.warnings.push('نفس كود الحساب مكرر في الملف (صف '+seen.get(code)+')');
        result.summary.duplicates++; result.summary.skipped++; continue;
      }
      seen.set(code,row.rowNumber);
      const match=existing.find(a=>trim(a.code)===code)||null;
      const isSystem=systemCodes.has(code);
      if ((match||isSystem) && duplicateMode==='skip') {
        entry.status='duplicate'; entry.matchId=match?match.id:code; entry.matchReason='code';
        if (isSystem) entry.warnings.push('حساب نظامي — كوده ثابت والقيود التلقائية مربوطة بيه');
        result.summary.duplicates++; result.summary.skipped++; continue;
      }
      const item=match?Object.assign({},match):{};
      item.code=code; item.name=name; item.type=type; item.parentCode=parentCode;
      item.active=active;
      if (!isEmptyCell(v.notes) || !match) item.notes=trim(v.notes);
      if (isSystem) entry.warnings.push('حساب نظامي: هيتعدل اسمه وتصنيفه بس وكوده ثابت');
      entry.item=item; entry.matchId=match?match.id:(isSystem?code:null);
      entry.matchReason=(match||isSystem)?'code':null;
      entry.status=(match||isSystem)?'update':'new';
      if (entry.status==='update') result.summary.updates++; else result.summary.new++;
      result.itemsToSave.push(item);
    }
    return result;
  }

  function parseYesNo(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : null;
    const s = normalizeHeader(value);
    if (!s) return null;
    if (['نعم', 'ايوه', 'اه', 'yes', 'true', '1', 'x', 'اترحلت', 'مترحله',
      'مرحله', 'قديمه', 'افتتاحيه', 'legacy'].includes(s)) return true;
    if (['لا', 'no', 'false', '0', 'جديده', 'مش مترحله'].includes(s)) return false;
    return null;
  }
  function parseAdvanceSettlements(raw, limits, errors) {
    if (raw == null || (typeof raw === 'string' && raw.trim() === '')) return null;
    let list = raw;
    if (typeof raw === 'string') {
      try { list = JSON.parse(raw); } catch (e) {
        errors.push('عمود التسويات (settlements) لازم يكون JSON سليم زي [{"date":"2026-01-10","amount":1000}]');
        return null;
      }
    }
    if (!Array.isArray(list)) {
      errors.push('التسويات (settlements) لازم تكون قائمة');
      return null;
    }
    if (list.length > limits.maxSettlementsPerAdvance) {
      errors.push('تسويات السلفة أكتر من الحد الأقصى (' + limits.maxSettlementsPerAdvance + ' تسوية)');
      return null;
    }
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      if (!isObj(x)) { errors.push('تسوية رقم ' + (i + 1) + ' مش سليمة'); continue; }
      const amount = parseNumber(x.amount);
      if (amount == null || amount <= 0) {
        errors.push('مبلغ تسوية رقم ' + (i + 1) + ' لازم يكون رقم أكبر من صفر');
        continue;
      }
      const date = dateOnly(x.date);
      if (x.date && !isValidDateStr(date)) {
        errors.push('تاريخ تسوية رقم ' + (i + 1) + ' مش سليم (YYYY-MM-DD)');
        continue;
      }
      const clean = cleanSettlement(Object.assign({}, x, { amount: money2(amount), date }));
      if (typeof clean.cashPosted === 'string') clean.cashPosted = parseYesNo(clean.cashPosted) === true;
      if (typeof clean.cash === 'string') clean.cash = parseYesNo(clean.cash) === true;
      if (typeof clean.legacySettlement === 'string') {
        clean.legacySettlement = parseYesNo(clean.legacySettlement) === true;
      }
      /* نوع التسوية بنموذج Logic: expense|cash_return|deduction */
      if (!clean.type) {
        clean.type = clean.legacySettlement ? 'deduction'
          : clean.cash === true || clean.kind === 'cash_return' ? 'cash_return'
            : clean.billingId ? 'deduction' : 'expense';
      }
      if (!['expense', 'cash_return', 'deduction'].includes(clean.type)) {
        errors.push('نوع تسوية رقم ' + (i + 1) +
          ' لازم يكون expense أو cash_return أو deduction');
        continue;
      }
      if (!clean.category) {
        clean.category = clean.legacySettlement ? 'تسوية سابقة'
          : clean.type === 'cash_return' ? 'رد نقدي من عهدة'
            : clean.type === 'deduction' ? 'خصم من مستحق' : 'مصروفات من عهدة';
      }
      out.push(clean);
    }
    return out;
  }

  /**
   * planAdvanceImport({ rows, existingAdvances, parties, projects,
   *   accounts, duplicateMode, idFactory, limits })
   * استيراد سلف/عهد بمعاينة قبل الحفظ، بنفس أعمدة التصدير.
   * الحقول الجديدة: accountId/paymentMethod/cashPosted/legacyAdvance/
   * settlements (JSON). الصيغة القديمة (settled/settledDate بس) شغالة:
   * بتتحول لتسوية واحدة وsettled يفضل موجودًا لتوافق Logic القديم.
   * المطابقة بـid ثم رقم الإذن؛ duplicateMode skip|update.
   * بنفس افتراضيات Logic.normalizeAdvance: cashPosted=true بحساب
   * صرف = حركة خزينة مرة واحدة؛ غير كده cashPosted=false، والقديمة
   * legacyAdvance لا تحرك الخزينة رجعيًا.
   */
  function planAdvanceImport(input) {
    const opts = input || {};
    const limits = resolveLimits(opts);
    const parsed = genericRowsToObjects('advances', opts.rows, opts);
    const result = genericPlanBase('advances', parsed);
    if (!result.ok) return result;
    const existing = arr(opts.existingAdvances);
    const parties = arr(opts.parties);
    const projects = arr(opts.projects);
    const accounts = arr(opts.accounts);
    const duplicateMode = opts.duplicateMode === 'update' ? 'update' : 'skip';
    let seq = 0;
    const idFactory = typeof opts.idFactory === 'function' ? opts.idFactory
      : () => 'adv-import-' + Date.now().toString(36) + '-' + (++seq).toString(36) +
          '-' + Math.random().toString(36).slice(2, 8);

    const byId = new Map(existing.filter(a => a && a.id != null).map(a => [str(a.id), a]));
    const byVoucher = new Map();
    for (const a of existing) {
      const key = trim(a && a.voucherNo).toUpperCase();
      if (key && !byVoucher.has(key)) byVoucher.set(key, a);
    }
    const resolve = (list, idValue, codeValue, nameValue, codeOf) => {
      const hits = [];
      const add = (x) => { if (x && !hits.some(h => h.id === x.id)) hits.push(x); };
      if (!isEmptyCell(idValue)) add(list.find(x => x && str(x.id) === trim(idValue)));
      if (!isEmptyCell(codeValue)) {
        const wanted = trim(codeValue).toUpperCase();
        add(list.find(x => x && trim(codeOf(x)).toUpperCase() === wanted));
      }
      if (!isEmptyCell(nameValue)) {
        const wanted = normalizeName(nameValue);
        const named = list.filter(x => x && normalizeName(x.name) === wanted);
        if (named.length === 1) add(named[0]);
        else if (named.length > 1) return { ambiguous: named.length };
      }
      return { hit: hits[0] || null, conflict: hits.length > 1 };
    };
    let voucherSeq = 0;
    const usedVouchers = new Set(existing.map(a => trim(a && a.voucherNo).toUpperCase()).filter(Boolean));
    for (const key of usedVouchers) {
      const m = key.match(/(\d+)$/);
      if (m) voucherSeq = Math.max(voucherSeq, parseInt(m[1], 10));
    }
    const nextVoucher = () => {
      let v;
      do { voucherSeq++; v = 'عهدة-' + String(voucherSeq).padStart(4, '0'); }
      while (usedVouchers.has(v.toUpperCase()));
      usedVouchers.add(v.toUpperCase());
      return v;
    };
    const seenInFile = new Map();

    for (const row of parsed.objects) {
      if (row.empty) { result.summary.emptyRows++; continue; }
      result.summary.total++;
      const v = row.values;
      const errors = [];
      const warnings = [];
      const present = (k) => k in v && !isEmptyCell(v[k]);

      const date = dateOnly(v.date);
      if (!isValidDateStr(date)) errors.push('تاريخ السلفة لازم يكون بصيغة YYYY-MM-DD');
      const amount = parseNumber(v.amount);
      if (amount == null || amount <= 0) errors.push('مبلغ السلفة لازم يكون رقم أكبر من صفر');
      let settledScalar = null;
      if (present('settled')) {
        settledScalar = parseNumber(v.settled);
        if (settledScalar == null || settledScalar < 0) errors.push('المسوّى لازم يكون رقم صفر أو أكتر');
      }
      const settledDate = present('settledDate') ? dateOnly(v.settledDate) : '';
      if (settledDate && !isValidDateStr(settledDate)) errors.push('تاريخ التسوية مش سليم (YYYY-MM-DD)');
      const dueDate = present('dueDate') ? dateOnly(v.dueDate) : '';
      if (dueDate && !isValidDateStr(dueDate)) errors.push('تاريخ الاستحقاق مش سليم (YYYY-MM-DD)');

      const partyRes = resolve(parties, v.partyId, v.partyCode, v.party, x => x.code);
      let party = partyRes.hit;
      if (partyRes.ambiguous) errors.push('اسم الجهة «' + shortText(v.party) + '» موجود أكتر من مرة — اكتب كود الجهة');
      else if (partyRes.conflict) errors.push('معرف/كود/اسم الجهة مش لنفس الجهة');
      else if (!party) {
        errors.push('الجهة مش موجودة: «' + shortText(v.party || v.partyCode || v.partyId || '—') +
          '» — استورد الجهات الأول أو اكتب كودها صح');
      }

      let project = null;
      if (present('project') || present('projectCode') || present('projectId')) {
        const r = resolve(projects, v.projectId, v.projectCode, v.project,
          x => x.code || projectCodeFallback({ projects }, x));
        if (r.ambiguous) errors.push('اسم المشروع موجود أكتر من مرة — اكتب كود المشروع');
        else if (r.conflict) errors.push('معرف/كود/اسم المشروع مش لنفس المشروع');
        else if (!r.hit) errors.push('المشروع مش موجود: «' +
          shortText(v.project || v.projectCode || v.projectId) + '»');
        else project = r.hit;
      }

      let account = null;
      if (present('account') || present('accountId')) {
        const r = resolve(accounts, v.accountId, null, v.account, x => x.code);
        if (r.ambiguous) errors.push('اسم حساب الصرف موجود أكتر من مرة — اكتب معرف الحساب (accountId)');
        else if (r.conflict) errors.push('معرف واسم حساب الصرف مش لنفس الحساب');
        else if (!r.hit) errors.push('حساب الصرف مش موجود: «' +
          shortText(v.account || v.accountId) + '»');
        else account = r.hit;
      }

      const cashPosted = present('cashPosted') ? parseYesNo(v.cashPosted) : null;
      if (present('cashPosted') && cashPosted == null) {
        errors.push('قيمة «اترحلت نقديًا؟ (cashPosted)» لازم تكون نعم أو لا');
      }
      if (cashPosted === true && !account) {
        errors.push('سلفة مترحلة نقديًا (cashPosted) لازم لها حساب صرف');
      }
      const legacy = present('legacyAdvance') ? parseYesNo(v.legacyAdvance) : null;
      if (present('legacyAdvance') && legacy == null) {
        errors.push('قيمة «سلفة قديمة؟ (legacyAdvance)» لازم تكون نعم أو لا');
      }

      const settlements = present('settlements')
        ? parseAdvanceSettlements(v.settlements, limits, errors) : null;
      if (settlements) {
        for (const st of settlements) {
          if (st.accountId && accounts.length &&
              !accounts.some(a => a && str(a.id) === str(st.accountId))) {
            errors.push('حساب تسوية «' + shortText(st.accountId) + '» مش موجود');
          }
          if (st.projectId && projects.length &&
              !projects.some(pr => pr && str(pr.id) === str(st.projectId))) {
            errors.push('مشروع تسوية «' + shortText(st.projectId) + '» مش موجود');
          }
        }
      }
      let settledTotal = settledScalar;
      if (settlements) {
        const sum = money2(settlements.reduce((t, x) => t + x.amount, 0));
        /* زي Logic: الرقم القديم الأكبر يتحول فرقه لتسوية سابقة */
        settledTotal = settledScalar != null ? Math.max(sum, settledScalar) : sum;
      }
      if (amount != null && settledTotal != null && settledTotal > amount + 0.005) {
        errors.push('المسوّى أكبر من مبلغ السلفة');
      }
      if (present('remaining') && amount != null && settledTotal != null) {
        const rem = parseNumber(v.remaining);
        if (rem != null && Math.abs(rem - (amount - settledTotal)) > 0.005) {
          warnings.push('عمود المتبقي مش مساوي المبلغ ناقص المسوّى — اعتمدنا المبلغ والمسوّى');
        }
      }

      const voucherNo = trim(v.voucherNo);
      const fileId = trim(v.id);
      const entry = {
        rowNumber: row.rowNumber, status: 'error',
        name: party ? str(party.name) : trim(v.party), code: voucherNo, phone: '',
        matchId: null, matchReason: null, errors, warnings, item: null
      };
      result.preview.push(entry);
      if (errors.length) { result.summary.errors++; continue; }

      const match = (fileId && byId.get(fileId)) ||
        (voucherNo && byVoucher.get(voucherNo.toUpperCase())) || null;
      const matchReason = match ? (fileId && byId.get(fileId) === match ? 'id' : 'voucher') : null;
      const fileKey = fileId ? 'id:' + fileId
        : voucherNo ? 'voucher:' + voucherNo.toUpperCase()
          : 'row:' + row.rowNumber;
      if (seenInFile.has(fileKey) || (match && seenInFile.has('match:' + match.id))) {
        entry.status = 'duplicate';
        entry.matchId = match ? match.id : null;
        entry.matchReason = 'file-' + (matchReason || 'voucher');
        warnings.push('نفس السلفة مكررة داخل الملف نفسه — هيتم تخطيها');
        result.summary.duplicates++;
        result.summary.skipped++;
        continue;
      }
      seenInFile.set(fileKey, row.rowNumber);
      if (match) seenInFile.set('match:' + match.id, row.rowNumber);

      const build = (base) => {
        const item = base ? clonePlain(base) : {};
        item.id = match ? match.id : (fileId || idFactory());
        item.voucherNo = voucherNo || (match && match.voucherNo) || nextVoucher();
        item.date = date;
        item.partyId = party.id;
        item.projectId = project ? project.id : (present('project') || present('projectCode') || present('projectId') ? null : (item.projectId || null));
        item.amount = money2(amount);
        item.purpose = present('purpose') ? trim(v.purpose) : str(item.purpose);
        if (present('notes') || !match) item.notes = trim(v.notes);
        item.dueDate = dueDate || (present('dueDate') ? '' : (item.dueDate || ''));
        if (account) item.accountId = account.id;
        else if (present('account') || present('accountId')) item.accountId = null;
        else if (!match) item.accountId = null;
        if (present('paymentMethod')) item.paymentMethod = trim(v.paymentMethod);
        else if (!match) item.paymentMethod = item.accountId ? 'كاش' : '';
        const wantedCash = cashPosted != null ? cashPosted
          : (match ? match.cashPosted === true : null);
        if (wantedCash === true && item.accountId) {
          item.cashPosted = true;
          item.legacyAdvance = legacy != null ? legacy
            : (match && match.legacyAdvance != null ? match.legacyAdvance === true : false);
        } else {
          item.cashPosted = false;
          item.legacyAdvance = legacy === true || wantedCash == null || legacy == null
            ? (legacy != null ? legacy : true) : false;
          if (legacy == null && wantedCash === false) item.legacyAdvance = true;
          if (legacy === false && wantedCash === false) item.legacyAdvance = false;
        }
        if (item.legacyAdvance && item.cashPosted) {
          warnings.push('السلفة معلّمة قديمة ومترحلة نقديًا معًا — هتتحسب حركة خزينة مرة واحدة');
        }
        if (!item.cashPosted) {
          warnings.push(item.legacyAdvance
            ? 'سلفة قديمة/افتتاحية — مش هتتحسب حركة خزينة'
            : 'سلفة غير مرحّلة نقديًا — مش هتتحسب حركة خزينة لحد ما تترحل');
        }
        if (settlements) {
          item.settlements = settlements.map((st, i) => {
            const out = Object.assign({}, st);
            if (!out.id) out.id = item.id + ':settlement-' + (i + 1);
            if (out.type === 'cash_return' && !out.accountId) out.accountId = item.accountId;
            if (!out.projectId && out.type !== 'cash_return') out.projectId = item.projectId;
            return out;
          });
          const sum = money2(item.settlements.reduce((t, x) => t + x.amount, 0));
          if (settledTotal != null && settledTotal > sum + 0.005) {
            item.settlements.push({
              id: item.id + ':legacy-settlement',
              date: settledDate || date, amount: money2(settledTotal - sum),
              type: 'deduction', accountId: null, projectId: item.projectId,
              category: 'تسوية سابقة', notes: '', legacySettlement: true
            });
          }
          item.settled = money2(settledTotal || 0);
          const dates = item.settlements.map(x => x.date).filter(Boolean).sort();
          item.settledDate = settledDate || (dates.length ? dates[dates.length - 1] : '');
        } else if (settledScalar != null) {
          item.settled = money2(settledScalar);
          item.settledDate = settledDate || item.settledDate || '';
          item.settlements = settledScalar > 0
            ? [{ id: item.id + ':legacy-settlement',
                date: item.settledDate || date, amount: money2(settledScalar),
                type: 'deduction', accountId: null, projectId: item.projectId,
                category: 'تسوية سابقة', notes: '', legacySettlement: true }]
            : [];
        } else if (!match) {
          item.settled = 0;
          item.settledDate = settledDate || '';
          item.settlements = [];
        }
        return item;
      };

      if (match && duplicateMode === 'skip') {
        entry.status = 'duplicate';
        entry.matchId = match.id;
        entry.matchReason = matchReason;
        entry.code = match.voucherNo || voucherNo;
        entry.item = build(match); // للعرض فقط
        warnings.push('سلفة موجودة أصلًا بنفس ' + (matchReason === 'id' ? 'المعرف' : 'رقم الإذن') + ' — هيتم تخطيها');
        result.summary.duplicates++;
        result.summary.skipped++;
        continue;
      }
      const item = build(match);
      entry.item = item;
      entry.code = item.voucherNo;
      entry.matchId = match ? match.id : null;
      entry.matchReason = matchReason;
      entry.status = match ? 'update' : 'new';
      if (match) result.summary.updates++; else result.summary.new++;
      result.itemsToSave.push(item);
    }
    result.ok = result.errors.length === 0;
    return result;
  }

  function makeDataset(id, title, section, columns, rows, extra) {
    return Object.assign({
      id, title, section,
      sheetName: sanitizeSheetName(title),
      columns, rows
    }, extra || {});
  }
  /** تحويل dataset لشيت جاهز لـmakeXlsx (العناوين أول صف) */
  function datasetToSheet(dataset) {
    return {
      name: dataset.sheetName || dataset.title,
      rows: [arr(dataset.columns)].concat(arr(dataset.rows)),
      rtl: true
    };
  }
  const datasetsToSheets = (datasets) => arr(datasets).map(datasetToSheet);

  /**
   * exportDatasets(state, Logic, options?) -> [dataset]
   * كل dataset: { id, title, sheetName, columns, rows, section }
   * section مفتاح صلاحية إنجليزي (clients/suppliers/contractors/
   * employees/workers/projects/billings/checks/accounts/advances/
   * warehouse/vouchers) لربط الواجهة بالصلاحيات مباشرة.
   * rows بيانات فقط (بدون صف العناوين — columns هي العناوين).
   * الأقسام: clients/suppliers/contractors/employees/workers/projects/
   * billings/checks/accounts/accountMovements/advances/
   * warehouseMaterials/stockMoves/transactions.
   * الأرقام رقمية والتواريخ نص ISO. لا تشمل باسوردات ولا مستخدمين
   * ولا مرفقات أبدًا. options: { includeTransactions=true,
   * includeArchived=true, only: [ids] }.
   * يستخدم Logic لحساب الأرصدة إن توفر، وإلا بديل آمن بنفس الاتجاهات.
   */
  function exportDatasets(state, Logic, options) {
    const s = state || {};
    const L = Logic || {};
    const opts = options || {};
    const includeArchived = opts.includeArchived !== false;
    const parties = arr(s.parties);
    const projects = arr(s.projects);
    const accounts = arr(s.accounts);
    const partyById = byIdMap(parties);
    const projectById = byIdMap(projects);
    const accountById = byIdMap(accounts);
    const materialById = byIdMap(arr(s.materials));
    const keep = (item) => includeArchived || !(item && item.archived === true);
    const partyName = (id) => (partyById.get(id) || {}).name || '';
    const partyCode = (id) => (partyById.get(id) || {}).code || '';
    const projectName = (id) => (projectById.get(id) || {}).name || '';
    const projectCode = (project) => (typeof L.projectCodeOf === 'function'
      ? tryLogic(() => L.projectCodeOf(s, project), projectCodeFallback(s, project))
      : projectCodeFallback(s, project));
    const projectCodeById = (id) => (projectById.get(id) ? projectCode(projectById.get(id)) : '');
    const partyBalance = (party) => (typeof L.partyBalance === 'function'
      ? tryLogic(() => L.partyBalance(s, party.id), fallbackPartyBalance(s, party))
      : fallbackPartyBalance(s, party));
    /* مدفوع/متبقي المستخلص من Logic دائمًا (مش paid الخام)، وبديل
     * بنفس القاعدة لو Logic مش متاح */
    const billingPaidValue = (b) => (typeof L.billingPaid === 'function'
      ? tryLogic(() => L.billingPaid(s, b), fallbackBillingPaid(s, b))
      : fallbackBillingPaid(s, b));
    const billingRemainingValue = (b) => (typeof L.billingRemaining === 'function'
      ? tryLogic(() => L.billingRemaining(s, b),
          money2(numOr(b.net != null ? b.net : b.gross) - billingPaidValue(b)))
      : money2(numOr(b.net != null ? b.net : b.gross) - billingPaidValue(b)));
    const advCash = advanceCashMovements(s, L);
    const obligations = obligationsForReport(s, L, opts.today);
    const billingById = byIdMap(arr(s.billings));

    const datasets = [];

    /* --- الجهات بأنواعها --- */
    const partyDatasetDefs = [
      ['clients', 'client', 'العملاء'], ['suppliers', 'supplier', 'الموردين'],
      ['contractors', 'contractor', 'المقاولين'], ['employees', 'employee', 'الموظفين والمهندسين'],
      ['workers', 'worker', 'العمال']
    ];
    for (const [id, kind, title] of partyDatasetDefs) {
      const isStaff = kind === 'employee' || kind === 'worker';
      const columns = ['الكود', 'الاسم', 'رقم الموبايل'];
      if (!isStaff) columns.push('الرقم الضريبي', 'النشاط');
      else columns.push('الوظيفة / المسمى');
      if (kind === 'worker') columns.push('اليومية (جنيه)');
      if (isStaff) columns.push('المشروع المرتبط', 'كود المشروع');
      columns.push(isStaff ? 'سلف / عهد قديمة (جنيه)' : 'رصيد أول المدة (جنيه)');
      if (!isStaff) columns.push('مهلة السداد (يوم)');
      columns.push('الرصيد الحالي (موجب = لينا عنده، سالب = علينا له)', 'الحالة', 'ملاحظات');

      const rows = parties.filter(p => p && p.kind === kind && keep(p))
        .slice()
        .sort((a, b) => str(a.code).localeCompare(str(b.code)) ||
          str(a.name).localeCompare(str(b.name), 'ar'))
        .map((p) => {
          const row = [str(p.code), str(p.name), str(p.phone)];
          if (!isStaff) row.push(str(p.taxNo), str(p.activity));
          else row.push(str(p.jobTitle || p.activity));
          if (kind === 'worker') row.push(money2(p.dailyWage));
          if (isStaff) row.push(projectName(p.projectId), projectCodeById(p.projectId));
          row.push(money2(p.openingBalance));
          if (!isStaff) row.push(numOr(p.creditDays));
          row.push(money2(partyBalance(p)), archivedLabel(p), str(p.notes));
          return row;
        });
      datasets.push(makeDataset(id, title, id, columns, rows));
    }

    /* --- المشاريع --- */
    {
      const columns = ['كود المشروع', 'اسم المشروع', 'العميل', 'قيمة العقد (جنيه)',
        'المحصل (جنيه)', 'المدفوع (جنيه)', 'المستحق علينا (جنيه)',
        'المتبقي من قيمة العقد (جنيه)', 'قيمة المستخلصات المعتمدة (جنيه)',
        'خطة التكلفة (جنيه)', 'تكلفة المواد من المخزن (جنيه)',
        'التكلفة الفعلية (جنيه)', 'الربح المتوقع (جنيه)', 'صافي النقدي (جنيه)',
        'احتجاز عند العملاء (جنيه)', 'احتجاز محتجزينه (جنيه)',
        'تاريخ البدء', 'تاريخ التسليم / الانتهاء', 'الحالة', 'ملاحظات'];
      const rows = projects.filter(keep).slice()
        .sort((a, b) => str(a.name).localeCompare(str(b.name), 'ar'))
        .map((pr) => {
          const fallback = (() => {
            let received = 0;
            let paid = 0;
            for (const tx of arr(s.transactions)) {
              if (tx.cancelled) continue;
              for (const al of arr(tx.allocations)) {
                if (al.projectId !== pr.id) continue;
                if (tx.kind === 'receipt') received += numOr(al.amount);
                else if (tx.kind === 'payment') paid += numOr(al.amount);
              }
            }
            const contractValue = numOr(pr.contractValue);
            let owed = 0;
            let certified = 0;
            for (const b of arr(s.billings)) {
              if (b.projectId !== pr.id || b.status === 'rejected') continue;
              if (b.kind === 'client_cert') certified += numOr(b.net != null ? b.net : b.gross);
              else owed += Math.max(0, billingRemainingValue(b));
            }
            return {
              contractValue, received: money2(received), paid: money2(paid),
              owed: money2(owed), remaining: Math.max(0, contractValue - received),
              certified: money2(certified), plannedCost: 0, materialsCost: 0,
              actualCost: money2(paid),
              expectedProfit: money2(contractValue - paid),
              net: money2(received - paid),
              retentionHeldForUs: 0, retentionHeldByUs: 0
            };
          })();
          const sum = typeof L.projectSummary === 'function'
            ? tryLogic(() => L.projectSummary(s, pr.id), fallback) : fallback;
          return [
            projectCode(pr), str(pr.name), partyName(pr.clientId),
            money2(sum.contractValue), money2(sum.received), money2(sum.paid),
            money2(sum.owed), money2(sum.remaining), money2(sum.certified),
            money2(sum.plannedCost), money2(sum.materialsCost),
            money2(sum.actualCost), money2(sum.expectedProfit), money2(sum.net),
            money2(sum.retentionHeldForUs), money2(sum.retentionHeldByUs),
            dateOnly(pr.startDate), dateOnly(pr.deliveryDate || pr.endDate),
            archivedLabel(pr), str(pr.notes)
          ];
        });
      datasets.push(makeDataset('projects', 'المشاريع', 'projects', columns, rows));
    }

    /* --- المستخلصات والفواتير --- */
    {
      const columns = ['الرقم', 'النوع', 'التاريخ', 'تاريخ الاستحقاق', 'الجهة', 'كود الجهة',
        'المشروع', 'كود المشروع', 'الإجمالي (جنيه)', 'الاحتجاز (جنيه)',
        'خصم ضريبة (جنيه)', 'ضريبة قيمة مضافة (جنيه)', 'الصافي (جنيه)',
        'المدفوع / المحصل (جنيه)', 'المتبقي (جنيه)', 'الحالة', 'الوصف',
        'معرف المستخلص (id)'];
      const rows = arr(s.billings).filter(keep).slice()
        .sort((a, b) => str(a.date).localeCompare(str(b.date)) ||
          str(a.number).localeCompare(str(b.number)))
        .map((b) => {
          const net = money2(b.net != null ? b.net : b.gross);
          const paid = billingPaidValue(b);
          const remaining = billingRemainingValue(b);
          return [
            str(b.number), labelOf(BILLING_KIND_LABELS, b.kind), dateOnly(b.date),
            dateOnly(b.dueDate), partyName(b.partyId), partyCode(b.partyId),
            projectName(b.projectId), projectCodeById(b.projectId),
            money2(b.gross), money2(b.retention), money2(b.taxWithheld),
            money2(b.vat), net, money2(paid), money2(remaining),
            labelOf(STATUS_LABELS, b.status), str(b.description), str(b.id)
          ];
        });
      datasets.push(makeDataset('billings', 'المستخلصات والفواتير', 'billings', columns, rows));
    }

    /* --- الشيكات --- */
    {
      const columns = ['رقم الشيك', 'الاتجاه', 'الجهة', 'كود الجهة', 'المشروع', 'كود المشروع',
        'البنك / الحساب', 'المبلغ (جنيه)', 'تاريخ الإصدار', 'تاريخ الاستحقاق',
        'الحالة', 'ملاحظات', 'معرف المستخلص المرتبط (billingId)',
        'رقم المستخلص المرتبط', 'حسابه في الالتزامات'];
      const rows = arr(s.checks).slice()
        .sort((a, b) => str(a.dueDate).localeCompare(str(b.dueDate)))
        .map((c) => {
          const linked = c.billingId ? billingById.get(c.billingId) : null;
          const obligationNote = !c.billingId
            ? 'شيك مستقل — يتحسب في الالتزامات لو صادر وغير مسدد'
            : !linked
              ? 'مرتبط بمستخلص غير موجود — راجع الربط؛ لا يتحسب مرتين'
              : c.direction === 'out'
                ? 'محسوب ضمن متبقي المستخلص المرتبط — لا يتحسب مرتين، والزائد عن المتبقي بس التزام إضافي'
                : 'مرتبط بمستخلص — تحصيله لا يتحسب مرتين';
          return [
            str(c.checkNo),
            c.direction === 'in' ? 'وارد (لينا)' : c.direction === 'out' ? 'صادر (علينا)' : str(c.direction),
            partyName(c.partyId), partyCode(c.partyId),
            projectName(c.projectId), projectCodeById(c.projectId),
            str(c.bankName || (accountById.get(c.accountId) || {}).name),
            money2(c.amount), dateOnly(c.issueDate || c.date), dateOnly(c.dueDate),
            labelOf(STATUS_LABELS, c.status), str(c.notes),
            str(c.billingId), linked ? str(linked.number) : '', obligationNote
          ];
        });
      datasets.push(makeDataset('checks', 'الشيكات', 'checks', columns, rows, {
        meta: { obligationsTotal: obligations.total, obligationsSource: obligations.source,
          linkedChecksNotDoubleCounted: arr(s.checks).filter(c => c && c.billingId).length }
      }));
    }

    /* --- الحسابات المالية --- */
    {
      const columns = ['اسم الحساب', 'النوع', 'البنك / الجهة', 'رقم الحساب', 'العملة',
        'رصيد أول المدة (بعملة الحساب)', 'إجمالي داخل (بعملة الحساب)',
        'إجمالي خارج (بعملة الحساب)', 'الرصيد الحالي (بعملة الحساب)',
        'الرصيد بالجنيه بسعر معلن (للمقارنة فقط)', 'الحالة'];
      const rows = accounts.slice()
        .sort((a, b) => str(a.name).localeCompare(str(b.name), 'ar'))
        .map((a) => {
          /* داخل/خارج = سطور السندات + حركات السلف النقدية (نفس مصدر
           * شيت الحركات تحت)، فالرصيد يطابق آخر رصيد جارٍ دائمًا */
          const txMv = fallbackAccountMovements(s, a.id);
          let inn = txMv.in;
          let out = txMv.out;
          for (const m of advCash) {
            if (m.accountId !== a.id) continue;
            inn += m.in;
            out += m.out;
          }
          if (typeof L.guaranteeCashMovements === 'function') {
            for (const m of tryLogic(() => L.guaranteeCashMovements(s, a.id), []) || []) {
              inn += numOr(m.in);
              out += numOr(m.out);
            }
          }
          const mv = { in: money2(inn), out: money2(out) };
          const balance = money2(numOr(a.openingBalance) + mv.in - mv.out);
          const currency = typeof L.currencyCodeOf === 'function'
            ? tryLogic(() => L.currencyCodeOf(a), str(a.currency) || 'EGP')
            : (str(a.currency) || 'EGP');
          const fxRates = (s.settings && s.settings.fxRates) || {};
          const egpBalance = currency === 'EGP' ? balance
            : (numOr(fxRates[currency]) > 0 ? money2(balance * numOr(fxRates[currency])) : '');
          return [
            str(a.name), labelOf(ACCOUNT_TYPE_LABELS, a.type), str(a.bankName),
            str(a.accountNo), currency, money2(a.openingBalance),
            money2(mv.in), money2(mv.out), money2(balance), egpBalance,
            a.active === false ? 'موقوف' : 'نشط'
          ];
        });
      datasets.push(makeDataset('accounts', 'الخزينة والبنوك والمحافظ', 'accounts', columns, rows));
    }

    /* --- حركات الخزينة والبنوك: صف لكل سطر حساب --- */
    {
      const columns = ['التاريخ', 'رقم الإذن', 'النوع', 'الحساب', 'طريقة الدفع',
        'الجهة', 'المشروع', 'البيان', 'المسؤول عن الصرف', 'التصنيف',
        'داخل (بعملة الحساب)', 'خارج (بعملة الحساب)',
        'رصيد الحساب بعد الحركة (بعملة الحساب)', 'عملة الحساب'];
      const running = new Map(accounts.map(a => [a.id, numOr(a.openingBalance)]));
      const movementRows = [];
      const events = [];
      const txs = arr(s.transactions).filter(t => t && !t.cancelled).slice()
        .sort((a, b) => str(a.date).localeCompare(str(b.date)) ||
          str(a.voucherNo).localeCompare(str(b.voucherNo)) ||
          str(a.id).localeCompare(str(b.id)));
      for (const tx of txs) {
        const allocs = arr(tx.allocations);
        const partyNames = [...new Set(allocs.map(al => partyName(al.partyId)).filter(Boolean))].join('، ');
        const projectNames = [...new Set(allocs.map(al => projectName(al.projectId)).filter(Boolean))].join('، ');
        for (const line of arr(tx.lines)) {
          const amount = money2(line.amount);
          const dir = accountLineDirection(tx, line);
          events.push({
            date: tx.date, voucherNo: tx.voucherNo, kind: tx.kind,
            accountId: line.accountId, method: line.method,
            partyNames, projectNames, description: tx.description,
            responsible: tx.responsible, category: tx.category,
            in: dir === 'in' ? amount : 0, out: dir === 'out' ? amount : 0,
            sortId: str(tx.id)
          });
        }
      }
      /* حركات سلف نقدية مرحّلة (cashPosted) — القديمة مش هنا */
      for (const m of advCash) {
        events.push({
          date: m.date, voucherNo: m.voucherNo, kind: m.kind,
          accountId: m.accountId, method: m.method || m.paymentMethod,
          partyNames: partyName(m.partyId), projectNames: projectName(m.projectId),
          description: m.description, responsible: m.responsible,
          category: m.category, in: m.in, out: m.out,
          sortId: 'advance:' + str(m.advanceId)
        });
      }
      if (typeof L.guaranteeCashMovements === 'function') {
        for (const a of accounts) {
          for (const m of tryLogic(() => L.guaranteeCashMovements(s, a.id), []) || []) {
            events.push({
              date: m.date, voucherNo: m.voucherNo || '', kind: 'guarantee',
              accountId: a.id, method: 'خطاب ضمان',
              partyNames: partyName(m.partyId), projectNames: projectName(m.projectId),
              description: m.description || 'حركة غطاء / عمولة خطاب ضمان',
              responsible: '', category: 'خطابات ضمان',
              in: numOr(m.in), out: numOr(m.out),
              sortId: 'guarantee:' + str(m.guaranteeId) + ':' + str(m.date)
            });
          }
        }
      }
      events.sort((a, b) => str(a.date).localeCompare(str(b.date)) ||
        str(a.voucherNo).localeCompare(str(b.voucherNo)) ||
        str(a.sortId).localeCompare(str(b.sortId)));
      for (const ev of events) {
        const account = accountById.get(ev.accountId);
        const before = running.has(ev.accountId) ? running.get(ev.accountId) : 0;
        const after = money2(before + ev.in - ev.out);
        running.set(ev.accountId, after);
        movementRows.push([
          dateOnly(ev.date), str(ev.voucherNo),
          labelOf(Object.assign({}, TX_KIND_LABELS, {
            advance: 'سلفة / عهدة', advance_settlement: 'رد نقدي من تسوية سلفة',
            guarantee: 'خطاب ضمان'
          }), ev.kind),
          account ? str(account.name) : str(ev.accountId), str(ev.method),
          ev.partyNames, ev.projectNames, str(ev.description), str(ev.responsible),
          str(ev.category), money2(ev.in), money2(ev.out), after,
          account ? str(account.currency || 'EGP') : 'EGP'
        ]);
      }
      datasets.push(makeDataset('accountMovements', 'حركات الخزينة والبنوك', 'accounts', columns, movementRows));
    }

    /* --- السلف والعهد --- */
    {
      const columns = ['رقم الإذن', 'التاريخ', 'الجهة', 'كود الجهة', 'نوع الجهة',
        'المشروع', 'كود المشروع', 'المبلغ (جنيه)', 'المسوّى (جنيه)',
        'المتبقي عليه (جنيه)', 'تاريخ التسوية', 'تاريخ الاستحقاق', 'الغرض', 'الحالة',
        'حساب الصرف', 'معرف حساب الصرف (accountId)',
        'طريقة الدفع (paymentMethod)', 'اترحلت نقديًا؟ (cashPosted)',
        'سلفة قديمة؟ (legacyAdvance)', 'التسويات (settlements)',
        'معرف السلفة (id)', 'معرف الجهة (partyId)', 'معرف المشروع (projectId)',
        'ملاحظات'];
      const rows = arr(s.advances).slice()
        .sort((a, b) => str(a.date).localeCompare(str(b.date)))
        .map((adv) => {
          const settled = typeof L.settledValue === 'function'
            ? tryLogic(() => L.settledValue(adv), settledAmount(adv)) : settledAmount(adv);
          const remaining = money2(numOr(adv.amount) - settled);
          const party = partyById.get(adv.partyId);
          const settlements = settlementsOf(adv).map(cleanSettlement);
          return [
            str(adv.voucherNo), dateOnly(adv.date), partyName(adv.partyId),
            partyCode(adv.partyId), party ? labelOf(PARTY_KIND_LABELS, party.kind) : '',
            projectName(adv.projectId), projectCodeById(adv.projectId),
            money2(adv.amount), money2(settled), remaining,
            advanceSettledDate(adv), dateOnly(adv.dueDate), str(adv.purpose),
            remaining <= 0 ? 'مسوّاة بالكامل' : settled > 0 ? 'مسوّاة جزئيًا' : 'مفتوحة',
            adv.accountId ? str((accountById.get(adv.accountId) || {}).name) : '',
            str(adv.accountId), str(adv.paymentMethod),
            boolLabel(adv.cashPosted === true && !!adv.accountId), boolLabel(isLegacyAdvance(adv)),
            settlements.length ? JSON.stringify(settlements) : '',
            str(adv.id), str(adv.partyId), str(adv.projectId), str(adv.notes)
          ];
        });
      datasets.push(makeDataset('advances', 'السلف والعهد', 'advances', columns, rows, {
        meta: { cashMovements: advCash.length,
          cashOut: money2(advCash.reduce((t, m) => t + m.out, 0)),
          cashIn: money2(advCash.reduce((t, m) => t + m.in, 0)) }
      }));
    }

    /* --- المخازن: أرصدة الأصناف --- */
    {
      const columns = ['كود الصنف', 'الصنف', 'الوحدة', 'المخزن / الموقع',
        'الكمية الحالية', 'متوسط التكلفة (جنيه)', 'قيمة المخزون (جنيه)',
        'الحد الأدنى', 'الحالة'];
      let summary = null;
      if (typeof L.stockSummary === 'function') {
        summary = tryLogic(() => L.stockSummary(s), null);
      }
      if (!Array.isArray(summary)) {
        const groups = new Map();
        const groupFor = (mv, locationId) => {
          const key = mv.materialId + '|' + (locationId || 'main');
          if (!groups.has(key)) {
            groups.set(key, {
              materialId: mv.materialId, material: materialById.get(mv.materialId),
              locationId: locationId || 'main',
              locationLabel: !locationId || locationId === 'main'
                ? 'المخزن الرئيسي' : 'مخزن موقع «' + projectName(locationId) + '»',
              qty: 0, value: 0
            });
          }
          return groups.get(key);
        };
        for (const mv of arr(s.stockMoves)) {
          const g = groupFor(mv, mv.locationId || 'main');
          if (mv.kind === 'transfer') {
            g.qty -= numOr(mv.qty);
            g.value -= numOr(mv.amount);
            const dest = groupFor(mv, mv.toLocationId || 'main');
            dest.qty += numOr(mv.qty);
            dest.value += numOr(mv.amount);
          } else {
            const sign = (mv.kind === 'issue' || mv.kind === 'supplier_return') ? -1 : 1;
            g.qty += sign * numOr(mv.qty);
            g.value += sign * numOr(mv.amount);
          }
        }
        summary = [...groups.values()].map(g => Object.assign(g, {
          qty: Math.round(g.qty * 1000) / 1000,
          value: money2(g.value),
          avgCost: g.qty > 0 ? money2(g.value / g.qty) : 0
        }));
      }
      const seenMaterials = new Set(summary.map(r => r.materialId));
      const rows = summary
        .filter(r => keep(r.material || materialById.get(r.materialId) || {}))
        .map((r) => {
          const mat = r.material || materialById.get(r.materialId) || {};
          return [
            str(mat.code), str(mat.name), str(mat.unit), str(r.locationLabel),
            numOr(r.qty), money2(r.avgCost), money2(r.value),
            numOr(mat.minQty), archivedLabel(mat)
          ];
        });
      // أصناف بلا أي حركة تظهر برصيد صفر حتى لا تختفي من التصدير
      for (const mat of arr(s.materials)) {
        if (!mat || seenMaterials.has(mat.id) || !keep(mat)) continue;
        rows.push([str(mat.code), str(mat.name), str(mat.unit), 'المخزن الرئيسي',
          0, 0, 0, numOr(mat.minQty), archivedLabel(mat)]);
      }
      rows.sort((a, b) => str(a[1]).localeCompare(str(b[1]), 'ar') ||
        str(a[3]).localeCompare(str(b[3]), 'ar'));
      datasets.push(makeDataset('warehouseMaterials', 'أرصدة المخازن', 'warehouse', columns, rows));
    }

    /* --- حركات المخازن --- */
    {
      const columns = ['التاريخ', 'الرقم', 'النوع', 'الصنف', 'كود الصنف', 'الوحدة',
        'المخزن / الموقع', 'المخزن المحول إليه', 'المشروع', 'كود المشروع', 'المورد',
        'المستخلص / الفاتورة المرتبطة', 'الكمية', 'سعر الوحدة (جنيه)',
        'القيمة (جنيه)', 'المسؤول', 'ملاحظات'];
      const locationLabel = (locationId) => {
        if (typeof L.locationLabel === 'function') {
          return tryLogic(() => L.locationLabel(s, locationId),
            !locationId || locationId === 'main' ? 'المخزن الرئيسي' : 'مخزن موقع');
        }
        return !locationId || locationId === 'main'
          ? 'المخزن الرئيسي' : 'مخزن موقع «' + projectName(locationId) + '»';
      };
      const rows = arr(s.stockMoves).slice()
        .sort((a, b) => str(a.date).localeCompare(str(b.date)) ||
          str(a.number).localeCompare(str(b.number)))
        .map((mv) => {
          const mat = materialById.get(mv.materialId) || {};
          return [
            dateOnly(mv.date), str(mv.number), labelOf(STOCK_KIND_LABELS, mv.kind),
            str(mat.name), str(mat.code), str(mat.unit),
            locationLabel(mv.locationId),
            mv.toLocationId ? locationLabel(mv.toLocationId) : '',
            projectName(mv.projectId),
            projectCodeById(mv.projectId), partyName(mv.supplierId),
            str(mv.billingId), numOr(mv.qty), money2(mv.unitPrice), money2(mv.amount),
            str(mv.responsible), str(mv.notes || mv.note)
          ];
        });
      datasets.push(makeDataset('stockMoves', 'حركات المخازن', 'warehouse', columns, rows));
    }

    /* --- السندات (اختياري) --- */
    if (opts.includeTransactions !== false) {
      const columns = ['التاريخ', 'رقم الإذن', 'النوع', 'البيان', 'المسؤول',
        'التصنيف', 'الجهات', 'المشاريع', 'الحسابات وطرق الدفع',
        'إجمالي المبلغ (جنيه)', 'الحالة',
        'معرفات المستخلصات المرتبطة (billingId)'];
      const rows = arr(s.transactions).slice()
        .sort((a, b) => str(a.date).localeCompare(str(b.date)) ||
          str(a.voucherNo).localeCompare(str(b.voucherNo)))
        .map((tx) => {
          const allocs = arr(tx.allocations);
          const lines = arr(tx.lines);
          const totalLines = tx.kind === 'transfer'
            ? lines.filter(l => l.dir !== 'in') : lines;
          return [
            dateOnly(tx.date), str(tx.voucherNo), labelOf(TX_KIND_LABELS, tx.kind),
            str(tx.description), str(tx.responsible), str(tx.category),
            [...new Set(allocs.map(al => partyName(al.partyId)).filter(Boolean))].join('، '),
            [...new Set(allocs.map(al => projectName(al.projectId)).filter(Boolean))].join('، '),
            lines.map(l => {
              const acc = accountById.get(l.accountId);
              return (acc ? acc.name : l.accountId) + (l.method ? ' (' + l.method + ')' : '');
            }).join('، '),
            money2(totalLines.reduce((sum, l) => sum + numOr(l.amount), 0)),
            tx.cancelled ? 'ملغي' : 'ساري',
            [...new Set(allocs.map(al => al.billingId).filter(Boolean))].join('، ')
          ];
        });
      datasets.push(makeDataset('transactions', 'السندات', 'vouchers', columns, rows));
    }

    /* --- وضع المحاسب (v23): كل شاشة محاسبية قابلة للتصدير Excel --- */
    {
      const chart = typeof L.effectiveChart === 'function'
        ? tryLogic(() => L.effectiveChart(s), arr(L.CHART)) : arr(L.CHART);
      const typeLabels = L.CHART_TYPES || { asset: 'أصول', liability: 'خصوم',
        equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصروفات' };
      const journal = typeof L.accountantJournal === 'function'
        ? tryLogic(() => L.accountantJournal(s), arr(s.journal)) : arr(s.journal);
      const trial = typeof L.trialBalance === 'function'
        ? tryLogic(() => L.trialBalance(journal), []) : [];
      const trialByCode = new Map(trial.map(r => [String(r.code), r]));
      const entryTypeLabel = (t) => ({ reversal: 'قيد عكسي', opening: 'افتتاحي',
        manual: 'يدوي' }[t] || 'تلقائي');

      datasets.push(makeDataset('chartAccounts', 'دليل الحسابات', 'accountant',
        ['الكود', 'اسم الحساب', 'التصنيف', 'الحساب الرئيسي', 'النوع', 'الحالة',
         'إجمالي مدين (جنيه)', 'إجمالي دائن (جنيه)', 'الرصيد (جنيه)', 'ملاحظات'],
        chart.map(c => {
          const t = trialByCode.get(String(c.code)) || {};
          return [str(c.code), str(c.name), typeLabels[c.type] || str(c.type),
            str(c.parentCode), c.system ? 'نظامي' : 'مضاف بواسطة المحاسب',
            c.active === false ? 'معطّل' : 'نشط',
            money2(t.debit), money2(t.credit), money2(t.balance), str(c.notes)];
        })));

      const journalRows = [];
      for (const e of journal) for (const l of arr(e.lines)) journalRows.push([
        dateOnly(e.date), str(e.voucherNo), entryTypeLabel(e.type),
        str(l.code), str(l.account), str(e.description),
        money2(l.debit), money2(l.credit)]);
      datasets.push(makeDataset('journalEntries', 'القيود اليومية', 'accountant',
        ['التاريخ', 'رقم الإذن / القيد', 'نوع القيد', 'كود الحساب', 'الحساب',
         'البيان', 'مدين (جنيه)', 'دائن (جنيه)'], journalRows));

      datasets.push(makeDataset('trialBalance', 'ميزان المراجعة', 'accountant',
        ['الكود', 'الحساب', 'التصنيف', 'إجمالي مدين (جنيه)', 'إجمالي دائن (جنيه)',
         'رصيد مدين (جنيه)', 'رصيد دائن (جنيه)'],
        trial.map(r => {
          const c = chart.find(x => String(x.code) === String(r.code)) || {};
          const bal = money2(r.balance);
          return [str(r.code), str(r.account), typeLabels[c.type] || '',
            money2(r.debit), money2(r.credit), bal > 0 ? bal : 0, bal < 0 ? -bal : 0];
        }).concat([['', 'الإجمالي', '',
          money2(trial.reduce((x, r) => x + numOr(r.debit), 0)),
          money2(trial.reduce((x, r) => x + numOr(r.credit), 0)), '', '']])));

      const ledgerRows = [];
      if (typeof L.accountLedger === 'function') {
        for (const c of chart) {
          const led = tryLogic(() => L.accountLedger(s, c.code), { rows: [] });
          for (const r of arr(led.rows)) ledgerRows.push([
            str(c.code), str(c.name), dateOnly(r.date), str(r.voucherNo),
            entryTypeLabel(r.type), str(r.description),
            money2(r.debit), money2(r.credit), money2(r.balance)]);
        }
      }
      datasets.push(makeDataset('accountLedgers', 'كشوف الحسابات المحاسبية', 'accountant',
        ['كود الحساب', 'الحساب', 'التاريخ', 'رقم الإذن / القيد', 'نوع القيد',
         'البيان', 'مدين (جنيه)', 'دائن (جنيه)', 'الرصيد الجاري (جنيه)'], ledgerRows));

      const entryDataset = (id, title, entries) => {
        const rows = [];
        for (const e of arr(entries)) for (const l of arr(e.lines)) {
          const c = chart.find(x => String(x.code) === String(l.code)) || {};
          rows.push([str(e.voucherNo), dateOnly(e.date), str(e.description),
            str(l.code), str(c.name || l.code), money2(l.debit), money2(l.credit)]);
        }
        return makeDataset(id, title, 'accountant',
          ['رقم القيد', 'التاريخ', 'البيان', 'كود الحساب', 'الحساب',
           'مدين (جنيه)', 'دائن (جنيه)'], rows);
      };
      datasets.push(entryDataset('openingEntries', 'القيود الافتتاحية', s.openingEntries));
      datasets.push(entryDataset('manualEntries', 'القيود اليدوية', s.manualEntries));

      const closed = str((s.settings || {}).closedThrough);
      const periodRows = [['حالة الفترة', closed ? 'مقفلة لحد ' + closed : 'مفيش فترة مقفلة', '']];
      for (const a of arr(s.auditLog)) {
        if (a.action !== 'period_close' && a.action !== 'period_open') continue;
        periodRows.push([a.action === 'period_close' ? 'إقفال فترة' : 'فتح فترة',
          str(a.label), str(a.at).slice(0, 16).replace('T', ' ') + ' — ' + str(a.actor) +
          (a.details ? ' — ' + str(a.details) : '')]);
      }
      datasets.push(makeDataset('periodClosing', 'إقفال الفترة', 'accountant',
        ['الحدث', 'التفاصيل', 'الوقت ومين عمله'], periodRows));

      const actionLabels = L.AUDIT_ACTION_LABELS || {};
      const entityLabels = L.AUDIT_ENTITY_LABELS || {};
      datasets.push(makeDataset('auditLog', 'سجل التدقيق', 'accountant',
        ['الوقت', 'مين', 'عمل إيه', 'على إيه', 'الاسم / الرقم', 'التفاصيل'],
        arr(s.auditLog).slice()
          .sort((a, b) => str(b.at).localeCompare(str(a.at)))
          .map(a => [str(a.at).slice(0, 19).replace('T', ' '), str(a.actor),
            actionLabels[a.action] || str(a.action),
            entityLabels[a.entityType] || str(a.entityType),
            str(a.label), str(a.details)])));

      const conv = typeof L.convertedLiquidity === 'function'
        ? tryLogic(() => L.convertedLiquidity(s, (s.settings || {}).fxRates || {}),
            { rows: [], totalEgp: 0 }) : { rows: [], totalEgp: 0 };
      datasets.push(makeDataset('currencies', 'العملات والأسعار المعلنة', 'accountant',
        ['العملة', 'الكود', 'الرصيد بعملتها', 'السعر المعلن (جنيه/وحدة)',
         'المحوّل بالجنيه', 'الحسابات'],
        arr(conv.rows).map(r => [str(r.label), str(r.code), money2(r.total),
          r.code === 'EGP' ? 1 : money2(r.rate), r.converted == null ? '' : money2(r.converted),
          arr(r.accounts).map(a => str(a.name) + ' ' + money2(a.balance)).join(' · ')])
          .concat([['الإجمالي المحوّل بالجنيه (للعرض)', '', '', '', money2(conv.totalEgp), '']])));

      const fin = typeof L.financialStatements === 'function'
        ? tryLogic(() => L.financialStatements(s), null) : null;
      if (fin) {
        const stmtRows = (rows, sign) => arr(rows).map(r =>
          [str(r.code), str(r.account), money2(sign * numOr(r.balance))]);
        datasets.push(makeDataset('incomeStatement', 'قائمة الدخل', 'accountant',
          ['الكود', 'الحساب', 'المبلغ (جنيه)'],
          [['', 'الإيرادات', '']].concat(stmtRows(fin.groups.revenue, -1))
            .concat([['', 'إجمالي الإيرادات', money2(fin.revenue)], ['', 'المصروفات', '']])
            .concat(stmtRows(fin.groups.expense, 1))
            .concat([['', 'إجمالي المصروفات', money2(fin.expenses)],
              ['', fin.netProfit >= 0 ? 'صافي الربح' : 'صافي الخسارة', money2(fin.netProfit)]])));
        datasets.push(makeDataset('balanceSheet', 'المركز المالي', 'accountant',
          ['الكود', 'الحساب', 'المبلغ (جنيه)'],
          [['', 'الأصول', '']].concat(stmtRows(fin.groups.asset, 1))
            .concat([['', 'إجمالي الأصول', money2(fin.assets)], ['', 'الخصوم', '']])
            .concat(stmtRows(fin.groups.liability, -1))
            .concat([['', 'إجمالي الخصوم', money2(fin.liabilities)],
              ['', 'حقوق الملكية', '']])
            .concat(stmtRows(fin.groups.equity, -1))
            .concat([['', 'صافي ربح / خسارة الفترة', money2(fin.netProfit)],
              ['', 'إجمالي الخصوم وحقوق الملكية', money2(fin.liabilities + fin.equityWithProfit)],
              ['', fin.balanced ? 'الميزانية متوازنة ✓' : 'فيه فرق — راجع القيود', '']])));
      }

      /* خطة/موازنة المشاريع (بنود حامد المخصصة ضمنها) */
      datasets.push(makeDataset('budgets', 'بنود الخطة والموازنة', 'projects',
        ['المشروع', 'كود المشروع', 'بند الخطة', 'التكلفة المخططة (جنيه)', 'ملاحظات'],
        arr(s.budgets).filter(keep).slice()
          .sort((a, b) => projectName(a.projectId).localeCompare(projectName(b.projectId), 'ar'))
          .map(b => [projectName(b.projectId), projectCodeById(b.projectId),
            str(b.category), money2(b.planned), str(b.notes)])));
    }

    if (Array.isArray(opts.only) && opts.only.length) {
      const wanted = new Set(opts.only);
      return datasets.filter(d => wanted.has(d.id));
    }
    return datasets;
  }

  /* ================= كشف حساب كـdataset ================= */

  const STATEMENT_KIND_LABELS = Object.assign({}, TX_KIND_LABELS, BILLING_KIND_LABELS, {
    retention: 'احتجاز ضمان', advance: 'سلفة / عهدة',
    advance_settlement: 'تسوية سلفة / عهدة',
    advance_deduction: 'خصم من مستحق مقابل عهدة',
    legacy_paid: 'مدفوع / مقبوض سابق',
    stock_issue: 'صرف مواد من المخزن', stock_return: 'مرتجع مواد للمخزن'
  });

  /* بديل مبسط لكشف جهة/مشروع لو Logic مش متاح (نفس اتجاهات statementFor:
   * مستخلص عميل وارد، مستحق غيره منصرف، قبض منصرف، صرف وارد،
   * احتجاز بسطر مستقل، سلف وارد وتسويتها منصرف، مواد المشروع منصرف/وارد) */
  function fallbackStatement(state, type, id) {
    const s = state || {};
    const partyById = byIdMap(arr(s.parties));
    const projectById = byIdMap(arr(s.projects));
    const materialById = byIdMap(arr(s.materials));
    let opening = 0;
    if (type === 'party') {
      const p = partyById.get(id);
      if (p) opening = (p.kind === 'client' || p.kind === 'employee' || p.kind === 'worker')
        ? numOr(p.openingBalance) : -numOr(p.openingBalance);
    }
    const ref = (projectId, partyId) => ({
      projectId: projectId || null,
      projectName: projectId ? (projectById.get(projectId) || {}).name || '' : '',
      projectCode: projectId && projectById.get(projectId)
        ? projectCodeFallback(s, projectById.get(projectId)) : '',
      partyId: partyId || null,
      partyName: partyId ? (partyById.get(partyId) || {}).name || '' : '',
      partyCode: partyId ? (partyById.get(partyId) || {}).code || '' : ''
    });
    const rows = [];
    for (const b of arr(s.billings)) {
      const match = type === 'project' ? b.projectId === id : b.partyId === id;
      if (!match || b.status === 'rejected') continue;
      const net = money2(b.net != null ? b.net : b.gross);
      rows.push(Object.assign({
        date: b.date, voucherNo: b.number || '', kind: b.kind,
        description: b.description || labelOf(BILLING_KIND_LABELS, b.kind),
        responsible: '', category: '',
        in: b.kind === 'client_cert' ? net : 0,
        out: b.kind === 'client_cert' ? 0 : net
      }, ref(b.projectId, b.partyId)));
      const ret = money2(b.retention);
      if (ret > 0) {
        rows.push(Object.assign({
          date: b.date, voucherNo: b.number || '', kind: 'retention',
          description: 'احتجاز ضمان', responsible: '', category: 'احتجازات',
          in: b.kind === 'client_cert' ? ret : 0,
          out: b.kind === 'client_cert' ? 0 : ret
        }, ref(b.projectId, b.partyId)));
      }
      const baseline = billingBaseline(b);
      if (baseline > 0) {
        rows.push(Object.assign({
          date: b.date, voucherNo: b.number || '', kind: 'legacy_paid',
          description: b.kind === 'client_cert'
            ? 'مقبوض سابق من المستخلص (قبل سندات البرنامج)'
            : 'مدفوع سابق من المستخلص / الفاتورة (قبل سندات البرنامج)',
          responsible: '', category: 'مدفوع سابق',
          in: b.kind === 'client_cert' ? 0 : baseline,
          out: b.kind === 'client_cert' ? baseline : 0
        }, ref(b.projectId, b.partyId)));
      }
    }
    for (const tx of arr(s.transactions)) {
      if (tx.cancelled) continue;
      const groups = new Map();
      for (const al of arr(tx.allocations)) {
        let inn = 0;
        let out = 0;
        if (type === 'party') {
          if (al.partyId !== id) continue;
          if (tx.kind === 'receipt') out = numOr(al.amount);
          else if (tx.kind === 'payment') inn = numOr(al.amount);
          else continue;
        } else {
          if (al.projectId !== id) continue;
          if (tx.kind === 'receipt') out = numOr(al.amount);
          else if (tx.kind === 'payment' && al.partyId) inn = numOr(al.amount);
          else continue;
        }
        const key = type === 'party' ? (al.projectId || '') : (al.partyId || '');
        if (!groups.has(key)) {
          groups.set(key, {
            inn: 0, out: 0,
            projectId: type === 'party' ? (al.projectId || null) : id,
            partyId: type === 'party' ? id : (al.partyId || null)
          });
        }
        const g = groups.get(key);
        g.inn += inn;
        g.out += out;
      }
      for (const g of groups.values()) {
        rows.push(Object.assign({
          date: tx.date, voucherNo: tx.voucherNo || '', kind: tx.kind,
          description: tx.description || '', responsible: tx.responsible || '',
          category: tx.category || '', in: money2(g.inn), out: money2(g.out)
        }, ref(g.projectId, g.partyId)));
      }
    }
    if (type === 'party') {
      for (const adv of arr(s.advances)) {
        if (adv.partyId !== id) continue;
        rows.push(Object.assign({
          date: adv.date, voucherNo: adv.voucherNo || '', kind: 'advance',
          description: 'سلفة / عهدة أخدها' + (adv.purpose ? ' — ' + adv.purpose : ''),
          responsible: '', category: 'سلف وعهد', in: money2(adv.amount), out: 0
        }, ref(adv.projectId, adv.partyId)));
        const settlements = settlementsOf(adv);
        if (settlements.length) {
          /* كل تسوية بسطرها وتاريخها — نفس مجموع settledAmount */
          for (const st of settlements) {
            if (!(numOr(st.amount) > 0)) continue;
            const label = st.legacySettlement ? 'تسوية سابقة لسلفة / عهدة'
              : st.type === 'cash_return' ? 'رد نقدي من عهدة'
                : st.type === 'deduction' ? 'تسوية عهدة بالخصم من المستحق'
                  : 'تسوية عهدة بمصروف';
            rows.push(Object.assign({
              date: st.date || adv.settledDate || adv.date,
              voucherNo: st.voucherNo || adv.voucherNo || '',
              kind: 'advance_settlement',
              description: label + (st.notes ? ' — ' + st.notes : ''),
              responsible: '', category: st.category || 'سلف وعهد',
              in: 0, out: money2(st.amount)
            }, ref(st.projectId || adv.projectId, adv.partyId)));
            if (st.type === 'deduction' && !st.legacySettlement) {
              rows.push(Object.assign({
                date: st.date || adv.settledDate || adv.date,
                voucherNo: adv.voucherNo || '', kind: 'advance_deduction',
                description: 'خصم من مستحق مقابل عهدة',
                responsible: '', category: st.category || 'سلف وعهد',
                in: money2(st.amount), out: 0
              }, ref(st.projectId || adv.projectId, adv.partyId)));
            }
          }
        } else {
          const settled = settledAmount(adv);
          if (settled > 0) {
            rows.push(Object.assign({
              date: adv.settledDate || adv.date, voucherNo: adv.voucherNo || '',
              kind: 'advance_settlement', description: 'تسوية سلفة / عهدة',
              responsible: '', category: 'سلف وعهد', in: 0, out: money2(settled)
            }, ref(adv.projectId, adv.partyId)));
          }
        }
      }
    }
    if (type === 'project') {
      for (const adv of arr(s.advances)) {
        for (const st of settlementsOf(adv)) {
          if (st.legacySettlement) continue;
          if ((st.projectId || adv.projectId || null) !== id) continue;
          if (st.type !== 'expense' && st.type !== 'deduction') continue;
          rows.push(Object.assign({
            date: st.date || adv.date, voucherNo: adv.voucherNo || '',
            kind: 'advance_settlement',
            description: (st.type === 'expense' ? 'مصروف من عهدة' : 'خصم من مستحق') +
              (st.notes ? ' — ' + st.notes : ''),
            responsible: '', category: st.category || 'سلف وعهد',
            in: st.type === 'deduction' ? money2(st.amount) : 0,
            out: st.type === 'expense' ? money2(st.amount) : 0
          }, ref(id, adv.partyId)));
        }
      }
      for (const mv of arr(s.stockMoves)) {
        if (mv.projectId !== id || (mv.kind !== 'issue' && mv.kind !== 'return')) continue;
        const mat = materialById.get(mv.materialId) || {};
        rows.push(Object.assign({
          date: mv.date, voucherNo: mv.number || '', kind: 'stock_' + mv.kind,
          description: (mv.kind === 'issue' ? 'صرف مواد من المخزن: ' : 'مرتجع مواد للمخزن: ') +
            (mat.name || 'مواد'),
          responsible: mv.responsible || '', category: 'مواد من المخزن',
          in: mv.kind === 'return' ? money2(mv.amount) : 0,
          out: mv.kind === 'issue' ? money2(mv.amount) : 0
        }, ref(mv.projectId, mv.supplierId)));
      }
    }
    rows.sort((a, b) => str(a.date).localeCompare(str(b.date)) ||
      str(a.voucherNo).localeCompare(str(b.voucherNo)));
    let bal = opening;
    let totIn = 0;
    let totOut = 0;
    for (const r of rows) {
      bal = money2(bal + numOr(r.in) - numOr(r.out));
      totIn += numOr(r.in);
      totOut += numOr(r.out);
      r.balance = bal;
    }
    return {
      opening: money2(opening), rows,
      totalIn: money2(totIn), totalOut: money2(totOut),
      net: money2(totIn - totOut), closing: bal
    };
  }

  /**
   * statementDataset(state, Logic, { type, id, title, projectFilter,
   *   partyFilter, from, to, preset, today }) -> dataset واحد + meta
   * type: 'party' | 'project' | 'account'.
   * - حساب مالي: Logic.accountStatement بفترة وفلاتر مشروع/جهة
   *   (projectFilter/partyFilter معرفات، '__none' غير مدعومة هنا لأن
   *   accountStatement لا يعرفها — تُعامل كفلتر معرف عادي).
   * - جهة/مشروع: Logic.statementFor ثم filterStatementByProject/Party
   *   ('__none' = حركات من غير مشروع/جهة)، والفترة from/to أو preset
   *   (Logic.statementPeriodRange) تُصفّي الصفوف مع بقاء الرصيد الجاري
   *   هو الرصيد الرسمي كما في البرنامج.
   * الصفوف تبدأ بسطر «رصيد أول الفترة» وتنتهي بسطر إجماليات/رصيد أخير،
   * وmeta فيها { opening, totalIn, totalOut, net, closing, from, to,
   * filtered } بأرقام الصفوف المعروضة (وclosing الرسمي للحساب/الكشف).
   */
  function statementDataset(state, Logic, options) {
    const s = state || {};
    const L = Logic || {};
    const opts = options || {};
    const type = opts.type;
    const id = opts.id;
    if (!['party', 'project', 'account'].includes(type)) {
      throw new Error('نوع كشف غير معروف: ' + type);
    }
    let from = dateOnly(opts.from);
    let to = dateOnly(opts.to);
    if (!from && !to && opts.preset && typeof L.statementPeriodRange === 'function') {
      const range = tryLogic(() => L.statementPeriodRange(opts.preset, opts.today), null);
      if (range) { from = dateOnly(range.from); to = dateOnly(range.to); }
    }
    if (from && to && from > to) { const x = from; from = to; to = x; }

    const partyById = byIdMap(arr(s.parties));
    const projectById = byIdMap(arr(s.projects));
    const accountById = byIdMap(arr(s.accounts));
    const subjectName = type === 'party' ? (partyById.get(id) || {}).name
      : type === 'project' ? (projectById.get(id) || {}).name
        : (accountById.get(id) || {}).name;
    const title = opts.title || ('كشف حساب ' + (subjectName || '')).trim();

    if (type === 'account') {
      let st = null;
      const advCashForAccount = advanceCashMovements(s, L)
        .filter(m => m.accountId === id);
      if (typeof L.accountStatement === 'function' && !advCashForAccount.length) {
        st = tryLogic(() => L.accountStatement(s, id, {
          from, to,
          projectId: opts.projectFilter || '',
          partyId: opts.partyFilter || ''
        }), null);
      }
      if (!st) {
        // بديل: من حركات الحساب نفسها مع رصيد أول فترة
        const acc = accountById.get(id) || {};
        let bal = numOr(acc.openingBalance);
        let opening = null;
        let totIn = 0;
        let totOut = 0;
        const rows = [];
        const events = [];
        const txs = arr(s.transactions).filter(t => t && !t.cancelled).slice()
          .sort((a, b) => str(a.date).localeCompare(str(b.date)) ||
            str(a.voucherNo).localeCompare(str(b.voucherNo)));
        for (const tx of txs) {
          let inn = 0;
          let out = 0;
          const methods = [];
          for (const line of arr(tx.lines)) {
            if (line.accountId !== id) continue;
            if (accountLineDirection(tx, line) === 'in') inn += numOr(line.amount);
            else out += numOr(line.amount);
            if (line.method && !methods.includes(line.method)) methods.push(line.method);
          }
          if (!inn && !out) continue;
          const allocs = arr(tx.allocations);
          events.push({
            date: tx.date, voucherNo: tx.voucherNo || '', kind: tx.kind,
            description: tx.description || '', responsible: tx.responsible || '',
            category: tx.category || '', methods,
            partyIds: [...new Set(allocs.map(a => a.partyId).filter(Boolean))],
            projectIds: [...new Set(allocs.map(a => a.projectId).filter(Boolean))],
            in: inn, out
          });
        }
        /* حركات سلف نقدية مرحّلة — من نفس advanceCashMovements */
        for (const m of advCashForAccount) {
          events.push({
            date: m.date, voucherNo: m.voucherNo, kind: m.kind,
            description: m.description, responsible: m.responsible,
            category: m.category,
            methods: m.method ? [m.method] : [],
            partyIds: m.partyId ? [m.partyId] : [],
            projectIds: m.projectId ? [m.projectId] : [],
            in: m.in, out: m.out
          });
        }
        events.sort((a, b) => str(a.date).localeCompare(str(b.date)) ||
          str(a.voucherNo).localeCompare(str(b.voucherNo)));
        for (const ev of events) {
          const date = dateOnly(ev.date);
          if (from && date < from) { bal = money2(bal + ev.in - ev.out); continue; }
          if (opening === null) opening = bal;
          if (to && date > to) break;
          bal = money2(bal + ev.in - ev.out);
          const show = (!opts.projectFilter || ev.projectIds.includes(opts.projectFilter)) &&
            (!opts.partyFilter || ev.partyIds.includes(opts.partyFilter));
          if (!show) continue;
          totIn += ev.in;
          totOut += ev.out;
          rows.push({
            date: ev.date, voucherNo: ev.voucherNo, kind: ev.kind,
            description: ev.description, responsible: ev.responsible,
            category: ev.category, methods: ev.methods,
            partyNames: ev.partyIds.map(pid => (partyById.get(pid) || {}).name || '').filter(Boolean),
            projectNames: ev.projectIds.map(pid => (projectById.get(pid) || {}).name || '').filter(Boolean),
            in: money2(ev.in), out: money2(ev.out), balance: bal
          });
        }
        if (opening === null) opening = bal;
        st = {
          opening: money2(opening), rows,
          totalIn: money2(totIn), totalOut: money2(totOut),
          net: money2(totIn - totOut), closing: bal,
          filtered: !!(opts.projectFilter || opts.partyFilter)
        };
      }
      const columns = ['التاريخ', 'رقم الإذن', 'النوع', 'البيان', 'الجهة', 'المشروع',
        'طريقة الدفع', 'المسؤول', 'التصنيف', 'داخل (جنيه)', 'خارج (جنيه)', 'الرصيد (جنيه)'];
      const rows = [['', '', '', 'رصيد أول الفترة', '', '', '', '', '', '', '', money2(st.opening)]];
      for (const r of arr(st.rows)) {
        rows.push([
          dateOnly(r.date), str(r.voucherNo), labelOf(STATEMENT_KIND_LABELS, r.kind),
          str(r.description), arr(r.partyNames).join('، '), arr(r.projectNames).join('، '),
          arr(r.methods).join('، '), str(r.responsible), str(r.category),
          money2(r.in), money2(r.out), money2(r.balance)
        ]);
      }
      rows.push(['', '', '', 'إجمالي الفترة المعروضة / رصيد آخر الفترة', '', '', '', '', '',
        money2(st.totalIn), money2(st.totalOut), money2(st.closing)]);
      return makeDataset('statement-account-' + id, title, 'accounts', columns, rows, {
        meta: {
          type, id, from, to, filtered: !!st.filtered,
          opening: money2(st.opening), totalIn: money2(st.totalIn),
          totalOut: money2(st.totalOut), net: money2(st.net),
          closing: money2(st.closing)
        }
      });
    }

    /* جهة / مشروع */
    let st = null;
    if (typeof L.statementFor === 'function') {
      st = tryLogic(() => L.statementFor(s, { type, id }), null);
    }
    if (!st) st = fallbackStatement(s, type, id);

    let shown = arr(st.rows);
    let filtered = false;
    if (type === 'party' && opts.projectFilter) {
      filtered = true;
      if (typeof L.filterStatementByProject === 'function') {
        const f = tryLogic(() => L.filterStatementByProject(st, opts.projectFilter), null);
        shown = f ? arr(f.rows) : shown.filter(r =>
          opts.projectFilter === '__none' ? !r.projectId : r.projectId === opts.projectFilter);
      } else {
        shown = shown.filter(r =>
          opts.projectFilter === '__none' ? !r.projectId : r.projectId === opts.projectFilter);
      }
    }
    if (type === 'project' && opts.partyFilter) {
      filtered = true;
      if (typeof L.filterStatementByParty === 'function') {
        const f = tryLogic(() => L.filterStatementByParty(st, opts.partyFilter), null);
        shown = f ? arr(f.rows) : shown.filter(r =>
          opts.partyFilter === '__none' ? !r.partyId : r.partyId === opts.partyFilter);
      } else {
        shown = shown.filter(r =>
          opts.partyFilter === '__none' ? !r.partyId : r.partyId === opts.partyFilter);
      }
    }

    /* رصيد أول الفترة من الصفوف قبل «من» (على الكشف الكامل قبل الفلترة
     * الزمنية، والرصيد الجاري في الصفوف يفضل الرسمي) */
    let periodOpening = money2(st.opening);
    if (from) {
      let bal = numOr(st.opening);
      for (const r of arr(st.rows)) {
        if (dateOnly(r.date) < from) bal = money2(bal + numOr(r.in) - numOr(r.out));
      }
      periodOpening = bal;
    }
    if (from || to) {
      filtered = true;
      shown = shown.filter(r => {
        const d = dateOnly(r.date);
        return (!from || d >= from) && (!to || d <= to);
      });
    }
    const totalIn = money2(shown.reduce((sum, r) => sum + numOr(r.in), 0));
    const totalOut = money2(shown.reduce((sum, r) => sum + numOr(r.out), 0));

    const columns = ['التاريخ', 'الرقم / رقم الإذن', 'النوع', 'البيان',
      'المشروع', 'كود المشروع', 'الجهة', 'كود الجهة',
      'داخل (جنيه)', 'خارج (جنيه)', 'الرصيد (جنيه)', 'المسؤول', 'التصنيف'];
    const rows = [['', '', '', 'رصيد أول الفترة', '', '', '', '', '', '', periodOpening, '', '']];
    for (const r of shown) {
      rows.push([
        dateOnly(r.date), str(r.voucherNo), labelOf(STATEMENT_KIND_LABELS, r.kind),
        str(r.description), str(r.projectName), str(r.projectCode),
        str(r.partyName), str(r.partyCode),
        money2(r.in), money2(r.out), money2(r.balance),
        str(r.responsible), str(r.category)
      ]);
    }
    rows.push(['', '', '', 'إجمالي المعروض / الرصيد الرسمي الأخير', '', '', '', '',
      totalIn, totalOut, money2(st.closing), '', '']);
    const statementSection = type === 'project' ? 'projects'
      : ({ client: 'clients', supplier: 'suppliers', contractor: 'contractors',
          employee: 'employees', worker: 'workers' })[(partyById.get(id) || {}).kind] || 'clients';
    return makeDataset('statement-' + type + '-' + id, title, statementSection, columns, rows, {
      meta: {
        type, id, from, to, filtered,
        opening: periodOpening, totalIn, totalOut,
        net: money2(totalIn - totalOut), closing: money2(st.closing)
      }
    });
  }

  /* ================= أسماء ملفات آمنة ================= */

  /**
   * safeFilenamePart(s, fallback?): جزء اسم ملف آمن — يحذف رموز
   * Windows الممنوعة والمسارات، ويحوّل المسافات لشرطات، ويقص 60 حرفًا.
   * الحروف العربية تبقى كما هي.
   */
  function safeFilenamePart(s, fallback) {
    let out = str(s)
      .replace(/[<>:\"\/\\|?*\u0000-\u001F]/g, ' ')
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/-+/g, '-')
      .replace(/^[-._]+|[-._]+$/g, '');
    if (out.length > 60) out = out.slice(0, 60).replace(/[-._]+$/, '');
    return out || fallback || 'export';
  }

  /** datedFilename(base, ext, date?) -> «الاسم-2026-12-18.xlsx» */
  function datedFilename(base, ext, date) {
    const cleanExt = str(ext).replace(/^\.+/, '').replace(/[^\p{L}\p{N}]/gu, '') || 'xlsx';
    const day = localDateStr(date) || localDateStr(new Date());
    return safeFilenamePart(base) + '-' + day + '.' + cleanExt;
  }
  const exportFilename = datedFilename;

  return {
    // ZIP
    crc32, zipStore, unzipStore, unzip,
    // XLSX
    makeXlsx, parseXlsx, sanitizeSheetName,
    // CSV
    makeCsv, parseCsv,
    // تطبيع وتحويل
    normalizeHeader, normalizeName, normalizePhone,
    parseNumber, parseBoolean,
    // استيراد الجهات
    IMPORT_TYPES, templateRows, templateSheet, planPartyImport,
    GENERIC_IMPORT_TYPES, genericTemplateRows, planBudgetImport, planChartImport,
    planAdvanceImport, IMPORT_LIMITS, validateImportRows,
    advanceCashMovements, obligationsForReport,
    // تصدير
    exportDatasets, statementDataset, datasetToSheet, datasetsToSheets,
    // أسماء ملفات
    safeFilenamePart, datedFilename, exportFilename
  };
});
