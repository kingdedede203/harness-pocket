import {gateway} from './gateway.mjs'
import {spawn} from 'node:child_process'
import {randomBytes,randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {existsSync, readFileSync,writeFileSync,mkdirSync,renameSync,statSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {createServer} from 'node:net'

const profile=resolve(process.env.LH_PROFILE || join(homedir(),'.learnharness-companion'))
mkdirSync(profile,{recursive:true,mode:0o700})
const config=join(profile,'device.json')
if(!existsSync(config)) writeFileSync(config,JSON.stringify({identity:randomUUID(),token:randomBytes(24).toString('base64url')},null,2),{flag:'wx',mode:0o600})
const {token,identity}=JSON.parse(readFileSync(config,'utf8'))
if(typeof token!=='string'||token.length<30||!identity) throw Error('Invalid device.json')
const args=process.argv.slice(2).filter(arg=>arg!=='--sync-graph'&&arg!=='--no-sync-graph')
const remote=process.env.LH_ORIGIN || (['--sync','--no-sync'].includes(args[0])?undefined:args[0])
const port=Number(process.env.LH_PORT || 4173)
const cwd=resolve(process.env.LH_SERVER || fileURLToPath(new URL('../runtime',import.meta.url)))
if(!existsSync(join(cwd,'server.js'))) throw Error('Missing runtime. See README for the prebuilt host package.')
const upstream=await new Promise((done,fail)=>{
  const sock=createServer().on('error',fail).listen(0,'127.0.0.1',()=>{
    const p=sock.address().port
    sock.close(()=>done(p))
  })
})
const app=gateway({port,upstream,folder:profile,remote,identity,token})
const prefFile=join(profile,'conversation-folder.json')
const prefs=existsSync(prefFile)?JSON.parse(readFileSync(prefFile,'utf8')):{}
let sync=prefs.path
let graphSync=process.argv.includes('--sync-graph')||(!process.argv.includes('--no-sync-graph')&&prefs.graph===true)
if(args[0]==='--sync'||args[0]==='--no-sync'){
  if(args[0]==='--sync'&&!args[1])throw Error('Supply a private folder path after --sync')
  sync=args[0]==='--sync'?resolve(args[1]):null

}else if(process.env.LH_SYNC_DIR)sync=process.env.LH_SYNC_DIR
if(args[0]==='--sync'||args[0]==='--no-sync'||graphSync!==Boolean(prefs.graph)){
  writeFileSync(prefFile,JSON.stringify({path:sync,graph:graphSync}),{mode:0o600})
}
if(sync&&graphSync)console.log('Knowledge graph sync enabled')
if(sync)console.log('Private conversation folder:',resolve(sync))
if(sync&&!existsSync(resolve(sync)))console.warn('Sync folder is unavailable. Local changes will wait.')
const child=spawn(process.execPath,[...(sync||process.send?['--import',new URL('../sync/desktop.mjs',import.meta.url).href]:[]),'server.js'],{cwd,windowsHide:true,stdio:process.send?['ignore','inherit','inherit','ipc']:'inherit',env:{
  ...process.env,LH_SYNC_GRAPH:graphSync?'1':'0',LH_SYNC_DIR:sync?resolve(sync):'',PORT:String(upstream),HOSTNAME:'127.0.0.1',NODE_ENV:'production',
  LH_DATA_DIR:join(profile,'data'),LH_AUTH_FILE:join(profile,'auth.json'),NEXT_TELEMETRY_DISABLED:'1'
}})
if(process.send){
  process.on('disconnect',()=>{app.close();child.disconnect()})
  const status=message=>{if(process.connected)process.send({action:'status',path:sync,graph:graphSync,status:message})}
  child.on('message',message=>{if(message.action==='status')status(message.status)})
  process.on('message',message=>{
    if(message.action==='configure'){
      try{
        if(message.path && !statSync(message.path).isDirectory())throw Error()
        const next={path:message.path,graph:message.graph===true}
        const tmp=prefFile+'.'+randomUUID()
        writeFileSync(tmp,JSON.stringify(next),{flag:'wx',mode:0o600})
        renameSync(tmp,prefFile)
        sync=next.path
        graphSync=next.graph
        child.send({action:'configure',...next})
      }catch{status('Could not save folder. Check access.')}
    }else if(message.action==='check')child.send(message)
  })
}
process.on('exit',()=>child.kill())
for(const sig of ['SIGINT','SIGTERM']) process.once(sig,()=>{app.close();child.kill()})
child.on('exit',code=>process.exit(code??1))
for(let i=0;i<120;i++){
  try {
    const r=await fetch('http://127.0.0.1:'+upstream+'/api/chats')
    if (r.ok) break
  } catch {}
  if(i===119) throw Error('Tutor failed to start')
  await delay(500)
}
app.listen(port,'127.0.0.1',()=>{
  if(process.send){
    process.send({action:'ready',port,token})
    child.send({action:'check'})
    return
  }
  console.log('\nHarness Pocket on this PC   http://127.0.0.1:'+port)
  if(remote) console.log('Private iPad address      '+remote)
  console.log('Private pairing code      '+token+'\nProfile                   '+profile)
})
