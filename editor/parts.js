import { sprayAtlas } from '../src/broadleaf-sprays.js'
import { shootAtlas, longShoots } from '../src/shoot-atlas.js'
import { shaderKey, shaderSize } from '../src/shader/schema.js'
import { geometryKeys, leafMapKeys, barkMapKeys } from '../src/designer.js'
import { conditionMaterial } from '../src/conditions.js'
import { autumnMix } from '../src/autumn.js'
import { growthParameters } from '../src/growth.js'
import * as T from 'three'
import { meshAtlas } from '../src/plants/catalog.js'
import { grow } from '../src/grow.js'
import { generateMaps, createMaps } from '../src/maps.js'

// Dependency lists are also the cache keys. A change to a colour that influences
// vertex tint must invalidate geometry as well as the corresponding texture.
const fields = {
  geometry:
    'species seed habit variant planes coastalExposure windAngle detail curveRes ringRes bark barkType barkScale scars development leanZ height radius bend trunkNoise trunkNoiseScale trunkSmooth lean flare surfaceRoots branches start spread lift twist forks tipRadius irregularity density leafSize droop shape leaf tips variation weathering',
  bark: 'species seed resolution barkResolution bark barkType barkDevelopment ridges roughness weathering lichen scars',
  leaf: 'species seed resolution shape leaf tips spots veins',
}
export const parts = Object.keys(fields)
export function partKey(part, recipe) {
  const base =
    sourceKey(part, recipe) +
    (part !== 'geometry' && recipe.shader?.output?.[part + 'Size']
      ? '|size:' + shaderSize(recipe, part)
      : '')
  const key = shaderKey(recipe.shader, part === 'geometry' ? 'vertex' : part)
  return key ? base + '|shader:' + key : base
}
function sourceKey(part, recipe) {
  if (recipe.asset === 'rock') {
    if (part === 'leaf') return 'stone-empty'
    const keys =
      part === 'geometry'
        ? 'species seed variant detail height width depth roundness fractures layers pores'
        : 'species seed variant resolution matrix mineral roundness fractures layers pores relief roughness grain lichen'
    return (
      'stone|' +
      keys
        .split(' ')
        .map((k) => recipe[k])
        .join('|')
    )
  }
  if (recipe.asset === 'nature') {
    if (part === 'bark') return 'cutout'
    const keys =
      part === 'leaf'
        ? ['species', 'seed', 'resolution', 'roughness', 'veins']
        : [
            'species',
            'detail',
            'seed',
            'variant',
            'spread',
            'lean',
            'height',
            'variation',
            'leaf',
            'tips',
          ]
    return 'nature|' + keys.map((k) => recipe[k]).join('|')
  }
  if (part === 'bark' && recipe.planes) return 'cutout'
  recipe = growthParameters(recipe)
  if (part !== 'geometry') recipe = conditionMaterial(recipe)
  // Later autumn edits change vertex colours only. Reuse the leaf atlas.
  if (part === 'leaf' && recipe.autumn) recipe = { ...recipe, autumn: autumnMix(recipe) }
  const keys =
    fields[part] +
    (recipe.planes
      ? part === 'leaf'
        ? ' roughness'
        : ''
      : ' ' +
        (part === 'bark'
          ? barkMapKeys
          : part === 'leaf'
            ? [...leafMapKeys, 'development', 'habit', 'transmission', 'underside', 'undersideMix']
            : geometryKeys
        ).join(' ')) +
    (part !== 'bark' && recipe.frondWidth ? ' frondWidth frondArch unfurl' : '') +
    (part === 'leaf' && recipe.planes ? ' variant density variation' : '')
  return (
    (keys + (part === 'leaf' && meshAtlas(recipe) ? ' detail' : ''))
      .split(' ')
      .map((k) =>
        part === 'bark' && k === 'resolution' ? recipe.barkResolution || recipe.resolution : recipe[k],
      )
      .join('|') +
    (part === 'geometry' && recipe.branchSketch
      ? '|sketch:' + JSON.stringify(recipe.branchSketch)
      : '') +
    (part === 'geometry' && recipe.growth ? '|' + JSON.stringify(recipe.growth) : '') +
    (recipe.epiphytes && part !== 'bark'
      ? '|mounts' + (part === 'geometry' ? JSON.stringify(recipe.epiphytes) : '')
      : '') +
    (recipe.openGrown && part === 'geometry' ? '|open' : '') +
    (recipe.matureBark && part !== 'leaf' ? '|oldwood' : '') +
    (recipe.sprayLOD && part !== 'bark'
      ? '|sprays:' + sprayAtlas(recipe) + (part === 'leaf' ? recipe.bark + recipe.arrangement : '')
      : '') +
    (recipe.shootLOD && part !== 'bark'
      ? '|shoots:' +
        shootAtlas(recipe) +
        (part === 'leaf' ? recipe.bark : longShoots(recipe) ? ':tall' : '')
      : '') +
    (recipe.deadStubs && part === 'geometry' ? '|stubs' + JSON.stringify(recipe.deadStubs) : '') +
    (recipe.rootSite && part === 'geometry' ? '|site' + JSON.stringify(recipe.rootSite) : '')
  )
}

export function packGeometry(g, transfer) {
  g.computeBoundingBox()
  const { min, max } = g.boundingBox
  return {
    meshlets:
      g.meshlets && Object.fromEntries(Object.entries(g.meshlets).map(([key, a]) => [key, transfer(a)])),
    bounds: [...min, ...max],
    branchLayout: g.branchLayout,
    lodGrids: g.lodGrids && transfer(g.lodGrids),
    tipCaps: g.tipCaps && transfer(g.tipCaps),
    rigLinks: g.rigLinks && transfer(g.rigLinks),
    leafFrames: g.leafFrames && transfer(g.leafFrames),
    rigDetails: g.rigDetails && transfer(g.rigDetails),
    userData: g.userData,
    index: transfer(g.index.array),
    attribs: Object.entries(g.attributes).map(([name, a]) => [name, transfer(a.array), a.itemSize]),
  }
}

export function packMaps(maps, transfer) {
  const data = {}
  for (const [name, texture] of Object.entries(maps)) data[name] = transfer(texture.image.data)
  if (maps.albedo.mipmaps.length)
    data.mips = maps.albedo.mipmaps.slice(1).map((mip) => transfer(mip.data))
  return data
}

export function prepare(part, recipe) {
  const buffers = []
  const transfer = (a) => {
    buffers.push(a.buffer)
    return a
  }
  if (part === 'geometry') {
    const { wood, foliage, leaves } = grow(recipe)
    return {
      data: { wood: packGeometry(wood, transfer), foliage: packGeometry(foliage, transfer), leaves },
      buffers,
    }
  }
  const maps = generateMaps(recipe, part)
  return { data: packMaps(maps, transfer), buffers }
}

export function hydrate(part, recipe, data) {
  if (part !== 'geometry')
    return createMaps(
      data,
      Math.sqrt(data.albedo.length / 4),
      recipe.asset === 'rock' && part === 'bark' ? 'stone' : part,
    )
  function unpack({
    bounds,
    index,
    attribs,
    meshlets,
    userData,
    branchLayout,
    lodGrids,
    tipCaps,
    rigLinks,
    rigDetails,
    leafFrames,
  }) {
    const g = new T.BufferGeometry()
    for (const [name, array, n] of attribs) g.setAttribute(name, new T.BufferAttribute(array, n))
    if (meshlets) g.meshlets = meshlets
    if (branchLayout) g.branchLayout = branchLayout
    if (lodGrids) g.lodGrids = lodGrids
    if (tipCaps) g.tipCaps = tipCaps
    if (rigLinks) g.rigLinks = rigLinks
    if (leafFrames) g.leafFrames = leafFrames
    if (rigDetails) g.rigDetails = rigDetails
    if (userData) g.userData = userData
    g.setIndex(new T.BufferAttribute(index, 1))
    g.boundingBox = new T.Box3(new T.Vector3().fromArray(bounds), new T.Vector3().fromArray(bounds, 3))
    g.boundingSphere = g.boundingBox.getBoundingSphere(new T.Sphere())
    return g
  }
  const wood = unpack(data.wood),
    foliage = unpack(data.foliage)
  return {
    wood,
    foliage,
    leaves: data.leaves,
    bounds: wood.boundingBox.clone().union(foliage.boundingBox),
  }
}
