const {app, BrowserWindow, Menu, dialog, ipcMain, shell} = require('electron')
const {fork} = require('node:child_process')
const {resolve, join} = require('node:path')
const {homedir} = require('node:os')
const {mkdirSync,existsSync,readFileSync} = require('node:fs')

const root = resolve(process.resourcesPath, '../..')
const defaultProfile = join(homedir(), '.learnharness-companion')
const preference = join(defaultProfile,'desktop-profile.txt')
const selectedProfile = existsSync(preference) ? readFileSync(preference,'utf8').trim() : ''
const profile = resolve(process.env.LH_PROFILE || selectedProfile || defaultProfile)
if (selectedProfile && !process.env.LH_PROFILE && !existsSync(join(profile,'device.json'))) {
  dialog.showErrorBox('Harness Pocket','The selected workspace is unavailable. Check '+preference)
  app.exit(1)
}
const userData = join(profile, 'desktop')
mkdirSync(userData, {recursive:true, mode:0o700})
app.setPath('userData', userData)
app.setName('Harness Pocket')
let window, server, origin, stopping = false
let state = {status:'Connecting'}
function stop(message) {
  if (stopping) return
  stopping = true
  if (message) dialog.showErrorBox('Harness Pocket', message)
  app.quit()
}
function send(action, settings) {
  if (server?.connected) server.send({action, ...settings})
}
async function choose() {
  const result = await dialog.showOpenDialog(window, {
    title:'Choose a private conversation folder', properties:['openDirectory']
  })
  if (result.canceled) return
  const path = result.filePaths[0]
  const answer = await dialog.showMessageBox(window, {
    message:'Sync conversations with this folder?', detail:path+'\n\nEligible lessons and attachments will be written as readable files. Only use a private folder.',
    buttons:['Sync conversations','Cancel'], defaultId:1, cancelId:1,
    checkboxLabel:'Sync knowledge graph', checkboxChecked:!!state.graph
  })
  if (answer.response === 0) send('configure', {path, graph:answer.checkboxChecked})
}
function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'Sync', submenu:[
      {label:state.status, enabled:false},
      {label:state.path || 'No folder selected', enabled:false},
      {label:'Choose folder…', click:choose},
      {label:'Sync now', enabled:!!state.path, click:()=>send('check')},
      {label:'Sync knowledge graph', type:'checkbox', checked:!!state.graph, enabled:!!state.path,
        click:item=>send('configure',{path:state.path,graph:item.checked})},
      {label:'Disconnect folder', enabled:!!state.path, click:()=>send('configure',{path:null,graph:false})},
      {type:'separator'}, {role:'quit'}
    ]},
    {role:'editMenu'}, {role:'viewMenu'},
    {label:'Help', submenu:[{label:'Source and license',click:()=>shell.openExternal('https://github.com/kingdedede203/harness-pocket#license')}]}
  ]))
}
async function open(message) {
  origin = 'http://127.0.0.1:'+message.port
  window = new BrowserWindow({width:1280,height:850,icon:join(root,'web/icon.png'),
    webPreferences:{preload:join(root,'host/preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
  const contents = window.webContents
  contents.setWindowOpenHandler(({url})=>{
    if (url.startsWith('https://')) shell.openExternal(url)
    return {action:'deny'}
  })
  contents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==origin)event.preventDefault()})
  ipcMain.on('sync-folder',event=>{
    if(event.senderFrame===contents.mainFrame && new URL(event.senderFrame.url).origin===origin) choose()
  })
  ipcMain.on('sync-now',event=>{
    if(event.senderFrame===contents.mainFrame && new URL(event.senderFrame.url).origin===origin)send('check')
  })
  contents.on('did-finish-load',()=>contents.send('folder-status',state.status))
  menu()
  await contents.session.cookies.set({url:origin,name:'lh-local',value:message.token,httpOnly:true,sameSite:'strict'})
  await window.loadURL(origin)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',()=>{window?.restore();window?.focus()})
  app.on('window-all-closed',()=>stop())
  app.on('before-quit',()=>{stopping=true;if(server?.connected)server.disconnect()})
  app.whenReady().then(()=>{
    server = fork(join(root,'host/start.mjs'),process.argv.slice(1),{
      execPath:join(root,process.platform==='win32'?'node.exe':'node'),execArgv:[],cwd:root,
      windowsHide:true,env:{...process.env,LH_PROFILE:profile}
    })
    server.on('message',message=>{
      if (message.action==='ready') open(message).catch(error=>stop(error.message))
      if (message.action==='status') {
        if(state.status===message.status && state.path===message.path && state.graph===message.graph)return
        state=message
        if(window && !window.isDestroyed()){
          menu()
          window.webContents.send('folder-status',state.status)
        }
      }
    })
    server.on('error',error=>stop(error.message))
    server.on('exit',()=>stop('The local tutor stopped. Close any previous Harness Pocket server using this port and reopen the app.'))
  })
}
