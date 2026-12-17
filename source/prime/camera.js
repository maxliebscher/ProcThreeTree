import { Vector3, MathUtils } from 'three'
const { cos, sin, min, max, atan2, tan } = Math
const ray = (a, y) => new Vector3(sin(a), y, cos(a)).normalize()
export function compose(model, key, camera, ratio = 1) {
  const { bounds, data, input, target, stats } = model
  const p = model.tree.recipe
  const r = p.radius,
    h = p.height
  const aim = bounds.getCenter(new Vector3())
  const size = bounds.getSize(new Vector3())
  const half = tan(MathUtils.degToRad(camera.fov * 0.5))
  let direction = ray(0.48, -0.07)
  let d = max(size.y * 0.59, (max(size.x, size.z) * 0.58) / (camera.aspect * ratio)) / half
  if (key === 'tree') {
    d *= 1.125
    aim.y -= 0.024 * size.y
  }
  if (key === 'stem') {
    aim.set(0, h * (p.species === 'Japanese Maple' ? 0.192 : 0.157), 0)
    d = h * (p.species === 'Japanese Maple' ? 0.836 : 0.677)
    direction = ray(0.59, -0.085)
  }
  if (key === 'wound') {
    const a = data.heartwood?.marks.find((s) => s.kind === 'cut')
    if (!a) return compose(model, 'stem', camera, ratio)
    aim.fromArray(a.point)
    // Look up from below the first live limbs. The wound may sit on
    // the upper side of a bend with a branch directly over it.
    direction = ray(
      atan2(a.normal[0], a.normal[2]) + 0.31,
      MathUtils.clamp(a.normal[1] * 0.32 - 0.16, -0.32, 0.014),
    )
    d = max(0.64, a.height * 6.05)
  }
  if (key === 'roots') {
    aim.set(0, r * 0.33, 0)
    d = r * 10.35
    direction = p.species === 'Norway Spruce' ? ray(1.48, 0.315) : ray(0.71, 0.67)
  }
  if (key === 'fork') {
    const a = data.forkFocus
    if (!a) return compose(model, 'stem', camera, ratio)
    aim.fromArray(a)
    const narrow = p.species === 'Silver Birch'
    direction = ray(atan2(a[4], a[6]) + (narrow ? 1.26 : 0.73), narrow ? -0.16 : 0.005)
    if (narrow) aim.y += r * 0.68
    d = max(0.8, a[3] * 4.73, narrow ? r * 6.86 : 0)
  }
  if (key === 'leaves') {
    aim.copy(target)
    d = p.species === 'Norway Spruce' ? 0.56 : 0.587
    direction = ray(atan2(aim.x, aim.z) + 0.24, 0.146)
  }
  return { aim, eye: direction.multiplyScalar(d).add(aim), d, r }
}
