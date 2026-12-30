import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {desktopGraph} from '../sync/desktop-graph.mjs'
import {graphDelta,graphFilename,graphRecords,mergeGraph,readGraphFrame} from '../sync/graph.mjs'
const first='1'.repeat(32),second='2'.repeat(32)
const empty={nodes:[],chains:[],sources:[]}
const time='2026-01-01T00:00:00Z'
const node=(id)=>({id,name:id,statement:id+' is a proposition.',aliases:[],createdAt:time,
  provenance:[{chatId:'chat_example',messageId:'msg_'+id}]})
const chain={id:'arg_one',premises:['n_a'],conclusion:'n_b',createdAt:time,provenance:[]}

test('graph additions round-trip after folder becomes available and repeat scans are idempotent',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'lh-graph-'))
  try{
    const inbox=path.join(root,'shared'),data=path.join(root,'desktop'),graph=path.join(data,'graph')
    fs.mkdirSync(graph,{recursive:true})
    const events=[]
    fs.writeFileSync(path.join(graph,'nodes.jsonl'),JSON.stringify(node('n_a'))+'\n')
    const tick=desktopGraph(inbox,data,first,event=>events.push(event))
    // The desktop integration starts ticking only when the folder exists.
    fs.mkdirSync(inbox)
    assert.deepEqual(tick([]),[])
    const file=graphFilename(first)
    const disk=name=>fs.readFileSync(path.join(inbox,name),'utf8')
    const ipad=mergeGraph(empty,readGraphFrame(file,disk(file)))
    assert.deepEqual(ipad.nodes.map(node=>node.id),['n_a'])
    const advanced=mergeGraph(ipad,{...empty,nodes:[node('n_b')],chains:[chain]})
    const ipadFile=graphFilename(second)
    fs.writeFileSync(path.join(inbox,ipadFile),JSON.stringify({version:1,device:second,...advanced}))
    assert.deepEqual(tick(fs.readdirSync(inbox)),[])
    assert.deepEqual(tick(fs.readdirSync(inbox)),[])
    const desktop=readGraphFrame(file,disk(file))
    assert.equal(desktop.nodes.length,2)
    assert.equal(desktop.chains.length,1)
    assert.equal(fs.readFileSync(path.join(graph,'nodes.jsonl'),'utf8').trim().split('\n').length,2)
    assert.deepEqual(events,['sources-changed','activity-changed'])
    const restart=desktopGraph(inbox,data,first,event=>events.push(event))
    assert.deepEqual(restart(fs.readdirSync(inbox)),[])
    assert.deepEqual(events,['sources-changed','activity-changed'])
    assert.deepEqual(graphDelta(desktop,mergeGraph(desktop,advanced)),empty)
  }finally{fs.rmSync(root,{recursive:true,force:true})}
})
test('only graph data and source labels cross the folder',()=>{
  const data=graphRecords({...empty,sources:[{id:'src_notes',filePath:'/Users/local/Notes/Physics.md',extractions:[{token:'secret'}]}]})
  assert.equal(data.sources[0].filePath,'Physics.md')
  assert.doesNotMatch(JSON.stringify(data),/secret|Users/)
  assert.throws(()=>readGraphFrame(graphFilename(first),JSON.stringify({version:1,device:second,...data})))
})

test('coverage without findings survives offline replay in both directions',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'lh-coverage-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const folder=path.join(root,'shared')
  fs.mkdirSync(folder)
  const row={chatId:'chat_a',fp:'1'.repeat(64),tokens:12,foldedAt:time}
  const other={...row,fp:'2'.repeat(64)}
  const newer={...row,foldedAt:'2026-02-02T00:00:00Z'}
  const setup=(device,entry)=>{
    const dir=path.join(root,device)
    fs.mkdirSync(path.join(dir,'graph'),{recursive:true})
    fs.writeFileSync(path.join(dir,'graph/coverage.jsonl'),JSON.stringify(entry)+'\n')
    const tick=desktopGraph(folder,dir,device,()=>{})
    return ()=>assert.deepEqual(tick(fs.readdirSync(folder)),[])
  }
  const a=setup(first,{...row,private:'hidden'}),b=setup(second,other)
  a();b();a();b()
  for(const dev of [first,second]){
    const file=graphFilename(dev),raw=fs.readFileSync(path.join(folder,file),'utf8')
    assert.doesNotMatch(raw,/hidden/)
    assert.deepEqual(new Set(readGraphFrame(file,raw).coverage),new Set([row,other]))
    assert.equal(fs.readFileSync(path.join(root,dev,'graph/coverage.jsonl'),'utf8').trim().split('\n').length,2)
  }
  assert.deepEqual(mergeGraph(empty,{...empty,coverage:[row,newer,row]}).coverage,[newer])
  assert.throws(()=>graphRecords({...empty,coverage:[{...row,fp:'oops'}]}))
})
