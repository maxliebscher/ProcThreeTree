import * as T from 'three'
import { random } from '../src/rules.js'
import { habitat } from './floor.js'
const { abs, sin, cos, sqrt, pow, min, max, floor, hypot, PI, round } = Math
const TAU = 2 * PI,
  smooth = T.MathUtils.smoothstep,
  clamp = (x) => max(0, min(1, x))
const unit = (x) => round(clamp(x) * 255)
const width = 5.7
// A blade, its flower and the ground shadow share a root and a wind phase.
// Climate and grazing disturb the patches at several physical scales.
function patch(i, j, layout, site, quality, stamp, stats) {
  const centerX = i * width,
    centerZ = j * width
  const rng = random((i + 17) * 893 + j * 3767 + 25997)
  const position = [],
    color = [],
    normal = [],
    roots = [],
    uv = [],
    indices = []
  const main = abs(i) < 2 && j >= -1 && j <= 1
  const flank = !main && abs(i) <= 2 && j >= -2 && j <= 3
  const density = quality === 'balanced' ? 0.56 : 1
  const count = floor((main ? 103 : flank ? 68 : abs(i) < 2 ? 39 : 19) * width * width * density)
  let rx, ry, rz, ph
  function vertex(x, y, z, nx, ny, nz, u, r, g, b) {
    const len = 32767 / sqrt(nx * nx + ny * ny + nz * nz)
    position.push(x, y, z)
    normal.push(round(nx * len), round(ny * len), round(nz * len))
    roots.push(rx, ry, rz)
    color.push(unit(r), unit(g), unit(b))
    uv.push(ph, unit(u))
  }
  function plume(scale, a, tone) {
    const dx = cos(a),
      dz = sin(a),
      L = scale * (1.12 + rng() * 0.52),
      lean = 0.12 + 0.34 * rng(),
      tint = 0.75 + 0.31 * rng()
    // Fine seed stalk with two open tiers at the tip. It uses the grass
    // deformation rather than separate objects following a skeletal animation.
    const u = position.length / 3,
      twist = (ph / 255) * TAU
    const r = (0.32 + 0.17 * tone) * tint,
      g = (0.37 + 0.018 * tone) * tint,
      b = (0.13 - 0.035 * tone) * tint
    const gx = cos(twist) * 0.00165,
      gz = sin(twist) * 0.00165
    for (let j = 0; j < 4; j++) {
      const t = j / 3
      const x = rx + L * t * t * lean,
        y = ry + L * t,
        z = rz + 0.095 * L * t
      for (const side of [-1, 1])
        vertex(
          rx + (x - rx) * dx + gx * side,
          y,
          z + L * t * t * lean * dz + gz * side,
          -dx,
          0.66,
          -dz,
          t,
          r * (0.28 + 0.57 * t),
          g * (0.39 + 0.61 * t),
          b,
        )
      if (j) {
        const k = u + j * 2
        indices.push(k - 2, k - 1, k, k - 1, k + 1, k)
      }
    }
    for (let j = 0; j < 4; j++) {
      const t = 0.68 + j * 0.078,
        bend = lean * t * t,
        a = twist + 2.4 * j
      const x = rx + L * bend * dx,
        y = ry + L * t,
        z = rz + L * (0.095 * t + bend * dz)
      const px = cos(a),
        pz = sin(a),
        k = position.length / 3
      const ex = L * (0.108 * px + 0.21 * lean * dx),
        ez = L * (0.108 * pz + 0.21 * lean * dz)
      vertex(x, y, z, px, 0.54, pz, t, r, g, b)
      vertex(
        x + ex * 0.76 + 0.005 * pz,
        y + L * 0.069,
        z + ez * 0.76 - 0.005 * px,
        px,
        0.64,
        pz,
        t + 0.069,
        r * 1.14,
        g,
        b,
      )
      vertex(x + ex * 1.38, y + L * 0.121, z + ez * 1.38, px, 0.53, pz, t + 0.121, r * 1.36, g * 1.23, b)
      vertex(
        x + ex * 0.76 - 0.005 * pz,
        y + L * 0.069,
        z + ez * 0.76 + 0.005 * px,
        px,
        0.62,
        pz,
        t + 0.069,
        r,
        g * 0.82,
        b,
      )
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
    }
    stats.seedHeads++
  }
  function broadLeaf(a, L, w, light) {
    const dx = cos(a),
      dz = sin(a),
      H = L * (0.23 + 0.46 * rng())
    const k = position.length / 3
    const green = 0.09 + 0.156 * rng()
    for (let row = 0; row < 5; row++) {
      const t = row * 0.25,
        spread = w * pow(max(0, sin(PI * t)), 0.67)
      const x = rx + t * L * dx,
        y = ry + H * t + L * 0.31 * sin(t * PI),
        z = rz + t * L * dz
      for (let q = -1; q <= 1; q++) {
        const s = q * spread,
          v = green * (0.47 + 0.73 * t) * (q === 0 ? 1.27 : q === 1 ? 0.84 : 1) * light
        vertex(
          x - s * dz,
          y - abs(s) * 0.27,
          z + s * dx,
          -dx * (0.8 - t) - dz * 0.24 * q,
          1,
          -dz * (0.8 - t) + dx * 0.24 * q,
          t,
          v * 0.53,
          v,
          v * 0.16,
        )
        const id = k + 3 * row + q + 1
        if (row && q > -1) {
          if (row > 1) indices.push(id - 4, id - 3, id)
          if (row < 4) indices.push(id - 4, id, id - 1)
        }
      }
    }
    stats.rosettes++
  }
  for (let k = 0; k < count; k++) {
    const x0 = centerX + (rng() - 0.5) * width,
      z0 = centerZ + (rng() - 0.5) * width
    const f = habitat(x0, z0, layout.relief)
    if (f.mix < 0.035 || rng() > 0.59 + 0.66 * f.cover) continue
    const d = hypot(x0, z0)
    const siteWeight = d < 4.2 ? (site?.clearance(x0, z0) ?? 1) : 1
    if (siteWeight < 0.06) continue
    const patch =
      sin(x0 * 2.15 + 0.45 * z0) + 0.64 * cos(x0 * 1.76 - z0 * 2.82) + 0.7 * sin(x0 * 0.48 + 0.73 * z0)
    const tangle = 0.57 + 0.62 * smooth(patch, -1.7, 1.22)
    const length =
      (0.152 + pow(rng(), 1.72) * 0.259 + f.moisture * 0.098) *
      (0.53 + f.cover * 0.66) *
      pow(f.mix, 0.78) *
      siteWeight *
      tangle
    if (length < 0.032) continue
    const a0 = rng() * TAU
    const weather = clamp(
      0.45 * sin(0.47 * z0 + 1.31 * x0) + 0.24 * sin(x0 * 5.49 - z0 * 0.59) + 0.38 + 0.28 * f.light,
    )
    const dry = smooth(0.41 * weather + 0.41 * rng() + 0.23 * f.light + 0.23 - 0.34 * f.moisture, 0.21, 0.86)
    const shade = (0.53 + 0.56 * rng()) * (0.96 + 0.24 * f.light)
    const n = 3 + floor(5.2 * rng())
    if (main) stamp?.(x0, z0, min(0.22, 0.067 + length * 0.29), 0.44 + 0.22 * f.cover)
    const h = layout.surface(x0, z0) - 0.007
    const herb = sin(x0 * 2.43 + z0 * 4.21) + sin(x0 * 3.13 - z0 * 1.68) + 0.58 * (f.moisture - 0.5)
    if ((main || flank) && herb > 1.18 && rng() < 0.36 && length > 0.095) {
      ph = unit(rng())
      rx = x0
      ry = h
      rz = z0
      for (let b = 0; b < 5; b++)
        broadLeaf(
          a0 + b * 2.4,
          min(0.18, 0.059 + length * 0.49) * (0.69 + 0.49 * rng()),
          0.014 + 0.031 * rng(),
          shade,
        )
    }
    if ((main || flank) && length > 0.186 && rng() < (weather * 0.13 + 0.009) * f.cover) {
      rx = x0
      ry = h
      rz = z0
      ph = unit(rng())
      plume(min(0.47, length + 0.086), a0, dry)
    }
    const steps = main && length > 0.145 ? 3 : 2
    for (let b = 0; b < n; b++) {
      const a = a0 + 2.4 * b,
        dx = cos(a),
        dz = sin(a)
      const L = length * (0.54 + 0.71 * rng()) * (1 - (0.29 * b) / n)
      const w = (0.0028 + 0.0046 * rng()) * (main ? 1 : 1.55)
      rx = x0 + (rng() - 0.5) * 0.084
      rz = z0 + (rng() - 0.5) * 0.084
      ry = layout.surface(rx, rz) - 0.008
      if (d < 3.6 && site && site.clearance(rx, rz) < 0.06) continue
      const turn = 0.32 + (1.48 * b) / n + 0.73 * rng(),
        bias = 0.032 + 0.21 * rng()
      const R = shade * (0.071 + 0.19 * dry + 0.043 * f.cover),
        G = shade * (0.133 + 0.121 * dry + 0.046 * f.cover),
        B = shade * (0.026 + 0.056 * dry + 0.005 * f.cover)
      const tilt = (rng() - 0.5) * 1.21
      const start = position.length / 3
      ph = unit(rng())
      for (let q = 0; q <= steps; q++) {
        const t = q / steps,
          angle = t * turn
        const r = L * ((1 - cos(angle)) / turn + bias * t),
          y = ry + (L * sin(angle)) / turn
        const W = w * (1 - 0.76 * t * t),
          s = sin(a + t * tilt),
          c = cos(a + t * tilt)
        const lift = 0.36 + 0.99 * t
        for (let p = 0; p < (q === steps ? 1 : 2); p++) {
          const side = q === steps ? 0 : p ? W : -W
          const nx = -c * cos(angle) * 0.76 + 0.05 * dx,
            ny = sin(angle) * 0.75 + 0.48,
            nz = -s * cos(angle) * 0.76 + 0.02 * dz
          vertex(
            rx + r * dx - s * side,
            y,
            rz + r * dz + c * side,
            nx,
            ny,
            nz,
            t,
            R * lift * (0.74 + 0.44 * t),
            G * lift,
            B * lift * (0.81 + 0.41 * t),
          )
        }
        if (q > 0) {
          const id = start + q * 2
          indices.push(id - 2, id - 1, id)
          if (q < steps) indices.push(id - 1, id + 1, id)
        }
      }
      stats.blades++
    }
  }
  const g = new T.BufferGeometry()
  for (const [key, a, count] of [
    ['position', new Float32Array(position), 3],
    ['normal', new Int16Array(normal), 3],
    ['color', new Uint8Array(color), 3],
    ['uv', new Uint8Array(uv), 2],
    ['meadowRoot', new Float32Array(roots), 3],
  ])
    g.setAttribute(key, new T.BufferAttribute(a, count, !(a instanceof Float32Array)))
  g.setIndex(indices)
  g.computeBoundingSphere()
  g.boundingSphere.radius += 0.54
  return g
}
// The outer patches have no interaction with the oak base. Build them in
// spare nursery workers while the main oak, maps and ground are prepared.
export function grassChunk(layout, quality, strip) {
  const meshes = [],
    stats = { blades: 0, rosettes: 0, seedHeads: 0 }
  for (let j = -2; j <= 13; j++)
    for (let i = -2; i <= 2; i++) {
      if ((abs(i) < 2 && abs(j) < 2) || (5 * (j + 2) + i + 2) % 3 !== strip) continue
      const g = patch(i, j, layout, null, quality, null, stats)
      const { center, radius } = g.boundingSphere
      meshes.push({
        id: 5 * (j + 2) + i + 2,
        attrs: Object.entries(g.attributes).map(([key, v]) => [key, v.array, v.itemSize, v.normalized]),
        index: g.index.array,
        center: center.toArray(),
        radius,
      })
    }
  return { meshes, stats }
}
function rebuild(chunk) {
  const g = new T.BufferGeometry()
  for (const [key, array, size, norm] of chunk.attrs)
    g.setAttribute(key, new T.BufferAttribute(array, size, norm))
  g.setIndex(new T.BufferAttribute(chunk.index, 1))
  g.boundingSphere = new T.Sphere(new T.Vector3().fromArray(chunk.center), chunk.radius)
  return g
}
export function growGrass(layout, site, rig, quality = 'high', stamp, chunks = []) {
  const group = new T.Group(),
    time = { value: 0 },
    gust = { value: 0 },
    patches = []
  const stats = { blades: 0, rosettes: 0, seedHeads: 0 }
  group.name = 'Bent grass'
  const m = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide })
  m.name = 'Ground flora'
  for (const material of [m, depth]) {
    material.customProgramCacheKey = () => 'woodland-grass-v3'
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { meadowTime: time, meadowGust: gust })
      s.vertexShader =
        'attribute vec3 meadowRoot;uniform float meadowTime,meadowGust;varying float meadowTip;\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          `
     #include <begin_vertex>
     meadowTip=uv.y;
     float f=1.72*meadowTime+dot(meadowRoot.xz,vec2(.35,.22));
     float wave=sin(f)+.38*sin(2.42*f+6.283*uv.x);
     float rootWeight=uv.y*uv.y;
     float dToEye=length(meadowRoot.xz-cameraPosition.xz);
     float fade=1.-smoothstep(19.,28.,dToEye);
     float lengthScale=clamp(3.4*length(position-meadowRoot),0.,1.);
     transformed.xz+=meadowGust*lengthScale*rootWeight*vec2(.046+.039*wave,.012+.024*sin(f+1.3));
     ${material === depth ? '' : 'transformed=meadowRoot+(transformed-meadowRoot)*fade;'}
    `,
        )
      if (material === depth) return
      s.fragmentShader =
        'varying float meadowTip;\n' +
        s.fragmentShader
          .replace(
            '#include <normal_fragment_begin>',
            `
     #include <normal_fragment_begin>
     if(!gl_FrontFacing)normal=-normal;
    `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
     vec3 grassTint=vec3(.99,1.,.84);
     outgoingLight=mix(outgoingLight,outgoingLight*grassTint,.57*meadowTip);
     outgoingLight+=diffuseColor.rgb*(.033+.139*meadowTip);
     #include <opaque_fragment>`,
          )
    }
  }
  const releases = [],
    received = []
  for (const chunk of chunks) {
    for (const key of Object.keys(stats)) stats[key] += chunk.stats[key]
    for (const mesh of chunk.meshes) received[mesh.id] = mesh
  }
  for (let j = -2; j <= 13; j++)
    for (let i = -2; i <= 2; i++) {
      const data = received[5 * (j + 2) + i + 2]
      const geo = data ? rebuild(data) : patch(i, j, layout, site, quality, stamp, stats)
      const mesh = new T.Mesh(geo, m)
      mesh.receiveShadow = true
      if (quality !== 'balanced' && abs(i) < 2 && abs(j) < 2) {
        mesh.castShadow = true
        mesh.customDepthMaterial = depth
      }
      if (rig.bindGrass) releases.push(rig.bindGrass(mesh, { rootAttribute: 'meadowRoot' }))
      mesh.name = 'Ground tuft patch'
      patches.push(mesh)
      group.add(mesh)
    }
  return {
    group,
    stats,
    update(camera, t, wind) {
      time.value = t
      gust.value = wind
      for (const mesh of patches) {
        const c = mesh.geometry.boundingSphere.center
        mesh.visible = (camera.position.x - c.x) ** 2 + (camera.position.z - c.z) ** 2 < 32.8 ** 2
      }
    },
    dispose() {
      for (const release of releases) release?.()
      for (const mesh of patches) mesh.geometry.dispose()
      m.dispose()
      depth.dispose()
    },
  }
}
