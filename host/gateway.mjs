import http from 'node:http'
import {readFileSync} from 'node:fs'
import {timingSafeEqual} from 'node:crypto'
import {join} from 'node:path'
import {turnQueue} from './turns.mjs'

const read = name => readFileSync(new URL('../web/'+name,import.meta.url))
const assets = new Map(['offline.html','sync.js','sw.js','style.css','icon.png','manifest.webmanifest'].map(name=>
  ['/_lh/'+name,[read(name), {html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',webmanifest:'application/manifest+json'}[name.split('.')[1]]]]))
const login = read('pair.html')
const insert = '<link rel="manifest" href="/_lh/manifest.webmanifest"><link rel="apple-touch-icon" href="/_lh/icon.png"><link rel="stylesheet" href="/_lh/style.css"><script src="/_lh/sync.js"></script>'
const local = '127.0.0.1'
async function json(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw Error('Payload too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks))
}
function same(a,b) {
  if (typeof a!=='string' || typeof b!=='string') return false
  const x=Buffer.from(a), y=Buffer.from(b)
  return x.length===y.length && timingSafeEqual(x,y)
}

export function gateway({port, remote, upstream, folder, token, identity}) {
  if(!/^[a-zA-Z0-9_-]{1,150}$/.test(identity))throw Error('Invalid workspace identity')
  const workspace='<meta name="lh-workspace" content="'+identity+'">'
  const origins = new Map([[local+':'+port,'http://'+local+':'+port],['localhost:'+port,'http://localhost:'+port]])
  if (remote) {
    const url = new URL(remote)
    if (url.protocol!=='https:' || remote!==url.origin) throw Error('Use an HTTPS origin with no trailing slash.')
    origins.set(url.host,remote)
  }
  const queue = turnQueue(join(folder,'receipts.sqlite'), (path,body) => fetch('http://'+local+':'+upstream+path,{
    method:body?'POST':'GET', headers:{'content-type':'application/json'}, body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(120000)
  }))
  const server = http.createServer(async(req,res)=>{
    const reply = (status,data,type='application/json')=>{
      res.writeHead(status,{'content-type':type+(type==='image/png'?'':'; charset=utf-8'),'cache-control':'no-store'})
      res.end(Buffer.isBuffer(data)?data:JSON.stringify(data))
    }
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','same-origin')
    res.setHeader('X-Frame-Options','SAMEORIGIN')
    const origin=origins.get(req.headers.host)
    const get = ['GET','HEAD'].includes(req.method)
    if (!origin || !/^\/(?![\/\\])/.test(req.url) ||
        (req.headers.origin && req.headers.origin!==origin) ||
        (!get && req.headers.origin!==origin) ||
        req.headers['sec-fetch-site']==='cross-site') return reply(403,{error:'Origin refused'})
    const path = req.url.split('?')[0]
    const secure = origin.startsWith('https:')
    const cookie = secure?'__Host-lh':'lh-local'
    const authorized = req.headers.cookie?.split(/;\s*/).some(c=>same(c,cookie+'='+token))
    try {
      if (req.method==='POST' && path==='/_lh/pair') {
        const code=(await json(req,1024)).code
        if (!same(code,token)) return reply(401,{error:'Check your pairing code.'})
        res.setHeader('Set-Cookie',cookie+'='+token+'; HttpOnly; Path=/; SameSite=Strict; Max-Age=31536000'+(secure?'; Secure':''))
        return reply(200,{ok:true})
      }
      if (get && path==='/favicon.ico') return reply(200,...assets.get('/_lh/icon.png'))
      if (get && assets.has(path)) {
        if (path==='/_lh/sw.js') res.setHeader('Service-Worker-Allowed','/')
        return reply(200,...assets.get(path))
      }
      if (!authorized) return get && req.headers.accept?.includes('text/html') ? reply(200,login,'text/html') : reply(401,{error:'Pair this device.'})
      if (get && path==='/_lh/identity') return reply(200,{identity})
      if (req.method==='POST' && path==='/_lh/turn') {
        if (!same(req.headers['x-lh-profile'],identity)) return reply(403,{error:'Profile changed.'})
        const result=await queue.submit(await json(req,27*1024*1024))
        return reply(result.status,result.body)
      }
      // Forward only to the pinned loopback server. Never send the pairing
      // cookie, proxy credentials, forwarded host or external Origin upstream.
      const headers={host:local+':'+upstream,'accept-encoding':'identity'}
      for(const name of ['x-dictation-config','x-learnharness-subscriptions','x-learnharness-antigravity','x-learnharness-claude-code','sec-fetch-site','if-match','if-none-match','content-length','content-type','accept','accept-language','range','rsc','next-router-state-tree','next-router-prefetch','next-url','user-agent','last-event-id']) {
        if(req.headers[name]) headers[name]=req.headers[name]
      }
      if(!get) headers.origin='http://'+headers.host
      const request=http.request({hostname:local,port:upstream,method:req.method,path:req.url,headers},response=>{
        const html=response.headers['content-type']?.startsWith('text/html') && !path.startsWith('/api/') && req.method==='GET'
        const out={...response.headers}
        for(const k of ['connection','keep-alive','transfer-encoding','set-cookie']) delete out[k]
        if (!html) {
          res.writeHead(response.statusCode,out)
          response.on('error',()=>res.destroy()).pipe(res)
          return
        }
        delete out['content-length']
        delete out.etag
        out['cache-control']='no-store'
        const chunks=[]
        response.on('data',x=>chunks.push(x)).on('error',()=>res.destroy()).on('end',()=>{
          res.writeHead(response.statusCode,out)
          res.end(Buffer.concat(chunks).toString().replace('<head>','<head>'+workspace+insert))
        })
      })
      request.on('error',()=>{if(!res.headersSent)reply(502,{error:'Tutor unavailable'});else res.destroy()})
      res.on('close',()=>request.destroy())
      req.pipe(request)
    } catch {
      if(!res.headersSent) reply(503,{error:'Could not reach Harness Pocket.',state:'wait'})
    }
  })
  server.on('close',queue.close)
  return server
}
