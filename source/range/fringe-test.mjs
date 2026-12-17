// Run from the source folder with node range/fringe-test.mjs. No GPU or browser.
import assert from 'node:assert/strict'
import { PerspectiveCamera, ShaderLib, Vector3 } from 'three'
import { layoutFor, sites } from '../world/layout.js'
import { canopyShadow } from '../world/lighting.js'
import { grassResponse } from '../motion/grass.js'
import { createFringe } from './fringe.js'

function move(camera, x, y, z, yaw, pitch) {
  camera.position.set(x, y, z)
  camera.rotation.set(pitch, yaw, 0, 'YXZ')
  camera.updateMatrixWorld()
}

function checkModel(mesh) {
  const g = mesh.geometry
  const { position, normal, uv, meadowRoot, fringeShape } = g.attributes
  assert(
    g.isInstancedBufferGeometry &&
      meadowRoot.isInstancedBufferAttribute &&
      fringeShape.isInstancedBufferAttribute,
  )
  assert.equal(meadowRoot.count, fringeShape.count)
  assert(mesh.receiveShadow && !mesh.castShadow && !mesh.frustumCulled)
  assert.equal(mesh.matrixWorld.determinant(), 1)
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  for (let i = 0; i < position.count; i++) {
    assert(Math.abs(a.fromBufferAttribute(normal, i).length() - 1) < 1e-6)
    assert(uv.getY(i) >= 0 && uv.getY(i) <= 1)
    if (!uv.getY(i)) assert.equal(position.getY(i), 0)
  }
  for (let i = 0; i < g.index.count; i += 3) {
    a.fromBufferAttribute(position, g.index.getX(i))
    b.fromBufferAttribute(position, g.index.getX(i + 1))
    c.fromBufferAttribute(position, g.index.getX(i + 2))
    assert(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-11)
  }
  const s = {
    uniforms: {},
    vertexShader: ShaderLib.lambert.vertexShader,
    fragmentShader: ShaderLib.lambert.fragmentShader,
  }
  mesh.material.onBeforeCompile(s)
  const vs = s.vertexShader
  assert.equal(vs.match(/attribute vec3 meadowRoot/g)?.length, 1)
  for (const [a, b] of [
    ['mat2 tuftTurn', 'dot(objectNormal.xz'],
    ['transformed=meadowRoot', 'lever = transformed'],
    ['lever = transformed', '#include <project_vertex>'],
    ['#include <project_vertex>', 'vec4 worldGrove'],
  ]) {
    assert(vs.includes(a) && vs.indexOf(b) > vs.indexOf(a))
  }
  assert(s.fragmentShader.includes('directLight.color*=canopySun(vRays)'))
  return s.uniforms
}

function consumed(field) {
  for (const mesh of field.group.children) {
    const g = mesh.geometry
    assert.equal(mesh.visible, g.instanceCount > 0)
    assert(g.instanceCount <= g.attributes.meadowRoot.count)
    for (const a of [g.attributes.meadowRoot, g.attributes.fringeShape]) {
      for (const row of a.updateRanges)
        assert(row.start >= 0 && row.start + row.count <= a.array.length)
      a.clearUpdateRanges()
    }
  }
}

// Sweep disjoint 11 m squares in a top-down lens. Each root belongs to
// exactly one square regardless of which pages were retained between views.
function checkSurface(field, layout) {
  const camera = new PerspectiveCamera(90, 1, 0.04, 130)
  let clusters = 0,
    herbs = 0,
    error = 0,
    highest = -Infinity
  const edges = [0, 0, 0, 0]
  for (let z = -77; z < 115; z += 11)
    for (let x = -83; x < 83; x += 11) {
      move(camera, x + 5.5, 55, z + 5.5, 0, -Math.PI / 2)
      field.update(camera, 1, 0.4)
      consumed(field)
      for (const [type, mesh] of field.group.children.entries()) {
        const { attributes: a, instanceCount } = mesh.geometry
        const root = a.meadowRoot.array,
          shape = a.fringeShape.array
        for (let j = 0; j < instanceCount; j++) {
          const X = root[j * 3],
            Y = root[j * 3 + 1],
            Z = root[j * 3 + 2]
          if (X < x || X >= x + 11 || Z < z || Z >= z + 11 || !shape[j * 4 + 1]) continue
          assert(
            Math.abs(X) >= 14.25 - 1e-5 || Z <= -14.25 + 1e-5 || Z >= 76.95 - 1e-5,
            'Covered the inner patch twice',
          )
          assert(layout.pathWeight(X, Z) > 0, 'Filled the stamped path')
          assert(shape[4 * j + 3] > 0)
          error = Math.max(error, Math.abs(Y + 0.016 - layout.surface(X, Z)))
          if (type === 2) {
            herbs++
            continue
          }
          clusters++
          if (Math.abs(X) < 14.25) {
            if (Z >= -15.25 && Z <= -14.25) edges[0]++
            if (Z >= 76.95 && Z < 77.95) edges[1]++
          } else if (Math.abs(X) < 15.25 && Z >= -14.25 && Z < 76.95) edges[X < 0 ? 2 : 3]++
          if (j % 53) continue
          // Check the corners of the blade bases as well as root centres.
          const theta = (shape[4 * j] * Math.PI * 2) / 255,
            cs = Math.cos(theta),
            sn = Math.sin(theta)
          for (let k = 0; k < a.uv.count; k++) {
            if (a.uv.getY(k) !== 0) continue
            const u = a.bladeWing.getX(k),
              v = a.bladeWing.getY(k)
            highest = Math.max(highest, Y - layout.surface(X + cs * u - sn * v, Z + sn * u + cs * v))
          }
        }
      }
    }
  assert.equal(5 * clusters, field.stats.blades)
  assert.equal(herbs, field.stats.rosettes)
  assert(error < 0.00003)
  assert(highest < 0, 'Blade bases above the terrain')
  assert(
    edges.every((n) => n > 90),
    'Missing grass at the meadow boundary',
  )
}

function profile(field, layout, central) {
  const camera = new PerspectiveCamera(68, 16 / 9, 0.035, 158)
  const triangles = [],
    times = [],
    bytes = []
  for (let i = 0; i < 1200; i++) {
    const t = i / 60
    const x = central ? 2.1 : 27.5 + t * 1.65,
      z = central ? 5 + 0.84 * t : 18 + 4 * Math.sin(t * 0.43)
    move(camera, x, layout.surface(x, z) + 1.62, z, t * 0.47, -0.12)
    const begin = performance.now()
    const result = field.update(camera, t, 0.32)
    const elapsed = performance.now() - begin
    assert(result.calls <= 3)
    consumed(field)
    if (i < 100) continue
    triangles.push(result.triangles)
    times.push(elapsed * 1000)
    bytes.push(result.uploadBytes)
  }
  const versions = () => field.group.children.map((o) => o.geometry.attributes.meadowRoot.version)
  const before = versions()
  assert.equal(field.update(camera, 42, 0.35).uploadBytes, 0)
  assert.deepEqual(versions(), before)
  assert(Math.max(...triangles) < 300000)
  const p95 = (a) => Math.round(a.sort((a, b) => a - b)[Math.floor(0.95 * a.length)])
  return {
    triangles: p95(triangles),
    microseconds: p95(times),
    uploadKiB: p95(bytes.map((b) => b / 1024)),
  }
}

const reports = []
for (const name of Object.keys(sites)) {
  const layout = layoutFor(name)
  // Representative no-growth stamp. The ordinary trail is already in habitat.
  layout.pathWeight = (x, z) => (x > -20 && x < -17 && z > 10 && z < 14 ? 0 : 1)
  let high
  for (const quality of ['high', 'balanced']) {
    const rig = grassResponse({
      count: 1,
      sample(i, out) {
        return Object.assign(out, {
          id: 5,
          x: 25,
          y: 2,
          z: 18,
          fromX: 24.94,
          fromY: 2,
          fromZ: 18,
          radius: 0.35,
        })
      },
    })
    const start = performance.now()
    const field = createFringe({ layout, quality, rig })
    const build = Math.round(performance.now() - start)
    const roof = canopyShadow(null, null, quality)
    roof.bind(field.group)
    assert.equal(field.group.children.length, 3)
    const uniforms = field.group.children.map(checkModel)
    rig.update(0.1)
    for (const u of uniforms) {
      assert.equal(u.groveWalkerCount.value, 1)
      assert.equal(u.groveWalker, uniforms[0].groveWalker)
      assert.equal(u.groveWalker.value[0].x, 25)
    }
    const stats = field.stats
    assert(stats.cacheBytes < 17e6 && stats.poolBytes < 1.3e6)
    if (quality === 'high') high = stats.blades
    else assert(stats.blades > high * 0.54 && stats.blades < high * 0.59)
    checkSurface(field, layout)
    const core = profile(field, layout, true)
    const outer = profile(field, layout, false)
    for (const u of uniforms) {
      assert.equal(u.meadowTime.value, 42)
      assert.equal(u.meadowGust.value, 0.35)
    }
    let disposed = 0
    for (const mesh of field.group.children)
      for (const o of [mesh.geometry, mesh.material]) o.addEventListener('dispose', () => disposed++)
    reports.push({
      name,
      quality,
      build,
      blades: stats.blades,
      herbs: stats.rosettes,
      cacheMB: (stats.cacheBytes / 1e6).toFixed(2),
      poolMB: (stats.poolBytes / 1e6).toFixed(2),
      core: core.triangles,
      outer: outer.triangles,
      cpuUs: outer.microseconds,
      KiB: outer.uploadKiB,
    })
    field.dispose()
    field.dispose()
    assert.equal(disposed, 6)
    assert.equal(field.group.children.length, 0)
    assert.equal(rig.count, 0)
    rig.dispose()
    roof.dispose()
  }
}
console.log(
  'Build ms and P95 walking costs. CPU selection and buffer copies only, excluding rendering and driver uploads.',
)
console.table(reports)
