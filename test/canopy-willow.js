// ENTRY=test/canopy-willow.js node test/gpu.js
import { measure, summary } from './canopy-views.js'

const cases = [137, 2157, 19, 7729, 61357, 133168].map((seed) => [
  'Weeping Willow',
  seed,
  'shoots',
  { shootLOD: true },
])
measure(
  cases,
  (rows) => {
    // The full profile also switches representations from individual leaves
    // to sprays. Keep that handoff visible in the report as a separate group.
    for (const full of [false, true]) {
      const s = summary(rows.filter((r) => (r.profile === 'full') === full))
      if (
        s.pairs !== (full ? 96 : 192) ||
        s.jump > (full ? 0.04 : 0.03) ||
        s.overlap < (full ? 0.71 : 0.82) ||
        s.worstJump.jump > 0.08
      )
        throw Error('Willow coverage regression ' + JSON.stringify(s))
    }
  },
  ['full', 'game', 'mobile'],
)
