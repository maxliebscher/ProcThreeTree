import { inspect, url } from '../browser.mjs'
import { readFileSync as read } from 'node:fs'
import { strict as assert } from 'node:assert'

await inspect(
  async (page, errors) => {
    await page.goto(url + 'tree.html?qa&species=maple&view=wound', { waitUntil: 'domcontentloaded' })
    const idle = async () => {
      await page.waitForFunction(
        () =>
          window.study &&
          (study.state.failed ||
            (study.state.ready && !study.state.busy && study.state.idle && !study.state.exporting)),
      )
      assert.equal(await page.evaluate(() => study.state.failed), null)
    }
    const enter = async (id, v) => {
      await page.fill('#' + id, String(v))
      await page.locator('#' + id).press('Enter')
      await page.locator('#' + id).blur()
      await idle()
    }
    const slide = async (id, v) => {
      await page.locator('#' + id).evaluate((e, v) => {
        e.value = v
        e.dispatchEvent(new Event('input', { bubbles: true }))
        e.dispatchEvent(new Event('change', { bubbles: true }))
      }, v)
      await idle()
    }
    const click = async (selector) => {
      await page.locator(selector).click()
      await idle()
    }
    const key = async (k) => {
      await page.keyboard.press(k)
      await idle()
    }
    const index = () => page.evaluate(() => study.model.input)
    const pose = () => page.evaluate(() => [...study.camera.position, ...study.controls.target])
    const mode = () => page.evaluate(() => study.params.shot)
    const frame = () => page.evaluate(() => study.state.frames)
    const identity = () => page.evaluate(() => study.model.wood.geometry.uuid)
    const fingerprint = () =>
      page.evaluate(async () => {
        const digest = async (a) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', a)))
        return {
          trunk: await digest(study.model.wood.geometry.attributes.position.array),
          leaves: await digest(study.model.tree.children[1].geometry.leafFrames),
        }
      })
    const file = async (contents) => {
      await page
        .locator('#file')
        .setInputFiles({ name: 'tree.json', mimeType: 'application/json', buffer: Buffer.from(contents) })
    }
    const download = async (id) => {
      await click('#export')
      const waiting = page.waitForEvent('download')
      await page.locator('#' + id).click()
      const task = await waiting
      const dest = 'qa/roundtrip-' + task.suggestedFilename()
      await task.saveAs(dest)
      await idle()
      return read(dest)
    }
    await idle()
    assert.equal(await mode(), 'wound')
    const initial = await identity()
    await click('[data-grade=ultra]')
    assert.ok((await page.locator('#status').innerText()).includes('Ultra is active'))
    assert.equal(await identity(), initial)
    assert.match(await page.locator('#stats').innerText(), /^Ultra · /)
    await key('q')
    assert.equal(await mode(), 'stem')
    assert.match(await page.locator('#stats').innerText(), /^Original · /)
    assert.ok(await page.locator('[data-shot=wound]').isDisabled())
    await key('q')
    assert.equal(await mode(), 'wound')
    assert.equal(await identity(), initial)
    await key('6')
    for (const g of ['native', 'ultra']) {
      await key('q')
      assert.ok(await page.evaluate(() => study.controls.target.distanceTo(study.model.target) < 0.001))
      assert.equal((await index()).heartwood.grade, g)
    }
    await key('1')
    const pc = await pose()
    await key('q')
    assert.deepEqual(await pose(), pc)
    await key('q')
    await page.mouse.move(831, 359)
    await page.mouse.down()
    await page.mouse.move(966, 303, { steps: 10 })
    await page.mouse.up()
    await idle()
    const drag = await pose()
    assert.notDeepEqual(drag, pc)
    await key('q')
    await key('q')
    assert.deepEqual(await pose(), drag)
    await page.setViewportSize({ width: 1280, height: 720 })
    await idle()
    assert.deepEqual(await pose(), drag)
    await key('h')
    assert.equal(await page.locator('#ui').isVisible(), false)
    await key('Escape')
    assert.ok(await page.locator('#ui').isVisible())
    await key('c')
    assert.equal(await page.evaluate(() => study.model.leaf.visible), false)
    await key('l')
    await key('c')
    assert.equal(await page.evaluate(() => study.model.leaf.visible), true)
    await key('1')
    console.log('Framing, cache, orbit, clay, resize and shortcuts passed')
    await enter('seed', 5301)
    assert.equal((await index()).seed, 5301)
    const base = await fingerprint(),
      id = await identity()
    await slide('moisture', 78)
    assert.equal(await identity(), id)
    assert.equal((await index()).heartwood.moisture, 0.78)
    await slide('roots', 0)
    const compact = await fingerprint()
    assert.deepEqual(compact.leaves, base.leaves)
    assert.notDeepEqual(compact.trunk, base.trunk)
    assert.equal((await index()).surfaceRoots, 0)
    await slide('roots', 100)
    await slide('age', 10)
    assert.equal(await page.locator('[data-shot=wound]').isDisabled(), true)
    assert.ok(await page.evaluate(() => !study.model.data.heartwood.marks.length))
    await slide('pressure', -58)
    await click('#scars')
    const custom = await index()
    const saved = await download('recipe')
    assert.deepEqual(JSON.parse(saved).recipe, custom)
    const exact = await fingerprint()
    const link = page.url()
    for (const [contents, msg] of [
      ['{', 'not valid JSON'],
      ['{}', 'Choose a recipe'],
      [' '.repeat(65537), 'under 64 KB'],
    ]) {
      await file(contents)
      await page.waitForFunction(
        (msg) =>
          !document.querySelector('#status').hidden &&
          document.querySelector('#status').textContent.includes(msg),
        msg,
      )
      assert.deepEqual(await index(), custom)
    }
    await click('#reset')
    assert.equal((await index()).seed, 261)
    await file(saved)
    await page.waitForFunction(() => study.model.input.seed === 5301)
    await idle()
    assert.deepEqual(await index(), custom)
    assert.deepEqual(await fingerprint(), exact)
    await page.goto(link, { waitUntil: 'domcontentloaded' })
    await idle()
    assert.deepEqual(await index(), custom)
    assert.deepEqual(await fingerprint(), exact)
    console.log('Input edits, moisture, zero roots, invalid files, JSON and link replay passed')
    const png = await download('image')
    assert.equal(png.readUInt32BE(16), 1280)
    assert.equal(png.readUInt32BE(20), 720)
    await key('l')
    const glb = await download('glb')
    const header = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)))
    assert.equal(header.meshes.length, 1)
    assert.equal(header.nodes[0].extras.foliage, false)
    await key('l')
    await page.keyboard.press('w')
    await page.waitForFunction(() => study.params.wind)
    const run = await page.evaluate(async () => {
      const before = performance.now(),
        frame = study.state.frames
      await new Promise((resolve) => setTimeout(resolve, 2000))
      return ((study.state.frames - frame) * 1000) / (performance.now() - before)
    })
    assert.ok(run > 0 && run < 62)
    await key('w')
    const frames = await frame()
    await page.waitForTimeout(1200)
    assert.equal(frames, await frame())
    assert.deepEqual(errors, [])
    console.log('PNG, bare GLB, wind FPS', run.toFixed(2), 'idle frames', (await frame()) - frames)
    await page.evaluate(() => study.release())
  },
  { width: 1440, height: 900 },
)
