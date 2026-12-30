import {coverageOf,coveredSet,messageViewLines} from '@/src/core/coverage.ts'
import {failedOutputCallIds} from '@/src/core/native-messages.ts'
import {graphRecords,mergeGraph} from '../sync/graph.mjs'
import {readGraphSnapshot} from './graph-import.js'
import {applyOrganizationAction,emptySourceOrganization,parseOrganizationAction,parseSourceOrganization,placeImportedSource,placementOf} from '@/src/core/source-organization'
import {resolveSettings} from '@/src/core'
import {graphSnapshot,mergeFindings} from '@/src/core/graph.ts'
import {textFrom} from './files.jsx'
import {uid} from '../sync/records.mjs'
import {storage,state,now,$,notify,configureGraphSync,synchronize} from './storage.js'
let data={nodes:[],chains:[],coverage:[]}
let positions={}
export async function saveGraphPositions(input){
  const next={...positions}
  for(const {id} of graph().nodes){
    if(!Object.hasOwn(input,id))continue
    const {x,y}=input[id]||{}
    if(Number.isFinite(x)&&Number.isFinite(y))next[id]={x,y}
  }
  await storage('graphpositions',next)
  positions=next
  return positions
}
function deps(d){
  return {chatStore:{getChat:id=>state.chats[id]},graphStore:{
    readNodes:()=>d.nodes,readChains:()=>d.chains,readSources:()=>d.sources||[],readPositions:()=>positions,
    appendNode:n=>d.nodes.push(n),appendChain:c=>d.chains.push(c),
    rewriteLedgers:({chains})=>{if(chains)d.chains=chains},appendCheckpoint:()=>{}
  }}
}
export function graph(){return graphSnapshot(deps(data))}
const string={type:'string'},strings={type:'array',items:string}
const rows=properties=>({type:'array',items:{type:'object',properties,required:Object.keys(properties)}})
const tool={name:'submit_findings',description:'Submit core ideas anchored to teacher message IDs and their derivations.',parameters:{type:'object',properties:{
  propositions:rows({id:string,name:string,statement:string,messageId:string}),chains:rows({premises:strings,conclusion:string})
},required:['propositions','chains']}}
export function sourceDirectory(){
  const sources=Object.values(state.chats).map(chat=>({
    id:chat.id,kind:'chat',chatKind:chat.kind,label:chat.title,createdAt:chat.createdAt
  }))
  for(const source of data.sources||[]){
    sources.push({id:source.id,kind:'notes',label:placementOf(data.organization,source.id)?.name||source.filePath.split('/').pop(),
      filePath:source.filePath,createdAt:source.createdAt??null})
  }
  return {organization:data.organization,sources}
}

const newFolder=()=>({id:'folder_'+uid(),createdAt:now()})
export function changeSourceDirectory(body){
  return updateKnowledge(async()=>{
    const {organization,sources}=sourceDirectory()
    const ids=new Set(sources.map(source=>source.id))
    let next,createdFolderId
    if(body.action==='remove-folder'){
      next=structuredClone(organization)
      const folder=next.folders.find(folder=>folder.id===body.id)
      if(!folder)throw Error('Folder no longer exists.')
      next.folders=next.folders.filter(entry=>entry.id!==folder.id)
      for(const child of next.folders)if(child.parentId===folder.id)child.parentId=folder.parentId
      for(const placement of Object.values(next.placements))if(placement.folderId===folder.id)placement.folderId=folder.parentId
    }else{
      const action=parseOrganizationAction(body)
      if(action.action==='rename-source'){
        if(!sources.some(source=>source.id===action.id&&source.kind==='notes'))throw Error('Imported note no longer exists.')
        next=structuredClone(organization)
        next.placements[action.id]={folderId:placementOf(next,action.id)?.folderId??null,name:action.name}
      }else{
        const folder=newFolder()
        next=applyOrganizationAction(organization,action,ids,folder)
        if(action.action==='create-folder')createdFolderId=folder.id
      }
    }
    await saveKnowledge({...data,organization:next})
    notify('sources-changed')
    return {...sourceDirectory(),createdFolderId}
  })
}

export async function prepareGraph(request){
  positions=await storage('graphpositions')||{}
  data=await storage('knowledge')||data
  data.organization=data.organization?parseSourceOrganization(data.organization):emptySourceOrganization()
  // Only migrate explicit local extractions. A citation is not a coverage record.
  if(data.covered?.length){
    const ids=new Set(data.covered)
    const rows=[]
    for(const [chatId,foldedAt] of Object.entries(data.extractedAt||{})){
      const chat=state.chats[chatId]
      if(!chat)continue
      for(const {message,fp,tokens} of coverageOf(chat.messages,[],chatId).slots){
        if(tokens&&ids.has(message.id))rows.push({chatId,fp,tokens,foldedAt})
      }
    }
    await saveKnowledge({...data,covered:[],coverage:[...(data.coverage||[]),...rows]})
  }
  configureGraphSync({
    snapshot:()=>graphRecords(data),
    merge(incoming){
      return updateKnowledge(async()=>{
        const current=graphRecords(data)
        const merged=mergeGraph(current,incoming)
        if(JSON.stringify(merged)===JSON.stringify(current))return
        await saveKnowledge({...data,...merged,sources:merged.sources.map(source=>data.sources?.find(local=>local.id===source.id)||source)})
        notify('sources-changed')
        notify('activity-changed')
        window.dispatchEvent(new CustomEvent('lh:graph-revision'))
      })
    }
  })
  $('graphImport').onclick=()=>$('graphFile').click()
  $('graphFile').onchange=async event=>{
    const file=event.target.files[0]
    event.target.value=''
    if(!file)return
    try{
      if(file.size>20*1024*1024)throw Error('Choose a snapshot smaller than 20 MB.')
      const snapshot=readGraphSnapshot(await file.text())
      await updateKnowledge(async()=>{
        const merge=(current,incoming)=>[...new Map([...incoming,...current].map(row=>[row.id,row])).values()]
        await saveKnowledge({...data,nodes:merge(data.nodes,snapshot.propositions),
          chains:merge(data.chains,snapshot.chains),sources:merge(data.sources||[],snapshot.sources)})
      })
      notify('sources-changed')
      window.dispatchEvent(new CustomEvent('lh:graph-revision'))
      setTimeout(synchronize,0)
      $('graphStatus').textContent='Imported desktop graph. Open Home or Chains to view it.'
    }catch(error){$('graphStatus').textContent=error.message}
  }
  $('extract').onclick=async()=>{
    const id=location.hash.split('/')[2],status=$('graphStatus')
    status.textContent=''
    try{
      const job=startExtraction(id,request)
      if(!job){status.textContent='No new tutor prose to extract.';return}
      $('extract').disabled=true;status.textContent='Extracting ideas…'
      const result=await job
      status.textContent='Added '+result.nodes+' ideas. Open Home to see the graph.'
    }catch(error){status.textContent=error.message}
    finally{$('extract').disabled=false}
  }
}

const activeExtractions=new Map(),failures=new Map()
const graphEnabled=()=>resolveSettings(state.settings).graph.enabled
export function extractionCoverage(id){
  const chat=state.chats[id]
  if(!chat||chat.kind==='practice'||!graphEnabled())return null
  const entries=data.coverage||[]
  const {slots,coveredCount,uncoveredCount,coveredTokens,uncoveredTokens}=coverageOf(chat.messages,entries,id)
  let lastFoldedAt=null
  for(const row of entries)if(row.chatId===id&&(!lastFoldedAt||row.foldedAt>lastFoldedAt))lastFoldedAt=row.foldedAt
  return {totalMessages:slots.length,coveredCount,uncoveredCount,coveredTokens,uncoveredTokens,
    running:activeExtractions.has(id),lastFoldedAt,lastError:failures.get(id)??null}
}
export const extractionRuns=()=>[...activeExtractions.values()].map(({job,...run})=>run)
export function startExtraction(id,request){
  const chat=state.chats[id]
  if(!chat||chat.kind==='practice')throw Error('Open a teaching session to extract its ideas.')
  if(!graphEnabled())throw Error('The knowledge graph is disabled.')
  if(activeExtractions.has(id))return activeExtractions.get(id).job
  const {slots,uncovered}=coverageOf(chat.messages,data.coverage||[],id)
  const failed=failedOutputCallIds(chat.messages)
  const source=uncovered.map(index=>{
    const {message,fp,tokens}=slots[index]
    return {id:message.id,fp,tokens,text:messageViewLines(message,message.id,failed).join('\n')}
  })
  if(!source.length)return
  if(!navigator.onLine)throw Error('Connect to the internet before extracting the lesson.')
  if(!state.cfg.model)throw Error('Choose a model for this device first.')
  if(!confirm('Send new tutor prose to your provider for one additional model call?'))return
  failures.delete(id)
  const job=extract(request,id,source).catch(error=>{
    failures.set(id,error.message)
    throw error
  }).finally(()=>{
    activeExtractions.delete(id)
    notify('activity-changed')
  })
  activeExtractions.set(id,{id,chatId:id,sessionId:id,title:chat.title,label:chat.title,phase:'extracting',startedAt:Date.now(),job})
  notify('activity-changed')
  return job
}

let lastWrite=Promise.resolve()
function updateKnowledge(run){
  const job=lastWrite.then(run)
  lastWrite=job.catch(()=>{})
  return job
}
async function saveKnowledge(next){
  await storage('knowledge',next)
  data=next
}

function extract(request,id,source,filePath){
  return updateKnowledge(()=>apply(request,id,source,filePath))
}
async function apply(request,id,source,filePath){
      if(!filePath){
        const covered=coveredSet(data.coverage||[],id)
        source=source.filter(message=>!covered.has(message.fp))
      }
      if(!source.length)return {nodes:0,chains:0}
      const message=await request(TUTOR_DATA.extract,[{role:'user',content:source.map(p=>filePath?'TEACHER ['+p.id+'] '+p.text:p.text).join('\n\n')}],[tool])
      const f=message.content.find(c=>c.name==='submit_findings')?.arguments
      if(!Array.isArray(f?.propositions)||!Array.isArray(f.chains))throw Error('Model did not return a usable graph.')
      const ids=new Set(),links=[]
      for(const p of f.propositions){
        if(![p.id,p.statement,p.name].every(x=>typeof x==='string'&&x.trim())||!source.some(m=>m.id===p.messageId)||ids.has(p.id))throw Error('Invalid source anchor. No graph changes were saved.')
        ids.add(p.id);p.aliases=[]
        const existing=data.nodes.find(n=>n.statement.trim()===p.statement.trim())
        if(existing)links.push({id:p.id,linkTo:existing.id})
      }
      for(const chain of f.chains)if(!ids.has(chain.conclusion)||!Array.isArray(chain.premises)||!chain.premises.length||!chain.premises.every(id=>ids.has(id)&&id!==chain.conclusion))throw Error('Invalid reasoning chain.')
      const updated=structuredClone(data)
      const result=mergeFindings(id,f,{links},deps(updated),{foldedAt:now()})
      if(filePath){
        (updated.sources??=[]).push({id,filePath,createdAt:now()})
        updated.organization=placeImportedSource(updated.organization,id,filePath,newFolder)
      }else{
        const foldedAt=now()
        ;(updated.coverage??=[]).push(...source.map(({fp,tokens})=>({chatId:id,fp,tokens,foldedAt})))
      }
      await saveKnowledge(updated)
      notify('sources-changed')
      notify('activity-changed')
      window.dispatchEvent(new CustomEvent('lh:graph-revision'))
      setTimeout(synchronize,0)
      return result
}
export async function importFiles(form,request){
  const files=form.getAll('files'),paths=form.getAll('paths'),results=[]
  for(const [requestIndex,file] of files.entries()){
    const filePath=paths[requestIndex],row={filePath,requestIndex}
    try{
      const text=await textFrom(file)
      if(!confirm('Send '+filePath+' to your model provider for knowledge extraction?'))throw Error('Import cancelled.')
      const id='src_'+uid(),stats=await extract(request,id,[{id,text}],filePath)
      results.push({...row,ok:true,outcome:'completed',stats})
    }catch(e){results.push({...row,ok:false,outcome:'failed',error:e.message})}
  }
  return {results}
}

export function pluginGraph(){
  return {propositions:data.nodes,chains:data.chains,sessions:Object.fromEntries(Object.values(state.chats).map(c=>[c.id,c.title])),fileSources:Object.fromEntries((data.sources||[]).map(s=>[s.id,s.filePath]))}
}
