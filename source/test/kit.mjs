import { inspect, url } from '../browser.mjs'
import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js'
import { writeFileSync as write, readFileSync as read } from 'node:fs'
import { strict as assert } from 'node:assert'
import { validateBytes } from 'gltf-validator'
const names = {
  oak: 'English Oak',
  maple: 'Japanese Maple',
  birch: 'Silver Birch',
  spruce: 'Norway Spruce',
  beech: 'European Beech',
}
const [prefix = 'sample', ...items] = process.argv.slice(2)
const list = items.length ? items : Object.keys(names)
await inspect(
  async (page, errors) => {
    page.setDefaultTimeout(174000)
    await page.goto(url + 'tree.html?qa&species=' + list[0], { waitUntil: 'domcontentloaded' })
    const idle = async () => {
      await page.waitForFunction(
        () =>
          window.study &&
          (study.state.failed ||
            (study.state.ready && !study.state.busy && study.state.idle && !study.state.exporting)),
      )
      assert.equal(await page.evaluate(() => study.state.failed), null)
    }
    const results = {}
    await idle()
    for (const id of list) {
      if ((await page.locator('#species').inputValue()) !== names[id]) {
        await page.locator('#species').selectOption({ label: names[id] })
        await idle()
      }
      const head = await page.evaluate(() => ({
        stats: study.model.stats,
        grow: study.state.lastGrowMs,
        material: study.model.leaf.material.name,
      }))
      console.log(id, head.grow, head.stats.triangles)
      for (const shot of ['tree', 'stem', 'wound', 'fork', 'roots', 'leaves']) {
        await page.evaluate((key) => study.focus(key, true), shot)
        await idle()
        await page.screenshot({ path: 'qa/' + prefix + '-' + id + '-' + shot + '.jpg', quality: 94 })
      }
      await page.locator('#export').click()
      const down = page.waitForEvent('download')
      await page.locator('#kit').click()
      const done = await Promise.race([
        down,
        page
          .waitForFunction(() => study.state.failed)
          .then(async () => {
            throw Error(await page.evaluate(() => study.state.failed))
          }),
      ])
      const fname = 'qa/' + prefix + '-' + id + '.zip'
      await done.saveAs(fname)
      const files = unzipSync(read(fname))
      assert.match(strFromU8(files['tree-wind.js']), /function attachTreeWind/)
      const manifest = JSON.parse(strFromU8(files['Levels.json']))
      const collision = JSON.parse(strFromU8(files['Collision.json']))
      const recipe = JSON.parse(strFromU8(files['Recipe.json']))
      const { levels } = manifest
      assert.equal(levels.length, 4)
      assert.ok(collision.capsules.length)
      assert.equal(manifest.species, names[id])
      let prev = Infinity
      for (const info of levels) {
        assert.ok(info.triangles < prev)
        prev = info.triangles
        const bytes = files[info.file]
        const header = JSON.parse(
          strFromU8(
            bytes.subarray(20, 20 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true)),
          ),
        )
        assert.equal(header.nodes[0].extras.level, info.level)
        assert.equal(header.nodes[0].extras.triangles, info.triangles)
        assert.equal(header.meshes.length, 2)
        assert.ok(Object.hasOwn(header.meshes[1].primitives[0].attributes, '_WIND'))
        const report = await validateBytes(bytes, { maxIssues: 12 })
        info.warnings = report.issues.numWarnings
        info.errors = report.issues.numErrors
        if (info.warnings || info.errors) console.log(JSON.stringify(report.issues.messages.slice(0, 4)))
        assert.equal(info.warnings + info.errors, 0)
        write('qa/' + prefix + '-' + id + '-' + info.level + '.glb', bytes)
      }
      assert.equal(levels[0].triangles, head.stats.triangles)
      const same = await page.evaluate(
        (r) => JSON.stringify(study.model.input) === JSON.stringify(r),
        recipe.recipe,
      )
      assert.equal(same, true)
      const receipt = { levels, capsules: collision.capsules.length, ...head }
      results[id] = receipt
      write('qa/' + prefix + '-results.json', JSON.stringify(results, null, 2))
      console.log(id, levels.map((x) => x.triangles).join('/'), receipt.capsules)
      await idle()
    }
    assert.deepEqual(errors, [])
    await page.evaluate(() => study.release())
  },
  { width: 1440, height: 900 },
)
