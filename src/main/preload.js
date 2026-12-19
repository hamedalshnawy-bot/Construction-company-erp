'use strict';
/* preload.js — جسر آمن واحد بين الواجهة والـmain process
 * التوكن بييجي من main.js عبر additionalArguments وبيتحقن في كل نداء،
 * وdb.js بيرفض أي أكشن تعديل من غيره (حماية إضافية ضد أي صفحة تانية). */
const { contextBridge, ipcRenderer } = require('electron');

const flag = (process.argv || []).find(a => String(a).indexOf('--erp-session=') === 0);
const sessionToken = flag ? flag.slice('--erp-session='.length) : '';

contextBridge.exposeInMainWorld('api', {
  call: (action, data) => ipcRenderer.invoke('api:call', action,
    Object.assign({}, data || {}, { sessionToken: sessionToken }))
});
