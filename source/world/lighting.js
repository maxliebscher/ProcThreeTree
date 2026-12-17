import * as T from 'three'
import {localShadowLayer} from '../range/live-shadows.js'
const V = T.Vector3
const modes = {
  morning: {
    ray: [0.67, 0.72, -0.86],
    power: 6.75,
    key: 0xffddaa,
    fill: 1.53,
    env: 0.28,
    fog: 0xb1bfc5,
    density: 0.0135,
    sky: 0x709ecb,
    mist: 0.51,
  },
  noon: {
    ray: [-0.22, 1, 0.79],
    power: 5.1,
    key: 0xffecd6,
    fill: 1.77,
    env: 0.38,
    fog: 0xadbfc9,
    density: 0.014,
    sky: 0x7ca4c7,
    mist: 0.22,
  },
  soft: {
    ray: [-0.35, 0.95, 0.72],
    power: 1.16,
    key: 0xf9f6ec,
    fill: 2.39,
    env: 0.72,
    fog: 0xbacacc,
    density: 0.027,
    sky: 0xa5bac9,
    mist: 0.085,
  },
  amber: {
    ray: [0.18, 0.35, 0.92],
    power: 5.25,
    key: 0xffc389,
    fill: 1.56,
    env: 0.29,
    fog: 0xc2b59b,
    density: 0.018,
    sky: 0x91a6b8,
    mist: 0.68,
  },
}
// A stationary second footprint for surrounding trees. Rendering coarse
// occlusion is independent of the viewer, so the shadow of a tree just
// behind the camera survives frustum culling. The hero remains fully dynamic.
export function canopyShadow(renderer, scene, quality) {
  const size = quality === 'balanced' ? 2048 : 3072
  const rt = new T.WebGLRenderTarget(size, size, {
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
    generateMipmaps: false,
  })
  rt.depthTexture = new T.DepthTexture(size, size, T.UnsignedIntType)
  rt.depthTexture.minFilter = T.LinearFilter
  rt.depthTexture.magFilter = T.LinearFilter
  rt.depthTexture.compareFunction = T.LessEqualCompare
  const volume = new T.Scene(),
    eye = new T.OrthographicCamera(-99, 99, 99, -99, 0.1, 322)
  const tex = { value: rt.depthTexture },
    shadowMatrix = { value: new T.Matrix4() },
    amount = { value: 1 }
  const bias = new T.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
  const touched = new WeakSet()
  function bind(root) {
    root.traverse((o) => {
      const m = o.material
      if (
        !m ||
        !(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial) ||
        touched.has(m)
      )
        return
      const key = m.customProgramCacheKey(),
        before = m.onBeforeCompile
      m.customProgramCacheKey = () => key + '-grove-dapple'
      m.onBeforeCompile = function (s, r) {
        before.call(this, s, r)
        Object.assign(s.uniforms, { roofMatrix: shadowMatrix, roofTex: tex, roofAmount: amount })
        s.vertexShader =
          'uniform mat4 roofMatrix; varying vec3 vRays;\n' +
          s.vertexShader.replace(
            '#include <worldpos_vertex>',
            `
         #include <worldpos_vertex>
         vec4 worldGrove=vec4(transformed,1.);
         #ifdef USE_INSTANCING
           worldGrove=instanceMatrix*worldGrove;
         #endif
         vRays=(roofMatrix*modelMatrix*worldGrove).xyz;
       `,
          )
        s.fragmentShader =
          `uniform highp sampler2DShadow roofTex;
       uniform float roofAmount;
       varying vec3 vRays;
       float canopySun(vec3 p){
         vec2 edge=abs(p.xy-.5);
         float w=roofAmount*(1.-smoothstep(.461,.493,max(edge.x,edge.y)));
         // Distant leaf groups cast softer and less opaque shadows as a group.
         vec2 h=vec2(1.13/${size}.0, .48/${size}.0);
         float f=texture(roofTex,p-vec3(h.xy,.00022));
         f+=texture(roofTex,p+vec3(h.xy,-.00022));
         f+=texture(roofTex,p+vec3(-h.y,h.x,-.00022));
         f+=texture(roofTex,p+vec3(h.y,-h.x,-.00022));
         return mix(1.,.19+.2025*f,w);
       }\n` +
          s.fragmentShader
            .replace('#include <lights_fragment_begin>', T.ShaderChunk.lights_fragment_begin)
            .replace(
              'getDirectionalLightInfo( directionalLight, directLight );',
              'getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color*=canopySun(vRays);',
            )
      }
      m.needsUpdate = true
      touched.add(m)
    })
  }
  function bake(casters, ray) {
    if (!casters) return
    volume.clear()
    volume.add(casters)
    const target = new V(0, 4, 18)
    eye.position.copy(target).addScaledVector(ray, 155)
    eye.lookAt(target)
    eye.updateMatrixWorld()
    shadowMatrix.value.copy(bias).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse)
    const last = renderer.getRenderTarget()
    renderer.setRenderTarget(rt)
    renderer.clear()
    renderer.render(volume, eye)
    renderer.setRenderTarget(last)
  }
  return {
    target: rt,
    matrix: shadowMatrix,
    texture: tex,
    amount,
    bind,
    bake,
    dispose() {
      rt.dispose()
      volume.clear()
    },
  }
}
export function lighting(renderer, scene, assets, quality) {
  const sun = new T.DirectionalLight(),
    fill = new T.HemisphereLight(0xf3f9ff, 0xa6946c, 1.52)
  sun.castShadow = true
  const N = quality === 'balanced' ? 2048 : 3072
  sun.shadow.mapSize.set(N, N)
  Object.assign(sun.shadow.camera, { left: -8.8, right: 8.8, top: 8.8, bottom: -8.8, near: 0.25, far: 48 })
  sun.shadow.camera.updateProjectionMatrix()
  if(quality==='specimen')sun.shadow.camera.layers.enable(localShadowLayer)
  sun.shadow.bias = -0.000115
  sun.shadow.normalBias = (1.38 * 17.6) / N
  sun.shadow.radius = 1.58
  sun.target.position.set(0.03, 3.8, 0.09)
  scene.add(fill, sun, sun.target)
  scene.environment = assets.hdr
  scene.fog = new T.FogExp2(0x9cadb1, 0.024)
  const roof = canopyShadow(renderer, scene, quality)
  const sky = new T.Mesh(
    new T.SphereGeometry(154, 36, 22),
    new T.ShaderMaterial({
      uniforms: {
        rise: { value: new T.Color() },
        zenith: { value: new T.Color() },
        horizon: { value: new T.Color() },
        beam: { value: new V() },
        power: { value: 1 },
      },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 viewRay;
   void main(){
     viewRay=position;
     vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
     gl_Position=clip.xyww;
   }`,
      fragmentShader: `varying vec3 viewRay;
    uniform vec3 rise,zenith,horizon,beam;
    uniform float power;
    void main(){
      vec3 d=normalize(viewRay);
      float y=clamp(d.y,0.,1.);
      float g=max(0.,dot(d,beam));
      vec3 sky=mix(horizon,zenith,pow(y,.48));
      float a=pow(g,4.)*.29+pow(g,21.)*.31+pow(g,78.)*.79+pow(g,1290.)*4.6;
      sky+=rise*power*a;
      gl_FragColor=vec4(sky,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
    }),
  )
  sky.name = 'Canopy light'
  sky.frustumCulled = false
  sky.renderOrder = 90
  sky.material.fog = false
  scene.add(sky)
  const mode = { name: 'morning', ray: new V(), strength: 0, mist: 0 }
  let contents
  function illuminant(name, forest = contents) {
    if (!modes[name]) throw Error('Unknown light')
    contents = forest
    const cfg = modes[name]
    lastA=Infinity
    mode.name = name
    mode.ray.fromArray(cfg.ray).normalize()
    mode.strength = cfg.mist
    sun.position.copy(mode.ray).multiplyScalar(23).add(sun.target.position)
    sun.color.setHex(cfg.key)
    sun.intensity = cfg.power
    sun.shadow.intensity = name === 'soft' ? 0.56 : 0.985
    sun.shadow.radius = name === 'soft' ? 3.45 : 1.55
    fill.intensity = cfg.fill
    scene.fog.color.setHex(cfg.fog)
    scene.fog.density = cfg.density
    scene.environmentIntensity = cfg.env
    scene.environmentRotation.y = Math.atan2(cfg.ray[0], cfg.ray[2]) + 0.73
    const u = sky.material.uniforms
    u.zenith.value.setHex(cfg.sky).multiplyScalar(1.02)
    u.horizon.value.setHex(cfg.fog).multiplyScalar(name === 'soft' ? 1.64 : 1.53)
    u.beam.value.copy(mode.ray)
    u.rise.value.copy(sun.color)
    u.power.value = cfg.mist * 2.35
    sun.shadow.needsUpdate = true
    roof.bake(forest?.casters, mode.ray)
  }
  const point=new V(),right=new V(),vertical=new V(),up=new V(0,1,0)
  const texel=17.6/N
  let lastA=Infinity,lastB=Infinity,lastC=Infinity
  const mist = { morning: 0.062, noon: 0.026, soft: 0.104, amber: 0.058 }
  const clearFill = fill.color.clone(), coolFill = new T.Color(0xbfd9f5)
  // The key direction stays fixed for each sky. Crossing a patch of cloud
  // changes illumination without baking the distant canopy shadows again.
  function weatherAt(layout, p, enabled) {
    const cfg = modes[mode.name]
    const { hollow, ridge, edge, spur, weight } = layout.relief(p.x, p.z)
    const damp = enabled ? hollow * weight : 0
    const sunlit = enabled ? Math.max(edge, 0.62 * spur, 0.7 * ridge) * weight : 0
    const cloudy = mode.name === 'soft'
    mode.mist = enabled ? mist[mode.name] : 0
    mode.strength = cfg.mist * (1 + 0.74 * sunlit - 0.48 * damp)
    sun.intensity = cfg.power * (1 + (cloudy ? 0.09 : 0.23) * sunlit - 0.62 * damp)
    fill.color.lerpColors(clearFill, coolFill, 0.86 * damp)
    fill.intensity = cfg.fill * (1 + 0.12 * sunlit + 0.18 * damp)
    scene.environmentIntensity = cfg.env * (1 + 0.23 * sunlit + 0.3 * damp)
    scene.fog.density = cfg.density * (1 + 0.72 * damp - 0.16 * sunlit)
    sky.material.uniforms.power.value = mode.strength * 2.35
  }
  function follow(camera,layout,weather){
    const p=camera.position
    if (layout.relief) weatherAt(layout, p, weather)
    point.set(p.x,layout.surface(p.x,p.z)+3.6,p.z)
    // Snap only in light space. Moving along the light direction changes
    // depth, but not the texel footprint, so update that part less often.
    right.crossVectors(up,mode.ray).normalize()
    vertical.crossVectors(mode.ray,right)
    const a=texel*Math.round(point.dot(right)/texel),b=texel*Math.round(point.dot(vertical)/texel)
    const c=Math.round(point.dot(mode.ray)/2)*2
    if(lastA===a && lastB===b && lastC===c)return false
    lastA=a;lastB=b;lastC=c
    sun.target.position.copy(right).multiplyScalar(a).addScaledVector(vertical,b).addScaledVector(mode.ray,c)
    sun.position.copy(mode.ray).multiplyScalar(23).add(sun.target.position)
    sun.shadow.needsUpdate=true
    return true
  }
  return {
    follow,
    sun,
    fill,
    roof,
    mode,
    illuminant,
    dispose() {
      sun.shadow.dispose()
      roof.dispose()
      sky.geometry.dispose()
      sky.material.dispose()
    },
  }
}
