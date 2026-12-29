import {createHash} from './no-extractor.js'
import {state,storage,notify,$} from './storage.js'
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
const handlers=new Map(),instructions=new Map(),running=new Map()
export const pluginInstructions=()=>[...new Set([...instructions.values()].flatMap(items=>[...items]))].join('\n')
const plugins=BUILTIN_PLUGINS.map(manifest=>({id:manifest.id,manifest,enabled:true,origin:'core',revision:manifest.version,status:'active'}))
const tasks=new Map(),definitions=new Map()
let jobs=Promise.resolve()
function workers(request,pluginId,cleanup){
  return {
    register:def=>{
      definitions.set(def.id,def)
      const unregister=()=>{if(definitions.get(def.id)===def)definitions.delete(def.id)}
      cleanup.push(unregister)
      return unregister
    },
    list:()=>[...tasks.values()],get:id=>tasks.get(id),
    wait:id=>tasks.get(id).done,subscribe:()=>()=>{},
    cancel:id=>tasks.get(id)?.controller.abort(),
    start(kind,options){
      if(!state.cfg.model)throw Error('Select a model first.')
      if(options.model?.id!==state.settings.models.cheap.model.id||options.model.provider!==state.cfg.provider)throw Error('Choose the configured Cheap model for Flashcards.')
      const def=definitions.get(kind),controller=new AbortController(),cfg=state.cfg
      const item={id:crypto.randomUUID(),pluginId,requestId:options.requestId,status:'queued',controller}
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
const backends={'session-notes':noteBackend,'drawing-pad':drawings,'rich-code-blocks':renderers,flashcards:cards.activate}
let services
let changes=Promise.resolve()
function serialized(operation){
  const job=changes.then(operation)
  changes=job.catch(()=>{})
  return job
}
function deactivate(id){
  const lifecycle=running.get(id)
  lifecycle?.controller.abort()
  for(const cleanup of lifecycle?.cleanup.reverse()||[]){
    try{cleanup()}catch(error){console.warn('Plugin cleanup failed',id,error.message)}
  }
  running.delete(id)
  handlers.delete(id)
  instructions.delete(id)
}
async function activate(info){
  const {id}=info,callbacks=new Map(),texts=new Set()
  const controller=new AbortController(),cleanup=[]
  running.set(id,{controller,cleanup})
  try{
    await backends[id]({signal:controller.signal,dataDirectory:id,cleanup:fn=>cleanup.push(fn),
      learning:{getSession:key=>state.chats[key],graph:pluginGraph},inference:{catalog:services.catalog},
      workers:workers(services.request,id,cleanup),
      handle:(op,fn)=>{callbacks.set(op,fn);return ()=>callbacks.delete(op)},
      registerInstructions:({text})=>{texts.add(text);return ()=>texts.delete(text)},
      events:{emit:(topic,data)=>window.__lhPluginWindow?.manager.notify({pluginId:id,topic,data})}})
    handlers.set(id,callbacks)
    instructions.set(id,texts)
    delete info.error
    info.status='active'
  }catch(error){
    deactivate(id)
    info.status='error'
    info.error=error.message
  }
}
const infoFor=id=>plugins.find(plugin=>plugin.id===id)
function updateControls(){
  const list=$('pluginToggles')
  if(!list)return
  list.replaceChildren()
  for(const info of plugins){
    const row=document.createElement('label'),toggle=document.createElement('input')
    toggle.type='checkbox';toggle.checked=info.enabled;toggle.dataset.pluginId=info.id
    row.append(toggle,info.manifest.name)
    toggle.onchange=async()=>{
      toggle.disabled=true
      try{await setPluginEnabled(info.id,toggle.checked);$('pluginStatus').textContent=info.error||''}
      catch(error){$('pluginStatus').textContent=error.message}
      finally{toggle.checked=info.enabled;toggle.disabled=false}
    }
    list.append(row)
  }
  $('cards').hidden=!infoFor('flashcards').enabled
}
export function setPluginEnabled(id,enabled){
  return serialized(async()=>{
    const info=infoFor(id)
    if(!info||typeof enabled!=='boolean')throw Error('Choose a bundled plugin and a valid setting.')
    if(info.enabled===enabled&&info.status!=='error')return catalog()
    if(state.busy.size||[...tasks.values()].some(task=>task.pluginId===id&&['queued','running'].includes(task.status))){
      throw Error('Wait for active lesson or plugin work to finish.')
    }
    const disabled=plugins.filter(p=>p.id===id?!enabled:!p.enabled).map(p=>p.id)
    await storage('pluginprefs',disabled)
    info.enabled=enabled
    if(enabled){deactivate(id);await activate(info)}
    else{deactivate(id);info.status='disabled';delete info.error}
    $('cards').hidden=!infoFor('flashcards').enabled
    notify('plugins-changed')
    return catalog()
  })
}
const catalog=()=>({plugins,directory:'This iPad',communityEnabled:false})
export async function setupPlugins(catalog,request){
  services={catalog,request}
  await openPlugins()
  const disabled=new Set(await storage('pluginprefs')||[])
  window.__lhImportPlugin=async url=>{
    const id=url.split('/')[3]
    if(!Object.hasOwn(frontends,id)||!infoFor(id).enabled)throw Error('Plugin unavailable.')
    return frontends[id]
  }
  for(const info of plugins){
    info.enabled=!disabled.has(info.id)
    if(info.enabled)await activate(info)
    else info.status='disabled'
  }
  updateControls()
}
export async function pluginAPI(id,action,body,method){
  if(!id)return catalog()
  if(method==='PUT'&&!action)return setPluginEnabled(id,body.enabled)
  return serialized(async()=>{
    const info=infoFor(id)
    if(!info?.enabled||info.status!=='active')throw Error(info?.error||'Enable this plugin in device settings.')
    if(action==='documents'){
      const file=body.get('file')
      return {name:file.name,markdown:await textFrom(file),warnings:[]}
    }
    const callback=action==='call'&&handlers.get(id)?.get(body.operation)
    if(!callback)throw Error('Unavailable plugin action.')
    const result=await callback(body.input)
    await committed()
    return {result:result??null}
  })
}
