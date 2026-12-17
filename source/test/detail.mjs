import { inspect, url } from '../browser.mjs'
import { strict as assert } from 'node:assert'
const [name = 'detail', parts = 'roots', ids = 'beech,oak,maple,birch,spruce', query = ''] =
  process.argv.slice(2)
const names = {
  oak: 'English Oak',
  maple: 'Japanese Maple',
  birch: 'Silver Birch',
  spruce: 'Norway Spruce',
  beech: 'European Beech',
}
const list = ids.split(',')
await inspect(
  async (page) => {
    const idle = async () => {
      await page.waitForFunction(
        () =>
          window.study &&
          (study.state.failed || (study.state.ready && !study.state.busy && study.state.idle)),
      )
      assert.equal(await page.evaluate(() => study.state.failed), null)
    }
    await page.goto(url + 'tree.html?qa&clean=1&species=' + list[0] + '&' + query, { waitUntil: 'domcontentloaded' })
    await idle()
    await page.addStyleTag({ content: '#clean{display:none!important}' })
    for (const id of list) {
      await page.evaluate((s) => {
        const el = document.getElementById('species')
        if (el.value === s) return
        el.value = s
        el.dispatchEvent(new Event('change'))
      }, names[id])
      await idle()
      for (const shot of parts.split(',')) {
        const [key, mode = 'ultra', light = 'glade'] = shot.split('-')
        if ((await page.evaluate(() => study.params.grade)) !== mode) {
          await page.keyboard.press('q')
          await idle()
        }
        await page.evaluate(
          ([key, light]) => {
            study.params.light = light
            study.focus(key, true)
          },
          [key, light],
        )
        await idle()
        const file = 'qa/' + name + '-' + id + '-' + shot + '.jpg'
        await page.screenshot({ path: file, quality: 96 })
        console.log(file, await page.evaluate(() => study.model.stats.wood))
      }
    }
    await page.evaluate(() => study.release())
  },
  { width: 1360, height: 940 },
)
