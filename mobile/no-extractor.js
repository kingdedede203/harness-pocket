import {sha256} from '@noble/hashes/sha256'
import {bytesToHex} from '@noble/hashes/utils'
export function createHash(alg){
  if(alg!=='sha256')throw Error('Unsupported digest')
  const digest=sha256.create()
  return {update(data){digest.update(data);return this},digest(kind){if(kind!=='hex')throw Error('Unsupported format');return bytesToHex(digest.digest())}}
}
export const randomUUID=()=>crypto.randomUUID()
export function randomBytes(n){
  const value=crypto.getRandomValues(new Uint8Array(n))
  return {toString:()=>bytesToHex(value)}
}
