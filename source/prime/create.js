import { ThreeJSTreeGen, createTree } from '../src/tree.js'
import { seatSprays } from './sprays.js'
import { grow } from '../src/grow.js'
import { rules } from '../src/rules.js'
import { woodProfile } from './bark/sculpt.js'
import { optionsFor } from './form.js'

// The opt-in profile travels with the recipe. No renderer or DOM is needed.
export function createSpecimen(input = {}) {
  const options = input.heartwood
  if (!options || options.grade === 'native') return createTree(input)
  const p = rules(input)
  if (p.planes || p.asset || p.habit === 'uprooted') return createTree(input)
  const c = optionsFor(p.seed, p.species, options)
  // Mature bark carries the remnants of a few shed laterals. The native
  // generator appends their capped grids after the last living shoot.
  if (!p.deadStubs && c.woundsEnabled && c.age * c.character > 0.43) {
    p.deadStubs = {
      amount: c.spruce ? 0.23 : c.oak ? 0.052 : 0.018,
      low: c.spruce ? 0.05 : 0.234,
      high: c.spruce ? 0.46 : 0.733,
      length: c.spruce ? 0.71 : 0.37,
      thickness: c.spruce ? 0.119 : c.oak ? 0.225 : 0.19,
      taper: 0.57,
      variation: 0.85,
    }
  }
  const geometry = grow(p, woodProfile(c))
  if (c.spruce && !p.rootSite) seatSprays(geometry.foliage, 0.035)
  return new ThreeJSTreeGen(p, { geometry })
}
// Match the source used by the single-tree viewer. Imported leaf atlases
// and scanned bark replace the temporary low-resolution maps after growth.
export function stagedRecipe(input) {
  const c = optionsFor(input.seed, input.species, input.heartwood)
  if (c.grade !== 'ultra') return input
  return {
    ...input,
    resolution: c.spruce ? input.resolution : 128,
    barkResolution: c.birch || c.beech ? input.barkResolution : 512,
  }
}

export const specimens = {
  'English Oak': {
    height: 10.4,
    radius: 0.58,
    bend: 0.66,
    flare: 0.64,
    twist: 0.78,
    start: 0.225,
    branches: 19,
    spread: 0.665,
    leafSize: 0.193,
    density: 1.26,
    irregularity: 0.76,
  },
  'Japanese Maple': {
    height: 5.7,
    radius: 0.305,
    bend: 0.68,
    flare: 0.53,
    twist: 0.86,
    start: 0.204,
    branches: 17,
    spread: 0.678,
    leafSize: 0.179,
    density: 1.25,
    irregularity: 0.77,
    leaf: '#b7551c',
    tips: '#faba3a',
  },
  'European Beech': {
    height: 15.6,
    radius: 0.535,
    bend: 0.33,
    branches: 22,
    spread: 0.49,
    leafSize: 0.21,
    density: 1.33,
  },
  'Silver Birch': {
    height: 13,
    radius: 0.225,
    start: 0.248,
    bend: 0.31,
    leafSize: 0.179,
    spread: 0.314,
    twist: 0.53,
  },
  'Norway Spruce': { height: 18.9, radius: 0.415, detail: 'closeup', bend: 0.12, start: 0.166, spread: 0.26 },
}
export function recipeFor(species, seed, options = {}) {
  const cfg = specimens[species] ?? {}
  const age = optionsFor(seed, species, options).age
  const p = rules({ species, ...cfg })
  return {
    species,
    ...cfg,
    seed: seed ?? p.seed,
    height: p.height * (0.68 + 0.375 * age),
    radius: p.radius * (0.415 + 0.699 * age),
    surfaceRoots: Number.isFinite(options.roots) ? Math.max(0, Math.min(options.roots, 1)) : 0.9,
    weathering: 0.15 + 0.21 * age,
    resolution: species === 'Norway Spruce' ? 1024 : 512,
    barkResolution: 1024,
    heartwood: { ...options },
  }
}
