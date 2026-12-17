const leafStates = new WeakMap()

const speciesProfiles = new Map([
  ['English Oak', { cacheKey: 'oak', scatter: 1.0, sheen: 0.86 }],
  ['Silver Birch', { cacheKey: 'birch', scatter: 1.05, sheen: 0.78 }],
  ['European Beech', { cacheKey: 'beech', scatter: 0.96, sheen: 0.92 }],
  ['Japanese Maple', { cacheKey: 'maple', scatter: 1.1, sheen: 0.74 }],
])

const transmissionMark = 'reflectedLight.directDiffuse += throughLeaf * leafTransmission * directLight.color'
const specularMark = 'reflectedLight.directSpecular*=gloss*(.19+.81*grazing);'
const veinMark = 'float tissue = leafSurface.a*oakBlade;'
const ambientMark =
  'reflectedLight.indirectDiffuse+=vec3(.64,.95,.56)*diffuseColor.rgb*(.051+.095*skyVis)*tissue;'
const directMark =
  'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );'

function amount(value) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1
}

function install(material, profile, strength) {
  const current = leafStates.get(material)
  if (current) {
    const changedProfile = current.profile !== profile
    current.profile = profile
    current.strength = strength
    if (changedProfile) material.needsUpdate = true
    return
  }

  const previousCompile = material.onBeforeCompile
  const previousCacheKey = material.customProgramCacheKey.call(material)
  const state = { profile, strength }
  leafStates.set(material, state)

  material.customProgramCacheKey = () =>
    previousCacheKey + '-heartwood-thin-leaf-v1-' + state.profile.cacheKey
  material.onBeforeCompile = function (shader, renderer) {
    previousCompile.call(this, shader, renderer)

    const source = shader.fragmentShader
    // The effect composes with the near crown's existing oakLight and atlas
    // path. Other standard materials stay a clean stock fallback.
    if (
      !source.includes(transmissionMark) ||
      !source.includes(specularMark) ||
      !source.includes(veinMark) ||
      !source.includes(ambientMark) ||
      !source.includes(directMark)
    )
      return

    shader.uniforms.hwLeafStrength = {
      get value() {
        return state.strength
      },
    }
    shader.fragmentShader =
      'uniform float hwLeafStrength;\n' +
      source.replace(
        veinMark,
        `${veinMark}
float hwLeafVein = clamp(
  0.68 * smoothstep(0.54, 0.69, leafSurface.g) +
  0.32 * (1.0 - smoothstep(0.59, 0.79, leafSurface.a)),
  0.0, 1.0
);
float hwLeafBody = smoothstep(0.39, 0.84, leafSurface.a);
float hwLeafGlaze = mix(0.76, 1.0, hwLeafBody) * mix(1.0, 0.72, hwLeafVein);`,
      )

    const p = state.profile
    shader.fragmentShader = shader.fragmentShader
      .replace(
        transmissionMark,
        `float hwBodyScatter = mix(0.78, 1.22, hwLeafBody);
float hwVeinAttenuation = mix(1.0, 0.58, hwLeafVein);
throughLeaf *= mix(1.0, ${p.scatter.toFixed(3)} * hwBodyScatter * hwVeinAttenuation, hwLeafStrength);
${transmissionMark}`,
      )
      .replace(
        specularMark,
        `${specularMark}
float hwSpecularMask = clamp(hwLeafStrength * oakBlade, 0.0, 1.0);
reflectedLight.directSpecular *= mix(1.0, 0.78 * hwLeafGlaze, hwSpecularMask);
reflectedLight.indirectSpecular *= mix(1.0, 0.88 * hwLeafGlaze, hwSpecularMask);`,
      )
      .replace(
        ambientMark,
        `${ambientMark}
float hwLeafAmbientMask = clamp(hwLeafStrength * tissue * (0.34 + 0.66 * skyVis) * (1.0 - 0.28 * hwLeafVein), 0.0, 1.0);
reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.018, 0.032, 0.012) * hwLeafAmbientMask;`,
      )
      .replaceAll(
        directMark,
        `vec3 hwHalfSum = directLight.direction + geometryViewDir;
float hwHalfLength = max(length(hwHalfSum), 1e-4);
vec3 hwHalfDir = hwHalfSum / hwHalfLength;
float hwSheenPeak = pow(max(dot(geometryNormal, hwHalfDir), 0.0), 10.0);
float hwSheenMask = clamp(hwLeafStrength * oakBlade, 0.0, 1.0);
vec3 hwSheenTint = mix(vec3(0.78, 0.91, 0.56), vec3(0.91, 0.98, 0.72), hwLeafBody);
reflectedLight.directSpecular += directLight.color * hwSheenTint * (${p.sheen.toFixed(3)} * 0.035 * hwSheenPeak * hwLeafGlaze * hwSheenMask * mix(1.0, 0.48, back));
${directMark}`,
      )
  }
  material.needsUpdate = true
}

/**
 * Adds the optional near-crown thin-leaf light response without changing the
 * geometry, depth passes, wind attributes, or shadow materials.
 *
 * Call after cloning the crown material and before binding the contact rig.
 * The effect reuses the near atlas's roughness/thickness sample and oakLight
 * varying, so it adds no vertex attributes or texture fetches.
 */
export function finishLeaves(mesh, { species, strength = 1 } = {}) {
  const profile = speciesProfiles.get(species)
  const geometry = mesh?.geometry
  const oakLight = geometry?.getAttribute?.('oakLight')
  if (!profile || !oakLight || oakLight.itemSize !== 2) return mesh

  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  for (const material of materials) {
    if (!material?.isMeshStandardMaterial || !material.roughnessMap) continue
    install(material, profile, amount(strength))
  }
  return mesh
}
