import { treeSpecies } from '../world/layout.js'
import { rules } from '../src/rules.js'
import { recipeFor, stagedRecipe } from '../prime/create.js'

// Each species has its own persistent wood and source attachment IDs.
// Nearby and distant draws start with the same seed, transform and branches.
export function standRecipe(type,quality='high') {
 const species=treeSpecies[type] ?? 'Common Hazel'
 const seed=918 + type*94
 if(type===4)return {species,seed,resolution:256,barkResolution:256,leafSize:.156}
 const dimension=quality==='balanced'?512:1024
 const input=quality==='specimen'
   ? stagedRecipe(recipeFor(species,seed,{grade:'ultra',age:.83,character:.84,scars:true,roots:.9}))
   : {species,seed,resolution:type===2?dimension:256,barkResolution:dimension}
 const {height}=rules(input)
 const branch=(id,angle,y,reach,drop,curl)=>{
   const c=Math.cos(angle),s=Math.sin(angle)
   const points=Array.from({length:8},(_,j)=>{
     const t=(j+1)/8
     const x=reach*t, z=(.17*Math.sin(5.1*t)+.21*Math.sin(t*7.9)*t+.26*t*t)*curl
     const rise=(type===2?.07:.32)*Math.sin(t*5.2)+.18*t*t*t - drop*t
     return [(c*x+s*z)/height,rise/height,(c*z-s*x)/height]
   })
   return {id,t:y/height,points,width:id===1?.71:.59,shoots:id===1?8:6,
      reach:type===2?.39:.49,foliage:.81,variation:49+type*31+id}
 }
 // Use low side branches whose tips can actually be touched, not an
 // identical horizontal row. The conifer already has a natural lower skirt.
 const branches=[branch(1,[-.93,-1.62,-.69,-1.1][type],[1.94,1.97,1.76,1.93][type],
                        [2.78,3.54,2.4,3.35][type],[.19,.25,.18,.27][type],type%2===0?1:-1)]
 if(type!==2)branches.push(branch(2,[1.68,1.19,1.88,2.18][type],[2.32,2.53,1.71,2.14][type],
                             [2.05,2.9,1.4,2.62][type],.43,-.83))
 if(type===2)input.detail='closeup'
 input.branchSketch={branches}
 if(quality==='ultra')input.heartwood={forest:true,skin:false,age:.84,character:.87}
 return input
}
