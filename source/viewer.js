import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { nursery } from './world/nursery.js'
import { makeSpecimen } from './prime/view-tree.js'
import { compose } from './prime/camera.js'
import { recipeFor, specimens } from './prime/create.js'
import { cameraPass } from './prime/camera-pass.js'
import { clearing } from './prime/clearing.js'
import { exportTree, exportKit, recipeJSON, saveLocal, specimenName } from './prime/export.js'

const $ = (id) => document.getElementById(id)
const all = (q) => [...document.querySelectorAll(q)]
const query = new URLSearchParams(location.search)
const speciesNames = {
  'English Oak': 'Quercus robur',
  'Japanese Maple': 'Acer palmatum',
  'European Beech': 'Fagus sylvatica',
  'Silver Birch': 'Betula pendula',
  'Norway Spruce': 'Picea abies',
}
const slugs = {
  oak: 'English Oak',
  maple: 'Japanese Maple',
  beech: 'European Beech',
  birch: 'Silver Birch',
  spruce: 'Norway Spruce',
}
const lightNames = ['glade', 'dawn', 'diffuse', 'studio']
const shots = ['tree', 'stem', 'fork', 'wound', 'roots', 'leaves']
const values = ['age', 'character', 'pressure', 'roots', 'moisture']
const can = $('surface'),
  factory = nursery(1)
const renderer = new T.WebGLRenderer({
  canvas: can,
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
})
const camera = new T.PerspectiveCamera(33, 1, 0.022, 190)
camera.position.set(6, 3, 10)
const controls = new OrbitControls(camera, can)
controls.enableDamping = false
controls.minDistance = 0.11
controls.maxDistance = 76
controls.maxPolarAngle = Math.PI * 0.671
controls.rotateSpeed = 0.49
controls.zoomSpeed = 0.84
const garden = clearing(renderer),
  lens = cameraPass(renderer)
const stored = new Map()
const startSpecies = slugs[query.get('species')] ?? 'Japanese Maple'
$('species').value = startSpecies
const params = {
  grade: query.get('grade') === 'native' ? 'native' : 'ultra',
  light: lightNames.includes(query.get('light')) ? query.get('light') : 'glade',
  shot: shots.includes(query.get('view')) ? query.get('view') : 'tree',
  lens: !!lens && query.get('focus') !== '0',
  wind: false,
  leaves: query.get('bare') !== '1',
  clay: query.get('clay') === '1',
  clean: query.get('clean') === '1',
}
const state = {
  frames: 0,
  busy: false,
  ready: false,
  exporting: false,
  queued: false,
  idle: true,
  width: 0,
  height: 0,
  programs: 0,
  lastGrowMs: 0,
  failed: null,
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
let orbitAdjusted = false,
  returnToWound = false
let model,
  frame = 0,
  last = -100,
  clock = 0,
  dirty = false,
  anim = null,
  switching = false
let statusTimer = 0,
  offset = 0,
  queue = null,
  serial = 0,
  disposed = false,
  init = true
function notify(msg, ms = 0) {
  clearTimeout(statusTimer)
  $('status').textContent = msg
  $('status').hidden = !msg
  if (ms)
    statusTimer = setTimeout(() => {
      $('status').hidden = true
    }, ms)
}
function describeError(e) {
  console.error(e)
  state.failed = e.message
  $('welcome').hidden = true
  notify('Could not complete the request. ' + e.message)
}
const down = (id, value) => $(id).setAttribute('aria-pressed', String(value))
function background() {
  garden.setLight(params.clay ? 'studio' : params.light)
}
function cleanUI() {
  $('ui').hidden = params.clean
  $('clean').setAttribute('aria-label', params.clean ? 'Show controls' : 'Hide controls')
  $('clean').title = params.clean ? 'Show controls · H' : 'Hide controls · H'
  $('clean').classList.toggle('reveal', params.clean)
  $('clean')
    .querySelector('use')
    .setAttribute('href', params.clean ? '#eye' : '#hide')
}
function seedFor(species) {
  return recipeFor(species).seed
}
function updateSliders() {
  for (const name of values) {
    const e = $(name),
      v = +e.value,
      p = (v - Number(e.min)) / (Number(e.max) - Number(e.min))
    e.style.setProperty('--ratio', 100 * p + '%')
    e.previousElementSibling.value =
      name === 'pressure' ? (v === 0 ? 'Even' : (v > 0 ? 'Right ' : 'Left ') + Math.abs(v)) : v + '%'
  }
}
function setDefaults(species) {
  $('seed').value = seedFor(species)
  for (const name of values) $(name).value = $(name).defaultValue
  $('scars').checked = true
  updateSliders()
}
setDefaults(startSpecies)
for (const name of [...values, 'seed'])
  if (query.has(name) && Number.isFinite(Number(query.get(name)))) $(name).value = query.get(name)
if (query.get('scars') === '0') $('scars').checked = false
$('light').value = params.light
$('loading').textContent = 'Growing ' + startSpecies + '…'
function recipe() {
  const species = $('species').value
  let seed = Math.round(Number($('seed').value))
  if (!$('seed').value || !Number.isFinite(seed) || seed < 0 || seed > 999999) seed = seedFor(species)
  $('seed').value = seed
  const extra = { grade: params.grade, scars: $('scars').checked }
  for (const name of values) extra[name] = +$(name).value / 100
  return recipeFor(species, seed, extra)
}
function setStateLink() {
  const input = recipe()
  const url = new URL(location.href)
  const q = url.searchParams
  q.set(
    'species',
    Object.keys(slugs).find((k) => slugs[k] === input.species),
  )
  q.set('seed', input.seed)
  for (const name of values) {
    if ($(name).value !== $(name).defaultValue) q.set(name, $(name).value)
    else q.delete(name)
  }
  for (const [name, value] of Object.entries({
    grade: params.grade === 'native' ? 'native' : null,
    view: params.shot === 'tree' ? null : params.shot,
    light: params.light === 'glade' ? null : params.light,
    scars: $('scars').checked ? null : '0',
    clay: params.clay ? '1' : null,
    bare: params.leaves ? null : '1',
    focus: params.lens ? null : '0',
    clean: params.clean ? '1' : null,
  })) {
    if (value) q.set(name, value)
    else q.delete(name)
  }
  history.replaceState(null, '', url)
}
function sync() {
  const native = params.grade === 'native'
  const name = $('species').value
  $('latin').textContent = speciesNames[name]
  $('export').disabled = !model || state.busy || state.exporting
  $('species').disabled = state.exporting
  $('seed').disabled = state.exporting
  for (const id of ['reset', 'open', 'shuffle', 'age']) $(id).disabled = state.exporting
  $('leaves').disabled = params.clay
  $('light').disabled = params.clay
  for (const name of ['character', 'pressure', 'scars', 'moisture'])
    $(name).disabled = native || state.exporting
  $('roots').disabled = state.exporting
  for (const btn of all('[data-grade]')) btn.disabled = state.exporting
  $('lens').disabled = !lens || params.clay || params.light === 'studio'
  for (const id of ['leaves', 'clay', 'wind', 'lens']) down(id, params[id])
  for (const btn of all('[data-shot]')) {
    const name = btn.dataset.shot
    btn.setAttribute('aria-pressed', String(name === params.shot))
    btn.disabled = name === 'wound' && (native || !model?.data.heartwood?.marks.some((m) => m.kind === 'cut'))
  }
  for (const e of all('[data-grade]'))
    e.setAttribute('aria-pressed', String(e.dataset.grade === params.grade))
  updateSliders()
  cleanUI()
  if (!model) return
  model.mode(params.leaves, params.clay)
  const { stats: s } = model
  const triangles = s.wood + (model.leaf.visible ? s.foliage : 0)
  const shown = model.input.heartwood.grade === 'ultra' ? 'Ultra' : 'Original'
  $('stats').textContent =
    shown +
    ' · ' +
    model.bounds.max.y.toFixed(1) +
    ' m · ' +
    triangles.toLocaleString('en-US') +
    ' triangles · ' +
    (model.leaf.visible ? '2 draws' : '1 draw')
  $('stats').title = 'Tree only, excluding the ground and shadow pass'
  $('glb').firstChild.textContent = model.leaf.visible ? 'Model ' : 'Bare tree '
  if (!state.busy) setStateLink()
  background()
  invalidate()
}
function draw() {
  if (!model || disposed) return
  model.tree.updateWind(clock, params.wind ? 0.43 : 0)
  if (params.lens && !params.clay && params.light !== 'studio')
    lens.draw(garden.scene, camera, controls.target.distanceTo(camera.position), params.light)
  else renderer.render(garden.scene, camera)
  state.frames++
  state.programs = renderer.info.programs.length
}
function animate(now) {
  frame = 0
  if (document.hidden || disposed) return
  const elapsed = now - last
  if (elapsed < 1000 / 60 - 0.42) {
    frame = requestAnimationFrame(animate)
    return
  }
  last = now
  if (params.wind) clock += Math.min(0.066, elapsed * 0.001)
  if (anim) {
    const t = T.MathUtils.clamp((now - anim.t) / anim.ms, 0, 1)
    const v = t * t * (3 - 2 * t)
    controls.target.lerpVectors(anim.a, anim.pose.aim, v)
    camera.position.lerpVectors(anim.eye, anim.pose.eye, v)
    camera.position.y = Math.max(0.045, camera.position.y)
    controls.update()
    if (t >= 1) anim = null
  }
  if (params.wind || dirty || anim) draw()
  dirty = false
  if ((params.wind || anim) && !frame) frame = requestAnimationFrame(animate)
  state.idle = !frame
}
function invalidate() {
  dirty = true
  if (frame || document.hidden || disposed) return
  state.idle = false
  frame = requestAnimationFrame(animate)
}
function resize() {
  const w = innerWidth,
    h = innerHeight
  const ratio = Math.min(devicePixelRatio, Math.sqrt((1920 * 1080) / (w * h)), 2)
  state.width = Math.round(w * ratio)
  state.height = Math.round(h * ratio)
  renderer.setSize(state.width, state.height, false)
  lens?.resize(state.width, state.height)
  camera.aspect = w / h
  offset = params.clean ? 0 : Math.min(w * 0.135, 125)
  if (offset) camera.setViewOffset(w, h, -offset, 0, w, h)
  else camera.clearViewOffset()
  camera.updateProjectionMatrix()
  invalidate()
}
function focus(key, now = false, reframe = false) {
  if (!model) return
  orbitAdjusted = false
  if (!reframe) returnToWound = false
  if (key === 'leaves' && !reframe) {
    params.leaves = true
    params.clay = false
  }
  if (key === 'wound' && !model.data.heartwood?.marks.some((m) => m.kind === 'cut')) key = 'stem'
  params.shot = key
  const pose = compose(model, key, camera, 1 - (2 * offset) / innerWidth)
  garden.focus(pose.aim, pose.d, pose.r)
  if (now || reduced) {
    anim = null
    camera.position.copy(pose.eye)
    controls.target.copy(pose.aim)
    controls.update()
  } else {
    anim = { pose, a: controls.target.clone(), eye: camera.position.clone(), t: performance.now(), ms: 540 }
  }
  sync()
}
controls.addEventListener('start', () => {
  anim = null
  orbitAdjusted = true
  returnToWound = false
})
controls.addEventListener('change', () => {
  if (!anim && model) {
    camera.position.y = Math.max(0.045, camera.position.y)
    garden.focus(controls.target, controls.target.distanceTo(camera.position), model.tree.recipe.radius)
  }
  invalidate()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(frame)
    frame = 0
    state.idle = true
  } else {
    last = performance.now() - 20
    invalidate()
  }
})
window.addEventListener('resize', () => {
  resize()
  if (model && !orbitAdjusted) focus(params.shot, true, true)
})
function build(keepCamera = false) {
  if (state.exporting) return
  queue = { input: recipe(), keepCamera, id: ++serial }
  if (switching) {
    state.queued = true
    return
  }
  load()
}
async function load() {
  switching = true
  state.busy = true
  sync()
  while (queue && !disposed) {
    const { input, keepCamera, id } = queue
    queue = null
    state.queued = false
    const name = input.heartwood.grade
    const key = JSON.stringify(input)
    const before = performance.now()
    const hit = stored.get(name)
    if (!hit || hit.key !== key)
      notify('Growing ' + input.species + ' · ' + (name === 'ultra' ? 'Ultra' : 'Original') + '…')
    try {
      const [next] = await Promise.all([
        hit?.key === key ? hit.model : makeSpecimen(factory, input),
        garden.ready,
      ])
      if (id !== serial || disposed) {
        if (next !== hit?.model) next.dispose()
        continue
      }
      const speciesChanged = model?.input.species !== input.species
      if (model) model.group.removeFromParent()
      if (hit?.model && hit.model !== next) hit.model.dispose()
      if (speciesChanged) {
        for (const [k, item] of stored)
          if (k !== name) {
            item.model.dispose()
            stored.delete(k)
          }
      }
      stored.set(name, { key, model: next })
      model = next
      garden.scene.add(model.group)
      garden.contact(model)
      if (!keepCamera || init || speciesChanged) {
        returnToWound = false
        focus(params.shot, true, true)
      } else if (!orbitAdjusted) {
        // Keep the same world pose for a whole-tree comparison. Close-up
        // anchors move with the branch, so resolve them on the new mesh.
        const shot = returnToWound && name === 'ultra' ? 'wound' : params.shot
        returnToWound = shot === 'wound' && name === 'native'
        if (shot !== 'tree') focus(shot, true, true)
      } else if (params.shot === 'wound' && name === 'native') params.shot = 'stem'
      sync()
      draw()
      state.lastGrowMs = Math.round(performance.now() - before)
      state.ready = true
      state.failed = null
      notify('')
      init = false
      $('welcome').hidden = true
    } catch (error) {
      if (id === serial) describeError(error)
    }
  }
  state.busy = false
  switching = false
  sync()
}
function grade(name) {
  if (state.exporting) return
  if (name === params.grade) {
    if (model && !state.busy && !state.failed) {
      notify(
        name === 'ultra'
          ? 'Ultra is active. Press Q to see Original.'
          : 'Original is active. Press Q to see Ultra.',
        2600,
      )
    }
    return
  }
  params.grade = name
  build(true)
}
function options(id) {
  if (id === 'clean') {
    params.clean = !params.clean
    cleanUI()
    resize()
    if (model && !orbitAdjusted && params.shot === 'tree') focus('tree', true, true)
  } else params[id] = !params[id]
  if (id === 'clay' && params.clay && params.shot === 'leaves') focus('stem')
  sync()
}
async function restoreRecipe(file) {
  if (!file || state.exporting) return
  try {
    if (file.size > 65536) throw Error('Choose a Heartwood recipe under 64 KB.')
    const obj = JSON.parse(await file.text())
    const p = obj.recipe,
      o = p?.heartwood
    if (o && typeof o === 'object' && o.roots === undefined) o.roots = p.surfaceRoots
    if (
      obj.format !== 'heartwood/1' ||
      !Object.hasOwn(specimens, p?.species) ||
      !Number.isInteger(p.seed) ||
      p.seed < 0 ||
      p.seed > 999999 ||
      !['native', 'ultra'].includes(o?.grade) ||
      typeof o?.scars !== 'boolean' ||
      values.some((k) => !Number.isFinite(o[k]) || o[k] < (k === 'pressure' ? -1 : 0) || o[k] > 1)
    )
      throw Error('Choose a recipe saved by Heartwood.')
    $('species').value = p.species
    $('seed').value = p.seed
    for (const k of values) $(k).value = Math.round(o[k] * 100)
    $('scars').checked = o.scars
    params.grade = o.grade
    updateSliders()
    build()
  } catch (e) {
    notify(e instanceof SyntaxError ? 'The recipe is not valid JSON.' : e.message, 4500)
  }
}
$('open').onclick = () => $('file').click()
$('file').onchange = () => {
  const file = $('file').files[0]
  $('file').value = ''
  restoreRecipe(file)
}
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
})
window.addEventListener('drop', (e) => {
  if (e.dataTransfer?.files.length) {
    e.preventDefault()
    restoreRecipe(e.dataTransfer.files[0])
  }
})
function randomSeed() {
  if (!state.exporting) {
    $('seed').value = 1 + Math.floor(Math.random() * 999999)
    build()
  }
}
function menu(open) {
  $('menu').hidden = !open
  $('export').setAttribute('aria-expanded', String(open))
}
function newInput() {
  const input = recipe()
  if (
    model &&
    model.input.species === input.species &&
    model.input.seed === input.seed &&
    JSON.stringify(input) === JSON.stringify(model.input)
  )
    return
  build()
}
for (const btn of all('[data-shot]')) btn.onclick = () => focus(btn.dataset.shot)
for (const btn of all('[data-grade]')) btn.onclick = () => grade(btn.dataset.grade)
for (const id of ['wind', 'leaves', 'clay', 'clean', 'lens']) $(id).onclick = () => options(id)
$('shuffle').onclick = randomSeed
$('reset').onclick = () => {
  setDefaults($('species').value)
  build()
}
$('species').onchange = () => {
  const species = $('species').value
  $('seed').value = seedFor(species)
  build()
}
$('light').onchange = () => {
  params.light = $('light').value
  sync()
}
$('seed').onchange = $('scars').onchange = newInput
for (const name of values) {
  $(name).oninput = () => {
    updateSliders()
    if (name === 'moisture' && model?.bark && !state.busy) {
      const amount = +$(name).value / 100
      model.bark.setMoisture(amount)
      model.input.heartwood.moisture = amount
      const hit = stored.get('ultra')
      if (hit) hit.key = JSON.stringify(model.input)
      invalidate()
    }
  }
  $(name).onchange = () => {
    newInput()
    if (!state.busy) setStateLink()
  }
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.exporter')) menu(false)
})
$('export').onclick = () => menu($('menu').hidden)
async function download(id) {
  if (!model || state.busy || state.exporting) return
  const name = specimenName(model.input),
    leaves = model.leaf.visible
  menu(false)
  state.exporting = true
  sync()
  try {
    if (id === 'recipe')
      saveLocal(new Blob([recipeJSON(model.input)], { type: 'application/json' }), name + '.json')
    if (id === 'image') {
      const view = camera.view ? { ...camera.view } : null
      camera.clearViewOffset()
      draw()
      const encoded = new Promise((resolve) => can.toBlob(resolve, 'image/png'))
      if (view?.enabled)
        camera.setViewOffset(
          view.fullWidth,
          view.fullHeight,
          view.offsetX,
          view.offsetY,
          view.width,
          view.height,
        )
      invalidate()
      const blob = await encoded
      if (!blob) throw Error('PNG encoding failed')
      saveLocal(blob, name + '-' + params.shot + '.png')
    }
    if (id === 'kit') {
      notify('Collecting the game files…')
      const blob = await exportKit(model, leaves, (msg) => notify(msg))
      saveLocal(blob, name + (leaves ? '' : '-bare') + '-LOD.zip')
      notify('Four levels and collision · ' + (blob.size / 1e6).toFixed(1) + ' MB', 3200)
    }
    if (id === 'glb') {
      notify('Packing the model and textures…')
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const blob = await exportTree(model, leaves)
      saveLocal(blob, name + (leaves ? '' : '-bare') + '.glb')
      notify('Model ready · ' + (blob.size / 1e6).toFixed(1) + ' MB', 3200)
    }
  } catch (error) {
    describeError(error)
  } finally {
    state.exporting = false
    sync()
  }
}
for (const id of ['glb', 'kit', 'recipe', 'image']) $(id).onclick = () => download(id)
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
  if (e.key === 'Escape') {
    menu(false)
    if (params.clean) options('clean')
    return
  }
  if (e.target.matches('input,select,textarea')) return
  const key = e.key.toLowerCase()
  if (key === 'q') grade(params.grade === 'native' ? 'ultra' : 'native')
  if (key === 'r') randomSeed()
  const choice = { h: 'clean', w: 'wind', l: 'leaves', c: 'clay', f: 'lens' }[key]
  if (choice && !$(choice).disabled) options(choice)
  if (shots[+key - 1] && !all('[data-shot]')[+key - 1].disabled) focus(shots[+key - 1])
})
function release() {
  disposed = true
  cancelAnimationFrame(frame)
  controls.dispose()
  factory.close()
  for (const v of stored.values()) v.model.dispose()
  lens?.dispose()
  renderer.dispose()
}
window.addEventListener('pagehide', (e) => {
  if (!e.persisted) release()
})
if (query.has('qa'))
  window.study = {
    get model() {
      return model
    },
    garden,
    state,
    params,
    renderer,
    focus,
    camera,
    controls,
    release,
    exportTree,
    lens,
    draw,
    exportKit,
  }
resize()
build()
