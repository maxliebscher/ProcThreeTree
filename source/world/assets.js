import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { groveBark, surfaceImages } from '../prime/bark/surface.js'
import { treeSpecies } from './layout.js'
import { proxyShapes } from './props.js'
import { loadSummer } from '../near/index.js'

export async function landscapeAssets(quality = 'high', tick = () => {}, init = () => {}) {
  const loader = new T.TextureLoader(),
    model = new GLTFLoader()
  const maps = {},
    props = {}
  async function surface(key, path) {
    const t = await loader.loadAsync(path)
    maps[key] = t
    t.name = key
    if (key.endsWith('Diffuse')) t.colorSpace = T.SRGBColorSpace
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 4
    init(t)
    tick()
  }
  const ground = []
  for (const key of ['Diffuse', 'arm', 'nor_gl']) {
    ground.push(surface('soil-' + key, 'soil-' + key + '.jpg'))
    ground.push(surface('oak-' + key, 'oak-' + key + '.jpg'))
    ground.push(surface('moss-' + key, 'assets/forrest_ground_01/' + key + '.jpg'))
  }
  async function prop(key) {
    const gltf = await model.loadAsync('assets/' + key + '/model.gltf')
    const meshes = []
    gltf.scene.traverse((o) => {
      if (o.isMesh) meshes.push(o)
    })
    if (key === 'fern_02') {
      const a = await loader.loadAsync('assets/fern_02/alpha.png')
      a.flipY = false
      a.anisotropy = 4
      maps.fernAlpha = a
      for (const m of meshes) {
        m.material.alphaMap = a
        m.material.alphaToCoverage = true
        m.material.alphaTest = 0.31
        m.material.side = T.DoubleSide
        m.material.normalScale.set(0.66, 0.66)
      }
    }
    for (const m of meshes) {
      m.material.map.anisotropy = 4
      m.material.roughness = 1
      m.material.metalness = 0
      m.material.name = key
      m.geometry.computeBoundingSphere()
    }
    await Promise.all(meshes.map((m) => proxyShapes(m, key === 'fern_02')))
    for (const m of meshes) for (const t of Object.values(m.material)) if (t?.isTexture) init(t)
    props[key] = meshes
    tick()
  }
  const [atlas, hdr, birch, beech,hazel, skins] = await Promise.all([
    loadSummer(quality === 'balanced' ? 'summer-1024.bin' : 'summer-2048.bin').then((a) => {
      for (const t of Object.values(a)) init(t)
      tick()
      return a
    }),
    new HDRLoader().loadAsync('assets/canopy.hdr').then((e) => {
      e.mapping = T.EquirectangularReflectionMapping
      tick()
      return e
    }),
    ...['birch','beech','hazel'].map(k=>loadSummer(k+'-1024.bin').then(a=>{
      for(const t of Object.values(a))init(t)
      return a
    })),
    quality === 'specimen' ? Promise.all(treeSpecies.map(surfaceImages)) : null,
    ...ground,
    ...['fern_02', 'rock_moss_set_01', 'tree_stump_01'].map(prop),
  ])
  const bark=skins ?? (quality==='ultra'?await groveBark(maps):null)
  return { maps, props, hdr, atlas, birch, beech,hazel,bark,skins }
}
