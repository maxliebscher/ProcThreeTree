import { Vector3 } from 'three'

const ray = (a, r = 1, y = 0) => new Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
const turn = 2.39996

// One basal cane per branch. All blades, including the LOD source for a
// reproductive cluster, inherit a sampled point on the actual parent path.
export function cane(p, trunk, i, a, { at, limb, blade, r, j }) {
  const h = p.height,
    name = p.species
  const elder = name === 'American Elderberry',
    service = name === 'Serviceberry',
    sumac = name === 'Staghorn Sumac',
    bare = name === 'Winterberry',
    choke = name === 'Black Chokeberry'
  // Preserve the editor’s normalized blade slider while sizing whole compound leaves.
  const lengthScale =
    ({ 'Common Ninebark': 0.49, 'American Elderberry': 1.37, 'Black Chokeberry': 0.47, 'Staghorn Sumac': 1.39 }[
      name
    ] ?? 0.4) / 0.4
  const spread = Math.sqrt((i + 0.5) / p.branches)
  const reach = p.spread * spread * (0.79 + 0.12 * r())
  const rise = 0.77 - 0.24 * spread ** 2 + 0.09 * r()
  const radius = p.radius * ((sumac ? 0.84 : 0.33) + 0.12 * r())
  // Suckers emerge independently from a shallow horizontal root.
  const run = (sumac ? 0.17 : choke ? 0.104 : 0.04) * spread * h
  const root = limb(at(trunk, 0.12), ray(a, run, -0.009 * h), radius, 4, 5, 1, -0.06, 0.94)
  const stem = limb(
    at(root, 1),
    ray(a, h * reach - run, h * rise),
    radius,
    10,
    8,
    1,
    elder || name === 'Common Ninebark' ? 0.19 : 0.055,
    0.23,
  )
  function head(path, t, angle) {
    if ((service || name === 'Common Ninebark') && p.season && !(p.season.flowerOpen || p.season.seedFrac)) return
    const axis = ray(angle, 0.13, 1)
    if (service || choke) axis.setY(-0.86).add(ray(angle, 0.45))
    if (p.detail === 'closeup' && choke) axis.copy(ray(angle, 1, -0.42))
    if (bare) axis.copy(ray(angle, 1, 0.4))
    const size = {
      Serviceberry: 0.029,
      'Common Ninebark': 0.057,
      'American Elderberry': 0.083,
      'Black Chokeberry': 0.047,
      Winterberry: 0.011,
      'Staghorn Sumac': 0.05,
    }[name]
    const anchor = at(path, t)
    const side = ray(angle + Math.PI / 2)
    const ninebark = name === 'Common Ninebark' && p.season
    const length = h * size * (ninebark ? .38 + 1.17 * p.season.flowerOpen : 1) * (1 + 0.13 * j()) * (service && p.season ?
      p.season.seedFrac ? .78 : .6 + p.season.flowerOpen : 1)
    if (service && p.season?.flowerOpen) {
      // Short raceme of small flowers at different depths and pitches.
      for (let k = 0; k < 5; k++) {
        const az = angle + k * turn
        const dir = ray(az, .65, .32 + k * .15).normalize()
        const base = anchor.clone().addScaledVector(dir, length * .32).addScaledVector(ray(0, 0, 1), k * length * .135)
        blade(base, dir, ray(az + Math.PI / 2), length * .92, path[0], 1.25, .48, true, 0)
      }
      return
    }
    // Balanced cutouts need depth even when the viewer looks down the row.
    if (p.detail !== 'closeup')
      blade(
        anchor,
        axis.clone().normalize(),
        side.clone().cross(axis).normalize(),
        length,
        path[0],
        1.22,
        sumac ? 0.19 : 0.5,
        true,
        0,
      )
    blade(anchor, axis.normalize(), side, length, path[0], 1.32, sumac ? 0.19 : 0.5, true, 0)
  }
  function dress(path, angle) {
    if (!p.density) return
    if (bare && !p.season?.woodyId) {
      for (let k = 0; k < 8; k++) head(path, 0.09 + k * 0.12 + 0.035 * j(), angle + k * turn)
      return
    }
    const count = name === 'Common Ninebark' && p.season ? Math.round(p.density * 13 * p.season.leafFrac) :
      service && p.season ? Math.round(p.density * 8 * p.season.leafFrac) :
      Math.max(2, Math.round(p.density * (service ? 5 : elder ? 5 : sumac ? 12 : 13)))
    for (let k = 0; k < count; k++) {
      // Leave the end of the shoot bare below the upright fruit spike.
      const t = (sumac ? 0.64 : 0.12) + ((sumac ? 0.2 : elder ? 0.49 : choke ? 0.64 : 0.84) * k) / count
      const theta = angle + (elder ? (k * Math.PI) / 2 : k * turn) + 0.26 * j()
      for (let side = 0; side < (elder ? 2 : 1); side++) {
        const az = theta + side * Math.PI
        const axis = ray(az, 1, (sumac ? -0.52 + (0.55 * k) / count : 0.32) + 0.38 * j()).normalize()
        const length = h * (p.leafSize * lengthScale) * 0.1 * (1 + 0.19 * j())
        blade(at(path, t), axis, ray(az + Math.PI / 2), length, path[0], 1.19 + 0.16 * j())
      }
    }
    const display = p.detail === 'closeup' && (choke || name === 'Common Ninebark')
    if (j() < (display ? 0.97 : sumac ? 0.77 : choke ? 0.62 : elder ? -0.08 : 0.71)) head(path, 1, angle)
  }
  if (!sumac && !choke && !bare) dress(stem, a)
  for (let k = 0; k < p.forks; k++) {
    const t = (sumac ? 0.58 : 0.22) + ((sumac ? 0.4 : 0.76) * (k + 0.5)) / p.forks
    const angle = a + (k % 2 ? 1 : -1) * (1.02 + 0.75 * r())
    const start = at(stem, t)
    const height = sumac ? h * (0.84 + 0.09 * r()) - start.y : h * (0.17 + 0.1 * r())
    const fork = limb(
      start,
      ray(angle, h * (sumac ? 0.22 : 0.123) * (0.94 + 0.36 * r()), height),
      radius * (sumac ? 0.6 - 0.13 * t : 0.45 - 0.21 * t),
      6,
      6,
      2,
      elder ? 0.23 : sumac ? 0.32 : 0.08,
      0.21,
    )
    dress(fork, angle)
    const shoots = sumac ? 3 : service ? 7 : elder ? 3 : bare ? 2 : 4
    for (let m = 0; m < shoots; m++) {
      const az = angle + turn * m + r()
      const base = at(fork, 0.31 + (0.68 * (m + 0.5)) / shoots)
      const twig = limb(
        base,
        ray(az, h * (sumac ? 0.11 : 0.078), h * (0.071 + 0.049 * r())),
        radius * (sumac ? 0.27 : 0.105),
        4,
        4,
        3,
        sumac ? 0.32 : 0.045,
      )
      dress(twig, az)
    }
  }
}
