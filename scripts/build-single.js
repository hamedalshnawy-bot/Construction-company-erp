'use strict';
/*
 * build-single.js — تجميع نسخة الملف الواحد (المتصفح) صراحةً.
 *
 * بينتج construction-erp-program.html واحد يشتغل بـ file:// من
 * غير إنترنت ومن غير أي ملفات جنبه:
 *   - CSS الواجهة مضمّن، والخطوط الثمانية مضمّنة data URI.
 *   - ترتيب السكربتات ثابت ومقصود: المنطق المشترك، نقل البيانات،
 *     محول المتصفح (window.api على localStorage)، القاموس، الواجهة.
 *   - الإصدار بييجي من APP_VERSION في browser-api وبيتختم في
 *     الملف (meta + تعليق)، ولو package.json على إصدار تاني
 *     بيطلع تحذير واضح بدل ما يتبني ملف مضلل في صمت.
 *   - الناتج حتمي: مفيش توقيتات، فإعادة البناء من نفس السورس
 *     بتطلع نفس الملف بايت ببايت.
 *
 * الاستخدام:
 *   node scripts/build-single.js [--out <path>] [--root <dir>]
 * أو برمجيًا: require('./scripts/build-single').buildSingle({ out })
 */
const fs = require('fs');
const path = require('path');

const SCRIPT_FILES = [
  'src/shared/logic.js',
  'src/shared/data-transfer.js',
  'src/shared/network-rules.js',
  'src/browser/browser-api.js',
  'src/renderer/i18n.js',
  'src/renderer/ui-helpers.js',
  'src/renderer/app.js'
];
const STYLE_FILE = 'src/renderer/styles.css';
const FONT_DIR = 'src/renderer/fonts';
const ICON_FILE = 'assets/icon.png';
const DEFAULT_OUT = 'construction-erp-program.html';

function readRequired(root, rel) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full))
    throw new Error('ملف مطلوب للتجميع مش موجود: ' + rel);
  return fs.readFileSync(full);
}

/* هروب آمن لتضمين JS جوه <script>: كسر أي </script> أو <!--
 * ممكن يظهر في نصوص/تعليقات مستقبلًا من غير ما يغير المعنى. */
function inlineScript(js) {
  return js
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<!--/g, '<\\!--');
}
function inlineStyle(css) {
  return css.replace(/<\/style/gi, '<\\/style');
}

/* استبدال url("fonts/X.ttf") بـ data URI من نفس مجلد الخطوط،
 * وفشل صريح لو أي خط مذكور في CSS مش موجود على القرص. */
function inlineFonts(root, css) {
  const inlined = [];
  const out = css.replace(/url\(\s*["']?fonts\/([^"')]+)["']?\s*\)/g,
    (match, file) => {
      const buf = readRequired(root, path.join(FONT_DIR, file));
      inlined.push(file);
      return 'url("data:font/ttf;base64,' + buf.toString('base64') + '")';
    });
  if (/url\(\s*(?!["']?data:)/.test(out))
    throw new Error('لسه فيه url() خارجي في CSS بعد تضمين الخطوط');
  return { css: out, fonts: inlined };
}

function detectVersion(root) {
  const api = readRequired(root, 'src/browser/browser-api.js')
    .toString('utf8');
  const m = api.match(/APP_VERSION\s*=\s*'([0-9]+\.[0-9]+\.[0-9]+)'/);
  if (!m) throw new Error('مش لاقي APP_VERSION في browser-api.js');
  return m[1];
}

function buildSingle(options) {
  options = options || {};
  const root = path.resolve(options.root || path.join(__dirname, '..'));
  const out = path.resolve(root, options.out || DEFAULT_OUT);
  const version = detectVersion(root);

  let pkgVersion = '';
  try {
    pkgVersion = JSON.parse(
      readRequired(root, 'package.json').toString('utf8')).version || '';
  } catch (e) { /* التحذير تحت بيغطي غياب الإصدار */ }
  const warnings = [];
  if (pkgVersion && pkgVersion !== version)
    warnings.push('package.json على إصدار ' + pkgVersion +
      ' وbrowser-api على ' + version +
      ' — الملف اتختم بإصدار browser-api، حدّث package.json قبل النشر');

  const style = inlineFonts(root,
    readRequired(root, STYLE_FILE).toString('utf8'));
  const icon = readRequired(root, ICON_FILE).toString('base64');
  const scripts = SCRIPT_FILES.map(rel => ({
    rel,
    code: inlineScript(readRequired(root, rel).toString('utf8'))
  }));

  const html = '<!DOCTYPE html>\n'
    + '<!-- construction-erp-program.html — نسخة الملف الواحد '
    + 'إصدار ' + version + ' — اتبنت بـ scripts/build-single.js '
    + 'من renderer + shared + browser-api، وبتشتغل file:// '
    + 'من غير إنترنت. البيانات بتتحفظ في localStorage على الجهاز. -->\n'
    + '<html lang="ar" dir="rtl">\n<head>\n'
    + '<meta charset="UTF-8">\n'
    + '<meta name="viewport" content="width=device-width, initial-scale=1.0">\n'
    + '<meta name="app-version" content="' + version + '">\n'
    + '<meta http-equiv="Content-Security-Policy" content="'
    + "default-src 'none'; script-src 'unsafe-inline'; "
    + "style-src 'unsafe-inline'; img-src data: blob:; "
    + "font-src data:; connect-src https://api.github.com; "
    + "media-src data: blob:; object-src 'none'; base-uri 'none'"
    + '">\n'
    + '<title>إدارة شركات المقاولات</title>\n'
    + '<link rel="icon" type="image/png" href="data:image/png;base64,'
    + icon + '">\n'
    + '<style>\n' + inlineStyle(style.css) + '\n</style>\n'
    + '</head>\n<body>\n'
    + '<div id="app">\n'
    + '  <div class="boot">\n'
    + '    <div class="boot-logo">🏗️</div>\n'
    + '    <div class="boot-title">إدارة شركات المقاولات</div>\n'
    + '    <div class="boot-sub">جاري التحميل…</div>\n'
    + '  </div>\n'
    + '</div>\n'
    + '<div id="modal-root"></div>\n'
    + '<div id="toast-root"></div>\n'
    + scripts.map(s => '<script>\n/* ===== ' + s.rel + ' ===== */\n'
      + s.code + '\n</script>').join('\n')
    + '\n</body>\n</html>\n';

  /* فحوص أخيرة قبل الكتابة: مفيش مراجع خارجية تتسرب للملف. */
  if (/<script[^>]+src=/i.test(html) || /<link[^>]+href="(?!data:)/i.test(html))
    throw new Error('الناتج فيه مرجع خارجي — التجميع وقف');
  if (!html.includes('content="' + version + '"'))
    throw new Error('ختم الإصدار مش موجود في الناتج');

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html, 'utf8');
  return { out, version, pkgVersion, warnings,
    bytes: Buffer.byteLength(html, 'utf8'),
    fonts: style.fonts, scripts: SCRIPT_FILES.slice() };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') opts.out = args[++i];
    else if (args[i] === '--root') opts.root = args[++i];
    else {
      console.error('وسيط غير معروف: ' + args[i]);
      process.exit(2);
    }
  }
  try {
    const r = buildSingle(opts);
    r.warnings.forEach(w => console.error('تحذير: ' + w));
    console.log('اتبنى ' + r.out + ' — إصدار ' + r.version + '، '
      + (r.bytes / 1024 / 1024).toFixed(2) + ' ميجابايت، '
      + r.fonts.length + ' خطوط مضمّنة، '
      + r.scripts.length + ' سكربتات بترتيب ثابت');
  } catch (e) {
    console.error('فشل التجميع: ' + (e && e.message || e));
    process.exit(1);
  }
}

module.exports = { buildSingle, detectVersion, SCRIPT_FILES, DEFAULT_OUT };
