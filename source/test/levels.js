import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clearing } from '../prime/clearing.js'

const renderer = new T.WebGLRenderer({
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
})
document.body.appendChild(renderer.domElement)
renderer.setClearColor(0, 0)
const garden = clearing(renderer)
const camera = new T.PerspectiveCamera(33, 1, 0.05, 180)
const loader = new GLTFLoader()
let anchor, distance
window.measure = async () => {
  const file = document.getElementById('file').files[0]
  const [gltf] = await Promise.all([loader.parseAsync(await file.arrayBuffer(), ''), garden.ready])
  const root = gltf.scene.children[0]
  const { level, recipe } = root.userData
  // Render only the visible foliage. The trunk still blocks light and pixels.
  const bark = root.children[0],
    leaf = root.children[1]
  bark.material.colorWrite = false
  bark.renderOrder = -1
  root.traverse((m) => {
    if (m.isMesh) m.castShadow = m.receiveShadow = true
  })
  garden.scene.add(root)
  if (!level) {
    const box = new T.Box3().setFromObject(root, true),
      size = box.getSize(new T.Vector3())
    anchor = box.getCenter(new T.Vector3())
    distance = Math.max(size.y, size.x, size.z) * 2.36
  }
  const result = []
  const gl = renderer.getContext()
  for (const light of ['glade', 'diffuse']) {
    garden.setLight(light)
    garden.focus(anchor, distance, recipe.radius)
    garden.scene.background = null
    garden.scene.fog = null
    for (const node of garden.scene.children) if (node.isGroup) node.visible = node === root
    for (const size of [
      [860, 480],
      [480, 280],
      [280, 164],
      [164, 92],
    ][level]) {
      renderer.setSize(size, size)
      const px = new Uint8Array(size * size * 4)
      for (const a of [0.48, 2.38, 4.11]) {
        camera.position.set(Math.sin(a), -0.069, Math.cos(a)).normalize().multiplyScalar(distance).add(anchor)
        camera.lookAt(anchor)
        renderer.render(garden.scene, camera)
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, px)
        let weight = 0,
          luminance = 0
        for (let i = 0; i < px.length; i += 4) {
          weight += px[i + 3] / 255
          luminance += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
        }
        if (!weight) throw Error('Missing foliage on ' + [recipe.species, level, size, light, a])
        result.push({ light, size, a, cover: weight / (size * size), mean: luminance / weight })
      }
    }
  }
  root.removeFromParent()
  const textures = new Set()
  for (const mesh of root.children) {
    for (const m of Object.values(mesh.material)) if (m?.isTexture) textures.add(m)
    mesh.material.dispose()
    mesh.geometry.dispose()
  }
  for (const t of textures) {
    t.dispose()
    t.image?.close?.()
  }
  return result
}
