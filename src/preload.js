const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mediasRename', {
    pickDirectory: (title) => ipcRenderer.invoke('directory:pick', title),
    run: (options) => ipcRenderer.invoke('pipeline:run', options),
    cancel: () => ipcRenderer.send('pipeline:cancel'),
    // On ne transmet que la charge utile : exposer l'objet event donnerait au
    // renderer une reference vers l'IPC.
    onEvent: (callback) => ipcRenderer.on('pipeline:event', (_event, payload) => callback(payload)),
    checkUpdate: () => ipcRenderer.invoke('update:check'),
    downloadUpdate: () => ipcRenderer.invoke('update:download'),
    openReleasePage: (url) => ipcRenderer.send('update:open-page', url),
    onUpdateProgress: (callback) => ipcRenderer.on('update:progress', (_event, ratio) => callback(ratio)),
});
