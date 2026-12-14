import test from 'node:test'
import assert from 'node:assert/strict'
import { createTree, createMeshLOD } from '../src/index.js'

const trees = [
  ['English Oak', 413, 0.88],
  ['Field Maple', 86061, 0.78],
  ['Silver Birch', 6132, 0.61],
  ['European Hornbeam', 3126, 0.69],
  ['Sweet Chestnut', 6938, 0.94],
  ['Black Alder', 16227, 0.96],
  ['European Beech', 316, 0.82],
]
test('dormant field trees keep distant shoots within the leafy triangle budget', () => {
  for (const [species, seed, surfaceRoots] of trees) {
    const settings = {
      species,
      seed,
      surfaceRoots,
      resolution: 128,
      sprayLOD: true,
      openGrown: species === 'English Oak',
    }
    const source = createTree(settings),
      bare = createTree({ ...settings, habit: 'winter' })
    let last = Infinity
    for (const factor of [0.075, 0.019, 0.0035]) {
      const green = createMeshLOD(source, factor),
        winter = createMeshLOD(bare, factor)
      const g = winter.children[0].geometry
      const { twigEdge, position } = g.attributes
      assert.equal(g.index.count / 3, winter.stats.triangles)
      assert.ok(
        winter.stats.triangles < Math.min(last, green.stats.triangles),
        species + ' at ' + factor,
      )
      last = winter.stats.triangles
      let pairs = 0
      for (let i = 0; i < position.count; i++) {
        if (twigEdge.getW(i) === 0) continue
        assert.equal(twigEdge.getW(i), -1)
        assert.equal(twigEdge.getW(i + 1), 1)
        for (let k = 0; k < 3; k++) {
          const mid = (j) => position.getComponent(j, k) - twigEdge.getComponent(j, k)
          assert.ok(Math.abs(mid(i) - mid(i + 1)) < 0.00001)
        }
        pairs++
        i++
      }
      assert.ok(pairs > 1000, species + ' twig pairs')
      green.dispose()
      winter.dispose()
    }
    source.dispose()
    bare.dispose()
  }
})
