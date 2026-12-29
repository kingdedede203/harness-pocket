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
  return <ComposerModelDisplay seed={seed}>{chat?<Chat key={id} chatId={id} title={chat.title} kind={chat.kind||'teach'} initialShape={chat.kind==='practice'?'practice':'teaching'} hasRecord={chat.kind!=='practice'} initialConfigured={true} initialError={turnError(id)} initiallyInFlight={state.busy.has(id)} initiallyCompacting={false} initialMessages={chat.messages} initialJobs={[]}/>:<Home initialConfigured={true} rendering={true}/>}</ComposerModelDisplay>
}
async function boot(){
  if(window.webkit?.messageHandlers?.mobile)document.documentElement.setAttribute('data-lh-native-viewport','')
  await init()
  const appearance=resolveAppearance(state.settings.appearance),theme=resolveTheme(appearance.theme)
  document.documentElement.className=theme.mode
  for(const [key,value] of Object.entries(appearanceVars(appearance,theme)))document.documentElement.style.setProperty(key,value)
  createRoot(document.getElementById('root')).render(<ServerEventsProvider><PluginsProvider><AppearanceProvider initialAppearance={appearance} initialTheme={theme}><SidebarProvider><ActivityProvider><AppShell><Page/></AppShell></ActivityProvider></SidebarProvider></AppearanceProvider></PluginsProvider></ServerEventsProvider>)
}
boot().catch(e=>document.getElementById('root').textContent=e.message)
