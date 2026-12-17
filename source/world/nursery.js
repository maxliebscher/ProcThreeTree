import { BufferAttribute, BufferGeometry, Box3, Vector3 } from 'three'
import { ThreeJSTreeGen } from '../src/tree.js'
import { createSpecimen } from '../prime/create.js'
import { createMaps } from '../src/maps.js'

function geometry(part) {
  const g = new BufferGeometry()
  for (const [key, a] of Object.entries(part.attributes)) g.setAttribute(key, new BufferAttribute(...a))
  g.setIndex(new BufferAttribute(part.indices, 1))
  Object.assign(g, part.extra)
  return g
}
export function hydrateTree(input, dto) {
  const {
    bounds: [a, b],
    leaves,
    wood,
    foliage,
    bark,
    leaf,
  } = dto
  return new ThreeJSTreeGen(input, {
    geometry: {
      leaves,
      wood: geometry(wood),
      foliage: geometry(foliage),
      bounds: new Box3(new Vector3(...a), new Vector3(...b)),
    },
    bark: createMaps(bark, bark.n, 'bark'),
    leaf: createMaps(leaf, leaf.n, 'leaf'),
  })
}
// Keep inputs separate from objects so each scene gets its own material uniforms.
export function nursery(limit = 3) {
  const queue = [],
    workers = [],
    times = []
  let serial = 0,
    stopped = false
  function dispatch() {
    if (stopped) return
    for (const slot of workers)
      if (!slot.item && queue.length) {
        const item = (slot.item = queue.shift())
        slot.worker.postMessage({ id: item.id, input: item.input, meadow: item.meadow })
      }
  }
  function close() {
    stopped = true
    for (const slot of workers) {
      slot.worker.terminate()
      slot.item?.reject(Error('Loader disposed'))
    }
    for (const item of queue) item.reject(Error('Loader disposed'))
    workers.length = queue.length = 0
  }
  try {
    for (let i = 0; i < limit; i++) {
      const worker = new Worker('grow.js'),
        slot = { worker, item: null }
      worker.onerror = (e) => {
        const item = slot.item
        slot.item = null
        item?.reject(new Error(e.message || 'Tree worker failed to start'))
        close()
      }
      worker.onmessage = ({ data }) => {
        const item = slot.item
        if (!item || item.id !== data.id) return
        slot.item = null
        if (data.error) item.reject(new Error(data.error))
        else if (item.meadow) item.resolve(data.result)
        else {
          try {
            times.push({ species: item.input.species, seed: item.input.seed, ms: data.elapsed })
            item.resolve(hydrateTree(item.input, data.dto))
          } catch (e) {
            item.reject(e)
          }
        }
        dispatch()
      }
      workers.push(slot)
    }
  } catch (e) {
    close()
  }
  return {
    times,
    close,
    meadow(id, quality) {
      if (stopped || !workers.length) return Promise.resolve([])
      return Promise.all(
        [0, 1, 2].map(
          (strip) =>
            new Promise((resolve, reject) => {
              queue.push({ id: ++serial, input: { id, quality, strip }, meadow: true, resolve, reject })
              dispatch()
            }),
        ),
      )
    },
    get(input) {
      if (stopped || !workers.length) return Promise.resolve().then(() => createSpecimen(input))
      return new Promise((resolve, reject) => {
        queue.push({ id: ++serial, input, resolve, reject })
        dispatch()
      })
    },
  }
}
