import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Matrix4 } from 'three'
import {
  rootType,
  rootTypes,
  rootMesh,
  rootSiteSettings,
  createRootSite,
  createTree,
  grow,
  createMeshLOD,
  createTreeRig,
  rules,
  assetCatalog,
} from '../src/index.js'
import { partKey, prepare, hydrate } from '../editor/parts.js'
import { plantProject, readProject } from '../editor/projects.js'
import { importRootProp } from '../editor/root-import.js'

const oak = { species: 'English Oak', seed: 42, resolution: 128, branches: 6, forks: 3, density: 0.4 }
const bank = {
  slope: 23,
  heading: 115,
  props: [
    { kind: 'rock', width: 2.8, height: 1.15, depth: 2.7, lift: -0.4, seed: 42 },
    { kind: 'box', x: 1.3, height: 0.62 },
  ],
}
const near = (a, b, tol = 2e-5) => assert.ok(Math.abs(a - b) < tol, a + ' != ' + b)
const importFile = (name, data) => importRootProp(new File([data], name))

test('Root site uses actual upper triangles, slope and vertical walls in planting coordinates', () => {
  const s = createRootSite({
    slope: 45,
    heading: 90,
    props: [
      { kind: 'box', width: 2, height: 2, depth: 2 },
      { kind: 'ramp', width: 2, height: 1, depth: 2, lift: 1.75 },
    ],
  })
  near(s.seat, 2.25)
  near(s.height(0, 0), 0)
  near(s.height(0.5, 0), 0.25)
  near(s.height(-0.97, 0), -0.25)
  near(s.floor(3, 4), 1.75)
  near(s.height(3, 4), 1.75)
  near(s.wall(new Vector3(1.1, -1, 0), new Vector3(1, 0, 0), 0.1, 0.6).x, 1)
  near(s.closest(new Vector3(0.94, -1, 0), 0.15).x, 1)
  assert.equal(s.closest(new Vector3(0.94, -1, 0), 0.01), null)
  assert.equal(s.wall(new Vector3(1.1, 1, 0), new Vector3(1, 0, 0), 0.1, 0.6), null)
  s.dispose()
  const curved = createRootSite({ props: [{ kind: 'sphere', width: 2, height: 2, depth: 2 }] })
  const hit = curved.wall(new Vector3(1, -1.6, 0), new Vector3(1, 0, 0), 0.5, 0.8)
  near(hit.x, 0.8, 0.006)
  assert.ok(curved.height(hit.x, hit.z) > hit.y + 1)
  curved.dispose()
})

test('Tilted and Z-up props preserve source coordinates and seat their rotated base', async () => {
  const p = await importFile(
    'ledge.OBJ',
    'v 12 5 1\nv 16 5 1\nv 16 9 1\nv 14 7 1\nv 12 9 1\nf -5 -4 -3 -2 -1',
  )
  const config = {
    slope: 30,
    props: [{ ...p, width: 2, height: 2, x: 1.2, pitch: -90, yaw: 35, lift: 0.45 }],
  }
  const site = createRootSite(config)
  const { matrix, geometry } = site.props[0]
  assert.equal(geometry.index.count, 9)
  near(geometry.boundingBox.min.y, site.floor(1.2, 0) + 0.45)
  near(matrix.determinant(), 0.125)
  const inverse = new Matrix4().copy(matrix).invert()
  const pt = new Vector3()
  for (let i = 0; i < geometry.attributes.position.count; i++) {
    pt.fromBufferAttribute(geometry.attributes.position, i).applyMatrix4(inverse)
    near(pt.z, 1)
    assert.ok(pt.x >= 11.999 && pt.x <= 16.001 && pt.y >= 4.999 && pt.y <= 9.001)
  }
  site.dispose()
  const recipe = rules({ ...oak, rootSite: config })
  assert.deepEqual(
    readProject(JSON.parse(JSON.stringify(plantProject(recipe)))).rootSite,
    recipe.rootSite,
  )
  assert.notEqual(partKey('geometry', recipe), partKey('geometry', rules(oak)))
  for (const k of ['bark', 'leaf']) assert.equal(partKey(k, recipe), partKey(k, rules(oak)))
  const { data, buffers } = prepare('geometry', recipe)
  const restored = hydrate('geometry', recipe, structuredClone(data, { transfer: buffers }))
  assert.equal(restored.wood.userData.rootSite.type, 'heart')
  assert.equal(restored.wood.attributes.rootPin.getX(0), 1)
})

function glbFixture() {
  const bin = Buffer.alloc(44)
  ;[0, 0, 0, 0, 0, 1, 2, 1, 1].forEach((v, i) => bin.writeFloatLE(v, 4 * i))
  ;[0, 1, 2].forEach((v, i) => bin.writeUInt16LE(v, 36 + 2 * i))
  let json = JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, count: 3, type: 'VEC3', componentType: 5126 },
      { bufferView: 1, count: 3, type: 'SCALAR', componentType: 5123 },
    ],
    images: [{ uri: 'missing.png' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    nodes: [
      { children: [1], translation: [13, 8, -1] },
      { mesh: 0, scale: [-2, 1, 1] },
    ],
    scenes: [{ nodes: [0] }],
  })
  json = json.padEnd(4 * Math.ceil(json.length / 4))
  const header = Buffer.alloc(20),
    chunk = Buffer.alloc(8)
  ;[0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a].forEach((v, i) =>
    header.writeUInt32LE(v, 4 * i),
  )
  chunk.writeUInt32LE(bin.length)
  chunk.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([header, Buffer.from(json), chunk, bin])
}

test('GLB scene transforms, STL and malformed mesh rejection', async () => {
  const prop = await importFile('stone.glb', glbFixture())
  near(prop.width, 4)
  const s = createRootSite({ props: [prop] })
  const src = new Vector3()
    .fromBufferAttribute(s.props[0].geometry.attributes.position, 0)
    .applyMatrix4(s.props[0].matrix.clone().invert())
  near(src.distanceTo(new Vector3(13, 8, -1)), 0)
  s.dispose()
  const ascii =
    'solid slope\nfacet normal 0 1 0\nouter loop\nvertex 0 0 0\nvertex 0 1 1\nvertex 2 0 1\nendloop\nendfacet\nendsolid slope'
  near((await importFile('slope.stl', ascii)).width, 2)
  const stl = Buffer.alloc(134)
  stl.writeUInt32LE(1, 80)
  stl.writeFloatLE(3, 108)
  stl.writeFloatLE(1, 128)
  near((await importFile('slope.stl', stl)).width, 3)
  await assert.rejects(importFile('bad.stl', Buffer.alloc(90, 255)), /header/)
  await assert.rejects(importFile('bad.glb', stl), /glTF/)
  await assert.rejects(importFile('bad.obj', 'v 1 2 3\nf 1 2 3'), /missing/)
  assert.throws(() => rootMesh([0, 0, 0, 1, 1, 1, 2, 2, 2], [0, 1, 2]), /degenerate/)
  assert.throws(() => rootMesh([0, 0, 0], [0, 1, 2]), /face/)
  assert.throws(() => rootSiteSettings({ props: Array(13).fill(prop) }), /12 props/)
  assert.throws(() => rootSiteSettings({ slope: 61 }), /slope/)
  assert.throws(
    () => rootSiteSettings({ props: [{ kind: 'mesh', source: { xyz: 'abcd', tri: 'abcd' } }] }),
    /incomplete/,
  )
  assert.throws(() => rootSiteSettings({ props: [{ kind: 'mesh', url: 'test.glb' }] }), /unknown/)
  assert.equal(rules({ species: 'Granite Boulder', rootSite: true }).rootSite, undefined)
  assert.equal(rules({ ...oak, habit: 'uprooted', rootSite: true }).rootSite, undefined)
})

function inspectRoots(wood, fn) {
  const { lodGrids: g, rigLinks: links, attributes: a } = wood
  let off = 0,
    roots = 0
  for (let k = 0; k < g.length; k += 3) {
    const end = off + (g[k] + 1) * (g[k + 1] + 1)
    if (links[k] < 0) {
      roots++
      assert.ok(a.rootPin.array.subarray(off, end).every((v) => v === 1))
      fn?.(off, end, k)
    }
    off = end
  }
  assert.ok(roots >= wood.userData.rootSite.primary)
  assert.ok(off <= a.position.count)
  assert.ok(wood.index.array.every((i) => i < a.position.count))
  for (const a of Object.values(wood.attributes)) assert.ok(a.array.every(Number.isFinite))
}

test('Species rules retain specialised structures, crown and stable terrain samples', () => {
  const expected = {
    'English Oak': 'heart',
    'Norway Spruce': 'plate',
    'Scots Pine': 'sinker',
    Kapok: 'buttress',
    'Coconut Palm': 'fibrous',
    'Red Mangrove': 'stilt',
    'Walking Palm': 'stilt',
    'Grey Mangrove': 'breathing',
    'Black Mangrove': 'breathing',
    'Indian Banyan': 'aerial',
    'Bald Cypress': 'knees',
    Bearberry: 'shrub',
  }
  for (const a of assetCatalog)
    if (a.isTree || a.kind === 'shrub') assert.ok(rootTypes[rootType(a.name)], a.name)
  for (const [species, type] of Object.entries(expected)) {
    const base = { ...oak, species }
    const before = grow(base),
      { wood, foliage } = grow({ ...base, rootSite: bank })
    assert.equal(wood.userData.rootSite.type, type, species)
    assert.equal(before.wood.hasAttribute('rootPin'), false)
    assert.ok(
      foliage.attributes.position.array.every(
        (v, i) => v === before.foliage.attributes.position.array[i],
      ),
      species + ' canopy moved',
    )
    assert.equal(before.foliage.attributes.position.count, foliage.attributes.position.count)
    inspectRoots(wood)
    if (['breathing', 'aerial', 'knees', 'stilt'].includes(type)) {
      const count = wood.rigLinks.filter((v, i) => i % 3 === 0 && v < 0).length
      const { primary, forks, anchors } = wood.userData.rootSite
      assert.ok(count > primary + forks + anchors, species + ' native roots missing')
    }
  }
})

test('Thin spruce laterals stay visible around the rounded face of a boulder', () => {
  const prop = {
    kind: 'rock',
    stone: 'Granite Boulder',
    seed: 42,
    width: 5.35189,
    height: 3.90993,
    depth: 4.46453,
    x: 0.41595,
    z: 0.13865,
    lift: -0.74871,
    yaw: 14,
  }
  const rootSite = { props: [prop], reach: 1.37, exposure: 0.72, branching: 0.9 }
  const { wood } = grow({ ...oak, species: 'Norway Spruce', rootSite })
  const site = createRootSite(rootSite)
  const point = new Vector3(),
    center = new Vector3(prop.x, 0, prop.z),
    out = new Vector3()
  let onFace = 0
  inspectRoots(wood, (start, end, k) => {
    const ring = wood.lodGrids[k + 1] + 1
    for (let i = start + ring; i < end - ring; i += ring) {
      // Probe inwards from outside the stone at each vertex height. At
      // least part of the section should emerge, even below an overhang.
      let visible = false,
        face = false
      for (let j = 0; j < ring - 1; j++) {
        point.fromBufferAttribute(wood.attributes.position, i + j)
        if (point.y < -site.seat + 0.06 || point.y > site.height(point.x, point.z) - 0.001) {
          visible = true
          break
        }
        out.copy(point).sub(center).setY(0).normalize()
        const hit = site.wall(point, out, prop.width, 1)
        if (!hit || point.sub(hit).dot(out) >= -0.001) {
          visible = true
          face = !!hit
          break
        }
      }
      assert.ok(visible, 'Entire root section inside granite at vertex ' + i)
      if (face) onFace++
    }
  })
  assert.ok(onFace > 30)
  site.dispose()
})

test('Growth follows terrain and reuses the original seed when props are edited', () => {
  const cfg = { ...oak, rootSite: bank }
  const a = grow(cfg).wood,
    b = grow({ ...cfg, rootSite: { ...bank, props: [] } }).wood
  const s = createRootSite(bank),
    p = a.attributes.position
  for (let i = 0; i <= a.lodGrids[1]; i++) near(p.getY(i), s.height(p.getX(i), p.getZ(i)))
  const start = (a.lodGrids[0] + 1) * (a.lodGrids[1] + 1)
  assert.ok(
    p.array
      .slice(start * 3, (start + 180) * 3)
      .some((v, i) => i % 3 !== 1 && Math.abs(v - b.attributes.position.array[start * 3 + i]) > 0.001),
  )
  assert.deepEqual(p.array, grow(cfg).wood.attributes.position.array)
  assert.ok(a.userData.rootSite.forks > 0)
  assert.equal(grow({ ...cfg, rootSite: { ...bank, branching: 0 } }).wood.userData.rootSite.forks, 0)
  assert.ok(b.userData.rootSite.anchors > 0)
  s.dispose()
})

test('LOD, rigging, vertex shaders and drawn trunks respect anchored geometry', () => {
  const cfg = {
    ...oak,
    rootSite: bank,
    branchSketch: {
      trunk: {
        points: [
          [0.02, 0.3, 0],
          [-0.08, 0.56, 0.035],
          [0, 0.9, 0],
        ],
      },
    },
  }
  const tree = createTree(cfg),
    lod = createMeshLOD(tree, 0.07),
    rig = createTreeRig(tree),
    game = createTreeRig(tree, { profile: 'game' })
  try {
    const wood = tree.getObjectByName('bark').geometry
    const { skinIndex, skinWeight } = rig.getObjectByName('bark').geometry.attributes
    const low = lod.getObjectByName('bark').geometry
    assert.ok(low.attributes.rootPin.array.some((v) => v === 1))
    assert.ok(low.index.count < wood.index.count)
    const skin = game.getObjectByName('bark').geometry.attributes
    for (let j = 0; j < skin.position.count; j++)
      if (skin.rootPin.getX(j) === 1) {
        assert.equal(skin.skinIndex.getX(j), 0)
        assert.equal(skin.skinWeight.getX(j), 1)
      }
    const warped = grow({ ...cfg, shader: 'gale' }).wood
    inspectRoots(wood, (start, end) => {
      for (let j = start; j < end; j++) {
        assert.equal(skinIndex.getX(j), 0)
        assert.equal(skinWeight.getX(j), 1)
      }
      assert.deepEqual(
        warped.attributes.position.array.subarray(start * 3, end * 3),
        wood.attributes.position.array.subarray(start * 3, end * 3),
      )
    })
  } finally {
    game.dispose()
    rig.dispose()
    lod.dispose()
    tree.dispose()
  }
})
