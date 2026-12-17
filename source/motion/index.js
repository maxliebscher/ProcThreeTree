import { Vector3 } from 'three'
import { structure, stockLeafCenters, stockLeafSources } from './structure.js'
import { createDrive, transform } from './drive.js'
import { grassResponse } from './grass.js'
import { makeConstraint } from './collision.js'
import { createPalette, createDebug } from './render.js'

// Local metres, Y up. Bind the colour, depth and distance materials before
// any distance-transition decorators. Reuse this rig for alternate crowns.
export function createResponse(
  tree,
  { ground = () => 0, maxHeight = 2.8, solidRadius = 0.072, capacity = 4, shared = false } = {},
) {
  if (
    typeof ground !== 'function' ||
    !Number.isFinite(maxHeight) ||
    maxHeight <= 0 ||
    !Number.isFinite(solidRadius) ||
    solidRadius <= 0
  )
    throw RangeError('Invalid branch contact settings.')
  const graph = structure(tree, { ground, maxHeight, solidRadius })
  const drive = createDrive(graph, { capacity })
  const palette = createPalette(graph)
  const grass = grassResponse(drive.controller)
  drive.status.grassActors = 0
  drive.status.paletteBytes = palette.bytes
  const leafBindings = new Map()
  let drawing
  function bindWood(mesh) {
    palette.bind(mesh, graph.vertexJoint,shared)
    return mesh
  }
  function bindLeaves(mesh, { sources, samples } = {}) {
    const geo = mesh.geometry
    if (!leafBindings.has(geo)) {
      const ids = sources ?? stockLeafSources(tree)
      if (ids.length !== geo.attributes.position.count)
        throw RangeError('Custom foliage needs one source ID per vertex.')
      const indices = new Uint16Array(ids.length)
      for (let i = 0; i < ids.length; i++) indices[i] = graph.leafJoint[ids[i]] ?? 0
      leafBindings.set(geo, indices)
      drive.addSamples(samples ?? stockLeafCenters(tree, graph.sources))
    }
    palette.bind(mesh, leafBindings.get(geo), shared)
    return mesh
  }
  // Use persistent attachment IDs before the distance builder releases its
  // temporary source-index table. Far views read the same moving palette.
  function bindReduced(model) {
    const [wood, crown] = model.children
    const source = wood.geometry.getAttribute('sourceIndex')
    const frames = crown.geometry.leafFrames
    const n = crown.geometry.attributes.position.count
    if (!source || !frames || frames.length * 4 !== n * 11)
      throw Error('Bind a reduced tree inside the distance prepare callback.')
    const rings = new Uint16Array(source.count),
      blades = new Uint16Array(n)
    for (let i = 0; i < rings.length; i++) rings[i] = graph.vertexJoint[source.getX(i)] ?? 0
    for (let i = 0; i < n; i += 4) blades.fill(graph.leafJoint[frames[(i / 4) * 11]] ?? 0, i, i + 4)
    palette.bind(wood, rings, true)
    palette.bind(crown, blades, true)
    return model
  }
  function update(seconds, actors = []) {
    const bent = drive.update(seconds, actors)
    if (drive.status.changed) palette.update(bent)
    drive.status.active = grass.update(seconds) || drive.status.active
    drive.status.grassActors = grass.count
    if (drawing?.group.visible) drawing.update()
    return drive.status
  }
  function reset() {
    drive.reset()
    palette.update(false)
    grass.reset()
    drive.status.grassActors = 0
    drawing?.update()
  }
  function debugView() {
    drawing ??= createDebug(graph)
    drawing.update()
    return drawing.group
  }
  function dispose() {
    reset()
    drawing?.dispose()
    drawing = undefined
    palette.dispose()
    grass.dispose()
    leafBindings.clear()
  }
  return {
    bindWood,
    bindLeaves,
    bindReduced,
    bindGrass: grass.bindGrass,
    prepare: drive.prepare,
    upload(renderer) { renderer.initTexture(palette.texture) },
    // Rest-space contacts are ready after prepare(). Use them when planning
    // a walk past a chosen tree, without disturbing a resident's live pose.
    reachablePoints() {
      return graph.active.flatMap(path=>path.flex ? path.samples.map(p=>p.pos) : [])
    },
    update,
    reset,
    dispose,
    debugView,
    status: drive.status,
    controller: drive.controller,
    capsules: graph.capsules,
    constrain: makeConstraint(graph.capsules, ground),
    pointAt(source, point, out = new Vector3()) {
      return transform(graph.joints[graph.leafJoint[source] ?? 0], point, out)
    },
    vertexAt(mesh, index, out = new Vector3()) {
      const { position, tgBendJoint } = mesh.geometry.attributes
      return transform(graph.joints[tgBendJoint.getX(index)], out.fromBufferAttribute(position, index), out)
    },
  }
}
