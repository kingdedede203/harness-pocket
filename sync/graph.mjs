// Versioned, additive graph snapshots. Keep settings and local file paths out
// of the shared folder. Chain identity follows LearnHarness's premise set.
export const graphPattern=/^lhg1-([a-f0-9]{32})\.json$/
export const graphFilename=device=>'lhg1-'+device+'.json'
const text=value=>typeof value==='string'&&value.length>0
const points=rows=>{
  if(!Array.isArray(rows))throw Error('Invalid graph provenance')
  return rows.map(({chatId,messageId})=>{
    if(!text(chatId)||typeof messageId!=='string')throw Error('Invalid graph provenance')
    return {chatId,messageId}
  })
}
export function graphRecords({nodes,chains,sources=[]}){
  if(!Array.isArray(nodes)||!Array.isArray(chains)||!Array.isArray(sources))throw Error('Invalid graph records')
  return {
    nodes:nodes.map(({id,name,statement,aliases,createdAt,provenance})=>{
      if(![id,name,statement,createdAt].every(text)||!Array.isArray(aliases)||!aliases.every(a=>typeof a==='string'))throw Error('Invalid graph proposition')
      return {id,name,statement,aliases,createdAt,provenance:points(provenance)}
    }),
    chains:chains.map(({id,premises,conclusion,createdAt,provenance})=>{
      if(![id,conclusion,createdAt].every(text)||!Array.isArray(premises)||!premises.length||!premises.every(text))throw Error('Invalid graph chain')
      return {id,premises,conclusion,createdAt,provenance:points(provenance)}
    }),
    sources:sources.map(({id,filePath,importedAt,createdAt})=>{
      if(!/^src_[\w-]{1,120}$/.test(id)||!text(filePath))throw Error('Invalid graph source')
      return {id,filePath:filePath.split(/[/\\]/).pop()||id,importedAt:importedAt||createdAt||'1970-01-01T00:00:00Z'}
    })
  }
}
export function readGraphFrame(name,raw){
  if(raw.length>20*1024*1024)throw Error('Graph sync file exceeds 20 MB')
  const match=graphPattern.exec(name),frame=JSON.parse(raw)
  if(!match||frame.version!==1||frame.device!==match[1])throw Error('Invalid graph sync file')
  return graphRecords(frame)
}
const pointKey=p=>JSON.stringify([p.chatId,p.messageId])
const chainKey=c=>JSON.stringify([[...new Set(c.premises)].sort(),c.conclusion])
const union=(left,right,key)=>[...new Map([...left,...right].map(item=>[key(item),item])).values()]
export function mergeGraph(local,remote){
  const nodes=new Map(),chains=new Map(),sources=new Map()
  for(const row of [...local.nodes,...remote.nodes]){
    const old=nodes.get(row.id)
    nodes.set(row.id,old?{...old,
      aliases:[...new Set([...old.aliases,row.statement,...row.aliases])].filter(alias=>alias&&alias!==old.statement),
      provenance:union(old.provenance,row.provenance,pointKey)}:row)
  }
  for(const row of [...local.chains,...remote.chains]){
    const key=chainKey(row),old=chains.get(key)
    chains.set(key,old?{...old,provenance:union(old.provenance,row.provenance,pointKey)}:row)
  }
  for(const row of [...local.sources,...remote.sources])if(!sources.has(row.id))sources.set(row.id,row)
  return {nodes:[...nodes.values()],chains:[...chains.values()],sources:[...sources.values()]}
}
export function graphDelta(before,after){
  const missing=(key,identity)=>{
    const prior=new Map(before[key].map(row=>[identity(row),JSON.stringify(row)]))
    return after[key].filter(row=>prior.get(identity(row))!==JSON.stringify(row))
  }
  const id=row=>row.id
  return {nodes:missing('nodes',id),chains:missing('chains',chainKey),sources:missing('sources',id)}
}
