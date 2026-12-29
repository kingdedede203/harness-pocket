import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {turnQueue} from '../host/turns.mjs'
const turn=(text='one')=>({id:randomUUID(),chatId:'chat_1',input:{type:'text',text},base:'0/'})
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'lh-test-'))
  const chat={messages:[]}, posts=[]
  let queue, handler
  function start(){
    queue?.close()
    queue=turnQueue(join(dir,'receipts.sqlite'),async(path,body)=>{
      if(!body)return Response.json(chat)
      posts.push(body)
      if(handler)return handler(body)
      chat.messages.push({role:'user',id:randomUUID(),content:body.input.text},{id:randomUUID(),role:'assistant'})
      return Response.json({ok:true})
    })
  }
  t.after(()=>{queue.close();rmSync(dir,{recursive:true})})
  start()
  return {posts,chat,start,send:op=>queue.submit(op),override:fn=>{handler=fn}}
}
test('lost acknowledgement, then host restart, has one downstream effect',async t=>{
  const h=setup(t), op=turn()
  assert.equal((await h.send(op)).status,200)
  h.start()
  assert.equal((await h.send(op)).status,200)
  assert.equal((await h.send({...op,input:{type:'text',text:'changed'}})).status,422)
  assert.equal(h.posts.length,1)
})
test('busy chat waits. Simultaneous clients do not race the tutor',async t=>{
  const h=setup(t),op=turn()
  h.chat.turnInFlight=true
  assert.equal((await h.send(op)).body.state,'wait')
  assert.equal(h.posts.length,0)
  h.chat.turnInFlight=false
  const both=await Promise.all([h.send(op),h.send(turn())])
  assert.deepEqual(both.map(x=>x.status),[200,409])
  assert.equal(h.posts.length,1)
})
test('offline replies may follow their own accepted predecessor across restart',async t=>{
  const h=setup(t),a=turn(),b={...turn('second'),previous:a.id}
  await h.send(a)
  h.start()
  assert.equal((await h.send(b)).status,200)
  assert.deepEqual(h.posts.map(x=>x.input.text),['one','second'])
})
test('stale reply and further intervention are retained for review',async t=>{
  const h=setup(t),a=turn()
  await h.send(a)
  assert.equal((await h.send(turn())).body.state,'review')
  h.chat.messages.push({id:'other',role:'user'})
  assert.equal((await h.send({...turn(),previous:a.id})).body.state,'review')
  assert.equal(h.posts.length,1)
})
test('ambiguous upstream commit remains fenced after a process restart',async t=>{
  const h=setup(t),a=turn()
  h.override(()=>{throw Error('lost connection during dispatch')})
  assert.equal((await h.send(a)).status,412)
  h.start()
  assert.equal((await h.send(a)).body.state,'review')
  assert.equal(h.posts.length,1)
})
test('malformed and traversal identifiers never reach upstream',async t=>{
  const h=setup(t)
  for (const op of [null,{}, {...turn(),chatId:'../other'}, {...turn(),id:'3'}])assert.equal((await h.send(op)).status,400)
  assert.equal(h.posts.length,0)
})
test('refused turn can be retried after a provider is set up',async t=>{
  const h=setup(t),op=turn()
  h.override(()=>Response.json({error:'model missing'},{status:503}))
  assert.equal((await h.send(op)).body.state,'review')
  h.override(null)
  assert.equal((await h.send(op)).status,200)
})
