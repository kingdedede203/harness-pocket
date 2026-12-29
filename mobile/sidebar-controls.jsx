import {useRef,useState} from 'react'
import {Ellipsis} from 'lucide-react'
import {canMoveFolder,placementOf} from '@/src/core/source-organization'

export function DeviceStatus(){
  return <button type="button" id="sidebar-device" onClick={()=>document.getElementById('device').click()}>
    {document.getElementById('device').textContent}
  </button>
}

export function ContextButton({label,onClick}){
  return <button type="button" className="mobile-row-menu" aria-label={label} onClick={onClick}>
    <Ellipsis size={16} aria-hidden="true"/>
  </button>
}

export function MoveToFolder({organization,kind,id,change,onDone}){
  const dialog=useRef(null)
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  const current=kind==='folder'?organization.folders.find(folder=>folder.id===id)?.parentId:placementOf(organization,id)?.folderId
  const namePath=folder=>{
    const names=[folder.name]
    let parent=organization.folders.find(entry=>entry.id===folder.parentId)
    while(parent){
      names.unshift(parent.name)
      parent=organization.folders.find(entry=>entry.id===parent.parentId)
    }
    return names.join(' / ')
  }
  const options=organization.folders.filter(folder=>kind==='source'||canMoveFolder(organization,id,folder.id))
  return <>
    <button type="button" className="mobile-menu-action" onClick={()=>dialog.current.showModal()}>Move to folder…</button>
    <dialog ref={dialog} className="mobile-move-dialog" onCancel={event=>{if(pending)event.preventDefault()}} aria-label="Move to folder">
      <form onSubmit={async event=>{
        event.preventDefault()
        const parentId=new FormData(event.currentTarget).get('destination')||null
        setPending(true)
        setError('')
        try{
          await change({action:'move',kind,id,parentId})
          dialog.current.close()
          onDone()
        }catch(error){setError(error.message)}
        finally{setPending(false)}
      }}>
        <label>Destination
          <select name="destination" defaultValue={current||''}>
            <option value="">Outside folders</option>
            {options.map(folder=><option key={folder.id} value={folder.id}>{namePath(folder)}</option>)}
          </select>
        </label>
        {error&&<p role="alert">{error}</p>}
        <div className="actions">
          <button type="button" disabled={pending} onClick={()=>dialog.current.close()}>Cancel</button>
          <button type="submit" disabled={pending}>Move</button>
        </div>
      </form>
    </dialog>
  </>
}
