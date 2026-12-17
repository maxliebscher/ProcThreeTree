import { Vector4 } from 'three'

// Grass and branches read the same swept actors. No additional readback or
// contact texture. All grass patches using a material share one uniform set.
function install(material, uniforms, { rootAttribute, height, clearance }) {
  const prior = material.onBeforeCompile,
    oldKey = material.customProgramCacheKey
  const key = oldKey.call(material)
  const base = rootAttribute || `position - vec3(0., uv.y * ${height.toFixed(5)}, 0.)`
  material.customProgramCacheKey = () => key + '-grove-grass-v1-' + base + '-' + clearance
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    const declare =
      rootAttribute &&
      !new RegExp('(?:attribute|in)\\s+vec3\\s+' + rootAttribute + '\\b').test(shader.vertexShader)
    const setup = `
      vec2 grovePush = vec2(0.);
      vec3 groveFoot = ${base};
      float groveAngle = 0.;
      vec2 groveCS = vec2(1.,0.);
      if (groveWalkerCount > 0 && uv.y > 0.) {
        for (int j=0;j<4;j++) {
          if (j>=groveWalkerCount) break;
          vec4 head = groveWalker[j], trail = groveTrail[j];
          vec3 rel = groveFoot - head.xyz;
          if (max(abs(rel.x),abs(rel.z)) > head.w + .8) continue;
          float k = clamp(dot(rel.xz,trail.xz) / max(.00001,dot(trail.xz,trail.xz)),0.,1.);
          vec3 gap = rel - k * trail.xyz;
          float d2 = dot(gap.xz,gap.xz);
          if (d2 >= head.w*head.w || abs(gap.y)>.48) continue;
          float influence = (1.-smoothstep(.012,1.,d2/(head.w*head.w))) * (1.-smoothstep(.07,.48,abs(gap.y)));
          float pressure = influence * (1.-.56*k) * trail.w;
          if (pressure>groveAngle) {
            vec2 tangent = -trail.xz * inversesqrt(dot(trail.xz,trail.xz)+.0025);
            vec2 dir = gap.xz/head.w + .68*tangent;
            grovePush = dot(dir,dir)>.0001 ? normalize(dir) : vec2(.8,.6);
            groveAngle = pressure;
          }
        }
        if (groveAngle>0.) {
          groveAngle *= 1.21 * uv.y * (1.45-.45*uv.y);
          groveCS = vec2(cos(groveAngle),sin(groveAngle));
        }
      }
    `
    // The local forward/up rotation composes with the existing breeze.
    // Clamp only the downward component. Keep the two-dimensional arc
    // length when the tip grazes the ground at a steep angle.
    const project = `
      if (groveAngle>0.) {
        vec3 lever = transformed - groveFoot;
        float along = dot(lever.xz,grovePush);
        float forward = along*groveCS.x + lever.y*groveCS.y;
        float rise = lever.y*groveCS.x - along*groveCS.y;
        float stop = min(lever.y,${clearance.toFixed(5)});
        if (rise<stop) {
          rise = stop;
          forward = sqrt(max(0.,along*along + lever.y*lever.y - stop*stop));
        }
        transformed.xz += grovePush*(forward-along);
        transformed.y = groveFoot.y + rise;
      }
      #include <project_vertex>`
    const normal = `#include <beginnormal_vertex>
      if (groveAngle>0.) {
        float along = dot(objectNormal.xz,grovePush);
        objectNormal.xz += grovePush*(along*(groveCS.x-1.) + objectNormal.y*groveCS.y);
        objectNormal.y = objectNormal.y*groveCS.x - along*groveCS.y;
      }`
    if (!shader.vertexShader.includes('#include <project_vertex>'))
      throw Error('Grass response requires a Three.js projection chunk.')
    shader.vertexShader =
      (declare ? `attribute vec3 ${rootAttribute};\n` : '') +
      'uniform int groveWalkerCount; uniform vec4 groveWalker[4], groveTrail[4];\n' +
      shader.vertexShader
        .replace(/void\s+main\s*\(\s*\)\s*\{/, '$&' + setup)
        .replace('#include <beginnormal_vertex>', normal)
        .replace('#include <project_vertex>', project)
  }
  material.needsUpdate = true
  return () => {
    material.onBeforeCompile = prior
    material.customProgramCacheKey = oldKey
    material.needsUpdate = true
  }
}

export function grassResponse(controller) {
  const head = Array.from({ length: 4 }, () => new Vector4())
  const trail = Array.from({ length: 4 }, () => new Vector4())
  const uniforms = {
    groveWalkerCount: { value: 0 },
    groveWalker: { value: head },
    groveTrail: { value: trail },
  }
  const patches = new Map(),
    materials = new Map()
  const slots = Array.from({ length: 4 }, () => ({ id: null, gain: 0, sample: {}, fresh: false }))
  const arrivals = Array.from({ length: 4 }, () => ({}))
  function bindGrass(mesh, { rootAttribute = null, height = 0.25, clearance = 0.013 } = {}) {
    if (patches.has(mesh)) return patches.get(mesh)
    const attributes = mesh.geometry.attributes
    if (
      !attributes.uv ||
      !(height > 0) ||
      !Number.isFinite(height) ||
      !Number.isFinite(clearance) ||
      clearance < 0
    )
      throw RangeError('Grass response needs blade coordinates and valid dimensions.')
    if (
      rootAttribute &&
      (!/^[a-zA-Z_]\w*$/.test(rootAttribute) ||
        attributes[rootAttribute]?.itemSize !== 3 ||
        (!attributes[rootAttribute].isInstancedBufferAttribute && attributes[rootAttribute].count !== attributes.position.count))
    )
      throw RangeError('Supply one vec3 root per blade vertex.')
    const list = [mesh.material, mesh.customDepthMaterial, mesh.customDistanceMaterial].filter(Boolean)
    const signature = [rootAttribute, height, clearance].join('|')
    for (const mat of list) {
      if (materials.has(mat) && materials.get(mat).signature !== signature)
        throw Error('Patches using the same grass material must share a root format.')
    }
    for (const mat of list) {
      if (!materials.has(mat))
        materials.set(mat, {
          count: 0,
          signature,
          uninstall: install(mat, uniforms, { rootAttribute, height, clearance }),
        })
      materials.get(mat).count++
    }
    const release = () => {
      if (!patches.delete(mesh)) return
      for (const mat of list) {
        const record = materials.get(mat)
        if (--record.count === 0) {
          record.uninstall()
          materials.delete(mat)
        }
      }
      if (!patches.size) reset()
    }
    patches.set(mesh, release)
    return release
  }
  function update(seconds) {
    if (!patches.size) return false
    const dt = Math.min(0.1, seconds)
    for (const s of slots) s.fresh = false
    // Reserve survivors first. A new lower-sorted ID cannot displace
    // another actor's tail when all four slots were previously occupied.
    for (let i = 0; i < controller.count; i++) {
      const a = controller.sample(i, arrivals[i])
      const prior = slots.find((it) => it.id === a.id)
      if (prior) prior.fresh = true
    }
    let moving = false
    for (let i = 0; i < controller.count; i++) {
      const sample = arrivals[i]
      let s = slots.find((it) => it.id === sample.id)
      if (!s) {
        // Preserve the tail of a released actor while capacity permits.
        s = slots.find((it) => it.id === null)
        if (!s) {
          for (const item of slots) {
            if (!item.fresh && (!s || item.gain < s.gain)) s = item
          }
        }
        s.gain = 0
        s.id = sample.id
      }
      s.fresh = true
      Object.assign(s.sample, sample)
    }
    let count = 0
    for (const s of slots) {
      if (s.id === null) continue
      if (s.fresh) {
        s.gain = 1 - (1 - s.gain) * Math.exp(-dt / 0.04)
        if (s.gain > 0.998) s.gain = 1
      } else {
        s.gain *= Math.exp(-dt / 0.102)
        if (s.gain < 0.008) {
          s.id = null
          s.gain = 0
          continue
        }
      }
      const a = s.sample,
        dx = a.fromX - a.x,
        dy = a.fromY - a.y,
        dz = a.fromZ - a.z
      if (!s.fresh || s.gain < 1 || dx * dx + dy * dy + dz * dz > 0.000001) moving = true
      head[count].set(a.x, a.y, a.z, a.radius + 0.085)
      trail[count].set(dx, dy, dz, s.gain)
      count++
    }
    uniforms.groveWalkerCount.value = count
    return moving
  }
  function reset() {
    for (const s of slots) {
      s.id = null
      s.gain = 0
    }
    uniforms.groveWalkerCount.value = 0
  }
  function dispose() {
    for (const release of [...patches.values()]) release()
  }
  return {
    bindGrass,
    update,
    reset,
    dispose,
    get count() {
      return uniforms.groveWalkerCount.value
    },
  }
}
