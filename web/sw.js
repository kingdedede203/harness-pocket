const CACHE='lh-reader-1'
const files=['offline.html','style.css','sync.js','icon.png','manifest.webmanifest'].map(x=>'/_lh/'+x)
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(files)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
  const req=e.request, url=new URL(req.url)
  if(url.origin!==location.origin || req.method!=='GET')return
  if(files.includes(url.pathname)) e.respondWith(caches.match(url.pathname).then(r=>r||fetch(req)))
  else if(req.mode==='navigate' && !url.pathname.startsWith('/api/')) e.respondWith((async()=>{
    try {
      const r=await fetch(req,{signal:AbortSignal.timeout(7000)})
      if(r.status<500) return r
    }catch{}
    return caches.match('/_lh/offline.html')
  })())
})
