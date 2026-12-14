// ENTRY=test/canopy-motion.js node test/gpu.js
// Measure linear light on black, since a resolved alpha channel also
// includes the fragment alpha that produced the multisample mask.
import * as T from 'three'
import { createTree, createMeshLOD } from '../src/index.js'

const dim = 288
function difference(a, b) {
  let sum = 0
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i])
  return sum
}

// A straight edge sweeping one pixel changes monotonically. A very thin
// feature can enter a pixel, disappear and then enter the next. Count
// only the excess change over the difference between the endpoints.
function sweep(renderer, scene, camera, angle) {
  const gl = renderer.getContext()
  const buffers = [0, 1, 2].map(() => new Uint8Array(4 * dim * dim))
  const view = new T.Vector3(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(23)
  const right = new T.Vector3(Math.cos(angle), 0, -Math.sin(angle))
  let total = 0,
    change = 0,
    previous
  for (let i = 0; i <= 8; i++) {
    const c = new T.Vector3(0, 5.58, 0).addScaledVector(right, (i * camera.right) / (4 * dim))
    camera.position.copy(c).add(view)
    camera.lookAt(c)
    renderer.render(scene, camera)
    const target = buffers[i ? 1 + (i % 2) : 0]
    gl.readPixels(0, 0, dim, dim, gl.RGBA, gl.UNSIGNED_BYTE, target)
    if (i) change += difference(previous, target)
    for (let k = 0; k < target.length; k += 4) total += target[k]
    previous = target
  }
  if (!total || gl.getError()) throw Error('Empty frame or GL readback error')
  return {
    area: total / 9 / 255,
    excess: (9 * (change - difference(buffers[0], previous))) / (8 * total),
  }
}

function run() {
  const renderer = new T.WebGLRenderer({ antialias: true })
  const gl = renderer.getContext()
  const samples = gl.getParameter(gl.SAMPLES)
  renderer.setSize(dim, dim)
  const tree = createTree({
    species: 'Weeping Willow',
    resolution: 128,
    habit: 'winter',
    shootLOD: true,
  })
  const material = tree.children[0].material
  const compile = material.onBeforeCompile
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      'gl_FragColor.rgb = vec3(1.0);',
    )
  }
  const scene = new T.Scene()
  const observations = []
  for (const [factor, pixels] of [
    [0.038, 189],
    [0.012, 119],
    [0.003, 78],
  ]) {
    const lod = createMeshLOD(tree, factor)
    scene.add(lod)
    const r = (dim * 11) / (2 * pixels)
    const camera = new T.OrthographicCamera(-r, r, r, -r, 0.1, 80)
    for (const angle of [0.28, 1.08, 1.91, 2.77]) {
      const draw = (active) => {
        material.alphaToCoverage = active
        material.needsUpdate = true
        return sweep(renderer, scene, camera, angle)
      }
      const raw = draw(false),
        filtered = draw(true)
      observations.push({ factor, pixels, angle, raw, filtered })
    }
    scene.remove(lod)
    lod.dispose()
  }
  tree.dispose()
  renderer.dispose()
  const avg = (key) => observations.reduce((s, v) => s + v[key].excess, 0) / observations.length
  const area = observations.reduce((s, v) => s + v.filtered.area / v.raw.area, 0) / observations.length
  if (samples >= 4 && (avg('filtered') >= avg('raw') * 0.75 || area < 0.74 || area > 1.3))
    throw Error('Unexpected motion or coverage loss ' + JSON.stringify(observations))
  return { samples, area, raw: avg('raw'), filtered: avg('filtered'), observations }
}

try {
  const result = run()
  fetch('/result', { method: 'POST', body: 'PASS ' + JSON.stringify(result) })
} catch (e) {
  fetch('/result', { method: 'POST', body: 'FAIL ' + e.stack })
}
