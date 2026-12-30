const {contextBridge,ipcRenderer}=require('electron')
if(process.isMainFrame){
  contextBridge.exposeInMainWorld('learnHarnessDesktop',{
    syncNow:()=>ipcRenderer.send('sync-now'),
    chooseFolder:()=>ipcRenderer.send('sync-folder'),
    onStatus:callback=>ipcRenderer.on('folder-status',(_,status)=>callback(status))
  })
}
