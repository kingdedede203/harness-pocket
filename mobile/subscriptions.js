// Runs only in a separate WKContentWorld. The lesson page never has a handle
// to this world, its keychain channel, the loopback callback or OAuth tokens.
import {jwtVerify,createLocalJWKSet} from 'jose'
import {githubCopilotOAuth} from 'pi/auth/oauth/github-copilot.js'
import {xaiOAuth} from 'pi/auth/oauth/xai.js'
import {GITHUB_COPILOT_MODELS as github} from 'pi/providers/github-copilot.models.js'
import {XAI_MODELS as grok} from 'pi/providers/xai.models.js'
import {OPENAI_MODELS as openai} from 'pi/providers/openai.models.js'
import {streamSimple as responses} from 'pi/api/openai-responses.js'
import {streamSimple as completions} from 'pi/api/openai-completions.js'
import {streamSimple as anthropic} from 'pi/api/anthropic-messages.js'
import {normalizeContext} from 'pi/utils/transcript.js'
import {transformMessages} from 'pi/api/transform-messages.js'

const platform=(action,args={})=>globalThis.webkit.messageHandlers.credentials.postMessage({action,...args})
const issuer='https://auth.openai.com',resource='https://api.openai.com/v1'
const scopes='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
const providers={chatgpt:null,'github-copilot-subscription':githubCopilotOAuth,'xai-subscription':xaiOAuth}
const apis={'openai-responses':responses,'openai-completions':completions,'anthropic-messages':anthropic}
const bytes=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
const random=()=>bytes(crypto.getRandomValues(new Uint8Array(32)))
class Notice extends Error {}
function check(test,message='Sign-in verification failed. Please reconnect.'){if(!test)throw new Notice(message)}
const load=async provider=>JSON.parse(await platform('get',{provider})||'null')
const put=(provider,record)=>platform('put',{provider,value:JSON.stringify(record)})
const authProblem='Could not authorize this account. Check the subscription and try again.'
const catalogProblem='No compatible models were returned. Refresh the list or check account permissions.'
const denied=status=>'HTTP '+status+' · '+({
  400:'The provider rejected the request. Try a different model or effort level.',
  401:'Your session expired. Sign in again.',
  402:'The provider requires additional plan access or credits.',
  403:'Access denied. Check model availability and account permissions.',
  404:'The model or endpoint is unavailable. Refresh the list and choose another model.',
  413:'This request is too large. Try a shorter lesson or smaller attachment.',
  422:'The model rejected the request format. Try a different model.',
  429:'Rate or usage limit reached. Check your plan and try again later.'
}[status]||(status>=500?'The provider is temporarily unavailable.':'Provider request failed.'))
async function transport(target,init={}){
  const url=new URL(target.url||target)
  const method=init.method||'GET'
  // Pi tries to opt into unconfigured Copilot model policies on login.
  // This application never edits a user's account policies.
  if(url.pathname.endsWith('/policy'))return new Response(null,{status:403})
  if(init.signal?.aborted)throw new Notice('Cancelled')
  const headers=Object.fromEntries(new Headers(init.headers))
  const result=JSON.parse(await platform('http',{url:url.href,method,headers:JSON.stringify(headers),body:String(init.body??'')}))
  if(init.signal?.aborted)throw new Notice('Cancelled')
  return new Response(result.body||null,{status:result.status,headers:result.headers})
}
// OAuth modules use global fetch. This assignment only affects the isolated world.
globalThis.fetch=transport
async function json(url,init){
  const response=await transport(url,init)
  check(response.ok,denied(response.status))
  return response.json()
}
async function grant(params,nonce,prior){
  const body=await json(issuer+'/api/accounts/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...params,resource})})
  const clientId=params.client_id
  let subject=prior?.subject
  const refreshing=params.grant_type==='refresh_token'
  if(!refreshing||body.id_token){
    check(typeof body.id_token==='string')
    const keys=await json(issuer+'/.well-known/jwks.json')
    const {payload:p}=await jwtVerify(body.id_token,createLocalJWKSet(keys),{algorithms:['RS256'],issuer,audience:clientId,requiredClaims:['iat','sub','exp'],clockTolerance:5})
    check(typeof p.sub==='string'&&p.sub&&(!nonce||nonce===p.nonce)&&(!subject||p.sub===subject))
    check((p.azp===undefined||p.azp===clientId)&&(!Array.isArray(p.aud)||p.aud.length<2||p.azp===clientId))
    subject=p.sub
  }
  const allowed=body.scope?.split(/\s+/)||(refreshing?prior.allowed:[])
  check(scopes.split(' ').every(s=>allowed.includes(s)),'ChatGPT plan use was not granted. Reconnect and review the requested permissions.')
  check(body.token_type?.toLowerCase()==='bearer'&&typeof body.access_token==='string'&&body.access_token&&!body.access_token.startsWith('sk-')&&body.expires_in>0)
  const refresh=body.refresh_token||(refreshing&&prior.refresh)
  check(refresh)
  return {clientId,subject,allowed,refresh,access:body.access_token,expires:Date.now()+body.expires_in*1000-60000}
}
async function openAI(previous){
  const verifier=random(),nonce=random(),state=random()
  const challenge=bytes(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))
  let profile=await load('host')
  // 0.1.0 stored a bare UUID. Preserve its identity when migrating to the URI form.
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  if(!profile||uuid.test(profile.id)){
    profile={id:'urn:uuid:'+(profile?.id||crypto.randomUUID())}
    await put('host',profile)
  }
  const params=new URLSearchParams({client_id:previous?.clientId||'dynamic_agent_client',ext_agent_host_id:profile.id,resource,scope:scopes,response_type:'code',state,nonce,code_challenge:challenge,code_challenge_method:'S256'})
  if(!previous)params.set('agent_name_hint','Harness Pocket')
  const reply=JSON.parse(await platform('authorize',{query:params.toString(),state}))
  check(reply.state===state&&reply.code&&!reply.error)
  const client=reply.client_id||previous?.clientId
  check(client&&client!=='dynamic_agent_client'&&(!previous||previous.clientId===client))
  return grant({client_id:client,grant_type:'authorization_code',code:reply.code,code_verifier:verifier,redirect_uri:reply.redirect},nonce,previous)
}
async function deviceLogin(provider,signal){
  const adapter=providers[provider]
  return adapter.login({signal,prompt:async()=>'',notify:event=>{
    if(event.type==='device_code')void platform('show',{provider,code:event.userCode,url:event.verificationUri}).catch(()=>attempt?.abort())
  }})
}
async function catalog(p,credential){
  if(p==='chatgpt'){
    const raw=await json(resource+'/models',{headers:{Authorization:'Bearer '+credential.access}})
    return raw.models.filter(m=>m.visibility==='list'&&openai[m.slug]?.api==='openai-responses').map(m=>m.slug)
  }
  if(p==='github-copilot-subscription')return credential.availableModelIds.filter(id=>apis[github[id]?.api])
  return Object.keys(grok).filter(id=>apis[grok[id].api])
}
async function account(p,refreshList=false){
  let c=await load(p)
  check(c,'Sign in to this subscription first.')
  const adapter=providers[p]
  const expired=c.expires<=Date.now()
  if(expired||refreshList&&adapter===githubCopilotOAuth){
    c=adapter?await adapter.refresh(c,new AbortController().signal):await grant({grant_type:'refresh_token',refresh_token:c.refresh,client_id:c.clientId},undefined,c)
    await put(p,c)
  }
  if(refreshList||!c.models||expired){
    c.models=await catalog(p,c)
    await put(p,c)
  }
  check(c.models.length,catalogProblem)
  return c
}
function planPayload(raw){
  const result={store:false,stream:true,input:raw.input.map(item=>item.role==='system'?{...item,role:'developer'}:item)}
  for(const key of ['model','instructions','reasoning','include','text','tool_choice','parallel_tool_calls','prompt_cache_key'])if(raw[key]!==undefined)result[key]=raw[key]
  if(raw.tools?.length){
    check(raw.tools.every(t=>['function','custom'].includes(t.type)))
    result.tools=[{type:'namespace',name:'learnharness',description:'Harness Pocket local learning tools',tools:raw.tools}]
  }
  return result
}
async function complete(p,c,body){
  const {model:id,systemPrompt,messages,tools,thinkingLevel}=JSON.parse(body)
  check(c.models.includes(id),'This model is no longer available. Choose a model from your account.')
  const adapter=providers[p]
  const auth=adapter?await adapter.toAuth(c):{apiKey:c.access}
  let model={...(p==='chatgpt'?openai:adapter===xaiOAuth?grok:github)[id]}
  if(auth.baseUrl)model.baseUrl=auth.baseUrl
  let ctx=normalizeContext({systemPrompt,messages,tools})
  let dispatched=false,finished=false,failed=false,status
  const options={apiKey:auth.apiKey,reasoning:thinkingLevel,maxRetries:0,fetch:async(url,init)=>{
    check(!dispatched,'The provider requested a retry. Review this turn before continuing.')
    dispatched=true
    const res=await transport(url,init)
    status=res.status
    return res
  }}
  if(p==='chatgpt'){
    ctx.messages=transformMessages(ctx.messages,{...model,provider:p}).map(m=>m.role==='assistant'&&m.provider===p?{...m,provider:'openai'}:m)
    model={...model,provider:'openai',baseUrl:resource,headers:undefined,samplingParams:undefined}
    options.onPayload=planPayload
    options.headers={'OpenAI-Beta':null}
  }
  options.onProviderStreamEvent=e=>{
    if(e.type==='response.completed'&&e.response?.status==='completed')finished=true
    if(['error','response.failed','response.incomplete'].includes(e.type)||e.response?.error)failed=true
  }
  const stream=apis[model.api](model,ctx,options)
  for await(const e of stream){
    if(e.type==='done'){
      check(!failed&&(model.api!=='openai-responses'||finished),'Incomplete provider response. Review and resume.')
      const {role,content,usage,stopReason,api,timestamp}=e.message
      check(content?.length,'No usable answer returned.')
      return {role,content,usage:{...usage,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason,api,timestamp,provider:p,model:id}
    }
  }
  throw new Notice(status>=400?denied(status):!dispatched?'Could not prepare this model request. Check model and tool support.':!status?'Could not reach the provider. Check the connection and resume.':'Incomplete provider response. Review and resume.')
}
let attempt
async function handle({op,provider:p,body}){
  check(Object.hasOwn(providers,p))
  if(op==='disconnect'){await platform('erase',{provider:p});return {connected:false}}
  if(op==='login'){
    attempt=new AbortController()
    try{
      const c=p==='chatgpt'?await openAI(await load(p)):await deviceLogin(p,attempt.signal)
      check(!attempt.signal.aborted,'Sign-in cancelled.')
      await put(p,c)
    }finally{attempt=null;await platform('close')}
  }
  if(op==='status'&&!await load(p))return {connected:false}
  const c=await account(p,op==='refresh')
  if(op==='complete')return complete(p,c,body)
  return {connected:true,models:c.models}
}
// Serialize access so refresh-token rotation cannot race another request.
let tail=Promise.resolve()
globalThis.learnHarnessAccount=async cmd=>{
  if(cmd.op==='cancel'){attempt?.abort();await platform('close');return '{}'}
  const pending=tail.then(()=>handle(cmd))
  tail=pending.catch(()=>{})
  try{return JSON.stringify(await pending)}
  catch(e){return JSON.stringify({error:e instanceof Notice?e.message:authProblem})}
}
