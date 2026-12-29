// Safari Remote Automation starts on an opaque blank origin. Use only
// temporary test stores there. No external pages, cookies or tokens are used.
if(location.href==='about:blank'){
  for(const key of ['localStorage','sessionStorage']){
    const records=new Map()
    Object.defineProperty(window,key,{value:{
      get length(){return records.size},getItem:k=>records.get(String(k))??null,
      setItem:(k,v)=>records.set(String(k),String(v)),clear:()=>records.clear(),
      removeItem:k=>records.delete(String(k)),key:i=>Array.from(records.keys())[i]??null
    }})
  }
  if(!crypto.randomUUID)crypto.randomUUID=()=>{
    const b=crypto.getRandomValues(new Uint8Array(16))
    b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128
    return Array.from(b,(n,i)=>([4,6,8,10].includes(i)?'-':'')+n.toString(16).padStart(2,'0')).join('')
  }
}
// Deterministic browser double for the iPad services. No provider is contacted.
window.localFixture=new Map()
window.webkit={messageHandlers:{mobile:{postMessage:async b=>{
  if(b.action==='read')return localFixture.get(b.key)||''
  if(b.action==='write'){localFixture.set(b.key,b.value);return ''}
  if(b.action==='connected')return false
  if(b.action==='subscription'){
    if(b.op==='complete'){
      const request=JSON.parse(b.body)
      const assistant={role:'assistant',timestamp:Date.now(),usage:{input:4,output:6,totalTokens:10,cost:{total:0}},
        provider:b.provider,model:request.model,api:'openai-responses',stopReason:'stop'}
      if(request.tools[0]?.name==='submit_findings'){
        if(request.model!=='sample-cheap')throw Error('Wrong graph model')
        const messageId=request.messages[0].content.match(/TEACHER \[([^\]]+)\]/)?.[1]
        const args={propositions:[
          {id:'gravity',name:'Gravity',statement:'Gravity pulls objects inward.',messageId},
          {id:'orbit',name:'Orbit',statement:'Gravity bends the path into an orbit.',messageId}
        ],chains:[{premises:['gravity'],conclusion:'orbit'}]}
        window.graphCalls=(window.graphCalls||0)+1
        return JSON.stringify({...assistant,stopReason:'toolUse',content:[{type:'toolCall',name:'submit_findings',arguments:args}]})
      }
      if(request.model==='grok-4.5')window.testEffort=request.thinkingLevel
      if(request.tools[0]?.name==='submit_result'&&request.model!=='sample-cheap')throw Error('Wrong cheap model')
      if(request.tools[0]?.name==='submit_result')return JSON.stringify({role:'assistant',content:[{name:'submit_result',arguments:{facts:[{name:'Sun',statement:'The Sun is a star.',cards:[{question:'What kind of object is the Sun?',answer:'A star.'}]}]}}]})
      return JSON.stringify({role:'assistant',timestamp:Date.now(),usage:{input:4,output:6,totalTokens:10,cost:{total:0}},
          provider:b.provider,model:request.model,api:'openai-responses',stopReason:'stop',content:[{type:'text',text:'The iPad saved this reply. You have $8$ apples and get $5$ more. Compare $27 + 8$.'}]})
    }
    const key='login-'+b.provider
    if(b.op==='login')localFixture.set(key,'signed in')
    if(b.op==='disconnect')localFixture.delete(key)
    return JSON.stringify({connected:localFixture.has(key),models:[b.provider==='xai-subscription'?'grok-4.5':'sample-model','sample-cheap','sample-vision']})
  }
  throw Error('Unexpected request '+b.action)
}}}}
window.testApp=async()=>{
  const navigate=async path=>{
    location.hash=path
    await new Promise(r=>setTimeout(r,150))
    if(location.hash!=='#'+path && location.href.startsWith('about:blank')){
      history.replaceState(null,'','about:blank#'+path)
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    }
    if(location.hash!=='#'+path)throw Error('Page navigation did not update the URL')
  }
  const el=id=>document.getElementById(id)
  const until=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,80))}throw Error('Wait expired for '+fn.toString().slice(0,90))}
  const post=async(url,body)=>{
    const r=await fetch('/api/'+url,{method:'POST',body:JSON.stringify(body)})
    const value=await r.json()
    if(!r.ok)throw Error(value.error)
    return value
  }
  const call=async(id,operation,input)=>(await post('plugins/'+id+'/call',{operation,input})).result
  const check=(v,what)=>{if(!v)throw Error(what);window.testState.push(what)}
  window.testState=[]
  await until(()=>el('preferences').open&&window.__lhPluginWindow)
  await until(()=>window.__lhPluginWindow.manager.getSnapshot().plugins.length===4)
  for(const p of ['chatgpt','github-copilot-subscription','xai-subscription']){
    if(!el('preferences').open)el('sidebar-device').click()
    el('provider').value=p;el('provider').onchange()
    await until(()=>!el('login').disabled)
    check(el('apiFields').hidden,'No key field for '+p)
    el('login').click()
    await until(()=>!el('save').disabled)
    el('planCheap').value='sample-cheap'
    el('planVision').value='sample-vision'
    el('save').click()
    await until(()=>!el('preferences').open)
    check(JSON.parse(localFixture.get('provider')).provider===p,p+' selected')
  }
  const byTest=name=>document.querySelector('[data-testid="'+name+'"]')
  await until(()=>byTest('stats-thinking')?.firstElementChild.textContent.trim()==='medium')
  byTest('stats-thinking').click()
  await until(()=>byTest('thinking-option-high'))
  check(!byTest('thinking-option-off')&&byTest('thinking-option-xhigh'),'Grok 4.5 effort ladder')
  byTest('thinking-option-high').click()
  await until(()=>JSON.parse(localFixture.get('provider')).thinkingLevel==='high')
  await until(()=>byTest('stats-thinking')?.firstElementChild.textContent.trim()==='high')
  check(document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight,'Home fits viewport')
  const composer=byTest('composer')
  const bounds=selector=>composer.querySelector(selector).getBoundingClientRect()
  const center=rect=>rect.top+rect.height/2
  const submitY=center(bounds('[type=submit]'))
  check(['[aria-label="Draw a sketch"]','[aria-label="Attach files"]','[role=textbox]'].every(selector=>Math.abs(center(bounds(selector))-submitY)<1.5),'Composer controls centered')
  check(Math.abs(center(el('sidebar-device').getBoundingClientRect())-center(byTest('settings-entry').getBoundingClientRect()))<1,'Device status aligned with Settings')
  const attachmentInput=composer.querySelector('input[type=file]')
  check(attachmentInput.multiple,'Attachment picker allows multiple files')
  const attachments=new DataTransfer()
  attachments.items.add(new File(['Orbit sample one'], 'one.txt', {type:'text/plain'}))
  attachments.items.add(new File(['Orbit sample two'], 'two.md', {type:'text/markdown'}))
  attachmentInput.files=attachments.files
  attachmentInput.dispatchEvent(new Event('change',{bubbles:true}))
  await until(()=>composer.querySelector('[role=textbox]').textContent.includes('Orbit sample two'))
  check(composer.querySelector('[role=textbox]').textContent.includes('[one.txt]\nOrbit sample one')&&composer.querySelector('[role=textbox]').textContent.includes('[two.md]'),'Both selected files appear in the draft')
  const {id}=await post('chats',{title:'How do orbits work?'})
  await navigate('/chat/'+id)
  await post('chat',{chatId:id,input:{type:'text',text:'Why does the Moon stay in orbit?'}})
  await until(()=>document.body.innerText.includes('The iPad saved this reply.'))
  check(window.testEffort==='high','Grok effort delivered to account bridge')
  check(document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight,'Lesson fits viewport')
  const single=document.querySelector('[data-session-surface] .katex:has(.katex-base:only-child)')
  check(single&&getComputedStyle(single).overflowX==='visible','Simple inline math uses the prose baseline')
  check([...document.querySelectorAll('.katex')].some(formula=>formula.querySelectorAll('.katex-base').length>1),'Multi-part inline math renders')

  await until(()=>byTest('sidebar-add-folder'))
  byTest('sidebar-add-folder').click()
  await until(()=>byTest('sidebar-new-folder-row')?.querySelector('input'))
  const nameInput=byTest('sidebar-new-folder-row').querySelector('input')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(nameInput,'Astronomy folders')
  nameInput.dispatchEvent(new Event('input',{bubbles:true}))
  await new Promise(r=>setTimeout(r,100))
  nameInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
  const directory=async()=>await (await fetch('/api/graph/sources')).json()
  let folderId
  for(let i=0;i<40&&!folderId;i++){
    folderId=(await directory()).organization.folders[0]?.id
    if(!folderId)await new Promise(r=>setTimeout(r,120))
  }
  check(folderId,'Create folder through the sidebar')
  await post('graph/sources',{action:'create-folder',name:'Satellites',parentId:folderId})
  const sub=(await directory()).organization.folders.find(folder=>folder.parentId===folderId).id
  await post('graph/sources',{action:'rename-folder',id:sub,name:'Orbits'})
  const invalid=await fetch('/api/graph/sources',{method:'POST',body:JSON.stringify({action:'move',kind:'folder',id:folderId,parentId:sub})})
  check(!invalid.ok,'Reject closing a folder cycle')
  document.querySelector('[aria-label="Session actions for How do orbits work?"]').click()
  await until(()=>byTest('session-context-menu'))
  const move=[...byTest('session-context-menu').querySelectorAll('button')].find(button=>button.textContent==='Move to folder…')
  move.click()
  const moveDialog=document.querySelector('.mobile-move-dialog')
  check(moveDialog.open,'Open touch-friendly folder picker')
  moveDialog.querySelector('select').value=sub
  moveDialog.querySelector('button[type=submit]').click()
  await until(()=>JSON.parse(localFixture.get('knowledge')).organization.placements[id]?.folderId===sub)
  await post('graph/sources',{action:'remove-folder',id:sub})
  check((await directory()).organization.placements[id]?.folderId===folderId,'Remove folder and retain its lesson')

  const readLesson=async()=>await (await fetch('/api/chats/'+id)).json()
  check((await readLesson()).coverage.uncoveredCount===1,'Session coverage counts new tutor prose')
  const realConfirm=window.confirm
  window.confirm=()=>true
  try{
    el('sidebar-device').click()
    el('extract').click()
    await until(()=>el('graphStatus').textContent.includes('Added 2'))
    const snapshot=await (await fetch('/api/graph')).json()
    check(snapshot.propositions.length===2&&snapshot.edges.length>0,'Graph produced two propositions and connected them')
    el('extract').click()
    check(window.graphCalls===1&&el('graphStatus').textContent.includes('No new'),'Repeated extraction uses no extra call')
    const coverage=(await readLesson()).coverage
    check(coverage.coveredCount===1&&coverage.uncoveredCount===0&&coverage.lastFoldedAt,'Session coverage reflects completed extraction')
    const extraction=await post('graph/coverage/extract',{chatId:id})
    check(extraction.started===false&&window.graphCalls===1,'Session extraction endpoint skips covered material')
    check(JSON.parse(localFixture.get('knowledge')).nodes.length===2,'Graph persisted locally')
    const positionId=snapshot.nodes[0].id
    await fetch('/api/graph/positions',{method:'PUT',body:JSON.stringify({[positionId]:{x:10,y:20}})})
    check((await (await fetch('/api/graph')).json()).positions[positionId].y===20,'Graph snapshot restores saved node positions')
    el('close').click()
    await navigate('/')
    await until(()=>document.querySelector('canvas'))
    check(!!document.querySelector('canvas'),'Populated graph reached the canvas')
    await navigate('/chat/'+id)
  }finally{window.confirm=realConfirm}
  const note={sessionId:id,text:'The Moon is falling around the Earth.',expected:null}
  const saved=await call('session-notes','save-note',note)
  check(saved.revision&&(await call('session-notes','read-note',note)).text===note.text,'Saved session note')
  check((await call('session-notes','save-note',{...note,text:'stale'})).status==='conflict','Protected newer notes')
  check((await call('drawing-pad','set-image-scale',{imageScale:65})).imageScale===65,'Drawing Pad preferences')
  check((await call('rich-code-blocks','set-family',{family:'chemicalStructures',enabled:true})).chemicalStructures,'Rich Code Blocks registration')
  const rich=await window.__lhImportPlugin('/api/plugins/rich-code-blocks/main.js')
  const renderers={},signal=new AbortController().signal
  const noop=()=>()=>{}
  const teardown=await rich.activate({signal,call:async()=>({version:1,revision:1,chemicalStructures:true,technicalDiagrams:true,musicalNotation:true}),
    cleanup:noop,onNotification:noop,onResync:noop,registerSettings:()=>({dispose:noop}),
    registerCodeBlock:({language,mount})=>{renderers[language]=mount;return noop}})
  const samples={smiles:'CCO',abc:'X:1\nM:4/4\nL:1/4\nK:C\nC D E F|',tikz:'\\usepackage{tikz}\n\\begin{document}\n\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n\\end{document}'}
  try{
    for(const [language,source] of Object.entries(samples)){
      const box=document.createElement('div')
      document.body.append(box)
      try{
        const dispose=await renderers[language](box,{language,source,signal,incomplete:false})
        check(!!box.querySelector('svg')&&!box.querySelector('script,foreignObject'),'Rendered '+language+' SVG')
        dispose()
      }finally{box.remove()}
    }
  }finally{teardown()}
  const fs=(op,input)=>call('flashcards',op,input)
  const deck=(await fs('create-deck',{name:'Astronomy'})).decks[0]
  await fs('create-card',{deckId:deck.id,name:'Orbit',question:'What pulls the Moon inward?',answer:'Gravity',requestId:'sample'})
  const {ticket}=await fs('next-review',{})
  check((await fs('reveal-review',{ticketId:ticket.id})).answer==='Gravity','Flashcard reveal')
  const rating={ticketId:ticket.id,rating:3,requestId:'review'}
  await fs('rate-review',rating);await fs('rate-review',rating)
  check(JSON.parse(new Map(JSON.parse(localFixture.get('plugins'))).get('flashcards/flashcards.json')).reviews.length===1,'FSRS rating persisted once')
  const plan=await fs('preflight-file',{name:'The Sun.md',markdown:'The Sun is a star.'})
  await fs('start-generation',{preflightId:plan.id,requestId:'generation'})
  await until(()=>JSON.parse(new Map(JSON.parse(localFixture.get('plugins'))).get('flashcards/flashcards.json')).batches[0]?.status==='completed')
  check((await fs('get-state')).propositions.some(p=>p.name==='Sun'),'Generated cards from notes')
  const phases=window.__lhPluginWindow.manager.getSnapshot().plugins.map(p=>[p.info.id,p.phase,p.error||p.info.error])
  check(phases.every(p=>p[1]==='active'),'All four plugin frontends active '+JSON.stringify(phases))
  el('sidebar-device').click()
  const toggle=document.querySelector('input[data-plugin-id="flashcards"]')
  toggle.click()
  await until(()=>JSON.parse(localFixture.get('pluginprefs')||'[]').includes('flashcards')&&el('cards').hidden&&!toggle.disabled)
  await until(()=>window.__lhPluginWindow.manager.getSnapshot().plugins.some(p=>p.info.id==='flashcards'&&p.phase==='disabled'))
  const rejected=await fetch('/api/plugins/flashcards/call',{method:'POST',body:JSON.stringify({operation:'get-state',input:{}})})
  check(!rejected.ok,'Disabled plugin frontend and backend stop')
  toggle.click()
  await until(()=>!el('cards').hidden&&!toggle.disabled)
  check((await fs('get-state')).decks.some(deck=>deck.name==='Astronomy'),'Re-enabled plugin retains its data')
  el('close').click()
  await navigate('/plugins/flashcards/library')
  await until(()=>document.body.innerText.includes('Astronomy'))
  return window.testState
}
