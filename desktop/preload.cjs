// Small, isolated bridge for the shell pages: local start, cloud offline and
// the desktop update notice only. Cloud and local app windows do not use a
// preload script.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kandoDesktop', {
  chooseMode: (mode) => {
    if (mode === 'local' || mode === 'cloud') ipcRenderer.send('kando:choose-mode', mode);
  },
  retryCloud: () => ipcRenderer.send('kando:retry-cloud'),
  getUpdateInfo: () => ipcRenderer.invoke('kando:get-update-info'),
  updateNow: () => ipcRenderer.send('kando:update-now'),
  laterUpdate: () => ipcRenderer.send('kando:update-later'),
  onUpdateProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('kando:update-progress', listener);
    return () => ipcRenderer.removeListener('kando:update-progress', listener);
  },
});
