import {originalName,publishDelivery} from './delivery.mjs'
// Loaded inside the standalone server, so the final compare and atomic
// rename run on the same event loop as LearnHarness's single writer.
import {desktopGraph} from './desktop-graph.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {filePattern,filename,portable,uid,edit,parseFile,merge} from './records.mjs'
function atomic(file,value){
  const tmp=file+'.'+uid()+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'})
  fs.renameSync(tmp,file)
}
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const hash=c=>createHash('sha256').update(JSON.stringify(c)).digest('hex')
export function start(folder,data,interval=4500){
  const dir=path.join(data,'chats'),cache=path.join(data,'companion-sync')
  for(const p of [cache,dir])fs.mkdirSync(p,{recursive:true,mode:0o700})
  // A disconnected drive must not prevent desktop startup.
  const deviceFile=path.join(cache,'device.json')
  if(!fs.existsSync(deviceFile))atomic(deviceFile,uid())
  const device=read(deviceFile)
  if(!/^[a-f0-9]{32}$/.test(device))throw Error('Invalid sync device ID')
  const busy=new Set(),seen=new Map(),defer=new Map()
  const bus=globalThis.__lhEventBus??=new Set()
  const emit=(type,chatId)=>{for(const cb of [...bus])cb({type,chatId})}
  let syncGraph=process.env.LH_SYNC_GRAPH==='1'?desktopGraph(folder,data,device,emit):null
  function event({type,chatId,running}){
    if(!chatId)return
    if(type==='turn-started'||(type==='compaction-changed'&&running))busy.add(chatId)
    if(type==='turn-settled'||(type==='compaction-changed'&&!running))busy.delete(chatId)
    if(['record-changed','turn-settled','side-chats-changed'].includes(type))defer.set(chatId,Date.now()+750)
  }
  bus.add(event)
  const file=id=>path.join(dir,id+'.json'),meta=id=>path.join(cache,id+'.json')
  function present(id){
    if(!fs.existsSync(file(id)))return
    const raw=read(file(id)),chat=portable(raw)
    if(!chat||chat.id!==id)return
    const was=fs.existsSync(meta(id))?read(meta(id)):undefined
    const frame=was&&was.hash===hash(chat)?{rev:was.rev,parents:was.parents,...(was.forks?{forks:was.forks}:{}),chat}:edit(chat,was)
    return {raw,frame,changed:frame.rev!==was?.rev}
  }
  function mark(frame){
    const {rev,parents,forks,chat}=frame
    atomic(meta(chat.id),{rev,parents,forks,hash:hash(chat)})
  }
  function publish(frame){
    atomic(path.join(folder,filename(device,frame.chat.id)),frame)
    mark(frame)
    publishDelivery(folder,filename(device,frame.chat.id),frame)
  }
  function install(frame,raw={}){
    const id=frame.chat.id
    atomic(file(id),{...frame.chat,settings:raw.settings,extractions:raw.extractions})
    mark(frame)
    emit('chats-changed',id);emit('record-changed',id);emit('side-chats-changed',id)
  }
  const stamp=p=>{const s=fs.lstatSync(p);if(!s.isFile())throw Error('Expected regular file');return [s.mtimeMs,s.size,s.ino].join('/')}
  function tick(){
    if(!folder||!fs.existsSync(folder))return
    const failures=[]
    for(const name of fs.readdirSync(dir)){
      if(!/^chat_[\w-]+\.json$/.test(name))continue
      const id=name.slice(0,-5)
      if(busy.has(id))continue
      try {
      const key=stamp(file(id))
      if(seen.get(name)===key)continue
      const x=present(id)
      if(x && (x.changed || !fs.existsSync(path.join(folder,filename(device,id)))))publish(x.frame)
      else if(x)publishDelivery(folder,filename(device,id),x.frame)
      seen.set(name,key)
      } catch { failures.push(name) }
    }
    const names=fs.readdirSync(folder)
    for(const name of names){
      const logical=originalName(name),match=filePattern.exec(logical)
      if(!match||match[1]===device)continue
      const id=match[2],p=path.join(folder,name)
      if(busy.has(id)||defer.get(id)>Date.now())continue
      try {
      const key=stamp(p)
      if(seen.get(name)===key)continue
      const remote=parseFile(logical,fs.readFileSync(p,'utf8'))
      const local=present(id)
      // A locally deleted chat or an incompatible session is never restored
      // or overwritten by background sync.
      if(!local&&(fs.existsSync(meta(id))||fs.existsSync(file(id))))continue
      const {head,fork}=merge(local?.frame,remote)
      if(fork&&!fs.existsSync(file(fork.chat.id))&&!fs.existsSync(meta(fork.chat.id))){publish(fork);install(fork)}
      if(head!==local?.frame){
        if(head!==remote)publish(head)
        install(head,local?.raw)
      }
      seen.set(name,key)
      } catch { failures.push(name) }
    }
    if(syncGraph)try{failures.push(...syncGraph(names))}catch(error){failures.push('graph');console.warn('Graph sync paused:',error.message)}
    if(failures.length)console.warn('Sync will retry unreadable records:',failures.join(', '))
    return failures
  }
  function run(){
    let status
    try{
      const failures=tick()
      status=!folder?'Choose sync folder':!failures?'Folder unavailable':failures.length?'Sync needs attention':'Folder checked'
    }catch(e){
      status='Sync paused'
      console.error('Conversation sync paused:',e.message)
    }
    if(process.connected)process.send({action:'status',status})
  }
  function configure(next,graph){
    folder=next
    seen.clear()
    syncGraph=folder && graph?desktopGraph(folder,data,device,emit):null
    run()
  }
  const timer=setInterval(run,interval);timer.unref()
  return {tick,configure,run,stop(){clearInterval(timer);bus.delete(event)}}
}
if((process.env.LH_SYNC_DIR||process.send)&&process.env.LH_DATA_DIR&&process.argv[1]?.endsWith('server.js')){
  const worker=start(process.env.LH_SYNC_DIR,process.env.LH_DATA_DIR)
  if(process.send){
    process.on('disconnect',()=>process.exit())
    process.on('message',message=>{
      if(message.action==='configure')worker.configure(message.path,message.graph)
      if(message.action==='check')worker.run()
    })
  }else console.log('Conversation folder sync enabled')
}
