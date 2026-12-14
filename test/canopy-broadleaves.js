// ENTRY=test/canopy-broadleaves.js node test/gpu.js
import { measure, summary } from './canopy-views.js'

const species = [
  ['English Oak', 413],
  ['Field Maple', 86061],
  ['Black Alder', 16227],
  ['Sweet Chestnut', 6938],
  ['Silver Birch', 6132],
  ['European Hornbeam', 3126],
  ['European Beech', 316],
  ['Small-leaved Lime', 472],
]
measure(
  species.map(([name, seed]) => [name, seed, 'sprays', { sprayLOD: true }]),
  (rows) => {
    for (const full of [false, true]) {
      const s = summary(rows.filter((r) => (r.profile === 'full') === full))
      if (
        s.pairs !== (full ? 128 : 256) ||
        s.jump > 0.03 ||
        s.overlap < (full ? 0.77 : 0.84) ||
        s.worstJump.jump > 0.08
      )
        throw Error('Broadleaf coverage regression ' + JSON.stringify(s))
    }
  },
  ['game', 'mobile', 'full'],
)
