import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,readdirSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {edit,merge,uid,parseFile,filename,portable} from '../sync/records.mjs'
import {start} from '../sync/desktop.mjs'
const chat=(id='chat_abc',text='hi')=>({id,title:'Gravity',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),messages:[{role:'user',id:uid(),content:text}]})
const add=(prev,content)=>edit({...prev.chat,messages:[...prev.chat.messages,{role:'user',id:uid(),content}]},prev)
test('simultaneous offline branches converge with an identical backup ID',()=>{
  const base=edit(chat()),a=add(base,'A'),b=add(base,'B')
  const x=merge(a,b),y=merge(b,a)
  assert.deepEqual(x,y)
  assert.equal(new Set([x.head.chat.messages.at(-1).content,x.fork.chat.messages.at(-1).content]).size,2)
  assert.equal(merge(x.head,b).fork,undefined)
  assert.equal(merge(x.head,a).fork,undefined)
})
test('newer ancestors and retries do not overwrite an accepted reply',()=>{
  const a=edit(chat()),b=add(a,'two'),c=add(b,'three')
  for(const old of [a,b,c])assert.equal(merge(c,old).head,c)
  assert.equal(merge(a,c).head,c)
})
test('provider settings and private resume handles are excluded',()=>{
  const c={...chat(),settings:{model:'private'},auth:'secret',other:'secret'}
  assert.doesNotMatch(JSON.stringify(edit(c)),/secret|private/)
  assert.equal(portable({...c,antigravityResume:'private'}),null)
  assert.equal(portable({...c,sideChats:[{antigravityResume:'private'}]}),null)
  assert.equal(portable({...c,kind:'plugin:private'}),null)
  assert.equal(portable({...c,version:7}),null)
})
test('malformed, partial, mismatched and traversal files cannot become chats',()=>{
 const f=edit(chat()),name=filename(uid(),'chat_other')
 assert.equal(parseFile('../'+name,JSON.stringify(f)),null)
 assert.throws(()=>parseFile(name,JSON.stringify(f)))
 assert.throws(()=>parseFile(name,'{'))
})
test('desktop agent skips live chat, persists changes and receives updates after restart',t=>{
 const tmp=mkdtempSync(join(tmpdir(),'lh-folders-')),a=join(tmp,'pc'),b=join(tmp,'other'),shared=join(tmp,'sync')
 mkdirSync(shared)
 let A=start(shared,a),B=start(shared,b)
 t.after(()=>{A.stop();B.stop();rmSync(tmp,{recursive:true})})
 const path=dir=>join(dir,'chats/chat_abc.json')
 const get=dir=>JSON.parse(readFileSync(path(dir)))
 const write=(dir,x)=>writeFileSync(path(dir),JSON.stringify(x))
 const remote=chat()
 write(a,{...remote,settings:{model:'pc-only'}});A.tick();B.tick()
 assert.equal(get(b).messages[0].content,'hi')
 for(const fn of globalThis.__lhEventBus)fn({type:'turn-started',chatId:'chat_abc'})
 const withReply=add(edit(remote),'answer')
 write(b,withReply.chat);B.tick()
 assert.equal(readdirSync(shared).length,1)
 B.stop();B=start(shared,b);B.tick()
 A.tick();assert.equal(get(a).messages.length,1)
 A.stop();A=start(shared,a);A.tick()
 assert.equal(get(a).messages.length,2)
 assert.equal(get(a).settings.model,'pc-only')
 assert.equal(get(b).settings,undefined)
})
test('a partial cloud file does not prevent another lesson from arriving',t=>{
 const tmp=mkdtempSync(join(tmpdir(),'lh-folder-')),dir=join(tmp,'shared'),data=join(tmp,'desktop')
 mkdirSync(dir)
 const pc=start(dir,data)
 t.after(()=>{pc.stop();rmSync(tmp,{recursive:true})})
 const broken=filename('0'.repeat(32),'chat_broken')
 writeFileSync(join(dir,broken),'{')
 writeFileSync(join(dir,filename(uid(),'chat_abc')),JSON.stringify(edit(chat())))
 assert.deepEqual(pc.tick(),[broken])
 assert.equal(JSON.parse(readFileSync(join(data,'chats/chat_abc.json'))).title,'Gravity')
 writeFileSync(join(dir,broken),JSON.stringify(edit(chat('chat_broken'))))
 assert.deepEqual(pc.tick(),[])
 assert.equal(JSON.parse(readFileSync(join(data,'chats/chat_broken.json'))).id,'chat_broken')
})
