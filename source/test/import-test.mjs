import { inspect, url } from '../browser.mjs'
import { build } from 'esbuild'
import { strict as assert } from 'node:assert'
import { writeFileSync as write } from 'node:fs'
const [name = 'gallery', list = 'maple,oak,spruce,beech,birch'] = process.argv.slice(2)
await inspect(
  async (page, errors) => {
    const { outputFiles } = await build({
      entryPoints: ['test/import-test.js'],
      bundle: true,
      format: 'iife',
      target: 'es2022',
      write: false,
    })
    await page.route(url + 'import-test.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><body style="margin:0"><input type="file" id="file" hidden><script src="import-test.js"></script>',
      }),
    )
    await page.route(url + 'import-test.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text }),
    )
    await page.goto(url + 'import-test.html')
    const values = []
    for (const id of list.split(',')) {
      let h
      for (let j = 0; j <= 3; j++) {
        const file = 'qa/' + name + '-' + id + '-' + j + '.glb'
        await page.locator('#file').setInputFiles(file)
        const result = await page.evaluate(() => window.openLocal())
        assert.equal(result.meshes, 2)
        assert.equal(result.level, j)
        if (!j) h = result.box[1][1]
        assert.ok(Math.abs(result.box[0][1]) < 0.08)
        assert.ok(Math.abs(h - result.box[1][1]) / h < 0.089)
        values.push(result)
        const rest = await page.screenshot({
          path: 'qa/' + name + '-import-' + id + '-' + j + '.jpg',
          quality: 94,
        })
        assert.ok(await page.evaluate(() => window.gust()))
        const blown = await page.screenshot({ type: 'jpeg', quality: 94 })
        assert.ok(!blown.equals(rest), 'Exported wind must move the reloaded mesh')
      }
      console.log(
        id,
        values.slice(-4).map((e) => e.triangles),
      )
    }
    write('qa/' + name + '-import.json', JSON.stringify(values, null, 2))
    assert.deepEqual(errors, [])
  },
  { width: 800, height: 656 },
)
