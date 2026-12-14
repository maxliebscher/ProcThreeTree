// An open crown has a few load-bearing boughs which divide before they
// reach the canopy. Keep the number of tips, and give the major axes a
// separate random stream so leaf density, detail and season do not steer it.
const { PI, cos, sin, min, max } = Math

export function supportsOpenCrown(p) {
  return (
    (p.species === 'English Oak' || p.species === 'Weeping Willow') &&
    !p.branchSketch &&
    !p.growth &&
    p.habit !== 'pollarded' &&
    p.habit !== 'uprooted'
  )
}

export function openCrown(p, rng) {
  if (!supportsOpenCrown(p)) return
  const willow = p.species === 'Weeping Willow'
  const sun = rng() * 2 * PI
  const lean = (willow ? 0.075 : 0.052) * (0.62 + 0.76 * rng())
  const knot = 0.32 + 0.21 * rng()
  let rank = 0
  let host,
    remaining = 0,
    sign
  const turn = () => rng() * 2 - 1

  function seat(i, u, offset, t, trunk, at) {
    // Split to the left and right of the parent. A late fork is slimmer,
    // carries a shorter extension and turns up sooner than a proximal one.
    if (remaining > 0) {
      const along = (remaining === 2 ? 0.25 : 0.42) + 0.12 * turn()
      remaining--
      sign *= -1
      return {
        child: true,
        base: at(host.path, along),
        angle: host.angle + sign * (0.49 + 0.7 * rng()),
        scale: (1 - 0.77 * along) * (1.09 + 0.28 * rng()),
        lift: 0.62 + 0.41 * rng(),
        rise: (willow ? 0.028 : 0.05) * p.height * (1 - u),
        radius: host.radius * (0.65 + 0.14 * turn()) * (1 - along) ** 0.86,
        arch: (willow ? 0.16 : 0.012) + 0.075 * turn(),
      }
    }
    const angle = offset + rank++ * 2.399963 + turn() * 0.43
    const light = cos(angle - sun)
    const horizontal = !willow && u < 0.53 && (i === 0 || rng() < 0.33)
    const weight = (1 - u) * (1 + 0.16 * light)
    remaining = u < 0.82 ? (rng() < 0.32 ? 2 : 1) : 0
    sign = turn() < 0 ? -1 : 1
    return {
      base: at(trunk, t),
      angle,
      scale: (willow ? 1.11 : 1.235) + 0.117 * light + 0.11 * turn() - 0.09 * u,
      lift: horizontal ? 0.81 : 0.99 + 0.19 * turn(),
      rise: p.height * weight * (willow ? -0.029 : horizontal ? 0.029 : 0.098),
      radius: p.radius * min(0.61, (0.54 * weight + 0.061) * (0.94 + 0.16 * turn())),
      arch: willow ? 0.185 + 0.067 * turn() : (horizontal ? -0.016 : 0.064) + 0.078 * turn(),
    }
  }

  function record(seat, path) {
    if (!seat.child) host = { path, angle: seat.angle, radius: seat.radius }
  }

  function bend(point, level, t, lateral, length, phase) {
    if (level === 0) {
      // The tree changes direction where its dominant leader was replaced.
      const bend = lean * length * (t + 0.31 * sin(PI * t * 2))
      const recovery = max(0, t - knot) * length * 0.18
      point.x += bend * cos(sun) - recovery * cos(sun + 0.83)
      point.z += bend * sin(sun) - recovery * sin(sun + 0.83)
      return
    }
    if (t >= 1) return
    const envelope = length * sin(PI * t)
    if (level === 3) {
      if (willow) {
        const pull = length * (1 - t) * (1 - Math.exp(-t * 12)) * 0.072
        point.x += pull * cos(phase)
        point.z += pull * sin(phase)
      }
      return
    }
    // Older limbs have broad crooks and a smaller counter-bend. Keep both
    // endpoints fixed so the last bud is independent of curve sampling.
    const gain = envelope * (willow ? 0.043 : 0.086) * (0.43 + 0.73 * p.twist)
    point.addScaledVector(lateral, gain * (sin(6 * t + phase) + 0.43 * sin(15 * t - phase)))
    point.y += gain * (0.58 * sin(10 * t + phase) + (willow ? 0.25 : -0.21))
  }

  function relief(a, t, level) {
    if (level > 1) return 0
    const twist = 1.9 * t + 0.32 * sin(t * 11 + sun)
    const grain = 0.066 * sin(3 * a + twist) + 0.032 * sin(7 * a + 1.5 * twist)
    if (level) return grain + 0.1 * Math.exp(-12 * t)
    const ridge = (0.5 + 0.5 * cos(6 * a + 0.71 * sin(3 * a + sun) + twist)) ** 4
    return grain + (0.084 + ridge * p.flare * 0.36) * max(0, 1 - t * 3.8) ** 2
  }

  return { seat, record, bend, relief }
}
