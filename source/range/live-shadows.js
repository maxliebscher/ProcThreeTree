import { Box3, BufferGeometry, BufferAttribute, Mesh, Sphere, Vector3 } from 'three'

// Only the moving lower branches, roots and the base need a second,
// very fine shadow. The upper canopy is already in the fixed light map.
// Keep the original vertices, joint IDs, alpha cutouts and depth shader.
// One extra index per species is shared by all of its nearby instances.
export const localShadowLayer = 1

function cut(mesh, ceiling) {
  const source=mesh.geometry, pos=source.attributes.position
  const indices=source.index.array, out=[]
  const box=new Box3(), point=new Vector3()
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    if(Math.min(pos.getY(a),pos.getY(b),pos.getY(c))>ceiling)continue
    out.push(a,b,c)
    box.expandByPoint(point.fromBufferAttribute(pos,a))
    box.expandByPoint(point.fromBufferAttribute(pos,b))
    box.expandByPoint(point.fromBufferAttribute(pos,c))
  }
  const geo=new BufferGeometry()
  geo.attributes=source.attributes
  geo.setIndex(new BufferAttribute(new indices.constructor(out),1))
  geo.boundingSphere=box.getBoundingSphere(new Sphere())
  geo.boundingSphere.radius+=1.75
  return geo
}

function shadowMesh(source,geometry) {
 const mesh=new Mesh(geometry,source.material)
 mesh.name='Understory shadow'
 mesh.customDepthMaterial=source.customDepthMaterial
 mesh.customDistanceMaterial=source.customDistanceMaterial
 mesh.layers.set(localShadowLayer)
 mesh.castShadow=true
 return mesh
}

export function prepareShadows(crown) {
  const wood=cut(crown.wood,4.7),leaf=cut(crown.leaf,4.45)
  return {
    attach(group,trunk,foliage){
      const base=shadowMesh(trunk,wood),blades=shadowMesh(foliage,leaf)
      group.add(base,blades)
      return {base,blades}
    },
    dispose(){wood.dispose();leaf.dispose()}
  }
}
