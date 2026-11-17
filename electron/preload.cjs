const { contextBridge, ipcRenderer, webUtils } = require('electron');
const management = ['app-action', 'export-diagnostics'];
management.push('library-list', 'library-add', 'library-select', 'library-remove');
const allowed = new Set(['devices', 'device-info', 'packages', 'details', 'connect', 'settings', 'save-settings', 'history', 'cleanup-info', 'clear-data', 'export', 'inspect', 'install', 'pick-package', 'pick-directory', 'pick-adb', 'reveal', 'update-state', 'update-check', 'update-dismiss', 'update-cancel', 'update-download', 'update-notes', 'update-install']);
contextBridge.exposeInMainWorld('dock', {
  call: (name, args) => { if (!allowed.has(name) && !management.includes(name)) throw new Error('Unknown action'); return ipcRenderer.invoke(name, args); },
  filePath: file => webUtils.getPathForFile(file),
  onProgress: callback => { const handler = (_event, data) => callback(data); ipcRenderer.on('task-progress', handler); return () => ipcRenderer.removeListener('task-progress', handler); },
  onUpdate: callback => { const handler = (_event, data) => callback(data); ipcRenderer.on('update-state', handler); return () => ipcRenderer.removeListener('update-state', handler); }
});
