import { DataTexture, FloatType, RGBAFormat, Vector2 } from 'three'

// The instance buffer is compacted in view order every frame. Carry the
// permanent tile index with the fade weight instead of indexing by draw
// order. 431 tiles leave at least 14 fractional bits for the fade in FP32.
export function batchedGround(plants, atlas, resolution, start, end){
  const indices = new WeakMap()
  const array = new Float32Array(4 * plants.length)
  for(const [index,tree] of plants.entries()){
    const data=atlas.metadata.get(tree)
    indices.set(tree,index)
    array[4*index]=data.minY-tree.y
    array[4*index+1]=data.heightRange
    array[4*index+2]=1/data.span
  }
  const lookup = new DataTexture(array,plants.length,1,RGBAFormat,FloatType)
  lookup.name='Static woodland tile parameters'
  lookup.needsUpdate=true
  const texel=new Vector2(1/atlas.width,1/atlas.height)
  function bind(material) {
    const before=material.onBeforeCompile,key=material.customProgramCacheKey()
    material.customProgramCacheKey=()=>key+'-woodland-ground'
    material.onBeforeCompile=function(shader,renderer){
      before.call(this,shader,renderer)
      if(!shader.vertexShader.includes('#include <project_vertex>'))throw Error('Missing woodland projection')
      Object.assign(shader.uniforms,{
        groundLookup:{value:lookup},groundHeights:{value:atlas.texture},groundTexel:{value:texel},
      })
      // Use the final morphed position for the footprint. Read only the
      // lower part of the tree and reuse the exact same RG8 height tiles.
      shader.vertexShader=`
        uniform highp sampler2D groundLookup;
        uniform highp sampler2D groundHeights;
        uniform vec2 groundTexel;
      `+shader.vertexShader.replace('#include <project_vertex>',`
        if(transformed.y < ${end}){
          int tile = int(standLevel.y * 0.5);
          vec3 soil = texelFetch(groundLookup,ivec2(tile,0),0).xyz;
          vec2 offset=(instanceMatrix * vec4(transformed,0.)).xz;
          vec2 local=clamp(offset * soil.z + 0.5, 0., 1.);
          vec2 cell=vec2(tile % ${atlas.columns},tile / ${atlas.columns});
          vec2 uvSoil=(cell*${resolution}.+0.5+local*${resolution-1}.)*groundTexel;
          vec2 encoded=texture2D(groundHeights,uvSoil).rg;
          float shift=soil.x+soil.y*dot(encoded,vec2(256.,1.))/257.;
          transformed.y+=shift*(1.-smoothstep(${start},${end},transformed.y))/max(instanceMatrix[1].y,.0001);
        }
        #include <project_vertex>`)
    }
  }
  return {index:tree=>indices.get(tree),bind,dispose(){lookup.dispose()}}
}
