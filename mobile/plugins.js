import {createHash} from './no-extractor.js'
import {state,storage} from './storage.js'
import {openPlugins,committed} from './plugin-store.js'
import {textFrom} from './files.jsx'
import {pluginGraph} from './knowledge.js'
import * as notes from '@/plugins/session-notes/dist/main.js'
import * as flash from '@/plugins/flashcards/dist/main.js'
import * as drawing from '@/plugins/drawing-pad/dist/main.js'
import * as rich from '@/plugins/rich-code-blocks/dist/main.js'
import {activate as drawings} from '@/plugins/drawing-pad/src/backend.ts'
import {activate as renderers} from '@/plugins/rich-code-blocks/src/backend.ts'
import cards from '@/plugins/flashcards/src/backend.cjs'
const frontends={'session-notes':notes,flashcards:flash,'drawing-pad':drawing,'rich-code-blocks':rich}
const handlers=new Map(),instructions=new Set()
export const pluginInstructions=()=>[...instructions].join('\n')
const plugins=BUILTIN_PLUGINS.map(manifest=>({id:manifest.id,manifest,enabled:true,origin:'core',revision:manifest.version,status:'active'}))
const tasks=new Map(),definitions=new Map()
let jobs=Promise.resolve()
function workers(request){
  return {
    register:def=>{definitions.set(def.id,def);return ()=>definitions.delete(def.id)},
    list:()=>[...tasks.values()],get:id=>tasks.get(id),
    wait:id=>tasks.get(id).done,subscribe:()=>()=>{},
    cancel:id=>tasks.get(id)?.controller.abort(),
    start(kind,options){
      if(!state.cfg.model)throw Error('Select a model first.')
      if(options.model?.id!==state.settings.models.cheap.model.id||options.model.provider!==state.cfg.provider)throw Error('Choose the configured Cheap model for Flashcards.')
      const def=definitions.get(kind),controller=new AbortController(),cfg=state.cfg
      const item={id:crypto.randomUUID(),requestId:options.requestId,status:'queued',controller}
      tasks.set(item.id,item)
      item.done=jobs=jobs.then(async()=>{
        try{
          if(controller.signal.aborted||cfg!==state.cfg)throw Error('Cancelled')
          item.status='running'
          const answer=await request(def.instructions,[{role:'user',content:options.prompt}],[{name:'submit_result',description:'Submit the requested flashcards.',parameters:def.resultSchema}],controller.signal)
          const result=answer.content.find(b=>b.name==='submit_result')?.arguments
          def.validateResult(result,{input:options.input})
          if(controller.signal.aborted)throw Error('Cancelled')
          item.result=result;item.status='succeeded'
        }catch{item.status=controller.signal.aborted?'cancelled':'failed'}
      })
      return item
    }
  }
}
function noteBackend(ctx){
  const session=id=>{
    if(!/^chat_[A-Za-z0-9_-]{1,120}$/.test(id)||!state.chats[id])throw Error('Open a saved session for notes.')
    return 'note_'+id
  }
  const read=async({sessionId})=>await storage(session(sessionId))||{text:'',revision:null}
  ctx.handle('read-note',read)
  ctx.handle('save-note',async input=>{
    const before=await read(input)
    const {text,expected,sessionId}=input
    if(typeof text!=='string')throw Error('Invalid note')
    if(before.text===text)return {status:'saved',revision:before.revision}
    if(before.revision!==expected)return {status:'conflict'}
    const revision=createHash('sha256').update(text).digest('hex')
    await storage(session(sessionId),{text,revision})
    return {status:'saved',revision}
  })
}
export async function setupPlugins(catalog,request){
  await openPlugins()
  window.__lhImportPlugin=async url=>{
    const id=url.split('/')[3]
    if(!Object.hasOwn(frontends,id))throw Error('Only bundled plugins may run.')
    return frontends[id]
  }
  for(const [id,activate] of Object.entries({'session-notes':noteBackend,'drawing-pad':drawings,'rich-code-blocks':renderers,flashcards:cards.activate})){
    const local=new Map()
    handlers.set(id,local)
    try{
      await activate({signal:new AbortController().signal,dataDirectory:id,cleanup(){},
        learning:{getSession:key=>state.chats[key],graph:pluginGraph},inference:{catalog},workers:workers(request),
        handle:(op,fn)=>{local.set(op,fn);return ()=>local.delete(op)},
        registerInstructions:({text})=>{instructions.add(text);return ()=>instructions.delete(text)},
        events:{emit:(topic,data)=>window.__lhPluginWindow?.manager.notify({pluginId:id,topic,data})}})
    }catch(e){const info=plugins.find(p=>p.id===id);info.status='error';info.error=e.message}
  }
}
let changes=Promise.resolve()
export async function pluginAPI(id,action,body){
  if(!id)return {plugins,directory:'This iPad',communityEnabled:false}
  if(action==='documents'){
    const file=body.get('file')
    return {name:file.name,markdown:await textFrom(file),warnings:[]}
  }
  if(action!=='call')throw Error('Only bundled plugins are supported.')
  const callback=handlers.get(id)?.get(body.operation)
  if(!callback)throw Error(plugins.find(p=>p.id===id)?.error||"Unavailable plugin action.")
  const job=changes.then(async()=>{
    const result=await callback(body.input)
    await committed()
    return {result}
  })
  changes=job.catch(()=>{})
  return job
}
