import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clearing } from '../prime/clearing.js'
import { attachTreeWind } from '../src/wind.js'
import { compose } from '../prime/camera.js'
const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
document.body.appendChild(renderer.domElement)
renderer.setSize(innerWidth, innerHeight)
const garden = clearing(renderer)
const camera = new T.PerspectiveCamera(33, innerWidth / innerHeight, 0.02, 180)
const loader = new GLTFLoader()
let current, anchor, motion
window.openLocal = async function (mode = 'tree') {
  if (current) {
    motion?.dispose()
    current.removeFromParent()
    const textures = new Set()
    for (const mesh of current.children) {
      for (const m of Object.values(mesh.material)) if (m?.isTexture) textures.add(m)
      mesh.material.dispose()
      mesh.geometry.dispose()
    }
    for (const t of textures) {
      t.dispose()
      t.image?.close?.()
    }
  }
  const file = document.getElementById('file').files[0]
  const [gltf] = await Promise.all([loader.parseAsync(await file.arrayBuffer(), ''), garden.ready])
  const model = (current = gltf.scene.children[0])
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  garden.scene.add(model)
  if (model.children[1]?.geometry.hasAttribute('_wind')) motion = attachTreeWind(model)
  const { recipe: input, triangles, foliage, level } = model.userData
  const mock = { tree: { recipe: input }, data: {}, bounds: new T.Box3().setFromObject(model, true) }
  if (!level || !anchor) anchor = compose(mock, mode, camera)
  const pose = anchor
  camera.position.copy(pose.eye)
  camera.lookAt(pose.aim)
  garden.setLight('glade')
  garden.focus(pose.aim, pose.d, pose.r)
  motion?.update(0, 0)
  renderer.render(garden.scene, camera)
  window.gust = () => {
    if (!motion) return false
    motion.update(3.2, 0.73)
    renderer.render(garden.scene, camera)
    return true
  }
  return {
    species: input.species,
    level,
    triangles,
    foliage,
    meshes: model.children.length,
    box: [mock.bounds.min.toArray(), mock.bounds.max.toArray()],
  }
}
