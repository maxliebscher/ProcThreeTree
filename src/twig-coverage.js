import { Vector4 } from 'three'

// Reconstruct a strip's centre and tangent in view space. Cover one
// extra sample at each edge, then integrate the visible width over the
// pixel. Keep shadow geometry, exports and single-sample passes exact.
const expand = /* glsl */ `
  #include <project_vertex>
  tgLine = vec2(0., -1.);
  #ifndef USE_SKINNING
  if (tgViewport.w > 0. && abs(twigEdge.w) > .5 && gl_Position.w > .001) {
    mat3 basis = mat3(modelViewMatrix);
    #ifdef USE_INSTANCING
      basis = basis * mat3(instanceMatrix);
    #endif
    vec3 delta = basis * twigEdge.xyz;
    vec3 axis = basis * cross(normal, twigEdge.xyz) * twigEdge.w;
    vec4 centre = projectionMatrix * (mvPosition - vec4(delta, 0.));
    vec2 slope = isOrthographic ? vec2(0.) : mvPosition.xy / mvPosition.z;
    vec2 t = axis.xy - slope * axis.z;
    if (length(t) > .000001 && centre.w > .001) {
      vec2 side = normalize(vec2(-t.y, t.x));
      float scale = .5 * tgViewport.w * projectionMatrix[1][1] / centre.w;
      // A round twig retains its radius when the supporting strip
      // turns edge-on. Undo the strip's foreshortening compensation.
      float w = length(delta) * 0.66 * scale;
      // Recover coverage lost when the sample mask rounds very thin tips to zero.
      w *= 1. + .24 / (1. + 5. * w);
      float edge = twigEdge.w * (w + .8);
      gl_Position.xy = centre.xy + side * edge * (2. * centre.w / tgViewport.zw);
      gl_Position.w = centre.w;
      gl_Position.z = centre.z;
      tgLine = vec2(edge, w);
    }
  }
  #endif
`

export function twigCoverage(shader, renderer) {
  const size = new Vector4()
  shader.uniforms.tgViewport = {
    get value() {
      const samples = renderer.getRenderTarget()?.samples ?? renderer.capabilities.samples
      return samples > 1 ? renderer.getCurrentViewport(size) : size.set(0, 0, 0, 0)
    },
  }
  shader.vertexShader =
    'attribute vec4 twigEdge; uniform vec4 tgViewport; varying vec2 tgLine;\n' +
    shader.vertexShader.replace('#include <project_vertex>', expand)
  shader.fragmentShader =
    'varying vec2 tgLine;\n' +
    shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
    #include <opaque_fragment>
    if(tgLine.y>=0.)
      gl_FragColor.a *= clamp(min(2. * tgLine.y, .5 + tgLine.y - abs(tgLine.x)), 0., 1.);
  `,
    )
}
