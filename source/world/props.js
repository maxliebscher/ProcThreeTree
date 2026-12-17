import * as T from 'three'
import { MeshoptSimplifier as simplifier } from 'three/addons/libs/meshopt_simplifier.module.js'
// Scans need their silhouettes near the camera. Elsewhere reuse the same
// texture and vertices, changing only the index buffer. Preserve UV seams.
export async function proxyShapes(mesh, fern) {
  const source = mesh.geometry
  const shapes = (mesh.userData.shapes = [source])
  if (!simplifier.supported) return
  await simplifier.ready
  const { position, uv } = source.attributes
  const pos = new Float32Array(position.count * 3),
    tex = new Float32Array(position.count * 2)
  for (let i = 0; i < position.count; i++) {
    pos[i * 3] = position.getX(i)
    pos[i * 3 + 1] = position.getY(i)
    pos[i * 3 + 2] = position.getZ(i)
    tex[i * 2] = uv.getX(i)
    tex[i * 2 + 1] = uv.getY(i)
  }
  const original = source.index.array
  for (const [fraction, maxError] of fern
    ? [
        [0.46, 0.014],
        [0.18, 0.035],
      ]
    : [
        [0.22, 0.004],
        [0.045, 0.014],
      ]) {
    const size = Math.max(15, Math.round((original.length * fraction) / 3) * 3)
    const [ids, error] = simplifier.simplifyWithAttributes(
      original,
      pos,
      3,
      tex,
      2,
      [0.24, 0.24],
      null,
      size,
      maxError,
      ['RegularizeLight'],
    )
    const g = new T.BufferGeometry()
    for (const name of Object.keys(source.attributes)) g.setAttribute(name, source.attributes[name])
    g.setIndex(new T.BufferAttribute(ids, 1))
    g.boundingSphere = source.boundingSphere.clone()
    g.userData.error = error
    shapes.push(g)
  }
}
export function clusterProps({ name, source, positions, transform, colour, group, cast, quality }) {
  const fern = name === 'fern_02',
    batch = [],
    shape = source.userData.shapes
  const view = new T.Frustum(),
    vp = new T.Matrix4(),
    center = new T.Vector3(),
    eye = new T.Vector3()
  const entries = positions.map((spot) => {
    const matrix = transform(spot)
    const sphere = source.geometry.boundingSphere.clone().applyMatrix4(matrix)
    sphere.radius += 0.018
    return {
      matrix,
      sphere,
      colour: colour(spot).multiplyScalar(fern ? 0.78 : 0.76),
      local: Math.hypot(spot.x, spot.z) < (fern ? 5.8 : 7.6),
      level: -1,
    }
  })
  // A single, cached sun visibility pass keeps offscreen shadows independent
  // of the current level or frustum. The nearer props use the oak's shadow.
  const outer = entries.filter((a) => !a.local).map((a) => a.matrix)
  const last = shape.length - 1
  if (outer.length) cast({ material: source.material, geometry: shape[last] }, outer)
  for (let i = 0; i < shape.length; i++) {
    const mesh = new T.InstancedMesh(shape[i], source.material, entries.length)
    mesh.receiveShadow = true
    mesh.name = name
    mesh.frustumCulled = false
    mesh.setColorAt(0, entries[0].colour)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
    group.add(mesh)
    batch.push({ mesh, count: 0, ids: new Int32Array(entries.length).fill(-1) })
  }
  function update(camera) {
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    view.setFromProjectionMatrix(vp, camera.coordinateSystem, camera.reversedDepth)
    eye.setFromMatrixPosition(camera.matrixWorld)
    for (const b of batch) {
      b.count = 0
      b.dirty = false
      b.mesh.castShadow = false
    }
    const proj = Math.abs(camera.projectionMatrix.elements[5]) * (quality !== 'balanced' ? 1 : 0.68)
    for (let id = 0; id < entries.length; id++) {
      const a = entries[id],
        r = a.sphere.radius
      if (!a.local && !view.intersectsSphere(a.sphere)) continue
      const d = eye.distanceTo(a.sphere.center),
        u = (proj * r) / Math.max(0.05, d)
      if (!a.local && u < 0.0055) continue
      const k = fern ? 0.29 : 0.41,
        h = fern ? 0.083 : 0.102
      const target = u > k * (a.level === 0 ? 0.89 : 1) ? 0 : u > h * (a.level === 1 ? 0.89 : 1) ? 1 : 2
      a.level = Math.min(last, target)
      const b = batch[a.level]
      const j = b.count++
      if (a.local) b.mesh.castShadow = true
      if (b.ids[j] === id) continue
      b.ids[j] = id
      b.mesh.setMatrixAt(j, a.matrix)
      b.mesh.setColorAt(j, a.colour)
      b.dirty = true
    }
    for (const b of batch) {
      b.mesh.visible = b.count > 0
      b.mesh.count = b.count
      if (b.dirty) b.mesh.instanceMatrix.needsUpdate = b.mesh.instanceColor.needsUpdate = true
    }
  }
  return {
    update,
    dispose() {
      for (const b of batch) b.mesh.dispose()
    },
  }
}
