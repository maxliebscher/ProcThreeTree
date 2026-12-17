import { strict as assert } from 'node:assert'
import { inspect, url } from '../browser.mjs'

const origin = process.argv[2] || url + 'forest.html'
const screen = process.argv[3]
await inspect(async (page, errors) => {
  const requests = []
  page.on('response', r => { if (r.status() >= 400) requests.push([r.status(), r.url()]) })
  const press = key => page.keyboard.press(key)
  const click = id => page.locator('#' + id).click({ timeout: 5000 })
  const ready = fn => page.waitForFunction(fn, null, { timeout: 12000 })
  const idle = () => ready(() => !study.state.frame && !study.state.busy)
  const snap = async name => {
    if (!screen) return
    await page.waitForTimeout(200)
    await page.screenshot({path: 'qa/' + screen + '-' + name + '.jpg', quality: 94})
  }
  const digits = () => page.evaluate(() => document.getElementById('units').dataset.digit + '.' +
    document.getElementById('tenths').dataset.digit)
  await page.goto(origin + '?qa&q=specimen', {waitUntil:'domcontentloaded'})
  await page.waitForFunction(() => window.study || !document.querySelector('#retry').hidden, null, {timeout: 180000})
  assert.ok(await page.evaluate(() => !!window.study), await page.locator('#message').textContent())
  await page.waitForSelector('#load', {state:'hidden'})
  await idle()
  assert.equal(await page.locator('#location, #survey').count(),0)
  assert.equal(await page.locator('#light button').count(),4)
  assert.ok(await page.locator('#load img').evaluate(image=>image.complete && image.naturalWidth>0))
  const original=await page.evaluateHandle(()=>study.stage.world)
  assert.equal(await digits(),'0.0')
  assert.equal(await page.locator('select').count(),0)
  assert.equal(await page.locator('#options').isVisible(),false)
  assert.equal(await page.locator('#right button:visible').count(),2)
  await snap('idle')
  const baseline = await page.evaluate(() => study.stage.state.frames)
  await page.waitForTimeout(275)
  assert.equal(await page.evaluate(() => study.stage.state.frames),baseline)
  for(const light of ['soft','amber','noon','morning']){
    await page.locator('#light [value='+light+']').click()
    await idle()
    assert.equal(await page.evaluate(()=>study.stage.settings.light),light)
    assert.equal(await page.locator('#light [aria-pressed=true]').getAttribute('value'),light)
  }
  await click('radar')
  await page.waitForSelector('#map[open]')
  await press('ArrowRight')
  await click('visit')
  await idle()
  assert.ok(await page.evaluate(() => study.state.id >= 0))
  await press('1')
  await idle()
  await press('Space')
  await ready(() => study.state.clock > .4)
  assert.notEqual(await digits(),'0.0')
  await press('i')
  await snap('inspector')
  const hand = page.locator('#hand')
  await hand.uncheck()
  assert.equal(await page.locator('#device.held').count(),0)
  await hand.check()
  assert.equal(await page.locator('#device.held').count(),1)
  await page.locator('#strength').evaluate(el => {
    el.value = '0'
    el.dispatchEvent(new Event('input',{bubbles:true}))
  })
  await idle()
  assert.equal(await digits(),'0.0')
  await page.locator('#strength').evaluate(el => {
    el.value = '1.5'
    el.dispatchEvent(new Event('input',{bubbles:true}))
  })
  assert.ok(+await digits() > 5 && +await digits() <= 7.5)
  await press('Escape')
  await press('p')
  await ready(() => study.state.step > 3)
  // A real pointer enters the moving hand before it presses the key.
  const sky=page.locator('#light [value=amber]')
  const box=await sky.boundingBox()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
  await sky.click({timeout:3000})
  assert.equal(await page.evaluate(()=>study.stage.settings.light),'amber')
  assert.ok(await page.evaluate(()=>study.state.running))
  await snap('walk')
  await press('m')
  await page.waitForSelector('#map[open]')
  const stopped = await digits()
  await page.waitForTimeout(325)
  assert.equal(await digits(),stopped)
  await press('m')
  await ready(() => !document.querySelector('#map').open)
  await press('p')
  await press('Space')
  await idle()
  assert.equal(await digits(),'0.0')
  await press('h')
  assert.equal(await page.locator('#radar').isVisible(),false)
  await press('Escape')
  assert.equal(await page.locator('#radar').isVisible(),true)
  for(const [width,height] of [[1920,1080],[1366,768],[1024,640],[900,600],[844,390]]) {
    await page.setViewportSize({width,height})
    await page.waitForTimeout(150)
    await idle()
    const result = await page.evaluate(() => {
      const meter=document.querySelector('#device').getBoundingClientRect()
      const el=document.querySelector('#right').getBoundingClientRect()
      const clear=el.left>=meter.right && Array.from(document.querySelectorAll('#device button,#strength')).every(key=>{
        const r=key.getBoundingClientRect()
        return key.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
      })
      return {clear, visible:meter.left>=0 && meter.top>=0 && meter.bottom<innerHeight && meter.width>0}
    })
    assert.deepEqual(result,{clear:true,visible:true},'Map bounds at '+width+'×'+height)
    await snap('size'+width)
  }
  // Seek across both slopes and back. The exact scene, including the
  // collision index and the root atlas, must stay alive the whole way.
  const light=[]
  for(const fraction of [0,.25,.5,.75,1,0]){
    await page.locator('#progressBar').evaluate((el,n)=>{
      el.value=n
      el.dispatchEvent(new Event('input',{bubbles:true}))
    },fraction)
    await idle()
    assert.ok(await page.evaluate(world=>study.stage.world===world,original))
    const {ratio,eye,error,sun}=await page.evaluate(()=>{
      const {state,stage}=study, {x,y,z}=stage.camera.position
      return {sun:stage.light.sun.intensity,ratio:state.step/state.length,eye:y-stage.world.layout.surface(x,z),error:stage.gl.getError()}
    })
    light.push(sun)
    assert.ok(Math.abs(ratio-fraction)<.0001)
    assert.ok(eye>1.45 && eye<1.78)
    assert.equal(error,0)
  }
  assert.ok(light[2]<light[1] && light[2]<light[3],'The hollow should be shaded between the two bright slopes')
  assert.equal(light[0],light.at(-1),'Light should return to its original state on the ridge')
  await original.dispose()
  assert.deepEqual(requests,[])
  assert.deepEqual(errors,[])
  console.log('Nixie display, idle, map travel, wind, sky keys, layout and continuous woodland passed.')
  await page.evaluate(() => study.stage.dispose())
},{width:1440,height:900})
