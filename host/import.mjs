// Copy an existing offline profile into an unused companion data folder.
// No executable plugins, authentication files or provider configuration.
import {mkdirSync,existsSync,readdirSync,readFileSync,writeFileSync,renameSync,lstatSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {randomUUID} from 'node:crypto'
if(!process.argv[2])throw Error('Supply the original LearnHarness data folder.')
const original=resolve(process.argv[2])
const profile=resolve(process.env.LH_PROFILE || join(homedir(),'.learnharness-companion'))
const goal=join(profile,'data')
if(existsSync(goal))throw Error('Refusing to replace an existing profile. Use an empty LH_PROFILE before the first launch.')
const temp=join(profile,'import-'+randomUUID())
mkdirSync(temp,{recursive:true,mode:0o700})
let count=0
for(const kind of ['chats','graph']){
  const src=join(original,kind)
  if(kind==='graph'&&!existsSync(src))continue
  if(!lstatSync(src).isDirectory())throw Error('Expected a directory for '+kind)
  mkdirSync(join(temp,kind))
  for(const name of readdirSync(src)){
    if(!/^[a-zA-Z0-9_-]+\.jsonl?$/.test(name))continue
    const from=join(src,name)
    if(!lstatSync(from).isFile())throw Error('Unexpected linked record')
    const data=readFileSync(from)
    if(kind==='chats'){
      const chat=JSON.parse(data)
      if(name!==chat.id+'.json'||!Array.isArray(chat.messages)||chat.version>3)throw Error('Incompatible chat '+name)
      count++
    }
    writeFileSync(join(temp,kind,name),data,{mode:0o600,flag:'wx'})
  }
}
if(!count)throw Error('No saved chats found')
renameSync(temp,goal)
console.log('Copied '+count+' session(s) into '+goal)
