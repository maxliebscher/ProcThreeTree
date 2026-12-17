import * as T from 'three'
import { createMaps } from '../../src/maps.js'
import { installRelief, reliefControls } from './relief.js'

const loader = new T.TextureLoader()
const files = new Map()

// Retry only a failed image, keeping the other textures and progress intact.
export async function loadTexture(url) {
  try {
    return await loader.loadAsync(url)
  } catch (error) {
    if (error?.type !== 'error') throw error
  }
  await new Promise((resolve) => setTimeout(resolve, 400))
  try {
    return await loader.loadAsync(url)
  } catch (cause) {
    throw new Error('A forest texture could not load. Check your connection and try again.', { cause })
  }
}

function read(url, colour = false) {
  if (!files.has(url))
    files.set(
      url,
      loadTexture(url).then((t) => {
        t.wrapS = t.wrapT = T.RepeatWrapping
        t.anisotropy = 4
        if (colour) t.colorSpace = T.SRGBColorSpace
        return t
      }),
    )
  return files.get(url)
}
// Scan heights are measurements in different ranges. Bring the median
// to the same working level before blending with the tree's growth mask.
const scansBySpecies = {
  'English Oak': 'oak', 'Norway Spruce': 'spruce', 'Japanese Maple': 'maple',
  'European Beech':'beech', 'Silver Birch':'birch',
}
const scanCurves = {
  oak: { centre:131, spread:3.14, size:1536, normal:.89, amplitude:.019, tile:[.92,1.82] },
  maple: { centre:124, spread:2.37, size:1280, normal:.89, amplitude:.011, tile:[1.08,1.08] },
  spruce: { centre:157, spread:4.7, size:1536, normal:.84, amplitude:.015, tile:[.91,1.14] },
  beech: { centre:176, spread:2.18, size:1536, normal:.69, amplitude:.0045, tile:[.91,1.14] },
  birch: { centre:173, spread:3.74, size:1024, normal:.51, amplitude:.006, tile:[.91,1.14] },
}
async function barkImages(species,detailed=false) {
  const key=species==='Norway Spruce'&&!detailed?'pine':scansBySpecies[species]
  if(!key)return {key:null,bark:[]}
  const prefix='botany/'+key
  const separate=key==='beech'||key==='birch'||key==='spruce'
  const scans=separate ? ['-base','-normal','-rough'].map(s=>prefix+s+'.jpg')
    : key==='oak' ? ['oak-Diffuse.jpg','oak-nor_gl.jpg','oak-arm.jpg']
    : ['','-normal','-rough'].map(s=>prefix+s+'.jpg.webp')
  const [bark,height,occlusion]=await Promise.all([
    Promise.all(scans.map((u,i)=>read(u,i===0))),
    detailed ? read(prefix+'-height.jpg') : null,
    separate ? read(prefix+'-occlusion.jpg') : null,
  ])
  return {key,bark,height,occlusion}
}
export async function groveBark(maps) {
  return {
    2: await barkImages('Norway Spruce'),
    3: { key: 'oak', bark: ['oak-Diffuse', 'oak-nor_gl', 'oak-arm'].map((key) => maps[key]) },
  }
}
export async function surfaceImages(species) {
  const [noise, lichen, mossNormal, pads, scans] = await Promise.all([
    read('botany/cork.png.webp'),
    read('botany/moss.jpg.webp', true),
    read('botany/moss-normal.jpg.webp'),
    read('assets/forrest_ground_01/Diffuse.jpg', true),
    barkImages(species,true),
  ])
  return { noise, lichen, mossNormal, pads, ...scans }
}
function pixels(t, n) {
  const can = document.createElement('canvas')
  can.width = can.height = n
  const ctx = can.getContext('2d', { willReadFrequently: true })
  ctx.translate(0, n)
  ctx.scale(1, -1)
  ctx.drawImage(t.image, 0, 0, n, n)
  return ctx.getImageData(0, 0, n, n).data
}
const byte = (x) => (x < 0 ? 0 : x > 255 ? 255 : x | 0)
// A raw scan contains fibres smaller than a view-ray step. Keep those
// frequencies in the albedo and normal. Only broader furrows block light.
// A wrapped tent filter also makes the last mip continuous across the seam.
function filterRelief(packed,n){
 const row=new Float32Array(n*n)
 for(let y=0;y<n;y++){
    const offset=n*y
    for(let x=0;x<n;x++){
      const i=4*(offset+x)+3
      if(x>=3 && x<n-3){
        row[offset+x]=(.25*packed[i]+.1875*(packed[i-4]+packed[i+4])+.125*(packed[i-8]+packed[i+8])+.0625*(packed[i-12]+packed[i+12]))
      }else{
        let h=0
        for(let k=-3;k<=3;k++)h+=packed[4*(offset+(x+k+n)%n)+3]*(4-Math.abs(k))
        row[offset+x]=h/16
      }
    }
 }
 for(let y=0;y<n;y++){
   const a=n*((y+n-2)%n),b=n*((y+n-1)%n),c=n*y,d=n*((y+1)%n),e=n*((y+2)%n)
   for(let x=0;x<n;x++)packed[4*(c+x)+3]=Math.round((row[a+x]+row[e+x]+2*(row[b+x]+row[d+x])+3*row[c+x])/9)
 }
}
// Bind a complete ordinary metallic-roughness material. The scan is fused
// with this seed's ridges once, so the same bark survives in plain glTF.
function finishScan(material, { bark, key, height, occlusion }, resolution) {
  if (!bark.length) return null
  const source = material.map.image,
    w = source.width
  const curve=scanCurves[key]
  const n = resolution ?? curve.size
  const [albedo, normal, packed] = bark.map((t) => pixels(t, n))
  const proc = source.data,
    relief = material.normalMap.image.data,
    mask = material.aoMap.image.data
  const maple = key === 'maple',
    oak = key === 'oak'
  const elevations = height ? pixels(height,n) : null
  const ao = occlusion ? pixels(occlusion,n) : null
  const {centre,spread}=curve??{}
  const mixNorm = height ? curve.normal : oak ? 0.78 : maple ? 0.74 : 0.72
  const birch=key==='birch',beech=key==='beech',spruce=key==='spruce'
  const row = Array.from({ length: n }, (_, i) => Math.floor((i * w) / n))
  for (let y = 0; y < n; y++) {
    const sy = row[y] * w
    for (let x = 0; x < n; x++) {
      const i = 4 * (n * y + x),
        j = 4 * (sy + row[x])
      const value = albedo[i] * 0.32 + albedo[i + 1] * 0.51 + albedo[i + 2] * 0.17
      const pigment = proc[j] * 0.35 + proc[j + 1] * 0.48 + proc[j + 2] * 0.17
      const deep = mask[j + 3] / 255
      const level=elevations?Math.max(.024,Math.min(.978,.5+(elevations[i]-centre)*spread/255)):deep
      const shade=elevations?.83+.36*level:1
      const wear = ((oak ? 0.61 : 0.51) + 0.29 * deep + (0.215 * pigment) / 127)*shade
      const grey = maple ? 0.24 : oak ? 0.09 : 0.21
      const boost = maple ? 1.31 : oak ? 1.13 : spruce ? 1.32 : 1.51
      for (let d = 0; d < 3; d++) {
        const hue = albedo[i + d] * (1 - grey) + grey * value
        // Retain the native horizontal lenticels in paper bark and the
        // soft scars in beech while breaking up the broad, uniform areas.
        if(birch)albedo[i+d]=byte(proc[j+d]*(.58+.42*value/200)*(.91+.17*level))
        else if(beech)albedo[i+d]=byte((hue*.56+proc[j+d]*.44)*(.735+.33*deep)*(.865+.2*level))
        else albedo[i + d] = byte((hue * boost * 0.84 + 0.16 * proc[j + d]) * wear + (d === 2 ? 3 : 0))
        normal[i + d] = byte(normal[i + d] * mixNorm + (1 - mixNorm) * relief[j + d])
      }
      const rough = oak ? packed[i + 1] : packed[i]
      packed[i] = byte((oak ? 0.59 * packed[i] + 0.41 * mask[j] : 0.62 * mask[j] + 96) * (0.84 + 0.19 * deep))
      packed[i + 1] = byte(79 + 0.56 * rough + 0.11 * mask[j + 1])
      packed[i + 2] = 0
      const influence=birch?.39:beech?.67:.87
      if(ao)packed[i]=byte(packed[i]*(.48+.52*ao[i]/255))
      packed[i + 3] = elevations ? byte(influence * 255 * level + (1-influence) * mask[j + 3]) :
        byte(0.55 * mask[j + 3] + 0.45 * value * 1.52)
      if(elevations)packed[i]=byte(packed[i]*(.73+.32*level))
    }
  }
  // Bake the broad part of the displacement gradient into the exported
  // tangent normals, preserving the fine scan detail. Wrap at both seams.
  if(elevations){
    filterRelief(packed,n)
    const step=3, scale=curve.amplitude*n/(255*2*step)
    const U=scale/curve.tile[0],V=scale/curve.tile[1]
    for(let y=0;y<n;y++){
      const lo=((y+n-step)%n)*n,hi=((y+step)%n)*n
      for(let x=0;x<n;x++){
        const i=4*(y*n+x)
        const dx=(packed[4*(y*n+(x+n-step)%n)+3]-packed[4*(y*n+(x+step)%n)+3])*U
        const dy=(packed[4*(lo+x)+3]-packed[4*(hi+x)+3])*V
        const vx=(normal[i]/127.5-1)+.44*dx,vy=(normal[i+1]/127.5-1)+.44*dy
        const vz=Math.max(.22,normal[i+2]/127.5-1),k=127.5/Math.sqrt(vx*vx+vy*vy+vz*vz)
        normal[i]=byte(127.5+vx*k);normal[i+1]=byte(127.5+vy*k);normal[i+2]=byte(127.5+vz*k)
      }
    }
  }
  const maps = createMaps({ albedo, normal, orm: packed }, n, 'bark')
  Object.assign(material, {
    map: maps.albedo,
    normalMap: maps.normal,
    aoMap: maps.orm,
    roughnessMap: maps.orm,
    metalnessMap: maps.orm,
  })
  return maps
}

export function fitGroveBark(tree, images, resolution = 1024) {
  const material = tree.children[0].material
  const maps = finishScan(material, images, resolution)
  if (!maps) return
  for (const t of Object.values(tree.maps.bark)) t.dispose()
  tree.maps.bark = maps
  material.normalScale.setScalar(1.13)
  material.needsUpdate = true
}

// Dirt follows sheltered creases. Lichens begin on dry exposed ridges.
// Persistent moss lives on upturned roots, shaded lips and wet shoulders.
// Sampling the rest pose in metres keeps the patches attached in the wind.
const weather = /* glsl */ `
  vec2 field=vec2(dot(hwRest, vec3(.55,.21,.77)),dot(hwRest,vec3(-.32,.81,.39)))+hwSeason.y;
  vec3 cork=texture2D(hwCork,field*.96).rgb;
  vec3 scales=texture2D(hwCork,vMapUv*vec2(2.,2.85)).rgb;
  float dry=1.-hwSeason.x;
  float lower=1.-smoothstep(.055,1.56,hwRest.y);
  float nearWood=(1.-smoothstep(.004,.028,footprint))*(1.-vSkin);
  float above=smoothstep(-.21,.84,hwDir.y);
  float grain=clamp(.65*cork.b+.35*scales.g,0.,1.);
  float large=max(hwLayer.a,lower*.9);
  float silvery=smoothstep(.706,.922,cork.r*.66+scales.g*.46+.11*hwDir.x);
  float lichen=nearWood*large*silvery*(.19+.44*hwSeason.x);
  float wet=hwSeason.x*(.32+.54*lower+.47*above+.145*hwLayer.b);
  float island=texture2D(hwCork,field*.36+vec2(.272,.731)).b;
  float pockets=clamp(.65*(1.-barkPacked.a)+.35*hwLayer.b,0.,1.);
  float pad=smoothstep(1.05,1.31,.41*grain+.21*cork.g+.71*wet+.31*island+.18*pockets);
  pad=pad*nearWood*large*(1.-hwLayer.r)*(.42+.58*above);
  vec2 crustUV=field*2.5+vec2(.17*hwRest.z,.11*hwRest.y);
  vec3 speckle=texture2D(hwCrust,crustUV).rgb;
  vec3 bed=texture2D(hwPads,crustUV*.53).rgb;
  vec3 moss=mix(vec3(.022,.031,.011),vec3(.173,.202,.059),
           clamp(dot(speckle,vec3(.81,1.25,.25))+.18*cork.g,0.,1.));
  moss*=.57+bed.g*2.25;
  float pit=smoothstep(.58,.94,pockets);
  albedo.rgb*=1.-.33*pit*nearWood;
  albedo.rgb*=mix(vec3(1.),vec3(.76,.76,.68),wet*.29);
  albedo.rgb*=1.+nearWood*(.26*(scales.r-.52)+.18*(cork.g-.51));
  albedo.rgb=mix(albedo.rgb, mix(speckle,vec3(.21,.245,.164),.32),lichen);
  albedo.rgb=mix(albedo.rgb,moss*(.74+.55*barkPacked.a),pad*.86);
  vec3 tiny=texture2D(hwMossN,crustUV).xyz;
  barkN.xyz=mix(barkN.xyz,tiny,clamp(.26*lichen+.72*pad,0.,1.));
  barkPacked.g=mix(barkPacked.g,.91,pad);
  float drywood=hwLayer.r*(.75+.25*scales.r);
  albedo.rgb=mix(albedo.rgb,vec3(.123,.067,.028)*(.33+1.23*scales.r),drywood);
  albedo.rgb*=1.-.44*hwLayer.r;
  albedo.rgb*=mix(vec3(1.),vec3(1.11,.88,.72),hwLayer.g);
  barkN.xyz=mix(barkN.xyz,vec3(.5,.5,1.),.26*hwLayer.g);
`
export function setBark(mesh, images, c, { sharedScan = false } = {}) {
  const m = mesh.material
  const scans = sharedScan ? null : finishScan(m, images)
  const { noise, lichen, pads, mossNormal } = images
  const controls=reliefControls(c,scanCurves[images.key]?.amplitude)
  m.normalScale.setScalar(c.beech ? 0.76 : c.birch ? 1.04 : c.spruce ? 1.16 : 1.13)
  m.aoMapIntensity = 0.93
  m.roughness = 1
  const old = m.onBeforeCompile,
    key = m.customProgramCacheKey()
  const season = { value: new T.Vector2(c.moisture, (c.seed % 197) * 0.031) }
  m.customProgramCacheKey = () => key + '-cambium-3-' + c.species
  m.onBeforeCompile = function (s, r) {
    old.call(this, s, r)
    installRelief(s,controls)
    Object.assign(s.uniforms, {
      hwCork: { value: noise },
      hwCrust: { value: lichen },
      hwPads: { value: pads },
      hwMossN: { value: mossNormal },
      hwSeason: season,
    })
    const vary = 'varying vec4 hwLayer; varying vec3 hwRest,hwDir;\n'
    s.vertexShader =
      vary +
      'attribute vec4 heart;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nhwLayer=heart;hwDir=normal;hwRest=position;',
      )
    const birch = c.birch
      ? `
       float crack=smoothstep(.48,.71,.39*cork.r+.35*scales.b+.36*lower);
       albedo.rgb*=mix(vec3(1.),vec3(.24,.205,.157),lower*crack);
    `
      : ''
    s.fragmentShader =
      vary +
      'uniform sampler2D hwCork,hwCrust,hwPads,hwMossN; uniform vec2 hwSeason;\n' +
      s.fragmentShader.replace('diffuseColor *= albedo;', weather + birch + '\n diffuseColor *= albedo;')
  }
  m.needsUpdate = true
  return {
    controls,
    setMoisture(x) {
      season.value.x = x
    },
    dispose() {
      if (scans) for (const map of Object.values(scans)) map.dispose()
    },
  }
}
