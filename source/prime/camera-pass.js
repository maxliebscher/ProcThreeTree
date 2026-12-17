import * as T from 'three'

// One linear HDR render and its resolved depth. The last pass owns output
// encoding and tone mapping. The HTML controls are composited by the browser.
const fragment = /* glsl */ `
uniform sampler2D cameraImage,eyeDepth;
uniform vec2 pixel;
uniform float zNear,zFar,focus,stop,lensDebug,haze;
uniform vec3 airTint;
varying vec2 coord;
float zAt(vec2 uv) {
  float d=texture2D(eyeDepth,uv).r;
  return zNear*zFar/max(zNear,zFar-(zFar-zNear)*d);
}
float radius(float z) {
  // A finite circle of confusion around the selected plane. Preserve a
  // broad in-focus range when framing a whole tree.
  float q=abs(1.-focus/max(z,.05))*stop;
  return clamp(q-.48,0.,6.15);
}
vec3 fogged(vec3 rgb,float z) {
  float behind=max(0.,z-focus);
  float veil=(1.-exp(-.073*behind))*haze;
  return mix(rgb,airTint,veil);
}
void main() {
  float depth=zAt(coord);
  float coc=radius(depth);
  vec3 center=texture2D(cameraImage,coord).rgb;
  vec3 color=fogged(center,depth);
  if (coc>.39) {
    // Reject foreground taps at a background sample to avoid a dark
    // outline around fine leaf edges. No frame history or temporal noise.
    vec3 sum=color;
    float total=1.;
    vec2 offset=vec2(1.,0.);
    const mat2 rotor=mat2(-.73737,.67549,-.67549,-.73737);
    for (int j=0;j<16;j++) {
      offset=rotor*offset;
      vec2 uv=coord+pixel*offset*sqrt((float(j)+.5)/16.)*coc;
      float z=zAt(uv);
      float weight=.12+.88*smoothstep(.72,.963,z/depth);
      weight*=.23+.77*smoothstep(.07,.77,radius(z)/max(.4,coc));
      vec3 rgb=texture2D(cameraImage,uv).rgb;
      sum+=fogged(rgb,z)*weight;
      total+=weight;
    }
    color=mix(color,sum/total,smoothstep(.38,1.3,coc));
  }
  vec2 edge=coord-.5;
  color*=1.-.137*smoothstep(.07,.43,dot(edge,edge));
  if(lensDebug>1.5) color=vec3(coc/6.15);
  else if(lensDebug>.5)color=vec3(1.-exp(-depth*.065));
  gl_FragColor=vec4(color,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`
export function cameraPass(renderer) {
  if (!renderer.extensions.has('EXT_color_buffer_float')) return null
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const target = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthBuffer: true,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  })
  target.texture.name = 'Heartwood HDR'
  target.depthTexture.name = 'Heartwood depth'
  const tunables = {
    cameraImage: { value: target.texture },
    eyeDepth: { value: target.depthTexture },
    zNear: { value: 0.02 },
    zFar: { value: 190 },
    pixel: { value: new T.Vector2() },
    focus: { value: 1 },
    stop: { value: 4 },
    haze: { value: 0.36 },
    airTint: { value: new T.Color(0x69746a) },
    lensDebug: { value: 0 },
  }
  const m = new T.ShaderMaterial({
    uniforms: tunables,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: fragment,
  })
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), m)
  plane.frustumCulled = false
  scene.add(plane)
  function resize(w, h) {
    target.setSize(w, h)
    tunables.pixel.value.set(1 / w, 1 / h)
  }
  function draw(world, eye, focus, mode) {
    tunables.focus.value = focus
    tunables.stop.value = (2.33 + 3.46 / (1 + focus * 0.39)) * Math.min(1.52, target.height / 900)
    tunables.zNear.value = eye.near
    tunables.zFar.value = eye.far
    tunables.haze.value = mode === 'dawn' ? 0.245 : 0.167
    tunables.airTint.value.set(mode === 'dawn' ? 0x928263 : mode === 'diffuse' ? 0x778686 : 0x697563)
    renderer.setRenderTarget(target)
    renderer.render(world, eye)
    renderer.setRenderTarget(null)
    renderer.render(scene, camera)
  }
  return {
    draw,
    resize,
    target,
    tunables,
    dispose() {
      target.dispose()
      plane.geometry.dispose()
      m.dispose()
    },
  }
}
