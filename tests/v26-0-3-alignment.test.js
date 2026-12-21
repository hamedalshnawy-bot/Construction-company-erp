const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');

test('26.0.3 النص المساعد تحت الخانة لا داخل التسمية', () => {
  assert.match(app, /function field\(label,inner,hint\)\{[\s\S]*?return '<div class="field"><label>'\+esc\(label\)\+'<\/label>'\+inner/);
  assert.match(app, /hint\?'<div class="hint field-hint">'\+esc\(hint\)\+'<\/div>'/);
  assert.doesNotMatch(app, /<label>'\+label\+' <span class="hint">/);
});

test('26.0.3 منطقة تسمية ثابتة وارتفاع خانة موحد', () => {
  assert.match(css, /--field-label-h:51px/);
  assert.match(css, /--field-control-h:56px/);
  assert.match(css, /\.field>label\{\s*display:flex;align-items:flex-end;\s*min-height:var\(--field-label-h\)/);
  assert.match(css, /\.field>input:not\(\[type=\"hidden\"\]\),\.field>select,\.field>textarea,[\s\S]*?height:var\(--field-control-h\)/);
  assert.match(css, /\.form-grid\{align-items:start/);
  assert.match(css, /\.dyn-row\{align-items:start/);
});

test('26.0.3 شبكة سطر السند وزر الحذف لا تزحم الخانات', () => {
  assert.match(css, /\.dyn-row\{position:relative;padding-inline-end:78px\}/);
  assert.match(css, /\.dyn-row\.alloc\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/);
  assert.match(css, /\.dyn-row\.line\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
  assert.match(css, /\.dyn-row>\.btn-remove\{[^}]*position:absolute;top:65px;inset-inline-end:14px/);
  assert.match(css, /@media \(max-width:1250px\)\{\s*\.dyn-row\.alloc\{grid-template-columns:repeat\(3/);
  assert.match(css, /\.form-grid\.journal-line\{grid-template-columns:minmax\(0,2fr\) minmax\(0,1fr\) minmax\(0,1fr\) 150px\}/);
});

test('26.0.3 تسميات السند المزدحمة مختصرة وشرحها مساعد', () => {
  assert.match(app, /<label>مستخلص \/ فاتورة \(اختياري\)<\/label>/);
  assert.match(app, /<label>نوع الضريبة<\/label>[\s\S]*لو طبيعة السطر سداد ضرائب/);
  assert.match(app, /<label>سعر التحويل<\/label>/);
});
