// Run with the pinned LearnHarness checkout as the working directory.
import {texModule,texStyles} from './tex-assets.mjs'
import {chatSource} from './chat-source.mjs'
import {sidebarSource,folderRowSource} from './sidebar-source.mjs'
import {createRequire} from 'node:module'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {mkdirSync,readFileSync,writeFileSync,cpSync} from 'node:fs'
const src=dirname(fileURLToPath(import.meta.url)),up=process.cwd(),out=join(src,'../ios/Offline')
const require=createRequire(join(up,'package.json'))
const esbuild=require('esbuild')
const get=p=>import(pathToFileURL(join(up,'src/agent',p+'.ts')).href)
const {composeInstructions}=await get('teacher-agent')
const tools=await get('tools')
const practice=await get('tools/practice')
const descriptors=[tools.askUserQuestionTool,tools.probeQuizTool,tools.probeExplainTool,tools.teachExplainToolFor({}),tools.teachQuizToolFor({}),
  (await get('tools/probe')).probeDoneTool({}).probe_done,(await get('tools/plan')).planTools({}).plan_init,practice.problemTool({}),practice.concludeTool({})]
const bundle={extract:(await get('subagents/extraction')).EXTRACTOR_INSTRUCTIONS,prompts:Object.fromEntries(['prober','teacher','practice'].map(k=>[k,composeInstructions(k)])),tools:descriptors.map(({name,description,parameters})=>({name,description,parameters}))}
mkdirSync(out,{recursive:true})
// Use the exact desktop SDK ladder without loading any provider or credentials in the lesson page.
const pi=path=>import(pathToFileURL(join(up,'node_modules/@earendil-works/pi-ai/dist',path+'.js')).href)
const {getSupportedThinkingLevels}=await pi('models')
const effort={}
for(const [provider,module,key] of [['chatgpt','openai','OPENAI'],['github-copilot-subscription','github-copilot','GITHUB_COPILOT'],['xai-subscription','xai','XAI']]){
  const models=(await pi('providers/'+module+'.models'))[key+'_MODELS']
  effort[provider]=Object.fromEntries(Object.values(models).map(m=>[m.id,getSupportedThinkingLevels(m)]))
}
const plugins=['drawing-pad','session-notes','flashcards','rich-code-blocks']
const manifests=plugins.map(id=>{
  const m=JSON.parse(readFileSync(join(up,'plugins',id,'manifest.json')))
  delete m.styles
  return m
})
const mobileSources={name:'portable',setup(build){
  build.onLoad({filter:/components[/\\]lh-mark\.tsx$/},()=>({loader:'tsx',contents:readFileSync(join(src,'../brand/mark.tsx'),'utf8')}))
  build.onLoad({filter:/rich-code-blocks[/\\]dist[/\\]main\.js$/},({path})=>({loader:'js',contents:texModule(dirname(path),readFileSync(path,'utf8'))}))
  build.onLoad({filter:/components[/\\]chat\.tsx$/},({path})=>({loader:'tsx',contents:chatSource(readFileSync(path,'utf8'))}))
  build.onLoad({filter:/components[/\\]sidebar\.tsx$/},({path})=>({loader:'tsx',contents:sidebarSource(readFileSync(path,'utf8'))}))
  build.onLoad({filter:/components[/\\]sidebar-folders\.tsx$/},({path})=>({loader:'tsx',contents:folderRowSource(readFileSync(path,'utf8'))}))
  build.onLoad({filter:/components[/\\]plugins.tsx$/},({path})=>({loader:'tsx',contents:readFileSync(path,'utf8').replace('() => window.location.pathname',"() => location.hash.substring(1)||'/'")}))
  build.onLoad({filter:/flashcards[/\\]src[/\\].*\.cjs$/},({path})=>({loader:'js',contents:readFileSync(path,'utf8').replaceAll('Buffer.byteLength','((text)=>new TextEncoder().encode(text).length)')}))
}}
await esbuild.build({plugins:[mobileSources],entryPoints:[join(src,'app.jsx')],bundle:true,minify:true,target:'safari17',format:'iife',jsx:'automatic',outfile:join(out,'app.js'),
  nodePaths:[join(up,'node_modules')],alias:{'mobile-sidebar-controls':join(src,'sidebar-controls.jsx'),'node:fs':join(src,'plugin-store.js'),'node:path':join(src,'plugin-path.js'),'@/components/attach-files-button':join(src,'files.jsx'),'node:crypto':join(src,'no-extractor.js'),'@':up,'next/link':join(src,'navigation.jsx'),'next/navigation':join(src,'navigation.jsx')},
  define:{'process.env.NODE_ENV':'"production"','process.env.LH_VERSION':'"0.9.3"','process.env.LH_HOMEPAGE':'"https://github.com/amosblomqvist/learnharness"','PLAN_EFFORT':JSON.stringify(effort),'BUILTIN_PLUGINS':JSON.stringify(manifests),'TUTOR_DATA':JSON.stringify(bundle),'import.meta.url':'location.href'},legalComments:'external'})
const css=readFileSync('app/globals.css','utf8').replace('/fonts/cmunbx.ttf','fonts/cmunbx.ttf')
const result=await require('postcss')([require('@tailwindcss/postcss')({base:up,optimize:true})]).process(css,{from:join(up,'app/globals.css')})
const katex=join(up,'node_modules/katex/dist')
cpSync(join(katex,'fonts'),join(out,'fonts'),{recursive:true})
cpSync('public/fonts',join(out,'fonts'),{recursive:true})
writeFileSync(join(out,'app.css'),readFileSync(join(katex,'katex.min.css'),'utf8')+'\n'+result.css+'\n'+readFileSync(join(src,'mobile.css'),'utf8'))
for(const id of plugins){
  const dist=join(up,'plugins',id,'dist')
  if(id!=='session-notes'){
    const styles=readFileSync(join(dist,'styles.css'),'utf8')
    writeFileSync(join(out,'app.css'),'\n'+(id==='rich-code-blocks'?texStyles(dist,out,styles):styles),{flag:'a'})
  }
  for(const name of require('node:fs').readdirSync(dist))if(name.includes('LICENSE')||name.includes('THIRD-PARTY')||name==='licenses')cpSync(join(dist,name),join(out,'notices',id,name),{recursive:true})
}
for(const name of ['index.html','sw.js'])cpSync(join(src,name),join(out,name))
for(const name of ['icon.png','manifest.webmanifest'])cpSync(join(src,'../web',name),join(out,name))
writeFileSync(join(out,'manifest.webmanifest'),JSON.stringify({name:'Harness Pocket',short_name:'Harness Pocket',start_url:'./',scope:'./',display:'standalone',icons:[{src:'icon.png',sizes:'512x512',type:'image/png'}]}))
cpSync(join(src,'fonts'),join(out,'fonts'),{recursive:true})
await esbuild.build({entryPoints:[join(src,'subscriptions.js')],bundle:true,minify:true,target:'safari17',format:'iife',outfile:join(out,'subscriptions.js'),nodePaths:[join(up,'node_modules')],alias:{pi:join(up,'node_modules/@earendil-works/pi-ai/dist')},define:{'process.env.NODE_ENV':'"production"'},legalComments:'external',external:['node:*']})
cpSync(join(up,'node_modules/jose/LICENSE.md'),join(out,'jose-LICENSE.md'))

cpSync(join(src,'notices'),join(out,'notices'),{recursive:true})
for(const name of ['LICENSE','NOTICE.md'])cpSync(join(src,'..',name),join(out,'notices',name))
for(const dep of ['@noble/hashes','openai','@anthropic-ai/sdk']){
  cpSync(join(up,'node_modules',dep,'LICENSE'),join(out,'notices',dep.replace('/','-')+'-LICENSE.txt'))
}
