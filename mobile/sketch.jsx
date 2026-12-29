import {useRef,useState} from 'react'
import {Pencil,Undo2,Redo2,Eraser} from 'lucide-react'
import {createPortal} from 'react-dom'

// Keep sketch strokes in device-independent canvas coordinates until the
// learner attaches a raster copy to the active composer.
export function Sketch({insert}){
  const dialog=useRef(),canvas=useRef(),stroke=useRef(),lines=useRef([]),future=useRef([])
  const [color,ink]=useState('#202127'),[count,changed]=useState(0)
  function draw(line){
    const ctx=canvas.current.getContext('2d')
    ctx.strokeStyle=line.color;ctx.lineCap='round'
    let prev=line.points[0]
    for(const p of line.points){
      ctx.lineWidth=line.color==='#ffffff'?36:2+4*p.pressure
      ctx.beginPath();ctx.moveTo(prev.x,prev.y);ctx.lineTo(p.x+.01,p.y);ctx.stroke()
      prev=p
    }
  }
  function redraw(){
    const ctx=canvas.current.getContext('2d')
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1440,960)
    lines.current.forEach(draw)
    changed(lines.current.length)
  }
  function move(e){
    const s=stroke.current
    if(s?.id!==e.pointerId)return
    const box=canvas.current.getBoundingClientRect()
    for(const v of e.nativeEvent.getCoalescedEvents?.()||[e]){
      const p={x:(v.clientX-box.left)*1440/box.width,y:(v.clientY-box.top)*960/box.height,pressure:v.pressure||.5}
      draw({color:s.color,points:[s.points.at(-1)||p,p]})
      s.points.push(p)
    }
  }
  function down(e){
    if(stroke.current||e.button!==0)return
    canvas.current.setPointerCapture(e.pointerId)
    stroke.current={id:e.pointerId,color,points:[]}
    move(e)
  }
  function up(e){
    if(stroke.current?.id!==e.pointerId)return
    if(stroke.current.points.length){lines.current.push(stroke.current);future.current=[]}
    stroke.current=null
    redraw()
  }
  function swap(a,b){
    if(!a.current.length)return
    b.current.push(a.current.pop());redraw()
  }
  function attach(){
    canvas.current.toBlob(blob=>{
      if(!blob)return
      dialog.current.close()
      insert(new File([blob],'sketch.png',{type:'image/png'}))
      lines.current=[];future.current=[];redraw()
    },'image/png')
  }
  return <><button type="button" onClick={()=>{dialog.current.showModal();redraw()}} aria-label="Draw a sketch" title="Draw a sketch" style={{padding:8,opacity:.75}}><Pencil size={17}/></button>
    {createPortal(<dialog ref={dialog} className="sketch" aria-label="Sketch">
      <div><button type="button" onClick={()=>dialog.current.close()}>Close</button>
      {['#202127','#2157b2','#ba3126','#008458'].map((c,i)=><button type="button" key={c} aria-label={['Black','Blue','Red','Green'][i]} aria-pressed={color===c} onClick={()=>ink(c)}><span style={{background:c}}/></button>)}
      <button type="button" aria-label="Eraser" aria-pressed={color==='#ffffff'} onClick={()=>ink('#ffffff')}><Eraser size={20}/></button>
      <button type="button" aria-label="Undo" disabled={!count} onClick={()=>swap(lines,future)}><Undo2 size={20}/></button>
      <button type="button" aria-label="Redo" disabled={!future.current.length} onClick={()=>swap(future,lines)}><Redo2 size={20}/></button>
      <button type="button" disabled={!count} onClick={attach}>Attach sketch</button></div>
      <canvas width="1440" height="960" ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}/>
    </dialog>,document.body)}</>
}
