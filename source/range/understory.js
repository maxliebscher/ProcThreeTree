import { Vector4 } from 'three'
import {createMaps} from '../src/maps.js'

// Derive the distant 2 x 2 card sheet from the four branching sprays in
// each close material. Small gaps and fine veins then survive approach.
export function cardAtlas(atlas){
 const tile=atlas.albedo.image.width/4, n=tile*2
 const out={tree:true}
 for(const channel of ['albedo','normal','orm']){
   const source=atlas[channel].image.data
   const dest=out[channel]=new Uint8Array(4*n*n)
   for(let j=0;j<4;j++)for(let row=0;row<tile;row++){
     const a=((tile*3+row)*tile*4+j*tile)*4
     const b=(((j>>1)*tile+row)*n+(j%2)*tile)*4
     dest.set(source.subarray(a,a+4*tile),b)
   }
 }
 return createMaps(out,n,'leaf')
}
// Bushes keep their instanced draw calls. Thin stems yield locally to
// the swept player path; the transition is rooted at the planting point.
export function shrubContact(){
 const head={value:new Vector4()},tail={value:new Vector4()}
 let gain=0
 function bind(root){
   root.traverse(o=>{
     const m=o.material
     if(!m)return
     const before=m.onBeforeCompile,key=m.customProgramCacheKey()
     m.customProgramCacheKey=()=>key+'-corylus'
     m.onBeforeCompile=function(s,r){
       before.call(this,s,r)
       Object.assign(s.uniforms,{bushHead:head,bushTail:tail})
       s.vertexShader='uniform vec4 bushHead,bushTail;\n'+s.vertexShader.replace('#include <project_vertex>',`
          if (bushHead.w>0.) {
            vec3 centre=instanceMatrix[3].xyz;
            vec3 place=(instanceMatrix*vec4(transformed,1.)).xyz;
            vec2 flatGap=place.xz-bushHead.xz;
            float k=clamp(dot(flatGap,bushTail.xz)/max(.0001,dot(bushTail.xz,bushTail.xz)),0.,1.);
            vec3 gap=place-(bushHead.xyz+k*bushTail.xyz);
            float contact=1.-smoothstep(.18,.95,length(gap.xz));
            float tip=smoothstep(.02,.74,place.y-centre.y);
            float lift=1.-smoothstep(1.63,2.38,gap.y);
            vec2 direction=normalize(gap.xz-.21*bushTail.xz+vec2(.0003,.0004));
            vec2 motion=direction*contact*lift*tip*bushHead.w;
            transformed.x+=dot(motion,instanceMatrix[0].xz)/max(.005,dot(instanceMatrix[0].xz,instanceMatrix[0].xz));
            transformed.z+=dot(motion,instanceMatrix[2].xz)/max(.005,dot(instanceMatrix[2].xz,instanceMatrix[2].xz));
            transformed.y-=.21*contact*tip*lift*bushHead.w;
          }
          #include <project_vertex>`)
     }
   })
 }
 function update(dt,actor,enabled){
   const h=head.value,w=tail.value
   if(!enabled){
     if(dt===0 && actor){h.w=0;return false}
     gain=h.w=0;w.set(0,0,0,0)
     return false
   }
   if(actor){
     if(!gain || (actor.x-h.x)**2+(actor.z-h.z)**2>2)h.set(actor.x,actor.y,actor.z,0)
     const k=Math.exp(-14*dt)
     w.set((w.x+h.x-actor.x)*k,(w.y+h.y-actor.y)*k,(w.z+h.z-actor.z)*k,0)
     gain=1-(1-gain)*Math.exp(-dt*38)
     if(gain>.995)gain=1
     h.set(actor.x,actor.y,actor.z,gain*.62)
   }else{
     gain*=Math.exp(-dt*10)
     if(gain<.003)gain=0
     h.w=gain*.62
   }
   return gain>0 && (gain<1 || w.lengthSq()>.00001)
 }
 return {bind,update}
}
