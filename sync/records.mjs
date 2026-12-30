// A device owns one replaceable file per native chat. Ancestry tracks
// causality without comparing clocks on devices that can be offline for days.
const validId = /^chat_[A-Za-z0-9_-]{1,120}$/
const validRevision = /^[a-f0-9]{32}$/
export const filename = (device,id)=>'lh1-'+device+'-'+id+'.json'
export const filePattern = /^lh1-([a-f0-9]{32})-(chat_[a-zA-Z0-9_-]{1,120})\.json$/
export function uid(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
}
export function portable(c){
  if(!c || !validId.test(c.id)||typeof c.title!=='string'||!Array.isArray(c.messages)||
    !['practice','teach',undefined].includes(c.kind)||c.version>2||c.antigravityResume||
    ![c.createdAt,c.updatedAt].every(x=>typeof x==='string'&&Number.isFinite(Date.parse(x)))||
    !c.messages.every(m=>m && typeof m.id==='string' && ['user','assistant','toolResult','custom'].includes(m.role)))return null
  const {id,title,createdAt,updatedAt,messages,kind,tree,imageSnapshots,turns,sideChats}=c
  if(sideChats && (!Array.isArray(sideChats)||sideChats.some(s=>!s||s.antigravityResume||typeof s.id!=='string'||typeof s.anchor?.messageId!=='string'||!Array.isArray(s.messages))))return null
  return {id,title,createdAt,updatedAt,messages,kind,tree,imageSnapshots,turns,sideChats,version:2}
}
export function parseFile(name,raw){
  const m=filePattern.exec(name)
  if(!m)return null
  const item=JSON.parse(raw)
  const chat=portable(item.chat)
  if(!chat||chat.id!==m[2]||!validRevision.test(item.rev)||!Array.isArray(item.parents)||
    !item.parents.every(p=>validRevision.test(p))||item.parents.includes(item.rev))throw Error('Invalid conversation file: '+name)
  if(item.forks!==undefined && (!Array.isArray(item.forks)||!item.forks.every(rev=>item.parents.includes(rev))))throw Error('Invalid branch list')
  return {chat,rev:item.rev,parents:item.parents,...branchList(item.forks)}
}
function branchList(revisions){
  return revisions?.length?{forks:[...new Set(revisions)].sort()}:{}
}

function conflictCopy(frame){
  const chat={...frame.chat,id:'chat_fork_'+frame.rev,title:frame.chat.title+' (offline copy)'}
  return {chat,rev:frame.rev,parents:[]}
}

export function edit(record,prior){
  const chat=portable(record)
  if(!chat)throw Error('Unsupported conversation')
  if(prior && JSON.stringify(chat)===JSON.stringify(prior.chat))return prior
  return {chat,rev:uid(),parents:prior?[...prior.parents,prior.rev]:[],...branchList(prior?.forks)}
}
const prefix=(a,b)=>a.length<=b.length&&a.every((m,i)=>JSON.stringify(m)===JSON.stringify(b[i]))
// A longer side exchange is a continuation only if every previous
// thread and message is still present at the same teaching segment.
function containsHistory(newer,older){
  if(!prefix(older.messages,newer.messages))return false
  return (older.sideChats||[]).every(thread=>{
    const next=newer.sideChats?.find(item=>item.id===thread.id)
    return next && thread.anchor.messageId===next.anchor.messageId &&
      prefix(thread.messages,next.messages)
  })
}

export function merge(local,remote){
  if(!local)return {head:remote}
  if(local.chat.id!==remote.chat.id)throw Error('Mismatched conversations')
  if(local.rev===remote.rev){
    // Concurrent resolutions can learn additional ancestors for the same winner.
    if(remote.parents.every(parent=>local.parents.includes(parent)) &&
       (remote.forks||[]).every(rev=>local.forks?.includes(rev)))return {head:local}
    return {head:{...local,parents:[...new Set([...local.parents,...remote.parents])].sort(),
      ...branchList([...(local.forks||[]),...(remote.forks||[])])}}
  }
  if(remote.parents.includes(local.rev)){
    // The winner can arrive before the separately published conflict file.
    if(remote.forks?.includes(local.rev))return {head:remote,fork:conflictCopy(local)}
    return {head:remote}
  }
  if(local.parents.includes(remote.rev))return {head:local}
  // Concurrent heads. Resolve symmetrically. Each peer calculates the same
  // canonical revision and backup ID, even if both reconcile at once.
  let [a,b]=local.rev>remote.rev?[local,remote]:[remote,local]
  const keepA=containsHistory(a.chat,b.chat)
  const keepB=containsHistory(b.chat,a.chat)
  if(!keepA && keepB)[a,b]=[b,a]
  const parents=[...new Set([...a.parents,...b.parents,b.rev])].filter(x=>x!==a.rev).sort()
  const forks=[...(a.forks||[]),...(b.forks||[])]
  if(!keepA&&!keepB)forks.push(b.rev)
  const head={...a,parents,...branchList(forks)}
  if(keepA||keepB)return {head}
  return {head,fork:conflictCopy(b)}
}
