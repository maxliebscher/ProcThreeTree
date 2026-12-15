// ENTRY=test/canopy-willow-close.js node test/gpu.js
import { measure, summary } from './canopy-views.js'

const cases = [137, 2157, 19, 2569, 1907, 7901].map((seed) => [
  'Weeping Willow',
  seed,
  'open with full-height sprays',
  {
    resolution: 1024,
    barkResolution: 256,
    shootLOD: true,
    openGrown: true,
    matureBark: true,
    surfaceRoots: 0.85,
    deadStubs: { amount: 0.32, low: 0.11, high: 0.35, scale: 0.66 },
  },
])
measure(
  cases,
  (rows) => {
    for (const full of [false, true]) {
      const s = summary(rows.filter((r) => (r.profile === 'full') === full))
      if (
        s.pairs !== (full ? 96 : 192) ||
        s.jump > 0.02 ||
        s.overlap < (full ? 0.69 : 0.79) ||
        s.worstJump.jump > 0.05
      )
        throw Error('Open willow coverage regression ' + JSON.stringify(s))
    }
  },
  ['game', 'mobile', 'full'],
)
