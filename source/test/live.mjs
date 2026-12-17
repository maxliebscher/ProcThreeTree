import {inspect,url} from '../browser.mjs'
import {writeFileSync as write, mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const [name='walk',query='q=specimen',runs='B-sprint,A-sprint,B-walk,B-sprint-30',width='1920',origin=url+'forest.html']=process.argv.slice(2)
mkdirSync('qa',{recursive:true})
await inspect(async(page,errors)=>{
 await page.goto(origin+'?qa&'+query,{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>window.study||!document.querySelector('#retry').hidden)
 await page.waitForSelector('#load',{state:'hidden'})
 if(errors.length)throw Error('Failed to warm up')
 const idle=()=>page.waitForFunction(()=>!study.state.frame&&!study.state.busy)
 await idle()
 const data=await page.evaluate(()=>{
   const {stage}=study,{world}=stage
   return {hardware:stage.state.gpu,width:stage.state.width,height:stage.state.height,location:stage.state.location,quality:stage.state.quality,phases:stage.state.phases,capacity:world.range.view.capacity,trees:world.layout.trees.length,colliders:world.solid.state.segments,renderer:{...stage.renderer.info.memory},chrome:navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1],timer:stage.budget.state.available,runs:[]}
 })
 console.log(data.hardware,data.width,data.height,'GPU queries:',data.timer)
 for(const id of runs.split(',')){
   const r=await page.evaluate(async(id)=>{
     const {stage}=study,{world,budget,renderer}=stage
     const [a,scenario,target='60',shadows]=id.split('-')
     stage.settings.fullShadow=shadows?shadows==='full':undefined
     const el=id=>document.getElementById(id)
     const timer=budget.state, stats=world.range.state
     study.choose(-1);study.mode(a==='A')
     const setChoice=(name,value)=>el(name).querySelector('button[value="'+value+'"]').click()
     setChoice('cap',target)
     setChoice('pace',scenario==='walk'?'1.86':'5.5')
     if(el('wind').getAttribute('aria-pressed')!=='true')el('wind').click()
     study.stop()
     const times=[],cpu=[],gpu=[],call=[],triangles=[],count=[],limit=[],flex=[],points=[],metres=[],poses=new Set(),kinds=new Set()
     const full=[],approaches=[],bending=[],touches=new Set(),pending=new Set()
     const usage=()=>({programs:renderer.info.programs.length,...renderer.info.memory})
     const before=usage()
     const cuts=timer.reductions,rises=timer.recoveries
     let prior=timer.samples, entered=stats.changes, last=0
     const draw=stage.draw
     await new Promise(resolve=>{
       stage.draw=(...args)=>{
         const start=performance.now()
         if(last)times.push(start-last)
         last=start
         const state=draw(...args)
         cpu.push(performance.now()-start)
         if(timer.available&&prior!==timer.samples&&timer.gpu>0){prior=timer.samples;gpu.push(timer.gpu)}
         call.push(state.calls);triangles.push(state.triangles)
         count.push(stats.residents);limit.push(stats.ask);flex.push(stats.flex)
         full.push(stats.full)
         if(a==='B'){
           let arrived=0,responding=0
           for(const e of world.range.view.active){
             if(e.slot.rig.status.contacts){
               touches.add(e.id);responding++
               if(e.weight<.99999)pending.add(e.id)
             }
             if(e.weight===1)arrived++
           }
           approaches.push(arrived)
           bending.push(responding)
         }
         if(stats.flex)for(const e of world.range.view.active)if(e.slot.rig.status.deflected){poses.add(e.id);kinds.add(e.type)}
         if(entered!==stats.changes){points.push(cpu.length-1);entered=stats.changes}
         const s=study.state;metres.push(s.step)
         if(!s.running && s.step>=s.length){
            stage.draw=draw
            queueMicrotask(resolve)
         }
         return state
       }
       el('route').click()
     })
     const frames=cpu.length,elapsed=times.reduce((a,b)=>a+b,0)
     const vals=arr=>{const a=arr.slice().sort((x,y)=>x-y);return [.5,.95,.99,1].map(p=>+(a[Math.ceil(p*a.length)-1]??0).toFixed(3))}
     const pack=a=>a.map(v=>+v.toFixed(2))
     const speed=+el('pace').querySelector('[aria-pressed=true]').value
     el('wind').click()
     const switches=times.filter((ms,i)=>points.some(p=>Math.abs(p-i-1)<=1))
     const throughput={atFull:vals(full),framesWithFull:approaches.filter(Boolean).length,
       contacts:[...touches],partialContacts:[...pending],framesWithContact:bending.filter(Boolean).length,
       transitionFrames:switches.length,transitionTime:vals(switches),transitionOver25:switches.filter(ms=>ms>25).length}
     return {id,frames,throughput,elapsed:+elapsed.toFixed(2),metres:+study.state.length.toFixed(2),speed,wind:+el('strength').value,cap:+target,fps:+(1000*(frames-1)/elapsed).toFixed(2),time:vals(times),cpu:vals(cpu),gpu:vals(gpu),samples:gpu.length,calls:vals(call),triangles:vals(triangles),count:vals(count),lowest:Math.min(...limit),flex:vals(flex),positions:[...poses],kinds:[...kinds],before,after:usage(),cuts:timer.reductions-cuts,recovery:timer.recoveries-rises,over25:times.filter(t=>t>25).length,over40:times.filter(t=>t>40).length,changes:points,trace:{times:pack(times),gpu:pack(gpu),cpu:pack(cpu),metres:pack(metres),count,limit,flex,full}}
   },id)
   data.runs.push(r)
   console.log(id, r.frames,r.fps,'gap',r.time,'switch',r.throughput.transitionTime,'partial',r.throughput.partialContacts,'GPU',r.gpu,'CPU',r.cpu,'slow',r.over25,r.over40,'limit',r.lowest,'kinds',r.kinds,'programs',r.before.programs,r.after.programs)
   write('qa/'+name+'.json',JSON.stringify(data))
   assert.ok(r.count[3]<=data.capacity+1)
   if(id.startsWith('A'))assert.equal(r.count[3],0)
   else assert.equal(r.kinds.length,4,'The route must activate all 4 species')
   await idle()
 }
 const n=await page.evaluate(()=>study.stage.state.frames)
 await page.waitForTimeout(1200)
 const done=await page.evaluate(()=>study.stage.state.frames)
 assert.equal(n,done)
 data.idle={duration:1200,frames:done-n}
 write('qa/'+name+'.json',JSON.stringify(data))
 await page.evaluate(()=>study.stage.dispose())
},{width:+width,height:+width*9/16})
