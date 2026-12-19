// Small, isolated bridge for the local start and offline screens only.
// Cloud and local app windows do not use a preload script.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kandoDesktop', {
  chooseMode: (mode) => {
    if (mode === 'local' || mode === 'cloud') ipcRenderer.send('kando:choose-mode', mode);
  },
  retryCloud: () => ipcRenderer.send('kando:retry-cloud'),
});
