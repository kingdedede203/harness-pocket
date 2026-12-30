;(() => {
  'use strict'
  const native = window.webkit?.messageHandlers?.library
  const fetchHost = window.fetch.bind(window)
  const reader = !!document.body?.hasAttribute('data-lh-reader')
  const endpoint = '/_lh/'
  let db, profile, online=false, pending=[], selected, modal, badge, status, transcript, field, nav
  let sessions=new Map(), pumping=false, scanning=false, problem='', serial=0
  const inProgress=new Set(), drafts=new Map()
  const revision=c=>c.messages.length+'/'+(c.messages.at(-1)?.id||'')
  const asResponse=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}})
  const chatPath=()=>location.pathname.match(/^\/chat\/([\w-]+)$/)?.[1]
  const isChat=id=>/^[a-zA-Z0-9_-]{1,150}$/.test(id)
  const openDB=()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('lh-library',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('rows')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
  async function store(action,key,value) {
    if(native) {
      const result=await native.postMessage({action,key,value:JSON.stringify(value??null)})
      return result?JSON.parse(result):undefined
    }
    const handle=await (db??=openDB())
    return new Promise((resolve,reject)=>{
      const tx=handle.transaction('rows',['all','get'].includes(action)?'readonly':'readwrite')
      const table=tx.objectStore('rows')
      const req=action==='put'?table.put(value,key):action==='all'?table.getAll():table[action](key)
      tx.oncomplete=()=>resolve(req.result)
      tx.onabort=()=>reject(tx.error)
    })
  }
  const rows=async()=> (await store('all','rows')).filter(x=>x?.profile===profile)
  async function readLocal(){
    const all=await rows()
    sessions=new Map()
    for(const row of all.filter(x=>x.kind==='chat')){
      if(!row.scoped){
        // Migrate only the cached chats owned by the current workspace.
        const key='chat-'+profile+'-'+row.id
        if(!await store('get',key))await store('put',key,{...row,scoped:true})
        await store('delete','chat-'+row.id)
      }
      if(row.scoped||!sessions.has(row.id))sessions.set(row.id,row)
    }
    pending=all.filter(x=>x.kind==='turn').sort((a,b)=>a.time-b.time||a.order-b.order)
    update()
  }
  function fail(e){
    console.warn('Local library unavailable',e?.name)
    problem='Local save failed. Check free space.'
    update()
  }
  const ready=(async()=>{
    const previous=(await store('get','identity'))?.id
    const workspace=document.querySelector('meta[name="lh-workspace"]')?.content
    profile=workspace||previous
    if(workspace && workspace!==previous)await store('put','identity',{id:workspace})
    if(profile) await readLocal()
  })()
  const timeout=ms=>AbortSignal.timeout(ms)
  async function connect(){
    await ready
    try {
      const response=await fetchHost(endpoint+'identity',{cache:'no-store',signal:timeout(5000)})
      if (response.status===401) {problem='Pair again';online=false;return}
      if (!response.ok) throw Error()
      const {identity}=await response.json()
      if(!identity||!isChat(identity))throw Error()
      if(profile && profile!==identity){
        problem='Different workspace. Reconnect the original host.'
        online=false
        return
      }
      if(!profile){
        await store('put','identity',{id:identity})
        profile=identity
      }
      online=true
      if(problem==='Pair again')problem=''
    }catch{online=false}
    finally{update()}
  }
  let folderStatus=''
  window.learnHarnessDesktop?.onStatus(value=>{folderStatus=value;update()})
  function update(){
    const needs=pending.filter(x=>x.reason).length
    const note=problem||(needs?needs+' to review':pending.length?pending.length+' queued':online?'Connected':'Offline')
    if(badge){
      badge.textContent=folderStatus && note==='Connected' ? folderStatus : note
      badge.toggleAttribute('data-wait',!online||!!pending.length||!!problem||!!folderStatus&&folderStatus!=='Folder checked')
      badge.title='Saved sessions and delivery queue'
    }
    if(status)status.textContent=folderStatus ? note+' · '+folderStatus : note
  }
  function extract(chat){
    const lines=[]
    for(const m of chat.messages){
      const mine=m.role==='user'
      if(mine || m.role==='assistant'){
        for (const part of Array.isArray(m.content)?m.content:[{type:'text',text:m.content}]) {
          if(part.type==='text' && part.text) lines.push({mine,text:String(part.text)})
          if(part.type==='toolCall' && ['probe','quiz','explain','recall','ask_user_question','problem'].includes(part.name)){
            const q=part.arguments||{}
            const text=q.question||q.prompt||q.statement||q.problem
            if(typeof text==='string')lines.push({text})
          }
        }
      }else if(m.role==='toolResult' && m.details?.questionText){
        const d=m.details
        lines.push({mine:true,text:d.text||d.other||d.thinking||'Answer saved'})
      }else if(m.customType==='practice-thinking')lines.push({mine:true,text:m.details.text})
    }
    return {id:chat.id,kind:'chat',scoped:true,profile,title:chat.title,updated:chat.updatedAt,base:revision(chat),lines}
  }
  // A second client can finish a turn before the next background refresh.
  // Observe the same canonical GET the upstream session actually displays.
  const stamps=new Map()
  async function refresh(id,stamp){
    const n=++serial
    stamps.set(id,n)
    const r=await fetchHost('/api/chats/'+id,{signal:timeout(12000),cache:'no-store'})
    if(!r.ok)return
    const chat=await r.json()
    if(chat.id!==id||!Array.isArray(chat.messages)||stamps.get(id)!==n)return
    const row={...extract(chat),stamp}
    await store('put','chat-'+profile+'-'+id,row)
    sessions.set(id,row)
    if(modal && selected===id)draw()
  }
  async function scan(){
    if(scanning)return
    scanning=true
    try{
      await connect()
      if(!online)return
      await pump()
      const r=await fetchHost('/api/chats',{cache:'no-store',signal:timeout(8000)})
      if(!r.ok)throw Error()
      const {chats}=await r.json()
      if(!Array.isArray(chats))throw Error()
      const ids=new Set(chats.map(c=>c.id))
      for(const id of sessions.keys())if(!ids.has(id)){
        stamps.delete(id)
        await store('delete','chat-'+profile+'-'+id)
        sessions.delete(id)
      }
      chats.sort((a,b)=>Number(b.id===chatPath())-Number(a.id===chatPath()))
      for(const c of chats){
        const stamp=JSON.stringify([c.title,c.updatedAt,c.messageCount,c.busy,c.compacting,c.pendingQuestion,c.pendingProblem])
        if(isChat(c.id)&&sessions.get(c.id)?.stamp!==stamp)await refresh(c.id,stamp)
      }
      await readLocal()
      if(modal)draw()
    }catch(e){
      if(e.name==='QuotaExceededError')fail(e)
      online=false
    }finally{scanning=false;update()}
  }
  async function saveTurn(chatId,input,base){
    if(!profile)throw Error('Pair this device before sending.')
    const previous=pending.filter(x=>x.chatId===chatId).at(-1)?.id
    const op={previous,kind:'turn',id:crypto.randomUUID(),profile,chatId,input,base,time:Date.now(),order:++serial}
    await store('put','turn-'+op.id,op)
    await readLocal()
    return op
  }
  async function dispatch(op) {
    if(inProgress.has(op.id))return
    inProgress.add(op.id)
    try{
      let response,data
      try{
        response=await fetchHost(endpoint+'turn',{
          method:'POST',headers:{'content-type':'application/json','x-lh-profile':profile},
          body:JSON.stringify(op),signal:timeout(125000)
        })
        data=await response.clone().json()
      }catch{online=false;return}
      if(response.ok && data.ok===true){
        await store('delete','turn-'+op.id)
        online=true
        refresh(op.chatId).catch(()=>{})
        setTimeout(scan,900)
        return response
      }
      if(data.state==='review'){
        await store('put','turn-'+op.id,{...op,reason:data.error||'Review this reply.'})
        return response
      }
      if(response.status===401)problem='Pair again'
      if(response.status!==409)online=false
    }finally{inProgress.delete(op.id);await readLocal(); if(modal)draw()}
  }
  async function pump(){
    if(pumping||!online)return
    pumping=true
    try{
      await readLocal()
      const blocked=new Set()
      for (const op of pending){
        if(blocked.has(op.chatId))continue
        blocked.add(op.chatId)
        if(!op.reason)await dispatch(op)
      }
    }finally{pumping=false}
  }

  // Hook only LearnHarness's documented main turn transport. Its original
  // single SSE subscription and replay/attachment logic remain in charge.
  window.fetch=async function(resource,init){
    const path=typeof resource==='string'?resource:''
    if(path==='/api/chat' && init?.method==='POST' && typeof init.body==='string'){
      const {chatId,input}=JSON.parse(init.body)
      if(!['text','answer','thinking','next','plugin-question-answer','plugin-problem-submission'].includes(input?.type))return fetchHost(resource,init)
      try{
        await ready
        if(!profile)await connect()
        if(!profile)return asResponse({error:'Workspace unavailable. Keep this reply and reconnect.'},503)
        const prior=pending.some(x=>x.chatId===chatId)
        const op=await saveTurn(chatId,input,sessions.get(chatId)?.base??null)
        const result=!prior&&online?await dispatch(op):undefined
        if(result?.ok)return result
        openLibrary(chatId)
        if(result)return result
        return asResponse({error:'Reply saved on this device. See the delivery queue.'},503)
      }catch(e){fail(e);return asResponse({error:'Local save failed. Keep a copy of your reply.'},507)}
    }
    const response=await fetchHost(resource,init)
    const match=path.match(/^\/api\/chats\/([a-zA-Z0-9_-]+)$/)
    if(match && response.ok && profile && (!init?.method || init.method==='GET')){
      const id=match[1],n=++serial
      stamps.set(id,n)
      response.clone().json().then(async chat=>{
        if(chat.id!==id || stamps.get(id)!==n || !Array.isArray(chat.messages))return
        const row=extract(chat)
        await store('put','chat-'+profile+'-'+id,row)
        sessions.set(id,row)
      }).catch(fail)
    }
    return response
  }

  function el(tag,text,cls) {
    const node=document.createElement(tag)
    if(text!=null)node.textContent=text
    if(cls)node.className=cls
    return node
  }
  function button(label,fn,cls){
    const b=el('button',label,cls)
    b.onclick=()=>Promise.resolve(fn()).catch(fail)
    return b
  }
  let lastDraw=''
  function draw(){
    if(!modal)return
    const list=[...sessions.values()].sort((a,b)=>b.updated.localeCompare(a.updated))
    for(const op of pending)if(!list.some(c=>c.id===op.chatId))list.push({id:op.chatId,title:'Unavailable session'})
    if(!list.some(c=>c.id===selected))selected=list[0]?.id
    const chat=sessions.get(selected)
    const next=JSON.stringify([selected,list.map(c=>[c.id,c.title,c.base]),pending.map(op=>[op.id,op.reason])])
    if(next===lastDraw)return
    lastDraw=next
    nav.replaceChildren(el('strong','Harness Pocket'))
    for(const c of list){
      const n=pending.filter(op=>op.chatId===c.id).length
      nav.append(button((n?'• ':'')+c.title,()=>{selected=c.id;draw()},c.id===selected?'selected':''))
    }
    transcript.replaceChildren(el('small','Saved sessions  /  Text view'),el('h1',chat?.title||'Saved replies'))
    if(!list.length)transcript.append(el('p','Your sessions will appear here after you connect to the tutor host.'))
    for(const l of chat?.lines||[])transcript.append(el('p',l.text,l.mine?'mine':''))
    for (const op of pending.filter(x=>x.chatId===selected)){
      const item=el('section',null,'waiting')
      const text=op.input.text||JSON.stringify(op.input.answer||op.input.type)
      item.append(el('small',op.reason||'Queued on this device'),el('p',text))
      if(op.reason && chat && op.input.type==='text')item.append(button('Send against latest lesson',async()=>{
        if(!confirm('Check the transcript first. A previously delivered message could be repeated. Send now?'))return
        await refresh(selected)
        await saveTurn(selected,op.input,sessions.get(selected).base)
        await store('delete','turn-'+op.id)
        await readLocal();draw();await scan()
      }))
      if(!inProgress.has(op.id))item.append(button('Remove from queue',async()=>{
        if(!confirm('Remove this local copy? A reply already sent to the host cannot be recalled.'))return
        await store('delete','turn-'+op.id);await readLocal();draw()
      }))
      transcript.append(item)
    }
    field.disabled=!chat
    field.value=drafts.get(selected)||''
    transcript.scrollTop=transcript.scrollHeight
  }
  function openLibrary(id){
    selected=id||selected
    if(modal){draw();return}
    modal=el('div');modal.id='lh-library'
    nav=el('nav')
    const main=el('main'), head=el('header'),foot=el('footer')
    status=el('small')
    head.append(status,button('Sync now',()=>{window.learnHarnessDesktop?.syncNow();return scan()}),button(reader?'Open tutor':'Return to tutor',async()=>{
      await connect()
      if(!online && problem!=='Pair again' && reader)return
      if(reader || problem==='Pair again'){
        const path=selected&&sessions.has(selected)?'/chat/'+selected:'/'
        if(native)await native.postMessage({action:'open',key:path})
        else location.assign(path)
      }else{modal.remove();modal=null;lastDraw=''}
    }))
    if(window.learnHarnessDesktop)head.append(button('Choose sync folder…',()=>window.learnHarnessDesktop.chooseFolder()))
    transcript=el('article')
    field=el('textarea')
    field.placeholder='Write a reply for the tutor…'
    field.oninput=()=>drafts.set(selected,field.value)
    foot.append(field,button('Queue reply',async()=>{
      const text=field.value.trim(), chat=sessions.get(selected)
      if(!text||!chat||field.disabled)return
      field.disabled=true
      try {
        await saveTurn(chat.id,{type:'text',text},chat.base)
        drafts.delete(chat.id);field.value='';draw();await scan()
      }finally{field.disabled=false}
    },'send'))
    main.append(head,transcript,foot);modal.append(nav,main);document.body.append(modal)
    update();draw()
  }
  async function boot(){
    badge=button('Connecting',()=>openLibrary(chatPath()))
    badge.id='lh-status'
    if(!reader)document.body.append(badge)
    else openLibrary(chatPath())
    if(!native && !window.learnHarnessDesktop && 'serviceWorker' in navigator){
      navigator.serviceWorker.register(endpoint+'sw.js',{scope:'/'}).catch(()=>{problem='Offline launch unavailable';update()})
      navigator.storage?.persist?.().catch(()=>{})
    }
    await ready
    if(reader)draw()
    await scan()
    window.addEventListener('online',scan)
    window.addEventListener('offline',()=>{online=false;update()})
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)scan()})
    window.addEventListener('pageshow',scan)
    setInterval(()=>{if(!document.hidden)scan()},4500)
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>boot().catch(fail))
  else boot().catch(fail)
})()
