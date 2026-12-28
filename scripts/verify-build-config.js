'use strict';
/* فحص بناء قبل التسليم (26.0.6): تطابق الإصدار في كل المواضع،
 * وجود قفل حزم صالح، بناء قابل لإعادة الإنتاج، وإعدادات مثبت
 * NSIS المعلنة. لا يبني Setup ولا يوقّع — البناء والتوقيع على
 * ويندوز، والتوقيع يحتاج شهادة باسم الناشر (قرار/شراء). */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const Logic = require(path.join(root, 'src/shared/logic'));
const problems = [];
const check = (cond, msg) => { if (!cond) problems.push(msg); };

const pkg = JSON.parse(read('package.json'));
check(pkg.version === Logic.APP_VERSION,
  'package.json version != Logic.APP_VERSION');
check(fs.existsSync(path.join(root, 'package-lock.json')),
  'package-lock.json مفقود — البناء مش قابل لإعادة الإنتاج');
if (!problems.length || fs.existsSync(path.join(root, 'package-lock.json'))) {
  const lock = JSON.parse(read('package-lock.json'));
  check(lock.version === pkg.version, 'package-lock version مختلف');
  check(lock.packages && lock.packages[''] &&
    lock.packages[''].version === pkg.version,
    'package-lock packages[""] version مختلف');
  for (const dep of Object.keys(pkg.devDependencies || {}))
    check(lock.packages && lock.packages['node_modules/' + dep],
      'الحزمة ' + dep + ' مش موجودة في القفل');
}
const bat = read('BUILD-EXE.bat');
check(/if exist "package-lock\.json"[\s\S]*?call npm ci/.test(bat),
  'BUILD-EXE.bat لا يستخدم npm ci عند توفر القفل');
check(!/^\s*del\s[^\n]*package-lock\.json/im.test(bat),
  'BUILD-EXE.bat يحذف package-lock.json');
check(!/^\s*rmdir\s[^\n]*node_modules/im.test(bat),
  'BUILD-EXE.bat يحذف node_modules يدويًا');
const nsis = (pkg.build && pkg.build.nsis) || {};
check(JSON.stringify(nsis.installerLanguages) ===
  JSON.stringify(['ar_SA', 'en_US']), 'لغات المثبت مش ar_SA+en_US');
check(nsis.unicode === true, 'المثبت مش Unicode');
check(nsis.deleteAppDataOnUninstall === false,
  'إلغاء التثبيت قد يحذف بيانات المستخدم');
check(fs.existsSync(path.join(root, pkg.build.win.icon)),
  'أيقونة الويندوز مفقودة: ' + pkg.build.win.icon);
check(read('README_AR.txt').includes('جديد ' + pkg.version),
  'README لا يعلن الإصدار الحالي');
check(fs.existsSync(path.join(root, 'CHANGELOG-v' + pkg.version + '.md')),
  'CHANGELOG الإصدار الحالي مفقود');
check(Logic.migrationPlan(Logic.SCHEMA_VERSION).ok,
  'خطة الهجرات الحالية غير صالحة');

if (problems.length) {
  console.error('فحص البناء فشل:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log('فحص البناء سليم: إصدار ' + pkg.version +
  '، قفل حزم متطابق، npm ci، مثبت NSIS عربي/إنجليزي Unicode، ' +
  'بيانات المستخدم لا تُحذف عند إلغاء التثبيت.');
console.log('تنبيه: لا شهادة توقيع هنا — Setup غير موقّع وSmartScreen ' +
  'قد يحذر «ناشر غير معروف» حتى تتوفر شهادة باسم الناشر.');
