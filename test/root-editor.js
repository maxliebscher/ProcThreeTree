// Run after npm run build, with CHROME pointing to a Chromium executable.
import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const chrome = process.env.CHROME || 'chromium'
const executablePath = isAbsolute(chrome)
  ? chrome
  : process.env.PATH.split(delimiter)
      .map((dir) => join(dir, chrome))
      .find(existsSync)
if (!executablePath) throw Error('Set CHROME to a Chromium executable')
const browser = await chromium.launch({
  executablePath,
  args: ['--enable-unsafe-swiftshader', '--use-angle=' + (process.env.BRANCH_ANGLE || 'swiftshader')],
})
const errors = []
try {
  const p = await browser.newPage({
    viewport: { width: 1512, height: 932 },
    offline: true,
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(30000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error' || /GL_INVALID|INVALID_OPERATION/.test(m.text()))
      errors.push(m.text().slice(0, 500))
  })
  const wait = () =>
    p.waitForFunction(() => document.getElementById('busy').hidden && !document.body.inert)
  const call = (name, args = {}) =>
    p.evaluate(([name, arg]) => window.treeGenStudio.call('treegen_' + name, arg), [name, args])
  const click = (selector) => p.locator(selector).click()
  const out = 'dist/test/roots'
  mkdirSync(out, { recursive: true })
  const download = async (id) => {
    const [d] = await Promise.all([
      p.waitForEvent('download').catch(async (err) => {
        throw Error(id + ' failed. ' + (await p.locator('#toast').textContent()), { cause: err })
      }),
      p.evaluate((id) => document.getElementById(id).click(), id),
    ])
    const path = out + '/' + d.suggestedFilename()
    await d.saveAs(path)
    await wait()
    return readFileSync(path)
  }

  const state = async () => (await call('state')).model

  const site = async () => (await state()).rootSite
  const act = async (selector) => {
    await click(selector)
    await wait()
  }
  const shot = (name) => p.screenshot({ path: out + '/' + name + '.png' })
  const field = async (key, value) => {
    const input = p.locator('input[aria-label="Prop ' + key + '"]')
    await input.fill(String(value))
    await input.press('Tab')
    await wait()
  }
  await p.goto(pathToFileURL(resolve('dist/TreeGen.html')).href + '?species=English+Oak&seed=42')
  await wait()
  const section = (name) => p.locator('#panel details[data-section="' + name + '"]')
  const isOpen = (name) => section(name).evaluate((e) => e.open)
  const fold = async (name) => {
    await section(name).locator(':scope > summary').click()
    await p.waitForFunction((n) => {
      const box = document.querySelector('#panel details[data-section="' + n + '"]')
      const key = 'shape/tree/' + n
      return JSON.parse(localStorage.getItem('treegen-inspector-v1') || '{}')[key] === box.open
    }, name)
  }
  assert.equal(await isOpen('Branches'), false)
  const original = await state()
  await shot('inspector')
  await fold('Trunk')
  await fold('Noise and smoothing')
  await act('#matTab')
  assert.equal(await isOpen('Foliage'), false)
  await act('#shapeTab')
  assert.ok(await isOpen('Noise and smoothing'))
  await act('#trees button[title^="Silver Birch ·"]')
  assert.ok(await isOpen('Trunk'))
  await p.reload()
  await wait()
  assert.ok(await isOpen('Trunk'))
  assert.ok(await isOpen('Noise and smoothing'))
  await act('#panel .toggleGroups')
  assert.equal(await isOpen('Trunk'), false)
  await act('#panel .toggleGroups')
  assert.ok(await isOpen('Foliage'))
  await act('#panel .restoreGroups')
  assert.equal(await isOpen('Foliage'), false)
  assert.deepEqual(await state(), original)
  await act('#deadStubs')
  await act('#deadStubs + .foldSettings')
  assert.equal(await p.locator('#deadStubsFields').isVisible(), false)
  assert.ok((await state()).deadStubs)
  await act('#deadStubs')
  assert.ok((await call('controls')).rootSite)
  await act('#rootSite')
  await act('#siteBank')
  await p.locator('#siteStone').waitFor()
  assert.equal((await site()).props.length, 2)
  await shot('bank')
  await act('#newStone')
  assert.notEqual((await site()).props[0].seed, 42)
  await act('#undo')
  assert.equal((await site()).props[0].seed, 42)
  await act('#showCrown')
  await act('#showCrown')
  await act('#hideSite')
  await act('#hideSite')
  await act('#copyProp')
  await act('#deleteProp')
  assert.equal((await site()).props.length, 2)
  const readGLB = (buf) => {
    assert.equal(buf.toString('ascii', 0, 4), 'glTF')
    const end = 20 + buf.readUInt32LE(12)
    const json = JSON.parse(buf.subarray(20, end))
    const geom = (name) => {
      const m = json.nodes.find((n) => n.name === name)
      assert.ok(m && m.mesh !== undefined, name)
      const part = json.meshes[m.mesh].primitives[0]
      const a = json.accessors[part.attributes.POSITION],
        v = json.bufferViews[a.bufferView]
      assert.equal(a.componentType, 5126)
      assert.equal(a.type, 'VEC3')
      const offset = end + 8 + (v.byteOffset || 0) + (a.byteOffset || 0)
      return {
        count: a.count,
        attr: part.attributes,
        at(i) {
          const pos = offset + i * (v.byteStride ?? 12)
          return new Vector3(buf.readFloatLE(pos), buf.readFloatLE(pos + 4), buf.readFloatLE(pos + 8))
        },
      }
    }
    return { json, geom }
  }
  await act('[data-section="placement"] summary')
  const bank = readGLB(await download('saveSite'))
  assert.equal(bank.json.meshes.length, 5)
  assert.ok(bank.geom('bark').attr._ROOTPIN !== undefined)
  await act('#clearSite')
  assert.equal(await site(), undefined)
  await act('#rootSite')
  const fixture = 'v 10 3 4\nv 10 3 8\nv 14 4 8\nv 14 4 4\nf 1 2 3 4\n'
  await p
    .locator('#siteFile')
    .setInputFiles({ name: 'ledge.obj', mimeType: 'text/plain', buffer: Buffer.from(fixture) })
  await p.locator('#alignToSource').waitFor()
  await wait()
  const first = await site()
  assert.equal(first.props[0].kind, 'mesh')
  assert.equal(first.props[0].width, 4)
  await act('#frameRoots')
  const rect = await p.locator('#viewport canvas:not(#branchInk)').boundingBox()
  const cx = rect.x + rect.width * 0.5,
    cy = rect.y + rect.height * 0.5
  await p.mouse.move(cx + 35, cy + 28)
  await p.mouse.down()
  await p.mouse.move(cx + 78, cy + 38, { steps: 4 })
  await p.mouse.up()
  await wait()
  const moved = await site()
  assert.notEqual(moved.props[0].x, 0, 'drag prop')
  await act('#undo')
  assert.deepEqual(await site(), first)
  await act('#redo')
  assert.deepEqual(await site(), moved)
  await act('#placeTrunk')
  await p.mouse.click(cx - 50, cy + 38)
  await wait()
  assert.notEqual((await site()).props[0].x, moved.props[0].x, 'plant on surface')
  await act('#centreProp')
  await field('width', 3.2)
  await field('yaw', 38)
  await field('pitch', 11)
  await field('roll', -5)
  await field('x', 0.32)
  await act('[data-section="ground"] summary')
  await p.locator('#siteGrade input[type=number]').first().fill('12')
  await p.locator('#siteGrade input[type=number]').first().press('Tab')
  await wait()
  assert.equal((await site()).slope, 12)
  assert.equal((await site()).props[0].pitch, 11)
  await act('#frameRoots')
  await shot('ledge')
  const placed = JSON.parse(await download('savePlacement'))
  const saved = await download('save')
  const config = await site()
  assert.deepEqual(JSON.parse(saved).rootSite, config)
  const aligned = readGLB(await download('alignToSource'))
  const assembly = readGLB(await download('saveSite'))
  const standard = readGLB(await download('glb'))
  const obj = (await download('objFile')).toString()
  assert.equal(assembly.json.meshes.length, 4)
  assert.equal(standard.json.meshes.length, 2)
  assert.equal(aligned.json.meshes.length, 2)
  const inverse = new Matrix4().fromArray(placed.props[0].treeToSource)
  let maxError = 0
  for (const name of ['bark', 'leaf']) {
    const a = standard.geom(name),
      b = aligned.geom(name),
      c = assembly.geom(name)
    assert.equal(b.count, a.count)
    assert.equal(c.count, a.count)
    for (let i = 0; i < a.count; i++) {
      const pt = a.at(i)
      maxError = Math.max(maxError, pt.distanceTo(c.at(i)), pt.applyMatrix4(inverse).distanceTo(b.at(i)))
    }
  }
  assert.ok(maxError < 0.00001, 'source-space error ' + maxError)
  const plate = assembly.geom('Support 1 ledge')
  const vertices = [
    [10, 3, 4],
    [10, 3, 8],
    [14, 4, 8],
    [14, 4, 4],
  ].map((v) => new Vector3(...v))
  for (let i = 0; i < plate.count; i++) {
    const q = plate.at(i).applyMatrix4(inverse)
    assert.ok(vertices.some((v) => v.distanceTo(q) < 0.00001))
  }
  const wood = standard.geom('bark')
  const positions = obj.matchAll(/^v (.*)$/gm)
  for (let i = 0; i < wood.count; i++) {
    const v = positions.next().value[1].split(' ').slice(0, 3).map(Number)
    assert.ok(wood.at(i).distanceTo(new Vector3(...v)) < 0.00001)
  }
  await act('#siteDone')
  await call('edit', { rootSite: { heading: 96, reach: 1.24 } })
  assert.equal((await site()).props[0].name, 'ledge')
  assert.equal((await site()).heading, 96)
  await call('edit', { rootSite: { enabled: false } })
  assert.equal(await site(), undefined)
  await p
    .locator('#file')
    .setInputFiles({ name: 'site.json', mimeType: 'application/json', buffer: saved })
  await p.waitForFunction(
    async () => !!(await window.treeGenStudio.call('treegen_state', {})).model.rootSite,
  )
  await wait()
  assert.deepEqual(await site(), config)
  await p.setViewportSize({ width: 390, height: 844 })
  await act('#rootSite')
  await p.locator('#siteDone').waitFor()
  await shot('mobile')
  assert.ok(
    await p.locator('#panel').evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    'mobile panel overflow',
  )
  await act('#frameRoots')
  await shot('mobile-view')
  await act('#showControls')
  await act('#siteDone')
  assert.deepEqual(errors, [])
  console.log(
    'Root editing, history, mobile, WebMCP, project reload, OBJ and three GLB exports passed. Max coordinate error',
    maxError,
  )
} finally {
  await browser.close()
}
