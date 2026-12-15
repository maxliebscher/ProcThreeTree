// Standalone Three.js WebGL shader adapter. Also shipped in the studio ZIP.
// _WIND (normalised RGBA8) = base-to-tip weight, phase, flexibility, span in metres.
import * as T from 'three'

export function windUniforms() {
  const clock = { value: 0 },
    force = { value: 0 },
    breeze = { value: new T.Vector2(1, 0) },
    flutter = { value: 1 },
    flutterHz = { value: 0 },
    gusts = { value: 0 },
    period = { value: 0 }
  return {
    clock,
    force,
    breeze,
    flutter,
    flutterHz,
    gusts,
    period,
    update(
      seconds,
      strength = 0.5,
      {
        direction = 0,
        speed = 1,
        flutter: amount = 1,
        flutterHz: hz = 0,
        gusts: fronts = 0,
        loopSeconds = 0,
      } = {},
    ) {
      if (
        ![seconds, strength, direction, speed, amount, hz, fronts, loopSeconds].every(Number.isFinite) ||
        fronts < 0 ||
        fronts > 1 ||
        loopSeconds < 0 ||
        hz < 0 ||
        hz > 12 ||
        strength < 0 ||
        strength > 2 ||
        amount < 0 ||
        amount > 2 ||
        speed < 0 ||
        speed > 4
      )
        throw RangeError('Invalid wind settings')
      const a = (direction * Math.PI) / 180
      clock.value = seconds * speed
      period.value = loopSeconds * speed
      force.value = strength
      breeze.value.set(Math.cos(a), Math.sin(a))
      flutter.value = amount
      flutterHz.value = hz
      gusts.value = fronts
    },
  }
}

export function windShader(material, state, height, attribute = '', sway = true, pin = () => '') {
  const original = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '-treewind-' + attribute + '-' + sway + pin()
  material.onBeforeCompile = function (shader, renderer) {
    original.call(this, shader, renderer)
    Object.assign(shader.uniforms, {
      tgTime: state.clock,
      tgPeriod: state.period,
      tgStrength: state.force,
      tgGusts: state.gusts,
      tgFlutter: state.flutter,
      tgFlutterHz: state.flutterHz,
      tgBreeze: state.breeze,
      tgHeight: height,
    })
    shader.vertexShader =
      `
      uniform float tgTime,tgStrength,tgFlutter,tgHeight,tgFlutterHz;
      uniform vec2 tgBreeze;
      uniform float tgPeriod,tgGusts;
      ${pin() ? 'attribute float ' + pin() + ';' : ''}
      // A sprite loop needs whole cycles of each oscillator, including the
      // secondary flutter harmonic. Ordinary viewport wind stays continuous.
      float tgAngle(float rate){
        if(tgPeriod <= 0.)return tgTime*rate;
        float cycles=max(1.,floor(.5+tgPeriod*rate/6.28318530718));
        return fract(tgTime/tgPeriod)*6.28318530718*cycles;
      }
      ${attribute ? 'attribute vec4 ' + attribute + ';' : ''}
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      if(tgStrength>0.){
        mat4 tgMat=modelMatrix;
        #ifdef USE_INSTANCING
          tgMat=tgMat*instanceMatrix;
        #endif
        float tgOffset=dot(tgMat[3].xz,vec2(.21,.33));
        vec2 tgX=tgMat[0].xz,tgZ=tgMat[2].xz;
        float tgXL=length(tgX),tgZL=length(tgZ);
        // Invert the projected basis before applying local sway. Normalising
        // the solved vector keeps the authored amplitude under uniform scale.
        float tgDet=tgX.x*tgZ.y-tgX.y*tgZ.x;
        vec2 tgWind=tgBreeze;
        if(tgXL>1e-5 && tgZL>1e-5 && abs(tgDet)>1e-5*tgXL*tgZL){
          tgWind=normalize(vec2(dot(tgBreeze,vec2(tgZ.y,-tgZ.x)),
                                dot(tgBreeze,vec2(-tgX.y,tgX.x))))*sign(tgDet);
        }
        float tgGust=sin(tgAngle(1.72)+tgOffset+dot(position.xz,vec2(.35,.22)));
        float tgEcho=sin(tgAngle(2.45)+position.y+tgOffset);
        float tgRustle=.78+.27*tgGust;
        if(tgGusts>0.){
          // Advect both pressure waves at 5 m/s. Include the instance
          // origin so the next tree and the shadow get the same front.
          vec2 tgPoint=(tgMat*vec4(position,1.)).xz;
          float tgTravel=dot(tgPoint,tgBreeze)*.2;
          float tgAcross=dot(tgPoint,vec2(-tgBreeze.y,tgBreeze.x));
          float tgLift=clamp(position.y/max(.001,tgHeight),0.,1.);
          float tgFront=tgAngle(.98)-.98*tgTravel+.43*tgLift;
          float tgEddy=tgAngle(1.59)-1.59*tgTravel+.17*tgAcross+.51*tgLift;
          // The fine tips start moving before the load reaches the bough.
          float tgAir=.5+.5*sin(tgFront);
          float tgDrag=.5+.5*sin(tgFront-.34);
          float tgLoad=tgDrag*tgDrag*(.84+.16*sin(tgEddy));
          tgGust=mix(tgGust,1.52*tgLoad-.53,tgGusts);
          tgEcho=mix(tgEcho,(.23+.72*tgDrag)*sin(tgAngle(2.45)-2.45*tgTravel+.65*tgLift-.16*tgAcross),tgGusts);
          tgRustle=mix(tgRustle,.21+.84*tgAir*tgAir,tgGusts);
        }
        ${
          sway
            ? `
          float tgWeight=clamp(position.y/max(.001,tgHeight),0.,1.);
          ${pin() ? 'tgWeight *= 1. - ' + pin() + ';' : ''}
          float tgSway=tgStrength*tgWeight*tgWeight*min(1.,tgHeight*.55);
          transformed.xz+=tgWind*tgSway*(.084+.112*tgGust+.047*tgEcho);
        `
            : ''
        }
        ${
          attribute
            ? `
          vec4 tgLeaf=${attribute};
          float tgPhase=6.283185*tgLeaf.y+tgOffset;
          float tgRate=tgFlutterHz>0.?6.283185*tgFlutterHz:(8.+tgLeaf.z*7.);
          float tgT=tgAngle(tgRate)+tgPhase;
          float tgTip=tgLeaf.x*tgLeaf.x*tgLeaf.w*tgStrength*tgFlutter*(.055+.13*tgLeaf.z);
          float tgWave=sin(tgT)+.34*sin(tgAngle(tgRate*1.71)+2.71*tgPhase);
          transformed+=tgTip*tgRustle*(normal*tgWave+vec3(tgWind.x,.35,tgWind.y)*.48*cos(tgT));
        `
            : ''
        }
      }
    `,
      )
  }
  material.needsUpdate = true
  return () => {
    material.onBeforeCompile = original
    material.customProgramCacheKey = () => key
    material.needsUpdate = true
  }
}

export function windShadows(mesh, install) {
  mesh.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
  mesh.customDistanceMaterial = new T.MeshDistanceMaterial()
  for (const mat of [mesh.customDepthMaterial, mesh.customDistanceMaterial]) {
    mat.map = mesh.material.map
    mat.alphaTest = mesh.material.alphaTest
    mat.side = mesh.material.side
    install(mat)
  }
}

// Use on a freshly loaded GLB. Skeletal meshes keep their own branch motion.
export function attachTreeWind(
  root,
  { height = new T.Box3().setFromObject(root).getSize(new T.Vector3()).y } = {},
) {
  const state = windUniforms(),
    undo = []
  root.traverse((mesh) => {
    if (!mesh.isMesh || Array.isArray(mesh.material)) return
    const attributes = mesh.geometry.attributes
    const attribute = attributes._wind ? '_wind' : attributes.wind ? 'wind' : ''
    if (mesh.isSkinnedMesh && !attribute) return
    const original = mesh.material,
      depth = mesh.customDepthMaterial,
      distance = mesh.customDistanceMaterial
    const material = (mesh.material = original.clone())
    const install = (m) =>
      windShader(m, state, { value: height }, attribute, !mesh.isSkinnedMesh, () =>
        attributes._rootpin ? '_rootpin' : attributes.rootPin ? 'rootPin' : '',
      )
    install(material)
    windShadows(mesh, install)
    undo.push(() => {
      material.dispose()
      mesh.customDepthMaterial.dispose()
      mesh.customDistanceMaterial.dispose()
      mesh.material = original
      mesh.customDepthMaterial = depth
      mesh.customDistanceMaterial = distance
    })
  })
  return {
    update: state.update,
    dispose() {
      for (const restore of undo.splice(0)) restore()
    },
  }
}
