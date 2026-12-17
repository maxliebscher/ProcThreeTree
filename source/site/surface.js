import * as T from 'three'

const weather = /* glsl */ `
float cover=0., soak=0., pale=0.;
float rootPart=vSiteInfo.z;
vec2 patchUV=vec2(dot(vSiteRest,vec3(.714,.164,.389)),
                  dot(vSiteRest,vec3(-.318,.672,.478)))+
             vec2(siteOffset,.71*siteOffset);
vec2 patchDx=dFdx(patchUV), patchDy=dFdy(patchUV);
// Shoots on a root crest grow to the same physical size on a slender fork
// and on a broad buttress. Sample them in tree-local metres, independent of
// the shrinking UV circumference and the relief ray on the bark below.
vec2 crestUV=(vSiteRest.xz+vSiteRest.y*vec2(.32,-.37))*4.45;
vec2 mossUV=mix(vMapUv*vec2(4.,4.75),crestUV,rootPart);
vec2 mossDx=dFdx(mossUV),mossDy=dFdy(mossUV);
if(siteOn>.5 && vSiteInfo.y>.0001){
  float fade=(1.-smoothstep(.004,.035,footprint))*(1.-smoothstep(.28,.99,vSkin));
  float detailMask=fade*(1.-smoothstep(2.45,3.8,vSiteRest.y));
  vec4 growthNoise=textureGrad(siteCulture,patchUV,patchDx,patchDy);
  vec2 tile=vec2(mix(3.,1.,rootPart),2.6);
  vec4 patina=textureGrad(siteCulture,barkUV*tile,barkDx*tile,barkDy*tile);
  vec4 grain=textureGrad(sitePads,mossUV,mossDx,mossDy);
  if(vJoint.z>.001){
    patina=mix(patina,textureGrad(siteCulture,vJoint.xy*tile,dx*tile,dy*tile),vJoint.z);
    const vec2 highTile=vec2(4.,4.75);
    grain=mix(grain,textureGrad(sitePads,vJoint.xy*highTile,dx*highTile,dy*highTile),vJoint.z);
  }
  #ifdef SITE_BARK_SCAN
    if(siteScan>.001&&detailMask>.001) {
      // Preserve whole U repeats at the stem seam, and two metres of real
      // vertical scale to one metre across the scanned bark.
      vec2 ratio=vec2(1.,.51);
      vec2 uv=barkUV*ratio+vec2(.34,.28);
      vec3 scan=textureGrad(siteBark,uv,barkDx*ratio,barkDy*ratio).rgb;
      vec3 relief=textureGrad(siteBarkN,uv,barkDx*ratio,barkDy*ratio).rgb;
      vec2 pbr=textureGrad(siteBarkArm,uv,barkDx*ratio,barkDy*ratio).rg;
      if(vJoint.z>.001){
        vec2 stemUV=vJoint.xy*ratio+vec2(.34,.28);
        scan=mix(scan,textureGrad(siteBark,stemUV,dx*ratio,dy*ratio).rgb,vJoint.z);
        pbr=mix(pbr,textureGrad(siteBarkArm,stemUV,dx*ratio,dy*ratio).rg,vJoint.z);
        relief=mix(relief,vec3(.5,.5,1.),vJoint.z);
      }
      float mixScan=detailMask*siteScan*(.22+.43*growthNoise.r);
      vec3 body=scan*(vec3(.63)+1.55*albedo.rgb);
      albedo.rgb=mix(albedo.rgb,body,mixScan);
      vec2 detailN=(relief.xy-.5)*mixScan;
      barkN.xy=clamp(barkN.xy+detailN,vec2(.0),vec2(1.));
      barkPacked.rg=mix(barkPacked.rg,pbr,mixScan);
    }
  #endif
  float high=clamp(.19+1.23*barkPacked.a,0.,1.);
  float under=clamp(vSiteInfo.y+(.5-high)*.28+.32*(growthNoise.r-.48),0.,1.);
  soak=smoothstep(.04,.91,under)*(1.-smoothstep(2.45,3.8,vSiteRest.y));
  // Exposed scutes shed moisture first. Creases collect damp organic material.
  albedo.rgb*=mix(vec3(1.036,1.,.96),vec3(.58,.65,.59),soak);
  barkPacked.g=clamp(barkPacked.g-.19*soak,.38,1.);
  float base=vSiteInfo.x+.89*(growthNoise.r-.5);
  float islands=base+.39*(patina.r-.5)+.12*(grain.r-.5)+.17*(.5-high);
  cover=smoothstep(.596,.736,islands);
  float pattern=smoothstep(.16,.66,patina.g+.17*(grain.r-.48));
  float guild=smoothstep(.44,.67,growthNoise.g*.33+.57*growthNoise.r+.16*grain.r+.12*high);
  pale=clamp(pattern*guild*detailMask*(1.-cover)*1.12,0.,1.);
  vec3 lichen=mix(vec3(.091,.118,.074),vec3(.39,.396,.27),patina.g);
  lichen*=.68+.46*grain.r+.13*high;
  albedo.rgb=mix(albedo.rgb,lichen,pale*.85);
  vec3 mud=mix(vec3(.019,.023,.005),vec3(.033,.043,.009),grain.g);
  vec3 tips=mix(vec3(.119,.176,.039),vec3(.231,.205,.054),grain.g);
  float radiance=clamp(.31*patina.r+1.14*grain.r-.28,0.,1.);
  vec3 cushion=mix(mud,tips,radiance*radiance);
  cushion*=vec3(.91,.97,.94)*(.71+.34*high)*(.8+.41*growthNoise.r);
  albedo.rgb=mix(albedo.rgb,cushion,.916*cover);
  barkPacked.g=mix(barkPacked.g,.93,.84*cover+.36*pale);
  barkPacked.r=mix(barkPacked.r,.9,.51*cover);
  vec2 detailNormal=(grain.ba-.5)*(.93*cover+.17*pale)+(patina.ba-.5)*(.26*cover+.31*pale);
  barkN.xy=clamp(.5+(barkN.xy-.5)*(1.-.45*cover)+detailNormal*fade,vec2(0.),vec2(1.));
  barkN.z=mix(barkN.z,.97,cover*.57);
}
diffuseColor *= albedo;
`

const debug = /* glsl */ `
if(siteOn>.5&&siteDisplay>.5){
  if(siteDisplay<1.5)outgoingLight=mix(vec3(.012,.024,.038),vec3(.31,.77,.94),soak);
  else if(siteDisplay<2.5)outgoingLight=vec3(.008,.015,.013)+
    vec3(.14,.81,.19)*cover+vec3(.82,.61,.23)*pale;
  else outgoingLight=mix(vec3(.03,.061,.071),vec3(.89,.43,.09),rootPart);
}
#include <opaque_fragment>
`

function patch(material, tag, fn) {
  const prior = material.onBeforeCompile
  const getKey = material.customProgramCacheKey
  const previous = getKey.call(material)
  const binder = function (shader, renderer) {
    prior.call(this, shader, renderer)
    fn(shader)
  }
  material.onBeforeCompile = binder
  material.customProgramCacheKey = () => previous + '-site-' + tag
  material.needsUpdate = true
  return () => {
    if (material.onBeforeCompile !== binder) return
    material.onBeforeCompile = prior
    material.customProgramCacheKey = getKey
    material.needsUpdate = true
  }
}

function replace(text, marker, code) {
  if (!text.includes(marker)) throw Error('Site shader hook missing ' + marker)
  return text.replace(marker, code)
}

export function finishBark(mesh, state, maps) {
  const undo = []
  const hasScan = !!(maps['oak-Diffuse'] && maps['oak-nor_gl'] && maps['oak-arm'])
  for (const mat of [mesh.material, mesh.customDepthMaterial, mesh.customDistanceMaterial]) {
    if (!mat) continue
    const visible = mat === mesh.material
    undo.push(
      patch(mat, visible ? 'wood4-' + Number(hasScan) : 'depth4', (shader) => {
        shader.uniforms.siteOn = state.active
        let code = 'attribute vec4 siteForm; uniform float siteOn;\n'
        if (visible) {
          code += 'attribute vec3 siteNormal; varying vec3 vSiteInfo,vSiteRest;\n'
          shader.vertexShader = replace(
            shader.vertexShader,
            '#include <beginnormal_vertex>',
            `
          #include <beginnormal_vertex>
          if(siteOn>.5&&dot(siteNormal,siteNormal)>.49){
            #ifdef SITE_BLEND_LOD
              objectNormal=normalize(objectNormal+siteNormal-normal);
            #else
              objectNormal=normalize(siteNormal);
            #endif
          }
        `,
          )
        }
        shader.vertexShader =
          code +
          replace(
            shader.vertexShader,
            '#include <begin_vertex>',
            `
        #include <begin_vertex>
        vec4 fieldProfile=siteForm;
        #ifdef SITE_BLEND_LOD
          fieldProfile=mix(siteForm,lodSite,lodAmount);
        #endif
        transformed.y+=fieldProfile.x*siteOn;
        ${visible ? 'vSiteRest=transformed; vSiteInfo=fieldProfile.yzw;' : ''}
      `,
          )
        if (!visible) return
        Object.assign(shader.uniforms, {
          siteCulture: state.texture,
          sitePads: state.pads,
          siteDisplay: state.debug,
          siteOffset: state.offset,
          siteScan: state.scan,
        })
        let definitions = `
        varying vec3 vSiteRest, vSiteInfo;
        uniform sampler2D siteCulture,sitePads;
        uniform float siteOn,siteDisplay,siteOffset,siteScan;
      `
        if (hasScan) {
          Object.assign(shader.uniforms, {
            siteBark: { value: maps['oak-Diffuse'] },
            siteBarkN: { value: maps['oak-nor_gl'] },
            siteBarkArm: { value: maps['oak-arm'] },
          })
          definitions += '#define SITE_BARK_SCAN\nuniform sampler2D siteBark,siteBarkN,siteBarkArm;\n'
        }
        const edited = replace(shader.fragmentShader, 'diffuseColor *= albedo;', weather)
        shader.fragmentShader = definitions + replace(edited, '#include <opaque_fragment>', debug)
      }),
    )
  }
  return () => undo.forEach((f) => f())
}

// Preserve Three's light, shadow and wind code for every attachment. A separate
// shader for the small matt pieces avoids sampling the full trunk material.
export function attachment(geometry, source, wood, state, maps) {
  const clone = (base) => {
    if (!base) return null
    const m = base.clone()
    m.onBeforeCompile = base.onBeforeCompile
    m.customProgramCacheKey = base.customProgramCacheKey
    return m
  }
  const mesh = new T.Mesh(geometry, clone(source.material))
  mesh.castShadow = mesh.receiveShadow = true
  mesh.customDepthMaterial = clone(source.customDepthMaterial)
  mesh.customDistanceMaterial = clone(source.customDistanceMaterial)
  if (wood) finishBark(mesh, state, maps)
  else finishSmall(mesh, state)
  for (const mat of [mesh.material, mesh.customDepthMaterial, mesh.customDistanceMaterial]) {
    if (!mat) continue
    patch(mat, 'coverage', (shader) => {
      shader.uniforms.siteCoverage = state.coverage
      shader.vertexShader =
        'attribute vec4 siteRetire; uniform float siteCoverage;\n' +
        replace(
          shader.vertexShader,
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          float threshold=siteRetire.w;
          float span=max(.17,.61*threshold);
          float fraction=1.-smoothstep(threshold,threshold+span,siteCoverage);
          transformed+=siteRetire.xyz*(2.*fraction);
        `,
        )
    })
  }
  return mesh
}

function finishSmall(mesh, state) {
  const m = mesh.material
  // Keep the original wind installation while bypassing the bark shader.
  // The added pieces have no bark maps and use a separate PBR response.
  const wind = mesh.customDepthMaterial?.onBeforeCompile
  m.map = m.aoMap = m.normalMap = m.roughnessMap = m.metalnessMap = null
  m.roughness = 0.91
  m.metalness = 0
  m.color.setRGB(1, 1, 1)
  m.vertexColors = true
  m.side = T.DoubleSide
  m.onBeforeCompile = function (shader, renderer) {
    // The source wood depth pass carries the same wind implementation
    // without the bark shader. Reuse it for these geometry-only accents.
    wind?.call(mesh.customDepthMaterial, shader, renderer)
    Object.assign(shader.uniforms, {
      siteCulture: state.texture,
      siteDisplay: state.debug,
    })
    shader.vertexShader =
      `
      attribute float sitePiece; varying float vPiece; varying vec2 vPieceUV;
    ` +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
          vPiece=sitePiece; vPieceUV=uv;
          #include <project_vertex>
        `,
      )
    shader.fragmentShader =
      `
      uniform sampler2D siteCulture;
      uniform float siteDisplay;
      varying float vPiece;
      varying vec2 vPieceUV;
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      vec2 fUV=vPieceUV;
      vec4 chip=texture2D(siteCulture,vec2(.82,.79)*fUV);
      float cutRelief=.0;
      if(vPiece>1.5&&vPiece<3.5){
        float dist=length(fUV*vec2(.813,1.09)+vec2(.161,-.113))+.043*(chip.r-.5);
        float angle=atan(fUV.y,fUV.x+.00001)+.047*chip.r;
        float phase=dist*89.+.39*sin(angle*7.)+.81*sin(dist*31.);
        float aa=1.-smoothstep(.6,2.4,fwidth(phase));
        float lines=pow(max(0.,sin(phase)),5.)*aa;
        float across=fUV.x+.051*sin(fUV.y*9.)+.078*chip.r;
        float tear=abs(across-.52*fUV.y-.23);
        float rip=abs(fUV.y+.21*across+.08*sin(4.*fUV.x)-.24+.043*chip.r);
        float split=max((1.-smoothstep(.002,.026,tear))*smoothstep(-.18,.59,fUV.y),
          (1.-smoothstep(.001,.013,rip))*(1.-smoothstep(-.63,.18,fUV.x)));
        vec4 pore=texture2D(siteCulture,3.2*fUV+vec2(.16,.27));
        float grain=.48+.51*chip.r+.39*abs(chip.a-.5)+.23*chip.g-.44*lines-.73*split;
        grain=max(.054,grain)*(.84+.37*pore.r+.21*abs(pore.b-.5));
        diffuseColor.rgb*=vPiece>2.5?1.18*grain:grain;
        cutRelief=.00091*(grain-.7);
      }else if(vPiece>.5&&vPiece<1.5){
        float cracks=smoothstep(.30,.73,chip.r+.19*chip.g);
        float plate=.58+.56*cracks+.17*chip.a;
        diffuseColor.rgb*=plate;
        cutRelief=.0014*(plate-.79);
      }else if(vPiece>3.5&&vPiece<4.5){
        float span=abs(fUV.x);
        float vein=(1.-smoothstep(.012,.058,span))*(1.-.62*fUV.y);
        float rib=abs(fract(fUV.y*6.28-.59*span+.11*chip.r)-.5);
        vein+=.45*(1.-smoothstep(.012,.069,rib))*(1.-span);
        float fleck=smoothstep(.45,.87,chip.g+.43*chip.r);
        diffuseColor.rgb*=.71+.42*chip.r+.36*vein-.28*fleck;
        cutRelief=.00023*vein;
      }
    `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
      #include <normal_fragment_maps>
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      vec3 rx=cross(dy,normal),ry=cross(normal,dx);
      float det=dot(dx,rx);
      if(abs(det)>1.e-13){
        vec3 slopes=rx*dFdx(cutRelief)+ry*dFdy(cutRelief);
        normal=normalize(normal-clamp(slopes/det,vec3(-.39),vec3(.39)));
      }
    `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      if(siteDisplay>.5){
        outgoingLight=siteDisplay>1.5&&siteDisplay<2.5&&vPiece>4.5?
          vec3(.17,.79,.19):vec3(.014,.019,.016);
      }
      #include <opaque_fragment>
    `,
        )
  }
  const key = m.customProgramCacheKey()
  m.customProgramCacheKey = () => key + '-site-pieces-3'
  m.needsUpdate = true
}
