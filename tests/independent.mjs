// The actual static iPad distribution with a test double for the four
// native services (protected files, folder access, API credential, HTTP).
import {readFileSync,writeFileSync,mkdirSync,readdirSync,mkdtempSync,rmSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawn} from 'node:child_process'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import http from 'node:http'
const source=resolve(process.argv[2]),pkg=resolve(process.argv[3])
const require=createRequire(join(source,'package.json'))
const {default:chrome}=await import(pathToFileURL(require.resolve('puppeteer-core')))
const tmp=mkdtempSync(join(tmpdir(),'lh-independent-')),folder=join(tmp,'sync'),profile=join(tmp,'pc')
mkdirSync(folder)
const local=new Map()
const wk=process.env.LH_WEBKIT
const browser=wk?await createRequire(resolve(wk,"package.json"))("playwright").webkit.launch():await chrome.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',headless:true})
const page=await browser.newPage()
if(wk){
 page.setViewport=({width,height})=>page.setViewportSize({width,height})
 page.evaluateOnNewDocument=fn=>page.addInitScript(fn)
 const wait=page.waitForFunction.bind(page)
 page.waitForFunction=(fn,options,arg)=>wait(fn,arg,options)
}
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
let providerProbe,exported,firstRequest,calls=0,child,desktopCalls=0,connected=true
const model=http.createServer(async(req,res)=>{
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'lesson',context_length:131072}]}))
 let request=''
 for await(const chunk of req)request+=chunk
 if(!request.includes('Gravity pulls them in'))return res.writeHead(400).end()
 desktopCalls++
 res.writeHead(200,{'content-type':'text/event-stream'})
 const chunk=(delta,finish_reason=null)=>'data: '+JSON.stringify({id:'chatcmpl-test',object:'chat.completion.chunk',model:'lesson',created:1234567890,choices:[{index:0,delta,finish_reason}]})+'\n\n'
 res.end(chunk({role:'assistant',content:'Desktop picked up the lesson.'})+chunk({},'stop')+'data: [DONE]\n\n')
})
try{
 await page.setViewport({width:1180,height:820,hasTouch:true})
 await page.exposeFunction('bridge',async({action,key,value,name,body,url})=>{
   switch(action){
    case 'connected':return true
    case 'list':if(!connected)throw Error('offline');return JSON.stringify(readdirSync(folder))
    case 'download':return readFileSync(join(folder,name),'utf8')
    case 'publish':if(!connected)throw Error('offline');writeFileSync(join(folder,name),value);return ''
    case 'configure':return ''
    case 'export':exported=value;return ''
    case 'read':return local.get(key)||''
    case 'write':local.set(key,value);return ''
    case 'complete':{
      if(providerProbe){
        assert.equal(url,providerProbe.url)
        const input=JSON.parse(body)
        assert.ok(input.tools.length>0)
        if(providerProbe.id==='anthropic'){
          assert.ok(input.system&&input.tools[0].input_schema)
          return JSON.stringify({content:[{type:'text',text:'Provider test anthropic'}]})
        }
        assert.ok(input.messages[0].role==='system'&&input.tools[0].function.parameters)
        return JSON.stringify({choices:[{message:{content:'Provider test '+providerProbe.id}}]})
      }
      assert.equal(url,'https://api.openai.com/v1/chat/completions')
      const req=JSON.parse(body)
      calls++
      firstRequest??=body
      const tool=(name,args)=>({role:'assistant',tool_calls:[{type:'function',id:'call_'+calls,function:{name,arguments:JSON.stringify(args)}}]})
      if(req.tools?.[0]?.function.name==='submit_findings'){
        const messageId=req.messages.at(-1).content.match(/TEACHER \[(.*?)\]/)[1]
        return JSON.stringify({choices:[{message:tool('submit_findings',{propositions:[{id:'p1',name:'Gravity',statement:'Gravity attracts masses.',messageId}],chains:[]})}]})
      }
      const message=calls===1?tool('recall',{question:'What keeps a satellite in orbit?',correctAnswer:'Gravity and forward motion.'}):calls===2?tool('probe_done',{assessment:{strands:[{strand:'Gravity',assessment:'Knows attraction.'}]}}):calls===3?tool('plan_init',{mermaid:'graph TD\ngravity[Gravity] --> speed[Orbital speed]'}):req.tools?.some(t=>t.function.name==='problem')?tool('problem',{mode:'recall',statement:'Find the orbital speed.',modelSolution:'Use the circular velocity formula.'}):{role:'assistant',content:'Local tutor answer '+calls}
      return JSON.stringify({choices:[{message}]})
    }
   }
 })
 await page.evaluateOnNewDocument(()=>{window.webkit={messageHandlers:{mobile:{postMessage:payload=>window.bridge(payload)}}}})
 const waitFor=async text=>page.waitForFunction(t=>document.body.innerText.includes(t),{timeout:22000},text)
 const send=async text=>{const b=await page.waitForSelector('[role=textbox][contenteditable=true]',{visible:true});await b.click();await page.keyboard.type(text);await page.keyboard.press('Enter')}
 await page.goto(pathToFileURL(join(pkg,'ios/Offline/index.html')).href)
 await page.waitForSelector('#preferences[open]')
 await page.type('#model','fixture')
 await page.type('#key','fixture-secret-do-not-sync')
 await page.click('#save')
 const attachment='input[type=file][accept*=".tex"][accept*="image/jpeg"]'
 await page.waitForSelector(attachment,wk?{state:"attached"}:{})
 const note='The satellite is moving sideways.'
 if(wk)await page.setInputFiles(attachment,{name:'readme.txt',mimeType:'text/plain',buffer:Buffer.from(note)})
 else {
   writeFileSync(join(tmp,'readme.txt'),note)
   await (await page.$(attachment)).uploadFile(join(tmp,'readme.txt'))
 }
 await waitFor(note)
 await page.click('[aria-label="Draw a sketch"]')
 const box=await (await page.$('.sketch canvas')).boundingBox()
 await page.mouse.move(box.x+60,box.y+60)
 await page.mouse.down()
 await page.mouse.move(box.x+220,box.y+80,{steps:15})
 await page.mouse.up()
 await page.click('.sketch [aria-label="Undo"]')
 await page.click('.sketch [aria-label="Redo"]')
 await page.click('.sketch button:last-child')
 await page.waitForSelector('[data-testid=composer] img')
 const offline=flag=>wk?page.context().setOffline(flag):page.setOfflineMode(flag)
 connected=false
 await offline(true)
 await page.waitForFunction(()=>!navigator.onLine,{timeout:5000})
 await send('Why do satellites stay up?')
 await waitFor('1 pending')
 assert.equal(calls,0)
 await page.reload()
 await waitFor('1 pending')
 assert.equal(calls,0)
 connected=true
 await offline(false)
 console.log('PASS: offline submission survived a reload without a model call')
 await waitFor('What keeps a satellite in orbit?')
 assert.ok(firstRequest.includes(note))
 assert.ok(firstRequest.includes('data:image/png;base64,'))
 console.log('PASS: sketch and attached text reached the provider request')
 connected=false
 await page.waitForFunction(()=>!document.querySelector('#device').innerText.includes('pending')&&document.querySelector('[role=textbox][contenteditable=true]'),{timeout:8000})
 await delay(350)
 await send('Gravity pulls them in.')
 await waitFor('Local tutor answer 4')
 assert.equal(calls,4)
 await page.reload()
 await waitFor('Orbital speed')
 await waitFor('Local tutor answer 4')
 connected=true
 await page.click('#sidebar-device');await page.click('#sync');await delay(600);await page.click('#close')
 const id=JSON.parse(local.get('ids'))[0]
 assert.ok(readdirSync(folder).length>0)
 for(const f of readdirSync(folder))assert.doesNotMatch(readFileSync(join(folder,f),'utf8'),/fixture-secret-do-not-sync/)
 console.log('PASS: PC off, local recall, assessment and plan, folder offline, reload and publish')
 // Start a real PC only after the entire first lesson has finished.
 model.listen(0,'127.0.0.1');await once(model,'listening')
 const sock=http.createServer().listen(0,'127.0.0.1');await once(sock,'listening')
 const port=sock.address().port;await new Promise(done=>sock.close(done))
 const origin='http://127.0.0.1:'+port
 child=spawn(join(pkg,'node'),['host/start.mjs','--sync',folder],{cwd:pkg,stdio:['ignore','ignore','inherit'],env:{
 PATH:process.env.PATH,HOME:tmp,LH_PROFILE:profile,LH_PORT:String(port),NEXT_TELEMETRY_DISABLED:'1'}})
 for(let i=0;i<60;i++){try{if((await fetch(origin+'/_lh/identity')).status===401)break}catch{}await delay(500)}
 assert.equal(JSON.parse(readFileSync(join(profile,'conversation-folder.json'))).path,folder)
 const {token}=JSON.parse(readFileSync(join(profile,'device.json')))
 const api=(path,body,headers={},method=body?'POST':'GET')=>fetch(origin+path,{headers:{cookie:'lh-local='+token,origin,'content-type':'application/json',...headers},body:JSON.stringify(body),method})
 const status=await api('/api/subscriptions',undefined,{'x-learnharness-subscriptions':'1'})
 assert.equal(status.status,200)
 const providers=await status.json()
 assert.ok(providers.chatgpt&&Array.isArray(providers.native))
 console.log('PASS: desktop subscription status endpoint responds without signing in')
 const etag=(await api('/api/custom-provider')).headers.get('etag')
 assert.equal((await api('/api/custom-provider',{authMode:'keyless',baseUrl:'http://127.0.0.1:'+model.address().port+'/v1'},{'if-match':etag})).status,200)
 const slot={model:{provider:'custom',id:'lesson'},thinkingLevel:'off'}
 assert.equal((await api('/api/settings/models',{strong:slot,cheap:slot,vision:slot},{},'PUT')).status,200)
 for(let i=0;i<30;i++){if((await api('/api/chats/'+id)).ok)break;await delay(500)}
 const imported=await (await api('/api/chats/'+id)).json()
 assert.equal(imported.tree?.nodes?.length,2,JSON.stringify(imported).slice(0,230))
 const accepted=await api('/api/chat',{chatId:id,input:{type:'text',text:'What about orbital speed?'}})
 assert.equal(accepted.status,200,await accepted.text())
 await waitFor('Desktop picked up the lesson.')
 assert.equal(desktopCalls,1)
 assert.equal(calls,4)
 console.log('PASS: desktop read native plan and answered, iPad adopted the reply automatically')
 // A side exchange must refresh the open lesson without another main turn.
 const sidePath='/api/chats/'+id+'/side-chats'
 const lesson=await (await api('/api/chats/'+id)).json()
 const messageId=lesson.messages.findLast(m=>m.role==='assistant').id
 const question=await api(sidePath,{
   anchor:{messageId,partId:messageId+'-t0',blockIndex:0,blockText:'Orbit'},
   text:'Why sideways?',requestId:'ask_desktop_fixture'
 })
 assert.equal(question.status,200,await question.text())
 const desktopThreads=(await (await api(sidePath)).json()).threads
 assert.equal(desktopThreads.length,1)
 assert.equal(desktopThreads[0].messages.length,2)
 await page.waitForSelector('[aria-label="Open side conversation"]',{timeout:26000})
 await page.click('[aria-label="Open side conversation"]')
 await waitFor('Why sideways?')
 await page.waitForSelector('[data-testid=side-helper-message]')
 const reopened=await page.evaluate(async path=>(await fetch(path)).text(),sidePath+'/'+desktopThreads[0].id)
 assert.deepEqual(JSON.parse(reopened),{type:'done',thread:desktopThreads[0]})
 assert.equal(await page.evaluate(()=>document.body.innerText.includes('side answer disconnected')),false)
 assert.deepEqual(JSON.parse(local.get(id)).frame.chat.sideChats,desktopThreads)
 await page.type('[data-testid=side-thread-input]','And at a higher speed?')
 await page.click('[aria-label="Send side question"]')
 await waitFor('Local tutor answer 5')
 let threads
 for(let i=0;i<32;i++){
   threads=(await (await api(sidePath)).json()).threads
   if(threads[0]?.messages.length===4)break
   await delay(500)
 }
 assert.deepEqual(threads,JSON.parse(local.get(id)).frame.chat.sideChats)
 assert.equal(threads[0].messages.length,4)
 assert.equal((await (await api('/api/chats/'+id)).json()).messages.length,lesson.messages.length)
 console.log('PASS: side-only exchange refreshes an open iPad lesson and returns to PC once')
 await page.keyboard.press('Escape')
 page.on('dialog',dialog=>dialog.accept())
 await page.click('#sidebar-device')
 await page.click('#export')
 await delay(300)
 assert.ok(exported.includes('Gravity pulls them in')&&exported.includes('Desktop picked up'))
 console.log('PASS: Markdown export includes both devices')
 await page.click('#extract')
 await page.waitForFunction(()=>document.getElementById('graphStatus').textContent.includes('Added 1'),{timeout:5000})
 assert.equal(JSON.parse(local.get('knowledge')).nodes.length,1)
 await page.click('#close')
 const importedNote=await page.evaluate(async()=>{
  const form=new FormData()
  form.append('files',new File(['A short note about gravity.'],'gravity.txt',{type:'text/plain'}))
  form.append('paths','gravity.txt')
  return (await fetch('/api/graph/import',{method:'POST',body:form})).json()
 })
 assert.equal(importedNote.results[0].ok,true,JSON.stringify(importedNote))
 assert.equal(JSON.parse(local.get('knowledge')).sources[0].filePath,'gravity.txt')
 console.log('PASS: on-device extraction, note import and persistent graph')
 await page.setViewport({width:820,height:1180,hasTouch:true})
 await page.evaluate(()=>location.hash='/')
 await delay(900)
 const practice=await page.evaluate(async()=>{
  const {id}=await (await fetch('/api/chats',{method:'POST',body:JSON.stringify({title:'Practice',kind:'practice'})})).json()
  location.hash='/chat/'+id
  return id
 })
 await delay(500)
 await page.evaluate(id=>fetch('/api/chat',{method:'POST',body:JSON.stringify({chatId:id,input:{type:'text',text:'A problem please.'}})}).then(r=>r.ok),practice)
 await waitFor('Find the orbital speed.')
 assert.deepEqual(errors,[])
 console.log('PASS: portrait practice problem')
 for(const [id,url] of Object.entries({anthropic:'https://api.anthropic.com/v1/messages',google:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',xai:'https://api.x.ai/v1/chat/completions',custom:'https://model.example/v1/chat/completions'})){
   providerProbe={id,url}
   await page.click('#sidebar-device')
   await page.evaluate(id=>{
     const select=document.getElementById('provider')
     select.value=id;select.onchange()
     document.getElementById('model').value='fixture'
     document.getElementById('endpoint').value='https://model.example/v1'
     document.getElementById('key').value='fake-provider-secret'
   },id)
   await page.click('#save')
   const accepted=await page.evaluate(async id=>{
     const c=await (await fetch('/api/chats',{method:'POST',body:JSON.stringify({title:id})})).json()
     return (await fetch('/api/chat',{method:'POST',body:JSON.stringify({chatId:c.id,input:{type:'text',text:'Hello.'}})})).ok
   },id)
   assert.equal(accepted,true)
   for(let k=0;k<50&&![...local.values()].some(v=>v.includes('Provider test '+id));k++)await delay(100)
   assert.ok([...local.values()].some(v=>v.includes('Provider test '+id)),id)
 }
 assert.deepEqual(errors,[])
 console.log('PASS: all five provider formats with simulated network responses')
}catch(e){
 console.log('Fixture progress',calls,await page.evaluate(()=>document.body.innerText.slice(-450)))
 throw e
}finally{
 if(child&&child.exitCode===null){const done=once(child,'exit');child.kill();await done}
 model.close();model.closeAllConnections()
 await browser.close()
 rmSync(tmp,{recursive:true,force:true})
}
