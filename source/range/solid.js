import {createForestColliders} from '../src/forest/colliders.js'
import {makeConstraint} from '../motion/collision.js'

// Keep the spatial query independent of draw visibility and the detailed pool.
// Cache the exact circle around the last query. A step crossing its inner edge
// refreshes the neighbours before movement, never after a collision.
export function standCollision(layout,models){
 const instances=layout.trees.map(({x,y,z,angle,h,w,type})=>({x,y,z,yaw:angle,width:w,height:h,depth:w,model:type}))
 const index=createForestColliders({plan:{instances},models},'trunk')
 const hits=[]
 let x=Infinity,z=Infinity,move=null
 const state={segments:index.count,queries:0,resident:0}
 function constrain(ax,az,bx,bz,body){
   const travel=Math.hypot(ax-bx,az-bz)
   const range=body.radius+travel+.68
   if(Math.hypot(x-ax,z-az)+range>3.8){
     x=ax;z=az
     index.query(x,z,Math.max(3.8,range),hits)
     move=hits.length?makeConstraint(hits,layout.surface):null
     state.resident=hits.length
     state.queries++
   }
   return move?move(ax,az,bx,bz,body):{x:bx,z:bz,blocked:false}
 }
 return {index,state,constrain}
}
