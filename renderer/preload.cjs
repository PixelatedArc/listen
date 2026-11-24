// Safe bridge between the page and the main process. Kept as plain CommonJS
// because Electron preload scripts load most reliably that way.
const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (cb) => {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('listenApi', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setMode: (mode) => ipcRenderer.invoke('settings:setMode', mode),
  setKey: (key) => ipcRenderer.invoke('settings:setKey', key),
  downloadModel: () => ipcRenderer.invoke('model:download'),
  chooseModel: () => ipcRenderer.invoke('model:choose'),
  summarize: (text) => ipcRenderer.invoke('summarize', text),
  onDownloadProgress: listen('model:progress'),
  onSummaryChunk: listen('summary:chunk'),
  onSummaryStatus: listen('summary:status'),
  onSummaryEngine: listen('summary:engine'),
  onSummaryReset: listen('summary:reset'),
});
