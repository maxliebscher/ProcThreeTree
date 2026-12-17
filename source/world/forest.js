import * as T from 'three'
import { createDistanceBatch } from '../distance/index.js'
import { treeSpecies } from './layout.js'
import { clusterProps } from './props.js'
import { clusterize } from '../spray.js'
import {shrubContact} from '../range/understory.js'
import {followGap} from '../range/light-gaps.js'
import {fitGroveBark} from '../prime/bark/surface.js'
import {standRecipe} from '../range/specimens.js'
const tmp = new T.Object3D()
function matrix(o) {
  tmp.scale.set(o.w, o.h, o.w)
  tmp.position.set(o.x, o.y, o.z)
  tmp.rotation.y = o.angle
  tmp.updateMatrix()
  return tmp.matrix.clone()
}
function colour(o) {
  const m = o.tint
  return new T.Color(m * (1 + 0.11 * Math.cos(o.angle * 2)), m, m * (0.87 + 0.16 * Math.sin(o.angle)))
}
export function growStand(nursery, onTree, quality) {
  const names = [...treeSpecies, 'Common Hazel']
  return Promise.all(
    names.map(async (species, i) => {
      const t = await nursery.get(standRecipe(i,quality))
      onTree?.()
      return t
    }),
  )
}
export function dressStand(stand,assets){
  for(const [i,t] of stand.entries()){
    if(assets.bark?.[i])fitGroveBark(t,assets.bark[i],assets.skins?null:1024)
    if (i !== 2) {
        t.originalLighting=t.children[1].material.onBeforeCompile
        const former = t.maps.leaf
        clusterize(t,[assets.birch,assets.beech,null,assets.atlas,assets.hazel][i])
        const m = t.children[1].material
        t.maps.leaf = { albedo: m.map, normal: m.normalMap, orm: m.roughnessMap }
        for (const texture of Object.values(former)) texture.dispose()
      }
  }
}
// Build one fixed filterable canopy for distant cast shadows, independent of
// the viewer and the changing render mesh. The live oak owns a finer shadow.
export function forest(layout, stand, assets, quality, weights, ground=null) {
  const group = new T.Group(),
    batches = [],
    scatter = [],
    casters = new T.Group()
  const casterMaterials = [],
    casterMeshes = []
  const { props } = assets
  const shrubs=shrubContact()
  const shadowSurfaces=[]
  function cast(source, matrices, gaps, height) {
    if (matrices.length === 0) return
    const opaque = !source.material.alphaTest,
      alpha = source.material.alphaTest
    const m = new T.MeshDepthMaterial({
      map: opaque ? null : source.material.map,
      alphaTest: alpha,
      alphaMap: source.material.alphaMap ?? null,
      side: T.DoubleSide,
      colorWrite: false,
    })
    let geometry=source.geometry
    if(gaps && Array.isArray(gaps)){
      // Only position and UV are needed by the fixed shadow caster.
      // Its instance order is independent of the visible draw list.
      const copy=new T.BufferGeometry()
      copy.setIndex(geometry.index)
      for(const key of ['position','uv'])copy.setAttribute(key,geometry.getAttribute(key))
      const pull=new T.InstancedBufferAttribute(new Float32Array(gaps.length*2),2)
      for(const [i,v]of gaps.entries())pull.setXY(i,v.x,v.y)
      copy.setAttribute('gapOffset',pull)
      followGap(m,height,'shadow')
      shadowSurfaces.push(copy)
      geometry=copy
    }
    const mesh = new T.InstancedMesh(geometry, m, matrices.length)
    matrices.forEach((v, i) => mesh.setMatrixAt(i, v))
    mesh.computeBoundingSphere()
    casters.add(mesh)
    casterMaterials.push(m)
    casterMeshes.push(mesh)
  }
  for (let i = 0; i < stand.length; i++) {
    const plants = layout.plots[i] ?? layout.undergrowth
    const under = i >= 4
    const transforms = plants.map(matrix),
      colors = plants.map((o) => colour(o).multiplyScalar(i === 0 ? 0.89 : under ? 0.77 : 0.82))
    const levels =
      quality === 'balanced' ? [0.027, 0.009, 0.0014] : under ? [0.04, 0.012, 0.0028]
       : quality === 'specimen' ? [.046, .015, .0027] : [0.052, 0.016, 0.0027]
    const gaps=(quality==='specimen'||quality==='ultra')&&!under?plants.map(p=>p.gap):null
    const batch = createDistanceBatch(stand[i], {
      gaps,
      terrain:ground && !under ? {indices:plants.map(ground.batch.index),bind:ground.batch.bind} : null,
      matrices: transforms,
      weights: weights?.[i],
      colors,
      support: true,
      castShadow: false,
      factors: levels,
      thresholds: under ? [0.42, 0.16] : [0.71, 0.295],
    })
    for (const sub of batch.group.children) {
      const m = sub.children[0].material
      m.color.setScalar(i === 1 ? 0.43 : i === 0 ? 0.73 : 0.91)
    }
    if(under)shrubs.bind(batch.group)
    group.add(batch.group)
    batches.push(batch)
    const central = transforms
    for (const mesh of batch.group.children[1].children) cast(mesh, central, gaps, stand[i].recipe.height)
  }
  for (const [name, places] of [
    ['rock_moss_set_01', layout.rocks],
    ['tree_stump_01', layout.stumps],
    ['fern_02', layout.ferns],
  ]) {
    for (const [i, source] of props[name].entries()) {
      const matches = places.filter((o) => o.kind === i)
      // Keep the fine shadow map restricted to the oak's immediate surroundings.
      for (const local of [false, true]) {
        const positions = matches.filter(
          (o) => Math.hypot(o.x, o.z) < (name === 'fern_02' ? 5.8 : 7.6) === local,
        )
        if (!positions.length) continue
        scatter.push(
          clusterProps({ name, source, positions, transform: matrix, colour, group, cast, quality }),
        )
      }
    }
  }
  group.name = 'Woodland'
  const stats = {
    trees: layout.trees.length,
    shrubs: layout.undergrowth.length,
    ferns: layout.ferns.length,
    rocks: layout.rocks.length,
    stumps: layout.stumps.length,
  }
  const lastView = new T.Matrix4(),
    lastOptics = new T.Matrix4()
  let dirty = true
  function update(camera, t, force, changed=false) {
    const refresh =
      changed || dirty || !camera.matrixWorld.equals(lastView) || !camera.projectionMatrix.equals(lastOptics)
    let total = 0,
      transitions = 0,
      visible = 0
    for (let i = 0; i < batches.length; i++) {
      stand[i].updateWind(t, force * (i === 4 ? 0.84 : 0.68), { direction: 18 })
      if (!refresh) continue
      const b = batches[i].update(camera)
      total += b.triangles
      transitions += b.transitions
      visible += b.visibleCount
    }
    if (!refresh) return
    lastView.copy(camera.matrixWorld)
    lastOptics.copy(camera.projectionMatrix)
    dirty = false
    for (const p of scatter) p.update(camera)
    Object.assign(stats, { total, transitions, visible })
  }
  function configure(settings) {
    dirty = true
    group.visible = settings.woodland
    for (const b of batches) b.setEnabled(settings.lod)
  }
  return {
    group,
    casters,shrubs,
    stats,
    batches,
    update,
    configure,
    dispose() {
      for (const batch of batches) batch.dispose()
      for (const prop of [...scatter, ...casterMeshes]) prop.dispose()
      for (const m of casterMaterials) m.dispose()
      for(const copy of shadowSurfaces)copy.dispose()
      group.removeFromParent()
      casters.removeFromParent()
    },
  }
}
