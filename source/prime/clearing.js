import * as T from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { soilContact } from './soil-contact.js'
import { random } from '../src/rules.js'

const { sin, cos, min, max, hypot } = Math
const TAU = Math.PI * 2
const levels = {
  glade: {
    direction: [-1, 0.85, 0.39],
    sun: 4.7,
    key: 0xffe6bc,
    sky: 0xe9f1fb,
    ground: 0xb8a17b,
    ambient: 1.75,
    env: 0.58,
    back: 1.04,
    exposure: 1.16,
  },
  dawn: {
    direction: [0.22, 0.36, -0.87],
    sun: 8.25,
    key: 0xffce84,
    sky: 0xd9e8fc,
    ground: 0xe0b28b,
    ambient: 1.45,
    env: 0.46,
    back: 1.52,
    exposure: 1.14,
  },
  diffuse: {
    direction: [-0.46, 1, 0.54],
    sun: 1.37,
    key: 0xfff6e8,
    sky: 0xffffff,
    ground: 0xababb5,
    ambient: 2.05,
    env: 0.59,
    back: 0.75,
    exposure: 1.07,
  },
  studio: {
    direction: [-0.87, 0.81, 0.45],
    sun: 3.72,
    key: 0xffefda,
    sky: 0xf8faff,
    ground: 0xc9bca6,
    ambient: 1.72,
    env: 0.34,
    back: 0.74,
    exposure: 1.12,
  },
}
function hill(x, z) {
  const k = T.MathUtils.smoothstep(hypot(x, z), 3.1, 10.5)
  return (
    0.0045 +
    0.0021 * cos(9.73 * x + z * 2.35) * sin(11.9 * z - x * 3.1) +
    k * (0.14 * sin(0.77 * x + 0.25 * z) - 0.14 * cos(0.62 * z) + 0.09 * sin(0.44 * z + 0.8 * x) - 0.23) -
    Math.max(0, hypot(x, z) - 10) ** 1.19 * 0.016
  )
}
async function floor() {
  const loader = new T.TextureLoader()
  const [base, bump, ore, deep, noise] = await Promise.all(
    [
      'soil-Diffuse.jpg',
      'soil-nor_gl.jpg',
      'soil-arm.jpg',
      'assets/forrest_ground_01/Diffuse.jpg',
      'botany/cork.png.webp',
    ].map(async (url, i) => {
      const map = await loader.loadAsync(url)
      map.wrapS = map.wrapT = T.RepeatWrapping
      if (i === 0 || i === 3) map.colorSpace = T.SRGBColorSpace
      map.anisotropy = 6
      if (i < 3) map.repeat.set(28, 28)
      return map
    }),
  )
  const material = new T.MeshStandardMaterial({
    map: base,
    normalMap: bump,
    roughnessMap: ore,
    aoMap: ore,
    normalScale: new T.Vector2(0.84, 0.84),
    roughness: 1,
    color: 0x938872,
    transparent: true,
    depthWrite: true,
  })
  const width = { value: 0.52 },
    contact = soilContact()
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      groundLitter: { value: deep },
      groundNoise: { value: noise },
      rootWidth: width,
      footShadow: { value: contact.texture },
      footExtent: contact.extent,
    })
    s.vertexShader =
      'varying vec3 bedPt;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n bedPt=position;')
    s.fragmentShader =
      'varying vec3 bedPt;uniform float rootWidth,footExtent; uniform sampler2D groundNoise,groundLitter,footShadow;\n' +
      s.fragmentShader.replace(
        '#include <map_fragment>',
        `
        #include <map_fragment>
        vec2 st=bedPt.xz;
        vec3 layer=texture2D(groundNoise,st*.28).rgb;
        vec3 grass=texture2D(groundLitter,st*.354).rgb;
        vec3 top=texture2D(map,vec2(.31*st.x+.23*st.y,-.23*st.x+.31*st.y)).rgb;
        float core=length(st);
        float thickness=smoothstep(.35,1.05,layer.b*.54+.54*layer.g+.24*smoothstep(1.,5.,core));
        vec3 dirt=mix(diffuseColor.rgb,top*vec3(.39,.35,.29),.26+.36*layer.r);
        diffuseColor.rgb=mix(dirt,grass*vec3(.33,.51,.24),thickness);
        float ao=texture2D(footShadow,.5+st/(2.*footExtent)).r;
        float cover=mix(.53,1.,smoothstep(.68,4.3,core/rootWidth))*(1.-.78*ao);
        float bedPatch=.88+.16*layer.g+.04*sin(st.x*4.+3.9*st.y);
        vec3 branches=texture2D(groundNoise,st*.083+.27).rgb;
        // Fade the far edge into the environment. The varying boundary
        // prevents a circular silhouette when viewing a tall conifer.
        vec2 towardEye=cameraPosition.xz/max(length(cameraPosition.xz),.001);
        float behind=-dot(towardEye,st);
        float edge=behind+.75*(branches.r-.5)+.46*(layer.g-.5);
        float above=cameraPosition.y/max(length(cameraPosition),.01);
        float blend=smoothstep(3.35,11.86,edge)*(1.-smoothstep(.42,.93,above));
        diffuseColor.a*=1.-blend;
        // Match the focus pass to the background depth as coverage vanishes.
        gl_FragDepth=mix(gl_FragCoord.z,1.,smoothstep(.31,1.,blend));
        float spill=smoothstep(.71,1.22,branches.g+.45*layer.r+.28*branches.b);
        diffuseColor.rgb*=cover*bedPatch*(1.-.65*smoothstep(2.4,12.,core))*(.26+.70*spill);
      `,
      )
  }
  const geo = new T.PlaneGeometry(61, 61, 160, 160).rotateX(-Math.PI * 0.5)
  const p = geo.attributes.position
  const extend = (x) => x + Math.sign(x) * max(0, Math.abs(x) - 11) ** 2 * 0.112
  for (let i = 0; i < p.count; i++) {
    const x = extend(p.getX(i)),
      z = extend(p.getZ(i))
    p.setXYZ(i, x, hill(x, z), z)
    geo.attributes.uv.setXY(i, 0.5 + x / 61, 0.5 - z / 61)
  }
  geo.computeVertexNormals()
  const mesh = new T.Mesh(geo, material)
  mesh.receiveShadow = true
  return { mesh, width, contact }
}

// Bring the far edge of the undergrowth down to its own planting point
// before the ground gives way to the distant environment. Keep the
// foreground and the overhead view intact.
function featherRim(material, instanced) {
  material.customProgramCacheKey = () => (instanced ? 'rim-plants' : 'rim-blades')
  material.onBeforeCompile = (shader) => {
    const foot = instanced ? 'instanceMatrix[3].xz' : 'soilAnchor.xz'
    const adjust = instanced
      ? 'transformed*=visibility;'
      : 'transformed=mix(soilAnchor,transformed,visibility);'
    shader.vertexShader =
      (instanced ? '' : 'attribute vec3 soilAnchor;\n') +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec2 towardEye=cameraPosition.xz/max(length(cameraPosition.xz),.001);
        float behind=-dot(towardEye,${foot});
        float above=cameraPosition.y/max(length(cameraPosition),.01);
        float visibility=1.-smoothstep(4.3,7.85,behind)*(1.-smoothstep(.42,.93,above));
        ${adjust}
      `,
      )
  }
}

async function border(id, group) {
  const fern = id === 'fern_02',
    fixed = random(fern ? 775 : 31415)
  const root = 'assets/' + id + '/'
  const [model, alpha] = await Promise.all([
    new GLTFLoader().loadAsync(root + 'model.gltf'),
    fern ? new T.TextureLoader().loadAsync(root + 'alpha.png') : null,
  ])
  if (alpha) {
    alpha.flipY = false
    alpha.anisotropy = 4
  }
  const pieces = []
  model.scene.traverse((m) => {
    if (m.isMesh) pieces.push(m)
  })
  const transform = new T.Object3D()
  let k = 0
  for (const piece of pieces.slice(0, fern ? 1 : 4)) {
    const g = piece.geometry,
      m = piece.material
    featherRim(m, true)
    m.side = T.DoubleSide
    m.metalness = 0
    m.normalScale?.setScalar(0.65)
    if (fern) {
      m.alphaMap = alpha
      m.alphaTest = 0.38
      m.alphaToCoverage = true
      m.color.set(0xa6ad8d)
    } else m.color.set(0xc0bfae)
    g.computeBoundingBox()
    const size = g.boundingBox.getSize(new T.Vector3())
    const original = g.boundingBox.getCenter(new T.Vector3())
    original.y = g.boundingBox.min.y
    g.translate(-original.x, -original.y, -original.z)
    const n = fern ? 112 : 12
    const patch = new T.InstancedMesh(g, m, n)
    for (let i = 0; i < n; i++, k++) {
      const phi = TAU * fixed()
      const r = fern ? 2.3 + fixed() ** 0.88 * 7.7 : 2.13 + fixed() ** 0.92 * 8.64
      const x = r * cos(phi),
        z = r * sin(phi)
      const scale =
        (fern ? 0.42 + fixed() * 0.73 : 0.17 + fixed() * min(1.43, r * 0.13)) / max(size.x, size.z)
      transform.scale.setScalar(scale)
      if (!fern) transform.scale.y *= 0.58 + 0.42 * fixed()
      const height = hill(x, z) - size.y * scale * (fern ? 0.09 : 0.27)
      transform.position.set(x, height, z)
      transform.rotation.set(0.16 * (fixed() - 0.5), fixed() * TAU, 0.14 * (fixed() - 0.5))
      transform.updateMatrix()
      patch.setMatrixAt(i, transform.matrix)
      const mul = 0.37 + 0.37 * fixed()
      patch.setColorAt(i, new T.Color(mul, mul, mul * (0.81 + 0.22 * fixed())))
    }
    patch.receiveShadow = true
    patch.castShadow = true
    group.add(patch)
  }
}
function blades() {
  const rng = random(41769)
  const geometry = new T.BufferGeometry(),
    pts = [],
    rgb = [],
    idx = [],
    anchor = []
  for (let i = 0; i < 15720; i++) {
    const angle = rng() * TAU,
      r = 0.9 + 8.7 * rng() + (i % 5 === 0 ? 2.36 : i % 6 === 0 ? 7.4 : 0)
    const x = r * sin(angle),
      z = r * cos(angle)
    const field = sin(x * 1.364 - z * 0.78) + cos(2.31 * z + 0.38 * x) + sin(x * 3.48 + z * 0.91)
    if (field < 0.12 || (r < 1.6 && rng() < 0.89)) continue
    const tone = new T.Color().setHSL(0.173 + 0.069 * rng(), 0.31 + 0.3 * rng(), 0.063 + 0.084 * rng())
    const h = (0.052 + 0.22 * rng()) * min(1, r * 0.48) * (1 + 0.79 * T.MathUtils.smoothstep(r, 7, 15))
    for (let j = 0; j < 5; j++) {
      const a = TAU * rng(),
        px = x + 0.105 * rng(),
        pz = z + 0.105 * rng()
      const y = hill(px, pz) - 0.015
      const n = pts.length / 3,
        reach = h * (0.42 + 0.69 * rng())
      const w = 0.0038 + rng() * 0.007
      const vx = cos(a),
        vz = sin(a)
      for (let b = 0; b < 3; b++) {
        const t = b / 2,
          offset = reach * t * t * 0.67
        const hue = 0.27 + t * 0.86
        const width = w * (1 - 0.89 * t * t)
        for (const s of [-1, 1]) {
          anchor.push(px, y, pz)
          pts.push(
            px + offset * vx + s * width * vz,
            y + reach * t * (1 - 0.22 * t),
            pz + offset * vz - s * width * vx,
          )
          rgb.push(tone.r * hue, tone.g * hue, tone.b * hue)
        }
      }
      idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3, n + 2, n + 4, n + 3, n + 3, n + 4, n + 5)
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  geometry.setAttribute('soilAnchor', new T.Float32BufferAttribute(anchor, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  geometry.setIndex(idx)
  geometry.computeVertexNormals()
  const mesh = new T.Mesh(geometry, new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true }))
  featherRim(mesh.material, false)
  mesh.receiveShadow = true
  return mesh
}
export function clearing(renderer) {
  const scene = new T.Scene(),
    group = new T.Group()
  const light = new T.DirectionalLight(),
    hemi = new T.HemisphereLight()
  const studio = new T.Mesh(
    new T.PlaneGeometry(150, 150).rotateX(-Math.PI / 2),
    new T.ShadowMaterial({ opacity: 0.205 }),
  )
  studio.receiveShadow = true
  light.castShadow = true
  const size = Math.min(3072, renderer.capabilities.maxTextureSize)
  light.shadow.mapSize.set(size, size)
  light.shadow.bias = -0.000091
  light.shadow.radius = 1.48
  const bg = new T.Color(0xd0cec5)
  const haze = new T.FogExp2(0x96a499, 0.006)
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  scene.add(group, hemi, light, light.target, studio)
  let mode = 'glade',
    hdr,
    soil,
    w = 0.5,
    scale = 6
  const axis = new T.Vector3()
  function setLight(id) {
    mode = id
    const key = levels[mode],
      neutral = mode === 'studio'
    scene.background = neutral || !hdr ? bg : hdr
    scene.backgroundBlurriness = neutral ? 0 : 0.065
    scene.backgroundIntensity = key.back
    scene.backgroundRotation.y = mode === 'dawn' ? 0.39 : 0.8
    scene.environmentIntensity = key.env
    if (hdr) scene.environment = hdr
    scene.fog = neutral ? null : haze
    renderer.toneMappingExposure = key.exposure
    light.color.set(key.key)
    light.intensity = key.sun
    hemi.color.set(key.sky)
    hemi.groundColor.set(key.ground)
    hemi.intensity = key.ambient
    axis.fromArray(key.direction).normalize()
    light.position.copy(light.target.position).addScaledVector(axis, 39)
    studio.visible = neutral
    studio.position.y = 0.003
    group.visible = !neutral
    if (soil) soil.width.value = w
  }
  function focus(target, d, radius) {
    w = radius
    if (soil) soil.width.value = w
    light.target.position.copy(target)
    light.position.copy(target).addScaledVector(axis, 39)
    scale = max(1.12, d * 0.59)
    light.shadow.normalBias = 0.0011 + 0.00048 * scale
    Object.assign(light.shadow.camera, {
      left: -scale,
      right: scale,
      bottom: -scale,
      top: scale,
      near: 0.1,
      far: 90,
    })
    light.shadow.camera.updateProjectionMatrix()
  }
  const ready = Promise.all([
    new HDRLoader().loadAsync('assets/canopy.hdr'),
    floor(),
    border('fern_02', group),
    border('rock_moss_set_01', group),
  ]).then(([sky, bed]) => {
    hdr = sky
    hdr.mapping = T.EquirectangularReflectionMapping
    soil = bed
    group.add(soil.mesh, blades())
    setLight(mode)
  })
  setLight('glade')
  return {
    scene,
    ready,
    focus,
    setLight,
    contact(model) {
      soil?.contact.update(model)
    },
  }
}
