// Snapshot exchange is explicit. The conversation folder keeps its existing format.
const text=value=>typeof value==='string'&&value.length>0
const provenance=points=>Array.isArray(points)&&points.every(point=>text(point?.chatId)&&typeof point.messageId==='string')
export function readGraphSnapshot(source){
  const {propositions,chains,fileSources}=JSON.parse(source)
  if(!Array.isArray(propositions)||!Array.isArray(chains))throw Error('Choose a LearnHarness desktop graph snapshot.')
  const ids=new Set()
  for(const node of propositions){
    if(!text(node?.id)||ids.has(node.id)||!text(node.name)||!text(node.statement)||!text(node.createdAt)
      ||!Array.isArray(node.aliases)||!node.aliases.every(text)||!provenance(node.provenance)){
      throw Error('The graph snapshot contains an invalid proposition.')
    }
    ids.add(node.id)
  }
  for(const chain of chains){
    if(!text(chain?.id)||!text(chain.createdAt)||!ids.has(chain.conclusion)||!Array.isArray(chain.premises)
      ||!chain.premises.length||!chain.premises.every(id=>ids.has(id))||!provenance(chain.provenance)){
      throw Error('The graph snapshot contains an invalid chain.')
    }
  }
  const sources=Object.entries(fileSources||{}).filter(([id,path])=>id.startsWith('src_')&&text(path))
    .map(([id,filePath])=>({id,filePath}))
  return {propositions,chains,sources}
}
