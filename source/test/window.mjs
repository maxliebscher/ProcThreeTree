import {strict as assert} from 'node:assert'
import {writeFileSync as write} from 'node:fs'
import {standRecipe} from '../range/specimens.js'
import {layoutFor} from '../world/layout.js'
import {seatTrees} from '../world/terrain.js'
import {standCollision} from '../range/solid.js'
import {residentLibrary,createRange} from '../range/pool.js'
import {trails,stops} from '../range/trail.js'
import {createSpecimen} from '../prime/create.js'
import * as T from 'three'
const mode=process.argv.includes('--specimen')?'specimen':process.argv.includes('--ultra')?'ultra':null
const stand=[0,1,2,3].map(i=>createSpecimen({...standRecipe(i,mode??'high'),resolution:256,barkResolution:256}))
const assets={maps:{},atlas:stand[3].maps.leaf,birch:stand[0].maps.leaf,beech:stand[1].maps.leaf}
const results=[]
for(const quality of (mode?[mode]:['high','balanced'])){
 const library=residentLibrary(stand,assets,quality)
 for(const name of ['walk','edge','bank','grove']){
  const layout=layoutFor(name);seatTrees(layout,stand)
  const solid=standCollision(layout,stand)
  const range=createRange({layout,stand,library,quality,assets})
  const camera=new T.PerspectiveCamera()
  const guide=trails({layout,range,solid})
  if(name==='walk'){
    const {positions,length}=guide.walk
    const heights=positions.map(p=>p.y)
    assert.ok(length>35 && length<55,'The four trees should fit a short walking tour')
    assert.ok(Math.max(...heights)-Math.min(...heights)>4,'Ridge above the hollow')
    for(let i=0;i<positions.length;i++){
      const p=positions[i], prior=positions[i-1]
      const eye=p.y-layout.surface(p.x,p.z)
      assert.ok(eye>1.45 && eye<1.78,'Walking camera stays above the rendered ground')
      if(prior)assert.ok(Math.abs(p.y-prior.y)<0.6*p.distanceTo(prior)+.001,'No abrupt vertical step')
    }
  }
  const {view}=range
  let eligible=0,peak=0,worst=0,blocked=0,misses=[]
  const settings={range:true,woodland:true,motion:true,site:true,foliage:true}
  for(const [id,t] of layout.trees.entries()){
    const show=view.update(t.x,t.z,0,library.capacity,true)
    if(show.some(a=>a.id===id&&a.weight>.999))eligible++
    else misses.push(id)
    assert.ok(show.length<=view.maximum)
    peak=Math.max(peak,show.length)
    const hit=solid.constrain(t.x-2,t.z,t.x+2,t.z,{height:1.82,radius:.31})
    if(hit.blocked)blocked++
  }
  assert.equal(eligible,layout.trees.length)
  assert.equal(blocked,layout.trees.length)
  range.reset()
  const routes=[]
  for(const [index,route] of [guide.walk,...stops.map(i=>guide.cross(i))].entries()){
   const speeds=index===0?[1.86,5.5]:[1.82]
   for(const v of speeds){
    const hits=new Set(),moved=new Set(),kinds=new Set(),warm=new Set()
    let maximum=0, minD=99, peakFlex=0,peakSim=0,first=true,settle=0
    const timings=[]
    range.reset()
    let last=null
    for(let d=0;d<route.length;d+=v/60){
      const {p,actor}=route.at(d)
      camera.position.copy(p)
      if(last)worst=Math.max(worst,last.distanceTo(p))
      last=p.clone()
      const start=performance.now()
      const b=range.update(camera,1/60,[actor],settings)
      timings.push(performance.now()-start)
      maximum=Math.max(maximum,b.residents)
      peakFlex=Math.max(peakFlex,b.flex)
      assert.ok(b.residents<=view.maximum)
      const unique=new Set()
      let sim=0
      for(const a of view.active){
        assert.ok(!unique.has(a.slot));unique.add(a.slot)
        assert.equal(a.slot.resident,a)
        assert.ok(a.weight>=0 && a.weight<=1)
        assert.ok(Math.abs(range.weights[a.type][a.plant.index]-a.weight)<1e-6)
        const s=a.slot.rig.status
        warm.add(a.id)
        if(s.deflected){sim++;moved.add(a.id);kinds.add(a.type)}
        if(s.contacts)hits.add(a.id)
        assert.ok(Number.isFinite(s.angle))
      }
      peakSim=Math.max(peakSim,sim)
      assert.equal(range.weights.reduce((n,row)=>n+row.filter(q=>q>0).length,0),view.active.filter(a=>a.weight>0).length)
    }
    let b
    do { b=range.update(camera,1/60,[],settings);settle++ } while(b.animated && settle<240)
    assert.ok(!b.animated && b.flex===0)
    timings.sort((a,b)=>a-b)
    const indexOf=f=>Math.round(timings.length*f)
    const r={ids:route.ids,v,length:+route.length.toFixed(2),maximum,peakFlex,peakSim,moved:[...moved],kinds:[...kinds],warm:[...warm],hits:[...hits],settle,p50:+timings[indexOf(.5)].toFixed(4),p95:+timings[indexOf(.95)].toFixed(4)}
    for(const id of route.ids){assert.ok(hits.has(id),'missed contact '+id);assert.ok(moved.has(id),'no deflection '+id)}
    routes.push(r)
   }
  }
  const sample={name,quality,eligible,blocked,misses,worst,capacity:library.capacity,peak,routes}
  console.log(name,quality,eligible,blocked,worst,routes.map(r=>[r.moved.join('-'),r.peakFlex,r.maximum,r.p95]))
  results.push(sample);write(mode==='specimen'?'qa/coverage-specimen.json':'qa/coverage.json',JSON.stringify(results,null,2))
  range.dispose()
 }
 library.dispose()
}
for(const t of stand)t.dispose()
