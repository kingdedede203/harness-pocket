// Production integration test. Force disconnection at a separate loopback
// proxy for each client, including its service worker and all open streams.
import {readFileSync, mkdtempSync, rmSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {spawn} from 'node:child_process'
import {tmpdir} from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'
import {once} from 'node:events'
import http from 'node:http'
import assert from 'node:assert/strict'
const source=resolve(process.argv[2]),pkg=resolve(process.argv[3])
const load=createRequire(join(source,'package.json'))
const webkitDir=process.env.LH_WEBKIT
const engine=webkitDir?createRequire(join(resolve(webkitDir),'package.json'))('playwright').webkit:(await import('file://'+load.resolve('puppeteer-core'))).default
const profile=mkdtempSync(join(tmpdir(),'lh-profile-'))
const sockets=[]
async function listen(server){
  sockets.push(server)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return 'http://127.0.0.1:'+server.address().port
}
const slotServer=http.createServer()
const base=await listen(slotServer)
await new Promise(done=>slotServer.close(done))
const port=Number(new URL(base).port)
let calls=0
const model=await listen(http.createServer(async(req,res)=>{
  if(req.url==='/v1/models'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({data:[{id:'lesson',context_length:131072}]}))}
  for await (const _ of req) {}
  calls++
  res.writeHead(200,{'content-type':'text/event-stream'})
  const chunk=(delta,finish_reason=null)=>'data: '+JSON.stringify({id:'chatcmpl-test',object:'chat.completion.chunk',model:'lesson',created:1234567890,choices:[{index:0,delta,finish_reason}]})+'\n\n'
  res.end(chunk({role:'assistant',content:'An orbit is a continuous fall around a planet. What happens if sideways velocity drops to zero? Turn '+calls+'.'})+chunk({},'stop')+'data: [DONE]\n\n')
}))
const child=spawn(join(pkg,'node'),['host/start.mjs'],{cwd:pkg,stdio:['ignore','ignore','inherit'],env:{
  PATH:process.env.PATH,HOME:profile,LH_PROFILE:profile,LH_PORT:String(port),NEXT_TELEMETRY_DISABLED:'1'
}})
let browser
try{
  for(let i=0;i<60;i++){
    try{if((await fetch(base+'/_lh/identity')).status===401)break}catch{}
    await sleep(500)
  }
  const {token}=JSON.parse(readFileSync(join(profile,'device.json')))
  const api=(path,body,extra={})=>fetch(base+path,{headers:{cookie:'lh-local='+token,origin:base,'content-type':'application/json',...extra},body:JSON.stringify(body),method:body?'POST':'GET'})
  assert.equal((await api('/api/chats',{title:'blocked'},{origin:'https://example.org'})).status,403)
  assert.equal((await api('/_lh/pair',{code:'wrong'})).status,401)
  const etag=(await api('/api/custom-provider')).headers.get('etag')
  assert.equal((await api('/api/custom-provider',{authMode:'keyless',baseUrl:model+'/v1'},{'if-match':etag})).status,200)
  const slot={model:{provider:'custom',id:'lesson'},thinkingLevel:'off'}
  const settings=await fetch(base+'/api/settings/models',{headers:{cookie:'lh-local='+token,origin:base,'content-type':'application/json'},method:'PUT',body:JSON.stringify({strong:slot,cheap:slot,vision:slot})})
  assert.equal(settings.status,200,await settings.text())
  const {id}=await (await api('/api/chats',{title:'Orbital mechanics'})).json()
  const first=await api('/api/chat',{chatId:id,input:{type:'text',text:'Why do satellites stay in orbit?'}})
  assert.equal(first.status,200,await first.text())
  async function bridge(){
    let off=false
    const server=http.createServer((req,res)=>{
      if(off){res.writeHead(503);return res.end()}
      const r=http.request({host:'127.0.0.1',port,path:req.url,method:req.method,headers:{...req.headers,host:new URL(base).host,...(req.headers.origin?{origin:base}:{})}},dest=>{
        res.writeHead(dest.statusCode,dest.headers);dest.pipe(res)
      }).on('error',()=>res.destroy())
      res.on('close',()=>r.destroy())
      req.pipe(r)
    })
    return {origin:await listen(server),link:offline=>{off=offline;if(off)server.closeAllConnections()}}
  }
  browser=await engine.launch(webkitDir?{headless:true}:{executablePath:process.env.CHROME || '/usr/bin/google-chrome',headless:true,args:['--disable-background-networking','--disable-dev-shm-usage']})
  async function device(width,height){
    const ctx=webkitDir?await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true}):await browser.createBrowserContext()
    const page=await ctx.newPage()
    const {origin,link}=await bridge()
    page.link=link
    page.base=origin
    if(!webkitDir)await page.setViewport({width,height,hasTouch:true})
    else {
      const wait=page.waitForFunction.bind(page)
      page.waitForFunction=(fn,options,arg)=>wait(fn,arg,options)
    }
    page.on('pageerror',e=>console.log('page error',e.message.slice(0,220)))
    await page.goto(origin)
    await page.type('input',token)
    await Promise.all([page.waitForNavigation(),page.click('button')])
    await page.waitForSelector('#lh-status')
    await page.goto(origin+'/chat/'+id)
    await page.waitForFunction(()=>document.querySelector('#lh-status')?.textContent==='Connected')
    await page.waitForFunction(()=>navigator.serviceWorker?.controller!=null,{timeout:12000})
    await sleep(1800)
    return page
  }
  const a=await device(1180,820), b=await device(820,1180)
  async function round(page,other,text){
    await page.bringToFront()
    page.link(true)
    await page.reload({waitUntil:'domcontentloaded'})
    await page.waitForSelector('#lh-library textarea:not(:disabled)')
    await page.type('textarea',text)
    await page.click('.send')
    await page.waitForSelector('.waiting')
    await page.reload({waitUntil:'domcontentloaded'})
    await page.waitForSelector('.waiting')
    assert.ok(await page.evaluate(t=>document.body.innerText.includes(t),text))
    page.link(false)
    await page.waitForFunction(()=>!document.querySelector('.waiting'),{timeout:15000})
    await other.bringToFront()
    await other.waitForFunction(t=>document.body.innerText.includes(t),{timeout:15000},text)
    console.log('Received after offline restart:',text)
    await page.goto(page.base+'/chat/'+id)
    await sleep(2000)
  }
  await round(b,a,'It falls toward the planet.')
  await round(a,b,'Does the planet move too?')
  // Send with the actual desktop composer while connected, then with
  // that same UI still mounted but its link down.
  async function composer(page, other, text, offline) {
    await page.bringToFront()
    const box=await page.waitForSelector('[role="textbox"][contenteditable]:not([contenteditable="false"])',{visible:true})
    await box.click()
    await page.keyboard.type(text)
    if(offline)page.link(true)
    await page.keyboard.press('Enter')
    if(offline){
      await page.waitForSelector('.waiting',{timeout:10000})
      page.link(false)
      await page.waitForFunction(()=>!document.querySelector('.waiting'),{timeout:15000})
    }
    await other.bringToFront()
    await other.waitForFunction(t=>document.body.innerText.includes(t),{timeout:18000},text)
    await sleep(1700)
    console.log('Composer received:',text)
  }
  await composer(b,a,'How does gravity affect this?',false)
  await composer(a,b,'Can we compare orbital speeds?',true)
  const saved=await (await api('/api/chats/'+id)).json()
  assert.equal(saved.messages.filter(m=>m.role==='user').length,5)
  assert.equal(saved.messages.filter(m=>m.role==='assistant').length,5)
  assert.equal(calls,5)
  console.log('Both directions passed. Exactly five model calls.')
}finally{
  await browser?.close()
  for (const s of sockets){s.closeAllConnections();s.close()}
  if(child.exitCode===null){
    const stopped=once(child,'exit')
    child.kill('SIGTERM')
    await stopped
  }
  rmSync(profile,{recursive:true,force:true})
}
