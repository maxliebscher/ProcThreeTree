import { inspect, url } from '../browser.mjs'
import { strict as assert } from 'node:assert'
const [name = 'desk', q = '', size = '1600x960', tasks = 'walk'] = process.argv.slice(2)
const [width, height] = size.split('x').map(Number)
await inspect(
  async (page, errors) => {
    page.on('console', (m) => {
      if (m.type() === 'warning') console.log(m.text().slice(-210))
    })
    const snap = async (id) => page.screenshot({ path: 'qa/' + name + '-' + id + '.jpg', quality: 94 })
    const until = (f) => page.waitForFunction(f, null, { timeout: 160000 })
    const idle = async () => {
      await until(
        () =>
          window.study &&
          (study.state.failed || (study.state.ready && !study.state.busy && study.state.idle)),
      )
      assert.equal(await page.evaluate(() => study.state.failed), null)
    }
    const show = async (e) => {
      await page.locator(e).click()
      await idle()
    }
    await page.goto(url + 'tree.html?qa&' + q, { waitUntil: 'domcontentloaded' })
    await idle()
    await snap('home')
    console.log(await page.evaluate(() => [study.model.stats, study.state, study.renderer.info.memory]))
    const frames = await page.evaluate(() => study.state.frames)
    await page.waitForTimeout(1150)
    assert.equal(await page.evaluate(() => study.state.frames), frames)
    if (tasks === 'once') return
    if (tasks.includes('walk')) {
      for (const shot of ['stem', 'fork', 'wound', 'roots', 'leaves']) {
        await show('[data-shot=' + shot + ']')
        await snap(shot)
      }
      await show('[data-shot=tree]')
      await show('#clay')
      await snap('clay')
      await show('#clay')
      await show('[data-grade=native]')
      await snap('native')
      await show('[data-grade=ultra]')
      await page.locator('#wind').click()
      await page.waitForTimeout(1500)
      await show('#wind')
      await page.locator('#light').selectOption('dawn')
      await idle()
      await snap('dawn')
      await page.keyboard.press('h')
      await idle()
      await snap('clean')
      await page.keyboard.press('Escape')
      await idle()
    }
    if (tasks.includes('export')) {
      for (const action of ['recipe', 'image', 'glb']) {
        await page.locator('#export').click()
        const result = page.waitForEvent('download', { timeout: 160000 })
        await page.locator('#' + action).click()
        const download = await result
        const path = 'qa/' + name + '-' + download.suggestedFilename()
        await download.saveAs(path)
        console.log(path)
      }
    }
    assert.deepEqual(errors, [])
    await page.evaluate(() => study.release())
  },
  { width, height },
)
