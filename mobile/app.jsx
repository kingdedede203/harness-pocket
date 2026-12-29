import {choice} from './effort.js'
import {PluginViewScreen} from '@/components/plugin-view'
import {createRoot} from 'react-dom/client'
import {AppShell,SidebarProvider} from '@/components/sidebar'
import {ActivityProvider} from '@/components/activity-dock'
import {ServerEventsProvider} from '@/components/server-events'
import {AppearanceProvider,resolveAppearance,appearanceVars} from '@/components/settings/appearance'
import {PluginsProvider} from '@/components/plugins'
import {Home} from '@/components/home'
import {Chat} from '@/components/chat'
import {ComposerModelDisplay} from '@/components/model-picker'
import {resolveTheme} from '@/src/core'
import {usePathname} from './navigation.jsx'
import {state,init,turnError} from './runtime.js'
function Page(){
  const path=usePathname()
  const id=path.split('/')[2],chat=state.chats[id]
  if(path.startsWith('/plugins/'))return <PluginViewScreen pluginId={id} viewId={path.split('/')[3]}/>
  const seed=choice(id)
  return <ComposerModelDisplay seed={seed}>{chat?<Chat key={id} chatId={id} title={chat.title} kind={chat.kind||'teach'} initialShape={chat.kind==='practice'?'practice':'teaching'} hasRecord={false} initialConfigured={true} initialError={turnError(id)} initiallyInFlight={state.busy.has(id)} initiallyCompacting={false} initialMessages={chat.messages} initialJobs={[]}/>:<Home initialConfigured={true} rendering={true}/>}</ComposerModelDisplay>
}
function trackViewport(){
  const viewport=window.visualViewport
  if(!viewport)return
  let frame
  const update=()=>{
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(()=>{
      const root=document.documentElement
      for(const [name,value] of [
        ['--lh-visible-height',viewport.height],['--lh-visible-width',viewport.width],
        ['--lh-visible-left',viewport.offsetLeft],['--lh-visible-top',viewport.offsetTop]
      ]){
        const px=Math.round(value)+'px'
        if(root.style.getPropertyValue(name)!==px)root.style.setProperty(name,px)
      }
      root.setAttribute('data-lh-native-viewport','')
      root.toggleAttribute('data-lh-keyboard',window.innerHeight-viewport.height>100||document.activeElement?.matches('[contenteditable=true],input,textarea')===true)
    })
  }
  viewport.addEventListener('resize',update)
  viewport.addEventListener('scroll',update)
  window.addEventListener('resize',update)
  document.addEventListener('focusin',update)
  document.addEventListener('focusout',update)
  update()
}
async function boot(){
  if(window.webkit?.messageHandlers?.mobile)trackViewport()
  await init()
  const appearance=resolveAppearance(state.settings.appearance),theme=resolveTheme(appearance.theme)
  document.documentElement.className=theme.mode
  for(const [key,value] of Object.entries(appearanceVars(appearance,theme)))document.documentElement.style.setProperty(key,value)
  createRoot(document.getElementById('root')).render(<ServerEventsProvider><PluginsProvider><AppearanceProvider initialAppearance={appearance} initialTheme={theme}><SidebarProvider><ActivityProvider><AppShell><Page/></AppShell></ActivityProvider></SidebarProvider></AppearanceProvider></PluginsProvider></ServerEventsProvider>)
}
boot().catch(e=>document.getElementById('root').textContent=e.message)
