import {DEFAULT_THINKING_ORDER} from '@/src/core'
import {state,storage,put} from './storage.js'

const ladders=PLAN_EFFORT
export function levels(provider,id){
  const plan=Object.hasOwn(ladders,provider)?ladders[provider]:null
  return plan&&Object.hasOwn(plan,id)?plan[id]:['off']
}
export function slotFor(provider,id,requested){
  const choices=levels(provider,id)
  const thinkingLevel=choices.includes(requested)?requested:DEFAULT_THINKING_ORDER.find(v=>choices.includes(v))||choices[0]
  return {model:{provider,id},thinkingLevel}
}
export function modelIds(){
  const {model,provider,cheap,vision,available}=state.cfg
  const ids=available||(provider==='xai-subscription'?Object.keys(ladders[provider]):[])
  return [...new Set([model,cheap,vision,...ids].filter(Boolean))]
}
export function choice(id){
  const local=state.choices[id]
  if(local?.model.provider===state.cfg.provider&&modelIds().includes(local.model.id)){
    return slotFor(state.cfg.provider,local.model.id,local.thinkingLevel)
  }
  return state.slot
}
export function configure(cfg){
  state.cfg=cfg
  const {provider,model,thinkingLevel}=cfg
  state.slot=slotFor(provider,model,thinkingLevel)
  const role=(id,effort)=>slotFor(provider,id||model,effort||(!id||id===model?thinkingLevel:undefined))
  state.settings.models={strong:state.slot,cheap:role(cfg.cheap,cfg.cheapEffort),vision:role(cfg.vision,cfg.visionEffort)}
}
export async function select(next,id){
  if(id?state.busy.has(id):state.busy.size)throw Error('Wait for active replies to finish.')
  const {provider}=state.cfg
  const model=next?.model?.id
  if(next?.model?.provider!==provider||!modelIds().includes(model))throw Error('Choose a model from this connection.')
  const slot=slotFor(provider,model,next.thinkingLevel)
  if(id){
    const previous=state.choices[id]
    state.choices[id]=slot
    try{await put(id)}catch(error){state.choices[id]=previous;throw error}
  }else{
    const cfg={...state.cfg,model,thinkingLevel:slot.thinkingLevel}
    await storage('provider',cfg)
    configure(cfg)
  }
  return slot
}
