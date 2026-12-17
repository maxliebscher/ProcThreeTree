import { recipeFor, specimens } from '../prime/create.js'
import { grow } from '../src/grow.js'
import { woodProfile } from '../prime/bark/sculpt.js'
import { optionsFor } from '../prime/form.js'
import { Vector3 } from 'three'
import { strict as assert } from 'node:assert'
const a = new Vector3(),
  b = new Vector3(),
  d = new Vector3(),
  e = new Vector3(),
  n = new Vector3(),
  o = new Vector3()
for (const species of Object.keys(specimens))
  for (const seed of [
    undefined,
    ...(process.argv.includes('--full') ? [0, 32, 5454, 832, 151, 99887] : []),
  ]) {
    const p = { ...recipeFor(species, seed), density: 0.08 }
    const { wood: g, foliage } = grow(p, woodProfile(optionsFor(p.seed, p.species, p.heartwood)))
    const { position, normal } = g.attributes
    const [rows, sides] = g.lodGrids
    let inv = 0,
      flat = 0,
      fold = 0,
      bottom = 0,
      cut = 0,
      from = 999,
      to = -1
    const hist = []
    for (let j = 1; j <= rows; j++) {
      const row = j * (sides + 1)
      let down = 0
      for (let i = 0; i < sides; i++) {
        const k = i + row,
          l = k - sides - 1
        a.fromBufferAttribute(position, l)
        b.fromBufferAttribute(position, l + 1)
        d.fromBufferAttribute(position, k)
        e.fromBufferAttribute(position, k + 1)
        n.fromBufferAttribute(normal, k)
        if (d.y < a.y) {
          inv++
          down++
          if (d.y < p.radius * 1.7) bottom++
        }
        if (d.y === a.y) flat++
        const dot = o.subVectors(b, a).cross(e.clone().sub(a)).normalize().dot(n)
        if (dot < 0) {
          fold++
          from = Math.min(j, from)
          to = Math.max(j, to)
          if (d.y < p.radius * 1.7) cut++
        }
      }
      if (down) hist.push(j + ':' + down)
    }
    console.log(
      species,
      p.seed,
      JSON.stringify({ inv, flat, bottom, fold, cut, from, to }),
      hist.slice(0, 6).join(),
    )
    if (process.argv.includes('--enforce')) assert.equal(cut, 0)
    g.dispose()
    foliage.dispose()
  }
