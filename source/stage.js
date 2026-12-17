import * as T from 'three'
import {residentLibrary,createRange} from './range/pool.js'
import {standCollision} from './range/solid.js'
import {seatTrees} from './world/terrain.js'
import {createSpecimenGround} from './range/specimen-ground.js'
import {footpath, clipGrass} from './world/track.js'
import {createFringe} from './range/fringe.js'
import {frameBudget} from './range/timing.js'
import { buildOak } from './oak.js'
import { recipe } from './recipe.js'
import { createSite } from './site/index.js'
import { layoutFor, sites, pathX } from './world/layout.js'
import { nursery } from './world/nursery.js'
import { landscapeAssets } from './world/assets.js'
import { growStand, dressStand, forest } from './world/forest.js'
import { lighting } from './world/lighting.js'
import { growGrass } from './world/grass.js'
import { makeAtmosphere } from './world/air.js'
import { substrate } from './world/floor.js'
const oakInput=(seed,quality)=>({...recipe,seed,...(quality==='specimen'
  ?{heartwood:{grade:'ultra',character:.78,age:.9}}
  :quality==='ultra'?{heartwood:{forest:true,skin:false,character:.78,age:.9}}:{})})
const tick = () => new Promise((resolve) => requestAnimationFrame(resolve))
export const visualDefaults = {
  range:true,automatic:true,
  leaves: true,
  lod: true,
  motion: true,
  site: true,
  foliage: true,
  debug: 'off',
  woodland: true,
  floor: true,
  grass: true,
  wind: 0.56,
  light: 'morning',
  scan: 0.74,
  focus: true,
  atmosphere: true,
}
export const views = {
  clearing: [[3.9, 1.63, 9.24], [0.14, 3.8, 0.18], 62],
  branch: [[2.81, 1.56, 5.08], [1.87, 1.52, 2.95], 47],
  leaf: [[2.53, 1.54, 3.92], [2.28, 1.55, 3.36], 42],
  sky: [[2.7, 1.34, 4.49], [2.13, 2.2, 2.71], 48],
  passage: [[4.17, 1.58, 5.85], [2.14, 1.47, 2.95], 46],
  root: [[-1.23, 0.59, 2.73], [-0.12, 0.28, 0.61], 51],
  crown: [[-3.14, 1.32, 15.78], [0.12, 4.86, 0.12], 54],
  distance: [[1.3, 1.71, 57.5], [0, 4.5, 0.1], 38],
  trail: [[3.48, 1.68, 16.3], [0.08, 4.67, 0.09], 49],
  sun: [[-3.8, 1.37, 5.8], [0.44, 2.56, 0.54], 53],
  low: [[-1.85, 0.29, 1.24], [0.1, 0.56, 0.05], 48],
  grass: [[4.37, 0.54, 4.5], [2.37, 0.28, 2.78], 48],
}
function createRenderer(canvas, quality) {
  const options = { powerPreference: 'high-performance', alpha: false, antialias: true, stencil: false }
  // Keep the edge alpha from alpha-to-coverage inside the WebGL framebuffer.
  const gl = canvas.getContext('webgl2', options)
  if (!gl) throw Error('WebGL 2 is unavailable. Enable graphics acceleration to view this scene.')
  const renderer = new T.WebGLRenderer({ ...options, canvas, context: gl })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  renderer.info.autoReset = false
  return renderer
}
export async function makeStage({
  canvas = document.querySelector('canvas'),
  location = 'edge',
  quality = 'high',
  status = () => {},
} = {}) {
  const renderer = createRenderer(canvas, quality),
    gl = renderer.getContext()
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(54, innerWidth / innerHeight, 0.035, 158)
  const settings = { ...visualDefaults }
  let build = 0,
    world,
    light,
    stand,
    library,
    budget,
    assets,
    air
  const started = performance.now()
  const loader = nursery(Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 6) - 2)))
  const gpu = gl.getParameter(
    gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL || gl.RENDERER,
  )
  const phases = []
  const step = (title) => phases.push([title, +(performance.now() - started).toFixed(1)])
  const state = { gpu, quality, location, frames: 0, phases, cap: quality === 'balanced' ? 1600 : 1920 }
  function resize(w = innerWidth, h = innerHeight) {
    const ratio = Math.min(devicePixelRatio, 1.62, Math.sqrt((state.cap * state.cap * 9) / 16 / (w * h)))
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    state.width = gl.drawingBufferWidth
    state.height = gl.drawingBufferHeight
    air?.resize(state.width, state.height)
  }
  resize()
  let focus = 0
  function pose(position, target, fov, near = false) {
    focus = near ? Math.hypot(...position.map((x, i) => x - target[i])) : 0
    camera.position.fromArray(position)
    camera.lookAt(...target)
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  function bookmark(id) {
    const tuple = world.hero.site.shots[id] ?? views[id]
    if (!tuple) throw Error('Unknown view')
    const [position, target, fov] = tuple
    const from = [...position],
      aim = [...target]
    if (!world.hero.site.shots[id]) {
      const lift = world.layout.ground(position[0], position[2])
      from[1] += lift
      if (['passage', 'branch', 'leaf', 'sky'].includes(id)) from[1] -= lift * 0.92
    }
    pose(from, aim, fov, ['branch', 'sky', 'leaf', 'bark', 'roots', 'scar', 'low', 'grass'].includes(id))
    world.hero.reset()
  }
  function configure(next) {
    const before = settings.light,
      old = { ...settings }
    Object.assign(settings, next)
    if (!world) return
    const { hero, wood, grass, floor } = world
    hero.configure(settings)
    hero.site.setScan(settings.scan)
    if (old.leaves !== settings.leaves) light.roof.bind(hero.distance.group)
    wood.configure(settings)
    floor.configure(settings)
    grass.group.visible = settings.grass && settings.woodland
    floor.mesh.visible = settings.floor
    light.roof.amount.value = +settings.woodland
    if (settings.light !== before) light.illuminant(settings.light)
    renderer.shadowMap.needsUpdate = true
  }
  let beforeRender
  let lastWind = -1,
    lastTime = -1,
    lastDetail = -1,
    livePose = false,
    lastShadowRange = false
  function draw(dt = 0, seconds = 0, actors = [], wind = settings.wind) {
    const { hero, wood, grass } = world
    const measuring=dt>0 && settings.automatic!==null
    if(measuring)budget.begin(dt,settings.automatic && settings.range,settings.fps)
    const phase = hero.update(camera, dt, seconds, wind, actors)
    const bushes=wood.shrubs.update(dt,actors[0],settings.range && settings.motion && settings.woodland)
    const local=world.range.update(camera,dt,actors,settings,budget.state.limit)
    const shadows=light.follow(camera,world.layout,settings.weather)
    if (settings.woodland) {
      wood.update(camera, seconds, wind,local.dirty)
      if (settings.grass) {
        grass.update(camera, seconds, wind)
        world.fringe.update(camera, seconds, wind)
      }
    }
    const animated = Boolean(hero.rig.status.active || (actors.length && dt && hero.rig.status.changed))
    const range = camera.position.lengthSq() < 33 * 33
    if (
      local.dirty || shadows || animated ||
      livePose ||
      range !== lastShadowRange ||
      lastDetail !== phase.from + phase.mix ||
      lastWind !== wind ||
      (wind && seconds !== lastTime)
    )
      renderer.shadowMap.needsUpdate = true
    lastWind = wind
    lastTime = seconds
    lastDetail = phase.from + phase.mix
    livePose = animated
    lastShadowRange = range
    beforeRender?.()
    renderer.info.reset()
    try{air.render(settings, focus)}finally{if(measuring)budget.end()}
    state.frames++
    state.triangles = renderer.info.render.triangles
    state.calls = renderer.info.render.calls
    state.heroTriangles =
      phase.triangles +
      (hero.site.group.visible ? (hero.site.status?.triangles ?? hero.site.stats.triangles) : 0)
    state.level = phase.from + phase.mix
    state.active = hero.rig.status.active || phase.animating || local.animated || bushes
    return state
  }
  async function plant(id, tree, outer) {
    if (!Object.hasOwn(sites, id)) throw Error('Unknown site')
    const token = ++build
    step('Plan site')
    const layout = layoutFor(id)
    const { ground, site, neighbours } = layout
    status('Growing the oak', 0.72)
    const sourcePromise = tree ?? loader.get(oakInput(site.seed, quality))
    const chunks = outer ?? loader.meadow(id, quality)
    const source = await sourcePromise
    if (token !== build) {
      source.dispose()
      return false
    }
    const previous = world
    await tick()
    step('Build oak')
    const hero = buildOak({
      seed: site.seed,
      ground,
      neighbours,
      maps: assets.maps,
      atlas: assets.atlas,
      quality,
      siteFactory: createSite,
      siteOptions: site,
      source,
      layout,
    })
    status('Settling the roots', 0.8)
    await tick()
    step('Prepare stands')
    seatTrees(layout,stand)
    const rootSurface=quality==='specimen'?createSpecimenGround(layout,stand):null
    const range=createRange({layout,stand,library,quality,assets,ground:rootSurface})
    const solid=standCollision(layout,stand)
    const guide=footpath(layout,range,solid)
    step('Build floor')
    const floor = substrate(layout, hero.site, assets.maps)
    step('Fill stand')
    const wood = forest(layout, stand, assets, quality,range.weights,rootSurface)
    status('Filling in the undergrowth', 0.9)
    await tick()
    const farGrass = await chunks
    step('Build grass')
    const grass = growGrass(layout, hero.site, hero.rig, quality, floor.stamp, farGrass)
    step('Bind scene')
    const fringe=createFringe({layout,quality,rig:hero.rig})
    for(const mesh of grass.group.children)clipGrass(mesh,layout)
    grass.group.add(fringe.group)
    const group = new T.Group()
    group.add(hero.group, floor.mesh, wood.group, grass.group,range.group)
    const next = {
      hero,range,solid,fringe,guide,
      floor,
      wood,
      grass,
      group,
      layout,
      dispose() {
        group.removeFromParent()
        fringe.dispose()
        range.dispose()
        grass.dispose()
        wood.dispose()
        layout.track.dispose()
        floor.dispose()
        hero.dispose()
      },
    }
    if (token !== build) {
      next.dispose()
      return false
    }
    previous?.dispose()
    world = next
    state.location = id
    scene.add(group)
    light.roof.bind(group)
    hero.distance.setNear(hero.studio)
    light.roof.bind(hero.distance.group)
    hero.distance.setNear(hero.crown.group)
    configure({})
    step('Bake light')
    light.illuminant(settings.light, wood)
    status('Preparing light and shade', 0.96)
    await tick()
    return true
  }
  const progress = () => {
    count++
    status('Growing the stand', 0.07 + Math.min(0.62, count * 0.029))
  }
  let count = 0
  status('Reading the site', 0.05)
  let source
  step('Load')
  const ready = Promise.all([
    loader.get(oakInput(sites[location].seed, quality)),
    landscapeAssets(quality, progress, (t) => renderer.initTexture(t)),
    growStand(loader, progress, quality),
  ])
  const grassReady = loader.meadow(location, quality)
  ;[source, assets, stand] = await ready
  step('Assets ready')
  status('Preparing nearby branches',.69)
  await tick()
  dressStand(stand,assets)
  library=residentLibrary(stand,assets,quality)
  if(quality==='specimen'){
    // Every contact palette is distinct, even for neighbouring copies of
    // a species. Upload all slots before the player can walk into a group.
    for(const record of library.records)for(const slot of record.seats)slot.rig.upload(renderer)
  }
  budget=frameBudget(gl,library.capacity)
  step('Resident meshes ready')
  light = lighting(renderer, scene, assets, quality)
  air = makeAtmosphere(renderer, scene, camera, light, quality, location === 'walk')
  air.resize(state.width, state.height)
  await plant(location, source, grassReady)
  step('First frame')
  bookmark('branch')
  draw(0, 0, [], 0)
  state.initialMs = performance.now() - started
  step('Draw complete')
  // Compile the actual material variants and upload the discrete index buffers
  // before the first walk. In particular L0 -> L1 also owns replacement shoots.
  function prime() {
    const restore = { ...settings }
    const bounds = world.hero.tree.bounds
    const middle = bounds.getCenter(new T.Vector3())
    const height = bounds.max.y - bounds.min.y
    const pos = new T.Vector3(1, 1.63, 10)
    for (const on of [false, true]) {
      configure({ leaves: on, site: on, lod: on, motion: on, debug: 'off' })
      for (const projected of [0.16, 0.36, 0.74, 1.1, 1.55]) {
        pos.z = projected < 0.2 ? 58 : projected < 0.42 ? 27 : projected < 0.9 ? 15 : 8
        const fov = T.MathUtils.radToDeg(2 * Math.atan(height / (2 * pos.distanceTo(middle) * projected)))
        pose(pos.toArray(), middle.toArray(), fov)
        draw(0, 0, [], 0)
      }
    }
    configure({...restore,range:true})
    // Upload each species' close grid, vertex palette, root atlas, and
    // shadow variants at load time. No first-contact shader compilation.
    for(const plot of world.layout.plots){
      const t=plot[0]
      world.range.reset()
      pose([t.x+1.4,t.y+1.72,t.z+2.35],[t.x,t.y+2.3,t.z],68)
      draw(0,0,[],0)
    }
    // Exercise the start, bends and exit of the path, including the first
    // movement step, before returning control to the player. This also
    // uploads the grass patches outside the clearing's starting frustum.
    const walk=world.guide.walk
    configure({automatic:null})
    for(const u of [0,.28,.39,.99]){
      const {p,q,actor}=walk.at(u*walk.length)
      pose(p.toArray(),q.toArray(),67)
      world.range.reset()
      draw(1/60,0,[actor],.56)
    }
    world.hero.reset()
    world.wood.shrubs.update(0,null,false)
    world.range.reset()
    configure(restore)
    step('Levels ready')
  }
  function dispose() {
    build++
    loader.close()
    world?.dispose()
    library.dispose()
    budget.dispose()
    air.dispose()
    light.dispose()
    for (const t of stand) t.dispose()
    for (const maps of [assets.maps, assets.atlas, assets.birch, assets.beech,assets.hazel]) for (const t of Object.values(maps)) t.dispose()
    const scans=new Set()
    for(const entry of Object.values(assets.bark??{}))
      for(const image of Object.values(entry).flat()) if(image?.isTexture)scans.add(image)
    for(const image of scans)if(!Object.values(assets.maps).includes(image))image.dispose()
    for (const group of Object.values(assets.props))
      for (const m of group) {
        for (const x of Object.values(m.material)) if (x?.isTexture) x.dispose()
        for (const g of m.userData.shapes ?? [m.geometry]) g.dispose()
        m.material.dispose()
      }
    assets.hdr.dispose()
    renderer.dispose()
  }
  return {
    get world() {
      return world
    },
    get exportMaps() {
      return assets.maps
    },
    scene,
    camera,
    renderer,
    state,
    pose,
    clearFocus() {
      focus = 0
    },
    bookmark,
    onBeforeRender(fn) { beforeRender=fn },
    configure,
    settings,
    draw,
    resize,
    light,
    air,
    plant,
    prime,
    dispose,
    loader,
    budget,
    gl,
  }
}
