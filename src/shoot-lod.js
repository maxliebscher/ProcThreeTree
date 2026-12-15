import { Vector3 } from 'three'
import { sprayAtlas, sprayTile } from './broadleaf-sprays.js'
import { supportsOpenCrown } from './open-grown.js'
import { leafRecorder, reducedLeafWriter, sprayExtent } from './leaf-transforms.js'
import { shootAtlas, shootTile, shootAngle, shootStem, longShoots } from './shoot-atlas.js'

// The growth pass emits the leaves of each spray consecutively. Reuse
// the same number of quads as the standard blade thinning at this factor.
export function planShoots(tree, factor) {
  const broad = sprayAtlas(tree.recipe)
  if ((!shootAtlas(tree.recipe) && !broad) || factor > 0.12 || !tree.stats.leaves) return
  const { rigLinks } = tree.children[1].geometry
  const { lodGrids } = tree.children[0].geometry
  const keep = factor ** 0.65 * 1.3
  let count = 0,
    budget = 0
  for (let i = 0; i < tree.stats.leaves; i++) {
    const id = rigLinks[2 * i]
    if (lodGrids[3 * id + 2] !== 3) return
    if (!i || id !== rigLinks[2 * i - 2]) count++
    if ((i * 0.61803398875) % 1 < keep) budget++
  }
  // Pay for the visible outer blades with redundant tessellation in
  // the closest spray mesh. Keep a folded section for each shoot.
  const hybrid = tree.recipe.openGrown && supportsOpenCrown(tree.recipe)
  const blades = broad
    ? Math.floor(Math.max(0, budget - count * 2.45) * 0.81)
    : hybrid
      ? Math.floor(Math.max(0, budget - count * 5.2) * 0.7)
      : 0
  return { count: Math.min(count, budget), budget, broad, blades }
}

// Reconstruct the centreline through the rings actually kept by grids().
// A fork starts at its parent's reduced centreline, keeping its tip in
// place. This applies recursively, including twigs below the wood cutoff.
export function shootPaths(wood, plan) {
  const pos = wood.attributes.position,
    links = wood.rigLinks
  const paths = [],
    point = new Vector3()
  function record(id, start, rows, cols, h, level) {
    const rings = []
    for (let i = 0; i <= (h || rows); i++) {
      const row = h ? Math.round((i * rows) / h) : i
      const center = new Vector3()
      for (let j = 0; j < cols; j++)
        center.add(point.fromBufferAttribute(pos, start + row * (cols + 1) + j))
      rings.push(center.divideScalar(cols))
    }
    const parent = links[3 * id]
    const path = {
      rings,
      parent,
      start,
      rows,
      cols,
      extra: links[3 * id + 2],
      span: rings[0].distanceTo(rings.at(-1)),
    }
    paths[id] = path
    if ((level < 2 && parent === 0) || parent < 0 || parent >= id) return
    const host = paths[parent],
      t = links[3 * id + 1]
    // Grown t excludes the collar rings preceding the branch axis.
    const u = host.extra + (host.rows - host.extra) * t
    const last = host.rings.length - 1
    let k = Math.min(last - 1, Math.floor((u * last) / host.rows))
    const row = (i) => Math.round((i * host.rows) / last)
    if (k > 0 && row(k) > u) k--
    else if (k < last - 1 && row(k + 1) < u) k++
    const shift = host.rings[k]
      .clone()
      .lerp(host.rings[k + 1], (u - row(k)) / (row(k + 1) - row(k)))
      .sub(rings[0])
    for (let i = 0; i < rings.length; i++) rings[i].addScaledVector(shift, 1 - i / (rings.length - 1))
    return shift
  }
  return { plan, paths, record }
}

function distribute({ paths, plan }, links) {
  const rows = []
  for (let i = 0; i < links.length; i += 2) {
    const id = links[i]
    if (i && id === links[i - 2]) continue
    const path = paths[id]
    const length = path.rings[0].distanceTo(path.rings.at(-1))
    let end = i + 2
    while (links[end] === id) end += 2
    rows.push({ id, path, length, first: i / 2, count: (end - i) / 2 })
  }
  const count = plan.count,
    budget = plan.budget - plan.blades
  if (rows.length > count) {
    // When even one quad per shoot exceeds the budget, keep each fork's
    // longest spray first. Further omissions are nested across levels.
    const rank = new Map()
    rows.sort((a, b) => b.path.span - a.path.span || a.id - b.id)
    for (const s of rows) {
      s.rank = rank.get(s.path.parent) ?? 0
      rank.set(s.path.parent, s.rank + 1)
    }
    rows.sort((a, b) => a.rank - b.rank || b.path.span - a.path.span || a.id - b.id)
    for (const s of rows.slice(count)) {
      const retained = rank.get(s.path.parent)
      rank.set(s.path.parent, retained - 1)
    }
    const totals = new Map()
    for (const s of rows) totals.set(s.path.parent, (totals.get(s.path.parent) ?? 0) + 1)
    rows.length = count
    for (const s of rows)
      s.cover = Math.min(1.7, (totals.get(s.path.parent) / rank.get(s.path.parent)) ** 0.61)
    rows.sort((a, b) => a.id - b.id)
  }
  // Diffuse rounding error along the crown. Fold the two flanks around a
  // shared ridge where the budget allows a second column.
  const extent = rows.reduce((sum, s) => sum + s.length, 0)
  let target = 0,
    used = 0,
    vertices = 0
  for (let i = 0; i < count; i++) {
    const s = rows[i]
    target += (budget - count) * (extent ? s.length / extent : 1 / count)
    let quads = 1 + Math.round(target) - used
    if (quads >= (plan.broad ? 3 : 5) && quads % 2 && i < count - 1) quads--
    used += quads - 1
    s.w = quads >= (plan.broad ? 2 : 4) && quads % 2 === 0 ? 2 : 1
    s.h = quads / s.w
    vertices += (s.h + 1) * (s.w + 1)
  }
  return { rows, vertices }
}

// Evaluate the actual triangular surface of the folded spray. The older
// wood centreline lies behind the bow and has different tessellation.
function leafSeat(path, t, dst, point, normal, scratch) {
  const { w, h, vertex, stem } = path.spray
  const s = 0.035 + t * 0.93
  const k = Math.floor(s * stem.forks)
  const a = stem.axis(k / stem.forks)
  const b = stem.axis((k + 1) / stem.forks)
  const u = ((a + (b - a) * (s * stem.forks - k) - 0.02) / 0.96) * w
  const v = ((s * stem.end - 0.002) / 0.996) * h
  const x = Math.floor(u),
    y = Math.floor(v),
    fx = u - x,
    fy = v - y
  const base = vertex + y * (w + 1) + x
  const corner = base + (fx > fy ? 1 : w + 1)
  const last = base + w + 2
  const p = 1 - Math.max(fx, fy),
    q = Math.abs(fx - fy),
    r = Math.min(fx, fy)
  function sample(target, attr) {
    target
      .fromBufferAttribute(attr, base)
      .multiplyScalar(p)
      .addScaledVector(scratch.fromBufferAttribute(attr, corner), q)
      .addScaledVector(scratch.fromBufferAttribute(attr, last), r)
  }
  sample(point, dst.position)
  sample(normal, dst.normal)
  normal.normalize()
  const weight = (i) => dst.wind.getX(i) ** 2
  return Math.sqrt(p * weight(base) + q * weight(corner) + r * weight(last))
}

export function buildShoots(tree, layout, writer) {
  const [wood, crown] = tree.children.map((m) => m.geometry)
  const { rows, vertices } = distribute(layout, crown.rigLinks)
  const { broad, blades } = layout.plan
  const { g, write } = writer(crown, {
    vertices: vertices + 4 * blades,
    triangles: 2 * layout.plan.budget,
  })
  const src = crown.attributes,
    dst = g.attributes
  const indices = g.index.array
  const frames = leafRecorder()
  const stride = crown.userData.bladeStride ?? src.position.count / tree.stats.leaves
  const fraction = blades / Math.max(1, tree.stats.leaves)
  const scale = tree.parameters.height / 11
  const quads = layout.plan.budget / rows.length
  const spread = longShoots(tree.recipe)
    ? 1.046 + 0.05 * Math.max(0, Math.min(1, (5.2 - quads) / 2.6))
    : 1
  const span =
    (tree.recipe.openGrown ? 0.741 : 0.787) * spread * scale * (tree.parameters.leafSize / 0.21) ** 0.68
  const point = new Vector3(),
    pivot = new Vector3(),
    side = new Vector3(),
    fold = new Vector3(),
    normal = new Vector3(),
    dir = new Vector3()
  let vertex = 4 * blades,
    cursor = 6 * blades
  const bladeFrames = blades && reducedLeafWriter(crown.leafFrames, g, blades + rows.length)
  for (const { id, path, length, first, count, w, h, cover = 1 } of rows) {
    const { rings } = path
    if (!broad && blades) path.spray = { w, h, vertex, stem: shootStem(id, tree.recipe) }
    let width =
      span *
      (1 + 0.26 * Math.sin(id * 135.393)) *
      Math.max(0.3, length / (3 * scale)) ** -0.08 *
      Math.max(0.7, 1 - 0.75 * fraction) *
      Math.min(1.43, (count / 35) ** 0.46) *
      cover
    let overhang = 0
    if (broad) {
      const extent = sprayExtent(crown.leafFrames, first, count)
      overhang = extent.blade * 0.87
      // Paired maple blades occupy more of their rectangular island.
      const widthScale = tree.parameters.shape === 'maple' ? 0.536 : 0.776
      width =
        extent.side *
        widthScale *
        (0.97 + 0.16 * Math.sin(id * 135.393)) *
        Math.min(1.13, 0.84 + (0.15 * length) / Math.max(0.001, extent.side)) *
        cover *
        Math.max(0.54, 1 - 1.05 * fraction)
      overhang *= 1 - 0.83 * fraction
    }
    const [u, v, du, dv] = broad ? sprayTile(id) : shootTile(id, tree.recipe)
    const phase = shootAngle(id, 0)
    const seed = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(tree.recipe.seed, 0x27d4eb2d)
    dir.subVectors(rings.at(-1), rings[0]).normalize()
    for (let j = 0; j <= h; j++) {
      const t = j / h,
        at = t * (rings.length - 1)
      const k = Math.min(rings.length - 2, Math.floor(at))
      const center = pivot.copy(rings[k]).lerp(rings[k + 1], at - k)
      // Side growth and the weight of the tip pull the rachis into a bow.
      if (broad) center.addScaledVector(dir, overhang * t)
      center.x += Math.sin(phase) * width * 0.123 * Math.sin(Math.PI * t)
      center.z += Math.cos(phase) * width * 0.123 * Math.sin(Math.PI * t)
      const spin = shootAngle(id, t)
      if (broad) {
        side.set(0, 1, 0).cross(dir)
        if (side.lengthSq() < 1e-8) side.set(1, 0, 0)
        side.applyAxisAngle(dir, spin + 0.32 * Math.sin(2.4 * id + t * 3.32))
      } else side.set(Math.cos(spin), 0.32 * Math.sin(id * 0.23) * t, Math.sin(spin))
      side.addScaledVector(dir, -side.dot(dir)).normalize()
      fold.crossVectors(side, dir)
      if (!j)
        frames.add(
          center,
          dir,
          side,
          width,
          length + overhang,
          'shoot',
          broad || tree.recipe.openGrown ? id + tree.stats.leaves : id,
        )
      const pick = (first + Math.round(t * (count - 1))) * stride + 1
      const tint = broad
        ? 0.93 + 0.115 * Math.cos(id * 17) + 0.19 * t
        : 1.4 + 0.31 * Math.cos(id * 17) + 0.51 * t
      const bone = path.start + Math.round(t * path.rows) * (path.cols + 1)
      for (let x = 0; x <= w; x++) {
        const f = x / w,
          i = vertex++
        point.copy(center).addScaledVector(side, (f - 0.5) * width * (1 - (broad ? 0.11 : 0.31) * t))
        if (w === 2 && x !== 1)
          point.addScaledVector(
            fold,
            width *
              (broad
                ? (0.169 + 0.071 * Math.sin(id + t * 3)) * (0.87 + 0.13 * t)
                : 0.076 + 0.067 * Math.sin(id + t * 3)),
          )
        if (broad) {
          normal.set(point.x, point.y - tree.parameters.height * 0.56, point.z).normalize()
          normal.y += 0.88
          normal
            .addScaledVector(dir, 0.47)
            .addScaledVector(side, (f - 0.5) * 0.84)
            .normalize()
        } else
          normal
            .fromBufferAttribute(src.normal, pick)
            .addScaledVector(side, (f - 0.5) * 0.46)
            .addScaledVector(dir, -0.32)
            .normalize()
        dst.position.setXYZ(i, point.x, point.y, point.z)
        dst.normal.setXYZ(i, normal.x, normal.y, normal.z)
        dst.color.setXYZ(
          i,
          src.color.getX(pick) * tint,
          src.color.getY(pick) * tint,
          src.color.getZ(pick) * tint,
        )
        dst.uv.setXY(i, u + du * (0.02 + 0.96 * f), v + dv * (0.002 + 0.996 * t))
        dst.wind.setXYZW(
          i,
          t,
          (seed >>> 24) / 255,
          ((seed >>> 12) & 255) / 255,
          Math.min(broad ? 1 : 0.51, length),
        )
        if (dst.skinIndex) {
          dst.skinIndex.copyAt(i, wood.attributes.skinIndex, bone)
          dst.skinWeight.copyAt(i, wood.attributes.skinWeight, bone)
        }
        if (x && j) {
          const a = i - w - 2
          indices[cursor++] = a
          indices[cursor++] = a + 1
          indices[cursor++] = i
          indices[cursor++] = a
          indices[cursor++] = i
          indices[cursor++] = i - 1
        }
      }
    }
  }
  if (blades) {
    // Stratify the surviving original leaves along the shoot. Their
    // midribs follow the same reduced path as the cluster underneath.
    const retain = broad ? Math.max(1.03, 1.31 - 1.05 * fraction) : 1.03
    for (let b = 0; b < blades; b++) {
      const i = Math.floor((b + 0.5) / fraction)
      const path = layout.paths[crown.rigLinks[2 * i]]
      const t = crown.rigLinks[2 * i + 1]
      const at = t * (path.rings.length - 1)
      const k = Math.min(path.rings.length - 2, Math.floor(at))
      const weight = broad ? 0 : leafSeat(path, t, dst, pivot, normal, point)
      if (broad) pivot.copy(path.rings[k]).lerp(path.rings[k + 1], at - k)
      write(i * stride, stride / 3 - 1, 2, 1, 1, retain, pivot)
      bladeFrames(i, retain, pivot)
      if (!broad) {
        // The two outer root vertices of a folded blade do not generally
        // average to its source midrib. Remove that residual offset.
        const begin = b * 4
        point
          .fromBufferAttribute(dst.position, begin)
          .lerp(side.fromBufferAttribute(dst.position, begin + 1), 0.5)
        const move = fold.subVectors(pivot, point)
        const { wind } = dst
        const base = path.spray.vertex
        for (let j = 4 * b; j < 4 * b + 4; j++) {
          const tip = j >= 4 * b + 2
          wind.copyAt(j, wind, base)
          wind.setX(j, tip ? weight + 0.19 * (1 - weight) : weight)
          if (!tip) {
            point.fromBufferAttribute(dst.position, j).add(move)
            dst.position.setXYZ(j, point.x, point.y, point.z)
            dst.normal.setXYZ(j, normal.x, normal.y, normal.z)
          }
        }
      }
    }
  }
  const shoots = frames.finish()
  if (blades) g.leafFrames.set(shoots, g.leafFrames.length - shoots.length)
  else g.leafFrames = shoots
  return { g }
}

// Below the tube budget a twig becomes an oriented, double-sided strip.
// Azimuth is stable in the tree's coordinate system so these never turn
// with the camera. Preserve the bend and compensate for foreshortening.
export function twigEdges(tree, { rings, rows, start, cols }, id, bundle) {
  const p = tree.children[0].geometry.attributes.position
  const h = rings.length - 1
  const theta = shootAngle(id, 0)
  const secondary = tree.children[0].geometry.lodGrids[id * 3 + 2] === 2
  const radiusScale = secondary && sprayAtlas(tree.recipe) ? 0.795 : h === 1 ? 0.71 : 0.68
  return rings.map((center, i) => {
    const dir = rings[Math.min(h, i + 1)]
      .clone()
      .sub(rings[Math.max(0, i - 1)])
      .normalize()
    const side = new Vector3(Math.cos(theta), 0, Math.sin(theta))
    side.addScaledVector(dir, -side.dot(dir)).normalize()
    const normal = new Vector3().crossVectors(side, dir)
    const a = start + Math.round((i * rows) / h) * (cols + 1)
    const width = new Vector3()
      .fromBufferAttribute(p, a)
      .distanceTo(new Vector3().fromBufferAttribute(p, a + Math.round(cols * 0.5)))
    const radius = radiusScale * width * bundle
    return {
      points: [-1, 1].map((s) => center.clone().addScaledVector(side, s * radius)),
      normals: [-1, 1].map((s) =>
        normal
          .clone()
          .addScaledVector(side, s * 0.48)
          .normalize(),
      ),
    }
  })
}

// Estimate the projected error of collapsing the middle bend. Measure
// across the chord so uneven sampling of a straight stem costs nothing.
export function bendTest(tree, factor) {
  const pos = tree.children[0].geometry.attributes.position
  const tolerance = (tree.parameters.height * 0.0006) / Math.sqrt(factor)
  const pendant = shootAtlas(tree.recipe)
  const middle = new Vector3(),
    quarter = new Vector3(),
    elbow = new Vector3()
  const base = new Vector3(),
    tip = new Vector3(),
    point = new Vector3(),
    sample = new Vector3()
  function ring(to, start, n) {
    to.setScalar(0)
    for (let i = 0; i < n; i++) to.add(sample.fromBufferAttribute(pos, start + i))
    to.divideScalar(n)
  }
  return (start, rows, cols) => {
    ring(base, start, cols)
    ring(tip, start + rows * (cols + 1), cols)
    ring(point, start + Math.round(0.5 * rows) * (cols + 1), cols)
    if (pendant && rows >= 4) {
      // Preserve the outer elbow of a long switch. At game distances
      // its displacement can exceed the width of the whole twig.
      middle.copy(point)
      const error = (t, a, b) => {
        ring(quarter, start + Math.round(t * rows) * (cols + 1), cols)
        elbow.subVectors(b, a)
        quarter.sub(a)
        const f = Math.max(0, Math.min(1, quarter.dot(elbow) / (elbow.lengthSq() || 1)))
        return quarter.addScaledVector(elbow, -f).length()
      }
      if (Math.max(error(0.25, base, middle), error(0.75, middle, tip)) > 2.62 * tolerance) return 4
    }
    tip.sub(base)
    point.sub(base)
    const t = Math.max(0, Math.min(1, point.dot(tip) / (tip.lengthSq() || 1)))
    return point.addScaledVector(tip, -t).lengthSq() > tolerance * tolerance ? 2 : 1
  }
}

// Denser broadleaf forks carry more short shoots than the willow.
function winterLimit(broad, factor) {
  if (!broad) return factor < 0.016 ? 1 : factor < 0.065 ? 2 : 4
  if (factor < 0.009) return 2
  if (factor < 0.016) return 3
  if (factor < 0.03) return 4
  return factor < 0.065 ? 6 : 10
}

// Treat neighbouring bare stems as a bundle. At low pixel density the
// longest switches keep the outline and carry the projected area of the
// shorter companions growing along the same fork.
export function winterBundles(tree, factor) {
  const wood = tree.children[0].geometry
  const p = wood.attributes.position
  const groups = new Map(),
    scale = new Map(),
    leading = new Set()
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  for (let i = 0, start = 0; i < wood.lodGrids.length; i += 3) {
    const rows = wood.lodGrids[i],
      cols = wood.lodGrids[i + 1],
      parent = wood.rigLinks[i]
    if (wood.lodGrids[i + 2] === 3 && parent >= 0 && i / 3 < (wood.userData.stubStart ?? Infinity)) {
      const length = a
        .fromBufferAttribute(p, start)
        .distanceTo(b.fromBufferAttribute(p, start + rows * (cols + 1)))
      const width = a.distanceTo(c.fromBufferAttribute(p, start + Math.round(0.5 * cols)))
      if (!groups.has(parent)) groups.set(parent, [])
      groups.get(parent).push({ i, length, area: length * width })
      scale.set(i, 0)
    }
    start += (rows + 1) * (cols + 1)
  }
  const broad = sprayAtlas(tree.recipe)
  const thin = broad && factor < 0.009
  const limit = winterLimit(broad, factor)
  for (const list of groups.values()) {
    const n = Math.min(list.length, limit)
    list.sort((a, b) => b.length - a.length)
    const area = list.reduce((s, v) => s + v.area, 0)
    if (!broad) leading.add(list[0].i)
    const selected = list.slice(0, n)
    const kept = selected.reduce((s, v) => s + v.area, 0)
    const ratio = area / (kept || 1)
    for (const s of selected) scale.set(s.i, thin ? ratio ** 0.94 : ratio)
  }
  return { scale, leading }
}
