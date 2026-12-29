// In-memory filesystem for the bundled plugin backends only. Persist atomic
// replacements through the same device-local storage as the tutor.
import {storage,state,badge} from './storage.js'
const files=new Map()
let pending=Promise.resolve()
export async function openPlugins(){
  for(const [key,value] of await storage('plugins')||[]){
    if(key==='flashcards/flashcards.json'){
      const record=JSON.parse(value)
      // The mobile worker is foreground-only. Never resubmit an in-flight
      // model call after termination. Offer the plugin's normal retry path.
      for(const batch of record.batches||[])for(const chunk of batch.chunks||[]){
        if(['running','queued','pending'].includes(chunk.status))chunk.taskId=null
      }
      files.set(key,JSON.stringify(record))
    }else files.set(key,value)
  }
}
export const committed=()=>pending
function flush(){
  const rows=[...files].filter(([name])=>!name.endsWith('.tmp'))
  pending=pending.catch(()=>{}).then(()=>storage('plugins',rows))
  pending.catch(()=>{state.error='Could not save plugin data. Check available storage.';badge()})
}
function missing(){throw Object.assign(Error('Missing plugin file'),{code:'ENOENT'})}
const fs={
  openSync:p=>p,fsyncSync(){},closeSync(){},mkdirSync(){},
  readFileSync:p=>files.get(p)??missing(),
  writeFileSync(p,v){files.set(p,String(v))},
  renameSync(p,d){files.set(d,files.get(p)??missing());files.delete(p);flush()},
  rmSync(p){files.delete(p)},
  unlinkSync(p){if(!files.delete(p))missing();if(!p.endsWith('.tmp'))flush()}
}
export const join=(...parts)=>parts.join('/')
export const basename=p=>p.split('/').at(-1)
export const dirname=p=>p.split('/').slice(0,-1).join('/')
export default fs
export const {openSync,fsyncSync,closeSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,unlinkSync}=fs
