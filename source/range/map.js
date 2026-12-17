import {Vector3} from 'three'
import {names} from './trail.js'
import {pathX} from '../world/layout.js'
const palette=['#f5f0d7','#bcce70','#6fc6ae','#e1a36b']
const $=id=>document.getElementById(id)
const tau=Math.PI*2
const x0=-81,z0=-69,k=5.56
const chartX=x=>k*(x-x0),chartZ=z=>k*(z-z0)
function dot(g,x,z,size,colour,stroke=null,width=1){
 g.fillStyle=colour
 g.beginPath();g.arc(x,z,size,0,tau);g.fill()
 if(stroke){g.lineWidth=width;g.strokeStyle=stroke;g.stroke()}
}
function tree(g,x,z,r,type){
 g.fillStyle=palette[type]
 g.beginPath()
 if(type===2){
   g.moveTo(x,z-r*1.35);g.lineTo(x+r*1.15,z+.9*r);g.lineTo(x-r*1.15,z+.9*r);g.closePath()
 }else if(type===0){
   g.moveTo(x,z-r*1.26);g.lineTo(x+r,z);g.lineTo(x,z+1.26*r);g.lineTo(x-r,z);g.closePath()
 }else if(type===3){
   g.arc(x,z,r*1.13,0,tau)
 }else g.arc(x,z,r,0,tau)
 g.fill()
}
function curve(g,arr,x,z){
 g.beginPath()
 for(const p of arr)g.lineTo(x(p.x),z(p.z))
 g.stroke()
}
function compass(g,x,z,theta,r){
 g.save();g.translate(x,z);g.rotate(theta+Math.PI*.5)
 g.fillStyle='#fefff9'
 g.strokeStyle='#203529';g.lineWidth=2
 g.beginPath();g.moveTo(0,-r*1.55);g.lineTo(r,r);g.lineTo(0,.54*r);g.lineTo(-r,r);g.closePath()
 g.fill();g.stroke()
 g.restore()
}
function chart(world){
 const canvas=document.createElement('canvas')
 canvas.width=912;canvas.height=1000
 const g=canvas.getContext('2d')
 const {layout,guide}=world
 // Hill shade and contours both use the same heightfield as the player's feet.
 const im=g.createImageData(456,500)
 for(let row=0,j=0;row<500;row++)for(let col=0;col<456;col++,j+=4){
   const x=x0+col*2/k,z=z0+row*2/k,h=layout.surface(x,z)
   const light=layout.surface(x+.42,z+.35)-h
   const c=Math.max(-8,Math.min(11,23*light))+h*.85
   const line=Math.abs(h/1.5-Math.round(h/1.5))<.055?7:0
   im.data[j]=24+c+line;im.data[j+1]=44+c*1.1+line;im.data[j+2]=36+c+line;im.data[j+3]=255
 }
 const half=document.createElement('canvas')
 half.width=456;half.height=500;half.getContext('2d').putImageData(im,0,0)
 g.drawImage(half,0,0,912,1000)
 g.lineWidth=1.1;g.strokeStyle='#d5f3d71b'
 g.beginPath()
 for(let x=-80;x<86;x+=20){g.moveTo(chartX(x),0);g.lineTo(chartX(x),1000)}
 for(let z=-60;z<110;z+=20){g.moveTo(0,chartZ(z));g.lineTo(912,chartZ(z))}
 g.stroke()
 g.lineWidth=8;g.strokeStyle='#cfbf913f'
 const road=Array.from({length:180},(_,i)=>({x:pathX(i-69),z:i-69}))
 curve(g,road,chartX,chartZ)
 g.lineWidth=3.6;g.strokeStyle='#effaa2'
 curve(g,guide.walk.positions,chartX,chartZ)
 for(const t of layout.trees)tree(g,chartX(t.x),chartZ(t.z),5.5+t.w*2,t.type)
 g.fillStyle='#dce7cf';g.font='550 21px Inter';g.textAlign='center'
 g.fillText('N',56,47);compass(g,56,78,-Math.PI/2,11)
 g.fillText('20 m',99,940)
 g.strokeStyle='#dce7cf';g.lineWidth=2.3;g.beginPath();g.moveTo(43,953);g.lineTo(43,964);g.lineTo(43+20*k,964);g.lineTo(43+20*k,953);g.stroke()
 return canvas
}
export function cartography(stage,onJump){
 const {world,camera}=stage
 const {layout,range,guide}=world
 const plan=$('plan'),scope=$('scope'),panel=$('map')
 const g=plan.getContext('2d'),d=scope.getContext('2d'),look=new Vector3()
 const wrap=$('device'),tubes=[$('units'),$('tenths')]
 let displayed=-1,phase=0,px=0,pz=0,lifted=false
 function sway(x,z){
   const distance=Math.hypot(x-px,z-pz)
   px=x;pz=z
   // Hold the current pose under the pointer, even while the player walks.
   if(wrap.matches(':hover,:focus-within'))return
   // Ignore teleports. Only real steps move the already composited instrument.
   if(wrap.classList.contains('held')&&distance>.002&&distance<1.6){
     phase=(phase+distance*3.85)%tau
     wrap.style.setProperty('--arm-lift',(1.7*Math.sin(2*phase)).toFixed(2)+'px')
     wrap.style.setProperty('--arm-angle',(5+.46*Math.sin(phase)).toFixed(2)+'deg')
     lifted=true
   }else if(lifted){
     wrap.style.removeProperty('--arm-lift')
     wrap.style.removeProperty('--arm-angle')
     lifted=false
   }
 }
 // Slide between the ten rendered cathodes only when a digit changes.
 function setSpeed(mps){
   const value=Math.round(mps*10)
   if(value===displayed)return
   for(let i=0;i<2;i++){
     const n=i?value%10:Math.floor(value/10)
     if(tubes[i].dataset.digit===String(n))continue
     tubes[i].dataset.digit=String(n)
     tubes[i].style.backgroundPositionX=n*100/9+'%'
   }
   displayed=value
   $('airspeed').textContent='Simulated wind '+(value/10).toFixed(1)+' m/s'
 }
 let selected=0,under=-1,base=null
 const azimuth=()=>{
  camera.getWorldDirection(look)
  return Math.atan2(look.z,look.x)
 }
 const label=id=>names[layout.trees[id].type]+' · '+String(id+1).padStart(3,'0')
 $('speciesLegend').innerHTML=names.map((s,i)=>'<span style="--pt:'+palette[i]+'">'+s.split(' ').pop()+'</span>').join('')
 $('area').textContent=layout.site.label+' · '+layout.trees.length+' trees'
 function showChoice(id){
   const t=layout.trees[id]
   if(!t)return
   const p=camera.position
   $('current').textContent=label(id)+' · '+Math.round(Math.hypot(p.x-t.x,p.z-t.z))+' m'
   const x=chartX(t.x),z=chartZ(t.z)
   g.drawImage(base,0,0)
   for(const a of range.view.active)if(range.group.visible)dot(g,chartX(a.plant.x),chartZ(a.plant.z),13,'#c7eca526','#d7ecaccc',2.2)
   dot(g,x,z,17,'#e1f9b026','#fff9d8',3)
   compass(g,chartX(p.x),chartZ(p.z),azimuth(),11.4)
 }
 function pick(e){
   const box=plan.getBoundingClientRect()
   const x=x0+(e.clientX-box.left)/box.width*plan.width/k
   const z=z0+(e.clientY-box.top)/box.height*plan.height/k
   let score=Infinity,choice=0
   for(let id=0;id<layout.trees.length;id++){
     const t=layout.trees[id],r=(x-t.x)**2+(z-t.z)**2
     if(r<score){choice=id;score=r}
   }
   return choice
 }
 function jump(id){panel.close();onJump(id)}
 plan.onpointermove=e=>{const i=pick(e);if(under!==i){under=i;showChoice(i)}}
 plan.onpointerleave=()=>{under=-1;showChoice(selected)}
 plan.onclick=e=>jump(pick(e))
 $('visit').onclick=()=>jump(selected)
 $('mapClose').onclick=()=>panel.close()
 function open(target=-1){
   base??=chart(world)
   under=-1
   selected=target>=0?target:(range.state.nearest?.id??0)
   showChoice(selected)
   if(!panel.open)panel.showModal()
   $('visit').focus()
 }
 panel.onkeydown=e=>{
   if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.code)){
     e.preventDefault()
     selected=(selected+(['ArrowRight','ArrowDown'].includes(e.code)?1:-1)+layout.trees.length)%layout.trees.length
     showChoice(selected)
   }
 }
 function update(target=-1,mps=0){
   if($('chrome').hidden)return
   setSpeed(mps)
   const p=camera.position, a=azimuth()
   sway(p.x,p.z)
   const R=147, sc=8.75, localX=x=>158+(x-p.x)*sc,localZ=z=>158+(z-p.z)*sc
   d.clearRect(0,0,316,316)
   d.save()
   d.beginPath();d.arc(158,158,R,0,tau);d.clip()
   d.fillStyle='#112e20';d.fillRect(0,0,316,316)
   d.strokeStyle='#c1e49b62';d.lineWidth=1.65
   for(const r of [sc*4,sc*8,sc*12,R-1]){
     d.beginPath();d.arc(158,158,r,0,tau);d.stroke()
   }
   d.beginPath();d.moveTo(158,0);d.lineTo(158,316);d.moveTo(0,158);d.lineTo(316,158);d.stroke()
   const fov=Math.atan(Math.tan(camera.fov*Math.PI/360)*camera.aspect)
   d.fillStyle='#d4f1b622';d.beginPath();d.moveTo(158,158);d.arc(158,158,R,a-fov,a+fov);d.fill()
   d.lineWidth=2.6;d.strokeStyle='#e2f8a994'
   curve(d,guide.walk.positions,localX,localZ)
   for(const t of layout.trees){
      if(Math.abs(t.x-p.x)>18||Math.abs(t.z-p.z)>18)continue
      tree(d,localX(t.x),localZ(t.z),5.2+t.w*2.7,t.type)
   }
   if(range.group.visible)for(const e of range.view.active){
     const x=localX(e.plant.x),z=localZ(e.plant.z)
     const colour=e.slot.rig.status.deflected?'#ffbc74':'#dcf7aa'
     if(stage.state.quality==='specimen'){
       dot(d,x,z,15,colour+'29',colour+'77',1.8)
       d.beginPath();d.arc(x,z,15,-Math.PI/2,tau*e.weight-Math.PI/2)
       d.lineWidth=4.2;d.strokeStyle=colour;d.stroke()
     }else dot(d,x,z,12+e.weight*3,colour+'29',colour,2.4)
   }
   d.beginPath();d.moveTo(138,9);d.lineTo(141,34);d.quadraticCurveTo(142,44,158,47)
   d.quadraticCurveTo(174,44,175,34);d.lineTo(178,9)
   d.fillStyle='#11231c';d.fill();d.lineWidth=1.5;d.strokeStyle='#c9d4aaa6';d.stroke()
   d.fillStyle='#ffe4a6';d.textAlign='center';d.font='650 19px Inter';d.fillText('N',158,37)
   compass(d,158,158,a,12)
   d.restore()
   const e=range.state.nearest
   const name=target>=0?label(target):e?label(e.id):'Clearing'
   if($('nearest').textContent!==name)$('nearest').textContent=name
   const nearby=range.state.residents+' near'
   const ultra=range.state.full+' Ultra'
   const bending=range.state.flex+' bending'
   const count=stage.state.quality==='specimen'?
     (range.state.flex?ultra+' · '+bending:nearby+' · '+ultra) : nearby+' · '+bending
   const active=range.group.visible?count:'Batched trees'
   if($('liveCount').textContent!==active)$('liveCount').textContent=active
   const title=name+' · '+active+' · Open map (M)'
   if($('radar').title!==title)$('radar').title=title
 }
 return {update,open,jump}
}
