import {Sketch} from './sketch.jsx'
import {useRef} from 'react'
import {Paperclip} from 'lucide-react'
import {native,ask,state,badge} from './storage.js'

export async function textFrom(file){
  if(file.size>25*1024*1024)throw Error('Choose a file smaller than 25 MB.')
  let text
  if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){
    if(!native)throw Error('PDF extraction needs the native iPad app.')
    const value=await new Promise((ok,fail)=>{
      const r=new FileReader()
      r.onload=()=>ok(r.result.split(',')[1]);r.onerror=()=>fail(r.error)
      r.readAsDataURL(file)
    })
    text=await ask('pdf',{value})
  }else text=await file.text()
  if(!text?.trim()||text.includes('\0'))throw Error('No readable text. Scanned pages need OCR first.')
  if(text.length>120000)throw Error('Choose an excerpt under 120,000 characters.')
  return text
}
export function AttachFilesButton({editorRef}){
  const picker=useRef()
  async function insert(file){
    const editor=editorRef.current
    if(!file||!editor)return
    try{
      if(file.type.startsWith('image/')){
        const dt=new DataTransfer()
        dt.items.add(file)
        const event=new Event('paste',{bubbles:true,cancelable:true})
        Object.defineProperty(event,'clipboardData',{value:dt})
        editor.focus()
        if(editor.dispatchEvent(event))throw Error('Paste the image into the active composer.')
      }else{
        const text=await textFrom(file)
        if(editor!==editorRef.current)return
        editor.focus()
        const sel=window.getSelection()
        sel.selectAllChildren(editor);sel.collapseToEnd()
        if(!document.execCommand('insertText',false,'\n\n['+file.name+']\n'+text+'\n'))throw Error('Unable to insert this file. Paste the text instead.')
      }
    }catch(e){state.error=e.message;badge();document.getElementById('device').click()}
  }
  return <><Sketch insert={insert}/><input hidden ref={picker} type="file" accept=".txt,.md,.markdown,.tex,.rst,.org,.adoc,.pdf,image/jpeg,image/png,image/webp,image/gif" onChange={e=>{void insert(e.target.files?.[0]);e.target.value=''}}/>
    <button type="button" aria-label="Attach files" title="Insert text or an image into this draft" onClick={()=>picker.current.click()} style={{padding:8,opacity:.75}}><Paperclip size={17}/></button></>
}
