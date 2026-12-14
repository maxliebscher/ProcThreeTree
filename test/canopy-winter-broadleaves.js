// ENTRY=test/canopy-winter-broadleaves.js node test/gpu.js
import { measure } from './canopy-views.js'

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
  species.map(([name, seed]) => [
    name,
    seed,
    'dormant',
    { habit: 'winter', surfaceRoots: 0.82, sprayLOD: true },
  ]),
  (_, s) => {
    if (s.pairs !== 256 || s.jump > 0.03 || s.overlap < 0.77 || s.worstJump.jump > 0.09)
      throw Error('Dormant broadleaf coverage regression ' + JSON.stringify(s))
  },
)
