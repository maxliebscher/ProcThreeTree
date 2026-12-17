import * as T from 'three'
import { copyMesh, disposeCopy, createCrown, loadSummer } from '../near/index.js'
import { createNeedles } from './needles/index.js'
import { finishLeaves } from './light/index.js'
import { setBark, surfaceImages } from './bark/surface.js'
import { optionsFor } from './form.js'
import { stagedRecipe } from './create.js'

const atlasNames = {
  'Japanese Maple': 'maple-2048.bin',
  'English Oak': 'summer-2048.bin',
  'European Beech': 'beech-1024.bin',
  'Silver Birch': 'birch-1024.bin',
}
const atlases = new Map()
function loadAtlas(species) {
  if (!atlasNames[species]) return null
  if (!atlases.has(species)) atlases.set(species, loadSummer(atlasNames[species]))
  return atlases.get(species)
}

export function specimenCrown(tree, c, atlas, options = {}) {
  if (c.spruce) {
    const wood = copyMesh(tree.children[0])
    const detail = createNeedles(tree, { budget: c.forest ? 40000 : 110000 })
    const group = new T.Group()
    group.add(wood, detail.leaf)
    return {
      ...detail,
      group,
      wood,
      dispose() {
        detail.dispose()
        disposeCopy(wood)
      },
    }
  }
  const crown = createCrown(tree, { atlas, ...options })
  finishLeaves(crown.leaf, { species: c.species, strength: 1 })
  return crown
}

function shootTarget(tree, crown) {
  if (crown.focalPoint) return crown.focalPoint.clone()
  const frames = tree.children[1].geometry.leafFrames
  const point = new T.Vector3(),
    best = new T.Vector3()
  let high = -Infinity
  const h = tree.recipe.height
  function score() {
    const a = point.x * 0.42 + point.z * 0.908
    const d = Math.hypot(point.x, point.z)
    const value = a * 0.67 + d * 0.28 - 0.31 * Math.abs(point.y - Math.min(1.7, 0.35 * h))
    if (value > high) {
      high = value
      best.copy(point)
    }
  }
  if (crown.samples?.length) {
    for (const sample of crown.samples) {
      point.copy(sample.center)
      score()
    }
  } else if (crown.stats?.sourceIds?.length) {
    for (const id of crown.stats.sourceIds) {
      point.fromArray(frames, id * 11 + 1)
      score()
    }
  } else if (frames?.length) {
    for (let i = 0; i < frames.length; i += 11) {
      point.fromArray(frames, i + 1)
      score()
    }
  }
  if (!Number.isFinite(high)) best.set(0, h * 0.5, h * 0.25)
  return best
}

export async function makeSpecimen(factory, input) {
  const c = optionsFor(input.seed, input.species, input.heartwood)
  const ultra = c.grade === 'ultra'
  const source = stagedRecipe(input)
  const [tree, atlas, images] = await Promise.all([
    factory.get(source),
    ultra && loadAtlas(c.species),
    ultra && surfaceImages(c.species),
  ])
  const crown = ultra
    ? specimenCrown(tree, c, atlas)
    : {
        group: tree,
        wood: tree.children[0],
        leaf: tree.children[1],
        stats: tree.stats,
        dispose() {},
      }
  const { group, wood, leaf } = crown
  const bark = ultra ? setBark(wood, images, c) : null
  const bounds = new T.Box3().setFromObject(group, true)
  const data = wood.geometry.userData
  const stats = {
    triangles: (wood.geometry.index.count + leaf.geometry.index.count) / 3,
    wood: wood.geometry.index.count / 3,
    foliage: leaf.geometry.index.count / 3,
    knots: data.heartwood?.marks.length,
    axes: data.heartwood?.axes,
    leaves: tree.stats.leaves,
    blades: crown.stats.blades,
    needles: crown.stats.needles,
  }
  const target = shootTarget(tree, crown)
  const barkMat = wood.material
  const clay = new T.MeshStandardMaterial({ color: 0xb6ac9c, side: T.DoubleSide, roughness: 0.89 })
  function mode(leaves, study) {
    wood.material = study ? clay : barkMat
    leaf.visible = leaves && !study
  }
  return {
    tree,
    group,
    wood,
    leaf,
    bark,
    crown,
    bounds,
    data,
    stats,
    target,
    input,
    barkMat,
    mode,
    dispose() {
      group.removeFromParent()
      wood.material = barkMat
      bark?.dispose()
      crown.dispose()
      tree.dispose()
      clay.dispose()
    },
  }
}
