import { makeSpecimen } from '../prime/view-tree.js'
import { recipeFor } from '../prime/create.js'
import { standRecipe } from '../range/specimens.js'

// Grow a second tree through the viewer, with the same seed and walkable
// lower branches. Compare the original GPU inputs before world placement.
function equal(a, b, label) {
  if (a === b) return
  if (!a || !b || a.constructor !== b.constructor || a.byteLength !== b.byteLength)
    throw Error('Incompatible buffers for ' + label)
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
  const v = new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
  for (let i=0; i<u.length; i++) if(u[i]!==v[i]) throw Error(label + ' differs at byte ' + i)
}
window.compareSpecimens = async function(stage) {
  const report=[]
  for(const record of stage.world.range.library.records){
    const {type,seats,tree}=record
    const input=standRecipe(type,'specimen')
    const recipe=recipeFor(input.species,input.seed,{grade:'ultra'})
    recipe.branchSketch=input.branchSketch
    const reference=await makeSpecimen(stage.loader,recipe)
    const result={species:input.species,seed:input.seed,triangles:reference.stats.triangles,
      wood:reference.stats.wood,foliage:reference.stats.foliage,blades:reference.stats.blades,needles:reference.stats.needles,
      count:seats.length,attributes:{},widths:{}}
    for(const part of ['wood','leaf']){
      const original=reference[part]
      const actual=seats[0][part]
      if(!seats.every(s=>s[part].geometry===actual.geometry))throw Error('Duplicated mesh '+part)
      equal(actual.geometry.index.array,original.geometry.index.array,part+' index')
      result.attributes[part]=Object.keys(original.geometry.attributes)
      for(const [key,a] of Object.entries(original.geometry.attributes)){
        const attr=actual.geometry.attributes[key]
        if(!attr||a.itemSize!==attr.itemSize||a.normalized!==attr.normalized)throw Error('Attribute '+part+' '+key)
        equal(a.array,attr.array,part+' '+key)
      }
      for(const key of ['map','normalMap','roughnessMap','aoMap']){
        const a=original.material[key]?.image
        const b=actual.material[key]?.image
        if(!a && !b)continue
        if(!a || !b || a.width!==b.width || a.height!==b.height)throw Error(part+' '+key+' resolution')
        equal(a.data,b.data,part+' '+key)
      }
      result.widths[part]=actual.material.map?.image?.width
      if(actual.material.normalScale?.distanceTo(original.material.normalScale)>1e-6)throw Error(part+' normal strength')
    }
    if(!tree.children[0].geometry.attributes.heart)throw Error('No growth mask')
    report.push(result)
    reference.dispose()
  }
  return report
}
