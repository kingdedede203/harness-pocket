// Explicit-state model checker. Each edge uses the production snapshot merge.
// The independent oracle tracks authored message IDs, never revision ordering.
import assert from 'node:assert/strict'
import {merge,edit,parseFile,filename} from '../sync/records.mjs'
import {mergeGraph} from '../sync/graph.mjs'

const time='2026-01-01T00:00:00Z'
const revision=n=>n.toString(16).padStart(32,'0')
const id='chat_model'
const root={rev:revision(0),parents:[],chat:{
  id,title:'Lesson',createdAt:time,updatedAt:time,version:2,
  messages:[{role:'assistant',id:'anchor',content:'Lesson'}]
}}
const key=value=>JSON.stringify(value)
function extend(frame,kind,author){
  const chat=structuredClone(frame.chat)
  if(kind==='main')chat.messages.push({role:'user',id:String(author),content:String(author)})
  else{
    chat.sideChats??=[{id:'side_anchor',anchor:{messageId:'anchor'},open:true,createdAt:time,messages:[]}]
    chat.sideChats[0].messages.push({role:'user',id:String(author),text:String(author),at:time})
  }
  const next=edit(chat,frame)
  next.rev=revision(author)
  return parseFile(filename(revision(author),id),key(next))
}
function messages(frame){
  return [...frame.chat.messages,...(frame.chat.sideChats||[]).flatMap(t=>t.messages)].map(m=>m.id)
}
function receive(replica,frame){
  if(replica.deleted)return replica
  const {head,fork}=merge(replica.head,frame)
  const backups={...replica.backups}
  if(fork)backups[fork.chat.id]=fork
  return {...replica,head,backups}
}
function contents(replica){
  return new Set([replica.head,...Object.values(replica.backups)].flatMap(messages))
}
function check(replica){
  if(replica.deleted)return
  for(const frame of [replica.head,...Object.values(replica.backups)]){
    assert(!frame.parents.includes(frame.rev))
    assert.equal(new Set(messages(frame)).size,messages(frame).length)
  }
  assert(Object.keys(replica.backups).length<=1)
}
let states=0,edges=0
// The folder retains the latest publication per writer and can replay any
// prior publication. Not taking an edge represents delay, offline or restart
// from the same durable state. A deleted profile ignores all incoming frames.
function explore(kinds){
  const initial={head:root,backups:{},edited:false,deleted:false}
  const queue=[{peers:[initial,initial],slots:[root,root],past:[root]}]
  const seen=new Set()
  for(const state of queue){
    const signature=key(state)
    if(seen.has(signature))continue
    seen.add(signature)
    states++
    const {peers,slots,past}=state
    const step=(i,peer,publication)=>{
      const next={peers:peers.with(i,peer),slots,past}
      if(publication){
        next.slots=slots.with(i,publication)
        if(!past.some(f=>key(f)===key(publication)))next.past=[...past,publication]
      }
      edges++
      if(!seen.has(key(next)))queue.push(next)
    }
    for(const [i,peer] of peers.entries()){
      check(peer)
      for(const packet of past){
        const next=receive(peer,packet)
        if(peer.deleted)assert.equal(next,peer)
        else{
          const expected=new Set(contents(peer))
          if(!peer.head.parents.includes(packet.rev))for(const m of messages(packet))expected.add(m)
          assert.deepEqual(contents(next),expected,key({peer,packet,next}))
          assert.deepEqual(receive(next,packet),next)
          if(peer.head.parents.includes(packet.rev))assert.equal(next.head,peer.head)
        }
        step(i,next)
      }
      if(peer.deleted)continue
      step(i,{...peer,deleted:true,head:null,backups:{}})
      if(!peer.edited)step(i,{...peer,head:extend(peer.head,kinds[i],i+1),edited:true})
      step(i,peer,peer.head)
    }
    if(peers.some(p=>p.deleted))continue
    // Quiescence: reconnect both writers and exchange the latest frames.
    const [a,b]=peers
    const left=receive(a,b.head),right=receive(b,a.head)
    assert.deepEqual(left.head,right.head)
    const wanted=new Set([...contents(a),...contents(b)])
    // Conflict copies are independent lessons delivered by the same folder.
    const union={...left.backups,...right.backups}
    assert.deepEqual(contents({...left,backups:union}),wanted)
    assert.deepEqual(contents({...right,backups:union}),wanted)
  }
}
for(const a of ['side','main'])for(const b of ['side','main'])explore([a,b])
console.log('Conversation model:',states,'states,',edges,'transitions')

// Independently generated snapshots cover every pair of main/side prefixes,
// including the same side question with and without the final answer.
const histories=[]
for(let m=0;m<=3;m++)for(let s=0;s<=3;s++){
  let frame=root
  for(let n=1;n<=m;n++)frame=extend(frame,'main',10+n)
  for(let n=1;n<=s;n++)frame=extend(frame,'side',20+n)
  histories.push({m,s,chat:frame.chat})
}
for(const a of histories)for(const b of histories){
  const left={chat:a.chat,rev:revision(1),parents:[]}
  const right={chat:b.chat,rev:revision(2),parents:[]}
  const result=merge(left,right)
  assert.deepEqual(result,merge(right,left))
  assert.equal(!!result.fork,(a.m-b.m)*(a.s-b.s)<0)
}
console.log('History dominance:',histories.length**2,'ordered pairs')

// Graph equality here means the sets of proposition IDs, logical chains,
// sources, aliases and provenance. Display order is local.
function graph(mask){
  const graph={nodes:[],chains:[],sources:[]}
  if(mask&1)graph.nodes.push({id:'a',statement:'A',aliases:[],provenance:[]})
  if(mask&2)graph.nodes.push({id:'b',statement:'B',aliases:[],provenance:[]})
  if(mask&4)graph.chains.push({id:'ab',premises:['a'],conclusion:'b',provenance:[]})
  if(mask&8)graph.sources.push({id:'src_s',filePath:'s'})
  return graph
}
const normalized=g=>Object.values(g).map(rows=>rows.map(key).sort())
for(let a=0;a<16;a++)for(let b=0;b<16;b++)for(let c=0;c<16;c++){
  const x=graph(a),y=graph(b),z=graph(c)
  const expected=normalized(graph(a|b|c))
  assert.deepEqual(normalized(mergeGraph(mergeGraph(x,y),z)),expected)
  assert.deepEqual(normalized(mergeGraph(x,mergeGraph(y,z))),expected)
}
console.log('Graph union: 4096 ordered triples')

// Exercise the actual iPad adapter with a durable in-memory store and a
// separately controlled Files view. Reloading the module drops all caches.
const disk=new Map()
const cloud=new Map()
const controls=new Map()
globalThis.window={webkit:{messageHandlers:{mobile:{postMessage:async request=>{
  switch(request.action){
    case 'connected': return true
    case 'read': return disk.get(request.key)||''
    case 'write': disk.set(request.key,request.value);return ''
    case 'list': return key([...cloud.keys()])
    case 'download': return cloud.get(request.name)
    case 'publish': cloud.set(request.name,request.value);return ''
    default: throw Error('Unexpected bridge action')
  }
}}}}}
globalThis.document={getElementById(name){
  if(!controls.has(name))controls.set(name,{})
  return controls.get(name)
}}
globalThis.location={hash:'#/chat/'+id}
const interval=globalThis.setInterval
globalThis.setInterval=(...args)=>interval(...args).unref()
async function boot(sequence){
  const adapter=await import('../mobile/storage.js?boot='+sequence)
  await adapter.restore()
  return adapter
}
const pcFile=filename(revision(80),id)
cloud.set(pcFile,key(root))
let ipad=await boot(1)
await ipad.synchronize()
const newer=extend(root,'side',1)
cloud.set(pcFile,key(newer))
ipad.state.busy.set(id,{})
await ipad.synchronize()
assert.equal(ipad.state.frames[id].rev,root.rev)
assert.notEqual(ipad.state.sync,'Folder checked')
ipad.state.busy.delete(id)
await ipad.synchronize()
assert.equal(ipad.state.frames[id].rev,newer.rev)
cloud.set(pcFile,key(root))
await ipad.synchronize()
assert.equal(ipad.state.frames[id].rev,newer.rev)
// The provider continues returning the original stable file. A new path
// delivers later bytes, and the explicit Files picker works even if the
// entire directory view remains frozen.
const fresh=extend(newer,'main',2)
const delivery='lhv-'+revision(12)+'-'+pcFile
cloud.set(delivery,key(fresh))
await ipad.synchronize()
assert.equal(ipad.state.frames[id].rev,fresh.rev)
cloud.delete(delivery)
const recovered=extend(fresh,'side',3)
const selected=new Map([[pcFile,{text:async()=>key(recovered)}]])
await ipad.synchronize(selected)
await ipad.synchronize()
assert.equal(ipad.state.frames[id].rev,recovered.rev)
assert.equal(Object.keys(ipad.state.chats).length,1)
await ipad.save(ipad.state.chats[id],true)
assert.equal(JSON.parse(disk.get(id)).removed,true)
ipad=await boot(2)
cloud.set(pcFile,key(extend(newer,'main',2)))
await ipad.synchronize()
assert.equal(ipad.state.chats[id],undefined)
assert.equal(ipad.state.removed[id],true)
assert.equal(cloud.size,1)
console.log('iPad adapter: busy deferral, side-only update, rollback, deletion and restart passed')

const local={...structuredClone(root.chat),id:'chat_local'}
ipad.state.busy.set(local.id,{})
await ipad.save(local)
await ipad.synchronize()
assert.equal(JSON.parse(disk.get(local.id)).dirty,true)
const out=filename(ipad.state.device,local.id)
assert.equal(cloud.has(out),false)
local.messages.push({id:'reply',role:'assistant',content:'done'})
await ipad.save(local)
ipad.state.busy.delete(local.id)
await ipad.synchronize()
assert.equal(JSON.parse(cloud.get(out)).chat.messages.length,2)
assert.equal(JSON.parse(disk.get(local.id)).dirty,false)
