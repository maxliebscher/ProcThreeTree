// ENTRY=test/canopy-coverage.js node test/gpu.js
// Measure both sides of each mesh switch at the same camera and wind phase.
// Include a second seed of the two species with large observed silhouette jumps.
import { measure } from './canopy-views.js'

const cases = [
  ['English Oak', 413],
  ['Weeping Willow', 137],
  ['Silver Birch', 6132],
  ['Scots Pine', 98],
  ['European Beech', 316],
  ['European Hornbeam', 3126],
  ['Field Maple', 86061],
  ['Black Alder', 16227],
  ['Sweet Chestnut', 6938],
  ['European Silver Fir', 81582],
  ['Norway Spruce', 4053],
  ['Small-leaved Lime', 472],
  ['English Oak', 2041],
  ['Weeping Willow', 2157],
]

measure(cases, (_, { pairs }) => {
  if (pairs !== 448) throw Error('Incomplete canopy comparison')
})
