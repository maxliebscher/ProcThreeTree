import { Vector4 } from 'three'

// In this renderer the real surface owns the silhouette and both shadow
// passes. Keep the remaining relief inside the ridges and fade to the mesh
// at the horizon. All maps and the light ray share one view intersection.
const uniforms=/* glsl */`
uniform vec4 hwMarch;
uniform vec4 hwOcclusion;
uniform float hwRelief;
uniform float hwDebug;
`
const trace=/* glsl */`
vec2 barkUV=vMapUv;
vec2 barkDx=clamp(dFdx(barkUV),vec2(-.125),vec2(.125));
vec2 barkDy=clamp(dFdy(barkUV),vec2(-.125),vec2(.125));
float footprint=max(length(barkDx),length(barkDy));
float barkShadow=1.;
float hwHit=.5,hwSag=0.;
float detail=(1.-vSkin)*(1.-smoothstep(.0026,.0095,footprint))*hwRelief;
vec3 hwX=dFdx(-vViewPosition),hwY=dFdy(-vViewPosition);
vec3 hwEye=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
vec3 hwV=hwEye*tbn;
float hwHorizon=smoothstep(.094,.345,hwV.z);
float hwWidth=abs(barkDx.x*barkDy.y-barkDx.y*barkDy.x);
vec2 hwTexelDensity=clamp(hwWidth/max(vec2(1e-10),vec2(
  length(hwX*barkDy.y-hwY*barkDx.y),length(hwY*barkDx.x-hwX*barkDy.x))),vec2(.36),vec2(4.5));
float hwDepth=hwMarch.x*detail*hwHorizon*(1.-.94*vJoint.z)*(.25+.75*hwLayer.a);
if(hwDepth>.000045 && gl_FrontFacing){
  vec2 stepRatio=hwDepth*hwTexelDensity;
  vec2 travel=hwV.xy*stepRatio/max(.31,hwV.z);
  // A convex stem recedes across the grain. Walking along it does not.
  float bend=min(.23,.5*hwMarch.w*travel.x*travel.x/max(.0001,stepRatio.x*hwTexelDensity.x));
  vec2 start=barkUV+.48*travel;
  float end=1.+bend;
  float demand=length(travel*vec2(textureSize(aoMap,0)))*.32;
  float layers=ceil(clamp(max(demand,mix(hwMarch.z,hwMarch.y,clamp(hwV.z,0.,1.))),hwMarch.y,hwMarch.z));
  float stride=end/layers;
  float previous=1.-textureGrad(aoMap,start,barkDx,barkDy).a;
  hwHit=end;
  for(int j=1;j<=22;++j){
    float z=stride*float(j);
    float gap=1.-z+bend*z*z-textureGrad(aoMap,start-z*travel,barkDx,barkDy).a;
    if(gap<=0.||float(j)>=layers){
       float lo=z-stride,hi=z;
       // Bracket the first crossing once more before the secant estimate.
       float mid=(lo+hi)*.5;
       float err=1.-mid+bend*mid*mid-textureGrad(aoMap,start-mid*travel,barkDx,barkDy).a;
       if(err>0.){lo=mid;previous=err;}else{hi=mid;gap=err;}
       hwHit=mix(lo,hi,clamp(previous/max(previous-gap,.00001),0.,1.));
       break;
    }
    previous=gap;
  }
  barkUV=start-travel*hwHit;
  hwSag=bend*hwHit*hwHit;
  #if NUM_DIR_LIGHTS > 0
    vec3 sunRay=directionalLights[0].direction*tbn;
    if(sunRay.z>.015 && hwOcclusion.x>0.){
       float shade=0.;
       float crest=clamp(1.-hwHit+hwSag,0.,1.);
       for(int j=1;j<=8;++j){
          float t=float(j)/hwOcclusion.x;
          float d=.052*t+1.48*t*t;
          float beam=crest+d*sunRay.z+hwOcclusion.y;
          if(beam>=1.)break;
          vec2 offset=sunRay.xy*stepRatio*d;
          float blocker=textureGrad(aoMap,barkUV+offset,barkDx,barkDy).a;
          shade=max(shade,(blocker-beam)/(d+.12));
          if(float(j)>=hwOcclusion.x)break;
       }
       barkShadow=1.-hwOcclusion.z*detail*hwHorizon*smoothstep(.0,.45,shade);
    }
  #endif
}
`
export function installRelief(shader,settings){
 const f=shader.fragmentShader
 const start=f.indexOf('vec2 barkUV = vMapUv;')
 const stop=f.indexOf('vec4 barkPacked = textureGrad',start)
 if(start<0||stop<0)throw Error('Missing ProcThreeTree bark pass')
 shader.fragmentShader=uniforms+f.slice(0,start)+trace+f.slice(stop)
 Object.assign(shader.uniforms,settings)
 // Optional diagnostic surfaces, independent of the production lighting.
 shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
   if(hwDebug>0.5){
     outgoingLight=hwDebug<1.5?vec3(barkPacked.a):
       hwDebug<2.5?vec3(barkUV-vMapUv,0.)*12.+.5:
       hwDebug<3.5?vec3(.5)+normal*.5:
       hwDebug<4.5?vec3(barkShadow):vec3(hwHorizon,hwHit,hwSag*8.);
   }
   #include <opaque_fragment>`)
}
export function reliefControls(c,metric=.011){
  return {
    hwMarch:{value:new Vector4(metric,6,21,c.oak?2.08:c.spruce?2.8:c.birch?5.2:3.4)},
    hwOcclusion:{value:new Vector4(6,.038,.72,0)},
    hwRelief:{value:1},hwDebug:{value:0},
  }
}
