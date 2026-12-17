import { Vector2, MathUtils } from 'three'

// Resolve competition once in the planting pass. Only the upper crown
// yields to taller neighbours. Every level sees the same displacement in
// tree-local metres, while walkable stems and branch contact stay fixed.
export function lightGaps(trees, stand) {
  const { min, max, cos, sin, hypot } = Math
  for (const tree of trees) {
    const tall = stand[tree.type].recipe.height
    const radius = tree.radius
    let x = 0.16,
      z = -0.23,
      weight = 0
    for (const other of trees) {
      if (tree === other) continue
      const dx = tree.x - other.x,
        dz = tree.z - other.z
      const sum = radius + other.radius,
        dist2 = dx * dx + dz * dz
      if (dist2 > 0.96 * sum * sum || dist2 < 0.001) continue
      const distance = Math.sqrt(dist2)
      const overlap = 1 - distance / sum
      const press = overlap * overlap * MathUtils.smoothstep(other.top / tree.top, 0.47, 1.26)
      x += (dx / distance) * press
      z += (dz / distance) * press
      weight += press
    }
    const magnitude = hypot(x, z)
    const stretch = tall * [0.057, 0.069, 0.023, 0.078][tree.type]
    const f =
      (stretch / (max(0.51, magnitude) * max(1, 0.54 * weight))) *
      MathUtils.smoothstep(tree.top, 3.8, 7.42) *
      min(1.05, tree.h / tree.w)
    const c = cos(tree.angle),
      s = sin(tree.angle)
    tree.gap = new Vector2(Math.fround((c * x - s * z) * f), Math.fround((s * x + c * z) * f))
  }
}

export function followGap(mat, height, source, vector) {
  if (!mat) return
  const old = mat.onBeforeCompile,
    key = mat.customProgramCacheKey()
  mat.customProgramCacheKey = () => key + '-crown-gap-' + source
  mat.onBeforeCompile = function (shader, renderer) {
    old.call(this, shader, renderer)
    let body = shader.vertexShader
    if (source === 'batch') {
      if (!body.includes('attribute vec2 standLevel;')) throw Error('Missing stand weights')
      body = body.replace('attribute vec2 standLevel;', 'attribute vec4 standLevel;')
    } else if (source === 'uniform') shader.uniforms.gapOffset = vector
    const read = source === 'batch' ? 'standLevel.zw' : 'gapOffset'
    const decl =
      source === 'batch' ? '' : source === 'shadow' ? 'attribute vec2 gapOffset;' : 'uniform vec2 gapOffset;'
    shader.uniforms.gapSpan = { value: Math.max(height * 0.84 - 3.85, 1.68) }
    const range = 'gapSpan'
    body = decl + '\nuniform float gapSpan;\n' + body
    // dP/dy keeps the wood normals consistent across the bend. The
    // transform takes place after morphing, in the same space as wind.
    if (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial) {
      body = body.replace(
        '#include <defaultnormal_vertex>',
        `
        float gapN=clamp((position.y-3.85)/${range},0.,1.);
        objectNormal.y-=dot(objectNormal.xz,${read})*(6./${range})*gapN*(1.-gapN);
        #include <defaultnormal_vertex>`,
      )
    }
    if (!body.includes('#include <project_vertex>')) throw Error('Missing crown projection')
    shader.vertexShader = body.replace(
      '#include <project_vertex>',
      `
      float gapT=clamp((transformed.y-3.85)/${range},0.,1.);
      transformed.xz+=${read}*gapT*gapT*(3.-2.*gapT);
      #include <project_vertex>`,
    )
  }
}
