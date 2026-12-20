'use strict';
/*
 * main.js — نقطة تشغيل Electron
 * نافذة واحدة، قاعدة SQLite في مجلد بيانات المستخدم،
 * وكل التواصل مع الواجهة عبر IPC واحد آمن (contextIsolation).
 */
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const db = require('./db');
const Logic = require('../shared/logic');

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
  win.webContents.on('console-message', (event) => {
    const level = event && event.level, message = event && event.message;
    if (level === 'error' || level === 3) logError('renderer', message);
  });
  win.webContents.on('preload-error', (_e, preloadPath, err) => logError('preload ' + preloadPath, err));
  win.webContents.on('did-fail-load', (_e, code, desc) => logError('did-fail-load', code + ' ' + desc));
  win.loadFile(path.join(__dirname, '../renderer/index.html'))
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

app.whenReady().then(() => {
  try {
    db.init(app.getPath('userData'));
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
          preferCSSPageSize: true
        });
        fs.writeFileSync(r.filePath, pdf);
        return { ok: true, path: r.filePath, bytes: pdf.length };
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
