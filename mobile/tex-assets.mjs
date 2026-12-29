// WKWebView's local file origin cannot fetch sibling gzip data from a Worker.
// Put the three pinned resources in the bundled module and instantiate the
// worker lazily. The unmodified upstream renderer still sanitizes every SVG.
import {readFileSync,cpSync} from 'node:fs'
import {join} from 'node:path'

export function texModule(dir,source){
  const assets=join(dir,'assets')
  const data=Object.fromEntries(['core.dump.gz','tex.wasm.gz','tex_files.tar.gz'].map(name=>[
    name,readFileSync(join(assets,'tex',name)).toString('base64')
  ]))
  const script=readFileSync(join(assets,'tex-worker.js'),'utf8')
  const setup=`
    globalThis.fetch=async raw=>{
      const name=String(raw).split('/').pop()
      const files=${JSON.stringify(data)}
      if(!Object.hasOwn(files,name))throw Error('Missing local TeX resource')
      const text=atob(files[name])
      const bytes=new Uint8Array(text.length)
      for(let i=0;i<bytes.length;i++)bytes[i]=text.charCodeAt(i)
      return new Response(bytes)
    };
  `
  const sourceURL='new URL("./assets/tex-worker.js",import.meta.url)'
  const dataURL='new URL("./assets/tex/",import.meta.url)'
  if(!source.includes(sourceURL)||!source.includes(dataURL))throw Error('Check the pinned TeX loader version.')
  return `let localWorkerURL
    function localTeX(){
      return localWorkerURL??=new URL(URL.createObjectURL(new Blob([${JSON.stringify(setup+script)}],{type:"text/javascript"})))
    }
  `+source.replace(sourceURL,'localTeX()').replace(dataURL,'localTeX()')
}
export function texStyles(dist,out,css){
  const from=join(dist,'assets/fonts')
  cpSync(join(from,'bakoma'),join(out,'fonts/bakoma'),{recursive:true})
  return css.replace('@import url("./assets/fonts/fonts.css");',
    readFileSync(join(from,'fonts.css'),'utf8').replaceAll("url('bakoma/","url('fonts/bakoma/"))
}
