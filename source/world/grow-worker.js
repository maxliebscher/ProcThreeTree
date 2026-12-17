import { grassChunk } from './grass.js'
import { layoutFor } from './layout.js'
import { createSpecimen } from '../prime/create.js'
const extras = [
  'userData',
  'lodGrids',
  'rigLinks',
  'tipCaps',
  'tipSources',
  'branchLayout',
  'rootBuds',
  'rigDetails',
  'leafFrames',
]
function transferGeometry(g) {
  return {
    attributes: Object.fromEntries(
      Object.entries(g.attributes).map(([name, a]) => [name, [a.array, a.itemSize, a.normalized]]),
    ),
    indices: g.index.array,
    extra: Object.fromEntries(extras.filter((k) => g[k] != null).map((k) => [k, g[k]])),
  }
}
function transferTextures(m) {
  return {
    albedo: m.albedo.image.data,
    normal: m.normal.image.data,
    orm: m.orm.image.data,
    n: m.albedo.image.width,
    mips: m.albedo.mipmaps.slice(1).map((l) => l.data),
  }
}
function gather(v, transfers) {
  if (ArrayBuffer.isView(v)) transfers.add(v.buffer)
  else if (v && typeof v === 'object') for (const x of Object.values(v)) gather(x, transfers)
}
self.onmessage = (e) => {
  const { id, input, meadow } = e.data
  try {
    if (meadow) {
      const result = grassChunk(layoutFor(input.id), input.quality, input.strip)
      const transfer = new Set()
      gather(result, transfer)
      self.postMessage({ id, result }, [...transfer])
      return
    }
    const started = performance.now(),
      tree = createSpecimen(input)
    const dto = {
      leaves: tree.stats.leaves,
      bark: transferTextures(tree.maps.bark),
      leaf: transferTextures(tree.maps.leaf),
      wood: transferGeometry(tree.children[0].geometry),
      foliage: transferGeometry(tree.children[1].geometry),
      bounds: [tree.bounds.min.toArray(), tree.bounds.max.toArray()],
    }
    const transfers = new Set()
    gather(dto, transfers)
    self.postMessage({ id, dto, elapsed: performance.now() - started }, [...transfers])
    tree.dispose()
  } catch (err) {
    self.postMessage({ id, error: err.message })
  }
}
