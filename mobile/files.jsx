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
  async function insertFiles(files){
    const editor=editorRef.current
    if(!files.length||!editor)return
    try{
      const images=[]
      const excerpts=[]
      let length=0
      for(const file of files){
        if(file.type.startsWith('image/')){
          images.push(file)
          continue
        }
        const excerpt='\n\n['+file.name+']\n'+await textFrom(file)+'\n'
        if(editor!==editorRef.current)return
        length+=excerpt.length
        if(files.length>1&&length>120000)throw Error('Choose excerpts under 120,000 characters in total.')
        excerpts.push(excerpt)
      }
      editor.focus()
      if(excerpts.length){
        const sel=window.getSelection()
        sel.selectAllChildren(editor);sel.collapseToEnd()
        if(!document.execCommand('insertText',false,excerpts.join('')))throw Error('Unable to insert the files. Paste the text instead.')
      }
      if(images.length){
        const dt=new DataTransfer()
        for(const file of images)dt.items.add(file)
        const event=new Event('paste',{bubbles:true,cancelable:true})
        Object.defineProperty(event,'clipboardData',{value:dt})
        if(editor.dispatchEvent(event))throw Error('Paste the images into the active composer.')
      }
    }catch(e){state.error=e.message;badge();document.getElementById('device').click()}
  }
  return <><Sketch insert={file=>insertFiles([file])}/><input hidden ref={picker} type="file" multiple accept=".txt,.md,.markdown,.tex,.rst,.org,.adoc,.pdf,image/jpeg,image/png,image/webp,image/gif" onChange={e=>{
    const files=Array.from(e.currentTarget.files)
    e.currentTarget.value=''
    void insertFiles(files)
  }}/>
    <button type="button" aria-label="Attach files" title="Insert text or images into this draft" onClick={()=>picker.current.click()} style={{padding:8,opacity:.75}}><Paperclip size={17}/></button></>
}
