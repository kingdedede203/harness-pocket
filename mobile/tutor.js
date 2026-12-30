import {pluginInstructions} from './plugins.js'
import {account,isPlan,setPanel} from './account-panel.js'
import {phaseAt3Lh,activeProblemOf,hasUnresolvedQuestion,newMessageId,newHandoffMessage,newPlanBlockMessage,toLlmMessages,PROBE_DONE_ACK_TEXT,CONCLUDE_ACK_TEXT,createTree} from '@/src/core'
import {parseMermaidPlan} from '@/src/agent/tools/mermaid-plan.ts'
import {uid} from '../sync/records.mjs'
import {save,synchronize,ask,native,storage,state,$,now,notify,badge} from './storage.js'
const network=fetch.bind(window)
const bases={openai:'https://api.openai.com/v1',anthropic:'https://api.anthropic.com/v1',google:'https://generativelanguage.googleapis.com/v1beta/openai',xai:'https://api.x.ai/v1'}
let sessionKey=''
import {configure,choice} from './effort.js'
function show(){
  const {provider,base,model}=state.cfg
  $('provider').value=provider;$('provider').onchange();$('model').value=model;$('endpoint').value=provider==='custom'?base:''
  $('keynote').textContent=native?'Saved in this iPad’s Keychain. Enter a key again to replace it.':'Browser test mode. Your key stays in memory until this page closes. Use the native app for Keychain storage.'
  $('key').value=''
  $('retrybox').replaceChildren()
  for(const id of Object.keys(state.pending)){
    const b=document.createElement('button')
    b.textContent='Resume · '+state.chats[id].title
    b.onclick=()=>{location.hash='/chat/'+id;$('preferences').close();void start(id)}
    if(state.turnErrors[id]){
      const detail=document.createElement('p')
      detail.textContent=state.turnErrors[id]
      $('retrybox').append(detail)
    }
    $('retrybox').append(b)
  }
  badge()
  if(!$('preferences').open)$('preferences').showModal()
}
export async function setup(){
  const saved=await storage('provider')
  configure(saved||{provider:'openai',base:bases.openai,model:''})
  $('provider').onchange=()=>setPanel(configure)
  $('device').onclick=show
  $('cards').onclick=()=>{$('preferences').close();location.hash='/plugins/flashcards/library'}
  $('plugins').onclick=()=>{
    $('preferences').close()
    window.dispatchEvent(new CustomEvent('lh:open-plugin-settings',{detail:'drawing-pad'}))
  }
  $('forget').onclick=async()=>{
    if(state.busy.size||!confirm('Remove the provider and its key from this device? Your conversations will stay here.'))return
    try{
      if(native)await ask('forget')
      sessionKey=''
      await storage('provider',null)
      configure({provider:'openai',base:bases.openai,model:''})
      await storage('settings',state.settings)
      state.error=''
      show()
    }catch(e){state.error=e.message;badge()}
  }
  document.addEventListener('click',e=>{
    if(e.target.closest?.('[data-testid="settings-entry"]')){
      e.preventDefault();e.stopPropagation();show()
    }
  },true)
  $('close').onclick=()=>$('preferences').close()
  $('config').onsubmit=async e=>{
    e.preventDefault()
    try{
      if(state.busy.size)throw Error('Wait for active replies to finish.')
      const provider=$('provider').value
      let cfg
      if(isPlan(provider)){
        const model=$('planModel').value
        if(!model)throw Error('Sign in and select an available model.')
        const thinkingLevel=$('planModelEffort').value
        cfg={provider,model,thinkingLevel,cheapEffort:$('planCheapEffort').value,visionEffort:$('planVisionEffort').value,
          available:Array.from($('planModel').options,o=>o.value),cheap:$('planCheap').value,vision:$('planVision').value}
      }else{
      const base=bases[provider]||$('endpoint').value.trim().replace(/\/+$/,'')
      const url=new URL(base),key=$('key').value.trim(),model=$('model').value.trim()
      if((url.protocol!=='https:' && (native||!['localhost','127.0.0.1'].includes(url.hostname)))||url.search||url.hash||url.username||url.password||!model)throw Error('Use a valid HTTPS base and model ID.')
      cfg={provider,base,model,cheap:$('apiCheap').value.trim(),vision:$('apiVision').value.trim()}
      if(native)await ask('configure',{...cfg,key})
      else{
        if(!key&&provider!=='custom'&&(!sessionKey||base!==state.cfg.base))throw Error('Enter your provider key.')
        sessionKey=key||(base===state.cfg.base?sessionKey:'')
      }
      }
      await storage('provider',cfg)
      configure(cfg)
      $('key').value=''
      state.error=''
      $('preferences').close()
      window.dispatchEvent(new CustomEvent('lh:settings-saved',{detail:{section:'models'}}))
      badge()
    }catch(e){$('notice').textContent=e.message}
  }
  if(!saved||(!native&&saved.provider!=='custom'))show()
  else badge()
}
function parts(m){return typeof m.content==='string'?[{type:'text',text:m.content}]:m.content}
function wire(history,anthropic){
  const list=[]
  for(const m of history){
    const blocks=parts(m)
    const text=blocks.filter(b=>b.type==='text').map(b=>b.text).join('\n')
    const images=blocks.filter(b=>b.type==='image')
    const calls=blocks.filter(b=>b.type==='toolCall')
    if(anthropic){
      if(m.role==='toolResult')list.push({role:'user',content:[{type:'tool_result',tool_use_id:m.toolCallId,content:images.length?[{type:'text',text:text||'OK'},...images.map(b=>({type:'image',source:{type:'base64',media_type:b.mimeType,data:b.data}}))]:text||'OK'}]})
      else{
        const content=blocks.flatMap(b=>b.type==='text'&&b.text?[{type:'text',text:b.text}]:b.type==='image'?[{type:'image',source:{type:'base64',media_type:b.mimeType,data:b.data}}]:b.type==='toolCall'?[{type:'tool_use',name:b.name,id:b.id,input:b.arguments}]:[])
        if(content.length)list.push({role:m.role,content})
      }
    }else if(m.role==='toolResult'){
      list.push({role:'tool',tool_call_id:m.toolCallId,content:text||'OK'})
      if(images.length)list.push({role:'user',content:images.map(b=>({type:'image_url',image_url:{url:'data:'+b.mimeType+';base64,'+b.data}}))})
    }
    else if(calls.length)list.push({role:'assistant',content:text||null,tool_calls:calls.map(c=>({type:'function',id:c.id,function:{name:c.name,arguments:JSON.stringify(c.arguments)}}))})
    else if(m.role==='user'&&blocks.some(b=>b.type==='image'))list.push({role:'user',content:blocks.map(b=>b.type==='image'?{type:'image_url',image_url:{url:'data:'+b.mimeType+';base64,'+b.data}}:{type:'text',text:b.text})})
    else if(text)list.push({role:m.role,content:text})
  }
  return list
}
export async function request(system,history,tools=[],signal,chatId){
  const {provider,base}=state.cfg
  const role=tools.some(t=>['submit_result','submit_findings'].includes(t.name))?'cheap':history.some(m=>Array.isArray(m.content)&&m.content.some(b=>b.type==='image'))?'vision':'strong'
  const selected=role==='strong'||role==='vision'&&!state.cfg.vision&&!state.cfg.visionEffort?choice(chatId):state.settings.models[role]
  const model=selected.model.id
  if(!state.cfg.model||!model)throw Error('Choose a provider on this device.')
  if(isPlan(provider)){
    if(signal?.aborted)throw Error('Stopped')
    const message=await account(provider,'complete',JSON.stringify({model,thinkingLevel:selected.thinkingLevel,systemPrompt:system,messages:history,tools}))
    if(signal?.aborted)throw Error('Stopped')
    message.id=newMessageId()
    return message
  }
  const anth=provider==='anthropic'
  const messages=wire(history,anth)
  const body=anth?{model,system,max_tokens:4096,messages}:{model,messages:[{role:'system',content:system},...messages]}
  if(tools.length)body.tools=tools.map(t=>anth?{name:t.name,description:t.description,input_schema:t.parameters}:{type:'function',function:t})
  const url=base+(anth?'/messages':'/chat/completions')
  let data
  if(native){
    const raw=await ask('complete',{url,body:JSON.stringify(body)})
    data=JSON.parse(raw)
  }else{
    const headers={'Content-Type':'application/json'}
    if(anth)Object.assign(headers,{'x-api-key':sessionKey,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'})
    else if(sessionKey)headers.Authorization='Bearer '+sessionKey
    const r=await network(url,{method:'POST',headers,body:JSON.stringify(body),signal,redirect:'error',credentials:'omit'})
    if(!r.ok)throw Error('Provider returned HTTP '+r.status+'. Check your model and key.')
    data=await r.json()
  }
  if(signal?.aborted)throw Error('Stopped')
  const content=[],u=data.usage||{}
  if(anth){
    for(const b of data.content||[]){
      if(b.type==='text')content.push({type:'text',text:b.text})
      if(b.type==='tool_use')content.push({type:'toolCall',name:b.name,id:b.id,arguments:b.input})
    }
  }else{
    const m=data.choices?.[0]?.message
    if(m?.content)content.push({type:'text',text:m.content})
    for(const c of m?.tool_calls||[])content.push({type:'toolCall',name:c.function.name,id:c.id||'call_'+uid(),arguments:JSON.parse(c.function.arguments)})
  }
  if(!content.length)throw Error('The model returned no usable response.')
  const input=u.input_tokens??u.prompt_tokens??0,output=u.output_tokens??u.completion_tokens??0
  return {role:'assistant',id:newMessageId(),timestamp:Date.now(),content,provider,model,api:anth?'anthropic-messages':'openai-completions',
    usage:{input,output,cacheRead:0,cacheWrite:0,totalTokens:input+output,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},
    stopReason:content.some(c=>c.type==='toolCall')?'toolUse':'stop'}
}
const questions=['probe','recall','quiz','explain','ask_user_question']
const allowed={prober:['probe','recall','ask_user_question','probe_done'],teacher:['plan_init','quiz','explain','ask_user_question'],practice:['problem','conclude','ask_user_question']}
const result=(c,text,details=null,isError=false)=>({role:'toolResult',id:newMessageId(),toolCallId:c.id,toolName:c.name,content:[{type:'text',text}],details,isError,timestamp:Date.now()})
async function run(chat,signal){
  for(let step=0;step<8;step++){
    const phase=chat.kind==='practice'?'practice':phaseAt3Lh(chat.messages)==='probe'?'prober':'teacher'
    const tools=TUTOR_DATA.tools.filter(t=>allowed[phase].includes(t.name))
    const prompt=TUTOR_DATA.prompts[phase]+'\n'+pluginInstructions()+'\n\nDevice capabilities: only the listed tools are available. Ask one question per turn. No desktop files or workers are available.'
    const message=await request(prompt,toLlmMessages(chat.messages),tools,signal,chat.id)
    const calls=message.content.filter(b=>b.type==='toolCall')
    if(calls.some(c=>!allowed[phase].includes(c.name))||calls.some(c=>questions.includes(c.name))&&calls.length!==1)throw Error('Model used an unavailable combination of tools. Resume to try again.')
    const active=activeProblemOf(chat.messages)
    const next=[message]
    let stop=!calls.length
    for(const c of calls){
      const args=c.arguments
      if(questions.includes(c.name)){stop=true;continue}
      if(c.name==='probe_done'){
        if(!args.assessment?.strands?.length)throw Error('Incomplete probe assessment. Resume to retry.')
        next.push(result(c,PROBE_DONE_ACK_TEXT,{ok:true}),newHandoffMessage(chat.id))
      }else if(c.name==='plan_init'){
        const parsed=parseMermaidPlan(args.mermaid)
        if(!parsed.ok){next.push(result(c,parsed.problems.join('\n'),{ok:false},true));continue}
        const tree=createTree(parsed.plan.nodes,parsed.plan.edges)
        chat.tree=tree
        next.push(result(c,JSON.stringify({ok:true,nodeIds:tree.nodes.map(n=>n.id)}),{ok:true,tree}),newPlanBlockMessage(c.id,{kind:'full',at:now(),current:null,nodes:tree.nodes.map(n=>({...n,status:'upcoming'})),edges:tree.edges}))
      }else if(c.name==='problem'){
        if(active||!args.statement||!args.modelSolution)throw Error('Invalid practice problem.')
        next.push(result(c,'Problem posed — wait for the learner.'));stop=true
      }else if(c.name==='conclude'){
        if(!active)throw Error('No active problem to conclude.')
        next.push(result(c,CONCLUDE_ACK_TEXT))
      }
    }
    chat.messages.push(...next)
    ;(chat.turns??=[]).push({id:uid(),messageId:message.id,at:now(),model:message.provider+':'+message.model,steps:[{inputTokens:message.usage.input,outputTokens:message.usage.output}]})
    if(stop)delete state.pending[chat.id]
    await save(chat)
    if(stop)return
  }
  throw Error('Tool step limit reached. Review the conversation before continuing.')
}
export function start(id){
  if(state.busy.has(id)||!state.pending[id])return
  const controller=new AbortController()
  if(state.turnErrors[id]===state.error)state.error=''
  delete state.turnErrors[id]
  const task=Promise.resolve().then(async()=>{
    // Once a provider could have received a request, a future launch must ask
    // before paying again. Losing the network does not prove non-delivery.
    if(state.pending[id]==='offline'){
      state.pending[id]='review'
      await save(state.chats[id])
    }
    return run(state.chats[id],controller.signal)
  }).catch(async e=>{
    state.pending[id]='review'
    const name=({chatgpt:'ChatGPT','xai-subscription':'Grok','github-copilot-subscription':'GitHub Copilot'})[state.cfg.provider]||'Tutor'
    state.turnErrors[id]=state.error=name+' · '+(e.message||'Reply interrupted.')
    await save(state.chats[id])
  }).finally(()=>{
    state.busy.delete(id);notify('turn-settled',id);badge();void synchronize()
  })
  state.busy.set(id,{task,controller});notify('turn-started',id);badge()
}
export async function side(chat,body){
  if(state.busy.has(chat.id))throw Error('Wait for the current answer to finish.')
  const controller=new AbortController()
  const threads=chat.sideChats??=[]
  let thread=threads.find(t=>t.id===body.threadId||t.anchor.messageId===body.anchor?.messageId)
  if(!thread){
    if(!body.anchor?.messageId)throw Error('Unknown side conversation')
    thread={id:'side_'+body.anchor.messageId,anchor:body.anchor,open:true,createdAt:now(),messages:[]}
    threads.push(thread)
  }
  let finish
  const task=new Promise(resolve=>{finish=resolve})
  state.busy.set(chat.id,{controller,sideId:thread.id,task})
  try{
  if(!body.retry)thread.messages.push({id:uid(),role:'user',text:body.text,quotes:body.quotes,quoteCitations:body.quoteCitations,at:now()})
  await save(chat)
  const context=chat.messages.filter(m=>m.role==='assistant').flatMap(m=>parts(m).filter(b=>b.type==='text').map(b=>b.text)).join('\n')
  const answer=await request('Answer a side question briefly without revealing any hidden solutions. Lesson:\n'+context,thread.messages.map(m=>({role:m.role,content:[...(m.quotes||[]),m.text].join('\n')})),[],controller.signal,chat.id)
  thread.messages.push({id:uid(),role:'assistant',text:answer.content[0].text,model:answer.provider+':'+answer.model,at:now(),requestId:body.requestId})
  await save(chat);notify('side-chats-changed',chat.id)
  return new Response(JSON.stringify({type:'done',thread})+'\n')
  }finally{state.busy.delete(chat.id);finish();void synchronize();notify('side-chats-changed',chat.id)}
}
