const name='lh-independent-v2'
self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(c=>c.addAll(['./','./index.html','./app.css','./app.js','./icon.png','./fonts/mono.woff2','./fonts/prose.woff2','./fonts/cmunbx.ttf','./manifest.webmanifest'])).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return
  e.respondWith(caches.open(name).then(async c=>{
    const r=await c.match(e.request)
    if(r)return r
    const data=await fetch(e.request)
    if(data.ok&&e.request.destination==='font')await c.put(e.request,data.clone())
    return data
  }))
})
