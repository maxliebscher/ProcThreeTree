import * as T from 'three'
import {makeStage} from './stage.js'
import {walker} from './walk.js'
import {cartography} from './range/map.js'
import {names,stops,keys} from './range/trail.js'
import {decorate,icon} from './symbols.js'
import {sites} from './world/layout.js'
const $=id=>document.getElementById(id)
const text=(id,t)=>{if($(id).textContent!==t)$(id).textContent=t}
const q=new URLSearchParams(location.search)
const scene=$('scene')
const option=(id,key,defaultValue)=>{
 const v=q.get(key)
 $(id).value=[...$(id).options].some(o=>o.value===v)?v:defaultValue
 return $(id).value
}
decorate()
const locationID=option('location','site','edge'),quality=option('quality','q','specimen')
const fullDetail=quality==='specimen'
if(fullDetail){
  text('rootsLabel','Old oak roots')
  $('field').innerHTML='<b>B</b> Ultra'
  $('field').title='Single-tree detail near you · Q'
} else $('fullLabel').hidden=$('fullCount').hidden=true
const hand=$('hand')
hand.checked=q.get('hand')!=='0'
hand.onchange=()=>$('radar').classList.toggle('held',hand.checked)
hand.onchange()
option('light','light','morning')
option('cap','cap','60')
option('pace','speed','1.86')
function progress(message,n){
 text('message',message)
 $('progress').style.width=n*100+'%'
}
let broken=false
function error(e){
 broken=true
 $('load').hidden=false
 $('load').classList.remove('done')
 $('retry').hidden=false
 progress(e.message||'This view could not load. Check WebGL 2 and reload.',1)
 console.error(e)
}
scene.addEventListener('webglcontextlost',event=>{
 event.preventDefault()
 error(Error('The graphics context was lost. Reload to restore the forest.'))
})
$('retry').onclick=()=>location.reload()
function boot(stage){
 const {world,camera,renderer,state,budget}=stage
 const {range,solid,guide,layout}=world
 const feet=walker(stage), map=cartography(stage,choose)
 const list=[...document.querySelectorAll('[data-tree]')],views=[...document.querySelectorAll('[data-shot]')]
 const mark=new T.Group()
 for(let i=0;i<range.view.maximum;i++){
   const ob=new T.Mesh(new T.RingGeometry(.97,1,80).rotateX(-Math.PI/2),new T.MeshBasicMaterial({side:T.DoubleSide,depthTest:false,depthWrite:false,transparent:true,opacity:.83,toneMapped:false}))
   ob.renderOrder=101
   mark.add(ob)
 }
 mark.visible=false
 stage.scene.add(mark)
 const options=['light','automatic','site','motion','grass','atmosphere','focus','scan','strength','markers']
 const pressed=(el,val)=>el.setAttribute('aria-pressed',String(!!val))
 const strength=()=>+$('strength').value
 // At 5 m/s per unit the forest and the instrument sample the same gusts.
 // Pausing wind freezes the foliage without snapping it back to its rest pose.
 const breezeStrength=()=>Math.min(1.5,strength()*(1+.19*Math.sin(clock*1.168)+.08*Math.sin(clock*2.7)))
 const updateMap=()=>map.update(free?-1:id,wind?5*breezeStrength():0)
 let id=-1,original=q.get('a')==='1',shot='stand',path=guide.walk,step=0,running=false,held=false,
 wind=q.get('wind')==='1',clock=0, split=false, actors=[], mouse=null, busy=true, alert, frame=0,last=0,
 next=0, reports=0, count=0,since=0,fps=0,free=false,seek=false
 stage.onBeforeRender(highlight)
 const spend=()=>budget.state
 function buttons(){
    pressed($('studio'),original&&!split)
    pressed($('field'),!original&&!split)
    pressed($('split'),split)
    pressed($('wind'),wind&&!split)
    $('windState').innerHTML=icon(wind&&!split?'pause':'play')
    $('lightIcon').innerHTML=icon(({soft:'cloud',amber:'sunset'})[$('light').value]||'sun')
    for(const b of list)pressed(b,b.dataset.tree===(id<0?'tour':keys[layout.trees[id].type]))
    for(const b of views)pressed(b,shot===b.dataset.shot&&!running&&!free&&!held)
    $('views').hidden=id<0
    $('progressBar').hidden=$('remain').hidden=id>=0
    const action=running?'Pause':held?'Resume':id<0?'Play tour':'Walk through'
    $('route').innerHTML='<i>'+icon(running?'pause':'play')+'</i>'+action
    pressed($('route'),running)
    $('route').title=action+' · P'
    $('inspect').setAttribute('aria-expanded',String(!$('options').hidden))
    $('help').setAttribute('aria-expanded',String(!$('keys').hidden))
    $('focus').disabled=!$('atmosphere').checked
    $('legend').textContent=original?'Only the central oak keeps full detail in A. Switch to B for moving detail.':
    fullDetail?'Each ring fills as you approach. Ultra uses the single-tree mesh, including its roots. Amber marks branch contact.':
    'Solid trunks stay in place at every distance. The radar rings mark the trees with extra detail.'
    $('chrome').classList.toggle('drawer',!$('keys').hidden||!$('options').hidden)
 }
 function configure(useA=original){
   // Comparison A preserves the old oak, camera and environment. The 431
   // trees switch between batched rendering and local player detail.
   stage.configure({range:!useA,light:$('light').value,site:$('site').checked,
    motion:$('motion').checked,grass:$('grass').checked,atmosphere:$('atmosphere').checked,
    focus:$('focus').checked,scan:+$('scan').value,wind:strength(),
    automatic:$('automatic').checked,fps:+$('cap').value})
 }
 function refresh(time,live){
   if(!live||split){count=since=fps=0}
   else{
     if(!since)since=time
     else count++
     if(time-since>540){fps=Math.round(count*1000/(time-since));count=0;since=time}
   }
   if(live&&time>0&&time<reports)return
   reports=live?time+100:0
   $('pip').classList.toggle('on',live&&!split)
   text('hz',split?'Split':live?(fps?fps+' fps':'Live'):held?'Paused':'Idle')
   text('remain',step.toFixed(0)+' / '+path.length.toFixed(0)+' m')
   $('progressBar').value=step/path.length
   if(!$('options').hidden){
     const n=range.view.active.reduce((n,a)=>n+Number(a.held),0)
     text('pixels',state.width+' × '+state.height)
     text('residents',original?'Off':n>spend().limit?'1 + overlap':n+' of '+spend().limit+(range.state.residents>n?' + fade':''))
     if(fullDetail)text('fullCount',original?'Off':String(range.state.full))
     text('cost',spend().available&&spend().gpu>0?spend().gpu.toFixed(2)+' ms':'—')
     text('draws',(state.triangles/1e6).toFixed(2)+'M · '+state.calls+' calls')
     text('solids',solid.state.segments.toLocaleString('en-US'))
     text('flex',range.state.flex+' · '+range.state.angle.toFixed(1)+'°')
   }
   updateMap()
 }
 function hint(message,ms=2400){
    clearTimeout(alert)
    text('hint',message);$('hint').hidden=false
    alert=setTimeout(()=>$('hint').hidden=true,ms)
 }
 function draw(dt=0){
   const info=stage.draw(dt,clock,actors,breezeStrength())
   return info.active
 }
 function highlight(){
   mark.visible=$('markers').checked&&!original&&!split
   if(!mark.visible)return
   for(const [i,m]of mark.children.entries()){
     const a=range.view.active[i]
     m.visible=!!a
     if(!a)continue
     const {plant:p}=a
     m.position.set(p.x,layout.surface(p.x,p.z)+.16,p.z)
     m.scale.setScalar(Math.max(.68,1.3*p.w))
     m.material.color.setHex(a.slot.rig.status.deflected?0xffba57:0xd9f884)
     m.material.opacity=.29+.58*a.weight
   }
 }
 function at(distance){
    step=T.MathUtils.clamp(distance,0,path.length)
    const {p,q,actor}=path.at(step)
    stage.pose(p.toArray(),q.toArray(),67)
    actors=[actor]
 }
 function place(){
   if(id<0){at(step);return}
   const side=id===1&&shot==='stand'?-1:1
   const {p,q,lens,near}=guide.view(id,shot,side)
   stage.pose(p.toArray(),q.toArray(),lens,near)
   actors=[]
 }
 function reset(){
   step=0
   running=held=free=seek=false
   feet.reset()
   world.hero.reset()
   range.reset()
   world.wood.shrubs.update(0,null,false)
   actors=[]
   last=next=0
 }
 function choose(num,view='stand'){
   if(busy)return
   leaveSplit()
   reset()
   id=num
   shot=view
   path=id<0?guide.walk:guide.cross(id)
   place();buttons();wake()
 }
 function play(){
   leaveSplit()
   if(running){running=false;held=true}
   else{
     if(!held){
       reset()
       at(0)
     }
     held=false;running=true
   }
   buttons();wake()
 }
 function cancelTour(){
   if(free)return
   held=running=false;free=true;actors=[]
   buttons()
 }
 function advance(time){
    frame=0
    if(document.hidden||broken||busy||split||$('map').open)return
    const interval=1000/+$('cap').value
    if(time<next-1.08){frame=requestAnimationFrame(advance);return}
    if(!last||time-next>1.3*interval)next=time
    next+=interval
    const dt=last?Math.max(0,Math.min(.075,(time-last)/1000)):interval/1000
    last=time
    if(running){
      at(step+dt*+$('pace').value)
      if(step>=path.length){running=false;held=false;buttons()}
    }else if(free)actors=feet.move(dt)
    if(wind)clock+=dt
    // A paused comparison keeps its physical pose. A seek samples the new contact once.
    const active=draw(held ? (seek ? 1/60 : 0) : dt)
    seek=false
    const live=running||(wind&&strength()>0)||feet.moving()||(!held && active)
    refresh(time,live)
    if(live)frame=requestAnimationFrame(advance)
    else last=next=0
 }
 function stop(){
    if(frame)cancelAnimationFrame(frame)
    frame=last=next=reports=count=since=fps=0
 }
 function wake(){
   if(!busy&&!frame&&!document.hidden&&!split&&!broken&&!$('map').open)frame=requestAnimationFrame(advance)
 }
 function leaveSplit(){
    if(!split)return
    split=false
    $('wipe').hidden=true
    $('hint').hidden=true
    configure()
    buttons()
    wake()
 }
 function compare(){
   if(split){leaveSplit();return}
   stop();feet.stop()
   const ref=$('reference')
   ref.width=scene.width;ref.height=scene.height
   mark.visible=false
   configure(true);draw(0)
   ref.getContext('2d',{alpha:false}).drawImage(scene,0,0)
   configure(false);draw(0)
   split=true
   $('wipe').hidden=false
   $('seam').value=50
   $('wipe').style.setProperty('--split','50%')
   buttons();refresh(0,false)
   hint('Drag to compare. Choose A or B to resume.')
 }
 function mode(a){
    original=a
    leaveSplit();configure();buttons();wake()
 }
 function breeze(){
    leaveSplit()
    wind=!wind
    if(wind&&strength()===0){$('strength').value=.56;configure()}
    buttons();updateMap();wake()
 }
 function drawer(name){
    $('chrome').hidden=false
    const panel=$(name)
    const opening=panel.hidden
    $('keys').hidden=$('options').hidden=true
    panel.hidden=!opening
    if(opening)panel.scrollTop=0
    buttons();refresh(0,!!frame)
 }
 function openMap(){
    if($('map').open){$('map').close();return}
    $('chrome').hidden=false
    $('keys').hidden=$('options').hidden=true
    buttons()
    stop();feet.stop()
    map.open(free?-1:id)
 }
 $('map').onclose=()=>{scene.focus();wake()}
 $('mapToggle').onclick=$('radar').onclick=openMap
 $('map').onclick=e=>{if(e.target===$('map')){
    const r=$('map').getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('map').close()
 }}
 $('reset').onclick=()=>choose(id,shot)
 $('help').onclick=$('keyclose').onclick=()=>drawer('keys')
 $('inspect').onclick=$('close').onclick=()=>drawer('options')
 $('route').onclick=play
 $('wind').onclick=breeze
 $('studio').onclick=()=>mode(true)
 $('field').onclick=()=>mode(false)
 $('split').onclick=compare
 $('seam').oninput=()=>$('wipe').style.setProperty('--split',$('seam').value+'%')
 $('progressBar').oninput=()=>{
    leaveSplit()
    const d=+$('progressBar').value*path.length
    const moving=running
    reset();at(d)
    held=!moving;running=moving;seek=held
    buttons();wake()
 }
 for(const button of list)button.onclick=()=>{
   const value=keys.indexOf(button.dataset.tree)
   choose(value<0?-1:stops[value])
 }
 for(const button of views)button.onclick=()=>choose(id,button.dataset.shot)
 for(const key of options){
   const handler=()=>{
     leaveSplit()
     if(key==='markers'&&$('markers').checked)original=false
     configure();buttons();if(key==='strength')updateMap();wake()
   }
   if($(key).type==='range')$(key).oninput=handler
   else $(key).onchange=handler
 }
 $('cap').onchange=()=>{stop();configure();wake()}
 $('all').onclick=()=>{
   for(const key of ['automatic','site','motion','grass'])$(key).checked=true
   $('markers').checked=false
   mode(false)
 }
 function reload(){
   const link=new URL(location.href)
   link.search=new URLSearchParams({site:$('location').value,q:$('quality').value,light:$('light').value,
     cap:$('cap').value,target:id<0?'tour':keys[layout.trees[id].type],view:shot,wind:+wind,a:+original,speed:$('pace').value})
   if(!hand.checked)link.searchParams.set('hand','0')
   if(id>=0)link.searchParams.set('tree',id)
   location.replace(link)
 }
 $('quality').onchange=$('location').onchange=reload
 window.addEventListener('keydown',e=>{
   if(busy || e.ctrlKey || e.metaKey || e.altKey)return
   const code=e.code
   if($('map').open){
      if(code==='KeyM')$('map').close()
      return
   }
   if(code==='Escape'){
     $('chrome').hidden=false
     if(!$('keys').hidden)drawer('keys')
     else if(!$('options').hidden)drawer('options')
     else if(split)leaveSplit()
     else if(running)play()
     scene.focus();updateMap()
     return
   }
   if(e.target.matches?.('input,select')&&/Arrow|Home|End|Space/.test(code))return
   if(/^(Key[WASD]|Arrow(Left|Right|Down|Up)|Shift(Right|Left))$/.test(code)){
     if(split)return
     if(!code.startsWith('Shift'))cancelTour()
     feet.keys.add(code);e.preventDefault();wake();return
   }
   if(e.repeat)return
   const hot={KeyQ:()=>mode(!original),KeyI:()=>drawer('options'),Slash:()=>drawer('keys'),
    KeyM:openMap,KeyV:compare,KeyP:play,Space:breeze,KeyR:()=>choose(id,shot),KeyH:()=>{$('chrome').hidden=!$('chrome').hidden;updateMap()}}
   if(hot[code])hot[code]()
   else if(/^Digit[1-5]$/.test(code))list[Number(code.at(-1))-1].click()
   else return
   e.preventDefault()
 })
 window.addEventListener('keyup',e=>feet.keys.delete(e.code))
 scene.addEventListener('pointerdown',e=>{
   if(busy||split||e.button!==0)return
   scene.setPointerCapture(e.pointerId)
   scene.focus()
   mouse=[e.clientX,e.clientY]
 })
 scene.addEventListener('pointermove',e=>{
   if(!mouse||!scene.hasPointerCapture(e.pointerId)||busy||split)return
   cancelTour()
   feet.turn(e.clientX-mouse[0],e.clientY-mouse[1])
   mouse[0]=e.clientX;mouse[1]=e.clientY;wake()
 })
 scene.addEventListener('lostpointercapture',()=>mouse=null)
 scene.addEventListener('wheel',e=>{
    if(busy||split||e.ctrlKey)return
    e.preventDefault()
    cancelTour()
    feet.scroll(e.deltaY*(e.deltaMode===1?20:e.deltaMode===2?350:1))
    wake()
 },{passive:false})
 window.addEventListener('resize',()=>{
   if(!busy){leaveSplit();stage.resize();wake()}
 })
 window.addEventListener('blur',()=>{feet.stop();mouse=null})
 document.addEventListener('visibilitychange',()=>{
   feet.stop();mouse=null;stop()
   if(!document.hidden)wake()
 })
 if(!stage.air.supported){
    for(const el of [$('focus'),$('atmosphere')]){el.disabled=true;el.checked=false}
 }
 text('standName',sites[locationID].label)
 text('seed',layout.trees.length+' trees')
 progress('Preparing the four species',.98)
 stage.prime()
 configure()
 busy=false
 const name=q.get('target')
 const num=q.has('tree')?Number(q.get('tree')):keys.includes(name)?stops[keys.indexOf(name)]:-1
 choose(Number.isInteger(num)&&num>=0&&num<layout.trees.length?num:-1,
       ['stand','shoot','roots'].includes(q.get('view'))?q.get('view'):'stand')
 if(id<0&&q.has('at')){at(path.length*T.MathUtils.clamp(Number(q.get('at'))||0,0,1));held=true}
 draw(0);refresh(0,false)
 progress('Ready',1)
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
    $('load').classList.add('done')
    setTimeout(()=>$('load').hidden=true,425)
    if(q.has('split'))compare()
    else if(q.has('map'))openMap()
    else if(q.get('play')==='1')play()
    else if(q.has('inspect'))drawer('options')
 }))
 if(q.has('qa'))window.study={stage,feet,guide,map,choose,at,play,advance,draw,mode,stop,wake,
    get state(){return {id,shot,clock,actors,running,held,step,length:path.length,free,split,original,fps,frame,busy}}}
}
if(location.protocol==='file:')error(Error('Open this folder through the included local server.'))
else makeStage({canvas:scene,location:locationID,quality,status:progress}).then(boot).catch(error)
