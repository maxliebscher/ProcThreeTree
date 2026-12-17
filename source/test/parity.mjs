import { inspect, url } from '../browser.mjs'
import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
const helper=await build({entryPoints:['test/parity.js'],bundle:true,format:'iife',target:'es2022',write:false})
await inspect(async(page, errors)=>{
  await page.goto(url+'forest.html?qa&q=specimen&target=oak&view=roots',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.study||!document.querySelector('#retry').hidden)
  if(!await page.evaluate(()=>!!window.study))throw Error(await page.locator('#message').innerText())
  await page.waitForSelector('#load',{state:'hidden',timeout:150000})
  await page.waitForFunction(()=>!study.state.frame&&!study.state.busy)
  await page.addScriptTag({content:helper.outputFiles[0].text})
  const report=await page.evaluate(async()=>{
    const {stage}=study,{renderer,gl}=stage
    const records=await compareSpecimens(stage)
    const sources=renderer.info.programs.map(p=>({
      fs:gl.getShaderSource(p.fragmentShader)||'',
      vs:gl.getShaderSource(p.vertexShader)||'',
    }))
    return {records,programs:sources.length,
      compiled:sources.filter(p=>p.fs.includes('hwCrust')&&p.fs.includes('float drywood=')&&
        p.vs.includes('hwLayer=heart')&&p.vs.includes('grovePoses')&&p.vs.includes('gapSpan')).length,
      ground:stage.world.range.ground?.stats}
  })
  writeFileSync('qa/specimen-parity.json',JSON.stringify(report,null,2))
  for(const row of report.records)console.log(row.species,row.triangles,row.widths)
  console.log('Programs',report.programs,'with the full bark shader',report.compiled)
  assert.equal(report.records.length,4)
  assert.ok(report.compiled>=4)
  assert.deepEqual(errors,[])
  await page.evaluate(()=>study.stage.dispose())
},{width:1440,height:900})
