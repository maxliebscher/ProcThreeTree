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
  assert.equal(await digits(),'0.0')
  await snap('idle')
  const baseline = await page.evaluate(() => study.stage.state.frames)
  await page.waitForTimeout(275)
  assert.equal(await page.evaluate(() => study.stage.state.frames),baseline)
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
  assert.equal(await page.locator('#radar.held').count(),0)
  await hand.check()
  assert.equal(await page.locator('#radar.held').count(),1)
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
  for(const [width,height] of [[1920,1080],[1366,768],[1024,640],[900,600]]) {
    await page.setViewportSize({width,height})
    await page.waitForTimeout(150)
    await idle()
    const result = await page.evaluate(() => {
      const meter=document.querySelector('#radar').getBoundingClientRect()
      const clear=['#left','#dock','header'].every(sel=>{
        const el=document.querySelector(sel).getBoundingClientRect()
        return el.left>=meter.right || el.right<=meter.left || el.top>=meter.bottom || el.bottom<=meter.top
      })
      return {clear, visible:meter.left>=0 && meter.top>=0 && meter.bottom<innerHeight && meter.width>0}
    })
    assert.deepEqual(result,{clear:true,visible:true},'Map bounds at '+width+'×'+height)
    await snap('size'+width)
  }
  assert.deepEqual(requests,[])
  assert.deepEqual(errors,[])
  console.log('Nixie display, idle, map travel, wind, handheld switch and layout passed.')
  await page.evaluate(() => study.stage.dispose())
},{width:1440,height:900})
