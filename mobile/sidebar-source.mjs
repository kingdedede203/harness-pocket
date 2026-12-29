// Keep the pinned desktop JSX and add small touch controls to the iPad bundle.
function replace(source,pattern,value){
  if(!source.includes(pattern))throw new Error('Expected sidebar markup is missing. Check the pinned desktop source.')
  return source.replace(pattern,value)
}
const controls='\nimport {DeviceStatus,ContextButton,MoveToFolder} from "mobile-sidebar-controls";\n'
export function sidebarSource(source){
  source=replace(source,'"use client";','"use client";'+controls)
  source=replace(source,'flex h-dvh','flex h-dvh lh-ipad-shell')
  source=replace(source,'<div className="px-3 pb-3 pt-1">','<div className="mobile-sidebar-footer px-3 pb-3 pt-1">')
  source=replace(source,'Settings\n\t\t\t\t\t\t\t</button>\n\t\t\t\t\t\t</Hint>',
    'Settings\n\t\t\t\t\t\t\t</button>\n\t\t\t\t\t\t</Hint>\n<DeviceStatus/>')
  source=replace(source,'</SourceDragRow>\n\t\t\t);',
    '{organization&&renamingId!==c.id&&<ContextButton label={"Session actions for "+c.title} onClick={e=>openContext(e,c)}/>}</SourceDragRow>\n\t\t\t);')
  source=replace(source,'{chats?.some((c) => c.id === ctxChatId',
    '{organization&&<MoveToFolder organization={organization} kind="source" id={ctxChatId} change={changeFolders} onDone={()=>setCtxChatId(null)}/>}\n{chats?.some((c) => c.id === ctxChatId')
  source=replace(source,'New subfolder\n\t\t\t\t\t\t</button>',
    'New subfolder\n\t\t\t\t\t\t</button>\n{organization&&<MoveToFolder organization={organization} kind="folder" id={ctxFolderId} change={changeFolders} onDone={()=>setCtxFolderId(null)}/>}')
  return replace(source,'onClick={() => deleteFolder(ctxFolderId)}',
    'onClick={() => {if(confirm("Remove this folder and move its contents up one level?")){void changeFolders({action:"remove-folder",id:ctxFolderId}).catch(()=>{});setCtxFolderId(null);}}}')

}
export function folderRowSource(source){
  source=replace(source,'"use client";','"use client";'+controls)
  return replace(source,'</SourceDragRow>','{!renaming&&<ContextButton label={"Folder actions for "+folder.name} onClick={onContextMenu}/>}</SourceDragRow>')
}
