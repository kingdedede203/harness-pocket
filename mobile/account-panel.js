import {levels,slotFor} from './effort.js'
import {ask,native,state,$,storage} from './storage.js'
const names={chatgpt:'ChatGPT','github-copilot-subscription':'GitHub Copilot','xai-subscription':'Grok'}
export const isPlan=p=>Object.hasOwn(names,p)
export async function account(provider,op,body=''){
  if(!native)throw Error('Subscription connections require the installed iPad app.')
  const result=JSON.parse(await ask('subscription',{provider,op,body}))
  if(result.error)throw Error(result.error)
  return result
}
function setupEfforts(provider){
  const saved=provider===state.cfg.provider?state.cfg:{}
  const roles=[['planModel','thinkingLevel'],['planCheap','cheapEffort'],['planVision','visionEffort']]
  function render(key,requested){
    const model=$(key).value
    const id=model||$('planModel').value
    const menu=$(key+'Effort')
    const options=levels(provider,id)
    menu.replaceChildren()
    if(!model)menu.add(new Option('Same as Strong',''))
    for(const level of options)menu.add(new Option(level,level))
    menu.value=!model&&!options.includes(requested)?'':slotFor(provider,id,requested).thinkingLevel
    menu.disabled=menu.options.length===1
  }
  for(const [key,field] of roles){
    render(key,saved[field])
    $(key).onchange=()=>{
      render(key,$(key+'Effort').value)
      if(key==='planModel')for(const other of ['planCheap','planVision']){
        if(!$(other).value)render(other,$(other+'Effort').value)
      }
    }
  }
}
let generation=0
export function setPanel(configure){
  const provider=$('provider').value,plan=isPlan(provider)
  $('urlrow').hidden=provider!=='custom'
  $('apiFields').hidden=plan
  $('model').required=!plan
  $('model').disabled=plan
  $('planFields').hidden=!plan
  $('forget').hidden=plan
  $('save').disabled=plan
  $('key').value=''
  const sequence=++generation
  if(!plan){
    const same=state.cfg.provider===provider
    $('apiCheap').value=same?state.cfg.cheap||'':''
    $('apiVision').value=same?state.cfg.vision||'':''
    $('model').value=same?state.cfg.model:''
    return
  }
  const select=$('planModel'),label=$('planInfo')
  const update=async op=>{
    $('planChoices').hidden=true
    select.replaceChildren()
    for(const slot of ['planCheap','planVision'])$(slot).replaceChildren(new Option('Use the Strong model',''))
    label.textContent=op==='login'?'Finish signing in, then return to Harness Pocket.':'Checking connection…'
    $('save').disabled=true
    $('login').disabled=true
    $('refresh').disabled=true
    $('unlink').disabled=true
    $('cancelLogin').hidden=op!=='login'
    try{
      if(op==='disconnect'){
        await account(provider,'disconnect')
        if(state.cfg.provider===provider){
          await storage('provider',null)
          configure({provider,model:''})
        }
      }
      const info=await account(provider,op==='disconnect'?'status':op)
      if(sequence!==generation)return
      if(!info.connected){
        label.textContent='Sign in on this iPad to use your '+names[provider]+' plan.'
        return
      }
      for(const model of info.models)for(const box of [select,$('planCheap'),$('planVision')])box.add(new Option(model,model))
      if(state.cfg.provider===provider){
        if(info.models.includes(state.cfg.cheap))$('planCheap').value=state.cfg.cheap
        if(info.models.includes(state.cfg.vision))$('planVision').value=state.cfg.vision
      }
      if(state.cfg.provider===provider&&info.models.includes(state.cfg.model))select.value=state.cfg.model
      setupEfforts(provider)
      $('save').disabled=!select.value
      label.textContent='Connected to '+names[provider]+'. Choose a model and save to use this plan.'
    }catch(e){
      if(sequence===generation)label.textContent=e.message
    }finally{
      if(sequence===generation){
        $('cancelLogin').hidden=true
        $('login').disabled=$('refresh').disabled=$('unlink').disabled=!native
        $('planChoices').hidden=!select.options.length
      }
    }
  }
  $('login').textContent='Sign in with '+names[provider]
  $('login').onclick=()=>update('login')
  $('refresh').onclick=()=>update('refresh')
  $('cancelLogin').onclick=()=>account(provider,'cancel').catch(()=>{})
  $('unlink').onclick=()=>{
    if(!state.busy.size&&confirm('Remove this subscription from this iPad? This keeps your provider account and subscription active.'))void update('disconnect')
  }
  void update('status')
}
