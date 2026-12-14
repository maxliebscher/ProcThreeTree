import * as T from 'three'
import { createTree, createMeshLOD, planTreeLODs } from '../src/index.js'

function compare(a, b) {
  let before = 0,
    after = 0,
    common = 0,
    union = 0
  for (let k = 3; k < a.length; k += 4) {
    before += a[k]
    after += b[k]
    common += Math.min(a[k], b[k])
    union += Math.max(a[k], b[k])
  }
  if (!before || !after) throw Error('Empty tree')
  return {
    areaRatio: +(after / before).toFixed(5),
    overlap: +(common / union).toFixed(5),
  }
}

// Orthographic colour-pass diagnostic, excluding the final impostor.
async function renderCases(cases, profiles) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: false })
  const gl = renderer.getContext()
  const scene = new T.Scene()
  const sun = new T.DirectionalLight(0xffefd7, 3.2)
  sun.position.set(-5, 8, 4)
  scene.add(sun, new T.HemisphereLight(0xdbebff, 0xa69b7a, 2))
  const camera = new T.OrthographicCamera()
  const read = (model, pixels, dest) => {
    scene.add(model)
    renderer.render(scene, camera)
    scene.remove(model)
    gl.readPixels(0, 0, pixels, pixels, gl.RGBA, gl.UNSIGNED_BYTE, dest)
    if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error')
    // Reject a clipped crown instead of accepting a misleading coverage ratio.
    for (let i = 0; i < pixels; i++) {
      for (const p of [i, pixels * (pixels - 1) + i, i * pixels, (i + 1) * pixels - 1]) {
        if (dest[4 * p + 3]) throw Error('Clipped silhouette')
      }
    }
  }
  const observations = []
  for (const [species, seed, variant, options] of cases) {
    const tree = createTree({ resolution: 256, ...options, species, seed })
    // An unknown species can silently resolve to English Oak.
    if (
      tree.recipe.species !== species ||
      tree.parameters.species !== species ||
      tree.recipe.seed !== seed
    )
      throw Error('Unexpected tree recipe for ' + species + ' ' + seed)
    const size = tree.bounds.getSize(new T.Vector3())
    const center = tree.bounds.getCenter(new T.Vector3())
    const radius = 0.6 * Math.max(Math.hypot(size.x, size.z), size.y)
    Object.assign(camera, {
      left: -radius,
      right: radius,
      bottom: -radius,
      top: radius,
      near: 0.01,
      far: 10 * radius,
    })
    camera.updateProjectionMatrix()
    for (const profile of profiles) {
      const plan = planTreeLODs(tree, { profile, count: 3, system: 'depth' })
      const levels = plan.levels.filter((l) => !l.impostor)
      if (levels.length !== 3) throw Error('Expected three mesh levels')
      const mesh = levels.map((l) => {
        const m = l.factor === 1 ? tree : createMeshLOD(tree, l.factor)
        const actual = m.children.reduce((sum, c) => sum + c.geometry.index.count / 3, 0)
        if (actual !== l.triangles || actual !== m.stats.triangles)
          throw Error('Triangle budget mismatch')
        return m
      })
      for (let i = 1; i < mesh.length; i++) {
        // Ortho crop with the same pixel density as a full 720p frame.
        const height = (720 * plan.thresholds[i - 1]) / 100
        const pixels = Math.ceil((2 * radius * height) / size.y)
        renderer.setSize(pixels, pixels)
        const a = new Uint8Array(4 * pixels * pixels)
        const b = new Uint8Array(a.length)
        const views = []
        for (let j = 0; j < 8; j++) {
          const angle = 0.28 + (j * Math.PI) / 4
          camera.position
            .set(Math.sin(angle), 0, Math.cos(angle))
            .multiplyScalar(4 * radius)
            .add(center)
          camera.lookAt(center)
          const snapshot = async (side) => {
            if (j !== 0 || !process.env.THUMBS) return
            const id = [species.replaceAll(' ', '-').toLowerCase(), seed, profile, i, side, variant]
              .filter((v) => v !== undefined)
              .join('-')
            await fetch('/' + id, { method: 'POST', body: renderer.domElement.toDataURL('image/png') })
          }
          read(mesh[i - 1], pixels, a)
          await snapshot('before')
          read(mesh[i], pixels, b)
          await snapshot('after')
          views.push(compare(a, b))
        }
        const ratios = views.map((v) => v.areaRatio)
        observations.push({
          species,
          seed,
          variant,
          profile,
          to: i,
          height: +height.toFixed(1),
          triangles: mesh.map((m) => m.stats.triangles),
          mean: +(ratios.reduce((a, b) => a + b, 0) / ratios.length).toFixed(5),
          min: Math.min(...ratios),
          max: Math.max(...ratios),
          views,
        })
      }
      for (const m of mesh) if (m !== tree) m.dispose()
    }
    tree.dispose()
    await fetch('/progress', { method: 'POST', body: ['Checked', species, seed, variant].join(' ') })
  }
  renderer.dispose()
  return observations
}

export function summary(observations) {
  const views = observations.flatMap(({ species, seed, profile, to, views }) =>
    views.map(({ areaRatio, overlap }, angle) => ({
      species,
      seed,
      profile,
      to,
      angle,
      jump: Math.abs(1 - areaRatio),
      overlap,
    })),
  )
  const average = (key) => views.reduce((sum, v) => sum + v[key], 0) / views.length
  return {
    pairs: views.length,
    jump: average('jump'),
    overlap: average('overlap'),
    worstJump: views.reduce((a, b) => (a.jump > b.jump ? a : b)),
    worstOverlap: views.reduce((a, b) => (a.overlap < b.overlap ? a : b)),
  }
}

export async function measure(cases, check, profiles = ['game', 'mobile']) {
  try {
    const rows = await renderCases(cases, profiles)
    const result = summary(rows)
    await fetch('/progress', { method: 'POST', body: JSON.stringify(result) })
    check?.(rows, result)
    await fetch('/result', { method: 'POST', body: 'PASS ' + JSON.stringify(rows) })
  } catch (error) {
    await fetch('/result', { method: 'POST', body: 'FAIL ' + (error.stack ?? error) })
  }
}
