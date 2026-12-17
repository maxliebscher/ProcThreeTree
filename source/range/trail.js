import * as T from 'three'
import {body} from '../walk.js'
const V=T.Vector3, clamp=T.MathUtils.clamp
const {cos,sin,hypot,abs,min,max}=Math
const walkOrder=[4,0,1,3]
// The trail follows the two shoulders of the same heightfield. Keep it
// anchored to the ground across quality levels, even when a cheaper mesh
// picks a different low branch for the individual tree view.
const ridgeTrail = [
  [-15.44,-15.86], [-13.09,-14.78], [-11.01,-13.93], [-10.05,-11.96],
  [-7.51,-9.6], [-4.26,-7.04], [-3.84,-5.18], [-5.66,-3.18],
  [-9.32,-2.36], [-11.17,-2.01], [-12.94,-1.07], [-13.48,1.96],
  [-13.81,5.25], [-14.28,8.38], [-14.29,10.7], [-13.13,12.42],
  [-11.04,13.63], [-8.45,13.48],
]
export const keys=['birch','beech','spruce','oak']
export const stops=[0,1,4,3]
export const names=['Silver birch','European beech','Norway spruce','English oak']
export const latin=['Betula pendula','Fagus sylvatica','Picea abies','Quercus robur']

function samples(rec){
 const a=rec.crown.samples
 if(a?.length) return a.map(s=>s.center)
 const f=rec.tree.children[1].geometry.leafFrames, list=[]
 const q=new T.Quaternion(), p=new V()
 for(let i=0;i<f.length;i+=11){
   if(f[i+2]>3.7)continue
   const c=new V(0,f[i+9]*.47,0).applyQuaternion(q.fromArray(f,i+4)).add(p.fromArray(f,i+1))
   list.push(c)
 }
 return list
}
// The viewpoints and path are built from real attachment positions in
// the same instance matrices the renderer and contact queries use.
export function trails(world){
 const {layout,range,solid}=world
 const {trees,surface}=layout
 const targets=new Map()
 const source=range.library.records.map(samples)
 const reachable=range.library.records.map(r=>r.seats[0].rig.reachablePoints())
 function aim(id){
   if(targets.has(id))return targets.get(id)
   const t=trees[id],p=new V(),mid=new V(t.x,t.y,t.z),selected=mid.clone()
   let best=Infinity
   for(const a of source[t.type]){
     p.copy(a).applyMatrix4(t.matrix)
     const height=p.y-surface(p.x,p.z)
     const r=hypot(p.x-t.x,p.z-t.z)
     // Prefer real tips in front of the chest and at least an arm away
     // from solid wood. Short saplings may have their lowest branch below.
     const e=abs(height-1.42)*2.1+abs(r-1.78)*.19+max(0,.94-r)*4+max(0,height-1.81)*4
     if(e<best){best=e;selected.copy(p)}
   }
   const dx=selected.x-t.x,dz=selected.z-t.z,r=hypot(dx,dz)
   const n=new V(dx||.00001,0,dz).normalize()
   const s=new V(-n.z,0,n.x)
   const point=new V(t.x,0,t.z).addScaledVector(n,max(1.05,r))
   const result={id,t,point,n,s,selected,r}
   targets.set(id,result)
   return result
 }
 function settle(p,extra=.04){
    const c=solid.constrain(p.x,p.z,p.x,p.z,{...body,radius:body.radius+extra})
    p.x=c.x;p.z=c.z
    return p
 }
 function view(id,kind='stand',side=1){
    const {t,point,n,s,selected,r}=aim(id)
    const p=new V(t.x,0,t.z),q=new V(),near=kind==='roots' || kind==='shoot'
    let h=1.6, lens=63
    if(kind==='roots'){
      const detailed=!!t.probes
      const step=detailed?[2.27,2.95,2.62,3.05][t.type]:1.71
      p.addScaledVector(n,step*max(.63,t.w)).addScaledVector(s,(detailed?1.06:.91)*side)
      q.set(t.x,t.y+(detailed?.35:.43),t.z)
      h=detailed?.84:.52;lens=56
    }else if(kind==='shoot'){
      const needle=t.type===2
      p.copy(selected).addScaledVector(n,needle?1.34:.87).addScaledVector(s,side*(needle?-1.27:.44))
      q.copy(selected)
      h=clamp(selected.y-surface(p.x,p.z)+(needle?-.07:.079),.54,2.1)
      lens=needle?45:52
    }else if(kind==='cross'){
      p.copy(point).addScaledVector(s,side*2.35).addScaledVector(n,.18)
      q.copy(point);q.y=surface(q.x,q.z)+1.4
      lens=66
    }else {
      p.addScaledVector(n,max(3.35,r+2.25)).addScaledVector(s,side*2.06)
      q.set(t.x,t.y+2.15,t.z).addScaledVector(n,r*.37)
    }
    settle(p)
    p.y=surface(p.x,p.z)+h
    return {p,q,lens,near}
 }
 // A selected leaf can hang beyond its branch or above the player's
 // shoulder. Guide single-tree passes past the nearest reachable joint.
 // Only sample rest geometry when the user requests a new route.
 function crossing(id){
    const original=aim(id)
    const {t,point}=original
    const test=new V(),best=new V()
    let score=Infinity
    for(const a of reachable[t.type]){
       test.copy(a).applyMatrix4(t.matrix)
       const r=hypot(test.x-t.x,test.z-t.z)
       if(r<.46)continue
       const y=test.y-surface(test.x,test.z)
       const d=hypot(point.x-test.x,point.z-test.z)
       const edge=max(0,.34-y,y-1.42)
       const e=d*.58+edge*4+.08*abs(y-1.15)+max(0,.88-r)*.48
       if(e>=score)continue
       // A neighbour's trunk can occupy the same space as a low shoot.
       // Estimate the actual stand-off using the walking capsule, then
       // prefer another shoot when that trunk would push the path away.
       const x=test.x,z=test.z
       settle(test,.118)
       const cost=e+5*hypot(test.x-x,test.z-z)
       if(cost<score){score=cost;best.copy(test)}
    }
    if(!Number.isFinite(score))return original
    const n=new V(best.x-t.x,0,best.z-t.z).normalize()
    const s=new V(-n.z,0,n.x)
    return {point:best.setY(0),n,s}
 }
 function route(ids,kind='tour'){
   const ridge = kind==='tour' && layout.relief
   const points = ridge ? ridgeTrail.map(([x,z])=>new V(x,0,z)) : []
   const add=(p)=>points.push(p)
   if (!ridge) for(let i=0;i<ids.length;i++){
     const {point,n,s}=kind==='tour'?aim(ids[i]):crossing(ids[i])
     const next=i<ids.length-1 ? aim(ids[i+1]).point:null
     const prev=i>0?aim(ids[i-1]).point:null
     const direction=new V().subVectors(next??point,prev??point)
     const tangent=s.clone()
     if(kind==='tour'){
       direction.normalize()
       if(tangent.dot(direction)<0)tangent.negate()
       tangent.lerp(direction,.29).normalize()
     }else tangent.multiplyScalar(-1)
     const stretch=kind==='tour'?1.27:2.35
     add(point.clone().addScaledVector(tangent,i===0&&kind==='tour'?-4.3:-stretch).addScaledVector(n,.18))
     add(point.clone())
     add(point.clone().addScaledVector(tangent,i===ids.length-1&&kind==='tour'?3.68:stretch).addScaledVector(n,.18))
   }
   const curve=new T.CatmullRomCurve3(points)
   curve.arcLengthDivisions=1024
   const n=Math.ceil(curve.getLength()*22)
   const path=[]
   for(let i=0;i<=n;i++)path.push(settle(curve.getPointAt(i/n),.118))
   // Smooth the heights over a normal stride. Keep the physics anchor at
   // the exact height of the terrain, even when crossing a small stone.
   for(const a of path)a.y=surface(a.x,a.z)
   const lengths=[0]
   const positions=path.map((a,i)=>{
      const p=new V()
      let k=0
      for(let j=-13;j<=13;j++){
        const w=14-abs(j)
        p.addScaledVector(path[clamp(i+j,0,n)],w);k+=w
      }
      p.multiplyScalar(1/k)
      settle(p,.038)
      p.y=max(p.y+1.607,surface(p.x,p.z)+1.35)
      return p
   })
   for(let i=1;i<=n;i++)lengths[i]=lengths[i-1]+max(.00001,positions[i].distanceTo(positions[i-1]))
   const length=lengths[n]
   const pointAt=(s,out)=>{
     let lo=0, hi=n
     while(hi-lo>1){
       const mid=(lo+hi)>>1
       if(lengths[mid]<s)lo=mid
       else hi=mid
     }
     return out.copy(positions[lo]).lerp(positions[hi],(s-lengths[lo])/(lengths[hi]-lengths[lo]))
   }
   const here=new V(),aimed=new V(),before=new V(),ahead=new V()
   function at(distance){
     const u=clamp(distance,0,length)
     pointAt(u,here)
     pointAt(min(length,u+2.22),ahead)
     pointAt(max(0,u-1.17),before)
     aimed.subVectors(ahead,before)
     aimed.y=clamp(aimed.y*.56,-.56,.62)
     aimed.normalize().multiplyScalar(3.4).add(here)
     aimed.y-=kind==='tour'?.175:.242
     return {p:here,q:aimed,actor:{id:'viewer',x:here.x,y:surface(here.x,here.z),z:here.z,...body}}
   }
   return {at,positions,length,ids}
 }
 const walk=route(walkOrder)
 return {aim,view,walk,cross:id=>route([id],'cross'),layout}
}
