// Some Files providers keep serving the cached bytes of a replaced item.
// A content-specific path gives each new snapshot a fresh provider identity.
// The stable name remains readable by earlier clients.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {uid} from './records.mjs'

export function publishDelivery(folder,name,frame){
  const raw=JSON.stringify(frame)
  const digest=createHash('sha256').update(raw).digest('hex').slice(0,32)
  const current='lhv-'+digest+'-'+name
  const target=path.join(folder,current)
  if(!fs.existsSync(target)){
    const temp=path.join(folder,'.lh-'+uid()+'.tmp')
    fs.writeFileSync(temp,raw,{mode:0o600,flag:'wx'})
    fs.renameSync(temp,target)
  }
  // Only retire exact previous deliveries for our own device and record.
  // Keep edited files and conflict copies, even if someone renamed one.
  for(const old of fs.readdirSync(folder)){
    if(old===current||!/^lhv-[0-9a-f]{32}-/.test(old)||old.slice(37)!==name)continue
    const file=path.join(folder,old)
    if(!fs.lstatSync(file).isFile())continue
    const hash=createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    if(hash.slice(0,32)===old.slice(4,36))fs.unlinkSync(file)
  }
}

// Dropbox can save two close writes as siblings. Keep the actual filename
// for I/O and validate the original device and chat IDs against the payload.
export function originalName(name){
  return name.replace(/ \([^/\\]{0,180}conflicted copy[^/\\]{0,60}\)\.json$/i,'.json')
}
