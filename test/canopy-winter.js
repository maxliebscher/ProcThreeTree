// ENTRY=test/canopy-winter.js node test/gpu.js
import { measure } from './canopy-views.js'
const cases = [137, 2157, 19, 7729, 61357, 133168].map((seed) => [
  'Weeping Willow',
  seed,
  'winter',
  { habit: 'winter', shootLOD: true },
])
measure(cases, (_, s) => {
  if (s.pairs !== 192 || s.jump > 0.045 || s.worstJump.jump > 0.115 || s.overlap < 0.71)
    throw Error('Dormant willow coverage regression ' + JSON.stringify(s))
})
