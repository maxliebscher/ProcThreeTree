import * as T from 'three'
import {makeStage} from './stage.js'
import {walker} from './walk.js'
import {cartography} from './range/map.js'
import {names,stops,keys} from './range/trail.js'
import {decorate,icon} from './symbols.js'
const $=id=>document.getElementById(id)
const text=(id,t)=>{if($(id).textContent!==t)$(id).textContent=t}
const q=new URLSearchParams(location.search)
const scene=$('scene')
const pressed=(el,val)=>el.setAttribute('aria-pressed',String(!!val))
const choice={}
function select(id,value){
  choice[id]=value
  for(const key of $(id).querySelectorAll('button'))pressed(key,key.value===value)
}
function option(id,param,fallback){
  const value=q.get(param)
  const known=[...$(id).querySelectorAll('button')].some(key=>key.value===value)
  select(id,known?value:fallback)
}
function remember(param,value){
  const url=new URL(location.href)
  url.searchParams.set(param,value)
  history.replaceState(null,'',url)
}
decorate()
option('quality','q','specimen')
const quality=choice.quality
const grade=q.has('grade')?T.MathUtils.clamp(Number(q.get('grade'))||0,0,1):1
const weather=q.get('weather')!=='0'
const fullDetail=quality==='specimen'
if(fullDetail){
  text('rootsLabel','Old oak roots')
  text('field','B · Ultra')
  $('field').title='Single-tree detail near you · Q'
} else $('fullLabel').hidden=$('fullCount').hidden=true
const hand=$('hand')
hand.checked=q.get('hand')!=='0'
$('device').classList.toggle('held',hand.checked)
hand.onchange=()=>{
  $('device').classList.toggle('held',hand.checked)
  remember('hand',+hand.checked)
}
option('light','light','morning')
option('cap','cap','60')
option('pace','speed','1.86')
if(q.has('strength') && Number.isFinite(Number(q.get('strength')))) $('strength').value=q.get('strength')
function progress(message,n){
 if(broken)return
 text('message',message)
 $('progress').style.width=n*100+'%'
}
let broken=false
function error(e){
 $('load').hidden=false
 $('load').classList.remove('done')
 $('retry').hidden=false
 progress(e.message||'This view could not load. Check WebGL 2 and reload.',1)
 broken=true
 console.error(e)
}
scene.addEventListener('webglcontextlost',event=>{
 event.preventDefault()
 error(Error('The graphics context was lost. Reload to restore the forest.'))
})
$('retry').onclick=()=>location.reload()
function boot(stage){
 if(broken)return
 const {camera,state,budget}=stage, feet=walker(stage)
 const world=stage.world, {range,solid,guide,layout}=world
 const map=cartography(stage,choose)
 const sections=[...document.querySelectorAll('[data-panel]')]
 const list=[...document.querySelectorAll('[data-tree]')],views=[...document.querySelectorAll('[data-shot]')]
 const mark=new T.Group()
 for(let i=0;i<range.view.maximum;i++){
   const ob=new T.Mesh(new T.RingGeometry(.97,1,80).rotateX(-Math.PI/2),new T.MeshBasicMaterial({side:T.DoubleSide,depthTest:false,depthWrite:false,transparent:true,opacity:.83,toneMapped:false}))
   ob.renderOrder=101
   mark.add(ob)
 }
 mark.visible=false
 stage.scene.add(mark)
 const options=['automatic','site','motion','grass','atmosphere','focus','scan','markers']
 const strength=()=>+$('strength').value
 // At 5 m/s per unit the forest and the instrument sample the same gusts.
 // Pausing wind freezes the foliage without snapping it back to its rest pose.
 const breezeStrength=()=>Math.min(1.5,strength()*(1+.19*Math.sin(clock*1.168)+.08*Math.sin(clock*2.7)))
 const updateMap=()=>map.update(free?-1:id,wind?5*breezeStrength():0)
 let id=-1,original=q.get('a')==='1',shot='stand',path=guide.walk,step=0,running=false,held=false,
 wind=q.get('wind')==='1' && strength()>0,clock=0, split=false, actors=[], mouse=null, busy=true, alert, frame=0,last=0,
 next=0, reports=0, count=0,since=0,fps=0,free=false,seek=false
 stage.onBeforeRender(highlight)
 const spend=()=>budget.state
 function buttons(){
    pressed($('studio'),original&&!split)
    pressed($('field'),!original&&!split)
    pressed($('split'),split)
    pressed($('wind'),wind&&!split)
    $('wind').title=wind?'Pause wind · Space':'Start wind · Space'
    $('strength').setAttribute('aria-valuetext',(strength()*5).toFixed(1)+' m/s before gusts')
    for(const b of list)pressed(b,b.dataset.tree===(id<0?'tour':keys[layout.trees[id].type]))
    for(const b of views)pressed(b,shot===b.dataset.shot&&!running&&!free&&!held)
    $('views').hidden=id<0
    $('progressBar').hidden=$('remain').hidden=id>=0
    const action=running?'Pause':held?'Resume':id<0?'Play tour':'Walk through'
    $('route').innerHTML='<i>'+icon(running?'pause':'play')+'</i>'
    $('route').setAttribute('aria-label',action)
    pressed($('route'),running)
    $('route').title=action+' · P'
    $('inspect').setAttribute('aria-expanded',String(!$('options').hidden))
    $('focus').disabled=!$('atmosphere').checked
    $('legend').textContent=original?'Only the central oak keeps full detail in A. Switch to B for moving detail.':
    fullDetail?'Each ring fills as you approach. Ultra uses the single-tree mesh, including its roots. Amber marks branch contact.':
    'Solid trunks stay in place at every distance. The radar rings mark the trees with extra detail.'
 }
 function configure(useA=original){
   // Comparison A preserves the old oak, camera and environment. The 431
   // trees switch between batched rendering and local player detail.
   stage.configure({range:!useA,weather,grade,light:choice.light,site:$('site').checked,
    motion:$('motion').checked,grass:$('grass').checked,atmosphere:$('atmosphere').checked,
    focus:$('focus').checked,scan:+$('scan').value,wind:strength(),
    automatic:$('automatic').checked,fps:+choice.cap})
 }
 function refresh(time,live){
   if(!live||split){count=since=fps=0}
   else if(time>0){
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
   if(!$('options').hidden&&!$('render').hidden){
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
    const interval=1000/+choice.cap
    if(time<next-1.08){frame=requestAnimationFrame(advance);return}
    if(!last||time-next>1.3*interval)next=time
    next+=interval
    const dt=last?Math.max(0,Math.min(.075,(time-last)/1000)):interval/1000
    last=time
    if(running){
      // Show the first pose throughout the cover fade. Start measuring
      // steps only once the player can see the full trail.
      if($('load').hidden)at(step+dt*+choice.pace)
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
   dismiss();stop();feet.stop()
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
   hint('Drag to compare. Press V to resume.')
 }
 function mode(a){
    original=a
    leaveSplit();configure();buttons();wake()
 }
 function breeze(){
    leaveSplit()
    wind=!wind
    if(wind&&strength()===0)$('strength').value=.56
    stage.settings.wind=strength()
    remember('wind',+wind)
    remember('strength',strength())
    buttons();updateMap();wake()
 }
 function dismiss(){
    $('options').hidden=true
    $('inspect').setAttribute('aria-expanded','false')
 }
 function drawer(name,toggle=true){
    $('chrome').hidden=false
    const panel=$('options')
    if(toggle&&!panel.hidden&&!$(name).hidden){dismiss();return}
    panel.hidden=false
    for(const tab of sections){
       const show=tab.dataset.panel===name
       pressed(tab,show)
       $(tab.dataset.panel).hidden=!show
    }
    panel.scrollTop=0
    buttons();refresh(0,!!frame)
 }
 function openMap(){
    if($('map').open){$('map').close();return}
    $('chrome').hidden=false
    dismiss()
    buttons()
    stop();feet.stop()
    map.open(free?-1:id)
 }
 // Return focus after a pointer action so Space and the arrow keys
 // keep controlling the walk. Keyboard users keep their current control.
 $('chrome').addEventListener('click',e=>{
   if(e.detail && e.target.closest('button') && !$('map').open && !busy)scene.focus({preventScroll:true})
 })
 $('strength').addEventListener('pointerup',()=>scene.focus({preventScroll:true}))
 $('map').onclose=()=>{scene.focus();wake()}
 $('mapToggle').onclick=$('radar').onclick=openMap
 $('map').onclick=e=>{if(e.target===$('map')){
    const r=$('map').getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('map').close()
 }}
 $('reset').onclick=()=>choose(id,shot)
 for(const tab of sections)tab.onclick=()=>drawer(tab.dataset.panel,false)
 $('inspect').onclick=()=>$('options').hidden?drawer('explore'):dismiss()
 $('close').onclick=()=>{dismiss();scene.focus()}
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
     configure();buttons();wake()
   }
   if($(key).type==='range')$(key).oninput=handler
   else $(key).onchange=handler
 }
 // Adjusting the fader starts the breeze immediately, even from a paused frame.
 $('strength').oninput=()=>{
   leaveSplit()
   wind=strength()>0
   stage.settings.wind=strength()
   pressed($('wind'),wind)
   $('wind').title=wind?'Pause wind · Space':'Start wind · Space'
   $('strength').setAttribute('aria-valuetext',(strength()*5).toFixed(1)+' m/s before gusts')
   updateMap();wake()
 }
 $('strength').onchange=()=>{
   remember('strength',strength())
   remember('wind',+wind)
 }
 $('all').onclick=()=>{
   for(const key of ['automatic','site','motion','grass'])$(key).checked=true
   $('markers').checked=false
   mode(false)
 }
 function reload(){
   const link=new URL(location.href)
   link.search=new URLSearchParams({q:choice.quality,light:choice.light,
     cap:choice.cap,target:id<0?'tour':keys[layout.trees[id].type],view:shot,wind:+wind,
     a:+original,speed:choice.pace,strength:strength()})
   if(!hand.checked)link.searchParams.set('hand','0')
   if(!weather)link.searchParams.set('weather','0')
   if(grade!==1)link.searchParams.set('grade',grade)
   if(id>=0)link.searchParams.set('tree',id)
   else if(running||held)link.searchParams.set('at',(step/path.length).toFixed(5))
   if(running)link.searchParams.set('play','1')
   if(q.has('qa'))link.searchParams.set('qa','')
   location.replace(link)
 }
 for(const key of ['light','quality','cap','pace']){
   for(const button of $(key).querySelectorAll('button')){
     button.onclick=()=>{
       if(busy||button.value===choice[key])return
       select(key,button.value)
       if(key==='quality'){reload();return}
       if(key==='light')leaveSplit()
       if(key==='cap')stop()
       remember(key==='pace'?'speed':key,button.value)
       if(key!=='pace'){configure();buttons();wake()}
     }
   }
 }
 window.addEventListener('keydown',e=>{
   if(busy || e.ctrlKey || e.metaKey || e.altKey)return
   const code=e.code
   if($('map').open){
      if(code==='KeyM')$('map').close()
      return
   }
   if(code==='Escape'){
     $('chrome').hidden=false
     if(!$('options').hidden)dismiss()
     else if(split)leaveSplit()
     else if(running)play()
     scene.focus();updateMap()
     return
   }
   if(e.target.matches?.('input')&&/Arrow|Home|End|Space/.test(code))return
   if(code==='Space'&&e.target.matches?.('button'))return
   if(/^(Key[WASD]|Arrow(Left|Right|Down|Up)|Shift(Right|Left))$/.test(code)){
     if(split)return
     if(!code.startsWith('Shift'))cancelTour()
     feet.keys.add(code);e.preventDefault();wake();return
   }
   if(e.repeat)return
   const hot={KeyQ:()=>mode(!original),KeyI:()=>drawer('render'),Slash:()=>drawer('keys'),
    KeyM:openMap,KeyV:compare,KeyP:play,Space:breeze,KeyR:()=>choose(id,shot),KeyH:()=>{$('chrome').hidden=!$('chrome').hidden;updateMap()}}
   if(hot[code])hot[code]()
   else if(/^Digit[1-5]$/.test(code))list[Number(code.at(-1))-1].click()
   else return
   e.preventDefault()
 })
 window.addEventListener('keyup',e=>feet.keys.delete(e.code))
 scene.addEventListener('pointerdown',e=>{
   if(busy||split||e.button!==0)return
   dismiss()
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
 text('standName',layout.site.label)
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
    else if(q.has('inspect'))drawer('render')
 }))
 if(q.has('qa'))window.study={stage,feet,guide,map,choose,at,play,advance,draw,mode,stop,wake,
    get state(){return {id,shot,clock,actors,running,held,step,length:path.length,free,split,original,fps,frame,busy}}}
}
if(location.protocol==='file:')error(Error('Open this folder through the included local server.'))
else makeStage({canvas:scene,location:'walk',quality,status:progress}).then(boot).catch(error)
