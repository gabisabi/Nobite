/** preload.js — the only bridge between the pages and the app. main.js checks every call. */
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('nobite', {
  platform: process.platform,
  call: (name, input) => ipcRenderer.invoke('nobite', name, input),
  onChange: (listener) => { ipcRenderer.on('changed', () => listener()); },
  pathOf: (file) => webUtils.getPathForFile(file),
});
