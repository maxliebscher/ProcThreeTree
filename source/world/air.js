import * as T from 'three'
import { basin } from './layout.js'
import { gameVibrance } from './grade.js'
const vertexShader = `
varying vec2 vUV;
void main(){
 vUV=position.xy*.5+.5;
 gl_Position=vec4(position.xy,0.,1.);
}`
const depth = `
uniform sampler2D sceneZ;
uniform vec2 clipPlanes;
varying vec2 vUV;
float depthAt(vec2 uv) {
 float d=textureLod(sceneZ,uv,0.).r;
 return clipPlanes.x*clipPlanes.y/(clipPlanes.y+d*(clipPlanes.x-clipPlanes.y));
}`
// Integrate real visibility along each view ray. Both maps use stationary
// world footprints. Samples resolve against the first opaque surface.
const volumePass =
  depth +
  `
uniform highp sampler2DShadow canopy,hero;
uniform mat4 roofVP,heroVP,viewToWorld,clipToEye;
uniform vec3 sunDirection;
uniform float canopyPower;
#ifdef RIDGE_WALK
uniform mat4 worldToMist;
// Integrate a quadratic density profile through the low mist. Clip the
// segment at the visible surface so a nearby branch stays crisp.
float column(vec3 origin,vec3 ray,float distanceToSurface){
 vec3 o=(worldToMist*vec4(origin,1.)).xyz;
 vec3 v=mat3(worldToMist)*ray;
 float a=dot(v,v),t=-dot(o,v)/a;
 vec3 nearest=o+t*v;
 float h2=max(0.,(1.-dot(nearest,nearest))/a);
 float h=sqrt(h2);
 vec2 s=clamp(vec2(-t,distanceToSurface-t),-h,h);
 vec2 integrated=a*s*(h2-s*s/3.);
 return max(0.,integrated.y-integrated.x);
}
#endif
float obscurity(vec3 p){
 return 1.-smoothstep(.451,.494,max(abs(p.x-.5),abs(p.y-.5)));
}
void main(){
 vec4 eye=clipToEye*vec4(vUV*2.-1.,1.,1.);
 vec3 ray=mat3(viewToWorld)*normalize(eye.xyz);
 float z=depthAt(vUV);
 float d=min(z*length(eye.xyz)/abs(eye.z),73.);
 vec3 origin=viewToWorld[3].xyz;
 vec3 a=(heroVP*vec4(origin,1.)).xyz, b=(roofVP*vec4(origin,1.)).xyz;
 vec3 da=mat3(heroVP)*ray*d,db=mat3(roofVP)*ray*d;
 float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 float lit=0., mass=0.;
 const int Count=24;
 for(int k=0;k<Count;k++){
   float t=(float(k)+jitter)*(1./float(Count));
   vec3 u=a+t*da, v=b+t*db;
   float hot=texture(hero,u);
   float distant=texture(canopy,v);
   float shadow=mix(1.,hot,obscurity(u))*mix(1.,distant,obscurity(v)*canopyPower);
   float dist=t*d;
   float h=origin.y+ray.y*dist;
   float rho=exp(-.026*dist-.128*max(h-1.,0.));
   lit+=shadow*rho;
   mass+=rho;
 }
 float bright=pow(max(0.,dot(ray,sunDirection)),6.);
 float bloom=(lit+.033*mass)*d/float(Count);
 float layer=0.;
 #ifdef RIDGE_WALK
 layer=column(origin,ray,d);
 #endif
 gl_FragColor=vec4(bloom,z,layer,bright);
}`
// A four-tap depth-aware resolve rejects background light leaking over a
// foreground twig. HDR colour stays linear up to the single presentation pass.
const outputPass =
  depth +
  `
uniform sampler2D sceneColour,lightVolume;
uniform vec3 hazeColour,keyColour;
uniform vec2 size;
uniform float strength,fogDensity,showVolume,focus,iris;
uniform vec2 pixel;
#ifdef RIDGE_WALK
uniform highp sampler3D film;
uniform float grade,mist;
#endif
// A thin-lens estimate in physical metres on a 24 mm high sensor. Gather
// only from the same side of the focal plane, to avoid bright background
// leaking into fine leaf edges. No blur during traversal.
vec3 refocus(vec3 sharp,float z){
 if(iris<.001)return sharp;
 float side=1.;
 float amount=(z-focus)/max(.18,z);
 float radius=min(3.55,max(0.,amount-.19)*iris);
 if(radius<.42)return sharp;
 float total=1.;
 vec3 colour=sharp;
 vec2 v=vec2(1.,0.);
 for(int i=0;i<18;i++){
   float extent=sqrt((float(i)+.5)/18.);
   vec2 tap=vUV+v*radius*extent*pixel;
   float sampleZ=depthAt(tap);
   float spread=side*(sampleZ-focus)/max(.18,sampleZ);
   float weight=smoothstep(.03,.23,spread);
   weight*=smoothstep(-.4,.6,(spread-.105)*iris-extent*radius);
   colour+=textureLod(sceneColour,tap,0.).rgb*weight;
   total+=weight;
   v=mat2(-.737369,.67549,-.67549,-.737369)*v;
 }
 return mix(sharp,colour/total,smoothstep(.42,1.25,radius));
}
void main(){
 vec3 rgb=texture2D(sceneColour,vUV).rgb;
 float z=depthAt(vUV);
 rgb=refocus(rgb,z);
 vec2 p=vUV*size-.5, f=fract(p);
 vec2 q=(floor(p)+.5)/size;
 float w=0.,sum=0.,forward=0.,layer=0.;
 for(int i=0;i<2;i++)for(int j=0;j<2;j++){
   vec2 offset=vec2(float(i),float(j));
   vec4 ray=texture2D(lightVolume,q+offset/size);
   vec2 k=mix(1.-f,f,offset);
   float edge=abs(z-ray.g)/max(.22,z*.16);
   float weight=k.x*k.y/(1.+edge*edge);
   sum+=weight*ray.r;
   forward+=weight*ray.a;
   layer+=weight*ray.b;
   w+=weight;
 }
 float open=sum/max(.001,w);
 float toward=forward/max(.001,w);
 float haze=1.-exp(-pow(z*fogDensity*.84,1.56));
 haze*=1.-smoothstep(122.,145.,z);
 vec3 air=keyColour*open*strength*(.0047+.021*toward);
 // The far plane is the analytic sky. Attenuate only the solid surfaces.
 rgb=mix(rgb,hazeColour*vec3(.39,.46,.54),haze);
 rgb+=air*(1.-.57*haze);
 #ifdef RIDGE_WALK
 // Preserve local contrast around nearby bark and passing leaves.
 float opticalPath=layer/max(.001,w);
 float fog=1.-exp(-mist*opticalPath*smoothstep(.35,5.4,opticalPath));
 vec3 scatter=hazeColour*vec3(.43,.50,.56)+keyColour*min(.13,open*strength*.018);
 rgb=mix(rgb,scatter,fog);
 #endif
 if(showVolume>.5)rgb=air*3.25;
 gl_FragColor=vec4(rgb,1.);
 #include <tonemapping_fragment>
 #ifdef RIDGE_WALK
 if(grade>0. && showVolume<.5){
   vec3 uvw=sqrt(clamp(gl_FragColor.rgb,0.,1.))*(31./32.)+(.5/32.);
   vec3 colour=texture(film,uvw).rgb;
   gl_FragColor.rgb=mix(gl_FragColor.rgb,colour*colour,grade);
 }
 #endif
 #include <colorspace_fragment>
}`
export function makeAtmosphere(renderer, scene, camera, light, quality, walk = false) {
  const supported =
    renderer.extensions.has('EXT_color_buffer_float') &&
    renderer.capabilities.maxSamples >= 4 &&
    quality !== 'balanced'
  const depthTex = new T.DepthTexture(2, 2, T.UnsignedIntType)
  const colour = new T.WebGLRenderTarget(2, 2, {
    type: T.HalfFloatType,
    samples: 4,
    depthTexture: depthTex,
    generateMipmaps: false,
  })
  const volume = new T.WebGLRenderTarget(2, 2, {
    type: T.HalfFloatType,
    depthBuffer: false,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  })
  const triangle = new T.BufferGeometry()
  triangle.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const present = new T.Scene(),
    eye = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2)
  const texSize = new T.Vector2()
  const common = {
    clipPlanes: { value: new T.Vector2(camera.near, camera.far) },
    sceneZ: { value: depthTex },
  }
  const lut = walk && supported ? gameVibrance() : null
  const defines = lut ? { RIDGE_WALK: 1 } : {}
  const { x, z, width, depth, skew } = basin
  const worldToMist = new T.Matrix4().set(
    1 / width, 0, skew / width, -x / width,
    0, 1 / 4.1, 0, -0.29 / 4.1,
    0, 0, 1 / depth, -z / depth,
    0, 0, 0, 1,
  )
  const rayMat = new T.ShaderMaterial({
    defines,
    vertexShader,
    fragmentShader: volumePass,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    uniforms: {
      ...common,
      worldToMist: { value: worldToMist },
      clipToEye: { value: camera.projectionMatrixInverse },
      viewToWorld: { value: camera.matrixWorld },
      heroVP: { value: light.sun.shadow.matrix },
      hero: { value: null },
      roofVP: light.roof.matrix,
      canopy: light.roof.texture,
      canopyPower: light.roof.amount,
      sunDirection: { value: light.mode.ray },
    },
  })
  const outMat = new T.ShaderMaterial({
    defines,
    vertexShader,
    fragmentShader: outputPass,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      ...common,
      film: { value: lut },
      grade: { value: 0 },
      mist: { value: 0 },
      sceneColour: { value: colour.texture },
      lightVolume: { value: volume.texture },
      hazeColour: { value: scene.fog.color },
      keyColour: { value: light.sun.color },
      size: { value: texSize },
      pixel: { value: new T.Vector2() },
      iris: { value: 0 },
      focus: { value: 0 },
      strength: { value: 0 },
      fogDensity: { value: 0 },
      showVolume: { value: 0 },
    },
  })
  const quad = new T.Mesh(triangle, rayMat)
  quad.frustumCulled = false
  present.add(quad)
  function resize(w, h) {
    if (!supported) return
    colour.setSize(w, h)
    outMat.uniforms.pixel.value.set(1 / w, 1 / h)
    texSize.set(Math.ceil(w / 3), Math.ceil(h / 3))
    volume.setSize(texSize.x, texSize.y)
  }
  function render(settings, focus = 0) {
    if (!supported || !settings.atmosphere || !['off', 'air'].includes(settings.debug)) {
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
      return
    }
    const density = scene.fog.density
    scene.fog.density = 0
    renderer.setRenderTarget(colour)
    renderer.render(scene, camera)
    scene.fog.density = density
    rayMat.uniforms.hero.value = light.sun.shadow.map.depthTexture
    quad.material = rayMat
    renderer.setRenderTarget(volume)
    renderer.render(present, eye)
    const focal = 0.012 * Math.abs(camera.projectionMatrix.elements[5])
    outMat.uniforms.focus.value = focus
    outMat.uniforms.iris.value =
      focus > 0 && settings.focus
        ? Math.min(6.7, ((colour.height / 0.048) * focal * focal) / (3.8 * Math.max(0.2, focus - focal)))
        : 0
    outMat.uniforms.strength.value = light.mode.strength
    outMat.uniforms.fogDensity.value = density
    outMat.uniforms.mist.value = light.mode.mist
    outMat.uniforms.grade.value = settings.grade ?? 0
    outMat.uniforms.showVolume.value = +(settings.debug === 'air')
    quad.material = outMat
    renderer.setRenderTarget(null)
    renderer.render(present, eye)
  }
  function dispose() {
    lut?.dispose()
    triangle.dispose()
    for (const o of [outMat, rayMat, colour, volume]) o.dispose()
  }
  return { resize, render, dispose, supported, colour, volume }
}
