import {
  Fn,
  If,
  abs,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cross,
  length,
  max,
  min,
  modelViewMatrix,
  modelViewProjection,
  normalGeometry,
  referenceAttribute,
  varyingProperty,
  vec2,
  vec4,
  viewportSize,
} from 'three/tsl'

// The WebGPU version of twig-coverage.js. Work in clip space so this
// follows the regular vertex transform including wind and instancing.
export function twigCoverageNode(material) {
  const line = varyingProperty('vec2', 'tgLine')
  material.alphaToCoverage = true
  material.vertexNode = Fn((builder) => {
    const clip = modelViewProjection.toVar()
    line.assign(vec2(0, -1))
    if (
      builder.renderer.currentSamples <= 1 ||
      !builder.geometry.hasAttribute('twigEdge') ||
      builder.object.isSkinnedMesh
    )
      return clip
    const edge = attribute('twigEdge', 'vec4')
    const matrix = builder.object.isInstancedMesh
      ? modelViewMatrix.mul(referenceAttribute('instanceMatrix', 'mat4'))
      : modelViewMatrix
    If(abs(edge.w).greaterThan(0.5).and(clip.w.greaterThan(0.001)), () => {
      const basis = cameraProjectionMatrix.mul(matrix)
      const delta = basis.mul(vec4(edge.xyz, 0))
      const axis = basis.mul(vec4(cross(normalGeometry, edge.xyz).mul(edge.w), 0))
      const centre = clip.sub(delta).toVar()
      const projected = centre.xy.div(max(centre.w, 0.001))
      const t = axis.xy.sub(projected.mul(axis.w)).mul(viewportSize).toVar()
      If(length(t).greaterThan(0.000001).and(centre.w.greaterThan(0.001)), () => {
        const side = vec2(t.y.negate(), t.x).div(length(t))
        const radius = length(matrix.mul(vec4(edge.xyz, 0)).xyz)
        const w = radius
          .mul(cameraProjectionMatrix[1][1])
          .mul(viewportSize.y)
          .mul(0.33)
          .div(centre.w)
          .toVar()
        w.mulAssign(w.mul(5).add(1).reciprocal().mul(0.24).add(1))
        const extent = w.add(0.8).mul(edge.w)
        clip.assign(
          vec4(centre.xy.add(side.mul(extent).mul(2).mul(centre.w).div(viewportSize)), centre.zw),
        )
        line.assign(vec2(extent, w))
      })
    })
    return clip
  })()
  material.opacityNode = line.y
    .lessThan(0)
    .select(1, clamp(min(line.y.mul(2), line.y.add(0.5).sub(abs(line.x))), 0, 1))
}
