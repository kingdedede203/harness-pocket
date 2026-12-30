import {choice,select,levels,modelIds} from './effort.js'
import {setupPlugins,pluginAPI} from './plugins.js'
import {sessionMarkdown,inputAppends,dismissAppends,phaseAt3Lh,hasUnresolvedQuestion,activeProblemOf,newGraphContextMessage,graphCostSummary,BUILTIN_THEMES} from '@/src/core'
import {graph,prepareGraph,importFiles,sourceDirectory,changeSourceDirectory,saveGraphPositions,extractionCoverage,extractionRuns,startExtraction} from './knowledge.js'
import {state,storage,restore,save,notify,now,LocalEvents,synchronize,native,ask,badge} from './storage.js'
import {setup,side,start,request} from './tutor.js'
import {uid} from '../sync/records.mjs'
export {state}
const oldFetch=window.fetch.bind(window)
const json=(x,status=200)=>Response.json(x,{status})
export function turnError(id){
  if(!state.pending[id]||state.busy.has(id))return undefined
  const problem=state.turnErrors[id]||(state.pending[id]==='offline'?'Offline.':'')
  return (problem?problem+' ':'')+'Saved locally. Open device settings to resume.'
}
function summary({id,title,createdAt,updatedAt,messages,kind}){
 return {id,title,createdAt,updatedAt,kind:kind||'teach',settings:choice(id),messageCount:messages.length,phase:phaseAt3Lh(messages),busy:state.busy.has(id),compacting:false,pendingQuestion:hasUnresolvedQuestion(messages),pendingProblem:!!activeProblemOf(messages)}
}
function catalog(){
 const slot=state.slot,{provider}=slot.model
 const ids=modelIds()
 return {providers:[{id:provider,keyPresent:true,envVar:''}],models:ids.map(id=>({provider,id,name:id,reasoning:levels(provider,id).some(l=>l!=='off'),input:['text','image'],supportedLevels:levels(provider,id),cost:null,contextWindow:null,maxTokens:null})),slots:state.settings.models,rolePins:{},defaults:slot}
}
async function handle(url,options={}){
 const path=url.split('?')[0],method=options.method||'GET',body=typeof options.body==='string'?JSON.parse(options.body):{}
 const [,,resource,id,action,part,operation]=path.split('/')
 switch(resource){
 case 'activity':return json({jobs:[],runs:[],graphRevision:graph().nodes.length,extractions:extractionRuns()})
 case 'plugins':return json(await pluginAPI(id,action,action==='documents'?options.body:body,method))
 case 'models':return json(method==='POST'?{outcome:'unchanged',catalog:catalog()}:catalog())
 case 'jobs':return json({jobs:[]})
 case 'themes':return json({themes:BUILTIN_THEMES})
 case 'subscriptions':return json({statuses:[]})
 case 'keys':return json({keys:[],providers:[]})
 case 'settings':
   if(method==='PUT'&&id==='models'){
     await select(body.strong)
     return json({ok:true,settings:state.settings})
   }
   if(method==='PUT'&&['appearance','chat','general','graph'].includes(id)){
     state.settings[id]=body;await storage('settings',state.settings);return json({ok:true,settings:state.settings})
   }
   if(method!=='GET')return json({error:'Use the device button for provider and sync settings.'},400)
   return json({settings:state.settings,dictationEngine:null})
 case 'graph':
   if(id==='sources'&&!action){
     if(method==='GET')return json(sourceDirectory())
     if(method==='POST')return json(await changeSourceDirectory(body))
   }
   if(id==='import'&&method==='POST'){
     const result=await importFiles(options.body,request)
     if(result.results.some(r=>r.ok))notify('activity-changed')
     return json(result)
   }
   if(id==='coverage'&&action==='extract'&&method==='POST'){
     if(extractionCoverage(body.chatId)?.running)return json({error:'Extraction is already running.'},409)
     const job=startExtraction(body.chatId,request)
     if(!job)return json({started:false})
     void job.catch(()=>{})
     return json({started:true},202)
   }
   if(id==='status')return json({runs:extractionRuns()})
   if(id==='costs')return json(graphCostSummary({chats:[],sources:[]},()=>null))
   if(id==='positions'&&method==='PUT')return json({positions:await saveGraphPositions(body)})
   if(id==='render-settings'||id==='positions'){
     if(method!=='GET')await storage('graph'+id,body)
     return json(await storage('graph'+id)||{})
   }
   if(!id)return json(graph())
   break
 case 'chat':{
   const c=state.chats[body.chatId],input=body.input
   if(!c)return json({error:'Unknown session'},404)
   if(state.busy.has(c.id))return json({error:'Already running'},409)
   if(!state.cfg.model)return json({error:'Configure this device first.'},400)
   if(input.type==='continue'&&state.pending[c.id])return json({ok:true})
   delete state.turnErrors[c.id]
   const extra=inputAppends(c,input)
   c.messages.push(...extra)
   if(!hasUnresolvedQuestion(c.messages))state.pending[c.id]=navigator.onLine?'review':'offline'
   const starting=navigator.onLine&&!!state.pending[c.id]
   await save(c,false,{deferSync:starting})
   if(starting)start(c.id)
   badge();return json({ok:true})
 }
 case 'chats':{
   if(!id&&method==='POST'){
     const c={id:'chat_'+uid(),title:(body.title||'New session').trim().slice(0,120),createdAt:now(),updatedAt:now(),version:2,messages:[],kind:body.kind==='practice'?'practice':undefined}
     if(body.graphContext?.propositions?.length)c.messages.push(newGraphContextMessage(body.graphContext.propositions,[]))
     if(state.cfg.model)state.choices[c.id]=state.slot
     await save(c);return json({id:c.id,title:c.title})
   }
   if(!id)return json({chats:Object.values(state.chats).map(summary).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))})
   const c=state.chats[id]
   if(!c)return json({error:'Unknown session'},404)
   if(action==='stream'){
     await state.busy.get(id)?.task
     return new Response('data: {"type":"turn-settled"}\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
   }
   if(action==='abort'||action==='stop'){state.busy.get(id)?.controller.abort();return json({ok:true})}
   if(action==='side-chats'){
     const active=state.busy.get(id)
     if(!part){
       const answering=active?.sideId?{[active.sideId]:''}:{}
       return method==='GET'?json({threads:c.sideChats||[],answering}):side(c,body)
     }
     const thread=c.sideChats?.find(t=>t.id===part)
     if(!thread)return json({error:'Unknown side conversation'},404)
     if(method==='POST'&&operation==='stop'){
       if(active?.sideId===part)active.controller.abort()
       return json({ok:true})
     }
     if(method!=='GET'||operation)return json({error:'Unsupported side conversation action'},405)
     // A reattached panel consumes the same terminal event as a new answer.
     if(active?.sideId===part)await active.task
     return new Response(JSON.stringify({type:'done',thread})+'\n',{headers:{'content-type':'application/x-ndjson'}})
   }
   if(action==='dismiss'){c.messages.push(...dismissAppends(c,body.input));await save(c);notify('record-changed',id);return json({ok:true})}
   if(action==='settings')return json({settings:method==='PUT'?await select(body,id):choice(id)})
   if(action==='images'&&c.imageSnapshots?.[part]){
     const image=c.imageSnapshots[part]
     return oldFetch('data:'+image.mimeType+';base64,'+image.data)
   }
   if(action)return json({error:'This operation requires desktop Harness Pocket.'},400)
   if(method==='DELETE'){await save(c,true);return json({ok:true,stats:{},graphRevision:0})}
   if(method==='PUT'){c.title=body.title;await save(c);return json({title:c.title})}
   return json({...c,settings:choice(id),coverage:extractionCoverage(id),turnInFlight:state.busy.has(id),compacting:false,turnError:turnError(id)})
 }
 }
 return json({error:'Desktop feature unavailable on this device.'},404)
}
export async function init(){
  window.EventSource=LocalEvents
  window.fetch=async(input,options)=>{
    if(typeof input==='string'&&input.startsWith('/api/')){
      try{return await handle(input,options)}catch(e){console.error(input,e);return json({error:e.message},400)}
    }
    return oldFetch(input,options)
  }
  await restore()
  state.settings=await storage('settings')||{version:1}
  await prepareGraph(request)
  await setup()
  await setupPlugins(catalog,request)
  async function transcript(id){
    try{
      const c=state.chats[id]
      if(!c)throw Error('Open a lesson to export it.')
      const value=sessionMarkdown(c.messages,{title:c.title,createdAt:c.createdAt,anchors:false,learnerRecord:true})
      if(native)await ask('export',{value})
      else {
        const a=document.createElement('a')
        a.href=URL.createObjectURL(new Blob([value],{type:'text/markdown'}))
        a.download='Harness Pocket.md';a.click()
        setTimeout(()=>URL.revokeObjectURL(a.href),30000)
      }
    }catch(e){state.error=e.message;badge()}
  }
  document.getElementById('export').onclick=()=>transcript(location.hash.split('/')[2])
  document.addEventListener('click',event=>{
    const target=event.target.closest?.('a[download]')?.getAttribute('href')
    const match=target?.match(/^\/api\/chats\/(chat_[\w-]+)\/markdown$/)
    if(match){event.preventDefault();void transcript(match[1])}
  },true)
  const recover=async()=>{
    await synchronize()
    if(navigator.onLine)for(const id in state.pending)if(state.pending[id]==='offline')start(id)
  }
  addEventListener('lh:folder-change',()=>{if(!document.hidden)void synchronize()})
  addEventListener('online',recover)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void recover()})
  if(!native&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(console.error)
  setTimeout(recover,0)
}
