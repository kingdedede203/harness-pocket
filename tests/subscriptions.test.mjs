import test,{after} from 'node:test'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
const browser=process.env.LH_WEBKIT?await createRequire(resolve(process.env.LH_WEBKIT,'package.json'))('playwright').webkit.launch():null
after(async()=>browser?.close())
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {generateKeyPairSync,sign,createHash} from 'node:crypto'
import vm from 'node:vm'
const bundle=readFileSync(new URL('../ios/Offline/subscriptions.js',import.meta.url),'utf8')
const keys=generateKeyPairSync('rsa',{modulusLength:2048})
const jwk={...keys.publicKey.export({format:'jwk'}),kid:'test',alg:'RS256'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url')
async function demo(){
 const saved=new Map(),calls=[],env={saved,calls,mode:'normal'}
 const auth='https://auth.openai.com',api='https://api.openai.com/v1'
 let nonce,challenge
 const bridge=async({action,provider,value,url,headers,body,query,code,state})=>{
   switch(action){
    case 'get':return saved.get(provider)||''
    case 'put':saved.set(provider,value);return ''
    case 'erase':saved.delete(provider);return ''
    case 'authorize':{
      const data=new URLSearchParams(query)
      env.hostID=data.get('ext_agent_host_id')
      assert.match(env.hostID,/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
      nonce=data.get('nonce');challenge=data.get('code_challenge')
      assert.equal(state,data.get('state'))
      return JSON.stringify({state,client_id:'client',code:'code',redirect:'http://127.0.0.1:1234/auth/callback'})
    }
    case 'close':return ''
    case 'show':env.displayed=code;return ''
    case 'http':break
    default:throw Error('Unexpected interface')
   }
   const h=JSON.parse(headers),params=new URLSearchParams(body)
   calls.push(url)
   const json=(data,status=200)=>JSON.stringify({status,body:JSON.stringify(data),headers:{'content-type':'application/json'}})
   if(url===auth+'/api/accounts/oauth/token'){
     if(params.get('grant_type')==='authorization_code')assert.equal(createHash('sha256').update(params.get('code_verifier')).digest('base64url'),challenge)
     const now=Math.floor(Date.now()/1000)
     const input=encode({alg:'RS256',kid:'test'})+'.'+encode({sub:'account',nonce:env.mode==='nonce'?'wrong':nonce,iat:now,exp:now+600,iss:auth,aud:'client'})
     const jwt=input+'.'+sign('RSA-SHA256',Buffer.from(input),keys.privateKey).toString('base64url')
     return json({id_token:env.mode==='missing-id'?undefined:jwt,scope:env.mode==='missing-scope'?undefined:'openid profile email offline_access resource.invoke'+(env.mode==='scope'?'':' chatgpt.tokens.use.direct'),token_type:'bearer',access_token:'secret-chatgpt',expires_in:3600,refresh_token:'secret-refresh'})
   }
   if(url===auth+'/.well-known/jwks.json')return json({keys:[jwk]})
   if(url===api+'/models')return json({models:[{slug:'gpt-5',visibility:'list'},{slug:'gpt-5-mini',visibility:'hidden'}]})
   if(url.endsWith('/device/code'))return json({device_code:'secret-device',user_code:'TUTOR',verification_uri:url.includes('github.com')?'https://github.com/login/device':'https://auth.x.ai/activate',interval:1,expires_in:90})
   if(url.endsWith('access_token'))return json({access_token:'secret-github'})
   if(url.endsWith('oauth2/token'))return json({access_token:'secret-grok',refresh_token:'secret-refresh',expires_in:3600})
   if(url.endsWith('v2/token'))return json({token:'secret-copilot',expires_at:Date.now()/1000+3600})
   if(url.endsWith('/models'))return json({data:[{id:'gpt-5.4-nano',model_picker_enabled:true,policy:{state:'enabled'}},{id:'gpt-5.6-sol',model_picker_enabled:true,policy:{state:'disabled'}}]})
   if(!url.endsWith('/responses'))throw Error('Unexpected transport '+url)
   env.request=JSON.parse(body)
   env.bearer=h.authorization
   if(env.mode==='quota')return json({error:{message:'secret-upstream-error'}},429)
   const msg={id:'msg_test',type:'message',role:'assistant',content:[]}
   const events=[{type:'response.created',response:{id:'resp_1'}},{type:'response.output_item.added',item:msg},{type:'response.content_part.added',part:{type:'output_text',text:''}},{type:'response.output_text.delta',delta:'Orbit'},{type:'response.output_item.done',item:{...msg,content:[{type:'output_text',text:'Orbit'}]}}]
   if(env.mode==='question'){
     const item={type:'function_call',id:'fc_example',name:'recall',call_id:'call_q',arguments:'',...(url===api+'/responses'?{namespace:'learnharness'}:{})}
     const args=JSON.stringify({question:'What pulls the Moon inward?',correctAnswer:'Gravity'})
     events.splice(1,events.length,{type:'response.output_item.added',output_index:0,item},
       {type:'response.function_call_arguments.delta',output_index:0,delta:args},
       {type:'response.function_call_arguments.done',output_index:0,arguments:args},
       {type:'response.output_item.done',output_index:0,item:{...item,arguments:args}})
   }
   if(env.mode!=='interrupted')events.push({type:'response.completed',response:{id:'resp_1',status:'completed',usage:{input_tokens:4,output_tokens:2,total_tokens:6}}})
   return JSON.stringify({status:200,headers:{'content-type':'text/event-stream'},body:events.map(e=>'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join('')})
 }
 const scope=vm.createContext({performance,webkit:{messageHandlers:{credentials:{postMessage:bridge}}},crypto,TextEncoder,TextDecoder,TextDecoderStream,AbortController,AbortSignal,URL,URLSearchParams,Headers,Response,Request,Blob,ReadableStream,TransformStream,FormData,File,Uint8Array,ArrayBuffer,DataView,DOMException,atob,btoa,structuredClone,setTimeout,clearTimeout,setInterval,clearInterval,queueMicrotask,console})
 if(browser){
   const page=await browser.newPage()
   // Match the native file origin. No remote page or network calls are necessary.
   await page.route('https://**/*',route=>route.abort())
   await page.goto(new URL('./account-fixture.html',import.meta.url).href)
   assert.ok(await page.evaluate(()=>!!crypto.subtle && !!crypto.randomUUID))
   await page.exposeFunction('fixture',bridge)
   await page.evaluate(()=>{window.webkit={messageHandlers:{credentials:{postMessage:x=>window.fixture(x)}}}})
   await page.addScriptTag({content:bundle})
   scope.learnHarnessAccount=async cmd=>page.evaluate(cmd=>window.learnHarnessAccount(cmd),cmd)
 }else vm.runInContext(bundle,scope,{filename:'subscription-bundle'})
 env.dispatch=cmd=>scope.learnHarnessAccount(cmd)
 env.ask=async(provider,op,model)=>{
   const body=JSON.stringify({model,systemPrompt:'Teach',messages:[{role:'user',content:'Test',timestamp:1}],tools:[{name:'recall',description:'Recall',parameters:{type:'object',properties:{}}}]})
   const result=await scope.learnHarnessAccount({provider,op,body})
   assert.doesNotMatch(result,/secret-/)
   return JSON.parse(result)
 }
 return env
}
for(const [provider,model,auth] of [['chatgpt','gpt-5','chatgpt'],['github-copilot-subscription','gpt-5.4-nano','copilot'],['xai-subscription','grok-4.5','grok']]){
 test(provider+' login, catalog, plan inference, refresh and disconnect',async()=>{
  const d=await demo()
  const login=await d.ask(provider,'login')
  assert.ok(login.models?.includes(model),JSON.stringify([login,d.calls]))
  if(provider!=='chatgpt')assert.equal(d.displayed,'TUTOR')
  else assert.deepEqual(login.models,['gpt-5'])
  const answer=await d.ask(provider,'complete',model)
  assert.equal(answer.content?.[0]?.text,'Orbit',JSON.stringify([answer,d.calls]))
  assert.equal(d.bearer,'Bearer secret-'+auth)
  if(provider==='chatgpt'){assert.equal(d.request.store,false);assert.equal(d.request.tools[0].type,'namespace')}
  d.mode='question'
  const question=await d.ask(provider,'complete',model)
  assert.equal(question.content?.[0]?.name,'recall')
  assert.equal(question.content[0].arguments.correctAnswer,'Gravity')
  if(provider==='chatgpt')assert.equal(question.content[0].namespace,'learnharness')
  const row=JSON.parse(d.saved.get(provider));row.expires=0;d.saved.set(provider,JSON.stringify(row))
  assert.equal((await d.ask(provider,'status')).connected,true)
  assert.ok(JSON.parse(d.saved.get(provider)).expires>Date.now())
  d.mode='quota'
  const prev=d.calls.length
  assert.match((await d.ask(provider,'complete',model)).error,/limit/)
  assert.equal(d.calls.length,prev+1)
  await d.ask(provider,'disconnect')
  assert.equal(d.saved.has(provider),false)
  assert.ok((await d.ask(provider,'complete',model)).error)
 })
}
for(const mode of ['scope','nonce'])test('ChatGPT rejects invalid '+mode,async()=>{
 const d=await demo();d.mode=mode
 assert.ok((await d.ask('chatgpt','login')).error)
 assert.equal(d.saved.has('chatgpt'),false)
})
for(const mode of ['missing-id','missing-scope'])test('ChatGPT reauthorization cannot reuse an earlier grant with '+mode,async()=>{
 const d=await demo()
 assert.ok((await d.ask('chatgpt','login')).connected)
 const before=d.saved.get('chatgpt')
 d.mode=mode
 assert.ok((await d.ask('chatgpt','login')).error)
 assert.equal(d.saved.get('chatgpt'),before)
})
test('Migrate the v0.1.0 ChatGPT host without changing its UUID across logins',async()=>{
 const d=await demo(),id=crypto.randomUUID()
 d.saved.set('host',JSON.stringify({id}))
 for(let i=0;i<2;i++){
   assert.ok((await d.ask('chatgpt','login')).connected)
   assert.equal(d.hostID,'urn:uuid:'+id)
   assert.equal(JSON.parse(d.saved.get('host')).id,d.hostID)
 }
})
test('missing terminal event fails safely',async()=>{
 const d=await demo()
 await d.ask('chatgpt','login');d.mode='interrupted'
 assert.ok((await d.ask('chatgpt','complete','gpt-5')).error)
})
if(browser)test('Standalone lesson connects the interface to all three account adapters',async()=>{
 const adapter=await demo()
 const records=new Map(),page=await browser.newPage({viewport:{width:1180,height:820},hasTouch:true})
 try{
  await page.route('https://**/*',route=>route.abort())
  await page.exposeFunction('mobileBridge',async cmd=>{
    assert.ok(Object.values(cmd).every(x=>typeof x==='string'))
    if(cmd.action==='read')return records.get(cmd.key)||''
    if(cmd.action==='write'){assert.doesNotMatch(cmd.value,/secret-/);records.set(cmd.key,cmd.value);return ''}
    if(cmd.action==='connected')return false
    if(cmd.action==='subscription')return adapter.dispatch(cmd)
    throw Error('Unexpected action '+cmd.action)
  })
  await page.addInitScript(()=>{window.webkit={messageHandlers:{mobile:{postMessage:b=>window.mobileBridge(b)}}}})
  await page.goto(new URL('../ios/Offline/index.html',import.meta.url).href)
  await page.waitForSelector('#preferences[open]')
  for(const key of ['chatgpt','github-copilot-subscription','xai-subscription']){
   if(!await page.isVisible('#preferences'))await page.click('#sidebar-device')
   await page.selectOption('#provider',key)
   await page.click('#login',{timeout:10000})
   await page.waitForSelector('#planChoices',{timeout:12000})
   if(key!=='github-copilot-subscription'){
     await page.selectOption('#planModelEffort','medium')
     await page.selectOption('#planCheapEffort','low')
     await page.selectOption('#planVisionEffort','high')
     if(key==='xai-subscription'){
       await page.selectOption('#planVision','grok-4.5')
       assert.equal(await page.inputValue('#planVisionEffort'),'high')
       if(process.env.ROLE_PREVIEW)await page.screenshot({path:process.env.ROLE_PREVIEW})
     }
   }
   await page.click('#save',{timeout:12000})
   await page.waitForSelector('#preferences[open]',{state:'hidden'})
   assert.equal(JSON.parse(records.get('provider')).provider,key)
   if(key!=='github-copilot-subscription'){
     const roles=await page.evaluate(async()=>(await (await fetch('/api/settings')).json()).settings.models)
     assert.deepEqual(['strong','cheap','vision'].map(k=>roles[k].thinkingLevel),['medium','low','high'])
     await page.click('#sidebar-device')
     await page.waitForSelector('#planChoices')
     assert.equal(await page.inputValue('#planCheapEffort'),'low')
     assert.equal(await page.inputValue('#planVisionEffort'),'high')
     await page.click('#close')
   }
   const grok=key==='xai-subscription'
   const pick=async level=>{
     const pill=page.locator('[data-testid="stats-thinking"]:visible').first()
     await pill.click({timeout:4000})
     await page.locator('[data-testid="thinking-menu"]').getByText(level,{exact:true}).click({timeout:4000})
     await page.waitForFunction(l=>Array.from(document.querySelectorAll('[data-testid="stats-thinking"]')).some(el=>el.firstElementChild.textContent.trim()===l),level,{timeout:4000})
   }
   if(grok){
     await page.evaluate(()=>location.hash='/')
     await page.waitForFunction(()=>document.querySelector('[data-testid="stats-thinking"]')?.firstElementChild.textContent.trim()==='medium',null,{timeout:5000})
     await pick('high')
     assert.equal(JSON.parse(records.get('provider')).thinkingLevel,'high')
   }
   const id=await page.evaluate(async provider=>{
     const post=async(path,body)=>{
       const r=await fetch('/api/'+path,{method:'POST',body:JSON.stringify(body)})
       if(!r.ok)throw Error(await r.text())
       return r.json()
     }
     const {id}=await post('chats',{title:'Motion '+provider})
     location.hash='/chat/'+id
     await post('chat',{chatId:id,input:{type:'text',text:'Why does the moon circle Earth?'}})
     return id
   },key)
   await page.waitForFunction(()=>document.body.innerText.includes('Orbit'),null,{timeout:12000})
   const reply=JSON.parse(records.get(id)).frame.chat.messages.at(-1)
   assert.equal(reply.provider,key)
   assert.equal(reply.content[0].text,'Orbit')
   assert.equal(adapter.request.model,reply.model)
   assert.ok(adapter.request.tools.length>0)
   if(grok){
     assert.equal(adapter.request.reasoning.effort,'high')
     await pick('low')
     assert.equal(JSON.parse(records.get(id)).choice.thinkingLevel,'low')
     assert.equal(JSON.parse(records.get('provider')).thinkingLevel,'high')
   }
   await page.reload()
   await page.waitForFunction(()=>document.body.innerText.includes('Orbit'),null,{timeout:10000})
   if(grok){
     await page.waitForFunction(()=>document.querySelector('[data-testid="stats-thinking"]')?.firstElementChild.textContent.trim()==='low',null,{timeout:5000})
     adapter.mode='quota'
     await page.evaluate(chatId=>fetch('/api/chat',{method:'POST',body:JSON.stringify({chatId,input:{type:'text',text:'Explain more.'}})}).then(r=>r.json()),id)
     const failure=await page.evaluate(async id=>{
       await (await fetch('/api/chats/'+id+'/stream')).text()
       return (await (await fetch('/api/chats/'+id)).json()).turnError
     },id)
     assert.match(failure,/Grok.*HTTP 429/)
     assert.equal(adapter.request.reasoning.effort,'low')
     assert.match(JSON.parse(records.get(id)).turnError,/Grok.*429/)
     assert.ok(!JSON.parse(records.get(id)).frame.chat.turnError)
     await page.reload()
     await page.waitForFunction(()=>document.body.innerText.includes('HTTP 429'),null,{timeout:5000})
   }
  }
 }finally{await page.close()}
})
