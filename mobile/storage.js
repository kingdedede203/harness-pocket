import {graphFilename,graphPattern,readGraphFrame} from '../sync/graph.mjs'
import {uid,merge,edit,parseFile,filename,filePattern} from '../sync/records.mjs'
export const native=window.webkit?.messageHandlers?.mobile
export const ask=(action,fields={})=>native.postMessage({action,...fields})
let db,folder,scanning=false,again=false
let graphSync,graphEnabled=false,graphSent=''
const graphSeen=new Map()
export function configureGraphSync(hooks){graphSync=hooks}
const stableName=name=>name.replace(/^lhv-[a-f0-9]{32}-/,'')
async function syncGraph(names,selected){
  if(!graphEnabled||!graphSync)return 0
  let skipped=0
  for(const name of names){
    const peer=graphPattern.exec(stableName(name))
    if(!peer||peer[1]===state.device)continue
    try{
      const raw=await receive(name,selected)
      if(graphSeen.get(name)===raw)continue
      await graphSync.merge(readGraphFrame(stableName(name),raw))
      graphSeen.set(name,raw)
    }catch{skipped++}
  }
  if(selected)return skipped
  const frame=graphSync.snapshot()
  const encoded=JSON.stringify(frame),name=graphFilename(state.device)
  if((frame.nodes.length||frame.chains.length||frame.coverage?.length)&&(encoded!==graphSent||!names.includes(name))){
    try{await send(name,{version:1,device:state.device,...frame});graphSent=encoded}
    catch{skipped++}
  }
  return skipped
}
export async function storage(key,value){
  const write=value!==undefined
  if(native){
    const s=await ask(write?'write':'read',{key,value:write?JSON.stringify(value):''})
    return s?JSON.parse(s):undefined
  }
  db??=new Promise((resolve,reject)=>{
    const r=indexedDB.open('learnharness-local',1)
    r.onupgradeneeded=()=>r.result.createObjectStore('app')
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
  })
  const database=await db
  return new Promise((resolve,reject)=>{
    const t=database.transaction('app',write?'readwrite':'readonly')
    const store=t.objectStore('app'),r=write?store.put(value,key):store.get(key)
    t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error)
  })
}
export const state={choices:{},turnErrors:{},chats:{},frames:{},busy:new Map(),dirty:new Set(),removed:{},pending:{},settings:{},error:'',sync:'Local only'}
export const $=id=>document.getElementById(id)
export const now=()=>new Date().toISOString()
const sources=new Set()
export function notify(type,chatId){
  for(const src of sources)src.dispatchEvent(new MessageEvent(type,{data:JSON.stringify({chatId})}))
}
export class LocalEvents extends EventTarget{
  constructor(){super();sources.add(this);queueMicrotask(()=>this.onopen?.())}
  close(){sources.delete(this)}
}
let writes=Promise.resolve()
function row(id){
  return {choice:state.choices[id],turnError:state.turnErrors[id],frame:state.frames[id],pending:state.pending[id],dirty:state.dirty.has(id),removed:state.removed[id]}
}
export function put(id){
  const data=structuredClone(row(id))
  writes=writes.catch(()=>{}).then(async()=>{
    await storage(id,data)
    await storage('ids',Object.keys({...state.frames,...state.removed}))
  })
  return writes
}
export async function save(chat,remove=false,{deferSync=false}={}){
  const id=chat.id
  if(remove){
    if(state.busy.has(id))throw Error('Wait for the current reply before deleting.')
    state.removed[id]=true
    delete state.choices[id];delete state.turnErrors[id]
    delete state.frames[id];delete state.chats[id];delete state.pending[id];state.dirty.delete(id)
  }else{
    chat.updatedAt=now()
    state.chats[id]=chat
    state.frames[id]=edit(structuredClone(chat),state.frames[id])
    state.dirty.add(id)
  }
  await put(id)
  notify('chats-changed',id)
  if(folder&&!deferSync&&!state.busy.has(id))void synchronize()
}
async function files(){
  if(native)return JSON.parse(await ask('list'))
  const names=[]
  for await(const name of folder.keys())if(filePattern.test(stableName(name))||graphPattern.test(stableName(name)))names.push(name)
  return names
}
const seen=new Map()
async function send(name,frame){
  if(native)return ask('publish',{name,value:JSON.stringify(frame)})
  const f=await folder.getFileHandle(name,{create:true}),w=await f.createWritable()
  await w.write(JSON.stringify(frame));await w.close()
}
async function receive(name,selected){
  if(selected)return selected.get(name).text()
  if(native)return ask('download',{name})
  return (await (await folder.getFileHandle(name)).getFile()).text()
}
export function badge(){
  const n=Object.keys(state.pending).length
  const label=state.error?'Review':n?n+' pending':folder?state.sync==='Folder checked'?'Folder checked':'Sync status':'This device'
  $('device').textContent=label
  if($('sidebar-device'))$('sidebar-device').textContent=label
  const current=state.frames[location.hash.split('/')[2]]
  const detail=current?' Current lesson · '+current.rev.slice(0,8)+' · '+(current.chat.sideChats?.length||0)+' side threads.':''
  $('syncinfo').textContent=folder?state.sync+detail:'Local only. Choose the same private folder on both devices.'
  $('notice').textContent=state.error
  $('disconnect').hidden=!folder
  $('refreshFiles').hidden=!folder
}
export async function synchronize(selected){
  if(!folder)return
  if(scanning){
    if(selected)throw Error('Folder check in progress. Select the files again in a moment.')
    again=true;return
  }
  scanning=true
  try{
    state.sync='Checking folder…'
    badge()
    let skipped=0,deferred=false
    if(!selected)for(const id of [...state.dirty]){
      // Save each step locally but publish only a settled exchange. Two
      // rapid replacements can land as separate conflicted files in Dropbox.
      if(state.busy.has(id)){deferred=true;continue}
      const frame=state.frames[id]
      if(!frame)continue
      try{await send(filename(state.device,id),frame)}catch{skipped++;continue}
      if(frame===state.frames[id]){state.dirty.delete(id);await put(id)}
    }
    const names=selected?[...selected.keys()]:await files()
    // Read new paths first. A stale stable file cannot roll back its descendant.
    names.sort((a,b)=>Number(b.startsWith('lhv-'))-Number(a.startsWith('lhv-')))
    for(const cache of [seen,graphSeen])for(const name of cache.keys())if(!names.includes(name))cache.delete(name)
    let received=0,peers=0
    for(const name of names){
      const parts=filePattern.exec(stableName(name))
      if(!parts||parts[1]===state.device||state.removed[parts[2]])continue
      peers++
      const id=parts[2]
      if(state.busy.has(id)){deferred=true;continue}
      let remote
      try{remote=parseFile(stableName(name),await receive(name,selected))}catch{skipped++;continue}
      if(!remote||state.removed[id])continue
      if(state.busy.has(id)){deferred=true;continue}
      const signature=JSON.stringify([remote.rev,remote.parents,remote.forks])
      if(seen.get(name)===signature)continue
      const local=state.frames[id]
      const {head,fork}=merge(local,remote)
      if(fork&&!state.frames[fork.chat.id]&&!state.removed[fork.chat.id]){
        state.frames[fork.chat.id]=fork;state.chats[fork.chat.id]=structuredClone(fork.chat)
        if(local?.rev===fork.rev){
          if(state.pending[id])state.pending[fork.chat.id]=state.pending[id]
          if(state.turnErrors[id])state.turnErrors[fork.chat.id]=state.turnErrors[id]
          if(state.choices[id])state.choices[fork.chat.id]=state.choices[id]
        }
        state.dirty.add(fork.chat.id);await put(fork.chat.id);again=true
      }
      // Saving a conflict copy yields to local edits and deletion. Only
      // acknowledge this delivery if the original comparison is still valid.
      if(state.removed[id])continue
      if(state.frames[id]!==local||state.busy.has(id)){deferred=true;continue}
      if(local!==head){
        if(local?.rev!==head.rev){delete state.pending[id];delete state.turnErrors[id]}
        received++
        state.frames[id]=head
        state.chats[id]=structuredClone(head.chat)
        if(head!==remote){state.dirty.add(id);again=true}
        await put(id)
        notify('chats-changed',id);notify('record-changed',id);notify('side-chats-changed',id)
      }
      seen.set(name,signature)
    }
    skipped+=await syncGraph(names,selected)
    if(skipped)state.sync=skipped+' files unavailable. Retrying automatically'
    else if(deferred||state.dirty.size)state.sync='Waiting to finish syncing'
    else if(selected)state.sync='Selected files checked. '+received+' lesson updates.'
    else if(!peers)state.sync='No other device lessons visible in Files'
    else state.sync='Folder checked'
  }catch(e){state.sync='Folder unavailable. Local changes kept. '+e.message}
  finally{scanning=false;badge();if(again){again=false;setTimeout(synchronize,300)}}
}
export async function restore(){
  const [savedDevice,ids,connected,graphPreference]=await Promise.all([
    storage('device'),storage('ids'),native?ask('connected'):storage('folder'),storage('graphsync')
  ])
  state.device=savedDevice||uid()
  if(!savedDevice)await storage('device',state.device)
  const chatIds=ids||[]
  for(let start=0;start<chatIds.length;start+=8){
    const slice=chatIds.slice(start,start+8)
    const records=await Promise.all(slice.map(id=>storage(id)))
    for(const [index,item] of records.entries()){
      const id=slice[index]
      if(item?.removed){state.removed[id]=true;continue}
      if(!item?.frame)continue
      state.frames[id]=item.frame;state.chats[id]=structuredClone(item.frame.chat)
      if(item.dirty)state.dirty.add(id)
      if(item.choice)state.choices[id]=item.choice
      if(item.turnError)state.turnErrors[id]=item.turnError
      if(item.pending)state.pending[id]=item.pending
    }
  }
  folder=connected
  graphEnabled=graphPreference===true
  $('syncGraph').checked=graphEnabled
  $('syncGraph').onchange=async()=>{
    const enabled=$('syncGraph').checked
    if(enabled&&!confirm('Share graph concepts, links, extraction coverage and source labels in your private sync folder?')){
      $('syncGraph').checked=false;return
    }
    try{
      await storage('graphsync',enabled)
      graphEnabled=enabled;graphSeen.clear();graphSent=''
      if(folder)void synchronize()
    }catch(error){$('syncGraph').checked=graphEnabled;state.error=error.message;badge()}
  }
  $('folder').onclick=async()=>{
    try{
      if(scanning)throw Error('A folder check is in progress. Try again shortly.')
      if(!confirm('Share all supported conversations with this folder? Use a private folder you control.'))return
      if(native)folder=await ask('choose')
      else if(window.showDirectoryPicker){
        folder=await window.showDirectoryPicker({mode:'readwrite'})
        await storage('folder',folder)
      }else throw Error('Folder sync needs the native iPad app or a desktop browser with folder access.')
      state.error=''
      seen.clear();graphSeen.clear();graphSent=''
      for(const id of Object.keys(state.frames)){state.dirty.add(id);await put(id)}
      await synchronize()
    }catch(e){state.sync=e.message;state.error=e.message;badge()}
  }
  $('disconnect').onclick=async()=>{
    if(scanning||!confirm('Stop syncing on this device? Copies already shared will remain in the folder.'))return
    if(native)await ask('disconnect');else await storage('folder',null)
    folder=null;badge()
  }
  $('sync').onclick=async()=>{
    if(folder&&!native)await folder.requestPermission({mode:'readwrite'})
    seen.clear();graphSeen.clear()
    await synchronize()
  }
  $('refreshFiles').onclick=()=>$('syncFiles').click()
  $('syncFiles').onchange=async event=>{
    const selected=new Map(Array.from(event.target.files,file=>[file.name,file]))
    event.target.value=''
    if(!selected.size||!folder)return
    try{
      for(const name of selected.keys()){
        const base=stableName(name)
        if(!filePattern.test(base)&&!graphPattern.test(base))throw Error('Choose Harness Pocket sync JSON files.')
        if(graphPattern.test(base)&&!graphEnabled)throw Error('Enable graph sync to refresh graph records.')
      }
      if(!confirm('Read these files from your private sync folder? Imported changes may sync to your other devices.'))return
      await synchronize(selected)
    }catch(error){state.sync=error.message;badge()}
  }
  setInterval(()=>{if(!document.hidden)void synchronize()},12000)
}
