import test from 'node:test'
import assert from 'node:assert/strict'
import { createTree, rules } from '../src/index.js'
import { noiseSource } from '../src/noise.js'
import { barkField } from '../src/bark.js'
import { partKey } from '../editor/parts.js'

for (const species of ['English Oak', 'Weeping Willow', 'Sweet Chestnut']) {
  test(species + ' mature grain tiles, stays oriented and invalidates only wood', () => {
    const options = { species, resolution: 128, seed: 413, matureBark: true, openGrown: true }
    const p = rules(options)
    const old = rules({ ...options, matureBark: false })
    assert.equal(p.matureBark, true)
    assert.ok(!('matureBark' in old))
    for (const part of ['geometry', 'bark']) assert.notEqual(partKey(part, p), partKey(part, old))
    assert.equal(partKey('leaf', p), partKey('leaf', old))
    const sample = barkField(p.barkType, noiseSource(p.seed + 13), p.scars, p)
    for (let i = 0; i < 384; i++) {
      const x = i / 383,
        y = 0.173 - ((i * 73) % 401) / 401
      const a = { ...sample(x, y) }
      for (const b of [
        [x + 1, y],
        [x, y + 1],
      ]) {
        const c = sample(...b)
        for (const key of ['relief', 'stain', 'groove', 'face', 'fleck'])
          assert.ok(Math.abs(a[key] - c[key]) < 1e-8, key + ' seam')
      }
    }
    const tree = createTree(options)
    const g = tree.children[0].geometry
    const { joint, uv } = g.attributes
    for (const a of [joint, uv]) assert.ok(a.array.every(Number.isFinite))
    const [rows, sides] = g.lodGrids
    for (let j = 0; j <= rows; j++) {
      const a = j * (sides + 1),
        b = a + sides
      const turns = uv.getX(b) - uv.getX(a)
      assert.ok(turns > 0.5 && Math.abs(turns - Math.round(turns)) < 1e-5)
      assert.ok(Math.abs(uv.getY(b) - uv.getY(a)) < 1e-5)
    }
    for (let i = 0; i < rows * sides * 6; i += 3) {
      const a = g.index.getX(i),
        b = g.index.getX(i + 1),
        c = g.index.getX(i + 2)
      const area =
        (uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) -
        (uv.getY(b) - uv.getY(a)) * (uv.getX(c) - uv.getX(a))
      assert.ok(area > 0, 'folded grain')
    }
    tree.dispose()
  })
}

test('mature wood leaves other species and donor bark untouched', () => {
  for (const recipe of [
    { species: 'Silver Birch' },
    { species: 'English Oak', barkSource: 'Silver Birch' },
  ]) {
    const options = { ...recipe, resolution: 128, seed: 19 }
    const sample = createTree({ ...options, matureBark: true })
    const base = createTree(options)
    for (const name of ['position', 'uv', 'joint'])
      assert.deepEqual(
        sample.children[0].geometry.attributes[name].array,
        base.children[0].geometry.attributes[name].array,
      )
    assert.deepEqual(sample.maps.bark.albedo.image.data, base.maps.bark.albedo.image.data)
    sample.dispose()
    base.dispose()
  }
})
