import { createSpecimen, recipeFor } from '../prime/create.js'
import { seatSprays } from '../prime/sprays.js'
import { strict as assert } from 'node:assert'
import { createMeshLOD } from '../src/lod.js'
import { createNeedles } from '../prime/needles/index.js'
for (const seed of [2203, 434, 0, 729, 7890, 27164]) {
  const p = recipeFor('Norway Spruce', seed)
  p.resolution = 256
  p.barkResolution = 256
  const t = createSpecimen(p)
  const a = createNeedles(t, { budget: 110000 })
  const levels = [0.177, 0.045, 0.009].map((f) => createMeshLOD(t, f))
  for (const level of levels) seatSprays(level.children[1].geometry)
  const lo = [a.leaf, ...levels.map((l) => l.children[1])].map((m) => {
    m.geometry.computeBoundingBox()
    return m.geometry.boundingBox.min.y.toFixed(3)
  })
  console.log(seed, lo.join(','), a.stats.needles, a.stats.sources)
  assert.ok(lo.every((v) => Number(v) >= 0))
  a.dispose()
  for (const l of levels) l.dispose()
  t.dispose()
}
