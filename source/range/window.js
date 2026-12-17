// A proximity budget follows the body on the ground, independent of camera
// direction. Rank the nearest reachable point of the trunk or its low branches.
// No unbounded sort, no allocated waiting queue and no per-frame tree generation.
function capsuleDistanceSquared(p,x,z,actor,ground,dist){
 const r=actor?.radius??.31, lo=(actor?.y??ground)+r, hi=lo+Math.max(0,(actor?.height??1.82)-2*r)
 const dx=x-p.x,dz=z-p.z, u=(dx*p.c-dz*p.s)/p.w,v=(dx*p.s+dz*p.c)/p.w
 const w=p.w*p.w, points=p.probes
 for(let j=0;j<points.length;j+=3){
    const ax=u-points[j],az=v-points[j+2]
    const d=w*(ax*ax+az*az)
    if(d>=dist)continue
    const y=p.y+p.h*points[j+1]
    const dy=y<lo?lo-y:y>hi?y-hi:0
    dist=Math.min(dist,d+dy*dy)
 }
 return dist
}

export function proximity(plants, {capacity=4, fadeSlots=1, perType=4, radius=8, contactRadius=3.45}={}){
 if (![capacity,fadeSlots,perType].every(Number.isInteger) || capacity < 1 || fadeSlots<0 ||
  capacity+fadeSlots>6 || perType<1 || !(radius>contactRadius && contactRadius>0))throw RangeError('Invalid range budget')
 const maximum=capacity+fadeSlots
 const cells=new Map(),cell=10
 function bucket(i,j,create){
    let row=cells.get(j)
    if(!row && create)cells.set(j,row=new Map())
    if(!row)return
    let list=row.get(i)
    if(!list && create)row.set(i,list=[])
    return list
 }
 let reach=radius
 const all=plants.map((plant,id)=>{
    const item={id,plant,type:plant.type,weight:0,target:0,held:false,rank:0,distance:Infinity,bodyDistance:Infinity,slot:null,seen:0,selected:0}
    bucket(Math.floor(plant.x/cell),Math.floor(plant.z/cell),true).push(item)
    reach=Math.max(reach,radius+Math.min(3.2,plant.w*1.65),(plant.reach??0)+1.6)
    return item
 })
 const active=[],candidates=[],byType=new Int32Array(4),chosen=new Int32Array(4)
 let tick=0,x=NaN,z=NaN,lastCap=0
 const stats={visited:0,entered:0,left:0,moving:false,nearest:null}
 function reset(){
   for(const a of active){a.weight=a.target=0;a.held=false}
   active.length=0
   x=z=NaN
   lastCap=0
 }
 const clamp=v=>Math.min(1,Math.max(0,v))
 function update(px,pz,dt,limit=capacity,force=false,actor,ground=0){
   if(!Number.isFinite(px+pz+dt)||dt<0)throw RangeError('Expected finite position and time step')
   const dx=px-x,dz=pz-z,motion=dx*dx+dz*dz
   const warp=force || !Number.isFinite(x) || motion>9
   if(motion<1e-10 && !force && !stats.moving && lastCap===limit)return active
   if(warp)reset()
   x=px;z=pz;lastCap=limit
   const budget=Math.min(capacity,Math.max(0,limit))
   tick++
   candidates.length=0
   stats.moving=false;stats.visited=0;stats.nearest=null
   for(let j=Math.floor((z-reach)/cell);j<=Math.floor((z+reach)/cell);j++)
    for(let i=Math.floor((x-reach)/cell);i<=Math.floor((x+reach)/cell);i++){
      const group=bucket(i,j,false)
      if(!group)continue
      for(const a of group){
       stats.visited++
       const p=a.plant,d=Math.hypot(x-p.x,z-p.z)
       a.distance=d
       if(!stats.nearest || d<stats.nearest.distance)stats.nearest=a
       const edge=Math.min(3.2,Math.max(0,p.w-.66)*2.1)
       if(d>=radius+edge && !(p.probes && d<p.reach+1.6))continue
       const q=clamp((radius+edge-d)/(radius-contactRadius))
       // The preview band is deliberately wider than the full detail zone.
       // A little residency bias prevents churn between equidistant trunks.
       a.seen=tick
       a.goal=q*q*(3-2*q)
       a.rank=d-.44*edge-(a.held?.65:0)
       const touch=p.touch
       let nearest=d*d
       if(p.probes && d<p.reach+1.6){
          nearest=capsuleDistanceSquared(p,x,z,actor,ground,nearest)
       }else if(touch && d<6.9){
         for(let j=0;j<touch.length;j+=2){
            const u=touch[j]-x,v=touch[j+1]-z
            nearest=Math.min(nearest,u*u+v*v)
         }
       }
       a.bodyDistance=Math.sqrt(nearest)
       if(a.bodyDistance<1.6){
          const u=clamp((1.6-a.bodyDistance)/.78)
          a.goal=Math.max(a.goal,u*u*(3-2*u))
          a.rank-=u*2.7
          if(p.probes && a.bodyDistance<1.02){
            // Within reach, rank by real clearance with a small hysteresis.
            a.rank=-4+a.bodyDistance-(a.held?.046:0)
            a.goal=1
          }
       }
       if(a.goal<=0)continue
       let k=candidates.length
       while(k && (candidates[k-1].rank>a.rank || (candidates[k-1].rank===a.rank && candidates[k-1].id>a.id))){
        candidates[k]=candidates[k-1];k--
       }
       candidates[k]=a
      }
    }
   chosen.fill(0)
   let n=0
   for(const a of candidates){
     // At the minimum budget two intertwined branches can both be in
     // contact. Borrow the spare transition place only for the overlap.
     const overlap=budget===1 && n===1 && fadeSlots>0 && a.plant.probes && a.bodyDistance<.66
     if(n>=budget && !overlap)break
     if(chosen[a.type]>=perType)continue
     a.selected=tick
     chosen[a.type]++;n++
   }
   const step=warp ? 1:Math.min(1,dt*4.8)
   byType.fill(0)
   for(let k=active.length-1;k>=0;k--){
     const a=active[k]
     if(a.selected!==tick){
       a.held=false
       a.weight=Math.max(0,a.weight-step)
       if(a.weight<=1e-5){
         active.splice(k,1)
         stats.left++
         continue
       }
       stats.moving=true
     }
     byType[a.type]++
   }
   for(const a of candidates){
     if(a.selected!==tick)continue
     if(!active.includes(a)){
       const room=a.plant.probes && budget===1 ? 1+fadeSlots : maximum
       if(byType[a.type]>=perType || active.length>=room){
         // Never let a fading tree block a new physical contact.
         let idx=-1
         for(let i=0;i<active.length;i++){
          const b=active[i]
          if(b.selected===tick || (byType[a.type]>=perType && a.type!==b.type)) continue
          if(idx<0||b.weight<active[idx].weight)idx=i
         }
         if(idx<0 || (a.bodyDistance>1.5 && active[idx].weight>.15)){stats.moving=true;continue}
         const old=active[idx]
         byType[old.type]--
         old.weight=0;old.held=false
         active.splice(idx,1)
         stats.left++
       }
       active.push(a)
       byType[a.type]++
       stats.entered++
     }
     a.held=true
     a.target=a.goal
     if(a.bodyDistance<.9 || Math.abs(a.goal-a.weight)<=step)a.weight=a.goal
     else{a.weight+=Math.sign(a.goal-a.weight)*step;stats.moving=true}
   }
   return active
 }
 return {all,active,update,stats,reset,capacity,maximum}
}
