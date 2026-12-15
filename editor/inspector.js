import { svg } from './icons.js'
import './inspector.css'

// Presentation state stays out of recipes, undo history and exports. Keys
// follow the control's purpose rather than its position in a changing list.
const key = 'treegen-inspector-v1'
let saved = {}
try {
  const data = JSON.parse(localStorage.getItem(key))
  if (data && typeof data === 'object' && !Array.isArray(data)) saved = data
} catch {
  /* The offline editor may have no local storage. */
}
function remember(id, open) {
  if (open === undefined) delete saved[id]
  else saved[id] = open
  try {
    localStorage.setItem(key, JSON.stringify(saved))
  } catch {
    /* Keep session state. */
  }
}

export function heading(root, title) {
  const row = document.createElement('div')
  row.className = 'inspectorHeading'
  const label = document.createElement('h3')
  label.textContent = title
  row.append(label)
  root.append(row)
  return row
}

// Bind a compact readout to the same controls that update the model.
export function summaryValue(box, read) {
  const info = document.createElement('small')
  info.className = 'groupValue'
  const summary = box.querySelector('summary')
  summary.lastElementChild.before(info)
  const update = () => (info.textContent = read())
  box.addEventListener('input', update)
  box.addEventListener('change', update)
  box.addEventListener('toggle', update)
  update()
}

// Keep the switch independent of its disclosure. Hiding the controls must
// never disable growth or delete a configured attachment.
function switchGroup(panel) {
  const toggle = panel.querySelector('.growthToggle')
  const fold = document.createElement('button')
  const label = toggle.textContent.trim() + ' settings'
  fold.type = 'button'
  fold.className = 'foldSettings'
  fold.innerHTML = svg('ChevronDown')
  const body = panel.querySelector('.site')
  body.id = toggle.id + 'Fields'
  fold.setAttribute('aria-controls', body.id)
  toggle.after(fold)
  function set(open) {
    panel.classList.toggle('folded', !open)
    fold.setAttribute('aria-expanded', String(open))
    fold.title = (open ? 'Hide ' : 'Show ') + label
    fold.setAttribute('aria-label', fold.title)
  }
  return {
    name: toggle.id,
    initial: true,
    set,
    active: () => toggle.getAttribute('aria-checked') === 'true',
    listen(fn) {
      fold.onclick = () => fn(panel.classList.contains('folded'))
      toggle.addEventListener('click', () => {
        if (!body.hidden) fn(true)
      })
    },
  }
}
function disclosure(box) {
  return {
    name: box.dataset.section,
    initial: box.open,
    active: () => true,
    set: (open) => (box.open = open),
    listen(fn) {
      box.addEventListener('toggle', () => {
        if (box.isConnected) fn(box.open)
      })
    },
  }
}
export function organize(root, scope) {
  const bar = root.querySelector('.inspectorHeading')
  const groups = [...root.querySelectorAll('details[data-section]')].map(disclosure)
  // A standalone growth switch has no settings to fold.
  for (const panel of root.querySelectorAll('.growth')) {
    if (panel.querySelector('.site')) groups.push(switchGroup(panel))
  }
  if (!groups.length) return
  const toggle = document.createElement('button'),
    restore = document.createElement('button')
  const update = () => {
    const active = groups.filter((g) => g.active())
    const expand = active.every((g) => !g.open)
    toggle.textContent = expand ? 'Expand all' : 'Collapse all'
    toggle.hidden = active.length === 0
    toggle.onclick = () => {
      for (const g of active) g.change(expand)
    }
    restore.disabled = !groups.some((g) => g.open !== g.initial)
  }
  for (const g of groups) {
    const id = scope + '/' + g.name
    g.open = typeof saved[id] === 'boolean' ? saved[id] : g.initial
    g.set(g.open)
    g.change = (open, reset = false) => {
      if (open !== g.open || reset) {
        g.open = open
        g.set(open)
        remember(id, reset ? undefined : open)
      }
      update()
    }
    g.listen(g.change)
  }
  if (bar && groups.length > 1) {
    toggle.className = 'toggleGroups'
    restore.className = 'restoreGroups'
    restore.title = 'Restore default sections'
    restore.setAttribute('aria-label', restore.title)
    restore.innerHTML = svg('RotateCcw')
    restore.onclick = () => {
      for (const g of groups) g.change(g.initial, true)
    }
    bar.append(toggle, restore)
  }
  update()
}
