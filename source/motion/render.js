import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  FloatType,
  Group,
  LineBasicMaterial,
  LineSegments,
  NearestFilter,
  Points,
  PointsMaterial,
  RGBAFormat,
  Vector3,
} from 'three'
import { transform } from './drive.js'

// Two texels per transform. Most vertices use the zero index and never
// sample the palette. Pose fetches stop completely when the plant rests.
const header = `
attribute float tgBendJoint;
#ifdef GROVE_BLEND_JOINT
  attribute float tgBendTarget;
#endif
uniform highp sampler2D grovePoses;
uniform bool groveBent;
vec3 groveTurn(vec4 q, vec3 p) {
  return p + 2. * cross(q.xyz, cross(q.xyz, p) + q.w * p);
}
`
const setup = `
  #ifdef GROVE_BLEND_JOINT
    bool useGrovePose = groveBent && max(tgBendJoint,tgBendTarget) > .5;
    bool useNextPose = useGrovePose && tgBendTarget!=tgBendJoint && lodAmount>0.;
    vec4 nextGroveQ = vec4(0.,0.,0.,1.);
    vec3 nextGroveT = vec3(0.);
    if (useNextPose) {
      int id = int(tgBendTarget);
      ivec2 uvPose = ivec2((id % 64) * 2, id / 64);
      nextGroveQ = texelFetch(grovePoses, uvPose, 0);
      nextGroveT = texelFetch(grovePoses, uvPose + ivec2(1,0), 0).xyz;
    }
  #else
    bool useGrovePose = groveBent && tgBendJoint > .5;
  #endif
  vec4 groveQ = vec4(0.,0.,0.,1.);
  vec3 groveT = vec3(0.);
  if (useGrovePose) {
    int id = int(tgBendJoint);
    ivec2 uvPose = ivec2((id % 64) * 2, id / 64);
    groveQ = texelFetch(grovePoses, uvPose, 0);
    groveT = texelFetch(grovePoses, uvPose + ivec2(1,0), 0).xyz;
  }
`
const beginNormal = `#include <beginnormal_vertex>
  if (useGrovePose) {
    vec3 groveN = groveTurn(groveQ, objectNormal);
    #ifdef GROVE_BLEND_JOINT
      if (useNextPose) groveN = mix(groveN, groveTurn(nextGroveQ, objectNormal), lodAmount);
    #endif
    objectNormal = groveN;
    #ifdef USE_TANGENT
      vec3 groveTan = groveTurn(groveQ, objectTangent);
      #ifdef GROVE_BLEND_JOINT
        if (useNextPose) groveTan = mix(groveTan, groveTurn(nextGroveQ, objectTangent), lodAmount);
      #endif
      objectTangent = groveTan;
    #endif
  }
`
const project = `
  if (useGrovePose) {
    vec3 groveP = groveTurn(groveQ, transformed) + groveT;
    #ifdef GROVE_BLEND_JOINT
      if (useNextPose) groveP = mix(groveP, groveTurn(nextGroveQ, transformed) + nextGroveT, lodAmount);
    #endif
    transformed = groveP;
  }
  #include <project_vertex>`

export function createPalette(graph) {
  const { joints } = graph
  const height = Math.ceil(joints.length / 64)
  const data = new Float32Array(128 * height * 4)
  const tex = new DataTexture(data, 128, height, RGBAFormat, FloatType)
  tex.magFilter = tex.minFilter = NearestFilter
  tex.generateMipmaps = false
  tex.name = 'Reachable tree joints'
  tex.needsUpdate = true
  const palette = { value: tex },
    bent = { value: false }
  const installed = new Map(),
    bindings = new Map()

  function install(material) {
    if (!material || installed.has(material)) return
    const compile = material.onBeforeCompile,
      oldKey = material.customProgramCacheKey
    const key = oldKey.call(material)
    material.customProgramCacheKey = () => key + '-grove-branch-v1'
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer)
      // A distance mesh can clone a source that is already bound. A clone
      // still needs its indexed joints, but it inherits the shader hook.
      if (shader.uniforms.grovePoses === palette) return
      if (shader.uniforms.grovePoses) throw Error('A material cannot share two contact rigs.')
      shader.uniforms.grovePoses = palette
      shader.uniforms.groveBent = bent
      if (!shader.vertexShader.includes('#include <project_vertex>'))
        throw Error('Contact binding requires a Three.js projection chunk.')
      shader.vertexShader =
        header +
        shader.vertexShader
          .replace(/void\s+main\s*\(\s*\)\s*\{/, '$&' + setup)
          .replace('#include <beginnormal_vertex>', beginNormal)
          .replace('#include <project_vertex>', project)
    }
    material.needsUpdate = true
    installed.set(material, { compile, oldKey })
  }

  function bind(mesh, array, derived = false) {
    const geo = mesh.geometry
    if (!bindings.has(geo)) {
      if (geo.attributes.position.count !== array.length)
        throw RangeError('Provide one contact source per vertex.')
      const existing = geo.attributes.tgBendJoint
      if (
        existing &&
        (!derived || existing.count !== array.length || array.some((id, i) => existing.getX(i) !== id))
      )
        throw Error('This geometry already belongs to a different contact rig.')
      const attr = existing || new BufferAttribute(array, 1)
      if (!existing) geo.setAttribute('tgBendJoint', attr)
      const old = geo.boundingSphere
      if (!old) geo.computeBoundingSphere()
      const expanded = geo.boundingSphere.clone()
      if(!existing)expanded.radius += 1.6
      geo.boundingSphere = expanded
      bindings.set(geo, { attr, old, expanded, owned: !existing })
    }
    for (const mat of [mesh.material, mesh.customDepthMaterial, mesh.customDistanceMaterial]) install(mat)
  }
  function update(hasBend) {
    bent.value = hasBend
    if (!hasBend) return
    for (let i = 0; i < joints.length; i++) {
      const row = i * 8,
        { q, t } = joints[i]
      data[row] = q.x
      data[row + 1] = q.y
      data[row + 2] = q.z
      data[row + 3] = q.w
      data[row + 4] = t.x
      data[row + 5] = t.y
      data[row + 6] = t.z
    }
    tex.needsUpdate = true
  }
  function dispose() {
    for (const [material, { compile, oldKey }] of installed) {
      material.onBeforeCompile = compile
      material.customProgramCacheKey = oldKey
      material.needsUpdate = true
    }
    for (const [geo, { attr, old, expanded, owned }] of bindings) {
      if (owned && geo.attributes.tgBendJoint === attr) geo.deleteAttribute('tgBendJoint')
      if (geo.boundingSphere === expanded) geo.boundingSphere = old
    }
    bindings.clear()
    installed.clear()
    tex.dispose()
  }
  return { bind, update, dispose, bytes: data.byteLength, texture: tex }
}

function cage(out, c) {
  const a = new Vector3(...c.start),
    b = new Vector3(...c.end)
  const axis = b.clone().sub(a).normalize()
  const u = new Vector3(1, 0, 0)
  if (Math.abs(axis.x) > 0.93) u.set(0, 0, 1)
  u.cross(axis).normalize()
  const v = new Vector3().crossVectors(axis, u)
  const segments = 16
  function arc(p, l, k) {
    return p
      .clone()
      .addScaledVector(u, c.radius * Math.cos(l) * Math.cos(k))
      .addScaledVector(v, c.radius * Math.sin(l) * Math.cos(k))
      .addScaledVector(axis, c.radius * Math.sin(k))
  }
  function line(a, b) {
    out.push(a.x, a.y, a.z, b.x, b.y, b.z)
  }
  for (let i = 0; i < segments; i++) {
    const t = (i * 2 * Math.PI) / segments,
      dt = (2 * Math.PI) / segments
    line(arc(a, t, 0), arc(a, t + dt, 0))
    line(arc(b, t, 0), arc(b, t + dt, 0))
    if (i % 4) continue
    line(arc(a, t, 0), arc(b, t, 0))
    for (let j = 0; j < 4; j++) {
      const k = (j * Math.PI) / 8,
        dk = Math.PI / 8
      line(arc(a, t, -k), arc(a, t, -k - dk))
      line(arc(b, t, k), arc(b, t, k + dk))
    }
  }
}

export function createDebug(graph) {
  const group = new Group()
  group.name = 'Contact rig'
  const solid = []
  for (const c of graph.capsules) cage(solid, c)
  const bounds = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(solid, 3))
  const common = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false }
  const solidMesh = new LineSegments(
    bounds,
    new LineBasicMaterial({ ...common, color: 0xffb462, opacity: 0.54 }),
  )
  group.add(solidMesh)
  const lines = [],
    dots = []
  for (const p of graph.active) {
    if (!p.flex) continue
    dots.push({ p, r: p.rings[p.pivot] })
    for (let i = p.pivot + 1; i < p.rings.length; i++) {
      lines.push({ p, r: p.rings[i - 1] }, { p, r: p.rings[i] })
    }
  }
  const flex = new BufferGeometry(),
    pivots = new BufferGeometry()
  for (const [geo, n] of [
    [flex, lines.length],
    [pivots, dots.length],
  ]) {
    geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3))
    geo.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3))
  }
  const limbs = new LineSegments(
    flex,
    new LineBasicMaterial({ ...common, vertexColors: true, opacity: 0.96 }),
  )
  const pins = new Points(
    pivots,
    new PointsMaterial({ ...common, vertexColors: true, size: 5, sizeAttenuation: false }),
  )
  group.add(limbs, pins)
  for (const [i, child] of group.children.entries()) {
    child.renderOrder = 10 + i
    child.frustumCulled = false
  }
  const still = new Color(0x43f4d0),
    moving = new Color(0xfff5a2),
    tint = new Color()
  const pos = new Vector3()
  function update() {
    for (const [geo, data] of [
      [flex, lines],
      [pivots, dots],
    ]) {
      for (let i = 0; i < data.length; i++) {
        const { p, r } = data[i]
        transform(graph.joints[r.joint], r.pos, pos)
        tint.copy(still).lerp(moving, Math.min(1, p.turn.length() / Math.max(0.001, p.limit * 0.68)))
        geo.attributes.position.setXYZ(i, pos.x, pos.y, pos.z)
        geo.attributes.color.setXYZ(i, tint.r, tint.g, tint.b)
      }
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true
    }
  }
  update()
  return {
    group,
    update,
    dispose() {
      group.removeFromParent()
      for (const child of group.children) {
        child.geometry.dispose()
        child.material.dispose()
      }
      group.clear()
    },
  }
}
