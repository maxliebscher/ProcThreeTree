// Complementary sample ownership when swapping a pooled tree for one
// member of a far batch. The pattern is stable in a stationary view.
// There is no transparent sort, colour readback or additional render target.
const rank='fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))'
function insert(shader,code){
 const main=/void\s+main\s*\(\s*\)\s*\{/
 if(!main.test(shader)) throw Error('Missing GLSL entry point')
 return shader.replace(main,'$&\n'+code+'\n')
}
function decorate(material,key,patch){
 if(!material)return
 const compile=material.onBeforeCompile,prior=material.customProgramCacheKey()
 material.customProgramCacheKey=()=>prior+'-range-'+key
 material.onBeforeCompile=function(shader,renderer){
   compile.call(this,shader,renderer)
   patch(shader)
 }
}
export function batchFade(mesh,morph,tiles=false){
 // Carry both weights in one slot so the full wood morph, instance tint,
 // normals and material channels fit the WebGL 2 attribute minimum.
 decorate(mesh.material,'batch'+Number(morph)+(tiles?'-ground':''),s=>{
   if(morph){
     if(!s.vertexShader.includes('attribute float lodAmount;'))throw Error('Missing level attribute')
     s.vertexShader=s.vertexShader.replace('attribute float lodAmount;', '\n#define lodAmount standLevel.x\n')
   }
   s.vertexShader='attribute vec2 standLevel; varying float nearShare;\n'+insert(s.vertexShader,tiles?'nearShare=mod(standLevel.y,2.);':'nearShare=standLevel.y;')
   s.fragmentShader='varying float nearShare;\n'+insert(s.fragmentShader,'if(nearShare>0. && '+rank+'<nearShare) discard;')
 })
}
export function nearFade(mesh,weight,spruce=false){
 for(const mat of [mesh.material,mesh.customDepthMaterial,mesh.customDistanceMaterial]){
   const cards=spruce && mat===mesh.material
   decorate(mat,cards?'pool-spruce':'pool',s=>{
     s.uniforms.nearShare=weight
     // A close spruce spray seen along its edge can fill the screen with a dark streak.
     // Solid needles sample one fixed white texel. Only the textured cards fade.
     if(cards) {
       s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
         #include <map_fragment>
         vec3 sprayPlane = cross(dFdx(vViewPosition),dFdy(vViewPosition));
         if (vViewPosition.z < 1.3 && distance(vMapUv,vec2(.875)) > .0005) {
           float facing = abs(dot(normalize(sprayPlane),normalize(vViewPosition)));
           float fade = (1. - smoothstep(.38,.64,facing)) * (1. - smoothstep(.68,1.3,vViewPosition.z));
           diffuseColor.a *= 1. - fade;
         }`)
     }
     s.fragmentShader='uniform float nearShare;\n'+insert(s.fragmentShader,'if(nearShare<1. && '+rank+'>=nearShare) discard;')
   })
 }
}
