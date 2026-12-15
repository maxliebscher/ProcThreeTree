import * as T from 'three'
import { rootSiteSettings, siteLimits, siteStones } from '../src/root-site.js'
import { rootType, rootTypes } from '../src/root-growth.js'
import { placement, siteGLB, sitePreview } from './site-scene.js'
import { importRootProp } from './root-import.js'
import { download } from './export.js'
import { slider } from './controls.js'
import { svg } from './icons.js'
import { heading, summaryValue } from './inspector.js'
import './root-editor.css'

const $ = (id) => document.getElementById(id)
const round = (x) => Math.round(x * 1000) / 1000
const names = { rock: 'Boulder', box: 'Block', ramp: 'Wedge', cylinder: 'Cylinder', sphere: 'Sphere' }
const kinds = { rock: 'Mountain', box: 'Box', ramp: 'Triangle', cylinder: 'Hexagon', sphere: 'Globe' }
const buttons = (id, icon, label, tip = label) =>
  `<button type="button" id="${id}" title="${tip}" aria-label="${tip}">${svg(icon)}${label}</button>`
export function canPlant(p) {
  return p.habit !== 'uprooted' && !!rootType(p.species)
}
function shape(recipe, kind, index = 0) {
  const size = Math.max(0.12, Math.min(24, recipe.radius * 5.9))
  const x = index ? size * (index % 2 ? -1 : 1) * (0.61 + 0.14 * index) : 0
  return {
    kind,
    name: names[kind],
    seed: (recipe.seed + 1237 * index) % 1000000,
    x: round(x),
    z: index ? round(0.61 * size * Math.sin(2.4 * index)) : 0,
    lift: kind === 'rock' ? round(-size * 0.15) : 0,
    width: round(size),
    height: round(size * (kind === 'sphere' ? 1 : kind === 'rock' ? 0.56 : 0.42)),
    depth: round(size * (kind === 'sphere' || kind === 'cylinder' ? 1 : 0.86)),
  }
}

export function rootEditor({
  scene,
  ground,
  camera,
  renderer,
  controls,
  getRecipe,
  getTree,
  ready,
  notify,
  begin,
  update,
  redraw,
  open,
  focus,
  leave,
  invalidate,
  filename,
  canView,
}) {
  const preview = sitePreview(scene, ground)
  const canvas = renderer.domElement
  const ray = new T.Raycaster(),
    uv = new T.Vector2()
  let editing = false,
    selected = -1,
    hidden = false,
    planting = false,
    drag = null,
    refreshFields,
    needsFocus = false,
    woodOnly = true
  const config = () => getRecipe().rootSite
  const visible = () => !!config() && !hidden && canView()
  function invalidateView() {
    preview.visible(visible())
    preview.highlight(editing ? selected : -1)
    renderer.shadowMap.needsUpdate = true
    invalidate()
  }
  function setPlant(value) {
    planting = value
    canvas.classList.toggle('plantCursor', value)
    $('placeTrunk')?.classList.toggle('active', value)
    if (value) {
      hidden = false
      $('inspector').classList.remove('open')
      notify('Click a prop or the ground to position the trunk. Esc cancels.')
      invalidateView()
    }
  }
  function select(i) {
    selected = i
    redraw()
    invalidateView()
  }
  function close() {
    setPlant(false)
    editing = false
    $('rootSite').classList.remove('lit')
    $('rootSite').setAttribute('aria-pressed', 'false')
    invalidateView()
  }
  function done() {
    close()
    leave()
  }
  async function enter() {
    if (editing) return done()
    if (!(await ready()) || !canPlant(getRecipe())) return
    editing = true
    hidden = false
    selected = config()?.props.length ? 0 : -1
    $('rootSite').classList.add('lit')
    $('rootSite').setAttribute('aria-pressed', 'true')
    open()
    if (config()) focus()
    invalidateView()
  }
  $('rootSite').onclick = enter
  function change(next, { record = true, complete = true, panel = false, frame = false } = {}) {
    try {
      const site = next ? rootSiteSettings(next) : undefined
      if (record) begin()
      if (frame) needsFocus = true
      update(site, complete)
      if (panel) redraw()
      return true
    } catch (e) {
      notify(e.message)
      return false
    }
  }
  function patch(index, values, opts) {
    const site = config()
    if (!site?.props[index]) return
    const props = site.props.map((p, i) => (i === index ? { ...p, ...values } : p))
    return change({ ...site, props }, opts)
  }
  function add(object) {
    const site = config() ?? rootSiteSettings(true)
    const before = selected
    selected = site.props.length
    if (!change({ ...site, props: [...site.props, object] }, { panel: true, frame: true }))
      selected = before
    hidden = false
    setPlant(false)
  }
  function preset(kind) {
    const recipe = getRecipe()
    const site = {
      slope: kind === 'slope' ? 24 : kind === 'bank' ? 16 : 0,
      heading: kind === 'bank' ? 140 : 18,
      props: [],
    }
    if (kind === 'rock' || kind === 'bank') site.props.push(shape(recipe, 'rock'))
    if (kind === 'rock') {
      const rock = site.props[0],
        w = rock.width
      Object.assign(rock, {
        width: w * 1.93,
        depth: w * 1.61,
        height: w * 1.41,
        x: w * 0.15,
        z: w * 0.05,
        lift: -w * 0.27,
        yaw: 14,
      })
      site.reach = 1.37
      site.branching = 0.9
    }
    if (kind === 'bank') {
      const b = shape(recipe, 'rock', 1)
      const first = site.props[0]
      Object.assign(first, {
        x: round(0.17 * first.width),
        z: round(-0.08 * first.width),
        yaw: 31,
        lift: round(-0.43 * first.height),
      })
      site.props.push({
        ...b,
        width: b.width * 0.72,
        height: b.height * 0.65,
        x: -0.48 * b.width,
        z: 0.03 * b.width,
        yaw: 56,
      })
    }
    hidden = false
    selected = site.props.length ? 0 : -1
    change(site, { panel: true, frame: true })
  }
  async function save(mode) {
    if (!(await ready()) || !config()) return
    const tree = getTree()
    try {
      if (mode === 'layout')
        download(JSON.stringify(placement(preview.site), null, 2), filename() + '-placement.json')
      else {
        const data = await siteGLB(tree, mode === 'aligned' ? selected : null)
        download(data, filename() + '-' + mode + '.glb')
      }
    } catch (e) {
      notify(e.message)
    }
  }
  function panel(root) {
    if (!editing) return false
    if (!canPlant(getRecipe())) {
      close()
      return false
    }
    const recipe = getRecipe(),
      site = config()
    selected = Math.min(selected, (site?.props.length ?? 0) - 1)
    const prop = site?.props[selected]
    const panel = document.createElement('div')
    panel.className = 'sitePanel'
    panel.innerHTML = `<div class="siteTitle"><div><h3>${svg('Sprout')}Root site</h3><small>${rootTypes[rootType(recipe.species)]}</small></div>${buttons('siteDone', 'Check', 'Done')}</div>
    <input type="file" hidden id="siteFile" accept=".glb,.obj,.stl">
    ${
      site
        ? `<div class="siteBar">${buttons('frameRoots', 'Focus', 'Frame')}${buttons('placeTrunk', 'Pin', 'Plant', 'Place trunk on surface')}${buttons('showCrown', 'Leaf', '', woodOnly ? 'Show foliage' : 'Hide foliage')}${buttons('hideSite', hidden ? 'EyeOff' : 'Eye', '', hidden ? 'Show ground and props' : 'Hide ground and props')}</div>
      <details class="siteSection" data-section="props" open><summary>${svg('Layers2')}Props${svg('ChevronDown')}</summary>
        <div class="siteProps"></div>
        <div class="siteAdd"><select id="siteKind" aria-label="Generated shape">${Object.entries(names)
          .map(([k, name]) => `<option value="${k}">${name}</option>`)
          .join(
            '',
          )}</select>${buttons('addProp', 'Plus', 'Add')}${buttons('importProp', 'FolderOpen', 'Import', 'Import GLB, OBJ or STL')}</div>
        ${
          prop
            ? `<div class="siteTransform">
          <div class="siteMinor">${buttons('centreProp', 'Focus', 'Centre')}${buttons('copyProp', 'Boxes', 'Copy')}${buttons('deleteProp', 'Trash2', '', 'Remove selected prop')}</div>
          <div id="siteNumbers"></div>
          ${prop.kind === 'rock' ? `<div class="siteAdd"><select id="siteStone" aria-label="Stone type">${siteStones.map((k) => `<option>${k}</option>`).join('')}</select>${buttons('newStone', 'Shuffle', 'Reseed')}</div>` : ''}
          ${prop.kind === 'mesh' ? `<div class="siteMinor">${buttons('zUpSite', 'Rotate3d', 'Z-up to Y-up')}${buttons('sizeSite', 'Maximize', 'Fit to tree')}</div>` : ''}
        </div>`
            : ''
        }
        <p>Drag a prop to move it. Use Plant to set the trunk origin on a surface.</p>
      </details>
      <details class="siteSection" data-section="ground" ${site.props.length ? '' : 'open'}><summary>${svg('Mountain')}Ground${svg('ChevronDown')}</summary><div id="siteGrade"></div></details>
      <details class="siteSection" data-section="growth"><summary>${svg('GitFork')}Root growth${svg('ChevronDown')}</summary><div id="siteGrowth"></div></details>
      <details class="siteSection" data-section="placement"><summary>${svg('Download')}Export placement${svg('ChevronDown')}</summary>
      <p>Standard exports contain the tree and roots at the planting point. Site GLB adds the ground and props. Imports use a neutral material.</p>
      <div class="siteBar">${buttons('saveSite', 'Box', 'Site GLB')}${buttons('savePlacement', 'Save', 'Transforms')}</div>
      ${prop?.kind === 'mesh' ? `${buttons('alignToSource', 'Download', 'Tree in source space · GLB')}<p>Places the tree in the selected file’s original axes and units. Keep the imported model in its original position.</p>` : ''}
      </details>
      ${buttons('clearSite', 'Trash2', 'Remove site')}
    `
        : `<p class="siteIntro">Choose the surface beneath the tree. The trunk stays upright and roots follow the terrain.</p>
    <div class="sitePresets">
      ${buttons('siteRock', 'Mountain', 'Boulder')}${buttons('siteSlope', 'Triangle', 'Slope')}
      ${buttons('siteBank', 'Layers2', 'Rocky bank')}${buttons('siteFlat', 'Grid3x3', 'Flat ground')}
    </div>
    ${buttons('importProp', 'FolderOpen', 'Import a prop')}
    <p>GLB, OBJ or STL · static triangles only. Use a simplified mesh up to 60,000 vertices and triangles. Geometry is embedded in the saved project.</p>`
    }
    `
    root.append(panel)
    $('siteDone').onclick = done
    $('importProp').onclick = () => $('siteFile').click()
    $('siteFile').onchange = async (e) => {
      const file = e.target.files[0]
      if (!file) return
      const before = getRecipe()
      e.target.value = ''
      try {
        const object = await importRootProp(file)
        if (editing && before === getRecipe()) add(object)
      } catch (error) {
        notify(error.message)
      }
    }
    if (!site) {
      for (const k of ['Rock', 'Bank', 'Slope', 'Flat'])
        $('site' + k).onclick = () => preset(k.toLowerCase())
      return true
    }
    panel.querySelector('.siteBar').after(heading(panel, 'Site settings'))
    const group = (k) => panel.querySelector('[data-section="' + k + '"]')
    summaryValue(group('props'), () => site.props.length + ' / ' + siteLimits.props)
    summaryValue(group('ground'), () => config()?.slope + '° incline')
    summaryValue(group('growth'), () => config()?.reach + '× reach')
    summaryValue(group('placement'), () => (prop?.source ? 'GLB · Source · JSON' : 'GLB · JSON'))
    $('placeTrunk').classList.toggle('active', planting)
    $('placeTrunk').disabled = !site.props.length
    $('placeTrunk').onclick = () => setPlant(!planting)
    $('showCrown').classList.toggle('active', !woodOnly)
    $('showCrown').onclick = () => {
      woodOnly = !woodOnly
      redraw()
      invalidateView()
    }
    $('frameRoots').onclick = () => {
      focus()
      $('inspector').classList.remove('open')
    }
    $('hideSite').onclick = () => {
      hidden = !hidden
      setPlant(false)
      redraw()
      invalidateView()
    }
    $('addProp').onclick = () => add(shape(getRecipe(), $('siteKind').value, config().props.length))
    $('clearSite').onclick = () => {
      selected = -1
      change(null)
      done()
    }
    $('saveSite').onclick = () => save('site')
    $('savePlacement').onclick = () => save('layout')
    site.props.forEach((p, i) => {
      const button = document.createElement('button')
      button.classList.toggle('selected', selected === i)
      button.innerHTML = svg(kinds[p.kind] ?? 'Box') + '<span></span><small></small>'
      button.querySelector('span').textContent = p.name
      button.querySelector('small').textContent = p.source ? 'Mesh' : String(i + 1).padStart(2, '0')
      button.onclick = () => select(selected === i ? -1 : i)
      panel.querySelector('.siteProps').append(button)
    })
    if (prop) {
      $('centreProp').onclick = () =>
        patch(selected, { x: 0, z: 0, lift: 0 }, { panel: true, frame: true })
      $('copyProp').onclick = () => {
        const p = config().props[selected]
        add({ ...p, x: Math.min(200, p.x + 0.67 * p.width) })
      }
      $('deleteProp').onclick = () => {
        const site = config(),
          props = site.props.filter((_, i) => i !== selected)
        selected = Math.min(props.length - 1, selected)
        change({ ...site, props }, { panel: true, frame: true })
      }
      if (prop.kind === 'rock') {
        $('siteStone').value = prop.stone
        $('siteStone').onchange = (e) =>
          patch(selected, { stone: e.target.value, name: e.target.value }, { panel: true })
        $('newStone').onclick = () =>
          patch(selected, { seed: (config().props[selected].seed + 7919) % 1000000 })
      }
      if (prop.kind === 'mesh') {
        $('alignToSource').onclick = () => save('aligned')
        $('zUpSite').onclick = () =>
          patch(selected, { pitch: -90, roll: 0, yaw: 0 }, { panel: true, frame: true })
        $('sizeSite').onclick = () => {
          const p = config().props[selected],
            s = shape(getRecipe(), 'rock').width / Math.max(p.width, p.height, p.depth)
          patch(
            selected,
            {
              width: Math.max(0.001, p.width * s),
              height: Math.max(0.001, p.height * s),
              depth: Math.max(0.001, p.depth * s),
            },
            { panel: true, frame: true },
          )
        }
      }
      const fields = []
      for (const [title, keys, labels, lo, hi, step] of [
        ['Move · m', ['x', 'lift', 'z'], ['X', 'Y', 'Z'], -200, 200, 0.01],
        ['Size · m', ['width', 'height', 'depth'], ['W', 'H', 'D'], 0.001, 200, 0.01],
        ['Turn · °', ['pitch', 'yaw', 'roll'], ['X', 'Y', 'Z'], -360, 360, 1],
      ]) {
        const row = document.createElement('div')
        row.className = 'siteVector'
        row.innerHTML = '<span>' + title + '</span>'
        for (const [i, k] of keys.entries()) {
          const label = document.createElement('label')
          label.innerHTML = `${labels[i]}<input type="number" aria-label="Prop ${k}" step="${step}" min="${lo}" max="${hi}">`
          const input = label.querySelector('input')
          input.onchange = () => {
            const value = Math.min(hi, Math.max(lo, Number(input.value)))
            patch(selected, { [k]: value })
            input.value = value
          }
          row.append(label)
          fields.push([input, k])
        }
        $('siteNumbers').append(row)
      }
      refreshFields = () => {
        for (const [el, k] of fields) el.value = round(config().props[selected][k])
      }
      refreshFields()
    }
    const values = { ...site }
    for (const [id, key, title, lo, hi, step, unit, multiplier] of [
      ['siteGrade', 'slope', 'Incline', 0, 60, 1, '°', 1],
      ['siteGrade', 'heading', 'Uphill', 0, 360, 1, '°', 1],
      ['siteGrowth', 'reach', 'Reach', 0.3, 2.5, 0.01, '×', 1],
      ['siteGrowth', 'exposure', 'Exposure', 0, 1, 1, '%', 100],
      ['siteGrowth', 'branching', 'Forks', 0, 1, 1, '%', 100],
    ])
      slider(
        $(id),
        title,
        key,
        step,
        unit,
        values,
        [lo, hi],
        (v, complete) => {
          const record = complete && values[key] !== v
          values[key] = v
          change({ ...config(), [key]: v }, { complete, record })
        },
        begin,
        () => update(config(), true),
        undefined,
        multiplier,
      )
    return true
  }
  function cast(e) {
    const rect = canvas.getBoundingClientRect()
    uv.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2,
    )
    ray.setFromCamera(uv, camera)
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!editing || !visible() || e.button !== 0 || drag) return
      cast(e)
      const hit = preview.pick(ray)
      if (!hit) return
      if (planting) {
        e.stopImmediatePropagation()
        const site = config()
        const props = site.props.map((p) => ({ ...p, x: p.x - hit.point.x, z: p.z - hit.point.z }))
        change({ ...site, props }, { panel: true, frame: true })
        setPlant(false)
        return
      }
      if (!hit.object) return
      e.stopImmediatePropagation()
      const index = hit.object.userData.siteIndex
      if (index !== selected) select(index)
      drag = {
        id: e.pointerId,
        start: hit.point,
        prop: config().props[index],
        index,
        plane: new T.Plane().setFromNormalAndCoplanarPoint(preview.site.normal, hit.point),
      }
      canvas.setPointerCapture(e.pointerId)
      canvas.style.cursor = 'grabbing'
    },
    true,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || e.pointerId !== drag.id) return
      cast(e)
      const p = ray.ray.intersectPlane(drag.plane, new T.Vector3())
      if (!p) return
      const delta = p.sub(drag.start)
      if (!drag.moved && delta.length() < 0.003) return
      const limit = (v) => round(T.MathUtils.clamp(v, -200, 200))
      patch(
        drag.index,
        { x: limit(drag.prop.x + delta.x), z: limit(drag.prop.z + delta.z) },
        { record: !drag.moved, complete: false },
      )
      drag.moved = true
      // Move the displayed prop on every pointer event, even when the
      // worker is still fitting the root mesh from the previous event.
      const before = preview.site.props[drag.index]?.prop,
        after = config()?.props[drag.index]
      if (before && after) {
        const x = after.x - before.x,
          z = after.z - before.z
        preview.objects.children[drag.index].position.set(
          x,
          preview.site.gx * x + preview.site.gz * z,
          z,
        )
        invalidateView()
      }
      refreshFields?.()
    },
    true,
  )
  function release(e) {
    if (!drag || drag.id !== e.pointerId) return
    const { moved } = drag
    drag = null
    canvas.style.cursor = ''
    if (moved) update(config(), true)
  }
  for (const key of ['pointercancel', 'pointerup', 'lostpointercapture'])
    canvas.addEventListener(key, release, true)
  document.addEventListener('keydown', (e) => {
    if (!editing || e.key !== 'Escape' || document.querySelector('dialog[open]')) return
    if (planting) setPlant(false)
    else done()
  })
  return {
    enter,
    close,
    panel,
    get editing() {
      return editing
    },
    get isolate() {
      return editing && !!config() && woodOnly && canView()
    },
    sync(model) {
      $('rootSite').disabled = !canPlant(model.recipe)
      if (!canPlant(model.recipe) && editing) close()
      preview.update(model, visible())
      preview.highlight(editing ? selected : -1)
      renderer.shadowMap.needsUpdate = true
    },
    draw() {
      preview.visible(visible())
    },
    built() {
      if (!needsFocus) return
      needsFocus = false
      if (editing && config()) focus()
    },
  }
}
