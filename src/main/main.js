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
