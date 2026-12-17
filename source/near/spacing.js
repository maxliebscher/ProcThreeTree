import * as T from 'three'
const V = T.Vector3
const { floor, abs, sqrt } = Math
const delta = new V(),
  line = new V(),
  shift = new V()
function makeLeaf() {
  return { c: new V(), n: new V(), d: new V(), w: new V(), a: 0, b: 0 }
}
// Approximate a bent blade with its central elliptical patch. Check the
// intervals where each leaf meets the common line of the two planes.
function slice(a, point, axis, hit) {
  shift.subVectors(point, a.c)
  const x = shift.dot(a.d) / a.a,
    y = shift.dot(a.w) / a.b
  const vx = axis.dot(a.d) / a.a,
    vy = axis.dot(a.w) / a.b
  const v = vx * vx + vy * vy,
    u = x * vx + y * vy
  const disc = u * u - v * (x * x + y * y - 1)
  if (disc <= 0 || v < 1e-8) return false
  hit[0] = (-u - sqrt(disc)) / v
  hit[1] = (-u + sqrt(disc)) / v
  return true
}
const ha = [0, 0],
  hb = [0, 0],
  point = new V(),
  temp = new V()
function overlap(a, b) {
  delta.subVectors(b.c, a.c)
  const r = a.a + b.a
  if (delta.lengthSq() > r * r) return false
  line.crossVectors(a.n, b.n)
  const q = line.lengthSq()
  const da = delta.dot(a.n),
    db = delta.dot(b.n)
  if (q < 0.025) return abs(da) < 0.007 && delta.lengthSq() < 0.4 * r * r
  if (da * da > q * b.a * b.a || db * db > q * a.a * a.a) return false
  // point lies in a's plane and satisfies n_b · (point - b.c) = 0.
  point.copy(a.c).addScaledVector(temp.crossVectors(line, a.n), db / q)
  line.normalize()
  if (!slice(a, point, line, ha) || !slice(b, point, line, hb)) return false
  return Math.min(ha[1], hb[1]) - Math.max(ha[0], hb[0]) > 0.005
}
export function leafSpace() {
  const buckets = new Map(),
    cell = 0.142
  let a = makeLeaf()
  const info = { attempts: 0, deflected: 0, collisions: 0 }
  function accept(root, d, w, normal, L, width, option) {
    info.attempts++
    a.c
      .copy(root)
      .addScaledVector(d, 0.55 * L)
      .addScaledVector(normal, -0.012 * L)
    a.n.copy(normal).addScaledVector(d, 0.12).normalize()
    a.w.copy(w)
    a.d.crossVectors(a.n, w).normalize()
    a.a = 0.443 * L
    a.b = 0.77 * width
    const key = floor(a.c.x / cell) * 1048576 + floor(a.c.y / cell) * 1024 + floor(a.c.z / cell)
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++) {
          const others = buckets.get(key + i * 1048576 + j * 1024 + k)
          if (others)
            for (const b of others) {
              if (overlap(a, b)) {
                info.collisions++
                return false
              }
            }
        }
    if (option) info.deflected++
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(a)
    a = makeLeaf()
    return true
  }
  return { info, accept }
}
