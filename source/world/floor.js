import * as T from 'three'
import { X, Z, nx, ny } from './terrain.js'
import { trail } from './layout.js'
const { abs, sin, cos, sqrt, min, max, hypot, pow, exp } = Math
const smooth = T.MathUtils.smoothstep
export function habitat(x, z, relief) {
  const low = sin(x * 1.16 + z * 0.43) + cos(x * 1.63 - z * 0.91) * 0.63 + sin(z * 2.7 + 0.66 * x) * 0.52
  const small = sin(x * 8.34 - z * 4.58) * sin(z * 5.61 + 1.93 * x) + cos(5 * x + 3 * z) * 0.6
  const light = cos(x * 0.61 + z * 0.44 + 1.3) * sin(0.24 * x - 0.55 * z)
  const edge = smooth(trail(x, z) + 0.073 * small + 0.092 * low, 0.28, 1.14 + 0.26 * light)
  const moisture = clamp(0.53 + 0.21 * low + 0.13 * small - 0.23 * light)
  const cover = clamp(0.58 + 0.235 * low + 0.19 * light + 0.22 * small)
  const mix = edge * smooth(hypot(x, z), 0.61, 1.35)
  if (relief) {
    const { ridge, spur, edge, hollow, weight } = relief(x, z)
    const exposure = (0.65 * ridge + 0.74 * spur + 0.43 * edge - 0.75 * hollow) * weight
    return {
      mix,
      moisture: clamp(moisture - 0.41 * exposure),
      light: T.MathUtils.clamp(light + exposure, -1, 1),
      cover: clamp(cover + weight * (0.24 * edge - 0.33 * hollow - 0.09 * ridge)),
    }
  }
  return { moisture, mix, light, cover }
}
function clamp(x) {
  return max(0, min(1, x))
}

function footPrint(site) {
  const w = 384,
    data = new Uint8Array(w * w)
  for (let j = 0; j < w; j++)
    for (let i = 0; i < w; i++) {
      const x = ((i + 0.5) * 10) / w - 5,
        z = ((j + 0.5) * 10) / w - 5
      data[j * w + i] = Math.round(255 * clamp(site?.occlusion(x, z) ?? 1))
    }
  const ao = new T.DataTexture(data, w, w, T.RedFormat)
  ao.minFilter = T.LinearMipmapLinearFilter
  ao.magFilter = T.LinearFilter
  ao.generateMipmaps = true
  ao.needsUpdate = true
  return ao
}

// Cache a small occlusion field at grass roots. It only records the grounded
// tuft bases, so it remains aligned when a passing capsule moves the tips.
function grassField() {
  const n = 1024,
    cells = new Uint8Array(n * n).fill(255)
  const tex = new T.DataTexture(cells, n, n, T.RedFormat)
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  function stamp(x, z, radius, shade) {
    const u = (x / 18 + 0.5) * n - 0.5,
      v = (z / 18 + 0.5) * n - 0.5,
      r = (radius * n) / 18,
      k = 1 / (r * r)
    if (u < 0 || v < 0 || u >= n || v >= n) return
    for (let j = max(0, Math.ceil(v - r)); j <= min(n - 1, Math.floor(v + r)); j++) {
      const yy = (j - v) ** 2
      for (let i = max(0, Math.ceil(u - r)); i <= min(n - 1, Math.floor(u + r)); i++) {
        const q = 1 - k * ((i - u) ** 2 + yy)
        if (q <= 0) continue
        const index = j * n + i
        cells[index] = max(59, Math.round(cells[index] * (1 - shade * q * q)))
      }
    }
  }
  return { tex, stamp }
}

export function substrate(layout, site, maps) {
  const { ground } = layout
  const geo = new T.PlaneGeometry(1, 1, nx, ny).rotateX(-Math.PI / 2)
  const p = geo.attributes.position,
    uv = geo.attributes.uv
  const climate = new T.BufferAttribute(new Uint8Array(p.count * 3), 3, true)
  const shade = new Float32Array(p.count).fill(1)
  for (let { x, z, w, h, top } of [
    ...layout.trees,
    ...layout.undergrowth,
    ...layout.stumps,
    ...layout.rocks,
  ]) {
    const radius = top ? max(0.66, 2.4 * w) : 1.47 * w
    for (let j = 0; j <= ny; j++) {
      const a = Z[j] - z
      if (abs(a) > radius) continue
      for (let i = 0; i <= nx; i++) {
        const b = X[i] - x
        if (abs(b) > radius) continue
        const d = (a * a + b * b) / (radius * radius)
        const pos = j * (nx + 1) + i
        shade[pos] = min(shade[pos], 0.24 + 0.76 * smooth(d, 0, 0.98))
      }
    }
  }
  for (let j = 0, k = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++, k++) {
      const x = X[i],
        z = Z[j],
        d = hypot(x, z),
        h = habitat(x, z, layout.relief)
      p.setXYZ(k, x, ground(x, z), z)
      uv.setXY(
        k,
        x * 0.57 + 0.032 * sin(1.47 * z) + 0.019 * cos(x * 2.9),
        -z * 0.57 + 0.045 * cos(x * 0.68) + 0.016 * sin(z * 1.92),
      )
      const safety = 0.45 + 0.55 * smooth(d, 0.13, 1.14)
      climate.setXYZ(k, h.mix * (0.44 + 0.56 * h.cover), h.moisture, shade[k] * safety)
    }
  geo.setAttribute('climate', climate)
  geo.computeVertexNormals()
  const localAO = footPrint(site),
    field = grassField(),
    tufts = { value: 1 }
  const enabled = { value: 1 },
    debug = { value: 0 }
  const material = new T.MeshStandardMaterial({
    map: maps['soil-Diffuse'],
    normalMap: maps['soil-nor_gl'],
    roughnessMap: maps['soil-arm'],
    aoMap: maps['soil-arm'],
    roughness: 1,
    normalScale: new T.Vector2(0.91, 0.91),
  })
  material.name = 'Forest floor'
  material.customProgramCacheKey = () => 'woodland-soil'
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      trailWeight: {value:layout.track},
      tuftShadow: { value: field.tex },
      tufts,
      sodColour: { value: maps['moss-Diffuse'] },
      sodNormal: { value: maps['moss-nor_gl'] },
      sodORM: { value: maps['moss-arm'] },
      siteAO: { value: localAO },
      siteWeight: enabled,
      floorDebug: debug,
    })
    s.vertexShader =
      'attribute vec3 climate;varying vec3 vClimate; varying vec2 vFloor;\n' +
      s.vertexShader.replace(
        '#include <project_vertex>',
        `
     vClimate=climate;vFloor=position.xz;
     #include <project_vertex>`,
      )
    s.fragmentShader =
      `varying vec3 vClimate;varying vec2 vFloor;
     uniform sampler2D sodColour,sodNormal,sodORM,siteAO,tuftShadow,trailWeight;
     uniform float tufts;
     uniform float siteWeight,floorDebug;
   ` +
      s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
     vec2 sodUV=vMapUv*.85+vec2(.13,.41);
     vec3 grassCol=texture2D(sodColour,sodUV).rgb;
     vec3 leavesCol=texture2D(map,vMapUv).rgb;
     float heightDiff=grassCol.g-.53*leavesCol.r;
     float pathMask=texture2D(trailWeight,vFloor/48.+.5).r;
     pathMask=mix(pathMask,1.,smoothstep(23.3,23.98,max(abs(vFloor.x),abs(vFloor.y))));
     float foot=smoothstep(.02,.84,pathMask+heightDiff*.57);
     float coverage=smoothstep(.12,.77,vClimate.x+heightDiff*.71+.02)*foot;
     float occlusion=texture2D(siteAO,vFloor*.1+.5).r;
     float grassAO=texture2D(tuftShadow,vFloor/18.+.5).r;
     float local=1.-smoothstep(7.5,8.94,max(abs(vFloor.x),abs(vFloor.y)));
     float micro=mix(1.,occlusion,siteWeight);
     float grassShade=mix(1.,grassAO,tufts*local);
     float wet=smoothstep(.34,.95,vClimate.y)*siteWeight;
     vec3 soil=mix(leavesCol*vec3(.56,.55,.49),grassCol*vec3(.31,.41,.19),coverage);
     float trailShade=mix(.89,.56,smoothstep(.04,.93,vClimate.x)*foot);
     soil*=mix(1.,trailShade,tufts)*grassShade;
     float leafLuma=dot(soil,vec3(.24,.63,.13));
     soil=mix(soil,vec3(.81,1.,.72)*leafLuma,.23+.13*coverage);
     diffuseColor.rgb*=soil*(1.-.32*wet)*micro*vClimate.z;
    `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
     vec3 packedSoil=mix(texture2D(roughnessMap,vMapUv).rgb,texture2D(sodORM,sodUV).rgb,coverage);
     float roughnessFactor=clamp(packedSoil.g+.125-.26*wet,.42,.99);
    `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          T.ShaderChunk.normal_fragment_maps.replace(
            'texture2D( normalMap, vNormalMapUv ).xyz',
            'mix(texture2D(normalMap,vMapUv).xyz,texture2D(sodNormal,sodUV).xyz,coverage)',
          ),
        )
        .replace(
          '#include <aomap_fragment>',
          T.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv )', 'vec4(packedSoil,1.)'),
        )
        .replace(
          '#include <opaque_fragment>',
          `
      if(floorDebug>.5)outgoingLight=floorDebug>1.5 ? vec3(micro*micro) : mix(vec3(.33,.16,.03),vec3(.015,.39,.62),wet);
      #include <opaque_fragment>`,
        )
  }
  const mesh = new T.Mesh(geo, material)
  mesh.name = 'Terrain'
  mesh.receiveShadow = true
  return {
    mesh,
    stamp: field.stamp,
    configure(settings) {
      tufts.value = +(settings.grass && settings.woodland)
      enabled.value = +settings.site
      debug.value = settings.debug === 'moisture' ? 1 : settings.debug === 'roots' ? 2 : 0
    },
    dispose() {
      geo.dispose()
      material.dispose()
      localAO.dispose()
      field.tex.dispose()
    },
  }
}
