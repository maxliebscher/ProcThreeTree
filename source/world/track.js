import * as T from 'three'
import {trails} from '../range/trail.js'

// Stamp a narrow path through the undergrowth. Source positions on the
// trees stay put. Geometry and albedo read the very same footprint.
export function footpath(layout,range,solid){
 const guide=trails({layout,range,solid})
 const n=512
 const mask=new Uint8Array(n*n).fill(255)
 const scale=n/48
 const smooth=T.MathUtils.smoothstep
 function stamp(cx,cz,r,fall=1){
    const u=(cx+24)*scale-.5,v=(cz+24)*scale-.5
    const l=r*scale
    const minX=Math.max(0,Math.floor(u-l)), minY=Math.max(0,Math.floor(v-l))
    const maxX=Math.min(n-1,Math.ceil(u+l)), maxY=Math.min(n-1,Math.ceil(v+l))
    for(let j=minY;j<=maxY;j++)for(let i=minX;i<=maxX;i++){
       const z=(v-j)/l, x=(u-i)/l, d=Math.sqrt(x*x+z*z)
       const i0=j*n+i
       mask[i0]=Math.min(mask[i0],Math.round(255*(1-fall+fall*smooth(d,.23,1))))
    }
 }
 const samples=guide.walk.positions
 for(let k=0;k<samples.length;k+=2){
    const t=k/(samples.length-1)
    const p=samples[k]
    stamp(p.x,p.z,.96+.16*Math.sin(16*t)+.079*Math.sin(57*t),.96*smooth(t,0,.059)*(1-smooth(t,.91,1)))
 }
 for(const tree of layout.trees)stamp(tree.x,tree.z,tree.w*1.54)
 function value(x,z){
   const i=Math.floor((x+24)*scale),j=Math.floor((z+24)*scale)
   if(i<0||j<0||i>=n||j>=n)return 1
   return mask[j*n+i]/255
 }
 for(const p of layout.undergrowth){
    let weight=1
    for(let k=0;k<samples.length;k+=9){
       const d=(samples[k].x-p.x)**2+(samples[k].z-p.z)**2
       weight=Math.min(weight,smooth(d,.85,6.1))
    }
    const w=.18+.82*weight
    p.h*=w;p.w*=w
 }
 for(const fern of layout.ferns){
   const w=.27+.73*value(fern.x,fern.z)
   fern.h*=w;fern.w*=w
 }
 for(const rock of layout.rocks){
   const w=.28+.72*value(rock.x,rock.z)
   rock.h*=w;rock.w*=w
 }
 const tex=new T.DataTexture(mask,n,n,T.RedFormat)
 tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.generateMipmaps=true
 tex.needsUpdate=true
 layout.pathWeight=value
 layout.track=tex
 return guide
}

export function clipGrass(mesh,layout){
 const a=mesh.geometry.attributes
 const p=a.position,root=a.meadowRoot
 let old=Infinity,w=1
 for(let j=0;j<p.count;j++){
   const x=root.getX(j),z=root.getZ(j)
   if(Math.abs(x)>23.8 || Math.abs(z)>23.8)continue
   if(x!==old){
     old=x
     const f=layout.pathWeight(x,z)
     w=f>.99?1:T.MathUtils.smoothstep(f+.08*Math.sin(147*x+129*z),.16,.85)
   }
   if(w<1)p.setXYZ(j,x+(p.getX(j)-x)*w,root.getY(j)+(p.getY(j)-root.getY(j))*w,z+(p.getZ(j)-z)*w)
 }
}
