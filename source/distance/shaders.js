// The colour, directional shadow and point shadow passes share both the pose
// and the fade threshold. Never change the source material or its wind state.
const passes = ['material', 'customDepthMaterial', 'customDistanceMaterial']

export function ownMaterials(mesh, source = mesh) {
  for (const pass of passes) {
    const original = source[pass]
    if (!original) continue
    const material = original.clone()
    material.onBeforeCompile = original.onBeforeCompile
    const key = original.customProgramCacheKey()
    material.customProgramCacheKey = () => key
    mesh[pass] = material
  }
}

export function freeMaterials(mesh) {
  for (const pass of passes) mesh[pass]?.dispose()
}

const decodeNormal = /* glsl */ `
attribute vec4 lodSurface;
vec3 tgDecodeNormal(vec2 oct) {
  vec3 n=vec3(oct,1.-abs(oct.x)-abs(oct.y));
  float k=clamp(-n.z,0.,1.);
  n.xy+=mix(vec2(k),vec2(-k),step(vec2(0.),n.xy));
  return normalize(n);
}
`

function applyMorph(shader, leaf, instanced, state, bridge) {
  if (!instanced) shader.uniforms.lodAmount = state.amount
  const input = instanced ? 'attribute float lodAmount;' : 'uniform float lodAmount;'
  let vs = input + '\nattribute vec4 lodDestination;\n' + shader.vertexShader
  if (!vs.includes('#include <begin_vertex>')) throw Error('Distance shaders need begin_vertex')
  if (leaf) {
    // Interpolate projected area, not length. Scaling every leaf linearly
    // makes the canopy thin out halfway through a transition.
    vs = vs
      .replace(
        /void\s+main\s*\(\s*\)\s*\{/,
        `$&
      float lodRatio=abs(lodDestination.w);
      float lodLength=sqrt(mix(1.,lodRatio*lodRatio,lodAmount));
      float lodPhase=lodAmount*(1.+lodRatio)/(1.+lodLength);`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      transformed=mix(transformed,lodDestination.xyz,lodPhase);`,
      )
      .replace('float tgTip=', 'if(lodRatio==0.) tgLeaf.w*=lodLength;\nfloat tgTip=')
    if (bridge) {
      vs =
        decodeNormal +
        vs
          .replace(
            '#include <uv_vertex>',
            `vec3 lodNormal=lodRatio==0. ? normal :
          mix(normal,tgDecodeNormal(lodSurface.zw*2.-1.),lodPhase);
        vec2 tgDistanceUV=lodRatio==0. ? uv : mix(uv,lodSurface.xy,lodPhase);
        #define uv tgDistanceUV
        #include <uv_vertex>
        #undef uv`,
          )
          .replace(
            '#include <beginnormal_vertex>',
            `#include <beginnormal_vertex>
        if(lodRatio!=0.) {
          objectNormal=lodNormal;
        }`,
          )
          .replace(
            'float tgPhase=',
            `if(lodRatio!=0.) tgLeaf.x=mix(tgLeaf.x,step(0.,lodDestination.w),lodPhase);
          float tgPhase=`,
          )
          .replace('normal*tgWave', 'lodNormal*tgWave')
    }
  } else {
    // Carry the bark UV seam and normals with a converging ring. Root pin
    // weights must change at exactly the same rate as the geometry.
    vs =
      decodeNormal +
      vs
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
      transformed=mix(transformed,lodDestination.xyz,lodAmount);`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
      objectNormal=mix(objectNormal,tgDecodeNormal(lodSurface.zw),lodAmount);`,
        )
        .replace(
          '#include <uv_vertex>',
          `
      vec2 tgDistanceUV=mix(uv,lodSurface.xy,lodAmount);
      #define uv tgDistanceUV
      #include <uv_vertex>
      #undef uv`,
        )
        .replace('tgWeight *= 1. - rootPin;', 'tgWeight *= 1. - mix(rootPin,lodDestination.w,lodAmount);')
  }
  shader.vertexShader = vs
}

function targetColour(shader, bark) {
  // Matching positions alone leaves a small colour flash on bark ridges.
  const input = bark ? 'attribute vec4 lodBark;' : 'attribute vec3 lodTint;'
  const target = bark
    ? `
    float lodRGB=lodBark.x;
    vec3 lodColor=vec3(mod(lodRGB,256.),mod(floor(lodRGB/256.),256.),floor(lodRGB/65536.))*(2./255.);
    #ifdef USE_INSTANCING_COLOR
      lodColor*=instanceColor.rgb;
    #endif
    vColor.rgb=mix(vColor.rgb,lodColor,lodAmount);`
    : 'if(lodRatio!=0.) vColor.rgb=mix(vColor.rgb,2.*lodTint,lodPhase);'
  shader.vertexShader =
    input +
    '\n' +
    shader.vertexShader
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      ${target}
    #endif`,
      )
      .replace('vJoint = joint;', 'vJoint = mix(joint,lodBark.yzw,lodAmount);')
}

function growReplacement(shader, state) {
  shader.uniforms.lodAmount = state.amount
  shader.vertexShader =
    'uniform float lodAmount; attribute vec3 lodOrigin;\n' +
    shader.vertexShader
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      transformed=mix(lodOrigin,transformed,sqrt(lodAmount));`,
      )
      .replace('float tgTip=', 'tgLeaf.w*=sqrt(lodAmount);\nfloat tgTip=')
}

function applyGate(shader, gate) {
  // Only for the unrelated close-up topology. Complementary screen samples
  // avoid a doubled silhouette. The mask is static in time, so neither the
  // camera nor a light sees a new random pattern at each animation tick.
  shader.uniforms.lodGate = gate
  shader.fragmentShader =
    'uniform float lodGate;\n' +
    shader.fragmentShader.replace(
      /void\s+main\s*\(\s*\)\s*\{/,
      `$&
    if(lodGate!=0.) {
      float lodRank=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
      if(lodGate>0. ? lodRank<lodGate : lodRank>=-lodGate) discard;
    }`,
    )
}

export function bindLevel(model, { morph, gate, instanced, bridge = false }) {
  const state = { amount: { value: 0 }, gate: { value: 0 } }
  if (!morph && !gate) return state
  for (const [i, mesh] of model.children.entries()) {
    for (const key of passes) {
      const material = mesh[key]
      if (!material) continue
      const site = mesh.geometry.hasAttribute('lodSite')
      const joint = mesh.geometry.hasAttribute('tgBendTarget')
      const color =
        key === 'material' && (mesh.geometry.hasAttribute('lodBark') || mesh.geometry.hasAttribute('lodTint'))
      const original = material.onBeforeCompile
      const id = material.customProgramCacheKey()
      material.customProgramCacheKey = () =>
        id + '|distance:' + [i, morph, gate, instanced, bridge, site, joint, color].join(',')
      material.onBeforeCompile = function (shader, renderer) {
        original.call(this, shader, renderer)
        if (i === 2 && bridge) growReplacement(shader, state)
        else if (morph) applyMorph(shader, i === 1, instanced, state, bridge)
        if (site)
          shader.vertexShader = '#define SITE_BLEND_LOD\nattribute vec4 lodSite;\n' + shader.vertexShader
        if (joint) shader.vertexShader = '#define GROVE_BLEND_JOINT\n' + shader.vertexShader
        if (color) targetColour(shader, i === 0)
        if (gate) applyGate(shader, state.gate)
      }
      material.needsUpdate = true
    }
  }
  return state
}
