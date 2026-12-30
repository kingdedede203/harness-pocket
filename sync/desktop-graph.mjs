import {originalName,publishDelivery} from './delivery.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {graphDelta,graphFilename,graphPattern,graphRecords,mergeGraph,readGraphFrame} from './graph.mjs'
import {uid} from './records.mjs'

const empty={nodes:[],chains:[],sources:[]}
export function desktopGraph(folder,data,device,emit){
  const dir=path.join(data,'graph')
  const file=name=>path.join(dir,name)
  const read=name=>fs.existsSync(file(name))?fs.readFileSync(file(name),'utf8'):''
  const rows=name=>read(name).split('\n').filter(Boolean).map(line=>JSON.parse(line))
  const stamp=file=>{
    const stat=fs.lstatSync(file)
    if(!stat.isFile())throw Error('Expected a regular graph file')
    return [stat.size,stat.mtimeMs,stat.ino].join('/')
  }
  const save=(file,value)=>{
    const tmp=file+'.'+uid()+'.tmp'
    fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'})
    fs.renameSync(tmp,file)
  }
  const seen=new Map()
  let sent=''
  return names=>{
    const failures=[]
    const format=read('format.json')
    if(format&&JSON.parse(format).version!==1)throw Error('Unsupported desktop graph format')
    const sources=JSON.parse(read('sources.json')||'{}')
    const before=mergeGraph(empty,graphRecords({
      coverage:rows('coverage.jsonl').filter(row=>/^chat_[\w-]{1,120}$/.test(row.chatId)),
      nodes:rows('nodes.jsonl'),chains:rows('chains.jsonl'),sources:Object.values(sources)
    }))
    let merged=before
    const accepted=[]
    for(const name of names){
      const logical=originalName(name),peer=graphPattern.exec(logical)
      if(!peer||peer[1]===device)continue
      try{
        const target=path.join(folder,name),key=stamp(target)
        if(seen.get(name)===key)continue
        merged=mergeGraph(merged,readGraphFrame(logical,fs.readFileSync(target,'utf8')))
        accepted.push([name,key])
      }catch{failures.push(name)}
    }
    const delta=graphDelta(before,merged)
    if(Object.values(delta).some(list=>list.length)){
      fs.mkdirSync(dir,{recursive:true,mode:0o700})
      if(!format)save(file('format.json'),{version:1})
      for(const [name,list] of [['nodes.jsonl',delta.nodes],['chains.jsonl',delta.chains],['coverage.jsonl',delta.coverage||[]]]){
        if(list.length)fs.appendFileSync(file(name),list.map(row=>JSON.stringify(row)+'\n').join(''),{mode:0o600})
      }
      if(delta.sources.length){
        for(const row of delta.sources)sources[row.id]=row
        save(file('sources.json'),sources)
      }
      emit('sources-changed')
      emit('activity-changed')
    }
    for(const [name,key] of accepted)seen.set(name,key)
    if(!merged.nodes.length&&!merged.chains.length&&!merged.coverage?.length)return failures
    const encoded=JSON.stringify(merged),target=path.join(folder,graphFilename(device))
    if(encoded!==sent||!fs.existsSync(target)){
      save(target,{version:1,device,...merged})
      publishDelivery(folder,graphFilename(device),{version:1,device,...merged})
      sent=encoded
    }
    return failures
  }
}
