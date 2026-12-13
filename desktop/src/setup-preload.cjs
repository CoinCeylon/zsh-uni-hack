const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companionSetup', {
  status: () => ipcRenderer.invoke('setup:status'),
  choose: (contents) => ipcRenderer.invoke('setup:choose', contents),
  prepareDocker: () => ipcRenderer.invoke('setup:docker'),
  dockerGuide: () => ipcRenderer.invoke('setup:guide'),
  startDocker: () => ipcRenderer.invoke('setup:start-docker'),
  finish: () => ipcRenderer.invoke('setup:finish'),
  onProgress: (callback) => { ipcRenderer.on('setup:progress', (_event, message) => callback(message)); },
  onSite: (callback) => { ipcRenderer.on('setup:site', (_event, origin) => callback(origin)); },
});
