import { strict as assert } from 'node:assert'
import { writeFileSync } from 'node:fs'
import {standRecipe} from '../range/specimens.js'
import {layoutFor} from '../world/layout.js'
import {seatTrees} from '../world/terrain.js'
import {standCollision} from '../range/solid.js'
import {residentLibrary,createRange} from '../range/pool.js'
import {trails} from '../range/trail.js'
import {createSpecimen} from '../prime/create.js'
import { PerspectiveCamera } from 'three'
const [name='passages', quality='high',list='edge,bank,grove',cap,first='0',last='431']=process.argv.slice(2)
const stand=[0,1,2,3].map(i=>createSpecimen({...standRecipe(i,quality),resolution:256,barkResolution:256}))
const assets={maps:{},atlas:stand[3].maps.leaf,birch:stand[0].maps.leaf,beech:stand[1].maps.leaf}
const results=[]
const library=residentLibrary(stand,assets,quality)
for(const nameSite of list.split(',')){
 const layout=layoutFor(nameSite);seatTrees(layout,stand)
 const solid=standCollision(layout,stand), range=createRange({layout,stand,library,quality,assets})
 const camera=new PerspectiveCamera()
 const guide=trails({layout,range,solid})
 const settings={range:true,woodland:true,motion:true,site:true,foliage:true}
 const report={nameSite,quality,limit:cap?Number(cap):library.capacity,selected:[],flexed:[],miss:[],byType:[0,0,0,0],overlaps:0,peak:0,inContactAtFull:0}
 for(let id=+first;id<Math.min(+last,layout.trees.length);id++){
    const t=layout.trees[id],route=guide.cross(id)
    range.reset()
    let selected=false,full=false,pressed=false,bent=false,peak=0,combined=false,overlap=false
    // Visit each individual path at 30 Hz and sprint speed. Inspect the
    // chosen instance, excluding contacts with a neighbour along the way.
    for(let i=0;i<=Math.ceil(route.length*30/5.5);i++){
      const {p,actor}=route.at(i*5.5/30)
      camera.position.copy(p)
      range.update(camera,1/30,[actor],settings,report.limit)
      report.peak=Math.max(report.peak,range.view.active.length)
      if(range.view.active.filter(a=>a.held).length>report.limit)overlap=true
      const a=range.view.all[id]
      if(!a.slot || !a.held)continue
      selected=true;full=full||a.weight>.99
      const st=a.slot.rig.status
      if(st.contacts>0)pressed=true
      if(st.deflected>0)bent=true
      peak=Math.max(peak,st.angle)
      if(a.weight===1 && st.contacts>0 && st.deflected>0){combined=true;break}
    }
    if(combined)report.inContactAtFull++
    if(overlap)report.overlaps++
    if(full)report.selected.push(id)
    if(pressed&&bent){report.flexed.push(id);report.byType[t.type]++}
    else {
      const {selected:tip,r}=guide.aim(id)
      report.miss.push({id,type:t.type,selected,full,pressed,bent,peak,r,height:tip.y-layout.surface(tip.x,tip.z),w:t.w,h:t.h})
    }
 }
 if(quality==='specimen' && report.limit===1)assert.ok(report.peak<=2)
 if(quality==='specimen' && (!cap || report.limit===1 || report.limit===2)){
   assert.equal(report.inContactAtFull,Math.max(0,Math.min(+last,layout.trees.length)-Number(first)),
     'Target tree should bend while at full detail')
 }
 if(!cap){
   assert.equal(report.selected.length,report.flexed.length,'each chosen tree reaches full detail and responds')
   assert.deepEqual(report.miss,[],'the selected tree must respond')
 }
 console.log(nameSite,quality,report.limit,report.selected.length,report.flexed.length,report.byType,'full contact',report.inContactAtFull,'overlaps',report.overlaps,'peak',report.peak,report.miss.slice(0,1))
 results.push(report)
 writeFileSync('qa/'+name+'.json',JSON.stringify(results))
 range.dispose()
}
library.dispose()
for(const x of stand)x.dispose()
