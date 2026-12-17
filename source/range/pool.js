import * as T from 'three'
import { createCrown, copyMesh, disposeCopy } from '../near/index.js'
import { specimenCrown } from '../prime/view-tree.js'
import { optionsFor } from '../prime/form.js'
import { setBark } from '../prime/bark/surface.js'
import { createResponse } from '../motion/index.js'
import { createFooting } from './footing.js'
import { standRecipe } from './specimens.js'
import { lightGaps, followGap } from './light-gaps.js'
import { proximity } from './window.js'
import { nearFade } from './blend.js'
import { prepareShadows } from './live-shadows.js'

// Geometry, shader variants and all mutable contact states are prepared
// before the first step. A slot change is a transform and a uniform update.
function spruce(tree){
 const wood=copyMesh(tree.children[0]), leaf=copyMesh(tree.children[1])
 leaf.material.alphaToCoverage=true
 const mat=leaf.material, old=mat.onBeforeCompile,key=mat.customProgramCacheKey()
 mat.customProgramCacheKey=()=>key+'-needle-wax'
 mat.onBeforeCompile=function(s,r){
    old.call(this,s,r)
    s.fragmentShader=s.fragmentShader.replace('#include <lights_fragment_end>',
      '#include <lights_fragment_end>\n reflectedLight.directSpecular*=.42; reflectedLight.indirectSpecular*=.16; reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.132,.082,.069);')
 }
 return {wood,leaf,stats:tree.stats,dispose(){disposeCopy(wood);disposeCopy(leaf)}}
}

function localBody(out,a,t){
 const x=a.x-t.x, z=a.z-t.z
 out.x=(t.c*x-t.s*z)/t.w
 out.z=(t.s*x+t.c*z)/t.w
 // Preserve the vertical centres of both spherical ends under nonuniform
 // tree scale. Matching only the overall height shifts contacts on saplings.
 out.radius=a.radius/t.w
 out.y=(a.y+a.radius-t.y)/t.h-out.radius
 out.height=2*out.radius+Math.max(0,a.height-2*a.radius)/t.h
 out.id=a.id
 return out
}
function nearGrain(mesh,plant,maps){
 const m=mesh.material, old=m.onBeforeCompile,key=m.customProgramCacheKey()
 m.customProgramCacheKey=()=>key+'-stand-wood'
 m.onBeforeCompile=function(s,r){
   old.call(this,s,r)
   Object.assign(s.uniforms,{rangeClim:plant,lichenGrain:{value:maps['moss-Diffuse']},lichenBark:{value:maps['oak-Diffuse']}})
   s.vertexShader='varying vec3 lowerBark;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n lowerBark=position;')
   s.fragmentShader='uniform sampler2D lichenGrain,lichenBark; uniform vec3 rangeClim; varying vec3 lowerBark;\n'+
    s.fragmentShader.replace('#include <roughnessmap_fragment>',`
    #include <roughnessmap_fragment>
    float trunk=1.-smoothstep(1.3,4.2,lowerBark.y);
    if(trunk>.0){
     vec2 whorl=vMapUv*vec2(.78,.89)+rangeClim.x*.67;
     vec3 grain=texture2D(lichenBark,whorl).rgb;
     vec3 moss=texture2D(lichenGrain,whorl*.63).rgb;
     float fray=clamp(dot(grain,vec3(2.4,2.1,1.8))-.14,.54,1.46);
     float foot=(1.-smoothstep(.06,1.7,lowerBark.y))*rangeClim.y;
     float spot=smoothstep(.35,.76,foot*.85+.33*fray+1.5*(moss.g-moss.r)+moss.g*.5-.24);
     float age=trunk*rangeClim.z;
     diffuseColor.rgb*=mix(vec3(1.),vec3(fray*(1.-.24*foot)),age);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.39,.50,.23)*(.04+moss.g*.76+.12*grain.g),spot*trunk*.64);
     roughnessFactor=clamp(roughnessFactor+.065*spot-.135*foot,.52,.99);
    }`)
 }
}
function createSeat(tree,crown,assets,type,quality,profile,shadows){
 const specimen=quality==='specimen'
 const group=new T.Group(), wood=copyMesh(crown.wood),leaf=copyMesh(crown.leaf)
 const weight={value:1},climate={value:new T.Vector3()}
 const rig=createResponse(tree,{shared:true,maxHeight:[3.38,3.39,3.78,3.15][type]})
 rig.bindWood(wood)
 rig.bindLeaves(leaf,crown.sources?crown:{})
 rig.prepare()
 const skin=specimen && assets.skins?.[type]
   ?setBark(wood,assets.skins[type],profile,{sharedScan:true}):null
 if(!specimen)nearGrain(wood,climate,assets.maps)
 let feet=null
 const pull={value:new T.Vector2()}
 for(const mesh of [wood,leaf]){
    nearFade(mesh,weight,specimen && type===2 && mesh===leaf)
    if(specimen||quality==='ultra')for(const m of [mesh.material,mesh.customDepthMaterial,mesh.customDistanceMaterial])
       followGap(m,tree.recipe.height,'uniform',pull)
 }
 group.add(wood,leaf)
 const local=shadows?.attach(group,wood,leaf)
 group.visible=false;group.matrixAutoUpdate=false
 const actors=[],cache=Array.from({length:4},()=>({}))
 let resident=null, live=false, responsive=true
 const tris=(wood.geometry.index.count+leaf.geometry.index.count)/3
 const slot={
  group,wood,leaf,rig,tris,weight,climate,pull,skin,
  get resident(){return resident},
  bindGround(ground){
    feet?.dispose()
    const binding=feet=ground.bind(wood)
    return ()=>{
      if(binding===feet){feet.dispose();feet=null}
    }
  },
  set(a,light){
    if(resident===a)return
    if(live){rig.reset();live=false}
    if(resident)resident.slot=null
    resident=a
    group.visible=!!a
    if(!a)return
    const t=a.plant
    if(t.gap)pull.value.copy(t.gap)
    feet?.set(t)
    a.slot=slot
    group.matrix.copy(t.matrix)
    group.matrixWorldNeedsUpdate=true
    const humid=Math.min(1,Math.max(.15,light.moisture+.19*Math.sin(.51*t.x+.62*t.z)))
    climate.value.set(t.angle,humid,[.24,.39,.66,.97][type])
    skin?.setMoisture(.53+.72*(humid-.61))
    leaf.material.color.copy(t.tintRGB)
    wood.material.color.copy(t.tintRGB).multiplyScalar([.87,.58,.94,1.03][type])
  },
  advance(a,dt,players,settings,nearShadows,busy){
    const t=a.plant
    const was=weight.value
    weight.value=specimen?Math.round(Math.fround(a.weight)*16384)/16384:a.weight
    const detailShadow=local && (settings.fullShadow===undefined?busy:!settings.fullShadow)
    const shadowChanged=wood.castShadow!==(nearShadows && !detailShadow) ||
        (local && local.base.visible!==!!(nearShadows && detailShadow))
    wood.castShadow=nearShadows && !detailShadow
    leaf.castShadow=wood.castShadow
    if(local){
       local.base.visible=nearShadows && detailShadow
       local.blades.visible=local.base.visible && settings.foliage
    }
    leaf.visible=settings.foliage
    if(skin){
      skin.controls.hwRelief.value=settings.relief==='flat'?0:1
      skin.controls.hwDebug.value=Math.max(0,['full','height','uv','normal','shadowing','horizon'].indexOf(settings.relief))
    }
    const motion=!!settings.motion && settings.woodland && (settings.range || dt===0)
    const changed=motion!==responsive
    responsive=motion
    if(!motion && live){rig.reset();live=false}
    const radius=Math.max(5.8*t.w,t.reach??0)+.67
    if(motion && dt>0 && (live || players.length)){
      let n=0
      for(const player of players){
        if(n===4)break
        if((player.x-t.x)**2+(player.z-t.z)**2<=radius**2){
          actors[n]=localBody(cache[n],player,t)
          n++
        }
      }
      actors.length=n
      if(n || live){
        const s=rig.update(dt,actors)
        live=!!(s.active || n || s.actors)
      }
    }
    return changed || shadowChanged || was!==weight.value || (live && rig.status.changed)
  },
  dispose(){
    group.removeFromParent()
    feet?.dispose();skin?.dispose()
    rig.dispose();disposeCopy(wood);disposeCopy(leaf)
  }
 }
 return slot
}

// The lower crown can project beyond the centre of a trunk. Sample it
// coarsely for prioritisation only. Narrow-phase contact uses all joints.
function touchPoints(tree){
 const f=tree.children[1].geometry.leafFrames, list=[]
 for(let i=0;i<f.length;i+=11){
   if(f[i+2]>3.5)continue
   const x=f[i+1],z=f[i+3]
   if(list.every(p=>(p[0]-x)**2+(p[1]-z)**2>.32)){
     list.push([x,z])
     if(list.length===72)break
   }
 }
 return list
}
// One compact rest-space cloud per species. Under pressure an overhead
// spray should never displace a branch the player is actually touching.
function probeCloud(rig){
 const cells=new Set(),positions=[]
 let radius=0
 for(const {x,y,z} of rig.reachablePoints()){
   const key=Math.round(x*16)+1024*Math.round(z*16)+1048576*Math.round(y*16)
   if(cells.has(key))continue
   cells.add(key)
   positions.push(x,y,z)
   radius=Math.max(radius,Math.hypot(x,z))
 }
 return {positions:new Float32Array(positions),radius}
}

export function residentLibrary(stand,assets,quality){
 const balanced=quality==='balanced'
 const capacity=balanced?3:4,perType=capacity
 const records=stand.slice(0,4).map((tree,type)=>{
   const atlas=[assets.birch,assets.beech,null,assets.atlas][type]
   const profile=optionsFor(tree.recipe.seed,tree.recipe.species,standRecipe(type,quality).heartwood)
   const crown=quality==='specimen'
     ?specimenCrown(tree,profile,atlas)
     :quality==='ultra'
     ?specimenCrown(tree,profile,atlas,{quality,stand:true})
     :type===2?spruce(tree):createCrown(tree,{atlas,quality,stand:true})
   const shadows=quality==='specimen'?prepareShadows(crown):null
   const seats=Array.from({length:perType},()=>createSeat(tree,crown,assets,type,quality,profile,shadows))
   const probes=quality==='specimen'?probeCloud(seats[0].rig):null
   return {type,crown,seats,touch:probes?[]:touchPoints(tree),probes,tree,shadows}
 })
 return {records,capacity,perType,dispose(){
   for(const r of records){
     for(const slot of [...r.seats].reverse())slot.dispose()
     r.shadows?.dispose()
     r.crown.dispose()
   }
 }}
}
export function createRange({layout,stand,library,quality,assets,ground=null}){
 const {records,capacity,perType}=library,group=new T.Group()
 const specimen=quality==='specimen'
 if(specimen||quality==='ultra')lightGaps(layout.trees,stand)
 if(specimen&&assets.skins&&!ground)throw Error('Missing woodland surface')
 const bindings=[]
 const weights=layout.plots.map(row=>new Float32Array(row.length))
 group.name='Near woodland'
 for(const {type,touch,seats,probes}of records){
   for(const slot of seats){
     slot.set(null)
     if(ground)bindings.push(slot.bindGround(ground))
     group.add(slot.group)
   }
   for(const [index,t] of layout.plots[type].entries()){
      const c=Math.cos(t.angle),s=Math.sin(t.angle)
      t.type=type;t.c=c;t.s=s;t.index=index
      t.matrix=new T.Matrix4().makeRotationY(t.angle).scale(new T.Vector3(t.w,t.h,t.w)).setPosition(t.x,t.y,t.z)
      const m=t.tint*(type===0?.89:.82)
      t.tintRGB=new T.Color(m*(1+.11*Math.cos(t.angle*2)),m,m*(.87+.16*s))
      if(probes){
        t.probes=probes.positions
        t.reach=probes.radius*t.w
        continue
      }
      t.touch=new Float32Array(touch.length*2)
      for(let j=0;j<touch.length;j++){
        const [u,v]=touch[j]
        t.touch[2*j]=t.x+t.w*(u*c+v*s)
        t.touch[2*j+1]=t.z+t.w*(v*c-u*s)
      }
   }
 }
 const view=proximity(layout.trees,{capacity,perType,fadeSlots:1,radius:quality==='balanced'?6.9:8.1})
 const footing=specimen?null:createFooting({layout,stand,quality,maps:assets.maps})
 if(footing)group.add(footing.group)
 const state={residents:0,animated:false,contact:0,flex:0,angle:0,dirty:false,triangles:0,nearest:null,changes:0,peak:0,ask:capacity}
 const prior=[]
 let enabled=true,first=true
 function update(camera,dt,players,settings,limit=capacity){
   const b=!!(settings.range && settings.woodland)
   const {x,z}=players[0]??camera.position
   const jump=first, toggled=enabled!==b
   enabled=b;first=false
   group.visible=enabled
   const active=view.update(x,z,dt,limit,jump,players[0],specimen?layout.surface(x,z):0)
   const stats=view.stats
   let dirty=jump||toggled, moving=false, triangles=0, contacts=0, angle=0, flex=0
   for(const slot of prior){
     const a=slot.resident
     if(!a)continue
     const {plant:p}=a
     if(!active.includes(a)){
       weights[a.type][p.index]=0
       slot.set(null)
       dirty=true
     }
   }
   prior.length=0
   for(const a of active){
     const {plant:p,type}=a
     if(!a.slot){
       const slot=records[type].seats.find(s=>!s.resident)
       if(!slot)throw Error('Exceeded the resident tree budget')
       slot.set(a,layout.site)
       state.changes++
       dirty=true
     }
     const slot=a.slot
     prior.push(slot)
     weights[type][p.index]=enabled?Math.fround(a.weight):0
     const liveShadow=enabled && a.distance< (quality==='balanced'?3.75:5.7) && (limit>=capacity-1 || a.distance<3.15)
     if(slot.advance(a,dt,players,settings,liveShadow,limit<capacity))dirty=true
     const status=slot.rig.status
     if(status.active)moving=true
     angle=Math.max(angle,status.angle)
     contacts+=status.contacts
     flex+=status.deflected
     triangles+=slot.tris
   }
   footing?.update(active,enabled && settings.site)
   state.full=enabled?active.reduce((count,a)=>count+Number(a.weight===1),0):0
   state.dirty=dirty
   state.residents=enabled?active.length:0
   state.peak=Math.max(state.peak,state.residents)
   state.animated=stats.moving || moving
   state.contact=enabled?contacts:0
   state.flex=enabled?flex:0
   state.angle=enabled?angle:0
   state.nearest=stats.nearest
   state.triangles=enabled?triangles+(footing?.stats.triangles??0):0
   state.ask=limit
   return state
 }
 function reset(){
    for(const slot of prior){
      const a=slot.resident
      if(!a)continue
      weights[a.type][a.plant.index]=0
      slot.set(null)
    }
    prior.length=0
    view.reset()
    first=true
 }
 return {group,state,view,library,weights,update,footing,ground,reset,
   dispose(){
     reset()
     for(const unbind of bindings)unbind()
     ground?.dispose()
     footing?.dispose()
     group.removeFromParent()
     group.clear()
   }}
}
