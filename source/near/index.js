import { Vector3, BufferAttribute, Mesh, Group } from 'three'
import { preserveSprays } from './mips.js'
import { createMaps } from '../src/maps.js'
import { buildShoots, clusterTile } from './shoots.js'
export { buildShoots }

// A single atlas is shared across the playable oak and all three distant meshes.
export async function loadSummer(url = 'summer-2048.bin') {
  const res = await fetch(url)
  if (!res.ok) throw Error('Oak leaf atlas failed to load (' + res.status + ')')
  const body = res.body.pipeThrough(new DecompressionStream('gzip'))
  const data = new Uint8Array(await new Response(body).arrayBuffer())
  const n = Math.sqrt(data.byteLength / 12)
  if (!Number.isInteger(n) || n < 128 || n > 4096) throw Error('Unexpected atlas size')
  const p = n * n * 4
  const albedo = data.slice(0, p)
  const atlas = createMaps(
    {
      albedo,
      normal: data.slice(p, 2 * p),
      orm: data.slice(2 * p),
      mips: preserveSprays(albedo, n),
      tree: true,
    },
    n,
    'leaf',
  )
  atlas.normal.anisotropy = atlas.orm.anisotropy = 2
  return atlas
}
export function copyMesh(source, geometry = source.geometry) {
  const mesh = source.clone(false)
  mesh.geometry = geometry
  for (const pass of ['material', 'customDepthMaterial', 'customDistanceMaterial']) {
    const m = source[pass]
    if (!m) continue
    mesh[pass] = m.clone()
    mesh[pass].onBeforeCompile = m.onBeforeCompile
    mesh[pass].customProgramCacheKey = m.customProgramCacheKey
  }
  return mesh
}
export function disposeCopy(mesh) {
  for (const key of ['material', 'customDepthMaterial', 'customDistanceMaterial']) mesh[key]?.dispose()
}
function styleLeaf(mesh, atlas, inspect) {
  const m = mesh.material
  for (const mat of [m, mesh.customDepthMaterial, mesh.customDistanceMaterial])
    if (mat) mat.map = atlas.albedo
  Object.assign(m, {
    aoMap: atlas.orm,
    roughnessMap: atlas.orm,
    metalnessMap: atlas.orm,
    normalMap: atlas.normal,
    alphaToCoverage: true,
  })
  m.normalScale.set(0.7, 0.7)
  const previous = m.onBeforeCompile,
    key = m.customProgramCacheKey()
  m.customProgramCacheKey = () => key + '-robur-summer-v1'
  m.onBeforeCompile = function (s, r) {
    previous.call(this, s, r)
    s.uniforms.oakInspect = inspect
    s.vertexShader =
      'attribute vec2 oakLight; varying vec2 vOak;\n' +
      s.vertexShader.replace('#include <project_vertex>', 'vOak = oakLight;\n#include <project_vertex>')
    s.fragmentShader =
      'uniform float oakInspect; varying vec2 vOak;\n' +
      s.fragmentShader
        .replace(
          'diffuseColor.a = opacity;',
          '#ifndef ALPHA_TO_COVERAGE\n diffuseColor.a = opacity;\n #endif',
        )
        .replace(
          '#include <alphatest_fragment>',
          `
     #ifdef ALPHA_TO_COVERAGE
       float widthOak = clamp(fwidth(diffuseColor.a),.055,.79);
       diffuseColor.a = smoothstep(alphaTest-.50*widthOak,alphaTest+.5*widthOak,diffuseColor.a);
       if(diffuseColor.a<.0005)discard;
     #else
       #include <alphatest_fragment>
     #endif
     `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
       vec4 leafSurface = texture2D(roughnessMap,vRoughnessMapUv);
       float roughnessFactor = roughness * leafSurface.g;
       float oakBlade=smoothstep(.04,.44,vOak.y);
       float oakFine=smoothstep(.65,.9,vOak.y);
       float skyVis = sqrt(max(vOak.x,0.));
       float tissue = leafSurface.a*oakBlade;
       float back=gl_FrontFacing?0.:1.;
       roughnessFactor=clamp(roughnessFactor+.117*back+.072*(1.-oakFine),.425,.92);
       diffuseColor.rgb*=mix(vec3(1.),vec3(1.13,1.10,1.24),back*oakBlade);
     `,
        )
        .replace(
          'reflectedLight.directDiffuse += leafTransmission * directLight.color',
          `
      float forwardScatter=pow(max(0.,-dot(geometryViewDir,directLight.direction)),6.);
      float throughLeaf=mix(.41,1.74,tissue)*oakBlade*(.94+.34*forwardScatter);
      reflectedLight.directDiffuse += throughLeaf * leafTransmission * directLight.color`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `
       #include <lights_fragment_end>
       float grazing=smoothstep(.065,.61,dot(geometryNormal,geometryViewDir));
       float openLight=mix(.48,1.04,skyVis);
       float gloss=mix(.29,.83,oakFine)*mix(1.,.51,back);
       float greenFocus=dot(vColor.rgb,vec3(.21,.72,.07));
       reflectedLight.indirectSpecular*=gloss*(.14+.66*grazing)*openLight*greenFocus;
       reflectedLight.directSpecular*=gloss*(.19+.81*grazing);
       reflectedLight.indirectDiffuse*=mix(vec3(.71,.85,.85),vec3(1.12,1.07,.95),skyVis);
       reflectedLight.indirectDiffuse+=vec3(.64,.95,.56)*diffuseColor.rgb*(.051+.095*skyVis)*tissue;
     `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
       if(oakInspect>.5) {
         if(oakInspect<1.5)outgoingLight=mix(vec3(.022,.086,.14),vec3(.96,.69,.19),skyVis);
         else if(oakInspect<2.5)outgoingLight=mix(vec3(.045,.018,.009),vec3(.85,.92,.28),tissue);
         else if(oakInspect<3.5)outgoingLight=mix(vec3(.02,.076,.065),mix(vec3(.031,.28,.22),vec3(1.,.59,.18),oakFine),oakBlade);
         else outgoingLight=.5+.5*normal;
       }
       #include <opaque_fragment>`,
        )
  }
}

// Preserve each source's texture orientation, ID and wind phase through the
// three reduced grids. Attribute values of surviving slots are identical, so
// the distance module need only interpolate positions and the span.
function reduceCrown(mesh, tree, light, atlas, inspect) {
  const g = mesh.geometry,
    f = g.leafFrames
  const { position, uv, color, normal, wind } = g.attributes
  if (position.count * 11 !== f.length * 4) throw Error('Expected four-vertex leaf carriers')
  const lightData = new Uint8Array(2 * position.count)
  const P = new Vector3(),
    d = new Vector3(),
    q = new Vector3()
  for (let j = 0; j < f.length; j += 11) {
    const start = (j / 11) * 4,
      id = f[j],
      tile = clusterTile(id, tree.recipe.seed)
    const host = tree.children[1].geometry.rigLinks[2 * id]
    const maple=tree.recipe.species==='Japanese Maple'
    P.fromArray(f, j + 1)
    const sky = light.get(P, d),
      hue = 0.55 + 0.3 * Math.sin(host * 22.16 + 0.63 * P.x + 1.15 * P.y)
    const xc = tile % 4,
      yc = tile >> 2
    for (let i = 0; i < 4; i++) {
      const v = start + i
      uv.setXY(v, (xc + 0.001 + 0.998 * (i % 2)) * 0.25, (yc + 0.001 + 0.998 * (i >> 1)) * 0.25)
      q.fromBufferAttribute(position, v).sub(P).multiplyScalar(maple?1.38:1.21).add(P)
      position.setXYZ(v, q.x, q.y, q.z)
      const t = 0.78 + (i >> 1) * 0.177 + 0.038 * sky
      const cold = Math.sqrt(Math.max(0.07, color.getZ(v)))
      color.setXYZ(
        v,
        t * Math.min(1, Math.sqrt(Math.max(0.07, color.getX(v))) * (0.92 + 0.17 * hue + 0.078 * sky)),
        t * Math.min(1, Math.sqrt(Math.max(0.06, color.getY(v))) * (0.99 + 0.11 * hue)),
        t * Math.min(1, cold * (1.12 - 0.13 * hue)),
      )
      if(maple){
        const open=.69+.27*sky
        const hue=.51+.36*Math.sin(.73*host+tree.recipe.seed+P.y*.55)+.13*Math.sin(2*P.x+3*P.z)
        color.setXYZ(v,t*open,t*(.32+.43*hue+.29*sky),t*(.48+.34*sky))
      }
      lightData[2 * v] = Math.round(255 * sky)
      lightData[2 * v + 1] = 131
    }
  }
  g.setAttribute('oakLight', new BufferAttribute(lightData, 2, true))
  styleLeaf(mesh, atlas, inspect)
}
export function createCrown(tree, { atlas, ...options } = {}) {
  const group = new Group(),
    wood = copyMesh(tree.children[0])
  const out = buildShoots(tree, options)
  const leaf = copyMesh(tree.children[1], out.geometry)
  const inspect = { value: 0 }
  if(tree.originalLighting)leaf.material.onBeforeCompile=tree.originalLighting
  styleLeaf(leaf, atlas, inspect)
  group.add(wood, leaf)
  const stats = { ...out.stats, treeTriangles: out.stats.triangles + wood.geometry.index.count / 3 }
  return {
    group,
    wood,
    leaf,
    sources: out.sources,
    samples: out.samples,
    stats,
    prepare(model, { near }) {
      if (near === group) reduceCrown(model.children[1], tree, out.light, atlas, inspect)
    },
    setDebug(view = 'off') {
      inspect.value = { sky: 1, thickness: 2, geometry: 3, normals: 4 }[view] ?? 0
    },
    dispose() {
      disposeCopy(leaf)
      disposeCopy(wood)
      out.geometry.dispose()
    },
  }
}
