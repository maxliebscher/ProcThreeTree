import { supportsOpenCrown } from './open-grown.js'
import { sprayAtlas } from './broadleaf-sprays.js'
import { shootAtlas } from './shoot-atlas.js'
import { planShoots, shootPaths, buildShoots, twigEdges, bendTest, winterBundles } from './shoot-lod.js'
import { shadeGeometry } from './shader/bake.js'
import { mountPoint } from './attachments.js'
import { sortLeafDraw } from './leaf-opacity.js'
import { leafWind } from './leaf-wind.js'
import { proceduralModel, reducedLeafWriter } from './leaf-transforms.js'
import * as T from 'three'
import { isPatchMesh, cardLayouts } from './plants/catalog.js'
import { cardGeometry } from './grow.js'
import { createImpostor, impostorSystems } from './impostor.js'

// A reduced twig can lose its arch, or disappear altogether on Mobile.
// Keep sprays and sparse shrub flowers attached to the surviving fork.
function shootAnchors(wood, crown) {
  const paths = []
  const p = wood.attributes.position
  const a = new T.Vector3(),
    b = new T.Vector3(),
    point = new T.Vector3()
  function ring(out, path, row) {
    const { start, rows, cols, h } = path
    const base = start + Math.round((row * rows) / h) * (cols + 1)
    out.setScalar(0)
    for (let k = 0; k < cols; k++) out.add(point.fromBufferAttribute(p, base + k))
    return out.divideScalar(cols)
  }
  function at(i) {
    let id = crown.rigLinks[2 * i],
      t = crown.rigLinks[2 * i + 1]
    if (!paths[id]) {
      t = wood.rigLinks[id * 3 + 1]
      id = wood.rigLinks[id * 3]
    }
    const path = paths[id]
    if (!path) return
    const row = t * path.h
    return ring(a, path, Math.floor(row)).lerp(ring(b, path, Math.ceil(row)), row - Math.floor(row))
  }
  return { paths, at }
}

// Simplify the actual root, including the flare and the taper. First lock
// the two ends and every point that carries another axis. Then fill the
// largest gaps in silhouette, using four opposite samples on each ring.
function rootRows(p, start, cols, pins, h) {
  const rows = [...new Set(pins)].sort((a, b) => a - b)
  const stride = 3 * (cols + 1)
  const first = 3 * start
  while (rows.length <= h) {
    let best = -1,
      pick,
      slot
    for (let j = 1; j < rows.length; j++) {
      const a = rows[j - 1],
        b = rows[j]
      for (let i = a + 1; i < b; i++) {
        const t = (i - a) / (b - a)
        for (let q = 0; q < cols; q += cols / 4) {
          let error = 0
          for (let k = first + 3 * q; k < first + 3 * q + 3; k++) {
            const v = p[k + stride * a]
            error += (p[k + stride * i] - v - t * (p[k + stride * b] - v)) ** 2
          }
          if (error > best) {
            best = error
            pick = i
            slot = j
          }
        }
      }
    }
    rows.splice(slot, 0, pick)
  }
  return rows
}

// Walk the growth grids twice. The planning pass counts exact triangles without
// allocating geometry. The second pass copies just the retained vertices.
function grids(tree, factor, emit, emitLeaf, paths) {
  let triangles = 0,
    vertices = 0,
    leaves = 0
  function grid(start, rows, cols, h, w, scale = 1, support, translation, cap, shift, edges, stations) {
    emit?.(start, rows, cols, h, w, scale, support, translation, cap, shift, edges, stations)
    vertices += (h + 1) * (w + 1)
    triangles += 2 * h * w + (cap ? w - 2 : 0)
  }
  const woodGeometry = tree.children[0].geometry
  const { lodGrids: wood, rigLinks, userData, branchLayout, tipCaps, rootBuds } = woodGeometry
  // Retain the exact path that carries each drawn joint, even when the
  // artist grafted to a fine twig normally omitted at distant LODs.
  const hosts = new Set()
  const strokes = branchLayout?.stems
  if (tree.recipe.branchSketch && strokes) {
    for (const grid of Object.keys(strokes)) {
      let parent = rigLinks[grid * 3]
      while (parent >= 0 && !hosts.has(parent)) {
        hosts.add(parent)
        parent = rigLinks[parent * 3]
      }
    }
  }
  const crown = tree.children[1].geometry
  const anchors =
    emit && (crown.userData?.coniferShoots || crown.userData?.anchorShoots) && crown.rigLinks
      ? shootAnchors(tree.children[0].geometry, crown)
      : null
  const supports = emit && crown.userData?.epiphytes ? [] : null
  const step = Math.sqrt(factor)
  const distant = factor < 0.03
  // Two segments turn the crooked Polylepis forks into straight poles.
  const bare = !tree.stats.leaves && (shootAtlas(tree.recipe) || sprayAtlas(tree.recipe))
  const forkRows = tree.recipe.species?.startsWith('Polylepis') ? 6 : distant ? 2 : 3
  // A willow's longest stem carries the distant outline. Use the same
  // curve for it at each level, bending its shorter neighbours freely.
  const pendulous = bare && shootAtlas(tree.recipe)
  const keepBend = bare && factor <= 0.12 ? bendTest(tree, pendulous ? 0.012 : factor) : null
  const bundles = bare && factor <= 0.12 ? winterBundles(tree, factor) : null
  const open = tree.recipe.openGrown && supportsOpenCrown(tree.recipe)
  // Bare deciduous crowns have no leaf budget. At small screen sizes keep
  // the terminal strokes, paying for them with fewer rows under the crown.
  const thinWood = bare && !pendulous && factor < 0.03
  const minRows =
    bare && !pendulous && factor <= 0.12
      ? [9, 6, 2, 2]
      : bare
        ? [9, 7, 3, 2]
        : open
          ? [10, 7, distant ? 2 : 3]
          : [distant ? 5 : 9, forkRows]
  const minSides = distant ? [5, 3] : [8, 5]
  let start = 0
  for (let i = 0; i < wood.length; i += 3) {
    const rows = wood[i],
      cols = wood[i + 1],
      level = wood[i + 2]
    // Fine shoots disappear first. Preserve the main branch skeleton and
    // continue walking the original grid offsets even for omitted twigs.
    const host = hosts.has(i / 3)
    const bundle = bundles?.scale.get(i) ?? 1
    const scar = i / 3 >= (userData?.scarStart ?? Infinity)
    if ((!distant || level < 3 || host || bare) && bundle && (!scar || factor >= 0.12 || host)) {
      // The six rock charts share edges even where a row meets a column.
      const stone = tree.recipe.asset === 'rock'
      let h = Math.min(rows, Math.max(stone ? 2 : (minRows[level] ?? 1), Math.round(rows * step)))
      if (host) h = rows
      else if (strokes?.[i / 3] || (!i && tree.recipe.branchSketch?.trunk))
        h = Math.min(rows, Math.max(h, Math.ceil(rows * 0.36), 7))
      let w = stone ? h : Math.min(cols, Math.max(minSides[level] ?? 3, Math.round(cols * step)))
      let stations
      if (userData?.rootSite && rigLinks[i] < 0) {
        // Keep every ring on props, especially the two sides of sharp
        // ledges. In open soil the ends and every fork still need a ring.
        const buds = rootBuds?.[i / 3]
        if (buds && !host && factor <= 0.12) {
          const minimum = level === 1 ? (distant ? 6 : 7) : 3
          h = Math.min(rows, Math.max(h, minimum, new Set(buds).size - 1))
          // The planning pass only needs the locked count.
          if (emit && h < rows)
            stations = rootRows(woodGeometry.attributes.position.array, start, cols, buds, h)
        } else h = rows
        w = Math.min(cols, Math.max(6, w - (w % 2)))
      } else if (tree.recipe.surfaceRoots && userData?.rootFocus && rigLinks[i] < 0) {
        // Preserve the ground seam, opposite crest and centre fork anchor.
        // Odd ring counts skip the fork on curved roots at low detail.
        if (thinWood) {
          // The primary run carries the fork, whose endpoint must be sampled.
          // Farther out only the fork's taper to the ground is visible.
          h = level === 1 ? 4 : factor < 0.009 ? 1 : 2
        } else h = level === 1 ? Math.max(6, h + (h % 2)) : Math.max(3, h)
        w = Math.max(4, w - (w % 2))
      }
      const ribbon =
        bare &&
        rigLinks[i] >= 0 &&
        ((level === 3 && factor <= 0.12) || (level === 2 && factor < 0.03)) &&
        i / 3 < (userData.stubStart ?? Infinity)
      if (ribbon && level === 3) {
        const measured = pendulous ? bundles.leading.has(i) : distant
        const fixed = pendulous ? 4 : factor >= 0.065 ? 3 : 2
        h = Math.min(rows, measured ? keepBend(start, rows, cols) : fixed)
      }
      if (ribbon) w = 1
      if (supports && level === 1) supports[i / 3] = { h, w }
      if (anchors) anchors.paths[i / 3] = { start, rows, cols, h }
      const shift = paths?.record(i / 3, start, rows, cols, h, level)
      const edges = ribbon && paths ? twigEdges(tree, paths.paths[i / 3], i / 3, bundle) : null
      grid(
        start,
        rows,
        cols,
        h,
        w,
        1,
        undefined,
        undefined,
        !ribbon && tipCaps?.[i / 3],
        shift,
        edges,
        stations,
      )
    } else paths?.record(i / 3, start, rows, cols, 0, level)
    start += (rows + 1) * (cols + 1)
  }
  const bark = { triangles, vertices }
  const shoots = paths?.plan ?? planShoots(tree, factor)
  if (shoots)
    return {
      bark,
      shoots,
      stats: { triangles: triangles + 2 * shoots.budget, leaves: shoots.count + shoots.blades },
    }
  vertices = triangles = 0
  const total =
    isPatchMesh(tree.recipe) && tree.stats.leaves ? cardLayouts[tree.recipe.planes] : tree.stats.leaves
  function patchesAt(offset, first, end, translation, host) {
    const patches = crown.lodGrids
    // Thin small details at mobile distances. Closed stems still need three sides,
    // and an arched blade or sphere needs a middle row to retain its silhouette.
    const sampling = factor < 0.009 ? 0.48 : factor < 0.065 ? 0.7 : 1
    for (let k = first; k < end; k += 3) {
      const rows = patches[k],
        cols = patches[k + 1],
        flags = patches[k + 2]
      if (!(flags & 4096) || factor >= 0.065) {
        const minRows = Math.max(2, Math.round(((flags >> 6) & 63) * sampling))
        const minCols = Math.max(flags & 8192 ? 3 : 1, Math.floor((flags & 63) * sampling))
        const h = Math.min(rows, Math.max(minRows, Math.round(rows * step)))
        const w = Math.min(cols, Math.max(minCols, Math.round(cols * step)))
        grid(offset, rows, cols, h, w, 1, undefined, translation)
        if (host) leaves++
      }
      offset += (rows + 1) * (cols + 1)
    }
  }
  if (tree.recipe.asset === 'nature') {
    patchesAt(0, 0, crown.lodGrids.length, null, true)
  } else if (tree.recipe.planes) {
    // A single card is already two triangles. Retain the cross at range
    // before dropping to a single plane in the lowest mobile level.
    const keep = Math.min(total, factor < 0.009 ? 1 : factor < 0.09 ? 2 : total)
    for (let i = 0; i < keep; i++) grid(i * 4, 1, 1, 1, 1)
    leaves = keep
  } else if (total) {
    const stride = crown.userData.bladeStride ?? crown.attributes.position.count / total
    const cols = stride === 294 ? 48 : stride === 873 ? 96 : 2
    const rows = stride / (cols + 1) - 1
    const fan = cols > 2
    // A thin palm leaflet occupies a single rank along the frond. Keeping
    // more pairs avoids compensating with oversized, isolated blades.
    const paired = crown.userData.pairedLeaflets
    // The Traveller’s Tree has one broad paddle at the end of each
    // stalk. Dropping blades here leaves a fan of bare petioles.
    const rosette = crown.userData.rosettes
    const keep =
      fan || crown.userData.keepBlades
        ? 1
        : Math.min(
            1,
            paired ? factor ** 0.27 * 1.65 : rosette ? factor ** 0.34 * 1.12 : factor ** 0.65 * 1.3,
          )
    const h = Math.max(fan ? 2 : 1, Math.round(rows * step))
    const w = fan ? Math.max(6, Math.round(cols * step)) : factor > 0.35 ? 2 : 1
    // Compensate projected area as sprays are thinned. Limit enlargement
    // at the last two levels to keep individual cards inside the crown.
    const scale = Math.min(rosette ? 1.24 : 2.52, keep ** (shootAtlas(tree.recipe) ? -0.51 : -0.43))
    for (let i = 0; i < total; i++) {
      // Nested subsets preserve both seed layout and atlas quadrant choices.
      const sample = paired ? Math.floor(i / 2) : i
      // Sampling at the same angle as the rosette spiral keeps just
      // one wedge of each tuft. Use an independent sequence instead.
      if ((sample * (rosette ? 0.754877666 : 0.61803398875)) % 1 >= keep) continue
      const support = anchors?.at(i)
      grid(i * stride, rows, cols, h, w, scale, support)
      emitLeaf?.(i, scale, support)
      leaves++
    }
  }
  // Move each entire plant with its support when a branch loses bends.
  for (const site of crown.userData?.epiphytes ?? []) {
    const sampled = supports?.[site.branch],
      pos = tree.children[0].geometry.attributes.position
    const offset = sampled
      ? mountPoint(pos, site, sampled.h, sampled.w).sub(mountPoint(pos, site))
      : null
    patchesAt(site.first, site.gridStart, site.gridEnd, offset, false)
  }
  return {
    bark,
    leaf: { triangles, vertices },
    stats: { triangles: bark.triangles + triangles, leaves },
  }
}

// Mirror the samples about the centre so reverse-oriented edges choose
// the same vertex at half-step ties.
function gridIndex(i, total, steps) {
  return i * 2 > steps
    ? total - Math.round(((steps - i) * total) / steps)
    : Math.round((i * total) / steps)
}
function writer(source, counts, stone = false) {
  const g = new T.BufferGeometry()
  const attr = Object.entries(source.attributes).map(([key, a]) => {
    const out = new a.array.constructor(counts.vertices * a.itemSize)
    g.setAttribute(key, new T.BufferAttribute(out, a.itemSize, a.normalized))
    return [a.array, out, a.itemSize]
  })
  const pos = g.attributes.position.array,
    src = source.attributes.position.array
  const Index = counts.vertices < 65535 ? Uint16Array : Uint32Array
  const idx = new Index(counts.triangles * 3)
  g.setIndex(new T.BufferAttribute(idx, 1))
  let cursor = 0,
    vertex = 0
  function write(start, rows, cols, h, w, scale, support, translation, cap, shift, edges, stations) {
    const anchor = (start + 1) * 3
    for (let y = 0; y <= h; y++) {
      const sample = stations ? stations[y] : stone ? gridIndex(y, rows, h) : Math.round((y * rows) / h)
      const row = start + sample * (cols + 1)
      for (let x = 0; x <= w; x++) {
        const pick = row + (stone ? gridIndex(x, cols, w) : Math.round((x * cols) / w))
        const id = vertex++
        for (let j = 0; j < attr.length; j++) {
          const [input, output, n] = attr[j]
          for (let k = 0; k < n; k++) output[id * n + k] = input[pick * n + k]
        }
        if (edges) {
          const { points, normals } = edges[y]
          if (!g.attributes.twigEdge)
            g.setAttribute('twigEdge', new T.BufferAttribute(new Float32Array(counts.vertices * 4), 4))
          const a = points[x],
            b = points[1 - x]
          g.attributes.twigEdge.setXYZW(
            id,
            (a.x - b.x) * 0.5,
            (a.y - b.y) * 0.5,
            (a.z - b.z) * 0.5,
            2 * x - 1,
          )
          points[x].toArray(pos, id * 3)
          normals[x].toArray(g.attributes.normal.array, id * 3)
        } else if (shift)
          for (let k = 0; k < 3; k++) pos[id * 3 + k] += shift.getComponent(k) * (1 - y / h)
        if (translation) for (let k = 0; k < 3; k++) pos[id * 3 + k] += translation.getComponent(k)
        if (scale !== 1 || support)
          for (let k = 0; k < 3; k++) {
            const base = src[anchor + k]
            pos[id * 3 + k] = base + (pos[id * 3 + k] - base) * scale
            if (support) pos[id * 3 + k] += (support.getComponent(k) - base) * (1 - (0.35 * y) / h)
          }
        if (x && y) {
          const a = id - w - 2
          idx[cursor++] = a
          idx[cursor++] = a + 1
          idx[cursor++] = id
          idx[cursor++] = a
          idx[cursor++] = id
          idx[cursor++] = id - 1
        }
      }
    }
    if (cap) {
      const rim = vertex - (w + 1)
      for (let x = 1; x < w - 1; x++) {
        idx[cursor++] = rim
        idx[cursor++] = rim + x
        idx[cursor++] = rim + x + 1
      }
    }
  }
  return { g, write, full: () => vertex === counts.vertices }
}

// The caller owns only the new geometry. All levels share source PBR textures,
// materials and wind uniforms, including the branch collar shader.
export function createMeshLOD(tree, factor) {
  tree = proceduralModel(tree)
  if (!(Number.isFinite(factor) && factor > 0 && factor < 1)) throw RangeError('Invalid mesh detail')
  const counts = grids(tree, factor)
  const bark = writer(tree.children[0].geometry, counts.bark, tree.recipe.asset === 'rock')
  // Detailed petals are not a regular card grid. Reconstruct the patch
  // from its seed and use the cutouts in the same material.
  const cards = isPatchMesh(tree.recipe) ? cardGeometry(tree.recipe) : null
  if (cards && tree.recipe.shader) shadeGeometry(tree.recipe.shader, cards)
  if (cards) leafWind(cards.foliage, cards.leaves, tree.recipe)
  const crown = cards?.foliage ?? tree.children[1].geometry
  let leaf
  if (counts.shoots) {
    const paths = shootPaths(tree.children[0].geometry, counts.shoots)
    grids(tree, factor, bark.write, null, paths)
    leaf = buildShoots(tree, paths, writer)
  } else {
    leaf = writer(crown, counts.leaf)
    const frames = tree.children[1].geometry.leafFrames
    const emitLeaf = frames && reducedLeafWriter(frames, leaf.g, counts.stats.leaves)
    const paths =
      (!tree.stats.leaves && (shootAtlas(tree.recipe) || sprayAtlas(tree.recipe))) ||
      (tree.recipe.openGrown && supportsOpenCrown(tree.recipe))
        ? shootPaths(tree.children[0].geometry)
        : null
    grids(tree, factor, (...args) => (bark.full() ? leaf : bark).write(...args), emitLeaf, paths)
  }
  cards?.foliage.dispose()
  cards?.wood.dispose()
  const group = new T.Group()
  group.name = tree.name
  group.stats = counts.stats
  group.recipe = tree.recipe
  group.parameters = tree.parameters
  group.maps = tree.maps
  for (const [i, { g }] of [bark, leaf].entries()) {
    const copy = tree.children[i].clone(false)
    copy.geometry = g
    if (i === 1) sortLeafDraw(copy)
    copy.customDepthMaterial = tree.children[i].customDepthMaterial
    copy.customDistanceMaterial = tree.children[i].customDistanceMaterial
    group.add(copy)
  }
  group.dispose = () => {
    bark.g.dispose()
    leaf.g.dispose()
  }
  return group
}

const profiles = { full: [1, null], game: [0.12, 0.012], mobile: [0.028, 0.003] }
export function validateLODOptions({
  profile = 'full',
  count = 3,
  system = 'depth',
  thresholds,
  hysteresis = 8,
} = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 6) throw RangeError('Choose 1–6 mesh levels')
  if (system !== 'none' && !impostorSystems.includes(system)) throw RangeError('Invalid impostor system')
  if (!Number.isFinite(hysteresis) || hysteresis < 0 || hysteresis > 30)
    throw RangeError('Invalid hysteresis')
  if (typeof profile !== 'string' || !Object.hasOwn(profiles, profile))
    throw RangeError('Unknown LOD profile')
  if (thresholds === undefined) return
  const switches = count - 1 + Number(system !== 'none')
  if (
    !Array.isArray(thresholds) ||
    thresholds.length !== switches ||
    thresholds.some((v, i) => !Number.isFinite(v) || v < 1 || v > (i ? thresholds[i - 1] - 1 : 100))
  )
    throw RangeError('Use descending screen heights from 100% to 1%, at least 1% apart')
}

export function planTreeLODs(
  tree,
  { profile = 'full', count = 3, system = 'depth', thresholds, hysteresis = 8 } = {},
) {
  validateLODOptions({ profile, count, system, thresholds, hysteresis })
  tree = proceduralModel(tree)
  const [first, floor] = profiles[profile]
  const switches = count - 1 + Number(system !== 'none')
  const complexity = T.MathUtils.clamp((tree.stats.triangles / 100000) ** 0.22, 0.7, 1.35)
  if (thresholds === undefined) {
    const near = 58 * complexity,
      far = system === 'none' ? 9 : 6
    thresholds = Array.from({ length: switches }, (_, i) =>
      Math.round(
        switches === 1
          ? (count === 1 ? 13 : 35) * complexity
          : near * (far / near) ** (i / (switches - 1)),
      ),
    )
  }
  const levels = [{ level: 0, factor: first, ...(first === 1 ? tree.stats : grids(tree, first).stats) }]
  const last = floor ?? T.MathUtils.clamp(0.052 / complexity, 0.025, 0.09)
  for (let i = 1; i < count; i++) {
    const factor = first * (last / first) ** (i / Math.max(first === 1 ? 2 : 1, count - 1))
    levels.push({ level: i, below: thresholds[i - 1], factor, ...grids(tree, factor).stats })
  }
  if (system !== 'none')
    levels.push({ level: count, below: thresholds.at(-1), impostor: system, triangles: 2 })
  return { count, profile, system, hysteresis, thresholds: [...thresholds], levels }
}

export function selectTreeLOD(plan, percent, previous = 0) {
  let i = previous
  while (i < plan.thresholds.length && percent < plan.thresholds[i]) i++
  while (i > 0 && percent >= plan.thresholds[i - 1] * (1 + plan.hysteresis / 100)) i--
  return i
}

// Screen-height selection uses view-space depth, so zoom and orthographic
// projections have the same semantics. Call after updating the camera.
export function createTreeLODChain(tree, atlas, options = {}) {
  const plan = planTreeLODs(tree, { system: atlas?.system ?? (atlas ? 'depth' : 'none'), ...options })
  if (plan.system !== 'none' && (!atlas || (atlas.system ?? 'depth') !== plan.system))
    throw Error('Bake a matching atlas for this LOD chain')
  const group = new T.Group()
  const centre = tree.bounds.getCenter(new T.Vector3()),
    view = new T.Vector3()
  const height = tree.bounds.max.y - tree.bounds.min.y
  const source = tree.visible
  group.plan = plan
  for (const level of plan.levels) {
    const mesh = level.impostor
      ? createImpostor(atlas, { castShadow: options.castShadow, receiveShadow: options.receiveShadow })
      : level.factor === 1
        ? tree
        : createMeshLOD(tree, level.factor)
    mesh.visible = level.level === 0
    group.add(mesh)
  }
  if (group.children[0] !== tree) tree.visible = false
  group.currentLevel = 0
  group.showLevel = (i) => {
    if (!Number.isInteger(i) || !plan.levels[i]) throw RangeError('Invalid LOD level')
    group.children[group.currentLevel].visible = false
    group.children[i].visible = true
    group.currentLevel = i
    return i
  }
  group.update = (camera) => {
    group.updateWorldMatrix(true, false)
    camera.updateWorldMatrix(true, false)
    view.copy(centre).applyMatrix4(group.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
    const scale = Math.hypot(...group.matrixWorld.elements.slice(4, 7))
    const depth = camera.isOrthographicCamera ? 1 : Math.max(0.0001, -view.z)
    const size = (height * scale * 50 * camera.projectionMatrix.elements[5]) / depth
    return group.showLevel(selectTreeLOD(plan, size, group.currentLevel))
  }
  group.dispose = () => {
    for (const child of group.children) if (child !== tree) child.dispose()
    group.clear()
    tree.visible = source
  }
  return group
}
