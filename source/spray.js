import {cardAtlas} from './range/understory.js'
export function clusterize(tree,atlas) {
  const leaf = tree.children[1],
    maps = cardAtlas(atlas)
  Object.assign(leaf.material, {
    map: maps.albedo,
    roughnessMap: maps.orm,
    metalnessMap: maps.orm,
    aoMap: maps.orm,
    normalMap: maps.normal,
    alphaToCoverage: true,
  })
  leaf.customDepthMaterial.map = leaf.customDistanceMaterial.map = maps.albedo
  let m = leaf.material,
    orig = m.onBeforeCompile,
    key = m.customProgramCacheKey()
  m.customProgramCacheKey = () => key + '-back-spray'
  m.onBeforeCompile = function (s, r) {
    orig.call(this, s, r)
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
  outgoingLight=(outgoingLight-(reflectedLight.indirectSpecular*.85+reflectedLight.directSpecular*.55))*(.44+.56*smoothstep(-.25,.84,inverseTransformDirection(normal,viewMatrix).y))+.09*diffuseColor.rgb;
  #include <opaque_fragment>`,
    )
  }
}
