'use strict';
/* اختبارات وحدة الاستيراد/التصدير: node --test tests/data-transfer.test.js */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const DT = require('../src/shared/data-transfer');
const Logic = require('../src/shared/logic');

/* بناء ZIP مضغوط deflate يدويًا لمحاكاة ملفات Excel الحقيقية */
function zipDeflate(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data), 'utf8');
    const compressed = zlib.deflateRawSync(data);
    const crc = DT.crc32(new Uint8Array(data));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + compressed.length;
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, ...centrals, eocd]));
}

/* ---------------- ZIP ---------------- */

test('crc32 قيمة معروفة', () => {
  assert.strictEqual(DT.crc32('123456789'), 0xCBF43926);
  assert.strictEqual(DT.crc32(new Uint8Array(0)), 0);
});

test('zipStore/unzipStore دورة كاملة بأسماء عربية', async () => {
  const zip = DT.zipStore([
    { name: 'xl/workbook.xml', data: '<workbook/>' },
    { name: 'ملف عربي.txt', data: new Uint8Array([1, 2, 3, 250]) }
  ]);
  assert.strictEqual(zip[0], 0x50); // P
  assert.strictEqual(zip[1], 0x4B); // K
  const files = DT.unzipStore(zip);
  assert.strictEqual(files.length, 2);
  assert.strictEqual(Buffer.from(files[0].data).toString(), '<workbook/>');
  assert.strictEqual(files[1].name, 'ملف عربي.txt');
  assert.deepStrictEqual([...files[1].data], [1, 2, 3, 250]);
  const asyncFiles = await DT.unzip(zip);
  assert.strictEqual(asyncFiles.length, 2);
});

test('unzipStore وunzip يفكان deflate (ملفات Excel)', async () => {
  const zip = zipDeflate([{ name: 'a.txt', data: 'نص مضغوط '.repeat(100) }]);
  const sync = DT.unzipStore(zip); // Node zlib
  assert.strictEqual(Buffer.from(sync[0].data).toString(), 'نص مضغوط '.repeat(100));
  const asyncFiles = await DT.unzip(zip);
  assert.strictEqual(Buffer.from(asyncFiles[0].data).toString(), 'نص مضغوط '.repeat(100));
});

test('ZIP تالف يرمي خطأ واضح', () => {
  assert.throws(() => DT.unzipStore(new Uint8Array([1, 2, 3])), /مش ZIP صالح/);
  const zip = DT.zipStore([{ name: 'a.txt', data: 'hello' }]);
  const corrupted = new Uint8Array(zip);
  corrupted[35] ^= 0xFF; // داخل البيانات
  assert.throws(() => DT.unzipStore(corrupted), /CRC|تالف/);
  assert.throws(() => DT.zipStore([{ name: '../evil', data: 'x' }]), /غير صالح/);
});

/* ---------------- XLSX كتابة/قراءة ---------------- */

test('makeXlsx/parseXlsx: أرقام رقمية ونصوص عربية وحماية صيغ', async () => {
  const bytes = DT.makeXlsx([{
    name: 'العملاء',
    rows: [
      ['الكود', 'الاسم', 'الرصيد', 'ملاحظات'],
      ['CLI-0001', 'شركة النور', 1234.5, '=SUM(A1:A2)'],
      ['CLI-0002', 'مورد <حديد> & "صلب"', -50, '+201012345678'],
      ['CLI-0003', null, 0, '@mention'],
      ['CLI-0004', 'تاريخ', new Date(2026, 11, 18), true]
    ]
  }]);
  const sheets = await DT.parseXlsx(bytes);
  assert.strictEqual(sheets.length, 1);
  assert.strictEqual(sheets[0].name, 'العملاء');
  const rows = sheets[0].rows;
  assert.deepStrictEqual(rows[0], ['الكود', 'الاسم', 'الرصيد', 'ملاحظات']);
  assert.strictEqual(rows[1][2], 1234.5);
  assert.strictEqual(typeof rows[1][2], 'number');
  assert.strictEqual(rows[1][3], "'=SUM(A1:A2)"); // محمي من حقن الصيغ
  assert.strictEqual(rows[2][1], 'مورد <حديد> & "صلب"'); // XML escape سليم
  assert.strictEqual(rows[2][2], -50); // الرقم السالب لا يتغير
  assert.strictEqual(rows[2][3], "'+201012345678");
  assert.strictEqual(rows[3][1], null);
  assert.strictEqual(rows[3][3], "'@mention");
  assert.strictEqual(rows[4][2], '2026-12-18'); // Date -> ISO عند القراءة
  assert.strictEqual(rows[4][3], true);
});

test('makeXlsx: بنية OOXML وتنسيق (RTL/تجميد/فلتر/عنوان)', () => {
  const bytes = DT.makeXlsx([
    { name: 'شيت/غير:صالح؟', rows: [['أ', 'ب'], [1, 2]], widths: [30, 12] },
    { name: 'شيت غير صالح', rows: [['x']] },
    { name: 'اسم طويل جدًا يتعدى واحد وثلاثين حرفًا بالتأكيد هنا', rows: [] }
  ]);
  const files = Object.fromEntries(DT.unzipStore(bytes)
    .map(f => [f.name, Buffer.from(f.data).toString()]));
  assert.ok(files['[Content_Types].xml'].includes('spreadsheetml.sheet.main'));
  assert.ok(files['xl/workbook.xml'].includes('r:id="rId1"'));
  assert.ok(files['xl/styles.xml'].includes('FF1F3864')); // خلفية العنوان الكحلية
  const sheet1 = files['xl/worksheets/sheet1.xml'];
  assert.ok(sheet1.includes('rightToLeft="1"'));
  assert.ok(sheet1.includes('state="frozen"'));
  assert.ok(sheet1.includes('<autoFilter ref="A1:B2"/>'));
  assert.ok(sheet1.includes('width="30"'));
  assert.ok(sheet1.includes('s="1"')); // نمط العنوان bold
  // أسماء الشيتات منظفة ومفردة ومقصوصة 31
  const names = [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]*)"/g)].map(m => m[1]);
  assert.strictEqual(new Set(names.map(n => n.toLowerCase())).size, 3);
  assert.ok(names.every(n => n.length <= 31 && !/[\[\]:*?\/\\]/.test(n)));
});

test('parseXlsx: sharedStrings وصيغة مخزنة وخلايا متناثرة وboolean', async () => {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const files = [
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0"?><workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="بيانات" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: 'xl/sharedStrings.xml', data: `<?xml version="1.0"?><sst xmlns="${ns}" count="3" uniqueCount="3"><si><t>الاسم</t></si><si><r><t>شركة </t></r><r><t>النور</t></r></si><si><t xml:space="preserve"> نص بمسافات </t></si></sst>` },
    { name: 'xl/worksheets/sheet1.xml', data: `<?xml version="1.0"?><worksheet xmlns="${ns}"><sheetData>` +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>42</v></c></row>' +
      '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3"><f>SUM(C1:C2)</f><v>100.5</v></c>' +
      '<c r="C3" t="b"><v>1</v></c><c r="D3" t="str"><f>CONCAT(A3)</f><v>نتيجة</v></c>' +
      '<c r="E3"><f>NOW()</f></c></row>' +
      '</sheetData></worksheet>' }
  ];
  // مرة stored ومرة deflate كما يفعل Excel
  for (const bytes of [DT.zipStore(files), zipDeflate(files)]) {
    const sheets = await DT.parseXlsx(bytes);
    assert.strictEqual(sheets[0].name, 'بيانات');
    assert.deepStrictEqual(sheets[0].rows[0], ['الاسم', null, 42]);
    assert.deepStrictEqual(sheets[0].rows[1], []); // صف فارغ في المنتصف يبقى
    assert.deepStrictEqual(sheets[0].rows[2], ['شركة النور', 100.5, true, 'نتيجة', null]);
  }
  await assert.rejects(() => DT.parseXlsx(DT.zipStore([{ name: 'x.txt', data: 'y' }])),
    /مش XLSX صالح/);
});

/* ---------------- CSV ---------------- */

test('makeCsv/parseCsv دورة كاملة مع اقتباس وأسطر داخلية', () => {
  const rows = [
    ['الاسم', 'الملاحظات', 'المبلغ'],
    ['شركة النور', 'فيها, فاصلة و"اقتباس"', 1500.5],
    ['سطرين', 'أول\nثاني', -20],
    ['=صيغة', '', null]
  ];
  const csv = DT.makeCsv(rows);
  assert.ok(!csv.startsWith('\uFEFF')); // بدون BOM افتراضيًا
  const parsed = DT.parseCsv(csv);
  assert.deepStrictEqual(parsed[0], rows[0]);
  assert.strictEqual(parsed[1][1], 'فيها, فاصلة و"اقتباس"');
  assert.strictEqual(parsed[1][2], '1500.5');
  assert.strictEqual(parsed[2][1], 'أول\nثاني');
  assert.strictEqual(parsed[3][0], "'=صيغة"); // حماية حقن صيغ
  assert.ok(DT.makeCsv(rows, { bom: true }).startsWith('\uFEFF'));
});

test('parseCsv يكتشف ; وtab ويقبل BOM وCRLF', () => {
  assert.deepStrictEqual(
    DT.parseCsv('\uFEFFالاسم;الموبايل\r\nأحمد;01012345678\r\n'),
    [['الاسم', 'الموبايل'], ['أحمد', '01012345678']]);
  assert.deepStrictEqual(
    DT.parseCsv('Name\tPhone\nAhmed\t0101\n'),
    [['Name', 'Phone'], ['Ahmed', '0101']]);
  assert.deepStrictEqual(DT.parseCsv('a,b\r1,2\r'), [['a', 'b'], ['1', '2']]);
  assert.throws(() => DT.parseCsv('a,"b\n'), /اقتباس مش مقفولة/);
});

/* ---------------- تطبيع وأرقام ---------------- */

test('normalizeHeader توحيد عربي وإنجليزي', () => {
  assert.strictEqual(DT.normalizeHeader('إسمُ العَميل'), DT.normalizeHeader('اسم العميل'));
  assert.strictEqual(DT.normalizeHeader('الشركة'), DT.normalizeHeader('الشركه'));
  assert.strictEqual(DT.normalizeHeader('على'), DT.normalizeHeader('علي'));
  assert.strictEqual(DT.normalizeHeader('رقم الموبايل *'), 'رقم الموبايل');
  assert.strictEqual(DT.normalizeHeader('E-Mail Address'), 'e mail address');
  assert.strictEqual(DT.normalizeHeader('الاســـم'), 'الاسم'); // تطويل
  assert.strictEqual(DT.normalizeHeader('كود ١٢٣'), 'كود 123');
});

test('normalizePhone وparseNumber وparseBoolean', () => {
  assert.strictEqual(DT.normalizePhone('+20 101-234-5678'), '01012345678');
  assert.strictEqual(DT.normalizePhone('00201012345678'), '01012345678');
  assert.strictEqual(DT.normalizePhone('١٠١٢٣٤٥٦٧٨'), '01012345678');
  assert.strictEqual(DT.parseNumber('١٬٢٣٤٫٥٦'), 1234.56);
  assert.strictEqual(DT.parseNumber('1,234,567.89 جنيه'), 1234567.89);
  assert.strictEqual(DT.parseNumber('1.234,56'), 1234.56);
  assert.strictEqual(DT.parseNumber('12,5'), 12.5);
  assert.strictEqual(DT.parseNumber('(2,500)'), -2500);
  assert.strictEqual(DT.parseNumber('EGP 750'), 750);
  assert.strictEqual(DT.parseNumber('مش رقم'), null);
  assert.strictEqual(DT.parseNumber(''), null);
  assert.strictEqual(DT.parseNumber(42), 42);
  assert.strictEqual(DT.parseBoolean('نعم'), true);
  assert.strictEqual(DT.parseBoolean('مؤرشف'), true);
  assert.strictEqual(DT.parseBoolean('نشط'), false);
  assert.strictEqual(DT.parseBoolean('يمكن'), null);
});

/* ---------------- قوالب ومخططات ---------------- */

test('IMPORT_TYPES وtemplateRows لكل الأنواع', () => {
  assert.deepStrictEqual(Object.keys(DT.IMPORT_TYPES).sort(),
    ['client', 'contractor', 'employee', 'supplier', 'worker']);
  for (const kind of Object.keys(DT.IMPORT_TYPES)) {
    const type = DT.IMPORT_TYPES[kind];
    assert.ok(type.fields.some(f => f.key === 'name' && f.required));
    const rows = DT.templateRows(kind);
    assert.strictEqual(rows[0].length, type.fields.length);
    assert.strictEqual(rows.length, 2); // عناوين + مثال
    assert.strictEqual(DT.templateRows(kind, { example: false }).length, 1);
  }
  assert.ok(DT.templateRows('worker')[0].some(h => h.includes('اليومية')));
  assert.throws(() => DT.templateRows('nope'), /غير معروف/);
});

/* ---------------- خطة الاستيراد ---------------- */

const existing = () => ([
  { id: 'c1', kind: 'client', code: 'CLI-0001', name: 'شركة النور', phone: '01012345678', taxNo: '111', activity: 'تطوير', openingBalance: 5000, creditDays: 30, notes: 'عميل مهم' },
  { id: 's1', kind: 'supplier', code: 'SUP-0001', name: 'شركة النور', phone: '01012345678' }
]);
const projects = () => ([
  { id: 'p1', code: 'P-100', name: 'عمارة التجمع' },
  { id: 'p2', name: 'برج عين شمس' }
]);

test('planPartyImport: عناوين شائعة «الاسم/الموبايل» وName/Phone لكل الأنواع', () => {
  for (const kind of Object.keys(DT.IMPORT_TYPES)) {
    for (const header of [['الاسم', 'الموبايل'], ['الاسم', 'رقم الموبايل'],
      ['الاسم', 'الهاتف'], ['الاسم', 'التليفون'], ['Name', 'Phone'], ['Name', 'Mobile']]) {
      const plan = DT.planPartyImport({
        kind, rows: [header, ['أحمد محمد', '01012345678']],
        existingParties: [], projects: []
      });
      assert.strictEqual(plan.ok, true, kind + ' ' + header);
      assert.strictEqual(plan.summary.new, 1);
      assert.strictEqual(plan.preview[0].phone, '01012345678');
    }
  }
});

test('planPartyImport: جديد + كود متولد + أرقام عربية وعملة', () => {
  const plan = DT.planPartyImport({
    kind: 'client',
    rows: [
      ['اسم العميل', 'رقم الموبايل', 'رصيد أول المدة', 'مهلة السداد'],
      ['شركة الأفق', '+20 111 222 3344', '١٢٬٥٠٠ جنيه', '٤٥'],
      ['شركة ثانية', '', '1,000.50', '']
    ],
    existingParties: existing(), projects: projects(),
    idFactory: (kind, row) => 'new-' + row
  });
  assert.strictEqual(plan.ok, true);
  assert.deepStrictEqual(plan.summary,
    { total: 2, new: 2, duplicates: 0, updates: 0, errors: 0, skipped: 0, emptyRows: 0 });
  assert.strictEqual(plan.itemsToSave[0].id, 'new-2');
  assert.strictEqual(plan.itemsToSave[0].code, 'CLI-0002'); // بعد CLI-0001 الموجود
  assert.strictEqual(plan.itemsToSave[0].phone, '01112223344');
  assert.strictEqual(plan.itemsToSave[0].openingBalance, 12500);
  assert.strictEqual(plan.itemsToSave[0].creditDays, 45);
  assert.strictEqual(plan.itemsToSave[1].code, 'CLI-0003');
  assert.strictEqual(plan.itemsToSave[1].openingBalance, 1000.5);
});

test('planPartyImport: مطابقة كود/موبايل/اسم داخل نفس النوع فقط + skip', () => {
  const plan = DT.planPartyImport({
    kind: 'client',
    rows: [
      ['الكود', 'الاسم', 'الموبايل'],
      ['cli-0001', 'اسم مختلف', ''],              // بالكود
      ['', 'اسم آخر', '00201012345678'],          // بالموبايل المنظف
      ['', 'شركه النّور', '']                      // بالاسم المنظف
    ],
    existingParties: existing(), projects: []
  });
  // الصفان الثاني والثالث تكرار داخل الملف لنفس الجهة بعد الأول
  assert.strictEqual(plan.preview[0].status, 'duplicate');
  assert.strictEqual(plan.preview[0].matchReason, 'code');
  assert.strictEqual(plan.preview[0].matchId, 'c1');
  assert.strictEqual(plan.itemsToSave.length, 0);
  assert.strictEqual(plan.summary.duplicates, 3);
  assert.strictEqual(plan.summary.skipped, 3);

  // نفس الاسم والموبايل لكن مورد موجود — لا يطابق عند استيراد عملاء جدد
  const plan2 = DT.planPartyImport({
    kind: 'supplier',
    rows: [['الاسم', 'الموبايل'], ['شركة النور', '01012345678']],
    existingParties: existing(), projects: []
  });
  assert.strictEqual(plan2.preview[0].matchId, 's1'); // المورد نفسه

  const plan3 = DT.planPartyImport({
    kind: 'contractor',
    rows: [['الاسم', 'الموبايل'], ['شركة النور', '01012345678']],
    existingParties: existing(), projects: []
  });
  assert.strictEqual(plan3.preview[0].status, 'new'); // نوع مختلف = جديد
  assert.strictEqual(plan3.itemsToSave[0].code, 'CON-0001');
});

test('planPartyImport: update يدمج بدون مسح فارغ ويحافظ على id/code/kind', () => {
  const before = existing();
  const snapshot = JSON.stringify(before);
  const plan = DT.planPartyImport({
    kind: 'client', duplicateMode: 'update',
    rows: [
      ['الكود', 'الاسم', 'الموبايل', 'النشاط', 'مهلة السداد', 'ملاحظات'],
      ['CLI-9999', 'شركة النور', '01012345678', '', '60', '']
    ],
    existingParties: before, projects: []
  });
  assert.strictEqual(plan.preview[0].status, 'update');
  assert.strictEqual(plan.preview[0].matchReason, 'phone');
  const item = plan.itemsToSave[0];
  assert.strictEqual(item.id, 'c1');
  assert.strictEqual(item.code, 'CLI-0001'); // كود الملف المختلف لا يغير الموجود
  assert.strictEqual(item.kind, 'client');
  assert.strictEqual(item.activity, 'تطوير'); // فارغ في الملف لا يمسح
  assert.strictEqual(item.notes, 'عميل مهم');
  assert.strictEqual(item.creditDays, 60); // قيمة موجودة تتحدث
  assert.strictEqual(item.openingBalance, 5000);
  assert.strictEqual(JSON.stringify(before), snapshot); // لم يُعدّل الأصل
  assert.ok(plan.preview[0].warnings.some(w => w.includes('الكود')));
});

test('planPartyImport: تكرار داخل الملف نفسه يُكشف ويُتخطى', () => {
  const plan = DT.planPartyImport({
    kind: 'worker',
    rows: [
      ['الاسم', 'الموبايل', 'اليومية'],
      ['عامل أول', '01012345678', '350'],
      ['عامل أول', '01199998888', '400'],   // نفس الاسم
      ['عامل ثالث', '01012345678', '300']   // نفس الموبايل
    ],
    existingParties: [], projects: []
  });
  assert.deepStrictEqual(plan.preview.map(p => p.status), ['new', 'duplicate', 'duplicate']);
  assert.strictEqual(plan.preview[1].matchReason, 'file-name');
  assert.strictEqual(plan.preview[2].matchReason, 'file-phone');
  assert.strictEqual(plan.itemsToSave.length, 1);
  assert.strictEqual(plan.itemsToSave[0].dailyWage, 350);
});

test('planPartyImport: أخطاء صفًا صفًا وصفوف فارغة', () => {
  const plan = DT.planPartyImport({
    kind: 'worker',
    rows: [
      ['الاسم', 'الموبايل', 'اليومية', 'كود المشروع'],
      ['', '01012345678', '350', ''],                 // اسم فارغ
      ['عامل', '123', '350', ''],                      // موبايل قصير
      ['عامل', '0101234567', '350', ''],               // موبايل مصري 10 أرقام
      ['عامل', '', 'مش رقم', ''],                     // يومية غير صالحة
      ['عامل', '', '-100', ''],                        // يومية سالبة
      ['عامل', '', '350', 'P-999'],                    // مشروع غير موجود
      [],
      ['عامل سليم', '', '350', 'P-100']
    ],
    existingParties: [], projects: projects()
  });
  assert.strictEqual(plan.ok, true); // الخطة قابلة للتنفيذ جزئيًا
  assert.strictEqual(plan.summary.errors, 6);
  assert.strictEqual(plan.summary.new, 1);
  assert.strictEqual(plan.summary.emptyRows, 1);
  assert.strictEqual(plan.itemsToSave[0].projectId, 'p1');
  assert.ok(plan.preview[0].errors.some(e => e.includes('الاسم فارغ')));
  assert.ok(plan.preview[5].errors.some(e => e.includes('المشروع مش موجود')));
  assert.strictEqual(plan.preview[6].rowNumber, 9); // الصف الفارغ لا يدخل المعاينة
});

test('planPartyImport: ربط مشروع بالاسم للموظف وأعمدة إنجليزية وكائنات', () => {
  const plan = DT.planPartyImport({
    kind: 'employee',
    rows: [
      ['Name', 'Job Title', 'Project Name', 'Archived'],
      ['مهندس أحمد', 'مهندس موقع', 'برج عين شمس', 'لا']
    ],
    existingParties: [], projects: projects()
  });
  assert.strictEqual(plan.itemsToSave[0].projectId, 'p2');
  assert.strictEqual(plan.itemsToSave[0].jobTitle, 'مهندس موقع');
  assert.strictEqual(plan.itemsToSave[0].activity, 'مهندس موقع');
  assert.strictEqual(plan.itemsToSave[0].archived, undefined);

  const objPlan = DT.planPartyImport({
    kind: 'supplier',
    rows: [{ 'الاسم': 'مورد كائنات', phone: '01012345678', 'مهلة السداد': '30' }],
    existingParties: [], projects: []
  });
  assert.strictEqual(objPlan.summary.new, 1);
  assert.strictEqual(objPlan.itemsToSave[0].creditDays, 30);

  const noName = DT.planPartyImport({
    kind: 'client', rows: [['الموبايل'], ['01012345678']],
    existingParties: [], projects: []
  });
  assert.strictEqual(noName.ok, false);
  assert.ok(noName.errors[0].includes('عمود الاسم'));
  assert.strictEqual(DT.planPartyImport({ kind: 'x', rows: [] }).ok, false);
});

test('قالب الاستيراد يمر في الخطة (بدون صف المثال)', async () => {
  for (const kind of Object.keys(DT.IMPORT_TYPES)) {
    const rows = DT.templateRows(kind, { example: false });
    rows.push(rows[0].map((_, i) => (i === 1 ? 'جهة اختبار ' + kind : '')));
    const bytes = DT.makeXlsx([{ name: DT.IMPORT_TYPES[kind].sheetName, rows }]);
    const sheets = await DT.parseXlsx(bytes);
    const plan = DT.planPartyImport({
      kind, rows: sheets[0].rows, existingParties: [], projects: []
    });
    assert.strictEqual(plan.ok, true, kind);
    assert.strictEqual(plan.summary.new, 1, kind);
  }
});

/* ---------------- تصدير ---------------- */

function demoState() {
  return {
    accounts: [
      { id: 'cash', name: 'خزينة المكتب', type: 'cash', openingBalance: 100000, active: true },
      { id: 'bank', name: 'بنك مصر', type: 'bank', bankName: 'بنك مصر', accountNo: '12345', openingBalance: 500000, active: true }
    ],
    parties: [
      { id: 'client1', kind: 'client', code: 'CLI-0001', name: 'عميل التجمع', phone: '01012345678', openingBalance: 0, creditDays: 30 },
      { id: 'sup1', kind: 'supplier', code: 'SUP-0001', name: 'مورد أسمنت', openingBalance: 0 },
      { id: 'con1', kind: 'contractor', code: 'CON-0001', name: 'مقاول خرسانات', openingBalance: 0 },
      { id: 'emp1', kind: 'employee', code: 'EMP-0001', name: 'مهندس أحمد', jobTitle: 'مهندس موقع', openingBalance: 0 },
      { id: 'wrk1', kind: 'worker', code: 'WRK-0001', name: 'عامل بناء', jobTitle: 'بنا', dailyWage: 350, projectId: 'p1', openingBalance: 0 }
    ],
    projects: [{ id: 'p1', code: 'P-100', name: 'عمارة التجمع', clientId: 'client1', contractValue: 2000000, startDate: '2026-09-01' }],
    budgets: [{ id: 'b1', projectId: 'p1', category: 'مواد', planned: 900000 }],
    billings: [
      { id: 'bl1', kind: 'client_cert', partyId: 'client1', projectId: 'p1', number: 'م-1', date: '2026-10-01', dueDate: '2026-10-31', gross: 1000000, net: 940000, status: 'approved' },
      { id: 'bl2', kind: 'supplier_invoice', partyId: 'sup1', projectId: 'p1', number: 'ف-1', date: '2026-11-01', dueDate: '2026-12-01', gross: 300000, net: 297000, status: 'approved' }
    ],
    advances: [{ id: 'a1', voucherNo: 'عهدة-0001', date: '2026-11-05', partyId: 'con1', projectId: 'p1', amount: 50000, settled: 20000, purpose: 'خامات' }],
    checks: [{ id: 'c1', direction: 'out', checkNo: '99', partyId: 'sup1', projectId: 'p1', bankName: 'بنك مصر', amount: 70000, issueDate: '2026-11-15', dueDate: '2026-12-20', status: 'issued' }],
    materials: [
      { id: 'm1', code: 'MAT-0001', name: 'أسمنت', unit: 'طن', minQty: 5 },
      { id: 'm2', code: 'MAT-0002', name: 'حديد', unit: 'طن', minQty: 2 }
    ],
    stockMoves: [
      { id: 'sm1', number: 'وارد-0001', kind: 'in', materialId: 'm1', locationId: 'main', supplierId: 'sup1', date: '2026-11-02', qty: 100, unitPrice: 3000, amount: 300000 },
      { id: 'sm2', number: 'صرف-0001', kind: 'issue', materialId: 'm1', locationId: 'main', projectId: 'p1', date: '2026-11-10', qty: 40, unitPrice: 3000, amount: 120000 }
    ],
    transactions: [
      { id: 't1', voucherNo: 'قبض-0001', date: '2026-10-15', kind: 'receipt', description: 'دفعة مستخلص', responsible: 'المدير المالي',
        lines: [{ accountId: 'bank', method: 'تحويل بنكي', amount: 800000 }, { accountId: 'cash', method: 'كاش', amount: 100000 }],
        allocations: [{ partyId: 'client1', projectId: 'p1', category: 'مستخلصات', amount: 900000, billingId: 'bl1' }] },
      { id: 't2', voucherNo: 'صرف-0001', date: '2026-11-10', kind: 'payment', description: 'دفعة مورد', responsible: 'أمين الخزينة',
        lines: [{ accountId: 'cash', method: 'كاش', amount: 100000 }],
        allocations: [{ partyId: 'sup1', projectId: 'p1', category: 'مواد', amount: 100000, billingId: 'bl2' }] },
      { id: 't3', voucherNo: 'تحويل-0001', date: '2026-11-12', kind: 'transfer', description: 'تحويل للخزينة', responsible: 'المحاسب',
        lines: [{ accountId: 'bank', method: 'تحويل بنكي', amount: 50000, dir: 'out' },
                { accountId: 'cash', method: 'كاش', amount: 50000, dir: 'in' }],
        allocations: [] }
    ],
    users: [{ id: 'u1', name: 'مدير', passwordHash: 'secret-hash' }],
    settings: { openingPassword: '1234' },
    attachments: [{ id: 'att1', name: 'صورة.jpg', data: 'base64...' }]
  };
}

test('exportDatasets: كل الأقسام وsection مفاتيح صلاحيات إنجليزية', () => {
  const datasets = DT.exportDatasets(demoState(), Logic);
  const byId = Object.fromEntries(datasets.map(d => [d.id, d]));
  assert.deepStrictEqual(datasets.map(d => d.id),
    ['clients', 'suppliers', 'contractors', 'employees', 'workers', 'projects',
     'billings', 'checks', 'accounts', 'accountMovements', 'advances',
     'warehouseMaterials', 'stockMoves', 'transactions',
     'chartAccounts', 'journalEntries', 'trialBalance', 'accountLedgers',
     'openingEntries', 'manualEntries', 'periodClosing', 'auditLog',
     'currencies', 'incomeStatement', 'balanceSheet', 'budgets']);
  const expectedSection = {
    clients: 'clients', suppliers: 'suppliers', contractors: 'contractors',
    employees: 'employees', workers: 'workers', projects: 'projects',
    billings: 'billings', checks: 'checks', accounts: 'accounts',
    accountMovements: 'accounts', advances: 'advances',
    warehouseMaterials: 'warehouse', stockMoves: 'warehouse',
    transactions: 'vouchers', chartAccounts: 'accountant',
    journalEntries: 'accountant', trialBalance: 'accountant',
    accountLedgers: 'accountant', openingEntries: 'accountant',
    manualEntries: 'accountant', periodClosing: 'accountant',
    auditLog: 'accountant', currencies: 'accountant',
    incomeStatement: 'accountant', balanceSheet: 'accountant',
    budgets: 'projects'
  };
  for (const d of datasets) {
    assert.strictEqual(d.section, expectedSection[d.id], d.id);
    assert.ok(d.title && d.sheetName && d.columns.length);
    assert.ok(d.rows.every(r => r.length === d.columns.length), d.id);
  }
  // أرصدة من Logic: عميل 940k-900k، مورد -(297k)+100k
  const clientRow = byId.clients.rows[0];
  assert.strictEqual(clientRow[clientRow.length - 3], 40000);
  const supplierRow = byId.suppliers.rows[0];
  assert.strictEqual(supplierRow[supplierRow.length - 3], -197000);
  // مشروع: محصل/مدفوع/متبقي
  const projectRow = byId.projects.rows[0];
  assert.strictEqual(projectRow[4], 900000);
  assert.strictEqual(projectRow[5], 100000);
  assert.strictEqual(projectRow[7], 1100000);
  // مستخلص عميل: مدفوع مشتق من السندات ومتبقي
  const billingRow = byId.billings.rows[0];
  assert.strictEqual(billingRow[13], 900000);
  assert.strictEqual(billingRow[14], 40000);
  // حسابات: خزينة 100k+100k-100k+50k، بنك 500k+800k-50k
  const cashRow = byId.accounts.rows.find(r => r[0].includes('خزينة'));
  assert.strictEqual(cashRow[8], 150000);
  const bankRow = byId.accounts.rows.find(r => r[0].includes('بنك'));
  assert.strictEqual(bankRow[8], 1250000);
  // حركات حساب: صف لكل سطر، ورصيد أخير لكل حساب يطابق رصيده
  assert.strictEqual(byId.accountMovements.rows.length, 5);
  const lastCash = [...byId.accountMovements.rows].reverse().find(r => r[3].includes('خزينة'));
  assert.strictEqual(lastCash[12], 150000);
  // سلفة: متبقي 30k
  assert.strictEqual(byId.advances.rows[0][9], 30000);
  // مخزن: أسمنت 60 طن بقيمة 180k، وحديد بلا حركة يظهر صفرًا
  const cement = byId.warehouseMaterials.rows.find(r => r[1] === 'أسمنت');
  assert.strictEqual(cement[4], 60);
  assert.strictEqual(cement[6], 180000);
  const iron = byId.warehouseMaterials.rows.find(r => r[1] === 'حديد');
  assert.strictEqual(iron[4], 0);
  assert.strictEqual(byId.stockMoves.rows.length, 2);
  assert.strictEqual(byId.checks.rows[0][7], 70000);
  assert.strictEqual(byId.workers.rows[0][4], 350); // اليومية رقمية
  // لا باسوردات/مستخدمين/مرفقات في أي dataset
  const allText = JSON.stringify(datasets);
  assert.ok(!allText.includes('secret-hash'));
  assert.ok(!allText.includes('1234') || !allText.includes('openingPassword'));
  assert.ok(!allText.includes('base64'));
});

test('exportDatasets بدون Logic (بديل آمن) وخيارات only/بدون سندات', () => {
  const state = demoState();
  const datasets = DT.exportDatasets(state, null);
  const byId = Object.fromEntries(datasets.map(d => [d.id, d]));
  const clientRow = byId.clients.rows[0];
  assert.strictEqual(clientRow[clientRow.length - 3], 40000);
  const cashRow = byId.accounts.rows.find(r => r[0].includes('خزينة'));
  assert.strictEqual(cashRow[8], 150000);
  const cement = byId.warehouseMaterials.rows.find(r => r[1] === 'أسمنت');
  assert.strictEqual(cement[4], 60);

  const only = DT.exportDatasets(state, Logic, { only: ['clients', 'projects'] });
  assert.deepStrictEqual(only.map(d => d.id), ['clients', 'projects']);
  const noTx = DT.exportDatasets(state, Logic, { includeTransactions: false });
  assert.ok(!noTx.some(d => d.id === 'transactions'));
  assert.deepStrictEqual(DT.exportDatasets({}, null).length, 24);
});

test('تصدير كامل إلى XLSX ثم قراءته (أرقام تبقى رقمية)', async () => {
  const datasets = DT.exportDatasets(demoState(), Logic);
  const bytes = DT.makeXlsx(DT.datasetsToSheets(datasets), { title: 'تصدير شامل' });
  const sheets = await DT.parseXlsx(bytes);
  assert.strictEqual(sheets.length, datasets.length);
  const clients = sheets.find(s => s.name === 'العملاء');
  assert.strictEqual(clients.rows[0][1], 'الاسم');
  assert.strictEqual(typeof clients.rows[1][clients.rows[1].length - 3], 'number');
  const movements = sheets.find(s => s.name === 'حركات الخزينة والبنوك');
  assert.strictEqual(movements.rows.length, 6); // عناوين + 5 حركات
});

/* ---------------- كشف الحساب ---------------- */

test('statementDataset: جهة بفلتر مشروع وفترة', () => {
  const state = demoState();
  const ds = DT.statementDataset(state, Logic, { type: 'party', id: 'client1' });
  assert.strictEqual(ds.section, 'clients');
  assert.strictEqual(ds.meta.closing, 40000);
  assert.strictEqual(ds.rows[0][3], 'رصيد أول الفترة');
  const last = ds.rows[ds.rows.length - 1];
  assert.strictEqual(last[10], 40000);

  const filtered = DT.statementDataset(state, Logic, {
    type: 'party', id: 'client1', projectFilter: '__none'
  });
  assert.strictEqual(filtered.meta.totalIn, 0);
  assert.strictEqual(filtered.meta.filtered, true);

  const period = DT.statementDataset(state, Logic, {
    type: 'party', id: 'client1', from: '2026-10-10', to: '2026-10-31'
  });
  assert.strictEqual(period.meta.opening, 940000); // مستخلص قبل الفترة
  assert.strictEqual(period.meta.totalOut, 900000); // قبض داخل الفترة
});

test('statementDataset: مشروع وحساب مالي بفترة وpreset', () => {
  const state = demoState();
  const project = DT.statementDataset(state, Logic, { type: 'project', id: 'p1' });
  assert.strictEqual(project.section, 'projects');
  assert.strictEqual(project.meta.closing, Logic.projectBalance(state, 'p1'));

  const account = DT.statementDataset(state, Logic, {
    type: 'account', id: 'cash', from: '2026-11-01', to: '2026-11-30'
  });
  assert.strictEqual(account.section, 'accounts');
  assert.strictEqual(account.meta.opening, 200000); // 100k افتتاحي + 100k قبض أكتوبر
  assert.strictEqual(account.meta.closing, 150000);
  assert.strictEqual(account.meta.totalOut, 100000);

  const preset = DT.statementDataset(state, Logic, {
    type: 'account', id: 'cash', preset: 'all', today: '2026-12-18'
  });
  assert.strictEqual(preset.meta.closing, Logic.accountBalance(state, 'cash'));

  // بدون Logic: بديل يطابق نفس الأرقام الأساسية
  const fallback = DT.statementDataset(state, null, { type: 'party', id: 'sup1' });
  assert.strictEqual(fallback.meta.closing, -197000);
  const fallbackAccount = DT.statementDataset(state, null, {
    type: 'account', id: 'bank', from: '2026-11-01', to: '2026-11-30'
  });
  assert.strictEqual(fallbackAccount.meta.opening, 1300000);
  assert.strictEqual(fallbackAccount.meta.closing, 1250000);

  assert.throws(() => DT.statementDataset(state, Logic, { type: 'x', id: '1' }),
    /غير معروف/);
});

/* ---------------- أسماء ملفات ---------------- */

test('safeFilenamePart وdatedFilename', () => {
  assert.strictEqual(DT.safeFilenamePart('كشف حساب: عميل/التجمع؟'), 'كشف-حساب-عميل-التجمع');
  assert.strictEqual(DT.safeFilenamePart('  ../..  '), 'export');
  assert.strictEqual(DT.safeFilenamePart('a'.repeat(100)).length, 60);
  assert.strictEqual(
    DT.datedFilename('تصدير العملاء', 'xlsx', new Date(2026, 11, 18)),
    'تصدير-العملاء-2026-12-18.xlsx');
  assert.strictEqual(
    DT.exportFilename('قالب العمال', '.csv', new Date(2026, 0, 5)),
    'قالب-العمال-2026-01-05.csv');
});
