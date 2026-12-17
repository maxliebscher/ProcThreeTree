import { Group, BufferGeometry } from 'three'
import { createTree } from './src/index.js'
import { siteForm } from './world/opening.js'
import { recipe } from './recipe.js'
import { createCrown, copyMesh, disposeCopy } from './near/index.js'
import { createResponse } from './motion/index.js'
import { finishLeaves } from './prime/light/index.js'
import { createDistance } from './distance/index.js'

// Share the original growth skeleton and time between all four packages. Toggle
// the private near material variants without losing the camera or the wind phase.
export function buildOak({
  seed = 413,
  ground = () => 0,
  maps,
  atlas,
  siteFactory,
  neighbours,
  quality = 'high',
  siteOptions = {},
  source,
  layout,
}) {
  const tree = source ?? createTree({ ...recipe, seed })
  const crown = createCrown(tree, { atlas, neighbours, ground, quality })
  if(quality==='ultra'||quality==='specimen')finishLeaves(crown.leaf,{species:tree.recipe.species})
  const site = siteFactory?.(tree, { wood: crown.wood, maps, ground, ...siteOptions })
  const rig = createResponse(tree, { ground, maxHeight: 2.88 })
  rig.bindWood(crown.wood)
  rig.bindLeaves(crown.leaf, crown)
  // Private wrapper for the extra joint attribute in the studio variant.
  const old = tree.children[1].geometry,
    stock = new BufferGeometry()
  for (const [name, attr] of Object.entries(old.attributes)) stock.setAttribute(name, attr)
  stock.setIndex(old.index)
  stock.boundingSphere = old.boundingSphere?.clone() ?? null
  if (stock.boundingSphere) stock.boundingSphere.radius += 0.77
  const studioLeaf = copyMesh(tree.children[1], stock)
  rig.bindLeaves(studioLeaf)
  rig.prepare()
  const studio = new Group(),
    woodCopy = copyMesh(crown.wood)
  studio.add(woodCopy, studioLeaf)
  const distance = createDistance(tree, {
    near: crown.group,
    enabled: true,
    support: (near) => near === crown.group,
    prepare(model, opts) {
      crown.prepare(model, opts)
      site?.prepareReduced?.(model.children[0])
      rig.bindReduced?.(model)
    },
  })
  const growth = layout ? siteForm(layout) : null
  distance.setNear(studio)
  growth?.bind(distance.group)
  distance.setNear(crown.group)
  growth?.bind(distance.group)
  const group = new Group()
  group.add(distance.group)
  if (site) group.add(site.group)
  const settings = { leaves: true, lod: true, motion: true, site: true, foliage: true, debug: 'off' }
  let debug = null,
    hasMotion = false
  function configure(next) {
    const prev = { ...settings }
    Object.assign(settings, next)
    if (settings.leaves !== prev.leaves) distance.setNear(settings.leaves ? crown.group : studio)
    distance.setEnabled(settings.lod)
    distance.setFoliage(settings.foliage)
    if (!settings.motion && hasMotion) {
      rig.reset()
      hasMotion = false
    }
    site?.setEnabled(settings.site)
    growth?.enable(settings.site)
    site?.setDebug(['moisture', 'moss', 'roots'].includes(settings.debug) ? settings.debug : 'off')
    crown.setDebug(settings.debug)
    if (settings.debug === 'joints' && !debug) {
      debug = rig.debugView()
      group.add(debug)
    }
    if (debug) debug.visible = settings.debug === 'joints'
  }
  function update(camera, dt, seconds, wind, actors) {
    tree.updateWind(seconds, wind, { direction: 18, flutter: 0.88 })
    const status = distance.update(camera, dt)
    if (settings.motion && (actors?.length || rig.status.active || rig.status.actors)) {
      rig.update(dt, actors ?? [])
      hasMotion = true
    }
    if (site?.setCoverage) site.setCoverage(status.coverage)
    else if (site) site.group.visible = settings.site && status.coverage > 0.16
    return status
  }
  function reset() {
    distance.reset()
    rig.reset()
    hasMotion = false
  }
  function dispose() {
    group.removeFromParent()
    distance.dispose()
    rig.dispose()
    site?.dispose()
    disposeCopy(studioLeaf)
    disposeCopy(woodCopy)
    stock.dispose()
    crown.dispose()
    tree.dispose()
  }
  return {
    group,
    crown,
    studio,
    tree,
    rig,
    site,
    distance,
    growth,
    settings,
    configure,
    update,
    reset,
    dispose,
  }
}
