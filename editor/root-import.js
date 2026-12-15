import { Matrix4, Quaternion, Vector3, Vector2, ShapeUtils } from 'three'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { rootMesh, siteLimits } from '../src/root-site.js'

const invalid = (msg) => {
  throw new Error(msg)
}
const tooLarge = () => invalid('Use a collision proxy with up to 60,000 triangles and 60,000 vertices.')
function builder() {
  const xyz = [],
    tri = [],
    ids = new Map()
  function add(v) {
    if (!Number.isFinite(v.x + v.y + v.z)) invalid('Invalid vertex in mesh.')
    const key = v.x + ',' + v.y + ',' + v.z
    if (ids.has(key)) return ids.get(key)
    const id = xyz.length / 3
    if (id >= siteLimits.vertices) tooLarge()
    xyz.push(v.x, v.y, v.z)
    ids.set(key, id)
    return id
  }
  function face(a, b, c) {
    if (!a || !b || !c) invalid('Invalid triangle in mesh.')
    if (tri.length >= siteLimits.triangles * 3) tooLarge()
    tri.push(add(a), add(b), add(c))
  }
  return {
    face,
    finish(name) {
      if (!tri.length) invalid('No triangles in the selected file.')
      return rootMesh(xyz, tri, name)
    },
  }
}

function obj(text, out) {
  const points = []
  for (const line of text.split(/\r?\n/)) {
    const [kind, ...values] = line.split('#', 1)[0].trim().split(/\s+/)
    if (kind === 'v') {
      if (points.length > siteLimits.triangles * 3) tooLarge()
      points.push(new Vector3(+values[0], +values[1], +values[2]))
    } else if (kind === 'f') {
      if (values.length < 3 || values.length > 4096)
        invalid('Triangulate the OBJ faces before importing.')
      const pts = values.map((item) => {
        const i = Number(item.split('/', 1)[0])
        return (
          points[i < 0 ? points.length + i : i - 1] ?? invalid('OBJ face references a missing vertex.')
        )
      })
      if (pts.length === 3) {
        out.face(...pts)
        continue
      }
      // Project onto the dominant plane for concave polygons.
      const n = new Vector3(),
        v = new Vector3()
      for (let i = 0; i < pts.length; i++) n.add(v.crossVectors(pts[i], pts[(i + 1) % pts.length]))
      const axis = ['x', 'y', 'z'].sort((a, b) => Math.abs(n[a]) - Math.abs(n[b]))
      const flat = pts.map((p) => new Vector2(p[axis[0]], p[axis[1]]))
      const reverse = ShapeUtils.isClockWise(flat)
      for (const [a, b, c] of ShapeUtils.triangulateShape(flat, []))
        out.face(pts[a], pts[reverse ? c : b], pts[reverse ? b : c])
    }
  }
}

// Read the geometry subset of GLB 2.0. Avoid loading material images,
// resolving external buffers or evaluating extensions from a reference prop.
function glb(buffer, out) {
  const bytes = new DataView(buffer)
  const word = (i) => bytes.getUint32(i, true)
  if (
    bytes.byteLength < 28 ||
    word(0) !== 0x46546c67 ||
    word(4) !== 2 ||
    word(8) !== bytes.byteLength ||
    word(16) !== 0x4e4f534a
  )
    invalid('Expected a binary glTF 2.0 file.')
  const end = 20 + word(12)
  if (
    end + 8 > bytes.byteLength ||
    word(end + 4) !== 0x004e4942 ||
    end + 8 + word(end) > bytes.byteLength
  )
    invalid('Use a self-contained GLB with embedded geometry.')
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, word(12))))
  const data = new DataView(buffer, end + 8, word(end))
  function accessor(id, position) {
    const a = json.accessors?.[id],
      b = json.bufferViews?.[a?.bufferView]
    const size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a?.componentType]
    if (
      !a ||
      !b ||
      b.buffer !== 0 ||
      b.extensions?.EXT_meshopt_compression ||
      a.sparse ||
      !size ||
      (position
        ? a.type !== 'VEC3' || a.componentType !== 5126
        : a.type !== 'SCALAR' || a.componentType === 5126)
    )
      invalid('Use an uncompressed static GLB with float positions.')
    const item = size * (position ? 3 : 1),
      stride = b.byteStride ?? item,
      offset = b.byteOffset ?? 0,
      start = a.byteOffset ?? 0
    if (
      ![a.count, stride, offset, start, b.byteLength].every((x) => Number.isSafeInteger(x) && x >= 0) ||
      !a.count ||
      stride < item ||
      offset + b.byteLength > data.byteLength ||
      start + (a.count - 1) * stride + item > b.byteLength
    )
      invalid('Invalid GLB geometry bounds.')
    if (a.count > siteLimits.triangles * 3) tooLarge()
    return {
      count: a.count,
      read(i) {
        if (i >= a.count) invalid('Invalid GLB vertex index.')
        const j = offset + start + i * stride
        if (!position)
          return size === 1 ? data.getUint8(j) : size === 2 ? data.getUint16(j, true) : wordAt(j)
        return new Vector3(
          data.getFloat32(j, true),
          data.getFloat32(j + 4, true),
          data.getFloat32(j + 8, true),
        )
      },
    }
    function wordAt(j) {
      return data.getUint32(j, true)
    }
  }
  const seen = new Set()
  function walk(id, parent, depth) {
    const node = json.nodes?.[id]
    if (!node || depth > 128 || seen.has(id)) invalid('Invalid GLB hierarchy.')
    seen.add(id)
    if (node.skin != null || node.extensions?.EXT_mesh_gpu_instancing)
      invalid('Bake skinned or instanced geometry before import.')
    const local = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
          new Vector3(...(node.translation ?? [0, 0, 0])),
          new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
          new Vector3(...(node.scale ?? [1, 1, 1])),
        )
    const world = parent.clone().multiply(local)
    if (node.mesh != null)
      for (const prim of json.meshes[node.mesh].primitives) {
        if ((prim.mode ?? 4) !== 4) continue
        if (prim.extensions?.KHR_draco_mesh_compression || prim.targets)
          invalid('Use uncompressed geometry without morph targets.')
        const pos = accessor(prim.attributes.POSITION, true),
          idx = prim.indices == null ? null : accessor(prim.indices, false)
        const vertex = (i) => pos.read(idx ? idx.read(i) : i).applyMatrix4(world)
        const count = idx?.count ?? pos.count
        if (count % 3) invalid('Incomplete GLB triangle list.')
        const reverse = world.determinant() < 0
        for (let i = 0; i < count; i += 3)
          out.face(vertex(i), vertex(i + (reverse ? 2 : 1)), vertex(i + (reverse ? 1 : 2)))
      }
    for (const child of node.children ?? []) walk(child, world, depth + 1)
  }
  for (const id of json.scenes?.[json.scene ?? 0]?.nodes ?? []) walk(id, new Matrix4(), 0)
}

export async function importRootProp(file) {
  if (file.size > 24 * 1024 * 1024) invalid('Use a prop file up to 24 MiB.')
  const out = builder()
  if (/\.obj$/i.test(file.name)) obj(await file.text(), out)
  else if (/\.glb$/i.test(file.name)) glb(await file.arrayBuffer(), out)
  else if (/\.stl$/i.test(file.name)) {
    const data = await file.arrayBuffer()
    if (data.byteLength < 84) invalid('Incomplete STL file.')
    const n = new DataView(data).getUint32(80, true)
    if (n * 50 + 84 === data.byteLength) {
      if (n > siteLimits.triangles) tooLarge()
    }
    // Normalize the ASCII header before passing it to STLLoader. Its
    // binary fallback allocates buffers based on the count at byte 80.
    const binary = n * 50 + 84 === data.byteLength
    const content = binary ? data : new TextDecoder().decode(data).trimStart()
    if (!binary && !/^solid\b/.test(content)) invalid('Invalid STL header or triangle count.')
    const g = new STLLoader().parse(content)
    const p = g.attributes.position
    if (p.count % 3) invalid('Incomplete STL triangles.')
    for (let i = 0; i < p.count; i += 3)
      out.face(...[i, i + 1, i + 2].map((j) => new Vector3().fromBufferAttribute(p, j)))
    g.dispose()
  } else invalid('Choose a GLB, OBJ or STL prop.')
  return out.finish(file.name.replace(/\.[^.]+$/, ''))
}
