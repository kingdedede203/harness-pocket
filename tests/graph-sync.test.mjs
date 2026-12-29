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
