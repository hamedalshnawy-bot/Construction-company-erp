'use strict';
/*
 * main.js — نقطة تشغيل Electron
 * نافذة واحدة، قاعدة SQLite في مجلد بيانات المستخدم،
 * وكل التواصل مع الواجهة عبر IPC واحد آمن (contextIsolation).
 */
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const db = require('./db');
const Logic = require('../shared/logic');
const { createNetwork } = require('./network');
let network = null;

/* سجل أخطاء محلي في مجلد بيانات المستخدم (error-log.txt) */
function logError(where, err) {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    const line = '[' + new Date().toISOString() + '] ' + where + ': ' +
      String(err && err.stack || err) + '\n';
    fs.appendFileSync(path.join(dir, 'error-log.txt'), line);
  } catch (e) { /* لا نعطّل البرنامج بسبب السجل */ }
}
process.on('uncaughtException', (err) => logError('uncaughtException', err));
process.on('unhandledRejection', (err) => logError('unhandledRejection', err));

function checkForUpdates() {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; resolve(value); } };
    const tooLarge = () => done({ ok: false,
      error: 'رد GitHub أكبر من الحد المسموح (1MB) فأجهضنا الفحص — جرّب تاني' });
    const req = https.get(
      'https://api.github.com/repos/hamedalshnawy-bot/Construction-company-erp/releases/latest',
      { headers: { Accept: 'application/vnd.github+json',
        'User-Agent': 'Construction-ERP-' + Logic.APP_VERSION },
        timeout: 12000 },
      (res) => {
        /* حد حجم صلب 1MB (26.0.6): نجهض أول ما نتجاوزه،
         * سواء أعلنه Content-Length أو وصل في التدفق نفسه،
         * فلا يتراكم رد ضخم في الذاكرة. */
        const declared = Number(res.headers['content-length']);
        if (Logic.updateResponseTooLarge(declared)) {
          res.destroy(); req.destroy(); return tooLarge();
        }
        const chunks = [];
        let received = 0;
        res.on('data', chunk => {
          received += chunk.length;
          if (Logic.updateResponseTooLarge(received)) {
            res.destroy(); req.destroy(); return tooLarge();
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (res.statusCode !== 200)
            return done({ ok: false,
              error: 'ما قدرتش أفحص التحديث — GitHub رد بـ' + res.statusCode });
          try {
            done(Logic.updateInfoFromRelease(
              JSON.parse(Buffer.concat(chunks).toString('utf8')),
              Logic.APP_VERSION));
          } catch (e) {
            done({ ok: false, error: 'رد GitHub مش مفهوم — جرّب تاني' });
          }
        });
        res.on('error', () => { if (!settled) done({ ok: false,
          error: 'ما قدرتش أفحص التحديث — راجع الإنترنت وجرّب تاني' }); });
      });
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال')));
    req.on('error', err => done({ ok: false,
      error: 'ما قدرتش أفحص التحديث — راجع الإنترنت وجرّب تاني (' +
        String(err && err.message || err) + ')' }));
  });
}

function createWindow() {
  let allowClose = false;
  let closePromptPending = false;
  let closePromptTimer = null;
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1024, minHeight: 640,
    title: 'Construction ERP - إدارة شركات المقاولات',
    icon: path.join(__dirname, '../../assets/icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: ['--erp-session=' + db.getSessionToken()],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  /* v26.0.4: مفيش نوافذ خارجية ولا تنقل برا صفحة البرنامج.
   * تصدير PDF بيتم بـprintToPDF من نفس الصفحة فمش بيتأثر،
   * ورسالة «هل تريد الحفظ؟» قبل الإغلاق زي ما هي تحت. */
  const appPage = path.resolve(path.join(__dirname, '../renderer/index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    let allowed = false;
    try {
      const target = new URL(url);
      if (target.protocol === 'file:') {
        const targetPath = path.resolve(
          decodeURIComponent(target.pathname).replace(/^\/(?=[A-Za-z]:)/, ''));
        allowed = process.platform === 'win32'
          ? targetPath.toLowerCase() === appPage.toLowerCase()
          : targetPath === appPage;
      }
    } catch (e) { allowed = false; }
    if (!allowed) event.preventDefault();
  });
  win.webContents.on('console-message', (event) => {
    const level = event && event.level, message = event && event.message;
    if (level === 'error' || level === 3) logError('renderer', message);
  });
  win.webContents.on('preload-error', (_e, preloadPath, err) => logError('preload ' + preloadPath, err));
  win.webContents.on('did-fail-load', (_e, code, desc) => logError('did-fail-load', code + ' ' + desc));
  win.loadFile(appPage)
    .catch((err) => logError('loadFile', err));

  /* v25: قبل الإغلاق من زر X العلوي (أو Alt+F4) نسأل دائمًا:
   * «هل تريد الحفظ؟» — حفظ وإغلاق / إغلاق بدون حفظ / إلغاء.
   * الواجهة هي التي تحفظ النموذج الحالي فعلًا، ثم تؤكد الإغلاق.
   * لو الواجهة لم ترد (تجميد/خطأ تحميل) تظهر رسالة ويندوز أصلية
   * بنفس الاختيارات، واختيار الحفظ فيها لا يقفل لأن الحفظ من
   * الواجهة غير مضمون وقتها. */
  win.on('close', (event) => {
    if (allowClose) return;
    event.preventDefault();
    if (closePromptPending) {
      if (win.isMinimized()) win.restore();
      win.focus();
      return;
    }
    closePromptPending = true;
    let acknowledged = false;
    const finishPrompt = () => {
      closePromptPending = false;
      if (closePromptTimer) clearTimeout(closePromptTimer);
      closePromptTimer = null;
    };
    win.__erpClosePrompt = {
      acknowledge: () => { acknowledged = true; },
      cancel: finishPrompt,
      confirm: () => {
        finishPrompt();
        allowClose = true;
        win.close();
      }
    };
    try { win.webContents.send('app:close-request'); } catch (e) {}
    closePromptTimer = setTimeout(async () => {
      if (acknowledged || win.isDestroyed()) return;
      try {
        const r = await dialog.showMessageBox(win, {
          type: 'question',
          title: 'هل تريد الحفظ؟',
          message: 'هل تريد الحفظ؟',
          detail: 'الواجهة لم ترد على طلب الإغلاق، فالحفظ التلقائي للمدخلات الحالية غير مضمون.',
          buttons: ['حفظ وإغلاق', 'إغلاق بدون حفظ', 'إلغاء'],
          defaultId: 2,
          cancelId: 2,
          noLink: true
        });
        if (r.response === 1) {
          finishPrompt();
          allowClose = true;
          win.close();
        } else {
          finishPrompt();
          if (r.response === 0) {
            dialog.showErrorBox('لم يتم الحفظ',
              'لم نغلق البرنامج لأن الواجهة لم ترد، وبالتالي لا نستطيع التأكد من حفظ المدخلات الحالية.');
          }
        }
      } catch (err) {
        finishPrompt();
        logError('close prompt fallback', err);
      }
    }, 1800);
  });
  win.on('closed', () => {
    if (closePromptTimer) clearTimeout(closePromptTimer);
  });
  return win;
}

/* v26.0.4: نسخة واحدة بس من البرنامج؛ فتحه مرة تانية يركّز
 * على النافذة الشغالة بدل نسخة تانية على نفس قاعدة البيانات. */
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  try {
    db.init(app.getPath('userData'));
    /* 26.1.0: شبكة ومزامنة — رئيسي يشغّل خادم LAN، وموظف يعترض
     * النداءات للرئيسي/صندوق الصادر، وجهاز واحد كما هو تمامًا. */
    network = createNetwork({ db, userDataDir: app.getPath('userData'),
      appVersion: Logic.APP_VERSION,
      log: (where, err) => logError(where, err) });
    network.init();
  } catch (err) {
    logError('db.init', err);
    dialog.showErrorBox('خطأ في قاعدة البيانات', String(err && err.message || err));
    app.quit();
    return;
  }
  ipcMain.handle('api:call', async (_event, action, data) => {
    try {
      /* تأكيدات رسالة الإغلاق v25: لا تُقبل إلا من نافذة البرنامج
       * وبنفس توكن الجلسة، ولا تصل لقاعدة البيانات. */
      if (action === 'closePromptShown' || action === 'closePromptCancel' ||
          action === 'confirmClose') {
        if (!data || data.sessionToken !== db.getSessionToken())
          return { ok: false, error: 'جلسة غير موثقة' };
        const win = BrowserWindow.fromWebContents(_event.sender);
        const prompt = win && win.__erpClosePrompt;
        if (!prompt) return { ok: false, error: 'لا توجد رسالة إغلاق مفتوحة' };
        if (action === 'closePromptShown') prompt.acknowledge();
        else if (action === 'closePromptCancel') prompt.cancel();
        else setImmediate(() => prompt.confirm());
        return { ok: true };
      }
      /* اختيار مجلد النسخ الاحتياطي المجدول من نافذة ويندوز (v13) */
      if (action === 'chooseBackupFolder') {
        if (!data || data.sessionToken !== db.getSessionToken())
          return { ok: false, error: 'جلسة غير موثقة' };
        const r = await dialog.showOpenDialog({
          title: 'اختار مجلد النسخ الاحتياطي المجدول',
          properties: ['openDirectory', 'createDirectory']
        });
        if (r.canceled || !r.filePaths.length) return { ok: true, folder: '' };
        return { ok: true, folder: r.filePaths[0] };
      }
      /* حجم الشاشة (v15): تكبير/تصغير حقيقي زي المتصفح، فالتخطيط
         يتأقلم مع الحجم الجديد بدل ما يتقص أو يطلع برا الشاشة */
      if (action === 'setUiZoom') {
        if (!data || data.sessionToken !== db.getSessionToken())
          return { ok: false, error: 'جلسة غير موثقة' };
        const z = Logic.normalizeUiZoom(data.zoom);
        _event.sender.setZoomFactor(z / 100);
        return { ok: true, nativeZoom: true, zoom: z };
      }
      /* تصدير PDF حقيقي (v21): الواجهة تجهز جدول الطباعة،
       * وElectron يحفظه PDF عربي سليم من نفس الخطوط المحلية. */
      if (action === 'savePdf') {
        if (!data || data.sessionToken !== db.getSessionToken())
          return { ok: false, error: 'جلسة غير موثقة' };
        const safeName = String(data.filename || 'تصدير.pdf')
          .replace(/[\\/:*?"<>|]/g, '-').slice(0, 160);
        const r = await dialog.showSaveDialog({
          title: 'حفظ ملف PDF',
          defaultPath: safeName.toLowerCase().endsWith('.pdf') ? safeName : safeName + '.pdf',
          filters: [{ name: 'PDF', extensions: ['pdf'] }]
        });
        if (r.canceled || !r.filePath) return { ok: true, canceled: true };
        const pdf = await _event.sender.printToPDF({
          printBackground: true,
          pageSize: 'A4',
          landscape: !!data.landscape,
          margins: { marginType: 'default' },
          preferCSSPageSize: true,
          displayHeaderFooter: true,
          headerTemplate: '<span></span>',
          footerTemplate: '<div style="font-size:9px;width:100%;text-align:center;color:#666">صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></div>'
        });
        fs.writeFileSync(r.filePath, pdf);
        return { ok: true, path: r.filePath, bytes: pdf.length };
      }
      if (action === 'openExternal') {
        if (!data || data.sessionToken !== db.getSessionToken())
          return { ok: false, error: 'جلسة غير موثقة' };
        let url;
        try { url = new URL(String(data.url || '')); } catch (e) {
          return { ok: false, error: 'رابط غير صالح' };
        }
        if (url.protocol !== 'https:' || url.hostname !== 'github.com')
          return { ok: false, error: 'الرابط الخارجي المسموح هو GitHub بس' };
        await shell.openExternal(url.toString());
        return { ok: true };
      }
      if (action === 'checkForUpdates') {
        if (!data || data.sessionToken !== db.getSessionToken())
          return { ok: false, error: 'جلسة غير موثقة' };
        const info = await checkForUpdates();
        return Object.assign(info, { state: db.getState() });
      }
      /* أكشنز الشبكة والمزامنة محلية دائمًا (إعداد/حالة/اقتران)،
       * وبعدها اعتراض وضع الموظف: تمرير للرئيسي أو صندوق صادر. */
      if (network && String(action).indexOf('network') === 0) {
        if (!data || data.sessionToken !== db.getSessionToken())
          return { ok: false, error: 'جلسة غير موثقة' };
        const localUser = db.currentLocalUser();
        const ctx = { isAdmin: !!(localUser && localUser.role === 'admin'),
          localUser };
        const netResult = await network.localAction(action, data, ctx);
        if (netResult) {
          if (!netResult.network) netResult.network = network.status(ctx);
          return netResult;
        }
      }
      if (network) {
        const intercepted = await network.intercept(action, data);
        if (intercepted) {
          if (!intercepted.network) {
            const localUser = db.currentLocalUser();
            intercepted.network = network.status(
              { isAdmin: !!(localUser && localUser.role === 'admin') });
          }
          return intercepted;
        }
      }
      return db.handle(action, data);
    } catch (err) {
      logError('ipc ' + action, err);
      return { ok: false, error: String(err && err.message || err) };
    }
  });
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', () => {
  try { if (network) network.shutdown(); } catch (e) { /* إغلاق هادئ */ }
});
