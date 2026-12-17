import { hardLevel, spatialLevel, smooth, validateThresholds } from './selection.js'
import { Group, Vector3 } from 'three'
import { reduce, linkLevels } from './geometry.js'
import { bindLevel, ownMaterials, freeMaterials } from './shaders.js'
import { bridgeNear } from './bridge.js'
import { balanceCoverage } from './coverage.js'
import { attachSprays } from './support.js'

export { createDistanceBatch } from './instances.js'

// Projected tree height divided by viewport height. An off-axis tree should
// not jump between levels just because the viewer turned their head.
const heroThresholds = [1.1, 0.58, 0.235]
const gameFactors = [0.12, Math.sqrt(0.12 * 0.012), 0.012]

function borrowNear(near) {
  const model = new Group()
  for (const source of near.children.slice(0, 2)) {
    const mesh = source.clone(false)
    mesh.onBeforeRender = source.onBeforeRender
    mesh.onAfterRender = source.onAfterRender
    ownMaterials(mesh, source)
    model.add(mesh)
  }
  return model
}

function release(levels) {
  for (const { model, owned } of levels) {
    for (const mesh of model.children) {
      freeMaterials(mesh)
      if (owned) mesh.geometry.dispose()
    }
  }
}

function build(tree, near, prepare, sources, coverage, support) {
  const levels = [{ model: borrowNear(near), owned: false }]
  try {
    for (const level of reduce(tree, gameFactors, true)) {
      level.owned = true
      for (const mesh of level.model.children) ownMaterials(mesh)
      levels.push(level)
    }
    for (let i = 1; i < levels.length; i++) {
      prepare?.(levels[i].model, { level: i, source: tree, near })
      levels[i].model.children[0].geometry.deleteAttribute('sourceIndex')
    }
    const tune = () => {
      if (typeof support === 'function' ? support(near) : support) {
        attachSprays(tree, levels.slice(1))
      }
      const active = typeof coverage === 'function' ? coverage(near) : coverage
      if (active) levels.tune = balanceCoverage(tree, levels.slice(1))
    }
    levels.bridge = bridgeNear(tree, levels, sources?.(near), tune)
    if (!levels.bridge) tune()
    for (let i = 1; i < levels.length - 1; i++) linkLevels(levels[i], levels[i + 1])
    for (const [i, level] of levels.entries()) {
      level.rings = null
      level.anchors = null
      level.model.name = 'Distance ' + i
      level.state = bindLevel(level.model, {
        morph: i === 1 || i === 2 || (i === 0 && levels.bridge),
        gate: !levels.bridge && i < 2,
        instanced: false,
        bridge: i === 0 && levels.bridge,
      })
      if (i) {
        for (const mesh of level.model.children) {
          mesh.geometry.computeBoundingSphere()
          // Include target positions during the handoff and a moving crown.
          mesh.geometry.boundingSphere.radius += Math.max(0.45, tree.recipe.height * 0.09)
        }
      }
    }
    return levels
  } catch (error) {
    release(levels)
    throw error
  }
}

/**
 * Wraps one local-space library tree. Its textures and wind uniforms remain
 * owned by the caller. Supply a separate near group to replace only level 0.
 * The controller never reparents the input. Call update before rendering.
 */
export function createDistance(
  tree,
  {
    near = tree,
    enabled = true,
    prepare,
    sources,
    thresholds = heroThresholds,
    duration = 0.52,
    coverage = true,
    support = false,
  } = {},
) {
  validateThresholds(thresholds, 3)
  if (!Number.isFinite(duration) || duration <= 0) throw RangeError('Expected positive fade duration')
  const group = new Group()
  const center = tree.bounds.getCenter(new Vector3())
  const height = tree.bounds.max.y - tree.bounds.min.y
  const world = new Vector3(),
    eye = new Vector3()
  const variants = new Map()
  const status = {
    level: 0,
    from: 0,
    to: 0,
    mix: 0,
    transition: false,
    animating: false,
    triangles: 0,
    calls: 0,
    coverage: 0,
    enabled,
  }
  let levels,
    foliage = true,
    selected = null,
    handoff = 0,
    hard = -1

  function show(phase) {
    const from = Math.floor(phase),
      to = Math.ceil(phase),
      mix = phase - from
    status.from = from
    status.to = to
    status.mix = mix
    status.transition = from !== to
    status.animating = from === 0 && to === 1 && !levels.bridge
    status.method = levels.bridge ? 'morph' : 'dissolve'
    status.level = Math.round(phase)
    status.triangles = status.calls = 0
    for (let i = 0; i < levels.length; i++) {
      const { model, state } = levels[i]
      // Only the unrelated hero handoff needs two draws per part.
      model.visible = i === from || (i === 1 && status.animating)
      state.amount.value = i === from && (i > 0 || levels.bridge) ? mix : 0
      state.gate.value = status.animating ? (i === 0 ? mix : -mix) : 0
      if (!model.visible) continue
      for (let j = 0; j < model.children.length; j++) {
        const mesh = model.children[j]
        mesh.visible = (j === 0 || foliage) && (j !== 2 || mix > 0) && mesh.geometry.index.count > 0
        if (mesh.visible && mesh.material.visible) {
          status.triangles += mesh.geometry.index.count / 3
          status.calls++
        }
      }
    }
    return status
  }

  function setNear(next) {
    if (selected === next) return
    if (!next?.children?.[0]?.isMesh || !next.children[1]?.isMesh)
      throw TypeError('Expected local wood and leaf meshes')
    if (!variants.has(next)) variants.set(next, build(tree, next, prepare, sources, coverage, support))
    levels = variants.get(next)
    levels.tune?.(status.enabled)
    selected = next
    group.clear()
    for (const { model } of levels) group.add(model)
    show(status.from + status.mix)
  }

  function reset() {
    hard = -1
  }

  function setEnabled(on) {
    if (status.enabled === Boolean(on)) return
    status.enabled = Boolean(on)
    levels.tune?.(status.enabled)
    reset()
    show(status.level)
  }

  function setFoliage(on) {
    foliage = Boolean(on)
    show(status.from + status.mix)
  }

  function update(camera, dt = 1 / 60) {
    group.updateWorldMatrix(true, false)
    camera.updateWorldMatrix(true, false)
    const m = group.matrixWorld.elements
    const scale = Math.hypot(m[4], m[5], m[6])
    world.copy(center).applyMatrix4(group.matrixWorld)
    eye.setFromMatrixPosition(camera.matrixWorld)
    const distance = camera.isOrthographicCamera ? 1 : Math.max(1e-4, world.distanceTo(eye))
    const size = (height * scale * 0.5 * Math.abs(camera.projectionMatrix.elements[5])) / distance
    const first = hard < 0
    status.coverage = size
    hard = hardLevel(size, thresholds, Math.max(hard, 0))
    if (!status.enabled) return show(hard)
    if (levels.bridge) return show(spatialLevel(size, thresholds))
    const goal = Number(hard > 0)
    if (first || size < thresholds[0] * 0.64 || size > thresholds[0] * 1.65) {
      handoff = goal
    } else {
      const step = Math.max(0, Math.min(0.09, dt)) / duration
      handoff = goal ? Math.min(1, handoff + step) : Math.max(0, handoff - step)
    }
    if (handoff < 1) return show(smooth(handoff))
    return show(1 + spatialLevel(size, thresholds, 1))
  }

  function dispose() {
    group.clear()
    for (const levels of variants.values()) release(levels)
    variants.clear()
  }

  setNear(near)
  return {
    group,
    update,
    setEnabled,
    setNear,
    setFoliage,
    status,
    reset,
    dispose,
    thresholds: [...thresholds],
    // Deterministic inspection for tests or scrubbers. Update resumes from
    // the camera on the next frame, without preserving a stale timed blend.
    showLevel(value) {
      if (!Number.isFinite(value) || value < 0 || value > 3) throw RangeError('Expected level 0–3')
      reset()
      return show(value)
    },
  }
}
