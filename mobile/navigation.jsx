import React,{useSyncExternalStore} from 'react'
let path=location.hash.substring(1)||'/'
const watch=fn=>{window.addEventListener('hashchange',fn);return()=>window.removeEventListener('hashchange',fn)}
window.addEventListener('hashchange',()=>{path=location.hash.substring(1)||'/'})
const router={push:url=>{location.hash=url},replace:url=>location.replace('#'+url),back:()=>history.back(),refresh:()=>location.reload(),prefetch:()=>{}}
export function useRouter(){return router}
export function usePathname(){return useSyncExternalStore(watch,()=>path.split('?')[0])}
export default React.forwardRef(function Link({href,onClick,prefetch,replace,scroll,...props},ref){
  return <a {...props} ref={ref} href={'#'+href} onClick={onClick}/>
})
