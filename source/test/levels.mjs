import { inspect, url } from '../browser.mjs'
import { strict as assert } from 'node:assert'
import { build } from 'esbuild'
import { writeFileSync as write } from 'node:fs'
const [name = 'check', list = 'maple,oak,spruce,birch,beech'] = process.argv.slice(2)
await inspect(async (page) => {
  const { outputFiles } = await build({
    entryPoints: ['test/levels.js'],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    write: false,
  })
  await page.route(url + 'measure.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><body><input type="file" id="file"><script src="measure.js"></script>',
    }),
  )
  await page.route(url + 'measure.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text }),
  )
  await page.goto(url + 'measure.html')
  const records = {}
  for (const id of list.split(',')) {
    const levels = []
    for (let j = 0; j <= 3; j++) {
      await page.locator('#file').setInputFiles('qa/' + name + '-' + id + '-' + j + '.glb')
      const rows = await page.evaluate(() => window.measure())
      const mean = (w, k) => w.reduce((s, x) => s + x[k], 0) / w.length
      const sizes = [...new Set(rows.map((r) => r.size))]
      const report = sizes.map((size) => {
        const set = rows.filter((x) => x.size === size)
        assert.equal(set.length, 6)
        return { size, cover: mean(set, 'cover'), luminance: mean(set, 'mean') }
      })
      levels.push(report)
    }
    records[id] = levels
    write('qa/' + name + '-level-study.json', JSON.stringify(records, null, 2))
    // Adjacent levels share a camera, lights, shadow map and pixel scale.
    // The smaller endpoint of one pair is the larger of the next.
    const gaps = []
    for (let j = 1; j < levels.length; j++) {
      const a = levels[j - 1][1],
        b = levels[j][0]
      assert.equal(a.size, b.size)
      const area = b.cover / a.cover,
        light = b.luminance / a.luminance
      gaps.push({ size: a.size, area: +area.toFixed(3), light: +light.toFixed(3) })
    }
    console.log(id, gaps)
    for (const g of gaps) {
      assert.ok(Math.abs(g.area - 1) < 0.22, id + ' foliage coverage at ' + g.size)
      assert.ok(Math.abs(g.light - 1) < 0.19, id + ' foliage brightness at ' + g.size)
    }
    assert.ok(levels[3][1].cover > 0.015, 'The smallest crown must remain visible')
  }
})
